import { describe, expect, it } from 'vitest';
import { applyCharRefs, entriesAtPosition, type PositionedCharOp } from './charAnchors';
import { bindFrameCharacters, cleanProfileField, guardAppearance, guardProfileOps } from './appearanceGuard';
import { CLOTHING_LAYERS, visibilityMask } from './visibilityMask';
import { CharIdentityIndex } from '@/state/charIdentity';
import {
  applyCharTagOps, createCharTagNewOp, createCharTagSetOp, emptyCharFields, normalizeCharTagStore,
  type CharTagEntry,
} from '@/state/charTags';

const person: CharTagEntry = {
  name: '林雪', aliases: ['阿雪', 'Snow White'], source: 'manual', history: [], raw: '', desc: '', nl: '',
  fields: { ...emptyCharFields(), hair: 'blonde hair, long hair, wavy hair, high ponytail, blunt bangs',
    eyes: 'bright emerald eyes', extra: 'freckles, gold earrings', outfit: 'white shirt' },
};

describe('controlled identity and permanent fields', () => {
  it('resolves only explicit names and aliases including normalized width, case and spacing', () => {
    const names = new CharIdentityIndex([person]);
    for (const text of [' 林雪 ', '阿雪', ' ＳＮＯＷ  white ']) {
      expect(names.resolve(text)).toEqual({ kind: 'bound', name: '林雪' });
    }
    for (const text of ['雪', '小雪', '班长', '林雪同学']) expect(names.resolve(text).kind).toBe('unknown');
    expect(applyCharRefs('@阿雪', [person]).text).toContain('blonde hair');
    expect(applyCharRefs('@ＳＮＯＷ  White, ink', [person]).text).toContain('blonde hair');
  });
  it('keeps ambiguity explicit and refuses new, set and reference expansion', () => {
    const both = [person, { ...person, name: '江雪' }];
    expect(new CharIdentityIndex(both).resolve('阿雪')).toEqual({ kind: 'ambiguous', candidates: ['林雪', '江雪'] });
    expect(applyCharRefs('@阿雪', both).unknown).toEqual(['阿雪']);
    expect(guardProfileOps([
      { op: createCharTagNewOp({ ...person, name: '阿雪' })!, sourceLine: 0 },
      { op: createCharTagSetOp('阿雪', 'hair', 'blue hair')!, sourceLine: 0 },
    ], both, new Set())).toEqual([]);
  });
  it('retains validated aliases on hydrate and binds the original display name', () => {
    const [entry] = normalizeCharTagStore({ entries: [{ ...person, aliases: [' 阿雪 ', '林雪', '阿雪', '<a>', 24] }] });
    expect(entry.aliases).toEqual(['阿雪']);
    const chars = [{ name: '阿雪', tag: 'girl', nl: '' }];
    bindFrameCharacters(chars, [entry]);
    expect(chars[0].name).toBe('林雪');
  });
  it('protects locked aliases at admission and replay while allowing a real unlocked change at P', () => {
    const update = createCharTagSetOp('阿雪', 'hair', 'short black hair')!;
    const ops = [{ op: update, sourceLine: 3 }];
    const locked = new Set(['林雪']);
    expect(guardProfileOps(ops, [person], locked)).toEqual([]);
    expect(applyCharTagOps([person], [update], 1, locked)).toEqual([person]);
    const valid = guardProfileOps(ops, [person], new Set());
    expect(valid[0].op.name).toBe('林雪');
    expect(entriesAtPosition([person], valid, 2)[0].fields.hair).toBe(person.fields.hair);
    expect(entriesAtPosition([person], valid, 3)[0].fields.hair).toBe('short black hair');
  });
  it('rejects duplicate new on this floor or via an existing alias', () => {
    const op = createCharTagNewOp({ ...person, name: '阿雪' })!;
    const list = [{ op, sourceLine: 0 }, { op, sourceLine: 1 }];
    expect(guardProfileOps(list, [], new Set())).toHaveLength(1);
    expect(guardProfileOps(list, [person], new Set())).toHaveLength(0);
  });
  it('does not assign the same profile to two distinct actor blocks by alias', () => {
    const chars = ['林雪', '阿雪'].map(name => ({ name, tag: 'girl', nl: '' }));
    expect(bindFrameCharacters(chars, [person])).toEqual([undefined, undefined]);
    expect(chars.map(c => c.name)).toEqual(['林雪', '阿雪']);
  });
  it.each(['hair', 'eyes', 'skin', 'body', 'extra'] as const)('does not admit temporary material into %s', field => {
    expect(cleanProfileField(field, 'smile, rain, holding bag, girl, blushing, night, white dress, gold earrings, indoors, sitting')).toBe('');
    const proposed = { op: createCharTagSetOp('林雪', field, 'smile, holding bag')!, sourceLine: 0 };
    expect(guardProfileOps([proposed], [person], new Set())).toEqual([]);
  });
  it('filters individual atoms and refuses incomplete new profiles, without editing inputs', () => {
    const op = createCharTagNewOp({ ...person, nl: 'She is holding a bag.' })!;
    op.fields.hair = 'long black hair, smile, blue skirt';
    op.fields.eyes = 'blue eyes, rain';
    op.fields.skin = 'pale skin, sweat';
    op.fields.body = 'slim, standing';
    const list: PositionedCharOp[] = [{ op, sourceLine: 0 }];
    expect(guardProfileOps(list, [], new Set())[0].op).toMatchObject({
      nl: '', fields: { hair: 'long black hair', eyes: 'blue eyes', skin: 'pale skin', body: 'slim', extra: 'freckles' },
    });
    expect(op.fields.hair).toContain('smile');
    op.fields.hair = 'smile';
    expect(guardProfileOps(list, [], new Set())).toEqual([]);
    op.fields.hair = 'short silver hair';
    op.fields.eyes = 'rain';
    expect(guardProfileOps(list, [], new Set())).toEqual([]);
  });
});

