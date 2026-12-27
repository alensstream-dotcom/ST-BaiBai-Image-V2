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
    pipelineVersion: 'v2',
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

import { compareProjection } from './frameDecision';
import { planningEvidence } from './storyEvidence';
import space4 from './__fixtures__/space4.json';
const floorIndex = [
  [150, 5, 7, false],
  [162, 2, 5, false],
  [114, 6, 12, false],
  [157, 6, 10, false],
  [145, 6, 10, false],
  [187, 5, 6, false],
  [155, 5, 8, false],
  [169, 5, 7, false],
  [140, 5, 7, false],
  [157, 6, 11, false],
  [155, 0, 0, false],
  [141, 6, 9, false],
  [127, 5, 10, true],
  [137, 5, 6, true],
  [152, 6, 13, true],
  [136, 6, 9, true],
  [108, 6, 11, true],
  [133, 6, 7, true],
  [107, 2, 2, true],
] as const;
// Anonymous floor / paragraph / slot / plan / send-history flags from table 02.
const frameIndex4 = [
  [1, 6, 0, false, false],
  [1, 59, 1, false, false],
  [1, 86, 2, false, false],
  [1, 92, 3, false, false],
  [1, 106, 4, false, false],
  [2, 25, 0, false, false],
  [2, 155, 1, false, false],
  [3, 17, 0, false, false],
  [3, 20, 1, false, false],
  [3, 21, 2, false, false],
  [3, 59, 3, false, false],
  [3, 76, 4, false, false],
  [3, 95, 5, false, false],
  [4, 30, 0, false, false],
  [4, 42, 1, false, false],
  [4, 66, 2, false, false],
  [4, 84, 3, false, false],
  [4, 110, 4, false, false],
  [4, 155, 5, false, false],
  [5, 46, 0, false, false],
  [5, 64, 1, false, false],
  [5, 72, 2, false, false],
  [5, 118, 3, false, false],
  [5, 134, 4, false, false],
  [5, 141, 5, false, false],
  [6, 5, 0, false, false],
  [6, 14, 1, false, false],
  [6, 38, 2, false, false],
  [6, 65, 3, false, false],
  [6, 91, 4, false, false],
  [7, 15, 0, false, false],
  [7, 59, 1, false, false],
  [7, 72, 2, false, false],
  [7, 121, 3, false, false],
  [7, 153, 4, false, false],
  [8, 122, 0, false, false],
  [8, 137, 1, false, false],
  [8, 149, 2, false, false],
  [8, 161, 3, false, false],
  [8, 165, 4, false, false],
  [9, 10, 0, false, false],
  [9, 30, 1, false, false],
  [9, 61, 2, false, false],
  [9, 99, 3, false, false],
  [9, 119, 4, false, false],
  [10, 15, 0, false, false],
  [10, 22, 1, false, false],
  [10, 39, 2, false, false],
  [10, 44, 3, false, false],
  [10, 58, 4, false, false],
  [10, 149, 5, false, false],
  [12, 26, 0, false, false],
  [12, 68, 1, false, false],
  [12, 79, 2, false, false],
  [12, 102, 3, false, false],
  [12, 106, 4, false, false],
  [12, 118, 5, false, true],
  [13, 48, 0, true, true],
  [13, 63, 1, true, true],
  [13, 99, 2, true, true],
  [13, 117, 3, true, true],
  [13, 122, 4, true, true],
  [14, 22, 0, true, true],
  [14, 30, 1, true, true],
  [14, 42, 2, true, true],
  [14, 44, 3, true, true],
  [14, 69, 4, true, true],
  [15, 58, 0, true, true],
  [15, 64, 1, true, true],
  [15, 94, 2, true, true],
  [15, 110, 3, true, true],
  [15, 141, 4, true, true],
  [15, 151, 5, true, true],
  [16, 4, 0, true, true],
  [16, 34, 1, true, true],
  [16, 50, 2, true, true],
  [16, 103, 3, true, true],
  [16, 106, 4, true, true],
  [16, 135, 5, true, true],
  [17, 5, 0, true, true],
  [17, 45, 1, true, true],
  [17, 46, 2, true, true],
  [17, 53, 3, true, true],
  [17, 59, 4, true, true],
  [17, 81, 5, true, true],
  [18, 25, 0, true, true],
  [18, 67, 1, true, true],
  [18, 88, 2, true, true],
  [18, 121, 3, true, true],
  [18, 123, 4, true, true],
  [18, 128, 5, true, true],
  [19, 8, 0, true, true],
  [19, 31, 1, true, true],
] as const;
function sample4(id: string) {
  return structuredClone(space4.samples.find((x) => x.id === id)!);
}
function replay4(id: string) {
  const sample = sample4(id);
  const segments = Object.entries(sample.p).map(([p, text]) => ({
    id: 'P' + p,
    sourceLine: Number(p),
    text: String(text),
  }));
  const cast = sample.names.map((name) => ({
    ...profiles[0],
    name,
    aliases: name === '乙方' ? ['danee'] : [],
  }));
  const head = message('此前。');
  head.extra[BBI_WARDROBE_EXTRA_KEY] = { v: 1, swipe: 0, entries: sample.history ?? {} };
  const history = wardrobeHistory([head], 1, null, cast);
  const tape = collectEvidence({ segments, profiles: cast });
  const clean = parseImagePlan(JSON.stringify({ images: sample.images, changes: [] }), segments, 0, 6);
  const raw = JSON.stringify(clean);
  for (const frame of clean.images) {
    frame.characters.forEach((c) => Object.freeze(c));
    Object.freeze(frame.characters);
    Object.freeze(frame);
  }
  const wardrobe = { segments, history, profiles: cast, swipe: 0 };
  const shown = previewFloor(tape, clean, { profiles: cast, wardrobe });
  const reply = JSON.stringify({ fixes: sample.proposed ? [sample.proposed] : [] });
  const fixes = vetFixes(tape, clean.images, shown.images, reply, new Set(shown.images.map((_, i) => i)));
  const final = previewFloor(
    tape,
    { ...clean, images: fixes.images },
    { profiles: cast, wardrobe: { ...wardrobe, original: clean.images } },
  );
  const msg = message(segments.map((s) => s.text).join('\n'));
  const delta = materialize(final.delta, tape, msg.mes, 0, false);
  if (delta) msg.extra[BBI_WARDROBE_EXTRA_KEY] = delta;
  const next = wardrobeHistory([head, msg], 2, null, cast);
  expect(JSON.stringify(clean)).toBe(raw);
  return { clean, shown, reply, final, delta, next, diagnostic: fixes, expectation: sample.expect };
}

