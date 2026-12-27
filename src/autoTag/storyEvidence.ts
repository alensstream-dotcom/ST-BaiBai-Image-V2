import type { RiskCode } from './storyConsistencyLint';
import { CharIdentityIndex, nameKey } from '@/state/charIdentity';
import { safeProfile, withTemporaryHair } from './appearanceGuard';
import {
  witnessesEnabled,
  visibilityMask,
  factsEnabled,
  fabricConflict,
  shotsEnabled,
  nextEnabled,
} from './visibilityMask';
import { pending, storyBeats, type StoryBeat } from './wardrobeScene';
import type { TargetSegment } from './clean';
import type { StoryEvent } from './protocol';
import type { CharTagEntry } from '@/state/charTags';
import { entriesAtPosition, type PositionedCharOp } from './charAnchors';
import { nonRealFrame, usableLine, wardrobeScene, type ScenePoint } from './wardrobeScene';

export interface Point extends ScenePoint {
  id: string;
  usable: boolean;
  place?: 'vehicle' | 'building' | 'outdoors' | 'threshold';
  light?: 'day' | 'night';
  weather?: 'rain' | 'sun' | 'snow';
  material?: string;
  placeAt?: string;
  dayNumber: number;
  facts: readonly ActorFact[];
  props: readonly PropFact[];
  subjects: readonly string[];
  links: readonly Link[];
  edges?: ActionEdge[];
  ambiguous?: boolean;
  remote?: string[];
  camera?: string;
  room?: string;
  materialOf?: string;
  emotions?: { who: string; cue: string; beat: number }[];
  motion?: { verb: string; phase: 'pending' | 'done' | 'ended' };
}
export interface FloorEvidence {
  points: Point[];
  index: Map<string, number>;
  continuing: boolean;
  mixed: boolean;
  carry: ScenePoint['world'];
  opening: CarryData;
}
export interface EvidenceInput {
  segments: readonly TargetSegment[];
  events?: readonly StoryEvent[];
  continuing?: boolean;
  initialWorld?: 'dream' | 'memory';
  profiles?: readonly CharTagEntry[];
  actors?: readonly string[];
  introduced?: ReadonlyMap<string, number>;
  opening?: CarryData;
}
export function profilesAt(
  before: CharTagEntry[],
  ops: PositionedCharOp[],
  line: number,
  locked?: ReadonlySet<string>,
) {
  return entriesAtPosition(
    before,
    ops.filter((o) => o.sourceLine <= line),
    line,
    locked,
  );
}
export function collectEvidence(input: EvidenceInput): FloorEvidence {
  const segments = [...input.segments].sort((a, b) => a.sourceLine - b.sourceLine);
  const profiles = input.profiles ?? [];
  const names = new CharIdentityIndex(profiles);
  for (const n of input.actors ?? []) if (names.resolve(n).kind === 'unknown') names.add(n);
  const spellings = [
    ...new Set(
      [...profiles.flatMap((p) => [p.name, ...(p.aliases ?? [])]), ...(input.actors ?? [])]
        .map(nameKey)
        .filter(Boolean),
    ),
  ].sort((a, b) => b.length - a.length);
  const canonical = (value?: string) => {
    if (!value) return '';
    const match = names.resolve(value);
    return match.kind === 'bound' ? match.name : match.kind === 'ambiguous' ? '' : value;
  };
  const unique = new Map<string, StoryEvent>();
  const conflicts = new Set<string>();
  for (const e of input.events ?? []) {
    const who = canonical(e.who),
      to = canonical(e.to);
    if ((e.who && !who) || (e.to && !to) || (e.op === 'handoff' && who === to)) continue;
    const key =
      e.op === 'handoff'
        ? JSON.stringify([e.p, e.op, identifyProp(e.what ?? '') ?? e.what])
        : JSON.stringify([e.p, e.op, who, e.what]);
    const row = { ...e, ...(who ? { who } : {}), ...(to ? { to } : {}) };
    if (e.op === 'handoff' && (!who || !to)) continue;
    const prior = unique.get(key);
    if (prior && ((prior.to !== to && !!to) || prior.value !== e.value || prior.who !== row.who))
      conflicts.add(key);
    unique.set(key, row);
  }
  const scene = wardrobeScene(
    segments,
    input.continuing,
    [...unique].filter(([k]) => !conflicts.has(k)).map(([, e]) => e),
    input.initialWorld,
  );
  let room: string | undefined, materialOf: string | undefined;
  let previousSubject = '';
  const index = new Map<string, number>();
  let dayNumber = 0;
  let last: Partial<Point> = {};
  const points = scene.points.map((point, i) => {
    const id = segments[i].id;
    index.set(id, i);
    if (point.day) {
      dayNumber++;
      last = {};
    }
    const t = witnessesEnabled() ? positiveClauses(point.narrative) : point.narrative;
    const current = point.away ? {} : last;
    const place =
      factsEnabled() && /跨过门槛|走进屋|进入屋里|进入酒店|进酒店/.test(t)
        ? 'building'
        : factsEnabled() && /准备推门|正要进门|门口停步|还没进门/.test(point.text)
          ? 'threshold'
          : factsEnabled() && /小巷|巷口|街上|街面|离开(?:酒店|烤肉店)/.test(t)
            ? 'outdoors'
            : /坐进车|坐上(?:了)?车|上了车|车里|车内|车后座|in the car/i.test(t)
              ? 'vehicle'
              : /走出.{0,4}(?:大楼|房子|车)|来到街上|户外|屋外|(?<!待机)室外/.test(t)
                ? 'outdoors'
                : /门外|门口|车外/.test(t)
                  ? 'threshold'
                  : /室内|走廊|教室|卧室|屋内|公司里|进门/.test(t)
                    ? 'building'
                    : undefined;
    if (place) {
      if (current.place !== place) delete current.material;
      current.place = place;
      current.placeAt = id;
    }
    if ((factsEnabled() && /雨夜/.test(t)) || /夜晚|夜里|午夜|夜色|深夜|夜雨/.test(t))
      current.light = 'night';
    else if (/早晨|清晨|天亮|日上三竿|白天|午后/.test(t)) current.light = 'day';
    if ((factsEnabled() && /雨夜/.test(t)) || /下雨|雨中|夜雨|雨天/.test(t)) current.weather = 'rain';
    else if (/放晴|晴天/.test(t)) current.weather = 'sun';
    else if (/下雪|雪中/.test(t)) current.weather = 'snow';
    const m = t.match(/木质|大理石|玻璃|砖墙|木地板/);
    if (nextEnabled() && !point.away) {
      if (point.day || /换桌|换了桌|换到|离开|下车|走出|走进|坐上车/.test(t)) {
        room = materialOf = undefined;
        delete current.material;
      }
      const physical = t.replace(/(?:尚未|没|不曾|未|正要)进门/g, '门外');
      room = physical.match(/教室|卧室|走廊|客厅|走道|车内|车里|车后座|桌边|门外/)?.[0] ?? room;
      if (m) materialOf = t.match(/桌|椅|墙|地板|窗/)?.[0];
    }
    if (m) current.material = m[0];
    const subjects: string[] = [];
    const mentions: { at: number; name: string }[] = [];
    let rest = nameKey(t);
    for (const word of spellings) {
      if (nextEnabled() && (input.introduced?.get(word) ?? -1) > point.line) continue;
      const at =
        nextEnabled() && /^[a-z0-9 ]+$/.test(word)
          ? rest.search(new RegExp('(?<![a-z0-9])' + word + '(?![a-z0-9])'))
          : rest.indexOf(word);
      if (at < 0) continue;
      const name = canonical(word);
      if (name) {
        mentions.push({ at, name });
        if (nextEnabled())
          for (let n = rest.indexOf(word, at + word.length); n >= 0; n = rest.indexOf(word, n + word.length))
            mentions.push({ at: n, name });
      }
      rest = rest.replaceAll(word, ' '.repeat(word.length));
    }
    mentions.sort((a, b) => a.at - b.at);
    for (const m of mentions) if (!subjects.includes(m.name)) subjects.push(m.name);
    if (!subjects.length && previousSubject && /^(?:[她他]|随后|接着|依然|仍然)/.test(t))
      subjects.push(previousSubject);
    previousSubject = !point.away && subjects.length === 1 ? subjects[0] : '';
    const facts: ActorFact[] = [],
      props: PropFact[] = [],
      links: Link[] = [];
    const action = t.match(
      /递出|挡住|攥住|握紧|握住|抓住|拉住|拦住|递给|交给|扶住|抢回|塞进|递过|放下|打碎|摔碎/,
    );
    const resolvedMentions = mentions.map((r) => ({
      ...r,
      word: spellings.find((s) => nameKey(t).startsWith(s, r.at)) ?? r.name,
    }));
    // A pending/failed beat may have been removed from the state-bearing
    // narrative. Resolve its speakers locally, never into the state ledger.
    if(shotsEnabled()){
      const raw=nameKey(point.text);
      for(const word of spellings){
        if(!raw.includes(word)||resolvedMentions.some(m=>m.word.includes(word))||(input.introduced?.get(word)??-1)>point.line)continue;
        const name=canonical(word);
        if(name)resolvedMentions.push({at:raw.indexOf(word),word,name});
      }
    }
    const relations = nextEnabled() ? relationsFor(point, subjects, resolvedMentions) : undefined;
    if (relations) {
      for (const e of relations.edges)
        if (
          e.to &&
          e.who !== e.to &&
          e.kind === 'act' &&
          e.phase !== 'intent' &&
          e.phase !== 'failed' &&
          e.phase !== 'release'
        )
          links.push({ who: e.who, target: e.to, verb: e.verb });
    } else if (subjects.length >= 2 && action)
      links.push({ who: subjects[0], target: subjects[1], verb: action[0] });
    if (!point.away) {
      for (const [j, who] of subjects.entries()) {
        const part =
          nextEnabled() && mentions.length > 1
            ? mentions
                .flatMap((r, k) => (r.name === who ? [nameKey(t).slice(r.at, mentions[k + 1]?.at)] : []))
                .join('，')
            : mentions.length > 1
              ? nameKey(t).slice(mentions[j].at, mentions[j + 1]?.at)
              : t;
        const color = (witnessesEnabled() ? part.replace(/[黄红金黑白]毛们/g, '') : part).match(
          /(深蓝|金黄|黑|金|黄|红|蓝|绿|粉|白)色?(?:头发|发|毛|假发)/,
        );
        if (
          color &&
          /造型|拍摄|假发|剧组|MV|扮演|临时/i.test(point.text) &&
          !/好像|仿佛|可能|大概/.test(part)
        ) {
          facts.push({ kind: 'look', p: id, who, value: hairColors[color[1]] + ' hair' });
        }
        if (
          /摘下假发|卸(?:下|掉|除|了)?(?:了)?(?:造型|妆)|恢复(?:了)?原本发色|拍摄结束/.test(part) &&
          !/还没卸|没卸|未卸/.test(part) &&
          (!nextEnabled() || !/卸妆|停下|顿了|暂停/.test(part) || /摘下假发|恢复.*发色/.test(part))
        )
          facts.push({ kind: 'look', p: id, who, value: null });
        if (nextEnabled() && /戏中|戏里|扮演|演戏|假装/.test(part)) continue;
        for (const zone of zoneFacts(who, id, part)) facts.push({ ...zone, kind: 'zone' });
      }
      const prop = identifyProp(t);
      if (nextEnabled() && /未从包里掏出|还没掏出/.test(point.text)) {
        const hidden = identifyProp(point.text);
        if (hidden) props.push({ p: id, item: hidden, status: 'hidden' });
      }
      if (nextEnabled() && subjects.length) {
        const source = witnessesEnabled()
          ? positiveClauses(
              (point.beats ?? [])
                .filter((b) => b.phase === 'actual')
                .map((b) => b.text)
                .join(''),
            )
          : t;
        const words = resolvedMentions.filter((m) => subjects.includes(m.name));
        props.push(...objectsAt(id, source, subjects, relations?.edges ?? [], words));
      } else if (prop && subjects.length) {
        const held = /拿着|举着|掏出|持有|抢回|握着|撑着|取出/.test(t);
        const handed = /交给|递给|递过/.test(t) && subjects.length === 2 && mentions[1]?.at > mentions[0]?.at;
        const status = /打碎|摔碎|破裂/.test(t)
          ? 'broken'
          : /放下|放在|放到/.test(t)
            ? 'placed'
            : /共享|共用|合撑/.test(t)
              ? 'shared'
              : handed || held
                ? 'held'
                : undefined;
        if (status)
          props.push({
            p: id,
            item: prop,
            status,
            owner: status === 'held' ? subjects[handed ? 1 : 0] : undefined,
          });
      }
      for (const e of point.events) {
        const item = identifyProp(e.what ?? '');
        if (item && (e.op === 'handoff' || e.op === 'break'))
          props.push({ p: id, item, status: e.op === 'break' ? 'broken' : 'held', owner: e.to });
      }
    }
    if (point.away) point.events = point.events.filter((e) => e.op === 'world');
    if (nextEnabled() && props.length > 1) {
      // Keep unrelated objects when a model event disagrees with a transfer.
      point.events = point.events.filter((e) => {
        if (e.op !== 'handoff' && e.op !== 'break') return true;
        const item = identifyProp(e.what ?? '');
        const first = props.find((o) => o.item === item);
        if (!first) return true;
        const conflict =
          e.op === 'handoff' ? first.status !== 'held' || first.owner !== e.to : first.status !== 'broken';
        if (conflict) {
          const index = props.findLastIndex((o) => o !== first && o.item === item && o.owner === e.to);
          if (index >= 0) props.splice(index, 1);
        }
        return !conflict;
      });
    } else if (props.length > 1) {
      // The explicit transfer in narration outranks a contradictory event.
      const first = props[0];
      if (props.some((next) => next.item === first.item && next.owner !== first.owner)) {
        point.events = point.events.filter((e) => e.op !== 'handoff' || e.to === first.owner);
        props.splice(1);
      }
    }
    if (nextEnabled() && /接到.{0,4}电话/.test(t) && subjects.length === 1)
      props.push({
        p: id,
        item: 'phone',
        owner: subjects[0],
        status: 'held',
        instance: 'phone@' + subjects[0],
      });
    const verb = point.text.match(
      /喂完|喂过|咽下|握拳|握紧|捏紧|松开|抢回|交给|递给|塞进|拉住|拦住|放下|进门|转身|举手/,
    )?.[0];
    const motion: Point['motion'] = verb
      ? { verb, phase: pending.test(point.text) ? 'pending' : /松开|结束/.test(t) ? 'ended' : 'done' }
      : undefined;
    return {
      ...point,
      ...current,
      ...(relations
        ? {
            ...relations,
            room: point.away ? undefined : room,
            materialOf,
            camera: /透过.*车窗|车外看/.test(t) ? 'outsideVehicle' : undefined,
          }
        : {}),
      facts,
      props,
      subjects,
      links,
      motion,
      dayNumber,
      id,
      usable: usableLine(point.text),
    };
  });
  return { ...scene, points, index, opening: input.opening ?? emptyCarry() };
}

