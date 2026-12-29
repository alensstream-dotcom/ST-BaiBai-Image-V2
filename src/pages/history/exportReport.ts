import { strToU8, zipSync } from 'fflate';

import {
  latestEntry,
  latestStaleEntry,
  promptHash,
  readStore,
  type BbiImageEntry,
} from '@/floor/storage';
import type { GenerationMeta } from '@/generationMeta';
import { isAiStoryMessage, type STContext, type STMessage } from '@/st/context';
import {
  parseImageTagContent,
  parseImageTags,
  stripImageTags,
  type ImageTagContent,
} from '@/st/imageTagRegex';
import type { HistoryRecord, ImageRecord, LlmRecord } from '@/state/history';
import {
  activeComfyPreset,
  activeNaiPlan,
  activeOrientationLock,
  getTagGenChannel,
  settings,
} from '@/state/settings';
import { findV3StateBeforeFloor, readV3FloorState } from '@/v3/storyStore';
import type { V3FloorStateExtra, WardrobeFrameDiagnostic } from '@/v3/types';
import { PLUGIN_VERSION } from '@/version';

export const EXPORT_SCHEMA_VERSION = 1;

export interface ExportRuntimeSnapshot {
  pluginVersion: string;
  backend: string;
  imageModel: string;
  orientationLock: string;
  pipelineVersion: string;
  v3CallMode: string;
  minImages: number;
  maxImages: number;
  tagGenChannelName: string;
  tagGenModel: string;
}

export interface ExportableFloorOption {
  floor: number;
  tagCount: number;
  imageCount: number;
  historyCount: number;
  preview: string;
}

export interface ExportSlotImage {
  path: string;
  stale: boolean;
  seed: number | null;
  status: BbiImageEntry['status'];
  createdAt: number;
  meta?: GenerationMeta;
  /** ZIP 导出时回填包内相对路径（如 images/F87_0.png）。 */
  zipFile?: string;
}

export interface ExportSlotItem {
  seq: number;
  hash: string;
  rawTag: string;
  parsed: ImageTagContent;
  proseContext: {
    before: string;
    after: string;
  };
  image: ExportSlotImage | null;
  diagnosticShotId?: string;
}

export interface FloorDiagnosticReport {
  schemaVersion: typeof EXPORT_SCHEMA_VERSION;
  kind: 'floor_diagnostic';
  meta: {
    exportedAt: string;
    pluginVersion: string;
    chatId: string;
    characterName: string;
    floor: number;
    swipeId: number;
    totalFloors: number;
    userNote: string;
    runtime: ExportRuntimeSnapshot;
  };
  story: {
    cleanText: string;
    rawText: string;
    prevFloorTail: string;
  };
  slots: ExportSlotItem[];
  v3State: {
    before: V3FloorStateExtra | null;
    after: V3FloorStateExtra | null;
  };
  historyRecords: {
    llm: LlmRecord[];
    image: ImageRecord[];
  };
  imageFetchErrors?: Array<{ seq: number; path: string; error: string }>;
}

export interface MultiFloorDiagnosticReport {
  schemaVersion: typeof EXPORT_SCHEMA_VERSION;
  kind: 'multi_floor_diagnostic';
  meta: {
    exportedAt: string;
    pluginVersion: string;
    chatId: string;
    characterName: string;
    floors: number[];
    floorCount: number;
    totalSlots: number;
    totalImages: number;
    totalFloors: number;
    userNote: string;
    runtime: ExportRuntimeSnapshot;
  };
  floors: FloorDiagnosticReport[];
  imageFetchErrors?: Array<{ floor: number; seq: number; path: string; error: string }>;
}

export interface HistoryBatchReport {
  schemaVersion: typeof EXPORT_SCHEMA_VERSION;
  kind: 'history_batch' | 'single_record';
  meta: {
    exportedAt: string;
    pluginVersion: string;
    chatId: string;
    characterName: string;
    filter: string;
    count: number;
    runtime: ExportRuntimeSnapshot;
  };
  records: HistoryRecord[];
}

