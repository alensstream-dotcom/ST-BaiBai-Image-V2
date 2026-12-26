import { CharIdentityIndex, nameKey } from '@/state/charIdentity';
import type { CharTagEntry } from '@/state/charTags';
import { guardAppearance } from './appearanceGuard';
import { entriesAtPosition, type PositionedCharOp } from './charAnchors';
import type { TargetSegment } from './clean';
import type { ImageInsertion, ImagePlan } from './protocol';
import { HEADLESS_CROP_TOKENS, isColorTrait, tokenKey, visibilityMask } from './visibilityMask';
import type { WardrobeHistory } from './wardrobe';
import { LAYER_ORDER, parseOutfit, type WardrobeState } from './wardrobeLayers';
import { nonRealFrame, wardrobeScene } from './wardrobeScene';

export type LintCode =
  | 'CAST_COUNT' | 'CAST_GENDER' | 'TIME_JUMP' | 'SPACE_JUMP' | 'SHARED_ITEM'
  | 'CLOSED_IRIS' | 'NO_MIRROR' | 'POV_MISSING' | 'IDENTITY_AMBIGUOUS'
  | 'APPEARANCE_CONFLICT' | 'WARDROBE_CONFLICT' | 'PROP_OWNER' | 'PROP_BROKEN';

export interface LintHint {
  index: number;
  position: string;
  code: LintCode;
  message: string;
}

interface LintInput {
  plan: ImagePlan;
  segments: TargetSegment[];
  profiles?: CharTagEntry[];
  ops?: PositionedCharOp[];
  history?: WardrobeHistory;
  nlOn?: boolean;
  handover?: string;
}

const tokens = (tag: string) => tag.split(',').map(tokenKey).filter(Boolean);
const gender = (tags: string[]) => {
  const girl = tags.some(t => /^(?:1?girl|woman|female)$/.test(t));
  const boy = tags.some(t => /^(?:1?boy|man|male)$/.test(t));
  return girl && boy ? 'both' : girl ? 'girl' : boy ? 'boy' : 'unknown';
};

function checkCast(base: string[], actors: string[][]): LintCode | undefined {
  let girls = 0;
  let boys = 0;
  let counted = false;
  for (const tag of base) {
    const count = tag.match(/^(\d+)\s*(girl|boy)s?$/);
    if (count) {
      counted = true;
      if (count[2] === 'girl') girls += Number(count[1]);
      else boys += Number(count[1]);
    } else if (tag === 'no humans') counted = true;
  }
  if (!counted) return;
  const pov = base.includes('pov');
  const partial = pov ? actors.findIndex(tags => tags.some(t =>
    HEADLESS_CROP_TOKENS.some(crop => crop === t) || /^pov (?:arms?|hands?)$|reaching from (?:the )?(?:bottom|lower)/.test(t))) : -1;
  // 第一人称允许一个画外观察者，或一个不计入 Base 的局部块。不能豁免其他完整角色。
  const count = girls + boys;
  const excluded = partial >= 0 && actors.length === count + 1 ? partial : -1;
  const missingViewer = pov && partial < 0 && actors.length > 0 && actors.length + 1 === count;
  if (actors.length - Number(excluded >= 0) !== count && !missingViewer) return 'CAST_COUNT';
  const labels = actors.filter((_, i) => i !== excluded).map(gender);
  if (labels.includes('both') || labels.filter(g => g === 'girl').length > girls ||
    labels.filter(g => g === 'boy').length > boys) return 'CAST_GENDER';
}

const propPattern = /\b(?:umbrella|parasol|camera|phone|smartphone|suitcase|backpack|key|book|guitar|violin|briefcase)\b/;
function propOf(text: string) {
  const key = tokenKey(text);
  return key.match(propPattern)?.[0] ?? key.match(/\b(?:black|white|red|blue|green|brown|grey|gray|yellow|pink|purple|beige|navy|tan)\s+(?:coat|jacket|overcoat|blazer)\b/)?.[0];
}
const time = (t: string) => /\b(?:night|midnight|nighttime|moonlight)\b|深夜|夜晚|夜里|午夜|夜色/.test(t) ? 'night'
  : /\b(?:morning|daylight|daytime|sunlight|day|sunrise)\b|清晨|早晨|白天|午后/.test(t) ? 'day' : '';
const space = (t: string) => /\bindoors?\b|室内|屋内/.test(t) ? 'inside'
  : /\boutdoors?\b|室外|户外|屋外/.test(t) ? 'outside' : '';
