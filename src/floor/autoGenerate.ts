import { witnessesEnabled, factsEnabled } from '../autoTag/visibilityMask';
/**
 * 「写入 tag 后自动生成图片」握手(autoTag.autoGenerate,默认开)。
 *
 * 时序:runner 写入 tag 前为每个新槽位挂上标记 → applyMessageText 内部触发
 * MESSAGE_EDITED / MESSAGE_UPDATED → 楼层重渲染、卡片水合挂载 →
 * 卡片 onMounted 消费本槽位标记并自动开始生成。
 *
 * 标记一次性:消费即删,重水合不会重复触发;楼层懒渲染(群聊等)时标记暂存,
 * 等楼层真正渲染再消费;切聊天/删楼时整体清空,避免污染其它聊天或旧槽位。
 *
 * 两种模式(mode):
 * - 'auto':自动流程(runner 写完 tag)。仅在「这条提示词还没有图」时才开跑,
 *   已有结果/在途任务时让位给用户手动操作。
 * - 'force':用户明确点了「应用并重新生成」(提示词编辑弹窗)。无条件开跑 ——
 *   来回改回旧提示词时该桶可能已有历史(phase=ready),但用户要的就是新图。
 */

/** 标记模式:见文件头注释。 */
export type AutoGenerateMode = 'auto' | 'force';

/** 卡片展示相位(与 Card.vue 的 Phase 同构;这里只列判定用得到的)。 */
export type AutoGeneratePhase = 'pending' | 'queued' | 'generating' | 'ready' | 'stale' | 'error';

interface GenerationPermit {
  mode: AutoGenerateMode;
  matches?: () => boolean;
}
const flags = new Map<string, GenerationPermit>();

function key(chatId: string, messageId: number, swipeId: number, seq: number): string {
  return `${chatId}|${messageId}|${swipeId}|${seq}`;
}

export function markForAutoGenerate(
  chatId: string,
  messageId: number,
  swipeId: number,
  seq: number,
  mode: AutoGenerateMode = 'auto',
  matches?: () => boolean,
): void {
  flags.set(key(chatId, messageId, swipeId, seq), { mode, matches });
}

/** 消费本槽位的自动生成标记:有则删除并返回其模式(只触发一次),无则 null。 */
export function consumeAutoGenerate(
  chatId: string,
  messageId: number,
  swipeId: number,
  seq: number,
): AutoGenerateMode | null {
  const k = key(chatId, messageId, swipeId, seq);
  const permit = flags.get(k);
  if (!permit) return null;
  flags.delete(k);
  if (permit.matches && !permit.matches()) return null;
  if (factsEnabled()) {
    dispatched.set(k, permit);
    queueMicrotask(() => {
      if (dispatched.get(k) === permit) dispatched.delete(k);
    });
  }
  return permit.mode;
}

/**
 * 该不该真的开跑。**刻意做成纯函数**:Card.vue 没有单测(仓里没装 jsdom /
 * @vue/test-utils,vitest 跑在 node 环境),判定留在组件里就锁不住。
 *
 * 'auto' 放过 pending 与 **stale**:stale 的含义正是「tag 变了、当前提示词还没有图」,
 * 这恰恰是该自动出图的时刻。曾经这里只放 pending,导致楼层「重新生成 tag」在已出过图的
 * 楼层上静默失效(新 tag 写进去了、卡片却停在旧图不动);多 tag 楼层更怪 —— 有旧图的
 * 槽位被拦、纯新增的槽位照跑,看起来「一半在生成一半不动」。
 *
 * ready / queued / generating / error 仍然不放:已有本提示词的结果、已有在途任务,
 * 或上一轮刚失败(重试交给用户点,免得错误配置下自动重试打满后端)。
 */
export function shouldAutoGenerate(mode: AutoGenerateMode, phase: AutoGeneratePhase): boolean {
  if (mode === 'force') return true;
  return phase === 'pending' || phase === 'stale';
}

/** 撤销某楼层的全部标记(写回正文失败时调用)。 */
export function clearAutoGenerateForFloor(chatId: string, messageId: number): void {
  const prefix = `${chatId}|${messageId}|`;
  for (const k of dispatched.keys()) if (k.startsWith(prefix)) dispatched.delete(k);
  for (const k of [...flags.keys()]) {
    if (k.startsWith(prefix)) flags.delete(k);
  }
}

/** 清空全部标记(切聊天 / 删楼后的全量重建时调用)。 */
export function clearAutoGenerateFlags(): void {
  flags.clear();
  dispatched.clear();
}

export type ImageReceipt = {
  origin: 'auto' | 'manual' | 'external';
  result: 'saved';
  requestId: string;
  hash: string;
  branch: string;
  floor: number;
  swipe: number;
  seq: number;
};
const dispatched = new Map<string, GenerationPermit>();
// A result can outlive both dispatch and UI hydration. Keep the original
// capability on the receipt itself, separate from the generator's live check.
const receiptOwners = new WeakMap<ImageReceipt, () => boolean>();
export const resultProofs = new WeakMap<object, ImageReceipt>();
// Branch predicate is deliberately ephemeral. No chat id or message text is stored.
export const pendingReceipts = new WeakMap<ImageReceipt, () => boolean>();
export function assertActiveReceipt(result: object) {
  const receipt = resultProofs.get(result);
  if (
    receipt &&
    (pendingReceipts.get(receipt)?.() === false ||
      (witnessesEnabled() && receiptOwners.get(receipt)?.() === false))
  )
    throw new DOMException('生成所属分支或图签已变化', 'AbortError');
  return receipt;
}
let counter = 0;

// Card consumes its permit and starts the job in the same synchronous turn.
// Capture ownership before queueing. Never associate a later manual retry by time.
export function captureDispatch(
  chat: string,
  input: object,
  hash: string,
  branch: string,
): ImageReceipt | undefined {
  if (!factsEnabled()) return;
  const { messageId, swipeId, seq } = input as { messageId: number; swipeId: number; seq: number };
  if (![messageId, swipeId, seq].every(Number.isSafeInteger)) return;
  const id = key(chat, messageId, swipeId, seq);
  const permit = dispatched.get(id);
  dispatched.delete(id);
  if (witnessesEnabled() && permit?.matches && !permit.matches())
    throw new DOMException('图签已失效', 'AbortError');
  const receipt: ImageReceipt = {
    origin: permit?.mode === 'auto' ? 'auto' : 'manual',
    hash,
    branch,
    floor: messageId,
    swipe: swipeId,
    seq,
    requestId: Date.now().toString(36) + '-' + (++counter).toString(36),
    result: 'saved',
  };
  if (witnessesEnabled() && permit?.matches) receiptOwners.set(receipt, permit.matches);
  return receipt;
}
export function readReceipt(entry: { receipt?: ImageReceipt; meta?: unknown }) {
  const v = entry.receipt;
  if (
    v &&
    typeof v.requestId === 'string' &&
    /^[a-z0-9]+-[a-z0-9]+$/.test(v.requestId) &&
    v.result === 'saved' &&
    ['auto', 'manual', 'external'].includes(v.origin) &&
    [v.floor, v.swipe, v.seq].every((x) => Number.isSafeInteger(x) && x >= 0)
  )
    return v;
  const meta = entry.meta as { positive?: unknown } | undefined;
  return typeof meta?.positive === 'string'
    ? ({ origin: 'unknown', result: 'unverified', base: 'available', characters: 'unknown' } as const)
    : ({ origin: 'unknown', result: 'unverified' } as const);
}
