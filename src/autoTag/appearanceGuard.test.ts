import { describe, expect, it } from 'vitest';
import { applyCharRefs, entriesAtPosition, type PositionedCharOp } from './charAnchors';
import { bindFrameCharacters, cleanProfileField, guardAppearance, guardProfileOps } from './appearanceGuard';
import { CLOTHING_LAYERS, visibilityMask } from './visibilityMask';
import { CharIdentityIndex } from '@/state/charIdentity';
import {
  applyCharTagOps, createCharTagNewOp, createCharTagSetOp, emptyCharFields, normalizeCharTagStore,
  type CharTagEntry,
} from '@/state/charTags';

const person: CharTagEntry = {
  name: '林雪', aliases: ['阿雪', 'Snow White'], source: 'manual', history: [], raw: '', desc: '', nl: '',
  fields: { ...emptyCharFields(), hair: 'blonde hair, long hair, wavy hair, high ponytail, blunt bangs',
    eyes: 'bright emerald eyes', extra: 'freckles, gold earrings', outfit: 'white shirt' },
};

describe('controlled identity and permanent fields', () => {
  it('resolves only explicit names and aliases including normalized width, case and spacing', () => {
    const names = new CharIdentityIndex([person]);
    for (const text of [' 林雪 ', '阿雪', ' ＳＮＯＷ  white ']) {
      expect(names.resolve(text)).toEqual({ kind: 'bound', name: '林雪' });
    }
    for (const text of ['雪', '小雪', '班长', '林雪同学']) expect(names.resolve(text).kind).toBe('unknown');
    expect(applyCharRefs('@阿雪', [person]).text).toContain('blonde hair');
    expect(applyCharRefs('@ＳＮＯＷ  White, ink', [person]).text).toContain('blonde hair');
  });
  it('keeps ambiguity explicit and refuses new, set and reference expansion', () => {
    const both = [person, { ...person, name: '江雪' }];
    expect(new CharIdentityIndex(both).resolve('阿雪')).toEqual({ kind: 'ambiguous', candidates: ['林雪', '江雪'] });
    expect(applyCharRefs('@阿雪', both).unknown).toEqual(['阿雪']);
    expect(guardProfileOps([
      { op: createCharTagNewOp({ ...person, name: '阿雪' })!, sourceLine: 0 },
      { op: createCharTagSetOp('阿雪', 'hair', 'blue hair')!, sourceLine: 0 },
    ], both, new Set())).toEqual([]);
  });
  it('retains validated aliases on hydrate and binds the original display name', () => {
    const [entry] = normalizeCharTagStore({ entries: [{ ...person, aliases: [' 阿雪 ', '林雪', '阿雪', '<a>', 24] }] });
    expect(entry.aliases).toEqual(['阿雪']);
    const chars = [{ name: '阿雪', tag: 'girl', nl: '' }];
    bindFrameCharacters(chars, [entry]);
    expect(chars[0].name).toBe('林雪');
  });
  it('protects locked aliases at admission and replay while allowing a real unlocked change at P', () => {
    const update = createCharTagSetOp('阿雪', 'hair', 'short black hair')!;
    const ops = [{ op: update, sourceLine: 3 }];
    const locked = new Set(['林雪']);
    expect(guardProfileOps(ops, [person], locked)).toEqual([]);
    expect(applyCharTagOps([person], [update], 1, locked)).toEqual([person]);
    const valid = guardProfileOps(ops, [person], new Set());
    expect(valid[0].op.name).toBe('林雪');
    expect(entriesAtPosition([person], valid, 2)[0].fields.hair).toBe(person.fields.hair);
    expect(entriesAtPosition([person], valid, 3)[0].fields.hair).toBe('short black hair');
  });
  it('rejects duplicate new on this floor or via an existing alias', () => {
    const op = createCharTagNewOp({ ...person, name: '阿雪' })!;
    const list = [{ op, sourceLine: 0 }, { op, sourceLine: 1 }];
    expect(guardProfileOps(list, [], new Set())).toHaveLength(1);
    expect(guardProfileOps(list, [person], new Set())).toHaveLength(0);
  });
  it('does not assign the same profile to two distinct actor blocks by alias', () => {
    const chars = ['林雪', '阿雪'].map(name => ({ name, tag: 'girl', nl: '' }));
    expect(bindFrameCharacters(chars, [person])).toEqual([undefined, undefined]);
    expect(chars.map(c => c.name)).toEqual(['林雪', '阿雪']);
  });
  it.each(['hair', 'eyes', 'skin', 'body', 'extra'] as const)('does not admit temporary material into %s', field => {
    expect(cleanProfileField(field, 'smile, rain, holding bag, girl, blushing, night, white dress, gold earrings, indoors, sitting')).toBe('');
    const proposed = { op: createCharTagSetOp('林雪', field, 'smile, holding bag')!, sourceLine: 0 };
    expect(guardProfileOps([proposed], [person], new Set())).toEqual([]);
  });
  it('filters individual atoms and refuses incomplete new profiles, without editing inputs', () => {
    const op = createCharTagNewOp({ ...person, nl: 'She is holding a bag.' })!;
    op.fields.hair = 'long black hair, smile, blue skirt';
    op.fields.eyes = 'blue eyes, rain';
    op.fields.skin = 'pale skin, sweat';
    op.fields.body = 'slim, standing';
    const list: PositionedCharOp[] = [{ op, sourceLine: 0 }];
    expect(guardProfileOps(list, [], new Set())[0].op).toMatchObject({
      nl: '', fields: { hair: 'long black hair', eyes: 'blue eyes', skin: 'pale skin', body: 'slim', extra: 'freckles' },
    });
    expect(op.fields.hair).toContain('smile');
    op.fields.hair = 'smile';
    expect(guardProfileOps(list, [], new Set())).toEqual([]);
    op.fields.hair = 'short silver hair';
    op.fields.eyes = 'rain';
    expect(guardProfileOps(list, [], new Set())).toEqual([]);
  });
});

