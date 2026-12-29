import type { GenderKind, OutfitPreset, WardrobeRecord, WardrobeWearState, WorldEra, WorldRecord } from './types';

export type WardrobeEraKey = 'modern' | 'ancient_wuxia' | 'medieval_fantasy' | 'scifi';
export type WardrobeOccasion =
  | 'daily'
  | 'school'
  | 'work'
  | 'gym'
  | 'swim'
  | 'home'
  | 'sleep'
  | 'formal'
  | 'japanese'
  | 'theme';

export type WardrobeSeason = 'spring_autumn' | 'summer' | 'winter' | 'any';

export interface WardrobeTemplate {
  id: string;
  era: WardrobeEraKey;
  gender: 'girl' | 'boy';
  occasion: WardrobeOccasion;
  season?: WardrobeSeason;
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
 * 本地分时代 × 分场合 × 分季节结构化原型穿搭库（184 套）。
 * 吸收旧版 W6 服装世界书 17 大风格池与材质/剪裁精华，改造为结构化防撞衫引擎：
 * 1. 严格遵循世界观时代与气候季节（人物外貌自由多样化，仅服装与场景守时代）；
 * 2. 拉开主色、廓形、连体/分体、领口袖型与面料质感，防止多人穿成同一家服装店；
 * 3. 本地按已占主色/轮廓过滤后仅向 LLM 吐出 2~3 套紧凑推荐（~200 字），扩容至数百套也 0 token 膨胀。
 */
export const WARDROBE_TEMPLATES: readonly WardrobeTemplate[] = [
  // ==================== MODERN · GIRL · DAILY · SPRING/AUTUMN (16 套) ====================
  {
    id: 'MG_D01', era: 'modern', gender: 'girl', occasion: 'daily', season: 'spring_autumn', name: '米白麻花开衫常服',
    primaryColor: 'cream', silhouette: 'cardigan_pleated_skirt',
    outer: 'cream cable-knit cardigan', top: 'white collared blouse', bottom: 'camel pleated midi skirt',
    legwear: 'sheer black pantyhose', footwear: 'brown leather loafers',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_D02', era: 'modern', gender: 'girl', occasion: 'daily', season: 'spring_autumn', name: '浅蓝系带风衣日常装',
    primaryColor: 'light blue', silhouette: 'trench_skirt',
    outer: 'light blue belted trench coat', top: 'white ribbed turtleneck sweater', bottom: 'charcoal wool mini skirt',
    legwear: 'black opaque tights', footwear: 'brown leather ankle boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_D03', era: 'modern', gender: 'girl', occasion: 'daily', season: 'spring_autumn', name: '酒红V领毛衣牛仔装',
    primaryColor: 'burgundy', silhouette: 'sweater_jeans',
    top: 'burgundy ribbed v-neck sweater', bottom: 'dark indigo high-waisted straight jeans',
    footwear: 'white canvas sneakers', accessory: 'thin brown leather belt',
  },
  {
    id: 'MG_D04', era: 'modern', gender: 'girl', occasion: 'daily', season: 'spring_autumn', name: '墨绿格纹背带裙装',
    primaryColor: 'dark green', silhouette: 'pinafore_dress',
    dress: 'dark green plaid pinafore dress', top: 'ivory puff-sleeve blouse',
    legwear: 'white knee-high socks', footwear: 'black mary janes',
  },
  {
    id: 'MG_D05', era: 'modern', gender: 'girl', occasion: 'daily', season: 'spring_autumn', name: '黑机车短夹克工装裤',
    primaryColor: 'black', silhouette: 'cropped_jacket_pants',
    outer: 'matte black cropped leather biker jacket', top: 'heather gray fitted knit top', bottom: 'black wide-leg cargo pants',
    footwear: 'black lace-up combat boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_D07', era: 'modern', gender: 'girl', occasion: 'daily', season: 'spring_autumn', name: '雾紫宽松卫衣短裤装',
    primaryColor: 'lavender', silhouette: 'hoodie_shorts',
    top: 'lavender oversized pullover hoodie with kangaroo pocket', bottom: 'charcoal distressed denim shorts',
    legwear: 'white crew socks', footwear: 'gray running sneakers',
  },
  {
    id: 'MG_D08', era: 'modern', gender: 'girl', occasion: 'daily', season: 'spring_autumn', name: '藏青针织马甲阔腿裤',
    primaryColor: 'navy', silhouette: 'vest_trousers',
    outer: 'navy tailored sweater vest', top: 'crisp white button-down shirt', bottom: 'beige high-waisted wide-leg trousers',
    footwear: 'dark brown oxford shoes',
    wear: { outerClosure: 'closed', outerPlacement: 'worn' },
  },
  {
    id: 'MG_D09', era: 'modern', gender: 'girl', occasion: 'daily', season: 'spring_autumn', name: '水洗牛仔夹克长裙装',
    primaryColor: 'denim blue', silhouette: 'denim_long_skirt',
    outer: 'light wash cropped denim jacket', top: 'white striped cotton t-shirt', bottom: 'off-white tiered chiffon long skirt',
    footwear: 'white low-top sneakers',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_D10', era: 'modern', gender: 'girl', occasion: 'daily', season: 'spring_autumn', name: '珊瑚粉露肩针织裙',
    primaryColor: 'pink', silhouette: 'knit_dress',
    dress: 'soft pink off-shoulder fitted rib-knit dress', legwear: 'sheer beige pantyhose', footwear: 'cream low-heel pumps',
  },
  {
    id: 'MG_D11', era: 'modern', gender: 'girl', occasion: 'daily', season: 'spring_autumn', name: '橄榄绿工装衬衫裙装',
    primaryColor: 'olive', silhouette: 'utility_shirt_skirt',
    outer: 'olive green cropped utility overshirt', top: 'black fitted tank top', bottom: 'khaki a-line midi skirt',
    footwear: 'tan suede ankle boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn', sleeves: 'rolled' },
  },
  {
    id: 'MG_D13', era: 'modern', gender: 'girl', occasion: 'daily', season: 'spring_autumn', name: '燕麦船领罗纹针织裙',
    primaryColor: 'beige', silhouette: 'midi_knit_dress',
    dress: 'oatmeal fitted rib-knit midi dress with boat neckline', footwear: 'warm brown leather ankle boots',
    accessory: 'delicate gold chain belt',
  },
  {
    id: 'MG_D14', era: 'modern', gender: 'girl', occasion: 'daily', season: 'spring_autumn', name: '暗黑学院棕粗花呢装',
    primaryColor: 'brown', silhouette: 'tweed_blazer_skirt',
    outer: 'brown tweed tailored blazer', top: 'cream collared shirt', bottom: 'dark brown plaid pleated miniskirt',
    legwear: 'matte black knee-high socks', footwear: 'polished brown leather loafers',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_D15', era: 'modern', gender: 'girl', occasion: 'daily', season: 'spring_autumn', name: '浅蓝清爽衬衫连衣裙',
    primaryColor: 'light blue', silhouette: 'shirt_dress',
    dress: 'light blue collared buttoned shirt dress with waist tie', footwear: 'white canvas sneakers',
    wear: { sleeves: 'rolled' },
  },
  {
    id: 'MG_D16', era: 'modern', gender: 'girl', occasion: 'daily', season: 'spring_autumn', name: '柔粉针织雪纺约会装',
    primaryColor: 'pink', silhouette: 'cardigan_chiffon_skirt',
    outer: 'soft dusty pink loose knit cardigan', top: 'ivory chiffon v-neck blouse', bottom: 'ivory pleated chiffon midi skirt',
    footwear: 'beige ballet flats', accessory: 'delicate pearl pendant necklace',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_D17', era: 'modern', gender: 'girl', occasion: 'daily', season: 'spring_autumn', name: '炭灰小香风粗花呢短装',
    primaryColor: 'charcoal', silhouette: 'chanel_jacket_shorts',
    outer: 'charcoal tweed cropped jacket with silver trim', top: 'white silk camisole', bottom: 'black tailored high-waisted shorts',
    legwear: 'sheer black pantyhose', footwear: 'black glossy low heels',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_D18', era: 'modern', gender: 'girl', occasion: 'daily', season: 'spring_autumn', name: '砖红菱格毛衣百褶裙',
    primaryColor: 'red', silhouette: 'argyle_sweater_skirt',
    top: 'brick-red argyle knit pullover over white shirt collar', bottom: 'navy wool knife-pleated miniskirt',
    legwear: 'white ribbed mid-calf socks', footwear: 'dark brown loafers',
  },

  // ==================== MODERN · GIRL · DAILY · SUMMER (14 套) ====================
  {
    id: 'MG_D06', era: 'modern', gender: 'girl', occasion: 'daily', season: 'summer', name: '鹅黄碎花裹身连衣裙',
    primaryColor: 'yellow', silhouette: 'wrap_sundress',
    dress: 'pale yellow floral wrap sundress', footwear: 'beige strappy sandals', accessory: 'woven straw shoulder bag',
  },
  {
    id: 'MG_SU01', era: 'modern', gender: 'girl', occasion: 'daily', season: 'summer', name: '奶油白方领碎花连衣裙',
    primaryColor: 'cream', silhouette: 'square_neck_sundress',
    dress: 'light cream floral print sundress with square neckline and short puffy sleeves',
    footwear: 'beige flat sandals',
  },
  {
    id: 'MG_SU02', era: 'modern', gender: 'girl', occasion: 'daily', season: 'summer', name: '象牙白无袖雪纺A字裙',
    primaryColor: 'white', silhouette: 'sleeveless_a_line',
    dress: 'off-white sleeveless chiffon A-line knee-length dress with thin waist belt',
    footwear: 'nude low-heel strappy sandals',
  },
  {
    id: 'MG_SU03', era: 'modern', gender: 'girl', occasion: 'daily', season: 'summer', name: '白方领短袖牛仔裙装',
    primaryColor: 'light blue', silhouette: 'blouse_denim_skirt',
    top: 'white square-neck short-sleeve cotton blouse', bottom: 'light blue high-waisted denim skirt',
    footwear: 'white leather sandals', accessory: 'braided tan waist belt',
  },
  {
    id: 'MG_SU04', era: 'modern', gender: 'girl', occasion: 'daily', season: 'summer', name: '黑露肩短T高腰牛仔裤',
    primaryColor: 'black', silhouette: 'crop_top_jeans',
    top: 'fitted black off-shoulder ribbed crop top', bottom: 'light blue high-waisted wide jeans',
    footwear: 'white platform sneakers', accessory: 'slim black leather belt',
  },
  {
    id: 'MG_SU05', era: 'modern', gender: 'girl', occasion: 'daily', season: 'summer', name: '蓝白条纹一字领白裙',
    primaryColor: 'blue', silhouette: 'off_shoulder_skirt',
    top: 'sky blue and white striped off-shoulder ruffled blouse', bottom: 'crisp white flared mini skirt',
    footwear: 'light blue canvas espadrilles',
  },
  {
    id: 'MG_SU06', era: 'modern', gender: 'girl', occasion: 'daily', season: 'summer', name: '薄荷绿法式茶歇连衣裙',
    primaryColor: 'green', silhouette: 'tea_dress',
    dress: 'mint green lightweight chiffon tea dress with ruffled hem and tie waist',
    footwear: 'white leather flat mules',
  },
  {
    id: 'MG_SU07', era: 'modern', gender: 'girl', occasion: 'daily', season: 'summer', name: '浅粉吊带薄纱防晒短裤',
    primaryColor: 'pink', silhouette: 'sheer_cardigan_shorts',
    outer: 'sheer white airy chiffon sun cardigan', top: 'blush pink satin spaghetti-strap camisole',
    bottom: 'white high-waisted linen shorts', footwear: 'beige flat leather sandals',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_SU08', era: 'modern', gender: 'girl', occasion: 'daily', season: 'summer', name: '海魂条纹短T卡其背带裤',
    primaryColor: 'navy', silhouette: 'overall_shorts',
    dress: 'khaki cotton suspender overall shorts', top: 'navy and white horizontal-striped short-sleeve tee',
    legwear: 'white ankle socks', footwear: 'red canvas low-top sneakers',
  },
  {
    id: 'MG_SU09', era: 'modern', gender: 'girl', occasion: 'daily', season: 'summer', name: '香芋紫碎花荷叶短袖裙',
    primaryColor: 'purple', silhouette: 'flutter_sleeve_dress',
    dress: 'lavender ditsy floral chiffon dress with flutter short sleeves and cinched waist',
    footwear: 'silver minimalist sandals',
  },
  {
    id: 'MG_SU10', era: 'modern', gender: 'girl', occasion: 'daily', season: 'summer', name: '鹅黄无袖针织白阔腿裤',
    primaryColor: 'yellow', silhouette: 'sleeveless_wide_pants',
    top: 'butter yellow sleeveless ribbed knit halter top', bottom: 'ivory high-waisted flowing wide-leg linen trousers',
    footwear: 'tan woven slide sandals',
  },
  {
    id: 'MG_SU11', era: 'modern', gender: 'girl', occasion: 'daily', season: 'summer', name: '白娃娃领衬衫酒红短裙',
    primaryColor: 'burgundy', silhouette: 'peter_pan_mini',
    top: 'white lace-trimmed peter pan collar short-sleeve blouse', bottom: 'burgundy high-waisted pleated mini skirt',
    legwear: 'white lace-top ankle socks', footwear: 'black patent mary janes',
  },
  {
    id: 'MG_SU12', era: 'modern', gender: 'girl', occasion: 'daily', season: 'summer', name: '浅灰短T黑色百褶运动裙',
    primaryColor: 'gray', silhouette: 'sporty_casual_mini',
    top: 'heather gray fitted cropped cotton t-shirt', bottom: 'black pleated athletic-style mini skirt',
    legwear: 'white ribbed crew socks', footwear: 'white and black chunky sneakers',
  },
  {
    id: 'MG_SU13', era: 'modern', gender: 'girl', occasion: 'daily', season: 'summer', name: '竹青改良无袖新中式短裙',
    primaryColor: 'teal', silhouette: 'modern_neo_chinese',
    dress: 'celadon green sleeveless modern neo-Chinese dress with mandarin collar and frog buttons',
    footwear: 'cream embroidered low-heel mary janes',
  },

