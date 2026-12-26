import { describe, expect, it } from 'vitest';
import { RunGuard } from './runGuard';

describe('runGuard', () => {
  it('orders same-turn claims by floor, independently per chat', async () => {
    const runs = new RunGuard();
    const later = runs.claim('story', 4);
    const pending = later.ready();
    const earlier = runs.claim('story', 3);
    const other = runs.claim('elsewhere', 4);
    expect(await earlier.ready()).toBe(true);
    expect(await other.ready()).toBe(true);
    expect(later.owns()).toBe(true);
    earlier.finish();
    expect(await pending).toBe(true);
    later.finish();
    other.finish();
  });
  it('does not wait for obsolete transport and never revives old owners', async () => {
    const runs = new RunGuard();
    const cancelled = runs.claim('a', 1);
    await cancelled.ready();
    const queued = runs.claim('a', 2);
    const ready = queued.ready();
    await Promise.resolve();
    const winner = runs.claim('a', 1);
    expect(await winner.ready()).toBe(true);
    winner.finish();
    expect(await ready).toBe(true);
    expect(cancelled.owns()).toBe(false);
    cancelled.finish();
    expect(queued.owns()).toBe(true);
    queued.finish();
  });
  it('cannot pass an outstanding host save even if another request supersedes it', async () => {
    const guard = new RunGuard();
    const old = guard.claim('a', 2);
    await old.ready();
    old.saving();
    const next = guard.claim('a', 2);
    let started = false;
    const ready = next.ready().then(value => { started = value; });
    await Promise.resolve();
    await Promise.resolve();
    expect(old.owns()).toBe(false);
    expect(started).toBe(false);
    old.finish();
    await ready;
    expect(started).toBe(true);
    next.finish();
  });
  it('cancels a swipe suffix immediately including a job still waiting for the prefix', async () => {
    const guard = new RunGuard();
    const first = guard.claim('a', 1);
    await first.ready();
    const later = guard.claim('a', 3);
    const ready = later.ready();
    await Promise.resolve();
    guard.cancel('a', 2);
    expect(await ready).toBe(false);
    expect(first.owns()).toBe(true);
    first.finish();
    later.finish();
  });
});

import { vi } from 'vitest';
import { captureRunVersion, relocateProof } from './runGuard';
import { branchKeys, CharIdentityIndex } from '@/state/charIdentity';
import {
  BBI_WARDROBE_EXTRA_KEY,
  wardrobeHistory,
  readWardrobeFloorDelta,
  withContinuity,
  makeWardrobeFloorDelta,
  removeManualWardrobeOverride,
  setManualWardrobeOverride,
} from './wardrobe';
import { collectEvidence } from './storyEvidence';
import { prepareTargetText } from './clean';
import { applyMessageText } from '@/st/messageEdit';
import type { STContext, STMessage } from '@/st/context';
import { diagnosticView } from '@/pages/history/diagnosticView';
import { createDiagnostic, recordAppearance } from './consistencyDiagnostic';
import { continuityPolicy } from './frameDecision';
import { emptyCharFields } from '@/state/charTags';
import { materialize } from './wardrobePlan';
const bmsg = (mes: string, entry?: string): STMessage => ({
  mes,
  name: 'N',
  is_system: false,
  is_user: false,
  swipes: [mes],
  swipe_id: 0,
  extra: entry ? { [BBI_WARDROBE_EXTRA_KEY]: { v: 1, swipe: 0, entries: { 甲方: entry } } } : {},
});
const bprofile = {
  name: '甲方',
  aliases: ['小甲'],
  fields: emptyCharFields(),
  source: 'manual' as const,
  nl: '',
  raw: '',
  history: [],
  desc: '',
};
const bHistory = (chat: STMessage[], meta = {}) =>
  wardrobeHistory(chat, chat.length, meta, [bprofile]).entries;
const bHost = (chat: STMessage[]) =>
  ({
    chat,
    chatMetadata: {},
    saveChat: vi.fn(async () => {}),
    getCurrentChatId: () => 's',
  }) as unknown as STContext;
const bTape = (text: string) =>
  collectEvidence({ actors: ['甲方'], segments: prepareTargetText(text, []).segments });
