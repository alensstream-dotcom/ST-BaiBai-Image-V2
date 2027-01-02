import { tokenKey } from '@/autoTag/visibilityMask';
import { BACK_VIEW_TAG_RE } from '@/autoTag/frameGeometry';
import { groupWeightedTags } from './captionBudget';
import type {
  ConditionSlot,
  SlotVisibilityEntry,
  WardrobeRecord,
  WardrobeWearState,
} from './types';

/** 粗略估算 NAI T5 token 数量（英文词与常见标点约 1.25x 词数）。 */
export function estimateT5Tokens(tags: readonly string[]): number {
  let words = 0;
  for (const tag of tags) {
    const cleaned = tag.trim();
    if (!cleaned) continue;
    words += cleaned.split(/[\s,_-]+/).filter(Boolean).length;
  }
  return Math.ceil(words * 1.15);
}

const COLOR_SYNONYMS: ReadonlyArray<[RegExp, string]> = [
  [/\b(?:misty|hazy|dusty sky|smoky sky)\s+blue\b/gi, 'light blue'],
  [/\b(?:obsidian|pitch|jet|ink)\s+black\b/gi, 'black'],
  [/\b(?:snow|pure|milk)\s+white\b/gi, 'white'],
  [/\b(?:ivory|milky)\s+cream\b/gi, 'cream'],
  [/\b(?:deep|dark)\s+burgundy\b/gi, 'burgundy'],
  [/\b(?:ash|misty)\s+gray\b/gi, 'light gray'],
];

