import { describe, expect, it } from 'vitest';
import {
  diagnoseSnapshotIntegrity, BBI_V3_STATE_EXTRA_KEY, buildStage2Payload, cleanBodyFragments, isGenericGarment, isSpecialSceneGarment, makeV3FloorStateExtra, mergeWardrobe,
  isKinshipClonePhrase, isTransientMark, readV3FloorState, readV3StoreBeforeFloor, V3StoryStore,
} from './storyStore';
import type { IdentityUpdateInput, Stage1EventInput, Stage1ShotInput, WorldRecord } from './types';
import { buildV3SegmentedStory } from './segmenter';

const town = { id: 'W4', name: '银松城异世界', era: 'medieval_fantasy' };
const academy = { id: 'W5', name: '海港学院', era: town.era };
const hero: IdentityUpdateInput = { id: 'C77', canonical: '小青', aliases: ['主角'], gender: 'girl' };
const actor: IdentityUpdateInput = { id: 'C01', canonical: '柳飞雪', gender: 'girl' };
const look = (hair: string) => ({ hair, source: 'explicit' as const });
function shot(id: string, eventId: string, visible = ['C77']): Stage1ShotInput {
  return { id, eventId, visible, size: 'landscape', action: '挥手' };
}
function setup(person = hero) {
  const store = new V3StoryStore();
  store.applyStage1Delta(1, {
    world: town,
    identityUpdates: [{ ...person, body: look('黑发') }, { ...actor, body: look('红发') }],
    events: [{ id: 'E1', actors: ['C77', 'C01'], wardrobePatch: {
      C77: { outer: '雨衣', state: ['沾泥'] }, C01: { top: '衬衣' },
    } }],
    sceneEnd: { location: '门口' },
  });
  return store;
}

it('双棒 payload 可读旧发型和本句景别，持久外貌和 ShotSnapshot 不写回', () => {
  const store = new V3StoryStore();
  const { shotSnapshots: [frame] } = store.applyStage1Delta(1, {
    world: town,
    identityUpdates: [{ ...hero, body: look('black hair, crown braid') }],
    events: [{ id: 'E1', actors: ['C77'] }],
    shots: [{ ...shot('s', 'E1'), pos: 'P1.1', shotSize: 'portrait' }],
  });
  const snapshotBefore = structuredClone(frame);
  const storeBefore = store.toSnapshot();
  const segmented = buildV3SegmentedStory([{ id: 'P1', text: '她检查脚踝。', sourceLine: 0 }]);
  const payload = buildStage2Payload(frame, segmented);
  expect(payload.shotSize).toBe('full body');
  expect(payload.characters[0].fixedLook).toContain('black hair, crown braid, long hair');
  expect(buildStage2Payload(frame, segmented)).toEqual(payload);
  expect(frame).toEqual(snapshotBefore);
  expect(store.toSnapshot()).toEqual(storeBefore);
});

describe('世界与人物归并', () => {
  it('F07 田曦薇和田曦绾共享田学姐，镜头、外貌与持久 ID 始终独立', () => {
    const store = new V3StoryStore();
    const { resolveRef, shotSnapshots } = store.applyStage1Delta(7, {
      identityUpdates: [
        { id: 'C07', canonical: '田曦薇', aliases: ['曦薇', '妹妹', '田学姐'], gender: 'girl', body: look('high ponytail') },
        { id: 'C08', canonical: '田曦绾', aliases: ['曦绾', '姐姐', '田学姐'], gender: 'girl', body: look('hair bun') },
      ],
      events: [{ id: 'e', wardrobePatch: { 妹妹: { top: 'white shirt' }, 姐姐: { top: 'blue shirt' } } }],
      shots: [shot('s', 'e', ['C07', 'C08'])],
    });
    expect(shotSnapshots[0].characters).toMatchObject([
      { id: 'C07', canonical: '田曦薇', body: { hair: 'high ponytail' }, wardrobe: { top: 'white shirt' } },
      { id: 'C08', canonical: '田曦绾', body: { hair: 'hair bun' }, wardrobe: { top: 'blue shirt' } },
    ]);
    expect(['曦薇', '曦绾', '田学姐'].map(resolveRef)).toEqual(['C07', 'C08', '田学姐']);
    const saved = store.clone();
    expect([...saved.identities.keys()]).toEqual(['C07', 'C08']);
    expect(saved.buildStage1Memory(undefined, '田学姐来了')).not.toMatch(/田曦薇|田曦绾/);
    expect(saved.applyStage1Delta(8, {}).resolveRef('田曦绾')).toBe('C08');
  });

  it('共享称谓只供无歧义检索，跨楼即使真名仅差一字也不能凭称谓归并', () => {
    for (const alias of ['妹妹', '学姐', '同事', '主角', '管家', '前女友', '田学姐', '李老师', '王小姐', '张队长', '林警官', '徐哥']) {
      const store = new V3StoryStore();
      const first = store.applyStage1Delta(1, { identityUpdates: [{ id: 'C01', canonical: '田曦薇', aliases: [alias] }] });
      expect(first.resolveRef(alias)).toBe('C01');
      const second = store.applyStage1Delta(2, { identityUpdates: [{ id: 'C02', canonical: '田曦绾', aliases: [alias] }] });
      expect(second.resolveRef(alias), alias).toBe(alias);
      expect(store.identities.size).toBe(2);
    }
  });

  it('同批不同 ID 即使命中对方专属别名、简称或错字也禁止合并，重映射后仍然生效', () => {
    for (const name of ['雅娜', '耶娜', '申雅那']) {
      const store = setup();
      const { resolveRef } = store.applyStage1Delta(2, { identityUpdates: [
        { id: 'C01', canonical: '申雅娜', aliases: ['耶娜'] },
        { id: 'C02', canonical: name, aliases: ['申雅娜'] },
      ] });
      expect(['C01', 'C02', '申雅娜', name].map(resolveRef)).toEqual(['C03', 'C02', 'C03', 'C02']);
      expect(store.identities.get('C02')?.canonical).toBe(name);
    }
  });

  it('两个不同真名不能仅凭同一个昵称归并，ID 单独更新也不被称呼带偏', () => {
    const store = setup();
    store.applyStage1Delta(2, { identityUpdates: [
      { id: 'C02', canonical: '江明月', aliases: ['小白'] },
      { id: 'C03', canonical: '陆晴川', aliases: ['小白'] },
      { id: 'C01', aliases: ['主角'], notes: '新备注' },
    ] });
    expect(store.identities.get('C03')?.canonical).toBe('陆晴川');
    expect(store.identities.get('C01')?.notes).toBe('新备注');
  });

  it('原名后登记时仍保留原 ID，两个同简称的全名不会互相覆盖', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, { identityUpdates: [{ id: 'C01', canonical: '申雅娜', aliases: ['耶娜'] }] });
    const { resolveRef } = store.applyStage1Delta(2, { identityUpdates: [
      { id: 'C02', canonical: '耶娜' }, { id: 'C01', canonical: '申雅娜' },
    ] });
    expect(['C01', 'C02', '耶娜'].map(resolveRef)).toEqual(['C01', 'C02', 'C02']);
    const next = store.applyStage1Delta(3, { identityUpdates: [{ id: 'C03', canonical: '李雅娜' }] });
    expect(['申雅娜', '李雅娜', '雅娜'].map(next.resolveRef)).toEqual(['C01', 'C03', '雅娜']);
  });

  it.each([
    ['申雅娜', ['耶娜'], ['雅娜', '耶娜']],
    ['魏知惠', ['魏芷慧', '魏志荷'], ['魏芷慧', '魏志荷']],
    ['露易丝·克莱因', [], ['露易丝']],
    ['甘书允', ['甘管家'], ['甘管家']],
  ] as const)('跨楼保留 %s 的专属别名与简称', (canonical, aliases, names) => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, { identityUpdates: [{ id: 'C01', canonical, aliases: [...aliases] }] });
    for (const [i, name] of names.entries()) {
      const { resolveRef } = store.applyStage1Delta(i + 2, { identityUpdates: [{ id: 'C99', canonical: name }] });
      expect(resolveRef('C99')).toBe('C01');
    }
    expect(store.identities.size).toBe(1);
    expect(store.identities.get('C01')?.canonical).toBe(canonical);
  });

  it('先有简称后有全名可升级，跨楼同 ID 单字笔误保留原全名', () => {
    const store = new V3StoryStore();
    for (const [i, canonical] of ['雅娜', '申雅娜', '申雅那'].entries()) {
      store.applyStage1Delta(i + 1, { identityUpdates: [{ id: 'C01', canonical }] });
    }
    expect(store.identities.size).toBe(1);
    expect(store.identities.get('C01')).toMatchObject({ canonical: '申雅娜', aliases: ['雅娜', '申雅那'] });
  });

  it('相似世界重定向所有引用，保留原名和外貌，原始 C01 配角也参与匹配', () => {
    const store = setup();
    const { worldId } = store.applyStage1Delta(2, {
      world: { ...town, name: '银 松 城（世界）', id: 'W7' },
      identityUpdates: [{ id: 'C77', worldId: 'W7', body: { eyes: '蓝眸' } }],
      events: [{ id: 'e', world: 'W7', actors: ['C77'] }],
    });
    expect(worldId).toBe('W4');
    expect(store.worlds.get('W4')?.name).toBe(town.name);
    expect(store.bodies.get('C77@W4')).toMatchObject({ hair: '黑发', eyes: '蓝眸', source: 'explicit' });
    const result = store.applyStage1Delta(3, {
      world: { ...town, id: 'W8', name: '新的城镇名' },
      identityUpdates: [{ id: 'C99', canonical: '飞雪' }],
      events: [{ id: 'e', world: 'W8', actors: ['C77', 'C99'] }],
      shots: [shot('S', 'e', ['C99', '柳飞雪'])],
    });
    expect(result.worldId).toBe('W4');
    expect(result.shotSnapshots[0].characters).toMatchObject([{ id: 'C01', wardrobe: { top: '衬衣' } }]);
    expect(store.worlds.size).toBe(1);
  });
  it.each(['我', '主角', '主人公', 'User', '冒险家', '小青（主角）'])('排除主角标识 %s，不凭同年代、同 ID 合并背景', alias => {
    const store = setup({ ...hero, aliases: [alias] });
    const { worldId, shotSnapshots } = store.applyStage1Delta(2, {
      world: { ...academy, id: 'W4' },
      events: [{ id: 'e', world: 'W4', actors: ['C77'] }], shots: [shot('s', 'e')],
    }, { protagonistName: '冒险家' });
    expect(worldId).not.toBe('W4');
    expect(store.worlds.get(worldId)?.name).toBe(academy.name);
    expect(shotSnapshots[0].characters[0]).toMatchObject({ wardrobe: null, body: look('黑发') });
    expect(store.bodies.has('C77@' + worldId)).toBe(false);
    expect(store.worlds.get('W4')?.name).toBe(town.name);
  });
  it('无世界名称时不因上楼惯性覆盖不同年代的世界', () => {
    const store = setup();
    const { worldId } = store.applyStage1Delta(2, { world: { era: 'modern' } });
    expect(worldId).not.toBe('W4');
    expect(store.worlds.get('W4')?.era).toBe(town.era);
  });
  it('跨界衣橱与身体记录去重识别常驻人物，单界两种记录仍参与重合判定', () => {
    const store = setup({ ...hero, aliases: [] });
    store.applyStage1Delta(2, { world: { id: 'W6', era: 'modern' },
      events: [{ id: 'e', wardrobePatch: { C77: { outer: '外套' } } }] });
    const visit = (id: string, actors: string[]) => store.applyStage1Delta(3, {
      world: { ...academy, id, name: '背景' + id }, events: [{ id: 'e', actors }],
    }).worldId;
    expect(visit('W7', ['小青'])).toBe('W7');
    expect(visit('W8', ['小青', '飞雪'])).toBe('W4');
  });
  it('多界配角、跨年代、仅梦境重叠和低于阈值时均不猜测', () => {
    const store = setup();
    store.applyStage1Delta(2, { world: academy, identityUpdates: [{ canonical: '小秋', id: 'C08', body: look('银发') }] });
    const visit = (world: Partial<WorldRecord>, actors: string[]) => store.applyStage1Delta(3, {
      world, events: [{ id: 'd', timeline: 'dream', actors: ['C01'] }, { id: 'e', actors }],
    }).worldId;
    expect(visit({ id: 'W6', era: 'modern' }, ['C01'])).toBe('W6');
    expect(visit({ id: 'W7', era: town.era }, ['C01', 'C08'])).toBe('W7');
    expect(visit({ id: 'W8', era: town.era }, ['C77'])).toBe('W8');
    expect(visit({ id: 'W9', era: town.era }, ['C01', 'C02'])).toBe('W9');
  });
  it('角色 ID 冲突时重定向，避开预留 ID，译名、简称与全名可复用', () => {
    const store = setup();
    const { resolveRef } = store.applyStage1Delta(2, { identityUpdates: [
      { id: 'C01', canonical: '艾米·李', aliases: ['艾美'] }, { id: 'C02', canonical: '林夕' },
    ], events: [{ id: 'e', wardrobePatch: { C01: { top: '大衣' } } }] });
    expect(['C01', '艾米·李', '艾美', '飞雪', '未知'].map(resolveRef)).toEqual(['C03', 'C03', 'C03', 'C01', '未知']);
    expect(store.identities.get('C03')?.canonical).toBe('艾米·李');
    expect(store.wardrobes.get('C03@W4')?.top).toBe('大衣');
    expect(store.wardrobes.get('C01@W4')?.top).toBe('衬衣');
    store.applyStage1Delta(3, { identityUpdates: [{ canonical: '艾米' }, { canonical: '艾美' }] });
    expect(store.identities.size).toBe(4);
  });
});

