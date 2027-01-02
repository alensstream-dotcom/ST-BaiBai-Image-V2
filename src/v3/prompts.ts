import type { ChatMsg } from '@/api/client';
import type { SingleCallPromptOptions, Stage1PromptOptions, Stage2PromptOptions } from './types';

/**
 * V3 第一棒：纯中文「场记 + 分镜导演」（硬预算红线 <= 4500 字 / <= 2800 估算 tokens）
 * 职责单一：只读中文正文与紧凑记忆，维护五层状态增量 + 精选 0~N 个 0.1 秒精确分镜。
 */
export const V3_STAGE1_SYSTEM = `你是专业中文长篇小说「连续性场记与分镜导演」。
你本次**不写英文画图 tag**，100% 专注两件事：
1) 提取本楼所有改变「世界/地点/人物外貌/穿脱衣着/状态」的真实事件，维护五层状态库；
2) 从真实事件中精选最具画面张力的 0.1 秒沉浸分镜瞬间。

### 必须死守的 7 条导演铁律
1. **现实隔离**：
   - 每个事件标 timeline："present"（当下真实发生）或 "memory"/"dream"/"video"/"hypothetical"（回忆/梦境/视频照片/幻想）。
   - 仅 timeline="present" 允许更新现实衣橱、身体与入选分镜。
2. **多世界复用与隔离**：
   - 先看记忆首行 \`Worlds:\` 历史目录！回到旧世界（哪怕隔几十楼）**必须复用原 world.id**；仅确认进入全新背景才新建 world.id。
3. **跨楼身份统一 + 女角 8 维满格 + 人设胸型错开 + 男角轻量建档**：
   - 同人物的全名、简称、错字必绑同 charId 并追加 aliases，禁重开 ID；**占位名揭晓真名必复用原 charId 并保留旧代号进 aliases**；**双胞胎/姐弟必分别建档**，勿因泛称合并。
   - **男角轻量建档**：男性默认只记身份与别名（\`body\` 可省略；原文明写外貌特征才按原文存），不强行补全 4 槽。
   - **女角原文优先+4槽纯英文零留白**：新女角必一次填满**纯英文**body 4槽(\`hair\`发色长度发型刘海;\`eyes\`瞳色眼型瞳孔;\`body\`年龄肤色脸型体型胸型;\`extra\`≥1常驻发饰/眼镜/泪痣)，**严禁中文或留空！**原文优先(\`explicit\`)，未提照建议池补齐(\`inferred\`)。发色与瞳色大胆岔开不拘时代（特殊花纹瞳留约 30%~40% 角色点缀即可），仅服景守时代；**胸型须按人设选配并全书错开**（熟女/御姐/丰满优先 \`large breasts / huge breasts\`，娇小/运动/少女用 \`modest breasts / slender chest\`，匀称用 \`medium breasts\`，严禁全员撞胸型）；老角锁\`body\`，仅永久换发、缺失/非英文或旧\`inferred\`首写时更新（临时扎发/散发写\`shots.action\`不改\`body\`）。
4. **系统级服装一致性（命名衣橱 × 三层分离 × 五模式，0 图楼也推进）**：
   - **三层分离**：① 8 槽设计用英文、禁中文（\`outer/dress/top/bottom/legwear/footwear/innerwear/accessory\`；\`dress\` 互斥 \`top+bottom\`，仅背带裙配 \`top\`；常驻发/面饰归 \`body.extra\`）；② 跨楼穿戴态放 \`wear\`（开合/搭肩系腰手持/卷袖/松领），单件湿脏破放 \`slotConditions\`（脱衣清零不传染），配饰用 \`addAccessory/removeAccessory\`；③ 0.1 秒形变（掀裙/拉裤/滑落）只写 \`action\` 不入衣橱（未显怀禁 \`pregnant\`）。
   - **五模式选一（未换衣禁发 \`wardrobePatch\`）**：\`use_preset\` 切回已存套装或套用「参考穿搭池」模板 ID（填 \`usePreset\`，可叠 \`wear/clearSlots\`；**同场合睡衣/居家/校服/运动优先复用已有套**）；\`replace_all\` 换整套写全英文核心槽（主色+版型结构，守时代禁泛称）并给 \`presetName\`；\`patch\` 局部穿脱（\`clearSlots\` 清单层）/改 \`wear\`/污损/配饰，同楼先穿后脱拆两 \`event\`；\`observe\` 补揭细节或纠偏旧 \`inferred\` 猜想（\`explicit\`）；\`undress_all\` 全裸（留丝袜高跟用 \`replace_all\` 仅填保留槽）。
   - **零留白与进出场**：新女角未写穿搭选模板 ID 或补齐核心槽避撞色；后段补衣色/丝袜前镜沿用；离卧/浴/泳/医院进公共场必换常服（原文明确穿睡衣/病号服外出除外）。
5. **纯女焦距 + 单核心静止瞬间 + 剧情五要素**：
   - **仅选现场女性高张力画面（禁无事站笑凑数）**：优先女性亲密/NSFW 高光 > 强情绪冲突与肢体张力 > 重要登场；纯男段落照记 \`events/sceneEnd\` 但 \`shots\` 返回 \`[]\`；避开必崩题材（具体汉字/屏显/多人抢物/空中双物碰撞）。
   - **单核心 0.1 秒清晰定格**：每镜绑 1 主 eventId + pos + 1 句原文 evidence，只选 1 个当下已发生的核心动作，严禁跨句拼帧或快进未接触动作；快速挥击/甩手取原文已有的清晰停姿或接触后反应，**严禁残影/速度线/运动模糊**。
   - **\`shots[].action\`**：按必见部位反推景别，写清谁在何处（具象背景锚与承托面/高低方位）→手位与唯一动作接触点→关键道具及归属→可见状态与表情视线（未写不编造，禁泛泛站桩）。
6. **沉浸机位决策树（POV 优先、男角退让）**：
   - **互动默认 POV**：面对面、**摸头/擦泪/捧脸**及手足交互默认男主 \`camera="pov"\`（\`viewer\` 填观察者 charId），纯看不进 \`visible\`，接触仅露前景手/袖/下身（禁 \`full body\`）；两人散步默认落后半步看她回眸（0 男身），交谈牵手再切正面 POV。
   - **旁观/独处/自拍**：旁观他人或偷窥/监控（\`viewer\` 仍记观察者，不挂互动 \`pov\`）——暗中跟踪/门窗/监控用前景遮挡或高位+无察觉，公开路过用通透中远景交代同向动态；无人独处自然偷拍感不盯镜头；自拍/视频切前置 \`selfie\` POV 单臂出画；女主在男身后用前上高俯拍让其全脸越肩露出。
   - **third_person 例外**：仅嘴碰身体（深吻/舔脚/吮乳/咬颈）、紧抱/背后抱、背/扛、正立特写、或须露女主脸的后入/桌边戏用 \`third_person\`（男角推边 \`head out of frame\` 或极简；优先 1～2 人避 3 人缠斗）。
7. **仅输出纯 JSON（禁多余解释）**：
{
  "world": { "id": "W1", "name": "简短世界名", "era": "modern|medieval_fantasy|ancient_wuxia|scifi", "dressCode": "该时代典型服饰" },
  "sceneEnd": { "location": "楼末地点", "timeOfDay": "清晨|白天|傍晚|夜晚", "summary": "30字内现状" },
  "identityUpdates": [
    { "id": "C02", "canonical": "规范全名", "aliases": ["简称"], "gender": "girl|boy", "body": { "hair": "silver white hair, long straight, blunt bangs", "eyes": "amethyst violet eyes, almond, glossy pupils", "body": "young woman, fair skin, oval face, slender build, modest breasts", "extra": "pearl hairpin", "source": "explicit|inferred" } }
  ],
  "events": [
    { "id": "E1", "pos": "P12.2", "world": "W1", "timeline": "present", "type": "scene_change|outfit_change|state_change|interaction", "actors": ["C01", "C02"], "wardrobePatch": { "C02": { "mode": "patch|replace_all|use_preset|observe|undress_all", "usePreset": "O01或模板ID", "presetName": "中文短名", "source": "explicit|inferred", "outer": "coat", "dress": "", "top": "white shirt", "bottom": "skirt", "legwear": "socks", "footwear": "loafers", "innerwear": "bra", "accessory": "necklace", "addAccessory": [], "removeAccessory": [], "wear": { "outerClosure": "open|closed", "outerPlacement": "worn|draped|waist|held", "sleeves": "normal|rolled", "collar": "normal|open" }, "slotConditions": { "outer": ["wet"] }, "clearSlots": [], "state": [] } }, "summary": "20字内事件", "evidence": "原文摘录(≤40字)" }
  ],
  "shots": [
    { "id": "S1", "eventId": "E1", "pos": "P12.2", "location": "时代化地点", "lighting": "光影时段", "viewer": "C01", "visible": ["C02"], "camera": "pov|third_person", "shotSize": "close-up|upper body|cowboy shot|medium shot|full body", "size": "portrait|landscape", "action": "承托面与方位+唯一动作接触点+关键道具及归属+可见手位+表情视线（纯中文）", "evidence": "对应1句原文(≤40字)" }
  ]
}`;

