import { describe, expect, it } from 'vitest';
import { emptyCharFields, type CharTagEntry } from '@/state/charTags';
import { prepareTargetText } from './clean';
import type { ImageInsertion, StoryEvent } from './protocol';
import { lintStoryConsistency } from './storyConsistencyLint';

const frame = (position: string, tag: string, tags: string[], nl = ''): ImageInsertion => ({
  position, tag, sourceLine: Number(position.slice(1)) - 1, nl, size: 'portrait', negative: '',
  characters: tags.map((value, i) => ({ name: ['林雪', '周文', '小陈'][i], tag: value, nl: '' })),
});
const scan = (images: ImageInsertion[], text = '她站在门口。\n她点头。', events?: StoryEvent[], profiles?: CharTagEntry[]) =>
  lintStoryConsistency({ plan: { images, changes: [], events }, segments: prepareTargetText(text, []).segments, profiles });
const codes = (image: ImageInsertion) => scan([image]).lintHints.map(h => h.code);

describe('story consistency hints', () => {
  it.each([
    ['1girl, 1boy', ['girl'], 'CAST_COUNT'],
    ['2girls', ['girl', 'boy'], 'CAST_GENDER'],
    ['1girl', [], 'CAST_COUNT'],
    ['1girl, 1boy', ['girl', 'girl'], 'CAST_GENDER'],
    ['no humans', ['boy'], 'CAST_COUNT'],
    ['pov, 1girl', ['girl', 'boy'], 'CAST_COUNT'],
  ] as const)('finds a roster conflict for %s %j', (base, tags, code) => {
    expect(codes(frame('P1', base, [...tags]))).toContain(code);
  });
  it.each([
    ['1girl, 1boy', ['girl', 'boy']],
    ['2girls', ['girl', 'woman']],
    ['1girl, 1boy, pov', ['girl']],
    ['1girl, pov', ['girl', 'boy, pov hands, head out of frame']],
    ['1girl, 1boy, pov', ['girl', 'boy, head out of frame']],
    ['1girl, 1boy', ['girl', 'holding pen']],
  ] as const)('allows valid and partly unspecified rosters %s %j', (base, tags) => {
    expect(codes(frame('P1', base, [...tags]))).toEqual([]);
  });
  it('uses chronological order, original index and a shared cutoff without mutating the candidate', () => {
    const images = [frame('P2', 'daylight, outdoors', ['girl']), frame('P1', 'night, indoors', ['girl']),
      frame('P2', 'outdoors, morning', ['girl'])];
    const before = JSON.stringify(images);
    const { lintHints, group, fast } = scan(images);
    expect(lintHints).toEqual([
      { index: 0, position: 'P2', code: 'TIME_JUMP', message: expect.any(String) },
      { index: 0, position: 'P2', code: 'SPACE_JUMP', message: expect.any(String) },
    ]);
    expect(group).toEqual({ position: 'P2', indices: [0, 2] });
    expect(fast).toBe(false);
    expect(JSON.stringify(images)).toBe(before);
  });
  it.each(['次日，她走出了屋子。', '天亮了，她来到街上。', '旧照里，她站在街上。'])('respects narrative transition %s', line => {
    const pair = [frame('P1', 'night, indoors', ['girl']), frame('P2', 'daylight, outdoors', ['girl'])];
    expect(scan(pair, '她没动。\n' + line).lintHints).toEqual([]);
  });
  it('does not treat an intended exit as a completed change of place', () => {
    const pair = [frame('P1', 'night, indoors', []), frame('P2', 'night, outdoors', [])];
    expect(scan(pair, '还在屋里。\n她正要走出门。').lintHints[0].code).toBe('SPACE_JUMP');
  });
  it('does not treat a repeated night cue as evidence for a jump to daylight', () => {
    const pair = [frame('P1', 'night, indoors', []), frame('P2', 'morning, indoors', [])];
    expect(scan(pair, '深夜。\n深夜的走廊依旧安静。').lintHints[0].code).toBe('TIME_JUMP');
  });
  it.each(['black coat', 'holding umbrella', 'camera', 'black_jacket'])('flags possible duplicate %s', prop => {
    expect(codes(frame('P1', '1girl, 1boy', ['girl, ' + prop, 'boy, ' + prop]))).toContain('SHARED_ITEM');
  });
  it('does not conflate looking at one umbrella, matching pairs or different colored coats', () => {
    expect(codes(frame('P1', 'rain', ['girl, holding umbrella, blue coat', 'boy, under umbrella, black coat']))).toEqual([]);
    expect(scan([frame('P1', 'rain', ['girl, umbrella', 'boy, umbrella'])], '他们各自拿着一把伞。').lintHints).toEqual([]);
  });
  it.each(['First-person view of the square.', "A hand touches the viewer's sleeve.", 'The viewer’s hand is visible.'])(
    'flags missing POV in %s', nl => {
      expect(codes(frame('P1', 'street', ['girl'], nl))).toContain('POV_MISSING');
      expect(codes(frame('P1', 'street, pov', ['girl'], nl))).toEqual([]);
    },
  );
  it('checks residual compound iris per actor and distinguishes glass from mirrors', () => {
    expect(codes(frame('P1', 'glass window', ['girl, closed eyes, bright emerald eyes, reflection'])))
      .toEqual(['CLOSED_IRIS', 'NO_MIRROR']);
    expect(codes(frame('P1', 'mirror', ['girl, closed eyes, reflection', 'boy, dark blue eyes']))).toEqual([]);
  });
  it('compares visible profile and clothing evidence and exempts crops', () => {
    const profiles: CharTagEntry[] = [{ name: '林雪', aliases: ['阿雪'], source: 'manual', raw: '', desc: '', nl: '',
      fields: { ...emptyCharFields(), hair: 'black hair', eyes: 'green eyes' }, history: [] }];
    const a = frame('P1', 'upper body', ['girl, black hair, white shirt']);
    const b = frame('P2', 'upper body', ['girl, red hair, blue eyes, red shirt']);
    b.characters[0].name = '阿雪';
    expect(scan([a, b], undefined, [], profiles).lintHints.map(h => h.code))
      .toEqual(['APPEARANCE_CONFLICT', 'WARDROBE_CONFLICT']);
    b.tag = 'hand focus, close-up';
    expect(scan([a, b], undefined, [], profiles).lintHints).toEqual([]);
    profiles.push({ ...profiles[0], name: '李雪' });
    expect(scan([b], undefined, [], profiles).lintHints[0].code).toBe('IDENTITY_AMBIGUOUS');
  });
  it('consumes scene, handoff and break in P order without retroactive ownership', () => {
    const images = [frame('P1', 'night, indoors', ['girl, holding camera']),
      frame('P2', 'morning, outdoors', ['girl, holding camera'])];
    const events: StoryEvent[] = [{ p: 'P2', op: 'scene', value: 'next morning outdoors' },
      { p: 'P2', op: 'handoff', who: '林雪', to: '周文', what: 'camera' }];
    expect(scan(images, undefined, events).lintHints.map(h => [h.index, h.code])).toEqual([[1, 'PROP_OWNER']]);
    events.push({ p: 'P2', op: 'break', what: 'camera' });
    expect(scan(images, undefined, events).lintHints.map(h => [h.index, h.code])).toEqual([[1, 'PROP_BROKEN']]);
    images[1].characters[0].tag = 'girl, broken camera';
    expect(scan(images, undefined, events).lintHints).toEqual([]);
  });
  it('classifies intent, scene change and unobserved event signals above L0', () => {
    const images = [frame('P1', '1girl, upper body', ['girl, holding book'])];
    expect(scan(images).fast).toBe(true);
    for (const text of ['次日清晨。', '她换上外套。', '照片中她微笑。', '她差点滑倒。']) {
      expect(scan(images, text).fast).toBe(false);
    }
    expect(scan(images, undefined, [{ p: 'P2', op: 'condition', who: '林雪', value: 'wet' }]).fast).toBe(false);
  });
  it('does not false-positive NO_MIRROR on ambient rain/wet/neon surface reflections', () => {
    const images = [frame('P1', '1girl, solo, upper body, rain, neon lights, wet reflections, night', ['girl, silver hair'])];
    expect(scan(images).lintHints.map(h => h.code)).not.toContain('NO_MIRROR');
  });
  it('fast-paths clean low-risk two-character frames to L0 while escalating high-risk interactions and 3+ casts', () => {
    const calmPair = frame('P1', '1girl, 1boy, indoors, medium shot', ['girl, standing, smiling', 'boy, standing, looking at another']);
    expect(scan([calmPair]).fast).toBe(true);
    const riskyPair = frame('P1', '1girl, 1boy, piggyback, cowboy shot', ['girl, arms around another\'s neck', 'boy, carrying']);
    expect(scan([riskyPair]).fast).toBe(false);
    const trio = frame('P1', '2girls, 1boy, indoors', ['girl, standing', 'girl, standing', 'boy, standing']);
    expect(scan([trio]).fast).toBe(false);
  });
});
