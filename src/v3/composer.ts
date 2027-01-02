import { normalizeEverydayMotion } from './actionFacts';
import {
  type ObserverProjection, resolvePropOwnership, analyzeNonInteractiveObserver, classifyEyeVisibility, stripCoveredNl, stripHiddenEyeTags, isHiddenEyeDetail, isEyeOcclusionCue,
  contactKey, hasPairInteractionCue, isPartialObserverBlock, isRemoteObserverFraming,
  isSingleHand, isViewerDirected, lintAndFixFrame, normalizeInteractionTag, observerCues, repairInteractionTag, stripViewerGazeNl, VIEWER_GAZE_TAG_RE,
  type ImageInsertion,
} from '@/autoTag/protocol';
import { reconcileBodyCrop, isClosedEyeCue, isBackViewEyeDetail, parseHorizontalSlot, resolveBackViewEyeVisibility, keepUncertainEyeTag } from '@/autoTag/frameGeometry';
import { isColorTrait, tokenKey } from '@/autoTag/visibilityMask';
import { scrubVisualNl, scrubVisualTags } from '@/autoTag/visualEffects';
import { ensureHairContour, normalizeAppearanceForRender, expandSafeBustTags, explicitHairLength, hairLength, inferTiedHairAnchor } from './appearancePool';
import { rewriteActorNames } from './actorNameRewriter';
import { assignObservedPairTextPositions, assignTrioPositions, analyzeFrameIntent, isFramingTag as isShot, isOverheadFraming, selectedSentence } from './frameIntent';
import { cleanTiedHairContour, deriveRenderHair, hasNativeHairAnchor, frameHair, hasTiedHairChange, isLooseHairChange, isLooseHairTip, isSelfHairChange } from './hairProjection';
import type { Orientation } from '@/backends/size';
import { FORBIDDEN_SUBTAG } from '@/st/imageTagRegex';
import { budgetCharacterCaption, groupWeightedTags } from './captionBudget';
import { hasFemaleSubject } from './shotPolicy';
import { resolveAnchor } from './segmenter';
import {
  BARE_COVERAGE,
  beddingHidesTag, coveredByBedding, conflictsWithPullover, compileWardrobeForFrame,
  estimateT5Tokens,
  isBackViewFrame, isFrontOnlyAccessory,
  isConflictingMotionGarment,
  isConflictingTowelBottom,
  isOffFrameFootwear,
  isSignatureUniformAccessory, LOWER_GARMENT, isOffFrameLowerGarmentState,
  resolveGarmentOwnership,
  sanitizeNlClothingConflicts,
  sanitizeSceneClothingConflicts,
  towelExcludesBottom,
  wardrobeFraming,
} from './clothingCompiler';
import {
  APRON_WEAR, cleanBodyFragments, everydayClothes, hasEyewear, HOSPITAL_WEAR, isAbsentEyewear, isAbsentItem, isGenericGarment,
  isNonPermanentExtra, isPrivateAnatomy, isPureInnerwear, isPureLegwear, isUpperInnerSlotTag, isKinshipClonePhrase, isEnglishVisualTag, isVisualFragment, mergeWardrobe,
  OUTER_GARMENT, SLEEPWEAR, SLOTS, splitVisualTags as split, stableStateTags, stripBraFromInnerwear, SWIMWEAR, visualFragments,
} from './storyStore';
import type {
  ActorWardrobeDiagnostic, ConditionSlot, IdentityRecord, ShotCharacterSnapshot, ShotSnapshot, SingleVisualActor, SingleVisualShot,
  SlotVisibilityEntry, V3SegmentedStory, WardrobeFrameDiagnostic, WardrobeRecord,
} from './types';

interface ComposeOptions {
  nlOn: boolean;
  lockedSize: Orientation | null;
  resolveRef: (ref: string) => string;
  segmented: V3SegmentedStory;
  renderHairAnchors?: boolean;
  identityFor?: (id: string) => Readonly<Pick<IdentityRecord, 'canonical' | 'aliases'>> | undefined;
  onDiagnostic?: (diagnostic: WardrobeFrameDiagnostic) => void;
}

export { deriveRenderHair, isSelfHairChange } from './hairProjection';

const GENDERED_COUNT = /^(?:\d+\s*|multiple )(?:girls?|boys?)$/;
const GENERIC_COUNT = /^(?:\d+\s*|multiple )(?:people|others?)$/;
const CLOSE = /^(?:(?:extreme |medium )?close[ -]?up|portrait)$/;
const ORIENTATION = /^(?:landscape|square)$/;
const CAMERA_ENUM = /^(?:third|first)[ _-]?person$/;
const POV = /^pov(?: hands?| arms?| crotch| penis)?$/;
const CORE_GARMENT_SLOTS = ['outer', 'dress', 'top', 'bottom', 'innerwear'] as const;
const NON_CORE_SLOTS = ['legwear', 'footwear', 'accessory'] as const;
const BARE = /^(?:nude|naked|topless|全裸|赤裸)$/;
const BARE_PREFIX = /^(?:nude|naked|topless)\s+(?:except|only|wearing|with)\b/i;
const isBare = (key: string) => BARE.test(key) || BARE_PREFIX.test(key);
const LOWER_BARE = /^(?:bottomless|lower body nude|nude lower body|bare lower body|(?:nude|naked) below (?:the )?waist)$/i;
const cropsLowerBody = (framing: string) => framing === 'upper body' || CLOSE.test(framing);
const LOWER_UNDRESSED = /\b(?:no underwear|(?:panties|briefs|underwear|pants|shorts|trousers) (?:down|lowered))\b/;
const LOWER_REMOVAL = /\b(?:skirt lift(?:ed|ing)?|(?:lifted|lifting) (?:the |her |his )?skirt|(?:pants|trousers|jeans|shorts) (?:down|off|lowered|removed)|pull(?:ed|ing) down|(?:removing|taking off) (?:the |her |his )?(?:skirt|pants|shorts|trousers))\b/;
const UPPER_BARE = /\b(?:bare chest|bare torso|bare upper body|shirtless|topless)\b/i;
const bareCue = (key: string) => isBare(key) || LOWER_BARE.test(key) || UPPER_BARE.test(key);
const emptyCore = (wardrobe: WardrobeRecord) => CORE_GARMENT_SLOTS.every(slot => !wardrobe[slot].trim());
const PUBLIC_VENUE = new RegExp(
  '\\b(?:archive room|library|classroom|school|campus|hallway|corridor|office|street|alley|alleyway|park|restaurant'
  + '|cafe|supermarket|store|shop|mall|dojo|gym|stadium|concert|parking lot|university gate|roadside|car interior'
  + '|taxi|bus|train|subway|station|hospital|police station|canteen|cafeteria|auditorium|playground|courtyard|sidewalk'
  + '|mountain|forest|cliff|cliffside|trail|clearing|woods|hillside|footpath|walkway|plaza|bridge|stairway|staircase'
  + '|infirmary|clinic|lobby|reception|meeting room|student union|student council|outdoors|rooftop|interrogation room'
  + '|service counter|stairwell|bleachers|waiting room|balcony|porch'
  + '|unfinished (?:[\\w-]+ ){0,2}(?:building|apartment|room|floor|balcony|high-rise)'
  + '|concrete (?:apartment|room|building|floor|wall|balcony)|construction site|abandoned building|warehouse|factory'
  + '|basement|garage|parking garage|rooftop edge|building edge|exterior (?:[\\w-]+ ){0,2}wall)\\b',
);
const COMMON_ROOM = /\b(?:living room|dining room|kitchen|study|foyer|entryway|sofa|couch|coffee table|dining table)\b/;
const WATER_VENUE = /\b(?:beach|seaside|ocean|sea|shore|coast|pool|hot spring|onsen|water ?park|bathhouse)\b/;
const SHELTER = /\b(?:cave|rock hollow|rock alcove)\b/;
const INTIMATE_ACT = /\b(?:bedroom|bathroom|shower|bathtub|tub|hotel|motel|bed|bedsheets|mattress|sex|vaginal|anal|doggystyle|missionary|cowgirl|fellatio|cunnilingus|foot licking|mating press|fingering|handjob|footjob|paizuri|penis|pussy|creampie|cum|nsfw|uncensored)\b/;
const FOOT_STATE = /\b(?:barefoot|bare (?:foot|feet)|ankles?|shoes?|sneakers?|boots?|socks?|stockings?|tights|heels?)\b/;
const ASLEEP = /\b(?:unconscious|sleeping|asleep|passed out|fainted)\b/;
const AWAKE = /\b(?:sitting|standing|walking|running|jogging|talking|speaking|glaring|glare|guarded|smiling|smile|smirk|frowning|frown|angry|wide eyes|looking (?:at|to|up|down|back|left|right|forward|past)|holding|clutching|waving|pointing|reaching|pushing|pulling)\b/;
const HALF_UNDRESSED = /\bhalf[- ]undressed\b/;
const UNDRESSING = /\b(?:undressing|half[- ]undressed|unbuttoning|unzipping|taking off|slipping off|pulling off|removing (?:[\w-]+ ){0,2}(?:jacket|shirt|coat|dress|top|pants))\b/;
const STALE_EXPOSURE_STATE = /\b(?:lowered (?:trousers|pants)|(?:pants|trousers) down|pulled down (?:pants|trousers|skirt|shorts)|exposed (?:penis|pussy|breasts?|crotch|genitals?)|erection|erect|unzipped (?:pants|trousers|jeans|shorts|slacks|fly)|open fly|semen[- ]?stained|cum[- ]?stained|cum on|torn crotch)\b/;
const LOWER_EXPOSURE_IN_UPPER = /\b(?:no panties|pantyless|commando|without panties|bare legs?|bare thighs?|exposed (?:pussy|penis|crotch|genitals?)|damp crotch|wet crotch|wet panties|erect|erection|hard[- ]?on|open fly)\b/;
const LOWER_FOCUS_CUE = /\b(?:pussy focus|crotch focus|pov crotch|fellatio|cunnilingus|handjob|paizuri|masturbation|sex|vaginal|anal|cowgirl|missionary|doggystyle)\b/;
const PRIVATE_ANATOMY_ALLOW_CUE = /\b(?:nude|naked|topless|bottomless|panties aside|skirt lift(?:ed)?|lifted skirt|shirt lift(?:ed)?|exposed (?:breasts?|chest|pussy|vulva|penis|crotch|genitals?)|unbuttoned|open shirt|open blouse|sex|vaginal|anal|fellatio|cunnilingus|handjob|paizuri|masturbation|undressing|pussy focus|crotch focus)\b/;
const APRON_VENUE = /\b(?:kitchen|cooking|baking|dining|cafe|bakery|stove|restaurant)\b/;
const HOSPITAL_VENUE = /\b(?:hospital|clinic|ward|sickbed|infirmary|patient)\b/;
const DRESSING_MIRROR_TAG = /^(?:tall |full[- ]length |standing )?dressing mirror$|^full[- ]length mirror$/;
const MIRROR_VIEW_CUE = /\b(?:reflection|looking in mirror|mirror selfie|through mirror|mirror view|in mirror)\b/;
const RESTRAINT_STATE = /\b(?:bound wrists|bound ankles|bound with rope|tied back[- ]to[- ]back|tied up|handcuffed|wrists? tied|arms? tied)\b/;
const RESTRAINT_CUE = /\b(?:bound|tied|ropes?|handcuff(?:s|ed|ing)?)\b/;
const FREE_ARM_ACTION = /\b(?:hugging|embracing|shoving|pushing|punching|slapping|kicking|waving|pointing|holding hands|clutching (?:[\w-]+ ){0,2}(?:chest|fabric|shirt|arm|shoulder)|arms wrapped around|both arms wrapped|reaching (?:out|forward|up)|dangling|running|walking|standing up|opening door|driving)\b/;
const PARTIAL_UNDERWATER_ALIAS = /^(?:underwater[ _-]+view[ _-]+edge|half[ _-]+underwater(?:[ _-]+(?:view|shot))?|split[ _-]+underwater(?:[ _-]+(?:view|shot))?|waterline[ _-]+view)$/i;

function normalizePartialUnderwaterTags(tags: string[]): string[] {
  let hasPartial = tags.some(tag => !tag.startsWith('-') && tokenKey(tag) === 'partially underwater shot');
  let changed = false;
  const mapped: string[] = [];
  for (const tag of tags) {
    if (!tag.startsWith('-') && PARTIAL_UNDERWATER_ALIAS.test(tag.trim())) {
      hasPartial = true;
      changed = true;
      if (!mapped.some(t => !t.startsWith('-') && tokenKey(t) === 'partially underwater shot')) {
        mapped.push('partially underwater shot');
      }
      continue;
    }
    mapped.push(tag);
  }
  if (!hasPartial) return tags;
  if (!mapped.some(t => !t.startsWith('-') && tokenKey(t) === 'caustics')) {
    const idx = mapped.findIndex(t => !t.startsWith('-') && tokenKey(t) === 'partially underwater shot');
    mapped.splice(idx >= 0 ? idx + 1 : mapped.length, 0, 'caustics');
    changed = true;
  }
  return changed ? mapped : tags;
}
function motionTags(
  value: string,
  rewrite: (text: string) => string,
  removed: string[],
  actorId?: string,
  castIds?: readonly string[],
) {
  return visualFragments(value).flatMap(tag => {
    if (/^(?:source|target|mutual)#\s*[cwse]\d+$/.test(tokenKey(tag))) {
      cleanInteraction(tag, removed);
      return [];
    }
    const first = tag.replace(/(?<!\bmore)[ _]+or[ _]+.*?(?=::$|$)/i, '');
    if (first.includes('#')) {
      const repaired = repairInteractionTag(first, actorId, castIds);
      if (!repaired) {
        if (!removed.includes(first)) removed.push(first);
        return [];
      }
      return cleanInteraction(rewrite(repaired), removed);
    }
    return cleanInteraction(rewrite(first), removed);
  }).filter(tag => isVisualFragment(tag) && !isShot(tokenKey(tag)) && !ORIENTATION.test(tokenKey(tag)));
}

function frameScene(tags: string[], shotSize: string) {
  const fallback = split(shotSize).filter(tag => !ORIENTATION.test(tokenKey(tag)));
  const requested = fallback.map(tokenKey).find(isShot);
  const sizes = tags.map(tokenKey).filter(isShot);
  // portrait 也可能只是画幅。显式特写优先，否则让实际景别决定投影与 Base。
  const framing = requested === 'portrait' || (requested && sizes.includes(requested)) ? requested
    : sizes.find(key => /^(?:wide medium shot|extreme close[ -]?up)$/.test(key))
      ?? sizes.find(key => key !== 'portrait') ?? requested ?? sizes[0] ?? '';
  const scene = tags.filter(tag => {
    const key = tokenKey(tag);
    return !ORIENTATION.test(key) && !CAMERA_ENUM.test(key) && (!isShot(key) || key === framing);
  });
  const sceneKeys = scene.map(tokenKey);
  const prefix = fallback.filter(tag => {
    const key = tokenKey(tag);
    if (!sizes.includes(framing)) return !isShot(key) || key === framing;
    return !sceneKeys.includes(key) && (isOverheadFraming(key) || key === 'foot focus');
  });
  return { framing, scene, prefix };
}

