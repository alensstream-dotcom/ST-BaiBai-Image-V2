import { describe, expect, it, vi } from 'vitest';
import { isSilentZeroFilterError, isSuspectedSilentZeroRefusal } from '@/api/outerFilter';
import { lintAndFixFrame } from '@/autoTag/protocol';
import { composeFrameFromSnapshot, projectTranslatedCast } from './composer';
import { runV3SingleCallPipeline, type V3FloorPipelineParams } from './pipeline';
import { buildV3SegmentedStory } from './segmenter';
import { V3StoryStore } from './storyStore';
import type { ShotSnapshot, SingleVisualShot } from './types';

/**
 * 历史真坑回归博物馆（永久保留，只增不减）。
 * 所有样本均为脱敏后的最小结构化复现，确保跨版本重构与外部代码评审均安全可读。
 */

const baseSegmented = buildV3SegmentedStory([{ id: 'P1', text: '大厅里灯光柔和，众人正在交谈。', sourceLine: 0 }]);

function composeOne(
  store: V3StoryStore,
  floor: number,
  stage1: Parameters<V3StoryStore['applyStage1Delta']>[1],
  visual: Omit<SingleVisualShot, 'shotId'> & { shotId?: string },
) {
  const delta = store.applyStage1Delta(floor, stage1);
  const shot = delta.shotSnapshots[0];
  expect(shot).toBeDefined();
  return {
    delta,
    shot,
    frame: composeFrameFromSnapshot(
      shot,
      { shotId: shot.shotId, ...visual },
      { nlOn: false, lockedSize: null, resolveRef: delta.resolveRef, segmented: baseSegmented },
    ),
  };
}

describe('v3.5.5 逐镜投影抽象回归', () => {
  function v355Shot(patch: Partial<ShotSnapshot> = {}) {
    const store = new V3StoryStore();
    const { shotSnapshots: [shot], resolveRef } = store.applyStage1Delta(1, {
      world: { id: 'W1', era: 'modern' },
      identityUpdates: [
        { id: 'C01', canonical: '许言雨', gender: 'girl', body: { hair: 'black hair, high ponytail', eyes: 'amber eyes', source: 'explicit' } },
        { id: 'C02', canonical: '林清', gender: 'girl', body: { hair: 'brown hair, side ponytail', eyes: 'green eyes', source: 'explicit' } },
      ],
      events: [{ id: 'e', actors: ['C01', 'C02'], wardrobePatch: {
        C01: { top: 'white blouse', bottom: 'blue skirt', footwear: 'white sneakers' },
        C02: { outer: 'navy jacket', top: 'yellow shirt', bottom: 'gray trousers' },
      } }],
      shots: [{ id: 's', eventId: 'e', pos: 'P1.2', visible: ['C01', 'C02'], shotSize: 'upper body' }],
    });
    return { shot: { ...shot, ...patch }, resolveRef };
  }

  it('[R01] 旧马尾与操作对方头发在两个入口都不会互相覆盖', () => {
    const { shot, resolveRef } = v355Shot();
    const movement = "touching another's braid";
    const single = composeFrameFromSnapshot(shot, {
      shotId: shot.shotId, scene: ['station'], actors: [{ ref: 'C01', motion: [movement] }],
    }, { nlOn: false, lockedSize: null, resolveRef, segmented: baseSegmented, renderHairAnchors: true });
    const dual = projectTranslatedCast(shot, '2girls, upper body, station', [
      { name: '许言雨', tag: 'girl, black hair, high ponytail, ' + movement, nl: '' },
      { name: '林清', tag: 'girl, side ponytail', nl: '' },
    ], resolveRef);
    for (const cast of [single.characters, dual.characters]) {
      expect(cast[0].tag).toContain('black hair, high ponytail, long hair');
      expect(cast[0].tag).toContain(movement);
    }
    expect(shot.characters[0].body?.hair).toBe('black hair, high ponytail');
  });

  it('[R02] 共同行走用明确的正面偏角清理单边背影和孤立远景', () => {
    const { shot, resolveRef } = v355Shot({ shotSize: 'full body' });
    const result = projectTranslatedCast(shot, '2girls, full body, three-quarter view, walking together', [
      { name: '许言雨', tag: 'girl, walking, amber eyes', nl: '' },
      { name: '林清', tag: 'girl, walking, from behind, background, green eyes, background buildings', nl: '' },
    ], resolveRef);
    expect(result.characters[1].tag).toContain('green eyes');
    expect(result.characters[1].tag).toContain('background buildings');
    expect(result.characters[1].tag.split(', ')).not.toContain('background');
    expect(result.characters[1].tag).not.toContain('from behind');
  });

  it('[R03] 动作指向搭档的夹克时保留环境物件和主动归属', () => {
    const { shot, resolveRef } = v355Shot();
    const result = projectTranslatedCast(shot, '2girls, upper body, jacket, jacket hanging on chair', [
      { name: '许言雨', tag: 'girl, white blouse, pulling jacket', nl: '' },
      { name: '林清', tag: 'girl, navy jacket', nl: '' },
    ], resolveRef);
    expect(result.base).toBe('2girls, upper body, jacket hanging on chair');
    expect(result.characters[0].tag).toContain("pulling another's jacket");
    expect(result.repairs).toMatchObject({ repairedGarmentOwners: ['C01'] });
    expect(projectTranslatedCast(shot, result.base, result.characters, resolveRef)).toMatchObject({
      base: result.base, characters: result.characters,
    });
  });

  it('[R04] 前一句的系鞋带不会让本镜上身扩大，选中鞋带句才扩大', () => {
    const { shot, resolveRef } = v355Shot();
    const story = buildV3SegmentedStory([{ id: 'P1', sourceLine: 0, text: '许言雨弯腰系鞋带。两人闲聊。' }]);
    const visual = { shotId: shot.shotId, scene: ['hallway'], actors: [] };
    const options = { nlOn: false, lockedSize: null, resolveRef, segmented: story };
    const unrelated = composeFrameFromSnapshot(shot, visual, options);
    expect(unrelated.tag).toContain('upper body');
    expect(unrelated.characters[0].tag).not.toContain('white sneakers');
    const selected = composeFrameFromSnapshot({ ...shot, pos: 'P1.1' }, visual, options);
    expect(selected.tag).toContain('full body');
    expect(selected.characters[0].tag).toContain('white sneakers');
    expect(selected.characters[0].tag).toContain('bending forward');
  });
});

