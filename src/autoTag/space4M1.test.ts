import { it, expect, beforeEach, afterEach } from 'vitest';
import { witnessPolicy } from './visibilityMask';
import { replay } from './space4.testSupport';
import { frame, person, seg } from './space4.testSupport';
import {
  advanceLooks,
  alignProposal,
  lookProfiles,
  guardProfileOps,
  cleanProfileField,
  lookCollision,
  guardAppearance,
  type SceneLook,
} from './appearanceGuard';
import { collectEvidence } from './storyEvidence';
import { wardrobeDelta, withContinuity, wardrobeHistory, coldReference } from './wardrobe';
import { CharIdentityIndex } from '../state/charIdentity';
import { createCharTagNewOp } from '../state/charTags';
const hint = { name: '甲', hair: 'black hair, medium hair', eyes: 'grey eyes', style: '' };
const profiles = [person(), person('乙')];
const style = (s: string, old = '', day = false) => {
  const m = new Map([['甲', { ...hint, style: old }]]);
  advanceLooks(m, s, day, profiles);
  return m.get('甲')!.style;
};
const tape = (s: string) => collectEvidence({ segments: seg(s), profiles }).points[0];
function cold(s: string, refute = false) {
  const d = {
    ...withContinuity(wardrobeDelta(new Map(), 0), collectEvidence({ segments: seg(s) }), s, 0),
    looks: [hint],
  };
  const chat = Array.from({ length: 38 }, (_, i) => ({
    name: '助手',
    mes: i ? (i === 1 && refute ? '甲剪短了头发。' : '经过。') : s,
    is_user: false,
    is_system: false,
    extra: i ? {} : { bbiWardrobeState: d },
  }));
  return wardrobeHistory(chat, 38, {}, []);
}
const savedMode = witnessPolicy.mode;
beforeEach(() => {
  witnessPolicy.mode = 'enforced';
});
afterEach(() => {
  witnessPolicy.mode = savedMode;
});
it('S4C-M1-01 首见实名黑中发，未建档', () => {
  const m = new Map<string, SceneLook>();
  advanceLooks(m, '甲来了', false, [], [frame('girl, black hair, medium hair')]);
  expect(m.get('甲')?.hair).toContain('black hair');
  expect(m.size).toBe(1);
});

it('S4C-M1-02 间隔 38 楼同名无反证', () => {
  const sample = replay('S4C-M1-02');
  const h = cold(sample.paragraphs[0]);
  expect(h.looks).toBeUndefined();
  expect(coldReference(h, sample.paragraphs[1])).toContain('black hair');
  expect(h.entries).toEqual([]);
});

it('S4C-M1-03 同名但前缀分叉', () => {
  expect(cold('甲走过').cold?.length).toBe(1);
  expect(cold('甲走过', true).cold).toBeUndefined();
  expect(wardrobeHistory([], 0, {}, []).cold).toBeUndefined();
});

it('S4C-M1-04 规划 new 中发、热提案长发', () => {
  const sample = replay('S4C-M1-04');
  const op = createCharTagNewOp(person())!;
  op.nl = 'Medium hair.';
  const a = alignProposal({ op, sourceLine: 0 }, [{ ...hint, hair: 'long hair' }], sample.paragraphs[0]);
  expect(a.op).toMatchObject({ fields: { hair: expect.stringContaining('long hair') }, nl: '' });
  expect(op.nl).toBe('Medium hair.');
});

it('S4C-M1-05 正文明确剪短', () => {
  expect(style('甲剪短了头发。')).toContain('short hair');
  expect(profiles[0].fields.hair).toContain('medium');
});

it('S4C-M1-06 两种名字无显式映射', () => {
  expect(new CharIdentityIndex([person('金岱妮')]).resolve('danee').kind).toBe('unknown');
});

it('S4C-M1-07 用户唯一确认别名', () => {
  expect(new CharIdentityIndex([person('甲', ['队长'])]).resolve('队长')).toMatchObject({
    name: '甲',
    kind: 'bound',
  });
});

