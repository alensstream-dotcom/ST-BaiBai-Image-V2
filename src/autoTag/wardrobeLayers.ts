import {
  witnessesEnabled,
  shotsEnabled,
  factsEnabled,
  nextEnabled,
  CLOTHING_LAYERS,
  tokenKey,
  visibilityMask,
  type ClothingLayer,
} from './visibilityMask';
import { FORBIDDEN_SUBTAG } from '@/st/imageTagRegex';

export type GarmentLayer = ClothingLayer;
export const LAYER_ORDER: GarmentLayer[] = ['outer', 'dress', 'top', 'bottom', 'legwear', 'footwear', 'innerwear', 'accessory'];
export type LayerStatus = 'set' | 'cleared' | 'stale';
const conditionRules = {
  wet: /\b(?:wet|damp|soaked|drenched|dripping|rain-soaked)\b/,
  sweat: /\b(?:sweat|sweating|sweaty|perspiration)\b/,
  tearTrail: /\b(?:tears?|tearful|tear[ -]?(?:trails?|streaks?|stains?|tracks?|marks?|streaked))\b/,
  blood: /\b(?:blood|bloody|bloodstained|bleeding)\b/,
  dust: /\b(?:dust|dusty(?! (?:pink|rose|blue|green|purple))|mud|muddy)\b/,
  stain: /\b(?:stains?|stained|dirty|soiled)\b/,
  torn: /\b(?:torn|damaged|ripped|shredded|broken)\b/,
  rolled: /\b(?:rolled(?:[ -]up)?|sleeves up)\b/,
  open: /\b(?:open|unbuttoned|unzipped|undone)\b/,
};
// Old motion keys can only be cleared, never set.
export type Condition = keyof typeof conditionRules | 'lifted' | 'lowered';
const conditionKeys = Object.keys(conditionRules) as (keyof typeof conditionRules)[];
/** 空值是显式恢复。人物和每件衣物各自保有状态，换掉外套不会抹掉脸上的泪痕。 */
export type Conditions = Partial<Record<Condition, string | null>>;
export interface HeldItem {
  itemId: string;
  tag: string;
  holder: string | null;
  place?: string;
  conditions?: Conditions;
}
export interface LayerRecord {
  /** Explicit form overrides the older v1 coarse sleepwear label. */
  form?: 'wrap robe';
  itemId?: string;
  fit?: 'draped' | 'sleeved';
  closure?: 'open' | 'partial' | 'closed';
  state: LayerStatus;
  tags: string[];
  conditions: Conditions;
}
export interface WardrobeState {
  objects?: HeldItem[];
  layers: Partial<Record<GarmentLayer, LayerRecord>>;
  conditions: Conditions;
  /** 只供旧字符串档案保留无法分层的附注，绝不注入画面。 */
  notes?: string[];
}

export const emptyWardrobe = (): WardrobeState => ({ layers: {}, conditions: {} });
export const hasWardrobe = (s: WardrobeState) =>
  !!(s.objects || Object.keys(s.layers).length || Object.keys(s.conditions).length || s.notes?.length);

const mainLayers = ['outer', 'dress', 'top', 'bottom'] as const;
const dressed = (s: WardrobeState) => mainLayers.some(k => s.layers[k]?.state === 'set');

/** Empty clears and stale layers are replay barriers, not evidence of a missing garment. */
export function removalOnly(state: WardrobeState): boolean {
  if (dressed(state)) return false;
  const residue = (conditions: Conditions) => Object.values(conditions).some(t => !!t?.trim());
  return residue(state.conditions) || Object.values(state.layers).some(item =>
    item.state === 'cleared' ? item.tags.some(t => !!t.trim()) :
      item.state === 'set' && residue(item.conditions)
  ) || !!state.notes?.some(t => globalRemoval(t) ||
    /\b(?:messy|dishevell?ed|damp|wet|soaked|sweat|saliva|drool|bod(?:y|ily) fluids?|stains?)\b/.test(tokenKey(t)));
}

