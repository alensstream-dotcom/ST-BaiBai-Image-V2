import { describe, expect, it } from 'vitest';
import {
  analyzeFrameIntent, analyzeSharedTravel, assignPairPositions, collectVisualRequirements, completeVisibleStates, reconcileFraming, selectedSentence,
} from './frameIntent';
import { buildV3SegmentedStory } from './segmenter';

const a = { id: 'A', canonical: '许言雨', tags: ['walking'] };
const b = { id: 'B', canonical: '林清', tags: ['walking', 'background', 'blurred background'] };
const outside = { pov: false, footFocus: false };

describe('逐镜视觉意图', () => {
  it('只查找精确句锚点，拒绝段落、最近位置与部分匹配', () => {
    const story = buildV3SegmentedStory([{ id: 'P2', sourceLine: 3, text: '她系鞋带。她站直。' }]);
    for (const pos of ['P2.2', '[P2.2]', 'p2.2', 'P 2.2', 'P2.2 ']) expect(selectedSentence(pos, story)).toBe('她站直。');
    for (const pos of ['P2', 'P2.20', 'P3.2', 'any P2.2', 'P2.2-3']) expect(selectedSentence(pos, story)).toBeUndefined();
  });

  it('区分衣领、搭档腰身和鞋袜需求，必见槽位绑定到被接触者', () => {
    const chest = collectVisualRequirements('她解开衣领。', '', [a]);
    const waist = collectVisualRequirements(undefined, '', [{ ...a, tags: ["hands on another's waist"] }, b]);
    const foot = collectVisualRequirements('她检查脚踝。', '', [a]);
    expect(reconcileFraming('portrait', chest, outside).framing).toBe('upper body');
    expect(reconcileFraming('upper body', waist, outside)).toMatchObject({
      framing: 'cowboy shot', requiredSlots: [{ actorId: 'B', slots: ['bottom', 'dress'] }],
    });
    expect(reconcileFraming('portrait', foot, outside)).toMatchObject({ framing: 'full body', footFocus: false });
    expect(reconcileFraming('close-up', foot, { pov: true, footFocus: false })).toMatchObject({ framing: 'medium shot', footFocus: true });
    expect(reconcileFraming('wide shot', foot, outside).framing).toBe('wide shot');
  });

  it('普通站立、孤立光脚、对话、否定和假设都不改变裁剪', () => {
    const actors = [{ ...a, tags: ['standing', 'barefoot'] }];
    const requirements = collectVisualRequirements('她说：“我在系鞋带。”她没有检查脚踝。', 'She might tie her laces.', actors);
    expect(requirements).toMatchObject([{ evidence: 'weak', slots: [] }]);
    expect(reconcileFraming('upper body', requirements, { pov: false, footFocus: true })).toMatchObject({
      framing: 'upper body', footFocus: true, requiredSlots: [],
    });
    const stale = collectVisualRequirements(undefined, '', [{ ...a, tags: ['unbuttoned collar', 'lifted skirt'] }]);
    expect(reconcileFraming('portrait', stale, outside).framing).toBe('portrait');
  });

  it('按明确的单句补齐可见动作和领口，二次投影幂等且不修改输入', () => {
    const input = Object.freeze([{ ...a, tags: Object.freeze(['standing']) }]);
    const sentence = '许言雨弯下腰，解开了衣领。';
    const first = completeVisibleStates(sentence, input);
    expect(first[0].tags).toEqual(['standing', 'bending forward', 'unbuttoned collar']);
    expect(completeVisibleStates(sentence, first)).toEqual(first);
    expect(completeVisibleStates('许言雨没有弯下腰。', input)[0].tags).toEqual(['standing']);
    expect(input[0].tags).toEqual(['standing']);
  });

  it('同行以句级方向优先，孤立背景标记清掉且保留环境背景', () => {
    const first = analyzeSharedTravel(['walking together', 'front view'], [a, b], '两人并肩前行，背朝镜头。', false);
    expect(first.scene).toEqual(['walking together', 'from behind']);
    expect(first.actors.map(actor => actor.tags)).toEqual([['walking', 'from behind'], ['walking', 'blurred background', 'from behind']]);
    expect(first.repaired).toEqual(['A', 'B']);
    expect(analyzeSharedTravel(first.scene, first.actors, undefined, false)).toMatchObject({ scene: first.scene, actors: first.actors, repaired: [] });
  });

  it('同行采用明确基底机位，保留真实分层，排除隔窗、告别和尾随', () => {
    const other = { ...b, tags: ['walking', 'from behind', 'background'] };
    const clean = analyzeSharedTravel(['walking together', 'three-quarter view'], [a, other], undefined, false);
    expect(clean.actors[1].tags).toEqual(['walking']);
    for (const scene of [['through the window'], ['saying goodbye'], ['following from afar'], ['foreground left']]) {
      const result = analyzeSharedTravel(['walking together', ...scene], [a, other], undefined, false);
      expect(result.actors[1].tags).toContain('background');
    }
  });

  it('双人补齐互补侧位，稳定顺序补无方位，原有角色数据完整', () => {
    const one = assignPairPositions(['side by side'], [{ ...a, tags: ['at right'] }, b], false);
    expect(one.actors.map(actor => actor.tags.at(-1))).toEqual(['at right', 'on left']);
    const two = assignPairPositions(['side by side'], [a, b], false);
    expect(two.actors.map(actor => [actor.id, actor.tags.at(-1)])).toEqual([['A', 'on left'], ['B', 'on right']]);
    expect(assignPairPositions(['side by side'], two.actors, false).assigned).toEqual([]);
  });

  it('接触、同侧冲突、局部或观察视角都不能自动分开', () => {
    for (const extra of ['holding hands', 'helping undress', 'pov hands', 'close-up', 'security camera']) {
      expect(assignPairPositions(['side by side', extra], [a, b], false).assigned).toEqual([]);
    }
    expect(assignPairPositions(['side by side'], [{ ...a, partial: true }, b], false).assigned).toEqual([]);
    expect(assignPairPositions(['side by side'], [{ ...a, tags: ['on left'] }, { ...b, tags: ['on left'] }], false).assigned).toEqual([]);
    expect(assignPairPositions(['side by side'], [a, b], false, '她们牵着手并肩走。').assigned).toEqual([]);
    expect(assignPairPositions(['side by side'], [a, b], false, undefined, 'They hold hands.').assigned).toEqual([]);
  });

  it('v3.5.5: 远看同行消除单边背影、双人独立对话补左右、局部手触与 scene 下身核心放宽景别并补明示露出态', () => {
    // 远距离公开场牵手散步消除单边 from behind
    const travel = analyzeSharedTravel(
      ['medium shot', 'walking', 'three-quarter view', 'holding hands', 'unaware'],
      [
        { id: 'A', canonical: '女角', tags: ['walking', 'holding hands'], nl: 'Seen from a distance walking together.' },
        { id: 'B', canonical: '男角', tags: ['walking', 'holding hands', 'from behind'] },
      ],
      undefined,
      false,
    );
    expect(travel.actors[1].tags).not.toContain('from behind');

    // 普通双女独立站聊自动补齐互补左右锚点
    const chat = assignPairPositions(
      ['2girls', 'medium shot', 'classroom'],
      [
        { id: 'A', canonical: '女A', tags: ['standing', 'gesturing'] },
        { id: 'B', canonical: '女B', tags: ['standing', 'arms crossed'] },
      ],
      false,
    );
    expect(chat.assigned).toEqual(['A', 'B']);
    expect(chat.actors.map(item => item.tags.at(-1))).toEqual(['on left', 'on right']);

    // partial 观察者手抓臀与 scene 含下身姿势均把 upper body 放宽为 cowboy shot
    const partialGrab = collectVisualRequirements(
      undefined,
      '',
      [
        { id: 'A', canonical: '女A', tags: ['sitting on lap'] },
        { id: 'B', canonical: '男B', tags: ['head out of frame', "both hands on another's ass", 'source#ass grab'], partial: true },
      ],
      ['upper body'],
    );
    expect(reconcileFraming('upper body', partialGrab, outside).framing).toBe('cowboy shot');

    const sceneLower = collectVisualRequirements(undefined, '', [{ id: 'A', canonical: '女A', tags: ['sitting on lap'] }], ['upper body', 'sex from behind']);
    expect(reconcileFraming('upper body', sceneLower, outside).framing).toBe('cowboy shot');

    // 精确选句明确描写弯腰显露时补齐显式可见状态词
    const peek = completeVisibleStates('她站起来弯腰俯身，那一瞬间看到了大半个乳球。', [{ id: 'A', canonical: '女A', tags: ['standing', 'open collar'] }]);
    expect(peek[0].tags).toContain('downblouse');
    expect(peek[0].tags).toContain('cleavage');
  });
});

