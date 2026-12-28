import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cancelFloorTags, requestFloorTags, requestFocusedFloorTags, requestSlotTag } from './runner';
import { requestCompletion, requestViaPreset } from '@/api/client';
import { clearOuterFilterMemory, createContentFilterError } from '@/api/outerFilter';
import { BBI_V3_STATE_EXTRA_KEY, readV3FloorState } from '@/v3/storyStore';
import { clearAutoGenerateFlags, consumeAutoGenerate } from '@/floor/autoGenerate';
import { beginLlm, records, resetHistory, type LlmRecord } from '@/state/history';
import { diagnosticView } from '@/pages/history/diagnosticView';
import { parseImageTags, parseImageTagContent } from '@/st/imageTagRegex';
import {
  BBI_CHAR_EXTRA_KEY, charTagsBeforeFloor, emptyCharFields, hydrateCharTags,
  readCharTagFloorDelta, setGlobalCharTagSource,
} from '@/state/charTags';
import { BBI_WARDROBE_EXTRA_KEY, readWardrobeFloorDelta, wardrobeStateBeforeFloor } from './wardrobe';

const { ask, build, config, route } = vi.hoisted(() => ({
  route: { preset: false, channel: false, nai: true, comic: false },
  ask: vi.fn<(input: Array<{ role: string; content: string }>) => Promise<string>>(),
  build: vi.fn(async (..._args: unknown[]) => []),
  config: { pipelineVersion: 'v2', v3CallMode: 'single', enabled: true, retryCount: 0, minImages: 0, maxImages: 6, groundingVerify: false,
    autoGenerate: true, builtinVisualLibrary: false, prompts: {} },
}));
vi.mock('@/api/client', () => ({
  requestViaMainApi: async (input: Array<{ role: string; content: string }>, options: {
    validate?: (text: string) => void; source: string; onHistoryId?: (id: number) => void;
  }) => {
    options.onHistoryId?.(beginLlm({ source: options.source, messages: [], channelName: 'private', model: '', stream: false }));
    const text = await ask(input); // 模拟不支持 abort 的渠道，响应仍可迟到。
    options.validate?.(text);
    return text;
  },
  requestViaPreset: vi.fn(), requestCompletion: vi.fn(),
}));
vi.mock('@/autoTag/prompt', () => ({
  autoTagProfile: () => ({ comic: route.comic, naiCharPrompts: route.nai, nl: true, lockedSize: null }),
  buildAutoTagMessages: build, buildPresetWorldInfoScanPrompts: () => [],
}));
vi.mock('@/autoTag/presetMode', () => ({
  resolveTagGenSelection: () => ({ mode: route.preset ? 'named-preset' : 'independent', presetName: 'test' }),
}));
vi.mock('@/state/settings', () => ({
  settings: { enabled: true, autoTag: config, excludes: { customStripTags: [] } },
  getTagGenChannel: () => route.channel ? { id: 'test' } : null,
  isCurrentChatExcluded: () => false, DEFAULT_JAILBREAK_PROMPT: '',
}));

function deferred<T>() {
  let finish!: (value: T) => void;
  const promise = new Promise<T>(resolve => { finish = resolve; });
  return { promise, finish };
}
const message = (mes: string) => ({
  name: 'Narrator', mes, swipes: [mes], swipe_id: 0, is_user: false, is_system: false,
  extra: {} as Record<string, unknown>,
});
const createContext = () => ({
  chat: [message('她走到门边。'), message('她停下脚步。')],
  chatMetadata: {} as Record<string, unknown>, name1: 'Guest',
  getCurrentChatId: () => 'story', saveChat: vi.fn(async () => {}),
  eventTypes: { MESSAGE_EDITED: 'edited', MESSAGE_UPDATED: 'updated' },
  eventSource: { emit: vi.fn() },
});
let ctx: ReturnType<typeof createContext>;
const prose = 'In the quiet hallway she pauses.';
const plan = (color = 'black', shot = 'medium shot', person = 'girl, red hair, blue eyes, looking away') => JSON.stringify({
  images: [{ position: 'P1', tag: 'ink, ' + shot + ', rim light', nl: prose,
    characters: [{ name: '林雪', tag: person, nl: 'She hesitates.' }] }],
  changes: [{ name: '林雪', field: 'new', position: 'P1', fields: {
    sex: '1girl', hair: color + ' hair, long hair, smile', eyes: 'green eyes, rain', extra: 'holding bag, freckles',
  }, nl: 'Long hair.' }],
  wardrobe: { 林雪: 'white shirt' },
});
const first = (floor: number) => parseImageTagContent(parseImageTags(ctx.chat[floor].mes)[0]);
const flag = (floor: number) => consumeAutoGenerate('story', floor, 0, 0);
const reports = () => records.map(r => (r as LlmRecord).diagnostic!);
const budgets = () => vi.mocked(console.info).mock.calls.map(([s]) => String(s))
  .filter(line => line.includes('runForFloor:budget ')).map(line => JSON.parse(line.slice(line.indexOf('{'))));

