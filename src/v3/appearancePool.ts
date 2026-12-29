import { tokenKey } from '@/autoTag/visibilityMask';
import type { BodyRecord, IdentityRecord, WorldRecord } from './types';

export interface AppearanceTrait {
  readonly tag: string;
  readonly zh: string;
  readonly keys: readonly string[];
}

export interface HairStyleTrait extends AppearanceTrait {
  readonly length: 'short' | 'medium' | 'long';
}

export interface PupilStyleTrait extends AppearanceTrait {
  readonly tier: 'realistic' | 'anime';
}

export const HAIR_COLORS_MODERN: readonly AppearanceTrait[] = [
  { tag: 'jet black hair', zh: '乌黑', keys: ['jet black', 'black'] },
  { tag: 'soft charcoal black hair', zh: '柔炭黑', keys: ['charcoal black', 'charcoal'] },
  { tag: 'espresso brown hair', zh: '浓咖啡棕', keys: ['espresso brown', 'espresso'] },
  { tag: 'dark brown hair', zh: '深棕', keys: ['dark brown'] },
  { tag: 'chestnut brown hair', zh: '栗棕', keys: ['chestnut brown', 'chestnut'] },
  { tag: 'caramel brown hair', zh: '焦糖棕', keys: ['caramel brown', 'caramel'] },
  { tag: 'honey brown hair', zh: '蜂蜜棕', keys: ['honey brown', 'honey'] },
  { tag: 'ash brown hair', zh: '冷灰棕', keys: ['ash brown', 'ashy brown'] },
  { tag: 'dark auburn hair', zh: '深红褐', keys: ['dark auburn', 'auburn'] },
  { tag: 'deep wine brown hair', zh: '酒红棕', keys: ['wine brown', 'burgundy brown', 'wine red'] },
  { tag: 'tea-tinted black hair', zh: '茶墨黑', keys: ['tea-tinted black', 'tea black', 'tea brown'] },
  { tag: 'dark chocolate brown hair', zh: '黑巧克力棕', keys: ['chocolate brown', 'dark chocolate'] },
];

export const HAIR_COLORS_FANTASY: readonly AppearanceTrait[] = [
  { tag: 'silver white hair', zh: '银白', keys: ['silver white', 'silver', 'white'] },
  { tag: 'platinum blonde hair', zh: '铂金白', keys: ['platinum blonde', 'platinum'] },
  { tag: 'golden blonde hair', zh: '灿金', keys: ['golden blonde', 'golden', 'blonde'] },
  { tag: 'pastel pink hair', zh: '樱花粉', keys: ['pastel pink', 'light pink', 'pink'] },
  { tag: 'lavender purple hair', zh: '薰衣草紫', keys: ['lavender', 'light purple', 'violet'] },
  { tag: 'deep navy blue hair', zh: '深海蓝', keys: ['navy blue', 'dark blue', 'navy'] },
  { tag: 'sky blue hair', zh: '晴空蓝', keys: ['sky blue', 'light blue', 'cyan'] },
  { tag: 'emerald green hair', zh: '翡翠绿', keys: ['emerald green', 'emerald', 'green'] },
  { tag: 'crimson red hair', zh: '绯红', keys: ['crimson red', 'crimson', 'red'] },
  { tag: 'peach orange hair', zh: '蜜桃橙', keys: ['peach orange', 'peach', 'orange'] },
  { tag: 'two-tone hair, black hair, red inner hair', zh: '黑发红内染', keys: ['two-tone hair', 'red inner hair', 'inner hair'] },
  { tag: 'gradient hair, silver hair, blue tips', zh: '银蓝渐变', keys: ['silver-blue gradient', 'gradient hair', 'blue tips'] },
  { tag: 'pastel mint green hair', zh: '薄荷绿', keys: ['mint green', 'mint', 'light green'] },
  { tag: 'vivid magenta hair', zh: '玫红', keys: ['magenta', 'fuchsia', 'hot pink'] },
];