  // ==================== MODERN · GIRL · DAILY · WINTER (12 套) ====================
  {
    id: 'MG_D12', era: 'modern', gender: 'girl', occasion: 'daily', season: 'winter', name: '焦糖双排扣羊毛大衣装',
    primaryColor: 'brown', silhouette: 'wool_coat_pants',
    outer: 'camel double-breasted long wool coat', top: 'black ribbed turtleneck', bottom: 'plaid tailored wool trousers',
    footwear: 'black chelsea boots', accessory: 'cream cashmere scarf',
    wear: { outerClosure: 'closed', outerPlacement: 'worn' },
  },
  {
    id: 'MG_WI01', era: 'modern', gender: 'girl', occasion: 'daily', season: 'winter', name: '燕麦牛角扣学院毛呢大衣',
    primaryColor: 'beige', silhouette: 'duffel_coat_skirt',
    outer: 'oatmeal hooded wool duffel coat with wooden toggle buttons', top: 'cream cable-knit sweater',
    bottom: 'red tartan pleated wool mini skirt', legwear: 'black opaque fleece tights', footwear: 'brown lace-up ankle boots',
    accessory: 'burgundy plaid wool scarf',
    wear: { outerClosure: 'closed', outerPlacement: 'worn' },
  },
  {
    id: 'MG_WI02', era: 'modern', gender: 'girl', occasion: 'daily', season: 'winter', name: '藏青长羊绒大衣高领长靴',
    primaryColor: 'navy', silhouette: 'cashmere_coat_boots',
    outer: 'navy belted long cashmere overcoat', top: 'ivory chunky knit turtleneck sweater',
    bottom: 'charcoal wool pencil midi skirt', footwear: 'black suede knee-high boots', accessory: 'light gray wool scarf',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_WI03', era: 'modern', gender: 'girl', occasion: 'daily', season: 'winter', name: '奶白羊羔毛外套雾蓝裙',
    primaryColor: 'white', silhouette: 'sherpa_jacket_skirt',
    outer: 'cream fluffy sherpa fleece zip jacket', top: 'soft blue ribbed knit top',
    bottom: 'dusty blue corduroy a-line skirt', legwear: 'cream knit ribbed tights', footwear: 'tan suede winter ankle boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_WI04', era: 'modern', gender: 'girl', occasion: 'daily', season: 'winter', name: '酒红高领灯芯绒暖冬裙',
    primaryColor: 'burgundy', silhouette: 'sweater_corduroy_skirt',
    top: 'deep burgundy oversized cable-knit turtleneck sweater', bottom: 'dark brown corduroy pleated midi skirt',
    legwear: 'dark brown opaque tights', footwear: 'dark brown leather lace-up boots', accessory: 'oatmeal knitted scarf',
  },
  {
    id: 'MG_WI05', era: 'modern', gender: 'girl', occasion: 'daily', season: 'winter', name: '炭黑羽绒服针织裙冬装',
    primaryColor: 'black', silhouette: 'puffer_knit_dress',
    outer: 'matte black hooded quilted puffer jacket', dress: 'heather gray fitted ribbed turtleneck knit dress',
    legwear: 'opaque black tights', footwear: 'black lug-sole chelsea boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_WI06', era: 'modern', gender: 'girl', occasion: 'daily', season: 'winter', name: '英伦格纹短斗篷侦探装',
    primaryColor: 'brown', silhouette: 'capelet_wool_skirt',
    outer: 'warm brown plaid wool capelet coat', top: 'white collared blouse with ribbon tie',
    bottom: 'espresso brown wool pleated midi skirt', legwear: 'black opaque tights', footwear: 'vintage brown leather oxford boots',
    wear: { outerClosure: 'closed', outerPlacement: 'worn' },
  },
  {
    id: 'MG_WI07', era: 'modern', gender: 'girl', occasion: 'daily', season: 'winter', name: '墨绿呢大衣米白针织裙',
    primaryColor: 'dark green', silhouette: 'green_coat_dress',
    outer: 'forest green tailored long wool coat', dress: 'warm cream long-sleeve belted knit dress',
    legwear: 'sheer dark brown tights', footwear: 'chestnut leather mid-calf boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_WI08', era: 'modern', gender: 'girl', occasion: 'daily', season: 'winter', name: '雾粉毛呢短大衣灰格裙',
    primaryColor: 'pink', silhouette: 'pink_peacoat_skirt',
    outer: 'dusty rose double-breasted wool pea coat', top: 'white soft mohair turtleneck',
    bottom: 'light gray plaid wool mini skirt', legwear: 'black opaque tights', footwear: 'cream suede heeled ankle boots',
    accessory: 'white fluffy knit scarf',
    wear: { outerClosure: 'closed', outerPlacement: 'worn' },
  },
  {
    id: 'MG_WI09', era: 'modern', gender: 'girl', occasion: 'daily', season: 'winter', name: '深棕麂皮翻毛夹克牛仔裤',
    primaryColor: 'brown', silhouette: 'shearling_jacket_jeans',
    outer: 'dark brown suede shearling-lined flight jacket', top: 'black fine-knit mock-neck sweater',
    bottom: 'dark indigo straight-leg denim jeans', footwear: 'brown rugged leather winter boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_WI10', era: 'modern', gender: 'girl', occasion: 'daily', season: 'winter', name: '浅灰双面呢大衣蓝毛衣',
    primaryColor: 'gray', silhouette: 'gray_coat_skirt',
    outer: 'light heather gray belted wool wrap coat', top: 'navy ribbed mock-neck sweater',
    bottom: 'black pleated wool skirt', legwear: 'opaque black tights', footwear: 'black leather ankle boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_WI11', era: 'modern', gender: 'girl', occasion: 'daily', season: 'winter', name: '米白披肩斗篷暖冬长靴装',
    primaryColor: 'cream', silhouette: 'poncho_boots',
    outer: 'cream fringed knit poncho shawl', top: 'chocolate brown fitted turtleneck',
    bottom: 'black slim wool pants', footwear: 'tan suede knee-high boots', accessory: 'brown leather gloves',
  },

