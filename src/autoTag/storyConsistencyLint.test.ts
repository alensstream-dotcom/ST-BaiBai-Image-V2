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

import { contactVisible } from './storyConsistencyLint';
const s4Risks = (story: string, tag: string, tags = ['girl'], nl = '') =>
  riskScan(story, [frame('P' + story.split('\n').length, tag, tags, nl)]);
const s4Codes = (...args: Parameters<typeof s4Risks>) => s4Risks(...args).map((x) => x.code);
const s4View = (names: string[], nl = 'First-person view of a group.') =>
  lintAndFixFrame(
    'pov, medium shot',
    nl,
    names.map((name) => ({ name, tag: name === '周文' ? 'boy, profile' : 'girl, standing', nl: '' })),
    'portrait',
  ).tag;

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

it('[S1-01] 深夜灯下候选 morning sunlight', () => {
  expect(s4Codes('深夜，她开灯。', 'morning sunlight, warm lamp')).toContain('SCENE_CONFLICT');
});

it('[S1-02] 雷电一闪照亮夜间帐篷', () => {
  expect(s4Codes('夜晚，闪电照亮帐篷。', 'night, lightning, bright flash')).not.toContain('SCENE_CONFLICT');
});

it('[S1-03] 雨中候选 sunny clear sky', () => {
  expect(s4Codes('下雨了。', 'sunny, clear sky')).toContain('SCENE_CONFLICT');
  expect(s4Codes('下雨了。\n照片里她站着。', 'sunny')).not.toContain('SCENE_CONFLICT');
});

it('[S1-04] 早餐窗外似夜但无明示时刻', () => {
  expect(s4Risks('她吃早餐。', 'night')).toContainEqual(
    expect.objectContaining({ code: 'SOFT_LIGHT', level: 1 }),
  );
});

it('[S1-05] 同一木桌突然成玻璃桌，无过场', () => {
  expect(s4Codes('她坐在木质桌前。\n她喝水。', 'glass table')).toContain('MATERIAL_CONFLICT');
  expect(s4Codes('木质桌。\n她换桌。', 'glass table')).not.toContain('MATERIAL_CONFLICT');
});

it('[S1-06] 雨后霓虹湿路 wet reflections', () => {
  expect(codes(frame('P1', 'wet reflections, neon', ['girl']))).not.toContain('NO_MIRROR');
});

it('[S2-01] 站门外正要进入却画成卧室内', () => {
  expect(s4Codes('她在门外，正要进入。', 'indoors, bedroom')).toContain('SCENE_CONFLICT');
});

it('[S2-02] 走廊一帧错画卧室，后一帧仍走廊', () => {
  const r = riskScan('她在走廊。\n她等着。', [
    frame('P1', 'bedroom', ['girl']),
    frame('P2', 'corridor', ['girl']),
  ]);
  expect(r.filter((x) => x.code === 'SCENE_CONFLICT').map((x) => x.index)).toEqual([0]);
});

it('[S2-03] F2 窗外看车里', () => {
  const t = collectEvidence({ segments: prepareTargetText('他透过车窗看向车里。', []).segments });
  expect(t.points[0]).toMatchObject({ camera: 'outsideVehicle', place: 'vehicle' });
});

it('[S2-04] F18 P126 已上车 P128 接电话', () => {
  expect(s4Codes('她坐上车。\n她靠在车里。', 'car interior')).not.toContain('SCENE_CONFLICT');
  expect(s4Codes('她坐上车。\n她靠在车里。', 'bedroom')).toContain('SCENE_CONFLICT');
});

it('[S2-05] 先前教室，当前已离校，补丁加教室', () => {
  expect(s4Codes('她在教室。\n她离校。', 'classroom')).toContain('SCENE_CONFLICT');
});

it('[S2-06] 桌边面窗，两人隔桌', () => {
  expect(
    s4Codes('室内，桌边两人面窗而坐。', 'indoors, window, street outside', ['girl', 'boy']),
  ).not.toContain('SPACE_JUMP');
});

it('[S3-01] 1girl 1boy 两个女性完整块', () => {
  expect(codes(frame('P1', '1girl, 1boy', ['girl', 'girl']))).toContain('CAST_GENDER');
});

it('[S3-02] 第一视点观察两名或三名完整对象', () => {
  for (const n of [2, 3]) expect(s4View(['甲', '乙', '丙'].slice(0, n))).toContain('pov');
});

it('[S3-03] 观察者已完整入画参与互动', () => {
  expect(s4View(['观察者', '乙'], 'First-person view, observer in frame.')).not.toContain('pov');
});

it('[S3-04] 画外观察者与旁人侧脸', () => {
  expect(s4View(['林雪', '周文'])).toContain('pov');
});

it('[S3-05] F14 P69 一位具名歌手与群体背景', () => {
  expect(codes(frame('P1', '1girl, idol group background', ['girl']))).not.toContain('CAST_COUNT');
});

it('[S3-06] 电话中提及者未到场', () => {
  expect(s4Codes('电话那头是周文。', '1boy, 1girl', ['girl', 'boy'])).toContain('REMOTE_ACTOR');
  expect(s4Codes('林雪周文并肩合影。', '1girl')).toContain('CAST_COUNT');
});

