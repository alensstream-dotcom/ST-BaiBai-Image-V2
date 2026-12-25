import type { Orientation } from '@/backends/size';
import { stripImageTags } from '@/st/imageTagRegex';

/**
 * 按剧情戏码动态匹配的「NovelAI V4.5/V5 导演范例库」（Director Scene Exemplars）。
 *
 * 设计来源：
 * - Miint-Sunny/nai5-prompting（四步导演构图思维：选 0.1s 瞬间 → 围绕共同接触点/承托面安排身体与物件 →
 *   推导可见后果 → 由必看接触点反推景别机位；离散事实用 tag，空间/归属/进行中/不对称/光影用短句；
 *   多人链式/并列 source#/target#/mutual#，句中以左右+简短外观锚点指认，严禁整句套双引号）
 * - 2332239652/novelai-assistant（锁种子 4/4 实测校正：姿势与机位必须用 tag 不可长句写散；
 *   韩网 391 张实测：男块信息预算压至女方 6 成，优先把刻画预算留给女主）
 * - AIBooru + aitag.win 227 张纯 NovelAI Diffusion V4.5 高赞作品 + 多轮实图验证
 *
 * 防副作用护栏：
 * 1. 仅在 NAI 4.5/V5 原生多角色插画模式触发，绝不污染 ComfyUI/NAI3/漫画；
 * 2. 仅扫当前目标楼纯正文（剥离 `<bbi_image>`），绝不扫前楼历史；
 * 3. 支持双词近距共现评分 + Top-K <= 3 硬上限，控制增量在 ~500 字以内，绝不撑爆上下文；
 * 4. 注入头显式锁死「选帧隔离门」与「正文 0.1s 事实最高优先级」，防诱骗选帧与覆盖剧情；
 * 5. 动态感知 `nlOn` 与 `lockedSize`，并与二阶段核验器 `groundingVerifier` 同源共享。
 */

export interface DirectorExemplar {
  id: string;
  title: string;
  /** 高危优先级权重：复杂多部位复合 / 三元人+物+人 / 复杂多人 / NSFW 优先于一般单人动作 */
  priority: number;
  /** 单词命中规则（满足任一即加分） */
  anyMatchers: RegExp[];
  /** 双词共现规则（同一楼层同时满足所有正则则大幅加分，专门精确捕捉多部位复合与三元人+物+人！） */
  cooccurMatchers?: Array<[RegExp, RegExp, RegExp?]>;
  /** 推荐默认画幅 */
  size: Orientation;
  /** 1 行导演思路：机位、动线、2手+1嘴肢体预算、物品归属与反直觉雷区 */
  directorNote: string;
  /** 完整范例 Base Tag（离散事实：人数/关键物件/姿势/机位/景别/环境光） */
  baseTag: string;
  /** 完整范例 Base NL（1-2 句平实空间/归属/动作关系句，不含双引号） */
  baseNl: string;
  /** 精炼角色分工范例（纯短 tag + 成对/链式 source#/target#/mutual#，男块精简） */
  chars: string[];
}

