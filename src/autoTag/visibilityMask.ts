/** 只决定本帧是否允许补全，不修改档案或衣着账本。 */
// Shared by all pure stages without importing the runner or creating a cycle.
// Independent rollback: previous continuity protections stay active.
export const shotPolicy: { mode: 'off' | 'shadow' | 'enforced' } = { mode: 'enforced' };
export const shotsEnabled = () => shotPolicy.mode === 'enforced' && nextEnabled();

export const projectionPolicy: { nextMode: 'off' | 'shadow' | 'enforced' } = { nextMode: 'enforced' };
export const nextEnabled = () => projectionPolicy.nextMode === 'enforced';

export const HEADLESS_CROP_TOKENS = Object.freeze([
  'head out of frame', 'head outside frame', 'head cropped', 'cropped head', 'headless', 'lower body', 'feet only', 'hands only',
  'pov hands', 'pov hand', 'pov arms', 'pov crotch', 'pov penis',
] as const);

export const CLOTHING_LAYERS = Object.freeze([
  'innerwear', 'top', 'bottom', 'outer', 'dress', 'legwear', 'footwear', 'accessory',
] as const);
export type ClothingLayer = typeof CLOTHING_LAYERS[number];
export const EXPLICIT_UNDRESS_OR_REMOVAL_TOKENS = Object.freeze({
  open: /\b(?:open|opened|unbuttoned|unzipped|undone|crotchless)\b/,
  lifted: /\b(?:lift|lifted|lifting|raised|pulled up|rolled up|hiked up)\b/,
  lowered: /\b(?:lowered|pulled down|down|slipped off|pulled aside|aside)\b/,
  damaged: /\b(?:torn|ripped|damaged|broken|shredded)\b/,
  removed: /\b(?:removed|removing|removal|off|no|without|discarded|taking off|take off|barefoot|bare legs|bare chest|bare breasts|breasts out|exposed breasts|shirtless|topless|bottomless|undressed|undressing|disrobing|nude|naked)\b/,
} as const);
export type ClothingModifier = keyof typeof EXPLICIT_UNDRESS_OR_REMOVAL_TOKENS;

const layerWords: Record<ClothingLayer, RegExp> = {
  innerwear: /\b(?:bra|bralette|panties|underwear|innerwear|boxers|briefs|lingerie|undershirt|underpants|slip|topless|bottomless|bare breasts|breasts out|exposed breasts|crotchless)\b/,
  top: /\b(?:shirt|blouse|top|sweater|shirtless|topless|bare chest|bare breasts|breasts out|exposed breasts|tee|sweatshirt|tank top|camisole|turtleneck|sleeves)\b/,
  bottom: /\b(?:skirt|miniskirt|pants|shorts|jeans|trousers|bottomless|leggings|sweatpants)\b/,
  outer: /\b(?:jacket|cardigan|coat|blazer|outerwear|overcoat|cloak|vest|hoodie|parka|cape|windbreaker)\b/,
  dress: /\b(?:dress|gown|sundress|uniform|robe|bathrobe|nightgown|swimsuit|kimono|bodysuit|pajamas|one piece)\b/,
  legwear: /\b(?:socks?|tights|pantyhose|stockings?|thighhighs|kneehighs|bare legs|barefoot|crotchless)\b/,
  footwear: /\b(?:shoes?|boots?|heels?|sneakers?|barefoot|footwear|sandals?|loafers|slippers|pumps|flats)\b/,
  accessory: /\b(?:hat|scarf|glasses|sunglasses|earrings?|necklace|hairclip|hair clip|ribbon|gloves?|tie|necktie|belt|cap|mask|watch|bracelet|choker)\b/,
};

export function tokenKey(raw: string): string {
  return raw.trim().replace(/^[+]?\d*\.?\d+::(.+)::$/s, '$1').replace(/_/g, ' ').replace(/\s+/g, ' ').toLowerCase();
}

