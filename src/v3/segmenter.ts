import type { TargetSegment } from '@/autoTag/clean';
import type { V3SegmentedStory } from './types';

// 标点簇和紧随的右引号/括号属于前句。数字间的小数点留在原句中。
const SENTENCE_END = /(?:[。！？!?]|(?<!\d)\.|\.(?!\d))+[”’」』"'）)】\]》〉〕〗}］｝]*/gu;

export function buildV3SegmentedStory(segments: readonly TargetSegment[]): V3SegmentedStory {
  const sentences = new Map<string, string>();
  const anchors: V3SegmentedStory['anchors'] = [];
  const anchorMap: V3SegmentedStory['anchorMap'] = new Map();
  for (const { id: paragraphId, sourceLine, text } of segments) {
    const target = { paragraphId, sourceLine };
    let start = 0;
    let index = 0;
    const append = (end: number) => {
      const sentence = text.slice(start, end).trim();
      start = end;
      if (!sentence) return;
      const id = `${paragraphId}.${++index}`;
      anchors.push({ id, ...target, text: sentence });
      sentences.set(id, sentence);
      anchorMap.set(id, target);
      anchorMap.set(paragraphId, target);
    };
    for (const match of text.matchAll(SENTENCE_END)) append(match.index + match[0].length);
    append(text.length);
  }
  const story = {
    anchors, anchorMap,
    formattedText: anchors.map(({ id, text }) => `[${id}] ${text}`).join('\n'),
  };
  indexes.set(story, sentences);
  return story;
}

const indexes = new WeakMap<V3SegmentedStory, ReadonlyMap<string, string>>();

export function lookupSegmentedSentence(pos: string, story?: V3SegmentedStory) {
  const raw = pos.normalize('NFKC').replace(/\s+/g, '');
  if (!/^(?:P\d+\.\d+|\[P\d+\.\d+\])$/i.test(raw)) return;
  const id = normalizeV3Anchor(raw);
  if (!story || !id?.includes('.')) return;
  let index = indexes.get(story);
  if (!index) {
    index = new Map(story.anchors.map(a => [a.id, a.text]));
    indexes.set(story, index);
  }
  return index.get(id);
}

export function normalizeV3Anchor(pos?: string) {
  return pos?.normalize('NFKC').toUpperCase().replace(/\s+/g, '').match(/P\d+(?:\.\d+)?/)?.[0];
}

export function resolveAnchor(pos: string | undefined, segmented: V3SegmentedStory) {
  const { anchorMap, anchors } = segmented;
  const id = normalizeV3Anchor(pos);
  if (id) {
    const paragraph = id.split('.')[0];
    const target = anchorMap.get(id) ?? anchorMap.get(paragraph);
    if (target) return target;
    const wanted = Number(paragraph.slice(1));
    let nearest;
    let distance = Infinity;
    for (const [key, anchor] of anchorMap) {
      if (key !== anchor.paragraphId) continue;
      const delta = Math.abs(Number(key.slice(1)) - wanted);
      if (delta < distance) {
        distance = delta;
        nearest = anchor;
      }
    }
    if (nearest) return nearest;
  }
  const first = anchors[0];
  return { paragraphId: first?.paragraphId ?? 'P1', sourceLine: first?.sourceLine ?? 0 };
}