const bStored = (text: string, chat: STMessage[] = []) =>
  withContinuity(
    makeWardrobeFloorDelta({ 甲方: 'blue shirt' }, 0),
    bTape(text),
    text,
    0,
    branchKeys(chat, chat.length).at(-1),
  )!;

import { projectionPolicy as s4Policy } from './visibilityMask';
import { beforeEach as beforeS4 } from 'vitest';
beforeS4(({ task }) => {
  if (!/^\[[A-Z]\d*-\d+\]/.test(task.name)) return;
  const prior = s4Policy.nextMode;
  s4Policy.nextMode = 'enforced';
  return () => {
    s4Policy.nextMode = prior;
  };
});

it('[B-01] 旧 v1 仅 entries，无 states', () => {
  const m = bmsg('甲方走过来。', 'green skirt');
  const snapshot = JSON.stringify(m);
  expect(bHistory([m])[0].outfit).toBe('green skirt');
  expect(JSON.stringify(m)).toBe(snapshot);
});

it('[B-02] 手动整串覆盖，单层恢复继承', () => {
  const host = bHost([bmsg('先前。', 'blue skirt')]);
  vi.stubGlobal('window', { SillyTavern: { getContext: () => host } });
  try {
    expect(setManualWardrobeOverride('甲方', 'red shirt, red skirt')).toBe(true);
    expect(removeManualWardrobeOverride('甲方', 'bottom')).toBe(true);
    expect(bHistory(host.chat, host.chatMetadata)[0].outfit).toBe('red shirt, blue skirt');
  } finally {
    vi.unstubAllGlobals();
  }
});

it('[B-03] 陈旧图含被清掉或过期的鞋', () => {
  const old = bmsg(
    '<bbi_image>full body<characters>[{"name":"甲方","tag":"girl, shoes"}]</characters></bbi_image>',
  );
  for (const state of ['cleared', 'stale']) {
    const m = bmsg('甲方停下。');
    m.extra![BBI_WARDROBE_EXTRA_KEY] = {
      v: 1,
      swipe: 0,
      states: { 甲方: { layers: { footwear: { state, tags: [], conditions: {} } }, conditions: {} } },
      entries: {},
    };
    expect(bHistory([old, m])[0].state.layers.footwear?.state).toBe(state);
  }
});

it('[B-04] 新 continuity 损坏、未知版或丢引用', () => {
  const m = bmsg('甲方站着。');
  const v = bStored(m.mes);
  for (const c of [
    { rev: 88 },
    { ...v.continuity, objects: [{ status: 'held' }] },
    { ...v.continuity, sourceKey: 'bad' },
    { ...v.continuity, epochs: [{ actor: '不存在', epoch: 1, suspended: [] }] },
    { ...v.continuity, epochs: [{ actor: '甲方', epoch: 1, suspended: ['top'] }] },
  ]) {
    m.extra![BBI_WARDROBE_EXTRA_KEY] = { ...v, continuity: c };
    const r = readWardrobeFloorDelta(m);
    expect(r?.continuity).toBeUndefined();
    expect(r?.entries.甲方).toBe('blue shirt');
  }
});

it('[B-05] 滑楼刚切 swipe_id，mes 仍是旧值', () => {
  const m = bmsg('旧楼', 'old coat');
  m.swipes!.push('新楼');
  m.swipe_id = 1;
  expect(bHistory([m])).toEqual([]);
});

it('[B-06] 同楼两个 swipe 各有不同角色与衣着', () => {
  const a = bmsg('红', 'red shirt'),
    b = bmsg('蓝', 'blue shirt');
  b.swipe_id = 1;
  b.swipes = ['红', '蓝'];
  b.extra![BBI_WARDROBE_EXTRA_KEY] = { v: 1, swipe: 1, entries: { 甲方: 'blue shirt' } };
  expect([a, b, a].map((m) => bHistory([m])[0].outfit)).toEqual(['red shirt', 'blue shirt', 'red shirt']);
});

it('[B-07] 删中间楼后下游复用旧序号', () => {
  const a = bmsg('甲方站着'),
    b = bmsg('他走了'),
    m = bmsg('他回来');
  m.extra![BBI_WARDROBE_EXTRA_KEY] = bStored(m.mes, [a, b]);
  expect(bHistory([a, b, m])[0].outfit).toBe('blue shirt');
  expect(bHistory([a, m])).toEqual([]);
});