const colors = /^(?:(?:very|light|dark|deep|bright|pale|soft|vivid|pastel|neon|muted|dull|rich|ash|icy|sky|navy|silvery|golden|platinum|rose|honey|chestnut|reddish|bluish|greenish|grayish|greyish|dusty|olive|warm|cool|jet|pure|burnt|mint|wine|forest|sea|electric)[ -])*(?:red|orange|yellow|amber|green|aqua|blue|purple|pink|grey|gray|brown|black|golden|gold|silver|white|violet|emerald|teal|turquoise|hazel|crimson|scarlet|lavender|lilac|ruby|sapphire|cyan|indigo|magenta|maroon|burgundy|blackish|blonde?|platinum|brunette|auburn|ginger|chestnut|navy|copper|mint|olive|multicolored|two-tone|gradient)$/;
export function isColorTrait(key: string, part: 'eyes' | 'hair'): boolean {
  return key.endsWith(' ' + part) && colors.test(key.slice(0, -part.length - 1));
}

export interface VisibilityMask {
  readonly hair: boolean;
  readonly length: boolean;
  readonly face: boolean;
  readonly iris: boolean;
  readonly body: boolean;
  readonly exemptLayers: ReadonlySet<ClothingLayer>;
  readonly modifiers: ReadonlyMap<ClothingLayer, ReadonlySet<ClothingModifier>>;
}

/** Base 的相机信息与当前角色自己的遮挡叠加，绝不读取其他角色块。 */
export function visibilityMask(base: string, character: string): VisibilityMask {
  const camera = base.split(',').map(tokenKey);
  const actor = character.split(',').map(tokenKey);
  const all = [...camera, ...actor];
  const has = (re: RegExp) => all.some(t => re.test(t));
  const headCue = actor.some(t => /\b(?:hair|bangs|eyes|face|head|ponytail)\b/.test(t));
  const detail = has(/^(?!girl |boy |female |male |character |solo |face |head |hair |eye |eyes ).+ focus$/);
  const headless = all.some(t => HEADLESS_CROP_TOKENS.some(crop => t.replace(/-/g, ' ') === crop)
    && !(t.startsWith('pov ') && !actor.includes(t) && headCue))
    || (!headCue && actor.some(t => /\b(?:hands?|forearms?|arms?) reaching from (?:the )?(?:bottom|lower)|neck visible at lower edge/.test(t)))
    || (detail && !headCue);
  const eyesOnly = has(/^eyes? focus$/);
  const hairOnly = has(/^hair focus$/);
  const close =
    eyesOnly || hairOnly || has(/^(?:(?:extreme )?close[ -]?up|portrait|face focus|head focus|detail shot)$/);
  const back = has(
    /^(?:from behind|view from behind|back view|back of head|facing away|back to viewer|rear view)$/,
  );
  const buried =
    nextEnabled() &&
    has(
      /\b(?:head (?:buried|hidden|tucked) (?:in|between|against)|covering (?:her |his )?face|face down in)\b/,
    );
  const face =
    !buried &&
    !hairOnly &&
    !has(/^(?:faceless|face (?:hidden|covered|obscured|out of frame|buried.*)|hidden face)$/);
  const held =
    shotsEnabled() &&
    actor.some((t) =>
      /\b(?:holding|carrying|removed|lowered|taking off) (?:her |his |the )?sunglasses|sunglasses (?:in (?:her |his )?hands?|(?:below|under|at) (?:the |her |his )?chin|on forehead)\b/.test(
        t,
      ),
    ) &&
    !has(/\b(?:wearing sunglasses|sunglasses (?:covering|over) (?:the )?eyes)\b/);
  const eyeHidden =
    (!held && has(/\bsunglasses\b/)) ||
    has(
      /\b(?:closed eyes|eyes (?:tightly )?closed|eyes shut|shut eyes|one eye closed|wink|blindfold(?:ed)?|over (?:both )?eyes|eyes (?:hidden|covered|obscured)|opaque glasses|eyepatch)\b/,
    );
  const torso = has(/^(?:upper body|medium shot|cowboy shot|full body|wide shot)$/);
  const clearHead = !headless && !detail && !back && (close || headCue || torso);
  const hair = clearHead && !eyesOnly && !has(/\b(?:wig|hair hidden|hidden hair|hood up|bald|helmet|hat|temporary hairstyle)\b/);
  const exempt = new Set<ClothingLayer>();
  const modifiers = new Map<ClothingLayer, Set<ClothingModifier>>();
  if (close || detail || headless || !torso) for (const layer of CLOTHING_LAYERS) exempt.add(layer);
  if (has(/^(?:upper body|medium shot|cowboy shot)$/)) {
    exempt.add('legwear');
    exempt.add('footwear');
    if (has(/^upper body$/)) exempt.add('bottom');
  }
  for (const atom of all) {
    const token = atom.replace(/-/g, ' ').replace(/\boff (white|shoulder)\b/g,'$1').replace(/\bbutton down\b/g,'button');
    const layers = CLOTHING_LAYERS.filter(layer => layerWords[layer].test(token));
    const global = !layers.length && /\b(?:clothes|clothing|outfit|nude|naked|undressed|undressing|disrobing)\b/.test(token);
    if (!global && !layers.length) continue;
    for (const key of Object.keys(EXPLICIT_UNDRESS_OR_REMOVAL_TOKENS) as ClothingModifier[]) {
      if (!EXPLICIT_UNDRESS_OR_REMOVAL_TOKENS[key].test(token)) continue;
      for (const layer of global ? CLOTHING_LAYERS : layers) {
        exempt.add(layer);
        if (!modifiers.has(layer)) modifiers.set(layer, new Set());
        modifiers.get(layer)!.add(key);
      }
    }
  }
  return {
    hair,
    length: hair && !close && torso && !has(/^(?:hair bun|braided bun|updo|tied hair)$/),
    face: face && clearHead && !eyesOnly,
    iris: face && clearHead && !eyeHidden && !has(/\b(?:colored contacts|contact lenses|heterochromia)\b/),
    body:
      clearHead &&
      torso &&
      !close &&
      !(nextEnabled() && has(/\b(?:heavy coat|thick coat|bulky|oversized|covered body|blanket)\b/)) &&
      !(shotsEnabled() && has(/\bloose (?:[a-z-]+ ){0,4}(?:sweater|shirt|jacket|blouse|hoodie|coat)\b/)),
    exemptLayers: exempt,
    modifiers,
  };
}

