import { expect, it } from 'vitest';
import { collectEvidence, profilesAt } from './storyEvidence';
import { previewFloor } from './frameDecision';
import { createDiagnostic, traceDecision } from './consistencyDiagnostic';
import { parseImagePlan } from './protocol';
import { emptyCharFields } from '@/state/charTags';
import cases from './__fixtures__/continuity.json';

const seg = (i: number, text = '她在看书。') => ({ id: 'P' + i, sourceLine: i - 1, text });
const story = (...text: string[]) => collectEvidence({ segments: text.map((s, i) => seg(i + 1, s)) });
const plan = (tag = 'black shoes') =>
  parseImagePlan(
    JSON.stringify({
      images: [
        {
          position: 'P2',
          tag: 'ink, full body, film grain',
          nl: '"She waits."',
          characters: [{ name: '林雪', tag: 'girl, ' + tag }],
        },
      ],
      changes: [],
    }),
    [seg(2)],
    0,
    6,
  );
const tape = () => story('下课了。', '她在看书。');

it('[T01] P2、P10，物理行间隔三空行', () => {
  const t = collectEvidence({ segments: [seg(10), seg(2)] });
  expect(t.points.map((x) => [x.id, x.line])).toEqual([
    ['P2', 1],
    ['P10', 9],
  ]);
});

it('[T02] P1 章名、P2 分隔、P3 夜晚教室', () => {
  expect(
    story('第三章 见面', '------------', '夜晚的教室。')
      .points.filter((p) => p.usable)
      .map((p) => p.id),
  ).toEqual(['P3']);
});

it('[T03] 同 P2 两帧分别为黑鞋、白鞋', () => {
  const p = plan();
  p.images.push(plan('white shoes').images[0]);
  const out = previewFloor(tape(), p);
  expect(out.groups.get('P2')).toEqual([0, 1]);
  expect(out.images[0].characters[0].tag).not.toContain('white shoes');
});

it('[T04] P1 旧档，P3 新增人物，P4 改瞳色', () => {
  const ops = [
    {
      sourceLine: 2,
      op: {
        kind: 'new' as const,
        name: '林雪',
        fields: { ...emptyCharFields(), eyes: 'blue eyes' },
        source: 'ai' as const,
        at: 1,
        reason: '',
        raw: '',
        nl: '',
        desc: '',
      },
    },
    {
      sourceLine: 3,
      op: { kind: 'set' as const, name: '林雪', field: 'eyes' as const, value: 'red eyes', at: 1, reason: '' },
    },
  ];
  expect([1, 2, 3].map((n) => profilesAt([], ops, n)[0]?.fields.eyes)).toEqual([
    undefined,
    'blue eyes',
    'red eyes',
  ]);
});

it('[T05] 将输入 plan、history、segments 递归冻结', () => {
  const p = plan(),
    before = JSON.stringify(p);
  function freeze(o: unknown) {
    if (o && typeof o === 'object') {
      Object.freeze(o);
      Object.values(o).forEach(freeze);
    }
  }
  const t = tape();
  freeze(p);
  freeze(t);
  expect(previewFloor(t, p)).toEqual(previewFloor(t, p));
  expect(JSON.stringify(p)).toBe(before);
});

it('[T06] P2 后附不同 P3 末态和角色', () => {
  const p = plan();
  const a = previewFloor(tape(), p),
    b = previewFloor(story('下课了。', '她在看书。', '次日她换了红裙。'), p);
  expect(a.images[0]).toEqual(b.images[0]);
  expect(a.groups.get('P2')).toEqual(b.groups.get('P2'));
});

it('[T07] 已补的蓝衣再次进入相同预演', () => {
  const p = plan('blue shirt');
  const a = previewFloor(tape(), p);
  expect(previewFloor(tape(), { ...p, images: a.images }).images).toEqual(a.images);
  expect(a.images[0].characters[0].tag.match(/blue shirt/g)).toHaveLength(1);
});

it('[T08] 无关镜头词、权重、英文引号和旧格式', () => {
  const a = previewFloor(tape(), plan('black shoes')).images[0];
  expect(a.tag).toBe('ink, full body, film grain');
  expect(a.nl).toBe('She waits.');
});

