import { factsEnabled, witnessesEnabled } from './visibilityMask';
import type { LintHint } from './storyConsistencyLint';
import type { ActiveWardrobeEntry, WardrobeFloorDelta } from './wardrobe';
import {
  LAYER_ORDER, emptyWardrobe, layerTokens, mergeWardrobe, parseOutfit, staleWardrobe,
  type Condition, type Conditions, type GarmentLayer, type LayerStatus, type WardrobeState,
} from './wardrobeLayers';
import { invalidates } from './wardrobeScene';

type Attachment = { added: Condition[]; removed: Condition[] };
type LayerChange = Attachment & { layer: GarmentLayer; state: LayerStatus; previous?: LayerStatus | 'unknown' };
type OutfitChange = Attachment & { name: string; layers: LayerChange[] };
type Fix = { index: number; position: string; reason: string; nl: 'synced' | 'preserved' | 'off' };

type Stage = 'protocol' | 'scope' | 'profile' | 'wardrobe' | 'verify' | 'commit' | 'coverage';
export type DecisionCode = 'boundary' | 'away' | 'resume' | 'ambiguous' | 'filtered' | 'masked' | 'projected'
  | 'rejected' | 'applied' | 'deferred' | 'unresolved' | 'budget' | 'timeout' | 'saved' | 'stale' | 'pov' | 'discarded';
interface Trace {
  stage: Stage; code: DecisionCode; p?: string; index?: number; actorIndex?: number; proof?: string[];
}
export function traceDecision(report: ConsistencyDiagnostic, stage: Stage, code: DecisionCode,
  p?: string, index?: number, detail?: Pick<Trace, 'actorIndex' | 'proof'>) {
  const list = report.trace ??= [];
  if (list.length >= 48) {
    const over = report.overflow ??= {};
    over[stage] = (over[stage] ?? 0) + 1;
    return;
  }
  const valid = (s:string) => /^P[1-9]\d{0,7}$/.test(s);
  list.push({stage, code, p:p && valid(p) ? p : undefined, index,
    actorIndex: detail?.actorIndex, proof:detail?.proof?.filter(valid).slice(0,5)});
}
export type ShotStage = 'planned' | 'selected' | 'returned' | 'accepted' | 'reprojected' | 'saved';
export function recordShots(report: ConsistencyDiagnostic, stage: ShotStage, indices: readonly number[]) {
  const ids = [...new Set(indices.filter((i) => Number.isSafeInteger(i) && i >= 0))];
  (report.shots ??= { source: 'currentRun', schema: 1, stages: {} }).stages[stage] = {
    count: ids.length,
    frames: ids.slice(0, 32).map((i) => i + 1),
  };
}
export interface ConsistencyDiagnostic {
  facts?: FactDecision[];
  review?: ReviewDelta[];
  shots?: {
    source: 'currentRun';
    schema: 1;
    stages: Partial<Record<ShotStage, { count: number; frames: number[] }>>;
  };
  projection?: { changed: number; partial: number; blocked: number; pixel: 'unchecked' };
  runId?: number;
  trace?: Trace[];
  overflow?: Partial<Record<Stage, number>>;
  cutoff?: string;
  elapsedMs?: number;
  addedBytes?: number;
  risks?: Array<{
    index: number;
    position: string;
    code: import('./storyConsistencyLint').RiskCode;
    proof: string;
    resolved: boolean;
    origin?: 'draft' | 'projection';
    beat?: number;
    actorIndex?: number;
  }>;
  floor: number;
  mode: 'auto' | 'manual' | 'replace' | 'focus' | 'slot';
  saved: boolean;
  lintHints: LintHint[];
  appearance: { name: string; count: number }[];
  wardrobe: OutfitChange[];
  path: 'off' | 'L0' | 'L1' | 'L2';
  verificationFailed: boolean;
  reasons: Fix[];
  calls: { planning: number; verification: number; total: number };
}

