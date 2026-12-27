import { cleanProfileField, stableLook, readLooks, type SceneLook } from './appearanceGuard';
import { witnessesEnabled, factsEnabled, shotsEnabled, nextEnabled } from './visibilityMask';
import {
  collectEvidence,
  emptyCarry,
  reducePoint,
  type FloorEvidence,
  type CarryData,
} from './storyEvidence';
import { getContext, isAiStoryMessage, type STMessage } from '@/st/context';
import {
  FORBIDDEN_SUBTAG,
  imageTagKind,
  parseImageTagContent,
  parseImageTags,
  stripImageTags,
} from '@/st/imageTagRegex';

import { charTagsBeforeFloor, type CharTagEntry } from '@/state/charTags';
import { CharIdentityIndex, nameKey, shortName, branchKeys, wrongBranch, storyStamp } from '@/state/charIdentity';
import { prepareTargetText, type TargetSegment } from './clean';
import { type Era, sceneEra, eraConflict, usableLine, shirtEvidence, incompatibleOutfit, invalidates, nonRealFrame, wardrobeScene } from './wardrobeScene';
import {
  cleanWardrobeNote,
  transientGarment,
  upperRemoval,
  garmentLayer,
  safeOutfit,
  contactPhrase,
  LAYER_ORDER,
  RE_MALE_STABLE_TRAIT,
  emptyWardrobe,
  hasWardrobe,
  removalOnly,
  layerTokens,
  mergeWardrobe,
  outfitText,
  parseOutfit,
  readState,
  staleWardrobe,
  type Condition,
  type GarmentLayer,
  type WardrobeState,
} from './wardrobeLayers';
export type { GarmentLayer, WardrobeState, LayerStatus, LayerRecord } from './wardrobeLayers';

/** v1 entries 保留旧版可读投影。states 保存本楼实际变化，禁止把旧前缀烘焙到后楼。 */
export const BBI_WARDROBE_EXTRA_KEY = 'bbiWardrobeState';
export const WARDROBE_META_OVERRIDE_KEY = 'baibai_image_wardrobe_overrides';
/** 只存解除覆盖的层名。每次回放从活跃分支重取，绝不把某次 swipe 的内容冻结进手动表。 */
const INHERIT_KEY = 'baibai_image_wardrobe_inherited_layers';

export interface SavedEvidence extends CarryData { rev:1;sourceKey:string;carry:'dream'|'memory'|'main';limited?:true }
export interface ContinuitySidecar {
  rev: 2;
  activeSwipe: number;
  branchKey: string;
  sourceKey: string;
  epochs: { actor: string; epoch: number; suspended: GarmentLayer[] }[];
  objects: CarryData['props'];
  limited?: true;
}
export interface WardrobeFloorDelta {
  compatibility?: 'invalid-extension';
  looks?: SceneLook[];
  continuity?: ContinuitySidecar;
  evidence?: SavedEvidence;
  v: 1;
  swipe: number;
  states?: Record<string, WardrobeState>;
  /** Only the exact baseline observed before an explicit transition can expire. */
  superseded?: Record<string, string>;
  /** 只记录现实段落发生的转场，回放时不能从同楼的梦境时间词再次推断。 */
  reset?: 'day' | 'public';
  /** 只在本楼显式标记 world 时保存跨楼语境。 */
  continuing?: boolean;
  entries: Record<string, string>;
}

export type WardrobeOrigin = { floor: number; source: 'floor' | 'manual' | 'image-fallback' };
type ConditionOrigins = Partial<Record<Condition, WardrobeOrigin>>;
export interface ActiveWardrobeEntry extends WardrobeOrigin {
  name: string;
  outfit: string;
  state: WardrobeState;
  manualStamp?: string;
  origins?: Partial<Record<GarmentLayer, WardrobeOrigin>>;
  conditionOrigins?: ConditionOrigins;
}

interface LegacyLayer {
  tags: string[];
  floor: number;
}

export interface CharacterWardrobeSnapshot {
  name: string;
  lastFloor: number;
  isMale: boolean;
  /** 男角稳定外观线索（不入永久库，跨楼保持发型与伤疤）。 */
  maleTraits: string[];
  state: WardrobeState;
  layers: Partial<Record<GarmentLayer, LegacyLayer>>;
  conditionOrigins?: ConditionOrigins;
}

const MAX_FALLBACK_AI_FLOORS = 12;
const MAX_CHARACTERS = 16;

function sanitizeWardrobeText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const atoms = raw.split(/[,，;；]/).map(t => t.trim());
  const stable = atoms.filter(t => !transientGarment(t));
  const dressed = stable.some(upperRemoval) &&
    stable.some(t => !upperRemoval(t) && garmentLayer(t) === 'dress' && !/removed|without|^no /i.test(t));
  const kept = dressed ? stable.filter(t => !upperRemoval(t)) : stable;
  const filtered = kept.length === atoms.length ? raw : kept.join(', ');
  // Preserve the legacy display suffix for v1 readers. Prompt and layer parsing
  // always strip registered annotations before use.
  const cleaned = (
    factsEnabled() && /\[sleep\/home\]$/i.test(filtered.trim()) ? filtered.trim() : cleanWardrobeNote(filtered)
  )
    .replace(/[\r\n]+/g, ' ')
    .slice(0, 320);
  if (!cleaned || FORBIDDEN_SUBTAG.test(cleaned)) return '';
  return cleaned;
}

/** 构造存入 message.extra[BBI_WARDROBE_EXTRA_KEY] 的楼层快照；无有效条目返回 null（清理旧键）。 */
export function makeWardrobeFloorDelta(
  rawEntries: Record<string, string> | undefined | null,
  swipe: number,
): WardrobeFloorDelta | null {
  if (!rawEntries || typeof rawEntries !== 'object') return null;
  const entries: Record<string, string> = {};
  let count = 0;
  for (const [k, v] of Object.entries(rawEntries)) {
    const name = k.trim();
    const value = sanitizeWardrobeText(v);
    const text =
      factsEnabled() && contactPhrase.test(value)
        ? value
            .split(/[,，;；]/)
            .map((t) => t.trim())
            .filter((t) => !contactPhrase.test(t))
            .join(', ')
        : value;
    if (!safeName(name) || !text) continue;
    entries[name] = text;
    count += 1;
    if (count >= 32) break;
  }
  if (!count) return null;
  return {
    v: 1,
    swipe: Number.isInteger(swipe) && swipe >= 0 ? swipe : 0,
    entries,
  };
}

