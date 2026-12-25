import { isAiStoryMessage, type STMessage } from '@/st/context';
import { imageTagKind, parseImageTagContent, parseImageTags } from '@/st/imageTagRegex';

/**
 * 跨楼服装视觉指纹自动追踪器（Wardrobe Ledger）。
 *
 * 解决柏宝绘长期痛点：角色永久外貌库只存头发/瞳色/身材，不存当前穿搭。
 * 当连续几楼都是纯对话（无图）或脸部/半身特写时，仅靠最近 2～4 楼上下文，
 * AI 看不到更早全身图里的裙子/裤子/丝袜/鞋子，只能现场重编导致服装漂移。
 *
 * 本模块纯静态扫描目标楼之前的历史 `<bbi_image>`，按人物 × 服装分层提取最近一次
 * 确认的英文穿搭指纹（外加男角稳定发型/伤疤特征），拼成简短的【近期已穿衣着参考】
 * 注入给写词模型。绝不写回角色永久库，也不覆盖正文已明确发生的换装/脱衣。
 */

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

const MAX_SCAN_AI_FLOORS = 12;
const MAX_CHARACTERS = 8;

const RE_COUNT_OR_SEX = /^(?:\d*\s*)?(?:girl|girls|boy|boys|female|male|woman|man|solo)$/i;
const RE_HAIR_OR_EYE = /\b(?:hair|bangs|sidelocks|ponytail|twintails|braid|braids|hair bun|double bun|bob cut|hime cut|updo|ahoge|eyes|pupils|eyelashes|eyebrows|heterochromia|closed eyes|one eye closed|half-closed eyes)\b/i;
const RE_BODY_OR_SKIN = /\b(?:skin|complexion|tan|tanned|pale|freckles|mole|fang|breasts|chest|waist|hips|thighs|slim|petite|curvy|toned|tall|muscular|slender)\b/i;
const RE_MALE_STABLE_TRAIT = /\b(?:short .*hair|long .*hair|medium .*hair|messy .*hair|black hair|brown hair|blonde hair|white hair|grey hair|silver hair|red hair|blue hair|forehead scar|scar on|facial scar|beard|mustache|stubble)\b/i;

