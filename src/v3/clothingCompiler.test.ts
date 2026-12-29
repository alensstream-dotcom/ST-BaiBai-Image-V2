import { describe, expect, it } from 'vitest';
import {
  compilePartialTopCollar,
  compileWardrobeForFrame,
  isBackViewFrame,
  isConflictingMotionGarment,
  sanitizeNlClothingConflicts,
  sanitizeSceneClothingConflicts,
} from './clothingCompiler';
import { isPureInnerwear, isPureLegwear, mergeWardrobe } from './storyStore';

describe('clothingCompiler 分层遮挡、穿戴态与全通道冲突清洗', () => {
  it('外套闭合时将内搭降级为 PARTIAL 露领口，无领内搭则 HIDDEN', () => {
    expect(compilePartialTopCollar('white ribbed turtleneck sweater')).toBe('white turtleneck collar');
    expect(compilePartialTopCollar('ivory collared blouse with red ribbon')).toContain('ivory blouse collar');
    expect(compilePartialTopCollar('black cotton t-shirt')).toBe('');

    const closedWardrobe = mergeWardrobe(undefined, {
      outer: 'light blue belted trench coat',
      top: 'white ribbed turtleneck sweater',
      bottom: 'gray pleated skirt',
      footwear: 'brown leather ankle boots',
      wear: { outerClosure: 'closed', outerPlacement: 'worn' },
    }, 1);

    const res = compileWardrobeForFrame({
      wardrobe: closedWardrobe,
      garmentItemsBySlot: {
        outer: [closedWardrobe.outer],
        top: [closedWardrobe.top],
        bottom: [closedWardrobe.bottom],
        footwear: [closedWardrobe.footwear],
      },
      framing: 'full body',
      footFocus: false,
      backView: false,
      isUndressed: false,
      lowerBare: false,
      visibilityCues: [],
      motionCues: [],
      castCount: 1,
    });

    expect(res.tags).toContain('light blue belted trench coat');
    expect(res.tags).toContain('white turtleneck collar');
    expect(res.tags).not.toContain('white ribbed turtleneck sweater');
    expect(res.visibility.find(v => v.slot === 'top')).toMatchObject({
      level: 'PARTIAL',
      reason: 'occluded_by_closed_outer',
    });
  });

  it('外套敞开、系腰、搭肩或卷袖时正确编译持久穿戴态且不遮挡内搭', () => {
    const openWardrobe = mergeWardrobe(undefined, {
      outer: 'light blue belted trench coat',
      top: 'white ribbed turtleneck sweater',
      wear: { outerClosure: 'open', sleeves: 'rolled', collar: 'open' },
    }, 1);

    const openRes = compileWardrobeForFrame({
      wardrobe: openWardrobe,
      garmentItemsBySlot: { outer: [openWardrobe.outer], top: [openWardrobe.top] },
      framing: 'upper body',
      footFocus: false,
      backView: false,
      isUndressed: false,
      lowerBare: false,
      visibilityCues: [],
      motionCues: [],
      castCount: 1,
    });
    expect(openRes.tags).toContain('open coat');
    expect(openRes.tags).toContain('white ribbed turtleneck sweater');
    expect(openRes.tags).toContain('rolled-up sleeves');
    expect(openRes.tags).toContain('unbuttoned collar');

    const waistWardrobe = mergeWardrobe(openWardrobe, {
      wear: { outerPlacement: 'waist' },
    }, 2);
    const waistRes = compileWardrobeForFrame({
      wardrobe: waistWardrobe,
      garmentItemsBySlot: { outer: [waistWardrobe.outer], top: [waistWardrobe.top] },
      framing: 'full body',
      footFocus: false,
      backView: false,
      isUndressed: false,
      lowerBare: false,
      visibilityCues: [],
      motionCues: [],
      castCount: 1,
    });
    expect(waistRes.tags).toContain('light blue belted trench coat tied around waist');
    expect(waistRes.tags).toContain('white ribbed turtleneck sweater');
  });

  it('背面视角自动剥离正面领带/领结，特写自动裁剪裙长与腰带', () => {
    expect(isBackViewFrame(['from behind', 'outdoors'], ['walking away'])).toBe(true);
    expect(isBackViewFrame(['front view', 'from behind'], [])).toBe(false);

    const wardrobe = mergeWardrobe(undefined, {
      dress: 'navy ankle-length pleated school dress',
      accessory: 'red ribbon tie, cream scarf, thin brown leather belt',
    }, 1);

    const backRes = compileWardrobeForFrame({
      wardrobe,
      garmentItemsBySlot: {
        dress: [wardrobe.dress],
        accessory: ['red ribbon tie', 'cream scarf', 'thin brown leather belt'],
      },
      framing: 'full body',
      footFocus: false,
      backView: true,
      isUndressed: false,
      lowerBare: false,
      visibilityCues: [],
      motionCues: [],
      castCount: 1,
    });
    expect(backRes.tags).not.toContain('red ribbon tie');
    expect(backRes.tags).toContain('cream scarf');

    const closeRes = compileWardrobeForFrame({
      wardrobe,
      garmentItemsBySlot: {
        dress: [wardrobe.dress],
        accessory: ['red ribbon tie', 'cream scarf', 'thin brown leather belt'],
      },
      framing: 'close-up',
      footFocus: false,
      backView: false,
      isUndressed: false,
      lowerBare: false,
      visibilityCues: [],
      motionCues: [],
      castCount: 1,
    });
    expect(closeRes.tags).toContain('navy pleated school dress');
    expect(closeRes.tags).not.toContain('thin brown leather belt');
    expect(closeRes.tags).toContain('cream scarf');
  });

  it('单件槽位污损仅在对应槽位可见时输出，脱掉或裁出画面即 0 泄漏', () => {
    const wetWardrobe = mergeWardrobe(undefined, {
      outer: 'light blue trench coat',
      top: 'white knit sweater',
      bottom: 'gray pleated skirt',
      slotConditions: { outer: ['wet'], bottom: ['muddy'] },
    }, 1);

    const fullRes = compileWardrobeForFrame({
      wardrobe: wetWardrobe,
      garmentItemsBySlot: {
        outer: [wetWardrobe.outer],
        top: [wetWardrobe.top],
        bottom: [wetWardrobe.bottom],
      },
      framing: 'full body',
      footFocus: false,
      backView: false,
      isUndressed: false,
      lowerBare: false,
      visibilityCues: [],
      motionCues: [],
      castCount: 1,
    });
    expect(fullRes.tags).toContain('wet trench coat');
    expect(fullRes.tags).toContain('muddy skirt');

    // upper body 裁掉沾泥裙子后，muddy skirt 绝不泄漏
    const upperRes = compileWardrobeForFrame({
      wardrobe: wetWardrobe,
      garmentItemsBySlot: {
        outer: [wetWardrobe.outer],
        top: [wetWardrobe.top],
        bottom: [wetWardrobe.bottom],
      },
      framing: 'upper body',
      footFocus: false,
      backView: false,
      isUndressed: false,
      lowerBare: false,
      visibilityCues: [],
      motionCues: [],
      castCount: 1,
    });
    expect(upperRes.tags).toContain('wet trench coat');
    expect(upperRes.tags).not.toContain('muddy skirt');
  });

  it('全通道清洗：拦截 Base.scene、Base.nl 与 motion 的静态冲突外衣，放行一致描述与动态词', () => {
    const locked = mergeWardrobe(undefined, {
      outer: 'light blue belted trench coat',
      top: 'white ribbed turtleneck sweater',
      bottom: 'gray pleated skirt',
    }, 1);

    expect(isConflictingMotionGarment('crimson evening dress', locked, isPureInnerwear, isPureLegwear)).toBe(true);
    expect(isConflictingMotionGarment('red hoodie', locked, isPureInnerwear, isPureLegwear)).toBe(true);
    expect(isConflictingMotionGarment('trench coat hem fluttering', locked, isPureInnerwear, isPureLegwear)).toBe(false);
    expect(isConflictingMotionGarment('skirt hem swaying', locked, isPureInnerwear, isPureLegwear)).toBe(false);

    const sceneClean = sanitizeSceneClothingConflicts(
      ['indoors', 'red dress', 'warm sunlight', 'clothes rack'],
      [locked],
      true,
    );
    expect(sceneClean.tags).toEqual(['indoors', 'warm sunlight', 'clothes rack']);
    expect(sceneClean.removed).toEqual(['red dress']);

    const nlClean = sanitizeNlClothingConflicts(
      'A young woman in a crimson dress sits quietly by the sunlit window.',
      [locked],
      true,
    );
    expect(nlClean.text).toBe('A young woman sits quietly by the sunlit window.');
    expect(nlClean.removed).toHaveLength(1);

    // 与锁定衣橱一致的穿戴句必须 100% 放行！
    const nlConsistent = sanitizeNlClothingConflicts(
      'A young woman wearing a light blue trench coat stands by the window.',
      [locked],
      true,
    );
    expect(nlConsistent.text).toBe('A young woman wearing a light blue trench coat stands by the window.');
    expect(nlConsistent.removed).toHaveLength(0);
  });

  it('显式双排扣闭合大衣自动降级内搭露领口，且 3 人同框优先保底核心主衣不超 512 T5 软预算', () => {
    const winter = mergeWardrobe(undefined, {
      outer: 'camel double-breasted wool coat',
      top: 'black ribbed turtleneck',
      bottom: 'plaid tailored trousers',
      legwear: 'thick wool knit socks',
      footwear: 'polished black chelsea ankle boots',
      accessory: 'cream cashmere fringe scarf, dark brown leather gloves, vintage silver pocket watch, woven crossbody tote bag',
    }, 1);

    const res = compileWardrobeForFrame({
      wardrobe: winter,
      garmentItemsBySlot: {
        outer: [winter.outer],
        top: [winter.top],
        bottom: [winter.bottom],
        legwear: [winter.legwear],
        footwear: [winter.footwear],
        accessory: winter.accessory.split(', '),
      },
      framing: 'full body',
      footFocus: false,
      backView: false,
      isUndressed: false,
      lowerBare: false,
      visibilityCues: [],
      motionCues: [],
      castCount: 3,
    });

    expect(res.tags).toContain('camel double-breasted wool coat');
    expect(res.tags).toContain('black turtleneck collar');
    expect(res.tags).toContain('plaid tailored trousers');
    expect(res.tags).not.toContain('black ribbed turtleneck');
    // 3 人同框预算为 28 tokens，尾部低优先配饰应被裁剪以防挤爆 512 T5 窗口
    expect(res.estimatedTokens).toBeLessThanOrEqual(30);
    expect(res.tags.join(', ')).not.toContain('woven crossbody tote bag');
    expect(res.budgetTrimmed).toContain('woven crossbody tote bag');
    expect(res.budgetTrimmed).not.toContain('black ribbed turtleneck');
    expect(res.budgetTrimmed.every(tag => !res.tags.includes(tag))).toBe(true);
  });

  it('v3.5.1: upper body 裁掉下身内衣词、trousers down 放宽 high-waisted、放行帮他人脱衣动作', () => {
    const boyUpper = compileWardrobeForFrame({
      wardrobe: {
        outer: '', dress: '', top: 'casual short-sleeve t-shirt', bottom: '',
        legwear: '', footwear: '', innerwear: 'tight fitted briefs', accessory: '', state: [], updatedAt: 1,
      },
      garmentItemsBySlot: { top: ['casual short-sleeve t-shirt'], innerwear: ['tight fitted briefs'] },
      framing: 'upper body', footFocus: false, backView: false, isUndressed: false, lowerBare: false,
      visibilityCues: [], motionCues: [], castCount: 2,
    });
    expect(boyUpper.tags).toEqual(['casual short-sleeve t-shirt']);

    const girlUpperBra = compileWardrobeForFrame({
      wardrobe: {
        outer: '', dress: '', top: '', bottom: '',
        legwear: '', footwear: '', innerwear: 'cute white bra and panties', accessory: '', state: [], updatedAt: 1,
      },
      garmentItemsBySlot: { innerwear: ['cute white bra and panties'] },
      framing: 'upper body', footFocus: false, backView: false, isUndressed: false, lowerBare: false,
      visibilityCues: [], motionCues: [], castCount: 1,
    });
    expect(girlUpperBra.tags).toEqual(['cute white bra']);

    const pulledDown = compileWardrobeForFrame({
      wardrobe: {
        outer: '', dress: '', top: 'cream silk blouse', bottom: 'khaki high-waisted wide-leg trousers',
        legwear: '', footwear: '', innerwear: '', accessory: '', state: [], updatedAt: 1,
      },
      garmentItemsBySlot: { top: ['cream silk blouse'], bottom: ['khaki high-waisted wide-leg trousers'] },
      framing: 'cowboy shot', footFocus: false, backView: false, isUndressed: false, lowerBare: false,
      visibilityCues: ['trousers down'], motionCues: ['sitting on toilet', 'trousers down'], castCount: 1,
    });
    expect(pulledDown.tags).toContain('khaki wide-leg trousers');
    expect(pulledDown.tags.join(', ')).not.toContain('high-waisted');

    const locked = {
      outer: '', dress: '', top: 'cream silk blouse', bottom: 'khaki trousers',
      legwear: '', footwear: '', innerwear: '', accessory: '', state: [], updatedAt: 1,
    };
    expect(isConflictingMotionGarment('helping remove jacket', locked, isPureInnerwear, isPureLegwear)).toBe(false);
    expect(isConflictingMotionGarment('ironing pants', locked, isPureInnerwear, isPureLegwear)).toBe(false);
  });
});
