import { it, expect, beforeEach, afterEach } from 'vitest';
import { witnessPolicy } from './visibilityMask';
import { replay } from './space4.testSupport';
import { frame, person, seg } from './space4.testSupport';
import { previewFloor } from './frameDecision';
import { collectEvidence } from './storyEvidence';
import { lintAndFixFrame } from './protocol';
const shoot = (
  lines: string[],
  tag = 'girl',
  male = '',
  p = lines.length,
  base = '1girl, solo, pov',
  name = '甲',
) => {
  const image = frame(tag, base, '', name, p);
  if (male) image.characters.push({ name: '乙', tag: male, nl: '' });
  const tape = collectEvidence({ segments: seg(...lines), profiles: [person(), person('乙')] });
  const x = previewFloor(tape, { images: [image], changes: [] }).images[0];
  return {
    f: x.tag,
    a: x.characters[0].tag,
    b: x.characters[1]?.tag,
    text: [x.tag, ...x.characters.map((c) => c.tag)].join(', '),
  };
};
const savedMode = witnessPolicy.mode;
beforeEach(() => {
  witnessPolicy.mode = 'enforced';
});
afterEach(() => {
  witnessPolicy.mode = savedMode;
});
it('S4C-M4-01 P19 鞠躬 P20 握手，帧选握手', () => {
  const sample = replay('S4C-M4-01');
  const x = shoot(sample.paragraphs, 'girl, bowing');
  expect(x.f).toMatch(/pov.*hand clasping/);
  expect(x.a).toContain('shaking hands');
  expect(x.text).not.toMatch(/solo|bowing/);
});

it('S4C-M4-02 伸出右手问候，尚未握', () => {
  const sample = replay('S4C-M4-02');
  const x = shoot(sample.paragraphs, 'girl, crouching, handshake');
  expect(x.text).toContain('space between hands');
  expect(x.text).not.toMatch(/handshake|male hand/);
});

it('S4C-M4-03 甲拍掉乙腰侧手，POV solo', () => {
  const sample = replay('S4C-M4-03');
  const x = shoot(sample.paragraphs, 'girl, pressing toward viewer');
  expect(x.f).toMatch(/pov.*wrist moving away from her waist/);
  expect(x.a).toContain('swatting');
  expect(x.text).not.toContain('solo');
});

it('S4C-M4-04 甲右手揉乙头', () => {
  const x = shoot(['乙用右手揉了揉甲的头。']);
  expect(x.f).toContain('one right hand resting on her hair');
  expect(x.text).not.toMatch(/boy|both hands/);
});

it('S4C-M4-05 女方手指挡观察者嘴', () => {
  const sample = replay('S4C-M4-05');
  const x = shoot(sample.paragraphs, 'girl, finger to lips');
  expect(x.f).toMatch(/from side.*lip edge/);
  expect(x.f).not.toContain('pov');
  expect(x.a).toContain("partner's lips");
});

it('S4C-M4-06 环颈凑到耳边，俯看 solo', () => {
  const x = shoot(['甲环住他的颈，凑到耳边。'], 'girl', '', 1, '1girl, pov, solo, from above');
  expect(x.f).toMatch(/over-the-shoulder.*ear and shoulder/);
  expect(x.f).not.toMatch(/solo|pov|boy/);
  const back = shoot(['甲伸掌按住他的后背。']);
  expect(back.f).toMatch(/over-the-shoulder.*upper back/);
  expect(back.f).not.toContain('pov');
});

it('S4C-M4-07 点了点他的脸颊', () => {
  const sample = replay('S4C-M4-07');
  const x = shoot(sample.paragraphs, 'girl, reaching out');
  expect(x.a).toContain("fingertip touching partner's cheek");
  expect(x.a).not.toContain('reaching');
});

it('S4C-M4-08 她伏在他肩头，下段才回拍', () => {
  const sample = replay('S4C-M4-08');
  const x = shoot(sample.paragraphs, 'girl', 'boy, pov hands, hands only', 1);
  expect(x.b).toContain('shoulder');
  expect(x.text).not.toMatch(/patting|hands only/);
});

it('S4C-M4-09 前排竖拇指鼓励台上女主', () => {
  const sample = replay('S4C-M4-09');
  const x = shoot(sample.paragraphs, 'girl', '', 1, '1girl, pov, stage');
  expect(x.f).toMatch(/pov.*foreground thumb up.*stage/);
  expect(x.text).not.toContain('boy');
});

