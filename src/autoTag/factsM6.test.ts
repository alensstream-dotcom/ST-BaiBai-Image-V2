import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { requestFloorTags, requestFocusedFloorTags, requestSlotTag } from './runner';
import { clearAutoGenerateFlags, consumeAutoGenerate } from '@/floor/autoGenerate';
import { beginLlm, records, resetHistory, type LlmRecord } from '@/state/history';
import { parseImageTags, parseImageTagContent } from '@/st/imageTagRegex';
import { charTagsBeforeFloor, hydrateCharTags, setGlobalCharTagSource } from '@/state/charTags';
import { BBI_WARDROBE_EXTRA_KEY, readWardrobeFloorDelta, wardrobeStateBeforeFloor } from './wardrobe';
import type { ImageInsertion } from './protocol';
import { reconcileWardrobe } from './wardrobePlan';
import { parseOutfit } from './wardrobeLayers';
import { wardrobeHistory, WARDROBE_META_OVERRIDE_KEY } from './wardrobe';
import type { ImagePlan, StoryEvent } from './protocol';
import { collectEvidence, planningEvidence } from './storyEvidence';
import {
  independentRevision,
  selectShots,
  chooseVerification,
  continuityPolicy,
  copyFrames,
  deadlineMs,
  previewFloor,
  verifyLimits,
  vetFixes,
} from './frameDecision';
import { parseImagePlan, parseStoryEvents } from './protocol';
import { buildGroundingVerifyMessages, evidenceWindow } from './groundingVerifier';
import { lintStoryConsistency } from './storyConsistencyLint';
import { shotPolicy, shotsEnabled } from './visibilityMask';
import { branchKeys } from '../state/charIdentity';
import { promptHash } from '../floor/storage';
import { readFileSync } from 'node:fs';
import { serializeImageTag } from '../st/imageTagRegex';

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
import { factPolicy } from './visibilityMask';
import { captureDispatch } from '../floor/autoGenerate';
import { readState, mergeWardrobe } from './wardrobeLayers';
const entry = (outfit: string) => ({
  outfit,
  state: parseOutfit(outfit),
  floor: 0,
  source: 'floor' as const,
});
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
const named = (name: string, tag: string, p = 1) => {
  const f = frame('1girl, full body', [tag], p);
  f.characters[0].name = name;
  return f;
};
async function simulate() {
  ctx = createContext();
  ctx.chat = [];
  clearAutoGenerateFlags();
  ask.mockReset();
  resetHistory();
  hydrateCharTags();
  const result: string[] = [];
  const ids: string[] = [];
  for (let n = 1; n <= 25; n++) {
    const bucket = cases.filter((x) => Number(x.anchor.slice(1, 3)) === n);
    ids.push(...bucket.map((x) => x.anchor));
    const parts = bucket.flatMap((x) => x.segments);
    const text = parts.length ? parts.map((p) => p.text).join('\n') : '甲在路边停下脚步。';
    ctx.chat.push(message(text));
    const fs = bucket
      .filter((x) => x.anchor !== 'F02-00')
      .map((x) => {
        const line = parts.findIndex((p) => p.id === x.cutoff) + 1;
        const f = named(n === 25 && x.anchor.endsWith('03') ? '丙' : '甲', 'girl, ' + x.signals[0], line);
        if (x.anchor === 'F18-02') {
          f.characters[0].tag = "girl, target#holding another's wrist";
          f.characters.push({ name: '乙', tag: "boy, source#holding another's wrist", nl: '' });
          f.tag = '1girl, 1boy, medium shot';
        }
        return f;
      });
    if (!bucket.length) fs.push(named('甲', 'girl, brown hair'));
    if (n === 12) continue;
    await auto(n - 1, fs);
    const tags = parseImageTags(ctx.chat[n - 1].mes);
    for (const [seq, t] of tags.entries())
      result.push([n, promptHash(t), consumeAutoGenerate('story', n - 1, 0, seq)].join('-'));
    if (n === 2) expect(tags).toHaveLength(0);
    if (n === 18) expect(tagAt(17)).toContain('source#');
    if (n === 23) expect(tags.join(' ')).toContain('raising fist');
  }
  expect(new Set(ids).size).toBe(22);
  expect(ask).toHaveBeenCalledTimes(24);
  expect(result.length).toBeGreaterThanOrEqual(20);
  return result;
}