describe('逐事件状态与镜头', () => {
  it('初次登记仅有占位或内部引用时不创建空衣橱，明确脱衣仍保留空档', () => {
    const store = new V3StoryStore();
    const { shotSnapshots } = store.applyStage1Delta(1, {
      identityUpdates: [hero],
      events: [
        { id: 'a', wardrobePatch: { C77: { top: 'none', bottom: 'same as C08', state: ['null'] } } },
        { id: 'b', wardrobePatch: { C77: { mode: 'undress_all' } } },
      ],
      shots: [shot('s1', 'a'), shot('s2', 'b')],
    });
    expect(shotSnapshots[0].characters[0].wardrobe).toBeNull();
    expect(shotSnapshots[1].characters[0].wardrobe).toMatchObject({ top: '', bottom: '', state: [] });
    const snap = store.toSnapshot();
    snap.wardrobes[0][1].top = 'N/A';
    expect(V3StoryStore.fromSnapshot(snap).wardrobes.size).toBe(0);
  });

  it('外貌、衣物和状态按片段忽略空占位及内部引用，不覆盖原有细节', () => {
    const store = setup();
    const placeholders = 'NoNe, n/A, NA, null, nil, empty, unknown, nothing, 无, 没有, 暂无';
    const { shotSnapshots } = store.applyStage1Delta(3, {
      identityUpdates: [{ id: 'C77', body: { source: 'explicit', hair: 'none', eyes: 'blue eyes, same as C06',
        extra: placeholders + ', identical twin features to C08, glasses' } }],
      events: [{ id: 'e', bodyPatch: { C77: { body: 'tall; from W1' } }, wardrobePatch: {
        C77: { outer: 'n/a', top: 'navy shirt，same as c08', bottom: 'W12 uniform',
          state: [placeholders, 'empty hands, C08 twin, bandaged arm'] },
      } }], shots: [shot('s', 'e')],
    });
    expect(store.bodies.get('C77@W4')).toMatchObject({ hair: '黑发', eyes: 'blue eyes', extra: 'glasses', body: 'tall' });
    expect(store.wardrobes.get('C77@W4')).toMatchObject({
      outer: '雨衣', top: 'navy shirt', bottom: '', state: ['empty hands', 'bandaged arm'],
    });
    expect(buildStage2Payload(shotSnapshots[0]).characters[0]).toMatchObject({
      fixedLook: '黑发, blue eyes, tall, glasses', currentOutfit: '雨衣, navy shirt', currentState: ['empty hands', 'bandaged arm'],
    });
  });

  it('旧存档里的占位和内部引用不再污染记忆、镜头或阻挡推断补空', () => {
    const snap = setup().toSnapshot();
    snap.bodies[0][1].extra = 'identical twin features to C08, NONE';
    snap.wardrobes[0][1].top = 'N/A, same as C06, navy shirt';
    snap.wardrobes[0][1].state = ['unknown', 'W1', 'bandaged arm'];
    const restored = V3StoryStore.fromSnapshot(snap);
    expect(restored.buildStage1Memory(town, '小青')).not.toMatch(/NONE|N\/A|unknown|C08|C06|W1/);
    const { shotSnapshots } = restored.applyStage1Delta(2, {
      events: [{ id: 'e', bodyPatch: { C77: { extra: 'glasses' } } }], shots: [shot('s', 'e')],
    });
    expect(shotSnapshots[0].characters[0]).toMatchObject({
      body: { extra: 'glasses' }, wardrobe: { top: 'navy shirt', state: ['bandaged arm'] },
    });
    expect(snap.bodies[0][1].extra).toContain('C08');
  });

  it('F03 → F05 临时状态只保留本楼及下一楼，单改服装和空占位不会续期', () => {
    const store = setup();
    const state = ['scuffed dusty clothes', 'bruised face', 'sweating', 'wet_hair', 'bandaged arm', 'rolled sleeves'];
    store.applyStage1Delta(3, { events: [{ id: 'e', wardrobePatch: { C77: { top: 'white shirt', state } } }] });
    for (const floor of [3, 4]) {
      expect(store.buildStage1Memory(town, '小青', floor)).toContain('bruised face');
      const { shotSnapshots } = store.applyStage1Delta(floor, {
        events: [{ id: 'e', wardrobePatch: { C77: { accessory: 'red bow', state: ['none'] } } }], shots: [shot('s', 'e')],
      });
      expect(shotSnapshots[0].characters[0].wardrobe?.state).toEqual(state);
    }
    const next = V3StoryStore.fromSnapshot(store.toSnapshot());
    const memory = next.buildStage1Memory(town, '小青', 5);
    expect(memory).not.toMatch(/dusty|bruised|sweating|wet|bandaged arm/);
    expect(memory).toContain('rolled sleeves');
    const { shotSnapshots } = next.applyStage1Delta(5, { events: [{ id: 'e' }], shots: [shot('s', 'e')] });
    expect(shotSnapshots[0].characters[0].wardrobe).toMatchObject({
      outer: '雨衣', top: 'white shirt', accessory: 'red bow', state: ['rolled sleeves'],
    });
    expect(next.buildStage1Memory(town, '小青')).not.toContain('bruised face');
  });

  it('F09 → F11 衣物主体不随状态失效，同楼重新声明的状态从对应事件起生效', () => {
    const store = setup();
    const clothes = { outer: 'casual jacket', dress: 'red dress', top: 'dusty pink shirt', bottom: 'torn jeans',
      legwear: 'white socks', footwear: 'muddy boots', innerwear: 'undershirt', accessory: 'hair bow' };
    const state = ['dusty shirt', 'torn skirt covered by casual jacket', 'crying', 'tears', 'tearing', 'bleeding',
      'sweat', 'flushed', 'frightened', 'pale', 'anxious', 'muddy', 'dirty', 'messy', 'disheveled', 'embarrassed',
      'shy', 'angry', 'shocked'];
    store.applyStage1Delta(9, { events: [{ id: 'stairs', wardrobePatch: { C77: { ...clothes, state } } }] });
    const { shotSnapshots } = store.applyStage1Delta(11, {
      events: [{ id: 'a', wardrobePatch: { C77: { top: clothes.top } } }, { id: 'b', wardrobePatch: { C77: { state: ['crying', 'tears'] } } }],
      shots: [shot('s1', 'a'), shot('s2', 'b')],
    });
    const anchoredClothes = { ...clothes, dress: 'red laced-bodice long dress' };
    expect(shotSnapshots[0].characters[0].wardrobe).toMatchObject({ ...anchoredClothes, state: [] });
    expect(shotSnapshots[1].characters[0].wardrobe).toMatchObject({ ...anchoredClothes, state: ['tears'] });
    expect(store.buildStage1Memory(town, '小青', 12)).toContain('tears');
    expect(store.buildStage1Memory(town, '小青', 12)).not.toContain('crying');
    expect(store.buildStage1Memory(town, '小青', 13)).not.toMatch(/crying|tears/);
  });

  it('跨世界按事件推进，按原镜头顺序返回独立快照，第二棒只投影可见信息', () => {
    const store = setup();
    const { shotSnapshots } = store.applyStage1Delta(2, {
      world: academy,
      events: [
        { id: 'a', world: 'W4', pos: 'P1.1', evidence: '原文' },
        { id: 'b', world: 'W5', wardrobePatch: { C77: { dress: '校服' } } },
        { id: 'c', world: 'W4', wardrobePatch: { C77: { mode: 'undress_all' } } },
      ],
      shots: [shot('3', 'c'), shot('1', 'a'), shot('2', 'b'), shot('4', 'a')],
    });
    expect(shotSnapshots.map(s => s.shotId)).toEqual(['3', '1', '2', '4']);
    expect(shotSnapshots.map(s => s.worldId)).toEqual(['W4', 'W4', 'W5', 'W4']);
    const payload = buildStage2Payload(shotSnapshots);
    expect(payload.map(s => s.characters[0].currentOutfit)).toEqual(['', '雨衣', '校服', '雨衣']);
    expect(payload[1]).toEqual(buildStage2Payload(shotSnapshots[1]));
    expect(payload[1]).toMatchObject({ size: 'landscape', pos: 'P1.1', evidence: '原文' });
    expect(payload[1].characters).toEqual([
      { canonical: '小青', gender: 'girl', fixedLook: '黑发', currentOutfit: '雨衣', currentState: ['沾泥'] },
    ]);
    expect(payload[1]).not.toHaveProperty('eventId');
    shotSnapshots[1].characters[0].wardrobe!.state.length = 0;
    expect(shotSnapshots[3].characters[0].wardrobe?.state).toEqual(['沾泥']);
    expect(store.wardrobes.get('C77@W5')?.dress).toBe('校服');
  });
  it.each(['memory', 'dream', 'video', 'hypothetical'])('%s 不更新五层永久状态', timeline => {
    const store = setup();
    const before = store.toSnapshot();
    const { shotSnapshots, bodyUpdates } = store.applyStage1Delta(2, {
      world: academy,
      identityUpdates: [{ id: 'C10', canonical: '旅客', body: look('紫发') }],
      events: [{ id: 'd', timeline, wardrobePatch: { C10: { dress: '长裙' } } }],
      sceneEnd: { location: '外星' }, shots: [shot('s', 'd', ['C10'])],
    });
    expect(shotSnapshots[0].characters[0]).toMatchObject({ body: { hair: '紫发' }, wardrobe: { dress: '长裙' } });
    expect(bodyUpdates).toEqual([]);
    expect(store.toSnapshot()).toEqual(before);
  });
  it('混合时间线未标注外貌归梦境，明确事件生效后推断不覆盖外貌', () => {
    const store = setup();
    const events: Stage1EventInput[] = [
      { id: 'a' }, { id: 'b', timeline: 'dream', wardrobePatch: { C77: { mode: 'undress_all' } } },
      { id: 'c', bodyPatch: { C77: { hair: '推断发色', extra: '耳饰' }, C01: { ...look('蓝发'), timeline: 'dream' } } },
    ];
    const { shotSnapshots } = store.applyStage1Delta(2, {
      events, identityUpdates: [{ ...hero, body: look('银发') }, { id: 'C77', body: look('金发'), eventId: 'c' }],
      shots: events.map(e => shot(e.id, e.id)),
    });
    expect(shotSnapshots.map(s => s.characters[0].body?.hair)).toEqual(['黑发', '银发', '金发']);
    expect(shotSnapshots.map(s => s.characters[0].wardrobe?.outer)).toEqual(['雨衣', '', '雨衣']);
    expect(store.bodies.get('C77@W4')?.extra).toBe('耳饰');
    expect(store.bodies.get('C01@W4')?.hair).toBe('红发');
  });
  it('0 图仍推进；错误引用直接拒绝', () => {
    const store = setup();
    expect(store.lastScene.location).toBe('门口');
    expect(() => store.applyStage1Delta(2, { shots: [shot('s', 'x')] })).toThrow();
    expect(() => store.applyStage1Delta(2, { events: [{ id: 'e' }, { id: 'e' }] })).toThrow();
  });
});

describe('空泛服装占位词', () => {
  it('识别中英文泛称、未定下装与多个泛称组成的槽位', () => {
    for (const value of [
      '现代日常便服上衣', '现代日常长裤', '现代校园便服上衣', '现代日常短裙或裤装', '现代日常休闲上衣',
      '日常便服', '普通衣服', '便服', 'modern casual top', 'modern casual pants', 'casual shirt',
      'casual clothes', 'everyday outfit', 'casual outfit', 'everyday clothes', 'casual everyday top',
      'modern casual campus top', ' MODERN_casual-shirt ', '普通上衣，casual top',
    ]) expect(isGenericGarment(value), value).toBe(true);
  });

  it('颜色、明确款式、面料及未知修饰一律保留，空串不算服装', () => {
    for (const value of [
      '', '  ', '浅蓝色贴身连衣裙', '深色长裤', '浅色便服', '现代日常短裙', '短裙', '高端奢侈品衬衫',
      '睡衣', '道服', '警服', '校服', '制服', '西装', '针织衫', '毛衣', '冲锋衣', '登山服', '运动装',
      '风衣', '牛仔长裤', '丝绸上衣', '汉服', '铠甲', '长袍', '百褶裙', '铅笔裙', '夹克', '刺绣上衣',
      'cream knit sweater', 'olive windbreaker', 'casual dress', 'pajamas', 'dobok', 'uniform', 'suit',
      'sweater', 'knit top', 'hoodie', 'jeans', 'hanfu', 'armor', 'robe', 'pleated skirt', 'blouse',
      'cardigan', 'coat', 'casual shirt, linen', 'modern casual top, navy', 'modern casual striped top',
      ...'黑 白 红 蓝 绿 黄 粉 灰 棕 米 卡其 藏青'.split(' ').map(color => color + '色休闲上衣'),
      ...'black white blue cream olive navy grey beige pink red green brown dark light'.split(' ').map(color => color + ' pants'),
    ]) expect(isGenericGarment(value), value).toBe(false);
  });
});