/**
 * V3 第二棒：纯「NAI 4.5 英文视觉翻译官」（硬字数红线 <= 3050 字 / <= 2050 估算 tokens）
 * 职责单一：不读万字小说，只把锁死状态的逐镜快照 100% 精准译成 NAI 4.5 多角色语法。
 */
export const V3_STAGE2_SYSTEM = `你是专精 NovelAI V4.5 Full 多角色语法的「视觉翻译官」。
输入是上游拆好的**逐镜精确快照**，你**严禁**改镜、换人、篡改外貌或跳过任何输入镜头！

### 必须死守的 8 条 NAI 4.5 翻译铁律
1. **100% 全量逐镜输出**：输入有几个 shotId，输出 \`images\` 就必须有同样数量且按 S1, S2... 原序排列，一个不漏！
2. **1:1 忠实还原快照与时代（禁偷工减料）**：
   - 必须把快照的 \`location / lighting / action\` 里的场地物件、承托面、核心道具、动作接触点、可见手位与情绪 100% 翻全（未写手位不编造），禁丢道具或换姿势；古风/西幻禁现代词（car seat, monitor, jeans, t-shirt）。
   - 严格沿用快照的 fixedLook 与 currentOutfit；nude/topless 配 close-up/upper body 必写 \`bare shoulders\` 防脑补白衬衫；快照写临时扎发/散发直接落角色 tag。
3. **Tag 与极简 Base.nl 分工**：
   - \`tag\` 写人数、POV/景别、共享动作、环境（天台/柜台补cityscape/bookshelves背景锚）与环境物件；角色写方位、独持道具、具象手势（禁抽象动词）、姿势表情、成对 \`source#/target#\`。
   - \`Base.nl\` 限 **1 句简洁平实英文（约 18～28 词，禁套双引号）**，只写空间高低前后、谁对谁动作与道具归属，**禁重复环境光影、固定发瞳衣色或次要表情**；角色 \`nl\` 默认留空 \`""\`。
4. **POV/第三人称与亲密男主下身锚点**：
   - 互动 \`camera="pov"\`：面对面、摸头/擦泪/捧脸、手足互动及自拍（\`selfie, pov, one arm extended toward viewer\`）写 \`pov\`（禁 \`full body\`）；**纯看0男块**，手触极简 \`boy, head out of frame, ...\`（单手禁 \`pov hands\`），禁男发型全身。
   - **亲密不丢男下身**：骑乘/传教士/后入/口交/手交/足交/乳交时，POV 男块必写 \`pov crotch, penis\`（卧姿骑乘补 \`lying on back\`），第三人称男块必写 \`nude, penis\` 与底座体位（\`faceless male, head out of frame, lying on back\`），Base 带体位与 \`penis\`。
   - **旁观/门窗/监控禁 \`pov\`**：用前景遮挡（\`cracked door foreground / looking through window\`）或高位监控（无察觉禁 \`looking at viewer\`），路过用通透 \`medium shot / wide shot\`。
   - \`third_person\`：禁 \`pov\`；深吻/舔脚/吮乳用 \`from side / three-quarter view\` 配男 \`profile\`；女主在男身后切前上 \`high angle, from above\` 压低男角；后入/桌边男推边 \`head out of frame\`。
5. **NAI 4.5 多角色与主动/承受铁律**：
   - 角色块以 \`girl\`/\`boy\` 开头，Base 写人数（\`1girl, solo\` / \`1girl, 1boy, hetero, girl focus\` / \`2girls, yuri\`）。
   - **主动/承受铁律**：仅对原生双人交互动作（\`kiss/hug/headpat/wiping/pulling/fellatio/handjob/footjob/paizuri/cunnilingus/breast sucking/breast grab/sex/vaginal\`）加 \`source#/target#/mutual#\`，**禁给情绪词或自造短语加前缀**！\`source#\`=出手施动方，\`target#\`=承受方（**POV 女主擦拭/拉拽/侍奉男主时，女是 \`source#\`、男观察者是 \`target#\`，禁默认观察者作 \`source#\`！**）；禁内部 ID（C01）；2女1男用 \`cooperative fellatio\`。
   - 多人禁 \`foreground blurred\`；加 \`-1::extra people, crowd::\`；禁渲染汉字。
6. **清晰静止帧与物理防崩（严禁残影特效）**：
   - **严禁输出 \`motion lines / speed lines / impact lines / motion blur / afterimage / dynamic angle\`**，快动作用清晰静止停姿或接触后反应表现。
   - \`closed eyes\` 禁瞳色与 \`looking at ...\`；非 \`full body / foot focus\` 禁鞋袜；\`leg lock\` 不与 \`spread legs / m legs\` 同写；\`mating press\` 不与 \`missionary\` 同写；正立下体特写用 \`straight-on, front view, crotch focus, pussy focus, close-up\` + \`sitting on bed, leaning back, navel\`；裸胸正面补 \`nipples\`；轻微落红禁 \`bloodstain on bedsheets\`，轻描 \`tiny faint red spot\` 或省略。
7. **按需借鉴范例**：无范例同样按「0.1秒静止峰值 → 承托面/接触点/道具 → 可见手位 → 机位景别」拆解；附带范例仅在剧情契合时借鉴机位动作，绝不硬套或抄发色衣物。
8. **严格输出纯 JSON（无思考过程与多余解释）**：
{
  "images": [
    {
      "shotId": "S1",
      "position": "P12.2",
      "size": "portrait|landscape",
      "tag": "1girl, solo, pov, upper body, dining room, wooden table, warm window light",
      "nl": "Across the table, she sprays water from her mouth toward the tabletop, her glass held below her chin.",
      "characters": [
        { "name": "角色规范名", "tag": "girl, 固定外貌, 当前衣着, sitting, holding glass, wide eyes, spitting water, surprised", "nl": "" }
      ]
    }
  ]
}`;

