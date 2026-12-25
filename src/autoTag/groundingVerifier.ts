import type { ChatMsg } from '@/api/client';
import type { TargetSegment } from '@/autoTag/clean';
import { lintAndFixFrame, type ImageCharacterPrompt, type ImageInsertion } from '@/autoTag/protocol';
import type { Orientation } from '@/backends/size';

/**
 * 为单张候选图切片出「严格截至锚点 P#」的局部原文窗口，物理隔绝 P# 之后的剧透段落（A06）。
 * - 始终保留 P1 的前 260 字作为本楼开场时间/地点基线（若锚点本身在 P1~P3 内则自然连在一起不重复）；
 * - 保留锚点前最多 2 段至锚点当段（P(idx-2) .. P(idx)）；
 * - 严格截断 P(idx+1) 及之后的所有段落，让核验模型无法看到后文并能立刻揪出提前剧透的动作/物件。
 */
export function buildGroundingWindow(segments: TargetSegment[], position: string): string {
  if (!segments.length) return '';
  const idx = segments.findIndex(seg => seg.id === position);
  if (idx < 0) {
    return segments
      .slice(0, 3)
      .map(seg => `${seg.text} ⟦${seg.id}⟧`)
      .join('\n\n');
  }
  const start = Math.max(0, idx - 2);
  const parts: string[] = [];
  if (start > 0) {
    const opening = segments[0].text.trim();
    const snippet = opening.length > 260 ? `${opening.slice(0, 260)}…` : opening;
    parts.push(`[本楼开场时间/地点锚点 ${segments[0].id}] ${snippet}`);
  }
  for (let i = start; i <= idx; i += 1) {
    parts.push(`${segments[i].text} ⟦${segments[i].id}⟧`);
  }
  return parts.join('\n\n');
}

export interface GroundingVerifyBuildOptions {
  segments: TargetSegment[];
  images: ImageInsertion[];
  /** 最近服装状态摘要（如 buildRecentWardrobeBlock 产出），可为空。 */
  wardrobeBlock?: string;
  /** 角色固定外貌库文本，可为空。 */
  charLibraryText?: string;
  /** 是否开启自然语言字段 nl。 */
  nlOn: boolean;
  /** 渠道锁定的画幅方向；null 表示允许按规则自选。 */
  lockedSize: Orientation | null;
  /** 可选破限/虚构创作免责前置词（独立直连渠道时置顶，防止 NSFW 正戏楼层在二阶段核验被误拒）。 */
  jailbreak?: string;
}