it('[T09] 诊断中塞入 URL、长密钥、完整正文和 q', () => {
  const d = createDiagnostic(1, 'auto');
  for (let i = 0; i < 65; i++)
    traceDecision(d, 'scope', 'boundary', 'P1', undefined, {
      secret: 'https://example.invalid',
      q: '正文原句',
      actorIndex: 2,
    } as never);
  expect(d.trace).toHaveLength(48);
  expect(d.overflow?.scope).toBe(17);
  expect(JSON.stringify(d)).not.toMatch(/example|secret|正文原句/);
});

it('[T10] 影子模式同一已录制返回', () => {
  const p = plan(),
    raw = JSON.stringify(p);
  const a = previewFloor(tape(), p);
  a.images[0].characters[0].tag = 'changed';
  expect(JSON.stringify(p)).toBe(raw);
  expect(cases.cases).toHaveLength(8);
  expect(cases.cases[0].floors[0].floor).toBe(15);
});

it('[W01] F11 P113 和我想象中的住处不同', () => {
  const s = story('和我想象中的住处不同，她脱掉外衣。');
  expect(s.mixed).toBe(false);
  expect(s.continuing).toBe(false);
});

it('[W02] F12 P58 曾幻想中的生活，P111 日上三竿接此前夜晚', () => {
  const t = story('她曾幻想中的生活', '夜晚聚餐', '日上三竿');
  expect(t.mixed).toBe(false);
  expect(t.points[2].dayNumber).toBe(1);
});

it('[W03] F13 P36 不像预想中那么安静，P48 看胸牌', () => {
  const s = story('倒是不像他想象中那样安静，她看着胸牌。');
  expect(s.mixed).toBe(false);
  expect(s.continuing).toBe(false);
});

it('[W04] F14 P44 符合想象，P62 收起手机', () => {
  expect(story('符合想象中的她', '收起手机').points.map((x) => x.world)).toEqual(['main', 'main']);
});

it('[W05] F15 P7 想象中，P127 照片里人物下落', () => {
  expect(story('和我想象中的不一样', '照片里人物下落', '他穿着短袖').mixed).toBe(false);
});

it('[W06] F16 P3 找到照片上的人', () => {
  const s = story('她找到了照片上的人的下落，又继续拍摄');
  expect(s.mixed).toBe(false);
  expect(s.continuing).toBe(false);
});

it('[W07] F18 P60 面露回忆神情，仍在教室', () => {
  expect(story('她在教室露出了回忆的神情').points[0]).toMatchObject({ world: 'main', place: 'building' });
});

it('[W08] F20 P31 就算在梦里都没有奢望过', () => {
  const t = story('就算在梦里，他都没有奢望过', ...Array(80).fill('她还在看书。'));
  expect(t.continuing).toBe(false);
  expect(t.points.filter((x) => x.away)).toEqual([]);
});

it('[W09] 她梦见大海，下一楼仍在岸上，随后醒来', () => {
  const a = story('她梦见大海。');
  expect(a.continuing).toBe(true);
  expect(
    collectEvidence({ segments: [seg(1, '岸上'), seg(2, '她醒来')], continuing: a.continuing }).points.map(
      (x) => x.world,
    ),
  ).toEqual(['dream', 'main']);
});

it('[W10] 梦中看旧照，收起相片，随后醒来', () => {
  expect(story('她梦见海', '照片里她穿礼服', '她合上相册', '她醒来').points.map((x) => x.world)).toEqual([
    'dream',
    'photo',
    'dream',
    'main',
  ]);
});

it('[W11] 旧照里她穿礼服，现实收起手机换黑衬衫', () => {
  expect(story('旧照里她穿礼服', '她收起手机，换上黑衬衫。').points.map((x) => [x.world, x.change])).toEqual([
    ['photo', false],
    ['main', true],
  ]);
});

it('[W12] 明确 flashback begins → next day → 回到现实', () => {
  expect(story('flashback begins', 'next day', '回到现实').points[2]).toMatchObject({
    dayNumber: 0,
    world: 'main',
  });
});

it('[W13] 单帧 world=nonreal 同 P 另有现实帧', () => {
  const p = plan();
  p.images[0].world = 'nonreal';
  p.images.push(plan('red shirt').images[0]);
  const a = previewFloor(tape(), p);
  expect(a.images.map((x) => x.world)).toEqual(['nonreal', undefined]);
  expect(tape().continuing).toBe(false);
});

