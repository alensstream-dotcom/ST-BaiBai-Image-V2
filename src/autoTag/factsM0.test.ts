import { it, expect, beforeEach, afterEach } from 'vitest';
import {
  historyEntries,
  latestStaleEntry,
  promptHash,
  type BbiImageEntry,
  type BbiImageStore,
} from '../floor/storage';
import {
  pendingReceipts,
  resultProofs,
  assertActiveReceipt,
  captureDispatch,
  consumeAutoGenerate,
  markForAutoGenerate,
  readReceipt,
} from '../floor/autoGenerate';
import { recordFactDecision, createDiagnostic } from './consistencyDiagnostic';
import { factPolicy, factsEnabled, shotsEnabled } from './visibilityMask';
import { chooseVerification } from './frameDecision';
import { readFileSync } from 'node:fs';
const data = JSON.parse(readFileSync(new URL('./factReplay.test.json', import.meta.url), 'utf8'));
const original = factPolicy.mode;
beforeEach(() => {
  factPolicy.mode = 'enforced';
});
afterEach(() => {
  factPolicy.mode = original;
});
const e = (slotSeq: number, prompt = 'abc') =>
  ({ slotSeq, prompt, generationId: 'g1', createdAt: 1, status: 'ready' }) as BbiImageEntry;
const store: BbiImageStore = { 0: { aa: [e(2), e(0)], bb: [e(1)] } };
const capture = (seq = 0) =>
  captureDispatch('chat', { swipeId: 0, messageId: 2, seq, tag: 'abc' }, promptHash('abc'), 'root')!;
const report = () => createDiagnostic(3, 'auto');
const simple = { tag: 'pov, daylight', nl: '', characters: [] };

it('S2-M0-01 缺少来源', () => {
  expect(data.cases.find((x: { anchor: string }) => x.anchor === 'F15-01').hasImage).toBe(true);
  expect(readReceipt(e(0))).toMatchObject({ origin: 'unknown', result: 'unverified' });
});
it('S2-M0-02 暂停与手动独立', () => {
  const r = report();
  recordFactDecision(r, 0, 'blocked');
  const x = capture();
  expect(x.origin).toBe('manual');
  expect(r.facts?.[0].stage).toBe('blocked');
  expect(r.calls.total).toBe(0);
});
it('S2-M0-03 乱序回执', () => {
  const a = [2, 0, 1].map((i) => {
    markForAutoGenerate('chat', 2, 0, i);
    consumeAutoGenerate('chat', 2, 0, i);
    return capture(i);
  });
  const resp = {};
  resultProofs.set(resp, a[0]);
  pendingReceipts.set(a[0], () => true);
  expect(assertActiveReceipt(resp)).toEqual(a[0]);
  pendingReceipts.set(a[0], () => false);
  expect(() => assertActiveReceipt(resp)).toThrow();
  expect(a.map((x) => x.seq)).toEqual([2, 0, 1]);
  expect(new Set(a.map((x) => x.requestId)).size).toBe(3);
  expect(a.every((x) => x.origin === 'auto' && x.swipe === 0 && x.hash === promptHash('abc'))).toBe(true);
});
it('S2-M0-04 同词分槽', () => {
  expect(historyEntries(store, 0, 'aa', 2)).toEqual([e(2)]);
  expect(historyEntries(store, 1, 'aa', 2)).toEqual([]);
});
it('S2-M0-05 同槽旧词', () => {
  expect(latestStaleEntry(store, 0, 'other', 2)).toEqual(e(2));
  expect(historyEntries(store, 0, 'other', 2)).toEqual([]);
});
it('S2-M0-06 Base无法证明角色', () => {
  expect(readReceipt({ ...e(0), meta: { positive: 'abc' } })).toMatchObject({
    result: 'unverified',
    base: 'available',
    characters: 'unknown',
  });
});
it('S2-M0-07 脱敏', () => {
  const r = report();
  recordFactDecision(r, 1, 'applied', simple, {
    ...simple,
    nl: '正文_哨兵',
    tag: 'secret_哨兵',
    characters: [{ name: 'path_哨兵', tag: '', nl: 'key_哨兵' }],
  });
  expect(JSON.stringify(r)).not.toContain('哨兵');
});
it('S2-M0-08 采纳按实际差分', () => {
  const r = report();
  recordFactDecision(r, 0, 'applied', simple, { ...simple, tag: 'pov, night' });
  expect(r.facts?.[0].cameraChanged).toBe(false);
  expect(r.facts?.[0].changed).toEqual(['baseTag']);
});
it('S2-M0-09 预算', () => {
  const r = report();
  const g = chooseVerification(
    [{ ...simple, position: 'P1', sourceLine: 0, size: 'portrait', negative: '' }],
    [],
  );
  expect(g.path).toBe('L0');
  expect(r.calls.verification).toBe(0);
  expect(g.indices).toEqual([]);
});
it('S2-M0-10 旧诊断', () => {
  expect(report().facts).toBeUndefined();
  expect(readReceipt({})).toEqual({ origin: 'unknown', result: 'unverified' });
});
it('S2-M0-11 纯度', () => {
  const s = Object.freeze(simple);
  const a = report(),
    b = report();
  for (const r of [a, b]) recordFactDecision(r, 1, 'applied', s, { ...s, tag: 'night' });
  expect(a).toEqual(b);
  expect(s.tag).toContain('pov');
});
it('S2-M0-12 off不撤旧保护', () => {
  factPolicy.mode = 'off';
  expect(factsEnabled()).toBe(false);
  expect(shotsEnabled()).toBe(true);
  expect(capture()).toBeUndefined();
  expect(data.cases).toHaveLength(22);
});