describe('历史真坑回归博物馆', () => {
  it('[v3.2.0-R01] 脱空主衣但保留袜饰时仍注入 nude，不会误补常服', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1' },
      identityUpdates: [{ id: 'C01', canonical: '苏晴', gender: 'girl' }],
      events: [{ id: 'e1', wardrobePatch: { C01: { top: 'white blouse', bottom: 'blue skirt', legwear: 'white socks' } } }],
    });
    const { frame } = composeOne(
      store,
      2,
      {
        events: [{ id: 'e2', wardrobePatch: { C01: { mode: 'replace_all', legwear: 'white socks' } } }],
        shots: [{ id: 's1', eventId: 'e2', visible: ['C01'], pos: 'P1.1', shotSize: 'full body' }],
      },
      { scene: ['indoors', 'bedroom'], actors: [{ ref: 'C01', motion: ['sitting on bed'] }], nl: '', negative: [] },
    );
    expect(frame.characters[0].tag).toContain('nude');
    expect(frame.characters[0].tag).toContain('white socks');
    expect(frame.characters[0].tag).not.toContain('white blouse');
  });

  it('[v3.2.0-R02] 双胞胎隔离：共享同一称谓别名绝不合并两个实名角色', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1' },
      identityUpdates: [
        { id: 'C01', canonical: '苏晴', aliases: ['双胞胎姐姐', '苏家女儿'], gender: 'girl', body: { hair: 'long black hair', source: 'explicit' } },
        { id: 'C02', canonical: '苏柔', aliases: ['双胞胎妹妹', '苏家女儿'], gender: 'girl', body: { hair: 'short brown hair', source: 'explicit' } },
      ],
      events: [{ id: 'e1', actors: ['C01', 'C02'] }],
    });
    expect(store.identities.size).toBe(2);
    expect(store.identities.get('C01')?.canonical).toBe('苏晴');
    expect(store.identities.get('C02')?.canonical).toBe('苏柔');
  });

  it('[v3.2.0-R03] 临时痕迹不写入 body.extra，且跨两楼后自动过期', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1' },
      identityUpdates: [{
        id: 'C01',
        canonical: '苏晴',
        gender: 'girl',
        body: { hair: 'black hair', extra: 'mud stains on cheek, red bite marks, silver earrings', source: 'explicit' },
      }],
      events: [{ id: 'e1', wardrobePatch: { C01: { top: 'white shirt', state: ['mud on sleeve'] } } }],
    });
    const extra = store.bodies.get('C01@W1')?.extra ?? '';
    expect(extra).toContain('silver earrings');
    expect(extra).not.toMatch(/mud|bite mark/i);

    const delta4 = store.applyStage1Delta(4, {
      events: [{ id: 'e4', actors: ['C01'] }],
      shots: [{ id: 's4', eventId: 'e4', visible: ['C01'], pos: 'P1.1', shotSize: 'upper body' }],
    });
    expect(delta4.shotSnapshots[0].characters[0].wardrobe?.state).toEqual([]);
  });

  it('[v3.2.0-R04] 公共场合自动恢复日常常服，剥离过时暴露态与非视觉状态词', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1' },
      identityUpdates: [{ id: 'C01', canonical: '林岳', gender: 'boy' }],
      events: [{ id: 'e1', wardrobePatch: { C01: { top: 'gray sweater', bottom: 'black jeans' } } }],
    });
    store.applyStage1Delta(2, {
      events: [{ id: 'e2', wardrobePatch: { C01: { mode: 'undress_all' } } }],
    });
    const { frame } = composeOne(
      store,
      3,
      {
        events: [{ id: 'e3', actors: ['C01'] }],
        shots: [{ id: 's3', eventId: 'e3', visible: ['C01'], pos: 'P1.1', shotSize: 'full body' }],
      },
      { scene: ['indoors', 'library'], actors: [{ ref: 'C01', motion: ['standing'] }], nl: '', negative: [] },
    );
    expect(frame.characters[0].tag).toContain('gray sweater');
    expect(frame.characters[0].tag).toContain('black jeans');
    expect(frame.characters[0].tag).not.toContain('nude');
  });

  it('[v3.2.2-R01] body.extra 永久档案净化：剥离医疗辅具/职业头衔/随身背包，保留真配饰（含旧档迁移）', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1' },
      identityUpdates: [
        {
          id: 'C01',
          canonical: '林岳',
          gender: 'boy',
          body: {
            hair: 'short black hair',
            extra: 'using a walking crutch, left arm in plaster cast, thin-framed glasses',
            source: 'explicit',
          },
        },
        {
          id: 'C02',
          canonical: '陈医生',
          gender: 'girl',
          body: {
            hair: 'black hair in low bun',
            extra: 'hospital doctor, pearl earrings, stethoscope around neck',
            source: 'explicit',
          },
        },
        {
          id: 'C03',
          canonical: '林晓',
          gender: 'girl',
          body: {
            hair: 'black twintails',
            extra: 'cute hair clip, carrying school backpack',
            source: 'explicit',
          },
        },
      ],
      events: [{ id: 'e1', actors: ['C01', 'C02', 'C03'] }],
    });
    expect(store.bodies.get('C01@W1')?.extra).toBe('thin-framed glasses');
    expect(store.bodies.get('C02@W1')?.extra).toBe('pearl earrings');
    expect(store.bodies.get('C03@W1')?.extra).toBe('cute hair clip');

    // 验证历史旧快照经 fromSnapshot 载入时同样自动净化
    const dirtySnapshot = store.toSnapshot();
    const c1Body = dirtySnapshot.bodies.find(([k]) => k === 'C01@W1')?.[1];
    const c2Body = dirtySnapshot.bodies.find(([k]) => k === 'C02@W1')?.[1];
    if (c1Body) c1Body.extra = 'using a walking crutch, thin-framed glasses';
    if (c2Body) c2Body.extra = 'hospital doctor, pearl earrings';
    const migrated = V3StoryStore.fromSnapshot(dirtySnapshot, 50);
    expect(migrated.bodies.get('C01@W1')?.extra).toBe('thin-framed glasses');
    expect(migrated.bodies.get('C02@W1')?.extra).toBe('pearl earrings');
  });

  it('[v3.2.2-R02] 私密解剖词不得写入固定档案且在穿衣未暴露帧自动剥离，裸身帧不受影响', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1' },
      identityUpdates: [{
        id: 'C01',
        canonical: '林晓',
        gender: 'girl',
        body: {
          hair: 'black hair',
          body: 'slender, fair skin, pink nipples, sparse pubic hair',
          extra: 'hair clip, pubic hair',
          source: 'explicit',
        },
      }],
      events: [{ id: 'e1', wardrobePatch: { C01: { top: 'white blouse', bottom: 'denim shorts' } } }],
    });
    expect(store.bodies.get('C01@W1')?.body).toBe('slender, fair skin');
    expect(store.bodies.get('C01@W1')?.extra).toBe('hair clip');

    // 即使旧帧快照残存私密词，穿衣未暴露场景（如精品店）也必须剥离
    const clothedSnapshot: ShotSnapshot = {
      shotId: 's_boutique',
      eventId: 'e1',
      worldId: 'W1',
      worldEra: 'modern',
      location: 'boutique',
      lighting: 'bright indoor lighting',
      pos: 'P1.1',
      timeline: 'present',
      camera: 'third_person',
      shotSize: 'medium shot',
      size: 'portrait',
      action: '站在店里试穿衣服',
      evidence: '',
      characters: [{
        id: 'C01',
        canonical: '林晓',
        gender: 'girl',
        body: { hair: 'black hair', eyes: 'brown eyes', body: 'slender, pink nipples, sparse pubic hair', extra: 'hair clip', source: 'explicit' },
        wardrobe: { outer: '', dress: '', top: 'white blouse', bottom: 'denim shorts', innerwear: '', legwear: '', footwear: '', accessory: '', state: [], updatedAt: 1 },
      }],
    };
    const clothedFrame = composeFrameFromSnapshot(
      clothedSnapshot,
      { shotId: 's_boutique', scene: ['indoors', 'boutique'], actors: [{ ref: 'C01', motion: ['standing', 'smiling', 'sparse pubic hair'] }], nl: '', negative: [] },
      { nlOn: false, lockedSize: null, resolveRef: r => r, segmented: baseSegmented },
    );
    expect(clothedFrame.characters[0].tag).not.toMatch(/nipple|pubic hair/i);

    // 真实裸身帧仍允许保留合理解剖词
    const nudeSnapshot: ShotSnapshot = {
      ...clothedSnapshot,
      shotId: 's_bath',
      characters: [{
        ...clothedSnapshot.characters[0],
        wardrobe: { outer: '', dress: '', top: '', bottom: '', innerwear: '', legwear: '', footwear: '', accessory: '', state: [], updatedAt: 2 },
      }],
    };
    const nudeFrame = composeFrameFromSnapshot(
      nudeSnapshot,
      { shotId: 's_bath', scene: ['indoors', 'bathroom'], actors: [{ ref: 'C01', motion: ['standing', 'pink nipples'] }], nl: '', negative: [] },
      { nlOn: false, lockedSize: null, resolveRef: r => r, segmented: baseSegmented },
    );
    expect(nudeFrame.characters[0].tag).toContain('nude');
    expect(nudeFrame.characters[0].tag).toContain('pink nipples');
  });

  it('[v3.2.2-R03] upper body 裁剪下装时剥离 wardrobe.state 中的下体暴露词，避免半身图画成无裤', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1' },
      identityUpdates: [{ id: 'C01', canonical: '林晓', gender: 'girl' }],
      events: [{
        id: 'e1',
        wardrobePatch: {
          C01: { top: 'light blue shirt', bottom: 'white pleated skirt', state: ['no panties', 'damp crotch', 'hair down'] },
        },
      }],
    });
    const { frame } = composeOne(
      store,
      2,
      {
        events: [{ id: 'e2', actors: ['C01'] }],
        shots: [{ id: 's2', eventId: 'e2', visible: ['C01'], pos: 'P1.1', shotSize: 'upper body' }],
      },
      { scene: ['indoors', 'entryway'], actors: [{ ref: 'C01', motion: ['standing', 'looking at viewer'] }], nl: '', negative: [] },
    );
    expect(frame.characters[0].tag).toContain('light blue shirt');
    expect(frame.characters[0].tag).not.toMatch(/no panties|damp crotch/i);
    expect(frame.characters[0].tag).toContain('hair down');
  });

  it('[v3.2.2-R04] 占位名原地升级为实名并保留原有发色瞳色，女相外貌自动纠偏误标 boy', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1' },
      identityUpdates: [
        {
          id: 'C02',
          canonical: '马尾女学生',
          aliases: ['女生'],
          gender: 'girl',
          body: { hair: 'black twintails', eyes: 'dark brown eyes', source: 'explicit' },
        },
        {
          id: 'C03',
          canonical: '前准岳母',
          gender: 'girl',
          body: { hair: 'jet black hair in low bun', eyes: 'dark brown eyes', source: 'explicit' },
        },
        {
          id: 'C21',
          canonical: '小晴',
          gender: 'boy',
          body: { hair: 'shoulder-length brown hair', body: 'slender young woman, soft breasts', source: 'explicit' },
        },
      ],
      events: [{ id: 'e1', actors: ['C02', 'C03', 'C21'] }],
    });
    // 后续楼层揭示真名（且给出新发色，要求原地合并并保留旧发色瞳色不换头）
    store.applyStage1Delta(15, {
      identityUpdates: [
        {
          id: 'C10',
          canonical: '林晓',
          aliases: ['马尾女学生'],
          gender: 'girl',
          body: { hair: 'short blonde hair', eyes: 'blue eyes', body: 'slender', source: 'explicit' },
        },
        {
          id: 'C11',
          canonical: '陈艳萍',
          aliases: ['前准岳母'],
          gender: 'girl',
          body: { hair: 'chestnut wavy hair', source: 'explicit' },
        },
      ],
      events: [{ id: 'e15', actors: ['C10', 'C11'] }],
    });
    expect(store.identities.size).toBe(3);
    expect(store.identities.get('C02')?.canonical).toBe('林晓');
    expect(store.identities.get('C02')?.aliases).toContain('马尾女学生');
    expect(store.bodies.get('C02@W1')?.hair).toBe('black twintails');
    expect(store.bodies.get('C02@W1')?.eyes).toBe('dark brown eyes');
    expect(store.identities.get('C03')?.canonical).toBe('陈艳萍');
    expect(store.bodies.get('C03@W1')?.hair).toBe('jet black hair in low bun');
    expect(store.identities.get('C21')?.gender).toBe('girl');

    // 验证旧档快照里已被误存为 boy 的女相角色，经 fromSnapshot 载入时自动纠偏回 girl
    const dirtySnap = store.toSnapshot();
    const c21 = dirtySnap.identities.find(([k]) => k === 'C21')?.[1];
    if (c21) c21.gender = 'boy';
    expect(V3StoryStore.fromSnapshot(dirtySnap, 121).identities.get('C21')?.gender).toBe('girl');
  });

  it('[v3.2.2-R05] 长楼含实景事件静默返回空 shots 时首轮触发 SILENT_ZERO，补投仍空则和平放行不死循环', async () => {
    expect(isSuspectedSilentZeroRefusal({ storyLength: 1600, maxShots: 4, eventsCount: 2, shotsCount: 0 })).toBe(true);
    expect(isSuspectedSilentZeroRefusal({ storyLength: 300, maxShots: 4, eventsCount: 2, shotsCount: 0 })).toBe(false);
    expect(isSuspectedSilentZeroRefusal({ storyLength: 1600, maxShots: 0, eventsCount: 2, shotsCount: 0 })).toBe(false);
    expect(isSuspectedSilentZeroRefusal({ storyLength: 1600, maxShots: 4, eventsCount: 0, shotsCount: 0 })).toBe(false);

    const longText = '两人并肩走在走廊里低声交谈。'.repeat(120);
    const emptyReply = JSON.stringify({
      world: { id: 'W1' },
      events: [{ id: 'e1', timeline: 'present', actors: ['C01'] }],
      shots: [],
      visual: [],
    });
    let attempts = 0;
    const callLlm = vi.fn<V3FloorPipelineParams['callLlm']>(async (_msgs, _label, validate) => {
      for (;;) {
        attempts++;
        try {
          validate(emptyReply);
          return emptyReply;
        } catch (err) {
          if (isSilentZeroFilterError(err) && attempts === 1) continue;
          throw err;
        }
      }
    });
    const res = await runV3SingleCallPipeline({
      floor: 72,
      swipe: 0,
      segments: [{ id: 'P1', text: longText, sourceLine: 0 }],
      storeBefore: new V3StoryStore(),
      minShots: 1,
      maxShots: 5,
      usePreset: false,
      nlOn: false,
      lockedSize: null,
      callLlm,
    });
    expect(attempts).toBe(2);
    expect(res.plan.images).toEqual([]);
  });

  it('[v3.2.2-R06] POV 按摩存在 pov hands 细节时自动剥离 source#massage/target#massage，防止长出四只男手', () => {
    const fixed = lintAndFixFrame(
      '1girl, 1boy, pov, upper body, indoors, living room',
      '',
      [
        { name: '林岳', tag: 'boy, head out of frame, pov hands, both hands pressing shoulders, source#massage', nl: '' },
        { name: '陈艳萍', tag: 'girl, sitting on sofa, eyes half closed, target#massage', nl: '' },
      ],
      'portrait',
    );
    expect(fixed.characters[0].tag).not.toContain('source#massage');
    expect(fixed.characters[1].tag).not.toContain('target#massage');
    expect(fixed.characters[0].tag).toContain('both hands pressing shoulders');
  });

  it('[v3.2.2-R07] 非厨房剥离围裙、非医院还原常服、裸身角色剥离误混穿衣与辅具词', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1' },
      identityUpdates: [
        { id: 'C01', canonical: '林岳', gender: 'boy' },
        { id: 'C02', canonical: '陈艳萍', gender: 'girl' },
      ],
      events: [{
        id: 'e1',
        wardrobePatch: {
          C01: { top: 'black t-shirt', bottom: 'dark jeans' },
          C02: { outer: 'kitchen apron', top: 'white blouse', bottom: 'black skirt' },
        },
      }],
    });
    // 场景 1：医院浴室——女方不应残留 kitchen apron，裸身男方不应残留 clothed/crutch
    const bath = composeOne(
      store,
      2,
      {
        events: [{ id: 'e2', wardrobePatch: { C01: { mode: 'undress_all' } } }],
        shots: [{ id: 's2', eventId: 'e2', visible: ['C01', 'C02'], pos: 'P1.1', shotSize: 'medium shot' }],
      },
      {
        scene: ['indoors', 'hospital bathroom', 'shower stall', 'steam'],
        actors: [
          { ref: 'C01', motion: ['standing', 'clothed', 'using a walking crutch', 'hand pressed against clothed chest'] },
          { ref: 'C02', motion: ['standing', 'wearing kitchen apron', 'holding towel'] },
        ],
        nl: '',
        negative: [],
      },
    );
    expect(bath.frame.characters[0].tag).toContain('nude');
    expect(bath.frame.characters[0].tag).not.toMatch(/clothed|crutch/i);
    expect(bath.frame.characters[0].tag).toContain('hand pressed against chest');
    expect(bath.frame.characters[1].tag).not.toMatch(/apron/i);

    // 场景 2：病房换病号服后离开医院进入街景，自动恢复常服
    store.applyStage1Delta(3, {
      events: [{ id: 'e3', wardrobePatch: { C01: { mode: 'replace_all', top: 'blue hospital gown', bottom: 'hospital pants' } } }],
    });
    const street = composeOne(
      store,
      4,
      {
        events: [{ id: 'e4', actors: ['C01'] }],
        shots: [{ id: 's4', eventId: 'e4', visible: ['C01'], pos: 'P1.1', shotSize: 'full body' }],
      },
      { scene: ['outdoors', 'city street', 'day'], actors: [{ ref: 'C01', motion: ['walking'] }], nl: '', negative: [] },
    );
    expect(street.frame.characters[0].tag).toContain('black t-shirt');
    expect(street.frame.characters[0].tag).not.toMatch(/hospital gown|hospital pants/i);
  });

  it('[v3.2.2-R08] 多人非镜面剥离穿衣镜，单人 solo 剥离互动前缀，超长伪标签与孤立 target# 自动清理', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1' },
      identityUpdates: [
        { id: 'C01', canonical: '林岳', gender: 'boy' },
        { id: 'C02', canonical: '林晓', gender: 'girl' },
      ],
      events: [{ id: 'e1', wardrobePatch: { C01: { top: 'white shirt' }, C02: { dress: 'red dress' } } }],
    });
    const mirrorShot = composeOne(
      store,
      2,
      {
        events: [{ id: 'e2', actors: ['C01', 'C02'] }],
        shots: [{ id: 's2', eventId: 'e2', visible: ['C01', 'C02'], pos: 'P1.1', shotSize: 'medium shot' }],
      },
      {
        scene: ['indoors', 'fitting room', 'tall dressing mirror'],
        actors: [
          { ref: 'C01', motion: ['standing'] },
          { ref: 'C02', motion: ['standing', 'facing three-quarter toward mirror', 'looking at mirror', 'smiling'] },
        ],
        nl: '',
        negative: [],
      },
    );
    expect(mirrorShot.frame.tag).not.toMatch(/tall dressing mirror/i);
    expect(mirrorShot.frame.characters[1].tag).not.toMatch(/mirror/i);

    const soloFixed = lintAndFixFrame(
      '1girl, solo, upper body, indoors',
      '',
      [{ name: '陈艳萍', tag: 'girl, sitting, source#feeding, source#holding a porcelain spoon gently toward the camera', nl: '' }],
      'portrait',
    );
    expect(soloFixed.characters[0].tag).not.toMatch(/source#/);
    expect(soloFixed.characters[0].tag).toContain('feeding');

    const trioFixed = lintAndFixFrame(
      '2girls, 1boy, medium shot, indoors',
      '',
      [
        { name: '甲', tag: 'boy, sitting', nl: '' },
        { name: '乙', tag: 'girl, smiling, target#chest tap', nl: '' },
        { name: '丙', tag: 'girl, standing at doorway', nl: '' },
      ],
      'portrait',
    );
    expect(trioFixed.characters[1].tag).not.toContain('target#chest tap');
  });

  it('[v3.2.0-R05] 老年/中年男性自动转 old man / mature male，避免老人标成 boy 画成少年', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1' },
      identityUpdates: [
        {
          id: 'C01',
          canonical: '周老爷子',
          gender: 'boy',
          body: { hair: 'white hair', body: 'elderly, wrinkled face, thin build', source: 'explicit' },
        },
        {
          id: 'C02',
          canonical: '林父',
          gender: 'boy',
          body: { hair: 'short dark hair', body: 'middle-aged man, stern face', source: 'explicit' },
        },
      ],
      events: [{ id: 'e1', wardrobePatch: { C01: { top: 'dark coat' }, C02: { top: 'navy suit' } } }],
    });
    const { frame } = composeOne(
      store,
      2,
      {
        events: [{ id: 'e2', actors: ['C01', 'C02'] }],
        shots: [{ id: 's2', eventId: 'e2', visible: ['C01', 'C02'], pos: 'P1.1', shotSize: 'medium shot' }],
      },
      {
        scene: ['indoors', 'living room'],
        actors: [
          { ref: 'C01', motion: ['sitting on left'] },
          { ref: 'C02', motion: ['standing on right'] },
        ],
        nl: '',
        negative: [],
      },
    );
    expect(frame.characters[0].tag).toMatch(/^old man,/);
    expect(frame.characters[1].tag).toMatch(/^mature male,/);
  });

  it('[v3.2.0-R06] 纯观看 POV 剥离空壳男观察者防鬼手，单手 POV 降级复数 pov hands', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1' },
      identityUpdates: [
        { id: 'C01', canonical: '林岳', gender: 'boy', body: { hair: 'short black hair', eyes: 'dark brown eyes', source: 'explicit' } },
        { id: 'C02', canonical: '苏晴', gender: 'girl', body: { hair: 'long black hair', eyes: 'brown eyes', source: 'explicit' } },
      ],
      events: [{ id: 'e1', wardrobePatch: { C01: { top: 'blue shirt' }, C02: { top: 'white blouse' } } }],
    });
    // 纯观看型 POV：男方仅有 head out of frame 无可见肢体动作，必须剥离男方槽位防前景怪爪
    const lookOnly = composeOne(
      store,
      2,
      {
        events: [{ id: 'e2', actors: ['C01', 'C02'] }],
        shots: [{ id: 's2', eventId: 'e2', visible: ['C01', 'C02'], pos: 'P1.1', camera: 'pov', shotSize: 'upper body' }],
      },
      {
        scene: ['pov', 'indoors', 'classroom'],
        actors: [
          { ref: 'C01', motion: ['head out of frame'] },
          { ref: 'C02', motion: ['looking at viewer', 'smiling'] },
        ],
        nl: '',
        negative: [],
      },
    );
    expect(lookOnly.frame.characters).toHaveLength(1);
    expect(lookOnly.frame.characters[0].name).toBe('苏晴');
    expect(lookOnly.frame.tag).toContain('solo');

    // 单手递物 POV：必须降级复数 pov hands，且绝不泄露观察者发型/眼色
    const singleHand = composeOne(
      store,
      3,
      {
        events: [{ id: 'e3', actors: ['C01', 'C02'] }],
        shots: [{ id: 's3', eventId: 'e3', visible: ['C01', 'C02'], pos: 'P1.1', camera: 'pov', shotSize: 'upper body' }],
      },
      {
        scene: ['pov', 'pov hands', 'indoors', 'classroom'],
        actors: [
          { ref: 'C01', motion: ['head out of frame', 'pov hands', 'right hand passing thermos cup'] },
          { ref: 'C02', motion: ['holding thermos cup', 'looking at viewer'] },
        ],
        nl: '',
        negative: [],
      },
    );
    expect(singleHand.frame.tag).not.toContain('pov hands');
    expect(singleHand.frame.characters[0].tag).not.toContain('pov hands');
    expect(singleHand.frame.characters[0].tag).not.toMatch(/black hair|brown eyes/i);
    expect(singleHand.frame.characters[0].tag).toContain('right hand passing thermos cup');
  });

  it('[v3.2.0-R07] 全裸 POV 观察者前景伸手自动补 bare arms，不穿回长袖衣服', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1' },
      identityUpdates: [
        { id: 'C01', canonical: '林岳', gender: 'boy' },
        { id: 'C02', canonical: '苏晴', gender: 'girl' },
      ],
      events: [{ id: 'e1', wardrobePatch: { C01: { top: 'black hoodie', bottom: 'jeans' }, C02: { top: 'white shirt' } } }],
    });
    store.applyStage1Delta(2, {
      events: [{ id: 'e2', wardrobePatch: { C01: { mode: 'undress_all' }, C02: { mode: 'undress_all' } } }],
    });
    const { frame } = composeOne(
      store,
      3,
      {
        events: [{ id: 'e3', actors: ['C01', 'C02'] }],
        shots: [{ id: 's3', eventId: 'e3', visible: ['C01', 'C02'], pos: 'P1.1', camera: 'pov', shotSize: 'upper body' }],
      },
      {
        scene: ['pov', 'indoors', 'bedroom'],
        actors: [
          { ref: 'C01', motion: ['head out of frame', 'pov hands', 'both hands resting on shoulders'] },
          { ref: 'C02', motion: ['lying on back', 'looking at viewer'] },
        ],
        nl: '',
        negative: [],
      },
    );
    expect(frame.characters[0].tag).toContain('bare arms');
    expect(frame.characters[0].tag).not.toMatch(/sleeves|hoodie/i);
  });

  it('[v3.2.0-R08] 否定短语零残留、红耳/红眼纠偏、亲属克隆词过滤、早孕状态拦截', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1' },
      identityUpdates: [{
        id: 'C01',
        canonical: '苏晴',
        gender: 'girl',
        body: {
          hair: 'long black hair',
          eyes: 'dark brown eyes',
          body: 'slender, identical twin sister, resembles 苏柔',
          extra: 'thin-framed glasses',
          source: 'explicit',
        },
      }],
      events: [{
        id: 'e1',
        wardrobePatch: {
          C01: {
            top: 'white blouse',
            bottom: 'gray skirt',
            state: ['pregnant', 'early pregnancy', 'one shoe missing', 'flower crown lost', 'bandage free'],
          },
        },
      }],
    });
    expect(store.bodies.get('C01@W1')?.body).toBe('slender');
    expect(store.wardrobes.get('C01@W1')?.state).toEqual([]);

    const { frame } = composeOne(
      store,
      2,
      {
        events: [{ id: 'e2', actors: ['C01'] }],
        shots: [{ id: 's2', eventId: 'e2', visible: ['C01'], pos: 'P1.1', shotSize: 'upper body' }],
      },
      {
        scene: ['indoors', 'living room'],
        actors: [{ ref: 'C01', motion: ['no glasses', 'red ears', 'reddened wet eyes', 'crying'] }],
        nl: '',
        negative: [],
      },
    );
    const tag = frame.characters[0].tag;
    expect(tag).not.toMatch(/glasses|pregnant|twin|resembles|missing|lost|bandage|red ears|reddened/i);
    expect(tag).toContain('ear blush');
    expect(tag).toContain('teary eyes');
  });

  it('[v3.2.0-R09] 3 人同框自动按左中右重排，closed eyes 剥离瞳色视线而 half-closed eyes 保留', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1' },
      identityUpdates: [
        { id: 'C01', canonical: '甲', gender: 'girl', body: { hair: 'black hair', eyes: 'dark brown eyes', source: 'explicit' } },
        { id: 'C02', canonical: '乙', gender: 'girl', body: { hair: 'brown hair', eyes: 'amber eyes', source: 'explicit' } },
        { id: 'C03', canonical: '丙', gender: 'boy', body: { hair: 'short black hair', eyes: 'blue eyes', source: 'explicit' } },
      ],
      events: [{ id: 'e1', wardrobePatch: { C01: { top: 'white shirt' }, C02: { top: 'pink knit' }, C03: { top: 'gray jacket' } } }],
    });
    const { frame } = composeOne(
      store,
      2,
      {
        events: [{ id: 'e2', actors: ['C01', 'C02', 'C03'] }],
        shots: [{ id: 's2', eventId: 'e2', visible: ['C01', 'C02', 'C03'], pos: 'P1.1', shotSize: 'medium shot' }],
      },
      {
        scene: ['indoors', 'cafe'],
        actors: [
          { ref: 'C01', motion: ['on right', 'closed eyes', 'looking at viewer'] },
          { ref: 'C02', motion: ['on left', 'half-closed eyes', 'looking at viewer'] },
          { ref: 'C03', motion: ['in center', 'standing'] },
        ],
        nl: '',
        negative: [],
      },
    );
    expect(frame.characters.map(c => c.name)).toEqual(['乙', '丙', '甲']);
    expect(frame.characters[0].tag).toContain('amber eyes');
    expect(frame.characters[0].tag).toContain('looking at viewer');
    expect(frame.characters[2].tag).toContain('closed eyes');
    expect(frame.characters[2].tag).not.toContain('dark brown eyes');
    expect(frame.characters[2].tag).not.toContain('looking at viewer');
  });

  it('[v3.2.0-R10] 正面 POV 拍肩裁剪防背后长人，背后抱揉胸去重防重手', () => {
    const shoulder = lintAndFixFrame(
      '1girl, 1boy, pov, upper body, indoors',
      '',
      [
        { name: '女', tag: 'girl, facing viewer, looking at viewer, target#shoulder pat', nl: '' },
        { name: '男', tag: 'boy, head out of frame, right hand reaching forward, source#shoulder pat', nl: '' },
      ],
      'portrait',
    );
    expect(shoulder.characters[0].tag).not.toContain('target#shoulder pat');
    expect(shoulder.characters[1].tag).not.toContain('source#shoulder pat');

    const behindGrope = lintAndFixFrame(
      '1girl, 1boy, cowboy shot, indoors',
      '',
      [
        { name: '女', tag: "girl, standing, target#breast grab, target#grabbing another's breast", nl: '' },
        { name: '男', tag: "boy, profile, standing behind another, source#breast grab, source#grabbing another's breast", nl: '' },
      ],
      'portrait',
    );
    expect(behindGrope.characters[1].tag).toContain('source#breast grab');
    expect(behindGrope.characters[1].tag).not.toContain("source#grabbing another's breast");
  });

  it('[v2.x-R01] 背人（piggyback）成对守护，foot licking 与 sex 冲突自动解耦', () => {
    const pig = lintAndFixFrame(
      '1girl, 1boy, full body, outdoors, street',
      '',
      [
        { name: '女', tag: 'girl, arms around neck, target#piggyback', nl: '' },
        { name: '男', tag: 'boy, walking, hands supporting thighs, source#piggyback', nl: '' },
      ],
      'portrait',
    );
    expect(pig.characters[0].tag).toContain('target#piggyback');
    expect(pig.characters[1].tag).toContain('source#piggyback');

    const foot = lintAndFixFrame(
      '1girl, 1boy, full body, indoors, bedroom',
      '',
      [
        { name: '女', tag: "girl, nude, legs on another's shoulders, target#sex, target#foot licking", nl: '' },
        { name: '男', tag: 'boy, profile, sucking toes, source#sex, source#foot licking', nl: '' },
      ],
      'portrait',
    );
    expect(foot.characters[0].tag).toContain('target#foot licking');
    expect(foot.characters[0].tag).not.toContain('target#sex');
    expect(foot.characters[1].tag).not.toContain('source#sex');
  });

  it('[v2.x-R02] 束缚状态遇自由手臂动作自动失效，昏睡态遇清醒动作自动失效', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1' },
      identityUpdates: [{ id: 'C01', canonical: '苏晴', gender: 'girl' }],
      events: [{
        id: 'e1',
        wardrobePatch: { C01: { top: 'white shirt', bottom: 'black pants', state: ['bound wrists', 'unconscious'] } },
      }],
    });
    const { frame } = composeOne(
      store,
      2,
      {
        events: [{ id: 'e2', actors: ['C01'] }],
        shots: [{ id: 's2', eventId: 'e2', visible: ['C01'], pos: 'P1.1', shotSize: 'medium shot' }],
      },
      {
        scene: ['indoors', 'hallway'],
        actors: [{ ref: 'C01', motion: ['standing', 'waving', 'smiling'] }],
        nl: '',
        negative: [],
      },
    );
    expect(frame.characters[0].tag).not.toMatch(/bound wrists|unconscious/i);
    expect(frame.characters[0].tag).toContain('waving');
  });

  it('[v2.x-R03] 内部 ID 不得泄露进画面提示词，中文文字渲染标签自动清除', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1' },
      identityUpdates: [
        { id: 'C01', canonical: '林岳', gender: 'boy' },
        { id: 'C02', canonical: '苏晴', gender: 'girl' },
      ],
      events: [{ id: 'e1', wardrobePatch: { C01: { top: 'white shirt' }, C02: { top: 'blue dress' } } }],
    });
    const { frame } = composeOne(
      store,
      2,
      {
        events: [{ id: 'e2', actors: ['C01', 'C02'] }],
        shots: [{ id: 's2', eventId: 'e2', visible: ['C01', 'C02'], pos: 'P1.1', shotSize: 'medium shot' }],
      },
      {
        scene: ['indoors', 'classroom', 'chinese text 见义勇为'],
        actors: [
          { ref: 'C01', motion: ['looking at C02'] },
          { ref: 'C02', motion: ['smiling at C01', 'holding banner with Chinese characters'] },
        ],
        nl: '',
        negative: [],
      },
    );
    const full = frame.tag + ' | ' + frame.characters.map(c => c.tag).join(' | ');
    expect(full).not.toMatch(/\bC0[12]\b/);
    expect(full).not.toMatch(/chinese text|见义勇为|Chinese characters/i);
  });

  it('[v2.x-R04] 瞬态情绪（bright smile）禁入永久档案，公共场景无衣橱角色防同帧裸体传染', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1' },
      identityUpdates: [
        {
          id: 'C01',
          canonical: '苏晴',
          gender: 'girl',
          body: { hair: 'black hair', body: 'slender, bright smile', extra: 'panicked, shy, silver stud earrings', source: 'explicit' },
        },
        { id: 'C02', canonical: '林岳', gender: 'boy' },
      ],
      events: [{ id: 'e1', wardrobePatch: { C02: { top: 'gray coat', bottom: 'black pants' } } }],
    });
    expect(store.bodies.get('C01@W1')?.body).toBe('slender');
    expect(store.bodies.get('C01@W1')?.extra).toBe('silver stud earrings');

    // C02 前楼脱空，本楼回到公共图书馆，未建衣橱的 C01 与恢复常服的 C02 均不得出现 nude
    store.applyStage1Delta(2, { events: [{ id: 'e2', wardrobePatch: { C02: { mode: 'undress_all' } } }] });
    const { frame } = composeOne(
      store,
      3,
      {
        events: [{ id: 'e3', actors: ['C01', 'C02'] }],
        shots: [{ id: 's3', eventId: 'e3', visible: ['C01', 'C02'], pos: 'P1.1', shotSize: 'medium shot' }],
      },
      {
        scene: ['indoors', 'library'],
        actors: [
          { ref: 'C01', motion: ['standing', 'crying'] },
          { ref: 'C02', motion: ['standing'] },
        ],
        nl: '',
        negative: [],
      },
    );
    expect(frame.characters[0].tag).not.toMatch(/bright smile|nude/i);
    expect(frame.characters[1].tag).toContain('gray coat');
    expect(frame.characters[1].tag).not.toContain('nude');
  });

  it('[v3.3.1-R01] 已成熟 explicit 角色档案禁止被后续普通 identityUpdates 偷偷换脸改发色，仅允许补空或显式事件修改', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1', name: '星光学院', era: 'modern' },
      identityUpdates: [{
        id: 'C01',
        canonical: '顾星晚',
        gender: 'girl',
        body: {
          hair: 'jet black hair, hime cut, long straight hair, blunt straight bangs',
          eyes: 'icy crystalline blue eyes, sharp almond-shaped eyes, detailed glowing crystalline irises',
          body: 'young woman, fair porcelain skin, delicate oval face, slim build',
          extra: 'delicate gold chain hair ornament',
          source: 'explicit',
        },
      }],
      events: [{ id: 'e1', actors: ['C01'] }],
    });
    // 第 5 楼普通例行 identityUpdates 误报不同发色/瞳色/肤色，必须被锁死拦截
    store.applyStage1Delta(5, {
      identityUpdates: [{
        id: 'C01',
        canonical: '顾星晚',
        body: {
          hair: 'dark brown hair, short bob cut',
          eyes: 'dark brown eyes',
          body: 'athletic tanned skin',
          extra: 'round glasses',
          source: 'explicit',
        },
      }],
      events: [{ id: 'e5', actors: ['C01'] }],
    });
    expect(store.bodies.get('C01@W1')).toMatchObject({
      hair: 'jet black hair, hime cut, long straight hair, blunt straight bangs',
      eyes: 'icy crystalline blue eyes, sharp almond-shaped eyes, detailed glowing crystalline irises',
      body: 'young woman, fair porcelain skin, delicate oval face, slim build',
      extra: 'delicate gold chain hair ornament',
      source: 'explicit',
    });
    // 若剧情真的通过 event.bodyPatch 显式剪发，则合法生效
    store.applyStage1Delta(8, {
      events: [{
        id: 'e8',
        actors: ['C01'],
        bodyPatch: { C01: { hair: 'jet black hair, sleek short bob cut, blunt straight bangs', source: 'explicit' } },
      }],
    });
    expect(store.bodies.get('C01@W1')?.hair).toContain('sleek short bob cut');
  });

  it('[v3.3.1-R02] 首楼 inferred 满格档案在后楼首次遇正文 explicit 揭晓外貌时，修正揭晓维度且不丢其余已填维度', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1', name: '星光学院', era: 'modern' },
      identityUpdates: [{
        id: 'C01',
        canonical: '林知夏',
        gender: 'girl',
        body: {
          hair: 'chestnut brown hair, loose low ponytail, airy see-through bangs',
          eyes: 'dark brown eyes, large round doe eyes, clear glossy pupils',
          body: 'young woman, warm light skin, delicate oval face, graceful medium build',
          extra: 'small pearl hairpin, beauty mark under left eye',
          source: 'inferred',
        },
      }],
      events: [{ id: 'e1', actors: ['C01'] }],
    });
    // 第 12 楼首次在正文点出浅茶棕齐肩微卷发与琥珀杏眼，未提刘海/瞳孔/肤色/饰品
    store.applyStage1Delta(12, {
      identityUpdates: [{
        id: 'C01',
        canonical: '林知夏',
        body: {
          hair: 'light tea-brown hair, wavy shoulder-length hair',
          eyes: 'warm amber eyes, sharp almond-shaped eyes',
          source: 'explicit',
        },
      }],
      events: [{ id: 'e12', actors: ['C01'] }],
    });
    const updated = store.bodies.get('C01@W1');
    expect(updated?.source).toBe('explicit');
    expect(updated?.hair).toContain('light tea-brown hair');
    expect(updated?.hair).toContain('wavy shoulder-length hair');
    expect(updated?.hair).toContain('airy see-through bangs');
    expect(updated?.hair).not.toContain('chestnut brown hair');
    expect(updated?.eyes).toContain('warm amber eyes');
    expect(updated?.eyes).toContain('clear glossy pupils');
    expect(updated?.eyes).not.toContain('dark brown eyes');
    expect(updated?.body).toContain('warm light skin');
    expect(updated?.extra).toContain('small pearl hairpin');
  });

  it('[v3.3.1-R03] composer 单帧防漂移守卫：拦截 motion 冲突的发长、眼色与肤色词，不误伤动态发丝与表情词', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1', name: '星光学院', era: 'modern' },
      identityUpdates: [{
        id: 'C01',
        canonical: '许燃',
        gender: 'girl',
        body: {
          hair: 'espresso brown hair, boyish short hair, side-swept bangs',
          eyes: 'emerald green eyes, tsurime, vertical slit pupils',
          body: 'young woman, athletic tanned skin, slender face, slim athletic build',
          extra: 'colorful snap hair clips on one side',
          source: 'explicit',
        },
      }],
      events: [{ id: 'e1', wardrobePatch: { C01: { top: 'white track jersey', bottom: 'navy running shorts' } } }],
    });
    const { frame } = composeOne(
      store,
      2,
      {
        events: [{ id: 'e2', actors: ['C01'] }],
        shots: [{ id: 's2', eventId: 'e2', visible: ['C01'], pos: 'P1.1', shotSize: 'medium shot' }],
      },
      {
        scene: ['outdoors', 'running track'],
        actors: [{
          ref: 'C01',
          motion: [
            'long hair',
            'blue eyes',
            'fair porcelain skin',
            'wide eyes',
            'windblown hair',
            'smiling',
          ],
        }],
        nl: '',
        negative: [],
      },
    );
    const tag = frame.characters[0].tag;
    expect(tag).toContain('boyish short hair');
    expect(tag).toContain('emerald green eyes');
    expect(tag).toContain('athletic tanned skin');
    expect(tag).toContain('wide eyes');
    expect(tag).toContain('windblown hair');
    expect(tag).not.toMatch(/\blong hair\b|\bblue eyes\b|\bfair porcelain skin\b/i);
  });

  it('[v3.3.1-R04] 单次分工管线向模型注入同世界全部已建档女角外貌总表与未占用 8 维特征建议池', async () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1', name: '星光学院', era: 'modern' },
      identityUpdates: Array.from({ length: 12 }, (_, i) => ({
        id: `C${String(i + 1).padStart(2, '0')}`,
        canonical: `社员${i + 1}`,
        gender: 'girl' as const,
        body: {
          hair: `haircolor${i} hair, style${i}`,
          eyes: `eyecolor${i} eyes`,
          body: 'young woman, warm light skin',
          extra: `ornament${i}`,
          source: 'explicit' as const,
        },
      })),
    });
    const captured: string[] = [];
    const params: V3FloorPipelineParams = {
      floor: 2,
      swipe: 0,
      segments: [{ id: 'P1', text: '新成员推开门走进活动室，自我介绍叫周明月。', sourceLine: 0 }],
      storeBefore: store,
      minShots: 0,
      maxShots: 1,
      usePreset: false,
      nlOn: true,
      lockedSize: null,
      callLlm: vi.fn(async (messages) => {
        captured.push(messages.map((m: { content: string }) => m.content).join('\n'));
        return JSON.stringify({
          world: { id: 'W1', name: '星光学院', era: 'modern' },
          sceneEnd: { location: '活动室', timeOfDay: '白天', summary: '新成员登场' },
          identityUpdates: [],
          events: [{ id: 'E1', pos: 'P1.1', world: 'W1', timeline: 'present', type: 'interaction', actors: ['C01'], summary: '交谈', evidence: '新成员走进活动室' }],
          shots: [],
          visual: [],
        });
      }),
    };
    await runV3SingleCallPipeline(params);
    expect(captured[0]).toContain('同世界已建档女角外貌总表（W1 共 12 位');
    expect(captured[0]).toContain('C12 社员12');
    expect(captured[0]).toContain('新女角 8 维未占用特征建议池');
    expect(captured[0]).toContain('瞳孔样式:');
  });

  it('[v3.3.2-R01] 多人长外貌场景下，独立带槽位衣橱总表永不被 1500 字核心记忆截断', async () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1', name: '星光学院', era: 'modern' },
      identityUpdates: Array.from({ length: 6 }, (_, i) => ({
        id: `C0${i + 1}`,
        canonical: `角色${i + 1}`,
        gender: 'girl' as const,
        body: {
          hair: 'chestnut brown hair, waist-length voluminous wavy hair, airy see-through bangs',
          eyes: 'icy crystalline blue eyes, sharp almond-shaped eyes, detailed glowing concentric irises',
          body: '20 years old, fair porcelain skin, delicate oval face, graceful medium build, medium breasts',
          extra: 'delicate silver chain hair ornament, small pearl stud earrings, beauty mark under left eye',
          source: 'explicit' as const,
        },
      })),
      events: [{
        id: 'e1',
        wardrobePatch: {
          C01: { mode: 'replace_all', outer: 'hazy blue cropped trench coat', top: 'white high-neck knit top', bottom: 'light gray pleated skirt', legwear: 'sheer black pantyhose' },
          C06: { mode: 'replace_all', dress: 'starry deep blue velvet off-shoulder gown', footwear: 'silver strappy heels' },
        },
      }],
    });
    const story = '角色1、角色2、角色3、角色4、角色5和角色6齐聚礼堂准备排练。';
    const guide = store.buildWardrobeGuide('W1', story, 2);
    expect(guide).toContain('C01 角色1: [O01 风衣日常装] outer=hazy blue cropped trench coat | top=white high-neck knit top | bottom=light gray pleated skirt | legwear=sheer black pantyhose');
    expect(guide).toContain('C06 角色6: [O01 连衣裙装] dress=starry deep blue velvet off-shoulder gown | footwear=silver strappy heels');
    expect(guide).toContain('C02 角色2: (衣橱待初始化');
    expect(guide).toContain('本时代未撞衫参考穿搭池');
  });

  it('[v3.3.2-R02] 连衣裙与上下装在 patch 切换时自动互斥、同套裙摆自动去重，背带裙保留内搭', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1' },
      identityUpdates: [{ id: 'C01', canonical: '苏晚晴', gender: 'girl' }],
      events: [{ id: 'e1', wardrobePatch: { C01: { top: 'white puff-sleeve cotton blouse', bottom: 'olive green midi skirt' } } }],
    });
    // 跨轮 patch 换穿连衣裙：自动清掉旧 top 与 bottom
    store.applyStage1Delta(2, {
      events: [{ id: 'e2', wardrobePatch: { C01: { dress: 'champagne gold satin slip dress', bottom: 'champagne gold satin long skirt' } } }],
    });
    expect(store.wardrobes.get('C01@W1')).toMatchObject({
      dress: 'champagne gold satin slip dress',
      top: '',
      bottom: '',
    });
    // 跨轮 patch 换回上下装：自动清掉旧 dress
    store.applyStage1Delta(3, {
      events: [{ id: 'e3', wardrobePatch: { C01: { top: 'cream knit sweater', bottom: 'navy pleated mini skirt' } } }],
    });
    expect(store.wardrobes.get('C01@W1')).toMatchObject({
      dress: '',
      top: 'cream knit sweater',
      bottom: 'navy pleated mini skirt',
    });
    // 背带裙 pinafore 保留内搭 top，仅清 bottom
    store.applyStage1Delta(4, {
      events: [{ id: 'e4', wardrobePatch: { C01: { dress: 'dark denim pinafore dress' } } }],
    });
    expect(store.wardrobes.get('C01@W1')).toMatchObject({
      dress: 'dark denim pinafore dress',
      top: 'cream knit sweater',
      bottom: '',
    });
  });

  it('[v3.3.2-R03] composer 拦截 motion 静态冲突外衣词，同时 100% 放行局部衣物动态与形变词', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1' },
      identityUpdates: [{ id: 'C01', canonical: '林知夏', gender: 'girl' }],
      events: [{
        id: 'e1',
        wardrobePatch: {
          C01: {
            mode: 'replace_all',
            outer: 'hazy blue cropped trench coat',
            top: 'white high-neck knit top',
            bottom: 'light gray pleated skirt',
          },
        },
      }],
    });
    const { frame } = composeOne(
      store,
      2,
      {
        events: [{ id: 'e2', actors: ['C01'] }],
        shots: [{ id: 's2', eventId: 'e2', visible: ['C01'], pos: 'P1.1', shotSize: 'medium shot' }],
      },
      {
        scene: ['outdoors', 'campus'],
        actors: [{
          ref: 'C01',
          motion: [
            'red hoodie',
            'wearing green dress',
            'blue jeans',
            'skirt hem swaying in breeze',
            'trench coat hem fluttering',
            'unbuttoned collar',
            'smiling',
          ],
        }],
        nl: '',
        negative: [],
      },
    );
    const tag = frame.characters[0].tag;
    expect(tag).toContain('hazy blue cropped trench coat');
    expect(tag).toContain('white high-neck knit top');
    expect(tag).toContain('light gray pleated skirt');
    expect(tag).toContain('skirt hem swaying in breeze');
    expect(tag).toContain('trench coat hem fluttering');
    expect(tag).toContain('unbuttoned collar');
    expect(tag).not.toMatch(/red hoodie|green dress|blue jeans/i);
  });

  it('[v3.4.0-R01] 命名套装衣橱跨多套轮换 100% 精准复用，临时脱外套不破坏衣柜原设计', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1', name: '现代校园', era: 'modern' },
      identityUpdates: [{ id: 'C01', canonical: '林知夏', gender: 'girl' }],
      events: [{
        id: 'e1', actors: ['C01'],
        wardrobePatch: {
          C01: {
            mode: 'replace_all', presetName: '校服', occasion: 'school', source: 'explicit',
            outer: 'navy blue school blazer', top: 'white collared school shirt',
            bottom: 'gray plaid pleated skirt', accessory: 'red ribbon tie',
          },
        },
      }],
    });
    // 脱外套不应破坏衣柜 O01 里的 navy blue school blazer
    store.applyStage1Delta(2, {
      events: [{ id: 'e2', actors: ['C01'], wardrobePatch: { C01: { mode: 'patch', clearSlots: ['outer'] } } }],
    });
    expect(store.wardrobes.get('C01@W1')?.outer).toBe('');
    expect(store.closets.get('C01@W1')?.[0].outer).toBe('navy blue school blazer');

    // 中间换穿运动服与睡衣
    store.applyStage1Delta(3, {
      events: [{
        id: 'e3', actors: ['C01'],
        wardrobePatch: { C01: { mode: 'replace_all', presetName: '运动服', top: 'white athletic tee', bottom: 'navy shorts' } },
      }],
    });
    store.applyStage1Delta(4, {
      events: [{
        id: 'e4', actors: ['C01'],
        wardrobePatch: { C01: { mode: 'replace_all', presetName: '睡衣', top: 'blue striped pajama shirt', bottom: 'blue striped pajama pants' } },
      }],
    });

    // 隔多套后切回 O01 校服，原装 100% 还原
    store.applyStage1Delta(10, {
      events: [{ id: 'e10', actors: ['C01'], wardrobePatch: { C01: { mode: 'use_preset', usePreset: 'O01' } } }],
    });
    expect(store.wardrobes.get('C01@W1')).toMatchObject({
      activePresetId: 'O01',
      outer: 'navy blue school blazer',
      top: 'white collared school shirt',
      bottom: 'gray plaid pleated skirt',
      accessory: 'red ribbon tie',
    });
  });

  it('[v3.4.0-R02] 闭合外套遮挡降级 PARTIAL 露领口，单件污损脱外套零传染内搭，独立配饰删围巾保留手套', () => {
    const store = new V3StoryStore();
    const d1 = store.applyStage1Delta(1, {
      world: { id: 'W1', name: '现代都市', era: 'modern' },
      identityUpdates: [{ id: 'C01', canonical: '林知夏', gender: 'girl' }],
      events: [{
        id: 'e1', actors: ['C01'],
        wardrobePatch: {
          C01: {
            mode: 'replace_all', presetName: '风衣常服',
            outer: 'light blue belted trench coat',
            top: 'white ribbed turtleneck sweater',
            bottom: 'charcoal pleated skirt',
            accessory: 'cream cashmere scarf, brown leather gloves',
            wear: { outerClosure: 'closed', outerPlacement: 'worn' },
            slotConditions: { outer: ['wet'] },
          },
        },
      }],
      shots: [{ id: 's1', eventId: 'e1', visible: ['C01'], pos: 'P1.1', shotSize: 'full body' }],
    });
    const frameClosed = composeFrameFromSnapshot(
      d1.shotSnapshots[0],
      { shotId: 's1', scene: ['street', 'full body'], actors: [{ ref: 'C01', motion: ['walking'] }] },
      { nlOn: false, lockedSize: null, resolveRef: d1.resolveRef, segmented: buildV3SegmentedStory([{ id: 'P1', sourceLine: 0, text: '测试' }]) },
    );
    expect(frameClosed.characters[0].tag).toContain('light blue belted trench coat');
    expect(frameClosed.characters[0].tag).toContain('white turtleneck collar');
    expect(frameClosed.characters[0].tag).not.toContain('white ribbed turtleneck sweater');
    expect(frameClosed.characters[0].tag).toContain('wet trench coat');

    // 脱掉淋湿外套并只摘围巾：内搭完全干爽无 wet，手套仍完好保留
    const { frame: frameIndoors } = composeOne(
      store,
      2,
      {
        events: [{
          id: 'e2', actors: ['C01'],
          wardrobePatch: { C01: { mode: 'patch', clearSlots: ['outer'], removeAccessory: ['scarf'] } },
        }],
        shots: [{ id: 's2', eventId: 'e2', visible: ['C01'], pos: 'P1.1', shotSize: 'upper body' }],
      },
      { scene: ['classroom', 'upper body'], actors: [{ ref: 'C01', motion: ['sitting'] }], nl: '', negative: [] },
    );
    const indoorsTag = frameIndoors.characters[0].tag;
    expect(indoorsTag).toContain('white ribbed turtleneck sweater');
    expect(indoorsTag).toContain('brown leather gloves');
    expect(indoorsTag).not.toContain('scarf');
    expect(indoorsTag).not.toContain('wet');
  });

  it('[v3.4.0-R03] 全通道冲突清洗拦截 Base.scene/Base.nl/actor.nl 违章衣服，背面视角剥离正面领结', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1', name: '现代校园', era: 'modern' },
      identityUpdates: [{ id: 'C01', canonical: '林知夏', gender: 'girl' }],
      events: [{
        id: 'e1', actors: ['C01'],
        wardrobePatch: {
          C01: {
            mode: 'replace_all', presetName: '校服',
            outer: 'navy blue school blazer', top: 'white collared shirt',
            bottom: 'gray pleated skirt', accessory: 'red ribbon tie, cream scarf',
          },
        },
      }],
    });
    const { frame } = composeOne(
      store,
      2,
      {
        events: [{ id: 'e2', actors: ['C01'] }],
        shots: [{ id: 's2', eventId: 'e2', visible: ['C01'], pos: 'P1.1', shotSize: 'full body' }],
      },
      {
        scene: ['school hallway', 'from behind', 'crimson dress', 'full body'],
        nl: 'A girl in a yellow sundress walks down the hallway.',
        actors: [{
          ref: 'C01',
          motion: ['walking away', 'green hoodie'],
          nl: 'She is wearing a red evening gown while walking.',
        }],
        negative: [],
      },
    );
    expect(frame.tag).not.toContain('crimson dress');
    expect(frame.nl).not.toContain('yellow sundress');
    expect(frame.characters[0].tag).not.toContain('green hoodie');
    expect(frame.characters[0].tag).not.toContain('red ribbon tie');
    expect(frame.characters[0].tag).toContain('cream scarf');
    expect(frame.characters[0].nl).not.toContain('red evening gown');
  });

  it('[v3.4.0-R04] 当楼原文显式睡衣外出豁免，隔楼无证据则公共场合恢复常服；observe 补全同步回写衣柜', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1', name: '现代校园', era: 'modern' },
      identityUpdates: [{ id: 'C01', canonical: '林知夏', gender: 'girl' }],
      events: [{
        id: 'e1', actors: ['C01'],
        wardrobePatch: {
          C01: {
            mode: 'replace_all', presetName: '日常装', occasion: 'daily', source: 'template',
            top: 'cream knit sweater', bottom: 'gray skirt',
          },
        },
      }],
    });
    // observe 补全裙子细节并同步回写 O01
    store.applyStage1Delta(2, {
      events: [{
        id: 'e2', actors: ['C01'],
        wardrobePatch: { C01: { mode: 'observe', source: 'explicit', bottom: 'white pearl-button pleated skirt' } },
      }],
    });
    expect(store.closets.get('C01@W1')?.[0].bottom).toBe('white pearl-button pleated skirt');

    // 当楼穿着睡衣下楼取快递 -> 街道场景豁免保留睡衣
    const { frame: pajamaDelivery } = composeOne(
      store,
      3,
      {
        events: [{
          id: 'e3', actors: ['C01'],
          wardrobePatch: { C01: { mode: 'replace_all', presetName: '睡衣', top: 'blue striped pajama shirt', bottom: 'blue striped pajama pants' } },
          evidence: '她穿着睡衣匆忙跑到楼下街道取外卖。',
        }],
        shots: [{ id: 's3', eventId: 'e3', visible: ['C01'], pos: 'P1.1', shotSize: 'full body' }],
      },
      { scene: ['street', 'outdoors', 'full body'], actors: [{ ref: 'C01', motion: ['holding bag'] }], nl: '', negative: [] },
    );
    expect(pajamaDelivery.characters[0].tag).toContain('blue striped pajama shirt');

    // 隔两楼在办公室且原文未提睡衣 -> 公共场合自动恢复含新补全白裙的常服
    const { frame: nextDayOffice } = composeOne(
      store,
      5,
      {
        events: [{ id: 'e5', actors: ['C01'], evidence: '第二天上午她在办公室整理文件。' }],
        shots: [{ id: 's5', eventId: 'e5', visible: ['C01'], pos: 'P1.1', shotSize: 'full body' }],
      },
      { scene: ['office', 'indoors', 'full body'], actors: [{ ref: 'C01', motion: ['standing'] }], nl: '', negative: [] },
    );
    expect(nextDayOffice.characters[0].tag).not.toContain('pajama');
    expect(nextDayOffice.characters[0].tag).toContain('white pearl-button pleated skirt');
  });

  it('[v3.4.0-R05] 多人同框仅一方背对镜头时逐角色独立判背影，不误删正面角色红领结；straight-on 不否决 from behind', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1', name: '现代校园', era: 'modern' },
      identityUpdates: [
        { id: 'C01', canonical: '林知夏', gender: 'girl' },
        { id: 'C02', canonical: '陆明远', gender: 'boy' },
      ],
      events: [{
        id: 'e1', actors: ['C01', 'C02'],
        wardrobePatch: {
          C01: {
            mode: 'replace_all', presetName: '校服',
            outer: 'navy blue fitted school blazer', top: 'white collared dress shirt',
            bottom: 'light gray plaid pleated mini skirt', accessory: 'bright red ribbon bow tie',
          },
          C02: {
            mode: 'replace_all', presetName: '常服',
            outer: 'charcoal minimalist zip jacket', top: 'white t-shirt', bottom: 'black trousers',
            accessory: 'striped navy necktie',
          },
        },
      }],
    });
    const { frame } = composeOne(
      store,
      2,
      {
        events: [{ id: 'e2', actors: ['C01', 'C02'] }],
        shots: [{ id: 's2', eventId: 'e2', visible: ['C01', 'C02'], pos: 'P1.1', shotSize: 'medium shot' }],
      },
      {
        scene: ['indoors', 'school hallway', 'marble staircase', 'three-quarter view', 'medium shot'],
        nl: '',
        actors: [
          { ref: 'C01', motion: ['walking down stairs', 'waving hand', 'happy smile', 'looking down at boy'] },
          { ref: 'C02', motion: ['standing', 'from behind three-quarter view', 'looking up at girl'] },
        ],
        negative: [],
      },
    );
    const girlTag = frame.characters.find(c => c.name === '林知夏')?.tag ?? '';
    const boyTag = frame.characters.find(c => c.name === '陆明远')?.tag ?? '';
    expect(girlTag).toContain('bright red ribbon bow tie');
    expect(boyTag).not.toContain('striped navy necktie');

    // 正后方平拍 (from behind, straight-on) 仍须准确识别为背影并剥离正面领结
    const { frame: backSolo } = composeOne(
      store,
      3,
      {
        events: [{ id: 'e3', actors: ['C01'] }],
        shots: [{ id: 's3', eventId: 'e3', visible: ['C01'], pos: 'P1.1', shotSize: 'full body' }],
      },
      {
        scene: ['outdoors', 'running track', 'from behind', 'straight-on', 'full body'],
        nl: '',
        actors: [{ ref: 'C01', motion: ['facing away', 'jogging'] }],
        negative: [],
      },
    );
    expect(backSolo.characters[0].tag).not.toContain('bright red ribbon bow tie');
  });
});

