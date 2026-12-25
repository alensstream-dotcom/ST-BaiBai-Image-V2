import { getContext, isAiStoryMessage, type STMessage } from '@/st/context';
import {
  FORBIDDEN_SUBTAG,
  imageTagKind,
  parseImageTagContent,
  parseImageTags,
} from '@/st/imageTagRegex';

/**
 * 角色当前衣着与动态状态库（Per-Floor Wardrobe State + 旧图兜底）。
 *
 * 与永久外貌库（charTags.ts）严格解耦、同款按楼存档架构：
 * 1. 每楼生成结束后，把模型返回的楼末穿着快照存入该消息 `extra[BBI_WARDROBE_EXTRA_KEY]`，
 *    天然跟随 SillyTavern 的 swipe 滑楼、删楼、重生成与分支回溯，不污染永久外貌库，
 *    也不受全局 `[locked]` 外貌锁定限制；
 * 2. 支持在「角色管理」页手动查看/编辑/清空本聊天某角色的当前穿着（存于 chatMetadata）；
 * 3. 下一楼直接按楼重放拿到上一楼末尾的衣着与状态表（哪怕中间隔了 10 楼纯对话无图，
 *    脱鞋、换睡衣、淋湿等状态依然 100% 精确）；
 * 4. 仅当旧聊天尚无楼末存档时，自动降级从历史 `<bbi_image>` 扫描补齐。
 */

export const BBI_WARDROBE_EXTRA_KEY = 'bbiWardrobeState';
export const WARDROBE_META_OVERRIDE_KEY = 'baibai_image_wardrobe_overrides';

export interface WardrobeFloorDelta {
  v: 1;
  swipe: number;
  /** 角色名 -> 该楼末尾的完整衣着与动态状态英文描述（空串表示手动清空）。 */
  entries: Record<string, string>;
}

export interface ActiveWardrobeEntry {
  name: string;
  outfit: string;
  /** 来源楼号（-1 表示手动覆盖）。 */
  floor: number;
  source: 'floor' | 'manual' | 'image-fallback';
}

export type GarmentLayer = 'dress' | 'top' | 'bottom' | 'outer' | 'legwear' | 'footwear' | 'accessory';

interface LayerRecord {
  tags: string[];
  floor: number;
}

export interface CharacterWardrobeSnapshot {
  name: string;
  lastFloor: number;
  isMale: boolean;
  /** 男角稳定外观线索（不入永久库，跨楼保持发型与伤疤）。 */
  maleTraits: string[];
  layers: Partial<Record<GarmentLayer, LayerRecord>>;
}

const MAX_FALLBACK_AI_FLOORS = 12;
const MAX_CHARACTERS = 16;

function sanitizeWardrobeText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().replace(/[\r\n]+/g, ' ').slice(0, 320);
  if (!cleaned || FORBIDDEN_SUBTAG.test(cleaned)) return '';
  return cleaned;
}

/** 构造存入 message.extra[BBI_WARDROBE_EXTRA_KEY] 的楼层快照；无有效条目返回 null（清理旧键）。 */
export function makeWardrobeFloorDelta(
  rawEntries: Record<string, string> | undefined | null,
  swipe: number,
): WardrobeFloorDelta | null {
  if (!rawEntries || typeof rawEntries !== 'object') return null;
  const entries: Record<string, string> = {};
  let count = 0;
  for (const [k, v] of Object.entries(rawEntries)) {
    const name = k.trim();
    const text = sanitizeWardrobeText(v);
    if (!name || !text) continue;
    entries[name] = text;
    count += 1;
    if (count >= 32) break;
  }
  if (!count) return null;
  return {
    v: 1,
    swipe: Number.isInteger(swipe) && swipe >= 0 ? swipe : 0,
    entries,
  };
}

/** 从单条消息读取当前生效 swipe 对应的楼末衣着增量。 */
export function readWardrobeFloorDelta(message: STMessage | undefined): WardrobeFloorDelta | null {
  const raw = message?.extra?.[BBI_WARDROBE_EXTRA_KEY];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (obj.v !== 1 || !obj.entries || typeof obj.entries !== 'object' || Array.isArray(obj.entries)) {
    return null;
  }
  const activeSwipe = typeof message?.swipe_id === 'number' ? message.swipe_id : 0;
  const storedSwipe = typeof obj.swipe === 'number' ? obj.swipe : 0;
  if (storedSwipe !== activeSwipe) return null;
  const entries: Record<string, string> = {};
  let count = 0;
  for (const [k, v] of Object.entries(obj.entries as Record<string, unknown>)) {
    const name = k.trim();
    const text = sanitizeWardrobeText(v);
    if (!name || !text) continue;
    entries[name] = text;
    count += 1;
  }
  if (!count) return null;
  return { v: 1, swipe: storedSwipe, entries };
}

