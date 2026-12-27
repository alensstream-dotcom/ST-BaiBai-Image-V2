import {
  inspectBeat,
  excessForce,
  inferBeat,
  beatSlice,
  carryAtFrame,
  candidateAt,
  activeProfiles,
  atPoint,
  turningPoints,
  type FloorEvidence,
} from './storyEvidence';
import { observerView } from './protocol';
import { CharIdentityIndex, nameKey } from '@/state/charIdentity';
import type { CharTagEntry } from '@/state/charTags';
import { guardAppearance } from './appearanceGuard';
import { entriesAtPosition, type PositionedCharOp } from './charAnchors';
import type { TargetSegment } from './clean';
import type { ImageInsertion, ImagePlan } from './protocol';
import {
  witnessesEnabled,
  shotsEnabled,
  nextEnabled,
  HEADLESS_CROP_TOKENS,
  isColorTrait,
  tokenKey,
  visibilityMask,
} from './visibilityMask';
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
  tape?: FloorEvidence;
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
  if (witnessesEnabled() && /\b(?:handbag|purse|bag)\b/.test(key)) return 'bag';
  if (shotsEnabled() && /\bcup\b/.test(key)) return 'cup';
  return key.match(propPattern)?.[0] ?? key.match(/\b(?:black|white|red|blue|green|brown|grey|gray|yellow|pink|purple|beige|navy|tan)\s+(?:coat|jacket|overcoat|blazer)\b/)?.[0];
}
const time = (t: string) => /\b(?:night|midnight|nighttime|moonlight)\b|深夜|夜晚|夜里|午夜|夜色/.test(t) ? 'night'
  : /\b(?:morning|daylight|daytime|sunlight|day|sunrise)\b|清晨|早晨|白天|午后/.test(t) ? 'day' : '';
const space = (t: string) => /\bindoors?\b|室内|屋内/.test(t) ? 'inside'
  : /\boutdoors?\b|(?<!待机)室外|户外|屋外/.test(t) ? 'outside' : '';
