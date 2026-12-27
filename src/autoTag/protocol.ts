import { validateComicLayout, type ComicLayout } from '@/backends/mossLayout';
import { normalizeOrientation, type Orientation } from '@/backends/size';
import type { TargetSegment } from '@/autoTag/clean';
import { witnessesEnabled, nextEnabled, isColorTrait, tokenKey } from '@/autoTag/visibilityMask';
import { storyBeats, isOtherWorld } from '@/autoTag/wardrobeScene';
import { FORBIDDEN_SUBTAG, serializeImageTag } from '@/st/imageTagRegex';
import {
  CHAR_TAG_FIELDS,
  type CharTagField,
  type CharTagHistoryField,
} from '@/state/charTags';

export interface ImageCharacterPrompt {
  /** Local projection veto only. Not part of the image protocol or a takeOff event. */
  suppressHistory?: readonly import('./wardrobeLayers').GarmentLayer[];
  name: string;
  tag: string;
  nl: string;
  /** 插件仅在局部重写旧楼时标记，避免选段/单槽被扫描成旧图衣着证据。 */
  localOnly?: true;
}

export interface ImageInsertion {
  /** Optional 1-based planner hint. It cannot authorize new evidence or change the insertion point. */
  beat?: number;
  /** 可选的模型语境提示，仅内部用于隔离衣着，不进入生图标签。 */
  world?: 'nonreal';
  /** 模型选择的目标正文位置 ID。 */
  position: string;
  /** 位置 ID 对应的原始物理行(0-based，仅插件内部使用)。 */
  sourceLine: number;
  /** danbooru 短 tag 部分(必填)。 */
  tag: string;
  /** 自然语言部分(可空;ComfyUI「生成自然语言」开启时由模型一并输出)。 */
  nl: string;
  /** 本画面动态负面 tag(可空;仅在 ComfyUI 工作流使用 %negative_prompt% 时要求模型输出)。 */
  negative: string;
  characters: ImageCharacterPrompt[];
  /** 画幅方向:模型只判横/竖,具体像素由用户在后端面板配置。漏给/乱给一律降级竖屏。 */
  size: Orientation;
  /** tag 类型(插件按当前方案定,不是 AI 选的);缺省插画,序列化时也不写。 */
  kind?: 'comic';
  /** 漫画一页的分镜(kind 为 comic 时);tag/nl/negative/characters 此时恒空。 */
  layout?: ComicLayout;
}

export interface ImagePlan {
  images: ImageInsertion[];
  events?: StoryEvent[];
  world?: 'nonreal';
  /** AI 报告的角色库变更(建档/字段更新);调用方负责落库。 */
  changes: CharChange[];
  /** AI 报告的本楼末尾角色衣着与动态状态快照（按楼持久化，不污染永久外貌库）。 */
  wardrobe?: Record<string, string>;
}

const EVENT_OPS = ['wear', 'takeOff', 'handoff', 'break', 'condition', 'scene', 'world'] as const;
export interface StoryEvent {
  p: string;
  op: typeof EVENT_OPS[number];
  who?: string;
  what?: string;
  to?: string;
  value?: string;
  q?: string;
}

/** 每行独立验收。q 若提供，必须是对应原段的短引文，不送给核验器。 */
export function parseStoryEvents(raw: unknown, segments: readonly TargetSegment[]): StoryEvent[] {
  if (!Array.isArray(raw)) return [];
  const text = new Map(segments.map(s => [s.id, s.text]));
  const valid: StoryEvent[] = [];
  for (const row of raw.slice(0, 128)) {
    if (!row || typeof row !== 'object' || Array.isArray(row) || !EVENT_OPS.includes(row.op)) continue;
    const p = typeof row.p === 'string' ? row.p.trim().toUpperCase() : '';
    if (!text.has(p)) continue;
    const event: StoryEvent = { p, op: row.op };
    let malformed = false;
    for (const key of ['who', 'what', 'to', 'value', 'q'] as const) {
      const s = row[key];
      if (s == null || s === '') continue;
      if (typeof s !== 'string' || s.length > 96 || /[<>\r\n]/.test(s)) { malformed = true; break; }
      if (s.trim()) event[key] = s.trim();
    }
    if (malformed || (event.q && !text.get(p)!.includes(event.q))) continue;
    const { op, who, what, value, to } = event;
    if (!what && !value) continue;
    if (op === 'world' && !isOtherWorld(value ?? what) &&
      !/^(?:real|reality|present|main|现实|当下|主线)$/i.test(value ?? what!)) continue;
    if (op !== 'world' && op !== 'scene' && op !== 'break' && !who) continue;
    if (op === 'handoff' && (!what || !to || who === to)) continue;
    if (op === 'break' && !what) continue;
    valid.push(event);
    if (valid.length === 32) break;
  }
  return valid;
}

/** AI 输出的单条角色变更(宽松形状;解析后字段全部合法才保留)。 */
export interface CharChange {
  name: string;
  /** 'new' = 建档;其余为字段名/整串/自然语言。 */
  field: CharTagHistoryField;
  value: string;
  /** 自然语言外貌句(new 建档时可附带)。 */
  nl?: string;
  reason: string;
  /**
   * 永久变化开始生效的位置。建档(new)不受此约束——角色的固定外貌是本楼全程
   * 成立的事实,不是「从某处开始」的变化,这里只作记录与排序用。
   */
  position: string;
  /** position 对应的原始物理行(0-based,仅插件内部使用)。 */
  sourceLine: number;
}

const HISTORY_FIELDS: ReadonlySet<string> = new Set([
  'fandom',
  'sex',
  'hair',
  'eyes',
  'skin',
  'body',
  'extra',
  'outfit',
  'new',
  'raw',
  'nl',
]);

interface SourceLine {
  text: string;
  eol: string;
}

function sourceLines(source: string): SourceLine[] {
  const lines: SourceLine[] = [];
  const newline = /\r\n|\n|\r/g;
  let start = 0;
  for (let match = newline.exec(source); match; match = newline.exec(source)) {
    lines.push({ text: source.slice(start, match.index), eol: match[0] });
    start = match.index + match[0].length;
  }
  lines.push({ text: source.slice(start), eol: '' });
  return lines;
}

function jsonObjects(raw: string): string[] {
  const cleaned = raw.replace(/<think(?:ing)?\b[\s\S]*?<\/think(?:ing)?>/gi, '').trim();
  const candidates: string[] = [];
  for (const match of cleaned.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)) candidates.push(match[1].trim());
  candidates.push(cleaned);

  for (let start = 0; start < cleaned.length; start += 1) {
    if (cleaned[start] !== '{') continue;
    let depth = 0;
    let quoted = false;
    let escaped = false;
    for (let index = start; index < cleaned.length; index += 1) {
      const char = cleaned[index];
      if (quoted) {
        if (escaped) escaped = false;
        else if (char === '\\') escaped = true;
        else if (char === '"') quoted = false;
        continue;
      }
      if (char === '"') quoted = true;
      else if (char === '{') depth += 1;
      else if (char === '}' && --depth === 0) {
        candidates.push(cleaned.slice(start, index + 1));
        break;
      }
    }
  }
  return candidates;
}

