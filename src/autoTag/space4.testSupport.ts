import { readFileSync } from 'node:fs';
type Sample = { test: string; paragraphs: string[]; input: string; expect: string; forbid: string };
export const samples: Sample[] = JSON.parse(
  readFileSync(new URL('./space4Replay.test.json', import.meta.url), 'utf8'),
).cases;
export function replay(test: string) {
  const rows = samples.filter((s) => s.test === test);
  if (rows.length !== 1) throw new Error('missing or ambiguous replay ' + test);
  return structuredClone(rows[0]);
}
import type { ImageInsertion } from './protocol';
import { emptyCharFields, type CharTagEntry } from '../state/charTags';
export const seg = (...lines: string[]) =>
  lines.map((text, sourceLine) => ({ text, sourceLine, id: 'P' + (sourceLine + 1) }));
export const person = (name = '甲', aliases: string[] = []): CharTagEntry => ({
  name,
  aliases,
  source: 'manual',
  desc: '',
  history: [],
  raw: '',
  nl: '',
  fields: { ...emptyCharFields(), hair: 'black hair, medium hair, straight hair', eyes: 'brown eyes' },
});
export const frame = (
  tag = 'girl',
  base = '1girl, medium shot',
  nl = '',
  name = '甲',
  p = 1,
): ImageInsertion => ({
  position: 'P' + p,
  sourceLine: p - 1,
  size: 'portrait',
  tag: base,
  nl,
  negative: '',
  characters: [{ name, tag, nl: '' }],
});