const timingCue = /天亮|破晓|日落|天黑|入夜|黎明|黄昏|日出|天色.{0,4}(?:亮|暗)|(?:小时|时辰)后|到了(?:早|晚)|次日|过夜|夜幕|hours later|sunrise|night fell/i;
const movingCue = /进门|出门|进屋|出屋|走进|走出|进入|离开|踏入|踏出|跨过.{0,3}门|回到|赶到|来到|转场|切换|室内|(?<!待机)室外|屋外|户外|上车|车里|车内|entered|stepped (?:in|out)|went outside|left the/i;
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
  plan, segments, profiles = [], ops = [], history, nlOn = true, handover = '', tape,
}: LintInput) {
  const lintHints: LintHint[] = [];
  const risks = new Set<string>();
  const scene = tape ?? wardrobeScene(segments, history?.continuing, plan.events);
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
      const narrative = point.narrative.toLowerCase();
      lastTime = time(narrative) || lastTime;
      lastSpace = space(narrative) || lastSpace;
    }
    if (changed || transition || point.events.some(e => ['wear', 'takeOff', 'condition'].includes(e.op))) {
      const people = [...tape?.points[n]?.subjects ?? [],...point.events.flatMap(e=>e.who?[e.who]:[])];
      if(!tape || point.day || !people.length) previous.clear();
      else for(const name of people) previous.delete(canonical(name));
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
    const baseProfiles = entriesAtPosition(
      profiles,
      ops.filter((o) => o.sourceLine <= point.line),
      point.line,
    );
    const snapshot = tape && atPoint(tape, position);
    if (snapshot && !nextEnabled())
      for (const prop of snapshot.props)
        props.set(prop.item, {
          owner: prop.owner && canonical(prop.owner),
          broken: prop.status === 'broken',
        });
    for (const { image, index } of here) {
      const early = tape && beatSlice(point, image);
      const state = early && tape ? carryAtFrame(tape, image) : snapshot;
      const available = early
        ? entriesAtPosition(
            profiles,
            ops.filter((o) => o.sourceLine < point.line),
            point.line,
          )
        : baseProfiles;
      const entries = state ? activeProfiles(available, state) : available;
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
      if (nlOn && !base.includes('pov') && observerView(image.nl)) {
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
          const evidenceForItem =
            nextEnabled() && state && !away ? state.props.filter((o) => o.item === prop) : [];
          const separate = evidenceForItem.some((o) => o.instance && o.owner && canonical(o.owner) === name);
          const shared = evidenceForItem.some(
            (o) => o.status === 'shared' && (!o.holders || o.holders.some((h) => canonical(h) === name)),
          );
          if (
            !separate &&
            !shared &&
            owners.has(prop) &&
            owners.get(prop) !== name &&
            !/共同撑|一起撑|合撑|共用|各自|各拿|一人一|两(?:把|件|台|部)|同款|分别拿|each (?:has|holds)/i.test(
              point.text,
            )
          ) {
            add('SHARED_ITEM', '多人同时持有或穿戴 ' + prop + '，核对数量与归属。');
          }
          owners.set(prop, name);
          if (nextEnabled() && state && !away) {
            const held = evidenceForItem.filter((o) =>
              separate ? o.owner && canonical(o.owner) === name : !o.instance,
            );
            if (held.length === 1) {
              const evidence = held[0];
              if (evidence.status === 'broken' && !/broken|shattered|cracked/.test(atom))
                add('PROP_BROKEN', '道具已破损。');
              if (
                (evidence.owner && canonical(evidence.owner) !== name) ||
                evidence.status === 'hidden' ||
                (evidence.status === 'placed' && /holding|carrying/.test(atom))
              )
                add('PROP_OWNER', '检查物件所在位置与当前持有人。');
            }
          }
          const event = !away && !early && !evidenceForItem.length && props.get(prop);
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
  return { lintHints, group, fast: !risk && !lintHints.length, risks:tape?frameRisks(tape,plan,lintHints):[] };
}

export type RiskCode =
  | LintCode
  | 'FORCE_ESCALATION'
  | 'HAND_CROSS'
  | 'CONTACT_MISSING'
  | 'TARGET_UNCLEAR'
  | 'HAND_BUSY'
  | 'REMOTE_ACTOR'
  | 'SOFT_LIGHT'
  | 'MATERIAL_CONFLICT'
  | 'ACTION_REVERSED'
  | 'PHASE_CONFLICT'
  | 'WORLD_AMBIGUOUS'
  | 'NL_CONFLICT'
  | 'EMOTION_CONFLICT'
  | 'COVERAGE_GAP'
  | 'INTERACTION'
  | 'TRANSITION'
  | 'WEAK_DIRECTION'
  | 'SCENE_CONFLICT';
export interface FrameRisk {
  index: number;
  position: string;
  code: RiskCode;
  weight: number;
  level: 1 | 2;
  proof: string;
  actor?: string;
  edge?: string;
}
const weights: Record<RiskCode, number> = {
  FORCE_ESCALATION: 90,
  HAND_CROSS: 30,
  CONTACT_MISSING: 95,
  TARGET_UNCLEAR: 90,
  HAND_BUSY: 90,
  REMOTE_ACTOR: 90,
  SOFT_LIGHT: 25,
  MATERIAL_CONFLICT: 75,
  ACTION_REVERSED: 100,
  PHASE_CONFLICT: 100,
  PROP_OWNER: 95,
  PROP_BROKEN: 95,
  IDENTITY_AMBIGUOUS: 95,
  SHARED_ITEM: 95,
  WORLD_AMBIGUOUS: 90,
  SPACE_JUMP: 90,
  SCENE_CONFLICT: 90,
  NL_CONFLICT: 90,
  APPEARANCE_CONFLICT: 85,
  WARDROBE_CONFLICT: 85,
  CAST_COUNT: 75,
  CAST_GENDER: 75,
  CLOSED_IRIS: 75,
  POV_MISSING: 75,
  NO_MIRROR: 75,
  TIME_JUMP: 70,
  EMOTION_CONFLICT: 50,
  INTERACTION: 40,
  WEAK_DIRECTION: 40,
  TRANSITION: 40,
  COVERAGE_GAP: 10,
};
function frameRisks(tape: FloorEvidence, plan: ImagePlan, hints: LintHint[]) {
  const out: FrameRisk[] = [];
  const seen = new Set<string>();
  const push = (
    index: number,
    position: string,
    code: RiskCode,
    proof = position,
    actor?: string,
    edge?: string,
  ) => {
    const key = JSON.stringify([index, position, code, actor, edge]);
    if (seen.has(key)) return;
    seen.add(key);
    const weight = weights[code];
    out.push({
      index,
      position,
      code,
      weight,
      level: weight >= 70 ? 2 : 1,
      proof,
      ...(actor ? { actor } : {}),
      ...(edge ? { edge } : {}),
    });
  };
  for (const h of hints) push(h.index, h.position, h.code);
  let lastRoom = '';
  for (const p of tape.points) {
    if (p.day || p.away || movingCue.test(p.narrative)) lastRoom = '';
    if (!p.away) lastRoom = /走廊/.test(p.narrative) ? 'hall' : /卧室/.test(p.narrative) ? 'bed' : lastRoom;
    const here = plan.images.flatMap((f, i) => (f.position === p.id ? [i] : []));
    for (const index of here) {
      const f = plan.images[index];
      const add = (code: RiskCode, proof = p.id) => push(index, p.id, code, proof);
      const visual = [f.tag, f.nl, ...f.characters.map((c) => c.tag)].join(' ').toLowerCase().replaceAll('_', ' ');
      if (
        p.away ||
        plan.world ||
        p.day ||
        p.change ||
        p.publicScene ||
        p.events.length ||
        p.facts.length ||
        plan.changes.some((c) => c.position === p.id) ||
        pendingCue.test(p.text)
      )
        add('TRANSITION');
      if (!plan.world) for (const code of inspectBeat(tape, f).codes) add(code);
      if (nonRealFrame(f) && !p.away && !plan.world) add('WORLD_AMBIGUOUS');
      if (isHighRiskMultiFrame(f)) add('INTERACTION');
      if (!p.away && !nonRealFrame(f)) {
        const room = /corridor|hallway/.test(visual) ? 'hall' : /bedroom/.test(visual) ? 'bed' : '';
        if (
          (room && lastRoom && room !== lastRoom) ||
          (p.place === 'vehicle' && /wooden windowsill|bedroom|in a room/.test(visual)) ||
          (p.weather === 'rain' && /sunny|clear sky/.test(visual)) ||
          (p.place === 'threshold' && /indoors/.test(visual) && /没进|未进|门外/.test(p.text))
        )
          add('SCENE_CONFLICT', p.placeAt);
        if (room && !nextEnabled()) lastRoom = room;
      }
      if (nextEnabled() && !p.away && !plan.world && !nonRealFrame(f)) {
        const issue = (code: RiskCode, actor?: string, edge?: string) =>
          push(index, p.id, code, p.id, actor, edge);
        if (
          /扛|承重|抬着/.test(p.narrative) &&
          /独自|独占/.test(p.narrative) &&
          f.characters.filter((c) => /carrying|supporting/.test(c.tag)).length > 1
        )
          issue('HAND_BUSY', p.subjects[0], 'exclusive');
        if (shotsEnabled()) {
          for (const actor of [f, ...f.characters]) {
            if (excessForce(beatSlice(p, f) ?? p.text, actor.tag))
              issue('FORCE_ESCALATION', 'name' in actor ? actor.name : undefined);
            if (
              !/左手|右手|交叉/.test(p.text) &&
              /phone/.test(visual) &&
              /left hand.{0,40}right ear|right hand.{0,40}left ear/.test(tokenKey(actor.tag + ' ' + actor.nl))
            )
              issue('HAND_CROSS');
          }
          if (/未进门|没进门|尚未进入/.test(p.text) && /\bindoors\b/.test(visual)) issue('SCENE_CONFLICT');
        }
        if (candidateAt(tape, f).blocked) issue('PHASE_CONFLICT');
        // A completed walk does not justify a seated pose unless the actor subsequently sits down.
        if (
          p.subjects.length === 1 &&
          /走进|走出|站起|起身|迈步/.test(p.narrative) &&
          !/坐下|坐到|坐进|坐回|落座|坐着|轮椅/.test(p.narrative)
        ) {
          const mover = f.characters.find((c) => nameKey(c.name) === nameKey(p.subjects[0]));
          if (mover && /\b(?:sitting|seated|kneeling)\b/.test(tokenKey(mover.tag)))
            issue('PHASE_CONFLICT', mover.name, 'posture');
        }
        if (p.ambiguous) issue('TARGET_UNCLEAR');
        if (p.light && time(visual) && p.light !== time(visual)) issue('SCENE_CONFLICT');
        if (/早餐/.test(p.text) && /night|moonlight/.test(visual) && !p.light) issue('SOFT_LIGHT');
        if (p.materialOf === '桌' && p.material === '木质' && /glass table/.test(visual))
          issue('MATERIAL_CONFLICT');
        if (p.room === '门外' && /indoors|bedroom/.test(visual)) issue('SCENE_CONFLICT');
        if (/已经离开|离开学校|离校/.test(p.narrative) && /classroom/.test(visual)) issue('SCENE_CONFLICT');
        for (const c of f.characters) if (p.remote?.includes(c.name)) issue('REMOTE_ACTOR', c.name);
        if (/一起入镜|同时入镜|并肩合影/.test(p.text))
          for (const name of p.subjects)
            if (!f.characters.some((c) => c.name === name)) issue('CAST_COUNT', name);
        for (const aff of p.emotions ?? []) {
          const actor = f.characters.find((c) => c.name === aff.who);
          if (!actor) continue;
          const expression = tokenKey(actor.tag);
          if (
            /恐惧|害怕|强忍|忍住|讽刺|冷笑|反瞪|冷战/.test(aff.cue) &&
            /happy|expressionless|smil|grin/.test(expression) &&
            !/forced smile|smirk|wry smile|sarcastic|bitter smile|nervous smile|teary smile/.test(expression)
          )
            issue('EMOTION_CONFLICT', aff.who);
        }
        if (/冷战/.test(p.text) && /happy|cheerful/.test(visual)) issue('EMOTION_CONFLICT');
        const cutoff = inferBeat(p, f);
        if (witnessesEnabled()) {
          const scope = beatSlice(p, f) ?? p.text;
          const shown = tokenKey([visual, ...f.characters.map((c) => c.nl)].join(' '));
          if (!/想象|未遂|正要|事后|松开|收回|未握|回想|说[：:]/.test(scope)) {
            const gaps: readonly [RegExp, RegExp, string][] = [
              [/握了握手|握在一起/, /clasp|shaking hands|handshake/, 'hands'],
              [/拍掉.{0,6}手|拍开.{0,6}手/, /wrist|swatting.*hand/, 'wrist'],
              [/伏在.{0,6}肩/, /shoulder/, 'shoulder'],
              [/挡住.{0,7}嘴/, /finger.*(?:lips|mouth)|lips.*finger/, 'lips'],
              [/拎鞋.{0,6}一脚抬起/, /one foot planted|standing on one (?:leg|foot)/, 'support'],
            ];
            for (const [event, endpoint, site] of gaps) {
              // Missing evidence asks for review. It never revokes eligibility by itself.
              if (event.test(scope) && !endpoint.test(shown)) issue('TARGET_UNCLEAR', undefined, site);
            }
          }
        }
        const hands = new Map<string, string>();
        for (const e of p.edges ?? []) {
          if (e.beat > cutoff) continue;
          const key = e.beat + '-' + e.verb + '-' + (e.to ?? '');
          if (e.phase === 'intent' || e.phase === 'failed') continue;
          if (shotsEnabled() && e.to) {
            const target = f.characters.find((c) => nameKey(c.name) === nameKey(e.to!));
            const active = tokenKey((target?.tag ?? '') + ' ' + (target?.nl ?? ''));
            const reversed = /掐/.test(e.verb)
              ? /\bpinching\b/
              : /拍开|挡开|拍掉/.test(e.verb)
                ? /swatting|slapping away/
                : /拉|扯/.test(e.verb)
                  ? /tugging|pulling/
                  : /拦|阻挡/.test(e.verb)
                    ? /blocking/
                    : /揽/.test(e.verb)
                      ? /arm around|embracing/
                      : null;
            if (
              reversed?.test(active) &&
              !/being|by another/.test(active) &&
              !(witnessesEnabled() && !reversed.test(active.replace(/target#[^,]*/g, '')))
            )
              issue('ACTION_REVERSED', e.who, key);
          }
          if (e.hand) {
            const site = e.who + e.hand;
            if (e.phase === 'release') hands.delete(site);
            else if (hands.has(site) && hands.get(site) !== e.verb) issue('HAND_BUSY', e.who, key);
            else hands.set(site, e.verb);
          }
          if (e.kind === 'support' && contactVisible(visual)) {
            // A support relation must involve this pair. A bystander's pose cannot satisfy it.
            const relevant = f.characters.filter((c) => c.name === e.who || c.name === e.to);
            const pair = tokenKey([f.tag, f.nl, ...relevant.flatMap((c) => [c.tag, c.nl])].join(' '));
            const support = /扛/.test(e.verb)
              ? /(?:over|on) (?:his |her |the )?shoulder|shoulder carry/
              : /背/.test(e.verb)
                ? /piggyback|on (?:his |her |the )?back|carrying .*back/
                : /横抱/.test(e.verb)
                  ? witnessesEnabled()
                    ? /bridal carry|princess carry|in (?:his |her |the )?arms|cradl|supporting knees.*supporting back/
                    : /bridal carry|princess carry|in (?:his |her |the )?arms|cradl/
                  : /supporting|helping|arm around|holding (?:his |her |the )?arm/;
            const observable = /full body|visible (?:back|arms|torso)|both arms/.test(pair);
            if (
              (/扛/.test(e.verb) || observable) &&
              (!support.test(pair) || (shotsEnabled() && /floating|no contact|gap between/.test(pair)))
            )
              issue('CONTACT_MISSING', e.who, key);
            const bearer = relevant.find((c) => c.name === e.who);
            const passenger = relevant.find((c) => c.name === e.to);
            if (
              bearer &&
              passenger &&
              /being carried|carried by/.test(bearer.tag) &&
              /carrying|supporting/.test(passenger.tag)
            )
              issue('ACTION_REVERSED', e.who, key);
          }
          if (e.kind === 'act' && e.site === 'head' && /揉|拍|摸/.test(e.verb) && f.characters.length > 2) {
            const target = f.characters.find((c) => c.name === e.to);
            if (
              !target ||
              !/headpat|patt(?:ed|ing)/i.test(target.tag + ' ' + target.nl) ||
              /(?:the|a) girl's head/i.test(f.nl)
            )
              issue('TARGET_UNCLEAR', e.who, key);
          }
          if (
            e.verb === '塞进' &&
            /苹果/.test(p.text) &&
            !/fork.*(?:mouth|viewer|camera|foreground)|feed/.test(visual)
          )
            issue('CONTACT_MISSING', e.who, key);
        }
        if (/手.*下巴|挑起.*下巴/.test(p.text) && !/hand.*chin|chin.*hand/.test(visual))
          issue('CONTACT_MISSING');
        if (/喂完|咽下/.test(p.text) && /feeding|fork.*toward/.test(visual)) issue('PHASE_CONFLICT');
      }
      for (const link of p.links) {
        const a = f.characters.find((c) => nameKey(c.name) === nameKey(link.who))?.tag ?? '';
        const b = f.characters.find((c) => nameKey(c.name) === nameKey(link.target))?.tag ?? '';
        if (
          /target#|being (?:held|grabbed|blocked)|receiving/i.test(a) ||
          /source#|grabbing|blocking|handing over/i.test(b)
        )
          add('ACTION_REVERSED');
        else if (!/source#|grabbing|blocking|handing over/i.test(a)) add('WEAK_DIRECTION');
      }
      if (
        (p.motion?.phase === 'pending' && /grabbing|holding another|handing|inside|clenched/.test(visual)) ||
        (/垂下|垂在|松开|摊开/.test(p.narrative) && /clench|fists?\b/.test(visual)) ||
        (/喂完|喂过|咽下|已经喂/.test(p.narrative) && /about to|feeding|spoon to/.test(visual))
      )
        add('PHASE_CONFLICT');
      if (
        (!nextEnabled() || !p.emotions?.length) &&
        /忍.{0,4}泪|讽刺|恐惧|害怕|冷战/.test(p.narrative) &&
        /smil|happy|expressionless/.test(visual)
      )
        add('EMOTION_CONFLICT');
      for (const fn of [time, space])
        if (fn(f.tag) && fn(f.nl.toLowerCase()) && fn(f.tag) !== fn(f.nl.toLowerCase())) add('NL_CONFLICT');
    }
  }
  for (const id of turningPoints(tape.points.map((p) => ({ id: p.id, text: p.text, sourceLine: p.line }))))
    if (!plan.images.some((f) => f.position === id)) push(-1, id, 'COVERAGE_GAP');
  return out;
}

export function contactVisible(shot: string) {
  return !/(?:shoulder|torso|contact point)s? (?:occluded|hidden|out of frame)|close[ -]up|face focus|hands only|feet focus|foot focus|hand focus|eyes focus/.test(
    tokenKey(shot),
  );
}