it('[S3-07] 普通车窗玻璃和无镜自我分身', () => {
  expect(codes(frame('P1', 'window glass, human reflection', ['girl']))).toContain('NO_MIRROR');
});

it('[S3-08] 真实镜面映照同一人', () => {
  expect(codes(frame('P1', '1girl, mirror, reflection', ['girl']))).toEqual([]);
});

it('[S8-01] 甲强忍泪水乙微笑', () => {
  expect(s4Codes('林雪强忍泪水，周文微笑。', '2people', ['girl, tearful', 'boy, smile'])).not.toContain(
    'EMOTION_CONFLICT',
  );
});

it('[S8-02] 冷战双方候选通用开心笑', () => {
  expect(s4Codes('他们还在冷战。', '1girl', ['girl, happy smile'])).toContain('EMOTION_CONFLICT');
});

it('[S8-03] 恐惧却强挤笑容', () => {
  expect(s4Codes('林雪害怕却强挤笑容。', '1girl', ['girl, forced smile'])).not.toContain('EMOTION_CONFLICT');
});

it('[S8-04] F9 讽刺冷笑', () => {
  expect(s4Codes('林雪冷笑。', '1girl', ['girl, smirk'])).not.toContain('EMOTION_CONFLICT');
  expect(s4Codes('林雪冷笑。', '1girl', ['girl, happy grin'])).toContain('EMOTION_CONFLICT');
});

it('[S8-05] F6 先发怔后笑', () => {
  const t = collectEvidence({
    actors: ['林雪'],
    segments: prepareTargetText('林雪发怔，随后笑了。', []).segments,
  });
  expect(t.points[0].emotions?.map((e) => [e.beat, e.cue])).toEqual([
    [0, '发怔'],
    [1, '笑了'],
  ]);
});

it('[S8-06] F18 坚定回瞪', () => {
  expect(s4Risks('林雪坚定反瞪周文。', '1girl', ['girl, expressionless'])).toContainEqual(
    expect.objectContaining({ actor: '林雪', code: 'EMOTION_CONFLICT' }),
  );
});

it('[S12-01] 肩扛已完成且躯干肩都清楚，计划只写站在旁边', () => {
  expect(s4Risks('周文把林雪扛在肩上。', 'standing, full body', ['girl', 'boy'])).toContainEqual(
    expect.objectContaining({ code: 'CONTACT_MISSING', level: 2, actor: '周文' }),
  );
});

it('[S12-02] 正要扛起人', () => {
  expect(s4Codes('周文正要把林雪扛起。', 'standing', ['girl', 'boy'])).not.toContain('CONTACT_MISSING');
});

it('[S12-03] 背负与横抱', () => {
  for (const [verb, signal] of [
    ['背起', 'piggyback'],
    ['横抱', 'bridal carry'],
  ]) {
    expect(s4Codes('周文' + verb + '林雪。', 'standing', ['girl', 'boy'])).not.toContain('CONTACT_MISSING');
    expect(s4Codes('周文' + verb + '林雪。', 'standing, full body', ['girl', 'boy'])).toContain(
      'CONTACT_MISSING',
    );
    expect(s4Codes('周文' + verb + '林雪。', 'full body, ' + signal, ['girl', 'boy'])).not.toContain(
      'CONTACT_MISSING',
    );
  }
});

it('[S12-04] 搀扶站立', () => {
  expect(s4Codes('周文搀扶林雪。', 'feet on ground', ['girl', 'boy'])).not.toContain('CONTACT_MISSING');
  expect(s4Codes('周文搀扶林雪。', 'full body, feet on ground', ['girl', 'boy, supporting'])).not.toContain(
    'CONTACT_MISSING',
  );
  expect(s4Codes('周文搀扶林雪。', 'full body, standing apart', ['girl', 'boy'])).toContain(
    'CONTACT_MISSING',
  );
});

it('[S12-05] F17 POV 喂苹果', () => {
  expect(s4Codes('林雪把苹果塞进周文嘴里。', 'pov, fork on plate')).toContain('CONTACT_MISSING');
  expect(s4Codes('林雪把苹果塞进周文嘴里。', 'pov, fork toward viewer')).not.toContain('CONTACT_MISSING');
});

it('[S12-06] F12 局部手挑下巴', () => {
  expect(s4Codes('周文手挑起林雪的下巴。', 'pov, hand under chin')).not.toContain('CONTACT_MISSING');
});

it('[S12-07] 主体肩被遮挡或画外', () => {
  expect(contactVisible('shoulder occluded')).toBe(false);
  expect(s4Codes('周文把林雪扛在肩上。', 'shoulder occluded')).not.toContain('CONTACT_MISSING');
});

it('[S12-08] 同一物体被两个人同时声称独占支撑', () => {
  expect(s4Codes('林雪独自抬着箱子。', 'full body', ['girl, carrying box', 'boy, carrying box'])).toContain(
    'HAND_BUSY',
  );
  expect(
    s4Codes('林雪和周文合力抬着箱子。', 'full body', ['girl, carrying box', 'boy, carrying box']),
  ).not.toContain('HAND_BUSY');
});
