import { it, expect, beforeEach, afterEach } from 'vitest';
import { witnessPolicy } from './visibilityMask';
import { replay } from './space4.testSupport';
import { frame, seg, person } from './space4.testSupport';
import { collectEvidence, atPoint } from './storyEvidence';
import { reconcileWardrobe } from './wardrobePlan';
import { parseOutfit, mergeWardrobe, outfitText, readState } from './wardrobeLayers';
import { previewFloor } from './frameDecision';
import { projectCrop } from './visibilityMask';
const props = (...s: string[]) =>
  atPoint(collectEvidence({ segments: seg(...s), profiles: [person(), person('乙')] }), 'P' + s.length).props;
function dress(lines: string | string[], raw = '', tag = 'girl', other = '', base = '1girl, full body') {
  const entries = [raw, other]
    .map((outfit, i) => ({
      name: i ? '乙' : '甲',
      outfit,
      state: parseOutfit(outfit),
      floor: 0,
      source: 'floor' as const,
    }))
    .slice(0, other ? 2 : 1);
  const segments = seg(...[lines].flat());
  const f = frame(tag, base, '', '甲', segments.length);
  const d = reconcileWardrobe({
    segments,
    profiles: [],
    history: { entries, continuing: false },
    swipe: 0,
    plan: { changes: [], images: [f] },
  });
  const state = (i: number) =>
    mergeWardrobe(entries[i].state, d?.states?.[entries[i].name] ?? parseOutfit(''));
  projectCrop(f);
  return {
    tag: f.characters[0].tag,
    l: state(0).layers,
    final: outfitText(state(0)),
    other: () => outfitText(state(1)),
  };
}
const savedMode = witnessPolicy.mode;
beforeEach(() => {
  witnessPolicy.mode = 'enforced';
});
afterEach(() => {
  witnessPolicy.mode = savedMode;
});
it('S4C-M2-01 乙换了一身装束，短袖大花裙，戴斜帽', () => {
  const sample = replay('S4C-M2-01');
  const x = dress(sample.paragraphs, 'beige sleeveless dress', 'girl, beige sleeveless dress');
  expect(x.final).toMatch(/short sleeve floral dress/);
  expect(x.final).toContain('hat');
  expect(x.tag).not.toContain('sleeveless');
});

it('S4C-M2-02 甲已非刚才装束，一身米白短袖短裤', () => {
  const sample = replay('S4C-M2-02');
  const x = dress(sample.paragraphs, 'blue dress, necktie', 'girl, blue dress, necktie');
  expect(x.final).toContain('ivory shorts');
  expect(x.final).toContain('ivory short sleeve');
  expect(x.tag + x.final).not.toMatch(/tie|blue dress/);
});

it('S4C-M2-03 披着睡衣坐沙发', () => {
  const sample = replay('S4C-M2-03');
  const x = dress(sample.paragraphs, 'black pants, denim jacket', 'girl, black pants, denim jacket, pajamas');
  expect(x.final).toContain('pajamas');
  expect(x.tag + x.final).not.toMatch(/jacket|pants|barefoot/);
  expect(x.l.footwear).toBeUndefined();
});

it('S4C-M2-04 睡衣外仍披原牛仔服', () => {
  const x = dress('甲睡衣外仍披原牛仔服。', 'denim jacket, red shirt');
  expect(x.l.outer?.fit).toBe('draped');
  expect(x.final).toContain('denim');
  expect(x.final).not.toContain('shirt');
});

it('S4C-M2-05 甲围浴巾出来，乙靠床，稿塞乙粉睡衣', () => {
  const sample = replay('S4C-M2-05');
  const x = dress(sample.paragraphs, 'blue shirt', 'girl, pink pajamas', 'brown coat');
  expect(x.tag + x.final).not.toContain('pajamas');
  expect(x.other()).toContain('towel');
  expect(x.other()).not.toContain('coat');
});

it('S4C-M2-06 先裹浴巾后穿新内层和睡袍', () => {
  const sample = replay('S4C-M2-06');
  const parts = sample.paragraphs;
  expect(dress(parts.slice(0, 2)).final).toContain('towel');
  const x = dress(parts, 'school uniform', 'girl, underwear, school uniform');
  expect(x.tag).toContain('wrap robe');
  expect(x.l.innerwear?.state).toBe('set');
  expect(x.tag).not.toMatch(/underwear|towel|uniform/);
  expect(dress('甲穿上浴袍。').tag).toContain('bathrobe');
  expect(dress('甲穿睡裙。').tag).toContain('nightgown');
  expect(dress('甲坐下。', 'nightgown').tag).toContain('nightgown');
  expect(readState({ layers: x.l, conditions: {} })?.layers.dress?.form).toBe('wrap robe');
});

it('S4C-M2-07 未提脚且已进家门', () => {
  const x = dress('甲走进家门。', 'black boots');
  expect(x.tag).not.toMatch(/boots|barefoot/);
  expect(x.l.footwear?.state).toBe('set');
});

