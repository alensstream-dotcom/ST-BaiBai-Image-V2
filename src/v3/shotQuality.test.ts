import { describe, expect, it } from 'vitest';
import { analyzeShotQuality, pruneRedundantLowInfoShots } from './shotQuality';
import type { ShotSnapshot } from './types';

function makeShot(overrides: Partial<ShotSnapshot> = {}): ShotSnapshot {
  return {
    shotId: 'S1',
    eventId: 'E1',
    floor: 41,
    worldId: 'W1',
    worldEra: 'modern',
    timeline: 'present',
    pos: 'P10.1',
    location: '西餐厅餐桌',
    lighting: '暖光',
    camera: 'pov',
    viewerId: 'C01',
    shotSize: 'upper body',
    size: 'portrait',
    action: '餐桌对面坐姿，微笑交谈望向观察者',
    evidence: '她微笑着看着我聊天。',
    characters: [{ id: 'C09', canonical: '徐嫣语', gender: 'girl', body: null, wardrobe: null }],
    ...overrides,
  };
}

describe('shotQuality 低信息连拍诊断与高置信保守去重', () => {
  it('同场同人同机位同姿的两张平淡坐笑照，仅删除重复后者并保留前者', () => {
    const s1 = makeShot({ shotId: 'S1', pos: 'P100.1', action: '餐桌对面坐姿微笑望向观察者' });
    const s2 = makeShot({ shotId: 'S2', pos: 'P118.1', action: '餐桌对面坐姿开心露笑望向观察者' });
    const q = analyzeShotQuality([s1, s2]);
    expect(q.every(x => x.lowInfo)).toBe(true);
    const { kept, droppedIds } = pruneRedundantLowInfoShots([s1, s2], { minShots: 0, taskMode: 'whole' });
    expect(kept.map(s => s.shotId)).toEqual(['S1']);
    expect(droppedIds).toEqual(['S2']);
  });

  it('有明确新动作/道具/情绪爆发（如咬唇/喷水/递物）或换装/换场地时绝不误删', () => {
    const s1 = makeShot({ shotId: 'S1', action: '餐桌对面坐姿，娇羞低头轻咬下唇', evidence: '她咬紧了嘴唇' });
    const s2 = makeShot({ shotId: 'S2', action: '餐桌对面坐姿，瞪大眼把水喷向桌面', evidence: '一口水喷了出来' });
    const s3 = makeShot({ shotId: 'S3', location: '服装店试衣间', action: '试衣间门前站姿微笑' });
    const { kept, droppedIds } = pruneRedundantLowInfoShots([s1, s2, s3], { minShots: 0, taskMode: 'whole' });
    expect(kept.map(s => s.shotId)).toEqual(['S1', 'S2', 'S3']);
    expect(droppedIds).toEqual([]);
  });

  it('尊重用户 minShots 与 slot/focus 任务模式，不跌破下限', () => {
    const s1 = makeShot({ shotId: 'S1' });
    const s2 = makeShot({ shotId: 'S2' });
    expect(pruneRedundantLowInfoShots([s1, s2], { minShots: 2, taskMode: 'whole' }).kept).toHaveLength(2);
    expect(pruneRedundantLowInfoShots([s1, s2], { minShots: 0, taskMode: 'focus' }).kept).toHaveLength(2);
  });
});
