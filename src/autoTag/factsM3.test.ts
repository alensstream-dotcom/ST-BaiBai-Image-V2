import { beforeEach, afterEach, it, expect } from 'vitest';
import { factPolicy } from './visibilityMask';
import type { ImageInsertion } from './protocol';
import { readFileSync } from 'node:fs';
const cases = JSON.parse(readFileSync(new URL('./factReplay.test.json', import.meta.url), 'utf8'))
  .cases as Array<{
  anchor: string;
  segments: { id: string; text: string }[];
  signals: string[];
  cutoff: string;
  expect: { op: string; target: string; values: string[] }[];
}>;
function replay(anchor: string) {
  return cases.find((x) => x.anchor === 'F' + anchor)!;
}
const saved = factPolicy.mode;
beforeEach(() => {
  factPolicy.mode = 'enforced';
});
afterEach(() => {
  factPolicy.mode = saved;
});
const frame = (actor = 'girl', base = '1girl, medium shot', nl = '', names = ['甲']): ImageInsertion => ({
  position: 'P1',
  sourceLine: 0,
  size: 'portrait',
  tag: base,
  nl,
  negative: '',
  characters: names.map((name) => ({ name, tag: actor, nl: '' })),
});
import { reconcileWardrobe } from './wardrobePlan';
import { parseOutfit, mergeWardrobe, readState, cleanWardrobeNote, outfitText } from './wardrobeLayers';
import { wardrobeHistory, readWardrobeFloorDelta, WARDROBE_META_OVERRIDE_KEY } from './wardrobe';
import { outfitTransitions } from './wardrobeScene';
const entry = (outfit: string, name = '甲') => ({
  name,
  outfit,
  state: parseOutfit(outfit),
  source: 'floor' as const,
  floor: 1,
});
const seg = (...xs: string[]) => xs.map((text, i) => ({ id: 'P' + (i + 1), text, sourceLine: i }));
function dress(
  text: string | string[],
  raw = '',
  actor = '',
  tail = '',
  base = '1girl, full body',
  others: Record<string, string> = {},
) {
  const entries = [entry(raw), ...Object.entries(others).map(([name, s]) => entry(s, name))];
  const segments = seg(...[text].flat());
  const image = { ...frame(actor, base), ...segments.at(-1)!, position: segments.at(-1)!.id };
  const delta = reconcileWardrobe({
    history: { entries, continuing: false },
    profiles: [],
    plan: { changes: [], images: actor ? [image] : [], wardrobe: { 甲: tail } },
    segments,
    swipe: 0,
  });
  const state = (name = '甲') =>
    mergeWardrobe(
      entries.find((e) => e.name === name)?.state ?? parseOutfit(''),
      delta?.states?.[name] ?? parseOutfit(''),
    );
  return { state, delta, l: state().layers, tag: image.characters[0].tag, final: outfitText(state()) };
}
const texts = (id: string) => replay(id).segments.map((s) => s.text);
const msg = (mes: string, d: unknown) => ({
  mes,
  name: 'chat',
  is_user: false,
  is_system: false,
  extra: { bbiWardrobeState: d },
});
import { buildMask, revisionRights, cancelOwn, projectCrop, fabricConflict } from './visibilityMask';
const m = (base: string, actor = 'girl') => buildMask(base, actor);

