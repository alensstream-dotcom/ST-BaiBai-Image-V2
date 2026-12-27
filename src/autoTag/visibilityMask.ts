import type { ImageInsertion } from './protocol';
/** 只决定本帧是否允许补全，不修改档案或衣着账本。 */
// Shared by all pure stages without importing the runner or creating a cycle.
// Independent rollback: previous continuity protections stay active.
export const shotPolicy: { mode: 'off' | 'shadow' | 'enforced' } = { mode: 'enforced' };
export const shotsEnabled = () => shotPolicy.mode === 'enforced' && nextEnabled();

export const projectionPolicy: { nextMode: 'off' | 'shadow' | 'enforced' } = { nextMode: 'enforced' };
export const nextEnabled = () => projectionPolicy.nextMode === 'enforced';

/** Independent rollback of the Space2 fact checks only. */
export const factPolicy: { mode: 'off' | 'shadow' | 'enforced' } = { mode: 'enforced' };
export const factsEnabled = () => shotsEnabled() && factPolicy.mode === 'enforced';

/** Space4 only. Turning this off leaves all v2.8 policies in effect. */
export const witnessPolicy: { mode: 'off' | 'shadow' | 'enforced' } = { mode: 'enforced' };
export const witnessesEnabled = () => factsEnabled() && witnessPolicy.mode === 'enforced';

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
  const partial = factsEnabled() && actor.some((t) => /\b(?:sleeve|hand|arm|hands|forearms) only\b/.test(t));
  const detail =
    partial || has(/^(?!girl |boy |female |male |character |solo |face |head |hair |eye |eyes ).+ focus$/);
  const headless =
    all.some(
      (t) =>
        (witnessesEnabled() && t === 'partial profile at frame edge') ||
        (HEADLESS_CROP_TOKENS.some((crop) => t.replace(/-/g, ' ') === crop) &&
          !(t.startsWith('pov ') && !actor.includes(t) && headCue)),
    ) ||
    (!headCue &&
      actor.some((t) =>
        /\b(?:hands?|forearms?|arms?) reaching from (?:the )?(?:bottom|lower)|neck visible at lower edge/.test(
          t,
        ),
      )) ||
    (detail && !headCue);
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
  if (factsEnabled()) {
    if (
      has(/^(?:foot|feet) focus$/) &&
      !headCue &&
      !actor.some((t) => /smil|laugh|blush|expression/.test(t))
    ) {
      exempt.delete('footwear');
      exempt.delete('legwear');
    }
    if (has(/^(?:thighs visible|visible stocking tops)$/)) exempt.delete('legwear');
    if (has(/under (?:a |the )?(?:bedsheet|blanket|duvet)/)) for (const k of CLOTHING_LAYERS) exempt.add(k);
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
  readonly emit?: boolean;
  readonly cancelOwn?: boolean;
  readonly stripConflict?: boolean;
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
    const emit =
      bound &&
      !concealed(
        tokenKey(base + ', ' + tag),
        key === 'bottom'
          ? 'skirt'
          : key === 'top'
            ? 'shirt'
            : key === 'footwear'
              ? 'shoes'
              : key === 'legwear'
                ? 'socks'
                : key,
      );
    cells.set(key, {
      ...(factsEnabled()
        ? { emit: emit && (visible || modified), cancelOwn: true, stripConflict: fill }
        : {}),
      fill,
      removeConflict: fill,
      observe: bound && (visible || modified),
      reason: !bound
        ? 'ambiguous'
        : modified
          ? 'modified'
          : !visible
            ? 'crop'
            : hidden
              ? 'hidden'
              : 'visible',
    });
  };
  for (const k of ['hair', 'face', 'iris', 'length', 'body'] as const) cell(k, mask[k]);
  for (const k of CLOTHING_LAYERS)
    cell(
      k,
      !mask.exemptLayers.has(k),
      mask.modifiers.has(k),
      k === 'accessory' ||
        k === 'innerwear' ||
        (k === 'top' &&
          !(factsEnabled() && /\b(?:open|unbuttoned|unzipped)\b/i.test(tag)) &&
          /\b(?:jacket|coat|cardigan|hoodie)\b/i.test(tag)),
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


// Compute output visibility separately from permission to infer a new wearing event.
export const periodUpper = /\b(?:hanfu|ruqun|martial arts robes?|medieval (?:[\w-]+ ){0,3}(?:dress|gown|robes?)|bodice(?: vest)?|armou?r|breastplate|tunic)\b/;
export const uncoveredTop = /^(?:bare shoulders|topless|shirtless|no shirt|bare chest|nude|naked|undressed|fully undressed|no clothes)$/;
export function shoulderView(view: string) {
  return /\b(?:portrait|close[ -]?up|upper body)\b/.test(view) &&
    !/\b(?:eyes? focus|hair focus|extreme close[ -]?up|face only|head only|under (?:a |the )?(?:bedsheet|blanket|duvet)|shoulders (?:hidden|covered|out of frame))\b/.test(view) &&
    !HEADLESS_CROP_TOKENS.some(t => view.includes(t));
}

function concealed(view: string, atom: string) {
  if (/\b(?:eyes? focus|hair focus)\b/.test(view) &&
      (periodUpper.test(atom) || uncoveredTop.test(atom) ||
       /\b(?:collar|neckline|sleeves?|necktie|shoulders|dress|shirt|blouse|jacket|coat|vest)\b/.test(atom)))
    return true;
  if (shoulderView(view) && periodUpper.test(atom) && !/\b(?:hemline|skirt|boots?|leggings)\b/.test(atom))
    return false;
  if (
    /\b(?:holding|carrying|gripping|handing|torn|lifted|lowered|removed|rolled|off shoulder|collar|neckline|ripped|unbuttoned)\b/.test(
      atom,
    )
  )
    return false;
  const lower =
    layerWords.bottom.test(atom) || layerWords.legwear.test(atom) || layerWords.footwear.test(atom);
  const torso =
    layerWords.outer.test(atom) ||
    layerWords.dress.test(atom) ||
    layerWords.top.test(atom) ||
    layerWords.innerwear.test(atom);
  if (
    /\b(?:wide shot|long shot|distant view)\b/.test(view) &&
    /\b(?:tiny embroidery|fine embroidery|mole|beauty mark)\b/.test(atom)
  )
    return true;
  if (/\b(?:foot|feet) focus\b/.test(view)) return torso || layerWords.bottom.test(atom);
  if (/\b(?:upper body|hands only|sleeve only)\b/.test(view) && lower) return true;
  if (
    /\b(?:upper body|medium shot)\b/.test(view) &&
    /\b(?:knee.length|ankle.length|floor.length|hemline)\b/.test(atom)
  )
    return true;
  if (/\b(?:cowboy shot|thighs visible|feet out of frame)\b/.test(view) && layerWords.footwear.test(atom))
    return true;
  if (
    /\b(?:under (?:a |the )?(?:bedsheet|blanket|duvet)|only head and shoulders|face focus|close[ -]?up)\b/.test(
      view,
    ) &&
    (lower || torso)
  )
    return true;
  if (/\b(?:from behind|back view)\b/.test(view) && /\bfront (?:buttons|zipper|pockets)\b/.test(atom))
    return true;
  return (
    /\b(?:buttoned|closed|zipped) (?:[\w-]+ ){0,3}(?:coat|jacket|blazer|overcoat)\b/.test(view) &&
    (layerWords.top.test(atom) || layerWords.innerwear.test(atom))
  );
}

function cropFields(target: { tag: string; nl: string }, view: string) {
  const tokens = target.tag.split(',').map((s) => s.trim());
  const removed = tokens.filter((t) => concealed(view, tokenKey(t)));
  if (removed.length) target.tag = tokens.filter((t) => !removed.includes(t)).join(', ');
  // Delete garment list entries only. A narrative clause is never replaced by a template.
  if (!target.nl) return;
  const phrase =
    /(?:,\s*|\s+and\s+)(?:(?:a|her|his|the|white|red|blue|black|long|short|high|brown|green|knee-length|leather|pleated)\s+){0,5}(?:skirt|heels|boots|shoes|socks|tights|stockings|dress|shirt|blouse|pants|jeans)(?=,|\.| and |$)/gi;
  target.nl = target.nl.replace(phrase, (s) => (concealed(view, tokenKey(s)) ? '' : s));
  // A trailing adjunct can be removed without losing its subject or action.
  const adjunct =
    /(?:,? wearing| in| with) (?:(?:a|her|his|the|white|red|blue|black|long|short|high|brown|green|knee-length|leather|pleated) ){0,5}(?:skirt|heels|boots|shoes|socks|tights|stockings|dress|shirt|blouse|pants|jeans)(?=[,.]|$)/gi;
  target.nl = target.nl.replace(adjunct, (s, offset: number) => {
    const prefix = target.nl.slice(0, offset).trim();
    return prefix.split(/\s+/).length >= 2 && !/\b(?:is|are|was|were)$/.test(prefix) && concealed(view, tokenKey(s))
      ? ''
      : s;
  });
}
export function projectCrop(frame: ImageInsertion) {
  if (!factsEnabled()) return;
  const common = frame.tag;
  for (const actor of frame.characters) {
    const view = tokenKey(common + ', ' + actor.tag);
    if (shoulderView(view) && /\b(?:close[ -]?up|portrait)\b/.test(view) &&
        visibilityMask(common, actor.tag).face &&
        actor.tag.split(',').some(t => uncoveredTop.test(tokenKey(t))) && !/\bbare shoulders\b/.test(view))
      actor.tag += ', bare shoulders';
    cropFields(actor, view);
  }
  cropFields(frame, tokenKey(common + (frame.characters.length === 1 ? ', ' + frame.characters[0].tag : '')));
}
export function fabricConflict(f: ImageInsertion) {
  return f.characters.some((c) => {
    const s = tokenKey([f.tag, f.nl, c.tag, c.nl].join(', '));
    return (
      /\b(?:buttoned|zipped|intact|closed)\b/.test(s) &&
      /\b(?:hand|fingers?) (?:passes? |passing )?through (?:the |an )?(?:intact |closed )?(?:fabric|coat|shirt)\b/.test(
        s,
      )
    );
  });
}

// Field and actor are scoped by the caller. Within one field use occurrence numbers,
// so removing our second 'coat' never consumes the user's first 'coat'.
export function cancelOwn(original: string, shown: string, revised: string) {
  if (shown === revised) return original;
  const split = (s: string) =>
    s
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
  const counts = (s: string) => {
    const index = new Map<string, number>();
    for (const word of split(s)) index.set(word, (index.get(word) ?? 0) + 1);
    return index;
  };
  const old = counts(original),
    proposed = counts(shown),
    seen = new Map<string, number>();
  return split(revised)
    .filter((word) => {
      const n = (seen.get(word) ?? 0) + 1;
      seen.set(word, n);
      return n <= (old.get(word) ?? 0) || n > (proposed.get(word) ?? 0);
    })
    .join(', ');
}