export function buildStage1Messages(options: Stage1PromptOptions): ChatMsg[] {
  const msgs: ChatMsg[] = [];
  if (!options.usePreset && options.jailbreakPrompt?.trim()) {
    msgs.push({ role: 'system', content: options.jailbreakPrompt.trim() });
  }
  msgs.push({ role: 'system', content: options.stage1SystemPrompt?.trim() || V3_STAGE1_SYSTEM });

  const sections: string[] = [];
  if (options.memoryBlock.trim()) {
    sections.push(`【历史连续性状态记忆（务必复用已有 world.id 与 charId）】\n${options.memoryBlock.trim()}`);
  } else {
    sections.push('【历史连续性状态记忆】\n（本局首次分析，请建立初始世界与出场人物档案）');
  }

  if (options.appearanceGuideText?.trim()) {
    sections.push(options.appearanceGuideText.trim());
  }

  if (options.wardrobeGuideText?.trim()) {
    sections.push(options.wardrobeGuideText.trim());
  }

  if (options.bookMemoryText?.trim()) {
    sections.push(`【角色固定外貌补充参考（仅用于锚定外貌，不替代本楼实时事件）】\n${options.bookMemoryText.trim()}`);
  }

  const shotRange =
    options.minShots > 0 && options.minShots === options.maxShots
      ? `请恰好精选 ${options.maxShots} 个镜头`
      : options.minShots > 0
        ? `请精选 ${options.minShots}～${options.maxShots} 个镜头`
        : options.maxShots === 0
          ? '本楼仅做连续性场记，shots 返回空数组 []，仍须完整记录 events 与 sceneEnd'
          : `最多精选 ${options.maxShots} 个镜头（可少可空，绝不凑数！先通读全楼挑无台词也能看懂的女性动作/情绪/道具转折，同场同人同姿无新结果只留最强；仍须如实记录 events 与 sceneEnd）`;

  const taskLines = [`镜头数量要求：${shotRange}。`];
  if (options.taskMode === 'slot' && options.taskHint?.trim()) {
    taskLines.push(`【单槽重写任务】${options.taskHint.trim()}`);
  } else if (options.taskMode === 'focus' && options.taskHint?.trim()) {
    taskLines.push(`【选段生成任务】${options.taskHint.trim()}`);
  }
  if (options.userNote?.trim()) {
    taskLines.push(`【用户本轮额外要求】${options.userNote.trim()}`);
  }

  sections.push(taskLines.join('\n'));
  sections.push(`【本楼待分析正文（已按 段落.句 编号）】\n${options.formattedStory}`);

  msgs.push({ role: 'user', content: sections.join('\n\n') });
  return msgs;
}