  // ==================== MODERN · GIRL · SCHOOL / JK (12 套) ====================
  {
    id: 'MG_S01', era: 'modern', gender: 'girl', occasion: 'school', season: 'spring_autumn', name: '藏青西式西装校服',
    primaryColor: 'navy', silhouette: 'school_blazer',
    outer: 'navy blue tailored school blazer', top: 'white collared school shirt', bottom: 'gray plaid pleated mini skirt',
    legwear: 'navy blue knee-high socks', footwear: 'brown leather school loafers', accessory: 'red ribbon tie',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_S02', era: 'modern', gender: 'girl', occasion: 'school', season: 'summer', name: '夏日白蓝经典水手服',
    primaryColor: 'white', silhouette: 'sailor_summer',
    top: 'white short-sleeve sailor blouse with navy collar and white trim', bottom: 'navy pleated school skirt',
    legwear: 'white ankle socks', footwear: 'black leather loafers', accessory: 'red neckerchief',
  },
  {
    id: 'MG_S03', era: 'modern', gender: 'girl', occasion: 'school', season: 'spring_autumn', name: '浅灰针织开衫校服',
    primaryColor: 'gray', silhouette: 'school_cardigan',
    outer: 'light gray knit school cardigan', top: 'white collared school shirt', bottom: 'dark red plaid pleated skirt',
    legwear: 'black thigh-high socks', footwear: 'brown loafers', accessory: 'navy bow tie',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_S04', era: 'modern', gender: 'girl', occasion: 'school', season: 'winter', name: '冬款藏青长袖水手服',
    primaryColor: 'navy', silhouette: 'sailor_winter',
    top: 'dark navy long-sleeve winter sailor uniform top with white collar stripes', bottom: 'matching dark navy pleated skirt',
    legwear: 'black opaque knee-high socks', footwear: 'black leather school loafers', accessory: 'crimson silk scarf tie',
  },
  {
    id: 'MG_S05', era: 'modern', gender: 'girl', occasion: 'school', season: 'spring_autumn', name: '奶白V领毛衣背心校服',
    primaryColor: 'cream', silhouette: 'school_sweater_vest',
    outer: 'cream cable-knit v-neck school sweater vest', top: 'white collared long-sleeve shirt',
    bottom: 'navy and green tartan pleated mini skirt', legwear: 'white crew socks', footwear: 'brown leather loafers',
    accessory: 'striped navy school necktie',
    wear: { outerClosure: 'closed', outerPlacement: 'worn' },
  },
  {
    id: 'MG_S06', era: 'modern', gender: 'girl', occasion: 'school', season: 'summer', name: '夏日短袖白衬领带校服',
    primaryColor: 'white', silhouette: 'summer_shirt_jk',
    top: 'crisp white short-sleeve collared school shirt', bottom: 'dark charcoal knife-pleated mini skirt',
    legwear: 'white cotton ankle socks', footwear: 'black penny loafers', accessory: 'navy striped necktie',
  },
  {
    id: 'MG_S07', era: 'modern', gender: 'girl', occasion: 'school', season: 'spring_autumn', name: '酒红贵族名校西装校服',
    primaryColor: 'burgundy', silhouette: 'burgundy_blazer_jk',
    outer: 'burgundy fitted school blazer with gold crest buttons', top: 'ivory collared dress shirt',
    bottom: 'beige and burgundy plaid pleated skirt', legwear: 'dark brown knee-high socks', footwear: 'dark brown loafers',
    accessory: 'plaid ribbon bow tie',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_S08', era: 'modern', gender: 'girl', occasion: 'school', season: 'spring_autumn', name: '卡其英伦学院西装校服',
    primaryColor: 'beige', silhouette: 'camel_blazer_jk',
    outer: 'camel tailored academy blazer', top: 'white collared shirt', bottom: 'forest green plaid pleated skirt',
    legwear: 'black knee-high socks', footwear: 'chestnut leather loafers', accessory: 'forest green ribbon tie',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_S09', era: 'modern', gender: 'girl', occasion: 'school', season: 'winter', name: '炭灰套头毛衣叠穿校服',
    primaryColor: 'charcoal', silhouette: 'pullover_jk',
    outer: 'charcoal v-neck knit school pullover', top: 'white collared shirt', bottom: 'deep red tartan pleated skirt',
    legwear: 'black opaque tights', footwear: 'brown leather loafers', accessory: 'red bow tie',
    wear: { outerClosure: 'closed', outerPlacement: 'worn' },
  },
  {
    id: 'MG_S10', era: 'modern', gender: 'girl', occasion: 'school', season: 'spring_autumn', name: '黑金暗系水手校服',
    primaryColor: 'black', silhouette: 'black_sailor_jk',
    top: 'black long-sleeve sailor blouse with thin gold collar trim', bottom: 'black pleated mini skirt',
    legwear: 'black thigh-high socks', footwear: 'black glossy loafers', accessory: 'deep red satin neckerchief',
  },
  {
    id: 'MG_S11', era: 'modern', gender: 'girl', occasion: 'school', season: 'summer', name: '夏季清爽连衣校服裙',
    primaryColor: 'light blue', silhouette: 'summer_uniform_dress',
    dress: 'pale blue short-sleeve pleated academy dress with white sailor collar',
    legwear: 'white folded ankle socks', footwear: 'brown mary janes', accessory: 'navy ribbon bow',
  },
  {
    id: 'MG_S12', era: 'modern', gender: 'girl', occasion: 'school', season: 'spring_autumn', name: '浅蓝长袖衬衫系腰开衫校服',
    primaryColor: 'light blue', silhouette: 'waist_cardigan_jk',
    outer: 'navy knit school cardigan', top: 'pale blue collared school shirt', bottom: 'gray pleated mini skirt',
    legwear: 'navy crew socks', footwear: 'brown loafers',
    wear: { outerPlacement: 'waist', sleeves: 'rolled' },
  },

  // ==================== MODERN · GIRL · WORK (10 套) ====================
  {
    id: 'MG_W01', era: 'modern', gender: 'girl', occasion: 'work', season: 'any', name: '深灰西装包臀套裙OL',
    primaryColor: 'charcoal', silhouette: 'office_suit_skirt',
    outer: 'charcoal tailored cropped blazer', top: 'ivory silk V-neck blouse', bottom: 'black high-waisted knee-length pencil skirt',
    legwear: 'sheer black pantyhose, shiny pantyhose', footwear: 'black pointed-toe stiletto heels',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_W02', era: 'modern', gender: 'girl', occasion: 'work', season: 'any', name: '米杏通勤缎面衬衫西裤',
    primaryColor: 'beige', silhouette: 'office_blouse_pants',
    top: 'light blue satin bow-tie blouse', bottom: 'beige high-waisted tailored slacks',
    footwear: 'nude kitten heels', accessory: 'slim black leather belt',
  },
  {
    id: 'MG_W03', era: 'modern', gender: 'girl', occasion: 'work', season: 'any', name: '藏青西装马甲干练裤装',
    primaryColor: 'navy', silhouette: 'office_waistcoat',
    outer: 'fitted navy tailored waistcoat', top: 'crisp white collared dress shirt', bottom: 'matching navy wide-leg dress pants',
    footwear: 'black leather loafers',
    wear: { outerClosure: 'closed', outerPlacement: 'worn', sleeves: 'rolled' },
  },
  {
    id: 'MG_W04', era: 'modern', gender: 'girl', occasion: 'work', season: 'spring_autumn', name: '温柔豆沙针织通勤裙',
    primaryColor: 'beige', silhouette: 'office_knit_midi',
    top: 'dusty beige fitted ribbed knit top', bottom: 'belted camel high-waisted midi skirt',
    footwear: 'nude low-heel pumps',
  },
  {
    id: 'MG_W05', era: 'modern', gender: 'girl', occasion: 'work', season: 'any', name: '藏青女高管修身西服套',
    primaryColor: 'navy', silhouette: 'executive_suit',
    outer: 'dark navy structured business suit jacket', top: 'white crisp silk buttoned shirt',
    bottom: 'matching dark navy tailored trousers', footwear: 'black glossy pointed pumps', accessory: 'black leather belt',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_W06', era: 'modern', gender: 'girl', occasion: 'work', season: 'any', name: '洁白修身医生白大褂',
    primaryColor: 'white', silhouette: 'doctor_coat',
    outer: 'crisp white tailored lab coat', top: 'pale blue collared button-up shirt', bottom: 'charcoal tailored slacks',
    footwear: 'clean white leather low heels',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_W07', era: 'modern', gender: 'girl', occasion: 'work', season: 'spring_autumn', name: '雅致女教师开衫铅笔裙',
    primaryColor: 'cream', silhouette: 'teacher_cardigan',
    outer: 'cream soft wool button cardigan', top: 'white ruffled-collar chiffon blouse', bottom: 'slate gray knee-length pencil skirt',
    legwear: 'sheer skin-tone pantyhose', footwear: 'beige low block heels',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_W08', era: 'modern', gender: 'girl', occasion: 'work', season: 'any', name: '咖啡师衬衫围裙工装',
    primaryColor: 'brown', silhouette: 'barista_apron',
    top: 'white collared cotton shirt', bottom: 'black tailored trousers', footwear: 'black leather flat shoes',
    accessory: 'dark brown canvas cafe waist apron',
    wear: { sleeves: 'rolled' },
  },
  {
    id: 'MG_W09', era: 'modern', gender: 'girl', occasion: 'work', season: 'any', name: '洁净白色短袖护士服',
    primaryColor: 'white', silhouette: 'nurse_uniform',
    dress: 'clean white fitted short-sleeve nurse uniform dress with pastel pink trim',
    legwear: 'white opaque pantyhose', footwear: 'white flat nurse shoes',
  },
  {
    id: 'MG_W10', era: 'modern', gender: 'girl', occasion: 'work', season: 'any', name: '藏青警务干练制服',
    primaryColor: 'navy', silhouette: 'police_uniform',
    top: 'dark navy police uniform button-up shirt with shoulder epaulets', bottom: 'matching dark navy tailored uniform skirt',
    legwear: 'sheer black pantyhose', footwear: 'polished black uniform heels', accessory: 'black duty waist belt',
  },

  // ==================== MODERN · GIRL · GYM (8 套) & SWIM (6 套) ====================
  {
    id: 'MG_G01', era: 'modern', gender: 'girl', occasion: 'gym', season: 'any', name: '藏青白条纹拉链运动装',
    primaryColor: 'navy', silhouette: 'tracksuit_shorts',
    outer: 'navy zip-up track jacket with white side stripes', top: 'white breathable athletic t-shirt', bottom: 'navy athletic shorts',
    legwear: 'white sport crew socks', footwear: 'white running shoes',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_G02', era: 'modern', gender: 'girl', occasion: 'gym', season: 'summer', name: '白红滚边校园体操服',
    primaryColor: 'white', silhouette: 'gym_shirt_shorts',
    top: 'white athletic gym t-shirt with crimson collar and sleeve trim', bottom: 'dark navy sporty track shorts',
    legwear: 'white ankle athletic socks', footwear: 'white indoor gym sneakers',
  },
  {
    id: 'MG_G03', era: 'modern', gender: 'girl', occasion: 'gym', season: 'summer', name: '纯白百褶网球运动装',
    primaryColor: 'white', silhouette: 'tennis_outfit',
    top: 'white fitted sleeveless tennis polo top with navy trim', bottom: 'white pleated tennis skirt',
    legwear: 'white sport ankle socks', footwear: 'white tennis court shoes',
  },
  {
    id: 'MG_G04', era: 'modern', gender: 'girl', occasion: 'gym', season: 'any', name: '雾绿健身瑜伽紧身装',
    primaryColor: 'green', silhouette: 'yoga_leggings',
    top: 'muted sage matte athletic sports bra', bottom: 'high-waisted sage stretch yoga leggings',
    footwear: 'light gray athletic trainers',
  },
  {
    id: 'MG_G05', era: 'modern', gender: 'girl', occasion: 'gym', season: 'summer', name: '浅灰运动背心骑行裤装',
    primaryColor: 'gray', silhouette: 'tank_biker_shorts',
    top: 'light gray racerback breathable athletic tank top', bottom: 'black matte high-waisted biker shorts',
    legwear: 'white athletic crew socks', footwear: 'black and white running sneakers',
  },
  {
    id: 'MG_G06', era: 'modern', gender: 'girl', occasion: 'gym', season: 'spring_autumn', name: '纯白防晒运动外套薄荷短裤',
    primaryColor: 'white', silhouette: 'windbreaker_shorts',
    outer: 'lightweight white cropped athletic windbreaker', top: 'mint green fitted sports tank',
    bottom: 'mint green lightweight running shorts', footwear: 'white mesh running shoes',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_G07', era: 'modern', gender: 'girl', occasion: 'gym', season: 'any', name: '传统白衣深蓝袴弓道服',
    primaryColor: 'navy', silhouette: 'kyudo_hakama',
    top: 'crisp white traditional martial arts dogi top', bottom: 'deep indigo pleated wide martial hakama',
    legwear: 'white tabi socks',
  },
  {
    id: 'MG_G08', era: 'modern', gender: 'girl', occasion: 'gym', season: 'any', name: '纯白黑带跆拳道训练服',
    primaryColor: 'white', silhouette: 'dobok_uniform',
    top: 'white v-neck taekwondo dobok top with black collar trim', bottom: 'loose white cotton dobok pants',
    accessory: 'tied black martial arts waist belt',
  },
  {
    id: 'MG_SW01', era: 'modern', gender: 'girl', occasion: 'swim', season: 'summer', name: '藏青经典校园连体泳衣',
    primaryColor: 'navy', silhouette: 'school_swimsuit',
    dress: 'navy blue matte one-piece school swimsuit',
  },
  {
    id: 'MG_SW02', era: 'modern', gender: 'girl', occasion: 'swim', season: 'summer', name: '碎花荷叶比基尼薄纱罩衫',
    primaryColor: 'pink', silhouette: 'floral_bikini_coverup',
    outer: 'sheer white lace beach cover-up cardigan', top: 'pastel pink floral ruffled triangle bikini top',
    bottom: 'matching pastel pink tie-side bikini bottom', footwear: 'beige flat beach sandals',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_SW03', era: 'modern', gender: 'girl', occasion: 'swim', season: 'summer', name: '海蓝条纹运动分体泳衣',
    primaryColor: 'blue', silhouette: 'sporty_bikini',
    top: 'sky blue and white striped sporty racerback swim top', bottom: 'matching sky blue athletic swim briefs',
  },
  {
    id: 'MG_SW04', era: 'modern', gender: 'girl', occasion: 'swim', season: 'summer', name: '纯白蕾丝裙式连体泳衣',
    primaryColor: 'white', silhouette: 'skirted_one_piece',
    dress: 'white ruffled skirted one-piece swimsuit with subtle lace bodice', footwear: 'white pearl-trimmed flip-flops',
  },
  {
    id: 'MG_SW05', era: 'modern', gender: 'girl', occasion: 'swim', season: 'summer', name: '酒红挂脖露背度假比基尼',
    primaryColor: 'burgundy', silhouette: 'halter_bikini',
    top: 'deep burgundy halterneck strappy bikini top', bottom: 'matching deep burgundy high-cut bikini bottom',
  },
  {
    id: 'MG_SW06', era: 'modern', gender: 'girl', occasion: 'swim', season: 'summer', name: '黑金拉链长袖冲浪泳衣',
    primaryColor: 'black', silhouette: 'rashguard_swim',
    top: 'fitted black long-sleeve front-zip rashguard with gold seams', bottom: 'black athletic swim shorts',
  },

