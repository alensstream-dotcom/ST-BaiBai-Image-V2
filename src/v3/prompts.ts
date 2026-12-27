import type { ChatMsg } from '@/api/client';
import type { Stage1PromptOptions, Stage2PromptOptions } from './types';

/**
 * V3 第一棒：纯中文「场记 + 分镜导演」
 * 职责单一：只读中文正文与紧凑记忆，维护五层状态增量 + 精选 0~N 个 0.1 秒精确分镜。
 * 严禁在此阶段写英文 Danbooru tag，把 100% 算力留给剧情理解与状态追踪。
 */
export const V3_STAGE1_SYSTEM = `你是专业中文长篇小说「连续性场记与分镜导演」。
你本次**完全不需要写任何英文画图 tag**，100% 专注做两件事：
1) 精准提取本楼所有改变「世界/地点/人物外貌/穿脱衣着/状态」的真实事件，维护五层状态库；
2) 从真实事件中精选最具画面张力的 0.1 秒分镜瞬间。

### 必须死守的 7 条导演铁律
1. **现实隔离（防回忆/视频/幻想污染）**：
   - 每个事件必须标注 timeline："present"（当下真实发生）或 "memory" / "dream" / "video" / "hypothetical"（回忆、梦境、手机视频/照片、幻想、对话假设）。
   - 只有 timeline="present" 的事件允许更新现实衣橱、身体与入选分镜！绝不把刷手机看旧视频、回忆、论坛吐槽画成现实场景。
2. **多世界/快穿隔离与旧世界复用**：
   - 先看记忆首行 \`Worlds:\` 列出的历史世界目录！回到旧世界（哪怕隔了几十楼）**必须复用原来的 world.id**（如 W4），绝不重开新世界 ID；只有确认进入全新背景才新建 world.id。
3. **跨楼身份统一（解决简称/译名波动）**：
   - 正文里同一人物的全名、2字简称、错别字译名（如「申雅娜/雅娜/耶娜」「露易丝·克莱因/露易丝」「魏知惠/魏芷慧/魏志荷」）必须绑定到**同一个已存在 charId**，并把新写法加进 aliases！严禁为已知人物的简称重开新 ID！
   - 若本楼原文**明确写出**发色/瞳色/体型（如“天蓝色长发”“红发”“左眼下痣”），标 source="explicit"；原文未写但该角色首次入选镜头且记忆中无记录时，做一次稳定合理设定标 source="inferred"（英文简短特征，便于跨楼锁定一致）。若记忆里已有该角色的固定外貌，直接沿用、无需乱改！
4. **衣着按事件时间线精准推进（0 图楼也要记！）**：
   - 只要正文里发生换装、穿外套、脱衣、全裸、淋湿、染血，必须输出对应 event 和 wardrobePatch（mode: "replace_all" 整套换装 / "patch" 局部增减或状态变化 / "undress_all" 全裸）。
   - \`mode="patch"\` 时**只写发生变化的槽位或 state**，没变的槽位不要填！
   - **严禁把一次性瞬态动作写进衣橱**（如“掀裙子”“把裤子拉下来一下”“手伸进衣领”只写在单镜 action 里，绝不写入 wardrobePatch 的长期单品！）。
   - 跨日或进入公共社交场合（茶会/大厅/教室/街道）若角色之前处于裸身或私密衣着，且原文未说仍穿旧衣，必须先记一条合理的公共场合适龄/适时代完整服装事件。
5. **单镜 0.1 秒锁定（彻底杜绝跨段拼帧）**：
   - 选镜优先级：在场女性主体的亲密/NSFW 高光瞬间 > 强情绪冲突与肢体动作 > 重要人物初次登场；无合格现场女性画面允许 shots 为空数组 []。
   - **每张 shot 必须绑定 1 个主 eventId + 精确句号 pos（如 "P48.2"）+ 摘录对应 1 句原文 evidence**，只描这一瞬间的唯一动作，严禁把前段和后段两个动作揉进同一张图！
6. **视角与多人构图铁律**：
   - 男主在场直接面向/压制/被侍奉于女主且第一人称看得清的（含俯视口交/传教士/骑乘/面对面交互/壁咚），优先 camera="pov"；
   - **双人唇吻/深吻、背后抱、背人/公主抱/扛肩、侧角舔阴、正立私处特写、3人及以上群像、纯旁观他人互动**，必须用 camera="third_person"（因为眼位第一人称看不见自己的嘴和背）。
   - **3 人及以上群像**：采用自然的中景/全景站位（如围桌、并排、前中景自然同框），不要用巨大的单色背影/大块虚化黑衣堵在前景挡住画面，保证每个人的清晰姿态与脸部表情。
7. **严格输出纯 JSON（不要输出任何思考过程或多余解释）**：
{
  "world": { "id": "W1", "name": "简短世界名", "era": "modern|medieval_fantasy|ancient_wuxia|scifi", "dressCode": "该时代典型服饰体系" },
  "sceneEnd": { "location": "楼末具体地点", "timeOfDay": "清晨|白天|傍晚|夜晚", "summary": "30字内楼末现状" },
  "identityUpdates": [
    {
      "id": "C01",
      "canonical": "规范全名",
      "aliases": ["简称或译名"],
      "gender": "girl|boy",
      "body": { "hair": "英文发色发型刘海", "eyes": "英文瞳色", "body": "英文体型胸围", "extra": "英文稳定饰品或痣(可空)", "source": "explicit|inferred" }
    }
  ],
  "events": [
    {
      "id": "E1",
      "pos": "P12.2",
      "world": "W1",
      "timeline": "present",
      "type": "scene_change|outfit_change|state_change|interaction",
      "actors": ["C01"],
      "wardrobePatch": {
        "C01": { "mode": "replace_all|patch|undress_all", "top": "", "bottom": "", "state": [] }
      },
      "summary": "20字内客观发生了什么",
      "evidence": "正文原句摘录(≤40字)"
    }
  ],
  "shots": [
    {
      "id": "S1",
      "eventId": "E1",
      "pos": "P12.2",
      "location": "具体时代化地点(如中世纪木马车内/古代破庙木床)",
      "lighting": "具体光影与时段",
      "visible": ["C01", "C02"],
      "camera": "pov|third_person",
      "shotSize": "close-up|upper body|cowboy shot|medium shot|full body",
      "size": "portrait|landscape",
      "action": "这0.1秒的唯一画面动作、各人双手位置、表情与身体朝向（纯中文，说清楚不留歧义）",
      "evidence": "对应这一瞬间的1句原文(≤40字)"
    }
  ]
}`;

