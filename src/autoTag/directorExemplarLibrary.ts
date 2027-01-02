import type { Orientation } from '@/backends/size';
import { stripImageTags } from '@/st/imageTagRegex';

/**
 * 按剧情戏码动态匹配的「NovelAI V5 / V4.5 全维度单原型导演范例库」（89 套独立几何原型）。
 *
 * 设计来源与实测背书：
 * - Miint-Sunny/nai5-prompting（四步导演构图思维：0.1s 峰值 → 围绕共同接触点/承托面排布肢体与物件 →
 *   推导重力/衣发物理后果 → 由必看接触点反推景别机位；离散事实用 tag，空间/归属/进行中/不对称/光影用短句）
 * - 2332239652/novelai-assistant（锁种子实测校正 + 391 张实测男块 60% 信息预算）
 * - 227 张纯 V4.5 社区高赞作品 + 126 张本地真实 NAI V5 / V4.5 逐张「物理力学 6 红线」肉眼实测验证：
 *   ① 重力承托贴合零悬空 ② 逐人四肢全计数零蒸发零多手 ③ 刚体武器握柄与停点零穿模
 *   ④ 地面/桌下物件透视平面准确 ⑤ 动作真实人类可摆 ⑥ 剧情字面精确一致
 *
 * 架构与防副作用护栏：
 * 1. 「89 套大底库 + 每楼仅精准注入 Top-K <= 3 张」：覆盖全维度几何原型，单次上下文零膨胀；
 * 2. 一卡只示范 1 个独立人体几何/空间拓扑原型，杜绝“一卡打包 5 动作只示范 1 个”；
 * 3. 匹配引擎同时覆盖直白动词 + 文学/隐晦描写 + 同段/相邻段双词/三词语义共现；
 * 4. 仅扫当前目标楼纯正文（剥离 `<bbi_image>`），仅 NAI 4.5/V5 非漫画触发，并与二阶段核验器同源共享。
 */

export interface DirectorExemplar {
  id: string;
  title: string;
  /** 高危优先级权重：复杂复合 / 三元武器 / 拘束 / 特殊空间 / NSFW / 3P+ 优先于普通单人 */
  priority: number;
  /** 单条命中正则（支持直白与文学隐晦描写） */
  anyMatchers: RegExp[];
  /** 同段/相邻段双词或三词语义共现规则（大幅加分，精准锁定复杂场景且防误触发） */
  cooccurMatchers?: Array<[RegExp, RegExp, RegExp?]>;
  /** 推荐默认画幅 */
  size: Orientation;
  /** 1 行导演思路：机位、动线、重力承托、2手+1嘴全肢体记账与防踩雷要点 */
  directorNote: string;
  /** 完整范例 Base Tag（离散事实：人数/关键物件/姿势/机位/景别/环境光） */
  baseTag: string;
  /** 完整范例 Base NL（1-2 句平实空间/重力/归属/动态句，不含外层双引号） */
  baseNl: string;
  /** 精炼角色分工范例（纯短 tag + 成对/链式 source#/target#/mutual#，男块精简） */
  chars: string[];
}

