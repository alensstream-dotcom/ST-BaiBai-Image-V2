import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { BBI_IMAGE_EXTRA_KEY, promptHash } from '@/floor/storage';
import type { STContext, STMessage } from '@/st/context';
import type { HistoryRecord } from '@/state/history';
import { BBI_V3_STATE_EXTRA_KEY, makeV3FloorStateExtra, V3StoryStore } from '@/v3/storyStore';
import {
  buildExportFileName,
  buildFloorDiagnosticReport,
  buildFloorZipArchive,
  buildHistoryBatchReport,
  buildMultiFloorDiagnosticReport,
  buildMultiFloorZipArchive,
  collectRuntimeSnapshot,
  extractFloorFromRecord,
  listExportableFloors,
  parseFloorSelectionInput,
} from './exportReport';

function makeTag(tag: string, nl = '', chars: Array<{ name: string; tag: string; nl?: string }> = []): string {
  const nlPart = nl ? `<nl>${nl}</nl>` : '';
  const charPart = chars.length ? `<characters>${JSON.stringify(chars)}</characters>` : '';
  return `<bbi_image>${tag}${nlPart}${charPart}<size>portrait</size></bbi_image>`;
}

function makeCtx(): { ctx: STContext; tag0: string; tag1: string } {
  const store1 = new V3StoryStore();
  store1.applyStage1Delta(1, {
    world: { id: 'W1', name: '现代都市', era: 'modern' },
    identityUpdates: [{ id: 'C01', canonical: '苏晴', gender: 'girl', body: { hair: 'black hair', source: 'explicit' } }],
    events: [{ id: 'e1', wardrobePatch: { C01: { top: 'white blouse', bottom: 'blue skirt' } } }],
  });
  const store2 = store1.clone();
  store2.applyStage1Delta(2, {
    events: [{ id: 'e2', wardrobePatch: { C01: { top: 'red coat' } } }],
  });

  const tag0 = makeTag('1girl, solo, indoors, cafe', 'She sits by the window.', [{ name: '苏晴', tag: 'girl, black hair, red coat' }]);
  const tag1 = makeTag('1girl, solo, outdoors, street', 'Walking outside.', [{ name: '苏晴', tag: 'girl, black hair, red coat' }]);

  const msg1: STMessage = {
    name: 'AI',
    is_user: false,
    is_system: false,
    mes: '上一楼结尾：苏晴把白衬衫换成了红色风衣，准备出门去咖啡馆。',
    swipe_id: 0,
    extra: {
      [BBI_V3_STATE_EXTRA_KEY]: makeV3FloorStateExtra(1, 0, 'W1', store1),
    },
  };
  const msg2: STMessage = {
    name: 'AI',
    is_user: false,
    is_system: false,
    mes: `苏晴走进咖啡馆坐下。\n${tag0}\n喝完咖啡后她走出门外。\n${tag1}`,
    swipe_id: 0,
    extra: {
      [BBI_V3_STATE_EXTRA_KEY]: makeV3FloorStateExtra(2, 0, 'W1', store2, [{
        shotId: 'S1',
        framing: 'upper body',
        backView: false,
        removedSceneConflicts: [],
        removedBaseNlConflicts: ['in a yellow dress'],
        actors: [{
          id: 'C01',
          canonical: '苏晴',
          activePresetId: 'O01',
          activePresetName: '日常装',
          visibility: [{ slot: 'top', level: 'FULL', compiled: 'red coat' }],
          removedMotionConflicts: ['blue hoodie'],
          removedActorNlConflicts: [],
          finalClothingTags: ['red coat'],
          estimatedClothingTokens: 3,
        }],
      }]),
      [BBI_IMAGE_EXTRA_KEY]: {
        '0': {
          [promptHash(tag0)]: [{
            generationId: 'g1',
            path: '/user/images/柏宝绘_测试/bbi_test_0.png',
            prompt: tag0,
            seed: 12345,
            status: 'ready',
            createdAt: 1000,
            slotSeq: 0,
          }],
          [promptHash(tag1)]: [{
            generationId: 'g2',
            path: '/user/images/柏宝绘_测试/bbi_test_1.jpg',
            prompt: tag1,
            seed: 67890,
            status: 'ready',
            createdAt: 2000,
            slotSeq: 1,
          }],
        },
      },
    },
  };

  const ctx = {
    chat: [
      { name: 'User', is_user: true, is_system: false, mes: '继续' },
      msg1,
      msg2,
    ],
    chatMetadata: {},
    name1: '用户',
    name2: '测试书目',
    getCurrentChatId: () => 'test-chat-id',
    getRequestHeaders: () => ({}),
    saveMetadataDebounced: () => {},
  } as unknown as STContext;

  return { ctx, tag0, tag1 };
}