/** 从任意请求历史条目提取对应的楼层号（无楼层关联返回 null）。 */
export function extractFloorFromRecord(record: HistoryRecord): number | null {
  if (record.kind === 'image') {
    return Number.isInteger(record.floor) && record.floor >= 0 ? record.floor : null;
  }
  const m = record.source.match(/第\s*(\d+)\s*楼/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

/** 采集脱敏运行环境快照（严格不包含任何 API Key、Token 或自定义地址）。 */
export function collectRuntimeSnapshot(): ExportRuntimeSnapshot {
  const backend = settings.defaultBackend;
  const imageModel = backend === 'nai'
    ? activeNaiPlan().model
    : backend === 'comfyui'
      ? activeComfyPreset().name
      : backend;
  const tagCh = getTagGenChannel();
  return {
    pluginVersion: PLUGIN_VERSION,
    backend,
    imageModel,
    orientationLock: activeOrientationLock(),
    pipelineVersion: 'v3',
    v3CallMode: settings.autoTag.v3CallMode ?? 'single',
    minImages: settings.autoTag.minImages,
    maxImages: settings.autoTag.maxImages,
    tagGenChannelName: tagCh ? tagCh.name : '跟随主 API',
    tagGenModel: tagCh ? tagCh.model : '',
  };
}

function safeFileSegment(text: string, fallback: string): string {
  const cleaned = text
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f\s]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return cleaned || fallback;
}

function timestampStamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
}

export function buildExportFileName(
  kind: 'floor_zip' | 'floor_json' | 'multi_floor_zip' | 'multi_floor_json' | 'history_json' | 'record_json',
  opts: { floor?: number; floors?: readonly number[]; recordId?: number; characterName?: string; now?: Date } = {},
): string {
  const stamp = timestampStamp(opts.now);
  const charPart = opts.characterName ? `${safeFileSegment(opts.characterName, 'chat')}-` : '';
  if (kind === 'floor_zip') return `bbi-${charPart}F${opts.floor ?? 0}-${stamp}.zip`;
  if (kind === 'floor_json') return `bbi-${charPart}F${opts.floor ?? 0}-${stamp}.json`;
  if (kind === 'multi_floor_zip' || kind === 'multi_floor_json') {
    const ext = kind === 'multi_floor_zip' ? 'zip' : 'json';
    const sorted = [...new Set((opts.floors ?? []).filter(n => Number.isInteger(n) && n >= 0))].sort((a, b) => a - b);
    if (sorted.length <= 1) {
      return `bbi-${charPart}F${sorted[0] ?? opts.floor ?? 0}-${stamp}.${ext}`;
    }
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const isContiguous = last - first + 1 === sorted.length;
    const rangePart = isContiguous ? `F${first}-F${last}` : `F${first}-F${last}-${sorted.length}floors`;
    return `bbi-${charPart}${rangePart}-${stamp}.${ext}`;
  }
  if (kind === 'record_json') return `bbi-record-${opts.recordId ?? 0}-${stamp}.json`;
  return `bbi-${charPart}history-${stamp}.json`;
}

/**
 * 解析用户手输的楼层范围表达式（支持单楼、区间、中英文分隔符混写），如：
 * "72, 73, 95" / "121-130" / "50、70~73，120"。返回去重升序的合法楼层号数组。
 */
export function parseFloorSelectionInput(expr: string, maxFloor?: number): number[] {
  const out = new Set<number>();
  const tokens = String(expr ?? '')
    .split(/[,，、;；\s]+/)
    .map(s => s.trim())
    .filter(Boolean);
  for (const token of tokens) {
    const rangeMatch = token.match(/^F?(\d+)\s*[-~～到至]\s*F?(\d+)$/i);
    if (rangeMatch) {
      let a = Number(rangeMatch[1]);
      let b = Number(rangeMatch[2]);
      if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b)) continue;
      if (a > b) [a, b] = [b, a];
      const upper = maxFloor !== undefined ? Math.min(b, maxFloor) : b;
      // 防止误输超大区间卡死，单段最多展开 2000 楼
      const cap = Math.min(upper, a + 2000);
      for (let f = Math.max(0, a); f <= cap; f++) out.add(f);
      continue;
    }
    const singleMatch = token.match(/^F?(\d+)$/i);
    if (singleMatch) {
      const n = Number(singleMatch[1]);
      if (Number.isSafeInteger(n) && n >= 0 && (maxFloor === undefined || n <= maxFloor)) {
        out.add(n);
      }
    }
  }
  return [...out].sort((a, b) => a - b);
}