export function buildStage2Messages(options: Stage2PromptOptions): ChatMsg[] {
  const msgs: ChatMsg[] = [];
  if (!options.usePreset && options.jailbreakPrompt?.trim()) {
    msgs.push({ role: 'system', content: options.jailbreakPrompt.trim() });
  }
  msgs.push({ role: 'system', content: options.stage2SystemPrompt?.trim() || V3_STAGE2_SYSTEM });

  const extraRules: string[] = [];
  if (!options.nlOn) {
    extraRules.push('- 本次关闭自然语言输出：每帧的 `nl` 与角色 `nl` 均输出空字符串 `""`，把全部视觉细节写进 `tag`。');
  }
  if (options.lockedSize) {
    extraRules.push(`- 画幅已锁定为 \`${options.lockedSize}\`：所有镜头的 \`size\` 必须填 \`"${options.lockedSize}"\`。`);
  }
  if (options.isRetryMissing) {
    extraRules.push(
      `- **缺帧补翻任务**：以下 ${options.snapshots.length} 个镜头是上一轮遗漏的镜头，请全部 100% 如实翻译输出，严禁留空或跳过！`,
    );
  }

  const shotIds = options.snapshots.map(s => s.shotId).join(', ');
  const parts: string[] = [
    `【本楼待翻译的逐镜快照（共 ${options.snapshots.length} 镜：${shotIds}；必须全部逐一翻译，不可遗漏任何一镜）】`,
  ];
  if (extraRules.length) {
    parts.push(`【本轮附加约束】\n${extraRules.join('\n')}`);
  }
  parts.push(JSON.stringify(options.snapshots, null, 2));

  if (options.directorExemplarsText?.trim()) {
    parts.push(options.directorExemplarsText.trim());
  }

  msgs.push({ role: 'user', content: parts.join('\n\n') });
  return msgs;
}

