import { describe, expect, it } from 'vitest';
import {
  BBI_V3_STATE_EXTRA_KEY, buildStage2Payload, makeV3FloorStateExtra, mergeWardrobe,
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
    store.applyStage1Delta(2, { identityUpdates: [
      { id: 'C01', canonical: '艾米·李', aliases: ['艾美'] }, { id: 'C02', canonical: '林夕' },
    ], events: [{ id: 'e', wardrobePatch: { C01: { top: '大衣' } } }] });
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

describe('衣橱增量', () => {
  const base = mergeWardrobe(undefined, { outer: '外套', dress: '长裙', state: ['湿'] }, 1);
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