export const HAIR_STYLES: readonly HairStyleTrait[] = [
  { tag: 'hime cut, long straight hair', zh: '姬发长直', length: 'long', keys: ['hime cut', 'princess cut'] },
  { tag: 'wolf cut, medium hair, layered hair', zh: '中长狼尾', length: 'medium', keys: ['wolf cut', 'wolf haircut'] },
  { tag: 'twin drills, long hair', zh: '双螺旋卷', length: 'long', keys: ['twin drills', 'twin drill'] },
  { tag: 'high ponytail, long hair', zh: '高马尾', length: 'long', keys: ['high ponytail', 'high tied ponytail'] },
  { tag: 'loose low ponytail, long hair', zh: '松散低马尾', length: 'long', keys: ['low ponytail', 'loose ponytail'] },
  { tag: 'side ponytail, medium hair', zh: '单侧马尾', length: 'medium', keys: ['side ponytail', 'side tail'] },
  { tag: 'high twintails, long hair', zh: '高双马尾', length: 'long', keys: ['high twintails', 'high twin tails'] },
  { tag: 'low twintails, medium hair', zh: '低双马尾', length: 'medium', keys: ['low twintails', 'low twin tails'] },
  { tag: 'neat low hair bun, sleek updo', zh: '端庄低盘发', length: 'medium', keys: ['low hair bun', 'low bun', 'sleek updo'] },
  { tag: 'messy high bun, loose hair strands', zh: '蓬松高丸子头', length: 'medium', keys: ['messy bun', 'high bun', 'top bun'] },
  { tag: 'double buns, symmetrical hair buns', zh: '对称双丸子头', length: 'medium', keys: ['double buns', 'twin buns', 'double hair bun'] },
  { tag: 'single side bun, asymmetrical updo', zh: '单侧发髻', length: 'medium', keys: ['side bun', 'side hair bun', 'asymmetrical updo'] },
  { tag: 'single thick braid, long hair', zh: '粗单麻花辫', length: 'long', keys: ['single braid', 'thick braid', 'side braid'] },
  { tag: 'twin braids, long hair', zh: '双麻花辫', length: 'long', keys: ['twin braids', 'double braids', 'braided twintails'] },
  { tag: 'crown braid, braided updo', zh: '环冠编发', length: 'long', keys: ['crown braid', 'halo braid', 'braided updo'] },
  { tag: 'half updo, long flowing hair', zh: '半扎披发', length: 'long', keys: ['half updo', 'half-up hair', 'half up'] },
  { tag: 'sleek short bob cut, straight hair', zh: '利落直短鲍伯', length: 'short', keys: ['short bob', 'sleek bob', 'straight bob'] },
  { tag: 'wavy bob cut, shoulder-length hair', zh: '及肩波浪鲍伯', length: 'medium', keys: ['wavy bob', 'shoulder-length wavy', 'shoulder-length bob'] },
  { tag: 'collarbone-length hair, flipped ends', zh: '锁骨外翘发', length: 'medium', keys: ['collarbone-length', 'flipped ends', 'outward curls'] },
  { tag: 'pixie cut, very short hair', zh: '精灵短发', length: 'short', keys: ['pixie cut', 'very short hair'] },
  { tag: 'asymmetrical bob cut, short hair', zh: '不对称短鲍伯', length: 'short', keys: ['asymmetrical bob', 'asymmetric bob', 'uneven bob'] },
  { tag: 'boyish short hair, tousled hair', zh: '少年感碎短发', length: 'short', keys: ['boyish short', 'boyish hair', 'tomboy cut'] },
  { tag: 'waist-length hair, straight hair', zh: '及腰长直发', length: 'long', keys: ['waist-length', 'waist length', 'very long straight'] },
  { tag: 'long hair, voluminous loose waves', zh: '蓬松大波浪', length: 'long', keys: ['loose waves', 'voluminous waves', 'big waves', 'long wavy'] },
  { tag: 'long hair, spiral ringlets', zh: '长螺旋卷发', length: 'long', keys: ['spiral ringlets', 'ringlets', 'spiral curls'] },
  { tag: 'jellyfish cut, short outer hair, long inner hair', zh: '水母层次发', length: 'long', keys: ['jellyfish cut', 'jellyfish haircut', 'two-tiered hair'] },
  { tag: 'short curly hair, fluffy hair', zh: '蓬松短卷发', length: 'short', keys: ['short curly', 'short curls', 'fluffy short'] },
  { tag: 'bubble ponytail, long hair', zh: '灯笼泡泡马尾', length: 'long', keys: ['bubble ponytail', 'segmented ponytail'] },
];

export const BANGS_STYLES: readonly AppearanceTrait[] = [
  { tag: 'airy see-through bangs', zh: '空气刘海', keys: ['airy bangs', 'see-through bangs', 'wispy bangs'] },
  { tag: 'blunt straight bangs', zh: '齐平厚刘海', keys: ['blunt bangs', 'straight bangs', 'blunt fringe'] },
  { tag: 'side-swept bangs', zh: '斜分刘海', keys: ['side-swept bangs', 'swept bangs', 'side bangs'] },
  { tag: 'curtain bangs', zh: '八字刘海', keys: ['curtain bangs', 'curtain fringe'] },
  { tag: 'center-parted hair, parted bangs', zh: '中分刘海', keys: ['center-parted', 'middle part', 'center part'] },
  { tag: 'long bangs, hair over one eye', zh: '单眼遮挡刘海', keys: ['hair over one eye', 'one eye covered'] },
  { tag: 'swept-back hair, exposed forehead', zh: '露额背梳', keys: ['swept-back hair', 'exposed forehead', 'no bangs'] },
  { tag: 'long sidelocks, face-framing hair', zh: '长鬓角修脸发', keys: ['long sidelocks', 'sidelocks', 'face-framing'] },
  { tag: 'single ahoge, soft bangs', zh: '单根呆毛刘海', keys: ['single ahoge', 'ahoge'] },
  { tag: 'crossed bangs', zh: '交叉刘海', keys: ['crossed bangs', 'crisscross bangs'] },
  { tag: 'parted micro bangs, short bangs', zh: '短碎分叉刘海', keys: ['micro bangs', 'short bangs'] },
  { tag: 'choppy bangs, uneven fringe', zh: '不规则锯齿刘海', keys: ['choppy bangs', 'uneven bangs', 'jagged bangs'] },
];

