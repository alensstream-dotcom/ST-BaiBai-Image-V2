import { describe, expect, it } from 'vitest';
import { keepUncertainEyeTag, resolveBackViewEyeVisibility, hasDepthSeparation, PAIR_CONTACT_RE, parseHorizontalSlot, shouldHideEyesInBackView } from './frameGeometry';

describe('共享画面几何', () => {
  it('解析加权标签、姿势和前后景站位，并报告相互矛盾的站位', () => {
    for (const [tag, slot] of [
      ['on left', -1], ['at right', 1], ['standing on the left', -1], ['seated on right', 1],
      ['foreground left', -1], ['center background', 0], ['1.2::on_right::', 1], ['foreground center-left', -1],
      ['sitting on sofa on left', -1],
    ] as const) expect(parseHorizontalSlot([tag, tag])).toEqual({ slot, conflict: false });
    expect(parseHorizontalSlot(['1.2::on_right::', 'at left'])).toEqual({ slot: null, conflict: true });
  });

  it('不从视线和局部身体的左右判断水平站位', () => {
    const tags = Object.freeze(['left hand', 'right arm', 'standing on left leg', 'looking left', 'facing right', 'hand on left cheek']);
    expect(parseHorizontalSlot(tags)).toEqual({ slot: null, conflict: false });
  });

  it('人际接触排除独立持物与环境动作', () => {
    for (const tag of ['holding hands', 'hugging', 'grabbing wrist', 'supporting', 'leaning on her', 'helping undress', "pulling another's jacket"]) {
      expect(PAIR_CONTACT_RE.test(tag), tag).toBe(true);
    }
    for (const tag of ['holding cup', 'holding book', 'holding umbrella', 'holding sword',
      'holding her book', 'holding his sword', "holding another's umbrella", 'holding hand bag',
      'leaning on wall', 'leaning on her chair', 'supporting beam']) {
      expect(PAIR_CONTACT_RE.test(tag), tag).toBe(false);
    }
  });

  it('区分双主体前后分层与背景环境', () => {
    expect(hasDepthSeparation(['foreground left', 'right background'])).toBe(true);
    expect(hasDepthSeparation(['foreground left'], 'The boy stands in the background.')).toBe(true);
    expect(hasDepthSeparation(['foreground left', 'detailed background', 'background buildings'])).toBe(false);
  });

  it('区分纯背影、相对动作、回眸和真实镜面', () => {
    expect(shouldHideEyesInBackView(['from behind'], ['eye contact'])).toBe(true);
    for (const tag of ['hug from behind', 'sex from behind', 'standing behind another', 'hand reaching from behind']) {
      expect(shouldHideEyesInBackView([], [tag])).toBe(false);
    }
    for (const tag of ['looking back', 'looking over her shoulder', 'profile', 'side view', 'from side', 'facing viewer', 'front view']) {
      expect(shouldHideEyesInBackView(['from behind'], [tag])).toBe(false);
    }
    expect(shouldHideEyesInBackView(['window'], ['back view', 'looking at reflection'])).toBe(true);
    expect(shouldHideEyesInBackView(['mirror'], ['back view', 'looking at reflection'])).toBe(false);
    expect(shouldHideEyesInBackView(['vanity mirror', 'from behind'], ['looking at mirror'])).toBe(false);
    expect(shouldHideEyesInBackView(['from behind', 'three-quarter view'], ['walking', 'away from viewer'])).toBe(true);
  });
});

it.each(['kneeling', 'ass up', 'leaning forward', 'on all fours', 'bent over'])('高俯视背影 %s 不确定，明确证据优先', pose => {
  const scene = ['from above', 'from behind'];
  expect(resolveBackViewEyeVisibility(scene, [pose])).toBe('uncertain');
  expect(resolveBackViewEyeVisibility(['from behind'], [pose])).toBe('hidden');
  for (const cue of ['closed eyes', 'blindfold', 'back of head', 'walking away']) {
    expect(resolveBackViewEyeVisibility(scene, [pose, cue])).toBe('hidden');
  }
  expect(resolveBackViewEyeVisibility(scene, [pose, 'profile'])).toBe('visible');
  expect(resolveBackViewEyeVisibility([...scene, 'mirror'], [pose, 'reflection'])).toBe('visible');
});

it('高俯视 uncertain 保留所有日漫复合宝石/双词瞳色，过滤眼型高光与直视', () => {
  const colors = ['emerald green eyes', 'deep sapphire blue eyes', 'amethyst violet eyes', 'turquoise cyan eyes', 'light tea-brown eyes', 'rose pink eyes'];
  for (const c of colors) expect(keepUncertainEyeTag(c), c).toBe(true);
  for (const drop of ['large round eyes', 'bright eye highlights', 'ringed irises', 'looking at viewer']) {
    expect(keepUncertainEyeTag(drop), drop).toBe(false);
  }
});
