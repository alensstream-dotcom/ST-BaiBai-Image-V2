import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cancelFloorTags, requestFloorTags, requestFocusedFloorTags, requestSlotTag } from './runner';
import { requestCompletion, requestViaPreset } from '@/api/client';
import { clearOuterFilterMemory, createContentFilterError } from '@/api/outerFilter';
import { BBI_V3_STATE_EXTRA_KEY, readV3FloorState } from '@/v3/storyStore';
import { clearAutoGenerateFlags, consumeAutoGenerate } from '@/floor/autoGenerate';
import { beginLlm, records, resetHistory, type LlmRecord } from '@/state/history';
import { parseImageTags, parseImageTagContent } from '@/st/imageTagRegex';
import {
  charTagsBeforeFloor, hydrateCharTags, readCharTagFloorDelta, setGlobalCharTagSource,
} from '@/state/charTags';
import { readWardrobeFloorDelta } from './wardrobe';

const { ask, build, config, route } = vi.hoisted(() => ({
  route: { preset: false, channel: false, nai: true, comic: false },
  ask: vi.fn<(input: Array<{ role: string; content: string }>) => Promise<string>>(),
  build: vi.fn(async (..._args: unknown[]) => []),
  config: {
    v3CallMode: 'single', enabled: true, retryCount: 0, minImages: 0, maxImages: 6,
    autoGenerate: true, prompts: {} as Record<string, string>,
  },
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
  config.v3CallMode = 'single';
  config.retryCount = 0;
  config.prompts = {};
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
    config.v3CallMode = 'deep';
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

    it('遇到上游外审拦截后自动升档防外审脱敏补投，有风险线索楼层继承档位直发，无风险日常/成年楼层恢复原文直发不被锁死', async () => {
      ctx.chat[0] = message('华老师看着穿校服的16岁少女站在教室门口。');
      ctx.chat[1] = message('华老师又叫住了16岁少女。');
      ctx.chat[2] = message('三十八岁的徐嫣语在客厅沙发上笑着递给他一杯热茶。');
      ask
        .mockRejectedValueOnce(createContentFilterError('上游内容审核拦截 (PROHIBITED_CONTENT)', 'blockReason: PROHIBITED_CONTENT'))
        .mockResolvedValueOnce(single())
        .mockResolvedValueOnce(single('night'))
        .mockResolvedValueOnce(single('noon'));

      await requestFloorTags(0);
      expect(ask).toHaveBeenCalledTimes(2);
      // 第一次原文直发，第二次自动脱敏 T1
      expect(ask.mock.calls[0][0].at(-1)?.content).toContain('华老师');
      expect(ask.mock.calls[1][0].at(-1)?.content).not.toMatch(/老师|16岁|校服|少女/);
      expect(ask.mock.calls[1][0].at(-1)?.content).toContain('华导师');
      expect(ask.mock.calls[1][0].at(-1)?.content).toContain('教室');
      expect(budgets()).toMatchObject([{ planning: 1, limit: 1, total: 1 }]);
      expect(ctx.saveChat).toHaveBeenCalledTimes(1);

      // 下一楼仍含风险线索（16岁），记住 T1 档位直接脱敏直发过审，不再白撞
      await requestFloorTags(1);
      expect(ask).toHaveBeenCalledTimes(3);
      expect(ask.mock.calls[2][0].at(-1)?.content).not.toMatch(/老师|16岁|少女/);
      expect((records[0] as LlmRecord).source).toContain('防外审T1');
      expect(ctx.saveChat).toHaveBeenCalledTimes(2);

      // 再下一楼是无风险日常成年楼层，不被历史 T1 永久连坐，恢复 T0 原文直发
      await requestFloorTags(2);
      expect(ask).toHaveBeenCalledTimes(4);
      expect(ask.mock.calls[3][0].at(-1)?.content).toContain('三十八岁的徐嫣语');
      expect((records[0] as LlmRecord).source).toBe('自动 tag · V3单次分工(第 2 楼)');
      expect(ctx.saveChat).toHaveBeenCalledTimes(3);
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

  it.each(['single', 'deep'] as const)('%s 全男长楼不触发静默补投，零图仍提交状态', async mode => {
    config.v3CallMode = mode;
    const story = '陈川走过大厅。'.repeat(220);
    ctx.chat[0] = message(story);
    ask.mockResolvedValueOnce(JSON.stringify({
      world: { id: 'W7' }, identityUpdates: [{ id: 'C01', canonical: '陈川', gender: 'boy' }],
      events: [{ id: 'e', actors: ['陈川'], wardrobePatch: { C01: { top: 'blue shirt' } } }],
      sceneEnd: { location: '大厅' }, shots: [], visual: [],
    }));
    await requestFloorTags(0);
    expect(ask).toHaveBeenCalledOnce();
    expect(ctx.chat[0].mes).toBe(story);
    expect(readV3FloorState(ctx.chat[0])?.snapshot).toMatchObject({
      lastScene: { location: '大厅' }, identities: [['C01', { gender: 'boy' }]],
      wardrobes: [['C01@W7', { top: 'blue shirt' }]],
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

  it('自定义提示词页的 V3 规范与导演范例库会真实生效（单次分工与双棒模式）', async () => {
    config.v3CallMode = 'single';
    config.prompts = {
      v3SingleSystem: '【自定义单次规范】仅测试透传',
      v3DirectorExemplars: '【自定义纯文本范例参考】测试生效',
    };
    ask.mockResolvedValueOnce(JSON.stringify({
      world: { id: 'W1', name: '现代', era: 'modern' },
      identityUpdates: [{ id: 'C01', canonical: '林雪', gender: 'girl' }],
      events: [{ id: 'E1', timeline: 'present', actors: ['C01'] }],
      shots: [{ id: 'S1', eventId: 'E1', visible: ['C01'], pos: 'P1.1', action: '站立', size: 'portrait' }],
      visual: [{ shotId: 'S1', scene: ['indoors'], actors: [{ ref: 'C01', motion: ['standing'], nl: '' }], nl: '' }],
    }));
    await requestFloorTags(0);
    const singleMsgs = ask.mock.calls[0][0];
    expect(singleMsgs.some(m => m.role === 'system' && m.content === '【自定义单次规范】仅测试透传')).toBe(true);
    expect(singleMsgs.some(m => m.role === 'user' && m.content.includes('【自定义纯文本范例参考】测试生效'))).toBe(true);

    ask.mockReset();
    ctx = createContext();
    config.v3CallMode = 'deep';
    config.prompts = {
      v3Stage1System: '【自定义第一棒规范】',
      v3Stage2System: '【自定义第二棒规范】',
      v3DirectorExemplars: '【双棒自定义范例】',
    };
    ask.mockResolvedValueOnce(stage1()).mockResolvedValueOnce(stage2());
    await requestFloorTags(0);
    expect(ask.mock.calls[0][0].some(m => m.role === 'system' && m.content === '【自定义第一棒规范】')).toBe(true);
    expect(ask.mock.calls[1][0].some(m => m.role === 'system' && m.content === '【自定义第二棒规范】')).toBe(true);
    expect(ask.mock.calls[1][0].some(m => m.role === 'user' && m.content.includes('【双棒自定义范例】'))).toBe(true);
  });
});
