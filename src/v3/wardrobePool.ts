import type { GenderKind, OutfitPreset, WardrobeRecord, WardrobeWearState, WorldEra, WorldRecord } from './types';

export type WardrobeEraKey = 'modern' | 'ancient_wuxia' | 'medieval_fantasy' | 'scifi';
export type WardrobeOccasion = 'daily' | 'school' | 'work' | 'gym' | 'home' | 'sleep' | 'formal';

export interface WardrobeTemplate {
  id: string;
  era: WardrobeEraKey;
  gender: 'girl' | 'boy';
  occasion: WardrobeOccasion;
  name: string;
  primaryColor: string;
  silhouette: string;
  outer?: string;
  dress?: string;
  top?: string;
  bottom?: string;
  legwear?: string;
  footwear?: string;
  accessory?: string;
  wear?: WardrobeWearState;
}

/**
 * 本地分时代、分场合原型穿搭库（~44 套）。
 * 设计原则：
 * 1. 严格遵循世界观时代（与人物外貌自由多样化形成清晰边界）；
 * 2. 拉开主色、轮廓、连体/分体、领型与材质，防止全书角色穿成同一家服装店；
 * 3. 全英文高识别 NAI V4.5 标签，支持单角色无描写零留白补全与多人同框防撞衫。
 */
