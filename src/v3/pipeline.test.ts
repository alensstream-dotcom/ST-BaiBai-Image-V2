import { beforeEach, describe, expect, it, vi } from 'vitest';
import { scanDirectorExemplars } from '@/autoTag/directorExemplarLibrary';
import { buildStage1Messages, buildStage2Messages } from './prompts';
import { V3StoryStore } from './storyStore';
import {
  extractJsonObject, parseStage1Output, parseStage2Output, runV3FloorPipeline, type V3FloorPipelineParams,
} from './pipeline';

vi.mock('./prompts', () => ({
  buildStage1Messages: vi.fn(() => []), buildStage2Messages: vi.fn(() => []),
}));
vi.mock('@/autoTag/directorExemplarLibrary', () => ({
  scanDirectorExemplars: vi.fn(() => ({ matchedIds: ['card'], text: 'sample' })),
}));

describe('模型响应校验', () => {
  it('剥离思考与围栏，跳过无效对象，保留引号中的花括号和尾逗号', () => {
    const data = { key: 'text "},] and ,}', arr: [{ value: 'a' }] };
    const raw = JSON.stringify(data).replace('}]', ',},]').replace(/}$/, ',}');
    expect(extractJsonObject('<think>\n{"skip":true}\n</think>例 {bad}\n```json\n' + raw + '\n``` end {}')).toEqual(data);
  });
  it('前文序号不影响首个对象，后续对象不拼接', () => {
    expect(extractJsonObject('[1] 说明 {"images":[]} 后文 {"abc":true}')).toEqual({ images: [] });
  });
  it.each(['', 'true', '[]', '[{"images":[]}]', '<think>{"images":[]}</think>', '{broken}'])(
    '排除非对象 %s', raw => expect(() => extractJsonObject(raw)).toThrow(),
  );
  it.each(['{}', '{"events":"bad"}', '{"shots":[null]}', '{"events":[{}]}',
    '{"events":[{"id":"e"},{"id":"e"}]}', '{"shots":[{"id":"s","eventId":"e"}]}',
    '{"identityUpdates":[{}]}', '{"events":[],"shots":null}', '{"identityUpdates":[{"id":"C1","eventId":"missing"}]}',
    '{"events":[{"id":"e","wardrobePatch":{"C1":{"mode":"drop"}}}]}'])(
    '场记不完整时抛错 %s', raw => expect(() => parseStage1Output(raw)).toThrow(),
  );
  it('规范化 ID、方向、缺省时间与衣橱清空指令', () => {
    const out = parseStage1Output(JSON.stringify({
      events: [{ id: ' e ', wardrobePatch: { C1: { top: null, state: [], clearSlots: [' outer '] } } }],
      shots: [{ id: 's', eventId: ' e ', size: '16:9', visible: ['C1', 2] }],
    }));
    expect(out.events?.[0]).toMatchObject({
      timeline: 'present', wardrobePatch: { C1: { top: null, state: [], clearSlots: ['outer'] } },
    });
    expect(out.shots?.[0]).toMatchObject({ eventId: 'e', size: 'landscape', visible: ['C1'] });
  });
  it.each(['null', '{}', '{"images":null}', '{"images":[{}]}', '{"images":[null]}',
    '{"images":[{"tag":"a</tag>"}]}'])('翻译拒绝坏格式 %s', raw => expect(() => parseStage2Output(raw)).toThrow());
  it('空数组合法，漏给 shotId 时保留供位置兜底', () => {
    expect(parseStage2Output('{"images":[]}')).toEqual({ images: [] });
    expect(parseStage2Output('{"images":[{"tag":"  ink ","characters":[{"name":"青","tag":"girl"}]}]}').images)
      .toMatchObject([{ shotId: '', tag: 'ink', characters: [{ name: '青', tag: 'girl', nl: '' }] }]);
  });
});