beforeEach(() => {
  resetHistory();
  ctx = createContext();
  vi.stubGlobal('window', { SillyTavern: { getContext: () => ctx } });
  vi.stubGlobal('document', { querySelector: () => null });
  vi.stubGlobal('toastr', { error: vi.fn(), warning: vi.fn(), success: vi.fn(), info: vi.fn() });
  vi.spyOn(console, 'info').mockImplementation(() => {});
  config.groundingVerify = false;
  config.pipelineVersion = 'v2';
  config.v3CallMode = 'single';
  config.retryCount = 0;
  ask.mockReset();
  build.mockClear();
  clearAutoGenerateFlags();
  clearOuterFilterMemory();
  hydrateCharTags();
});
afterEach(() => {
  setGlobalCharTagSource(() => []);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('V3 runner 集成', () => {
  beforeEach(() => {
    config.pipelineVersion = 'v3';
    config.v3CallMode = 'deep';
    config.groundingVerify = true;
  });
  afterEach(() => {
    route.preset = false;
    route.channel = false;
    route.nai = true;
    route.comic = false;
  });
  function stage1(count = 1, location = '校门') {
    return JSON.stringify({
      world: { id: 'W3', name: '校园', era: 'modern' },
      identityUpdates: [{ id: 'C08', canonical: '林雪', gender: 'girl', body: { hair: 'black hair', source: 'explicit' } }],
      events: [{ id: 'e', location, actors: ['C08'], timeline: 'present', wardrobePatch: { C08: { top: 'white shirt' } } }],
      shots: Array.from({ length: count }, (_, i) => ({
        id: 'S' + i, eventId: 'e', pos: 'P' + (i + 1) + '.1', visible: ['C08'], action: '推开门',
      })),
    });
  }
  const stage2 = (tag = 'ink', shotId = 'S0') => JSON.stringify({ images: [{
    shotId, tag, characters: [{ name: '林雪', tag: 'girl, black hair' }],
  }] });
  it('双棒均记录历史，按句锚点注入并同次保存状态、首档和出图标记', async () => {
    ctx.chat[0] = message('林雪拎起书包。她转身。\n\n她推开门。');
    ask.mockResolvedValueOnce(stage1(2)).mockResolvedValueOnce(JSON.stringify({
      images: [{ shotId: 'S1', tag: 'night' }, { shotId: 'S0', tag: 'dawn' }],
    }));
    await requestFloorTags(0, { note: '从侧面看' });
    expect(build).not.toHaveBeenCalled();
    expect(records.map(r => (r as LlmRecord).source).reverse()).toEqual([
      '自动 tag · 场记分镜(第 0 楼)', '自动 tag · 视觉翻译(第 0 楼)',
    ]);
    expect(budgets()).toMatchObject([{ limit: 2, total: 2 }]);
    expect(ctx.saveChat).toHaveBeenCalledOnce();
    expect(ctx.chat[0].mes).toMatch(/她转身。\n<bbi_image>dawn[\s\S]*她推开门。\n<bbi_image>night/);
    expect(readV3FloorState(ctx.chat[0])).toMatchObject({ version: 3, floor: 0, swipe: 0, worldId: 'W3' });
    expect(charTagsBeforeFloor(1)).toMatchObject([{ name: '林雪', fields: { hair: 'black hair' } }]);
    expect(flag(0)).toBe('auto');
    expect(consumeAutoGenerate('story', 0, 0, 1)).toBe('auto');
  });
  it('双棒缺帧只保留匹配帧，不触发补翻和核验', async () => {
    config.retryCount = 5;
    ctx.chat[0] = message('第一段。\n第二段。');
    ask.mockResolvedValueOnce(stage1(2)).mockResolvedValueOnce(stage2('night', 'S1'));
    await requestFloorTags(0);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(budgets()).toMatchObject([{ limit: 2, total: 2, verification: 0 }]);
    expect(ctx.chat[0].mes).toContain('第一段。\n第二段。\n<bbi_image>night');
    expect(toastr.warning).toHaveBeenCalledWith(expect.stringContaining('缺少 1 帧'), '柏宝绘');
  });
  it.each(['single', 'deep'])('%s 不沿用旧重试次数，末棒失败不写回', async mode => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    config.v3CallMode = mode;
    config.retryCount = 5;
    if (mode === 'deep') ask.mockResolvedValueOnce(stage1());
    ask.mockResolvedValueOnce('invalid');
    await requestFloorTags(0);
    const limit = mode === 'single' ? 1 : 2;
    expect(ask).toHaveBeenCalledTimes(limit);
    expect(budgets()).toMatchObject([{ limit, total: limit }]);
    expect(ctx.saveChat).not.toHaveBeenCalled();
    expect(readV3FloorState(ctx.chat[0])).toBeNull();
  });
  describe('V3 单次分工', () => {
    beforeEach(() => {
      config.v3CallMode = 'single';
      config.retryCount = 5;
    });

    const frame = (shotId = 'S0', ref = 'C08', scene = 'sunset') => ({
      shotId, scene: [scene], nl: 'At the gate.', negative: ['blur'],
      actors: [{ ref, motion: ['waving', 'blonde hair'], nl: 'She waves.' }],
    });
    const single = (scene = 'sunset') => JSON.stringify({ ...JSON.parse(stage1()), visual: [frame('S0', 'C08', scene)] });

    it.each(['preset', 'channel'] as const)('%s 渠道只执行单次分工，无其他请求', async mode => {
      route[mode] = true;
      const request = vi.mocked(mode === 'preset' ? requestViaPreset : requestCompletion);
      request.mockClear().mockResolvedValueOnce(single());
      await requestFloorTags(0);
      expect(request).toHaveBeenCalledOnce();
      expect(ask).not.toHaveBeenCalled();
      expect(request.mock.calls[0].at(-1)).toMatchObject({ validate: expect.any(Function) });
      expect(budgets()).toMatchObject([{ total: 1, limit: 1 }]);
      expect(first(0).characters[0].tag).toContain('white shirt');
    });

    it.each([undefined, 'single', 'unknown'])('策略 %s 发一次请求并写入本楼快照、角色档案与图片', async mode => {
      if (mode === undefined) {
        Reflect.deleteProperty(config, 'pipelineVersion');
        Reflect.deleteProperty(config, 'v3CallMode');
      } else config.v3CallMode = mode;
      ask.mockResolvedValueOnce(single());
      await requestFloorTags(0);
      expect(build).not.toHaveBeenCalled();
      expect(ask).toHaveBeenCalledOnce();
      expect(records).toMatchObject([{ source: '自动 tag · V3单次分工(第 0 楼)' }]);
      expect(budgets()).toMatchObject([{ planning: 1, verification: 0, total: 1, limit: 1 }]);
      expect(ctx.saveChat).toHaveBeenCalledOnce();
      expect(readV3FloorState(ctx.chat[0])).toMatchObject({ floor: 0, worldId: 'W3', swipe: 0 });
      expect(charTagsBeforeFloor(1)).toMatchObject([{ name: '林雪', fields: { hair: 'black hair' } }]);
      expect(first(0)).toMatchObject({
        tag: '1girl, solo, sunset', nl: 'At the gate.', negative: 'blur',
        characters: [{ name: '林雪', tag: 'girl, black hair, white shirt, waving', nl: 'She waves.' }],
      });
      expect(flag(0)).toBe('auto');
    });

    it('遇到上游外审拦截后自动升档防外审脱敏补投，成功记住本聊天档位，下楼一次直发不再白撞', async () => {
      ctx.chat[0] = message('华老师看着穿校服的16岁少女站在教室门口。');
      ctx.chat[1] = message('华老师又叫住了16岁少女。');
      ask
        .mockRejectedValueOnce(createContentFilterError('上游内容审核拦截 (PROHIBITED_CONTENT)', 'blockReason: PROHIBITED_CONTENT'))
        .mockResolvedValueOnce(single())
        .mockResolvedValueOnce(single('night'));

      await requestFloorTags(0);
      expect(ask).toHaveBeenCalledTimes(2);
      // 第一次原文直发，第二次自动脱敏 T1
      expect(ask.mock.calls[0][0].at(-1)?.content).toContain('华老师');
      expect(ask.mock.calls[1][0].at(-1)?.content).not.toMatch(/老师|16岁|校服|少女/);
      expect(budgets()).toMatchObject([{ planning: 1, limit: 1, total: 1 }]);
      expect(ctx.saveChat).toHaveBeenCalledTimes(1);

      // 下一楼记住 T1 档位，直接一次脱敏直发过审，不再先撞一次
      await requestFloorTags(1);
      expect(ask).toHaveBeenCalledTimes(3);
      expect(ask.mock.calls[2][0].at(-1)?.content).not.toMatch(/老师|16岁|少女/);
      expect((records[0] as LlmRecord).source).toContain('防外审T1');
      expect(ctx.saveChat).toHaveBeenCalledTimes(2);
    });

    it('跨楼重映射同一身份，往返两界时分别注入本界发色和具体衣物，不覆盖首档', async () => {
      ctx.chat.push(message('林雪回到校园。'), message('林雪又站在银松城的城门前。'));
      ctx.chat[1] = message('林雪在银松城换上斗篷。');
      const otherWorld = { id: 'W8', name: '银松城', era: 'medieval_fantasy' };
      const school = { id: 'W3', name: '校园', era: 'modern' };
      const visit = (world: typeof school, firstVisit = false) => JSON.stringify({
        world,
        identityUpdates: [{ id: 'C99', canonical: '林雪',
          ...(firstVisit && { body: { hair: 'sky blue hair', source: 'explicit' } }) }],
        events: [{ id: 'e', actors: ['C99'],
          ...(firstVisit && { wardrobePatch: { C99: { outer: 'green cloak', dress: 'white silk dress' } } }) }],
        shots: [{ id: 'S0', eventId: 'e', pos: 'P1.1', visible: ['C99'], shotSize: 'upper body' }],
        visual: [frame('S0', 'C99')],
      });
      ask.mockResolvedValueOnce(single()).mockResolvedValueOnce(visit(otherWorld, true))
        .mockResolvedValueOnce(visit(school)).mockResolvedValueOnce(visit(otherWorld));
      for (let floor = 0; floor < 4; floor++) await requestFloorTags(floor);
      expect(ask).toHaveBeenCalledTimes(4);
      expect(ctx.saveChat).toHaveBeenCalledTimes(4);
      expect(budgets().every(b => b.total === 1 && b.limit === 1)).toBe(true);
      expect(ctx.chat.map(m => readV3FloorState(m)?.worldId)).toEqual(['W3', 'W8', 'W3', 'W8']);
      const blue = 'girl, sky blue hair, green cloak, white silk dress, waving';
      const black = 'girl, black hair, white shirt, waving';
      expect(ctx.chat.map((_, floor) => first(floor).characters[0].tag)).toEqual([black, blue, black, blue]);
      const snapshot = readV3FloorState(ctx.chat[3])!.snapshot;
      expect(snapshot.identities).toHaveLength(1);
      expect(snapshot.bodies.map(([id, b]) => [id, b.hair])).toEqual([['C08@W3', 'black hair'], ['C08@W8', 'sky blue hair']]);
      expect(charTagsBeforeFloor(4)).toMatchObject([{ name: '林雪', fields: { hair: 'black hair' } }]);
    });

    it.each(['slot', 'focus'])('%s 只写局部图片，局部世界、角色和衣橱不污染主库', async mode => {
      ask.mockResolvedValueOnce(single('morning'));
      await requestFloorTags(0);
      const msg = ctx.chat[0];
      const before = JSON.stringify(msg.extra);
      flag(0);
      const local = JSON.parse(single('night'));
      local.world = { id: 'W8', name: '港口' };
      local.identityUpdates[0].canonical = '旅客';
      local.events[0].wardrobePatch.C08.top = 'navy sweater';
      ask.mockResolvedValueOnce(JSON.stringify(local));
      if (mode === 'slot') await requestSlotTag(0, 0);
      else await requestFocusedFloorTags(0, { lines: [0], notes: { 0: '夜景' }, snapshot: msg.mes });
      expect(ask).toHaveBeenCalledTimes(2);
      expect(ctx.saveChat).toHaveBeenCalledTimes(2);
      expect(JSON.stringify(msg.extra)).toBe(before);
      expect(charTagsBeforeFloor(1).map(entry => entry.name)).toEqual(['林雪']);
      const tags = parseImageTags(msg.mes);
      expect(tags).toHaveLength(mode === 'slot' ? 1 : 2);
      expect(tags.find(tag => tag.includes('night'))).toContain('navy sweater');
      expect(tags.find(tag => tag.includes('night'))).toContain('"localOnly":true');
      expect(tags.some(tag => tag.includes('morning'))).toBe(mode === 'focus');
    });

    it('末镜截断保留已闭合镜头的实际位置与完整楼末状态，不补发', async () => {
      ctx.chat[0] = message('林雪回头。\n\n她推开门。');
      const raw = JSON.stringify({ ...JSON.parse(stage1(2)), sceneEnd: { location: '门外' },
        visual: [frame('S1'), frame('S0', 'C08', 'missing')] });
      ask.mockResolvedValueOnce(raw.slice(0, -5));
      await requestFloorTags(0);
      expect(ask).toHaveBeenCalledOnce();
      expect(parseImageTags(ctx.chat[0].mes)).toHaveLength(1);
      expect(ctx.chat[0].mes).toContain('林雪回头。\n\n她推开门。\n<bbi_image>1girl, solo, sunset');
      expect(readV3FloorState(ctx.chat[0])?.snapshot.lastScene.location).toBe('门外');
      expect(toastr.warning).toHaveBeenCalledWith(expect.stringContaining('缺少 1 帧'), '柏宝绘');
      expect(flag(0)).toBe('auto');
    });
  });

  it('0 图无角色变化也提交，后楼从刚提交的前楼继承，未配置版本同样走 V3', async () => {
    Reflect.deleteProperty(config, 'pipelineVersion');
    const firstFloor = JSON.stringify({
      world: { id: 'W7', name: '旧城' },
      events: [{ id: 'e', location: '灯塔', wardrobePatch: { 小林: { outer: '风衣' } } }], shots: [],
    });
    ask.mockResolvedValueOnce(firstFloor).mockResolvedValueOnce(JSON.stringify({
      events: [{ id: 'e', timeOfDay: '夜晚' }], shots: [],
    }));
    await Promise.all([requestFloorTags(0), requestFloorTags(1)]);
    expect(ctx.saveChat).toHaveBeenCalledTimes(2);
    expect(ctx.chat[0].mes).toBe('她走到门边。');
    expect(Object.keys(ctx.chat[0].extra)).toEqual([BBI_V3_STATE_EXTRA_KEY]);
    expect(readV3FloorState(ctx.chat[1])?.snapshot.lastScene).toMatchObject({
      worldId: 'W7', location: '灯塔', timeOfDay: '夜晚',
    });
    expect(flag(0)).toBeNull();
  });
  it.each(['slot', 'focus'])('%s 只改图片，不覆盖本楼任何角色或 V3 快照', async mode => {
    ask.mockResolvedValueOnce(stage1()).mockResolvedValueOnce(stage2());
    await requestFloorTags(0);
    const msg = ctx.chat[0];
    const before = JSON.stringify(msg.extra);
    expect(readV3FloorState(msg)?.snapshot.lastScene.location).toBe('校门');
    flag(0);
    ask.mockResolvedValueOnce(stage1(1, '新场景')).mockResolvedValueOnce(stage2('sunset'));
    if (mode === 'slot') await requestSlotTag(0, 0);
    else await requestFocusedFloorTags(0, { lines: [0], notes: { 0: '逆光' }, snapshot: msg.mes });
    expect(ctx.saveChat).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(msg.extra)).toBe(before);
    const tags = parseImageTags(msg.mes);
    expect(tags.some(t => t.includes('sunset'))).toBe(true);
    expect(tags).toHaveLength(mode === 'slot' ? 1 : 2);
    if (mode === 'slot') expect(flag(0)).toBe('force');
    else expect(tags.some(t => t.includes('ink'))).toBe(true);
  });
  it('跨段选区保留旧图，按分组末尾插入并仅标记新增槽位', async () => {
    const old = '<bbi_image>old<size>portrait</size></bbi_image>';
    const original = ['甲。', '乙。', '丙。', old, '丁。'].join('\n');
    ctx.chat[0] = message(original);
    const data = JSON.parse(stage1(2));
    data.shots[1].pos = 'P4.1';
    ask.mockResolvedValueOnce(JSON.stringify(data)).mockResolvedValueOnce(JSON.stringify({
      images: [{ shotId: 'S1', tag: 'second' }, { shotId: 'S0', tag: 'first' }],
    }));
    await requestFocusedFloorTags(0, { lines: [0, 1, 4], snapshot: original });
    expect(ctx.chat[0].mes).toContain('甲。\n乙。\n<bbi_image>first');
    expect(ctx.chat[0].mes).toContain('丁。\n<bbi_image>second');
    expect(parseImageTags(ctx.chat[0].mes)[1]).toBe(old);
    expect([0, 1, 2].map(seq => consumeAutoGenerate('story', 0, 0, seq))).toEqual(['auto', null, 'auto']);
    expect(readV3FloorState(ctx.chat[0])).toBeNull();
  });
  it('整楼在当前 swipe 写入，保存中快照失效时撤销后续出图', async () => {
    const msg = ctx.chat[0];
    msg.swipes.push(msg.mes);
    msg.swipe_id = 1;
    const slow = deferred<void>();
    ctx.saveChat.mockReturnValueOnce(slow.promise);
    ask.mockResolvedValueOnce(stage1()).mockResolvedValueOnce(stage2());
    const pending = requestFloorTags(0);
    await vi.waitFor(() => expect(ctx.saveChat).toHaveBeenCalledOnce());
    expect(readV3FloorState(msg)?.swipe).toBe(1);
    expect(msg.swipes[0]).toBe('她走到门边。');
    expect(msg.swipes[1]).toContain('<bbi_image>');
    delete msg.extra[BBI_V3_STATE_EXTRA_KEY];
    slow.finish();
    await pending;
    expect(consumeAutoGenerate('story', 0, 1, 0)).toBeNull();
    expect(ctx.eventSource.emit).not.toHaveBeenCalled();
  });
  it('允许正文重定位，保存失败回滚旧标签和快照，不发自动出图标记', async () => {
    const slow = deferred<string>();
    ask.mockResolvedValueOnce(stage1()).mockReturnValueOnce(slow.promise);
    const pending = requestFloorTags(0);
    await vi.waitFor(() => expect(ask.mock.calls.length).toBe(2));
    ctx.chat[0].mes = '新增一行。\n' + ctx.chat[0].mes;
    slow.finish(stage2());
    await pending;
    expect(ctx.chat[0].mes).toContain('新增一行。\n她走到门边。\n<bbi_image>');
    flag(0);
    const saved = JSON.stringify(ctx.chat[0]);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    ctx.saveChat.mockRejectedValueOnce(new Error('无法保存'));
    ask.mockResolvedValueOnce(stage1(1, '改动')).mockResolvedValueOnce(stage2('new'));
    await requestFloorTags(0, { replace: true });
    expect(JSON.stringify(ctx.chat[0])).toBe(saved);
    expect(flag(0)).toBeNull();
  });
  it.each(['前楼状态', '本楼状态', '取消', 'swipe'])('场记期间%s变化时停止，无下游请求或写回', async change => {
    const slow = deferred<string>();
    ask.mockResolvedValueOnce(stage1(0)).mockReturnValueOnce(slow.promise);
    await requestFloorTags(0);
    const pending = requestFloorTags(1);
    await vi.waitFor(() => expect(ask.mock.calls.length).toBe(2));
    if (change === '前楼状态') readV3FloorState(ctx.chat[0])!.snapshot.lastScene.location = '变化';
    if (change === '本楼状态') ctx.chat[1].extra[BBI_V3_STATE_EXTRA_KEY] = {};
    if (change === '取消') cancelFloorTags(1);
    if (change === 'swipe') ctx.chat[1].swipe_id++;
    slow.finish(stage1());
    await pending;
    expect(ask.mock.calls.length).toBe(2);
    expect(ctx.saveChat).toHaveBeenCalledOnce();
    expect(flag(1)).toBeNull();
  });
  it.each(['preset', 'channel'] as const)('双棒复用 %s 渠道及校验回调', async mode => {
    route[mode] = true;
    const request = vi.mocked(mode === 'preset' ? requestViaPreset : requestCompletion);
    request.mockClear().mockResolvedValueOnce(stage1()).mockResolvedValueOnce(stage2());
    await requestFloorTags(0);
    expect(request.mock.calls.length).toBe(2);
    expect(request.mock.calls.every(args => typeof (args.at(-1) as { validate?: unknown })?.validate === 'function')).toBe(true);
    expect(ctx.saveChat).toHaveBeenCalledOnce();
    expect(first(0).tag).toBe('ink');
  });
  it.each(['comic', 'other'])('%s 不使用 V3', async mode => {
    route.nai = mode !== 'other';
    route.comic = mode === 'comic';
    ask.mockResolvedValueOnce(plan());
    await requestFloorTags(0);
    expect(build).toHaveBeenCalledOnce();
    expect(readV3FloorState(ctx.chat[0])).toBeNull();
  });
});