export const WARDROBE_TEMPLATES: readonly WardrobeTemplate[] = [
  // ==================== MODERN · GIRL · DAILY (14 套，主色与廓形全面错开) ====================
  {
    id: 'MG_D01', era: 'modern', gender: 'girl', occasion: 'daily', name: '米白针织开衫常服',
    primaryColor: 'cream', silhouette: 'cardigan_pleated_skirt',
    outer: 'cream cable-knit cardigan', top: 'white collared blouse', bottom: 'camel pleated midi skirt',
    legwear: 'sheer black tights', footwear: 'brown leather loafers',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_D02', era: 'modern', gender: 'girl', occasion: 'daily', name: '浅蓝风衣日常装',
    primaryColor: 'light blue', silhouette: 'trench_skirt',
    outer: 'light blue belted trench coat', top: 'white ribbed turtleneck sweater', bottom: 'charcoal wool mini skirt',
    legwear: 'black opaque tights', footwear: 'brown leather ankle boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_D03', era: 'modern', gender: 'girl', occasion: 'daily', name: '酒红毛衣牛仔裤装',
    primaryColor: 'burgundy', silhouette: 'sweater_jeans',
    top: 'burgundy ribbed v-neck sweater', bottom: 'dark indigo high-waisted jeans',
    footwear: 'white canvas sneakers', accessory: 'thin brown leather belt',
  },
  {
    id: 'MG_D04', era: 'modern', gender: 'girl', occasion: 'daily', name: '墨绿格纹背带裙装',
    primaryColor: 'dark green', silhouette: 'pinafore_dress',
    dress: 'dark green plaid pinafore dress', top: 'ivory puff-sleeve blouse',
    legwear: 'white knee-high socks', footwear: 'black mary janes',
  },
  {
    id: 'MG_D05', era: 'modern', gender: 'girl', occasion: 'daily', name: '灰黑机车短夹克装',
    primaryColor: 'black', silhouette: 'cropped_jacket_pants',
    outer: 'black cropped leather jacket', top: 'heather gray fitted knit top', bottom: 'black cargo pants',
    footwear: 'black lace-up combat boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_D06', era: 'modern', gender: 'girl', occasion: 'daily', name: '鹅黄碎花连衣裙',
    primaryColor: 'yellow', silhouette: 'sundress',
    dress: 'pale yellow floral wrap sundress', footwear: 'beige strappy sandals', accessory: 'woven straw shoulder bag',
  },
  {
    id: 'MG_D07', era: 'modern', gender: 'girl', occasion: 'daily', name: '雾紫卫衣运动百褶装',
    primaryColor: 'lavender', silhouette: 'hoodie_shorts',
    top: 'lavender oversized pullover hoodie', bottom: 'charcoal denim shorts',
    legwear: 'white crew socks', footwear: 'gray running sneakers',
  },
  {
    id: 'MG_D08', era: 'modern', gender: 'girl', occasion: 'daily', name: '藏青西装马甲学院常服',
    primaryColor: 'navy', silhouette: 'vest_trousers',
    outer: 'navy tailored sweater vest', top: 'crisp white button-down shirt', bottom: 'beige wide-leg trousers',
    footwear: 'dark brown oxford shoes',
    wear: { outerClosure: 'closed', outerPlacement: 'worn' },
  },
  {
    id: 'MG_D09', era: 'modern', gender: 'girl', occasion: 'daily', name: '水洗牛仔外套长裙装',
    primaryColor: 'denim blue', silhouette: 'denim_long_skirt',
    outer: 'light wash cropped denim jacket', top: 'white striped cotton t-shirt', bottom: 'off-white tiered long skirt',
    footwear: 'white low-top sneakers',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_D10', era: 'modern', gender: 'girl', occasion: 'daily', name: '珊瑚粉露肩针织裙',
    primaryColor: 'pink', silhouette: 'knit_dress',
    dress: 'soft pink off-shoulder fitted knit dress', legwear: 'sheer beige pantyhose', footwear: 'cream low-heel pumps',
  },
  {
    id: 'MG_D11', era: 'modern', gender: 'girl', occasion: 'daily', name: '橄榄绿工装衬衫裙装',
    primaryColor: 'olive', silhouette: 'utility_shirt_skirt',
    outer: 'olive green utility overshirt', top: 'black fitted tank top', bottom: 'khaki a-line midi skirt',
    footwear: 'tan suede ankle boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn', sleeves: 'rolled' },
  },
  {
    id: 'MG_D12', era: 'modern', gender: 'girl', occasion: 'daily', name: '焦糖大衣高领针织装',
    primaryColor: 'brown', silhouette: 'wool_coat_pants',
    outer: 'camel double-breasted wool coat', top: 'black ribbed turtleneck', bottom: 'plaid tailored trousers',
    footwear: 'black chelsea boots', accessory: 'cream cashmere scarf',
    wear: { outerClosure: 'closed', outerPlacement: 'worn' },
  },

  // ==================== MODERN · GIRL · SCHOOL / WORK / GYM / HOME / SLEEP / FORMAL ====================
  {
    id: 'MG_S01', era: 'modern', gender: 'girl', occasion: 'school', name: '藏青西式校服',
    primaryColor: 'navy', silhouette: 'school_blazer',
    outer: 'navy blue tailored school blazer', top: 'white collared school shirt', bottom: 'gray plaid pleated mini skirt',
    legwear: 'navy blue knee-high socks', footwear: 'brown leather school loafers', accessory: 'red ribbon tie',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_S02', era: 'modern', gender: 'girl', occasion: 'school', name: '白蓝水手校服',
    primaryColor: 'white', silhouette: 'sailor_uniform',
    top: 'white short-sleeve sailor blouse with navy collar', bottom: 'navy pleated school skirt',
    legwear: 'white ankle socks', footwear: 'black leather loafers', accessory: 'red neckerchief',
  },
  {
    id: 'MG_S03', era: 'modern', gender: 'girl', occasion: 'school', name: '浅灰针织毛衣校服',
    primaryColor: 'gray', silhouette: 'school_cardigan',
    outer: 'light gray knit school cardigan', top: 'white short-sleeve school shirt', bottom: 'dark red plaid pleated skirt',
    legwear: 'black thigh-high socks', footwear: 'brown loafers', accessory: 'navy bow tie',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_W01', era: 'modern', gender: 'girl', occasion: 'work', name: '深灰职场西装套裙',
    primaryColor: 'charcoal', silhouette: 'office_suit_skirt',
    outer: 'charcoal tailored blazer', top: 'ivory silk V-neck blouse', bottom: 'charcoal knee-length pencil skirt',
    legwear: 'sheer black pantyhose', footwear: 'black pointed-toe heels',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_W02', era: 'modern', gender: 'girl', occasion: 'work', name: '米杏通勤衬衫长裤装',
    primaryColor: 'beige', silhouette: 'office_blouse_pants',
    top: 'light blue satin bow-tie blouse', bottom: 'beige high-waisted tailored slacks',
    footwear: 'nude kitten heels', accessory: 'slim black leather belt',
  },
  {
    id: 'MG_G01', era: 'modern', gender: 'girl', occasion: 'gym', name: '藏青条纹运动装',
    primaryColor: 'navy', silhouette: 'tracksuit_shorts',
    outer: 'navy zip-up track jacket with white stripes', top: 'white athletic t-shirt', bottom: 'navy athletic shorts',
    legwear: 'white sport crew socks', footwear: 'white running shoes',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_H01', era: 'modern', gender: 'girl', occasion: 'home', name: '浅杏针织居家服',
    primaryColor: 'beige', silhouette: 'home_lounge',
    top: 'oversized soft beige cotton t-shirt', bottom: 'light gray soft lounge shorts',
    footwear: 'fluffy cream indoor slippers',
  },
  {
    id: 'MG_P01', era: 'modern', gender: 'girl', occasion: 'sleep', name: '浅蓝条纹睡衣套装',
    primaryColor: 'light blue', silhouette: 'pajama_set',
    top: 'pastel blue striped button-up pajama shirt', bottom: 'matching pastel blue striped pajama pants',
  },
  {
    id: 'MG_F01', era: 'modern', gender: 'girl', occasion: 'formal', name: '深蓝露背晚礼服',
    primaryColor: 'navy', silhouette: 'evening_gown',
    dress: 'midnight blue satin halter evening gown', footwear: 'silver strappy high heels', accessory: 'delicate silver pendant necklace',
  },

  // ==================== MODERN · BOY ====================
  {
    id: 'MB_D01', era: 'modern', gender: 'boy', occasion: 'daily', name: '深灰夹克白T常服',
    primaryColor: 'charcoal', silhouette: 'bomber_trousers',
    outer: 'charcoal minimalist zip jacket', top: 'white crew-neck cotton t-shirt', bottom: 'black slim tapered trousers',
    footwear: 'white leather sneakers',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MB_D02', era: 'modern', gender: 'boy', occasion: 'daily', name: '藏青连帽卫衣牛仔装',
    primaryColor: 'navy', silhouette: 'hoodie_jeans',
    top: 'navy heavyweight pullover hoodie', bottom: 'dark wash straight jeans',
    footwear: 'gray athletic sneakers',
  },
  {
    id: 'MB_D03', era: 'modern', gender: 'boy', occasion: 'daily', name: '米褐格子衬衫休闲装',
    primaryColor: 'brown', silhouette: 'overshirt_chinos',
    outer: 'brown plaid flannel overshirt', top: 'heather gray cotton tee', bottom: 'khaki chino pants',
    footwear: 'brown suede sneakers',
    wear: { outerClosure: 'open', outerPlacement: 'worn', sleeves: 'rolled' },
  },
  {
    id: 'MB_S01', era: 'modern', gender: 'boy', occasion: 'school', name: '深蓝学院西装校服',
    primaryColor: 'navy', silhouette: 'school_blazer_boy',
    outer: 'navy school blazer', top: 'white collared button-down shirt', bottom: 'charcoal school trousers',
    footwear: 'black leather loafers', accessory: 'striped navy necktie',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MB_W01', era: 'modern', gender: 'boy', occasion: 'work', name: '深蓝商务西装',
    primaryColor: 'navy', silhouette: 'business_suit',
    outer: 'tailored dark navy suit jacket', top: 'crisp white dress shirt', bottom: 'matching dark navy dress trousers',
    footwear: 'polished black dress shoes', accessory: 'burgundy silk necktie',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MB_H01', era: 'modern', gender: 'boy', occasion: 'home', name: '浅灰居家T恤长裤',
    primaryColor: 'gray', silhouette: 'home_lounge_boy',
    top: 'soft light gray cotton t-shirt', bottom: 'navy drawstring cotton lounge pants',
  },

  // ==================== ANCIENT_WUXIA (古风 / 武侠 / 仙侠) ====================
  {
    id: 'AG_D01', era: 'ancient_wuxia', gender: 'girl', occasion: 'daily', name: '月白青莲齐胸襦裙',
    primaryColor: 'white', silhouette: 'hanfu_ruqun',
    outer: 'sheer pale cyan silk long beizi robe', dress: 'moon-white and celadon embroidered chest-high hanfu dress',
    footwear: 'white embroidered cloth shoes', accessory: 'flowing pale cyan silk pibo ribbon',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'AG_D02', era: 'ancient_wuxia', gender: 'girl', occasion: 'daily', name: '绯红玄黑侠女劲装',
    primaryColor: 'crimson', silhouette: 'wuxia_martial',
    top: 'crimson cross-collar martial arts tunic with black trim', bottom: 'black pleated riding skirt over dark trousers',
    footwear: 'black leather martial boots', accessory: 'black embroidered leather waist sash',
  },
  {
    id: 'AG_D03', era: 'ancient_wuxia', gender: 'girl', occasion: 'daily', name: '藕粉织锦交领袄裙',
    primaryColor: 'pink', silhouette: 'hanfu_aoqun',
    top: 'dusty pink jacquard cross-collar hanfu jacket', bottom: 'cream gold-woven pleated mamian skirt',
    footwear: 'pink embroidered silk slippers', accessory: 'jade waist pendant',
  },
  {
    id: 'AG_D04', era: 'ancient_wuxia', gender: 'girl', occasion: 'daily', name: '翠绿竹纹广袖纱裙',
    primaryColor: 'green', silhouette: 'xianxia_wide_sleeve',
    dress: 'jade green wide-sleeve silk xianxia robe with bamboo embroidery',
    footwear: 'white silk embroidered shoes', accessory: 'white silk waist sash with jade tassel',
  },
  {
    id: 'AG_D05', era: 'ancient_wuxia', gender: 'girl', occasion: 'daily', name: '黛紫云纹贵女华服',
    primaryColor: 'purple', silhouette: 'noble_hanfu',
    outer: 'deep plum velvet cloud-pattern short cape', dress: 'lavender silk layered cross-collar hanfu gown',
    footwear: 'embroidered plum silk shoes',
    wear: { outerClosure: 'closed', outerPlacement: 'worn' },
  },
  {
    id: 'AB_D01', era: 'ancient_wuxia', gender: 'boy', occasion: 'daily', name: '青灰竹影文士长袍',
    primaryColor: 'teal', silhouette: 'scholar_robe',
    dress: 'slate blue-green wide-sleeve cross-collar hanfu robe', footwear: 'black cloth scholar boots',
    accessory: 'dark navy silk waist sash with jade pendant',
  },
  {
    id: 'AB_D02', era: 'ancient_wuxia', gender: 'boy', occasion: 'daily', name: '玄墨滚边侠客劲装',
    primaryColor: 'black', silhouette: 'wuxia_boy_martial',
    top: 'black silver-trimmed cross-collar martial jacket', bottom: 'charcoal fitted martial trousers',
    footwear: 'black wrapped martial boots', accessory: 'dark leather bracers and waist belt',
  },

  // ==================== MEDIEVAL_FANTASY (中世纪 / 西幻) ====================
  {
    id: 'FG_D01', era: 'medieval_fantasy', gender: 'girl', occasion: 'daily', name: '深蓝星纹法师袍',
    primaryColor: 'navy', silhouette: 'mage_robe',
    outer: 'midnight blue gold-trimmed hooded mage cloak', dress: 'ivory and navy belted fantasy academy tunic dress',
    legwear: 'dark brown leather-strapped thigh boots', footwear: 'brown leather mid-calf boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'FG_D02', era: 'medieval_fantasy', gender: 'girl', occasion: 'daily', name: '银白圣骑士轻甲装',
    primaryColor: 'white', silhouette: 'knight_armor',
    outer: 'white linen half-cape with gold clasp', top: 'silver breastplate over white fitted tunic',
    bottom: 'navy pleated battle skirt over dark tights', footwear: 'silver-plated leather knee boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'FG_D03', era: 'medieval_fantasy', gender: 'girl', occasion: 'daily', name: '森林绿游侠皮甲装',
    primaryColor: 'green', silhouette: 'ranger_leather',
    outer: 'forest green hooded travel cloak', top: 'brown laced leather corset over cream linen blouse',
    bottom: 'dark olive fitted riding breeches', footwear: 'brown laced leather boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'FG_D04', era: 'medieval_fantasy', gender: 'girl', occasion: 'daily', name: '酒红丝绒贵族礼裙',
    primaryColor: 'burgundy', silhouette: 'noble_gown',
    dress: 'burgundy velvet corseted medieval gown with gold lace trim',
    footwear: 'dark brown leather heeled ankle boots', accessory: 'gold filigree choker',
  },
  {
    id: 'FB_D01', era: 'medieval_fantasy', gender: 'boy', occasion: 'daily', name: '深褐旅人皮甲斗篷',
    primaryColor: 'brown', silhouette: 'traveler_cloak',
    outer: 'weathered dark brown travel cloak', top: 'tan leather jerkin over off-white linen tunic',
    bottom: 'charcoal wool breeches', footwear: 'rugged brown leather riding boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'FB_D02', era: 'medieval_fantasy', gender: 'boy', occasion: 'daily', name: '藏青金边骑士常服',
    primaryColor: 'navy', silhouette: 'noble_tunic',
    top: 'navy velvet high-collar nobleman doublet with silver buttons', bottom: 'black fitted riding trousers',
    footwear: 'tall black leather boots', accessory: 'embossed leather belt',
  },

  // ==================== SCIFI (科幻 / 赛博) ====================
  {
    id: 'SG_D01', era: 'scifi', gender: 'girl', occasion: 'daily', name: '黑白机能赛博夹克装',
    primaryColor: 'white', silhouette: 'techwear_jacket',
    outer: 'white cropped cybernetic techwear jacket with cyan LED piping', top: 'black seamless compression turtleneck',
    bottom: 'charcoal tactical cargo mini skirt', legwear: 'matte black technical tights', footwear: 'chunky white and black tech boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'SG_D02', era: 'scifi', gender: 'girl', occasion: 'daily', name: '深蓝未来星舰制服',
    primaryColor: 'navy', silhouette: 'starship_uniform',
    top: 'fitted navy futuristic officer jacket with silver shoulder seams', bottom: 'matching navy slim high-waisted uniform trousers',
    footwear: 'sleek black metallic-trimmed boots',
    wear: { outerClosure: 'closed', outerPlacement: 'worn' },
  },
  {
    id: 'SG_D03', era: 'scifi', gender: 'girl', occasion: 'daily', name: '绯橙霓虹街头机能装',
    primaryColor: 'orange', silhouette: 'cyber_street',
    outer: 'cropped neon-orange windbreaker shell jacket', top: 'charcoal cropped tech top',
    bottom: 'black strapped tactical joggers', footwear: 'black high-top cyber sneakers',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'SB_D01', era: 'scifi', gender: 'boy', occasion: 'daily', name: '石墨灰机能战术夹克',
    primaryColor: 'charcoal', silhouette: 'techwear_boy',
    outer: 'graphite technical shell jacket with muted cyan seam lines', top: 'black mock-neck tactical undersleeve',
    bottom: 'charcoal multi-pocket tech trousers', footwear: 'black rugged cyber boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
];

