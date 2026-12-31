import type { ChatMsg } from '@/api/client';
import {
  createContentFilterError,
  detectContentFilter,
  detectSafetyRefusal,
  detectSoftRefusalPrefix,
  isSuspectedSilentZeroRefusal,
  isSuspectedSparseSoftRefusal,
} from '@/api/outerFilter';
import type { TargetSegment } from '@/autoTag/clean';
import { scanDirectorExemplars } from '@/autoTag/directorExemplarLibrary';
import { lintAndFixFrame, normalizeInteractionTag, type CharChange, type ImageInsertion, type ImagePlan } from '@/autoTag/protocol';
import { normalizeOrientation, type Orientation } from '@/backends/size';
import { FORBIDDEN_SUBTAG } from '@/st/imageTagRegex';
import { cleanVisualNl, composeFrameFromSnapshot, finalizeTranslatedCast, projectTranslatedCast } from './composer';
import { scrubVisualNl, scrubVisualTags } from '@/autoTag/visualEffects';
import { allowMaleOnly, evaluateShotPolicy, isRenderedMaleOnlyFrame } from './shotPolicy';
import { buildSingleCallMessages, buildStage1Messages, buildStage2Messages } from './prompts';
import { buildV3SegmentedStory, normalizeV3Anchor, resolveAnchor } from './segmenter';
import {
  isSharedTitleAlias, buildStage2Payload, CONDITION_SLOTS, groupShots, isVisualFragment, SLOTS, splitVisualTags, visualFragments, type V3StoryStore,
} from './storyStore';
import type {
  BodyPatchInput, IdentityUpdateInput, ShotSnapshot, SingleCallOutput, SingleVisualShot,
  SlotConditionMap, Stage1EventInput, Stage1Output, Stage1PromptOptions,
  Stage1ShotInput, Stage2ImageOutput, Stage2Output, V3SegmentedStory, WardrobeFrameDiagnostic,
  WardrobePatchInput, WardrobeWearState,
} from './types';

type Row = Record<string, unknown>;
function object(value: unknown, key: string): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(key + ' 必须是对象');
  return value as Row;
}

// 整段字符串作为一个 token 跳过，避免误删引号内的 ",}" 或把台词里的大括号当作边界。
function jsonSource(raw: string) {
  return raw.replace(/<think(?:ing)?\b[^>]*>[\s\S]*?<\/think(?:ing)?\s*>/gi, '')
    .replace(/"(?:[^"\\]|\\.)*"|,(?=\s*[}\]])/g, token => token === ',' ? '' : token);
}

function* boundaries(source: string) {
  let start = -1;
  let depth = 0;
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (!depth) {
      if (ch !== '{' && ch !== '[') continue;
      start = i;
    }
    if (quoted && ch === '\\') { i++; continue; }
    if (ch === '"') quoted = !quoted;
    if (quoted) continue;
    if (ch === '{' || ch === '[') depth++;
    else if (ch === '}' || ch === ']') depth--;
    else continue;
    yield { start, i, depth, ch };
  }
}

export function extractJsonObject(raw: string): Row {
  const source = jsonSource(raw);
  for (const { start, i, depth } of boundaries(source)) {
    if (depth) continue;
    let parsed: unknown;
    try { parsed = JSON.parse(source.slice(start, i + 1)); }
    catch { continue; }
    // 前言可能带 [1] 等序号。跳过完整数组，不能将它内部的对象认作顶层结果。
    if (!Array.isArray(parsed)) return object(parsed, 'V3 回复');
  }
  const blocked = detectContentFilter(raw);
  if (blocked) throw createContentFilterError(`上游内容审核拦截 (${blocked})`, raw);
  if (detectSafetyRefusal(raw)) {
    throw createContentFilterError('模型安全拒答（未输出分镜 JSON）', raw);
  }
  throw new Error('未找到有效的 V3 JSON 对象');
}

function rows(value: unknown, key: string): Row[] {
  if (!Array.isArray(value)) throw new Error(key + ' 必须是数组');
  return value.map((v, i) => object(v, `${key}[${i}]`));
}

