import { expect, it } from 'vitest';
import type { ImageInsertion } from './protocol';
import { reconcileWardrobe } from './wardrobePlan';
import { parseOutfit, mergeWardrobe, outfitText, readState } from './wardrobeLayers';
import { wardrobeHistory, wardrobeDelta, WARDROBE_META_OVERRIDE_KEY, type WardrobeHistory } from './wardrobe';
import { wardrobeScene, outfitTransition } from './wardrobeScene';
import type { ImagePlan, StoryEvent } from './protocol';

const frame = (tag = '1girl, medium shot', actors = ['girl'], p = 1, nl = ''): ImageInsertion => ({
  position: 'P' + p,
  sourceLine: p - 1,
  tag,
  nl,
  negative: '',
  size: 'portrait',
  characters: actors.map((tag, i) => ({ name: ['甲方', '乙方', '丙方'][i], tag, nl: '' })),
});
const seg = (...xs: string[]) => xs.map((text, i) => ({ id: 'P' + (i + 1), sourceLine: i, text }));
const street = 'light beige trench coat, cream knit sweater, blue skinny jeans, white socks, black shoes';
const home = 'oversized cream knit sweater, loose cotton home shorts';
const entry = (outfit: string, name = '甲方') => ({
  name,
  outfit,
  floor: 0,
  source: 'floor' as const,
  state: parseOutfit(outfit),
});
function dress(text: string, raw = street, tags = ['girl'], wardrobe = '', events: StoryEvent[] = []) {
  const plan: ImagePlan = {
    images: tags.map((t) => frame('1girl, full body', [t])),
    changes: [],
    wardrobe: wardrobe ? { 甲方: wardrobe } : {},
    events,
  };
  const history = { entries: [entry(raw)], continuing: false };
  const delta = reconcileWardrobe({ history, profiles: [], segments: seg(text), plan, swipe: 0 })!;
  return {
    delta,
    tag: plan.images[0]?.characters[0].tag,
    patch: delta?.states?.甲方,
    final: delta?.entries.甲方 ?? raw,
  };
}
const msg = (mes: string, delta: unknown) => ({
  mes,
  name: 'story',
  is_user: false,
  is_system: false,
  extra: { bbiWardrobeState: delta },
});

it('S4B-M3-01 八层齐全后只报 white blouse', () => {
  const s = mergeWardrobe(
    parseOutfit('coat, black skirt, belt, black bra, socks, boots'),
    parseOutfit('white blouse'),
  );
  expect(outfitText(s)).toMatch(/white blouse.*black skirt/);
  for (const k of ['boots', 'bra', 'socks']) expect(outfitText(s)).toContain(k);
});
it('S4B-M3-02 同一奶油外套，先穿袖敞开', () => {
  const x = dress('甲方坐下。', 'open cream blazer', ['girl, buttoned black blazer']);
  expect(x.tag).toContain('open cream blazer');
  expect(x.tag).not.toContain('buttoned');
  expect(dress('甲方穿袖敞着奶油色西装外套。', 'cream blazer').patch?.layers.outer).toMatchObject({
    fit: 'sleeved',
    closure: 'open',
  });
});
it('S4B-M3-03 正文明确披着而未穿袖', () => {
  const x = dress('甲方披着外套。', 'cream blazer');
  expect(x.patch?.layers.outer?.fit).toBe('draped');
  expect(x.patch?.layers.outer?.closure).toBeUndefined();
});
it('S4B-M3-04 开襟后明确只扣上一粒', () => {
  const x = dress('甲方扣上外套的一粒扣子。', 'open cream blazer');
  expect(x.patch?.layers.outer?.closure).toBe('partial');
  expect(x.final).toContain('cream blazer');
});
it('S4B-M3-05 外套交给乙，乙拿在手上', () => {
  const x = dress('甲方把外套交给乙方。', 'black coat', [], '', [
    { op: 'handoff', p: 'P1', who: '甲方', what: 'coat', to: '乙方' },
  ]);
  expect(x.patch?.layers.outer?.state).toBe('cleared');
  expect(x.delta.entries.乙方).toBeUndefined();
});
it('S4B-M3-06 外套滑肩、卷袖、掀起、褪下、破损', () => {
  for (const t of [
    'torn jacket',
    'jacket lowered',
    'jacket lifted',
    'open jacket',
    'jacket slipped off shoulders',
    'jacket rolled up',
  ])
    expect(dress('甲方没动。', 'black jacket', ['girl, ' + t]).tag).not.toContain('black jacket');
});
it('S4B-M3-07 换新连衣裙，旧上装下装和套装背心', () => {
  const x = mergeWardrobe(parseOutfit('corset vest, white blouse, skirt'), parseOutfit('red dress'));
  expect(outfitText(x)).toBe('red dress');
});
it('S4B-M3-08 穿普通 uniform 后明确短裙', () =>
  expect(outfitText(mergeWardrobe(parseOutfit('school uniform'), parseOutfit('blue skirt')))).toContain(
    'blue skirt',
  ));
