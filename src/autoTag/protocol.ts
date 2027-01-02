import { reconcileBodyCrop } from './frameGeometry';
import { validateComicLayout, type ComicLayout } from '@/backends/mossLayout';
import { normalizeOrientation, type Orientation } from '@/backends/size';
import type { TargetSegment } from '@/autoTag/clean';
import { witnessesEnabled, nextEnabled, isColorTrait, tokenKey } from '@/autoTag/visibilityMask';
import { storyBeats, isOtherWorld } from '@/autoTag/wardrobeScene';
import { scrubVisualNl, scrubVisualTags } from './visualEffects';
import { isClosedEyeCue, isEyeOcclusionCue, classifyEyeVisibility, markedObserver, isPartialObserverBlock, hasFrameMirror, isBackViewEyeDetail, resolveBackViewEyeVisibility, keepUncertainEyeTag, stripBackViewEyeNl } from './frameGeometry';
import { expandSafeBustTags } from '@/v3/appearancePool';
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

function contactVerb(word: string) {
  if (/^slap(?:s|ped|ping)?$/.test(word)) return 'slap';
  if (word === 'held') return 'hold';
  if (/^bit(?:e|es|ing|ten)?$/.test(word)) return 'bite';
  return word.match(/^(pinch|touch|pull|hold|kiss|press|scratch)(?:s|es|ed|ing)?$/)?.[1]
    ?? word.match(/^(grab|rub)(?:s|bed|bing)?$/)?.[1]
    ?? word.match(/^(pat)(?:s|ted|ting)?$/)?.[1]
    ?? word.match(/^(tickl|squeez|strok)(?:e[sd]?|ing)$/)?.[1];
}