/** 只允许短说明和姓名。可疑自由文本整字段丢弃，避免截断后仍暴露部分密钥。 */
const suspect = /(?:https?:|www\.|@|[<>{}\p{Cc}\p{Cf}]|(?:api[\s_-]*)?key\s*[:=]|api[\s_-]*key|authorization|bearer|password|token|secret|密钥|密码|sk[-_]|[a-z0-9_+=/-]{20,})/iu;
function safeName(raw: string, source: string) {
  const name = raw.trim();
  return !name || name.length > 24 || suspect.test(name.normalize('NFKC')) ||
    !/^[\p{L}\p{M}\d ·.'’_-]+$/u.test(name) || source.trim() === name ? '匿名角色' : name;
}
function safeReason(raw: string, source: string) {
  const value = raw.trim();
  if (!value || value.length > 72 || suspect.test(value.normalize('NFKC')) || /[「」“”"‘’]/.test(value)) {
    return '已隐藏原始说明';
  }
  const normalized = value.normalize('NFKC').replace(/\s/g, '').toLowerCase();
  if (source.includes(normalized) || source.split('\n').some(line => line.length >= 3 && normalized.includes(line))) {
    return '已隐藏原始说明';
  }
  // 原因中夹带正文时也整段隐藏。仅在应用过补丁的短句上比较。
  for (let i = 0; i + 8 <= normalized.length; i++) {
    if (source.includes(normalized.slice(i, i + 8))) return '已隐藏原始说明';
  }
  return value;
}

function attachments(before: Conditions, after: Conditions): Attachment {
  const keys = Object.keys({ ...before, ...after }) as Condition[];
  return {
    added: keys.filter(k => after[k] && !before[k]),
    removed: keys.filter(k => before[k] && !after[k]),
  };
}

/** 按层比较实际写入与当前分支前缀，包含跨日失效和连身装互斥产生的隐式变化。 */
export function wardrobeChanges(previous: readonly ActiveWardrobeEntry[], delta: WardrobeFloorDelta | null,
  source: string): OutfitChange[] {
  if (!delta) return [];
  const before = new Map(previous.map(item => [item.name, item.state]));
  const patches = new Map<string, WardrobeState>(delta.states ? Object.entries(delta.states) :
    Object.entries(delta.entries).map(([name, text]) => [name, parseOutfit(text, true)]));
  const changes: OutfitChange[] = [];
  const boundary = { day: delta.reset === 'day', publicScene: delta.reset === 'public' };
  const names = new Set(patches.keys());
  if (delta.reset) for (const [name, state] of before) if (invalidates(boundary, state)) names.add(name);
  for (const name of names) {
    const prev = before.get(name) ?? emptyWardrobe();
    const base = before.has(name) && invalidates(boundary, prev) ? staleWardrobe() : prev;
    const next = mergeWardrobe(base, patches.get(name) ?? emptyWardrobe());
    const layers: LayerChange[] = [];
    for (const layer of LAYER_ORDER) {
      const a = prev.layers[layer];
      const b = next.layers[layer];
      if (!b || a === b) continue;
      const diff = attachments(a?.conditions ?? {}, b.conditions);
      if (a?.state === b.state && !diff.added.length && !diff.removed.length &&
          layerTokens(a).join(', ') === layerTokens(b).join(', ')) continue;
      layers.push({ layer, state: b.state, ...(b.state === 'stale' ? { previous: a?.state ?? 'unknown' as const } : {}), ...diff });
    }
    const diff = attachments(prev.conditions, next.conditions);
    if (layers.length || diff.added.length || diff.removed.length) {
      changes.push({ name: safeName(name, source), layers, ...diff });
    }
  }
  return changes;
}

/** 每次 run 独占。只投影确定性字段，不持有原始 messages、标签、NL、模型返回或元数据。 */
export function createDiagnostic(floor: number, mode: ConsistencyDiagnostic['mode']): ConsistencyDiagnostic {
  return {
    floor, mode, saved: false, path: 'off', verificationFailed: false,
    lintHints: [], appearance: [], wardrobe: [], reasons: [],
    calls: { planning: 0, verification: 0, total: 0 },
  };
}

export function recordAppearance(report: ConsistencyDiagnostic, name: string, source: string) {
  const label = safeName(name, source);
  const hit = report.appearance.find(item => item.name === label);
  if (hit) hit.count++;
  else report.appearance.push({ name: label, count: 1 });
}

export function appliedReasons(fixes: Omit<Fix, 'nl'>[], before: readonly { nl: string }[],
  after: readonly { nl: string }[], nlOn: boolean, source: string): Fix[] {
  const story = source.normalize('NFKC').replace(/[^\S\n]/g, '').toLowerCase();
  return fixes.map(({ index, position, reason }) => ({
    index, position, reason: safeReason(reason, story),
    nl: !nlOn ? 'off' : before[index]?.nl === after[index]?.nl ? 'preserved' : 'synced',
  }));
}

type ObservedFrame = { tag: string; nl: string; characters: { name: string; tag: string; nl: string }[] };
type FactDecision = {
  index: number;
  stage: 'blocked' | 'permitted' | 'applied' | 'rejected' | 'local' | 'shadow';
  changed: string[];
  cameraChanged: boolean;
  codes?: string[];
};
export function recordFactDecision(
  report: ConsistencyDiagnostic,
  index: number,
  stage: FactDecision['stage'],
  before?: ObservedFrame,
  after?: ObservedFrame,
  codes: string[] = [],
) {
  if ((stage !== 'shadow' && !factsEnabled()) || (report.facts?.length ?? 0) >= 96) return;
  const changed: string[] = [];
  const camera = (v?: ObservedFrame) =>
    v?.tag
      .split(',')
      .map((t) => t.trim())
      .filter((t) => /^(pov|wide shot|upper body|close-up|cowboy shot|full body|medium shot)$/i.test(t))
      .sort()
      .join(',');
  if (before && after) {
    for (const k of ['tag', 'nl'] as const) {
      if (before[k] !== after[k]) changed.push(k === 'tag' ? 'baseTag' : 'baseNl');
      if (
        before.characters.length !== after.characters.length ||
        after.characters.some((c, i) => before.characters[i]?.[k] !== c[k])
      )
        changed.push(k === 'tag' ? 'actorTag' : 'actorNl');
    }
  }
  (report.facts ??= []).push({
    stage,
    index,
    changed,
    cameraChanged: camera(before) !== camera(after),
    codes: codes.filter((x) => /^[A-Z_]{2,32}$/.test(x)).slice(0, 12),
  });
}

type ReviewDelta = {
  index: number;
  p: number;
  originalBeat: number;
  proposedBeat: number;
  channelMask: number;
  pipes: number;
  formatting: boolean;
  lost: number;
  status: 'returned' | 'rejected' | 'accepted';
};
export const countCalls = (planning: number, verification: number) => ({
  planning,
  verification,
  total: planning + verification,
});

/** Strict numeric/enum allowlist. Never include prompt text, raw reasons or actor labels. */
export function reviewDelta(
  index: number,
  position: string,
  before: ObservedFrame,
  after: ObservedFrame,
  reason: string,
  originalBeat: number,
  proposedBeat: number,
  lost = 0,
): ReviewDelta {
  const parts = (v: ObservedFrame) => [
    v.tag,
    v.nl,
    JSON.stringify(v.characters.map((c) => [c.name, c.tag])),
    JSON.stringify(v.characters.map((c) => c.nl)),
  ];
  const a = parts(before),
    b = parts(after);
  return {
    index,
    p: /^P\d{1,8}$/.test(position) ? Number(position.slice(1)) : 0,
    originalBeat: originalBeat + 1,
    proposedBeat: proposedBeat + 1,
    channelMask: a.reduce((m, x, i) => (x === b[i] ? m : m | (1 << i)), 0),
    pipes: a.join('').split('|').length - 1,
    formatting: formatReason(reason),
    lost,
    status: 'returned',
  };
}
export function formatReason(reason: string) {
  return /断字|断裂词|断续|竖线|仅.{0,4}格式|清理格式|format(?:ting)? only/i.test(reason);
}
export function recordReview(summary: ConsistencyDiagnostic, row: ReviewDelta) {
  if (witnessesEnabled() && (summary.review?.length ?? 0) < 32) (summary.review ??= []).push(row);
}