it('S2-M6-01 旧图', () => {
  const a = old({ 甲方: 'white shirt' });
  const b = message(serializeImageTag(frame('1girl, full body', ['girl, red skirt, red coat, boots'])));
  const c = old(
    { 甲方: 'no shoes' },
    {
      states: {
        甲方: {
          ...parseOutfit('no shoes'),
          layers: { ...parseOutfit('no shoes').layers, outer: { state: 'stale', tags: [], conditions: {} } },
        },
      },
    },
  );
  const chat = [a, b, c];
  const snapshot = JSON.stringify(chat);
  const s = wardrobeHistory(chat, 3, {}, []).entries[0];
  expect(s.outfit).toContain('red skirt');
  expect(s.outfit).not.toMatch(/red coat|boots/);
  expect(JSON.stringify(chat)).toBe(snapshot);
});
it('S2-M6-02 坏扩展', () => {
  const x = readWardrobeFloorDelta(
    old(
      { 甲方: 'red blouse, shoes' },
      {
        states: {
          甲方: {
            layers: {
              footwear: { state: 'cleared', tags: ['no shoes'] },
              top: { state: 'broken', tags: ['secret'] },
            },
            objects: [null],
          },
        },
      },
    ),
  );
  expect(x?.compatibility).toBe('invalid-extension');
  expect(x?.states?.甲方.layers.top?.tags).toEqual(['red blouse']);
  expect(x?.states?.甲方.layers.footwear?.state).toBe('cleared');
});
it('S2-M6-03 手动', () => {
  const chat = [old({ 甲方: 'red shirt, white socks, jeans' })];
  const manual = wardrobeHistory(chat, 1, { [WARDROBE_META_OVERRIDE_KEY]: { 甲方: 'blue blouse' } }, [])
    .entries[0];
  expect(manual.outfit).toContain('blue blouse');
  expect(manual.outfit).toContain('white socks');
  expect(wardrobeHistory(chat, 1, {}, []).entries[0].outfit).toContain('red shirt');
});
it('S2-M6-04 无图链', async () => {
  ctx.chat = ['甲方在门口。', '甲方脱下外套。', '甲方闭眼。', '甲方站起来。'].map(message);
  await auto(0, [frame('1girl, full body', ['girl, black coat'])]);
  await auto(1, []);
  expect(flag(1)).toBeNull();
  expect(readWardrobeFloorDelta(ctx.chat[1])?.states?.甲方.layers.outer?.state).toBe('cleared');
  await auto(2, [frame('1girl, close-up')]);
  await auto(3, [frame('1girl, full body', ['girl, black coat'])]);
  expect(tagAt(3)).not.toContain('coat');
});
it('S2-M6-05 选段', async () => {
  ctx.chat[0] = old({ 林雪: 'blue skirt' });
  const oldDelta = structuredClone(ctx.chat[0].extra);
  ask.mockResolvedValueOnce(plan());
  await requestFocusedFloorTags(0, { lines: [0], snapshot: ctx.chat[0].mes });
  expect(ctx.chat[0].extra).toMatchObject(oldDelta);
  expect(charTagsBeforeFloor(1)).toEqual([]);
  expect(parseImageTags(ctx.chat[0].mes)).toHaveLength(1);
});
it('S2-M6-06 单槽', async () => {
  await auto(0, [frame('1girl, medium shot'), frame('1girl, wide shot'), frame('1girl, close-up')]);
  const a = parseImageTags(ctx.chat[0].mes);
  const d = structuredClone(readWardrobeFloorDelta(ctx.chat[0]));
  ask.mockResolvedValueOnce(
    JSON.stringify({ images: [frame('1girl, cowboy shot')], wardrobe: { 甲方: 'boots' } }),
  );
  await requestSlotTag(0, 1);
  const b = parseImageTags(ctx.chat[0].mes);
  expect([a[0], a[2]]).toEqual([b[0], b[2]]);
  expect(b[1]).not.toBe(a[1]);
  expect(readWardrobeFloorDelta(ctx.chat[0])).toEqual(d);
});
it('S2-M6-07 切支', async () => {
  const finish = await slowRun();
  ctx.chat[0].swipe_id = 1;
  await finish();
  expect(ctx.saveChat).not.toHaveBeenCalled();
  expect(flag(0)).toBeNull();
});
it('S2-M6-08 删楼', async () => {
  await auto(0, [frame('1girl, full body', ['girl, red skirt'])]);
  ctx.chat.splice(0, 1, message('完全不同的新剧情。'));
  expect(flag(0)).toBeNull();
  await auto(0, [frame('1girl, full body', ['girl, blue skirt'])]);
  expect(tagAt(0)).toContain('blue skirt');
  expect(tagAt(0)).not.toContain('red skirt');
});
it('S2-M6-09 前缀', async () => {
  await auto(1, [frame('1girl, full body', ['girl, brown hair, green coat'])]);
  ctx.chat[0] = message('另一条支线。');
  expect(wardrobeHistory(ctx.chat, 2, {}, []).entries).toHaveLength(0);
  expect(wardrobeHistory(ctx.chat, 2, {}, []).looks ?? []).toEqual([]);
  expect(flag(1)).toBeNull();
});
it('S2-M6-10 逆序', async () => {
  const finish = await slowRun(0);
  ask.mockResolvedValueOnce(plan('brown'));
  const second = requestFloorTags(1, {});
  expect(ask).toHaveBeenCalledOnce();
  await finish();
  await second;
  expect(charTagsBeforeFloor(2)).toHaveLength(1);
  expect(tagAt(1)).toContain('black hair');
  expect(flag(1)).toBe('auto');
  expect(flag(1)).toBeNull();
});
it('S2-M6-11 编辑', async () => {
  const finish = await slowRun();
  ctx.chatMetadata.baibai_image_char_tags = {
    entries: [{ name: '林雪', aliases: ['雪'], fields: { hair: 'black hair' } }],
  };
  hydrateCharTags();
  await finish();
  expect(ctx.saveChat).not.toHaveBeenCalled();
  expect(flag(0)).toBeNull();
});
it('S2-M6-12 重排', async () => {
  await auto(0, [frame('1girl, close-up'), frame('1boy', ['boy']), frame('1girl, wide shot')]);
  const tags = parseImageTags(ctx.chat[0].mes);
  expect(tags).toHaveLength(2);
  for (const [seq, tag] of tags.entries()) {
    expect(consumeAutoGenerate('story', 0, 0, seq)).toBe('auto');
    expect(
      captureDispatch('story', { messageId: 0, swipeId: 0, seq, tag }, promptHash(tag), 'root'),
    ).toMatchObject({ seq, hash: promptHash(tag), origin: 'auto' });
  }
  expect(consumeAutoGenerate('story', 0, 0, 2)).toBeNull();
});
it('S2-M6-13 保存失败', async () => {
  ctx.saveChat.mockRejectedValueOnce(new Error('mock failure'));
  await auto(0, [frame()]);
  expect(flag(0)).toBeNull();
  expect(reports().some((r) => r?.saved)).toBe(false);
});
it('S2-M6-14 关闭', async () => {
  factPolicy.mode = 'off';
  await auto(0, [frame('1boy', ['boy'])]);
  expect(flag(0)).toBeNull();
  expect(ask).toHaveBeenCalledOnce();
  expect(continuityPolicy).toMatchObject({
    mode: 'enforced',
    nextMode: 'enforced',
    reviewPolicy: true,
    deadlineExperiment: false,
  });
  expect(shotPolicy.mode).toBe('enforced');
});
it('S2-M6-15 造型链', async () => {
  ctx.chat = [
    '甲换戏服。',
    '甲穿校服，黑长直齐刘海。',
    '甲走到巷口。',
    '甲在街上看见乙穿长筒丝袜。',
    '甲坐进车内。',
  ].map(message);
  for (let i = 0; i < 5; i++)
    await auto(i, [named('甲', 'girl, black hair, school uniform' + (i === 3 ? ', black pantyhose' : ''))]);
  expect(tagAt(2)).toContain('blunt bangs');
  expect(tagAt(3)).not.toContain('pantyhose');
  expect(
    ctx.chat
      .slice(2)
      .map((c) => c.mes)
      .join(''),
  ).not.toContain('restaurant');
});
it('S2-M6-16 多人换装', () => {
  const run = (reverse: boolean) => {
    const xs = seg('甲换家居服。', '丙披浴巾，穿上新内层和睡袍。', '丙咬唇。');
    const frames = [named('丙', 'girl', 1), named('甲', 'girl', 1), named('丙', 'girl', 3)];
    const d = reconcileWardrobe({
      history: {
        entries: [
          { ...entry('black boots'), name: '甲' },
          { ...entry('school uniform'), name: '丙' },
        ],
        continuing: false,
      },
      profiles: [],
      plan: { images: reverse ? [...frames].reverse() : frames, changes: [] },
      segments: xs,
      swipe: 0,
    });
    expect(frames[0].characters[0].tag).toContain('school uniform');
    expect(frames[2].characters[0].tag).not.toMatch(/uniform|boots/);
    expect(d?.entries.甲).not.toContain('boots');
    return d?.states;
  };
  expect(run(true)).toEqual(run(false));
});
it('S2-M6-17 影子', async () => {
  const run = async (mode: 'off' | 'shadow') => {
    ctx = createContext();
    ask.mockReset();
    resetHistory();
    hydrateCharTags();
    factPolicy.mode = mode;
    await auto(0, [frame('1girl, upper body', ['girl, skirt, boots'])]);
    return [ctx.chat[0].mes, ctx.chat[0].extra, ask.mock.calls];
  };
  expect(await run('off')).toEqual(await run('shadow'));
  expect(reports().some((r) => r?.facts?.some((d) => d.stage === 'shadow'))).toBe(true);
});
it('S2-M6-18 双轮', async () => {
  expect(await simulate()).toEqual(await simulate());
  await verifyAlley();
  if (process.env.S2_BENCH) measureLocalCost();
});