describe('visibility-aware appearance', () => {
  it('preserves unrelated order and weight, replaces conflicts and adds missing traits once', () => {
    const result = guardAppearance('upper body', 'girl, 1.2::smile::, blue hair, short hair, ink, red eyes, looking away', person);
    expect(result).toBe('girl, 1.2::smile::, ink, looking away, blonde hair, long hair, wavy hair, high ponytail, blunt bangs, bright emerald eyes, freckles');
    expect(guardAppearance('upper body', result, person)).toBe(result);
    expect(person.fields.extra).toContain('gold earrings');
  });
  it.each(['head out of frame', 'head_out_of_frame', 'pov hands', 'hand_focus', 'foot focus', 'ear_focus',
    'from behind', 'back view', 'lower body'])('does not auto-fill on %s', cue => {
    expect(guardAppearance('medium shot, ' + cue, 'girl, holding book', person)).toBe('girl, holding book');
    expect(guardAppearance('medium shot', 'girl, ' + cue, person)).toBe('girl, ' + cue);
  });
  it.each(['closed eyes', 'eyes closed', 'sunglasses', 'black sunglasses', 'blindfold', 'face buried in knees', 'hair over eyes'])(
    'does not fill iris for %s and never persists the mask', cue => {
      expect(guardAppearance('upper body', 'girl, ' + cue, person)).not.toContain('emerald');
      expect(guardAppearance('upper body', 'girl', person)).toContain('bright emerald eyes');
    },
  );
  it.each(['close-up', 'upper body, close-up', 'portrait', 'face focus', 'head_focus'])('protects faces on %s', shot => {
    const mask = visibilityMask(shot, 'girl');
    expect(mask).toMatchObject({ face: true, iris: true, hair: true, length: false, body: false });
    expect(mask.exemptLayers.size).toBe(8);
    const entry = { ...person, fields: { ...person.fields, hair: 'long black hair' } };
    expect(guardAppearance(shot, 'girl, red hair, blue eyes', entry)).toBe('girl, black hair, bright emerald eyes, freckles');
    expect(guardAppearance(shot, 'girl, closed eyes', entry)).not.toContain('emerald');
    expect(guardAppearance(shot, 'girl, back view', entry)).toBe('girl, back view');
  });
  it('isolates eye and hair details and respects explicit head crops', () => {
    expect(guardAppearance('eyes_focus', 'girl', person)).toBe('girl, bright emerald eyes');
    expect(guardAppearance('hair focus', 'girl', person)).toContain('blonde hair');
    expect(guardAppearance('hair focus', 'girl', person)).not.toContain('eyes');
    expect(guardAppearance('close-up, hands only', 'girl', person)).toBe('girl');
  });
  it('does not overwrite temporary wig or invent face evidence on a neutral unknown crop', () => {
    expect(guardAppearance('medium shot', 'girl, blue wig, blue hair', person)).toContain('blue hair');
    expect(guardAppearance('ink', 'girl, holding pen', person)).toBe('girl, holding pen');
  });
  it('recognizes already present compound hair without duplicating or reordering it', () => {
    const fixed = { ...person, fields: { ...person.fields, hair: 'long blonde hair', eyes: '', extra: '' } };
    const tag = 'girl, blonde hair, looking away, long hair';
    expect(guardAppearance('upper body', tag, fixed)).toBe(tag);
    expect(guardAppearance('medium shot, pov', 'girl, hands reaching from bottom', person))
      .toBe('girl, hands reaching from bottom');
  });
  it('keeps mixed-eye colors and stable marks, never adding signature clothing', () => {
    const result = guardAppearance('full body', 'girl, green eyes', { ...person, fields: { ...person.fields, extra: 'heterochromia' } });
    expect(result).toContain('green eyes');
    expect(result).not.toContain('bright emerald eyes');
    expect(result).not.toContain('white shirt');
  });
});

