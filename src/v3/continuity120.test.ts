import { expect, it } from 'vitest';
import { inferFallbackAppearance, mergeBodySlotPreservingDims, normalizeAppearanceForRender } from './appearancePool';
import { classifyAccessory, parseGarmentColor } from './clothingCompiler';
import { composeFrameFromSnapshot, projectTranslatedCast } from './composer';
import { buildV3SegmentedStory } from './segmenter';
import { frameHair } from './hairProjection';
import { buildStage2Payload, V3StoryStore } from './storyStore';
import type { Stage1EventInput, WardrobePatchInput } from './types';
import { templateToPreset, WARDROBE_TEMPLATES } from './wardrobePool';

const key = 'C02@W1';
const world = { id: 'W1', name: '学院', era: 'modern' };
const roundTrip = (store: V3StoryStore) => V3StoryStore.fromSnapshot(JSON.parse(JSON.stringify(store.toSnapshot())));
const school: WardrobePatchInput = {
  mode: 'replace_all', source: 'explicit', occasion: 'school', presetName: '校服',
  top: 'low-cut fitted blouse', bottom: 'short tight miniskirt', accessory: 'red necktie, backpack',
};
const wear = (store: V3StoryStore, ...patches: WardrobePatchInput[]) => store.applyStage1Delta(1, {
  world, events: patches.map((C02, i) => ({ id: String(i), wardrobePatch: { C02 } })),
  shots: patches.map((_, i) => ({ id: String(i), eventId: String(i), visible: ['C02'] })),
}).shotSnapshots.map(s => s.characters[0].wardrobe!);

it('120 floors survive serialized restoration before every delta', () => {
  let store = new V3StoryStore();
  let fixed = '', uniform = '', placeholder = '';
  for (let floor = 1; floor <= 120; floor++) {
    store = roundTrip(store);
    const away = floor >= 70 && floor < 90;
    const event: Stage1EventInput = { id: 'a', location: floor === 30 ? '教室' : '走廊' };
    if (floor === 3) event.bodyPatch = { C02: { eyes: 'ruby eyes', source: 'explicit' } };
    if (floor === 8) event.bodyPatch = { C02: { hair: 'silver hair', source: 'explicit' } };
    const clothes: Record<number, WardrobePatchInput> = {
      20: { state: ['twintails'] }, 21: { clearState: true }, 30: school,
      40: { mode: 'replace_all', occasion: 'gym', top: 'cute short-sleeve t-shirt', bottom: 'short casual shorts', accessory: 'badminton racket' },
      42: { usePreset: 'O01' }, 50: { slotConditions: { top: ['wet', 'dirty'] } },
      51: { usePreset: 'O02' }, 110: { usePreset: 'O01' },
    };
    if (clothes[floor]) event.wardrobePatch = { C02: clothes[floor] };
    const { shotSnapshots: shots } = store.applyStage1Delta(floor, {
      world: away ? { id: 'W2', name: '古城', era: 'ancient_wuxia' } : floor === 90 ? { ...world, id: 'W9' } : world,
      identityUpdates: floor === 15 ? [{ id: 'C02', canonical: '林青', gender: 'girl' }] : [],
      events: floor === 1 ? [event, { id: 'b', summary: '她走来' }] : [event],
      shots: (floor === 1 ? ['a', 'b'] : ['a']).map((eventId, i) => ({
        id: 'F' + floor + '_' + i, eventId, visible: away ? [] : ['C02'],
      })),
    });
    expect(shots[0].worldId).toBe(away ? 'W2' : 'W1');
    if (away) continue;
    const { body, wardrobe, canonical } = shots[0].characters[0];
    expect(body).toBeTruthy();
    if (floor === 1) {
      placeholder = canonical;
      expect(store.identities.get('C02')).toMatchObject({ provisional: true, provisionalSource: 'visible_orphan' });
      expect(body).toEqual(shots[1].characters[0].body);
      for (const part of [body!.hair, body!.eyes, body!.body, body!.extra]) expect(part).toMatch(/^[ -~]+$/);
      fixed = body!.hair;
    }
    if (floor >= 3) expect(body!.eyes).toContain('ruby eyes');
    if (floor === 3) expect(body!.dimensionSources).toMatchObject({ hairColor: 'inferred', eyeColor: 'explicit' });
    if (floor === 8) {
      expect(body!.hair).toContain('silver hair');
      expect(body!.hair).toContain(fixed.split(', ')[1]);
      expect(body!.dimensionSources?.hairColor).toBe('explicit');
      fixed = body!.hair;
    }
    expect(body!.hair).toBe(fixed);
    if (floor >= 15) {
      expect(canonical).toBe('林青');
      expect(store.identities.get('C02')?.aliases).toContain(placeholder);
      expect(store.identities.get('C02')?.provisional).toBeUndefined();
    }
    if (floor === 20) expect(buildStage2Payload(shots[0]).characters[0].fixedLook).toContain('twintails');
    if (floor === 21) expect(buildStage2Payload(shots[0]).characters[0].fixedLook).not.toContain('twintails');
    if (floor === 30) {
      uniform = wardrobe!.top;
      expect(parseGarmentColor(uniform)).toBeTruthy();
      expect(wardrobe!.accessory).toContain('backpack');
    }
    if (floor === 31) expect(wardrobe!.accessory).toBe('red necktie');
    if (floor === 40) expect(wardrobe!.accessory).toContain('racket');
    if (floor === 50) expect(wardrobe!.slotConditions?.top).toContain('wet');
    if (floor === 51) expect(wardrobe!.slotConditions).toBeUndefined();
    if (floor === 42 || floor >= 110) expect(wardrobe).toMatchObject({ top: uniform, activePresetId: 'O01', accessory: 'red necktie' });
  }
  expect(roundTrip(store).toSnapshot()).toEqual(store.toSnapshot());
  expect(store.closets.get(key)).toHaveLength(2);
});