describe('visibility-aware appearance', () => {
  it('preserves unrelated order and weight, replaces conflicts and adds missing traits once', () => {
    const result = guardAppearance('upper body', 'girl, 1.2::smile::, blue hair, short hair, ink, red eyes, looking away', person);
    expect(result).toBe('girl, 1.2::smile::, ink, looking away, blonde hair, long hair, wavy hair, high ponytail, blunt bangs, bright emerald eyes, freckles');
    expect(guardAppearance('upper body', result, person)).toBe(result);
    expect(person.fields.extra).toContain('gold earrings');
  });
  it.each(['head out of frame', 'head_out_of_frame', 'pov hands', 'hand_focus', 'foot focus', 'ear_focus',
    'from behind', 'back view', 'lower body'])('does not auto-fill on %s', cue => {
    expect(guardAppearance('medium shot, ' + cue, 'girl, holding book', person)).toBe('girl, holding book');
    expect(guardAppearance('medium shot', 'girl, ' + cue, person)).toBe('girl, ' + cue);
  });
  it.each(['closed eyes', 'eyes closed', 'sunglasses', 'black sunglasses', 'blindfold', 'face buried in knees', 'hair over eyes'])(
    'does not fill iris for %s and never persists the mask', cue => {
      expect(guardAppearance('upper body', 'girl, ' + cue, person)).not.toContain('emerald');
      expect(guardAppearance('upper body', 'girl', person)).toContain('bright emerald eyes');
    },
  );
  it.each(['close-up', 'upper body, close-up', 'portrait', 'face focus', 'head_focus'])('protects faces on %s', shot => {
    const mask = visibilityMask(shot, 'girl');
    expect(mask).toMatchObject({ face: true, iris: true, hair: true, length: false, body: false });
    expect(mask.exemptLayers.size).toBe(8);
    const entry = { ...person, fields: { ...person.fields, hair: 'long black hair' } };
    expect(guardAppearance(shot, 'girl, red hair, blue eyes', entry)).toBe('girl, black hair, bright emerald eyes, freckles');
    expect(guardAppearance(shot, 'girl, closed eyes', entry)).not.toContain('emerald');
    expect(guardAppearance(shot, 'girl, back view', entry)).toBe('girl, back view');
  });
  it('isolates eye and hair details and respects explicit head crops', () => {
    expect(guardAppearance('eyes_focus', 'girl', person)).toBe('girl, bright emerald eyes');
    expect(guardAppearance('hair focus', 'girl', person)).toContain('blonde hair');
    expect(guardAppearance('hair focus', 'girl', person)).not.toContain('eyes');
    expect(guardAppearance('close-up, hands only', 'girl', person)).toBe('girl');
  });
  it('does not overwrite temporary wig or invent face evidence on a neutral unknown crop', () => {
    expect(guardAppearance('medium shot', 'girl, blue wig, blue hair', person)).toContain('blue hair');
    expect(guardAppearance('ink', 'girl, holding pen', person)).toBe('girl, holding pen');
  });
  it('recognizes already present compound hair without duplicating or reordering it', () => {
    const fixed = { ...person, fields: { ...person.fields, hair: 'long blonde hair', eyes: '', extra: '' } };
    const tag = 'girl, blonde hair, looking away, long hair';
    expect(guardAppearance('upper body', tag, fixed)).toBe(tag);
    expect(guardAppearance('medium shot, pov', 'girl, hands reaching from bottom', person))
      .toBe('girl, hands reaching from bottom');
  });
  it('keeps mixed-eye colors and stable marks, never adding signature clothing', () => {
    const result = guardAppearance('full body', 'girl, green eyes', { ...person, fields: { ...person.fields, extra: 'heterochromia' } });
    expect(result).toContain('green eyes');
    expect(result).not.toContain('bright emerald eyes');
    expect(result).not.toContain('white shirt');
  });
});