/** 从 chatMetadata 读取手动衣着覆盖表。 */
export function readManualWardrobeOverrides(
  chatMetadata: Record<string, unknown> | undefined | null,
): Record<string, string> {
  const raw = chatMetadata?.[WARDROBE_META_OVERRIDE_KEY];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const name = k.trim();
    const text = sanitizeWardrobeText(v);
    if (name && text) out[name] = text;
  }
  return out;
}

/** 在当前聊天设置/覆盖某角色的当前穿着（UI 手动编辑用）。 */
export function setManualWardrobeOverride(name: string, outfit: string): boolean {
  const ctx = getContext();
  if (!ctx?.chatMetadata) return false;
  const key = name.trim();
  const val = sanitizeWardrobeText(outfit);
  if (!key || !val) return false;
  const current = readManualWardrobeOverrides(ctx.chatMetadata);
  current[key] = val;
  ctx.chatMetadata[WARDROBE_META_OVERRIDE_KEY] = current;
  ctx.saveMetadataDebounced?.();
  return true;
}

/** 移除某角色的手动穿着覆盖。 */
export function removeManualWardrobeOverride(name: string): boolean {
  const ctx = getContext();
  if (!ctx?.chatMetadata) return false;
  const key = name.trim();
  const current = readManualWardrobeOverrides(ctx.chatMetadata);
  if (!(key in current)) return false;
  delete current[key];
  ctx.chatMetadata[WARDROBE_META_OVERRIDE_KEY] = current;
  ctx.saveMetadataDebounced?.();
  return true;
}

/* ============ 旧聊天降级兜底：从历史 <bbi_image> 提取衣物分层 ============ */

const RE_COUNT_OR_SEX = /^(?:\d*\s*)?(?:girl|girls|boy|boys|female|male|woman|man|solo)$/i;
const RE_HAIR_OR_EYE = /\b(?:hair|bangs|sidelocks|ponytail|twintails|braid|braids|hair bun|double bun|bob cut|hime cut|updo|ahoge|eyes|pupils|eyelashes|eyebrows|heterochromia|closed eyes|one eye closed|half-closed eyes)\b/i;
const RE_BODY_OR_SKIN = /\b(?:skin|complexion|tan|tanned|pale|freckles|mole|fang|breasts|chest|waist|hips|thighs|slim|petite|curvy|toned|tall|muscular|slender)\b/i;
const RE_MALE_STABLE_TRAIT = /\b(?:short .*hair|long .*hair|medium .*hair|messy .*hair|black hair|brown hair|blonde hair|white hair|grey hair|silver hair|red hair|blue hair|forehead scar|scar on|facial scar|beard|mustache|stubble)\b/i;