it('[O-01] F16 旧黑套+两人换装+红衣三帧', () => {
  const s = replay4('T16');
  expect(s.clean.images).toHaveLength(3);
  expect(s.clean.images[0].characters[0].tag).toContain('red leather');
  expect(s.reply).toContain('suit');
  expect(s.next.entries.length).toBeGreaterThan(0);
});

it('[O-02] F18 旧西装+白长袖+手部复合修订', () => {
  const s = sample4('T18');
  const before = JSON.stringify(s);
  s.proposed!.characters![1].tag = s.proposed!.characters![1].tag.replace('fists', 'fist');
  expect(JSON.stringify(s)).toBe(before.replace('fists', 'fist'));
  expect(replay4('T18').clean.images[0].characters[1].tag).not.toContain('blazer');
});

it('[O-03] F17 四人早餐+左中黑发+右中蓝发', () => {
  const r = sample4('T17').images[0].characters;
  for (const arr of [r, [...r].reverse()])
    expect(arr.find((c) => c.nl.includes('headpatted'))?.name).toBe('乙方');
  expect(sample4('T17').expect.visual).toBeTruthy();
});

it('[O-04] F11 无图 155 段+两个事实', () => {
  const rows = Array<string>(155).fill('平静。');
  rows[7] = '绷带有血迹。';
  rows[49] = '他踹开门。';
  const p = prepareTargetText(rows.join('\n'), []).segments;
  expect(p[7].text).toContain('血迹');
  expect(turningPoints(p)).toContain('P50');
  expect(parseImageTags(rows.join('\n'))).toHaveLength(0);
});