describe('exempt layers are a read-only projection', () => {
  it.each([
    ['open shirt', 'top', 'open'], ['skirt_lift', 'bottom', 'lifted'],
    ['pants down', 'bottom', 'lowered'], ['torn jacket', 'outer', 'damaged'],
    ['no bra', 'innerwear', 'removed'], ['underwear removed', 'innerwear', 'removed'],
    ['no shoes', 'footwear', 'removed'], ['barefoot', 'legwear', 'removed'],
  ] as const)('exempts %s on the relevant layer', (tag, layer, modifier) => {
    const mask = visibilityMask('full body', tag);
    expect(mask.exemptLayers.has(layer)).toBe(true);
    expect(mask.modifiers.get(layer)?.has(modifier)).toBe(true);
    expect(mask.exemptLayers.has('dress')).toBe(false);
  });
  it('distinguishes socks from shoes, exempts all on global removal or unknown detail crop', () => {
    expect(visibilityMask('full body', 'no shoes').exemptLayers.has('legwear')).toBe(false);
    for (const tag of ['hands_focus', 'head out of frame', 'undressed', 'clothes removed']) {
      expect(visibilityMask('full body', tag).exemptLayers.size).toBe(CLOTHING_LAYERS.length);
    }
  });
  it('distinguishes damaged clothing from removal, without marking unaffected layers as removed', () => {
    const mask = visibilityMask('full body', 'torn clothing, no shoes');
    expect([...mask.modifiers.get('innerwear')!]).toEqual(['damaged']);
    expect([...mask.modifiers.get('footwear')!]).toEqual(['damaged', 'removed']);
    expect(visibilityMask('full body', 'underwear pulled-down').modifiers.get('innerwear')).toContain('lowered');
  });
  it('exempts exposed chest, crotchless legwear, and headless detail focus crops from forced backfill', () => {
    const chestMask = visibilityMask('cowboy shot', 'breasts out, open shirt');
    expect(chestMask.exemptLayers.has('top')).toBe(true);
    expect(chestMask.exemptLayers.has('innerwear')).toBe(true);
    const legMask = visibilityMask('full body', 'crotchless pantyhose');
    expect(legMask.exemptLayers.has('legwear')).toBe(true);
    const detailMask = visibilityMask('straight-on, front view, crotch focus, close-up', 'girl, pale skin, navel, stomach');
    expect(detailMask.hair).toBe(false);
    expect(detailMask.iris).toBe(false);
    expect(detailMask.exemptLayers.size).toBe(CLOTHING_LAYERS.length);
  });
});
