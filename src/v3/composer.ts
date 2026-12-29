import {
  bothEyesCovered, isSingleHand, lintAndFixFrame, observerCues, type ImageInsertion,
} from '@/autoTag/protocol';
import { isColorTrait, tokenKey } from '@/autoTag/visibilityMask';
import type { Orientation } from '@/backends/size';
import { FORBIDDEN_SUBTAG } from '@/st/imageTagRegex';
import { resolveAnchor } from './segmenter';
import {
  APRON_WEAR, cleanBodyFragments, everydayClothes, hasEyewear, HOSPITAL_WEAR, isAbsentEyewear, isAbsentItem, isGenericGarment,
  isNonPermanentExtra, isPrivateAnatomy, isPureInnerwear, isPureLegwear, isKinshipClonePhrase, isVisualFragment, mergeWardrobe,
  OUTER_GARMENT, SLEEPWEAR, SLOTS, splitVisualTags as split, stableStateTags, SWIMWEAR, visualFragments,
} from './storyStore';
import type {
  ShotCharacterSnapshot, ShotSnapshot, SingleVisualActor, SingleVisualShot, V3SegmentedStory, WardrobeRecord,
} from './types';

interface ComposeOptions {
  nlOn: boolean;
  lockedSize: Orientation | null;
  resolveRef: (ref: string) => string;
  segmented: V3SegmentedStory;
}

