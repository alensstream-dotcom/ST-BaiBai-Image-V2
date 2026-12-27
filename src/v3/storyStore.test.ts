import { describe, expect, it } from 'vitest';
import {
  BBI_V3_STATE_EXTRA_KEY, buildStage2Payload, isGenericGarment, makeV3FloorStateExtra, mergeWardrobe,
  readV3FloorState, readV3StoreBeforeFloor, V3StoryStore,
} from './storyStore';
import type { IdentityUpdateInput, Stage1EventInput, Stage1ShotInput, WorldRecord } from './types';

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

describe('世界与人物归并', () => {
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
    expect(shotSnapshots[0].characters[0]).toMatchObject({ wardrobe: null, body: null });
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
      .toEqual(mergeWardrobe(undefined, {}, 3));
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
});