it('requires present, visible, unambiguous female evidence', () => {
  const store = new V3StoryStore();
  store.applyStage1Delta(1, {
    events: [{ id: 'a', wardrobePatch: { C03: school } }, { id: 'b', timeline: 'memory' }],
    shots: [{ id: '1', eventId: 'a', visible: ['C02'], action: '她与他' },
      { id: '2', eventId: 'b', visible: ['C04'], action: '她' },
      { id: '3', eventId: 'a', visible: ['observer'], action: '她' }],
  });
  expect(store.identities.size).toBe(0);
});

it('promotes a remapped unique placeholder and rejects invalid snapshot sources', () => {
  const store = new V3StoryStore();
  wear(store, school);
  const alias = store.identities.get('C02')!.canonical;
  const copy = store.clone();
  copy.bodies.get(key)!.dimensionSources!.build = 'explicit';
  expect(store.bodies.get(key)!.dimensionSources!.build).toBe('inferred');
  const result = store.applyStage1Delta(2, { identityUpdates: [{ id: 'C09', aliases: [alias], canonical: '王兰' }] });
  expect(result.resolveRef('C09')).toBe('C02');
  expect(store.identities.get('C02')!.canonical).toBe('王兰');
  const bad = store.toSnapshot();
  Object.assign(bad.bodies[0][1].dimensionSources!, { hairColor: 'invalid' });
  expect(() => V3StoryStore.fromSnapshot(bad)).toThrow();
});

it('avoids occupied dimensions deterministically and preserves composite hair', () => {
  const args = { worldId: 'W1', characterId: 'C02', occupiedAppearances: [] };
  const a = inferFallbackAppearance(args);
  expect(inferFallbackAppearance(args)).toEqual(a);
  const b = inferFallbackAppearance({ ...args, occupiedAppearances: [a] });
  expect(b.hair).not.toContain(a.hair.split(', ')[0]);
  expect(b.extra).not.toBe(a.extra);
  expect(b.eyes).not.toContain(a.eyes.split(', ')[0]);
  const hair = mergeBodySlotPreservingDims('long straight black hair', 'red hair', 'hair');
  expect(hair.split(', ')).toEqual(expect.arrayContaining(['red hair', 'long hair', 'straight hair']));
});