const sampleHistory: HistoryRecord[] = [
  {
    id: 2,
    kind: 'image',
    status: 'ok',
    startedAt: 2000,
    durationMs: 3200,
    error: '',
    backend: 'nai',
    model: 'nai-diffusion-4-5-full',
    prompt: '1girl, solo, indoors, cafe',
    nl: 'She sits by the window.',
    negative: 'lowres',
    characters: [{ name: '苏晴', tag: 'girl, black hair, red coat', nl: '' }],
    seed: 12345,
    size: 'portrait',
    floor: 2,
    seq: 0,
  },
  {
    id: 1,
    kind: 'llm',
    status: 'ok',
    startedAt: 1000,
    durationMs: 4100,
    error: '',
    source: '自动 tag · V3单次分工(第 2 楼)',
    channelName: 'pg',
    model: 'pg-gemini-helium',
    stream: false,
    messages: [{ role: 'system', content: 'sys' }, { role: 'user', content: 'story' }],
    response: '{"events":[],"shots":[]}',
    promptTokens: 1200,
    completionTokens: 400,
    tokensEstimated: false,
  },
  {
    id: 3,
    kind: 'llm',
    status: 'ok',
    startedAt: 500,
    durationMs: 800,
    error: '',
    source: '角色外貌转换',
    channelName: 'pg',
    model: 'pg-gemini-helium',
    stream: false,
    messages: [{ role: 'user', content: 'hello' }],
    response: 'ok',
    promptTokens: 20,
    completionTokens: 5,
    tokensEstimated: false,
  },
];