const text = (v: unknown) => typeof v === 'string' ? v.trim() : '';
function list(v: unknown): string[] {
  return Array.isArray(v) ? v.map(text).filter(Boolean) : [];
}
function strings<K extends string>(input: Row, ...keys: K[]) {
  const result: Partial<Record<K, string>> = {};
  for (const key of keys) if (text(input[key])) result[key] = text(input[key]);
  return result;
}

function body(input: Row): BodyPatchInput {
  return {
    ...strings(input, 'hair', 'eyes', 'body', 'extra', 'timeline'),
    source: input.source === 'explicit' ? 'explicit' : 'inferred',
  };
}

function parseWear(v: unknown): WardrobeWearState | null | undefined {
  if (v === null) return null;
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const row = v as Row;
  const out: WardrobeWearState = {};
  if (row.outerClosure === 'open' || row.outerClosure === 'closed') out.outerClosure = row.outerClosure;
  if (row.outerPlacement === 'worn' || row.outerPlacement === 'draped'
    || row.outerPlacement === 'waist' || row.outerPlacement === 'held') {
    out.outerPlacement = row.outerPlacement;
  }
  if (row.sleeves === 'normal' || row.sleeves === 'rolled') out.sleeves = row.sleeves;
  if (row.collar === 'normal' || row.collar === 'open') out.collar = row.collar;
  return Object.keys(out).length ? out : undefined;
}

function parseSlotConditions(v: unknown): SlotConditionMap | null | undefined {
  if (v === null) return null;
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const row = v as Row;
  const out: SlotConditionMap = {};
  for (const slot of CONDITION_SLOTS) {
    if (!(slot in row)) continue;
    const raw = row[slot];
    if (raw === null) out[slot] = [];
    else if (Array.isArray(raw)) out[slot] = list(raw);
    else if (typeof raw === 'string') out[slot] = raw.trim() ? [raw.trim()] : [];
  }
  return Object.keys(out).length ? out : undefined;
}

function wardrobe(input: Row): WardrobePatchInput {
  const usePreset = text(input.usePreset);
  const rawMode = text(input.mode);
  const mode = rawMode || (usePreset ? 'use_preset' : 'patch');
  if (
    mode !== 'patch'
    && mode !== 'replace_all'
    && mode !== 'undress_all'
    && mode !== 'use_preset'
    && mode !== 'observe'
  ) {
    throw new Error('未知衣橱模式 ' + mode);
  }
  const patch: WardrobePatchInput = { mode };
  if (usePreset) patch.usePreset = usePreset;
  if (text(input.presetName)) patch.presetName = text(input.presetName);
  if (text(input.occasion)) patch.occasion = text(input.occasion);
  if (input.source === 'explicit' || input.source === 'inferred' || input.source === 'template') {
    patch.source = input.source;
  }
  const wear = parseWear(input.wear);
  if (wear !== undefined) patch.wear = wear;
  const slotConditions = parseSlotConditions(input.slotConditions);
  if (slotConditions !== undefined) patch.slotConditions = slotConditions;
  if (Array.isArray(input.addAccessory)) {
    const items = list(input.addAccessory);
    if (items.length) patch.addAccessory = items;
  }
  if (Array.isArray(input.removeAccessory)) {
    const items = list(input.removeAccessory);
    if (items.length) patch.removeAccessory = items;
  }
  for (const key of SLOTS) {
    if (input[key] === null || typeof input[key] === 'string') patch[key] = input[key];
  }
  if (input.state === null || Array.isArray(input.state)) patch.state = input.state === null ? null : list(input.state);
  if (input.clearState === true) patch.clearState = true;
  if (input.clearSlots) patch.clearSlots = list(input.clearSlots);
  return patch;
}

function patches<T>(value: unknown, normalize: (input: Row) => T): Record<string, T> | undefined {
  if (value == null) return;
  return Object.fromEntries(Object.entries(object(value, 'patch'))
    .map(([ref, patch]) => [ref.trim(), normalize(object(patch, ref))]));
}

export function parseStage1Output(raw: string): Stage1Output {
  const plan = parseStage1Object(extractJsonObject(raw));
  if (!plan.shots?.length && detectSoftRefusalPrefix(raw)) {
    throw createContentFilterError('模型软拒答（跳过分镜）', raw, 'SAFETY_REFUSAL');
  }
  return plan;
}

