import { nextEnabled } from './visibilityMask';
import type { TargetSegment } from './clean';
import type { STContext, STMessage } from '@/st/context';
import { BBI_CHAR_EXTRA_KEY } from '@/state/charTags';
import { BBI_WARDROBE_EXTRA_KEY } from '@/autoTag/wardrobe';
import { BBI_V3_STATE_EXTRA_KEY, findV3StateBeforeFloor } from '@/v3/storyStore';

/** 只比较写词实际读取的键。图片生成进度、第三方 extra 等不应使规划失效。 */
function deltaVersion(message: STMessage, watchV3 = false): string {
  const values = [message.extra?.[BBI_CHAR_EXTRA_KEY], message.extra?.[BBI_WARDROBE_EXTRA_KEY]];
  if (watchV3) values.push(message.extra?.[BBI_V3_STATE_EXTRA_KEY]);
  return JSON.stringify(values);
}

function swipe(message: STMessage): number | null {
  return Array.isArray(message.swipes) ? message.swipe_id ?? 0 : null;
}

/** 存字符串引用逐项精确比较，不拼接整本聊天，也不用短哈希裁决写权限。 */
export function captureRunVersion(context: STContext, floor: number, readSeed: () => string, watchV3 = false) {
  const chatId = context.getCurrentChatId?.();
  const seed = readSeed();
  const prefix = context.chat.slice(0, floor).map(m => ({
    message: m, text: m.mes, name: m.name, user: m.is_user, system: m.is_system, type: m.extra?.type,
    swipe: swipe(m), delta: deltaVersion(m),
  }));
  const target = context.chat[floor];
  const targetSwipe = swipe(target);
  const delta = deltaVersion(target, watchV3);
  // V3 是全量快照，只需比较本次读取的最近有效前楼，避免序列化全部历史快照。
  const previousState = watchV3 && JSON.stringify(findV3StateBeforeFloor(context.chat, floor));
  const identity = { date: target.send_date, name: target.name, user: target.is_user, system: target.is_system, type: target.extra?.type };
  return (live: STContext | null, expectedDelta = delta): boolean => {
    if (!live || live.getCurrentChatId?.() !== chatId) return false;
    const now = live.chat[floor];
    // 与 messageEdit 的消息身份约定一致。目标正文交给原有 rebase 与槽位 CAS。
    if (!now || (now !== target && !identity.date) || now.send_date !== identity.date ||
      now.name !== identity.name || now.is_user !== identity.user || now.is_system !== identity.system ||
      now.extra?.type !== identity.type || swipe(now) !== targetSwipe || readSeed() !== seed) return false;
    if (deltaVersion(now, watchV3) !== expectedDelta) return false;
    if (watchV3 && JSON.stringify(findV3StateBeforeFloor(live.chat, floor)) !== previousState) return false;
    return prefix.every((item, i) => {
      const m = live.chat[i];
      return m === item.message && m.mes === item.text && m.name === item.name &&
        m.is_user === item.user && m.is_system === item.system && m.extra?.type === item.type &&
        swipe(m) === item.swipe && deltaVersion(m) === item.delta;
    });
  };
}

interface Job {
  chatId: string;
  floor: number;
  controller: AbortController;
  phase: 'waiting' | 'reading' | 'saving';
  done: Promise<void>;
  stopped: Promise<void>;
}

/** 同楼最后一次请求拥有提交权；后楼先等已登记的前楼，逆序启动则作废已读取旧前缀的任务。 */
export class RunGuard {
  private readonly jobs = new Set<Job>();

  claim(chatId: string, floor: number) {
    for (const job of this.jobs) {
      if (job.chatId !== chatId) continue;
      if (job.floor === floor || (job.floor > floor && job.phase === 'reading')) job.controller.abort();
    }
    let release!: () => void;
    const controller = new AbortController();
    const job: Job = {
      chatId, floor, controller, phase: 'waiting',
      done: new Promise<void>(resolve => { release = resolve; }),
      stopped: new Promise<void>(resolve => controller.signal.addEventListener('abort', () => resolve(), { once: true })),
    };
    this.jobs.add(job);
    const owns = () => this.jobs.has(job) && !job.controller.signal.aborted;
    const ready = async () => {
      // 同一轮批量请求先全部登记，再按楼序取前缀。
      await Promise.resolve();
      while (owns()) {
        const blockers = [...this.jobs].filter(other =>
          other !== job && other.chatId === chatId && (other.phase === 'saving' ||
            (other.floor < floor && !other.controller.signal.aborted)));
        if (!blockers.length) {
          job.phase = 'reading';
          return true;
        }
        // 忽略 abort 的旧渠道也不能卡住队列。已经提交给宿主的保存必须等它结束。
        await Promise.race([job.stopped, ...blockers.map(other => other.phase === 'saving'
          ? other.done : Promise.race([other.done, other.stopped]))]);
      }
      return false;
    };
    return {
      controller: job.controller, owns, ready,
      saving: () => { job.phase = 'saving'; },
      finish: () => { this.jobs.delete(job); release(); },
    };
  }

  cancel(chatId?: string, floor?: number, exact = false): void {
    for (const job of this.jobs) {
      if ((!chatId || job.chatId === chatId) && (floor === undefined || (exact ? job.floor === floor : job.floor >= floor))) {
        job.controller.abort();
      }
    }
  }
}

/** A complete monotone match is required. Reject ambiguous or evidence-bearing insertions. */
export function relocateProof(before: readonly TargetSegment[], after: readonly TargetSegment[]) {
  const map = new Map<string, string>();
  let n = 0;
  for (const line of after) {
    if (before[n]?.text === line.text) {
      map.set(before[n++].id, line.id);
      continue;
    }
    if (
      before.some((p) => p.text === line.text) ||
      (nextEnabled() && /并未|不曾|没有|未曾|正要|扶住|抱起|揉了揉|扛起|摇摆/.test(line.text)) ||
      /上车|车里|车内|坐进|出门|进门|进入|离开|走廊|室内|屋外|换|穿|脱|摘|衣|衫|裤|鞋|裙|靴|发色|造型|妆|梦|醒|幻想|照片|回忆|现实|次日|天后|周后|清晨|深夜|夜晚|白天|雨|雪|交给|递|放下|损坏|拿|握|抓|打碎|湿|擦|血|灯光|次晨|次晚|翌日|一早|day|night|dream|wear|car/i.test(
        line.text,
      )
    )
      return;
  }
  return n === before.length ? map : undefined;
}
