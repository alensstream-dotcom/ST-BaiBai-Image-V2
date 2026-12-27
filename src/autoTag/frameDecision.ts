import { formatReason, reviewDelta } from './consistencyDiagnostic';
import type { FrameRisk } from './storyConsistencyLint';
import { evidenceWindow, applyGroundingFixes, extractVerifierJson } from './groundingVerifier';
import { garmentLayer, type GarmentLayer } from './wardrobeLayers';
import { reconcileWardrobe, type WardrobePlanInput } from './wardrobePlan';
import type { Orientation } from '@/backends/size';
import type { ImagePlan, ImageInsertion } from './protocol';
import {
  rankedTurns,
  sceneContradiction,
  inspectBeat,
  candidateAt,
  adjacentActions,
  excessForce,
  trimForce,
  beatSlice,
  carryAtFrame,
  inferBeat,
  type Zone,
  activeProfiles,
  atPoint,
  profilesAt,
  type FloorEvidence,
} from './storyEvidence';
import type { CharTagEntry } from '@/state/charTags';
import type { PositionedCharOp } from './charAnchors';
import {
  advanceLooks,
  lookProfiles,
  type SceneLook,
  bindFrameCharacters,
  appearanceColors,
  lookCollision,
  guardAppearance,
} from './appearanceGuard';
import { nonRealFrame, sceneEra, wardrobeScene } from './wardrobeScene';
import { matchingColdLooks } from './wardrobe';
import { CharIdentityIndex } from '@/state/charIdentity';
import type { TargetSegment } from './clean';
import {
  witnessesEnabled,
  factsEnabled,
  cancelOwn,
  projectCrop,
  shotsEnabled,
  revisionRights,
  buildMask,
  isColorTrait,
  tokenKey,
  projectionPolicy,
  nextEnabled,
} from './visibilityMask';

export interface ProjectionOptions {
  wardrobe?: Pick<WardrobePlanInput, 'history' | 'segments' | 'swipe' | 'original' | 'profiles'>;
  profiles?: CharTagEntry[];
  ops?: PositionedCharOp[];
  locked?: ReadonlySet<string>;
}

export const continuityPolicy: {
  nextMode: typeof projectionPolicy.nextMode;
  mode: 'legacy' | 'shadow' | 'enforced';
  reviewPolicy: boolean;
  deadlineExperiment: boolean;
} = {
  get nextMode() {
    return projectionPolicy.nextMode;
  },
  set nextMode(value) {
    projectionPolicy.nextMode = value;
  },
  mode: 'enforced',
  reviewPolicy: true,
  deadlineExperiment: false,
};

// Scope nextMode to this pure calculation only. No async callback or shared output.
export function compareProjection(run: () => number): number | undefined {
  if (continuityPolicy.nextMode !== 'shadow') return;
  try {
    continuityPolicy.nextMode = 'enforced';
    return run();
  } catch {
    return undefined;
  } finally {
    continuityPolicy.nextMode = 'shadow';
  }
}
export function copyFrames(images: readonly ImageInsertion[]) {
  return images.map((frame) => ({ ...frame, characters: frame.characters.map((c) => ({ ...c })) }));
}

const modernEvidence = /手机|智能机|电脑|显示器|汽车|轿车|摩天(?:大楼|楼)|现代武器|枪械|手枪|步枪|冲锋枪|机枪|现代道具|办公椅|白大褂|\b(?:smartphone|cell phone|mobile phone|laptop|computer|car seat|skyscrapers?|modern weapons?|rifle|pistol|handgun|office chair|lab coat)\b/i;

function cleanPeriodScene(frame: ImageInsertion, text: string) {
  if (modernEvidence.test(text)) return;
  const era = sceneEra(text) ?? sceneEra([frame.tag, frame.nl, ...frame.characters.map(c => c.tag)].join(', '));
  if (!era || era === 'modern') return;
  for (const field of [frame, ...frame.characters]) {
    const atoms = field.tag.split(',');
    const clean = atoms.map(atom => {
      const key = tokenKey(atom);
      if (/\b(?:computer monitors?|(?:modern )?skyscrapers?)\b/.test(key)) return '';
      return atom.replace(/\b(?:leather[ _])?car[ _]seat\b/gi, 'wooden carriage bench')
        .replace(/\bcity[ _]skyline\b/gi, era === 'wuxia' ? 'ancient town skyline' : 'medieval town skyline')
        .replace(/\boffice[ _]chair\b/gi, 'wooden chair')
        .replace(/\b(?:white[ _])?lab[ _]coat[ _]sleeve(s?)\b/gi, 'white linen sleeve$1')
        .replace(/\b(?:white[ _])?lab[ _]coat\b/gi, 'white linen robe');
    });
    if (clean.some((atom, i) => atom !== atoms[i]))
      field.tag = clean.map(t => t.trim()).filter(Boolean).join(', ');
  }
}