const TEMPLATE_BY_ID = new Map(WARDROBE_TEMPLATES.map(t => [t.id, t]));

export function getWardrobeTemplateById(id: string): WardrobeTemplate | undefined {
  return TEMPLATE_BY_ID.get(id.trim().toUpperCase());
}

export function normalizeWardrobeEra(era?: WorldEra | string): WardrobeEraKey {
  const raw = (era ?? '').toLowerCase().trim();
  if (/ancient|wuxia|xianxia|hanfu|cultiv|古风|武侠|仙侠|古代|修仙|宫廷/.test(raw)) return 'ancient_wuxia';
  if (/medieval|fantasy|magic|knight|isekai|西幻|中世纪|奇幻|魔法|异世界/.test(raw)) return 'medieval_fantasy';
  if (/scifi|sci-fi|cyber|future|space|mecha|科幻|赛博|未来|星际/.test(raw)) return 'scifi';
  return 'modern';
}

export function inferOccasionFromContext(contextText = '', dressCode = ''): WardrobeOccasion {
  const text = `${contextText} ${dressCode}`.toLowerCase();
  if (/睡衣|睡裙|卧床|就寝|睡觉|凌晨.*床|pajama|sleepwear|nightgown|bedtime/.test(text)) return 'sleep';
  if (/体育课|运动会|操场|健身房|球场|训练|跑步|gym|sports|track|workout|athletic/.test(text)) return 'gym';
  if (/教室|课堂|校园|学校|校服|上学|放学|教学楼|学生会|classroom|school|campus|uniform|academy/.test(text)) return 'school';
  if (/晚宴|舞会|宴会|典礼|红毯|礼服|gala|banquet|ballroom|formal/.test(text)) return 'formal';
  if (/办公室|会议室|写字楼|公司|职场|上班|office|boardroom|workplace|suit/.test(text)) return 'work';
  if (/家里|客厅|居家|卧室|宅家|home|living room|apartment|lounge/.test(text)) return 'home';
  return 'daily';
}

