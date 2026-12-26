import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { requestFloorTags } from './runner';
import { clearAutoGenerateFlags, consumeAutoGenerate } from '@/floor/autoGenerate';
import { beginLlm, records, resetHistory, type LlmRecord } from '@/state/history';
import { parseImageTags, parseImageTagContent } from '@/st/imageTagRegex';
import { charTagsBeforeFloor, emptyCharFields, hydrateCharTags, setGlobalCharTagSource } from '@/state/charTags';
import { BBI_WARDROBE_EXTRA_KEY, readWardrobeFloorDelta, wardrobeHistory } from './wardrobe';

const { ask, build, config } = vi.hoisted(() => ({
  ask: vi.fn<(input: Array<{ role: string; content: string }>) => Promise<string>>(),
  build: vi.fn(async (..._args: unknown[]) => []),
  config: {
    enabled: true,
    retryCount: 0,
    minImages: 0,
    maxImages: 6,
    groundingVerify: false,
    autoGenerate: true,
    builtinVisualLibrary: false,
    prompts: {},
  },
}));
vi.mock('@/api/client', () => ({
  requestViaMainApi: async (
    input: Array<{ role: string; content: string }>,
    options: {
      validate?: (text: string) => void;
      source: string;
      onHistoryId?: (id: number) => void;
    },
  ) => {
    options.onHistoryId?.(
      beginLlm({ source: options.source, messages: [], channelName: 'private', model: '', stream: false }),
    );
    const text = await ask(input); // 模拟不支持 abort 的渠道，响应仍可迟到。
    options.validate?.(text);
    return text;
  },
  requestViaPreset: vi.fn(),
  requestCompletion: vi.fn(),
}));
vi.mock('@/autoTag/prompt', () => ({
  autoTagProfile: () => ({ comic: false, naiCharPrompts: true, nl: true, lockedSize: null }),
  buildAutoTagMessages: build,
  buildPresetWorldInfoScanPrompts: () => [],
}));
vi.mock('@/autoTag/presetMode', () => ({ resolveTagGenSelection: () => ({ mode: 'independent' }) }));
vi.mock('@/state/settings', () => ({
  settings: { enabled: true, autoTag: config, excludes: { customStripTags: [] } },
  getTagGenChannel: () => null,
  isCurrentChatExcluded: () => false,
  DEFAULT_JAILBREAK_PROMPT: '',
}));

import suite from './__fixtures__/continuity.json';
import { prepareTargetText } from './clean';
import { lintAndFixFrame, parseImagePlan } from './protocol';
import { atPoint, collectEvidence, turningPoints } from './storyEvidence';
import {
  chooseVerification,
  continuityPolicy,
  deadlineMs,
  previewFloor,
  vetFixes,
  withDeadline,
} from './frameDecision';
import { buildGroundingVerifyMessages, evidenceWindow } from './groundingVerifier';
import { lintStoryConsistency } from './storyConsistencyLint';
import { materialize } from './wardrobePlan';