export type Zone = 'face' | 'hand' | 'hair' | 'arm' | 'leg' | 'foot' | 'body';
export type Physical = import('./wardrobeLayers').Condition | 'swelling' | 'bruise' | 'disheveled';
export interface ZoneFact {
  side?: 'left' | 'right';
  p: string;
  who: string;
  site: Zone;
  condition: Physical;
  value: string | null;
}
const sites: [Zone, RegExp][] = [
  ['hand', /手|hands?/],
  ['face', /脸|面颊|眼角|face|cheeks?/],
  ['hair', /头发|发丝|hair/],
  ['arm', /胳膊|手臂|arms?/],
  ['leg', /小腿|legs?/],
  ['foot', /脚|feet/],
  ['body', /绷带|身体|身上|躯干/],
];
const signals: [Physical, RegExp, string][] = [
  ['blood', /血迹|血色|沾血|流血|blood/, 'blood'],
  ['dust', /灰尘|泥土|尘土|dusty/, 'dust'],
  ['wet', /湿漉|淋湿|湿透|湿手|wet/, 'wet'],
  ['tearTrail', /泪痕|泪水|tear trails/, 'tear trails'],
  ['stain', /污迹|污渍|脏手|dirty/, 'dirty'],
  ['sweat', /汗湿|汗水|sweat/, 'sweat'],
  ['swelling', /红肿|swollen/, 'swollen'],
  ['bruise', /淤青|淤伤|bruise/, 'bruise'],
  ['disheveled', /凌乱|messy/, 'messy'],
];
/** Negative, reported and figurative clauses cannot authorize a new fact. */
function positiveClauses(s: string) {
  return s
    .replace(/[“「][^”」]*[”」]/g, '')
    .replace(
      /[^，,。；;]*(?:本以为|原以为|回想|回忆当时|如果|否则|不然|犹如|好似|仿佛|建议|听说过|并没有|并未)[^，,。；;]*/g,
      '',
    );
}
export function zoneFacts(who: string, p: string, text: string): ZoneFact[] {
  const out: ZoneFact[] = [];
  let previousSite: Zone | undefined;
  let previousSide: ZoneFact['side'];
  for (const raw of text.toLowerCase().split(witnessesEnabled() ? /(?<=[。；])|[，,]/ : /[，,。；]/)) {
    const part = witnessesEnabled()
      ? positiveClauses(raw)
          .replace(/洗手(?:间|池|台|液|盆|房)|手机|手袋|手提包/g, '')
          .replace(/没(?:有)?洗手|未洗手/g, '')
      : raw;
    const continued = witnessesEnabled() && /^(?:直到|直至|随即|终于|这才)(?:渗血|出血|流血|红肿)/.test(part);
    const side: ZoneFact['side'] = continued
      ? previousSide
      : /左(?:手|掌|臂)/.test(part)
        ? 'left'
        : /右(?:手|掌|臂)/.test(part)
          ? 'right'
          : undefined;
    const site: Zone | undefined = continued
      ? previousSite
      : (witnessesEnabled() && /手掌|[左右]掌/.test(part)) || (factsEnabled() && /掌心/.test(part))
        ? 'hand'
        : factsEnabled() && /(?:左|右)臂/.test(part)
          ? 'arm'
          : /手臂/.test(part)
            ? 'arm'
            : sites.find(([, re]) => re.test(part))?.[0];
    previousSite = /[。；]$/.test(part) ? undefined : site;
    previousSide = side;
    if (!site) continue;
    if (witnessesEnabled() && /洗脸|洗了脸/.test(part)) {
      for (const condition of ['blood', 'dust', 'stain', 'wet', 'sweat', 'tearTrail'] as const)
        out.push({ who, p, site: 'face', condition, value: null });
      continue;
    }
    if (witnessesEnabled() && /晒干|吹干|已干|晾干|擦干/.test(part)) {
      out.push({ who, p, site, condition: 'wet', value: null });
      continue;
    }
    if (nextEnabled() && /洗手|洗完手/.test(part) && !/擦干/.test(part)) {
      out.push({ who, p, site: 'hand', condition: 'wet', value: 'wet' });
      continue;
    }
    const clear =
      (nextEnabled() && /洗脸|洗了脸|洗干净/.test(part)) || /洗净|擦净|擦干|擦去|擦掉|消退|梳好/.test(part);
    const found = signals.filter(
      ([k, re]) =>
        (factsEnabled() &&
          ((k === 'blood' && (/渗血/.test(part) || (witnessesEnabled() && /出血/.test(part)))) ||
            (k === 'sweat' && /掌心.{0,6}汗/.test(part)))) ||
        re.test(part) ||
        (nextEnabled() &&
          ((k === 'sweat' && /手汗|手心.{0,6}汗/.test(part)) || (k === 'blood' && /染血/.test(part)))),
    );
    for (const [condition, , word] of found.length
      ? found
      : clear
        ? signals.filter((x) =>
            ['dust', 'blood', 'stain', 'wet', 'sweat', ...(witnessesEnabled() ? ['tearTrail'] : [])].includes(
              x[0],
            ),
          )
        : []) {
      out.push({
        who,
        p,
        site,
        condition,
        value: clear ? null : word,
        ...(witnessesEnabled() && side ? { side } : {}),
      });
    }
  }
  return out;
}