it('recognizes every nonempty template core slot', () => {
  expect(WARDROBE_TEMPLATES).toHaveLength(184);
  for (const tpl of WARDROBE_TEMPLATES) for (const k of ['outer', 'dress', 'top', 'bottom'] as const) {
    if (tpl[k]) expect(parseGarmentColor(tpl[k]), tpl.id + ' ' + tpl[k]).toBeTruthy();
  }
});
it.each(['plaid', 'tartan', 'striped', 'floral', 'checkered', 'polka dot', 'silver buttons', 'gold embroidery',
  'black lace trim', 'white collar', 'red ribbon'])('ignores secondary detail %s', tag => {
  expect(parseGarmentColor('dress with ' + tag)).toBe('');
});

it.each(['observe', 'patch'] as const)('reveals color without losing the cut via %s', mode => {
  const store = new V3StoryStore();
  const [before, after] = wear(store, school, { mode, source: 'explicit', top: 'coral blouse' });
  expect(after.top).toBe('coral low-cut fitted blouse');
  expect(before.top.includes('coral')).toBe(mode === 'observe');
  expect(roundTrip(store).closets.get(key)![0]).toMatchObject({ top: after.top, slotColorSources: { top: 'explicit', bottom: 'inferred' } });
});

it('backfills only static details within one instance', () => {
  const [a, b, c] = wear(new V3StoryStore(), school, { mode: 'replace_all', top: 'white shirt' },
    { mode: 'observe', top: 'white silk shirt', wear: { sleeves: 'rolled' }, state: ['mud'], slotConditions: { top: ['wet'] } });
  expect(a.top).not.toContain('silk');
  expect(b.top).toBe(c.top);
  expect(b.slotConditions).toBeUndefined();
  expect(b.state).toEqual([]);
  expect(b.wear).toBeUndefined();
});

it('separates props and temporary jewelry from school design', () => {
  expect(classifyAccessory('ribbon tie')).toBe('wearable');
  expect(classifyAccessory('umbrella')).toBe('carried');
  expect(classifyAccessory('flower crown')).toBe('temporary_wearable');
  expect(classifyAccessory('mystery')).toBe('unknown');
  const store = new V3StoryStore();
  const [, b, c] = wear(store, school, {}, { accessory: 'ornate luxury jewelry' }, { usePreset: 'O01' });
  expect(b.accessory).toContain('backpack');
  expect(c.accessory).toContain('jewelry');
  expect(store.wardrobes.get(key)!.accessory).toBe('red necktie');
});

it('cleans all restoration paths without mutating input', () => {
  const store = new V3StoryStore();
  wear(store, school);
  const snap = store.toSnapshot();
  const dirty = 'belt, handbag';
  snap.wardrobes[0][1].accessory = snap.closets![0][1][0].accessory = dirty;
  for (const closets of [snap.closets, undefined]) {
    const clean = V3StoryStore.fromSnapshot({ ...snap, closets });
    expect(clean.wardrobes.get(key)!.accessory).toBe('belt');
    expect(clean.closets.get(key)![0].accessory).toBe('belt');
    expect(roundTrip(clean).toSnapshot()).toEqual(clean.toSnapshot());
  }
  expect(snap.wardrobes[0][1].accessory).toBe(dirty);
  expect(snap.closets![0][1][0].accessory).toBe(dirty);
  expect(templateToPreset({ ...WARDROBE_TEMPLATES[0], accessory: dirty }).accessory).toBe('belt');
});

