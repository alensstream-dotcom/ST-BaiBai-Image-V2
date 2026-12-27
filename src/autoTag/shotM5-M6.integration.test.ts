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
const street = 'light beige trench coat, cream knit sweater, blue skinny jeans, white socks, black shoes';
const home = 'oversized cream knit sweater, loose cotton home shorts';
const entry = (outfit: string, name = '甲方') => ({
  name,
  outfit,
  floor: 0,
  source: 'floor' as const,
  state: parseOutfit(outfit),
});
function dress(text: string, raw = street, tags = ['girl'], wardrobe = '', events: StoryEvent[] = []) {
  const plan: ImagePlan = {
    images: tags.map((t) => frame('1girl, full body', [t])),
    changes: [],
    wardrobe: wardrobe ? { 甲方: wardrobe } : {},
    events,
  };
  const history = { entries: [entry(raw)], continuing: false };
  const delta = reconcileWardrobe({ history, profiles: [], segments: seg(text), plan, swipe: 0 })!;
  return {
    delta,
    tag: plan.images[0]?.characters[0].tag,
    patch: delta?.states?.甲方,
    final: delta?.entries.甲方 ?? raw,
  };
}

const tape = (...s: string[]) => collectEvidence({ segments: seg(...s), actors: ['甲方', '乙方'] });
const fix = (f: ImageInsertion, patch: object, text = '甲方站着。', nl = true, clean = f) =>
  vetFixes(tape(text), [clean], [f], JSON.stringify({ fixes: [{ index: 0, ...patch }] }), new Set([0]), nl);