describe('Upper-body composition guards', () => {
  const subjects = [
    { id: 'A', canonical: 'Mira', tags: ['sitting', 'talking'] },
    { id: 'B', canonical: 'Jo', tags: ['sitting'] },
  ];

  it('assigns both independent subjects and respects a contrary Base.nl or actor slot', () => {
    const scene = ['2girls', 'upper body', 'classroom'];
    const positions = (actors: typeof subjects, nl = '') => assignPairPositions(scene, actors, false, undefined, '', nl)
      .actors.map(actor => actor.tags.at(-1));
    expect(positions(subjects)).toEqual(['on left', 'on right']);
    expect(positions(subjects, 'Mira sits on the right, Jo sits on the left.')).toEqual(['on right', 'on left']);
    expect(positions(subjects, 'On the right sits Mira.')).toEqual(['on right', 'on left']);
    expect(positions(subjects, 'On the right, Mira is sitting.')).toEqual(['on right', 'on left']);
    expect(positions([{ ...subjects[0], tags: ['sitting', 'at right'] }, subjects[1]]))
      .toEqual(['at right', 'on left']);
    expect(assignPairPositions(scene, subjects, false, undefined, '', 'Mira is in the foreground and Jo is in the background.').assigned)
      .toEqual([]);
    expect(assignPairPositions([...scene, 'kissing'], subjects, false).assigned).toEqual([]);
    expect(assignPairPositions(scene, subjects, true).assigned).toEqual([]);
  });

  it('keeps overhead POV upper-body unless the selected prose explicitly shows the lower body', () => {
    const scene = ['from above', 'upper body'];
    const actors = [{ ...a, tags: ['kneeling', "hands on another's thighs"] }];
    const frame = (sentence?: string, motion = actors, action = '') =>
      analyzeFrameIntent(scene, motion, 'upper body', action, sentence, true, false);
    expect(frame().framing).toBe('upper body');
    expect(frame(undefined, actors, 'She lifts her skirt.').framing).toBe('upper body');
    expect(frame('She pulls her skirt up.').framing).toBe('cowboy shot');
    expect(frame('She keeps a hand on his waist.').framing).toBe('upper body');
  });

  it.each(['hand on waist', 'arm around waist', 'arms wrapped around waist', "hands on another's waist"])(
    '%s does not widen a kiss or embrace', support => {
      const actors = [{ ...a, tags: [support] }, b];
      const frame = (extra: string[]) => analyzeFrameIntent(['upper body', 'kissing', ...extra], actors,
        'upper body', '', undefined, false, false).framing;
      expect(frame([])).toBe('upper body');
      expect(frame(['skirt hem'])).toBe('cowboy shot');
    },
  );
});