describe('衣橱增量', () => {
  const base = mergeWardrobe(undefined, { outer: '外套', dress: '长裙', state: ['湿'] }, 1);
  it('patch 去动作后逐槽判断，允许空槽、旧泛称和真正换装', () => {
    const old = mergeWardrobe(undefined, { top: 'cream knit sweater', bottom: '长裤', outer: '冲锋衣' }, 1);
    const next = mergeWardrobe(old, {
      top: 'pulling up, casual shirt, modern casual top', bottom: '现代日常长裤',
      outer: 'olive windbreaker', footwear: 'casual shoes', state: ['湿'],
    }, 2);
    expect(next).toMatchObject({
      top: 'cream knit sweater', bottom: '现代日常长裤', outer: 'olive windbreaker',
      footwear: 'casual shoes', state: ['湿'], updatedAt: 2,
    });
    expect(mergeWardrobe(next, { top: 'casual shirt, navy', outer: null, clearSlots: ['footwear'] }, 3))
      .toMatchObject({ top: 'casual shirt, navy', outer: '', footwear: '' });
    expect(old).toMatchObject({ outer: '冲锋衣', state: [], updatedAt: 1 });
  });

  it('全是泛称的 replace_all 保留具体整套，不给连衣裙叠加上下装，仍更新附着状态', () => {
    const old = mergeWardrobe(undefined, { dress: '浅蓝色贴身连衣裙', outer: '风衣', state: ['湿'] }, 1);
    const next = mergeWardrobe(old, {
      mode: 'replace_all', top: '现代校园便服上衣', bottom: '现代日常短裙或裤装',
      dress: '便服', outer: '拉起', state: ['沾泥', 'lifting'],
    }, 2);
    expect(next).toEqual({ ...old, state: ['沾泥'], updatedAt: 2 });
    expect(mergeWardrobe(next, { mode: 'replace_all', top: ' ', bottom: 'lifting', clearState: true }, 3))
      .toEqual({ ...old, state: [], updatedAt: 3 });
  });

  it('replace_all 降级时显式清空仍然优先，undress_all 不回填', () => {
    const old = mergeWardrobe(base, { footwear: '白鞋' }, 2);
    expect(mergeWardrobe(old, {
      mode: 'replace_all', outer: null, dress: '睡衣', clearSlots: ['dress', 'state'], top: 'casual shirt',
    }, 3)).toMatchObject({ outer: '', dress: '', top: '', footwear: '白鞋', state: [] });
    expect(mergeWardrobe(old, { mode: 'undress_all', top: 'modern casual top' }, 3))
      .toEqual({ ...mergeWardrobe(undefined, {}, 3), lastClothed: { outer: '外套', dress: '长裙', footwear: '白鞋' } });
  });

  it('没有具体旧衣时可记泛称，只要一槽具体就正常整套替换', () => {
    const generic = mergeWardrobe(undefined, { mode: 'replace_all', top: 'casual top' }, 1);
    expect(generic.top).toBe('casual top');
    expect(mergeWardrobe(generic, { mode: 'replace_all', bottom: '现代日常长裤' }, 2))
      .toMatchObject({ top: '', bottom: '现代日常长裤' });
    for (const top of ['睡衣', '警服', '运动装', '白色道服', 'cream knit sweater']) {
      expect(mergeWardrobe(base, { mode: 'replace_all', top, bottom: 'casual pants' }, 2))
        .toMatchObject({ outer: '', dress: '', top, bottom: 'casual pants', state: [] });
    }
  });

  it('空串、纯动作与空数组均保留旧状态', () => {
    expect(mergeWardrobe(base, { mode: 'patch', outer: '  ', dress: '', state: [] }, 2))
      .toEqual({ ...base, updatedAt: 2 });
    expect(mergeWardrobe(base, { outer: '拉起', state: ['holding bag'] }, 2))
      .toEqual({ ...base, updatedAt: 2 });
  });
  it('仅显式清空，整套换装重置其余槽，脱衣忽略新值', () => {
    expect(mergeWardrobe(base, { outer: null, clearSlots: ['dress'], clearState: true }, 2))
      .toMatchObject({ outer: '', dress: '', state: [] });
    expect(mergeWardrobe(base, { state: null }, 2)).toMatchObject({ outer: '外套', state: [] });
    expect(mergeWardrobe(base, { mode: 'replace_all', top: '衬衣' }, 2))
      .toMatchObject({ outer: '', dress: '', top: '衬衣', state: [] });
    expect(mergeWardrobe(base, { mode: 'undress_all', top: '衬衣' }, 2))
      .toMatchObject({ outer: '', dress: '', top: '', state: [] });
  });
  it.each(['outer', 'dress', 'top', 'bottom', 'legwear', 'footwear', 'innerwear', 'accessory'])(
    '%s 与 state 逐标签去动作', key => {
      const value = '掀起, LIFT, pulling_up, hands lifting, 蝴蝶结, 拽住, grabbing';
      expect(mergeWardrobe(base, { [key]: value, state: [value, '蝴蝶结'] }, 2))
        .toMatchObject({ [key]: '蝴蝶结', state: ['蝴蝶结'] });
    },
  );
});

describe('W2 连楼外貌与衣橱', () => {
  const features = 'cold beauty, commanding aura, calm dark eyes, sharp dark phoenix eyes, refined delicate face, pure delicate face, gentle beauty';
  it('W2-1 只从 body、extra 和 state 删除整条表情，保留眼睛发型和气质', () => {
    const store = setup();
    const moods = [
      'smile smiling grin grinning smirk smirking pout pouting frown frowning scowl glare glaring blush blushing',
      'crying teary sobbing laughing giggling wincing gasping shouting screaming composed cold dominant panicked',
      'flustered nervous anxious angry furious annoyed shy embarrassed shocked surprised scared frightened terrified',
      'worried happy cheerful sad depressed somber relaxed tense stern confident playful tired exhausted determined',
      'resolved vulnerable defiant weak trembling helpless relieved guilty jealous smug mocking cunning malicious',
    ].flatMap(row => row.split(' ')).concat('Bright_Smile', 'slight-smirk', 'SOFT teary eyes', 'sweet smile',
      'subtle grin', 'very shy', 'smiling softly', 'shy scared expression', '1.2::smile::');
    const { shotSnapshots } = store.applyStage1Delta(25, {
      identityUpdates: [{ id: 'C77', body: {
        source: 'explicit', hair: 'bright smile', eyes: 'teary eyes', body: features + ', ' + moods.join('；'),
      } }],
      events: [{ id: 'e', bodyPatch: { C77: { extra: 'glasses, bright smile; composed' } },
        wardrobePatch: { C77: { state: [...moods, 'damp hair, hair down'] } } }],
      shots: [shot('s', 'e')],
    });
    expect(store.bodies.get('C77@W4')).toMatchObject({
      hair: 'bright smile', eyes: 'teary eyes', body: features, extra: 'glasses',
    });
    expect(buildStage2Payload(shotSnapshots)[0].characters[0]).toMatchObject({
      fixedLook: 'bright smile, teary eyes, ' + features + ', glasses', currentState: ['damp hair', 'hair down'],
    });
  });

  it('W2-1/2 旧快照、未过期衣橱和未改衣物的镜头也清洗，原消息不变', () => {
    const snap = setup().toSnapshot();
    Object.assign(snap.bodies[0][1], { body: 'refined delicate face, bright smile', extra: 'smug, cold beauty' });
    snap.wardrobes[0][1].top = 'white shirt with raised collar, without jacket';
    snap.wardrobes[0][1].outer = 'grey coat\nwool trim';
    const state = ['composed, cold, dominant', 'panicked', 'neck bandage free with cut mark', 'one shoe missing',
      'flower crown lost', 'hair down'];
    snap.wardrobes[0][1].state = state;
    const store = V3StoryStore.fromSnapshot(snap, 1);
    expect(store.wardrobes.get('C77@W4')).toMatchObject({
      top: 'white shirt with raised collar', outer: 'grey coat\nwool trim', state: ['hair down'],
    });
    expect(store.bodies.get('C77@W4')).toMatchObject({ body: 'refined delicate face', extra: 'cold beauty' });
    store.wardrobes.get('C77@W4')!.state = [...state];
    expect(store.buildStage1Memory(town, '小青')).not.toMatch(/smile|smug|panicked|dominant|composed|bandage|shoe|crown/);
    const result = store.applyStage1Delta(2, { events: [{ id: 'e' }], shots: [shot('s', 'e')] });
    expect(result.shotSnapshots[0].characters[0].wardrobe?.state).toEqual(['hair down']);
    expect(snap.bodies[0][1].body).toContain('bright smile');
    expect(snap.wardrobes[0][1].state).toHaveLength(6);
  });

  it('W2-2 否定、遗失、移除按片段拦截，保留标准正向词和真实绷带', () => {
    const valid = ['no makeup', 'barefoot', 'one barefoot', 'sleeveless', 'strapless', 'backless', 'no panties',
      'no bra', 'neck bandage', 'red flower crown', 'bandaged arm', 'cut mark'];
    const state = ['neck bandage-free with cut mark', 'one_shoe_missing', 'flower crown LOST', 'boots gone',
      'silk tie removed', 'jacket taken off', 'gloves off', 'missing one black shoe', 'lost her wooden hairpin',
      'removed his glasses', 'without an outer jacket', 'without her hat', 'without bandage', 'no longer wearing scarf'];
    expect(mergeWardrobe(undefined, { state: [...state, valid.join(', ')], top: 'without jacket, white blouse' }, 3))
      .toMatchObject({ state: valid, top: 'white blouse' });
  });

  it('W2-3 状态只保留本楼和下一楼，换衣、无效情绪与否定补丁均不续期', () => {
    const state = ['slightly dirty hands', 'smudge of dirt on right cheek', 'damp hair', 'dust', 'swollen ankle',
      'barefoot', 'bare_foot', 'cut-mark', 'scratch', 'bandage', 'bandaged wrist', 'sweat', 'sweaty', 'wet', 'soaking',
      'drenched', 'stain', 'stains', 'stained skirt', 'blood', 'bloody', 'mud', 'muddy', 'tear', 'tears', 'bruise',
      'bruised', 'scuffed', 'torn', 'ripped', 'disheveled', 'messy', 'rumpled', 'wrinkled', 'flower crown', 'vine_crown'];
    const first = mergeWardrobe(undefined, { state: [...state, 'hair down'] }, 26);
    const second = mergeWardrobe(first, { top: 'lounge tee', state: ['panicked', 'crown lost'] }, 27);
    expect(second.state).toEqual([...state, 'hair down']);
    expect(mergeWardrobe(second, {}, 28).state).toEqual(['hair down']);
    expect(mergeWardrobe(mergeWardrobe(first, { state: ['barefoot'] }, 27), {}, 28).state).toEqual(['barefoot']);
  });

  it.each(['light blue fitted one-piece swimsuit', 'floral swim trunks', 'bikini', 'beach shirt', 'lounge tee',
    'lounge_shorts', 'pajama', 'pyjamas', 'nightgown', 'loungewear', 'sleepwear', 'bathrobe', 'bath towel',
    'lingerie', 'underwear', 'taekwondo dobok', 'training uniform', 'apron', '泳衣', '睡裙', '居家服', '道服', '浴巾', '围裙'])(
    'W2-4 %s 允许同槽简写覆盖和跨槽整套换装，空补丁仍保护旧衣', top => {
      const old = mergeWardrobe(undefined, { top, bottom: 'navy pleated skirt' }, 17);
      expect(mergeWardrobe(old, { top: 'casual shirt', bottom: 'pants' }, 18))
        .toMatchObject({ top: 'casual shirt', bottom: 'navy pleated skirt' });
      expect(mergeWardrobe(old, { mode: 'replace_all', bottom: '日常长裤' }, 18))
        .toMatchObject({ top: '', bottom: '日常长裤' });
      expect(mergeWardrobe(old, { mode: 'replace_all', top: 'none' }, 18).top).toBe(top);
    },
  );
  it('W2-4 识别主衣槽，普通精细常服配内衣仍受保护', () => {
    for (const key of ['outer', 'dress', 'bottom'] as const) {
      const old = mergeWardrobe(undefined, { [key]: '泳装' }, 17);
      expect(mergeWardrobe(old, { mode: 'replace_all', top: 'casual top' }, 18)[key]).toBe('');
    }
    const old = mergeWardrobe(undefined, { top: 'white collared shirt', bottom: 'navy pleated skirt', innerwear: 'underwear' }, 17);
    for (const mode of ['patch', 'replace_all'] as const) {
      expect(mergeWardrobe(old, { mode, top: '现代日常便服上衣', bottom: 'pants' }, 18)).toEqual({ ...old, updatedAt: 18 });
    }
  });

  const uniform = mergeWardrobe(undefined, { top: 'white uniform collared button-up shirt', bottom: 'navy skirt', innerwear: 'vest' }, 9);
  it.each([
    ['top', 'light pink lace bra with small bow exposed'], ['top', 'black_bralette'], ['top', '蕾丝内衣'],
    ['bottom', 'cotton panties'], ['bottom', 'briefs'], ['bottom', '粉色内裤'], ['bottom', '底裤'],
  ] as const)('W2-5 %s 的纯内衣 %s 只在已有外衣的 patch 中改投内衣槽', (key, garment) => {
    expect(mergeWardrobe(uniform, { [key]: garment }, 10)).toEqual({ ...uniform, updatedAt: 10, innerwear: garment });
    expect(mergeWardrobe(undefined, { [key]: garment }, 10)[key]).toBe(garment);
    expect(mergeWardrobe(uniform, { mode: 'replace_all', [key]: garment }, 10)[key]).toBe(garment);
    expect(mergeWardrobe(uniform, { [key]: null, innerwear: garment }, 10)).toMatchObject({ [key]: '', innerwear: garment });
    expect(mergeWardrobe(uniform, { clearSlots: [key], innerwear: garment }, 10)).toMatchObject({ [key]: '', innerwear: garment });
  });
  it('W2-5 混合外衣照常换装，双槽误写时两件都保留，明确内衣优先', () => {
    const mixed = { top: 'open blouse showing bra', bottom: '短裙露出内裤' };
    expect(mergeWardrobe(uniform, mixed, 10)).toMatchObject({ ...mixed, innerwear: 'vest' });
    expect(mergeWardrobe(uniform, { top: 'bra', bottom: 'briefs' }, 10).innerwear).toBe('bra, briefs');
    expect(mergeWardrobe(uniform, { top: 'bra', innerwear: 'pink bra' }, 10).innerwear).toBe('pink bra');
  });
});

