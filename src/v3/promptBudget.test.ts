import { describe, expect, it } from 'vitest';
import { V3_STAGE1_SYSTEM, V3_STAGE2_SYSTEM } from './prompts';

describe('V3 常驻系统提示词预算', () => {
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
