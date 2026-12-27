import { usableLine } from './wardrobeScene';
import { candidateAt, throughBeat, boundedFacts, type FloorEvidence } from './storyEvidence';
import type { ChatMsg } from '@/api/client';
import { prepareTargetText, type TargetSegment } from '@/autoTag/clean';
import { isStoryMessage, type STMessage } from '@/st/context';
import { selectGroundingGroup, type LintHint } from './storyConsistencyLint';
import { witnessesEnabled, factsEnabled, tokenKey, nextEnabled } from './visibilityMask';
import { lintAndFixFrame, type ImageCharacterPrompt, type ImageInsertion } from '@/autoTag/protocol';
import type { Orientation } from '@/backends/size';
import { FORBIDDEN_SUBTAG, stripImageTags } from '@/st/imageTagRegex';
import { nameKey } from '@/state/charIdentity';

/**
 * 为单张候选图切片出「严格截至锚点 P#」的局部原文窗口，物理隔绝 P# 之后的剧透段落（A06）。
 * - 始终保留 P1 的前 260 字作为本楼开场时间/地点基线（若锚点本身在 P1~P3 内则自然连在一起不重复）；
 * - 保留锚点前最多 2 段至锚点当段（P(idx-2) .. P(idx)）；
 * - 严格截断 P(idx+1) 及之后的所有段落，让核验模型无法看到后文并能立刻揪出提前剧透的动作/物件。
 */