const COLOR_SCAN = /\b(light blue|dark blue|sky blue|pale blue|navy blue|navy|denim blue|midnight blue|blue|burgundy|crimson|wine red|dark red|red|pink|dusty pink|soft pink|lavender|purple|plum|emerald|forest green|olive green|dark green|jade green|olive|green|cream|ivory|off-white|white|camel|beige|khaki|tan|brown|charcoal|heather gray|light gray|gray|grey|black|yellow|pale yellow|orange|neon-orange|teal|cyan)\b/i;

export function extractPrimaryClothingColor(wardrobe?: Pick<WardrobeRecord, 'outer' | 'dress' | 'top' | 'bottom'> | null): string {
  if (!wardrobe) return '';
  const primary = [wardrobe.outer, wardrobe.dress, wardrobe.top, wardrobe.bottom].filter(Boolean).join(', ');
  const match = primary.match(COLOR_SCAN);
  if (!match) return '';
  const c = match[1].toLowerCase();
  if (/navy|midnight blue|dark blue/.test(c)) return 'navy';
  if (/light blue|sky blue|pale blue|denim blue/.test(c)) return 'light blue';
  if (/burgundy|crimson|wine red|dark red/.test(c)) return 'burgundy';
  if (/pink/.test(c)) return 'pink';
  if (/lavender|purple|plum/.test(c)) return 'purple';
  if (/green|olive|emerald/.test(c)) return 'green';
  if (/cream|ivory|off-white/.test(c)) return 'cream';
  if (/camel|beige|khaki|tan|brown/.test(c)) return 'brown';
  if (/charcoal|gray|grey/.test(c)) return 'gray';
  return c;
}