function parseStage1Object(data: Row): Stage1Output {
  if (!['events', 'shots', 'identityUpdates', 'world', 'sceneEnd'].some(key => data[key] != null)) {
    throw new Error('场记分镜缺失');
  }
  const { identityUpdates: updates = [], events: eventsRaw = [], shots: shotsRaw = [] } = data;
  const identityUpdates = rows(updates, 'identityUpdates').map((row): IdentityUpdateInput => {
    const person: IdentityUpdateInput = {
      ...strings(row, 'id', 'canonical', 'notes', 'worldId', 'timeline', 'eventId'), aliases: list(row.aliases),
    };
    if (!person.canonical && !person.id) throw new Error('角色缺少 canonical 或 id');
    if (row.gender === 'girl' || row.gender === 'boy' || row.gender === 'other') person.gender = row.gender;
    if (row.body != null) person.body = body(object(row.body, 'body'));
    return person;
  });
  const events = rows(eventsRaw, 'events').map((row): Stage1EventInput => ({
    ...strings(row, 'pos', 'world', 'type', 'location', 'timeOfDay', 'summary', 'evidence'),
    id: text(row.id), timeline: text(row.timeline) || 'present', actors: list(row.actors),
    bodyPatch: patches(row.bodyPatch, body), wardrobePatch: patches(row.wardrobePatch, wardrobe),
  }));
  const shots = rows(shotsRaw, 'shots').map((row): Stage1ShotInput => ({
    ...strings(row, 'pos', 'location', 'lighting', 'shotSize', 'action', 'evidence', 'viewer'),
    id: text(row.id), eventId: text(row.eventId), visible: list(row.visible),
    camera: row.camera === 'pov' ? 'pov' : 'third_person', size: normalizeOrientation(row.size),
  }));
  const groups = groupShots({ events, shots });
  for (const update of identityUpdates) {
    if (update.eventId && !groups.has(update.eventId)) throw new Error('外貌引用未知事件 ' + update.eventId);
  }
  return {
    world: strings(object(data.world ?? {}, 'world'), 'id', 'name', 'era', 'dressCode', 'summary'),
    sceneEnd: strings(object(data.sceneEnd ?? {}, 'sceneEnd'), 'location', 'timeOfDay', 'summary'),
    identityUpdates, events, shots,
  };
}

function content(value: unknown) {
  const clean = text(value).replace(/[\r\n]+/g, ' ');
  if (FORBIDDEN_SUBTAG.test(clean)) throw new Error('提示词不得嵌套图片标签');
  return clean;
}

// 仅恢复最后一个未闭合的顶层对象。记录 visual 直属镜头的结束位置，
// 不把 actors 内部的右花括号、台词或截断的最后一个镜头当成完整结果。
function recoverSingleCall(raw: string): Row {
  const source = jsonSource(raw);
  let root = -1, planEnd = -1, visualEnd = -1;
  for (const { start, i, depth, ch } of boundaries(source)) {
    if (depth === 0) {
      root = planEnd = visualEnd = -1;
    } else if (source[start] === '{') {
      root = start;
      if (depth === 2 && ch === '[' && /"visual"\s*:\s*$/.test(source.slice(start, i))) {
        visualEnd = i + 1;
      } else if (visualEnd >= 0 && depth === 2 && ch === '}') {
        visualEnd = i + 1;
      } else if (depth === 1 && (ch === ']' || ch === '}')) {
        planEnd = i + 1;
      }
    }
  }
  if (root < 0) {
    const blocked = detectContentFilter(raw);
    if (blocked) throw createContentFilterError(`上游内容审核拦截 (${blocked})`, raw);
    if (detectSafetyRefusal(raw)) {
      throw createContentFilterError('模型安全拒答（未输出分镜 JSON）', raw, 'SAFETY_REFUSAL');
    }
    const snippet = raw.replace(/\s+/g, ' ').trim().slice(0, 60);
    throw new Error(snippet ? `模型未返回有效 JSON（${snippet}）` : '模型未返回有效 JSON');
  }
  if (planEnd < 0) throw new Error('单次分工计划不完整');
  // 只闭合容器，计划和每一条完整镜头仍须通过 JSON.parse 和正常协议校验。
  const prefix = visualEnd >= 0 ? source.slice(root, visualEnd) + ']}' : source.slice(root, planEnd) + '}';
  const data = object(JSON.parse(prefix), '单次分工');
  if (!Array.isArray(data.events) || !Array.isArray(data.shots)) throw new Error('单次分工计划不完整');
  return data;
}