it('shares inferred home/sleep but preserves distinct explicit designs of the same name', () => {
  const store = new V3StoryStore();
  const base: WardrobePatchInput = { mode: 'replace_all', presetName: '休息', occasion: 'sleep', source: 'explicit' };
  const [a, b, c, d] = wear(store, { ...base, top: 'button-up pajama top', bottom: 'pink pajama pants' },
    { ...base, source: 'inferred', occasion: 'home', top: 'soft lounge top' },
    { ...base, dress: 'red nightgown' }, { ...base, dress: 'blue bathrobe' });
  expect(b.top).toBe(a.top);
  expect([a, b, c, d].map(w => w.activePresetId)).toEqual(['O01', 'O01', 'O02', 'O03']);
  expect(store.closets.get(key)![0].top).toBe(a.top);
});

it('normalizes only rendering, suppressing loose contours on tied hair', () => {
  const raw = ['loose low ponytail', 'petite slender build', 'petite'];
  expect(normalizeAppearanceForRender(raw)).toEqual(['low ponytail', 'slender build', 'slender']);
  expect(raw[0]).toBe('loose low ponytail');
  expect(frameHair('long flowing hair, voluminous loose waves, loose hair', ['bun'])).toEqual(['long hair', 'wavy hair']);
});

it('promotes a distinctive alias, never a generic title', () => {
  const store = new V3StoryStore();
  store.applyStage1Delta(1, { world, events: [{ id: 'a' }],
    shots: [{ id: '1', eventId: 'a', visible: ['C02'], action: '双马尾女孩进门' }] });
  const update = store.applyStage1Delta(2, { identityUpdates: [
    { id: 'C03', canonical: '小红', aliases: ['女孩'] },
    { id: 'C04', canonical: '李明月', aliases: ['双马尾女孩'] },
  ] });
  expect(update.resolveRef('C03')).toBe('C03');
  expect(update.resolveRef('C04')).toBe('C02');
});

it('does not infer a world return from provisional cast', () => {
  const store = new V3StoryStore();
  wear(store, school);
  const next = store.applyStage1Delta(2, { world: { id: 'W2', era: 'modern', name: '滨海' },
    events: [{ id: 'a', actors: ['C02'] }] });
  expect(next.worldId).toBe('W2');
});

it('keeps explicit fragments when issuing a provisional record', () => {
  const store = new V3StoryStore();
  store.applyStage1Delta(1, { world, events: [{ id: 'a', bodyPatch: {
    C02: { hair: 'long straight black hair', body: 'young woman', source: 'explicit' },
  } }], shots: [{ id: 'a', eventId: 'a', visible: ['C02'] }] });
  expect(store.bodies.get(key)).toMatchObject({ hair: 'long straight black hair',
    dimensionSources: { hairColor: 'explicit', hairStyle: 'explicit', hairLength: 'explicit', eyeColor: 'inferred' } });
});

it('avoids same-scene conflicts and keeps color after restating the design', () => {
  const store = new V3StoryStore();
  const dress: WardrobePatchInput = { mode: 'replace_all', dress: 'tight low-cut mini dress' };
  store.applyStage1Delta(1, { world, events: [{ id: '1', wardrobePatch: { C02: dress, C03: dress, C04: dress } }] });
  const colors = [...store.wardrobes.values()].map(w => parseGarmentColor(w.dress));
  expect(new Set(colors).size).toBe(3);
  expect(colors).not.toContain('');
  const [a, b] = wear(store, dress, { mode: 'observe', dress: 'tight low-cut satin mini dress' });
  expect(parseGarmentColor(a.dress)).toBe(colors[0]);
  expect(parseGarmentColor(b.dress)).toBe(colors[0]);
  expect(store.closets.get(key)).toHaveLength(1);
});

it.each(['white shirt', 'denim jeans', 'coat', 'skirt', '衬衫'])('preserves literal %s', raw => {
  const [outfit] = wear(new V3StoryStore(), { mode: 'replace_all', outer: raw });
  expect(outfit.outer).toBe(raw);
});