const initial = continuityPolicy.mode;
const message = (mes: string) => ({
  name: 'Narrator',
  mes,
  swipes: [mes],
  swipe_id: 0,
  is_system: false,
  is_user: false,
  extra: {} as Record<string, unknown>,
});
const profiles = suite.profiles.map(({ name, aliases, hair, eyes }) => ({
  name,
  aliases,
  fields: { ...emptyCharFields(), hair, eyes },
  nl: '',
  desc: '',
  history: [],
  raw: '',
  source: 'manual' as const,
}));
const fixture = (id: string) => structuredClone(suite.cases.find((c) => c.id === id)!);
type Sample = ReturnType<typeof fixture>;
beforeEach(() => {
  continuityPolicy.mode = 'enforced';
  config.groundingVerify = true;
  vi.spyOn(Date, 'now').mockReturnValue(1728000000000);
  vi.spyOn(Math, 'random').mockReturnValue(0.35);
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.stubGlobal('document', { querySelector: () => null });
  vi.stubGlobal('toastr', { warning: vi.fn(), success: vi.fn(), error: vi.fn(), info: vi.fn() });
  setGlobalCharTagSource(() => profiles);
});
afterEach(() => {
  continuityPolicy.mode = initial;
  continuityPolicy.deadlineExperiment = false;
  resetHistory();
  clearAutoGenerateFlags();
  setGlobalCharTagSource(() => []);
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function opening(sample: Sample) {
  const m = message('场景开始。');
  m.extra[BBI_WARDROBE_EXTRA_KEY] = { v: 1, swipe: 0, entries: sample.opening };
  return [m];
}
function timeline(sample: Sample) {
  const chat = opening(sample);
  return sample.floors.map((f) => {
    const segments = f.story.map(({ p, text }) => ({ id: p, sourceLine: Number(p.slice(1)) - 1, text }));
    const history = wardrobeHistory(chat, chat.length, null, profiles);
    const tape = collectEvidence({
      segments,
      profiles,
      continuing: history.continuing,
      opening: history.opening,
      events: parseImagePlan(JSON.stringify(f.plan), segments, 0, 6).events,
    });
    const plan = parseImagePlan(JSON.stringify(f.plan), segments, 0, 6);
    const wardrobe = { history, profiles, segments, swipe: 0 };
    const shown = previewFloor(tape, plan, { profiles, wardrobe });
    const lint = lintStoryConsistency({
      segments,
      history,
      tape,
      plan: { ...plan, images: shown.images },
      profiles,
    });
    const group = chooseVerification(shown.images, lint.risks);
    const cutoff = sample.expect.forceCutoffForUnitTest?.split('/')[1] ?? group.position;
    const allowed = new Set(cutoff ? shown.groups.get(cutoff) : []);
    const messages = cutoff
      ? buildGroundingVerifyMessages({
          segments,
          tape,
          cutoff,
          allowedIndices: allowed,
          images: shown.images,
          nlOn: true,
          lockedSize: null,
          lintHints: lint.lintHints,
        })
      : [];
    const fixes = vetFixes(
      tape,
      plan.images,
      shown.images,
      JSON.stringify(allowed.size ? f.verifier : {}),
      allowed,
    );
    const view = fixes.appliedCount
      ? previewFloor(
          tape,
          { ...plan, images: fixes.images },
          { profiles, wardrobe: { ...wardrobe, original: plan.images } },
        )
      : shown;
    const m = message(segments.map((s) => s.text).join('\n'));
    const delta = materialize(view.delta, tape, m.mes, 0, false);
    if (delta) m.extra[BBI_WARDROBE_EXTRA_KEY] = delta;
    chat.push(m);
    const end = wardrobeHistory(chat, chat.length, null, profiles);
    for (const [position, words] of Object.entries(sample.expect.include ?? {})) {
      if (!position.startsWith(f.floor + '/')) continue;
      const tags = JSON.stringify(view.images.filter((i) => i.position === position.split('/')[1]));
      for (const w of words ?? []) expect(tags, position).toContain(w);
    }
    for (const [position, words] of Object.entries(sample.expect.exclude ?? {})) {
      if (!position.startsWith(f.floor + '/')) continue;
      const tags = JSON.stringify(view.images.filter((i) => i.position === position.split('/')[1]));
      for (const w of words ?? []) expect(tags, position).not.toContain(w);
    }
    for (const word of sample.expect.noFloorSummaryAtom ?? [])
      expect(JSON.stringify(delta?.entries ?? {})).not.toContain(word);
    for (const word of sample.expect.requestExcludes ?? []) expect(JSON.stringify(messages)).not.toContain(word);
    return { tape, plan, history, view, end, delta, group, messages, fixes, lint };
  });
}

/** Host simulation uses dense physical lines. No production chat or transport is opened. */
async function throughRunner(sample: Sample, timeout = false) {
  const chat = opening(sample);
  const ctx = {
    chat,
    chatMetadata: {},
    getCurrentChatId: () => sample.id,
    name1: 'guest',
    saveChat: vi.fn(async () => {}),
    eventTypes: { MESSAGE_EDITED: 'edited', MESSAGE_UPDATED: 'updated' },
    eventSource: { emit: vi.fn() },
  };
  vi.stubGlobal('window', { SillyTavern: { getContext: () => ctx } });
  hydrateCharTags();
  clearAutoGenerateFlags();
  const runs = [];
  for (const f of sample.floors) {
    const lines = Array<string>(Math.max(...f.story.map((s) => Number(s.p.slice(1))))).fill('……。');
    for (const s of f.story) lines[Number(s.p.slice(1)) - 1] = s.text;
    const m = message(lines.join('\n'));
    while (chat.length < f.floor) chat.push(message('……。'));
    chat.push(m);
    const segments = prepareTargetText(m.mes, []).segments;
    for (const s of f.story) expect(segments[Number(s.p.slice(1)) - 1]).toMatchObject({ id: s.p, text: s.text });
    ask.mockReset();
    resetHistory();
    ask.mockResolvedValueOnce(JSON.stringify(f.plan));
    if (timeout) ask.mockRejectedValueOnce(new DOMException('timeout', 'TimeoutError'));
    else ask.mockResolvedValueOnce(JSON.stringify(f.verifier));
    await requestFloorTags(f.floor);
    const report = (records[0] as LlmRecord).diagnostic!;
    expect(report.calls.planning).toBe(1);
    expect(report.calls.verification).toBeLessThanOrEqual(1);
    expect(report.calls.total).toBe(ask.mock.calls.length);
    const images = parseImageTags(m.mes).map(parseImageTagContent);
    expect(images, sample.id + '/' + f.floor).toHaveLength(f.plan.images.length);
    for (const [i, image] of images.entries()) {
      expect(consumeAutoGenerate(sample.id, f.floor, 0, i)).toBe('auto');
      if (!report.reasons.some((r) => r.index === i && r.nl === 'synced'))
        expect(image.nl ?? '').toBe(f.plan.images[i].nl);
    }
    expect(consumeAutoGenerate(sample.id, f.floor, 0, images.length)).toBeNull();
    const end = wardrobeHistory(chat, chat.length, null, profiles);
    const delta = readWardrobeFloorDelta(m);
    if (delta) {
      for (const name of Object.keys(delta.states ?? {})) {
        expect(delta.entries[name] ?? '').toBe(end.entries.find((e) => e.name === name)?.outfit ?? '');
        expect(end.entries.find((e) => e.name === name)?.floor).toBe(f.floor);
      }
    }
    const sent = JSON.stringify(ask.mock.calls[1] ?? []);
    runs.push({ report, images, delta, end, sent, chat });
  }
  return runs;
}

function evaluateVariants() {
  const examples = [
    [
      '她梦见小巷尽头。',
      '我梦到冬天的海。',
      '他做了个梦。',
      '她进入梦境。',
      '记忆里全是雪。',
      '她陷入回忆。',
      '闪回开始。',
      '旧照里她笑着。',
      '手机照片中，他站在窗边。',
      '脑海中浮现他的侧脸。',
    ],
    [
      '第二天中午。',
      '翌日她走进来。',
      '三星期以后。',
      '隔天雨停。',
      '第六天他走了。',
      '一夜过去了。',
      '两天后她回来。',
      '他住了一晚。',
      '五周过去了。',
      '次晨人群散去。',
    ],
    [
      '林雪穿上黑衬衫。',
      '他换上白上衣。',
      '周远脱掉鞋。',
      '她换好一套。',
      '他摘下帽子。',
      '她穿着礼服。',
      '他脱下风衣。',
      '林雪身穿长裙。',
      '周远穿好西装。',
      '她卷起袖子。',
    ],
  ];
  const negatives = [
    '假如她梦到的是我。',
    '好像进入梦境一样。',
    '即使在梦里也不敢。',
    '镜头给了她回忆的表情。',
    '那与想象中的不同。',
    '我在找照片里的人。',
    '相册里的旧友没来。',
    '我们谈起一场梦。',
    '就算在梦里也没敢想。',
    '他想象中的城市很安静。',
    '她首次日本演出。',
    '他说“明天是第二天”。',
    '如果次日下雨。',
    '小说名叫《隔天再来》。',
    '预告写着三天后。',
    '他打算多住一晚。',
    '两天前，她来过。',
    '她望着日历。',
    '要是隔天还没来。',
    '她计划第二天离开。',
    '还没穿上鞋。',
    '她准备换好衣服。',
    '他没有摘下帽子。',
    '她即将穿上裙子。',
    '他拒绝换上西装。',
    '他正在读《穿上大衣》。',
    '她差点脱掉外套。',
    '她握着上衣。',
    '他在看衣服。',
    '正要戴上围巾。',
  ];
  const classify = (text: string) => {
    const p = collectEvidence({ segments: prepareTargetText(text, []).segments }).points[0];
    return [p.away, p.day, p.change];
  };
  const hits = examples.reduce((n, group, j) => n + group.filter((s) => classify(s)[j]).length, 0);
  const errors = negatives.filter((s) => classify(s).some(Boolean));
  expect(hits).toBeGreaterThanOrEqual(28);
  expect(errors.length).toBeLessThanOrEqual(1);
  expect(negatives.filter((s) => classify(s)[0])).toEqual([]);
  let low = 0;
  for (let i = 0; i < 20; i++) {
    const segments = prepareTargetText(
      ['林雪在等人。', '她抬头看书。', '她向窗外看。', '林雪点头。'][i % 4],
      [],
    ).segments;
    const plan = parseImagePlan(
      JSON.stringify({
        images: [
          {
            position: 'P1',
            tag: [
              '1girl, upper body',
              '1girl, sitting',
              '1girl, portrait',
              '1girl, standing',
              '1girl, looking away',
            ][Math.floor(i / 4)],
            characters: [{ name: '林雪', tag: 'girl' }],
          },
        ],
      }),
      segments,
      0,
      6,
    );
    const scan = lintStoryConsistency({ segments, plan, tape: collectEvidence({ segments }) });
    if (chooseVerification(plan.images, scan.risks).path === 'L0') low++;
  }
  expect(low).toBeGreaterThanOrEqual(18);
  console.log('transfer recall, false positives, low risk', hits, errors.length, low);
}
async function benchmark() {
  const actors = Array.from({ length: 32 }, (_, i) => ({
    ...profiles[0],
    name: '角色' + String(i).padStart(2, '0'),
    aliases: [],
  }));
  const stat = (a: number[]) => {
    a.sort((x, y) => x - y);
    return [a[Math.floor(a.length / 2)], a[Math.ceil(a.length * 0.95) - 1], a.at(-1)].map((n) =>
      Number(n!.toFixed(2)),
    );
  };
  const chat = Array.from({ length: 300 }, () => message('林雪在教室里。'));
  const replayTimes = [];
  for (let i = 0; i < 20; i++) {
    const t = performance.now();
    wardrobeHistory(chat, chat.length, null, profiles);
    replayTimes.push(performance.now() - t);
  }
  console.log('replay 300', stat(replayTimes));
  for (const count of [200, 2000]) {
    const segments = Array.from({ length: count }, (_, i) => ({
      text: i % 32 === 0 ? '角色00已经坐上车。' : i % 37 === 0 ? '角色00突然转身离开。' : '角色00点了点头。',
      id: 'P' + (i + 1),
      sourceLine: i,
    }));
    const plan = parseImagePlan(
      JSON.stringify({
        images: Array.from({ length: 6 }, (_, i) => ({
          position: 'P' + (count - 5 + i),
          tag: '1girl, full body',
          characters: [{ name: '角色00', tag: 'girl' }],
        })),
        changes: [],
      }),
      segments,
      0,
      6,
    );
    const times: number[] = [],
      verification: number[] = [],
      planning: number[] = [];
    for (let i = -5; i < 50; i++) {
      const start = performance.now();
      const tape = collectEvidence({ segments, profiles: actors });
      const view = previewFloor(tape, plan, {
        profiles: actors,
        wardrobe: { history: { entries: [], continuing: false }, segments, profiles: actors, swipe: 0 },
      });
      const risk = lintStoryConsistency({
        tape,
        segments,
        plan: { ...plan, images: view.images },
        profiles: actors,
      });
      chooseVerification(view.images, risk.risks);
      const w = evidenceWindow(segments, 'P' + count, tape);
      const bytes = new TextEncoder().encode(
        '可画转折（仅供选段，保持配额）' + turningPoints(segments).join('、') + '\n',
      ).length;
      if (i >= 0) {
        times.push(performance.now() - start);
        verification.push(w.addedBytes);
        planning.push(bytes);
      }
    }
    expect(Math.max(...verification)).toBeLessThanOrEqual(1440);
    expect(Math.max(...planning)).toBeLessThanOrEqual(480);
    console.log('local ms and bytes', count, stat(times), stat(planning), stat(verification));
  }
}
it('[X01] 旧 F7 → F10 → F11 → F12 → F17 → F18', async () => {
  const d = fixture('D03');
  const [first, last] = timeline(d);
  expect(first.delta?.entries.林雪).toContain('brown boots');
  expect(last.end.entries[0].outfit).toContain('beige sweater');
  expect(last.end.entries[0].outfit).toContain('light blue jeans');
  const forced = fixture('D03');
  forced.floors[0].story.splice(1, 0, { p: 'P120', text: '林雪脱下靴子。' });
  expect(timeline(forced)[0].end.entries[0].state.layers.footwear?.state).toBe('cleared');
  const runs = await throughRunner(d, true);
  expect(runs.at(-1)!.end.entries[0].outfit).not.toMatch(/nude/);
  const dream = fixture('D07');
  const [, awake] = timeline(dream);
  expect(awake.tape.points.map((p) => p.world)).toEqual(['dream', 'photo', 'dream', 'main']);
  expect(awake.end.entries[0].outfit).toBe('black shirt, black skirt');
  await throughRunner(dream);
  const old = opening(d);
  old.push(message('她还是在摄影棚里。'), message('她回到现实。'));
  expect(wardrobeHistory(old, 3, null, profiles).entries[0].outfit).toContain('grey skirt');
});

it('[X02] F13 P118 → F14 P30/P44 → F15 P143 → F16 聚餐', async () => {
  const d = fixture('D06');
  const [a] = timeline(d);
  expect(a.fixes.appliedCount).toBe(1);
  expect(a.view.images[0].nl).toContain('slumped');
  expect(a.group.path).toBe('L2');
  const [r] = await throughRunner(d);
  expect(r.images[0].nl).toContain('slumped');
  expect(r.sent).not.toContain('FUTURE_SENTINEL');
  const look = fixture('D05');
  timeline(look);
  const [, b] = await throughRunner(look);
  expect(b.images[0].characters[0].tag).toContain('blonde hair');
  expect(b.images[1].characters[0].tag).toContain('dark blue hair');
  expect(charTagsBeforeFloor(17)[0].fields.hair).toBe('dark blue hair');
  const actors = [
    { name: '林雪', tag: 'girl, target#grabbing', nl: '' },
    { name: '周远', tag: 'boy, source#grabbing', nl: '' },
  ];
  const visual = lintAndFixFrame('pov, 1girl, 1boy', 'First-person eye-level view.', actors, 'portrait');
  expect(visual.tag).toContain('pov');
  const segments = prepareTargetText('林雪紧紧握住周远的手。', []).segments;
  expect(
    lintStoryConsistency({
      tape: collectEvidence({ profiles, segments }),
      profiles,
      segments,
      plan: { changes: [], images: [{ ...visual, sourceLine: 0, negative: '', position: 'P1' }] },
    }).risks.map((x) => x.code),
  ).toContain('ACTION_REVERSED');
});

it('[X03] F15 P7/P58/P127/P134 与 F18 P4/P88 并测', async () => {
  for (const id of ['D01', 'D02']) {
    const d = fixture(id);
    const [a] = timeline(d);
    expect(a.tape.mixed).toBe(false);
    const [b] = await throughRunner(d);
    expect(b.images[0].characters[0].tag).not.toMatch(/rolled-up/);
    expect(b.images[0].characters[0].tag).toContain(
      id === 'D01' ? 'short-sleeve' : 'white collared long-sleeve shirt',
    );
  }
});

it('[X04] F18 P88/P131，返回看似合法的车变房补丁', async () => {
  const d = fixture('D02');
  const [a] = timeline(d);
  expect(a.fixes.rejected).toEqual([2]);
  expect(a.view.images[2].nl).toBe('She looks out of the car window.');
  expect(JSON.stringify(a.messages)).toMatch(/P126|P128/);
  expect(a.view.images[0].characters[0].name).toBe('周远');
  const [r] = await throughRunner(d);
  expect(r.images[2].tag).toContain('car interior');
  expect(r.sent).not.toContain('FUTURE_SENTINEL');
});

it('[X05] F19 P95/P105 → F20 P29/P31/P42/P81/P110 → 模拟新楼', async () => {
  const d = fixture('D04');
  const [a, b, c] = timeline(d);
  expect(a.tape.points.filter((p) => p.day).map((p) => p.id)).toEqual(['P105']);
  expect(b.tape.mixed).toBe(false);
  expect(b.tape.continuing).toBe(false);
  expect(b.lint.lintHints.map((h) => h.code)).not.toContain('SHARED_ITEM');
  for (const w of d.expect.openingIncludesAt21!)
    expect(c.history.entries.map((e) => e.outfit).join(' ')).toContain(w);
  const runs = await throughRunner(d);
  const end = runs.at(-1)!.end;
  expect(end.continuing).toBe(false);
  expect(end.entries.find((e) => e.name === '周远')!.state.conditions.dust).toBeUndefined();
  expect(end.entries.find((e) => e.name === '林雪')!.outfit).toContain('brown loafers');
});

it('[X06] 一批以无 events、坏行、合法事件分别输入', async () => {
  for (const events of [
    undefined,
    [],
    [null, { op: 'invalid' }],
    (fixture('D08').floors[0].plan as { events?: unknown[] }).events,
  ]) {
    const d = fixture('D08');
    Object.assign(d.floors[0].plan, { events });
    const [a] = timeline(d);
    expect(atPoint(a.tape, 'P2').props[0].owner).toBe('周远');
    expect(atPoint(a.tape, 'P3').props[0].owner).toBe('林雪');
    const [b] = await throughRunner(d);
    expect(b.report.calls.total).toBe(1);
    expect(b.end.opening?.props[0].owner).toBe('林雪');
  }
  evaluateVariants();
});

it('[X07] 克隆输入只改截止点后的句子及插入哨兵', async () => {
  const d = fixture('D06'),
    copy = fixture('D06');
  const f = copy.floors[0];
  f.story.at(-1)!.text = 'FUTURE_KEY 林雪醒来。';
  Object.assign(f.plan, {
    events: [{ p: 'P32', op: 'scene', value: 'FUTURE_EVENT' }],
    wardrobe: { 周远: 'FUTURE_DRESS' },
    changes: [
      { field: 'new', name: 'FUTURE_PERSON', position: 'P32', nl: 'FUTURE_PROFILE', fields: { hair: 'red hair' } },
    ],
  });
  const a = timeline(d)[0],
    b = timeline(copy)[0];
  expect(a.messages).toEqual(b.messages);
  expect(a.group).toEqual(b.group);
  const [x] = await throughRunner(d);
  const [y] = await throughRunner(copy);
  expect(x.sent).toBe(y.sent);
  expect(y.sent).not.toContain('FUTURE_');
});

it('[X08] 镜头裁切与显式脱除组合，切 swipe 再删楼', async () => {
  const d = fixture('D03');
  const [r] = await throughRunner(d);
  const chat = r.chat.slice(0, 13);
  const old = JSON.stringify(chat);
  chat[12].swipe_id = 1;
  expect(wardrobeHistory(chat, 13, null, profiles).entries[0].outfit).toBe('grey skirt, brown boots');
  chat[12].swipe_id = 0;
  expect(JSON.stringify(chat)).toBe(old);
  chat.pop();
  expect(wardrobeHistory(chat, 12, null, profiles).entries[0].floor).toBe(0);
  const mask = fixture('D03');
  mask.floors[0].plan.images[0].tag = 'head out of frame, hands only';
  mask.floors[0].plan.images[0].characters[0].tag = 'girl, boots removed';
  expect(timeline(mask)[0].view.images[0].characters[0].tag).not.toMatch(/brown boots|dark blue hair/);
});

it('[X09] 旧引擎关闭新路径，读新版 v1 后重试', async () => {
  const d = fixture('D05');
  const a = await throughRunner(d);
  continuityPolicy.mode = 'legacy';
  const b = await throughRunner(d);
  expect(wardrobeHistory(a[0].chat, 16, null, profiles).opening?.facts[0].value).toBe('blonde hair');
  expect(b[0].delta?.v).toBe(1);
  expect(b[0].delta?.evidence).toBeUndefined();
  expect(a[0].images[0].characters[0].tag).toContain('blonde hair');
  expect(b[0].images[0].characters[0].tag).toContain('dark blue hair');
  continuityPolicy.mode = 'enforced';
  await benchmark();
}, 30000);

it('[X10] 短超时开关 A/B 对照，模拟 10 次核验时间', async () => {
  vi.useFakeTimers();
  const results = [];
  for (const short of [false, true]) {
    continuityPolicy.deadlineExperiment = short;
    const stats = { short, completed: 0, applied: 0, bad: 0, timeouts: 0, wait: 0 };
    for (const [i, ms] of [108, 71, 205, 24, 10, 190, 95, 204, 60, 12].entries()) {
      const duration = ms * 1000,
        limit = deadlineMs(i === 7 ? 'L1' : 'L2');
      const promise = withDeadline(
        new AbortController().signal,
        limit,
        () => new Promise<number>((resolve) => setTimeout(() => resolve(i), duration)),
      ).then(
        () => true,
        () => false,
      );
      await vi.advanceTimersByTimeAsync(Math.min(duration, limit));
      stats.wait += Math.min(duration, limit);
      if (await promise) {
        stats.completed++;
        const a = timeline(fixture(i === 4 ? 'D02' : 'D06'))[0];
        stats.applied += a.fixes.appliedCount;
        if (i === 4) stats.bad += a.fixes.appliedCount;
      } else stats.timeouts++;
    }
    results.push(stats);
  }
  expect(results[0].timeouts).toBe(3);
  expect(results[1].wait).toBeLessThan(results[0].wait);
  expect(results[1].applied).toBeLessThan(results[0].applied);
  expect(results.every((x) => !x.bad)).toBe(true);
  console.log('deadline simulation', JSON.stringify(results));
});
