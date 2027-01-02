import { isColorTrait, tokenKey } from '@/autoTag/visibilityMask';
import type { BodyRecord, IdentityRecord, WorldRecord } from './types';

export interface AppearanceTrait {
  readonly tag: string;
  readonly zh: string;
  readonly keys: readonly string[];
}

export interface HairColorTrait extends AppearanceTrait {
  readonly hue: 'dark' | 'warm' | 'light' | 'vivid';
}

export interface SkinToneTrait extends AppearanceTrait {
  readonly tone: 'fair' | 'natural' | 'tan' | 'bronze';
}

export interface HairStyleTrait extends AppearanceTrait {
  readonly silhouette: 'straight' | 'layered' | 'drills' | 'ponytail' | 'twintails' | 'bun' | 'braid'
    | 'half-up' | 'bob' | 'flipped' | 'pixie' | 'waves' | 'curls';
  readonly length: 'short' | 'medium' | 'long';
}

export interface PupilStyleTrait extends AppearanceTrait {
  readonly visibility: 'low' | 'medium' | 'high';
  readonly tier: 'realistic' | 'anime';
  readonly pattern: 'standard' | 'special';
}

export interface BustSizeTrait extends AppearanceTrait {
  readonly bucket: 'small' | 'medium' | 'large';
}

export const HAIR_COLORS_MODERN: readonly HairColorTrait[] = [
  { tag: 'jet black hair', zh: '乌黑', hue: 'dark', keys: ['jet black', 'black'] },
  { tag: 'soft charcoal black hair', zh: '柔炭黑', hue: 'dark', keys: ['charcoal black', 'charcoal'] },
  { tag: 'espresso brown hair', zh: '浓咖啡棕', hue: 'dark', keys: ['espresso brown', 'espresso'] },
  { tag: 'dark brown hair', zh: '深棕', hue: 'dark', keys: ['dark brown', 'brown hair'] },
  { tag: 'chestnut brown hair', zh: '栗棕', hue: 'dark', keys: ['chestnut brown', 'chestnut'] },
  { tag: 'caramel brown hair', zh: '焦糖棕', hue: 'warm', keys: ['caramel brown', 'caramel'] },
  { tag: 'honey brown hair', zh: '蜂蜜棕', hue: 'warm', keys: ['honey brown', 'honey'] },
  { tag: 'ash brown hair', zh: '冷灰棕', hue: 'dark', keys: ['ash brown', 'ashy brown'] },
  { tag: 'dark auburn hair', zh: '深红褐', hue: 'dark', keys: ['dark auburn', 'auburn'] },
  { tag: 'deep wine brown hair', zh: '酒红棕', hue: 'dark', keys: ['wine brown', 'burgundy brown', 'wine red'] },
  { tag: 'tea-tinted black hair', zh: '茶墨黑', hue: 'dark', keys: ['tea-black', 'tea-tinted black', 'tea black', 'tea brown'] },
  { tag: 'dark chocolate brown hair', zh: '黑巧克力棕', hue: 'dark', keys: ['chocolate brown', 'dark chocolate'] },
];

export const HAIR_COLORS_FANTASY: readonly HairColorTrait[] = [
  { tag: 'silver white hair', zh: '银白', hue: 'light', keys: ['silver white', 'silver', 'white'] },
  { tag: 'platinum blonde hair', zh: '铂金白', hue: 'light', keys: ['platinum blonde', 'platinum'] },
  { tag: 'golden blonde hair', zh: '灿金', hue: 'light', keys: ['golden blonde', 'golden', 'blonde'] },
  { tag: 'pastel pink hair', zh: '樱花粉', hue: 'vivid', keys: ['pastel pink', 'light pink', 'pink'] },
  { tag: 'lavender purple hair', zh: '薰衣草紫', hue: 'vivid', keys: ['lavender', 'light purple', 'violet'] },
  { tag: 'deep navy blue hair', zh: '深海蓝', hue: 'dark', keys: ['deep navy', 'navy blue', 'dark blue', 'navy'] },
  { tag: 'sky blue hair', zh: '晴空蓝', hue: 'vivid', keys: ['sky blue', 'light blue', 'cyan'] },
  { tag: 'emerald green hair', zh: '翡翠绿', hue: 'vivid', keys: ['emerald green', 'emerald', 'green'] },
  { tag: 'crimson red hair', zh: '绯红', hue: 'vivid', keys: ['crimson red', 'crimson', 'red'] },
  { tag: 'peach orange hair', zh: '蜜桃橙', hue: 'vivid', keys: ['peach orange', 'peach', 'orange'] },
  { tag: 'two-tone hair, black hair, red inner hair', zh: '黑发红内染', hue: 'dark', keys: ['two-tone hair', 'red inner hair', 'inner hair'] },
  { tag: 'gradient hair, silver hair, blue tips', zh: '银蓝渐变', hue: 'light', keys: ['silver-blue gradient', 'gradient hair', 'blue tips'] },
  { tag: 'pastel mint green hair', zh: '薄荷绿', hue: 'vivid', keys: ['mint green', 'mint', 'light green'] },
  { tag: 'vivid magenta hair', zh: '玫红', hue: 'vivid', keys: ['magenta', 'fuchsia', 'hot pink'] },
];

