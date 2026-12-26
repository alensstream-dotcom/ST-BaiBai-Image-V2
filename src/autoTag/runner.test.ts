import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cancelFloorTags, requestFloorTags, requestFocusedFloorTags, requestSlotTag } from './runner';
import { clearAutoGenerateFlags, consumeAutoGenerate } from '@/floor/autoGenerate';
import { beginLlm, records, resetHistory, type LlmRecord } from '@/state/history';
import { diagnosticView } from '@/pages/history/diagnosticView';
import { parseImageTags, parseImageTagContent } from '@/st/imageTagRegex';
import {
  BBI_CHAR_EXTRA_KEY, charTagsBeforeFloor, emptyCharFields, hydrateCharTags,
  readCharTagFloorDelta, setGlobalCharTagSource,
} from '@/state/charTags';
import { BBI_WARDROBE_EXTRA_KEY, readWardrobeFloorDelta, wardrobeStateBeforeFloor } from './wardrobe';

const { ask, build, config } = vi.hoisted(() => ({
  ask: vi.fn<(input: Array<{ role: string; content: string }>) => Promise<string>>(),
  build: vi.fn(async (..._args: unknown[]) => []),
  config: { enabled: true, retryCount: 0, minImages: 0, maxImages: 6, groundingVerify: false,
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
  autoTagProfile: () => ({ comic: false, naiCharPrompts: true, nl: true, lockedSize: null }),
  buildAutoTagMessages: build, buildPresetWorldInfoScanPrompts: () => [],
}));
vi.mock('@/autoTag/presetMode', () => ({ resolveTagGenSelection: () => ({ mode: 'independent' }) }));
vi.mock('@/state/settings', () => ({
  settings: { enabled: true, autoTag: config, excludes: { customStripTags: [] } },
  getTagGenChannel: () => null, isCurrentChatExcluded: () => false, DEFAULT_JAILBREAK_PROMPT: '',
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
  const budgets = () => vi.mocked(console.info).mock.calls.map(([s]) => String(s))
    .filter(line => line.includes('runForFloor:budget ')).map(line => JSON.parse(line.slice(line.indexOf('{'))));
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