const RE_ACTION_OR_POSE = /^(?:source#|target#|mutual#)|\b(?:standing|sitting|lying|kneeling|crouching|leaning|walking|running|jumping|falling|looking|gazing|staring|smiling|smile|grin|laughing|frown|pout|blush|embarrassed|surprised|crying|tears|angry|serious|sad|worried|scared|smug|expressionless|trembling|shivering|sweat|nervous|awkward|shy|gentle|happy|annoyed|tense|stiff|relieved|curious|holding|grabbing|pulling|pushing|reaching|pointing|hugging|carrying|piggyback|straddling|groping|biting|licking|kissing|kicking|smoking|waving|shushing|adjusting|supporting|pinned|arm around|hand on|hands on|hands up|hands behind|hands clasped|interlocked fingers|head bowed|head tilt|open mouth|clenched teeth|tongue out|red around eyes|forearm|reaching in|walking away)\b/i;

const RE_DRESS = /\b(?:dress|sundress|minidress|gown|cheongsam|qipao|hanfu|ruqun|kimono|yukata|jumpsuit|romper|overall|overalls|swimsuit|bikini|one-piece|bodysuit|leotard|nightgown|babydoll|robe|bathrobe|yukata|uniform|sailor uniform|maid outfit|police uniform|nurse uniform|hospital gown|wedding dress)\b/i;
const RE_OUTER = /\b(?:jacket|coat|trench coat|overcoat|blazer|cardigan|hoodie|parka|windbreaker|cape|capelet|cloak|shawl|haori|bolero|sweater vest|vest|waistcoat|poncho|fur coat|leather jacket|denim jacket)\b/i;
const RE_TOP = /\b(?:shirt|blouse|t-shirt|tee|sweater|knit|pullover|turtleneck|camisole|tank top|crop top|tube top|hoodie|polo|jersey|corset|bustier|bra|bikini top|sailor collar|collared shirt|undershirt|top)\b/i;
const RE_BOTTOM = /\b(?:skirt|miniskirt|pleated skirt|pencil skirt|long skirt|pants|trousers|jeans|denim|shorts|short shorts|hotpants|leggings|sweatpants|joggers|culottes|hakama|panties|underwear|bikini bottom|bloomers|gym shorts)\b/i;
const RE_LEGWEAR = /\b(?:pantyhose|tights|stockings|thighhighs|kneehighs|socks|ankle socks|loose socks|fishnets|garter|bare legs|barefoot)\b/i;
const RE_FOOTWEAR = /\b(?:shoes|loafers|sneakers|boots|heels|high heels|pumps|sandals|slippers|mary janes|flats|oxfords|no shoes|barefoot)\b/i;
const RE_ACCESSORY = /\b(?:necktie|tie|bowtie|ribbon|scarf|choker|collar|belt|sash|apron|gloves|fingerless gloves|hat|cap|beret|bucket hat|beanie|hood|mask|surgical mask|glasses|eyewear|sunglasses|handbag|shoulder bag|backpack|bag|tote bag|scrunchie|hairpin|hairclip|earrings|necklace|pendant|bracelet|watch|veil|earmuffs|muffler)\b/i;

// Pure garment-attribute modifiers that attach to the preceding garment layer
const RE_GARMENT_MODIFIER = /\b(?:sleeves|sleeveless|short sleeves|long sleeves|puffy sleeves|rolled-up sleeves|collared|v-neck|square neckline|off shoulder|halterneck|high collar|pleated|plaid|striped|floral print|lace|ruffled|frilled|sheer|see-through|shiny|opaque|knitted|denim|leather|silk|satin|velvet|wool|open|unbuttoned|buttoned|unzipped|wet|damp|torn|ripped|loose|fitted|cropped|high-waisted|knee-length|ankle-length)\b/i;

function classifyToken(token: string): GarmentLayer | 'modifier' | null {
  const t = token.trim();
  if (!t || t.length > 64) return null;
  if (RE_COUNT_OR_SEX.test(t) || RE_ACTION_OR_POSE.test(t)) return null;
  // Skip pure body/skin/hair/eye unless it is a clear garment/accessory (e.g. hairband/hairpin/eyewear)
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

  // Dedupe each layer
  for (const key of Object.keys(layers) as GarmentLayer[]) {
    layers[key] = dedupe(layers[key]!);
  }
  return { isMale, maleTraits: dedupe(maleTraits), layers };
}

/**
 * 从 targetFloor 之前的历史 AI 楼层提取各角色最近穿搭快照。
 * 按时间由旧到新回放：
 * - 新出现的同层穿搭覆盖旧同层；
 * - 换上连衣裙（dress）时清空旧 top/bottom，反之换上新的 top 或 bottom 时清空旧 dress；
 * - 脸部/半身特写不会抹掉更早全身图里的下装、袜子与鞋履，并保留来源楼层号供模型对时。
 */
export function extractRecentWardrobes(
  chat: readonly STMessage[],
  targetFloor: number,
  maxScanAiFloors = MAX_SCAN_AI_FLOORS,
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

        // Dress vs separates mutual exclusion when a genuine outfit layer appears
        if (parsed.layers.dress?.length && !parsed.layers.top?.length && !parsed.layers.bottom?.length) {
          // Only drop old top/bottom if the dress isn't just a generic umbrella like "school uniform"
          const isUmbrellaUniform = parsed.layers.dress.every(t => /\buniform\b/i.test(t));
          if (!isUmbrellaUniform) {
            delete snap.layers.top;
            delete snap.layers.bottom;
          }
        }
        if ((parsed.layers.top?.length || parsed.layers.bottom?.length) && !parsed.layers.dress?.length) {
          // Only drop old dress if this is not a pure collar/sleeve fragment from a close-up
          const hasConcretePiece = [...(parsed.layers.top ?? []), ...(parsed.layers.bottom ?? [])].some(
            t => !/\bsleeve\b/i.test(t),
          );
          if (hasConcretePiece && snap.layers.dress) {
            const oldDressIsUniform = snap.layers.dress.tags.every(t => /\buniform\b/i.test(t));
            if (!oldDressIsUniform) delete snap.layers.dress;
          }
        }

        for (const layer of Object.keys(parsed.layers) as GarmentLayer[]) {
          const tags = parsed.layers[layer];
          if (!tags?.length) continue;
          // Pure sleeve fragment in a hand close-up shouldn't erase full top/outer details
          if ((layer === 'top' || layer === 'outer') && tags.every(t => /\bsleeve\b/i.test(t)) && snap.layers[layer]) {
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

/**
 * 格式化给写词模型看的【近期已穿衣着参考】区块；无历史穿搭数据时返回空串。
 */
export function buildRecentWardrobeBlock(
  chat: readonly STMessage[],
  targetFloor: number,
  maxScanAiFloors = MAX_SCAN_AI_FLOORS,
): string {
  const snaps = extractRecentWardrobes(chat, targetFloor, maxScanAiFloors);
  if (!snaps.length) return '';

  const lines: string[] = [
    '【近期已穿衣着参考】[plugin-extracted from recent <bbi_image> history; continuity reference ONLY]',
    '用法：以下为插件自动从近期前楼插图提取的各角色最近可见穿搭指纹（附来源楼层）。同一连续剧情且未换装时请直接原词沿用对应部位（防止因中间无图或特写导致衣物漂移）；若前文或目标正文已发生脱衣、换装、转交或跨日换场，以正文最新状态为准，严禁越过脱换事件捞回旧衣物。',
  ];

  for (const snap of snaps) {
    const recentTags: string[] = [];
    const olderByFloor = new Map<number, string[]>();

    for (const layer of LAYER_ORDER) {
      const rec = snap.layers[layer];
      if (!rec?.tags.length) continue;
      if (rec.floor === snap.lastFloor) {
        recentTags.push(...rec.tags);
      } else {
        const list = olderByFloor.get(rec.floor) ?? [];
        list.push(...rec.tags);
        olderByFloor.set(rec.floor, list);
      }
    }

    const segments: string[] = [];
    if (recentTags.length) segments.push(dedupe(recentTags).join(', '));
    const olderFloors = [...olderByFloor.keys()].sort((a, b) => b - a);
    for (const f of olderFloors) {
      const tags = dedupe(olderByFloor.get(f)!);
      if (tags.length) segments.push(`[第${f}楼未拍到部位延续] ${tags.join(', ')}`);
    }

    const head = snap.isMale && snap.maleTraits.length
      ? `${snap.name}（男角稳定特征：${snap.maleTraits.join(', ')}；最近可见第${snap.lastFloor}楼）`
      : `${snap.name}（最近可见第${snap.lastFloor}楼）`;
    if (segments.length) {
      lines.push(`- ${head}：${segments.join(' ｜ ')}`);
    } else if (snap.isMale && snap.maleTraits.length) {
      lines.push(`- ${head}`);
    }
  }

  return lines.length > 2 ? lines.join('\n') : '';
}