export const EYE_COLORS_MODERN: readonly AppearanceTrait[] = [
  { tag: 'deep black eyes', zh: '深黑', keys: ['deep black', 'black eyes'] },
  { tag: 'dark brown eyes', zh: '深褐', keys: ['dark brown'] },
  { tag: 'warm amber eyes', zh: '暖琥珀', keys: ['warm amber', 'amber'] },
  { tag: 'honey hazel eyes', zh: '蜜榛色', keys: ['honey hazel', 'hazel'] },
  { tag: 'light tea-brown eyes', zh: '浅茶褐', keys: ['tea-brown', 'tea brown', 'light brown'] },
  { tag: 'chestnut brown eyes', zh: '栗褐', keys: ['chestnut brown', 'chestnut'] },
  { tag: 'smoky grey-brown eyes', zh: '烟灰褐', keys: ['grey-brown', 'gray-brown', 'smoky brown'] },
  { tag: 'olive brown eyes', zh: '橄榄褐', keys: ['olive brown', 'olive hazel', 'olive'] },
];

export const EYE_COLORS_FANTASY: readonly AppearanceTrait[] = [
  { tag: 'icy crystalline blue eyes', zh: '冰晶蓝', keys: ['icy blue', 'crystalline blue', 'ice blue', 'blue eyes'] },
  { tag: 'deep sapphire blue eyes', zh: '深宝石蓝', keys: ['sapphire blue', 'sapphire', 'deep blue'] },
  { tag: 'emerald green eyes', zh: '翡翠绿', keys: ['emerald green', 'emerald', 'green eyes'] },
  { tag: 'amethyst violet eyes', zh: '紫水晶', keys: ['amethyst', 'violet', 'purple eyes'] },
  { tag: 'ruby crimson eyes', zh: '红宝石绯红', keys: ['ruby', 'crimson', 'red eyes'] },
  { tag: 'golden yellow eyes', zh: '鎏金黄', keys: ['golden yellow', 'golden eyes', 'yellow eyes'] },
  { tag: 'rose pink eyes', zh: '玫瑰粉', keys: ['rose pink', 'pink eyes'] },
  { tag: 'turquoise cyan eyes', zh: '青绿蓝', keys: ['turquoise', 'cyan', 'aqua eyes'] },
  { tag: 'heterochromia, amber left eye, violet right eye', zh: '左琥珀右紫异瞳', keys: ['heterochromia', 'amber left eye', 'violet right eye'] },
  { tag: 'heterochromia, blue left eye, golden right eye', zh: '左蓝右金异瞳', keys: ['heterochromia', 'blue left eye', 'golden right eye'] },
];

export const EYE_SHAPES: readonly AppearanceTrait[] = [
  { tag: 'large round doe eyes', zh: '圆润鹿眼', keys: ['doe eyes', 'round eyes', 'large round eyes'] },
  { tag: 'sharp almond-shaped eyes', zh: '锐利杏眼', keys: ['almond-shaped', 'almond eyes'] },
  { tag: 'tsurime, upturned fox eyes', zh: '上挑狐狸眼', keys: ['fox eyes', 'tsurime', 'upturned eyes'] },
  { tag: 'tareme, gentle droopy eyes', zh: '温柔下垂眼', keys: ['tareme', 'droopy eyes', 'downturned eyes'] },
  { tag: 'narrow eyes, straight upper eyelids', zh: '冷淡平直眼', keys: ['narrow eyes', 'straight upper eyelids'] },
  { tag: 'sleepy half-lidded eyes', zh: '慵懒半睁眼', keys: ['half-lidded eyes', 'sleepy eyes'] },
  { tag: 'expressive cat-like eyes, curved lower eyelids', zh: '灵动猫眼', keys: ['cat-like eyes', 'cat eyes'] },
  { tag: 'elegant slender eyes, tapered outer corners', zh: '细长丹凤眼', keys: ['slender eyes', 'elongated eyes', 'tapered outer corners'] },
];