describe('exempt layers are a read-only projection', () => {
  it.each([
    ['open shirt', 'top', 'open'], ['skirt_lift', 'bottom', 'lifted'],
    ['pants down', 'bottom', 'lowered'], ['torn jacket', 'outer', 'damaged'],
    ['no bra', 'innerwear', 'removed'], ['underwear removed', 'innerwear', 'removed'],
    ['no shoes', 'footwear', 'removed'], ['barefoot', 'legwear', 'removed'],
  ] as const)('exempts %s on the relevant layer', (tag, layer, modifier) => {
    const mask = visibilityMask('full body', tag);
    expect(mask.exemptLayers.has(layer)).toBe(true);
    expect(mask.modifiers.get(layer)?.has(modifier)).toBe(true);
    expect(mask.exemptLayers.has('dress')).toBe(false);
  });
  it('distinguishes socks from shoes, exempts all on global removal or unknown detail crop', () => {
    expect(visibilityMask('full body', 'no shoes').exemptLayers.has('legwear')).toBe(false);
    for (const tag of ['hands_focus', 'head out of frame', 'undressed', 'clothes removed']) {
      expect(visibilityMask('full body', tag).exemptLayers.size).toBe(CLOTHING_LAYERS.length);
    }
  });
  it('distinguishes damaged clothing from removal, without marking unaffected layers as removed', () => {
    const mask = visibilityMask('full body', 'torn clothing, no shoes');
    expect([...mask.modifiers.get('innerwear')!]).toEqual(['damaged']);
    expect([...mask.modifiers.get('footwear')!]).toEqual(['damaged', 'removed']);
    expect(visibilityMask('full body', 'underwear pulled-down').modifiers.get('innerwear')).toContain('lowered');
  });
  it('exempts exposed chest, crotchless legwear, and headless detail focus crops from forced backfill', () => {
    const chestMask = visibilityMask('cowboy shot', 'breasts out, open shirt');
    expect(chestMask.exemptLayers.has('top')).toBe(true);
    expect(chestMask.exemptLayers.has('innerwear')).toBe(true);
    const legMask = visibilityMask('full body', 'crotchless pantyhose');
    expect(legMask.exemptLayers.has('legwear')).toBe(true);
    const detailMask = visibilityMask('straight-on, front view, crotch focus, close-up', 'girl, pale skin, navel, stomach');
    expect(detailMask.hair).toBe(false);
    expect(detailMask.iris).toBe(false);
    expect(detailMask.exemptLayers.size).toBe(CLOTHING_LAYERS.length);
  });
});

