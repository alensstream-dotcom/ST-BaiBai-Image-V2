import { expect, it } from 'vitest';
import type { ImageInsertion } from './protocol';
import { collectEvidence, candidateAt, inferBeat } from './storyEvidence';
import { lintStoryConsistency } from './storyConsistencyLint';
import { previewFloor } from './frameDecision';

const frame = (tag = '1girl, medium shot', actors = ['girl'], p = 1, nl = ''): ImageInsertion => ({
  position: 'P' + p,
  sourceLine: p - 1,
  tag,
  nl,
  negative: '',
  size: 'portrait',
  characters: actors.map((tag, i) => ({ name: ['甲方', '乙方', '丙方'][i], tag, nl: '' })),
});
const seg = (...xs: string[]) => xs.map((text, i) => ({ id: 'P' + (i + 1), sourceLine: i, text }));
const tape = (...s: string[]) => collectEvidence({ segments: seg(...s), actors: ['甲方', '乙方', '丙方'] });
const edges = (text: string) => tape(text).points[0].edges!;
function codes(text: string, f: ImageInsertion) {
  return lintStoryConsistency({
    plan: { images: [f], changes: [] },
    segments: seg(text),
    tape: tape(text),
  }).risks.map((r) => r.code);
}

it('S4B-M4-01 P120 伸右手 P121 才握手', () => {
  const t = tape('甲方朝乙方伸出右手。', '甲方与乙方握手。');
  expect(t.points[0].edges?.[0]).toMatchObject({ phase: 'approach', hand: '右手', who: '甲方', to: '乙方' });
  const f = frame('handshake', ['girl', 'boy']);
  expect(candidateAt(t, f).blocked).toBe(true);
  expect(candidateAt(t, { ...f, position: 'P2' }).blocked).toBe(false);
  expect(t.points[1].edges?.[0]?.phase).toBe('touch');
});
it('S4B-M4-02 P47 挥手 P48 跑近', () =>
  expect(candidateAt(tape('甲方挥手。', '甲方跑近。'), frame('running toward car')).blocked).toBe(true));
it('S4B-M4-03 P119 女晃手 P120 男道歉', () =>
  expect(
    candidateAt(tape('甲方晃手。', '乙方道歉。'), frame('1girl, 1boy', ['girl', 'boy, apologizing'])).blocked,
  ).toBe(true));
it('S4B-M4-04 愤怒起身大喊，原角色块 clenched fists', () => {
  const f = frame('1girl', ['girl, jumping, clenched fists']);
  const text = '甲方愤怒地跳起来大喊。';
  expect(codes(text, f)).toContain('FORCE_ESCALATION');
  expect(previewFloor(tape(text), { images: [f], changes: [] }).images[0].characters[0].tag).toBe(
    'girl, jumping',
  );
});
it('S4B-M4-05 明确举拳没有砸下', () => {
  const f = frame('1girl', ['girl, clenched fists']);
  const t = tape('甲方举起拳头，没有砸下。');
  expect(candidateAt(t, f).image.characters[0].tag).toContain('clenched');
  expect(t.points[0].edges?.[0].phase).toBe('approach');
  expect(candidateAt(t, frame('1girl, punching')).blocked).toBe(true);
});
it('S4B-M4-06 刘关门，朴撞门，唐伸手', () =>
  expect(edges('甲方关门，乙方撞门，丙方伸手。').map((e) => [e.who, e.verb])).toEqual([
    ['甲方', '关门'],
    ['乙方', '撞门'],
    ['丙方', '伸手'],
  ]));
it('S4B-M4-07 蓝发揽颈，金发掐蓝发腰', () => {
  const text = '甲方揽着乙方的颈，乙方掐了甲方的腰。';
  expect(edges(text).map((e) => [e.who, e.to, e.site])).toEqual([
    ['甲方', '乙方', 'neck'],
    ['乙方', '甲方', 'waist'],
  ]);
  expect(codes(text, frame('2girls', ['girl, pinching waist', 'girl']))).toContain('ACTION_REVERSED');
});
it('S4B-M4-08 女拉袖，男手未动', () =>
  expect(edges('甲方扯住乙方的袖子，乙方手未动。')[0]).toMatchObject({
    who: '甲方',
    to: '乙方',
    site: 'outer.sleeve',
    phase: 'touch',
  }));