describe('W4-1 眼镜档案与当镜摘镜', () => {
  const absent = ['no glasses', 'without thin-framed glasses', 'not wearing small thin-rimmed glasses',
    'thin-framed glasses lost in sea', 'eyeglasses missing at school', 'spectacles removed during practice',
    'sunglasses off', 'glasses gone', 'silver glasses broken on impact', '1.2::NO_EYEGLASSES::', 'took off glasses'];
  const keep = ['no makeup', 'no panties', 'no bra', 'wearing thin-framed glasses', 'small thin-rimmed glasses'];

  it('F42/F45/F51 新写入与旧档恢复按片段清洗，保留正向眼镜和标准 no 标签', () => {
    const store = setup();
    const mixed = [...absent, ...keep].join(', ');
    store.applyStage1Delta(42, {
      identityUpdates: [{ id: 'C77', body: { body: mixed, extra: mixed, source: 'explicit' } }],
      events: [{ id: 'e', wardrobePatch: { C77: { accessory: mixed, state: [mixed] } } }],
    });
    const legacy = store.toSnapshot();
    Object.assign(legacy.bodies[0][1], { body: mixed, extra: mixed });
    Object.assign(legacy.wardrobes[0][1], { accessory: mixed, state: [mixed] });
    for (const result of [store, V3StoryStore.fromSnapshot(legacy, 42)]) {
      expect(result.bodies.get('C77@W4')).toMatchObject({ body: keep.join(', '), extra: keep.join(', ') });
      expect(result.wardrobes.get('C77@W4')).toMatchObject({ accessory: keep.join(', '), state: keep });
      expect(result.buildStage1Memory(town, '小青')).not.toMatch(/no glasses|lost|missing|broken/i);
    }
    expect(legacy.bodies[0][1].extra).toBe(mixed);
  });

  it('仅 state 表达丢镜也对本事件生效，不入档、不发给第二阶段、不影响下一事件', () => {
    const store = setup();
    const { shotSnapshots } = store.applyStage1Delta(51, {
      identityUpdates: [{ id: 'C77', body: { extra: 'glasses, freckles' } }],
      events: [
        { id: 'a', wardrobePatch: { 小青: { state: ['soaked, glasses lost'] } } },
        { id: 'b' },
      ],
      shots: [shot('s1', 'a'), shot('s2', 'b')],
    });
    const [a, b] = buildStage2Payload(shotSnapshots).map(s => s.characters[0]);
    expect(a).toEqual({ canonical: '小青', gender: 'girl', fixedLook: '黑发, freckles', currentOutfit: '雨衣', currentState: ['soaked'] });
    expect(b.fixedLook).toBe('黑发, glasses, freckles');
    expect(store.wardrobes.get('C77@W4')?.state).toEqual(['soaked']);
    expect(store.bodies.get('C77@W4')?.extra).toBe('glasses, freckles');
  });
});

describe('W7-2 F89/F95 身份关系不属于外貌', () => {
  const references = [
    'identical twin sister', 'twin', 'twins', 'twin brothers', 'her twin sister', 'subtle resemblance to Liu Yifei',
    '1.2::STRIKING_RESEMBLANCE_TO_A::', 'resembles Wu Yifan', 'resembling her mother', 'resemble a model',
    'looks like Anna', 'look just like him', 'looks almost like her', 'looks slightly like her',
    'older sister of Alice', 'elder brother to Bob', 'younger sister of Amy', 'little brother of Joe', 'big sister to Ann',
  ];
  it('过滤亲属与相貌比较，保留双辫、双马尾等视觉特征', () => {
    for (const value of references) expect(isKinshipClonePhrase(value), value).toBe(true);
    for (const value of ['twintails', 'twin braids', 'twin tails', 'twin buns', 'braids', 'older woman', 'sister']) {
      expect(isKinshipClonePhrase(value), value).toBe(false);
    }
  });
  it('新档写入及旧档读取都清理 body 与 extra，不改变原始快照', () => {
    const store = setup();
    const body = { body: 'tall, twin braids, identical twin sister', extra: 'twintails, freckles, ' + references.join(', ') };
    store.applyStage1Delta(2, { events: [{ id: 'e', bodyPatch: { C77: { ...body, source: 'explicit' } } }] });
    const expected = { body: 'tall, twin braids', extra: 'twintails, freckles' };
    expect(store.bodies.get('C77@W4')).toMatchObject(expected);
    const legacy = store.toSnapshot();
    Object.assign(legacy.bodies[0][1], body);
    expect(V3StoryStore.fromSnapshot(legacy).bodies.get('C77@W4')).toMatchObject(expected);
    expect(legacy.bodies[0][1]).toMatchObject(body);
  });
});

describe('W9 衣橱状态', () => {
  it('W9-1 露出与污渍保留到下一楼，换衣不续期，主动拉扯仍不入档', () => {
    const state = [
      'lowered trousers', 'lowered pants', 'pants down', 'trousers down', '1.2::PULLED_DOWN_PANTS::',
      'exposed penis', 'exposed pussy', 'exposed breasts', 'semen-stained black pantyhose feet',
      'semen stained', 'semenstained', 'cum-stained', 'cum stained', 'cumstained', 'cum on shirt',
      'torn crotch black pantyhose', 'hair down',
    ];
    const first = mergeWardrobe(undefined, { top: 'black t-shirt', state: [...state, 'pulling down pants'] }, 135);
    const next = mergeWardrobe(first, { bottom: 'dark gray trousers' }, 136);
    expect(first.state).toEqual(state);
    expect(next.state).toEqual(state);
    expect(mergeWardrobe(next, {}, 137).state).toEqual(['hair down']);
  });

  it('W9-2 只过滤非视觉妊娠状态，保留明确可见的体征及权重', () => {
    const status = 'pregnant, early pregnant, newly pregnant, recently pregnant, secretly pregnant, possibly pregnant, early pregnancy';
    const visible = ['pregnant belly', 'visibly pregnant', 'heavily pregnant', '1.2::LARGE_PREGNANT_BELLY::', 'baby bump'];
    const state = [status, '1.1::EARLY_PREGNANT::', ...visible];
    const first = mergeWardrobe(undefined, { top: 'blue blouse', state }, 137);
    expect(first.state).toEqual(visible);
    expect(mergeWardrobe({ ...first, state }, {}, 138).state).toEqual(visible);
  });
});

describe('W7-6 F94–F103 临时状态', () => {
  const marks = [
    'soot', 'soot smudges on face', 'ash', 'ash and soot smudges', 'ash smudge', 'minor scrapes on arms',
    'scrape', 'scrapes', 'gunshot wound', 'gunshot wounds', 'bleeding cut on arm', 'cut on arm', 'cut on hand',
    'cut on face', '1.1::CUT_ON_FOREARM::',
  ];
  const states = [
    'unconscious', 'asleep', 'passed out', 'fainted', 'half-undressed jacket', 'half undressed', 'unbuttoned shirt',
    'unzipped', 'open fly', 'exposed makeshift bomb vest', 'dead',
  ];
  it('烟灰、擦伤和割伤不写入常驻外貌', () => {
    for (const mark of marks) expect(isTransientMark(mark), mark).toBe(true);
    const store = setup();
    store.applyStage1Delta(2, { identityUpdates: [{ ...hero, body: {
      source: 'explicit', body: ['tall', ...marks].join(', '), extra: ['scar', ...marks].join(', '), hair: 'ash blonde hair',
    } }] });
    expect(store.bodies.get('C77@W4')).toMatchObject({ body: 'tall', extra: 'scar', hair: 'ash blonde hair' });
  });
  it('换衣不续期，原楼和下一楼可见，第二楼只保留长期状态', () => {
    const state = [...marks, ...states, 'hair down'];
    const first = mergeWardrobe(undefined, { top: 'black shirt', state }, 99);
    const second = mergeWardrobe(first, { outer: 'blue jacket' }, 100);
    expect(first.state).toEqual(state);
    expect(second.state).toEqual(state);
    expect(mergeWardrobe(second, {}, 101).state).toEqual(['hair down']);
  });
});

describe('W5-3 临时痕迹不能成为常驻外貌', () => {
  const temporary = [
    'bite mark', 'bite marks on neck', 'hickey', 'hickeys', 'kiss marks', 'love bite', 'bruise', 'bruised cheek',
    'bruises', 'bleeding', 'nosebleed', 'blood on face', 'bloody lips', 'bloodstained', 'scratch', 'scratches',
    'bandage', 'bandaged wrist', 'bandages', 'band-aid', 'band aid', 'bandaid', 'wound', 'wounded', 'wounds',
    'swollen', 'red marks', 'finger mark', 'slap marks', 'handprints', 'sweat', 'sweaty', 'sweating', 'sweatdrops',
    'soaked', 'drenched', 'wet skin', 'muddy feet', 'dirty hands', 'tears', 'teary eyes', '1.2::BITE_MARKS::',
  ];
  const permanent = [
    'scar', 'scars', 'deep scar across left eyebrow bone', 'tattoo', 'blue-purple arm tattoos', 'mole',
    'beauty mark', 'freckles', 'birthmark', 'pockmarked face', 'stubble', 'unshaven stubble', 'manicured nails',
    'fair skin', 'tanned skin', 'dimples', 'tired weathered face',
  ];
  it('按完整词识别伤痕、汗水和泪痕，保留永久特征', () => {
    for (const tag of temporary) expect(isTransientMark(tag), tag).toBe(true);
    for (const tag of permanent) expect(isTransientMark(tag), tag).toBe(false);
  });
  it('新写入和旧快照恢复都只清洗 body 和 extra', () => {
    const store = setup();
    const body = { body: 'fair skin, bite marks, nosebleed', extra: 'tears, freckles, swollen wrist', hair: 'wet hair' };
    store.applyStage1Delta(2, { events: [{ id: 'e', bodyPatch: { C77: { ...body, source: 'explicit' } } }] });
    const expected = { body: 'fair skin', extra: 'freckles', hair: 'wet hair' };
    expect(store.bodies.get('C77@W4')).toMatchObject(expected);
    const legacy = store.toSnapshot();
    Object.assign(legacy.bodies[0][1], body);
    expect(V3StoryStore.fromSnapshot(legacy).bodies.get('C77@W4')).toMatchObject(expected);
    expect(legacy.bodies[0][1]).toMatchObject(body);
  });
  it('state 中的痕迹保留一楼，换衣不重置两楼有效期', () => {
    const state = ['bite marks', 'hickey', 'kiss mark', 'red marks', 'finger_mark', 'slap marks', 'hair down'];
    const first = mergeWardrobe(undefined, { state }, 11);
    const next = mergeWardrobe(first, { top: 'blue shirt' }, 12);
    expect(next.state).toEqual(state);
    expect(mergeWardrobe(next, {}, 13).state).toEqual(['hair down']);
  });
});

