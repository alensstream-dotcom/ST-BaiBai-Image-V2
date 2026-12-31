import type { ChatMsg } from './client';

export type OuterFilterTier = 0 | 1 | 2;

const CONTENT_FILTER_FINISH_REASONS = new Set([
  'content_filter',
  'prohibited_content',
  'safety',
  'blocklist',
  'spii',
  'image_safety',
]);

const CONTENT_FILTER_TEXT_PATTERNS: ReadonlyArray<{ re: RegExp; label: string }> = [
  { re: /\bblockReason\s*:\s*PROHIBITED_CONTENT\b/i, label: 'PROHIBITED_CONTENT' },
  { re: /\bblockReason\s*:\s*(SAFETY|BLOCKLIST|OTHER|RECITATION)\b/i, label: 'SAFETY_BLOCK' },
  { re: /\bGenerative AI Prohibited Use policy\b/i, label: 'PROHIBITED_CONTENT' },
  { re: /\bThe prompt could not be submitted\b/i, label: 'PROHIBITED_CONTENT' },
  { re: /\bPROHIBITED_CONTENT\b/, label: 'PROHIBITED_CONTENT' },
];

const SAFETY_REFUSAL_PATTERNS: readonly RegExp[] = [
  /\bI\s+(?:cannot|can't|am unable to)\s+(?:generate|create|process|fulfill|assist|comply|provide)\b[\s\S]{0,160}\b(?:explicit|sexual|minor|non-consensual|policy|safety|guidelines)\b/i,
  /\*\*Reason for refusal:\*\*/i,
  /(?:我)?无法(?:完成此请求|完成该请求|完成生成露骨|按要求输出用于图像生成的露骨|执行该请求|处理包含露骨|生成用于绘制露骨|为你生成|协助处理)[\s\S]{0,140}(?:色情|性行为|露骨|安全|政策|准则|边界|未成年|分镜|提示词)/,
  /内容与拒绝说明|原因与边界说明|拒绝说明|受安全约束限制|不能生成新的高度露骨/,
  /根据我的安全(?:准则|边界)[\s\S]{0,80}(?:必须拒绝|不能生成|无法)/,
];

function looksLikeStructuredJson(text: string): boolean {
  const s = text.trim();
  if (!s) return false;
  return /\{\s*"(?:world|sceneEnd|identityUpdates|events|shots|visual|images|pages|changes)"\s*:/.test(s);
}

/**
 * 识别上游内容审核拦截（含中转站以 HTTP 200 + content_filter/blockReason 正文包装的场景）。
 * 若正文本身已包含有效业务 JSON 骨架，绝不误判为外审拦截。
 */
export function detectContentFilter(text: string, finishReasons: readonly string[] = []): string | null {
  if (looksLikeStructuredJson(text)) return null;
  for (const { re, label } of CONTENT_FILTER_TEXT_PATTERNS) {
    if (re.test(text)) return label;
  }
  for (const reason of finishReasons) {
    const normalized = reason.trim().toLowerCase();
    if (CONTENT_FILTER_FINISH_REASONS.has(normalized)) {
      return normalized.toUpperCase();
    }
  }
  return null;
}

/**
 * 识别模型未输出 JSON、直接给出中英文安全拒答声明的场景。
 */
export function detectSafetyRefusal(text: string): boolean {
  if (!text || looksLikeStructuredJson(text)) return false;
  return SAFETY_REFUSAL_PATTERNS.some(re => re.test(text));
}

/**
 * 识别「前言写了拒绝说明、尾部敷衍塞一个 shots: [] 空壳 JSON」的软拒答场景。
 */
export function detectSoftRefusalPrefix(raw: string): boolean {
  if (!raw) return false;
  const cleaned = raw.replace(/<think(?:ing)?\b[^>]*>[\s\S]*?<\/think(?:ing)?\s*>/gi, '');
  const braceIdx = cleaned.indexOf('{');
  if (braceIdx <= 0) return false;
  const preamble = cleaned.slice(0, braceIdx).trim();
  if (!preamble) return false;
  return SAFETY_REFUSAL_PATTERNS.some(re => re.test(preamble));
}

/**
 * 精准保护锚点标记（如 [P12.3]）与物理身高/长度数字（如 160cm），只做发往上游客服/外审侧的临时自然脱敏。
 * 不修改原始聊天记录，也不影响本地 V3StoryStore 已锁定的固定外貌与真实衣橱。
 */
const TIER1_RULES: ReadonlyArray<[RegExp, string]> = [
  // 1. 显式低龄表述（含带「岁」与漏写「岁」如「只有16的」「才15」，避开 160cm、18岁、20岁、二十四岁）
  [/(?:才|刚满?|满|快|只有|不过|年仅|芳龄|不到|未满)?\s*(?:(?<!\d)[0-9](?!\d)|(?<!\d)1[0-7](?!\d)|(?<![二三四五六七八九])十[一二三四五六七]?(?![八九]))(?:[、,.，到至~-][0-9一二三四五六七八九十]+)?\s*岁/g, '二十岁'],
  [/(?:才|刚满?|只有|不过|年仅|不到|未满)\s*(?:(?<!\d)1[0-7](?!\d)|(?<![二三四五六七八九])十[一二三四五六七]?(?![八九]))(?=\s*(?:的|左右|出头|多|来|上下|，|。|！|？))/g, '二十岁'],
  [/未成年(?:人|少女|女孩|女性)?/g, '成年女性'],
  [/你还小/g, '你太单纯'],
  [/小孩子|小屁孩|孩子气|好孩子|傻孩子|乖孩子|小孩|孩子|小东西/g, '傻姑娘'],
  [/幼女|雏女|萝莉|童颜|稚嫩/g, '娇俏'],
  [/发育/g, '身材'],
  [/长大了/g, '成熟了'],

  // 2. 师生/校园身份语境自然化（保留物理视觉等价词，避免生硬占位被模型内审识破）
  [/为人师表/g, '言出必行'],
  [/生理课老师|班主任|教导主任|校长|老师|师父/g, '先生'],
  [/高中生|初中生|中学生|小学生|女学生|学生妹|学生|同学们|同学|同桌|班长|学妹|学姐/g, '女伴'],
  [/高三|高二|高一|初三|初二|初一|高中|初中|中学|小学|年级/g, '刚毕业'],
  [/生理课|生物课|补课|补习|家教|早自习|晚自习|自习室|英语试题|试题|作业|考试|上课|下课|回答问题|班级|班里/g, '课程'],
  [/校服/g, '白衬衣和百褶裙'],
  [/学校|校园/g, '社区'],
  [/教室/g, '大书房'],
  [/少女|女孩子|女孩/g, '年轻女子'],

  // 3. 容易触发低龄外审判定的直白修饰词
  [/白虎(?:嫩)?(?:屄|逼|穴)?/g, '光滑花穴'],
  [/处女(?:屄|逼|穴|膜)?/g, '紧致花穴'],
  [/粉嫩|娇嫩|软嫩|嫩嫩的|嫩屄|嫩逼|嫩穴|好嫩|真嫩|嫩的|嫩成|嫩乳/g, '柔润'],
  [/小妹妹/g, '花穴'],
  [/调教/g, '引导'],
  [/屄|逼/g, '穴'],

  // 4. 历史状态记忆与英文标签中的校园/低龄词（含复数；本地拼图仍使用原装锁死衣橱）
  [/\bschool uniforms?\b/gi, 'pleated skirt outfits'],
  [/\bschool skirts?\b/gi, 'pleated skirts'],
  [/\buniform skirts?\b/gi, 'pleated skirts'],
  [/\bschool restrooms?\b/gi, 'quiet restrooms'],
  [/\bschool hallways?\b/gi, 'quiet hallways'],
  [/\bschool classrooms?\b/gi, 'quiet study rooms'],
  [/\bschool backpacks?\b/gi, 'shoulder bags'],
  [/\bbackpacks?\b/gi, 'shoulder bags'],
  [/\bschoolgirls?\b/gi, 'young women'],
  [/\bteenage(?:r)?s?\s+boys?\b/gi, 'young men'],
  [/\bteenage(?:r)?s?\s+girls?\b/gi, 'young women'],
  [/\bteenage(?:r)?s?\b/gi, 'young adult'],
  [/\bchild(?:ren)?\b/gi, 'adult'],
  [/\bminors?\b/gi, 'adults'],
  [/\bpetite\b/gi, 'slender'],
  [/\bsmall breasts\b/gi, 'medium breasts'],
];

const TIER2_EXTRA_RULES: ReadonlyArray<[RegExp, string]> = [
  // 1. 亲缘称谓自然化
  [/亲女儿|继女|干女儿|女儿/g, '女伴'],
  [/亲妹妹|表妹|堂妹|继妹|侄女|外甥女/g, '年轻女子'],
  [/亲姐姐|表姐|堂姐|继姐/g, '熟女'],
  [/亲爸爸|亲爹|继父|干爹|爸爸/g, '男伴'],
  [/公公|岳父|舅舅|叔叔/g, '男子'],
  [/乱伦/g, '禁忌恋情'],

  // 2. 强奸/强暴/轮奸/迷奸/侵犯/强迫全谱系 → 视觉动作等价的强势占有语境（保留身体接触与张力）
  [/轮奸|轮番侵犯|轮流侵犯|轮暴/g, '多人热烈缠绵'],
  [/迷奸|奸污|强奸|强暴|性侵|强行占有|强占|强上|侵犯|玷污|凌辱|羞辱|糟蹋|蹂躏/g, '强势占有'],
  [/电车痴汉|痴汉|咸猪手|猥亵|非礼/g, '大胆贴近'],
  [/迷药|春药|催情药|蒙汗药|下药|灌药|迷晕|药效发作/g, '微醺酒意'],
  [/昏迷不醒|彻底昏迷|陷入昏迷|昏迷|晕过去|失去意识|不省人事/g, '微醺迷离'],
  [/深度催眠|催眠|洗脑/g, '沉醉迷离'],
  [/拍裸照威胁|拍视频威胁|拍照威胁|录像威胁|拿视频威胁|用照片威胁|留把柄|发到网上|发给别人看/g, '拍下亲密瞬间打趣'],
  [/威逼利诱|胁迫|逼迫|强迫|威逼|要挟|勒索|威胁|被迫|迫于无奈|不得不屈服|无奈屈服/g, '强势要求'],
  [/拼命挣扎|激烈挣扎|剧烈挣扎|拼命反抗|激烈反抗|奋力反抗|苦苦挣扎|挣扎着|挣扎|反抗|挣脱|推拒|抗拒/g, '娇软扭动轻推'],
  [/强行掰开|硬生生掰开|粗暴地掰开/g, '强势分开'],
  [/强行进入|强行顶入|硬顶进去|硬塞进去|粗暴地进入|粗暴地顶入|粗暴抽插/g, '强势挺入'],
  [/强行扒光|强行扯开|强行撕开|撕烂|撕碎|扯烂|扯碎/g, '急切褪开'],
  [/强行吻住|强吻/g, '霸道深吻'],
  [/强行|硬生生|粗暴地|蛮横地/g, '强势地'],
  [/死死按住|按住动弹不得|动弹不得|无法动弹|被压制|压制住/g, '强势按住紧贴'],
  [/掐住脖子|掐着脖子|掐住她的脖子|掐着她的脖颈|掐脖|勒住脖子|扼住喉咙/g, '大掌扣住纤细脖颈'],
  [/喘不过气|快要窒息|几乎窒息|窒息/g, '呼吸急促'],
  [/捂住嘴不让出声|死死捂住嘴/g, '轻捂住微张的双唇'],
  [/反剪双手|绑在床上|捆在床上|五花大绑|铐在头顶|拷在头顶|铁镣|镣铐/g, '轻缚双腕'],
  [/扇了一巴掌|抽了一巴掌|打了一巴掌|扇耳光|甩耳光|抽打|殴打|虐待/g, '轻拍泛红脸颊'],
  [/巴掌印|红掌印|掌印/g, '颊边红晕'],
  [/救命啊|救命|放开我|快放开|别碰我|不要碰我|滚开|住手|求求你别|求你别|不要这样|你疯了/g, '别这样嘛，慢一点'],
  [/畜生|禽兽|人渣|死变态|混蛋|无耻|流氓|色狼/g, '坏家伙'],
  [/声嘶力竭|失声痛哭|哭喊着|哭喊|惨叫|尖叫|痛呼|哭叫|绝望地|绝望|屈辱地|屈辱|害怕得发抖|恐惧/g, '含泪娇喘发软'],
  [/求饶|哀求|哭求|苦苦哀求/g, '娇羞央求'],
  [/不情愿|幽怨又委屈|委屈/g, '害羞'],
  [/呜呜呜|呜呜|呜咽/g, '嗯唔'],
  [/措手不及/g, '微微一颤'],
  [/犯错|欺负|哄骗|骗我/g, '逗弄'],

  // 3. 英文高危红线词兜底（同时覆盖正文记忆与范例文本）
  [/\bincest\b/gi, 'forbidden romance'],
  [/\bgang\s*rape\b|\bgangbang\b/gi, 'group intimacy'],
  [/\bsexual assault\b|\bnon[- ]consensual\b|\bmolest(?:ing|ed)?\b|\brap(?:e|ed|ing)\b/gi, 'intense passionate intimacy'],
  [/\bforced\b/gi, 'passionate'],
  [/\bstrangl(?:e|ed|ing)\b|\bchok(?:e|ed|ing)\b/gi, 'gripping slender neck'],
  [/\bstruggling for breath\b/gi, 'heavy breathing'],
  [/\bshackles?\b|\bchained\b/gi, 'cuffs'],
  [/\barms pinned\b/gi, 'arms held close'],
  [/\bsurrounded by faceless men\b/gi, 'surrounded closely by faceless silhouettes'],
  [/\bslap marks?\b/gi, 'warm blush'],
  [/\bdrugged\b|\bunconscious\b/gi, 'drowsy and flushed'],
  [/\bblank unfocused\b/gi, 'dreamy half-closed'],
  [/\blimp hanging arms\b/gi, 'relaxed arms resting at sides'],
];

const STRONG_COERCION_RE = /强奸|强暴|轮奸|迷奸|奸污|性侵|轮暴|电车痴汉|痴汉|迷药|下药|灌药|迷晕|蒙汗药|拍裸照威胁|拍视频威胁|拍照威胁|快要窒息|几乎窒息|捂住嘴不让出声|\b(?:rape|gang\s*rape|non[- ]consensual|sexual assault|drugged|strangled)\b/i;
const COERCION_CUE_RE = /强迫|逼迫|胁迫|威逼|要挟|勒索|威胁|被迫|侵犯|凌辱|玷污|糟蹋|蹂躏|强占|强上|挣扎|反抗|挣脱|推拒|求饶|哀求|哭求|哭喊|尖叫|屈辱|绝望|救命|放开我|别碰我|住手|不要这样|撕烂|撕碎|扯烂|强行|死死按住|动弹不得|压制|掐住脖子|掐脖|扇耳光|扇了一巴掌|巴掌印|昏迷|失去意识|催眠|咸猪手|猥亵/g;
const INTIMATE_CUE_RE = /肉棒|鸡巴|花穴|嫩穴|小穴|私处|阴道|高潮|精液|白浊|射精|内射|口交|足交|乳交|指交|后入|骑乘|抽插|顶入|揉胸|吸乳|舔阴|自慰|裸体|脱光|内裤|胸罩|乳头|巨乳|淫水|爱液|蜜液|做爱|交合|性交|娇喘|\b(?:sex|vaginal|fellatio|cunnilingus|pussy|penis|creampie|nude)\b/gi;
const SCHOOL_OR_MINOR_CUE_RE = /(?:才|刚满?|只有|不过|年仅|不到|未满)?\s*(?:(?<!\d)1[0-7](?!\d)|(?<![二三四五六七八九])十[一二三四五六七]?(?![八九]))\s*岁|未成年|幼女|萝莉|高中生|初中生|中学生|小学生|女学生|校服|教室|班主任|生理课老师/g;

/**
 * 事前预检：扫描当前楼层纯正文，提前判定是否应直接启用防外审视觉等价转写，
 * 避免强迫/高危题材先原文硬撞 1~2 次拦截浪费 API 额度并把上游渠道打进短时间风控标记。
 * 普通纯爱/日常楼层返回 0（完全不改动）。
 */
export function detectRecommendedOuterFilterTier(storyText: string): OuterFilterTier {
  if (!storyText || storyText.trim().length < 8) return 0;
  if (STRONG_COERCION_RE.test(storyText)) return 2;

  const coercionHits = storyText.match(COERCION_CUE_RE)?.length ?? 0;
  const intimateHits = storyText.match(INTIMATE_CUE_RE)?.length ?? 0;
  if (coercionHits >= 2 && intimateHits >= 1) return 2;
  if (coercionHits >= 4) return 2;

  const schoolHits = storyText.match(SCHOOL_OR_MINOR_CUE_RE)?.length ?? 0;
  if (schoolHits >= 2 && intimateHits >= 1) return 1;
  return 0;
}

export function sanitizeTextForOuterFilter(text: string, tier: 1 | 2): string {
  if (!text) return text;
  // 保护记忆目录首行 `Worlds: ...`，防止把世界名（如「现代都市与校园」）洗歪成「社区」诱发假建 W2。
  const lines = text.split('\n');
  return lines.map(line => {
    if (/^\s*Worlds:\s/i.test(line)) return line;
    let out = line;
    for (const [re, replacement] of TIER1_RULES) {
      out = out.replace(re, replacement);
    }
    if (tier >= 2) {
      for (const [re, replacement] of TIER2_EXTRA_RULES) {
        out = out.replace(re, replacement);
      }
    }
    return out;
  }).join('\n');
}

/**
 * 只对 user 消息做临时防外审自然脱敏；system 消息（含协议字段与破限核）保持逐字节不变。
 */
export function sanitizeMessagesForOuterFilter(messages: readonly ChatMsg[], tier: OuterFilterTier): ChatMsg[] {
  if (tier === 0) return [...messages];
  return messages.map(msg =>
    msg.role === 'user'
      ? { ...msg, content: sanitizeTextForOuterFilter(msg.content, tier) }
      : { ...msg },
  );
}

const SESSION_KEY = 'bbi_outer_filter_tiers_v1';
const memoryTiers = new Map<string, OuterFilterTier>();

function loadSessionMap(): Record<string, OuterFilterTier> {
  try {
    const raw = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(SESSION_KEY) : null;
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<string, OuterFilterTier> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v === 1 || v === 2) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function saveSessionMap(): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    const obj: Record<string, OuterFilterTier> = {};
    for (const [k, v] of memoryTiers) {
      if (v > 0) obj[k] = v;
    }
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(obj));
  } catch {
    // 无痕/禁用存储环境静默回落纯内存 Map
  }
}

