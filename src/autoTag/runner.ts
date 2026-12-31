import {
  witnessPolicy,
  witnessesEnabled,
  factPolicy,
  factsEnabled,
  shotPolicy,
  shotsEnabled,
} from './visibilityMask';
import {
  inferBeat,
  beatSlice,
  candidateAt,
  containsFutureQuote,
  collectEvidence,
  realOps,
} from './storyEvidence';
import {
  shotIssue,
  selectShots,
  compareProjection,
  independentRevision,
  failedRevisions,
  chooseVerification,
  newConflicts,
  verifyLimits,
  vetFixes,
  continuityPolicy,
  deadlineMs,
  withDeadline,
  finalizeProjection,
  previewFloor,
} from './frameDecision';
import { requestCompletion, requestViaMainApi, requestViaPreset } from '@/api/client';
import type { BypassRequestOptions } from '@/api/bypassTransport';
import {
  detectRecommendedOuterFilterTier,
  getRememberedOuterFilterTier,
  isContentFilterError,
  isSilentSparseFilterError,
  isSilentZeroFilterError,
  rememberOuterFilterTier,
  sanitizeMessagesForOuterFilter,
  type OuterFilterTier,
} from '@/api/outerFilter';
import { runV3FloorPipeline, runV3SingleCallPipeline, type V3FloorPipelineParams } from '@/v3/pipeline';
import { BBI_V3_STATE_EXTRA_KEY, makeV3FloorStateExtra, readV3StoreBeforeFloor } from '@/v3/storyStore';
import type { V3CallMode, V3FloorStateExtra } from '@/v3/types';
import { readBookMemoryBeforeFloor } from '@/autoTag/bookMemory';
import { relocateProof, captureRunVersion, RunGuard } from '@/autoTag/runGuard';
import {
  conflictsWithLook,
  alignProposal,
  admitAppearance,
  bindFrameCharacters,
  guardAppearance,
  guardProfileOps,
  omitUntimedChanges,
} from '@/autoTag/appearanceGuard';
import { CharIdentityIndex, branchKeys, nameKey } from '@/state/charIdentity';
import { attachConsistencyDiagnostic, safeHistory } from '@/state/history';
import {
  recordShots,
  recordFactDecision,
  countCalls,
  recordReview,
  appliedReasons,
  traceDecision,
  createDiagnostic,
  recordAppearance,
  wardrobeChanges,
} from './consistencyDiagnostic';
import {
  applyCharRefs,
  buildLibraryText,
  entriesAtPosition,
  resolveCharAnchors,
  type PositionedCharOp,
} from '@/autoTag/charAnchors';
import { prepareTargetText } from '@/autoTag/clean';
import {
  assignFocusImages,
  buildFocusTaskNote,
  buildWholeTaskNote,
  focusStripTags,
  groupFocusSegments,
  groupRangeLabel,
  injectFocusedTags,
  type FocusInjection,
  type FocusSelection,
} from '@/autoTag/focusPlan';
import {
  extractVerifierJson,
  evidenceWindow,
  applyGroundingFixes,
  buildGroundingVerifyMessages,
  buildGroundingWindow,
  previousSceneHandover,
} from '@/autoTag/groundingVerifier';
import { lintStoryConsistency } from '@/autoTag/storyConsistencyLint';
import { scanDirectorExemplars } from '@/autoTag/directorExemplarLibrary';
import { resolveTagGenSelection } from '@/autoTag/presetMode';
import { beginGeneration, clearGeneration, consumeGeneration } from '@/autoTag/generationGate';
import { autoTagProfile, buildAutoTagMessages, buildPresetWorldInfoScanPrompts } from '@/autoTag/prompt';
import { rebaseImagePositions, type RebaseReport } from '@/autoTag/rebase';
import { buildSlotTaskNote } from '@/autoTag/slotPlan';
import {
  BBI_WARDROBE_EXTRA_KEY,
  type WardrobeFloorDelta,
  formatWardrobeBlock,
  coldReference,
  storyKey,
  wardrobeHistory,
  makeWardrobeFloorDelta,
  readWardrobeFloorDelta,
  readManualWardrobeOverrides,
  readInheritedLayers,
} from '@/autoTag/wardrobe';
import { reconcileWardrobe, materialize } from '@/autoTag/wardrobePlan';
import {
  BBI_CHAR_EXTRA_KEY,
  CHAR_TAG_FIELDS,
  applyCharTagOps,
  charTagsBeforeFloor,
  chatAliasBindings,
  createCharTagNewOp,
  createCharTagSetOp,
  emptyCharFields,
  lockedCharTagNames,
  makeCharTagFloorDelta,
  readCharTagFloorDelta,
  recomputeCharTags,
  type CharTagAutoOp,
  type CharTagEntry,
  type CharTagField,
} from '@/state/charTags';
import { injectImageTags, parseComicPlan, parseImagePlan, type ImagePlan } from '@/autoTag/protocol';
import { bakeAppearance, comicAppearance, type ComicLayout } from '@/backends/mossLayout';
import { markForAutoGenerate } from '@/floor/autoGenerate';
import { remapCollapsedSeqs } from '@/floor/collapseState';
import { hasActiveGenInSwipe } from '@/floor/genState';
import { BBI_IMAGE_EXTRA_KEY, promptHash, readStore, remapSlotSeqs } from '@/floor/storage';
import {
  applyMessageText,
  type ApplyMessageResult,
  type MessageExtraUpdate,
} from '@/st/messageEdit';
import { getContext, isAiStoryMessage, type STMessage } from '@/st/context';
import {
  hasImageTagTrace,
  imageTagKind,
  parseImageTagContent,
  parseImageTags,
  replaceImageTagAt,
  serializeImageTag,
  stripImageTags,
} from '@/st/imageTagRegex';
import {
  DEFAULT_JAILBREAK_PROMPT,
  getTagGenChannel,
  isCurrentChatExcluded,
  settings,
  type AutoTagBypassSettings,
} from '@/state/settings';

const FALLBACK_BYPASS_CONFIG: AutoTagBypassSettings = {
  profileVersion: 2,
  enabled: true,
  toolTransport: false,
  textMaskMode: 'high_risk_only',
  geminiThinkingMode: 'auto',
  sessionSalt: true,
  wireUnicodeEscape: true,
};

const processed = new Map<string, symbol>();
const runs = new RunGuard();
let bound = false;
const scheduled = new Set<ReturnType<typeof setTimeout>>();
const DIAGNOSTIC_PREFIX = '[BBI][AutoTagDebug]';

function diagnostic(event: string, payload: unknown = null): void {
  const seen = new WeakSet<object>();
  let detail: string;
  try {
    const json = JSON.stringify(payload, (_key, value: unknown) => {
      if (value instanceof Error) return { name: value.name, message: value.message, stack: value.stack };
      if (typeof value === 'bigint') return String(value);
      if (typeof value === 'function') return `[Function ${value.name || 'anonymous'}]`;
      if (value && typeof value === 'object') {
        if (seen.has(value)) return '[Circular]';
        seen.add(value);
      }
      return value;
    });
    detail = json ?? String(payload);
  } catch (error) {
    detail = JSON.stringify({ stringifyError: error instanceof Error ? error.message : String(error) });
  }
  console.info(`${DIAGNOSTIC_PREFIX} ${event} ${detail}`);
}

/**
 * 放弃本次运行并交代原因:诊断日志照旧记全量,**手动路径必须同时给 toast**。
 *
 * 手动点击是显式意图,静默 return 在用户那里就等于「按钮点了没反应」——查不出、
 * 也没法反馈。自动路径保持安静(每层楼都弹一次没人受得了),它的去向看诊断日志。
 */
function abort(
  floor: number,
  reason: string,
  manual: boolean | undefined,
  hint: string,
  payload: Record<string, unknown> = {},
): void {
  diagnostic('runForFloor:skip', { floor, reason, ...payload });
  if (manual) toastr.warning(hint, '柏宝绘');
}

function activeSwipeId(message: STMessage): number | null {
  if (!Array.isArray(message.swipes)) return null;
  return typeof message.swipe_id === 'number' ? message.swipe_id : 0;
}