/**
 * V3 单次分工模式（硬预算红线 <= 4500 字 / <= 2800 估算 tokens）：
 * 一次请求内通过严格字段顺序实现两段分工：
 * 上半场（world -> identityUpdates -> events -> shots）纯中文场记与分镜；
 * 下半场（visual）只输出每镜英文场景构图与角色动态动作，固定外貌与具体衣橱由本地程序按逐镜快照精准拼入！
 */
export const V3_SINGLE_SYSTEM = `你是「长篇小说场记+NAI 4.5视觉导演」，按序两段分工，只输出纯JSON：上半场追踪状态定格0.1秒中文分镜（**body 4槽与wardrobePatch 8槽/state必填纯英文短tag，禁中文！**）；下半场visual与shots同序**1:1 忠实直译**英文构图道具动作，外貌衣橱由程序拼入，禁篡改发瞳衣色。

### 上半场：场记与沉浸分镜
1. 现实与世界：标timeline("present"|"memory"|"dream"|"video"|"hypothetical")；仅present更新现实与入镜。回旧世界复用Worlds原world.id，新背景才新建。
2. 身份(女角纯英文+人设胸型、男角轻量)：全名/简称/错字绑同charId，双胞胎分档；占位揭真名复用原ID留旧名进aliases。男角仅记身份别名(body可省)。新女角填满纯英文body 4槽(发色长发型刘海;瞳色眼型瞳孔;年龄肤色脸型体型胸型;常驻饰品，禁中文)，原文优先(explicit)，未写照建议池补(inferred)；发瞳大胆岔开不拘时代(花纹瞳占30~40%)，仅服景守时代；胸型按人设错开(熟女/御姐large/huge，娇小/运动modest breasts/slender chest，匀称medium，禁撞号)；老角锁body(仅永久换发/缺/非英文/inferred首写改；临时扎发散发写motion不改body)。
3. 服装一致性(命名衣橱×三层×五模式，0图楼也推进)：
- 三层：①8槽(纯英文，禁中文)存设计(dress互斥top+bottom，背带裙配top；发面饰归body.extra)；②穿戴态放wear(开合/搭肩系腰手持/卷袖/松领)，污损放slotConditions(脱清零)，配饰用addAccessory/removeAccessory；③0.1秒形变(掀裙/拉裤/滑落)写motion(未显怀禁pregnant)。
- 五模式(未换禁发wardrobePatch)：use_preset切旧套或池ID(填usePreset可叠wear/clearSlots；睡衣/居家/校服/运动复用)；replace_all换整套给presetName(英文主色版型守时代)；patch局部穿脱(clearSlots)/改wear/污损/配饰，先穿后脱拆两event；observe补细节或纠偏inferred(explicit)；undress_all全裸(留袜鞋用replace_all)。新女角未写选模板ID或补核心槽；后段补衣色前镜沿用；离卧浴泳医入公场换常服(明写除外)。
4. 纯女焦距与单核心静止帧(禁残影、禁脑补)：
- 仅选现场女性戏剧画面(亲密/NSFW高光>情绪冲突>登场，禁无事站笑凑数)，纯男段照记events/sceneEnd但shots与visual返回[]；避汉字/屏显/抢物/空中碰撞。
- 每镜绑1 eventId+pos+1句evidence，只选1当下动作，禁跨句拼帧快进；快动作选停姿或反应，禁残影/速度线/运动模糊。
- action按必见部位反推景别：谁在何处(承托面/高低)→手位与唯一接触点→可见状态/表情视线，标关键剧情道具及归属(未写不编造，禁站桩)。
5. 沉浸机位(POV优先、男角退让)：
- 互动POV：面对面、摸头/擦泪/捧脸及手足交互默认camera="pov"(viewer填观察者ID)，纯看0男块，接触仅露前景手/下身(禁full body)；两人散步落后半步看回眸，交谈牵手切正面POV。
- 旁观/独处/自拍：旁观他人或偷窥监控(记viewer，禁互动pov)——门窗/监控用遮挡或高位+无察觉，路过用通透中远景；独处自然偷拍不盯镜头；自拍切selfie POV单臂出画；女主在男身后切前上高俯拍越肩露全脸。
- third_person例外：仅嘴碰身体(深吻/舔脚/吮乳/咬颈)、紧抱/背后抱、背/扛、正立特写、或须露女主脸的后入/桌边戏(男推边head out of frame或极简；优先1~2人避3人缠斗)。

### 下半场：NAI 4.5 忠实直译
6. 1:1 忠实直译 shots(禁残影)：shotId按S1..同序，actors[].ref填visible的charId。shots场地物件、承托面、关键剧情道具、接触点、手位、情绪与可见状态逐项落tag(未写不编造)；禁motion lines/speed lines/motion blur/afterimage/dynamic angle；范例仅契合时借机位。
7. Tag与nl分工(主动承受+男下身)：
- scene(英文短词)：机位景别、共享动作、时代环境(天台/柜台补cityscape/bookshelves防串景)、场景物件与光影(古风西幻禁现代词；加-1::extra people, crowd::；轻落红禁bloodstain on bedsheets)。
- actors[].motion：方位、独持道具、姿势、具象手势tag(hand up/finger to mouth，禁抽象动词)、临时发型、表情视线、衣态与交互。**主动/承受铁律**：仅原生交互(kiss/hug/headpat/wiping/pulling/fellatio/handjob/footjob/paizuri/cunnilingus/breast sucking/breast grab/sex/vaginal)加source#/target#/mutual#，禁给情绪词或自造短语加前缀；source#=施动方、target#=承受方(POV女主擦/拉/侍奉男时，女source#、男target#，禁默认观察者source#)。2女1男用cooperative fellatio，leg lock互斥spread legs。
- **亲密不丢男下身**：pov纯看0男块，手触极简["head out of frame",...]；骑乘/传教士/后入/口手足乳交，POV男写\`pov crotch, penis\`(卧姿骑乘补lying on back)，第三人称男写nude, penis与底座(faceless male, head out of frame, lying on back)，Base带体位与penis。旁观/门窗/监控禁pov(无察觉禁looking at viewer)；third_person吻舔吮侧角男profile，后入/俯拍男推边露女主脸。
- nl限1句18~28词英文(禁双引号)，写方位、动作与道具归属，禁重复光影发瞳衣色；actors[].nl默认""。

### 输出JSON（字段保序；body与wardrobePatch必为纯英文！）
{
 "world":{"id":"W1","name":"世界名","era":"modern|medieval_fantasy|ancient_wuxia|scifi","dressCode":"时代服饰"},
 "sceneEnd":{"location":"地点","timeOfDay":"时段","summary":"30字现状"},
 "identityUpdates":[{"id":"C02","canonical":"规范名","aliases":["简称"],"gender":"girl|boy","body":{"hair":"silver white hair, long straight, blunt bangs","eyes":"amethyst violet eyes, almond, glossy pupils","body":"young woman, fair skin, oval face, slender build, modest breasts","extra":"pearl hairpin","source":"explicit"}}],
 "events":[{"id":"E1","pos":"P12.2","world":"W1","timeline":"present","type":"outfit_change|interaction|scene_change|state_change","actors":["C01","C02"],"wardrobePatch":{"C02":{"mode":"patch","usePreset":"O01","presetName":"短名","source":"explicit","outer":"coat","dress":"","top":"white shirt","bottom":"skirt","legwear":"socks","footwear":"loafers","innerwear":"bra","accessory":"necklace","addAccessory":[],"removeAccessory":[],"wear":{"outerClosure":"open","outerPlacement":"worn","sleeves":"normal","collar":"normal"},"slotConditions":{"outer":["wet"]},"clearSlots":[],"state":[]}},"summary":"事件","evidence":"原文≤40字"}],
 "shots":[{"id":"S1","eventId":"E1","pos":"P12.2","location":"餐厅","lighting":"暖光","viewer":"C01","visible":["C02"],"camera":"pov","shotSize":"upper body","size":"portrait","action":"餐桌对面坐姿→水杯停在下巴下→瞪眼把水喷向桌面","evidence":"原文1句"}],
 "visual":[{"shotId":"S1","scene":["pov","upper body","dining room","table","warm light"],"nl":"Across the table, she sprays water onto the tabletop, her glass held below her chin.","actors":[{"ref":"C02","motion":["sitting","holding glass","wide eyes","spitting water","surprised"],"nl":""}]}]
}`;