export function buildGroundingWindow(segments: TargetSegment[], position: string, tape?:FloorEvidence): string {
  if(tape)return evidenceWindow(segments,position,tape).text;
  if (!segments.length) return '';
  const idx = segments.findIndex(seg => seg.id === position);
  if (idx < 0) return '';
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

/** 只从目标楼以前的当前 swipe 读取，跳过系统楼、纯图楼和清洗后为空的段落。 */
export function previousSceneHandover(chat: readonly STMessage[], floor: number, stripTags: string[] = []): string {
  for (let i = Math.min(floor, chat.length) - 1; i >= 0; i--) {
    const msg = chat[i];
    if (!isStoryMessage(msg)) continue;
    const tail = prepareTargetText(stripImageTags(msg.mes), stripTags).segments.filter(p=>usableLine(p.text)).slice(-2);
    if (tail.length) return tail.map(s => s.text).join('\n').slice(-600);
  }
  return '';
}

export interface GroundingVerifyBuildOptions {
  tape?:FloorEvidence;
  onEvidenceBytes?:(bytes:number)=>void;
  allowedIndices?:ReadonlySet<number>;
  constraints?: {index:number;code:string;proof:string}[];
  handover?: string;
  lintHints?: LintHint[];
  cutoff?: string;
  segments: TargetSegment[];
  images: ImageInsertion[];
  /** 最近服装状态摘要（如 buildRecentWardrobeBlock 产出），可为空。 */
  wardrobeBlock?: string;
  /** 角色固定外貌库文本，可为空。 */
  charLibraryText?: string;
  /** 只附加已净化的变化和生效段号，不能把楼末值当作楼首档案。 */
  profileUpdates?: Array<{ position: string; name: string; field: string; value: string }>;
  /** 是否开启自然语言字段 nl。 */
  nlOn: boolean;
  /** 渠道锁定的画幅方向；null 表示允许按规则自选。 */
  lockedSize: Orientation | null;
  /** 可选破限/虚构创作免责前置词（独立直连渠道时置顶，防止 NSFW 正戏楼层在二阶段核验被误拒）。 */
  jailbreak?: string;
  /** 可选本楼命中的导演范例参考（与一阶段同源共享，防止 Pass-1/Pass-2 标准打架）。 */
  directorExemplarsText?: string;
}

const VERIFIER_SYSTEM_PROMPT = `你是严谨的 NovelAI V5 / V4.5 剧情插画一致性与物理常识核验员（Grounding, Physics & Anatomy Auditor）。
你将收到若干张候选插画 JSON，以及每张图对应的「截至锚点 P# 的局部原文窗口」（P# 之后的剧情已被物理隐藏）。
你的唯一职责是：逐张核对候选画面是否忠实于其局部原文窗口与 NAI V5/V4.5 硬性物理与构图底线，仅对**确实存在偏差、物理违背常识或解剖隐患的帧**输出精准修补（fixes）；已经完全吻合的帧直接省略，不要为了改而改。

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
5. **物理力学 6 红线、全肢体落位与人体连贯性核验（逐人逐项检查，即使原文未明写手/腿怎么放也必须补全常识！）**：
   - **重力贴合 + 四肢全计数零蒸发（全员逐一检查！）**：凡是上半身或全身入镜的**每一位角色（含旁观配角）**，必须核对左臂/左手、右臂/右手、双腿全部有清晰合理的物理落位（如 hands at sides / hands in pockets / arms crossed / hands gripping sheets / both arms clearly visible reaching back around another's neck），绝不允许单条手臂凭空消失（如背身抱起漏画右臂）或腰部悬空反重力（扛肩必须写清 stomach resting heavy and flush directly on his shoulder + 另一臂自然垂放）；
   - **刚体武器握柄与停点零穿模**：正面拿剑抵喉必写胸前自然握柄(right hand gripping sword hilt at chest level, blade angled slightly upward stopping at throat) + 受胁方 unarmed, empty hands raised（严禁在 Base 堆武器同义词或写 standoff）；背后匕首挟持必写左手环腰 + 右手水平贴喉(pressed horizontally flat across the front of her throat)；
   - **地面/桌下物件真实透视平面**：摔碎手机/杯子严禁用 medium shot 导致手机飘到手掌同一近景平面，必须用 full body, high angle, wide shot 让小尺寸碎手机实打实平躺在两人脚边地板上；餐桌下隐秘触碰明确 cutaway view showing beneath wooden table；
   - **面对面复合动作与背后动作防接错**：面对面一手环腰+一手揉胸+亲嘴严禁纯 from side（近侧两袖重叠易接错成自摸！），必用 three-quarter view + 女主 both arms wrapped around another's neck 腾空胸口；单手已占线摸胸严禁用通用 breast grab，改用 one hand on another's breast + single hand groping one breast 防多长拇指；
   - **背人（piggyback）**：**必须 portrait + cowboy shot, three-quarter view, piggyback, carrying, -1::full body::**（严禁 full body 与 from behind，full body 四腿重叠必长第 3 只鞋！），配合精炼原生配对 source#piggyback 与 target#piggyback, arms around another's neck；
   - **传教士（missionary）与舔阴（cunnilingus）防遮挡**：外部非 POV 传教士严禁用正上方 from above 拍男主大后背挡死画面，改为 landscape + from side, cowboy shot 开放侧角（或改真 pov, from above）；外部舔阴必须 landscape + from side，且**男块严禁写 tongue out**（防串词到女主嘴边吐舌！）；
   - **揪衣领（grabbing another's collar）与复杂互动**：揪衣领（非壁咚）严禁混写 against wall（防头顶墙上长出壁咚拳头）；壁咚写 source#kabedon, hand on wall <-> target#kabedon, against wall；压腕推倒写 pinned, source#/target#holding another's wrist；背后揉胸女主锁 arms at sides 防胸前多手；
   - **舔脚/揉光脚（foot licking / barefoot，非纯 POV）**：必须 landscape + from side, medium shot；严禁 legs on another's shoulders 或与 sex/vaginal 同帧叠放；只要焦点在光脚（barefoot/bare foot），同角色块内严禁再写 sneaker/shoe/sock（防把鞋画到光脚上！）；
   - **POV 局部男块防露头**：凡 Base 含 pov 且男方仅以手/前臂/下半身入镜，男方 tag 必须显式包含 head out of frame；
   - **后入抓双马尾（doggystyle + twintails）**：明确 high twintails, twin ... scrunchies 对称扎在后脑两侧；POV 拉双马尾居中对称写 pov, pov hands, from behind, high angle 与 left hand pulling left twintail, right hand pulling right twintail；外部拉双马尾改用 three-quarter rear view（纯 from side 改双手扶腰）；
   - **NAI V4.5 精炼角色块防画风崩塌（重要！）**：medium shot（尤其 3+ 人同框）严禁塞画外鞋款词（heels/sneakers/boots），且**每个 characters[].nl 保持空串 "" 或 <=10 词极短方位锚点（严禁复读外貌/衣服长散文稀释画师串导致画风退化成扁平卡通！）**，把空间/动作说明集中在 1 句精炼 Base.nl（12–28 词）中；公主抱女主只留单一干净手位（arms around another's neck 或 hands on another's chest）；
   - **下半身/私密处特写（pussy focus / crotch focus + close-up）**：严禁 pov / from below / from above / high angle / lying on back / lower body，必须使用正立正面特写 straight-on, front view, crotch focus, pussy focus, close-up + sitting on bed, leaning back, navel, stomach；
   - **非镜子玻璃窗场景**：Base 无 mirror 时严禁 looking at reflection（会画出窗外裸体克隆人）。
6. **固定外貌保真**：修补时必须保留角色原有的固定发色、瞳色、体型、标志发饰与中文 name，禁止篡改或删丢；只修正出错的场景、服装、动作、关系或视角部分。

【输出格式（极速模式：严格单行/紧凑 JSON，禁止 <thinking>、禁止 Markdown 代码块、禁止解释）】
- **严禁输出 <thinking> 块或逐帧复述**，心算核对后直接输出最终 JSON，最大程度节省推理与输出耗时。
仅返回：
{"fixes":[{"index":0,"reason":"简短中文说明修正了什么","size":"portrait","tag":"修正后的Base tag","nl":"修正后的英文Base nl","characters":[{"name":"原中文名","tag":"修正后的角色tag","nl":"修正后的英文角色nl"}]}]}
- 若所有帧均已忠实剧情且无高危缺陷，直接返回：{"fixes":[]}
- 切勿修改 position；只把需要修改的帧放入 fixes。
- Base 只写人数/环境/构图/全局互动；角色外貌/服装/动作只写进对应 characters[] 项。`;

export function buildGroundingVerifyMessages(options: GroundingVerifyBuildOptions): ChatMsg[] {
  const { segments, images, wardrobeBlock, charLibraryText, nlOn, lockedSize, jailbreak, directorExemplarsText } = options;
  const nlNote = nlOn
    ? '每条 fix 提供 1 句简明英文 Base nl（12–28 词）；角色 nl 留空 "" 或 <=10 词极短方位锚点（绝不复读外貌/衣物长散文）。'
    : '当前已关闭自然语言，每条 fix 的 nl 字段留空字符串 "" 即可。';
  const sizeNote = lockedSize
    ? `当前画幅已锁定为 "${lockedSize}"，所有 fix 的 size 必须保持 "${lockedSize}"。`
    : 'size 仅可填 "portrait" 或 "landscape"（piggyback 用 "portrait"+cowboy shot，非 POV foot licking / 外部侧角 missionary / cunnilingus 用 "landscape"）。';

  const hints = options.lintHints ?? [];
  const cutoff = options.cutoff ?? selectGroundingGroup(images, hints).position;
  const end = segments.findIndex(p => p.id === cutoff);
  if (end < 0) return [];
  const prefix = segments.slice(0, end + 1);
  const at = images.findIndex(
    (img, i) => img.position === cutoff && (!options.allowedIndices || options.allowedIndices.has(i)),
  );
  const first = options.tape && at >= 0 ? candidateAt(options.tape, images[at]) : undefined;
  const evidence = options.tape ? evidenceWindow(prefix, cutoff, options.tape, first?.beat) : undefined;
  const safe =
    factsEnabled() && options.tape ? cutoffFilter(options.tape, cutoff, first?.beat) : (s: string) => s;
  const maxBytes = factsEnabled() ? 1024 : 1440;
  const windowText = evidence?.text ?? buildGroundingWindow(prefix, cutoff);
  const included = new Set<number>();
  const frameBlocks = images.flatMap((raw, index) => {
    const safe = options.tape ? candidateAt(options.tape, raw) : undefined;
    if (safe?.beat !== first?.beat) return [];
    const img = safe?.image ?? raw;
    if (img.position !== cutoff || (options.allowedIndices && !options.allowedIndices.has(index))) return [];
    included.add(index);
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
    return [[
      `=== 候选帧 #${index}（锚点 ${img.position}）===`,
      `【候选 JSON】`,
      JSON.stringify(candidate),
    ].join('\n')];
  });
  if (!frameBlocks.length) return [];

  const userParts: string[] = [
    `[虚构作品插画一致性核验任务] ${nlNote} ${sizeNote}`,
  ];
  const library = [charLibraryText?.trim()];
  const updates = options.profileUpdates?.filter(u => prefix.some(p => p.id === u.position));
  if (updates?.length) {
    library.push('【本楼外貌变化，仅从对应段号起生效】', JSON.stringify(updates));
  }
  if (library.some(Boolean)) userParts.push(library.filter(Boolean).join('\n'));
  if (wardrobeBlock?.trim()) {
    userParts.push(wardrobeBlock.trim());
  }
  if (directorExemplarsText?.trim()) {
    userParts.push(directorExemplarsText.trim());
  }
  if (options.handover?.trim()) userParts.push('【前楼场景交接】\n' + options.handover.trim().slice(-600));
  userParts.push('【截至 ' + cutoff + ' 的局部原文窗口】\n' + windowText);
  const selected = hints.filter(
    (h) =>
      included.has(h.index) &&
      h.position === cutoff &&
      images[h.index]?.position === cutoff &&
      (!options.allowedIndices || options.allowedIndices.has(h.index)),
  );
  const constraints = options.constraints?.filter(
    (c) =>
      included.has(c.index) &&
      images[c.index]?.position === cutoff &&
      (!options.allowedIndices || options.allowedIndices.has(c.index)) &&
      prefix.some((p) => p.id === c.proof),
  );
  let added = evidence?.addedBytes ?? 0;
  let remainingProofs = 5 - (evidence?.proof.length ?? 0);
  if (constraints?.length) {
    const facts = constraints.slice(0, factsEnabled() ? remainingProofs : 6);
    const line = () => '核对方向、动作阶段与环境 ' + JSON.stringify(facts);
    while (facts.length && bytes(line()) + added > maxBytes) facts.pop();
    if (facts.length) {
      userParts.push(line());
      added += bytes(line());
      remainingProofs -= facts.length;
    }
  }
  if (nextEnabled() && options.tape && first) {
    const p = options.tape.points[options.tape.index.get(cutoff)!];
    const facts = (p?.edges ?? [])
      .filter((e) => e.beat <= (first.beat ?? Infinity))
      .map((e) => JSON.stringify({ from: e.who, to: e.to, action: e.verb, phase: e.phase, site: e.site }));
    for (const c of first.image.characters)
      if (/headpatted/i.test(c.nl + ' ' + c.tag))
        facts.unshift(
          '保留受事 ' +
            c.name +
            ' ' +
            c.tag
              .split(',')
              .filter((t) => /hair/.test(t))
              .slice(0, 2)
              .join(','),
        );
    const block = boundedFacts(
      factsEnabled() ? facts.slice(0, remainingProofs) : facts,
      Math.max(0, maxBytes - added),
    );
    if (block) {
      userParts.push(block);
      added += bytes(block);
    }
  }
  options.onEvidenceBytes?.(added);
  if (selected.length) userParts.push('【体检单 lintHints，仅供核对，以原文为准】\n' + JSON.stringify(selected.slice(0, 16)));
  userParts.push('保持候选原始 index，不重新编号。只在场景、时间、光照或核心动作确实改动时同步对应叙事句。');
  userParts.push(frameBlocks.join('\n\n'));
  userParts.push('请逐帧核对，仅对存在剧情不符、提前剧透、衣物/物件复制或高危几何问题的帧返回 JSON {"fixes":[...]}；全部正常则返回 {"fixes":[]}。');

  const messages: ChatMsg[] = [];
  if (jailbreak?.trim()) {
    messages.push({ role: 'system', content: safe(jailbreak.trim()) });
  }
  messages.push(
    { role: 'system', content: VERIFIER_SYSTEM_PROMPT },
    { role: 'user', content: safe(userParts.join('\n\n')) },
  );
  return messages;
}

export function extractVerifierJson(raw: string): unknown {
  const cleaned = raw
    .replace(/<thinking>[\s\S]*?<\/thinking>/gi, '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = (fenced ? fenced[1] : cleaned).trim();
  if (nextEnabled()) {
    if (fenced && fenced[0].trim() !== cleaned) return null;
    if (/<\/?tool_call|<\/?function_call/i.test(body)) return null;
    const envelope = body.match(/^<content>\s*([\s\S]*)\s*<\/content>$/i);
    if (/[<>{}]/.test(body.slice(0, body.indexOf('{'))) && !envelope) return null;
  }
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

function safeField(value: unknown): value is string {
  return typeof value === 'string' && !FORBIDDEN_SUBTAG.test(value);
}

/** NL 必须与实际变化的视觉语义相符。仅改服装、画幅、风格或换序不授权换句。 */
const night = /\b(?:night|nighttime|midnight|moonlight|moonlit|darkness|after dark)\b/i;
const day = /\b(?:day|morning|daylight|daytime|sunlight|sunny|sunrise|dawn|sunlit)\b/i;
const inside = /\b(?:indoors?|inside|interior)\b/i;
const outside = /\b(?:outdoors?|outside|exterior)\b/i;
const sceneTerms = [
  night, day, inside, outside,
  /\b(?:pov|first[ -]person|viewer['’]s)\b/i,
  /\b(?:dusk|sunset|evening|twilight)\b/i,
  /\b(?:rain(?:y|ing)?|drizzle|downpour)\b/i, /\bsnow(?:y|ing)?\b/i,
  /\b(?:light(?! (?:blue|pink|green|red|grey|gray|brown|purple))(?:s|ing)?|lamp(?:s|light)?|lantern|lit|glow|candlelight|neon|illumination)\b/i,
  /\b(?:hall|hallway|corridor)\b/i,
  ...'room bedroom kitchen classroom street office cafe garden park beach car train doorway balcony station'.split(' ')
    .map(place => new RegExp('\\b' + place + '\\b', 'i')),
];
const actionTerms = [
  /\b(?:hand(?:ing|ed)|hands (?:over|her|him|the|a)|pass(?:ing|es|ed)|giv(?:e|es|ing)|gave|offer(?:s|ed|ing)?|receiv(?:e|es|ing))\b/i,
  /\b(?:hold(?:ing|s)?|held|carr(?:y|ies|ying)|grip(?:s|ping)?|support(?:s|ing|ed)?|help(?:s|ing|ed)?)\b/i,
  /\b(?:walk(?:s|ing|ed)?|run(?:s|ning)?|ran|enter(?:s|ing|ed)?|step(?:s|ping|ped)?|approach(?:es|ing|ed)?)\b/i,
  /\b(?:sit(?:s|ting)?|sat|seated)\b/i, /\b(?:stand(?:s|ing)?|stood)\b/i,
  /\b(?:kneel(?:s|ing)?|knelt)\b/i, /\b(?:lying|lies)\b/i, /\blean(?:s|ing)?\b/i,
  /\b(?:reach(?:es|ing|ed)?|touch(?:es|ing|ed)?|hug(?:s|ging|ged)?|embrac(?:e|es|ing)|catch(?:es|ing)?|push(?:es|ing)?|pull(?:s|ing)?)\b/i,
  /\b(?:drop(?:s|ping|ped)?|break(?:s|ing)?|broke|shatter(?:s|ing|ed)?|fall(?:s|ing)?|fell|release(?:s|d|ing)?)\b/i,
];

function synchronizedNl(
  old: ImageInsertion, tag: string, characters: ImageCharacterPrompt[], supplied: unknown,
): string {
  if (typeof supplied !== 'string') return old.nl;
  const nl = supplied.trim().replace(/^["“]([^"”]+)["”]$/, '$1').trim();
  if (!nl || nl.length > 360 || /[<>\r\n]/.test(nl)) return old.nl;
  const words = (t: string) => t.split(',').map(tokenKey);
  const added = (a: string, b: string) => {
    const previous = new Set(words(a));
    return words(b).filter(t => !previous.has(t));
  };
  const base = added(old.tag, tag);
  const actions = [...base, ...characters.flatMap((c, i) => added(old.characters[i].tag, c.tag))];
  const conflicts = [[day, night], [night, day], [inside, outside], [outside, inside]].some(([a, b]) =>
    a.test(tag) && !b.test(tag) && b.test(nl));
  if (conflicts) return old.nl;
  const aligned = (terms: RegExp[], atoms: string[]) =>
    terms.some(re => re.test(nl) && atoms.some(t => re.test(t)));
  const removed=[...added(tag,old.tag), ...characters.flatMap((c,i)=>added(c.tag,old.characters[i].tag))];
  const deleted=[...sceneTerms,...actionTerms,/\b(?:clench\w*|fists?|grabb\w*|block\w*|feeding)\b/i]
    .some(re=>removed.some(t=>re.test(t))&&re.test(old.nl)&&!re.test(nl));
  return deleted || aligned(sceneTerms, base) || aligned(actionTerms, actions) ? nl : old.nl;
}

/** 核验模型偶尔在改时间词时把其余词打乱。只恢复双方共有原子的先后，新增词留在补丁原位。 */
function preserveSharedOrder(previous: string, proposed: string): string {
  const atoms = (s: string) => [...new Set(s.split(',').map(t => t.trim()).filter(Boolean))];
  const next = atoms(proposed.replace(/[\r\n]+/g, ' '));
  const revised = new Set(next);
  const shared = atoms(previous).filter(t => revised.has(t));
  const common = new Set(shared);
  let index = 0;
  return next.map(t => common.has(t) ? shared[index++] : t).join(', ');
}

/** 角色补丁只准点改已有且唯一命中的人。任意一项不合法，整帧不动。 */
function mergeCharacters(
  original: ImageCharacterPrompt[], raw: unknown,
): ImageCharacterPrompt[] | null {
  if (raw === undefined) return original;
  if (!Array.isArray(raw) || raw.length > original.length || (!raw.length && original.length)) return null;
  const next = original.slice();
  const positions = new Map(original.map((c, i) => [nameKey(c.name), i]));
  if (positions.size !== original.length) return null;
  for (const patch of raw) {
    if (!patch || !safeField(patch.name) || !patch.name.trim() ||
      !safeField(patch.tag) || !patch.tag.trim() ||
      (patch.nl !== undefined && !safeField(patch.nl))) return null;
    const key = nameKey(patch.name);
    const i = positions.get(key);
    if (i === undefined) return null;
    positions.delete(key);
    next[i] = {
      name: original[i].name,
      tag: preserveSharedOrder(original[i].tag, patch.tag),
      nl: patch.nl?.trim().replace(/[\r\n]+/g, ' ') || original[i].nl,
    };
  }
  return next;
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
  allowedIndices?: ReadonlySet<number>,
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

  const counts = new Map<number, number>();
  for (const item of fixesRaw) {
    if (Number.isInteger(item?.index)) counts.set(item.index, (counts.get(item.index) ?? 0) + 1);
  }
  for (const item of fixesRaw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const idx = rec.index;
    if (typeof idx !== 'number' || !Number.isInteger(idx) || idx < 0 ||
      idx >= images.length || counts.get(idx) !== 1 || (allowedIndices && !allowedIndices.has(idx))) continue;
    const target = images[idx];
    if ((rec.position !== undefined && rec.position !== target.position) ||
      (rec.tag !== undefined && (!safeField(rec.tag) || !rec.tag.trim())) ||
      (rec.nl !== undefined && !safeField(rec.nl))) continue;
    const nextChars = mergeCharacters(target.characters, rec.characters);
    if (!nextChars) continue;
    const nextTag = typeof rec.tag === 'string' ? preserveSharedOrder(target.tag, rec.tag) : target.tag;
    const nextSize = rec.size === 'portrait' || rec.size === 'landscape' ? rec.size : target.size;
    if (rec.tag === undefined && rec.characters === undefined && nextSize === target.size) continue;

    const linted = lintAndFixFrame(nextTag, target.nl, nextChars, nextSize);
    if (!linted.tag || linted.characters.some(c => !c.tag)) continue;
    target.nl = nlOn ? synchronizedNl(target, linted.tag, linted.characters, rec.nl) : '';
    target.tag = linted.tag;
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

const bytes = (s: string) => new TextEncoder().encode(s).byteLength;
function excerpt(text: string, limit: number) {
  if (bytes(text) <= limit) return text;
  const n = Math.floor((limit - 3) / 8);
  const chars = Array.from(text);
  return chars.slice(0, n).join('') + '…' + chars.slice(-n).join('');
}
export function evidenceWindow(
  segments: TargetSegment[],
  position: string,
  tape: FloorEvidence,
  beat?: number,
) {
  const end = segments.findIndex((p) => p.id === position);
  if (end < 0) return { text: '', addedBytes: 0, proof: [] as string[], sceneLocked: true };
  const byId = new Map(segments.slice(0, end + 1).map((s) => [s.id, s.text]));
  const prefix = tape.points.filter((p) => byId.has(p.id) && (p.usable || p.id === position));
  const active = prefix.at(-1);
  if (active && beat !== undefined) byId.set(active.id, throughBeat(active, beat));
  const recent = prefix
    .slice(-3)
    .filter(
      (p) =>
        !factsEnabled() ||
        p.id === position ||
        (p.dayNumber === active?.dayNumber && p.scope === active?.scope),
    );
  const extra = prefix.slice(0, -3).reverse();
  const chosen = new Set<string>();
  const add = (p?: (typeof prefix)[number]) => {
    if (p && chosen.size < 5) chosen.add(p.id);
  };
  const last = prefix.at(-1);
  const relevant = extra.filter(
    (p) =>
      p.world === last?.world && p.dayNumber === last.dayNumber && (!nextEnabled() || p.scope === last.scope),
  );
  if (factsEnabled() && last?.placeAt) add(relevant.find((p) => p.id === last.placeAt));
  if (nextEnabled() && last) {
    for (const actor of last.subjects)
      add(relevant.find((p) => p.subjects.includes(actor) && (p.change || p.links.length || p.props.length)));
  }
  const places = relevant.filter((p) => p.placeAt === p.id);
  add(places[0]);
  add(relevant.find((p) => p.facts.some((f) => f.kind === 'look')));
  add(relevant.find((p) => p.change || p.events.some((e) => /wear|takeOff/.test(e.op))));
  add(relevant.find((p) => p.links.length || p.props.length));
  if (!factsEnabled() || places[1]?.place === last?.place) add(places[1]);
  add(relevant.find((p) => /夜色|深夜|晨光|清晨|下雨|夜晚/.test(p.narrative)));
  const citations = extra
    .filter((p) => chosen.has(p.id))
    .reverse()
    .flatMap((p) => {
      const text = proofExcerpt(byId.get(p.id)!);
      if (!text) {
        chosen.delete(p.id);
        return [];
      }
      return [text + ' ⟦' + p.id + '⟧'];
    });
  if (factsEnabled())
    while (bytes(citations.join('\n\n')) > 1024) {
      const removed = citations.shift();
      if (!removed) break;
      chosen.delete(removed.match(/⟦(P\d+)⟧$/)?.[1] ?? '');
    }
  const near = recent.map((p) => excerpt(byId.get(p.id)!, p === last ? 2400 : 1080) + ' ⟦' + p.id + '⟧');
  return {
    text: [...citations, ...near].join('\n\n'),
    addedBytes: bytes(citations.join('\n\n')),
    proof: [...chosen],
    ...(factsEnabled()
      ? {
          sceneLocked:
            !!active?.placeAt && !recent.some((p) => p.id === active.placeAt) && !chosen.has(active.placeAt),
        }
      : {}),
  };
}

function proofExcerpt(text: string) {
  if (nextEnabled() && bytes(text) > 184) {
    if (factsEnabled()) {
      const place = text.split(/[，。；！？]/).find((s) => /进入|巷口|小巷|街上|离开|进门/.test(s));
      if (place) return bytes(place) <= 184 ? place : '';
    }
    const clause = text.split(/[，。；！？]/).find((s) => /穿着|换上|皮衣|换装|假发|脱下|摘下/.test(s));
    if (clause) return bytes(clause) <= 184 ? clause : '';
    return (
      text
        .split(/[。；！？]/)
        .find((s) => bytes(s) <= 184 && /交给|握住|下雨|夜晚|坐[进上]车|离开|门外|教室|走廊|拿着/.test(s)) ??
      ''
    );
  }
  return excerpt(text, 184);
}

// The complete tape still knows the withheld suffix when the caller passed a prefix.
function cutoffFilter(tape: FloorEvidence, position: string, beat?: number) {
  const i = tape.index.get(position)!;
  const at = tape.points[i];
  if (!at) return (s: string) => s;
  const prefix = throughBeat(at, beat);
  const before = tape.points
    .slice(0, i)
    .map((p) => p.text)
    .concat(prefix)
    .join('\n');
  const future = [at.text.slice(prefix.length), ...tape.points.slice(i + 1).map((p) => p.text)].join('\n');
  const quotes = new Set(future.match(/[\p{Script=Han}]{6,}|[A-Za-z0-9]+(?:_[a-zA-Z0-9]+)+/gu) ?? []);
  if (witnessesEnabled()) {
    for (const term of future.match(
      /[\p{Script=Han}a-zA-Z0-9]+(?:_[\p{Script=Han}a-zA-Z0-9]+)+|[A-Z]{6,}/gu,
    ) ?? [])
      quotes.add(term);
    if (future.includes('烟盒') && !before.includes('烟盒'))
      for (const term of ['烟盒', 'cigarette case', 'cigarette pack']) quotes.add(term);
  }
  return (s: string) => {
    if (!s) return s;
    for (const term of [...quotes].sort((a, b) => b.length - a.length))
      if (!before.includes(term) && s.includes(term)) s = s.replaceAll(term, '');
    return s;
  };
}
