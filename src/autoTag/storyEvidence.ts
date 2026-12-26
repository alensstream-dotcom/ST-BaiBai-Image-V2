import { CharIdentityIndex, nameKey } from '@/state/charIdentity';
import { safeProfile, withTemporaryHair } from './appearanceGuard';
import { pending } from './wardrobeScene';
import type { TargetSegment } from './clean';
import type { StoryEvent } from './protocol';
import type { CharTagEntry } from '@/state/charTags';
import { entriesAtPosition, type PositionedCharOp } from './charAnchors';
import { usableLine, wardrobeScene, type ScenePoint } from './wardrobeScene';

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
    const t = point.narrative;
    const current = point.away ? {} : last;
    const place = /坐进车|坐上(?:了)?车|上了车|车里|车内|车后座|in the car/i.test(t)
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
    if (/夜晚|夜里|午夜|夜色|深夜|夜雨/.test(t)) current.light = 'night';
    else if (/早晨|清晨|天亮|日上三竿|白天|午后/.test(t)) current.light = 'day';
    if (/下雨|雨中|夜雨|雨天/.test(t)) current.weather = 'rain';
    else if (/放晴|晴天/.test(t)) current.weather = 'sun';
    else if (/下雪|雪中/.test(t)) current.weather = 'snow';
    const m = t.match(/木质|大理石|玻璃|砖墙|木地板/);
    if (m) current.material = m[0];
    const subjects: string[] = [];
    const mentions: { at: number; name: string }[] = [];
    let rest = nameKey(t);
    for (const word of spellings) {
      const at = rest.indexOf(word);
      if (at < 0) continue;
      const name = canonical(word);
      if (name) mentions.push({ at, name });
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
    const action = t.match(/递出|挡住|攥住|握紧|握住|抓住|拉住|拦住|递给|交给|扶住|抢回|塞进|递过|放下|打碎|摔碎/);
    if (subjects.length >= 2 && action) links.push({ who: subjects[0], target: subjects[1], verb: action[0] });
    if (!point.away) {
      for (const [j, who] of subjects.entries()) {
        const part = mentions.length > 1 ? nameKey(t).slice(mentions[j].at, mentions[j + 1]?.at) : t;
        const color = part.match(/(深蓝|金黄|黑|金|黄|红|蓝|绿|粉|白)色?(?:头发|发|毛|假发)/);
        if (color && /造型|拍摄|假发|剧组|MV|扮演|临时/i.test(point.text) && !/好像|仿佛|可能|大概/.test(part)) {
          facts.push({ kind: 'look', p: id, who, value: hairColors[color[1]] + ' hair' });
        }
        if (
          /摘下假发|卸(?:下|掉|除|了)?(?:了)?(?:造型|妆)|恢复(?:了)?原本发色|拍摄结束/.test(part) &&
          !/还没卸|没卸|未卸/.test(part)
        )
          facts.push({ kind: 'look', p: id, who, value: null });
        for (const zone of zoneFacts(who, id, part)) facts.push({ ...zone, kind: 'zone' });
      }
      const prop = identifyProp(t);
      if (prop && subjects.length) {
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
    if (props.length > 1) {
      // The explicit transfer in narration outranks a contradictory event.
      const first = props[0];
      if (props.some((next) => next.item === first.item && next.owner !== first.owner)) {
        point.events = point.events.filter((e) => e.op !== 'handoff' || e.to === first.owner);
        props.splice(1);
      }
    }
    const verb = point.text.match(
      /喂完|喂过|咽下|握拳|握紧|捏紧|松开|抢回|交给|递给|塞进|拉住|拦住|放下|进门|转身|举手/,
    )?.[0];
    const motion: Point['motion'] = verb
      ? { verb, phase: pending.test(point.text) ? 'pending' : /松开|结束/.test(t) ? 'ended' : 'done' }
      : undefined;
    return {
      ...point,
      ...current,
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
export function zoneFacts(who: string, p: string, text: string): ZoneFact[] {
  const out: ZoneFact[] = [];
  for (const part of text.toLowerCase().split(/[，,。；]/)) {
    const site = /手臂/.test(part) ? 'arm' : sites.find(([, re]) => re.test(part))?.[0];
    if (!site) continue;
    const clear = /洗净|擦净|擦干|擦去|擦掉|消退|梳好/.test(part);
    const found = signals.filter(([, re]) => re.test(part));
    for (const [condition, , word] of found.length
      ? found
      : clear
        ? signals.filter((x) => ['dust', 'blood', 'stain', 'wet', 'sweat'].includes(x[0]))
        : []) {
      out.push({ who, p, site, condition, value: clear ? null : word });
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
  status: 'held' | 'broken' | 'placed' | 'shared';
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
  const before = point.day ? emptyCarry() : previous;
  const facts = new Map<string, ActorFact>();
  for (const f of [...before.facts, ...point.facts]) {
    const k = JSON.stringify([
      f.who,
      f.kind,
      f.kind === 'zone' ? f.site : '',
      f.kind === 'zone' ? f.condition : '',
    ]);
    if (f.value === null) facts.delete(k);
    else facts.set(k, f);
  }
  const props = new Map(before.props.map((o) => [o.item, o]));
  for (const p of point.props) props.set(p.item, p);
  return { facts: [...facts.values()], props: [...props.values()] };
}
export function activeProfiles(base: CharTagEntry[], carry: CarryData) {
  return base.map((entry) => {
    const f = carry.facts.find((x) => x.kind === 'look' && x.who === entry.name);
    return withTemporaryHair(safeProfile(entry), f?.value ?? undefined);
  });
}
export function atPoint(tape: FloorEvidence, p: string): CarryData {
  let current = tape.opening;
  for (const point of tape.points) {
    current = reducePoint(current, point);
    if (point.id === p) return point.away ? emptyCarry() : current;
  }
  return emptyCarry();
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
