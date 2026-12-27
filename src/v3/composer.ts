import { lintAndFixFrame, type ImageInsertion } from '@/autoTag/protocol';
import { isColorTrait, tokenKey } from '@/autoTag/visibilityMask';
import type { Orientation } from '@/backends/size';
import { FORBIDDEN_SUBTAG } from '@/st/imageTagRegex';
import { resolveAnchor } from './segmenter';
import { isGenericGarment, SLOTS } from './storyStore';
import type {
  ShotCharacterSnapshot, ShotSnapshot, SingleVisualActor, SingleVisualShot, V3SegmentedStory, WardrobeRecord,
} from './types';

interface ComposeOptions {
  nlOn: boolean;
  lockedSize: Orientation | null;
  resolveRef: (ref: string) => string;
  segmented: V3SegmentedStory;
}

const COUNT = /^(?:\d+\s*|multiple )(?:girls?|boys?|people|others?)$/;
const CLOSE = /^(?:(?:extreme )?close[ -]?up|portrait)$/;
const FRAMING = /^(?:upper body|lower body|medium shot|cowboy shot|full body|wide shot|long shot)$/;
const POV = /^pov(?: hands?| arms?| crotch| penis)?$/;
const BARE = /^(?:nude|naked|topless|全裸|赤裸)$/;

function split(value: string) {
  return value.split(/[,，;；\n]+/).map(tag => tag.trim()).filter(Boolean);
}

function english(tag: string) {
  return /[a-z]/i.test(tag) && !/\p{Script=Han}/u.test(tag) && !FORBIDDEN_SUBTAG.test(tag);
}

