import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { requestFloorTags, requestFocusedFloorTags, requestSlotTag } from './runner';
import { clearAutoGenerateFlags, consumeAutoGenerate } from '@/floor/autoGenerate';
import { beginLlm, records, resetHistory, type LlmRecord } from '@/state/history';
import { parseImageTags, parseImageTagContent } from '@/st/imageTagRegex';
import { charTagsBeforeFloor, hydrateCharTags, setGlobalCharTagSource } from '@/state/charTags';
import { BBI_WARDROBE_EXTRA_KEY, readWardrobeFloorDelta } from './wardrobe';
import type { ImageInsertion } from './protocol';
import { reconcileWardrobe } from './wardrobePlan';
import { wardrobeHistory, WARDROBE_META_OVERRIDE_KEY } from './wardrobe';
import { promptHash } from '../floor/storage';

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

function deferred<T>() {
  let finish!: (value: T) => void;
  const promise = new Promise<T>((resolve) => {
    finish = resolve;
  });
  return { promise, finish };
}
const message = (mes: string) => ({
  name: 'Narrator',
  mes,
  swipes: [mes],
  swipe_id: 0,
  is_user: false,
  is_system: false,
  extra: {} as Record<string, unknown>,
});
const createContext = () => ({
  chat: [message('她走到门边。'), message('她停下脚步。')],
  chatMetadata: {} as Record<string, unknown>,
  name1: 'Guest',
  getCurrentChatId: () => 'story',
  saveChat: vi.fn(async () => {}),
  eventTypes: { MESSAGE_EDITED: 'edited', MESSAGE_UPDATED: 'updated' },
  eventSource: { emit: vi.fn() },
});
let ctx: ReturnType<typeof createContext>;
const prose = 'In the quiet hallway she pauses.';
const plan = (color = 'black', shot = 'medium shot', person = 'girl, red hair, blue eyes, looking away') =>
  JSON.stringify({
    images: [
      {
        position: 'P1',
        tag: 'ink, ' + shot + ', rim light',
        nl: prose,
        characters: [{ name: '林雪', tag: person, nl: 'She hesitates.' }],
      },
    ],
    changes: [
      {
        name: '林雪',
        field: 'new',
        position: 'P1',
        fields: {
          sex: '1girl',
          hair: color + ' hair, long hair, smile',
          eyes: 'green eyes, rain',
          extra: 'holding bag, freckles',
        },
        nl: 'Long hair.',
      },
    ],
    wardrobe: { 林雪: 'white shirt' },
  });
const first = (floor: number) => parseImageTagContent(parseImageTags(ctx.chat[floor].mes)[0]);
const flag = (floor: number) => consumeAutoGenerate('story', floor, 0, 0);
const reports = () => records.map((r) => (r as LlmRecord).diagnostic!);