export const HAIR_STYLES: readonly HairStyleTrait[] = [
  { tag: 'hime cut, long straight hair', zh: '姬发长直', length: 'long', silhouette: 'straight', keys: ['hime cut', 'princess cut'] },
  { tag: 'wolf cut, medium hair, layered hair', zh: '中长狼尾', length: 'medium', silhouette: 'layered', keys: ['layered hair', 'wolf cut', 'wolf haircut'] },
  { tag: 'twin drills, long hair', zh: '双螺旋卷', length: 'long', silhouette: 'drills', keys: ['twin drills', 'twin drill'] },
  { tag: 'high ponytail, long hair', zh: '高马尾', length: 'long', silhouette: 'ponytail', keys: ['ponytail', 'high ponytail', 'high tied ponytail'] },
  { tag: 'loose low ponytail, long hair', zh: '松散低马尾', length: 'long', silhouette: 'ponytail', keys: ['low ponytail', 'loose ponytail'] },
  { tag: 'side ponytail, medium hair', zh: '单侧马尾', length: 'medium', silhouette: 'ponytail', keys: ['side ponytail', 'side tail'] },
  { tag: 'high twintails, long hair', zh: '高双马尾', length: 'long', silhouette: 'twintails', keys: ['twintails', 'twin tails', 'high twintails', 'high twin tails'] },
  { tag: 'low twintails, medium hair', zh: '低双马尾', length: 'medium', silhouette: 'twintails', keys: ['low twintails', 'low twin tails'] },
  { tag: 'neat low hair bun, sleek updo, medium hair', zh: '端庄低盘发', length: 'medium', silhouette: 'bun', keys: ['bun', 'buns', 'low hair bun', 'low bun', 'sleek updo'] },
  { tag: 'messy high bun, loose hair strands, medium hair', zh: '蓬松高丸子头', length: 'medium', silhouette: 'bun', keys: ['messy bun', 'high bun', 'top bun'] },
  { tag: 'double buns, symmetrical hair buns, medium hair', zh: '对称双丸子头', length: 'medium', silhouette: 'bun', keys: ['double buns', 'twin buns', 'double hair bun'] },
  { tag: 'single side bun, asymmetrical updo, medium hair', zh: '单侧发髻', length: 'medium', silhouette: 'bun', keys: ['side bun', 'side hair bun', 'asymmetrical updo'] },
  { tag: 'single thick braid, long hair', zh: '粗单麻花辫', length: 'long', silhouette: 'braid', keys: ['braid', 'single braid', 'thick braid', 'side braid'] },
  { tag: 'twin braids, long hair', zh: '双麻花辫', length: 'long', silhouette: 'braid', keys: ['twin braids', 'double braids', 'braided twintails'] },
  { tag: 'crown braid, braided updo, long hair', zh: '环冠编发', length: 'long', silhouette: 'braid', keys: ['crown braid', 'halo braid', 'braided updo'] },
  { tag: 'half updo, long flowing hair', zh: '半扎披发', length: 'long', silhouette: 'half-up', keys: ['half updo', 'half-up hair', 'half up'] },
  { tag: 'sleek short bob cut, straight hair', zh: '利落直短鲍伯', length: 'short', silhouette: 'bob', keys: ['bob', 'short bob', 'sleek bob', 'straight bob'] },
  { tag: 'wavy bob cut, shoulder-length hair', zh: '及肩波浪鲍伯', length: 'medium', silhouette: 'bob', keys: ['wavy bob', 'shoulder-length wavy', 'shoulder-length bob'] },
  { tag: 'collarbone-length hair, flipped ends', zh: '锁骨外翘发', length: 'medium', silhouette: 'flipped', keys: ['collarbone-length', 'flipped ends', 'outward curls'] },
  { tag: 'pixie cut, very short hair', zh: '精灵短发', length: 'short', silhouette: 'pixie', keys: ['pixie cut', 'very short hair'] },
  { tag: 'asymmetrical bob cut, short hair', zh: '不对称短鲍伯', length: 'short', silhouette: 'bob', keys: ['asymmetrical bob', 'asymmetric bob', 'uneven bob'] },
  { tag: 'boyish short hair, tousled hair', zh: '少年感碎短发', length: 'short', silhouette: 'pixie', keys: ['boyish short', 'boyish hair', 'tomboy cut'] },
  { tag: 'waist-length hair, straight hair', zh: '及腰长直发', length: 'long', silhouette: 'straight', keys: ['straight hair', 'waist-length', 'waist length', 'very long straight'] },
  { tag: 'long hair, voluminous loose waves', zh: '蓬松大波浪', length: 'long', silhouette: 'waves', keys: ['wavy hair', 'loose waves', 'voluminous waves', 'big waves', 'long wavy'] },
  { tag: 'long hair, spiral ringlets', zh: '长螺旋卷发', length: 'long', silhouette: 'curls', keys: ['curly hair', 'spiral ringlets', 'ringlets', 'spiral curls'] },
  { tag: 'jellyfish cut, short outer hair, long inner hair', zh: '水母层次发', length: 'long', silhouette: 'layered', keys: ['jellyfish cut', 'jellyfish haircut', 'two-tiered hair'] },
  { tag: 'short curly hair, fluffy hair', zh: '蓬松短卷发', length: 'short', silhouette: 'curls', keys: ['short curly', 'short curls', 'fluffy short'] },
  { tag: 'bubble ponytail, long hair', zh: '灯笼泡泡马尾', length: 'long', silhouette: 'ponytail', keys: ['bubble ponytail', 'segmented ponytail'] },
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
  { tag: 'dark brown eyes', zh: '深褐', keys: ['dark brown', 'brown eyes'] },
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
  { tag: 'heterochromia, amber left eye, violet right eye', zh: '左琥珀右紫异瞳', keys: ['heterochromia', 'heterochromatic', 'amber left eye', 'violet right eye'] },
  { tag: 'heterochromia, blue left eye, golden right eye', zh: '左蓝右金异瞳', keys: ['heterochromia', 'blue left eye', 'golden right eye'] },
];

export const EYE_SHAPES: readonly AppearanceTrait[] = [
  { tag: 'large round eyes', zh: '圆润大眼', keys: ['large round eyes', 'round eyes', 'doe eyes'] },
  { tag: 'sharp almond-shaped eyes', zh: '锐利杏眼', keys: ['almond-shaped', 'almond eyes'] },
  { tag: 'tsurime, upturned sharp eyes', zh: '上挑凤眼', keys: ['upturned sharp eyes', 'fox eyes', 'tsurime', 'upturned eyes'] },
  { tag: 'tareme, gentle droopy eyes', zh: '温柔下垂眼', keys: ['tareme', 'droopy eyes', 'downturned eyes'] },
  { tag: 'narrow eyes, straight upper eyelids', zh: '冷淡平直眼', keys: ['narrow eyes', 'straight upper eyelids'] },
  { tag: 'sleepy half-lidded eyes', zh: '慵懒半睁眼', keys: ['half-lidded eyes', 'sleepy eyes'] },
  { tag: 'expressive bright eyes, curved lower eyelids', zh: '灵动杏猫眼', keys: ['expressive bright eyes', 'cat-like eyes', 'cat eyes'] },
  { tag: 'elegant slender eyes, tapered outer corners', zh: '细长丹凤眼', keys: ['slender eyes', 'elongated eyes', 'tapered outer corners'] },
];