export function wardrobeDelta(
  states: Map<string, WardrobeState>, swipe: number, previous: readonly ActiveWardrobeEntry[] = [],
): WardrobeFloorDelta {
  const patches = [...states]
    .map(([name, state]): [string, WardrobeState] => [name, readState(state) ?? emptyWardrobe()])
    .filter(([, s]) => hasWardrobe(s))
    .sort(([, a], [, b]) => Number(onlyStale(a)) - Number(onlyStale(b)))
    .slice(0, 32);
  const prior = new Map(previous.filter((e) => e.source !== 'manual').map((e) => [e.name, e.state]));
  const superseded: Record<string, string> = {};
  if (witnessesEnabled())
    for (const e of previous) {
      if (e.source !== 'manual') continue;
      const patch = states.get(e.name);
      if (patch && Object.values(patch.layers).some((x) => x.state === 'cleared' || x.state === 'stale'))
        superseded[e.name] = e.manualStamp ?? storyStamp(e.outfit);
    }
  return {
    v: 1,
    swipe,
    ...(Object.keys(superseded).length ? { superseded } : {}),
    // 旧插件只会取最后一条字符串，故给它完整投影。新版独占读取稀疏 states，换分支重新合并。
    entries: Object.fromEntries(
      patches.map(([name, state]) => [
        name,
        outfitText(mergeWardrobe(prior.get(name) ?? emptyWardrobe(), state)).replace(/wrap robe/g, (s) =>
          witnessesEnabled() && state.layers.dress?.form ? 'nightgown' : s,
        ),
      ]),
    ),
    states: Object.fromEntries(patches),
  };
}

/** 从单条消息读取当前生效 swipe 对应的楼末衣着增量。 */
export function readWardrobeFloorDelta(message: STMessage | undefined): WardrobeFloorDelta | null {
  const raw = message?.extra?.[BBI_WARDROBE_EXTRA_KEY];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (obj.v !== 1 || !obj.entries || typeof obj.entries !== 'object' || Array.isArray(obj.entries)) {
    return null;
  }
  const activeSwipe = typeof message?.swipe_id === 'number' ? message.swipe_id : 0;
  const storedSwipe = typeof obj.swipe === 'number' ? obj.swipe : 0;
  if (storedSwipe !== activeSwipe) return null;
  const entries: Record<string, string> = {};
  let count = 0;
  for (const [k, v] of Object.entries(obj.entries as Record<string, unknown>).slice(0,32)) {
    const name = k.trim();
    const value = sanitizeWardrobeText(v);
    const text =
      factsEnabled() && contactPhrase.test(value)
        ? value
            .split(/[,，;；]/)
            .map((t) => t.trim())
            .filter((t) => !contactPhrase.test(t))
            .join(', ')
        : value;
    if (!safeName(name) || !text) continue;
    entries[name] = text;
    count += 1;
  }
  if (obj.states && typeof obj.states === 'object' && !Array.isArray(obj.states)) {
    let invalid = false;
    const states = new Map<string, WardrobeState>();
    for (const [name, rawState] of Object.entries(obj.states).slice(0, 32)) {
      const state = readState(rawState);
      if (!safeName(name)) continue;
      if (factsEnabled()) {
        const fields = rawState as WardrobeState | undefined;
        const malformed =
          !state ||
          LAYER_ORDER.some((k) => fields?.layers?.[k] !== undefined && !state.layers[k]) ||
          (fields?.objects !== undefined &&
            (!Array.isArray(fields.objects) || fields.objects.length !== state.objects?.length));
        if (malformed) {
          invalid = true;
          const recovered = parseOutfit(entries[name] ?? '');
          if (state) {
            for (const k of LAYER_ORDER) if (state.layers[k]) recovered.layers[k] = state.layers[k];
            recovered.conditions = { ...recovered.conditions, ...state.conditions };
          }
          states.set(name, recovered);
          continue;
        }
      }
      if (state) states.set(name, state);
    }
    const evidence = checkedEvidence(obj.evidence, message?.mes ?? '');
    const continuity = nextEnabled()
      ? readContinuity(obj.continuity, storedSwipe, message?.mes ?? '', states)
      : undefined;
    const boundary = obj.reset === 'day' || obj.reset === 'public' ? obj.reset : undefined;
    return {
      v: 1,
      swipe: storedSwipe,
      entries,
      ...(continuity
        ? { continuity, ...(obj.looks && shotsEnabled() ? { looks: readLooks(obj.looks) } : {}) }
        : {}),
      states: Object.fromEntries(states),
      ...(witnessesEnabled() && obj.superseded && typeof obj.superseded === 'object'
        ? {
            superseded: Object.fromEntries(
              Object.entries(obj.superseded)
                .slice(0, 128)
                .filter(([n, v]) => safeName(n) && typeof v === 'string' && /^\d+-[a-f0-9]{1,8}$/.test(v)),
            ),
          }
        : {}),
      ...(invalid ? { compatibility: 'invalid-extension' as const } : {}),
      ...(evidence ? { evidence } : {}),
      ...(typeof obj.continuing === 'boolean' ? { continuing: obj.continuing } : {}),
      ...(boundary ? { reset: boundary } : {}),
    };
  }
  if (!count) return null;
  return { v: 1, swipe: storedSwipe, entries };
}

/** 从 chatMetadata 读取手动衣着覆盖表。 */
export function readManualWardrobeOverrides(
  chatMetadata: Record<string, unknown> | undefined | null,
): Record<string, string> {
  const raw = chatMetadata?.[WARDROBE_META_OVERRIDE_KEY];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const name = k.trim();
    const text = sanitizeWardrobeText(v);
    if (safeName(name) && text) out[name] = text;
  }
  return out;
}

export function readInheritedLayers(meta?: Record<string, unknown> | null): Record<string, GarmentLayer[]> {
  const raw = meta?.[INHERIT_KEY];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, GarmentLayer[]> = {};
  for (const [name, value] of Object.entries(raw)) {
    if (safeName(name) && Array.isArray(value)) out[name] = LAYER_ORDER.filter(k => value.includes(k));
  }
  return out;
}

function writeOverrides(meta: Record<string, unknown>, current: Record<string, string>,
  inherited: Record<string, GarmentLayer[]>) {
  meta[WARDROBE_META_OVERRIDE_KEY] = current;
  if (Object.keys(inherited).length) meta[INHERIT_KEY] = inherited;
  else delete meta[INHERIT_KEY];
}

/** 在当前聊天设置/覆盖某角色的当前穿着（UI 手动编辑用）。 */
export function setManualWardrobeOverride(name: string, outfit: string): boolean {
  const ctx = getContext();
  if (!ctx?.chatMetadata) return false;
  const names = new CharIdentityIndex(charTagsBeforeFloor(ctx.chat.length));
  const key = wardrobeName(names, name);
  const val = sanitizeWardrobeText(outfit);
  if (!key || !val) return false;
  const current = readManualWardrobeOverrides(ctx.chatMetadata);
  const inherited = readInheritedLayers(ctx.chatMetadata);
  for (const spelling of Object.keys(current)) {
    if (wardrobeName(names, spelling) === key) {
      delete current[spelling];
      delete inherited[spelling];
    }
  }
  current[key] = val;
  delete inherited[key];
  writeOverrides(ctx.chatMetadata, current, inherited);
  ctx.saveMetadataDebounced?.();
  return true;
}