const RE_COUNT_OR_SEX = /^(?:\d*\s*)?(?:girl|girls|boy|boys|female|male|woman|man|solo)$/i;
const RE_HAIR_OR_EYE = /\b(?:hair|bangs|sidelocks|ponytail|twintails|braid|braids|hair bun|double bun|bob cut|hime cut|updo|ahoge|eyes|pupils|eyelashes|eyebrows|heterochromia|closed eyes|one eye closed|half-closed eyes)\b/i;
const RE_BODY_OR_SKIN = /\b(?:skin|complexion|tan|tanned|pale|freckles|mole|fang|breasts|chest|waist|hips|thighs|slim|petite|curvy|toned|tall|muscular|slender)\b/i;
export const RE_MALE_STABLE_TRAIT = /\b(?:short .*hair|long .*hair|medium .*hair|messy .*hair|black hair|brown hair|blonde hair|white hair|grey hair|silver hair|red hair|blue hair|forehead scar|scar on|facial scar|beard|mustache|stubble)\b/i;

const RE_ACTION_OR_POSE = /^(?:source#|target#|mutual#)|\b(?:standing|sitting|lying|kneeling|crouching|leaning|walking|running|jumping|falling|looking|gazing|staring|smiling|smile|grin|laughing|frown|pout|blush|embarrassed|surprised|crying|tears|angry|serious|sad|worried|scared|smug|expressionless|trembling|shivering|sweat|nervous|awkward|shy|gentle|happy|annoyed|tense|stiff|relieved|curious|holding|grabbing|pulling|pushing|reaching|pointing|hugging|carrying|piggyback|straddling|groping|biting|licking|kissing|kicking|smoking|waving|shushing|adjusting|supporting|pinned|arm around|hand on|hands on|hands up|hands behind|hands clasped|interlocked fingers|head bowed|head tilt|open mouth|clenched teeth|tongue out|red around eyes|forearm|reaching in|walking away)\b/i;

const RE_DRESS = /\b(?:dress|sundress|minidress|gown|cheongsam|qipao|hanfu|ruqun|kimono|yukata|jumpsuit|romper|overall|overalls|swimsuit|bikini|one-piece|bodysuit|leotard|nightgown|babydoll|robes?|bathrobe|pajamas|pyjamas|sleepwear|uniform|sailor uniform|maid outfit|police uniform|nurse uniform|hospital gown|wedding dress)\b/i;
const RE_OUTER = /\b(?:jacket|coat|trench coat|overcoat|blazer|cardigan|hoodie|parka|windbreaker|cape|capelet|armou?r|breastplate|cloak|shawl|haori|bolero|sweater vest|vest|waistcoat|poncho|fur coat|leather jacket|denim jacket)\b/i;
const RE_TOP = /\b(?:shirt|sweatshirt|blouse|t-shirt|tee|sweater|knit|pullover|turtleneck|camisole|tank top|crop top|tube top|polo|jersey|bodice|tunic|corset|bustier|bikini top|sailor collar|collared shirt|top)\b/i;
const RE_BOTTOM = /\b(?:skirt|miniskirt|pleated skirt|pencil skirt|long skirt|pants|trousers|jeans|shorts|short shorts|hotpants|leggings|sweatpants|joggers|culottes|hakama|bikini bottom|bloomers|gym shorts)\b/i;
const RE_LEGWEAR = /\b(?:pantyhose|tights|stockings|thighhighs|kneehighs|socks|ankle socks|loose socks|fishnets|garter|bare legs|barefoot)\b/i;
const RE_FOOTWEAR = /\b(?:shoe|shoes|loafers|sneakers|boots|heels|high heels|pumps|sandals|slippers|mary janes|flats|oxfords|no shoes|barefoot)\b/i;
const RE_ACCESSORY = /\b(?:necktie|tie|bowtie|ribbon|scarf|choker|collar|belt|sash|apron|gloves|fingerless gloves|hat|cap|beret|bucket hat|beanie|hood|mask|surgical mask|glasses|eyewear|sunglasses|handbag|shoulder bag|backpack|bag|tote bag|scrunchie|hairpin|hairclip|earrings|necklace|pendant|bracelet|watch|veil|earmuffs|muffler)\b/i;
const RE_GARMENT_MODIFIER = /\b(?:sleeves|sleeveless|short sleeves|long sleeves|puffy sleeves|rolled-up sleeves|collared|v-neck|square neckline|off shoulder|halterneck|high collar|pleated|plaid|striped|floral print|lace|ruffled|frilled|sheer|see-through|shiny|opaque|knitted|denim|leather|silk|satin|velvet|wool|open|unbuttoned|buttoned|unzipped|wet|damp|torn|ripped|loose|fitted|cropped|high-waisted|knee-length|ankle-length)\b/i;

const RE_INNER = /\b(?:bra|bralette|panties|underwear|innerwear|boxers|briefs|lingerie|undershirt|underpants|sports bra|slip)\b/;
const modifier = /^(?:open|torn|damaged|ripped|wet|soaked|dirty|damp|bloody|dusty|stained|rolled[ -]up|unzipped|unbuttoned)$/;
const umbrella = (tags: string[]) => tags.some(t => /\buniform\b/.test(tokenKey(t))) &&
  !tags.some(t => /\b(?:dress|gown|one[ -]piece)\b/.test(tokenKey(t)));

/** Frame-local motion is still visible to the shot mask, never to the wardrobe ledger. */
export function transientGarment(atom: string): boolean {
  const key = tokenKey(atom).replace(/-/g, ' ');
  return /\b(?:lift(?:s|ed|ing)?|pull(?:s|ed|ing)?|tug(?:s|ged|ging)?|hitch(?:es|ed|ing)?|hik(?:e|ed|ing) up|slipped off|lower(?:ed|ing)|raising|raised(?! collar)|(?:push(?:ed|ing)|drawn|slid(?:ing)?) (?:up|down|aside)|unbuttoning|unzipping|adjusting|grabbing|yank(?:ed|ing)?|hiking|skirt hold|skirt grab)\b/.test(key) ||
    /\b(?:pants|trousers|jeans|shorts|skirt|dress|shirt|blouse|clothes|clothing|underwear|panties|briefs|boxers|bra|top|robe|jacket|stockings|leggings|tights|underpants) (?:partly |half |slightly )?(?:down|up|aside)\b/.test(key) ||
    /^(?:naked breasts|exposed breasts|bare breasts|breasts out)$/.test(key) ||
    /(?:掀|撩|扯|拉起|拉下|拉开).{0,10}(?:衣|裙|裤|袍)/.test(key);
}

export const contactPhrase =
  /\b(?:resting on|rests on|lying on|on (?:her |his )?lap|leaning against|reaching (?:for|into)|gripping|hand touching)\b/i;
export function garmentLayer(token: string): GarmentLayer | undefined {
  const t = tokenKey(token);
  if (factsEnabled() && contactPhrase.test(t)) return;
  if (factsEnabled() && /^(?:surgical |face )?mask$/.test(t)) return 'accessory';
  if (!t || t.length > 96 || RE_COUNT_OR_SEX.test(t) || RE_ACTION_OR_POSE.test(t.replace(/\bsweat\b/g, '')) ||
    /\b(?:on (?:the )?(?:floor|bed|desk|chair|hanger|table|ground)|in (?:her |his |one )?hands?|draped over (?:a |the )?chair)\b/.test(t)) return;
  if (shotsEnabled() && t === 'wrapped towel') return 'dress';
  if (RE_INNER.test(t)) return 'innerwear';
  if (RE_FOOTWEAR.test(t)) return 'footwear';
  if (RE_LEGWEAR.test(t)) return 'legwear';
  if (nextEnabled() && /\bleather (?:suit|outfit|ensemble)\b/.test(t)) return 'outer';
  if (RE_OUTER.test(t)) return 'outer';
  if (/\b(?:dress shirt|bikini top)\b/.test(t)) return 'top';
  if (/\b(?:dress pants|bikini bottom)\b/.test(t)) return 'bottom';
  if (/\buniform\b/.test(t)) {
    if (RE_BOTTOM.test(t)) return 'bottom';
    if (RE_TOP.test(t)) return 'top';
  }
  if (RE_DRESS.test(t)) return 'dress';
  if (RE_BOTTOM.test(t)) return 'bottom';
  if (RE_TOP.test(t)) return 'top';
  if (RE_ACCESSORY.test(t)) return 'accessory';
}

function conditionsOf(token: string, garment: boolean): Conditions {
  const key = tokenKey(token);
  const set: Conditions = {};
  for (const kind of conditionKeys) {
    if (!garment && ['open', 'rolled', 'torn'].includes(kind) &&
      !/\b(?:clothes|clothing|sleeves|outfit)\b/.test(key)) continue;
    if (conditionRules[kind].test(key)) set[kind] = token;
  }
  if (/\b(?:dry|dried|no longer wet)\b/.test(key)) set.wet = null;
  if (/\b(?:buttoned|zipped|closed)\b/.test(key) && garment) set.open = null;
  if (/^(?:clean|clean clothes|washed)$/.test(key)) set.dust = set.blood = set.stain = null;
  if (/\b(?:tears wiped|no tears|wiped tears|dried tears)\b/.test(key)) set.tearTrail = null;
  return set;
}

function record(state: LayerStatus, tags: string[] = []): LayerRecord {
  return { state, tags, conditions: {} };
}

export function staleWardrobe(): WardrobeState {
  const next = emptyWardrobe();
  for (const layer of CLOTHING_LAYERS) next.layers[layer] = record('stale');
  for (const kind of conditionKeys) next.conditions[kind] = null;
  return next;
}

/** 从一个角色块或旧格式 wardrobe 值提取稀疏证据。省略的层保持 unknown。 */
export function cleanWardrobeNote(s: string) {
  if (factsEnabled() && /\[(?:home|sleep\/(?:home|bed))\]/i.test(s)) {
    const tokens = s
      .replace(/\s*\[(?:home|sleep\/(?:home|bed))\](?=\s*[,，;；]|$)/gi, '')
      .split(/[,，;；]/)
      .map((t) => t.trim())
      .filter(Boolean);
    return [...new Set(tokens)].join(', ');
  }
  return shotsEnabled() ? s.replace(/\s*\[sleep\/bed\](?=\s*[,，;；]|$)/gi, '').trim() : s.trim();
}
export function parseOutfit(raw: string, legacy = false): WardrobeState {
  const result = emptyWardrobe();
  let last: GarmentLayer | undefined;
  for (const atom of cleanWardrobeNote(raw)
    .split(/[,，;；]/)
    .map((t) => t.trim())
    .filter(Boolean)) {
    if (atom.length > 128 || FORBIDDEN_SUBTAG.test(atom) || transientGarment(atom)) continue;
    if (factsEnabled() && contactPhrase.test(atom)) continue;
    const key = tokenKey(atom);
    if (
      witnessesEnabled() &&
      !legacy &&
      /\b(?:handbag|bag|purse)\b/.test(key) &&
      /holding|receiving|passing|carrying|clutching|giving/.test(key)
    )
      continue;
    const layer = garmentLayer(atom);
    const removal = visibilityMask('', atom).modifiers;
    let removed = false;
    for (const [name, marks] of removal) {
      if (!marks.has('removed') || /\b(?:off shoulder|off-the-shoulder|off white|off-white)\b/.test(key))
        continue;
      result.layers[name] = record('cleared', [atom]);
      removed = true;
    }
    if (removed) {
      last = undefined;
      continue;
    }
    const attached =
      !layer &&
      last &&
      last !== 'accessory' &&
      (modifier.test(key) || RE_GARMENT_MODIFIER.test(key)) &&
      !RE_HAIR_OR_EYE.test(key) &&
      !RE_BODY_OR_SKIN.test(key) &&
      !RE_ACTION_OR_POSE.test(key) &&
      !/\b(?:clothes|clothing|hands?|face|floor|ground|road|wall|door|window)\b/.test(key);
    const name = layer ?? (attached ? last : undefined);
    if (name) {
      const item = (result.layers[name] ??= record('set'));
      if (item.state === 'set') {
        if (!item.tags.includes(atom)) item.tags.push(atom);
        Object.assign(item.conditions, conditionsOf(atom, true));
        if (shotsEnabled() && name === 'outer') {
          if (/\bdraped\b/.test(key)) item.fit = 'draped';
          if (/\b(?:open|unbuttoned|unzipped)\b/.test(key)) item.closure = 'open';
          else if (/\b(?:buttoned|zipped|closed)\b/.test(key))
            item.closure = /partially/.test(key) ? 'partial' : 'closed';
        }
      }
      last = name;
      continue;
    }
    last = undefined;
    const body =
      /^(?:wet|dry|damp|soaked|drenched|sweaty|sweat|sweating|tears|blood|bloody|dirty|dusty|clean|washed|stained|muddy)$|\b(?:clothes|clothing|outfit|skin|body|sweat|sweating|sweaty|face|cheeks?|hair|hands?|arms?|legs?|blood|tears?|tear[ -]?(?:trails?|tracks?|stains?|streaks?)|sleeves)\b/.test(
        key,
      );
    const conditions = body ? conditionsOf(atom, false) : {};
    if (Object.keys(conditions).length) Object.assign(result.conditions, conditions);
    else if (legacy) (result.notes ??= []).push(atom);
  }
  clearConflictingRemoval(result);
  return result;
}

// Keep the cleared layer as a barrier against old images, without the obsolete label.
export const upperRemoval = (tag: string) => globalRemoval(tag) ||
  /^(?:topless|shirtless|no (?:shirt|top)|bare chest)$/.test(tokenKey(tag));

function clearConflictingRemoval(state: WardrobeState) {
  const dressed = state.layers.dress?.state === 'set' || state.layers.top?.state === 'set';
  if (!dressed) return;
  for (const k of LAYER_ORDER) {
    const item = state.layers[k];
    if (item?.state !== 'cleared') continue;
    const tags = item.tags.filter(t => !upperRemoval(t));
    if (tags.length !== item.tags.length) state.layers[k] = record('cleared', tags);
  }
}

function baseOf(value: string): string {
  let key = tokenKey(value);
  for (const re of Object.values(conditionRules)) key = key.replace(re, '');
  return key.replace(/\b(?:dry|clean|buttoned|zipped|closed)\b/g, '').replace(/\s+/g, ' ').trim();
}

function mergeLayer(old: LayerRecord | undefined, incoming: LayerRecord): LayerRecord {
  if (old?.state !== 'set' || incoming.state !== 'set') return incoming;
  if (factsEnabled() && incoming.itemId && incoming.itemId !== old.itemId) return incoming;
  const current = baseOf(incoming.tags[0]);
  const previous = baseOf(old.tags[0]);
  // 通用状态词如 wet shirt 不应丢掉原有的 white。换款时不转移上一件衣物的污渍。
  const generic = previous.endsWith(' ' + current);
  if (current !== previous && !generic) return incoming;
  const conditions = { ...old.conditions, ...incoming.conditions };
  const tags = [...incoming.tags];
  if (generic && !Object.keys(incoming.conditions).length) tags[0] = old.tags[0];
  for (const kind of conditionKeys) {
    if (conditions[kind] === null && tags[0] === old.tags[0] && old.conditions[kind]) tags[0] = previous;
  }
  if (generic && tags[0] !== old.tags[0]) tags.unshift(previous);
  for (const tag of old.tags.slice(1)) {
    if (!Object.values(old.conditions).includes(tag) && !tags.includes(tag)) tags.push(tag);
  }
  return { ...old, ...incoming, state: 'set', tags: [...new Set(tags)], conditions };
}

/** 纯合并。冲突消除也写入屏障，旧图永远不能再次补回互斥的款式。 */
export function mergeWardrobe(old: WardrobeState, patch: WardrobeState): WardrobeState {
  const next: WardrobeState = {
    ...old,
    ...(factsEnabled() && patch.objects ? { objects: patch.objects } : {}),
    layers: { ...old.layers },
    conditions: { ...old.conditions, ...patch.conditions },
    ...(patch.notes ? { notes: patch.notes } : {}),
  };
  for (const layer of LAYER_ORDER) {
    const value = patch.layers[layer];
    if (value) next.layers[layer] = mergeLayer(old.layers[layer], value);
  }
  const dress = patch.layers.dress;
  // 明确整套睡衣已上身时，领带、围裙等外穿搭配不能挂在新睡衣上。
  const sleep = /\b(?:sleepwear|pajamas?|pyjamas?|bathrobe|nightgown)\b/i;
  if ((dress?.tags.some(t => sleep.test(t)) ||
      (patch.layers.top?.tags.some(t => sleep.test(t)) && patch.layers.bottom?.tags.some(t => sleep.test(t))))) {
    if (!patch.layers.outer && old.layers.outer?.state === 'set') next.layers.outer = record('stale');
    if (!patch.layers.accessory && old.layers.accessory?.tags.some(t => /\b(?:tie|necktie|apron|belt|scarf)\b/i.test(t))) {
      next.layers.accessory = record('stale');
    }
  }
  if (dress?.state === 'set' && !umbrella(dress.tags)) {
    next.layers.top = record('cleared');
    next.layers.bottom = record('cleared');
    // 换上全新连衣裙/睡衣且未再提旧束腰马甲时，贴身配套束腰/马甲随旧套装退场，不再死赖在新裙子外面
    if (
      !patch.layers.outer &&
      old.layers.outer?.state === 'set' &&
      old.layers.outer.tags.some(t => /\b(?:corset vest|waistcoat|lace-up vest)\b/i.test(tokenKey(t)))
    ) {
      next.layers.outer = record('stale');
    }
  } else if ((patch.layers.top?.state === 'set' || patch.layers.bottom?.state === 'set') &&
    next.layers.dress?.state === 'set' && !umbrella(next.layers.dress.tags)) {
    next.layers.dress = record('cleared');
  }
  clearConflictingRemoval(next);
  return next;
}

export function layerTokens(item: LayerRecord): string[] {
  const tags = witnessesEnabled() && item.form ? [item.form as string] : [...item.tags];
  for (const tag of Object.values(item.conditions)) {
    if (!tag || tags.includes(tag)) continue;
    // wet white shirt 已表达 white shirt，不复制一件无状态上衣。
    const plain = tags.findIndex(t => baseOf(tag) === tokenKey(t));
    if (plain >= 0) tags[plain] = tag;
    else tags.push(tag);
  }
  return [...new Set(tags)].filter(t => !transientGarment(t));
}

export const globalRemoval = (tag:string) => /^(?:nude|naked|undressed|fully undressed|no clothes|clothes removed)$/i.test(tokenKey(tag));
export function safeOutfit(state:WardrobeState) {
  return outfitText({...state, notes:undefined});
}
export function outfitText(state: WardrobeState): string {
  const tokens = [...(state.notes ?? [])];
  for (const layer of LAYER_ORDER) {
    const item = state.layers[layer];
    if (item && item.state !== 'stale') tokens.push(...layerTokens(item));
  }
  for (const tag of Object.values(state.conditions)) if (tag) tokens.push(tag);
  const hasClothes = dressed(state);
  return [...new Set(tokens)].filter(t=>!transientGarment(t) && (!hasClothes || !globalRemoval(t))).join(', ');
}

/** 仅接受已知槽和状态，再从落盘的原子恢复附着状态，不信任旧聊天导入的任意对象。 */
export function readState(value: unknown): WardrobeState | undefined {
  if (!value || typeof value !== 'object') return;
  const raw = value as WardrobeState;
  if (!raw.layers || typeof raw.layers !== 'object') return;
  const safe = (t: unknown): t is string =>
    typeof t === 'string' && !!t.trim() && t.length <= 128 && !FORBIDDEN_SUBTAG.test(t) && !transientGarment(t);
  const state = emptyWardrobe();
  const copy = (from: Conditions | undefined, to: Conditions) => {
    if (from?.lifted === null) to.lifted = null;
    if (from?.lowered === null) to.lowered = null;
    for (const kind of conditionKeys) {
      const token = from?.[kind];
      if (token === null || safe(token)) to[kind] = token === null ? null : cleanWardrobeNote(token);
    }
  };
  const validId = (v: unknown) => typeof v === 'string' && /^g[0-9a-z]{1,20}$/.test(v);
  if (factsEnabled() && Array.isArray(raw.objects)) {
    state.objects = [];
    for (const v of raw.objects.slice(0, 8)) {
      if (
        !v ||
        !validId(v.itemId) ||
        !safe(v.tag) ||
        contactPhrase.test(v.tag) ||
        !(safe(v.holder) || (v.holder === null && safe(v.place)))
      )
        continue;
      const conditions: Conditions = {};
      copy(v.conditions, conditions);
      state.objects.push({
        itemId: v.itemId,
        tag: v.tag,
        conditions,
        holder: v.holder,
        ...(safe(v.place) ? { place: v.place } : {}),
      });
    }
  }
  for (const layer of LAYER_ORDER) {
    const item = raw.layers[layer];
    if (!item || !['set', 'cleared', 'stale'].includes(item.state) || !Array.isArray(item.tags)) continue;
    const tags = item.tags
      .filter(safe)
      .filter((t) => !factsEnabled() || !contactPhrase.test(t))
      .map(cleanWardrobeNote)
      .filter(Boolean)
      .slice(0, 32);
    if (item.state === 'set' && !tags.length) continue;
    const next = record(item.state, tags);
    if (witnessesEnabled() && item.form === 'wrap robe' && layer === 'dress' && item.state === 'set')
      next.form = item.form;
    if (factsEnabled() && validId(item.itemId)) next.itemId = item.itemId;
    if (factsEnabled() && item.closure === 'closed' && layer === 'top') next.closure = 'closed';
    if (item.state === 'set') copy(item.conditions, next.conditions);
    if (shotsEnabled() && layer === 'outer' && item.state === 'set') {
      if (item.fit === 'draped' || item.fit === 'sleeved') next.fit = item.fit;
      if (item.closure === 'open' || item.closure === 'partial' || item.closure === 'closed')
        next.closure = item.closure;
    }
    state.layers[layer] = next;
  }
  copy(raw.conditions, state.conditions);
  clearConflictingRemoval(state);
  return state;
}