function parseObject(raw: string): Record<string, unknown> {
  if (!raw.trim()) throw new Error('空回复');
  for (const candidate of jsonObjects(raw)) {
    try {
      const value: unknown = JSON.parse(candidate);
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        return value as Record<string, unknown>;
      }
    } catch {
      // 尝试下一个候选 JSON 块。
    }
  }
  throw new Error('AI破甲失败或掉格式');
}

/** tag / nl / negative 内容里不允许出现的子标签字面量（口径见 st/imageTagRegex.ts）。 */

function sanitizeContent(value: unknown, field: string, index: number): string {
  const text = typeof value === 'string' ? value.trim().replace(/[\r\n]+/g, ' ') : '';
  if (text && FORBIDDEN_SUBTAG.test(text)) {
    throw new Error(`images[${index}].${field} 不得包含 bbi_image/tag/nl/negative/size 标签`);
  }
  return text;
}

function sanitizeCharacters(value: unknown, imageIndex: number): ImageCharacterPrompt[] {
  if (!Array.isArray(value)) return [];
  const characters: ImageCharacterPrompt[] = [];
  for (let index = 0; index < value.length && characters.length < 32; index += 1) {
    const raw = value[index];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const item = raw as Record<string, unknown>;
    try {
      const name = sanitizeContent(item.name, `characters[${index}].name`, imageIndex);
      const tag = sanitizeContent(item.tag ?? item.prompt, `characters[${index}].tag`, imageIndex);
      const nl = sanitizeContent(item.nl, `characters[${index}].nl`, imageIndex);
      if (name && tag) characters.push({ name, tag, nl });
    } catch {
      // A malformed character prompt must not discard an otherwise valid image plan.
    }
  }
  return characters;
}

function sanitizePosition(value: unknown, index: number): string {
  const position = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if (!position) throw new Error(`images[${index}].position 不能为空`);
  if (!/^P\d+$/.test(position)) throw new Error(`images[${index}].position 必须是目标正文中的 P编号`);
  return position;
}

/**
 * 解析并严格校验模型给出的“目标位置 ID + 提示词”列表。tag 必填;nl/negative 选填。
 * size 一律容忍:归一不出就当竖屏——为它抛错会白白吃掉 runner 的重试次数。
 * 图片超过上限时本地硬截断;少于用户明确设置的下限则抛错,交给 runner 重试。
 * changes 全程宽容:单条坏就丢弃,绝不连累 images——角色档案漏一条只是这个角色本轮
 * 没锚定,为它作废整次输出会连图一起没有,那是更坏的结果。
 */
export function parseImagePlan(
  raw: string,
  segments: TargetSegment[],
  minImages: number,
  maxImages: number,
): ImagePlan {
  const parsed = parseObject(raw);
  if (!Array.isArray(parsed.images)) throw new Error('AI破甲失败或掉格式');
  const normalizedMax = Math.max(1, Math.floor(Number(maxImages)) || 1);
  const normalizedMin = Math.min(
    normalizedMax,
    Math.max(0, Math.floor(Number(minImages)) || 0),
  );
  const positions = new Map(segments.map(segment => [segment.id, segment.sourceLine]));

  const images: ImageInsertion[] = [];
  for (let index = 0; index < parsed.images.length; index += 1) {
    const item = parsed.images[index];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`images[${index}] 必须是对象`);
    }
    const entry = item as Record<string, unknown>;
    const position = sanitizePosition(entry.position ?? entry.id, index);
    const sourceLine = positions.get(position);
    if (sourceLine === undefined) {
      throw new Error(`images[${index}].position=${position} 不在目标正文可选位置中`);
    }
    // 兼容模型按旧协议/习惯返回 prompt 键的情况
    const tag = sanitizeContent(entry.tag ?? entry.prompt, 'tag', index);
    if (!tag) throw new Error(`images[${index}].tag 不能为空`);
    const nl = sanitizeContent(entry.nl, 'nl', index);
    const negative = sanitizeContent(entry.negative ?? entry.negative_prompt, 'negative', index);
    const characters = sanitizeCharacters(entry.characters, index);
    // 兼容模型按习惯返回 orientation / aspect 键
    const size = normalizeOrientation(entry.size ?? entry.orientation ?? entry.aspect);
    const fixed = lintAndFixFrame(tag, nl, characters, size);
    const other = [entry.world, entry.timeline, entry.context, entry.worldline].some(isOtherWorld);
    const beat =
      witnessesEnabled() &&
      typeof entry.beat === 'number' &&
      Number.isSafeInteger(entry.beat) &&
      entry.beat > 0 &&
      storyBeats(segments.find((s) => s.id === position)?.text ?? '')[entry.beat - 1]?.phase === 'actual'
        ? entry.beat
        : undefined;
    images.push({
      position,
      sourceLine,
      ...(beat ? { beat } : {}),
      tag: fixed.tag,
      nl: fixed.nl,
      negative,
      characters: fixed.characters,
      size: fixed.size,
      ...(other ? { world: 'nonreal' as const } : {}),
    });
  }

  const limitedImages = images.slice(0, normalizedMax);
  if (limitedImages.length < normalizedMin) {
    throw new Error(
      `AI 返回了 ${limitedImages.length} 张图片，少于设置的最少图片数 ${normalizedMin}`,
    );
  }

  const wardrobe = parseWardrobe(parsed.wardrobe);
  const events = parseStoryEvents(parsed.events, segments);
  return {
    images: limitedImages,
    ...(events.length ? { events } : {}),
    ...([parsed.world, parsed.timeline, parsed.context, parsed.worldline].some(isOtherWorld)
      ? { world: 'nonreal' as const } : {}),
    changes: parseChanges(parsed.changes, positions),
    ...(wardrobe ? { wardrobe } : {}),
  };
}