/** 移除某角色的手动穿着覆盖。 */
export function removeManualWardrobeOverride(name: string, layer?: GarmentLayer): boolean {
  const ctx = getContext();
  if (!ctx?.chatMetadata) return false;
  const names = new CharIdentityIndex(charTagsBeforeFloor(ctx.chat.length));
  const key = wardrobeName(names, name);
  const current = readManualWardrobeOverrides(ctx.chatMetadata);
  const matches = Object.keys(current).filter(spelling => key && wardrobeName(names, spelling) === key);
  if (!matches.length) return false;
  const inherited = readInheritedLayers(ctx.chatMetadata);
  let changed = false;
  for (const spelling of matches) {
    if (layer) {
      const manual = parseOutfit(current[spelling], true);
      const released = inherited[spelling] ?? [];
      if (!manual.layers[layer] || released.includes(layer)) continue;
      changed = true;
      inherited[spelling] = [...released, layer];
      for (const k of inherited[spelling]) delete manual.layers[k];
      if (hasWardrobe(manual) || manual.notes?.length) continue;
    }
    changed = true;
    delete current[spelling];
    delete inherited[spelling];
  }
  if (!changed) return false;
  writeOverrides(ctx.chatMetadata, current, inherited);
  ctx.saveMetadataDebounced?.();
  return true;
}

function safeName(name: string): boolean {
  return !!name.trim() && !/[<>\r\n]/.test(name) && !['__proto__', 'constructor', 'prototype'].includes(name);
}

export function wardrobeName(names: CharIdentityIndex, raw: string): string {
  const name = raw.trim();
  if (!safeName(name)) return '';
  const match = names.resolve(name);
  if (match.kind === 'ambiguous') return '';
  if (match.kind === 'bound') return match.name;
  if(/^(?:我|你|他|她|路人|陌生人|观察者|旁白|男主|女主|老师|同学|先生|女士|viewer|observer|unknown|someone|girl|boy|man|woman)$/i.test(name))return '';
  names.add(name);
  return name;
}

export interface WardrobeHistory {
  era?: Era;
  cold?: readonly SceneLook[];
  coldConflicts?: string[];
  looks?: SceneLook[];
  opening?: CarryData;
  initialWorld?: 'dream' | 'memory';
  entries: ActiveWardrobeEntry[];
  continuing: boolean;
}

function legacyFrames(message: STMessage, initialAway: boolean) {
  const frames = [];
  let offset = 0;
  let line = 0;
  let cursor = -1;
  const { points } = wardrobeScene(prepareTargetText(message.mes, ['bbi_image']).segments, initialAway);
  for (const raw of parseImageTags(message.mes)) {
    const i = message.mes.indexOf(raw, offset);
    line += message.mes.slice(offset, i).match(/\r\n?|\n/g)?.length ?? 0;
    while (cursor + 1 < points.length && points[cursor + 1].line <= line) cursor++;
    const away = points[cursor]?.away ?? initialAway;
    line += raw.match(/\r\n?|\n/g)?.length ?? 0;
    offset = i + raw.length;
    const content = parseImageTagContent(raw);
    content.characters = content.characters.filter(c => !c.localOnly);
    if (!content.characters.length) continue;
    const foreign = away || nonRealFrame(content);
    if (imageTagKind(content) !== 'comic') frames.push({ content, foreign });
  }
  return frames;
}

function rememberLegacy(
  byName: Map<string, CharacterWardrobeSnapshot>, name: string, tag: string, floor: number,
) {
  const parsed = parseOutfit(tag);
  const tokens = tag.split(',').map(t => t.trim());
  const male = tokens.some(t => /^(?:\d*\s*)?(?:boy|boys|male|man)$/i.test(t));
  const traits = male ? tokens.filter(t => RE_MALE_STABLE_TRAIT.test(t)) : [];
  if (!hasWardrobe(parsed) && !traits.length) return;
  const snap: CharacterWardrobeSnapshot = byName.get(name) ??
    { name, lastFloor: floor, isMale: false, maleTraits: [], layers: {}, state: emptyWardrobe() };
  snap.lastFloor = floor;
  snap.isMale ||= male;
  snap.maleTraits = [...new Set([...snap.maleTraits, ...traits])].slice(0, 4);
  const previous = snap.state;
  snap.state = mergeWardrobe(previous, parsed);
  for (const k of Object.keys(parsed.conditions) as Condition[]) {
    (snap.conditionOrigins ??= {})[k] = { source: 'image-fallback', floor };
  }
  for (const layer of LAYER_ORDER) {
    const item = snap.state.layers[layer];
    if (!item || item === previous.layers[layer]) continue;
    snap.layers[layer] = { tags: layerTokens(item), floor };
  }
  byName.set(name, snap);
}

const dedupe = (items: string[]) => [...new Set(items)];
function formatFallbackSnapshot(snap: CharacterWardrobeSnapshot): string {
  const recentTags: string[] = [];
  const olderByFloor = new Map<number, string[]>();
  for (const layer of LAYER_ORDER) {
    const rec = snap.layers[layer];
    if (!rec?.tags.length) continue;
    if (rec.floor === snap.lastFloor) recentTags.push(...rec.tags);
    else {
      const list = olderByFloor.get(rec.floor) ?? [];
      list.push(...rec.tags);
      olderByFloor.set(rec.floor, list);
    }
  }
  const parts: string[] = [];
  if (snap.isMale && snap.maleTraits.length) {
    parts.push(`[男角稳定特征] ${snap.maleTraits.join(', ')}`);
  }
  if (recentTags.length) parts.push(dedupe(recentTags).join(', '));
  for (const f of [...olderByFloor.keys()].sort((a, b) => b - a)) {
    const tags = dedupe(olderByFloor.get(f)!);
    if (tags.length) parts.push(`[第${f}楼未拍到部位延续] ${tags.join(', ')}`);
  }
  const physical = Object.values(snap.state.conditions).filter(Boolean);
  if (physical.length) parts.push(physical.join(', '));
  return parts.join(' ｜ ');
}

/** 每个活跃 swipe 只读一次。旧图是独立的低优先级证据，永远不能改动已知层。 */
// Cache only immutable observations. Membership and invalidation are recomputed
// in the existing active-prefix walk, never across chats, swipes or edits.
const observed = new WeakMap<STMessage, { source: string; swipe: number; items: SceneLook[] }>();
function ordinaryLooks(message: STMessage) {
  const hit = observed.get(message);
  const swipe = message.swipe_id ?? 0;
  if (hit && hit.source === message.mes && hit.swipe === swipe) return hit.items;
  const items: SceneLook[] = [];
  if (/<bbi_image>/i.test(message.mes))
    for (const { content, foreign } of legacyFrames(message, false)) {
      if (foreign) continue;
      for (const c of content.characters) {
        if (!c.name || /wig|cosplay|costume|head out of frame|wet hair/.test(c.tag)) continue;
        const hair = cleanProfileField('hair', c.tag);
        if (hair) items.push({ name: c.name, hair, eyes: cleanProfileField('eyes', c.tag), style: '' });
      }
    }
  observed.set(message, { source: message.mes, swipe, items });
  return items;
}
const changedLook = /剪短|染成|发色变成|瞳色变成|原本就是/;
const temporaryLook = /回忆|梦中|梦里|旧照|扮演|舞台妆|戏[装服]|(?:临时|舞台|特殊|剧组)(?:造型|扮相)|假发|发套|染发喷雾|美瞳/;