export const PUPIL_STYLES: readonly PupilStyleTrait[] = [
  { tag: 'clear glossy pupils, natural eye highlights', zh: '清透水润瞳', tier: 'realistic', keys: ['clear glossy pupils', 'glossy pupils', 'natural eye highlights'] },
  { tag: 'thick dark eyelashes, bright eye highlights', zh: '浓睫高光瞳', tier: 'realistic', keys: ['thick dark eyelashes', 'thick eyelashes', 'bright eye highlights'] },
  { tag: 'bright ringed irises, dark limbal rings', zh: '明亮轮廓环瞳', tier: 'realistic', keys: ['ringed irises', 'limbal rings'] },
  { tag: 'detailed glowing crystalline irises, concentric rings, jewel-like eyes', zh: '璀璨晶环宝石瞳', tier: 'anime', keys: ['crystalline irises', 'concentric rings', 'jewel-like eyes'] },
  { tag: 'star-shaped pupils', zh: '星形瞳', tier: 'anime', keys: ['star-shaped pupils', 'star pupils'] },
  { tag: 'heart-shaped pupils', zh: '爱心瞳', tier: 'anime', keys: ['heart-shaped pupils', 'heart pupils'] },
  { tag: 'vertical slit pupils, cat-like pupils', zh: '猫科竖瞳', tier: 'anime', keys: ['slit pupils', 'vertical slit'] },
  { tag: 'cross-shaped highlights in pupils', zh: '十字星高光瞳', tier: 'anime', keys: ['cross-shaped highlights', 'cross highlights'] },
  { tag: 'flower-shaped pupils', zh: '花朵瞳', tier: 'anime', keys: ['flower-shaped pupils', 'flower pupils', 'floral pupils'] },
  { tag: 'diamond-shaped pupils', zh: '菱形瞳', tier: 'anime', keys: ['diamond-shaped pupils', 'diamond pupils'] },
  { tag: 'multi-layered gradient irises', zh: '多层渐变虹膜', tier: 'anime', keys: ['gradient irises', 'layered irises', 'multicolored irises'] },
  { tag: 'glowing vertical oval pupils', zh: '发光竖椭圆瞳', tier: 'anime', keys: ['vertical oval pupils', 'oval pupils'] },
];

export const SKIN_TONES: readonly AppearanceTrait[] = [
  { tag: 'fair porcelain skin', zh: '瓷白肤', keys: ['porcelain skin', 'pale skin'] },
  { tag: 'soft ivory skin', zh: '柔象牙白肤', keys: ['ivory skin', 'soft ivory'] },
  { tag: 'warm light skin, natural complexion', zh: '自然暖白肤', keys: ['warm light skin', 'natural complexion', 'light skin'] },
  { tag: 'rosy fair skin', zh: '粉嫩冷白肤', keys: ['rosy fair skin', 'rosy skin'] },
  { tag: 'healthy sun-kissed skin', zh: '阳光浅麦肤', keys: ['sun-kissed', 'light tan'] },
  { tag: 'athletic tanned skin', zh: '运动小麦肤', keys: ['athletic tanned', 'tanned skin', 'tan skin'] },
  { tag: 'warm honey tan skin', zh: '暖蜜糖肤', keys: ['honey tan', 'honey skin', 'golden tan'] },
  { tag: 'deep bronze skin, athletic complexion', zh: '深古铜肤', keys: ['bronze skin', 'deep bronze', 'dark tan'] },
];

export const FACE_SHAPES: readonly AppearanceTrait[] = [
  { tag: 'slightly round cute face', zh: '可爱小圆脸', keys: ['round face', 'rounded face'] },
  { tag: 'delicate oval face', zh: '精致鹅蛋脸', keys: ['oval face', 'delicate oval'] },
  { tag: 'slender face, sharp jawline', zh: '纤长尖下颌', keys: ['slender face', 'sharp jawline'] },
  { tag: 'refined aristocratic features, high nose bridge', zh: '典雅立体五官', keys: ['aristocratic features', 'high nose bridge'] },
  { tag: 'soft full cheeks, rounded chin', zh: '饱满柔软脸颊', keys: ['full cheeks', 'soft cheeks'] },
  { tag: 'defined cheekbones, sculpted facial features', zh: '高颧骨立体脸', keys: ['defined cheekbones', 'high cheekbones'] },
  { tag: 'youthful heart-shaped face, tapered chin', zh: '清秀心形脸', keys: ['heart-shaped face', 'heart face'] },
  { tag: 'cool angular face, defined jawline', zh: '清冷棱角脸', keys: ['angular face', 'angular features'] },
];

export const BODY_BUILDS: readonly AppearanceTrait[] = [
  { tag: 'petite slender build, small breasts', zh: '娇小纤细', keys: ['petite'] },
  { tag: 'slim athletic build, toned body, medium breasts', zh: '运动紧致', keys: ['slim athletic', 'toned body'] },
  { tag: 'tall slender figure, long legs, small breasts', zh: '高挑模特型', keys: ['tall slender', 'model-like'] },
  { tag: 'graceful medium build, balanced proportions, medium breasts', zh: '匀称优雅', keys: ['graceful medium', 'balanced proportions'] },
  { tag: 'curvy hourglass figure, narrow waist, large breasts', zh: '沙漏曲线型', keys: ['hourglass'] },
  { tag: 'soft curvaceous build, rounded hips, medium breasts', zh: '柔和丰润型', keys: ['soft curvaceous', 'rounded hips'] },
  { tag: 'lithe dancer-like figure, long limbs, small breasts', zh: '轻盈舞者型', keys: ['lithe', 'dancer-like'] },
  { tag: 'compact athletic build, short stature, medium breasts', zh: '小巧活力型', keys: ['compact athletic', 'compact build'] },
  { tag: 'mature curvaceous figure, elegant proportions, large breasts', zh: '成熟丰盈型', keys: ['mature curvaceous', 'mature figure'] },
  { tag: 'tall athletic build, broad shoulders, toned legs, medium breasts', zh: '高挑健美型', keys: ['tall athletic', 'broad shoulders'] },
];