  // ==================== MODERN · GIRL · HOME (6 套) & SLEEP (6 套) ====================
  {
    id: 'MG_H01', era: 'modern', gender: 'girl', occasion: 'home', season: 'summer', name: '浅杏宽松长T居家短裤',
    primaryColor: 'beige', silhouette: 'home_tee_shorts',
    top: 'oversized soft beige cotton t-shirt', bottom: 'light gray soft cotton lounge shorts',
    footwear: 'fluffy cream indoor slippers',
  },
  {
    id: 'MG_H02', era: 'modern', gender: 'girl', occasion: 'home', season: 'any', name: '宽松男友风白衬衫居家装',
    primaryColor: 'white', silhouette: 'oversized_boyfriend_shirt',
    top: 'oversized crisp white cotton button-up shirt with loosely draped hem', bottom: 'soft pale gray cotton home shorts',
    wear: { sleeves: 'rolled', collar: 'open' },
  },
  {
    id: 'MG_H03', era: 'modern', gender: 'girl', occasion: 'home', season: 'spring_autumn', name: '奶油白宽松毛衣居家装',
    primaryColor: 'cream', silhouette: 'home_knit_sweater',
    top: 'oversized cozy cream knit sweater with dropped shoulders', bottom: 'soft oatmeal knit lounge shorts',
    footwear: 'warm beige plush indoor slippers',
  },
  {
    id: 'MG_H04', era: 'modern', gender: 'girl', occasion: 'home', season: 'winter', name: '浅粉毛绒连帽居家套装',
    primaryColor: 'pink', silhouette: 'fleece_lounge_set',
    top: 'soft pastel pink fluffy fleece pullover hoodie', bottom: 'matching pastel pink plush lounge pants',
    legwear: 'fluffy white home socks',
  },
  {
    id: 'MG_H05', era: 'modern', gender: 'girl', occasion: 'home', season: 'spring_autumn', name: '淡紫针织开衫居家吊带装',
    primaryColor: 'lavender', silhouette: 'lounge_cardigan_set',
    outer: 'soft lavender lightweight knit lounge cardigan', top: 'white ribbed cotton camisole',
    bottom: 'matching lavender wide-leg lounge pants',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MG_H06', era: 'modern', gender: 'girl', occasion: 'home', season: 'summer', name: '浅蓝棉麻家居吊带长裙',
    primaryColor: 'light blue', silhouette: 'cotton_home_dress',
    dress: 'relaxed pale blue breathable cotton-linen sleeveless home sundress',
    footwear: 'light gray linen house slippers',
  },
  {
    id: 'MG_P01', era: 'modern', gender: 'girl', occasion: 'sleep', season: 'any', name: '浅蓝竖条纹扣子睡衣',
    primaryColor: 'light blue', silhouette: 'pajama_set_blue',
    top: 'pastel blue vertical-striped button-up pajama shirt', bottom: 'matching pastel blue striped long pajama pants',
  },
  {
    id: 'MG_P02', era: 'modern', gender: 'girl', occasion: 'sleep', season: 'any', name: '樱粉真丝滚边睡衣套装',
    primaryColor: 'pink', silhouette: 'satin_pajama_set',
    top: 'pale pink satin button-up pajama shirt with white piping and soft sheen',
    bottom: 'matching pale pink loose satin pajama pants',
  },
  {
    id: 'MG_P03', era: 'modern', gender: 'girl', occasion: 'sleep', season: 'summer', name: '纯白棉质蕾丝细带睡裙',
    primaryColor: 'white', silhouette: 'cotton_nightgown',
    dress: 'white soft cotton lace-trimmed slip nightgown with thin shoulder straps and flowing hem',
  },
  {
    id: 'MG_P04', era: 'modern', gender: 'girl', occasion: 'sleep', season: 'summer', name: '香槟缎面V领吊带睡裙',
    primaryColor: 'cream', silhouette: 'satin_slip_nightdress',
    dress: 'champagne satin v-neck bias-cut slip nightdress with delicate lace neckline',
  },
  {
    id: 'MG_P05', era: 'modern', gender: 'girl', occasion: 'sleep', season: 'any', name: '纯白蓬松毛巾绒浴袍',
    primaryColor: 'white', silhouette: 'terrycloth_bathrobe',
    dress: 'fluffy white terrycloth bathrobe with tied waist sash',
  },
  {
    id: 'MG_P06', era: 'modern', gender: 'girl', occasion: 'sleep', season: 'spring_autumn', name: '藕荷紫真丝系带长睡袍',
    primaryColor: 'purple', silhouette: 'silk_sleep_robe',
    dress: 'dusty lavender silk long-sleeve wrap sleep robe with satin waist sash',
  },

  // ==================== MODERN · GIRL · FORMAL & CHEONGSAM (10 套) ====================
  {
    id: 'MG_F01', era: 'modern', gender: 'girl', occasion: 'formal', season: 'any', name: '深蓝露背缎面晚礼服',
    primaryColor: 'navy', silhouette: 'halter_evening_gown',
    dress: 'midnight blue satin halter evening gown with subtle lustrous sheen', footwear: 'silver strappy high heels',
    accessory: 'delicate silver pendant necklace',
  },
  {
    id: 'MG_F02', era: 'modern', gender: 'girl', occasion: 'formal', season: 'any', name: '酒红一字肩高开叉晚礼服',
    primaryColor: 'burgundy', silhouette: 'slit_satin_gown',
    dress: 'deep burgundy off-shoulder satin evening gown with draped neckline and high side slit',
    footwear: 'black glossy strappy stilettos',
  },
  {
    id: 'MG_F03', era: 'modern', gender: 'girl', occasion: 'formal', season: 'any', name: '香槟层叠薄纱梦幻礼裙',
    primaryColor: 'beige', silhouette: 'tulle_ball_gown',
    dress: 'champagne layered tulle formal dress with sweetheart bodice and delicate hem embroidery',
    footwear: 'champagne satin heeled pumps',
  },
  {
    id: 'MG_F04', era: 'modern', gender: 'girl', occasion: 'formal', season: 'any', name: '黑丝绒方领优雅小黑裙',
    primaryColor: 'black', silhouette: 'little_black_dress',
    dress: 'matte black velvet square-neck fitted cocktail midi dress', legwear: 'sheer black pantyhose',
    footwear: 'black patent pointed stilettos', accessory: 'single-strand pearl necklace',
  },
  {
    id: 'MG_F05', era: 'modern', gender: 'girl', occasion: 'formal', season: 'any', name: '象牙白蕾丝缎面婚纱',
    primaryColor: 'white', silhouette: 'wedding_dress',
    dress: 'white lace and satin wedding dress with fitted bodice and flowing bridal train',
    footwear: 'white satin bridal heels',
  },
  {
    id: 'MG_F06', era: 'modern', gender: 'girl', occasion: 'formal', season: 'any', name: '淡粉珠绣一字肩公主礼裙',
    primaryColor: 'pink', silhouette: 'pastel_princess_gown',
    dress: 'blush pink off-shoulder chiffon formal gown with delicate pearl bodice embroidery',
    footwear: 'white satin strappy heels',
  },
  {
    id: 'MG_F07', era: 'modern', gender: 'girl', occasion: 'formal', season: 'any', name: '翡翠绿真丝高开叉旗袍',
    primaryColor: 'green', silhouette: 'emerald_cheongsam',
    dress: 'emerald green silk cheongsam with mandarin collar, frog buttons, subtle floral jacquard and side slit',
    footwear: 'black satin low-heel pumps',
  },
  {
    id: 'MG_F08', era: 'modern', gender: 'girl', occasion: 'formal', season: 'summer', name: '月白青花刺绣短袖旗袍',
    primaryColor: 'white', silhouette: 'porcelain_cheongsam',
    dress: 'moon-white silk short-sleeve cheongsam with delicate blue porcelain floral embroidery along hem',
    footwear: 'white leather t-strap heels',
  },
  {
    id: 'MG_F09', era: 'modern', gender: 'girl', occasion: 'formal', season: 'winter', name: '酒红丝绒长袖复古旗袍',
    primaryColor: 'burgundy', silhouette: 'velvet_cheongsam',
    outer: 'cream faux-fur formal stole', dress: 'deep burgundy velvet long-sleeve cheongsam with gold piping',
    footwear: 'burgundy velvet heeled pumps',
    wear: { outerPlacement: 'draped' },
  },
  {
    id: 'MG_F10', era: 'modern', gender: 'girl', occasion: 'formal', season: 'any', name: '玄黑金线暗纹新中式礼裙',
    primaryColor: 'black', silhouette: 'neo_chinese_gown',
    dress: 'black silk-organza neo-Chinese evening dress with mandarin collar and subtle gold crane hem embroidery',
    footwear: 'black suede ankle-strap heels',
  },