function tagList(value: unknown, key: string): string[] {
  if (!Array.isArray(value) || value.some(v => typeof v !== 'string')) throw new Error(key + ' 必须是字符串数组');
  return value.map(content).filter(Boolean);
}

export function parseSingleCallOutput(raw: string): SingleCallOutput {
  let data: Row;
  try { data = extractJsonObject(raw); }
  catch { data = recoverSingleCall(raw); }
  const plan = parseStage1Object(data);
  if (!plan.shots?.length && detectSoftRefusalPrefix(raw)) {
    throw createContentFilterError('模型软拒答（跳过分镜）', raw, 'SAFETY_REFUSAL');
  }
  const visual = rows(data.visual === undefined ? [] : data.visual, 'visual').map((row): SingleVisualShot => {
    const shotId = text(row.shotId);
    if (!shotId) throw new Error('visual 缺少 shotId');
    const scene = tagList(row.scene, 'visual.scene');
    const actors = rows(row.actors, 'visual.actors').map(actor => {
      const ref = content(actor.ref);
      if (!ref) throw new Error('visual.actors 缺少 ref');
      return { ref, motion: tagList(actor.motion, 'visual.actors.motion'), nl: content(actor.nl) };
    });
    const negative = row.negative === undefined ? [] : tagList(row.negative, 'visual.negative');
    return { shotId, scene, actors, nl: content(row.nl), negative };
  });
  return { ...plan, visual };
}

export function parseStage2Output(raw: string): Stage2Output {
  const data = extractJsonObject(raw);
  const images = rows(data.images, 'images').map((row, i): Stage2ImageOutput => {
    const tag = content(row.tag ?? row.prompt);
    if (!tag) throw new Error(`images[${i}].tag 不能为空`);
    const characters = rows(row.characters ?? [], 'characters').slice(0, 32).map(c => ({
      name: content(c.name), tag: content(c.tag ?? c.prompt), nl: content(c.nl),
    })).filter(c => c.name && c.tag);
    return {
      shotId: text(row.shotId), position: text(row.position ?? row.pos),
      size: text(row.size) ? normalizeOrientation(row.size) : undefined,
      tag, nl: content(row.nl), negative: content(row.negative), characters,
    };
  });
  return { images };
}

export interface V3FloorPipelineParams extends Omit<Stage1PromptOptions, 'memoryBlock' | 'formattedStory'> {
  floor: number;
  swipe: number;
  segments: readonly TargetSegment[];
  storeBefore: V3StoryStore;
  nlOn: boolean;
  lockedSize: Orientation | null;
  protagonistName?: string;
  /** 可选自定义 V3 单次分工系统提示词（留空回落内置默认）。 */
  singleSystemPrompt?: string;
  /** 可选自定义 V3 第二棒系统提示词（留空回落内置默认）。 */
  stage2SystemPrompt?: string;
  /** 可选自定义导演范例库文本（留空使用内置 89 套默认库）。 */
  customDirectorExemplarsText?: string;
  /** 兼容旧调用方。V3 不使用 V2 的失败重试次数。 */
  retries?: number;
  /** 仅供显式测试旧补翻行为，生产路径关闭。 */
  allowMissingRetry?: boolean;
  signal?: AbortSignal;
  callLlm: (messages: ChatMsg[], label: string, validate: (raw: string) => void) => Promise<string | void>;
}

const MAX_MISSING_REQUESTS = 4;

function alignImages(shots: ShotSnapshot[], images: Stage2ImageOutput[], found: Map<string, Stage2ImageOutput>) {
  const pending = new Map(shots.map(s => [s.shotId, s]));
  function take(id: string, image: Stage2ImageOutput) {
    if (pending.delete(id)) found.set(id, image);
  }
  // 优先占位显式 ID。未知或重复 ID 不能顶替缺失镜头。
  for (const image of images) if (image.shotId) take(image.shotId, image);
  const anonymous = images.map((image, i) => ({ image, i })).filter(({ image }) => !image.shotId);
  // 先对齐句级锚点，再匹配只报段号的帧，最后才使用本批次下标。
  const remaining = new Set(anonymous);
  for (const paragraphOnly of [false, true]) {
    const key = (pos?: string) => paragraphOnly ? normalizeV3Anchor(pos)?.split('.')[0] : normalizeV3Anchor(pos);
    for (const item of remaining) {
      const pos = key(item.image.position);
      const match = pos && [...pending.values()].find(s => key(s.pos) === pos);
      if (!match) continue;
      take(match.shotId, item.image);
      remaining.delete(item);
    }
  }
  for (const { i, image } of remaining) {
    const id = shots[i]?.shotId;
    const target = pending.has(id) ? id : pending.keys().next().value;
    if (target) take(target, image);
  }
}