/** 将容易漂移的文艺同义色词归一为 NAI V4.5 高稳定主色词，不破坏常规色词。 */
export function normalizeClothingColorPhrase(phrase: string): string {
  let out = phrase.trim();
  if (!out) return '';
  for (const [pattern, replacement] of COLOR_SYNONYMS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

export function isBackViewFrame(sceneTags: readonly string[], motionTags: readonly string[]): boolean {
  const keys = [...sceneTags, ...motionTags].map(tokenKey);
  return keys.some(key => BACK_VIEW_TAG_RE.test(key) || /^(?:from behind three-quarter view|three-quarter rear view)$/.test(key))
    && !keys.some(key => /^(?:front view|facing viewer)$/.test(key));
}

const FRONT_ONLY_DETAIL = /\b(?:necktie|bow tie|ribbon tie|ribbon bow|neck ribbon|bolo tie|brooch|lapel pin|front buttons?|buttoned front|front zipper|cleavage)\b/;
export const isFrontOnlyAccessory = (tag: string) => FRONT_ONLY_DETAIL.test(tokenKey(tag));
const LOWER_ONLY_ACCESSORY = /\b(?:belt|waist sash|sash|garter|anklet|leg strap|waist chain|holster|thigh strap)\b/;
const CLOSE_ONLY_DROP_LENGTH = /\b(?:ankle[- ]length|floor[- ]length|knee[- ]length|calf[- ]length|midi|mini|full[- ]length|thigh[- ]length)\s+/gi;

const OUTER_OPEN_TEXT = /\b(?:open|unbuttoned|unzipped|cardigan|bolero|shawl|capelet|shrug|draped|tied around waist)\b/;
const OUTER_SLEEVELESS = /\b(?:vest|waistcoat|gilet|sleeveless)\b/;
const OUTER_CLOSED_EXPLICIT = /\b(?:closed|buttoned[- ]?up|fully buttoned|zipped[- ]?up|fully zipped|double[- ]breasted)\b/;
const OUTER_COVERING_ANY = /\b(?:coat|jacket|blazer|hoodie|parka|windbreaker|trench|overcoat|cloak|robe|sweater|pullover|sweatshirt|uniform jacket|suit jacket)\b/;
const OUTER_LONG_SKIRT_COVER = /\b(?:long coat|trench coat|overcoat|cloak|cape|ankle[- ]length coat|floor[- ]length coat)\b/;

const OUTER_NOUN = /\b(trench coat|wool coat|winter coat|overcoat|raincoat|long coat|coat|blazer|cardigan|leather jacket|denim jacket|track jacket|bomber jacket|windbreaker|jacket|hoodie|parka|cloak|cape|overshirt|robe|vest)\b/i;
const GARMENT_COLOR_WORD = /\b(light blue|dark blue|sky blue|pale blue|navy blue|navy|denim blue|midnight blue|blue|burgundy|crimson|wine red|dark red|red|pink|soft pink|dusty pink|lavender|purple|plum|emerald|forest green|olive green|dark green|jade green|olive|green|cream|ivory|off-white|white|camel|beige|khaki|tan|brown|charcoal|heather gray|light gray|gray|grey|black|yellow|pale yellow|orange|teal|cyan|silver|golden-amber|amber|dark wash|gold|indigo|oatmeal|sage|champagne|dusty rose|wine|coral|peach|turquoise|violet|mint|sky|denim|mocha|mauve|lilac|apricot|mustard|rust|maroon|slate|bronze|rose|aqua|jade|sand|taupe|ochre|cobalt|lemon|chocolate|coffee|copper|scarlet)\b/gi;

export function extractOuterNoun(outer: string): string {
  const m = outer.match(OUTER_NOUN);
  return m ? m[1].toLowerCase() : 'jacket';
}

export const extractGarmentColor = parseGarmentColor;

export function parseGarmentColor(raw: string): string {
  // Skip only the color attached to trim. Keep scanning for the garment itself.
  const rest = raw.toLowerCase();
  for (const match of rest.matchAll(GARMENT_COLOR_WORD)) {
    const tail = rest.slice(match.index! + match[0].length);
    if (/^\s+(?:lace\s+)?(?:buttons?(?!-)|embroidery|trim|collars?|ribbons?|piping|edging|buckles?|accents?)\b/.test(tail)) continue;
    return match[0];
  }
  return '';
}

/**
 * 判断外套当前是否对上身内搭构成“闭合遮挡”（需要把内搭降级为 PARTIAL 露领口或 HIDDEN）。
 */
export function isOuterClosedOverTop(
  outer: string,
  wear: WardrobeWearState | undefined,
  visibilityCues: readonly string[],
): boolean {
  const outerKey = tokenKey(outer);
  if (!outerKey) return false;
  if (wear?.outerPlacement && wear.outerPlacement !== 'worn') return false;
  if (wear?.outerClosure === 'open') return false;
  if (OUTER_SLEEVELESS.test(outerKey)) return false;

  const ownCues = visibilityCues.map(tokenKey).filter(cue => !PARTNER_GARMENT_OWNER.test(cue));
  if (ownCues.some(cue => {
    if (/\b(?:open (?:coat|jacket|blazer|cardigan|shirt|outerwear)|unbuttoned (?:coat|jacket|blazer)|unzipped (?:jacket|hoodie|coat))\b/.test(cue)) return true;
    if (!/\b(?:taking off|removing)\b/.test(cue)) return false;
    const noun = outerGarmentCategory(cue);
    return noun ? noun === outerGarmentCategory(outerKey) : /(?:^|#)taking off(?: (?:outerwear|outer layer))?$/.test(cue);
  })) {
    return false;
  }

  if (wear?.outerClosure === 'closed') {
    return OUTER_COVERING_ANY.test(outerKey);
  }
  // 未显式写 wear 时：仅对原文明确标注闭合状态（closed / buttoned-up / zipped-up / double-breasted）且未标 open 的外套启用遮挡裁剪
  if (OUTER_OPEN_TEXT.test(outerKey)) return false;
  return OUTER_CLOSED_EXPLICIT.test(outerKey) && OUTER_COVERING_ANY.test(outerKey);
}

/**
 * 当外衣闭合遮挡上身内搭时，将内搭降级为仅露领口/领结的 PARTIAL 片段；
 * 若内搭无可见领口特征（如普通圆领 T 恤、背心），返回空串代表 HIDDEN。
 */
export function compilePartialTopCollar(top: string): string {
  const cleaned = normalizeClothingColorPhrase(top);
  const key = tokenKey(cleaned);
  if (!key) return '';

  const color = extractGarmentColor(cleaned);
  const prefix = color ? `${color} ` : '';
  const extras: string[] = [];

  if (/\b(?:red|navy|black|white|blue|pink|green|plaid)?\s*(?:ribbon|bow tie|necktie|tie|neckerchief|cravat)\b/.test(key)) {
    const tieMatch = cleaned.match(/\b(?:(?:red|navy|black|white|blue|pink|green|striped|plaid)\s+)?(?:ribbon tie|bow tie|necktie|neckerchief|ribbon|tie)\b/i);
    if (tieMatch) extras.push(tieMatch[0].toLowerCase());
  }

  if (/\bturtleneck|high[- ]neck|mock[- ]neck\b/.test(key)) {
    return [ `${prefix}turtleneck collar`, ...extras ].join(', ');
  }
  if (/\bsailor\b/.test(key)) {
    return [ `${prefix}sailor collar`, ...extras ].join(', ');
  }
  if (/\bhoodie|hooded\b/.test(key)) {
    return [ `${prefix}hood`, ...extras ].join(', ');
  }
  // 普通的 T 恤 / 吊带 / 抹胸在全扣大衣下完全不可见，必须早于 shirt 匹配判断，避免把 t-shirt 误当有领衬衫！
  if (/\b(?:t-?shirt|tee|tank top|camisole|tube top|halter|crop top)\b/.test(key)) {
    return extras.join(', ');
  }
  if (/\b(?:collared|button[- ]down|dress shirt|school shirt|blouse|polo|shirt|peter pan|frill(?:ed)? collar|lace collar|bow[- ]tie blouse)\b/.test(key)) {
    const noun = /\bblouse\b/.test(key) ? 'blouse collar' : 'shirt collar';
    return [ `${prefix}${noun}`, ...extras ].join(', ');
  }
  if (/\bsweater|knit\b/.test(key)) {
    return [ `${prefix}knit collar`, ...extras ].join(', ');
  }
  return extras.length ? extras.join(', ') : `${prefix}collar`;
}

/**
 * 为特写/胸像（close-up / portrait）裁剪裙长、下摆等会把镜头硬拉远的长度词。
 */
export function trimGarmentForCloseFraming(tag: string): string {
  return tag.replace(CLOSE_ONLY_DROP_LENGTH, '').replace(/\s{2,}/g, ' ').trim();
}

/**
 * 将单件槽位污损/淋湿（如 outer: ['wet']）与该槽主衣物绑定成 NAI 可执行的精准短语。
 * 仅在对应槽位可见（FULL / PARTIAL）时才输出；已脱掉或被裁掉的槽位污损自动清零。
 */
export function compileSlotConditionTags(
  slot: ConditionSlot,
  garmentText: string,
  conditions: readonly string[] | undefined,
): string[] {
  if (!conditions?.length || !garmentText.trim()) return [];
  const nounMap: Record<ConditionSlot, string> = {
    outer: extractOuterNoun(garmentText),
    dress: 'dress',
    top: /\bsweater\b/i.test(garmentText) ? 'sweater' : /\bblouse\b/i.test(garmentText) ? 'blouse' : 'shirt',
    bottom: /\bskirt\b/i.test(garmentText) ? 'skirt' : /\bshorts\b/i.test(garmentText) ? 'shorts' : 'pants',
    legwear: /\btights\b/i.test(garmentText) ? 'tights' : /\bstockings?\b/i.test(garmentText) ? 'stockings' : 'socks',
    footwear: /\bboots?\b/i.test(garmentText) ? 'boots' : 'shoes',
  };
  const noun = nounMap[slot];
  const result: string[] = [];
  for (const raw of conditions) {
    const cond = raw.trim();
    if (!cond) continue;
    const key = tokenKey(cond);
    // 已自带具体物件名词的短语原样保留（如 "muddy hem", "torn sleeve"）
    if (/\b(?:coat|jacket|blazer|cardigan|shirt|blouse|sweater|dress|skirt|pants|jeans|shorts|socks|stockings|tights|shoes|boots|sleeve|hem|collar|clothes)\b/.test(key)) {
      result.push(cond);
    } else if (/^(?:wet|damp|soaked|drenched|muddy|dirty|dusty|torn|ripped|stained|scuffed|wrinkled|rumpled|disheveled)$/.test(key)) {
      result.push(`${key} ${noun}`);
    } else {
      result.push(cond);
    }
  }
  return result;
}

export function classifyOuterStructure(raw: string) {
  const key = tokenKey(raw);
  if (/\b(?:zip[- ]up|zippered) hoodie\b/.test(key)) return 'jacket';
  if (/\b(?:waistcoat|(?:tailored|suit) vest)\b/.test(key)) return 'tailoredVest';
  if (/\bvest\b/.test(key)) return 'pulloverVest';
  if (/\bcardigan\b/.test(key)) return 'cardigan';
  if (/\b(?:coat|trench|overcoat|raincoat)\b/.test(key)) return 'coat';
  if (/\b(?:jacket|blazer|parka|windbreaker)\b/.test(key)) return 'jacket';
  if (/\b(?:poncho|cape|capelet|shawl|cloak)\b/.test(key)) return 'cape';
  if (/\b(?:pullover|sweater|sweatshirt|hoodie)\b/.test(key)) return 'pullover';
  return 'unknown';
}

export function isPulloverOuter(outer: string) {
  const kinds = outer.split(',').map(classifyOuterStructure);
  return kinds.some(kind => kind === 'pullover' || kind === 'pulloverVest')
    && !kinds.some(kind => ['jacket', 'coat', 'cardigan', 'tailoredVest'].includes(kind));
}

export function conflictsWithPullover(tag: string, wardrobe: WardrobeRecord | null) {
  return /^(?:open|closed|unbuttoned|buttoned|unzipped|zipped) (?:sweater vest|vest|cardigan|jacket|hoodie|sweater)$/.test(tokenKey(tag))
    && !!wardrobe && isPulloverOuter(wardrobe.outer) && isPulloverOuter([wardrobe.outer, wardrobe.top].join(','));
}

export function coveredByBedding(cues: readonly string[]) {
  const text = cues.map(tokenKey).join(', ');
  return /\b(?:under (?:the |a )?(?:covers|blanket|duvet|quilt)|blanket (?:covering (?:the |her |his )?lower body|pulled (?:up )?to (?:her |his |the )?chest))\b|盖着被子|被子盖到胸/.test(text)
    && !/\b(?:(?:lifting|removing|pulling back|throwing off|kicking off) (?:the |a )?(?:blanket|covers|duvet|quilt)|blanket (?:lifted|pulled back)|(?:legs|lower body) (?:visible|exposed)|exposed (?:lower body|legs))\b|掀(?:开|起)?被|露出下身/.test(text);
}

export function beddingHidesTag(tag: string) {
  const key = tokenKey(tag);
  return LOWER_ONLY_ACCESSORY.test(key) || isConflictingTowelBottom(tag) || LOWER_INNER_RE.test(key)
    || /\b(?:socks|stockings|pantyhose|tights|boots|shoes|sneakers|heels|sandals)\b/.test(key);
}

export function isSignatureUniformAccessory(tag: string) {
  return !tag.startsWith('-') && /^(?:[\w-]+ )*(?:school(?: uniform)?|uniform) (?:necktie|ribbon tie|bow tie)$/.test(tokenKey(tag));
}

/**
 * 根据持久穿戴态 wear 编译外套穿法与附加穿戴标签（open/waist/draped/held/rolled sleeves/unbuttoned collar）。
 */
export function compileOuterWithWear(
  outerItems: readonly string[],
  wear: WardrobeWearState | undefined,
  motionCues: readonly string[],
): { tags: string[]; placement: 'worn' | 'draped' | 'waist' | 'held' } {
  if (!outerItems.length) return { tags: [], placement: 'worn' };
  const cleaned = outerItems.map(s => s.trim()).filter(Boolean);
  const placement = wear?.outerPlacement ?? 'worn';
  const primary = cleaned[0];
  const rest = cleaned.slice(1);
  const kind = classifyOuterStructure(primary);
  const motionJoined = motionCues.join(', ');

  if (placement === 'waist') {
    return {
      tags: [`${primary} tied around waist`, ...rest],
      placement,
    };
  }
  if (placement === 'draped') {
    return {
      tags: [`${primary} draped over shoulders`, ...rest],
      placement,
    };
  }
  if (placement === 'held') {
    const alreadyHolding = /\b(?:holding|carrying) (?:[\w-]+ ){0,3}(?:coat|jacket|blazer|cardigan|sweater|outerwear)\b/.test(motionJoined);
    return {
      tags: alreadyHolding ? [] : [`holding ${primary}`],
      placement,
    };
  }

  const tags = [...cleaned];
  if (wear?.outerClosure === 'open') {
    const alreadyOpen = cleaned.some(t => /\b(?:open|unbuttoned|unzipped)\b/i.test(t))
      || /\b(?:open (?:coat|jacket|blazer|cardigan)|unbuttoned)\b/.test(motionJoined);
    if (!alreadyOpen && ['cardigan', 'coat', 'jacket', 'tailoredVest'].includes(kind)) {
      tags.push('open ' + (kind === 'tailoredVest' ? 'vest' : kind));
    }
  } else if (wear?.outerClosure === 'closed') {
    const alreadyClosed = cleaned.some(t => /\b(?:closed|buttoned|zipped)\b/i.test(t))
      || /\b(?:closed (?:coat|jacket|blazer)|buttoned|zipped)\b/.test(motionJoined);
    if (!alreadyClosed && (kind === 'coat' || kind === 'jacket')) tags.push('closed ' + kind);
    if (!alreadyClosed && kind === 'tailoredVest' && /\b(?:buttons?|button[- ]front|button[- ]up)\b/i.test(cleaned.join(', '))) {
      tags.push('buttoned vest');
    }
  }
  return { tags, placement };
}

export function compileWearModifiers(
  wear: WardrobeWearState | undefined,
  hasVisibleUpper: boolean,
  existingTags: readonly string[],
  motionCues: readonly string[],
): string[] {
  if (!wear || !hasVisibleUpper) return [];
  const joined = [...existingTags, ...motionCues].map(tokenKey).join(', ');
  const out: string[] = [];
  if (wear.sleeves === 'rolled' && !/\brolled[- ]?(?:up )?sleeves?\b/.test(joined)) {
    out.push('rolled-up sleeves');
  }
  if (wear.collar === 'open' && !/\b(?:unbuttoned collar|open collar|loosened (?:collar|tie|necktie))\b/.test(joined)) {
    out.push('unbuttoned collar');
  }
  return out;
}

/**
 * 景别 + 遮挡 + 背面 + 穿戴态 + 单件污损 + 预算控制 一体化服装编译器。
 */
export interface CompileWardrobeFrameInput {
  wardrobe: WardrobeRecord;
  garmentItemsBySlot: Record<string, string[]>;
  framing: string;
  footFocus: boolean;
  backView: boolean;
  isUndressed: boolean;
  lowerBare: boolean;
  visibilityCues: readonly string[];
  motionCues: readonly string[];
  bedding?: boolean;
  bedOrBathPose?: boolean;
  castCount: number;
  requiredSlots?: readonly ConditionSlot[];
}

export interface CompileWardrobeFrameResult {
  tags: string[];
  accessories: string[];
  budgetTrimmed: string[];
  visibility: SlotVisibilityEntry[];
  estimatedTokens: number;
}

const LOWER_INNER_RE = /\b(?:panties|thong|g[- ]string|briefs|boxers|underwear)\b/i;
const UPPER_INNER_RE = /\b(?:bra|bralette|bustier|camisole|pasties|lingerie)\b/i;
const LOWER_DOWN_MOTION = /\b(?:(?:trousers|pants|jeans|shorts) down|(?:pulled|pulling|lowered|lowering) down (?:[\w-]+ )?(?:trousers|pants|jeans|shorts))\b/;
const PARTNER_GARMENT_OWNER = /\b(?:another['’]s|(?:the |her |his )?(?:other (?:girl|boy|person)|partner|companion)['’]s|someone else['’]s)\b/;
const OUTER_CATEGORY = /\b(?:(?:trench|wool|winter|rain|long) coat|overcoat|raincoat|coat|(?:leather|denim|track|bomber|suit|uniform) jacket|jacket|blazer|cardigan|hoodie|parka|windbreaker|cloak|cape|robe|vest)\b/;
const UNOWNED_GARMENT_ACTION = /^((?:one |both )?hands? on|pulling|tugging|grabbing|touching|holding onto|helping (?:to )?(?:remove|take off)|taking off|removing) (?:the )?((?:[\w-]+ ){0,2}(?:coat|jacket|blazer|cardigan|hoodie|parka|windbreaker|cloak|cape|robe|vest))$/i;

function outerGarmentCategory(value: string): string | undefined {
  const match = value.match(OUTER_CATEGORY)?.[0];
  return match?.endsWith('coat') ? 'coat' : match?.endsWith('jacket') ? 'jacket' : match;
}

function isRemovedRequiredSlot(slot: string, cues: readonly string[]) {
  const item = slot === 'footwear' ? 'shoes?|boots?|sneakers?|heels?|sandals?|loafers?|slippers?'
    : slot === 'legwear' ? 'socks?|stockings?|tights?|pantyhose|hosiery'
      : slot === 'bottom' ? 'trousers|pants|jeans|shorts|skirts?' : slot === 'dress' ? 'dress' : '';
  if (!item) return false;
  const removal = new RegExp(`\\b(?:(?:removed|took off|no) (?:${item})|(?:${item}) (?:off|removed|discarded))\\b`);
  return cues.map(tokenKey).some(key => !PARTNER_GARMENT_OWNER.test(key)
    && (removal.test(key) || (slot === 'footwear' && /^(?:barefoot|bare feet)$/.test(key))));
}

interface GarmentOwnerActor {
  id: string;
  tags: readonly string[];
  wardrobe: WardrobeRecord | null;
  visibleClothing: readonly string[];
  partial?: boolean;
}

export function resolveGarmentOwnership(scene: readonly string[], actors: readonly GarmentOwnerActor[]) {
  const unchanged = actors.map(actor => ({ ...actor, tags: [...actor.tags] }));
  const repaired: string[] = [];
  const duplicate = new Set<string>();
  const hasKnownCore = (w: WardrobeRecord | null) =>
    !!w && [w.outer, w.dress, w.top, w.bottom].some(Boolean);
  if (actors.length !== 2 || actors.some(actor => actor.partial)) {
    return { scene: [...scene], actors: unchanged, repaired };
  }
  const result = unchanged.map((actor, index) => {
    const partner = actors[1 - index];
    if (!hasKnownCore(actor.wardrobe)) return actor;
    const own = actor.wardrobe!;
    const other = partner.wardrobe;
    const ownOuter = [own.outer, own.dress, own.top].flatMap(value => value.split(',').map(tokenKey));
    const held = actor.tags.map(tokenKey).filter(key => /\b(?:holding|carrying|own|in hand|handheld|draped over (?:arm|shoulder))\b/.test(key));
    const tags = actor.tags.map(tag => {
      const key = tokenKey(tag).replace(/^source#/, '');
      const explicit = key.includes("another's ");
      const action = key.replace("another's ", '').match(UNOWNED_GARMENT_ACTION);
      const category = action && outerGarmentCategory(action[2]);
      if (!category || ownOuter.some(item => outerGarmentCategory(item) === category)
        || held.some(item => outerGarmentCategory(item) === category)) return tag;
      const partnerTags = partner.tags.map(tokenKey);
      const partnerStates = (other?.state ?? []).map(tokenKey);
      const partnerTakingOff = partnerTags.some(item => /\b(?:taking off|removing)\b/.test(item)
        && !PARTNER_GARMENT_OWNER.test(item) && outerGarmentCategory(item) === category);
      const partnerDetached = [...partnerStates, ...partnerTags].some(item =>
        /\b(?:removed|discarded|holding|carrying)\b/.test(item)
        && !PARTNER_GARMENT_OWNER.test(item) && outerGarmentCategory(item) === category);
      const partnerHasViaWardrobe = hasKnownCore(other)
        && !(other!.wear?.outerPlacement && other!.wear.outerPlacement !== 'worn')
        && other!.outer.split(',').some(item => outerGarmentCategory(item) === category)
        && partner.visibleClothing.some(item => outerGarmentCategory(item) === category);
      const partnerHasViaMotion = !hasKnownCore(other) && (partnerTakingOff
        || partnerTags.some(item => !PARTNER_GARMENT_OWNER.test(item) && outerGarmentCategory(item) === category));
      if (partnerDetached || (!partnerHasViaWardrobe && !partnerHasViaMotion)) return tag;
      if (hasKnownCore(other) && !partnerTakingOff && [...partnerStates, ...partnerTags].some(item =>
        /\boff\b/.test(item) && !PARTNER_GARMENT_OWNER.test(item) && outerGarmentCategory(item) === category)) return tag;
      duplicate.add(category);
      duplicate.add(action[2]);
      if (explicit) return tag;
      const updated = `${action[1]} another's ${action[2]}`;
      if (!repaired.includes(actor.id)) repaired.push(actor.id);
      const weight = tag.match(/^([+-]?(?:\d+\.?\d*|\.\d+)::).+::$/);
      return weight ? weight[1] + updated + '::' : updated;
    });
    return { ...actor, tags };
  });
  return { scene: scene.filter(tag => !duplicate.has(tokenKey(tag))), actors: result, repaired };
}

function filterUpperFrameInnerwear(items: readonly string[]): string[] {
  const out: string[] = [];
  for (const item of items) {
    const key = tokenKey(item);
    if (!LOWER_INNER_RE.test(key)) {
      out.push(item);
      continue;
    }
    if (!UPPER_INNER_RE.test(key)) continue;
    const kept = item
      .replace(/\s*(?:and|&|\+)\s*(?:matching\s+)?(?:[\w-]+\s+){0,2}(?:panties|thong|briefs|boxers|underwear)\b/gi, '')
      .replace(/\b(?:matching\s+)?(?:[\w-]+\s+){0,2}(?:panties|thong|briefs|boxers|underwear)\s*(?:and|&|\+)\s*/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    if (kept) out.push(kept);
  }
  return out;
}

const CLOSE_FRAMING = /^(?:(?:extreme )?close[ -]?up|portrait)$/;
const MID_FRAMING = /^(?:cowboy|(?:wide )?medium) shot$/;
const SHORT_SOCKS = /\b(?:socks?)\b/;
const TALL_LEGWEAR = /\b(?:thigh[- ]?highs?|over[- ]the[- ]knee|knee[- ]highs?|pantyhose|tights|stockings?|garter straps?)\b/;
const SHOES = /\b(?:boots?|heels?|loafers?|sneakers?|shoes?|sandals?|slippers?|pumps|ballet flats)\b/;
const WAIST_TOWEL = /\b(?:bath towel|towel (?:wrapped |tied )?around (?:the |his |her |their )?waist)\b/;
export const LOWER_GARMENT = /\b(?:shorts|pants|trousers|jeans|skirts?|miniskirt|slacks|culottes|leggings|sweatpants|track pants)\b/;

export function isOffFrameLowerGarmentState(tag: string): boolean {
  const key = tokenKey(tag);
  if (tag.trim().startsWith('-')) return false;
  if (!LOWER_GARMENT.test(key) && !LOWER_INNER_RE.test(key)) return false;
  if (/\b(?:holding|carrying|helping|grabbing|clutching|showing|folding|washing|drying|hanging)\b/.test(key)) return false;
  return /\b(?:unbuttoned|unzipped|unfastened|open|wet|damp|soaked|stained|dirty|soiled|aside|lifted|raised|down|lowered|pulled up|hiked up|rolled up|removed)\b/.test(key);
}
export const BARE_COVERAGE = /^(?:nude|topless|bare shoulders)$/;

export function wardrobeFraming(framing: string, footFocus: boolean, requiredSlots: readonly ConditionSlot[], castCount: number) {
  if (framing || footFocus || requiredSlots.includes('footwear') || requiredSlots.includes('legwear')) return framing;
  return castCount > 1 ? 'medium shot' : 'cowboy shot';
}

export function isOffFrameFootwear(tag: string, framing: string, footFocus: boolean, requiredSlots: readonly ConditionSlot[]) {
  if (footFocus) return false;
  const key = tokenKey(tag);
  const upper = framing === 'upper body' || CLOSE_FRAMING.test(framing);
  const shoes = SHOES.test(key) && !/\bon (?:his |her |their |the )?heels\b/.test(key);
  const cropShoes = (upper || MID_FRAMING.test(framing)) && !requiredSlots.includes('footwear');
  const cropSocks = !requiredSlots.includes('legwear')
    && (upper ? SHORT_SOCKS.test(key) || TALL_LEGWEAR.test(key)
      : framing === 'cowboy shot' && SHORT_SOCKS.test(key) && !TALL_LEGWEAR.test(key));
  return (cropShoes && shoes) || cropSocks;
}

export function towelExcludesBottom(wardrobe: Pick<WardrobeRecord, 'outer' | 'bottom' | 'wear'>, motionCues: readonly string[]) {
  const wornOuterTowel = wardrobe.wear?.outerPlacement !== 'held' && WAIST_TOWEL.test(tokenKey(wardrobe.outer));
  if (!wornOuterTowel && !WAIST_TOWEL.test(tokenKey(wardrobe.bottom))) return false;
  return !motionCues.some(tag => {
    const key = tokenKey(tag);
    if (/^wear(?:s|ing) both$/.test(key)) return true;
    return /\btowel\b/.test(key) && LOWER_GARMENT.test(key)
      && !/\b(?:no|not|without|instead of|holding|carrying|discarded)\b/.test(key)
      && /\b(?:wear(?:s|ing)?|with|over|under|and)\b/.test(key);
  });
}

export function isConflictingTowelBottom(tag: string) {
  const key = tokenKey(tag);
  return LOWER_GARMENT.test(key) && !WAIST_TOWEL.test(key)
    && !/^(?:holding|carrying|folding|handing|passing|taking off|removing|discarding)\b/.test(key);
}
const CORE_PRIORITY_SLOTS = ['outer', 'dress', 'top', 'bottom', 'innerwear', 'legwear', 'footwear', 'accessory'] as const;

const BED_OR_BATH_POSE_RE = /\b(?:in|on) (?:(?:a|the) )?bed\b|\b(?:in (?:the )?(?:bath(?:tub)?|shower)|taking a (?:bath|shower))\b|(?:躺|坐|趴|跪|睡)在?床上|床上(?:躺|坐|趴|跪|睡)|洗澡|泡澡|淋浴/;
const EXPLICIT_FRAME_FOOTWEAR_RE = /\b(?:wearing (?:[\w-]+ ){0,2}(?:shoes?|boots?|heels?|sneakers?|loafers?|sandals?|slippers?|pumps)|(?:high )?heels? on|boots? on|shoes? on|slippers? on)\b/;

function hasBedOrBathPose(cues: readonly string[]): boolean {
  return cues.some(cue => BED_OR_BATH_POSE_RE.test(tokenKey(cue)));
}

function hasExplicitFrameFootwear(motionCues: readonly string[]): boolean {
  return motionCues.some(cue => EXPLICIT_FRAME_FOOTWEAR_RE.test(tokenKey(cue)));
}

export function compileWardrobeForFrame(input: CompileWardrobeFrameInput): CompileWardrobeFrameResult {
  const {
    wardrobe,
    garmentItemsBySlot,
    framing: requestedFraming,
    footFocus,
    backView,
    isUndressed,
    lowerBare,
    visibilityCues,
    motionCues,
    castCount,
    requiredSlots = [],
  } = input;

  const framing = wardrobeFraming(requestedFraming, footFocus, requiredSlots, castCount);
  const towelOnly = towelExcludesBottom(wardrobe, motionCues);
  const isClose = CLOSE_FRAMING.test(framing);
  const isUpper = framing === 'upper body';
  const isMid = MID_FRAMING.test(framing);
  const wear = wardrobe.wear;

  const outerRaw = isUndressed ? [] : (garmentItemsBySlot.outer ?? []).filter(tag => !towelOnly || !isConflictingTowelBottom(tag));
  const outerCompiled = compileOuterWithWear(outerRaw, wear, motionCues);
  const outerClosed = !isUndressed && outerRaw.length > 0 && isOuterClosedOverTop(outerRaw.join(', '), wear, visibilityCues);
  const outerLongClosed = outerClosed && OUTER_LONG_SKIRT_COVER.test(tokenKey(outerRaw.join(', ')));

  const visibility: SlotVisibilityEntry[] = [];
  const highPriorityTags: string[] = [];
  const lowPriorityTags: string[] = [];
  const accessories: string[] = [];
  const conditionTags: string[] = [];
  let hasVisibleUpper = false;

  const bedding = input.bedding ?? coveredByBedding([...visibilityCues, ...motionCues]);
  for (const slot of CORE_PRIORITY_SLOTS) {
    const sourceItems = (garmentItemsBySlot[slot] ?? []).map(item => item.trim()).filter(Boolean);
    if (!sourceItems.length) continue;
    const exposed = bedding ? (['bottom', 'legwear', 'footwear'].includes(slot) ? [] : sourceItems.filter(tag => !beddingHidesTag(tag))) : sourceItems;
    if (!exposed.length) {
      visibility.push({ slot, level: 'HIDDEN', reason: 'covered_by_bedding' });
      continue;
    }
    const rawItems = towelOnly ? exposed.filter(tag => !isConflictingTowelBottom(tag)) : exposed;
    if (!rawItems.length) {
      visibility.push({ slot, level: 'HIDDEN', reason: 'covered_by_towel' });
      continue;
    }

    const essential = requiredSlots.some(required => required === slot);
    if (essential && isRemovedRequiredSlot(slot, visibilityCues)) {
      visibility.push({ slot, level: 'HIDDEN', reason: 'removed_in_frame' });
      continue;
    }
    const inBedOrBath = input.bedOrBathPose ?? hasBedOrBathPose([...visibilityCues, ...motionCues]);
    if (isUndressed && slot === 'footwear' && !essential
      && inBedOrBath
      && !hasExplicitFrameFootwear(motionCues)) {
      visibility.push({ slot, level: 'HIDDEN', reason: 'undressed' });
      continue;
    }
    if (isUndressed && !['legwear', 'footwear', 'accessory'].includes(slot)) {
      visibility.push({ slot, level: 'HIDDEN', reason: 'undressed' });
      continue;
    }
    if (lowerBare && (slot === 'bottom' || slot === 'innerwear')) {
      visibility.push({ slot, level: 'HIDDEN', reason: 'lower_bare' });
      continue;
    }

    // 1) 部位级景别裁剪
    if (isClose && ['bottom', 'legwear', 'footwear', 'innerwear'].includes(slot)) {
      visibility.push({ slot, level: 'HIDDEN', reason: 'outside_close_frame' });
      continue;
    }
    if (isUpper && ['bottom', 'legwear', 'footwear'].includes(slot)) {
      visibility.push({ slot, level: 'HIDDEN', reason: 'outside_upper_frame' });
      continue;
    }
    if (isMid && slot === 'footwear' && !footFocus && !essential) {
      visibility.push({ slot, level: 'HIDDEN', reason: 'outside_mid_frame' });
      continue;
    }

    // 2) 分层遮挡与各槽特化编译
    if (slot === 'outer') {
      let items = outerCompiled.tags;
      if (isClose) {
        if (outerCompiled.placement === 'waist' || outerCompiled.placement === 'held') {
          visibility.push({ slot, level: 'HIDDEN', reason: 'outer_below_close_frame' });
          continue;
        }
        items = items.map(trimGarmentForCloseFraming).filter(Boolean);
      }
      if (!items.length) {
        visibility.push({ slot, level: 'HIDDEN', reason: 'outer_held_in_motion' });
        continue;
      }
      hasVisibleUpper = true;
      highPriorityTags.push(...items);
      visibility.push({
        slot,
        level: isClose ? 'PARTIAL' : 'FULL',
        reason: isClose ? 'close_trim_length' : outerCompiled.placement !== 'worn' ? `placement_${outerCompiled.placement}` : undefined,
        compiled: items.join(', '),
      });
      conditionTags.push(...compileSlotConditionTags('outer', rawItems.join(', '), wardrobe.slotConditions?.outer));
      continue;
    }

    if (slot === 'dress') {
      if (outerClosed && isClose) {
        const collar = compilePartialTopCollar(rawItems.join(', '));
        if (!collar) {
          visibility.push({ slot, level: 'HIDDEN', reason: 'occluded_by_closed_outer' });
        } else {
          hasVisibleUpper = true;
          highPriorityTags.push(collar);
          visibility.push({ slot, level: 'PARTIAL', reason: 'occluded_by_closed_outer', compiled: collar });
        }
        continue;
      }
      const items = isClose ? rawItems.map(trimGarmentForCloseFraming).filter(Boolean) : rawItems;
      hasVisibleUpper = true;
      highPriorityTags.push(...items);
      visibility.push({
        slot,
        level: isClose ? 'PARTIAL' : 'FULL',
        reason: isClose ? 'close_trim_length' : undefined,
        compiled: items.join(', '),
      });
      conditionTags.push(...compileSlotConditionTags('dress', rawItems.join(', '), wardrobe.slotConditions?.dress));
      continue;
    }

    if (slot === 'top') {
      if (outerClosed) {
        const collar = compilePartialTopCollar(rawItems.join(', '));
        if (!collar) {
          visibility.push({ slot, level: 'HIDDEN', reason: 'occluded_by_closed_outer' });
        } else {
          hasVisibleUpper = true;
          highPriorityTags.push(collar);
          visibility.push({ slot, level: 'PARTIAL', reason: 'occluded_by_closed_outer', compiled: collar });
        }
        continue;
      }
      hasVisibleUpper = true;
      highPriorityTags.push(...rawItems);
      visibility.push({ slot, level: 'FULL', compiled: rawItems.join(', ') });
      conditionTags.push(...compileSlotConditionTags('top', rawItems.join(', '), wardrobe.slotConditions?.top));
      continue;
    }

    if (slot === 'bottom') {
      // 长款闭合大衣在非全景下若为短裙会被完全遮盖；但半身/全身时裙摆可能露出，这里仅做保守提示不粗暴抹掉裤子
      const isShortSkirt = rawItems.every(t => /\b(?:mini ?skirt|short skirt)\b/i.test(t));
      if (outerLongClosed && isShortSkirt && isMid) {
        visibility.push({ slot, level: 'HIDDEN', reason: 'occluded_by_long_closed_outer' });
        continue;
      }
      const isPulledDown = motionCues.some(c => LOWER_DOWN_MOTION.test(c));
      const items = isPulledDown
        ? rawItems.map(t => t.replace(/\b(?:high[- ]waisted|tight[- ]fitted|tailored)\s+/gi, '').replace(/\s{2,}/g, ' ').trim()).filter(Boolean)
        : rawItems;
      highPriorityTags.push(...items);
      visibility.push({ slot, level: isPulledDown ? 'PARTIAL' : 'FULL', ...(isPulledDown && { reason: 'pulled_down_relax_waist' }), compiled: items.join(', ') });
      conditionTags.push(...compileSlotConditionTags('bottom', rawItems.join(', '), wardrobe.slotConditions?.bottom));
      continue;
    }

    if (slot === 'innerwear') {
      const items = isUpper ? filterUpperFrameInnerwear(rawItems) : rawItems;
      if (!items.length) {
        visibility.push({ slot, level: 'HIDDEN', reason: 'outside_upper_frame' });
        continue;
      }
      // 内衣为唯一主衣时同样保底。
      (highPriorityTags.length ? lowPriorityTags : highPriorityTags).push(...items);
      visibility.push({
        slot,
        level: items.length < rawItems.length ? 'PARTIAL' : 'FULL',
        ...(items.length < rawItems.length && { reason: 'drop_lower_innerwear_in_upper' }),
        compiled: items.join(', '),
      });
      continue;
    }

    if (slot === 'legwear') {
      const items = rawItems.filter(tag => !isOffFrameFootwear(tag, framing, footFocus, requiredSlots));
      const cropped = items.length !== rawItems.length;
      (essential ? highPriorityTags : lowPriorityTags).push(...items);
      visibility.push({ slot, level: !items.length ? 'HIDDEN' : cropped ? 'PARTIAL' : 'FULL',
        ...(cropped && { reason: 'outside_cowboy_frame' }), ...(items.length && { compiled: items.join(', ') }) });
      conditionTags.push(...compileSlotConditionTags('legwear', items.join(', '), wardrobe.slotConditions?.legwear));
      continue;
    }

    if (slot === 'footwear') {
      (essential ? highPriorityTags : lowPriorityTags).push(...rawItems);
      visibility.push({ slot, level: 'FULL', compiled: rawItems.join(', ') });
      conditionTags.push(...compileSlotConditionTags('footwear', rawItems.join(', '), wardrobe.slotConditions?.footwear));
      continue;
    }

    if (slot === 'accessory') {
      let items = rawItems;
      let reason: string | undefined;
      if (isClose || isUpper) {
        const filtered = items.filter(t => !LOWER_ONLY_ACCESSORY.test(tokenKey(t)));
        if (filtered.length !== items.length) reason = 'drop_lower_accessory';
        items = filtered;
      }
      if (backView) {
        const filtered = items.filter(t => !isFrontOnlyAccessory(t));
        if (filtered.length !== items.length) reason = reason ? `${reason}+back_view` : 'back_view_strip_front';
        items = filtered;
      }
      if (!items.length) {
        visibility.push({ slot, level: 'HIDDEN', reason: reason ?? 'filtered' });
      } else {
        const grouped = groupWeightedTags(items);
        const signature = grouped.find(isSignatureUniformAccessory);
        if (signature) highPriorityTags.push(signature);
        accessories.push(...grouped.filter(item => item !== signature));
        visibility.push({
          slot,
          level: items.length < rawItems.length ? 'PARTIAL' : 'FULL',
          reason,
          compiled: items.join(', '),
        });
      }
    }
  }

  const bottomOnly = !isUndressed && !lowerBare && !wardrobe.outer.trim() && !wardrobe.dress.trim() && !wardrobe.top.trim()
    && !UPPER_INNER_RE.test(tokenKey(wardrobe.innerwear))
    && (garmentItemsBySlot.bottom ?? []).some(tag => LOWER_GARMENT.test(tokenKey(tag)));
  if (bottomOnly) highPriorityTags.push('topless', ...(isUpper || isClose ? ['bare shoulders'] : []));
  const wearModifiers = compileWearModifiers(wear, hasVisibleUpper, highPriorityTags, motionCues);
  const primary = groupWeightedTags([...highPriorityTags, ...wearModifiers]);
  const allOrdered = [...primary, ...groupWeightedTags([...conditionTags, ...lowPriorityTags, ...accessories])];

  // 单角色服装软预算控制（防多人同框时服装词挤爆 NAI 512 T5 窗口）
  const tokenBudget = castCount >= 3 ? 28 : castCount === 2 ? 38 : 54;
  const finalTags: string[] = [];
  const budgetTrimmed: string[] = [];
  let usedTokens = 0;
  for (const tag of allOrdered) {
    const cost = estimateT5Tokens([tag]);
    // 核心高优先级槽（主衣+穿戴态）保底输出，仅在低优先级尾部配饰/鞋袜超出预算时裁剪
    if (finalTags.length >= primary.length && usedTokens + cost > tokenBudget) {
      budgetTrimmed.push(tag);
      continue;
    }
    finalTags.push(tag);
    usedTokens += cost;
  }

  return {
    tags: finalTags,
    accessories: groupWeightedTags(accessories).filter(tag => finalTags.includes(tag) && !primary.includes(tag)),
    budgetTrimmed,
    visibility,
    estimatedTokens: usedTokens,
  };
}

// ==================== 全通道静态服装冲突清洗（Motion / Scene / Base.nl / Actor.nl） ====================

const DYNAMIC_GARMENT_CUE = /\b(?:lift(?:s|ed|ing)?|pull(?:s|ed|ing)?|push(?:es|ed|ing)?|tug(?:s|ged|ging)?|grab(?:s|bed|bing)?|clutch(?:es|ed|ing)?|hold(?:s|ing)?|adjust(?:s|ed|ing)?|button(?:s|ed|ing)?|unbutton(?:s|ed|ing)?|zip(?:s|ped|ping)?|unzip(?:s|ped|ping)?|open(?:s|ed|ing)?|slip(?:s|ped|ping)?|slid(?:es?|ing)|drop(?:s|ped|ping)?|fall(?:s|ing)?|sway(?:s|ed|ing)?|flutter(?:s|ed|ing)?|billow(?:s|ed|ing)?|blow(?:s|ing)?|shift(?:s|ed|ing)?|remov(?:es?|ed|ing)|taking off|take off|putting on|put on|helping|iron(?:s|ed|ing)|fold(?:s|ed|ing)|hang(?:s|ing)|hand(?:s|ing)|pass(?:es|ing)|carry(?:ing)?|buy(?:ing)?|pick(?:ing)?|wrinkl(?:es?|ed)|rumpl(?:es?|ed)|dishevel(?:ed)?|torn|ripped|tattered|wet|damp|soaked|stained|muddy|dusty|tucked|untucked|rolled|bunched|hiked|raised|lowered|aside|hanging|draped|off[- ]shoulder|exposed|showing|revealing|visible|hem|collar|sleeves?|cuffs?|lapels?|pockets?|straps?|zipper|buttons?|waistband|seams?|under|over|through|into|from|on|around)\b/;

const STATIC_OUTER_NOUN = /\b(?:coat|trench coat|overcoat|jacket|blazer|cardigan|cloak|cape|parka|windbreaker|overshirt)\b/;
const STATIC_TOP_OR_DRESS_MOTION = /^(?:wearing )?(?:[\w'-]+ ){0,4}(?:shirt|t-?shirt|tee|blouse|sweater|hoodie|sweatshirt|tank top|camisole|turtleneck|polo shirt|jersey|dress|gown|sundress|cheongsam|qipao|kimono|robe|uniform|suit|coat|jacket|blazer|cardigan|cloak|parka|windbreaker)$/;
const STATIC_BOTTOM_MOTION = /^(?:wearing )?(?:[\w'-]+ ){0,4}(?:skirt|miniskirt|mini skirt|pants|jeans|shorts|trousers|slacks|leggings|culottes)$/;

const SCENE_GARMENT_WHITELIST = /\b(?:store|shop|boutique|rack|hanger|laundry|closet|wardrobe|pile of|folded|discarded|on floor|on bed|on chair|hanging on)\b/;

const NL_GARMENT_NOUNS = 'dress|gown|sundress|cheongsam|qipao|kimono|robe|coat|trench coat|overcoat|jacket|blazer|cardigan|hoodie|sweatshirt|sweater|turtleneck|shirt|t-shirt|tee|blouse|tank top|uniform|suit|skirt|miniskirt|mini skirt|pants|jeans|shorts|trousers|slacks|pajamas|swimsuit|bikini';

const NL_WEARING_CLAUSE = new RegExp(
  `,?\\s*(?:who is\\s+)?(?:wearing|dressed in|clad in)\\s+(?:an?\\s+|the\\s+|her\\s+|his\\s+)?((?:[a-z][a-z'-]*\\s+){0,4}(?:${NL_GARMENT_NOUNS}))(?:\\s+and\\s+(?:an?\\s+)?(?:[a-z][a-z'-]*\\s+){0,3}(?:${NL_GARMENT_NOUNS}))?`,
  'gi',
);

const NL_IN_COLOR_GARMENT = new RegExp(
  `\\s+in\\s+(?:an?\\s+)((?:(?:light|dark|pale|deep|bright|soft|pastel|navy|sky|dusty|forest|olive|heather|off-white|black|white|red|crimson|burgundy|blue|green|yellow|pink|purple|lavender|brown|camel|beige|khaki|gray|grey|orange|teal|plaid|striped|floral)\\s+)+(?:[a-z][a-z'-]*\\s+){0,2}(?:${NL_GARMENT_NOUNS}))\\b`,
  'gi',
);

function canonicalColorFamily(color: string): string {
  const c = color.toLowerCase().trim();
  if (!c) return '';
  if (/blue|navy|cyan|teal/.test(c)) return 'blue';
  if (/red|crimson|burgundy|wine|maroon/.test(c)) return 'red';
  if (/pink|coral|rose/.test(c)) return 'pink';
  if (/green|olive|emerald|jade/.test(c)) return 'green';
  if (/purple|lavender|violet|plum/.test(c)) return 'purple';
  if (/white|cream|ivory/.test(c)) return 'white';
  if (/black|charcoal/.test(c)) return 'black';
  if (/gray|grey/.test(c)) return 'gray';
  if (/brown|camel|beige|khaki|tan/.test(c)) return 'brown';
  if (/yellow|gold/.test(c)) return 'yellow';
  if (/orange/.test(c)) return 'orange';
  return c;
}

function garmentCategory(phrase: string): 'outer' | 'dress' | 'top' | 'bottom' | 'other' {
  const key = tokenKey(phrase);
  if (/\b(?:dress|gown|sundress|cheongsam|qipao|kimono|robe)\b/.test(key)) return 'dress';
  if (STATIC_OUTER_NOUN.test(key)) return 'outer';
  if (/\b(?:skirt|miniskirt|mini skirt|pants|jeans|shorts|trousers|slacks|leggings|culottes)\b/.test(key)) return 'bottom';
  if (/\b(?:shirt|t-?shirt|tee|blouse|sweater|hoodie|sweatshirt|tank top|camisole|turtleneck|polo|jersey|uniform|suit)\b/.test(key)) return 'top';
  return 'other';
}

function phraseMatchesAnyWardrobe(phrase: string, wardrobes: readonly WardrobeRecord[]): boolean {
  const pKey = tokenKey(phrase);
  const pColor = canonicalColorFamily(extractGarmentColor(pKey));
  const pCat = garmentCategory(pKey);
  for (const w of wardrobes) {
    const allText = [w.outer, w.dress, w.top, w.bottom, w.innerwear].map(tokenKey).filter(Boolean).join(', ');
    if (!allText) continue;
    if (allText.includes(pKey)) return true;
    const slotText = pCat === 'outer' ? w.outer
      : pCat === 'dress' ? w.dress
        : pCat === 'bottom' ? w.bottom
          : pCat === 'top' ? `${w.top} ${w.outer} ${w.dress}`
            : allText;
    if (!slotText.trim()) continue;
    const sKey = tokenKey(slotText);
    const sColor = canonicalColorFamily(extractGarmentColor(sKey));
    // 若颜色一致或提及方未带具体色词且同槽非空，视为顺应已锁服装而非冲突
    if (!pColor || !sColor || pColor === sColor) {
      // 再检查大类关键词是否有重叠（避免把锁定 blazer 与 hoodie 误判相同）
      const nounMatch = pKey.match(new RegExp(`\\b(${NL_GARMENT_NOUNS})\\b`));
      if (!nounMatch || sKey.includes(nounMatch[1])) return true;
    }
  }
  return false;
}

/**
 * 拦截 actor.motion 中无动作修饰的纯静态冲突外衣词（含 outer/dress/top/bottom）。
 */
export function isConflictingMotionGarment(
  key: string,
  wardrobe: WardrobeRecord | null,
  isPureInnerwear: (tag: string) => boolean,
  isPureLegwear: (tag: string) => boolean,
): boolean {
  if (!wardrobe) return false;
  if (DYNAMIC_GARMENT_CUE.test(key)) return false;
  if (isPureInnerwear(key) || isPureLegwear(key)) return false;
  const hasTopOrDress = Boolean(wardrobe.dress.trim() || wardrobe.top.trim() || wardrobe.outer.trim());
  const hasBottomOrDress = Boolean(wardrobe.dress.trim() || wardrobe.bottom.trim());
  const hasKnownBareUpper = !hasTopOrDress && LOWER_GARMENT.test(tokenKey(wardrobe.bottom)) && !UPPER_INNER_RE.test(tokenKey(wardrobe.innerwear));
  const looksStatic = ((hasTopOrDress || hasKnownBareUpper) && STATIC_TOP_OR_DRESS_MOTION.test(key))
    || (hasBottomOrDress && STATIC_BOTTOM_MOTION.test(key));
  if (!looksStatic) return false;
  // 若与本人已锁衣橱一致，原本已被 garments.has(key) 去重；这里仅放行同色同款一致的简称，拦截异色/异款冲突词
  return !phraseMatchesAnyWardrobe(key, [wardrobe]);
}

/**
 * 清洗 Base.scene 中误混入的单角色静态冲突衣服标签（保留店铺/衣架/散落衣物等合法环境词）。
 */
export function sanitizeSceneClothingConflicts(
  sceneTags: readonly string[],
  lockedWardrobes: readonly WardrobeRecord[],
  allCastLocked: boolean,
): { tags: string[]; removed: string[] } {
  if (!allCastLocked || !lockedWardrobes.length) {
    return { tags: [...sceneTags], removed: [] };
  }
  const kept: string[] = [];
  const removed: string[] = [];
  for (const tag of sceneTags) {
    const key = tokenKey(tag);
    if (
      !SCENE_GARMENT_WHITELIST.test(key)
      && !DYNAMIC_GARMENT_CUE.test(key)
      && (STATIC_TOP_OR_DRESS_MOTION.test(key) || STATIC_BOTTOM_MOTION.test(key))
      && !phraseMatchesAnyWardrobe(key, lockedWardrobes)
    ) {
      removed.push(tag);
      continue;
    }
    kept.push(tag);
  }
  return { tags: kept, removed };
}

/**
 * 清洗 Base.nl 或 actor.nl 中与已锁衣橱矛盾的静态穿戴从句（如 "in a crimson dress" / "wearing a red hoodie"）。
 * 仅删除确凿矛盾的穿戴修饰，保留其余动作、光影与构图句子自然流畅。
 */
export function sanitizeNlClothingConflicts(
  nl: string,
  lockedWardrobes: readonly WardrobeRecord[],
  enabled: boolean,
): { text: string; removed: string[] } {
  if (!enabled || !nl.trim() || !lockedWardrobes.length) {
    return { text: nl, removed: [] };
  }
  const removed: string[] = [];
  let text = nl;

  const replacer = (full: string, garmentPhrase: string): string => {
    const trimmedPhrase = garmentPhrase.trim();
    if (!trimmedPhrase || DYNAMIC_GARMENT_CUE.test(tokenKey(trimmedPhrase))) return full;
    if (phraseMatchesAnyWardrobe(trimmedPhrase, lockedWardrobes)) return full;
    removed.push(full.trim().replace(/^,\s*/, ''));
    return '';
  };

  text = text.replace(NL_WEARING_CLAUSE, replacer);
  text = text.replace(NL_IN_COLOR_GARMENT, replacer);

  if (removed.length) {
    text = text
      .replace(/\s+,/g, ',')
      .replace(/,\s*,/g, ',')
      .replace(/\s+([.!?])/g, '$1')
      .replace(/\s{2,}/g, ' ')
      .replace(/^,\s*/, '')
      .trim();
  }
  return { text, removed };
}

export function classifyAccessory(tag: string): 'wearable' | 'carried' | 'temporary_wearable' | 'unknown' {
  const key = tag.toLowerCase().replace(/[-_]/g, ' ');
  if (/\b(?:backpack|bag|handbag|purse|tote|briefcase|satchel|duffel|racket|racquet|umbrella|phone|smartphone|lunchbox|lunch box|water bottle|book|notebook|clipboard|camera|towel|luggage|suitcase)s?\b/.test(key)) return 'carried';
  if (/\b(?:luxury jewelry|ornate jewelry|tiara|flower crown)\b/.test(key)) return 'temporary_wearable';
  if (/\b(?:necktie|tie|belt|brooch|sash|name tag|scarf|choker|collar|apron|earrings?|necklace|bracelet|gloves?|hat|ribbon)\b/.test(key)) return 'wearable';
  return 'unknown';
}

export function persistentAccessories(raw: string, dailyPatch = false) {
  return raw.split(/[,，;；\n]+/).map(t => t.trim()).filter(tag => {
    const kind = classifyAccessory(tag);
    return tag && kind !== 'carried' && !(dailyPatch && kind === 'temporary_wearable');
  }).join(', ');
}