it('[W14] 整楼明确 nonreal 带 new、wear、condition', () => {
  const a = collectEvidence({
    segments: [seg(1)],
    events: [
      { op: 'world', p: 'P1', value: 'memory' },
      { op: 'scene', p: 'P1', value: 'next day' },
    ],
  });
  expect(a.points[0]).toMatchObject({ away: true, day: false });
});

it('[W15] “准备进门”“差点走出教室”', () => {
  expect(story('她在门口', '她准备进门', '她差点走出教室').points.map((x) => x.place)).toEqual([
    'threshold',
    'threshold',
    'threshold',
  ]);
});

it('[W16] F14 P26 待机室外面且仍在走廊', () => {
  expect(story('在待机室外面的走廊').points[0].place).toBe('building');
});

it('[W17] F18 P126 坐上车，P128 靠在车里', () => {
  expect(story('坐上车', '她靠在车里', '她看着窗外').points[2]).toMatchObject({ place: 'vehicle', placeAt: 'P2' });
});

it('[W18] F18 P120 不希望见到某人出现于校园', () => {
  expect(story('你最不希望见到黑社会出现于校园').points[0].publicScene).toBe(false);
});

it('[W19] F19 P95 首次日本巡回将于本月启动', () => {
  expect(story('乐团首次日本巡回将于本月启动', '首次日本巡回').points.every((x) => !x.day)).toBe(true);
});

it('[W20] F19 P105 已经一个多星期过去了', () => {
  expect(story('她坐着', '已经一个多星期过去了').points.map((x) => x.dayNumber)).toEqual([0, 1]);
});

it('[W21] F17 P3 住了一晚，P4 早餐', () => {
  expect(story('住了一晚', '早餐').points.map((x) => x.dayNumber)).toEqual([1, 1]);
});

it('[W22] 过了三天仍穿昨天那件外套', () => {
  expect(story('过了三天仍穿昨天那件外套').points[0]).toMatchObject({ keepOutfit: true, dayNumber: 1 });
});

it('[W23] 洞穿了肩膀、穿了过去、换了任何人、换了新村派', () => {
  for (const s of ['洞穿了肩膀', '穿了过去', '换了任何人', '换了新村派'])
    expect(story(s).points[0].change).toBe(false);
});

it('[W24] 从夜雨走入有灯的房间', () => {
  expect(story('外面下着夜雨', '她进门，室内开灯').points[1]).toMatchObject({
    light: 'night',
    weather: 'rain',
    place: 'building',
  });
});

it('[W25] 纯对白和新闻引用明天，不含时间推进', () => {
  expect(story('深夜', '“次日清晨到公司。”', '《明天新闻》').points[2]).toMatchObject({
    light: 'night',
    dayNumber: 0,
    publicScene: false,
  });
});

import { parseStoryEvents } from './protocol';
import { atPoint } from './storyEvidence';
import { reconcileWardrobe } from './wardrobePlan';
import { parseOutfit } from './wardrobeLayers';
const cast = ['林雪', '周文', '小陈'];
const players = cast.map((name, i) => ({
  name,
  aliases: i ? ['小明'] : ['阿雪', '小明'],
  source: 'manual' as const,
  fields: emptyCharFields(),
  history: [],
  raw: '',
  nl: '',
  desc: '',
}));
function play(raw: unknown, lines = ['林雪站在门口。', '林雪擦掉泪痕。']) {
  const segments = lines.map((s, i) => seg(i + 1, s));
  const events = parseStoryEvents(raw, segments);
  const evidence = collectEvidence({ segments, events, profiles: players });
  const delta = reconcileWardrobe({
    history: {
      entries: [
        {
          name: '林雪',
          source: 'floor',
          floor: 1,
          outfit: 'white shirt',
          state: parseOutfit('white shirt, black coat'),
        },
      ],
      continuing: false,
    },
    profiles: players,
    plan: { images: [], changes: [], events },
    segments,
    swipe: 0,
    tape: evidence,
  });
  return { evidence, events, states: delta?.states, props: atPoint(evidence, 'P' + lines.length).props };
}
const give = { op: 'handoff', who: '林雪', to: '周文', what: 'umbrella', p: 'P1' };
const seven = [
  give,
  { ...give, op: 'wear', what: 'red shirt' },
  { ...give, op: 'takeOff', what: 'shoes' },
  { ...give, op: 'break', what: 'camera' },
  { ...give, op: 'condition', what: 'top', value: 'wet' },
  { p: 'P1', op: 'scene', what: 'office' },
  { p: 'P2', op: 'world', what: 'real' },
];
it('[E01] events 缺失、空数组、null、字符串、对象', () => {
  for (const raw of [null, undefined, '', {}, []]) expect(play(raw)).toEqual(play([]));
});