function countFloorImages(message: STMessage): number {
  const store = readStore(message);
  if (!store) return 0;
  const swipeId = message.swipe_id ?? 0;
  const tags = parseImageTags(message.mes ?? '');
  let count = 0;
  for (let seq = 0; seq < tags.length; seq++) {
    const hash = promptHash(tags[seq]);
    const entry = latestEntry(store, swipeId, hash, seq) ?? latestStaleEntry(store, swipeId, hash, seq);
    if (entry?.path) count++;
  }
  return count;
}

/** 列出当前聊天中可导出的楼层（倒序，最新楼在前），即使刷新清空内存历史也依然可选。 */
export function listExportableFloors(
  ctx: STContext | null,
  historyRecords: readonly HistoryRecord[],
): ExportableFloorOption[] {
  const historyByFloor = new Map<number, number>();
  for (const r of historyRecords) {
    const f = extractFloorFromRecord(r);
    if (f !== null) historyByFloor.set(f, (historyByFloor.get(f) ?? 0) + 1);
  }

  const chat = ctx?.chat ?? [];
  const floors = new Set<number>(historyByFloor.keys());
  for (let i = 0; i < chat.length; i++) {
    const m = chat[i];
    if (!isAiStoryMessage(m)) continue;
    const tags = parseImageTags(m.mes);
    if (tags.length > 0 || readV3FloorState(m) || i === chat.length - 1) {
      floors.add(i);
    }
  }

  const result: ExportableFloorOption[] = [];
  for (const floor of [...floors].sort((a, b) => b - a)) {
    const msg = chat[floor];
    const mes = msg?.mes ?? '';
    const tagCount = msg ? parseImageTags(mes).length : 0;
    const imageCount = msg ? countFloorImages(msg) : 0;
    const clean = stripImageTags(mes).replace(/\s+/g, ' ').trim();
    result.push({
      floor,
      tagCount,
      imageCount,
      historyCount: historyByFloor.get(floor) ?? 0,
      preview: clean.slice(0, 32) + (clean.length > 32 ? '…' : ''),
    });
  }
  return result;
}

function extractSlotProseContext(rawMes: string, rawTag: string, searchFrom: number): {
  before: string;
  after: string;
  offset: number;
  nextCursor: number;
} {
  const idx = rawMes.indexOf(rawTag, searchFrom);
  if (idx < 0) return { before: '', after: '', offset: idx, nextCursor: searchFrom };
  const beforeSlice = stripImageTags(rawMes.slice(Math.max(0, idx - 700), idx)).trim();
  const afterSlice = stripImageTags(rawMes.slice(idx + rawTag.length, idx + rawTag.length + 500)).trim();
  return {
    before: beforeSlice.slice(-450),
    after: afterSlice.slice(0, 350),
    offset: idx,
    nextCursor: idx + rawTag.length,
  };
}

type MatchableWardrobeDiagnostic = WardrobeFrameDiagnostic & { promptHash?: string; sourceLine?: number };

const FRAMING_TAG = /^(?:(?:extreme )?close ?up|portrait|upper body|lower body|(?:wide )?medium shot|cowboy shot|full body|wide shot|long shot)$/;

function wardrobeSignature(names: string[], framing: string): string {
  const cast = [...new Set(names.map(name => name.trim().toLowerCase()).filter(Boolean))].sort();
  return JSON.stringify([cast, framing]);
}