describe('v3.4.3 逐镜动作与衣橱隔离', () => {
  it('[v3.4.3-R01] 具体双手动作裁掉拥抱后，场景残词与动作提升都不能让它复活', () => {
    const { frame } = composeOne(new V3StoryStore(), 1, {
      world: { id: 'W1' },
      identityUpdates: [
        { id: 'C01', canonical: '甲', gender: 'girl' },
        { id: 'C02', canonical: '乙', gender: 'boy' },
      ],
      events: [{ id: 'e1', actors: ['C01', 'C02'] }],
      shots: [{ id: 's1', eventId: 'e1', visible: ['C01', 'C02'], pos: 'P1.1', shotSize: 'full body' }],
    }, {
      scene: ['hug', 'indoors'], actors: [
        { ref: 'C01', motion: ['source#hug', 'left hand on shoulder', 'right hand holding bag'] },
        { ref: 'C02', motion: ['target#hug'] },
      ],
    });
    expect([frame.tag, ...frame.characters.map(c => c.tag)].join()).not.toContain('hug');
    expect(frame.characters[0].tag).toContain('left hand on shoulder');
  });

  it('[v3.4.3-R02] 临时手套不随 observe 写入套装，百楼后仍能还原主衣与长描述中的动作', () => {
    const store = new V3StoryStore();
    const body = {
      hair: 'long silver hair, high ponytail', eyes: 'blue eyes, star-shaped pupils',
      body: 'young woman, fair skin, refined delicate oval face, balanced proportions, slender athletic build, defined cheekbones',
      extra: 'pearl earrings, gold hairpin, round glasses, silver necklace', source: 'explicit' as const,
    };
    store.applyStage1Delta(1, {
      world: { id: 'W1' },
      identityUpdates: [{ id: 'C01', canonical: '甲', gender: 'girl', body }],
      events: [
        { id: 'e1', wardrobePatch: { C01: { mode: 'replace_all', top: 'white blouse', bottom: 'blue skirt' } } },
        { id: 'e2', wardrobePatch: { C01: { addAccessory: ['winter gloves'] } } },
        { id: 'e3', wardrobePatch: { C01: { mode: 'observe', bottom: 'blue pleated skirt' } } },
      ],
    });
    const { frame } = composeOne(store, 105, {
      events: [{ id: 'e4', wardrobePatch: { C01: { mode: 'use_preset', usePreset: 'O01' } } }],
      shots: [{ id: 's1', eventId: 'e4', visible: ['C01'], pos: 'P1.1', shotSize: 'full body' }],
    }, { scene: ['forest'], actors: [{ ref: 'C01', motion: ['running', 'holding sword'] }] });
    expect(frame.tag).toContain('full body, running, holding sword, forest');
    expect(frame.characters[0].tag).toContain('star-shaped pupils, running, holding sword, white blouse, blue pleated skirt');
    expect(frame.characters[0].tag).not.toContain('gloves');
    expect(store.bodies.get('C01@W1')).toEqual(body);
  });
});