// Optional offline performance gate. Use the same 22 source windows in paired
// runs, discard warm-ups, and never put a flaky wall-clock assertion in CI.
function measureLocalCost() {
  const fixtures = cases.map((x) => {
    const segments = x.segments.map((p, sourceLine) => ({ ...p, sourceLine }));
    const f = named('甲', 'girl, ' + x.signals[0]);
    f.position = x.cutoff;
    f.sourceLine = segments.findIndex((s) => s.id === x.cutoff);
    return { segments, f };
  });
  const oldMode = factPolicy.mode;
  const results: number[] = [],
    wire: number[] = [];
  const run = (mode: 'off' | 'enforced', i: number) => {
    factPolicy.mode = mode;
    const { segments, f } = fixtures[i % fixtures.length];
    const start = performance.now();
    const tape = collectEvidence({ segments, actors: ['甲', '乙', '丙'] });
    const history = { entries: [], continuing: false };
    const plan = { images: [f], changes: [] };
    const shown = previewFloor(tape, plan, { wardrobe: { segments, profiles: [], history, swipe: 0 } });
    const lint = lintStoryConsistency({
      segments,
      tape,
      history,
      plan: { ...plan, images: shown.images },
      profiles: [],
    });
    chooseVerification(shown.images, lint.risks, true, tape);
    buildGroundingVerifyMessages({
      segments,
      cutoff: f.position,
      tape,
      images: shown.images,
      nlOn: true,
      lockedSize: null,
      constraints: lint.risks,
      onEvidenceBytes: (bytes) => {
        if (mode === 'enforced') wire.push(bytes);
      },
    });
    return performance.now() - start;
  };
  try {
    for (let i = 0; i < 110; i++) {
      const delta = i % 2 ? run('enforced', i) - run('off', i) : -(run('off', i) - run('enforced', i));
      if (i >= 10) results.push(delta);
    }
    results.sort((a, b) => a - b);
    console.log(
      'S2-COST',
      JSON.stringify({
        pairs: results.length,
        p50: results[49],
        p95: results[94],
        maxBytes: Math.max(...wire),
      }),
    );
    expect(Math.max(...wire)).toBeLessThanOrEqual(1024);
  } finally {
    factPolicy.mode = oldMode;
  }
}