export const DIRECTOR_EXEMPLARS: readonly DirectorExemplar[] = [
  // ===================== 一、单人动态 / 衣物状态 / 特殊构图（5 套） =====================
  {
    id: 'D01_solo_run_fall',
    title: '单人奔跑回眸 / 踉跄跌倒（运动惯性与衣发流向）',
    priority: 6,
    anyMatchers: [/(?:狂奔|奔跑|拔腿就跑|仓皇逃|跌倒|摔倒|滑倒|绊倒|回眸一瞥|回头望|踉跄(?!.{0,12}(?:泼|洒|溅|打翻|饮料|茶水|咖啡|杯子)))/],
    size: 'portrait',
    directorNote: '离散姿势与机位必须用 tag(running, looking back, dynamic pose)，用 1 句 Base.nl 交代进行中运动方向与衣角发丝反向飘动惯性；摔倒时交代撑地手位与地面接触点。',
    baseTag: '1girl, solo, running, looking back, dynamic pose, cowboy shot, slight low angle, outdoors, rain-wet street, warm twilight glow',
    baseNl: 'Caught halfway through a swift run down the rain-slick street at dusk, she glances back over her shoulder as her coat hem and hair stream backward in the wind.',
    chars: [
      '主体: girl, <固定外貌与可见衣物>, running, looking back, windswept hair, parted lips, urgent expression',
    ],
  },
  {
    id: 'D02_solo_asymmetric_clothes',
    title: '单人不对称衣物滑落（单侧丝袜滑落 / 单肩带滑落 / 半敞衬衫）',
    priority: 7,
    anyMatchers: [/(?:丝袜|长筒袜|裤袜).{0,8}(?:滑落|滑到|褪到|褪下|一只)/, /(?:肩带|衣领|袖口|外套).{0,8}(?:滑落|滑下|露出半边|香肩)/, /(?:解开|敞开).{0,6}(?:纽扣|扣子|衣襟)/],
    size: 'portrait',
    directorNote: '严禁误用 loose socks(泡泡袜)或 single thighhigh(漏画另一只)表达丝袜滑落！Base/角色写正常一对衣物，再用 1 句平实 Base.nl 精确描述「左高右低/单侧滑至膝下」的不对称状态。',
    baseTag: '1girl, solo, sitting on bed, thighhighs, white shirt, cowboy shot, three-quarter view, indoors, quiet bedroom, warm afternoon window light',
    baseNl: 'Sitting on the edge of the bed in warm window light, her left black thighhigh stays pulled smoothly up her thigh while her right thighhigh has slipped halfway down below her knee.',
    chars: [
      '主体: girl, <固定外貌与可见衣物>, sitting on bed, leaning slightly forward, one hand adjusting slipped stocking, soft blush, looking at viewer',
    ],
  },
  {
    id: 'D03_solo_extreme_angle',
    title: '极低广角仰拍 / 极高俯拍纵深透视',
    priority: 6,
    anyMatchers: [/(?:居高临下|俯视着|低头睨着|高高在上|仰望|从下往上|旋转楼梯|楼梯俯拍|天台边缘)/],
    size: 'portrait',
    directorNote: '相机高低必须用原生离散 tag(from below, foreshortening 或 from above, high angle)，切勿只靠长句描写角度；仰拍突出长腿纵深，俯拍借楼梯/栏杆形成引导线。',
    baseTag: '1girl, solo, from below, foreshortening, full body, outdoors, rooftop ledge, blue sky, bright clouds, dramatic perspective',
    baseNl: 'Shot from an extreme low angle near the ground, her long legs and boots dominate the lower frame as she looks down confidently against the bright sky.',
    chars: [
      '主体: girl, <固定外貌与可见衣物>, standing, hands on own hips, confident smirk, looking down at viewer',
    ],
  },
  {
    id: 'D04_solo_true_mirror',
    title: '真镜面单倒影（梳妆台/浴室镜前防双层鬼影）',
    priority: 8,
    anyMatchers: [/(?:镜子前|照镜子|镜中的自己|镜面|梳妆镜|洗漱镜|镜里映出)/],
    cooccurMatchers: [[/(?:镜子|镜面|梳妆台|洗手台)/, /(?:倒影|看着自己|整理头发|凝视|映出)/]],
    size: 'portrait',
    directorNote: '普通镜面只计 1 人(1girl, solo)！用 from behind + mirror, looking at mirror 让前景背影实扶台面、镜中呈现唯一清晰正面倒影，彻底杜绝侧角双层鬼影。',
    baseTag: '1girl, solo, mirror, looking at mirror, from behind, upper body, indoors, dim bathroom, bathroom sink, warm vanity bulb, night',
    baseNl: 'Seen from behind her shoulder in a dimly lit bathroom at night, she braces both hands on the sink edge gazing straight into a single clean mirror reflection of her own face.',
    chars: [
      '主体: girl, <固定外貌与可见衣物>, standing at sink facing mirror, hands resting on sink edge, calm tired eyes in single mirror reflection',
    ],
  },
  {
    id: 'D05_solo_cry_afterglow',
    title: '跪地捂脸痛哭 / 清晨床单事后余韵',
    priority: 6,
    anyMatchers: [/(?:失声痛哭|捂着脸哭|跪坐在地|蜷缩在|哭得发抖|晨光透过窗帘|裹着床单|事后|熟睡的侧脸)/],
    size: 'landscape',
    directorNote: '高情绪静态戏靠光影层次与床单/地面承托撑质感；事后余韵床单自然裹胸，明确每人双手落点与熟睡者闭眼无瞳色。',
    baseTag: '1girl, 1boy, bed, rumpled white bedsheets, sheer curtains, warm morning sunlight, cowboy shot, three-quarter view, indoors, quiet bedroom',
    baseNl: 'In a quiet bedroom bathed in soft morning sunlight filtering through sheer curtains, the girl sits wrapped in a white bedsheet looking softly down at the sleeping boy beside her.',
    chars: [
      '醒着方: girl, <固定外貌>, bare shoulders, white bedsheet wrapped around chest, sitting on bed, hand resting gently near pillow, tender smile, looking down at another',
      '熟睡方: boy, <简洁外观>, shirtless, lying on back under sheet, closed eyes, peaceful sleeping expression',
    ],
  },

  // ===================== 二、双人亲密与细腻日常肢体（7 套） =====================
  {
    id: 'D06_2p_piggyback',
    title: '背人（Piggyback — 禁 full body 防多鞋）',
    priority: 9,
    anyMatchers: [/(?:背起|背着|伏在.{0,5}背上|趴在.{0,5}背上|背回|背她|背他|背在身后)/],
    size: 'portrait',
    directorNote: '背人铁律：严禁 full body(四腿重叠必长第3只鞋)和 from behind！必用 portrait, cowboy shot, three-quarter view, piggyback, carrying, -1::full body:: 配原生 source#/target#piggyback，自然托住大腿弯。',
    baseTag: '1boy, 1girl, piggyback, carrying, cowboy shot, three-quarter view, outdoors, campus street, warm streetlights, night, -1::full body::',
    baseNl: 'Along a streetlight-lit path at night, the boy carries the tired girl piggyback supporting firmly beneath her thighs as she rests her head against his shoulder.',
    chars: [
      '背人者: boy, <简洁外观>, walking, leaning forward, source#piggyback, looking forward',
      '被背者: girl, <固定外貌与可见衣物>, target#piggyback, arms around another\'s neck, resting head on another\'s shoulder, tired, gentle smile',
    ],
  },
  {
    id: 'D07_2p_princess_carry',
    title: '公主抱（横抱双手托背与腿弯）',
    priority: 9,
    anyMatchers: [/(?:公主抱|打横抱|横抱起|拦腰横抱|抱在怀里走)/],
    size: 'portrait',
    directorNote: '用 portrait, cowboy shot, three-quarter view, princess carry, carrying；明确抱人者一手托上背、一手托膝弯，被抱者只给单一手位(arms around another\'s neck)防胸前多手。',
    baseTag: '1boy, 1girl, princess carry, carrying, cowboy shot, three-quarter view, indoors, hotel corridor, warm golden sconces, night',
    baseNl: 'Walking down a warmly lit corridor at night, the boy carries the blushing girl horizontally in a princess carry with one arm supporting her upper back and the other beneath her knees while her arms wrap around his neck.',
    chars: [
      '抱人者: boy, <简洁外观>, walking, source#princess carry, gentle smile, looking at another',
      '被抱者: girl, <固定外貌与可见衣物>, target#princess carry, arms around another\'s neck, blush, looking at another',
    ],
  },
  {
    id: 'D08_2p_kabedon_wall_kiss',
    title: '壁咚 / 抵墙近距离对视（首选第一人称 POV 防男背遮挡）',
    priority: 8,
    anyMatchers: [/壁咚/, /(?:按在墙|抵在墙|推到墙|困在墙|撑在墙).{0,10}(?:贴近|低头|耳侧|身侧)/, /(?:挑起|抬起|捏住).{0,4}下巴/],
    size: 'portrait',
    directorNote: '【视角权衡：首选第一人称 POV！】第三人称侧拍壁咚常被男主肩膀挡掉半边画面；用 portrait, pov, pov hands, kabedon, against wall 让男主单掌从左侧撑墙、正面零遮挡展现女主脸红仰望（仅当剧情必须同时看男主正脸表情时切第三人称 three-quarter view）。',
    baseTag: '1girl, 1boy, girl focus, pov, pov hands, kabedon, against wall, upper body, indoors, school hallway, warm golden sunset light',
    baseNl: 'First-person view in a golden sunset hallway: a single male palm enters from the left bracing firmly against the wall beside the girl\'s head as she leans back against the wall blushing and looking straight up at the viewer.',
    chars: [
      '女主: girl, <固定外貌与可见衣物>, pressed back against wall, hands clasped nervously near chest, blush, startled wide eyes, looking straight up at viewer',
      '男手: boy, head out of frame, pov hands, single hand entering from left braced flat against wall beside her head',
    ],
  },
  {
    id: 'D09_2p_sitting_on_lap',
    title: '坐大腿 / 跨坐怀中（首选仰视 POV，全景备选第三人称）',
    priority: 8,
    anyMatchers: [/(?:坐在|坐到|拉到|抱到).{0,5}(?:腿上|大腿上|膝上|怀里)/, /(?:跨坐|跨在).{0,6}(?:腿上|腰上|膝上)/],
    size: 'portrait',
    directorNote: '【视角权衡】男主坐姿被女主正面跨坐怀中时，首选 portrait, pov, from slightly below, sitting on lap, leaning forward 近距离拍她迎面依偎环颈、男手从下缘扶腰（零男背遮挡）；若剧情强调侧面全身跨坐姿态则切第三人称 cowboy shot, from side。',
    baseTag: '1girl, 1boy, girl focus, pov, pov hands, from slightly below, sitting on lap, leaning forward, upper body, indoors, dark sofa, warm floor lamp, night',
    baseNl: 'First-person view sitting on a dimly lit sofa at night: the blushing girl sits astride on the viewer\'s lap leaning closely forward with her arms wrapping around the viewer\'s neck while male hands steady her waist from the lower edges.',
    chars: [
      '女主: girl, <固定外貌与可见衣物>, sitting on lap, leaning closely forward toward viewer, arms reaching forward around viewer\'s neck, blush, soft smile, looking straight at viewer',
      '男手: boy, head out of frame, pov hands, hands entering from lower left and right resting steadily on her waist',
    ],
  },
  {
    id: 'D10_2p_lap_pillow',
    title: '膝枕（首选第一人称仰视 POV，躺在腿上抬头看她！）',
    priority: 8,
    anyMatchers: [/膝枕/, /(?:枕在|躺在|靠在).{0,6}(?:大腿上|腿上|膝上|肩头|肩膀上)/],
    size: 'portrait',
    directorNote: '【视角权衡：首选第一人称仰视 POV！】男主躺在女主腿上时，用 portrait, 1girl, solo, pov, from below, lap pillow 仰望她温柔俯视与伸手轻抚镜头的画面代入感无敌（且零男身遮挡）；仅当剧情是女主躺在男主腿上或需交代长椅环境全景时切第三人称 landscape, cowboy shot。',
    baseTag: '1girl, solo, pov, from below, lap pillow, upper body, outdoors, park under blooming cherry blossoms, dappled afternoon sunlight',
    baseNl: 'First-person view lying back on her thighs looking straight up from below beneath blooming cherry trees: the smiling girl leans gently over the viewer reaching one hand down to softly stroke the viewer\'s hair.',
    chars: [
      '女主: girl, <固定外貌与可见衣物>, sitting looking straight down at viewer, gentle warm smile, one hand reaching down softly toward viewer\'s forehead',
    ],
  },
  {
    id: 'D11_2p_gentle_hug_behind',
    title: '背后轻抱 / 阳台栏杆依偎（第三人称空间分离法：POV 会被后脑勺挡全屏）',
    priority: 8,
    anyMatchers: [/(?:从背后|从身后|背后).{0,8}(?:轻抱|抱住|环住|搂住|贴上)/, /(?:阳台|栏杆|窗边).{0,10}(?:抱|搂|依偎)/],
    size: 'portrait',
    directorNote: '【视角权衡：必须用第三人称！】背后抱若用 POV 只能看见一堵后脑勺与后背完全看不见表情与环腰动作；用 portrait, three-quarter view + 空间分离法将受抱方双手移至前方栏杆(hands resting on railing)防四手糊团。',
    baseTag: '1boy, 1girl, hug from behind, railing, upper body, three-quarter view, outdoors, apartment balcony, city night lights, warm indoor glow',
    baseNl: 'At an apartment balcony railing overlooking city night lights, the boy stands behind the girl wrapping his arms gently around her waist while her hands rest forward on the metal railing.',
    chars: [
      '前方方: girl, <固定外貌与可见衣物>, leaning back slightly, hands resting on railing, soft smile, looking out',
      '背后方: boy, <简洁外观>, standing behind another, source#hug, arms around another\'s waist, gentle smile',
    ],
  },
  {
    id: 'D12_2p_touch_face_hands',
    title: '摸头 / 捧脸擦泪 / 正面牵手（首选第一人称前景单手 POV 零遮挡）',
    priority: 8,
    anyMatchers: [
      /(?:擦掉|拭去|抹去|擦去).{0,5}(?:眼泪|泪水|泪珠|泪痕)/,
      /(?:捧着|捧住|抚摸|轻抚|捏了捏|轻捏).{0,5}(?:脸颊|脸蛋|额头|头发|发顶|脑袋)/,
      /(?:摸了摸|揉了揉|拍了拍).{0,4}(?:头|脑袋|发顶|头发)/,
      /(?:十指紧扣|十指相扣|牵着手|紧握着手)/,
      /(?:紧紧抱住|拥入怀中|埋进胸口)/,
    ],
    size: 'portrait',
    directorNote: '【视角权衡：摸头/擦泪/捧脸/正面牵手一律首选第一人称前景单手 POV！】不要为了画男手碰脸而切第三人称让男方侧脸占半壁画幅；用 portrait, pov 从画面下缘或侧下缘伸入单只男手轻拭泪颊或揉她发顶（单手动作禁写复数 pov hands，男块写 single male hand），95% 画幅完整捕捉她仰望的动人表情！',
    baseTag: '1girl, 1boy, girl focus, pov, wiping tears, hand on another\'s face, upper body, close-up, indoors, quiet dim room, cool window light, rainy afternoon',
    baseNl: 'First-person close-up in a quiet dim room on a rainy afternoon: a single male hand enters gently from the lower left cupping the crying girl\'s cheek and wiping away a tear as she gazes up with glistening teary eyes.',
    chars: [
      '女主: girl, <固定外貌与可见衣物>, crying, tears, teary eyes, hands clasped near chest, looking straight up at viewer',
      '男手: boy, head out of frame, single male hand entering from lower left gently cupping her cheek wiping tears',
    ],
  },

  // ===================== 三、双人冲突与物理压制（6 套） =====================
  {
    id: 'D13_2p_slap_collar',
    title: '冲突扇巴掌后定格 / 单手揪衣领争执（清晰 0.1 秒定格，禁残影模糊）',
    priority: 9,
    anyMatchers: [/(?:一巴掌|耳光|扇了|甩了.{0,4}巴掌|打脸|掌掴)/, /(?:揪住|拽住|扯住).{0,5}(?:衣领|领口|领子)/],
    size: 'portrait',
    directorNote: '严禁画挥手残影、motion lines、motion blur 或 dynamic angle！扇巴掌一律画刚落下后的清晰 0.1 秒定格（泛红脸颊、偏头、凌乱几缕发丝、震惊眼神）；男主面对面时首选第一人称 pov 聚焦女主正面/侧脸神情，揪衣领（非壁咚）禁混写 against wall。',
    baseTag: '1girl, solo, pov, upper body, from slightly side, cheek slap mark, head turned aside, tense atmosphere, indoors, luxury hallway, warm chandelier lighting, night',
    baseNl: 'From a close first-person view in the warm chandelier-lit hallway, her face is turned sharply aside with a faint red mark on her cheek and wide shocked eyes.',
    chars: [
      '女主: girl, <固定外貌与可见衣物>, head turned aside, cheek slap mark, hand raised near cheek, wide shocked eyes, tense posture',
    ],
  },
  {
    id: 'D14_2p_choke_wall',
    title: '抵墙单手掐脖 / 背后勒脖锁喉压制',
    priority: 9,
    anyMatchers: [/(?:掐住|扼住|扣住|死死掐).{0,5}(?:脖子|脖颈|喉咙|咽喉)/, /(?:勒住|锁喉|从背后勒)/],
    size: 'landscape',
    directorNote: '强袖色反差（如黑袖/黑手套 vs 白衬衫）把施受双方手掌彻底分开；施压方只用单手扼颈并明确另一手去向(other hand in pocket)，受压方一手抓腕一手抵墙防四手糊团。',
    baseTag: '1boy, 1girl, hand on another\'s neck, against wall, cowboy shot, from side, outdoors, dark brick alley wall, dim streetlamp, night',
    baseNl: 'In a shadowed brick alley at night, the boy in a dark coat on the left pins the white-shirted girl against the wall on the right with one hand on her neck while his other hand stays in his pocket.',
    chars: [
      '施压方: boy, <简洁外观>, leaning forward, single hand on another\'s neck, other hand in pocket, cold glare, looking at another',
      '受压方: girl, <固定外貌与可见衣物>, pressed against brick wall, one hand gripping another\'s wrist, other hand pressed flat against wall, tense, wide eyes, looking at another',
    ],
  },
  {
    id: 'D15_2p_drag_wrist',
    title: '拽手腕强行拉走（空手明确落点防第 3 只手）',
    priority: 8,
    anyMatchers: [/(?:拽住|拉住|扯住|扣住).{0,5}手腕.{0,8}(?:拖|拉走|带走|扯走|向前走)/, /拖着.{0,4}(?:手腕|胳膊|走)/],
    size: 'landscape',
    directorNote: '横屏 cowboy shot 拉出前后行走纵深；牵拉方必须交代另一只空手位置(one hand in pocket / lowered at side)，被拉方另一臂自然下垂，杜绝走动中凭空长第 3 只手。',
    baseTag: '1boy, 1girl, holding another\'s wrist, pulling, walking, cowboy shot, three-quarter view, outdoors, twilight shopping street, warm lights',
    baseNl: 'Walking briskly ahead on the left at dusk, the boy pulls the startled girl along behind him on the right by gripping her wrist with one hand while his other hand stays in his coat pocket.',
    chars: [
      '牵拉方: boy, <简洁外观>, walking forward, one hand in pocket, source#holding another\'s wrist, serious, looking ahead',
      '被拉方: girl, <固定外貌与可见衣物>, pulled forward, target#holding another\'s wrist, other arm lowered at side, surprised, looking at another',
    ],
  },
  {
    id: 'D16_2p_shove_floor',
    title: '推倒在地俯视对峙（空廊 + 跌坐双手对称撑地）',
    priority: 8,
    anyMatchers: [/(?:推倒|狠狠推|一把推|摔坐在地|跌坐在地|瘫坐在地|摔在地上)/],
    size: 'landscape',
    directorNote: '用 full body + from side 避开办公椅干扰（选空地板/走廊）；跌坐方务必写清 both hands flat on floor behind him 对称撑地，防止身后凭空多出第 3 只手。',
    baseTag: '1girl, 1boy, standing, sitting on floor, full body, from side, indoors, empty wooden hallway, bright window light',
    baseNl: 'In a bare wooden hallway with no furniture, the angry standing girl on the left glares down with one hand on her hip while the shoved boy sits fallen on the floor on the right bracing himself backward with both palms flat on the floorboards.',
    chars: [
      '站立施推方: girl, <固定外貌与可见衣物>, standing upright, angry, hand on own hip, pointing down at another, glaring down',
      '跌坐受推方: boy, <简洁外观>, sitting fallen on wooden floor, leaning back supporting himself with both hands flat on floor behind him, shocked, looking up at another',
    ],
  },
  {
    id: 'D17_2p_fireman_carry',
    title: '扛肩（Fireman\'s Carry — 腰腹实压肩膀防悬空与孤魂手）',
    priority: 9,
    anyMatchers: [/(?:扛在肩上|扛到肩上|扛起|甩上肩头|扛着.{0,4}走|倒挂在肩)/],
    size: 'portrait',
    directorNote: '重力贴实铁律：必须写明被扛者腰腹重重压实贴在肩膀上(stomach resting heavy and flush directly on his shoulder)杜绝悬空悬浮！同时明确扛人者一手紧扣大腿弯、另一手自然垂放身侧防脚踝长孤魂手。',
    baseTag: '1boy, 1girl, fireman\'s carry, carrying over shoulder, full body, three-quarter view, outdoors, quiet street, warm sunset light',
    baseNl: 'Walking down a sunset street, the boy leans forward slightly carrying the girl slung solidly across his right shoulder with her stomach resting heavy and flush directly on his shoulder, his right arm wrapped tightly around the back of her thighs while his left arm hangs naturally at his side.',
    chars: [
      '扛人者: boy, <简洁外观>, walking forward, carrying another solidly over right shoulder, right arm wrapped firmly around her thighs, left arm relaxed at side, smirk',
      '被扛者: girl, <固定外貌与可见衣物>, torso draped flush and heavy over his shoulder, legs dangling down his chest, flustered blush, both hands pressed against his back',
    ],
  },
  {
    id: 'D18_2p_tug_coldwar',
    title: '隔桌争夺物件 / 背靠背抱胸冷战',
    priority: 7,
    anyMatchers: [/(?:抢夺|争夺|拉扯|拽着).{0,6}(?:文件|档案|钥匙|手机|书|包)/, /(?:背靠背|背对背|冷战|互不理睬)/],
    size: 'landscape',
    directorNote: '争夺同一物件时把该物件放 Base 前部，双方各写 pulling <object> with both hands；背靠背冷战写 back-to-back, facing left / facing right, arms crossed, looking away。',
    baseTag: '1girl, 1boy, folder, document, grabbing, upper body, from side, indoors, sunlit study room, wooden desk',
    baseNl: 'Across a sunlit study room, the girl on the left and the boy on the right both tug fiercely at opposite ends of a manila document folder.',
    chars: [
      '左方: girl, <固定外貌与可见衣物>, angry, pulling folder with both hands, glaring at another',
      '右方: boy, <简洁外观>, stubborn smirk, pulling folder with both hands, looking at another',
    ],
  },

  // ===================== 四、双人高难多部位复合动作（5 套） =====================
  {
    id: 'D19_comp_pin_wrists_grope',
    title: '单手压交叠双腕过顶 + 另一手揉胸/摸腿（首选俯视第一人称 POV 零遮挡！）',
    priority: 10,
    anyMatchers: [/(?:双手|两只手|双腕|细腕).{0,10}(?:举过头顶|按在头顶|压上头顶|交叠|压在枕头)/, /单手.{0,8}(?:按住|压住|扣住|拢住).{0,8}(?:手腕|双腕|双手)/],
    cooccurMatchers: [
      [/(?:手腕|双腕|双手|举过头顶|按在床|压在身下|头顶)/, /(?:揉|摸|抚|捏|探入|滑进|胸|大腿|腰|裙底|柔软)/],
      [/(?:按住|压住|扣住|拢住|压制)/, /(?:另一只手|另一手|空出的手|一只手)/],
    ],
    size: 'portrait',
    directorNote: '【视角权衡：强烈首选第一人称俯视 POV！】第三人称压在身上极易被男主厚重肩膀后背挡掉大半画面；用 portrait, pov, pov hands, from above 让男主左手从上缘伸入单手扣住交叠双腕、右手从右下缘单手揉胸（严禁写通用 breast grab 防多余拇指！），女主表情与全身 100% 零遮挡！',
    baseTag: '1girl, 1boy, hetero, girl focus, pov, pov hands, from above, pinned, holding another\'s wrist, one hand on another\'s breast, cowboy shot, indoors, bedroom, dark bedsheets, warm bedside lamp, night',
    baseNl: 'First-person view looking directly down over her on a dimly lit bed at night: one male hand enters from the upper edge pinning both of her crossed wrists above her head onto the pillow, while his other single hand enters from the lower right cupping one of her breasts.',
    chars: [
      '女: girl, <固定外貌与可见衣物>, lying on back, arms raised up, wrists crossed together, target#holding another\'s wrist, blush, parted lips, looking up at viewer',
      '男手: boy, head out of frame, pov hands, left hand pinning both crossed wrists above her head, single right hand groping one breast',
    ],
  },
  {
    id: 'D20_comp_face_hug_grope_kiss',
    title: '面对面一手环腰 + 一手揉胸 + 亲嘴（首选第一人称 POV 极强表现力！）',
    priority: 10,
    cooccurMatchers: [
      [/(?:环抱|搂住|揽住|拥住|按着腰)/, /(?:揉胸|摸胸|捏|握住.{0,4}胸|探入衣襟|饱满|柔软)/, /(?:亲吻|吻住|深吻|舌吻|堵住唇|唇舌交缠)/],
      [/(?:吻住|深吻|亲着|啃咬唇)/, /(?:一手.{0,6}腰|环住腰)/, /(?:一手.{0,6}胸|揉|抚摸)/],
    ],
    anyMatchers: [/(?:一手环抱|一只手环抱|一手揽腰).{0,15}(?:揉胸|摸胸).{0,15}(?:吻|亲)/],
    size: 'portrait',
    directorNote: '【视角权衡：强烈首选第一人称 POV！】第三人称面对面环腰+揉胸+亲嘴容易被男肩挡屏且近侧两袖易串接；用 portrait, pov, pov hands, leaning forward, imminent kiss, kissing viewer 让女主双臂向前环你脖颈迎面索吻，男手从左下揉胸、右下揽腰，零遮挡零串袖代入感爆表！（若确需第三人称，必用 three-quarter view + 女主 both arms wrapped around another\'s neck）',
    baseTag: '1girl, 1boy, hetero, girl focus, pov, pov hands, leaning forward, imminent kiss, kissing viewer, one hand on another\'s breast, upper body, close-up, indoors, dim bedroom, warm bedside lamp, night',
    baseNl: 'First-person close-up view in a warmly lit bedroom at night: the blushing girl leans right in toward the viewer with half-closed eyes and parted lips meeting a passionate kiss, her arms reaching forward around the viewer\'s neck while one male hand enters from the lower left cupping her breast and the other hand holds her waist at the lower right.',
    chars: [
      '女: girl, <固定外貌与可见衣物>, leaning forward closely toward viewer, half-closed eyes, blush, parted lips, arms reaching forward toward viewer\'s neck',
      '男手: boy, head out of frame, pov hands, single right hand entering from lower left groping one breast, left hand entering from lower right holding her waist',
    ],
  },
  {
    id: 'D21_comp_behind_hug_grope_neck',
    title: '背后三部位复合（一手环腰 + 一手揉胸 + 吻颈咬耳 — 需第三人称防后背遮挡）',
    priority: 10,
    anyMatchers: [/(?:从背后|从身后|背后).{0,10}(?:环抱|抱住|搂住).{0,15}(?:揉|摸|吻|咬)/],
    cooccurMatchers: [
      [/(?:从背后|从身后|贴着背|环抱|搂住)/, /(?:揉胸|摸胸|捏|胸前|饱满)/, /(?:吻颈|脖颈|颈侧|锁骨|咬耳|耳垂|吐息)/],
    ],
    size: 'portrait',
    directorNote: '【视角权衡：必须用第三人称！】背后贴身吻颈若用 POV 只能拍到女主后脑勺，完全看不见她的沉醉表情与胸前手；用 upper body, three-quarter view，男手1揽腰+手2揉胸+嘴吻颈，女主双臂锁安全退让区(arms at sides)防胸前第3只手。',
    baseTag: '1girl, 1boy, hetero, girl focus, hug from behind, breast grab, neck kiss, upper body, three-quarter view, indoors, dim bedroom, warm lamp light, night',
    baseNl: 'In a warmly lit room at night, the boy embraces the girl from behind, wrapping one arm around her waist and groping her breast with his other hand while kissing the side of her neck.',
    chars: [
      '女: girl, <固定外貌与可见衣物>, head tilted back, blush, half-closed eyes, parted lips, arms at sides, target#breast grab, target#kissing neck',
      '男: boy, <简洁外观>, profile, behind another, arm around another\'s waist, source#breast grab, source#kissing neck, closed eyes',
    ],
  },
  {
    id: 'D22_comp_kiss_unbutton_tie',
    title: '近身解衣扣 / 扯领带挑下巴（首选第一人称 POV）',
    priority: 9,
    cooccurMatchers: [
      [/(?:深吻|热吻|激吻|亲吻|唇瓣)/, /(?:解开|扯开|挑开).{0,5}(?:纽扣|扣子|衬衫|领口)/],
      [/(?:拽住|拉住|扯着).{0,4}领带/, /(?:挑起|捏住|贴近|凑近|吻)/],
    ],
    anyMatchers: [/一边吻.{0,8}解.{0,4}扣/, /拽着领带.{0,8}(?:拉近|挑下巴|吻)/],
    size: 'portrait',
    directorNote: '【视角权衡：首选第一人称 POV！】男主帮女主解扣或女主拽你领带贴近时，用 portrait, pov, pov hands 近距离正面捕捉女主脸红迎面与手指解扣细节（零男肩遮挡）；若需同时展示两人深吻侧面轮廓才切第三人称 three-quarter view。',
    baseTag: '1girl, 1boy, hetero, girl focus, pov, pov hands, unbuttoning, leaning forward, upper body, close-up, indoors, dim hotel room, warm bedside lamp, night',
    baseNl: 'First-person close-up in a dimly lit hotel room at night: male hands enter from the lower edge slowly unbuttoning the girl\'s white shirt as she leans close with flushed cheeks and parted lips gazing straight at the viewer.',
    chars: [
      '女: girl, <固定外貌与可见衣物>, partially unbuttoned shirt, leaning forward closely, blush, parted lips, arms reaching gently toward viewer, looking straight at viewer',
      '男手: boy, head out of frame, pov hands, hands entering from lower edge unbuttoning her shirt',
    ],
  },
  {
    id: 'D23_comp_desk_press_cover_mouth',
    title: '按肩压桌掀裙 / 贴身捂嘴同时爱抚',
    priority: 9,
    cooccurMatchers: [
      [/(?:按在桌|压在桌|趴在桌|办公桌|书桌)/, /(?:掀开|掀起|撩起).{0,4}裙/],
      [/(?:捂住|捂着).{0,4}嘴/, /(?:揉|摸|滑进|探入|按住|别出声)/],
    ],
    anyMatchers: [/按在.{0,4}桌上.{0,8}掀.{0,4}裙/, /一只手捂.{0,4}嘴.{0,10}(?:另一只手|揉|摸)/],
    size: 'portrait',
    directorNote: '严格 2 手记账：男手1捂嘴(hand over another\'s mouth)或按肩、男手2单手爱抚/掀裙，女主双手抓桌沿或抓男主前臂，杜绝第 3 只手。',
    baseTag: '1girl, 1boy, hetero, girl focus, hand over another\'s mouth, hug from behind, one hand on another\'s breast, upper body, three-quarter view, indoors, dim quiet corridor, warm light, night',
    baseNl: 'Pressed quietly against the wall from behind in a dim corridor, the boy covers the startled girl\'s mouth with one hand while his other hand cups her breast as her hands grip his forearm.',
    chars: [
      '女: girl, <固定外貌与可见衣物>, wide startled eyes, blush, hands gripping another\'s forearm, target#hand over another\'s mouth',
      '男: boy, <简洁外观>, behind another, source#hand over another\'s mouth, single hand groping one breast, intense whisper gaze',
    ],
  },

  // ===================== 五、人与物 & 人+物+人三元交互（7 套） =====================
  {
    id: 'D24_tern_sword_at_throat',
    title: '三元胁迫：正面拿剑/长刀抵喉（双向视角：她指你用 POV / 你抵她喉用侧拍）',
    priority: 10,
    anyMatchers: [/(?:长剑|宝剑|利剑|太刀|剑尖|剑刃|寒刃|刀尖).{0,10}(?:抵在|架在|横在|停在|指着|逼近).{0,8}(?:脖|颈|喉|锁骨)/],
    cooccurMatchers: [
      [/(?:长剑|宝剑|利剑|太刀|剑尖|剑刃|寒刃)/, /(?:脖子|脖颈|喉咙|颈侧|咽喉|半寸|抵住|架住)/],
    ],
    size: 'landscape',
    directorNote: '【视角双向权衡】① 女方持剑直指男主(你)时，强烈首选第一人称 POV(1girl, solo, pov, holding sword, weapon pointing at viewer, foreshortening)压迫感爆棚！② 男主拿剑横抵女方脖子时，因 POV 只见一根笔直剑身看不清剑尖与脖颈间隙，切第三人称 landscape, cowboy shot, from side（后端自动开左右坐标，胸前握柄停喉前 + 受胁方 unarmed, empty hands raised，Base 禁 standoff/武器同义词！）。',
    baseTag: '1boy, 1girl, -1::dual wielding, two swords::, cowboy shot, from side, outdoors, moonlit bamboo forest, night, dramatic lighting',
    baseNl: 'In a moonlit bamboo forest, the boy standing on the left holds a single straight sword firmly by its hilt at chest height in his right hand, angling the steel blade forward so the sharp tip stops precisely inches in front of the throat of the unarmed girl on the right without touching past her neck.',
    chars: [
      '持械方: boy, <简洁外观>, standing on left facing right, right hand gripping sword hilt at chest level, blade angled slightly upward stopping at girl\'s throat, left hand resting on waist, cold serious glare',
      '受胁方: girl, <固定外貌与可见衣物>, standing on right facing left, unarmed, empty hands raised slightly near chest, tense frozen expression, looking at boy',
    ],
  },
  {
    id: 'D25_tern_dagger_hostage',
    title: '三元胁迫：背后匕首/短刀横贴喉咙挟持人质',
    priority: 10,
    anyMatchers: [/(?:背后|身后).{0,10}(?:匕首|短刀|小刀|刀刃).{0,10}(?:抵|架|横|贴).{0,6}(?:脖|颈|喉)/, /挟持.{0,8}(?:人质|脖子|喉咙)/],
    cooccurMatchers: [
      [/(?:匕首|短刀|小刀|水果刀)/, /(?:从背后|从身后|挟持|勒住|抵住喉咙|贴着脖颈)/],
    ],
    size: 'portrait',
    directorNote: '竖屏 upper body, front view（贴身挟持后端保持关坐标）；男主左手环腰控制、右手水平握柄把短刃平贴喉咙正前方皮肤(right hand holding single short silver dagger blade pressed horizontally flat across the front of her throat)，加 -1::dual wielding, necklace, chain::，受胁方双手空手惊恐轻抬！',
    baseTag: '1boy, 1girl, hostage, upper body, front view, indoors, dim warehouse, cold moonlight, night, -1::dual wielding, necklace, chain::',
    baseNl: 'Standing tightly behind the girl in a shadowed warehouse, the boy wraps his left arm around her waist from behind while his right hand holds a single short dagger horizontally flat against the front of her bare neck.',
    chars: [
      '人质方: girl, <固定外貌与可见衣物>, unarmed, empty hands slightly raised at sides, wide terrified eyes, stiff posture, looking forward',
      '挟持方: boy, <简洁外观>, standing directly behind another, left arm restraining her waist, right hand holding single short silver dagger blade pressed horizontally flat across the front of her throat, cold gaze',
    ],
  },
  {
    id: 'D26_tern_gun_point',
    title: '三元胁迫：单方举枪指人（禁 standoff 防双向举枪）',
    priority: 10,
    anyMatchers: [/(?:枪口|手枪|左轮|步枪).{0,10}(?:指着|对准|抵着|瞄准).{0,8}(?:眉心|额头|胸口|太阳穴|他|她)/, /举枪.{0,6}(?:指着|对准|逼近)/],
    cooccurMatchers: [
      [/(?:手枪|枪口|左轮|扳机)/, /(?:对准|指着|瞄准|举起双手|投降|眉心)/],
    ],
    size: 'landscape',
    directorNote: '横屏 cowboy shot + from side（后端自动开左右坐标）；严禁在 Base 写 standoff 或 handgun（必触发双方各持一枪！）；仅持枪方写 aiming single handgun right with both hands，空手方写 unarmed, empty hands raised in surrender！',
    baseTag: '1girl, 1boy, -1::dual wielding, two guns::, cowboy shot, from side, outdoors, rain-wet dark alley, dim streetlight, night',
    baseNl: 'In a rain-wet dark alley at night, only the girl on the left aims a single black handgun steadily toward the unarmed boy on the right, who raises both empty hands calmly in surrender.',
    chars: [
      '持枪方: girl, <固定外貌与可见衣物>, standing on left facing right, aiming single black handgun steadily right with both hands, cold sharp gaze',
      '空手方: boy, <简洁外观>, standing on right facing left, unarmed, empty hands raised slightly in surrender, calm smirk, looking at girl',
    ],
  },
  {
    id: 'D27_tern_sword_clash',
    title: '双人武侠/奇幻对剑交锋（左右分离+异色单柄防融合）',
    priority: 9,
    anyMatchers: [/(?:双剑相交|兵刃相交|刀剑相撞|剑锋相交|锵然|格挡|交锋|对剑|火星四溅)/],
    cooccurMatchers: [
      [/(?:长剑|太刀|剑刃|刀锋)/, /(?:格挡|架住|交锋|劈下|火花|火星)/],
    ],
    size: 'landscape',
    directorNote: '必用 landscape, wide shot, from side（后端自动开左右坐标）；拉远站位 + 加 -1::dual wielding, extra swords:: + 每人明确单握不同剑柄(katana vs jian sword)在中线交击迸火花，彻底防止两剑焊成双头矛！',
    baseTag: '1boy, 1girl, -1::dual wielding, extra swords::, sword fighting, sparks, wide shot, from side, outdoors, moonlit bamboo forest, flying bamboo leaves, night',
    baseNl: 'Under a bright full moon in a bamboo forest, the boy leaping from the far left and the girl leaping from the far right each swing one sword forward so the two separate blades clash cleanly in the center with bright golden sparks.',
    chars: [
      '左方剑客: boy, <简洁外观>, far left facing right, holding one black-hilted katana extending forward right, fierce gaze',
      '右方剑客: girl, <固定外貌与可见衣物>, far right facing left, holding one silver-hilted sword extending forward left, sharp focused gaze, flowing sleeves',
    ],
  },
  {
    id: 'D28_tern_care_drape_umbrella',
    title: '三元照料/递物/脱外套披肩/共伞/喂食/擦发涂药',
    priority: 8,
    anyMatchers: [/(?:脱下|解下).{0,6}(?:外套|西装|大衣|衣服).{0,8}(?:披在|盖在|遮住)/, /(?:共撑|同撑|撑着).{0,4}伞/, /(?:勺|筷子).{0,6}(?:喂|递到嘴边)/, /(?:毛巾|手帕|棉签).{0,8}(?:擦头发|擦汗|涂药|上药)/],
    cooccurMatchers: [
      [/(?:递给|递过|接过|喂|擦头发|擦嘴角|涂药|披上|共伞)/, /(?:水杯|房卡|外套|毛巾|雨伞|勺子|蛋糕|药膏|棉签)/],
    ],
    size: 'landscape',
    directorNote: '围绕共用物件连写双方手位；「单份外套锁」：A 脱外套披给 B 时，A 块与 A.nl 彻底删掉该外套颜色名，只写入 B 块(jacket draped over shoulders)防一人穿一件！',
    baseTag: '1boy, 1girl, folded umbrella, medium shot, three-quarter view, outdoors, rainy street awning, warm shop light, evening',
    baseNl: 'Under a dim awning in the evening rain, the girl on the left extends a folded umbrella toward the boy on the right, who reaches out one hand toward the handle.',
    chars: [
      '递出方: girl, <固定外貌与可见衣物>, standing, holding umbrella, outstretched hand, gentle smile, looking at another',
      '接收方: boy, <简洁外观>, standing, reaching out, surprised, looking at another',
    ],
  },
  {
    id: 'D29_tern_kneel_shoe_tie',
    title: '玄关帮系领带（首选 POV 防领带复制）/ 单膝跪地穿鞋',
    priority: 8,
    anyMatchers: [/(?:单膝跪地|蹲下身).{0,10}(?:穿鞋|套上高跟鞋|系鞋带|捧起脚)/, /(?:帮|替).{0,4}(?:系领带|整理领带|扣纽扣|拉拉链)/],
    size: 'portrait',
    directorNote: '【视角权衡】她踮脚帮你系领带首选第一人称 portrait, pov, close-up（关键防雷：女主块必须写无领带服装并加 -1::necktie::，仅在男块极简写 lower edge shirt collar with necktie，否则模型会在女主自己脖子上多复制一条领带！）；单膝跪地穿鞋因需全身高度差，切第三人称 full body, from side。',
    baseTag: '1girl, 1boy, girl focus, pov, upper body, close-up, indoors, bright apartment entryway, warm morning window light',
    baseNl: 'First-person view standing close in a sunlit entryway: wearing a plain sweater with no tie of her own, the smiling girl reaches both hands closely toward the lower bottom edge to straighten the navy necktie at the viewer\'s collar while looking up fondly.',
    chars: [
      '整理方: girl, <固定外貌与无领带可见衣物>, -1::necktie::, standing close, both hands raised neatly adjusting the navy necktie at lower bottom edge, gentle fond smile, looking straight at viewer',
      '男领口: boy, head out of frame, extreme close-up lower edge white shirt collar with navy necktie only',
    ],
  },
  {
    id: 'D30_obj_smash_splash_hold',
    title: '摔碎手机/杯碗落地（高角全身真实地板透视）',
    priority: 8,
    anyMatchers: [/(?:摔|砸|扔).{0,6}(?:手机|杯子|碗|盘|玻璃|地上)/],
    size: 'landscape',
    directorNote: '摔碎物件透视铁律：严禁用 medium shot(手机会飘到手掌同一近景平面变巨大！)——必用 full body, high angle, wide shot 完整拍出两人站立与木地板，让 small shattered smartphone 老老实实平躺在两人脚边地板上！',
    baseTag: '1girl, 1boy, broken smartphone on floor, cracked screen, full body, high angle, wide shot, indoors, bright modern living room, wooden floor, daylight',
    baseNl: 'Seen from a slight high angle showing the full room and wooden floor, the furious girl on the left points angrily at the boy on the right while a small shattered black smartphone lies flat down on the wooden floor between their feet.',
    chars: [
      '指责方: girl, <固定外貌与可见衣物>, standing on left, angry, shouting, right hand pointing at boy, left hand on hip',
      '对峙方: boy, <简洁外观>, standing on right, defensive, both hands lowered slightly, tense expression, looking at girl',
    ],
  },

  // ===================== 六、特殊空间 / 拘束 / 奇幻题材（6 套） =====================
  {
    id: 'D31_space_bath_onsen_wet',
    title: '花洒湿身壁咚（首选 POV）/ 温泉水景背后共浴（第三人称）',
    priority: 9,
    anyMatchers: [/(?:温泉|汤池|浴缸|泡澡|共浴|水汽氤氲)/, /(?:花洒|淋浴|湿透|浑身湿透|贴在肌肤|半透明白衬衫)/],
    cooccurMatchers: [
      [/(?:水汽|蒸汽|池水|浴缸|淋浴|花洒)/, /(?:环抱|靠在|壁咚|滑落|湿透|赤裸|水珠)/],
    ],
    size: 'portrait',
    directorNote: '【视角权衡】面对面淋浴湿身壁咚首选 portrait, pov, pov hands, shower, wet clothes（正面零遮挡捕捉水滴湿透半透贴肤+单手撑砖！）；若是温泉从背后抱她，因 POV 只见后脑勺，则切第三人称 landscape, three-quarter view, submerged up to chest depth + 前方双手搭水面分离！',
    baseTag: '1girl, 1boy, girl focus, pov, pov hands, shower, running water, wet clothes, see-through white shirt, water droplets, steam, against wall, upper body, indoors, tiled bathroom, moody dim lighting',
    baseNl: 'First-person view under the running shower in a steamy tiled bathroom: one wet male forearm enters from the left bracing on the wet tiles beside her head as the drenched girl leans back in her clinging translucent white shirt looking straight at the viewer.',
    chars: [
      '女主: girl, <固定外貌>, drenched wet hair, soaked translucent white shirt clinging to skin, water droplets on face, pressed against wet wall tiles, blush, parted lips, hands raised lightly forward, looking straight at viewer',
      '男手: boy, head out of frame, pov hands, wet male forearm entering from left edge hand braced on tiled wall',
    ],
  },
  {
    id: 'D32_space_car_desk_tight',
    title: '汽车后座压倒捧脸（首选俯视 POV 消男背遮挡）/ 餐桌下触碰（切面第三人称）',
    priority: 9,
    anyMatchers: [/(?:后座|副驾|车内|车厢里|皮质座椅|车窗外霓虹)/, /(?:餐桌下|桌底下|桌子底下|桌下).{0,10}(?:伸过来|滑上|摸|碰|勾住|踩)/],
    cooccurMatchers: [
      [/(?:车内|后座|轿车|车门)/, /(?:压倒|欺身|吻|撑在头枕|靠近|下雨)/],
      [/(?:餐桌|饭桌|卡座|酒杯)/, /(?:桌下|桌底|大腿|黑丝|脚踝|强装镇定)/],
    ],
    size: 'portrait',
    directorNote: '【视角权衡】车厢狭小空间压倒女主若用第三人称，男主西装后背会挡死半个画面！强烈首选 portrait, pov, pov hands, from above, car interior, backseat（左手撑头枕、右手温柔捧脸，零遮挡！）；若是「餐桌下隐秘触碰」，因 POV 看不见桌板下方，必须切第三人称 cutaway view showing beneath wooden table！',
    baseTag: '1girl, 1boy, girl focus, pov, pov hands, from above, car interior, backseat, leather seat, upper body, indoors, rainy car window, passing golden streetlamps, night',
    baseNl: 'First-person view leaning over her inside the cramped dark leather backseat of a car on a rainy night: one male hand braces on the leather headrest at the upper left while his other hand gently cups her blushing cheek as she looks up intently.',
    chars: [
      '女主: girl, <固定外貌与可见衣物>, reclined back against dark leather car seat, blush, parted lips, hands resting near chest, looking straight up at viewer',
      '男手: boy, head out of frame, pov hands, left hand bracing on leather headrest at upper left, right hand gently cupping her cheek',
    ],
  },
  {
    id: 'D33_space_bondage_collar',
    title: '项圈牵绳高俯视（首选 POV）/ 手铐床头 / 绳缚反绑',
    priority: 9,
    anyMatchers: [/(?:反绑|绑在椅|麻绳捆|五花大绑|捆住双手)/, /(?:手铐|铐在床头|铐住手腕)/, /(?:项圈|颈环).{0,10}(?:牵绳|链条|锁链|牵着|跪在)/, /蒙眼.{0,6}(?:丝带|黑布|绑)/],
    size: 'portrait',
    directorNote: '【视角权衡】男主牵着项圈锁链俯视跪坐女主时，首选 portrait, pov, pov hands, from above, high angle, collar, leash（右下男手紧握银链、笔直连到仰望的她的项圈，压迫感拉满！）；单人手铐床头或反绑坐椅用 1girl, solo, from above / three-quarter view 交代完整锁链/绳结！',
    baseTag: '1girl, 1boy, girl focus, pov, pov hands, from above, high angle, collar, leash, kneeling, full body, indoors, dim luxury bedroom, dark rug, warm floor lamp, night',
    baseNl: 'First-person view looking down from standing height in a dimly lit bedroom: a male hand at the lower right edge holds a taut thin silver chain leash connected directly down to the black leather collar around the kneeling girl\'s neck as she gazes submissively up at the viewer.',
    chars: [
      '跪姿女主: girl, <固定外貌与可见衣物>, black leather collar around neck, kneeling on dark rug, hands resting on own thighs, blush, submissive eyes looking straight up at viewer',
      '男手: boy, head out of frame, pov hands, single hand at lower right edge holding taut chain leash',
    ],
  },
  {
    id: 'D34_space_window_no_clone',
    title: '落地窗夜景互动（禁 reflection 防窗外浮空克隆人）',
    priority: 8,
    anyMatchers: [/(?:落地窗|大玻璃窗|俯瞰夜景|窗玻璃上|贴在落地窗)/],
    cooccurMatchers: [[/(?:落地窗|玻璃窗|城市夜景)/, /(?:贴着|扶着|身后|俯瞰|靠在窗)/]],
    size: 'landscape',
    directorNote: '玻璃窗铁律：Base 无真 mirror 时，严禁在 tag/nl 写 reflection / looking at reflection（必在窗外凭空克隆出第二个浮空人！）；明确女方双手轻贴玻璃、男方背后扶腰。',
    baseTag: '1girl, 1boy, floor-to-ceiling window, city night skyline, cowboy shot, three-quarter view, indoors, luxury hotel room, warm dim lighting, night',
    baseNl: 'Beside a tall floor-to-ceiling window overlooking sparkling night city lights, the boy stands behind the girl holding her waist softly while her palms rest lightly against the clear glass.',
    chars: [
      '女: girl, <固定外貌与可见衣物>, standing by window, hands on glass, looking slightly to the side, soft blush',
      '男: boy, <简洁外观>, standing behind another, hands on another\'s waist, gentle expression',
    ],
  },
  {
    id: 'D35_space_doorway_peek',
    title: '门口/隔窗/监控暗中偷看单人（禁互动 pov，用前景遮挡或高位+无察觉）',
    priority: 9,
    anyMatchers: [
      /(?:门缝|半掩的门|门框后|墙角|隔着窗|透过窗).{0,10}(?:偷看|偷听|窥视|望进去|看着里面)/,
      /(?:监控画面|监控里|摄像头里|针孔摄像头|隐蔽摄像头)/,
      /站在门口.{0,8}(?:冷眼旁观|看着里面|撞见)/,
    ],
    size: 'landscape',
    directorNote: '观察者留在画外（viewer 填观察者 ID，不入镜），但**严禁挂互动型 pov**（NAI 看到 pov 会强迫把室内女角拉到贴脸盯镜头！）。改用前景遮挡（doorway, cracked door foreground / looking through window）或高位监控（security camera view, high angle, from above）；女主未察觉时务必不写 looking at viewer！',
    baseTag: '1girl, solo, doorway, cracked door foreground, medium shot, indoors, dim hallway foreground, warm room interior, night',
    baseNl: 'Viewed past a half-open wooden doorway from the shadowed hallway, the unaware girl sits inside the warmly lit room focused on her desk.',
    chars: [
      '室内女主: girl, <固定外貌与可见衣物>, inside warm room, sitting near table, unaware, looking down, calm focused expression',
    ],
  },
  {
    id: 'D36_fantasy_rescue_ride_magic',
    title: '奇幻/武侠特技（高空坠落抱救 / 双人共骑一马 / 施法护盾护人）',
    priority: 8,
    anyMatchers: [/(?:坠落|跌落|半空).{0,10}(?:接住|抱住|飞身救)/, /(?:共乘一骑|同骑一匹马|策马|马背上)/, /(?:魔法阵|护盾|结界|屏障).{0,10}(?:护住|挡在身前|庇护)/],
    size: 'landscape',
    directorNote: '施法护盾务必让「被保护者在后左 → 施法者挡在中间偏右 → 发光护盾在最右边缘」保持正确因果空间顺序！共骑一马写清 two people on one horse 一前一后坐马鞍、双脚踩马镫；坠落抱救写清衣发顺气流向上翻飞。',
    baseTag: '1boy, 1girl, magic, glowing blue magic circle, energy barrier, protective stance, cowboy shot, three-quarter view, outdoors, ruined stone courtyard, swirling sparks, night',
    baseNl: 'In a dark ruined courtyard showered with sparks, the injured boy kneels safely behind on the left while the mage girl stands boldly in front of him on the right, extending her arm further right to project a huge glowing blue magic shield barrier blocking the right edge.',
    chars: [
      '被保护者: boy, <简洁外观>, kneeling safely behind on the left, one hand clutching his injured shoulder, looking right past the girl',
      '施法护卫者: girl, <固定外貌与可见衣物>, standing protectively in front on the right facing right, one arm extended right casting glowing blue magic circle barrier at the right edge, fierce determined gaze',
    ],
  },

  // ===================== 七、全维度 NSFW 单原型精细卡（10 套） =====================
  {
    id: 'D37_nsfw_missionary',
    title: 'NSFW 传教士 / 俯视按手腕深插 / 穿衣按腿深插（首选第一人称俯视 POV 零遮挡）',
    priority: 10,
    anyMatchers: [/(?:传教士|正常位|分开双腿|压在身上|挺身进入|贯入|沉腰进入|抵入深处|按住.{0,4}手腕.{0,8}(?:进入|深插|抽插|交合)|穿着.{0,5}(?:泳衣|死库水|制服|裙子).{0,6}(?:进入|深插|贯入))/],
    cooccurMatchers: [[/(?:仰躺|平躺|腿分开|腿环住腰|按住双腿|托起双腿|按住手腕|抓着枕头)/, /(?:进入|顶入|律动|贯穿|抽插|交合|深插)/]],
    size: 'portrait',
    directorNote: '【视角权衡：首选真第一人称俯视 POV！】① 常规传教士用 portrait, girl focus, pov, pov crotch, from above, missionary, sex, vaginal, penis（女块写 lying on back, spread legs, navel, grabbing pillow，男块必写 head out of frame, pov crotch, nude, penis 防男主下身蒸发，严禁第三人称正上方拍男主大光背！）；② **俯视按压双腕深插（NAI 4.5 冠军构图）**：加 pov hands，男块写 grabbing wrists down, pov crotch, nude, penis，前景双臂对称按住女主双腕并紧贴下方胯部插入；③ 穿衣/泳装不脱完直接按腿深插时保留可见服装加 clothed sex, deep penetration, holding legs up。',
    baseTag: '1girl, 1boy, hetero, girl focus, missionary, sex, vaginal, deep penetration, pov, pov hands, pov crotch, penis, from above, indoors, dim bedroom, white pillow, bedsheets, warm bedside lamp, night',
    baseNl: 'First-person view looking directly down over her on the bed at night: both male hands enter from the bottom gripping her wrists down beside her waist as she lies back flushed with parted thighs during deep missionary sex.',
    chars: [
      '女: girl, <固定外貌与可见衣物或裸身>, sweat, blush, parted lips, lying on back, spread legs, navel, wrists held down, looking up at viewer, target#vaginal',
      '男: boy, head out of frame, pov hands, pov crotch, grabbing wrists down, nude, penis, source#vaginal',
    ],
  },
  {
    id: 'D38_nsfw_cowgirl',
    title: 'NSFW 女上位骑乘（POV 正面仰视 & 第三人称侧面防丢男主）& 莲花位深吻',
    priority: 10,
    anyMatchers: [/(?:骑乘|女上位|跨坐在.{0,4}腰上|坐上去自己动|上下起伏|反骑乘|背对骑乘|莲花位|面对面坐.{0,6}(?:交合|抱|深吻))/],
    size: 'portrait',
    directorNote: '【骑乘位防“骑空气/丢男主下身”双黄金配方（严禁只写男手不写男下身！）】① **正面仰视 POV 骑乘**：portrait, 1girl, 1boy, hetero, girl focus, cowgirl position, sex, vaginal, pov, pov crotch, penis, from below — 女主 squatting/straddling, spread legs, leaning forward 或 leaning back（深顶可补 stomach bulge），男主块必写 boy, head out of frame, lying on back, pov crotch, nude, penis, hands on another\'s hips（让男主腹股沟与插入点稳稳托在底缘）；② **第三人称侧面/门口视角骑乘**：用 from side, cowgirl position, sex, vaginal, penis，男主底座必写 boy, faceless male, head out of frame, lying on back, nude, penis（未进入贴腹时写 penis on stomach），绝不能漏写 nude, penis 导致 NAI 吞掉躺着的男主！③ 反骑乘用 reverse cowgirl position, from behind, looking back；莲花位深吻切 from side, cowboy shot, sitting, lotus position, french kiss, saliva。',
    baseTag: '1girl, 1boy, hetero, girl focus, cowgirl position, sex, vaginal, straddling, pov, pov crotch, penis, from below, indoors, hotel bedroom, warm bedside lamp, night',
    baseNl: 'Looking up from a low first-person view on the bed at night, the nude girl straddles above in cowgirl position leaning forward with parted thighs over his lower body while gazing down flushed.',
    chars: [
      '女: girl, <固定外貌与可见衣物或裸身>, straddling, squatting, spread legs, girl on top, leaning forward, hands on another\'s chest, blush, sweat, parted lips, looking down at viewer, target#vaginal',
      '男: boy, head out of frame, lying on back, pov crotch, nude, penis, hands on another\'s hips, source#vaginal',
    ],
  },
  {
    id: 'D39_nsfw_doggy_twintails',
    title: 'NSFW 前斜低角露脸后入（男推边缘留85%女主）/ 桌沿侧前展开 / 拉双马尾后入',
    priority: 10,
    anyMatchers: [/(?:后入|跪趴|趴在床上|塌腰撅臀|抓着.{0,4}马尾|扯着.{0,4}双马尾|攥着.{0,4}头发|趴在课桌|按在课桌|床沿)/],
    cooccurMatchers: [[/(?:跪趴|趴在床|趴在桌|从后面|扶着腰胯|拉住双腕)/, /(?:进入|顶撞|抽插|马尾|挺动|后入)/]],
    size: 'landscape',
    directorNote: '【后入机位黄金升级！】纯背向 POV 看不见女主脸、传统第三人称男主又占半屏！首选**前斜低角露脸后入**（three-quarter front view, from below, foreshortening, girl focus, doggystyle）：将男主推至画框最右上角且 head out of frame（仅露躯干与反扣女主双腕/扶腰的手），85% 画幅饱满呈现女主清晰失神脸庞与曲线！备选：① 课桌/床沿正面横展用 landscape, from side, three-quarter front view, foreshortening, spread legs 将男主压至最左窄边 head out of frame；② 剧情特写拉双马尾时用居中对称 pov, from behind, high angle！',
    baseTag: '1girl, 1boy, hetero, girl focus, doggystyle, sex from behind, vaginal, three-quarter front view, from below, foreshortening, indoors, dim bedroom, warm bedside lamp, night',
    baseNl: 'Shot from a dramatic low three-quarter front angle, the girl dominates the foreground arching her back with a flushed ecstatic face while the boy is pushed to the far upper right edge gripping her wrists from behind.',
    chars: [
      '女(占85%主画幅): girl, <固定外貌与可见衣物>, all fours, arched back, arms pulled back, head tilted back, blush, sweat, open mouth, ecstatic expression, target#sex',
      '男(右上窄边): boy, head out of frame, far upper right edge, shirtless, gripping another\'s wrists from behind, penis, source#sex',
    ],
  },
  {
    id: 'D40_nsfw_standing_wall',
    title: 'NSFW 抵墙/走廊/落地窗站立后入（低角仰拍挂腿内裤大透视 / 侧面抵墙）',
    priority: 10,
    anyMatchers: [/(?:抵在墙|按在墙|撑在墙|扶着落地窗|伏在窗台|抵在隔板|洗手间墙).{0,10}(?:后入|进入|顶入|站着|从后面)/, /站立后入/],
    size: 'portrait',
    directorNote: '【抵墙站立后入黄金机位升级！】① 首选**贴地低角仰拍大透视**（portrait, cowboy shot, from below, low angle, foreshortening, pussy focus, standing sex, against wall，严禁 motion lines / speed lines！）：一镜同时装下「挂在单腿上的半褪内裤（panties around one leg）+ 晶莹湿润拉丝（pussy juice, pussy juice trail）+ 上方咬唇迷离正脸」，男方退居右上后方极简 faceless male 扶腰不抢画幅；② 若剧情强调侧面全身动作，备选 from side, cowboy shot, bent over, hands on wall, looking back。',
    baseTag: '1girl, 1boy, hetero, girl focus, cowboy shot, from below, low angle, foreshortening, pussy focus, standing sex, sex from behind, against wall, indoors, dimly lit hallway, warm wall light, night',
    baseNl: 'Shot from a dramatic low upward angle against the wall, her lifted pleated skirt and panties hooked around one thigh reveal glistening moisture below while her flushed breathless face remains clearly visible above as he grips her waist from behind.',
    chars: [
      '女(占主画幅): girl, <固定外貌与可见上衣裙子>, standing, bent over, against wall, skirt lift, panties around one leg, pussy juice, pussy juice trail, trembling, blush, half-closed eyes, parted lips, target#sex',
      '男(右上后方): boy, <简洁外观>, faceless male, standing behind another, grabbing another\'s waist, source#sex',
    ],
  },
  {
    id: 'D41_nsfw_suspended_carry',
    title: 'NSFW 正面火车便当 & 背身对称抱起（强制双臂全可见零蒸发）',
    priority: 10,
    anyMatchers: [/(?:火车便当|抱起来操|托起双腿|双腿盘在腰间|背身抱起|凌空抱起|架起双腿)/],
    size: 'portrait',
    directorNote: '正面抱操用 suspended congress, leg lock；背身抱起必用 full body, front view, reverse suspended congress, m legs, spread legs，且**强制写明 both arms clearly visible reaching back around another\'s neck 防止另一条手臂凭空消失！**',
    baseTag: '1girl, 1boy, hetero, girl focus, reverse suspended congress, m legs, spread legs, lifting person, sex from behind, full body, front view, indoors, dim bedroom, warm lamp, night',
    baseNl: 'Viewed straight from the front in a dimly lit bedroom at night, the standing boy lifts the nude girl from behind by hooking both hands symmetrically beneath her raised knees while BOTH of her arms reach back symmetrically over his shoulders wrapping around his neck.',
    chars: [
      '女: girl, <固定外貌>, nude, sweat, lifted up, m legs, spread legs, knees up, both arms clearly visible reaching back around another\'s neck, both hands behind his neck, blush, half-closed eyes, parted lips, target#sex',
      '男: boy, <简洁外观>, shirtless, dark pants unzipped, standing behind another, holding another\'s legs symmetrically, hands under both knees, penis, source#sex',
    ],
  },
  {
    id: 'D42_nsfw_oral_paizuri_handjob',
    title: 'NSFW 口交 / 仰头舔蛋 / 乳交 / 手交（居中跪姿高俯视 POV 防局部漂浮）',
    priority: 10,
    anyMatchers: [/(?:口交|含住|吞吐|深喉|顺从跪落|跪在.{0,6}腿间|舔.{0,4}(?:蛋蛋|睾丸|囊袋|根部)|乳交|夹住.{0,4}肉棒|手交|撸动|握住.{0,4}炙热)/],
    size: 'portrait',
    directorNote: '必用 portrait, girl focus, pov, pov crotch, from above；让女方居中跪姿面向镜头(kneeling, centered)使男方下身从画框底部自然延伸（防侧坐角落漂浮！）；若剧情特写仰头舔舐/含吮底部囊袋，用 from above, pov, upper body, kneeling, head back, looking up, licking testicles / sucking testicles, saliva trail（男块极简 lower body, head out of frame 靠左上边缘）；女方作 source#，男块禁写 standing/sitting！',
    baseTag: '1girl, 1boy, hetero, girl focus, fellatio, oral, pov, pov crotch, from above, indoors, dim bedroom, warm bedside lamp, night',
    baseNl: 'Looking straight down from a high first-person view in a dimly lit bedroom at night, the girl kneels centered between his legs gazing up while performing oral sex.',
    chars: [
      '女: girl, <固定外貌与可见衣物>, kneeling, centered, source#fellatio, saliva, blush, teary eyes, looking up at viewer, hands on another\'s thighs',
      '男: boy, head out of frame, pants down, pov crotch, penis centered at bottom, target#fellatio, hand on another\'s head',
    ],
  },
  {
    id: 'D43_nsfw_footjob_footlick',
    title: 'NSFW 坐姿低角广角足交 POV & 站姿贴地仰视踩踏 POV（男极窄锚定+女主全脸）',
    priority: 11,
    anyMatchers: [/(?:足交|脚夹|玉足踩|脚心揉|用脚踩|高跟鞋踩|丝袜踩|脚底踩|踩在.{0,6}(?:身上|胸口|胯下|脸|腿间)|捧起光脚|揉.{0,4}脚踝)/],
    size: 'landscape',
    directorNote: '【两大足交 POV 黄金机位】① 坐/躺姿足交：landscape, pov, pov crotch, low angle, foreshortening, foot focus, soles, feet up — 男主仅画面最底缘极窄锚定（head out of frame），女主近大远小双足底与修长小腿铺满前景、中远景完整留住她带笑的上半身与脸庞（可斜仰或正中对称）；② 站姿高跟/丝袜踩踏：portrait, pov, from below, low angle, worm\'s-eye view, foot focus, looking down at viewer — 贴地极低仰视，男主退至底边窄条，上方俯视轻蔑/玩味表情！光脚（barefoot, five toes）严禁混写鞋袜词；穿高跟/丝袜则按实写。',
    baseTag: '1girl, 1boy, hetero, girl focus, footjob, pov, pov crotch, low angle, foreshortening, foot focus, soles, feet up, indoors, bright bedroom, sunlit window, warm daylight',
    baseNl: 'Reclining low-angle wide first-person view: her bare soles and slender legs loom large in the foreground pressing against the male lower body anchored narrowly along the bottom edge while her smiling upper body and teasing gaze remain clearly framed behind.',
    chars: [
      '女: girl, <固定外貌与可见衣物>, sitting, leaning back on hands, barefoot, soles, feet up, legs extended toward viewer, playful teasing smile, blush, looking at viewer, source#footjob',
      '男(底边极窄锚定): boy, head out of frame, pov crotch, lying on back at bottom edge, target#footjob',
    ],
  },
  {
    id: 'D44_nsfw_cunnilingus_breastsuck',
    title: 'NSFW 开放侧角舔阴（禁头遮挡/禁男吐舌）& 俯身吸乳',
    priority: 10,
    anyMatchers: [/(?:舔阴|舔弄.{0,4}花瓣|埋在.{0,4}腿间|唇舌探向花穴|吸吮.{0,4}乳尖|含住.{0,4}红梅|舔胸|吸乳)/],
    size: 'landscape',
    directorNote: '舔阴用 landscape, from side, cunnilingus（禁后脑勺遮挡，男块禁写 tongue out 防串词到女嘴！）；吸乳用 portrait, upper body, three-quarter view, breast sucking，男方侧脸入画一手托另一侧胸、女主抓床单仰头。',
    baseTag: '1girl, 1boy, hetero, girl focus, cunnilingus, oral, pussy, spread legs, from side, indoors, dim bedroom, dark bedsheets, warm bedside lamp, night',
    baseNl: 'Seen from the side on a dimly lit bed at night, the girl lies back on the right with her legs spread while the boy kneels at her thighs performing oral sex.',
    chars: [
      '女: girl, <固定外貌与可见衣物>, lifted dress, no panties, lying on back, spread legs, pussy, juice, arched back, blush, clutching sheets, target#cunnilingus',
      '男: boy, <简洁外观>, kneeling, leaning forward, source#cunnilingus, hands on another\'s thighs',
    ],
  },
  {
    id: 'D45_nsfw_closeup_fingering',
    title: 'NSFW 正立私处特写 / 撕破连裤袜开裆特写 / 坐姿开腿双膝画框',
    priority: 10,
    anyMatchers: [/(?:私处特写|花穴特写|下体特写|晶莹蜜液|分开花瓣|指交|手指探入|两根手指深入|分开双腿坐|坐在椅子上张开腿|撕破.{0,5}(?:黑丝|连裤袜|丝袜).{0,6}(?:露出|裆部|私处)|开裆黑丝)/],
    size: 'portrait',
    directorNote: '① 若想同时留住女主完整表情与上半身，采用**坐姿正面开腿对称前景框**：portrait, straight-on, front view, low angle, sitting, spread legs, m legs, crotch focus, cowboy shot（不加 close-up 就不切脸！曲起分开的双膝在左右前景形成天然画框、顶部保留清晰上身与生动表情）；② **黑丝/连裤袜开裆撕破特写**：聚焦撕开边缘与包裹臀腿光泽（torn pantyhose, crotchless pantyhose, ass focus, pussy focus, close-up），不强退全裸；③ 纯下体局部特写严禁 pov / from below / from above / lying on back / lower body，必用 straight-on, front view, crotch focus, pussy focus, close-up + sitting on bed, leaning back, navel, stomach 锚定正立上方！',
    baseTag: '1girl, 1boy, hetero, straight-on, front view, crotch focus, pussy focus, fingering, close-up, m legs, spread legs, indoors, rumpled bedsheets, warm bedside lamp, night',
    baseNl: 'Upright front-facing close-up centered on her exposed lower body on the rumpled bedsheets, her slim waist and navel at the top of the frame as a single male hand enters cleanly from the bottom edge.',
    chars: [
      '女: girl, pale skin, nude, sitting on bed, leaning back, m legs, spread legs, thighs, navel, stomach, pussy, pussy juice, glistening, target#fingering',
      '男: boy, head out of frame, single hand reaching from bottom edge, source#fingering',
    ],
  },
  {
    id: 'D46_nsfw_undress_spoon_facesit',
    title: 'NSFW 撕丝袜扒内裤 / 侧入勺子位（Spooning）/ 正面高俯视坐脸（Facesitting）',
    priority: 9,
    anyMatchers: [/(?:撕破|扯破|撕开).{0,5}(?:丝袜|黑丝|白丝|连裤袜)/, /(?:扒下|褪下|拨开).{0,5}(?:内裤|胖次|底裤)/, /(?:侧躺从背后|侧卧进入|侧入|勺子位)/, /(?:坐脸|骑在脸上|跨坐在.{0,4}脸上)/],
    size: 'landscape',
    directorNote: '① 侧入勺子位用 landscape, from side, spooning, lying on side，男方下臂揽腰上臂托起她上方大腿；② **正面高俯视坐脸（Facesitting）**：用 portrait, from above, perspective, femdom, facesitting, cunnilingus — 女主跨坐撑床正面俯瞰镜头（双腿分开对称铺开），男方仰躺下方只露仰头脸与伸舌仰舔，支配感与层次极佳；③ 撕黑丝直接用原生 torn pantyhose, panties down。',
    baseTag: '1girl, 1boy, hetero, girl focus, spooning, sex from behind, lying on side, cowboy shot, from side, indoors, bedroom, rumpled white bedsheets, warm dim bedside lamp, night',
    baseNl: 'Lying closely on their sides under warm dim bedroom light, the boy presses flush behind the girl with one arm wrapped around her waist and his other hand lifting her upper thigh slightly during intimate side-entry sex.',
    chars: [
      '女: girl, <固定外貌>, nude, lying on side facing left, upper leg lifted slightly, arched back, blush, parted lips, hands gripping pillow, target#sex',
      '男: boy, <简洁外观>, nude, lying on side behind another, one arm under her waist, other hand holding her upper thigh, penis, source#sex, closed eyes',
    ],
  },

  // ===================== 八、3P / 4P+ 群像与纯百合（3 套） =====================
  {
    id: 'D47_3p_rivalry_chain',
    title: '双女修罗场 / 观察者视角双女同框（首选男主 POV 消除第三人缠斗）',
    priority: 9,
    anyMatchers: [/(?:三个人|三人|两姐妹|二女|左拥右抱|一左一右|挽住.{0,4}胳膊|劝架|拉架)/],
    cooccurMatchers: [
      [/(?:走廊|门口|客厅|办公室|餐厅)/, /(?:冷笑|对峙|抱臂|瞪着|拦住|拉住)/],
    ],
    size: 'landscape',
    directorNote: '男主在场面对两名女角时，首选第一人称 pov（男主不入镜，viewer 填男主 ID），让两名女角一左一右清晰同框、各保留单一清晰情绪与动作，杜绝三人链式缠斗导致手位串台和画风塌方！',
    baseTag: '2girls, girl focus, pov, cowboy shot, front view, indoors, cozy living room, warm afternoon light, -1::extra people, crowd::',
    baseNl: 'From a first-person view in a sunlit living room, the girl on the left crosses her arms with a cool glare while the girl on the right steps closer with a playful smile.',
    chars: [
      '左女: girl, <固定外貌与主衣>, standing on left, arms crossed, cool glare, looking at viewer',
      '右女: girl, <固定外貌与主衣>, standing on right, leaning slightly forward, playful smile, looking at viewer',
    ],
  },
  {
    id: 'D48_4p_group_clean',
    title: '多人聚会/热闹场合（聚焦 1～2 名核心女角，拒绝四人全身大杂烩）',
    priority: 8,
    anyMatchers: [/(?:四个人|四人|几个人|一群人|围观|聚餐|全班|一桌人|众人|大家围着)/],
    size: 'landscape',
    directorNote: '严禁把 4 个完整角色硬塞进一张 wide shot（必导致画风崩塌与多脸变形）！改为从在场观察者第一人称视角聚焦当下最核心的 1～2 名女角（cowboy shot / medium shot），用场所陈设交代聚会气氛即可。',
    baseTag: '2girls, pov, -1::crowd, extra people::, classroom, school desks, medium shot, three-quarter view, indoors, sunlit afternoon windows',
    baseNl: 'From a first-person view inside a sunlit afternoon classroom, two girls at the nearby desk turn toward the viewer chatting cheerfully.',
    chars: [
      '女1: girl, <固定外貌与主衣>, sitting at desk on left, turning toward viewer, cheerful smile',
      '女2: girl, <固定外貌与主衣>, standing beside desk on right, holding notebook, gentle smile, looking at viewer',
    ],
  },
  {
    id: 'D49_nsfw_3p_and_yuri',
    title: '3P FFM 两女侍奉（POV / 浴室圆凳前后夹击 / 气垫床高俯视双女同上）与纯百合',
    priority: 10,
    anyMatchers: [/(?:3p|三人行|两女一男|二女一男|一男两女|两男一女|左右夹击|前后夹击|泡泡浴|气垫床|双女共浴|百合|两女亲吻|两个女孩相拥)/i],
    cooccurMatchers: [
      [/(?:一左一右|夹在中间|前后|左右|浴室|气垫床)/, /(?:吻|亲|舔|抚摸|贴近|床上|内衣|洗身|泡沫|跨坐)/],
      [/(?:她吻住她|两人的唇|女女|百合)/, /(?:脸颊|吻|抱|揉|抚摸)/],
    ],
    size: 'landscape',
    directorNote: '【3P FFM 三大黄金防糊团机位】① 两女共同贴近侍奉男主首选第一人称 2girls, girl focus, pov, leaning forward（男主出画，两女强对比发色衣色一左一右）；② 必须带男主入画的**气垫床/大床双女同上**：用 2girls, 1boy, from above, high angle, harem, cowgirl position, hugging（男主仰躺作底座几乎不占脸部注意力，两女发色鲜明对比并肩相拥跨坐正脸直视上方镜头！）；③ **浴室坐凳侧拍前后夹击**：from side, bathroom, steam，男坐小圆凳居中被半遮挡，一女背后环抱涂沫、一女正面贴身洗身，层次分明零多手！纯百合切第三人称关坐标。',
    baseTag: '2girls, girl focus, pov, from above, leaning forward, bed, upper body, indoors, wide luxury bed, warm dim bedside lamp, night',
    baseNl: 'First-person view reclining on a dimly lit luxury bed at night: two flushed girls in contrasting lingerie lean closely toward the viewer from the left and right sides simultaneously, both gazing seductively straight at the viewer.',
    chars: [
      '左女: girl, <固定外貌与强对比衣色>, leaning closely from left side toward viewer, playful blush, seductive smile, one hand reaching gently forward, looking straight at viewer',
      '右女: girl, <固定外貌与强对比衣色>, leaning closely from right side toward viewer, half-closed eyes, blush, teasing smile, leaning on elbow, looking straight at viewer',
    ],
  },

  // ===================== 十、实测高发精准防雷补强（3 套） =====================
  {
    id: 'D50_clothed_fingering_masturbation',
    title: '穿衣指交 / 掀裙自慰（拨开内裤防手指穿模掉在裤裆外）',
    priority: 12,
    anyMatchers: [
      /(?:手伸进|伸进|探进).{0,6}(?:内裤|裤子|裤腰|裙底)/,
      /(?:揉搓|抚弄|轻揉).{0,6}(?:阴蒂|花瓣|蜜穴|私处)/,
      /(?:掀开|掀起|撩起).{0,6}(?:裙摆|裙子).{0,10}(?:自慰|抚慰|手指)/,
      /(?:正在自慰|自己摸|自慰起来)/,
    ],
    cooccurMatchers: [
      [/(?:内裤|裤腰|拉链|纽扣|裙摆)/, /(?:手指|指交|阴蒂|蜜穴|自慰)/],
    ],
    size: 'portrait',
    directorNote: 'NAI 4.5 正面直拍封闭裤裆/内裤时用 hand in panties 极易把手指画穿布料掉在裤裆外面！穿裙自慰必写 skirt lift, panties aside, pussy, female masturbation, fingering, hand between legs（显式拨开内裤+原生自慰指交词让手指准确落到私处且不穿模）；穿长裤被指交必先写 pants pulled down, panties aside 或三四分侧斜角，严禁让整只手硬插进紧身拉链口！',
    baseTag: '1girl, solo, pov, female masturbation, fingering, eye level, cowboy shot, indoors, luxury room, sunlit window, warm daylight',
    baseNl: 'First-person eye-level view looking at the flushed girl standing in the sunlit room as she lifts her skirt hem with one hand and pulls her white panties aside while fingering herself with the other hand.',
    chars: [
      '女主: girl, <固定外貌与可见上衣裙子>, standing, skirt lift, white panties, panties aside, pussy, female masturbation, fingering, hand between legs, one hand lifting skirt, blush, parted lips, looking at viewer',
    ],
  },
  {
    id: 'D51_cracked_door_peeking',
    title: '旁观他人互动：暗中门缝/隔窗/监控偷窥 vs 公开路过远望（均禁互动 pov！）',
    priority: 13,
    anyMatchers: [
      /(?:虚掩的房门|虚掩的门|门缝里|透过门缝|门缝中|推开一条缝|悄悄偷看|躲在门外|悄悄跟踪|暗中尾随)/,
      /(?:看着那边|远远看着|看到他们|看见他们).{0,10}(?:牵手|散步|拥抱|亲吻|并肩|交合|亲热)/,
    ],
    cooccurMatchers: [
      [/(?:房门|门缝|门口|门框|窗户|走廊|街角|对面)/, /(?:偷看|窥见|望进去|看到|床|呻吟|交合|做爱|牵手|散步)/],
    ],
    size: 'landscape',
    directorNote: '【画外观察者旁观铁律：viewer 填观察者 ID（观察者 0 出镜），但严禁在 Base.tag 写互动型 pov（NAI 看到 pov 会把女角强行拉到贴脸并切碎同伴）！】① 暗中门缝/隔窗/跟踪/监控偷看：用前景遮挡（cracked door foreground / looking through window / tree trunk foreground）或高位监控（security camera view, high angle），且被看双方无察觉（禁 looking at viewer）；② 公开场合路过看见两人牵手/漫步：用干净通透无遮挡的 medium shot / wide shot, from side / three-quarter view 交代两人同向自然动态！',
    baseTag: '1girl, 1boy, hetero, girl focus, doorway, cracked door foreground, medium shot, indoors, dark hallway foreground, dim bedroom inside, warm bedside lamp light',
    baseNl: 'Observed secretly through the narrow gap of a half-open wooden door from the dark hallway, the unaware flushed girl arches back on the dimly lit bed beside her partner in warm lamplight.',
    chars: [
      '床上女方: girl, <固定外貌与可见衣着或裸身>, lying on bed, arched back, blush, closed eyes, unaware',
      '床上男方: boy, short dark hair, background, profile, leaning over another on bed',
    ],
  },
  {
    id: 'D52_shield_guard_combat',
    title: '举盾护人 / 防御魔法战斗（清晰定格 + 写死左右手分工防三手）',
    priority: 11,
    anyMatchers: [
      /(?:举盾|圆盾|护盾|盾牌|圣盾|魔法盾|挡在.{0,6}面前|护在身后)/,
    ],
    cooccurMatchers: [
      [/(?:护盾|盾牌|圆盾|防御)/, /(?:挡在|护住|闪光|怪物|哥布林|袭击)/],
    ],
    size: 'landscape',
    directorNote: '举盾护人严禁加 dynamic angle / motion blur！锁死施盾者左右手各自去向（left arm holding glowing round shield raised in front, right hand empty lowered at side），被护者站其后侧双手收胸前（hands clasped near chest），绝不穿过施盾者躯干！',
    baseTag: '1girl, 1boy, three-quarter view, cowboy shot, outdoors, rocky dirt road, glowing golden magic shield, bright light flash, daylight',
    baseNl: 'On a rocky dirt road in daylight, the boy steps firmly in front on the right raising a glowing round golden shield with his left arm while keeping his right hand empty at his side, shielding the startled girl behind him on the left.',
    chars: [
      '被护者(后左): girl, <固定外貌与可见衣物>, standing behind another on left, hands clasped near chest, worried, wide-eyed, looking forward',
      '持盾者(前右): boy, <极简短发与可见衣物>, standing in front on right, left arm raised holding glowing round shield, right hand empty at side, braced stance, determined expression',
    ],
  },
  {
    id: 'D53_2p_deep_kiss',
    title: '深吻 / 舌吻 / 捧脸热吻（强制第三人称侧角露双唇，严禁 POV 捂嘴）',
    priority: 11,
    anyMatchers: [/(?:深吻|热吻|激吻|舌吻|吻住|唇瓣相贴|唇舌交缠|撬开唇齿|将嘴唇贴了上去|将舌头伸进)/],
    cooccurMatchers: [
      [/(?:嘴唇|唇瓣|舌头|唾液)/, /(?:吻|亲|吸吮|交缠|贴上去)/],
    ],
    size: 'portrait',
    directorNote: '双人唇吻严禁使用 pov / pov hands / head out of frame（眼位第一人称根本看不见男方自己的嘴，模型必翻车成大男手捂住女主脸或空气吻）！必用 portrait, three-quarter view / from side, upper body, kiss, french kiss 露出双方清晰侧脸与双唇接触，男方 profile 简写即可！',
    baseTag: '1girl, 1boy, hetero, girl focus, kiss, french kiss, three-quarter view, eye level, upper body, indoors, dimly lit bedroom, warm bedside lamp light, night',
    baseNl: 'Seen from an intimate three-quarter side angle under warm bedside lamplight, the boy cups the girl\'s cheek with one hand leaning in for a passionate lip-to-lip kiss as she closes her eyes and wraps her arms around his neck.',
    chars: [
      '女: girl, <固定外貌与可见衣物或裸肩>, closed eyes, blush, mutual#kiss, arms around another\'s neck, leaning in',
      '男: boy, <简洁短发与可见衣物或裸肩>, profile, hand on another\'s cheek, mutual#kiss, leaning forward',
    ],
  },
  {
    id: 'D54_2p_foot_licking',
    title: '舔脚 / 吮脚趾 / 亲吻脚背（强制第三人称侧景，严禁 POV 变女主自啃）',
    priority: 12,
    anyMatchers: [/(?:舔舐.{0,6}(?:脚|足|脚踝|脚底|脚弓|脚趾)|吮吸.{0,6}脚趾|含住.{0,6}脚趾|亲吻.{0,6}(?:脚背|脚踝|脚丫)|舔.{0,3}脚)/],
    cooccurMatchers: [
      [/(?:脚趾|脚底|脚弓|脚丫|脚背|足底)/, /(?:舔|吮吸|含入|含住|亲吻|舌尖)/],
    ],
    size: 'landscape',
    directorNote: '观察者用嘴舔脚/吸脚趾严禁使用 pov / head out of frame（第一人称看不见男方的嘴，模型必翻车成女主把脚塞进自己嘴里或双手干举脚底板）！必用 landscape, from side, three-quarter view, medium shot 让男方在画面一侧低头贴唇伸舌，女主在另一侧半躺伸脚，source#foot licking / target#foot licking 精准分离主体！',
    baseTag: '1girl, 1boy, hetero, girl focus, foot licking, foot focus, from side, three-quarter view, medium shot, indoors, dimly lit bedroom, on bed, warm bedside lamp light, night',
    baseNl: 'Seen from a side medium shot on a dimly lit bed under warm bedside lamplight, the girl lies back on the left with flushed cheeks while the boy kneels on the right, holding her slender ankle gently in both hands as he lowers his head in profile to lick the arch and toes of her bare foot.',
    chars: [
      '女(左): girl, <固定外貌与可见衣着或裸身>, lying on bed on left, barefoot, leg extended toward right, curled toes, blush, shy expression, target#foot licking',
      '男(右): boy, <简洁短发与可见上身>, kneeling on bed on right, profile, head lowered, holding another\'s ankle with both hands, tongue out, source#foot licking',
    ],
  },

  // ===================== 十一、进阶机位与沉浸特写原型（5 套） =====================
  {
    id: 'D55_2p_walk_behind_glance',
    title: '两人独处散步 / 同行（半步落后第一人称回眸 POV，0 男身占屏）',
    priority: 9,
    anyMatchers: [
      /(?:并肩散步|一起散步|慢慢散步|一起走着|并肩走|走在前面|走在他前面|走在我前面|走在身前|回头朝.{0,2}笑|回过头笑)/,
    ],
    cooccurMatchers: [
      [/(?:散步|慢步|逛街|放学路上|林荫道|人行道|小路|海边)/, /(?:一起|并肩|回头|走在前面|走着)/],
    ],
    size: 'portrait',
    directorNote: '【两人独处散步黄金机位！】避免第三人称生硬并排站桩或让男主抢半幅画面；默认切男主落后半步的第一人称回眸 POV（1girl, solo, pov, from behind, looking back, walking，0 男身！），用衣摆发丝与回头嫣然一笑拉满漫步动态感；若正文明确写两人面对面停步交谈或紧握着手特写，则切正面近距 POV 配单只前景男手！',
    baseTag: '1girl, solo, pov, from behind, looking back, walking, cowboy shot, outdoors, tree-lined sidewalk, warm late afternoon sunlight',
    baseNl: 'Walking half a step behind her along the sunlit tree-lined sidewalk, the viewer watches her glance back over her shoulder with a bright, inviting smile.',
    chars: [
      '女主: girl, <固定外貌与可见衣物>, walking ahead, turning head, looking back at viewer, gentle bright smile, wind-stirred hair',
    ],
  },
  {
    id: 'D56_closeup_low_rear_sole_leg',
    title: '贴床极低后方足臀回眸 & 坐床翘腿丝袜足底前景特写（大透视兼顾表情）',
    priority: 10,
    anyMatchers: [
      /(?:翘起.{0,4}(?:腿|二郎腿|脚)|伸出.{0,4}(?:脚底|足底|玉足|白丝脚|黑丝脚)|展示.{0,4}(?:脚底|足底|美腿|丝袜))/,
      /(?:趴在床上|趴在床).{0,10}(?:回头|晃着脚|翘着脚|臀|翘臀|脚底|足底)/,
    ],
    cooccurMatchers: [
      [/(?:脚底|足底|脚丫|脚尖|丝袜|白丝|黑丝|翘臀)/, /(?:特写|凑近|伸到|眼前|晃动|趴在床上|翘起腿|回头看)/],
    ],
    size: 'portrait',
    directorNote: '【近大远小大透视特写法】把重点部位推到极近前景、同时把女主清晰灵动的脸庞留在中远景上方！① 趴床后视角：from behind, low angle, foreshortening, on stomach, soles, foot focus, ass focus, looking back, looking at viewer（双足底紧贴前景、中景臀腿弧度、上方回头坏笑）；② 坐床翘腿丝袜足底：pov, low angle, foreshortening, sitting on bed, crossed legs, foot focus, sole（一只丝袜足底伸向右下前景，中后景托腮或指尖轻触唇角微笑）。',
    baseTag: '1girl, solo, from behind, low angle, foreshortening, foot focus, soles, ass focus, on bed, indoors, dim bedroom, warm candlelit glow, night',
    baseNl: 'Shot from a bed-level extreme low angle behind her, her soles fill the immediate foreground while she lies on her stomach glancing back over her shoulder with a teasing blush.',
    chars: [
      '女主: girl, <固定外貌与可见衣物>, lying on stomach, barefoot, soles, feet in foreground, arched back, looking back at viewer, teasing smile, blush',
    ],
  },
  {
    id: 'D57_2p_girl_behind_male_high',
    title: '女主在男主身后互动（前上方高角俯拍，压低男角左下、女主全脸居上核心）',
    priority: 11,
    anyMatchers: [
      /(?:她从背后|从背后|从身后|绕到.{0,4}身后|伏在.{0,4}背上|贴在.{0,4}背后|趴在.{0,4}肩后|凑在.{0,4}耳后).{0,14}(?:抱|搂|捏|摸|按|耳语|低语|吹气|套弄|撸|握住|伸进|蒙住眼)/,
    ],
    cooccurMatchers: [
      [/(?:她从背后|她在.{0,4}身后|绕到我身后|贴在我背上|伏在我背上|趴在我肩头)/, /(?:手伸|环住|耳边|低语|轻笑|抚摸|帮我|套弄|按住)/],
    ],
    size: 'portrait',
    directorNote: '【破解女主在男主身后时第一人称看不见女主的死局！】切勿盲用背向 POV，改为**前上方高角俯拍**（high angle, from above, three-quarter view, girl focus）：把男主压低退让在画框左下角（低头/肩背入画不抢主焦点），女主从他肩后贴靠俯身，整张清晰正脸与狡黠/温柔神情稳居画面中上核心，双手自然绕到男主身前完成动作！',
    baseTag: '1girl, 1boy, hetero, girl focus, high angle, from above, three-quarter view, hug from behind, upper body, indoors, dim room, moody overhead lighting',
    baseNl: 'Seen from a high front-above angle, the girl leans closely over the lowered boy from behind his shoulders with her full face and sly smile dominating the upper center as her arms reach forward around him.',
    chars: [
      '背后女主(中上核心): girl, <固定外貌与可见衣物>, standing behind another, leaning over another\'s shoulder, sly teasing smile, half-closed eyes, arms wrapping forward around another',
      '前景男主(左下退让): boy, <极简外观>, lower left foreground, hunched forward, head lowered, flushed, eyes closed',
    ],
  },
  {
    id: 'D58_low_underview_wind_peek',
    title: '极低贴地仰拍风吹裙摆 / 单帧低视角隐秘仰窥（严禁多格分屏！）',
    priority: 10,
    anyMatchers: [
      /(?:裙底|裙摆.{0,6}(?:吹起|掀起|翻飞|扬起)|一阵风.{0,8}裙|偷拍裙底|低头偷看.{0,6}裙|从下面偷看|走光|春光乍泄)/,
    ],
    cooccurMatchers: [
      [/(?:电车|地铁|楼梯|一阵风|微风|蹲下|掉落)/, /(?:裙底|裙摆|内裤|胖次|走光|吹起)/],
    ],
    size: 'portrait',
    directorNote: '严禁生成漫画多格分屏（加 -1::split view, multiple views, comic::）！只画**单帧贴地极低仰视大透视**（from below, worm\'s-eye view, low angle, foreshortening）：双腿构成向上汇聚的透视画框，中景交代裙摆翻起或隐秘视角细节，顶部保留女主脸部与下颌（风吹写 wind lift, holding skirt down, flustered；电车/楼梯暗中偷窥写 unaware, looking away 且不挂互动 pov 与 looking at viewer）！',
    baseTag: '1girl, solo, from below, worm\'s-eye view, low angle, foreshortening, wind lift, skirt lift, outdoors, bright sky, school building background, sunlight, -1::split view, multiple views, comic::',
    baseNl: 'Shot as a single crisp frame from an extreme ground-level low angle looking upward past her legs, a sudden breeze lifts her skirt hem while she gasps and hurriedly presses it down against the bright sky.',
    chars: [
      '女主: girl, <固定外貌与可见衣物>, standing, windblown hair, skirt lift, panties peek, hand pressing skirt hem down, flustered blush, wide eyes, looking down',
    ],
  },
  {
    id: 'D59_solo_selfie_pov',
    title: '前置镜头自拍 / 视频通话 POV（单臂前伸出画，画面不出现手机挡脸）',
    priority: 9,
    anyMatchers: [
      /(?:自拍|拍了张照|拍自拍|举起手机.{0,6}拍|发来.{0,6}(?:照片|自拍|美照)|视频通话|开视频|打视频|对着镜头)/,
    ],
    cooccurMatchers: [
      [/(?:手机|前置摄像头|镜头|视频里|屏幕里)/, /(?:自拍|微笑|眨眼|比耶|对着|发来)/],
    ],
    size: 'portrait',
    directorNote: '自拍或视频通话严禁画成“第三人称她举手机拍自己”（手机会挡脸且丢代入感）！直接把画面本身当作手机前置镜头（1girl, solo, selfie, pov, slight high angle, foreshortening, upper body, looking at viewer），让她一只手臂朝画框边缘斜前伸出画充当持机臂（one arm extended toward viewer, hand out of frame，配 -1::holding phone, smartphone::），另一手自然拨发或比姿势，明亮笑容直视镜头！',
    baseTag: '1girl, solo, selfie, pov, slight high angle, foreshortening, upper body, close-up, looking at viewer, bright natural light, -1::holding phone, smartphone::',
    baseNl: 'Front-camera selfie perspective from slightly above: one of her arms extends diagonally toward the right frame edge out of view as she smiles brightly into the lens while lightly tucking hair behind her ear with her other hand.',
    chars: [
      '自拍女主: girl, <固定外貌与可见衣物>, selfie pose, one arm extended toward viewer, hand out of frame, other hand touching hair near ear, blush, bright cheerful smile, looking at viewer',
    ],
  },

  // ===================== 十二、高阶稀缺姿势与特写视角原型（28 套，D60-D87） =====================
  {
    id: 'D60_nsfw_full_nelson',
    title: 'NSFW 全纳尔逊折叠托举（Full Nelson — 正面对称架腿防手臂消失）',
    priority: 10,
    anyMatchers: [/(?:全纳尔逊|纳尔逊|折叠.{0,5}(?:抱起|托起|架起|进入)|双腿.{0,6}(?:架在臂弯|折到胸前|高高架起).{0,8}(?:进入|顶|操|贯入))/],
    cooccurMatchers: [[/(?:腿弯|双腿|架起|折叠|腾空)/, /(?:托起|穿过腋下|扣住后颈|进入|顶撞)/]],
    size: 'portrait',
    directorNote: '全纳尔逊铁律：必用正面对称构图 full body, front view, full nelson, sex, vaginal；男方居后 faceless male 双臂穿过她膝弯向上扣住肩颈作承托，女主居中上方保留完整迷离正脸、**明确写出双臂向外展开（arms stretched out to sides）防手臂凭空蒸发**！',
    baseTag: '1girl, 1boy, hetero, girl focus, full nelson, sex, vaginal, full body, front view, indoors, dim bedroom, warm bedside lamp, night',
    baseNl: 'Viewed straight from the front in warm bedroom light, the faceless man behind lifts her folded symmetrically in a full nelson hooking his arms beneath her raised knees while her arms extend out cleanly to both sides and her flushed face stays centered above.',
    chars: [
      '女主(居中核心): girl, <固定外貌与可见状态>, nude, barefoot, full nelson, legs folded high over his arms, arms extended out to sides, heavy blush, teary eyes, open mouth, trembling, target#sex',
      '男方(背后承托): boy, faceless male, head out of frame, behind another, arms hooked beneath her knees supporting her folded posture, penis, source#sex',
    ],
  },
  {
    id: 'D61_nsfw_aftersex_prone_drip',
    title: 'NSFW 事后脱力俯卧高俯视 & 满溢流出回眸（专治上身裁掉事后状态！）',
    priority: 10,
    anyMatchers: [
      /(?:拔出|抽出|退出来).{0,14}(?:流出|涌出|滴落|流出来|白浊|精液|蜜液|合拢|闭合)/,
      /(?:事后|完事后|结束后|高潮后).{0,14}(?:趴在床上|瘫软|脱力|无力|流出|滴落|溢出|大口喘气)/,
    ],
    cooccurMatchers: [
      [/(?:趴在床上|俯卧|瘫在床上|脱力|喘息)/, /(?:精液|白浊|蜜液|流出|滴落|溢出|床单|回眸)/],
    ],
    size: 'portrait',
    directorNote: '剧情写拔出后满溢流出或事后瘫软时**严禁用 upper body（必把下身状态一刀裁没！）**！用 1girl, solo, from above, high angle, on stomach, ass focus, spread legs, bowlegged pose, cumdrip, sweat, steam, exhausted, looking back 一镜同时交代俯卧背影曲线、下身流淌在床单上的液态状态与上方疲惫回眸！',
    baseTag: '1girl, solo, from above, high angle, on stomach, ass focus, spread legs, bowlegged pose, cumdrip, after sex, rumpled white bedsheets, sweat, steam, indoors, dim bedroom, soft warm light',
    baseNl: 'Seen from a high overhead angle on the rumpled white sheets after sex, the exhausted sweating girl lies prone with her thighs parted and liquid dripping onto the bedsheet as she turns her flushed face back over her shoulder.',
    chars: [
      '女主: girl, <固定外貌>, nude, lying on stomach, spread legs, bowlegged pose, cumdrip, sweat, steam, exhausted, trembling, looking back, heavy blush, parted lips',
    ],
  },
  {
    id: 'D62_nsfw_behind_lift_grope_finger',
    title: 'NSFW 正面背后环抱双线复合（一手撩衣揉胸 + 另一手下探腿间指交）',
    priority: 10,
    anyMatchers: [
      /(?:从背后|从身后).{0,12}(?:撩起|掀起|拉高).{0,6}(?:上衣|T恤|衬衫|衣服).{0,12}(?:揉|抓|摸|探进|伸进)/,
    ],
    cooccurMatchers: [
      [/(?:从背后|从身后|贴在背后|背后抱)/, /(?:撩起上衣|掀衣|揉胸|抓胸|握住.{0,3}胸)/, /(?:另一只手|裙底|腿间|私处|指交|探入|伸进)/],
    ],
    size: 'portrait',
    directorNote: '背后同时「撩衣揉胸 + 下探指交」若用背影或侧角必被身体挡死！改用**正面半身全景**（front view, cowboy shot），男方贴靠在后 faceless male 严格 2 手记账：一手掀起上衣握胸（clothes lift, grabbing another\'s breast）、另一手向下探入裙摆/腿间（fingering, skirt lift），正面零遮挡呈现女主羞涩/动情全脸与腰腹曲线！',
    baseTag: '1girl, 1boy, hetero, girl focus, front view, cowboy shot, hug from behind, clothes lift, breast grab, fingering, indoors, dim room, warm dramatic rim light',
    baseNl: 'Viewed straight from the front in warm dim lighting, the faceless man stands closely behind the girl lifting her top with one hand to grope her bare breast while his other hand reaches down beneath her lifted skirt.',
    chars: [
      '女主(正面全貌): girl, <固定外貌与可见上衣裙子>, standing, clothes lift, breasts out, skirt lift, blush, tense flustered expression, looking slightly back, target#breast grab, target#fingering',
      '男方(背后双线): boy, faceless male, head out of frame, standing behind another, one hand lifting top and groping breast, source#breast grab, other hand reaching down beneath skirt, source#fingering',
    ],
  },
  {
    id: 'D63_nsfw_rear_spread_present',
    title: 'NSFW 站立背身弯腰掰开展示回眸（Presenting / Spread Ass）',
    priority: 10,
    anyMatchers: [
      /(?:背对着|转过身).{0,10}(?:弯腰|撅起|翘起).{0,10}(?:掰开|扒开|分开).{0,6}(?:臀|屁股|花瓣|私处)/,
      /(?:双手.{0,6}(?:掰开|扒开).{0,6}(?:臀瓣|屁股|私处)|展示.{0,6}(?:臀|私处|花穴).{0,8}回头)/,
    ],
    cooccurMatchers: [
      [/(?:背对|撅起|翘臀|旗袍|掀裙)/, /(?:掰开|扒开|展示|挑逗)/, /(?:回头|回眸|看着我|看着镜头)/],
    ],
    size: 'portrait',
    directorNote: '背身挑逗展示若只写 from behind, standing 只会呆站着！必用 1girl, solo, from behind, bent over, ass focus, spread ass, spread pussy, looking back, looking at viewer，明确双手从身后分别向两侧掰开臀瓣、头部回眸挑逗微笑，穿裙/旗袍时写裙摆掀至腰际露出完整下身！',
    baseTag: '1girl, solo, from behind, bent over, ass focus, spread ass, spread pussy, pussy juice, cowboy shot, indoors, warm bedroom light',
    baseNl: 'Standing with her back turned and bent slightly forward in warm indoor light, she pulls her skirt hem up at the back and uses both hands to spread herself open while glancing teasingly back over her shoulder at the viewer.',
    chars: [
      '女主: girl, <固定外貌与可见衣物>, standing, from behind, bent over, skirt lift, both hands spreading ass, spread pussy, pussy juice, dripping, looking back at viewer, teasing blush smile',
    ],
  },
  {
    id: 'D64_nsfw_pov_doggy_pull_wrists',
    title: 'NSFW 第一人称站立后入拉腕 POV（前景双男臂拉住女主双腕 + 背影回眸）',
    priority: 10,
    anyMatchers: [
      /(?:从背后|从后面).{0,10}(?:拉住|拽住|反拉|扣住).{0,6}(?:双腕|双手|手腕|胳膊).{0,10}(?:往后拉|向后扯|后入|顶入|站着)/,
    ],
    cooccurMatchers: [
      [/(?:第一人称|我拉住|我拽住|握住她双腕|拉着她手臂)/, /(?:后入|从后面进入|站立|回头看我|回眸)/],
    ],
    size: 'portrait',
    directorNote: '强代入感真第一人称后入 POV：用 portrait, pov, pov hands, pov crotch, from behind, standing sex, sex from behind, holding another\'s wrists, looking back！男主双前臂从画框左右两侧对称伸出紧扣女主向后伸出的双腕往回拉，最底缘极窄锚定，中间完整呈现女主背影弧线与回眸眼神！',
    baseTag: '1girl, 1boy, hetero, girl focus, pov, pov hands, pov crotch, from behind, standing sex, sex from behind, holding another\'s wrists, looking back, indoors, bright clean room, soft light',
    baseNl: 'First-person rear standing perspective: male forearms enter symmetrically from the left and right edges gripping both of her wrists pulled back behind her hips as she arches slightly and glances back over her shoulder at the viewer.',
    chars: [
      '女主(居中背影回眸): girl, <固定外貌与可见衣物>, standing, from behind, arms pulled back, looking back at viewer, blush, parted lips, target#sex',
      '男手(左右前景双臂): boy, head out of frame, pov hands, pov crotch, both forearms entering symmetrically from left and right gripping her wrists, penis, source#sex',
    ],
  },
  {
    id: 'D65_nsfw_yuri_fetish_closeups',
    title: 'NSFW 纯百合特种部位三连特写（侧角舔臀 / 侧躺舔腋下+后探 / 正面捧足含趾）',
    priority: 10,
    anyMatchers: [
      /(?:舔.{0,4}(?:腋下|腋窝)|舔.{0,4}(?:臀|后穴|菊花|屁股)).{0,12}(?:她|女孩|少女|姐妹)/,
      /(?:捧着|握着).{0,5}(?:她的脚|玉足).{0,8}(?:含住|吮吸|舔).{0,4}脚趾/,
    ],
    cooccurMatchers: [
      [/(?:两个女孩|两女|少女之间|百合|她舔着她)/, /(?:腋下|腋窝|脚趾|玉足|后穴|翘臀|舔舐|含住)/],
    ],
    size: 'landscape',
    directorNote: '纯百合（2girls, yuri）特种部位特写严禁让两女混成同一发色或画成自啃自己的脚！明确 A/B 各自姿势分工：① 舔腋下+后探：女 B 侧躺高举一臂露腋窝，女 A 俯身贴舔腋窝同时单手后探（armpit licking, fingering）；② 侧角舔臀：女 B 趴躺抬臀，女 A 侧脸清晰贴近（from side, rimjob）；③ 正面捧足含趾：女 B 双脚伸向前景中心，女 A 居正面大头特写抬头看镜头捧足含吮脚趾（close-up, toe sucking, foot focus, looking at viewer）！',
    baseTag: '2girls, yuri, from side, armpit licking, fingering, on bed, indoors, bright bedroom, sunlit window, soft natural light',
    baseNl: 'On a sunlit bed from a clear side angle, the girl on the left lies back with one arm raised exposing her armpit while the girl on the right leans in to lick her armpit and reach down with her other hand.',
    chars: [
      '受方女(左): girl, <固定外貌A>, nude, lying on bed on left, one arm raised up, exposed armpit, blush, half-closed eyes, looking at viewer',
      '施方女(右): girl, <固定外貌B与强对比发色>, nude, leaning over on right, tongue out, licking another\'s armpit, other hand reaching down, blush',
    ],
  },
  {
    id: 'D66_nsfw_stealth_nearby_third',
    title: 'NSFW 隐蔽偷情前景遮挡 + 远景熟人/路人背对经过（三层纵深张力！）',
    priority: 10,
    anyMatchers: [
      /(?:树后|树干后|拐角后|灌木丛后|躲在.{0,4}后面).{0,14}(?:不敢出声|捂住嘴|有人经过|路过|找她|就在不远处|差点被发现)/,
      /(?:偷情|背着.{0,4}(?:男友|老公|丈夫)).{0,14}(?:不远处|外面|经过|路过|寻找)/,
    ],
    cooccurMatchers: [
      [/(?:捂住嘴|不敢出声|屏住呼吸|差点被发现|背着)/, /(?:后入|进入|顶撞|偷情|亲热)/, /(?:路过|走过|不远处|树后|转角|寻找|背影)/],
    ],
    size: 'portrait',
    directorNote: '【三层电影纵深分层构图！】用 foreground focus, deep perspective, layered composition, large foreground figures, tiny distant background figure：右侧/边缘用粗树干或墙柱做斜向前景遮挡，前景左下大比例展现女主捂嘴回头强忍不出声（hand over own mouth, looking back, embarrassed）与背后男方扶腰，右上角极远景放一个**极小的纯背影熟人/路人**（tiny figure, distant upper right background, seen from behind, facing away, back of head — 严禁露正脸抢主焦点！）。',
    baseTag: '1girl, 2boys, hetero, girl focus, standing sex, sex from behind, bent over, foreground focus, deep perspective, layered composition, large foreground figures, tiny distant background figure, outdoors, forest, diagonal tree trunk on right edge, bright daylight',
    baseNl: 'Layered deep perspective behind a large diagonal tree trunk on the right edge: in the close foreground on the left she bends forward pressing a hand over her own mouth in embarrassed silence as a man grips her hips from behind, while far away in the upper right background a tiny unaware figure walks past with his back completely turned.',
    chars: [
      '前景女主(左下大比例): girl, <固定外貌与半褪衣物>, bent over, hand over own mouth, looking back, heavy blush, teary embarrassed eyes, leaning against tree trunk, target#sex',
      '前景男(左后方): boy, <简洁外观>, head out of frame, standing behind girl on left, hands gripping another\'s hips, source#sex',
      '远景熟人(右上极小背影): boy, tiny figure, distant upper right background, seen from behind, facing away, back of head, walking away, unaware',
    ],
  },
  {
    id: 'D67_nsfw_armpit_sex',
    title: 'NSFW 腋交 / 单臂高举腋下夹持特写（正面略高角防穿模插肩）',
    priority: 10,
    anyMatchers: [/(?:腋交|夹在腋下|腋窝夹住|用腋下.{0,6}(?:夹|磨|摩擦|套弄)|举起手臂.{0,8}腋下)/],
    cooccurMatchers: [[/(?:腋下|腋窝)/, /(?:夹住|夹紧|摩擦|抽插|套弄|拉丝|肉棒)/]],
    size: 'portrait',
    directorNote: '腋交极易画成莫名穿模插进肩膀！必用 portrait, upper body, front view, slight high angle, armpit sex, left arm up, right hand under breasts, looking at viewer — 明确一臂高举贴耳夹紧、另一手托住胸下辅助夹持、正面清晰直视镜头带挑逗红晕，男方局部入画不抢屏！',
    baseTag: '1girl, 1boy, hetero, girl focus, armpit sex, upper body, front view, slight high angle, close-up, indoors, warm soft lighting, night',
    baseNl: 'Front-facing slightly high-angle upper body close-up: raising one arm up to press tightly around the male shaft nestled in her armpit while her other hand supports beneath her chest, she glances seductively straight at the viewer.',
    chars: [
      '女主: girl, <固定外貌与可见衣物>, upper body, left arm up, armpit sex, right hand under breasts, glossy skin, sweat, blush, seductive smirk, looking at viewer',
      '男局部: boy, head out of frame, penis nestled in another\'s armpit',
    ],
  },
  {
    id: 'D68_nsfw_behind_footjob_kiss',
    title: 'NSFW 背后环腿双足足交 + 侧头深吻四重复合（多槽 source#/target# 锁位）',
    priority: 10,
    anyMatchers: [
      /(?:从背后|坐在身后).{0,12}(?:双腿|双脚|玉足).{0,10}(?:伸到前面|缠住|夹住|足交)/,
      /(?:一边.{0,4}(?:深吻|舌吻|亲吻)|亲着).{0,12}(?:双脚|足交|脚夹|腿缠)/,
    ],
    cooccurMatchers: [
      [/(?:背后|身后|靠在背上)/, /(?:双脚|双足|足交|丝袜脚|腿锁)/, /(?:吻|舌吻|亲|捏乳头)/],
    ],
    size: 'portrait',
    directorNote: '高难四重接触（背后坐靠 + 腿锁 + 双足足交 + 侧头深吻）严禁泛泛描写！用 1boy, 1girl, hetero, sitting on bed 配严格成对原生词：女方居后 source#behind another, source#leg lock, source#two-footed footjob, mutual#french kiss, saliva swap（双腿从后绕向前方用双足对称夹持，同时侧头深吻拉丝）；男方居中前坐双臂撑床（arm support, target#two-footed footjob, target#leg lock, mutual#french kiss）！',
    baseTag: '1boy, 1girl, hetero, sitting on bed, two-footed footjob, french kiss, saliva swap, cowboy shot, front view, indoors, dim bedroom, warm pink ambient light, night',
    baseNl: 'Sitting closely behind the boy on the bed, the girl wraps her legs forward around him to press both stockinged soles together in a two-footed footjob while leaning her cheek beside his for a passionate french kiss.',
    chars: [
      '前坐男: boy, <简洁外观>, nude, sitting on bed, arm support, target#behind another, target#leg lock, target#two-footed footjob, mutual#french kiss, saliva swap',
      '后靠女: girl, <固定外貌与可见衣袜>, source#behind another, source#leg lock, source#two-footed footjob, source#hand on another\'s shoulder, mutual#french kiss, saliva swap, blush',
    ],
  },
  {
    id: 'D69_nsfw_nursing_handjob',
    title: 'NSFW 坐姿哺乳手交（一边吸乳一边单手手交 — 左右清晰分工）',
    priority: 10,
    anyMatchers: [
      /(?:哺乳手交|一边.{0,6}(?:吸奶|吮吸.{0,4}乳|吃奶).{0,10}(?:手交|撸|套弄|握住))/,
      /(?:一边.{0,6}(?:手交|撸动|套弄).{0,10}(?:吸乳|吸奶|含住.{0,4}乳头|吮吸.{0,4}胸))/,
    ],
    cooccurMatchers: [
      [/(?:吸乳|吮吸.{0,3}乳|含住.{0,3}乳头|吃奶)/, /(?:手交|撸动|套弄|握住.{0,4}肉棒)/],
    ],
    size: 'portrait',
    directorNote: '一边吸乳一边手交用原生黄金词 nursing handjob + 左右明确排布：portrait, cowboy shot, from above, straight-on；女方坐左半拉低领口露胸闭眼害羞、单手向下握持套弄（on left, nursing handjob, handjob, breast out），男方坐右脸红侧靠贴胸吮吸（on right, breast sucking, heavy blush）！',
    baseTag: '1girl, 1boy, hetero, girl focus, nursing handjob, breast sucking, handjob, sitting, cowboy shot, from above, straight-on, indoors, bedroom, warm candlelight, night',
    baseNl: 'From a slightly high front angle on the bed by warm candlelight, the girl sits on the left with her bodice pulled down blushing shyly as one hand performs a handjob while the flushed boy leans in on the right sucking her bare breast.',
    chars: [
      '女(坐左): girl, <固定外貌与半褪上衣>, sitting on left, breasts out, closed eyes, shy blush, source#handjob, target#breast sucking',
      '男(坐右): boy, <简洁外观>, sitting on right, leaning into her chest, intense full-face blush, source#breast sucking, target#handjob',
    ],
  },
  {
    id: 'D70_nsfw_closeup_covered_eyes_tongue',
    title: 'NSFW 极近正面广角遮眼横压 + 吐舌手势冲击特写',
    priority: 9,
    anyMatchers: [
      /(?:横在眼前|压在眼睛上|遮住双眼|挡住眼睛).{0,12}(?:肉棒|吐舌|中指|手势)/,
      /(?:吐着舌头|伸长舌头).{0,12}(?:竖中指|比中指|双手中指|比耶)/,
    ],
    cooccurMatchers: [
      [/(?:鱼眼|极近特写|大特写|满屏)/, /(?:遮眼|横压|吐舌|拉丝|竖中指)/],
    ],
    size: 'portrait',
    directorNote: '极强视觉冲击大特写：portrait, front view, extreme close-up, fisheye lens；男方仅极简 torso only, head out of frame 压在画框顶部边缘横向遮住女主双眼（covering eyes），下方完整放大女主吐舌泛红与左右对称高举的挑衅手势（如 double middle finger / peace sign）！',
    baseTag: '1girl, 1boy, hetero, girl focus, extreme close-up, front view, fisheye lens, tongue out, saliva, heavy blush, indoors, moody dark background',
    baseNl: 'Extreme front-facing fisheye close-up filling the frame: the male lower body spans horizontally across the very top edge covering her eyes while her lower face, long tongue glistening with fluids, flushed chest, and raised gesturing hands dominate the center.',
    chars: [
      '女主(满屏正面): girl, <固定外貌>, nude, extreme close-up, eyes covered across top edge, long tongue out, glistening saliva, flushed chest, raising hands symmetrically at sides, heavy blush',
      '男方(顶部横挡): boy, head out of frame, torso only, top edge across her eyes',
    ],
  },
  {
    id: 'D71_nsfw_shocked_gaze_foreground',
    title: 'NSFW 震惊凝视前景下身压迫构图（专治盯着空气发呆！）',
    priority: 9,
    anyMatchers: [
      /(?:瞪大眼睛|眼睛瞪圆|愣住了|呆住了|僵在原地|不知所措).{0,16}(?:勃起|帐篷|鼓起|巨物|肉棒|胯下|裤裆)/,
      /(?:目光|眼神|视线).{0,10}(?:对准|盯着|落在|移不开).{0,10}(?:勃起|隆起|巨物|肉棒|胯下)/,
    ],
    cooccurMatchers: [
      [/(?:愣住|僵住|震惊|瞪圆|捂嘴|吞咽口水|发愣)/, /(?:勃起|鼓囊囊|隆起|帐篷|巨大|肉棒|裤裆)/],
    ],
    size: 'portrait',
    directorNote: '【专治女主“震惊盯着空气发呆”的顽疾！】剧情写她跪着或俯身突然看见男方鼓起/勃起而震惊呆愣时，**必须在 shots[].visible 同时填入男方 ID，严禁画成 1girl, solo（否则前景会画出莫名柱子或空气！）**！用 portrait, 1girl, 1boy, girl focus, from side, upper body：女主居画面右侧惊慌脸红仰望（kneeling, closed mouth, wavy mouth, surprised, blush, looking up left），男方仅在画框左上极窄边缘露局部下身参照物（boy, lower body, head out of frame, left edge），不露男脸也不切全身！',
    baseTag: '1girl, 1boy, hetero, girl focus, from side, upper body, kneeling, indoors, quiet room, warm indoor lighting',
    baseNl: 'Seen from a close side angle inside the room, the flushed girl kneels on the right freezing with wide shocked eyes and a trembling wavy mouth as she stares up at the male lower body looming narrowly along the upper left edge.',
    chars: [
      '女主(居中偏右): girl, <固定外貌与可见衣物>, kneeling on right, looking up left, wide shocked eyes, wavy mouth, heavy blush, sweatdrop, frozen posture',
      '男前景(左上窄边): boy, head out of frame, lower body only, upper left foreground edge, standing close',
    ],
  },
  {
    id: 'D72_nsfw_kneeling_side_hairgrab_kiss',
    title: 'NSFW 侧面跪姿揪发仰头深吻 + 单手托胸 + 垂臂沉醉',
    priority: 10,
    anyMatchers: [
      /(?:抓着|揪住|扯着|扣住).{0,6}(?:后脑|头发|发束).{0,10}(?:仰起头|霸道深吻|强吻|吻住).{0,12}(?:揉胸|托住胸|无力|瘫软|垂下|迷离|失神)/,
    ],
    cooccurMatchers: [
      [/(?:跪坐|跪在地上|跪着)/, /(?:揪发|抓头发|扣后脑|霸道深吻|强吻|深吻)/, /(?:托胸|揉胸|垂臂|迷离|沉醉|失神|瘫软)/],
    ],
    size: 'portrait',
    directorNote: '高辨识度侧面全身跪姿复合（适配深情迷离/沉醉软倒戏）：portrait, full body / cowboy shot, from side；男方跪右 faceless male 严格 2 手记账（一手扣后脑抓发仰起她下颌深吻、一手单手从侧托揉乳房），女主跪左双臂放松自然垂落身侧（arms resting loosely at sides）、抬头微睁迷离双眼，轮廓极其清晰！',
    baseTag: '1girl, 1boy, hetero, girl focus, kneeling, kiss, hair grab, breast grab, from side, cowboy shot, dim atmospheric background, soft muted light',
    baseNl: 'Seen in crisp side profile as both kneel facing each other, the faceless man on the right grips the back of her hair to tilt her face up into a deep kiss while cupping her bare breast with his other hand as her arms rest loosely at her sides.',
    chars: [
      '女主(跪左): girl, <固定外貌与半褪衣物>, kneeling on left, head tilted up, dreamy half-closed eyes, arms resting loosely at sides, mutual#kiss, target#breast grab',
      '男方(跪右): boy, faceless male, nude, kneeling on right, one hand gripping back of her hair, other hand cupping her breast, source#breast grab, mutual#kiss',
    ],
  },
  {
    id: 'D73_nsfw_double_paizuri_head_sandwich',
    title: 'NSFW 双女对称夹头 / 洗面奶高俯视（Symmetrical Docking）',
    priority: 10,
    anyMatchers: [
      /(?:洗面奶|埋进.{0,4}(?:胸里|双乳|胸口)|左右夹住.{0,4}(?:头|脸)|两对.{0,4}(?:巨乳|胸|柔软).{0,6}夹)/,
    ],
    cooccurMatchers: [
      [/(?:两个女孩|两女|一左一右|左右两侧)/, /(?:夹住.{0,4}(?:头|脸)|埋在胸口|挤在一起|挤压|洗面奶)/],
    ],
    size: 'portrait',
    directorNote: '【双女对称夹头黑科技原生词！】模型自己几乎想不到用 mutual#symmetrical docking！必用 2girls, 1boy, from above, upper body，两女一左一右发色/衣色强烈对比贴胸对挤（双方配 mutual#symmetrical docking），男主居中只露一撮发顶与通红鼻尖（head between breasts, faceless, embarrassed），90% 画面留给两女截然不同的羞愤/得意表情！',
    baseTag: '2girls, 1boy, from above, upper body, head between breasts, symmetrical docking, indoors, bedroom, bed, warm indoor light',
    baseNl: 'Viewed from slightly above on the bed, two girls with contrasting hair press their chests symmetrically together from the left and right sides sandwiching the flustered boy\'s face tightly between them.',
    chars: [
      '左女: girl, <固定外貌A>, on left, large breasts, mutual#symmetrical docking, embarrassed blush, flustered open mouth',
      '居中男(仅露发顶): boy, centered, head between breasts, faceless, intense blush, squeezed between both girls',
      '右女: girl, <固定外貌B与强对比发色>, on right, large breasts, mutual#symmetrical docking, teasing smirk, blush',
    ],
  },
  {
    id: 'D74_nsfw_door_peek_spotted_shock',
    title: 'NSFW 门缝偷窥现场撞破：反拉双腕突然抬头惊愕直视镜头',
    priority: 10,
    anyMatchers: [
      /(?:门缝|门口).{0,14}(?:对上视线|发现有人|被撞破|惊恐抬头|惊愕抬头|瞪大眼睛看过来|发现了我)/,
      /(?:撞破|撞见).{0,12}(?:反拉双腕|后入|床上).{0,10}(?:惊恐|惊愕|瞪圆|看过来)/,
    ],
    cooccurMatchers: [
      [/(?:门缝|半掩的门|门框)/, /(?:后入|趴在床上|反拉双腕|事后)/, /(?:发现了|对上眼神|惊恐|惊愕|瞪大眼|直视)/],
    ],
    size: 'portrait',
    directorNote: '与 D51（无察觉偷窥）互补的**现场撞破反转机位**！暗门框前景遮挡（cracked door foreground, dark door frame edge），室内前斜角（front three-quarter view）拍女主趴床翘臀、双腕被背后男方反拉，**突然抬头惊愕直视门缝镜头（wide startled eyes, looking straight at viewer）**；Base.nl 须写明 noticing the observer peeking through the doorway crack 以保留她的惊愕直视目光！',
    baseTag: '1girl, 1boy, hetero, girl focus, doorway, cracked door foreground, front three-quarter view, doggystyle, after sex, cumdrip, indoors, dark hallway foreground, warm dim bedroom inside, night',
    baseNl: 'Observed through a narrow doorway crack framed by the dark door edge, the disheveled girl kneeling on the bed with her arms held back by the faceless man behind her suddenly lifts her head noticing the observer peeking through the doorway crack with wide startled eyes.',
    chars: [
      '床上女主(惊愕直视): girl, <固定外貌与凌乱衣物>, kneeling on bed, torso collapsed low, hips raised, arms held back behind waist, cumdrip, heavy blush, wide startled eyes, startled open mouth, looking straight at viewer',
      '背后男(床尾无脸): boy, head out of frame, faceless male, kneeling directly behind her holding both of her wrists behind her back',
    ],
  },
  {
    id: 'D75_nsfw_yuri_piledriver_cunnilingus',
    title: 'NSFW 纯百合高难体位：倒架双腿（Piledriver）与正面开腿舔阴',
    priority: 10,
    anyMatchers: [
      /(?:倒立|倒架|高高架起双腿|双腿架在肩上).{0,12}(?:舔阴|舔弄|花穴|百合|女女)/,
      /(?:两个女孩|两女|她埋在她的腿间).{0,12}(?:舔阴|舔花穴|分开双腿)/,
    ],
    cooccurMatchers: [
      [/(?:百合|两女|女女|她舔着她)/, /(?:双腿架起|打桩机|高举双腿|舔阴|腿间)/],
    ],
    size: 'landscape',
    directorNote: '纯百合高难床戏（2girls, yuri, cunnilingus）：用 landscape 清晰展开两人身体与强发色对比！受方女仰躺把双腿高高架起或倒压（piledriver / spread legs, lying on back），施方女居一侧清晰俯身舔阴（cunnilingus, tongue out），保证双方表情与身体轮廓完整不遮挡！',
    baseTag: '2girls, yuri, cunnilingus, piledriver, spread legs, on bed, sweat, indoors, luxury hotel room, warm evening window light',
    baseNl: 'On a hotel bed in warm evening light, the girl lying back on the right raises her legs high over the shoulders of the girl on the left, who leans closely in performing oral sex with both faces clearly visible.',
    chars: [
      '施方女(左): girl, <固定外貌A>, nude, sweat, leaning in on left, tongue out, source#cunnilingus, hands gripping another\'s thighs, blush',
      '受方女(右): girl, <固定外貌B与强对比发色>, nude, sweat, lying on back on right, piledriver, legs raised high, pussy juice, blush, parted lips, target#cunnilingus',
    ],
  },
  {
    id: 'D76_nsfw_pov_restrained_choke_sex',
    title: 'NSFW 第一人称高俯视过顶拷腕 + 前景伸臂扣颈交合 POV',
    priority: 10,
    anyMatchers: [
      /(?:铐在头顶|手铐举过头顶|拷住双手|轻缚双腕).{0,14}(?:扣住.{0,4}脖|掐住脖子|掐着脖颈|扼住喉咙|交合|顶入)/,
      /(?:一边.{0,4}(?:扣住.{0,4}脖|掐住脖子|掐脖|扼喉).{0,10}(?:进入|顶撞|操|抽插))/,
    ],
    cooccurMatchers: [
      [/(?:手铐|轻缚双腕|铐住|拘束|绑住双手)/, /(?:扣住.{0,4}脖|掐脖|掐住脖子|扼住喉咙|呼吸急促)/, /(?:交合|进入|开腿|顶撞)/],
    ],
    size: 'portrait',
    directorNote: '强掌控感第一人称 POV：portrait, pov, pov hands, pov crotch, cowboy shot, handcuffs, arms raised above head, hand on another\'s neck, sex！女主双手被手铐举过头顶、双腿展开、含泪泛红微张唇轻喘，前景男臂从画框右下边缘直伸扣住她纤细脖颈，底缘窄锚定，无需露男脸即具极致戏剧张力！',
    baseTag: '1girl, 1boy, hetero, girl focus, pov, pov hands, pov crotch, cowboy shot, handcuffs, arms raised above head, hand on another\'s neck, sex, vaginal, indoors, dim bedroom, dramatic warm top light',
    baseNl: 'Intense first-person perspective: her cuffed wrists are raised high above her head while her legs spread wide during passionate sex and a bare male arm extends diagonally from the lower right edge gripping firmly around her slender neck.',
    chars: [
      '女主(居中): girl, <固定外貌>, nude, sweat, handcuffs, wrists raised above head, spread legs, heavy blush, teary eyes, parted lips, heavy breathing, trembling, target#sex',
      '男前景(边缘伸臂): boy, head out of frame, pov hands, pov crotch, bare male forearm entering from lower right gripping her slender neck, penis at bottom edge, source#sex',
    ],
  },
  {
    id: 'D77_nsfw_3girls_human_stacking',
    title: 'NSFW 三女叠罗汉 / 叠叠乐背身回眸展示（Human Stacking）',
    priority: 10,
    anyMatchers: [/(?:叠罗汉|叠叠乐|叠在一起|层层叠叠|三女.{0,6}叠|趴在.{0,4}背上.{0,8}叠)/],
    cooccurMatchers: [[/(?:三个女孩|三女|姐妹们|她们三个)/, /(?:叠|趴在背上|翘臀|一起展示|一排)/]],
    size: 'portrait',
    directorNote: '逆天 3 女垂直叠罗汉展示必须使用原生黄金词 human stacking, girl sandwich, stacking, from behind, spread legs, presenting, ass focus, looking back！三名女角发色鲜明区分，从下到上层层趴叠，左侧三张精致脸庞纵向错落回眸看镜头，右侧三层翘臀垂直排开，零糊脸零融肢！',
    baseTag: '3girls, human stacking, girl sandwich, stacking, lying, from behind, spread legs, presenting, ass focus, looking back, on bed, indoors, bright cozy bedroom, warm daylight',
    baseNl: 'Stacked vertically one atop another on the bed in warm daylight, three nude girls with distinct hair colors form a tidy human stack presenting from behind on the right while all three turn their faces back toward the viewer on the left.',
    chars: [
      '上层女: girl, <固定外貌A>, nude, lying on top of stack, from behind, spread legs, looking back at viewer, soft blush',
      '中层女: girl, <固定外貌B>, nude, lying in middle of stack, from behind, spread legs, looking back at viewer, shy blush',
      '底层女: girl, <固定外貌C>, nude, lying at bottom of stack on bed, from behind, spread legs, looking back at viewer, gentle blush',
    ],
  },
  {
    id: 'D78_nsfw_coop_fellatio_symmetrical',
    title: 'NSFW 双女面对面对称合口 + 双手比心特写（Cooperative Fellatio）',
    priority: 10,
    anyMatchers: [
      /(?:左右一起|一左一右|面对面|对称).{0,10}(?:舔|含|口交|夹着舔|共同侍奉)/,
      /(?:共同口交|双女口交|一起舔.{0,4}肉棒|比心.{0,6}舔)/,
    ],
    cooccurMatchers: [
      [/(?:两女|两个女孩|左右两侧|一左一右)/, /(?:舔|口交|龟头|肉棒|唾液|拉丝)/],
    ],
    size: 'portrait',
    directorNote: '【双女对称合口封神模板！】必用 portrait, close-up, upper body, from side, symmetrical composition, cooperative fellatio, two girls facing each other, penis in center（禁写 double oral！）；左右两女强对比发色对称侧脸靠拢吐舌同时舔吻中央、拉丝晶莹，若剧情写甜美互动可加 hands forming heart shape 在下方共同比心！',
    baseTag: '2girls, 1boy, cooperative fellatio, two girls facing each other, penis in center, symmetrical composition, close-up, upper body, from side, indoors, luxurious room, warm golden bokeh lighting, night',
    baseNl: 'Symmetrical intimate close-up in warm golden bokeh light: two girls face each other from the left and right edges leaning in side by side to lick and kiss the center shaft together with glistening saliva trails while their hands meet neatly below.',
    chars: [
      '左女(左侧脸): girl, <固定外貌A>, on left, profile facing right, tongue out, licking penis, saliva trail, half-closed eyes, blush, holding penis gently',
      '右女(右侧脸): girl, <固定外貌B与强对比发色>, on right, profile facing left, tongue out, licking tip, saliva trail, half-closed eyes, blush, holding penis gently',
      '男局部(居中): boy, head out of frame, penis in center',
    ],
  },
  {
    id: 'D79_nsfw_cheek_poke_closeup',
    title: 'NSFW 脸颊轻抵/拍打特写（Cheek Poke — 微微凹陷压迫感，禁残影）',
    priority: 10,
    anyMatchers: [
      /(?:拍打|轻拍|蹭着|戳着|抵在|顶在).{0,6}(?:脸颊|脸蛋|腮帮|侧脸).{0,10}(?:肉棒|巨物|炙热|硬挺)/,
      /(?:用肉棒|拿肉棒).{0,6}(?:拍|蹭|戳|顶).{0,6}(?:脸|脸颊|嘴边)/,
    ],
    cooccurMatchers: [
      [/(?:脸颊|脸蛋|侧脸|闭眼偏头)/, /(?:拍打|轻戳|蹭|抵住|凹陷)/, /(?:肉棒|炙热|硬挺)/],
    ],
    size: 'portrait',
    directorNote: '脸颊轻抵/蹭脸特写严禁写 motion lines！用 portrait, upper body, from side, girl focus, penis poking another\'s cheek, cheek dent, closed eyes, frowning, head tilted — 女主双臂举起或偏头紧闭双眼羞恼皱眉，男方极简 head out of frame 从侧缘伸手握持抵在脸颊产生清晰微微凹陷！',
    baseTag: '1girl, 1boy, hetero, girl focus, upper body, close-up, from side, penis poking another\'s cheek, indoors, soft bright lighting',
    baseNl: 'Close-up upper body shot from a slight side angle: the blushing girl tilts her head away squeezing her eyes tightly shut with a flustered frown as a male hand enters from the right edge pressing the tip gently against her cheek.',
    chars: [
      '女主: girl, <固定外貌与可见衣物>, kneeling, arms up, head tilted away, closed eyes, frowning, heavy blush, sweatdrop, closed mouth, cheek indented slightly',
      '男手(右侧边缘): boy, head out of frame, hand entering from right edge holding own penis poking another\'s cheek',
    ],
  },
  {
    id: 'D80_nsfw_crowd_surrounded_train',
    title: 'NSFW 电车/密闭场所多人环绕贴近（无脸侧影环绕锁死女主唯一颜值焦点）',
    priority: 10,
    anyMatchers: [
      /(?:电车|地铁|车厢|公交车).{0,14}(?:围住|包围|挤满|大胆贴近|上下其手|痴汉|轮番)/,
      /(?:一群男人|几个男人|好几个男人|众人围住).{0,12}(?:揉|吸乳|摸|包围|贴近)/,
    ],
    cooccurMatchers: [
      [/(?:车厢|电车|地铁|拥挤|包围|围拢)/, /(?:大胆贴近|无脸男|吸乳|揉胸|痴汉|捂嘴)/],
    ],
    size: 'portrait',
    directorNote: '【多人环绕绝不抢戏防崩铁律！】严禁把周围男伴拆成 4~5 个独立角色槽（必导致全图五官崩塌）！用 1girl, multiple boys, girl focus, train interior, surrounded, faceless male — 只保留 1 个完整女主主槽居画面中上核心清晰露迷离正脸，周围所有环绕身影全部合为无脸/低头侧影环境约束（crowded faceless figures surrounding her），100% 算力锁死女主颜值与表情！',
    baseTag: '1girl, multiple boys, girl focus, train interior, surrounded, faceless male, breast sucking, grabbing another\'s breasts, cowboy shot, indoors, bright commuter train lighting',
    baseNl: 'Inside a crowded commuter train, the flushed girl stands closely surrounded by faceless male silhouettes pressing in from all sides with hands caressing her open top while her dazed blushing face stays cleanly framed at the top center.',
    chars: [
      '居中女主(唯一完整主槽): girl, <固定外貌与半褪上衣>, surrounded closely, clothes pulled open, breasts out, heavy blush, half-closed dreamy eyes, parted lips, trembling',
    ],
  },
  {
    id: 'D81_nsfw_xray_internal_creampie',
    title: 'NSFW 透视内射 / 宫口灌满表现（X-Ray Creampie — 仅明确写透视/断面触发）',
    priority: 9,
    anyMatchers: [
      /(?:透视内射|透视视角|断面图|体内透视|子宫断面|透视.{0,6}(?:内射|中出|子宫|宫口))/,
    ],
    cooccurMatchers: [
      [/(?:透视|断面|体内视角)/, /(?:内射|中出|精液|白浊)/, /(?:子宫|宫口|灌满|溢出)/],
    ],
    size: 'portrait',
    directorNote: '仅当小说明确强调「透视/断面/体内视角」时，启用原生高命中标签 x-ray, cross-section, internal cumshot, creampie, cum overflow，配合正面骑乘或仰躺俯拍（from above, cowboy shot），清晰呈现外部体位曲线与内部透视灌满状态！',
    baseTag: '1girl, 1boy, hetero, girl focus, sex, vaginal, cowgirl position, x-ray, creampie, internal cumshot, cum overflow, from above, indoors, dim bedroom, warm bedside light, night',
    baseNl: 'From a slightly elevated front perspective on the bed, she sits astride in flushed ecstasy with an anatomical x-ray overlay on her lower abdomen showing internal creampie and white fluid overflowing below.',
    chars: [
      '女主: girl, <固定外貌>, nude, cowgirl position, x-ray, creampie, cum overflow, sweat, heavy blush, ecstatic expression, target#sex',
      '男方: boy, <简洁外观>, lying on back underneath, penis, source#sex',
    ],
  },
  {
    id: 'D82_nsfw_ribbon_suspension_bondage',
    title: 'NSFW 裸体红丝带礼盒缠绕 / 艺术绳艺悬吊（Naked Ribbon & Suspension）',
    priority: 10,
    anyMatchers: [
      /(?:丝带捆|红丝带.{0,6}(?:绑|缠|捆)|礼物绑|裸体丝带|吊缚|悬吊|吊在天花板|凌空吊起|绳艺)/,
    ],
    cooccurMatchers: [
      [/(?:红丝带|丝带|麻绳|粗绳)/, /(?:缠绕全身|捆绑|吊起|悬空|打结|礼物)/],
    ],
    size: 'portrait',
    directorNote: '丝带缠身/艺术悬吊使用原生精准词 naked ribbon, red ribbon / rope, bondage, suspension, tied up, hanging from ceiling，配合虚化温馨室内背景（blurred background）突出贴肤丝带光泽与凌空曲线！',
    baseTag: '1girl, solo, nude, naked ribbon, red ribbon, bondage, suspension, tied up, hanging from ceiling, cowboy shot, indoors, warm room, blurred background, soft ambient light',
    baseNl: 'Suspended gracefully in warm indoor lighting against a softly blurred room background, her nude body is wrapped neatly like a gift in glossy red silk ribbons with her legs drawn up and flushed expression visible above.',
    chars: [
      '女主: girl, <固定外貌>, nude, naked ribbon, red ribbon wrapped around torso and thighs, bondage, suspension, legs drawn up, heavy blush, parted lips, looking at viewer',
    ],
  },
  {
    id: 'D83_solo_standing_split_pose',
    title: '单腿站立一字马高举腿展示（Standing Split — 锁死扶腿手防第三条腿）',
    priority: 9,
    anyMatchers: [
      /(?:站立一字马|站着一字马|单腿站立.{0,8}(?:抬腿|举腿|劈叉)|把腿抬到头顶|抬腿贴墙|高抬腿一字马)/,
    ],
    cooccurMatchers: [
      [/(?:一字马|劈叉|高抬腿|单腿站立)/, /(?:直立|贴墙|举过头顶|单手扶腿|柔韧|丝袜)/],
    ],
    size: 'portrait',
    directorNote: '站立一字马高举腿极易画成断腿或长出第 3 条腿！必用原生黄金组合 1girl, solo, front view, standing split, standing on one leg, one leg straight up, one hand on leg — 写死一手稳稳扶住竖直高举的小腿/脚踝、另一手比姿势或轻扶墙面，清晰锚定双腿与双手数量！',
    baseTag: '1girl, solo, front view, standing split, standing on one leg, one leg straight up, cowboy shot, indoors, bright sunlit window, natural light',
    baseNl: 'Standing cleanly on one leg in bright natural window light, she raises her other leg straight up vertically into a crisp standing split steadying the raised calf with one hand while smiling playfully toward the viewer.',
    chars: [
      '女主: girl, <固定外貌与可见衣物>, standing split, standing on one leg, one leg straight up, one hand gripping raised leg, other hand gesturing near face, confident teasing smile, blush, looking at viewer',
    ],
  },
  {
    id: 'D84_nsfw_coop_paizuri_pov',
    title: 'NSFW 双女协作乳交 POV（Cooperative Paizuri — 双女并肩挤压直视镜头）',
    priority: 10,
    anyMatchers: [
      /(?:共同乳交|双女乳交|一起乳交|左右夹着.{0,6}(?:乳交|肉棒)|两对.{0,4}(?:胸|大奶|巨乳).{0,6}(?:夹住|乳交|磨))/,
    ],
    cooccurMatchers: [
      [/(?:两女|两个女孩|一左一右|并肩)/, /(?:乳交|胸夹|夹住肉棒|一起夹)/],
    ],
    size: 'portrait',
    directorNote: '双女协作乳交必用原生黄金词 2girls, 1boy, ffm threesome, cooperative paizuri, pov, upper body, looking at viewer！两女强对比发色与服装并肩紧贴，各自单手从外侧向内托挤乳房共同夹持中央，双双清晰正脸带笑直视镜头，男方仅居中局部不抢画幅！',
    baseTag: '2girls, 1boy, ffm threesome, cooperative paizuri, pov, upper body, front view, looking at viewer, indoors, hotel room, warm indoor lighting',
    baseNl: 'First-person view in a warmly lit hotel room: two girls with contrasting outfits sit shoulder to shoulder pressing their bare breasts inward together around the center shaft while both smile directly at the viewer.',
    chars: [
      '左女: girl, <固定外貌A与敞开上衣>, on left, leaning close, hand pressing breast inward, cooperative paizuri, blush, gentle smile, looking at viewer',
      '右女: girl, <固定外貌B与强对比发色>, on right, leaning close, hand pressing breast inward, cooperative paizuri, blush, cheerful smile, looking at viewer',
      '男局部(居中): boy, head out of frame, pov crotch, penis centered between both girls',
    ],
  },
  {
    id: 'D85_nsfw_under_table_oral',
    title: 'NSFW 桌下隐蔽口侍高俯视近景（Under Table Deepthroat）',
    priority: 10,
    anyMatchers: [
      /(?:钻到|钻进|藏在|躲在|跪在).{0,6}(?:桌子下|桌底下|桌下|办公桌下|餐桌下|讲台下).{0,12}(?:口交|含住|吞吐|深喉|舔|侍奉)/,
    ],
    cooccurMatchers: [
      [/(?:桌下|桌底下|桌子底下|办公桌下|餐桌下)/, /(?:口交|深喉|含住|舔|跪着|抬头看)/],
    ],
    size: 'portrait',
    directorNote: '桌下隐蔽口侍用 portrait, from above, upper body, close-up, under table, fellatio, deepthroat, looking up at viewer（严禁加 motion lines！）；桌板阴影压在画面上沿，女主近景仰头含住、眼神迷离或带爱心瞳直视上方，男方仅右侧/底侧西装裤腿与坐姿局部入画！',
    baseTag: '1girl, 1boy, hetero, girl focus, under table, from above, upper body, close-up, fellatio, deepthroat, indoors, dim shaded space beneath desk, warm ambient light',
    baseNl: 'Viewed from above in the shadowed space beneath the desk, she kneels closely between his parted legs performing deep oral sex while glancing straight up with flushed cheeks and devoted eyes.',
    chars: [
      '女主(近景仰望): girl, <固定外貌与可见衣物>, kneeling under table, upper body close-up, source#fellatio, deepthroat, saliva, heavy blush, looking up at viewer',
      '男坐姿局部: boy, head out of frame, sitting, spread legs, pants unzipped, target#fellatio',
    ],
  },
  {
    id: 'D86_solo_yoga_stretch_flexible',
    title: '健身房/瑜伽垫高难柔韧拉伸（Pigeon Pose / 压腿一字马防断腰多腿）',
    priority: 8,
    anyMatchers: [
      /(?:瑜伽垫|做瑜伽|压腿|拉伸|韧带拉伸|鸽子式|热身拉伸|健身房.{0,8}(?:劈叉|拉伸|出汗))/,
    ],
    cooccurMatchers: [
      [/(?:瑜伽|健身房|运动内衣|瑜伽裤)/, /(?:拉伸|压腿|柔韧|一字马|出汗|举起双臂)/],
    ],
    size: 'portrait',
    directorNote: '瑜伽垫柔韧拉伸极易画错腿数或扭断腰！必用原生动作词 1girl, solo, gym, yoga mat, stretching, pigeon pose, flexible, arms up, sweat（严禁加 motion lines 与拟声文字！）；明确一腿前屈一腿向后伸直贴紧瑜伽垫、双臂上举伸展、微汗红晕展现柔韧线条！',
    baseTag: '1girl, solo, front view, cowboy shot, gym, yoga mat, stretching, pigeon pose, flexible, sweat, indoors, bright gym lighting',
    baseNl: 'On a blue yoga mat inside a sunlit gym, she holds a deep flexible pigeon pose stretch with both arms raised straight overhead, light sweat glistening on her midriff and flushed cheeks.',
    chars: [
      '女主: girl, <固定外貌与运动服>, on yoga mat, stretching, pigeon pose, flexible, arms raised up, midriff, sweat, blush, slightly parted lips, looking at viewer',
    ],
  },
  {
    id: 'D87_nsfw_standing_leg_lift_outdoor',
    title: 'NSFW 站立高抬单腿交合 & 户外球场双女无脸男 3P 构图',
    priority: 10,
    anyMatchers: [
      /(?:抬起她一条腿|托起.{0,4}单腿|单腿高举.{0,8}(?:站着|进入|交合)|站立.{0,6}抬腿.{0,6}(?:进入|插|操))/,
      /(?:网球场|操场|运动场|球网旁).{0,14}(?:两女|双女|裙底|抬腿|无下装|扶腰)/,
    ],
    cooccurMatchers: [
      [/(?:站着|站立)/, /(?:抬起.{0,3}腿|托起.{0,3}腿|单腿高举)/, /(?:进入|交合|顶入|抽插)/],
    ],
    size: 'portrait',
    directorNote: '① **站立高抬单腿交合**：portrait, cowboy shot, front three-quarter view, standing sex, leg lift, holding another\'s leg — 男方站在画面一侧边缘（faceless male, head out of frame）用双手稳稳高托起女主一条腿呈大角度展开，女主单腿着地紧靠身旁支撑或同伴，清晰完整交代站立交合与羞赧正脸；② 户外球场双女 1 男 3P 时，另一女伴站于左后侧羞怯挽臂/观望，男方压至最右窄边绝不抢屏！',
    baseTag: '1girl, 1boy, hetero, girl focus, standing sex, leg lift, holding another\'s leg, cowboy shot, front three-quarter view, outdoors, sunlit tennis court, fence, blue sky, daylight',
    baseNl: 'On a sunlit outdoor tennis court, the faceless man standing at the right edge lifts one of her legs high with both hands during standing sex while she balances on her other foot blushing deeply in embarrassment.',
    chars: [
      '女主(居中): girl, <固定外貌与运动上衣>, standing on one leg, other leg lifted high, bottomless, heavy full-face blush, embarrassed open mouth, leaning slightly left, target#sex',
      '男方(最右边缘): boy, faceless male, head out of frame, standing at right edge, holding her raised leg high with both hands, source#sex',
    ],
  },
  {
    id: 'D88_nsfw_shibari_bondage_sex',
    title: 'NSFW 红绳艺束缚高难四态（单腿悬吊侧后入 / 蛙式缚侧入与POV / 靠墙虾式缚 / 十字悬吊）',
    priority: 10,
    anyMatchers: [
      /(?:红绳|麻绳|绳艺|龟甲缚|股绳|蛙式缚|虾式缚|十字悬吊|十字架绑|单腿悬吊|悬吊.{0,6}(?:后入|进入|交合))/,
      /(?:绑住双腿|腿被绑起|双腕反绑|腿折起绑).{0,10}(?:红绳|绳子|后入|进入|悬吊|靠墙)/,
    ],
    cooccurMatchers: [
      [/(?:红绳|绳艺|绳索|吊缚|悬吊)/, /(?:绑|捆|缚|胸缚|股绳)/, /(?:后入|进入|交合|靠墙|分开双腿)/],
    ],
    size: 'landscape',
    directorNote: '【四大实图验证 NAI 4.5 绳艺束缚冠军配方】① **悬吊单腿高抬侧后入**：landscape, cowboy shot, from side — 女角 standing on one leg, arabesque (pose), leg behind head, arched back, arms behind back, suspension, shibari, bondage, breast bondage, crotch rope, bound legs, red rope；男角必写 boy, standing, sex, sex from behind, faceless male, nude, penis；② **蛙式缚侧入 / POV 俯视插入**：女角 lying on back, frogtie, legs folded, bound legs, spread legs, shibari, bondage, breast bondage, crotch rope, red rope, deep penetration；男角写 boy, standing, sex, sex from behind, faceless male, nude, penis（俯视加 pov）；③ **独处靠墙虾式缚**：portrait, cowboy shot, sitting, against wall, legs up, shrimp tie, contortion, frogtie, indian style, bound arms, bound torso, bound ankles, red rope；④ **十字悬吊**：landscape, full body, crucifixion, hanging, arms up, bound wrists, bound ankles, sitting split, wide spread legs, shibari, red rope, against wall。',
    baseTag: '1girl, 1boy, hetero, girl focus, cowboy shot, from side, sex, sex from behind, shibari, bondage, red rope, suspension, indoors, dimly lit bedroom, warm ambient light',
    baseNl: 'Seen from a side cowboy shot in a dimly lit room, the bound woman arches forward with one leg suspended high by red ropes while the standing faceless man behind her anchors the intimate pose.',
    chars: [
      '女(受缚悬吊): girl, <固定外貌与可见衣饰>, standing on one leg, arabesque (pose), leg behind head, arched back, leaning forward, arms behind back, suspension, shibari, bondage, breast bondage, crotch rope, bound legs, red rope, blush, sweat, parted lips, target#sex',
      '男(右侧站立): boy, standing, sex, sex from behind, faceless male, head out of frame, nude, penis, source#sex',
    ],
  },
  {
    id: 'D89_nsfw_sixtynine_clean',
    title: 'NSFW 69 式互口侧面分层构图（男下女上反向叠层防头腿错位扭曲）',
    priority: 10,
    anyMatchers: [
      /(?:69式|六九式|69姿势|六九姿势|互相口交|相互口交|彼此口交|互舔私处|同时舔弄彼此)/i,
      /(?:倒趴在他身上|反跨在他头上|头朝他胯下).{0,10}(?:舔|含|口交|吸吮)/,
    ],
    cooccurMatchers: [
      [/(?:含住|舔弄|口交)/, /(?:同时|彼此|互相)/, /(?:埋在.{0,4}腿间|舔.{0,4}花穴|舔阴|阴蒂)/],
    ],
    size: 'landscape',
    directorNote: 'NAI 4.5 画 69 式极易把双人头肩与四条腿拧成一团！破解秘诀：必须用 landscape, from side, medium shot, 69, mutual#69 明确上下反向叠层——男方仰躺在下层（lying on back, head on right, nude, penis），女方反向俯卧在上层（girl on top, head on left near groin, knees straddling his head），严禁用正面或俯拍堆叠！',
    baseTag: '1girl, 1boy, hetero, girl focus, 69, fellatio, cunnilingus, medium shot, from side, indoors, bedroom, bed, rumpled white bedsheets, warm dim bedside lamp, night',
    baseNl: 'Seen cleanly from a side medium view on the bed at night, the nude man lies on his back underneath with his head to the right while the nude woman kneels reversed on top facing left in a 69 position.',
    chars: [
      '女(上层反向): girl, <固定外貌>, nude, girl on top, reversed on top, head toward left, knees beside his head, blush, sweat, mutual#69',
      '男(下层仰躺): boy, <简洁外观>, faceless male, nude, lying on back, head on right, penis, hands on another\'s thighs, mutual#69',
    ],
  },
  {
    id: 'D90_nsfw_suspended_congress_side',
    title: 'NSFW 侧面火车便当 / 站立托臀抱起交合（from side 侧面展示防男主光背挡屏）',
    priority: 10,
    anyMatchers: [
      /(?:火车便当|悬空抱起|抱起做爱|抱起交合|站立托臀|托起臀部.{0,6}(?:进入|插入|交合|顶入))/,
      /(?:双腿缠.{0,4}腰|挂在.{0,4}腰上|盘在.{0,4}腰).{0,10}(?:站立|抱起|托起|进入|插入|交合|顶入)/,
    ],
    cooccurMatchers: [
      [/(?:抱起|托起|托住臀|举起)/, /(?:双腿缠|盘在腰|挂在腰|揽住脖|勾住脖)/, /(?:站立|进入|插入|顶入|交合|做爱)/],
      [/(?:双腿下面|胳膊伸到.{0,6}腿|站了起来)/, /(?:抱起|悬空)/, /(?:进入|插入|顶入|交合|做爱|操)/],
    ],
    size: 'portrait',
    directorNote: '站立抱起/火车便当严禁从男主正后方取景（男主宽背会挡掉 60% 画面且遮住女主！）。黄金侧面配方：portrait + cowboy shot + from side + suspended congress, carry sex, standing sex——男主退居画面右侧侧面无脸（faceless male, standing, holding girl, hands on ass, nude, penis），女主居画面左侧清晰露出侧脸、双臂勾颈与双腿盘腰（lifted up, legs wrapped around waist, arms around neck）；若穿着裤装必写 shorts pulled down / pants down, no panties（裙装写 lifted dress / lifted skirt, no panties），绝不隔着完好短裤画插入！',
    baseTag: '1girl, 1boy, hetero, girl focus, cowboy shot, from side, suspended congress, carry sex, standing sex, sex, vaginal, penetration, penis, indoors, warm ambient lighting',
    baseNl: 'Seen from a side cowboy shot, the standing faceless man on the right lifts her with both hands under her thighs while she wraps her arms around his neck and legs around his waist.',
    chars: [
      '女主(左侧被抱起): girl, <固定外貌与可见上衣>, lifted up, legs wrapped around waist, arms around neck, shorts pulled down, no panties, blush, sweat, heavy breathing, open mouth, target#sex',
      '男主(右侧侧面托臀): boy, faceless male, standing, holding girl, hands on ass, nude, penis, source#sex',
    ],
  },
  {
    id: 'D91_nsfw_partially_underwater_handjob',
    title: 'NSFW 半水下双视角 / 泳池水下背身绕前手交（partially underwater shot + caustics + cowboy shot）',
    priority: 10,
    anyMatchers: [
      /(?:半水下|水下视角|水面上下|水下.{0,8}(?:手交|撸动|套弄|握住|爱抚|交合|进入))/,
      /(?:泳池|游泳池|池水|海水|水里|水中).{0,10}(?:手交|撸动|套弄|伸进水下|水下握住|绕到身后.{0,6}水下)/,
    ],
    cooccurMatchers: [
      [/(?:泳池|游泳池|温泉池|海水|水面|水里|水下)/, /(?:手交|撸动|套弄|伸入水下|水下握|水面下)/],
      [/(?:泳池|游泳|池水|温泉池)/, /(?:水下|水面下|水里).{0,10}(?:摸|抓|握|撸|套弄|摩擦|手交|游过来)/],
    ],
    size: 'portrait',
    directorNote: 'NAI 4.5 画半水下截面必须使用原生标签 partially underwater shot, caustics（严禁自造 underwater view edge 等非原生词！），且景别必须开到 cowboy shot 才能同时拍清水面上的脸与水面下的手部互动！背身绕前手交用 from side, cowboy shot, partially underwater shot, caustics（女在身后 behind another, leaning on person, breast press, reach-around, source#handjob, penis grab, whispering；男在右侧 head out of frame, faceless male, leaning forward, pants pull, penis, target#handjob）；正面 POV 水下手交则加 pov, pov crotch 并保持 cowboy shot。',
    baseTag: '1girl, 1boy, hetero, girl focus, cowboy shot, from side, partially underwater shot, caustics, swimming pool, clear turquoise water, sunlit ripples, outdoors',
    baseNl: 'In a side partially underwater cowboy shot with sunlit water caustics, she leans against his back from behind whispering near his ear while reaching around underwater to stroke him.',
    chars: [
      '女主(左侧身后绕前): girl, <固定外貌与泳装>, partially submerged, standing, behind another, leaning on person, breast press, reach-around, source#handjob, penis grab, whispering, blush, looking at another',
      '男主(右侧前倾受控): boy, head out of frame, faceless male, partially submerged, hunched over, leaning forward, pants pull, penis, target#handjob',
    ],
  },
  {
    id: 'D92_nsfw_upside_down_missionary_legs_lift',
    title: 'NSFW 倒置仰拍抬腿正身位（dutch angle + upside-down + legs lift + leg grab 强张力俯角）',
    priority: 9,
    anyMatchers: [
      /(?:倒置视角|上下颠倒|抬腿正身|架起双腿.{0,8}(?:进入|插入|顶入|交合|传教士))/,
      /(?:抓着.{0,4}双腿|抓住.{0,4}脚踝).{0,8}(?:抬高|折起|分开).{0,8}(?:进入|插入|传教士|顶入)/,
    ],
    cooccurMatchers: [
      [/(?:仰卧|仰躺|躺在床上)/, /(?:抓起|架起|高抬|折起).{0,6}(?:双腿|腿)/, /(?:传教士|正身|正面进入|插入|交合)/],
    ],
    size: 'landscape',
    directorNote: '正面抬腿传教士需要极强视觉张力时，使用 front view, dutch angle, upside-down, full body 让仰躺女主倒置居于画面下方前景、男主位于上方无脸出框（head out of frame, faceless male），同时清晰交代 folded legs, spread legs, legs lift, leg grab 与女主仰头沉醉表情（严禁添加 speed line / motion blur）。',
    baseTag: '1girl, 1boy, hetero, girl focus, front view, dutch angle, upside-down, full body, sex, vaginal, penis, pussy, indoors, bedroom, on bed, warm dim lighting',
    baseNl: 'From a tilted upside-down front angle on the bed, the faceless man above grips her lifted folded legs wide open during penetration while she lies inverted in the lower foreground.',
    chars: [
      '女主(下方倒置仰躺): girl, <固定外貌>, nude, lying, on back, folded legs, spread legs, legs lift, blush, sweat, heavy breathing, parted lips, target#sex',
      '男主(上方抓腿): boy, head out of frame, faceless male, nude, leg grab, penis, source#sex',
    ],
  },
  {
    id: 'D93_nsfw_imminent_penetration_hugging_legs_pov',
    title: 'NSFW 正身抱腿分穴预备插入 POV（from above + hugging own legs + spread pussy + imminent penetration）',
    priority: 10,
    anyMatchers: [
      /(?:抱腿.{0,8}(?:分穴|掰开|抵住|预备插入|即将插入))/,
      /(?:掰开|拨开|分开).{0,6}(?:花唇|阴唇|私处|内裤|泳衣).{0,8}(?:抵住|对准|顶在入口|即将插入|准备进入)/,
    ],
    cooccurMatchers: [
      [/(?:仰躺|仰卧|抱住双腿|蜷起双腿|抬起双腿)/, /(?:掰开|拨开|分开).{0,4}(?:私处|花穴|内裤|泳衣)/, /(?:抵住|对准|顶在入口|准备进入|即将插入)/],
    ],
    size: 'portrait',
    directorNote: '第一人称俯视「抱腿分穴、龟头抵在入口即将插入」黄金定格：使用 pov, from above, cowboy shot 俯拍仰躺女主（lying on back, hugging own legs, legs up, folded legs, soles, panties aside / swimsuit aside, pussy, clitoris），前景仅露男主一只分穴的手与勃起顶端（pov hand, spread pussy, penis, erection, imminent penetration），精准定格未完全进入前的紧张停顿，不写已插入的 sex/vaginal。',
    baseTag: '1girl, 1boy, hetero, girl focus, pov, from above, cowboy shot, imminent penetration, pussy, penis, indoors, bedroom, on bed, soft natural lighting',
    baseNl: 'From a first-person overhead view, she lies back hugging her folded legs up in flustered surprise while the viewer hand parts her aside and poises right at the entrance.',
    chars: [
      '女主(仰躺抱腿惊慌): girl, <固定外貌与可见衣着>, lying on back, hugging own legs, legs up, folded legs, soles, panties aside, pussy, clitoris, sweat, blush, surprised, open mouth',
      '男主(前景手与下身): boy, head out of frame, pov crotch, pov hand, spread pussy, penis, erection, imminent penetration',
    ],
  },
  // ===================== 十、高频日常戏剧瞬间（3 套：泼洒/呛水/举手留白） =====================
  {
    id: 'D94_spill_drink_splash',
    title: '端杯踉跄泼洒饮料（七分侧拍单杯控手防摔跪与多杯）',
    priority: 9,
    anyMatchers: [/(?:泼|洒|浇|溅).{0,10}(?:裤|裙|衣|腿|身上|一脸|脸上)/, /(?:打翻|洒了|泼了|泼到).{0,8}(?:茶|水|饮料|咖啡|酒|汤)/],
    cooccurMatchers: [
      [/(?:踉跄|绊|端着|托盘|玻璃杯|水杯)/, /(?:泼|洒|溅|湿透|水渍)/],
    ],
    size: 'landscape',
    directorNote: '泼洒液体优先用 landscape, cowboy shot, from side（避免 full body 易画成跪趴地上），单手端唯一倾杯、另一手伸出保持平衡防闲手乱放，并加 -1::extra cup, two glasses:: 防生出多余杯子；Base 只写共享 splashing liquid，由 Base.nl 写清液体飞溅落点，严禁速度线。',
    baseTag: '1girl, 1boy, hetero, cowboy shot, from side, splashing liquid, indoors, clothing store, bright indoor lighting, -1::extra cup, two glasses::',
    baseNl: 'Seen from the side inside a clothing boutique, the stumbling woman on the left tilts a single glass of amber tea, splashing liquid sideways onto the standing man\'s dark trousers on the right.',
    chars: [
      '泼洒方(左): girl, <固定外貌与可见衣物>, on left, standing, stumbling forward, leaning forward, holding tilted glass of tea, other hand out for balance, splashing, wide eyes, panicked, open mouth',
      '被溅方(右): boy, head out of frame, faceless male, on right, standing upright, dark trousers, wet stain on trousers',
    ],
  },
  {
    id: 'D95_spit_take_choke',
    title: '餐桌闻言呛水喷出（三分之四侧角降杯防倒灌进杯口）',
    priority: 8,
    anyMatchers: [/(?:喷了出来|喷出|一口水喷|呛了一口水|呛水|呛得|噗的一声喷)/],
    cooccurMatchers: [
      [/(?:喝水|喝茶|喝了口|水杯|茶杯|果汁)/, /(?:呛|喷出|咳咳|咳嗽)/],
    ],
    size: 'portrait',
    directorNote: '闻言喷水严禁正面 pov 把杯口紧贴下巴正下方（NAI 易把喷水画成垂直倒灌进杯子里！），必用 portrait, upper body, three-quarter view, from side，把半杯水放低至胸前下方，让水花从张开的嘴里朝侧前方喷向木桌。',
    baseTag: '1girl, solo, upper body, three-quarter view, from side, indoors, dining room, wooden dining table, warm indoor lighting',
    baseNl: 'Seen from a three-quarter side angle across the wooden dining table, she chokes in shock and sprays a burst of water forward from her open mouth toward the table while holding a water glass lowered near her chest.',
    chars: [
      '主体: girl, <固定外貌与可见衣物>, sitting at table, holding glass lowered at chest, spitting water, water spray from mouth, wide eyes, shocked, open mouth, blush',
    ],
  },
  {
    id: 'D96_classroom_raise_hand',
    title: '教室举手提问发言（cowboy shot 微侧 + arm up 实拍坐椅桌后高举）',
    priority: 8,
    anyMatchers: [/(?:举手.{0,8}(?:回答|提问|发言)|举起(?:一只|右|左)?手.{0,8}(?:回答|提问|发言)|课堂.{0,12}举手|教室.{0,12}举手)/],
    cooccurMatchers: [
      [/(?:教室|课堂|课桌|黑板|讲台|回答问题)/, /(?:举手|举起手)/],
    ],
    size: 'portrait',
    directorNote: '教室举手提问严禁写 pov（会把镜头拉近成大头贴）、sitting at desk（易画成坐课桌面上）或 open hand / toward the viewer（易画成伸手抓镜头），也不可只写 hand up 漏掉 arm up（会退化成脸旁竖食指）！必用 portrait, cowboy shot, three-quarter view, arm up, hand up，角色明确 sitting on chair, behind desk, arm up, hand up, other hand on desk。',
    baseTag: '1girl, solo, cowboy shot, three-quarter view, arm up, hand up, indoors, classroom, wooden school desk, chair, chalkboard, daylight',
    baseNl: 'In a sunlit classroom, she sits properly on a wooden chair behind her school desk, raising one arm straight high above her head to answer while her other hand rests on the desk.',
    chars: [
      '主体: girl, <固定外貌与可见衣物>, sitting on chair, behind desk, arm up, hand up, raised arm, other hand on desk, earnest expression, looking forward',
    ],
  },
];

