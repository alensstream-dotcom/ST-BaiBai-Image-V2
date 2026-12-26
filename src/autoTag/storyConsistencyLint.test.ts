import { describe, expect, it } from 'vitest';
import { emptyCharFields, type CharTagEntry } from '@/state/charTags';
import { prepareTargetText } from './clean';
import type { ImageInsertion, StoryEvent } from './protocol';
import { lintStoryConsistency } from './storyConsistencyLint';

const frame = (position: string, tag: string, tags: string[], nl = ''): ImageInsertion => ({
  position, tag, sourceLine: Number(position.slice(1)) - 1, nl, size: 'portrait', negative: '',
  characters: tags.map((value, i) => ({ name: ['林雪', '周文', '小陈'][i], tag: value, nl: '' })),
});
const scan = (images: ImageInsertion[], text = '她站在门口。\n她点头。', events?: StoryEvent[], profiles?: CharTagEntry[]) =>
  lintStoryConsistency({ plan: { images, changes: [], events }, segments: prepareTargetText(text, []).segments, profiles });
const codes = (image: ImageInsertion) => scan([image]).lintHints.map(h => h.code);

describe('story consistency hints', () => {
  it.each([
    ['1girl, 1boy', ['girl'], 'CAST_COUNT'],
    ['2girls', ['girl', 'boy'], 'CAST_GENDER'],
    ['1girl', [], 'CAST_COUNT'],
    ['1girl, 1boy', ['girl', 'girl'], 'CAST_GENDER'],
    ['no humans', ['boy'], 'CAST_COUNT'],
    ['pov, 1girl', ['girl', 'boy'], 'CAST_COUNT'],
  ] as const)('finds a roster conflict for %s %j', (base, tags, code) => {
    expect(codes(frame('P1', base, [...tags]))).toContain(code);
  });
  it.each([
    ['1girl, 1boy', ['girl', 'boy']],
    ['2girls', ['girl', 'woman']],
    ['1girl, 1boy, pov', ['girl']],
    ['1girl, pov', ['girl', 'boy, pov hands, head out of frame']],
    ['1girl, 1boy, pov', ['girl', 'boy, head out of frame']],
    ['1girl, 1boy', ['girl', 'holding pen']],
  ] as const)('allows valid and partly unspecified rosters %s %j', (base, tags) => {
    expect(codes(frame('P1', base, [...tags]))).toEqual([]);
  });
  it('uses chronological order, original index and a shared cutoff without mutating the candidate', () => {
    const images = [frame('P2', 'daylight, outdoors', ['girl']), frame('P1', 'night, indoors', ['girl']),
      frame('P2', 'outdoors, morning', ['girl'])];
    const before = JSON.stringify(images);
    const { lintHints, group, fast } = scan(images);
    expect(lintHints).toEqual([
      { index: 0, position: 'P2', code: 'TIME_JUMP', message: expect.any(String) },
      { index: 0, position: 'P2', code: 'SPACE_JUMP', message: expect.any(String) },
    ]);
    expect(group).toEqual({ position: 'P2', indices: [0, 2] });
    expect(fast).toBe(false);
    expect(JSON.stringify(images)).toBe(before);
  });
  it.each(['次日，她走出了屋子。', '天亮了，她来到街上。', '旧照里，她站在街上。'])('respects narrative transition %s', line => {
    const pair = [frame('P1', 'night, indoors', ['girl']), frame('P2', 'daylight, outdoors', ['girl'])];
    expect(scan(pair, '她没动。\n' + line).lintHints).toEqual([]);
  });
  it('does not treat an intended exit as a completed change of place', () => {
    const pair = [frame('P1', 'night, indoors', []), frame('P2', 'night, outdoors', [])];
    expect(scan(pair, '还在屋里。\n她正要走出门。').lintHints[0].code).toBe('SPACE_JUMP');
  });
  it('does not treat a repeated night cue as evidence for a jump to daylight', () => {
    const pair = [frame('P1', 'night, indoors', []), frame('P2', 'morning, indoors', [])];
    expect(scan(pair, '深夜。\n深夜的走廊依旧安静。').lintHints[0].code).toBe('TIME_JUMP');
  });
  it.each(['black coat', 'holding umbrella', 'camera', 'black_jacket'])('flags possible duplicate %s', prop => {
    expect(codes(frame('P1', '1girl, 1boy', ['girl, ' + prop, 'boy, ' + prop]))).toContain('SHARED_ITEM');
  });
  it('does not conflate looking at one umbrella, matching pairs or different colored coats', () => {
    expect(codes(frame('P1', 'rain', ['girl, holding umbrella, blue coat', 'boy, under umbrella, black coat']))).toEqual([]);
    expect(scan([frame('P1', 'rain', ['girl, umbrella', 'boy, umbrella'])], '他们各自拿着一把伞。').lintHints).toEqual([]);
  });
  it.each(['First-person view of the square.', "A hand touches the viewer's sleeve.", 'The viewer’s hand is visible.'])(
    'flags missing POV in %s', nl => {
      expect(codes(frame('P1', 'street', ['girl'], nl))).toContain('POV_MISSING');
      expect(codes(frame('P1', 'street, pov', ['girl'], nl))).toEqual([]);
    },
  );
  it('checks residual compound iris per actor and distinguishes glass from mirrors', () => {
    expect(codes(frame('P1', 'glass window', ['girl, closed eyes, bright emerald eyes, reflection'])))
      .toEqual(['CLOSED_IRIS', 'NO_MIRROR']);
    expect(codes(frame('P1', 'mirror', ['girl, closed eyes, reflection', 'boy, dark blue eyes']))).toEqual([]);
  });
  it('compares visible profile and clothing evidence and exempts crops', () => {
    const profiles: CharTagEntry[] = [{ name: '林雪', aliases: ['阿雪'], source: 'manual', raw: '', desc: '', nl: '',
      fields: { ...emptyCharFields(), hair: 'black hair', eyes: 'green eyes' }, history: [] }];
    const a = frame('P1', 'upper body', ['girl, black hair, white shirt']);
    const b = frame('P2', 'upper body', ['girl, red hair, blue eyes, red shirt']);
    b.characters[0].name = '阿雪';
    expect(scan([a, b], undefined, [], profiles).lintHints.map(h => h.code))
      .toEqual(['APPEARANCE_CONFLICT', 'WARDROBE_CONFLICT']);
    b.tag = 'hand focus, close-up';
    expect(scan([a, b], undefined, [], profiles).lintHints).toEqual([]);
    profiles.push({ ...profiles[0], name: '李雪' });
    expect(scan([b], undefined, [], profiles).lintHints[0].code).toBe('IDENTITY_AMBIGUOUS');
  });
  it('consumes scene, handoff and break in P order without retroactive ownership', () => {
    const images = [frame('P1', 'night, indoors', ['girl, holding camera']),
      frame('P2', 'morning, outdoors', ['girl, holding camera'])];
    const events: StoryEvent[] = [{ p: 'P2', op: 'scene', value: 'next morning outdoors' },
      { p: 'P2', op: 'handoff', who: '林雪', to: '周文', what: 'camera' }];
    expect(scan(images, undefined, events).lintHints.map(h => [h.index, h.code])).toEqual([[1, 'PROP_OWNER']]);
    events.push({ p: 'P2', op: 'break', what: 'camera' });
    expect(scan(images, undefined, events).lintHints.map(h => [h.index, h.code])).toEqual([[1, 'PROP_BROKEN']]);
    images[1].characters[0].tag = 'girl, broken camera';
    expect(scan(images, undefined, events).lintHints).toEqual([]);
  });
  it('classifies intent, scene change and unobserved event signals above L0', () => {
    const images = [frame('P1', '1girl, upper body', ['girl, holding book'])];
    expect(scan(images).fast).toBe(true);
    for (const text of ['次日清晨。', '她换上外套。', '照片中她微笑。', '她差点滑倒。']) {
      expect(scan(images, text).fast).toBe(false);
    }
    expect(scan(images, undefined, [{ p: 'P2', op: 'condition', who: '林雪', value: 'wet' }]).fast).toBe(false);
  });
  it('does not false-positive NO_MIRROR on ambient rain/wet/neon surface reflections', () => {
    const images = [frame('P1', '1girl, solo, upper body, rain, neon lights, wet reflections, night', ['girl, silver hair'])];
    expect(scan(images).lintHints.map(h => h.code)).not.toContain('NO_MIRROR');
  });
  it('fast-paths clean low-risk two-character frames to L0 while escalating high-risk interactions and 3+ casts', () => {
    const calmPair = frame('P1', '1girl, 1boy, indoors, medium shot', ['girl, standing, smiling', 'boy, standing, looking at another']);
    expect(scan([calmPair]).fast).toBe(true);
    const riskyPair = frame('P1', '1girl, 1boy, piggyback, cowboy shot', ['girl, arms around another\'s neck', 'boy, carrying']);
    expect(scan([riskyPair]).fast).toBe(false);
    const trio = frame('P1', '2girls, 1boy, indoors', ['girl, standing', 'girl, standing', 'boy, standing']);
    expect(scan([trio]).fast).toBe(false);
  });
});