export const PUPIL_STYLES: readonly PupilStyleTrait[] = [
  { tag: 'glossy pupils', zh: '清透水润瞳', tier: 'realistic', visibility: 'low', pattern: 'standard', keys: ['plain pupils', 'normal pupils', 'round pupils', 'plain highlights', 'natural highlights', 'simple highlights', 'eye highlights', 'clear pupils', 'clear glossy pupils', 'glossy pupils', 'natural eye highlights'] },
  { tag: 'bright eye highlights', zh: '浓睫高光瞳', tier: 'realistic', visibility: 'low', pattern: 'standard', keys: ['thick dark eyelashes', 'thick eyelashes', 'bright eye highlights'] },
  { tag: 'ringed irises', zh: '明亮轮廓环瞳', tier: 'realistic', visibility: 'medium', pattern: 'standard', keys: ['ringed irises', 'limbal rings'] },
  { tag: 'crystalline irises, concentric rings', zh: '璀璨晶环宝石瞳', tier: 'anime', visibility: 'high', pattern: 'standard', keys: ['crystalline irises', 'concentric rings', 'jewel-like eyes'] },
  { tag: 'star-shaped pupils', zh: '星形瞳', tier: 'anime', visibility: 'high', pattern: 'special', keys: ['star-shaped', 'star pupils'] },
  { tag: 'heart-shaped pupils', zh: '爱心瞳', tier: 'anime', visibility: 'high', pattern: 'special', keys: ['heart-shaped', 'heart pupils'] },
  { tag: 'vertical slit pupils', zh: '猫科竖瞳', tier: 'anime', visibility: 'high', pattern: 'special', keys: ['slit pupils', 'vertical slit'] },
  { tag: 'cross-shaped highlights', zh: '十字星高光瞳', tier: 'anime', visibility: 'medium', pattern: 'special', keys: ['cross-shaped', 'cross highlights'] },
  { tag: 'flower-shaped pupils', zh: '花朵瞳', tier: 'anime', visibility: 'high', pattern: 'special', keys: ['flower-shaped', 'flower pupils', 'floral pupils'] },
  { tag: 'diamond-shaped pupils', zh: '菱形瞳', tier: 'anime', visibility: 'high', pattern: 'special', keys: ['diamond-shaped', 'diamond pupils'] },
  { tag: 'gradient irises', zh: '多层渐变虹膜', tier: 'anime', visibility: 'medium', pattern: 'standard', keys: ['gradient irises', 'layered irises', 'multicolored irises'] },
  { tag: 'vertical oval pupils', zh: '发光竖椭圆瞳', tier: 'anime', visibility: 'high', pattern: 'special', keys: ['vertical oval', 'oval pupils'] },
];

export const SKIN_TONES: readonly SkinToneTrait[] = [
  { tag: 'fair porcelain skin', zh: '瓷白肤', tone: 'fair', keys: ['fair skin', 'fair complexion', 'porcelain skin', 'pale skin'] },
  { tag: 'soft ivory skin', zh: '柔象牙白肤', tone: 'fair', keys: ['ivory skin', 'soft ivory'] },
  { tag: 'warm light skin, natural complexion', zh: '自然暖白肤', tone: 'natural', keys: ['warm light skin', 'natural complexion', 'light skin'] },
  { tag: 'rosy fair skin', zh: '粉嫩冷白肤', tone: 'fair', keys: ['rosy fair skin', 'rosy skin'] },
  { tag: 'healthy sun-kissed skin', zh: '阳光浅麦肤', tone: 'tan', keys: ['sun-kissed', 'light tan'] },
  { tag: 'athletic tanned skin', zh: '运动小麦肤', tone: 'tan', keys: ['athletic tanned', 'tanned skin', 'tan skin'] },
  { tag: 'warm honey tan skin', zh: '暖蜜糖肤', tone: 'tan', keys: ['honey tan', 'honey skin', 'golden tan'] },
  { tag: 'deep bronze skin, athletic complexion', zh: '深古铜肤', tone: 'bronze', keys: ['bronze skin', 'deep bronze', 'dark tan'] },
];

export const FACE_SHAPES: readonly AppearanceTrait[] = [
  { tag: 'round face', zh: '可爱小圆脸', keys: ['round face', 'rounded face'] },
  { tag: 'oval face', zh: '精致鹅蛋脸', keys: ['oval face', 'delicate oval'] },
  { tag: 'sharp jawline', zh: '纤长尖下颌', keys: ['slender face', 'sharp jawline'] },
  { tag: 'high nose bridge', zh: '典雅立体五官', keys: ['aristocratic features', 'high nose bridge'] },
  { tag: 'full cheeks', zh: '饱满柔软脸颊', keys: ['full cheeks', 'soft cheeks'] },
  { tag: 'defined cheekbones', zh: '高颧骨立体脸', keys: ['defined cheekbones', 'high cheekbones'] },
  { tag: 'heart-shaped face', zh: '清秀心形脸', keys: ['heart-shaped face', 'heart face'] },
  { tag: 'angular face', zh: '清冷棱角脸', keys: ['angular face', 'angular features'] },
];

export const BODY_BUILDS: readonly AppearanceTrait[] = [
  { tag: 'delicate slender build', zh: '娇小纤细', keys: ['petite'] },
  { tag: 'slim athletic build', zh: '运动紧致', keys: ['slim athletic', 'toned body'] },
  { tag: 'tall slender figure', zh: '高挑模特型', keys: ['tall slender', 'model-like'] },
  { tag: 'graceful medium build', zh: '匀称优雅', keys: ['medium build', 'graceful medium', 'balanced proportions'] },
  { tag: 'hourglass figure', zh: '沙漏曲线型', keys: ['hourglass'] },
  { tag: 'soft curvaceous build', zh: '柔和丰润型', keys: ['soft curvaceous', 'rounded hips'] },
  { tag: 'lithe dancer build', zh: '轻盈舞者型', keys: ['lithe', 'dancer-like'] },
  { tag: 'compact athletic build', zh: '小巧活力型', keys: ['compact athletic', 'compact build'] },
  { tag: 'mature curvaceous figure', zh: '成熟丰盈型', keys: ['mature curvaceous', 'mature figure'] },
  { tag: 'tall athletic build', zh: '高挑健美型', keys: ['tall athletic', 'broad shoulders'] },
];