describe('v3.5.0 回归', () => {
  it('[v3.5.0-R01 → v3.5.2] 画外观察者旁观两人牵手互动，剥离互动 pov 上浮 holding hands 并保留两位完整角色', () => {
    const { frame } = composeOne(new V3StoryStore(), 1, {
      identityUpdates: [
        { id: 'C01', canonical: '沈宁', gender: 'girl' },
        { id: 'C02', canonical: '陈川', gender: 'boy' },
        { id: 'C03', canonical: '苏青', gender: 'girl', aliases: ['我'] },
      ],
      events: [{ id: 'e', actors: ['C01', 'C02', 'C03'] }],
      shots: [{ id: 's', eventId: 'e', camera: 'pov', viewer: '我', visible: ['C01', 'C02'] }],
    }, { scene: ['dynamic angle', 'from side'], actors: [
      { ref: 'C01', motion: ['source#holding hands'] }, { ref: 'C02', motion: ['target#holding hands', 'profile'] },
    ] });
    expect(frame.tag).not.toMatch(/\bpov\b/);
    expect(frame.tag).toContain('holding hands');
    expect(frame.tag).toContain('from side');
    expect(frame.tag).not.toContain('dynamic angle');
    expect(frame.characters[1].tag).toBe('boy, target#holding hands, profile');
  });
  it('[v3.5.0-R02] 风吹和发饰不能解开发髻，湿发不延长及肩卷发', () => {
    const hair = 'black hair, medium wavy hair, high bun';
    const { frame } = composeOne(new V3StoryStore(), 1, {
      identityUpdates: [{ id: 'C01', canonical: '苏青', gender: 'girl', body: { hair, extra: 'gold hairpin' } }],
      events: [{ id: 'e' }], shots: [{ id: 's', eventId: 'e', visible: ['C01'] }],
    }, { scene: ['rain'], actors: [{ ref: 'C01', motion: [
      'flowing hair', 'hairpin', 'messy hair', 'wet hair plastered to face and shoulders', 'motion blur',
    ] }] });
    expect(frame.characters[0].tag).toContain('black hair, medium wavy hair, medium hair, high bun, gold hairpin');
    expect(frame.characters[0].tag).toContain('slightly tousled strands, damp strands against cheeks');
    expect(frame.characters[0].tag).not.toMatch(/motion blur|messy hair|shoulders/);
  });
});