export function extractSilhouetteClass(wardrobe?: Pick<WardrobeRecord, 'outer' | 'dress' | 'top' | 'bottom'> | null): string {
  if (!wardrobe) return '';
  const outer = (wardrobe.outer ?? '').toLowerCase();
  const dress = (wardrobe.dress ?? '').toLowerCase();
  const top = (wardrobe.top ?? '').toLowerCase();
  const bottom = (wardrobe.bottom ?? '').toLowerCase();
  if (dress) {
    if (/pinafore|overall|jumper/.test(dress)) return 'pinafore';
    if (/gown|evening/.test(dress)) return 'gown';
    if (/hanfu|robe|kimono/.test(dress)) return 'robe';
    return 'dress';
  }
  if (/trench|overcoat|wool coat|cloak/.test(outer)) return 'long_coat';
  if (/blazer|suit/.test(outer)) return 'blazer';
  if (/cardigan/.test(outer)) return 'cardigan';
  if (/leather jacket|denim jacket|windbreaker|bomber|track jacket|zip jacket/.test(outer)) return 'short_jacket';
  if (/hoodie|sweatshirt/.test(top)) return 'hoodie';
  if (/sweater|turtleneck/.test(top)) return 'sweater';
  if (/jeans|pants|trousers|slacks|shorts|breeches/.test(bottom)) return 'pants';
  if (/skirt/.test(bottom)) return 'skirt';
  return '';
}