describe('runner ownership with real protocol, state replay and message writes', () => {
  it('serializes F3 and F4 before reading the library and binds one permanent identity', async () => {
    const slow = deferred<string>();
    ask.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(plan('silver'));
    const a = requestFloorTags(0);
    await vi.waitFor(() => expect(ask).toHaveBeenCalledOnce());
    const b = requestFloorTags(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(build).toHaveBeenCalledOnce();
    slow.finish(plan());
    await Promise.all([a, b]);
    expect(ctx.saveChat).toHaveBeenCalledTimes(2);
    expect(build.mock.calls[1][5]).toContain('black hair');
    expect(readCharTagFloorDelta(ctx.chat[1])).toBeNull();
    expect(charTagsBeforeFloor(2)).toMatchObject([{ name: '林雪', fields: {
      hair: 'black hair, long hair', eyes: 'green eyes', extra: 'freckles',
    } }]);
    expect(first(1)).toMatchObject({ tag: 'ink, medium shot, rim light', nl: prose,
      characters: [{ tag: 'girl, looking away, black hair, long hair, green eyes, freckles, white shirt', nl: 'She hesitates.' }] });
    expect(flag(0)).toBe('auto');
    expect(flag(1)).toBe('auto');
  });
  it('invalidates a later floor that already read an old prefix, even when abort is ignored', async () => {
    const slow = deferred<string>();
    ask.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(plan());
    const later = requestFloorTags(1);
    await vi.waitFor(() => expect(ask).toHaveBeenCalledOnce());
    await requestFloorTags(0);
    slow.finish(plan('gold'));
    await later;
    expect(ctx.saveChat).toHaveBeenCalledOnce();
    expect(ctx.chat[1].mes).toBe('她停下脚步。');
    expect(reports()).toMatchObject([{ floor: 0, saved: true }, { floor: 1, saved: false, wardrobe: [] }]);
    expect(ctx.chat[1].extra).toEqual({});
    expect(flag(1)).toBeNull();
    expect(flag(0)).toBe('auto');
  });
  it('rejects a conflicting earlier first profile if the later floor has already committed', async () => {
    ask.mockResolvedValueOnce(plan()).mockResolvedValueOnce(plan('silver'));
    await requestFloorTags(1);
    await requestFloorTags(0);
    expect(ctx.saveChat).toHaveBeenCalledOnce();
    expect(flag(0)).toBeNull();
    expect(build.mock.calls[1][5]).toBeNull();
  });
  it('reuses the clean first appearance when regenerating this swipe, without copying its end changes', async () => {
    const old = JSON.parse(plan());
    old.changes.push({ name: '林雪', field: 'hair', value: 'white hair', position: 'P1' });
    ask.mockResolvedValueOnce(JSON.stringify(old)).mockResolvedValueOnce(plan('silver'));
    await requestFloorTags(0);
    expect(first(0).characters?.[0].tag).toContain('white hair');
    await requestFloorTags(0, { replace: true });
    expect(ctx.saveChat).toHaveBeenCalledTimes(2);
    expect(build.mock.calls[1][5]).toContain('black hair');
    expect(build.mock.calls[1][5]).not.toContain('white hair');
    expect(first(0).characters?.[0].tag).toContain('black hair');
    expect(readCharTagFloorDelta(ctx.chat[0])?.ops).toMatchObject([{ kind: 'new', fields: { hair: 'black hair, long hair' } }]);
  });
  it('suppresses only fields that cannot be timed during a local rewrite', async () => {
    const old = JSON.parse(plan());
    old.changes.push({ name: '林雪', field: 'hair', value: 'white hair', position: 'P1' });
    ask.mockResolvedValueOnce(JSON.stringify(old)).mockResolvedValueOnce(plan('silver'));
    await requestFloorTags(0);
    const original = JSON.stringify(ctx.chat[0].extra);
    await requestSlotTag(0, 0);
    expect(ctx.saveChat).toHaveBeenCalledTimes(2);
    expect(first(0).characters?.[0].tag).toContain('red hair');
    expect(first(0).characters?.[0].tag).toContain('green eyes');
    expect(JSON.stringify(ctx.chat[0].extra)).toBe(original);
  });
  it('keeps the original rebase behavior for a new line and unrelated extra', async () => {
    const slow = deferred<string>();
    ask.mockReturnValueOnce(slow.promise);
    const pending = requestFloorTags(1);
    await vi.waitFor(() => expect(ask).toHaveBeenCalledOnce());
    ctx.chat[0].extra.other = 13;
    ctx.chat[1].mes = '新加的一句。\n' + ctx.chat[1].mes;
    slow.finish(plan());
    await pending;
    expect(ctx.chat[1].mes).toContain('新加的一句。\n她停下脚步。\n<bbi_image>');
    expect(flag(1)).toBe('auto');
  });
  it('does not replace a tag edited while regeneration was pending', async () => {
    const slow = deferred<string>();
    ask.mockResolvedValueOnce(plan()).mockReturnValueOnce(slow.promise);
    await requestFloorTags(0);
    flag(0);
    const pending = requestFloorTags(0, { replace: true });
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
    ctx.chat[0].mes = ctx.chat[0].mes.replace('rim light', 'sunset');
    slow.finish(plan('silver'));
    await pending;
    expect(ctx.saveChat).toHaveBeenCalledOnce();
    expect(first(0).tag).toContain('sunset');
    expect(flag(0)).toBeNull();
  });
  it('does not expand a legacy Base-only reference to invisible hair or clothes', async () => {
    const old = JSON.parse(plan());
    old.images[0].characters = [];
    old.images[0].tag = 'hand_focus, @林雪, ink';
    old.changes[0].fields.outfit = 'white blouse';
    ask.mockResolvedValueOnce(JSON.stringify(old));
    await requestFloorTags(0);
    expect(first(0).tag).toBe('hand_focus, 1girl, ink');
  });
  it('rejects invalid fixed slots without dropping the image', async () => {
    const invalid = JSON.parse(plan());
    invalid.changes[0].fields = { hair: 'smile', eyes: 'rain', extra: 'holding bag' };
    ask.mockResolvedValueOnce(JSON.stringify(invalid));
    await requestFloorTags(0);
    expect(first(0).nl).toBe(prose);
    expect(readCharTagFloorDelta(ctx.chat[0])).toBeNull();
  });
  it('leaves Base narration untouched after quote cleanup and ignores verifier prose replacements', async () => {
    config.groundingVerify = true;
    const next = JSON.parse(plan());
    const sentence = 'She reads the note marked @林雪,  then turns away.';
    next.images[0].nl = '"' + sentence + '"';
    ask.mockResolvedValueOnce(JSON.stringify(next)).mockResolvedValueOnce(JSON.stringify({
      fixes: [{ index: 0, tag: 'ink, medium shot, night', nl: 'A new narration.' }],
    }));
    await requestFloorTags(0);
    expect(first(0).tag).toContain('night');
    expect(first(0).nl).toBe(sentence);
  });
  it('drops an old verifier result without clearing a newer auto-generate flag', async () => {
    config.groundingVerify = true;
    const slow = deferred<string>();
    ask.mockResolvedValueOnce(plan('gold')).mockReturnValueOnce(slow.promise).mockResolvedValueOnce(plan());
    const previous = requestFloorTags(0);
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
    config.groundingVerify = false;
    await requestFloorTags(0);
    slow.finish('{"fixes":[{"index":0,"tag":"stale"}]}');
    await previous;
    expect(ctx.saveChat).toHaveBeenCalledOnce();
    expect(ctx.chat[0].mes).not.toContain('stale');
    expect(first(0).characters?.[0].tag).toContain('black hair');
    expect(flag(0)).toBe('auto');
    expect(flag(0)).toBeNull();
  });
  it.each(['cancel', 'chat', 'delete', 'swipe', 'prefix swipe', 'prefix text', 'prefix wardrobe',
    'prefix changes', 'manual', 'target delta'])('rejects changed input before submission (%s)', async change => {
    const slow = deferred<string>();
    ask.mockReturnValueOnce(slow.promise);
    const pending = requestFloorTags(1);
    await vi.waitFor(() => expect(ask).toHaveBeenCalledOnce());
    switch (change) {
      case 'cancel': cancelFloorTags(1); break;
      case 'chat': ctx.getCurrentChatId = () => 'other'; break;
      case 'delete': ctx.chat.shift(); break;
      case 'swipe': ctx.chat[1].swipe_id++; break;
      case 'prefix swipe': ctx.chat[0].swipe_id++; break;
      case 'prefix text': ctx.chat[0].mes += '雨停了。'; break;
      case 'prefix wardrobe': ctx.chat[0].extra[BBI_WARDROBE_EXTRA_KEY] = {}; break;
      case 'prefix changes': ctx.chat[0].extra[BBI_CHAR_EXTRA_KEY] = {}; break;
      case 'target delta': ctx.chat[1].extra[BBI_CHAR_EXTRA_KEY] = {}; break;
      case 'manual':
        ctx.chatMetadata.baibai_image_char_tags = { entries: [{ name: '林雪', fields: { hair: 'silver hair' } }] };
        hydrateCharTags();
    }
    slow.finish(plan());
    await pending;
    expect(ctx.saveChat).not.toHaveBeenCalled();
    expect(ctx.eventSource.emit).not.toHaveBeenCalled();
    expect(flag(1)).toBeNull();
  });
  it('binds a manual alias to a locked profile before applying a frame and saving deltas', async () => {
    setGlobalCharTagSource(() => [{
      name: '林雪', aliases: ['小林'], fields: { ...emptyCharFields(), hair: 'silver hair', eyes: 'brown eyes' },
      raw: '', nl: '', source: 'manual', desc: '', history: [],
    }]);
    const next = JSON.parse(plan());
    next.images[0].characters[0].name = '小林';
    next.changes[0].name = '小林';
    next.changes.push({ name: '小林', field: 'hair', value: 'purple hair', position: 'P1' });
    ask.mockResolvedValueOnce(JSON.stringify(next));
    await requestFloorTags(0);
    expect(build.mock.calls[0][5]).toContain('林雪 [locked]');
    expect(first(0).characters?.[0]).toMatchObject({ name: '林雪', tag: 'girl, looking away, silver hair, brown eyes' });
    expect(readCharTagFloorDelta(ctx.chat[0])).toBeNull();
  });
  it.each(['swipe', 'delta', 'cancel'])('withholds flags until save returns and suppresses stale notifications (%s)', async change => {
    const slow = deferred<void>();
    ctx.saveChat.mockReturnValueOnce(slow.promise);
    ask.mockResolvedValueOnce(plan());
    const pending = requestFloorTags(0);
    await vi.waitFor(() => expect(ctx.saveChat).toHaveBeenCalledOnce());
    expect(flag(0)).toBeNull();
    if (change === 'swipe') ctx.chat[0].swipe_id++;
    if (change === 'delta') delete ctx.chat[0].extra[BBI_CHAR_EXTRA_KEY];
    if (change === 'cancel') cancelFloorTags(0);
    slow.finish();
    await pending;
    expect(flag(0)).toBeNull();
    expect(ctx.eventSource.emit).not.toHaveBeenCalled();
  });
  it('rolls back only its own failed write and never arms the slot', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    ctx.saveChat.mockImplementationOnce(async () => {
      ctx.chat[0].extra.other = 42;
      throw new Error('disk error');
    });
    ask.mockResolvedValueOnce(plan());
    await requestFloorTags(0);
    expect(ctx.chat[0]).toMatchObject({ mes: '她走到门边。', swipes: ['她走到门边。'] });
    expect(ctx.chat[0].extra).toEqual({ other: 42 });
    expect(flag(0)).toBeNull();
  });
  it.each(['focus', 'slot'])('writes real %s tags but leaves both original floor records intact', async mode => {
    ask.mockResolvedValueOnce(plan());
    await requestFloorTags(0);
    const msg = ctx.chat[0];
    const saved = JSON.stringify(msg.extra);
    expect(msg.extra[BBI_CHAR_EXTRA_KEY]).toBeDefined();
    expect(msg.extra[BBI_WARDROBE_EXTRA_KEY]).toBeDefined();
    flag(0);
    const next = JSON.parse(plan('silver', 'head out of frame', '@林雪, holding book'));
    next.changes[0].nl = '';
    next.wardrobe = { 林雪: 'blue dress' };
    ask.mockResolvedValueOnce(JSON.stringify(next));
    if (mode === 'slot') await requestSlotTag(0, 0);
    else await requestFocusedFloorTags(0, { lines: [0], snapshot: msg.mes });
    expect(ctx.saveChat).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(msg.extra)).toBe(saved);
    const tags = parseImageTags(msg.mes).map(parseImageTagContent);
    expect(tags).toHaveLength(mode === 'slot' ? 1 : 2);
    const changed = tags.find(t => t.tag.includes('head out of frame'));
    expect(changed?.characters?.[0].tag).toBe('girl, holding book');
    expect(changed?.nl).toBe(prose);
    if (mode === 'slot') expect(flag(0)).toBe('force');
  });
});