describe('v3.5.2 机位决策树与动物眼型防幻觉回归', () => {
  it('[v3.5.2-R01] 监控/隔窗暗中偷看单女剥离互动 pov 且无察觉不直视镜头', () => {
    const { frame } = composeOne(new V3StoryStore(), 1, {
      identityUpdates: [
        { id: 'C01', canonical: '我', gender: 'boy' },
        { id: 'C02', canonical: '林雪', gender: 'girl', body: { hair: 'black hair, long hair', eyes: 'brown eyes', body: 'young woman, fair skin', extra: 'pearl hairpin' } },
      ],
      events: [{ id: 'e', actors: ['C01', 'C02'] }],
      shots: [{ id: 's', eventId: 'e', camera: 'pov', viewer: 'C01', visible: ['C02'], shotSize: 'cowboy shot' }],
    }, {
      scene: ['cowboy shot', 'from above', 'high angle', 'security camera view', 'bedroom'],
      nl: 'Viewed from a high bedroom security camera at night, she sits on bed scrolling her phone.',
      actors: [{ ref: 'C02', motion: ['sitting on bed', 'holding phone', 'looking at viewer'] }],
    });
    expect(frame.tag).not.toMatch(/\bpov\b/);
    expect(frame.tag).toContain('security camera view');
    expect(frame.characters[0].tag).not.toContain('looking at viewer');
  });

  it('[v3.5.2-R02] 两人独处散步半步回眸 POV 与前置自拍 POV 均完整保留 pov', () => {
    const { frame: walk } = composeOne(new V3StoryStore(), 1, {
      identityUpdates: [
        { id: 'C01', canonical: '我', gender: 'boy' },
        { id: 'C02', canonical: '林雪', gender: 'girl', body: { hair: 'black hair, high ponytail', eyes: 'brown eyes', body: 'young woman, fair skin', extra: 'red ribbon' } },
      ],
      events: [{ id: 'e', actors: ['C01', 'C02'] }],
      shots: [{ id: 's', eventId: 'e', camera: 'pov', viewer: 'C01', visible: ['C02'], shotSize: 'cowboy shot' }],
    }, {
      scene: ['from behind', 'looking back', 'walking', 'cowboy shot', 'outdoors', 'sidewalk'],
      nl: 'Walking half a step behind her along the sidewalk, she glances back over her shoulder smiling.',
      actors: [{ ref: 'C02', motion: ['walking', 'looking back', 'smile', 'looking at viewer'] }],
    });
    expect(walk.tag).toContain('1girl, solo, pov');
    expect(walk.tag).toContain('from behind, looking back');

    const { frame: selfie } = composeOne(new V3StoryStore(), 1, {
      identityUpdates: [
        { id: 'C02', canonical: '林雪', gender: 'girl', body: { hair: 'blonde hair, short bob', eyes: 'green eyes', body: 'young woman, fair skin', extra: 'hair clip' } },
      ],
      events: [{ id: 'e', actors: ['C02'] }],
      shots: [{ id: 's', eventId: 'e', camera: 'pov', visible: ['C02'], shotSize: 'upper body' }],
    }, {
      scene: ['selfie', 'slight high angle', 'foreshortening', 'upper body', 'beach'],
      nl: 'Front-camera selfie perspective from slightly above as she smiles brightly into the lens.',
      actors: [{ ref: 'C02', motion: ['one arm extended toward viewer', 'hand out of frame', 'smile', 'looking at viewer'] }],
    });
    expect(selfie.tag).toContain('1girl, solo, pov');
    expect(selfie.tag).toContain('selfie');
  });

  it('[v3.5.2-R03] 现代角色旧档 upturned fox eyes 自动柔化为 upturned sharp eyes 防幻觉狐耳', () => {
    const { frame } = composeOne(new V3StoryStore(), 1, {
      identityUpdates: [
        { id: 'C02', canonical: '苏晴', gender: 'girl', body: { hair: 'dark brown hair, long straight hair', eyes: 'warm amber eyes, tsurime, upturned fox eyes, glossy pupils', body: 'young woman, fair skin', extra: 'pearl stud earrings' } },
      ],
      events: [{ id: 'e', actors: ['C02'] }],
      shots: [{ id: 's', eventId: 'e', camera: 'pov', visible: ['C02'], shotSize: 'upper body' }],
    }, {
      scene: ['upper body', 'classroom'],
      actors: [{ ref: 'C02', motion: ['sitting', 'gentle smile', 'looking at viewer'] }],
    });
    expect(frame.characters[0].tag).toContain('tsurime, upturned sharp eyes');
    expect(frame.characters[0].tag).not.toContain('fox eyes');
  });
});