describe('W5-6 误填下装的袜装', () => {
  const skirt = 'white pleated mini skirt';
  const old = mergeWardrobe(undefined, { bottom: skirt, legwear: 'white thighhighs' }, 1);
  it.each(['white pantyhose', 'black tights', 'stockings', 'black thighhighs', 'knee-highs', 'over-the-knee socks',
    'calf socks', 'ankle socks', 'legwarmers', 'fishnets', '1.2::WHITE_SOCKS::', '白色连裤袜', '黑丝袜', '过膝袜', '短袜'])(
    'patch 把 %s 放入袜装，替换旧袜装且保留裙子', legwear => {
      const next = mergeWardrobe(old, { bottom: legwear }, 2);
      expect(next).toMatchObject({ bottom: skirt, legwear });
      expect(next.lastClothed).toEqual({ bottom: skirt, legwear });
      expect(old.legwear).toBe('white thighhighs');
    },
  );
  it('没有旧下装也归位，显式袜装和清空优先，整套纯袜装或不可拆分的描述不改写', () => {
    const bottom = 'white pantyhose';
    expect(mergeWardrobe(undefined, { bottom }, 1)).toMatchObject({ bottom: '', legwear: bottom });
    expect(mergeWardrobe(old, { bottom, legwear: 'grey socks' }, 2)).toMatchObject({ bottom: skirt, legwear: 'grey socks' });
    expect(mergeWardrobe(old, { bottom, clearSlots: ['legwear'] }, 2)).toMatchObject({ bottom: skirt, legwear: '' });
    expect(mergeWardrobe(old, { mode: 'replace_all', bottom }, 2)).toMatchObject({ bottom, legwear: '' });
    for (const mixed of ['skirt with stockings', 'leggings and socks']) {
      expect(mergeWardrobe(old, { bottom: mixed }, 2).bottom).toBe(mixed);
    }
    expect(mergeWardrobe(old, { bottom: 'shorts, black tights' }, 2)).toMatchObject({ bottom: 'shorts', legwear: 'black tights' });
    expect(mergeWardrobe(old, { bottom: '短裤，白色连裤袜' }, 2)).toMatchObject({ bottom: '短裤', legwear: '白色连裤袜' });
  });
});

describe('W6-3 F86/F87 复合下装和袜装清空', () => {
  const skirt = 'blue police uniform skirt';
  const bottom = skirt + ', black pantyhose';
  const legacy = { ...mergeWardrobe(undefined, { legwear: 'gray tights' }, 85), bottom };
  it.each(['patch', 'replace_all'] as const)('%s 拆分下装并尊重独立袜装槽', mode => {
    const next = mergeWardrobe(legacy, { mode, bottom }, 86);
    const clothes = { bottom: skirt, legwear: 'black pantyhose' };
    expect(next).toMatchObject({ ...clothes, lastClothed: clothes });
    expect(mergeWardrobe(legacy, { mode, bottom, legwear: 'red stockings' }, 86))
      .toMatchObject({ bottom: skirt, legwear: 'red stockings' });
    expect(mergeWardrobe(legacy, { mode, bottom, legwear: 'none' }, 86)).toMatchObject({ bottom: skirt, legwear: '' });
  });
  it.each([{ legwear: null }, { clearSlots: ['legwear'] }, { legwear: ' NONE ' }, { legwear: '无' }])(
    '清空袜装 %# 同时清理旧下装，不改变源快照', patch => {
      const next = mergeWardrobe(legacy, patch, 86);
      expect(next).toMatchObject({ bottom: skirt, legwear: '' });
      expect(next.lastClothed).toEqual({ bottom: skirt });
      expect(legacy).toMatchObject({ bottom, legwear: 'gray tights' });
    },
  );
  it('多件袜装保留权重和原顺序，非清空补丁不误删', () => {
    const next = mergeWardrobe(legacy, { bottom: '1.2::BLACK_TIGHTS::, ' + skirt + ', ankle socks' }, 86);
    expect(mergeWardrobe(next, { state: ['muddy'] }, 87))
      .toMatchObject({ bottom: skirt, legwear: '1.2::BLACK_TIGHTS::, ankle socks' });
  });
});

describe('W6-1 F83/F88 临时衣物不覆盖最近的常服', () => {
  const clothes = { top: 'blue police uniform shirt', bottom: 'blue police uniform skirt', footwear: 'black boots' };
  const daily = mergeWardrobe(undefined, clothes, 81);
  const underwear = { top: 'thin light-colored lace bra', bottom: 'matching thin light-colored panties' };
  it.each([underwear, { top: 'white lace bra', bottom: 'white cotton panties' }, { top: 'lace bralette' },
    { bottom: 'striped boxers' }, { innerwear: 'black bustier, silk thong' }, { dress: 'swimsuit' },
    { dress: 'bikini' }, { top: 'pajamas' }, { dress: 'nightgown' }, { outer: 'bathrobe' },
    { dress: 'white towel' }, { top: 'lingerie' }])('整套换装 %# 在连续换装、脱衣后仍记得制服', change => {
    const legacy = { ...daily };
    delete legacy.lastClothed;
    const next = mergeWardrobe(legacy, { mode: 'replace_all', ...change }, 82);
    expect(next).toMatchObject({ ...change, lastClothed: clothes });
    expect(mergeWardrobe(undefined, { mode: 'replace_all', ...change }, 82).lastClothed).toBeUndefined();
    const again = mergeWardrobe(next, { mode: 'replace_all', ...underwear }, 83);
    expect(mergeWardrobe(again, { mode: 'undress_all' }, 84).lastClothed).toEqual(clothes);
  });
  it('patch 误写内衣归位，显式清空主衣保留历史，再穿上常服时更新', () => {
    const patched = mergeWardrobe(daily, underwear, 82);
    expect(patched).toMatchObject({ ...clothes, innerwear: underwear.top + ', ' + underwear.bottom, lastClothed: clothes });
    const stripped = mergeWardrobe(patched, { clearSlots: ['top', 'bottom', 'footwear'] }, 83);
    expect(stripped.lastClothed).toEqual(clothes);
    const changed = { top: 'gray hoodie', bottom: 'dark jeans' };
    expect(mergeWardrobe(stripped, { mode: 'replace_all', ...changed }, 84).lastClothed).toEqual(changed);
  });
});

describe('W6-4 F79 临时印记、表情和污渍', () => {
  const temporary = ['light palm prints on buttocks', '1.2::PALM_PRINT::', 'reddened cheek', 'reddened cheeks',
    'blurred unfocused eyes', 'blinded eyes', 'blinded eyes closed', 'milk tea splash', 'milk tea splashes',
    'cream smudge', 'cream smudges', 'gray powder', 'powder on face', 'dust smudge', 'dust smudges'];
  const permanent = 'scar, tattoo, mole, freckles, birthmark, pockmarked face, stubble, manicured nails';
  it('新写入和恢复旧档都保留永久特征，清除临时痕迹', () => {
    const store = setup();
    const extra = [...temporary, permanent].join(', ');
    store.applyStage1Delta(79, { events: [{ id: 'e', bodyPatch: { C77: { extra, body: extra, source: 'explicit' } } }] });
    const expected = { body: permanent, extra: permanent };
    expect(store.bodies.get('C77@W4')).toMatchObject(expected);
    const legacy = store.toSnapshot();
    legacy.bodies[0][1].extra = extra;
    expect(V3StoryStore.fromSnapshot(legacy).bodies.get('C77@W4')).toMatchObject(expected);
    expect(legacy.bodies[0][1].extra).toBe(extra);
  });
  it('状态保留到下一楼，期间换衣不续期', () => {
    const state = [...temporary, 'hair down'];
    const first = mergeWardrobe(undefined, { state }, 79);
    const second = mergeWardrobe(first, { dress: 'blue dress' }, 80);
    expect(second.state).toEqual(state);
    expect(mergeWardrobe(second, {}, 81).state).toEqual(['hair down']);
  });
});

describe('W5-7 本地常服记忆', () => {
  const clothes = { outer: 'navy coat', top: 'white shirt', bottom: 'blue jeans', legwear: 'grey socks', footwear: 'brown boots' };
  const dressed = mergeWardrobe(undefined, { ...clothes, accessory: 'watch', innerwear: 'boxers', state: ['wet'] }, 1);
  it('换装、连续脱衣和临时服装都保留最后一套日常衣物，排除配件、内衣和状态', () => {
    const legacy = { ...dressed };
    delete legacy.lastClothed;
    const empty = mergeWardrobe(legacy, { mode: 'undress_all' }, 2);
    expect(empty.lastClothed).toEqual(clothes);
    const mixed = { ...legacy, outer: 'bathrobe' };
    expect(mergeWardrobe(mixed, { mode: 'undress_all' }, 2).lastClothed)
      .toEqual({ top: 'white shirt', bottom: 'blue jeans', legwear: 'grey socks', footwear: 'brown boots' });
    for (const top of ['swimsuit', 'pajamas', 'bathrobe']) {
      const special = mergeWardrobe(empty, { mode: 'replace_all', top }, 3);
      const again = mergeWardrobe(special, { mode: 'undress_all' }, 4);
      expect(mergeWardrobe(again, { mode: 'undress_all' }, 5).lastClothed).toEqual(clothes);
      expect(mergeWardrobe(legacy, { mode: 'replace_all', top }, 2).lastClothed).toEqual(clothes);
      expect(mergeWardrobe(dressed, { top }, 2).lastClothed).toEqual(clothes);
      expect(mergeWardrobe(undefined, { top }, 1).lastClothed).toBeUndefined();
    }
    const changed = mergeWardrobe(empty, { mode: 'replace_all', dress: 'green dress' }, 3);
    const patched = mergeWardrobe(changed, { footwear: 'red heels' }, 4);
    expect(mergeWardrobe(patched, { mode: 'undress_all' }, 5).lastClothed).toEqual({ dress: 'green short-sleeved knee-length dress', footwear: 'red heels' });
  });
  it('常服在快照、恢复、克隆和镜头之间独立，两阶段模型输入逐字不变', () => {
    const store = setup();
    const key = 'C77@W4';
    store.wardrobes.set(key, mergeWardrobe(dressed, { mode: 'undress_all' }, 2));
    const snap = store.toSnapshot();
    const restored = V3StoryStore.fromSnapshot(JSON.parse(JSON.stringify(snap)));
    expect(restored.toSnapshot()).toEqual(snap);
    const clone = restored.clone();
    clone.wardrobes.get(key)!.lastClothed!.top = 'changed';
    snap.wardrobes[0][1].lastClothed!.top = 'edited';
    expect(store.wardrobes.get(key)!.lastClothed).toEqual(clothes);
    expect(restored.wardrobes.get(key)!.lastClothed).toEqual(clothes);
    const { shotSnapshots: [frame] } = restored.applyStage1Delta(3, { events: [{ id: 'e' }], shots: [shot('s', 'e')] });
    const memory = restored.buildStage1Memory(town, '小青');
    const payload = JSON.stringify(buildStage2Payload(frame));
    delete frame.characters[0].wardrobe!.lastClothed;
    expect(restored.wardrobes.get(key)!.lastClothed).toEqual(clothes);
    delete restored.wardrobes.get(key)!.lastClothed;
    expect(restored.buildStage1Memory(town, '小青')).toBe(memory);
    expect(JSON.stringify(buildStage2Payload(frame))).toBe(payload);
    expect(memory + payload).not.toMatch(/lastClothed|navy coat|white shirt|blue jeans/);
  });
});

describe('W4-2 临时状态到期', () => {
  it('隔一楼只换衣不续期，隔两楼清除新增词，显式续写按新楼号计时', () => {
    const transient = [
      'black plastic bag', 'head covered', 'face covered with cloth', 'blindfold', 'blindfolded', 'gagged',
      'handcuffed', 'tied_up', 'bound', 'SOAKED', 'in sea', 'in water', 'lying on beach', 'back wound',
      'open wound', 'scratch', 'scratches', 'nosebleed', 'drunk', 'aroused', 'just woke up', 'sleeping',
      'half-undressed', 'erection', 'sweatdrop', 'tearing up',
    ];
    const stable = ['hair down', 'unbound hair', 'rolled sleeves'];
    const state = [...transient, ...stable];
    const first = mergeWardrobe(undefined, { top: 'blue blouse', state }, 50);
    const next = mergeWardrobe(first, { outer: 'wool coat' }, 51);
    expect(first.state).toEqual(state);
    expect(next.state).toEqual(state);
    expect(mergeWardrobe(next, {}, 52)).toMatchObject({ top: 'blue blouse', outer: 'wool coat', state: stable });
    const renewed = mergeWardrobe(first, { state: ['soaked'] }, 51);
    expect(mergeWardrobe(renewed, {}, 52).state).toEqual(['soaked']);
    expect(mergeWardrobe(renewed, {}, 53).state).toEqual([]);
  });

  it('F37 → F49 旧快照按 updatedAt 衰减，不改写原消息或把套头伤势带进记忆与镜头', () => {
    const legacy = setup().toSnapshot();
    const state = ['head covered with black plastic bag, bruised face, nosebleed, disheveled clothes', 'hair down'];
    Object.assign(legacy.wardrobes[0][1], { updatedAt: 37, state });
    const restored = V3StoryStore.fromSnapshot(legacy, 49);
    expect(restored.buildStage1Memory(town, '小青')).not.toMatch(/bag|bruised|nosebleed|disheveled/);
    const { shotSnapshots } = restored.applyStage1Delta(49, { events: [{ id: 'e' }], shots: [shot('s', 'e')] });
    expect(shotSnapshots[0].characters[0].wardrobe?.state).toEqual(['hair down']);
    expect(legacy.wardrobes[0][1].state[0]).toContain('nosebleed');
  });
});

