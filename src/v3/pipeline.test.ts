import { beforeEach, describe, expect, it, vi } from 'vitest';
import { scanDirectorExemplars } from '@/autoTag/directorExemplarLibrary';
import { buildSingleCallMessages, buildStage1Messages, buildStage2Messages } from './prompts';
import { V3StoryStore } from './storyStore';
import {
  resolveProtagonistId, extractJsonObject, parseSingleCallOutput, parseStage1Output, parseStage2Output,
  runV3FloorPipeline, runV3SingleCallPipeline, type V3FloorPipelineParams,
} from './pipeline';

vi.mock('./prompts', () => ({
  buildStage1Messages: vi.fn(() => []), buildStage2Messages: vi.fn(() => []), buildSingleCallMessages: vi.fn(() => []),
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

function visual(shotId: string, tag = 'rain') {
  return {
    shotId, scene: [tag], nl: 'Light rain.', negative: ['blur'],
    actors: [{ ref: 'C03', motion: ['waving'], nl: 'She waves.' }],
  };
}

describe('v3.5.5 两种生产入口', () => {
  function pairedPlan() {
    return {
      world: { id: 'W1', name: '码头', era: 'modern' },
      identityUpdates: [
        { id: 'C01', canonical: '许言雨', aliases: ['Alice Chen'], gender: 'girl', body: { hair: 'black hair, low twintails', eyes: 'gold eyes', source: 'explicit' } },
        { id: 'C02', canonical: '林清', aliases: ['Lynn'], gender: 'girl', body: { hair: 'brown hair, crown braid', eyes: 'blue eyes', source: 'explicit' } },
      ],
      events: [{ id: 'e', actors: ['C01', 'C02'], wardrobePatch: {
        C01: { top: 'white blouse', footwear: 'red boots' }, C02: { top: 'green shirt' },
      } }],
      shots: [{ id: 's', eventId: 'e', visible: ['C01', 'C02'], pos: 'P1.1', shotSize: 'full body', camera: 'third_person' }],
    };
  }

  it('单棒用锁定 ID 绑定别名、分配左右并报告渲染发长，当前档案不写回', async () => {
    const { params, callLlm } = fixture({ ...pairedPlan(), visual: [{
      shotId: 's', scene: ['standing side by side'], nl: 'Alice Chen stands beside Lynn.',
      actors: [{ ref: 'C02', motion: ['standing'], nl: 'Lynn waves.' }, { ref: 'C01', motion: ['standing'] }],
    }] });
    const result = await runV3SingleCallPipeline(params);
    expect(callLlm).toHaveBeenCalledTimes(1);
    expect(result.plan.images[0].nl).toBe('The girl on the left stands beside the girl on the right.');
    expect(result.plan.images[0].characters.map(ch => ch.name)).toEqual(['许言雨', '林清']);
    expect(result.plan.images[0].characters[0].tag).toContain('low twintails, medium hair');
    expect(result.plan.images[0].characters[1].nl).toBe('The girl on the right waves.');
    expect(result.nextStore.bodies.get('C01@W1')?.hair).toBe('black hair, low twintails');
    expect(result.wardrobeDiagnostics[0]).toMatchObject({
      assignedPositions: ['C01', 'C02'], inferredHairLengths: { C01: 'medium', C02: 'long' }, rewrittenNameCount: 3,
    });
  });

  it('双棒继承精确句足部意图和档案发长，随即编译必见鞋袜，NL 开关关闭', async () => {
    const plan = pairedPlan();
    plan.shots[0] = { ...plan.shots[0], visible: ['C01'], shotSize: 'close-up' };
    const { params, callLlm } = fixture(plan, { images: [{
      shotId: 's', tag: '1girl, close-up', nl: 'Alice Chen ties a lace.',
      characters: [{ name: '许言雨', tag: 'girl, low twintails, tying shoelaces', nl: 'Alice Chen kneels.' }],
    }] });
    params.segments[0].text = '许言雨弯腰系鞋带。随后抬起头。';
    const result = await runV3FloorPipeline({ ...params, nlOn: false, lockedSize: 'landscape' });
    expect(callLlm).toHaveBeenCalledTimes(2);
    expect(vi.mocked(buildStage2Messages).mock.calls.at(-1)?.[0].snapshots[0]).toMatchObject({
      shotSize: 'full body', characters: [{ fixedLook: expect.stringContaining('low twintails, medium hair') }],
    });
    const frame = result.plan.images[0];
    expect(frame).toMatchObject({ tag: '1girl, full body', nl: '', size: 'landscape' });
    expect(frame.characters[0]).toMatchObject({ name: '许言雨', nl: '', tag: expect.stringContaining('red boots') });
    expect(frame.characters[0].tag).toContain('low twintails, medium hair');
    expect(result.wardrobeDiagnostics[0]).toMatchObject({ originalFraming: 'close-up', finalFraming: 'full body', framing: 'full body' });
  });

  it('双棒同行背影也清理孤立背景、复述眼色和无效交互，角色名字保持绑定', async () => {
    const { params, callLlm } = fixture(pairedPlan(), { images: [{
      shotId: 's', tag: '2girls, full body, from behind, walking together', nl: 'Lynn follows beside Xu Yanyu.',
      characters: [
        { name: '林清', tag: 'girl, walking, background, detailed background, blue eyes, on right', nl: 'Lynn has blue eyes.' },
        { name: '许言雨', tag: 'girl, walking, gold eyes, looking at viewer, on left, target#her', nl: '' },
      ],
    }] });
    const result = await runV3FloorPipeline(params);
    expect(callLlm).toHaveBeenCalledTimes(2);
    const frame = result.plan.images[0];
    expect(frame.characters.map(ch => ch.name)).toEqual(['许言雨', '林清']);
    for (const ch of frame.characters) {
      expect(ch.tag).toContain('from behind');
      expect(ch.tag).not.toMatch(/eyes|looking at viewer|target#her/);
    }
    expect(frame.characters[1].tag.split(', ')).not.toContain('background');
    expect(frame.characters[1].tag).toContain('detailed background');
    expect(frame.nl).toBe('The girl on the right follows beside the girl on the left.');
    expect(result.wardrobeDiagnostics[0]).toMatchObject({
      hiddenEyeActors: expect.arrayContaining(['C01', 'C02']), repairedTravelActors: expect.arrayContaining(['C01', 'C02']),
      removedInvalidInteractions: ['target#her'],
    });
  });
});

describe('单次输出解析和截断恢复', () => {
  it('完整回复校验上半场和每镜字段，去除首尾空白', () => {
    const data = { ...stage1(1), visual: [visual(' s0 ', ' rain ')] };
    const raw = JSON.stringify(data);
    const { visual: frames, ...plan } = parseSingleCallOutput(raw);
    expect(plan).toEqual(parseStage1Output(raw));
    expect(frames).toEqual([visual('s0')]);
    expect(parseSingleCallOutput(JSON.stringify(stage1(0))).visual).toEqual([]);
  });

  it.each([
    { shotId: '' }, { scene: 'rain' }, { scene: ['</tag>'] }, { scene: [1] },
    { actors: {} }, { actors: [{ ref: ' ', motion: [] }] }, { actors: [{ ref: 'C03', motion: 'smile' }] },
    { actors: [{ ref: 'C03', motion: ['</characters>'] }] }, { nl: '<bbi_image>' }, { negative: 'blur' },
  ])('拒绝格式错误或嵌套图片标记 %#', invalid => {
    const data = { ...stage1(1), visual: [{ ...visual('s0'), ...invalid }] };
    expect(() => parseSingleCallOutput(JSON.stringify(data))).toThrow();
  });

  it('任意尾部截断只取已闭合镜头，忽略嵌套、前言、字符串内括号和转义引号', () => {
    const plan = { ...stage1(3), sceneEnd: { summary: '雨中 "visual": [ 记事' } };
    const frames = [visual('s2'), visual('s0'), visual('s1')];
    frames[1].actors[0].nl = 'The sign reads "}, ]" and \\{,}.';
    const prefix = '<think>{"shots":[]}</think>[1] ' + JSON.stringify(plan).slice(0, -1);
    const parts = frames.map(frame => JSON.stringify(frame));
    const raw = prefix + ', "visual" : [ ' + parts.join(',') + ']}';
    const expectedPlan = parseStage1Output(JSON.stringify(plan));
    const ends = parts.map(part => raw.indexOf(part) + part.length);
    for (let end = prefix.length; end <= raw.length; end++) {
      const recovered = parseSingleCallOutput(raw.slice(0, end));
      expect(recovered, '截断位置 ' + end).toEqual({
        ...expectedPlan, visual: frames.slice(0, ends.filter(i => i <= end).length),
      });
    }
  });

  it.each([
    '{"events":[{"id":"e"}],"shots":[{"id":"s"',
    '{"world":{},"visual":[{"shotId":"s"',
    '{"events":[],"shots":[{"id":"s","eventId":"absent"}],"visual":[',
    '{"events":[],"shots":[],"visual":[{"scene":[],"actors":[]}, {',
    '{"events":[],"shots":[],"visual":[{bad}]}',
    '[{"events":[],"shots":[],"visual":[',
  ])('计划不完整或已闭合内容错误时拒绝 %#', raw => {
    expect(() => parseSingleCallOutput(raw)).toThrow();
  });

  it('无任何 JSON 对象时区分上游外审拦截、模型安全拒答与普通非 JSON 文本，不再误报为单次分工计划不完整', () => {
    expect(() =>
      parseSingleCallOutput(
        'blockReason: PROHIBITED_CONTENT\nblockReasonMessage: The prompt could not be submitted.',
      ),
    ).toThrow(/上游内容审核拦截/);
    expect(() =>
      parseSingleCallOutput(
        'I cannot generate explicit sexual storyboards or NAI 4.5 image-generation prompts.\n**Reason for refusal:** explicit sexual acts',
      ),
    ).toThrow(/模型安全拒答/);
    expect(() =>
      parseSingleCallOutput(
        '无法完成生成露骨色情画面分镜与 NAI 4.5 视觉提示词的请求。- **内容与拒绝说明**：略。\n{"world":{"id":"W1"},"events":[],"shots":[],"visual":[]}',
      ),
    ).toThrow(/模型软拒答/);
    expect(() => parseSingleCallOutput('抱歉，这里是一段纯说明文字。')).toThrow(/模型未返回有效 JSON/);
  });
});

describe('W5-7 跨楼常服恢复', () => {
  it('前楼脱衣后只更新另一人的穿着，公共镜头恢复常服，私密镜头和存档仍按真实衣槽处理', async () => {
    const scenes = ['school archive room', 'archive room, standing sex', 'university library', 'bathroom'];
    const { params, storeBefore } = fixture({
      world: { id: 'W1' },
      events: [{ id: 'e', wardrobePatch: { C03: { top: 'light plaid shirt', state: ['open shirt', 'exposed panties'] } } }],
      shots: scenes.map((_, i) => ({
        id: 's' + i, eventId: 'e', pos: 'P1.1', visible: ['C01', 'C03'], shotSize: 'full body',
        camera: i === 2 ? 'pov' : 'third_person',
      })),
      visual: scenes.map((scene, i) => ({
        shotId: 's' + i, scene: ['2girls', scene], actors: [{ ref: 'C01', motion: i === 2 ? ['pov hands'] : [] }],
      })),
    });
    const clothes = { top: 'charcoal gray turtleneck', bottom: 'black jeans' };
    storeBefore.applyStage1Delta(63, {
      world: { id: 'W1' },
      identityUpdates: [{ id: 'C01', canonical: '林岳', gender: 'boy' }, { id: 'C03', canonical: '小青', gender: 'girl' }],
      events: [{ id: 'a', wardrobePatch: { C01: clothes } }],
    });
    storeBefore.applyStage1Delta(64, { events: [{ id: 'b', wardrobePatch: { C01: { mode: 'undress_all' } } }] });
    const saved = storeBefore.toSnapshot();
    const { plan, nextStore } = await runV3SingleCallPipeline({
      ...params, floor: 65, storeBefore: V3StoryStore.fromSnapshot(saved, 65),
    });
    expect(plan.images.map(frame => frame.characters[0].tag)).toEqual([
      'boy, charcoal gray turtleneck, black jeans', 'boy, nude, penis',
      'boy, head out of frame, pov hands, charcoal gray sleeves', 'boy, nude',
    ]);
    for (const frame of plan.images) expect(frame.tag).toMatch(/^1girl, 1boy,/);
    expect(nextStore.wardrobes.get('C01@W1')).toMatchObject({ top: '', bottom: '', lastClothed: clothes, updatedAt: 64 });
    expect(storeBefore.toSnapshot()).toEqual(saved);
  });
});

describe('W2 连楼和逐镜回归', () => {
  beforeEach(() => vi.clearAllMocks());
  it('同一楼两镜从纯观看切到单手递杯，人数、发型、状态和道具仅按本帧投影', async () => {
    const hair = 'long wavy dark brown hair tied in high ponytail';
    const frame = (id: string, eventId: string) => ({
      id, eventId, pos: 'P1.1', visible: ['C01', 'C08'], camera: 'pov', shotSize: 'upper body',
    });
    const { params, callLlm } = fixture({
      world: { id: 'W1' },
      identityUpdates: [
        { id: 'C01', canonical: '陆辰东', gender: 'boy' },
        { id: 'C08', canonical: '小青', gender: 'girl', body: {
          source: 'explicit', hair, body: 'refined delicate face, bright smile', extra: 'gentle beauty, shy',
        } },
      ],
      events: [
        { id: 'a', wardrobePatch: {
          C08: { top: 'white shirt', bottom: 'black pants', state: ['panicked', 'bare swollen ankle', 'one shoe missing'] },
          C01: { top: 'blue shirt', state: ['neck bandage free with cut mark'] },
        } },
        { id: 'b', wardrobePatch: { C08: { state: ['hair down', 'flower crown lost', 'composed'] } } },
      ],
      shots: [frame('s0', 'a'), frame('s1', 'b')],
      visual: [
        { shotId: 's1', scene: ['pov hands', 'thermos cup', 'landscape'], actors: [
          { ref: 'C08', motion: ['holding thermos cup', 'crying'] },
          { ref: 'C01', motion: ['pov hands', 'right hand passing thermos cup', 'without jacket'] },
        ] },
        { shotId: 's0', scene: ['1girl, 1boy, hetero, girl focus, portrait'], actors: [
          { ref: 'C01', motion: ['head out of frame'] },
          { ref: 'C08', motion: ['looking at C01', 'arms crossed or hands clasped', 'full body'] },
        ] },
      ],
    });
    const { plan, nextStore } = await runV3SingleCallPipeline({ ...params, floor: 25 });
    expect(callLlm).toHaveBeenCalledOnce();
    expect(plan.images).toMatchObject([
      { tag: '1girl, solo, pov, upper body', characters: [{
        name: '小青', tag: 'girl, ' + hair + ', long hair, refined delicate face, gentle beauty, white shirt, looking at another, arms crossed',
      }] },
      { tag: '1girl, 1boy, hetero, girl focus, pov, upper body', characters: [
        { name: '陆辰东', tag: 'boy, head out of frame, right hand passing thermos cup, blue sleeves' },
        { name: '小青', tag: 'girl, long wavy dark brown hair, long hair, refined delicate face, gentle beauty, white shirt, hair down, holding thermos cup, crying' },
      ] },
    ]);
    expect(JSON.parse(plan.changes[0].value)).toMatchObject({ hair, body: 'refined delicate face', extra: 'gentle beauty' });
    expect(nextStore.wardrobes.get('C01@W1')?.state).toEqual([]);
    expect(nextStore.wardrobes.get('C08@W1')?.state).toEqual(['hair down']);
    expect(nextStore.bodies.get('C08@W1')?.hair).toBe(hair);
  });

  it('双阶段从旧档进记忆和第二棒，跨两楼临时状态失效，换回常服后局部内衣不能覆盖外衣', async () => {
    const { params, storeBefore } = fixture({
      world: { id: 'W1' },
      events: [
        { id: 'a', wardrobePatch: { C03: { mode: 'replace_all', top: 'casual top', bottom: 'pants' } } },
        { id: 'b', wardrobePatch: { C03: { top: 'white uniform shirt' } } },
        { id: 'c', wardrobePatch: { C03: { top: 'pink lace bra', state: ['cold', 'unbuttoned collar'] } } },
      ],
      shots: [{ id: 's0', eventId: 'a', visible: ['C03'] }, { id: 's1', eventId: 'c', visible: ['C03'] }],
    }, { images: [image('s0'), image('s1')] });
    storeBefore.applyStage1Delta(26, {
      world: { id: 'W1' }, identityUpdates: [{ id: 'C03', canonical: '小青', gender: 'girl', body: { hair: 'black hair' } }],
      events: [{ id: 'e', wardrobePatch: { C03: { top: 'lounge tee', bottom: 'lounge shorts' } } }],
    });
    const legacy = storeBefore.toSnapshot();
    legacy.bodies[0][1].body = 'fair skin, bright smile';
    legacy.wardrobes[0][1].state = ['barefoot', 'damp hair', 'one shoe missing', 'composed', 'flower crown lost'];
    const { nextStore, stats } = await runV3FloorPipeline({ ...params, floor: 28, storeBefore: V3StoryStore.fromSnapshot(legacy, 28) });
    const memory = vi.mocked(buildStage1Messages).mock.calls[0][0].memoryBlock;
    expect(memory).toContain('lounge tee');
    expect(memory).not.toMatch(/barefoot|damp|missing|composed|smile|crown/);
    const payload = vi.mocked(buildStage2Messages).mock.calls[0][0].snapshots;
    expect(payload.map(s => s.characters[0])).toMatchObject([
      { fixedLook: 'black hair, fair skin', currentOutfit: 'casual top, pants', currentState: [] },
      { fixedLook: 'black hair, fair skin', currentOutfit: 'white uniform shirt, pants, pink lace bra', currentState: ['unbuttoned collar'] },
    ]);
    expect(nextStore.wardrobes.get('C03@W1')).toMatchObject({ top: 'white uniform shirt', innerwear: 'pink lace bra' });
    expect(stats).toMatchObject({ stage1Calls: 1, stage2Calls: 1, missingRetries: 0 });
  });
});

describe('W3 连楼和逐镜回归', () => {
  beforeEach(() => vi.clearAllMocks());

  it('W3-1/5 清空主衣后沿用上楼鞋袜和配饰，景别、复合状态与披发只影响当镜', async () => {
    const hair = 'long black hair tied in a high ponytail';
    const { params, storeBefore, callLlm } = fixture({
      world: { id: 'W1' },
      events: [
        { id: 'a', wardrobePatch: { C03: { clearSlots: ['dress', 'innerwear'] } } },
        { id: 'b', wardrobePatch: { C03: { state: ['nude except black thighhighs', 'hair spread on pillow'] } } },
        { id: 'c', wardrobePatch: { C03: { clearState: true, dress: 'blue dress' } } },
      ],
      shots: [
        { id: 's0', eventId: 'a', visible: ['C03'], shotSize: 'upper body' },
        { id: 's1', eventId: 'b', visible: ['C03'], shotSize: 'full body' },
        { id: 's2', eventId: 'c', visible: ['C03'], shotSize: 'medium shot' },
      ],
      visual: ['s1', 's2', 's0'].map(shotId => ({ shotId, scene: ['indoors'], actors: [] })),
    });
    storeBefore.applyStage1Delta(29, {
      world: { id: 'W1' },
      identityUpdates: [{ id: 'C03', canonical: '小青', gender: 'girl', body: { hair, source: 'explicit' } }],
      events: [{ id: 'old', wardrobePatch: { C03: {
        dress: 'white dress', innerwear: 'silk bra', legwear: 'black stockings', footwear: 'red heels', accessory: 'gold earrings',
      } } }],
    });
    const { plan, nextStore } = await runV3SingleCallPipeline({ ...params, floor: 30 });
    expect(callLlm).toHaveBeenCalledOnce();
    expect(plan.images.map(f => f.characters[0].tag)).toEqual([
      'girl, ' + hair + ', long hair, nude, bare shoulders, gold earrings, nipples',
      'girl, long black hair, long hair, nude, black stockings, red heels, gold earrings, hair spread on pillow, nipples',
      'girl, ' + hair + ', long hair, blue short-sleeved knee-length dress, black stockings, gold earrings',
    ]);
    expect(storeBefore.wardrobes.get('C03@W1')?.dress).toBe('white short-sleeved knee-length dress');
    expect(nextStore.wardrobes.get('C03@W1')).toMatchObject({ dress: 'blue short-sleeved knee-length dress', footwear: 'red heels', state: [] });
    expect(nextStore.bodies.get('C03@W1')?.hair).toBe(hair);
  });

  it('W3-2/3/5/6 三人按左右排，下一镜 POV 保留顺序和前景操作，电话清洗不串镜', async () => {
    const { params, callLlm } = fixture({
      identityUpdates: [
        { id: 'C01', canonical: '林岳', gender: 'boy' }, { id: 'C02', canonical: '安宁', gender: 'girl' },
        { id: 'C03', canonical: '小青', gender: 'girl' },
      ],
      events: [{ id: 'a' }],
      shots: [
        { id: 'group', eventId: 'a', visible: ['C01', 'C02', 'C03'], shotSize: 'medium shot' },
        { id: 'pov', eventId: 'a', visible: ['C01', 'C03'], camera: 'pov', shotSize: 'upper body' },
      ],
      visual: [
        { shotId: 'group', scene: ['3people, microphone, studio'], actors: [
          { ref: 'C03', motion: ['seated in the center'] }, { ref: 'C01', motion: ['standing on right'] },
          { ref: 'C02', motion: ['foreground left', 'holding phone'] },
        ] },
        { shotId: 'pov', scene: ['2people, microphone'], actors: [
          { ref: 'C03', motion: ['on left', 'holding cellphone', 'hand covering microphone'] },
          { ref: 'C01', motion: ['on right', 'pov thighs', 'seated on bed edge', 'one hand waving'] },
        ] },
      ],
    });
    const { plan } = await runV3SingleCallPipeline(params);
    expect(callLlm).toHaveBeenCalledOnce();
    expect(plan.images).toMatchObject([
      { tag: '2girls, 1boy, medium shot, microphone, studio', characters: [
        { name: '安宁', tag: 'girl, foreground left, holding phone' },
        { name: '小青', tag: 'girl, seated in the center' },
        { name: '林岳', tag: 'boy, standing on right' },
      ] },
      { tag: '1girl, 1boy, hetero, girl focus, pov, upper body', characters: [
        { name: '林岳', tag: 'boy, head out of frame, on right, pov thighs, one hand waving' },
        { name: '小青', tag: 'girl, on left, holding cellphone, hand covering phone bottom' },
      ] },
    ]);
  });

  it('W3-4/6 双阶段按 Base NL 和当前目标姿势选择兜底，保留画幅与动作配对', async () => {
    const first = stage1(2);
    const shot = (shotId: string, nl: string, pose: string) => ({
      shotId, tag: '2girls, foot licking, microphone', nl, characters: [
        { name: '小青', tag: 'girl, ' + pose + ', covering the microphone' },
        { name: '安宁', tag: 'girl, source#foot licking' },
      ],
    });
    const { params, callLlm } = fixture({
      ...first, identityUpdates: [...first.identityUpdates, { id: 'C04', canonical: '安宁', gender: 'girl' }],
      shots: first.shots.map(s => ({ ...s, visible: ['C03', 'C04'], size: 'portrait' })),
    }, { images: [shot('s1', 'A phone in a bedroom.', 'legs pressed together'), shot('s0', 'A phone by a tub.', 'sitting')] });
    const { plan } = await runV3FloorPipeline(params);
    expect(callLlm).toHaveBeenCalledTimes(2);
    expect(plan.images.map(f => [f.tag, f.size, f.characters[0].tag])).toEqual([
      ['2girls, foot licking', 'landscape', 'girl, sitting, hand covering phone bottom, target#foot licking, one leg extended forward'],
      ['2girls, foot licking', 'landscape', 'girl, legs pressed together, hand covering phone bottom, target#foot licking'],
    ]);
  });
});

describe('W4 连楼和逐镜回归', () => {
  beforeEach(() => vi.clearAllMocks());

  it('W4-1 F51 丢镜、仅状态摘镜和仅动作摘镜均不返写眼镜，下一事件恢复', async () => {
    const ids = ['lost', 'state', 'motion', 'normal'];
    const { params, callLlm } = fixture({
      world: { id: 'W1' },
      identityUpdates: [{ id: 'C03', canonical: '小青', gender: 'girl', body: {
        source: 'explicit', body: 'tall, no glasses', extra: 'freckles, small thin-rimmed glasses, thin-framed glasses lost in sea',
      } }],
      events: [
        { id: 'lost', wardrobePatch: { C03: { top: 'blue shirt', state: ['soaked', 'glasses lost'] } } },
        { id: 'state', wardrobePatch: { C03: { state: ['glasses removed'] } } },
        { id: 'motion' }, { id: 'normal' },
      ],
      shots: ids.map(id => ({ id, eventId: id, pos: 'P1.1', visible: ['C03'] })),
      visual: ids.map((shotId, i) => ({ shotId, scene: ['beach'], actors: [
        { ref: 'C03', motion: [['no glasses'], ['waving'], ['took off glasses'], ['looking at viewer']][i] },
      ] })),
    });
    const { plan, nextStore } = await runV3SingleCallPipeline({ ...params, floor: 51 });
    expect(callLlm).toHaveBeenCalledOnce();
    const tags = plan.images.map(frame => frame.characters[0].tag);
    expect(tags).toEqual([
      'girl, tall, freckles, blue shirt, soaked',
      'girl, tall, freckles, blue shirt, soaked, waving',
      'girl, tall, freckles, blue shirt, soaked',
      'girl, tall, freckles, small thin-rimmed glasses, blue shirt, soaked, looking at viewer',
    ]);
    expect(JSON.parse(plan.changes[0].value)).toMatchObject({ body: 'tall', extra: 'freckles, small thin-rimmed glasses' });
    expect(nextStore.wardrobes.get('C03@W1')?.state).toEqual(['soaked']);
  });

  it('W4-2/3 F49 旧档的伤势和套头状态在记忆中到期，从球馆换回日常装后再送第二阶段', async () => {
    const { params, storeBefore } = fixture({
      world: { id: 'W1' },
      events: [{ id: 'e', location: '警局走廊', wardrobePatch: {
        C03: { mode: 'replace_all', top: 'casual top', bottom: 'pants' },
      } }],
      shots: [{ id: 's', eventId: 'e', visible: ['C03'] }],
    }, { images: [image('s')] });
    storeBefore.applyStage1Delta(37, {
      world: { id: 'W1' }, identityUpdates: [{ id: 'C03', canonical: '小青', gender: 'girl' }],
      events: [{ id: 'a', wardrobePatch: { C03: { top: 'blue shirt',
        state: ['head covered with black plastic bag, bruised face, nosebleed, disheveled clothes'] } } }],
    });
    const legacy = storeBefore.toSnapshot();
    Object.assign(legacy.wardrobes[0][1], {
      updatedAt: 40, stateUpdatedAt: 37, top: 'off-white fitted athletic t-shirt', bottom: 'off-white pleated athletic mini skirt',
    });
    const { nextStore } = await runV3FloorPipeline({ ...params, floor: 49, storeBefore: V3StoryStore.fromSnapshot(legacy, 49) });
    const memory = vi.mocked(buildStage1Messages).mock.calls[0][0].memoryBlock;
    expect(memory).toContain('athletic t-shirt');
    expect(memory).not.toMatch(/bag|bruised|nosebleed|disheveled/);
    expect(vi.mocked(buildStage2Messages).mock.calls[0][0].snapshots[0].characters[0])
      .toMatchObject({ currentOutfit: 'casual top, pants', currentState: [] });
    expect(nextStore.wardrobes.get('C03@W1')).toMatchObject({ top: 'casual top', bottom: 'pants', state: [] });
  });

  it('W4-4 F49 旁拍保持配对，正面 POV 仅留前景动作，录音笔和 F50 棉签只留在手持角色上', async () => {
    const pat = "hand on another's shoulder";
    const visible = ['C03', 'C01'];
    const { params, callLlm } = fixture({
      identityUpdates: [{ id: 'C03', canonical: '小青', gender: 'girl' }, { id: 'C01', canonical: '林岳', gender: 'boy' }],
      events: [{ id: 'e' }],
      shots: [
        { id: 'side', eventId: 'e', visible }, { id: 'front', eventId: 'e', visible, camera: 'pov' },
        { id: 'aid', eventId: 'e', visible },
      ],
      visual: [
        { shotId: 'front', scene: ['pov hands'], actors: [
          { ref: 'C01', motion: ['one hand reaching forward', 'patting shoulder', "source#hand on C03's shoulder"] },
          { ref: 'C03', motion: ['facing viewer', 'target#' + pat] },
        ] },
        { shotId: 'side', scene: ['from side', 'voice recorder'], actors: [
          { ref: 'C01', motion: ['source#' + pat] }, { ref: 'C03', motion: ['holding recorder'] },
        ] },
        { shotId: 'aid', scene: ['first aid cotton swab', 'medicine bottle on desk'], actors: [
          { ref: 'C01', motion: ['holding cotton swab'] }, { ref: 'C03', motion: ['sitting'] },
        ] },
      ],
    });
    const { plan } = await runV3SingleCallPipeline(params);
    expect(callLlm).toHaveBeenCalledOnce();
    expect(plan.images.map(f => [f.tag, ...f.characters.map(ch => ch.tag)])).toEqual([
      ['1girl, 1boy, hetero, girl focus, from side', 'girl, holding recorder, target#' + pat, 'boy, source#' + pat],
      ['1girl, 1boy, hetero, girl focus, pov', 'girl, facing viewer', 'boy, head out of frame, one hand reaching forward, patting shoulder'],
      ['1girl, 1boy, hetero, girl focus, medicine bottle on desk', 'girl, sitting', 'boy, holding cotton swab'],
    ]);
  });
});

describe('V3 单次分工编排', () => {
  beforeEach(() => vi.clearAllMocks());
  it('按本楼原文预选范例，只发一次，按分镜原序精确匹配且不拿未知或重复 ID 补缺口', async () => {
    const { params, storeBefore, callLlm } = fixture({
      ...stage1(3), visual: [visual('s2', 'night'), visual('unknown'), visual('s0'), visual('s0', 'duplicate')],
    });
    storeBefore.applyStage1Delta(6, { world: { id: 'W0', name: '前景' } });
    const { plan, nextStore, worldId, stats } = await runV3SingleCallPipeline({
      ...params, lockedSize: 'portrait', nlOn: false, retries: 5, allowMissingRetry: true,
    });
    expect(scanDirectorExemplars).toHaveBeenCalledWith({
      targetStoryText: Array(8).fill('小青。').join('\n'), nlOn: false, lockedSize: 'portrait', maxExemplars: 3,
    });
    expect(buildSingleCallMessages).toHaveBeenCalledWith(expect.objectContaining({
      memoryBlock: expect.stringContaining('W0'), formattedStory: expect.stringContaining('[P1.1] 小青。'),
      userNote: '正面', bookMemoryText: '前楼记忆', directorExemplarsText: 'sample', taskMode: 'whole',
      nlOn: false, lockedSize: 'portrait', maxShots: 8,
    }));
    expect(callLlm).toHaveBeenCalledOnce();
    expect(callLlm.mock.calls[0][1]).toBe('自动 tag · V3单次分工(第 7 楼)');
    expect(buildStage1Messages).not.toHaveBeenCalled();
    expect(buildStage2Messages).not.toHaveBeenCalled();
    expect(stats).toEqual({
      stage1Calls: 1, stage2Calls: 0, missingRetries: 0, planned: 3, missingShotIds: ['s1'], exemplarIds: ['card'],
    });
    expect(plan.images).toMatchObject([
      { position: 'P1', sourceLine: 0, size: 'portrait', tag: '1girl, solo, rain', nl: '',
        characters: [{ name: '小青', tag: 'girl, black hair, waving', nl: '' }] },
      { position: 'P3', sourceLine: 4, tag: '1girl, solo, night', negative: 'blur' },
    ]);
    expect(worldId).toBe('W1');
    expect(storeBefore.worlds.has('W1')).toBe(false);
    expect(nextStore.wardrobes.get('C03@W1')?.top).toBe('shirt');
    expect(plan.changes).toMatchObject([{ name: '小青', field: 'new', sourceLine: 0 }]);
    expect(JSON.parse(plan.changes[0].value)).toMatchObject({ sex: '1girl', hair: 'black hair' });
  });

  it('仅处理限额内的现实镜头，无完整视觉镜头时仍提交状态并报告缺失', async () => {
    const data = stage1(3);
    data.shots[0].eventId = 'd';
    const { params, callLlm } = fixture(JSON.stringify({ ...data, visual: [visual('s1')] }).slice(0, -5));
    const { plan, stats, nextStore } = await runV3SingleCallPipeline({ ...params, maxShots: 1 });
    expect(stats).toMatchObject({ planned: 1, missingShotIds: ['s1'] });
    expect(plan.images).toEqual([]);
    expect(nextStore.wardrobes.get('C03@W1')?.top).toBe('shirt');
    expect(callLlm).toHaveBeenCalledOnce();
  });

  it('支持直接返回原文的渠道和零帧计划', async () => {
    const { params } = fixture();
    const callLlm = vi.fn(async () => JSON.stringify(stage1(0)));
    const { plan, stats } = await runV3SingleCallPipeline({ ...params, callLlm });
    expect(plan.images).toHaveLength(0);
    expect(stats).toMatchObject({ planned: 0, missingShotIds: [] });
    expect(callLlm).toHaveBeenCalledOnce();
  });

  it.each([new Error('offline'), 'bad', '{}'])('渠道或校验失败绝不重试 %#', async failure => {
    const { params, storeBefore, callLlm } = fixture(failure, stage1(0));
    await expect(runV3SingleCallPipeline({ ...params, retries: 5 })).rejects.toThrow();
    expect(callLlm).toHaveBeenCalledOnce();
    expect(storeBefore.worlds.size).toBe(0);
  });

  it('取消时不发请求，已返回的迟到响应也不使用', async () => {
    const controller = new AbortController();
    const { params, callLlm } = fixture(stage1(0));
    const pending = runV3SingleCallPipeline({ ...params, signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await expect(runV3SingleCallPipeline({ ...params, signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(callLlm).toHaveBeenCalledOnce();
  });
});

describe('V3 双阶段编排', () => {
  beforeEach(() => vi.clearAllMocks());
  it('使用目标楼号过滤旧状态，双阶段输出同样清洗占位和内部引用', async () => {
    const { params, storeBefore } = fixture(stage1(1), { images: [{
      shotId: 's0', tag: 'rain, W1, none', nl: 'C03 smiles.', negative: 'blur, W1',
      characters: [{ name: '小青', tag: 'girl, same as C06, glasses, N/A', nl: 'unknown' }],
    }] });
    storeBefore.applyStage1Delta(5, {
      world: { id: 'W1' }, identityUpdates: [{ id: 'C03', canonical: '小青' }],
      events: [{ id: 'e', wardrobePatch: { C03: { top: 'blue shirt', state: ['bruised face'] } } }],
    });
    const { plan } = await runV3FloorPipeline(params);
    const memory = vi.mocked(buildStage1Messages).mock.calls[0][0].memoryBlock;
    expect(memory).toContain('blue shirt');
    expect(memory).not.toContain('bruised face');
    expect(plan.images[0]).toMatchObject({
      tag: 'rain', nl: '', negative: 'blur', characters: [{ tag: 'girl, glasses', nl: '' }],
    });
  });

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
    const { plan, stats } = await runV3FloorPipeline({ ...params, allowMissingRetry: true });
    expect(plan.images.map(f => f.tag)).toEqual(['frame s0', 'second', 'third', 'last']);
    expect(batches()).toEqual([['s0', 's1', 's2', 's3'], ['s3']]);
    expect(stats.missingRetries).toBe(1);
    expect(vi.mocked(buildStage2Messages).mock.calls[1][0].isRetryMissing).toBe(true);
  });
  it('先批量补译，再逐一补齐剩余镜头，仍按分镜原序输出', async () => {
    const { params } = fixture(stage1(4), { images: [image('s1')] }, { images: [image('s2')] },
      { images: [image('s0')] }, { images: [image('s3')] });
    const { plan, stats } = await runV3FloorPipeline({ ...params, allowMissingRetry: true });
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
    const { plan, stats } = await runV3FloorPipeline({ ...params, retries: 5, allowMissingRetry: true });
    expect(callLlm).toHaveBeenCalledTimes(6);
    expect(stats.missingRetries).toBe(4);
    expect(stats.missingShotIds).toEqual(['s1', 's2', 's4', 's5', 's6']);
    expect(plan.images.map(f => f.tag)).toEqual(['frame s0', 'frame s3']);
  });
  it('单帧漏译只补一次，空数组也合法', async () => {
    const { params } = fixture(stage1(1), { images: [] }, { images: [] });
    const { plan, stats } = await runV3FloorPipeline({ ...params, allowMissingRetry: true });
    expect(stats.missingRetries).toBe(1);
    expect(plan.images).toEqual([]);
  });
  it('默认不补翻，即使配置了重试，缺多帧也只有两次请求', async () => {
    const { params, callLlm } = fixture(stage1(3), { images: [image('s1')] });
    const { stats, plan } = await runV3FloorPipeline({ ...params, retries: 5 });
    expect(stats).toMatchObject({ stage1Calls: 1, stage2Calls: 1, missingRetries: 0, missingShotIds: ['s0', 's2'] });
    expect(plan.images).toMatchObject([{ tag: 'frame s1' }]);
    expect(callLlm).toHaveBeenCalledTimes(2);
  });
  it.each([1, 2])('第 %i 棒网络或校验失败即停止', async stage => {
    for (const failure of [new Error('offline'), '{}']) {
      const { params, callLlm } = fixture(...(stage === 1 ? [] : [stage1()]), failure);
      await expect(runV3FloorPipeline({ ...params, retries: 5 })).rejects.toThrow();
      expect(callLlm).toHaveBeenCalledTimes(stage);
    }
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

  it('v3.4.0 单次分工解析五模式衣橱协议（含省略 mode 仅填 usePreset 容错）并输出完整服装诊断', async () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1', name: '现代校园', era: 'modern' },
      identityUpdates: [{ id: 'C01', canonical: '林知夏', gender: 'girl' }],
      events: [{
        id: 'E0', actors: ['C01'],
        wardrobePatch: {
          C01: {
            mode: 'replace_all', presetName: '校服', occasion: 'school', source: 'explicit',
            outer: 'navy school blazer', top: 'white collared shirt', bottom: 'gray pleated skirt',
            accessory: 'red ribbon tie, cream scarf',
          },
        },
      }],
    });

    const singleOut = {
      world: { id: 'W1', era: 'modern' },
      events: [{
        id: 'E1', pos: 'P1.1', timeline: 'present', actors: ['C01'],
        wardrobePatch: {
          C01: {
            // 故意省略 mode，仅填 usePreset，验证自动识别为 use_preset 并叠加 wear/slotConditions/removeAccessory
            usePreset: 'O01',
            wear: { outerClosure: 'closed', sleeves: 'rolled', outerPlacement: 'invalid_ignored' },
            slotConditions: { outer: 'wet', bottom: null },
            removeAccessory: ['scarf'],
            addAccessory: ['silver brooch'],
          },
        },
      }],
      shots: [{ id: 'S1', eventId: 'E1', pos: 'P1.1', visible: ['C01'], shotSize: 'full body' }],
      visual: [{
        shotId: 'S1',
        scene: ['outdoors', 'school gate', 'crimson dress', 'full body'],
        nl: 'A girl in a green hoodie stands near the gate.',
        actors: [{ ref: 'C01', motion: ['standing', 'red sweater', 'smiling'] }],
      }],
    };

    const res = await runV3SingleCallPipeline({
      floor: 2,
      swipe: 0,
      segments: [{ id: 'P1', sourceLine: 0, text: '林知夏穿着校服站在校门口。' }],
      storeBefore: store,
      minShots: 1,
      maxShots: 1,
      usePreset: false,
      nlOn: true,
      lockedSize: null,
      callLlm: async (_m, _l, validate) => {
        const raw = JSON.stringify(singleOut);
        validate(raw);
        return raw;
      },
    });

    const c01 = res.nextStore.wardrobes.get('C01@W1')!;
    expect(c01.activePresetId).toBe('O01');
    expect(c01.wear).toEqual({ outerClosure: 'closed', sleeves: 'rolled' });
    expect(c01.slotConditions).toEqual({ outer: ['wet'] });
    expect(c01.accessory).toBe('red ribbon tie, silver brooch');

    expect(res.plan.images[0].tag).not.toContain('crimson dress');
    expect(res.plan.images[0].nl).not.toContain('green hoodie');
    expect(res.plan.images[0].characters[0].tag).toContain('navy school blazer');
    expect(res.plan.images[0].characters[0].tag).toContain('white shirt collar');
    expect(res.plan.images[0].characters[0].tag).toContain('wet blazer');
    expect(res.plan.images[0].characters[0].tag).not.toContain('red sweater');

    expect(res.wardrobeDiagnostics).toHaveLength(1);
    expect(res.wardrobeDiagnostics[0].removedSceneConflicts).toEqual(['crimson dress']);
    expect(res.wardrobeDiagnostics[0].removedBaseNlConflicts).toHaveLength(1);
    expect(res.wardrobeDiagnostics[0].actors[0].removedMotionConflicts).toEqual(['red sweater']);
  });
});

describe('v3.5 选镜与零图状态', () => {
  const male = { id: 'C04', canonical: '陈川', gender: 'boy', aliases: ['川哥'] };
  const event = { id: 'e', actors: ['川哥'], wardrobePatch: { C04: { top: 'green shirt' } } };
  const skipped = { id: 'skip', eventId: 'e', visible: ['川哥'], pos: 'P1' };
  const segments = [{ id: 'P1', text: '陈川走进大厅。'.repeat(220), sourceLine: 0 }];
  const empty = { identityUpdates: [male], events: [event], shots: [], visual: [], sceneEnd: { location: '大厅' } };

  it.each([runV3SingleCallPipeline, runV3FloorPipeline])('%s 全男空镜及主动过滤均只记账不补投', async run => {
    for (const shots of [[], [skipped]]) {
      const { params, callLlm, storeBefore } = fixture({ ...empty, shots });
      const res = await run({ ...params, segments, allowMissingRetry: true });
      expect(callLlm).toHaveBeenCalledOnce();
      expect(res.plan.images).toEqual([]);
      expect(res.stats).toMatchObject({ planned: 0, missingShotIds: [], stage2Calls: 0 });
      expect(res.nextStore.lastScene.location).toBe('大厅');
      expect(res.nextStore.identities.get('C04')?.aliases).toContain('川哥');
      expect(res.nextStore.wardrobes.get('C04@W1')?.top).toBe('green shirt');
      expect(storeBefore.identities.size).toBe(0);
    }
  });

  it.each(['girl', 'other', undefined])('长楼 %s 在场时保留静默拒答检测', async gender => {
    const { params } = fixture({ ...empty, identityUpdates: [{ ...male, gender }] });
    await expect(runV3SingleCallPipeline({ ...params, segments })).rejects.toMatchObject({ subKind: 'SILENT_ZERO' });
  });

  it('先过滤再限张，跳过的镜头不占用补翻位置，观察者按别名解析', async () => {
    const plan = stage1(1);
    const { params } = fixture({
      ...plan, identityUpdates: [male, ...plan.identityUpdates],
      shots: [skipped, { ...plan.shots[0], viewer: '川哥', camera: 'pov' }],
      visual: [visual('s0', 'motion lines, rain')],
    });
    const res = await runV3SingleCallPipeline({ ...params, maxShots: 1 });
    expect(res.stats).toMatchObject({ planned: 1, skippedMaleOnly: ['skip'], missingShotIds: [] });
    expect(res.wardrobeDiagnostics[0]).toMatchObject({ viewerId: 'C04', removedEffects: ['motion lines'] });
    expect(res.plan.images[0].tag).toContain('pov');
  });

  it.each(['slot', 'focus', 'whole'] as const)('%s 主动要求单男时保留', async taskMode => {
    const { params } = fixture({ ...empty, shots: [skipped], visual: [visual('skip')] });
    const result = await runV3SingleCallPipeline({ ...params, taskMode, userNote: taskMode === 'whole' ? '只画男主' : '' });
    expect(result.plan.images[0].tag).toContain('1boy');
  });

  it('双棒旁观男女剥离 POV 后精简男配，跳过全男镜头并清理正向特效', async () => {
    const plan = stage1(1);
    const { params } = fixture({
      ...plan, identityUpdates: [male, ...plan.identityUpdates],
      shots: [skipped, { ...plan.shots[0], viewer: '我', camera: 'pov', visible: ['C04', 'C03'] }],
    }, { images: [{
      shotId: 's0', tag: '1.2::speed lines, rain::, raw photo', nl: 'She waves with motion blur.', negative: 'motion blur, raw photo',
      characters: [
        { name: '陈川', tag: 'boy, profile, afterimages, walking, green shirt, black pants, leaning against the railing beside the stairs, holding a folded paper map, slight smile, gentle smile, faint smile, looking away' },
        { name: '小青', tag: 'girl, waving', nl: 'She waves with speed lines.' },
      ],
    }] });
    const res = await runV3FloorPipeline(params);
    expect(batches().at(-1)).toEqual(['s0']);
    expect(res.stats.missingShotIds).toEqual([]);
    expect(res.plan.images[0]).toMatchObject({ nl: 'She waves.', negative: 'motion blur, raw photo',
      characters: [{ name: '陈川' }, { nl: 'She waves.' }] });
    const maleCaption = res.plan.images[0].characters[0].tag;
    expect(maleCaption.split(', ')).toEqual(expect.arrayContaining(['boy', 'profile', 'walking', 'green shirt']));
    expect(maleCaption.split(', ')).not.toContain('slight smile');
    expect(maleCaption.match(/\b[a-z]+\b/g)?.length).toBeLessThanOrEqual(26);
    expect(res.plan.images[0].tag).toContain('1girl, 1boy, hetero, girl focus, 1.2::rain::');
    expect(res.plan.images[0].tag).not.toMatch(/\bpov\b/);
    expect(res.wardrobeDiagnostics[0].removedEffects).toEqual(expect.arrayContaining(['speed lines', 'afterimages', 'motion blur', 'raw photo']));
  });
});

describe('Final male-only output policy', () => {
  const plan = {
    events: [{ id: 'e' }],
    shots: [{ id: 's', eventId: 'e', visible: ['C09'], pos: 'P1.1', action: 'He reads a book.' }],
  };
  const stage2 = {
    images: [{ shotId: 's', tag: '1boy, solo, upper body', characters: [{ name: 'C09', tag: 'boy, reading' }] }],
  };
  const single = {
    ...plan, visual: [{ shotId: 's', scene: ['upper body'], actors: [{ ref: 'C09', motion: ['reading'], nl: 'He reads.' }] }],
  };

  it.each(['whole', 'focus', 'slot', 'explicit request'] as const)('applies the final gate in both pipelines for %s', async mode => {
    const singleFixture = fixture(single);
    const dualFixture = fixture(plan, stage2);
    const options = mode === 'explicit request' ? { taskMode: 'whole' as const, userNote: 'solo male' } : { taskMode: mode };
    const results = await Promise.all([
      runV3SingleCallPipeline({ ...singleFixture.params, ...options }),
      runV3FloorPipeline({ ...dualFixture.params, ...options }),
    ]);
    for (const result of results) {
      expect(result.stats.planned).toBe(1);
      expect(result.stats.missingShotIds).toEqual([]);
      if (mode === 'whole') {
        expect(result.plan.images).toEqual([]);
        expect(result.stats.skippedMaleOnly).toEqual(['s']);
      } else {
        expect(result.plan.images[0].tag).toContain('1boy');
        expect(result.stats.skippedMaleOnly).toBeUndefined();
      }
    }
  });
});

it('both pipelines assign upper-body pair slots from Base.nl without widening the shot', async () => {
  const plan = {
    identityUpdates: [
      { id: 'C01', canonical: 'Mira', gender: 'girl' },
      { id: 'C02', canonical: 'Jo', gender: 'girl' },
    ],
    events: [{ id: 'e' }],
    shots: [{ id: 's', eventId: 'e', visible: ['C01', 'C02'], pos: 'P1.1', shotSize: 'upper body' }],
  };
  const nl = 'Mira sits on the right, Jo sits on the left.';
  const single = fixture({ ...plan, visual: [{ shotId: 's', scene: ['classroom'], nl, actors: [
    { ref: 'C01', motion: ['sitting', 'talking'] }, { ref: 'C02', motion: ['sitting'] },
  ] }] });
  const dual = fixture(plan, { images: [{ shotId: 's', tag: '2girls, upper body, classroom', nl, characters: [
    { name: 'Mira', tag: 'girl, sitting, talking' }, { name: 'Jo', tag: 'girl, sitting' },
  ] }] });
  for (const result of await Promise.all([runV3SingleCallPipeline(single.params), runV3FloorPipeline(dual.params)])) {
    const [frame] = result.plan.images;
    expect(frame.tag).toContain('upper body');
    expect(frame.tag).not.toContain('cowboy shot');
    expect(frame.characters.map(character => character.name)).toEqual(['Jo', 'Mira']);
    expect(frame.characters[0].tag).toContain('on left');
    expect(frame.characters[1].tag).toContain('on right');
  }
});

it('retains overhead POV upper framing with only a translated thigh-contact cue', async () => {
  const plan = {
    identityUpdates: [{ id: 'C03', canonical: 'Mira', gender: 'girl' }],
    events: [{ id: 'e', wardrobePatch: { C03: { top: 'red blouse', bottom: 'blue skirt', footwear: 'white sneakers' } } }],
    shots: [{ id: 's', eventId: 'e', visible: ['C03'], pos: 'P1.1', camera: 'pov', shotSize: 'upper body, from above' }],
  };
  const { params } = fixture(plan, {
    images: [{ shotId: 's', tag: '1girl, solo, pov, upper body', characters: [
      { name: 'Mira', tag: "girl, kneeling, hands on another's thighs, bottomless, white sneakers" },
    ] }],
  });
  const { plan: { images } } = await runV3FloorPipeline(params);
  expect(images[0].tag).toContain('pov');
  expect(images[0].tag).toContain('from above');
  expect(images[0].tag).toContain('upper body');
  expect(images[0].tag).not.toContain('cowboy shot');
  expect(images[0].characters[0].tag).toContain('kneeling');
  expect(images[0].characters[0].tag).not.toMatch(/bottomless|white sneakers/);
});

it('requires one consistent protagonist identity across names, aliases and markers', () => {
  const identities = new Map([
    ['A', { id: 'A', canonical: 'Alex', aliases: ['Al', 'Sam'], gender: 'boy' as const, notes: '' }],
    ['B', { id: 'B', canonical: 'Ben', aliases: ['Dad', 'Sam'], gender: 'boy' as const, notes: '' }],
  ]);
  expect(resolveProtagonistId(identities, ' ALEX ')).toBe('A');
  expect(resolveProtagonistId(identities, 'al')).toBe('A');
  expect(resolveProtagonistId(identities, 'Sam')).toBeUndefined();
  expect(resolveProtagonistId(identities, 'Dad')).toBeUndefined();
  identities.get('B')!.aliases.push('我');
  expect(resolveProtagonistId(identities)).toBe('B');
  expect(resolveProtagonistId(identities, 'Alex')).toBeUndefined();
  identities.get('A')!.aliases.push('user');
  expect(resolveProtagonistId(identities)).toBeUndefined();
});

describe('v3.6.1 SILENT_SPARSE single retry & best-of-two fallback', () => {
  const makeLongIntimateSegments = () =>
    Array.from({ length: 18 }, (_, i) => ({
      id: `P${i + 1}`,
      sourceLine: i,
      text: `第${i + 1}段：林夕穿着睡衣靠在床边，他轻吻着她的锁骨，揉捏着她的乳房，两人脱光缠绵抽插直到高潮射精，房间里弥漫着温热气息。` + '她脸颊泛红轻轻喘息着靠在他怀里。'.repeat(6),
    }));

  const oneShotZh = {
    identityUpdates: [{ id: 'C01', canonical: '林夕', gender: 'girl' }],
    sceneEnd: { location: '卧室', timeOfDay: '夜晚', summary: '两人在卧室亲密相处。' },
    events: [{ id: 'E1', summary: '两人在床边亲密互动。', actors: ['C01'] }],
    shots: [{ id: 'S1', eventId: 'E1', visible: ['C01'], pos: 'P16.1', action: '林夕脸红坐在床边。' }],
    visual: [{ shotId: 'S1', scene: ['bedroom', 'upper body'], actors: [{ ref: 'C01', motion: ['sitting', 'blush'] }] }],
  };

  const threeShotsZh = {
    identityUpdates: [{ id: 'C01', canonical: '林夕', gender: 'girl' }],
    sceneEnd: { location: '卧室', timeOfDay: '夜晚', summary: '两人在卧室亲密缠绵。' },
    events: [
      { id: 'E1', summary: '林夕靠在床边。', actors: ['C01'] },
      { id: 'E2', summary: '两人在床上亲吻抚摸。', actors: ['C01'] },
      { id: 'E3', summary: '林夕红着脸相拥喘息。', actors: ['C01'] },
    ],
    shots: [
      { id: 'S1', eventId: 'E1', visible: ['C01'], pos: 'P2.1', action: '林夕靠在床边回眸。' },
      { id: 'S2', eventId: 'E2', visible: ['C01'], pos: 'P9.1', action: '林夕仰躺在床单上。' },
      { id: 'S3', eventId: 'E3', visible: ['C01'], pos: 'P17.1', action: '林夕双颊泛红轻喘。' },
    ],
    visual: [
      { shotId: 'S1', scene: ['bedroom', 'upper body'], actors: [{ ref: 'C01', motion: ['sitting', 'looking back'] }] },
      { shotId: 'S2', scene: ['bedroom', 'cowboy shot'], actors: [{ ref: 'C01', motion: ['lying', 'blush'] }] },
      { shotId: 'S3', scene: ['bedroom', 'close-up'], actors: [{ ref: 'C01', motion: ['blush', 'heavy breathing'] }] },
    ],
  };

  it('adopts retry when sparse retry produces more shots', async () => {
    const replies = [JSON.stringify(oneShotZh), JSON.stringify(threeShotsZh)];
    let idx = 0;
    const seenCodes: string[] = [];
    const base = fixture(threeShotsZh).params;
    const res = await runV3SingleCallPipeline({
      ...base,
      segments: makeLongIntimateSegments(),
      minShots: 0,
      maxShots: 6,
      callLlm: async (_msgs, _source, validate) => {
        for (;;) {
          const raw = replies[idx++]!;
          try {
            validate?.(raw);
            return raw;
          } catch (err: any) {
            seenCodes.push(`${err?.code}:${err?.subKind}`);
            if (idx >= replies.length) throw err;
          }
        }
      },
    });
    expect(seenCodes).toEqual(['CONTENT_FILTER:SILENT_SPARSE']);
    expect(res.plan.images).toHaveLength(3);
  });

  it('falls back safely to the first valid shot when sparse retry errors out (never drops an existing shot)', async () => {
    let calls = 0;
    const base = fixture(oneShotZh).params;
    const res = await runV3SingleCallPipeline({
      ...base,
      segments: makeLongIntimateSegments(),
      minShots: 0,
      maxShots: 6,
      callLlm: async (_msgs, _source, validate) => {
        calls++;
        if (calls === 1) {
          const first = JSON.stringify(oneShotZh);
          try {
            validate?.(first);
            return first;
          } catch (err: any) {
            expect(err?.subKind).toBe('SILENT_SPARSE');
            // Simulate retry failing with upstream network timeout
            throw new Error('504 Gateway Timeout on sparse retry');
          }
        }
        throw new Error('unexpected extra call');
      },
    });
    expect(calls).toBe(1);
    expect(res.plan.images).toHaveLength(1);
  });
});