it('[B-08] 分支克隆相同前缀后修改别名', () => {
  const a = [bprofile],
    b = structuredClone(a);
  b[0].aliases = ['甲哥'];
  expect(new CharIdentityIndex(a).resolve('小甲').kind).toBe('bound');
  expect(new CharIdentityIndex(b).resolve('小甲').kind).toBe('unknown');
  expect(bHistory([bmsg('旧', 'blue shirt')])).toHaveLength(1);
});

it('[B-09] 先发后楼再发前楼，响应逆序', async () => {
  const g = new RunGuard(),
    b = g.claim('s', 4);
  await b.ready();
  const a = g.claim('s', 3);
  await a.ready();
  expect(b.owns()).toBe(false);
  a.finish();
  b.finish();
});

it('[B-10] 同楼重生成覆盖前次慢结果', async () => {
  const g = new RunGuard(),
    a = g.claim('s', 1);
  await a.ready();
  const b = g.claim('s', 1);
  await b.ready();
  expect([a, b].filter((x) => x.owns())).toEqual([b]);
  b.finish();
  a.finish();
});

it('[B-11] 核验期间修改手动角色或全局锁', () => {
  const host = bHost([bmsg('原文')]);
  let key = 'manual';
  const current = captureRunVersion(host, 0, () => key);
  key = 'global locked';
  expect(current(host)).toBe(false);
});

it('[B-12] 切聊天后旧结果抵达', () => {
  const host = bHost([bmsg('原文')]);
  const check = captureRunVersion(host, 0, () => 's');
  host.getCurrentChatId = () => 'other';
  expect(check(host)).toBe(false);
});

it('[B-13] 只改变空行或图签偏移', () => {
  const p = (text: string) => prepareTargetText(text, []).segments;
  expect(relocateProof(p('第一行\n第二行'), p('第一行\n\n第二行'))?.get('P2')).toBe('P2');
});

it('[B-14] 正文增加否定、删锚点或重复相同台词', () => {
  const p = (text: string) => prepareTargetText(text, []).segments;
  for (const text of ['她没有握手', '她离开', '她握手\n她握手'])
    expect(relocateProof(p('她握手'), p(text))).toBeUndefined();
});

it('[B-15] 选段或单槽改写', () => {
  const d = bStored('甲方站着。');
  const prior = JSON.stringify(d);
  expect(materialize(d, bTape('甲方站着。'), '甲方站着。', 0, true)).toBeNull();
  expect(JSON.stringify(d)).toBe(prior);
});

it('[B-16] 保存失败且用户在失败后手改', async () => {
  const m = bmsg('old'),
    ctx = bHost([m]);
  const notify = vi.fn();
  ctx.saveChat = vi.fn(async () => {
    m.mes = 'user';
    throw Error('offline');
  });
  vi.stubGlobal('window', { SillyTavern: { getContext: () => ctx } });
  vi.stubGlobal('document', { querySelector: () => null });
  try {
    await expect(applyMessageText(0, () => 'plan', 's', 0, m, undefined, notify)).rejects.toThrow('offline');
    expect(m.mes).toBe('user');
    expect(notify).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

it('[B-17] 单楼扩展超过 8KiB', () => {
  const t = bTape('甲方举手。');
  t.points[0].props = Array.from({ length: 200 }, (_, i) => ({
    item: 'phone',
    instance: 'phone@甲' + i,
    status: 'held' as const,
    p: 'P1',
    owner: '甲' + i,
  }));
  const r = withContinuity(makeWardrobeFloorDelta({ 甲方: 'no shoes' }, 0), t, '甲方举手。', 0);
  expect(r?.continuity?.limited).toBe(true);
  expect(new TextEncoder().encode(JSON.stringify(r!.continuity)).length).toBeLessThanOrEqual(8192);
  expect(r!.states!.甲方.layers.footwear?.state).toBe('cleared');
});

it('[B-18] 复制诊断与关闭策略开关', () => {
  const d = createDiagnostic(1, 'manual');
  recordAppearance(d, 'https://example.test/token', '全文');
  expect(diagnosticView(d).text).not.toMatch(/https|token|全文/);
  continuityPolicy.nextMode = 'off';
  expect(bHistory([bmsg('p', 'red coat')])[0].outfit).toBe('red coat');
  expect(continuityPolicy.mode).toBe('enforced');
});