export interface PickTemplateOptions {
  era?: WorldEra | string;
  gender?: GenderKind;
  occasion?: WardrobeOccasion;
  usedColors?: ReadonlySet<string>;
  usedSilhouettes?: ReadonlySet<string>;
  usedTemplateIds?: ReadonlySet<string>;
  /** 可选用于确定性轮转（例如角色 ID），确保同条件稳定复现。 */
  seedKey?: string;
}

function stableHash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function pickWardrobeTemplates(options: PickTemplateOptions, count = 1): WardrobeTemplate[] {
  const era = normalizeWardrobeEra(options.era);
  const gender: 'girl' | 'boy' = options.gender === 'boy' ? 'boy' : 'girl';
  const occasion = options.occasion ?? 'daily';
  const usedColors = options.usedColors ?? new Set<string>();
  const usedSilhouettes = options.usedSilhouettes ?? new Set<string>();
  const usedIds = options.usedTemplateIds ?? new Set<string>();

  const eraMatches = WARDROBE_TEMPLATES.filter(t => t.era === era && t.gender === gender);
  const exactOccasion = eraMatches.filter(t => t.occasion === occasion);
  // 若非现代世界观暂无细分场合（如 ancient_wuxia 没有 gym/work），自动退回同世界 daily 池，绝不串时代！
  const pool = exactOccasion.length ? exactOccasion : eraMatches.filter(t => t.occasion === 'daily');
  const candidates = pool.length ? pool : eraMatches;
  if (!candidates.length) return [];

  const seed = stableHash(options.seedKey ?? `${era}:${gender}:${occasion}`);
  const scored = candidates.map((tpl, idx) => {
    const colorKey = extractPrimaryClothingColor({
      outer: tpl.outer ?? '', dress: tpl.dress ?? '', top: tpl.top ?? '', bottom: tpl.bottom ?? '',
    });
    const silKey = extractSilhouetteClass({
      outer: tpl.outer ?? '', dress: tpl.dress ?? '', top: tpl.top ?? '', bottom: tpl.bottom ?? '',
    });
    let penalty = 0;
    if (usedIds.has(tpl.id)) penalty += 100;
    if (colorKey && usedColors.has(colorKey)) penalty += 12;
    if (silKey && usedSilhouettes.has(silKey)) penalty += 8;
    const tie = (idx + seed) % candidates.length;
    return { tpl, penalty, tie };
  });

  scored.sort((a, b) => a.penalty - b.penalty || a.tie - b.tie);
  return scored.slice(0, Math.max(1, count)).map(item => item.tpl);
}