function linkWardrobeDiagnostics(
  slots: ExportSlotItem[],
  sourceLines: Array<number | undefined>,
  diagnostics: readonly MatchableWardrobeDiagnostic[],
): void {
  const normalizeFraming = (text: string) => text.trim().toLowerCase().replace(/[_\s-]+/g, ' ').replace(/close ?up/g, 'close up');
  const slotSignatures = slots.map(({ parsed }) => wardrobeSignature(
    parsed.characters.map(character => character.name),
    parsed.tag.split(',').map(normalizeFraming).find(tag => FRAMING_TAG.test(tag)) ?? '',
  ));
  const available = new Set(diagnostics.filter(diagnostic => typeof diagnostic?.shotId === 'string' && diagnostic.shotId));
  const passes: Array<(diagnostic: MatchableWardrobeDiagnostic, slot: ExportSlotItem) => boolean> = [
    (diagnostic, slot) => diagnostic.promptHash === slot.hash,
    (diagnostic, slot) => !diagnostic.promptHash && diagnostic.sourceLine !== undefined &&
      diagnostic.sourceLine === sourceLines[slot.seq],
    (diagnostic, slot) => slot.parsed.kind !== 'comic' && (!diagnostic.promptHash || diagnostic.promptHash === slot.hash) &&
      (diagnostic.sourceLine === undefined || diagnostic.sourceLine === sourceLines[slot.seq]) &&
      Array.isArray(diagnostic.actors) && typeof diagnostic.framing === 'string' &&
      wardrobeSignature(diagnostic.actors.map(actor => actor.canonical), normalizeFraming(diagnostic.framing)) ===
        slotSignatures[slot.seq],
  ];

  // Resolve stronger matches across the entire floor before consulting weaker evidence.
  for (const matches of passes) {
    const unmatched = slots.filter(slot => slot.diagnosticShotId === undefined);
    const pairs = unmatched.map(slot => ({ slot, candidates: [...available].filter(diagnostic => matches(diagnostic, slot)) }));
    for (const { slot, candidates } of pairs) {
      if (candidates.length !== 1) continue;
      const [diagnostic] = candidates;
      if (pairs.some(pair => pair.slot !== slot && pair.candidates.includes(diagnostic))) continue;
      slot.diagnosticShotId = diagnostic.shotId;
      available.delete(diagnostic);
    }
  }
}

function findPrevFloorTail(chat: readonly STMessage[], floor: number): string {
  for (let i = Math.min(floor, chat.length) - 1; i >= 0; i--) {
    if (!isAiStoryMessage(chat[i])) continue;
    const clean = stripImageTags(chat[i].mes).trim();
    if (clean) return clean.slice(-800);
  }
  return '';
}

function cloneHistoryRecord(record: HistoryRecord, includeLlmMessages: boolean): HistoryRecord {
  if (record.kind === 'llm') {
    return {
      ...record,
      messages: includeLlmMessages ? record.messages.map(m => ({ ...m })) : [],
      ...(record.diagnostic ? { diagnostic: JSON.parse(JSON.stringify(record.diagnostic)) } : {}),
    };
  }
  return {
    ...record,
    characters: record.characters.map(c => ({ ...c })),
  };
}

export interface BuildFloorDiagnosticOptions {
  ctx: STContext | null;
  floor: number;
  historyRecords: readonly HistoryRecord[];
  includeLlmMessages?: boolean;
  userNote?: string;
  runtime?: ExportRuntimeSnapshot;
  now?: Date;
}

