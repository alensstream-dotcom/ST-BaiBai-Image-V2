import { describe, expect, it } from 'vitest';
import { evaluateShotPolicy, hasFemaleSubject } from './shotPolicy';
import type { GenderKind, ShotSnapshot } from './types';

function shot(...genders: GenderKind[]): ShotSnapshot {
  return {
    shotId: 's', eventId: 'e', timeline: 'present', worldId: 'W1', worldEra: 'modern', pos: 'P1',
    camera: 'pov', size: 'portrait', shotSize: '', location: '', lighting: '', action: '', evidence: '',
    characters: genders.map((gender, i) => ({ id: 'C' + i, canonical: 'A' + i, gender, wardrobe: null, body: null })),
  };
}

describe('整楼选镜', () => {
  it('女性观察者不计为女主角，非观察者女性入镜即保留', () => {
    const pair = shot('girl', 'boy');
    expect(hasFemaleSubject(pair)).toBe(true);
    expect(hasFemaleSubject({ ...pair, viewerId: 'C0' })).toBe(false);
    expect(evaluateShotPolicy({ ...pair, viewerId: 'C0' })).toEqual({ skip: true, reason: 'male_only' });
    expect(evaluateShotPolicy({ ...pair, viewerId: 'C1' }).skip).toBe(false);
  });
  it('未知身份和空镜不能推定全男', () => {
    for (const frame of [shot('other'), shot('boy', 'other'), shot()]) {
      expect(hasFemaleSubject(frame)).toBe(false);
      expect(evaluateShotPolicy(frame).skip).toBe(false);
    }
  });
  it.each(['focus', 'slot'] as const)('局部 %s 保留全男', taskMode => {
    expect(evaluateShotPolicy(shot('boy'), { taskMode }).skip).toBe(false);
  });
  it.each(['只画男主', '全男镜头', '男性单人', 'male-only scene', 'solo male'])('明示 %s 保留', userNote => {
    expect(evaluateShotPolicy(shot('boy'), { userNote }).skip).toBe(false);
  });
  it.each(['', '男主视角', '不要纯男镜头', 'no male-only shots', 'man in background'])('普通或否定备注 %s', userNote => {
    expect(evaluateShotPolicy(shot('boy', 'boy'), { taskMode: 'whole', userNote }).skip).toBe(true);
  });
});
