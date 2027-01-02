import { describe, expect, it } from 'vitest';
import {
  isOffFrameLowerGarmentState,
  compilePartialTopCollar,
  compileWardrobeForFrame,
  isBackViewFrame,
  isConflictingMotionGarment,
  isOuterClosedOverTop,
  resolveGarmentOwnership,
  sanitizeNlClothingConflicts,
  sanitizeSceneClothingConflicts,
} from './clothingCompiler';
import { isPureInnerwear, isPureLegwear, mergeWardrobe } from './storyStore';

describe('必见衣物和唯一归属', () => {
  it('必见鞋袜进入核心队列，普通画幅裁剪、脱下的鞋与预算仍然有效', () => {
    const wardrobe = mergeWardrobe(undefined, {
      top: 'white collared linen shirt with fitted cuffs and fine silver buttons',
      bottom: 'navy blue pleated ankle length cotton skirt with embroidered floral details',
      legwear: 'white ribbed socks', footwear: 'black leather lace up shoes', accessory: 'wide silk ribbon',
    }, 1);
    const input = {
      wardrobe, garmentItemsBySlot: { top: [wardrobe.top], bottom: [wardrobe.bottom], footwear: [wardrobe.footwear],
        legwear: [wardrobe.legwear], accessory: [wardrobe.accessory] },
      framing: 'full body', footFocus: false, backView: false, isUndressed: false, lowerBare: false,
      visibilityCues: [], motionCues: [], castCount: 3,
    };
    expect(compileWardrobeForFrame(input).tags).not.toContain(wardrobe.footwear);
    const requiredSlots = ['footwear', 'legwear'] as const;
    const visible = compileWardrobeForFrame({ ...input, requiredSlots });
    expect(visible.tags).toEqual(expect.arrayContaining([wardrobe.legwear, wardrobe.footwear]));
    expect(visible.budgetTrimmed).toContain(wardrobe.accessory);
    expect(compileWardrobeForFrame({ ...input, requiredSlots, framing: 'upper body' }).tags).not.toContain(wardrobe.footwear);
    expect(compileWardrobeForFrame({ ...input, requiredSlots, visibilityCues: ['shoes removed'] }).tags).not.toContain(wardrobe.footwear);
  });

  it('搭档外套操作不会打开本人的闭合外套', () => {
    const wear = { outerClosure: 'closed' } as const;
    for (const cue of ["taking off another's coat", "removing the partner's coat", "helping remove another's coat"]) {
      expect(isOuterClosedOverTop('closed navy coat', wear, [cue])).toBe(true);
    }
    expect(isOuterClosedOverTop('closed navy coat', wear, ['taking off coat'])).toBe(false);
    expect(isOuterClosedOverTop('closed navy jacket', wear, ['taking off coat'])).toBe(true);
  });

  it('明确唯一搭档外套才改接触归属，保留环境道具并保持幂等', () => {
    const scene = Object.freeze(['coat', 'coat rack', 'coat hanging on chair', 'discarded jacket', 'folded coat on table', 'clothing store']);
    const a = { id: 'A', wardrobe: mergeWardrobe(undefined, { top: 'white shirt' }, 1),
      tags: Object.freeze(['hands on coat', 'helping remove coat']), visibleClothing: ['white shirt'] };
    const b = { id: 'B', wardrobe: mergeWardrobe(undefined, { outer: 'navy coat' }, 1), tags: [], visibleClothing: ['navy coat'] };
    const resolved = resolveGarmentOwnership(scene, [a, b]);
    expect(resolved.scene).toEqual(scene.slice(1));
    expect(resolved.actors[0].tags).toEqual(["hands on another's coat", "helping remove another's coat"]);
    expect(resolved.repaired).toEqual(['A']);
    expect(resolveGarmentOwnership(resolved.scene, resolved.actors)).toMatchObject({ scene: resolved.scene, actors: resolved.actors, repaired: [] });
    expect(a.tags).toEqual(['hands on coat', 'helping remove coat']);
  });

  it('不猜测双方同穿、衣橱未知、外套未穿或自持衣物', () => {
    const a = { id: 'A', wardrobe: mergeWardrobe(undefined, { top: 'white shirt' }, 1), tags: ['pulling jacket'], visibleClothing: [] };
    const b = { id: 'B', wardrobe: mergeWardrobe(undefined, { outer: 'navy jacket' }, 1), tags: [], visibleClothing: ['navy jacket'] };
    const cases = [
      [{ ...a, wardrobe: b.wardrobe }, b], [{ ...a, wardrobe: null }, b],
      [{ ...a, tags: ['carrying jacket', 'pulling jacket'] }, b], [a, { ...b, visibleClothing: [] }],
      [a, { ...b, partial: true }], [a, { ...b, wardrobe: { ...b.wardrobe, wear: { outerPlacement: 'waist' as const } } }],
    ];
    for (const cast of cases) {
      expect(resolveGarmentOwnership(['jacket'], cast)).toMatchObject({ scene: ['jacket'], actors: cast, repaired: [] });
    }
  });
});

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

    // v3.5.5: 搭档为轻量男配（wardrobe=null）且动作含 taking off coat 时，同样把女方 hands on coat 归属到对方并清 Base 裸 coat
    const lightPartner = resolveGarmentOwnership(
      ['1girl', '1boy', 'entryway', 'coat'],
      [
        {
          id: 'C08',
          tags: ['standing', 'hands on coat', 'soft beige knit loungewear top'],
          wardrobe: {
            outer: '', dress: '', top: 'soft beige knit loungewear top', bottom: 'casual pants',
            legwear: '', footwear: '', innerwear: '', accessory: '', state: [], updatedAt: 1,
          },
          visibleClothing: ['soft beige knit loungewear top'],
        },
        {
          id: 'C10',
          tags: ['standing', 'back turned', 'taking off coat'],
          wardrobe: null,
          visibleClothing: [],
        },
      ],
    );
    expect(lightPartner.repaired).toEqual(['C08']);
    expect(lightPartner.actors[0].tags).toContain("hands on another's coat");
    expect(lightPartner.scene).not.toContain('coat');
  });
});