/** 组装单楼排错诊断报告：剧情原文 + 逐槽提示词/成图 + V3 前后状态 + 关联请求历史。 */
export function buildFloorDiagnosticReport(opts: BuildFloorDiagnosticOptions): FloorDiagnosticReport {
  const {
    ctx,
    floor,
    historyRecords,
    includeLlmMessages = true,
    userNote = '',
    runtime = collectRuntimeSnapshot(),
    now = new Date(),
  } = opts;
  const chat = ctx?.chat ?? [];
  const msg = chat[floor];
  const rawText = typeof msg?.mes === 'string' ? msg.mes : '';
  const cleanText = stripImageTags(rawText).trim();
  const swipeId = msg?.swipe_id ?? 0;
  const imgStore = msg ? readStore(msg) : null;

  const rawTags = parseImageTags(rawText);
  const after = readV3FloorState(msg);
  const sourceLines: Array<number | undefined> = [];
  let sourceLine = 0;
  let cursor = 0;
  const slots: ExportSlotItem[] = rawTags.map((rawTag, seq) => {
    const hash = promptHash(rawTag);
    const parsed = parseImageTagContent(rawTag);
    const ctxSlice = extractSlotProseContext(rawText, rawTag, cursor);
    if (ctxSlice.offset >= 0) {
      const between = rawText.slice(cursor, ctxSlice.offset);
      sourceLine += (between.match(/\r\n|\r|\n/g) ?? []).length;
      // injectImageTags prepends one line break per standalone tag, even on a shared source line.
      if (/[\r\n][\t ]*$/.test(between) && /^[\t ]*(?:\r\n|\r|\n|$)/.test(rawText.slice(ctxSlice.nextCursor))) {
        sourceLine--;
      }
      sourceLines[seq] = sourceLine;
    }
    cursor = ctxSlice.nextCursor;

    const fresh = latestEntry(imgStore, swipeId, hash, seq);
    const staleEntry = fresh ? null : latestStaleEntry(imgStore, swipeId, hash, seq);
    const entry = fresh ?? staleEntry;
    const image: ExportSlotImage | null = entry
      ? {
          path: entry.path,
          stale: !fresh,
          seed: entry.seed,
          status: entry.status,
          createdAt: entry.createdAt,
          ...(entry.meta ? { meta: entry.meta } : {}),
        }
      : null;

    return {
      seq,
      hash,
      rawTag,
      parsed,
      proseContext: { before: ctxSlice.before, after: ctxSlice.after },
      image,
    };
  });
  if (after?.wardrobeDiagnostics?.length) linkWardrobeDiagnostics(slots, sourceLines, after.wardrobeDiagnostics);

  const matched = historyRecords
    .filter(r => extractFloorFromRecord(r) === floor)
    .map(r => cloneHistoryRecord(r, includeLlmMessages))
    .sort((a, b) => a.startedAt - b.startedAt);

  return {
    schemaVersion: EXPORT_SCHEMA_VERSION,
    kind: 'floor_diagnostic',
    meta: {
      exportedAt: now.toISOString(),
      pluginVersion: runtime.pluginVersion,
      chatId: ctx?.getCurrentChatId?.() ?? '',
      characterName: ctx?.name2 ?? '',
      floor,
      swipeId,
      totalFloors: chat.length,
      userNote: userNote.trim(),
      runtime,
    },
    story: {
      cleanText,
      rawText,
      prevFloorTail: findPrevFloorTail(chat, floor),
    },
    slots,
    v3State: {
      before: findV3StateBeforeFloor(chat, floor),
      after,
    },
    historyRecords: {
      llm: matched.filter((r): r is LlmRecord => r.kind === 'llm'),
      image: matched.filter((r): r is ImageRecord => r.kind === 'image'),
    },
  };
}

export interface BuildMultiFloorDiagnosticOptions {
  ctx: STContext | null;
  floors: readonly number[];
  historyRecords: readonly HistoryRecord[];
  includeLlmMessages?: boolean;
  userNote?: string;
  runtime?: ExportRuntimeSnapshot;
  now?: Date;
}

/** 一次性组装多个楼层的排错诊断报告（按楼层号升序，兼顾单楼细节与跨楼连贯排查）。 */
export function buildMultiFloorDiagnosticReport(
  opts: BuildMultiFloorDiagnosticOptions,
): MultiFloorDiagnosticReport {
  const {
    ctx,
    historyRecords,
    includeLlmMessages = true,
    userNote = '',
    runtime = collectRuntimeSnapshot(),
    now = new Date(),
  } = opts;
  const sortedFloors = [...new Set(opts.floors.filter(n => Number.isInteger(n) && n >= 0))].sort((a, b) => a - b);
  const floorReports = sortedFloors.map(floor =>
    buildFloorDiagnosticReport({
      ctx,
      floor,
      historyRecords,
      includeLlmMessages,
      userNote: '',
      runtime,
      now,
    }),
  );
  const totalSlots = floorReports.reduce((sum, r) => sum + r.slots.length, 0);
  const totalImages = floorReports.reduce((sum, r) => sum + r.slots.filter(s => !!s.image?.path).length, 0);

  return {
    schemaVersion: EXPORT_SCHEMA_VERSION,
    kind: 'multi_floor_diagnostic',
    meta: {
      exportedAt: now.toISOString(),
      pluginVersion: runtime.pluginVersion,
      chatId: ctx?.getCurrentChatId?.() ?? '',
      characterName: ctx?.name2 ?? '',
      floors: sortedFloors,
      floorCount: floorReports.length,
      totalSlots,
      totalImages,
      totalFloors: ctx?.chat?.length ?? 0,
      userNote: userNote.trim(),
      runtime,
    },
    floors: floorReports,
  };
}