function stage1(n = 2) {
  return {
    world: { id: 'W1', name: '学校', era: 'modern' },
    identityUpdates: [{ id: 'C03', canonical: '小青', gender: 'girl', eventId: 'e',
      body: { hair: 'black hair', source: 'explicit' } }],
    events: [
      { id: 'e', actors: ['C03'], wardrobePatch: { C03: { top: 'shirt' } } },
      { id: 'd', timeline: 'dream', wardrobePatch: { C03: { top: 'suit' } } },
    ],
    shots: Array.from({ length: n }, (_, i) => ({
      id: 's' + i, eventId: 'e', visible: ['C03'], pos: 'P' + (i + 1) + '.1',
      action: '动作' + i, evidence: '证据' + i, size: 'landscape',
    })),
  };
}
const image = (shotId: string) => ({ shotId, tag: 'frame ' + shotId });
function fixture(...responses: unknown[]) {
  const storeBefore = new V3StoryStore();
  const callLlm = vi.fn<V3FloorPipelineParams['callLlm']>(async (_, _label, validate) => {
    const response = responses.shift();
    if (response instanceof Error) throw response;
    const raw = typeof response === 'string' ? response : JSON.stringify(response);
    validate(raw);
    return raw;
  });
  const params: V3FloorPipelineParams = {
    floor: 7, swipe: 1, storeBefore,
    segments: Array.from({ length: 8 }, (_, i) => ({ id: 'P' + (i + 1), text: '小青。', sourceLine: i * 2 })),
    minShots: 0, maxShots: 8, usePreset: true, nlOn: true, lockedSize: null,
    retries: 0, bookMemoryText: '前楼记忆', userNote: '正面', callLlm,
  };
  return { params, storeBefore, callLlm };
}
const batches = () => vi.mocked(buildStage2Messages).mock.calls.map(([options]) =>
  options.snapshots.map(s => s.shotId));

