import { it, expect, beforeEach, afterEach } from 'vitest';
import { witnessPolicy } from './visibilityMask';
import { replay } from './space4.testSupport';
import { seg, frame } from './space4.testSupport';
import { collectEvidence, candidateAt, inferBeat, throughBeat } from './storyEvidence';
import { previewFloor, vetFixes, witnessLoss, finalizeProjection } from './frameDecision';
import { buildMask, revisionRights } from './visibilityMask';
import { buildGroundingVerifyMessages } from './groundingVerifier';
type Frame = ReturnType<typeof frame>;
const tape = (s: string[]) => collectEvidence({ segments: seg(...s), actors: ['甲', '乙'] });
function review(s: string[], f: Frame, patch: Partial<Frame>, reason = '校订', nl = true, clean = f) {
  const raw = JSON.stringify({ fixes: [{ index: 0, reason, ...patch }] });
  return vetFixes(tape(s), [clean], [f], raw, new Set([0]), nl);
}
function msg(s: string[], images: Frame[], extra = '') {
  return buildGroundingVerifyMessages({
    segments: seg(...s),
    images,
    tape: tape(s),
    cutoff: 'P1',
    nlOn: true,
    lockedSize: null,
    handover: extra,
    wardrobeBlock: extra,
    charLibraryText: extra,
    directorExemplarsText: extra,
    jailbreak: extra,
  })
    .map((m) => m.content)
    .join(' ');
}
const cheek = () =>
  frame(
    'girl, bending down',
    '1girl, pen on floor, cheeks brushing',
    'Their cheeks brush as they bend down.',
  );
const story = ['笔掉在地上，甲弯腰捡。乙也弯腰伸手，两颊擦过。'];
const bad = {
  tag: '1girl, pen on table, sitting',
  nl: 'She sits at the table.',
  characters: frame('girl, sitting').characters,
};
const shown = (s: string[], f: Frame) => previewFloor(tape(s), { images: [f], changes: [] }).images[0];
const savedMode = witnessPolicy.mode;
beforeEach(() => {
  witnessPolicy.mode = 'enforced';
});
afterEach(() => {
  witnessPolicy.mode = savedMode;
});
it('S4C-M5-01 响声、落地、两人俯身、擦颊，稿画擦颊', () => {
  const sample = replay('S4C-M5-01');
  const text = msg(sample.paragraphs, [cheek()]);
  expect(text).toContain('笔掉在地上');
  expect(text).toContain('乙也弯腰伸手，两颊擦过');
  expect(text).not.toContain('NEXT_81');
});

it('S4C-M5-02 相同段稿只画笔刚掉', () => {
  const sample = replay('S4C-M5-02');
  const f = frame('girl', '1girl, falling pen');
  const text = msg(sample.paragraphs, [f]);
  expect(text).toContain('笔从指尖滑落');
  expect(text).not.toContain('俯身捡笔');
});

it('S4C-M5-03 补丁把地改桌并删除擦颊', () => {
  for (const r of ['修正断字', '仅清理格式', '剧情修正']) {
    const f = cheek(),
      out = review(story, f, bad, r);
    expect(out.reviews[0].lost).toBeGreaterThan(0);
    expect(out.images[0]).toEqual(f);
    expect(out.rejected).toContain(0);
    expect(candidateAt(tape(story), f).blocked).toBe(false);
  }
});

it('S4C-M5-04 同补丁另有独立合法灯色', () => {
  const r = review(story, cheek(), { ...bad, tag: bad.tag + ', warm lamp' });
  expect(r.images[0].tag).toContain('warm lamp');
  expect(r.images[0].tag).toContain('cheeks brushing');
  expect(r.images[0].nl).not.toContain('table');
  expect(r.partial).toEqual([0]);
});

it('S4C-M5-05 一物撞瓶，下段才揭烟盒', () => {
  const sample = replay('S4C-M5-05');
  const t = tape(sample.paragraphs);
  const f = frame('girl', '1girl, bottle knocked over, cigarette case');
  expect(candidateAt(t, f).image.tag).toContain('small object');
  expect(msg(sample.paragraphs, [f])).not.toMatch(/烟盒|cigarette case/i);
  f.position = 'P2';
  expect(candidateAt(t, f).image.tag).toContain('cigarette case');
});

it('S4C-M5-06 托颏→当下接触→闭眼→放下后才睁', () => {
  const lines = ['甲托起下巴，闭上眼，放下后睁开眼。'];
  const f = frame('girl, closed eyes, blue eyes, eye contact');
  const p = tape(lines).points[0];
  expect(throughBeat(p, inferBeat(p, f))).not.toContain('睁开');
  expect(shown(lines, f).characters[0].tag).not.toMatch(/blue eyes|eye contact/);
});

it('S4C-M5-07 已挂断、独自微笑', () => {
  const x = shown(['甲挂断电话，独自微笑。'], frame('girl, phone to ear, smile'));
  expect(x.characters[0].tag).toContain('smile');
  expect(x.characters[0].tag).not.toMatch(/phone to ear|table/);
});

it('S4C-M5-08 忍住将落泪，随后跑入', () => {
  const sample = replay('S4C-M5-08');
  const f = shown(sample.paragraphs, frame('girl, tears rolling down cheeks, crying, running'));
  expect(f.characters[0].tag).toContain('holding back tears');
  expect(f.characters[0].tag).not.toMatch(/rolling|crying/);
});