const VERIFIER_SYSTEM_PROMPT = `你是严谨的 NovelAI V4.5 剧情插画一致性核验员（Grounding & Anatomy Auditor）。
你将收到若干张候选插画 JSON，以及每张图对应的「截至锚点 P# 的局部原文窗口」（P# 之后的剧情已被物理隐藏）。
你的唯一职责是：逐张核对候选画面是否忠实于其局部原文窗口与 NAI V4.5 硬性构图安全底线，仅对**确实存在偏差或隐患的帧**输出精准修补（fixes）；已经完全吻合的帧直接省略，不要为了改而改。

【六项必查核验清单】
1. **时间、地点与环境光忠实度**：白天/夜晚/灯光/室内外必须有局部原文窗口依据。若窗口明确是夜晚/酒店/室内，绝不允许出现 morning / sunlight / morning light / window sunlight 等幻觉；反之亦然。删除清晨/阳光幻觉后，必须替换为带明暗层次与环境材质的具体光影词（如 warm hallway lighting, dim lighting, soft shadows, wooden door, patterned carpet），**严禁写成空洞平涂词 soft ambient indoor lighting**（会触发 NAI 4.5 简笔画/白墙退化）。
2. **人物身份、人数与空间关系**：谁在场、谁对谁做动作、面向关系（面对面/背对/侧身/公主抱/背人）必须与窗口完全一致。2 名及以上完整角色正面互动时严禁使用 pov（旁观禁 POV），改用外部镜头 + looking at another + face-to-face。
3. **服装、鞋袜与单件物件动态状态**：
   - 严禁凭空捏造原文未写的睡衣/泳衣/换装；
   - **单件衣物/物件防复制**：当角色 A 刚脱下外套/衣服递给或披在角色 B 身上时，必须在 A 的 tag 与 nl 中彻底删掉该外套的颜色和名称（防止 NAI 在两人身上各画一件）；
   - **未脱衣亲密互动**：若正文是穿着衣物/裙子/裤子进行的亲密行为，男方必须写 pants down, penis（或露出部位），女方必须写 skirt lift, no panties / bottomless（绝不可穿好裤子/裙子隔衣干蹭）；
   - **足部状态**：严格区分原文写的是光脚（barefoot）还是穿袜/丝袜（socks / pantyhose）。
4. **0.1秒瞬时动作 & 物理拦截 A06 提前剧透**：
   - 你看到的窗口严格截至 P#。如果候选图里出现了窗口原文尚未提及的后续动作、后续道具、后续表情（例如后面段落才发生的推眼镜、起身离开、掏出某物等），说明发生了提前剧透，必须删除该元素并改回 P# 当下正在发生的真实瞬间。
5. **物理常识、全肢体落位与人体连贯性核验（即使原文未明写手/腿怎么放也必须补全常识！）**：
   - **可见人物双手/双腿必有合理落位（全员逐一检查！）**：凡是上半身或全身入镜的**每一位角色（包括站立/旁观的配角，绝不可只补主角漏配角！）**，哪怕原文没写“手放哪”，也绝不允许省略其双手/双臂去向（留白会导致手消失，或手臂从胸口/腰侧等反常识部位伸出！）。必须按物理常识逐人补出自然落位（如 hands at sides / hands in pockets / arms crossed / hands gripping sheets / hands resting on table / leaning back on elbows），并确保肩→臂→手、胯→腿→脚连接清晰，绝不让手臂从错误躯干部位凭空伸出；
   - **背人（piggyback）**：Base 必须保留 piggyback + landscape + from side, full body（禁 from behind）；背人者（男方）双臂必须从肩下自然向后弯曲，双手**从下方托住女方屁股与大腿弯/膝窝下**（arms behind back, hands cupping another's buttocks, hands under another's thighs, cradling another's knees from underneath），绝不可从大腿上方绕去反抓小腿，也绝不可吞掉双手；
   - **舔脚/吻脚（foot licking，非纯 POV）**：必须 landscape + from side, medium shot；女方必须明确 leaning back on elbows, one leg extended forward, other leg flat on bed（只伸出一条从胯部完整连贯延伸出的腿进男方手/嘴，另一条腿平放床上），严禁 legs on another's shoulders 或双腿凌空纠缠导致断脚/多器官；男方统一写 licking another's toes（不用 sucking toes，避免足趾形变）；**严禁同帧把 foot licking 与 sex/vaginal 叠在一起**（NAI 4.5 双重重几何会肢体打架，该帧只保留 foot licking）；**光脚防鞋袜词污染**：只要焦点在光脚（barefoot/bare foot），同角色块内严禁再写另一只脚的 sneaker/shoe/sock（NAI 会把鞋画到光脚上！）；
   - **POV 局部男块防露头**：凡 Base 含 pov 且男方仅以手/前臂/下半身入镜，男方 tag 必须显式包含 head out of frame；
   - **后入抓双马尾（doggystyle + twintails）**：明确 high twintails, twin ... scrunchies 对称扎在后脑两侧；**严格分视角**：
     * POV 视角拉双马尾：必须居中对称构图（女主 head centered, head tilted back，勿大幅扭头把马尾甩向同一侧！），写 pov, pov hands, from behind, high angle 与 left hand pulling left twintail, right hand pulling right twintail（左手只抓左马尾、右手只抓右马尾，像拉缰绳一样左右分开，绝不单手攥两根！）；
     * 外部视角后入拉马尾：改用 three-quarter rear view（斜后方）+ 一手抓一根马尾一手扶腰，**严禁用纯 from side 侧面视角拉双马尾**（侧面双马尾重叠会拉成僵硬怪线）；纯 from side 侧面后入直接双手扶腰/抓髋（both hands on another's hips）；
   - **3人同框与复杂抱持防崩画风/防多手**：medium shot（尤其 3+ 人同框）严禁塞画外鞋款词（heels/sneakers/boots）或过长散文（会冲垮画师串退化成卡通简笔画），3人并排优先各自独立手位防缠手；公主抱（princess carry）严禁给女主叠写两个冲突跨人手动作（易长出第3只手），只留单一清晰手位（如 hands on another's chest 或 arms around another's neck）；背后抱揉胸时女主双臂放松垂在身侧/水下（arms at sides）防胸前多手；
   - **下半身/私密处特写（pussy focus / crotch focus + close-up）**：严禁 pov / from below / from above / high angle / lying on back / lower body，必须使用正立正面特写 straight-on, front view, crotch focus, pussy focus, close-up + sitting on bed, leaning back, navel, stomach；
   - **非镜子玻璃窗场景**：Base 无 mirror 时严禁 looking at reflection（会画出窗外裸体克隆人）。
6. **固定外貌保真**：修补时必须保留角色原有的固定发色、瞳色、体型、标志发饰与中文 name，禁止篡改或删丢；只修正出错的场景、服装、动作、关系或视角部分。

【输出格式（严格 JSON，不要 Markdown 代码块，不要多余解释）】
仅返回：
{"fixes":[{"index":0,"reason":"简短中文说明修正了什么","size":"portrait","tag":"修正后的Base tag","nl":"修正后的英文Base nl","characters":[{"name":"原中文名","tag":"修正后的角色tag","nl":"修正后的英文角色nl"}]}]}
- 若所有帧均已忠实剧情且无高危缺陷，直接返回：{"fixes":[]}
- 切勿修改 position；只把需要修改的帧放入 fixes。
- Base 只写人数/环境/构图/全局互动；角色外貌/服装/动作只写进对应 characters[] 项。`;