beforeEach(() => {
  resetHistory();
  ctx = createContext();
  vi.stubGlobal('window', { SillyTavern: { getContext: () => ctx } });
  vi.stubGlobal('document', { querySelector: () => null });
  vi.stubGlobal('toastr', { error: vi.fn(), warning: vi.fn(), success: vi.fn(), info: vi.fn() });
  vi.spyOn(console, 'info').mockImplementation(() => {});
  config.groundingVerify = false;
  config.retryCount = 0;
  ask.mockReset();
  build.mockClear();
  clearAutoGenerateFlags();
  hydrateCharTags();
});
afterEach(() => {
  setGlobalCharTagSource(() => []);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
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
const auto = (i: number, images: ImageInsertion[], wardrobe?: Record<string, string>) => {
  ask.mockResolvedValueOnce(JSON.stringify({ images, changes: [], wardrobe }));
  return requestFloorTags(i, {});
};
const delta = (entries: Record<string, string>, extra = {}) => ({ v: 1, entries, swipe: 0, ...extra });
const old = (entries: Record<string, string>, extra = {}) => ({
  ...message('甲方路过。'),
  extra: { [BBI_WARDROBE_EXTRA_KEY]: delta(entries, extra) },
});
const slowRun = async (i = 0) => {
  const slow = deferred<string>();
  ask.mockReturnValueOnce(slow.promise);
  const job = requestFloorTags(i, {});
  await vi.waitFor(() => expect(ask).toHaveBeenCalledOnce());
  return async () => {
    slow.finish(plan());
    await job;
  };
};
const tagAt = (i: number) => first(i).characters?.[0]?.tag ?? '';
import { witnessPolicy } from './visibilityMask';
import { replay, samples } from './space4.testSupport';

import { bindAutoTagging } from './runner';
import { captureDispatch, assertActiveReceipt, resultProofs } from '../floor/autoGenerate';
import { collectEvidence, atPoint, candidateAt } from './storyEvidence';
import { chooseVerification, previewFloor, verifyLimits, vetFixes, continuityPolicy } from './frameDecision';
import { factPolicy, shotPolicy, projectionPolicy } from './visibilityMask';
import { parseStoryEvents, parseImagePlan, lintAndFixFrame } from './protocol';

const replayChat = (n = ctx.chat.length) => wardrobeHistory(ctx.chat, n, ctx.chatMetadata, []);
const real = '1girl, full body';
const f = (tag = 'girl', p = 1) => frame(real, [tag], p);
const outfit = () => replayChat().entries.find((e) => e.name === '甲方')?.outfit;

const savedMode = witnessPolicy.mode;
beforeEach(() => {
  witnessPolicy.mode = 'enforced';
});
afterEach(() => {
  witnessPolicy.mode = savedMode;
});
it('S4C-M6-01 旧 v1 只有字符串', () => {
  ctx.chat = [old({ 甲方: 'red shirt, black skirt' })];
  expect(outfit()).toContain('red shirt');
  expect(replayChat().entries[0].state.layers.footwear).toBeUndefined();
  ctx.chat.push(old({ 甲方: 'no shoes' }));
  expect(replayChat().entries[0].state.layers.footwear?.state).toBe('cleared');
});

it('S4C-M6-02 换装后旧图、手动基线、兼容串同时存在', async () => {
  ctx.chat = [message('甲方换了一身装束，短袖大花裙。')];
  ctx.chatMetadata[WARDROBE_META_OVERRIDE_KEY] = { 甲方: 'blue jacket, black pants' };
  const snapshot = JSON.stringify(ctx.chatMetadata[WARDROBE_META_OVERRIDE_KEY]);
  await auto(0, [f('girl, blue jacket, black pants')], { 甲方: 'blue jacket, black pants' });
  expect(outfit()).toContain('floral dress');
  expect(outfit()).not.toMatch(/jacket|pants/);
  expect(JSON.stringify(ctx.chatMetadata[WARDROBE_META_OVERRIDE_KEY])).toBe(snapshot);
  ctx.chatMetadata[WARDROBE_META_OVERRIDE_KEY] = { 甲方: 'new green coat' };
  expect(outfit()).toContain('green coat');
  ctx.chat = [message('甲方脱下外套。')];
  ctx.chatMetadata[WARDROBE_META_OVERRIDE_KEY] = { 甲方: 'blue coat, black skirt' };
  await auto(0, []);
  expect(outfit()).toContain('black skirt');
  expect(outfit()).not.toContain('blue coat');
});

it('S4C-M6-03 无图楼明确脱外套，下一楼上半身', async () => {
  const sample = replay('S4C-M6-03');
  ctx.chat = [message('甲方来到门口。'), ...sample.paragraphs.map((s) => message(s.replace('甲', '甲方')))];
  await auto(0, [f('girl, blue coat')]);
  await auto(1, []);
  await auto(2, [frame('1girl, upper body', ['girl, blue coat'])]);
  expect(flag(1)).toBeNull();
  expect(readWardrobeFloorDelta(ctx.chat[1])?.states?.甲方.layers.outer?.state).toBe('cleared');
  expect(tagAt(2)).not.toContain('blue coat');
});

it('S4C-M6-04 同楼前镜有旧衣后镜明文换装', async () => {
  ctx.chat = [message('甲方穿蓝裙。\n甲方换了一身装束，短袖大花裙。')];
  await auto(0, [f('girl, blue dress'), f('girl, blue dress', 2)]);
  const tags = parseImageTags(ctx.chat[0].mes);
  expect(tags[0]).toContain('blue dress');
  expect(tags[1]).toContain('floral dress');
  expect(outfit()).not.toContain('blue dress');
  expect(replayChat().entries).toEqual(replayChat().entries);
});

it('S4C-M6-05 末拍换装后旧兼容串仍持外套', async () => {
  ctx.chat = [old({ 甲方: 'denim jacket, jeans' }), message('甲方披着睡衣。')];
  await auto(1, [f('girl, denim jacket, jeans')], { 甲方: 'denim jacket, jeans' });
  const d = readWardrobeFloorDelta(ctx.chat[1])!;
  expect(d.entries.甲方).toContain('pajamas');
  expect(d.entries.甲方).not.toMatch(/jacket|jeans/);
  expect(d.states?.甲方.layers.dress?.tags[0]).toContain('pajamas');
});

it('S4C-M6-06 单槽重写原第 1 帧', async () => {
  await auto(0, [f('girl, jeans'), frame('1girl, close-up')]);
  const prev = JSON.stringify(ctx.chat[0].extra),
    tags = parseImageTags(ctx.chat[0].mes);
  ask.mockResolvedValueOnce(
    JSON.stringify({ images: [frame('1girl, cowboy shot')], wardrobe: { 甲方: 'boots' } }),
  );
  await requestSlotTag(0, 0);
  const next = parseImageTags(ctx.chat[0].mes);
  expect(next[0]).not.toBe(tags[0]);
  expect(next[1]).toBe(tags[1]);
  expect(JSON.stringify(ctx.chat[0].extra)).toBe(prev);
});

it('S4C-M6-07 选段保留原 P 与旧图', async () => {
  ctx.chat[0] = message('甲方停下。\n甲方开门。');
  await auto(0, [f('girl, blue dress', 2)]);
  const original = parseImageTags(ctx.chat[0].mes)[0],
    d = readWardrobeFloorDelta(ctx.chat[0]);
  clearAutoGenerateFlags();
  ask.mockResolvedValueOnce(JSON.stringify({ images: [f('girl, blue dress')] }));
  await requestFocusedFloorTags(0, { lines: [0], snapshot: ctx.chat[0].mes });
  const tags = parseImageTags(ctx.chat[0].mes);
  expect(tags).toHaveLength(2);
  expect(tags[1]).toBe(original);
  expect(readWardrobeFloorDelta(ctx.chat[0])).toEqual(d);
  expect(flag(0)).toBe('auto');
  expect(
    captureDispatch('story', { messageId: 0, seq: 0, swipeId: 0 }, promptHash(tags[0]), 'root'),
  ).toMatchObject({ seq: 0, origin: 'auto', hash: promptHash(tags[0]) });
  expect(consumeAutoGenerate('story', 0, 0, 1)).toBeNull();
});

it('S4C-M6-08 核验中切 swipe 再切回', async () => {
  const sample = replay('S4C-M6-08');
  ctx.chat = [message(sample.paragraphs[0])];
  const events = new Map<string, (id: number) => void>();
  Object.assign(ctx.eventTypes, {
    GENERATION_STARTED: 'start',
    CHARACTER_MESSAGE_RENDERED: 'render',
    MESSAGE_SWIPED: 'swipe',
    CHAT_CHANGED: 'change',
  });
  Object.assign(ctx.eventSource, { on: (event: string, cb: (id: number) => void) => events.set(event, cb) });
  bindAutoTagging();
  config.groundingVerify = true;
  const slow = deferred<string>();
  ask
    .mockResolvedValueOnce(JSON.stringify({ images: [frame('2girls, medium shot', ['girl'])] }))
    .mockReturnValueOnce(slow.promise);
  const task = requestFloorTags(0, {});
  await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
  for (const id of [1, 0]) {
    ctx.chat[0].swipe_id = id;
    events.get('swipe')!(0);
  }
  slow.finish('{"fixes":[]}');
  await task;
  expect(ctx.saveChat).not.toHaveBeenCalled();
  expect(flag(0)).toBeNull();
});

it('S4C-M6-09 删前楼重开同序号', async () => {
  await auto(1, [f('girl, brown hair, green coat')]);
  ctx.chat.splice(0, 1, message('新的前置剧情。'));
  expect(flag(1)).toBeNull();
  expect(replayChat().entries).toHaveLength(0);
  expect(replayChat().cold ?? []).toHaveLength(0);
});

it('S4C-M6-10 回忆、梦、照片嵌套后回主线', () => {
  const sample = replay('S4C-M6-10');
  const segments = seg(
    ...sample.paragraphs,
    '甲拿着手机。',
    '回忆开始。',
    '梦境开始。',
    '照片中甲拿着相机。',
    '醒来回到现实。',
  );
  const t = collectEvidence({ segments, actors: ['甲'] });
  expect(t.points.slice(4).map((p) => p.world)).toEqual(['memory', 'dream', 'photo', 'main']);
  expect(atPoint(t, 'P8').props.map((o) => o.item)).toEqual(['phone']);
  const x = frame('1girl', ['girl, red dress'], 2);
  x.characters[0].name = '甲';
  const d = reconcileWardrobe({
    history: { entries: [], continuing: false },
    profiles: [],
    plan: { changes: [], images: [x] },
    segments,
    tape: t,
    swipe: 0,
  });
  expect(JSON.stringify(d)).not.toContain('red dress');
});

it('S4C-M6-11 运行中手改锁定档或别名', async () => {
  const finish = await slowRun();
  ctx.chatMetadata.baibai_image_char_tags = {
    entries: [{ name: '林雪', aliases: ['阿雪'], fields: { hair: 'black hair' } }],
  };
  hydrateCharTags();
  await finish();
  expect(ctx.saveChat).not.toHaveBeenCalled();
  expect(flag(0)).toBeNull();
});

it('S4C-M6-12 相邻两楼逆序完成', async () => {
  const finish = await slowRun(1);
  ask.mockResolvedValueOnce(plan('brown'));
  await requestFloorTags(0, {});
  await finish();
  expect(flag(1)).toBeNull();
  expect(flag(0)).toBe('auto');
  expect(tagAt(0)).toContain('brown hair');
});

it('S4C-M6-13 纯男、纯景、仅远端女性及真实在场接电话', async () => {
  ctx.chat = ['乙离开。', '空旷的大厅。', '电话那头传来甲方的声音。', '甲方站在门口，接起电话。'].map(
    message,
  );
  await auto(0, [frame('1boy', ['boy'])]);
  await auto(1, [frame('landscape', [])]);
  await auto(2, [f('girl, on phone')]);
  await auto(3, [f('girl, standing, on phone')]);
  expect([0, 1, 2, 3].map(flag)).toEqual([null, null, null, 'auto']);
});

it('S4C-M6-14 主角女在场，门口多背景人物', async () => {
  ctx.chat[0] = message('甲方站在门口，身后有一群路人。');
  await auto(0, [frame('1girl, solo, crowd, background people', ['girl, foreground'])]);
  expect(flag(0)).toBe('auto');
  expect(first(0).tag).not.toMatch(/\bsolo\b/);
  expect(charTagsBeforeFloor(1)).toEqual([]);
});

it('S4C-M6-15 弱模型无事件、错 beat、重复 index、嵌套标签', () => {
  const s = seg('甲方轻笑。');
  expect(parseStoryEvents([{ p: 'P99', op: 'bad' }], s)).toEqual([]);
  for (const beat of [-1, 0, 2, 0.8, '1', undefined]) {
    const r = parseImagePlan(JSON.stringify({ images: [{ ...f(), beat }] }), s, 0, 2);
    expect(r.images[0].beat).toBeUndefined();
  }
  expect(parseImagePlan(JSON.stringify({ images: [{ ...f(), beat: 1 }] }), s, 0, 2).images[0].beat).toBe(1);
  const t = collectEvidence({ segments: s }),
    x = f();
  const r = vetFixes(
    t,
    [x, f()],
    [x, f()],
    JSON.stringify({
      fixes: [
        { index: 0, tag: 'night' },
        { index: 0, tag: 'day' },
        { index: 1, tag: '<tag>foo</tag>' },
      ],
    }),
    new Set([0, 1]),
  );
  expect(r.appliedCount).toBe(0);
  expect(r.images).toEqual([x, f()]);
});

it(
  'S4C-M6-16 三策略回退、超时、低风险和多帧压力',
  { timeout: process.env.S4C_BENCH === '1' ? 120000 : 10000 },
  async () => {
    const run = async (mode: typeof witnessPolicy.mode) => {
      witnessPolicy.mode = mode;
      ctx = createContext();
      hydrateCharTags();
      ask.mockReset();
      resetHistory();
      config.groundingVerify = true;
      await auto(0, [f('girl, standing')]);
      expect(ask).toHaveBeenCalledOnce();
      return JSON.stringify(ctx.chat);
    };
    if (process.env.S4C_BENCH === '1') measureReplay();
    expect(await run('off')).toBe(await run('shadow'));
    await run('enforced');
    ctx.chat[1] = message('甲方微笑。');
    config.retryCount = 1;
    ask.mockReset();
    ask
      .mockResolvedValueOnce('not JSON')
      .mockResolvedValueOnce(JSON.stringify({ images: [frame('2girls, medium shot', ['girl'])] }))
      .mockResolvedValueOnce('{"fixes":[]}');
    await requestFloorTags(1, {});
    expect(ask).toHaveBeenCalledTimes(3);
    expect(reports().some((r) => r?.calls.planning === 2 && r.calls.verification === 1)).toBe(true);
    expect(verifyLimits({ timeoutSec: 600, maxTokens: 30000 })).toEqual({
      timeoutSec: 180,
      maxTokens: 12288,
    });
    // End to end: even a successful verifier response can be semantically invalid.
    ask.mockReset();
    config.retryCount = 0;
    ctx.chat.push(message('啪嗒，笔掉在地上，甲方弯腰捡。乙方也弯腰伸手，两颊擦过。\nHIDDEN_NEXT_EVENT'));
    ask
      .mockResolvedValueOnce(
        JSON.stringify({ images: [frame('2girls, pen on floor, cheeks brushing', ['girl, bending down'])] }),
      )
      .mockResolvedValueOnce(
        JSON.stringify({
          fixes: [
            {
              index: 0,
              tag: '1girl, sitting, pen on table',
              reason: '仅清理断字',
              characters: f('girl, sitting').characters,
            },
          ],
        }),
      );
    await requestFloorTags(2, {});
    expect(ask).toHaveBeenCalledTimes(2);
    const window = JSON.stringify(ask.mock.calls[1][0]);
    expect(window).toContain('两颊擦过');
    expect(window).not.toContain('HIDDEN_NEXT_EVENT');
    expect(first(2).tag).toContain('cheeks brushing');
    expect(flag(2)).toBe('auto');
    expect(
      reports().some((r) => r?.review?.some((d) => d.formatting && d.lost > 0 && d.status === 'rejected')),
    ).toBe(true);
    const images = Array.from({ length: 12 }, (_, i) => f('girl', i + 1));
    expect(
      chooseVerification(
        images,
        images.map((x, index) => ({
          index,
          position: x.position,
          level: 2,
          code: 'ACTION_REVERSED',
          weight: 100,
          proof: x.position,
        })),
      ),
    ).toMatchObject({ path: 'L2', indices: [0] });
  },
);

it('S4C-M6-17 33 人以上跨日且含手工覆盖', async () => {
  ctx.chat = [message('第二天，大家到了学校。')];
  const many = Object.fromEntries(Array.from({ length: 36 }, (_, i) => ['同学' + i, 'pajamas']));
  ctx.chatMetadata[WARDROBE_META_OVERRIDE_KEY] = many;
  await auto(0, []);
  expect(readWardrobeFloorDelta(ctx.chat[0])?.reset).toBe('day');
  expect(replayChat().entries.some((e) => e.name === '同学33' && e.outfit.includes('pajamas'))).toBe(false);
  expect(Object.keys(many)).toHaveLength(36);
});

it('S4C-M6-18 轻微袖型疑点或可唯一修复的方向反转', async () => {
  const segments = seg('甲方拉住乙方的手臂。');
  const t = collectEvidence({ segments, actors: ['甲方', '乙方'] });
  const x = frame('1girl, 1boy', ['girl, target#pulling arm', 'boy, source#pulling arm']);
  const fixed = previewFloor(t, { changes: [], images: [x] }).images[0];
  expect(fixed.characters[0].tag).toContain('source#pulling arm');
  expect(candidateAt(t, fixed).blocked).toBe(false);
  ctx.chat[1] = message(segments[0].text);
  await auto(1, [x]);
  expect(flag(1)).toBe('auto');
  await auto(0, [f('girl, short sleeve blouse')]);
  expect(flag(0)).toBe('auto');
});

it('S4C-M6-19 生成后正文改变导致旧回执晚到', async () => {
  await auto(0, [f()]);
  const tag = parseImageTags(ctx.chat[0].mes)[0];
  expect(flag(0)).toBe('auto');
  const receipt = captureDispatch('story', { messageId: 0, swipeId: 0, seq: 0 }, promptHash(tag), 'root')!;
  const result = {};
  resultProofs.set(result, receipt);
  expect(assertActiveReceipt(result)).toBe(receipt);
  ctx.chat[0].mes += '剧情已改变。';
  expect(() => assertActiveReceipt(result)).toThrow();
});

it('S4C-M6-20 旧协议解剖、人数、视点及隐私防线', async () => {
  expect([projectionPolicy.nextMode, shotPolicy.mode, factPolicy.mode, continuityPolicy.mode]).toEqual(
    Array(4).fill('enforced'),
  );
  expect(continuityPolicy.reviewPolicy).toBe(true);
  expect(continuityPolicy.deadlineExperiment).toBe(false);
  const x = lintAndFixFrame(
    '1girl, pov',
    '',
    [{ name: '甲方', tag: '1girl, leg lock, spread legs', nl: '' }],
    'portrait',
  );
  expect(x.characters[0].tag).not.toContain('spread legs');
  await auto(0, [f()]);
  expect(JSON.stringify(reports())).not.toContain(ctx.chat[0].mes);
});

// Optional paired local CPU benchmark. No host calls, generation or timers in the timed path.
function measureReplay() {
  const saved = witnessPolicy.mode;
  const rows = samples.map((s) => ({ segments: seg(...s.paragraphs), seed: s.input }));
  const run = (mode: typeof saved) => {
    witnessPolicy.mode = mode;
    const start = performance.now();
    for (const { segments, seed } of rows) {
      const tape = collectEvidence({ segments, actors: ['甲', '乙'] });
      const x = frame('1girl, pov, medium shot', ['girl, black hair, ' + seed]);
      x.characters[0].name = '甲';
      const plan = { changes: [], images: [x] };
      const view = previewFloor(tape, plan, {
        wardrobe: { profiles: [], swipe: 0, segments, history: { entries: [], continuing: false } },
      });
      candidateAt(tape, view.images[0]);
    }
    return performance.now() - start;
  };
  const diff: number[] = [];
  try {
    for (let i = 0; i < 110; i++) {
      const d = i % 2 ? run('enforced') - run('off') : -run('off') + run('enforced');
      if (i >= 10) diff.push(d);
    }
    diff.sort((a, b) => a - b);
    process.stdout.write(
      'S4C local ' +
        rows.length +
        ' x 100 paired batches, ms delta p50=' +
        diff[49].toFixed(2) +
        ' p95=' +
        diff[94].toFixed(2) +
        '\n',
    );
  } finally {
    witnessPolicy.mode = saved;
  }
}
