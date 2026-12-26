import { getContext, isAiStoryMessage, type STMessage } from '@/st/context';
import {
  FORBIDDEN_SUBTAG,
  imageTagKind,
  parseImageTagContent,
  parseImageTags,
  stripImageTags,
} from '@/st/imageTagRegex';

import { charTagsBeforeFloor, type CharTagEntry } from '@/state/charTags';
import { CharIdentityIndex } from '@/state/charIdentity';
import { prepareTargetText, type TargetSegment } from './clean';
import { incompatibleOutfit, invalidates, nonRealFrame, wardrobeScene } from './wardrobeScene';
import {
  LAYER_ORDER, RE_MALE_STABLE_TRAIT, emptyWardrobe, hasWardrobe, layerTokens, mergeWardrobe,
  outfitText, parseOutfit, readState, staleWardrobe, type Condition, type GarmentLayer, type WardrobeState,
} from './wardrobeLayers';
export type { GarmentLayer, WardrobeState, LayerStatus, LayerRecord } from './wardrobeLayers';

/** v1 entries 保留旧版可读投影。states 保存本楼实际变化，禁止把旧前缀烘焙到后楼。 */
export const BBI_WARDROBE_EXTRA_KEY = 'bbiWardrobeState';
export const WARDROBE_META_OVERRIDE_KEY = 'baibai_image_wardrobe_overrides';
/** 只存解除覆盖的层名。每次回放从活跃分支重取，绝不把某次 swipe 的内容冻结进手动表。 */
const INHERIT_KEY = 'baibai_image_wardrobe_inherited_layers';