async function requestOnce<T>(
  { floor, signal, callLlm }: V3FloorPipelineParams,
  messages: ChatMsg[],
  stage: string,
  parse: ((raw: string) => T) & { consumeFallback?: () => T | null },
): Promise<T> {
  signal?.throwIfAborted();
  let result: T | undefined;
  try {
    const raw = await callLlm(messages, `自动 tag · ${stage}(第 ${floor} 楼)`, value => { result = parse(value); });
    signal?.throwIfAborted();
    if (result !== undefined) return result;
    if (typeof raw === 'string') return parse(raw);
    const fallback = parse.consumeFallback?.();
    if (fallback !== null && fallback !== undefined) return fallback;
    throw new Error(stage + '未返回有效内容');
  } catch (error) {
    if (!signal?.aborted && !(error instanceof Error && error.name === 'AbortError')) {
      const fallback = parse.consumeFallback?.();
      if (fallback !== null && fallback !== undefined) return fallback;
    }
    throw error;
  }
}

function prepareFloor(params: V3FloorPipelineParams) {
  const {
    segments, storeBefore, minShots, maxShots, usePreset, jailbreakPrompt, stage1SystemPrompt,
    bookMemoryText, userNote, taskMode = 'whole', taskHint,
  } = params;
  const segmented = buildV3SegmentedStory(segments);
  const memoryBlock = storeBefore.buildStage1Memory(undefined, segmented.formattedText, params.floor);
  const appearanceGuideText = storeBefore.buildAppearanceGuide(undefined, segmented.formattedText);
  const wardrobeGuideText = storeBefore.buildWardrobeGuide(undefined, segmented.formattedText, params.floor);
  const prompt = {
    memoryBlock, appearanceGuideText, wardrobeGuideText, formattedStory: segmented.formattedText, minShots, maxShots, usePreset,
    jailbreakPrompt, stage1SystemPrompt, bookMemoryText, userNote, taskMode, taskHint,
  };
  return { segmented, prompt };
}

function applyPlan(
  { storeBefore, floor, protagonistName, taskMode = 'whole', userNote, maxShots }: V3FloorPipelineParams,
  stage1: Stage1Output, segmented: V3SegmentedStory,
) {
  const nextStore = storeBefore.clone();
  const delta = nextStore.applyStage1Delta(floor, stage1, { protagonistName });
  const { worldId } = delta;
  const skippedMaleOnly: string[] = [];
  const shots = delta.shotSnapshots.filter(shot => {
    if (shot.timeline !== 'present' && taskMode === 'whole') return false;
    const policy = evaluateShotPolicy(shot, { taskMode, userNote });
    if (policy.skip) skippedMaleOnly.push(shot.shotId);
    return !policy.skip;
  }).slice(0, Math.max(0, maxShots));
  const stats = {
    stage1Calls: 1, stage2Calls: 0, missingRetries: 0, planned: shots.length,
    missingShotIds: [] as string[], exemplarIds: [] as string[],
    ...(skippedMaleOnly.length ? { skippedMaleOnly } : {}),
  };

  // 旧角色库只接收本楼获准写入的固定外貌，不回放梦境，也不把衣橱写成永久特征。
  const changes: CharChange[] = [];
  for (const update of delta.bodyUpdates) {
    const person = nextStore.identities.get(update.id);
    const body = nextStore.bodies.get(update.id + '@' + update.worldId);
    if (!person || !body) continue;
    const { hair, eyes, body: figure, extra } = body;
    if (!hair && !eyes && !figure && !extra) continue;
    const sex = person.gender === 'other' ? '' : '1' + person.gender;
    const { paragraphId, sourceLine } = resolveAnchor(update.pos, segmented);
    changes.push({
      name: person.canonical, field: 'new', value: JSON.stringify({ sex, hair, eyes, body: figure, extra }),
      reason: 'V3 场记固定外貌', position: paragraphId, sourceLine,
    });
  }
  const plan: ImagePlan = { images: [], changes };
  const wardrobeDiagnostics: WardrobeFrameDiagnostic[] = [];
  const result = { plan, nextStore, worldId, stats, wardrobeDiagnostics };
  return { result, shots, resolveRef: delta.resolveRef };
}