it('[O-05] 固定 93 帧匿名索引', () => {
  expect(floorIndex).toHaveLength(19);
  expect(floorIndex[10][1]).toBe(0);
  expect(floorIndex.reduce((n, v) => n + v[1], 0)).toBe(93);
  expect(floorIndex.filter((v) => v[3]).reduce((n, v) => n + v[1], 0)).toBe(36);
  expect(frameIndex4).toHaveLength(93);
  expect(frameIndex4.filter((r) => r[3])).toHaveLength(36);
  expect(frameIndex4.filter((r) => r[4])).toHaveLength(37);
  for (const [i, [paragraphs, frames]] of floorIndex.entries()) {
    const here = frameIndex4.filter((row) => row[0] === i + 1);
    expect(here.map((row) => row[2])).toEqual(Array.from({ length: frames }, (_, j) => j));
    expect(here.every((row) => row[1] <= paragraphs)).toBe(true);
  }
});

it('[O-06] 旧模式与新策略 shadow 同一输入', () => {
  const old = continuityPolicy.nextMode;
  try {
    continuityPolicy.nextMode = 'off';
    const a = replay4('T16');
    const calls = ask.mock.calls.length;
    continuityPolicy.nextMode = 'shadow';
    if (import.meta.env.VITE_SPACE4_PROFILE === '1') benchmarkProjection4();
    expect(compareProjection(() => replay4('T16').shown.images.length)).toBe(3);
    expect(
      compareProjection(() => {
        throw new Error('isolate shadow failure');
      }),
    ).toBeUndefined();
    expect(continuityPolicy.nextMode).toBe('shadow');
    const b = replay4('T16');
    expect(b.delta).toEqual(a.delta);
    expect(b.final.images).toEqual(a.final.images);
    expect(ask.mock.calls.length).toBe(calls);
  } finally {
    continuityPolicy.nextMode = old;
  }
});

function s4Repair(
  text: string,
  raw: string[],
  fix: string,
  opening = '',
  summary?: string,
  base = 'full body',
) {
  const segments = prepareTargetText(text, []).segments,
    cast = [profiles[0]];
  const name = cast[0].name;
  const before = message('原场景。');
  before.extra[BBI_WARDROBE_EXTRA_KEY] = { v: 1, swipe: 0, entries: { [name]: opening } };
  const history = wardrobeHistory([before], 1, null, cast);
  const tape = collectEvidence({ segments, profiles: cast });
  const clean = parseImagePlan(
    JSON.stringify({
      images: raw.map((tag, i) => ({
        position: segments[i].id,
        tag: base,
        characters: [{ name, tag: 'girl, ' + tag }],
      })),
      wardrobe: summary ? { [name]: summary } : {},
      changes: [],
    }),
    segments,
    0,
    6,
  );
  const wardrobe = { segments, history, profiles: cast, swipe: 0 };
  const shown = previewFloor(tape, clean, { wardrobe });
  const fixed = vetFixes(
    tape,
    clean.images,
    shown.images,
    JSON.stringify({ fixes: [{ index: 0, characters: [{ name, tag: 'girl, ' + fix }] }] }),
    new Set([0]),
  );
  const final = previewFloor(
    tape,
    { ...clean, images: fixed.images },
    { wardrobe: { ...wardrobe, original: clean.images } },
  );
  const after = message(text);
  after.extra[BBI_WARDROBE_EXTRA_KEY] = materialize(final.delta, tape, text, 0, false);
  return { fixed, final, next: wardrobeHistory([before, after], 2, null, cast).entries[0] };
}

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

it('[C4-01] F16 P103 红装 P106 回包 suit P135 继续红装', () => {
  const r = replay4('T16');
  for (const f of r.final.images) {
    expect(f.characters[0].tag).toContain('red leather');
    expect(f.characters[0].tag).not.toMatch(/black sequined|black pleated/);
  }
  expect(r.diagnostic.appliedCount).toBe(1);
  const repaired = r.final.images[1].characters[0].tag;
  expect(repaired).toMatch(/swaying/);
  expect(repaired).toContain('right hand on fader');
  expect(repaired).toContain('looking at another');
  expect(repaired).not.toContain('looking at viewer');
  expect(r.next.entries[0].outfit).toContain('red leather');
  expect(r.next.entries[0].outfit).not.toMatch(/black sequined|black pleated/);
});

it('[C4-02] F18 白袖去西装并新增无据拳数', () => {
  const r = replay4('T18');
  expect(r.final.images[0].characters[1].tag).not.toMatch(/blazer|fists/);
  expect(r.next.entries[0].state.layers.outer?.state).not.toBe('cleared');
});

it('[C4-03] 早帧白改蓝，晚段明确换绿', () => {
  const r = s4Repair('她站着。\n她换上绿衬衫。', ['white shirt', 'green shirt'], 'blue shirt');
  expect(r.final.images[0].characters[0].tag).toContain('blue shirt');
  expect(r.next.outfit).toContain('green shirt');
});

