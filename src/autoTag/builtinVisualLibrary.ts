import rawData from '@/autoTag/builtinVisualLibraryData.json';
import { stripImageTags } from '@/st/imageTagRegex';

/**
 * 插件内置服装与场景光影参考词库（W6 + E4）。
 *
 * 相比挂载到 SillyTavern 全局世界书的三大优势：
 * 1. 用户免导入、免挂载，随插件更新自动同步最新词库；
 * 2. 只注入给柏宝绘写词模型，绝不污染主聊天剧情模型的上下文 token；
 * 3. 扫描前彻底剥离历史 `<bbi_image>` 英文标签，从根源杜绝旧图英文标签反复误触发词条。
 */

interface RawLibraryEntry {
  /** 'w' = 服装库 W6, 'e' = 场景光影库 E4 */
  g: string;
  /** 条目备注名 */
  c: string;
  /** 关键词或 /regex/flags */
  k: string[];
  /** 注入内容 */
  t: string;
}

interface CompiledEntry {
  group: 'w' | 'e';
  comment: string;
  content: string;
  matchers: Array<RegExp | string>;
}

export interface BuiltinVisualScanResult {
  wardrobeHits: number;
  sceneHits: number;
  entries: Array<{ group: 'w' | 'e'; comment: string; content: string }>;
  text: string;
}

let compiledCache: CompiledEntry[] | null = null;

function compileMatcher(raw: string): RegExp | string | null {
  const key = raw.trim();
  if (!key) return null;
  if (key.startsWith('/') && key.lastIndexOf('/') > 0) {
    const last = key.lastIndexOf('/');
    const pattern = key.slice(1, last);
    const flags = key.slice(last + 1);
    try {
      return new RegExp(pattern, flags);
    } catch {
      return null;
    }
  }
  return key.toLowerCase();
}

function getCompiledEntries(): CompiledEntry[] {
  if (compiledCache) return compiledCache;
  const list = (rawData as { entries?: RawLibraryEntry[] }).entries ?? [];
  compiledCache = list.map(entry => ({
    group: entry.g === 'e' ? 'e' : 'w',
    comment: entry.c,
    content: entry.t,
    matchers: entry.k.map(compileMatcher).filter((m): m is RegExp | string => m !== null),
  }));
  return compiledCache;
}

/**
 * 扫描清洗后的纯剧情正文（已剔除 `<bbi_image>`），返回命中的 W6 服装与 E4 场景光影参考。
 * 若外部酒馆世界书已注入相同条目内容（`existingWorldInfo`），自动去重不重复塞入。
 */
export function scanBuiltinVisualLibrary(
  storyTexts: readonly string[],
  existingWorldInfo = '',
): BuiltinVisualScanResult {
  const cleaned = storyTexts
    .map(t => stripImageTags(String(t ?? '')).trim())
    .filter(Boolean)
    .join('\n\n');
  if (!cleaned) {
    return { wardrobeHits: 0, sceneHits: 0, entries: [], text: '' };
  }

  const lower = cleaned.toLowerCase();
  const existing = existingWorldInfo.trim();
  const seenContent = new Set<string>();
  const matched: Array<{ group: 'w' | 'e'; comment: string; content: string }> = [];
  let wardrobeHits = 0;
  let sceneHits = 0;

  for (const entry of getCompiledEntries()) {
    if (!entry.matchers.length) continue;
    const hit = entry.matchers.some(m =>
      m instanceof RegExp ? m.test(cleaned) : lower.includes(m),
    );
    if (!hit) continue;
    if (seenContent.has(entry.content)) continue;
    if (existing && existing.includes(entry.content)) continue;
    seenContent.add(entry.content);
    matched.push({ group: entry.group, comment: entry.comment, content: entry.content });
    if (entry.group === 'w') wardrobeHits += 1;
    else sceneHits += 1;
  }

  if (!matched.length) {
    return { wardrobeHits: 0, sceneHits: 0, entries: [], text: '' };
  }

  const body = matched.map(item => item.content).join('\n\n');
  const text = [
    '【内置服装与场景光影参考（W6 + E4）】',
    '以下为柏宝绘插件内置自动匹配的穿搭风格、面料质感与实景光影词条，仅作正文留白补全、真正换装或光影氛围润色参考：',
    '- 严禁覆盖角色已穿单品或已确立的连续穿搭指纹；',
    '- 仅取本刻真实发生且镜头可见的局部，不因词条命中而凭空加人、加物或换装。',
    '',
    body,
  ].join('\n');

  return { wardrobeHits, sceneHits, entries: matched, text };
}

export function builtinVisualLibraryStats(): { version: string; total: number } {
  const data = rawData as { version?: string; entries?: RawLibraryEntry[] };
  return {
    version: data.version ?? 'W6+E4',
    total: data.entries?.length ?? 0,
  };
}