function validatedPlan<T extends Stage1Output>(
  parse: (raw: string) => T,
  storyText: string,
  params: V3FloorPipelineParams,
  segmented: V3SegmentedStory,
) {
  let rejectedOnce = false;
  let sparseFallback: ({ output: T } & ReturnType<typeof applyPlan>) | null = null;
  const hasZhNarrative = (parsed: Stage1Output) =>
    /[\u4e00-\u9fff]/.test(
      [
        parsed.sceneEnd?.summary ?? '',
        ...(parsed.events ?? []).map(e => e.summary ?? ''),
        ...(parsed.shots ?? []).map(s => s.action ?? ''),
      ].join(' '),
    );
  const paragraphCount = Math.max(
    params.segments.length,
    new Set(segmented.anchors.map(a => a.paragraphId)).size,
  );
  const parsePlan = Object.assign(
    (raw: string) => {
      const parsed = parse(raw);
      // 每次校验从原存档克隆，补投不会提交前一次的事件。用同一次 ID 归并结果确认性别。
      const applied = applyPlan(params, parsed, segmented);
      const present = (parsed.events ?? []).filter(e => (e.timeline ?? 'present') === 'present');
      const allMale = !parsed.shots?.length && !allowMaleOnly(params) && present.every(event => {
        const refs = [...(event.actors ?? []), ...Object.keys(event.bodyPatch ?? {}), ...Object.keys(event.wardrobePatch ?? {})];
        return refs.length > 0 && refs.every(ref =>
          applied.result.nextStore.identities.get(applied.resolveRef(ref))?.gender === 'boy');
      });
      const current = { output: parsed, ...applied };
      if (!rejectedOnce && isSuspectedSilentZeroRefusal({
        storyLength: storyText.length,
        maxShots: params.maxShots,
        eventsCount: present.length,
        shotsCount: (parsed.shots ?? []).length,
        hasFemaleCandidate: !allMale,
      })) {
        rejectedOnce = true;
        throw createContentFilterError('模型静默跳过分镜（疑似软拒答）', raw, 'SILENT_ZERO');
      }
      if (!rejectedOnce && isSuspectedSparseSoftRefusal({
        storyText,
        paragraphCount,
        maxShots: params.maxShots,
        shotsCount: applied.shots.length,
        taskMode: params.taskMode,
        hasFemaleCandidate: !allMale,
        allEnglishFallback: !hasZhNarrative(parsed),
      })) {
        rejectedOnce = true;
        sparseFallback = current;
        throw createContentFilterError('长楼高光仅产出 1 镜（疑似软回避/敷衍漏镜）', raw, 'SILENT_SPARSE');
      }
      if (sparseFallback) {
        const prev = sparseFallback;
        sparseFallback = null;
        const betterCount = current.shots.length > prev.shots.length;
        const repairedZh = current.shots.length === prev.shots.length && !hasZhNarrative(prev.output) && hasZhNarrative(current.output);
        return betterCount || repairedZh ? current : prev;
      }
      return current;
    },
    {
      consumeFallback: () => {
        const prev = sparseFallback;
        sparseFallback = null;
        return prev;
      },
    },
  );
  return parsePlan;
}