it('S4B-M4-09 女拍开男手', () => {
  expect(edges('甲方拍开乙方的手。')[0]).toMatchObject({
    who: '甲方',
    to: '乙方',
    phase: 'release',
    site: 'hand',
  });
  expect(edges('甲方收回右手。')[0].phase).toBe('release');
  expect(edges('甲方未能握住乙方。')[0].phase).toBe('failed');
});
it('S4B-M4-10 女拉男臂后因惯性腰撞桌角', () => {
  const e = edges('甲方拉住乙方的手臂，带得乙方撞在桌角。');
  expect(e[0].beat).toBeLessThan(e.at(-1)!.beat);
  expect(e.at(-1)).toMatchObject({ who: '乙方', site: 'desk', kind: 'impact' });
});
it('S4B-M4-11 男肩扛女，躯干悬空描述', () =>
  expect(codes('乙方扛起甲方。', frame('full body, shoulder carry', ['girl, floating', 'boy']))).toContain(
    'CONTACT_MISSING',
  ));
it('S4B-M4-12 交叉持机，无手别证据', () => {
  const f = frame('1girl', ['girl, phone in left hand at right ear']);
  expect(codes('甲方接电话。', f)).toContain('HAND_CROSS');
  expect(codes('甲方左手接电话。', f)).not.toContain('HAND_CROSS');
});
it('S4B-M4-13 只一部相机却两人各持一台', () =>
  expect(
    codes('甲方乙方只有一部相机。', frame('2girls', ['girl, holding camera', 'girl, holding camera'])),
  ).toContain('SHARED_ITEM'));
it('S4B-M4-14 共享单伞、独立两伞', () => {
  const f = frame('2girls', ['girl, holding umbrella', 'girl, holding umbrella']);
  for (const s of ['甲方和乙方共撑一把伞。', '甲方乙方各拿一把伞。'])
    expect(codes(s, f)).not.toContain('SHARED_ITEM');
  expect(tape('甲方乙方各拿一把伞。').points[0].props.map((x) => x.instance)).toEqual([
    'umbrella@甲方',
    'umbrella@乙方',
  ]);
});
it('S4B-M4-15 道具还未取出、已放下或摔碎', () => {
  const f = frame('1girl', ['girl, holding camera']);
  for (const s of ['甲方还没掏出相机。', '甲方放下相机。']) expect(codes(s, f)).toContain('PROP_OWNER');
  expect(codes('甲方摔碎相机。', f)).toContain('PROP_BROKEN');
});
it('S4B-M4-16 杯僵在手中，另一只在桌上', () => {
  const text = '甲方的杯子僵在手中，另一只杯子放在桌上。';
  expect(tape(text).points[0].props.map((o) => o.status)).toEqual(['held', 'placed']);
  expect(codes(text, frame('1girl', ['girl, holding cup']))).not.toContain('PROP_OWNER');
});
it('S4B-M4-17 雨地霓虹 wet reflections', () =>
  expect(codes('甲方在雨中。', frame('1girl, neon lights, wet reflections'))).not.toContain('NO_MIRROR'));
it('S4B-M4-18 普通玻璃多出人物，另例真实镜子', () => {
  expect(codes('甲方靠在玻璃窗旁。', frame('1girl, reflection'))).toContain('NO_MIRROR');
  expect(codes('甲方面对镜子。', frame('1girl, mirror, reflection'))).not.toContain('NO_MIRROR');
});
it('S4B-M4-19 车内男和车外女隔窗，尚未入门', () => {
  const s = '乙方在车内，甲方隔窗站在车外，尚未进门。';
  expect(codes(s, frame('indoors'))).toContain('SCENE_CONFLICT');
  expect(codes(s, frame('car interior, outside car'))).not.toContain('SCENE_CONFLICT');
});
it('S4B-M4-20 同场夜雨切晨光，随后明确次日', () => {
  expect(codes('夜晚下雨。', frame('daylight, sunny'))).toContain('SCENE_CONFLICT');
  expect(codes('次日清晨。', frame('morning'))).not.toContain('SCENE_CONFLICT');
});
it('S4B-M4-21 冷笑、惊恐、压泪被普通微笑替代', () => {
  for (const cue of ['冷笑', '惊恐', '强忍泪水'])
    expect(codes('甲方' + cue + '。', frame('1girl', ['girl, smile']))).toContain('EMOTION_CONFLICT');
});
it('S4B-M4-22 比喻梦游、梦里也没奢望', () => {
  for (const s of ['甲方像梦游一样。', '甲方梦里也没奢望。']) expect(tape(s).points[0].away).toBe(false);
});
it('S4B-M4-23 同段多拍无命中，代词双人不明', () => {
  const p = tape('甲方和乙方沉默，她拉住他。').points[0];
  expect(p.ambiguous).toBe(true);
  expect(inferBeat(p, frame())).toBe(0);
});
it('S4B-M4-24 证件、相机或手臂被完全遮挡', () => {
  for (const item of ['camera', 'badge', 'arm'])
    expect(
      candidateAt(tape('甲方展示物品。'), frame('displaying ' + item + ', ' + item + ' completely hidden'))
        .blocked,
    ).toBe(true);
});