export function templateToPreset(tpl: WardrobeTemplate, presetId = 'O01'): OutfitPreset {
  return {
    id: presetId,
    name: tpl.name,
    occasion: tpl.occasion,
    source: 'template',
    outer: tpl.outer ?? '',
    dress: tpl.dress ?? '',
    top: tpl.top ?? '',
    bottom: tpl.bottom ?? '',
    legwear: tpl.legwear ?? '',
    footwear: tpl.footwear ?? '',
    innerwear: '',
    accessory: tpl.accessory ?? '',
    ...(tpl.wear && { wear: { ...tpl.wear } }),
  };
}

export function formatTemplateCompact(tpl: WardrobeTemplate): string {
  const parts = [
    tpl.outer && `outer=${tpl.outer}`,
    tpl.dress && `dress=${tpl.dress}`,
    tpl.top && `top=${tpl.top}`,
    tpl.bottom && `bottom=${tpl.bottom}`,
    tpl.legwear && `legwear=${tpl.legwear}`,
    tpl.footwear && `footwear=${tpl.footwear}`,
    tpl.accessory && `acc=${tpl.accessory}`,
  ].filter(Boolean);
  return `${tpl.id}[${tpl.name}]: ${parts.join(', ')}`;
}

/**
 * 收集同世界已有角色已占用的主色与廓形，帮助新角色挑选不撞衫穿搭。
 */