const RE_ACTION_OR_POSE = /^(?:source#|target#|mutual#)|\b(?:standing|sitting|lying|kneeling|crouching|leaning|walking|running|jumping|falling|looking|gazing|staring|smiling|smile|grin|laughing|frown|pout|blush|embarrassed|surprised|crying|tears|angry|serious|sad|worried|scared|smug|expressionless|trembling|shivering|sweat|nervous|awkward|shy|gentle|happy|annoyed|tense|stiff|relieved|curious|holding|grabbing|pulling|pushing|reaching|pointing|hugging|carrying|piggyback|straddling|groping|biting|licking|kissing|kicking|smoking|waving|shushing|adjusting|supporting|pinned|arm around|hand on|hands on|hands up|hands behind|hands clasped|interlocked fingers|head bowed|head tilt|open mouth|clenched teeth|tongue out|red around eyes|forearm|reaching in|walking away)\b/i;

const RE_DRESS = /\b(?:dress|sundress|minidress|gown|cheongsam|qipao|hanfu|ruqun|kimono|yukata|jumpsuit|romper|overall|overalls|swimsuit|bikini|one-piece|bodysuit|leotard|nightgown|babydoll|robe|bathrobe|uniform|sailor uniform|maid outfit|police uniform|nurse uniform|hospital gown|wedding dress)\b/i;
const RE_OUTER = /\b(?:jacket|coat|trench coat|overcoat|blazer|cardigan|hoodie|parka|windbreaker|cape|capelet|cloak|shawl|haori|bolero|sweater vest|vest|waistcoat|poncho|fur coat|leather jacket|denim jacket)\b/i;
const RE_TOP = /\b(?:shirt|blouse|t-shirt|tee|sweater|knit|pullover|turtleneck|camisole|tank top|crop top|tube top|polo|jersey|corset|bustier|bra|bikini top|sailor collar|collared shirt|undershirt|top)\b/i;
const RE_BOTTOM = /\b(?:skirt|miniskirt|pleated skirt|pencil skirt|long skirt|pants|trousers|jeans|denim|shorts|short shorts|hotpants|leggings|sweatpants|joggers|culottes|hakama|panties|underwear|bikini bottom|bloomers|gym shorts)\b/i;
const RE_LEGWEAR = /\b(?:pantyhose|tights|stockings|thighhighs|kneehighs|socks|ankle socks|loose socks|fishnets|garter|bare legs|barefoot)\b/i;
const RE_FOOTWEAR = /\b(?:shoes|loafers|sneakers|boots|heels|high heels|pumps|sandals|slippers|mary janes|flats|oxfords|no shoes|barefoot)\b/i;
const RE_ACCESSORY = /\b(?:necktie|tie|bowtie|ribbon|scarf|choker|collar|belt|sash|apron|gloves|fingerless gloves|hat|cap|beret|bucket hat|beanie|hood|mask|surgical mask|glasses|eyewear|sunglasses|handbag|shoulder bag|backpack|bag|tote bag|scrunchie|hairpin|hairclip|earrings|necklace|pendant|bracelet|watch|veil|earmuffs|muffler)\b/i;
const RE_GARMENT_MODIFIER = /\b(?:sleeves|sleeveless|short sleeves|long sleeves|puffy sleeves|rolled-up sleeves|collared|v-neck|square neckline|off shoulder|halterneck|high collar|pleated|plaid|striped|floral print|lace|ruffled|frilled|sheer|see-through|shiny|opaque|knitted|denim|leather|silk|satin|velvet|wool|open|unbuttoned|buttoned|unzipped|wet|damp|torn|ripped|loose|fitted|cropped|high-waisted|knee-length|ankle-length)\b/i;

function classifyToken(token: string): GarmentLayer | 'modifier' | null {
  const t = token.trim();
  if (!t || t.length > 64) return null;
  if (RE_COUNT_OR_SEX.test(t) || RE_ACTION_OR_POSE.test(t)) return null;
  if (RE_FOOTWEAR.test(t)) return 'footwear';
  if (RE_LEGWEAR.test(t)) return 'legwear';
  if (RE_DRESS.test(t)) return 'dress';
  if (RE_OUTER.test(t)) return 'outer';
  if (RE_BOTTOM.test(t)) return 'bottom';
  if (RE_TOP.test(t)) return 'top';
  if (RE_ACCESSORY.test(t)) return 'accessory';
  if (RE_HAIR_OR_EYE.test(t) || RE_BODY_OR_SKIN.test(t)) return null;
  if (RE_GARMENT_MODIFIER.test(t)) return 'modifier';
  return null;
}

function dedupe(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const key = item.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

function extractFrameLayers(tag: string): {
  isMale: boolean;
  maleTraits: string[];
  layers: Partial<Record<GarmentLayer, string[]>>;
} {
  const tokens = tag.split(',').map(s => s.trim()).filter(Boolean);
  let isMale = false;
  const maleTraits: string[] = [];
  const layers: Partial<Record<GarmentLayer, string[]>> = {};
  let lastGarmentLayer: GarmentLayer | null = null;

  for (const raw of tokens) {
    if (/^(?:\d*\s*)?(?:boy|boys|male|man)$/i.test(raw)) {
      isMale = true;
      continue;
    }
    if (RE_MALE_STABLE_TRAIT.test(raw)) {
      maleTraits.push(raw);
    }
    const kind = classifyToken(raw);
    if (!kind) {
      lastGarmentLayer = null;
      continue;
    }
    if (kind === 'modifier') {
      if (lastGarmentLayer && lastGarmentLayer !== 'accessory') {
        (layers[lastGarmentLayer] ??= []).push(raw);
      }
      continue;
    }
    (layers[kind] ??= []).push(raw);
    lastGarmentLayer = kind;
  }

  for (const key of Object.keys(layers) as GarmentLayer[]) {
    layers[key] = dedupe(layers[key]!);
  }
  return { isMale, maleTraits: dedupe(maleTraits), layers };
}

export function extractRecentWardrobes(
  chat: readonly STMessage[],
  targetFloor: number,
  maxScanAiFloors = MAX_FALLBACK_AI_FLOORS,
): CharacterWardrobeSnapshot[] {
  const aiFloors: number[] = [];
  for (let floor = 0; floor < targetFloor && floor < chat.length; floor += 1) {
    if (isAiStoryMessage(chat[floor])) aiFloors.push(floor);
  }
  const scanFloors = aiFloors.slice(-Math.max(1, maxScanAiFloors));
  const byName = new Map<string, CharacterWardrobeSnapshot>();

  for (const floor of scanFloors) {
    const mes = chat[floor]?.mes ?? '';
    const rawTags = parseImageTags(mes);
    if (!rawTags.length) continue;

    for (const rawTag of rawTags) {
      const content = parseImageTagContent(rawTag);
      if (imageTagKind(content) === 'comic' || !content.characters.length) continue;

      for (const ch of content.characters) {
        const name = ch.name.trim();
        if (!name) continue;
        const parsed = extractFrameLayers(ch.tag);
        const hasGarment = Object.keys(parsed.layers).length > 0;
        const hasMaleInfo = parsed.isMale && parsed.maleTraits.length > 0;
        if (!hasGarment && !hasMaleInfo) continue;

        let snap = byName.get(name);
        if (!snap) {
          snap = {
            name,
            lastFloor: floor,
            isMale: parsed.isMale,
            maleTraits: [],
            layers: {},
          };
          byName.set(name, snap);
        }
        snap.lastFloor = floor;
        if (parsed.isMale) snap.isMale = true;
        if (parsed.isMale && parsed.maleTraits.length) {
          snap.maleTraits = dedupe([...snap.maleTraits, ...parsed.maleTraits]).slice(0, 4);
        }

        if (parsed.layers.dress?.length && !parsed.layers.top?.length && !parsed.layers.bottom?.length) {
          const isUmbrellaUniform = parsed.layers.dress.every(t => /\buniform\b/i.test(t));
          if (!isUmbrellaUniform) {
            delete snap.layers.top;
            delete snap.layers.bottom;
          }
        }
        if ((parsed.layers.top?.length || parsed.layers.bottom?.length) && !parsed.layers.dress?.length) {
          const hasConcretePiece = [...(parsed.layers.top ?? []), ...(parsed.layers.bottom ?? [])].some(
            t => !/\bsleeves?$/i.test(t),
          );
          if (hasConcretePiece && snap.layers.dress) {
            const oldDressIsUniform = snap.layers.dress.tags.every(t => /\buniform\b/i.test(t));
            if (!oldDressIsUniform) delete snap.layers.dress;
          }
        }

        for (const layer of Object.keys(parsed.layers) as GarmentLayer[]) {
          const tags = parsed.layers[layer];
          if (!tags?.length) continue;
          if ((layer === 'top' || layer === 'outer') && tags.every(t => /\bsleeves?$/i.test(t)) && snap.layers[layer]) {
            continue;
          }
          snap.layers[layer] = { tags, floor };
        }
      }
    }
  }

  return [...byName.values()]
    .sort((a, b) => b.lastFloor - a.lastFloor)
    .slice(0, MAX_CHARACTERS);
}

const LAYER_ORDER: GarmentLayer[] = ['outer', 'dress', 'top', 'bottom', 'legwear', 'footwear', 'accessory'];

function formatFallbackSnapshot(snap: CharacterWardrobeSnapshot): string {
  const recentTags: string[] = [];
  const olderByFloor = new Map<number, string[]>();
  for (const layer of LAYER_ORDER) {
    const rec = snap.layers[layer];
    if (!rec?.tags.length) continue;
    if (rec.floor === snap.lastFloor) recentTags.push(...rec.tags);
    else {
      const list = olderByFloor.get(rec.floor) ?? [];
      list.push(...rec.tags);
      olderByFloor.set(rec.floor, list);
    }
  }
  const parts: string[] = [];
  if (snap.isMale && snap.maleTraits.length) {
    parts.push(`[男角稳定特征] ${snap.maleTraits.join(', ')}`);
  }
  if (recentTags.length) parts.push(dedupe(recentTags).join(', '));
  for (const f of [...olderByFloor.keys()].sort((a, b) => b - a)) {
    const tags = dedupe(olderByFloor.get(f)!);
    if (tags.length) parts.push(`[第${f}楼未拍到部位延续] ${tags.join(', ')}`);
  }
  return parts.join(' ｜ ');
}

/**
 * 重放 targetFloor 之前的按楼衣着状态：
 * 1. 按楼顺序重放 `extra[BBI_WARDROBE_EXTRA_KEY]`（精确记录零图楼/特写楼的楼末穿脱与换装）；
 * 2. 叠加 chatMetadata 中的手动覆盖；
 * 3. 对尚无楼末存档的角色（旧聊天），自动用历史 `<bbi_image>` 提取兜底。
 */
export function wardrobeStateBeforeFloor(
  chat: readonly STMessage[],
  targetFloor: number,
  chatMetadata?: Record<string, unknown> | null,
): ActiveWardrobeEntry[] {
  const byName = new Map<string, ActiveWardrobeEntry>();
  const upper = Math.min(targetFloor, chat.length);

  for (let floor = 0; floor < upper; floor += 1) {
    const delta = readWardrobeFloorDelta(chat[floor]);
    if (!delta) continue;
    for (const [name, outfit] of Object.entries(delta.entries)) {
      byName.set(name, { name, outfit, floor, source: 'floor' });
    }
  }

  // Fallback for legacy chats or characters without explicit floor-end wardrobe delta yet
  const fallbackSnaps = extractRecentWardrobes(chat, targetFloor);
  for (const snap of fallbackSnaps) {
    if (byName.has(snap.name)) continue;
    const text = formatFallbackSnapshot(snap);
    if (text) {
      byName.set(snap.name, {
        name: snap.name,
        outfit: text,
        floor: snap.lastFloor,
        source: 'image-fallback',
      });
    }
  }

  // Manual overrides from Characters UI always win
  const overrides = readManualWardrobeOverrides(chatMetadata);
  for (const [name, outfit] of Object.entries(overrides)) {
    byName.set(name, { name, outfit, floor: -1, source: 'manual' });
  }

  return [...byName.values()]
    .sort((a, b) => {
      if (a.source === 'manual' && b.source !== 'manual') return -1;
      if (b.source === 'manual' && a.source !== 'manual') return 1;
      return b.floor - a.floor;
    })
    .slice(0, MAX_CHARACTERS);
}

/** 获取当前聊天的最新角色衣着列表（供角色管理页展示与编辑）。 */
export function currentChatWardrobeEntries(): ActiveWardrobeEntry[] {
  const ctx = getContext();
  if (!ctx?.chat?.length) return [];
  return wardrobeStateBeforeFloor(ctx.chat, ctx.chat.length, ctx.chatMetadata);
}

/**
 * 格式化给写词模型看的【角色当前衣着与状态库】区块；无记录时返回空串。
 */
export function buildRecentWardrobeBlock(
  chat: readonly STMessage[],
  targetFloor: number,
  chatMetadata?: Record<string, unknown> | null,
): string {
  const entries = wardrobeStateBeforeFloor(chat, targetFloor, chatMetadata);
  if (!entries.length) return '';

  const lines: string[] = [
    '【角色当前衣着与状态库】[floor-persisted wardrobe ledger before this floor; NOT permanent profile]',
    '用法：',
    '1. 同一连续剧情/同一天内（换房间、短时过场、中间无图或脸部特写）：必须逐字沿用下方精确英文穿搭与状态，不得随意换款或吞掉裙裤袜鞋；本楼中途发生脱衣/换装/湿破从对应 P 起更新。',
    '2. 跨日或明显换场不兼容（如前晚裸睡/睡衣/浴袍/泳衣/湿透，而本楼已到次日出门、上班、上学、见客或公共场合，且正文未写“仍穿昨晚那件/没换衣服”）：严禁把裸身、睡衣、浴袍、泳衣或湿透旧衣带入新场合，必须按本楼时代、角色身份与新场合自动换上一套合理完整的服装！',
    '3. 回忆/梦境/旧照按当时衣着画，绝不覆盖现时衣着；本楼结束后请在 JSON 顶层 `"wardrobe"` 中更新本楼新出场或楼末穿着/状态发生变化的每位角色最新穿着（供下一楼直接继承）。',
  ];

  for (const item of entries) {
    const tag =
      item.source === 'manual'
        ? '手动设定'
        : item.source === 'floor'
          ? `第${item.floor}楼楼末`
          : `第${item.floor}楼旧图延续`;
    lines.push(`- ${item.name}（${tag}）：${item.outfit}`);
  }

  return lines.join('\n');
}
