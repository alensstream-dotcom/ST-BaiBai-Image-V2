import { it, expect, beforeEach, afterEach } from 'vitest';
import { witnessPolicy } from './visibilityMask';
import { replay } from './space4.testSupport';
import { collectEvidence, atPoint, zoneFacts } from './storyEvidence';
import { seg, frame, person } from './space4.testSupport';
import { previewFloor } from './frameDecision';
import { lintStoryConsistency } from './storyConsistencyLint';
import { parseOutfit, mergeWardrobe, outfitText } from './wardrobeLayers';
import { reconcileWardrobe } from './wardrobePlan';
const tape = (...s: string[]) => collectEvidence({ segments: seg(...s), profiles: [person(), person('乙')] });
const carry = (...s: string[]) => atPoint(tape(...s), 'P' + s.length);
function outfit(s: string[], outfit = '', tag = 'girl') {
  const state = parseOutfit(outfit),
    f = frame(tag, '1girl, full body', '', '甲', s.length);
  const d = reconcileWardrobe({
    segments: seg(...s),
    profiles: [],
    plan: { images: [f], changes: [] },
    history: { entries: [{ name: '甲', state, outfit, source: 'floor', floor: 0 }], continuing: false },
    swipe: 0,
  });
  const result = mergeWardrobe(state, d?.states?.甲 ?? parseOutfit(''));
  return { tag: f.characters[0].tag, final: outfitText(result), l: result.layers };
}
const savedMode = witnessPolicy.mode;
beforeEach(() => {
  witnessPolicy.mode = 'enforced';
});
afterEach(() => {
  witnessPolicy.mode = savedMode;
});
it('S4C-M3-01 急匆匆上洗手间', () => {
  const sample = replay('S4C-M3-01');
  expect(carry(...sample.paragraphs).facts).toEqual([]);
  for (const s of ['洗手液', '洗手盆', '她说“刚洗手”', '她没洗手'])
    expect(zoneFacts('甲', 'P1', s)).toEqual([]);
});

it('S4C-M3-02 收手后进了洗手间', () => {
  expect(carry('甲收手，走进洗手间。').facts).toEqual([]);
  expect(zoneFacts('甲', 'P1', '洗完手')).toMatchObject([{ condition: 'wet' }]);
});

it('S4C-M3-03 顶到洗手台', () => {
  const sample = replay('S4C-M3-03');
  expect(carry(...sample.paragraphs).facts).toEqual([]);
});

it('S4C-M3-04 甩甩湿漉漉的手', () => {
  expect(carry('甲甩甩湿漉漉的手。').facts).toMatchObject([{ who: '甲', site: 'hand', condition: 'wet' }]);
});

it('S4C-M3-05 甲左掌被咬出血', () => {
  expect(carry('甲掌心被掐，直到出血，乙右手擦干。').facts).toMatchObject([
    { who: '甲', site: 'hand', condition: 'blood' },
  ]);
  expect(carry('甲左掌被咬出血。', '乙坐下。').facts).toMatchObject([
    { who: '甲', side: 'left', site: 'hand', condition: 'blood' },
  ]);
});

it('S4C-M3-06 伤后换衣', () => {
  const s = ['甲左掌出血。', '甲换上新衬衫。'];
  expect(carry(...s).facts).toMatchObject([{ condition: 'blood' }]);
  expect(outfit(s, 'stained white shirt').final).not.toContain('stained');
});

it('S4C-M3-07 湿袖卷起再放下', () => {
  const top = outfit(['甲把淋湿的衬衫袖子卷起。', '甲放下袖子。'], 'white shirt').l.top!;
  expect(top.conditions.wet).toBeTruthy();
  expect(top.conditions.rolled).toBeFalsy();
});

it('S4C-M3-08 破外套扣好并换房', () => {
  const x = outfit(['甲扣好外套。', '甲走进另一间房。'], 'torn coat');
  expect(x.l.outer?.closure).toBe('closed');
  expect(x.final).toContain('torn');
});

it('S4C-M3-09 本人洗脸，泪痕和别人血迹并存', () => {
  expect(carry('甲脸上有泪痕，乙脸上沾血。', '甲洗脸。').facts).toMatchObject([
    { who: '乙', condition: 'blood' },
  ]);
});