import { lintAndFixFrame } from './protocol';
const view = 'First-person eye-level view of the group.';
const pov = (extra: string) =>
  lintAndFixFrame(
    'pov, 2girls',
    view,
    [
      { name: '甲', tag: 'girl', nl: '' },
      { name: '乙', tag: 'girl', nl: '' },
      ...(extra ? [{ name: '观察者', tag: extra, nl: '' }] : []),
    ],
    'portrait',
  );
it('[L08] F14 P44 与 F17 P6 多个画内人，画外 POV 明确', () => {
  expect(pov('').tag).toContain('pov');
  expect(codes(frame('P1', '2girls', ['girl', 'girl'], view))).toContain('POV_MISSING');
});
it('[L09] 观察者本人显头完整入画，另测仅伸手', () => {
  expect(pov('boy, full body, black hair').tag).not.toContain('pov');
  expect(pov('boy, hands only, head out of frame').tag).toContain('pov');
});

import { collectEvidence } from './storyEvidence';
import { chooseVerification } from './frameDecision';
function riskScan(text: string, images: ImageInsertion[]) {
  const segments = prepareTargetText(text, []).segments;
  const tape = collectEvidence({ segments, actors: ['林雪', '周文'] });
  return lintStoryConsistency({ segments, tape, plan: { images, changes: [] } }).risks;
}
it('[L01] 1girl 1boy 只给一个画内人且无 POV', () => {
  expect(codes(frame('P1', '1girl, 1boy', ['girl']))).toContain('CAST_COUNT');
});

