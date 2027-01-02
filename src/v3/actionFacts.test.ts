import { expect, it } from 'vitest';
import { normalizeEverydayMotion as normalize, selectPrimaryMotion } from './actionFacts';

it.each([
  ['raising hand', 'hand up, arm up'], ['raising a hand', 'hand up, arm up'], ['raising one hand', 'hand up, arm up'],
  ['hand raised', 'hand up'], ['raising arm', 'arm up'], ['hand over nose', 'hand covering nose'],
  ['covering own nose', 'covering nose'], ['pressing skirt down', 'skirt held down'],
  ['pressing down own skirt', 'skirt held down'], ['wiping own tears', 'wiping tears'],
  ['holding a phone', 'holding phone'], ['holding an umbrella', 'holding umbrella'], ['pouting', 'pout'],
  ['1.3::raising hand::', '1.3::hand up::, arm up'],
])('规范化且幂等 %s', (source, expected) => {
  const result = normalize([source]);
  expect(result.join(', ')).toBe(expected);
  expect(normalize(result)).toEqual(result);
});

it.each(['both hands raised', 'raising both hands', 'raising left hand', "raising another's hand",
  'raising hand to mouth', 'not raising hand', 'biting own arm', '-1::pouting::', 'source#pouting',
  '1.3::pouting, raising hand::'])('不泛化 %s', tag => expect(normalize([tag])).toEqual([tag]));

it('已有锚点只补缺项，护裙仅清除无冲突的手位', () => {
  expect(normalize(['hand up', 'raising hand'])).toEqual(['hand up', 'arm up']);
  expect(normalize(['hands on skirt', 'pressing skirt down'])).toEqual(['skirt held down']);
  for (const lift of ['lifting skirt', 'skirt lift', 'pulling skirt up']) {
    expect(normalize([lift, 'hand on skirt', 'skirt held down'])).toContain('hand on skirt');
  }
});

it('主动作按强度选择并保留关联组', () => {
  expect(selectPrimaryMotion(['sitting', 'holding book', 'shushing', 'finger to mouth'])).toEqual(['shushing', 'finger to mouth']);
  expect(selectPrimaryMotion(['waving', 'source#hug'])).toEqual(['source#hug']);
  expect(selectPrimaryMotion(['standing', 'running', 'holding sword'])).toEqual(['running', 'holding sword']);
  expect(selectPrimaryMotion(['sitting'])).toEqual(['sitting']);
});