export interface DirectorExemplarScanOptions {
  /** 当前楼层清洗后的纯正文（绝不传前楼历史！） */
  targetStoryText: string;
  /** 是否开启自然语言（关闭时自动剔除示范 Base.nl） */
  nlOn: boolean;
  /** 渠道画幅锁（非空时覆盖示范画幅建议） */
  lockedSize: Orientation | null;
  /** 每楼最多注入几张完整范例卡（默认 3，硬上限防撑爆上下文） */
  maxExemplars?: number;
  /** 用户在「自定义提示词」中编辑的范例库文本；留空则使用内置 93 套默认库。 */
  customLibraryText?: string;
}

export interface DirectorExemplarScanResult {
  matchedIds: string[];
  text: string;
}

export const DEFAULT_DIRECTOR_PREAMBLE: readonly string[] = [
  '【本楼按需导演范例参考（仅用于学习构图、第一人称视角、受力承托与精简自然语言组织方式）】',
  '⚠ 铁律：(1) 选帧隔离：先按正文女性主体单核心动作选定要画的瞬间，再对照下方相符范例；未选中的动作直接忽略，绝不为了用范例而改剧情或强选帧！',
  '(2) 清晰定格优先：永远服从正文 0.1 秒清晰定格状态（悬停/未接触时留间隙），严禁使用 motion lines / motion blur / speed lines / dynamic angle 残影模糊特效，绝不照抄范例的外貌、衣物或未发生的接触！',
  '(3) 沉浸机位决策树（POV 优先、旁观剥 pov、男角退让）：面对面、摸头/擦泪/捧脸及手足互动首选男主第一人称 POV（纯看 0 男块，接触仅露前景手/下身），两人独处散步默认半步落后回眸 POV，自拍用前置 selfie POV 单臂出画；旁观他人互动或门缝/隔窗/监控偷窥仍记 viewer 但**禁写互动 pov**（暗中用前景遮挡或高位+无察觉，公场路过用通透中远景）；女主在男主身后用前上高俯拍让女主全脸越肩；仅深吻/舔脚/吮乳/紧抱背后抱/背扛/正立特写或须露女主脸的后入/桌边戏用 third_person，且男角推边 head out of frame 或极简不抢画幅！',
  '(4) 单焦点克制：每镜只承担一个核心视觉关系，Base.nl 精简到 1 句约 18~28 词，避免三人复杂缠斗与多重物体空中相撞。',
];