  // ==================== MODERN · GIRL · JAPANESE / YUKATA / TAISHO (6 套) ====================
  {
    id: 'MG_J01', era: 'modern', gender: 'girl', occasion: 'japanese', season: 'summer', name: '靛蓝白花夏日浴衣',
    primaryColor: 'navy', silhouette: 'indigo_yukata',
    dress: 'indigo cotton summer yukata with subtle white floral print', footwear: 'traditional wooden geta sandals',
    accessory: 'crimson woven obi sash',
  },
  {
    id: 'MG_J02', era: 'modern', gender: 'girl', occasion: 'japanese', season: 'summer', name: '樱粉金鱼纹夏日浴衣',
    primaryColor: 'pink', silhouette: 'pink_yukata',
    dress: 'soft sakura pink cotton yukata with delicate goldfish and water-ripple print',
    footwear: 'wooden geta sandals with pink straps', accessory: 'pale yellow soft obi sash',
  },
  {
    id: 'MG_J03', era: 'modern', gender: 'girl', occasion: 'japanese', season: 'spring_autumn', name: '酒红矢絣大正女学生袴',
    primaryColor: 'burgundy', silhouette: 'taisho_hakama',
    top: 'patterned burgundy arrow-feather kimono top', bottom: 'dark navy pleated taisho hakama long skirt',
    footwear: 'brown leather lace-up ankle boots',
  },
  {
    id: 'MG_J04', era: 'modern', gender: 'girl', occasion: 'japanese', season: 'any', name: '红白传统神社巫女服',
    primaryColor: 'red', silhouette: 'miko_outfit',
    top: 'crisp white wide-sleeve chihaya shrine maiden kimono top', bottom: 'bright crimson pleated miko hakama',
    legwear: 'white tabi socks', footwear: 'red-strapped zori sandals',
  },
  {
    id: 'MG_J05', era: 'modern', gender: 'girl', occasion: 'japanese', season: 'any', name: '浅紫藤花正式振袖和服',
    primaryColor: 'purple', silhouette: 'furisode_kimono',
    dress: 'lavender silk long-sleeve furisode kimono with hanging wisteria embroidery',
    legwear: 'white tabi socks', footwear: 'gold brocade zori sandals', accessory: 'gold and white brocade obi sash',
  },
  {
    id: 'MG_J06', era: 'modern', gender: 'girl', occasion: 'japanese', season: 'any', name: '月白竹纹温泉旅馆浴衣',
    primaryColor: 'white', silhouette: 'onsen_yukata',
    dress: 'off-white soft cotton ryokan yukata with pale sage bamboo motif', accessory: 'slate blue cotton obi belt',
  },

  // ==================== MODERN · GIRL · THEME (6 套，仅明确主题场景触发) ====================
  {
    id: 'MG_T01', era: 'modern', gender: 'girl', occasion: 'theme', season: 'any', name: '黑白蕾丝古典女仆装',
    primaryColor: 'black', silhouette: 'classic_maid',
    dress: 'black puff-sleeve Victorian maid dress with crisp white ruffled apron and lace trim',
    legwear: 'white thigh-high stockings', footwear: 'black glossy mary janes', accessory: 'white lace maid headdress',
  },
  {
    id: 'MG_T02', era: 'modern', gender: 'girl', occasion: 'theme', season: 'any', name: '暗黑酒红哥特洛丽塔',
    primaryColor: 'black', silhouette: 'gothic_lolita',
    dress: 'black and deep crimson gothic lolita dress with bell sleeves, corset lacing and tiered lace hem',
    legwear: 'black lace-patterned tights', footwear: 'black platform strap shoes', accessory: 'black velvet rose choker',
  },
  {
    id: 'MG_T03', era: 'modern', gender: 'girl', occasion: 'theme', season: 'any', name: '草莓粉蝴蝶结甜系洛丽塔',
    primaryColor: 'pink', silhouette: 'sweet_lolita',
    dress: 'pastel strawberry pink sweet lolita jumper dress with white lace blouse, waist bows and ruffled skirt',
    legwear: 'white scalloped knee-high socks', footwear: 'pink glossy tea-party shoes',
  },
  {
    id: 'MG_T04', era: 'modern', gender: 'girl', occasion: 'theme', season: 'any', name: '星光蓝白舞台偶像打歌服',
    primaryColor: 'light blue', silhouette: 'idol_stage_costume',
    dress: 'sky blue and white layered pleated idol stage dress with gold star trim and ribbon waist bow',
    legwear: 'white asymmetrical thigh-high socks', footwear: 'white lace-up stage ankle boots',
  },
  {
    id: 'MG_T05', era: 'modern', gender: 'girl', occasion: 'theme', season: 'any', name: '黑色绸缎主题派对礼服',
    primaryColor: 'black', silhouette: 'party_corset_costume',
    dress: 'glossy black strapless satin stage bodysuit with white tailored collar and cuffs',
    legwear: 'sheer black pantyhose', footwear: 'black glossy stiletto heels', accessory: 'black satin bow tie',
  },
  {
    id: 'MG_T06', era: 'modern', gender: 'girl', occasion: 'theme', season: 'spring_autumn', name: '复古摩登橄榄绿洋装',
    primaryColor: 'olive', silhouette: 'vintage_modern_dress',
    dress: 'vintage belted olive green knee-length pleated dress with cream collar',
    legwear: 'sheer beige tights', footwear: 'brown leather mary janes', accessory: 'vintage cream cloche hat',
  },

  // ==================== MODERN · BOY (22 套) ====================
  {
    id: 'MB_D01', era: 'modern', gender: 'boy', occasion: 'daily', season: 'spring_autumn', name: '深灰夹克白T常服',
    primaryColor: 'charcoal', silhouette: 'bomber_trousers',
    outer: 'charcoal minimalist zip jacket', top: 'white crew-neck cotton t-shirt', bottom: 'black slim tapered trousers',
    footwear: 'white leather sneakers',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MB_D02', era: 'modern', gender: 'boy', occasion: 'daily', season: 'spring_autumn', name: '藏青连帽卫衣牛仔装',
    primaryColor: 'navy', silhouette: 'hoodie_jeans',
    top: 'navy heavyweight pullover hoodie', bottom: 'dark wash straight jeans',
    footwear: 'gray athletic sneakers',
  },
  {
    id: 'MB_D03', era: 'modern', gender: 'boy', occasion: 'daily', season: 'spring_autumn', name: '米褐格子衬衫休闲装',
    primaryColor: 'brown', silhouette: 'overshirt_chinos',
    outer: 'brown plaid flannel overshirt', top: 'heather gray cotton tee', bottom: 'khaki chino pants',
    footwear: 'brown suede sneakers',
    wear: { outerClosure: 'open', outerPlacement: 'worn', sleeves: 'rolled' },
  },
  {
    id: 'MB_D04', era: 'modern', gender: 'boy', occasion: 'daily', season: 'spring_autumn', name: '水洗牛仔夹克黑裤装',
    primaryColor: 'denim blue', silhouette: 'denim_jacket_boy',
    outer: 'medium wash classic denim jacket', top: 'heather gray crew-neck tee', bottom: 'black slim straight jeans',
    footwear: 'black canvas high-top sneakers',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MB_D05', era: 'modern', gender: 'boy', occasion: 'daily', season: 'spring_autumn', name: '军绿飞行夹克工装裤',
    primaryColor: 'olive', silhouette: 'ma1_cargo_boy',
    outer: 'olive green nylon bomber jacket', top: 'black cotton t-shirt', bottom: 'dark charcoal cargo trousers',
    footwear: 'black leather lace-up boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MB_D06', era: 'modern', gender: 'boy', occasion: 'daily', season: 'spring_autumn', name: '米白针织开衫学院常服',
    primaryColor: 'cream', silhouette: 'cardigan_boy',
    outer: 'cream relaxed ribbed knit cardigan', top: 'navy and white striped cotton shirt', bottom: 'dark navy relaxed trousers',
    footwear: 'white minimal leather sneakers',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MB_SU01', era: 'modern', gender: 'boy', occasion: 'daily', season: 'summer', name: '清爽白T灰短裤夏装',
    primaryColor: 'white', silhouette: 'summer_tee_shorts_boy',
    top: 'relaxed white heavyweight cotton short-sleeve t-shirt', bottom: 'slate gray knee-length cotton shorts',
    footwear: 'white low-top athletic sneakers',
  },
  {
    id: 'MB_SU02', era: 'modern', gender: 'boy', occasion: 'daily', season: 'summer', name: '浅蓝亚麻短袖衬衫米白裤',
    primaryColor: 'light blue', silhouette: 'linen_shirt_boy',
    top: 'light blue breathable short-sleeve linen button-up shirt', bottom: 'off-white straight cotton chinos',
    footwear: 'tan suede loafers',
  },
  {
    id: 'MB_SU03', era: 'modern', gender: 'boy', occasion: 'daily', season: 'summer', name: '黑色Polo衫休闲短裤',
    primaryColor: 'black', silhouette: 'polo_shorts_boy',
    top: 'fitted black knit short-sleeve polo shirt', bottom: 'beige tailored knee-length shorts',
    footwear: 'gray knit running sneakers',
  },
  {
    id: 'MB_WI01', era: 'modern', gender: 'boy', occasion: 'daily', season: 'winter', name: '驼色长款羊毛大衣冬装',
    primaryColor: 'brown', silhouette: 'camel_overcoat_boy',
    outer: 'camel tailored long wool overcoat', top: 'black fine-knit turtleneck sweater', bottom: 'charcoal wool dress trousers',
    footwear: 'black leather chelsea boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MB_WI02', era: 'modern', gender: 'boy', occasion: 'daily', season: 'winter', name: '深灰立领羽绒夹克冬装',
    primaryColor: 'gray', silhouette: 'puffer_boy',
    outer: 'dark gray matte stand-collar down puffer jacket', top: 'cream knitted crewneck sweater',
    bottom: 'dark indigo straight jeans', footwear: 'brown winter leather boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MB_WI03', era: 'modern', gender: 'boy', occasion: 'daily', season: 'winter', name: '黑色双排扣短大衣酒红毛衣',
    primaryColor: 'black', silhouette: 'peacoat_boy',
    outer: 'black wool double-breasted pea coat', top: 'burgundy knit pullover sweater', bottom: 'dark gray tailored trousers',
    footwear: 'black polished derby shoes', accessory: 'charcoal wool scarf',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MB_S01', era: 'modern', gender: 'boy', occasion: 'school', season: 'any', name: '深蓝学院西装校服',
    primaryColor: 'navy', silhouette: 'school_blazer_boy',
    outer: 'navy school blazer', top: 'white collared button-down shirt', bottom: 'charcoal school trousers',
    footwear: 'black leather loafers', accessory: 'striped navy necktie',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MB_S02', era: 'modern', gender: 'boy', occasion: 'school', season: 'any', name: '黑色立领日式学生服',
    primaryColor: 'black', silhouette: 'gakuran_boy',
    outer: 'black stand-collar Japanese gakuran uniform jacket with gold buttons', bottom: 'matching black straight school trousers',
    footwear: 'black leather loafers',
    wear: { outerClosure: 'closed', outerPlacement: 'worn' },
  },
  {
    id: 'MB_W01', era: 'modern', gender: 'boy', occasion: 'work', season: 'any', name: '深蓝商务三件套西装',
    primaryColor: 'navy', silhouette: 'business_suit_boy',
    outer: 'tailored dark navy business suit jacket', top: 'crisp white dress shirt', bottom: 'matching dark navy dress trousers',
    footwear: 'polished black dress shoes', accessory: 'burgundy silk necktie',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MB_W02', era: 'modern', gender: 'boy', occasion: 'work', season: 'any', name: '白衬衫卷袖深灰西装马甲',
    primaryColor: 'charcoal', silhouette: 'waistcoat_work_boy',
    outer: 'charcoal tailored suit waistcoat', top: 'white collared dress shirt', bottom: 'matching charcoal tailored dress pants',
    footwear: 'dark brown oxford dress shoes', accessory: 'dark navy silk tie',
    wear: { outerClosure: 'closed', outerPlacement: 'worn', sleeves: 'rolled' },
  },
  {
    id: 'MB_G01', era: 'modern', gender: 'boy', occasion: 'gym', season: 'any', name: '黑白条纹运动套装',
    primaryColor: 'black', silhouette: 'tracksuit_boy',
    outer: 'black zip-up athletic track jacket with white sleeve stripes', top: 'white athletic sports tee',
    bottom: 'black athletic track pants', footwear: 'black and white running shoes',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MB_SW01', era: 'modern', gender: 'boy', occasion: 'swim', season: 'summer', name: '深蓝白边男士沙滩泳裤',
    primaryColor: 'navy', silhouette: 'swim_trunks_boy',
    bottom: 'dark navy knee-length swim trunks with white side stripe',
  },
  {
    id: 'MB_H01', era: 'modern', gender: 'boy', occasion: 'home', season: 'any', name: '浅灰居家T恤抽绳长裤',
    primaryColor: 'gray', silhouette: 'home_lounge_boy',
    top: 'soft light gray cotton t-shirt', bottom: 'navy drawstring cotton lounge pants',
  },
  {
    id: 'MB_P01', era: 'modern', gender: 'boy', occasion: 'sleep', season: 'any', name: '深灰条纹棉质扣子睡衣',
    primaryColor: 'gray', silhouette: 'pajama_boy',
    top: 'charcoal striped long-sleeve cotton pajama shirt', bottom: 'matching charcoal striped pajama pants',
  },
  {
    id: 'MB_F01', era: 'modern', gender: 'boy', occasion: 'formal', season: 'any', name: '经典黑色燕尾领结晚礼服',
    primaryColor: 'black', silhouette: 'tuxedo_boy',
    outer: 'black satin-lapel formal tuxedo jacket', top: 'crisp white pleated formal shirt',
    bottom: 'matching black formal trousers', footwear: 'black patent formal shoes', accessory: 'black silk bow tie',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'MB_J01', era: 'modern', gender: 'boy', occasion: 'japanese', season: 'summer', name: '墨蓝麻纹夏日男士浴衣',
    primaryColor: 'navy', silhouette: 'boy_yukata',
    dress: 'deep indigo linen summer men yukata with subtle geometric weave',
    footwear: 'dark wooden geta sandals', accessory: 'charcoal woven kaku obi sash',
  },