it('S4C-M3-10 湿发短暂转镜与明确晒干两段', () => {
  const s = ['甲头发湿透，甲脸上淤青。', '乙转身。'];
  expect(carry(...s).facts).toHaveLength(2);
  expect(carry(...s, '甲头发晒干。').facts).toMatchObject([{ condition: 'bruise' }]);
});

it('S4C-M3-11 甲离开，乙坐片刻掏手机', () => {
  const sample = replay('S4C-M3-11');
  expect(carry(...sample.paragraphs).props).toMatchObject([{ item: 'phone', owner: '乙' }]);
  expect(carry('甲乙离开。有人掏出手机。').props).toEqual([]);
  expect(carry('甲离开。陌生人掏出手机。').props).toEqual([]);
  const actors = collectEvidence({ segments: seg('小乙拿出手机。'), profiles: [person('乙方', ['小乙'])] });
  expect(atPoint(actors, 'P1').props).toMatchObject([{ owner: '乙方' }]);
});

it('S4C-M3-12 甲拿手机，乙推教材共享', () => {
  const sample = replay('S4C-M3-12');
  expect(carry(...sample.paragraphs).props).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ item: 'phone', owner: '甲', status: 'held' }),
      expect.objectContaining({ item: 'book', status: 'shared' }),
    ]),
  );
});

it('S4C-M3-13 回想当时不然不会和他共享教材', () => {
  expect(carry('甲回想当时，不然不会和乙共享教材。').props).toEqual([]);
});

it('S4C-M3-14 摔碎杯后下楼手持同杯', () => {
  const s = ['甲摔碎杯子。', '甲手持同一只杯子。'];
  expect(carry(...s).props).toMatchObject([{ status: 'broken' }]);
  const x = previewFloor(tape(...s), {
    changes: [],
    images: [frame('girl, holding cup', '1girl, full body', '', '甲', 2)],
  });
  expect(x.images[0].characters[0].tag).not.toContain('holding cup');
  expect(carry(...s, '甲另拿新杯。').props).toMatchObject([
    { status: 'broken' },
    { status: 'held', instance: 'cup@P3' },
  ]);
});

it('S4C-M3-15 他如晨光洒在心底', () => {
  const sample = replay('S4C-M3-15');
  expect(tape('夜里。', ...sample.paragraphs).points.at(-1)?.light).toBe('night');
  expect(tape('甲仿佛看见清晨。').points[0].light).toBeUndefined();
});

it('S4C-M3-16 本以为她会拍开，实际微笑', () => {
  expect(tape('甲本以为乙会拍开手，实际乙微笑。').points[0].edges).toEqual([]);
});

it('S4C-M3-17 建议买口罩后拒绝', () => {
  expect(outfit(['甲建议买口罩，甲拒绝。'], '', 'girl, face mask').tag).not.toContain('mask');
});

it('S4C-M3-18 闭眼后回现实，前事件有眼罩绳索', () => {
  expect(
    outfit(['甲摘下眼罩，解开绳索。', '甲闭眼。'], '', 'girl, closed eyes, blindfold, rope').tag,
  ).not.toMatch(/blindfold|rope/);
});

it('S4C-M3-19 夜雨中换走廊暖灯且湿反光', () => {
  const s = ['夜雨中。', '甲走进走廊，暖灯亮起。'];
  expect(tape(...s).points[1]).toMatchObject({ light: 'night', weather: 'rain' });
  const f = frame('girl', '1girl, night, rain, wet reflections');
  expect(
    lintStoryConsistency({ segments: seg(...s), plan: { images: [f], changes: [] } }).lintHints.map(
      (h) => h.code,
    ),
  ).not.toContain('NO_MIRROR');
});

it('S4C-M3-20 同一蛋糕两大六小蜡烛', () => {
  const f = previewFloor(tape('甲面前蛋糕上有两大六小蜡烛。'), {
    changes: [],
    images: [frame('girl', '1girl, cake')],
  }).images[0];
  expect(f.tag).toContain('two large candles, six small candles');
});