import { activeProfiles, atPoint, collectEvidence, profilesAt, realOps } from './storyEvidence';
import { buildLibraryText } from './charAnchors';
const bio = (text: string[], opening?: ReturnType<typeof atPoint>) =>
  collectEvidence({
    segments: text.map((s, i) => ({ id: 'P' + (i + 1), sourceLine: i, text: s })),
    profiles: [person],
    opening,
  });
const born = (name = '林雪') => createCharTagNewOp({ ...person, name })!;
it('[I01] 全角字母、大小写、首尾与连续空格', () => {
  expect(new CharIdentityIndex([person]).resolve('  ＳＮＯＷ   WHITE ')).toEqual({ kind: 'bound', name: '林雪' });
});

it('[I02] 不同人共享一个别名，或别名撞正式名', () => {
  expect(new CharIdentityIndex([person, { name: '阿雪' }]).resolve('阿雪').kind).toBe('ambiguous');
});

it('[I03] “林雪”和“雪”、队长姐姐同场', () => {
  for (const t of ['雪', '队长姐姐']) expect(new CharIdentityIndex([person]).resolve(t).kind).toBe('unknown');
});

it('[I04] F15 danee / 金岱妮，F18 朴仁静 / 朴素妍', () => {
  const n = new CharIdentityIndex([]);
  expect(n.resolve('danee').kind).toBe('unknown');
  n.add('金岱妮', ['danee']);
  n.add('朴素妍', ['朴仁静']);
  expect(n.resolve('Danee')).toEqual({ kind: 'bound', name: '金岱妮' });
  expect(n.resolve('朴仁静')).toMatchObject({ name: '朴素妍' });
});

it('[I05] locked 角色用别名提交 new、set、raw、nl', () => {
  const ops = [
    born('阿雪'),
    ...(['raw', 'hair', 'nl'] as const).map((k) => createCharTagSetOp('阿雪', k, 'red hair')!),
  ];
  expect(
    guardProfileOps(
      ops.map((op) => ({ op, sourceLine: 0 })),
      [person],
      new Set(['林雪']),
    ),
  ).toEqual([]);
});

it('[I06] hair=smile、eyes=rain、extra=holding bag', () => {
  expect(cleanProfileField('hair', 'smile, blue hair')).toBe('blue hair');
  expect(cleanProfileField('eyes', 'rain')).toBe('');
  expect(cleanProfileField('extra', 'holding bag')).toBe('');
});

it('[I07] F13 细金项链、F15 黑发夹、F16 银框眼镜', () => {
  for (const extra of ['thin gold necklace', 'black hair clip', 'silver rectangular glasses']) {
    const op = born();
    op.fields.extra = extra;
    op.nl = 'A girl with a ' + extra + '.';
    const safe = guardProfileOps([{ op, sourceLine: 0 }], [], new Set());
    const entries = applyCharTagOps(
      [],
      safe.map((o) => o.op),
      1,
    );
    expect(entries[0].fields.extra).toBe('');
    expect(entries[0].nl).toBe('');
    expect(buildLibraryText(entries)).not.toContain(extra);
  }
});

it('[I08] 手动标志性眼镜、手动角色 nl 及手动穿搭', () => {
  expect(buildLibraryText([{ ...person, nl: 'Silver rectangular glasses.' }])).toContain(
    'Silver rectangular glasses.',
  );
});

it('[I09] F15 P54 明确 MV 黄发和红发，P143 画黄发', () => {
  const t = bio(['林雪本次拍摄用红发造型。', '她在等。']);
  const next = activeProfiles([person], atPoint(t, 'P2'))[0];
  expect(next.fields.hair).toContain('red hair');
  expect(next.fields.eyes).toBe(person.fields.eyes);
  expect(person.fields.hair).toContain('blonde');
});

it('[I10] F16 P4、P34 同一拍摄，妆未卸', () => {
  const opening = atPoint(bio(['林雪本次拍摄用红发造型。']), 'P1');
  const t = bio(['餐厅里，林雪妆还没卸。'], opening);
  expect(activeProfiles([person], atPoint(t, 'P1'))[0].fields.hair).toContain('red hair');
});