describe('Wardrobe crop and coverage', () => {
  const wardrobe = mergeWardrobe(undefined, {
    bottom: 'blue skirt', legwear: 'ankle socks, crew socks, short socks, socks, thighhighs, garter straps',
    footwear: 'white sneakers, brown loafers',
  }, 1);
  const input = {
    wardrobe,
    garmentItemsBySlot: {
      bottom: [wardrobe.bottom], legwear: wardrobe.legwear.split(', '), footwear: wardrobe.footwear.split(', '),
    },
    framing: 'cowboy shot', footFocus: false, backView: false, isUndressed: false, lowerBare: false,
    visibilityCues: [], motionCues: [], castCount: 1,
  };

  it('crops only short socks and shoes in a cowboy shot, and retains them for an explicit foot view', () => {
    const cropped = compileWardrobeForFrame(input);
    expect(cropped.tags).toEqual(['blue skirt', 'topless', 'thighhighs', 'garter straps']);
    expect(cropped.visibility).toContainEqual(expect.objectContaining({ slot: 'legwear', level: 'PARTIAL' }));
    for (const override of [{ framing: 'full body' }, { footFocus: true }, { requiredSlots: ['footwear', 'legwear'] as const }]) {
      expect(compileWardrobeForFrame({ ...input, ...override }).tags).toEqual(expect.arrayContaining([
        'ankle socks', 'crew socks', 'short socks', 'socks', 'thighhighs', 'garter straps', 'white sneakers', 'brown loafers',
      ]));
    }
  });

  it('uses medium wardrobe clipping for a pair without framing', () => {
    const { tags } = compileWardrobeForFrame({ ...input, framing: '', castCount: 2 });
    expect(tags).toContain('ankle socks');
    expect(tags).not.toContain('white sneakers');
  });

  it.each(['bra', 'camisole'])('keeps an upper %s from being classified as topless', innerwear => {
    expect(compileWardrobeForFrame({ ...input, framing: 'close-up', wardrobe: { ...wardrobe, innerwear },
      garmentItemsBySlot: { ...input.garmentItemsBySlot, innerwear: [innerwear] } }).tags).not.toContain('topless');
  });

  it('keeps shorts when the bath towel is held instead of worn', () => {
    const wardrobe = mergeWardrobe(undefined, {
      outer: 'bath towel', bottom: 'gym shorts', wear: { outerPlacement: 'held' },
    }, 1);
    const { tags } = compileWardrobeForFrame({
      ...input, wardrobe, garmentItemsBySlot: { outer: [wardrobe.outer], bottom: [wardrobe.bottom] },
    });
    expect(tags).toEqual(expect.arrayContaining(['holding bath towel', 'gym shorts']));
  });

  it('treats a towel and stale skirt in the same bottom slot as mutually exclusive', () => {
    const bottom = 'towel wrapped around waist, blue skirt';
    const withTowel = { ...input, wardrobe: { ...wardrobe, bottom },
      garmentItemsBySlot: { ...input.garmentItemsBySlot, bottom: bottom.split(', ') } };
    const cropped = compileWardrobeForFrame(withTowel);
    expect(cropped.tags).toContain('towel wrapped around waist');
    expect(cropped.tags).not.toContain('blue skirt');
    expect(compileWardrobeForFrame({ ...withTowel, motionCues: ['wearing a towel wrapped around waist over a blue skirt'] }).tags)
      .toContain('blue skirt');
  });
});