function formatRegexToken(re: RegExp): string {
  return `/${re.source}/${re.flags}`;
}

function escapeRegexLiteral(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseMatcherToken(raw: string): RegExp[] {
  const s = raw.trim();
  if (!s) return [];
  if (s === '*' || s === '全部' || s === '始终') return [/[\s\S]/];
  const regexMatch = s.match(/^\/([\s\S]+)\/([gimsuy]*)$/);
  if (regexMatch) {
    try {
      return [new RegExp(regexMatch[1], regexMatch[2])];
    } catch {
      return [new RegExp(escapeRegexLiteral(regexMatch[1]), 'i')];
    }
  }
  return s
    .split(/[,，、]+/)
    .map(part => part.trim())
    .filter(Boolean)
    .map(part => new RegExp(escapeRegexLiteral(part), 'i'));
}

/** 将内置导演总则与全部 93 套范例卡序列化为易读可编辑的纯文本格式（供设置页「自定义提示词」编辑）。 */
export function serializeDirectorExemplarsToText(
  exemplars: readonly DirectorExemplar[] = DIRECTOR_EXEMPLARS,
  preamble: readonly string[] = DEFAULT_DIRECTOR_PREAMBLE,
): string {
  const blocks: string[] = [
    '# 导演总则（每楼命中范例时自动附带在范例卡前面）',
    ...preamble,
    '',
    '# 以下为按剧情关键词自动匹配的范例卡（每楼按命中分数最多注入前 3 张；可直接修改、删除，或按相同格式在末尾新增）',
    '# 提示：关键词支持普通中文词（逗号分隔，如：公主抱, 横抱）、正则（如：/(?:公主抱|横抱)/）或写 * 表示每楼必中。',
  ];

  for (const ex of exemplars) {
    blocks.push('');
    blocks.push(`=== [${ex.id}] ${ex.title} ===`);
    blocks.push(`优先级: ${ex.priority}`);
    blocks.push(`画幅: ${ex.size}`);
    for (const re of ex.anyMatchers) {
      blocks.push(`关键词: ${formatRegexToken(re)}`);
    }
    for (const tuple of ex.cooccurMatchers ?? []) {
      const parts = tuple.filter((r): r is RegExp => Boolean(r)).map(formatRegexToken);
      if (parts.length >= 2) blocks.push(`共现: ${parts.join(' + ')}`);
    }
    blocks.push(`导演思路: ${ex.directorNote}`);
    blocks.push(`Base.tag: ${ex.baseTag}`);
    blocks.push(`Base.nl: ${ex.baseNl}`);
    blocks.push('角色分工:');
    for (const c of ex.chars) {
      blocks.push(`- ${c}`);
    }
  }

  return blocks.join('\n');
}

export const DEFAULT_DIRECTOR_EXEMPLARS_TEXT = serializeDirectorExemplarsToText();

interface ParsedDirectorLibrary {
  preamble: string[];
  exemplars: DirectorExemplar[];
  /** 用户删掉卡片格式、只写了自由纯文本参考时的兜底文本。 */
  rawFallback?: string;
}

let cachedCustomText = '';
let cachedParsedLibrary: ParsedDirectorLibrary | null = null;

/** 解析用户在「自定义提示词」中编辑的导演范例库文本（高度容错，不抛异常）。 */
export function parseDirectorExemplarsText(rawText: string): ParsedDirectorLibrary {
  const source = String(rawText ?? '').replace(/\r\n/g, '\n').trim();
  if (!source) {
    return { preamble: [...DEFAULT_DIRECTOR_PREAMBLE], exemplars: [...DIRECTOR_EXEMPLARS] };
  }
  if (cachedParsedLibrary && cachedCustomText === source) return cachedParsedLibrary;

  const lines = source.split('\n');
  const preamble: string[] = [];
  const exemplars: DirectorExemplar[] = [];
  let current: {
    id: string;
    title: string;
    priority: number;
    size: Orientation;
    anyMatchers: RegExp[];
    cooccurMatchers: Array<[RegExp, RegExp, RegExp?]>;
    directorNote: string;
    baseTag: string;
    baseNl: string;
    chars: string[];
  } | null = null;
  let inChars = false;

  const flush = () => {
    if (!current) return;
    if (current.directorNote || current.baseTag || current.chars.length) {
      exemplars.push({
        id: current.id,
        title: current.title || current.id,
        priority: current.priority,
        anyMatchers: current.anyMatchers.length ? current.anyMatchers : [/[\s\S]/],
        ...(current.cooccurMatchers.length ? { cooccurMatchers: current.cooccurMatchers } : {}),
        size: current.size,
        directorNote: current.directorNote,
        baseTag: current.baseTag,
        baseNl: current.baseNl,
        chars: current.chars,
      });
    }
    current = null;
    inChars = false;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const headMatch = line.match(/^===\s*(?:\[([^\]]+)\]\s*)?(.+?)\s*===$/);
    if (headMatch) {
      flush();
      const id = (headMatch[1] || `custom_${exemplars.length + 1}`).trim();
      const title = (headMatch[2] || id).trim();
      current = {
        id,
        title,
        priority: 7,
        size: 'portrait',
        anyMatchers: [],
        cooccurMatchers: [],
        directorNote: '',
        baseTag: '',
        baseNl: '',
        chars: [],
      };
      continue;
    }

    if (!current) {
      preamble.push(line);
      continue;
    }

    const fieldMatch = line.match(/^(优先级|画幅|关键词|共现|导演思路|Base\.tag|Base\.nl|角色分工)\s*[:：]\s*(.*)$/i);
    if (fieldMatch) {
      const key = fieldMatch[1].toLowerCase();
      const val = fieldMatch[2].trim();
      inChars = key === '角色分工';
      if (key === '优先级') {
        const n = Number(val);
        if (Number.isFinite(n)) current.priority = n;
      } else if (key === '画幅') {
        current.size = val === 'landscape' ? 'landscape' : 'portrait';
      } else if (key === '关键词') {
        current.anyMatchers.push(...parseMatcherToken(val));
      } else if (key === '共现') {
        const parts = val
          .split(/\s+\+\s+/)
          .map(p => parseMatcherToken(p)[0])
          .filter((r): r is RegExp => Boolean(r));
        if (parts.length >= 2) {
          current.cooccurMatchers.push([parts[0], parts[1], parts[2]]);
        }
      } else if (key === '导演思路') {
        current.directorNote = current.directorNote ? `${current.directorNote} ${val}` : val;
      } else if (key === 'base.tag') {
        current.baseTag = val;
      } else if (key === 'base.nl') {
        current.baseNl = val;
      } else if (key === '角色分工' && val) {
        current.chars.push(val.replace(/^-\s*/, '').trim());
      }
      continue;
    }

    if (inChars || line.startsWith('- ')) {
      current.chars.push(line.replace(/^-\s*/, '').trim());
      inChars = true;
    } else if (current.directorNote) {
      current.directorNote += ' ' + line;
    }
  }
  flush();

  const parsed: ParsedDirectorLibrary = exemplars.length
    ? { preamble: preamble.length ? preamble : [...DEFAULT_DIRECTOR_PREAMBLE], exemplars }
    : { preamble: [], exemplars: [], rawFallback: source };

  cachedCustomText = source;
  cachedParsedLibrary = parsed;
  return parsed;
}

