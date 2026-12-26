import { describe, expect, it } from 'vitest';
import { appliedReasons, createDiagnostic, recordAppearance, wardrobeChanges } from './consistencyDiagnostic';
import { diagnosticView } from '@/pages/history/diagnosticView';
import { parseOutfit } from './wardrobeLayers';
import { wardrobeDelta } from './wardrobe';

const source = '走廊里只剩一盏昏暗的灯。\n她停下。';
const original = [{ nl: 'Original.' }];
const patch = { index: 0, position: 'P1', reason: '更正光线' };
const older = [{ name: '苏雨', floor: 1, source: 'floor' as const, outfit: '',
  state: parseOutfit('blue skirt, red blouse, wet coat, black boots, tear trails') }];

describe('compact diagnostic projection', () => {
  it.each([
    ['Original.', true, 'preserved'], ['Night falls.', true, 'synced'], ['', false, 'off'],
  ] as const)('records only the actual NL outcome %s / %s', (nl, on, state) => {
    const fixes = appliedReasons([patch], original, [{ nl }], on, source);
    expect(fixes).toEqual([{ ...patch, nl: state }]);
  });
  it.each(['Bearer abc', 'api_key=123', 'sk-example', 'https://host/chat', '<xml>', 'abc\n123',
    '泄露' + source, '照搬走廊里只剩一盏昏暗的灯。', '她停下。', '原文含她停下。', 'ｓｋ－abc', 'x'.repeat(80)])('rejects unsafe reason %s', reason => {
    const report = createDiagnostic(2, 'focus');
    report.reasons = appliedReasons([{ ...patch, reason }], original, original, true, source);
    expect(report.reasons[0].reason).toBe('已隐藏原始说明');
    expect(diagnosticView(report).text).not.toContain(reason);
  });
  it('summarizes changed blocks by name without copying raw channel, response or unrelated fields', () => {
    const report = createDiagnostic(2, 'replace');
    for (const name of ['苏雨', '苏雨', 'sk-key', '阿明']) recordAppearance(report, name, source);
    expect(report.appearance).toEqual([
      { name: '苏雨', count: 2 }, { name: '匿名角色', count: 1 }, { name: '阿明', count: 1 },
    ]);
    const copied = diagnosticView(Object.assign(report, { response: 'private', apiKey: 'secret', body: source })).text;
    expect(copied).toContain('外貌守卫修正 4 个角色块');
    expect(copied).not.toMatch(/private|secret|走廊|sk-key/);
  });
  it('summarizes mutual exclusion, explicit removal and attachments, omitting unchanged clothes and raw tags', () => {
    const delta = wardrobeDelta(new Map([['苏雨', parseOutfit('black dress, no shoes, sweat')]]), 0);
    const changes = wardrobeChanges(older, delta, source);
    expect(changes).toMatchObject([{ name: '苏雨', added: ['sweat'], layers: [
      { layer: 'dress', state: 'set' }, { layer: 'top', state: 'cleared' },
      { layer: 'bottom', state: 'cleared' }, { layer: 'footwear', state: 'cleared' },
    ] }]);
    expect(JSON.stringify(changes)).not.toMatch(/black dress|blue skirt|coat|shoes|boots/);
    expect(wardrobeChanges(older, wardrobeDelta(new Map([['苏雨', parseOutfit('red blouse')]]), 0), source)).toEqual([]);
  });
  it('tracks day reset on imageless floors, with clearing of physical state', () => {
    const changes = wardrobeChanges(older, { v: 1, swipe: 0, reset: 'day', entries: {}, states: {} }, source);
    expect(changes[0].layers).toHaveLength(8);
    expect(changes[0].layers.every(layer => layer.state === 'stale')).toBe(true);
    expect(changes[0].removed).toContain('tearTrail');
    expect(changes[0].layers[0].removed).toContain('wet');
  });
});