it('S4B-M3-09 F01 钻被准备睡、未说换装', () => {
  const x = dress('甲方钻进被子准备睡觉。');
  expect(x.tag).not.toMatch(/shoes|coat|nude|naked|removed/);
  expect(x.final).toContain('trench coat');
});
it('S4B-M3-10 和衣坐床沿未准备睡觉', () => expect(dress('甲方和衣坐在床边。').tag).toContain('trench coat'));
it('S4B-M3-11 F25 换了套家居服', () => {
  for (const t of ['换了套家居服', '换家居服', '换戏服']) {
    const x = dress('甲方' + t + '。', street, ['girl, ' + home]);
    expect(x.tag).toContain('home shorts');
    expect(x.final).not.toMatch(/trench|jeans/);
    expect(x.patch?.layers.outer?.state).toBe('stale');
    expect(
      wardrobeHistory(
        [msg('上楼', wardrobeDelta(new Map([['甲方', parseOutfit(street)]]), 0)), msg('甲方' + t, x.delta)],
        2,
        null,
        [],
      ).entries[0].outfit,
    ).not.toMatch(/trench|jeans/);
  }
});
it('S4B-M3-12 F25 只把文本改成换了一套衣服', () => {
  const x = dress('甲方换了一套衣服。', street, ['girl, ' + home], home);
  expect(x.final).not.toMatch(/trench|jeans/);
  expect(x.final).toContain('home shorts');
  const history = { entries: [entry(street), entry('red coat', '乙方')], continuing: false };
  const ambiguous = reconcileWardrobe({
    history,
    profiles: [],
    segments: seg('有人换家居服。'),
    plan: { images: [frame()], changes: [] },
    swipe: 0,
  });
  expect(ambiguous?.states?.甲方?.layers.outer?.state).not.toBe('stale');
  expect(ambiguous?.states?.乙方?.layers.outer?.state).not.toBe('stale');
});
it('S4B-M3-13 明确只换短裤，仍穿旧外套', () => {
  const x = dress('甲方换了条短裤，仍穿旧外套。', street, ['girl, red shorts']);
  expect(x.final).toContain('trench');
  expect(x.final).toContain('red shorts');
});
it('S4B-M3-14 P123洗浴 P126披浴巾再穿睡袍 P146门边', () => {
  for (const tags of [[], ['girl, white bathrobe, wet hair']]) {
    const x = dress('甲方穿上睡袍。', 'navy school blazer, white shirt, skirt', tags);
    expect(x.final).toContain('nightgown');
    expect(x.final).not.toMatch(/blazer|skirt/);
    if (tags.length) expect(x.tag).not.toContain('blazer');
  }
  expect(outfitTransition('披浴巾')).toMatchObject({ garment: 'wrapped towel' });
  expect(outfitTransition('穿浴袍')).toMatchObject({ garment: 'bathrobe' });
});
it('S4B-M3-15 跨日出门及明确依旧穿昨日外衣', () => {
  expect(dress('次日，甲方出门。').tag).not.toContain('trench');
  expect(dress('次日，甲方仍穿昨天的外套。').tag).toContain('trench');
});
it('S4B-M3-16 白天大厅到同一办公室', () => expect(dress('甲方从大厅走进办公室。').tag).toContain('trench'));
it('S4B-M3-17 旧 v1 尾随 [sleep/bed] 与合法加权词', () => {
  expect(outfitText(parseOutfit('sandals [sleep/bed], [blue shirt]', true))).toBe('[blue shirt], sandals');
  expect(
    readState({ layers: { footwear: { state: 'set', tags: ['sandals [sleep/bed]'] } } })?.layers.footwear
      ?.tags,
  ).toEqual(['sandals']);
});
it('S4B-M3-18 泪痕擦去，湿发和已包扎手臂仍在', () => {
  const x = dress('甲方擦去泪痕。', 'tears, wet hair, blood on arm', []);
  expect(x.patch?.conditions.tearTrail).toBeNull();
  expect(x.final).toMatch(/wet hair/);
  expect(x.final).not.toContain('tears');
});
it('S4B-M3-19 沾血外衣换下，腰侧仍痛', () => {
  const a = parseOutfit('bloodstained white shirt, wet hair');
  const b = mergeWardrobe(a, parseOutfit('black blouse'));
  expect(outfitText(b)).not.toContain('blood');
  expect(outfitText(b)).toContain('wet hair');
});
it('S4B-M3-20 明确移除、过期、未知三种旧图兜底', () => {
  const x = dress('甲方脱掉外套。', 'black coat');
  expect(x.patch?.layers.outer?.state).toBe('cleared');
  expect(x.tag).not.toContain('black coat');
  expect(dress('次日。', 'black coat').patch?.layers.outer?.state).toBe('stale');
});
it('S4B-M3-21 手动两层覆盖仅撤一层', () => {
  const h = wardrobeHistory(
    [msg('甲方出门。', { v: 1, entries: { 甲方: 'pink coat, red skirt' } })],
    1,
    {
      [WARDROBE_META_OVERRIDE_KEY]: { 甲方: 'blue coat, white skirt' },
      baibai_image_wardrobe_inherited_layers: { 甲方: ['bottom'] },
    },
    [],
  );
  expect(h.entries[0].outfit).toBe('blue coat, red skirt');
});
it('S4B-M3-22 无图纯对话尾段明确换装及33人重置', () => {
  const entries = Array.from({ length: 34 }, (_, i) => entry('red coat', '角色' + i));
  const history = { entries, continuing: false };
  const delta = reconcileWardrobe({
    history,
    profiles: [],
    segments: seg('次日。', '角色0换了套家居服。'),
    plan: { images: [], changes: [], wardrobe: { 角色0: home } },
    swipe: 0,
  })!;
  expect(delta.reset).toBe('day');
  const prev = entries.map((e) => msg('旧楼。', { v: 1, entries: { [e.name]: e.outfit } }));
  const replay = wardrobeHistory(
    [...prev, msg('次日。', delta)],
    35,
    { [WARDROBE_META_OVERRIDE_KEY]: { 角色32: 'blue coat' } },
    [],
  );
  expect(replay.entries.find((x) => x.name === '角色33')?.outfit ?? '').not.toContain('red coat');
  expect(replay.entries.find((x) => x.name === '角色32')?.outfit).toBe('blue coat');
  expect(delta.entries.角色0).toContain('home shorts');
  const exception = reconcileWardrobe({
    history,
    profiles: [],
    segments: seg('次日，角色33仍穿昨天的外套。'),
    plan: { images: [], changes: [] },
    swipe: 0,
  })!;
  expect(exception.reset).toBe('day');
  const reopened = wardrobeHistory([...prev, msg('次日，角色33仍穿昨天的外套。', exception)], 35, {}, []);
  expect(reopened.entries.find((e) => e.name === '角色33')?.outfit).toContain('red coat');
  expect(reopened.entries.find((e) => e.name === '角色32')?.outfit ?? '').not.toContain('red coat');
});
it('S4B-M3-23 照片内旧装、梦中换色、回到现实', () => {
  const plan = { images: [], changes: [], wardrobe: { 甲方: 'red dress' } };
  const x = reconcileWardrobe({
    history: { entries: [entry(street)], continuing: false },
    profiles: [],
    segments: seg('旧照里甲方穿红裙。', '回到现实。'),
    plan,
    swipe: 0,
  });
  expect(x?.entries.甲方 ?? '').not.toContain('red dress');
});
it('S4B-M3-24 同游标两帧互斥衣物', () => {
  const tags = ['girl, black skirt', 'girl, blue shorts'];
  const a = dress('甲方站立。', 'white shirt', tags);
  const b = dress('甲方站立。', 'white shirt', tags.reverse());
  expect(a.patch).toEqual(b.patch);
  expect(a.final).not.toMatch(/skirt|shorts/);
});