describe('W4-3 球馆和角色扮演服装', () => {
  it.each([
    'off-white fitted athletic t-shirt', 'athletic tshirt', 'athletic tee', 'athletic shorts',
    'off-white pleated athletic mini skirt', 'athletic skirt', 'athletic tank', 'athletic top', 'athletic leggings',
    'athletic tracksuit', 'athletic_track_pants', 'athletic wear', 'sportswear', 'gym wear', 'gym clothes',
    'gym uniform', 'black maid dress', 'maid outfit', 'Cosplay costume', '运动服', '运动装', '球服', '女仆装',
  ])('%s 识别为特定场合服装', garment => {
    expect(isSpecialSceneGarment(garment)).toBe(true);
  });

  it('女仆装允许被日常简写整套覆盖，空补丁仍保护原衣', () => {
    const old = mergeWardrobe(undefined, { dress: 'black maid dress' }, 40);
    expect(mergeWardrobe(old, { mode: 'replace_all', top: 'casual top' }, 41)).toMatchObject({ dress: '', top: 'casual top' });
    expect(mergeWardrobe(old, { mode: 'replace_all' }, 41).dress).toBe('black maid dress');
  });

  it('F40 同槽换掉运动上下装，普通制服、褶裙、运动鞋和配饰不放宽', () => {
    const old = mergeWardrobe(undefined, {
      top: 'off-white fitted athletic t-shirt', bottom: 'off-white pleated athletic mini skirt',
      footwear: 'white athletic shoes', accessory: 'gym bag',
    }, 40);
    expect(mergeWardrobe(old, { top: 'shirt', bottom: 'pants', footwear: 'shoes', accessory: 'accessories' }, 41))
      .toMatchObject({ top: 'shirt', bottom: 'pants', footwear: 'white athletic shoes', accessory: 'gym bag' });
    for (const item of ['school uniform', 'white t-shirt', 'pleated mini skirt', 'athletic shoes', 'gym bag']) {
      expect(isSpecialSceneGarment(item)).toBe(false);
    }
  });
});

describe('记忆与持久化', () => {
  it('仅在末行列出本界未命中的女性发型，别名命中、异界、无发型和其他资料不混入', () => {
    const store = setup();
    store.applyStage1Delta(2, { identityUpdates: [
      { id: 'C02', canonical: '姜雨', gender: 'girl', body: { hair: 'sleek\nblack', extra: 'glasses', eyes: 'green eyes' } },
      { id: 'C03', canonical: '小齐', gender: 'boy', body: look('金发') },
      { id: 'C04', canonical: '小芳', gender: 'girl', body: { eyes: '蓝眼' } },
    ] });
    store.applyStage1Delta(3, { world: academy, identityUpdates: [
      { id: 'C05', canonical: '小夏', gender: 'girl', body: look('紫发') },
    ] });
    const memory = store.buildStage1Memory(town.name, '主角向新同学招手');
    expect(memory).toContain('C77 小青 主角');
    expect(memory.split('\n').at(-1)).toBe('ExistingLooks(W4): C01 红发 | C02 sleek black+glasses');
    expect(store.buildStage1Memory(undefined, '转学生来了')).toContain('ExistingLooks(W5): C05 紫发');
    expect(store.buildStage1Memory('W4', '小青、飞雪、姜雨')).not.toContain('ExistingLooks');
    expect(store.buildStage1Memory('W9', '转学生来了')).not.toContain('ExistingLooks');
  });

  it('按完整条目使用余量，预算紧时命中角色内容逐字不变', () => {
    const store = setup();
    const before = store.buildStage1Memory(town, '小青');
    const noSummary = before.split('\nExistingLooks')[0];
    store.identities.get('C77')!.notes = '详'.repeat(1500 - noSummary.length - 10);
    const tight = store.buildStage1Memory(town, '小青');
    expect(tight.length).toBeLessThanOrEqual(1500);
    expect(tight).not.toContain('ExistingLooks');
    store.bodies.delete('C01@W4');
    expect(tight).toBe(store.buildStage1Memory(town, '小青'));
  });

  it('他界优先 explicit，只附带身体，本界优先自身记录', () => {
    const store = setup();
    store.applyStage1Delta(2, { world: academy, identityUpdates: [{ ...hero, body: { hair: '蓝发' } }] });
    const memory = store.buildStage1Memory('W9', '小青走了');
    expect(memory.startsWith('Worlds: W4 银松城异世界(medieval_fantasy) | W5 海港学院')).toBe(true);
    expect(memory).toContain('他界外貌参考@W4 explicit 黑发');
    expect(memory).not.toMatch(/蓝发|飞雪|雨衣/);
    expect(store.buildStage1Memory(undefined, '小青')).toContain('inferred 蓝发');
    expect(store.buildStage1Memory(town, '飞雪')).toContain('衬衣');
  });
  it('预算按 UTF-16 计算，尽量保留目录 ID 与命中角色，无悬空代理对', () => {
    const store = setup();
    for (let i = 10; i < 22; i++) {
      store.applyStage1Delta(i, { world: { id: 'W' + i, name: i + '😀'.repeat(500), era: '现代' },
        identityUpdates: [{ ...hero, notes: '🌏'.repeat(1200) }] });
    }
    const memory = store.buildStage1Memory(undefined, '小青、飞雪');
    expect(memory.length).toBeLessThanOrEqual(1500);
    expect(memory).not.toMatch(/[\uD800-\uDFFF]/u);
    expect(memory).toContain('C77 小青');
    expect(memory).toContain('C01 柳飞雪');
    for (const id of store.worlds.keys()) expect(memory.split('\n')[0]).toContain(id);
  });
  it('序列化与克隆均不共享引用，恢复后可继续按别名推演', () => {
    const store = setup();
    const snap = store.toSnapshot();
    const copy = V3StoryStore.fromSnapshot(JSON.parse(JSON.stringify(snap)));
    expect(copy.toSnapshot()).toEqual(snap);
    const clone = copy.clone();
    clone.identities.get('C77')!.aliases.push('旅者');
    clone.wardrobes.get('C77@W4')!.state.push('干');
    clone.lastScene.location = '树下';
    expect(copy.toSnapshot()).toEqual(snap);
    copy.applyStage1Delta(2, { events: [{ id: 'e', wardrobePatch: { 飞雪: { top: '毛衣' } } }] });
    expect(copy.wardrobes.get('C01@W4')?.top).toBe('毛衣');
    expect(store.toSnapshot()).toEqual(snap);
  });
  it('向前找最近有效、楼号与当前 swipe 均一致的快照，排除本楼及损坏数据', () => {
    const store = setup();
    const row = (floor: number, swipe = 0) => ({
      swipe_id: 0, extra: { [BBI_V3_STATE_EXTRA_KEY]: makeV3FloorStateExtra(floor, swipe, 'W4', store) },
    });
    const chat = [row(0), row(1), row(2, 1), row(12), row(4), row(5)];
    chat[0].extra.bbi_v3_state.snapshot.lastScene.location = '旧场景';
    chat[4].extra.bbi_v3_state.snapshot.wardrobes[0][1].state = null!;
    chat[5].extra.bbi_v3_state.snapshot.lastScene.location = '未来';
    expect(readV3FloorState(chat[4])).toBeNull();
    expect(readV3StoreBeforeFloor(chat, 5).lastScene.location).toBe('门口');
    chat[1].swipe_id = 1;
    expect(readV3StoreBeforeFloor(chat, 5).lastScene.location).toBe('旧场景');
    chat[0].swipe_id = 1;
    expect(readV3StoreBeforeFloor(chat, 5).worlds.size).toBe(0);
    expect(readV3StoreBeforeFloor(chat, 0).worlds.size).toBe(0);
  });

  it('过滤多部位瞬态印记子句时不残留孤立身体部位尾巴，同时保留真实常驻特征', () => {
    expect(cleanBodyFragments('dense neat bite marks across face, neck, shoulder, and chest, small mole under eye'))
      .toEqual(['small mole under eye']);
    expect(cleanBodyFragments('bruises on arms, thighs, and back, athletic build'))
      .toEqual(['athletic build']);
    expect(cleanBodyFragments('average athletic build, fair skin'))
      .toEqual(['average athletic build', 'fair skin']);
  });

  it('成对发饰（twin ribbons/bows/clips/hairpins/drills）不被误杀为双胞胎克隆词，真双胞胎词仍拦截', () => {
    expect(isKinshipClonePhrase('matching twin ribbon hair ties')).toBe(false);
    expect(isKinshipClonePhrase('twin drills')).toBe(false);
    expect(isKinshipClonePhrase('twin spiral curls')).toBe(false);
    expect(isKinshipClonePhrase('twin bows')).toBe(false);
    expect(isKinshipClonePhrase('twin hairpins')).toBe(false);
    expect(isKinshipClonePhrase('identical twin sister')).toBe(true);
    expect(isKinshipClonePhrase('twin of C01')).toBe(true);
  });
});

describe('衣柜设计与当下配饰隔离', () => {
  it('首次由 observe 建档仅写入新揭晓的主衣，当前配饰不进入新套装', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: town, identityUpdates: [hero],
      events: [
        { id: 'e1', wardrobePatch: { C77: { addAccessory: ['silver ring'] } } },
        { id: 'e2', wardrobePatch: { C77: { mode: 'observe', top: 'blue blouse' } } },
      ],
    });
    expect(store.wardrobes.get('C77@W4')).toMatchObject({ activePresetId: 'O01', accessory: 'silver ring' });
    expect(store.closets.get('C77@W4')![0]).toMatchObject({ top: 'blue blouse', accessory: '' });
  });

  it.each(['', 'pearl earrings'])('补揭裙子不回写临时配饰、上衣或穿戴态（原配饰 %s）', accessory => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: town, identityUpdates: [hero],
      events: [{ id: 'e1', wardrobePatch: { C77: {
        mode: 'replace_all', top: 'white blouse', bottom: 'blue skirt', accessory,
      } } }],
    });
    store.applyStage1Delta(2, {
      events: [{ id: 'e2', wardrobePatch: { C77: {
        top: 'pink blouse', addAccessory: ['red wool scarf'], wear: { sleeves: 'rolled' },
      } } }],
    });
    store.applyStage1Delta(3, {
      events: [{ id: 'e3', wardrobePatch: { C77: {
        mode: 'observe', bottom: 'blue pleated skirt', addAccessory: ['leather gloves'],
      } } }],
    });
    const key = 'C77@W4';
    expect(store.wardrobes.get(key)?.accessory).toContain('red wool scarf, leather gloves');
    const preset = store.closets.get(key)![0];
    expect(preset).toMatchObject({ top: 'white blouse', bottom: 'blue pleated skirt', accessory });
    expect(preset.wear).toBeUndefined();
    store.applyStage1Delta(104, {
      events: [{ id: 'e4', wardrobePatch: { C77: { mode: 'use_preset', usePreset: 'O01' } } }],
    });
    expect(store.wardrobes.get(key)).toMatchObject({ top: 'white blouse', bottom: 'blue pleated skirt', accessory });
  });

  it('明确补揭配饰本身可回写，拒绝的低优先级槽不能绕道写回', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: town, identityUpdates: [hero],
      events: [
        { id: 'e1', wardrobePatch: { C77: { mode: 'replace_all', source: 'explicit', top: 'blue shirt', accessory: 'silver necklace' } } },
        { id: 'e2', wardrobePatch: { C77: { mode: 'patch', top: 'green shirt' } } },
        { id: 'e3', wardrobePatch: { C77: { mode: 'observe', source: 'template', top: 'grey shirt' } } },
        { id: 'e4', wardrobePatch: { C77: { mode: 'observe', accessory: 'silver pendant necklace', addAccessory: ['red scarf'] } } },
      ],
    });
    expect(store.closets.get('C77@W4')![0]).toMatchObject({ top: 'blue shirt', accessory: 'silver pendant necklace' });
    expect(store.wardrobes.get('C77@W4')?.accessory).toBe('silver pendant necklace, red scarf');
  });

  it('去重同物异述，保留左右、不同颜色和叠戴饰品，隔百楼仍保留围巾手套腰带', () => {
    const initial = mergeWardrobe(undefined, {
      top: 'grey shirt', accessory: 'wool scarf, black gloves, leather belt, left bracelet, pearl necklace',
    }, 1);
    const next = mergeWardrobe(initial, { addAccessory: [
      'red wool scarf', 'red scarf', 'black leather gloves', 'brown leather belt',
      'right bracelet', 'silver necklace', 'blue scarf',
    ] }, 2);
    expect(mergeWardrobe(next, {}, 103).accessory).toBe(
      'red wool scarf, black leather gloves, brown leather belt, left bracelet, pearl necklace, right bracelet, silver necklace, blue scarf',
    );
    expect(mergeWardrobe(next, { removeAccessory: ['blue scarf'] }, 104).accessory).toContain('red wool scarf');
  });
});