it('S4C-M2-08 明确赤脚，次楼无变化', () => {
  const x = dress(['甲赤脚，裸腿。', '甲走到窗边。'], 'socks, black shoes', 'girl, socks, black shoes');
  expect(x.final + x.tag).not.toMatch(/black shoes|, socks/);
  expect(x.l.footwear?.state).toBe('cleared');
});

it('S4C-M2-09 只见一双腿套长筒黑丝，随后确认来人', () => {
  const sample = replay('S4C-M2-09');
  const x = dress(sample.paragraphs, '', 'girl', 'red blouse');
  expect(x.other()).toContain('black long stockings');
  expect(x.final).not.toMatch(/stockings|pantyhose/);
});

it('S4C-M2-10 职业套裙和高跟，袜未说，天气偏热', () => {
  expect(dress('甲穿职业套裙和高跟鞋，天气偏热。', '', 'girl').l.legwear).toBeUndefined();
});

it('S4C-M2-11 丝袜已定类型，后帧只说丝袜', () => {
  const x = dress(
    '甲仍穿丝袜。',
    'black thighhighs, brown shoes',
    'girl, pantyhose',
    '',
    '1girl, cowboy shot',
  );
  expect(x.final).toContain('thighhighs');
  expect(x.tag).not.toContain('shoes');
});

it('S4C-M2-12 一手持杯另一手掩口', () => {
  expect(props('甲一手持杯，另一手掩口。')).toMatchObject([{ item: 'cup', owner: '甲', status: 'held' }]);
});

it('S4C-M2-13 同一手袋挂臂改搂胸', () => {
  expect(props('甲把手袋挂在臂上。', '甲把手袋搂在胸前。')).toMatchObject([{ item: 'bag', owner: '甲' }]);
  expect(parseOutfit('holding handbag, clutching handbag').layers.accessory).toBeUndefined();
});

it('S4C-M2-14 包由甲递出，乙已经接过', () => {
  const sample = replay('S4C-M2-14');
  const image = frame('girl, holding handbag', '2girls, full body', '', '甲', 2);
  image.characters.push({ name: '乙', tag: 'girl, receiving handbag', nl: '' });
  const t = collectEvidence({ segments: seg(...sample.paragraphs), profiles: [person(), person('乙')] });
  const cs = previewFloor(t, { changes: [], images: [image] }).images[0].characters;
  expect(cs[0].tag).not.toContain('handbag');
  expect(cs[1].tag).toContain('holding handbag');
  expect(props(...sample.paragraphs)).toMatchObject([{ item: 'bag', owner: '乙' }]);
  expect(parseOutfit('receiving handbag').layers.accessory).toBeUndefined();
});

it('S4C-M2-15 外套扣上后又敞开', () => {
  const x = dress('甲扣上外套。', 'torn coat, white shirt');
  expect(x.tag).not.toContain('shirt');
  const y = dress('甲敞开外套。', x.final);
  expect(y.tag).toContain('shirt');
  expect(y.final).toContain('torn');
});

it('S4C-M2-16 同一银灰短袖裙由正面转背', () => {
  const x = dress(['甲换上新连衣裙。', '甲转过身。'], '', 'girl, silver dress');
  const y = dress('甲背对镜头。', 'silver fitted short sleeve dress', 'girl, from behind');
  expect(y.tag).toContain('silver fitted short sleeve dress');
  expect(y.tag).not.toContain('front');
  expect(x.l.dress?.itemId).toBeTruthy();
});

it('S4C-M2-17 换连衣裙且旧套有束腰马甲', () => {
  const x = dress('甲换上新连衣裙。', 'waistcoat, white shirt, skirt, earrings');
  expect(x.final).not.toMatch(/waistcoat|shirt|skirt/);
  expect(x.final).toContain('earrings');
});

it('S4C-M2-18 两人同撑一伞后放下', () => {
  expect(props('甲乙同撑一把伞。')).toMatchObject([{ status: 'shared' }]);
  expect(props('甲乙同撑一把伞。', '乙放下伞。')).toMatchObject([{ status: 'placed' }]);
});

it('S4C-M2-19 上身镜头后切全身', () => {
  const x = dress('甲坐下。', 'underwear, skirt, socks, boots', 'girl', '', 'upper body');
  expect(x.tag).not.toMatch(/skirt|socks|boots/);
  const y = dress('甲站起身。', x.final);
  expect(y.tag).toContain('boots');
  expect(y.final).toContain('underwear');
});

it('S4C-M2-20 早餐、睡觉、洗浴和明确戴镜例外', () => {
  for (const scene of ['早餐', '睡觉', '洗浴']) {
    expect(dress('甲正在' + scene, '', 'girl, glasses, hat, heavy makeup').tag).not.toMatch(
      /glasses|hat|makeup/,
    );
    expect(dress('甲戴着眼镜吃早餐。', '', 'girl, glasses').tag).toContain('glasses');
  }
});