// 只归一明确的接触动作，保留方向、对象、左右等限定词以及首个原始标签。
export function contactKey(tag: string) {
  const match = tokenKey(tag).match(/^(source|target)#(.+)$/);
  if (!match) return;
  const [, role, action] = match;
  const words = action.replace(/\b(?:the|his|her|their|another['’]s) /g, '').split(' ');
  const first = contactVerb(words[0]);
  const last = contactVerb(words[words.length - 1]);
  if ((first || last) === 'slap' && (words.length === 1 || (words.length === 2 && words.includes('face')))) {
    return role + '#slap';
  }
  if (words.length < 2 || (!first && !last)) return role + '#' + action;
  const object = first ? words.slice(1) : words.slice(0, -1);
  if (first === 'bite' && object[0] === 'on') object.shift();
  return role + '#' + (first || last) + ' ' + object.join(' ');
}

const INTERACTION_WEIGHT = /^([+-]?(?:\d+\.?\d*|\.\d+)::)(.+)::$/s;
const NEGATIVE_WEIGHT_RE = /^-\d*(?:\.\d+)?::/;
const INTERACTION_ROLE = /^(source|target|mutual)\s*#\s*(.*)$/i;
const INVALID_INTERACTION = /^(?:(?:(?:the )?other|another)(?: (?:person|girl|boy|woman|man))?|each other|someone|somebody|anyone|nobody|he|she|they|it|him|her|them|his|hers|their|you|your|me|us|self|partner|girl|boy|[cwse]\d+|undressing|looking at another|(?:[\w-]+ )*focus|(?:extreme )?close[ -]?up|portrait|(?:upper|lower|full) body|(?:in|on|at) (?:the )?(?:left|right|center)|(?:front|back|side) view)$/;
const NON_INTERACTION_STATE = /^(?:(?:very|slightly|visibly|still|already|deeply|quietly|softly) )*(?:exhausted|tired|sleepy|shy|nervous|flushed|blushing|crying|smiling|shocked|startled|angry|scared|happy|sad|dizzy|panting|trembling|sweating|asleep|sleeping|unconscious|collapsed|unaware|relaxed|calm|relieved|breathing|gasping|sighing)\b/;
const NON_NATIVE_PASSIVE = /^(?:received|touched|being)\b/;
const NON_NATIVE_HANDOFF = /^(?:extending|offering|handing|passing|receiving|accepting|reaching (?:under|into))\b/;
const NON_NATIVE_ACTION = /^(?:(?:helping (?:to )?)?(?:undress(?:ing)?|(?:remove|take off|taking off|removing) (?:\w+['’]s )?.+)|(?:(?:one|both|left|right) )?hands? on (?:another['’]s|her|his|their) .+|(?:holding|carrying|wielding) (?:[\w-]+ )*(?:cup|book|umbrella|sword|dagger|phone|bag)|(?:pulling|tugging|grabbing|touching|hands? on) (?:the )?(?:coat|jacket|blazer|cardigan)|(?:looking|facing|standing|walking|smiling)(?: .+)?)$/;
const NAMED_PAIR_ACTION = /^(?:hug(?:s|ging)?(?: from behind)?|(?:french |deep )?kiss(?:ing)?|headpat(?:s|ting)?|shoulder pat|(?:[\w-]+ )?massage|piggyback|princess carry|feeding|offer|kabedon|sitting on lap|lap pillow|holding hands|foot licking|breast grab|breast sucking|cunnilingus|fingering|sex|vaginal|anal|(?:cooperative )?fellatio|deepthroat|(?:performing )?oral|licking penis|handjob|nursing handjob|footjob|two-footed footjob|paizuri|thighjob|armpit sex|licking testicles|sucking testicles|leg lock|behind another|nipple tweak|facing another|head on another['’]s shoulder|spanking|whipping|straddling|leash|collar|sword fighting)$/;
const POSITIONED_CONTACT = /^(?:hands? (?:on|over) another['’]s|hand on shoulder|hand covering phone bottom|arms? around (?:waist|another['’]s))\b/;
const CONTACT_RECIPIENT = /\b(?:another|someone|face|head|hair|cheeks?|ears?|lips?|neck|shoulders?|arms?|forearms?|wrists?|hands?|fingers?|waist|hips?|legs?|knees?|feet|ankles?|back|chest|breasts?|collar|clothes|twin ?tails?|tears|sweat)\b/;
const FEMALE_INITIATED_ACT = /^(?:fellatio|deepthroat|licking penis|paizuri|handjob|nursing handjob|footjob|two-footed footjob|thighjob|armpit sex|licking testicles|sucking testicles)$/;
const MALE_INITIATED_ACT = /^(?:cunnilingus|breast sucking|vaginal|deep penetration)$/;
const ACTION_ALIASES: Record<string, string> = {
  hairpat: 'headpat',
  headpatting: 'headpat',
  'patting head': 'headpat',
  'hugging from behind': 'hug from behind',
  pushing: 'push',
  "holding another's hand": 'holding hands',
  "holding another's hands": 'holding hands',
  "grabbing another's breast": 'breast grab',
  "grabbing another's breasts": 'breast grab',
  'nipple suck': 'breast sucking',
  'nipple sucking': 'breast sucking',
  'sucking nipple': 'breast sucking',
  'sucking nipples': 'breast sucking',
};

function canMirrorAction(action: string): boolean {
  const key = tokenKey(action).replaceAll('’', "'");
  const words = key.split(' ');
  if (words.length > 5 || OUT_OF_FRAME_CUE.test(key) || /\b(?:own|herself|himself|oneself|themself|themselves)\b/.test(key)) return false;
  if (NAMED_PAIR_ACTION.test(key) || POSITIONED_CONTACT.test(key)) return true;
  const verb = contactVerb(words[0]) ?? contactVerb(words[words.length - 1]);
  const knownVerb = verb || /^(?:carrying|carry|lifting|wiping|wipe|massaging|massage)$/.test(words[0]);
  if (!knownVerb) return false;
  return (verb !== 'hold' && words.length === 1) || CONTACT_RECIPIENT.test(key);
}

function fixFixedAsymmetricDirections(chars: { tags: string[] }[], baseTags: readonly string[]) {
  if (chars.length !== 2) return;
  const [a, b] = chars;
  const aFemale = a.tags.some(t => /^girl$/i.test(tokenKey(t)));
  const bFemale = b.tags.some(t => /^girl$/i.test(tokenKey(t)));
  const aMale = a.tags.some(isMaleTag);
  const bMale = b.tags.some(isMaleTag);
  if (!((aFemale && bMale) || (aMale && bFemale))) return;
  const allText = [...baseTags, ...a.tags, ...b.tags].map(tokenKey).join(', ');
  if (/\b(?:pegging|futanari|strap[- ]?on)\b/.test(allText)) return;

  const flipRole = (tag: string, expectedRole: 'source' | 'target') => {
    const weight = tag.match(INTERACTION_WEIGHT);
    const inner = weight?.[2] ?? tag;
    const m = inner.match(/^(source|target)#(.+)$/i);
    if (!m || m[1].toLowerCase() === expectedRole) return tag;
    const next = `${expectedRole}#${m[2].trim()}`;
    return weight ? `${weight[1]}${next}::` : next;
  };

  for (const ch of chars) {
    const isFemale = ch.tags.some(t => /^girl$/i.test(tokenKey(t)));
    ch.tags = ch.tags.map(tag => {
      const weight = tag.match(INTERACTION_WEIGHT);
      const inner = weight?.[2] ?? tag;
      const m = inner.match(/^(source|target)#(.+)$/i);
      if (!m) return tag;
      const actionKey = tokenKey(m[2]).replaceAll('’', "'");
      if (FEMALE_INITIATED_ACT.test(actionKey)) return flipRole(tag, isFemale ? 'source' : 'target');
      if (MALE_INITIATED_ACT.test(actionKey)) return flipRole(tag, isFemale ? 'target' : 'source');
      return tag;
    });
  }
}

const ROLE_REF_TOKEN = /(?:^|\s)(source|target|mutual)\s*#\s*([cwse]\d+|another)(?=\s|$)/gi;

/**
 * 在 ID 文本替换（C10 -> another）之前修复模型写歪的交互语法，如：
 * - `headpat target#C10` -> `target#headpat`
 * - `source#C10 kiss` / `source#another kiss` -> `source#kiss`
 * - `kiss source#C10 target#C08` -> 按当前 actorId 解析为 `source#kiss` 或 `target#kiss`
 */
export function repairInteractionTag(
  tag: string,
  actorId?: string,
  castIds?: readonly string[],
): string | undefined {
  const raw = tag.trim();
  if (!raw || NEGATIVE_WEIGHT_RE.test(raw) || !raw.includes('#')) return raw;
  const weight = raw.match(INTERACTION_WEIGHT);
  const inner = (weight?.[2] ?? raw).trim();
  const wrap = (value: string) => weight ? weight[1] + value + '::' : value;

  const markers = [...inner.matchAll(new RegExp(ROLE_REF_TOKEN.source, 'gi'))];
  if (markers.length) {
    const remainder = inner
      .replace(new RegExp(ROLE_REF_TOKEN.source, 'gi'), ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!remainder || remainder.includes('#')) return undefined;
    if (markers.length === 1) {
      const role = markers[0][1].toLowerCase();
      return wrap(`${role}#${remainder}`);
    }
    if (markers.length === 2 && actorId) {
      const m1Role = markers[0][1].toLowerCase();
      const m1Ref = markers[0][2].toUpperCase();
      const m2Role = markers[1][1].toLowerCase();
      const m2Ref = markers[1][2].toUpperCase();
      const cur = actorId.toUpperCase();
      const validIds = castIds ? new Set(castIds.map(id => id.toUpperCase())) : null;
      const isId = (ref: string) => /^[CWSE]\d+$/.test(ref) && (!validIds || validIds.has(ref));
      if (isId(m1Ref) && isId(m2Ref) && m1Ref !== m2Ref) {
        if (cur === m1Ref) return wrap(`${m1Role}#${remainder}`);
        if (cur === m2Ref) return wrap(`${m2Role}#${remainder}`);
      }
    }
    return undefined;
  }

  // 兜底处理倒装形式如 `headpat target#foo`（# 不在开头）
  if (!INTERACTION_ROLE.test(inner)) return undefined;
  return raw;
}

export function normalizeInteractionTag(tag: string): string | undefined {
  const raw = tag.trim();
  if (NEGATIVE_WEIGHT_RE.test(raw)) return raw;
  const repaired = raw.includes('#') ? repairInteractionTag(raw) : raw;
  if (!repaired) return undefined;
  const weight = repaired.match(INTERACTION_WEIGHT);
  const inner = weight?.[2] ?? repaired;
  const plainKey = tokenKey(inner).replaceAll('’', "'");
  if (/^(?:nipple suck(?:ing)?|sucking nipples?)$/.test(plainKey)) {
    return weight ? weight[1] + 'breast sucking::' : 'breast sucking';
  }
  const match = inner.match(INTERACTION_ROLE);
  if (!match) return repaired;
  const role = match[1].toLowerCase();
  const rawBody = match[2].trim();
  const body = tokenKey(rawBody).replaceAll('’', "'");
  if (!/^(?:69|[a-z][a-z0-9 '-]*)$/.test(body) || INVALID_INTERACTION.test(body) || NON_NATIVE_PASSIVE.test(body) || /\b[cwse]\d+\b/.test(body)) return;
  const wrap = (value: string) => weight ? weight[1] + value + '::' : value;
  if (NON_INTERACTION_STATE.test(body)) return role === 'target' ? undefined : wrap(rawBody);
  if (NON_NATIVE_HANDOFF.test(body)) return wrap(rawBody);
  if (body === 'interlocked fingers') return wrap('mutual#interlocked fingers');
  const alias = Object.hasOwn(ACTION_ALIASES, body) ? ACTION_ALIASES[body] : undefined;
  if (alias) return wrap(role + '#' + alias);
  if (body === "hand on another's shoulder" || body === "head on another's shoulder" || body === 'facing another') return repaired;
  const words = body.split(' ').length;
  if (NON_NATIVE_ACTION.test(body) || words > 5 || (role === 'mutual' && words >= 4)) {
    return role === 'target' ? undefined : wrap(body);
  }
  return /\s#|#\s/.test(match[0]) || repaired !== raw ? wrap(role + '#' + rawBody) : raw;
}

function interactionFamily(tag: string) {
  const match = tokenKey(tag).match(INTERACTION_ROLE);
  if (!match) return;
  const key = contactKey('source#' + match[2]);
  return key?.slice(7).replace(/^(?:kissing|french kiss|deep kiss)$/, 'kiss').replace(/^hugging$/, 'hug');
}

export function normalizeFrameInteractions<T extends { tags: readonly string[] }>(
  characters: readonly T[], removed: string[] = [],
): Array<Omit<T, 'tags'> & { tags: string[] }> {
  const result = characters.map(ch => ({
    ...ch, tags: ch.tags.flatMap(tag => {
      const normalized = normalizeInteractionTag(tag);
      if (!normalized && !removed.includes(tag)) removed.push(tag);
      return normalized ? [normalized] : [];
    }),
  }));
  if (result.length !== 2) return result;
  const keys = result.map(ch => {
    const roles = { source: new Set<string>(), target: new Set<string>(), mutual: new Set<string>() };
    for (const tag of ch.tags) {
      const role = tokenKey(tag).match(/^(source|target|mutual)#/)?.[1] as keyof typeof roles | undefined;
      const family = interactionFamily(tag);
      if (role && family) roles[role].add(family);
    }
    return roles;
  });
  return result.map(ch => {
    const seenMutual = new Set<string>();
    const [a, b] = keys;
    const tags = ch.tags.filter(tag => {
      const family = interactionFamily(tag);
      if (!family) return true;
      const mutual = tokenKey(tag).startsWith('mutual#');
      const bothMutual = a.mutual.has(family) && b.mutual.has(family);
      if (!mutual) return !bothMutual;
      const paired = (a.source.has(family) && b.target.has(family)) || (b.source.has(family) && a.target.has(family));
      if ((!bothMutual && paired) || seenMutual.has(family)) return false;
      seenMutual.add(family);
      return true;
    });
    return { ...ch, tags };
  });
}

function pruneRedundantActions(chars: { tags: string[] }[]) {
  let prunedHug = false;
  for (const [i, ch] of chars.entries()) {
    const seen = new Set<string>();
    const weighted = new Map(ch.tags.flatMap(tag => {
      const key = contactKey(tag);
      return key && INTERACTION_WEIGHT.test(tag) ? [[key, tag] as const] : [];
    }).reverse());
    // 两侧的被动词可能先于主动词出现。只在同一方向、同一部位有主动词时去掉倒写的咬痕动作。
    const bites = new Set(ch.tags.filter(tag => /^(?:source|target)#bit(?:e|es|ing)? /.test(tokenKey(tag))).map(contactKey));
    ch.tags = ch.tags.filter(tag => {
      const key = contactKey(tag);
      if (!key) return true;
      if (/^(?:source|target)#bitten on /.test(tokenKey(tag))
        && (bites.has(key) || bites.has(key.replace(/\bforearm$/, 'arm')))) return false;
      if (weighted.has(key) && weighted.get(key) !== tag) return false;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const keys = ch.tags.map(tokenKey);
    const hug = /^source#hug(?: from behind)?$/;
    if (!keys.some(key => hug.test(key))) continue;
    const both = keys.some(key => /^(?:source#)?both hands /.test(key));
    const left = keys.some(key => /^(?:source#)?left hand /.test(key));
    const right = keys.some(key => /^(?:source#)?right hand /.test(key));
    const waist = keys.some(key => /^source#arms? around (?:(?:another['’]s|her|his|their|the) )?waist$/.test(key));
    if (!(both || (left && right) || (waist && (left || right)))) continue;
    prunedHug = true;
    ch.tags = ch.tags.filter(tag => !hug.test(tokenKey(tag)));
    // 多人帧无法确定被抱的是谁，不能跨角色猜测。
    if (chars.length === 2) {
      const partner = chars[1 - i];
      partner.tags = partner.tags.filter(tag => !/^target#hug(?: from behind)?$/.test(tokenKey(tag)));
    }
  }
  return prunedHug;
}

// 正面 POV 的拍肩配对容易在目标背后补出第二个人。只移除关系标签，保留前景手部动作。
function prunePovShoulderPairs(chars: { tags: string[] }[]) {
  const observers = chars.filter(ch => ch.tags.some(tag => tokenKey(tag) === 'head out of frame'));
  if (!observers.length) return;
  const removed = new Set<string>();
  const key = (tag: string) => tokenKey(tag).replace('’', "'");
  for (const ch of chars) {
    if (observers.includes(ch)) continue;
    const tags = ch.tags.map(key);
    if (!tags.some(t => /\b(?:facing viewer|looking (?:straight |up )?at viewer)\b/.test(t))
      || tags.some(t => /\b(?:from behind|back turned|looking back)\b/.test(t))) continue;
    ch.tags = ch.tags.filter(tag => {
      const target = key(tag);
      if (!/^target#(?:hand on another's shoulder|shoulder pat)$/.test(target)) return true;
      removed.add(target);
      return false;
    });
  }
  for (const target of removed) {
    // 多人帧可能还有同动作的其他目标。
    if (chars.some(ch => ch.tags.some(tag => key(tag) === target))) continue;
    const source = target.replace(/^target#/, 'source#');
    for (const ch of observers) ch.tags = ch.tags.filter(tag => key(tag) !== source);
  }
}

// POV 按摩场景：观察者已有 pov hands / 具体双手按压动作时，再叠 source#massage / target#massage
// 会诱发 NAI 在画框上方额外补出一双按摩师手臂（四只男手，如 F95_5）。移除宽泛关系词，保留具体手位。
function prunePovMassagePairs(chars: { tags: string[] }[]) {
  const key = (tag: string) => tokenKey(tag).replace('’', "'");
  const massageAction = /^(?:source|target)#(?:[\w-]+ )?massage$/;
  const hasExplicitPovMassageHands = chars.some(ch => {
    const keys = ch.tags.map(key);
    if (!keys.includes('head out of frame')) return false;
    const hasMassageSource = keys.some(k => /^source#(?:[\w-]+ )?massage$/.test(k));
    const hasHandsDetail = keys.some(k =>
      k === 'pov hands'
      || /\b(?:both hands|hands (?:gently )?(?:pressing|kneading|massaging|rubbing|on))\b/.test(k),
    );
    return hasMassageSource && hasHandsDetail;
  });
  if (!hasExplicitPovMassageHands) return false;
  for (const ch of chars) {
    ch.tags = ch.tags.filter(tag => !massageAction.test(key(tag)));
  }
  return true;
}

// 清理畸形整句型/自反型 source#/target#/mutual# 伪标签、solo 单人帧残余前缀，以及多人帧中零 source 的孤立 target#。
function pruneUnpairedOrMalformedActions(baseTags: string[], chars: { tags: string[] }[]) {
  const key = (tag: string) => tokenKey(tag).replace('’', "'");
  const isSoloSingle = chars.length === 1 && baseTags.some(t => tokenKey(t) === 'solo');
  const soloSelfAction = /^(?:female[_ ])?masturbation$|^self[_ ]/i;
  // 1. 超过 5 词的整句描述、自反单人自慰词、或 solo 单人帧：剥除伪造的 source#/target#/mutual# 前缀
  for (const ch of chars) {
    ch.tags = ch.tags.map(tag => {
      const weight = tag.match(INTERACTION_WEIGHT);
      const m = (weight?.[2] ?? tag).match(INTERACTION_ROLE);
      if (!m) return tag;
      const body = m[2].trim().replace(/_/g, ' ');
      const wordCount = body.split(/\s+/).filter(Boolean).length;
      if (wordCount > 5 || soloSelfAction.test(body) || isSoloSingle) return weight ? weight[1] + body + '::' : body;
      return tag;
    });
  }
  if (chars.length < 2) return;
  const stemOf = (tag: string) => {
    const ck = contactKey(tag);
    if (ck) return ck.replace(/^(?:source|target)#/, '');
    return key(tag).replace(/^(?:source|target)#/, '').trim();
  };
  const sources = new Set<string>();
  const targets = new Set<string>();
  for (const ch of chars) {
    for (const tag of ch.tags) {
      const k = key(tag);
      if (k.startsWith('source#')) sources.add(stemOf(tag));
      else if (k.startsWith('target#')) targets.add(stemOf(tag));
    }
  }
  // 多人帧中仅清理「全帧无任何对应 source#」的孤立 target#（保留 hug 家族，避免破坏多人不串删拥抱约定），
  // 同时对单人 >=4 词的非标准长句 mutual#（如 mutual#working the same dough）剥离前缀。
  const orphanTargets = new Set<string>();
  for (const act of targets) {
    if (!sources.has(act) && !/^hug(?: from behind)?$/.test(act)) orphanTargets.add(act);
  }
  for (const ch of chars) {
    ch.tags = ch.tags.flatMap(tag => {
      const k = key(tag);
      if (k.startsWith('target#') && orphanTargets.has(stemOf(tag))) return [];
      return [tag];
    });
  }
}

export function isSingleHand(tags: string[], nl = '') {
  const text = [...tags, nl].map(tokenKey).join(', ').replace(/\bpov hands\b/g, '');
  if (/\bhands\b|\b(?:both|two) (?:[\w-]+ ){0,2}(?:hands?|arms?)\b/.test(text)
    || (/\bleft hand\b/.test(text) && /\bright hand\b/.test(text))) return false;
  return /\b(?:(?:single|one|right|left) (?:male )?(?:hand|arm)|(?:extending|outstretched|reaching|raised) (?:an? |one )?(?:male )?arm|(?:a|his|her|male|foreground) (?:male )?hand|hand (?:covered in|holding|on))\b/.test(text);
}

export { markedObserver, isPartialObserverBlock } from './frameGeometry';
const OUT_OF_FRAME_CUE = /\b(?:out of frame|implied)\b/;

const REMOTE_VOYEUR_FRAMING_RE = /\b(?:(?:looking|peeking|watching|seen|viewed|watched)(?: across| in| inside)? through (?:(?:a|an|the) )?(?:open |half[- ]open )?(?:window|door|doorway|crack|gap)|cracked door(?: foreground)?|door crack|peeping|voyeur|security camera|surveillance(?: camera)?|cctv|hidden camera|spy cam|corner camera|distant view|watched from a distance|seen from (?:behind at )?a distance|from afar|binoculars|telescope)\b/i;
const UNAWARE_WATCH_RE = /\b(?:security camera|surveillance(?: camera)?|cctv|hidden camera|spy cam|corner camera|unaware|peeping|voyeur|peeking through|secretly watching|without noticing)\b/i;
const SPOTTED_VIEWER_RE = /\b(?:notic(?:ed|es|ing) (?:the )?(?:camera|lens|viewer|observer|someone (?:peeking|watching)|being watched)|discover(?:ed|s|ing) (?:the )?(?:camera|observer|peeking)|realiz(?:ed|es|ing) (?:she|he|they) (?:is|are|was|were) being watched|(?:notic(?:ed|es|ing)|caught) (?:him|her|someone)(?=\s*(?:[,.!?;]|$)|\s+(?:peeking|watching)\b)|caught (?:peeking|watching)|look(?:s|ed|ing)? back at (?:the )?(?:camera|viewer)|turn(?:s|ed|ing)? toward (?:the )?(?:camera|viewer|doorway)|glar(?:es?|ed|ing) at (?:the )?(?:camera|viewer)|selfie|video call)\b/i;
const PAIR_INTERACTION_RE = /^(?:mutual#|source#|target#)|\b(?:looking at each other|facing each other|facing partner|kissing each other|holding hands|beside companion|beside her|beside him|walking together|hugging each other|yuri)\b/i;
const DIRECT_VIEWER_GAZE = /\b(?:(?:(?:is|are|was|were) )?(?:look(?:s|ed|ing)?|gaz(?:e|es|ed|ing)|star(?:e|es|ed|ing)) (?:straight |directly |up |down )*(?:at|into|toward) (?:(?:the |a )?(?:viewer|camera|lens))|(?:meet(?:s|ing)?|met) (?:the )?(?:viewer|camera)[’']s gaze)\b/i;
export const VIEWER_GAZE_TAG_RE = new RegExp(`^(?:${DIRECT_VIEWER_GAZE.source}|eye contact)$`, 'i');

export const isRemoteObserverFraming = (scene: string) => REMOTE_VOYEUR_FRAMING_RE.test(tokenKey(scene));
export const hasPairInteractionCue = (value: string) => {
  const tag = normalizeInteractionTag(value);
  return !!tag && PAIR_INTERACTION_RE.test(tokenKey(tag));
};

const VIEWER_DIRECTED_RE = /\b(?:look(?:s|ed|ing)?|wav(?:e|es|ed|ing)|smil(?:e|es|ed|ing)|talk(?:s|ed|ing)?|fac(?:e|es|ed|ing)) (?:straight |directly |up |down )*(?:at|to|toward) (?:the )?viewer\b/i;

export const isViewerDirected = (value: string) => VIEWER_DIRECTED_RE.test(tokenKey(value));

function allFullCharactersAddressViewer(chars: readonly { tags: readonly string[]; nl?: string }[]) {
  return chars.length >= 2 && chars.every(ch => {
    const text = [...ch.tags, ch.nl ?? ''].map(tokenKey).join(', ');
    return !/\b(?:profile|background)\b/.test(text) && isViewerDirected(text);
  });
}

export function stripViewerGazeNl(nl: string): string {
  if (!DIRECT_VIEWER_GAZE.test(nl)) return nl;
  const gaze = new RegExp(DIRECT_VIEWER_GAZE.source, 'gi');
  return nl.split(/(?<=[.!?])\s+/).map(sentence => {
    const marked = sentence.replace(gaze, '\u0000');
    if (marked === sentence) return sentence;
    // Remove a gaze-only sentence or the gaze predicate within a larger sentence.
    return marked
      .replace(/^(?:(?:[\w'-]+|(?:the|an?) (?:[\w'-]+ ){0,2}(?:girl|woman|boy|man|subject|figure))\s+)?\u0000[.!?]?$/i, '')
      .replace(/^\u0000[,:;]?\s+([a-z])/i, (_, first: string) => first.toUpperCase())
      .replace(/,\s*\u0000(?=\s+(?:and|or|but)\b)\s*/gi, ' ')
      .replace(/,\s*\u0000\s*(?=[,;.!?]|$)/g, '')
      .replace(/\s*(?:,?\s+\b(?:and|or|while|then)\s+)\u0000/gi, '')
      .replace(/\u0000\s*(?:,?\s*(?:and|or|while|then)\s+)?/gi, '')
      .replace(/\s+([,;.!?])/g, '$1').trim();
  }).filter(Boolean).join(' ');
}

/**
 * 区分「互动型第一人称 POV」与「画外非参与旁观 / 隔窗门缝监控偷窥」：
 * - 画外观察者（0 入画）看 ≥2 名完整角色（含男角或双方彼此互动）时，NAI 保留 pov 会把女角强行拉至贴脸并切碎同伴；
 * - 隔窗/门缝/监控/远距偷窥（非自拍）同样应剥离互动型 pov，让前景遮挡/高位机位自然成立。
 */
export function analyzeNonInteractiveObserver(params: {
  baseTags: readonly string[];
  baseNl?: string;
  chars: readonly { tags: readonly string[]; nl?: string }[];
  hasPartialObserver: boolean;
  allowLegacyOutsideObserver?: boolean;
}): { stripPov: boolean; stripViewerGaze: boolean } {
  if (params.hasPartialObserver) return { stripPov: false, stripViewerGaze: false };
  const sceneText = [...params.baseTags, params.baseNl ?? ''].map(tokenKey).join(', ');
  if (/\bselfie\b/i.test(sceneText)) return { stripPov: false, stripViewerGaze: false };

  const fullChars = params.chars.filter(ch => !isPartialObserverBlock(ch.tags));
  const fullCount = fullChars.length;
  if (fullCount === 1 && fullCount === params.chars.length) {
    const text = [sceneText, ...fullChars[0].tags, fullChars[0].nl ?? ''].map(tokenKey).join(', ');
    const away = /\b(?:look(?:s|ed|ing)? away|not look(?:s|ed|ing)? at (?:the )?viewer)\b/i;
    const positiveGaze = text.replace(/\bnot look(?:s|ed|ing)? at (?:the )?viewer\b/gi, '');
    const covert = /\b(?:unaware of being watched|secretly watching|without noticing)\b/i.test(text)
      || (/\bunaware\b/i.test(text) && away.test(text)
        && !DIRECT_VIEWER_GAZE.test(positiveGaze) && !isViewerDirected(positiveGaze) && !/\beye contact\b/i.test(positiveGaze));
    if (!/\bselfie\b/i.test(text) && covert) return { stripPov: true, stripViewerGaze: true };
  }
  const hasFullBoy = fullChars.some(ch => ch.tags.some(isMaleTag));
  const hasPairInteraction = fullCount >= 2 && (
    fullChars.some(ch => ch.tags.some(hasPairInteractionCue) || hasPairInteractionCue(ch.nl ?? ''))
    || params.baseTags.some(hasPairInteractionCue) || hasPairInteractionCue(params.baseNl ?? '')
  );
  const observingOthers = fullCount >= 2 && (hasPairInteraction
    || (hasFullBoy && !params.allowLegacyOutsideObserver && !allFullCharactersAddressViewer(fullChars)));
  const stripPov = observingOthers || isRemoteObserverFraming(sceneText);
  const stripViewerGaze = stripPov && UNAWARE_WATCH_RE.test(sceneText)
    && !SPOTTED_VIEWER_RE.test(sceneText)
    && !params.chars.some(ch => [...ch.tags, ch.nl ?? ''].some(cue => SPOTTED_VIEWER_RE.test(tokenKey(cue))));
  return { stripPov, stripViewerGaze };
}

// 画外部位不能作为入镜或手数的证据。保留观察者标记，NL 只取可见分句参与判断，不改原文。
export function observerCues(tags: string[], nl = '') {
  const clauses = tokenKey(nl).split(/[,;.!?]|\b(?:but|while)\b|(?<=\b(?:out of frame|implied|visible)) and /);
  const visibleNl = clauses.filter(clause => !OUT_OF_FRAME_CUE.test(clause));
  const visible = tags.filter(tag => {
    const key = tokenKey(tag);
    return key === 'head out of frame' || !OUT_OF_FRAME_CUE.test(key);
  });
  return { tags: visible, nl: visibleNl.join(', '), hidden: visible.length !== tags.length || visibleNl.length !== clauses.length };
}

// first aid cotton swab、medicine bottle、voice recorder、open textbook、badminton racket、bamboo fishing rod 等按中心名词归并。
const PROP = /\b(?:thermos(?: cup)?|milk tea cup|(?:(?:crystal|glass|clear) )?(?:cocktail|wine|beer|champagne|drinking|water) (?:glass|cup|flute)|glass (?:of (?:water|wine|liquor|juice|milk)|cup)|cup|mug|spoon|fork|chopsticks|bowl|smartphone|phone|cellphone|key|backpack|handbag|purse|umbrella|knife|bottle|wet wipe|towel|screwdriver|chocolate bar|candy bar|book|notebook|envelope|document folder|(?:paper )?document|folder|paperwork|letter|flower crown|cotton swab|recorder|flashlight|plush (?:cat|toy)|textbook|racket|fishing rod|comb|hairbrush|helmet|ticket|(?:(?:iron|metal|steel) )?pipe|bat|banana|vinyl record(?: sleeve)?|record sleeve|foam (?:kick )?pad|kick pad|dagger|(?:wild )?berries|(?:wireless )?earbuds?)\b/g;
const propKey = (name: string) => name.replace(/^glass of (\w+)$/, '$1 glass')
  .replace(/^(?:crystal|glass|clear) /, '').replace(/^(?:cocktail|drinking) (?:glass|cup|flute)$/, 'cup')
  .replace(/^(wine|beer|champagne|water) (?:cup|flute)$/, '$1 glass')
  .replace(/^thermos cup$/, 'thermos').replace(/^(?:smart|cell)phone$/, 'phone')
  .replace(/^paper document$/, 'document').replace(/^document folder$/, 'folder')
  .replace(/^(?:vinyl )?record sleeve$/, 'vinyl record').replace(/^(?:iron|metal|steel) pipe$/, 'pipe')
  .replace(/^foam (?:kick )?pad$/, 'kick pad').replace(/^(?:wireless )?earbuds?$/, 'earbud').replace(/^wild berries$/, 'berries');
const PROP_ACTION = /^(?:source|target)#|\b(?:holding|passing|handing|pushing|catching|giving|receiving|carrying|grabbing|gripping|wielding|offering|throwing|flinging|tossing)\b/;
const PROP_CONTEXT = /\b(?:inside|on|in|at|under|beside|behind|near|with|from|of|background|scattered|floor|ground|carrying|wearing|opening|reaching|grabbing|pouring)\b/;
const HOLDING_BAG = /\bholding (?:(?:a|the|her|his) )?(?:handbag|purse|bag)\b/;
const BAG_STRAP = /\b(?:handbag|purse|bag) strap\b/;

function carriedKind(key: string) {
  if (/^(?:(?:lunch|paper|shopping|tote|school|shoulder|hand) bag|bag|handbag|purse|backpack)$/.test(key)) return 'bag';
  if (key === 'thermos cup') return 'thermos';
  if (/^(?:(?:wine|water|drinking|beer|cocktail) )?glass$/.test(key)) return 'glass';
  if (PROP_ACTION.test(key) || PROP_CONTEXT.test(key)) return;
  return key.match(/^(?:[\w-]+ )?(umbrella|thermos|lunchbox|cup|tray)$/)?.[1];
}

export function resolvePropOwnership(base: string[], chars: { tags: string[]; nl?: string }[], nl = '') {
  if (chars.length < 2) return base;
  const context = [nl, ...base, ...chars.flatMap(ch => [...ch.tags, ch.nl ?? ''])].map(tokenKey).join(', ');
  if (/\b(?:on (?:the |a )?(?:table|floor|ground|desk|counter)|shelf|rack|display|handing|passing|sharing|receiving|offering|giving|handoff)\b/.test(context)) return base;
  const candidates = base.map(t => carriedKind(tokenKey(t)));
  return base.filter((tag, i) => {
    const key = tokenKey(tag);
    const kind = candidates[i];
    if (!kind || PROP_ACTION.test(key) || candidates.indexOf(kind) !== candidates.lastIndexOf(kind)) return true;
    const holders = chars.flatMap(ch => ch.tags.flatMap((item, index) => {
      const match = tokenKey(item).match(/^(holding|carrying) (?:(?:a|the|her|his) )?(.+)$/);
      return match && carriedKind(match[2]) === kind ? [{ ch, index, verb: match[1], prop: match[2] }] : [];
    }));
    if (holders.length !== 1) return true;
    const { ch, index, verb, prop } = holders[0];
    if (prop === kind && key !== kind) ch.tags[index] = verb + ' ' + key;
    return prop !== kind && prop !== key && key !== kind;
  });
}

function pruneRepeatedProps(base: string[], chars: { tags: string[]; nl?: string }[], nl: string) {
  base = resolvePropOwnership(base, chars, nl);
  const mentioned = new Set<string>();
  const handled = new Set<string>();
  for (const ch of chars) {
    if (ch.tags.map(tokenKey).some(key => HOLDING_BAG.test(key) && !BAG_STRAP.test(key))) {
      ch.tags = ch.tags.filter(tag => !BAG_STRAP.test(tokenKey(tag)));
    }
    // 同一个角色反复描述物件仍只计一次。动作必须和对应物件在同一标签中。
    const local = new Set<string>();
    for (const tag of ch.tags) {
      const key = tokenKey(tag);
      for (const name of key.match(PROP) ?? []) {
        const prop = propKey(name);
        if (mentioned.has(prop) || PROP_ACTION.test(key)) handled.add(prop);
        local.add(prop);
      }
    }
    for (const prop of local) mentioned.add(prop);
  }
  if (!handled.size) return base;
  return base.filter(tag => {
    const key = tokenKey(tag);
    // 保留归属不明的道具。旧协议中双方已明确写出同一完整物件的递接仍去除孤立副本。
    if (chars.length > 1 && carriedKind(key)) {
      const repeatedTransfer = chars.some(ch => ch.tags.some(t => tokenKey(t).endsWith('passing ' + key)))
        && chars.some(ch => ch.tags.some(t => tokenKey(t) === 'holding ' + key));
      if (!repeatedTransfer || carriedKind(key) === 'bag') return true;
    }
    if (key.split(' ').length > 4 || PROP_ACTION.test(key)) return true;
    const names = key.match(PROP);
    if (names?.length !== 1 || !key.endsWith(names[0])) return true;
    // glass of water 中的 of 是道具名的一部分，只有外围介词才表示环境。
    return PROP_CONTEXT.test(key.slice(0, -names[0].length)) || !handled.has(propKey(names[0]));
  });
}

const DISPLACED_UNDERWEAR = /\b(?:panties (?:pulled down|down|around|aside|to the side|on one leg)|underwear (?:pulled down|aside))\b/;
const REMOVING_UNDERWEAR = /\b(?:pulling down|taking off|removing|slipping off|lowering) (?:[\w-]+ ){0,2}(?:panties|underwear|thong|briefs)\b/;
const INTACT_UNDERWEAR = /^(?!.*\b(?:no|without)\b)(?:[\w-]+ ){0,3}(?:panties|briefs|thong|lingerie bottoms?)$/;
const LOWER_CONTACT = /^(?:vaginal(?: penetration)?|missionary|doggystyle|cowgirl position|mating press|sex from behind|reverse cowgirl|suspended congress|(?:source|target)#(?:sex|vaginal)|mutual#sex)$/;
const CLOTHED_CONTACT = /\b(?:clothed sex|dry humping|through clothes|over clothes|grinding|frottage|thighjob|intercrural)\b/;
const STRADDLING = /\b(?:cowgirl position|straddling|sitting on lap|on top)\b/;
const BARE_HAND_ON_CHEST = /^(?:(?:one|both|left|right) )?hands? (?:(?:pressed|pressing|bracing|resting)(?: weakly)? )?(?:on|against) chest$/;
const PASSIVE_CONTACT = /\b(?:shirt hem|edge of shirt grabbed|hem grabbed|collar grabbed)\b/;
const OBSERVER_ACTION = /\b(?:hands?|arms?|forearms?|fingers?|thumbs?|palms?|fists?|wrists?|holding|grabbing|gripping|touching|reaching|stroking|patting|pulling|pushing|lifting)\b/;
const REAR_CONTACT = /^(?:grabbing another['’]s ass|(?:hands on|holding|squeezing) another['’]s buttocks)$/;

const isMaleTag = (tag: string) => /^(?:boy|old man|mature male|man)$/.test(tokenKey(tag));

export { isEyeOcclusionCue, classifyEyeVisibility } from './frameGeometry';

export function bothEyesCovered(tag: string) {
  return isEyeOcclusionCue(tag);
}

export function isHiddenEyeDetail(tag: string) {
  if (isEyeOcclusionCue(tag) || tag.startsWith('-')) return false;
  const key = tokenKey(tag);
  return isBackViewEyeDetail(key) || /^(?:looking\b|eye contact|making eye contact|gazing\b|eyes? (?:open|closed|shut))|\beye highlights?\b/.test(key);
}

// Positive weights may span comma-separated members. Rewrap only the surviving facts.
export function stripHiddenEyeTags(tags: readonly string[], fixed = new Set<string>()) {
  const groups: string[] = [];
  for (const tag of tags) {
    const previous = groups.at(-1);
    if (previous && /^\+?[\d.]+::/.test(previous) && !previous.endsWith('::')) groups[groups.length - 1] += ', ' + tag;
    else groups.push(tag);
  }
  return groups.flatMap(tag => {
    if (tag.startsWith('-')) return [tag];
    const weighted = tag.match(/^(\+?[\d.]+::)(.+)::$/);
    const parts = (weighted?.[2] ?? tag).split(/, */);
    const keep = parts.filter(t => isEyeOcclusionCue(t) || (!fixed.has(tokenKey(t)) && !isHiddenEyeDetail(t)));
    if (!keep.length) return [];
    return weighted ? [weighted[1] + keep.join(', ') + '::'] : keep;
  });
}

export function stripCoveredNl(value: string) {
  return stripBackViewEyeNl(stripViewerGazeNl(value))
    .replace(/\b(?:and )?(?:looks?|looking|gazes?|gazing) (?:at|toward|towards) [^,;.!?]+?(?=\s+(?:and|while|but)\b|[,;.!?]|$)|\b(?:making |makes? )?eye contact\b/gi, '')
    .replace(/\b(?:with |has )?(?:her |his |their )?(?:(?:bright|large|dark|light|deep|soft|wide|pale) ){0,2}(?:blue|green|brown|amber|red|violet|round|wide|golden|gold|hazel|gray|grey|black|purple|pink|silver|sparkling) eyes\b|\b(?:[\w-]+ )?(?:pupils|irises|heterochromia|eye highlights)\b/gi, '')
    .replace(/(?:^|(?<=[.!?])\s+)(?:(?:she|he|they|her|his|the (?:girl|woman|boy|man))\s*)?[.!?](?=\s|$)/gi, '')
    .replace(/\s+([,.!?])/g, '$1').trim();
}

const SPLIT_PANEL = /\b(?:cutaway|split[- ]?(?:screen|view|panels?)|comic panels?|multiple views?)\b/;
const CAMERA_ANGLE = /^(?:pov|from (?:slightly )?(?:side|above|below|behind|front)|(?:high|low|dutch) angle|straight[- ]on|profile|(?:front|rear|back|three[- ]quarter(?: side| front| rear)?) view|over[- ]the[- ]shoulder|eye[- ]level)$/;

const CHEST_OBSTRUCTIONS = [
  /\b(?:covered nipples|pasties|covering (?:own |her )?(?:breasts?|chest|nipples))\b/,
  /\b(?:arms?|hands?) (?:across|over|covering|shielding|hiding) (?:own |her )?(?:breasts?|chest)\b/,
  /\bhands? on own (?:breasts?|chest)\b/,
  /\b(?:holding|clutching|hugging|pressing|pulling|wrapping|clinging) .{0,36} (?:to|up to|over|against|across) (?:her |own )?(?:breasts?|chest|body)\b/,
  /\b(?:wrapped|covered) (?:in|by|with) (?:(?:a|the) )?(?:[\w-]+ ){0,2}(?:blanket|duvet|sheet|bedsheet|towel|bath towel|quilt)\b/,
  /\b(?:holding|clutching) (?:(?:a|the) )?(?:[\w-]+ ){0,2}(?:blanket|duvet|(?:bath )?towel)\b(?! (?:over|on|around) (?:her |own )?(?:shoulders?|head|waist)\b)/,
  /\b(?:cloth|clothes|clothing|shirt|towel|blanket|sheet|bedsheet|pillow|garment|hoodie|jacket) (?:over|covering|hiding) (?:her |own )?(?:breasts?|chest)\b/,
  /\b(?:(?:chest|breasts?) covered|under (?:a |the )?blanket|covered by (?:a |the )?blanket|from behind|lying on stomach|back turned)\b/,
];

function obstructsChest(value: string) {
  const text = tokenKey(value).replace(/-/g, ' ');
  return CHEST_OBSTRUCTIONS.some(re => re.test(text));
}

// 手持织物只禁止自动补词。明确包住身体或遮到胸口时才改写裸身标签。
const BLANKET_CHEST_COVER = /\b(?:wrapped (?:in|with|by) (?:[\w-]+ ){0,3}(?:blanket|duvet|towel)|(?:blanket|duvet|towel) (?:[\w-]+ ){0,3}(?:to|over|against|across|covering|hiding|around) (?:her |own |the )?(?:breasts?|chest|body)|(?:breasts?|chest|body) covered (?:in|by|with) (?:[\w-]+ ){0,3}(?:blanket|duvet|towel))\b/;
const ACTIVE_EXPOSURE = /\b(?:sex|vaginal|anal|pussy|crotch|missionary|cowgirl|doggystyle|fellatio|cunnilingus|spread legs|breasts? out|exposed breasts?|nipple slip)\b/;
const CHEST_INNER = /\b(?:bra|bralette|bustier|bikini top|swimsuit)\b/;
const DISPLACED_TOP = /\b(?:(?:bra|bralette|bustier|bikini top|swimsuit) (?:pulled|pushed|lifted|down|aside|off|removed|unfastened)|(?:unfastened|open|no|without) (?:bra|bralette|bustier|bikini top|swimsuit))\b/;
const CHEST_EXPOSED = /\b(?:breasts? out|exposed breasts?|nipple slip|areola|nipples|open (?:shirt|blouse|jacket) showing bare)\b/;

function hasIntactChestGarment(text: string) {
  if (CHEST_EXPOSED.test(text) || DISPLACED_TOP.test(text)) return false;
  // 上衣敞开、掀起或错误的 topless 标签不代表内层也移开了。
  if (CHEST_INNER.test(text)) return true;
  return /\b(?:camisole|tank top|blouse|shirt|sweater|hoodie|t-?shirt)\b/.test(text)
    && !/\b(?:topless|shirt lifted|blouse lifted|pulled up (?:shirt|blouse|top))\b/.test(text);
}

function reconcileChestTags(tags: string[], nl: string, base: string[], activeExposure: boolean) {
  const text = [...tags, nl].map(tokenKey).join(', ');
  const bare = (t: string) => /^(?:nude|topless)$/.test(tokenKey(t));
  const covered = BLANKET_CHEST_COVER.test(text.replace(/-/g, ' '));
  if (covered && !activeExposure) {
    const shoulders = tags.some(t => tokenKey(t) === 'bare shoulders');
    tags = tags.flatMap(tag => {
      const key = tokenKey(tag);
      if (key === 'nipples' || (shoulders && key === 'nude')) return [];
      return [key === 'nude' ? 'bare shoulders' : tag];
    });
  }
  if (hasIntactChestGarment(text)) {
    return CHEST_INNER.test(text) ? tags.filter(t => !bare(t)) : tags;
  }
  // F10_4 只给正面、无遮胸的角色自动补词。
  if (!covered && tags.some(bare) && !tags.some(t => tokenKey(t) === 'nipples')
    && !base.some(t => /^(?:from behind|back|pussy focus|crotch focus)$/i.test(t))
    && !tags.some(obstructsChest) && !obstructsChest(nl)) {
    return [...tags, 'nipples'];
  }
  return tags;
}

export interface ObserverProjection {
  observerId: string;
  name?: string;
  visibleRegions: ('arms' | 'torso' | 'body' | 'contact' | 'clothing')[];
  supportPose?: string;
  requiredTags: string[];
  visible: boolean;
}

export function lintAndFixFrame(
  rawBaseTag: string,
  rawBaseNl: string,
  rawCharacters: ImageCharacterPrompt[],
  rawSize: Orientation,
  { viewerId, observerProjection, removedEffects = [], removedInvalidInteractions = [] }: {
    observerProjection?: ObserverProjection;
    viewerId?: string; removedEffects?: string[]; removedInvalidInteractions?: string[];
  } = {},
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
    return inCombat || NEGATIVE_WEIGHT_RE.test(value) ? value : value.replace(bloodOnBed, 'tiny faint red spot');
  };
  // 负权重组里的逗号不结束标签，避免把后续组员当正向词改写。
  const splitTags = (s: string) => (s.match(/\s*-\d*(?:\.\d+)?::[\s\S]*?::(?=\s*(?:,|$))|[^,]+/g) ?? []).flatMap(t => {
    const cleaned = cleanVisualText(t.trim());
    const tag = normalizeInteractionTag(cleaned);
    if (cleaned && !tag && !removedInvalidInteractions.includes(cleaned)) removedInvalidInteractions.push(cleaned);
    return tag ? [tag] : [];
  });
  const dedup = (arr: string[]) => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of arr) {
      const normalized = tokenKey(item);
      const key = /^(?:ear blush|bare shoulders|puffy eyes|teary eyes|flushed eye corners)$/.test(normalized)
        ? normalized : item.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(item);
      }
    }
    return out;
  };

  const base = splitTags(scrubVisualTags(rawBaseTag, removedEffects, true));
  let baseTags = base.flatMap(t => {
    if (SPLIT_PANEL.test(tokenKey(t))) return [];
    if (/^side view$/i.test(t)) return ['from side'];
    // 防 NAI 4.5 画风退化成平涂简笔画：空洞的 soft ambient indoor lighting 升级为有明暗层次的室内光
    if (/^soft ambient indoor lighting$/i.test(t)) return ['warm indoor lighting', 'soft shadows', 'detailed background'];
    return [t];
  });
  if (base.some(t => /\bcutaway\b/.test(tokenKey(t))) && !baseTags.some(t => CAMERA_ANGLE.test(tokenKey(t)))) {
    baseTags.push('from side');
  }
  let baseNl = cleanVisualText(scrubVisualNl(rawBaseNl, removedEffects))
    // NAI 4.5/V5 中整句包裹双引号会被解析为「画面内要画出来的文字」，普通叙事句严禁整句套引号！
    .replace(/^["“]([^"”]+)["”]$/g, '$1')
    .replace(/\b(?:a\s+)?(?:side\s+)?cutaway\s+(?:view|composition|shot)\s+splits?\s+(?:the\s+)?([^:.,]+)/gi,
      'A continuous low side view across $1')
    .replace(/\b(?:(?:side\s+)?cutaway\s+(?:view|composition|shot)|split[- ]?screen)\b/gi, 'continuous side view')
    .trim();
  let size: Orientation = rawSize;

  const chars = rawCharacters.map(ch => {
    const nl = cleanVisualText(scrubVisualNl(ch.nl ?? '', removedEffects));
    const tags = splitTags(scrubVisualTags(ch.tag, removedEffects)).map(t => {
      if (/^1girl$/i.test(t)) return 'girl';
      if (/^1boy$/i.test(t)) return 'boy';
      const key = tokenKey(t);
      if (/^(?:(?:bright|deep|flushed|very) )?red ears$/.test(key)) {
        return t.replace(/(?:\w+[\s_]+)?red[\s_]+ears/i, 'ear blush');
      }
      // 只改眼眶泛红的描述，独立的 red eyes 仍是瞳色。
      if (/^(?:red puffy|puffy red) eyes$/.test(key)) return t.replace(/[\w\s]+eyes/i, 'puffy eyes');
      if (/^(?:(?:teary|wet) red(?:dened)?|red(?:dened)? (?:teary|wet)) eyes$/.test(key)) {
        return t.replace(/[\w\s]+eyes/i, 'teary eyes');
      }
      if (/^(?:reddened|(?:slightly|faintly|mildly|lightly) red(?:dened)?) eyes$/.test(key)) {
        return t.replace(/[\w\s]+eyes/i, 'flushed eye corners');
      }
      return t;
    });
    const observer = isPartialObserverBlock(tags) ? observerCues(tags, nl) : undefined;
    return { ...ch, nl, tags: observer?.tags ?? tags, observer };
  });

  // 多女单男时 double 指协作。只有实际改写过动作才补负约束。
  if (baseTags.some(t => /^[2-9]\d*girls$/i.test(t)) && baseTags.some(t => /^1boy$/i.test(t))
    && !baseTags.some(t => /^(?:[2-9]|[1-9]\d+|multiple )boys$/.test(tokenKey(t)))) {
    let rewritten = false;
    const cooperative = (tag: string) => {
      if (!/^(?:(?:source|target|mutual)#)?double (?:oral|fellatio|blowjob)$/.test(tokenKey(tag))) return tag;
      rewritten = true;
      return tag.replace(/double[\s_]+(?:oral|fellatio|blowjob)/i, 'cooperative fellatio');
    };
    baseTags = baseTags.map(cooperative);
    for (const ch of chars) ch.tags = ch.tags.map(cooperative);
    if (rewritten && !baseTags.some(t => /^-1::(?:multiple|2) ?penises::$/i.test(t))) baseTags.push('-1::multiple penises::');
  }

  // 在动作配对和道具去重之前判定整帧语境。通话时遮住的是手机底部，保留真实演出和采访设备。
  const context = [baseNl, ...baseTags, ...chars.flatMap(ch => ch.tags)].join(', ').replace(/_/g, ' ');
  const frameText = [context, ...chars.map(ch => ch.nl ?? '')].map(tokenKey).join(', ');
  const activeExposure = ACTIVE_EXPOSURE.test(frameText);
  const microphone = /\bmicrophone\b/i;
  if (microphone.test(context) && /\b(?:smartphone|cellphone|phone|mobile phone)\b/i.test(context)
    && !/\b(?:singing|singer|karaoke|ktv|stage|concert|interview|podcast|studio|broadcast|announcer)\b/i.test(context)) {
    const keep = (tag: string) => !microphone.test(tokenKey(tag));
    baseTags = baseTags.filter(keep);
    for (const ch of chars) {
      ch.tags = ch.tags.map(tag => keep(tag) ? tag : tag.replace(/_/g, ' ')
        .replace(/\b(?:hand\s+)?covering\s+(?:the\s+)?microphone\b/gi, 'hand covering phone bottom')).filter(keep);
    }
  }

  if (chars.length >= 3 || isGroupShot(baseTags)) {
    const keep = (t: string) => !/^(?:foreground (?:blur|blurred|blurry|out of focus)|(?:blurred|blurry|out of focus) foreground)$/.test(tokenKey(t));
    baseTags = baseTags.filter(keep);
    for (const ch of chars) ch.tags = ch.tags.filter(keep);
  }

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
  const fullChars = chars.filter(ch => !isPartialObserverBlock(ch.tags));
  const fullCharCount = fullChars.length;
  const hasPartialObserver = chars.some(ch => isPartialObserverBlock(ch.tags));
  if ((!viewerId || fullCharCount >= 2) && isMutualLipKiss && baseTags.some(t => /^pov$/i.test(t))) {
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
      if (ch.tags.some(isMaleTag) && isPartialObserverBlock(ch.tags)) {
        ch.tags = ch.tags.filter(t => !/^(?:head out of frame|pov hands|pov hand)$/i.test(t));
        if (!ch.tags.some(t => /^(?:profile|three-quarter view)$/i.test(t))) {
          ch.tags.push('profile');
        }
      }
    }
  }

  const hasMaleHeadVisible = chars.some(ch => {
    const isMale = ch.tags.some(isMaleTag);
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

  const observerPolicy = analyzeNonInteractiveObserver({
    baseTags,
    baseNl,
    chars: chars.map(ch => ({ tags: ch.tags, nl: ch.nl })),
    hasPartialObserver,
    allowLegacyOutsideObserver: !viewerId && outsideObserver,
  });
  if (observerPolicy.stripPov) {
    baseTags = baseTags.filter(t => !/^(?:pov|pov hands|pov hand)$/i.test(tokenKey(t)));
  }
  if (observerPolicy.stripViewerGaze) {
    const keep = (tag: string) => !VIEWER_GAZE_TAG_RE.test(tokenKey(tag));
    baseTags = baseTags.filter(keep);
    baseNl = stripViewerGazeNl(baseNl);
    for (const ch of chars) {
      ch.tags = ch.tags.filter(keep);
      if (ch.nl) ch.nl = stripViewerGazeNl(ch.nl);
    }
  }

  if (!viewerId && (
    (hasMaleHeadVisible && (!nextEnabled() || !outsideObserver)) ||
    observerOnScreen ||
    (fullCharCount >= 2 && !outsideObserver
      && !(fullChars.some(ch => ch.tags.some(isMaleTag)) && allFullCharactersAddressViewer(fullChars)))
  )) {
    baseTags = baseTags.filter((t) => !/^pov$/i.test(t));
  }

  // 3. 保留 POV 时移除冲突外部视角词,并清理局部男块的全身/头部泄漏词
  const stillPov = baseTags.some(t => /^pov$/i.test(t));
  const singleHandObservers = new Set<typeof chars[number]>();
  const maleObservers = chars.filter(ch => ch.tags.some(isMaleTag) && isPartialObserverBlock(ch.tags));
  // 画外描述和被对方抓住衣角都不能证明观察者伸手。另一角色的动作不参与判断。
  const passiveOnly = maleObservers.length > 0 && maleObservers.every(ch => {
    const text = [...ch.tags, ch.observer?.nl ?? ch.nl ?? ''].map(tokenKey).join(', ');
    if (OBSERVER_ACTION.test(text)) return false;
    return ch.observer?.hidden || (stillPov && PASSIVE_CONTACT.test(text) && !/\b(?:penis|crotch)\b/.test(text));
  });
  if (stillPov) {
    const conflictExtRe = /^(three-quarter(?: side| front)? view|from side|over-the-shoulder)$/i;
    baseTags = baseTags.filter(t => !conflictExtRe.test(t));
    const footFocus = baseTags.some(t => tokenKey(t) === 'foot focus') && !baseTags.some(t => tokenKey(t) === 'pov crotch');
    const shot = footFocus ? 'medium shot' : 'cowboy shot';
    baseTags = baseTags.map(t => tokenKey(t) === 'full body' ? shot : t);
    // 在自动配对前判断手数。有明确的观察者时，对方伸手不算观察者的动作。
    const marked = chars.filter(ch => markedObserver(ch.tags));
    const observers = marked.length ? marked : chars.filter(ch => isPartialObserverBlock(ch.tags));
    for (const ch of observers) if (isSingleHand(ch.tags, ch.observer?.nl ?? ch.nl)) singleHandObservers.add(ch);

    // 正面 POV 骑乘时以后腰两侧为锚点，背面构图和完整角色保留原动作。
    const cowgirl = (tag: string) => tokenKey(tag) === 'cowgirl position';
    const rearView = /\b(?:reverse cowgirl|from behind|back turned|facing away)\b/;
    if ((baseTags.some(cowgirl) || chars.some(ch => ch.tags.some(cowgirl)))
      && !rearView.test(tokenKey(context)) && !chars.some(ch => rearView.test(tokenKey(ch.nl ?? '')))) {
      for (const ch of maleObservers) {
        ch.tags = dedup(ch.tags.map(tag => REAR_CONTACT.test(tokenKey(tag)) ? "hands on another's hips" : tag));
      }
    }
  }

  if (singleHandObservers.size || passiveOnly) baseTags = baseTags.filter(tag => tokenKey(tag) !== 'pov hands');

  // 4. 单女/无男主块时严禁出现 pov crotch / pov penis
  const hasMaleBlock = chars.some(ch => ch.tags.some(isMaleTag));
  if (!hasMaleBlock || baseTags.some(t => /^solo$/i.test(t))) {
    baseTags = baseTags.filter(t => !/^(pov crotch|pov penis)$/i.test(t));
  }

  // 5. 1M1F NSFW 自动补 hetero
  const hasFemaleBlock = chars.some(ch => ch.tags.some(t => /^girl$/i.test(t)));
  // 只补跨坐者手部动作缺失的归属，明确的自触、遮挡和已有归属均不匹配。
  if (chars.length >= 2 && hasFemaleBlock && hasMaleBlock && !base.some(t => tokenKey(t) === 'solo')) {
    const onTop = baseTags.some(t => STRADDLING.test(tokenKey(t)));
    for (const ch of chars) {
      if (!ch.tags.some(t => /^girl$/i.test(t)) || (!onTop && !ch.tags.some(t => STRADDLING.test(tokenKey(t))))) continue;
      ch.tags = ch.tags.map(t => BARE_HAND_ON_CHEST.test(tokenKey(t)) ? t.replace(/chest/i, "another's chest") : t);
    }
  }
  const nsfwAnchorRe = /^(sex|vaginal|anal|missionary|doggystyle|cowgirl position|fellatio|handjob|footjob|paizuri|cunnilingus|foot licking|breast sucking|breast grab|squirting|thighjob|fingering)$/i;
  const isNsfwScene = baseTags.some(t => nsfwAnchorRe.test(t))
    || chars.some(ch => ch.tags.some(t => /^(?:source|target)#(?:sex|vaginal|anal|fellatio|handjob|footjob|paizuri|cunnilingus|foot licking|breast sucking|breast grab|thighjob)$/i.test(t)));
  if (hasFemaleBlock && hasMaleBlock && isNsfwScene && !baseTags.some(t => /^hetero$/i.test(t))) {
    const countIdx = baseTags.findIndex(t => /^\d+(?:girls?|boys?)$/i.test(t));
    let insertAt = countIdx >= 0 ? countIdx + 1 : 0;
    while (insertAt < baseTags.length && /^\d+(?:girls?|boys?)$/i.test(baseTags[insertAt])) insertAt += 1;
    baseTags.splice(insertAt, 0, 'hetero');
  }

  // 清洗上下文重写过的标签，纠偏固定不对称亲密方向，再让有效的主动与被动动作配对。
  normalizeFrameInteractions(chars, removedInvalidInteractions).forEach((ch, index) => { chars[index].tags = ch.tags; });
  fixFixedAsymmetricDirections(chars, baseTags);
  if (chars.length === 2) {
    const [a, b] = chars;
    const syncPair = (from: typeof a, to: typeof b) => {
      const existing = new Set(to.tags.map(contactKey));
      for (const t of from.tags) {
        const match = (t.match(INTERACTION_WEIGHT)?.[2] ?? t).match(/^(source|target)#(.+)$/i);
        if (!match || !canMirrorAction(match[2])) continue;
        const want = (match[1].toLowerCase() === 'source' ? 'target#' : 'source#') + match[2].trim();
        const key = contactKey(want);
        if (existing.has(key)) continue;
        existing.add(key);
        to.tags.push(want);
      }
    };
    syncPair(a, b);
    syncPair(b, a);
    normalizeFrameInteractions(chars).forEach((ch, index) => { chars[index].tags = ch.tags; });
  }
  // 配对完成后再去重，否则另一方的孤立标签会把已删动作补回来。
  const prunedHug = pruneRedundantActions(chars);
  // 仅同步删除因手位冗余被裁掉的全局动作，保留多人帧另一组仍有效的拥抱。
  if (prunedHug && !chars.some(ch => ch.tags.some(t => /^(?:source|mutual)#hug(?: from behind)?$/.test(tokenKey(t))))) {
    baseTags = baseTags.filter(t => !/^(?:(?:source|target|mutual)#)?hug(?: from behind)?$/.test(tokenKey(t)));
  }
  if (stillPov) {
    prunePovShoulderPairs(chars);
    if (prunePovMassagePairs(chars)) {
      baseTags = baseTags.filter(t => !/^(?:(?:source|target|mutual)#)?(?:[\w-]+ )?massage$/.test(tokenKey(t)));
    }
  }
  pruneUnpairedOrMalformedActions(baseTags, chars);
  baseTags = pruneRepeatedProps(baseTags, chars, baseNl);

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
      if (ch.tags.some(isMaleTag)) {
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
      if (ch.tags.some(isMaleTag)) {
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
    const setting = tokenKey([...baseTags, baseNl].join(', '));
    const offBed = /\b(?:bathtub|bathroom|shower|tub|sofa|couch|chair|bench|car|floor|outdoors)\b/.test(setting)
      && !/\b(?:bed|bedroom|bedsheets|pillow)\b/.test(setting);
    const target = /^target#foot licking$/i;
    const hasTarget = chars.some(ch => ch.tags.some(t => target.test(t)));
    // 单帧单重几何：foot licking 严禁与 sex/vaginal 叠放（NAI 4.5 会导致肢体扭曲与多余器官）
    baseTags = baseTags.filter(t => !/^(sex|vaginal|missionary|doggystyle)$/i.test(t));
    for (const ch of chars) {
      // 有明确配对时不向旁观者补动作。保留目标的双腿姿态，避免先删掉 both legs raised 再误套模板。
      const isTarget = ch.tags.some(t => hasTarget ? target.test(t) : /^girl$/i.test(t));
      ch.tags = ch.tags
        .filter(t => !/^(legs on another's shoulders|sex|vaginal|(?:source|target)#(?:sex|vaginal))$/i.test(t)
          && (isTarget || !/^(legs up|both legs raised)$/i.test(t)))
        .map(t => (/^sucking toes$/i.test(t) ? 'licking another\'s toes' : t));
      // 注意 2girls 百合舔脚场景（F22#5）：绝不给跪着舔脚的主动方（source#foot licking / kneeling）塞伸腿词，并主动清掉已误带的伸腿词！
      const isFootLicker = ch.tags.some(t => /^(?:source#foot licking|kneeling|licking another's toes)$/i.test(t));
      if (isFootLicker) {
        ch.tags = ch.tags.filter(t => !/^(?:one leg extended forward|other leg flat on bed)$/i.test(t));
      } else if (isTarget) {
        if (ch.tags.some(t => /\b(?:legs (?:pressed together|together|lifted|up)|both legs|kneeling|standing)\b/.test(tokenKey(t)))) continue;
        if (!ch.tags.some(t => /\b(?:(?:one|left|right) )?leg (?:extended|raised|lifted)\b/.test(tokenKey(t)))) {
          ch.tags.push('one leg extended forward');
        }
        if (!offBed && !ch.tags.some(t => /other leg flat/i.test(t))) {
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
        ch.tags.some(isMaleTag)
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
    const isBehindGropeMale = ch.tags.some(isMaleTag)
      && ch.tags.some(t => /^(?:standing behind another|behind another)$/i.test(t))
      && ch.tags.some(t => /^(?:source#breast grab|hands on another's breasts?|hands on another's chest)$/i.test(t));
    if (isBehindGropeMale) {
      ch.tags = ch.tags.filter(t => !/^arms around another's (?:torso|waist)$/i.test(t));
    }
    if (
      isPovCowgirl
      && ch.tags.some(isMaleTag)
      && ch.tags.some(t => /^hands on another's breasts?$/i.test(t))
    ) {
      ch.tags = ch.tags.filter(t => !/^pov hands$/i.test(t));
    }
  }

  const hasMirror = hasFrameMirror(baseTags);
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
      if (ch.tags.some(isMaleTag)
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
  const isFellatio = baseTags.some(t => /^(?:fellatio|oral|licking penis|imminent oral)$/.test(tokenKey(t)))
    || chars.some(ch => ch.tags.some(t => /^(?:(?:source|target)#)?(?:fellatio|oral|performing oral|licking penis|imminent oral)$/.test(tokenKey(t))));
  const isHighAnglePovOral = stillPov && isFellatio && baseTags.some(t => /^(?:from above|high angle|pov crotch)$/i.test(t));
  const directContact = !CLOTHED_CONTACT.test(frameText)
    && (baseTags.some(t => LOWER_CONTACT.test(tokenKey(t))) || chars.some(ch => ch.tags.some(t => LOWER_CONTACT.test(tokenKey(t)))));
  const hasLowerFocus = baseTags.some(t => /^(foot focus|lower body|full body|pov crotch|pussy focus|crotch focus)$/i.test(t));

  const lowerBodyActRe = /^(missionary|doggystyle|sex|vaginal|anal|(?:source|target)#(?:sex|vaginal|anal))$/i;
  const offFrameFootRe = /^(curled toes|barefoot|no shoes|toes)$/i;
  const offFrameShoeRe = /(?:ankle strap heels|high heels|low heels|heels|loafers|sneakers|running shoes?|shoes|boots)$/i;
  const gazeRe = /^looking (?:at|away|down|up|back|to|over|left|right|forward|past|towards?)\b/;
  const povMaleLeakRe = /^(standing|sitting|sitting on bed|sitting on bathtub edge|sitting on chair|short\s+\w+\s+hair|layered hair|forehead|profile|back of head)$/i;

  if (isUpperBody && !hasLowerFocus && !isFellatio) {
    baseTags = baseTags.filter(t => !lowerBodyActRe.test(t));
  }

  const closed = isClosedEyeCue;
  const keepWithoutIris = (t: string) => {
    const key = tokenKey(t);
    return !isColorTrait(key, 'eyes') && key !== 'dark eyes' && !gazeRe.test(key);
  };
  const solo = !hasMulti && chars.length <= 1;
  const soloClosed = solo && baseTags.some(closed);
  const mergedEyeTags = [...baseTags, ...(chars[0]?.tags ?? [])];
  const soloCovered = solo && classifyEyeVisibility(mergedEyeTags) === 'covered';
  baseTags = reconcileBodyCrop(baseTags, baseTags);
  if (soloCovered) {
    baseTags = stripHiddenEyeTags(baseTags);
    baseNl = stripCoveredNl(baseNl);
  }
  const keepBackView = (tag: string) => closed(tag) || isEyeOcclusionCue(tag) || !isBackViewEyeDetail(tokenKey(tag)) && !VIEWER_GAZE_TAG_RE.test(tokenKey(tag));
  const soloEyes = solo && chars[0] && resolveBackViewEyeVisibility(baseTags, chars[0].tags, chars[0].nl);
  if (soloEyes === 'uncertain') baseTags = baseTags.filter(keepUncertainEyeTag);
  if (soloEyes === 'hidden') {
    baseTags = baseTags.filter(keepBackView);
    baseNl = stripBackViewEyeNl(stripViewerGazeNl(baseNl));
  }
  if (solo && (soloClosed || soloCovered || chars[0]?.tags.some(t => closed(t)))) {
    baseTags = baseTags.filter(keepWithoutIris);
  }
  const fixedChars: ImageCharacterPrompt[] = chars.map(ch => {
    let cTags = ch.tags.map(t => (/^(messy hands|oily hands)$/i.test(t) ? 'hands raised' : t));
    const isMale = cTags.some(isMaleTag);
    if (cTags.some(t => /^(?:old man|mature male)$/.test(tokenKey(t)))) {
      cTags = cTags.filter(t => tokenKey(t) !== 'boy');
    }
    if (cTags.some(t => DISPLACED_UNDERWEAR.test(tokenKey(t)))) {
      cTags = cTags.filter(t => !/^(?:exposed )?panties$/.test(tokenKey(t)));
    } else if (directContact && cTags.some(t => /^girl$/i.test(t)) && !DISPLACED_UNDERWEAR.test(tokenKey(ch.nl ?? ''))
      && ![...cTags, ch.nl ?? ''].some(t => REMOVING_UNDERWEAR.test(tokenKey(t)))) {
      cTags = cTags.filter(t => !INTACT_UNDERWEAR.test(tokenKey(t)));
    }
    const hasClosedEyes = soloClosed || cTags.some(closed);
    const covered = solo ? soloCovered : classifyEyeVisibility(cTags) === 'covered';
    if (covered) {
      cTags = stripHiddenEyeTags(cTags);
      if (!solo) {
        const subjects = [ch.name];
        if (chars.filter(c => c.tags.some(isMaleTag) === isMale).length === 1) {
          subjects.push(...(isMale ? ['man', 'boy', 'he'] : ['woman', 'girl', 'she']));
        }
        baseNl = baseNl.split(/(?<=[.!?;])\s+|\s+(?=(?:while|but|and) (?:the |she |he |[A-Z]))/).map(part => {
          const text = part.replace(/^(?:(?:while|and|but) )?(?:the )?/i, '').toLowerCase();
          return subjects.some(name => name && text.startsWith(name.toLowerCase() + ' ')) ? stripCoveredNl(part) : part;
        }).join(' ');
      }
    }
    if (hasClosedEyes || covered) {
      cTags = cTags.filter(t => (isEyeOcclusionCue(t) || keepWithoutIris(t)) && !(hasClosedEyes && /^ahegao$/i.test(t)));
    }
    const turningToPovPat = stillPov && cTags.some(t => /^target#(?:hand on another's shoulder|shoulder pat)$/.test(tokenKey(t)))
      && cTags.some(t => VIEWER_GAZE_TAG_RE.test(tokenKey(t)));
    const eyeView = resolveBackViewEyeVisibility(baseTags, cTags, ch.nl);
    const hiddenEyes = !turningToPovPat && eyeView === 'hidden';
    if (eyeView === 'uncertain') cTags = cTags.filter(keepUncertainEyeTag);
    const projected = observerProjection?.visible && (observerProjection.name ?? observerProjection.observerId) === ch.name
      && (!viewerId || viewerId === observerProjection.observerId) ? observerProjection : undefined;
    if (hiddenEyes) cTags = cTags.filter(keepBackView);
    if (stillPov && isMale && isPartialObserverBlock(cTags)) {
      cTags = cTags.filter(t => !povMaleLeakRe.test(t) || projected?.supportPose === tokenKey(t));
      if (!cTags.some(t => tokenKey(t) === 'head out of frame')) {
        const maleIdx = cTags.findIndex(isMaleTag);
        cTags.splice(maleIdx >= 0 ? maleIdx + 1 : 0, 0, 'head out of frame');
      }
    }
    // 保留观察者标记到补完 head out of frame，避免再次清洗时丢失 POV。
    if (singleHandObservers.has(ch)) cTags = cTags.filter(tag => tokenKey(tag) !== 'pov hands');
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
    if (isHighAnglePovOral && !isMale && !isPartialObserverBlock(cTags)) {
      const offFrameOralBottomRe = /^(?:unbuttoned pants|pants down|(?:\w+\s+){0,3}(?:pants|trousers|jeans|shorts|slacks|leggings|long skirt|pleated skirt|knee-length skirt|pencil skirt|miniskirt))$/i;
      cTags = cTags.filter(t => !offFrameOralBottomRe.test(t));
    }
    if (!isMale) cTags = reconcileChestTags(cTags, ch.nl ?? '', baseTags, activeExposure);
    cTags = reconcileBodyCrop(baseTags, cTags);
    let cleanedNl = ch.nl
      ? ch.nl.replace(/\b(messy|oily|greasy)\s+hands\b/gi, 'raised hands')
      : ch.nl;
    if (covered && cleanedNl) cleanedNl = stripCoveredNl(cleanedNl);
    if (hiddenEyes && cleanedNl) cleanedNl = stripBackViewEyeNl(stripViewerGazeNl(cleanedNl));
    if (!stillPov && cleanedNl) {
      cleanedNl = cleanedNl.replace(/\breaching(?:\s+symmetrically)?\s+from\s+(?:the\s+)?(?:bottom|lower)\s+left\s+and\s+(?:bottom|lower)\s+right\b/gi, 'reaching forward symmetrically');
    }
    if (stillPov && projected && isPartialObserverBlock(cTags)) cTags.push(...projected.requiredTags);
    return { name: ch.name, tag: dedup(expandSafeBustTags(cTags)).join(', '), nl: cleanedNl };
  });

  // Positive groups can span multiple split tags. Negative groups remain atomic.
  const cameraView = /^(?:security camera view|surveillance footage|cctv footage)$/;
  const positiveMembers = new Set<string>();
  const negativeMembers = new Set<string>();
  for (const tag of baseTags) {
    const members = tag.startsWith('-') ? negativeMembers : positiveMembers;
    for (const part of tag.replace(/^[+-]?[\d.]+::|::$/g, '').split(',')) members.add(tokenKey(part));
  }
  if ([...positiveMembers].some(key => cameraView.test(key))) {
    const missing = ['timestamp', 'watermark', 'ui', 'overlay']
      .filter(key => !positiveMembers.has(key) && !negativeMembers.has(key));
    if (missing.length) baseTags.push('-1::' + missing.join(', ') + '::');
  }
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