const GENDERED_COUNT = /^(?:\d+\s*|multiple )(?:girls?|boys?)$/;
const GENERIC_COUNT = /^(?:\d+\s*|multiple )(?:people|others?)$/;
const CLOSE = /^(?:(?:extreme )?close[ -]?up|portrait)$/;
const FRAMING = /^(?:upper body|lower body|(?:wide )?medium shot|cowboy shot|full body|wide shot|long shot)$/;
const ORIENTATION = /^(?:landscape|square)$/;
const CAMERA_ENUM = /^(?:third|first)[ _-]?person$/;
const isShot = (key: string) => CLOSE.test(key) || FRAMING.test(key);
const POV = /^pov(?: hands?| arms?| crotch| penis)?$/;
const CORE_GARMENT_SLOTS = ['outer', 'dress', 'top', 'bottom', 'innerwear'] as const;
const NON_CORE_SLOTS = ['legwear', 'footwear', 'accessory'] as const;
const BARE = /^(?:nude|naked|topless|全裸|赤裸)$/;
const BARE_PREFIX = /^(?:nude|naked|topless)\s+(?:except|only|wearing|with)\b/i;
const isBare = (key: string) => BARE.test(key) || BARE_PREFIX.test(key);
const LOWER_BARE = /^(?:bottomless|lower body nude|nude lower body|bare lower body)$/i;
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
const HAIR_DOWN = /\b(?:hair down|loose (?:messy )?hair|untied hair|hair untied|flowing hair|hair spread)\b/;
const HAIR_UP = /\b(?:(?:high |low |side )?ponytail|twintails?|twin tails?|pigtails?|hair bun|double bun|braid(?:ed hair)?|half updo|updo|pinned up|hairpin)\b/;
const ASLEEP = /\b(?:unconscious|sleeping|asleep|passed out|fainted)\b/;
const AWAKE = /\b(?:sitting|standing|walking|running|jogging|talking|speaking|glaring|glare|guarded|smiling|smile|smirk|frowning|frown|angry|wide eyes|looking (?:at|to|up|down|back|left|right|forward|past)|holding|clutching|waving|pointing|reaching|pushing|pulling)\b/;
const HALF_UNDRESSED = /\bhalf[- ]undressed\b/;
const UNDRESSING = /\b(?:undressing|half[- ]undressed|unbuttoning|unzipping|taking off|slipping off|pulling off|removing (?:[\w-]+ ){0,2}(?:jacket|shirt|coat|dress|top|pants))\b/;
const STALE_EXPOSURE_STATE = /\b(?:lowered (?:trousers|pants)|(?:pants|trousers) down|pulled down (?:pants|trousers|skirt|shorts)|exposed (?:penis|pussy|breasts?|crotch|genitals?)|erection|erect|unzipped (?:pants|trousers|jeans|shorts|slacks|fly)|open fly|semen[- ]?stained|cum[- ]?stained|cum on|torn crotch)\b/;
const LOWER_EXPOSURE_IN_UPPER = /\b(?:no panties|pantyless|commando|without panties|bare legs?|bare thighs?|exposed (?:pussy|penis|crotch|genitals?)|damp crotch|wet crotch|wet panties|erect|erection|hard[- ]?on|open fly|unzipped)\b/;
const LOWER_FOCUS_CUE = /\b(?:pussy focus|crotch focus|pov crotch|fellatio|cunnilingus|handjob|paizuri|masturbation|sex|vaginal|anal|cowgirl|missionary|doggystyle)\b/;
const PRIVATE_ANATOMY_ALLOW_CUE = /\b(?:nude|naked|topless|bottomless|panties aside|skirt lift(?:ed)?|lifted skirt|shirt lift(?:ed)?|exposed (?:breasts?|chest|pussy|vulva|penis|crotch|genitals?)|unbuttoned|open shirt|open blouse|sex|vaginal|anal|fellatio|cunnilingus|handjob|paizuri|masturbation|undressing|pussy focus|crotch focus)\b/;
const APRON_VENUE = /\b(?:kitchen|cooking|baking|dining|cafe|bakery|stove|restaurant)\b/;
const HOSPITAL_VENUE = /\b(?:hospital|clinic|ward|sickbed|infirmary|patient)\b/;
const DRESSING_MIRROR_TAG = /^(?:tall |full[- ]length |standing )?dressing mirror$|^full[- ]length mirror$/;
const MIRROR_VIEW_CUE = /\b(?:reflection|looking in mirror|mirror selfie|through mirror|mirror view|in mirror)\b/;
const RESTRAINT_STATE = /\b(?:bound wrists|bound ankles|bound with rope|tied back[- ]to[- ]back|tied up|handcuffed|wrists? tied|arms? tied)\b/;
const RESTRAINT_CUE = /\b(?:bound|tied|ropes?|handcuff(?:s|ed|ing)?)\b/;
const FREE_ARM_ACTION = /\b(?:hugging|embracing|shoving|pushing|punching|slapping|kicking|waving|pointing|holding hands|clutching (?:[\w-]+ ){0,2}(?:chest|fabric|shirt|arm|shoulder)|arms wrapped around|both arms wrapped|reaching (?:out|forward|up)|dangling|running|walking|standing up|opening door|driving)\b/;
const TIED_SUFFIX = /[ _]+(?:tied|gathered|pulled|styled|bound|pinned|worn)[ _]+(?:up[ _]+)?(?:in|into|with)[ _]+.+$/i;

function frameHair(hair: string, changes: string[]) {
  const fixed = split(hair).filter(english);
  const styleKey = (tag: string) => tokenKey(tag).replace(/-/g, ' ');
  const styles = changes.map(styleKey);
  const tied = styles.map(key => key.match(HAIR_UP)?.[0]).filter(Boolean);
  if (!styles.some(key => HAIR_DOWN.test(key)) && !tied.some(style =>
    !fixed.some(tag => styleKey(tag).match(HAIR_UP)?.[0] === style))) return fixed;

  // 只修改本帧的副本。先剥离扎发从句，再丢掉独立发饰/扎发标签。
  return fixed.map(tag => {
    const end = tag.endsWith('::') ? '::' : '';
    const loose = tag.replace(TIED_SUFFIX, end);
    if (!HAIR_UP.test(styleKey(loose))) return loose;
    // 兼容省略 tied 的 long black hair in a ponytail。
    const root = loose.match(/^(.+?[ _]hair)[ _]+(?:in|into|with)[ _]+/i);
    return root ? root[1] + end : '';
  }).filter(Boolean);
}