it('S2-M3-01 上身双通道', () => {
  const f = frame('girl, red skirt, high heels', '1girl, upper body', 'She waves, red skirt, high heels.');
  f.characters[0].nl = 'She is waving, red skirt and high heels.';
  projectCrop(f);
  expect(JSON.stringify(f)).not.toMatch(/skirt|heels/);
  expect(dress('甲走动', 'red skirt, high heels', 'girl', '', f.tag).final).toContain('heels');
});
it('S2-M3-02 被面', () => {
  const s = dress(texts('01-06'), 'black boots', replay('01-06').signals[0]);
  expect(s.tag).not.toMatch(/dress|boots|barefoot|pajama/);
});
it('S2-M3-03 近脸', () => {
  const f = frame('closed eyes, white collar, long skirt', 'close-up');
  projectCrop(f);
  expect(f.characters[0].tag).toBe('closed eyes, white collar');
  expect(m(f.tag, f.characters[0].tag)).toMatchObject({ hair: true, iris: false, length: false });
});
it('S2-M3-04 眼', () => {
  expect(m('eyes focus')).toMatchObject({ hair: false, iris: true, face: false });
});
it('S2-M3-05 发', () => {
  expect(m('hair focus')).toMatchObject({ hair: true, iris: false });
});
it('S2-M3-06 近景', () => {
  expect(m('upper body, close-up')).toMatchObject({ hair: true, iris: true, face: true, body: false });
});
it('S2-M3-07 POV', () => {
  expect(m('pov, medium shot', 'boy, right sleeve only')).toMatchObject({ hair: false, iris: false });
  expect(m('pov, medium shot', 'girl, head visible').iris).toBe(true);
});
it('S2-M3-08 头外', () => {
  expect(m('full body', 'head out of frame, brown hair').cells.get('hair')).toMatchObject({
    fill: false,
    observe: false,
  });
});
it('S2-M3-09 背', () => {
  const f = frame('buttoned coat, white blouse, front buttons', 'from behind, upper body');
  projectCrop(f);
  expect(f.characters[0].tag).not.toMatch(/blouse|front buttons/);
  expect(m(f.tag).iris).toBe(false);
});
it('S2-M3-10 足', () => {
  const s = dress('甲走路', 'white socks, boots, shirt', 'girl', '', 'foot focus');
  expect(s.tag).toContain('boots');
  expect(s.tag).toContain('socks');
  expect(s.tag).not.toContain('shirt');
});
it('S2-M3-11 大腿', () => {
  const f = frame('girl, skirt, thighhighs, boots', 'cowboy shot, thighs visible');
  projectCrop(f);
  expect(f.characters[0].tag).toBe('girl, skirt, thighhighs');
});
it('S2-M3-12 远景', () => {
  const f = frame('long hair, tiny embroidery, mole under eye', '2girls, wide shot', '', ['甲', '乙']);
  projectCrop(f);
  expect(f.characters.map((c) => c.tag)).toEqual(['long hair', 'long hair']);
});
it('S2-M3-13 扣紧', () => {
  const s = dress('甲走路', 'red shirt', 'girl, buttoned coat, red shirt, white collar');
  expect(s.tag).toBe('girl, buttoned coat, white collar');
  expect(s.final).toContain('red shirt');
});
it('S2-M3-14 敞开', () => {
  expect(dress('甲走', 'red shirt, open coat', 'girl, open coat').tag).toContain('red shirt');
});
it('S2-M3-15 修饰', () => {
  for (const token of ['rolled sleeves', 'lifted skirt', 'lowered pants', 'torn shirt']) {
    const f = frame(token, 'upper body');
    projectCrop(f);
    expect(f.characters[0].tag).toBe(token);
    expect(m('full body', token).cells.get(token.includes('shirt') ? 'top' : 'bottom')?.cancelOwn).toBe(true);
  }
});
it('S2-M3-16 墨镜', () => {
  for (const t of ['holding sunglasses', 'sunglasses below chin', 'wearing sunglasses'])
    expect(m('upper body', t).iris).toBe(!t.startsWith('wearing'));
});
it('S2-M3-17 交集', () => {
  expect(revisionRights('from behind', 'girl', 'upper body', 'blue eyes', 'iris').fill).toBe(false);
});
it('S2-M3-18 撤销', () => {
  expect(cancelOwn('coat', 'coat, ribbon, coat', 'coat, ribbon, coat, smile')).toBe('coat, smile');
  expect(cancelOwn('coat', 'coat, coat', 'coat, smile')).toBe('coat, smile');
});
it('S2-M3-19 遮挡', () => {
  const f = frame('girl, buttoned coat, hand through intact fabric');
  expect(fabricConflict(f)).toBe(true);
  expect(f.characters[0].tag).not.toMatch(/torn/);
  expect(fabricConflict(frame('open coat, hand on sleeve'))).toBe(false);
});