export function resolveProtagonistId(identities: V3StoryStore['identities'], name = '') {
  const normalize = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  const requested = normalize(name);
  const kinship = /^(?:我|他|她)?(?:父亲|父親|爸爸?|老爸|爹爹?|母亲|母親|妈妈?|老妈|兄长|兄弟|哥哥?|弟弟?|姐姐?|妹妹?|叔叔?|伯伯?|爷爷|奶奶|丈夫|老公|儿子|女儿|舅舅?|姑姑?|阿姨|公公|婆婆|外公|外婆|大哥|大伯|堂兄|表哥|姐夫|岳父|继父|养父|父母)$/;
  const englishKinship = /^(?:(?:my|his|her|older|younger|big|little|step|grand) ?)*(?:father|dad|daddy|mother|mom|brother|sister|uncle|aunt|son|daughter|husband|wife|grandpa|grandma|cousin|nephew|niece)$/;
  const named = requested && !isSharedTitleAlias(requested) && !kinship.test(requested) && !englishKinship.test(requested);
  const matches = [...identities.values()].filter(person =>
    [person.canonical, ...person.aliases].map(normalize).some(alias =>
      /^(?:我|主角|主人公|男主|user)$/.test(alias) || (named && alias === requested)));
  return matches.length === 1 ? matches[0].id : undefined;
}

export async function runV3SingleCallPipeline(params: V3FloorPipelineParams) {
  const { segments, nlOn, lockedSize, singleSystemPrompt, customDirectorExemplarsText } = params;
  const { segmented, prompt } = prepareFloor(params);
  const targetStoryText = segments.map(s => s.text).join('\n');
  const exemplars = scanDirectorExemplars({
    targetStoryText,
    nlOn,
    lockedSize,
    maxExemplars: 3,
    ...(customDirectorExemplarsText?.trim() ? { customLibraryText: customDirectorExemplarsText } : {}),
  });
  const messages = buildSingleCallMessages({
    ...prompt,
    ...(singleSystemPrompt?.trim() ? { singleSystemPrompt } : {}),
    directorExemplarsText: exemplars.text,
    nlOn,
    lockedSize,
  });
  const parse = validatedPlan(parseSingleCallOutput, targetStoryText, params, segmented);
  const { output, result, shots, resolveRef } = await requestOnce(params, messages, 'V3单次分工', parse);
  result.stats.exemplarIds = exemplars.matchedIds;
  const protagonistId = resolveProtagonistId(result.nextStore.identities, params.protagonistName);
  const visualByShotId = new Map<string, SingleVisualShot>();
  for (const visual of output.visual ?? []) {
    if (!visualByShotId.has(visual.shotId)) visualByShotId.set(visual.shotId, visual);
  }
  for (const shot of shots) {
    const visual = visualByShotId.get(shot.shotId);
    if (!visual) result.stats.missingShotIds.push(shot.shotId);
    else {
      const frame = composeFrameFromSnapshot(shot, visual, {
        nlOn, lockedSize, resolveRef, segmented,
        protagonistId, renderHairAnchors: true, identityFor: id => result.nextStore.identities.get(id),
        onDiagnostic: diag => result.wardrobeDiagnostics.push(diag),
      });
      if (isRenderedMaleOnlyFrame(frame, params)) (result.stats.skippedMaleOnly ??= []).push(shot.shotId);
      else result.plan.images.push(frame);
    }
  }
  return result;
}

