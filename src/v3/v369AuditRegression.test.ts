import { describe, expect, it } from 'vitest';
import { repairInteractionTag, normalizeInteractionTag } from '@/autoTag/protocol';
import { ensureHairContour, hasHairContour } from './appearancePool';
import { composeFrameFromSnapshot, normalizeClassroomHandRaise } from './composer';
import { pruneRedundantLowInfoShots } from './shotQuality';
import { buildV3SegmentedStory } from './segmenter';
import { prepareTargetText } from '@/autoTag/clean';
import { isNonPermanentExtra, isUpperInnerSlotTag, stableStateTags, V3StoryStore } from './storyStore';
import type { ShotSnapshot, SingleVisualShot, WardrobeRecord } from './types';

function makeWardrobe(over: Partial<WardrobeRecord> = {}): WardrobeRecord {
  return {
    outer: '', dress: '', top: '', bottom: '', legwear: '', footwear: '', innerwear: '', accessory: '',
    state: [], updatedAt: 1, ...over,
  };
}

function compose(snapshot: ShotSnapshot, visual: SingleVisualShot, story = '') {
  const segmented = buildV3SegmentedStory(prepareTargetText(story || snapshot.evidence || snapshot.action || '正文。', []).segments);
  return composeFrameFromSnapshot(snapshot, visual, {
    nlOn: true,
    lockedSize: null,
    resolveRef: ref => ref,
    segmented,
  });
}

