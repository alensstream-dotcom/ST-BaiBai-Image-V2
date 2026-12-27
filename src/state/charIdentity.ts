import type { STMessage } from '@/st/context';
import { stripImageTags } from '@/st/imageTagRegex';
/** 规范键仅用于查找，保留原始显示名。 */
export function nameKey(name: string): string {
  return name.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
}

export type NameResolution =
  | { kind: 'bound'; name: string }
  | { kind: 'ambiguous'; candidates: string[] }
  | { kind: 'unknown' };

export function normalizeAliases(raw: unknown, name: string): string[] {
  if (!Array.isArray(raw)) return [];
  const aliases = new Map<string, string>();
  for (const alias of raw) {
    if (typeof alias !== 'string' || /[<>\r\n]/.test(alias)) continue;
    const key = nameKey(alias);
    if (key && key !== nameKey(name)) aliases.set(key, alias.trim());
  }
  return [...aliases.values()];
}

export function parseAliasInput(value: string, name: string): string[] {
  return normalizeAliases(value.split(/[,，、\r\n]+/), name);
}

/** Derived spellings live only in this lookup, never in the stored alias list. */
export function shortName(name: string): string | undefined {
  const key = nameKey(name);
  const given = key.match(/^(\p{L}{2,})\s*[·・•]\s*\p{L}/u)?.[1] ??
    key.match(/^\p{Script=Han}(\p{Script=Han}{2})$/u)?.[1];
  if (!given || /^(?:先生|女士|小姐|老师|同学|阿姨|管家|太太|夫人|少爷|大人|叔叔|姐姐|哥哥|妹妹|弟弟|医生|护士|队长|老板|同事|朋友|师傅|师父|师兄|师姐|公子|姑娘|殿下|公主|路人|女主|男主)$/.test(given)) return;
  return given;
}

export class CharIdentityIndex {
  private readonly prefixes = new Set<string>();
  private readonly names = new Map<string, Set<string>>();

  constructor(entries: readonly { name: string; aliases?: readonly string[] }[]) {
    for (const entry of entries) this.add(entry.name, entry.aliases);
  }

  add(name: string, aliases: readonly string[] = []): void {
    const short = shortName(name);
    if (short && /[·・•]/.test(name)) this.prefixes.add(short);
    for (const value of [name, ...aliases, ...(short ? [short] : [])]) {
      const key = nameKey(value);
      if (!this.names.has(key)) this.names.set(key, new Set());
      this.names.get(key)!.add(name);
    }
  }

  resolve(spelling: string): NameResolution {
    const key = nameKey(spelling);
    let names = this.names.get(key);
    if (this.prefixes.has(key)) {
      names = new Set(names);
      for (const [other, owners] of this.names) {
        if (other.startsWith(key)) for (const owner of owners) names.add(owner);
      }
    }
    if (!names?.size) return { kind: 'unknown' };
    if (names.size !== 1) return { kind: 'ambiguous', candidates: [...names] };
    return { kind: 'bound', name: [...names][0] };
  }
}

/** Cache invalidation only. RunGuard still compares every original value before save. */
export function storyStamp(raw: string) {
  const text = stripImageTags(raw)
    .replace(/\r\n?/g, '\n')
    .replace(/^\s*\n/gm, '')
    .trim();
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return text.length + '-' + (h >>> 0).toString(16);
}
export function branchKeys(chat: readonly STMessage[], end: number) {
  const keys = ['root'];
  for (let i = 0; i < Math.min(chat.length, end); i++) {
    const m = chat[i];
    keys.push(
      storyStamp(
        JSON.stringify([
          keys[i],
          m.swipe_id ?? 0,
          m.name,
          m.is_user,
          storyStamp(m.mes),
          m.extra?.bbiCharChanges,
          m.extra?.bbiWardrobeState,
        ]),
      ),
    );
  }
  return keys;
}
export function wrongBranch(msg: STMessage, key: string) {
  const raw = msg.extra?.bbiWardrobeState as
    { continuity?: { rev?: number; branchKey?: string; sourceKey?: string } } | undefined;
  const c = raw?.continuity;
  // Unrecognized or corrupt extensions must not invalidate an otherwise readable v1 delta.
  if (
    c?.rev !== 2 ||
    typeof c.branchKey !== 'string' ||
    typeof c.sourceKey !== 'string' ||
    !/^(?:root|\d+-[\da-f]+)$/.test(c.branchKey) ||
    !/^\d+-[\da-f]+$/.test(c.sourceKey)
  )
    return false;
  return c.branchKey !== key || c.sourceKey !== storyStamp(msg.mes);
}