export const HAIR_ACCESSORIES: readonly AppearanceTrait[] = [
  { tag: 'red silk ribbon hair clip', zh: '红丝带发夹', keys: ['silk ribbon', 'ribbon hair clip', 'red ribbon'] },
  { tag: 'small pearl hairpin', zh: '珍珠发簪', keys: ['pearl hairpin', 'pearl hair ornament'] },
  { tag: 'thin black velvet headband', zh: '细黑丝绒发箍', keys: ['velvet headband', 'black headband', 'headband'] },
  { tag: 'large hair ribbon at the back of the head', zh: '后脑大蝴蝶结', keys: ['large hair ribbon', 'back hair ribbon', 'large hair bow'] },
  { tag: 'patterned fabric scrunchie', zh: '印花布艺发圈', keys: ['scrunchie'] },
  { tag: 'silver metal hair stick', zh: '银色金属发簪', keys: ['hair stick', 'metal hair stick'] },
  { tag: 'colorful snap hair clips on one side', zh: '彩色侧边发夹', keys: ['snap hair clips', 'colorful hair clips', 'hair clips'] },
  { tag: 'white flower hair ornament', zh: '白花发饰', keys: ['flower hair ornament', 'hair flower', 'floral hair'] },
  { tag: 'small butterfly hair clip', zh: '小蝴蝶发夹', keys: ['butterfly hair clip', 'butterfly hair'] },
  { tag: 'matching twin ribbon hair ties', zh: '对称双丝带发绳', keys: ['twin ribbons', 'ribbon hair ties', 'ribbon ties'] },
  { tag: 'braided leather hairband', zh: '编织皮质发箍', keys: ['braided hairband', 'braided headband'] },
  { tag: 'golden crescent moon hairpin', zh: '金色新月发夹', keys: ['crescent moon', 'moon hairpin'] },
  { tag: 'plaid ribbon hair bow', zh: '格纹蝴蝶结', keys: ['plaid ribbon', 'plaid hair bow'] },
  { tag: 'tortoiseshell claw hair clip', zh: '玳瑁色抓夹', keys: ['tortoiseshell', 'claw clip', 'hair claw'] },
  { tag: 'mini beret pinned to one side', zh: '侧戴迷你贝雷帽', keys: ['mini beret', 'small beret'] },
  { tag: 'delicate gold chain hair ornament', zh: '精巧金链发饰', keys: ['chain hair ornament', 'hair chain'] },
];

export const FACE_AND_JEWELRY_EXTRAS: readonly AppearanceTrait[] = [
  { tag: 'thin-framed rectangular glasses', zh: '细框方眼镜', keys: ['thin-framed', 'rectangular glasses'] },
  { tag: 'round gold-rimmed glasses', zh: '金丝圆框眼镜', keys: ['round glasses', 'gold-rimmed glasses'] },
  { tag: 'half-rim glasses', zh: '半框眼镜', keys: ['half-rim glasses', 'semi-rimless'] },
  { tag: 'small pearl stud earrings', zh: '小珍珠耳钉', keys: ['pearl stud', 'pearl earrings'] },
  { tag: 'delicate silver drop earrings', zh: '纤细银色垂坠耳环', keys: ['silver drop earrings', 'drop earrings'] },
  { tag: 'small gold hoop earrings', zh: '小金圈耳环', keys: ['gold hoop earrings', 'hoop earrings'] },
  { tag: 'silver ear cuff on left ear', zh: '左耳银色耳骨夹', keys: ['ear cuff'] },
  { tag: 'delicate silver pendant necklace', zh: '细银链吊坠', keys: ['pendant necklace', 'silver pendant'] },
  { tag: 'black velvet choker', zh: '黑丝绒颈圈', keys: ['velvet choker', 'black choker', 'choker'] },
  { tag: 'beauty mark under left eye', zh: '左眼下泪痣', keys: ['beauty mark under', 'mole under eye', 'tear mole'] },
  { tag: 'beauty mark beside lips', zh: '唇边美人痣', keys: ['beauty mark near lips', 'beauty mark beside lips', 'mole beside lips'] },
  { tag: 'beauty mark on collarbone', zh: '锁骨痣', keys: ['collarbone mole', 'beauty mark on collarbone'] },
  { tag: 'light freckles across nose', zh: '鼻梁浅雀斑', keys: ['freckles'] },
  { tag: 'soft rose lipstick', zh: '柔玫瑰唇色', keys: ['rose lipstick', 'rose lips'] },
  { tag: 'glossy berry lipstick', zh: '水润莓果唇色', keys: ['berry lipstick', 'berry lips'] },
  { tag: 'subtle coral lip gloss', zh: '淡珊瑚唇蜜', keys: ['coral lip gloss', 'coral lips'] },
];

