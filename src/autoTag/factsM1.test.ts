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
import {
  bindFrameCharacters,
  advanceLooks,
  alignProposal,
  guardAppearance,
  cleanProfileField,
  guardProfileOps,
  lookProfiles,
  lookCollision,
  type SceneLook,
} from './appearanceGuard';
import { emptyCharFields, createCharTagNewOp, applyCharTagOps, type CharTagEntry } from '../state/charTags';
import { CharIdentityIndex } from '../state/charIdentity';
import { collectEvidence } from './storyEvidence';
import { withContinuity, wardrobeDelta, wardrobeHistory } from './wardrobe';
const person = (name = '甲'): CharTagEntry => ({
  name,
  aliases: ['队长'],
  source: 'manual',
  desc: '',
  history: [],
  raw: '',
  nl: '',
  fields: {
    ...emptyCharFields(),
    hair: 'black hair, long hair, straight hair, parted bangs',
    eyes: 'grey eyes',
    body: 'slim',
    extra: 'mole under left eye',
  },
});
const people = [person(), person('乙')];
const hint = {
  name: '甲',
  hair: 'black hair, wavy hair',
  eyes: 'grey eyes',
  body: 'slim',
  extra: 'mole under left eye',
  style: '',
};
const looks = () => new Map<string, SceneLook>([['甲', hint]]);
function proposed(s = '', raw = {}) {
  const op = createCharTagNewOp(person())!;
  Object.assign(op.fields, raw);
  const y = alignProposal({ op, sourceLine: 0 }, [hint], s);
  if (y.op.kind !== 'new') throw Error();
  return y.op.fields;
}
const styled = (text: string) => {
  const m = looks();
  advanceLooks(m, text, false, people);
  return lookProfiles(people, [...m.values()]);
};