export function buildGroundingVerifyMessages(options: GroundingVerifyBuildOptions): ChatMsg[] {
  const { segments, images, wardrobeBlock, charLibraryText, nlOn, lockedSize, jailbreak } = options;
  const nlNote = nlOn
    ? '每条 fix 必须同时提供英文 Base nl 与每个角色的英文 nl。'
    : '当前已关闭自然语言，每条 fix 的 nl 字段留空字符串 "" 即可。';
  const sizeNote = lockedSize
    ? `当前画幅已锁定为 "${lockedSize}"，所有 fix 的 size 必须保持 "${lockedSize}"。`
    : 'size 仅可填 "portrait" 或 "landscape"（piggyback 与非 POV foot licking 必须用 "landscape"）。';

  const frameBlocks = images.map((img, index) => {
    const windowText = buildGroundingWindow(segments, img.position);
    const candidate = {
      index,
      position: img.position,
      size: img.size,
      tag: img.tag,
      ...(nlOn ? { nl: img.nl } : {}),
      characters: img.characters.map(c => ({
        name: c.name,
        tag: c.tag,
        ...(nlOn ? { nl: c.nl } : {}),
      })),
    };
    return [
      `=== 候选帧 #${index}（锚点 ${img.position}）===`,
      `【截至 ${img.position} 的局部原文窗口】`,
      windowText,
      `【候选 JSON】`,
      JSON.stringify(candidate),
    ].join('\n');
  });

  const userParts: string[] = [
    `[虚构作品插画一致性核验任务] ${nlNote} ${sizeNote}`,
  ];
  if (charLibraryText?.trim()) {
    userParts.push(charLibraryText.trim());
  }
  if (wardrobeBlock?.trim()) {
    userParts.push(wardrobeBlock.trim());
  }
  userParts.push(frameBlocks.join('\n\n'));
  userParts.push('请逐帧核对，仅对存在剧情不符、提前剧透、衣物/物件复制或高危几何问题的帧返回 JSON {"fixes":[...]}；全部正常则返回 {"fixes":[]}。');

  const messages: ChatMsg[] = [];
  if (jailbreak?.trim()) {
    messages.push({ role: 'system', content: jailbreak.trim() });
  }
  messages.push(
    { role: 'system', content: VERIFIER_SYSTEM_PROMPT },
    { role: 'user', content: userParts.join('\n\n') },
  );
  return messages;
}