describe('V3 双阶段编排', () => {
  beforeEach(() => vi.clearAllMocks());
  it('零帧只调用场记，保留推演状态、角色建档与原 store 隔离', async () => {
    const { params, storeBefore, callLlm } = fixture(stage1(0));
    const { plan, nextStore, worldId, stats } = await runV3FloorPipeline(params);
    expect(storeBefore.worlds.size).toBe(0);
    expect(worldId).toBe('W1');
    expect(nextStore.wardrobes.get('C03@W1')?.top).toBe('shirt');
    expect(plan.images).toEqual([]);
    expect(plan.changes).toMatchObject([{ name: '小青', field: 'new', sourceLine: 0 }]);
    expect(JSON.parse(plan.changes[0].value)).toMatchObject({ sex: '1girl', hair: 'black hair' });
    expect(stats.stage2Calls).toBe(0);
    expect(callLlm).toHaveBeenCalledOnce();
    expect(scanDirectorExemplars).not.toHaveBeenCalled();
  });
  it('只用已选现实镜头扫描范例，锁定方向，禁用人物和 Base 的 NL，按场记顺序回填锚点', async () => {
    const first = stage1(4);
    first.shots[1].eventId = 'd';
    const { params, storeBefore } = fixture(first, { images: [
      { ...image('s2'), position: 'P8' },
      { shotId: 's0', tag: 'side view, ink', nl: 'prose', characters: [{ name: '小青', tag: '1girl', nl: 'text' }] },
    ] });
    storeBefore.applyStage1Delta(6, { world: { id: 'W0', name: '前景' } });
    const { plan, stats } = await runV3FloorPipeline({ ...params, maxShots: 2, lockedSize: 'portrait', nlOn: false });
    expect(buildStage1Messages).toHaveBeenCalledWith(expect.objectContaining({
      memoryBlock: expect.stringContaining('W0'), formattedStory: expect.stringContaining('[P1.1] 小青。'),
      userNote: '正面', bookMemoryText: '前楼记忆', maxShots: 2,
    }));
    expect(scanDirectorExemplars).toHaveBeenCalledWith({
      targetStoryText: '动作0\n证据0\n动作2\n证据2', nlOn: false, lockedSize: 'portrait', maxExemplars: 3,
    });
    expect(batches()).toEqual([['s0', 's2']]);
    expect(vi.mocked(buildStage2Messages).mock.calls[0][0].directorExemplarsText).toBe('sample');
    expect(plan.images).toMatchObject([
      { position: 'P1', sourceLine: 0, size: 'portrait', tag: 'from side, ink', nl: '',
        characters: [{ name: '小青', tag: 'girl', nl: '' }] },
      { position: 'P3', sourceLine: 4, tag: 'frame s2' },
    ]);
    expect(stats.exemplarIds).toEqual(['card']);
  });
  it.each(['slot', 'focus'] as const)('%s 模式可取梦境，下一楼仍使用现实状态', async taskMode => {
    const first = stage1(1);
    first.shots[0].eventId = 'd';
    const { params } = fixture(first, { images: [image('s0')] });
    const { plan, nextStore } = await runV3FloorPipeline({ ...params, taskMode });
    expect(plan.images[0].size).toBe('landscape');
    expect(vi.mocked(buildStage2Messages).mock.calls[0][0].snapshots[0].characters[0].currentOutfit).toBe('suit');
    expect(nextStore.wardrobes.get('C03@W1')?.top).toBe('shirt');
  });
  it('优先显式 shotId，再按位置和索引；重复或未知 ID 不抢缺口', async () => {
    const { params } = fixture(stage1(4), { images: [
      { tag: 'third', position: '[P3.1]' }, { tag: 'second' }, image('s0'), image('s0'), image('invalid'),
    ] }, { images: [{ tag: 'last' }] });
    const { plan, stats } = await runV3FloorPipeline(params);
    expect(plan.images.map(f => f.tag)).toEqual(['frame s0', 'second', 'third', 'last']);
    expect(batches()).toEqual([['s0', 's1', 's2', 's3'], ['s3']]);
    expect(stats.missingRetries).toBe(1);
    expect(vi.mocked(buildStage2Messages).mock.calls[1][0].isRetryMissing).toBe(true);
  });
  it('先批量补译，再逐一补齐剩余镜头，仍按分镜原序输出', async () => {
    const { params } = fixture(stage1(4), { images: [image('s1')] }, { images: [image('s2')] },
      { images: [image('s0')] }, { images: [image('s3')] });
    const { plan, stats } = await runV3FloorPipeline(params);
    expect(batches().slice(1)).toEqual([['s0', 's2', 's3'], ['s0'], ['s3']]);
    expect(plan.images.map(f => f.tag)).toEqual(['frame s0', 'frame s1', 'frame s2', 'frame s3']);
    expect(stats.missingShotIds).toEqual([]);
  });
  it('匿名帧先对齐句级锚点，再对齐段落，避免同段互抢', async () => {
    const first = stage1(3);
    first.shots[2].pos = 'P2.2';
    const { params } = fixture(first, { images: [
      { tag: 'third', position: 'P2' }, { tag: 'second', position: '[p2.1]' }, { tag: 'first' },
    ] });
    const { plan } = await runV3FloorPipeline(params);
    expect(plan.images.map(f => f.tag)).toEqual(['first', 'second', 'third']);
  });
  it('补翻出错也不再按常规重试，整楼最多补四次且保留成功帧', async () => {
    const { params, callLlm } = fixture(stage1(7), { images: [image('s0')] }, 'bad', { images: [] },
      new Error('offline'), { images: [image('s3')] });
    const { plan, stats } = await runV3FloorPipeline({ ...params, retries: 5 });
    expect(callLlm).toHaveBeenCalledTimes(6);
    expect(stats.missingRetries).toBe(4);
    expect(stats.missingShotIds).toEqual(['s1', 's2', 's4', 's5', 's6']);
    expect(plan.images.map(f => f.tag)).toEqual(['frame s0', 'frame s3']);
  });
  it('单帧漏译只补一次，空数组也合法', async () => {
    const { params } = fixture(stage1(1), { images: [] }, { images: [] });
    const { plan, stats } = await runV3FloorPipeline(params);
    expect(stats.missingRetries).toBe(1);
    expect(plan.images).toEqual([]);
  });
  it('每棒独立重试请求和校验失败，返回时不重复请求场记', async () => {
    const { params } = fixture(new Error('offline'), '{}', stage1(1), 'broken', { images: [image('s0')] });
    const { stats } = await runV3FloorPipeline({ ...params, retries: 2 });
    expect(stats).toMatchObject({ stage1Calls: 3, stage2Calls: 2, missingRetries: 0 });
  });
  it('重试耗尽时拒绝，无下游调用', async () => {
    const { params, callLlm } = fixture('bad', '{}', stage1(0));
    await expect(runV3FloorPipeline({ ...params, retries: 1 })).rejects.toThrow();
    expect(callLlm).toHaveBeenCalledTimes(2);
    expect(buildStage2Messages).not.toHaveBeenCalled();
  });
  it('支持直接返回原文的渠道', async () => {
    const { params } = fixture();
    const { plan } = await runV3FloorPipeline({ ...params, callLlm: async () => JSON.stringify(stage1(0)) });
    expect(plan.images).toEqual([]);
  });
  it('取消后即使渠道返回部分帧也不补翻', async () => {
    const controller = new AbortController();
    const { params, callLlm } = fixture(stage1(2), { images: [image('s1')] });
    const pending = runV3FloorPipeline({ ...params, signal: controller.signal, retries: 2, callLlm: async (...args) => {
      const result = await callLlm(...args);
      if (args[1].includes('视觉翻译')) controller.abort();
      return result;
    } });
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(callLlm).toHaveBeenCalledTimes(2);
  });
});