export type LookFact = { kind: 'look'; p: string; who: string; value: string | null };
export type ActorFact = LookFact | (ZoneFact & { kind: 'zone' });
export interface PropFact {
  p: string;
  item: string;
  owner?: string;
  status: 'held' | 'broken' | 'placed' | 'shared' | 'hidden' | 'offered';
  instance?: string;
  holders?: string[];
}
export interface Link {
  who: string;
  target: string;
  verb: string;
}
export interface CarryData {
  facts: ActorFact[];
  props: PropFact[];
}
export const emptyCarry = (): CarryData => ({ facts: [], props: [] });
const hairColors: Record<string, string> = {
  黑: 'black',
  黄: 'blonde',
  金: 'blonde',
  金黄: 'blonde',
  深蓝: 'dark blue',
  蓝: 'blue',
  绿: 'green',
  红: 'red',
  粉: 'pink',
  白: 'white',
};
const items: Record<string, RegExp> = {
  umbrella: /雨?伞|umbrella|parasol/i,
  camera: /相机|camera/i,
  book: /教材|课本|书本|book/i,
  pass: /通行证|pass card/i,
  schedule: /课表|schedule/i,
  phone: /手机|phone/i,
  coat: /外套|coat|jacket|blazer/i,
  cup: /杯子?|cup/i,
};
export const identifyProp = (s: string) => Object.keys(items).find((k) => items[k].test(s));
export function reducePoint(
  previous: CarryData,
  point: Pick<Point, 'away' | 'day' | 'props' | 'facts'>,
): CarryData {
  if (point.away) return previous; // suspend the main timeline
  if (!point.day && !point.props.length && !point.facts.length) return previous;
  const before = point.day
    ? nextEnabled()
      ? {
          ...emptyCarry(),
          facts: previous.facts.filter(
            (f) => f.kind === 'zone' && ['bruise', 'swelling'].includes(f.condition),
          ),
        }
      : emptyCarry()
    : previous;
  const facts = new Map<string, ActorFact>();
  for (const f of [...before.facts, ...point.facts]) {
    const k = JSON.stringify([
      f.who,
      f.kind,
      f.kind === 'zone' ? f.site : '',
      f.kind === 'zone' ? f.condition : '',
      witnessesEnabled() && f.kind === 'zone' ? f.side : '',
    ]);
    if (f.value === null) facts.delete(k);
    else facts.set(k, f);
  }
  const props = new Map(before.props.map((o) => [o.instance ?? o.item, o]));
  for (const p of point.props) {
    const id = p.instance ?? p.item;

    if (witnessesEnabled() && props.get(id)?.status === 'broken' && p.status === 'held') continue;
    props.set(id, p);
  }
  return { facts: [...facts.values()], props: [...props.values()] };
}
export function activeProfiles(base: CharTagEntry[], carry: CarryData) {
  return base.map((entry) => {
    const f = carry.facts.find((x) => x.kind === 'look' && x.who === entry.name);
    return withTemporaryHair(safeProfile(entry), f?.value ?? undefined);
  });
}
// A tape is immutable after collection. Share prefix reductions across projection, lint and repair.
const snapshots = new WeakMap<FloorEvidence, { modern: boolean; current: CarryData; prefix: CarryData[] }>();
export function atPoint(tape: FloorEvidence, p: string): CarryData {
  const end = tape.index.get(p);
  if (end === undefined) return emptyCarry();
  const modern = nextEnabled();
  let state = snapshots.get(tape);
  if (!state || state.modern !== modern) {
    state = { modern, current: tape.opening, prefix: [] };
    snapshots.set(tape, state);
  }
  for (let i = state.prefix.length; i <= end; i++) {
    const point = tape.points[i];
    state.current = reducePoint(state.current, point);
    state.prefix.push(point.away ? emptyCarry() : state.current);
  }
  return state.prefix[end];
}
export function realOps(tape: FloorEvidence, ops: PositionedCharOp[], wholeAway = false) {
  if (wholeAway) return [];
  return ops.filter(({ op, sourceLine }) => {
    const p = tape.points.find((p) => p.line === sourceLine);
    if (p?.away) return false;
    if (!p) return true;
    const look = atPoint(tape, p.id).facts.find((f) => f.kind === 'look' && nameKey(f.who) === nameKey(op.name));
    if (!look) return true;
    if (op.kind === 'new') return !op.fields.hair.includes(look.value ?? '');
    return op.field !== 'hair' && op.field !== 'nl';
  });
}

export function turningPoints(segments: readonly TargetSegment[]) {
  if (nextEnabled())
    return rankedTurns(segments)
      .slice(0, 6)
      .map((x) => x.id);
  return segments
    .filter(
      (p) =>
        usableLine(p.text) &&
        /突然|猛地|攥住|打碎|摔碎|拦住|挡住|抢回|扑向|拍下|戛然而止|转身离开|夺走|忍住泪|推到|一把|冲进|揭开|甩开|跌倒|踹开|抱住|递给|握紧|松开|醒来/.test(
          p.text,
        ),
    )
    .slice(0, 6)
    .map((p) => p.id);
}