const timingCue = /天亮|破晓|日落|天黑|入夜|黎明|黄昏|日出|天色.{0,4}(?:亮|暗)|(?:小时|时辰)后|到了(?:早|晚)|次日|过夜|夜幕|hours later|sunrise|night fell/i;
const movingCue = /进门|出门|进屋|出屋|走进|走出|进入|离开|踏入|踏出|跨过.{0,3}门|回到|赶到|来到|转场|切换|室内|室外|屋外|户外|entered|stepped (?:in|out)|went outside|left the/i;
const pendingCue = /正要|差点|还没|未曾|即将|悬停|险些|刚要|准备|尚未|将要|almost|about to|not yet/i;
/** 双人同框时真正容易触发肢体/遮挡/物理/武器/NSFW 错位的高危互动词；纯站立对话且体检全绿可直通 L0 省去二次大模型调用。 */
const highRiskInteractionCue =
  /\b(?:piggyback|carrying|bridal carry|princess carry|hug|hugging|embrace|kiss|kissing|grabbing|holding another|pinning|pinned|kabedon|collar|weapon|sword|knife|dagger|gun|pistol|rifle|sex|vaginal|penis|pussy|crotch|missionary|doggystyle|cunnilingus|fellatio|foot licking|barefoot|breast|groping|twintails|straddling|lap|lap sitting|pov)\b|source#|target#/i;

function isHighRiskMultiFrame(image: ImageInsertion): boolean {
  if (image.characters.length >= 3) return true;
  if (image.characters.length < 2) return false;
  const combined = [
    image.tag,
    image.nl,
    ...image.characters.map(c => `${c.tag} ${c.nl}`),
  ].join(' ');
  return highRiskInteractionCue.test(combined);
}

/** 只选择一个截止点；同分优先较早者。保留原始序号，禁止按子数组重新编号。 */
export function selectGroundingGroup(images: ImageInsertion[], hints: readonly LintHint[], risks: ReadonlySet<string> = new Set()) {
  const score = (image: ImageInsertion) => hints.filter(h => h.position === image.position).length * 10 +
    Number(risks.has(image.position));
  const best = images.slice().sort((a, b) => score(b) - score(a) || a.sourceLine - b.sourceLine)[0];
  const indices = images.flatMap((img, i) => img.position === best?.position ? [i] : []);
  return { position: best?.position, indices };
}

