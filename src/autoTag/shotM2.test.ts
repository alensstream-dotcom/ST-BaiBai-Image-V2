import { expect, it } from 'vitest';
import type { ImageInsertion } from './protocol';
import { CharIdentityIndex } from '../state/charIdentity';
import { emptyCharFields, type CharTagEntry } from '../state/charTags';
import {
  admitAppearance,
  guardProfileOps,
  cleanProfileField,
  guardAppearance,
  advanceLooks,
  lookProfiles,
  conflictsWithLook,
  type SceneLook,
} from './appearanceGuard';
import { visibilityMask, revisionRights } from './visibilityMask';
import { lintAndFixFrame } from './protocol';
import { wardrobeHistory, wardrobeName, wardrobeDelta, withContinuity } from './wardrobe';
import { collectEvidence } from './storyEvidence';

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
const entry: CharTagEntry = {
  name: '甲方',
  aliases: ['队长'],
  source: 'manual',
  raw: '',
  desc: '',
  history: [],
  nl: '',
  fields: { ...emptyCharFields(), hair: 'black hair, parted bangs', eyes: 'green eyes' },
};
const names = new CharIdentityIndex([entry]);
const m = () => new Map<string, SceneLook>();
const first = () => {
  const a = m();
  advanceLooks(
    a,
    '甲方走来。',
    false,
    [],
    [frame('1girl, full body', ['girl, red hair, blue eyes, one side up'])],
  );
  return a;
};
it('S4B-M2-01 全名与手工简称同人', () =>
  expect(wardrobeName(names, '队长')).toBe(wardrobeName(names, '甲方')));
it('S4B-M2-02 两人都叫队长姐姐', () => {
  const a = new CharIdentityIndex([entry, { name: '乙方', aliases: ['队长'] }]);
  expect(a.resolve('队长').kind).toBe('ambiguous');
  expect(a.resolve('方').kind).toBe('unknown');
});
it('S4B-M2-03 全局锁角色经别名提交变化', () =>
  expect(
    guardProfileOps(
      [
        {
          sourceLine: 0,
          op: { kind: 'set', reason: '', at: 0, name: '队长', field: 'hair', value: 'blue hair' },
        },
      ],
      [entry],
      new Set(['甲方']),
    ),
  ).toEqual([]));