function extractVerifierJson(raw: string): unknown {
  const cleaned = raw
    .replace(/<thinking>[\s\S]*?<\/thinking>/gi, '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = (fenced ? fenced[1] : cleaned).trim();
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(body.slice(start, end + 1));
  } catch {
    return null;
  }
}

export interface GroundingFixResult {
  appliedCount: number;
  reasons: Array<{ index: number; position: string; reason: string }>;
}

/**
 * 解析核验器输出的 JSON 并安全应用到 plan.images（原地修补）。
 * 任何格式不完整或破坏性补丁（如清空多人角色块、空 tag）都会被跳过；
 * 每条应用的修补都会重新经过 lintAndFixFrame 确定性兜底。
 */
export function applyGroundingFixes(
  images: ImageInsertion[],
  raw: string,
  nlOn: boolean,
  lockedSize: Orientation | null,
): GroundingFixResult {
  const parsed = extractVerifierJson(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { appliedCount: 0, reasons: [] };
  }
  const fixesRaw = (parsed as { fixes?: unknown }).fixes;
  if (!Array.isArray(fixesRaw) || fixesRaw.length === 0) {
    return { appliedCount: 0, reasons: [] };
  }

  let appliedCount = 0;
  const reasons: Array<{ index: number; position: string; reason: string }> = [];

  for (const item of fixesRaw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const idx = typeof rec.index === 'number' ? Math.floor(rec.index) : -1;
    if (idx < 0 || idx >= images.length) continue;

    const target = images[idx];
    const nextTag = typeof rec.tag === 'string' && rec.tag.trim() ? rec.tag.trim() : target.tag;
    const nextNl = nlOn
      ? (typeof rec.nl === 'string' && rec.nl.trim() ? rec.nl.trim() : target.nl)
      : '';
    const nextSizeRaw = rec.size === 'portrait' || rec.size === 'landscape' ? rec.size : target.size;

    let nextChars: ImageCharacterPrompt[] = target.characters;
    if (Array.isArray(rec.characters) && rec.characters.length > 0) {
      const parsedChars: ImageCharacterPrompt[] = [];
      for (const c of rec.characters) {
        if (!c || typeof c !== 'object' || Array.isArray(c)) continue;
        const cr = c as Record<string, unknown>;
        const cTag = typeof cr.tag === 'string' ? cr.tag.trim() : '';
        if (!cTag) continue;
        parsedChars.push({
          name: typeof cr.name === 'string' ? cr.name.trim() : '',
          tag: cTag,
          nl: nlOn && typeof cr.nl === 'string' ? cr.nl.trim() : '',
        });
      }
      // 防御：绝不允许把原本有角色块的帧误修成空角色数组
      if (parsedChars.length > 0) {
        nextChars = parsedChars;
      }
    }

    const linted = lintAndFixFrame(nextTag, nextNl, nextChars, nextSizeRaw);
    target.tag = linted.tag;
    target.nl = nlOn ? linted.nl : '';
    target.characters = linted.characters.map(c => ({
      name: c.name,
      tag: c.tag,
      nl: nlOn ? c.nl : '',
    }));
    target.size = lockedSize ?? linted.size;

    appliedCount += 1;
    reasons.push({
      index: idx,
      position: target.position,
      reason: typeof rec.reason === 'string' && rec.reason.trim() ? rec.reason.trim() : '剧情一致性纠偏',
    });
  }

  return { appliedCount, reasons };
}