export function collectOccupiedWardrobeTraits(
  wardrobes: ReadonlyMap<string, WardrobeRecord>,
  worldId: string,
): { usedColors: Set<string>; usedSilhouettes: Set<string> } {
  const usedColors = new Set<string>();
  const usedSilhouettes = new Set<string>();
  const suffix = '@' + worldId;
  for (const [key, outfit] of wardrobes) {
    if (!key.endsWith(suffix)) continue;
    const color = extractPrimaryClothingColor(outfit);
    const sil = extractSilhouetteClass(outfit);
    if (color) usedColors.add(color);
    if (sil) usedSilhouettes.add(sil);
  }
  return { usedColors, usedSilhouettes };
}

/**
 * 为尚未初始化衣橱的新角色生成精简的时代合规穿搭建议（注入 user 动态衣橱块，不占系统提示词预算）。
 */
export function buildWardrobeTemplateSuggestions(params: {
  world?: WorldRecord;
  worldId: string;
  wardrobes: ReadonlyMap<string, WardrobeRecord>;
  targetText: string;
  needGirlCount: number;
  needBoyCount: number;
}): string {
  const { world, worldId, wardrobes, targetText, needGirlCount, needBoyCount } = params;
  if (needGirlCount <= 0 && needBoyCount <= 0) return '';

  const era = normalizeWardrobeEra(world?.era);
  const occasion = inferOccasionFromContext(targetText, world?.dressCode);
  const { usedColors, usedSilhouettes } = collectOccupiedWardrobeTraits(wardrobes, worldId);
  const usedIds = new Set<string>();
  const lines: string[] = [];

  if (needGirlCount > 0) {
    const picked = pickWardrobeTemplates(
      { era, gender: 'girl', occasion, usedColors, usedSilhouettes, usedTemplateIds: usedIds, seedKey: `${worldId}:g:${occasion}` },
      Math.min(3, Math.max(2, needGirlCount)),
    );
    for (const tpl of picked) {
      usedIds.add(tpl.id);
      lines.push(`  · 女装参考 ${formatTemplateCompact(tpl)}`);
    }
  }
  if (needBoyCount > 0) {
    const picked = pickWardrobeTemplates(
      { era, gender: 'boy', occasion, usedColors, usedSilhouettes, usedTemplateIds: usedIds, seedKey: `${worldId}:b:${occasion}` },
      Math.min(2, needBoyCount),
    );
    for (const tpl of picked) {
      usedIds.add(tpl.id);
      lines.push(`  · 男装参考 ${formatTemplateCompact(tpl)}`);
    }
  }
  if (!lines.length) return '';
  return `【本时代未撞衫参考穿搭池(${era}/${occasion})：正文未写具体衣着时可直接选用或按原文改色，禁留空】\n${lines.join('\n')}`;
}