describe('wardrobe integration through both API passes', () => {
  it.each(['focus', 'slot'])('does not let local %s tags act as legacy image evidence on v1', async mode => {
    const msg = ctx.chat[0];
    if (mode === 'slot') msg.mes += '\n<bbi_image>upper body<size>portrait</size></bbi_image>';
    msg.extra[BBI_WARDROBE_EXTRA_KEY] = { v: 1, swipe: 0, entries: { 林雪: 'white shirt' } };
    const old = JSON.stringify(msg.extra);
    ask.mockResolvedValueOnce(plan('black', 'full body', 'girl, red boots, sweat'));
    if (mode === 'slot') await requestSlotTag(0, 0);
    else await requestFocusedFloorTags(0, { lines: [0], snapshot: msg.mes });
    expect(ctx.saveChat).toHaveBeenCalledOnce();
    expect(first(0).characters?.[0].tag).toContain('red boots');
    expect(JSON.stringify(msg.extra)).toBe(old);
    expect(wardrobeStateBeforeFloor(ctx.chat, 1)[0].outfit).toBe('white shirt');
  });
  it('ignores the apparent day change inside a model-marked dream even on later replay', async () => {
    ctx.chat[0].extra[BBI_WARDROBE_EXTRA_KEY] = { v: 1, swipe: 0, entries: { 林雪: 'blue skirt, black boots' } };
    ctx.chat[1] = message('第二天，她到了教室。');
    const raw = JSON.parse(plan());
    raw.images[0].world = 'dream';
    ask.mockResolvedValueOnce(JSON.stringify(raw));
    await requestFloorTags(1);
    expect(ctx.saveChat).toHaveBeenCalledOnce();
    expect(wardrobeStateBeforeFloor(ctx.chat, 2)[0].outfit).toBe('blue skirt, black boots');
  });
  it('sends the current profile without a future P2 update and persists the corrected shirt', async () => {
    config.groundingVerify = true;
    ctx.chat[0] = message('林雪推开门。\n她把头发染成了银色。');
    const raw = JSON.parse(plan('black', 'upper body', 'girl, red shirt, dirty hands'));
    raw.changes.push({ name: '林雪', field: 'hair', value: 'silver hair, rain', position: 'P2' });
    raw.wardrobe = { 林雪: 'red shirt, blue skirt, black tights, brown shoes' };
    ask.mockResolvedValueOnce(JSON.stringify(raw)).mockResolvedValueOnce(JSON.stringify({
      fixes: [{ index: 0, characters: [{ name: '林雪', tag: 'girl, green blouse, dirty hands' }] }],
    }));
    await requestFloorTags(0);
    expect(ask).toHaveBeenCalledTimes(2);
    const input = ask.mock.calls[1][0].find(m => m.role === 'user')!.content;
    expect(input).toContain('林雪');
    expect(input).toContain('black hair, long hair');
    expect(input).not.toMatch(/P2|silver hair|银色/);
    expect(input).not.toMatch(/holding bag|smile|silver hair, rain/);
    expect(first(0).characters?.[0].tag).toContain('green blouse');
    expect(first(0).characters?.[0].tag).toContain('black hair');
    expect(first(0).nl).toBe(prose);
    const saved = readWardrobeFloorDelta(ctx.chat[0])!;
    expect(saved.entries.林雪).toBe('green blouse, blue skirt, black tights, brown shoes, dirty hands');
    expect(saved.states?.林雪.conditions.stain).toBe('dirty hands');
    expect(saved.states?.林雪.layers.top?.state).toBe('set');
    expect(wardrobeStateBeforeFloor(ctx.chat, 1)[0].outfit).not.toMatch(/red shirt/);
    config.groundingVerify = false;
    ask.mockResolvedValueOnce(plan('black', 'full body', 'girl, standing'));
    await requestFloorTags(1);
    expect(build.mock.calls[1][10]).toContain('green blouse');
    expect(first(1).characters?.[0].tag).toContain('green blouse');
    expect(first(1).characters?.[0].tag).toContain('brown shoes');
  });
  it('sends the sanitized timed update once its own anchor is reached', async () => {
    config.groundingVerify = true;
    ctx.chat[0] = message('林雪推开门。\n她把头发染成了银色。');
    const raw = JSON.parse(plan());
    raw.images[0].position = 'P2';
    raw.changes.push({ name: '林雪', field: 'hair', value: 'silver hair, rain', position: 'P2' });
    ask.mockResolvedValueOnce(JSON.stringify(raw)).mockResolvedValueOnce('{"fixes":[]}');
    await requestFloorTags(0);
    expect(ask).toHaveBeenCalledTimes(2);
    const input = ask.mock.calls[1][0].find(m => m.role === 'user')!.content;
    expect(input).toContain('"position":"P2","name":"林雪","field":"hair","value":"silver hair"');
    expect(input).not.toContain('silver hair, rain');
    expect(first(0).characters?.[0].tag).toContain('silver hair');
  });
  it('orders by source paragraph rather than response order and rejects a stale end summary', async () => {
    config.groundingVerify = true;
    ctx.chat[0] = message('林雪推门。\n林雪换上蓝色衬衫。');
    const raw = JSON.parse(plan('black', 'upper body', 'girl, red shirt'));
    raw.images.unshift({ ...raw.images[0], position: 'P2', characters: [{ name: '林雪', tag: 'girl, blue shirt' }] });
    raw.wardrobe = { 林雪: 'red shirt' };
    ask.mockResolvedValueOnce(JSON.stringify(raw)).mockResolvedValueOnce(JSON.stringify({
      fixes: [{ index: 1, characters: [{ name: '林雪', tag: 'girl, green blouse' }] }],
    }));
    await requestFloorTags(0);
    expect(readWardrobeFloorDelta(ctx.chat[0])?.entries.林雪).toBe('blue shirt');
    expect(parseImageTags(ctx.chat[0].mes)).toHaveLength(2);
  });
  it.each(['flashback', 'dream', 'photo', 'fantasy'])('isolates model world=%s even if no text hints exist', async world => {
    ctx.chat[0].extra[BBI_WARDROBE_EXTRA_KEY] = { v: 1, swipe: 0, entries: { 林雪: 'blue skirt, black boots' } };
    const raw = JSON.parse(plan('black', 'full body', 'girl, wet white shirt, sweat'));
    raw.images[0].world = world;
    raw.wardrobe = { 林雪: 'wet white shirt, sweat' };
    ask.mockResolvedValueOnce(JSON.stringify(raw));
    await requestFloorTags(1);
    expect(ctx.saveChat).toHaveBeenCalledOnce();
    expect(first(1).characters?.[0].tag).not.toContain('black boots');
    expect(readWardrobeFloorDelta(ctx.chat[1])?.states).toEqual({});
    expect(wardrobeStateBeforeFloor(ctx.chat, 2)[0].outfit).toBe('blue skirt, black boots');
  });
  it('handles a zero-image change and does not let a later local rewrite contaminate the ledger', async () => {
    const raw = JSON.parse(plan());
    raw.images = [];
    raw.wardrobe = { 林雪: 'black skirt, no shoes' };
    ask.mockResolvedValueOnce(JSON.stringify(raw)).mockResolvedValueOnce(plan('black', 'full body', 'girl, red boots'));
    await requestFloorTags(0);
    const old = JSON.stringify(ctx.chat[0].extra);
    await requestFocusedFloorTags(0, { lines: [0], snapshot: ctx.chat[0].mes });
    expect(ctx.saveChat).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(ctx.chat[0].extra)).toBe(old);
    expect(wardrobeStateBeforeFloor(ctx.chat, 1)[0].outfit).toBe('black skirt, no shoes');
  });
  it('keeps the prior real ledger when the verifier removes bad wardrobe from the only frame', async () => {
    config.groundingVerify = true;
    ctx.chat[0].extra[BBI_WARDROBE_EXTRA_KEY] = { v: 1, swipe: 0, entries: { 林雪: 'white blouse' } };
    const raw = JSON.parse(plan('black', 'upper body', 'girl, red coat, sweat'));
    raw.wardrobe = { 林雪: 'red coat, sweat' };
    ask.mockResolvedValueOnce(JSON.stringify(raw)).mockResolvedValueOnce(JSON.stringify({
      fixes: [{ index: 0, characters: [{ name: '林雪', tag: 'girl, looking away' }] }],
    }));
    await requestFloorTags(1);
    expect(ctx.saveChat).toHaveBeenCalledOnce();
    expect(wardrobeStateBeforeFloor(ctx.chat, 2)[0].outfit).toBe('white blouse');
  });
});