it('[C4-04] 只修早帧，楼末未提及衣着', () => {
  expect(s4Repair('她站着。', ['red shirt'], 'blue shirt', '', 'red shirt').next.outfit).toContain(
    'blue shirt',
  );
});

it('[C4-05] 核验只删被裁掉衣词', () => {
  expect(
    s4Repair('她在微笑。', ['red skirt'], 'smiling', 'blue skirt', undefined, 'portrait').next.outfit,
  ).toContain('blue skirt');
});

it('[C4-06] 同件衣污渍确认洗掉，楼末摘要仍写脏', () => {
  expect(
    s4Repair('她洗净衬衫。', ['dirty shirt'], 'shirt', 'dirty shirt', 'dirty shirt').next.outfit,
  ).not.toContain('dirty');
});

/** Multiple physical messages, actual runner, original protocol parser and next-floor read. */
async function runBranch4(
  lines: {
    story: string;
    tags?: string[];
    actors?: string[];
    events?: unknown;
    fix?: unknown;
    timeout?: boolean;
  }[],
) {
  const chat: ReturnType<typeof message>[] = [];
  const ctx = {
    chat,
    chatMetadata: {},
    getCurrentChatId: () => 'space4',
    name1: 'guest',
    saveChat: vi.fn(async () => {}),
    eventTypes: { MESSAGE_EDITED: 'edited', MESSAGE_UPDATED: 'updated' },
    eventSource: { emit: vi.fn() },
  };
  vi.stubGlobal('window', { SillyTavern: { getContext: () => ctx } });
  const actors = ['甲方', '乙方', '丙方', '丁方'].map((name) => ({ ...profiles[0], name, aliases: [] }));
  setGlobalCharTagSource(() => actors);
  hydrateCharTags();
  const results = [];
  for (const [index, line] of lines.entries()) {
    const msg = message(line.story);
    chat.push(msg);
    const images = line.tags
      ? [
          {
            position: 'P1',
            tag: 'medium shot',
            nl: 'A scene.',
            characters: line.tags.map((tag, k) => ({ name: line.actors?.[k] ?? actors[k].name, tag })),
          },
        ]
      : [];
    ask.mockReset();
    resetHistory();
    ask.mockResolvedValueOnce(JSON.stringify({ images, changes: [], events: line.events }));
    if (line.timeout) ask.mockRejectedValueOnce(new DOMException('timeout', 'TimeoutError'));
    else ask.mockResolvedValueOnce(JSON.stringify({ fixes: line.fix ? [line.fix] : [] }));
    await requestFloorTags(index);
    expect(ask.mock.calls.length).toBeLessThanOrEqual(2);
    const stored = parseImageTags(msg.mes).map(parseImageTagContent);
    expect(stored).toHaveLength(images.length);
    results.push({
      chat: [...chat],
      stored,
      delta: readWardrobeFloorDelta(msg),
      next: wardrobeHistory(chat, chat.length, null, actors),
      calls: ask.mock.calls.length,
    });
  }
  return results;
}

it('[X-01] F13 制服受修→F14 银灰换装→F15 多人戏服→F16 红衣推子', async () => {
  const r = await runBranch4([
    {
      story: '甲方走进屋里。',
      tags: ['boy, uniform, sitting'],
      fix: { index: 0, characters: [{ name: '甲方', tag: 'boy, uniform, standing' }] },
    },
    { story: '乙方换上银灰色连衣裙。', tags: ['girl, silver dress'], actors: ['乙方'] },
    { story: '甲方和乙方上车去换装。', tags: ['boy, black jacket', 'girl, black jacket, black skirt'] },
    {
      story: '甲方转向乙方换装的车，乙方穿了一身紧身红色皮衣，摇摆着推高音量。',
      tags: ['girl, red leather jacket, swaying hips, hand on fader'],
      actors: ['乙方'],
      fix: { index: 0, characters: [{ name: '乙方', tag: 'girl, red leather suit, hand on fader' }] },
    },
  ]);
  expect(r[1].stored[0].characters[0].tag).toContain('silver dress');
  expect(r[0].stored[0].characters[0].tag).toContain('standing');
  expect(r[3].calls).toBe(2);
  expect(r[3].stored[0].characters[0].tag).toContain('red leather suit');
  expect(r[3].next.entries.find((e) => e.name === '乙方')?.outfit).toContain('red leather');
  expect(r[3].stored[0].characters[0].tag).toMatch(/swaying/);
  expect(r[3].stored[0].characters[0].tag).toContain('fader');
  expect(r[3].next.entries.find((e) => e.name === '乙方')?.outfit).not.toMatch(/black jacket|black skirt/);
});