it('S4B-M2-04 hair=smile，eyes=rain，extra=holding bag', () => {
  expect(cleanProfileField('hair', 'smile, black hair')).toBe('black hair');
  expect(cleanProfileField('eyes', 'rain')).toBe('');
  expect(cleanProfileField('extra', 'holding bag')).toBe('');
});
it('S4B-M2-05 服饰、临时耳环、挥手、街景混入 body/skin', () => {
  expect(cleanProfileField('skin', 'black skirt, street, waving, pale skin')).toBe('pale skin');
  expect(cleanProfileField('body', 'ring, earrings, running')).toBe('');
});
it('S4B-M2-06 F03先画，F09才报new且纯模型换色', () => {
  const looks = [...first().values()];
  expect(lookProfiles([], looks)[0].fields.hair).toContain('red hair');
  expect(
    conflictsWithLook(
      {
        sourceLine: 1,
        op: {
          kind: 'new',
          name: '甲方',
          fields: { ...entry.fields, hair: 'blonde hair' },
          raw: '',
          nl: '',
          source: 'ai',
          desc: '',
          reason: '',
          at: 0,
        },
      },
      looks,
      '她笑了',
    ),
  ).toBe(true);
  expect(lookProfiles([entry], looks)[0].fields.hair).toContain('black hair');
});
it('S4B-M2-07 首见后九个有效楼无事实', () => {
  const delta = withContinuity(
    wardrobeDelta(new Map(), 0),
    collectEvidence({ segments: seg('话。') }),
    '话。',
    0,
  )!;
  const chat = Array.from({ length: 9 }, (_, i) => ({
    mes: '话。',
    is_user: false,
    is_system: false,
    name: 'A',
    extra: i ? {} : { bbiWardrobeState: { ...delta, looks: [...first().values()] } },
  }));
  expect(wardrobeHistory(chat, 8, null, []).looks?.[0].hair).toContain('red');
  expect(wardrobeHistory(chat, 9, null, []).looks).toBeUndefined();
});
it('S4B-M2-08 F06 单侧束与普通侧马尾', () => {
  const l = first();
  expect(l.get('甲方')?.style).toBe('one side up');
  expect(cleanProfileField('hair', 'one side up, side ponytail')).toBe('side ponytail');
});
it('S4B-M2-09 显式解开头发后下一帧', () => {
  const a = first();
  advanceLooks(a, '甲方解开发绳。', false, []);
  expect(a.get('甲方')).toMatchObject({ style: 'hair down', hair: 'red hair' });
});
it('S4B-M2-10 F21 戏服齐刘海与常态分缝', () => {
  const ops = admitAppearance(
    [
      {
        sourceLine: 0,
        op: {
          kind: 'new',
          name: '甲方',
          raw: '',
          nl: '',
          source: 'ai',
          desc: '',
          reason: '',
          at: 0,
          fields: { ...emptyCharFields(), hair: 'black hair, blunt bangs', eyes: 'green eyes' },
        },
      },
    ],
    seg('甲方换戏服，齐刘海。'),
    [frame()],
    [],
  );
  expect(ops[0].op).toMatchObject({ fields: { hair: 'black hair' } });
  const a = m();
  advanceLooks(a, '甲方换戏服，齐刘海。', false, [entry]);
  expect(lookProfiles([entry], [...a.values()])[0].fields.hair).toBe('black hair, blunt bangs');
  advanceLooks(a, '甲方卸妆。', false, [entry]);
  expect(lookProfiles([entry], [...a.values()])[0]).toEqual(entry);
});
it('S4B-M2-11 手持墨镜在下巴，双眼可见', () => {
  for (const t of ['sunglasses, holding sunglasses', 'sunglasses below chin'])
    expect(guardAppearance('upper body', t, entry)).toContain('green eyes');
});
it('S4B-M2-12 不透明墨镜戴稳或眼部被蒙', () => {
  expect(visibilityMask('upper body', 'wearing sunglasses').iris).toBe(false);
  expect(revisionRights('upper body', 'blindfold', 'upper body', 'girl', 'iris').fill).toBe(false);
});
it('S4B-M2-13 持镜且闭眼，残留复合瞳色', () => {
  const a = lintAndFixFrame(
    'upper body',
    '',
    frame('', ['girl, holding sunglasses, closed eyes, bright emerald eyes']).characters,
    'portrait',
  );
  expect(guardAppearance(a.tag, a.characters[0].tag, entry)).not.toMatch(/emerald|green eyes/);
});
it('S4B-M2-14 upper body close-up', () => {
  const v = visibilityMask('upper body, close-up', 'girl');
  expect(v).toMatchObject({ hair: true, face: true, iris: true, length: false, body: false });
  expect(v.exemptLayers.size).toBe(8);
});
it('S4B-M2-15 eyes focus 与 hair focus', () => {
  expect(visibilityMask('eyes focus', 'girl')).toMatchObject({ hair: false, iris: true });
  expect(visibilityMask('hair focus', 'girl')).toMatchObject({ hair: true, iris: false });
});
it('S4B-M2-16 背影、head out of frame、足特写', () => {
  for (const s of ['from behind', 'head out of frame', 'foot focus'])
    expect(visibilityMask('full body, ' + s, 'girl')).toMatchObject({
      face: false,
      iris: false,
      hair: false,
    });
});
it('S4B-M2-17 dirty hands 与真实污迹', () =>
  expect(
    lintAndFixFrame('upper body', '', frame('', ['girl, dirty hands']).characters, 'portrait').characters[0]
      .tag,
  ).toContain('dirty hands'));
it('S4B-M2-18 临时假发、饰品及脸部泪痕', () =>
  expect(cleanProfileField('extra', 'wig, earrings, tears, freckles')).toBe('freckles'));