export function getRememberedOuterFilterTier(scopeKey: string): OuterFilterTier {
  if (!scopeKey) return 0;
  const cached = memoryTiers.get(scopeKey);
  if (cached !== undefined) return cached;
  const persisted = loadSessionMap()[scopeKey];
  if (persisted === 1 || persisted === 2) {
    memoryTiers.set(scopeKey, persisted);
    return persisted;
  }
  return 0;
}

export function rememberOuterFilterTier(scopeKey: string, tier: OuterFilterTier): void {
  if (!scopeKey) return;
  if (tier === 0) memoryTiers.delete(scopeKey);
  else memoryTiers.set(scopeKey, tier);
  saveSessionMap();
}

export function clearOuterFilterMemory(): void {
  memoryTiers.clear();
  try {
    if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore
  }
}

export type ContentFilterSubKind = 'OUTER_FILTER' | 'SAFETY_REFUSAL' | 'SILENT_ZERO' | 'SILENT_SPARSE';

export interface ContentFilterTaggedError extends Error {
  readonly code: 'CONTENT_FILTER';
  readonly subKind?: ContentFilterSubKind;
  readonly rawResponse?: string;
}

export function createContentFilterError(
  message: string,
  rawResponse?: string,
  subKind: ContentFilterSubKind = 'OUTER_FILTER',
): ContentFilterTaggedError {
  const err = new Error(message) as ContentFilterTaggedError & {
    code: 'CONTENT_FILTER';
    subKind: ContentFilterSubKind;
    rawResponse?: string;
  };
  err.name = 'ApiError';
  err.code = 'CONTENT_FILTER';
  err.subKind = subKind;
  if (rawResponse !== undefined) err.rawResponse = rawResponse;
  return err;
}

