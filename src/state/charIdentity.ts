/** 只接受档案上人工声明的别名。规范键仅用于查找，保留原始显示名。 */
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

export class CharIdentityIndex {
  private readonly names = new Map<string, Set<string>>();

  constructor(entries: readonly { name: string; aliases?: readonly string[] }[]) {
    for (const entry of entries) this.add(entry.name, entry.aliases);
  }

  add(name: string, aliases: readonly string[] = []): void {
    for (const value of [name, ...aliases]) {
      const key = nameKey(value);
      if (!this.names.has(key)) this.names.set(key, new Set());
      this.names.get(key)!.add(name);
    }
  }

  resolve(spelling: string): NameResolution {
    const names = this.names.get(nameKey(spelling));
    if (!names?.size) return { kind: 'unknown' };
    if (names.size !== 1) return { kind: 'ambiguous', candidates: [...names] };
    return { kind: 'bound', name: [...names][0] };
  }
}