  // ==================== ANCIENT_WUXIA (古风 / 武侠 / 仙侠 / 宫廷，20 套：13 女 + 7 男) ====================
  {
    id: 'AG_D01', era: 'ancient_wuxia', gender: 'girl', occasion: 'daily', season: 'spring_autumn', name: '月白青莲齐胸襦裙',
    primaryColor: 'white', silhouette: 'hanfu_ruqun',
    outer: 'sheer pale cyan silk long beizi robe', dress: 'moon-white and celadon embroidered chest-high hanfu dress',
    footwear: 'white embroidered cloth shoes', accessory: 'flowing pale cyan silk pibo ribbon',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'AG_D02', era: 'ancient_wuxia', gender: 'girl', occasion: 'daily', season: 'any', name: '绯红玄黑侠女劲装',
    primaryColor: 'crimson', silhouette: 'wuxia_martial',
    top: 'crimson cross-collar martial arts tunic with black trim', bottom: 'black pleated divided riding skirt over dark trousers',
    footwear: 'black leather martial boots', accessory: 'black embroidered leather waist sash and wrist guards',
  },
  {
    id: 'AG_D03', era: 'ancient_wuxia', gender: 'girl', occasion: 'daily', season: 'spring_autumn', name: '藕粉织锦交领袄裙',
    primaryColor: 'pink', silhouette: 'hanfu_aoqun',
    top: 'dusty pink jacquard cross-collar hanfu jacket', bottom: 'cream gold-woven pleated mamian skirt',
    footwear: 'pink embroidered silk slippers', accessory: 'carved jade waist pendant',
  },
  {
    id: 'AG_D04', era: 'ancient_wuxia', gender: 'girl', occasion: 'daily', season: 'any', name: '翠绿竹纹广袖仙侠纱裙',
    primaryColor: 'green', silhouette: 'xianxia_wide_sleeve',
    dress: 'jade green wide-sleeve silk xianxia robe with bamboo hem embroidery',
    footwear: 'white silk embroidered shoes', accessory: 'white silk waist sash with jade tassel',
  },
  {
    id: 'AG_D05', era: 'ancient_wuxia', gender: 'girl', occasion: 'daily', season: 'winter', name: '黛紫云纹贵女冬绒斗篷装',
    primaryColor: 'purple', silhouette: 'noble_hanfu_winter',
    outer: 'deep plum velvet fur-trimmed cloud-pattern short cape', dress: 'lavender silk layered cross-collar hanfu gown',
    footwear: 'embroidered plum silk winter shoes',
    wear: { outerClosure: 'closed', outerPlacement: 'worn' },
  },
  {
    id: 'AG_D06', era: 'ancient_wuxia', gender: 'girl', occasion: 'daily', season: 'any', name: '纯白金边清冷仙门道袍',
    primaryColor: 'white', silhouette: 'xianxia_daoist',
    outer: 'flowing pure white silk wide-sleeve outer robe with pale gold cloud border',
    dress: 'white layered cross-collar cultivator inner robe', footwear: 'white silk-trimmed cloud boots',
    accessory: 'pale blue braided waist sash with jade token',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'AG_D07', era: 'ancient_wuxia', gender: 'girl', occasion: 'formal', season: 'any', name: '明黄织金宫廷大袖华服',
    primaryColor: 'yellow', silhouette: 'palace_court_hanfu',
    outer: 'sheer golden-amber embroidered court wide-sleeve daxiushan robe',
    dress: 'ivory and crimson silk palace ruqun gown with gold brocade trim', footwear: 'crimson silk pearl-trimmed shoes',
    accessory: 'flowing golden silk pibo ribbon',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'AG_D08', era: 'ancient_wuxia', gender: 'girl', occasion: 'daily', season: 'any', name: '藏青轻便江湖暗卫劲装',
    primaryColor: 'navy', silhouette: 'assassin_wuxia',
    top: 'dark navy fitted cross-collar martial jacket with narrow cuffs', bottom: 'matching dark navy fitted trousers with split tunic hem',
    footwear: 'soft black cloth martial boots', accessory: 'dark leather bracers and buckled waist sash',
  },
  {
    id: 'AG_D09', era: 'ancient_wuxia', gender: 'girl', occasion: 'daily', season: 'summer', name: '浅蓝烟罗夏款齐腰襦裙',
    primaryColor: 'light blue', silhouette: 'summer_hanfu',
    top: 'sheer sky blue gauze cross-collar short hanfu blouse', bottom: 'flowing ice-blue pleated silk waist-high long skirt',
    footwear: 'pale blue embroidered cloth shoes',
  },
  {
    id: 'AG_D10', era: 'ancient_wuxia', gender: 'girl', occasion: 'daily', season: 'any', name: '玄黑银饰苗疆异域裙装',
    primaryColor: 'black', silhouette: 'miao_ethnic',
    top: 'black indigo embroidered short ethnic jacket with intricate silver collar ornaments',
    bottom: 'deep indigo finely pleated ethnic skirt with colorful hem bands', footwear: 'black embroidered cloth shoes',
    accessory: 'layered silver waist chains and bells',
  },
  {
    id: 'AG_D11', era: 'ancient_wuxia', gender: 'girl', occasion: 'daily', season: 'spring_autumn', name: '鹅黄春衫鹅蛋青马面裙',
    primaryColor: 'yellow', silhouette: 'ming_mamian',
    top: 'soft butter-yellow stand-collar Ming silk short jacket with gold buttons',
    bottom: 'celadon green silk woven pleated mamian long skirt', footwear: 'cream embroidered silk flat shoes',
  },
  {
    id: 'AG_D12', era: 'ancient_wuxia', gender: 'girl', occasion: 'formal', season: 'any', name: '正红金凤中式古风嫁衣',
    primaryColor: 'red', silhouette: 'chinese_wedding_hanfu',
    dress: 'vermilion red heavily gold-embroidered phoenix traditional Chinese wedding robe with wide sleeves',
    footwear: 'red gold-embroidered silk bridal shoes', accessory: 'ornate gold-tasseled cloud shoulder cape',
  },
  {
    id: 'AG_D13', era: 'ancient_wuxia', gender: 'girl', occasion: 'school', season: 'spring_autumn', name: '素青梅纹书院女弟子装',
    primaryColor: 'teal', silhouette: 'academy_hanfu',
    top: 'pale teal linen cross-collar academy hanfu top with subtle plum-blossom cuff embroidery',
    bottom: 'slate gray pleated cotton long skirt', footwear: 'simple dark cloth shoes',
  },
  {
    id: 'AB_D01', era: 'ancient_wuxia', gender: 'boy', occasion: 'daily', season: 'any', name: '青灰竹影文士广袖长袍',
    primaryColor: 'teal', silhouette: 'scholar_robe',
    dress: 'slate blue-green wide-sleeve cross-collar hanfu scholar robe', footwear: 'black cloth scholar boots',
    accessory: 'dark navy silk waist sash with jade pendant',
  },
  {
    id: 'AB_D02', era: 'ancient_wuxia', gender: 'boy', occasion: 'daily', season: 'any', name: '玄墨银边侠客劲装',
    primaryColor: 'black', silhouette: 'wuxia_boy_martial',
    top: 'black silver-trimmed cross-collar martial jacket', bottom: 'charcoal fitted martial trousers',
    footwear: 'black wrapped martial boots', accessory: 'dark leather bracers and waist belt',
  },
  {
    id: 'AB_D03', era: 'ancient_wuxia', gender: 'boy', occasion: 'daily', season: 'any', name: '月白谪仙宽袖道袍',
    primaryColor: 'white', silhouette: 'immortal_white_robe',
    outer: 'translucent white gauze wide-sleeve immortal outer robe', dress: 'moon-white silk cross-collar inner hanfu robe',
    footwear: 'white cloud-pattern boots', accessory: 'silver-accented ice-blue waist sash',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'AB_D04', era: 'ancient_wuxia', gender: 'boy', occasion: 'formal', season: 'any', name: '深红金纹世家王爷锦袍',
    primaryColor: 'burgundy', silhouette: 'prince_brocade_robe',
    dress: 'deep crimson jacquard round-collar imperial brocade robe with gold cloud trim',
    footwear: 'black satin official boots', accessory: 'gilded jade waist belt',
  },
  {
    id: 'AB_D05', era: 'ancient_wuxia', gender: 'boy', occasion: 'daily', season: 'any', name: '玄甲红披风少年将军装',
    primaryColor: 'black', silhouette: 'general_light_armor',
    outer: 'weathered crimson battle cloak', top: 'dark lamellar shoulder and chest armor over black martial tunic',
    bottom: 'black armored-hem riding trousers', footwear: 'dark iron-plated leather boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'AB_D06', era: 'ancient_wuxia', gender: 'boy', occasion: 'daily', season: 'summer', name: '素麻短打江湖游侠装',
    primaryColor: 'brown', silhouette: 'wanderer_wuxia',
    top: 'earthy hemp-brown rough-woven cross-collar short martial tunic', bottom: 'dark brown wrapped-calf cloth trousers',
    footwear: 'sturdy cloth-wrapped boots', accessory: 'worn leather waist sash',
  },
  {
    id: 'AB_D07', era: 'ancient_wuxia', gender: 'boy', occasion: 'daily', season: 'winter', name: '藏青貂领冬日公子大氅',
    primaryColor: 'navy', silhouette: 'winter_noble_cloak',
    outer: 'deep navy heavy wool winter cloak with dark fur collar', dress: 'ivory embroidered silk cross-collar winter robe',
    footwear: 'black lined leather winter boots',
    wear: { outerClosure: 'closed', outerPlacement: 'worn' },
  },

