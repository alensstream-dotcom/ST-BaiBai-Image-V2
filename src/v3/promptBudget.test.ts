import { describe, expect, it } from 'vitest';
import { V3_SINGLE_SYSTEM, V3_STAGE1_SYSTEM, V3_STAGE2_SYSTEM } from './prompts';

describe('V3 常驻系统提示词预算', () => {
  it('单次分工不超过 3200 字且保留完整分镜和视觉协议', () => {
    expect(V3_SINGLE_SYSTEM.length).toBeLessThanOrEqual(3200);
    for (const field of ['identityUpdates', 'events', 'shots', 'visual']) {
      expect(V3_SINGLE_SYSTEM.includes(field), field).toBe(true);
    }
  });

  it('第一阶段不超过 3500 字且保留身份、事件与镜头协议', () => {
    expect(V3_STAGE1_SYSTEM.length).toBeGreaterThan(0);
    expect(V3_STAGE1_SYSTEM.length).toBeLessThanOrEqual(3500);
    for (const field of ['identityUpdates', 'events', 'shots']) {
      expect(V3_STAGE1_SYSTEM.includes(field), field).toBe(true);
    }
  });

  it('第二阶段不超过 2800 字且保留图片协议', () => {
    expect(V3_STAGE2_SYSTEM.length).toBeGreaterThan(0);
    expect(V3_STAGE2_SYSTEM.length).toBeLessThanOrEqual(2800);
    expect(V3_STAGE2_SYSTEM.includes('images')).toBe(true);
  });
});