function hairColor(key: string) {
  // 档案有时把长度、卷直和颜色合成一个词，如 long wavy sky blue hair。
  return isColorTrait(key.replace(/\b(?:(?:very |extra )?(?:long|short)|straight|wavy|curly|messy|layered) /g, ''), 'hair');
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

function outfitTags(wardrobe: WardrobeRecord | null, motion: string[], framing: string, footFocus: boolean) {
  const state = (wardrobe?.state ?? []).flatMap(split);
  // 缺档表示未知。只有已建档且八槽都空，或有明确状态，才按裸身处理。
  const bare = [...motion, ...state].map(tokenKey).find(tag => BARE.test(tag));
  const tags: string[] = [];
  if (bare || (wardrobe && SLOTS.every(slot => !wardrobe[slot].trim()))) {
    tags.push(bare === 'topless' ? 'topless' : 'nude');
    if (CLOSE.test(framing) || framing === 'upper body') tags.push('bare shoulders');
  } else if (wardrobe) {
    for (const slot of SLOTS) {
      if (CLOSE.test(framing) && !['outer', 'dress', 'top', 'accessory'].includes(slot)) continue;
      if (framing === 'upper body' && ['bottom', 'legwear', 'footwear'].includes(slot)) continue;
      if (/^(?:cowboy|medium) shot$/.test(framing) && slot === 'footwear' && !footFocus) continue;
      tags.push(...split(wardrobe[slot]).filter(tag => !isGenericGarment(tag)));
    }
  }
  return [...tags, ...state.filter(tag => !BARE.test(tokenKey(tag)))];
}

function characterTags(
  person: ShotCharacterSnapshot, motion: string[], observer: boolean, framing: string, footFocus: boolean,
) {
  const { gender, body, wardrobe } = person;
  // 衣物由投影统一决定，模型复述的画外槽位不能经 motion 绕过景别或裸身状态。
  const garments = new Set(wardrobe ? SLOTS.flatMap(slot => split(wardrobe[slot])).map(tokenKey) : []);
  if (observer) {
    // 观察者只保留画内动作，避免把固定外貌和下装带入第一人称画面。
    const look = new Set(body ? [body.hair, body.eyes, body.body, body.extra].flatMap(split).map(tokenKey) : []);
    const visible = motion.filter(tag => {
      const key = tokenKey(tag);
      return !look.has(key) && !garments.has(key) && !hairColor(key) && !isColorTrait(key, 'eyes')
        && !/^(?:(?:long|short|wavy|curly|straight|messy) hair|(?:\w+ )*(?:pants|jeans|shorts|trousers|skirt|slacks))$/.test(key);
    });
    return joinTags(['boy', 'head out of frame', ...visible]);
  }

  const tags = gender === 'other' ? [] : [gender];
  const hair = split(body?.hair ?? '').filter(english);
  const fixedColor = hair.some(tag => hairColor(tokenKey(tag)));
  const closed = motion.some(tag => /\b(?:closed eyes|eyes closed|eyes shut|shut eyes)\b/.test(tokenKey(tag)));
  const dynamic = motion.filter(tag => {
    const key = tokenKey(tag);
    return !garments.has(key) && !BARE.test(key) && !(fixedColor && hairColor(key));
  });
  return joinTags([
    ...tags, ...hair, ...(!closed && body ? split(body.eyes) : []),
    ...split(body?.body ?? ''), ...split(body?.extra ?? ''),
    ...outfitTags(wardrobe, motion, framing, footFocus), ...dynamic,
  ]);
}

export function composeFrameFromSnapshot(
  snapshot: ShotSnapshot, visual: SingleVisualShot, { nlOn, lockedSize, resolveRef, segmented }: ComposeOptions,
): ImageInsertion {
  const { characters, camera } = snapshot;
  const girls = characters.filter(c => c.gender === 'girl').length;
  const boys = characters.filter(c => c.gender === 'boy').length;
  const scene = visual.scene.flatMap(split).filter(tag => english(tag) && (camera === 'pov' || !POV.test(tokenKey(tag))));
  const keys = scene.map(tokenKey);
  const sceneSize = keys.find(key => CLOSE.test(key) || FRAMING.test(key));
  const framing = tokenKey(snapshot.shotSize) || sceneSize || '';
  const baseTag = joinTags([
    ...(keys.some(key => COUNT.test(key)) ? [] : counts(girls, boys, characters.length)),
    ...(camera === 'pov' ? ['pov'] : []),
    ...(sceneSize ? [] : split(snapshot.shotSize)), ...scene,
  ]);

  // 模型顺序不参与配对。ID 经本楼重映射后再匹配，最后兼容直接写规范名。
  const actors = new Map<string, SingleVisualActor>();
  const visibleIds = new Set(characters.map(c => c.id));
  for (const actor of visual.actors) {
    const resolved = resolveRef(actor.ref);
    const id = visibleIds.has(resolved) ? resolved : characters.find(c => c.canonical === actor.ref)?.id;
    if (id && !actors.has(id)) actors.set(id, actor);
  }
  const chars = characters.map(person => {
    if (FORBIDDEN_SUBTAG.test(person.canonical)) throw new Error('角色名不得嵌套图片标签');
    const actor = actors.get(person.id);
    const motion = (actor?.motion ?? []).flatMap(split);
    const actions = motion.map(tokenKey);
    const observer = camera === 'pov' && characters.length >= 2 && person.gender === 'boy' && (
      actions.some(key => /\b(?:head out of frame|pov)\b/.test(key)) ||
      (boys === 1 && !actions.some(key => /\b(?:standing|sitting)\b/.test(key)))
    );
    return {
      name: person.canonical, tag: characterTags(person, motion, observer, framing, keys.includes('foot focus')),
      nl: nlOn ? actor?.nl ?? '' : '',
    };
  });
  const fixed = lintAndFixFrame(baseTag, nlOn ? visual.nl ?? '' : '', chars, lockedSize ?? snapshot.size);
  const { paragraphId, sourceLine } = resolveAnchor(snapshot.pos, segmented);
  return {
    ...fixed, size: lockedSize ?? fixed.size, position: paragraphId, sourceLine,
    negative: joinTags((visual.negative ?? []).flatMap(split)),
  };
}