export const BUST_SIZES: readonly BustSizeTrait[] = [
  { tag: 'modest breasts', zh: '小巧', bucket: 'small', keys: ['small breasts', 'modest breasts'] },
  { tag: 'slender chest', zh: '纤细', bucket: 'small', keys: ['slender chest', 'small chest'] },
  { tag: 'flat chest', zh: '平胸', bucket: 'small', keys: ['flat chest'] },
  { tag: 'medium breasts', zh: '匀称', bucket: 'medium', keys: ['medium breasts'] },
  { tag: 'large breasts', zh: '丰满', bucket: 'large', keys: ['large breasts', 'busty'] },
  { tag: 'plump breasts', zh: '圆润', bucket: 'large', keys: ['plump breasts', 'full breasts'] },
  { tag: 'huge breasts', zh: '丰盈', bucket: 'large', keys: ['huge breasts', 'very large breasts'] },
];

const SAFE_SMALL_BUST = /^(?:modest breasts|slender chest)$/;

/** 在本地拼图与角色渲染阶段，将上游避审的小胸安全词还原为标准 NAI 小胸标签。 */
export function expandSafeBustTags(tags: readonly string[]): string[] {
  const keys = tags.map(tokenKey);
  let hasBust = keys.includes('small breasts') || BUST_SIZES.some(t => !SAFE_SMALL_BUST.test(t.tag) && keys.includes(t.tag));
  return tags.flatMap((tag, i) => {
    if (!SAFE_SMALL_BUST.test(keys[i])) return [tag];
    if (hasBust) return [];
    hasBust = true;
    return [tag.replace(/(?:modest[\s_]+breasts|slender[\s_]+chest)/i, 'small breasts')];
  });
}