const ANIME_OR_FANTASY_TEXT = /异世界|魔法|奇幻|仙侠|科幻|动漫|二次元|异色瞳|星形瞳|心形瞳|六眼|结晶|银白|银发|樱花粉|紫发|蓝发|金发|精灵|哥特|角色扮演|cos|姬发|双螺旋|狼尾/i;

function clipCompact(text: string, max: number): string {
  const clean = text.replace(/[\r\n|]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return clean.slice(0, max - 1).trimEnd() + '…';
}

function usageCount(trait: AppearanceTrait, texts: readonly string[]): number {
  let count = 0;
  for (const text of texts) {
    if (!text) continue;
    if (trait.keys.some(k => text.includes(k))) count++;
  }
  return count;
}

function pickUnused<T extends AppearanceTrait>(
  pool: readonly T[],
  usedTexts: readonly string[],
  limit: number,
  offset: number,
): T[] {
  const scored = pool.map((item, idx) => ({
    item,
    used: usageCount(item, usedTexts),
    order: (idx + offset) % pool.length,
  }));
  scored.sort((a, b) => a.used - b.used || a.order - b.order);
  return scored.slice(0, Math.min(limit, scored.length)).map(s => s.item);
}

export interface AppearanceDiversityInput {
  identities: ReadonlyMap<string, IdentityRecord>;
  bodies: ReadonlyMap<string, BodyRecord>;
  world?: WorldRecord;
  worldId: string;
  targetText?: string;
}

/**
 * 生成同世界女角完整外貌总表 + 动态剔除已占用项的 8 维日漫特征建议池。
 * 放在 user 上下文独立区块中，既不膨胀常驻系统提示词，又能让模型看清 15+ 位已有女角并避免撞脸。
 */
export function buildAppearanceDiversityGuide(input: AppearanceDiversityInput): string {
  const { identities, bodies, world, worldId, targetText = '' } = input;
  const girlEntries: Array<{ id: string; name: string; body: BodyRecord }> = [];
  const hairTexts: string[] = [];
  const eyeTexts: string[] = [];
  const bodyTexts: string[] = [];
  const extraTexts: string[] = [];

  if (worldId) {
    for (const person of identities.values()) {
      if (person.gender !== 'girl') continue;
      const body = bodies.get(`${person.id}@${worldId}`);
      if (!body || (!body.hair && !body.eyes && !body.body && !body.extra)) continue;
      girlEntries.push({ id: person.id, name: person.canonical, body });
      hairTexts.push(tokenKey(body.hair));
      eyeTexts.push(tokenKey(body.eyes));
      bodyTexts.push(tokenKey(body.body));
      extraTexts.push(tokenKey(body.extra));
    }
  }

  const girlCount = girlEntries.length;
  const era = (world?.era ?? '').toLowerCase();
  const isFantasyEra = !!era && era !== 'modern' && era !== '现代';
  const openAnimePalette = isFantasyEra || girlCount >= 6 || ANIME_OR_FANTASY_TEXT.test(targetText);
  const offset = girlCount * 3;

  const hairColors = openAnimePalette
    ? [
      ...pickUnused(HAIR_COLORS_MODERN, hairTexts, 3, offset),
      ...pickUnused(HAIR_COLORS_FANTASY, hairTexts, 3, offset + 1),
    ]
    : [
      ...pickUnused(HAIR_COLORS_MODERN, hairTexts, 4, offset),
      ...pickUnused(HAIR_COLORS_FANTASY, hairTexts, 2, offset),
    ];

  const shortStyles = pickUnused(HAIR_STYLES.filter(s => s.length === 'short'), hairTexts, 2, offset);
  const medStyles = pickUnused(HAIR_STYLES.filter(s => s.length === 'medium'), hairTexts, 2, offset + 1);
  const longStyles = pickUnused(HAIR_STYLES.filter(s => s.length === 'long'), hairTexts, 3, offset + 2);
  const hairStyles = [...shortStyles, ...medStyles, ...longStyles];

  const bangs = pickUnused(BANGS_STYLES, hairTexts, 4, offset);
  const eyeColors = openAnimePalette
    ? [
      ...pickUnused(EYE_COLORS_MODERN, eyeTexts, 2, offset),
      ...pickUnused(EYE_COLORS_FANTASY, eyeTexts, 3, offset + 1),
    ]
    : [
      ...pickUnused(EYE_COLORS_MODERN, eyeTexts, 3, offset),
      ...pickUnused(EYE_COLORS_FANTASY, eyeTexts, 2, offset),
    ];
  const eyeShapes = pickUnused(EYE_SHAPES, eyeTexts, 3, offset + 1);
  const pupilStyles = [
    ...pickUnused(PUPIL_STYLES.filter(p => p.tier === 'realistic'), eyeTexts, 1, offset),
    ...pickUnused(PUPIL_STYLES.filter(p => p.tier === 'anime'), eyeTexts, 3, offset + 2),
  ];

  // 肤色保底同时展示白皙/自然与阳光/运动小麦系，避免全部画成同一色号。
  const fairSkins = pickUnused(SKIN_TONES.slice(0, 4), bodyTexts, 2, offset);
  const tanSkins = pickUnused(SKIN_TONES.slice(4), bodyTexts, 2, offset + 1);
  const skinTones = [...fairSkins, ...tanSkins];
  const faceShapes = pickUnused(FACE_SHAPES, bodyTexts, 3, offset);
  const bodyBuilds = pickUnused(BODY_BUILDS, bodyTexts, 3, offset + 1);
  const hairAccs = pickUnused(HAIR_ACCESSORIES, extraTexts, 4, offset);
  const faceExtras = pickUnused(FACE_AND_JEWELRY_EXTRAS, extraTexts, 4, offset + 2);

  const lines: string[] = [];
  if (girlEntries.length > 0) {
    lines.push(`【同世界已建档女角外貌总表（${worldId} 共 ${girlEntries.length} 位；老角色严禁重发或篡改 body，新角色须避免与下列组合撞脸）】`);
    // 最多完整展示 24 位，覆盖长篇后宫/群像需求且控制总字数合理。
    const shown = girlEntries.slice(-24);
    for (const { id, name, body } of shown) {
      const parts = [
        body.hair && clipCompact(body.hair, 52),
        body.eyes && clipCompact(body.eyes, 42),
        body.body && clipCompact(body.body, 42),
        body.extra && clipCompact(body.extra, 38),
      ].filter(Boolean);
      lines.push(`- ${id} ${name} (${body.source}): ${parts.join(' | ')}`);
    }
  }

  lines.push('【新女角 8 维未占用特征建议池（原文已写特征绝对优先，仅用下列未占用词补满原文未提的空白维度，新建档必填满 hair/eyes/body/extra 4 槽）】');
  lines.push(`- 发色: ${hairColors.map(t => t.tag).join(' / ')}`);
  lines.push(`- 发型(短/中/长): ${hairStyles.map(t => t.tag).join(' / ')}`);
  lines.push(`- 刘海: ${bangs.map(t => t.tag).join(' / ')}`);
  lines.push(`- 瞳色: ${eyeColors.map(t => t.tag).join(' / ')}`);
  lines.push(`- 眼型: ${eyeShapes.map(t => t.tag).join(' / ')}`);
  lines.push(`- 瞳孔样式: ${pupilStyles.map(t => t.tag).join(' / ')}`);
  lines.push(`- 肤色: ${skinTones.map(t => t.tag).join(' / ')}`);
  lines.push(`- 脸型: ${faceShapes.map(t => t.tag).join(' / ')}`);
  lines.push(`- 体型: ${bodyBuilds.map(t => t.tag).join(' / ')}`);
  lines.push(`- 常驻发饰: ${hairAccs.map(t => t.tag).join(' / ')}`);
  lines.push(`- 面饰/首饰: ${faceExtras.map(t => t.tag).join(' / ')}`);

  return lines.join('\n');
}

// ---------- 维度级智能合并（用于 inferred -> explicit 首次揭晓原文特征时不丢失已填维度） ----------

const HAIR_COLOR_RE = /\b(?:jet black|charcoal|espresso|dark brown|chestnut|caramel|honey|ash|auburn|wine|tea[- ]tinted|chocolate|silver|platinum|blonde?|golden|pink|lavender|purple|violet|navy|blue|green|emerald|mint|crimson|red|peach|orange|magenta|black|brown|white|grey|gray|two[- ]tone|gradient|inner)\b.*\bhair\b|\b(?:black|brown|blonde?|silver|white|red|pink|blue|green|purple|violet|auburn|chestnut|caramel|honey|ash|espresso)\s+(?:ponytail|twintails?|braids?|bob|bun|curls?|waves?|bangs?)\b/i;
const HAIR_LENGTH_RE = /\b(?:very long|extra long|waist[- ]length|hip[- ]length|floor[- ]length|long hair|medium hair|shoulder[- ]length|collarbone[- ]length|chin[- ]length|short hair|very short|pixie cut|bob cut|boyish short)\b/i;
const HAIR_BANGS_RE = /\b(?:bangs?|fringe|sidelocks?|ahoge|center[- ]parted|middle part|swept[- ]back|exposed forehead|hair over one eye|face[- ]framing)\b/i;
const HAIR_STYLE_RE = /\b(?:hime[- ]cut|wolf[- ]cut|jellyfish[- ]cut|twin drills?|ponytail|twintails?|twin tails?|bun|buns|updo|braid|braids|bob|pixie|wavy|waves|curly|curls|ringlets|straight hair|flipped ends|layered|tousled|boyish|flowing hair)\b/i;

const EYE_COLOR_RE = /\b(?:heterochrom(?:ia|atic)|black|brown|amber|hazel|chestnut|olive|grey|gray|blue|sapphire|icy|green|emerald|violet|purple|amethyst|red|crimson|ruby|golden|gold|yellow|pink|rose|turquoise|cyan|aqua)\b.*\beyes?\b|\bheterochrom(?:ia|atic)\b/i;
const EYE_SHAPE_RE = /\b(?:doe eyes|round eyes|almond|tsurime|fox eyes|upturned|tareme|droopy|downturned|narrow eyes|half[- ]lidded|sleepy eyes|cat[- ]like eyes|cat eyes|slender eyes|elongated eyes|tapered outer|eyelids?)\b/i;
const EYE_PUPIL_RE = /\b(?:pupils?|irises?|iris|eyelash(?:es)?|highlights?|limbal|ringed|concentric|jewel[- ]like|crystalline|star[- ]shaped|heart[- ]shaped|slit|cross[- ]shaped|flower[- ]shaped|diamond[- ]shaped|gradient)\b/i;

const BODY_AGE_RE = /\b(?:young woman|adult woman|mature woman|late teens|early 20s|mid[- ]20s|20s|30s|youthful|mature|young man|adult man|middle[- ]aged|elderly)\b/i;
const BODY_SKIN_RE = /\b(?:skin|complexion|tanned|tan|sun[- ]kissed|porcelain|ivory|bronze|fair|pale)\b/i;
const BODY_FACE_RE = /\b(?:face|jawline|jaw|cheekbones?|cheeks?|chin|nose bridge|features)\b/i;
const BODY_BUILD_RE = /\b(?:build|figure|stature|petite|slender|slim|athletic|toned|tall|short|curvy|curvaceous|hourglass|lithe|dancer|breasts?|busty|waist|hips?|legs?|shoulders?|proportions)\b/i;

const EXTRA_GLASSES_RE = /\b(?:glasses|spectacles|eyewear|frames?|semi[- ]rimless|half[- ]rim)\b/i;
const EXTRA_HAIR_ACC_RE = /\b(?:hairpin|hair clip|hairband|headband|ribbon|bow|scrunchie|hair stick|hair ornament|hair flower|beret|hair chain|claw clip|hair ties?)\b/i;
const EXTRA_LIP_RE = /\b(?:lipstick|lip gloss|lips)\b/i;

function classifyFragment(slot: 'hair' | 'eyes' | 'body' | 'extra', raw: string): string[] {
  const key = tokenKey(raw);
  const dims: string[] = [];
  if (slot === 'hair') {
    if (HAIR_COLOR_RE.test(key)) dims.push('color');
    if (HAIR_LENGTH_RE.test(key)) dims.push('length');
    if (HAIR_BANGS_RE.test(key)) dims.push('bangs');
    if (HAIR_STYLE_RE.test(key)) dims.push('style');
  } else if (slot === 'eyes') {
    if (EYE_COLOR_RE.test(key)) dims.push('color');
    if (EYE_SHAPE_RE.test(key)) dims.push('shape');
    if (EYE_PUPIL_RE.test(key)) dims.push('pupil');
  } else if (slot === 'body') {
    if (BODY_AGE_RE.test(key)) dims.push('age');
    if (BODY_SKIN_RE.test(key)) dims.push('skin');
    if (BODY_FACE_RE.test(key)) dims.push('face');
    if (BODY_BUILD_RE.test(key)) dims.push('build');
  } else {
    if (EXTRA_GLASSES_RE.test(key)) dims.push('glasses');
    if (EXTRA_HAIR_ACC_RE.test(key)) dims.push('hairAcc');
    if (EXTRA_LIP_RE.test(key)) dims.push('lip');
  }
  return dims;
}

/**
 * 将新显式外貌补丁合入既有 inferred 外貌槽位：
 * - 新补丁覆盖的维度（如发色、发型）无条件采用新补丁，剔除旧值中冲突的同维度片段；
 * - 旧值里未冲突的已补全维度（如原刘海、瞳孔样式、肤色体型、常驻耳饰）继续保留，防止角色档案退化缩水。
 */
export function mergeBodySlotPreservingDims(
  oldValue: string,
  nextValue: string,
  slot: 'hair' | 'eyes' | 'body' | 'extra',
): string {
  const splitParts = (v: string) => v.split(/[,，;；\n]+/).map(s => s.trim()).filter(Boolean);
  const oldParts = splitParts(oldValue);
  const nextParts = splitParts(nextValue);
  if (!oldParts.length) return nextValue.trim();
  if (!nextParts.length) return oldValue.trim();

  const nextDims = new Set<string>();
  const seenKeys = new Set<string>();
  const result: string[] = [];

  for (const part of nextParts) {
    for (const d of classifyFragment(slot, part)) nextDims.add(d);
    const k = tokenKey(part);
    if (!seenKeys.has(k)) {
      seenKeys.add(k);
      result.push(part);
    }
  }

  for (const part of oldParts) {
    const k = tokenKey(part);
    if (seenKeys.has(k)) continue;
    const dims = classifyFragment(slot, part);
    // 无维度标签的旧片段：对于 extra 属于独立常驻特征（如耳环/泪痣/雀斑），直接保留；
    // 对于 hair/eyes/body 若整句难以判断维度，则只在 next 未完全覆盖该槽时保留。
    if (dims.length === 0) {
      if (slot === 'extra') {
        seenKeys.add(k);
        result.push(part);
      }
      continue;
    }
    if (dims.some(d => nextDims.has(d))) continue;
    seenKeys.add(k);
    result.push(part);
  }

  return result.join(', ');
}