const unclearAppearance = /\b(?:no|not|never|without|neither|nor|instead|rather|another|someone|other|both|their|each|respectively|whose|his and her|beside him|beside her|(?:her|his) (?:friend|sister|brother|partner)|heterochromia|mismatched|multicolored|two-tone|one eye|left eye|right eye)\b|n['’]t\b/i;
type Colors = ReturnType<typeof appearanceColors>;
const singleColor = (colors: Set<string>) => colors.size === 1 ? [...colors][0] : undefined;

/** Match original phrases once. A replacement can itself be the other actor's old colour. */
function syncAppearanceNl(f: ImageInsertion, before: Colors[], story: string) {
  const solo = before.length === 1;
  if (/heterochromia|multicolored eyes|mismatched eyes/i.test(f.tag)) return;
  const after = f.characters.map(c => appearanceColors(c.tag));
  // In a solo hair gesture the strand itself carries an explicit local colour.
  // Preserve that legacy correction only on the actor's own strand, never on Base.
  if (solo && /捋|撩|拨|梳/.test(story) && !before[0].mixed && !after[0].mixed &&
      before[0].eyes.size <= 1 && after[0].eyes.size <= 1) {
    const actor = f.characters[0], hair = singleColor(after[0].hair);
    if (hair && hair === singleColor(before[0].hair) && !unclearAppearance.test(actor.nl)) {
      actor.nl = actor.nl.replace(/\ba lock of ([a-z -]+) hair\b/i, (phrase, shade) =>
        isColorTrait(tokenKey(shade) + ' hair', 'hair') ? 'a lock of ' + hair + ' hair' : phrase);
    }
  }
  const changes = before.map((old, i) => {
    const next = after[i];
    if (old.mixed || next.mixed || old.eyes.size > 1 || next.eyes.size > 1) return;
    const hair = singleColor(old.hair), eyes = singleColor(old.eyes);
    if (!solo && (!hair || before.filter(c => c.hair.has(hair)).length !== 1)) return;
    const newHair = hair && singleColor(next.hair), newEyes = eyes && singleColor(next.eyes);
    return { hair, eyes, newHair: newHair !== hair ? newHair : undefined,
      newEyes: newEyes !== eyes ? newEyes : undefined };
  });
  if (!changes.some(c => c?.newHair || c?.newEyes)) return;
  // Only isColorTrait-validated words enter the pattern. Prefer the whole shade over its suffix.
  const colors = [...new Set(before.flatMap(c => [...c.hair, ...c.eyes]))].sort((a, b) => b.length - a.length).join('|');
  const phrase = new RegExp(
    '\\b(?:(' + colors + ')( hair\\b(?! (?:tie|ribbon|clip|band|pin|ornament)\\b)|(?:[ -]haired)? (?:girl|woman|boy|man|lady|person)\\b)' +
    '(?: with (' + colors + ') eyes\\b)?|(' + colors + ') eyes\\b)', 'gi');
  const sync = (nl: string, self?: number) => {
    if (!nl || unclearAppearance.test(nl)) return nl;
    return nl.replace(phrase, (match, hair, noun, linked, standalone, offset) => {
      const prefix = nl.slice(0, offset);
      const shade = prefix.match(/([a-z]+) $/i)?.[1];
      if (/-$/.test(prefix) || (shade && isColorTrait(tokenKey(shade + ' ' + (hair || standalone) + ' hair'), 'hair')))
        return match;
      const oldHair = hair?.toLowerCase(), oldEyes = (linked || standalone)?.toLowerCase();
      const i = changes.findIndex((c, j) => c && (self === undefined || self === j) &&
        (hair ? c.hair === oldHair : c.eyes === oldEyes));
      const c = changes[i];
      if (!c) return match;
      if (standalone) {
        if (!solo) {
          if (before.filter(x => x.eyes.has(oldEyes)).length !== 1) return match;
          const name = f.characters[i].name;
          if (self === undefined && !(name && (prefix.endsWith(name + ' has ') || prefix.endsWith(name + "'s ")))) return match;
        }
        return c.newEyes ? c.newEyes + ' eyes' : match;
      }
      const implicit = !/hair/i.test(noun);
      if (implicit && !/\b(?:blonde?|brunette|ginger)$/i.test(hair)) return match;
      const head = c.newHair ? c.newHair + (implicit ? '-haired' : '') + noun : hair + noun;
      return linked ? head + ' with ' + (oldEyes === c.eyes && c.newEyes || linked) + ' eyes' : head;
    });
  };
  f.nl = sync(f.nl);
  f.characters.forEach((c, i) => { c.nl = sync(c.nl, i); });
}

/** Always retain plan indices. Same-position siblings have a common read barrier. */
export function previewFloor(tape: FloorEvidence, clean: Readonly<ImagePlan>, options: ProjectionOptions = {}) {
  const images = copyFrames(clean.images);
  const groups = new Map<string, number[]>();
  for (const [i, image] of images.entries()) {
    if (!tape.index.has(image.position)) continue;
    const group = groups.get(image.position) ?? [];
    group.push(i);
    groups.set(image.position, group);
  }
  const profilesByPosition = new Map<string, CharTagEntry[]>();
  const profilesByFrame = new Map<number, CharTagEntry[]>();
  const appearance: Array<{ index: number; actorIndex: number; name: string }> = [];
  const looks = new Map((options.wardrobe?.history.looks ?? []).map((x) => [x.name, x]));
  const observations = new Map<string, SceneLook>();
  const history = options.wardrobe?.history;
  for (const point of tape.points) {
    const p = point.id;
    const group = groups.get(p) ?? [];
    // Only seed a temporary overlay for an otherwise unbound actor. No profile operation.
    if (witnessesEnabled() && history?.cold?.length && !point.away && !clean.world && group.length) {
      const frames = group.map(i => images[i]).filter(f => !nonRealFrame(f));
      const actors = frames.flatMap(f => f.characters);
      const existing = new CharIdentityIndex([
        ...profilesAt(options.profiles ?? [], options.ops ?? [], point.line, options.locked),
        ...looks.values(),
      ]);
      const { index: names, matches } = matchingColdLooks(history, point.text, actors.map(c => c.name));
      for (const actor of actors) {
        if (existing.resolve(actor.name).kind !== 'unknown' || /wig|cosplay|costume/i.test(actor.tag)) continue;
        const match = names.resolve(actor.name);
        if (match.kind !== 'bound' || existing.resolve(match.name).kind !== 'unknown') continue;
        const x = matches.find(item => item.name === match.name);
        if (!x || history.coldConflicts?.includes(actor.name)) continue;
        looks.set(x.name, x);
        actor.name = x.name;
      }
    }
    const initial = group.length && shotsEnabled() ? new Map(looks) : undefined;
    if (
      shotsEnabled() &&
      !clean.world &&
      !point.away &&
      (group.length || looks.size || /齐刘海|发绳|散发|披散|黑长直|剪短/.test(point.narrative))
    ) {
      const current = group.map((i) => images[i]).filter((f) => !nonRealFrame(f));
      const news = advanceLooks(looks, point.narrative, point.day, options.profiles ?? [], current);
      for (const x of news) {
        const prior = observations.get(x.name);
        observations.set(x.name, prior && !x.end && !x.hair && !x.eyes ? { ...prior, style: x.style } : x);
      }
    }
    if (!group.length) continue;

    const profiles = profilesAt(options.profiles ?? [], options.ops ?? [], point.line, options.locked);
    const projected = activeProfiles(profiles, atPoint(tape, p));
    profilesByPosition.set(p, projected);
    for (const index of group) {
      const image = images[index];
      const earlier = beatSlice(point, image);
      trimForce(earlier ?? point.text, image);
      if (factsEnabled()) cleanPeriodScene(image, earlier ?? point.text);
      if (witnessesEnabled() && !clean.world && !point.away && !nonRealFrame(image))
        projectContact(tape, image, earlier ?? point.text);
      const available = earlier
        ? profilesAt(
            options.profiles ?? [],
            (options.ops ?? []).filter(
              (x) => x.sourceLine !== point.line || (x.op.kind === 'new' && earlier.includes(x.op.name)),
            ),
            point.line,
            options.locked,
          )
        : profiles;
      const availableView =
        nonRealFrame(image) || clean.world
          ? available
          : earlier
            ? activeProfiles(available, carryAtFrame(tape, image))
            : projected;
      let scoped = looks;
      if (initial && earlier && !point.away && !clean.world && !nonRealFrame(image)) {
        scoped = new Map(initial);
        const prefix = group
          .map((i) => clean.images[i])
          .filter((f) => !nonRealFrame(f) && inferBeat(point, f) <= inferBeat(point, image));
        advanceLooks(scoped, earlier, point.day, available, prefix);
      }
      const visible =
        nonRealFrame(image) || clean.world || point.away
          ? availableView
          : lookProfiles(availableView, [...scoped.values()]);
      profilesByFrame.set(index, visible);
      const bound = bindFrameCharacters(image.characters, visible);
      if (factsEnabled() && !clean.world) inspectBeat(tape, image, true);
      if (witnessesEnabled() && !point.away && !clean.world && !nonRealFrame(image)) {
        projectPossession(tape, image, visible);
      }
      const sync = factsEnabled() && !image.layout && (image.nl || image.characters.some(c => c.nl));
      const before = sync ? image.characters.map(c => appearanceColors(c.tag)) : [];
      image.characters.forEach((actor, actorIndex) => {
        const entry = bound[actorIndex];
        if (!entry) return;
        const mask = buildMask(image.tag, actor.tag);
        if (!nextEnabled() && !mask.hair && !mask.face && !mask.iris) return;
        const after = guardAppearance(image.tag, actor.tag, entry);
        if (after !== actor.tag) appearance.push({ index, actorIndex, name: entry.name });
        actor.tag = after;
      });
      if (sync) syncAppearanceNl(image, before, earlier ?? point.narrative);
    }
  }
  let delta = options.wardrobe
    ? reconcileWardrobe({ ...options.wardrobe, tape, plan: { ...clean, images } })
    : null;
  if (options.wardrobe && observations.size) {
    delta ??= { v: 1, swipe: options.wardrobe.swipe, entries: {}, states: {} };
    delta.looks = [...observations.values()].slice(0, 16);
  }
  // A projected zone word must never seed its own history.
  for (const [p, group] of groups) {
    for (const i of group) {
      const facts = carryAtFrame(tape, clean.images[i]).facts;
      const f = images[i];
      if (clean.world || nonRealFrame(f)) continue;
      if (witnessesEnabled()) {
        const point = tape.points[tape.index.get(p) ?? -1];
        if (
          point &&
          /蛋糕/.test(point.narrative) &&
          /两(?:根|支)?大.{0,5}六(?:根|支)?小.{0,4}蜡烛/.test(point.narrative) &&
          /cake/.test(f.tag) &&
          !/two large candles/.test(f.tag)
        )
          f.tag += ', two large candles, six small candles';
      }
      for (const c of f.characters) {
        const mask = buildMask(f.tag, c.tag);
        const shot = f.tag + ', ' + c.tag;
        const sites: Record<Zone, boolean> = {
          hair: mask.hair,
          face: mask.face,
          body: mask.body,
          hand:
            /hands? (?:only|focus)|full body|visible hands/i.test(shot) &&
            !/hands? (?:behind|out of frame)/i.test(shot),
          foot: /feet focus|foot focus|full body/i.test(shot) && !/(?:shoes|boots)/i.test(shot),
          arm: /arms? focus|bare arms/i.test(shot),
          leg: /legs? focus|bare legs/i.test(shot),
        };
        for (const z of facts) {
          if (z.kind !== 'zone' || !z.value || z.who !== c.name || !sites[z.site]) continue;
          const word =
            witnessesEnabled() && z.side
              ? z.value + ' on ' + z.side + ' ' + z.site
              : z.condition === 'tearTrail'
                ? z.value
                : z.value + ' ' + (z.site === 'hand' ? 'hands' : z.site);
          if (!c.tag.includes(word)) c.tag += ', ' + word;
        }
      }
    }
  }
  if (factsEnabled()) {
    for (const image of images) {
      const point = tape.points[tape.index.get(image.position) ?? -1];
      if (point) cleanPeriodScene(image, beatSlice(point, image) ?? point.text);
      finalizeProjection(image);
    }
  }
  return {
    images,
    groups,
    profilesByPosition,
    profilesByFrame,
    appearance,
    delta,
    collisions: factsEnabled() ? images.flatMap((f, i) => (lookCollision(f) ? [i] : [])) : [],
  };
}

export function chooseVerification(
  images: ImageInsertion[],
  risks: FrameRisk[],
  enabled = true,
  tape?: FloorEvidence,
) {
  const groups = new Map<
    string,
    { position: string; indices: number[]; level: number; weight: number; hard: Set<string> }
  >();
  const key = (i: number) => {
    const f = images[i];
    const p = tape?.points[tape.index.get(f?.position)!];
    return nextEnabled() && p
      ? f.position + '/' + inferBeat(p, f) + (shotsEnabled() ? '/' + (f.world || p.scope) : '')
      : f?.position;
  };
  images.forEach((image, i) => {
    const position = image.position;
    const g = groups.get(key(i)) ?? {
      position,
      indices: [] as number[],
      level: 0,
      weight: 0,
      hard: new Set<string>(),
    };
    g.indices.push(i);
    groups.set(key(i), g);
  });
  for (const risk of risks) {
    const group = groups.get(key(risk.index));
    if (!group || !group.indices.includes(risk.index)) continue;
    group.level = Math.max(group.level, risk.level);
    group.weight = Math.max(group.weight, risk.weight);
    if (risk.level === 2) group.hard.add(risk.code);
  }
  const best = [...groups.values()]
    .filter((g) => g.level)
    .sort(
      (a, b) =>
        b.level - a.level ||
        b.weight - a.weight ||
        b.hard.size - a.hard.size ||
        images[a.indices[0]].sourceLine - images[b.indices[0]].sourceLine ||
        a.indices[0] - b.indices[0],
    )[0];
  const path = !enabled || !images.length ? 'off' : best?.level === 2 ? 'L2' : best ? 'L1' : 'L0';
  return {
    path,
    position: enabled ? best?.position : undefined,
    indices: enabled ? (best?.indices ?? []) : [],
  } as const;
}

export function deadlineMs(
  path: string,
  channelSeconds = 180,
  remainingMs = Infinity,
  experiment = continuityPolicy.deadlineExperiment,
) {
  const ms = Math.min(
    180000,
    (channelSeconds || 180) * 1000,
    remainingMs,
    experiment ? (path === 'L1' ? 30000 : 60000) : Infinity,
  );
  return ms >= 2000 ? ms : 0;
}
export function withDeadline<T>(
  parent: AbortSignal,
  ms: number,
  request: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const child = new AbortController();
    let done = false;
    const finish = (complete: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      parent.removeEventListener('abort', abort);
      complete();
    };
    const cancel = (name: string) =>
      finish(() => {
        child.abort();
        reject(new DOMException(name, name));
      });
    const abort = () => cancel('AbortError');
    const timer = setTimeout(() => cancel('TimeoutError'), ms);
    if (parent.aborted) return abort();
    parent.addEventListener('abort', abort, { once: true });
    try {
      request(child.signal).then(
        (v) => finish(() => resolve(v)),
        (err) => finish(() => reject(err)),
      );
    } catch (e) {
      finish(() => reject(e));
    }
  });
}

