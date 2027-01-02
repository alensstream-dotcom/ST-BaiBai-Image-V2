// 只供正向画面通道调用。明确列举视觉特效，不按 blur / smear / photo 等单词模糊匹配。
const effects = /\b(?:(?:(?:sharp|impact)[ _-]+)?motion[ _-]+lines?|(?:action|speed|impact)[ _-]+lines?|motion[ _-]+(?:blur|trails?)|after[ _-]?images?|multiple[ _-]+exposure|smear[ _-]+frames?|dynamic[ _-]+angle)\b/gi;
const cameraEntity = /^(?:surveillance[ _-]+camera|security[ _-]+camera|cctv(?:[ _-]+camera)?)$/i;
const sceneStyle = /^(?:photorealistic|raw[ _-]+photo)$/i;
const weight = /([+-]?(?:\d+\.?\d*|\.\d+)::)([\s\S]*?)::/g;

function record(removed: string[], value: string) {
  if (!removed.includes(value)) removed.push(value);
  return '';
}

// 先清理权重组内部，再重包幸存的成员。整组删除时连同权重边界一起删除。
export function scrubVisualTags(value: string, removed: string[], scene = false): string {
  let cameraSeen = false;
  const positive = value.replace(weight, (_, prefix, body) => prefix.startsWith('-') ? '' : body).replace(/[_-]/g, ' ');
  const physical = /\b(?:wall|ceiling|installation|mounted|holding|broken|installed|mounting)\b/i.test(positive)
    && !/\b(?:view|footage|perspective|pov)\b/i.test(positive);
  const candidate = (tag: string) => /^security camera view$/i.test(tag) || (!physical && cameraEntity.test(tag));
  const weightedView = scene && [...value.matchAll(weight)].some(match =>
    !match[1].startsWith('-') && match[2].split(/[,，;；\n]+/).some(tag => candidate(tag.trim())));
  const clean = (tags: string, wrapper = '') => tags.split(/[,，;；\n]+/).map(raw => {
    const tag = raw.trim();
    if (scene && !wrapper.startsWith('-') && candidate(tag)) {
      if (cameraSeen || (weightedView && !wrapper)) return '';
      cameraSeen = true;
      return 'security camera view';
    }
    if (scene && sceneStyle.test(tag)) return record(removed, tag);
    return scrubVisualNl(tag, removed);
  }).filter(Boolean).join(', ');
  const result: string[] = [];
  let start = 0;
  for (const match of value.matchAll(weight)) {
    result.push(clean(value.slice(start, match.index)));
    const group = clean(match[2], match[1]);
    if (group) result.push(match[1] + group + '::');
    start = match.index + match[0].length;
  }
  result.push(clean(value.slice(start)));
  return result.filter(Boolean).join(', ');
}

export function scrubVisualNl(value: string, removed: string[]): string {
  // 先用标记保留词位，才能同时处理整句特效、插入分句和句尾 with 列举。
  const marked = value.replace(effects, fx => {
    record(removed, fx);
    return '\u0000';
  });
  if (marked === value) return value;
  return marked
    .replace(/[+-]?(?:\d+\.?\d*|\.\d+)::\u0000::/g, '\u0000')
    .replace(/(?:\u0000\s*(?:,|and|or|&)\s*)+\u0000/gi, '\u0000')
    .replace(/(^|[,.!?;]\s*)\s*(?:(?:and|with|using|a|the|some|strong|subtle|dramatic|sharp|faint)\s+)*\u0000(?:\s+(?:around|behind|along|across|near|on|follow\w*|trail\w*|emphasi[sz]\w*|surround\w*|radiat\w*|accent\w*|streak\w*)\b[^,.!?;]*)?(?=[,.!?;]|$)/gi, '$1')
    .replace(/\s*\b(?:with|using|showing|leaving|creating|and|or|at|from)\s+(?:(?:a|the|some|strong|subtle|dramatic|sharp|faint)\s+)*\u0000(?!\s+and\b)/gi, '')
    .replace(/\u0000\s*(?:(?:and|or)\s+)?/gi, '')
    .replace(/\s+([,;.!?])/g, '$1')
    .replace(/[,;]+(?=[,;.!?]|$)|^[,;.!?]+\s*|([.!?])[,;.!?]+/g, '$1')
    .replace(/\s{2,}/g, ' ').trim();
}