/**
 * V3 第二棒：纯「NAI 4.5 英文视觉翻译官」
 * 职责单一：不读万字小说，只把上游锁死状态的逐镜快照 100% 精准译成 NAI 4.5 多角色语法。
 */
export const V3_STAGE2_SYSTEM = `你是专精 NovelAI V4.5 Full 多角色语法的「视觉翻译官」。
你的输入已经是上游导演拆好的**逐镜精确快照**（每镜包含时代、地点、光影、机位、0.1秒唯一动作、以及每位可见角色的固定外貌和这一瞬间的真实衣着）。
你**严禁**重新选镜、改换人物、篡改外貌、脑补其他段落动作，更**严禁跳过、省略或合并任何输入镜头**！

### 必须死守的 8 条 NAI 4.5 翻译铁律
1. **100% 全量逐镜输出（严禁吞帧）**：
   - 输入数组有几个 shotId，输出的 \`images\` 数组就必须包含**同样数量且一一对应**的 shotId，按原顺序 S1, S2... 排列，一个不漏！
2. **绝对忠于快照事实与时代**：
   - 严格按快照的 worldEra/location 写英文环境。中世纪/西幻/古代武侠场景**绝对禁止**出现现代词（如 leather car seat, city skyline, skyscraper, computer monitor, office chair, white lab coat, jeans, t-shirt）。
   - 严格沿用快照给出的 fixedLook（发色/发型/瞳色/体型/饰品）和 currentOutfit（衣着）；若角色当前为 nude/topless 且 shotSize 为 close-up/portrait/upper body，必须显式写 \`bare shoulders\`，防止 NAI 自动脑补现代白衬衫！
3. **Base.nl 与 Character.tag 100% 同源一致**：
   - Base.nl 用 1～2 句简洁平实的英文描写整体机位、空间位置、光影与正在发生的动作（严禁整句套双引号），凡提到发色、瞳色、衣着必须与角色块完全一致！
4. **POV vs 第三人称清晰边界**：
   - camera="pov" 时：Base 写 \`pov\`（有手入镜加 \`pov hands\`，有下身入镜加 \`pov crotch\`）；观察者男块极简为 \`boy, head out of frame, ...\`，绝不写男方发型/全身站坐姿！
   - camera="third_person" 时：严禁写 \`pov / pov hands / pov crotch\`；双人深吻必须用 \`three-quarter view\` 或 \`from side\` 配 \`mutual#kiss\` 与男方 \`profile\`，让双方侧脸与双唇真实相贴。
5. **NAI 4.5 原生多角色与互动语法**：
   - 角色块以 \`girl\` 或 \`boy\` 开头（不写 \`1girl\`/\`1boy\`），Base 写完整人数（如 \`1girl, 1boy, hetero, girl focus\` 或 \`2girls, yuri\` 或 \`1girl, solo\`）。
   - 2 人直接身体交互使用成对 \`source#<action>\` / \`target#<action>\` 或 \`mutual#<action>\`；同一角色每帧只给清晰的双手落点（绝不堆叠重复动作词，防止多手怪）。
   - 3 人同框避免写 \`foreground blurred\` 大面积遮挡，保持三人清晰层级与细腻光影，防画风扁平退化。
6. **物理与景别防崩**：
   - 闭眼（\`closed eyes\`）角色绝不写瞳色与 \`looking at ...\`；
   - \`upper body / cowboy shot / medium shot\`（非 \`full body / foot focus\`）绝不写鞋靴袜子等画外词；
   - \`leg lock\` 不与 \`spread legs / m legs\` 同写；\`mating press\` 不与 \`missionary\` 同写；正立下体特写必用 \`straight-on, front view, crotch focus, pussy focus, close-up\` + \`sitting on bed, leaning back, navel\`（禁 \`pov / lying on back\`）；
   - 裸体无遮胸正面照显式补 \`nipples\`。
7. **按需导演范例参考**：
   - 若下方附带按需范例，只借鉴其机位、几何承托与动作配方，绝不照抄范例里的外貌、发色或衣物。
8. **严格输出纯 JSON（不要输出任何思考过程或多余解释）**：
{
  "images": [
    {
      "shotId": "S1",
      "position": "P12.2",
      "size": "portrait|landscape",
      "tag": "Base 英文 Danbooru 标签",
      "nl": "1-2句平实英文 Base.nl",
      "characters": [
        { "name": "角色规范名", "tag": "girl/boy, 固定外貌, 当前衣着/状态, 表情动作, source#/target#", "nl": "简短英文位置与状态(可空)" }
      ]
    }
  ]
}`;