export const DIRECTOR_EXEMPLARS: readonly DirectorExemplar[] = [
  {
    id: 'D02_pin_and_grope_compound',
    title: '支配压制 + 多部位复合（单手压交叠双腕过顶 + 另一手抚摸/揉胸）',
    priority: 10,
    anyMatchers: [/(?:双手|两只手|双腕).{0,10}(?:举过头顶|按在头顶|交叠|压在枕头)/, /单手.{0,8}(?:按住|压住|扣住).{0,8}(?:手腕|双手)/],
    cooccurMatchers: [
      [/(?:手腕|双手|举过头顶|按在床|压在身下|反剪)/, /(?:揉|摸|抚|捏|探入|滑进|胸|大腿|腰|裙底)/],
      [/(?:按住|压住|扣住|压制)/, /(?:另一只手|另一手|空出的手|一只手)/],
    ],
    size: 'landscape',
    directorNote: '斜俯对角构图(from above, cowboy shot)，视觉动线从左上被按交叠双腕→对视→右下抚摸手；严格2手记账：男手1单手压双腕+手2单手摸胸——注意单手已占线时严禁用会唤起双手先验的通用 breast grab / target#breast grab，改用 one hand on another\'s breast + single hand groping one breast 防长多余拇指/第3只手！',
    baseTag: '1girl, 1boy, hetero, girl focus, pinned, holding another\'s wrist, one hand on another\'s breast, cowboy shot, from above, indoors, bedroom, rumpled bedsheets, warm bedside lamp, night',
    baseNl: 'On a dimly lit bed at night, the boy leans over the girl on the left, pinning both of her crossed wrists above her head with his left hand while his single right hand cups one of her breasts.',
    chars: [
      '女: girl, <固定外貌与可见衣物>, lying on back, arms up, wrists together, target#holding another\'s wrist, blush, parted lips, looking at another',
      '男: boy, <简洁外观>, profile, leaning over another, source#holding another\'s wrist, single hand groping one breast, looking at another',
    ],
  },
  {
    id: 'D03_behind_hug_grope_kiss',
    title: '背后贴身三部位复合（一手环抱腰 + 一手揉胸 + 嘴吻颈/咬耳）',
    priority: 10,
    anyMatchers: [/(?:从背后|从身后|背后).{0,10}(?:环抱|抱住|搂住).{0,15}(?:揉|摸|吻|咬)/],
    cooccurMatchers: [
      [/(?:环抱|搂住|揽住|从背后|贴着背)/, /(?:揉胸|摸胸|捏|胸前|饱满|柔软)/, /(?:吻|咬|舔|耳垂|脖颈|颈侧|锁骨|吐息)/],
      [/(?:一只手|左手).{0,8}(?:腰|抱|搂)/, /(?:另一只手|右手).{0,8}(?:胸|揉|摸)/],
    ],
    size: 'portrait',
    directorNote: '推近半身斜侧角(upper body, three-quarter view)展露颈线与包裹感；3部位记账：男手1揽腰+手2揉胸+嘴吻颈(profile)，女主双臂必锁安全退让区(arms at sides)防胸前长第3只手！',
    baseTag: '1girl, 1boy, hetero, girl focus, hug from behind, breast grab, neck kiss, upper body, three-quarter view, indoors, dim bedroom, warm lamp light, night',
    baseNl: 'In a warmly lit room at night, the boy embraces the girl from behind, wrapping one arm around her waist and groping her breast with his other hand while kissing the side of her neck.',
    chars: [
      '女: girl, <固定外貌与可见衣物>, head tilted back, blush, half-closed eyes, parted lips, arms at sides, target#breast grab, target#kissing neck',
      '男: boy, <简洁外观>, profile, behind another, arm around another\'s waist, source#breast grab, source#kissing neck, closed eyes',
    ],
  },
  {
    id: 'D07_ternary_weapon_threat',
    title: '人+物+人三元胁迫（拿剑/刀抵在对方脖子上、枪指人、双剑交锋）',
    priority: 10,
    anyMatchers: [/(?:剑|刀|匕首|枪口).{0,10}(?:抵在|架在|横在|指着|逼近).{0,8}(?:脖|颈|喉|眉心|太阳穴|胸口)/, /(?:交锋|对剑|双剑相交|兵刃相交|举枪对峙)/],
    cooccurMatchers: [
      [/(?:长剑|宝剑|利剑|太刀|匕首|短刀|手枪|剑尖|刀刃)/, /(?:脖子|脖颈|喉咙|颈侧|咽喉|挟持|抵住|架住|瞄准|格挡)/],
    ],
    size: 'landscape',
    directorNote: '横屏 cowboy shot + from side 拉出完整持械空间（禁过挤 upper body 折断剑尖）；单方持械三大铁律：① Base 禁堆武器同义词(如 dagger, knife, weapon 必双持)且单方指人禁写 standoff(必双向举枪)，加 -1::dual wielding, two swords::；② 仅持械方写 gripping single <weapon> in right hand 并交代左手位置；③ 空手受害方严禁出现任何 blade/sword/gun 词，只写 unarmed, empty hands raised slightly near chest！双人对剑则用 wide shot 拉开左右距离、每人单握一把不同剑柄防两剑融成双头矛。',
    baseTag: '1boy, 1girl, -1::dual wielding, two swords::, cowboy shot, from side, outdoors, moonlit bamboo courtyard, night, dramatic lighting',
    baseNl: 'In a moonlit courtyard at night, the boy standing on the left grips the hilt of a single straight sword firmly in his right hand, extending the steel blade straight across to stop just beneath the throat of the unarmed girl standing on the right.',
    chars: [
      '持械方: boy, <简洁外观>, facing right, serious, gripping sword hilt firmly in right hand, long straight sword blade pointing right, left hand resting at waist, looking at another',
      '受胁方: girl, <固定外貌与可见衣物>, facing left, unarmed, empty hands raised slightly near chest, frozen, tense, looking at another',
    ],
  },
  {
    id: 'D08_ternary_care_handoff',
    title: '人+物+人三元照料/传递/披衣遮挡（喂食、递物、披外套、擦汗涂药、共伞）',
    priority: 8,
    anyMatchers: [/(?:脱下|解下).{0,6}(?:外套|西装|衣服).{0,8}(?:披在|盖在|遮住|挡住)/, /(?:共撑|同撑|撑着).{0,4}伞/, /(?:勺|筷子).{0,6}(?:喂|递到嘴边)/, /(?:毛巾|手帕|棉签).{0,8}(?:擦|涂药|上药)/],
    cooccurMatchers: [
      [/(?:递给|递过|接过|喂|擦汗|擦头发|涂药|披上|挡住)/, /(?:水杯|房卡|外套|毛巾|雨伞|勺子|药膏|文件|手机)/],
    ],
    size: 'landscape',
    directorNote: '围绕共用物件连写双方手位；单份衣物/物件锁：A 脱外套披给 B 时，A 块与 A.nl 彻底删掉该外套颜色名，只写入 B 块(jacket on shoulders/lap)防一人一件！未接住的递物用短句写明间隙。',
    baseTag: '1girl, 1boy, folded umbrella, medium shot, three-quarter view, outdoors, rainy street entrance, warm shop light, evening',
    baseNl: 'Under a dim awning in the evening rain, the girl on the left extends a folded umbrella toward the boy on the right, who reaches out one hand toward the handle.',
    chars: [
      '递出方: girl, <固定外貌与可见衣物>, standing, holding umbrella, outstretched hand, gentle smile, looking at another',
      '接收方: boy, <简洁外观>, standing, reaching out, surprised, looking at another',
    ],
  },
  {
    id: 'D04_carry_protect',
    title: '背人（Piggyback）与公主抱庇护戏',
    priority: 9,
    anyMatchers: [/(?:背起|背着|伏在.{0,4}背上|趴在.{0,4}背上|背回|公主抱|横抱起|打横抱)/],
    size: 'portrait',
    directorNote: '背人铁律：严禁 full body(四腿重叠必长第3只鞋)和 from behind！用 portrait, cowboy shot, three-quarter view, piggyback, carrying, -1::full body:: 配原生 source#/target#piggyback；公主抱同用 cowboy shot + source#/target#princess carry，女主只给单一手位(arms around another\'s neck)防第3只手。',
    baseTag: '1boy, 1girl, piggyback, carrying, cowboy shot, three-quarter view, outdoors, campus street, warm streetlights, night, -1::full body::',
    baseNl: 'Along a streetlight-lit campus path at night, the boy carries the tired girl piggyback while supporting under her thighs.',
    chars: [
      '背人者: boy, <简洁外观>, walking, leaning forward, source#piggyback, looking forward',
      '被背者: girl, <固定外貌与可见衣物>, target#piggyback, arms around another\'s neck, resting head on another\'s shoulder, tired, gentle smile',
    ],
  },
  {
    id: 'D05_wall_lap_intimate',
    title: '壁咚 / 坐大腿 / 多变体亲吻（轻吻、抵墙激吻、俯身深吻）',
    priority: 8,
    anyMatchers: [/壁咚/, /(?:按在墙|抵在墙|推到墙).{0,10}(?:吻|亲|贴近|低头)/, /(?:坐在|坐到|拉到).{0,5}(?:腿上|怀里)/, /(?:挑起|捏住).{0,4}下巴/, /(?:深吻|热吻|激吻|吻住|亲吻|唇瓣相贴)/],
    size: 'portrait',
    directorNote: '按亲密强度选景别：壁咚/深吻用 upper body + three-quarter view(source#/target#kabedon 或 mutual#kiss)；坐大腿用 cowboy shot(source#/target#sitting on lap)，男方双手稳放腰臀(hands on another\'s waist)，避免僵硬正面贴脸。',
    baseTag: '1boy, 1girl, kabedon, upper body, three-quarter view, indoors, school hallway, sunset, warm golden light',
    baseNl: 'In a golden sunset hallway, the boy on the left pins the girl against the wall with one hand braced beside her head as they gaze intently at each other.',
    chars: [
      '主动方: boy, <简洁外观>, leaning forward, source#kabedon, hand on wall, serious, looking at another',
      '被壁咚方: girl, <固定外貌与可见衣物>, target#kabedon, against wall, blush, surprised, hands on chest, looking at another',
    ],
  },
  {
    id: 'D06_violent_conflict',
    title: '激烈冲突与强压制（揪衣领、扇巴掌、锁喉、拖腕、推倒、扛肩）',
    priority: 9,
    anyMatchers: [/(?:揪住|拽住|扯住).{0,5}(?:衣领|领口|领子)/, /(?:一巴掌|耳光|扇了|甩了.{0,4}巴掌|打脸)/, /(?:推搡|狠狠推|推倒|甩开手|扼住|掐住.{0,4}脖|勒住|拽着手腕|扛在肩上|扛起)/],
    size: 'landscape',
    directorNote: '横屏 from side / dynamic angle 拉开动作弧度；揪衣领（非壁咚）禁写 against wall；背后勒脖/抵墙锁喉用深浅袖色反差+双方手位空间分离防手指糊团；拖腕/推倒/扛肩必须为每名角色的空手交代明确落点（如 one hand in pocket、both hands braced on floor behind、one arm hugging thighs + other hand on hip），严禁留悬空手导致长第3只手或孤魂手！',
    baseTag: '1girl, 1boy, slapping, upper body, dynamic angle, motion lines, indoors, luxury hallway, warm chandelier lighting, night',
    baseNl: 'In a warm chandelier-lit hallway, the furious girl on the left swings her arm across the boy\'s cheek on the right, snapping his head aside with sharp motion lines.',
    chars: [
      '施动方: girl, <固定外貌与可见衣物>, angry, shouting, slapping another\'s face, outstretched arm, motion blur',
      '受击方: boy, <简洁外观>, head turned away, cheek slap mark, staggered, shocked, flying sweatdrops',
    ],
  },
  {
    id: 'D09_object_smash_prop',
    title: '人与物强动态交互（摔碎手机/杯子、绳缚绑手、泼水、持械警戒）',
    priority: 8,
    anyMatchers: [/(?:摔|砸|扔).{0,6}(?:手机|杯子|碗|盘|玻璃|地上)/, /(?:泼|浇).{0,6}(?:水|酒|茶|脸上)/, /(?:绑住|捆住|绳索|束缚).{0,6}(?:手腕|双手)/, /(?:拔剑|拔刀|挥剑|举枪)/],
    size: 'landscape',
    directorNote: '关键独立物件先拎到 Base 前部立住 tag；摔碎物品不画悬空半落，直接画清晰落地破碎态(broken smartphone on floor, cracked screen, scattered glass)+ 人物情绪动作；绳缚保持简洁(bound wrists, rope)。',
    baseTag: '1girl, 1boy, broken smartphone on floor, cracked screen, scattered glass, medium shot, three-quarter view, indoors, living room, daylight',
    baseNl: 'In the living room, the angry girl on the left points furiously at the boy on the right while a shattered black smartphone lies cracked on the wooden floor between them.',
    chars: [
      '指向方: girl, <固定外貌与可见衣物>, angry, shouting, pointing at another, hand on own hip',
      '对峙方: boy, <简洁外观>, from behind, slight turn, tense, hand raised slightly',
    ],
  },
  {
    id: 'D10_nsfw_missionary_cowgirl',
    title: 'NSFW 开放侧角传教士 & 仰视女上位骑乘',
    priority: 10,
    anyMatchers: [/(?:传教士|正常位|分开双腿|压在身上|挺身进入|贯入)/, /(?:骑乘|女上位|跨坐|坐在.{0,4}腰上|上下起伏|反骑乘)/],
    size: 'landscape',
    directorNote: '传教士严禁第三人称正上方 from above 拍男主大光背挡死画面！用 landscape + from side, cowboy shot（或真 portrait, pov, from above）；骑乘用 portrait, pov, from below；男块篇幅压至女方6成，半穿衣必写 pants down, penis 与 skirt lift, no panties / torn pantyhose。',
    baseTag: '1girl, 1boy, hetero, girl focus, missionary, sex, vaginal, from side, cowboy shot, indoors, dim bedroom, dark bedsheets, warm bedside lamp, night',
    baseNl: 'Seen from an open side angle on a dimly lit bed at night, the nude girl lies back on the left with her legs parted while the boy leans over her from the right during missionary sex.',
    chars: [
      '女: girl, <固定外貌与可见状态>, sweat, blush, parted lips, lying on back, spread legs, leg up, arm around another\'s neck, mutual#sex, target#vaginal',
      '男: boy, <简洁外观>, profile, shirtless, leaning forward, penis, hand on another\'s thigh, mutual#sex, source#vaginal',
    ],
  },
  {
    id: 'D11_nsfw_doggy_standing_carry',
    title: 'NSFW 后入拉双马尾 / 抵墙站立后入 / 火车便当抱操',
    priority: 10,
    anyMatchers: [/(?:后入|趴在床|跪趴|抓着.{0,4}马尾|扯着.{0,4}头发|抵在墙|按在墙.{0,6}后|站着从后面|抱起来操|火车便当|托起双腿)/],
    size: 'portrait',
    directorNote: 'POV 拉双马尾必居中对称(pov, pov hands, from behind, high angle + left hand pulling left twintail, right hand pulling right twintail)；抵墙站立后入用 from side, cowboy shot + bent over, hands on wall；正面抱操用 suspended congress；背身抱起(reverse suspended congress)必用 full body, front view, m legs, spread legs + 男方 hands under another\'s knees 对称托双腿防叠腿扭曲！',
    baseTag: '1girl, 1boy, hetero, girl focus, standing sex, sex from behind, against wall, from side, cowboy shot, indoors, dimly lit hallway, warm wall light, night',
    baseNl: 'In a dimly lit hallway at night, the girl braces both hands against the wall bending forward as the boy stands behind her gripping her hips.',
    chars: [
      '女: girl, <固定外貌与可见衣物>, lifted skirt, torn black pantyhose, bent over, hands on wall, arched back, looking back, blush, parted lips, target#sex',
      '男: boy, <简洁外观>, pants down, penis, standing behind another, hands on another\'s hips, source#sex',
    ],
  },
  {
    id: 'D12_nsfw_oral_service',
    title: 'NSFW 口交 / 乳交 / 手交 / 足交（高俯视 POV 侍奉）',
    priority: 10,
    anyMatchers: [/(?:口交|含住|吞吐|深喉|跪在.{0,6}腿间|乳交|夹住.{0,4}肉棒|手交|撸动|足交|脚夹)/],
    size: 'portrait',
    directorNote: '用 portrait, girl focus, pov, pov crotch, from above；手交/口交/乳交务必让女方居中跪姿面向镜头(kneeling, centered)使男方下身从画框正底部自然延伸（防侧坐沙发时局部漂浮到角落！）；女方作 source#fellatio / paizuri / handjob / footjob，男块极简(boy, head out of frame, pov crotch, penis, target#...)，严禁写 standing/sitting/脸部词！',
    baseTag: '1girl, 1boy, hetero, girl focus, fellatio, oral, pov, from above, indoors, dim bedroom, warm bedside lamp, night',
    baseNl: 'Looking down from a high first-person view in a dimly lit bedroom at night, the kneeling girl gazes up while performing oral sex.',
    chars: [
      '女: girl, <固定外貌与可见衣物>, kneeling, source#fellatio, saliva, blush, teary eyes, looking up, hands on another\'s thighs',
      '男: boy, head out of frame, pants down, pov crotch, penis, target#fellatio, hand on another\'s head',
    ],
  },
  {
    id: 'D13_nsfw_cunnilingus_foot_closeup',
    title: 'NSFW 开放侧角舔阴 / 舔足揉光脚 / 正立私处特写与指交',
    priority: 10,
    anyMatchers: [/(?:舔阴|舔弄.{0,4}花瓣|埋在.{0,4}腿间|舔脚|舔足|吻脚|揉.{0,4}光脚|脚踝|赤脚|私处特写|花穴|指交|手指探入)/],
    size: 'landscape',
    directorNote: '舔阴用 landscape, from side, cunnilingus（禁后脑勺挡画面，男块禁写 tongue out 防串词到女嘴！）；舔足/揉光脚用 landscape, from side, medium shot（同块禁混鞋袜词，禁叠 sex/vaginal）；下体特写用 portrait, straight-on, front view, crotch focus, pussy focus, close-up + sitting on bed, leaning back, navel, stomach（禁 pov/from below/lying on back 防倒立！）。',
    baseTag: '1girl, 1boy, hetero, girl focus, cunnilingus, oral, pussy, spread legs, from side, indoors, dim bedroom, dark bedsheets, warm bedside lamp, night',
    baseNl: 'Seen from the side on a dimly lit bed at night, the girl lies back on the right with her legs parted while the boy kneels at her thighs.',
    chars: [
      '女: girl, <固定外貌与可见衣物>, lifted dress, no panties, lying on back, spread legs, pussy, juice, arched back, blush, clutching sheets, target#cunnilingus',
      '男: boy, <简洁外观>, kneeling, leaning forward, source#cunnilingus, hands on another\'s thighs',
    ],
  },
  {
    id: 'D14_nsfw_undress_tearing',
    title: 'NSFW 撕破丝袜 / 扒内裤 / 解扣爱抚',
    priority: 9,
    anyMatchers: [/(?:撕破|扯破|撕开).{0,5}(?:丝袜|黑丝|白丝|连裤袜)/, /(?:扒下|拉下|褪下|拨开).{0,5}(?:内裤|胖次|底裤)/, /(?:解开|扯开).{0,5}(?:纽扣|扣子|衬衫|衣襟)/],
    size: 'portrait',
    directorNote: 'cowboy shot + three-quarter view 聚焦布料撕裂/滑落接触点；直接使用原生词 torn pantyhose / panties down / panties aside / unbuttoning，不编造生僻微操词。',
    baseTag: '1girl, 1boy, hetero, girl focus, torn pantyhose, panties down, cowboy shot, three-quarter view, indoors, hotel bed, warm bedside lamp, night',
    baseNl: 'Sitting back on the hotel bed in warm lamp light, the blushing girl looks down as the boy kneels in front of her pulling open her torn black pantyhose.',
    chars: [
      '女: girl, <固定外貌与可见衣物>, lifted skirt, torn black pantyhose, panties pulled down, sitting on bed, leaning back on hands, spread legs, blush, looking down at another',
      '男: boy, <简洁外观>, back of head, kneeling, hands pulling torn pantyhose',
    ],
  },
  {
    id: 'D15_3p_rivalry_chain',
    title: '三人对峙 / 二女夹一男修罗场 / 链式交互 / 旁观他人禁 POV',
    priority: 9,
    anyMatchers: [/(?:三个人|三人|两姐妹|二女|左拥右抱|一左一右|挽住.{0,4}胳膊|劝架|拉架|站在门口看|冷眼旁观|偷看)/],
    cooccurMatchers: [
      [/(?:走廊|门口|客厅|办公室|餐厅)/, /(?:冷笑|对峙|抱臂|瞪着|拦住|拉住)/],
    ],
    size: 'landscape',
    directorNote: '3 人同框严禁使用 pov！用 landscape, cowboy shot / medium shot（后端自动开 use_coords 横排站位）；3 人链式交互(A→B→C)不可仅靠裸 source#/target# 赌跨距配对，须在 Base.nl 与角色块用左右方位+简短外貌锚点锁死目标(如 facing right, hugging silver-haired girl on the right)；门口偷窥/旁观用 peeking around wall, doorway, depth of field 把旁观者锁在前景一侧边缘、与室内双人拉出景深差；角色 nl 留空或<=8词防画风崩塌！',
    baseTag: '3girls, three-quarter view, medium shot, indoors, dimly lit hotel hallway, wooden doorway, warm hallway lighting, dramatic shadows, night',
    baseNl: 'In a dimly lit hotel hallway at night, two girls pause on the left glaring toward the black-haired girl leaning against the doorway on the right.',
    chars: [
      '左: girl, <简洁外貌与主衣物>, arms crossed, annoyed, looking at another',
      '中: girl, <简洁外貌与主衣物>, hands clasped in front, tense, looking at another',
      '右: girl, <简洁外貌与主衣物>, leaning against doorframe, hand on doorframe, smug smile, looking at another',
    ],
  },
  {
    id: 'D16_group_4plus_crowd',
    title: '四人及以上群像（聚餐/教室/围观冲突/合照）',
    priority: 8,
    anyMatchers: [/(?:四个人|四人|几个人|一群人|围观|聚餐|全班|一桌人|众人|大家围着)/],
    size: 'landscape',
    directorNote: 'landscape, wide shot 用前后景深分层(前排坐/后排站)；固定人数教室/街道场景务必写明 empty classroom / empty quiet street + -1::crowd, extra people:: 防止多刷第5个路人或前景背影遮挡；配角 character tag 极简化(只留核心发色+主衣+动作，删掉微饰品)，绝不堆散文防脸糊与画风退化！',
    baseTag: '4girls, wide shot, three-quarter view, indoors, warm restaurant booth, wooden table, dinner dishes, warm pendant lighting, evening',
    baseNl: 'Around a warmly lit restaurant table in the evening, two girls sit in the foreground leaning in while two others sit across the table chatting animatedly.',
    chars: [
      '人1: girl, <核心发色与主衣>, sitting, holding chopsticks, smiling, looking at another',
      '人2: girl, <核心发色与主衣>, sitting, leaning forward, laughing, hand on table',
      '人3: girl, <核心发色与主衣>, sitting, chin rest, gentle smile, looking at another',
      '人4: girl, <核心发色与主衣>, sitting, raising glass, cheerful, looking at another',
    ],
  },
  {
    id: 'D01_solo_dynamic_emotion',
    title: '单人强动态 / 奔跑摔倒 / 情绪爆发 / 不对称衣物滑落',
    priority: 6,
    anyMatchers: [/(?:狂奔|奔跑|跌倒|摔倒|滑倒|跪倒|捂着脸|失声痛哭|回眸|回头看|丝袜滑落|肩带滑落|衣服滑落|伸懒腰|蜷缩)/],
    size: 'portrait',
    directorNote: '姿势与机位必须用离散 tag(running, looking back, from below 等)，用 1 句 Base.nl 补出「运动进行中」的衣发惯性方向与不对称穿着状态(如一只丝袜滑至膝下——禁误用 loose socks / single thighhigh！)。',
    baseTag: '1girl, solo, running, looking back, dynamic pose, cowboy shot, slight low angle, outdoors, rain-wet street, warm twilight glow',
    baseNl: 'Caught halfway through a swift run down the rain-slick street at dusk, she glances back over her shoulder as her coat hem and hair stream backward in the wind.',
    chars: [
      '主体: girl, <固定外貌与可见衣物>, running, looking back, windswept hair, parted lips, urgent expression',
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
}

export interface DirectorExemplarScanResult {
  matchedIds: string[];
  text: string;
}

/**
 * 扫描当前目标楼层纯正文，按「双词共现 + 单规则命中 + 高危优先级」动态挑选最契合的
 * Top-K（默认 <=3）张完整导演范例卡，供 Pass-1 写词与 Pass-2 核验共享。
 */
export function scanDirectorExemplars(options: DirectorExemplarScanOptions): DirectorExemplarScanResult {
  const cleaned = stripImageTags(options.targetStoryText || '').trim();
  if (!cleaned) return { matchedIds: [], text: '' };

  const maxExemplars = Math.max(1, Math.min(5, options.maxExemplars ?? 3));
  const scored: Array<{ ex: DirectorExemplar; score: number }> = [];

  // 按段落/长句切分用于检测「同一语境近距共现」，防止隔了 20 段风马牛不相及的词误触发！
  const chunks = cleaned.split(/\n+/).map(s => s.trim()).filter(Boolean);

  for (const ex of DIRECTOR_EXEMPLARS) {
    let score = 0;
    for (const re of ex.anyMatchers) {
      if (re.test(cleaned)) {
        score += 10 + ex.priority;
      }
    }
    if (ex.cooccurMatchers) {
      for (const group of ex.cooccurMatchers) {
        // 先检查同段共现（高精准），再检查相邻两段共现
        let coHit = false;
        for (let i = 0; i < chunks.length; i += 1) {
          const windowText = i + 1 < chunks.length ? `${chunks[i]}\n${chunks[i + 1]}` : chunks[i];
          if (group.every(r => !r || r.test(windowText))) {
            coHit = true;
            break;
          }
        }
        if (coHit) {
          score += 16 + ex.priority;
        }
      }
    }
    if (score > 0) {
      scored.push({ ex, score });
    }
  }

  if (scored.length === 0) return { matchedIds: [], text: '' };

  scored.sort((a, b) => b.score - a.score || b.ex.priority - a.ex.priority);
  const picked = scored.slice(0, maxExemplars).map(item => item.ex);

  const cards = picked.map((ex, idx) => {
    const sizeLine = options.lockedSize
      ? `画幅: 服从渠道锁定 "${options.lockedSize}"（仅参考以下景别与机位）`
      : `推荐画幅: "${ex.size}"`;
    const lines = [
      `[范例 ${idx + 1}｜${ex.title}]`,
      `- 导演思路: ${ex.directorNote}`,
      `- ${sizeLine}`,
      `- Base.tag 骨架: ${ex.baseTag}`,
    ];
    if (options.nlOn) {
      lines.push(`- Base.nl 示范: ${ex.baseNl}`);
    }
    lines.push(`- 角色分工示范:\n  ${ex.chars.join('\n  ')}`);
    return lines.join('\n');
  });

  const text = [
    '【本楼按需导演范例参考（仅用于学习构图、机位、肢体预算与自然语言组织方式）】',
    '⚠ 铁律：(1) 选帧隔离：先严格按正文 7 档剧情优先级选定要画的瞬间，再对照下方相符范例；未选中的动作直接忽略，绝不为了用范例而强行多选帧！',
    '(2) 事实优先：永远服从正文 0.1 秒瞬时状态（悬停/未接触时留间隙）、角色固定外貌与锁定服装指纹，绝不照抄范例里的外貌、衣物或未发生的接触！',
    '(3) 举一反三：遇到复合新动作时，套用范例中的「离散事实用 tag + 空间/归属/动态用 1-2 句平实 Base.nl + 每人 2 手 1 嘴记账 + 男块精简」方法自由组合。',
    '',
    cards.join('\n\n'),
  ].join('\n');

  return {
    matchedIds: picked.map(p => p.id),
    text,
  };
}