describe('grounding cutoff, fast path and budget', () => {
  it('links planning and verification, counting only actual guard edits and accepted NL fixes', async () => {
    config.groundingVerify = true;
    const raw = JSON.parse(plan('black', 'morning sunlight, 2girls'));
    raw.images[0].nl = 'She stands in morning sunlight.';
    ask.mockResolvedValueOnce(JSON.stringify(raw)).mockResolvedValueOnce(JSON.stringify({
      fixes: [
        { index: 0, tag: 'night, warm lamp, 1girl', nl: 'She waits by a warm lamp at night.', reason: '晨光改为夜景' },
        { index: 1, tag: 'unused', reason: '无效补丁' },
      ],
    }));
    await requestFloorTags(0);
    const [verification, planning] = reports();
    expect(verification).toEqual(planning);
    expect(planning).toMatchObject({
      mode: 'manual', floor: 0, saved: true, path: 'L2', verificationFailed: false,
      calls: { total: 2, planning: 1, verification: 1 },
      appearance: [{ name: '林雪', count: 1 }],
      reasons: [{ index: 0, position: 'P1', reason: '晨光改为夜景', nl: 'synced' }],
      wardrobe: [{ name: '林雪', layers: [{ layer: 'top', state: 'set' }] }],
    });
    expect(planning.lintHints).toContainEqual(expect.objectContaining({ code: 'CAST_COUNT', position: 'P1', index: 0 }));
    const copied = diagnosticView(planning).text;
    expect(copied).toContain('Base.nl 已同步');
    expect(copied).not.toMatch(/private|red hair|white shirt|warm lamp|她走到门边|无效补丁/);
  });
  it('does not claim wardrobe writes in a local rewrite, or report unmodified masked traits', async () => {
    ask.mockResolvedValueOnce(plan()).mockResolvedValueOnce(plan('black', 'head out of frame', 'girl, hands only'));
    await requestFloorTags(0);
    await requestSlotTag(0, 0);
    expect(reports()[0]).toMatchObject({ saved: true, mode: 'slot', wardrobe: [], appearance: [], path: 'off' });
  });
  const ordinary = (tag = '1girl, upper body', nl = 'She stands still.') => JSON.stringify({
    images: [{ position: 'P1', tag, nl, characters: [{ name: '林雪', tag: 'girl, standing' }] }],
    changes: [],
  });
  it('skips an uneventful floor with the feature on, and never calls the verifier when switched off', async () => {
    config.groundingVerify = true;
    ask.mockResolvedValueOnce(ordinary()).mockResolvedValueOnce(ordinary('2boys'));
    await requestFloorTags(0);
    config.groundingVerify = false;
    await requestFloorTags(1);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(ctx.saveChat).toHaveBeenCalledTimes(2);
    expect(reports()).toMatchObject([
      { path: 'off', calls: { total: 1 }, lintHints: expect.arrayContaining([expect.objectContaining({ code: 'CAST_COUNT' })]) },
      { path: 'L0', calls: { total: 1 }, lintHints: [], reasons: [] },
    ]);
    expect(budgets()).toMatchObject([
      { path: 'L0', planning: 1, verification: 0, total: 1 },
      { path: 'off', planning: 1, verification: 0, total: 1 },
    ]);
  });
  it('counts failed planning attempts, caps verification at one and falls back on transport failure', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    config.groundingVerify = true;
    config.retryCount = 1;
    ctx.chat[0] = message('次日清晨，她打开门。');
    ask.mockResolvedValueOnce('bad').mockResolvedValueOnce(ordinary()).mockRejectedValueOnce(new Error('offline'));
    await requestFloorTags(0);
    expect(first(0).nl).toBe('She stands still.');
    expect(ask).toHaveBeenCalledTimes(3);
    expect(budgets()).toMatchObject([{ path: 'L1', planning: 2, verification: 1, total: 3, limit: 3 }]);
    expect(reports()).toHaveLength(3);
    for (const d of reports()) expect(d).toMatchObject({
      path: 'L1', saved: true, verificationFailed: true, calls: { total: 3, planning: 2, verification: 1 }, reasons: [],
    });
  });
  it('caps an invalid retry setting at the existing UI limit, including exhausted runs', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    config.groundingVerify = true;
    config.retryCount = 99;
    ask.mockResolvedValue('invalid');
    await requestFloorTags(0);
    expect(ctx.saveChat).not.toHaveBeenCalled();
    expect(ask).toHaveBeenCalledTimes(6);
    expect(budgets()).toMatchObject([{ planning: 6, verification: 0, total: 6, limit: 7 }]);
  });
  it('sends only the highest-risk cutoff, protects global indices and never leaks future evidence', async () => {
    config.groundingVerify = true;
    ctx.chat[0] = message('历史首段不入窗。\n深夜，她还在走廊里。\n门仍关着。\n<bbi_image>PREV_IMAGE</bbi_image>');
    ctx.chat[1] = message('她抬头。\nSPOILER_STORY 她收到了一封信。');
    const raw = JSON.parse(ordinary('1girl, morning sunlight, upper body', "First-person view of the viewer's sleeve."));
    raw.images.unshift({ position: 'P2', tag: 'morning sunlight, SPOILER_STYLE', nl: 'SPOILER_NL', characters: [] });
    raw.changes.push({ name: 'SPOILER_CHARACTER', field: 'new', position: 'P2',
      fields: { hair: 'white hair', eyes: 'green eyes' }, nl: 'SPOILER_APPEARANCE' });
    raw.events = [{ op: 'scene', p: 'P2', value: 'SPOILER_SCENE', q: 'SPOILER_STORY' }];
    ask.mockResolvedValueOnce(JSON.stringify(raw)).mockResolvedValueOnce(JSON.stringify({
      fixes: [{ index: 0, tag: 'unrequested' }, { index: 1, tag: '1girl, night, warm lamp, pov, upper body',
        nl: "First-person view of the viewer's sleeve at night by a warm lamp." }],
    }));
    await requestFloorTags(1);
    expect(ask).toHaveBeenCalledTimes(2);
    const request = ask.mock.calls[1][0];
    const user = request.find(m => m.role === 'user')!.content;
    expect(user).toContain('深夜，她还在走廊里。');
    expect(user).toContain('门仍关着。');
    expect(user).toContain('POV_MISSING');
    expect(user).toContain('TIME_JUMP');
    expect(user).toContain('"index":1');
    expect(JSON.stringify(request)).not.toMatch(/SPOILER_|PREV_IMAGE|历史首段不入窗/);
    const [a, b] = parseImageTags(ctx.chat[1].mes).map(parseImageTagContent);
    expect(a.tag).toContain('night');
    expect(a.nl).toContain('at night');
    expect(b.tag).toContain('SPOILER_STYLE');
    expect(ctx.chat[1].mes).not.toContain('unrequested');
    expect(budgets()).toMatchObject([{ path: 'L2', total: 2, verification: 1 }]);
  });
  it('carries clothing and the previous story handover over three floors, including an imageless transition', async () => {
    ctx.chat = [message('林雪在室内等候。'), message('林雪整理行装。\n深夜，窗外还下着雨。'), message('她抬起头来。')];
    config.groundingVerify = true;
    ask.mockResolvedValueOnce(JSON.stringify({
      ...JSON.parse(ordinary('1girl, full body, night, indoors')),
      wardrobe: { 林雪: 'white blouse, blue skirt, grey socks, black boots' },
    })).mockResolvedValueOnce(JSON.stringify({
      images: [], changes: [], events: [{ p: 'P1', op: 'takeOff', who: '林雪', what: 'boots' }],
    })).mockResolvedValueOnce(ordinary('1girl, full body, morning sunlight', 'She stands in morning sunlight.'))
      .mockResolvedValueOnce(JSON.stringify({ fixes: [{ index: 0, tag: '1girl, full body, night, indoors',
        nl: 'She looks up at night indoors.' }] }));
    await requestFloorTags(0);
    await requestFloorTags(1);
    await requestFloorTags(2);
    expect(ask).toHaveBeenCalledTimes(4);
    expect(ctx.saveChat).toHaveBeenCalledTimes(3);
    const user = ask.mock.calls[3][0].find(m => m.role === 'user')!.content;
    expect(user).toContain('深夜，窗外还下着雨。');
    expect(user).toContain('TIME_JUMP');
    expect(first(2).nl).toBe('She looks up at night indoors.');
    const tag = first(2).characters[0].tag;
    expect(tag).toContain('grey socks');
    expect(tag).toContain('blue skirt');
    expect(tag).not.toContain('black boots');
    expect(wardrobeStateBeforeFloor(ctx.chat, 3)[0].state.layers.footwear?.state).toBe('cleared');
    expect(budgets().map(s => s.total)).toEqual([1, 1, 2]);
  });
});