it('[I11] 明确摘假发、卸除造型，下一镜', () => {
  const a = bio(['林雪拍摄用了红发造型', '林雪摘下假发。']);
  expect(atPoint(a, 'P2').facts).toEqual([]);
});

it('[I12] 普通临时表情或“好像染了”', () => {
  expect(atPoint(bio(['林雪好像染了黑发。']), 'P1').facts).toEqual([]);
});

it('[I13] P9 创建角色，P11 核验，P13 更新', () => {
  const ops = [
    { op: born(), sourceLine: 8 },
    { op: createCharTagSetOp('林雪', 'hair', 'pink hair')!, sourceLine: 12 },
  ];
  expect(profilesAt([], ops, 10)[0].fields.hair).toContain('blonde');
});

it('[I14] P3 梦境首见某人，P5 回归', () => {
  const t = bio(['她梦见林雪。', '她醒来。']);
  expect(realOps(t, [{ op: born(), sourceLine: 0 }])).toEqual([]);
});

it('[I15] 旧聊天两个同名 new 且字段冲突', () => {
  const duplicate = born();
  duplicate.fields.hair = 'green hair';
  expect(guardProfileOps([{ op: duplicate, sourceLine: 0 }], [person], new Set())).toEqual([]);
});

import { safeProfile, admitAppearance, withTemporaryHair } from './appearanceGuard';
import { computeLockedCharTagNames, mergeCharTagSeed } from '@/state/charTags';
const s4Person = (fields: Partial<CharTagEntry['fields']>) => ({
  ...person,
  fields: { ...person.fields, ...fields },
});
const s4New = (s: string, visible: boolean) =>
  admitAppearance(
    [{ op: born(), sourceLine: 0 }],
    [{ sourceLine: 0, text: s }],
    visible ? [{ sourceLine: 0, characters: [person] }] : [],
    [],
  );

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

it('[A1-01] 可见全身且无遮挡，档案黑长直绿瞳，帧中金卷蓝瞳', () => {
  const tag = guardAppearance(
    'full body',
    'ink, curly hair, gold hair, blue eyes, rim light',
    s4Person({ hair: 'long straight black hair', eyes: 'green eyes' }),
  );
  expect(tag).toContain('ink, rim light');
  expect(tag).not.toMatch(/gold|blue|curly/);
  expect(tag.match(/green eyes/g)).toHaveLength(1);
  expect(tag).toContain('long straight black hair');
});

it('[A1-02] 复合 long straight black hair，近景 portrait', () => {
  expect(guardAppearance('portrait', 'girl', s4Person({ hair: 'long straight black hair' }))).toContain(
    'black hair',
  );
  expect(guardAppearance('portrait', 'girl', s4Person({ hair: 'long straight black hair' }))).not.toContain(
    'long',
  );
});

it('[A1-03] 同楼 P1 短发 P3 明确剪得更短 P4 正面', () => {
  const ops = [{ op: createCharTagSetOp('林雪', 'hair', 'very short hair')!, sourceLine: 3 }];
  const base = [s4Person({ hair: 'short hair' })];
  expect(profilesAt(base, ops, 1)[0].fields.hair).toBe('short hair');
  for (let i = 0; i < 2; i++) expect(profilesAt(base, ops, 4)[0].fields.hair).toBe('very short hair');
});

it('[A1-04] 明确肌肉轮廓、可见左臂标记且身份唯一', () => {
  const t = guardAppearance(
    'full body',
    'boy, bare left arm',
    s4Person({ body: 'muscular', extra: 'scar on left arm, scar on right arm' }),
  );
  expect(t).toContain('muscular');
  expect(t).toContain('scar on left arm');
  expect(t).not.toContain('right arm');
});

it('[A1-05] 全身厚大衣且霓虹染色', () => {
  expect(
    guardAppearance('full body, neon', 'boy, heavy coat', s4Person({ skin: 'pale skin', body: 'muscular' })),
  ).not.toMatch(/pale|muscular/);
});

it('[A1-06] 异色瞳+一只眼遮挡', () => {
  expect(
    guardAppearance(
      'portrait',
      'girl, one eye closed',
      s4Person({ eyes: 'heterochromia, blue eyes, green eyes' }),
    ),
  ).not.toMatch(/green eyes|blue eyes/);
});

