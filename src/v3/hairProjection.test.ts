import { expect, it } from 'vitest';
import { deriveRenderHair } from './hairProjection';

it.each([
  ['long straight hair', 'long'], ['long wavy hair', 'long'], ['boyish short hair', 'short'],
  ['short curly hair', 'short'], ['medium layered hair', 'medium'], ['short bob cut', 'short'],
  ['pixie cut', 'short'], ['wavy bob cut, shoulder-length hair', 'medium'],
  ['bob cut, long straight hair', 'long'], ['chin-length hair', 'short'],
  ['1.3::bangs, collarbone-length hair::', 'medium'], ['-1::short hair, bangs::, waist-length hair', 'long'],
])('anchors %s after the winning tag and only once', (hair, length) => {
  const input = hair + ', blue hair';
  const result = deriveRenderHair(input, []);
  expect(result.nativeAnchor).toBe(length + ' hair');
  expect(result.tags.join(', ')).toBe(hair + ', ' + length + ' hair, blue hair');
  expect(deriveRenderHair(result.tags.join(', '), [])).toEqual({ ...result, nativeAnchor: undefined });
});

it.each([
  'very long hair', 'very short hair', 'long hair, wavy hair', 'long bangs', 'medium brown hair', 'medium silver hair',
  'jellyfish cut, short outer hair, long inner hair', 'two-tiered hair, bob cut',
  'short outer hair, long inner hair, bob cut', '1.2::straight hair, long_hair::, long straight hair',
  'shoulder-length hair, 1.2::medium hair::', '-1::long straight hair, short hair::',
])('leaves %s alone', hair => {
  const result = deriveRenderHair(hair, []);
  expect(result.tags.join(', ')).toBe(hair);
  expect(result.nativeAnchor).toBeUndefined();
});

it('does not confuse silver color with tied length', () => {
  expect(deriveRenderHair('medium silver hair, high ponytail', []).inferred?.length).toBe('long');
});