it('S4C-M1-08 相同简称落两条档案', () => {
  const people = [person('甲', ['队长']), person('乙', ['队长'])];
  expect(new CharIdentityIndex(people).resolve('队长').kind).toBe('ambiguous');
  expect(
    guardProfileOps([{ sourceLine: 0, op: createCharTagNewOp(person('队长'))! }], people, new Set()),
  ).toEqual([]);
});

it('S4C-M1-09 别名命中全局锁后提交新档', () => {
  expect(
    guardProfileOps(
      [{ sourceLine: 0, op: createCharTagNewOp(person('队长'))! }],
      [person('甲', ['队长'])],
      new Set(['甲']),
    ),
  ).toEqual([]);
});

it('S4C-M1-10 拍摄扮相黑长直齐刘海', () => {
  expect(style('甲拍摄时黑长直齐刘海').split(', ')).toEqual(
    expect.arrayContaining(['long hair', 'straight hair', 'black hair', 'blunt bangs']),
  );
});

it('S4C-M1-11 次日但明确仍同一扮相', () => {
  expect(style('次日甲仍是同一扮相', 'side ponytail', true)).toBe('side ponytail');
});

it('S4C-M1-12 斜斜扎了个马尾加齐刘海', () => {
  const sample = replay('S4C-M1-12');
  expect(style(sample.paragraphs[0], 'hair down').split(', ')).toEqual(
    expect.arrayContaining(['side ponytail', 'blunt bangs']),
  );
});

it('S4C-M1-13 解下斜马尾发带，捋长发', () => {
  const sample = replay('S4C-M1-13');
  expect(style('甲解下发带。', 'side ponytail, blunt bangs')).not.toContain('ponytail');
  const v = style(sample.paragraphs[0], 'side ponytail, blunt bangs');
  expect(v).not.toContain('ponytail');
  expect(v).toContain('long hair');
  expect(v).toContain('blunt bangs');
});

it('S4C-M1-14 妆还没卸，随后正在卸妆', () => {
  expect(style('甲妆还没卸，正在卸妆', 'blunt bangs')).toBe('blunt bangs');
});

it('S4C-M1-15 两人同装同瞳色，只有一人有痣', () => {
  const p = person();
  p.fields.extra = 'mole under left eye';
  expect(guardAppearance('upper body', 'girl', p)).toContain('mole');
  expect(guardAppearance('upper body', 'girl', person('乙'))).not.toContain('mole');
});

it('S4C-M1-16 黄毛们离开，甲在剧组打量', () => {
  const sample = replay('S4C-M1-16');
  expect(tape(sample.paragraphs[0]).facts).not.toContainEqual(
    expect.objectContaining({ value: sample.forbid }),
  );
});

it('S4C-M1-17 甲红发、乙黄发在同一分句组', () => {
  expect(tape('剧组造型，甲一头红发，乙一头黄发。').facts).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ who: '甲', value: 'red hair' }),
      expect.objectContaining({ who: '乙', value: 'blonde hair' }),
    ]),
  );
});

it('S4C-M1-18 姓名变化仅有尾字匹配', () => {
  expect(new CharIdentityIndex([person('甲乙')]).resolve('乙').kind).toBe('unknown');
});

it('S4C-M1-19 外貌字段混入表情、雨、衣物与手袋', () => {
  expect(cleanProfileField('hair', 'rain, black hair, smile, shirt, holding bag')).toBe('black hair');
  expect(cleanProfileField('eyes', 'rain')).toBe('');
});

it('S4C-M1-20 纯背影、裁头、闭眼、墨镜的碰撞筛查', () => {
  for (const mask of ['from behind', 'head out of frame', 'closed eyes', 'sunglasses']) {
    const f = frame(
      'girl, black hair, straight hair, long hair, blunt bangs, ' + mask,
      '2girls, medium shot',
    );
    f.characters.push({ ...f.characters[0], name: '乙' });
    const old = structuredClone(f);
    lookCollision(f);
    expect(f).toEqual(old);
    expect(guardAppearance(f.tag, f.characters[0].tag, person())).not.toContain('brown eyes');
  }
});