import { assignObservedPairTextPositions, assignTrioPositions } from './frameIntent';
import { resolveNaiCoords } from '@/backends/nai';

const independent = [{ ...a, tags: ['reading'] }, { ...b, tags: ['seated on chair'] }];
it.each(['wide medium shot', 'long shot'])('独立双人 %s 与监控文字位置', shot => {
  expect(assignPairPositions([shot], independent, false).assigned).toEqual(['A', 'B']);
  const camera = [shot, 'security camera view'];
  expect(assignPairPositions(camera, independent, false).assigned).toEqual([]);
  expect(assignObservedPairTextPositions(camera, independent, false).assigned).toEqual(['A', 'B']);
  expect(assignObservedPairTextPositions([...camera, 'holding hands'], independent, false).assigned).toEqual([]);
  expect(assignObservedPairTextPositions(camera, independent, true).assigned).toEqual([]);
});

it('护裙需要本人腰部，同行修正不传播单边背影', () => {
  const frame = analyzeFrameIntent([], [{ ...a, tags: ['skirt held down'] }], 'upper body', '', undefined, false, false);
  expect(frame.framing).toBe('cowboy shot');
  expect(frame.requiredSlots[0].actorId).toBe('A');
  const pair = [{ ...a, tags: ['walking away'] }, { ...b, tags: [] }];
  const travel = analyzeSharedTravel(['walking', 'holding hands', 'three-quarter view'], pair, undefined, false);
  expect(travel.actors.map(c => c.tags)).toEqual([['walking', 'three-quarter front view'], ['three-quarter front view']]);
  expect(analyzeSharedTravel(['walking', 'holding hands'], pair, undefined, false).actors[1].tags).toEqual([]);
  expect(analyzeSharedTravel(['walking', 'holding hands', 'farewell'], pair, undefined, false).actors).toEqual(pair);
});