describe('v3.6.9 real 36-floor audit regressions', () => {
  it('Bug 1: hides camisole/slip/tank inside innerwear under intact shirt while keeping camisole in top visible', () => {
    expect(isUpperInnerSlotTag('white cotton camisole')).toBe(true);
    expect(isUpperInnerSlotTag('silk slip')).toBe(true);
    expect(isUpperInnerSlotTag('white tank top')).toBe(true);
    expect(isUpperInnerSlotTag('half slip')).toBe(false);
    expect(isUpperInnerSlotTag('silk undershirt')).toBe(false);

    const shot: ShotSnapshot = {
      shotId: 'S1', eventId: 'E1', timeline: 'present', floor: 3, pos: 'P1.1', worldId: 'W1', worldEra: 'modern',
      location: '教室', lighting: 'daylight', camera: 'pov', shotSize: 'upper body', size: 'portrait',
      action: '王韵盈穿着白衬衫在教室微笑', evidence: '王韵盈微笑',
      characters: [{
        id: 'C10', canonical: '王韵盈', gender: 'girl',
        body: { hair: 'peach orange hair, collarbone-length hair, flipped ends, curtain bangs', eyes: 'deep sapphire blue eyes', body: 'slender build', extra: 'pink strawberry hair clip', source: 'explicit' },
        wardrobe: makeWardrobe({ top: 'white short-sleeve shirt', bottom: 'navy pleated skirt', innerwear: 'white cotton camisole', accessory: 'navy ribbon tie' }),
      }],
    };
    const img = compose(shot, {
      shotId: 'S1', scene: ['pov', 'upper body', 'classroom', 'daylight'], nl: 'She smiles in class.',
      actors: [{ ref: 'C10', motion: ['sitting', 'smile', 'looking at viewer'], nl: '' }],
    });
    expect(img.characters[0].tag).toContain('white short-sleeve shirt');
    expect(img.characters[0].tag).not.toContain('camisole');

    // Outer camisole placed in `top` must remain visible.
    const outerCamiShot: ShotSnapshot = {
      ...shot,
      characters: [{
        ...shot.characters[0],
        wardrobe: makeWardrobe({ top: 'white cotton camisole', bottom: 'light blue denim shorts', innerwear: 'white lace bra' }),
      }],
    };
    const img2 = compose(outerCamiShot, {
      shotId: 'S1', scene: ['pov', 'upper body', 'bedroom'], nl: 'She wears a camisole.',
      actors: [{ ref: 'C10', motion: ['sitting', 'smile'], nl: '' }],
    });
    expect(img2.characters[0].tag).toContain('white cotton camisole');
    expect(img2.characters[0].tag).not.toContain('white lace bra');
  });

  it('Bug 2a & 2b: strips wardrobe state metadata noise and hides slippers when undressed on bed', () => {
    expect(stableStateTags('clean, formal, work, casual, sporty, sleepwear, homewear, school uniform, pleated skirt outfits, no bra, top open'))
      .toEqual(['no bra', 'top open']);

    const nudeOnBed: ShotSnapshot = {
      shotId: 'S5', eventId: 'E1', timeline: 'present', floor: 35, pos: 'P1.1', worldId: 'W1', worldEra: 'modern',
      location: '卧室', lighting: 'dim bedside lamp', camera: 'third_person', shotSize: 'full body', size: 'portrait',
      action: '徐嫣语仰躺床上', evidence: '徐嫣语仰躺床上',
      characters: [{
        id: 'C12', canonical: '徐嫣语', gender: 'girl',
        body: { hair: 'lavender purple hair, low ponytail, medium hair, side-swept bangs', eyes: 'warm amber eyes', body: 'mature woman', extra: 'small pearl stud earrings', source: 'explicit' },
        wardrobe: makeWardrobe({ footwear: 'beige indoor slippers', state: ['nude', 'clean', 'sleepwear', 'no bra'] }),
      }],
    };
    const img = compose(nudeOnBed, {
      shotId: 'S5', scene: ['full body', 'from above', 'bedroom', 'bed', 'night'], nl: 'She lies on the bed.',
      actors: [{ ref: 'C12', motion: ['lying on back', 'legs spread'], nl: '' }],
    });
    expect(img.characters[0].tag).toContain('nude');
    expect(img.characters[0].tag).not.toContain('slippers');
    expect(img.characters[0].tag).not.toContain('clean');
    expect(img.characters[0].tag).not.toContain('sleepwear');

    // Standing beside bed (not on bed) still preserves slippers if worn.
    const besideBed: ShotSnapshot = {
      ...nudeOnBed,
      action: '徐嫣语站在床边', evidence: '徐嫣语站在床边',
    };
    const imgBeside = compose(besideBed, {
      shotId: 'S5', scene: ['full body', 'bedroom', 'bed', 'night'], nl: 'She stands beside the bed.',
      actors: [{ ref: 'C12', motion: ['standing beside bed'], nl: '' }],
    });
    expect(imgBeside.characters[0].tag).toContain('beige indoor slippers');
  });

  it('Bug 3: strips body.eyes on faceless male / head out of frame and filters watches from permanent extra', () => {
    expect(isNonPermanentExtra('luxury wristwatch')).toBe(true);
    expect(isNonPermanentExtra('silver smart watch')).toBe(true);
    expect(isNonPermanentExtra('small pearl stud earrings')).toBe(false);

    const shot: ShotSnapshot = {
      shotId: 'S3', eventId: 'E1', timeline: 'present', floor: 34, pos: 'P1.1', worldId: 'W1', worldEra: 'modern',
      location: '卧室', lighting: 'dim light', camera: 'third_person', shotSize: 'medium shot', size: 'portrait',
      action: '徐嫣语从背后环抱侧躺的丈夫', evidence: '从后面抱住了丈夫',
      characters: [
        {
          id: 'C12', canonical: '徐嫣语', gender: 'girl',
          body: { hair: 'lavender purple hair, low ponytail, medium hair, side-swept bangs', eyes: 'warm amber eyes', body: 'mature woman', extra: 'small pearl stud earrings', source: 'explicit' },
          wardrobe: makeWardrobe({ top: 'cream knit homewear top', bottom: 'soft grey lounge pants' }),
        },
        {
          id: 'C01', canonical: '王孟刚', gender: 'boy',
          body: { hair: 'short black hair', eyes: 'dark brown eyes', body: 'middle-aged man, tall sturdy build', extra: 'luxury wristwatch', source: 'inferred' },
          wardrobe: null,
        },
      ],
    };
    const img = compose(shot, {
      shotId: 'S3', scene: ['medium shot', 'bedroom', 'bed', 'dim light'], nl: 'She hugs him from behind on the bed.',
      actors: [
        { ref: 'C12', motion: ['lying on side', 'source#hugging from behind', 'affectionate'], nl: '' },
        { ref: 'C01', motion: ['lying on side', 'back to camera', 'faceless male'], nl: '' },
      ],
    });
    const girlTag = img.characters.find(c => c.name === '徐嫣语')!.tag;
    const boyTag = img.characters.find(c => c.name === '王孟刚')!.tag;
    expect(boyTag).toContain('faceless male');
    expect(boyTag).not.toContain('dark brown eyes');
    expect(boyTag).not.toContain('wristwatch');
    expect(girlTag).toContain('source#hug from behind');
    expect(boyTag).toContain('target#hug from behind');
    // 女从背后抱男不往 Base 提拔裸 hug from behind，避免触发 NAI「男在后抱女」先验分裂出两个男人！
    expect(img.tag).not.toContain('hug from behind');
  });

  it('Bug 4: repairs malformed source#/target# before ID rewrite without leaking source#another', () => {
    expect(repairInteractionTag('headpat target#C10', 'C10', ['C10', 'C12'])).toBe('target#headpat');
    expect(repairInteractionTag('kiss source#C10', 'C10', ['C10', 'C08'])).toBe('source#kiss');
    expect(repairInteractionTag('source#C10 kiss', 'C08', ['C10', 'C08'])).toBe('source#kiss');
    expect(repairInteractionTag('kiss source#C10 target#C08', 'C10', ['C10', 'C08'])).toBe('source#kiss');
    expect(repairInteractionTag('kiss source#C10 target#C08', 'C08', ['C10', 'C08'])).toBe('target#kiss');
    expect(repairInteractionTag('kiss source#another target#another', 'C10', ['C10', 'C08'])).toBeUndefined();
    expect(normalizeInteractionTag('target#another pushing')).toBe('target#push');
    expect(normalizeInteractionTag('headpat source#another')).toBe('source#headpat');
    expect(normalizeInteractionTag('source#hugging from behind')).toBe('source#hug from behind');
  });

  it('Bug 5a, 5b & 5c: retains recent unnamed female in memory, completes missing hair contour, and protects O01 from same-floor patch override', () => {
    // 5a: F3 reveals real name without repeating old placeholder text
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1', name: '现代都市', era: 'modern', dressCode: '日常' },
      identityUpdates: [{
        id: 'C04', canonical: '单马尾女大学生', aliases: ['女孩', '目标一'], gender: 'girl',
        body: { hair: 'golden blonde hair, high ponytail, long hair, airy see-through bangs', eyes: 'emerald green eyes', body: 'slender build', extra: 'red ribbon clip', source: 'inferred' },
      }],
      events: [{
        id: 'E1', pos: 'P1.1', world: 'W1', timeline: 'present', type: 'scene', actors: ['C04'],
        wardrobePatch: { C04: { mode: 'replace_all', source: 'inferred', top: 'white shirt', bottom: 'navy skirt' } },
      }],
      shots: [{ id: 'S1', eventId: 'E1', pos: 'P1.1', visible: ['C04'], camera: 'pov', shotSize: 'medium shot', size: 'portrait', action: '走过校门' }],
    });
    const f3Mem = store.buildStage1Memory('W1', '讲台下坐着王韵盈，她正认真听讲。', 3);
    expect(f3Mem).toContain('C04');
    expect(f3Mem).toContain('目标一');
    expect(f3Mem.length).toBeLessThanOrEqual(1500);

    // 5b: Missing hair contour deterministic fallback (idempotent)
    expect(hasHairContour('deep wine brown hair, medium hair, parted micro bangs')).toBe(false);
    expect(hasHairContour('black hair, medium hair, straight bangs')).toBe(false);
    expect(hasHairContour('deep wine brown hair, wavy bob cut, parted micro bangs')).toBe(true);
    const fixedHair = ensureHairContour('deep wine brown hair, medium hair, parted micro bangs');
    expect(fixedHair).toBe('deep wine brown hair, medium hair, parted micro bangs, straight hair');
    expect(ensureHairContour(fixedHair)).toBe(fixedHair);
    expect(ensureHairContour('black hair')).toBe('black hair');

    // 5c: Same-floor reusedSameOccasionPreset + follow-up patch cannot overwrite O01
    const store2 = new V3StoryStore();
    store2.applyStage1Delta(34, {
      world: { id: 'W1', name: '现代都市', era: 'modern', dressCode: '日常' },
      identityUpdates: [{ id: 'C12', canonical: '徐嫣语', gender: 'girl' }],
      events: [{
        id: 'E1', pos: 'P1.1', world: 'W1', timeline: 'present', type: 'outfit_change', actors: ['C12'],
        wardrobePatch: { C12: { mode: 'replace_all', presetName: 'Home Loungewear', occasion: 'home', source: 'inferred', top: 'cream knit homewear top', bottom: 'soft grey lounge pants' } },
      }],
      shots: [{ id: 'S1', eventId: 'E1', pos: 'P1.1', visible: ['C12'], camera: 'pov', shotSize: 'upper body', size: 'portrait', action: '站着' }],
    });
    const f35 = store2.applyStage1Delta(35, {
      world: { id: 'W1', name: '现代都市', era: 'modern', dressCode: '日常' },
      events: [
        {
          id: 'E7', pos: 'P1.1', world: 'W1', timeline: 'present', type: 'outfit_change', actors: ['C12'],
          wardrobePatch: { C12: { mode: 'replace_all', presetName: 'Champagne Silk Pajamas', source: 'inferred', top: 'champagne silk pajama top', bottom: 'champagne silk pajama shorts' } },
        },
        {
          id: 'E9', pos: 'P2.1', world: 'W1', timeline: 'present', type: 'state_change', actors: ['C12'],
          wardrobePatch: { C12: { mode: 'patch', source: 'explicit', top: 'champagne silk pajama top', bottom: 'champagne silk pajama shorts', state: ['no bra', 'top open'] } },
        },
      ],
      shots: [
        { id: 'S3', eventId: 'E7', pos: 'P1.1', visible: ['C12'], camera: 'third_person', shotSize: 'upper body', size: 'portrait', action: '拍熟睡丈夫' },
        { id: 'S4', eventId: 'E9', pos: 'P2.1', visible: ['C12'], camera: 'third_person', shotSize: 'upper body', size: 'portrait', action: '解开睡衣' },
      ],
    });
    expect(f35.shotSnapshots[0].characters[0].wardrobe?.top).toBe('cream knit homewear top');
    expect(f35.shotSnapshots[1].characters[0].wardrobe?.top).toBe('cream knit homewear top');
    expect(f35.shotSnapshots[1].characters[0].wardrobe?.state).toContain('top open');
    expect(store2.closets.get('C12@W1')?.[0].top).toBe('cream knit homewear top');
  });

  it('Bug 6: shotQuality prunes consecutive bland static dialogue portraits across minor location variants while keeping action shots', () => {
    const baseShot = (id: string, loc: string, action: string): ShotSnapshot => ({
      shotId: id, eventId: 'E1', timeline: 'present', floor: 6, pos: 'P1.1', worldId: 'W1', worldEra: 'modern',
      location: loc, lighting: 'daylight', camera: 'pov', shotSize: 'upper body', size: 'portrait',
      action, evidence: action,
      characters: [{ id: 'C10', canonical: '王韵盈', gender: 'girl', body: null, wardrobe: makeWardrobe({ top: 'white shirt', bottom: 'navy skirt' }) }],
    });
    const res = pruneRedundantLowInfoShots([
      baseShot('S1', '小区网球场工地', '王韵盈撅嘴笑着说话'),
      baseShot('S2', '网球场工地', '王韵盈摊手微笑交谈'),
      baseShot('S3', '网球场工地', '王韵盈突然捂脸哭了起来'),
    ], { minShots: 0, taskMode: 'whole' });
    expect(res.droppedIds).toEqual(['S2']);
    expect(res.kept.map(s => s.shotId)).toEqual(['S1', 'S3']);
  });

  it('Bug 7 & F30_1: normalizes classroom hand-raise tags and strips leaked pov crotch/penis on solo female shot', () => {
    expect(normalizeClassroomHandRaise(['sitting at desk', 'arm up', 'open hand', 'toward the viewer', 'looking at viewer'], true))
      .toEqual(['arm up', 'looking at viewer', 'sitting on chair', 'behind desk', 'hand up']);

    const classShot: ShotSnapshot = {
      shotId: 'S1', eventId: 'E1', timeline: 'present', floor: 3, pos: 'P1.1', worldId: 'W1', worldEra: 'modern',
      location: '高一六班教室', lighting: 'daylight', camera: 'pov', shotSize: 'upper body', size: 'portrait',
      action: '王韵盈坐在课桌后举手回答问题', evidence: '盈盈举手回答',
      characters: [{
        id: 'C10', canonical: '王韵盈', gender: 'girl',
        body: { hair: 'peach orange hair, collarbone-length hair, flipped ends, curtain bangs', eyes: 'deep sapphire blue eyes', body: 'slender build', extra: 'pink strawberry hair clip', source: 'explicit' },
        wardrobe: makeWardrobe({ top: 'white short-sleeve shirt', bottom: 'navy pleated skirt', innerwear: 'white cotton camisole' }),
      }],
    };
    const classImg = compose(classShot, {
      shotId: 'S1', scene: ['pov', 'upper body', 'arm up', 'classroom', 'wooden school desk', 'daylight'],
      nl: 'Seated behind her wooden desk, she raises one hand to answer.',
      actors: [{ ref: 'C10', motion: ['sitting at desk', 'arm up', 'open hand', 'toward the viewer', 'looking at viewer'], nl: '' }],
    });
    expect(classImg.tag).toContain('medium shot');
    expect(classImg.tag).toContain('arm up');
    expect(classImg.tag).toContain('hand up');
    expect(classImg.characters[0].tag).toContain('sitting on chair');
    expect(classImg.characters[0].tag).toContain('behind desk');
    expect(classImg.characters[0].tag).toContain('arm up');
    expect(classImg.characters[0].tag).not.toContain('sitting at desk');
    expect(classImg.characters[0].tag).not.toContain('open hand');
    expect(classImg.characters[0].tag).not.toContain('camisole');

    // F30_1 solo female squirting without any male cue must NOT synthesize a male block or keep pov crotch/penis
    const soloShot: ShotSnapshot = {
      shotId: 'S2', eventId: 'E2', timeline: 'present', floor: 30, pos: 'P1.1', worldId: 'W1', worldEra: 'modern',
      location: '卧室', lighting: 'noon daylight', camera: 'pov', shotSize: 'full body', size: 'portrait',
      action: '盈盈全裸仰躺在卧室床上，双腿微开，私处正喷出一股液体，脸颊泛红仰视床边',
      evidence: '听到我的话，一股液体从盈盈的私处喷了出来',
      characters: [{
        id: 'C10', canonical: '王韵盈', gender: 'girl',
        body: { hair: 'peach orange hair, collarbone-length hair, flipped ends, curtain bangs', eyes: 'deep sapphire blue eyes', body: 'slender build', extra: 'pink strawberry hair clip', source: 'explicit' },
        wardrobe: makeWardrobe({ state: ['nude'] }),
      }],
    };
    const soloImg = compose(soloShot, {
      shotId: 'S2', scene: ['pov', 'from above', 'full body', 'bedroom', 'bed', 'squirting', 'pov crotch', 'penis'],
      nl: 'From above, she lies nude on her back on the bed.',
      actors: [{ ref: 'C10', motion: ['nude', 'lying on back', 'legs slightly apart', 'squirting', 'looking up at viewer', 'blush'], nl: '' }],
    });
    expect(soloImg.characters).toHaveLength(1);
    expect(soloImg.tag).not.toContain('pov crotch');
    expect(soloImg.tag).not.toContain('penis');
  });
});