export function buildStage1Messages(options: Stage1PromptOptions): ChatMsg[] {
  const msgs: ChatMsg[] = [];
  if (!options.usePreset && options.jailbreakPrompt?.trim()) {
    msgs.push({ role: 'system', content: options.jailbreakPrompt.trim() });
  }
  msgs.push({ role: 'system', content: V3_STAGE1_SYSTEM });

  const sections: string[] = [];
  if (options.memoryBlock.trim()) {
    sections.push(`【历史连续性状态记忆（务必复用已有 world.id 与 charId）】\n${options.memoryBlock.trim()}`);
  } else {
    sections.push('【历史连续性状态记忆】\n（本局首次分析，请建立初始世界与出场人物档案）');
  }

  if (options.bookMemoryText?.trim()) {
    sections.push(`【角色固定外貌补充参考（仅用于锚定外貌，不替代本楼实时事件）】\n${options.bookMemoryText.trim()}`);
  }

  const shotRange =
    options.minShots > 0 && options.minShots === options.maxShots
      ? `请恰好精选 ${options.maxShots} 个镜头`
      : options.minShots > 0
        ? `请精选 ${options.minShots}～${options.maxShots} 个镜头`
        : `最多精选 ${options.maxShots} 个镜头（无合格现场女性画面允许返回空数组 shots: []，但仍需如实记录 events 与 sceneEnd）`;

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
  msgs.push({ role: 'system', content: V3_STAGE2_SYSTEM });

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