describe('请求历史与单楼排错包导出', () => {
  it('links prose-ordered slots to diagnostics using prompt hash, original source line, and cast plus framing', () => {
    const { ctx } = makeCtx();
    const store = new V3StoryStore();
    const a = { name: 'A', tag: 'girl' };
    const b = { name: 'B', tag: 'girl' };
    const first = makeTag('2girls, close-up', '', [a, b]);
    const second = makeTag('2girls, wide shot', '', [a, b]);
    const third = makeTag('2girls, medium shot', '', [b, a]);
    const fourth = makeTag('2girls, medium shot', 'They sit.', [a, b]);
    const base = {
      backView: false, removedSceneConflicts: [], removedBaseNlConflicts: [],
      actors: [b, a].map(({ name }) => ({
        id: name, canonical: name, visibility: [], removedMotionConflicts: [],
        removedActorNlConflicts: [], finalClothingTags: [], estimatedClothingTokens: 0,
      })),
    };
    const diagnostics = [
      { ...base, shotId: 'S1', framing: 'medium shot' },
      { ...base, shotId: 'S2', framing: 'wide shot', sourceLine: 2 },
      { ...base, shotId: 'S3', framing: 'close-up', promptHash: promptHash(first), sourceLine: 8 },
      { ...base, shotId: 'S4', framing: 'upper body', promptHash: promptHash(fourth) },
    ];
    ctx.chat[2].mes = `First paragraph.\r\n${first}\r\n\r\nSecond paragraph.\r\n${second}\r\n${third}\r\nThird paragraph.\r\n${fourth}`;
    ctx.chat[2].extra = { [BBI_V3_STATE_EXTRA_KEY]: makeV3FloorStateExtra(2, 0, 'W1', store, diagnostics) };

    const report = buildFloorDiagnosticReport({ ctx, floor: 2, historyRecords: [] });
    expect(report.slots.map(slot => [slot.rawTag, slot.diagnosticShotId])).toEqual([
      [first, 'S3'], [second, 'S2'], [third, 'S1'], [fourth, 'S4'],
    ]);
    expect(report.v3State.after?.wardrobeDiagnostics).toEqual(diagnostics);

    diagnostics.pop();
    const ambiguous = buildFloorDiagnosticReport({ ctx, floor: 2, historyRecords: [] });
    expect(ambiguous.slots.slice(2).map(slot => slot.diagnosticShotId)).toEqual([undefined, undefined]);
  });

  it('正确从 LLM 与生图记录中识别楼层号，并倒序列出可导出楼层（清空内存历史仍可用）', () => {
    expect(extractFloorFromRecord(sampleHistory[0])).toBe(2);
    expect(extractFloorFromRecord(sampleHistory[1])).toBe(2);
    expect(extractFloorFromRecord(sampleHistory[2])).toBeNull();

    const { ctx } = makeCtx();
    const listNoMem = listExportableFloors(ctx, []);
    expect(listNoMem.map(item => item.floor)).toEqual([2, 1]);
    expect(listNoMem[0]).toMatchObject({ floor: 2, tagCount: 2, imageCount: 2, historyCount: 0 });

    const listWithMem = listExportableFloors(ctx, sampleHistory);
    expect(listWithMem[0].historyCount).toBe(2);
  });

  it('组装完整单楼排错报告：含剧情原文、前楼衔接、逐槽提示词/图片、V3 前后快照与关联请求', () => {
    const { ctx } = makeCtx();
    const report = buildFloorDiagnosticReport({
      ctx,
      floor: 2,
      historyRecords: sampleHistory,
      userNote: '第 1 张外套颜色不对',
      now: new Date('2026-12-28T12:00:00.000Z'),
    });

    expect(report.schemaVersion).toBe(1);
    expect(report.meta).toMatchObject({
      chatId: 'test-chat-id',
      characterName: '测试书目',
      floor: 2,
      userNote: '第 1 张外套颜色不对',
    });
    expect(report.story.cleanText).toContain('苏晴走进咖啡馆坐下');
    expect(report.story.cleanText).not.toContain('<bbi_image>');
    expect(report.story.prevFloorTail).toContain('红色风衣');
    expect(report.slots).toHaveLength(2);
    expect(report.slots[0].parsed.characters[0].name).toBe('苏晴');
    expect(report.slots[0].proseContext.before).toContain('苏晴走进咖啡馆坐下');
    expect(report.slots[0].image).toMatchObject({
      path: '/user/images/柏宝绘_测试/bbi_test_0.png',
      stale: false,
      seed: 12345,
    });
    expect(report.v3State.before?.floor).toBe(1);
    expect(report.v3State.after?.floor).toBe(2);
    expect(report.v3State.after?.wardrobeDiagnostics?.[0]?.removedBaseNlConflicts).toEqual(['in a yellow dress']);
    expect(report.v3State.after?.wardrobeDiagnostics?.[0]?.actors[0]?.removedMotionConflicts).toEqual(['blue hoodie']);
    expect(report.historyRecords.llm).toHaveLength(1);
    expect(report.historyRecords.llm[0].messages).toHaveLength(2);
    expect(report.historyRecords.image).toHaveLength(1);

    // 关闭附带 messages 时，只裁剪 LLM messages 不影响 response
    const slim = buildFloorDiagnosticReport({
      ctx,
      floor: 2,
      historyRecords: sampleHistory,
      includeLlmMessages: false,
    });
    expect(slim.historyRecords.llm[0].messages).toEqual([]);
    expect(slim.historyRecords.llm[0].response).toBe('{"events":[],"shots":[]}');
  });

  it('ZIP 打包包含 README.txt、report.json 与已拉取的图片，单张图失败不中断导出', async () => {
    const { ctx } = makeCtx();
    const report = buildFloorDiagnosticReport({ ctx, floor: 2, historyRecords: sampleHistory });
    const fakePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

    const { bytes, imageCount, failedCount } = await buildFloorZipArchive(report, async path => {
      if (path.endsWith('.png')) return fakePng;
      throw new Error('HTTP 404');
    });
    expect(imageCount).toBe(1);
    expect(failedCount).toBe(1);

    const unpacked = unzipSync(bytes);
    expect(Object.keys(unpacked).sort()).toEqual(['README.txt', 'images/F2_0.png', 'report.json']);
    expect(unpacked['images/F2_0.png']).toEqual(fakePng);
    expect(strFromU8(unpacked['README.txt'])).toContain('第 2 楼');

    const parsedReport = JSON.parse(strFromU8(unpacked['report.json']));
    expect(parsedReport.slots[0].image.zipFile).toBe('images/F2_0.png');
    expect(parsedReport.imageFetchErrors).toHaveLength(1);
    expect(parsedReport.imageFetchErrors[0].seq).toBe(1);
  });

  it('运行环境快照与整批导出绝不泄露密钥，文件名清洗安全', () => {
    const snap = collectRuntimeSnapshot();
    expect(JSON.stringify(snap)).not.toMatch(/apiKey|"key":|"token":/i);

    const { ctx } = makeCtx();
    const batch = buildHistoryBatchReport({ ctx, records: sampleHistory, filter: 'all' });
    expect(batch.meta.count).toBe(3);

    const name = buildExportFileName('floor_zip', {
      floor: 87,
      characterName: '测试:书/名*',
      now: new Date(2026, 11, 28, 20, 45),
    });
    expect(name).toBe('bbi-测试_书_名-F87-20261228-2045.zip');

    expect(
      buildExportFileName('multi_floor_json', {
        floors: [12, 10, 11],
        characterName: '测试书目',
        now: new Date(2026, 11, 28, 20, 45),
      }),
    ).toBe('bbi-测试书目-F10-F12-20261228-2045.json');

    expect(
      buildExportFileName('multi_floor_zip', {
        floors: [3, 7, 12],
        characterName: '测试书目',
        now: new Date(2026, 11, 28, 20, 45),
      }),
    ).toBe('bbi-测试书目-F3-F12-3floors-20261228-2045.zip');
  });

  it('解析多楼范围表达式并一次性导出多楼纯 JSON 与单包 ZIP', async () => {
    expect(parseFloorSelectionInput('F3, 1-2、5~6，F2')).toEqual([1, 2, 3, 5, 6]);
    expect(parseFloorSelectionInput('10-5, 20', 12)).toEqual([5, 6, 7, 8, 9, 10]);
    expect(parseFloorSelectionInput('abc, -1')).toEqual([]);

    const { ctx } = makeCtx();
    const multi = buildMultiFloorDiagnosticReport({
      ctx,
      floors: [2, 1, 2],
      historyRecords: sampleHistory,
      userNote: '1-2 楼连查',
    });
    expect(multi.kind).toBe('multi_floor_diagnostic');
    expect(multi.meta.floors).toEqual([1, 2]);
    expect(multi.meta.floorCount).toBe(2);
    expect(multi.meta.totalSlots).toBe(2);
    expect(multi.meta.totalImages).toBe(2);
    expect(multi.floors.map(f => f.meta.floor)).toEqual([1, 2]);

    const fakePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const fakeJpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    const { bytes, imageCount, failedCount } = await buildMultiFloorZipArchive(multi, async path =>
      path.endsWith('.png') ? fakePng : fakeJpg,
    );
    expect(imageCount).toBe(2);
    expect(failedCount).toBe(0);

    const unpacked = unzipSync(bytes);
    expect(Object.keys(unpacked).sort()).toEqual([
      'README.txt',
      'images/F2_0.png',
      'images/F2_1.jpg',
      'report.json',
    ]);
    expect(strFromU8(unpacked['README.txt'])).toContain('共 2 个楼层 [F1, F2]');
  });
});