it.each<WardrobePatchInput>([{ usePreset: 'O01' }, { mode: 'undress_all' }, { clearSlots: ['top'] }])(
  'does not backfill across %o', barrier => {
    const [first] = wear(new V3StoryStore(), school, barrier, { mode: 'observe', top: 'purple silk blouse' });
    expect(first.top).not.toContain('purple');
  });

it('projects normalized appearance through both render paths and stage 2 only', () => {
  const store = new V3StoryStore();
  const { shotSnapshots: [shot], resolveRef } = store.applyStage1Delta(1, { world,
    identityUpdates: [{ id: 'C02', canonical: '林青', gender: 'girl', body: {
      hair: 'black hair, long hair, loose low ponytail', body: 'petite slender build', source: 'explicit',
    } }], events: [{ id: 'e' }], shots: [{ id: 's', eventId: 'e', visible: ['C02'] }] });
  const single = composeFrameFromSnapshot(shot, { shotId: 's', actors: [], scene: ['park'] },
    { nlOn: false, lockedSize: null, resolveRef, segmented: buildV3SegmentedStory([{ id: 'P1', sourceLine: 1, text: '林青走进公园' }]) });
  const deep = projectTranslatedCast(shot, 'park', [
    { name: '林青', tag: 'girl, long hair, loose low ponytail, petite slender build', nl: '' },
  ], resolveRef);
  for (const rendered of [single.characters[0].tag, deep.characters[0].tag, buildStage2Payload(shot).characters[0].fixedLook]) {
    expect(rendered).toContain('low ponytail');
    expect(rendered).toContain('slender build');
    expect(rendered).not.toMatch(/petite|loose/);
  }
  expect(store.bodies.get(key)!.body).toBe('petite slender build');
  expect(shot.characters[0].body!.hair).toContain('loose low ponytail');
});

it('keeps explicit length while accepting the remaining dimensions of a compound reveal', () => {
  const store = new V3StoryStore();
  wear(store, school);
  for (const [floor, hair] of [[2, 'long hair'], [3, 'short straight silver hair']] as const) {
    store.applyStage1Delta(floor, { events: [{ id: 'a', bodyPatch: { C02: { hair, source: 'explicit' } } }] });
  }
  const body = roundTrip(store).bodies.get(key)!;
  expect(body.hair.split(', ')).toEqual(expect.arrayContaining(['long hair', 'straight hair', 'silver hair']));
  expect(body.hair).not.toContain('short');
  expect(body.dimensionSources).toMatchObject({ hairLength: 'explicit', hairStyle: 'explicit', hairColor: 'explicit' });
});

it('preserves template color provenance through rewear and permits a first explicit reveal', () => {
  const store = new V3StoryStore();
  wear(store, { usePreset: 'MG_D06' });
  const restored = roundTrip(store);
  const [first, second] = wear(restored, { usePreset: 'O01' }, { mode: 'patch', source: 'explicit', dress: 'red sundress' });
  expect(first.slotColorSources?.dress).toBe('inferred');
  expect(second.dress).toBe('red floral wrap sundress');
  expect(restored.closets.get(key)![0].slotColorSources?.dress).toBe('explicit');
});

it('rejects malformed identity and clothing metadata while accepting older omissions', () => {
  const store = new V3StoryStore();
  wear(store, school);
  const snapshot = store.toSnapshot();
  const identity = snapshot.identities[0][1];
  Object.assign(identity, { provisionalSource: 'bogus' });
  expect(() => V3StoryStore.fromSnapshot(snapshot)).toThrow();
  delete identity.provisionalSource;
  delete identity.provisional;
  delete snapshot.bodies[0][1].dimensionSources;
  const preset = snapshot.closets![0][1][0];
  Object.assign(preset.slotColorSources!, { invalid: 'explicit' });
  expect(() => V3StoryStore.fromSnapshot(snapshot)).toThrow();
  delete preset.slotColorSources;
  delete snapshot.wardrobes[0][1].slotColorSources;
  expect(V3StoryStore.fromSnapshot(snapshot).toSnapshot()).toEqual(snapshot);
});
