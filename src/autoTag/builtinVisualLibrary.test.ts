import { describe, expect, it } from 'vitest';
import {
  builtinVisualLibraryStats,
  scanBuiltinVisualLibrary,
} from '@/autoTag/builtinVisualLibrary';
import { buildAutoTagMessages } from '@/autoTag/prompt';
import { activeNaiPlan, settings, type AutoTagSettings } from '@/state/settings';
import type { STContext } from '@/st/context';

function makeContext(targetMes: string): STContext {
  return {
    chat: [
      { name: 'User', is_user: true, is_system: false, mes: '继续' },
      { name: 'Char', is_user: false, is_system: false, mes: targetMes },
    ],
    chatMetadata: {},
    name1: 'User',
    name2: 'Char',
    getCurrentChatId: () => 'chat-builtin',
    getRequestHeaders: () => ({}),
    saveMetadataDebounced: () => undefined,
    saveChat: async () => undefined,
    eventSource: { on: () => undefined },
    eventTypes: {
      USER_MESSAGE_RENDERED: 'user',
      CHARACTER_MESSAGE_RENDERED: 'character',
      MESSAGE_SENT: 'sent',
      GENERATION_STARTED: 'started',
      GENERATION_ENDED: 'ended',
      CHAT_CHANGED: 'changed',
      MESSAGE_EDITED: 'edited',
      MESSAGE_UPDATED: 'updated',
      MESSAGE_SWIPED: 'swiped',
      MESSAGE_DELETED: 'deleted',
    },
  };
}

describe('builtin visual library (W6 + E4)', () => {
  it('loads all bundled W6 clothing and E4 scene entries cleanly', () => {
    const stats = builtinVisualLibraryStats();
    expect(stats.version).toBe('W6+E4');
    expect(stats.total).toBeGreaterThan(1000);
  });

  it('matches rich W6 style pools and E4 4-tier scenes while honoring negative guards', () => {
    const res = scanBuiltinVisualLibrary([
      '黄昏时分，临街咖啡馆洒满金色逆光。她穿着一条精致的连衣裙，踩着黑丝坐在卡座里。',
    ]);
    expect(res.wardrobeHits).toBeGreaterThan(0);
    expect(res.sceneHits).toBeGreaterThan(0);
    expect(res.text).toContain('【内置服装与场景光影参考（W6 + E4）】');
    expect(res.text).toContain('W6穿搭池·连衣裙');
    expect(res.text).toContain('E4实景·咖啡馆');
    expect(res.text).toContain('E4光影·黄昏逆光');

    // Negative guards: planned purchase / poster / negated outfit must NOT trigger
    const guarded = scanBuiltinVisualLibrary([
      '海报上的咖啡馆很漂亮，她打算买一条连衣裙，他今天没穿警服，他们离开了餐厅。',
    ]);
    expect(guarded.wardrobeHits).toBe(0);
    expect(guarded.sceneHits).toBe(0);
    expect(guarded.text).toBe('');
  });

  it('strips historical <bbi_image> tags before scanning so old English tags never re-trigger entries', () => {
    const res = scanBuiltinVisualLibrary([
      '两人安静地聊着天。<bbi_image>1girl, cafe, school uniform, white shirt<size>portrait</size></bbi_image>',
    ]);
    expect(res.wardrobeHits).toBe(0);
    expect(res.sceneHits).toBe(0);
    expect(res.text).toBe('');
  });

  it('deduplicates entries already injected via external SillyTavern world info', () => {
    const first = scanBuiltinVisualLibrary(['黄昏时分，她在咖啡馆里。']);
    expect(first.entries.length).toBeGreaterThan(0);
    const second = scanBuiltinVisualLibrary(['黄昏时分，她在咖啡馆里。'], first.text);
    expect(second.entries.length).toBe(0);
    expect(second.text).toBe('');
  });

  it('auto-injects into buildAutoTagMessages in both independent and preset modes, and respects the toggle', async () => {
    const oldBackend = settings.defaultBackend;
    const oldModel = activeNaiPlan().model;
    const baseOpts: AutoTagSettings = {
      enabled: true,
      contextMessages: 4,
      minImages: 0,
      maxImages: 4,
      retryCount: 1,
      autoGenerate: true,
      builtinVisualLibrary: true,
      prompts: {
        jailbreak: '',
        naiSpec: '',
        naiV5Spec: '',
        comfySpec: '',
        comfyThinking: '',
        naiThinking: '',
        naiV5Thinking: '',
      },
    };
    const ctx = makeContext('黄昏的咖啡馆里，她穿着一条米白色连衣裙推门而入。');
    try {
      settings.defaultBackend = 'nai';
      activeNaiPlan().model = 'nai-diffusion-4-5-full';

      const indepMsgs = await buildAutoTagMessages(ctx, 1, baseOpts, null, undefined, null, undefined, undefined, 'independent');
      expect(indepMsgs.some(m => m.role === 'system' && m.content.includes('【内置服装与场景光影参考（W6 + E4）】'))).toBe(true);

      const presetMsgs = await buildAutoTagMessages(ctx, 1, baseOpts, null, undefined, null, undefined, undefined, 'current-preset');
      expect(presetMsgs.some(m => m.role === 'system' && m.content.includes('【内置服装与场景光影参考（W6 + E4）】'))).toBe(true);

      const disabledMsgs = await buildAutoTagMessages(ctx, 1, { ...baseOpts, builtinVisualLibrary: false }, null);
      expect(disabledMsgs.some(m => m.content.includes('【内置服装与场景光影参考（W6 + E4）】'))).toBe(false);

      // A05 跨楼层防污染：上一楼层提到比基尼/海滩，当前目标楼层已切到夜晚书房，绝不从前楼触发旧服装/旧场景词条
      const multiFloorCtx = makeContext('深夜的书房里，他安静地翻着一页笔记。');
      multiFloorCtx.chat.splice(1, 0, {
        name: 'Char',
        is_user: false,
        is_system: false,
        mes: '午后海滩上阳光刺眼，她穿着鲜艳的比基尼在沙滩上奔跑。',
      });
      const isolatedMsgs = await buildAutoTagMessages(multiFloorCtx, 2, baseOpts, null, undefined, null, undefined, undefined, 'independent');
      const libMsg = isolatedMsgs.find(m => m.role === 'system' && m.content.includes('【内置服装与场景光影参考（W6 + E4）】'));
      expect(libMsg?.content ?? '').not.toContain('bikini');
      expect(libMsg?.content ?? '').not.toContain('泳装');
    } finally {
      settings.defaultBackend = oldBackend;
      activeNaiPlan().model = oldModel;
    }
  });
});