/**
 * 扫描当前目标楼层纯正文，按「同段/相邻段双词/三词语义共现 + 单规则命中 + 高危优先级」
 * 从全库动态挑选最契合的 Top-K（默认 <=3）张完整导演范例卡，供单次分工与双棒模式同源共享。
 */
export function scanDirectorExemplars(options: DirectorExemplarScanOptions): DirectorExemplarScanResult {
  const cleaned = stripImageTags(options.targetStoryText || '').trim();
  if (!cleaned) return { matchedIds: [], text: '' };

  const customRaw = options.customLibraryText?.trim() ?? '';
  let activeExemplars: readonly DirectorExemplar[] = DIRECTOR_EXEMPLARS;
  let activePreamble: readonly string[] = DEFAULT_DIRECTOR_PREAMBLE;
  if (customRaw) {
    const parsed = parseDirectorExemplarsText(customRaw);
    if (parsed.rawFallback) {
      return { matchedIds: ['custom_raw'], text: parsed.rawFallback };
    }
    activeExemplars = parsed.exemplars;
    activePreamble = parsed.preamble;
  }

  const paragraphs = cleaned
    .split(/\n+/)
    .map(p => p.trim())
    .filter(Boolean);
  const windows: string[] = [];
  for (let i = 0; i < paragraphs.length; i += 1) {
    windows.push(paragraphs[i]);
    if (i + 1 < paragraphs.length) {
      windows.push(`${paragraphs[i]}\n${paragraphs[i + 1]}`);
    }
  }
  if (!windows.length) windows.push(cleaned);

  const scored: Array<{ ex: DirectorExemplar; score: number }> = [];
  for (const ex of activeExemplars) {
    let score = 0;
    for (const re of ex.anyMatchers) {
      if (re.test(cleaned)) {
        score += 10;
      }
    }
    if (ex.cooccurMatchers?.length) {
      for (const tuple of ex.cooccurMatchers) {
        const hitSameWindow = windows.some(w => tuple.every(re => !re || re.test(w)));
        if (hitSameWindow) {
          score += tuple[2] ? 24 : 16;
        }
      }
    }
    if (score > 0) {
      scored.push({ ex, score: score + ex.priority });
    }
  }

  if (!scored.length) return { matchedIds: [], text: '' };

  scored.sort((a, b) => b.score - a.score);
  const limit = Math.max(1, Math.min(3, options.maxExemplars ?? 3));
  const picked = scored.slice(0, limit).map(item => item.ex);

  const lines: string[] = [...activePreamble];

  picked.forEach((ex, idx) => {
    const sizeText = options.lockedSize ? `${options.lockedSize}（已按渠道画幅锁覆盖）` : ex.size;
    lines.push('');
    lines.push(`[范例 ${idx + 1}｜${ex.title}]`);
    lines.push(`- 导演思路: ${ex.directorNote}`);
    lines.push(`- 推荐画幅: "${sizeText}"`);
    lines.push(`- Base.tag 骨架: ${ex.baseTag}`);
    if (options.nlOn) {
      lines.push(`- Base.nl 示范: ${ex.baseNl}`);
    }
    lines.push('- 角色分工示范:');
    for (const c of ex.chars) {
      lines.push(`  ${c}`);
    }
  });

  return {
    matchedIds: picked.map(ex => ex.id),
    text: lines.join('\n'),
  };
}