it('S2-M1-01 长度拼写', () => {
  for (const v of ['shoulder-length hair', 'shoulder length hair'])
    expect(cleanProfileField('hair', v)).toBe(v);
});
it('S2-M1-02 同色改卷', () => {
  expect(proposed().hair).toContain('wavy hair');
  expect(proposed().hair).toContain('long hair');
});
it('S2-M1-03 体型量级', () => {
  expect(proposed('', { body: 'curvy' }).body).toBe('slim');
});
it('S2-M1-04 标志位置', () => {
  expect(proposed('', { extra: 'mole on nose' }).extra).toBe('mole under left eye');
});
it('S2-M1-05 泛词不放行', () => {
  expect(proposed('甲睁大眼睛', { eyes: 'brown eyes' }).eyes).toBe('grey eyes');
});
it('S2-M1-06 多名分句', () => {
  const [a, b] = styled(replay('21-01').segments[0].text);
  expect(a.fields.hair).toContain('blunt bangs');
  expect(b.fields.hair).toContain('parted');
  const pair = styled('甲剪短头发，乙在镜前梳成齐刘海。');
  expect(pair[0].fields.hair).not.toContain('blunt');
  expect(pair[1].fields.hair).toContain('blunt');
  expect(pair[1].fields.hair).not.toContain('short');
});
it('S2-M1-07 转述', () => {
  expect(styled('乙问：“是不是那个齐刘海的甲？”')[0].fields.hair).toContain('parted');
});
it('S2-M1-08 浓妆不改眼', () => {
  expect(proposed(replay('16-02').segments[0].text, { eyes: 'brown eyes' }).eyes).toBe('grey eyes');
});
it('S2-M1-09 造型未卸', () => {
  const m = looks();
  advanceLooks(m, '甲扮相齐刘海', false, people);
  advanceLooks(m, '甲离开片场去吃饭。', false, people);
  expect(m.get('甲')?.style).toContain('blunt bangs');
  expect(people[0].fields.hair).toContain('parted');
});
it('S2-M1-10 解除覆盖', () => {
  const m = looks();
  advanceLooks(m, '甲齐刘海', false, people);
  advanceLooks(m, '甲摘下假发换回常服', false, people);
  expect(m.get('甲')?.style).toBe('');
});
it('S2-M1-11 剪短只改长度', () => {
  const [a, b] = styled('甲剪短了头发，乙在旁边。');
  expect(a.fields.hair).toContain('short hair');
  expect(a.fields.hair).toContain('black');
  expect(b.fields.hair).toContain('long');
});
it('S2-M1-12 八楼有效期', () => {
  const chat = Array.from({ length: 10 }, (_, i) => ({
    mes: '她走过。',
    is_user: false,
    is_system: i === 2,
    name: '她',
    extra:
      i === 2
        ? { type: 'sys' }
        : i
          ? {}
          : {
              bbiWardrobeState: {
                ...withContinuity(
                  wardrobeDelta(new Map(), 0),
                  collectEvidence({ segments: [{ id: 'P1', sourceLine: 0, text: '她走过。' }] }),
                  '她走过。',
                  0,
                ),
                looks: [hint],
              },
            },
  }));
  expect(wardrobeHistory(chat, 9, {}, []).looks?.[0].name).toBe('甲');
  expect(wardrobeHistory(chat, 10, {}, []).looks).toBeUndefined();
});
it('S2-M1-13 别名不模糊', () => {
  const index = new CharIdentityIndex([person(), { ...person('丙甲'), aliases: [] }]);
  expect(index.resolve('队长')).toMatchObject({ name: '甲' });
  expect(index.resolve('丙甲')).toMatchObject({ name: '丙甲' });
  expect(index.resolve('小甲').kind).toBe('unknown');
});
it('S2-M1-14 歧义不建档', () => {
  const op = createCharTagNewOp(person('队长'))!;
  expect(guardProfileOps([{ op, sourceLine: 0 }], people, new Set())).toEqual([]);
  expect(new CharIdentityIndex(people).resolve('队长').kind).toBe('ambiguous');
});
it('S2-M1-15 别名锁', () => {
  const p = person();
  expect(
    applyCharTagOps(
      [p],
      [
        createCharTagNewOp(person('队长'))!,
        { kind: 'set', name: '队长', field: 'eyes', value: 'red eyes', reason: '', at: 1 },
      ],
      1,
      new Set(['甲']),
    ),
  ).toEqual([p]);
  expect(guardAppearance('medium shot', 'girl, wig, red hair', p)).toContain('red hair');
});
it('S2-M1-16 撞脸仅告警', () => {
  const x = frame('girl, ' + person().fields.hair + ', grey eyes', '2girls, medium shot', '', ['甲', '乙']);
  const old = JSON.stringify(x);
  expect(lookCollision(x)).toBe(true);
  expect(JSON.stringify(x)).toBe(old);
});
it('S2-M1-17 背影不可比', () => {
  const f = frame('girl, ' + person().fields.hair + ', grey eyes', '2girls, medium shot', '', ['甲', '乙']);
  expect(lookCollision(f)).toBe(true);
  f.characters[1].tag += ', from behind';
  expect(lookCollision(f)).toBe(false);
});
it('S2-M1-18 临时词清污', () => {
  const op = createCharTagNewOp(person())!;
  Object.assign(op.fields, { hair: 'smile', eyes: 'rain', extra: 'holding bag' });
  expect(guardProfileOps([{ op, sourceLine: 1 }], [], new Set())).toHaveLength(0);
});
it('S2-M1-19 侧束', () => {
  const p = person();
  p.fields.hair = 'side ponytail';
  expect(guardAppearance('medium shot', 'girl, on the left', p)).toContain('side ponytail');
});
it('S2-M1-20 人物顺序', () => {
  const second = person('乙');
  second.fields.hair = 'silver hair';
  second.fields.extra = 'mole above right eye';
  for (const order of [
    ['甲', '乙'],
    ['乙', '甲'],
  ]) {
    const f = frame('girl, blonde hair, mole on nose', 'medium shot', '', order);
    const bound = bindFrameCharacters(f.characters, [people[0], second]);
    for (const [i, c] of f.characters.entries()) {
      const tag = guardAppearance(f.tag, c.tag, bound[i]!);
      expect(tag).toContain(c.name === '甲' ? 'black hair' : 'silver hair');
      expect(tag).toContain(c.name === '甲' ? 'mole under left eye' : 'mole above right eye');
      expect(tag).not.toContain('mole on nose');
    }
  }
});