import { chooseVerification, deadlineMs, withDeadline } from './frameDecision';
import { collectEvidence } from './storyEvidence';
import { lintStoryConsistency } from './storyConsistencyLint';
import { evidenceWindow, buildGroundingVerifyMessages } from './groundingVerifier';
import type { ImageInsertion } from './protocol';
const candidate = (tag = '1girl', num = 1, p = 1): ImageInsertion => ({
  position: 'P' + p,
  sourceLine: p - 1,
  tag,
  nl: 'She waits.',
  negative: '',
  size: 'portrait',
  characters: Array.from({ length: num }, (_, i) => ({ name: '女' + i, tag: 'girl', nl: '' })),
});
const budgetPlan = (images = [candidate()]) => JSON.stringify({ images, changes: [] });
function strategy(images: ImageInsertion[], lines = ['她等着。'], enabled = true) {
  const segments = lines.map((text, i) => ({ id: 'P' + (i + 1), sourceLine: i, text }));
  const tape = collectEvidence({ segments });
  const scan = lintStoryConsistency({ tape, segments, plan: { changes: [], images } });
  return { ...scan, ...chooseVerification(images, scan.risks, enabled) };
}
it('[B01] 单人平静室内，无风险', async () => {
  config.groundingVerify = true;
  ask.mockResolvedValueOnce(budgetPlan());
  await requestFloorTags(0);
  expect(reports()[0]).toMatchObject({ path: 'L0', calls: { total: 1, verification: 0 }, saved: true });
});

it('[B02] 低风险双人对话、三人同框、双人强接触', () => {
  for (const [tag, n, path] of [
    ['2girls', 2, 'L0'],
    ['3girls', 3, 'L1'],
    ['2girls, hugging', 2, 'L1'],
  ] as const)
    expect(strategy([candidate(tag, n)]).path).toBe(path);
});

it('[B03] P1 普通，P80 与 P1 无关的晚事件', () => {
  expect(strategy([candidate()], [...Array(79).fill('她站着。'), '次日清晨。'])).toMatchObject({
    fast: false,
    path: 'L0',
  });
});

it('[B04] groundingVerify=false 且有硬冲突', async () => {
  config.groundingVerify = false;
  ask.mockResolvedValueOnce(budgetPlan([candidate('2boys')]));
  await requestFloorTags(0);
  expect(reports()[0].path).toBe('off');
  expect(reports()[0].lintHints.length).toBeGreaterThan(0);
  expect(ask).toHaveBeenCalledOnce();
});

it('[B05] 单槽、无图、漫画、不支持的通道', () => {
  for (const mode of ['slot', 'empty', 'comic', 'other'])
    expect(strategy(mode === 'empty' ? [] : [candidate('3girls')], undefined, mode === 'empty').indices).toEqual(
      [],
    );
});

it('[B06] P3 一个硬冲突，P8 两个同码弱风险', () => {
  expect(
    strategy(
      [candidate('2girls, hugging', 2, 8), candidate('2boys', 1, 3), candidate('2girls, hugging', 2, 8)],
      Array(8).fill('她站着。'),
    ),
  ).toMatchObject({ path: 'L2', indices: [1] });
});

it('[B07] 规划首包坏、二次成功、核验失败，retryCount=1', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  config.groundingVerify = true;
  config.retryCount = 1;
  ask
    .mockResolvedValueOnce('bad')
    .mockResolvedValueOnce(budgetPlan([candidate('2boys')]))
    .mockRejectedValueOnce(new Error('offline'));
  await requestFloorTags(0);
  expect(ask).toHaveBeenCalledTimes(3);
  expect(reports()[0]).toMatchObject({ saved: true, verificationFailed: true });
});

it('[B08] retryCount 为负、NaN、99', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  ask.mockResolvedValue('bad');
  for (const retry of [-1, NaN, 99]) {
    ask.mockClear();
    config.retryCount = retry;
    await requestFloorTags(0);
    expect(ask).toHaveBeenCalledTimes(retry === 99 ? 6 : 1);
  }
  ask.mockReset();
});