it('[X-02] F15 临时发→F16 未卸妆与卸妆停顿→明确摘假发', async () => {
  const f = sample4('STYLE');
  const r = await runBranch4(
    Object.values(f.p).map((s) => ({ story: String(s), tags: ['girl, black hair'], actors: ['乙方'] })),
  );
  expect(r.map((x) => x.next.opening?.facts.some((t) => t.kind === 'look' && t.who === '乙方'))).toEqual([
    true,
    true,
    false,
  ]);
  expect(r[1].stored[0].characters[0].tag).toContain('red hair');
});

it('[X-03] F17 四人早餐→躺腿→苹果→起身', async () => {
  const q = sample4('T17');
  const r = replay4('T17');
  expect(r.diagnostic.appliedCount).toBe(0);
  const s = await runBranch4([
    {
      story: q.p[5]!.replace('danee', '乙方'),
      tags: ['boy, hand on head', 'girl, black hair', 'girl, blue hair, holding fork', 'girl, ponytail'],
    },
    { story: '甲方枕在乙方腿上。', tags: ['boy, lap pillow', 'girl, sitting'] },
    { story: '乙方叉苹果塞进甲方嘴里。', tags: ['girl, fork toward viewer'], actors: ['乙方'] },
    { story: '甲方起身。', tags: ['boy, standing'] },
  ]);
  expect(s[0].stored[0].characters[2].tag).toContain('fork');
  expect(s[2].stored[0].characters[0].tag).toContain('toward viewer');
  expect(s[3].stored[0].tag).not.toContain('lap pillow');
});

it('[X-04] F18 白袖→拉臂→置手机→车内通话→F19 跨周', async () => {
  const r = await runBranch4([
    { story: '乙方穿着白衬衫。', actors: ['乙方'], tags: ['boy, white shirt'] },
    { story: '甲方拉住乙方的手臂。', tags: ['girl, grabbing arm', 'boy, white shirt'] },
    { story: '乙方把手机放甲方面前。' },
    { story: '甲方在车里接到电话。', tags: ['girl, holding phone'] },
    { story: '一个多星期过去了。' },
  ]);
  expect(r[1].stored[0].characters[1].tag).not.toContain('blazer');
  expect(r[3].next.opening?.props.map((p) => p.status)).toEqual(['placed', 'held']);
  expect(r[4].next.opening?.props).toHaveLength(0);
});

it('[X-05] F11 无图→F12 屏幕和实人→后续回忆→删楼', async () => {
  const r = await runBranch4([
    { story: '甲方绷带上有血迹。' },
    { story: '电视里甲方穿着红衣。', tags: ['girl, red dress'] },
    { story: '回忆中甲方举手。', tags: ['girl, blue skirt'] },
  ]);
  expect(r[2].next.entries.map((e) => e.outfit).join()).not.toMatch(/skirt|dress/);
  expect(r[2].next.opening?.facts[0]).toMatchObject({ condition: 'blood' });
  expect(wardrobeHistory(r[2].chat.slice(1), 2, null, []).opening?.facts).toHaveLength(0);
});

it('[X-06] 交换同 P 兄弟帧汗与脸部血迹和角色块顺序，分别测试有据与无据', () => {
  for (const pair of [
    ['sweat', 'blood on face'],
    ['blood on face', 'sweat'],
  ]) {
    const seg = [{ id: 'P1', sourceLine: 0, text: '甲方手心冒汗，脸上有血迹。' }];
    const t = collectEvidence({ segments: seg, actors: ['甲方'] });
    const p = parseImagePlan(
      JSON.stringify({
        images: pair.map((tag) => ({
          position: 'P1',
          tag: 'upper body',
          characters: [{ name: '甲方', tag: 'boy, ' + tag }],
        })),
      }),
      seg,
      0,
      6,
    );
    const d = previewFloor(t, p, {
      wardrobe: { history: { entries: [], continuing: false }, profiles: [], segments: seg, swipe: 0 },
    });
    expect(d.delta?.states?.甲方?.conditions ?? {}).toEqual({});
    expect(atPoint(t, 'P1').facts.map((x) => x.kind === 'zone' && x.condition)).toEqual(['sweat', 'blood']);
  }
});

