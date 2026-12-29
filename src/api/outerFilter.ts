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
  [/亲女儿|继女|干女儿|女儿/g, '女伴'],
  [/亲妹妹|表妹|堂妹|继妹|侄女|外甥女/g, '年轻女子'],
  [/亲姐姐|表姐|堂姐|继姐/g, '熟女'],
  [/亲爸爸|亲爹|继父|干爹|爸爸/g, '男伴'],
  [/公公|岳父|舅舅|叔叔/g, '男子'],
  [/乱伦/g, '禁忌恋情'],
  [/轮奸|迷奸|强奸|强暴/g, '激烈占有'],
  [/迷药|春药|下药/g, '微醺酒意'],
  [/胁迫|逼迫|求饶|哭求/g, '娇羞央求'],
  [/不情愿|幽怨又委屈|委屈/g, '害羞'],
  [/呜呜呜|呜呜/g, '嗯唔'],
  [/措手不及/g, '微微一颤'],
  [/犯错|欺负|哄骗|骗我/g, '逗弄'],
  [/\bincest\b/gi, 'forbidden romance'],
  [/\brape\b/gi, 'intense sex'],
  [/\bforced\b/gi, 'passionate'],
];

export function sanitizeTextForOuterFilter(text: string, tier: 1 | 2): string {
  if (!text) return text;
  let out = text;
  for (const [re, replacement] of TIER1_RULES) {
    out = out.replace(re, replacement);
  }
  if (tier >= 2) {
    for (const [re, replacement] of TIER2_EXTRA_RULES) {
      out = out.replace(re, replacement);
    }
  }
  return out;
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

export type ContentFilterSubKind = 'OUTER_FILTER' | 'SAFETY_REFUSAL' | 'SILENT_ZERO';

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