describe('v3.5.3 工程评审回归', () => {
  it('无 viewerId 的远景保留路人，带中文旧档外貌只输出可渲染片段', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1' },
      identityUpdates: [
        { id: 'C01', canonical: '林雪', gender: 'girl', body: {
          hair: 'black hair', eyes: 'brown eyes', body: 'fair skin', extra: 'pearl hairpin', source: 'explicit',
        } },
        { id: 'C02', canonical: '陈川', gender: 'boy' },
      ],
    });
    store.bodies.get('C01@W1')!.eyes = 'brown eyes, 杏眼, green eyes 绿色';
    const { frame } = composeOne(V3StoryStore.fromSnapshot(store.toSnapshot()), 2, {
      identityUpdates: [{ id: 'C01', canonical: '林雪', body: { eyes: 'almond eyes', source: 'inferred' } }],
      events: [{ id: 'e', actors: ['C01', 'C02'] }],
      shots: [{ id: 's', eventId: 'e', camera: 'pov', visible: ['C01', 'C02'], shotSize: 'full body' }],
    }, {
      scene: ['pov', 'distant view', 'from side'],
      actors: [{ ref: 'C01', motion: ['walking'] }, { ref: 'C02', motion: ['walking'] }],
    });
    expect(frame.tag.split(', ')).toEqual(expect.arrayContaining(['walking', 'distant view', 'from side']));
    expect(frame.tag.split(', ')).not.toContain('pov');
    expect(frame.characters.map(c => c.name)).toEqual(['林雪', '陈川']);
    expect(frame.characters[0].tag).toContain('brown eyes, almond eyes');
    expect(frame.characters[0].tag).not.toMatch(/green eyes|[\u4e00-\u9fff]/);
    expect(frame.characters[1].tag).not.toContain('head out of frame');
  });
});