/** Only veto literal, distinctive suffix-only fragments. Never forward suffix text. */
export function containsFutureQuote(tape: FloorEvidence, position: string, candidate: string) {
  const end = tape.index.get(position);
  if (end === undefined) return true;
  const before = tape.points
    .slice(0, end + 1)
    .map((p) => p.text)
    .join('\n');
  const after = tape.points
    .slice(end + 1)
    .map((p) => p.text)
    .join('\n');
  if (!after) return false;
  const distinctive = candidate.match(/[A-Z][A-Z0-9]+_[A-Z_0-9]+|[\p{Script=Han}]{6,}/gu) ?? [];
  return distinctive.some((t) => !before.includes(t) && after.includes(t));
}

export interface ActionEdge {
  beat: number;
  who: string;
  to?: string;
  verb: string;
  kind: 'act' | 'gaze' | 'support' | 'impact' | 'cause' | 'touch';
  phase: 'intent' | 'approach' | 'touch' | 'load' | 'release' | 'done' | 'failed';
  site?: string;
  hand?: string;
  item?: string;
}
const verbs =
  /揉了揉|摸了摸|拍了拍|摸头|拉住|抓住|拦住|挡住|扶住|搀扶|握紧|握住|握拳|握手|攥住|捏紧|用力|松开|递给|交给|接过|递出|递过|抢回|放下|塞进|喂完|咽下|举手|掏出|翻出|点燃|塞回|抢过|撞在|撞上|带得|看向|望着|看着|盯着|互相看|看(?=[\u3400-\u9fff])|扛起|扛在|横抱|背起|背着|放回|击中|砸中|打碎|摔碎|拿着|握着|疼痛|吃痛|挥手|拍肩|推高|推动|摇摆|转身离开|起身/g;
const shotVerbs = new RegExp(
  '伸(?:出|了|过)?(?:了)?(?:左|右)?手|晃手|挥了挥手|拉扯|扯住|拉了拉|拉(?=.{0,7}(?:袖|手臂))|扯(?=.{0,7}袖)|掐住|掐了掐|掐|揽住|揽着|揽|拍开|拍掉|挡开|阻挡|拦下|收回|缩回|抽回|关上|关门|撞门|跑近|跑向|道歉|举拳|举起拳头|握了握手|握了一下|握了握|' +
    verbs.source,
  'g',
);
const interactionVerbs = new RegExp(
  '环住|伏在|搭在|点了点|轻触|按住|撞到|指着|指向|竖起拇指|拎鞋|托起|' + shotVerbs.source,
  'g',
);
function relationsFor(
  point: ScenePoint,
  subjects: string[],
  mentions: { at: number; word: string; name: string }[],
) {
  const edges: ActionEdge[] = [],
    remote: string[] = [],
    emotions: { who: string; cue: string; beat: number }[] = [];
  let actor = subjects.length === 1 ? subjects[0] : '',
    ambiguous = false;
  for (const [beat, b] of (point.beats ?? []).entries()) {
    if (b.phase === 'reported') continue;
    const s = nameKey(b.text);
    if (witnessesEnabled() && /本以为|原以为|不然|回想当时|假想/.test(s)) continue;
    const local = [
      ...new Map(mentions.filter((m) => s.includes(m.word)).map((m) => [m.name, m])).values(),
    ].sort((a, b) => s.indexOf(a.word) - s.indexOf(b.word));
    const refs = local.map((m) => m.name);
    if (!refs.length && !actor && /^[她他]/.test(s) && /拉住|抓住|扶住|递给/.test(s)) ambiguous = true;
    if (/电话那头|电话里|提起|提到|没来|未到场|听说|不在场/.test(s)) remote.push(...refs.slice(-1));
    if (refs.length) actor = refs[0];
    if (!refs.length && /^[她他]/.test(s) && subjects.length > 1) {
      ambiguous = true;
      actor = '';
    }
    const cue = s.match(
      /强忍.{0,4}泪|忍住.{0,4}泪|讽刺|冷笑|恐惧|害怕|冷战|反瞪|发怔|微笑|笑了|愤怒|疼痛|吃痛/,
    )?.[0];
    if (shotsEnabled() && !cue && actor && /惊恐|压泪|压住泪/.test(s))
      emotions.push({ who: actor, cue: '恐惧', beat });
    if (cue && actor) emotions.push({ who: actor, cue, beat });
    for (const v of s.matchAll(witnessesEnabled() ? interactionVerbs : shotsEnabled() ? shotVerbs : verbs)) {
      const verb = v[0],
        prefix = s.slice(0, v.index);
      const passive = /被[^，]*$/.test(prefix) || (/从/.test(prefix) && verb === '接过');
      const prior = refs.filter((_, k) => s.indexOf(local[k].word) < v.index);
      const disposal = /把|将/.test(prefix) && prior.length >= 2;
      const directed = shotsEnabled() && prior.length === 2 && /朝|向|跟|与|和|对着|冲着/.test(prefix);
      let who = passive ? refs[1] : disposal || directed ? prior[0] : (prior.at(-1) ?? actor);
      let to = passive ? refs[0] : refs.find((r) => r !== who);
      if (/互相看/.test(verb)) {
        who = refs[0];
        to = refs[1];
      }
      if (!who) continue;
      if (!to && subjects.length === 2 && /他的|她的|对方|带得|揉了揉|扶住|他|她/.test(s))
        to = subjects.find((r) => r !== who);
      if (/自己/.test(s)) to = who;
      if (/握手|用力/.test(verb) && /用力/.test(s) && refs.length > 1) to = refs[1];
      const site = /脑袋|头顶|摸头/.test(s)
        ? 'head'
        : /头发/.test(s)
          ? 'hair'
          : /手臂|胳膊|衣袖/.test(s)
            ? 'arm'
            : /桌角/.test(s)
              ? 'desk'
              : /肩/.test(s)
                ? 'shoulder'
                : undefined;
      const hand = s.match(/左手|右手/)?.[0];
      const support = /扛起|扛在|背起|背着|横抱|搀扶/.test(verb);
      const phase =
        b.phase === 'negated'
          ? 'failed'
          : b.phase === 'pending'
            ? 'intent'
            : support
              ? 'load'
              : /松开|放下|放回|咽下|喂完/.test(verb)
                ? 'release'
                : /翻出|递出/.test(verb)
                  ? 'approach'
                  : /拉住|揉|拍|抓住|扶住|握住|塞进/.test(verb)
                    ? 'touch'
                    : 'done';
      const kind = support
        ? 'support'
        : /望着|盯着|看/.test(verb)
          ? 'gaze'
          : verb === '带得'
            ? 'cause'
            : /撞/.test(verb)
              ? 'impact'
              : 'act';
      if (kind === 'impact' && /带得她|带得他/.test(s) && to) [who, to] = [to, undefined];
      const edge: ActionEdge = { beat, who, to, kind, phase, verb, site, hand, item: identifyProp(s) };
      if (shotsEnabled()) {
        if (witnessesEnabled() && phase !== 'failed' && phase !== 'intent') {
          const contact = /嘴|唇/.test(s)
            ? 'lips'
            : /脸|颊/.test(s)
              ? 'cheek'
              : /耳边|耳畔/.test(s)
                ? 'ear'
                : /脖|颈/.test(s)
                  ? 'neck'
                  : /肩/.test(s)
                    ? 'shoulder'
                    : /下巴|下颏/.test(s)
                      ? 'chin'
                      : undefined;
          if (contact && /环住|伏在|搭在|点了点|轻触|按住|挡住|托起/.test(verb)) {
            edge.site = contact;
            edge.phase = 'touch';
          }
          if (verb === '撞到' && /桌角/.test(s)) edge.site = 'desk';
        }
        if (/袖/.test(s) && /拉|扯/.test(verb)) edge.site = 'outer.sleeve';
        else if (/掐|揽/.test(verb)) edge.site = /腰/.test(s) ? 'waist' : /脖|颈/.test(s) ? 'neck' : site;
        else if (/拍开|拍掉|伸.*手|握.*手|挡开/.test(verb)) edge.site = 'hand';
        else if (/门/.test(s) && /关|撞/.test(verb)) edge.site = 'door';
        if (/举拳|举起拳头/.test(verb) && /未落|没(?:有)?砸|没有打/.test(s)) edge.phase = 'approach';
        else if (/未遂|没能|未能|落空|没握|没有握|未握|没碰|没抓/.test(s) && !/伸/.test(verb))
          edge.phase = 'failed';
        else if (phase !== 'failed' && phase !== 'intent') {
          if (/伸.*手|举拳|举起拳头/.test(verb)) edge.phase = 'approach';
          if (/收回|缩回|抽回|拍开|拍掉|挡开/.test(verb)) edge.phase = 'release';
          if (/握了?握?手|握了一下|握了握|掐|揽|扯|^拉|阻挡|拦住|拦下/.test(verb)) edge.phase = 'touch';
        }
        if (/收回|缩回|抽回/.test(verb)) edge.to = undefined;
      }
      edges.push(edge);
      if (/用力/.test(s) && verb === '握手') edges.push({ ...edge, kind: 'touch', verb: '施力' });
      if (verb === '带得' && to) actor = to;
      if (verb === '互相看' && to) edges.push({ ...edge, who: to, to: who });
    }
  }
  return { edges, ambiguous, remote, emotions };
}