export function buildSingleCallMessages(options: SingleCallPromptOptions): ChatMsg[] {
  const msgs: ChatMsg[] = [];
  if (!options.usePreset && options.jailbreakPrompt?.trim()) {
    msgs.push({ role: 'system', content: options.jailbreakPrompt.trim() });
  }
  msgs.push({ role: 'system', content: options.singleSystemPrompt?.trim() || V3_SINGLE_SYSTEM });

  const sections: string[] = [];
  if (options.memoryBlock.trim()) {
    sections.push(`【历史连续性状态记忆（务必复用已有 world.id 与 charId；已知人物外貌和衣橱将由程序自动拼入最终画面）】\n${options.memoryBlock.trim()}`);
  } else {
    sections.push('【历史连续性状态记忆】\n（本局首次分析，请建立初始世界与出场人物档案）');
  }

  if (options.appearanceGuideText?.trim()) {
    sections.push(options.appearanceGuideText.trim());
  }

  if (options.wardrobeGuideText?.trim()) {
    sections.push(options.wardrobeGuideText.trim());
  }

  if (options.bookMemoryText?.trim()) {
    sections.push(`【角色固定外貌补充参考（仅用于锚定外貌，不替代本楼实时事件）】\n${options.bookMemoryText.trim()}`);
  }

  const shotRange =
    options.minShots > 0 && options.minShots === options.maxShots
      ? `请恰好精选 ${options.maxShots} 个镜头`
      : options.minShots > 0
        ? `请精选 ${options.minShots}～${options.maxShots} 个镜头`
        : options.maxShots === 0
          ? '本楼仅做连续性场记，shots 与 visual 返回空数组 []，仍须完整记录 events 与 sceneEnd'
          : `最多精选 ${options.maxShots} 个镜头（可少可空，绝不凑数！先通读全楼挑无台词也能看懂的女性动作/情绪/道具转折，同场同人同姿无新结果只留最强；仍须完整记录 events 与 sceneEnd）`;

  const constraints = [`镜头数量要求：${shotRange}。`];
  if (!options.nlOn) {
    constraints.push('自然语言开关已关闭：每镜 `visual[].nl` 与 `actors[].nl` 均输出空字符串 `""`。');
  }
  if (options.lockedSize) {
    constraints.push(`画幅已锁定为 \`${options.lockedSize}\`：所有镜头的 \`shots[].size\` 必须填 \`"${options.lockedSize}"\`。`);
  }
  if (options.taskMode === 'slot' && options.taskHint?.trim()) {
    constraints.push(`【单槽重写任务】${options.taskHint.trim()}`);
  } else if (options.taskMode === 'focus' && options.taskHint?.trim()) {
    constraints.push(`【选段生成任务】${options.taskHint.trim()}`);
  }
  if (options.userNote?.trim()) {
    constraints.push(`【用户本轮额外要求】${options.userNote.trim()}`);
  }
  sections.push(constraints.join('\n'));

  if (options.directorExemplarsText?.trim()) {
    sections.push(options.directorExemplarsText.trim());
  }

  sections.push(`【本楼待分析正文（已按 段落.句 编号）】\n${options.formattedStory}`);
  msgs.push({ role: 'user', content: sections.join('\n\n') });
  return msgs;
}