/**
 * 代码级确定性后处理(兜底修掉提示词偶发违规,零副作用):
 * 1. Base 规范化: `side view` -> `from side`; 多人帧去掉误写的 `solo`; 1M1F NSFW 自动补 `hetero`
 * 2. 旁观禁 POV + POV 防遮挡: >=2 完整人物互看时自动去 `pov`; 男主显头(`back of head`/`profile`)去 `pov`;
 *    保留 `pov` 时剔除冲突外部角(`three-quarter view`/`from side`/`over-the-shoulder`)并剥离 POV 局部男块的全身/头部词
 * 3. 下体特写防倒立: `pussy focus`/`crotch focus` + `close-up` 自动移除 `pov`/`from above`/`high angle` 并补 `straight-on, from below`
 * 4. 人物关系闭环: 2 人帧中单边落单的 `source#X`/`target#X` 自动给另一方补齐配对
 * 5. 景别裁切: `upper body` 剔除下半身插入词(口交除外); `upper body`/`cowboy shot` 剔除画外脚部词
 * 6. A02 闭眼冲突 & 防畸形手: 独立 `closed eyes` 删虹膜色/视线/`ahegao`; `messy hands`/`oily hands` 清洗
 */
export function observerView(nl:string) {
  return /\b(?:first[ -]person(?: (?:eye[ -]level|close[ -]up|low angle|high angle|wide|camera)){0,2} (?:view|perspective|pov)|viewer['’]s)\b/i.test(nl);
}

// 只移除明确要求渲染的题字，保留旗帜等载体、人物姓名和正常的中文叙述。
const hanLiteral = String.raw`["'“‘「『（(]?\p{Script=Han}+(?: +\p{Script=Han}+)*["'”’」』）)]?`;
const chineseLabel = String.raw`(?:(?:bold|gold(?:en)?|large|red|black|white)[ _]+){0,4}chinese[ _]+(?:text|characters)(?![a-z])`;
const inscription = String.raw`(?:\s+(?:reading|saying|that reads?|that says?))?(?:\s*[:：])?[ _]*${hanLiteral}`;
const chineseLettering = new RegExp(
  String.raw`(?:\b(?:with|bearing|featuring|displaying|showing)\s+)?`
  + String.raw`(?:${hanLiteral}\s+in\s+${chineseLabel}|\b${chineseLabel}(?:${inscription})?)`,
  'giu',
);

const combatContext = /\b(?:(?:long|broad|great|short)?swords?|daggers?|knife|knives|katana|weapons?|combat|battle(?:fields?|s)?|wound(?:ed|s|ing)?|injur(?:ed|y|ies)|stab(?:s|bed|bing)?|slash(?:es|ed|ing)?|(?:sword)?fight(?:s|ing)?|corpses?|dead|bandag(?:es?|ed|ing))\b|战斗|打斗|厮杀|刀伤|受伤|伤口|刀剑|持刀|持剑|匕首|尸体|绷带/i;
const bloodOnBed = /\bblood(?:[ _-]?stains?)?[ _]+on[ _]+(?:(?:the|a|his|her|their)[ _]+)?(?:white[ _]+)?(?:bed[ _]?sheets?|sheets?|bed)\b/gi;

function isGroupShot(baseTags: string[]) {
  let girls = 0, boys = 0;
  for (const tag of baseTags) {
    const key = tokenKey(tag);
    if (/^multiple (?:girls|boys|people)$/.test(key)) return true;
    const count = key.match(/^(\d+)\s*(girls?|boys?|people)$/);
    if (!count) continue;
    const n = Number(count[1]);
    if (n >= 3) return true;
    if (count[2].startsWith('girl')) girls = Math.max(girls, n);
    if (count[2].startsWith('boy')) boys = Math.max(boys, n);
  }
  return girls + boys >= 3;
}

export function lintAndFixFrame(
  rawBaseTag: string,
  rawBaseNl: string,
  rawCharacters: ImageCharacterPrompt[],
  rawSize: Orientation,
): { tag: string; nl: string; characters: ImageCharacterPrompt[]; size: Orientation } {
  // 先检查整帧，角色块里的武器或伤势也能保护 Base 的战损细节，反之亦然。
  const inCombat = [rawBaseTag, rawBaseNl, ...rawCharacters.flatMap(ch => [ch.tag, ch.nl])]
    .some(s => s && combatContext.test(s.replace(/_/g, ' ')));
  const cleanVisualText = (value: string) => {
    if (!value) return value;
    if (/chinese[ _]+(?:text|characters)/i.test(value)) {
      value = value.replace(chineseLettering, '').replace(/\s+([.,!?])/g, '$1').replace(/\s{2,}/g, ' ').trim();
      if (/^(?:[+-]?[\d.]+::::|[.,!?])$/.test(value)) return '';
    }
    return inCombat ? value : value.replace(bloodOnBed, 'tiny faint red spot');
  };
  const splitTags = (s: string) => s.split(',').map(t => cleanVisualText(t.trim())).filter(Boolean);
  const dedup = (arr: string[]) => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of arr) {
      const key = item.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(item);
      }
    }
    return out;
  };

  let baseTags = splitTags(rawBaseTag).flatMap(t => {
    if (/^side view$/i.test(t)) return ['from side'];
    // 防 NAI 4.5 画风退化成平涂简笔画：空洞的 soft ambient indoor lighting 升级为有明暗层次的室内光
    if (/^soft ambient indoor lighting$/i.test(t)) return ['warm indoor lighting', 'soft shadows', 'detailed background'];
    return [t];
  });
  let baseNl = cleanVisualText(rawBaseNl)
    // NAI 4.5/V5 中整句包裹双引号会被解析为「画面内要画出来的文字」，普通叙事句严禁整句套引号！
    .replace(/^["“]([^"”]+)["”]$/g, '$1')
    .trim();
  let size: Orientation = rawSize;

  const chars = rawCharacters.map(ch => ({
    ...ch,
    nl: cleanVisualText(ch.nl),
    tags: splitTags(ch.tag).map(t => {
      if (/^1girl$/i.test(t)) return 'girl';
      if (/^1boy$/i.test(t)) return 'boy';
      return t;
    }),
  }));

  if (chars.length >= 3 || isGroupShot(baseTags)) {
    const keep = (t: string) => !/^(?:foreground (?:blur|blurred|blurry|out of focus)|(?:blurred|blurry|out of focus) foreground)$/.test(tokenKey(t));
    baseTags = baseTags.filter(keep);
    for (const ch of chars) ch.tags = ch.tags.filter(keep);
  }

  const isPartialObserverBlock = (tags: string[]) =>
    tags.some(t =>
      /^(head out of frame|pov crotch|pov penis|pov hands|pov hand)$/i.test(t)
      || /(?:forearms?|hands?|arms?)\s+reaching|neck visible at lower edge/i.test(t),
    );

  const hasMulti = (baseTags.some(t => /^([2-9]\d*(?:girls|boys)|1boy|[2-9]\d*boys)$/i.test(t))
    && baseTags.some(t => /^([1-9]\d*girls?)$/i.test(t)))
    || baseTags.some(t => /^[2-9]\d*(?:girls|boys)$/i.test(t));
  if (hasMulti) {
    baseTags = baseTags.filter(t => !/^solo$/i.test(t));
  }

  // 1. 下体特写防倒立 & 防分屏(NAI 4.5 实测验证):
  //    pussy focus / crotch focus + close-up 禁用 pov / from above / from below / high angle / lower body,
  //    统一为 straight-on, front view, 并把女角块里的 lying on back 换为 sitting on bed, leaning back 锚定正放方向
  const isLowerCloseUp = baseTags.some(t => /^(pussy focus|crotch focus)$/i.test(t))
    && baseTags.some(t => /^close-up$/i.test(t));
  if (isLowerCloseUp) {
    baseTags = baseTags.filter(t => !/^(pov|from above|from below|high angle|from slightly above|lower body)$/i.test(t));
    if (!baseTags.some(t => /^straight-on$/i.test(t))) {
      const idx = baseTags.findIndex(t => /^close-up$/i.test(t));
      baseTags.splice(idx >= 0 ? idx : baseTags.length, 0, 'straight-on', 'front view');
    } else if (!baseTags.some(t => /^front view$/i.test(t))) {
      const idx = baseTags.findIndex(t => /^straight-on$/i.test(t));
      baseTags.splice(idx + 1, 0, 'front view');
    }
    for (const ch of chars) {
      if (ch.tags.some(t => /^girl$/i.test(t))) {
        ch.tags = ch.tags.flatMap(t => (/^lying on back$/i.test(t) ? ['sitting on bed', 'leaning back'] : [t]));
        if (!ch.tags.some(t => /^navel$/i.test(t))) ch.tags.push('navel', 'stomach');
      }
    }
    if (baseNl) {
      baseNl = baseNl
        .replace(/First-person close-up view looking down at/gi, 'Upright front-facing close-up view centered on')
        .replace(/\blooking down at\b/gi, 'looking straight at');
    }
  }

  // 2. 旁观他人互动禁 POV + 男主显头禁 POV + 双人深吻/互吻禁 POV（眼位 POV 看不见自己的嘴，必翻车成手捂脸或空气吻！）
  const kissLipRe = /^(?:kiss|french kiss|deep kiss|mutual#kiss|(?:source|target)#(?:kiss|french kiss))$/i;
  const kissNonLipRe = /^(?:kissing viewer|forehead kiss|cheek kiss|hand kiss|neck kiss|kissing toes|foot licking)$/i;
  const isMutualLipKiss =
    chars.length >= 2
    && (baseTags.some(t => kissLipRe.test(t)) || chars.some(ch => ch.tags.some(t => kissLipRe.test(t))))
    && !baseTags.some(t => kissNonLipRe.test(t))
    && !chars.some(ch => ch.tags.some(t => kissNonLipRe.test(t)));
  if (isMutualLipKiss && baseTags.some(t => /^pov$/i.test(t))) {
    baseTags = baseTags.filter(t => !/^(?:pov|pov hands|pov hand|from slightly above|from above|high angle)$/i.test(t));
    if (!baseTags.some(t => /^(?:from side|three-quarter(?: side| front)? view)$/i.test(t))) {
      baseTags.push('three-quarter view');
    }
    if (baseNl) {
      baseNl = baseNl
        .replace(/\bFirst-person\s+(?:close-up\s+)?view\b/gi, 'Three-quarter view')
        .replace(/\bFirst-person\s+close-up\b/gi, 'Three-quarter close-up');
    }
    for (const ch of chars) {
      if (ch.tags.some(t => /^boy$/i.test(t)) && isPartialObserverBlock(ch.tags)) {
        ch.tags = ch.tags.filter(t => !/^(?:head out of frame|pov hands|pov hand)$/i.test(t));
        if (!ch.tags.some(t => /^(?:profile|three-quarter view)$/i.test(t))) {
          ch.tags.push('profile');
        }
      }
    }
  }

  const fullCharCount = chars.filter(ch => !isPartialObserverBlock(ch.tags)).length;
  const hasMaleHeadVisible = chars.some(ch => {
    const isMale = ch.tags.some(t => /^boy$/i.test(t));
    return isMale && ch.tags.some(t => /^(back of head|profile)$/i.test(t));
  });
  const observerOnScreen =
    chars.some(
      (c) =>
        (/^(?:观察者|我|viewer|observer|pov character)$/i.test(c.name) && !isPartialObserverBlock(c.tags)) ||
        c.tags.some((t) => /^(?:visible viewer|observer in frame|viewer in frame)$/i.test(t)),
    ) || /\b(?:viewer|observer) (?:is )?(?:visible|in frame|on screen)|\bthird[ -]person\b/i.test(baseNl);
  const outsideObserver =
    observerView(baseNl) &&
    !observerOnScreen &&
    !chars.some((c) => c.tags.some((t) => /^(?:mutual#|looking at each other|kissing each other)/i.test(t)));
  if (
    (hasMaleHeadVisible && (!nextEnabled() || !outsideObserver)) ||
    observerOnScreen ||
    (fullCharCount >= 2 && !outsideObserver)
  ) {
    baseTags = baseTags.filter((t) => !/^pov$/i.test(t));
  }

  // 3. 保留 POV 时移除冲突外部视角词,并清理局部男块的全身/头部泄漏词
  const stillPov = baseTags.some(t => /^pov$/i.test(t));
  if (stillPov) {
    const conflictExtRe = /^(three-quarter(?: side| front)? view|from side|over-the-shoulder)$/i;
    baseTags = baseTags.filter(t => !conflictExtRe.test(t));
    const footFocus = baseTags.some(t => tokenKey(t) === 'foot focus') && !baseTags.some(t => tokenKey(t) === 'pov crotch');
    const shot = footFocus ? 'medium shot' : 'cowboy shot';
    baseTags = baseTags.map(t => tokenKey(t) === 'full body' ? shot : t);
  }

  // 4. 单女/无男主块时严禁出现 pov crotch / pov penis
  const hasMaleBlock = chars.some(ch => ch.tags.some(t => /^boy$/i.test(t)));
  if (!hasMaleBlock || baseTags.some(t => /^solo$/i.test(t))) {
    baseTags = baseTags.filter(t => !/^(pov crotch|pov penis)$/i.test(t));
  }

  // 5. 1M1F NSFW 自动补 hetero
  const hasFemaleBlock = chars.some(ch => ch.tags.some(t => /^girl$/i.test(t)));
  const nsfwAnchorRe = /^(sex|vaginal|anal|missionary|doggystyle|cowgirl position|fellatio|handjob|footjob|paizuri|cunnilingus|foot licking|breast sucking|breast grab|squirting|thighjob|fingering)$/i;
  const isNsfwScene = baseTags.some(t => nsfwAnchorRe.test(t))
    || chars.some(ch => ch.tags.some(t => /^(?:source|target)#(?:sex|vaginal|anal|fellatio|handjob|footjob|paizuri|cunnilingus|foot licking|breast sucking|breast grab|thighjob)$/i.test(t)));
  if (hasFemaleBlock && hasMaleBlock && isNsfwScene && !baseTags.some(t => /^hetero$/i.test(t))) {
    const countIdx = baseTags.findIndex(t => /^\d+(?:girls?|boys?)$/i.test(t));
    let insertAt = countIdx >= 0 ? countIdx + 1 : 0;
    while (insertAt < baseTags.length && /^\d+(?:girls?|boys?)$/i.test(baseTags[insertAt])) insertAt += 1;
    baseTags.splice(insertAt, 0, 'hetero');
  }

  // 6. 2 人帧单边 source#/target# 自动补配对（先过滤掉镜头词/非互动词如 target#pussy focus）
  const invalidActionTargetRe = /^(?:source|target)#(?:pussy focus|crotch focus|foot focus|girl focus|undressing|looking at another|close-up)$/i;
  for (const ch of chars) {
    ch.tags = ch.tags.filter(t => !invalidActionTargetRe.test(t));
  }
  if (chars.length === 2) {
    const [a, b] = chars;
    const syncPair = (from: typeof a, to: typeof b) => {
      for (const t of from.tags) {
        const ms = t.match(/^source#(.+)$/i);
        if (ms) {
          const act = ms[1].trim();
          const want = `target#${act}`;
          if (!to.tags.some(x => x.toLowerCase() === want.toLowerCase())) to.tags.push(want);
        }
        const mt = t.match(/^target#(.+)$/i);
        if (mt) {
          const act = mt[1].trim();
          const want = `source#${act}`;
          if (!to.tags.some(x => x.toLowerCase() === want.toLowerCase())) to.tags.push(want);
        }
      }
    };
    syncPair(a, b);
    syncPair(b, a);
  }

  // 7. 高危几何兜底(基于 159 张 NAI V4.5 社区高赞作品 + 实图验证):
  //    (a) piggyback 冠军配方：portrait + cowboy shot + three-quarter view + piggyback, carrying, -1::full body::
  //        配合原生 source#piggyback / target#piggyback（淘汰 full body 避免 4 条腿重叠长出第 3 只鞋，淘汰冗长自造手部微操词！）
  //    (b) missionary 非 POV 外部视角禁止 from above 拍男主大后背挡死画面，自动转开放侧角 from side + landscape
  //    (c) cunnilingus 非 POV 外部视角确保 from side + landscape，并剔除男块容易串词到女角嘴边的 tongue out
  //    (d) grabbing another's collar / clothes pull（非 kabedon）剔除冲突的 against wall（防头顶墙上长出壁咚拳头）
  //    (e) foot licking（非纯 POV）强制 landscape 并删 legs on another's shoulders 与重叠 sex/vaginal
  //    (f) 非镜面场景（Base 无 mirror）禁 looking at reflection（防落地窗外克隆人）
  //    (g) POV 后入抓双马尾单写 right arm 自动规范为对称双手（防同侧两只右手）
  const isPiggyback = baseTags.some(t => /^piggyback$/i.test(t))
    || chars.some(ch => ch.tags.some(t => /^(?:(?:source|target)#)?piggyback|carrying another on back|carrying another piggyback$/i.test(t)));
  if (isPiggyback) {
    size = 'portrait';
    baseTags = baseTags.filter(t => !/^(from behind|three-quarter rear view|full body|from side|upper body|medium shot)$/i.test(t));
    if (!baseTags.some(t => /^piggyback$/i.test(t))) baseTags.splice(2, 0, 'piggyback');
    if (!baseTags.some(t => /^carrying$/i.test(t))) baseTags.splice(3, 0, 'carrying');
    if (!baseTags.some(t => /^cowboy shot$/i.test(t))) baseTags.splice(4, 0, 'cowboy shot');
    if (!baseTags.some(t => /^three-quarter view$/i.test(t))) baseTags.splice(5, 0, 'three-quarter view');
    if (!baseTags.some(t => /^-1::full body::$/i.test(t))) baseTags.push('-1::full body::');
    const verbosePiggyHandRe = /^(?:arms behind back|hands cupping another's buttocks|hands under another's thighs|cradling another's knees from underneath|carrying another on back|carrying another piggyback|riding on another's back)$/i;
    for (const ch of chars) {
      ch.tags = ch.tags.filter(t => !verbosePiggyHandRe.test(t));
      if (ch.tags.some(t => /^boy$/i.test(t))) {
        if (!ch.tags.some(t => /^source#piggyback$/i.test(t))) ch.tags.push('source#piggyback');
      } else if (ch.tags.some(t => /^girl$/i.test(t))) {
        ch.tags = ch.tags.filter(t => !/^piggyback$/i.test(t));
        if (!ch.tags.some(t => /^target#piggyback$/i.test(t))) ch.tags.push('target#piggyback');
        if (!ch.tags.some(t => /^arms around another's neck$/i.test(t))) ch.tags.push('arms around another\'s neck');
      }
    }
  }

  // (b) 外部第三人称传教士防男主正后背挡死画面：非 POV 时禁用正上方 from above，改为开放侧角 from side + landscape
  const isMissionary = baseTags.some(t => /^missionary$/i.test(t));
  if (isMissionary && !stillPov && baseTags.some(t => /^(?:from above|high angle)$/i.test(t))) {
    size = 'landscape';
    baseTags = baseTags.map(t => (/^(?:from above|high angle)$/i.test(t) ? 'from side' : t));
  }

  // (c) 外部舔私处防后脑勺遮挡 & 防男方 tongue out 串词到女角嘴边
  const isCunnilingus = baseTags.some(t => /^cunnilingus$/i.test(t))
    || chars.some(ch => ch.tags.some(t => /^(?:source|target)#cunnilingus$/i.test(t)));
  if (isCunnilingus && !stillPov) {
    size = 'landscape';
    baseTags = baseTags.filter(t => !/^(?:from above|from front|high angle)$/i.test(t));
    if (!baseTags.some(t => /^from side$/i.test(t))) baseTags.push('from side');
    for (const ch of chars) {
      if (ch.tags.some(t => /^boy$/i.test(t))) {
        ch.tags = ch.tags.filter(t => !/^(?:tongue out|back of head)$/i.test(t));
      }
    }
  }

  // (d) 揪衣领（非壁咚）剔除冲突的 against wall，防在头顶墙上长出多余壁咚拳头
  const isCollarGrab = baseTags.some(t => /^grabbing another's collar$/i.test(t))
    || chars.some(ch => ch.tags.some(t => /^(?:(?:source|target)#)?grabbing another's collar$/i.test(t)));
  const isKabedon = baseTags.some(t => /^kabedon$/i.test(t))
    || chars.some(ch => ch.tags.some(t => /^(?:(?:source|target)#)?kabedon$/i.test(t)));
  if (isCollarGrab && !isKabedon) {
    for (const ch of chars) {
      ch.tags = ch.tags.filter(t => !/^against wall$/i.test(t));
    }
  }

  const isFootLicking = baseTags.some(t => /^foot licking$/i.test(t))
    || chars.some(ch => ch.tags.some(t => /^(?:source|target)#foot licking$/i.test(t)));
  if (isFootLicking && !stillPov) {
    size = 'landscape';
    // 单帧单重几何：foot licking 严禁与 sex/vaginal 叠放（NAI 4.5 会导致肢体扭曲与多余器官）
    baseTags = baseTags.filter(t => !/^(sex|vaginal|missionary|doggystyle)$/i.test(t));
    for (const ch of chars) {
      ch.tags = ch.tags
        .filter(t => !/^(legs on another's shoulders|legs up|both legs raised|sex|vaginal|(?:source|target)#(?:sex|vaginal))$/i.test(t))
        .map(t => (/^sucking toes$/i.test(t) ? 'licking another\'s toes' : t));
      // 锁定单腿连续伸出 + 另一条腿平放床上，杜绝双腿凌空纠缠产生“凭空多出一只断脚”
      // 注意 2girls 百合舔脚场景（F22#5）：绝不给跪着舔脚的主动方（source#foot licking / kneeling）塞伸腿词，并主动清掉已误带的伸腿词！
      const isFootLicker = ch.tags.some(t => /^(?:source#foot licking|kneeling|licking another's toes)$/i.test(t));
      if (isFootLicker) {
        ch.tags = ch.tags.filter(t => !/^(?:one leg extended forward|other leg flat on bed)$/i.test(t));
      } else if (ch.tags.some(t => /^girl$/i.test(t))) {
        if (!ch.tags.some(t => /one leg extended|one leg raised/i.test(t))) {
          ch.tags.push('one leg extended forward');
        }
        if (!ch.tags.some(t => /other leg flat/i.test(t))) {
          ch.tags.push('other leg flat on bed');
        }
      }
    }
  }

  // (h) mating press 防混写 missionary 及侧角折叠腿穿模（F11#5）
  const isMatingPress = baseTags.some(t => /^mating press$/i.test(t))
    || chars.some(ch => ch.tags.some(t => /^mating press$/i.test(t)));
  if (isMatingPress) {
    baseTags = baseTags.filter(t => !/^missionary$/i.test(t));
    const hasShoulderLegs = chars.some(ch => ch.tags.some(t => /^legs on another's shoulders$/i.test(t)));
    if (hasShoulderLegs && baseTags.some(t => /^from side$/i.test(t))) {
      baseTags = baseTags.map(t => (/^from side$/i.test(t) ? 'three-quarter view' : t));
    }
  }

  // (i) 窄空间站姿后入侧拍防男主重影双头（F35#2）：保留 profile 单一头向，移除冲突的 looking at another
  const isStandingFromBehindSide = baseTags.some(t => /^standing sex$/i.test(t))
    && baseTags.some(t => /^sex from behind$/i.test(t))
    && baseTags.some(t => /^from side$/i.test(t));
  if (isStandingFromBehindSide) {
    for (const ch of chars) {
      if (
        ch.tags.some(t => /^boy$/i.test(t))
        && ch.tags.some(t => /^profile$/i.test(t))
        && ch.tags.some(t => /^standing behind another$/i.test(t))
      ) {
        ch.tags = ch.tags.filter(t => !/^looking at another$/i.test(t));
      }
    }
  }

  // (j) 同角色语义重复 source#/target# 去重 & 背后抱揉胸去多余抱腰手（F8#4 / F9#1 / F5#3 防第三只手）
  const isPovCowgirl = stillPov && baseTags.some(t => /^cowgirl position$/i.test(t));
  for (const ch of chars) {
    const hasBreastGrabSource = ch.tags.some(t => /^source#breast grab$/i.test(t));
    const hasBreastGrabTarget = ch.tags.some(t => /^target#breast grab$/i.test(t));
    if (hasBreastGrabSource) {
      ch.tags = ch.tags.filter(t => !/^source#grabbing another's breasts?$/i.test(t));
    }
    if (hasBreastGrabTarget) {
      ch.tags = ch.tags.filter(t => !/^target#grabbing another's breasts?$/i.test(t));
    }
    const isBehindGropeMale = ch.tags.some(t => /^boy$/i.test(t))
      && ch.tags.some(t => /^(?:standing behind another|behind another)$/i.test(t))
      && ch.tags.some(t => /^(?:source#breast grab|hands on another's breasts?|hands on another's chest)$/i.test(t));
    if (isBehindGropeMale) {
      ch.tags = ch.tags.filter(t => !/^arms around another's (?:torso|waist)$/i.test(t));
    }
    if (
      isPovCowgirl
      && ch.tags.some(t => /^boy$/i.test(t))
      && ch.tags.some(t => /^hands on another's breasts?$/i.test(t))
    ) {
      ch.tags = ch.tags.filter(t => !/^pov hands$/i.test(t));
    }
  }

  const hasMirror = baseTags.some(t => /^mirror$/i.test(t));
  if (!hasMirror) {
    for (const ch of chars) {
      ch.tags = ch.tags.filter(t => !/^looking at reflection$/i.test(t));
      if (ch.nl) {
        ch.nl = ch.nl.replace(/\bas she catches her own reflection\b/gi, 'looking slightly to the side');
      }
    }
  }

  const isPovDoggyTwintails = stillPov
    && baseTags.some(t => /^doggystyle$/i.test(t))
    && chars.some(ch => ch.tags.some(t => /^(?:high )?twintails$/i.test(t)));
  if (isPovDoggyTwintails) {
    for (const ch of chars) {
      if (ch.tags.some(t => /^girl$/i.test(t))) {
        ch.tags = ch.tags.map(t => (/^twintails$/i.test(t) ? 'high twintails' : t));
      }
      if (ch.tags.some(t => /^boy$/i.test(t))
        && ch.tags.some(t => /right (?:arm|hand) reaching/i.test(t))
        && !ch.tags.some(t => /left (?:arm|hand)/i.test(t))) {
        ch.tags = ch.tags.flatMap(t => {
          if (/right (?:arm|hand) reaching/i.test(t)) return ['both hands reaching from bottom left and bottom right'];
          if (/^grabbing another's hair$/i.test(t)) return ['grabbing another\'s twintails'];
          return [t];
        });
      }
    }
  }

  // 8. 景别裁切 + 闭眼清洗 + POV 男块去全身词 + 防畸形手 + 光脚防鞋袜词污染
  const isUpperBody = baseTags.some(t => /^upper body$/i.test(t));
  const isCowboy = baseTags.some(t => /^cowboy shot$/i.test(t));
  const isMediumShot = baseTags.some(t => /^medium shot$/i.test(t));
  const isFellatio = baseTags.some(t => /^fellatio$/i.test(t));
  const hasLowerFocus = baseTags.some(t => /^(foot focus|lower body|full body|pov crotch|pussy focus|crotch focus)$/i.test(t));

  const lowerBodyActRe = /^(missionary|doggystyle|sex|vaginal|anal|(?:source|target)#(?:sex|vaginal|anal))$/i;
  const offFrameFootRe = /^(curled toes|barefoot|no shoes|toes)$/i;
  const offFrameShoeRe = /(?:ankle strap heels|high heels|low heels|heels|loafers|sneakers|running shoes?|shoes|boots)$/i;
  const gazeRe = /^looking\s+(?:at|away|down|up|back|to the side|over shoulder)/i;
  const povMaleLeakRe = /^(standing|sitting|sitting on bed|sitting on bathtub edge|sitting on chair|short\s+\w+\s+hair|layered hair|forehead|profile|back of head)$/i;

  if (isUpperBody && !hasLowerFocus && !isFellatio) {
    baseTags = baseTags.filter(t => !lowerBodyActRe.test(t));
  }

  const closed = (t: string) => /^(?:closed eyes|eyes closed|eyes shut|shut eyes|eyes tightly closed|tightly closed eyes)$/.test(tokenKey(t));
  const soloClosed = !hasMulti && chars.length <= 1 && baseTags.some(closed);
  if (soloClosed || (!hasMulti && chars.length === 1 && chars[0].tags.some(closed))) {
    baseTags = baseTags.filter(t => !isColorTrait(tokenKey(t), 'eyes'));
  }
  const fixedChars: ImageCharacterPrompt[] = chars.map(ch => {
    let cTags = ch.tags.map(t => (/^(messy hands|oily hands)$/i.test(t) ? 'hands raised' : t));
    const isMale = cTags.some(t => /^boy$/i.test(t));
    const hasClosedEyes = soloClosed || cTags.some(closed);
    if (hasClosedEyes) {
      cTags = cTags.filter(t => !isColorTrait(tokenKey(t), 'eyes') && !gazeRe.test(tokenKey(t)) && !/^ahegao$/i.test(t));
    }
    if (stillPov && isMale && isPartialObserverBlock(cTags)) {
      cTags = cTags.filter(t => !povMaleLeakRe.test(t));
      if (!cTags.some(t => /^head out of frame$/i.test(t))) {
        const boyIdx = cTags.findIndex(t => /^boy$/i.test(t));
        cTags.splice(boyIdx >= 0 ? boyIdx + 1 : 0, 0, 'head out of frame');
      }
    }
    // 非 POV 外部视角下，全身/半身入镜角色严禁混入 POV 画外伸手词（防画面底角凭空长出多余鬼手）
    if (!stillPov) {
      cTags = cTags.filter(t => !/^(?:both hands|single (?:left|right) hand|(?:left|right) (?:hand|arm)|forearms?)\s+reaching from (?:bottom|lower)/i.test(t));
    }
    if (isUpperBody && !hasLowerFocus && !isFellatio) {
      cTags = cTags.filter(t => !lowerBodyActRe.test(t));
    }
    if ((isUpperBody || isCowboy) && !hasLowerFocus) {
      cTags = cTags.filter(t => !offFrameFootRe.test(t));
    }
    // medium shot / cowboy shot / upper body（无 full body/foot focus 时）剔除画外鞋款词，防止 3人同框被强拉成全身小人并冲垮画师串画风！
    if ((isUpperBody || isCowboy || isMediumShot) && !hasLowerFocus && !isFootLicking) {
      cTags = cTags.filter(t => !offFrameShoeRe.test(t));
    }
    // 单脚光脚防词污染：当角色块明确写 barefoot/bare foot 时，严禁同块混写 single shoe/sock/sneaker（NAI 会把鞋画到光脚上！）
    if (cTags.some(t => /^(?:barefoot|bare foot|barefoot on one foot)$/i.test(t))) {
      cTags = cTags.filter(t => !/^(?:single\s+)?(?:white\s+|black\s+)?(?:ankle\s+)?(?:socks?|running shoes?|sneakers?|shoes?)$/i.test(t));
    }
    // 互斥体位防 4 条腿（F6_1 实图验证）：leg lock（双腿盘腰夹紧）与 spread legs / m legs 物理互斥，同帧必生两套腿
    if (cTags.some(t => /^leg lock$/i.test(t))) {
      cTags = cTags.filter(t => !/^(?:spread legs|m legs|legs spread)$/i.test(t));
    }
    // POV 俯拍口交防头顶长“悬浮黑屁股”（F5_1 实图验证）：俯拍跪姿口交时画外裤子/长裙词会被模型硬塞进女角脑后上方
    const isHighAnglePovOral = stillPov
      && baseTags.some(t => /^(?:from above|high angle|pov crotch)$/i.test(t))
      && (isFellatio || baseTags.some(t => /^(?:oral|licking penis|imminent oral)$/i.test(t)));
    if (isHighAnglePovOral && !isMale && !isPartialObserverBlock(cTags)) {
      const offFrameOralBottomRe = /^(?:unbuttoned pants|pants down|(?:\w+\s+){0,3}(?:pants|trousers|jeans|shorts|slacks|leggings|long skirt|pleated skirt|knee-length skirt|pencil skirt|miniskirt))$/i;
      cTags = cTags.filter(t => !offFrameOralBottomRe.test(t));
    }
    // 小胸/平胸全裸 + 液体防 NAI 4.5 乳头贴纸/胶带幻觉（F10_4 实图验证）：无遮胸且非背影时显式补 nipples
    const isUnobstructedNudeFront = !isMale
      && cTags.some(t => /^(?:nude|topless)$/i.test(t))
      && !baseTags.some(t => /^(?:from behind|back|pussy focus|crotch focus)$/i.test(t))
      && !cTags.some(t => /^(?:covered nipples|pasties|arm covering breasts|hands on own breasts|from behind|lying on stomach)$/i.test(t));
    if (isUnobstructedNudeFront && !cTags.some(t => /^nipples$/i.test(t))) {
      cTags.push('nipples');
    }
    let cleanedNl = ch.nl
      ? ch.nl.replace(/\b(messy|oily|greasy)\s+hands\b/gi, 'raised hands')
      : ch.nl;
    if (!stillPov && cleanedNl) {
      cleanedNl = cleanedNl.replace(/\breaching(?:\s+symmetrically)?\s+from\s+(?:the\s+)?(?:bottom|lower)\s+left\s+and\s+(?:bottom|lower)\s+right\b/gi, 'reaching forward symmetrically');
    }
    return { name: ch.name, tag: dedup(cTags).join(', '), nl: cleanedNl };
  });

  return { tag: dedup(baseTags).join(', '), nl: baseNl, characters: fixedChars, size };
}

function parseWardrobe(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, string> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const name = k.trim();
    if (!name || typeof v !== 'string') continue;
    const text = v.trim().replace(/[\r\n]+/g, ' ').slice(0, 320);
    if (!text || FORBIDDEN_SUBTAG.test(text)) continue;
    out[name] = text;
    count += 1;
    if (count >= 32) break;
  }
  return count > 0 ? out : undefined;
}

/**
 * 漫画任务的输出:`{"pages":[{position,size,summary,items}],"changes":[…]}`。
 *
 * 整楼精选改编成几页,**页数与每页格数都不设硬上限**(用户明确不要写死;篇幅靠协议里的
 * 「通常 1～2 页」参考量引导,见 prompt.ts 漫画协议);
 * 只要求至少一页——零页等于这次分析白跑,交给 runner 重试。任一页分镜不合法即整体抛错
 * 重试:漫画是连续叙事,悄悄丢掉中间一页比重来一次更糟。
 * 页按正文位置稳定排序:AI 偶尔把页序写乱,插回正文时仍要跟着剧情走。
 */
export function parseComicPlan(raw: string, segments: TargetSegment[]): ImagePlan {
  const parsed = parseObject(raw);
  const pages = Array.isArray(parsed.pages) ? parsed.pages : parsed.images;
  if (!Array.isArray(pages)) throw new Error('AI破甲失败或掉格式');
  if (!pages.length) throw new Error('AI 没有画任何一页漫画');
  const positions = new Map(segments.map(segment => [segment.id, segment.sourceLine]));

  const images: ImageInsertion[] = pages.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`pages[${index}] 必须是对象`);
    }
    const entry = item as Record<string, unknown>;
    const position = sanitizePosition(entry.position ?? entry.id, index);
    const sourceLine = positions.get(position);
    if (sourceLine === undefined) {
      throw new Error(`pages[${index}].position=${position} 不在目标正文可选位置中`);
    }
    const layout = validateComicLayout(entry, `pages[${index}]`);
    const size = normalizeOrientation(entry.size ?? entry.orientation ?? entry.aspect);
    return { position, sourceLine, tag: '', nl: '', negative: '', characters: [], size, kind: 'comic', layout };
  });
  images.sort((left, right) => left.sourceLine - right.sourceLine);

  return { images, changes: parseChanges(parsed.changes, positions) };
}

/**
 * 解析变化生效位置。建档(new)缺位置不是错——它本就全楼生效;
 * 解析不出时回落到首个位置,只用于排序。
 */
function parsePosition(
  value: unknown,
  positions: Map<string, number>,
): { position: string; sourceLine: number } | null {
  const position = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if (!/^P\d+$/.test(position)) return null;
  const sourceLine = positions.get(position);
  if (sourceLine === undefined) return null;
  return { position, sourceLine };
}

function firstPosition(positions: Map<string, number>): { position: string; sourceLine: number } {
  for (const [position, sourceLine] of positions) return { position, sourceLine };
  return { position: '', sourceLine: 0 };
}

/** 建档字段:hair 与 eyes 是二次元身份锚点,缺任一条则该条建档不可用(调用方丢弃)。 */
function parseNewFields(raw: Record<string, unknown>): string | null {
  const fields: Partial<Record<CharTagField, string>> = {};
  for (const field of CHAR_TAG_FIELDS) {
    const value = raw[field];
    const text = typeof value === 'string' ? value.trim().replace(/[\r\n]+/g, ' ') : '';
    if (text) fields[field] = text;
  }
  if (!fields.hair || !fields.eyes) return null;
  return JSON.stringify(fields);
}

function parseChanges(raw: unknown, positions: Map<string, number>): CharChange[] {
  if (!Array.isArray(raw)) return [];
  const out: CharChange[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const o = item as Record<string, unknown>;
    const name = typeof o.name === 'string' ? o.name.trim() : '';
    const fieldRaw = typeof o.field === 'string' ? o.field.trim() : '';
    if (!name || !HISTORY_FIELDS.has(fieldRaw)) continue;
    const field = fieldRaw as CharTagHistoryField;
    const parsedPosition = parsePosition(o.position ?? o.at, positions);
    // 建档全楼生效,位置只作记录,缺失就回落首位;永久变化必须知道从哪生效,位置坏 = 丢弃
    if (!parsedPosition && field !== 'new') continue;
    const { position, sourceLine } = parsedPosition ?? firstPosition(positions);
    let value = typeof o.value === 'string' ? o.value.trim() : '';
    const fields =
      o.fields && typeof o.fields === 'object' && !Array.isArray(o.fields)
        ? (o.fields as Record<string, unknown>)
        : null;
    if (field === 'new') {
      const parsedFields = fields ? parseNewFields(fields) : null;
      if (!parsedFields) continue;
      value = parsedFields;
    }
    const nl = typeof o.nl === 'string' ? o.nl.trim() : '';
    const reason = typeof o.reason === 'string' ? o.reason.trim() : '';
    if (!value && !nl) continue;
    out.push({ name, field, value, nl: nl || undefined, reason, position, sourceLine });
  }
  return out;
}

/** 保持原文及原换行符不变，只在模型选择的位置 ID 对应源码行之后插入 tag。 */
export function injectImageTags(source: string, images: ImageInsertion[]): string {
  if (!images.length) return source;
  const lines = sourceLines(source);
  const byLine = new Map<number, ImageInsertion[]>();
  for (const image of images) {
    if (!Number.isInteger(image.sourceLine) || image.sourceLine < 0 || image.sourceLine >= lines.length) {
      throw new Error(`位置 ${image.position} 对应的原始物理行已失效`);
    }
    const line = image.sourceLine;
    const list = byLine.get(line) ?? [];
    list.push(image);
    byLine.set(line, list);
  }

  const fallbackEol = lines.find(line => line.eol)?.eol || '\n';
  let output = '';
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    output += line.text;
    const inserted = byLine.get(index) ?? [];
    const insertedEol = line.eol || fallbackEol;
    // 序列化口径见 st/imageTagRegex.ts 的 serializeImageTag（与手动编辑弹窗共用同一份，
    // 两处漂移会让「解析出的字段」与「落进正文的原文」对不上，而 promptHash 吃的是原文）。
    for (const image of inserted) {
      output += `${insertedEol}${serializeImageTag(image)}`;
    }
    output += line.eol;
  }
  return output;
}