function localMentions(story: string, name: string, index: CharIdentityIndex, blocked: readonly string[] = []) {
  const short = shortName(name);
  const match = short && !blocked.includes(short) ? index.resolve(short) : undefined;
  const spellings = [name];
  if (short && match?.kind === 'bound' && match.name === name) spellings.push(short);
  const windows: string[] = [];
  for (const sentence of story.split(/[。！？；!?\n]/)) {
    for (const spelling of spellings) {
      if ([...spelling].length < 2 && /[金银铜铁黑白红蓝绿紫粉灰棕黄大小老少男女]/.test(spelling)) continue;
      const i = sentence.indexOf(spelling);
      if (i < 0 || (spelling !== name && /^[·・•]/.test(sentence.slice(i + spelling.length)))) continue;
      windows.push(sentence.slice(Math.max(0, i - 32), i + spelling.length + 32));
      break;
    }
  }
  return windows;
}

export function matchingColdLooks(history: WardrobeHistory, story: string, actors?: readonly string[]) {
  const index = new CharIdentityIndex([...(history.cold ?? []), ...history.entries, ...(history.looks ?? [])]);
  // A newly introduced full name can also make the old short form ambiguous.
  for (const actor of actors ?? []) if (index.resolve(actor).kind === 'unknown') index.add(actor);
  const matches = (history.cold ?? []).filter(({ name }) => {
    const local = localMentions(story, name, index, history.coldConflicts);
    if (local.some(s => changedLook.test(s) || temporaryLook.test(s))) return false;
    if (!actors) return !!local.length && !history.coldConflicts?.includes(name) &&
      index.resolve(name).kind === 'bound' && !local.some(s => /染发|换了发色|改色|染了|染为|(?:发色|瞳色)(?:变|改|换)|变成.{0,4}(?:发|瞳)/.test(s));
    if (local.some(s => /(?:黑|棕|金|灰|蓝|红|绿|白|银|紫|粉)色?(?:长|短)?发|发色|瞳色|刘海|剪发|染发/.test(s))) return false;
    return actors.some(a => {
      if (history.coldConflicts?.includes(a)) return false;
      const match = index.resolve(a);
      return match.kind === 'bound' && match.name === name;
    });
  });
  return { index, matches };
}