it('S4C-M5-09 吴发言，郑紧张问在前', () => {
  const f = frame('girl, speaking', '2girls');
  f.characters.push({ name: '乙', tag: 'girl, nervous', nl: '' });
  const r = review(['乙紧张地问。甲发言。'], f, {
    characters: [
      { ...f.characters[0], tag: 'girl' },
      { ...f.characters[1], tag: 'girl, scolding' },
    ],
  });
  expect(r.images[0].characters).toEqual(f.characters);
});

it('S4C-M5-10 两车间对话，核验要求强加男全身', () => {
  const f = frame('girl', '1girl, pov', 'First-person view between two cars.');
  const r = review(['两车之间，甲说话。'], f, {
    tag: '1girl, 1boy, full body',
    characters: [...f.characters, { name: '乙', tag: 'boy', nl: '' }],
  });
  expect(r.rejected).toEqual([0]);
  expect(r.images[0].tag).toContain('pov');
});

it('S4C-M5-11 P67 台内 P75 开门，补丁改异地办公室', () => {
  const sample = replay('S4C-M5-11');
  const f = frame('girl', '1girl, waiting room', '', '甲', 2);
  const r = review(sample.paragraphs, f, { tag: '1girl, office' });
  expect(r.images[0].tag).toContain('waiting room');
  expect(r.images[0].tag).not.toContain('office');
});

it('S4C-M5-12 床上电脑，补丁换成书桌', () => {
  const f = frame('girl, sitting', '1girl, laptop on bed');
  const r = review(['甲在床上用电脑，随后晕厥。'], f, {
    tag: '1girl, laptop on desk',
    characters: frame('girl, slumped').characters,
  });
  expect(r.images[0].tag).not.toContain('desk');
  expect(r.images[0].characters[0].tag).toContain('slumped');
});

it('S4C-M5-13 伏肩但男句 only sleeve', () => {
  const f = frame('girl', '1girl, pov');
  f.characters.push({ name: '乙', tag: 'boy, hands only', nl: 'only his sleeve' });
  const c = shown(['甲伏在他肩头。'], f).characters[1];
  expect(c.tag).toContain('shoulder');
  expect(c.nl).toContain('shoulder');
  expect(c.nl).not.toContain('sleeve');
});

it('S4C-M5-14 戴镜、手持、下巴下、额头四态', () => {
  const sample = replay('S4C-M5-14');
  const x = ['wearing sunglasses', 'holding sunglasses', 'sunglasses below chin', 'sunglasses on forehead'];
  expect(x.map((t) => buildMask('portrait', t).iris)).toEqual([false, true, true, true]);
  const f = frame('girl, wearing sunglasses');
  expect(
    review(sample.paragraphs, f, { characters: frame('girl, sunglasses on forehead').characters }).images[0]
      .characters,
  ).toEqual(f.characters);
});

it('S4C-M5-15 脸近景只露同件肩带', () => {
  const f = frame('girl, blue shoulder strap, blue dress, underwear, skirt, boots', '1girl, close-up');
  finalizeProjection(f);
  expect(f.characters[0].tag).toContain('blue shoulder strap');
  expect(f.characters[0].tag).not.toMatch(/dress|underwear|skirt|boots/);
});

it('S4C-M5-16 局部特写且后补丁试图恢复赤脚 NL', () => {
  const f = frame('girl, smile', '1girl, face focus', 'She smiles.');
  const r = review(['甲微笑。'], f, { tag: '1girl, full body, barefoot', nl: 'She stands barefoot.' });
  expect(JSON.stringify(r.images)).not.toContain('barefoot');
  expect(revisionRights(f.tag, 'girl', 'full body', 'girl', 'footwear').fill).toBe(false);
});

it('S4C-M5-17 同 P 两截止点，后文专设哨兵', () => {
  const text = msg(
    ['笔滑落，甲俯身捡起 HIDDEN_NEXT。', 'LATER_MARK'],
    [frame('girl', '1girl, falling pen'), frame('girl, bending down', '1girl, HIDDEN_NEXT')],
    'HIDDEN_NEXT LATER_MARK',
  );
  expect(text).not.toMatch(/HIDDEN_NEXT|LATER_MARK|俯身捡起|候选帧 #1/);
  expect(text).toContain('候选帧 #0');
});

it('S4C-M5-18 旧投影错误且复审修改袖长', () => {
  const clean = frame('girl, earrings'),
    old = frame('girl, earrings, long sleeve shirt');
  const fixed = review(
    ['甲穿着短袖。'],
    old,
    { characters: frame('girl, earrings, short sleeve shirt').characters },
    '袖长',
    true,
    clean,
  ).images[0];
  expect(fixed.characters[0].tag).toContain('short sleeve shirt');
  expect(fixed.characters[0].tag).toContain('earrings');
  expect(fixed.characters[0].tag).not.toContain('long sleeve');
});

it('S4C-M5-19 显式掀起、褪下、移除、破损后核验强补', () => {
  for (const state of ['lifted shirt', 'lowered shirt', 'shirt removed', 'torn shirt']) {
    const f = frame('girl, ' + state),
      a = frame('girl, white shirt, underwear', '1girl', 'She wears underwear.');
    expect(witnessLoss(tape(['甲停下。']), f, a)).toBeTruthy();
    const out = review(['甲停下。'], f, a);
    expect(JSON.stringify(out.images)).not.toContain('underwear');
  }
});

it('S4C-M5-20 nlOn 关闭或多人复杂句归属不唯一', () => {
  const f = frame('girl, red hair', '2girls', 'Another girl has black hair.');
  f.characters.push({ name: '乙', tag: 'girl, black hair', nl: '' });
  finalizeProjection(f);
  expect(f.nl).toContain('black hair');
  expect(review(['夜晚。'], f, { tag: '2girls, night', nl: 'Night.' }, '环境', false).images[0].nl).toBe('');
});