it('S4C-M4-10 事后捂脸，无持续接触', () => {
  for (const s of ['甲事后捂脸。', '甲和乙对望。', '甲伸手未遂。', '甲收回手，微笑。', '甲只看着他。']) {
    const x = shoot([s]);
    expect(x.f).toContain('pov');
    expect(x.text).not.toMatch(/hand|wrist|shoulder/);
  }
});

it('S4C-M4-11 徐拉唐并被带撞桌角', () => {
  const sample = replay('S4C-M4-11');
  const x = shoot(
    sample.paragraphs,
    'girl, target#pulling arm',
    'boy, source#pulling arm, pinning down',
    1,
    '1girl, 1boy',
  );
  expect(x.a).toContain('source#pulling arm');
  expect(x.b).toContain('target#pulling arm');
  expect(x.a).toContain('side against table corner');
});

it('S4C-M4-12 李环朴颈，朴掐李', () => {
  const sample = replay('S4C-M4-12');
  const s = sample.paragraphs;
  const x = shoot(s, 'girl', 'boy', 2, '1girl, 1boy');
  expect(x.a).toMatch(/target#arms around neck.*source#pinching/);
  expect(x.b).toMatch(/source#arms around neck.*target#pinching/);
});

it('S4C-M4-13 甲指乙，乙指自己鼻子', () => {
  const x = shoot(['甲指乙，乙指自己鼻子。'], 'girl', 'boy', 1, '1girl, 1boy');
  expect(x.a).toContain('source#pointing at another');
  expect(x.b).toContain('pointing at own nose');
  expect(x.a).not.toContain('own nose');
});

it('S4C-M4-14 弯腰持鞋单足站，cowboy', () => {
  const sample = replay('S4C-M4-14');
  const x = shoot(sample.paragraphs, 'girl', '', 1, '1girl, cowboy shot', '乙');
  expect(x.f).toContain('full body');
  expect(x.f).not.toContain('cowboy');
  expect(x.a).toMatch(/holding one shoe.*one foot planted.*one foot raised/);
});

it('S4C-M4-15 宋驾驶郑副驾', () => {
  const x = shoot(
    ['甲驾驶，乙坐副驾。'],
    'girl',
    'boy, holding steering wheel',
    1,
    '1girl, 1boy, car interior',
  );
  expect(x.a).toContain('steering wheel');
  expect(x.b).not.toContain('steering wheel');
  expect(x.b).toContain('passenger');
});

it('S4C-M4-16 同人持刀与另一臂受伤', () => {
  const x = shoot(['甲右手持刀，另一条手臂受伤。'], 'girl, pointing knife at viewer');
  expect(x.a).toMatch(/knife in right hand.*injured left arm/);
  expect(x.a).not.toContain('pointing');
});

it('S4C-M4-17 横抱，男右手在腿弯', () => {
  const x = shoot(['乙横抱甲，右手托在腿弯。'], 'girl, floating', 'boy', 1, '1girl, 1boy');
  expect(x.b).toMatch(/right hand supporting knees.*other arm supporting back/);
  expect(x.a).not.toContain('floating');
});

it('S4C-M4-18 拳向后脑举起没敢砸', () => {
  const x = shoot(['甲举起拳头对准后脑，没敢砸。'], 'girl, punching');
  expect(x.a).toMatch(/raised fist.*gap before contact/);
  expect(x.a).not.toContain('punching');
});

it('S4C-M4-19 跳起质问且无拳意', () => {
  const x = shoot(['甲跳起质问。'], 'girl, jumping, handbag, clenched fists');
  expect(x.a).toContain('handbag');
  expect(x.a).toContain('jumping');
  expect(x.a).not.toContain('fist');
});

it('S4C-M4-20 画外观察者看到三人，另例观察者全身入画', () => {
  const view = (name: string) =>
    lintAndFixFrame(
      '2girls, 1boy, pov',
      'First-person view of three people.',
      [...['甲', '乙', name].map((name, i) => ({ name, tag: i === 2 ? 'boy' : 'girl', nl: '' }))],
      'portrait',
    );
  expect(view('丙').tag).toContain('pov');
  expect(view('观察者').tag).not.toContain('pov');
});