const split = (s: string) =>
  s
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
function undoEcho(clean: string, shown: string, revised: string) {
  if (shown === revised) return clean;
  const echo = new Set(split(shown).filter((t) => !split(clean).includes(t)));
  const next = factsEnabled()
    ? split(cancelOwn(clean, shown, revised))
    : split(revised).filter((t) => !echo.has(t));
  for (const t of split(clean))
    if (
      !split(shown).includes(t) &&
      !next.includes(t) &&
      !next.some((n) => garmentLayer(n) && garmentLayer(n) === garmentLayer(t))
    )
      next.push(t);
  return next.join(', ');
}
function contradiction(tape: FloorEvidence, before: ImageInsertion, next: ImageInsertion) {
  const p = tape.points[tape.index.get(next.position)!];
  if (!p) return true;
  const desc = [next.tag, next.nl].join(' ').toLowerCase().replaceAll('_', ' ');
  if (factsEnabled() && (fractured(before, next) || sceneContradiction(p, desc))) return true;
  const added = split(next.tag)
    .filter((t) => !split(before.tag).includes(t))
    .join(' ')
    .toLowerCase()
    .replaceAll('_', ' ');
  const prefix = tape.points
    .slice(0, tape.index.get(next.position)! + 1)
    .filter((x) => x.world === p.world && x.dayNumber === p.dayNumber);
  const lastBoundary = nextEnabled()
    ? prefix.findLastIndex((x) => /离开|离校|走进|走出|坐上车|到达|回到/.test(x.narrative))
    : 0;
  const text = prefix
    .slice(Math.max(0, lastBoundary))
    .map((x) => x.narrative)
    .join(' ');
  const night = /\bnight(?:time)?\b|moonlight/,
    day = /morning|sunlight|daylight/;
  if (
    (night.test(desc) && day.test(desc)) ||
    (p.light === 'night' && day.test(desc)) ||
    (p.light === 'day' && night.test(desc))
  )
    return true;
  if (p.place === 'vehicle' && /bedroom|in a room|windowsill|classroom|indoors|hallway/.test(desc)) return true;
  if ((p.place === 'outdoors' && /indoors/.test(desc)) || (p.place === 'building' && /outdoors/.test(desc)))
    return true;
  const hardScene: [RegExp, RegExp][] = [
    [/car interior|vehicle interior/, /坐上车|车里|车内|上车/],
    [/indoors/, /进门|进入|室内|房间|教室|走廊/],
    [/outdoors/, /出门|走出|门外|室外|户外/],
    [/night|moonlight/, /夜|天黑/],
    [/daylight|morning|sunlight/, /早|晨|天亮|午/],
  ];
  const visible = before.tag.toLowerCase().replaceAll('_', ' ');
  for (const [atom, proof] of hardScene) {
    if (atom.test(visible) && proof.test(p.narrative) && !atom.test(desc)) return true;
  }
  if (
    (p.motion?.phase === 'pending' || p.motion?.phase === 'ended') &&
    /grab|clench|handing|giving|catching|blocking/.test(added)
  )
    return true;
  if (p.weather === 'rain' && /sunny|clear sky/.test(added)) return true;
  const places: [RegExp, RegExp][] = [
    [/bedroom/, /卧室/],
    [/hallway|corridor/, /走廊/],
    [/classroom/, /教室/],
    [/windowsill/, /窗台/],
    [/car interior|vehicle interior/, /车里|车内|上车/],
    [/beach/, /海边|沙滩/],
    [/hospital/, /医院/],
  ];
  if (nextEnabled() && /离校|离开学校/.test(p.narrative) && /classroom/.test(added)) return true;
  if (places.some(([atom, proof]) => atom.test(added) && !proof.test(text))) return true;
  const state = atPoint(tape, p.id);
  for (const [j, c] of next.characters.entries()) {
    const old = before.characters[j];
    if (!old || old.name !== c.name) return true;
    const mask = buildMask(before.tag, old.tag);
    if (
      p.links.some(
        (l) =>
          (l.who === c.name && /source#/.test(old.tag) && !/source#/.test(c.tag)) ||
          (l.target === c.name && /target#/.test(old.tag) && !/target#/.test(c.tag)),
      )
    )
      return true;
    for (const atom of split(c.tag).filter((t) => !split(old.tag).includes(t))) {
      const layer = garmentLayer(atom);
      // Adjusting the fit adjective of an already present garment is
      // not filling its hidden layer. Never use this to change colour or cut.
      const fitKey = (word: string) =>
        word
          .replace(/\b(?:oversized|loose)\b/gi, '')
          .replace(/\s+/g, ' ')
          .trim();
      const sameGarment =
        shotsEnabled() &&
        layer &&
        /\b(?:oversized|loose)\b/i.test(atom) &&
        split(old.tag).some((t) => garmentLayer(t) === layer && fitKey(t) === fitKey(atom));
      if (
        layer &&
        !sameGarment &&
        (nextEnabled()
          ? !revisionRights(before.tag, old.tag, next.tag, c.tag, layer).fill
          : !mask.cells.get(layer)?.fill)
      )
        return true;
      if (
        (!mask.iris && /\beyes$/.test(atom) && !/closed eyes/.test(atom)) ||
        (!mask.hair && /\bhair$/.test(atom))
      )
        return true;
      if (
        /clench|fist/.test(atom) &&
        !/(握拳|攥紧)/.test(p.narrative) &&
        !(shotsEnabled() && /举拳|举起.{0,3}拳|攥拳/.test(p.text))
      )
        return true;
      if (
        !(
          nextEnabled() &&
          state.props.some((o) => atom.includes(o.item) && o.status === 'held' && o.owner === c.name)
        ) &&
        state.props.some(
          (o) =>
            atom.includes(o.item) &&
            ((o.status === 'broken' && !/broken|cracked/.test(atom)) ||
              o.status === 'placed' ||
              (o.owner && o.owner !== c.name)),
        )
      )
        return true;
      if (
        p.links.some(
          (l) =>
            (l.who === c.name && /target#|being grabbed/.test(atom)) ||
            (l.target === c.name && /source#|grabbing/.test(atom)),
        )
      )
        return true;
    }
  }
  return false;
}

// Fast path validates the complete transaction. On failure retry only independent
// domains locally. A sentence belongs to the action/scene edit that licenses it.
type Domain = 'wardrobe' | 'scene' | 'action' | 'other';
function domain(atom: string): Domain {
  if (garmentLayer(atom)) return 'wardrobe';
  if (
    /\b(?:day|night|daylight|morning|evening|sunlight|moonlight|lamp|lighting|indoors|outdoors|bedroom|hallway|rain|sunny|classroom|window|car interior|corridor|windowsill)\b/i.test(
      atom,
    )
  )
    return 'scene';
  if (
    /\b(?:arms?|hands?|fists?|clench\w*|reaching|holding|grabbing|blocking|pinching|carrying|standing|sitting|jumping|running|waving|handshake|pulling|shaking|leaning|slumped|kneeling|swatting)\b/i.test(
      atom,
    )
  )
    return 'action';
  return 'other';
}
function fragment(before: ImageInsertion, after: ImageInsertion, part: Domain) {
  const [draft] = copyFrames([before]);
  const targets = [after, ...after.characters];
  for (const [i, c] of [draft, ...draft.characters].entries()) {
    const wanted = split(targets[i].tag),
      old = split(c.tag);
    const retained = old.filter((t) => domain(t) !== part || wanted.includes(t));
    retained.push(...wanted.filter((t) => domain(t) === part && !old.includes(t)));
    if (retained.join(', ') !== old.join(', ')) c.tag = retained.join(', ');
  }
  return draft;
}

function reviewDomains(
  tape: FloorEvidence,
  clean: ImageInsertion,
  before: ImageInsertion,
  after: ImageInsertion,
  reason = '',
) {
  const p = tape.points[tape.index.get(before.position)!];
  const text = beatSlice(p, before) ?? p.text;
  const locked =
    factsEnabled() &&
    evidenceWindow(
      tape.points.map((x) => ({ id: x.id, text: x.text, sourceLine: x.line })),
      p.id,
      tape,
      inferBeat(p, before),
    ).sceneLocked;
  const venueRejected =
    factsEnabled() &&
    (locked || sceneContradiction(p, after.tag + ' ' + after.nl) || fractured(before, after));
  const ok = (f: ImageInsertion) => {
    if (witnessesEnabled() && witnessLoss(tape, before, f, reason)) return false;
    if (venueRejected) {
      const old = [before, ...before.characters];
      for (const [j, c] of [f, ...f.characters].entries()) {
        if (split(old[j].tag).some((t) => venue.test(t) && !split(c.tag).includes(t))) return false;
        if (split(c.tag).some((t) => !split(old[j].tag).includes(t) && (venue.test(t) || pose.test(t))))
          return false;
        if (c.nl !== old[j].nl && (venue.test(c.nl) || pose.test(c.nl))) return false;
      }
    }
    if (!protectRelations(p, before, f) || contradiction(tape, before, f)) return false;
    if (!shotIssue(before, text) && shotIssue(f, text)) return false;
    if (candidateAt(tape, f).blocked && !candidateAt(tape, before).blocked) return false;
    for (const [i, c] of f.characters.entries()) {
      const prior = before.characters[i];
      if (excessForce(text, c.tag) && !excessForce(text, prior.tag)) return false;
      const added = split(c.tag).filter((t) => !split(prior.tag).includes(t));
      if (
        added.some((t) => /\b(?:pants|jeans|trousers)\b/i.test(t)) &&
        /\bshorts\b/.test(clean.characters[i].tag) &&
        !/长裤|牛仔裤|西裤/.test(text)
      )
        return false;
      if (
        added.some(
          (t) => /\b(?:bust|breasts?|hips|waist|curvy|slender|petite)\b/i.test(t) && !garmentLayer(t),
        ) &&
        !revisionRights(before.tag, prior.tag, f.tag, c.tag, 'body').fill
      )
        return false;
    }
    return true;
  };
  const [whole] = copyFrames([after]);
  if (ok(whole)) return { frame: whole, partial: false };
  let best = before;
  if (witnessesEnabled() && !formatReason(reason)) {
    // Lighting is independent of a rejected move, pose, or deleted endpoint.
    const light = /\b(?:warm|cool|dim|soft|yellow|amber) (?:lamp|lighting|lamplight|light)\b/i;
    const next = split(after.tag).filter((t) => light.test(t) && !split(before.tag).includes(t));
    if (next.length === 1) {
      const [lamp] = copyFrames([before]);
      replaceAtoms(lamp, light, next[0]);
      if (ok(lamp)) best = lamp;
    }
  }
  for (const part of ['scene', 'wardrobe', 'action'] as const) {
    const piece = part === 'wardrobe' ? clothingOnly(best, after) : fragment(best, after, part);
    if (piece && venueRejected && part === 'action') {
      const old = [best, ...best.characters];
      for (const [j, c] of [piece, ...piece.characters].entries())
        c.tag = split(c.tag)
          .filter((t) => !pose.test(t) || split(old[j].tag).includes(t))
          .join(', ');
    }
    if (!piece || JSON.stringify(piece) === JSON.stringify(best)) continue;
    // Never tear a rejected action or clothing description into a new sentence.
    if (
      part === 'scene' &&
      before.nl !== after.nl &&
      !/fist|clench|grab|pinch|shirt|coat|pants|dress|shorts/i.test(after.nl)
    )
      piece.nl = after.nl;
    if (ok(piece)) best = piece;
  }
  return best === before ? undefined : { frame: best, partial: true };
}

// Rollback is bounded to the caller's existing second local projection.
// When an environment/action change causes a new downstream conflict, try
// the independent clothing edit. Conversely, discard a failed garment edit
// without carrying its NL into a lighting-only correction.
export function independentRevision(
  tape: FloorEvidence,
  clean: ImageInsertion,
  before: ImageInsertion,
  proposed: ImageInsertion,
  conflicts: readonly FrameRisk[],
  failed: boolean,
) {
  if (!shotsEnabled()) return;
  const wardrobe = conflicts.some((r) => r.code === 'WARDROBE_CONFLICT');
  const part = wardrobe || failed ? fragment(before, proposed, 'scene') : clothingOnly(before, proposed);
  if (!part || JSON.stringify(part) === JSON.stringify(before)) return;
  const checked = reviewDomains(tape, clean, before, part);
  if (!checked || JSON.stringify(checked.frame) === JSON.stringify(before)) return;
  return { target: checked.frame, image: undoProjection(clean, before, checked.frame) };
}

function undoProjection(clean: ImageInsertion, b: ImageInsertion, a: ImageInsertion): ImageInsertion {
  return {
    ...a,
    tag: undoEcho(clean.tag, b.tag, a.tag),
    characters: a.characters.map((c, j) => ({
      ...c,
      tag: undoEcho(clean.characters[j].tag, b.characters[j].tag, c.tag),
      ...(nextEnabled() ? historyVeto(clean.characters[j].tag, b.characters[j].tag, c.tag) : {}),
    })),
  };
}

export function verifyLimits(channel?: { timeoutSec?: number; maxTokens?: number } | null) {
  return {
    timeoutSec: Math.min(channel?.timeoutSec || 180, 180),
    maxTokens: Math.min(channel?.maxTokens || 16384, 12288),
  };
}

export function vetFixes(
  tape: FloorEvidence,
  clean: ImageInsertion[],
  shown: ImageInsertion[],
  raw: string,
  allowed: ReadonlySet<number>,
  nlOn = true,
  lockedSize: Orientation | null = null,
) {
  const revised = copyFrames(shown),
    images = copyFrames(clean);
  const rows = (extractVerifierJson(raw) as { fixes?: unknown[] } | null)?.fixes;
  const reasons: Array<{ index: number; position: string; reason: string }> = [];
  const rejected = new Set<number>();
  const partial = new Set<number>();
  const reviews: ReturnType<typeof reviewDelta>[] = [];
  const targets = new Map<number, ImageInsertion>();
  if (Array.isArray(rows)) {
    const candidates = rows.filter(
      (r): r is Record<string, unknown> => !!r && typeof r === 'object' && !Array.isArray(r),
    );
    const fixes = candidates.filter((row) => {
      const i = row.index;
      if (typeof i !== 'number' || !Number.isInteger(i) || !allowed.has(i) || !shown[i]) return false;
      const cs = row.characters;
      if (
        candidates.filter((r) => r.index === i).length !== 1 ||
        (cs !== undefined &&
          (!Array.isArray(cs) ||
            cs.length !== shown[i].characters.length ||
            cs.some((c, j) => c?.name !== shown[i].characters[j].name))) ||
        /<\/?[a-z]/i.test(JSON.stringify(row))
      ) {
        rejected.add(i);
        return false;
      }
      return true;
    });
    const report = applyGroundingFixes(revised, JSON.stringify({ fixes }), nlOn, lockedSize, allowed);
    for (const reason of report.reasons) {
      const i = reason.index,
        b = shown[i],
        a = revised[i];
      if (nextEnabled()) {
        if (targets.size >= 8) {
          rejected.add(i);
          continue;
        }
        const point = tape.points[tape.index.get(b.position)!];
        if (point && witnessesEnabled()) {
          reviews.push(
            reviewDelta(
              i,
              b.position,
              b,
              a,
              reason.reason,
              inferBeat(point, b),
              inferBeat(point, a),
              witnessLoss(tape, b, a, reason.reason),
            ),
          );
        }
        if (shotsEnabled() && point) {
          const decision = reviewDomains(tape, clean[i], b, a, reason.reason);
          if (!decision) {
            rejected.add(i);
            continue;
          }
          if (decision.partial) partial.add(i);
          Object.assign(a, decision.frame);
        } else if (!point || !protectRelations(point, b, a)) {
          rejected.add(i);
          continue;
        }
        if (contradiction(tape, b, a)) {
          const independent = clothingOnly(b, a);
          if (!independent || contradiction(tape, b, independent)) {
            rejected.add(i);
            continue;
          }
          Object.assign(a, independent);
          partial.add(i);
        }
      }
      if (contradiction(tape, b, a)) {
        rejected.add(i);
        continue;
      }
      if (JSON.stringify(b) === JSON.stringify(a)) continue;
      images[i] = undoProjection(clean[i],b,a);
      if (JSON.stringify(images[i]) !== JSON.stringify(clean[i])) {
        reasons.push(reason);
        targets.set(i, a);
      }
    }
    for (const fix of fixes)
      if (!report.reasons.some((r) => r.index === fix.index)) rejected.add(Number(fix.index));
  }
  if (!nlOn)
    for (const f of images) {
      f.nl = '';
      for (const c of f.characters) c.nl = '';
    }
  return {
    images,
    reasons,
    rejected: [...rejected],
    appliedCount: reasons.length,
    targets,
    reviews,
    partial: [...partial],
  };
}

/** A dropped projected garment is a frame-scoped veto, not evidence of undressing. */
function historyVeto(clean: string, shown: string, fixed: string) {
  const veto = new Set<GarmentLayer>();
  for (const atom of split(shown)) {
    const layer = garmentLayer(atom);
    if (layer && !split(clean).includes(atom) && !split(fixed).some((t) => garmentLayer(t) === layer))
      veto.add(layer);
  }
  return veto.size ? { suppressHistory: [...veto] } : {};
}

/** Extract an independent clothing transaction without adopting new pose or prose. */
function clothingOnly(before: ImageInsertion, after: ImageInsertion) {
  const [draft] = copyFrames([before]);
  let changed = false;
  for (const [i, c] of draft.characters.entries()) {
    const old = split(c.tag),
      proposed = split(after.characters[i].tag);
    const allowed = (atom: string) => {
      const layer = garmentLayer(atom);
      return !!layer && revisionRights(before.tag, c.tag, after.tag, after.characters[i].tag, layer).fill;
    };
    const kept = old.filter((x) => !allowed(x) || proposed.includes(x));
    kept.push(...proposed.filter((x) => allowed(x) && !old.includes(x)));
    if (kept.length && kept.join(', ') !== old.join(', ')) {
      c.tag = kept.join(', ');
      changed = true;
    }
  }
  return changed ? draft : undefined;
}

function protectRelations(
  point: FloorEvidence['points'][number],
  before: ImageInsertion,
  after: ImageInsertion,
) {
  if (
    before.characters.length >= 3 &&
    /(?:black|red|blue|blond|dark|white)[ -]hair/i.test(before.nl) &&
    /pat.*head/i.test(before.nl) &&
    /(?:the|a) girl's head/i.test(after.nl) &&
    !/hair/i.test(after.nl)
  )
    return false;
  for (const [i, c] of before.characters.entries()) {
    const updated = after.characters[i];
    const beforeMask = buildMask(before.tag, c.tag);
    const afterMask = buildMask(after.tag, updated.tag);
    // Removing the occlusion itself must not let the next projection fill hidden traits.
    if (
      ['hair', 'face', 'iris', 'body', 'length'].some((key) => {
        const field = key as 'hair' | 'face' | 'iris' | 'body' | 'length';
        return !beforeMask[field] && afterMask[field];
      })
    )
      return false;
    for (const layer of beforeMask.exemptLayers) {
      if (afterMask.cells.get(layer)?.fill) return false;
    }
    const original = split(c.tag);
    for (const [story, word] of [
      [/摇摆/, /swaying/],
      [/推.{0,5}(?:音量|音响|推子)/, /fader|slider/],
      [/拉住|抓住/, /grabbing|holding another/],
      [/揉了揉|摸头/, /headpat/],
    ] as const) {
      if (!story.test(point.narrative) || word.test(updated.tag)) continue;
      const lost = original.filter((t) => word.test(t));
      if (lost.length) updated.tag += ', ' + lost.join(', ');
    }
  }
  return true;
}

export function newConflicts(before: readonly FrameRisk[], after: readonly FrameRisk[]) {
  return after.filter(
    (r) =>
      r.level === 2 &&
      !before.some(
        (x) =>
          x.index === r.index &&
          x.code === r.code &&
          (!nextEnabled() ||
            (x.position === r.position &&
              x.actor === r.actor &&
              x.edge === r.edge &&
              x.proof === r.proof &&
              x.level >= r.level)),
      ),
  );
}

// A repaired atom may be lost (or resurrected) when history is projected again.
// Verify only the requested edits. Other legitimate projection changes are independent.
export function failedRevisions(
  clean: ImageInsertion[],
  before: ImageInsertion[],
  targets: ReadonlyMap<number, ImageInsertion>,
  final: ImageInsertion[],
) {
  const failed = new Set<number>();
  if (!nextEnabled()) return failed;
  for (const [index, wanted] of targets) {
    const old = before[index],
      now = final[index];
    const lost = (draft: { tag: string; nl: string }, a: typeof draft, b: typeof draft, c: typeof draft) => {
      if (a.nl !== b.nl && b.nl !== c.nl) return true;
      const orig = new Set(split(a.tag)),
        target = new Set(split(b.tag)),
        result = new Set(split(c.tag));
      // A verifier need not echo immutable appearance supplied by the guard.
      const authored = new Set(split(draft.tag));
      return (
        [...orig].some((t) => (authored.has(t) || garmentLayer(t)) && !target.has(t) && result.has(t)) ||
        [...target].some((t) => !orig.has(t) && !result.has(t))
      );
    };
    if (
      !now ||
      lost(clean[index], old, wanted, now) ||
      wanted.characters.some(
        (c, j) =>
          !now.characters[j] || lost(clean[index].characters[j], old.characters[j], c, now.characters[j]),
      )
    )
      failed.add(index);
  }
  return failed;
}

// The same predicate is used before quota allocation, after projection and at dispatch.
function womenOnlyInVoice(f: ImageInsertion, text: string) {
  return (
    /(?:女声|她的声音|她的嗓音).{0,10}(?:话筒|听筒|电话|手机)|(?:电话|听筒|扬声器).{0,10}(?:传来|响起).{0,8}(?:女声|她的声音)/.test(
      text,
    ) &&
    !/镜头(?:切|转)|她(?:坐|站|走|接)/.test(text) &&
    !f.characters.some((c) => /\bgirl\b.*(?:holding|using) (?:a |the )?phone/i.test(c.tag))
  );
}
export function shotIssue(f: ImageInsertion, text: string, profiles: readonly CharTagEntry[] = []) {
  if (!shotsEnabled() || f.layout) return;
  const base = f.tag.toLowerCase().replaceAll('_', ' ');
  const canonical = new CharIdentityIndex(profiles);
  const actors = f.characters.map((c) => {
    const match = canonical.resolve(c.name);
    const entry = match.kind === 'bound' ? profiles.find((p) => p.name === match.name) : undefined;
    const tag = c.tag.toLowerCase().replaceAll('_', ' ').trim();
    const male = /(?:^|,\s*)(?:1?boy|man|male)\b/.test(tag);
    const female =
      !male &&
      match.kind !== 'ambiguous' &&
      !/boy|male\b/.test((entry?.fields.sex ?? '').replace('female', 'girl')) &&
      (/(?:^|,\s*)(?:1?girl|woman|female)\b/.test(tag) || /girl|female/.test(entry?.fields.sex ?? ''));
    return {
      tag,
      male,
      female,
      name: c.name,
      cues: [c.name, entry?.name, ...(entry?.aliases ?? [])].filter(Boolean),
    };
  });
  if (/\b(?:no humans|no people|empty landscape)\b/.test(base)) return 'SCENERY';
  if (
    /(?:只有|仅剩|只剩|全是|都是)(?:[一二两三四五六七八九十\d]+(?:名|个|位)?)?(?:男人|男生|男子|男性)|(?:男人|男生|男子)独自/.test(
      text,
    ) &&
    !/女孩|女生|女人|女子|她(?:也|在|走|跑|来到)/.test(text)
  )
    return 'MALE_ONLY';
  if (womenOnlyInVoice(f, text)) return 'REMOTE_ONLY';
  if (/\b\d+boys?\b/.test(base) && !/\b[1-9]\d*girls?\b/.test(base)) return 'MALE_ONLY';
  const women = actors.filter((a) => a.female);
  if (!women.length) {
    if (actors.length) return actors.some((a) => a.male) ? 'MALE_ONLY' : 'UNBOUND';
    if (!/\b(?:[1-9]\d*girls?|woman|female)\b/.test(base)) return 'SCENERY';
    // A count alone can be a hallucinated subject. In unstructured mode
    // require a local subject cue, not just a numeric count on scenery.
    if (!/她|女孩|女生|女子|女人|少女|女主|女士/.test(text) &&
        !profiles.some(p=>/girl|female/.test(p.fields.sex) &&
          [p.name,...(p.aliases??[])].some(n=>text.includes(n)))) return 'UNBOUND';
  }
  const framing = base + ' ' + f.nl.toLowerCase();
  if (
    women.length <= 1 &&
    /\b(?:girl|woman)\b.{0,20}\b(?:only |appears )?(?:in (?:a |the )?(?:photo|photograph|picture)|on (?:the )?(?:screen|phone screen)|voice only)\b/.test(
      framing,
    )
  )
    return 'REMOTE_ONLY';
  if (
    /\b(?:male|boy|man) (?:in (?:the )?)?foreground\b/.test(framing) &&
    /\b(?:girl|woman|female) (?:in (?:the )?)?background\b/.test(framing)
  )
    return 'DOMINATED';
  const remote =
    /提到|提及|谈论|电话(?:那头|里|中)|隔着电话|只听|未到场|没来|不在场|照片(?:上|中|里)|相片(?:中|里)|旧照|手机屏幕|翻看.{0,5}照片/.test(
      text,
    );
  const cutTo =
    /镜头(?:切|转)|另一端的.{0,10}(?:坐在|站在)|(?:她|女孩|女子|[^\s，。；]{1,6}).{0,8}(?:拿着|举着|握着|接起|接了|贴在耳边).{0,4}(?:电话|手机)/.test(
      text,
    );
  const leads = women.filter(
    (w) =>
      !/\b(?:offscreen|off screen|voice only|in (?:a |the )?(?:photograph|photo|picture)|on (?:the )?screen)\b/.test(w.tag) &&
      (!/\bpov hands?\b/.test(w.tag) ||
        (/\b(?:hands? only|hands? focus)\b/.test(base) &&
          /holding|grabbing|handing|passing|reaching/.test(w.tag) &&
          (/她.{0,6}(?:递|接|伸|拿|拦)/.test(text) || w.cues.some(n=>n&&text.includes(n))))),
  );
  const presentActionRe =
    /站|坐|看|走|握|举|跑|笑|跪|躺|趴|靠|贴|抱|吻|亲|舔|吮|摸|喘|哭|泪|红着脸|脸红|低头|抬头|转身|伸手|摇头|点头|咬|颤|抿|盯|望|掀|脱|穿|含着/;
  if (
    (women.length && !leads.length) ||
    (remote &&
      !cutTo &&
      !leads.some((w) =>
        text
          .split(/[，。；]/)
          .some(
            (s) =>
              (w.cues.some((n) => n && s.includes(n)) || s.includes('她')) &&
              !/电话(?:那头|里|中)|隔着电话|提到|提及|谈论|不在场|没来|未到场|照片(?:上|中|里)|相片(?:中|里)|旧照/.test(s) &&
              presentActionRe.test(s),
          ),
      ))
  )
    return 'REMOTE_ONLY';
  if (
    actors.some((a) => a.male && !/pov hands?|head out of frame/.test(a.tag)) &&
    (leads.every((a) => /\b(?:background|distant|far behind|tiny figure)\b/.test(a.tag)) ||
      (/\b(?:man|boy)\b.{0,24}\b(?:dominates|fills the frame|in (?:the )?foreground)\b/i.test(f.nl) &&
        /\b(?:girl|woman)\b.{0,32}\bbackground\b/i.test(f.nl)))
  )
    return 'DOMINATED';
  if (
    /七(?:个|名)?女孩.{0,16}(?:台上|舞台)/.test(text) &&
    /\b1girl\b/.test(base) &&
    !/bandmates|teammates|other girls/.test(base)
  )
    return 'GROUP_MISSING';
}

export function selectShots(
  images: ImageInsertion[],
  segments: readonly TargetSegment[],
  max: number,
  profiles: readonly CharTagEntry[] = [],
) {
  if (!shotsEnabled()) return images.slice(0, max);
  const byId = new Map(segments.map((s) => [s.id, s.text]));
  const points = witnessesEnabled() && images.length > max ? wardrobeScene(segments).points : [];
  const positions = new Map(segments.map((s, i) => [s.id, i]));
  const ranks = new Map(rankedTurns(segments).map((t) => [t.id, 4 + t.score]));
  const seen = new Set<string>();
  const valid = images.flatMap((f, i) => {
    const story = byId.get(f.position);
    if (story === undefined || shotIssue(f, story, profiles)) return [];
    let utility = 0;
    if (factsEnabled()) {
      if (witnessesEnabled()) {
        const n = positions.get(f.position)!;
        if (points[n] && adjacentActions(points, n, f, inferBeat(points[n], f)).length) utility -= 5;
        const shot = [f.tag, ...f.characters.map((c) => c.tag)].join(', ');
        if (/伏在.{0,6}肩|拍掉.{0,6}手|挡住.{0,6}嘴|握了握手/.test(story)) {
          if (/shoulder|wrist|clasp|shaking hands|finger.*lips/i.test(shot)) utility += 4;
          if (/eyes focus|foot focus|hands behind back/i.test(shot)) utility -= 4;
        }
      }
      if (/换鞋|提鞋|脚抬起/.test(story)) {
        const view = [f.tag, ...f.characters.map((c) => c.tag)].join(' ');
        if (/one foot raised|raising .*foot|lifting .*foot|standing on one leg/.test(view)) utility += 8;
        else if (/pov|hands only/.test(view)) utility -= 6;
      }
      if (
        /拉住|拉架/.test(story) &&
        /frightened|scared/.test(JSON.stringify(f)) &&
        !/惊|怕|吓/.test(story) &&
        !f.characters.some((c) => story.includes(c.name))
      )
        return [];
    }
    const score = utility + (ranks.get(f.position) ?? 0) - (seen.has(f.position) ? 3 : 0);
    seen.add(f.position);
    return [{ i, score }];
  });
  const keep = new Set(
    valid
      .sort((a, b) => b.score - a.score || a.i - b.i)
      .slice(0, max)
      .map((x) => x.i),
  );
  return images.filter((_, i) => keep.has(i));
}

const exterior = /\b(?:outdoors?|outside|alley(?:way)?|on the street)\b/i;
const interior = /\b(?:indoors?|inside|restaurant interior|hotel lobby)\b/i;
const pose = /\b(?:seated|sitting|at (?:the |a )?table|in (?:the |a )?chair)\b/i;
const venue = /\b(?:indoors?|outdoors?|inside|outside|alley(?:way)?|restaurant|korean bbq|hotel lobby)\b/i;
function fractured(before: ImageInsertion, f: ImageInsertion) {
  if ((exterior.test(f.tag) && interior.test(f.nl)) || (interior.test(f.tag) && exterior.test(f.nl)))
    return true;
  const old = [before, ...before.characters],
    next = [f, ...f.characters];
  const residual = [
    /pointing (?:at|to) (?:her |his |own )*nose/i,
    /clenched fists?|fists? clenched/i,
    /shaking hands|handshake/i,
  ];
  for (const re of residual) {
    if (
      old.some((c) => re.test(c.tag)) &&
      !next.some((c) => re.test(c.tag)) &&
      next.some((c) => re.test(c.nl))
    )
      return true;
  }
  return false;
}

// Only the same actor's single definite phrase can be synchronized.
export function finalizeProjection(f: ImageInsertion) {
  if (!factsEnabled() || f.layout) return;
  projectCrop(f);
  for (const c of f.characters) {
    const fields = f.characters.length === 1 ? [c, f] : [c];
    for (const field of fields) {
      if (!field.nl || /\b(?:another|someone|other|beside him|beside her|his and her)\b/i.test(field.nl))
        continue;
      for (const pattern of [
        witnessesEnabled()
          ? /\b(?:wrap robe|nightgown|bathrobe|wrapped towel)\b/gi
          : /\b(?:nightgown|bathrobe)\b/gi,
      ]) {
        const matches = c.tag.match(pattern),
          mention = field.nl.match(pattern);
        if (
          matches?.length === 1 &&
          mention?.length === 1 &&
          matches[0].toLowerCase() !== mention[0].toLowerCase()
        )
          field.nl = field.nl.replace(pattern, matches[0]);
      }
    }
  }
}

// Holding is a relation, not a permanent accessory. A single completed transfer
// can disown a prop but cannot introduce a body part hidden by the camera.
function projectPossession(tape: FloorEvidence, f: ImageInsertion, profiles: readonly CharTagEntry[]) {
  const snapshot = carryAtFrame(tape, f);
  if (!snapshot.props.length) return;
  const names = new CharIdentityIndex(profiles);
  const owner = (name: string) => {
    const r = names.resolve(name);
    return r.kind === 'bound' ? r.name : r.kind === 'ambiguous' ? '' : name;
  };
  for (const item of ['bag', 'cup', 'umbrella', 'phone']) {
    const items = snapshot.props.filter((x) => x.item === item);
    if (items.length !== 1 || items[0].status === 'shared') continue;
    const x = items[0];
    const word = item === 'bag' ? '(?:handbag|bag|purse)' : item;
    const action = new RegExp(
      '\\b(?:holding|clutching|carrying|receiving|gripping|passing|giving|grabbing) (?:a |the |an |her |his |one )?(?:\\w+ ){0,2}' +
        word +
        '\\b',
      'i',
    );
    const gone = ['broken', 'placed', 'hidden'].includes(x.status);
    if (!gone && !(x.status === 'held' && x.owner)) continue;
    const target = x.owner && owner(x.owner);
    for (const c of f.characters) {
      if (!owner(c.name)) continue;
      if (gone || (target && owner(c.name) !== target)) {
        if (action.test(c.tag)) replaceAtoms(c, action);
        if (action.test(c.nl) && !action.test(c.nl.replace(action, '')))
          c.nl = c.nl.replace(/,\s*(holding|clutching|carrying|receiving) [^,.]+(?=,|\.|$)/gi, (t) =>
            action.test(t) ? '' : t,
          );
      } else if (target && x.p === f.position) {
        if (item === 'bag' && /receiving (?:a |her )?(?:handbag|bag)/i.test(c.tag))
          c.tag = c.tag.replace(/receiving ((?:a |her )?(?:handbag|bag))/i, 'holding $1');
        if (
          item === 'cup' &&
          /cup on (?:the )?table/i.test(f.tag) &&
          /\b(?:full body|visible hands|upper body)\b/i.test(f.tag)
        ) {
          replaceAtoms(f, /cup on (?:the )?table/i);
          if (!action.test(c.tag)) replaceAtoms(c, neverAtom, 'holding cup');
        }
      }
    }
  }
}

type ViewChoice = 'observer' | 'partialPOV' | 'side' | 'overShoulder' | 'wide';
type AtomField = Pick<ImageInsertion, 'tag'>;
function replaceAtoms(field: AtomField, remove: RegExp, ...add: string[]) {
  const atoms = field.tag
    .split(',')
    .map((x) => x.trim())
    .filter((x) => x && !remove.test(x.replaceAll('_', ' ')));
  for (const x of add) if (x && !atoms.some((a) => a.toLowerCase() === x.toLowerCase())) atoms.push(x);
  field.tag = atoms.join(', ');
}
const neverAtom = /^$/;
const partialBody = /pov hands?|hands? only|head out of frame|partial (?:arm|body)/i;

/** Resolve only the selected beat. A visible endpoint is not an extra, fully dressed actor. */
export function projectContact(tape: FloorEvidence, f: ImageInsertion, prefix: string): ViewChoice {
  if (!witnessesEnabled() || f.layout) return 'observer';
  const i = tape.index.get(f.position);
  if (i === undefined || tape.points[i].away) return 'observer';
  const prev = tape.points[i - 1];
  const preceding =
    prev && !prev.away && prev.scope === tape.points[i].scope && !tape.points[i].day ? prev.narrative : '';
  const raw = prefix.replace(/[“「][^”」]*[”」]/g, '');
  const s = raw
    .split(/[。；，]/)
    .filter((x) => !/回想|提起|如果|仿佛|本以为|想象|建议|不曾|打算|正要|准备|差点|并未/.test(x))
    .join('，');
  if (/一物|不明飞物/.test(s) && !/烟盒/.test(s + preceding)) {
    for (const row of [f, ...f.characters]) {
      row.tag = row.tag.replace(/cigarette (?:case|box|pack)/gi, 'unidentified object');
      row.nl = row.nl.replace(/cigarette (?:case|box|pack)/gi, 'unidentified object');
    }
  }
  if (!s || /事后|已经松开|松开了|收回了?|拍完后|分开后|伸手未遂|没能碰|还没碰/.test(s)) return 'observer';
  const cast = f.characters;
  if (/人群|路人|人潮|观众/.test(s) && /\b(?:crowd|background people)\b/i.test(f.tag)) {
    for (const row of [f, ...cast]) replaceAtoms(row, /^solo$/i);
  }
  const women = cast.filter((c) => /\b(?:1girl|girl|woman|female)\b/i.test(c.tag));
  if (!women.length) return 'observer';
  const pov = /\bpov\b/i.test(f.tag);
  const partial = cast.filter((c) => partialBody.test(c.tag) && !women.includes(c));
  const solo = women.length === 1 && partial.length <= 1 && cast.length === 1 + partial.length;
  const all = [f, ...cast];
  const named = (text: string) => {
    const hits = cast.filter((c) => c.name && text.includes(c.name));
    return hits.length === 1 ? hits[0] : undefined;
  };
  let view: ViewChoice = 'observer';
  function endpoint(atom: string, mode: ViewChoice = 'partialPOV') {
    if (!solo) return;
    const side = mode === 'side' || mode === 'overShoulder';
    view = side ? mode : pov ? 'partialPOV' : 'observer';
    const clear = side
      ? /^(?:solo|pov|first person view|from above|high angle|looking down|straight-on)$/i
      : /^solo$/i;
    for (const row of all) {
      if (side && /\b(?:first.person (?:view|perspective)|viewer's|pov)\b/i.test(row.nl))
        row.nl = row.nl
          .replace(
            /\b(?:first.person (?:view|perspective)|pov)\b/gi,
            mode === 'side' ? 'Side view' : 'Over-the-shoulder view',
          )
          .replace(/\bviewer['’]s/gi, "her partner's");
      if (row.tag.split(',').some((t) => clear.test(t.trim()))) replaceAtoms(row, clear);
    }
    if (side) replaceAtoms(f, neverAtom, mode === 'side' ? 'from side' : 'over-the-shoulder', 'female focus');
    const dest = partial.length === 1 ? partial[0] : f;
    if (side && dest !== f) {
      // A partial profile is not a license to fill a second face.
      replaceAtoms(
        dest,
        /^(?:pov hand|head out of frame|hands? only|sleeve only)$/i,
        'partial profile at frame edge',
      );
    }
    if (/shoulder/.test(atom))
      dest.nl = dest.nl.replace(
        /(?:only (?:his |a )?sleeve|(?:his )?sleeve only)/gi,
        'shoulder at frame edge',
      );
    replaceAtoms(dest, /^(?:both (?:observer )?hands|two observer hands|pov hands?|hands only|solo)$/i, atom);
  }
  const woman = women[0];
  const focal = buildMask(f.tag, woman.tag);
  if (solo) {
    if (/挂断|挂了电话/.test(s) && !/再次拨|又接/.test(s))
      for (const row of all) {
        replaceAtoms(row, /phone (?:to|at|against) (?:her |his )?ear|on (?:the )?phone|talking on phone/i);
        row.nl = row.nl.replace(/,? (?:holding |with )(?:a |her )?phone (?:to|against) her ear\b/gi, '');
      }
    if (focal.face && /忍住.{0,6}泪/.test(s) && !/泪.{0,4}流下/.test(s)) {
      for (const row of all) {
        replaceAtoms(row, /^(?:tears|crying|tear trails?|streaming tears|tears rolling down cheeks)$/i);
        row.nl = row.nl.replace(
          /tears (?:streaming|rolling) down her (?:face|cheeks)/gi,
          'tears welling in her eyes',
        );
      }
      replaceAtoms(woman, neverAtom, 'holding back tears');
    }
    if (focal.face && /闭上眼|闭眼/.test(s) && !/睁开|睁眼/.test(s)) {
      replaceAtoms(woman, /eyes$|eye contact|looking at viewer/i, 'closed eyes');
    }
  }
  if (solo) {
    if (
      /伸.{0,3}手/.test(s) &&
      (pov || /伸出[左右]手|未握|未遂/.test(s)) &&
      !/握了握手|握住|握在一起/.test(s)
    ) {
      for (const row of all)
        replaceAtoms(row, /handshake|shaking hands|hands clasped|holding hands|grasping hands/i);
      const who = named(s.split('伸')[0]);
      if (who)
        replaceAtoms(
          who,
          neverAtom,
          /右手/.test(s) ? 'extending right hand' : 'outstretched hand',
          /握|问候|还好/.test(s) ? 'space between hands' : '',
        );
      else if (pov && /伸出右手/.test(s) && /问候|还好吗|握手/.test(s))
        replaceAtoms(f, neverAtom, 'outstretched right hand at frame edge', 'space between hands');
    } else if (
      /握了?握?手|握在一起|握住.{0,5}手/.test(s) &&
      !/未握|没握|没有握|不握|想握|拒绝|试图|幻想|似乎/.test(s)
    ) {
      endpoint("partner's hand clasping her hand at frame edge");
      replaceAtoms(woman, /^(?:bowing|nodding)$/i, 'shaking hands');
      replaceAtoms(f, /^(?:bowing|nodding)$/i);
    } else if (/拍掉|拍开|挡开/.test(s) && /手|腕/.test(s) && !/未遂|没能|没有|想要/.test(raw)) {
      endpoint(
        /腰/.test(s + preceding)
          ? "partner's wrist moving away from her waist"
          : "partner's wrist moving away",
      );
      replaceAtoms(woman, /pressing (?:toward|towards) viewer/i, 'swatting away his hand');
    } else if (
      /揉.{0,6}头|摸.{0,4}发顶/.test(s) &&
      named(s.split(/揉|摸/)[0]) !== woman &&
      (/他|对方|男/.test(s + preceding) || s.split(/揉|摸/).at(-1)?.includes(woman.name))
    ) {
      endpoint(/右手/.test(s) ? 'one right hand resting on her hair' : 'one hand resting on her hair');
    } else if (
      /挡住|按住|抵住|贴在/.test(s) &&
      /食指|手指|指尖/.test(s) &&
      /嘴|唇/.test(s) &&
      !/自己/.test(s) &&
      named(s.split(/竖|按|挡|抵|贴/)[0]) === woman
    ) {
      endpoint("partner's lip edge", pov ? 'side' : 'observer');
      for (const row of [woman, f]) {
        replaceAtoms(row, /^(?:finger to (?:her |own )?lips|shushing)$/i);
        row.nl = row.nl.replace(
          /(her (?:index )?finger (?:against|on|to|touching) )her (?:own )?lips/gi,
          "$1her partner's lips",
        );
      }
      replaceAtoms(woman, /finger to (?:her |own )?lips|shushing/i, "index finger touching partner's lips");
    } else if (/环.{0,6}颈|搂.{0,6}脖/.test(s) && /耳边|耳畔/.test(s)) {
      endpoint("partner's ear and shoulder at edge", pov ? 'overShoulder' : 'observer');
      replaceAtoms(woman, neverAtom, "leaning toward partner's ear");
    } else if (
      /点了点|轻触|戳了戳/.test(s) &&
      /脸|颊/.test(s) &&
      !/自己/.test(s) &&
      named(s.split(/点了点|轻触|戳了戳/)[0]) === woman
    ) {
      endpoint("partner's cheek at frame edge", pov ? 'side' : 'observer');
      replaceAtoms(woman, /^reaching out/i, "fingertip touching partner's cheek");
    } else if (
      /(?:拍|抚|按住).{0,6}(?:他的|对方的|我的)后?背/.test(s) &&
      !/拍完|收手|想要|打算|还没|虚晃/.test(s)
    ) {
      endpoint("partner's upper back at frame edge", pov ? 'overShoulder' : 'observer');
      replaceAtoms(woman, neverAtom, "hand on partner's upper back");
    } else if (/伏在.{0,5}肩|靠在.{0,5}肩/.test(s)) {
      endpoint("partner's shoulder at frame edge");
      replaceAtoms(woman, neverAtom, "resting against partner's shoulder");
      if (!/拍.{0,4}背/.test(s)) for (const row of all) replaceAtoms(row, /patting .*back/i);
    } else if (/前排/.test(preceding + s) && /竖起.{0,3}拇指/.test(s)) {
      endpoint(
        /舞台|台上/.test(s + preceding) || /stage/.test(f.tag)
          ? 'one foreground thumb up toward woman on stage'
          : 'one foreground thumb up toward woman',
      );
    }
  }
  const linked =
    /掐/.test(s) && /环住.{0,5}脖/.test(preceding) && !/松开|放开|放下/.test(s) ? preceding + '，' + s : s;
  for (const clause of linked.split(/[，。；]/)) {
    const pair = clause.match(/(.+?)(拉住|环住|掐了?|指着?|驾驶|横抱起?)(.+)/);
    if (pair) {
      const a = named(pair[1]),
        b = named(pair[3]);
      if (a && b && a !== b) {
        const relation =
          /拉/.test(pair[2]) && /臂/.test(pair[3])
            ? 'pulling arm'
            : /环/.test(pair[2]) && /脖|颈/.test(pair[3])
              ? 'arms around neck'
              : /掐/.test(pair[2])
                ? 'pinching'
                : /^指/.test(pair[2])
                  ? 'pointing at another'
                  : '';
        if (relation) {
          const clear =
            relation === 'pulling arm'
              ? /^(source|target)#(?:holding|pulling|grabbing).*?(?:wrist|arm)$|pinning down/i
              : neverAtom;
          replaceAtoms(a, clear, 'source#' + relation);
          replaceAtoms(b, clear, 'target#' + relation);
        }
        if (/横抱/.test(pair[2])) {
          replaceAtoms(
            a,
            neverAtom,
            /右手.{0,5}腿弯/.test(s) ? 'right hand supporting knees' : 'supporting knees',
            'other arm supporting back',
          );
          replaceAtoms(b, /floating|unsupported/i, 'being carried horizontally');
        }
      }
    }
    for (const c of cast) {
      if (!c.name || !clause.includes(c.name)) continue;
      const action = clause.slice(clause.indexOf(c.name) + c.name.length);
      if (/^撞到桌角/.test(action)) replaceAtoms(c, neverAtom, 'side against table corner');
      if (/^指.{0,3}自己.{0,3}鼻/.test(action)) replaceAtoms(c, neverAtom, 'pointing at own nose');
      if (/^驾驶|^开车/.test(action)) replaceAtoms(c, /passenger/i, 'driver', 'hands on steering wheel');
      if (/^(?:坐在?|在)?副驾/.test(action)) replaceAtoms(c, /driver|steering wheel/i, 'front passenger');
      if (/^(?:弯腰|俯身)/.test(action) && /拎鞋|提鞋/.test(action) && /一脚抬起|单脚/.test(action)) {
        replaceAtoms(f, /cowboy shot|upper body|close-up|feet out of frame/i, 'full body', 'feet in frame');
        replaceAtoms(
          c,
          /cowboy shot|upper body|close-up|feet out of frame/i,
          'bending forward',
          'holding one shoe',
          'one foot planted',
          'one foot raised',
        );
        view = 'wide';
      }
      if (/^[左右]手持刀/.test(action) && /另.{0,3}臂.{0,4}伤/.test(s)) {
        replaceAtoms(
          c,
          /aiming knife|pointing knife/i,
          action[0] === '左' ? 'knife in left hand' : 'knife in right hand',
          action[0] === '左' ? 'injured right arm' : 'injured left arm',
        );
      }
      if (/拳/.test(action) && /没敢砸|未落|没打中/.test(s)) {
        replaceAtoms(c, /hitting|punching|impact|striking/i, 'raised fist', 'gap before contact');
        replaceAtoms(f, /hitting|punching|impact|striking/i);
      }
    }
  }
  return view;
}

// Bit field only. No narrative is persisted. Compare against the original cutoff,
// never the later position a proposed edit would grant itself.
export function witnessLoss(tape: FloorEvidence, b: ImageInsertion, a: ImageInsertion, reason = '') {
  if (!witnessesEnabled()) return 0;
  const n = tape.index.get(b.position);
  if (n === undefined) return 0;
  const p = tape.points[n],
    text = beatSlice(p, b) ?? p.text;
  const local = tape.points
    .slice(Math.max(0, n - 8), n)
    .filter((q) => q.scope === p.scope && q.dayNumber === p.dayNumber)
    .map((q) => q.text.replace(/[“「][^”」]*[”」]/g, ''))
    .concat(text)
    .join(' ');
  const fields = (f: ImageInsertion) => [f, ...f.characters].map((x) => x.tag + ' ' + x.nl);
  const old = fields(b),
    fresh = fields(a);
  const prior = old.join(' '),
    next = fresh.join(' ');
  let loss = 0;
  if (formatReason(reason)) {
    const plain = (s: string) => s.replace(/[\s|，,._-]/g, '').toLowerCase();
    if (old.some((s, i) => plain(s) !== plain(fresh[i] ?? ''))) loss |= 1;
  }
  const required: readonly [RegExp, RegExp][] = [
    [/地上|落地|地面/, /\b(?:floor|ground)\b/i],
    [
      /颊.{0,4}擦|擦.{0,3}颊|蹭.{0,3}脸/,
      /cheek.{0,16}(?:touch|brush|graze|contact)|(?:touch|brush|graze).{0,15}cheek|cheek to cheek/i,
    ],
    [/俯身|弯腰/, /bend|stoop|leaning down/i],
    [/伏在.{0,6}肩/, /shoulder/i],
    [/握了?握?手/, /handshake|shaking hands|hand clasping/i],
    [/拍掉|拍开/, /swatting|wrist moving away/i],
    [/挡住.{0,5}嘴|按住.{0,5}唇/, /partner's lips?/i],
    [/掐/, /pinching/i],
    [/拉住.{0,4}臂/, /pulling arm|grabbing arm/i],
    [/闭上眼|闭眼/, /closed eyes|eyes closed/i],
    [/发言|斥责|质问|开口/, /speaking|scolding|questioning/i],
  ];
  for (const [cn, en] of required) {
    if (cn.test(text) && old.some((s, j) => en.test(s) && !en.test(fresh[j] ?? ''))) loss |= 2;
  }
  if (
    /弯腰|俯身/.test(text) &&
    /bending|stooping/i.test(prior) &&
    !/坐下|坐在/.test(text) &&
    /\bsitting\b/i.test(next) &&
    !/\bsitting\b/i.test(prior)
  )
    loss |= 2;
  if (
    (/地上|落地/.test(text) && /on (?:the )?table|tabletop/i.test(next) && !/table/i.test(prior)) ||
    (/等候室|候场|后台|登台/.test(local) &&
      !/办公室/.test(local) &&
      /\boffice\b/i.test(next) &&
      !/\boffice\b/i.test(prior)) ||
    (/床上/.test(text) && !/书桌/.test(text) && /\bdesk\b/i.test(next) && !/\bdesk\b/i.test(prior)) ||
    (/一物|不明物/.test(text) && !/烟盒/.test(local) && /cigarette (?:case|pack|box)/i.test(next))
  )
    loss |= 4;
  if (
    a.characters.length !== b.characters.length ||
    (/\bpov\b/i.test(b.tag) && !/\b1boy\b/i.test(prior) && /\b1boy\b/i.test(next))
  )
    loss |= 8;
  for (const [j, c] of b.characters.entries()) {
    const d = a.characters[j];
    if (!d) continue;
    const m = buildMask(b.tag, c.tag);
    const added = [
      ...split(d.tag).filter((x) => !split(c.tag).includes(x)),
      d.nl !== c.nl ? d.nl : '',
      a.nl !== b.nl ? a.nl : '',
      ...split(a.tag).filter((x) => !split(b.tag).includes(x)),
    ];
    for (const atom of added) {
      const layer = garmentLayer(atom);
      if (layer && (m.exemptLayers.has(layer) || m.modifiers.has(layer))) loss |= 16;
      if (m.exemptLayers.has('footwear') && /\b(?:barefoot|bare feet|boots|shoes)\b/i.test(atom)) loss |= 16;
      if (m.modifiers.size && /\b(?:underwear|innerwear|bra|undershirt|panties)\b/i.test(atom)) loss |= 16;
    }
    if (
      /戴着?墨镜/.test(text) &&
      !/取下|摘下|推到/.test(text) &&
      /sunglasses (?:on|at) (?:her |his )?forehead/i.test(fresh[j + 1] ?? '')
    )
      loss |= 16;
  }
  if (inferBeat(p, a) > inferBeat(p, b)) loss |= 32;
  return loss;
}