it('[B09] 主副 API 分别模拟 L1/L2 超时且渠道忽略 abort', async () => {
  vi.useFakeTimers();
  try {
    for (const level of ['L1', 'L2']) {
      const d = deferred<string>();
      const ms = deadlineMs(level, 180, Infinity, true);
      const accepted = vi.fn();
      const req = withDeadline(new AbortController().signal, ms, () => d.promise).then(accepted);
      const check = expect(req).rejects.toMatchObject({ name: 'TimeoutError' });
      await vi.advanceTimersByTimeAsync(level === 'L1' ? 30000 : 60000);
      await check;
      d.finish('late');
      await Promise.resolve();
      expect(accepted).not.toHaveBeenCalled();
      expect(deadlineMs(level)).toBe(180000);
    }
  } finally {
    vi.useRealTimers();
  }
});

it('[B10] 父任务取消时核验刚返回', async () => {
  const d = deferred<string>();
  const parent = new AbortController();
  const req = withDeadline(parent.signal, 180000, () => d.promise);
  d.finish('response');
  parent.abort();
  await expect(req).rejects.toMatchObject({ name: 'AbortError' });
});

it('[B11] 剩余时间 1 秒，渠道超时 10 秒', () => {
  expect(deadlineMs('L2', 10, 1000)).toBe(0);
  expect(deadlineMs('L1', 10, 50000)).toBe(10000);
});

it('[B12] 证据与交接超长、多人角色库', () => {
  const segments = Array.from({ length: 12 }, (_, i) => ({
    text: '周文坐上车。' + '车'.repeat(2000),
    id: 'P' + (i + 1),
    sourceLine: i,
  }));
  const tape = collectEvidence({ segments });
  const w = evidenceWindow(segments, 'P11', tape);
  expect(w.addedBytes).toBeGreaterThan(0);
  expect(w.addedBytes).toBeLessThanOrEqual(1440);
  const user = buildGroundingVerifyMessages({
    tape,
    segments,
    cutoff: 'P11',
    images: [candidate('3girls', 3, 11)],
    nlOn: true,
    lockedSize: null,
    handover: '长'.repeat(5000),
  }).at(-1)!.content;
  expect(user).not.toContain('P12');
  expect(JSON.parse(user.split('【候选 JSON】\n')[1].split('\n')[0]).characters).toHaveLength(3);
});

it('[B13] 不同截止点完全同分', () => {
  expect(
    strategy(
      [candidate('3girls', 3, 3), candidate('3girls', 3, 2), candidate('1girl', 1, 2)],
      ['她站着。', '她停步。', '她回头。'],
    ).indices,
  ).toEqual([1, 2]);
});

import { continuityPolicy } from './frameDecision';
import { settings } from '@/state/settings';
import { wardrobeHistory } from './wardrobe';
describe('active branch · enforced', () => {
  const initial = continuityPolicy.mode;
  beforeEach(() => {
    continuityPolicy.mode = 'enforced';
  });
  afterEach(() => {
    continuityPolicy.mode = initial;
  });
  async function waiting(floor = 0) {
    const slow = deferred<string>();
    ask.mockReturnValueOnce(slow.promise);
    const done = requestFloorTags(floor);
    await vi.waitFor(() => expect(ask).toHaveBeenCalled());
    return { done, finish: slow.finish };
  }
  it('[R01] F3/F4 正序并行，F4 等前楼', async () => {
    const a = await waiting();
    ask.mockResolvedValueOnce(plan('silver'));
    const b = requestFloorTags(1);
    expect(ask).toHaveBeenCalledOnce();
    a.finish(plan());
    await Promise.all([a.done, b]);
    expect(build.mock.calls[1][5]).toContain('black hair');
    expect(readCharTagFloorDelta(ctx.chat[1])).toBeNull();
  });

  it('[R02] F4 先读后 F3 登记，旧任务忽略取消', async () => {
    const b = await waiting(1);
    ask.mockResolvedValueOnce(plan());
    await requestFloorTags(0);
    b.finish(plan('silver'));
    await b.done;
    expect(flag(1)).toBeNull();
    expect(ctx.chat[1].extra).toEqual({});
    ask.mockResolvedValueOnce(plan());
    await requestFloorTags(1);
    expect(build.mock.calls.at(-1)![5]).toContain('black hair');
  });

  it('[R03] 同楼新任务抢占、不同 chatId 同楼号', async () => {
    const a = await waiting();
    ask.mockResolvedValueOnce(plan('silver'));
    await requestFloorTags(0);
    a.finish(plan('red'));
    await a.done;
    expect(ctx.saveChat).toHaveBeenCalledOnce();
    expect(first(0).characters[0].tag).toContain('silver hair');
    ctx = createContext();
    ctx.getCurrentChatId = () => 'other';
    ask.mockResolvedValueOnce(plan());
    await requestFloorTags(0);
    expect(ctx.saveChat).toHaveBeenCalledOnce();
  });

  it('[R04] 保存中切 swipe、删楼、重排、换分支', async () => {
    for (const mode of ['swipe', 'delete', 'move', 'branch']) {
      ctx = createContext();
      const d = deferred<void>();
      ctx.saveChat.mockReturnValueOnce(d.promise);
      ask.mockResolvedValueOnce(plan());
      const work = requestFloorTags(0);
      await vi.waitFor(() => expect(ctx.saveChat).toHaveBeenCalledOnce());
      if (mode === 'swipe') ctx.chat[0].swipe_id++;
      else if (mode === 'delete') ctx.chat.shift();
      else if (mode === 'move') ctx.chat.reverse();
      else ctx.getCurrentChatId = () => 'branch';
      d.finish();
      await work;
      expect(flag(0)).toBeNull();
    }
  });

  it('[R05] 中途手动改角色、别名、锁、衣着层、剥离配置', async () => {
    for (const mode of ['strip', 'wardrobe', 'locked']) {
      ctx = createContext();
      ask.mockReset();
      const a = await waiting();
      if (mode === 'strip') settings.excludes.customStripTags.push('aside');
      else if (mode === 'wardrobe') ctx.chatMetadata.baibai_image_wardrobe_overrides = { 林雪: 'green shirt' };
      else
        setGlobalCharTagSource(() => [
          {
            name: '林雪',
            aliases: ['阿雪'],
            fields: emptyCharFields(),
            source: 'manual',
            desc: '',
            nl: '',
            raw: '',
            history: [],
          },
        ]);
      a.finish(plan());
      await a.done;
      settings.excludes.customStripTags.length = 0;
      expect(ctx.saveChat).not.toHaveBeenCalled();
    }
  });

  it('[R06] 仅第三方 extra 或出图进度变化', async () => {
    const a = await waiting();
    ctx.chat[0].extra.progress = 42;
    a.finish(plan());
    await a.done;
    expect(ctx.chat[0].extra.progress).toBe(42);
    expect(flag(0)).toBe('auto');
  });

  it('[R07] 正文插无关行，原锚点和依赖不变', async () => {
    ctx.chat[0] = message('林雪拍摄用了黄发造型。');
    const a = await waiting();
    ctx.chat[0].mes = '旁白。\n' + ctx.chat[0].mes;
    a.finish(plan());
    await a.done;
    expect(ctx.saveChat).toHaveBeenCalledOnce();
    expect(readWardrobeFloorDelta(ctx.chat[0])?.evidence?.facts[0].p).toBe('P2');
  });

  it('[R08] 正文新增真实换装、上车或删除核心锚点', async () => {
    for (const text of ['她换了衣服。\n她走到门边。', '她上车了。\n她走到门边。', '她走开。']) {
      ctx = createContext();
      ask.mockReset();
      const a = await waiting();
      ctx.chat[0].mes = text;
      a.finish(plan());
      await a.done;
      expect(ctx.saveChat).not.toHaveBeenCalled();
    }
  });

  it('[R09] 整楼重新生成时已有上一版末态', async () => {
    ctx.chat[0].extra[BBI_WARDROBE_EXTRA_KEY] = { v: 1, swipe: 0, entries: { 林雪: 'purple shirt' } };
    ask.mockResolvedValueOnce(plan());
    await requestFloorTags(0, { replace: true });
    expect(build.mock.calls[0][10]).not.toContain('purple shirt');
    expect(readWardrobeFloorDelta(ctx.chat[0])?.entries.林雪).toBe('white shirt');
  });

  it('[R10] 无图整楼明确脱鞋、交接、结束造型', async () => {
    ctx.chat[0] = message('林雪脱下鞋子。\n林雪把伞交给周文。\n林雪摘下假发。');
    ask.mockResolvedValueOnce(
      JSON.stringify({
        images: [],
        changes: [],
        events: [
          { p: 'P1', op: 'takeOff', who: '林雪', what: 'shoes' },
          { p: 'P2', op: 'handoff', who: '林雪', to: '周文', what: 'umbrella' },
        ],
      }),
    );
    config.groundingVerify = true;
    await requestFloorTags(0);
    const d = readWardrobeFloorDelta(ctx.chat[0]);
    expect(d?.states?.林雪.layers.footwear?.state).toBe('cleared');
    expect(d?.evidence?.props[0].owner).toBe('周文');
    expect(d?.evidence?.facts[0].value).toBeNull();
    expect(flag(0)).toBeNull();
    expect(ask).toHaveBeenCalledOnce();
  });

  it('[R11] 无图无变化，原增量仍有有效来源', async () => {
    const saved = { v: 1, swipe: 0, entries: { 林雪: 'white blouse' } };
    ctx.chat[0].extra[BBI_WARDROBE_EXTRA_KEY] = saved;
    ask.mockResolvedValueOnce('{"images":[],"events":[null],"changes":[]}');
    await requestFloorTags(0, { replace: true });
    expect(ctx.chat[0].extra[BBI_WARDROBE_EXTRA_KEY]).toEqual(saved);
  });

  it('[R12] 单槽成功、单槽并发编辑、空输出', async () => {
    ask.mockResolvedValueOnce(plan()).mockResolvedValueOnce(plan('red', 'close-up'));
    await requestFloorTags(0);
    const old = JSON.stringify(ctx.chat[0].extra);
    await requestSlotTag(0, 0);
    expect(first(0).tag).toContain('close-up');
    expect(JSON.stringify(ctx.chat[0].extra)).toBe(old);
    const slow = deferred<string>();
    ask.mockReturnValueOnce(slow.promise);
    const task = requestSlotTag(0, 0);
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(3));
    ctx.chat[0].mes = ctx.chat[0].mes.replace('close-up', 'portrait');
    slow.finish(plan());
    await task;
    expect(first(0).tag).toContain('portrait');
    expect(JSON.stringify(ctx.chat[0].extra)).toBe(old);
  });

  it('[R13] 选段跨两个不连续段组', async () => {
    const m = (ctx.chat[0] = message('她站着。\n她等待。\n她坐下。'));
    m.swipes.push('保留');
    const old = JSON.stringify(m.extra);
    ask.mockResolvedValueOnce(budgetPlan([candidate(), candidate('1girl', 1, 3)]));
    await requestFocusedFloorTags(0, { lines: [0, 2], snapshot: m.mes });
    expect(parseImageTags(m.mes)).toHaveLength(2);
    expect(m.swipes[1]).toBe('保留');
    expect(JSON.stringify(m.extra)).toBe(old);
  });

  it('[R14] 宿主保存拒绝、异常或过期', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    ctx.saveChat.mockRejectedValueOnce(new Error('disk'));
    ask.mockResolvedValue(plan());
    await requestFloorTags(0);
    expect(flag(0)).toBeNull();
    expect(reports()[0].saved).toBe(false);
    await requestFloorTags(0);
    expect(flag(0)).toBe('auto');
  });

  it('[R15] 替换完成后重放前缀，与首次 materialize 比较', async () => {
    ask.mockResolvedValue(plan());
    await requestFloorTags(0);
    const a = wardrobeHistory(ctx.chat, 1).entries;
    await requestFloorTags(0, { replace: true });
    expect(wardrobeHistory(ctx.chat, 1).entries).toEqual(a);
    expect(a).toHaveLength(1);
  });

  it('[R16] 多条历史共用一次运行并触发核验拒绝', async () => {
    ctx.chat[0] = message('林雪在车里。PRIVATE_TEXT');
    config.groundingVerify = true;
    ask
      .mockResolvedValueOnce(plan())
      .mockResolvedValueOnce(
        JSON.stringify({ fixes: [{ index: 0, tag: 'indoors, wooden windowsill', reason: 'PRIVATE_TEXT' }] }),
      );
    await requestFloorTags(0);
    expect(reports()).toHaveLength(2);
    expect(new Set(reports().map((r) => r.runId)).size).toBe(1);
    expect(reports()[0].reasons).toEqual([]);
    expect(diagnosticView(reports()[0]).text).toContain('补丁已拒绝');
    expect(diagnosticView(reports()[0]).text).not.toContain('PRIVATE_TEXT');
  });
});

