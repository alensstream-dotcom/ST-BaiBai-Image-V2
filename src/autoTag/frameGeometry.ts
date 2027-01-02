import { isColorTrait, tokenKey } from './visibilityMask';

export type HorizontalSlot = -1 | 0 | 1;

const POSITION = /^(?:(?:standing|sitting|seated|kneeling|crouching|walking|lying(?: on back| back)?) )?(?:(?:on|at|in) (?:the )?)?(?:(?:foreground|midground|background)[ -])?(?:center[- ](?=left|right))?(left|cent(?:er|re)|right)(?:most)?(?:[- ]side)?(?: (?:foreground|midground|background))?$/;
const POSE_POSITION = /^(?:standing|sitting|seated|kneeling|crouching|walking|lying) (?:[\w'-]+ ){1,5}(?:on|at) (?:the )?(left|right)(?: side)?$/;

export function parseHorizontalSlot(tags: readonly string[]): { slot: HorizontalSlot | null; conflict: boolean } {
  let slot: HorizontalSlot | null = null;
  for (const tag of tags) {
    const key = tokenKey(tag);
    const position = key.match(POSITION)?.[1] ?? key.match(POSE_POSITION)?.[1];
    if (!position) continue;
    const next = position === 'left' ? -1 : position === 'right' ? 1 : 0;
    if (slot !== null && slot !== next) return { slot: null, conflict: true };
    slot = next;
  }
  return { slot, conflict: false };
}

export const markedObserver = (tags: readonly string[]) =>
  tags.some(t => /^(?:head out of frame|pov crotch|pov penis|pov hands?|pov arms?)$/.test(tokenKey(t)));
export const isPartialObserverBlock = (tags: readonly string[]) => markedObserver(tags)
  || tags.some(t => /(?:forearms?|hands?|arms?)\s+reaching|neck visible at lower edge/i.test(t));

export function geometryKeys(value: string) {
  return value.replace(/[+-]?(?:\d+\.?\d*|\.\d+)::(.*?)::/g, (group, body) => group.startsWith('-') ? '' : body)
    .split(',').map(tokenKey);
}

export function analyzePovObserverPair(baseTags: readonly string[], characters: readonly { tag: string }[]) {
  if (characters.length !== 3) return;
  if (![...baseTags, ...characters.map(ch => ch.tag)].flatMap(geometryKeys)
    .some(key => /^(?:pov\b|first[- ]person (?:view|perspective))/.test(key))) return;
  const blocks = characters.map(({ tag }, index) => {
    const tags = geometryKeys(tag);
    return { index, partial: isPartialObserverBlock(tags), ...parseHorizontalSlot(tags) };
  });
  if (blocks.some(block => block.conflict)) return;
  const observers = blocks.filter(block => block.partial);
  if (observers.length !== 1 || observers[0].slot !== null) return;
  const left = blocks.find(block => block.slot === -1);
  const right = blocks.find(block => block.slot === 1);
  if (left && right) return { left: left.index, right: right.index, observer: observers[0].index };
}

const POSSESSIVE = /(?:another['’]s|each other['’]s|(?:her|his|their)(?: own)?|(?:the )?partner['’]s)/.source;
const PARTNER = /(?:her|him|them|another|each other|(?:the |her |his |their )?(?:other (?:girl|boy|person)|partner|companion|girl|boy|woman|man))/.source;
const PERSON_END = /(?=$|[,.:;!?]| (?:by|with|from|close|closely|tightly|firmly|as|while)\b)/.source;
const CONTACT_PART = /(?:hands?|wrists?|arms?|shoulders?|waist|hips?|chest|breasts?|chin|hair|ponytail|twintails|braids?|collar|face|cheeks?|neck|ankles?|back|knees?|thighs?|torso)/.source;
const CONTACT_VERB = /(?:holding|grabbing|gripping|pulling|touching|pinching|patting|squeezing|rubbing|clutching|hands? on)/.source;
const CONTACT_ITEM = /(?:coat|jacket|shirt|dress|clothes)/.source;
export const PAIR_CONTACT_RE = new RegExp(
  [
    /hold(?:ing)? hands|hands held|hug(?:ging)?|embrac(?:e|ing)|kiss(?:ing)?|headpat|shoulder pat|chest tap|massage|breast grab|ass grab|hair pulling/.source,
    /high[- ]five|grappling|wrestling|piggyback|princess carry|arm(?:s)? (?:wrapped )?around|sitting on lap|lap pillow|headlock/.source,
    String.raw`helping (?:to )?(?:undress|(?:remove|take off) (?:the |${POSSESSIVE} )?${CONTACT_ITEM})`,
    String.raw`${CONTACT_VERB} (?:the |${POSSESSIVE} )?(?:(?:left|right) )?${CONTACT_PART}(?! (?:bag|watch|strap|rest)\b)`,
    String.raw`leaning on ${POSSESSIVE} ${CONTACT_PART}|(?:grabbing|pulling|taking off|removing|hands? on) ${POSSESSIVE} ${CONTACT_ITEM}`,
    String.raw`(?:holding|grabbing|supporting|restraining|embracing|leaning on) ${PARTNER}${PERSON_END}|supporting${PERSON_END}`,
  ].map(pattern => String.raw`\b(?:${pattern})\b`).join('|'),
  'i',
);

export const REMOTE_COMPOSITION_RE = /\b(?:(?:through|behind|across) (?:(?:a|an|the) )?(?:closed |open |cracked )?(?:glass|pane of glass|window|door gap|door crack|crack in (?:a|the) door)|door (?:crack|gap)|cracked door|window between|security camera|surveillance|cctv|from afar|distant observer)\b/i;
export const INDEPENDENT_PAIR_RE = /\b(?:side[- ]by[- ]side|walking together|(?:standing|walking|sitting|seated|moving) (?:apart|(?:in )?parallel)|standing separately|separate (?:positions|chairs|seats)|independent (?:positions|stances)|(?:standing|walking|sitting|seated) beside (?:each other|another|her|him|(?:the )?(?:other )?(?:girl|boy|woman|man)))\b/i;
export const PAIR_CLOSE_FRAMING_RE = /\b(?:portrait|close[ -]?up|face focus|headshot|head shot|bust shot)\b/i;
export const PAIR_TIGHT_GEOMETRY_RE = /\b(?:sex|vaginal|fellatio|cunnilingus|straddling|pinned|hostage|standing behind another|pov|first[- ]person|head out of frame|partial (?:observer|body)|out of frame|observer hands?|(?:hands?|legs?|arms?) only|torso only)\b/i;

export function hasDepthSeparation(keys: readonly string[], prose = ''): boolean {
  const layer = (name: string) => {
    const tag = new RegExp(`^(?:far )?(?:in (?:the )?)?${name}$|^(?:left|right|center) ${name}$|^${name} (?:left|right|center|figure|subject|person|girl|boy)$`);
    return keys.some(key => tag.test(key) || (POSITION.test(key) && key.includes(name)))
      || new RegExp(`\\b(?:(?:in (?:the )?|(?:left|right) )${name}|${name} (?:figure|subject|person|girl|boy))\\b`, 'i').test(prose);
  };
  return layer('foreground') && layer('background');
}

export const BACK_VIEW_TAG_RE = /^(?:(?:seen |viewed )?from behind|back view|rear view|facing away(?: from (?:the )?(?:camera|viewer))?|away from (?:the )?(?:camera|viewer)|walking away(?: from (?:the )?(?:camera|viewer))?|back turned|back of head)$/;
export const VISIBLE_FACE_TAG_RE = /^(?:looking back|looking over (?:the |her |his |their )?shoulder|profile|side view|from side|front view|from front|facing viewer|three-quarter (?:side |front )?view)$/;
const MIRROR_TAG_RE = /^(?:(?:tall |full[- ]length |standing |vanity |bathroom |wall |hand )?(?:dressing )?mirror|mirror (?:selfie|view|reflection)|through mirror)$/;
const REFLECTION_TAG_RE = /^(?:reflection|(?:looking (?:at|in|into) )?(?:the )?(?:mirror|reflection)|(?:seen )?in mirror|mirror (?:selfie|view|reflection)|through mirror)$/;
export const hasFrameMirror = (scene: readonly string[]) => scene.some(tag => MIRROR_TAG_RE.test(tokenKey(tag)));

export function isEyeOcclusionCue(tag: string): boolean {
  if (tag.startsWith('-') || tag.includes(',')) return false;
  if (/^(?:covering (?:both )?(?:own )?eyes|(?:both )?hands (?:over|covering) (?:both )?(?:own )?eyes|covering (?:own )?face|hiding face in hands|face buried in hands|hands on own face)$/.test(tokenKey(tag))) return true;
  if (/\b(?:not|no|without|another['’]s)\b|#/.test(tokenKey(tag))) return false;
  const key = tokenKey(tag).replace(/-/g, ' ');
  return !/\b(?:eyepatch|eye patch|one eye|single eye|left eye|right eye)\b/.test(key)
    && /\b(?:blindfolded|blindfold|eyes covered|eyes bandaged|(?:gauze|bandage[ds]?|cloth|ribbon|strip|wrap) (?:(?:wrapped|tied|bound) )?over (?:both )?eyes)\b/.test(key);
}

export function classifyEyeVisibility(tags: readonly string[]) {
  const keys = tags.flatMap(tag => tag.startsWith('-') ? [] : tokenKey(tag).split(/, */));
  if (keys.includes('peeking through fingers')) return 'visible';
  if (keys.some(tag => tokenKey(tag) !== 'hands on own face' && isEyeOcclusionCue(tag))) return 'covered';
  return keys.includes('hands on own face') && !keys.some(k => /^(?:eyes visible|visible eyes|open eyes|eyes open|looking .+|eye contact|one eye visible)$/.test(k))
    ? 'covered' : 'visible';
}

export const isClosedEyeCue = (tag: string) =>
  /^(?:(?:tightly )?(?:closed|shut) eyes|eyes (?:tightly )?(?:closed|shut))$/.test(tokenKey(tag));

export function resolveBackViewEyeVisibility(scene: readonly string[], actor: readonly string[], actorNl = ''): 'visible' | 'hidden' | 'uncertain' {
  const base = scene.map(tokenKey);
  const own = actor.map(tokenKey);
  const all = [...base, ...own];
  if (classifyEyeVisibility(all) === 'covered' || all.some(isClosedEyeCue)
    || all.some(key => /^(?:covered eyes|hair over (?:both )?eyes)$/.test(key))) return 'hidden';
  if (own.some(key => VISIBLE_FACE_TAG_RE.test(key))
    || /\b(?:look(?:s|ing)? back|look(?:s|ing)? over (?:the |her |his |their )?shoulder)\b/i.test(actorNl)) return 'visible';
  const mirror = hasFrameMirror(base);
  if (mirror && (own.some(key => REFLECTION_TAG_RE.test(key))
    || /\b(?:reflection|mirror)\b/i.test(actorNl)
    || base.some(key => REFLECTION_TAG_RE.test(key) && !MIRROR_TAG_RE.test(key)))) return 'visible';
  const back = own.some(key => BACK_VIEW_TAG_RE.test(key))
    || (!base.some(key => VISIBLE_FACE_TAG_RE.test(key)) && base.some(key => BACK_VIEW_TAG_RE.test(key)));
  if (!back) return 'visible';
  if (all.some(key => /^(?:walking away|back of head|facing away|away from|back turned)\b/.test(key))) return 'hidden';
  return all.includes('from behind') && all.some(key => /^(?:high[- ]angle|from above)$/.test(key))
    && all.some(key => /^(?:kneeling|ass up|leaning forward|on all fours|bent over)\b/.test(key)) ? 'uncertain' : 'hidden';
}

export function shouldHideEyesInBackView(scene: readonly string[], actor: readonly string[], actorNl = '') {
  return resolveBackViewEyeVisibility(scene, actor, actorNl) === 'hidden';
}

export function keepUncertainEyeTag(tag: string) {
  const key = tokenKey(tag);
  const color = key.replace(
    /^(?:(?:deep|light|bright|soft|pale|dark|vivid|rich|warm|cool) )?(?:emerald|sapphire|ruby|amethyst|turquoise|tea|cobalt|jade|garnet|topaz|cerulean|crimson|scarlet|cherry|peach|plum|indigo|obsidian|charcoal)[ -](?=[\w-]+ eyes$)/,
    '',
  );
  return isColorTrait(color, 'eyes')
    || (!isBackViewEyeDetail(key) && !/\beye highlights?\b|^looking at viewer$/.test(key));
}

export function isBackViewEyeDetail(key: string): boolean {
  return isColorTrait(key, 'eyes') || /\beye highlights?\b/.test(key) || /\b(?:irises?|pupils?|heterochrom\w*)\b/.test(key)
    || /^(?:[\w-]+ ){0,4}(?:eyes|eyelashes)$/.test(key);
}

const EYE_COLOR_NL = /\b(?:(?:bright|dark|light|deep|pale|warm|soft|shining|sparkling) )?(?:black|brown|gold(?:en)?|amber|red|green|blue|hazel|gray|grey|violet|purple|pink|silver|white|different[- ]colored) (?:eyes|irises|pupils)\b/i;
const EYE_SENTENCE = new RegExp('^(?:(?:she|he|they|[a-z-]+(?: [a-z-]+){0,2}) (?:has|have) |(?:her|his|their) )?' + EYE_COLOR_NL.source + '[.!?]?$', 'i');
const EYE_MODIFIER = new RegExp('\\s+(?:with|showing) (?:her |his |their )?' + EYE_COLOR_NL.source + '(?=[,.!?]|$)', 'i');

export function stripBackViewEyeNl(value: string): string {
  return value.split(/(?<=[.!?])\s+/)
    .filter(sentence => !EYE_SENTENCE.test(sentence))
    .map(sentence => sentence.replace(EYE_MODIFIER, '')).join(' ');
}

export function reconcileBodyCrop(scene: readonly string[], tags: readonly string[]) {
  const base = scene.map(tokenKey);
  const own = tags.map(tokenKey);
  const upper = base.includes('upper body') || (base.some(k => /^(?:portrait|(?:medium |extreme )?close[- ]up)$/.test(k))
    && ![...base, ...own].some(k => /^(?:lower body|(?:foot|feet|leg|thigh|crotch|hip|pussy|lower body) focus)$/.test(k)));
  const lower = base.includes('lower body') || (!upper && own.includes('lower body only'));
  return tags.filter(tag => !(upper && tokenKey(tag) === 'lower body only') && !(lower && tokenKey(tag) === 'bare shoulders'));
}