export type MaskField = ClothingLayer | 'hair' | 'face' | 'iris' | 'length' | 'body';
export interface MaskCell {
  readonly fill: boolean;
  readonly removeConflict: boolean;
  readonly observe: boolean;
  readonly reason: 'ambiguous' | 'crop' | 'modified' | 'hidden' | 'visible';
}
export interface FrameMask extends VisibilityMask {
  cells: ReadonlyMap<MaskField, MaskCell>;
}
/** Raw camera + one actor only. Explicit narration can still update a cropped layer. */
export function buildMask(base: string, tag: string, bound = true): FrameMask {
  const mask = visibilityMask(base, tag);
  const cells = new Map<MaskField, MaskCell>();
  const cell = (key: MaskField, visible: boolean, modified = false, hidden = false) => {
    const fill = bound && visible && !modified && !hidden;
    cells.set(key, {
      fill,
      removeConflict: fill,
      observe: bound && (visible || modified),
      reason: !bound ? 'ambiguous' : modified ? 'modified' : !visible ? 'crop' : hidden ? 'hidden' : 'visible',
    });
  };
  for (const k of ['hair', 'face', 'iris', 'length', 'body'] as const) cell(k, mask[k]);
  for (const k of CLOTHING_LAYERS)
    cell(
      k,
      !mask.exemptLayers.has(k),
      mask.modifiers.has(k),
      k === 'accessory' || k === 'innerwear' || (k === 'top' && /\b(?:jacket|coat|cardigan|hoodie)\b/i.test(tag)),
    );
  return { ...mask, cells };
}

/** A proposal cannot grant itself permission by dropping a camera constraint. */
export function revisionRights(
  base: string,
  actor: string,
  nextBase: string,
  nextActor: string,
  field: MaskField,
) {
  const before = buildMask(base, actor).cells.get(field)!;
  const after = buildMask(nextBase, nextActor).cells.get(field)!;
  return {
    fill: before.fill && after.fill,
    observe: before.observe && after.observe,
    removeConflict: before.removeConflict && after.removeConflict,
  };
}
export function visibleRegion(base: string, tag: string, region: string) {
  const shot = tokenKey(base + ', ' + tag);
  if (/covered|out of frame|hidden|behind back/.test(shot)) return false;
  const site = region.replace(/^(left|right) /, '');
  if (/^(left|right) /.test(region) && !shot.includes(region)) return false;
  return [region, site].some(
    (s) =>
      shot.includes('bare ' + s) ||
      shot.includes('visible ' + s) ||
      shot.includes(s + ' focus') ||
      shot.includes(s + ' visible'),
  );
}