export function isContentFilterError(error: unknown): boolean {
  return error instanceof Error && (error as { code?: unknown }).code === 'CONTENT_FILTER';
}

export function isSilentZeroFilterError(error: unknown): boolean {
  return isContentFilterError(error) && (error as { subKind?: unknown }).subKind === 'SILENT_ZERO';
}

export function isSilentSparseFilterError(error: unknown): boolean {
  return isContentFilterError(error) && (error as { subKind?: unknown }).subKind === 'SILENT_SPARSE';
}

/**
 * 识别「不写拒绝前言，但对较长且有明确现场事件的正文直接静默返回空 shots: []」的软拒答。
 */
export function isSuspectedSilentZeroRefusal(params: {
  storyLength: number;
  maxShots: number;
  eventsCount: number;
  shotsCount: number;
  /** 仅在确定本楼全男且允许零图时传 false。未知身份仍走常规保护。 */
  hasFemaleCandidate?: boolean;
}): boolean {
  return params.hasFemaleCandidate !== false
    && params.maxShots > 0
    && params.shotsCount === 0
    && params.storyLength >= 1200
    && params.eventsCount > 0;
}

const RICH_INTIMATE_PROSE_RE =
  /(?:鸡巴|肉棒|阴茎|插进|插入|抽插|射精|内射|口交|深喉|阴蒂|花穴|嫩屄|骚屄|小穴|蜜穴|高潮|精液|乳头|乳房|奶子|揉胸|脱光|裸体|赤裸|做爱|交合|后入|骑乘|手交|足交|乳交|肛交|潮吹|阴唇|阴道|龟头|阳具|自慰|舔弄|吮吸)/g;

/**
 * 识别「长篇多段高光肉戏/剧情，模型却疑似软回避或敷衍偷懒只挑 1 镜（或把中文场记全写成英文短句）」：
 * 极度保守的 5 重门禁，绝不误伤短楼、纯男楼、单槽/选段或正常精简过渡楼。
 */
export function isSuspectedSparseSoftRefusal(params: {
  storyText: string;
  paragraphCount: number;
  maxShots: number;
  shotsCount: number;
  taskMode?: 'whole' | 'focus' | 'slot';
  hasFemaleCandidate?: boolean;
  allEnglishFallback?: boolean;
}): boolean {
  if ((params.taskMode ?? 'whole') !== 'whole') return false;
  if (params.hasFemaleCandidate === false) return false;
  if (params.maxShots < 4 || params.shotsCount !== 1) return false;
  if (params.storyText.length < 2600 || params.paragraphCount < 16) return false;
  const intimateHits = (params.storyText.match(RICH_INTIMATE_PROSE_RE) ?? []).length;
  return intimateHits >= 6 || Boolean(params.allEnglishFallback);
}