function objectsAt(
  p: string,
  t: string,
  names: string[],
  edges: ActionEdge[],
  words: { word: string; name: string }[] = [],
) {
  const out: PropFact[] = [];
  const extra: Record<string, RegExp> = {
    ...(witnessesEnabled() ? { bag: /(?:手袋|提包|挎包|手包|包(?!括|含|围|里|扎))/ } : {}),
    mask: /面具/,
    knife: /道具刀|武士刀|刀具/,
    photo: /照片|相片/,
    fork: /叉子|果叉/,
  };
  for (const [item, re] of Object.entries({ ...items, ...extra })) {
    if (!re.test(t)) continue;
    const part = witnessesEnabled()
      ? (t
          .split(/[，,。；;]/)
          .filter((s) => re.test(s))
          .at(-1) ?? t)
      : (t
          .split('，')
          .filter((s) => re.test(s))
          .at(-1) ?? t);
    const link = edges.find(
      (e) =>
        e.item === item &&
        /接过|交给|递给|递过/.test(e.verb) &&
        e.to &&
        e.phase !== 'intent' &&
        e.phase !== 'failed',
    );
    const scope = witnessesEnabled()
      ? (t
          .slice(0, t.lastIndexOf(part) + part.length)
          .split(/[。；;]/)
          .at(-1) ?? part)
      : t;
    const mentions = (s: string) =>
      names.filter((n) => words.some((w) => w.name === n && nameKey(s).includes(w.word)));
    const local = mentions(part);
    const prior = scope
      .slice(0, -part.length)
      .split(/[，,]/)
      .reverse()
      .map(mentions)
      .find((a) => a.length);
    const who = witnessesEnabled()
      ? local.length === 1
        ? local[0]
        : !local.length && prior?.length === 1
          ? prior[0]
          : undefined
      : (names.find((n) => part.includes(nameKey(n))) ?? names[0]);
    const context = witnessesEnabled() ? part : t;
    if (witnessesEnabled() && item === 'cup' && who && /另拿|新杯|又拿.{0,4}一只/.test(part)) {
      out.push({ p, item, status: 'held', owner: who, instance: 'cup@' + p });
      continue;
    }
    if (
      witnessesEnabled() &&
      who &&
      ((item === 'bag' && /挂臂|挂在.{0,4}臂|搂|递出|抱|接过/.test(part)) ||
        (item === 'cup' && /持杯|捧杯/.test(part)))
    ) {
      out.push({ p, item, status: 'held', owner: link?.to ?? who });
      continue;
    }
    if (shotsEnabled() && item === 'cup' && /另.{0,3}杯/.test(t) && /手中|手里/.test(t) && /桌上/.test(t)) {
      out.push(
        { p, item, status: 'held', owner: who, instance: item + '@' + who },
        { p, item, status: 'placed', instance: item + '@desk' },
      );
      continue;
    }
    const owners = witnessesEnabled() && local.length > 1 ? local : names;
    if (/各拿|各自|一人一|每人/.test(context) || (shotsEnabled() && /两把伞|两台相机/.test(context))) {
      for (const owner of owners) out.push({ p, item, status: 'held', owner, instance: item + '@' + owner });
      continue;
    }
    if ((factsEnabled() && /同撑/.test(context)) || /合撑|共用|共撑|共享/.test(context)) {
      out.push({ p, item, status: 'shared', holders: [...owners] });
      continue;
    }
    const status =
      shotsEnabled() && /还没|尚未|尚不曾|未曾|没(?:有)?(?:拿|取|掏)出/.test(part)
        ? 'hidden'
        : (factsEnabled() && /折断/.test(part)) || /打碎|摔碎|破裂/.test(part)
          ? 'broken'
          : /放下|放在|放到|放回|放.{0,12}面前/.test(part)
            ? 'placed'
            : /递出|展示|翻出/.test(part)
              ? 'offered'
              : /藏在|藏进|装在/.test(part)
                ? 'hidden'
                : link ||
                    (witnessesEnabled() && /拿出|手持/.test(part)) ||
                    /拿着|举着|掏出|持有|抢回|握着|撑着|取出|接过|捞起|递给|交给/.test(part)
                  ? 'held'
                  : undefined;
    if (witnessesEnabled() && status === 'held' && !link?.to && !who) continue;
    if (status) out.push({ p, item, status, ...(status === 'held' ? { owner: link?.to ?? who } : {}) });
  }
  return out;
}

export function rankedTurns(segments: readonly TargetSegment[]) {
  const seen = new Set<string>();
  return segments
    .flatMap((s) => {
      if (!usableLine(s.text)) return [];
      const txt = s.text.replace(/[“「][^”」]*[”」]/g, '');
      if (/记得|以后再|命令|要求|吩咐|希望|如果|假如/.test(txt)) return [];
      const cue = txt.match(
        /突然|猛地|攥住|打碎|摔碎|拦住|挡住|抢回|扑向|拍下|戛然而止|转身离开|夺走|忍住泪|推到|一把|冲进|揭开|甩开|跌倒|踹开|抱住|递给|握紧|松开|醒来|救下|救出|扛起|救人|跳起|撞在|拉住|悬停/,
      )?.[0];
      if (!cue) return [];
      const score =
        4 * Number(/救|碎|踹开|夺走/.test(txt)) +
        3 * Number(/突然|戛然而止|醒来|猛地/.test(txt)) +
        3 * Number(/拉住|抱住|撞|拦住|扛|递给/.test(txt)) +
        2 * Number(/泪|愤怒/.test(txt)) +
        Number(/出门|走进|冲进/.test(txt)) -
        3 * Number(seen.has(cue));
      seen.add(cue);
      return [{ id: s.id, line: s.sourceLine, score }];
    })
    .sort((a, b) => b.score - a.score || a.line - b.line);
}
export function throughBeat(point: ScenePoint, beat?: number) {
  const end = beat === undefined ? undefined : point.beats?.[beat]?.end;
  return end === undefined ? point.text : point.text.slice(0, end);
}

