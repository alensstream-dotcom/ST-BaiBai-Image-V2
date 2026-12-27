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

it('S2-M2-01 手搭包', () => {
  expect(parseOutfit(replay('08-02').signals[0]).layers.accessory).toBeUndefined();
});
it('S2-M2-02 旧串净化', () => {
  const old = msg('甲', {
    v: 1,
    entries: { 甲: 'trench coat, other hand resting on leather handbag on lap' },
  });
  expect(readWardrobeFloorDelta(old)?.entries.甲).toBe('trench coat');
  expect(JSON.stringify(old)).toContain('resting');
});
it('S2-M2-03 元注', () => {
  expect(cleanWardrobeNote('pendant, pendant, [home], [sleep/home], [sleep/bed], [blue]')).toBe(
    'pendant, [blue]',
  );
});
it('S2-M2-04 下装', () => {
  const old = 'red skirt, white socks, black shoes, bra';
  const s = dress('甲说话', old, 'girl, white blouse');
  expect(s.l).toMatchObject(parseOutfit(old).layers);
});
it('S2-M2-05 被下赤脚', () => {
  const s = dress(texts('01-06'), '', 'girl, barefoot', 'barefoot', '1girl, under bedsheet');
  expect(s.l.footwear).toBeUndefined();
  expect(s.tag).not.toContain('barefoot');
});
it('S2-M2-06 脱鞋', () => {
  const s = dress('甲脱鞋仍穿袜子', 'shoes, white socks', 'girl, shoes');
  expect(s.l.footwear?.state).toBe('cleared');
  expect(s.l.legwear?.state).toBe('set');
  expect(s.tag).not.toMatch(/shoes/);
});
it('S2-M2-07 裸腿', () => {
  const s = dress('甲裸腿穿职业短裙高跟鞋', 'high heels', 'girl, pantyhose');
  expect(s.l.legwear?.state).toBe('cleared');
  expect(s.l.footwear?.state).toBe('set');
});
it('S2-M2-08 非必需袜', () => {
  expect(dress('甲穿职业短裙', '', 'girl, black pantyhose', 'black pantyhose').l.legwear).toBeUndefined();
});
it('S2-M2-09 丝袜续期', () => {
  expect(dress('甲仍穿丝袜', 'black kneehighs', 'girl, thighhighs').tag).toContain('kneehighs');
});
it('S2-M2-10 跨人', () => {
  const s = dress(texts('23-02'), '', 'girl, sheer black pantyhose', 'sheer black pantyhose', 'full body', {
    乙: 'black thighhighs',
  });
  expect(s.l.legwear).toBeUndefined();
  expect(s.state('乙').layers.legwear?.tags).toContain('black thighhighs');
});
it('S2-M2-11 家居', () => {
  const s = dress('甲换家居服', 'black boots', 'girl', 'slippers');
  expect(s.l.footwear?.state).toBe('stale');
  expect(s.delta?.entries.甲).not.toContain('boots');
  expect(dress('甲换家居服', 'black boots', 'girl, brown boots').tag).not.toContain('boots');
});
it('S2-M2-12 保留长靴', () => {
  expect(dress('甲回家换上衣，仍穿长靴', 'black boots').l.footwear?.tags).toContain('black boots');
});
it('S2-M2-13 多件', () => {
  const xs = texts('25-03');
  expect(xs.flatMap(outfitTransitions).map((t) => t.relation)).toEqual(['held', 'draped', 'worn', 'worn']);
  const s = dress(xs, 'school uniform');
  expect(s.l.innerwear?.state).toBe('set');
  expect(s.l.dress?.tags).toContain('nightgown');
  expect(s.final).not.toContain('uniform');
});
it('S2-M2-14 持有浴巾', () => {
  const s = dress('甲接过浴巾拿在手中', 'uniform');
  expect(s.state().objects?.[0].holder).toBe('甲');
  expect(s.final).toContain('uniform');
});
it('S2-M2-15 意图', () => {
  expect(dress('甲打算换家居服却没有换', 'red jacket').final).toBe('red jacket');
});
it('S2-M2-16 转交', () => {
  const s = dress(['甲脱下外套给乙', '乙拿着外套', '乙披上外套'], 'red coat', '', '', '', { 乙: '' });
  expect(s.l.outer?.state).toBe('cleared');
  expect(s.state('乙').layers.outer).toMatchObject({
    itemId: s.l.outer?.itemId,
    fit: 'draped',
    tags: ['red coat'],
  });
  expect(s.l.outer?.itemId).toBeTruthy();
  const held = dress('甲脱下外套给乙', 'red coat', '', '', '', { 乙: '' });
  expect(readState(held.state('乙'))?.objects?.[0]).toMatchObject({
    holder: '乙',
    itemId: held.l.outer?.itemId,
    tag: 'red coat',
  });
});
it('S2-M2-17 搁置', () => {
  const s = dress('乙把外套放椅背转身离开', '', '', '', '', { 乙: 'red coat' });
  expect(s.state('乙').objects?.[0]).toMatchObject({ place: '椅背', holder: null });
  expect(outfitText(s.state('乙'))).not.toContain('red coat');
});
it('S2-M2-18 独立轴', () => {
  const s = dress(['甲卷起衣袖', '甲放下衣袖并扣好纽扣'], 'wet torn shirt');
  expect(s.l.top).toMatchObject({
    closure: 'closed',
    conditions: { wet: expect.any(String), torn: expect.any(String), rolled: null },
  });
});
it('S2-M2-19 内外', () => {
  const s = dress('甲只有风衣淋湿', 'trench coat, white shirt');
  expect(s.l.outer?.conditions.wet).toBeTruthy();
  expect(s.l.top?.conditions.wet).toBeUndefined();
});
it('S2-M2-20 新件', () => {
  const s = dress('甲换上同款干净新衬衫', 'dirty shirt');
  expect(s.l.top?.itemId).toBeTruthy();
  expect(s.l.top?.conditions.stain).toBeUndefined();
});
it('S2-M2-21 手汗', () => {
  const s = dress(['甲手心冷汗', '乙掌心冒汗'], '', '', '', '', { 乙: '' });
  for (const n of ['甲', '乙']) expect(s.state(n).conditions.sweat).toBe('sweaty palms');
});
it('S2-M2-22 血迹', () => {
  expect(dress('甲包扎后袖上血迹仍在', 'shirt').l.top?.conditions.blood).toBeTruthy();
});
it('S2-M2-23 跨日', () => {
  const s = dress('次日甲仍穿昨天撕破的外套，已晾干', 'wet torn coat');
  expect(s.l.outer?.conditions).toMatchObject({ wet: null, torn: expect.any(String) });
  expect(s.final).not.toContain('wet');
});
it('S2-M2-24 纯对话', () => {
  const s = dress('甲脱下外套。甲谈及乙的裙装。', 'coat', '', '', '', { 乙: '' });
  expect(s.l.outer?.state).toBe('cleared');
  expect(s.state('乙').layers.bottom).toBeUndefined();
});
it('S2-M2-25 域屏障', () => {
  const chats = Array.from({ length: 34 }, (_, i) =>
    msg('过去', { v: 1, entries: { ['人' + i]: 'pajamas' } }),
  );
  chats.push(msg('次日', { v: 1, entries: {}, states: {}, reset: 'day' }));
  const h = wardrobeHistory(chats, 35, { [WARDROBE_META_OVERRIDE_KEY]: { 人32: 'scarf' } }, []);
  expect(h.entries.find((e) => e.name === '人32')?.outfit).toBe('scarf');
  expect(h.entries.some((e) => e.outfit.includes('pajamas'))).toBe(false);
});
it('S2-M2-26 连身', () => {
  const old = 'shirt, skirt, waistcoat';
  expect(dress('甲换新连衣裙', old).final).not.toMatch(/shirt|skirt|waistcoat/);
  expect(outfitText(mergeWardrobe(parseOutfit(old), parseOutfit('uniform')))).toContain('shirt');
});
it('S2-M2-27 穿法分离', () => {
  const s = dress('甲站起，未穿袖也没扣', 'draped coat', 'girl');
  expect(s.l.outer?.fit).toBe('draped');
  expect(s.l.outer?.closure).not.toBe('closed');
});
it('S2-M2-28 临时', () => {
  const s = dress('甲闭眼', '', 'girl, blindfold, gloves, rope', 'gloves');
  expect(s.tag + s.final).not.toMatch(/blindfold|gloves|rope/);
});
it('S2-M2-29 口罩', () => {
  const s = dress(['甲戴上口罩', '甲坐下'], '', 'girl');
  expect(s.tag).toContain('mask');
  expect(dress('甲摘下口罩', s.final, 'girl').tag).not.toContain('mask');
});
it('S2-M2-30 家中', () => {
  expect(dress('甲在家早餐后洗浴', '', 'girl, hat, heavy makeup, glasses').tag).toBe('girl');
  expect(dress('甲在家早餐时戴着眼镜', '', 'girl, glasses').tag).toContain('glasses');
});
it('S2-M2-31 搜身', () => {
  const s = dress(texts('02-00'), 'white socks', '', 'no socks', '', { 乙: 'socks', 丙: 'socks' });
  expect(s.l.legwear?.state).toBe('set');
  expect(s.state('乙').layers.legwear?.state).toBe('set');
  expect(s.state('丙').layers.legwear?.state).toBe('cleared');
  expect(dress(texts('02-00'), 'white socks', '', 'no socks').state('丙').layers.legwear?.state).toBe(
    'cleared',
  );
});
it('S2-M2-32 外衣', () => {
  const s = dress(
    texts('01-05'),
    'black suit jacket',
    'boy, black suit jacket, bloody bandage on left arm',
    'black suit jacket',
  );
  expect(s.l.outer?.state).toBe('cleared');
  expect(s.tag).toContain('bloody bandage on left arm');
});
it('S2-M2-33 自述', () => {
  const s = dress(texts('13-02'), 'security shirt', 'girl, short-sleeve security shirt');
  expect(s.tag).toMatch(/long.sleeve/);
  expect(s.tag + s.final).not.toMatch(/short.sleeve|rolled/);
  const quote = dress('甲抱怨：“真热，还是长袖。”', 'security shirt', 'girl, short sleeve shirt');
  expect(quote.tag).toContain('long sleeve');
  expect(dress('乙建议：“下次改成短袖。”', 'long sleeve shirt', 'girl').tag).toContain('long sleeve');
});
it('S2-M2-34 建议', () => {
  expect(
    dress(
      '乙建议下次改短袖，剧本人物曾穿短袖',
      'long sleeve shirt',
      'girl, short sleeve shirt',
      '',
      'full body',
      { 乙: '' },
    ).tag,
  ).toContain('long sleeve');
});
it('S2-M2-35 卸妆', () => {
  expect(
    dress('甲开始卸妆', 'red leather jacket', 'girl, white blouse, brown eyes', 'blue jacket').final,
  ).toContain('red leather jacket');
});