import { previewFloor as project4 } from './frameDecision';
import { previousSceneHandover as handover4 } from './groundingVerifier';
import { candidateAt as s4Safe, planningEvidence as s4Advice } from './storyEvidence';
const auditInput = (lines: string[], images: ImageInsertion[]) => {
  const segments = lines.map((text, i) => ({ text, id: 'P' + (i + 1), sourceLine: i }));
  const tape = collectEvidence({ segments, actors: ['甲方', '乙方'] });
  const messages = buildGroundingVerifyMessages({
    segments,
    tape,
    images,
    cutoff: 'P1',
    nlOn: true,
    lockedSize: null,
  });
  return { tape, messages, safe: s4Safe(tape, images[0]).image, segments };
};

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

it('[Q-01] 原稿和终稿无风险且无变更', async () => {
  config.groundingVerify = true;
  ask.mockResolvedValueOnce(budgetPlan());
  await requestFloorTags(0);
  expect(reports()[0].path).toBe('L0');
  expect(ask).toHaveBeenCalledTimes(1);
});

it('[Q-02] 有动作反向及低风险换场', () => {
  const r = chooseVerification(
    [candidate(), candidate('1girl', 1, 2)],
    [
      { index: 0, position: 'P1', level: 1, code: 'TRANSITION', proof: 'P1', weight: 40 },
      { index: 1, position: 'P2', level: 2, code: 'ACTION_REVERSED', proof: 'P2', weight: 100 },
    ],
  );
  expect(r).toMatchObject({ path: 'L2', indices: [1] });
});

it('[Q-03] 两个危险帧同 P 不同拍', () => {
  const s = auditInput(['甲方举手，接着握拳。'], [candidate('hand raised'), candidate('clenched fists')]);
  expect(JSON.stringify(s.messages)).not.toMatch(/握拳|fists|候选帧 #1/);
  const early = candidate('upper body, hand raised');
  early.characters[0] = { name: '甲方', tag: 'girl, white shirt', nl: '' };
  const late = candidate('upper body, clenched fist');
  late.characters[0] = { ...early.characters[0], tag: 'girl, green shirt' };
  const t = auditInput(['甲方举手，随后甲方穿着绿色衬衫，接着握拳。'], [early, late]);
  const view = project4(
    t.tape,
    { images: [early, late], changes: [] },
    {
      wardrobe: { segments: t.segments, history: { entries: [], continuing: false }, profiles: [], swipe: 0 },
    },
  );
  expect(view.images[0].characters[0].tag).toContain('white shirt');
  expect(view.images[1].characters[0].tag).toContain('green shirt');
  expect(view.delta?.entries.甲方).toContain('green shirt');
  const high = chooseVerification(
    [early, late],
    [{ index: 1, position: 'P1', level: 2, code: 'ACTION_REVERSED', proof: 'P1', weight: 100 }],
    true,
    t.tape,
  );
  expect(high.indices).toEqual([1]);
});

it('[Q-04] 同截止点两帧，原始下标不相邻', () => {
  const s = auditInput(['甲方举手。', '她走开。'], [candidate(), candidate('1girl', 1, 2), candidate()]);
  const t = JSON.stringify(s.messages);
  expect(t).toContain('候选帧 #2');
  expect(t).not.toContain('候选帧 #1');
});

it('[Q-05] F17 P5 英文 NL 带举手，P6 才举手。再变异后文、长名与物件', () => {
  const f = candidate('3girls, 1boy', 4);
  f.nl = 'He pats the black-haired girl while the other girl raises her hand.';
  f.characters[1].nl = 'Being headpatted.';
  f.characters[1].tag = 'girl, black hair';
  const run = (suffix: string) => auditInput(['甲方揉了揉乙方的脑袋。', suffix], [f]);
  const a = run('丙方举手。'),
    b = run('后续长名拿着相机。');
  expect(a.messages).toEqual(b.messages);
  expect(a.safe).toEqual(b.safe);
  expect(JSON.stringify(a.messages)).not.toContain('raises her hand');
  expect(JSON.stringify(a.messages)).toContain('black hair');
});

it('[Q-06] 前楼末尾纯图、系统、作者说明', () => {
  expect(
    handover4(
      [
        message('在教室。\n她坐下。\nPS：结束'),
        message('<bbi_image>ink</bbi_image>'),
        { ...message('系统'), is_system: true, extra: { type: 'sys' } },
      ],
      3,
    ),
  ).toBe('在教室。\n她坐下。');
});

it('[Q-07] 关键换装在旧证据第 184 字之后', () => {
  const a = auditInput(
    ['铺垫'.repeat(150) + '，甲方穿着红色皮衣。', '她说话。', '她坐下。', '她等着。'],
    [candidate()],
  );
  expect(evidenceWindow(a.segments, 'P4', a.tape).text).toContain('甲方穿着红色皮衣');
});

it('[Q-08] 新增证据超预算', () => {
  const a = auditInput(Array(60).fill('甲方拉住乙方的手臂。'), [candidate()]);
  let n = 0;
  buildGroundingVerifyMessages({
    ...a,
    images: [candidate('1girl', 1, 60)],
    cutoff: 'P60',
    nlOn: true,
    lockedSize: null,
    onEvidenceBytes: (x) => (n = x),
  });
  expect(new TextEncoder().encode(s4Advice(a.segments)).length).toBeLessThanOrEqual(768);
  expect(n).toBeGreaterThan(0);
  expect(n).toBeLessThanOrEqual(1536);
});

it('[Q-09] groundingVerify=false 或单槽', async () => {
  config.groundingVerify = false;
  ask.mockResolvedValueOnce(budgetPlan([candidate('3girls', 3)]));
  await requestFloorTags(0);
  expect(ask).toHaveBeenCalledTimes(1);
  expect(strategy([candidate()], undefined, false).path).toBe('off');
});

it('[Q-10] 失败重试五次后规划成功', async () => {
  config.retryCount = 5;
  config.groundingVerify = true;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  for (let i = 0; i < 5; i++) ask.mockResolvedValueOnce('bad');
  ask.mockResolvedValueOnce(budgetPlan([candidate('3girls', 3)])).mockResolvedValueOnce('{"fixes":[]}');
  await requestFloorTags(0);
  expect(ask).toHaveBeenCalledTimes(7);
  expect(reports().some((s) => s?.calls.total === 7)).toBe(true);
});

it('[Q-11] 核验模拟 108 秒成功', async () => {
  vi.useFakeTimers();
  try {
    const d = deferred<string>();
    const job = withDeadline(new AbortController().signal, deadlineMs('L2'), () => d.promise);
    await vi.advanceTimersByTimeAsync(108000);
    d.finish('ok');
    expect(await job).toBe('ok');
    expect(deadlineMs('L1', 240)).toBe(180000);
  } finally {
    vi.useRealTimers();
  }
});

it('[Q-12] 渠道更小超时或用户取消', async () => {
  expect(deadlineMs('L1', 12)).toBe(12000);
  const parent = new AbortController();
  const d = deferred<string>();
  const job = withDeadline(parent.signal, 12000, () => d.promise);
  parent.abort();
  d.finish('late');
  await expect(job).rejects.toMatchObject({ name: 'AbortError' });
});

it('[Q-13] 同渠道两楼并发', async () => {
  config.groundingVerify = true;
  const d = deferred<string>();
  ask
    .mockResolvedValueOnce(budgetPlan([candidate('3girls', 3)]))
    .mockReturnValueOnce(d.promise)
    .mockResolvedValueOnce(budgetPlan());
  const a = requestFloorTags(0);
  await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
  const b = requestFloorTags(1);
  await Promise.resolve();
  expect(ask).toHaveBeenCalledTimes(2);
  d.finish('{"fixes":[]}');
  await Promise.all([a, b]);
  expect(ask).toHaveBeenCalledTimes(3);
});