// Small, auditable vocabulary for cross-language phase checks. Never forward the suffix.
const actions: readonly [RegExp, RegExp][] = [
  [
    /举手|举起.{0,4}手|抬起.{0,4}手/,
    /\b(?:rais(?:es?|ed|ing) (?:her |his |a |one )?hands?|hands? raised)\b/i,
  ],
  [/揉了揉|摸了摸|拍了拍|摸头/, /\b(?:headpat\w*|pat(?:s|ting|ted)? .*head)\b/i],
  [/握拳|攥紧|捏紧/, /\b(?:clench\w*|fists?)\b/i],
  [/接过|收到/, /\b(?:receiv\w*|accepted)\b/i],
  [/摔碎|打碎|碎裂/, /\b(?:shatter\w*|broken glass)\b/i],
  [/扛在|扛起/, /\b(?:over (?:the |his |her )?shoulder|shoulder carry)\b/i],
  [/拉住|抓住|攥住/, /\b(?:grab\w*|pull\w* arm)\b/i],
  [
    /翻出|掏出|举起.{0,5}(?:手机|照片)/,
    /\b(?:showing|taking out|holding up) (?:a |the )?(?:photo|phone|picture)/i,
  ],
  [/抢过|夺走/, /\b(?:snatch|seiz)\w*/i],
  [/点燃/, /\b(?:light(?:ing|s)? (?:the |a )?candle|lit candle)\b/i],
  [/塞回|交还|归还/, /\b(?:returning|giving back|handing back)\b/i],
  [/塞进|喂/, /\bfeed\w*\b/i],
];
const shotActions: typeof actions = [
  ...actions.filter(([cn]) => !cn.test('握拳')),
  [/攥紧|握拳|攥拳|举拳|举起.{0,3}拳|捏紧|拳头/, /\b(?:clench\w*|fists?)\b/i],
  [
    /握了?握?手|握了一下|握了握|握在一起|握住.{0,6}手/,
    /\b(?:handshake|shak(?:e|ing) hands|hands clasped together)\b/i,
  ],
  [
    /伸.{0,3}手/,
    /\b(?:reach(?:ing|es) out|outstretched hand|extend(?:ing|ed) (?:her |his )?(?:right |left )?hand)\b/i,
  ],
  [/跑近|跑向|跑过来|跑到/, /\brunn?ing (?:to|toward|up|closer)/i],
  [/挥手|晃手|挥了挥手/, /\bwaving\b/i],
  [/道歉|对不起/, /\bapologi[zs]\w*/i],
  [/拍开|拍掉|挡开/, /\bswatting|slapping away/i],
  [/拉.{0,6}袖|扯.{0,6}袖/, /\b(?:pulling|tugging).*sleeve/i],
  [/掐/, /\bpinch(?:es|ing)?\b/i],
  [/收回|缩回|抽回/, /\bwithdraw(?:ing|s)?\b/i],
  [/撞上|撞在|撞门/, /\b(?:bump|crash|slam)\w* into/i],
];
// Each cue is a distinct witness. Repeated mentions satisfy it only once.
const evidenceRules: typeof actions = [
  [
    /笔.{0,8}(?:滑落|掉|落地)|掉在地上/,
    /\b(?:pen|pencil)\b.{0,25}\b(?:fall\w*|drop\w*|slip\w*|floor|ground)\b|\b(?:falling|dropped) pen\b/i,
  ],
  [/弯腰|俯身/, /\bbend\w* (?:down|over|forward)|stoop\w*|lean\w* down/i],
  [
    /颊.{0,4}擦|擦.{0,4}颊|脸.{0,3}蹭/,
    /cheeks?.{0,14}(?:brush|touch|graze|contact)|(?:brush|touch|graze)\w*.{0,15}cheek|cheek to cheek/i,
  ],
  [/托.{0,5}(?:下巴|颏)/, /chin (?:lift|hold)|holding .*chin/i],
  [/闭上眼|闭眼/, /closed eyes|eyes closed/i],
  [/睁开|睁眼/, /open eyes|opens? .*eyes/i],
  [/撞飞.{0,4}瓶/, /bottle.{0,8}(?:hit|knocked)|collision/i],
  [/擦过|拍掉|伏在|环住|点了点/, /swatting|resting against|arms around neck|fingertip touching/i],
  [/挂断/, /hangs? up|ended call/i],
  [/忍住.{0,6}泪/, /holding back tears|teary eyes/i],
];
const actionRules = () => (shotsEnabled() ? shotActions : actions);
const fistAtom =
  /^(?:clenched fists?|fists? clenched|clenching (?:her |his )?fists?|raised fists?|punching)$/i;