it.each(['nai-diffusion-4-5-full', 'nai-diffusion-5-full'])('三人 %s 保持坐标和数组顺序', model => {
  const actors = [...independent, { id: 'C', canonical: '丙', tags: ['standing'] }];
  const coords = (items: typeof actors) => resolveNaiCoords('3girls, full body', '', items.map(c =>
    ({ name: c.id, tag: c.tags.join(', '), nl: '' })), 'landscape', model);
  const result = assignTrioPositions(['full body'], actors, false);
  expect(result.actors.map(c => c.tags.at(-1))).toEqual(['on left', 'in center', 'on right']);
  expect(result.actors.map(c => c.id)).toEqual(['A', 'B', 'C']);
  expect(coords(result.actors)).toEqual(coords(actors));
  const linked = actors.map((c, i) => ({ ...c, tags: [i === 0 ? 'source#holding hands' : i === 2 ? 'target#hands held' : 'standing'] }));
  const paired = assignTrioPositions(['full body'], linked, false);
  expect(paired.assigned).toHaveLength(3);
  expect(coords(paired.actors)).toEqual(coords(linked));
  for (const tags of [['source#holding hands', 'standing', 'standing'], ['on left', 'on left', 'standing'],
    ['mutual#hug', 'mutual#hug', 'standing'], ['source#pat', 'standing', 'target#pat']]) {
    expect(assignTrioPositions(['full body'], actors.map((c, i) => ({ ...c, tags: [tags[i]] })), false).assigned).toEqual([]);
  }
});

it('三人互为同动作才落位，分层、局部和特写退出', () => {
  const actors = ['mutual#high five', 'mutual#high five', 'standing'].map((tag, i) => ({ id: String(i), canonical: String(i), tags: [tag] }));
  expect(assignTrioPositions(['wide shot'], actors, false).assigned).toHaveLength(3);
  for (const cue of ['close-up', 'foreground left', 'pov', 'head out of frame']) {
    expect(assignTrioPositions(['wide shot', cue], actors, false).assigned).toEqual([]);
  }
  expect(assignTrioPositions(['wide shot'], [{ ...actors[0], partial: true }, ...actors.slice(1)], false).assigned).toEqual([]);
});

it.each(['nai-diffusion-4-5-full', 'nai-diffusion-5-full'])('v3.6.3: 三人隔人亲吻/拥抱把互动双方拉邻、旁观者置边且 %s 保持居中坐标', model => {
  const trio = [
    { id: 'A', canonical: '甲', tags: ['leaning forward', 'source#kiss', 'cheek kiss'] },
    { id: 'B', canonical: '乙', tags: ['standing nearby', 'watching'] },
    { id: 'C', canonical: '丙', tags: ['profile', 'target#kiss'] },
  ];
  const res = assignTrioPositions(['2girls', '1boy', 'upper body', 'living room'], trio, false);
  expect(res.assigned).toEqual(['A', 'B', 'C']);
  expect(res.actors.map(x => x.tags.at(-1))).toEqual(['on left', 'on right', 'in center']);
  const coordsBefore = resolveNaiCoords('2girls, 1boy, upper body', '', trio.map(c => ({ name: c.id, tag: c.tags.join(', '), nl: '' })), 'landscape', model);
  const coordsAfter = resolveNaiCoords('2girls, 1boy, upper body', '', res.actors.map(c => ({ name: c.id, tag: c.tags.join(', '), nl: '' })), 'landscape', model);
  expect(coordsBefore.mode).toBe('centered');
  expect(coordsAfter).toEqual(coordsBefore);
});
it.each(['squatting', 'crouching', 'kneeling'])('%s 与站姿同框分配左右，保留接触负例', pose => {
  const pair = [{ ...a, tags: [pose, 'looking down'] }, { ...b, tags: ['standing', 'looking down'] }];
  const scene = ['2girls', 'medium shot'];
  expect(assignPairPositions(scene, pair, false).assigned).toHaveLength(2);
  expect(assignPairPositions(scene, pair, false, '', 'holding hands').assigned).toEqual([]);
  const trio = [...pair, { id: 'C', canonical: 'C', partial: true, tags: ['pov hands'] }];
  const result = analyzeFrameIntent([...scene, 'pov'], trio, 'medium shot', '', '', true, false);
  expect(result.actors[0].tags).toContain('on left');
  expect(result.actors[1].tags).toContain('on right');
  expect(result.actors[2].tags).toEqual(['pov hands']);
});

it.each(['close-up', 'upper body'])('举手发言放宽 %s，排除无关手势', framing => {
  const shot = (action: string) => analyzeFrameIntent(['classroom'], [], framing, action, '', false, false).framing;
  expect(shot('举起手回答')).toBe('medium shot');
  expect(shot('raising hand')).toBe('medium shot');
  for (const cue of ['salute', 'shielding eyes', 'waving', 'covering mouth', 'both arms up', "grabbing another's hand"]) {
    expect(shot('raising hand, ' + cue)).toBe(framing);
  }
});
