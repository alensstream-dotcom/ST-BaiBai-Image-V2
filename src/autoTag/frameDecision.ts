import type { FrameRisk } from './storyConsistencyLint';
import { applyGroundingFixes, extractVerifierJson } from './groundingVerifier';
import { garmentLayer, type GarmentLayer } from './wardrobeLayers';
import { reconcileWardrobe, type WardrobePlanInput } from './wardrobePlan';
import type { Orientation } from '@/backends/size';
import type { ImagePlan, ImageInsertion } from './protocol';
import {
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
import { bindFrameCharacters, guardAppearance } from './appearanceGuard';
import { nonRealFrame } from './wardrobeScene';
import { revisionRights, buildMask, projectionPolicy, nextEnabled } from './visibilityMask';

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
  for (const [p, group] of groups) {
    const point = tape.points[tape.index.get(p)!];
    const profiles = profilesAt(options.profiles ?? [], options.ops ?? [], point.line, options.locked);
    const projected = activeProfiles(profiles, atPoint(tape, p));
    profilesByPosition.set(p, projected);
    for (const index of group) {
      const image = images[index];
      const earlier = beatSlice(point, image);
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
      const visible =
        nonRealFrame(image) || clean.world
          ? available
          : earlier
            ? activeProfiles(available, carryAtFrame(tape, image))
            : projected;
      profilesByFrame.set(index, visible);
      const bound = bindFrameCharacters(image.characters, visible);
      image.characters.forEach((actor, actorIndex) => {
        const entry = bound[actorIndex];
        if (!entry) return;
        const mask = buildMask(image.tag, actor.tag);
        if (!nextEnabled() && !mask.hair && !mask.face && !mask.iris) return;
        const after = guardAppearance(image.tag, actor.tag, entry);
        if (after !== actor.tag) appearance.push({ index, actorIndex, name: entry.name });
        actor.tag = after;
      });
    }
  }
  const delta = options.wardrobe
    ? reconcileWardrobe({ ...options.wardrobe, tape, plan: { ...clean, images } })
    : null;
  // A projected zone word must never seed its own history.
  for (const [p, group] of groups) {
    for (const i of group) {
      const facts = carryAtFrame(tape, clean.images[i]).facts;
      const f = images[i];
      if (clean.world || nonRealFrame(f)) continue;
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
            z.condition === 'tearTrail' ? z.value : z.value + ' ' + (z.site === 'hand' ? 'hands' : z.site);
          if (!c.tag.includes(word)) c.tag += ', ' + word;
        }
      }
    }
  }
  return { images, groups, profilesByPosition, profilesByFrame, appearance, delta };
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
    return nextEnabled() && p ? f.position + '/' + inferBeat(p, f) : f?.position;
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
  const next = split(revised).filter((t) => !echo.has(t));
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
      if (
        layer &&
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
      if (/clench|fist/.test(atom) && !/(握拳|攥紧)/.test(p.narrative)) return true;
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
        if (!point || !protectRelations(point, b, a)) {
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
      images[i] = {
        ...a,
        tag: undoEcho(clean[i].tag, b.tag, a.tag),
        characters: a.characters.map((c, j) => ({
          ...c,
          tag: undoEcho(clean[i].characters[j].tag, b.characters[j].tag, c.tag),
          ...(nextEnabled() ? historyVeto(clean[i].characters[j].tag, b.characters[j].tag, c.tag) : {}),
        })),
      };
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
