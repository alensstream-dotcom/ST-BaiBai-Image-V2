import { beforeEach, afterEach, it, expect } from 'vitest';
import { factPolicy } from './visibilityMask';
import type { ImageInsertion } from './protocol';
import { readFileSync } from 'node:fs';
const cases = JSON.parse(readFileSync(new URL('./factReplay.test.json', import.meta.url), 'utf8'))
  .cases as Array<{
  anchor: string;
  segments: { id: string; text: string }[];
  signals: string[];
  cutoff: string;
  expect: { op: string; target: string; values: string[] }[];
}>;
function replay(anchor: string) {
  return cases.find((x) => x.anchor === 'F' + anchor)!;
}
const saved = factPolicy.mode;
beforeEach(() => {
  factPolicy.mode = 'enforced';
});
afterEach(() => {
  factPolicy.mode = saved;
});
const frame = (actor = 'girl', base = '1girl, medium shot', nl = '', names = ['甲']): ImageInsertion => ({
  position: 'P1',
  sourceLine: 0,
  size: 'portrait',
  tag: base,
  nl,
  negative: '',
  characters: names.map((name) => ({ name, tag: actor, nl: '' })),
});
import { collectEvidence, inspectBeat, candidateAt, atPoint } from './storyEvidence';
import { previewFloor, selectShots, shotIssue } from './frameDecision';
const actors = ['甲', '乙', '丙'];
function tape(xs: string[] | string) {
  const segments =
    typeof xs === 'string' ? replay(xs).segments : xs.map((text, i) => ({ id: 'P' + (i + 1), text }));
  return collectEvidence({ segments: segments.map((s, sourceLine) => ({ ...s, sourceLine })), actors });
}
function at(xs: string[] | string, f: ImageInsertion, p?: string) {
  const t = tape(xs);
  f.position = p ?? (typeof xs === 'string' ? replay(xs).cutoff : t.points.at(-1)!.id);
  f.sourceLine = t.index.get(f.position)!;
  const scan = inspectBeat(t, f);
  const out = previewFloor(t, { images: [f], changes: [] }).images[0];
  return { t, f, scan, out, after: inspectBeat(t, out), blocked: candidateAt(t, out).blocked };
}
const pair = (a: string, b: string, base = '1girl, 1boy, medium shot') => {
  const f = frame('girl, ' + a, base, '', ['甲', '乙']);
  f.characters[1].tag = 'boy, ' + b;
  return f;
};
const segments = (id: string) => replay(id).segments.map((x, sourceLine) => ({ ...x, sourceLine }));
import { evidenceWindow, buildGroundingVerifyMessages } from './groundingVerifier';
import { vetFixes, chooseVerification, verifyLimits, continuityPolicy, withDeadline } from './frameDecision';
import { parseStoryEvents, parseImagePlan } from './protocol';
import { reconcileWardrobe } from './wardrobePlan';
function verify(xs: string | string[], f: ImageInsertion, patch: Partial<ImageInsertion>, nl = true) {
  const x = at(xs, f);
  const r = vetFixes(
    x.t,
    [f],
    [f],
    JSON.stringify({ fixes: [{ index: 0, reason: 'fix', ...patch }] }),
    new Set([0]),
    nl,
  );
  return { ...r, out: r.images[0] };
}
const win = (id: string) => evidenceWindow(segments(id), replay(id).cutoff, tape(id));
const seg = (...xs: string[]) =>
  xs.map((text, sourceLine) => ({ id: 'P' + (sourceLine + 1), text, sourceLine }));
function tail(later: string) {
  const images = [frame('girl, blue shirt')];
  return reconcileWardrobe({
    history: { entries: [], continuing: false },
    profiles: [],
    segments: seg('甲开口', later),
    swipe: 0,
    plan: { images, changes: [], wardrobe: { 甲: 'red shirt' } },
    original: [frame('girl, red shirt')],
  })?.entries.甲;
}