export function buildHistoryBatchReport(opts: {
  ctx: STContext | null;
  records: readonly HistoryRecord[];
  filter: string;
  kind?: 'history_batch' | 'single_record';
  includeLlmMessages?: boolean;
  runtime?: ExportRuntimeSnapshot;
  now?: Date;
}): HistoryBatchReport {
  const {
    ctx,
    records,
    filter,
    kind = 'history_batch',
    includeLlmMessages = true,
    runtime = collectRuntimeSnapshot(),
    now = new Date(),
  } = opts;
  const cloned = records.map(r => cloneHistoryRecord(r, includeLlmMessages));
  return {
    schemaVersion: EXPORT_SCHEMA_VERSION,
    kind,
    meta: {
      exportedAt: now.toISOString(),
      pluginVersion: runtime.pluginVersion,
      chatId: ctx?.getCurrentChatId?.() ?? '',
      characterName: ctx?.name2 ?? '',
      filter,
      count: cloned.length,
      runtime,
    },
    records: cloned,
  };
}

function imageExtFromPath(imagePath: string): string {
  const m = imagePath.match(/\.([a-zA-Z0-9]+)(?:[?#]|$)/);
  return (m?.[1] || 'png').toLowerCase();
}

function buildReadmeText(report: FloorDiagnosticReport, imageCount: number): string {
  const { meta, slots, historyRecords, imageFetchErrors } = report;
  const lines = [
    `柏宝绘 V2 单楼排错诊断包 (v${meta.pluginVersion})`,
    `========================================`,
    `导出时间：${meta.exportedAt}`,
    `角色/书名：${meta.characterName || '(未知)'}`,
    `聊天 ID：${meta.chatId || '(未知)'}`,
    `目标楼层：第 ${meta.floor} 楼 (swipe ${meta.swipeId}) / 共 ${meta.totalFloors} 楼`,
    `运行环境：后端=${meta.runtime.backend}(${meta.runtime.imageModel}) | 管线=${meta.runtime.pipelineVersion}/${meta.runtime.v3CallMode} | 副API=${meta.runtime.tagGenChannelName}(${meta.runtime.tagGenModel || '主API'})`,
    ...(meta.userNote ? [`用户备注：${meta.userNote}`] : []),
    ``,
    `包内内容：`,
    `- report.json：完整剧情原文、前楼衔接、本楼 ${slots.length} 个槽位提示词、V3 前后场记快照、${historyRecords.llm.length} 条副 API 记录、${historyRecords.image.length} 条生图记录`,
    `- images/：本楼已打包图片 ${imageCount} 张`,
    ...(imageFetchErrors?.length ? [`- 注意：有 ${imageFetchErrors.length} 张图片拉取失败（详情见 report.json 的 imageFetchErrors）`] : []),
    ``,
    `直接把本压缩包发给 AI / 开发者即可一站式定位图文不符、人物/服装穿帮或报错问题。`,
  ];
  return lines.join('\n') + '\n';
}

export type ImageBytesFetcher = (path: string) => Promise<Uint8Array>;

async function defaultFetchImageBytes(imagePath: string): Promise<Uint8Array> {
  const res = await fetch(imagePath);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

/** 将单楼诊断报告与已生成图片打包为 ZIP（level 0 零压缩秒打，手机端不卡主线程）。 */
export async function buildFloorZipArchive(
  report: FloorDiagnosticReport,
  fetchBytes: ImageBytesFetcher = defaultFetchImageBytes,
): Promise<{ bytes: Uint8Array; imageCount: number; failedCount: number }> {
  const cloned: FloorDiagnosticReport = JSON.parse(JSON.stringify(report));
  const files: Record<string, Uint8Array> = {};
  const errors: Array<{ seq: number; path: string; error: string }> = [];
  let imageCount = 0;

  for (const slot of cloned.slots) {
    const imgPath = slot.image?.path;
    if (!imgPath || !slot.image) continue;
    try {
      const bytes = await fetchBytes(imgPath);
      const ext = imageExtFromPath(imgPath);
      const zipFile = `images/F${cloned.meta.floor}_${slot.seq}.${ext}`;
      files[zipFile] = bytes;
      slot.image.zipFile = zipFile;
      imageCount++;
    } catch (err) {
      errors.push({
        seq: slot.seq,
        path: imgPath,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (errors.length) cloned.imageFetchErrors = errors;
  files['README.txt'] = strToU8(buildReadmeText(cloned, imageCount));
  files['report.json'] = strToU8(JSON.stringify(cloned, null, 2));

  // PNG/JPG 本身已压缩，level: 0 避免移动端大体积重压缩卡顿。
  const bytes = zipSync(files, { level: 0 });
  return { bytes, imageCount, failedCount: errors.length };
}

function buildMultiFloorReadmeText(report: MultiFloorDiagnosticReport, imageCount: number): string {
  const { meta, floors, imageFetchErrors } = report;
  const floorListText = floors
    .map(f => {
      const imgs = f.slots.filter(s => !!s.image?.path).length;
      return `  - 第 ${f.meta.floor} 楼：${f.slots.length} 帧 / ${imgs} 张图 / ${f.historyRecords.llm.length} 条副API / ${f.historyRecords.image.length} 条生图`;
    })
    .join('\n');
  const lines = [
    `柏宝绘 V2 多楼层排错诊断包 (v${meta.pluginVersion})`,
    `========================================`,
    `导出时间：${meta.exportedAt}`,
    `角色/书名：${meta.characterName || '(未知)'}`,
    `聊天 ID：${meta.chatId || '(未知)'}`,
    `导出范围：共 ${meta.floorCount} 个楼层 [${meta.floors.map(f => 'F' + f).join(', ')}]`,
    `运行环境：后端=${meta.runtime.backend}(${meta.runtime.imageModel}) | 管线=${meta.runtime.pipelineVersion}/${meta.runtime.v3CallMode} | 副API=${meta.runtime.tagGenChannelName}(${meta.runtime.tagGenModel || '主API'})`,
    ...(meta.userNote ? [`用户备注：${meta.userNote}`] : []),
    ``,
    `各楼层明细：`,
    floorListText || '  (无)',
    ``,
    `包内内容：`,
    `- report.json：全部 ${meta.floorCount} 个楼层的完整剧情、前楼衔接、逐槽提示词、V3 前后场记快照与关联请求记录`,
    `- images/：已打包图片共 ${imageCount} 张（按 images/F{楼层}_{序号}.{ext} 命名）`,
    ...(imageFetchErrors?.length ? [`- 注意：有 ${imageFetchErrors.length} 张图片拉取失败（详情见 report.json 的 imageFetchErrors）`] : []),
    ``,
    `直接把本压缩包或 report.json 发给 AI / 开发者即可一站式排查多楼图文不符与跨楼连贯问题。`,
  ];
  return lines.join('\n') + '\n';
}

/** 将多楼诊断报告与所有已生成图片打包为单个 ZIP（level 0 零压缩秒打）。 */
export async function buildMultiFloorZipArchive(
  report: MultiFloorDiagnosticReport,
  fetchBytes: ImageBytesFetcher = defaultFetchImageBytes,
): Promise<{ bytes: Uint8Array; imageCount: number; failedCount: number }> {
  const cloned: MultiFloorDiagnosticReport = JSON.parse(JSON.stringify(report));
  const files: Record<string, Uint8Array> = {};
  const errors: Array<{ floor: number; seq: number; path: string; error: string }> = [];
  let imageCount = 0;

  for (const floorReport of cloned.floors) {
    for (const slot of floorReport.slots) {
      const imgPath = slot.image?.path;
      if (!imgPath || !slot.image) continue;
      try {
        const bytes = await fetchBytes(imgPath);
        const ext = imageExtFromPath(imgPath);
        const zipFile = `images/F${floorReport.meta.floor}_${slot.seq}.${ext}`;
        files[zipFile] = bytes;
        slot.image.zipFile = zipFile;
        imageCount++;
      } catch (err) {
        errors.push({
          floor: floorReport.meta.floor,
          seq: slot.seq,
          path: imgPath,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  if (errors.length) cloned.imageFetchErrors = errors;
  files['README.txt'] = strToU8(buildMultiFloorReadmeText(cloned, imageCount));
  files['report.json'] = strToU8(JSON.stringify(cloned, null, 2));

  const bytes = zipSync(files, { level: 0 });
  return { bytes, imageCount, failedCount: errors.length };
}

/** 触发浏览器 Blob 文件下载（兼容桌面端与手机浏览器）。 */
export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  // 延迟释放 URL，防止部分移动端浏览器尚未接管下载流就失效。
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function downloadJsonReport(data: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
  triggerBlobDownload(blob, filename);
}

export function downloadZipBytes(bytes: Uint8Array, filename: string): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: 'application/zip' });
  triggerBlobDownload(blob, filename);
}
