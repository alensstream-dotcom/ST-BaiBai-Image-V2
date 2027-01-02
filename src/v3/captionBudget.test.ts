import { describe, expect, it } from 'vitest';
import { budgetCharacterCaption, type CharacterCaptionInput } from './captionBudget';

const simple: CharacterCaptionInput = {
  castCount: 1, lead: 'girl', hair: ['blue hair'], eyes: ['amber eyes'], body: ['tall'],
  extra: ['glasses'], outfit: ['white blouse'], motion: ['running'],
};
const phrase = (n: number) => Array(n).fill('word').join(' ');

describe('角色标签软预算', () => {
  it('短标签保持原顺序、首次权重和英文词位，缺动作不伪造词位', () => {
    const result = budgetCharacterCaption({ ...simple, motion: ['1.2::running::', 'RUNNING'] });
    expect(result.tags).toEqual(['girl', 'blue hair', 'amber eyes', 'tall', 'glasses', 'white blouse', '1.2::running::']);
    expect(result).toMatchObject({ captionWordsBefore: 10, captionWordsAfter: 10, motionFirstWord: 10,
      budgetOverflow: false, budgetTrimmed: [] });
    expect(budgetCharacterCaption({ ...simple, motion: ['smiling'] }).motionFirstWord).toBeUndefined();
  });

  it('55 词且动作在第 25 词保序，第 26 词或总长 56 词即前移', () => {
    const caption = (length: number, tail: number) => budgetCharacterCaption({
      ...simple, body: [phrase(length)], motion: ['running', phrase(tail)],
    });
    expect(caption(16, 30)).toMatchObject({ captionWordsBefore: 55, motionFirstWord: 25 });
    expect(caption(17, 1)).toMatchObject({ captionWordsBefore: 27, motionFirstWord: 6 });
    expect(caption(16, 31)).toMatchObject({ captionWordsBefore: 56, motionFirstWord: 6 });
  });

  it.each([[1, 60], [2, 50], [3, 42], [6, 42]])('%i 人预算为 %i 词，优先移除配饰', (castCount, target) => {
    const input = { ...simple, castCount, outfit: [phrase(target - 8), 'silver chain bracelet'], accessories: ['silver chain bracelet'] };
    const result = budgetCharacterCaption(input);
    expect(result).toMatchObject({ captionWordsAfter: target, budgetOverflow: false, budgetTrimmed: ['silver chain bracelet'] });
    expect(result.finalClothingTags).toEqual([phrase(target - 8)]);
    expect(result.tags).toContain('tall');
  });

  it('超长锁定外貌与动作、方位、道具、主衣均整项保留，软溢出可诊断', () => {
    for (const role of ['source', 'target']) {
      const pair = '1.3::' + role + '#holding_hands::';
      const input = {
        ...simple, castCount: 3, hair: ['blue hair', phrase(23)], eyes: ['amber eyes', 'star-shaped pupils'],
        body: ['balanced proportions', 'refined delicate oval face'], outfit: ['1.2::silk coat', 'white blouse::', phrase(25)],
        motion: ['smiling', pair, 'on left', 'holding sword'], state: ['sweating'],
      };
      const saved = structuredClone(input);
      const result = budgetCharacterCaption(input);
      expect(input).toEqual(saved);
      expect(result.tags.slice(0, 8)).toEqual(['girl', pair, 'holding sword', ...input.hair, ...input.eyes, 'on left']);
      expect(result.tags).toEqual(expect.arrayContaining([phrase(23), 'star-shaped pupils', '1.2::silk coat, white blouse::', phrase(25)]));
      expect(result.budgetOverflow).toBe(true);
      expect(result.budgetTrimmed).toContain('balanced proportions');
      expect(result.motionFirstWord).toBeLessThan(20);
      expect(result.tags).toContain('glasses');
    }
  });

  it.each([14, 16, 18])('完整保留 %i 词头发，能放下的眼部组才前置', n => {
    const hair = ['blue hair', phrase(n - 2)];
    const eyes = ['amber eyes', 'star shaped pupils'];
    const motion = ['on left', 'running', 'holding sword', 'waving', 'kneeling'];
    const result = budgetCharacterCaption({ ...simple, hair, eyes, motion, body: [phrase(42)] });
    const early = n === 18 ? 0 : 1;
    expect(result.tags.slice(0, 8)).toEqual(['girl', ...hair, ...eyes.slice(0, early),
      'running', 'holding sword', ...eyes.slice(early), 'on left']);
    expect(result.motionFirstWord).toBeLessThanOrEqual(20);
  });

  it('加权配饰成组裁剪，计入服装编译器已经裁去的标签', () => {
    const weighted = ['1.1::silver pendant', 'gold earrings::'];
    const result = budgetCharacterCaption({
      ...simple, castCount: 3, outfit: [phrase(34), ...weighted], accessories: weighted, clothingTrimmed: ['silk scarf'],
    });
    expect(result.budgetTrimmed).toEqual(['silk scarf', '1.1::silver pendant, gold earrings::']);
    expect(result.captionWordsBefore - result.captionWordsAfter).toBe(6);
    expect(result.tags.join(', ')).not.toContain('::');
  });

  it('极长单条发色整组后移，体貌精简不变成空泛的 face，重复主衣仍保底', () => {
    const hair = '1.4::silver hair ' + phrase(22) + '::';
    const result = budgetCharacterCaption({ ...simple, hair: [hair], body: ['refined delicate face'] });
    expect(result.tags).toContain(hair);
    expect(result.tags).toContain('refined delicate face');
    expect(result.motionFirstWord).toBeLessThanOrEqual(20);
    const crowded = budgetCharacterCaption({ ...simple, extra: ['white blouse'], motion: ['running', phrase(65)] });
    expect(crowded.tags).toContain('white blouse');
    expect(crowded.budgetTrimmed).not.toContain('white blouse');
  });
});

it('超额保护核心身份、制服颈饰与眼部，只裁白名单光泽', () => {
  const body = ['young woman', 'delicate slender build', 'small breasts', 'olive skin', 'scar on cheek', phrase(60)];
  const eyes = ['amber eyes', 'large round eyes', 'heterochromia', 'star-shaped pupils', 'heart-shaped pupils'];
  const result = budgetCharacterCaption({ ...simple, body, eyes: [...eyes, 'glossy pupils'],
    outfit: ['school necktie'], accessories: ['school necktie'], requiredOutfit: ['school necktie'] });
  expect(result.tags).toEqual(expect.arrayContaining([...body, ...eyes, 'school necktie']));
  expect(result.budgetTrimmed).toEqual(['glossy pupils']);
  expect(result.budgetOverflow).toBe(true);
});

it('生产保持眼部原子性，手势超过第20词前移', () => {
  const eyes = ['amber eyes', 'star shaped pupils'];
  const result = budgetCharacterCaption({ ...simple, keepEyesTogether: true, hair: [phrase(15)], eyes, motion: ['standing', 'hand up', 'arm up'] });
  expect(result.tags.slice(2, 6)).toEqual(['hand up', 'arm up', ...eyes]);
  expect(result.motionFirstWord).toBe(17);
});