  // ==================== MEDIEVAL_FANTASY (中世纪 / 西幻 / 异世界，18 套：12 女 + 6 男) ====================
  {
    id: 'FG_D01', era: 'medieval_fantasy', gender: 'girl', occasion: 'daily', season: 'any', name: '深蓝星纹法师袍',
    primaryColor: 'navy', silhouette: 'mage_robe',
    outer: 'midnight blue gold-trimmed hooded mage cloak', dress: 'ivory and navy belted fantasy academy tunic dress',
    legwear: 'dark brown tights', footwear: 'brown leather mid-calf boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'FG_D02', era: 'medieval_fantasy', gender: 'girl', occasion: 'daily', season: 'any', name: '银白圣骑士轻甲装',
    primaryColor: 'white', silhouette: 'knight_armor',
    outer: 'white linen half-cape with gold clasp', top: 'polished silver breastplate over white fitted tunic',
    bottom: 'navy pleated battle skirt over dark tights', footwear: 'silver-plated leather knee boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'FG_D03', era: 'medieval_fantasy', gender: 'girl', occasion: 'daily', season: 'any', name: '森林绿游侠皮甲装',
    primaryColor: 'green', silhouette: 'ranger_leather',
    outer: 'forest green hooded travel cloak', top: 'brown laced leather corset over cream linen blouse',
    bottom: 'dark olive fitted riding breeches', footwear: 'brown laced leather boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'FG_D04', era: 'medieval_fantasy', gender: 'girl', occasion: 'formal', season: 'any', name: '酒红丝绒贵族礼裙',
    primaryColor: 'burgundy', silhouette: 'noble_gown',
    dress: 'burgundy velvet corseted medieval gown with gold lace trim and bell sleeves',
    footwear: 'dark brown leather heeled ankle boots', accessory: 'gold filigree choker',
  },
  {
    id: 'FG_D05', era: 'medieval_fantasy', gender: 'girl', occasion: 'daily', season: 'any', name: '洁白金边圣女牧师长袍',
    primaryColor: 'white', silhouette: 'cleric_vestments',
    outer: 'white hooded ceremonial shoulder cape with gold embroidery',
    dress: 'pure white flowing pleated cleric gown with blue and gold waist sash', footwear: 'white soft leather boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'FG_D06', era: 'medieval_fantasy', gender: 'girl', occasion: 'daily', season: 'any', name: '黑紫星月魔女尖帽装',
    primaryColor: 'purple', silhouette: 'witch_outfit',
    dress: 'black and deep violet layered corset witch dress with wide ruffled sleeves',
    legwear: 'black opaque tights', footwear: 'black buckled heeled witch boots', accessory: 'wide-brimmed pointed black witch hat',
  },
  {
    id: 'FG_D07', era: 'medieval_fantasy', gender: 'girl', occasion: 'work', season: 'any', name: '米褐系带酒馆女侍裙',
    primaryColor: 'beige', silhouette: 'tavern_dirndl',
    dress: 'warm brown laced bodice dirndl dress over off-white puff-sleeve linen blouse',
    footwear: 'brown leather low-heel shoes', accessory: 'cream linen waist apron',
  },
  {
    id: 'FG_D08', era: 'medieval_fantasy', gender: 'girl', occasion: 'school', season: 'any', name: '深绿烫金魔法学院制服',
    primaryColor: 'dark green', silhouette: 'magic_academy_uniform',
    outer: 'emerald green gold-trimmed cropped academy jacket', top: 'ivory ruffled jabot blouse',
    bottom: 'black high-waisted pleated academy skirt', legwear: 'black thigh-high socks', footwear: 'black buckled ankle boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'FG_D09', era: 'medieval_fantasy', gender: 'girl', occasion: 'daily', season: 'summer', name: '翠绿轻纱精灵弓手装',
    primaryColor: 'green', silhouette: 'elf_archer',
    dress: 'leaf-green asymmetrical silk and leather elven tunic dress with gilded leaf embroidery',
    footwear: 'laced brown woodland knee boots', accessory: 'engraved leather forearm bracers',
  },
  {
    id: 'FG_D10', era: 'medieval_fantasy', gender: 'girl', occasion: 'daily', season: 'winter', name: '冰蓝毛边北境雪地斗篷',
    primaryColor: 'light blue', silhouette: 'winter_fantasy_cloak',
    outer: 'ice-blue heavy wool hooded cloak trimmed with thick white fur',
    dress: 'slate blue embroidered wool winter dress', footwear: 'fur-lined white and brown leather boots',
    wear: { outerClosure: 'closed', outerPlacement: 'worn' },
  },
  {
    id: 'FG_D11', era: 'medieval_fantasy', gender: 'girl', occasion: 'daily', season: 'any', name: '暗红皮质盗贼刺客轻装',
    primaryColor: 'red', silhouette: 'rogue_leather',
    top: 'dark crimson and black fitted leather rogue vest over charcoal long-sleeve shirt',
    bottom: 'black fitted leather-strapped breeches', footwear: 'silent black laced calf boots',
    accessory: 'utility leather belt with pouches',
  },
  {
    id: 'FG_D12', era: 'medieval_fantasy', gender: 'girl', occasion: 'formal', season: 'spring_autumn', name: '象牙白蕾丝贵族茶会裙',
    primaryColor: 'cream', silhouette: 'noble_tea_gown',
    dress: 'ivory silk and lace aristocratic tea gown with pastel blue ribbon sash and layered petticoat',
    footwear: 'cream ribbon-tied low heels',
  },
  {
    id: 'FB_D01', era: 'medieval_fantasy', gender: 'boy', occasion: 'daily', season: 'any', name: '深褐旅人皮甲斗篷',
    primaryColor: 'brown', silhouette: 'traveler_cloak',
    outer: 'weathered dark brown travel cloak', top: 'tan leather jerkin over off-white linen tunic',
    bottom: 'charcoal wool breeches', footwear: 'rugged brown leather riding boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'FB_D02', era: 'medieval_fantasy', gender: 'boy', occasion: 'daily', season: 'any', name: '藏青金边贵族骑士常服',
    primaryColor: 'navy', silhouette: 'noble_doublet',
    top: 'navy velvet high-collar nobleman doublet with silver buttons', bottom: 'black fitted riding trousers',
    footwear: 'tall black leather boots', accessory: 'embossed leather belt',
  },
  {
    id: 'FB_D03', era: 'medieval_fantasy', gender: 'boy', occasion: 'daily', season: 'any', name: '银钢轻甲皇家骑士装',
    primaryColor: 'white', silhouette: 'royal_knight_boy',
    outer: 'royal blue shoulder mantle with gold trim', top: 'polished steel pauldrons and breastplate over white surcoat',
    bottom: 'dark gray armored breeches', footwear: 'steel-greaved leather boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'FB_D04', era: 'medieval_fantasy', gender: 'boy', occasion: 'daily', season: 'any', name: '深灰兜帽高阶法师长袍',
    primaryColor: 'gray', silhouette: 'archmage_robe_boy',
    outer: 'charcoal rune-trimmed hooded mage robe', top: 'silver-buttoned dark inner tunic',
    bottom: 'black fitted trousers', footwear: 'dark buckled leather boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'FB_D05', era: 'medieval_fantasy', gender: 'boy', occasion: 'daily', season: 'any', name: '翠绿林地游侠长弓手装',
    primaryColor: 'green', silhouette: 'woodland_ranger_boy',
    outer: 'deep forest green hooded ranger cloak', top: 'olive laced linen tunic with brown leather shoulder guard',
    bottom: 'dark brown rugged breeches', footwear: 'tall laced hunting boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'FB_D06', era: 'medieval_fantasy', gender: 'boy', occasion: 'formal', season: 'any', name: '墨黑高领领主礼服大衣',
    primaryColor: 'black', silhouette: 'aristocrat_coat_boy',
    outer: 'black velvet high-collar aristocrat tailcoat with silver embroidery', top: 'white ruffled cravat dress shirt',
    bottom: 'black tailored riding trousers', footwear: 'polished black formal boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },

  // ==================== SCIFI (科幻 / 赛博 / 星际，12 套：8 女 + 4 男) ====================
  {
    id: 'SG_D01', era: 'scifi', gender: 'girl', occasion: 'daily', season: 'any', name: '黑白青光机能赛博夹克',
    primaryColor: 'white', silhouette: 'techwear_jacket',
    outer: 'white cropped cybernetic techwear jacket with cyan seam piping', top: 'black seamless compression turtleneck',
    bottom: 'charcoal tactical cargo mini skirt', legwear: 'matte black technical tights', footwear: 'chunky white and black tech boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'SG_D02', era: 'scifi', gender: 'girl', occasion: 'work', season: 'any', name: '深蓝未来星舰女军官制服',
    primaryColor: 'navy', silhouette: 'starship_uniform',
    top: 'fitted navy futuristic officer jacket with silver shoulder seams', bottom: 'matching navy slim high-waisted uniform trousers',
    footwear: 'sleek black metallic-trimmed boots',
    wear: { outerClosure: 'closed', outerPlacement: 'worn' },
  },
  {
    id: 'SG_D03', era: 'scifi', gender: 'girl', occasion: 'daily', season: 'any', name: '绯橙霓虹街头冲锋机能装',
    primaryColor: 'orange', silhouette: 'cyber_street',
    outer: 'cropped neon-orange technical windbreaker shell jacket', top: 'charcoal cropped tech top',
    bottom: 'black strapped tactical joggers', footwear: 'black high-top cyber sneakers',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'SG_D04', era: 'scifi', gender: 'girl', occasion: 'daily', season: 'any', name: '纯白红线机甲驾驶紧身服',
    primaryColor: 'white', silhouette: 'pilot_plugsuit',
    dress: 'sleek white and crimson segmented sci-fi pilot bodysuit with matte carbon panels',
    footwear: 'integrated white metallic-accented pilot boots',
  },
  {
    id: 'SG_D05', era: 'scifi', gender: 'girl', occasion: 'work', season: 'any', name: '暗灰多袋机械师连体工装',
    primaryColor: 'gray', silhouette: 'mechanic_jumpsuit',
    dress: 'charcoal utilitarian sci-fi mechanic jumpsuit with rolled sleeves and tool belt',
    top: 'burnt orange fitted ribbed tank top', footwear: 'heavy dark steel-toe work boots',
    wear: { outerPlacement: 'waist' },
  },
  {
    id: 'SG_D06', era: 'scifi', gender: 'girl', occasion: 'school', season: 'any', name: '银白透明质感未来学院服',
    primaryColor: 'white', silhouette: 'future_academy',
    outer: 'translucent frosted-white cropped tech school jacket', top: 'ice-blue geometric-collar uniform blouse',
    bottom: 'silver-gray pleated asymmetric mini skirt', legwear: 'white cyber-striped thigh-high socks',
    footwear: 'sleek white platform tech sneakers',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'SG_D07', era: 'scifi', gender: 'girl', occasion: 'daily', season: 'any', name: '墨黑荧光紫赛博改良旗袍',
    primaryColor: 'purple', silhouette: 'cyber_cheongsam',
    outer: 'cropped matte black technical bomber jacket',
    dress: 'black holographic-purple trimmed sleeveless cyber cheongsam with high side slit',
    legwear: 'sheer black tech-seam tights', footwear: 'black platform buckle boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'SG_D08', era: 'scifi', gender: 'girl', occasion: 'formal', season: 'any', name: '星河渐变更衣星际晚礼服',
    primaryColor: 'blue', silhouette: 'galactic_gown',
    dress: 'iridescent deep blue and silver liquid-silk futuristic evening gown with sculpted metallic collar',
    footwear: 'silver translucent-heel stilettos',
  },
  {
    id: 'SB_D01', era: 'scifi', gender: 'boy', occasion: 'daily', season: 'any', name: '石墨灰机能战术夹克',
    primaryColor: 'charcoal', silhouette: 'techwear_boy',
    outer: 'graphite technical shell jacket with muted cyan seam lines', top: 'black mock-neck tactical undersleeve',
    bottom: 'charcoal multi-pocket tech trousers', footwear: 'black rugged cyber boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'SB_D02', era: 'scifi', gender: 'boy', occasion: 'work', season: 'any', name: '深蓝星舰舰长立领制服',
    primaryColor: 'navy', silhouette: 'captain_uniform_boy',
    outer: 'tailored dark navy futuristic high-collar officer coat with silver insignia',
    bottom: 'matching dark navy straight uniform pants', footwear: 'polished black futuristic dress boots',
    wear: { outerClosure: 'closed', outerPlacement: 'worn' },
  },
  {
    id: 'SB_D03', era: 'scifi', gender: 'boy', occasion: 'daily', season: 'any', name: '做旧棕皮赏金猎人风衣',
    primaryColor: 'brown', silhouette: 'bounty_hunter_boy',
    outer: 'weathered dark brown cyber-leather long trench coat', top: 'heather gray armored-seam henley shirt',
    bottom: 'black cargo utility trousers', footwear: 'heavy dark tactical boots',
    wear: { outerClosure: 'open', outerPlacement: 'worn' },
  },
  {
    id: 'SB_D04', era: 'scifi', gender: 'boy', occasion: 'work', season: 'any', name: '纯白黑纹空间站科研制服',
    primaryColor: 'white', silhouette: 'scientist_scifi_boy',
    outer: 'clean white asymmetric-lapel futuristic lab coat with black trim', top: 'black seamless turtleneck',
    bottom: 'slate gray slim tech trousers', footwear: 'clean white minimalist sci-fi sneakers',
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

export function inferSeasonFromContext(contextText = ''): WardrobeSeason {
  const text = contextText.toLowerCase();
  if (/寒冬|严冬|冬天|冬季|大雪|飘雪|下雪|积雪|雪地|寒风|刺骨|冰冷|暖气|羽绒服|围巾|棉服|冬装|winter|snow(?:y|ing)?|freezing|blizzard|frosty/.test(text)) {
    return 'winter';
  }
  if (/盛夏|酷暑|夏天|夏季|烈日|骄阳|炎热|闷热|蝉鸣|空调房|海边|沙滩|泳池|夏装|短袖|summer|hot sun|sweltering|heatwave|beach|poolside/.test(text)) {
    return 'summer';
  }
  if (/春天|春季|初春|秋天|秋季|深秋|秋风|微凉|银杏|枫叶|落叶|spring|autumn|fall|chilly|breeze/.test(text)) {
    return 'spring_autumn';
  }
  return 'any';
}

export function inferOccasionFromContext(contextText = '', dressCode = ''): WardrobeOccasion {
  const text = `${contextText} ${dressCode}`.toLowerCase();
  if (/睡衣|睡裙|浴袍|卧床|就寝|睡觉|凌晨.*床|pajama|sleepwear|nightgown|bathrobe|bedtime/.test(text)) return 'sleep';
  if (/泳池|游泳|海滩|沙滩|海边|戏水|水上乐园|温泉池|泳衣|比基尼|swim(?:ming|suit|wear)?|bikini|pool|beach/.test(text)) return 'swim';
  if (/祭典|庙会|花火大会|烟花大会|浴衣|神社|巫女|温泉旅馆|大正|和服|yukata|kimono|shrine|matsuri|taisho|onsen ryokan/.test(text)) return 'japanese';
  if (/女仆咖啡|女仆装|哥特|洛丽塔|lolita|漫展|cosplay|打歌服|偶像舞台|兔女郎|maid cafe|gothic lolita|idol stage/.test(text)) return 'theme';
  if (/体育课|运动会|操场|健身房|瑜伽|网球|球场|训练|跑步|道场|剑道|弓道|跆拳道|gym|sports|track|workout|athletic|tennis|yoga/.test(text)) return 'gym';
  if (/教室|课堂|校园|学校|校服|上学|放学|教学楼|学生会|书院|魔法学院|classroom|school|campus|uniform|academy/.test(text)) return 'school';
  if (/晚宴|舞会|宴会|典礼|红毯|礼服|婚纱|婚礼|旗袍|嫁衣|gala|banquet|ballroom|formal|wedding|cheongsam/.test(text)) return 'formal';
  if (/办公室|会议室|写字楼|公司|职场|上班|诊所|医院|护士|警局|咖啡店员|酒馆|office|boardroom|workplace|suit|clinic|nurse|barista/.test(text)) return 'work';
  if (/家里|客厅|居家|卧室|宅家|宿舍|home|living room|apartment|lounge|dorm/.test(text)) return 'home';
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
  if (/green|olive|emerald|jade/.test(c)) return 'green';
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
    if (/gown|evening|wedding/.test(dress)) return 'gown';
    if (/cheongsam|qipao/.test(dress)) return 'cheongsam';
    if (/yukata|kimono/.test(dress)) return 'kimono';
    if (/hanfu|robe/.test(dress)) return 'robe';
    if (/swimsuit/.test(dress)) return 'swimsuit';
    return 'dress';
  }
  if (/trench|overcoat|wool coat|duffel coat|cloak|cape/.test(outer)) return 'long_coat';
  if (/blazer|suit/.test(outer)) return 'blazer';
  if (/cardigan/.test(outer)) return 'cardigan';
  if (/leather jacket|denim jacket|windbreaker|bomber|track jacket|zip jacket|puffer|sherpa/.test(outer)) return 'short_jacket';
  if (/hoodie|sweatshirt/.test(top)) return 'hoodie';
  if (/sweater|turtleneck/.test(top)) return 'sweater';
  if (/jeans|pants|trousers|slacks|shorts|breeches/.test(bottom)) return 'pants';
  if (/skirt|hakama/.test(bottom)) return 'skirt';
  return '';
}

export interface PickTemplateOptions {
  era?: WorldEra | string;
  gender?: GenderKind;
  occasion?: WardrobeOccasion;
  season?: WardrobeSeason;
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

function seasonMismatchPenalty(requested: WardrobeSeason, tplSeason: WardrobeSeason | undefined): number {
  const actual = tplSeason ?? 'any';
  if (requested === 'any' || actual === 'any' || requested === actual) return 0;
  // 夏冬完全相反施加重罚（避免大雪天推荐无袖短裙、酷暑推荐羊绒大衣）
  if ((requested === 'summer' && actual === 'winter') || (requested === 'winter' && actual === 'summer')) return 50;
  return 10;
}

export function pickWardrobeTemplates(options: PickTemplateOptions, count = 1): WardrobeTemplate[] {
  const era = normalizeWardrobeEra(options.era);
  const gender: 'girl' | 'boy' = options.gender === 'boy' ? 'boy' : 'girl';
  const occasion = options.occasion ?? 'daily';
  const season = options.season ?? 'any';
  const usedColors = options.usedColors ?? new Set<string>();
  const usedSilhouettes = options.usedSilhouettes ?? new Set<string>();
  const usedIds = options.usedTemplateIds ?? new Set<string>();

  const eraMatches = WARDROBE_TEMPLATES.filter(t => t.era === era && t.gender === gender);
  const exactOccasion = eraMatches.filter(t => t.occasion === occasion);
  // 若非现代世界观暂无细分场合（如 ancient_wuxia 没有 gym/swim），自动退回同世界 daily 池，绝不串时代！
  const pool = exactOccasion.length ? exactOccasion : eraMatches.filter(t => t.occasion === 'daily');
  const candidates = pool.length ? pool : eraMatches;
  if (!candidates.length) return [];

  const seed = stableHash(options.seedKey ?? `${era}:${gender}:${occasion}:${season}`);
  const picked: WardrobeTemplate[] = [];
  const chosenColors = new Set(usedColors);
  const chosenSilhouettes = new Set(usedSilhouettes);
  const chosenIds = new Set(usedIds);

  const want = Math.min(Math.max(1, count), candidates.length);
  for (let step = 0; step < want; step++) {
    let best: { tpl: WardrobeTemplate; penalty: number; tie: number; color: string; sil: string } | null = null;
    for (let idx = 0; idx < candidates.length; idx++) {
      const tpl = candidates[idx];
      if (chosenIds.has(tpl.id)) continue;
      const color = extractPrimaryClothingColor({
        outer: tpl.outer ?? '', dress: tpl.dress ?? '', top: tpl.top ?? '', bottom: tpl.bottom ?? '',
      });
      const sil = extractSilhouetteClass({
        outer: tpl.outer ?? '', dress: tpl.dress ?? '', top: tpl.top ?? '', bottom: tpl.bottom ?? '',
      });
      let penalty = seasonMismatchPenalty(season, tpl.season);
      if (color && chosenColors.has(color)) penalty += 14;
      if (sil && chosenSilhouettes.has(sil)) penalty += 9;
      const tie = (idx + seed + step * 7) % candidates.length;
      if (!best || penalty < best.penalty || (penalty === best.penalty && tie < best.tie)) {
        best = { tpl, penalty, tie, color, sil };
      }
    }
    if (!best) break;
    picked.push(best.tpl);
    chosenIds.add(best.tpl.id);
    if (best.color) chosenColors.add(best.color);
    if (best.sil) chosenSilhouettes.add(best.sil);
  }
  return picked;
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
 * 为尚未初始化衣橱的新角色生成精简的时代/场合/季节合规穿搭建议（注入 user 动态衣橱块，不占系统提示词预算）。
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
  const season = inferSeasonFromContext(targetText);
  const { usedColors, usedSilhouettes } = collectOccupiedWardrobeTraits(wardrobes, worldId);
  const usedIds = new Set<string>();
  const lines: string[] = [];

  if (needGirlCount > 0) {
    const picked = pickWardrobeTemplates(
      {
        era, gender: 'girl', occasion, season, usedColors, usedSilhouettes,
        usedTemplateIds: usedIds, seedKey: `${worldId}:g:${occasion}:${season}`,
      },
      Math.min(3, Math.max(2, needGirlCount)),
    );
    for (const tpl of picked) {
      usedIds.add(tpl.id);
      lines.push(`  · 女装参考 ${formatTemplateCompact(tpl)}`);
    }
  }
  if (needBoyCount > 0) {
    const picked = pickWardrobeTemplates(
      {
        era, gender: 'boy', occasion, season, usedColors, usedSilhouettes,
        usedTemplateIds: usedIds, seedKey: `${worldId}:b:${occasion}:${season}`,
      },
      Math.min(2, needBoyCount),
    );
    for (const tpl of picked) {
      usedIds.add(tpl.id);
      lines.push(`  · 男装参考 ${formatTemplateCompact(tpl)}`);
    }
  }
  if (!lines.length) return '';
  const seasonTag = season === 'any' ? '' : `/${season}`;
  return `【本时代未撞衫参考穿搭池(${era}/${occasion}${seasonTag})：正文未写具体衣着时可直接选用或按原文改色，禁留空】\n${lines.join('\n')}`;
}