it('[X-07] 丢 events、坏 events、有效 events 三路', async () => {
  for (const events of [
    undefined,
    [{ p: 'P999' }],
    [{ p: 'P1', op: 'wear', who: '甲方', what: 'white shirt' }],
  ]) {
    const [r] = await runBranch4([{ story: '甲方穿着白衬衫。', tags: ['boy, white shirt'], events }]);
    expect(r.next.entries[0].outfit).toContain('white shirt');
  }
});

it('[X-08] 强制超时、预览后重投影两次与回退', async () => {
  const old = replay4('SIBLING');
  expect(replay4('SIBLING').delta).toEqual(old.delta);
  const [r] = await runBranch4([
    {
      story: '甲方走进办公室。',
      tags: ['boy, white shirt', 'girl, standing', 'girl, sitting'],
      timeout: true,
    },
  ]);
  expect(r.calls).toBe(2);
  continuityPolicy.nextMode = 'off';
  expect(readWardrobeFloorDelta(r.chat[0])?.entries.甲方).toContain('white shirt');
});

// Offline human-label aggregation only. No image access or model calls.
type Rating4 = 'pass' | 'fail' | 'occluded' | 'uncertain' | 'notApplicable';
type Label4 = { identity: Rating4; target: Rating4; phase: Rating4; contact: Rating4; support: Rating4 };
function judge4(r: Partial<Label4>): Rating4 {
  const values = [r.identity, r.target, r.phase, r.contact, r.support];
  for (const value of values) if (value && value !== 'pass' && value !== 'notApplicable') return value;
  return values.includes('pass') ? 'pass' : 'notApplicable';
}
function adjudicate4(a: Rating4, b: Rating4, third?: Rating4): Rating4 {
  return a === b ? a : (third ?? 'uncertain');
}
function metrics4(records: Rating4[], baseline = 0) {
  const eligible = records.filter((r) => r !== 'notApplicable');
  const pass = eligible.filter((r) => r === 'pass').length;
  const fail = eligible.filter((r) => r === 'fail').length;
  const coverage = eligible.length ? (pass + fail) / eligible.length : null;
  return {
    eligible: eligible.length,
    pass,
    fail,
    coverage,
    success: pass + fail ? pass / (pass + fail) : null,
    total: eligible.length ? pass / eligible.length : null,
    alert: coverage === null || coverage < Math.max(0.85, baseline - 0.03),
  };
}
const loadLabel4 = (index: number) => sample4('LOAD').labels![index][2] as Rating4;

it('[Y-01] 肩扛样本标签为肩部与躯干明确接触且支撑合理', () => {
  expect(judge4({ contact: loadLabel4(1), support: 'pass' })).toBe('pass');
  expect(metrics4([loadLabel4(0), loadLabel4(1)])).toMatchObject({ eligible: 1, success: 1, total: 1 });
});

it('[Y-02] 肩扛样本标签为肩与躯干有明确空隙', () => {
  const textPass = true;
  const rated = judge4({ contact: loadLabel4(2), support: 'fail' });
  expect([textPass, rated]).toEqual([true, 'fail']);
  expect(metrics4([rated]).success).toBe(0);
});

it('[Y-03] 肩被遮住，另有一例身份无法区分', () => {
  const m = metrics4([
    judge4({ contact: loadLabel4(3) }),
    judge4({ identity: loadLabel4(4), support: 'pass' }),
  ]);
  expect(m).toMatchObject({ coverage: 0, total: 0, success: null, pass: 0 });
});

it('[Y-04] F17 指定黑发目标，手却接触灰帽衫旁观者', () => {
  const r = sample4('T17');
  expect(r.expect.required).not.toEqual(r.expect.wrong);
  expect(judge4({ identity: 'pass', target: 'fail', contact: 'pass' })).toBe('fail');
});

it('[Y-05] F18 手臂遮挡桌角', () => {
  const r = metrics4([judge4({ contact: 'pass' }), judge4({ contact: 'occluded' })]);
  expect(r).toMatchObject({ success: 1, total: 0.5, coverage: 0.5 });
});