/** 按剧情顺序做只读扫描。提示只描述当前缺陷，不拼接后帧或举证原文。 */
export function lintStoryConsistency({
  plan, segments, profiles = [], ops = [], history, nlOn = true, handover = '',
}: LintInput) {
  const lintHints: LintHint[] = [];
  const risks = new Set<string>();
  const scene = wardrobeScene(segments, history?.continuing, plan.events);
  const previous = new Map<string, WardrobeState>();
  const identities = new CharIdentityIndex(profiles);
  const canonical = (name: string) => {
    const match = identities.resolve(name);
    return match.kind === 'ambiguous' ? '' : nameKey(match.kind === 'bound' ? match.name : name);
  };
  for (const entry of history?.entries ?? []) previous.set(canonical(entry.name), entry.state);
  const props = new Map<string, { owner?: string; broken?: boolean }>();
  let lastTime = time(handover.toLowerCase());
  let lastSpace = space(handover.toLowerCase());
  let lastAway = !!history?.continuing;
  let risk = !!plan.changes.length || !!plan.events?.length || !!plan.world || !!history?.continuing;
  for (const [n, point] of scene.points.entries()) {
    const position = segments[n].id;
    const transition = point.events.some(e => e.op === 'scene' || e.op === 'world');
    const changed = point.day || point.publicScene || point.change || point.away !== lastAway;
    if (changed || transition || point.away || point.events.length || pendingCue.test(point.text)) {
      risks.add(position);
      risk = true;
    }
    if (transition || point.away !== lastAway || point.day) {
      lastTime = lastSpace = '';
      props.clear();
    }
    if (!pendingCue.test(point.text) && !point.away && !plan.world) {
      if (timingCue.test(point.text)) lastTime = '';
      if (movingCue.test(point.text)) lastSpace = '';
      const narrative = point.text.toLowerCase();
      lastTime = time(narrative) || lastTime;
      lastSpace = space(narrative) || lastSpace;
    }
    if (changed || transition || point.events.some(e => ['wear', 'takeOff', 'condition'].includes(e.op))) {
      previous.clear();
    }
    lastAway = point.away;
    if (!point.away && !plan.world) for (const e of point.events) {
      const prop = propOf(e.what ?? '');
      if (!prop) continue;
      if (e.op === 'handoff' && e.to && canonical(e.to) && canonical(e.who ?? '') !== canonical(e.to)) {
        props.set(prop, { owner: canonical(e.to) });
      }
      if (e.op === 'break') props.set(prop, { broken: true });
    }
    const here = plan.images.flatMap((image, index) => image.position === position ? [{ image, index }] : []);
    if (!here.length) continue;
    const entries = entriesAtPosition(profiles, ops.filter(o => o.sourceLine <= point.line), point.line);
    for (const { image, index } of here) {
      const add = (code: LintCode, message: string) => {
        if (!lintHints.some(h => h.index === index && h.code === code)) lintHints.push({ index, position, code, message });
      };
      const base = tokens(image.tag);
      const actors = image.characters.map(c => tokens(c.tag));
      const cast = checkCast(base, actors);
      if (cast === 'CAST_COUNT') add(cast, '核对 Base 人数与人物块数量，保留合法画外观察者。');
      if (cast === 'CAST_GENDER') add(cast, '人物块性别与 Base 计数冲突，按实际角色核对。');
      if (isHighRiskMultiFrame(image) || nonRealFrame(image)) { risks.add(position); risk = true; }
      const visual = [base, ...actors].flat();
      const eyeGroups = actors.length === 1 ? [visual] : [base, ...actors];
      if (eyeGroups.some(tags => tags.some(t => /^(?:closed eyes|eyes closed|shut eyes|eyes shut|eyes tightly closed|tightly closed eyes)$/.test(t)) &&
        tags.some(t => isColorTrait(t, 'eyes')))) add('CLOSED_IRIS', '闭眼处残留瞳色，请移除不可见的虹膜词。');
      const descriptors = visual.join(', ') + (nlOn ? ' ' + [image.nl, ...image.characters.map(c => c.nl)].join(' ').toLowerCase() : '');
      const hasAmbientSurfaceReflection = /\b(?:wet|water|puddle|rain|neon|light|street|floor)\s+reflections?\b/.test(descriptors);
      if (/\breflections?\b/.test(descriptors) && !/\bmirrors?\b/.test(descriptors) && !hasAmbientSurfaceReflection) {
        add('NO_MIRROR', '反射缺少镜面依据，检查普通玻璃是否复制了人物。');
      }
      if (nlOn && !base.includes('pov') && /\b(?:first[ -]person (?:view|perspective|pov)|viewer['’]s)\b/i.test(image.nl)) {
        add('POV_MISSING', '叙事句使用第一人称视点，核对 Base 缺失的 pov 与观察者构图。');
      }
      const away = !!plan.world || point.away || nonRealFrame(image);
      if (!away) {
        const t = time(base.join(' '));
        const s = space(base.join(' '));
        if (lastTime && t && t !== lastTime) add('TIME_JUMP', '连续场景昼夜突变，检查时间和环境光。');
        if (lastSpace && s && s !== lastSpace) add('SPACE_JUMP', '缺少进出或换场依据，核对室内外位置。');
        lastTime = t || lastTime;
        lastSpace = s || lastSpace;
      }
      const owners = new Map<string, string>();
      const castNames = new Set<string>();
      for (const [j, actor] of image.characters.entries()) {
        const name = canonical(actor.name);
        if (!name || castNames.has(name)) {
          add('IDENTITY_AMBIGUOUS', '角色名或别名出现歧义，核实身份，勿合并人物。');
          continue;
        }
        castNames.add(name);
        const expected = entries.find(e => nameKey(e.name) === name);
        if (expected) {
          const projected = tokens(guardAppearance(image.tag, actor.tag, expected));
          if (actors[j].some(t => !projected.includes(t))) {
            add('APPEARANCE_CONFLICT', '可见外貌与当前角色档案冲突，核对发色、发型和瞳色。');
          }
        }
        for (const atom of actors[j]) {
          if (/^(?:no |without |looking at |sharing |shared |under )|\b(?:removed|discarded|on floor|camera angle)\b/.test(atom)) continue;
          const prop = propOf(atom);
          if (!prop) continue;
          if (owners.has(prop) && owners.get(prop) !== name &&
            !/各自|各拿|一人一|两(?:把|件|台|部)|同款|分别拿|each (?:has|holds)/i.test(point.text)) {
            add('SHARED_ITEM', '多人同时持有或穿戴 ' + prop + '，核对数量与归属。');
          }
          owners.set(prop, name);
          const event = !away && props.get(prop);
          if (event && event.owner && event.owner !== name) add('PROP_OWNER', '交接后物件仍在原持有者处，核对递出与接收方向。');
          if (event && event.broken && !/\b(?:broken|shattered|damaged|cracked)\b/.test(atom)) {
            add('PROP_BROKEN', '已损坏物件仍像完好可用，核对物件状态。');
          }
        }
        if (away) continue;
        const mask = visibilityMask(image.tag, actor.tag);
        const seen = parseOutfit(actor.tag);
        const old = previous.get(name);
        for (const layer of LAYER_ORDER) {
          if (mask.exemptLayers.has(layer) || mask.modifiers.has(layer)) continue;
          const prior = old?.layers[layer];
          const current = seen.layers[layer];
          if (current?.state !== 'set' || !prior || prior.state === 'stale') continue;
          if (prior.state === 'cleared' || tokenKey(prior.tags[0]) !== tokenKey(current.tags[0])) {
            add('WARDROBE_CONFLICT', '连续穿搭与已知层或移除记录冲突，核对换装依据。');
          }
        }
        previous.set(name, { layers: { ...old?.layers, ...seen.layers }, conditions: seen.conditions });
      }
    }
  }
  const group = selectGroundingGroup(plan.images, lintHints, risks);
  return { lintHints, group, fast: !risk && !lintHints.length };
}
