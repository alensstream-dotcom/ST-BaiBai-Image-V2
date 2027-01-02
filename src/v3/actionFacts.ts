import { tokenKey } from '@/autoTag/visibilityMask';

// 上游按逗号切分过。先恢复跨逗号的权重组，再做排序和整项裁剪。
export function groupWeightedTags(tags: readonly string[]): string[] {
  const groups: string[] = [];
  let open = false;
  for (const tag of tags) {
    if (open) groups[groups.length - 1] += ', ' + tag;
    else groups.push(tag);
    open = (open || /^[+-]?(?:\d+\.?\d*|\.\d+)::/.test(tag)) && !tag.endsWith('::');
  }
  return groups;
}

const aliases = new Map<string, string[]>([
  ...['raising hand', 'raising a hand', 'raising one hand'].map((key): [string, string[]] => [key, ['hand up', 'arm up']]),
  ['hand raised', ['hand up']], ['raising arm', ['arm up']],
  ['hand over nose', ['hand covering nose']], ['covering own nose', ['covering nose']],
  ['pressing skirt down', ['skirt held down']], ['pressing down own skirt', ['skirt held down']],
  ['wiping own tears', ['wiping tears']], ['holding a phone', ['holding phone']],
  ['holding an umbrella', ['holding umbrella']], ['pouting', ['pout']],
]);

export function normalizeEverydayMotion(tags: readonly string[]): string[] {
  const groups = groupWeightedTags(tags);
  const keyOf = (tag: string) => tag.includes(',') || tag.startsWith('-') ? '' : tokenKey(tag);
  const existing = new Set(groups.map(keyOf));
  const expanded = groups.flatMap(tag => {
    const targets = aliases.get(keyOf(tag));
    if (!targets) return [tag];
    const weight = tag.match(/^\+?[\d.]+::/)?.[0];
    const missing = targets.filter(target => !existing.has(target));
    return missing.flatMap((target, i) => {
      existing.add(target);
      return [weight && !i ? weight + target + '::' : target];
    });
  });
  return existing.has('skirt held down') && !['lifting skirt', 'skirt lift', 'pulling skirt up'].some(k => existing.has(k))
    ? expanded.filter(tag => !/^hands? on skirt$/.test(keyOf(tag))) : expanded;
}

export function classifyMotion(tag: string) {
  const key = tokenKey(tag);
  if (tag.startsWith('-')) return 0;
  if (/^(?:source|target|mutual)#/.test(key)) return 5;
  if (/^(?:shushing|finger to mouth|hand up|arm up|covering (?:both |own )?(?:eyes|face|nose)|hand covering nose|wiping tears|waving|pointing|peeking|bowing|biting own arm|skirt held down|outstretched arm)$/.test(key)) return 4;
  if (/^(?:holding|carrying) (?!another|her |his |their )/.test(key)) return 3;
  if (/^(?:sitting|standing|seated) (?:in|on|at) (?:the )?(?:left|center|right)$/.test(key)) return 2;
  if (/^(?:sitting|standing|lying|kneeling|seated)\b/.test(key)) return 1;
  return /\b(?:[a-z]+ing|kneel|hug|kiss|pressed|wrapped|hand on|arms? (?:around|raised|crossed)|hands? clasped)\b/.test(key) ? 2 : 0;
}

export function selectPrimaryMotion(tags: readonly string[]) {
  const ranks: number[] = tags.map(classifyMotion);
  const best = Math.max(0, ...ranks);
  if (!best) return tags.slice(0, 1);
  const i = ranks.indexOf(best);
  const family = [['shushing', 'finger to mouth'], ['hand up', 'arm up']].find(pair => pair.includes(tokenKey(tags[i])));
  if (family) return tags.filter(tag => family.includes(tokenKey(tag))).slice(0, 2);
  if (best === 3 && ranks[i - 1] === 2 && !/^looking /.test(tokenKey(tags[i - 1]))) return tags.slice(i - 1, i + 1);
  return tags.slice(i, i + (ranks[i + 1] >= 2 ? 2 : 1));
}