export interface WardrobeFloorDelta {
  v: 1;
  swipe: number;
  states?: Record<string, WardrobeState>;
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
  const cleaned = raw.trim().replace(/[\r\n]+/g, ' ').slice(0, 320);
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
    const text = sanitizeWardrobeText(v);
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
  const patches = [...states].filter(([, s]) => hasWardrobe(s)).slice(0, 32);
  const prior = new Map(previous.filter(e => e.source !== 'manual').map(e => [e.name, e.state]));
  return {
    v: 1, swipe,
    // 旧插件只会取最后一条字符串，故给它完整投影。新版独占读取稀疏 states，换分支重新合并。
    entries: Object.fromEntries(patches.map(([name, state]) => [
      name, outfitText(mergeWardrobe(prior.get(name) ?? emptyWardrobe(), state)),
    ])),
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
  for (const [k, v] of Object.entries(obj.entries as Record<string, unknown>)) {
    const name = k.trim();
    const text = sanitizeWardrobeText(v);
    if (!safeName(name) || !text) continue;
    entries[name] = text;
    count += 1;
  }
  if (obj.states && typeof obj.states === 'object' && !Array.isArray(obj.states)) {
    const states = new Map<string, WardrobeState>();
    for (const [name, rawState] of Object.entries(obj.states).slice(0, 32)) {
      const state = readState(rawState);
      if (state && safeName(name)) states.set(name, state);
    }
    const boundary = obj.reset === 'day' || obj.reset === 'public' ? obj.reset : undefined;
    return { v: 1, swipe: storedSwipe, entries, states: Object.fromEntries(states),
      ...(typeof obj.continuing === 'boolean' ? { continuing: obj.continuing } : {}),
      ...(boundary ? { reset: boundary } : {}) };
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
  names.add(name);
  return name;
}

export interface WardrobeHistory {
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
function replay(
  chat: readonly STMessage[], targetFloor: number, meta: Record<string, unknown> | null | undefined,
  profiles: readonly CharTagEntry[], limit: number, imagesOnly = false,
) {
  const names = new CharIdentityIndex(profiles);
  const ledger = new Map<string, ActiveWardrobeEntry>();
  const fallback = new Map<string, CharacterWardrobeSnapshot>();
  const floors: number[] = [];
  for (let i = 0; i < Math.min(targetFloor, chat.length); i++) {
    const msg = chat[i];
    // 旧存档中也有空正文、仅含有效增量的楼。
    if ((!imagesOnly && msg?.extra?.[BBI_WARDROBE_EXTRA_KEY]) || isAiStoryMessage(msg)) floors.push(i);
  }
  const from = floors[Math.max(0, floors.length - Math.max(1, limit))] ?? 0;
  let continuing = false;
  for (const floor of floors) {
    const message = chat[floor];
    const delta = imagesOnly ? null : readWardrobeFloorDelta(message);
    const initialAway = continuing;
    const scene = wardrobeScene(prepareTargetText(stripImageTags(message.mes), []).segments, initialAway);
    continuing = delta?.continuing ?? scene.continuing;
    if (initialAway && delta?.continuing === undefined && scene.points.every(point => point.away)) continue;
    const boundaries = delta?.states
      ? [{ day: delta.reset === 'day', publicScene: delta.reset === 'public' }]
      : scene.points;
    const expired = new Map<string, WardrobeState>();
    for (const point of boundaries) {
      if (!point.day && !point.publicScene) continue;
      for (const [key, entry] of ledger) {
        if (!invalidates(point, entry.state)) continue;
        expired.set(key, entry.state);
        ledger.set(key, { name: key, source: 'floor', floor, state: staleWardrobe(), outfit: '' });
      }
      for (const [key, snap] of fallback) {
        if (!invalidates(point, snap.state)) continue;
        fallback.delete(key);
        if (!ledger.has(key)) ledger.set(key, { name: key, source: 'floor', floor, state: staleWardrobe(), outfit: '' });
      }
    }
    // 新存档即使没有人物也保留空 states，禁止将被隔离的帧或后加的选段重新当成旧图。
    const images = !delta?.states && (floor >= from || !!delta) && /<bbi_image>/i.test(message.mes)
      ? legacyFrames(message, initialAway) : [];
    const isolated = scene.mixed || images.some(frame => frame.foreign);
    if (delta && (delta.states || !isolated)) {
      const changes = delta.states ?? Object.fromEntries(Object.entries(delta.entries)
        .map(([n, raw]) => [n, parseOutfit(raw, true)]));
      for (const [spelling, patch] of Object.entries(changes)) {
        const name = wardrobeName(names, spelling);
        if (!name || !hasWardrobe(patch)) continue;
        if (!delta.states && expired.has(name) && incompatibleOutfit(patch) &&
          outfitText(expired.get(name)!) === outfitText(patch) && !scene.points.some(p => p.change)) continue;
        const prev = ledger.get(name);
        const state = mergeWardrobe(prev?.state ?? emptyWardrobe(), patch);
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
        ledger.set(name, { name, state, outfit: outfitText(state), floor, source: 'floor', origins, conditionOrigins });
      }
    }
    if (floor < from) continue;
    for (const { content, foreign } of images) {
      if (foreign) continue;
      for (const ch of content.characters) {
        const name = wardrobeName(names, ch.name);
        if (name) rememberLegacy(fallback, name, ch.tag, floor);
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
    const entry: ActiveWardrobeEntry = { name, outfit, state, floor: -1, source: 'manual' };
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

  const entries = [...ledger.values()].sort((a, b) =>
    Number(b.source === 'manual') - Number(a.source === 'manual') || b.floor - a.floor);
  return { entries, continuing, fallback };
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
  const { entries, continuing } = replay(chat, targetFloor, chatMetadata, profiles, MAX_FALLBACK_AI_FLOORS);
  return { entries, continuing };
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
  return ctx?.chat ? wardrobeStateBeforeFloor(ctx.chat, ctx.chat.length, ctx.chatMetadata) : [];
}

export function buildRecentWardrobeBlock(
  chat: readonly STMessage[], targetFloor: number, chatMetadata?: Record<string, unknown> | null,
  profiles?: readonly CharTagEntry[],
): string {
  const history = wardrobeHistory(chat, targetFloor, chatMetadata, profiles);
  const target = chat[targetFloor];
  return formatWardrobeBlock(history, target ? prepareTargetText(stripImageTags(target.mes), []).segments : []);
}

export function formatWardrobeBlock(history: WardrobeHistory, segments: readonly TargetSegment[]): string {
  const opening = wardrobeScene(segments, history.continuing).points[0];
  const entries = history.entries.flatMap(e => {
    if (!e.outfit) return [];
    if (!opening || !invalidates(opening, e.state)) return [e];
    if (e.source !== 'manual') return [];
    if (!e.origins) return [e];
    // 混合覆盖在转场时只保留手动部分，不能让自动继承的旧衣借用手动豁免。
    const layers = { ...e.state.layers };
    for (const k of LAYER_ORDER) if (e.origins[k]) delete layers[k];
    const outfit = outfitText({ ...e.state, layers });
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