export function cleanVisualNl(value = '', rewrite = (sentence: string) => sentence) {
  return value.trim().split(/(?<=[.!?。！？])\s+/).map(rewrite)
    .filter(sentence => isVisualFragment(sentence.replace(/[.!?。！？]+$/, '').trim())).join(' ');
}

function english(tag: string) {
  return isEnglishVisualTag(tag) && !FORBIDDEN_SUBTAG.test(tag);
}

function hairColor(key: string) {
  // 档案有时把长度、卷直和颜色合成一个词，如 long wavy sky blue hair / caramel brown hair / silver-blue gradient hair。
  const normalized = key
    .replace(/\b(?:(?:very |extra )?(?:long|short)|medium|shoulder[- ]length|waist[- ]length|straight|wavy|curly|messy|layered|sleek|fluffy|flowing|spiral|silky|tea[- ]tinted|two[- ]tone|inner)\s+/g, '')
    .replace(/\b(?:caramel|espresso|chocolate|charcoal|peach|champagne|ash[- ]?blonde|silver[- ]?blue|wine[- ]?red|dark[- ]?auburn)\b/g, 'brown');
  return isColorTrait(normalized, 'hair') || /\b(?:two[- ]tone|multicolored|gradient)\s+hair\b/.test(key);
}

function guardHair(hair: string[], removed: string[]) {
  const locked = hair.map(tokenKey).join(', ');
  const length = hairLength(locked);
  const styled = /\b(?:wavy|waves|curly|curls|ringlets|buns?|updo|braids?|braided)\b/.test(locked);
  const colored = hair.some(tag => hairColor(tokenKey(tag)));
  return (tag: string) => {
    const key = tokenKey(tag);
    const incoming = explicitHairLength(key);
    let safe = tag;
    if ((colored && hairColor(key)) || (length && incoming && length !== incoming)) {
      safe = '';
    } else if (styled && key === 'messy hair') {
      safe = tag.replace(/messy[ _]+hair/i, 'slightly tousled strands');
    } else if ((length === 'short' || length === 'medium')
      && /\bhair\b.*\b(?:shoulders?|chest|back|waist)\b/.test(key)
      && /\b(?:plastered|clinging|draped|falling|flowing|spilling|reaching|trailing|cascading)\b/.test(key)) {
      safe = /\b(?:wet|damp|soaked|plastered)\b/.test(key) ? 'damp strands against cheeks' : 'windblown hair';
    }
    if (safe !== tag && !removed.includes(tag)) removed.push(tag);
    return safe;
  };
}

function isEyeColorTrait(key: string): boolean {
  if (/\bheterochrom(?:ia|atic)\b/.test(key)) return true;
  const normalized = key
    .replace(/\b(?:crystalline|glowing|bright|sparkling|glossy|clear|ringed|luminous|vivid|deep|dark|light|warm|cool|soft|pale|smoky|tea|amethyst|sapphire|ruby|emerald|turquoise|honey|chestnut|icy|gradient)\s+/g, '')
    .replace(/\b(?:pink[- ]brown|tea[- ]brown|grey[- ]brown|gray[- ]brown|blue[- ]green|amber[- ]brown|golden[- ]amber|golden[- ]yellow|rose[- ]pink|violet[- ]purple)\b/g, 'brown');
  return isColorTrait(normalized, 'eyes');
}

const TAN_SKIN_LOCK = /\b(?:(?:athletic |healthy |warm |deep |honey )?(?:tanned|tan|sun[- ]kissed|bronze|dark|olive) skin|tanned|tan skin|dark[- ]skinned)\b/;
const FAIR_SKIN_LOCK = /\b(?:(?:fair|porcelain|ivory|pale|milky|rosy fair|warm light|light natural|light) skin|fair porcelain|pale complexion)\b/;
const MOTION_TAN_SKIN = /^(?:(?:athletic |healthy |warm |deep |honey |wheat[- ]?)?(?:tanned|tan|sun[- ]kissed|bronze|dark) skin|tanned)$/;
const MOTION_FAIR_SKIN = /^(?:(?:fair|porcelain|ivory|pale|milky|rosy fair|light(?: natural)?)(?: porcelain)? skin)$/;

function skinToneGroup(bodyText = ''): 'tan' | 'fair' | null {
  const joined = cleanBodyFragments(bodyText).map(tokenKey).join(', ');
  const isTan = TAN_SKIN_LOCK.test(joined);
  const isFair = FAIR_SKIN_LOCK.test(joined);
  if (isTan && !isFair) return 'tan';
  if (isFair && !isTan) return 'fair';
  return null;
}

function isConflictingSkinTone(key: string, fixedGroup: 'tan' | 'fair'): boolean {
  return fixedGroup === 'tan' ? MOTION_FAIR_SKIN.test(key) : MOTION_TAN_SKIN.test(key);
}

const WHEAT_TAN_CHINGLISH = /\b(?:healthy |athletic |warm )?wheat[- ]?(?:tan(?:ned)?|colored) skin\b/i;

function normalizeBodySkinTags(tags: string[]): string[] {
  return tags.flatMap(tag => {
    if (WHEAT_TAN_CHINGLISH.test(tag)) return ['athletic tanned skin', 'tanned'];
    return [tag];
  });
}

// 保留此导出级局部工具（已委托给 clothingCompiler.ts 升级版全槽位冲突检测）
const EXPLICIT_HOSPITAL_PROSE = /病号服|病人服|hospital gown|patient gown|patient uniform/i;
const EXPLICIT_SLEEPWEAR_PROSE = /睡衣|睡裙|浴袍|pajamas?|pyjamas?|nightgown|nightdress|sleepwear|bathrobe/i;