function motionTags(value: string, rewrite: (text: string) => string) {
  return visualFragments(value).map(tag => {
    const first = tag.replace(/(?<!\bmore)[ _]+or[ _]+.*?(?=::$|$)/i, '');
    return rewrite(first);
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
  const prefix = sizes.includes(framing) ? [] : fallback.filter(tag => !isShot(tokenKey(tag)) || tokenKey(tag) === framing);
  return { framing, scene, prefix };
}

export function cleanVisualNl(value = '', rewrite = (sentence: string) => sentence) {
  return value.trim().split(/(?<=[.!?。！？])\s+/).map(rewrite)
    .filter(sentence => isVisualFragment(sentence.replace(/[.!?。！？]+$/, '').trim())).join(' ');
}

function english(tag: string) {
  return /[a-z]/i.test(tag) && !/\p{Script=Han}/u.test(tag) && !FORBIDDEN_SUBTAG.test(tag);
}

function hairColor(key: string) {
  // 档案有时把长度、卷直和颜色合成一个词，如 long wavy sky blue hair / caramel brown hair / silver-blue gradient hair。
  const normalized = key
    .replace(/\b(?:(?:very |extra )?(?:long|short)|medium|shoulder[- ]length|waist[- ]length|straight|wavy|curly|messy|layered|sleek|fluffy|flowing|spiral|silky|tea[- ]tinted|two[- ]tone|inner)\s+/g, '')
    .replace(/\b(?:caramel|espresso|chocolate|charcoal|peach|champagne|ash[- ]?blonde|silver[- ]?blue|wine[- ]?red|dark[- ]?auburn)\b/g, 'brown');
  return isColorTrait(normalized, 'hair') || /\b(?:two[- ]tone|multicolored|gradient)\s+hair\b/.test(key);
}

const SHORT_HAIR_LOCK = /\b(?:(?:very )?short hair|pixie cut|boyish short|short bob|bob cut|chin[- ]length|ear[- ]length|asymmetrical short)\b/;
const LONG_HAIR_LOCK = /\b(?:(?:very |extra )?long hair|waist[- ]length|hip[- ]length|floor[- ]length|hime[- ]cut|twin drills|long straight|long wavy|long curly|long spiral)\b/;
const MOTION_SHORT_HAIR = /^(?:(?:very )?short(?: (?:straight|wavy|curly|messy|layered|bob))? hair|(?:short )?bob cut|pixie cut)$/;
const MOTION_LONG_HAIR = /^(?:(?:very |extra )?long(?: (?:straight|wavy|curly|flowing|messy|layered))? hair|waist[- ]length hair|hip[- ]length hair)$/;

function hairLengthClass(tags: string[]): 'short' | 'long' | null {
  const joined = tags.map(tokenKey).join(', ');
  const isShort = SHORT_HAIR_LOCK.test(joined);
  const isLong = LONG_HAIR_LOCK.test(joined);
  if (isShort && !isLong) return 'short';
  if (isLong && !isShort) return 'long';
  return null;
}

function isConflictingHairLength(key: string, fixedLength: 'short' | 'long'): boolean {
  return fixedLength === 'short' ? MOTION_LONG_HAIR.test(key) : MOTION_SHORT_HAIR.test(key);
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

// 每个标签已按逗号拆开。单独的 on / at / in 必须从词条开头匹配，排除身体部位的左右。
const SIDE_POSITION = /\b(?:(?:standing|sitting|seated|kneeling|crouching|walking|lying(?: on back| back)?) (?:[\w'-]+ ){0,4}(?:on|at) (?:the )?|^(?:on|at) (?:the )?|foreground (?:center-)?)(left|right)\b(?! (?:hands?|arms?|legs?|foot|feet|cheeks?|knees?|shoulders?|elbows?|ears?|eyes?)\b)/;
const CENTER_POSITION = /\b(?:(?:standing|sitting|seated|kneeling) (?:in (?:the )?)?center|^in (?:the )?center)\b/;

function horizontalSlot(tags: string[]): -1 | 0 | 1 | null {
  for (const tag of tags) {
    const key = tokenKey(tag);
    const side = key.match(SIDE_POSITION)?.[1];
    if (side) return side === 'left' ? -1 : 1;
    if (CENTER_POSITION.test(key)) return 0;
  }
  return null;
}

// 先用原始站位定位被指向的人，避免把动作中对方的方位当成本人的站位。
function frameReferences(
  characters: ShotCharacterSnapshot[], actors: Map<string, SingleVisualActor>, resolveRef: ComposeOptions['resolveRef'],
) {
  const labels = new Map<string, string>();
  if (characters.length >= 3) {
    const slots = characters.map(c => horizontalSlot((actors.get(c.id)?.motion ?? []).flatMap(visualFragments)));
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

function isMisplacedSpecialWear({ outer, dress, top, bottom }: WardrobeRecord, frameText: string, checkSleepwear: boolean) {
  // 居家公共区域允许穿睡衣。训练服在学校、道场和户外仍然适用。病号服在非医院场景恢复常服。
  const clothes = [outer, dress, top, bottom].map(tokenKey).join(', ');
  return (SWIMWEAR.test(clothes) && !/\b(?:water|locker[ -]room)\b/.test(frameText))
    || (HOSPITAL_WEAR.test(clothes) && !HOSPITAL_VENUE.test(frameText))
    || (checkSleepwear && SLEEPWEAR.test(clothes) && !/\b(?:dorm|dormitory|home)\b/.test(frameText));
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
  otherBare: boolean,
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
  const misplaced = venue && (uncovered || isMisplacedSpecialWear(wardrobe, frameText, venue === 'public'));
  if (!contradiction && !misplaced) return person;
  if (venue === 'common' && (undressing || SLEEPWEAR.test(tokenKey(wardrobe.innerwear)))) return person;
  if (cues.some(key => isBare(key) || /\b(?:shirtless|bra|panties)\b/.test(key))) return person;
  if ((!contradiction || venue === 'common') && cues.some(key => LOWER_BARE.test(key) || UPPER_BARE.test(key) || SWIMWEAR.test(key)
    || SLEEPWEAR.test(key) || /\b(?:bralette|bustier|thong|briefs|boxers|underwear|lingerie|undressing|skirt lift(?:ed)?)\b/.test(key))) return person;
  const clothes = everydayClothes(wardrobe.lastClothed) ?? (person.gender === 'girl'
    ? { top: 'casual top', bottom: 'dark skirt' }
    : { top: 'casual shirt', bottom: 'dark trousers' });
  // 旧状态不能再次盖掉本帧恢复的衣物。保留泥污、破损等仍可见的细节。
  state = state.flatMap(split).filter(tag => !bareCue(tokenKey(tag)) && !isPureInnerwear(tag));
  return { ...person, restored: true, wardrobe: {
    ...wardrobe, outer: '', dress: '', top: '', bottom: '', innerwear: '', ...clothes, state,
  } };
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

function visibleInnerwear(tags: string[], { outer, dress, top, bottom }: WardrobeRecord, cues: string[]) {
  // 内衣槽本身不能充当露出信号。上身、下身分别判断遮挡。
  const text = [...cues, ...[outer, dress, top, bottom].map(tokenKey)].join(', ');
  const hasOuterBottom = !!dress.trim() || split(bottom).some(tag => !isPureInnerwear(tag) && !isPureLegwear(tag));
  const hasOuterTop = !!(outer.trim() || dress.trim()) || split(top).some(tag => !isPureInnerwear(tag));
  const hideBottom = hasOuterBottom && !LOWER_EXPOSED.test(text);
  const hideTop = hasOuterTop && !UPPER_EXPOSED.test(text);
  return tags.filter(tag => !(hideBottom && isPureInnerwear(tag, 'bottom')) && !(hideTop && isPureInnerwear(tag, 'top')));
}

function outfitTags(
  person: FramePerson, motion: string[], state: string[], framing: string, footFocus: boolean, frameText = '', setting = '',
) {
  const { wardrobe } = person;
  const cropBottom = CLOSE.test(framing) || framing === 'upper body';
  const cropFeet = cropBottom && !footFocus;
  // 缺档表示未知。主衣槽全空时，鞋袜和配饰仍按同一套景别规则投影。
  const cues = [...motion, ...state].map(tokenKey);
  const bare = cues.find(isBare);
  const isUndressed = !!bare || (wardrobe && emptyCore(wardrobe));
  const lowerBare = !isUndressed && cues.some(key => LOWER_BARE.test(key));
  const hasLowerFocus = LOWER_FOCUS_CUE.test(frameText) || cues.some(key => LOWER_FOCUS_CUE.test(key));
  const venueSetting = setting.replace(/\b(?:kitchen |cooking )?apron\b/g, '');
  const keepApron = !setting || APRON_VENUE.test(venueSetting);
  const tags: string[] = [];
  if (isUndressed) {
    tags.push(bare?.startsWith('topless') ? 'topless' : 'nude');
    if (cropBottom) tags.push('bare shoulders');
  }
  if (wardrobe) {
    // 旧快照的 state 可能含有已被持久化过滤器剔除的脱衣动作，仍可用作本帧的可见性依据。
    const visibility = [...motion, ...wardrobe.state].map(tokenKey);
    const bareLegs = visibility.some(key => /\b(?:bare legs?|bare thighs?)\b/.test(key))
      && !visibility.some(key => ACTIVE_HOSIERY.test(key));
    for (const slot of isUndressed ? NON_CORE_SLOTS : SLOTS) {
      if (lowerBare && (slot === 'bottom' || slot === 'innerwear')) continue;
      if (CLOSE.test(framing) && !['outer', 'dress', 'top', 'accessory'].includes(slot)) continue;
      if (framing === 'upper body' && ['bottom', 'legwear', 'footwear'].includes(slot)) continue;
      if (/^(?:cowboy|(?:wide )?medium) shot$/.test(framing) && slot === 'footwear' && !footFocus) continue;
      let items = garmentTags(wardrobe[slot], person.restored);
      if (!keepApron && items.length) {
        items = items.filter(tag => !APRON_WEAR.test(tokenKey(tag)));
      }
      if (slot === 'innerwear' && items.length) items = visibleInnerwear(items, wardrobe, visibility);
      if (bareLegs && (slot === 'bottom' || slot === 'legwear')) {
        items = items.filter(tag => !HOSIERY.test(tokenKey(tag)) || !isPureLegwear(tag));
      }
      tags.push(...items);
    }
  }
  const stripLowerExposureInUpper = cropBottom && !isUndressed && !lowerBare && !hasLowerFocus;
  return [
    ...tags,
    ...state.filter(tag => {
      const key = tokenKey(tag);
      return !isBare(key)
        && !(cropFeet && FOOT_STATE.test(key))
        && !(stripLowerExposureInUpper && LOWER_EXPOSURE_IN_UPPER.test(key));
    }),
  ];
}

const OBSERVER_ARM = /\b(?:pov hands?|pov arms?|hands?|arms?|forearms?|wrists?|fingers?|holding|grabbing|gripping|touching|reaching|stroking|patting|caressing|hugging|embracing|pulling|pushing|pinching|lifting|carrying|wiping|adjusting|offering|handing|passing|pressing|resting|bracing)\b/;
const OBSERVER_TORSO = /\b(?:lower body|lower torso|torso|chest|shoulders?|waist|thighs?|lap|hips?|lying on back)\b/;
const OBSERVER_PART = /\b(?:thumb|palm|fist|legs?|feet|foot|collar|sleeves?|cuffs?|shirt|crotch|penis|placing|massaging|waving)\b/;
const observerVisible = (key: string) => OBSERVER_ARM.test(key) || OBSERVER_TORSO.test(key) || OBSERVER_PART.test(key);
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
    if (undressed && OBSERVER_TORSO.test(text) && !keys.some(key => /^(?:nude|naked|bare skin)$/.test(key))) tags.push('nude');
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

function observerMotion(person: ShotCharacterSnapshot, motion: string[], nl = '') {
  const { body, wardrobe } = person;
  const look = new Set(body ? [body.hair, body.eyes, body.body, body.extra].flatMap(split).map(tokenKey) : []);
  const garments = new Set(wardrobe ? SLOTS.flatMap(slot => split(wardrobe[slot])).map(tokenKey) : []);
  const cues = observerCues(motion, nl);
  const visible = cues.tags.filter(tag => {
    const key = tokenKey(tag);
    if (key === 'head out of frame') return false;
    if (OBSERVER_GARMENT.test(key) && !OBSERVER_ARM.test(key)) return false;
    return english(tag) && !OBSERVER_POSE.test(key) && !look.has(key) && !garments.has(key) && !hairColor(key) && !isColorTrait(key, 'eyes')
      && !/^(?:long|short|wavy|curly|straight|messy) hair$/.test(key);
  });
  return { ...cues, tags: visible };
}

function characterLead({ gender, body }: FramePerson) {
  if (gender !== 'boy' || !body) return gender;
  const look = [body.hair, body.eyes, body.body, body.extra].flatMap(split)
    .filter(tag => !isKinshipClonePhrase(tag)).map(tokenKey).join(', ');
  const withoutMiddleAge = look.replace(/\bmiddle[- ]aged\b/g, '');
  if (/\b(?:elderly|old man|aged|grandfather|grandpa|senior|wrinkled face|wrinkled skin)\b/.test(withoutMiddleAge)) {
    return 'old man';
  }
  return withoutMiddleAge !== look ? 'mature male' : 'boy';
}

function characterTags(
  person: FramePerson, motion: string[], framing: string, footFocus: boolean, eyewearOff: boolean,
  frameText = '', setting = '', dropAmbiguousMirror = false,
) {
  const { body, wardrobe } = person;
  // 衣物由投影统一决定，模型复述的画外槽位不能经 motion 绕过景别或裸身状态。
  const garments = new Set(wardrobe ? SLOTS.flatMap(slot => split(wardrobe[slot])).map(tokenKey) : []);
  const lead = characterLead(person);
  const actions = motion.map(tokenKey);
  const awake = actions.some(key => AWAKE.test(key)) && !actions.some(key => ASLEEP.test(key));
  const freeArms = actions.some(key => FREE_ARM_ACTION.test(key)) && !actions.some(key => RESTRAINT_CUE.test(key));
  const state = (wardrobe?.state ?? []).flatMap(stableStateTags).filter(tag => {
    const key = tokenKey(tag);
    return !(awake && ASLEEP.test(key)) && !(freeArms && RESTRAINT_STATE.test(key));
  });
  const changes = [...motion, ...state];
  const hair = frameHair(body?.hair ?? '', changes);
  // 同义的局部脱衣词优先保留动作原词、权重和位置。
  const lowerBare = changes.find(tag => LOWER_BARE.test(tokenKey(tag)));
  const fixedColor = hair.some(tag => hairColor(tokenKey(tag)));
  const fixedHairLength = hairLengthClass(hair);
  const fixedEyeColor = !!body?.eyes && split(body.eyes).some(tag => isEyeColorTrait(tokenKey(tag)));
  const fixedSkin = skinToneGroup(body?.body);
  const closed = changes.some(bothEyesCovered)
    || actions.some(key => /(?<!\b(?:half|partially|semi)[ -])\b(?:closed eyes|eyes closed|eyes shut|shut eyes)\b/.test(key));
  const outfit = outfitTags(person, motion, state, framing, footFocus, frameText, setting);
  const isNudeFrame = outfit.some(tag => isBare(tokenKey(tag)));
  const allowPrivateAnatomy = isNudeFrame || !!lowerBare
    || PRIVATE_ANATOMY_ALLOW_CUE.test(frameText)
    || changes.some(tag => PRIVATE_ANATOMY_ALLOW_CUE.test(tokenKey(tag)));
  const venueSetting = setting.replace(/\b(?:kitchen |cooking )?apron\b/g, '');
  const keepApron = !setting || APRON_VENUE.test(venueSetting);
  const dynamic = motion.flatMap(tag => {
    const key = tokenKey(tag);
    if (
      garments.has(key)
      || isBare(key)
      || (fixedColor && hairColor(key))
      || (fixedHairLength && isConflictingHairLength(key, fixedHairLength))
      || (fixedEyeColor && isEyeColorTrait(key))
      || (fixedSkin && isConflictingSkinTone(key, fixedSkin))
    ) return [];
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
  const projected = [
    ...(lead === 'other' ? [] : [lead]), ...hair, ...(!closed && body ? split(body.eyes) : []),
    ...normalizeBodySkinTags(cleanBodyFragments(body?.body)), ...cleanBodyFragments(body?.extra),
    ...outfit, ...dynamic,
  ];
  return joinTags(projected.filter(tag => !(eyewearOff && hasEyewear(tag))
    && (allowPrivateAnatomy || !isPrivateAnatomy(tag))
    && (!lowerBare || tag === lowerBare || !LOWER_BARE.test(tokenKey(tag)))));
}

export function composeFrameFromSnapshot(
  snapshot: ShotSnapshot, visual: SingleVisualShot, { nlOn, lockedSize, resolveRef, segmented }: ComposeOptions,
): ImageInsertion {
  const { characters, camera } = snapshot;
  const onlyBoy = characters.filter(c => c.gender === 'boy').length === 1;
  const { framing, scene, prefix } = frameScene(visual.scene.flatMap(split).filter(english), snapshot.shotSize);
  const footFocus = scene.some(tag => tokenKey(tag) === 'foot focus');

  // 模型顺序不参与配对。ID 经本楼重映射后再匹配，最后兼容直接写规范名。
  const actors = new Map<string, SingleVisualActor>();
  const visibleIds = new Set(characters.map(c => c.id));
  for (const actor of visual.actors) {
    const resolved = resolveRef(actor.ref);
    const id = visibleIds.has(resolved) ? resolved : characters.find(c => c.canonical === actor.ref)?.id;
    if (id && !actors.has(id)) actors.set(id, actor);
  }
  const rewrite = frameReferences(characters, actors, resolveRef);
  let hadObserver = false;
  const cast = characters.flatMap(person => {
    if (FORBIDDEN_SUBTAG.test(person.canonical)) throw new Error('角色名不得嵌套图片标签');
    const actor = actors.get(person.id);
    // 在否定词和状态被过滤前取信号，兼容直接传入的旧镜头。绝不修改档案或共享快照。
    const rawMotion = (actor?.motion ?? []).flatMap(value => motionTags(value, rewrite));
    const eyewearOff = person.eyewearOff || rawMotion.some(isAbsentEyewear)
      || (person.wardrobe?.state ?? []).some(value => visualFragments(value).some(isAbsentEyewear));
    const motion = rawMotion.filter(tag => !isAbsentItem(tag) && !(eyewearOff && hasEyewear(tag)));
    const actions = motion.map(tokenKey);
    const isObserver = camera === 'pov' && characters.length >= 2 && person.gender === 'boy' && (
      actions.some(key => /\b(?:head out of frame|pov)\b/.test(key)) ||
      (onlyBoy && !actions.some(key => /\b(?:standing|sitting)\b/.test(key)))
    );
    const observer = isObserver ? observerMotion(person, motion, actor?.nl) : undefined;
    const visible = observer?.tags ?? motion;
    if (observer) {
      hadObserver = true;
      if (!visible.map(tokenKey).some(key => /^(?:source|target|mutual)#/.test(key) || observerVisible(key))
        && !observerVisible(observer.nl)) return [];
    }
    const single = observer && isSingleHand(visible, observer.nl);
    const hiddenHands = observer?.hidden && ![...visible, observer.nl].some(t => OBSERVER_ARM.test(tokenKey(t)));
    return [{ person, motion, visible, observer, single, hiddenHands, eyewearOff, nl: cleanVisualNl(actor?.nl, rewrite) }];
  });
  const girls = cast.filter(c => c.person.gender === 'girl').length;
  const boys = cast.filter(c => c.person.gender === 'boy').length;
  const observers = cast.filter(c => c.observer);
  const rawSettingText = [...prefix, ...scene, visual.nl ?? '', ...cast.flatMap(c => [...c.visible, c.nl])].map(tokenKey).join(', ');
  const dropAmbiguousMirror = cast.length >= 2 && !MIRROR_VIEW_CUE.test(rawSettingText);
  const baseScene = [...prefix, ...scene].filter(tag => {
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
  });
  const baseTag = joinTags([
    ...counts(girls, boys, cast.length), ...(camera === 'pov' ? ['pov'] : []), ...baseScene,
  ]);
  const setting = [...baseScene, visual.nl ?? ''].map(tokenKey).join(', ');
  const frameText = [setting, ...cast.flatMap(c => [...c.visible, c.nl]).map(tokenKey)].join(', ');
  const nonIntimate = !INTIMATE_ACT.test(frameText)
    && !WATER_VENUE.test(frameText) && !SHELTER.test(frameText)
    && !/\b(?:nude|naked|topless|bottomless|shirtless|undressing)\b/.test(setting);
  const isPublicNonIntimate = nonIntimate && PUBLIC_VENUE.test(frameText);
  const isCommonRoomNonIntimate = nonIntimate && COMMON_ROOM.test(frameText);
  const venue = isPublicNonIntimate ? 'public' : isCommonRoomNonIntimate ? 'common' : undefined;
  const chars = cast.map(({ person, motion, visible, observer, single, eyewearOff, nl }) => {
    const otherBare = !!venue && !person.wardrobe && cast.some(other =>
      other.person !== person && isBareInFrame(other.person.wardrobe, other.motion));
    const projected = restorePublicOutfit(person, motion, frameText, venue, otherBare);
    const tag = observer
      ? joinTags([characterLead(projected), 'head out of frame', ...visible.filter(tag => !single || tokenKey(tag) !== 'pov hands'),
        ...observerCoverageTags(projected, visible, observer.nl)])
      : characterTags(projected, visible, framing, footFocus, eyewearOff, frameText, setting, dropAmbiguousMirror);
    return { name: person.canonical, nl: nlOn ? nl : '', tag };
  });
  if (camera !== 'pov' && chars.length >= 2) {
    const slots = new Map(chars.map(ch => [ch, horizontalSlot(split(ch.tag))]));
    if (new Set([...slots.values()].filter(slot => slot !== null)).size >= 2) {
      chars.sort((a, b) => (slots.get(a) ?? 0) - (slots.get(b) ?? 0));
    }
  }
  const fixed = lintAndFixFrame(baseTag, nlOn ? cleanVisualNl(visual.nl, rewrite) : '', chars, lockedSize ?? snapshot.size);
  const { paragraphId, sourceLine } = resolveAnchor(snapshot.pos, segmented);
  return {
    ...fixed, size: lockedSize ?? fixed.size, position: paragraphId, sourceLine,
    negative: joinTags((visual.negative ?? []).flatMap(split)),
  };
}