it('[L02] 2girls 实为一男一女', () => {
  expect(codes(frame('P1', '2girls', ['girl', 'boy']))).toContain('CAST_GENDER');
});

it('[L03] 普通玻璃出现人物倒影，另测镜子和湿路霓虹', () => {
  for (const [tag, hit] of [
    ['window, reflection', true],
    ['mirror, reflection', false],
    ['neon, wet reflections', false],
  ] as const)
    expect(codes(frame('P1', tag, [])).includes('NO_MIRROR')).toBe(hit);
});

it('[L04] 夜雨直接跳清晨，走廊直接变卧室', () => {
  const r = riskScan('夜雨中。\n她点头。', [
    frame('P1', 'indoors, night, hallway', []),
    frame('P2', 'indoors, morning, bedroom', []),
  ]);
  expect(r.map((x) => x.code)).toEqual(expect.arrayContaining(['TIME_JUMP', 'SCENE_CONFLICT']));
});

it('[L05] 未进门却由 outdoors 切到 indoors', () => {
  const a = [frame('P1', 'outdoors', []), frame('P2', 'indoors', [])];
  for (const line of ['还没进门', '她进门'])
    expect(scan(a, '她在门口。\n' + line).lintHints.some((h) => h.code === 'SPACE_JUMP')).toBe(
      line.startsWith('还'),
    );
});

it('[L06] 同一把伞或黑色外套给两人', () => {
  for (const t of ['umbrella', 'black coat']) {
    const f = frame('P1', '', ['girl, ' + t, 'boy, ' + t]);
    expect(codes(f)).toContain('SHARED_ITEM');
    for (const line of ['共同撑一把伞', '各自一把']) expect(scan([f], line).lintHints).toEqual([]);
  }
});

