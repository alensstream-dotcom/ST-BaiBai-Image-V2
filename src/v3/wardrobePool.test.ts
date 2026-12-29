import { describe, expect, it } from 'vitest';
import {
  buildWardrobeTemplateSuggestions,
  collectOccupiedWardrobeTraits,
  getWardrobeTemplateById,
  inferOccasionFromContext,
  normalizeWardrobeEra,
  pickWardrobeTemplates,
  WARDROBE_TEMPLATES,
} from './wardrobePool';
import { mergeWardrobe } from './storyStore';
import type { WardrobeRecord } from './types';

describe('wardrobePool 本地分时代穿搭池', () => {
  it('四大世界观时代均有男女模板且严格无跨时代串戏词', () => {
    const eras = ['modern', 'ancient_wuxia', 'medieval_fantasy', 'scifi'] as const;
    for (const era of eras) {
      const girls = WARDROBE_TEMPLATES.filter(t => t.era === era && t.gender === 'girl');
      const boys = WARDROBE_TEMPLATES.filter(t => t.era === era && t.gender === 'boy');
      expect(girls.length).toBeGreaterThanOrEqual(3);
      expect(boys.length).toBeGreaterThanOrEqual(1);
    }

    const ancient = WARDROBE_TEMPLATES.filter(t => t.era === 'ancient_wuxia');
    for (const tpl of ancient) {
      const joined = [tpl.outer, tpl.dress, tpl.top, tpl.bottom, tpl.footwear, tpl.accessory].filter(Boolean).join(' ').toLowerCase();
      expect(joined).not.toMatch(/\b(?:jeans|hoodie|sneakers|blazer|t-?shirt|led|cyber)\b/);
    }

    const medieval = WARDROBE_TEMPLATES.filter(t => t.era === 'medieval_fantasy');
    for (const tpl of medieval) {
      const joined = [tpl.outer, tpl.dress, tpl.top, tpl.bottom, tpl.footwear, tpl.accessory].filter(Boolean).join(' ').toLowerCase();
      expect(joined).not.toMatch(/\b(?:jeans|hoodie|sneakers|t-?shirt|led|cyber)\b/);
    }
  });

  it('正确归一时代与推断场景场合', () => {
    expect(normalizeWardrobeEra('古风仙侠')).toBe('ancient_wuxia');
    expect(normalizeWardrobeEra('medieval_fantasy')).toBe('medieval_fantasy');
    expect(normalizeWardrobeEra('赛博朋克科幻')).toBe('scifi');
    expect(normalizeWardrobeEra('现代都市')).toBe('modern');

    expect(inferOccasionFromContext('下午在教室里上数学课')).toBe('school');
    expect(inferOccasionFromContext('体育课在操场跑完八百米')).toBe('gym');
    expect(inferOccasionFromContext('会议室里正在开季度汇报会')).toBe('work');
    expect(inferOccasionFromContext('洗完澡换上睡衣准备就寝')).toBe('sleep');
    expect(inferOccasionFromContext('周末在步行街喝奶茶')).toBe('daily');
  });

  it('同世界已有角色占用主色与廓形时，新角色优先避撞色撞款', () => {
    const wardrobes = new Map<string, WardrobeRecord>();
    wardrobes.set('C01@W1', mergeWardrobe(undefined, {
      outer: 'light blue belted trench coat',
      top: 'white ribbed turtleneck sweater',
      bottom: 'charcoal wool mini skirt',
    }, 1));
    wardrobes.set('C02@W1', mergeWardrobe(undefined, {
      outer: 'cream cable-knit cardigan',
      top: 'white collared blouse',
      bottom: 'camel pleated midi skirt',
    }, 1));

    const { usedColors, usedSilhouettes } = collectOccupiedWardrobeTraits(wardrobes, 'W1');
    expect(usedColors.has('light blue')).toBe(true);
    expect(usedColors.has('cream')).toBe(true);

    const picked = pickWardrobeTemplates({
      era: 'modern',
      gender: 'girl',
      occasion: 'daily',
      usedColors,
      usedSilhouettes,
      seedKey: 'C03',
    }, 2);
    expect(picked).toHaveLength(2);
    expect(picked[0].primaryColor).not.toBe('light blue');
    expect(picked[0].primaryColor).not.toBe('cream');
    expect(getWardrobeTemplateById(picked[0].id)).toEqual(picked[0]);
  });

  it('为待初始化角色输出紧凑且带模板 ID 的参考池块', () => {
    const suggestion = buildWardrobeTemplateSuggestions({
      worldId: 'W1',
      world: { id: 'W1', name: '青岚修仙界', era: 'ancient_wuxia', dressCode: '古风汉服', summary: '' },
      wardrobes: new Map(),
      targetText: '竹林小径上走来两位陌生弟子',
      needGirlCount: 2,
      needBoyCount: 1,
    });
    expect(suggestion).toContain('ancient_wuxia');
    expect(suggestion).toMatch(/AG_D0\d/);
    expect(suggestion).toMatch(/AB_D0\d/);
  });
});