describe('v3.5 轻量身份', () => {
  it('保留永久别名，未初始化男角不推荐模板，有穿着时恢复完整记录', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, { world: town, identityUpdates: [
      { id: 'C06', canonical: '陈川', gender: 'boy', aliases: ['川哥'], notes: '背景'.repeat(100) },
    ] });
    const memory = store.buildStage1Memory(undefined, '川哥');
    expect(memory).toContain('C06 陈川 川哥 boy');
    expect(memory).not.toContain('背景'.repeat(20));
    expect(store.bodies.size).toBe(0);
    expect(store.buildWardrobeGuide(undefined, '川哥')).toBe('');
    const delta = store.applyStage1Delta(2, {
      identityUpdates: [{ id: 'C06', body: { body: 'old man', source: 'explicit' } }],
      events: [{ id: 'e', actors: ['川哥'], wardrobePatch: { 川哥: { top: 'blue shirt', wear: { sleeves: 'rolled' } } } }],
      shots: [{ ...shot('s', 'e', ['川哥']), viewer: '川哥', camera: 'pov' }],
    });
    expect(delta.shotSnapshots[0].viewerId).toBe('C06');
    expect(buildStage2Payload(delta.shotSnapshots[0]).viewer).toBe('陈川');
    expect(store.bodies.get('C06@W4')?.body).toBe('old man');
    expect(store.buildWardrobeGuide(undefined, '陈川')).toContain('top=blue shirt | wear={sleeves:rolled}');
  });
  it('无外貌记录的配角不稀释跨世界匹配，也不能独自选定世界', () => {
    const store = setup();
    const guests = ['C06', 'C07', 'C08'];
    const visit = (id: string, actors: string[]) => store.applyStage1Delta(3, {
      world: { id, name: '背景' + id, era: town.era }, events: [{ id: 'e', actors }],
    }).worldId;
    store.applyStage1Delta(2, { identityUpdates: guests.map(id => ({ id, canonical: '路人' + id, gender: 'boy' })) });
    expect(visit('W7', guests)).toBe('W7');
    expect(visit('W8', [...guests, 'C01'])).toBe('W4');
  });
});

describe('v3.5.1 占位升格、幽灵隔离、同场合复用、防粘滞领口与单剥胸罩', () => {
  it('目标一等编号占位公布真名且模型改写新ID时原地合并升格，完整保留原外貌与衣橱，并隔离幽灵ID坑位', () => {
    const store = new V3StoryStore();
    // F1: 未进 identityUpdates 的幽灵 C02 写进了衣橱，同时 C03 建档「目标一」含完整外貌与校服
    store.applyStage1Delta(1, {
      world: town,
      identityUpdates: [{
        id: 'C03', canonical: '目标一', aliases: ['马尾女学生'], gender: 'girl',
        body: { hair: 'jet black hair, high ponytail', eyes: 'deep black eyes', body: 'petite', extra: 'red ribbon', source: 'inferred' },
      }],
      events: [
        { id: 'e0', actors: ['C02'], wardrobePatch: { C02: { mode: 'replace_all', outer: 'beige trench coat', top: 'white sweater', bottom: 'black trousers' } } },
        { id: 'e1', actors: ['C03'], wardrobePatch: { C03: { mode: 'replace_all', presetName: '校服', top: 'white collared shirt', bottom: 'tartan mini skirt' } } },
      ],
    });
    expect(store.buildStage1Memory(undefined, '目标一', 2)).toContain('待定名占位(揭晓真名须复用C03)');

    // F3: 模型在 identityUpdates 里把真名「王韵盈」误编成 C02 且没发 body，但 aliases 含「目标一」
    const delta = store.applyStage1Delta(3, {
      identityUpdates: [{ id: 'C02', canonical: '王韵盈', aliases: ['目标一', '盈盈'], gender: 'girl' }],
      events: [{ id: 'e3', actors: ['C02'] }],
      shots: [shot('s3', 'e3', ['C02'])],
    });
    expect(delta.resolveRef('C02')).toBe('C03');
    expect(store.identities.get('C03')?.canonical).toBe('王韵盈');
    expect(store.identities.get('C03')?.aliases).toContain('目标一');
    expect(store.identities.has('C02')).toBe(false);
    expect(store.bodies.get('C03@W4')?.hair).toBe('jet black hair, high ponytail');
    expect(delta.shotSnapshots[0].characters[0].body?.hair).toBe('jet black hair, high ponytail');
    expect(delta.shotSnapshots[0].characters[0].wardrobe?.top).toBe('white collared shirt');

    // 另外注册一个全新角色请求 C02 时，避开幽灵遗留的 C02@W4 脏衣橱坑位
    store.applyStage1Delta(4, {
      identityUpdates: [{
        id: 'C02', canonical: '陈新月', gender: 'girl',
        body: { hair: 'brown bob', eyes: 'amber eyes', body: 'slim', extra: 'silver hairpin', source: 'inferred' },
      }],
    });
    expect(store.identities.has('C02')).toBe(false);
    const newGirl = [...store.identities.values()].find(p => p.canonical === '陈新月')!;
    expect(newGirl.id).not.toBe('C02');
    expect(store.closets.has(`${newGirl.id}@W4`)).toBe(false);
  });

  it('空 body 女角在记忆块与外貌导引中主动告警自愈', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: town,
      identityUpdates: [{ id: 'C05', canonical: '林空壳', gender: 'girl' }],
    });
    expect(store.buildStage1Memory(undefined, '林空壳走进教室', 2)).toContain('外貌缺失(本楼须补全C05四槽body)');
    expect(store.buildAppearanceGuide(undefined, '林空壳走进教室')).toContain('C05 林空壳');
  });

  it('同场合睡衣/居家服禁止 inferred 臆造新套，explicit 明确新款式正常建新套', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: town, identityUpdates: [hero],
      events: [{ id: 'e1', wardrobePatch: { C77: { mode: 'replace_all', source: 'inferred', top: 'light blue cotton pajama shirt', bottom: 'light blue cotton pajama pants' } } }],
    });
    // 未显式写新睡衣，模型 inferred 乱猜一套粉睡衣 -> 自动复用已有 O01 蓝睡衣
    store.applyStage1Delta(2, {
      events: [{ id: 'e2', wardrobePatch: { C77: { mode: 'replace_all', source: 'inferred', top: 'pink animal print pajama top', bottom: 'pink animal print pajama pants' } } }],
    });
    expect(store.wardrobes.get('C77@W4')?.top).toBe('light blue cotton pajama shirt');
    expect(store.closets.get('C77@W4')).toHaveLength(1);
    expect(store.buildWardrobeGuide(undefined, hero.canonical, 2)).toContain('O01');

    // 原文明写换新款式(explicit) -> 正常新建 O02
    store.applyStage1Delta(3, {
      events: [{ id: 'e3', wardrobePatch: { C77: { mode: 'replace_all', source: 'explicit', dress: 'sheer white thin strap nightgown' } } }],
    });
    expect(store.wardrobes.get('C77@W4')?.dress).toBe('sheer white thin strap nightgown');
    expect(store.closets.get('C77@W4')).toHaveLength(2);
  });

  it('collar:open 与 sleeves:rolled 不污染套装本体，use_preset 切回自动复位领口且旧档自动自愈', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: town, identityUpdates: [hero],
      events: [{ id: 'e1', wardrobePatch: { C77: { mode: 'replace_all', presetName: '校服', top: 'white shirt', bottom: 'navy skirt', wear: { collar: 'open', sleeves: 'rolled' } } } }],
    });
    expect(store.wardrobes.get('C77@W4')?.wear).toEqual({ collar: 'open', sleeves: 'rolled' });
    expect(store.closets.get('C77@W4')![0].wear).toBeUndefined();

    store.applyStage1Delta(2, {
      events: [
        { id: 'e2', wardrobePatch: { C77: { mode: 'undress_all' } } },
        { id: 'e3', wardrobePatch: { C77: { mode: 'use_preset', usePreset: 'O01' } } },
      ],
    });
    expect(store.wardrobes.get('C77@W4')?.wear).toBeUndefined();

    // 旧档快照里 closets 被污染了 collar:open，fromSnapshot 自动净化只保留 outerClosure
    const dirtySnap = store.toSnapshot();
    dirtySnap.closets![0][1][0].wear = { outerClosure: 'open', collar: 'open', sleeves: 'rolled' };
    const restored = V3StoryStore.fromSnapshot(dirtySnap, 5);
    expect(restored.closets.get('C77@W4')![0].wear).toEqual({ outerClosure: 'open' });
  });

  it('半脱胸罩(topless/no bra)从合并内衣串单剥 bra 保留 panties，穿回上衣清除 topless', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: town, identityUpdates: [hero],
      events: [
        { id: 'e1', wardrobePatch: { C77: { mode: 'replace_all', top: 'white shirt', bottom: 'navy skirt', innerwear: 'cute white bra and panties' } } },
        { id: 'e2', wardrobePatch: { C77: { mode: 'patch', clearSlots: ['top', 'bottom'], state: ['topless'] } } },
      ],
    });
    expect(store.wardrobes.get('C77@W4')?.innerwear).toBe('cute white panties');
    expect(store.wardrobes.get('C77@W4')?.state).toContain('topless');
    // 原衣柜 O01 完整保留 bra and panties 设计
    expect(store.closets.get('C77@W4')![0].innerwear).toBe('cute white bra and panties');
    // 切回 O01 穿上校服时清除残留 topless
    store.applyStage1Delta(2, {
      events: [{ id: 'e3', wardrobePatch: { C77: { mode: 'use_preset', usePreset: 'O01' } } }],
    });
    expect(store.wardrobes.get('C77@W4')?.state).not.toContain('topless');
  });

  it('v3.5.3: 误写为中文的 body 主动告警不锁死、允许纯英文覆盖自愈，且阻止中文反覆写已有英文外貌', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: town,
      identityUpdates: [{
        id: 'C06', canonical: '沈清秋', gender: 'girl',
        body: { hair: '黑色长直发，空气刘海', eyes: '琥珀色杏眼', body: '白皙肤色，纤细身材', extra: '珍珠发夹', source: 'explicit' },
      }],
    });
    // 中文脏外貌在记忆块与外貌导引中均触发自愈告警
    expect(store.buildStage1Memory(undefined, '沈清秋走进图书馆', 2)).toContain('外貌非英文待重写');
    expect(store.buildAppearanceGuide(undefined, '沈清秋走进图书馆')).toContain('C06 沈清秋');

    // 即使旧档标记了 explicit 且 4 槽非空，只要全是中文就不锁死，后续纯英文立即覆盖自愈
    store.applyStage1Delta(2, {
      identityUpdates: [{
        id: 'C06', canonical: '沈清秋', gender: 'girl',
        body: {
          hair: 'jet black hair, long straight hair, airy see-through bangs',
          eyes: 'warm amber eyes, sharp almond-shaped eyes, glossy pupils',
          body: 'young woman, fair porcelain skin, slender build',
          extra: 'pearl hairpin',
          source: 'inferred',
        },
      }],
    });
    expect(store.bodies.get('C06@W4')).toMatchObject({
      hair: 'jet black hair, long straight hair, airy see-through bangs',
      eyes: 'warm amber eyes, sharp almond-shaped eyes, glossy pupils',
      extra: 'pearl hairpin',
    });
    expect(store.buildStage1Memory(undefined, '沈清秋走进图书馆', 3)).not.toContain('外貌非英文待重写');
    expect(store.buildAppearanceGuide(undefined, '沈清秋走进图书馆')).not.toContain('老女角外貌缺失或非英文待补全');

    // 反过来：已有纯英文外貌时，绝不被后续中文 body 污染覆盖
    store.applyStage1Delta(3, {
      identityUpdates: [{
        id: 'C06', canonical: '沈清秋', gender: 'girl',
        body: { hair: '金色双马尾', eyes: '蓝色大眼', source: 'explicit' },
      }],
    });
    expect(store.bodies.get('C06@W4')?.hair).toBe('jet black hair, long straight hair, airy see-through bangs');
    expect(store.bodies.get('C06@W4')?.eyes).toBe('warm amber eyes, sharp almond-shaped eyes, glossy pupils');
  });
  it('修复成熟外貌的混合语言槽，保留已有英文维度并只提示受影响槽', () => {
    const legacy = new V3StoryStore();
    legacy.applyStage1Delta(1, {
      world: town,
      identityUpdates: [{ id: 'C06', canonical: '沈清秋', gender: 'girl' }],
    });
    legacy.bodies.set('C06@W4', {
      hair: 'black hair', eyes: 'brown eyes, 杏眼, amber eyes 琥珀色, glossy pupils',
      body: 'fair skin', extra: '珍珠发夹', source: 'explicit',
    });
    const store = V3StoryStore.fromSnapshot(legacy.toSnapshot());
    const target = '沈清秋走进图书馆';
    expect(store.buildStage1Memory(undefined, target)).toContain('外貌非英文待重写(eyes/extra');
    expect(store.buildAppearanceGuide(undefined, target)).toContain('C06 沈清秋 外貌非英文待重写[eyes/extra]');

    store.applyStage1Delta(2, {
      identityUpdates: [{
        id: 'C06', canonical: '沈清秋', gender: 'girl',
        body: { hair: 'blonde hair', eyes: 'green eyes, almond eyes, 新瞳色', extra: 'pearl hairpin', source: 'inferred' },
      }],
    });
    expect(store.bodies.get('C06@W4')).toEqual({
      hair: 'black hair', eyes: 'brown eyes, glossy pupils, almond eyes',
      body: 'fair skin', extra: 'pearl hairpin', source: 'explicit',
    });
    for (const guide of [store.buildStage1Memory(undefined, target), store.buildAppearanceGuide(undefined, target)]) {
      expect(guide).not.toContain('外貌非英文待重写');
    }

    store.applyStage1Delta(3, {
      identityUpdates: [{
        id: 'C06', canonical: '沈清秋', gender: 'girl',
        body: { eyes: 'blue eyes 蓝瞳', source: 'explicit' },
      }],
    });
    expect(store.bodies.get('C06@W4')?.eyes).toBe('brown eyes, glossy pupils, almond eyes');

    // 纯英文核心三槽完整但 extra 留空的成熟老档不应被误报成「外貌非英文待重写」
    store.applyStage1Delta(4, {
      identityUpdates: [{
        id: 'C07', canonical: '林素雅', gender: 'girl',
        body: { hair: 'black hair, short bob', eyes: 'dark brown eyes', body: 'young woman, fair skin', extra: '', source: 'explicit' },
      }],
    });
    expect(store.buildStage1Memory(undefined, '林素雅路过走廊')).not.toContain('外貌非英文待重写');
    expect(store.buildAppearanceGuide(undefined, '林素雅路过走廊')).not.toContain('C07 林素雅 外貌非英文待重写');
  });

  it.each(['observe', 'patch'] as const)('%s 用低来源英文修复当前衣槽与原预设', mode => {
    const store = new V3StoryStore();
    const apply = (floor: number, patch: NonNullable<Parameters<V3StoryStore['applyStage1Delta']>[1]['events']>[number]['wardrobePatch']) => {
      store.applyStage1Delta(floor, { world: town, events: [{ id: 'e' + floor, wardrobePatch: patch }] });
    };
    const key = 'C06@W4';
    apply(1, { C06: {
      mode: 'replace_all', source: 'explicit', presetName: '日常',
      top: '衬衫 cotton', bottom: 'navy pleated skirt', accessory: '珍珠项链',
    } });
    expect(store.closets.get(key)).toMatchObject([{ id: 'O01', top: '衬衫 cotton', accessory: '珍珠项链' }]);
    // accessory 仅在原预设中仍为中文。
    apply(2, { C06: { mode: 'patch', clearSlots: ['accessory'] } });
    apply(3, { C06: { mode, source: 'inferred', top: 'white blouse, 白衬衫', accessory: 'pearl necklace' } });
    const repaired = { top: 'white blouse', accessory: 'pearl necklace', bottom: 'navy pleated skirt', source: 'explicit' };
    expect(store.wardrobes.get(key)).toMatchObject({ ...repaired, activePresetId: 'O01' });
    expect(store.closets.get(key)).toMatchObject([{ ...repaired, id: 'O01' }]);

    apply(4, { C06: { mode: 'undress_all' } });
    apply(5, { C06: { mode: 'use_preset', usePreset: 'O01' } });
    expect(store.wardrobes.get(key)).toMatchObject({ ...repaired, activePresetId: 'O01' });
  });

});