export const HAIR_ACCESSORIES: readonly AppearanceTrait[] = [
  { tag: 'red silk ribbon hair clip', zh: '红丝带发夹', keys: ['silk ribbon', 'ribbon hair clip', 'red ribbon'] },
  { tag: 'pearl hairpin', zh: '珍珠发簪', keys: ['pearl hairpin', 'pearl hair ornament'] },
  { tag: 'black velvet headband', zh: '细黑丝绒发箍', keys: ['velvet headband', 'black headband', 'headband'] },
  { tag: 'large hair ribbon', zh: '后脑大蝴蝶结', keys: ['large hair ribbon', 'back hair ribbon', 'large hair bow'] },
  { tag: 'patterned scrunchie', zh: '印花布艺发圈', keys: ['scrunchie'] },
  { tag: 'silver hair stick', zh: '银色金属发簪', keys: ['hair stick', 'metal hair stick'] },
  { tag: 'colorful hair clips', zh: '彩色侧边发夹', keys: ['snap hair clips', 'colorful hair clips', 'hair clips'] },
  { tag: 'white flower hair ornament', zh: '白花发饰', keys: ['flower hair ornament', 'hair flower', 'floral hair'] },
  { tag: 'butterfly hair clip', zh: '小蝴蝶发夹', keys: ['butterfly hair clip', 'butterfly hair'] },
  { tag: 'twin ribbon hair ties', zh: '对称双丝带发绳', keys: ['twin ribbons', 'ribbon hair ties', 'ribbon ties'] },
  { tag: 'braided hairband', zh: '编织皮质发箍', keys: ['braided hairband', 'braided headband'] },
  { tag: 'golden crescent moon hairpin', zh: '金色新月发夹', keys: ['crescent moon', 'moon hairpin'] },
  { tag: 'plaid ribbon hair bow', zh: '格纹蝴蝶结', keys: ['plaid ribbon', 'plaid hair bow'] },
  { tag: 'tortoiseshell claw hair clip', zh: '玳瑁色抓夹', keys: ['tortoiseshell', 'claw clip', 'hair claw'] },
  { tag: 'mini beret', zh: '侧戴迷你贝雷帽', keys: ['mini beret', 'small beret'] },
  { tag: 'gold chain hair ornament', zh: '精巧金链发饰', keys: ['chain hair ornament', 'hair chain'] },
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

function clipCompact(text: string, max: number): string {
  const clean = text.replace(/[\r\n|]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return clean.slice(0, max - 1).trimEnd() + '…';
}

// 每个片段匹配最长的完整词组，同一角色的同一个特征只计一次。
function classifyTraits<T extends AppearanceTrait>(pool: readonly T[], texts: readonly (string | readonly string[])[]) {
  const keys = pool.flatMap(item => [item.tag, ...item.keys].map(key => ({
    item, key, pattern: new RegExp('\\b' + key.replace(/[- ]/g, '[- ]') + '\\b'),
  }))).sort((a, b) => b.key.length - a.key.length);
  const match = (text: string) => keys.find(k => k.pattern.test(text))?.item;
  const traitsByPerson = texts.map(text => typeof text === 'string' ? [match(text)] : [...new Set(text.map(match))]);
  const matches = traitsByPerson.map(traits => traits.find(Boolean));
  const usage = occupancy(traitsByPerson.flat());
  function pick(limit: number, offset: number, eligible: (item: T) => boolean = () => true): T[] {
    const options = pool.filter(eligible);
    return options.map((item, idx) => ({
      item, used: usage(item), order: (idx + offset) % options.length,
    })).sort((a, b) => a.used - b.used || a.order - b.order).slice(0, limit).map(s => s.item);
  }
  return { matches, pick, usage, traitsByPerson };
}

function occupancy<T>(values: readonly (T | undefined)[]) {
  const counts = new Map<T, number>();
  for (const value of values) {
    if (value !== undefined) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return (value: T) => counts.get(value) ?? 0;
}

export type HairLength = HairStyleTrait['length'];

const LENGTH_PARTS: ReadonlyArray<[HairLength, RegExp]> = [
  ['long', /\b(?:long|(?:waist|hip|floor|back|thigh)[- ]length)\b/],
  ['medium', /\b(?:medium(?![- ](?:brown|blonde?|black|blue|red|copper|green|auburn|gray|grey|purple|pink|dark|light)\b)|(?:shoulder|collarbone)[- ]length)\b/],
  ['short', /\b(?:short|(?:chin|ear)[- ]length)\b/],
];
const MIXED_HAIR = /\b(?:jellyfish[- ](?:cut|haircut)|two[- ]tiered hair)\b|水母头/;

export function isMixedHairLength(pieces: readonly string[]): boolean {
  const parts = pieces.flatMap(piece => tokenKey(piece).split(','));
  const layers = parts.filter(piece => /\b(?:inner|outer) hair$/.test(piece));
  return parts.some(part => MIXED_HAIR.test(part))
    || LENGTH_PARTS.filter(([, re]) => layers.some(piece => re.test(piece))).length > 1;
}

export function explicitHairLength(raw: string): HairLength | undefined {
  const chunks = tokenKey(raw).split(',').map(part => tokenKey(part)
    .replace(/\bhair (?:tied|gathered|pulled|styled|bound|pinned|worn|in)\b.*$/, 'hair'));
  const overall = chunks.filter(part => !(/^medium[- ]/.test(part) && isColorTrait(part.slice(7), 'hair'))
    && /\b(?:hair|bob cut|pixie cut)$/.test(part)
    && !/\b(?:inner|outer|side|front|back|facial|body|arm|leg|pubic|baby) hair$/.test(part));
  return LENGTH_PARTS.find(([, re]) => overall.some(part => re.test(part)))?.[0]
    ?? (chunks.some(part => MIXED_HAIR.test(part)) ? 'long' : undefined)
    ?? (chunks.some(part => /\b(?:pixie|bob)[- ]cut$/.test(part)) ? 'short' : undefined);
}

const TIED_LENGTHS = ([
  ['long', ['braided updo', 'crown braid', 'half updo', 'half-up hair', 'high ponytail', 'low ponytail',
    'loose low ponytail', 'bubble ponytail', 'ponytail', 'twintails', 'high twintails', 'single braid',
    'single thick braid', 'twin braids', 'side braid']],
  ['medium', ['side ponytail', 'low twintails', 'hair bun', 'high bun', 'low bun', 'double buns',
    'single side bun', 'updo', 'asymmetrical updo']],
] as const).flatMap(([length, phrases]) => phrases.map(phrase => ({
  length, phrase, re: new RegExp(`\\b${phrase.replace(/[- ]/g, '[- ]')}s?\\b`),
}))).sort((a, b) => b.phrase.length - a.phrase.length);

export function inferTiedHairAnchor(pieces: readonly string[]): { length: HairLength; tag: `${HairLength} hair`; inferred: boolean } | undefined {
  if (pieces.some(explicitHairLength) || isMixedHairLength(pieces)) return;
  const parts = pieces.flatMap(piece => tokenKey(piece).split(','));
  const text = parts
    .filter(piece => !/\b(?:another['’]s|hair pulling)\b/.test(piece)
      && (!/\b(?:hairpins?|ribbons?|scrunchies?)\b/.test(piece)
        || /\b(?:ponytail|twintails|buns?|braids?|updo)\b/.test(piece) && /\b(?:with|and)\b/.test(piece)));
  const match = TIED_LENGTHS.find(({ re }) => text.some(piece => re.test(piece)));
  if (match) return { length: match.length, tag: `${match.length} hair`, inferred: true };
}

// 保留外貌池与已有调用方对旧式独立长度词和模板长度的识别。
export function hairLength(raw: string, style?: HairStyleTrait): HairLength | undefined {
  const text = tokenKey(raw);
  const legacy = text.split(',').filter(part => !/\b(?:bangs|fringe|sidelocks|sideburns|strands|locks|tips|ends)\b/.test(part)).join(',');
  return explicitHairLength(raw) ?? LENGTH_PARTS.find(([, re]) => re.test(legacy))?.[0]
    ?? (/\b(?:hime[- ]cut|twin drills)\b/.test(text) ? 'long' : style?.length);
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
  const { identities, bodies, worldId } = input;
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
  const offset = girlCount * 3;

  // 人物外貌多样性不受世界观/时代限制，全量平等开放自然与高辨识日漫发色、瞳色、瞳孔与肤色；仅服装与场景受时代约束。
  const quota = (ratio: number) => Math.max(1, Math.ceil((girlCount + 1) * ratio));
  const colors = classifyTraits([...HAIR_COLORS_FANTASY, ...HAIR_COLORS_MODERN], hairTexts);
  const eyes = classifyTraits([...EYE_COLORS_FANTASY, ...EYE_COLORS_MODERN], eyeTexts);
  const styles = classifyTraits(HAIR_STYLES, hairTexts);
  const pupilTexts = eyeTexts.map(text => text.split(/[,，;；]+/));
  const standardPupils = classifyTraits(PUPIL_STYLES.filter(t => t.pattern === 'standard'), pupilTexts);
  const specialPupils = classifyTraits(PUPIL_STYLES.filter(t => t.pattern === 'special'), pupilTexts);
  const skins = classifyTraits(SKIN_TONES, bodyTexts);
  const busts = classifyTraits(BUST_SIZES, bodyTexts);
  const lengths = occupancy(hairTexts.map((text, i) => hairLength(text, styles.matches[i])));
  const silhouettes = occupancy(styles.matches.map(t => t?.silhouette));
  const tones = occupancy(skins.matches.map(t => t?.tone));
  const colorQuota = Math.min(2, quota(0.25));
  const isNaturalHair = (t: HairColorTrait) => HAIR_COLORS_MODERN.includes(t);
  const isNaturalEye = (t: AppearanceTrait) => EYE_COLORS_MODERN.includes(t);
  const hideNaturalHair = colors.matches.filter(t => t && isNaturalHair(t)).length >= colorQuota;
  const hideNaturalEyes = eyes.matches.filter(t => t && isNaturalEye(t)).length >= colorQuota;
  const hideLong = lengths('long') >= quota(0.4);
  const hideFair = tones('fair') >= quota(0.4);
  const hidePlain = standardPupils.traitsByPerson.filter(traits => traits.some(t => t?.visibility === 'low')).length >= quota(0.2);
  const specialRatio = specialPupils.matches.filter(Boolean).length / Math.max(1, girlCount);
  const specialLimit = specialRatio >= 0.4 ? 0 : specialRatio < 0.35 ? 2 : 1;

  const naturalHair = hideNaturalHair ? [] : colors.pick(2, offset, t => isNaturalHair(t) && !colors.usage(t));
  const hairColors = [
    ...colors.pick(6 - naturalHair.length, offset + 1, t => !isNaturalHair(t)),
    ...naturalHair,
  ];

  const allowedLength = (t: HairStyleTrait) => !hideLong || t.length !== 'long';
  const minSilhouetteCount = Math.min(...HAIR_STYLES.filter(allowedLength).map(t => silhouettes(t.silhouette)));
  const hairStyles = (['short', 'medium', 'long'] as const).flatMap((length, i) =>
    styles.pick(length === 'long' ? 3 : 2, offset + i, t =>
      allowedLength(t) && t.length === length
      && (silhouettes(t.silhouette) < quota(0.3) || silhouettes(t.silhouette) === minSilhouetteCount)));

  const bangs = classifyTraits(BANGS_STYLES, hairTexts).pick(4, offset);
  const naturalEyes = hideNaturalEyes ? [] : eyes.pick(1, offset, t => isNaturalEye(t) && !eyes.usage(t));
  const eyeColors = [
    ...eyes.pick(5 - naturalEyes.length, offset + 1, t => !isNaturalEye(t)),
    ...naturalEyes,
  ];
  const eyeShapes = classifyTraits(EYE_SHAPES, eyeTexts).pick(3, offset + 1);
  const pupilStyles = [
    ...standardPupils.pick(4 - specialLimit, hidePlain ? 2 : offset, t => !hidePlain || t.visibility !== 'low'),
    ...specialPupils.pick(specialLimit, offset + 2),
  ];
  const skinTones = [
    ...skins.pick(2, offset, t => t.tone === 'natural' || (!hideFair && t.tone === 'fair')),
    ...skins.pick(2, offset + 1, t => t.tone === 'tan' || t.tone === 'bronze'),
  ];
  const faceShapes = classifyTraits(FACE_SHAPES, bodyTexts).pick(3, offset);
  const bodyBuilds = classifyTraits(BODY_BUILDS, bodyTexts).pick(3, offset + 1);
  const bustCounts = occupancy(busts.matches.map(t => t?.bucket));
  const bustProfiles = [
    { bucket: 'small', label: '纤细/运动/少女感' },
    { bucket: 'medium', label: '匀称优雅' },
    { bucket: 'large', label: '御姐/熟女/丰满' },
  ] as const;
  const bustQuota = Math.min(2, quota(0.3));
  const minBustCount = Math.min(...bustProfiles.map(t => bustCounts(t.bucket)));
  const bustSuggestions = bustProfiles
    .filter(t => bustCounts(t.bucket) < bustQuota || bustCounts(t.bucket) === minBustCount)
    .sort((a, b) => bustCounts(a.bucket) - bustCounts(b.bucket))
    .map(({ bucket, label }) => `${label}→${busts.pick(3, 0, t => t.bucket === bucket).map(t => t.tag).join(' / ')}`);
  const hairAccs = classifyTraits(HAIR_ACCESSORIES, extraTexts).pick(4, offset);
  const faceExtras = classifyTraits(FACE_AND_JEWELRY_EXTRAS, extraTexts).pick(4, offset + 2);

  const lines: string[] = [];
  if (girlEntries.length > 0) {
    lines.push(`【同世界已建档女角外貌总表（${worldId} 共 ${girlEntries.length} 位；老角色严禁重发或篡改 body，新角色须避免与下列组合撞脸）】`);
    for (const { id, name, body } of girlEntries) {
      const parts = [
        body.hair && clipCompact(body.hair, 52),
        body.eyes && clipCompact(body.eyes, 42),
        body.body && clipCompact(body.body, 42),
        body.extra && clipCompact(body.extra, 38),
      ].filter(Boolean);
      lines.push(`- ${id} ${name} (${body.source}): ${parts.join(' | ')}`);
    }
  }

  const hidden = [hideNaturalHair && '自然黑/棕发', hideNaturalEyes && '自然黑/棕/琥珀瞳', hideLong && '长发',
    hideFair && '白皙肤色', hidePlain && '低可见瞳孔', specialLimit === 0 && '特殊花纹瞳'].filter(Boolean);
  const note = hidden.length ? '已隐藏饱和项：' + hidden.join('、') + '；' : '';
  lines.push('【新女角 8 维未占用特征建议池（原文已写绝对优先；' + note + '外貌发色/瞳色/瞳孔/肤色不受世界观时代限制，可大胆多样化，仅服装与场景须遵循时代；新建档必填满 hair/eyes/body/extra 4 槽，全部必须用纯英文短 tag，严禁中文）】');
  lines.push('发色与瞳色大胆岔开不拘时代，特殊花纹瞳留给约 30%~40% 角色点缀即可。');
  lines.push(`- 发色: ${hairColors.map(t => t.tag).join(' / ')}`);
  lines.push(`- 发型(短/中/长): ${hairStyles.map(t => t.tag).join(' / ')}`);
  lines.push(`- 刘海: ${bangs.map(t => t.tag).join(' / ')}`);
  lines.push(`- 瞳色: ${eyeColors.map(t => t.tag).join(' / ')}`);
  lines.push(`- 眼型: ${eyeShapes.map(t => t.tag).join(' / ')}`);
  lines.push(`- 瞳孔样式: ${pupilStyles.map(t => t.tag).join(' / ')}`);
  lines.push(`- 肤色: ${skinTones.map(t => t.tag).join(' / ')}`);
  lines.push(`- 脸型: ${faceShapes.map(t => t.tag).join(' / ')}`);
  lines.push(`- 体型: ${bodyBuilds.map(t => t.tag).join(' / ')}`);
  lines.push(`- 胸型(按人设选配并全书错开，禁全员撞号): ${bustSuggestions.join('，')}`);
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
const EYE_SHAPE_RE = /\b(?:doe eyes|round eyes|almond|tsurime|fox eyes|upturned sharp eyes|upturned|expressive bright eyes|tareme|droopy|downturned|narrow eyes|half[- ]lidded|sleepy eyes|cat[- ]like eyes|cat eyes|slender eyes|elongated eyes|tapered outer|eyelids?)\b/i;
const EYE_PUPIL_RE = /\b(?:pupils?|irises?|iris|eyelash(?:es)?|highlights?|limbal|ringed|concentric|jewel[- ]like|crystalline|star[- ]shaped|heart[- ]shaped|slit|cross[- ]shaped|flower[- ]shaped|diamond[- ]shaped|gradient)\b/i;

const BODY_AGE_RE = /\b(?:young woman|adult woman|mature woman|late teens|early 20s|mid[- ]20s|20s|30s|youthful|mature man|young man|adult man|middle[- ]aged|elderly)\b|^mature$/i;
const BODY_SKIN_RE = /\b(?:skin|complexion|tanned|tan|sun[- ]kissed|porcelain|ivory|bronze|fair|pale)\b/i;
const BODY_FACE_RE = /\b(?:face|jawline|jaw|cheekbones?|cheeks?|chin|nose bridge|features)\b/i;
const BODY_BUILD_RE = /\b(?:build|figure|stature|petite|slender|slim|athletic|toned|tall|short|curvy|curvaceous|hourglass|lithe|dancer|waist|hips?|legs?|shoulders?|proportions)\b/i;
const BODY_BUST_RE = /\b(?:(?:(?:(?:very[- ])?large|small|modest|medium|plump|full|huge)[- ])?breasts?|(?:slender|small|flat)[- ]chest|busty)\b/i;

const EXTRA_GLASSES_RE = /\b(?:glasses|spectacles|eyewear|frames?|semi[- ]rimless|half[- ]rim)\b/i;
const EXTRA_HAIR_ACC_RE = /\b(?:hairpin|hair clip|hairband|headband|ribbon|bow|scrunchie|hair stick|hair ornament|hair flower|beret|hair chain|claw clip|hair ties?)\b/i;
const EXTRA_LIP_RE = /\b(?:lipstick|lip gloss|lips)\b/i;

function classifyFragment(slot: 'hair' | 'eyes' | 'body' | 'extra', raw: string): string[] {
  const key = tokenKey(raw);
  const dims: string[] = [];
  if (slot === 'hair') {
    if (HAIR_COLOR_RE.test(key)) dims.push('color');
    if (HAIR_LENGTH_RE.test(key) || hairLength(key)) dims.push('length');
    if (HAIR_BANGS_RE.test(key)) dims.push('bangs');
    if (HAIR_STYLE_RE.test(key) || /\bstraight\b.*\bhair\b/.test(key)) dims.push('style');
  } else if (slot === 'eyes') {
    if (EYE_COLOR_RE.test(key)) dims.push('color');
    if (EYE_SHAPE_RE.test(key)) dims.push('shape');
    if (EYE_PUPIL_RE.test(key)) dims.push('pupil');
  } else if (slot === 'body') {
    if (BODY_AGE_RE.test(key)) dims.push('age');
    if (BODY_SKIN_RE.test(key)) dims.push('skin');
    if (BODY_FACE_RE.test(key)) dims.push('face');
    if (BODY_BUILD_RE.test(key.replace(BODY_BUST_RE, ''))) dims.push('build');
    if (BODY_BUST_RE.test(key)) dims.push('bust');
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

  // 旧档可能把骨架与胸型写成同一句。只在其中一个维度被覆盖时拆开连写片段。
  const previous = slot === 'body' && nextDims.has('build') !== nextDims.has('bust')
    ? oldParts.flatMap(part => {
      const pair = part.match(/^(.+?)\s+(?:with|and)\s+(.+)$/i);
      if (!pair) return [part];
      const fragments = pair.slice(1);
      const [first, second] = fragments.map(fragment => classifyFragment('body', fragment));
      return (first.includes('build') && second.includes('bust') || first.includes('bust') && second.includes('build'))
        ? fragments : [part];
    })
    : oldParts;
  for (const part of previous) {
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
    if (dims.some(d => nextDims.has(d))) {
      if (slot === 'hair' && dims.includes('color') && nextDims.has('color')) {
        for (const [dim, pattern] of hairFeatures) {
          const match = k.match(pattern);
          if (!nextDims.has(dim) && match && !seenKeys.has(match[0] + ' hair')) {
            result.push(match[0] + ' hair');
            seenKeys.add(match[0] + ' hair');
          }
        }
      }
      continue;
    }
    seenKeys.add(k);
    result.push(part);
  }

  return result.join(', ');
}

const hairFeatures = [
  ['length', /\b(?:(?:very |extra )?long|medium|short|(?:waist|shoulder|hip|chin)[- ]length)\b/],
  ['style', /\b(?:straight|wavy|curly|layered|flowing)\b/],
] as const;

type LookSlot = 'hair' | 'eyes' | 'body' | 'extra';
type Dimension = keyof NonNullable<BodyRecord['dimensionSources']>;
export const dimensions = ['hairColor', 'hairStyle', 'hairLength', 'eyeColor', 'eyeShape', 'build', 'extra'] as const;

export function appearanceDimensions(slot: LookSlot, tag: string): Dimension[] {
  const dims = classifyFragment(slot, tag);
  if (slot === 'extra') return ['extra'];
  if (slot === 'body') return dims.includes('build') ? ['build'] : [];
  if (slot === 'eyes') return dimensions.filter(d => d === 'eyeColor' && dims.includes('color')
    || d === 'eyeShape' && dims.includes('shape'));
  return dimensions.filter(d => d === 'hairColor' && dims.includes('color')
    || d === 'hairStyle' && (dims.includes('style') || hairFeatures[1][1].test(tokenKey(tag)))
    || d === 'hairLength' && (dims.includes('length') || hairFeatures[0][1].test(tokenKey(tag))));
}

// Split a compound hair tag only when one of its dimensions is already locked.
export function unlockedAppearanceParts(slot: LookSlot, tag: string, sources: NonNullable<BodyRecord['dimensionSources']>) {
  const dims = appearanceDimensions(slot, tag);
  if (!dims.some(dim => sources[dim] === 'explicit')) return [tag];
  if (slot !== 'hair' || dims.every(dim => sources[dim] === 'explicit')) return [];
  const parts: string[] = [];
  let remainder = tokenKey(tag);
  for (const [dim, pattern] of hairFeatures) {
    const feature = remainder.match(pattern);
    if (!feature) continue;
    const key = dim === 'length' ? 'hairLength' : 'hairStyle';
    if (sources[key] !== 'explicit') parts.push(feature[0] + ' hair');
    remainder = remainder.replace(pattern, '').replace(/\s+/g, ' ').trim();
  }
  if (sources.hairColor !== 'explicit' && HAIR_COLOR_RE.test(remainder)) parts.push(remainder);
  return parts;
}

export function stableIndex(seed: string, size: number) {
  let hash = 2166136261;
  for (const ch of seed) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  return (hash >>> 0) % size;
}

const families: Record<string, RegExp> = {
  black: /\b(?:black|charcoal|ebony)\b/, brown: /\b(?:brown|chestnut|espresso|chocolate|caramel)\b/,
  blonde: /\b(?:blonde?|golden|platinum)\b/, silver: /\b(?:silver|white|gr[ae]y)\b/,
  blue: /\b(?:blue|navy|sapphire)\b/, green: /\b(?:green|emerald)\b/, violet: /\b(?:violet|purple|amethyst)\b/,
  wavy: /\b(?:wavy|waves)\b/, curly: /\b(?:curly|curls|ringlets)\b/,
};

type Fragments = Partial<Record<LookSlot, string | readonly string[]>>;
export function inferFallbackAppearance({ worldId, characterId, occupiedAppearances, explicitFragments = {} }: {
  worldId: string; characterId: string; occupiedAppearances: readonly Fragments[]; explicitFragments?: Fragments;
}): BodyRecord {
  const dimensionSources: NonNullable<BodyRecord['dimensionSources']> = {};
  const result: BodyRecord = { hair: '', eyes: '', body: '', extra: '', source: 'inferred', dimensionSources };
  const seed = worldId + '|' + characterId;
  const fill = (slot: LookSlot, dim: Dimension, pool: string[]) => {
    if (dimensionSources[dim]) return;
    const occupied = occupiedAppearances.map(a => String(a[slot] ?? '').toLowerCase()).join(', ');
    const free = pool.filter(tag => {
      const first = tag.split(' ')[0];
      return dim === 'extra' ? !occupied.includes(tag.split(' ')[1]) : !(families[first]?.test(occupied) ?? occupied.includes(first));
    });
    const choices = free.length ? free : pool;
    const tag = choices[stableIndex(seed, choices.length)];
    result[slot] = [result[slot], tag].filter(Boolean).join(', ');
    dimensionSources[dim] = 'inferred';
  };
  for (const slot of ['hair', 'eyes', 'body', 'extra'] as const) {
    const tags = String(explicitFragments[slot] ?? '').split(/[,，;；\n]/).map(t => t.trim())
      .filter(t => /^[ -~]+$/.test(t) && /[a-z]/i.test(t));
    result[slot] = tags.join(', ');
    for (const tag of tags) for (const dim of appearanceDimensions(slot, tag)) dimensionSources[dim] = 'explicit';
  }
  fill('hair', 'hairColor', ['black hair', 'brown hair', 'blonde hair', 'auburn hair', 'silver hair', 'blue hair']);
  fill('hair', 'hairLength', ['long hair', 'medium hair', 'short hair']);
  fill('hair', 'hairStyle', ['straight hair', 'wavy hair', 'curly hair', 'layered hair', 'tousled hair']);
  fill('eyes', 'eyeColor', ['brown eyes', 'blue eyes', 'green eyes', 'amber eyes', 'gray eyes', 'violet eyes', 'hazel eyes']);
  fill('eyes', 'eyeShape', ['almond eyes', 'round eyes', 'upturned eyes']);
  fill('body', 'build', ['slender build', 'athletic build', 'curvy figure']);
  fill('extra', 'extra', ['pearl earrings', 'star hairpin', 'round glasses', 'silver earrings', 'ribbon hairclip']);
  return result;
}

const HAIR_CONTOUR_RE = /(?:^| )(?:(?:straight|wavy|curly|coily|braided|tied|layered|tousled|fluffy|flowing|sleek|messy|spiky|silky|loose) hair|bob(?: cut)?|(?:hime|pixie|wolf|jellyfish|bowl|buzz) cut|flipped ends|outward curls|spiral ringlets|ringlets|loose waves|voluminous waves|pony ?tails?|twin ?tails?|twin ?drills?|pig ?tails?|braids?|buns?|updo|half[- ]up(?:do)?|hair down|one side up|two side up|chignon|dreadlocks|afro)$/;
const HAIRLESS_RE = /\b(?:bald|shaved head|no hair)\b/;
const BANGS_ONLY_RE = /\b(?:bangs?|fringe|sidelocks?|ahoge)\b/;

export function hasHairContour(hair: string): boolean {
  const parts = hair.split(/[,，;；\n]+/).map(s => tokenKey(s).replace(/[-_\s]+/g, ' ').trim()).filter(Boolean);
  if (!parts.length) return true;
  if (parts.some(p => HAIRLESS_RE.test(p))) return true;
  return parts.some(p => {
    if (BANGS_ONLY_RE.test(p) && !/\b(?:hair|bob|cut|ponytail|twintails|braid|bun|updo|waves|curls|ringlets)\b/.test(p)) {
      return false;
    }
    return HAIR_CONTOUR_RE.test(p) || HAIR_STYLES.some(style => style.keys.some(k => p.includes(tokenKey(k))));
  });
}

export function ensureHairContour(hair: string): string {
  const parts = hair.split(/[,，;；\n]+/).map(s => s.trim()).filter(Boolean);
  if (!parts.length) return hair.trim();
  const validEn = parts.filter(p => /[a-z]{2,}/i.test(p) && !/\b[cwse]\d+\b/i.test(p));
  if (validEn.length < 2) return hair.trim();
  const hasBangs = validEn.some(p => BANGS_ONLY_RE.test(tokenKey(p)));
  const hasLength = validEn.some(p => /\b(?:(?:very |extra )?(?:long|short)|medium|(?:shoulder|collarbone|waist|hip|chin)[- ]length) hair\b/i.test(tokenKey(p)));
  if (!hasBangs || !hasLength || hasHairContour(validEn.join(', '))) return hair.trim();
  return `${hair.trim()}, straight hair`;
}

export function normalizeAppearanceForRender(tags: readonly string[]): string[] {
  return tags.map(tag => tag.replace(/\bloose low ponytail\b/gi, 'low ponytail')
    .replace(/\bpetite(?: slender)?(?= (?:build|figure|body|physique|stature)\b|$|,)/gi, 'slender'));
}