export async function runV3FloorPipeline(params: V3FloorPipelineParams) {
  const {
    segments, usePreset, jailbreakPrompt, stage2SystemPrompt, customDirectorExemplarsText,
    nlOn, lockedSize, signal, allowMissingRetry = false,
  } = params;
  const { segmented, prompt } = prepareFloor(params);
  const floorStoryText = segments.map(s => s.text).join('\n');
  const parseStage1 = validatedPlan(parseStage1Output, floorStoryText, params, segmented);
  const { result, shots, resolveRef } = await requestOnce(params, buildStage1Messages(prompt), '场记分镜', parseStage1);
  const protagonistId = resolveProtagonistId(result.nextStore.identities, params.protagonistName);
  const { stats, plan } = result;
  if (!shots.length) return result;

  const targetStoryText = shots.map(s => [s.action, s.evidence].filter(Boolean).join('\n')).join('\n');
  const exemplars = scanDirectorExemplars({
    targetStoryText,
    nlOn,
    lockedSize,
    maxExemplars: 3,
    ...(customDirectorExemplarsText?.trim() ? { customLibraryText: customDirectorExemplarsText } : {}),
  });
  stats.exemplarIds = exemplars.matchedIds;
  const found = new Map<string, Stage2ImageOutput>();
  const translate = async (batch: ShotSnapshot[], isRetryMissing: boolean) => {
    const messages = buildStage2Messages({
      snapshots: buildStage2Payload(batch, segmented), usePreset, jailbreakPrompt,
      ...(stage2SystemPrompt?.trim() ? { stage2SystemPrompt } : {}),
      directorExemplarsText: exemplars.text,
      nlOn, lockedSize, isRetryMissing,
    });
    try {
      stats.stage2Calls++;
      if (isRetryMissing) stats.missingRetries++;
      const { images } = await requestOnce(params, messages, isRetryMissing ? '缺帧补翻' : '视觉翻译', parseStage2Output);
      alignImages(batch, images, found);
    } catch (error) {
      // 补翻异常保留已译帧，取消则整体退出。每个补翻请求均计入上限。
      if (!isRetryMissing || signal?.aborted || (error instanceof Error && error.name === 'AbortError')) throw error;
    }
  };
  await translate(shots, false);
  const missing = shots.filter(s => !found.has(s.shotId));
  if (allowMissingRetry && missing.length && !signal?.aborted) {
    await translate(missing, true);
    if (missing.length > 1) {
      for (const shot of missing) {
        if (stats.missingRetries >= MAX_MISSING_REQUESTS) break;
        if (!found.has(shot.shotId)) await translate([shot], true);
      }
    }
  }

  signal?.throwIfAborted();
  for (const shot of shots) {
    const image = found.get(shot.shotId);
    if (!image) {
      stats.missingShotIds.push(shot.shotId);
      continue;
    }
    const removedEffects: string[] = [];
    const removedInvalidInteractions: string[] = [];
    const viewerId = shot.camera === 'pov' ? shot.viewerId : undefined;
    const positive = (value: string, scene = false) => visualFragments(scrubVisualTags(value, removedEffects, scene)).flatMap(tag => {
      const normalized = normalizeInteractionTag(tag);
      if (normalized === undefined && !removedInvalidInteractions.includes(tag)) removedInvalidInteractions.push(tag);
      return normalized && isVisualFragment(normalized) ? [normalized] : [];
    }).join(', ');
    const nl = (value = '') => nlOn ? cleanVisualNl(scrubVisualNl(value, removedEffects)) : '';
    const chars = (image.characters ?? []).map(c => ({ ...c, tag: positive(c.tag), nl: nl(c.nl) }));
    const baseNl = nl(image.nl);
    const projected = projectTranslatedCast(shot, positive(image.tag, true), chars, resolveRef, segmented, baseNl, protagonistId);
    removedInvalidInteractions.push(...projected.removedInvalidInteractions.filter(tag => !removedInvalidInteractions.includes(tag)));
    const size = lockedSize ?? image.size ?? shot.size;
    const fixed = lintAndFixFrame(projected.base, baseNl, projected.characters, size, {
      viewerId, removedEffects, removedInvalidInteractions,
    });
    const final = finalizeTranslatedCast(fixed, shot, resolveRef, id => result.nextStore.identities.get(id), projected.framing);
    const { paragraphId, sourceLine } = resolveAnchor(shot.pos || image.position, segmented);
    const { repairs } = projected;
    if (removedEffects.length || viewerId || removedInvalidInteractions.length || final.count || Object.keys(repairs).length) result.wardrobeDiagnostics.push({
      shotId: shot.shotId, sourceLine, framing: final.framing, backView: /\bfrom behind\b/i.test(fixed.tag),
      removedSceneConflicts: [], removedBaseNlConflicts: [], actors: [],
      ...repairs,
      ...(repairs.finalFraming && { finalFraming: final.framing }),
      ...(removedInvalidInteractions.length && { removedInvalidInteractions }),
      ...(final.count && { rewrittenNameCount: final.count }),
      ...(viewerId && { viewerId }), ...(removedEffects.length && { removedEffects }),
      ...(final.nl && { baseNlWords: final.nl.split(/\s+/).length }),
    });
    const insertion: ImageInsertion = {
      ...fixed, nl: final.nl, characters: final.characters, size: lockedSize ?? fixed.size, position: paragraphId, sourceLine,
      negative: splitVisualTags(image.negative ?? '').join(', '),
    };
    if (isRenderedMaleOnlyFrame(insertion, params)) (stats.skippedMaleOnly ??= []).push(shot.shotId);
    else plan.images.push(insertion);
  }
  return result;
}