it('recognizes lower garment states independently of word order', () => {
  for (const tag of ['skirt unbuttoned', 'unbuttoned skirt', 'unzipped trousers', 'unzipped pants',
    'wet leggings', 'sweatpants down', 'stained track pants', 'unzipped shorts', 'unzipped skirt', 'wet panties', 'panties wet', 'damp panties', 'soaked panties',
    'panties stained', 'panties aside', 'skirt lifted', 'lifted skirt', 'pants down', 'shorts down']) {
    expect(isOffFrameLowerGarmentState(tag), tag).toBe(true);
  }
  for (const tag of ['folding wet leggings', 'showing stained shorts', 'washing wet pants', 'drying damp panties', 'hanging wet skirt', 'holding skirt', 'carrying wet trousers', "helping remove another's coat", 'unzipped jacket', 'unzipped bag']) {
    expect(isOffFrameLowerGarmentState(tag), tag).toBe(false);
  }
});
import { classifyOuterStructure, compileOuterWithWear, isSignatureUniformAccessory } from './clothingCompiler';

it.each(['vest', 'sweater vest', 'cable-knit vest', 'knit vest', 'pullover', 'hoodie', 'sweatshirt', 'capelet', 'shawl', 'cloak', 'poncho', 'outerwear'])('非开合外衣 %s', tag => {
  for (const outerClosure of ['open', 'closed'] as const) expect(compileOuterWithWear([tag], { outerClosure }, []).tags).toEqual([tag]);
});
it('区分西装背心扣件与开衫，位置优先于开合', () => {
  expect(classifyOuterStructure('waistcoat')).toBe('tailoredVest');
  expect(classifyOuterStructure('knit cardigan')).toBe('cardigan');
  expect(compileOuterWithWear(['suit vest'], { outerClosure: 'closed' }, []).tags).toEqual(['suit vest']);
  expect(compileOuterWithWear(['tailored vest', 'gold buttons'], { outerClosure: 'closed' }, []).tags).toContain('buttoned vest');
  expect(compileOuterWithWear(['waistcoat'], { outerClosure: 'open' }, []).tags).toContain('open vest');
  expect(compileOuterWithWear(['coat'], { outerClosure: 'open', outerPlacement: 'held' }, []).tags).toEqual(['holding coat']);
  expect(isOffFrameLowerGarmentState('skirt held down')).toBe(true);
});
it('制服领饰仅保护第一件可见项', () => {
  const accessory = ['striped navy school necktie', 'school ribbon tie', 'red ribbon'];
  for (const tag of ['bow', 'ribbon', 'scarf', 'blue necktie']) expect(isSignatureUniformAccessory(tag)).toBe(false);
  const wardrobe = mergeWardrobe(undefined, { accessory: accessory.join(', ') }, 1);
  const input = { wardrobe, garmentItemsBySlot: { accessory }, framing: 'upper body', footFocus: false,
    backView: false, isUndressed: false, lowerBare: false, visibilityCues: [], motionCues: [], castCount: 1 };
  expect(compileWardrobeForFrame(input).accessories).toEqual(accessory.slice(1));
  expect(compileWardrobeForFrame({ ...input, backView: true }).tags).not.toContain(accessory[0]);
});
it.each(['under covers', 'tucked under blanket', 'blanket covering lower body', 'blanket pulled to chest', 'under blanket'])(
  '%s 遮住腰部和下身，保留上身', cue => {
    const wardrobe = mergeWardrobe(undefined, { top: 'white shirt', bottom: 'black skirt', footwear: 'red boots', legwear: 'white socks' }, 1);
    const input = {
      wardrobe, garmentItemsBySlot: { top: [wardrobe.top], bottom: [wardrobe.bottom], footwear: [wardrobe.footwear],
        legwear: [wardrobe.legwear], accessory: ['brown belt', 'silver necklace'] },
      framing: 'full body', footFocus: false, backView: false, isUndressed: false, lowerBare: false,
      visibilityCues: [cue], motionCues: [], castCount: 1,
    };
    const covered = compileWardrobeForFrame(input);
    expect(covered.tags).toContain('white shirt');
    expect([...covered.tags, ...covered.accessories].join(', ')).not.toMatch(/skirt|boots|socks|belt/);
    expect(compileWardrobeForFrame({ ...input, motionCues: ['legs exposed'] }).tags).toContain('black skirt');
  });