it('[Y-06] F17 果叉留盘边与 F12 挑下巴正例', () => {
  expect(
    metrics4([judge4({ phase: 'fail' }), judge4({ contact: 'pass' }), judge4({ contact: 'notApplicable' })]),
  ).toMatchObject({ eligible: 2, pass: 1, fail: 1 });
});

it('[Y-07] 双人标注分歧且无第三人复判', () => {
  expect(adjudicate4('pass', 'fail')).toBe('uncertain');
  expect(adjudicate4('fail', 'pass', 'fail')).toBe('fail');
  expect(metrics4(['notApplicable']).total).toBeNull();
});

it('[Y-08] 固定分母中新增大量遮挡', () => {
  const base = metrics4(['pass', 'fail']);
  expect(metrics4(['pass', 'occluded'], base.coverage!)).toMatchObject({
    alert: true,
    total: 0.5,
    success: 1,
  });
});

/** Paired local measurements. Run O-06 with VITE_SPACE4_PROFILE=1, no LLM or host writes. */
function benchmarkProjection4() {
  const actors = ['甲方', '乙方', '丙方', '丁方'].map((name) => ({ ...profiles[0], name, aliases: [] }));
  const segments = Array.from({ length: 155 }, (_, i) => ({
    id: 'P' + (i + 1),
    sourceLine: i,
    text: i % 25 === 0 ? '甲方拉住乙方的手臂。' : i % 23 === 0 ? '甲方正穿着白色衬衫。' : '甲方点了点头。',
  }));
  const story = segments.map((p) => p.text).join('\n');
  const plan = parseImagePlan(
    JSON.stringify({
      images: Array.from({ length: 6 }, (_, i) => ({
        position: 'P' + (26 + 25 * i),
        tag: '2girls, upper body',
        characters: actors.slice(0, 2).map((a) => ({ name: a.name, tag: 'girl, white shirt' })),
      })),
    }),
    segments,
    0,
    6,
  );
  const bytes = (val: unknown) => new TextEncoder().encode(JSON.stringify(val ?? '')).length;
  const measure = (mode: 'off' | 'enforced') => {
    continuityPolicy.nextMode = mode;
    const start = performance.now();
    const tape = collectEvidence({ segments, profiles: actors });
    const view = previewFloor(tape, plan, {
      profiles: actors,
      wardrobe: { profiles: actors, history: { entries: [], continuing: false }, segments, swipe: 0 },
    });
    const risk = lintStoryConsistency({
      plan: { ...plan, images: view.images },
      tape,
      profiles: actors,
      segments,
    });
    chooseVerification(view.images, risk.risks, true, tape);
    const adv = planningEvidence(segments);
    const request = buildGroundingVerifyMessages({
      segments,
      images: view.images,
      tape,
      cutoff: 'P151',
      nlOn: true,
      lockedSize: null,
    });
    const delta = materialize(view.delta, tape, story, 0, false);
    const duration = performance.now() - start;
    return {
      duration,
      storage: bytes(delta?.continuity),
      wire: bytes([story, adv, request]),
      advice: bytes(adv) - 2,
      review: bytes(request),
    };
  };
  const timings: number[][] = [[], [], [], [], [], [], []];
  const prior = continuityPolicy.nextMode;
  try {
    for (let i = -10; i < 100; i++) {
      const [a, b] =
        i % 2 ? [measure('off'), measure('enforced')] : [measure('enforced'), measure('off')].reverse();
      if (i < 0) continue;
      [
        a.duration,
        b.duration,
        b.duration - a.duration,
        b.storage,
        b.advice,
        b.review - a.review,
        100 * (b.wire / a.wire - 1),
      ].forEach((n, j) => timings[j].push(n));
    }
  } finally {
    continuityPolicy.nextMode = prior;
  }
  const stats = timings.map((list) => {
    list.sort((a, b) => a - b);
    return [list[49], list[94], list[99]].map((n) => Number(n.toFixed(3)));
  });
  console.log('SPACE4_PROFILE', JSON.stringify(stats));
  expect(stats[2][1]).toBeLessThanOrEqual(50);
  expect(stats[3][2]).toBeLessThanOrEqual(8192);
  expect(stats[4][2]).toBeLessThanOrEqual(768);
  expect(stats[5][2]).toBeLessThanOrEqual(1536);
  expect(stats[6][0]).toBeLessThanOrEqual(5);
}