const replacement = (tag: string) => ({ characters: [{ name: '甲方', tag }] });
const run = (images: ImageInsertion[], response = '{}') => {
  config.groundingVerify = true;
  ask.mockResolvedValueOnce(JSON.stringify({ images })).mockResolvedValueOnce(response);
  return requestFloorTags(0, {});
};
function reproject(second: string) {
  const segments = seg('甲方站着。', second),
    history = { entries: [entry('white shirt')], continuing: false };
  const frames = [
    frame('1girl, full body', ['girl, white shirt']),
    frame('1girl, full body', ['girl, white shirt'], 2),
  ];
  const t = tape(...segments.map((s) => s.text));
  const v = vetFixes(
    t,
    frames,
    frames,
    JSON.stringify({ fixes: [{ index: 0, ...replacement('girl, red shirt') }] }),
    new Set([0]),
  );
  return previewFloor(
    t,
    { images: v.images, changes: [] },
    { wardrobe: { history, segments, profiles: [], swipe: 0, original: frames } },
  );
}
it('S4B-M5-01 F25 oversized 换 loose、拟删旧衣', () => {
  const clean = frame('1girl, full body', ['girl, oversized cream knit sweater, home shorts']);
  const f = copyFrames([clean])[0];
  f.characters[0].tag += ', trench coat';
  const r = fix(f, replacement('girl, loose cream knit sweater, home shorts'), '甲方换家居服。', true, clean);
  expect(r.images[0].characters[0]).toMatchObject({
    tag: 'girl, loose cream knit sweater, home shorts',
    suppressHistory: ['outer'],
  });
  expect(
    fix(f, replacement('girl, loose cream knit sweater, slender waist')).images[0].characters[0].tag,
  ).not.toContain('slender');
});
it('S4B-M5-02 规划短裤，补丁擅改长裤，历史牛仔', () => {
  const f = frame('1girl, full body', ['girl, blue jeans']);
  const raw = frame('1girl, full body', ['girl, home shorts']);
  expect(
    fix(f, replacement('girl, black pants'), '甲方换家居服。', true, raw).images[0].characters[0].tag,
  ).toContain('home shorts');
  expect(dress('甲方换家居服。', street, ['girl, home shorts']).final).not.toContain('jeans');
});
it('S4B-M5-03 核验只改早镜，后段真实再换', () => {
  const v = reproject('甲方换上浴袍。');
  expect(v.delta?.entries.甲方).toContain('bathrobe');
  expect(v.delta?.entries.甲方).not.toContain('red shirt');
});
it('S4B-M5-04 核验改一帧，另一帧同款同阶段', () => {
  const v = reproject('甲方等着。');
  expect(v.images[1].characters[0].tag).toContain('red shirt');
  expect(v.delta?.entries.甲方).toContain('red shirt');
});
it('S4B-M5-05 核验把衣物遮挡移除并新加身体特征', () => {
  const f = frame('1girl, full body', ['girl, oversized coat']);
  const r = fix(f, replacement('girl, slender waist'));
  expect(r.images[0].characters[0].tag).toBe(f.characters[0].tag);
});
it('S4B-M5-06 夜灯修正同时有合法 NL', () => {
  expect(
    fix(
      frame('1girl, morning', ['girl'], 1, 'Morning sunlight.'),
      { tag: '1girl, night, warm lamp', nl: 'A lamp shines at night.' },
      '夜晚。',
    ).images[0],
  ).toMatchObject({ tag: '1girl, night, warm lamp', nl: 'A lamp shines at night.' });
});
it('S4B-M5-07 缺 NL、关闭 NL、夹子标签', () => {
  const f = frame('1girl', ['girl'], 1, 'She waits.');
  expect(fix(f, { tag: '1girl, night' }).images[0].nl).toBe(f.nl);
  expect(fix(f, { tag: '1girl, night' }, '夜晚。', false).images[0].nl).toBe('');
  expect(fix(f, { tag: '1girl, night', nl: '<tag>x</tag>' }).rejected).toEqual([0]);
});
it('S4B-M5-08 小数、重复 index，角色换序和未知角色', () => {
  const a = frame('2girls', ['girl', 'girl']);
  for (const fixes of [
    [{ index: 0.5, tag: 'night' }],
    [
      { index: 0, tag: 'night' },
      { index: 0, tag: 'day' },
    ],
    [{ index: 0, characters: [...a.characters].reverse() }],
    [{ index: 0, ...replacement('girl') }],
  ])
    expect(vetFixes(tape('两人对视。'), [a], [a], JSON.stringify({ fixes }), new Set([0])).appliedCount).toBe(
      0,
    );
});
it('S4B-M5-09 有且只有一个高风险早拍', () => {
  const segments = seg('甲方伸手。', '下一幕哨兵。');
  const t = tape(...segments.map((s) => s.text));
  const images = [frame('1girl, reaching out'), frame('1girl, SENTINEL', ['girl'], 2)];
  const x = buildGroundingVerifyMessages({
    segments,
    tape: t,
    images,
    nlOn: true,
    lockedSize: null,
    allowedIndices: new Set([0]),
    cutoff: 'P1',
  });
  expect(JSON.stringify(x)).not.toMatch(/SENTINEL|哨兵/);
  expect(evidenceWindow(segments, 'P1', t).text).toContain('伸手');
});
it('S4B-M5-10 同 P 不同 beat 或不同 scope', () => {
  const text = '甲方伸手，甲方握手。';
  const t = tape(text);
  const images = [
    frame('1girl, reaching out'),
    frame('1girl, handshake'),
    { ...frame('1girl, reaching out'), world: 'nonreal' as const },
  ];
  const risks = lintStoryConsistency({ plan: { images, changes: [] }, segments: seg(text), tape: t }).risks;
  expect(
    chooseVerification(
      images,
      [...risks, { index: 0, position: 'P1', weight: 100, level: 2, proof: 'P1', code: 'PHASE_CONFLICT' }],
      true,
      t,
    ).indices,
  ).toEqual([0]);
});
it('S4B-M5-11 核验引入新跨帧矛盾', () => {
  const r = fix(
    frame('1girl, full body, morning', ['girl, white shirt']),
    { tag: '1girl, full body, night', ...replacement('girl, clenched fists, blue shirt') },
    '甲方在夜晚站着。',
  );
  expect(r.partial).toEqual([0]);
  const old = frame('1girl, full body, daylight', ['girl, white shirt']);
  const next = frame('1girl, full body, night', ['girl, blue shirt'], 1, 'Night falls.');
  const recovered = independentRevision(
    tape('甲方看着门外。', '甲方依旧站在阳光下。'),
    old,
    old,
    next,
    [{ index: 1, position: 'P2', weight: 70, level: 2, code: 'TIME_JUMP', proof: 'P1' }],
    false,
  );
  expect(recovered?.image.characters[0].tag).toContain('blue shirt');
  expect(recovered?.image.tag).toBe(old.tag);
  expect(recovered?.image.nl).toBe('');
  expect(r.images[0].tag).toContain('night');
  expect(r.images[0].characters[0].tag).toBe('girl, blue shirt');
});
it('S4B-M5-12 弱模型无事件、坏行、未知 op、坏 P', () => {
  for (const events of [
    undefined,
    [{}, null, { op: 'unknown', p: 'P1' }, { op: 'scene', p: 'P77', value: 'day' }],
  ]) {
    const p = parseImagePlan(JSON.stringify({ images: [frame()], events }), seg('甲方等待。'), 0, 6);
    expect(p.images).toHaveLength(1);
    expect(p.events ?? []).toEqual([]);
  }
});
it('S4B-M5-13 七类旧事件有效与伪引用并存', () => {
  const rows = ['wear', 'takeOff', 'condition', 'scene', 'break', 'world', 'handoff'].map((op, i) => ({
    p: 'P' + (i + 1),
    op,
    what: op === 'world' ? 'real' : op === 'wear' ? 'shirt' : 'camera',
    who: '甲方',
    to: '乙方',
    q: '确认',
  }));
  const segments = seg(...rows.map(() => '甲方确认。'));
  const events = parseStoryEvents([...rows, { ...rows[0], q: '伪引用' }], segments);
  expect(events).toHaveLength(7);
  expect(collectEvidence({ segments, events }).points.flatMap((p) => p.events.map((e) => e.op))).toEqual(
    rows.map((r) => r.op),
  );
});
it('S4B-M5-14 L0 无风险、groundingVerify 关闭、单槽', async () => {
  await run([frame()]);
  expect(ask).toHaveBeenCalledTimes(1);
  config.groundingVerify = false;
  ask.mockReset().mockResolvedValue(JSON.stringify({ images: [frame('2girls')] }));
  await requestFloorTags(1, {});
  config.groundingVerify = true;
  await requestSlotTag(0, 0);
  expect(ask).toHaveBeenCalledTimes(2);
});
it('S4B-M5-15 六候选多个高风险', async () => {
  ctx.chat[0] = message(Array.from({ length: 6 }, (_, i) => '甲方在夜晚等待第' + i + '分钟。').join('\n'));
  await run(Array.from({ length: 6 }, (_, i) => frame('1girl, morning', ['girl'], i + 1)));
  expect(ask).toHaveBeenCalledTimes(2);
  expect(ask.mock.calls[1][0].at(-1)?.content.match(/=== 候选帧 #\d/g)?.length).toBe(1);
});
it('S4B-M5-16 核验超时、空响应、解析失败', async () => {
  for (const [i, response] of ['', 'bad', 'timeout'].entries()) {
    ctx.chat[i] = message('甲方伸手。');
    config.groundingVerify = true;
    ask.mockResolvedValueOnce(JSON.stringify({ images: [frame('1girl, handshake')] }));
    if (i === 2) ask.mockRejectedValueOnce(new DOMException('timeout', 'TimeoutError'));
    else ask.mockResolvedValueOnce(response);
    await requestFloorTags(i, {});
    expect(flag(i)).toBeNull();
    expect(parseImageTags(ctx.chat[i].mes)).toHaveLength(1);
  }
});
it('S4B-M5-17 短时限实验关闭，渠道240秒/16384', () => {
  expect(continuityPolicy.deadlineExperiment).toBe(false);
  expect(deadlineMs('L2', 240)).toBe(180000);
  expect(verifyLimits({ timeoutSec: 240, maxTokens: 16384 })).toEqual({ timeoutSec: 180, maxTokens: 12288 });
  expect(verifyLimits({ timeoutSec: 75, maxTokens: 4096 })).toEqual({ timeoutSec: 75, maxTokens: 4096 });
});
it('S4B-M5-18 超长前楼和六帧千段', () => {
  const segments = seg('甲方在走廊换戏服。', ...Array(999).fill('甲方走路。'));
  const t = collectEvidence({ segments, actors: ['甲方'] });
  expect(new TextEncoder().encode(planningEvidence(segments)).length).toBeLessThanOrEqual(1200);
  const w = evidenceWindow(segments, 'P1000', t);
  expect(w.addedBytes).toBeLessThanOrEqual(1600);
  expect(w.text).toContain('换戏服');
});
it('S4B-M5-19 历史仅有换装后注解，无旧图原文', () => {
  const r = dress('甲方换家居服。', street, [], '');
  expect(r.patch?.layers.outer?.state).toBe('stale');
  expect(r.final).not.toContain('trench coat');
});

const man = () => frame('1boy, full body', ['boy, black hair']);
const auto = (
  i: number,
  images: ImageInsertion[],
  changes: unknown[] = [],
  wardrobe?: Record<string, string>,
) => {
  ask.mockResolvedValueOnce(JSON.stringify({ images, changes, wardrobe }));
  return requestFloorTags(i, {});
};
const floor = async (i: number, text: string, tag: string) => {
  ctx.chat[i] = message(text);
  await auto(i, [frame('1girl, full body', [tag])]);
  return first(i).characters![0].tag;
};
it('S4B-M6-01 两个相邻楼逆序返回', async () => {
  const slow = deferred<string>();
  ask.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(plan('silver'));
  const a = requestFloorTags(0, {});
  await vi.waitFor(() => expect(ask).toHaveBeenCalledOnce());
  const b = requestFloorTags(1, {});
  expect(ask).toHaveBeenCalledOnce();
  slow.finish(plan());
  await Promise.all([a, b]);
  expect(first(1).characters?.[0].tag).toContain('black hair');
  expect(charTagsBeforeFloor(2)).toHaveLength(1);
  expect(flag(1)).toBe('auto');
});
it('S4B-M6-02 生成中角色页改别名、外貌或覆盖', async () => {
  for (const mode of ['alias', 'outfit', 'hair']) {
    ctx = createContext();
    ask.mockReset();
    const late = deferred<string>();
    ask.mockReturnValueOnce(late.promise);
    const p = requestFloorTags(0, {});
    await vi.waitFor(() => expect(ask).toHaveBeenCalledOnce());
    if (mode === 'outfit') ctx.chatMetadata[WARDROBE_META_OVERRIDE_KEY] = { 林雪: 'pink shirt' };
    else {
      ctx.chatMetadata.baibai_image_char_tags = {
        entries: [
          { name: '林雪', aliases: mode === 'alias' ? ['小林'] : [], fields: { hair: 'brown hair' } },
        ],
      };
      hydrateCharTags();
    }
    late.finish(plan());
    await p;
    expect(ctx.saveChat).not.toHaveBeenCalled();
    expect(flag(0)).toBeNull();
  }
});
it('S4B-M6-03 swipe A/B 再切回 A', async () => {
  await floor(0, '甲方穿上蓝衬衫。', 'girl, blue shirt');
  const a = ctx.chat[0];
  const b = message('甲方穿上红衬衫。');
  b.swipe_id = 1;
  b.swipes = [a.mes, b.mes];
  ctx.chat[0] = b;
  await auto(0, [frame('1girl, full body', ['girl, red shirt'])]);
  expect(wardrobeStateBeforeFloor(ctx.chat, 1)[0].outfit).toContain('red');
  ctx.chat[0] = a;
  expect(wardrobeStateBeforeFloor(ctx.chat, 1)[0].outfit).toContain('blue');
  expect(first(0).characters![0].tag).not.toContain('red shirt');
});
it('S4B-M6-04 删前楼或复制分支再编辑', async () => {
  await floor(1, '甲方穿上蓝衬衫。', 'girl, blue shirt');
  const cloned = structuredClone(ctx.chat);
  const a = branchKeys(ctx.chat, 2);
  cloned[0].mes = '另一条时间线。';
  expect(branchKeys(cloned, 2)[1]).not.toBe(a[1]);
  expect(wardrobeHistory(cloned, 2).looks ?? []).toEqual([]);
  cloned.shift();
  expect(branchKeys(cloned, 1)[0]).not.toBe(a[1]);
  ctx.chat[0].mes = '切换剧情。';
  expect(flag(1)).toBeNull();
});
it('S4B-M6-05 纯图签变动与正文实质变化', async () => {
  for (const change of [true, false]) {
    ctx = createContext();
    ask.mockReset();
    const slow = deferred<string>();
    ask.mockReturnValueOnce(slow.promise);
    const task = requestFocusedFloorTags(0, { lines: [0], snapshot: ctx.chat[0].mes });
    await vi.waitFor(() => expect(ask).toHaveBeenCalledOnce());
    ctx.chat[0].mes = change ? '剧情变为他人抵达。' : ctx.chat[0].mes + '\n' + serializeImageTag(man());
    slow.finish(plan());
    await task;
    expect(ctx.saveChat).toHaveBeenCalledTimes(change ? 0 : 1);
    if (!change) expect(parseImageTags(ctx.chat[0].mes)).toHaveLength(2);
  }
});
it('S4B-M6-06 单槽被拒和选区无合法候选', async () => {
  await floor(0, '甲方站着。', 'girl, pink coat');
  expect(flag(0)).toBe('auto');
  const old = structuredClone(ctx.chat[0]);
  ask.mockResolvedValue(JSON.stringify({ images: [man()], wardrobe: { 甲方: 'black shirt' } }));
  await requestSlotTag(0, 0);
  await requestFocusedFloorTags(0, { lines: [0], snapshot: ctx.chat[0].mes });
  expect(ctx.chat[0]).toEqual(old);
  expect(flag(0)).toBeNull();
});
it('S4B-M6-07 去除首槽，同 hash 余两帧', async () => {
  await auto(0, [man(), frame(), frame()]);
  const tags = parseImageTags(ctx.chat[0].mes);
  expect(tags).toHaveLength(2);
  expect(promptHash(tags[0])).toBe(promptHash(tags[1]));
  expect([0, 1, 2].map((i) => consumeAutoGenerate('story', 0, 0, i))).toEqual(['auto', 'auto', null]);
  expect(reports()[0].shots?.stages.saved?.frames).toEqual([2, 3]);
  config.groundingVerify = true;
  ctx.chat[1] = message('甲方在夜晚等待。');
  ask
    .mockResolvedValueOnce(JSON.stringify({ images: [man(), frame('1girl, morning')] }))
    .mockResolvedValueOnce(
      JSON.stringify({
        fixes: [
          { index: 0, tag: '1girl, corrupted' },
          { index: 1, tag: '1girl, night' },
        ],
      }),
    );
  await requestFloorTags(1, {});
  const user = ask.mock.calls.at(-1)?.[0].at(-1)?.content;
  expect(user).toContain('候选帧 #1');
  expect(user).not.toContain('候选帧 #0');
  expect(first(1).tag).toBe('1girl, night');
  expect(
    reports().some(
      (r) => r?.shots?.stages.accepted?.frames[0] === 2 && r.shots.stages.returned?.frames[0] === 2,
    ),
  ).toBe(true);
  expect(flag(1)).toBe('auto');
});
it('S4B-M6-08 保存失败或提交后用户已换楼', async () => {
  ctx.saveChat.mockRejectedValueOnce(new Error('disk'));
  await auto(0, [frame()]);
  expect(flag(0)).toBeNull();
  const slow = deferred<void>();
  ctx.saveChat.mockReturnValueOnce(slow.promise);
  const a = auto(1, [frame()]);
  await vi.waitFor(() => expect(ctx.saveChat).toHaveBeenCalledTimes(2));
  ctx.chat[1].swipe_id++;
  slow.finish();
  await a;
  expect(flag(1)).toBeNull();
  expect(reports().every((r) => !r.saved)).toBe(true);
});
it('S4B-M6-09 无合格女主时零派发、零写账、零自动重试', async () => {
  ctx.chat[0] = message('两个男人在夜里交谈。');
  const old = structuredClone(ctx.chat[0]);
  await auto(0, [man(), frame('no humans, night', [])], JSON.parse(plan()).changes, { 甲方: 'old coat' });
  expect(flag(0)).toBeNull();
  expect(ctx.chat[0]).toEqual(old);
  expect(ask).toHaveBeenCalledOnce();
  expect(reports()[0].shots?.stages.selected?.count).toBe(0);
});
it('S4B-M6-10 同槽提示词变化使旧许可失效，重写仅授权一次', async () => {
  await auto(0, [frame()]);
  ctx.chat[0].mes = ctx.chat[0].mes.replace('medium shot', 'portrait');
  expect(flag(0)).toBeNull();
  ask.mockResolvedValueOnce(JSON.stringify({ images: [frame('1girl, close-up')] }));
  await requestSlotTag(0, 0);
  expect(flag(0)).toBe('force');
  expect(flag(0)).toBeNull();
});
it('S4B-M6-11 前景男主与背景女性被拦截，原图槽与角色档保持不变', async () => {
  const old = serializeImageTag(man());
  ctx.chat[0].mes += '\n' + old;
  ask.mockResolvedValueOnce(
    JSON.stringify({ images: [frame('1girl, 1boy', ['girl, background', 'boy, foreground'])] }),
  );
  await requestFloorTags(0, { replace: true });
  expect(parseImageTags(ctx.chat[0].mes)).toEqual([old]);
  expect(flag(0)).toBeNull();
  expect(ctx.chat[0].extra).toEqual({});
});
it('S4B-M6-12 F03→06→08→09→10 人物服装连贯链', async () => {
  await floor(0, '甲方出现。', 'girl, red hair, green eyes, one side up, open cream blazer');
  const next = await floor(1, '甲方回过头。', 'girl, gold hair, blue eyes, buttoned black blazer');
  expect(next).toContain('red hair');
  expect(next).toContain('one side up');
  expect(next).toContain('green eyes');
  expect(next).toContain('open cream blazer');
  expect(charTagsBeforeFloor(2)).toHaveLength(0);
  const s = '甲方揽着乙方的颈，乙方掐住甲方的腰。';
  ctx.chat[2] = message(s);
  await auto(2, [frame('2girls', ['girl, pinching waist', 'girl'])]);
  expect(flag(2)).toBeNull();
  const f = frame('2girls', ['girl, pinching waist', 'girl']);
  expect(
    lintStoryConsistency({ segments: seg(s), tape: tape(s), plan: { images: [f], changes: [] } }).risks.some(
      (r) => r.code === 'ACTION_REVERSED',
    ),
  ).toBe(true);
});
it('S4B-M6-13 F20→21→22→23 戏服通话及镜面', async () => {
  await floor(0, '甲方换戏服，造型师做了齐刘海。', 'girl, blue dress, black hair');
  const f = await floor(1, '镜头切到电话那头，甲方拿着手机。', 'girl, holding phone');
  expect(f).toContain('blunt bangs');
  expect(f).toContain('blue dress');
  const g = await floor(2, '甲方像梦游一样走向镜子。', 'girl, reflection');
  expect(g).toContain('blue dress');
  expect(flag(1)).toBe('auto');
  expect(flag(2)).toBe('auto');
});
it('S4B-M6-14 F24→25 早跑、家居、洗浴、睡袍，再模拟下一楼', async () => {
  await floor(0, '甲方晨跑。', 'girl, ' + street);
  const a = await floor(1, '甲方换了套家居服。', 'girl, ' + home);
  expect(a).not.toMatch(/trench coat|jeans/);
  const b = await floor(2, '甲方洗完澡披浴巾。', 'girl');
  expect(b).not.toMatch(/trench coat|jeans/);
  const c = await floor(
    3,
    '甲方披着浴巾走出来，床上摆着睡袍，甲方穿了起来。',
    'girl, navy school blazer, white shirt',
  );
  expect(c).not.toMatch(/blazer|shirt/);
  expect(c).toContain('nightgown');
  expect(await floor(4, '甲方坐下。', 'girl, school blazer')).not.toMatch(/school|trench coat|jeans/);
  const branch = ctx.chat;
  ctx.chat = [branch[0], message('甲方继续晨跑。')];
  expect(wardrobeStateBeforeFloor(ctx.chat, 2)[0].outfit).toContain('trench coat');
  ctx.chat = branch;
  expect(wardrobeStateBeforeFloor(ctx.chat, 5)[0].outfit).not.toContain('trench coat');
});
it('S4B-M6-15 策略 off 再启用及坏版本元数据', () => {
  const orig = shotPolicy.mode;
  try {
    shotPolicy.mode = 'off';
    expect(shotsEnabled()).toBe(false);
    expect(continuityPolicy.nextMode).toBe('enforced');
    expect(selectShots([man()], seg('男人在门外。'), 1)).toHaveLength(1);
    expect(collectEvidence({ segments: seg('他梦里也没奢望。') }).points[0].away).toBe(false);
    shotPolicy.mode = 'enforced';
    expect(selectShots([man()], seg('男人在门外。'), 1)).toEqual([]);
    const m = message('甲方');
    m.extra[BBI_WARDROBE_EXTRA_KEY] = { v: 99, looks: [{ name: '甲方', hair: 'green hair' }] };
    expect(readWardrobeFloorDelta(m)).toBeNull();
  } finally {
    shotPolicy.mode = orig;
  }
});
it('S4B-M6-16 全套回放并重复打乱候选', () => {
  const cases = JSON.parse(readFileSync(new URL('./shotReplay.test.json', import.meta.url), 'utf8'))
    .cases as { id: string; lines: string[] }[];
  expect(cases).toHaveLength(16);
  for (const sample of cases) {
    const segments = seg(...sample.lines);
    const t = collectEvidence({ segments, actors: ['甲', '乙', '丙'] });
    const raw = segments.flatMap((_, i) => [
      frame('1girl, full body', ['girl, blue shirt'], i + 1),
      { ...man(), position: 'P' + (i + 1) },
    ]);
    const replay = (all: ImageInsertion[]) => {
      const frames = selectShots(all, segments, 6);
      const data = previewFloor(
        t,
        { images: frames, changes: [] },
        { wardrobe: { profiles: [], segments, swipe: 0, history: { entries: [], continuing: false } } },
      );
      const risks = lintStoryConsistency({
        plan: { images: data.images, changes: [] },
        tape: t,
        segments,
      }).risks;
      expect(
        new Set(risks.map(({ index, code, actor, edge }) => JSON.stringify([index, code, actor, edge]))).size,
      ).toBe(risks.length);
      return [data.delta, data.images.map((i) => i.position).sort()];
    };
    expect(replay(raw), sample.id).toEqual(replay(raw.reverse()));
  }
});