export function excessForce(text: string, tag: string) {
  return (
    shotsEnabled() &&
    !/拳|攥紧|捏紧|挥击|打人/.test(text) &&
    tag.split(',').some((t) => fistAtom.test(t.trim().replaceAll('_', ' ')))
  );
}
export function trimForce(text: string, frame: Candidate) {
  if (!shotsEnabled()) return;
  if (![frame, ...frame.characters].some((c) => excessForce(text, c.tag))) return;
  // A matching sentence and tag must be reviewed as a single action edit.
  if ([frame, ...frame.characters].some((c) => /\b(?:clench\w*|fists?|punching)\b/i.test(c.nl))) return;
  for (const c of [frame, ...frame.characters]) {
    if (excessForce(text, c.tag))
      c.tag = c.tag
        .split(',')
        .filter((t) => !fistAtom.test(t.trim().replaceAll('_', ' ')))
        .join(',')
        .trim();
  }
}
type Candidate = import('./protocol').ImageInsertion;
export function inferBeat(point: ScenePoint, frame: Candidate) {
  const text = [frame.tag, frame.nl, ...frame.characters.map((c) => c.tag + ' ' + c.nl)].join(' ');
  if (witnessesEnabled() && point.beats?.length) {
    const beats = point.beats;
    const needed = [...shotActions, ...evidenceRules].flatMap(([cn, en]) => {
      if (!en.test(text.replaceAll('_', ' '))) return [];
      // Distinguish two speakers performing the same verb. A planner hint can
      // select a repeated, attested action but never expand an unmatched window.
      const owners = frame.characters.filter(
        (c) => en.test((c.tag + ' ' + c.nl).replaceAll('_', ' ')) && !/target#/.test(c.tag),
      );
      const hits = beats.flatMap((b, i) => (b.phase !== 'reported' && cn.test(b.text) ? [i] : []));
      const specific =
        owners.length === 1 && owners[0].name
          ? hits.filter((i) => beats[i].text.includes(owners[0].name))
          : [];
      const choices = specific.length ? specific : hits;
      const hint = (frame.beat ?? 0) - 1;
      return choices.length
        ? [choices.includes(hint) && beats[hint]?.phase === 'actual' ? hint : choices[0]]
        : [];
    });
    if (needed.length) {
      const end = Math.max(...needed);
      return /拉住/.test(beats[end].text) && /带得.*撞到桌角/.test(beats[end + 1]?.text ?? '')
        ? end + 1
        : end;
    }
  }
  const matches = (point.beats ?? []).flatMap((b, i) =>
    actionRules().some(([cn, en]) => cn.test(b.text) && en.test(text)) ? [i] : [],
  );
  if (
    shotsEnabled() &&
    !matches.length &&
    point.beats &&
    point.beats.length > 1 &&
    'ambiguous' in point &&
    point.ambiguous
  )
    return 0;
  return matches[0] ?? Math.max(0, (point.beats?.length ?? 1) - 1);
}
// Resolve a cut within a paragraph from its prefix, never from later clothing or look changes.
export function beatSlice(point: ScenePoint, frame: Candidate) {
  if (!nextEnabled() || !point.beats?.length || point.away) return;
  const beat = inferBeat(point, frame);
  if (beat === point.beats.length - 1) return;
  return throughBeat(point, beat);
}
export function carryAtFrame(tape: FloorEvidence, frame: Candidate) {
  const n = tape.index.get(frame.position);
  if (n === undefined) return emptyCarry();
  const point = tape.points[n];
  const text = beatSlice(point, frame);
  if (!text) return atPoint(tape, frame.position);
  const previous = n ? atPoint(tape, tape.points[n - 1].id) : tape.opening;
  const prefix = collectEvidence({
    segments: [{ id: point.id, text, sourceLine: point.line }],
    actors: [...point.subjects],
    events: point.events.filter((e) => e.q && text.includes(e.q)),
  });
  return reducePoint(previous, prefix.points[0]);
}
// Mutually exclusive phases only. A carried object, pose detail or expression can persist.
const opposites: readonly [typeof actions[number], typeof actions[number]][] = [
  [[/伸出.{0,3}手|伸手/, /\b(?:reach(?:ing|es) out|outstretched hand|extend(?:ing|ed) (?:her |his )?(?:right |left )?hand)\b/i],
   [/收回.{0,3}手|缩回.{0,3}手|抽回.{0,3}手/, /\b(?:withdraw\w*|pulling (?:her |his )?hand back)\b/i]],
  [[/举手|(?:举起|抬起).{0,3}手(?!机)|挥手|挥了挥手/, /\b(?:rais(?:es?|ed|ing) (?:her |his |a |one )?hands?|hands? raised|waving)\b/i],
   [/(?:放下|垂下).{0,3}手(?!机)/, /\b(?:lower\w* (?:her |his )?hands?|hands? lowered)\b/i]],
  [[/坐下|落座|坐在/, /\b(?:seated|sitting)\b/i], [/起身|站起|站在/, /\b(?:standing|rising to (?:her|his) feet)\b/i]],
  [[/跑向|跑近|跑来|跑过来|奔跑/, /\brunning\b/i], [/停下|停住|站定|停步/, /\b(?:stopping|standing still|standing motionless|stopped)\b/i]],
  [[/闭上.{0,2}眼|闭眼/, /\b(?:closed eyes|eyes closed)\b/i], [/睁开.{0,2}眼|睁眼/, /\b(?:open eyes|eyes open)\b/i]],
  [[/握手|握了握手|握住.{0,4}手/, /\b(?:handshake|shaking hands|hands clasped together)\b/i],
   [/松开.{0,4}手|抽回.{0,3}手/, /\b(?:releasing|letting go of|withdrawing) (?:her |his |the )?hands?\b/i]],
];
const actualAction = (b: StoryBeat) => b.phase === 'actual' &&
  !/[“”「」『』"‘’《》？?]|不|未|没|别|勿|仿佛|似乎|好像|也许|可能|或许|以为|听说|提到|想象|回想|建议|要求|希望|打趣|命令|计划|想要|试图|本来|假设|要不要|(?:他|她)们中|其中一|有人|不知谁/.test(b.text);

/** Soft evidence only. Never feed this into blocked, inspectBeat or a dispatch decision. */
export function adjacentActions(points: readonly ScenePoint[], n: number, image: Candidate, beat: number) {
  const current = points[n], focus = current.beats?.[beat];
  const conflicts: { owner: Candidate['characters'][number]; here: RegExp; there: RegExp }[] = [];
  if (!witnessesEnabled() || current.away || nonRealFrame(image) || !focus || !actualAction(focus) ||
      ('ambiguous' in current && current.ambiguous) || /依然|仍|继续|一直|保持|接着|一边|同时|另一只|另只|左右手/.test(current.text)) return conflicts;
  const adjacent = [points[n - 1], points[n + 1]].filter(p => p && p.scope === current.scope &&
    !p.away && !(p === points[n - 1] ? current.day : p.day) && !('ambiguous' in p && p.ambiguous));
  const named = (s: string) => image.characters.filter(c => c.name && s.includes(c.name));
  const owners = named(focus.text);
  if (owners.length !== 1) return conflicts;
  const owner = owners[0];
  const visual = image.characters.length === 1 ? wordsOf(image) + ' ' + wordsOf(owner) : wordsOf(owner);
  for (const pair of opposites) {
    const i = pair.findIndex(([cn]) => cn.test(focus.text));
    if (i < 0) continue;
    const [, here] = pair[i], [cn, there] = pair[1 - i];
    if (current.beats?.some(b => actualAction(b) && cn.test(b.text))) continue;
    if (!here.test(visual) || !there.test(visual)) continue;
    if (adjacent.some(p => p.beats?.some(b => actualAction(b) && b.text.includes(owner.name) &&
        named(b.text).length === 1 && cn.test(b.text) &&
        !(/左手/.test(b.text + focus.text) && /右手/.test(b.text + focus.text)))))
      conflicts.push({ owner, here, there });
  }
  return conflicts;
}

export function candidateAt(tape: FloorEvidence, image: Candidate) {
  const n = tape.index.get(image.position),
    point = n === undefined ? undefined : tape.points[n];
  if (!nextEnabled() || !point || n === undefined) return { image, blocked: false, beat: undefined };
  const beat = inferBeat(point, image);
  const end = throughBeat(point, beat);
  const local =
    tape.points
      .slice(Math.max(0, n - 3), n)
      .filter((x) => x.scope === point.scope && x.dayNumber === point.dayNumber)
      .map((x) => x.narrative)
      .join(' ') + end;
  const suffix =
    point.text.slice(end.length) +
    tape.points
      .slice(n + 1)
      .map((p) => p.text)
      .join(' ');
  const unsupported = actionRules().filter(([cn]) => !cn.test(local));
  const visual = [image.tag, image.nl, ...image.characters.flatMap((c) => [c.tag, c.nl])]
    .join(' ')
    .replaceAll('_', ' ');
  const earlyGrip =
    shotsEnabled() &&
    /handshake|shaking hands|hands clasped together/i.test(visual) &&
    /伸.{0,3}手|收回|抽回|未握|未能|正要|差点|拍开|拒绝/.test(end) &&
    !point.edges?.some((e) => e.beat <= beat && e.phase === 'touch' && /握/.test(e.verb));
  const missingContact =
    shotsEnabled() &&
    /(?:camera|badge|id card|arms?) (?:completely |fully )?(?:occluded|hidden)/i.test(visual) &&
    /(?:showing |displaying |grabbing |pulling ).*(?:camera|badge|id card|arm)/i.test(visual);
  const hiddenName =
    witnessesEnabled() && !/烟盒/.test(local) && /烟盒/.test(suffix) && /一物|东西|物体/.test(end);
  const anonymous = (s: string) =>
    hiddenName ? s.replace(/cigarette (?:case|pack|box)/gi, 'small object') : s;
  const unsafe = (s: string) => unsupported.some(([, en]) => en.test(s.replaceAll('_', ' ')));
  const cleanTag = (tag: string) =>
    tag
      .split(',')
      .filter((t) => !unsafe(t))
      .join(',');
  const unsupportedForce =
    shotsEnabled() &&
    !/拳|攥紧|捏紧|挥击|打人/.test(end) &&
    [image, ...image.characters].some((c) => /\b(?:clenched fists?|punching)\b/i.test(c.nl));
  const prematureBlow =
    shotsEnabled() &&
    /拳|砸|击/.test(end) &&
    /未落|没有砸|没有打|还没打|停在半空|悬停/.test(end) &&
    /\b(?:punching|hit(?:ting)? (?:him|her)|impact|punch lands)\b/i.test(visual);
  const blocked =
    (factsEnabled() && inspectBeat(tape, image).hard) ||
    prematureBlow ||
    unsupportedForce ||
    earlyGrip ||
    missingContact ||
    [image.tag, image.nl, ...image.characters.flatMap((c) => [c.tag, c.nl])].some((s) =>
      unsupported.some(([cn, en]) => cn.test(suffix) && en.test(s.replaceAll('_', ' '))),
    );
  const conflicts = adjacentActions(tape.points, n, image, beat);
  const scrub = (c: { tag: string; nl: string }) => {
    let tag = anonymous(cleanTag(c.tag));
    let nl = unsafe(c.nl) ? '' : anonymous(c.nl);
    for (const { owner, here, there } of conflicts) {
      if (image.characters.length > 1 && c !== owner) continue;
      // Never discard the current action together with a compound atom.
      tag = tag.split(',').filter(atom => {
        const words = atom.replaceAll('_', ' ');
        return !there.test(words) || here.test(words);
      }).join(',').trim();
      if (there.test(nl.replaceAll('_', ' '))) nl = '';
    }
    return { tag, nl };
  };
  return {
    image: { ...image, ...scrub(image), characters: image.characters.map((c) => ({ ...c, ...scrub(c) })) },
    blocked,
    beat,
  };
}
export function boundedFacts(lines: string[], budget: number) {
  const encoder = new TextEncoder();
  let result = '';
  for (const line of lines) {
    const next = result + line + '\n';
    if (encoder.encode(next).length <= budget) result = next;
  }
  return result;
}
export function planningEvidence(segments: readonly TargetSegment[]) {
  if (!nextEnabled()) return '';
  const lines: string[] = [];
  const core = /拉住|抓住|拦住|挡住|抱住|扛起|扛在|撞[到在上]|摔碎|打碎|抢回|夺走|踹开|救[出下]|递给|接过|拍掉|握住|握手|握了握手|松开|伸出.{0,3}手|收回.{0,3}手/;
  for (const s of segments) {
    if (!usableLine(s.text)) continue;
    const candidates = storyBeats(s.text).filter(b => actualAction(b) && b.text.length <= 48 &&
      !/^[她他它]|^对方|^那人|或者|还是谁|说[：:]|[<>{}]/.test(b.text.trim()));
    const focus = candidates.find(b => core.test(b.text)) ?? candidates.find(b =>
      shotActions.some(([cn]) => cn.test(b.text)) || evidenceRules.some(([cn]) => cn.test(b.text)) ||
      /起身|坐下|站起|停下|转身|冲进|扑向|跌倒|醒来|举起|拿起|放下|推开|抱起|弯腰|拍下|走进|递出|点头|摇头/.test(b.text));
    if (focus) lines.push(s.id + ' ' + focus.text.trim());
  }
  return boundedFacts(lines, 640);
}

const punch =
  /\b(?:clenched fists?|fists? clenched|clenching (?:her |his |their )?fists?|raised fists?|punching)\b/i;
const grip =
  /\b(?:handshake|shak(?:e[sd]?|ing) (?:his |her |their )?hands?|hand shaking (?:hers|his)|hands clasped together)\b/i;
const wordsOf = (x: { tag: string; nl: string }) => (x.tag + ', ' + x.nl).toLowerCase().replaceAll('_', ' ');
const removeAtom = (tag: string, re: RegExp) =>
  tag
    .split(',')
    .filter((x) => !re.test(x.trim().replaceAll('_', ' ')))
    .join(',')
    .trim();

// Shared read-only check for draft, proposed patch and dispatch. Only the private
// preview clone can opt into narrow edits. Soft suspicions never deny a permit.
export function inspectBeat(tape: FloorEvidence, f: Candidate, repair = false) {
  const codes = new Set<RiskCode>();
  let hard = false;
  const report = (code: RiskCode, stop = false) => {
    codes.add(code);
    hard ||= stop;
  };
  const p = tape.points[tape.index.get(f.position) ?? -1];
  if (!factsEnabled() || !p || p.away || nonRealFrame(f)) return { codes: [...codes], hard };
  const beat = inferBeat(p, f);
  const text = throughBeat(p, beat);
  const rows = [f, ...f.characters];
  const all = rows.map(wordsOf).join(' ');
  const edges = p.edges?.filter((e) => e.beat <= beat) ?? [];
  const action = edges.filter(
    (e) =>
      e.to &&
      e.to !== e.who &&
      /^(?:拉住?|抓住|扯住)$/.test(e.verb) &&
      e.site === 'arm' &&
      e.phase === 'touch',
  );
  const bind = (n?: string) => f.characters.filter((c) => c.name === n);
  for (const e of action) {
    const [a] = bind(e.who),
      [b] = bind(e.to);
    const active = /\bsource#(?:holding|grabbing|pulling) (?:another's |her |his )?(?:wrist|arm)\b/i;
    const passive = /\btarget#(?:holding|grabbing|pulling) (?:another's |her |his )?(?:wrist|arm)\b/i;
    if (!a || !b || !active.test(b.tag)) continue;
    report('ACTION_REVERSED', true);
    if (
      repair &&
      action.length === 1 &&
      bind(e.who).length === 1 &&
      bind(e.to).length === 1 &&
      passive.test(a.tag) &&
      !p.ambiguous &&
      !/grab|wrist|pull|holding.*arm/i.test([a.nl, b.nl, f.nl].join(' '))
    ) {
      a.tag = a.tag.replace(passive, (m) => m.replace('target#', 'source#').replace(/wrist/i, 'arm'));
      b.tag = b.tag.replace(active, (m) => m.replace('source#', 'target#').replace(/wrist/i, 'arm'));
    }
  }
  if (
    /伸.{0,3}手|收回|抽回|拒绝|未握|松开/.test(text) &&
    grip.test(all) &&
    !/(?:收回|伸.{0,3}手).{0,10}(?:握住|握手)/.test(text)
  )
    report('PHASE_CONFLICT', true);
  if (
    /(?:抬起|提鞋|换鞋)/.test(text) &&
    /脚|鞋/.test(text) &&
    /pov|hands only/.test(all) &&
    !/one foot raised|lifting .*foot|raising .*foot/.test(all)
  )
    report('COVERAGE_GAP');
  if (/伸出(?:左|右)手/.test(text) && /both (?:observer )?hands|two observer hands/.test(all))
    report('HAND_BUSY');
  if (/接过.*(?:照片|相片)/.test(text) && /sliding (?:the |a )?photo/.test(all))
    report('PHASE_CONFLICT', true);
  if (/没敢砸|未落|没.{0,2}打中/.test(text) && /\b(?:hit(?:ting)?|punching|impact|striking)\b/.test(all))
    report('PHASE_CONFLICT', true);
  if (
    (/扛起|扛在|横抱/.test(text) && /floating|no (?:contact|support)|gap between|unsupported/.test(all)) ||
    fabricConflict(f)
  )
    report('CONTACT_MISSING', true);
  if (
    (/并肩.*向下看/.test(text) && /looking at each other/.test(all)) ||
    (/副驾.*望窗/.test(text) && /looking at viewer/.test(all))
  )
    report('WEAK_DIRECTION');
  if (/窗/.test(text) && !/镜子/.test(text) && /reflected (?:person|girl|man)|human reflection/.test(all))
    report('NO_MIRROR');
  if (sceneContradiction(p, all)) report('SCENE_CONFLICT');
  if (p.light === 'night' && /morning|daylight|sunlight/.test(all)) report('SOFT_LIGHT');
  const pendingProse = rows.some(
    (c) =>
      punch.test(c.nl) &&
      !/,\s*(?:(?:her|his) fists? clenched|clenching (?:her|his) fists?)(?: at (?:her |his )?sides)?(?=[,.]|$)/i.test(
        c.nl,
      ),
  );
  for (const c of rows) {
    const v = wordsOf(c);
    const solo = f.characters.length === 1;
    const local = solo || ('name' in c && text.includes(c.name));
    if (!/拳|攥紧|捏紧|挥击|打人/.test(text) && punch.test(v)) {
      report('FORCE_ESCALATION', true);
      if (repair && !pendingProse) {
        c.tag = removeAtom(
          c.tag,
          /^(?:clenched fists?|fists? clenched|clenching (?:her |his )?fists?|raised fists?)(?: at (?:her |his )?sides)?$/i,
        );
        c.nl = c.nl.replace(
          /,\s*(?:(?:her|his) fists? clenched|clenching (?:her|his) fists?)(?: at (?:her |his )?sides)?(?=[,.]|$)/gi,
          '',
        );
      }
    }
    const person = solo ? all : v;
    if (
      /holding (?:a )?cup/.test(person) &&
      /hand on (?:her |his )?chest/.test(person) &&
      /covering.*mouth|coughing into (?:her |his )?fist/.test(person)
    )
      report('HAND_BUSY', true);
    if (!/交叉|跨臂|左手|右手/.test(text) && /left hand.{0,26}right ear|right hand.{0,26}left ear/.test(v))
      report('HAND_CROSS');
    if (!local) continue;
    if (/看.*打斗|盯.*场内/.test(text) && /looking at viewer/.test(v)) {
      report('WEAK_DIRECTION');
      if (repair) c.tag = c.tag.replace(/\blooking at viewer\b/i, 'looking at the fight');
    }
    if (
      repair &&
      'name' in c &&
      /笑.*捏/.test(text) &&
      text.split('笑')[0].endsWith(c.name) &&
      !/\b(?:smile|smiling)\b/.test(v) &&
      visibilityMask(f.tag, c.tag).face
    ) {
      c.tag += ', smile';
    }
    const wrongSmile =
      'name' in c &&
      text.includes('捏') &&
      text.split('捏').at(-1)!.includes(c.name) &&
      /笑/.test(text.split('捏')[0]) &&
      !text.includes(c.name + '笑');
    if (
      (wrongSmile ||
        (solo && /强忍泪水|冷战|恐惧|讽刺|一怔|无表情/.test(text) && !/苦笑|讥笑|微笑|一笑/.test(text))) &&
      /(?:^|,\s*)(?:(?:gentle|amused|happy) )?(?:smile|smiling)\b/.test(v)
    ) {
      report('EMOTION_CONFLICT');
      if (repair) c.tag = removeAtom(c.tag, /^(?:(?:gentle|amused|happy) )?(?:smile|smiling|amused)$/i);
    }
    if (repair && wrongSmile && !/眨眼/.test(text)) c.tag = removeAtom(c.tag, /^blinking$/i);
    if (repair && /不明飞物/.test(text) && !/烟盒/.test(text))
      c.tag = c.tag.replace(/\bcigarette (?:pack|case)\b/gi, 'unidentified object');
    if (repair && /双眼.*红/.test(text) && !/哭|泪/.test(text))
      c.tag = removeAtom(c.tag, /^(?:crying|sobbing|red eyes)$/i);
  }
  return { codes: [...codes], hard };
}
export function sceneContradiction(p: Partial<Point>, desc: string) {
  const s = desc.toLowerCase().replaceAll('_', ' ');
  if (factsEnabled()) {
    if ((p.place === 'outdoors' || p.place === 'threshold') && /\b(?:indoors?|inside|hotel lobby)\b/.test(s))
      return true;
    if (p.place === 'building' && /\b(?:outdoors?|outside)\b/.test(s)) return true;
  }
  return (
    ((p.place === 'outdoors' || p.place === 'threshold') &&
      /\b(?:indoors|restaurant interior|inside (?:a |the )?(?:hotel|restaurant)|korean bbq|barbecue restaurant|bedroom)\b/.test(
        s,
      )) ||
    ((p.place === 'vehicle' || p.place === 'building') && /\b(?:outdoors|street outside)\b/.test(s)) ||
    (p.weather === 'rain' && /\b(?:sunny|clear sky)\b/.test(s))
  );
}