it('[A2-01] new 中 hair=smile eyes=rain', () => {
  const op = createCharTagNewOp(s4Person({ hair: 'smile', eyes: 'rain' }))!;
  expect(guardProfileOps([{ op, sourceLine: 0 }], [], new Set())).toHaveLength(0);
});

it('[A2-02] set extra 为 scar on left arm、holding bag、pearl hairpin', () => {
  expect(cleanProfileField('extra', 'scar on left arm, holding bag, pearl hairpin')).toBe('scar on left arm');
});

it('[A2-03] 通话中首次叫出姓名，同时计划给发眼和眼镜', () => {
  expect(s4New('通话中喊了一声林雪。', false)).toEqual([]);
});

it('[A2-04] 首次可见且无明确发色，模型给红发', () => {
  const s = s4New('她走来了。', true);
  let t = applyCharTagOps(
    [],
    s.map((x) => x.op),
    1,
  );
  for (let i = 0; i < 2; i++)
    t = applyCharTagOps(
      t,
      s.map((x) => x.op),
      2,
    );
  expect(t).toHaveLength(1);
  expect(t[0].provisional).toBe(true);
});

it('[A2-05] 临时假发红色与永久深色发并存', () => {
  const temp = withTemporaryHair(person, 'red hair');
  expect(temp.fields.hair).toContain('red hair');
  expect(person.fields.hair).toContain('blonde');
  expect(temp.nl).toBe('');
});

it('[A2-06] only legacy 脏字段与手工条目', () => {
  const e = s4Person({ extra: 'holding bag, freckles' });
  expect(safeProfile({ ...e, source: 'ai' }).fields.extra).toBe('freckles');
  expect(safeProfile(e)).toBe(e);
  expect(e.fields.extra).toContain('holding');
});

it('[A3-01] 全角大小写混合 danee 与已声明别名', () => {
  const db = new CharIdentityIndex([{ name: '金岱妮', aliases: ['danee'] }]);
  expect(db.resolve('ＤａＮｅＥ')).toEqual({ kind: 'bound', name: '金岱妮' });
});

it('[A3-02] 无声明 danee 与金岱妮', () => {
  expect(new CharIdentityIndex([{ name: '金岱妮' }]).resolve('danee').kind).toBe('unknown');
});

it('[A3-03] 两个队长、简称撞正式名', () => {
  const names = new CharIdentityIndex([
    { name: '甲', aliases: ['队长', '乙'] },
    { name: '乙', aliases: ['队长'] },
  ]);
  for (const s of ['乙', '队长']) expect(names.resolve(s).kind).toBe('ambiguous');
});

it('[A3-04] 长名林雪与单名雪仅出现林雪', () => {
  const t = collectEvidence({
    actors: ['雪', '林雪'],
    segments: [{ sourceLine: 0, id: 'P1', text: '林雪走来，林雪走了。' }],
  });
  expect(t.points[0].subjects).toEqual(['林雪']);
});

it('[A3-05] 全局锁经别名送入 new/set/raw/nl 及历史增量', () => {
  const ops = [
    born('阿雪'),
    ...(['raw', 'hair', 'nl'] as const).map((k) => createCharTagSetOp('阿雪', k, 'black hair')!),
  ];
  const lock = new Set([person.name]);
  expect(
    guardProfileOps(
      ops.map((op) => ({ op, sourceLine: 0 })),
      [person],
      lock,
    ),
  ).toEqual([]);
  expect(applyCharTagOps([person], ops, 1, lock)).toEqual([person]);
});

it('[A3-06] 用户显式复制全局到聊天后只改副本', () => {
  const prior = JSON.stringify(person);
  const seed = mergeCharTagSeed([structuredClone(person)], [person]);
  const updated = applyCharTagOps(
    seed,
    [createCharTagSetOp('林雪', 'eyes', 'pink eyes')!],
    1,
    computeLockedCharTagNames(seed, [person]),
  );
  expect(updated[0].fields.eyes).toBe('pink eyes');
  expect(JSON.stringify(person)).toBe(prior);
});