it('[L07] 单人闭眼且残留复合瞳色，直调体检', () => {
  const f = frame('P1', '1girl', ['girl, closed eyes, dark blue eyes']);
  expect(codes(f)).toContain('CLOSED_IRIS');
  expect(lintAndFixFrame(f.tag, '', f.characters, 'portrait').characters[0].tag).not.toContain('blue eyes');
});

it('[L10] 不明身份、可见瞳色冲突及旧衣冲突', () => {
  const f = frame('P2', 'full body', ['girl, pink eyes, green shirt', 'boy']);
  f.characters[1].name = '林雪';
  const r = scan([frame('P1', 'full body', ['girl, blue shirt']), f], '她站着。\n她笑了。', undefined, [
    {
      name: '林雪',
      fields: { ...emptyCharFields(), eyes: 'blue eyes' },
      source: 'manual',
      raw: '',
      nl: '',
      desc: '',
      history: [],
    },
  ]);
  expect(r.lintHints.map((h) => h.code)).toEqual(
    expect.arrayContaining(['IDENTITY_AMBIGUOUS', 'APPEARANCE_CONFLICT', 'WARDROBE_CONFLICT']),
  );
});

it('[L11] 物品交接后原主持有、摔坏后完好', () => {
  for (const [text, atom, code] of [
    ['林雪把伞递给周文', 'umbrella', 'PROP_OWNER'],
    ['林雪摔碎相机', 'intact camera', 'PROP_BROKEN'],
  ])
    expect(riskScan(text, [frame('P1', '', ['girl, ' + atom])]).map((r) => r.code)).toContain(code);
  expect(riskScan('林雪差点把伞递给周文', [frame('P1', '', ['girl, umbrella'])]).map((x) => x.code)).not.toContain(
    'PROP_OWNER',
  );
});

it('[L12] F13 P118 握手方向反、F18 P88 女拦男反', () => {
  for (const s of ['林雪握住周文的手', '林雪拦住周文']) {
    const check = (a: string) => riskScan(s, [frame('P1', '', [a, 'boy'])]).map((r) => r.code);
    expect(check('girl, target#grabbing')).toContain('ACTION_REVERSED');
    expect(check('girl, holding another')).toContain('WEAK_DIRECTION');
  }
});

it('[L13] F17 P46 已喂变待喂，F14 P30 提前握拳', () => {
  for (const [s, a] of [
    ['已经喂完', 'about to feed'],
    ['双手垂在身侧', 'clenched fists'],
  ])
    expect(riskScan(s + '\n握拳 SECRET', [frame('P1', a, [])]).map((r) => r.code)).toContain('PHASE_CONFLICT');
});

it('[L14] 正文强忍泪水、讽刺、恐惧与模板笑容', () => {
  for (const t of ['强忍泪水', '讽刺', '恐惧']) {
    const f = frame('P1', '', ['girl, smile']);
    expect(riskScan(t, [f])[0].code).toBe('EMOTION_CONFLICT');
    expect(f.characters[0].tag).toContain('smile');
  }
});

it('[L15] F11 P50、F17 P57、F19 P102 有转折但无候选', () => {
  const a = [frame('P1', '1girl', ['girl'])];
  expect(riskScan('她站住。\n她抢回课本。', a)).toMatchObject([{ position: 'P2', code: 'COVERAGE_GAP' }]);
  expect(a).toHaveLength(1);
});

it('[L16] 七人在场的单人特写，电话另一端及未到场者', () => {
  expect(
    riskScan('七人在场，她打电话给尚未到场的周文。', [frame('P1', 'close-up, 1girl', ['girl'])]).map(
      (x) => x.code,
    ),
  ).toEqual(['TRANSITION']);
});

it('[L17] F13 P48 手位美化与 P118 施力冲突并存', () => {
  const a = [frame('P1', '', ['girl, holding another', 'boy']), frame('P2', '', ['girl, target#grabbing', 'boy'])];
  const r = riskScan('林雪拉住周文。\n林雪握住周文。', a);
  expect(chooseVerification(a, [...r, ...r.filter((x) => x.index === 0)])).toMatchObject({
    position: 'P2',
    path: 'L2',
  });
});