function textHash(text: string): string {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

interface RunOptions {
  /** 手动触发(楼层按钮):绕过 autoTag.enabled 与 processed 去重;空结果也给出反馈。 */
  manual?: boolean;
  legacyRequest?: boolean;
  /** 重新生成:先把已有 tag 从正文剔除再分析/注入;旧图片保留在卡片历史里。 */
  replace?: boolean;
  /**
   * 单槽位提示词重写(卡片「AI 重写提示词」):只替换该 seq 的 tag,其余 tag 与图片一字不动。
   * **画面不变**——写回按 seq 原位替换,模型返回的 position 压根不参与写回,措辞口径见
   * slotPlan.buildSlotTaskNote。分析基底同样剔除全部旧 tag,但强制输出恰好 1 张,
   * 且忽略本次 AI 的 changes(首次全量分析已为整楼建过档)。
   */
  slot?: { seq: number };
  /**
   * 选段生成(楼层按钮的选段弹窗):只为用户选中的段落写 tag,相邻段落一组画一张。
   * **保留本楼旧 tag**,新 tag 增量插入,旧图随序号平移(见 autoTag/focusPlan.ts 文件头)。
   * 与单槽一致，只读角色和衣着账本。
   */
  focus?: FocusSelection;
  /**
   * 整楼生成时用户写的画面要求(选段弹窗没选段落、但填了要求)。只在整楼模式生效:
   * 单槽重写与选段各有自己的任务备注。数量与位置规则不变,仍由 AI 自选画面。
   */
  note?: string;
}

/** 放弃写入的用户可读原因。文本变化已不在其中——那是正常情况,会 rebase 后照常写入。 */
const ABANDON_REASON: Partial<Record<ApplyMessageResult, string>> = {
  'chat-changed': '已切换聊天，本次没有写入生图 tag',
  'floor-changed': '该楼层已被删除或替换，本次没有写入生图 tag',
  'swipe-changed': '已切换 swipe，本次没有写入生图 tag',
  'build-failed': '楼层正文已被大幅改写或已存在生图 tag，本次没有写入',
  unavailable: '当前聊天不可写入，本次没有写入生图 tag',
};

/** 重定位结果的一行摘要;全部原位命中时返回空串(无需记日志)。 */
function describeRebase(report: RebaseReport): string {
  if (!report.remapped && !report.drifted) return '';
  const parts = [`原位 ${report.anchored}`];
  if (report.remapped) parts.push(`跟随改写句 ${report.remapped}`);
  if (report.drifted) parts.push(`顺延到上一段 ${report.drifted}`);
  return parts.join(' · ');
}

/** 把 AI 报告的 changes 转成当前楼层操作;真正写回在正文 CAS 成功时一次完成。 */
function planChangeOps(plan: ImagePlan): PositionedCharOp[] {
  const ops: PositionedCharOp[] = [];
  for (const change of plan.changes) {
    let op: CharTagAutoOp | null = null;
    if (change.field === 'new') {
      // value 可能是结构化字段的 JSON 串(protocol.ts 拼),也可能是整串 tag 文本
      let fields: Partial<Record<CharTagField, string>> | null = null;
      let value = '';
      if (change.value.startsWith('{')) {
        try {
          const parsed = JSON.parse(change.value) as Record<string, unknown>;
          const picked: Partial<Record<CharTagField, string>> = {};
          for (const field of CHAR_TAG_FIELDS) {
            const value = parsed[field];
            if (typeof value === 'string' && value.trim()) picked[field] = value.trim();
          }
          if (Object.keys(picked).length) fields = picked;
        } catch {
          /* 非 JSON → 当整串处理 */
        }
      }
      if (!fields && change.value) value = change.value;
      op = createCharTagNewOp(
        {
          name: change.name,
          fields: { ...emptyCharFields(), ...(fields ?? {}) },
          raw: value,
          nl: change.nl ?? '',
          source: 'ai',
          desc: '',
        },
        change.reason,
      );
    } else if (change.field === 'nl') {
      op = createCharTagSetOp(change.name, 'nl', change.value || change.nl || '', change.reason);
    } else {
      op = createCharTagSetOp(change.name, change.field, change.value, change.reason);
    }
    if (op) ops.push({ op, sourceLine: change.sourceLine });
  }
  return ops.sort((left, right) => left.sourceLine - right.sourceLine);
}

/** V3 的固定外貌仅供旧角色库展示。保留已建首档，允许只有发色等部分字段。 */
function v3ProfileOps(
  plan: ImagePlan, before: CharTagEntry[], saved: CharTagAutoOp[], locked: ReadonlySet<string>,
): CharTagAutoOp[] {
  const names = new CharIdentityIndex(before);
  const ops: CharTagAutoOp[] = [];
  for (const op of [...saved, ...planChangeOps(plan).map(item => item.op)]) {
    if (op.kind !== 'new' || /[<>\r\n]/.test(op.name) || locked.has(op.name)) continue;
    if (names.resolve(op.name).kind !== 'unknown') continue;
    ops.push(op);
    names.add(op.name);
  }
  return ops;
}

/**
 * 漫画分镜里带 name 的人物:按库把固定外貌补进 caption。MOSS 靠逐字复用同一串词认人,
 * 交给 AI 抄写迟早会漂;库里查不到的名字原样留着,收进 unknown 交给调用方告警。
 */
function bakeComicAppearance(layout: ComicLayout, entries: CharTagEntry[], unknown: Set<string>): void {
  const byName = new Map(entries.map(entry => [entry.name, entry]));
  for (const item of layout.items) {
    if (item.label !== 'character' || !item.name) continue;
    const entry = byName.get(item.name);
    if (entry) item.caption = bakeAppearance(item.caption, comicAppearance(entry));
    else unknown.add(item.name);
  }
}

async function runForFloor(floor: number, opts: RunOptions = {}): Promise<void> {
  const context = getContext();
  diagnostic('runForFloor:enter', {
    floor,
    manual: Boolean(opts.manual),
    replace: Boolean(opts.replace),
    slotSeq: opts.slot?.seq ?? null,
    focusLines: opts.focus?.lines.length ?? null,
    note: Boolean(opts.note?.trim()),
    chatId: context?.getCurrentChatId?.() ?? '',
    extensionEnabled: settings.enabled,
    autoTagEnabled: settings.autoTag.enabled,
  });
  if (!context) {
    abort(floor, 'missing-context', opts.manual, 'SillyTavern 还没就绪，请稍后重试');
    return;
  }
  if (!settings.enabled) {
    abort(floor, 'extension-disabled', opts.manual, '柏宝绘已停用，请先在插件设置里开启');
    return;
  }
  if (!opts.manual && !settings.autoTag.enabled) {
    diagnostic('runForFloor:skip', { floor, reason: 'auto-tag-disabled' });
    return;
  }
  // 排除角色闸门(与柏宝书同名单):该角色名所在聊天的自动 tag 全流程停用,
  // 手动按钮也在 actionButton 层撤掉,这里做兜底(手动触发时给反馈)。
  if (isCurrentChatExcluded()) {
    abort(floor, 'chat-excluded', opts.manual, '该角色已被排除，不生成生图 tag');
    return;
  }
  const message = context.chat[floor];
  const messageDiagnostic = message
    ? {
        isUser: message.is_user,
        isSystem: message.is_system,
        textLength: typeof message.mes === 'string' ? message.mes.length : -1,
        extraType: message.extra?.type ?? null,
      }
    : null;
  // 与楼层按钮同一个谓词(st/context.ts):被 /hide 隐藏的普通楼算剧情楼,照样能跑
  if (!isAiStoryMessage(message)) {
    abort(floor, 'not-ai-story-message', opts.manual, '这一楼不是可插图的剧情楼层（用户楼 / ST 系统楼）', {
      message: messageDiagnostic,
    });
    return;
  }
  const rawSource = message.mes;
  const slot = opts.slot;
  // 单槽重写的目标:开跑时快照第 seq 条 tag 的原文,写回前用它确认 seq 指的还是同一条
  // (同提示词编辑弹窗的纪律)。正文这会儿已经没这条 tag = 期间被删/换 swipe,直接放弃。
  const slotRawTag = slot ? parseImageTags(rawSource)[slot.seq] : undefined;
  if (slot && slotRawTag === undefined) {
    abort(
      floor,
      'slot-missing',
      true,
      `第 ${slot.seq + 1} 张图片的提示词已不存在（可能已换 swipe 或被编辑），本次没有重写`,
    );
    return;
  }
  // 漫画只提供整楼重新生成:当前方案是漫画,或要重写的这条本身是漫画 tag,都没有按槽位
  // 重写的协议(卡片上也不给入口,这里兜底)。
  if (
    slot &&
    slotRawTag !== undefined &&
    (autoTagProfile().comic || imageTagKind(parseImageTagContent(slotRawTag)) === 'comic')
  ) {
    abort(floor, 'slot-comic', true, '漫画只支持整楼重新生成，不能单独重写某一页');
    return;
  }
  const focus = opts.focus;
  // 选段的行号是对着弹窗打开那一刻的正文算的;正文变过就不可信了,让用户重选,不猜
  if (focus?.snapshot !== undefined && focus.snapshot !== rawSource) {
    abort(floor, 'focus-stale', true, '选段之后本楼正文有变动，请重新打开选段窗口再选');
    return;
  }
  // 探测口径与按钮层同源(imageTagRegex.hasImageTagTrace):两侧漂移过一次——
  // 按钮只认开标签、这里认开也认闭,只剩 `</bbi_image>` 的楼就卡成「点了没反应」。
  // 单槽重写以「本楼已有 tag」为前提,选段保留旧 tag 增量插入,都不受此闸门拦截。
  if (hasImageTagTrace(rawSource) && !opts.replace && !slot && !focus) {
    abort(
      floor,
      'already-has-image-tag',
      opts.manual,
      '本楼已有生图 tag，没有确认重新生成，本次未改动',
    );
    if (!opts.manual) console.debug(`[柏宝绘] 第 ${floor} 楼已经含有 bbi_image tag，跳过自动分析`);
    return;
  }
  // replace / slot:分析都基于剔除旧 tag 后的正文。写回时 replace 让旧 tag 随之消失,
  // slot 按 seq 原位替换——别的 tag 在写回基底里原样保留。
  // focus 不剔除:旧 tag 在段落口径里整块遮掉(focusStripTags),sourceLine 仍是原文物理行。
  const source = opts.replace || slot ? stripImageTags(rawSource) : rawSource;
  if (!source.trim()) {
    abort(floor, 'empty-source', opts.manual, '本楼正文是空的（或只剩生图 tag），没有可分析的内容');
    return;
  }
  const targetStripTags = focus
    ? focusStripTags(settings.excludes.customStripTags)
    : settings.excludes.customStripTags;
  const preparedTarget = prepareTargetText(source, targetStripTags);
  if (!preparedTarget.segments.length) {
    abort(
      floor,
      'no-target-segments',
      opts.manual,
      '本楼正文清洗后没剩下叙事内容（可能被「剔除标签」名单或思维链/注释规则全删了），没有可分析的段落',
      { sourceLength: source.length },
    );
    return;
  }
  const focusGroups = focus
    ? groupFocusSegments(preparedTarget.segments, focus.lines, focus.notes)
    : null;
  if (focus && !focusGroups?.length) {
    abort(
      floor,
      'focus-invalid',
      true,
      focusGroups ? '没有选中任何段落' : '选中的段落在本楼正文里已找不到，请重新打开选段窗口再选',
    );
    return;
  }

  const chatId = context.getCurrentChatId?.() ?? '';
  if (!chatId) {
    abort(floor, 'missing-chat-id', opts.manual, '当前没有打开的聊天，本次没有生成生图 tag');
    return;
  }
  const swipeId = activeSwipeId(message);
  const identity = `${chatId}\u0000${floor}\u0000${swipeId ?? 'none'}\u0000${textHash(source)}`;
  // 手动是显式意图:即使同一正文自动流程已处理过(比如结论是无需插图)也照跑,
  // 但仍写入 processed,防止自动流程随后对同一正文重复请求。
  if (!opts.manual && processed.has(identity)) {
    diagnostic('runForFloor:skip', { floor, reason: 'already-processed', chatId, swipeId, identity });
    return;
  }
  const token = Symbol();
  processed.set(identity, token);
  const forget = () => {
    if (processed.get(identity) === token) processed.delete(identity);
  };
  diagnostic('runForFloor:start', {
    floor,
    chatId,
    swipeId,
    identity,
    sourceLength: source.length,
    segmentCount: preparedTarget.segments.length,
  });

  const run = runs.claim(chatId, floor);
  const { controller } = run;
  // V2 允许 0–5 次重试，核验不重试，所有截止点共用一个核验名额。
  const retries = Math.min(5, Math.max(0, Math.floor(Number(settings.autoTag.retryCount) || 0)));
  const started=Date.now();
  const summary = createDiagnostic(floor, slot ? 'slot' : focusGroups ? 'focus'
    : opts.replace ? 'replace' : opts.manual ? 'manual' : 'auto');
  const requestIds: number[] = [];
  const onHistoryId = (id: number) => { requestIds.push(id); };
  const budget = { planning: 0, verification: 0, limit: retries + 2, path: summary.path };
  // 选段写回的注入结果(新槽位 seq + 旧槽位平移表)与放弃原因。对象壳同 parsed:
  // buildNext 闭包里赋值,直接 let 会被 TS 收窄成 null。
  const focusState: { injection: FocusInjection | null; failure: string } = {
    injection: null,
    failure: '',
  };

  try {
    if (!(await run.ready()) || !run.owns()) return forget();
    const live = getContext();
    if (!live || live.getCurrentChatId?.() !== chatId || live.chat[floor] !== message ||
      activeSwipeId(message) !== swipeId || message.mes !== rawSource) return forget();
    const readSeed = () =>
      JSON.stringify([
        charTagsBeforeFloor(0),
        [...lockedCharTagNames()],
        readManualWardrobeOverrides(getContext()?.chatMetadata),
        readInheritedLayers(getContext()?.chatMetadata),
        [...chatAliasBindings()],
        settings.excludes.customStripTags,
        continuityPolicy,
        shotPolicy.mode,
      ]);
    const profile = autoTagProfile();
    // NAI 4.5 / V5 非漫画插画统一固定走 V3；ComfyUI / WebUI / 漫画走各自原有流程。
    const useV3 = !profile.comic && profile.naiCharPrompts;
    const versionMatches = captureRunVersion(live, floor, readSeed, useV3);
    const current = (expectedDelta?: string) => {
      if (run.owns() && versionMatches(getContext(), expectedDelta)) return true;
      forget();
      diagnostic('runForFloor:stale', { floor, cancelled: controller.signal.aborted });
      if (opts.manual && !controller.signal.aborted) toastr.warning('聊天或角色状态已变化，本次停止自动处理', '柏宝绘');
      return false;
    };
    const memory = readBookMemoryBeforeFloor(floor, preparedTarget.segments.map(s => s.text).join('\n'), live.name1);
    const local = Boolean(slot || focusGroups);
    const saved = readCharTagFloorDelta(message);
    const savedOps = saved?.swipe === (swipeId ?? 0) ? saved.ops : [];
    const before = charTagsBeforeFloor(floor);
    const lockedNames = lockedCharTagNames();
    // 单槽重写:协议强制「恰好 1 张」,并把该槽位当前提示词与其余槽位摘要带给模型
    // (锚住同一个画面、别抢别人的画面)。min/max 要同时覆盖 build 的规则文案与下面的
    // parse 校验,只改一处会自相矛盾。选段同理:恰好每组一张。
    const promptOptions = slot
      ? { ...settings.autoTag, minImages: 1, maxImages: 1 }
      : focusGroups
        ? { ...settings.autoTag, minImages: focusGroups.length, maxImages: focusGroups.length }
        : settings.autoTag;
    // 开跑时快照生成方式与指定预设;已删除的指定预设自动回退独立模式,不让生成卡死。
    const selection = resolveTagGenSelection();
    if (selection.removedPreset) {
      toastr.warning(`指定预设「${selection.removedPreset}」已不存在，已切换为独立组装模式`, '柏宝绘');
    }
    const tagGenMode = selection.mode;
    const usePreset = tagGenMode !== 'independent';
    const presetName = selection.presetName;
    const wiScanPrompts = usePreset
      ? buildPresetWorldInfoScanPrompts(live, floor, promptOptions.contextMessages)
      : undefined;
    const channel = getTagGenChannel();
    const bypassConfig = settings.autoTag.bypass ?? FALLBACK_BYPASS_CONFIG;
    const bypassEnabled = Boolean(!usePreset && bypassConfig.enabled);
    const filterScopeKey = `${chatId}|${channel ? `${channel.url}|${channel.model}` : tagGenMode}`;
    const preflightTier = detectRecommendedOuterFilterTier(
      preparedTarget.segments.map(s => s.text).join('\n'),
    );
    const resolveEffectiveJailbreak = (raw: string | undefined): string => {
      const trimmed = (raw ?? '').trim();
      if (!trimmed || /<nvwa_standalone_core\b/i.test(trimmed)) return DEFAULT_JAILBREAK_PROMPT;
      return trimmed;
    };
    const buildBypassOption = (
      tier: OuterFilterTier,
      sparseRetry = false,
    ): BypassRequestOptions | undefined => {
      if (!bypassEnabled) return undefined;
      // 敷衍少图补投：显式保持清爽直传 + 原生满血思考 + 最多轻量极高危词断词，绝不加重码点或套工具壳反致降智！
      if (sparseRetry) {
        return {
          config: bypassConfig,
          model: channel?.model,
          reasoningEffort: channel?.reasoningEffort,
          allowToolTransport: false,
          overrideToolTransport: false,
          overrideThinkingMode: 'auto',
          ...(bypassConfig.textMaskMode !== 'off' ? { overrideTextMaskMode: 'high_risk_only' as const } : {}),
        };
      }
      // 渐进式抗拦截阶梯：
      // - tier 0（首轮）：严格遵循用户无损默认（默认直传 + high_risk_only + 原生思考 auto + 线级 \uXXXX），99.5% 正文流畅零损耗；
      // - tier 1（首轮真撞拦截后升级）：升全量 ¦ 微断词（高危强迫章直升码点）并按需激活改良中文工具双载体破网关；
      // - tier 2（终极兜底）：码点 + 跳过原生思考 + 改良工具双载体 + outerFilter T2。
      const maskOverride =
        bypassConfig.textMaskMode === 'off' || tier === 0
          ? undefined
          : tier >= 2 || preflightTier >= 2
            ? ('compact_high_risk' as const)
            : bypassConfig.textMaskMode === 'high_risk_only'
              ? ('broken_bar' as const)
              : undefined;
      const escalateTools = Boolean(channel && tier >= 1 && !bypassConfig.toolTransport);
      return {
        config: bypassConfig,
        model: channel?.model,
        reasoningEffort: channel?.reasoningEffort,
        allowToolTransport: Boolean(channel && (bypassConfig.toolTransport || escalateTools)),
        ...(escalateTools ? { overrideToolTransport: true } : {}),
        ...(maskOverride ? { overrideTextMaskMode: maskOverride } : {}),
        ...(tier >= 2 ? { overrideThinkingMode: 'forbid' as const } : {}),
      };
    };
    const callLlm: V3FloorPipelineParams['callLlm'] = async (input, source, validate) => {
      const rememberedTier = getRememberedOuterFilterTier(filterScopeKey);
      // 启用新一代协议级抗拦截引擎时，首轮优先走清爽无损协议护甲（绝不提前塞码点或篡改原剧情）；
      // 只有记住的会话档位或真实撞拦后才逐级叠加全量断词 / 改良工具载体 / outerFilter。
      let tier: OuterFilterTier = bypassEnabled
        ? rememberedTier
        : (Math.max(rememberedTier, preflightTier) as OuterFilterTier);
      let escalated = false;
      let silentZeroRetried = false;
      let sparseRetried = false;
      let sparseCleanMode = false;
      let baseInput = input;
      const appendUserHint = (messages: typeof input, hint: string) => {
        let lastUserIdx = -1;
        for (let i = messages.length - 1; i >= 0; i--) {
          if (messages[i].role === 'user') { lastUserIdx = i; break; }
        }
        if (lastUserIdx < 0) return [...messages];
        return messages.map((msg, i) => (i === lastUserIdx ? { ...msg, content: msg.content + hint } : { ...msg }));
      };
      const appendSilentZeroHint = (messages: typeof input) =>
        appendUserHint(
          messages,
          '\n\n【提示】本楼包含明确的在场人物互动事件，请从 [P1.1] 通读全楼并按协议输出完整中文场记与多个 shots/visual，切勿静默返回空 shots。',
        );
      const appendSparseRetryHint = (messages: typeof input) =>
        appendUserHint(
          messages,
          `\n\n【补全提醒】本楼篇幅较长且包含多段清晰的女性在场高光/亲密互动情节，上一轮仅粗略输出了 1 个镜头（或漏看了前半楼）。请从 [P1.1] 到楼末逐段完整通读，按时间推进均匀精选多个核心瞬间（尽量接近上限 ${promptOptions.maxImages} 镜），绝不因亲密尺度跳过高光段落，且上半场 sceneEnd/events/shots 必须严格用中文！`,
        );
      for (;;) {
        budget.planning++;
        const effectiveInput = tier > 0 ? sanitizeMessagesForOuterFilter(baseInput, tier) : baseInput;
        const bypassOpt = buildBypassOption(tier, sparseCleanMode);
        const suffix = [
          bypassOpt?.overrideTextMaskMode === 'compact_high_risk' && tier === 0 ? '高危码点' : '',
          tier > 0 ? `防外审T${tier}` : '',
          silentZeroRetried ? '静默零帧补投' : '',
          sparseRetried ? '敷衍少图补全' : '',
        ].filter(Boolean).join(' · ');
        const effectiveSource = suffix ? `${source} · ${suffix}` : source;
        const options = {
          signal: controller.signal,
          source: effectiveSource,
          onHistoryId,
          validate,
          ...(bypassOpt ? { bypass: bypassOpt } : {}),
        };
        try {
          const reply = usePreset
            ? await requestViaPreset(effectiveInput, {
                ...options, presetName, channel: channel ?? undefined, worldInfoScanPrompts: wiScanPrompts,
              })
            : channel
              ? await requestCompletion(channel, effectiveInput, options)
              : await requestViaMainApi(effectiveInput, options);
          if (escalated && tier > rememberedTier) rememberOuterFilterTier(filterScopeKey, tier);
          return reply;
        } catch (err) {
          if (isSilentSparseFilterError(err) && !sparseRetried && !controller.signal.aborted && current()) {
            // 长楼高光剧情被模型敷衍压缩为 1 镜：不加重脱敏/码点，保持清爽直传附中文覆盖提醒补投 1 次。
            budget.planning = Math.max(0, budget.planning - 1);
            sparseRetried = true;
            sparseCleanMode = true;
            baseInput = appendSparseRetryHint(input);
            continue;
          }
          if (isSilentZeroFilterError(err) && !silentZeroRetried && !controller.signal.aborted && current()) {
            // 长文本+实景事件但模型静默返回空 shots：最多自动补投 1 次并升级一档抗拦截/脱敏，
            // 第 2 次若仍为空由 pipeline 放行，绝不死循环。
            budget.planning = Math.max(0, budget.planning - 1);
            silentZeroRetried = true;
            sparseCleanMode = false;
            escalated = true;
            tier = Math.min(2, tier + 1) as OuterFilterTier;
            baseInput = appendSilentZeroHint(input);
            continue;
          }
          if (isContentFilterError(err) && !isSilentZeroFilterError(err) && !isSilentSparseFilterError(err) && tier < 2 && !controller.signal.aborted && current()) {
            // 外审拦截/安全拒答未进入有效产出：回退一次计数并自动升级抗拦截护甲与脱敏补投，
            // 成功后记住当前聊天的生效档位，后续楼层直接一次过不再白撞。
            budget.planning = Math.max(0, budget.planning - 1);
            sparseCleanMode = false;
            escalated = true;
            tier = (tier + 1) as OuterFilterTier;
            continue;
          }
          throw err;
        }
      }
    };
    const qualify = !useV3 && shotsEnabled() && !profile.comic && !opts.legacyRequest;
    const checkCommittedTag = qualify || useV3;
    const currentBranch = () => checkCommittedTag ? branchKeys(live.chat, floor)[floor] : '';
    const previousWardrobeDelta = readWardrobeFloorDelta(message);
    const markSwipeId = swipeId ?? 0;
    if (useV3) {
      const callMode: V3CallMode = settings.autoTag.v3CallMode === 'deep' ? 'deep' : 'single';
      budget.limit = callMode === 'single' ? 1 : 2;
      const taskHint = slot
        ? buildSlotTaskNote(rawSource, slot.seq).replace('images 数组', 'shots 数组')
        : focusGroups?.map((group, i) =>
            `第 ${i + 1} 组 ${groupRangeLabel(group)}，只选一个镜头，pos 取组内句级锚点。${group.note}`,
          ).join('\n');
      const params: V3FloorPipelineParams = {
        floor, swipe: markSwipeId, segments: preparedTarget.segments,
        storeBefore: readV3StoreBeforeFloor(live.chat, floor),
        minShots: promptOptions.minImages, maxShots: promptOptions.maxImages,
        usePreset, jailbreakPrompt: channel || !usePreset
          ? resolveEffectiveJailbreak(promptOptions.prompts?.jailbreak) : '',
        singleSystemPrompt: promptOptions.prompts?.v3SingleSystem ?? '',
        stage1SystemPrompt: promptOptions.prompts?.v3Stage1System ?? '',
        stage2SystemPrompt: promptOptions.prompts?.v3Stage2System ?? '',
        customDirectorExemplarsText: promptOptions.prompts?.v3DirectorExemplars ?? '',
        bookMemoryText: memory?.text, userNote: local ? undefined : opts.note?.trim(),
        taskMode: slot ? 'slot' : focusGroups ? 'focus' : 'whole', taskHint,
        nlOn: profile.nl, lockedSize: profile.lockedSize, protagonistName: live.name1,
        signal: controller.signal,
        callLlm: async (...args) => {
          // 即便渠道忽略了 abort，也不能再发下一棒或突破本楼的请求上限。
          if (!current()) controller.abort();
          controller.signal.throwIfAborted();
          if (budget.planning >= budget.limit) throw new Error('V3 已达到本楼请求上限');
          return callLlm(...args);
        },
      };
      const result = callMode === 'single'
        ? await runV3SingleCallPipeline(params)
        : await runV3FloorPipeline({ ...params, allowMissingRetry: false });
      if (!current()) return;
      const { plan, stats, nextStore, worldId, wardrobeDiagnostics } = result;
      diagnostic('runForFloor:v3', { floor, callMode, taskMode: params.taskMode, ...stats, wardrobeDiagnostics });
      if (stats.missingShotIds.length) {
        toastr.warning(`本楼缺少 ${stats.missingShotIds.length} 帧，已保留 ${plan.images.length} 帧，未追加请求`, '柏宝绘');
      }
      if (focusGroups) plan.images = assignFocusImages(plan.images, focusGroups, false);
      if (local && !previousWardrobeDelta?.states) {
        for (const image of plan.images) for (const c of image.characters) c.localOnly = true;
      }
      const floorOps = local ? [] : v3ProfileOps(plan, before, savedOps, lockedNames);
      const state = local ? undefined : makeV3FloorStateExtra(floor, markSwipeId, worldId, nextStore, wardrobeDiagnostics);
      return await commitPlan(plan, floorOps, { state });
    }

    const firstProfiles = savedOps.filter(op => op.kind === 'new');
    // 同一 swipe 的整楼重生成只能复用干净的首档。楼末 set 仍须由本轮重新定位。
    const retained = opts.replace && profile.naiCharPrompts
      ? guardProfileOps(firstProfiles.map(op => ({ op, sourceLine: 0 })), before, lockedNames)
      : [];
    const initial = applyCharTagOps(before, local ? firstProfiles : retained.map(item => item.op), floor, lockedNames, chatAliasBindings());
    // 局部任务可用本楼首次建档，但不能把不带时点的楼末 set 直接当成早帧外貌。
    const entriesBefore = local ? omitUntimedChanges(initial, savedOps, lockedNames) : initial;
    // 纯本地渲染:建档由主请求在同一次输出里完成(changes 的 field="new")
    const anchors = resolveCharAnchors(entriesBefore, lockedNames);
    const history = profile.naiCharPrompts && !profile.comic
      ? wardrobeHistory(live.chat, floor, live.chatMetadata, entriesBefore) : undefined;
    const storyAt = new Map(preparedTarget.segments.map((s) => [s.id, s.text]));
    const enhanced=continuityPolicy.mode==='enforced'&&!!history;
    const wardrobeBlock = history ? formatWardrobeBlock(history, preparedTarget.segments,enhanced) : '';
    const messages = await buildAutoTagMessages(
      live,
      floor,
      promptOptions,
      memory,
      preparedTarget,
      anchors.text,
      slot
        ? buildSlotTaskNote(rawSource, slot.seq)
        : focusGroups
          ? buildFocusTaskNote(focusGroups, profile.comic)
          : buildWholeTaskNote(opts.note ?? '', profile.comic),
      profile,
      tagGenMode,
      focusGroups?.length ?? 0,
      wardrobeBlock + (history && enhanced ? coldReference(history, preparedTarget.promptText) : ''),
    );
    if (!current()) return;
    if (qualify && !slot) {
      const last = messages.findLast((m) => m.role === 'user');
      if (last)
        last.content +=
          '\n只选现场女性为主体的镜头。无合格画面允许少画或零张。男性可作画外观察者。勿以电话、照片、背景路人充数。';
    }
    // 失败重试:请求异常与「返回无法解析/校验不通过」都视为可重试的异常(后者常见于模型没遵守协议);
    // 中止信号立即收手,不消耗重试。parseImagePlan 对坏输出抛错,「无画面」则是正常返回空数组。
    // 解析/校验放进 validate 回调:不过则请求历史如实记为失败(而非「HTTP 拿到文本」的绿色成功),
    // 错误原样抛回这里走重试——显示与行为同口径。
    let plan: ImagePlan | null = null;
    let lastError = '';
    for (let attempt = 0; attempt <= retries && !plan; attempt++) {
      if (!run.owns()) return forget();
      try {
        // parsed 用对象壳装着:validate 闭包写入,await 之后读取——请求成功 + 验收通过才非空。
        // (直接 let 会被 TS 收窄成 null:闭包内的赋值控制流分析看不见。)
        const parsed: { plan: ImagePlan | null } = { plan: null };
        const validate = (raw: string) => {
          // 漫画不受张数上下限约束(页数由 AI 按内容定),只要求至少一页。
          // 选段的张数交给 assignFocusImages 按组核对,解析时先不卡(多出的那张可能正是某组要的)
          const candidate = profile.comic
            ? parseComicPlan(raw, preparedTarget.segments)
            : parseImagePlan(
                raw,
                preparedTarget.segments,
                qualify || focusGroups ? 0 : promptOptions.minImages,
                qualify || focusGroups ? Number.MAX_SAFE_INTEGER : promptOptions.maxImages,
              );
          if (focusGroups && qualify) {
            // Prefer a valid alternate within the same selection. Never shift
            // an unqualified group's replacement to a different anchor.
            const all = candidate.images;
            candidate.images = focusGroups.flatMap((group) => {
              const local = all.filter((f) => group.segments.some((s) => s.id === f.position));
              const pick = selectShots(local, group.segments, 1, anchors.entries)[0] ?? local[0];
              return pick
                ? [{ ...pick, position: group.anchor.id, sourceLine: group.anchor.sourceLine }]
                : [];
            });
          } else if (focusGroups) {
            candidate.images = assignFocusImages(candidate.images, focusGroups, profile.comic);
          }
          // 局部模式永远不提交本轮 changes / wardrobe。
          if (
            !local &&
            profile.naiCharPrompts &&
            profile.nl &&
            candidate.changes.some(change => change.field === 'new' && !change.nl?.trim())
          ) {
            throw new Error('NAI 4.5/V5 建档必须附带 nl 外貌描述');
          }
          parsed.plan = candidate;
        };
        // 有重试时给 source 带上第几次,历史里两条记录一眼看出是重试关系
        const source = slot
          ? `重写提示词(第 ${floor} 楼 · 第 ${slot.seq + 1} 张${retries > 0 ? ` · 第 ${attempt + 1} 次` : ''})`
          : focusGroups
            ? `选段 tag(第 ${floor} 楼 · ${focusGroups.length} 组${retries > 0 ? ` · 第 ${attempt + 1} 次` : ''})`
          : retries > 0
            ? `自动 tag(第 ${floor} 楼 · 第 ${attempt + 1} 次)`
            : `自动 tag(第 ${floor} 楼)`;
        await callLlm(messages, source, validate);
        if (!current()) return;
        plan = parsed.plan;
      } catch (error) {
        if (!current()) return;
        lastError = error instanceof Error ? error.message : String(error);
        console.warn(`[柏宝绘] 第 ${floor} 楼第 ${attempt + 1}/${retries + 1} 次生成 tag 失败`, error);
      }
    }
    if (!plan) {
      // 重试耗尽:允许同一正文在后续重新渲染后再试
      forget();
      toastr.error(
        `${lastError}${retries > 0 ? `(已自动重试 ${retries} 次)` : ''}`,
        '柏宝绘自动 tag 失败',
      );
      return;
    }

    const stage = (name: Parameters<typeof recordShots>[1], indices = plan!.images.map((_, i) => i)) => {
      if (shotsEnabled() && !profile.comic) recordShots(summary, name, indices);
    };
    stage('planned');
    const rawFrames = plan.images;
    const issueFor = (f: ImagePlan['images'][number]) =>
      shotIssue(f, storyAt.get(f.position) ?? '', anchors.entries);
    if (qualify) {
      plan.images = selectShots(rawFrames, preparedTarget.segments, promptOptions.maxImages, anchors.entries);
      if (plan.images.length !== rawFrames.length) {
        const identities = new CharIdentityIndex(anchors.entries);
        const actorKey = (name: string) => {
          const binding = identities.resolve(name);
          return nameKey(binding.kind === 'bound' ? binding.name : name);
        };
        const kept = new Set(plan.images.flatMap((f) => f.characters.map((c) => actorKey(c.name))));
        const rejected = rawFrames.filter((f) => !plan!.images.includes(f));
        const dropped = new Set(
          rejected.flatMap((f) => f.characters.map((c) => actorKey(c.name))).filter((k) => !kept.has(k)),
        );
        for (const frame of rejected)
          traceDecision(summary, 'coverage', 'filtered', frame.position, rawFrames.indexOf(frame));
        plan.changes = plan.changes.filter((c) => !dropped.has(actorKey(c.name)) && !!plan!.images.length);
        if (plan.wardrobe)
          plan.wardrobe = Object.fromEntries(
            Object.entries(plan.wardrobe).filter(([n]) => !dropped.has(actorKey(n)) && !!plan!.images.length),
          );
        if (plan.events)
          plan.events = plan.events.filter((e) => ![e.who, e.to].some((n) => n && dropped.has(actorKey(n))));
        if (!plan.images.length) {
          stage('selected', []);
          if (opts.manual) toastr.info('没有符合主体要求的镜头，保留原楼层。', '柏宝绘');
          return;
        }
      }
    }
    if (qualify && local && !plan.images.length) return;
    const sourceIndices = plan.images.map((f) => rawFrames.indexOf(f));
    stage('selected', sourceIndices);
    const planOps = local ? [] : planChangeOps(plan);
    const introductions = new Map<string, number>();
    const known = new Set(
      [
        ...anchors.entries.flatMap((e) => [e.name, ...(e.aliases ?? [])]),
        ...(history?.entries.map((e) => e.name) ?? []),
      ].map(nameKey),
    );
    const reveal = (name: string | undefined, line: number) => {
      if (!name) return;
      const key = nameKey(name);
      if (!known.has(key)) introductions.set(key, Math.min(line, introductions.get(key) ?? Infinity));
    };
    for (const x of planOps) if (x.op.kind === 'new') reveal(x.op.name, x.sourceLine);
    for (const f of plan.images) for (const c of f.characters) reveal(c.name, f.sourceLine);
    for (const e of plan.events ?? []) {
      const line = preparedTarget.segments.find((p) => p.id === e.p)?.sourceLine;
      if (line !== undefined) {
        reveal(e.who, line);
        reveal(e.to, line);
      }
    }
    // A literal name in an earlier paragraph is already available there.
    for (const [key, line] of introductions) {
      const first = preparedTarget.segments.find((p) => p.sourceLine < line && nameKey(p.text).includes(key));
      if (first) introductions.set(key, first.sourceLine);
    }
    const gather = () =>
      history && continuityPolicy.mode !== 'legacy'
        ? collectEvidence({
            segments: preparedTarget.segments,
            continuing: history.continuing,
            initialWorld: history.initialWorld,
            opening: history.opening,
            events: plan.events,
            profiles: anchors.entries,
            introduced: introductions,
            actors: [
              ...(plan.events?.flatMap((e) => [e.who ?? '', e.to ?? '']).filter(Boolean) ?? []),
              ...history.entries.map((e) => e.name),
              ...plan.images.flatMap((f) => f.characters.map((c) => c.name)),
              ...planOps.map((x) => x.op.name),
            ],
          })
        : undefined;
    const evidence = gather();
    const tape = enhanced ? evidence : undefined;
    const candidates = tape
      ? realOps(tape, planOps, !!plan.world).filter((op) => {
          const at = plan.images.filter((i) => i.sourceLine === op.sourceLine);
          return !at.length || at.some((i) => !i.world);
        })
      : planOps;
    const effectiveOps = admitAppearance(
      guardProfileOps(candidates, anchors.entries, lockedNames)
        .map((op) => {
          const result = alignProposal(
            op,
            history?.looks ?? [],
            preparedTarget.segments.find((s) => s.sourceLine === op.sourceLine)?.text ?? '',
          );
          if (factsEnabled() && op.op.kind === 'new' && result.op.kind === 'new') {
            const fields = result.op.fields;
            const codes = (['hair', 'eyes', 'body', 'extra'] as const)
              .filter((k) => op.op.kind === 'new' && fields[k] !== op.op.fields[k])
              .map((k) => 'LOOK_' + k.toUpperCase());
            if (codes.length)
              recordFactDecision(
                summary,
                plan.images.findIndex((f) => f.sourceLine === op.sourceLine),
                'local',
                undefined,
                undefined,
                codes,
              );
          }
          return result;
        })
        .filter(
          (op) =>
            !conflictsWithLook(
              op,
              history?.looks ?? [],
              preparedTarget.segments.find((s) => s.sourceLine === op.sourceLine)?.text ?? '',
            ),
        ),
      preparedTarget.segments,
      plan.images,
      anchors.entries,
    );
    const floorOps = [...retained, ...effectiveOps].map((item) => item.op);
    const profiles = applyCharTagOps(
      anchors.entries,
      effectiveOps.map((item) => item.op),
      floor,
      lockedNames,
    );
    const project = (images: ImagePlan['images'], original?: ImagePlan['images']) =>
      previewFloor(
        evidence!,
        { ...plan!, images },
        {
          profiles: anchors.entries,
          ops: effectiveOps,
          locked: lockedNames,
          wardrobe: {
            history: history!,
            profiles,
            segments: preparedTarget.segments,
            swipe: swipeId ?? 0,
            original,
          },
        },
      );
    if (tape && history && continuityPolicy.nextMode === 'shadow') {
      // The shadow pass is synchronous, detached and never calls the host or verifier.
      const observation = compareProjection(() => {
        const shadow = gather()!;
        const ops = admitAppearance(
          guardProfileOps(realOps(shadow, planOps, !!plan.world), anchors.entries, lockedNames),
          preparedTarget.segments,
          plan.images,
          anchors.entries,
        );
        const result = previewFloor(shadow, plan, {
          profiles: anchors.entries,
          ops,
          locked: lockedNames,
          wardrobe: {
            history,
            profiles: applyCharTagOps(
              anchors.entries,
              ops.map((x) => x.op),
              floor,
              lockedNames,
            ),
            segments: preparedTarget.segments,
            swipe: swipeId ?? 0,
          },
        });
        return result.images.filter((f, i) => JSON.stringify(f) !== JSON.stringify(plan.images[i])).length;
      });
      diagnostic('runForFloor:projection-shadow', { changed: observation });
    }
    const clean = plan.images;
    let view = tape ? project(clean) : undefined;
    if (evidence && !tape) diagnostic('runForFloor:shadow', { groups: project(clean).groups.size });
    if (
      tape &&
      history &&
      view &&
      (factPolicy.mode === 'shadow' || (factsEnabled() && witnessPolicy.mode === 'shadow'))
    ) {
      // This scope is synchronous and never yields to the host or calls the API.
      const baseline = view.images;
      const policy = factPolicy.mode === 'shadow' ? factPolicy : witnessPolicy;
      const saved = policy.mode;
      try {
        policy.mode = 'enforced';
        const shadow = previewFloor(
          gather()!,
          { ...plan, images: clean },
          {
            profiles: anchors.entries,
            ops: effectiveOps,
            locked: lockedNames,
            wardrobe: { history, profiles, segments: preparedTarget.segments, swipe: swipeId ?? 0 },
          },
        );
        for (const [i, f] of shadow.images.entries())
          if (policy === factPolicy) recordFactDecision(summary, i, 'shadow', view.images[i], f);
        if (policy === witnessPolicy)
          diagnostic('runForFloor:witness-shadow', {
            changed: shadow.images.filter((f, i) => JSON.stringify(f) !== JSON.stringify(baseline[i])).length,
          });
      } finally {
        policy.mode = saved;
      }
    }
    if (view) {
      plan.images = view.images;
      if (factsEnabled())
        for (const [i, f] of view.images.entries()) {
          const collision = view.collisions.includes(i);
          if (
            witnessesEnabled() &&
            history?.cold?.some((x) =>
              f.characters.some(
                (c) => c.name === x.name && x.hair.split(', ').some((atom) => !c.tag.includes(atom)),
              ),
            )
          )
            recordFactDecision(summary, i, 'local', f, f, ['COLD_REFERENCE']);
          if (collision || JSON.stringify(clean[i]) !== JSON.stringify(f))
            recordFactDecision(summary, i, 'local', clean[i], f, collision ? ['LOOK_COLLISION'] : []);
        }
    }
    if (tape && continuityPolicy.nextMode === 'enforced') {
      summary.projection = {
        changed: plan.images.filter((f, i) => JSON.stringify(f) !== JSON.stringify(clean[i])).length,
        partial: 0,
        blocked: 0,
        pixel: 'unchecked',
      };
    }
    if (tape) {
      let lastAway = history?.continuing ?? false;
      for (const p of tape.points) {
        if (p.away !== lastAway || p.day || p.publicScene)
          traceDecision(summary, 'scope', p.away ? 'away' : lastAway ? 'resume' : 'boundary', p.id);
        lastAway = p.away;
      }
      if (effectiveOps.length < planOps.length) traceDecision(summary, 'profile', 'filtered');
    }
    let original: ImagePlan['images'] | undefined;
    // L0 直接沿用一阶段。其余只复核风险最高的一个截止点并保留原始 index。
    if (
      !profile.comic &&
      profile.naiCharPrompts &&
      plan.images.length > 0 &&
      !controller.signal.aborted
    ) {
      const verify = async () => {
        const handover = previousSceneHandover(live.chat, floor, settings.excludes.customStripTags);
        const scan = (images: ImagePlan['images']) =>
          lintStoryConsistency({
            plan: { ...plan!, images },
            segments: preparedTarget.segments,
            profiles: anchors.entries,
            ops: effectiveOps,
            history,
            nlOn: profile.nl,
            handover,
            tape,
          });
        const raw = scan(clean);
        const lint = tape ? scan(plan.images) : raw;
        const lintHints = lint.lintHints;
        summary.lintHints = [
          ...raw.lintHints,
          ...lintHints.filter((h) => !raw.lintHints.some((x) => x.index === h.index && x.code === h.code)),
        ];
        const enabled = !slot;
        const review =
          tape && continuityPolicy.reviewPolicy
            ? chooseVerification(
                plan.images,
                continuityPolicy.nextMode === 'enforced' && !factsEnabled()
                  ? [...raw.risks, ...lint.risks]
                  : lint.risks,
                enabled,
                tape,
              )
            : undefined;
        const sameRisk = (a: (typeof raw.risks)[number], b: (typeof raw.risks)[number]) =>
          a.index === b.index &&
          a.code === b.code &&
          (continuityPolicy.nextMode !== 'enforced' ||
            (a.actor === b.actor && a.edge === b.edge && a.proof === b.proof && a.position === b.position));
        const issues = [
          ...raw.risks,
          ...lint.risks.filter((h) => !raw.risks.some((x) => sameRisk(x, h))),
        ].slice(0, 48);
        if (tape) {
          summary.risks = issues.map((issue) => {
            const { index, position, code, proof, actor } = issue;
            const frame = plan.images[index],
              point = tape.points[tape.index.get(position)!];
            const actorIndex = frame?.characters.findIndex((c) => c.name === actor) ?? -1;
            return {
              index,
              position,
              code,
              proof,
              resolved: !lint.risks.some((x) => sameRisk(x, issue)),
              ...(summary.projection
                ? {
                    origin: raw.risks.includes(issue) ? ('draft' as const) : ('projection' as const),
                    beat: frame && point ? inferBeat(point, frame) + 1 : undefined,
                    actorIndex: actorIndex >= 0 ? actorIndex : undefined,
                  }
                : {}),
            };
          });
          for (const issue of summary.risks)
            if (!issue.resolved && !review?.indices.includes(issue.index))
              traceDecision(
                summary,
                issue.index < 0 ? 'coverage' : 'verify',
                'deferred',
                issue.position,
                issue.index,
                { proof: [issue.proof] },
              );
        }
        if (!enabled) return;
        const selected = review ?? lint.group;
        const group = {
          position: selected.position,
          indices: selected.indices.filter((i) => {
            const candidate = plan.images[i];
            if (!tape || !containsFutureQuote(tape, candidate.position, JSON.stringify(candidate)))
              return true;
            traceDecision(summary, 'verify', 'discarded', candidate.position, i);
            return false;
          }),
        };
        const fast = review ? review.path === 'L0' : lint.fast;
        budget.path = review?.path ?? (fast ? 'L0' : lintHints.length ? 'L2' : 'L1');
        summary.cutoff = group.position;
        diagnostic('runForFloor:lint', { floor, path: budget.path, cutoff: group.position, lintHints });
        if (
          fast ||
          !group.position ||
          !group.indices.length ||
          budget.planning + budget.verification >= budget.limit
        )
          return;
        const end = preparedTarget.segments.findIndex((p) => p.id === group.position);
        if (end < 0) return;
        const prefix = preparedTarget.segments.slice(0, end + 1);
        const lead = group.indices[0];
        const last = tape?.points[tape.index.get(group.position)!];
        const early = last && beatSlice(last, plan.images[lead]);
        if (early) prefix[end] = { ...prefix[end], text: early };
        const visibleOps = effectiveOps.filter((item) =>
          early ? item.sourceLine < prefix[end].sourceLine : item.sourceLine <= prefix[end].sourceLine,
        );
        original = plan.images.map((img) => ({ ...img, characters: img.characters.map((c) => ({ ...c })) }));
        const created = visibleOps.filter((item) => item.op.kind === 'new');
        const additions =
          view?.profilesByFrame.get(lead) ??
          view?.profilesByPosition.get(group.position) ??
          entriesAtPosition(anchors.entries, created, 0, lockedNames);
        const updates = visibleOps.flatMap(({ op, sourceLine }) => {
          if (op.kind !== 'set') return [];
          const position = preparedTarget.segments.find((p) => p.sourceLine === sourceLine)?.id;
          return position ? [{ position, name: op.name, field: op.field, value: op.value }] : [];
        });
        const safeFrames = tape ? plan.images.map((i) => candidateAt(tape, i)) : undefined;
        const cutoffBeat = safeFrames?.[group.indices[0]]?.beat;
        if (safeFrames) group.indices = group.indices.filter((i) => safeFrames[i].beat === cutoffBeat);
        const groupFrames = group.indices
          .map((idx) => safeFrames?.[idx]?.image ?? plan.images[idx])
          .filter(Boolean);
        const window = tape ? evidenceWindow(prefix, group.position, tape, cutoffBeat) : undefined;
        const localWindowText = window?.text ?? buildGroundingWindow(prefix, group.position);
        if (window) {
          summary.addedBytes = window.addedBytes;
          traceDecision(summary, 'verify', 'boundary', group.position, undefined, { proof: window.proof });
        }
        const groupActorNames = new Set(
          groupFrames.flatMap((img) => img.characters.map((c) => nameKey(c.name))).filter(Boolean),
        );
        const relevantAdditions = additions.filter((entry) => {
          if (groupActorNames.has(nameKey(entry.name))) return true;
          if (entry.aliases?.some((alias) => groupActorNames.has(nameKey(alias)))) return true;
          if (localWindowText.includes(entry.name)) return true;
          return Boolean(entry.aliases?.some((alias) => alias && localWindowText.includes(alias)));
        });
        const verifyEntries = tape || relevantAdditions.length ? relevantAdditions : additions;
        // 独立直连（含副 API 渠道直连）时置顶中性档案上下文，配合协议级抗拦截护甲防止二阶段核验误拒；
        // 仅走 ST 预设且无直连渠道时，由 ST 预设本身提供前缀。
        const verifyJailbreak =
          channel || !usePreset
            ? resolveEffectiveJailbreak(settings.autoTag.prompts?.jailbreak)
            : '';
        // Pass-2 仅需核验当前截止点这一组候选帧，只对局部窗口 + 候选帧自身扫导演范例，
        // 避免把整楼前几千字无关戏码的范例塞进核验请求拖慢速度。
        const exemplarScanInput = [
          localWindowText,
          ...groupFrames.map((img) =>
            [img.tag, img.nl, ...img.characters.map((c) => `${c.tag} ${c.nl}`)].join(' '),
          ),
        ]
          .filter(Boolean)
          .join('\n');
        const directorExemplarsText = scanDirectorExemplars({
          targetStoryText: exemplarScanInput,
          nlOn: profile.nl,
          lockedSize: profile.lockedSize,
          customLibraryText: promptOptions.prompts?.v3DirectorExemplars,
        }).text;
        // Model-facing indices always refer to the original plan, even if the
        // first candidate was dropped. Only eligible indices enter the window.
        const allowed = new Set(group.indices.map((i) => sourceIndices[i]));
        const originalSlots = new Map(sourceIndices.map((source, index) => [source, index]));
        const indexed = rawFrames.map((_, i) => plan.images[originalSlots.get(i) ?? lead]);
        const verifyMessages = buildGroundingVerifyMessages({
          segments: prefix,
          onEvidenceBytes: (n) => {
            summary.addedBytes = n;
          },
          handover,
          lintHints: lintHints.map((h) => ({ ...h, index: sourceIndices[h.index] })),
          cutoff: group.position,
          tape,
          allowedIndices: allowed,
          constraints: lint.risks
            .filter((r) => r.index >= 0 && r.position === group.position)
            .map(({ index, code, proof }) => ({ index: sourceIndices[index], code, proof })),
          images: indexed,
          wardrobeBlock:
            tape && history
              ? formatWardrobeBlock(
                  {
                    ...history,
                    entries: history.entries.filter((e) => groupActorNames.has(nameKey(e.name))),
                  },
                  prefix,
                  true,
                )
              : wardrobeBlock,
          charLibraryText: buildLibraryText(verifyEntries, lockedNames),
          profileUpdates: tape
            ? updates.filter((u) => verifyEntries.some((e) => e.name === u.name))
            : updates,
          nlOn: profile.nl,
          lockedSize: profile.lockedSize,
          jailbreak: verifyJailbreak,
          directorExemplarsText,
        });
        const verifySource = `剧情核验(第 ${floor} 楼)`;
        let rawVerify = '';
        if (!verifyMessages.length || !current()) return;
        const waitMs = deadlineMs(budget.path, channel?.timeoutSec);
        if (!waitMs) {
          traceDecision(summary, 'verify', 'budget');
          return;
        }
        budget.verification++;
        rawVerify = await withDeadline(controller.signal, waitMs, async (signal) => {
          const verifyBypass = buildBypassOption(getRememberedOuterFilterTier(filterScopeKey));
          if (channel) {
            // 二阶段核验是容错增强(超时自动保留一阶段),封顶 180s 超时与 12288 max_tokens,
            // 防止思考模型在核验环节死等 900s 或输出上万 token 拖垮整楼速度。
            const { timeoutSec: verifyTimeoutSec, maxTokens: verifyMaxTokens } = verifyLimits(channel);
            return await requestCompletion(channel, verifyMessages, {
              signal,
              source: verifySource,
              onHistoryId,
              timeoutSec: verifyTimeoutSec,
              maxTokens: verifyMaxTokens,
              ...(verifyBypass ? { bypass: verifyBypass } : {}),
            });
          } else if (usePreset) {
            return await requestViaPreset(verifyMessages, {
              signal,
              source: verifySource,
              onHistoryId,
              presetName,
            });
          } else {
            return await requestViaMainApi(verifyMessages, {
              signal,
              source: verifySource,
              onHistoryId,
              ...(verifyBypass ? { bypass: verifyBypass } : {}),
            });
          }
        });
        if (!controller.signal.aborted && rawVerify) {
          const response = extractVerifierJson(rawVerify) as { fixes?: unknown[] } | null;
          const fixes = Array.isArray(response?.fixes) ? response.fixes : [];
          const submitted = fixes.flatMap((row) => {
            if (
              !row ||
              typeof row !== 'object' ||
              !('index' in row) ||
              typeof row.index !== 'number' ||
              !allowed.has(row.index)
            )
              return [];
            return [{ ...row, index: originalSlots.get(row.index)! }];
          });
          stage(
            'returned',
            submitted.map((r) => sourceIndices[r.index]),
          );
          if (qualify) rawVerify = JSON.stringify({ fixes: submitted });
          const vetted = tape
            ? vetFixes(
                tape,
                clean,
                original,
                rawVerify,
                new Set(group.indices),
                profile.nl,
                profile.lockedSize,
              )
            : undefined;
          if (vetted) {
            for (const row of vetted.reviews) recordReview(summary, row);
            for (const i of vetted.rejected)
              recordFactDecision(summary, i, 'rejected', original[i], original[i], ['DOMAIN_REJECTED']);
            for (const index of vetted.partial)
              traceDecision(summary, 'verify', 'rejected', group.position, index);
            for (const index of vetted.rejected)
              traceDecision(summary, 'verify', 'rejected', group.position, index);
            stage('accepted', []);
            if (vetted.appliedCount) {
              let result = project(vetted.images, clean);
              let after = scan(result.images);
              const conflicts = () => newConflicts(lint.risks, after.risks);
              const bad = conflicts();
              const failed = failedRevisions(clean, original, vetted.targets, result.images);
              if (bad.length || failed.size) {
                // Undo only unsafe siblings. A downstream conflict invalidates its causal group.
                const unsafe = new Set([...failed, ...bad.map((x) => x.index)]);
                const downstream = bad.some((x) => !group.indices.includes(x.index));
                vetted.reasons = vetted.reasons.filter((reason) => {
                  if (
                    !unsafe.has(reason.index) &&
                    (!downstream ||
                      (shotsEnabled() &&
                        bad.every(
                          (x) =>
                            x.actor &&
                            !vetted.images[reason.index].characters.some(
                              (c) => nameKey(c.name) === nameKey(x.actor!),
                            ),
                        )))
                  )
                    return true;
                  traceDecision(summary, 'verify', 'rejected', reason.position, reason.index);
                  const i=reason.index;
                  const target=vetted.targets.get(i);
                  const independent=tape && target && independentRevision(tape,clean[i],original![i],target,bad,failed.has(i));
                  if(independent){
                    vetted.targets.set(i,independent.target);
                    vetted.images[i]=independent.image;
                    if(!vetted.partial.includes(i))vetted.partial.push(i);
                    return true;
                  }
                  vetted.targets.delete(reason.index);
                  vetted.images[reason.index] = clean[reason.index];
                  return false;
                });
                if (!vetted.reasons.length) return;
                result = project(vetted.images, clean);
                after = scan(result.images);
                if (
                  conflicts().length ||
                  failedRevisions(clean, original, vetted.targets, result.images).size
                )
                  return;
              }
              stage(
                'reprojected',
                vetted.reasons.map((r) => sourceIndices[r.index]),
              );
              view = result;
              plan.images = result.images;
              vetted.reasons = vetted.reasons.filter(
                (r) => JSON.stringify(original![r.index]) !== JSON.stringify(plan.images[r.index]),
              );
              vetted.appliedCount = vetted.reasons.length;
              stage(
                'accepted',
                vetted.reasons.map((r) => sourceIndices[r.index]),
              );
              if (summary.projection)
                summary.projection.partial = vetted.reasons.filter((r) =>
                  vetted.partial.includes(r.index),
                ).length;
              for (const reason of vetted.reasons)
                traceDecision(summary, 'verify', 'applied', reason.position, reason.index);
              for (const [i, issue] of (summary.risks ?? []).entries())
                issue.resolved = !after.risks.some((r) => sameRisk(r, issues[i]));
            }
          }
          const fixReport =
            vetted ??
            applyGroundingFixes(
              plan.images,
              rawVerify,
              profile.nl,
              profile.lockedSize,
              new Set(group.indices),
            );
          if (fixReport.appliedCount > 0) {
            for (const { index } of fixReport.reasons)
              recordFactDecision(summary, index, 'applied', original[index], plan.images[index]);
            summary.reasons = appliedReasons(
              fixReport.reasons,
              original,
              plan.images,
              profile.nl,
              [handover, ...preparedTarget.segments.map((s) => s.text)].join('\n'),
            );
            diagnostic('runForFloor:groundingFixed', {
              floor,
              appliedCount: fixReport.appliedCount,
              reasons: summary.reasons,
            });
          }
        }
      };
      try {
        await verify();
      } catch (verifyError) {
        if(verifyError instanceof Error && verifyError.name==='TimeoutError')traceDecision(summary,'verify','timeout');
        summary.verificationFailed = budget.verification > 0;
        if (!run.owns()) return forget();
        console.warn(`[柏宝绘] 第 ${floor} 楼二阶段剧情核验跳过（保留一阶段结果）`, verifyError);
      }
    }

    if (!current()) return;
    // 后楼已经独立落档时，不将后楼事实倒灌，也不写入比它更早的冲突首档。
    const newNames = new Set(floorOps.filter(op => op.kind === 'new').map(op => nameKey(op.name)));
    for (const op of savedOps) if (op.kind === 'new') newNames.delete(nameKey(op.name));
    if (newNames.size && live.chat.slice(floor + 1).some(later => {
      const delta = readCharTagFloorDelta(later);
      return delta?.swipe === (later.swipe_id ?? 0) &&
        delta.ops.some(op => op.kind === 'new' && newNames.has(nameKey(op.name)));
    })) {
      forget();
      toastr.warning('后楼已有同名首档，请核对角色档案后再生成。本次未写入。', '柏宝绘');
      return;
    }
    if(view)for(const fix of view.appearance){
      recordAppearance(summary,fix.name,source);
      traceDecision(summary,'profile','projected',plan.images[fix.index].position,fix.index,{actorIndex:fix.actorIndex});
    }
    if (local && !previousWardrobeDelta?.states) {
      // 旧档/无账本楼的局部图不能反过来成为下一楼的历史穿搭依据。
      for (const image of plan.images) for (const c of image.characters) c.localOnly = true;
    }

    // @占位符按正文位置替换：变化前图片用旧档，变化位置及之后用新档。
    const unknownNames = new Set<string>();
    const guardAndCount: typeof guardAppearance = (base, tag, entry) => {
      const fixed = guardAppearance(base, tag, entry);
      if (fixed !== tag) recordAppearance(summary, entry.name, source);
      return fixed;
    };
    for (const image of plan.images) {
      // 协议只要 tag 时,模型照写的 nl 一律丢掉(ComfyUI 关自然语言同一口径):
      // 留着它就会照常发送,开关等于没关。渠道锁了方向则统一改记锁定值——出图本就按锁走,
      // 这里只是让 tag 里记的方向与实际画幅一致。
      if (!profile.nl) {
        image.nl = '';
        for (const character of image.characters) character.nl = '';
      }
      if (profile.lockedSize) image.size = profile.lockedSize;
      if (image.layout) {
        bakeComicAppearance(
          image.layout,
          entriesAtPosition(anchors.entries, effectiveOps, image.sourceLine, lockedNames),
          unknownNames,
        );
        continue;
      }
      const entries =
        view?.profilesByFrame.get(plan.images.indexOf(image)) ??
        view?.profilesByPosition.get(image.position) ??
        entriesAtPosition(anchors.entries, effectiveOps, image.sourceLine, lockedNames);
      const guarded = profile.naiCharPrompts;
      const bindings = guarded ? bindFrameCharacters(image.characters, entries) : [];
      // 多角色通道的 @引用不能绕过掩码把整份档案（包括服装）塞回 Base 或人物块。
      const expand = (text: string, mode: 'tag' | 'nl', inCharacter = false) => {
        const res = applyCharRefs(text, entries, mode, guarded ? entry => {
          if (mode === 'nl') return entry.name;
          if (inCharacter) return entry.fields.sex.replace(/^1(girl|boy)$/, '$1');
          if (image.characters.length) return '';
          // 旧格式只有 Base 时，@姓名也只能展开当前镜头确知可见的部分。
          return guardAndCount(image.tag, entry.fields.sex, entry);
        } : undefined);
        for (const n of res.unknown) unknownNames.add(n);
        return res.text;
      };
      image.tag = expand(image.tag, 'tag');
      if (!image.tag) throw new Error('画面主提示词仅含角色引用，已阻止写入空提示词');
      // 多角色模式的 Base.nl 已由原协议完成格式与视角检查，后处理不再改写叙事句。
      if (!guarded && image.nl) image.nl = expand(image.nl, 'nl');
      for (const [i, character] of image.characters.entries()) {
        character.tag = expand(character.tag, 'tag', true);
        if (character.nl) character.nl = expand(character.nl, 'nl', true);
        if (!guarded) continue;
        const entry = bindings[i];
        if (entry&&!view) character.tag = guardAndCount(image.tag, character.tag, entry);
        if (!character.tag) throw new Error('角色提示词为空，已阻止写入');
      }
    }
    if (factsEnabled()) plan.images.forEach(finalizeProjection);
    if (qualify && plan.images.some(issueFor)) return forget();
    const nextWardrobeDelta = local
      ? null
      : view
        ? materialize(
            view.delta,
            plan.world ? undefined : tape,
            source,
            swipeId ?? 0,
            local,
            continuityPolicy.nextMode === 'enforced' ? branchKeys(live.chat, floor)[floor] : '',
          )
        : history
          ? reconcileWardrobe({
              history,
              profiles,
              plan,
              original,
              segments: preparedTarget.segments,
              swipe: swipeId ?? 0,
            })
          : makeWardrobeFloorDelta(plan.wardrobe, swipeId ?? 0);
    if (continuityPolicy.nextMode === 'enforced' && nextWardrobeDelta) {
      const staged = {
        ...message,
        mes: source,
        extra: { ...message.extra, [BBI_WARDROBE_EXTRA_KEY]: nextWardrobeDelta },
      };
      const reloaded = readWardrobeFloorDelta(staged);
      if (!reloaded || (nextWardrobeDelta.continuity && !reloaded.continuity)) return forget();
      const next = wardrobeHistory(
        [...live.chat.slice(0, floor), staged],
        floor + 1,
        live.chatMetadata,
        profiles,
      );
      for (const [name, patch] of Object.entries(nextWardrobeDelta.states ?? {})) {
        const active = next.entries.find((e) => e.name === name);
        if (active?.source === 'manual') continue;
        for (const [layer, value] of Object.entries(patch.layers)) {
          const read = active?.state.layers[layer as keyof typeof patch.layers];
          if (value && read?.state !== value.state) {
            traceDecision(summary, 'wardrobe', 'unresolved');
            if (value.state !== 'set' && read?.state === 'set') return forget();
          }
        }
      }
    }
    if (
      nextWardrobeDelta?.continuity?.limited ||
      nextWardrobeDelta?.evidence?.limited ||
      (history && history.entries.length > 32)
    )
      traceDecision(summary, 'wardrobe', 'discarded');
    if (tape && !plan.images.length && !effectiveOps.length && !nextWardrobeDelta) return;
    if (unknownNames.size) {
      // 模型认为这是角色、却没给它建档 —— 该角色在图里将完全没有外貌。
      // 这是漏建档唯一的确定性信号,藏进控制台等于没有,必须让用户看见。
      const names = [...unknownNames].join('、');
      console.warn('[柏宝绘] AI 引用了库里没有的角色占位符,已剥除:', names);
      toastr.warning(`角色「${names}」没有建档，本次画面中缺少其外貌`, '柏宝绘');
    }

    const unsafeToGenerate = (frame: ImagePlan['images'][number]) => {
      if (tape && candidateAt(tape, frame).blocked) return true;
      if (!qualify) return false;
      if (issueFor(frame)) return true;
      const i = plan.images.indexOf(frame);
      return (
        summary.risks?.some(
          (r) =>
            r.index === i &&
            !r.resolved &&
            ['ACTION_REVERSED', 'FORCE_ESCALATION', 'CONTACT_MISSING', 'PHASE_CONFLICT'].includes(r.code),
        ) ?? false
      );
    };
    if (slot && qualify && unsafeToGenerate(plan.images[0])) {
      traceDecision(summary, 'verify', 'discarded', plan.images[0].position, 0);
      return;
    }
    await commitPlan(plan, floorOps, {
      nextWardrobeDelta, requireProof: !!tape, unsafeToGenerate,
      onSaved: () => {
        stage('saved', sourceIndices);
        if (nextWardrobeDelta) safeHistory(() => {
          summary.wardrobe = wardrobeChanges(history?.entries ?? [], nextWardrobeDelta, source);
        });
      },
    });

    // 两个引擎共用一次正文与 extra 提交。局部任务仅允许平移图片槽位。
    async function commitPlan(
      plan: ImagePlan, floorOps: CharTagAutoOp[],
      {
        state, nextWardrobeDelta, requireProof, unsafeToGenerate = () => false, onSaved,
      }: {
        state?: V3FloorStateExtra;
        nextWardrobeDelta?: WardrobeFloorDelta | null;
        requireProof?: boolean;
        unsafeToGenerate?: (frame: ImagePlan['images'][number]) => boolean;
        onSaved?: () => void;
      },
    ): Promise<void> {
      // 单槽重写没给出新提示词:保留原提示词与原图,不替换(空 images 不是错误)。
      if (slot && !plan.images.length) {
        toastr.info('模型没有给出新的提示词，本张保持原样', '柏宝绘');
        return;
      }
      // 没有图片、没有角色变化、没有楼末衣着快照、也没有旧楼层增量要清理时,保持原来的无写入早退。
      if (
        !plan.images.length &&
        !floorOps.length &&
        !state &&
        !saved &&
        !nextWardrobeDelta &&
        !previousWardrobeDelta
      ) {
        if (opts.manual) toastr.info('模型认为本楼没有值得插图的画面', '柏宝绘');
        else console.debug(`[柏宝绘] 第 ${floor} 楼无需插图`);
        return;
      }

      let rebaseNote = '';
      const charDelta: MessageExtraUpdate = {
        key: BBI_CHAR_EXTRA_KEY,
        value: makeCharTagFloorDelta(floorOps, swipeId ?? 0),
      };
      const wardrobeDelta: MessageExtraUpdate | null =
        !useV3 && (nextWardrobeDelta || previousWardrobeDelta)
          ? { key: BBI_WARDROBE_EXTRA_KEY, value: nextWardrobeDelta ?? undefined }
          : null;
      const baseExtraUpdates: MessageExtraUpdate[] = wardrobeDelta
        ? [charDelta, wardrobeDelta]
        : [charDelta];
      if (state) baseExtraUpdates.push({ key: BBI_V3_STATE_EXTRA_KEY, value: state });
      // 只容许本次计划产生的账本差异；保存等待期间的人工作废或回退也会阻止自动出图。
      const expectedDelta = () => local ? undefined : JSON.stringify([
        charDelta.value, wardrobeDelta ? wardrobeDelta.value : message.extra?.[BBI_WARDROBE_EXTRA_KEY],
        ...(state ? [state] : []),
      ]);
      if (!current()) return;
      run.saving();
      let committedDelta: string | undefined;
      let notified = false;
      const result = await applyMessageText(
        floor,
        currentText => {
          if (!run.owns()) return null;
          if (requireProof && currentText !== rawSource) {
            const currentSource = opts.replace || slot ? stripImageTags(currentText) : currentText;
            const remap = relocateProof(
              preparedTarget.segments,
              prepareTargetText(currentSource, targetStripTags).segments,
            );
            if (!remap) return null;
            if (nextWardrobeDelta?.continuity) {
              nextWardrobeDelta.continuity.sourceKey = storyKey(currentSource);
              for (const obj of nextWardrobeDelta.continuity.objects) obj.p = remap.get(obj.p) ?? obj.p;
            }
            if (nextWardrobeDelta?.evidence) {
              const saved = nextWardrobeDelta.evidence;
              saved.sourceKey = storyKey(currentSource);
              for (const row of [...saved.facts, ...saved.props]) row.p = remap.get(row.p) ?? row.p;
            }
            for (const row of summary.trace ?? []) {
              if (row.p) row.p = remap.get(row.p) ?? row.p;
              if (row.proof) row.proof = row.proof.map((p) => remap.get(p) ?? p);
            }
            for (const row of [...summary.lintHints, ...(summary.risks ?? []), ...summary.reasons]) {
              row.position = remap.get(row.position) ?? row.position;
              if ('proof' in row) row.proof = remap.get(row.proof) ?? row.proof;
            }
            if (summary.cutoff) summary.cutoff = remap.get(summary.cutoff) ?? summary.cutoff;
          }
          // 允许第三方改写正文并沿用 rebase，但不覆盖用户另行编辑的旧 tag。
          if (opts.replace && currentText !== rawSource &&
            JSON.stringify(parseImageTags(currentText)) !== JSON.stringify(parseImageTags(rawSource))) return null;
          // 单槽重写:只替换第 seq 条 tag,正文与其它 tag 一字不动,也不需要位置重定位。
          // 模型返回的 position 在这里刻意不参与——画面钉死在原位,它只负责重写内容。
          // 开跑时快照的原文对不上 = 期间被用户/别的流程改过,放弃覆盖(同提示词编辑弹窗)。
          if (slot) {
            if (parseImageTags(currentText)[slot.seq] !== slotRawTag) return null;
            return replaceImageTagAt(currentText, slot.seq, serializeImageTag(plan.images[0]));
          }
          // 选段:保留旧 tag,在当前正文上增量插入。分析期间正文被改过照样按叙事行重定位
          // (旧 tag 同样遮掉,口径与开跑时一致)。
          if (focusGroups) {
            const rebased = rebaseImagePositions(
              currentText,
              preparedTarget.segments,
              plan.images,
              targetStripTags,
            );
            if (!rebased) return null;
            const injected = injectFocusedTags(currentText, rebased.images);
            if (!injected) return null;
            // 要平移旧槽位时,在途出图认的还是旧 seq,出完会记到别的 tag 头上:让它们先跑完
            const shifted = injected.seqMap.some((next, seq) => next !== seq);
            if (shifted && hasActiveGenInSwipe(chatId, floor, markSwipeId)) {
              focusState.failure =
                '本楼有图片正在生成，插入新 tag 会打乱它们的序号；等这些图出完再选段生成';
              return null;
            }
            rebaseNote = describeRebase(rebased.report);
            focusState.injection = injected;
            return injected.text;
          }
          // replace 路径同样以当前正文为基底剔除旧 tag,不能用旧快照
          const base = opts.replace ? stripImageTags(currentText) : currentText;
          if (!plan.images.length) return base;
          // 请求期间用户/别的插件已经贴过 tag:再注入就是重复,交回 build-failed 走放弃分支
          if (!opts.replace && hasImageTagTrace(currentText)) return null;
          const rebased = rebaseImagePositions(
            base,
            preparedTarget.segments,
            plan.images,
            settings.excludes.customStripTags,
          );
          if (!rebased) return null;
          rebaseNote = describeRebase(rebased.report);
          return injectImageTags(base, rebased.images);
        },
        chatId,
        swipeId,
        message,
        // 单槽无 extra 写权限，选段只能平移旧图序号。
        slot
          ? undefined
          : focusGroups
            ? currentMessage => {
                const updates: MessageExtraUpdate[] = [];
                const store = readStore(currentMessage);
                const injection = focusState.injection;
                if (store && injection) {
                  const next = remapSlotSeqs(store, markSwipeId, injection.seqMap, injection.newSeqs.length);
                  if (next !== store) updates.push({ key: BBI_IMAGE_EXTRA_KEY, value: next });
                }
                return updates;
              }
            : () => {
                // Capture values after rebase, before the host gets mutable references.
                committedDelta = expectedDelta();
                return baseExtraUpdates;
              },
        () => {
          if (!current(committedDelta)) return false;
          const committed = parseImageTags(message.mes);
          const prefixKey = currentBranch();
          const permit = (image: ImagePlan['images'][number], seq: number, mode: 'auto' | 'force') => {
            const tag = serializeImageTag(image);
            if (checkCommittedTag && tag !== committed[seq]) {
              traceDecision(summary, 'commit', 'stale', image.position, seq);
              if (summary.projection) summary.projection.blocked++;
              return;
            }
            recordFactDecision(summary, seq, 'permitted');
            markForAutoGenerate(
              chatId,
              floor,
              markSwipeId,
              seq,
              mode,
              checkCommittedTag
                ? activePrompt(
                    chatId,
                    floor,
                    markSwipeId,
                    seq,
                    promptHash(tag),
                    storyKey(message.mes),
                    prefixKey,
                  )
                : undefined,
            );
          };
          notified = true;
          // 仅宿主保存返回且即将触发水合时挂标记。失败或过期任务从未持有标记。
          if (slot) {
            if (unsafeToGenerate(plan.images[0])) {
              if (summary.projection) summary.projection.blocked++;
              traceDecision(summary, 'verify', 'discarded', plan.images[0].position, 0);
            } else permit(plan.images[0], slot.seq, 'force');
          } else if (settings.autoTag.autoGenerate) {
            const seqs = focusState.injection?.newSeqs ?? plan.images.map((_, seq) => seq);
            const ordered = [...plan.images].sort((a, b) => a.sourceLine - b.sourceLine);
            for (const [i, seq] of seqs.entries()) {
              if (ordered[i] && unsafeToGenerate(ordered[i])) {
                  recordFactDecision(summary, seq, 'blocked');
                if (summary.projection) summary.projection.blocked++;
                traceDecision(
                  summary,
                  'verify',
                  'discarded',
                  ordered[i].position,
                  plan.images.indexOf(ordered[i]),
                );
                continue;
              }
              if (ordered[i]) permit(ordered[i], seq, 'auto');
            }
          }
          return true;
        },
      );
      if (result === 'saved') {
        if (!notified || !run.owns()) return forget();
        summary.saved = true;
        onSaved?.();
        if (slot) {
          if (summary.projection?.blocked) {
            toastr.warning('已保存提示词。检测到后续动作提前入画，本次暂停出图。', '柏宝绘');
            return;
          }
          toastr.success(`已重写第 ${slot.seq + 1} 张的提示词，正在按新提示词出图`, '柏宝绘');
          return;
        }
        const injection = focusState.injection;
        if (injection) {
          // key 口径同 floor/registry.ts(chatId|messageId|swipeId|seq)
          remapCollapsedSeqs(`${chatId}|${floor}|${markSwipeId}|`, injection.seqMap, injection.newSeqs.length);
        }
        recomputeCharTags();
        if (rebaseNote) console.info(`[柏宝绘] 第 ${floor} 楼 tag 位置重定位:${rebaseNote}`);
        if (focusGroups) {
          toastr.success(
            `已为第 ${floor} 楼选中的 ${focusGroups.length} 组段落插入 ${plan.images.length} ${profile.comic ? '页漫画分镜' : '个生图 tag'}`,
            '柏宝绘',
          );
        } else if (plan.images.length) {
          toastr.success(
            profile.comic
              ? `已在第 ${floor} 楼插入 ${plan.images.length} 页漫画分镜`
              : `已在第 ${floor} 楼插入 ${plan.images.length} 个生图 tag`,
            '柏宝绘',
          );
        } else if (opts.manual) {
          toastr.info('模型认为本楼没有值得插图的画面', '柏宝绘');
        } else {
          console.debug(`[柏宝绘] 第 ${floor} 楼无需插图`);
        }
        return;
      }
      forget();
      console.info(`[柏宝绘] 第 ${floor} 楼放弃写入生图 tag：${result}`);
      // 单槽重写的放弃原因与全量不同:正文其它部分改没改不重要,关键是这一条 tag 被改过
      if (slot && result === 'build-failed') {
        toastr.warning('这张图的提示词在生成期间已被改动，本次没有覆盖它', '柏宝绘');
      } else if (focusGroups && result === 'build-failed') {
        toastr.warning(
          focusState.failure || '本楼正文在生成期间被大幅改写，选中的段落已对不上，本次没有写入',
          '柏宝绘',
        );
      } else {
        toastr.warning(ABANDON_REASON[result] ?? '本次没有写入生图 tag', '柏宝绘');
      }
    }
  } catch (error) {
    // 请求失败或被切换聊天取消时允许同一正文在后续重新渲染后重试。
    forget();
    if (controller.signal.aborted) return;
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[柏宝绘] 第 ${floor} 楼自动生成 tag 失败`, error);
    toastr.error(message, '柏宝绘自动 tag 失败');
  } finally {
    run.finish();
    safeHistory(() => {
      const { path, planning, verification } = budget;
      summary.elapsedMs=Date.now()-started;
      traceDecision(summary,'commit',summary.saved?'saved':'stale');
      summary.path = path;
      summary.calls = countCalls(planning, verification);
      for (const row of summary.review ?? []) {
        row.status = summary.reasons.some((r) => r.index === row.index) ? 'accepted' : 'rejected';
      }
      attachConsistencyDiagnostic(requestIds, summary);
    });
    diagnostic('runForFloor:budget', { floor, ...budget, total: budget.planning + budget.verification });
  }
}

function cancelAll(): void {
  diagnostic('cancelAll', { scheduled: scheduled.size });
  clearGeneration();
  for (const timer of scheduled) clearTimeout(timer);
  scheduled.clear();
  runs.cancel();
  processed.clear();
}

function scheduleForGeneratedFloor(floor: number, chatId: string): void {
  diagnostic('schedule', { floor, chatId });
  const message = getContext()?.chat[floor];
  if (!message) return;
  const swipeId = activeSwipeId(message);
  const timer = setTimeout(() => {
    scheduled.delete(timer);
    const currentChatId = getContext()?.getCurrentChatId?.() ?? '';
    diagnostic('schedule:fire', { floor, chatId, currentChatId, sameChat: currentChatId === chatId });
    if (currentChatId !== chatId || getContext()?.chat[floor] !== message || activeSwipeId(message) !== swipeId) return;
    void runForFloor(floor);
  }, 0);
  scheduled.add(timer);
}

/**
 * 楼层按钮的手动入口。replace=true 用于「已有 tag 重新生成」:
 * 剔除旧 tag → 分析 → 写回新 tag(旧 tag 随写回消失,旧图留在卡片历史)。
 */
export async function requestFloorTags(floor: number, opts?: { replace?: boolean; note?: string }): Promise<void> {
  // Pre-2.7 integrations request an unfiltered manual redraw with the one-argument API.
  // Interactive callers pass an options object. Scheduled runs never set legacyRequest.
  await runForFloor(floor, {
    manual: true,
    legacyRequest: opts === undefined,
    replace: opts?.replace,
    note: opts?.note,
  });
}

/**
 * 选段生成的手动入口(楼层按钮 → 选段弹窗):只为选中的段落写 tag,相邻段落合成一张,
 * 不相邻的各画一张;本楼旧 tag 与旧图全部保留。lines 是 focusPlan.prepareFocusTarget
 * 口径的 sourceLine(原文物理行号)。
 */
export async function requestFocusedFloorTags(floor: number, selection: FocusSelection): Promise<void> {
  await runForFloor(floor, { manual: true, focus: selection });
}

/**
 * 「AI 重写提示词」的手动入口:只重写并替换第 seq 条 tag(0-based)。
 *
 * 入口在提示词编辑弹窗里(floor/promptEditor.ts)——手改与 AI 改是同一件事的两种手段。
 * 调用方把本函数交给 floor/tagPlanState.ts 的 runTagPlan 托管:请求的生命周期归那个
 * store,**关掉弹窗不中断重写**。
 *
 * 画的仍是原来那个瞬间:写回按 seq 原位替换,模型返回的 position 不参与,措辞口径见
 * slotPlan.buildSlotTaskNote(把该槽位当前提示词喂回去当锚点)。
 * 分析基底剔除全部旧 tag(AI 不该把 tag 当正文),强制输出 1 张;本楼其它 tag 与图片
 * 一字不动,旧图留在该槽位历史里。本次 AI 输出的 changes 一律忽略(首次全量分析时已建档)。
 */
export async function requestSlotTag(floor: number, seq: number): Promise<void> {
  await runForFloor(floor, { manual: true, slot: { seq } });
}

/** 中止某楼在途的 tag 请求(全量分析与单槽重写共用同一把「每楼一把」的锁)。 */
export function cancelFloorTags(floor: number): void {
  const chatId = getContext()?.getCurrentChatId?.() ?? '';
  runs.cancel(chatId, floor, true);
}

/** Only pair automatic tagging with the final render of a real ST generation. */
export function bindAutoTagging(): void {
  if (bound) {
    diagnostic('bind:skip', { reason: 'already-bound' });
    return;
  }
  const context = getContext();
  const events = context?.eventTypes;
  if (!context?.eventSource || !events?.GENERATION_STARTED || !events.CHARACTER_MESSAGE_RENDERED) {
    diagnostic('bind:skip', {
      reason: 'missing-events',
      hasContext: Boolean(context),
      hasEventSource: Boolean(context?.eventSource),
      generationStarted: events?.GENERATION_STARTED ?? null,
      characterRendered: events?.CHARACTER_MESSAGE_RENDERED ?? null,
    });
    return;
  }
  bound = true;

  diagnostic('bind', {
    generationStarted: events.GENERATION_STARTED,
    characterRendered: events.CHARACTER_MESSAGE_RENDERED,
    generationEnded: events.GENERATION_ENDED ?? null,
    generationStopped: events.GENERATION_STOPPED ?? null,
    chatChanged: events.CHAT_CHANGED,
  });
  context.eventSource.on(
    events.GENERATION_STARTED,
    (type: unknown, options: unknown, dryRun: unknown) => {
      const chatId = getContext()?.getCurrentChatId?.() ?? '';
      const eligible = Boolean(
        chatId && !dryRun && typeof type === 'string' && type !== 'quiet' && type !== 'impersonate',
      );
      diagnostic('GENERATION_STARTED', { chatId, type, dryRun, eligible, options });
      beginGeneration(chatId, type, dryRun);
    },
  );
  context.eventSource.on(events.CHARACTER_MESSAGE_RENDERED, (messageId: unknown, type: unknown) => {
    const chatId = getContext()?.getCurrentChatId?.() ?? '';
    const matched = consumeGeneration(chatId, type);
    diagnostic('CHARACTER_MESSAGE_RENDERED', { chatId, messageId, type, matched });
    if (!matched) return;
    const floor = typeof messageId === 'number' ? messageId : Number(messageId);
    if (!Number.isInteger(floor) || floor < 0) {
      diagnostic('render:skip', { chatId, messageId, type, reason: 'invalid-floor' });
      return;
    }
    // Do not block ST finalization, and pin the deferred run to the originating chat.
    scheduleForGeneratedFloor(floor, chatId);
  });
  if (events.GENERATION_ENDED) {
    context.eventSource.on(events.GENERATION_ENDED, (...args: unknown[]) => {
      // ST may emit this before the final CHARACTER_MESSAGE_RENDERED; that render consumes the gate.
      diagnostic('GENERATION_ENDED', { args, action: 'keep-pending-until-final-render' });
    });
  }
  if (events.GENERATION_STOPPED) {
    context.eventSource.on(events.GENERATION_STOPPED, (...args: unknown[]) => {
      diagnostic('GENERATION_STOPPED', { args });
      clearGeneration();
    });
  }
  if (events.MESSAGE_SWIPED) context.eventSource.on(events.MESSAGE_SWIPED, (id: unknown) => {
    const chatId = getContext()?.getCurrentChatId?.();
    const floor = typeof id === 'number' && Number.isInteger(id) && id >= 0 ? id : undefined;
    // 滑楼本身也可能是新一轮生成，不清除 GENERATION_STARTED 留下的门闩。
    runs.cancel(chatId, floor);
    processed.clear();
  });
  if (events.MESSAGE_DELETED) context.eventSource.on(events.MESSAGE_DELETED, cancelAll);
  context.eventSource.on(events.CHAT_CHANGED, (...args: unknown[]) => {
    diagnostic('CHAT_CHANGED', { args, currentChatId: getContext()?.getCurrentChatId?.() ?? '' });
    cancelAll();
  });
}

// Lazy card hydration may run long after save. Retain only identifiers and
// fingerprints, never the chat object or the run's raw LLM input.
function activePrompt(
  chatId: string,
  floor: number,
  swipe: number,
  seq: number,
  hash: string,
  source: string,
  prefixKey: string,
) {
  return () => {
    const ctx = getContext(),
      msg = ctx?.chat[floor];
    if (!ctx || ctx.getCurrentChatId?.() !== chatId || !msg || (msg.swipe_id ?? 0) !== swipe) return false;
    const actual = parseImageTags(msg.mes)[seq];
    return (
      !!actual &&
      promptHash(actual) === hash &&
      storyKey(msg.mes) === source &&
      branchKeys(ctx.chat, floor)[floor] === prefixKey
    );
  };
}
