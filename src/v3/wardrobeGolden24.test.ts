import { describe, expect, it } from 'vitest';
import { composeFrameFromSnapshot } from './composer';
import { buildV3SegmentedStory } from './segmenter';
import { V3StoryStore } from './storyStore';
import type { WardrobeFrameDiagnostic } from './types';

function seg(text = '正文段落。') {
  return buildV3SegmentedStory([{ id: 'P1', sourceLine: 0, text }]);
}

describe('v3.4.0 24楼服装一致性黄金剧本端到端回归测试', () => {
  it('完整通过跨百楼命名套装复用、持久穿戴态、单件污损防传染、遮挡裁剪、同楼三镜快照、observe 补全、豁免与旧档迁移', () => {
    const store = new V3StoryStore();

    // F01: 首次建立日常雾蓝风衣装 O01（含围巾与手套）
    const f01 = store.applyStage1Delta(1, {
      world: { id: 'W1', name: '现代星光学院', era: 'modern', dressCode: '现代校园与日常穿搭' },
      identityUpdates: [{
        id: 'C01', canonical: '林知夏', gender: 'girl',
        body: { hair: 'long straight black hair, blunt bangs', eyes: 'amber eyes', body: 'fair skin, slender', extra: 'silver star hairpin', source: 'explicit' },
      }],
      events: [{
        id: 'E1', pos: 'P1.1', timeline: 'present', actors: ['C01'],
        wardrobePatch: {
          C01: {
            mode: 'replace_all',
            presetName: '风衣常服',
            occasion: 'daily',
            source: 'inferred',
            outer: 'light blue belted trench coat',
            top: 'white ribbed turtleneck sweater',
            bottom: 'gray pleated skirt',
            legwear: 'black opaque tights',
            footwear: 'brown leather ankle boots',
            accessory: 'cream cashmere scarf, brown leather gloves',
            wear: { outerClosure: 'closed', outerPlacement: 'worn' },
          },
        },
        summary: '林知夏穿着闭合浅蓝风衣出门',
      }],
      shots: [{ id: 'S1', eventId: 'E1', pos: 'P1.1', shotSize: 'full body', visible: ['C01'] }],
    });
    expect(store.closets.get('C01@W1')?.[0]).toMatchObject({ id: 'O01', name: '风衣常服' });

    // 闭合风衣下内搭应自动降级为 PARTIAL 露高领领口，绝不整件泄漏
    const diags1: WardrobeFrameDiagnostic[] = [];
    const frame1 = composeFrameFromSnapshot(f01.shotSnapshots[0], {
      shotId: 'S1',
      scene: ['outdoors', 'street', 'full body'],
      nl: 'A girl in a crimson dress walks down the street.',
      actors: [{ ref: 'C01', motion: ['walking', 'red hoodie', 'smiling'] }],
    }, { nlOn: true, lockedSize: null, resolveRef: f01.resolveRef, segmented: seg(), onDiagnostic: d => diags1.push(d) });
    expect(frame1.characters[0].tag).toContain('light blue belted trench coat');
    expect(frame1.characters[0].tag).toContain('white turtleneck collar');
    expect(frame1.characters[0].tag).not.toContain('white ribbed turtleneck sweater');
    expect(frame1.characters[0].tag).not.toContain('red hoodie');
    expect(frame1.nl).not.toContain('crimson dress');
    expect(diags1[0].removedBaseNlConflicts).toHaveLength(1);
    expect(diags1[0].actors[0].removedMotionConflicts).toContain('red hoodie');

    // F02: 进屋脱风衣 + 摘围巾（独立配饰删除不伤手套；脱外套不破坏衣柜里 O01 的完整风衣设计！）
    store.applyStage1Delta(2, {
      events: [{
        id: 'E2', pos: 'P1.1', timeline: 'present', actors: ['C01'],
        wardrobePatch: {
          C01: {
            mode: 'patch',
            clearSlots: ['outer'],
            removeAccessory: ['scarf'],
          },
        },
      }],
      shots: [{ id: 'S2', eventId: 'E2', pos: 'P1.1', shotSize: 'upper body', visible: ['C01'] }],
    });
    expect(store.wardrobes.get('C01@W1')?.outer).toBe('');
    expect(store.wardrobes.get('C01@W1')?.accessory).toBe('brown leather gloves');
    expect(store.closets.get('C01@W1')?.[0].outer).toBe('light blue belted trench coat');

    // F03: 穿上风衣敞开并卷袖，跨 4 楼（到 F07）持久穿戴态仍不自动过期！
    store.applyStage1Delta(3, {
      events: [{
        id: 'E3', pos: 'P1.1', timeline: 'present', actors: ['C01'],
        wardrobePatch: {
          C01: {
            mode: 'use_preset',
            usePreset: 'O01',
            wear: { outerClosure: 'open', sleeves: 'rolled' },
          },
        },
      }],
      shots: [],
    });
    const f07 = store.applyStage1Delta(7, {
      events: [{ id: 'E7', pos: 'P1.1', timeline: 'present', actors: ['C01'] }],
      shots: [{ id: 'S7', eventId: 'E7', pos: 'P1.1', shotSize: 'upper body', visible: ['C01'] }],
    });
    expect(f07.shotSnapshots[0].characters[0].wardrobe?.wear).toEqual({
      outerClosure: 'open', outerPlacement: 'worn', sleeves: 'rolled',
    });
    const frame7 = composeFrameFromSnapshot(f07.shotSnapshots[0], {
      shotId: 'S7', scene: ['classroom', 'upper body'], actors: [{ ref: 'C01', motion: ['sitting'] }],
    }, { nlOn: false, lockedSize: null, resolveRef: f07.resolveRef, segmented: seg() });
    expect(frame7.characters[0].tag).toContain('open coat');
    expect(frame7.characters[0].tag).toContain('white ribbed turtleneck sweater');
    expect(frame7.characters[0].tag).toContain('rolled-up sleeves');

    // F08: 换校服 O02 -> F09 换运动服 O03 -> F10 换睡衣 O04 -> F12 用 use_preset 精准切回校服 O02
    store.applyStage1Delta(8, {
      events: [{
        id: 'E8', pos: 'P1.1', timeline: 'present', actors: ['C01'],
        wardrobePatch: {
          C01: {
            mode: 'replace_all', presetName: '校服', occasion: 'school', source: 'explicit',
            outer: 'navy blue tailored school blazer', top: 'white collared school shirt',
            bottom: 'gray plaid pleated mini skirt', legwear: 'navy knee-high socks',
            footwear: 'brown leather loafers', accessory: 'red ribbon tie',
          },
        },
      }],
      shots: [],
    });
    store.applyStage1Delta(9, {
      events: [{
        id: 'E9', pos: 'P1.1', timeline: 'present', actors: ['C01'],
        wardrobePatch: {
          C01: {
            mode: 'replace_all', presetName: '运动服', occasion: 'gym', source: 'explicit',
            outer: 'navy zip-up track jacket', top: 'white athletic t-shirt', bottom: 'navy athletic shorts',
          },
        },
      }],
      shots: [],
    });
    store.applyStage1Delta(10, {
      events: [{
        id: 'E10', pos: 'P1.1', timeline: 'present', actors: ['C01'],
        wardrobePatch: {
          C01: {
            mode: 'replace_all', presetName: '睡衣', occasion: 'sleep', source: 'explicit',
            top: 'pastel blue striped pajama shirt', bottom: 'pastel blue striped pajama pants',
          },
        },
      }],
      shots: [],
    });
    expect(store.closets.get('C01@W1')?.map(p => `${p.id}:${p.name}`)).toEqual([
      'O01:风衣常服', 'O02:校服', 'O03:运动服', 'O04:睡衣',
    ]);

    // buildWardrobeGuide 应列出当前睡衣 + 衣柜可复用套装 O01/O02/O03
    const guide = store.buildWardrobeGuide('W1', '清晨林知夏准备换回校服上学。', 11);
    expect(guide).toContain('[O04 睡衣]');
    expect(guide).toContain('O01 风衣常服');
    expect(guide).toContain('O02 校服');
    expect(guide).toContain('O03 运动服');

    // F11: 当楼显式穿睡衣下楼取快递 -> 公共街道豁免放行不强制改常服
    const f11 = store.applyStage1Delta(11, {
      events: [{
        id: 'E11', pos: 'P1.1', timeline: 'present', actors: ['C01'],
        wardrobePatch: { C01: { mode: 'use_preset', usePreset: 'O04' } },
        summary: '林知夏套着睡衣冲到楼下街道签收快递',
        evidence: '她穿着睡衣匆忙跑到楼下签收快递。',
      }],
      shots: [{ id: 'S11', eventId: 'E11', pos: 'P1.1', shotSize: 'full body', visible: ['C01'] }],
    });
    const frame11 = composeFrameFromSnapshot(f11.shotSnapshots[0], {
      shotId: 'S11', scene: ['street', 'outdoors', 'full body'], actors: [{ ref: 'C01', motion: ['holding package'] }],
    }, { nlOn: false, lockedSize: null, resolveRef: f11.resolveRef, segmented: seg() });
    expect(frame11.characters[0].tag).toContain('pastel blue striped pajama shirt');

    // F13: 隔两楼去办公室且正文再没提睡衣 -> 公共场合自动恢复常服
    const f13 = store.applyStage1Delta(13, {
      events: [{ id: 'E13', pos: 'P1.1', timeline: 'present', actors: ['C01'], summary: '在办公室汇报工作' }],
      shots: [{ id: 'S13', eventId: 'E13', pos: 'P1.1', shotSize: 'full body', visible: ['C01'] }],
    });
    const frame13 = composeFrameFromSnapshot(f13.shotSnapshots[0], {
      shotId: 'S13', scene: ['office', 'indoors', 'full body'], actors: [{ ref: 'C01', motion: ['standing'] }],
    }, { nlOn: false, lockedSize: null, resolveRef: f13.resolveRef, segmented: seg() });
    expect(frame13.characters[0].tag).not.toContain('pajama');
    expect(frame13.characters[0].tag).toContain('navy blue tailored school blazer');

    // F14: 精准切回 O02 校服，且背面镜头自动剥离正面红领结！
    const f14 = store.applyStage1Delta(14, {
      events: [{
        id: 'E14', pos: 'P1.1', timeline: 'present', actors: ['C01'],
        wardrobePatch: { C01: { mode: 'use_preset', usePreset: '校服' } },
      }],
      shots: [{ id: 'S14', eventId: 'E14', pos: 'P1.1', shotSize: 'full body', visible: ['C01'] }],
    });
    const frame14Back = composeFrameFromSnapshot(f14.shotSnapshots[0], {
      shotId: 'S14', scene: ['school hallway', 'from behind', 'full body'], actors: [{ ref: 'C01', motion: ['walking away'] }],
    }, { nlOn: false, lockedSize: null, resolveRef: f14.resolveRef, segmented: seg() });
    expect(frame14Back.characters[0].tag).toContain('navy blue tailored school blazer');
    expect(frame14Back.characters[0].tag).not.toContain('red ribbon tie');

    // F15-F16: 下雨淋湿校服外套 -> 进教室脱掉外套后，湿气彻底跟着外套消失，绝不传染白衬衫！
    store.applyStage1Delta(15, {
      events: [{
        id: 'E15', pos: 'P1.1', timeline: 'present', actors: ['C01'],
        wardrobePatch: { C01: { mode: 'patch', slotConditions: { outer: ['wet'] } } },
      }],
      shots: [],
    });
    const f16 = store.applyStage1Delta(16, {
      events: [{
        id: 'E16', pos: 'P1.1', timeline: 'present', actors: ['C01'],
        wardrobePatch: { C01: { mode: 'patch', clearSlots: ['outer'] } },
      }],
      shots: [{ id: 'S16', eventId: 'E16', pos: 'P1.1', shotSize: 'upper body', visible: ['C01'] }],
    });
    expect(f16.shotSnapshots[0].characters[0].wardrobe?.slotConditions).toBeUndefined();
    const frame16 = composeFrameFromSnapshot(f16.shotSnapshots[0], {
      shotId: 'S16', scene: ['classroom', 'upper body'], actors: [{ ref: 'C01', motion: ['sitting'] }],
    }, { nlOn: false, lockedSize: null, resolveRef: f16.resolveRef, segmented: seg() });
    expect(frame16.characters[0].tag).toContain('white collared school shirt');
    expect(frame16.characters[0].tag).not.toContain('wet');

    // F17: 回忆剧情穿古装 -> 绝不污染现实衣橱或衣柜
    const beforeMemoryClosetCount = store.closets.get('C01@W1')?.length;
    store.applyStage1Delta(17, {
      events: [{
        id: 'E17', pos: 'P1.1', timeline: 'memory', actors: ['C01'],
        wardrobePatch: { C01: { mode: 'replace_all', presetName: '古装回忆', dress: 'crimson hanfu robe' } },
      }],
      shots: [{ id: 'S17', eventId: 'E17', pos: 'P1.1', shotSize: 'full body', visible: ['C01'] }],
    });
    expect(store.closets.get('C01@W1')?.length).toBe(beforeMemoryClosetCount);
    expect(store.wardrobes.get('C01@W1')?.dress).toBe('');

    // F18: 同楼三镜穿脱（S1 穿风衣 / S2 脱风衣中 / S3 无风衣坐沙发），逐镜快照零穿帮！
    const f18 = store.applyStage1Delta(18, {
      events: [
        {
          id: 'E18_1', pos: 'P1.1', timeline: 'present', actors: ['C01'],
          wardrobePatch: { C01: { mode: 'use_preset', usePreset: 'O01' } },
        },
        {
          id: 'E18_2', pos: 'P1.2', timeline: 'present', actors: ['C01'],
          wardrobePatch: { C01: { mode: 'patch', wear: { outerClosure: 'open' } } },
        },
        {
          id: 'E18_3', pos: 'P1.3', timeline: 'present', actors: ['C01'],
          wardrobePatch: { C01: { mode: 'patch', clearSlots: ['outer'] } },
        },
      ],
      shots: [
        { id: 'S18_1', eventId: 'E18_1', pos: 'P1.1', shotSize: 'full body', visible: ['C01'] },
        { id: 'S18_2', eventId: 'E18_2', pos: 'P1.2', shotSize: 'upper body', visible: ['C01'] },
        { id: 'S18_3', eventId: 'E18_3', pos: 'P1.3', shotSize: 'upper body', visible: ['C01'] },
      ],
    });
    expect(f18.shotSnapshots[0].characters[0].wardrobe?.outer).toBe('light blue belted trench coat');
    expect(f18.shotSnapshots[1].characters[0].wardrobe?.wear?.outerClosure).toBe('open');
    expect(f18.shotSnapshots[2].characters[0].wardrobe?.outer).toBe('');

    // F20: 后期 observe 正文揭晓裙子其实为“白色百褶裙” -> 只更新 bottom 并同步回写 O01！
    store.applyStage1Delta(20, {
      events: [{
        id: 'E20', pos: 'P1.1', timeline: 'present', actors: ['C01'],
        wardrobePatch: { C01: { mode: 'observe', source: 'explicit', bottom: 'white pleated skirt with pearl buttons' } },
      }],
      shots: [],
    });
    expect(store.wardrobes.get('C01@W1')?.bottom).toBe('white pleated skirt with pearl buttons');
    expect(store.closets.get('C01@W1')?.[0].bottom).toBe('white pleated skirt with pearl buttons');

    // F24: 中间换运动服再切回 O01，精确还原含新揭晓白裙的完整风衣日常装！
    store.applyStage1Delta(22, {
      events: [{ id: 'E22', pos: 'P1.1', timeline: 'present', actors: ['C01'], wardrobePatch: { C01: { mode: 'use_preset', usePreset: 'O03' } } }],
      shots: [],
    });
    const f24 = store.applyStage1Delta(24, {
      events: [{ id: 'E24', pos: 'P1.1', timeline: 'present', actors: ['C01'], wardrobePatch: { C01: { mode: 'use_preset', usePreset: 'O01' } } }],
      shots: [{ id: 'S24', eventId: 'E24', pos: 'P1.1', shotSize: 'full body', visible: ['C01'] }],
    });
    const finalOutfit = f24.shotSnapshots[0].characters[0].wardrobe!;
    expect(finalOutfit.outer).toBe('light blue belted trench coat');
    expect(finalOutfit.bottom).toBe('white pleated skirt with pearl buttons');
    expect(finalOutfit.footwear).toBe('brown leather ankle boots');

    // 旧版无 closets 快照迁移幂等校验
    const snapWithoutClosets = store.toSnapshot();
    delete snapWithoutClosets.closets;
    const migrated = V3StoryStore.fromSnapshot(snapWithoutClosets, 25);
    expect(migrated.closets.get('C01@W1')?.length).toBeGreaterThanOrEqual(1);
    expect(migrated.closets.get('C01@W1')?.[0].outer).toBe('light blue belted trench coat');
  });
});