it('[E02] P 越界、小数、空串、伪引、超长、嵌套标签', () => {
  const raw = [
    give,
    ...['P0', 'P2.2', ''].map((p) => ({ ...give, p })),
    ...['伪引', 'x'.repeat(100), '<tag>'].map((q) => ({ ...give, q })),
    seven[1],
  ];
  const p = plan();
  const result = parseImagePlan(JSON.stringify({ ...p, events: raw }), [seg(1), seg(2)], 0, 6);
  expect(result.images).toHaveLength(1);
  expect(result.events).toHaveLength(2);
});

it('[E03] 乱序、重复、未知 op，超过 128 行或 32 条有效', () => {
  const run = play([seven[6], give, give, { ...give, op: 'bad' }, ...Array(130).fill(give)]);
  expect(run.events).toHaveLength(32);
  expect(run.evidence.points.flatMap((p) => p.events.map((e) => e.p))).toEqual(['P1', 'P2']);
  expect(play([...Array(128).fill(null), give]).events).toEqual([]);
});

it('[E04] wear 已绑定别名，takeOff 鞋，无图', () => {
  const s = play([{ ...seven[1], who: '阿雪' }, seven[2]]).states!;
  expect(s.林雪.layers.top?.tags).toContain('red shirt');
  expect(s.林雪.layers.footwear?.state).toBe('cleared');
  expect(s.周文).toBeUndefined();
});

it('[E05] handoff 唯一雨伞，甲递给乙', () => {
  expect(play([give]).props).toEqual([{ p: 'P1', item: 'umbrella', owner: '周文', status: 'held' }]);
});

it('[E06] handoff 外套给乙，乙没有穿', () => {
  const r = play([{ ...give, what: 'black coat' }]);
  expect(r.props[0].owner).toBe('周文');
  expect(r.states?.林雪.layers.outer?.state).toBe('cleared');
  expect(r.states?.周文).toBeUndefined();
});

it('[E07] break 相机，后续写 intact camera', () => {
  const r = play([seven[3]]);
  expect(r.props[0].status).toBe('broken');
  expect(r.states?.林雪.layers.outer).toBeUndefined();
});

it('[E08] condition top wet 和 tearTrail 后擦泪', () => {
  const r = play([seven[4], { ...seven[4], what: 'bottom' }, { ...seven[4], what: 'tearTrail', value: '' }])
    .states!.林雪;
  expect(r.layers.top?.conditions.wet).toBeTruthy();
  expect(r.conditions.tearTrail).toBeNull();
  expect(r.layers.bottom).toBeUndefined();
});

it('[E09] scene 次日和 world 梦境嵌套', () => {
  expect(
    play(
      [{ op: 'scene', p: 'P2', value: '次日' }],
      ['她梦见夜雨。', '次日。', '她醒来。', '次日。'],
    ).evidence.points.map((p) => p.day),
  ).toEqual([false, false, false, true]);
});

it('[E10] q 命中原文但句中明确“没有交给乙”', () => {
  expect(play([{ ...give, q: '交给周文' }], ['林雪没有交给周文雨伞。']).props).toEqual([]);
});

it('[E11] 无 q、无冲突且字段可识别的七类旧事件', () => {
  expect(play(seven).evidence.points.flatMap((p) => p.events)).toHaveLength(7);
});

it('[E12] 同段冲突事件、同人交给自己、别名歧义', () => {
  for (const rows of [[give, { ...give, to: '小陈' }], [{ ...give, to: '阿雪' }], [{ ...give, who: '小明' }]])
    expect(play(rows).props).toEqual([]);
});

it('[E13] phase 为刚要、差点、悬停、已结束', () => {
  for (const token of ['刚要', '差点', '悬停'])
    expect(play([give], ['林雪' + token + '交给周文雨伞']).props).toEqual([]);
  expect(story('松开握拳，动作结束。').points[0].motion?.phase).toBe('ended');
});