it('S2-M5-01 远证据', () => {
  expect(win('22-01').text).toContain('巷口');
  expect(win('22-01').text).not.toMatch(/烤肉店|FUTURE/);
});
it('S2-M5-02 哨兵', () => {
  const xs = ['甲伸出右手，随后握住乙 LATE_BEAT。', 'FUTURE_NEXT'];
  const f = frame('girl, reaching out', '1girl, medium shot', 'LATE_BEAT');
  const msg = buildGroundingVerifyMessages({
    segments: seg(...xs),
    tape: tape(xs),
    images: [f],
    nlOn: true,
    lockedSize: null,
    cutoff: 'P1',
    charLibraryText: 'FUTURE_NEXT',
    handover: 'LATE_BEAT',
    directorExemplarsText: 'FUTURE_NEXT',
    wardrobeBlock: 'FUTURE_NEXT',
  });
  expect(JSON.stringify(msg)).toContain('甲伸出右手');
  expect(JSON.stringify(msg)).not.toMatch(/LATE_BEAT|FUTURE_NEXT/);
});
it('S2-M5-03 酒店', () => {
  expect(win('23-02').text).not.toContain('乙进酒店');
  expect(
    verify('23-02', frame('girl', '1girl, outdoors'), { tag: '1girl, indoors, hotel lobby' }).appliedCount,
  ).toBe(0);
});
it('S2-M5-04 定域', () => {
  const x = verify(
    '22-01',
    frame('girl, clenched fists', '1girl, outdoors, narrow alley', 'She looks down the alleyway.'),
    {
      tag: '1girl, indoors, korean bbq restaurant',
      nl: 'She is seated indoors.',
      characters: frame('girl, seated').characters,
    },
  );
  expect(x.out.characters[0].tag).not.toMatch(/fist|seated/);
  expect(x.out.tag).toContain('alley');
  expect(x.out.nl).toContain('alleyway');
  expect(x.partial).toEqual([0]);
});
it('S2-M5-05 同义', () => {
  for (const word of ['indoor', 'indoors', 'inside'])
    expect(
      verify(['甲站在街上'], frame('girl', '1girl, outdoors'), { tag: '1girl, ' + word }).out.tag,
    ).toContain('outdoors');
  for (const word of ['outdoor', 'outdoors', 'outside'])
    expect(
      verify(['甲在教室'], frame('girl', '1girl, indoors'), { tag: '1girl, ' + word }).out.tag,
    ).toContain('indoors');
});
it('S2-M5-06 发色', () => {
  const f = frame('girl, black hair');
  f.characters[0].nl = replay('18-03').signals[1];
  expect(at('18-03', f).out.characters[0].nl).toBe('tucking a lock of black hair');
});
it('S2-M5-07 袍种', () => {
  const f = frame('girl, nightgown', '1girl, full body', 'She wears a white bathrobe.');
  const x = at('25-03', f);
  expect(x.out.nl).not.toMatch(/bathrobe|uniform|underwear/);
  expect(x.out.nl).toContain('nightgown');
});
it('S2-M5-08 残句', () => {
  const f = frame('girl, pointing at own nose', '1girl, upper body', 'She is pointing at own nose.');
  const x = verify('24-02', f, { characters: frame('girl').characters, tag: f.tag });
  expect(x.appliedCount).toBe(0);
});
it('S2-M5-09 夜灯', () => {
  const x = verify(
    ['夜晚甲站立'],
    frame('girl', '1girl, cinematic, morning sunlight, wide shot', 'She stands in sunlight.'),
    { tag: '1girl, cinematic, night, warm lamp, wide shot', nl: 'She stands by a warm lamp at night.' },
  );
  expect(x.out.nl).toContain('warm lamp');
  expect(x.out.tag.indexOf('cinematic')).toBeLessThan(x.out.tag.indexOf('wide shot'));
});
it('S2-M5-10 缺句', () => {
  const f = frame('girl', '1girl, outdoors', 'She stands outside.');
  const x = verify(['甲开口'], f, { tag: '1girl, indoor' });
  expect(x.out).toEqual(f);
});
it('S2-M5-11 无句', () => {
  const f = frame('girl', '1girl', 'Before');
  f.characters[0].nl = 'Before';
  const x = verify(['夜晚'], f, { tag: '1girl, night', nl: 'Night falls.' }, false);
  expect([x.out.nl, x.out.characters[0].nl]).toEqual(['', '']);
});
it('S2-M5-12 坏行', () => {
  const fs = [frame(), frame(), frame()];
  const fixes = [0, 0, 0.4, -1, 99, 1, 2].map((index) => ({
    index,
    tag: index === 1 ? '1girl, <char>' : '1girl, night',
    reason: 'night',
  }));
  const r = vetFixes(tape(['夜晚']), fs, fs, JSON.stringify({ fixes }), new Set([0, 1, 2]));
  expect([...r.targets.keys()]).toEqual([2]);
});
it('S2-M5-13 竞争', () => {
  const f = [frame(), { ...frame(), position: 'P2', sourceLine: 1 }];
  const r = chooseVerification(f, [
    { index: 1, position: 'P2', level: 1, weight: 30, proof: 'P2', code: 'WEAK_DIRECTION' },
    { index: 0, position: 'P1', level: 2, weight: 100, proof: 'P1', code: 'ACTION_REVERSED' },
  ]);
  expect(r.indices).toEqual([0]);
  expect(at('23-01', frame('punching')).blocked).toBe(true);
});
it('S2-M5-14 限额', () => {
  expect(verifyLimits({ timeoutSec: 500, maxTokens: 30000 })).toEqual({ timeoutSec: 180, maxTokens: 12288 });
  expect(verifyLimits({ timeoutSec: 12, maxTokens: 900 })).toEqual({ timeoutSec: 12, maxTokens: 900 });
  expect(continuityPolicy.deadlineExperiment).toBe(false);
});
it('S2-M5-15 关闭核验', () => {
  const x = at('18-02', pair("target#holding another's wrist", "source#holding another's wrist"));
  expect(chooseVerification([x.f], [], false).path).toBe('off');
  expect(x.out.characters[0].tag).toContain('source#');
});
it('S2-M5-16 失败', () => {
  const f = frame();
  expect(vetFixes(tape(['甲说话']), [f], [f], 'bad', new Set([0])).images[0]).toEqual(f);
  expect(at('23-01', frame('punching')).blocked).toBe(true);
});
it('S2-M5-17 尾换', () => {
  expect(tail('甲换上白色衬衫')).toContain('white shirt');
});
it('S2-M5-18 尾不换', () => {
  expect(tail('甲继续说话')).toBe('blue shirt');
});
it('S2-M5-19 事件', () => {
  const ops = ['wear', 'takeOff', 'handoff', 'break', 'condition', 'scene', 'world'];
  const ev = ops.map((op) => ({ p: 'P1', op, who: '甲', to: '乙', what: op === 'world' ? 'main' : 'shirt' }));
  const p = seg('甲开口');
  expect(
    parseStoryEvents([...ev, { ...ev[0], op: 'bad' }, { ...ev[0], p: '' }, { ...ev[0], p: 'P9' }], p).map(
      (e) => e.op,
    ),
  ).toEqual(ops);
  expect(
    collectEvidence({
      segments: p,
      actors,
      events: parseStoryEvents(
        [
          { ...ev[2], to: '乙' },
          { ...ev[2], to: '丙' },
        ],
        p,
      ),
    }).points[0].events,
  ).toEqual([]);
});
it('S2-M5-20 旧 JSON', () => {
  expect(parseImagePlan('{"images":[],"changes":[]}', seg('甲'), 0, 3).events).toBeUndefined();
});
it('S2-M5-21 超长', () => {
  const xs = ['甲进入小巷' + '深'.repeat(800), ...Array(9).fill('甲在说话')];
  const t = tape(xs);
  const w = evidenceWindow(seg(...xs), 'P10', t);
  expect(w.addedBytes).toBeLessThanOrEqual(1024);
  expect(w.text).not.toContain('�');
  expect(w.sceneLocked).toBe(true);
  const f = frame();
  f.position = 'P10';
  f.sourceLine = 9;
  let size = 0;
  buildGroundingVerifyMessages({
    segments: seg(...xs),
    tape: t,
    images: [f],
    nlOn: true,
    lockedSize: null,
    cutoff: 'P10',
    constraints: Array.from({ length: 50 }, () => ({ index: 0, proof: 'P1', code: '证据'.repeat(55) })),
    onEvidenceBytes: (n) => {
      size = n;
    },
  });
  expect(size).toBeGreaterThan(0);
  expect(size).toBeLessThanOrEqual(1024);
  expect(verify(xs, frame('girl', '1girl, outdoors'), { tag: '1girl, indoors' }).appliedCount).toBe(0);
});
it('S2-M5-22 幂等', () => {
  const f = frame('girl, clenched fists at sides', '1girl, medium shot', 'She jumps.');
  const first = at('08-03', f);
  const second = at('08-03', first.out);
  expect(second.out).toEqual(first.out);
  expect(second.after.codes).toEqual([]);
});
