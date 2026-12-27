import { beginLlm, records, resetHistory } from '../state/history';
import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { historyEntries, type BbiImageStore } from '../floor/storage';
import { prepareTargetText } from './clean';
import { createDiagnostic, recordShots } from './consistencyDiagnostic';
import { shotPolicy, shotsEnabled } from './visibilityMask';
const { frames, review } = JSON.parse(
  readFileSync(new URL('./shotReplay.test.json', import.meta.url), 'utf8'),
) as { frames: [string, number, number, string][]; review: number[][] };
const report = () => createDiagnostic(1, 'auto');
it('S4B-M0-01 25 楼活动分支回放清单', () => {
  expect(new Set(frames.map((f) => f[0])).size).toBe(130);
  expect(frames.filter((f) => f[2] === 0)).toHaveLength(25);
  for (const [, floor, slot] of frames) expect(frames.filter((f) => f[1] === floor)[slot][2]).toBe(slot);
});
it('S4B-M0-02 同 prompt 两槽', () => {
  const s = {
    0: { aa: [{ slotSeq: 1 }, { slotSeq: 0 }] },
    1: { aa: [{ slotSeq: 0 }] },
  } as unknown as BbiImageStore;
  expect(historyEntries(s, 0, 'aa', 1)).toEqual([{ slotSeq: 1 }]);
  expect(historyEntries(s, 1, 'aa', 1)).toEqual([]);
  expect(historyEntries(s, 0, 'bb', 1)).toEqual([]);
});
it('S4B-M0-03 记录上限50，早期无请求', () => {
  resetHistory();
  const ids = Array.from({ length: 51 }, (_, i) =>
    beginLlm({ source: 'F' + i, messages: [], channelName: 'offline', model: '', stream: false }),
  );
  expect(records).toHaveLength(50);
  expect(records.some((r) => r.id === ids[0])).toBe(false);
  resetHistory();
  expect(review.find((r) => r[0] === 6)).toBeUndefined();
  expect(report().shots).toBeUndefined();
});
it('S4B-M0-04 F20–25核验组原始索引 2 4 4 3 4 1', () => {
  expect(frames.filter((f) => f[1] >= 20)).toHaveLength(34);
  expect(
    review.map(([floor, i, p]) => {
      const r = report();
      recordShots(r, 'returned', [i]);
      expect(frames.find((f) => f[1] === floor && f[2] === i)?.[3]).toBe('P' + p);
      expect(r.shots?.stages.accepted).toBeUndefined();
      return r.shots!.stages.returned!.frames[0];
    }),
  ).toEqual([3, 5, 5, 4, 5, 2]);
});
it('S4B-M0-05 原文含图签、空行及重复段', () => {
  const x = prepareTargetText('同句。\n<bbi_image>abc</bbi_image>\n\n同句。', ['bbi_image']);
  expect(x.segments.map((s) => [s.id, s.sourceLine])).toEqual([
    ['P1', 0],
    ['P2', 3],
  ]);
});
it('S4B-M0-06 构建号只有当前页和本机', () => {
  const r = report();
  recordShots(r, 'planned', [2]);
  expect(r.shots).toMatchObject({ schema: 1, source: 'currentRun' });
  expect(r.shots).not.toHaveProperty('historicalBuild');
});
it('S4B-M0-07 诊断含长原文、路径及伪密钥', () => {
  const r = report();
  recordShots(r, 'selected', [1, -1, NaN, 'sk-secret /private 正文'.repeat(60) as unknown as number]);
  expect(JSON.parse(JSON.stringify(r.shots)).stages.selected).toEqual({ count: 1, frames: [2] });
});
it('S4B-M0-08 启用 shadow 同输入两次', () => {
  const mode = shotPolicy.mode;
  try {
    shotPolicy.mode = 'shadow';
    expect([shotsEnabled(), shotsEnabled()]).toEqual([false, false]);
    expect(report().calls.total).toBe(0);
  } finally {
    shotPolicy.mode = mode;
  }
});
