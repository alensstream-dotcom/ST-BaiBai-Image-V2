import { describe, expect, it } from 'vitest';
import {
  buildWardrobeTemplateSuggestions,
  collectOccupiedWardrobeTraits,
  getWardrobeTemplateById,
  inferOccasionFromContext,
  inferSeasonFromContext,
  normalizeWardrobeEra,
  pickWardrobeTemplates,
  WARDROBE_TEMPLATES,
} from './wardrobePool';
import { mergeWardrobe } from './storyStore';
import type { WardrobeRecord } from './types';

describe('wardrobePool 本地分时代 × 分场合 × 分季节穿搭池 (180+ 套)', () => {
  it('总池超过 180 套、ID 全唯一、四大时代男女模板纯净无跨时代串戏词', () => {
    expect(WARDROBE_TEMPLATES.length).toBeGreaterThanOrEqual(180);
    const ids = WARDROBE_TEMPLATES.map(t => t.id);
    expect(new Set(ids).size).toBe(ids.length);

    const eras = ['modern', 'ancient_wuxia', 'medieval_fantasy', 'scifi'] as const;
    for (const era of eras) {
      const girls = WARDROBE_TEMPLATES.filter(t => t.era === era && t.gender === 'girl');
      const boys = WARDROBE_TEMPLATES.filter(t => t.era === era && t.gender === 'boy');
      expect(girls.length).toBeGreaterThanOrEqual(8);
      expect(boys.length).toBeGreaterThanOrEqual(4);
    }

    const ancient = WARDROBE_TEMPLATES.filter(t => t.era === 'ancient_wuxia');
    for (const tpl of ancient) {
      const joined = [tpl.outer, tpl.dress, tpl.top, tpl.bottom, tpl.footwear, tpl.accessory].filter(Boolean).join(' ').toLowerCase();
      expect(joined).not.toMatch(/\b(?:jeans|hoodie|sneakers|blazer|t-?shirt|led|cyber)\b/);
    }

    const medieval = WARDROBE_TEMPLATES.filter(t => t.era === 'medieval_fantasy');
    for (const tpl of medieval) {
      const joined = [tpl.outer, tpl.dress, tpl.top, tpl.bottom, tpl.footwear, tpl.accessory].filter(Boolean).join(' ').toLowerCase();
      expect(joined).not.toMatch(/\b(?:jeans|hoodie|sneakers|blazer|t-?shirt|led|cyber)\b/);
    }
  });

  it('正确归一时代、推断 10 大场合与四季气候', () => {
    expect(normalizeWardrobeEra('古风仙侠')).toBe('ancient_wuxia');
    expect(normalizeWardrobeEra('medieval_fantasy')).toBe('medieval_fantasy');
    expect(normalizeWardrobeEra('赛博朋克科幻')).toBe('scifi');
    expect(normalizeWardrobeEra('现代都市')).toBe('modern');

    expect(inferOccasionFromContext('下午在教室里上数学课')).toBe('school');
    expect(inferOccasionFromContext('体育课在操场跑完八百米')).toBe('gym');
    expect(inferOccasionFromContext('海滩边海风轻拂大家准备下水游泳')).toBe('swim');
    expect(inferOccasionFromContext('夏日花火大会祭典逛神社摊位')).toBe('japanese');
    expect(inferOccasionFromContext('漫展上的女仆咖啡馆活动')).toBe('theme');
    expect(inferOccasionFromContext('会议室里正在开季度汇报会')).toBe('work');
    expect(inferOccasionFromContext('洗完澡换上睡衣准备就寝')).toBe('sleep');
    expect(inferOccasionFromContext('周末在步行街喝奶茶')).toBe('daily');

    expect(inferSeasonFromContext('盛夏烈日炎热蝉鸣不断')).toBe('summer');
    expect(inferSeasonFromContext('大雪纷飞的寒冬街头寒风刺骨')).toBe('winter');
    expect(inferSeasonFromContext('深秋微凉的银杏大道')).toBe('spring_autumn');
    expect(inferSeasonFromContext('室内大厅举办活动')).toBe('any');
  });

  it('按季节精准选装：酷暑绝不推大衣，寒冬绝不推夏裙，且同批 3 套彼此不撞色', () => {
    const summerPicks = pickWardrobeTemplates({ era: 'modern', gender: 'girl', occasion: 'daily', season: 'summer' }, 3);
    expect(summerPicks).toHaveLength(3);
    expect(summerPicks.every(t => t.season === 'summer')).toBe(true);
    expect(new Set(summerPicks.map(t => t.primaryColor)).size).toBe(3);

    const winterPicks = pickWardrobeTemplates({ era: 'modern', gender: 'girl', occasion: 'daily', season: 'winter' }, 3);
    expect(winterPicks).toHaveLength(3);
    expect(winterPicks.every(t => t.season === 'winter')).toBe(true);
    expect(new Set(winterPicks.map(t => t.primaryColor)).size).toBe(3);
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
      season: 'spring_autumn',
      usedColors,
      usedSilhouettes,
      seedKey: 'C03',
    }, 2);
    expect(picked).toHaveLength(2);
    expect(picked[0].primaryColor).not.toBe('light blue');
    expect(picked[0].primaryColor).not.toBe('cream');
    expect(picked[0].primaryColor).not.toBe(picked[1].primaryColor);
    expect(getWardrobeTemplateById(picked[0].id)).toEqual(picked[0]);
  });

  it('184 套扩容后注入给 LLM 的单次参考块依然精简紧凑，零上下文膨胀', () => {
    const suggestion = buildWardrobeTemplateSuggestions({
      worldId: 'W1',
      world: { id: 'W1', name: '青岚修仙界', era: 'ancient_wuxia', dressCode: '古风汉服', summary: '' },
      wardrobes: new Map(),
      targetText: '竹林小径上走来两位陌生弟子',
      needGirlCount: 2,
      needBoyCount: 1,
    });
    expect(suggestion).toContain('ancient_wuxia');
    expect(suggestion).toMatch(/AG_D\d\d/);
    expect(suggestion).toMatch(/AB_D\d\d/);
    // 即便底池 184 套，单次只吐 2 女 + 2 男共 4 行参考，字符控制在 800 字以内
    expect(suggestion.length).toBeLessThan(900);

    const yukataSuggest = buildWardrobeTemplateSuggestions({
      worldId: 'W2',
      world: { id: 'W2', name: '现代东京', era: 'modern', dressCode: '', summary: '' },
      wardrobes: new Map(),
      targetText: '盛夏夜晚的花火大会祭典神社前人头攒动',
      needGirlCount: 2,
      needBoyCount: 1,
    });
    expect(yukataSuggest).toContain('modern/japanese/summer');
    expect(yukataSuggest).toContain('MG_J');
  });
});