export function coldReference(history: WardrobeHistory, story: string) {
  if (!witnessesEnabled() || (!history.looks?.length && !history.cold?.length)) return '';
  // Only merge for planning. A hot tombstone also shadows an older cold observation.
  const candidates = new Map((history.looks ?? []).map(x => [nameKey(x.name), x]));
  for (const x of history.cold ?? []) {
    const key = nameKey(x.name);
    if (!candidates.has(key)) candidates.set(key, x);
  }
  const { matches } = matchingColdLooks({ ...history, cold: [...candidates.values()] }, story);
  const rows: string[] = [];
  const encoder = new TextEncoder();
  for (const look of matches) {
    const stable = !look.end && stableLook(look);
    if (!stable) continue;
    const { name, hair, eyes } = stable;
    const row = name + ' ' + [hair, eyes].filter(Boolean).join(', ');
    if (encoder.encode([...rows, row].join('\n')).length > 540) continue;
    rows.push(row);
  }
  return rows.length ? '\n【同名外貌弱参考，服从当前正文与正式档，不写永久档】\n' + rows.join('\n') : '';
}
function replay(
  chat: readonly STMessage[], targetFloor: number, meta: Record<string, unknown> | null | undefined,
  profiles: readonly CharTagEntry[], limit: number, imagesOnly = false,
) {
  const names = new CharIdentityIndex(profiles);
  const ledger = new Map<string, ActiveWardrobeEntry>();
  const fallback = new Map<string, CharacterWardrobeSnapshot>();
  const keys = nextEnabled() && !imagesOnly ? branchKeys(chat, targetFloor) : undefined;
  const floors: number[] = [];
  for (let i = 0; i < Math.min(targetFloor, chat.length); i++) {
    const msg = chat[i];
    // 旧存档中也有空正文、仅含有效增量的楼。
    if ((!imagesOnly && msg?.extra?.[BBI_WARDROBE_EXTRA_KEY]) || isAiStoryMessage(msg)) floors.push(i);
  }
  const from = floors[Math.max(0, floors.length - Math.max(1, limit))] ?? 0;
  let continuing = false;
  let era: Era | undefined;
  const looks = new Map<string, SceneLook>();
  const first = new Map<string, SceneLook>();
  const registered = new CharIdentityIndex(profiles);
  const encountered = new CharIdentityIndex(profiles);
  const revoked = new Set<string>();
  const superseded = new Map<string, { stamp: string; release: Set<GarmentLayer> }>();
  let opening = emptyCarry();
  let initialWorld: 'dream' | 'memory' | undefined;
  for (const floor of floors) {
    const message = chat[floor];
    const staleBranch = keys && wrongBranch(message, keys[floor]);
    // During a swipe ST may publish the index before replacing mes and extra.
    // Never resurrect the outgoing frame through the legacy-image fallback.
    const pending = message.extra?.[BBI_WARDROBE_EXTRA_KEY] as Partial<WardrobeFloorDelta> | undefined;
    const active = message.swipe_id ?? 0;
    if (
      pending?.v === 1 &&
      (pending.swipe ?? 0) !== active &&
      message.swipes &&
      message.swipes[active] !== message.mes &&
      message.swipes[pending.swipe ?? 0] === message.mes
    )
      continue;
    const delta = imagesOnly || staleBranch ? null : readWardrobeFloorDelta(message);
    if (witnessesEnabled())
      for (const [key, value] of Object.entries(delta?.superseded ?? {})) {
        const name = wardrobeName(names, key);
        if (!name) continue;
        const previous = superseded.get(name);
        const release = previous?.stamp === value ? previous.release : new Set<GarmentLayer>();
        for (const k of LAYER_ORDER) if (delta?.reset || delta?.states?.[key]?.layers[k]) release.add(k);
        superseded.set(name, { stamp: value, release });
      }
    const initialAway = continuing;
    const segments = prepareTargetText(stripImageTags(message.mes), []).segments;
    const scene = wardrobeScene(segments, initialAway, [], initialWorld);
    const resetDay = delta?.reset === 'day' || (!delta?.states && scene.points.some((p) => !p.away && p.day));
    if (witnessesEnabled() && !imagesOnly && !staleBranch && !initialAway && !scene.continuing) {
      const prose = segments.map((s) => s.text).join('\n');
      const candidates = delta?.looks?.length ? delta.looks : ordinaryLooks(message);
      for (const spelling of Object.keys(delta?.entries ?? {})) encountered.add(spelling);
      for (const x of candidates) encountered.add(x.name);
      if (changedLook.test(prose)) {
        for (const key of first.keys())
          if (localMentions(prose, key, encountered).some(s => changedLook.test(s))) revoked.add(key);
      }
      for (const x of candidates) {
        if (x.end) revoked.add(x.name);
        if (!x.hair || first.has(x.name) || registered.resolve(x.name).kind !== 'unknown' ||
            !/^[\p{L}\p{N} ·._'-]{1,48}$/u.test(x.name)) continue;
        const local = localMentions(prose, x.name, encountered);
        if (local.some(s => changedLook.test(s))) revoked.add(x.name);
        if (local.some(s => temporaryLook.test(s))) continue;
        const stable = stableLook(x);
        if (stable) first.set(x.name, stable);
      }
    }
    if (shotsEnabled() && floor >= (floors.at(-8) ?? 0)) {
      if (resetDay) for (const v of looks.values()) v.style = '';
      for (const x of delta?.looks ?? []) {
        const old = looks.get(x.name);
        looks.set(x.name, old && !x.end && !x.hair && !x.eyes ? { ...old, style: x.style } : x);
      }
    }
    if (resetDay) opening = reducePoint(opening, { day: true, away: false, props: [], facts: [] });
    if (
      nextEnabled() &&
      !imagesOnly &&
      !delta?.evidence &&
      !delta?.continuity &&
      !/<bbi_image>/i.test(message.mes) &&
      /绷带|淤青|红肿|血迹|手汗|泪痕|淋湿|擦干|洗手|放下|打碎|交给|摘下假发/.test(message.mes)
    ) {
      const recovered = collectEvidence({ segments, profiles, continuing: initialAway, initialWorld });
      for (const p of recovered.points) opening = reducePoint(opening, p);
    }
    continuing = delta?.evidence ? delta.evidence.carry!=='main' : delta?.continuing ?? scene.continuing;
    initialWorld=continuing?((delta?.evidence?.carry??scene.carry)==='memory'?'memory':'dream'):undefined;
    if(delta?.evidence){
      const facts=delta.evidence.facts.map(f=>({...f,who:wardrobeName(names,f.who)})).filter(f=>f.who);
      const props=delta.evidence.props.map(o=>({...o,owner:o.owner?wardrobeName(names,o.owner):undefined})).filter(o=>o.owner!=='');
      opening=reducePoint(opening,{away:false,day:false,facts,props});
    }
    if (delta?.continuity) {
      const props = delta.continuity.objects
        .map((o) => ({ ...o, owner: o.owner ? wardrobeName(names, o.owner) : undefined }))
        .filter((o) => o.owner !== '');
      opening = reducePoint(opening, { away: false, day: false, props, facts: [] });
    }
    if (initialAway && delta?.continuing === undefined && scene.points.every(point => point.away)) continue;
    for (const point of scene.points) {
      if (point.away || point.keepOutfit) continue;
      const next = sceneEra(point.narrative);
      if (!next) continue;
      for (const [name, entry] of ledger) {
        if (eraConflict(entry.state, next, era)) ledger.delete(name);
      }
      for (const [name, entry] of fallback) {
        if (eraConflict(entry.state, next, era)) fallback.delete(name);
      }
      if (next !== 'period' || !era || era === 'modern') era = next;
    }
    // Older structured floors may predate the venue rule. Infer only the new
    // residual-state boundary, without reinterpreting their saved day/world.
    const residualBoundary = !!delta?.states && !delta.reset && scene.points.some(p => p.publicScene);
    const boundaries = delta?.states
      ? [{ day: delta.reset === 'day', publicScene: delta.reset === 'public' || residualBoundary }]
      : scene.points;
    const expired = new Map<string, WardrobeState>();
    for (const point of boundaries) {
      if (!point.day && !point.publicScene) continue;
      for (const [key, entry] of ledger) {
        if ((residualBoundary && !removalOnly(entry.state)) || !invalidates(point, entry.state)) continue;
        expired.set(key, entry.state);
        fallback.delete(key);
        ledger.set(key, { name: key, source: 'floor', floor, state: staleWardrobe(), outfit: '' });
      }
      for (const [key, snap] of fallback) {
        if ((residualBoundary && !removalOnly(snap.state)) || !invalidates(point, snap.state)) continue;
        fallback.delete(key);
        if (!ledger.has(key)) ledger.set(key, { name: key, source: 'floor', floor, state: staleWardrobe(), outfit: '' });
      }
    }
    // 新存档即使没有人物也保留空 states，禁止将被隔离的帧或后加的选段重新当成旧图。
    const images =
      !staleBranch && !delta?.states && (floor >= from || !!delta) && /<bbi_image>/i.test(message.mes)
        ? legacyFrames(message, initialAway)
        : [];
    const isolated = scene.mixed || images.some((frame) => frame.foreign);
    // Without a generated delta only unambiguous named changes have replay authority.
    if (nextEnabled() && !delta && !imagesOnly && !images.length) {
      for (const p of scene.points) {
        if (p.away || !p.change) continue;
        for (const [name, old] of ledger) {
          const matches = profiles.filter((a) =>
            [a.name, ...(a.aliases ?? [])].some((x) => p.narrative.includes(x)),
          );
          if (matches.length !== 1 || matches[0].name !== name) continue;
          const shirt = shirtEvidence(p.narrative);
          const remove = /脱[下掉].{0,4}鞋/.test(p.narrative);
          if (!shirt && !remove) continue;
          const patch = parseOutfit([shirt, remove ? 'no shoes' : ''].filter(Boolean).join(', '));
          const state = mergeWardrobe(old.state, patch);
          ledger.set(name, { ...old, floor, state, outfit: outfitText(state) });
        }
      }
    }
    if (delta && (delta.states || !isolated)) {
      const changes = delta.states ?? Object.fromEntries(Object.entries(delta.entries)
        .map(([n, raw]) => [n, parseOutfit(raw, true)]));
      // Historical false dream isolation left an empty v1. Restore only explicit named
      // real-world clauses. Do not consult later image tags, proposals or inferred shoes.
      if(delta.states&&!Object.keys(delta.states).length&&!delta.evidence&&delta.continuing===undefined&&
          /就算|哪怕|即使|即便/.test(message.mes)&&!scene.mixed){
        for(const point of scene.points){
          if(point.day)for(const who of Object.keys(changes))delete changes[who];
          const shirt=shirtEvidence(point.narrative);
          if(!shirt)continue;
          const actors=new Set(profiles.flatMap(p=>[p.name,...p.aliases??[]].filter(s=>point.narrative.includes(s))
              .flatMap(s=>{const match=names.resolve(s);return match.kind==='bound'?[match.name]:[]})));
          if(actors.size===1)changes[[...actors][0]]=parseOutfit(shirt);
        }
      }
      for (const [spelling, patch] of Object.entries(changes)) {
        const name = wardrobeName(names, spelling);
        if (!name || !hasWardrobe(patch)) continue;
        if ((!delta.states || removalOnly(patch)) && expired.has(name) && incompatibleOutfit(patch) &&
          outfitText(expired.get(name)!) === outfitText(patch) && !scene.points.some(p => p.change)) continue;
        const next = sceneEra(outfitText(patch));
        if (next && fallback.has(name) && eraConflict(fallback.get(name)!.state, next)) fallback.delete(name);
        const prev = ledger.get(name);
        const base = prev && !eraConflict(prev.state, next) ? prev.state : emptyWardrobe();
        const state = mergeWardrobe(base, patch);
        const origins: ActiveWardrobeEntry['origins'] = {};
        for (const k of LAYER_ORDER) {
          if (prev && state.layers[k] && state.layers[k] === prev.state.layers[k]) {
            origins[k] = layerOrigin(prev, k);
          }
        }
        const conditionOrigins: ConditionOrigins = {};
        if (prev) for (const k of Object.keys(prev.state.conditions) as Condition[]) {
          if (state.conditions[k] && !(k in patch.conditions)) {
            conditionOrigins[k] = prev.conditionOrigins?.[k] ?? { source: prev.source, floor: prev.floor };
          }
        }
        const suffix =
          factsEnabled() && !delta.states && /\[sleep\/home\]$/i.test(delta.entries[spelling] ?? '')
            ? ' [sleep/home]'
            : '';
        ledger.set(name, {
          name,
          state,
          outfit: outfitText(state) + suffix,
          floor,
          source: 'floor',
          origins,
          conditionOrigins,
        });
      }
    }
    if (floor < from) continue;
    for (const { content, foreign } of images) {
      if (foreign) continue;
      for (const ch of content.characters) {
        const name = wardrobeName(names, ch.name);
        if (!name) continue;
        const next = sceneEra(ch.tag) ?? sceneEra(content.tag);
        const prior = fallback.get(name);
        if (prior && eraConflict(prior.state, next)) fallback.delete(name);
        rememberLegacy(fallback, name, ch.tag, floor);
      }
    }
  }

  for (const [name, snap] of fallback) {
    const known = ledger.get(name);
    if (!known) {
      ledger.set(name, { name, state: snap.state, outfit: formatFallbackSnapshot(snap),
        conditionOrigins: snap.conditionOrigins,
        origins: Object.fromEntries(Object.entries(snap.layers).map(([k, v]) =>
          [k, { source: 'image-fallback', floor: v.floor }])),
        floor: snap.lastFloor, source: 'image-fallback' });
      continue;
    }
    const state = known.state;
    for (const layer of LAYER_ORDER) {
      const value = snap.state.layers[layer];
      if (!value || state.layers[layer]) continue;
      if (layer === 'dress' && (state.layers.top || state.layers.bottom) &&
        !value.tags.some(t => /\buniform\b/i.test(t))) continue;
      if ((layer === 'top' || layer === 'bottom') && state.layers.dress?.state === 'set' &&
        !state.layers.dress.tags.some(t => /\buniform\b/i.test(t))) continue;
      state.layers[layer] = value;
      (known.origins ??= {})[layer] = { source: 'image-fallback', floor: snap.layers[layer]?.floor ?? snap.lastFloor };
    }
    for (const k of Object.keys(snap.state.conditions) as Condition[]) {
      if (!(k in state.conditions)) (known.conditionOrigins ??= {})[k] = snap.conditionOrigins?.[k];
    }
    state.conditions = { ...snap.state.conditions, ...state.conditions };
    known.outfit = outfitText(state);
  }

  const inherited = readInheritedLayers(meta);
  const automatic = new Map(ledger);
  for (const [key, outfit] of Object.entries(readManualWardrobeOverrides(meta))) {
    const name = wardrobeName(names, key);
    if (!name) continue;
    const state = parseOutfit(outfit, true);
    const baseline = superseded.get(name);
    if (witnessesEnabled() && baseline?.stamp === storyStamp(outfit)) {
      for (const k of baseline.release) delete state.layers[k];
      if (!hasWardrobe(state)) continue;
      inherited[key] = [...new Set([...(inherited[key] ?? []), ...baseline.release])];
    }
    const entry: ActiveWardrobeEntry = {
      name,
      outfit,
      state,
      floor: -1,
      source: 'manual',
      ...(witnessesEnabled() ? { manualStamp: storyStamp(outfit) } : {}),
    };
    if (
      factsEnabled() &&
      state.layers.top?.state === 'set' &&
      Object.keys(state.layers).length === 1 &&
      !inherited[key]?.length
    ) {
      const prior = automatic.get(name);
      if (prior) {
        entry.state = mergeWardrobe(prior.state, state);
        for (const k of Object.keys(prior.state.conditions) as Condition[]) {
          if (!(k in state.conditions) && prior.state.conditions[k])
            (entry.conditionOrigins ??= {})[k] = prior.conditionOrigins?.[k] ?? { source: prior.source, floor: prior.floor };
        }
        for (const k of LAYER_ORDER)
          if (k !== 'top' && entry.state.layers[k] === prior.state.layers[k] && prior.state.layers[k]) {
            (entry.origins ??= {})[k] = layerOrigin(prior, k);
          }
        entry.outfit = outfitText(entry.state);
      }
    }
    if (inherited[key]?.length) {
      const auto = automatic.get(name);
      const base = emptyWardrobe();
      for (const k of inherited[key]) {
        delete state.layers[k];
        if (auto?.state.layers[k]) base.layers[k] = auto.state.layers[k];
      }
      // 保留整串覆盖语义。只放回指定层，并先处理连身装与上下装互斥。
      entry.state = mergeWardrobe(base, state);
      for (const k of inherited[key]) {
        if (auto && base.layers[k] && entry.state.layers[k] === base.layers[k]) {
          (entry.origins ??= {})[k] = layerOrigin(auto, k);
        }
      }
      entry.outfit = outfitText(entry.state);
    }
    ledger.set(name, entry);
  }

  const entries = [...ledger.values()].sort(
    (a, b) => Number(b.source === 'manual') - Number(a.source === 'manual') || b.floor - a.floor,
  );
  const coldConflicts = new Set<string>();
  for (const name of new Set([...first.keys(), ...looks.keys()])) {
    const short = shortName(name);
    if (short && encountered.resolve(short).kind === 'ambiguous') coldConflicts.add(short);
    // The hot overlay can include permanent profiles and temporary costumes.
    if (looks.has(name) && (registered.resolve(name).kind !== 'unknown' || revoked.has(name) || !first.has(name)))
      coldConflicts.add(name);
  }
  return {
    entries,
    continuing,
    fallback,
    era,
    opening,
    initialWorld,
    coldConflicts: [...coldConflicts],
    cold: [...first.values()].filter((x) => !revoked.has(x.name) && !looks.has(x.name)),
    looks: [...looks.values()],
  };
}

export function extractRecentWardrobes(
  chat: readonly STMessage[], targetFloor: number, maxScanAiFloors = MAX_FALLBACK_AI_FLOORS,
): CharacterWardrobeSnapshot[] {
  const { fallback } = replay(chat, targetFloor, null, [], maxScanAiFloors, true);
  return [...fallback.values()].sort((a, b) => b.lastFloor - a.lastFloor).slice(0, MAX_CHARACTERS);
}

export function wardrobeHistory(
  chat: readonly STMessage[], targetFloor: number, chatMetadata?: Record<string, unknown> | null,
  profiles: readonly CharTagEntry[] = charTagsBeforeFloor(targetFloor),
): WardrobeHistory {
  const { entries, continuing, opening, initialWorld, era, looks, cold, coldConflicts } = replay(
    chat,
    targetFloor,
    chatMetadata,
    profiles,
    MAX_FALLBACK_AI_FLOORS,
  );
  return {
    entries,
    continuing,
    opening,
    initialWorld,
    ...(era ? { era } : {}),
    ...(cold.length ? { cold } : {}),
    ...(coldConflicts.length ? { coldConflicts } : {}),
    ...(looks.length ? { looks } : {}),
  };
}

export function wardrobeStateBeforeFloor(
  chat: readonly STMessage[], targetFloor: number, chatMetadata?: Record<string, unknown> | null,
  profiles?: readonly CharTagEntry[],
): ActiveWardrobeEntry[] {
  return wardrobeHistory(chat, targetFloor, chatMetadata, profiles).entries;
}

export function layerOrigin(entry: ActiveWardrobeEntry, layer: GarmentLayer): WardrobeOrigin {
  return entry.origins?.[layer] ?? { source: entry.source, floor: entry.floor };
}

export function currentChatWardrobeEntries(): ActiveWardrobeEntry[] {
  const ctx = getContext();
  const entries = ctx?.chat ? wardrobeStateBeforeFloor(ctx.chat, ctx.chat.length, ctx.chatMetadata) : [];
  if (!factsEnabled() || !ctx) return entries;
  // Preserve the quick editor's raw top override, never serialize inherited layers back into it.
  const manual = readManualWardrobeOverrides(ctx.chatMetadata);
  return entries.map((e) =>
    e.source === 'manual' &&
    manual[e.name] &&
    Object.keys(parseOutfit(manual[e.name]).layers).length === 1 &&
    parseOutfit(manual[e.name]).layers.top
      ? { ...e, outfit: manual[e.name] }
      : e,
  );
}

export function buildRecentWardrobeBlock(
  chat: readonly STMessage[], targetFloor: number, chatMetadata?: Record<string, unknown> | null,
  profiles?: readonly CharTagEntry[],
): string {
  const history = wardrobeHistory(chat, targetFloor, chatMetadata, profiles);
  const target = chat[targetFloor];
  return formatWardrobeBlock(history, target ? prepareTargetText(stripImageTags(target.mes), []).segments : []);
}

export function formatWardrobeBlock(history: WardrobeHistory, segments: readonly TargetSegment[], strict=false): string {
  const opening = wardrobeScene(segments, history.continuing,[],history.initialWorld).points.find(p=>usableLine(p.text));
  const entries = history.entries.flatMap(original => {
    const e =
      strict && original.source !== 'manual'
        ? { ...original, outfit: safeOutfit(original.state) }
        : factsEnabled()
          ? { ...original, outfit: cleanWardrobeNote(original.outfit) }
          : original;
    if (!e.outfit) return [];
    if (opening && !opening.keepOutfit && eraConflict(e.state, sceneEra(opening.narrative), history.era)) return [];
    if (!opening) return [e];
    if (e.source !== 'manual') return invalidates(opening, e.state) ? [] : [e];
    if (!e.origins && !e.conditionOrigins) return [e];
    // 混合覆盖在转场时只保留手动部分，不能让自动继承的旧衣借用手动豁免。
    const layers = { ...e.state.layers };
    const conditions = { ...e.state.conditions };
    const inherited = emptyWardrobe();
    for (const k of LAYER_ORDER) if (e.origins?.[k]) {
      inherited.layers[k] = layers[k];
      delete layers[k];
    }
    for (const k of Object.keys(e.conditionOrigins ?? {}) as Condition[]) {
      inherited.conditions[k] = conditions[k];
      delete conditions[k];
    }
    if (!invalidates(opening, inherited)) return [e];
    const outfit = outfitText({ ...e.state, layers, conditions, notes: undefined });
    return outfit ? [{ ...e, outfit }] : [];
  }).slice(0, MAX_CHARACTERS);
  if (opening?.away || !entries.length) return '';

  const lines: string[] = [
    '【角色当前衣着与状态库】[floor-persisted wardrobe ledger before this floor; NOT permanent profile]',
    '用法：',
    '1. 同一连续剧情/同一天内（换房间、短时过场、中间无图或脸部特写）：必须逐字沿用下方精确英文穿搭与状态，不得随意换款或吞掉裙裤袜鞋；本楼中途发生脱衣/换装/湿破从对应 P 起更新。',
    '2. 跨日或明显换场不兼容（如前晚裸睡/睡衣/浴袍/泳衣/湿透，而本楼已到次日出门、上班、上学、见客或公共场合，且正文未写“仍穿昨晚那件/没换衣服”）：严禁把裸身、睡衣、浴袍、泳衣或湿透旧衣带入新场合，必须按本楼时代、角色身份与新场合自动换上一套合理完整的服装！',
    '3. 回忆/梦境/旧照按当时衣着画，绝不覆盖现时衣着；本楼结束后请在 JSON 顶层 `"wardrobe"` 中更新本楼新出场或楼末穿着/状态发生变化的每位角色最新穿着（供下一楼直接继承）。',
  ];

  for (const item of entries) {
    const tag =
      item.source === 'manual'
        ? '手动设定'
        : item.source === 'floor'
          ? `第${item.floor}楼楼末`
          : `第${item.floor}楼旧图延续`;
    lines.push(`- ${item.name}（${tag}）：${item.outfit}`);
  }

  return lines.join('\n');
}

function onlyStale(state: WardrobeState) {
  return (
    !Object.values(state.conditions).some(Boolean) && Object.values(state.layers).every((v) => v.state === 'stale')
  );
}
/** This identifier invalidates optional evidence. It never grants permission to write. */
export const storyKey = storyStamp;
const evidenceSize = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;
function checkedEvidence(raw: unknown, source: string): SavedEvidence | undefined {
  if (!raw || typeof raw !== 'object') return;
  const data = raw as SavedEvidence;
  if (
    data.rev !== 1 ||
    data.sourceKey !== storyKey(source) ||
    !['dream', 'memory', 'main'].includes(data.carry) ||
    !Array.isArray(data.facts) ||
    !Array.isArray(data.props) ||
    data.facts.length + data.props.length > 160
  )
    return;
  const person = (v: unknown) =>
    typeof v === 'string' && v.length <= 64 && safeName(v) && !/[\u0000-\u001f]/.test(v);
  const p = (v: unknown) => typeof v === 'string' && /^P[1-9]\d{0,7}$/.test(v);
  const out: SavedEvidence = {
    rev: 1,
    sourceKey: data.sourceKey,
    carry: data.carry,
    facts: [],
    props: [],
    ...(data.limited === true ? { limited: true } : {}),
  };
  for (const f of data.facts) {
    if (!f || !person(f.who) || !p(f.p) || (f.value !== null && typeof f.value !== 'string')) return;
    if (
      f.kind === 'look' &&
      (f.value === null || /^(black|blue|dark blue|blonde|pink|red|white|green) hair$/.test(f.value))
    )
      out.facts.push({ p: f.p, kind: 'look', who: f.who, value: f.value });
    else if (
      f.kind === 'zone' &&
      ['hand', 'hair', 'face', 'foot', 'leg', 'arm', 'body'].includes(f.site) &&
      ['wet', 'sweat', 'tearTrail', 'blood', 'dust', 'stain', 'swelling', 'bruise', 'disheveled'].includes(
        f.condition,
      ) &&
      (f.value === null || /^(blood|dusty|wet|tear trails|dirty|sweat|swollen|bruise|messy)$/.test(f.value))
    )
      out.facts.push({
        p: f.p,
        kind: 'zone',
        who: f.who,
        site: f.site,
        condition: f.condition,
        value: f.value,
        ...(witnessesEnabled() && (f.side === 'left' || f.side === 'right') ? { side: f.side } : {}),
      });
    else return;
  }
  for (const o of data.props) {
    if (
      !o ||
      !p(o.p) ||
      !['umbrella', 'camera', 'book', 'pass', 'schedule', 'phone', 'coat', 'cup', 'bag'].includes(o.item) ||
      !['held', 'broken', 'placed', 'shared'].includes(o.status) ||
      (o.status === 'held' ? !person(o.owner) : o.owner !== undefined)
    )
      return;
    out.props.push({ p: o.p, item: o.item, status: o.status, owner: o.owner });
  }
  return evidenceSize(out) <= 8192 ? out : undefined;
}
export function packEvidence(tape: FloorEvidence, source: string) {
  const data: SavedEvidence = {
    rev: 1,
    sourceKey: storyKey(source),
    carry: tape.carry === 'memory' ? 'memory' : tape.continuing ? 'dream' : 'main',
    facts: [],
    props: [],
  };
  const facts = new Map<string, CarryData['facts'][number]>(),
    props = new Map<string, CarryData['props'][number]>();
  for (const p of tape.points) {
    if (p.away) continue;
    if (p.day) {
      for (const [key, f] of facts) {
        if (!nextEnabled() || f.kind !== 'zone' || !['bruise', 'swelling'].includes(f.condition))
          facts.delete(key);
      }
      props.clear();
    }
    for (const f of p.facts)
      facts.set(JSON.stringify([f.who, f.kind, f.kind === 'zone' ? [f.site, f.condition, f.side] : null]), f);
    for (const o of p.props) {
      if (
        nextEnabled() &&
        (o.instance ||
          ['hidden', 'offered'].includes(o.status) ||
          ['mask', 'knife', 'fork', 'photo'].includes(o.item))
      )
        continue;
      props.set(o.item, o);
    }
  }
  data.facts = [...facts.values()].sort((a, b) => Number(a.value !== null) - Number(b.value !== null));
  data.props = [...props.values()];
  if (
    !data.facts.length &&
    !data.props.length &&
    !tape.mixed &&
    !tape.points.some((p) => p.events.some((e) => e.op === 'world') || /醒来|回到现实/.test(p.text))
  )
    return;
  if (data.facts.length > 160 || evidenceSize(data) > 8192) {
    data.limited = true;
    data.facts = data.facts.filter((f) => f.kind === 'look' || f.value === null);
    if (evidenceSize(data) > 8192) data.facts = data.facts.filter((f) => f.value === null);
  }
  return checkedEvidence(data, source);
}

/** v1 stores normal projections. The optional extension carries instance keys and barriers. */
export function withContinuity(
  delta: WardrobeFloorDelta | null,
  tape: FloorEvidence,
  source: string,
  swipe: number,
  branchKey = '',
) {
  if (!nextEnabled()) return delta;
  let props: CarryData['props'] = [];
  for (const point of tape.points) {
    if (point.away) continue;
    if (point.day) props = [];
    for (const obj of point.props) {
      const key = obj.instance ?? obj.item;
      if (
        witnessesEnabled() &&
        obj.status === 'held' &&
        props.some((o) => (o.instance ?? o.item) === key && o.status === 'broken')
      )
        continue;
      props = props.filter((o) => (o.instance ?? o.item) !== key);
      props.push(obj);
    }
  }
  if (!delta && !props.length) return null;
  const out = delta?.states
    ? delta
    : wardrobeDelta(
        new Map(
          Object.entries(delta?.entries ?? {}).map(([name, value]) => [name, parseOutfit(value, true)]),
        ),
        swipe,
      );
  const epochs = Object.entries(out.states ?? {}).map(([actor, state]) => ({
    actor,
    epoch: tape.points.filter((p) => !p.away && p.change && p.subjects.includes(actor)).length,
    suspended: LAYER_ORDER.filter((k) => state.layers[k]?.state === 'stale'),
  }));
  const c: ContinuitySidecar = {
    rev: 2,
    activeSwipe: swipe,
    branchKey,
    sourceKey: storyKey(source),
    epochs,
    objects: props,
  };
  if (props.length > 128 || evidenceSize(c) > 8100) {
    c.objects = [];
    c.limited = true;
  }
  if (c.epochs.length > 32 || evidenceSize(c) > 8100) {
    c.epochs = [];
    c.limited = true;
  }
  return { ...out, continuity: c };
}
function readContinuity(
  raw: unknown,
  swipe: number,
  source: string,
  states: ReadonlyMap<string, WardrobeState>,
) {
  if (!raw || typeof raw !== 'object') return;
  const c = raw as ContinuitySidecar;
  if (
    c.rev !== 2 ||
    c.activeSwipe !== swipe ||
    typeof c.branchKey !== 'string' ||
    !/^$|^root$|^\d+-[\da-f]+$/.test(c.branchKey) ||
    c.sourceKey !== storyKey(source) ||
    !Array.isArray(c.objects) ||
    !Array.isArray(c.epochs) ||
    c.objects.length > 128 ||
    c.epochs.length > 32 ||
    evidenceSize(c) > 8192
  )
    return;
  const valid = (s: unknown): s is string => typeof s === 'string' && s.length <= 64 && safeName(s);
  if (
    (c.limited !== undefined && c.limited !== true) ||
    new Set(c.epochs.map((x) => x?.actor)).size !== c.epochs.length ||
    c.epochs.some(
      (x) =>
        !x ||
        !valid(x.actor) ||
        !states.has(x.actor) ||
        !Number.isSafeInteger(x.epoch) ||
        x.epoch < 0 ||
        !Array.isArray(x.suspended) ||
        x.suspended.some(
          (k) => !LAYER_ORDER.includes(k) || states.get(x.actor)?.layers[k]?.state !== 'stale',
        ),
    )
  )
    return;
  for (const x of c.objects) {
    if (
      !x ||
      !/^P[1-9]\d{0,7}$/.test(x.p) ||
      !['hidden', 'offered', 'held', 'shared', 'broken', 'placed'].includes(x.status) ||
      ![
        'book',
        'coat',
        'phone',
        'umbrella',
        'camera',
        'cup',
        'bag',
        'pass',
        'schedule',
        'fork',
        'mask',
        'knife',
        'photo',
      ].includes(x.item) ||
      (x.status === 'held' ? !valid(x.owner) : x.owner !== undefined) ||
      (x.instance !== undefined && x.instance !== x.item + '@' + x.owner) ||
      (x.holders !== undefined &&
        (x.status !== 'shared' ||
          !Array.isArray(x.holders) ||
          x.holders.length > 32 ||
          !x.holders.every(valid)))
    )
      return;
  }
  return c;
}