describe('World continuity and wardrobe writes', () => {
  it.each([
    ['现代都市与社区', true],
    ['港区夜景', false],
  ] as const)('keeps the known same-era world for %s', (updatedName, nameOverlap) => {
    const store = new V3StoryStore();
    const world = { id: 'W1', name: '现代都市与校园', era: 'modern' };
    store.applyStage1Delta(1, {
      world,
      identityUpdates: [
        { ...hero, body: { hair: 'black hair', source: 'inferred' } },
        { ...actor, body: { hair: 'red hair', source: 'inferred' } },
        { id: 'C02', canonical: '林清', gender: 'girl' },
      ],
      events: [{ id: 'old', wardrobePatch: { C01: { top: 'white blouse' }, C02: { top: 'pink cardigan' } } }],
    });
    store.applyStage1Delta(2, {
      world: { id: 'W2', name: '别处', era: 'modern' },
      identityUpdates: [{ id: 'C03', canonical: '林夕', body: { hair: 'brown hair', source: 'inferred' } }],
    });
    const visible = nameOverlap ? ['C77'] : ['C01', 'C02', 'C03'];
    const result = store.applyStage1Delta(3, {
      world: { ...world, name: updatedName },
      events: [{ id: 'e' }], shots: [shot('s', 'e', visible)],
    });
    expect(result.worldId).toBe('W1');
    expect(store.worlds.get('W1')?.name).toBe(world.name);
    expect(store.worlds.size).toBe(2);
    if (nameOverlap) expect(result.shotSnapshots[0].characters[0].body).toMatchObject({ hair: 'black hair' });
    else expect(result.shotSnapshots[0].characters).toMatchObject([
      { body: { hair: 'red hair', source: 'inferred' }, wardrobe: { top: 'white blouse' } },
      { wardrobe: { top: 'pink cardigan' } }, { body: { hair: 'brown hair' }, wardrobe: null },
    ]);
  });

  it('does not merge worlds whose names share only a generic era prefix', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, { world: { id: 'W1', era: 'modern', name: '现代校园' } });
    const next = store.applyStage1Delta(2, { world: { id: 'W1', era: 'modern', name: '现代港口' } });
    expect(next.worldId).not.toBe('W1');
  });

  it('uses the last active body before explicit fallbacks and keeps world-specific records independent', () => {
    const store = setup();
    const visit = (floor: number, id: string, era: string, hair?: string) => store.applyStage1Delta(floor, {
      world: { id, era },
      events: [{ id: 'e', ...(hair && { bodyPatch: { C77: { hair, source: 'inferred' } } }) }],
      shots: [shot('s', 'e')],
    }).shotSnapshots[0].characters[0];
    expect(visit(2, 'W5', 'modern', 'silver hair').body?.hair).toBe('silver hair');
    expect(visit(3, 'W6', 'scifi').body?.hair).toBe('silver hair');
    expect(visit(4, 'W7', 'ancient_wuxia').body?.hair).toBe('黑发');
    expect(store.bodies.has('C77@W6')).toBe(false);
    expect(store.bodies.has('C77@W7')).toBe(false);
    expect(visit(5, 'W4', town.era).body?.hair).toBe('黑发');
    expect(visit(6, 'W5', 'modern').body?.hair).toBe('silver hair');
  });

  it.each([
    ['modern', 'replace_all', 'blue dress', 'blue short-sleeved knee-length dress'],
    ['ancient_wuxia', 'patch', 'blue dress', 'blue long-sleeved traditional robe dress'],
    ['medieval_fantasy', 'observe', 'blue dress', 'blue laced-bodice long dress'],
    ['scifi', 'replace_all', 'blue dress', 'blue fitted techwear dress'],
    ['', 'observe', 'dress', 'short-sleeved knee-length dress'],
  ] as const)('persists a silhouette for %s / %s and reuses it', (era, mode, dress, expected) => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1', era },
      identityUpdates: [hero],
      events: [{ id: 'e', wardrobePatch: { C77: { mode, dress } } }],
    });
    const preset = store.closets.get('C77@W1')?.[0];
    expect(preset?.dress).toBe(expected);
    expect(store.wardrobes.get('C77@W1')?.dress).toBe(expected);
    const { shotSnapshots } = store.applyStage1Delta(2, {
      events: [{ id: 'e', wardrobePatch: { C77: { mode: 'use_preset', usePreset: preset!.id } } }],
      shots: [shot('s', 'e')],
    });
    expect(shotSnapshots[0].characters[0].wardrobe?.dress).toBe(expected);
  });

  it.each(['blue sundress', 'shirt dress', 'blue midi dress', 'sweater dress', 'pleated dress', 'cheongsam', '蓝色连衣裙'])(
    'preserves an already specific or non-English dress (%s)', dress => {
      expect(mergeWardrobe(undefined, { dress }, 1).dress).toBe(dress);
    },
  );

  it('preserves a detailed dress when a later observation repeats only its color', () => {
    const detailed = mergeWardrobe(undefined, { dress: 'blue pleated sleeveless midi dress' }, 1);
    expect(mergeWardrobe(detailed, { mode: 'observe', dress: 'blue dress' }, 2).dress).toBe(detailed.dress);
  });

  it('expires lower exposure after two floors and clears it sooner on a new daily outfit', () => {
    const state = ['briefs lowered', 'pants down', 'shorts down', 'wet panties', 'erect', 'erect penis', 'hair down'];
    const previous = mergeWardrobe(undefined, { top: 'white blouse', state }, 1);
    expect(mergeWardrobe(previous, { accessory: 'red bow' }, 2).state).toEqual(state);
    expect(mergeWardrobe(previous, {}, 3).state).toEqual(['hair down']);
    expect(mergeWardrobe(previous, { top: 'white shirt', bottom: 'dark jeans' }, 2).state).toEqual(['hair down']);
    expect(mergeWardrobe(previous, { top: 'white shirt', bottom: 'dark jeans', state: ['pants down'] }, 2).state)
      .toEqual(['pants down']);
  });
});

it('diagnoses duplicate snapshot entries without overwriting evidence', () => {
  const snap = setup().toSnapshot();
  snap.identities.push(snap.identities[0]);
  snap.bodies.push(snap.bodies[0]);
  snap.wardrobes.push(snap.wardrobes[0]);
  const [key, wardrobe] = snap.wardrobes[0];
  wardrobe.activePresetId = 'missing';
  const [owner, presets] = snap.closets![0];
  presets.push(presets[0]);
  const before = JSON.stringify(snap);
  expect(diagnoseSnapshotIntegrity(snap)).toMatchObject({
    duplicateIdentityIds: [snap.identities[0][0]], duplicateBodyKeys: [snap.bodies[0][0]],
    duplicateWardrobeKeys: [key], duplicatePresetIds: [{ key: owner, id: presets[0].id }],
    danglingActivePresetIds: expect.arrayContaining([{ key, id: 'missing' }]),
  });
  expect(JSON.stringify(snap)).toBe(before);
});

describe('衣层、开合与单件污损', () => {
  const vest = 'cream cable-knit v-neck school sweater vest';
  const shirt = 'white collared long-sleeve shirt';
  it.each(['pullover sweater vest', 'pullover sweater', 'non-zip hoodie'])('%s 不存开合', outer => {
    expect(mergeWardrobe(undefined, { outer, wear: { outerClosure: 'open', sleeves: 'rolled' } }, 1).wear).toEqual({ sleeves: 'rolled' });
  });
  it.each(['zip-up hoodie', 'zippered hoodie', 'red cardigan'])('%s 保留开合', outer => {
    expect(mergeWardrobe(undefined, { outer, wear: { outerClosure: 'open' } }, 1).wear?.outerClosure).toBe('open');
  });
  it('同色简称恢复原内搭，污损归到外层', () => {
    const old = mergeWardrobe(undefined, { outer: vest, top: shirt, slotConditions: { outer: ['dirty'] } }, 1);
    const next = mergeWardrobe(old, { top: 'cream sweater vest', slotConditions: { top: ['wet'] } }, 2);
    expect(next.top).toBe(shirt);
    expect(next.slotConditions).toEqual({ outer: ['dirty', 'wet'] });
    expect(mergeWardrobe(undefined, { outer: vest, top: vest }, 1).top).toBe('');
    expect(mergeWardrobe(undefined, { outer: vest, top: vest + ', ' + shirt }, 1).top).toBe(shirt);
    expect(mergeWardrobe(undefined, { outer: vest, top: 'blue sweater vest' }, 1).top).toBe('blue sweater vest');
  });
  it('旧档同步清理历史和预设', () => {
    const snap = new V3StoryStore().toSnapshot();
    const layers = { outer: vest, top: vest, wear: { outerClosure: 'open' as const } };
    const outfit = { ...mergeWardrobe(undefined, {}, 1), ...layers, lastClothed: { outer: vest, top: vest } };
    snap.wardrobes.push(['C01', outfit]);
    snap.closets = [['C01', [{ ...outfit, id: 'O01', source: 'explicit', occasion: 'daily', name: 'school' }]]];
    const restored = V3StoryStore.fromSnapshot(snap);
    const active = restored.wardrobes.get('C01')!;
    expect(active.top).toBe('');
    expect(active.lastClothed?.top).toBe('');
    expect(active.wear).toBeUndefined();
    expect(restored.closets.get('C01')![0].wear).toBeUndefined();
    expect(restored.closets.get('C01')![0].top).toBe('');
  });
  it('换衣先解绑旧污损，再接收新污损，空槽不挂污损', () => {
    const old = mergeWardrobe(undefined, { top: shirt, slotConditions: { top: ['dirty'] } }, 1);
    const next = mergeWardrobe(old, { top: 'blue silk blouse', slotConditions: { top: ['wet'], bottom: ['wet'] } }, 2);
    expect(next.slotConditions).toEqual({ top: ['wet'] });
    expect(mergeWardrobe(next, { top: shirt }, 3).slotConditions).toBeUndefined();
    expect(old.slotConditions).toEqual({ top: ['dirty'] });
  });
});