// Exercise the actual runner against a hostile verifier, not just the pure window builder.
async function verifyAlley() {
  ctx = createContext();
  resetHistory();
  clearAutoGenerateFlags();
  hydrateCharTags();
  ask.mockReset();
  const scene = replay('22-01');
  ctx.chat[0] = message(scene.segments.map((p) => p.text).join('\n'));
  const f = named('甲', 'girl, turning around, clenched fists', 8);
  f.tag = '2girls, outdoors, narrow alley, medium shot'; // residual count conflict forces review despite local fist repair
  f.nl = 'She looks down the alleyway.';
  config.groundingVerify = true;
  ask.mockResolvedValueOnce(JSON.stringify({ images: [f] })).mockResolvedValueOnce(
    JSON.stringify({
      fixes: [
        {
          index: 0,
          tag: '1girl, indoors, korean bbq restaurant',
          nl: 'She is seated indoors.',
          reason: 'seated',
          characters: [{ name: '甲', tag: 'girl, seated', nl: '' }],
        },
      ],
    }),
  );
  await requestFloorTags(0, {});
  expect(ask).toHaveBeenCalledTimes(2);
  const user = ask.mock.calls[1][0].at(-1)?.content;
  expect(user).toContain('巷口');
  expect(user).not.toMatch(/FUTURE_83|烤肉店/);
  expect(JSON.stringify(first(0))).not.toMatch(/seated|restaurant|fist|indoors/);
  expect(JSON.stringify(readWardrobeFloorDelta(ctx.chat[0]))).not.toMatch(/restaurant|seated/);
  expect(flag(0)).toBe('auto');
  config.groundingVerify = false;
}
