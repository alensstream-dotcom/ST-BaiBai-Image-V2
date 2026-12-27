import type { ChatMsg } from '@/api/client';
import type { TargetSegment } from '@/autoTag/clean';
import { scanDirectorExemplars } from '@/autoTag/directorExemplarLibrary';
import { lintAndFixFrame, type CharChange, type ImageInsertion, type ImagePlan } from '@/autoTag/protocol';
import { normalizeOrientation, type Orientation } from '@/backends/size';
import { FORBIDDEN_SUBTAG } from '@/st/imageTagRegex';
import { buildStage1Messages, buildStage2Messages } from './prompts';
import { buildV3SegmentedStory, normalizeV3Anchor, resolveAnchor } from './segmenter';
import { buildStage2Payload, groupShots, type V3StoryStore } from './storyStore';
import type {
  BodyPatchInput, IdentityUpdateInput, ShotSnapshot, Stage1EventInput, Stage1Output, Stage1PromptOptions,
  Stage1ShotInput, Stage2ImageOutput, Stage2Output, WardrobePatchInput,
} from './types';

type Row = Record<string, unknown>;
function object(value: unknown, key: string): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(key + ' 必须是对象');
  return value as Row;
}

// 整段字符串作为一个 token 跳过，避免误删引号内的 ",}" 或把台词里的大括号当作边界。
export function extractJsonObject(raw: string): Row {
  const source = raw.replace(/<think(?:ing)?\b[^>]*>[\s\S]*?<\/think(?:ing)?\s*>/gi, '')
    .replace(/"(?:[^"\\]|\\.)*"|,(?=\s*[}\]])/g, token => token === ',' ? '' : token);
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
    if ((ch === '}' || ch === ']') && --depth === 0) {
      let parsed: unknown;
      try { parsed = JSON.parse(source.slice(start, i + 1)); }
      catch { continue; }
      // 前言可能带 [1] 等序号。跳过完整数组，不能将它内部的对象认作顶层结果。
      if (!Array.isArray(parsed)) return object(parsed, 'V3 回复');
    }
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

function wardrobe(input: Row): WardrobePatchInput {
  const mode = text(input.mode) || 'patch';
  if (mode !== 'patch' && mode !== 'replace_all' && mode !== 'undress_all') throw new Error('未知衣橱模式 ' + mode);
  const patch: WardrobePatchInput = { mode };
  for (const key of ['outer', 'dress', 'top', 'bottom', 'legwear', 'footwear', 'innerwear', 'accessory'] as const) {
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
  const data = extractJsonObject(raw);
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
    ...strings(row, 'pos', 'location', 'lighting', 'shotSize', 'action', 'evidence'),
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
  retries: number;
  signal?: AbortSignal;
  callLlm: (messages: ChatMsg[], label: string, validate: (raw: string) => void) => Promise<string | void>;
}

export const MAX_MISSING_REQUESTS = 4;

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

export async function runV3FloorPipeline(params: V3FloorPipelineParams) {
  const {
    floor, segments, storeBefore, minShots, maxShots, usePreset, jailbreakPrompt,
    bookMemoryText, userNote, taskMode = 'whole', taskHint, nlOn, lockedSize, protagonistName,
    retries, signal, callLlm,
  } = params;
  const stats = {
    stage1Calls: 0, stage2Calls: 0, missingRetries: 0, planned: 0,
    missingShotIds: [] as string[], exemplarIds: [] as string[],
  };
  const request = async <T>(
    messages: ChatMsg[], stage: '场记分镜' | '视觉翻译' | '缺帧补翻', parse: (raw: string) => T,
  ): Promise<T> => {
    const limit = stage === '缺帧补翻' ? 0 : Math.max(0, Math.floor(retries) || 0);
    for (let attempt = 0; ; attempt++) {
      signal?.throwIfAborted();
      if (stage === '场记分镜') stats.stage1Calls++;
      else stats.stage2Calls++;
      if (stage === '缺帧补翻') stats.missingRetries++;
      try {
        let result: T | undefined;
        const raw = await callLlm(messages, `自动 tag · ${stage}(第 ${floor} 楼)`, value => { result = parse(value); });
        signal?.throwIfAborted();
        if (result !== undefined) return result;
        if (typeof raw === 'string') return parse(raw);
        throw new Error(stage + '未返回有效内容');
      } catch (error) {
        signal?.throwIfAborted();
        if (attempt >= limit || (error instanceof Error && error.name === 'AbortError')) throw error;
      }
    }
  };

  const segmented = buildV3SegmentedStory(segments);
  const memoryBlock = storeBefore.buildStage1Memory(undefined, segmented.formattedText);
  const stage1 = await request(buildStage1Messages({
    memoryBlock, formattedStory: segmented.formattedText, minShots, maxShots, usePreset,
    jailbreakPrompt, bookMemoryText, userNote, taskMode, taskHint,
  }), '场记分镜', parseStage1Output);
  const nextStore = storeBefore.clone();
  const delta = nextStore.applyStage1Delta(floor, stage1, { protagonistName });
  const { worldId } = delta;
  const shots = delta.shotSnapshots.filter(s => s.timeline === 'present' || taskMode !== 'whole')
    .slice(0, Math.max(0, maxShots));
  stats.planned = shots.length;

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
  const result = { plan, nextStore, worldId, stats };
  if (!shots.length) return result;

  const targetStoryText = shots.map(s => [s.action, s.evidence].filter(Boolean).join('\n')).join('\n');
  const exemplars = scanDirectorExemplars({ targetStoryText, nlOn, lockedSize, maxExemplars: 3 });
  stats.exemplarIds = exemplars.matchedIds;
  const found = new Map<string, Stage2ImageOutput>();
  const translate = async (batch: ShotSnapshot[], isRetryMissing: boolean) => {
    const messages = buildStage2Messages({
      snapshots: buildStage2Payload(batch), usePreset, jailbreakPrompt, directorExemplarsText: exemplars.text,
      nlOn, lockedSize, isRetryMissing,
    });
    try {
      const { images } = await request(messages, isRetryMissing ? '缺帧补翻' : '视觉翻译', parseStage2Output);
      alignImages(batch, images, found);
    } catch (error) {
      // 补翻异常保留已译帧，取消则整体退出。每个补翻请求均计入上限。
      if (!isRetryMissing || signal?.aborted || (error instanceof Error && error.name === 'AbortError')) throw error;
    }
  };
  await translate(shots, false);
  const missing = shots.filter(s => !found.has(s.shotId));
  if (missing.length && !signal?.aborted) {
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
    const chars = (image.characters ?? []).map(c => ({ ...c, nl: nlOn ? c.nl : '' }));
    const size = lockedSize ?? image.size ?? shot.size;
    const fixed = lintAndFixFrame(image.tag, nlOn ? image.nl ?? '' : '', chars, size);
    const { paragraphId, sourceLine } = resolveAnchor(shot.pos || image.position, segmented);
    const insertion: ImageInsertion = {
      ...fixed, size: lockedSize ?? fixed.size, position: paragraphId, sourceLine, negative: image.negative ?? '',
    };
    plan.images.push(insertion);
  }
  return result;
}