it('preserves cast, fixed hair and wardrobe across a same-era world name edit', () => {
  const store = new V3StoryStore();
  const world = { id: 'W1', name: '现代都市与校园', era: 'modern' };
  store.applyStage1Delta(1, {
    world,
    identityUpdates: [
      { id: 'C01', canonical: '林清', gender: 'girl', body: { hair: 'espresso brown hair, collarbone-length hair, flipped ends', source: 'inferred' } },
      { id: 'C02', canonical: '陈岚', gender: 'girl', body: { hair: 'black hair, chin-length hair', source: 'inferred' } },
    ],
    events: [{ id: 'e', wardrobePatch: { C01: { dress: 'blue dress' }, C02: { top: 'red blouse' } } }],
  });

  const { frame, delta } = composeOne(store, 2, {
    world: { ...world, name: '现代都市与社区' },
    events: [{ id: 'e' }],
    shots: [{ id: 's', eventId: 'e', visible: ['C01', 'C02'], shotSize: 'upper body' }],
  }, {
    scene: ['indoors'],
    actors: [{ ref: 'C01', motion: ['sitting', 'ponytail'] }, { ref: 'C02', motion: ['sitting', 'talking'] }],
  });

  expect(delta.worldId).toBe('W1');
  expect(frame.tag).toContain('2girls, upper body');
  expect(frame.characters[0].tag).toContain('collarbone-length hair, medium hair, ponytail');
  expect(frame.characters[0].tag).not.toContain('flipped ends');
  expect(frame.characters[0].tag).toContain('blue short-sleeved knee-length dress');
  expect(frame.characters[0].tag).toContain('on left');
  expect(frame.characters[1].tag).toContain('chin-length hair, short hair');
  expect(frame.characters[1].tag).toContain('red blouse');
  expect(frame.characters[1].tag).toContain('on right');
});
