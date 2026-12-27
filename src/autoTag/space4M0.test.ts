import { it, expect, beforeEach, afterEach } from 'vitest';
import { witnessPolicy } from './visibilityMask';
import { replay } from './space4.testSupport';
import {
  readReceipt,
  captureDispatch,
  consumeAutoGenerate,
  markForAutoGenerate,
} from '../floor/autoGenerate';
import {
  createDiagnostic,
  recordReview,
  reviewDelta,
  countCalls,
  recordShots,
  wardrobeChanges,
} from './consistencyDiagnostic';
import { prepareTargetText } from './clean';
import { parseOutfit } from './wardrobeLayers';
const before = { tag: 'pov', nl: 'look', characters: [{ name: '甲', tag: 'girl', nl: 'stand' }] };
const report = () => createDiagnostic(1, 'manual');
function receipt(seq: number) {
  if (seq) {
    markForAutoGenerate('chat', 1, 0, seq);
    consumeAutoGenerate('chat', 1, 0, seq);
  }
  return captureDispatch('chat', { messageId: 1, swipeId: 0, seq }, 'same', 'root')!;
}
const delta = (p = 'P1') => reviewDelta(0, p, before, before, '', 0, 0);

const savedMode = witnessPolicy.mode;
beforeEach(() => {
  witnessPolicy.mode = 'enforced';
});
afterEach(() => {
  witnessPolicy.mode = savedMode;
});
it('S4C-M0-01 三图按 1,2,0 返回', () => {
  const sample = replay('S4C-M0-01');
  const a = [1, 2, 0].map(receipt).sort((x, y) => x.seq - y.seq);
  expect(sample.paragraphs[a[0].seq]).toContain('举手');
  expect(a.map((x) => x.origin)).toEqual(['manual', 'auto', 'auto']);
});

it('S4C-M0-02 四图按 1,2,3,0 返回', () => {
  const a = [1, 2, 3, 0].map(receipt);
  expect(a.find((x) => x.seq === 0)?.origin).toBe('manual');
  expect(a.find((x) => x.seq === 3)?.origin).toBe('auto');
});

it('S4C-M0-03 写词手动且各图回执不同', () => {
  expect(report().mode).toBe('manual');
  expect(receipt(1).origin).toBe('auto');
});

it('S4C-M0-04 同词两个相邻槽', () => {
  const a = [receipt(1), receipt(2)];
  expect(a[0].hash).toBe(a[1].hash);
  expect(a[0].seq).not.toBe(a[1].seq);
  expect(a[0].requestId).not.toBe(a[1].requestId);
});

it('S4C-M0-05 规划与核验返回值不同', () => {
  const old = structuredClone(before);
  expect(
    reviewDelta(0, 'P2', before, { tag: 'night', nl: 'dark', characters: [] }, '', 1, 2).channelMask,
  ).toBe(15);
  expect(before).toEqual(old);
});

it('S4C-M0-06 诊断有第一拍及采纳', () => {
  const r = report();
  recordReview(r, { ...delta(), status: 'accepted', lost: 2 });
  expect(r.review?.[0]).toMatchObject({ originalBeat: 1, proposedBeat: 1, lost: 2, status: 'accepted' });
});

it('S4C-M0-07 返回一条但被拒绝', () => {
  const r = report();
  recordShots(r, 'returned', [1]);
  recordShots(r, 'accepted', []);
  recordReview(r, { ...delta(), status: 'rejected' });
  expect(r.shots?.stages.accepted?.count).toBe(0);
  expect(r.review?.[0].status).toBe('rejected');
});

it('S4C-M0-08 L0 直接完成', () => {
  expect(countCalls(1, 0)).toEqual({ planning: 1, verification: 0, total: 1 });
});

it('S4C-M0-09 先失败再成功并核验', () => {
  const sample = replay('S4C-M0-09');
  const attempts = sample.input.includes('重试') ? 2 : 1;
  expect(countCalls(attempts, 1)).toMatchObject({ planning: 2, verification: 1, total: 3 });
});

it('S4C-M0-10 无图纯对话', () => {
  const r = report();
  recordShots(r, 'planned', []);
  expect(r.shots?.stages.planned?.count).toBe(0);
  expect(r.shots?.stages.saved).toBeUndefined();
});

it('S4C-M0-11 计划早晚两图', () => {
  expect([delta('P4'), delta('P3')].map((x) => x.p)).toEqual([4, 3]);
});

it('S4C-M0-12 楼级诊断被截尾', () => {
  expect(report().review).toBeUndefined();
  expect(delta('P...').p).toBe(0);
});

it('S4C-M0-13 理由称断字，输入无竖线', () => {
  expect(reviewDelta(0, 'P1', before, before, '清断字', 0, 0)).toMatchObject({
    pipes: 0,
    formatting: true,
    channelMask: 0,
  });
});

it('S4C-M0-14 诊断含角色及正文、网址、密钥诱饵', () => {
  const r = report();
  recordReview(r, reviewDelta(0, '正文', before, { ...before, nl: 'https://secret.com' }, '密钥', 1, 1));
  expect(JSON.stringify(r)).not.toMatch(/甲|正文|secret|密钥/);
});

it('S4C-M0-15 空角色块、缺元信息的旧图', () => {
  expect(readReceipt({})).toMatchObject({ origin: 'unknown' });
  expect(reviewDelta(0, 'P3', before, { ...before, characters: [] }, '', 0, 0).channelMask).toBe(12);
});

it('S4C-M0-16 影子路径执行两次', () => {
  witnessPolicy.mode = 'shadow';
  const r = report();
  recordReview(r, delta());
  recordReview(r, delta());
  expect(r).toEqual(report());
});

it('S4C-M0-17 缺失回执但有缓存图', () => {
  expect(readReceipt({ meta: { positive: 'visible' } })).toMatchObject({
    origin: 'unknown',
    base: 'available',
    characters: 'unknown',
  });
});

it('S4C-M0-18 账户尾串为空而差分存在', () => {
  expect(
    wardrobeChanges(
      [],
      { v: 1, swipe: 0, entries: { 甲: '' }, states: { 甲: parseOutfit('red skirt') } },
      '',
    )[0].layers[0].state,
  ).toBe('set');
});

it('S4C-M0-19 核验只建议样式整理', () => {
  expect(reviewDelta(0, 'P2', before, { ...before, nl: 'look.' }, '仅清格式', 1, 1)).toMatchObject({
    formatting: true,
    channelMask: 2,
    lost: 0,
  });
});

it('S4C-M0-20 含标题、作者附言和图签', () => {
  const r = prepareTargetText('第一章\n作者附言\n\n甲坐下。', []);
  expect(r.segments.at(-1)).toMatchObject({ sourceLine: 3, text: '甲坐下。' });
  expect(r.promptText).toContain('⟦P3⟧');
});