// 以规范化后的键去重，保留首次出现的原词、权重与顺序。
function joinTags(tags: string[]) {
  const seen = new Set<string>();
  return tags.filter(tag => {
    const key = tokenKey(tag);
    if (!english(tag) || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).join(', ');
}

function counts(girls: number, boys: number, total: number) {
  const tags = [];
  if (girls) tags.push(girls === 1 ? '1girl' : girls + 'girls');
  if (boys) tags.push(boys === 1 ? '1boy' : boys + 'boys');
  if (total === 1 && tags.length) tags.push('solo');
  if (total === 2 && girls === 1 && boys === 1) tags.push('hetero', 'girl focus');
  return tags;
}

// 先用原始站位定位被指向的人，避免把动作中对方的方位当成本人的站位。
function frameReferences(
  characters: ShotCharacterSnapshot[], actors: Map<string, SingleVisualActor>, resolveRef: ComposeOptions['resolveRef'],
) {
  const labels = new Map<string, string>();
  if (characters.length >= 3) {
    const slots = characters.map(c => parseHorizontalSlot((actors.get(c.id)?.motion ?? []).flatMap(visualFragments)).slot);
    characters.forEach(({ id, gender }, i) => {
      const slot = slots[i];
      const distinct = slot !== null && slots.indexOf(slot) === slots.lastIndexOf(slot);
      labels.set(id, gender !== 'other' && distinct
        ? gender + (slot < 0 ? ' on left' : slot > 0 ? ' on right' : ' in center') : 'another');
    });
  }
  return (value: string) => {
    const text = value.replace(/_/g, ' ');
    if (!/\bC\d{1,3}\b/i.test(text)) return value;
    // 裸 ID、档案引用和同貌说明仍交给通用过滤器丢弃。
    if (/^(?:(?:same as|action|actor|character) )?c\d{1,3}[.!?。！？]*$/.test(tokenKey(text))
      || isKinshipClonePhrase(text)) return value;
    return text.replace(/\b(C\d{1,3})\b(['’]s\b)?/gi, (_, ref: string, possessive: string | undefined) => {
      const id = ref.toUpperCase();
      // 与 actor.ref 的绑定顺序一致；本楼重映射前后的 ID 可能同时在场。
      const label = labels.size ? labels.get(resolveRef(id)) ?? labels.get(id) ?? 'another' : 'another';
      return label + (possessive ? "'s" : '');
    });
  };
}

type FramePerson = ShotCharacterSnapshot & { restored?: boolean };

const hasClothedStateContradiction = (state: string[]) => state.some(tag => {
  const key = tokenKey(tag);
  return /\b(?:torn|tattered|wet|muddy|scuffed|disheveled|dusty) clothes\b|\bbroken belt\b/.test(key)
    || /\b(?:unzipped (?:pants|trousers|jeans|shorts|slacks|fly)|open fly|loosened (?:collar|tie|necktie))\b/.test(key)
    || /\b(?:unbuttoned|disheveled|rumpled|wrinkled|torn|tattered|stained|wet|muddy|dusty) (?:shirt|blouse|jacket|coat|uniform|dress|skirt|pants|trousers|sweater|top|collar)\b/.test(key);
});

function isUnderwearOnlyWardrobe({ outer, dress, top, bottom, innerwear }: WardrobeRecord) {
  if (outer.trim() || dress.trim()) return false;
  const garments = [top, bottom].flatMap(split);
  return garments.length ? garments.every(tag => isPureInnerwear(tag)) : !!innerwear.trim();
}

function isMisplacedSpecialWear(
  wardrobe: WardrobeRecord,
  frameText: string,
  checkSleepwear: boolean,
  proseEvidence = '',
  snapshotFloor?: number,
) {
  // 居家公共区域允许穿睡衣。训练服在学校、道场和户外仍然适用。
  // 病号服/睡衣若由本楼原文显式描述外出（如“穿病号服逃出医院”、“套睡衣下楼取快递”）则放行；
  // 隔楼残留的病号服、睡衣或泳装进入公共场所仍自动恢复常服。
  const { outer, dress, top, bottom } = wardrobe;
  const clothes = [outer, dress, top, bottom].map(tokenKey).join(', ');
  const sameFloorUpdate = snapshotFloor !== undefined && wardrobe.updatedAt === snapshotFloor;
  const allowHospitalOutdoors = (EXPLICIT_HOSPITAL_PROSE.test(proseEvidence) && (sameFloorUpdate || snapshotFloor === undefined));
  const allowSleepwearOutdoors = (EXPLICIT_SLEEPWEAR_PROSE.test(proseEvidence) && (sameFloorUpdate || snapshotFloor === undefined));
  return (SWIMWEAR.test(clothes) && !/\b(?:water|locker[ -]room)\b/.test(frameText))
    || (HOSPITAL_WEAR.test(clothes) && !HOSPITAL_VENUE.test(frameText) && !allowHospitalOutdoors)
    || (checkSleepwear && SLEEPWEAR.test(clothes) && !/\b(?:dorm|dormitory|home)\b/.test(frameText) && !allowSleepwearOutdoors);
}

function isBareInFrame(wardrobe: WardrobeRecord | null, motion: string[]) {
  return (wardrobe !== null && emptyCore(wardrobe))
    || [...motion, ...(wardrobe?.state ?? []).flatMap(split)].map(tokenKey).some(key => key === 'bare' || bareCue(key));
}

const mentionsGarment = (key: string) => OUTER_GARMENT.test(key) || SLEEPWEAR.test(key) || SWIMWEAR.test(key)
  || isPureInnerwear(key) || isPureLegwear(key);

// 只替换本帧的投影。仅在同镜有人裸身、本人缺档且动作未说明穿着时补中性常服。
function restorePublicOutfit(
  person: ShotCharacterSnapshot, motion: string[], frameText: string, venue: 'public' | 'common' | undefined,
  otherBare: boolean, proseEvidence = '', snapshotFloor?: number,
): FramePerson {
  let { wardrobe } = person;
  const cues = motion.map(tokenKey);
  const undressing = cues.some(key => UNDRESSING.test(key));
  const exposed = cues.some(key => bareCue(key) || STALE_EXPOSURE_STATE.test(key));
  if (!wardrobe) {
    if (!venue || !otherBare || undressing || exposed) return person;
    if (cues.some(key => key === 'bare' || key === 'undressed' || mentionsGarment(key))) return person;
    wardrobe = mergeWardrobe(undefined, {}, 0);
  }
  let state = wardrobe.state;
  // 在判断是否需要恢复衣槽之前清理旧状态，避免残留的露出信号穿透正常外衣。
  const stale = (tag: string) => {
    const key = tokenKey(tag);
    return HALF_UNDRESSED.test(key) || (!exposed && STALE_EXPOSURE_STATE.test(key));
  };
  if (venue && !undressing && state.some(stale)) {
    state = state.flatMap(split).filter(tag => !stale(tag));
    person = { ...person, wardrobe: { ...wardrobe, state } };
  }
  const uncovered = emptyCore(wardrobe) || isUnderwearOnlyWardrobe(wardrobe);
  const contradiction = uncovered && hasClothedStateContradiction(state);
  const misplaced = venue && (uncovered || isMisplacedSpecialWear(wardrobe, frameText, venue === 'public', proseEvidence, snapshotFloor));
  if (!contradiction && !misplaced) return person;
  if (venue === 'common' && (undressing || SLEEPWEAR.test(tokenKey(wardrobe.innerwear)))) return person;
  if (cues.some(key => isBare(key) || /\b(?:shirtless|bra|panties)\b/.test(key))) return person;
  if ((!contradiction || venue === 'common') && cues.some(key => LOWER_BARE.test(key) || UPPER_BARE.test(key) || SWIMWEAR.test(key)
    || SLEEPWEAR.test(key) || /\b(?:bralette|bustier|thong|briefs|boxers|underwear|lingerie|undressing|skirt lift(?:ed)?)\b/.test(key))) return person;
  const clothes = everydayClothes(wardrobe.lastClothed) ?? (person.gender === 'girl'
    ? { top: 'casual top', bottom: 'dark skirt' }
    : { top: 'casual shirt', bottom: 'dark trousers' });
  // 旧状态不能再次盖掉本帧恢复的衣物。保留泥污、破损等仍可见的细节；清空与原衣绑定的 wear 与单件污损。
  state = state.flatMap(split).filter(tag => !bareCue(tokenKey(tag)) && !isPureInnerwear(tag));
  const restoredWardrobe: WardrobeRecord = {
    ...wardrobe, outer: '', dress: '', top: '', bottom: '', innerwear: '', ...clothes, state,
  };
  delete restoredWardrobe.wear;
  delete restoredWardrobe.slotConditions;
  return { ...person, restored: true, wardrobe: restoredWardrobe };
}

function garmentTags(value: string, restored = false) {
  // 公共场景的中性兜底上衣是有意指定的，普通衣槽仍过滤模型占位词。
  return split(value).filter(tag => !isAbsentItem(tag)
    && (!isGenericGarment(tag) || (restored && /^casual (?:shirt|top)$/.test(tokenKey(tag)))));
}

const LOWER_EXPOSED = /\b(?:panties|underwear|thong|briefs|skirt lift(?:ed)?|lifted skirt|pushed up skirt|bunched up|pants down|pulled down|pulling down|pantyshot|flashing|undressing|exposed panties|panties aside|see-through|transparent|sheer skirt|no pants)\b/;
const UPPER_EXPOSED = /\b(?:bra|bralette|bustier|lingerie|exposed bra|bra visible|bra pulled|unbuttoned|open shirt|open chest|open jacket|open coat|shirt lift(?:ed)?|slipped off|undressing|see-through|transparent|sheer (?:shirt|blouse|top))\b/;
const HOSIERY = /\b(?:pantyhose|stockings?|thigh[ -]?highs?|tights|fishnets?)\b/;
const ACTIVE_HOSIERY = new RegExp(
  '\\b(?:pulled down|pulling down|taking off|removing|torn|ripped) (?:[\\w-]+ ){0,2}' + HOSIERY.source
  + '|' + HOSIERY.source + ' (?:pulled down|around (?:thighs|ankles|knees))\\b',
);

const UPPER_INNER_ABSENT = /\b(?:no bra|braless|bra removed|bra off|topless|bare breasts?|exposed breasts?|breast sucking|nipples?)\b/;

function visibleInnerwear(tags: string[], { outer, dress, top, bottom }: WardrobeRecord, cues: string[]) {
  // 内衣槽本身不能充当露出信号。上身、下身分别判断遮挡。
  const text = [...cues, ...[outer, dress, top, bottom].map(tokenKey)].join(', ');
  const hasOuterBottom = !!dress.trim() || split(bottom).some(tag => !isPureInnerwear(tag) && !isPureLegwear(tag));
  const hasOuterTop = !!(outer.trim() || dress.trim()) || split(top).some(tag => !isPureInnerwear(tag));
  const hideBottom = hasOuterBottom && !LOWER_EXPOSED.test(text);
  const hideTop = hasOuterTop && !UPPER_EXPOSED.test(text);
  const braRemoved = UPPER_INNER_ABSENT.test(text) && !/\b(?:bra visible|wearing bra|showing bra|exposed bra)\b/.test(text);
  const normalized = braRemoved ? tags.flatMap(tag => split(stripBraFromInnerwear(tag))) : tags;
  return normalized.filter(tag => !(hideBottom && isPureInnerwear(tag, 'bottom')) && !(hideTop && isUpperInnerSlotTag(tag)));
}

const directedLowerFocus = (tags: readonly string[]) =>
  tags.some(tag => !tag.startsWith('-') && /^(?:pussy focus|crotch focus|pov crotch)$/.test(tokenKey(tag)));

function trimCroppedBaseState(scene: string[], framing: string, characterTags: readonly string[]) {
  if (!cropsLowerBody(framing) || directedLowerFocus(scene)) return scene;
  scene = scene.filter(tag => !isOffFrameLowerGarmentState(tag));
  if ([...scene, ...characterTags.flatMap(split)].some(tag => /^(?:nude|naked)$/.test(tokenKey(tag)))) return scene;
  return scene.filter(tag => !LOWER_BARE.test(tokenKey(tag)) && !LOWER_UNDRESSED.test(tokenKey(tag)));
}

function outfitTags(
  person: FramePerson, motion: string[], state: string[], framing: string, footFocus: boolean,
  actorNl = '', baseFocus = false, setting = '', backView = false, castCount = 1, requiredSlots: readonly ConditionSlot[] = [], action = '',
) {
  const { wardrobe } = person;
  framing = wardrobeFraming(framing, footFocus, requiredSlots, castCount);
  const cropBottom = cropsLowerBody(framing);
  const cropFeet = cropBottom && !footFocus;
  // 缺档表示未知。主衣槽全空时，鞋袜和配饰仍按同一套景别规则投影。
  const bedding = coveredByBedding([setting, action, actorNl, ...motion]);
  const actorPoseText = [action, actorNl, ...motion].map(tokenKey).join(', ');
  const standingBesideBed = /\bstanding (?:beside|by|next to|near) (?:the |a )?bed\b|站在床边|立在床边/.test(actorPoseText);
  const directBedBath = /\b(?:in|on) (?:(?:a|the) )?bed\b|\b(?:in (?:the )?(?:bath(?:tub)?|shower)|taking a (?:bath|shower))\b|(?:躺|坐|趴|跪|睡)在?床上|床上(?:躺|坐|趴|跪|睡)|洗澡|泡澡|淋浴/.test(actorPoseText);
  const lyingInBedRoom = /\b(?:bed|bedsheets?|mattress|bathtub|shower)\b/.test(setting)
    && /\b(?:lying|lying on back|lying on side|lying on stomach|reclining|on all fours)\b/.test(actorPoseText);
  const bedOrBathPose = !standingBesideBed && (directBedBath || lyingInBedRoom);
  const cues = [...motion, ...state].map(tokenKey);
  const bare = cues.find(isBare);
  const hasBottom = !!wardrobe && LOWER_GARMENT.test(tokenKey(wardrobe.bottom));
  const toplessWithBottom = bare?.startsWith('topless') && hasBottom && !wardrobe?.top && !wardrobe?.dress && !wardrobe?.outer;
  const isUndressed = (!!bare && !toplessWithBottom) || (!!wardrobe && emptyCore(wardrobe));
  const intactLower = (!!wardrobe?.dress.trim() || hasBottom)
    && !motion.some(tag => LOWER_REMOVAL.test(tokenKey(tag)));
  const lowerBare = !isUndressed && !cropBottom && !intactLower
    ? [...motion, ...state].find(tag => LOWER_BARE.test(tokenKey(tag))) : undefined;
  const towelOnly = !!wardrobe && towelExcludesBottom(wardrobe, motion);
  const hasLowerFocus = baseFocus || LOWER_FOCUS_CUE.test(tokenKey(actorNl)) || cues.some(key => LOWER_FOCUS_CUE.test(key));
  const venueSetting = setting.replace(/\b(?:kitchen |cooking )?apron\b/g, '');
  const keepApron = !setting || APRON_VENUE.test(venueSetting);
  const tags: string[] = [];
  let visibilityEntries: SlotVisibilityEntry[] = [];
  let accessories: string[] = [];
  let budgetTrimmed: string[] = [];
  if (isUndressed) {
    tags.push(bare?.startsWith('topless') ? 'topless' : 'nude');
    if (cropBottom) tags.push('bare shoulders');
  }
  if (wardrobe) {
    // 旧快照的 state 可能含有已被持久化过滤器剔除的脱衣动作，仍可用作本帧的可见性依据。
    const visibilityCues = [...motion, ...wardrobe.state].map(tokenKey)
      .filter(key => !cropBottom || hasLowerFocus || !isOffFrameLowerGarmentState(key));
    const bareLegs = visibilityCues.some(key => /\b(?:bare legs?|bare thighs?)\b/.test(key))
      && !visibilityCues.some(key => ACTIVE_HOSIERY.test(key));
    const garmentItemsBySlot: Record<string, string[]> = {};
    for (const slot of isUndressed ? NON_CORE_SLOTS : SLOTS) {
      let items = garmentTags(wardrobe[slot], person.restored);
      if (!keepApron && items.length) {
        items = items.filter(tag => !APRON_WEAR.test(tokenKey(tag)));
      }
      if (slot === 'innerwear' && items.length) items = visibleInnerwear(items, wardrobe, visibilityCues);
      if (bareLegs && (slot === 'bottom' || slot === 'legwear')) {
        items = items.filter(tag => !HOSIERY.test(tokenKey(tag)) || !isPureLegwear(tag));
      }
      garmentItemsBySlot[slot] = items;
    }
    const compiled = compileWardrobeForFrame({
      wardrobe,
      garmentItemsBySlot, bedding, bedOrBathPose,
      framing,
      footFocus,
      backView,
      isUndressed,
      lowerBare: !!lowerBare,
      visibilityCues,
      motionCues: motion.map(tokenKey),
      castCount,
      requiredSlots,
    });
    tags.push(...compiled.tags);
    visibilityEntries = compiled.visibility;
    accessories = compiled.accessories;
    budgetTrimmed = compiled.budgetTrimmed;
  }
  const keep = (tag: string) => {
    const key = tokenKey(tag);
    if (backView && isFrontOnlyAccessory(tag)) return false;
    if (conflictsWithPullover(tag, wardrobe) || (bedding && beddingHidesTag(tag))) return false;
    if (towelOnly && isConflictingTowelBottom(tag)) return false;
    if (cropBottom && !hasLowerFocus && isOffFrameLowerGarmentState(tag)) return false;
    if (isOffFrameFootwear(tag, framing, footFocus, requiredSlots)) return false;
    if (LOWER_BARE.test(key)) return isUndressed ? !cropBottom : tag === lowerBare;
    if (!cropBottom || isUndressed || hasLowerFocus) return true;
    return !LOWER_UNDRESSED.test(key);
  };
  return {
    tags, accessories, budgetTrimmed, isUndressed, lowerBare, keep,
    state: state.filter(tag => {
      const key = tokenKey(tag);
      return keep(tag) && !isBare(key)
        && !(cropFeet && FOOT_STATE.test(key))
        && !(cropBottom && !isUndressed && !hasLowerFocus && LOWER_EXPOSURE_IN_UPPER.test(key));
    }),
    visibility: visibilityEntries,
  };
}

const OBSERVER_ARM = /\b(?:pov hands?|pov arms?|hands?|arms?|forearms?|wrists?|fingers?|holding|grabbing|gripping|touching|reaching|stroking|patting|caressing|hugging|embracing|pulling|pushing|pinching|lifting|carrying|wiping|adjusting|offering|handing|passing|pressing|resting|bracing)\b/;
const OBSERVER_TORSO = /\b(?:lower body|lower torso|torso|chest|shoulders?|waist|thighs?|lap|hips?|lying on back)\b/;
const OBSERVER_INTIMATE_LOWER = /\b(?:pov crotch|pov penis|penis|erection|erect|crotch|groin|lower body|lower torso|thighs?|lap|hips?|lying on back|thrusting|inserted|poised at|pants down|shorts down|shorts pulled|trousers down|unzipped|open fly|nude|naked|faceless male)\b/;
const OBSERVER_PART = /\b(?:thumb|palm|fist|legs?|feet|foot|collar|sleeves?|cuffs?|shirt|crotch|penis|placing|massaging|waving)\b/;
const observerVisible = (key: string) => OBSERVER_ARM.test(key) || OBSERVER_TORSO.test(key) || OBSERVER_PART.test(key) || OBSERVER_INTIMATE_LOWER.test(key);
const ARM_COVERAGE = /\b(?:bare arms?|bare forearms?|bare skin|nude|naked|shirtless|topless|sleeves?|cuffs?|gloves?)\b/;
const SHORT_SLEEVE = /\b(?:sleeveless|tank top|camisole|spaghetti strap|halter|tube top|short[- ]sleeves?|t[- ]?shirt|tee|polo)\b/;
const LONG_SLEEVE = /\b(?:sweatshirt|hoodie|sweater|jacket|coat|blazer|cardigan|tracksuit|long[- ]sleeves?|shirt|blouse|robe|uniform|suit|turtleneck|jersey)\b/;
const SLEEVE_MODIFIER = /\b(?:(?:dark|light|charcoal|navy|cream|beige|heather|olive|sky|pastel|black|white|gray|grey|blue|red|pink|green|brown|tan|khaki|yellow|purple) |off-)?(?:black|white|gray|grey|blue|navy|red|pink|green|brown|tan|khaki|beige|cream|yellow|purple|plaid|leather|denim)\b/;

function observerCoverageTags(person: FramePerson, visible: string[], nl: string) {
  const { wardrobe } = person;
  const keys = visible.map(tokenKey);
  const undressed = (wardrobe !== null && emptyCore(wardrobe))
    || [...keys, ...(wardrobe?.state ?? []).flatMap(split).map(tokenKey)].some(key => isBare(key) || UPPER_BARE.test(key));
  if (!wardrobe && !undressed) return [];
  const text = [...keys, tokenKey(nl)].join(', ');
  const needsArms = OBSERVER_ARM.test(text) && !keys.some(key => ARM_COVERAGE.test(key));
  const upperBare = undressed || (wardrobe && !wardrobe.outer.trim() && !wardrobe.dress.trim()
    && (!wardrobe.top.trim() || UPPER_BARE.test(tokenKey(wardrobe.top))));
  if (upperBare) {
    const tags = [];
    if (undressed && (OBSERVER_TORSO.test(text) || OBSERVER_INTIMATE_LOWER.test(text))
      && !keys.some(key => /^(?:nude|naked|bare skin)$/.test(key))) tags.push('nude');
    if (needsArms) tags.push('bare arms');
    return tags;
  }
  if (!wardrobe || !needsArms) return [];
  const first = (value: string) => tokenKey(garmentTags(value, person.restored)[0] ?? '');
  const outer = first(wardrobe.outer), top = first(wardrobe.top);
  const garment = /\bvest\b/.test(outer) && LONG_SLEEVE.test(top) ? top : outer || top || first(wardrobe.dress);
  if (SHORT_SLEEVE.test(garment) || /\bvest\b/.test(garment)) return ['bare arms'];
  if (!LONG_SLEEVE.test(garment)) return [];
  return [(garment.match(SLEEVE_MODIFIER)?.[0] ?? 'long') + ' sleeves'];
}

const OBSERVER_POSE = /^(?:seated|sitting|standing|kneeling|crouching)(?: (?:on|at|beside|by) [\w -]+)?$/;
const OBSERVER_GARMENT = /^(?:[\w-]+ )*(?:pants|jeans|shorts|trousers|skirt|slacks|leggings|panties|boxers|sweatshirt|hoodie|sweater|jacket|coat|blazer|cardigan|tracksuit|(?:t-?)?shirt|blouse|robe|uniform|suit|turtleneck|jersey|vest|dress|top)$/;

const observerDetail = (key: string) => OBSERVER_ARM.test(key)
  || OBSERVER_INTIMATE_LOWER.test(key)
  || /\b(?:thumbs?|palms?|fists?|legs?|feet|foot|knees?|shirt collar|sleeves?|cuffs?|gloves?|waving|pointing|writing|wielding|slapping|hands? on|pov prop|phone|camera|flashlight|cup|book)\b/.test(key);

function foregroundClothing(key: string) {
  return /^(?:bulge|unzipped|open fly|(?:[\w-]+ )?(?:trouser leg|waistband))$/.test(key)
    || /^(?=.*\b(?:pants|jeans|shorts|trousers|underwear|boxers|briefs|slacks)\b)(?=.*\b(?:wet|damp|soaked|tight|lowered|down|unzipped|denim|leather|silk|waistband|bulge)\b)[\w -]+$/.test(key);
}

function observerMotion(person: ShotCharacterSnapshot, motion: string[], nl = '', explicit = false) {
  const { body, wardrobe } = person;
  const look = new Set(body ? [body.hair, body.eyes, body.body, body.extra].flatMap(split).map(tokenKey) : []);
  const garments = new Set(wardrobe ? SLOTS.flatMap(slot => split(wardrobe[slot])).map(tokenKey) : []);
  const cues = observerCues(motion, nl);
  const visible = cues.tags.filter(tag => {
    const key = tokenKey(tag);
    if (key === 'head out of frame') return false;
    if (foregroundClothing(key)) return !tag.startsWith('-');
    if (/^(?:[\w-]+ ){0,4}(?:face|eyes|hair|bangs|hairstyle|jawline|nose|lips)$/.test(key)
      && !OBSERVER_ARM.test(key)) return false;
    if (explicit && !OBSERVER_TORSO.test(key) && !observerDetail(key) && !ARM_COVERAGE.test(key) && !/^(?:source|target|mutual)#/.test(key)) return false;
    if (OBSERVER_GARMENT.test(key) && !OBSERVER_ARM.test(key)) return false;
    return english(tag) && !OBSERVER_POSE.test(key) && !look.has(key) && !garments.has(key) && !hairColor(key) && !isColorTrait(key, 'eyes')
      && !/^(?:long|short|wavy|curly|straight|messy) hair$/.test(key);
  });
  const visibleNl = cues.nl.split(', ').filter(part => foregroundClothing(part) || OBSERVER_TORSO.test(part)
    || (explicit ? observerDetail(part) : observerVisible(part))).join(', ');
  const evidence = [...visible.map(tokenKey), ...visibleNl.split(', ')];
  const regions = new Set<ObserverProjection['visibleRegions'][number]>();
  for (const key of evidence) {
    if (foregroundClothing(key)) regions.add('clothing');
    else if (OBSERVER_ARM.test(key)) regions.add('arms');
    else if (OBSERVER_TORSO.test(key)) regions.add('torso');
    else if (/^(?:source|target|mutual)#/.test(key)) regions.add('contact');
    else if ((explicit ? observerDetail(key) : observerVisible(key)) && key !== 'faceless male') regions.add('body');
  }
  const poses = new Set(cues.tags.map(tokenKey).filter(key => /^(standing|sitting)$/.test(key)));
  const describedPose = cues.nl.match(/^(?:(?:he|she|viewer|the viewer) (?:is )?)?(standing|sitting)\b/)?.[1];
  if (describedPose) poses.add(describedPose);
  const supportPose = regions.size && poses.size === 1 ? [...poses][0] : undefined;
  const projection: ObserverProjection = {
    observerId: person.id, name: person.canonical, visibleRegions: [...regions], visible: !!regions.size,
    supportPose, requiredTags: visible.filter(tag => foregroundClothing(tokenKey(tag))),
  };
  if (supportPose) visible.push(supportPose);
  return { ...cues, tags: visible, nl: visibleNl, projection };
}

function characterLead({ gender, body }: FramePerson) {
  if (gender !== 'boy' || !body) return gender;
  const look = [body.hair, body.eyes, body.body, body.extra].flatMap(split)
    .filter(tag => !isKinshipClonePhrase(tag)).map(tokenKey).join(', ');
  const withoutMiddleAge = look.replace(/\bmiddle[- ]aged\b/g, '');
  if (/\b(?:elderly|old man|aged|grandfather|grandpa|senior|wrinkled face|wrinkled skin)\b/.test(withoutMiddleAge)) {
    return 'old man';
  }
  return withoutMiddleAge !== look || /\bmature male\b/.test(look) ? 'mature male' : 'boy';
}

function observerCaption(person: FramePerson, visible: string[], nl: string, single: boolean) {
  return joinTags([characterLead(person), 'head out of frame',
    ...visible.filter(t => !single || tokenKey(t) !== 'pov hands'), ...observerCoverageTags(person, visible, nl)]);
}

function translatedPerson(shot: ShotSnapshot, name: string, resolveRef: ComposeOptions['resolveRef']) {
  const id = resolveRef(name);
  return shot.characters.find(c => c.id === id) ?? shot.characters.find(c => c.canonical === name);
}

/** 第二棒保留译文，用共享意图投影修复已确认的本镜事实。 */
export function projectTranslatedCast(
  shot: ShotSnapshot, base: string, characters: ImageInsertion['characters'], resolveRef: ComposeOptions['resolveRef'],
  segmented?: V3SegmentedStory, baseNl = '',
) {
  const viewerId = shot.camera === 'pov' ? shot.viewerId : undefined;
  const personFor = (name: string) => translatedPerson(shot, name, resolveRef);
  const removedInvalidInteractions: string[] = [];
  let observerProjection: ObserverProjection | undefined;
  let viewerVisible = false;
  let single = false;
  const cleanCast = characters.map(ch => ({
    ...ch, tag: joinTags(groupWeightedTags(split(ch.tag)).flatMap(tag => cleanInteraction(tag, removedInvalidInteractions))),
  }));
  const projected = !viewerId ? cleanCast : cleanCast.flatMap(ch => {
    const person = personFor(ch.name);
    if (!person || person.id !== viewerId) return [ch];
    const cues = observerMotion(person, groupWeightedTags(split(ch.tag)), ch.nl, true);
    observerProjection = { ...cues.projection, name: ch.name };
    if (!observerProjection.visible) return [];
    viewerVisible = true;
    single = isSingleHand(cues.tags, cues.nl);
    return [{ ...ch, tag: observerCaption(person, cues.tags, cues.nl, single), nl: cues.nl }];
  });
  const sceneTags = split(base);
  const observerChars = projected.map(ch => {
    const person = personFor(ch.name);
    const tags = split(ch.tag);
    if (person) tags.unshift(characterLead(person));
    return { tags, nl: ch.nl };
  });
  const stripPov = shot.camera === 'pov' && analyzeNonInteractiveObserver({
    baseTags: sceneTags,
    baseNl,
    chars: observerChars,
    hasPartialObserver: viewerVisible || observerChars.some(ch => isPartialObserverBlock(ch.tags)),
  }).stripPov;
  if (viewerId) {
    const scene = sceneTags.filter(t => {
      const key = tokenKey(t);
      if ((!viewerVisible || stripPov) && POV.test(key)) return false;
      if (single && key === 'pov hands') return false;
      return !GENERIC_COUNT.test(key) && !GENDERED_COUNT.test(key) && !/^(solo|hetero|girl focus)$/.test(key);
    });
    const cast = shot.characters.filter(c => viewerVisible || c.id !== viewerId);
    const count = counts(cast.filter(c => c.gender === 'girl').length, cast.filter(c => c.gender === 'boy').length, cast.length);
    base = joinTags([...count, ...(stripPov ? [] : ['pov']), ...scene]);
  } else if (stripPov) {
    base = joinTags(sceneTags.filter(tag => !POV.test(tokenKey(tag))));
  }

  const ordered = projected.map((ch, index) => {
    const person = personFor(ch.name);
    const tags = groupWeightedTags(split(ch.tag));
    const partial = person?.id === viewerId && !!viewerId || isPartialObserverBlock(tags);
    return { id: person?.id ?? `translated-${index}`, canonical: person?.canonical ?? ch.name,
      tags: partial ? tags : normalizeEverydayMotion(tags), nl: ch.nl, ch, person, gender: person?.gender, partial };
  });
  // 只用分镜角色顺序分配新方位，译文的输出顺序仍由最终方位决定。
  const ranks = new Map(shot.characters.map((person, index) => [person.id, index]));
  const stable = [...ordered].sort((a, b) => (ranks.get(a.id) ?? Infinity) - (ranks.get(b.id) ?? Infinity));
  const baseTags = normalizePartialUnderwaterTags(groupWeightedTags(split(base)));
  const { framing: requested, prefix } = frameScene(baseTags, shot.shotSize);
  const originalFraming = split(shot.shotSize).map(tokenKey).find(isShot) ?? requested;
  const footFocus = [...baseTags, ...prefix].some(tag => tokenKey(tag) === 'foot focus');
  const pov = !stripPov && (shot.camera === 'pov' || baseTags.some(tag => POV.test(tokenKey(tag))));
  const intent = analyzeFrameIntent([...baseTags, ...prefix], stable, requested,
    shot.action, selectedSentence(shot.pos, segmented), pov, footFocus, baseNl);
  const finalScene = projectedFramingTags(intent.scene, requested, intent.framing, intent.footFocus);
  const inferredHairLengths: NonNullable<WardrobeFrameDiagnostic['inferredHairLengths']> = {};
  const hiddenEyeActors: string[] = [];
  const setting = [...finalScene, baseNl].map(tokenKey).join(', ');
  const byId = new Map(intent.actors.map(actor => [actor.id, actor]));
  const widened = intent.framing !== requested;
  const rendered = ordered.map(actor => {
    const { person, partial } = actor;
    let tags = byId.get(actor.id)?.tags ?? actor.tags;
    tags = reconcileBodyCrop(finalScene, tags);
    const covered = classifyEyeVisibility(ordered.length === 1 ? [...finalScene, ...tags] : tags) === 'covered';
    if (covered) tags = stripHiddenEyeTags(tags, new Set(split(person?.body?.eyes ?? '').map(tokenKey)));
    let nl = covered ? stripCoveredNl(actor.nl ?? '') : actor.nl;
    let hair: string[] = [];
    const requiredSlots = intent.requiredSlots.filter(requirement => requirement.actorId === actor.id)
      .flatMap(requirement => requirement.slots);
    let clothing = tags.filter(tag => OBSERVER_GARMENT.test(tokenKey(tag)));
    let requiredOutfit: string[] = [];
    if (!partial && person) {
      const eyeView = resolveBackViewEyeVisibility(finalScene, tags, nl);
      const hidden = eyeView === 'hidden';
      if (eyeView === 'uncertain' && !covered) {
        const colors = split(person.body?.eyes ?? '').filter(t => isEyeColorTrait(tokenKey(t)) && keepUncertainEyeTag(t));
        tags = tags.filter(t => keepUncertainEyeTag(t) && !(colors.length && isEyeColorTrait(tokenKey(t))));
        tags.push(...colors);
      }
      if (hidden || covered) hiddenEyeActors.push(person.id);
      if (hidden) {
        const fixedEyes = new Set(split(person.body?.eyes ?? '').map(tokenKey));
        tags = tags.filter(tag => {
          const key = tokenKey(tag);
          return isClosedEyeCue(tag) || isEyeOcclusionCue(tag) || !fixedEyes.has(key) && !isBackViewEyeDetail(key) && !VIEWER_GAZE_TAG_RE.test(key);
        });
        nl = stripViewerGazeNl(nl);
      }
      const fixedHair = person.body?.hair ?? '';
      // Remove only conflicting members so unrelated weighted details retain their scope.
      const fixedAnchor = deriveRenderHair(fixedHair, []).tags.find(tag => hasNativeHairAnchor([tag]));
      const fixedLength = fixedAnchor && explicitHairLength(fixedAnchor);
      if (fixedLength) {
        tags = tags.flatMap(tag => {
          if (tag.startsWith('-')) return [tag];
          const group = tag.match(/^(\+?[\d.]+::)(.+)::$/);
          const parts = (group?.[2] ?? tag).split(',').map(part => part.trim());
          const kept = parts.filter(part => {
            const length = explicitHairLength(part);
            return !length || length === fixedLength;
          });
          if (kept.length === parts.length) return [tag];
          return kept.length ? [group ? group[1] + kept.join(', ') + '::' : kept.join(', ')] : [];
        });
      }
      const tiedChange = hasTiedHairChange([...(person.wardrobe?.state ?? []), ...tags.filter(t => !t.startsWith('-'))]);
      if (tiedChange) tags = tags.map(cleanTiedHairContour).filter(Boolean);
      const translatedHair = tags.filter(tag => !tag.startsWith('-') && (isSelfHairChange(tag) || explicitHairLength(tag) || hairColor(tokenKey(tag))));
      const anchored = deriveRenderHair(fixedHair || translatedHair.join(', '),
        [...(person.wardrobe?.state ?? []), ...translatedHair.filter(tag => isSelfHairChange(tag) || explicitHairLength(tag))]);
      const tiedKnown = !!inferTiedHairAnchor(frameHair(fixedHair, []).filter(tag => !explicitHairLength(tag)));
      const tiedTranslated = !!inferTiedHairAnchor(translatedHair.filter(tag => !explicitHairLength(tag)));
      const locked = anchored.tags.find(tag => hasNativeHairAnchor([tag]));
      const length = locked && explicitHairLength(locked);
      const matches = length && translatedHair.some(tag => hasNativeHairAnchor([tag]) && explicitHairLength(tag) === length);
      if (!matches && (length || anchored.inferred || tiedKnown || tiedTranslated || tiedChange)) {
        if (anchored.inferred) inferredHairLengths[person.id] = anchored.inferred.length;
        hair = groupWeightedTags([...anchored.tags, ...translatedHair.filter(tag => hairColor(tokenKey(tag))
          && !explicitHairLength(tag) && !anchored.tags.some(locked => hairColor(tokenKey(locked))))]);
        const first = tags.findIndex(tag => translatedHair.includes(tag));
        const at = first < 0 ? Number(/^(?:1?girl|1?boy|woman|man)$/.test(tokenKey(tags[0] ?? ''))) : first;
        tags = [...tags.slice(0, at), ...hair,
          ...tags.slice(at).filter(tag => !translatedHair.includes(tag) || isLooseHairChange(tag))];
      }
      const compiled = outfitTags(person, tags, [], intent.framing, intent.footFocus, nl, directedLowerFocus(finalScene), setting,
        isBackViewFrame(finalScene, tags), ordered.length, requiredSlots, shot.action);
      const inferredTopless = compiled.tags.includes('topless') && !tags.some(tag => isBare(tokenKey(tag)));
      tags = tags.filter(tag => compiled.keep(tag)
        && !(inferredTopless && isConflictingMotionGarment(tokenKey(tag), person.wardrobe, isPureInnerwear, isPureLegwear)));
      clothing = clothing.filter(compiled.keep);
      const coverage = compiled.tags.filter(tag => BARE_COVERAGE.test(tokenKey(tag)));
      tags = [...tags, ...coverage];
      clothing = [...clothing, ...coverage];
      requiredOutfit = [...coverage, ...tags.filter(isSignatureUniformAccessory).slice(0, 1)];
      if ((widened || requiredSlots.length) && person.wardrobe) {
        const slots = compiled.visibility.filter(entry => requiredSlots.some(slot => slot === entry.slot));
        const slotOutfit = slots.flatMap(entry => split(entry.compiled ?? ''))
          .filter(tag => compiled.tags.some(compiledTag => tokenKey(compiledTag) === tokenKey(tag)));
        requiredOutfit.push(...slotOutfit);
        const omitted = new Set(slots.filter(entry => entry.level === 'HIDDEN').flatMap(entry =>
          SLOTS.filter(slot => slot === entry.slot).flatMap(slot => split(person.wardrobe![slot]).map(tokenKey))));
        const addition = widened ? compiled.tags : slotOutfit;
        tags = [...tags.filter(tag => !omitted.has(tokenKey(tag))), ...addition];
        clothing = [...clothing.filter(tag => !omitted.has(tokenKey(tag))), ...addition];
      }
    }
    return { ...actor, tags, nl, hair, clothing, requiredOutfit };
  });
  const ownership = resolveGarmentOwnership(finalScene, rendered.map(actor => ({
    id: actor.id, tags: actor.tags, wardrobe: actor.person?.wardrobe ?? null,
    visibleClothing: actor.clothing, partial: actor.partial,
  })));
  const ownedScene = resolvePropOwnership(ownership.scene, ownership.actors, baseNl);
  const compacted = rendered.map(({ ch, person, nl, hair, clothing, requiredOutfit, partial }, index) => {
    const tags = normalizeAppearanceForRender(reconcileBodyCrop(finalScene, ownership.actors[index].tags));
    if (pov || partial || !hasFemaleSubject(shot) || person?.gender !== 'boy') return { ...ch, nl, tag: joinTags(tags) };
    const eyes = tags.filter(t => !isEyeOcclusionCue(t) && !/^looking /.test(tokenKey(t))
      && (isBackViewEyeDetail(tokenKey(t)) || /\beye highlights?\b/.test(tokenKey(t))));
    const body = tags.filter(t => /\b(?:build|figure|stature|skin|freckles|scar|physique|young man|middle-aged man|adult man|tall|muscular|slender)\b/.test(tokenKey(t)));
    const motion = tags.filter(t => !eyes.includes(t) && !body.includes(t) && !hair.includes(t) && !clothing.includes(t) && !/^(?:1?boy|man|old man|mature male)$/.test(tokenKey(t)));
    const age = tags.find(t => /^(?:old man|mature male)$/.test(tokenKey(t)));
    const budget = budgetCharacterCaption({
      keepEyesTogether: true,
      supportingMale: true, castCount: projected.length, lead: age ?? characterLead(person),
      hair, eyes, body, extra: [], outfit: clothing, motion, requiredOutfit,
    });
    return { ...ch, nl, tag: joinTags(budget.tags) };
  });
  return {
    base: joinTags(trimCroppedBaseState(ownedScene, intent.framing, compacted.map(ch => ch.tag))),
    characters: compacted, observerProjection, removedInvalidInteractions,
    framing: intent.framing,
    repairs: {
      ...(intent.framing !== originalFraming && (intent.framing !== requested || intent.requiredSlots.length)
        && { originalFraming, finalFraming: intent.framing }),
      ...(hiddenEyeActors.length && { hiddenEyeActors }),
      ...(Object.keys(inferredHairLengths).length && { inferredHairLengths }),
      ...(intent.assigned.length && { assignedPositions: intent.assigned }),
      ...(intent.repaired.length && { repairedTravelActors: intent.repaired }),
      ...(ownership.repaired.length && { repairedGarmentOwners: ownership.repaired }),
    },
  };
}

interface CharacterCompileResult {
  tag: string;
  diagnostic: Omit<ActorWardrobeDiagnostic, 'removedActorNlConflicts'>;
  isNudeOrUndressing: boolean;
  inferredHair?: ReturnType<typeof deriveRenderHair>['inferred'];
}

function tiedChangeInputHas(changes: readonly string[]): boolean {
  return hasTiedHairChange(changes);
}

const CLASSROOM_HAND_RAISE_RE = /举手|举起(?:一只|左|右)?手.{0,8}(?:回答|发言|提问)|\brais(?:e[sd]?|ing) (?:(?:a|her|his|one|left|right) ){0,2}hand\b/i;
const CLASSROOM_VENUE_RE = /课堂|教室|课桌|讲台|\b(?:class(?:room)?|school desk|wooden desk|desk)\b/i;
const CLASSROOM_HAND_RAISE_EXCLUDE_RE = /敬礼|遮眼|挥手|捂嘴|双手|抓住.{0,6}手|伸手抓|\b(?:salute|saluting|shielding (?:her |his )?eyes|waving|covering (?:her |his )?mouth|both arms up|grabbing .{0,20}hand|reaching for|reaching out to grab)\b/i;
const CLASSROOM_MISLEADING_TAG_RE = /^(?:sitting at desk|open hand|outstretched arm|toward (?:the )?viewer)$/;

function isClassroomHandRaise(
  sentence: string | undefined,
  action: string,
  baseNl: string,
  scene: readonly string[],
  actorTags: readonly string[],
): boolean {
  const ctx = [sentence ?? '', action, baseNl, ...scene, ...actorTags].join(', ');
  if (!CLASSROOM_HAND_RAISE_RE.test(ctx) || !CLASSROOM_VENUE_RE.test(ctx)) return false;
  if (CLASSROOM_HAND_RAISE_EXCLUDE_RE.test(ctx)) return false;
  return /\b(?:sitting|seated|desk)\b|坐|课桌/.test(ctx);
}

export function normalizeClassroomHandRaise(tags: readonly string[], enabled: boolean): string[] {
  if (!enabled) return [...tags];
  const filtered = tags.filter(t => !CLASSROOM_MISLEADING_TAG_RE.test(tokenKey(t)));
  const keys = new Set(filtered.map(tokenKey));
  const additions = ['sitting on chair', 'behind desk', 'arm up', 'hand up'].filter(tag => !keys.has(tag));
  return [...filtered, ...additions];
}

function characterTags(
  person: FramePerson, motion: string[], framing: string, footFocus: boolean, eyewearOff: boolean,
  frameText = '', setting = '', dropAmbiguousMirror = false, backView = false, castCount = 1,
  supportingMale = false, removedHairConflicts: string[] = [],
  projection?: { action: string; actorNl: string; baseFocus: boolean; renderHairAnchors: boolean; uncertainEyes: boolean; hideEyes: boolean; requiredSlots: readonly ConditionSlot[] },
): CharacterCompileResult {
  const { body, wardrobe } = person;
  // 衣物由投影统一决定，模型复述的画外槽位不能经 motion 绕过景别或裸身状态。
  const garments = new Set(wardrobe ? SLOTS.flatMap(slot => split(wardrobe[slot])).map(tokenKey) : []);
  const lead = characterLead(person);
  const actions = motion.map(tokenKey);
  const hideHead = actions.some(key => /^head out of frame$/.test(key));
  const hideFace = hideHead || actions.some(key => /^faceless(?: (?:male|female))?$/.test(key));
  const FACIAL_DETAIL_RE = /\b(?:(?:round|oval|heart[- ]shaped|angular) face|sharp jawline|high nose bridge|full cheeks|defined cheekbones|lipstick|lip gloss|freckles|beauty mark|glasses|eyeglasses|spectacles|sunglasses)\b/;
  const HEAD_ACCESSORY_RE = /\b(?:hairpin|hair clip|hair ribbon|headband|hairband|scrunchie|hair stick|beret|hair ornament|earrings?|ear cuff|hair bow)\b/;
  const awake = actions.some(key => AWAKE.test(key)) && !actions.some(key => ASLEEP.test(key));
  const freeArms = actions.some(key => FREE_ARM_ACTION.test(key)) && !actions.some(key => RESTRAINT_CUE.test(key));
  const state = (wardrobe?.state ?? []).flatMap(stableStateTags).filter(tag => {
    const key = tokenKey(tag);
    return !(awake && ASLEEP.test(key)) && !(freeArms && RESTRAINT_STATE.test(key));
  });
  const changes = [...motion, ...state];
  const otherBodyText = [body?.body, body?.extra].filter(Boolean).join(', ');
  const baseHairText = person.gender === 'girl' && !tiedChangeInputHas(changes) && body?.hair
    && !/\b(?:ponytail|twintails|twin braids|braids?|hair bun|buns?|updo|bob cut|wavy hair|curly hair)\b/i.test(otherBodyText)
    ? ensureHairContour(body.hair)
    : (body?.hair ?? '');
  const renderedHair = deriveRenderHair(baseHairText, changes, projection?.renderHairAnchors ?? false);
  const tiedChange = hasTiedHairChange(changes);
  const hair = hideHead ? [] : renderedHair.tags.filter(english);
  const safeHair = guardHair(hair, removedHairConflicts);
  const fixedEyeColor = !!body?.eyes && split(body.eyes).some(tag => isEyeColorTrait(tokenKey(tag)));
  const fixedSkin = skinToneGroup(body?.body);
  const covered = classifyEyeVisibility(castCount === 1 ? [...changes, ...split(setting)] : changes) === 'covered';
  const closed = covered
    || actions.some(key => /(?<!\b(?:half|partially|semi)[ -])\b(?:closed eyes|eyes closed|eyes shut|shut eyes)\b/.test(key));
  const compiledOutfit = outfitTags(person, motion, state, framing, footFocus, projection?.actorNl, projection?.baseFocus, setting, backView, castCount, projection?.requiredSlots, projection?.action);
  const { tags: outfit, lowerBare } = compiledOutfit;
  const isNudeFrame = compiledOutfit.isUndressed;
  const isUndressingFrame = actions.some(key => UNDRESSING.test(key));
  const checkStaticConflict = !!wardrobe && !isNudeFrame && !person.restored && !isUndressingFrame;
  const allowPrivateAnatomy = isNudeFrame || outfit.some(tag => tokenKey(tag) === 'topless') || !!lowerBare
    || PRIVATE_ANATOMY_ALLOW_CUE.test(frameText)
    || changes.some(tag => PRIVATE_ANATOMY_ALLOW_CUE.test(tokenKey(tag)));
  const venueSetting = setting.replace(/\b(?:kitchen |cooking )?apron\b/g, '');
  const keepApron = !setting || APRON_VENUE.test(venueSetting);
  const removedMotionConflicts: string[] = [];
  const dynamic = motion.flatMap(tag => {
    const key = tokenKey(tag);
    if (
      garments.has(key)
      || !compiledOutfit.keep(tag)
      || isBare(key)
      || (fixedEyeColor && isEyeColorTrait(key))
      || (fixedSkin && isConflictingSkinTone(key, fixedSkin))
    ) return [];
    if (checkStaticConflict && isConflictingMotionGarment(key, wardrobe, isPureInnerwear, isPureLegwear)) {
      removedMotionConflicts.push(tag);
      return [];
    }
    // 非厨房场景剥离残留围裙词，防止从上楼串进浴室/病房。
    if (!keepApron && APRON_WEAR.test(key)) return [];
    // 多人非镜面视角同时剥离残余的“望向镜子”动作，避免诱发镜中第三人分身。
    if (dropAmbiguousMirror) {
      if (/^looking (?:at|in|into|toward) (?:the )?mirror$/.test(key)) return [];
      if (/\btoward (?:the )?mirror\b/.test(key)) {
        const cleaned = tag.replace(/\s+toward\s+(?:the\s+)?mirror\b/i, '').trim();
        return cleaned ? [cleaned] : [];
      }
    }
    // 裸身帧剥离误混入的穿衣/辅具词（含短语内 clothed chest），防止同帧穿衣角色把裸身角色染穿衣。
    if (isNudeFrame) {
      if (key === 'clothed' || isNonPermanentExtra(tag)) return [];
      if (/\bclothed\b/i.test(tag)) {
        const cleaned = tag.replace(/\bclothed\s+/gi, '').replace(/\s+\bclothed\b/gi, '').trim();
        return cleaned ? [cleaned] : [];
      }
    }
    return [tag];
  });
  const visible = (t: string) => english(t) && !(tiedChange && isLooseHairTip(t)) && !(eyewearOff && hasEyewear(t))
    && (allowPrivateAnatomy || !isPrivateAnatomy(t))
    && (!covered || !isHiddenEyeDetail(t))
    && (!projection?.uncertainEyes || keepUncertainEyeTag(t))
    && (!projection?.hideEyes || isClosedEyeCue(t) || isEyeOcclusionCue(t) || (!isBackViewEyeDetail(tokenKey(t)) && !VIEWER_GAZE_TAG_RE.test(tokenKey(t))))
    && (!lowerBare || t === lowerBare || !LOWER_BARE.test(tokenKey(t)));
  const actorLook = [body?.hair, body?.eyes, body?.body, body?.extra, ...motion, wardrobe?.accessory, ...(wardrobe?.state ?? [])];
  const allowKemonomimi = actorLook.some(value => /\b(?:fox girl|fox ears|fox tail|kitsune|kemonomimi|animal ears)\b/.test(tokenKey(value ?? '')));
  const safeEye = (tag: string) => allowKemonomimi
    ? tag
    : tag.replace(/\b(?:upturned[\s_]+)?fox[\s_]+eyes\b/gi, 'upturned sharp eyes');
  const { tags, finalClothingTags, ...budget } = budgetCharacterCaption({
    keepEyesTogether: true,
    castCount, supportingMale,
    lead: lead === 'other' ? '' : lead,
    hair: normalizeAppearanceForRender(hair.filter(visible)),
    eyes: !hideFace && !closed && !projection?.hideEyes && body ? split(body.eyes).map(safeEye).filter(visible) : [],
    body: normalizeAppearanceForRender(expandSafeBustTags(normalizeBodySkinTags(cleanBodyFragments(body?.body))).filter(t => visible(t) && (!hideFace || !FACIAL_DETAIL_RE.test(tokenKey(t))))),
    extra: cleanBodyFragments(body?.extra).filter(t => visible(t) && (!hideFace || !FACIAL_DETAIL_RE.test(tokenKey(t))) && (!hideHead || !HEAD_ACCESSORY_RE.test(tokenKey(t)))),
    outfit: outfit.filter(visible),
    accessories: compiledOutfit.accessories,
    clothingTrimmed: compiledOutfit.budgetTrimmed,
    requiredOutfit: [
      ...outfit.filter(isSignatureUniformAccessory).slice(0, 1),
      ...outfit.filter(tag => BARE_COVERAGE.test(tokenKey(tag))),
      ...compiledOutfit.visibility.filter(entry => projection?.requiredSlots.some(slot => slot === entry.slot))
        .flatMap(entry => split(entry.compiled ?? '')),
    ],
    state: compiledOutfit.state.map(safeHair).filter(visible),
    motion: reconcileBodyCrop([framing], covered ? stripHiddenEyeTags(dynamic) : dynamic).map(safeHair).filter(visible),
  });
  return {
    tag: joinTags(tags),
    isNudeOrUndressing: isNudeFrame || isUndressingFrame,
    inferredHair: renderedHair.inferred,
    diagnostic: {
      id: person.id,
      canonical: person.canonical,
      ...(wardrobe?.activePresetId && { activePresetId: wardrobe.activePresetId }),
      ...(person.activePresetName && { activePresetName: person.activePresetName }),
      ...(wardrobe?.source && { source: wardrobe.source }),
      ...(wardrobe?.wear && { wear: { ...wardrobe.wear } }),
      ...(person.restored && { restoredPublic: true }),
      visibility: compiledOutfit.visibility,
      removedMotionConflicts,
      finalClothingTags,
      estimatedClothingTokens: finalClothingTags.reduce((sum, t) => sum + estimateT5Tokens([t]), 0),
      ...budget,
    },
  };
}

export const MULTI_SHARED_ACTIONS: readonly string[] = [
  'running', 'jumping', 'walking', 'dancing', 'swimming', 'kneeling', 'sitting', 'crouching',
  'lying on back', 'lying on stomach', 'crawling', 'on all fours', 'crying',
];
export const SOLO_GLOBAL_ACTIONS: readonly string[] = [
  ...MULTI_SHARED_ACTIONS, 'squatting', 'lying on side', 'holding sword', 'wielding sword',
  'bondage', 'shibari', 'tied up', 'ahegao',
];
export const DUAL_PAIRED_GLOBAL_ACTIONS: readonly string[] = [
  'hug', 'hug from behind', 'holding hands', 'sword fighting', 'princess carry', 'piggyback',
  'kabedon', 'sitting on lap', 'lap pillow', 'kiss', 'french kiss', 'fellatio', 'cunnilingus',
  'paizuri', 'handjob', 'footjob', 'sex', 'missionary', 'cowgirl', 'doggystyle', 'mating press',
  'breast grab', 'groping', 'spanking', 'whipping', 'straddling', 'foot licking', 'breast sucking',
  'leash', 'fingering',
];
/** 本身语义即代表整幅画面核心交互的大词（即使角色块漏写 source#/target# 也可安全提拔 1 个到 Base）。 */
export const UNPAIRED_GLOBAL_SCENE_ACTIONS: readonly string[] = [
  'princess carry', 'piggyback', 'kabedon', 'sitting on lap', 'lap pillow', 'sword fighting',
  'cooperative fellatio', 'fellatio', 'cunnilingus', 'paizuri', 'handjob', 'footjob',
  'missionary', 'cowgirl', 'doggystyle', 'mating press', 'spanking', 'whipping', 'bondage', 'shibari',
  'french kiss', 'breast sucking', 'foot licking', 'fingering', 'leash',
];
export const GROUP_SCENE_ACTIONS: readonly string[] = ['threesome', 'group sex', 'cooperative fellatio'];

const posture = /^(?:standing|walking|running|jumping|dancing|swimming|kneeling|sitting|squatting|crouching|lying(?: on (?:back|stomach|side))?|crawling|on all fours)$/;
const supportAction = /^(?:princess carry|piggyback|sitting on lap|lap pillow|missionary|cowgirl|doggystyle|mating press)$/;

function pairedAction(action: string, a: Set<string>, b: Set<string>) {
  const source = contactKey('source#' + action)!;
  const target = contactKey('target#' + action)!;
  return (a.has(source) && b.has(target)) || (b.has(source) && a.has(target))
    || (a.has('mutual#' + action) && b.has('mutual#' + action));
}

/** 只读最终角色块。动作必须在配对、双手冗余和景别清洗后仍然成立。 */
const SOLO_DAILY_ACTIONS = new Set(['shushing', 'finger to mouth', 'hand up', 'arm up', 'covering eyes', 'covering face',
  'hand covering nose', 'covering nose', 'pinching nose', 'wiping tears', 'waving', 'pointing', 'peeking', 'bowing', 'holding phone', 'holding umbrella', 'outstretched arm', 'pout']);
const POV_FOREGROUND_SAFE_ACTIONS = new Set(['shushing', 'finger to mouth', 'covering eyes', 'covering face', 'hand covering nose', 'covering nose', 'pinching nose', 'pout']);

export function promoteActionAnchors(baseTag: string, characters: readonly { tag: string; nl?: string }[]): string {
  const base = groupWeightedTags(baseTag.split(',').map(t => t.trim()).filter(Boolean));
  const keys = base.map(tokenKey);
  const pov = keys.some(k => POV.test(k));
  const blocks = characters.map(ch => ({ tags: groupWeightedTags(split(ch.tag)), nl: ch.nl }));
  const observers = blocks.filter(ch => isPartialObserverBlock(ch.tags));
  const full = blocks.filter(ch => !isPartialObserverBlock(ch.tags));
  if (!full.length || (pov && full.length !== 1) || observers.length > (pov ? 1 : 0)) return baseTag;
  const observer = observers[0];
  if (observer) {
    const cues = observerCues(observer.tags, observer.nl);
    const text = [...cues.tags, cues.nl].map(tokenKey).join(', ');
    if (OBSERVER_TORSO.test(text) || /\b(?:pov hands|legs?|crotch|feet|penis)\b/.test(text)
      || !isSingleHand([...cues.tags.map(t => tokenKey(t) === 'pov hand' ? 'one hand' : t)], cues.nl)) return baseTag;
  }
  const cast = full.map(ch => new Set(ch.tags.map(t => contactKey(t) ?? tokenKey(t))));
  if (!pov && cast.some(tags => [...tags].some(k => POV.test(k)))) return baseTag;
  const daily = full.length === 1 && (pov || keys.some(isShot)) ? [...cast[0]].filter(key =>
    (observer ? POV_FOREGROUND_SAFE_ACTIONS : SOLO_DAILY_ACTIONS).has(key)
    && !base.some(tag => tag.includes(',') && tokenKey(tag).split(/, */).includes(key))
    && !observer?.tags.some(tag => tokenKey(tag).replace(/^\w+#/, '') === key)) : [];

  const isGirlHuggingBoyFromBehind = cast.length === 2
    && ((cast[0].has('girl') && cast[0].has('source#hug from behind') && !cast[1].has('girl') && cast[1].has('target#hug from behind'))
      || (cast[1].has('girl') && cast[1].has('source#hug from behind') && !cast[0].has('girl') && cast[0].has('target#hug from behind')));
  const paired = cast.length === 2
    ? DUAL_PAIRED_GLOBAL_ACTIONS.filter(action =>
      !(isGirlHuggingBoyFromBehind && action === 'hug from behind')
      && pairedAction(action, cast[0], cast[1]))
    : [];
  const shared = (cast.length === 1 ? SOLO_GLOBAL_ACTIONS : MULTI_SHARED_ACTIONS)
    .filter(action => cast.every(tags => tags.has(action)));
  const globalScene = cast.length === 2 && !paired.length
    ? UNPAIRED_GLOBAL_SCENE_ACTIONS.filter(action => cast.some(tags => tags.has(action))).slice(0, 1)
    : cast.length >= 3
      ? GROUP_SCENE_ACTIONS.filter(action => cast.some(tags => tags.has(action))).slice(0, 1)
      : [];
  const candidates = [...new Set(pov ? daily : [...daily, ...paired, ...globalScene, ...shared])];
  const close = keys.some(k => CLOSE.test(k));
  const cropped = close || keys.includes('upper body');
  const globalPoses = cast.length === 1 ? [...cast[0]] : candidates;
  const postures = new Set([...keys, ...globalPoses].filter(k => posture.test(k))
    .map(k => k === 'on all fours' ? 'crawling' : k));
  const supports = new Set([...keys, ...candidates].filter(k => supportAction.test(k)));
  const anchors = candidates.filter(action => {
    if (keys.includes('lower body') || (close && action !== 'crying' && !daily.includes(action))) return false;
    if (posture.test(action)) return !cropped && postures.size === 1 && !supports.size;
    if (supportAction.test(action)) return !cropped && supports.size === 1 && !postures.size;
    return true;
  }).slice(0, observer ? 1 : 2);
  if (!anchors.length) return baseTag;

  // 已有加权动作随锚点一起前移，避免去重时丢失权重。景别可能原本夹在场景词之间。
  const header: string[] = [];
  const scene: string[] = [];
  for (const [i, tag] of base.entries()) {
    const key = keys[i];
    if (anchors.includes(key)) continue;
    const prefix = GENDERED_COUNT.test(key) || GENERIC_COUNT.test(key) || isShot(key) || POV.test(key)
      || /^(?:solo|yuri|yaoi|hetero|girl focus|boy focus)$/.test(key);
    (prefix ? header : scene).push(tag);
  }
  const promoted = anchors.map(action => base[keys.indexOf(action)] ?? full[0].tags.find(tag => tokenKey(tag) === action) ?? action);
  return [...header, ...promoted, ...scene].join(', ');
}

function projectedFramingTags(tags: string[], original: string, framing: string, footFocus: boolean) {
  let projected = [...tags];
  if (framing !== original) {
    const firstShot = projected.findIndex(tag => isShot(tokenKey(tag)));
    const firstScene = projected.findIndex(tag => {
      const key = tokenKey(tag);
      return !GENDERED_COUNT.test(key) && !GENERIC_COUNT.test(key) && !/^(?:solo|hetero|girl focus|pov)$/.test(key);
    });
    const index = firstShot >= 0 ? firstShot : firstScene >= 0 ? firstScene : projected.length;
    projected = projected.filter(tag => !isShot(tokenKey(tag)));
    projected.splice(index, 0, framing);
  }
  if (footFocus && !projected.some(tag => tokenKey(tag) === 'foot focus')) projected.push('foot focus');
  return projected;
}

// Add textual slots after the existing sort, preserving backend array indices.
function completeTextPositions(
  frame: { tag: string; nl: string; characters: ImageInsertion['characters'] }, pov: boolean, observed: boolean,
) {
  const actors = frame.characters.map(ch => {
    const tags = groupWeightedTags(split(ch.tag));
    return { id: ch.name, canonical: ch.name, tags, nl: ch.nl, partial: isPartialObserverBlock(tags) };
  });
  const scene = split(frame.tag);
  const positions = actors.length === 3 ? assignTrioPositions(scene, actors, pov, frame.nl)
    : assignObservedPairTextPositions(scene, actors, pov, observed, frame.nl);
  return frame.characters.map((ch, i) => positions.actors[i].tags.length === actors[i].tags.length
    ? ch : { ...ch, tag: joinTags(positions.actors[i].tags) });
}

function sortFrameCast(characters: ImageInsertion['characters'], pov: boolean) {
  if (pov || characters.length < 2) return characters;
  const slots = new Map(characters.map(ch => [ch, parseHorizontalSlot(split(ch.tag)).slot]));
  if (new Set([...slots.values()].filter(slot => slot !== null)).size < 2) return characters;
  return [...characters].sort((a, b) => (slots.get(a) ?? 0) - (slots.get(b) ?? 0));
}

export function sanitizeRenderedCharacterNames(
  characters: ImageInsertion['characters'], cast: readonly ShotCharacterSnapshot[], identityFor?: ComposeOptions['identityFor'],
) {
  const internal = /^(?:C|W|S|E)\d+$/i;
  const safe = (name: string) => name && !/(?:[CWSE]\d+|viewer|observer)/i.test(name);
  const used = new Set(characters.map(ch => ch.name).filter(safe));
  const names = new Map<string, string>();
  let index = 0;
  const ordered = [...cast.map(person => person.canonical), ...characters.map(ch => ch.name)];
  for (const name of ordered) {
    if (!internal.test(name) || names.has(name) || !characters.some(ch => ch.name === name)) continue;
    const person = cast.find(p => p.id === name || p.canonical === name);
    const identity = identityFor?.(person?.id ?? name);
    const candidates = [identity?.canonical, person?.canonical, ...(identity?.aliases ?? [])]
      .filter((v): v is string => !!v && !!safe(v) && !used.has(v));
    const canonical = identity?.canonical ?? person?.canonical;
    let display = canonical && candidates.includes(canonical) ? canonical : [...new Set(candidates)].length === 1 ? candidates[0] : '';
    while (!display || used.has(display)) {
      display = '未登记人物' + ('甲乙丙丁戊己庚辛壬癸'[index] ?? String(index + 1));
      index++;
    }
    used.add(display);
    names.set(name, display);
  }
  return characters.map(ch => {
    const name = names.get(ch.name);
    if (!name) return ch;
    const person = cast.find(p => p.canonical === ch.name || p.id === ch.name);
    const body = person?.body;
    const orphan = !identityFor?.(person?.id ?? ch.name) && ![body?.body, body?.hair, body?.eyes, body?.extra].some(v => v?.trim());
    const fill = orphan && !isPartialObserverBlock(split(ch.tag)) && !/\b(?:build|figure|physique|slim|slender|petite|muscular|athletic|curvy|plump|skinny|chubby)\b/.test(tokenKey(ch.tag));
    return { ...ch, name, tag: fill ? joinTags([ch.tag, 'average build']) : ch.tag };
  });
}

function rewriteFrameNames(
  frame: { nl: string; characters: ImageInsertion['characters'] },
  cast: readonly ShotCharacterSnapshot[], personFor: (name: string) => ShotCharacterSnapshot | undefined,
  identityFor: ComposeOptions['identityFor'],
) {
  const bindings = cast.flatMap(person => {
    const character = frame.characters.find(ch => personFor(ch.name)?.id === person.id);
    if (!character || isPartialObserverBlock(split(character.tag))) return [];
    const identity = identityFor?.(person.id);
    const adultLabel = [identity?.canonical ?? person.canonical, ...(identity?.aliases ?? [])].join(' ');
    const adultByRole = /(?:爸|父|老公|丈夫|老师|先生|叔|伯|阿姨|妈|母|太太|夫人|经理|老板|主任|警官|医生|教授)/.test(adultLabel);
    const matureCompanion = person.gender === 'boy'
      && !/\b(?:teen|school uniform|student|high school)\b/.test(tokenKey(character.tag))
      && frame.characters.some(other => other !== character && /\bmature woman\b/.test(tokenKey(other.tag)));
    return [{
      id: person.id, canonical: identity?.canonical ?? person.canonical,
      aliases: identity?.aliases ?? [], gender: person.gender, slot: parseHorizontalSlot(split(character.tag)).slot,
      adult: adultByRole || matureCompanion
        || /\b(?:adult (?:female|male|woman|man)|mature (?:female|male|woman)|old man|woman|man)\b/.test(tokenKey(character.tag)),
    }];
  });
  const base = rewriteActorNames(frame.nl, bindings);
  let count = base.count;
  const characters = frame.characters.map(ch => {
    const nl = rewriteActorNames(ch.nl, bindings);
    count += nl.count;
    return { ...ch, nl: nl.text };
  });
  return { nl: base.text, characters, count };
}

export function finalizeTranslatedCast(
  frame: { tag: string; nl: string; characters: ImageInsertion['characters'] }, shot: ShotSnapshot,
  resolveRef: ComposeOptions['resolveRef'], identityFor: ComposeOptions['identityFor'], fallbackFraming: string,
) {
  const pov = split(frame.tag).some(tag => POV.test(tokenKey(tag)));
  const sorted = sortFrameCast(frame.characters, pov);
  const characters = completeTextPositions({ ...frame, characters: sorted }, pov, shot.camera === 'pov' && !pov);
  const names = rewriteFrameNames({ ...frame, characters }, shot.characters,
    name => translatedPerson(shot, name, resolveRef), identityFor);
  names.characters = sanitizeRenderedCharacterNames(names.characters, shot.characters, identityFor);
  return { ...names, framing: split(frame.tag).map(tokenKey).find(isShot) ?? fallbackFraming };
}

function cleanInteraction(tag: string, removed: string[]) {
  const safe = normalizeInteractionTag(tag);
  if (!safe && !removed.includes(tag)) removed.push(tag);
  return safe ? [safe] : [];
}

const MALE_CHAR_LEAD = /^(?:1?boy|mature male|old man|man)$/;
const MALE_NON_SUPINE_POSTURE = /\b(?:sitting|seated|standing|kneeling|crouching|squatting|leaning against|lying on side|on stomach|prone)\b/;
const SEATED_COWGIRL_CONTEXT = /\b(?:toilet(?: seat)?|toilet stall|chair|office chair|armchair|sofa|couch|bench|car seat|backseat|driver seat|sitting on (?:the )?(?:toilet|chair|sofa|couch|bench|seat)|seated (?:man|boy|male|on))\b|马桶|坐便器|椅子|办公椅|沙发|座椅|盘坐|盘膝/;
const SUPINE_COWGIRL_CONTEXT = /\b(?:lying on back|lying on (?:the )?bed|lying down|on bed|bedsheets?|mattress)\b|仰躺|平躺|躺在床上/;
const CLOTHED_OR_BULGE = /\b(?:clothed sex|dry humping|through clothes|over clothes|grinding|frottage|bulge|tenting|erection under clothes|(?:pants|shorts|trousers) bulge)\b/;
const DIRECT_EXPOSED_MALE_ACT = /\b(?:vaginal(?! fluid\b)|anal|deep penetration|fellatio|deepthroat|imminent oral|licking penis|holding penis|looking at penis|handjob|footjob|two-footed footjob|paizuri|thighjob|armpit sex|nursing handjob|cowgirl(?: position)?|reverse cowgirl|missionary|doggystyle|sex from behind|standing sex|mating press|suspended congress|spooning|69|pov crotch)\b/;
const MALE_PENETRATION_OR_STRADDLE = /\b(?:cowgirl(?: position)?|reverse cowgirl|missionary|doggystyle|sex from behind|standing sex|mating press|suspended congress|spooning|vaginal(?! fluid\b)|anal|69|deep penetration)\b/;
const MALE_ORAL_MANUAL_DIRECT = /\b(?:fellatio|deepthroat|imminent oral|licking penis|holding penis|looking at penis|handjob|footjob|two-footed footjob|paizuri|thighjob|armpit sex|nursing handjob|penis|erection)\b/;
const MALE_GARMENT_PRESENT = /\b(?:pants|shorts|trousers|jeans|uniform|suit|shirt|t-?shirt|jacket|coat|sweater|hoodie)\b/;

function ensureIntimateMaleAnchors(options: {
  baseTags: string[];
  baseNl: string;
  chars: ImageInsertion['characters'];
  emitPov: boolean;
  framing: string;
  snapshot: ShotSnapshot;
  identityFor?: ComposeOptions['identityFor'];
}): { baseTags: string[]; chars: ImageInsertion['characters'] } {
  const baseTags = [...options.baseTags];
  const chars = options.chars.map(ch => ({ ...ch }));
  const baseKeys = baseTags.map(tokenKey);
  const charTagLists = chars.map(ch => split(ch.tag));
  const charKeyLists = charTagLists.map(list => list.map(tokenKey));

  const maleIndices = charKeyLists.flatMap((keys, idx) => (keys.some(k => MALE_CHAR_LEAD.test(k)) ? [idx] : []));
  const hasFemale = charKeyLists.some(keys => keys.some(k => /^1?girl$/.test(k)));
  const hasMaleInSnapshot = options.snapshot.characters.some(c => c.gender === 'boy');
  const viewerIdentity = options.snapshot.viewerId ? options.identityFor?.(options.snapshot.viewerId) : undefined;
  const isYuriOnly = !maleIndices.length && !hasMaleInSnapshot
    && (baseKeys.includes('yuri') || baseKeys.some(k => /^[2-9]\d*girls$/.test(k)));
  if (isYuriOnly || (!hasFemale && !maleIndices.length)) return { baseTags, chars };

  const signal = [
    ...baseKeys,
    tokenKey(options.baseNl),
    ...charKeyLists.flat(),
    ...chars.map(ch => tokenKey(ch.nl ?? '')),
  ].join(', ');
  const postureSignal = [
    ...baseKeys,
    options.baseNl,
    options.snapshot.action ?? '',
    options.snapshot.evidence ?? '',
  ].join(', ');
  const isSeatedCowgirl = SEATED_COWGIRL_CONTEXT.test(postureSignal) && !SUPINE_COWGIRL_CONTEXT.test(postureSignal);

  if (CLOTHED_OR_BULGE.test(signal) && !DIRECT_EXPOSED_MALE_ACT.test(signal)) {
    return { baseTags, chars };
  }

  const hasPenetration = MALE_PENETRATION_OR_STRADDLE.test(signal);
  const hasOralManual = MALE_ORAL_MANUAL_DIRECT.test(signal);
  const isCowgirl = /\b(?:cowgirl(?: position)?|reverse cowgirl)\b/.test(signal)
    || (/\b(?:straddling|girl on top)\b/.test(signal) && /\b(?:nude|naked|bottomless|sex|vaginal|cowgirl)\b/.test(signal));
  const isExplicitSex = /\bsex\b/.test(signal) && !/\b(?:after sex|before sex|post[- ]sex)\b/.test(signal);
  if (!hasPenetration && !hasOralManual && !isCowgirl && !isExplicitSex) {
    return { baseTags, chars };
  }

  const pushUnique = (list: string[], tag: string) => {
    const key = tokenKey(tag);
    if (!list.some(item => tokenKey(item) === key)) list.push(tag);
  };
  const hasPenisTag = (keys: string[]) => keys.some(k => /\bpenis\b/.test(k));

  if (options.emitPov) {
    if (!maleIndices.length) {
      const maleSnap = options.snapshot.characters.find(c => c.gender === 'boy');
      const maleName = maleSnap?.canonical ?? viewerIdentity?.canonical ?? 'male';
      const lead = maleSnap ? characterLead(maleSnap) : 'boy';
      const maleTags = [lead, 'head out of frame', 'pov crotch', 'penis'];
      if (isCowgirl) {
        if (!isSeatedCowgirl) maleTags.push('lying on back');
        maleTags.push('nude');
      }
      chars.push({ name: maleName, nl: '', tag: joinTags(maleTags) });
      // 升级 Base 人数与 POV 下身锚点
      const withoutSolo = baseTags.filter(t => tokenKey(t) !== 'solo');
      baseTags.length = 0;
      baseTags.push(...withoutSolo);
      if (!baseTags.some(t => /^1boy$/.test(tokenKey(t)))) {
        const girlIdx = baseTags.findIndex(t => /^\d+girls?$/.test(tokenKey(t)));
        baseTags.splice(girlIdx >= 0 ? girlIdx + 1 : 0, 0, '1boy');
      }
      if (!baseTags.some(t => tokenKey(t) === 'hetero')) {
        const boyIdx = baseTags.findIndex(t => /^1boy$/.test(tokenKey(t)));
        baseTags.splice(boyIdx >= 0 ? boyIdx + 1 : 0, 0, 'hetero');
      }
      if (!baseTags.some(t => tokenKey(t) === 'girl focus')) {
        const heteroIdx = baseTags.findIndex(t => tokenKey(t) === 'hetero');
        baseTags.splice(heteroIdx >= 0 ? heteroIdx + 1 : 0, 0, 'girl focus');
      }
      pushUnique(baseTags, 'pov crotch');
      if (isCowgirl) {
        pushUnique(baseTags, 'cowgirl position');
        pushUnique(baseTags, 'sex');
        pushUnique(baseTags, 'penis');
      } else if (hasPenetration || isExplicitSex) {
        pushUnique(baseTags, 'penis');
      }
      return { baseTags, chars };
    }

    for (const idx of maleIndices) {
      const mTags = [...charTagLists[idx]];
      const mKeys = mTags.map(tokenKey);
      if (!mKeys.includes('pov crotch')) mTags.push('pov crotch');
      if (!hasPenisTag(mKeys)) mTags.push('penis');
      if (isCowgirl) {
        if (!isSeatedCowgirl && !mKeys.includes('lying on back') && !mKeys.some(k => MALE_NON_SUPINE_POSTURE.test(k))) {
          mTags.push('lying on back');
        }
        if (!mKeys.some(k => MALE_GARMENT_PRESENT.test(k)) && !mKeys.some(k => /^(?:nude|naked)$/.test(k))) {
          if (!isSeatedCowgirl || !/\b(?:pants down|unzipped|trousers down|shorts down)\b/.test(signal)) {
            mTags.push('nude');
          }
        }
      }
      chars[idx].tag = joinTags(mTags);
    }
    pushUnique(baseTags, 'pov crotch');
    if (isCowgirl) {
      pushUnique(baseTags, 'cowgirl position');
      pushUnique(baseTags, 'sex');
      pushUnique(baseTags, 'penis');
    } else if ((hasPenetration || isExplicitSex) && options.framing !== 'upper body') {
      pushUnique(baseTags, 'penis');
    }
    return { baseTags, chars };
  }

  // 非 POV 第三人称亲密互动：确保男主实体和下身锚点完整，防骑乘/手交/传教士把男主下身画没
  if (!maleIndices.length || !hasFemale) return { baseTags, chars };
  for (const idx of maleIndices) {
    const mTags = [...charTagLists[idx]];
    const mKeys = mTags.map(tokenKey);
    const hasGarment = mKeys.some(k => MALE_GARMENT_PRESENT.test(k));
    if (!hasPenisTag(mKeys)) mTags.push('penis');
    if ((hasPenetration || isCowgirl || isExplicitSex) && !hasGarment && !mKeys.some(k => /^(?:nude|naked)$/.test(k))) {
      mTags.push('nude');
    }
    if (isCowgirl) {
      if (!mKeys.includes('lying on back') && !mKeys.some(k => MALE_NON_SUPINE_POSTURE.test(k))) {
        mTags.push(isSeatedCowgirl ? 'sitting' : 'lying on back');
      }
      if (mKeys.includes('head out of frame') && !mKeys.includes('faceless male')) {
        mTags.push('faceless male');
      }
    }
    chars[idx].tag = joinTags(mTags);
  }
  if (isCowgirl || hasPenetration || isExplicitSex) {
    pushUnique(baseTags, 'penis');
  }
  return { baseTags, chars };
}

export function composeFrameFromSnapshot(
  snapshot: ShotSnapshot, visual: SingleVisualShot,
  { nlOn, lockedSize, resolveRef, segmented, onDiagnostic, renderHairAnchors = false, identityFor }: ComposeOptions,
): ImageInsertion {
  const { characters, camera } = snapshot;
  const viewerId = camera === 'pov' ? snapshot.viewerId : undefined;
  const removedEffects: string[] = [];
  const removedHairConflicts: string[] = [];
  const removedInvalidInteractions: string[] = [];
  const sceneTags = scrubVisualTags(visual.scene.join(', '), removedEffects, true);
  const sceneNl = scrubVisualNl(visual.nl ?? '', removedEffects);
  const onlyBoy = characters.filter(c => c.gender === 'boy').length === 1;
  const { framing, scene, prefix } = frameScene(visualFragments(sceneTags)
    .flatMap(tag => cleanInteraction(tag, removedInvalidInteractions)).filter(tag => isVisualFragment(tag) && english(tag)), snapshot.shotSize);
  const footFocus = [...scene, ...prefix].some(tag => tokenKey(tag) === 'foot focus');
  const remoteOrPairedScene = isRemoteObserverFraming([...scene, sceneNl].map(tokenKey).join(', '))
    || [...scene, sceneNl].some(hasPairInteractionCue);

  // 模型顺序不参与配对。ID 经本楼重映射后再匹配，最后兼容直接写规范名。
  const actors = new Map<string, SingleVisualActor>();
  const visibleIds = new Set(characters.map(c => c.id));
  for (const actor of visual.actors) {
    const resolved = resolveRef(actor.ref);
    const id = visibleIds.has(resolved) ? resolved : characters.find(c => c.canonical === actor.ref)?.id;
    if (id && !actors.has(id)) actors.set(id, actor);
  }
  const rewrite = frameReferences(characters, actors, resolveRef);
  let hadObserver = !!viewerId;
  const cast = characters.flatMap(rawPerson => {
    if (FORBIDDEN_SUBTAG.test(rawPerson.canonical)) throw new Error('角色名不得嵌套图片标签');
    const actor = actors.get(rawPerson.id);
    // 兜底：若模型忘了将该角色写进 identityUpdates（导致 canonical === 裸内部ID 且 gender === 'other'），
    // 单主体镜头下依据本镜 NL 与中文证据的明确性别代词补回 girl/boy，防止丢 lead 与丢人数标签。
    let person = rawPerson;
    if (person.gender === 'other' && person.canonical === person.id && /^C\d+$/.test(person.id) && characters.length === 1) {
      const clue = `${sceneNl} ${actor?.nl ?? ''} ${snapshot.action ?? ''} ${snapshot.evidence ?? ''}`;
      const hasShe = /\b(?:she|her|hers|woman|girl|female)\b/i.test(clue) || /她|女孩|女生|女人|女子|少女/.test(clue);
      const hasHe = /\b(?:he|him|his|man|boy|male)\b/i.test(clue) || /男人|男子|男生|男孩/.test(clue);
      if (hasShe && !hasHe) person = { ...person, gender: 'girl' };
      else if (hasHe && !hasShe) person = { ...person, gender: 'boy' };
    }
    // 在否定词和状态被过滤前取信号，兼容直接传入的旧镜头。绝不修改档案或共享快照。
    const rawMotion = motionTags(
      scrubVisualTags((actor?.motion ?? []).join(', '), removedEffects),
      rewrite,
      removedInvalidInteractions,
      person.id,
      characters.map(c => c.id),
    );
    const actorNl = scrubVisualNl(actor?.nl ?? '', removedEffects);
    const eyewearOff = person.eyewearOff || rawMotion.some(isAbsentEyewear)
      || (person.wardrobe?.state ?? []).some(value => visualFragments(value).some(isAbsentEyewear));
    const motion = rawMotion.filter(tag => !isAbsentItem(tag) && !(eyewearOff && hasEyewear(tag)));
    const actions = motion.map(tokenKey);
    const visibleActor = remoteOrPairedScene || [...actions, tokenKey(actorNl)].some(key =>
      /\b(?:standing|sitting|walk(?:s|ing)?|run(?:s|ning)?|profile|background|beside|kiss(?:es|ed|ing)?|hug(?:s|ged|ging)?)\b/.test(key)
      // Unspecified hand contacts in legacy POV shots can still belong to the observer.
      || isViewerDirected(key) || hasPairInteractionCue(key.replace(/^(?:source|target|mutual)#/, '')),
    );
    const isObserver = viewerId ? person.id === viewerId : camera === 'pov' && characters.length >= 2 && person.gender === 'boy' && (
      actions.some(key => /\b(?:head out of frame|pov)\b/.test(key))
      || (onlyBoy && !visibleActor)
    );
    const observer = isObserver ? observerMotion(person, motion, actorNl, !!viewerId) : undefined;
    const visible = observer?.tags ?? (isPartialObserverBlock(motion) ? motion : normalizeEverydayMotion(motion));
    if (observer) {
      hadObserver = true;
      if (!observer.projection.visible) return [];
    }
    const single = observer && isSingleHand(visible, observer.nl);
    const hiddenHands = observer?.hidden && ![...visible, observer.nl].some(t => OBSERVER_ARM.test(tokenKey(t)));
    const nl = cleanVisualNl(viewerId && observer ? observer.nl : actorNl, rewrite);
    return [{ person, motion, visible, observer, single, hiddenHands, eyewearOff, nl }];
  });
  const girls = cast.filter(c => c.person.gender === 'girl').length;
  const boys = cast.filter(c => c.person.gender === 'boy').length;
  const observers = cast.filter(c => c.observer);
  const rawSettingText = [...prefix, ...scene, sceneNl, ...cast.flatMap(c => [...c.visible, c.nl])].map(tokenKey).join(', ');
  const dropAmbiguousMirror = cast.length >= 2 && !MIRROR_VIEW_CUE.test(rawSettingText);
  const rawBaseScene = normalizePartialUnderwaterTags([...prefix, ...scene].filter(tag => {
    if (isAbsentEyewear(tag)) return false;
    const key = tokenKey(tag);
    if (dropAmbiguousMirror && DRESSING_MIRROR_TAG.test(key)) return false;
    if (camera !== 'pov' && POV.test(key)) return false;
    if ((girls > 0 || boys > 0 || hadObserver) && (GENERIC_COUNT.test(key) || GENDERED_COUNT.test(key))) return false;
    if (key === 'solo' && cast.length !== 1) return false;
    if (!hadObserver) return true;
    if (/^(?:solo|hetero|girl focus)$/.test(key)) return false;
    if (!observers.length && POV.test(key)) return false;
    return key !== 'pov hands' || !(observers.some(c => c.single) || observers.every(c => c.hiddenHands));
  }));
  const observerPolicy = analyzeNonInteractiveObserver({
    baseTags: rawBaseScene,
    baseNl: sceneNl,
    chars: cast.map(c => ({ tags: [characterLead(c.person), ...c.visible], nl: c.nl })),
    hasPartialObserver: observers.length > 0,
  });
  const emitPov = camera === 'pov' && !observerPolicy.stripPov;
  const intent = analyzeFrameIntent(rawBaseScene, cast.map(c => ({
    id: c.person.id, canonical: c.person.canonical, tags: c.visible, nl: c.nl, gender: c.person.gender,
    partial: !!c.observer || isPartialObserverBlock(c.visible),
  })), framing, snapshot.action, selectedSentence(snapshot.pos, segmented), emitPov, footFocus, sceneNl);
  const projectedScene = projectedFramingTags(intent.scene, framing, intent.framing, intent.footFocus);
  const setting = [...projectedScene, sceneNl].map(tokenKey).join(', ');
  const frameText = [setting, ...intent.actors.flatMap(c => [...c.tags, c.nl ?? '']).map(tokenKey)].join(', ');
  const nonIntimate = !INTIMATE_ACT.test(frameText)
    && !WATER_VENUE.test(frameText) && !SHELTER.test(frameText)
    && !/\b(?:nude|naked|topless|bottomless|shirtless|undressing)\b/.test(setting);
  const isPublicNonIntimate = nonIntimate && PUBLIC_VENUE.test(frameText);
  const isCommonRoomNonIntimate = nonIntimate && COMMON_ROOM.test(frameText);
  const venue = isPublicNonIntimate ? 'public' : isCommonRoomNonIntimate ? 'common' : undefined;
  const proseEvidence = `${snapshot.evidence ?? ''} ${snapshot.action ?? ''}`;

  const sceneBackView = isBackViewFrame(projectedScene, []);
  const actorDiagnostics: ActorWardrobeDiagnostic[] = [];
  const inferredHairLengths: NonNullable<WardrobeFrameDiagnostic['inferredHairLengths']> = {};
  const hiddenEyeActors: string[] = [];
  const lockedWardrobes: WardrobeRecord[] = [];
  let allVisibleCastLocked = cast.some(c => !c.observer);

  const rendered = cast.map(({ person, motion, observer, single, eyewearOff, nl }, index) => {
    const visible = intent.actors[index].tags;
    const otherBare = !!venue && !person.wardrobe && cast.some(other =>
      other.person !== person && isBareInFrame(other.person.wardrobe, other.motion));
    const projected = restorePublicOutfit(person, motion, frameText, venue, otherBare, proseEvidence, snapshot.floor);
    if (observer) {
      const tag = observerCaption(projected, visible, observer.nl, !!single);
      return { person: projected, character: { name: person.canonical, nl: nlOn ? nl : '', tag }, partial: true, clothing: [] };
    }
    const effectiveVisible = observerPolicy.stripViewerGaze
      ? visible.filter(t => !VIEWER_GAZE_TAG_RE.test(tokenKey(t)))
      : visible;
    const handRaiseNormalized = normalizeClassroomHandRaise(
      effectiveVisible,
      isClassroomHandRaise(selectedSentence(snapshot.pos, segmented), snapshot.action, sceneNl, projectedScene, effectiveVisible),
    );
    // 逐角色独立判背影：同帧中仅一方背对镜头时，绝不把另一名正面角色的领结/胸针误删！
    const actorBackView = isBackViewFrame(projectedScene, handRaiseNormalized);
    const eyeView = resolveBackViewEyeVisibility(projectedScene, handRaiseNormalized, nl);
    const hideEyes = eyeView === 'hidden';
    const requiredSlots = intent.requiredSlots.filter(requirement => requirement.actorId === person.id)
      .flatMap(requirement => requirement.slots);
    const compiled = characterTags(
      projected, handRaiseNormalized, intent.framing, intent.footFocus, eyewearOff, frameText, setting, dropAmbiguousMirror,
      actorBackView, cast.length, !emitPov && girls > 0 && person.gender === 'boy', removedHairConflicts,
      { action: snapshot.action, actorNl: nl, baseFocus: directedLowerFocus(projectedScene), renderHairAnchors, uncertainEyes: eyeView === 'uncertain', hideEyes, requiredSlots },
    );
    if (compiled.inferredHair) inferredHairLengths[person.id] = compiled.inferredHair.length;
    if (hideEyes) hiddenEyeActors.push(person.id);
    const actorLocked = !!projected.wardrobe && !compiled.isNudeOrUndressing && !emptyCore(projected.wardrobe);
    if (actorLocked && projected.wardrobe) lockedWardrobes.push(projected.wardrobe);
    else allVisibleCastLocked = false;

    const gazeCleanedNl = observerPolicy.stripViewerGaze || hideEyes ? stripViewerGazeNl(nl) : nl;
    const cleanedActorNl = sanitizeNlClothingConflicts(gazeCleanedNl, projected.wardrobe ? [projected.wardrobe] : [], actorLocked && nlOn);
    actorDiagnostics.push({
      ...compiled.diagnostic,
      removedActorNlConflicts: cleanedActorNl.removed,
    });
    return {
      person: projected, character: { name: person.canonical, nl: nlOn ? cleanedActorNl.text : '', tag: compiled.tag },
      partial: isPartialObserverBlock(visible), clothing: compiled.diagnostic.finalClothingTags,
    };
  });

  const ownership = resolveGarmentOwnership(projectedScene, rendered.map(({ person, character, clothing, partial }) => ({
    id: person.id, tags: groupWeightedTags(split(character.tag)), wardrobe: person.wardrobe, visibleClothing: clothing,
    partial,
  })));
  const chars = rendered.map(({ character }, index) => ({ ...character, tag: joinTags(ownership.actors[index].tags) }));
  // 全通道冲突清洗：Base.scene 与 Base.nl（仅当全部可见非观察者角色均已锁衣橱且非裸/非换衣时启用，保守不误杀）
  const classroomHandRaiseFrame = cast.length === 1 && isClassroomHandRaise(
    selectedSentence(snapshot.pos, segmented), snapshot.action, sceneNl, projectedScene, intent.actors[0]?.tags ?? [],
  );
  const effectiveScene = trimCroppedBaseState(ownership.scene, intent.framing, chars.map(ch => ch.tag)).filter(tag => {
    const key = tokenKey(tag);
    if (classroomHandRaiseFrame && /^(?:open hand|outstretched arm|toward (?:the )?viewer)$/.test(key)) return false;
    return (emitPov || !POV.test(key)) && (!observerPolicy.stripViewerGaze || !VIEWER_GAZE_TAG_RE.test(key));
  });
  // 单女镜头无可见男角且正文/动作/角色标签均未提及男性下身或双人亲密接触时，剔除模型从上镜误抄进 scene 的孤立 pov crotch / penis。
  const hasVisibleMaleInShot = boys > 0;
  const actorEvidenceText = [
    snapshot.action ?? '',
    snapshot.evidence ?? '',
    ...chars.map(ch => `${ch.tag}, ${ch.nl}`),
  ].join(', ');
  const hasActorMaleIntimateCue = /\b(?:penis|erection|erect|cock|dick|testicles|cum|semen|vaginal(?: sex| penetration| insertion)|anal(?: sex)?|sex|fellatio|deepthroat|handjob|footjob|paizuri|cowgirl|missionary|doggystyle|straddling|mating press|penetrat|thrusting|imminent oral|imminent penetration)\b|阴茎|肉棒|鸡巴|龟头|阳具|跨坐|骑乘|插入|进入|抽插|口交|含住|吮吸.{0,4}(?:肉棒|鸡巴|阴茎)|手交|撸|足交|乳交|射精|精液|内射/i.test(actorEvidenceText);
  const cleanedEffectiveScene = (!hasVisibleMaleInShot && !hasActorMaleIntimateCue)
    ? effectiveScene.filter(tag => !/^(?:pov crotch|pov penis|penis)$/.test(tokenKey(tag)))
    : effectiveScene;
  const sceneCheck = sanitizeSceneClothingConflicts(cleanedEffectiveScene, lockedWardrobes, allVisibleCastLocked);
  const gazeCleanedSceneNl = observerPolicy.stripViewerGaze ? stripViewerGazeNl(sceneNl) : sceneNl;
  const rawBaseNl = nlOn ? cleanVisualNl(gazeCleanedSceneNl, rewrite) : '';
  const baseNlCheck = sanitizeNlClothingConflicts(rawBaseNl, lockedWardrobes, allVisibleCastLocked && nlOn);

  const ensured = ensureIntimateMaleAnchors({
    baseTags: [...counts(girls, boys, cast.length), ...(emitPov ? ['pov'] : []), ...sceneCheck.tags],
    baseNl: baseNlCheck.text,
    chars,
    emitPov,
    framing: intent.framing,
    snapshot,
    identityFor,
  });

  const fixed = lintAndFixFrame(joinTags(ensured.baseTags), baseNlCheck.text, ensured.chars, lockedSize ?? snapshot.size, {
    viewerId, observerProjection: observers[0]?.observer?.projection, removedEffects, removedInvalidInteractions,
  });
  const finalIsPov = fixed.tag.split(',').some(t => /^pov$/i.test(tokenKey(t)));
  fixed.characters = sortFrameCast(fixed.characters, finalIsPov);
  fixed.characters = completeTextPositions(fixed, finalIsPov, observerPolicy.stripPov);
  const people = cast.map(c => c.person);
  const names = rewriteFrameNames(fixed, people, name => people.find(person => person.canonical === name), identityFor);
  names.characters = sanitizeRenderedCharacterNames(names.characters, snapshot.characters, identityFor);
  const finalFraming = split(fixed.tag).map(tokenKey).find(isShot) ?? intent.framing;
  const { paragraphId, sourceLine } = resolveAnchor(snapshot.pos, segmented);
  onDiagnostic?.({
    shotId: snapshot.shotId, framing: finalFraming, backView: sceneBackView, sourceLine,
    ...(framing !== finalFraming && { originalFraming: framing, finalFraming }),
    ...(Object.keys(inferredHairLengths).length && { inferredHairLengths }),
    ...(hiddenEyeActors.length && { hiddenEyeActors }),
    ...(removedInvalidInteractions.length && { removedInvalidInteractions }),
    ...(intent.assigned.length && { assignedPositions: intent.assigned }),
    ...(intent.repaired.length && { repairedTravelActors: intent.repaired }),
    ...(ownership.repaired.length && { repairedGarmentOwners: ownership.repaired }),
    ...(names.count && { rewrittenNameCount: names.count }),
    ...(viewerId && { viewerId }),
    ...(removedEffects.length && { removedEffects }),
    ...(removedHairConflicts.length && { removedHairConflicts }),
    ...(names.nl && { baseNlWords: names.nl.split(/\s+/).length }),
    removedSceneConflicts: sceneCheck.removed,
    removedBaseNlConflicts: baseNlCheck.removed,
    actors: actorDiagnostics,
  });
  return {
    ...fixed, nl: names.nl, characters: names.characters,
    tag: promoteActionAnchors(fixed.tag, names.characters),
    size: lockedSize ?? fixed.size, position: paragraphId, sourceLine,
    negative: joinTags((visual.negative ?? []).flatMap(split)),
  };
}
