import { tokenKey } from '@/autoTag/visibilityMask';
import { isMixedHairLength, explicitHairLength, inferTiedHairAnchor } from './appearancePool';
import { groupWeightedTags } from './captionBudget';

const HAIR_DOWN = /\b(?:hair down|loose (?:messy )?hair(?! strands)|untied hair|hair untied|hair spread)\b/;
const HAIR_UP = /\b(?:(?:high |low |side )?ponytail|twintails?|twin tails?|pigtails?|(?:hair |double |high |low )?buns?|braids?|braided hair|half updo|updo|pinned up)\b/;
const TIED_SUFFIX = /[ _]+(?:tied|gathered|pulled|styled|bound|pinned|worn)[ _]+(?:up[ _]+)?(?:in|into|with)[ _]+.+$/i;

export function isSelfHairChange(tag: string): boolean {
  const key = tokenKey(tag).replace(/-/g, ' ');
  if (/^(?:source|target|mutual)#/.test(key)
    || /\b(?:another['’]s|(?:her|his|their) (?!own\b)|partner['’]s|hair pulling)\b/.test(key)
    || /\b(?:holding|grabbing|pulling|touching|tugging)\b/.test(key)
    || /^(?:windblown hair|flowing hair|(?:\w+ )*hairpin)$/.test(key)) return false;
  if (HAIR_DOWN.test(key)) return true;
  return HAIR_UP.test(key) && !/\b(?:hairpins?|ribbons?|scrunchies?)$/.test(key);
}

export const isLooseHairChange = (tag: string) => isSelfHairChange(tag) && HAIR_DOWN.test(tokenKey(tag));
export const isLooseHairTip = (tag: string) => /^(?:(?:slightly )?(?:flipped(?: up| out| in)?|curled|straight) (?:hair )?(?:ends|tips))$/.test(tokenKey(tag));
export const hasTiedHairChange = (changes: readonly string[]) =>
  changes.some(tag => isSelfHairChange(tag) && HAIR_UP.test(tokenKey(tag).replace(/-/g, ' ')));

const DESCRIPTIVE_LENGTH = /\b(?:collarbone|shoulder|chin|ear|waist|hip|floor|back|thigh)[- ]length\b/;

export function cleanTiedHairContour(tag: string) {
  if (isLooseHairTip(tag)) return '';
  const cleaned = tag.replace(/\b(?:voluminous )?loose waves\b/gi, 'wavy hair')
    .replace(/\b(?:flowing|loose) hair\b(?! strands)/gi, 'hair');
  return tokenKey(cleaned) === 'hair' || HAIR_DOWN.test(tokenKey(cleaned)) ? '' : cleaned;
}

export function frameHair(hair: string, changes: readonly string[]) {
  const tiedChange = hasTiedHairChange(changes);
  const fixed = groupWeightedTags(hair.split(/[,\uFF0C;\uFF1B\n]+/).map(part => part.trim()).filter(Boolean))
    .map(tag => tiedChange ? cleanTiedHairContour(tag) : tag).filter(Boolean);
  const styleKey = (tag: string) => tokenKey(tag).replace(/-/g, ' ');
  const styles = changes.filter(isSelfHairChange).map(styleKey);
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

function members(tags: readonly string[]) {
  return tags.flatMap((tag, index) => tag.startsWith('-') ? []
    : tokenKey(tag).split(',').map(part => ({ key: part.trim(), index })));
}

export function hasNativeHairAnchor(tags: readonly string[]) {
  return members(tags).some(({ key }) => /^(?:(?:very )?(?:long|short)|medium) hair$/.test(key));
}

export function deriveRenderHair(fixedHair: string, changes: readonly string[], inferTiedLength = true) {
  const fixed = frameHair(fixedHair, []);
  const hair = frameHair(fixedHair, changes);
  const ownStyles = changes.filter(tag => !tag.startsWith('-') && isSelfHairChange(tag) && !isLooseHairChange(tag));
  const explicit = changes.filter(tag => !tag.startsWith('-') && explicitHairLength(tag) && !/\b(?:another['’]s|her|his|their)\b/.test(tokenKey(tag)));
  const pieces = [...hair, ...ownStyles];
  if (!members(hair).some(({ key }) => explicitHairLength(key))) pieces.push(...explicit);
  const positive = members(pieces);
  const keys = positive.map(part => part.key);
  const mixed = isMixedHairLength(keys);
  let nativeAnchor: string | undefined;
  if (!mixed && !hasNativeHairAnchor(pieces)) {
    const lengths = positive.flatMap(({ key, index }) => {
      const length = explicitHairLength(key);
      return length ? [{ key, index, length }] : [];
    });
    const winner = lengths.find(({ key }) => DESCRIPTIVE_LENGTH.test(key))
      ?? lengths.find(({ key }) => /\b(?:long|medium|short)\b/.test(key))
      ?? lengths[0];
    if (winner && (inferTiedLength || DESCRIPTIVE_LENGTH.test(winner.key))) {
      nativeAnchor = winner.length + ' hair';
      pieces.splice(winner.index + 1, 0, nativeAnchor);
    }
  }
  const inferred = !inferTiedLength || mixed || keys.some(explicitHairLength) ? undefined
    : inferTiedHairAnchor(keys) ?? inferTiedHairAnchor(fixed.filter(tag => !tag.startsWith('-')));
  if (inferred) pieces.push(inferred.tag);
  const unique = new Map<string, string>();
  for (const tag of pieces) {
    const key = tokenKey(tag);
    if (!unique.has(key)) unique.set(key, tag);
  }
  return { tags: [...unique.values()], inferred, nativeAnchor };
}

