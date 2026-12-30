import { describe, expect, it } from 'vitest';
import { V3_SINGLE_SYSTEM, V3_STAGE1_SYSTEM, V3_STAGE2_SYSTEM } from './prompts';
import { isEnglishVisualTag, SLOTS } from './storyStore';

/**
 * 贴近主流大模型（Gemini / GPT / DeepSeek）词表的轻量 Token 估算器：
 * - 汉字约 0.85 token/字（高频双字词常合并为 1 token）
 * - 英文/数字词约 1.25 token/词
 * - 标点/结构符号约 0.5 token/字符
 */
function estimateTokens(text: string): number {
  const hanCount = (text.match(/\p{Script=Han}/gu) ?? []).length;
  const wordCount = (text.match(/[A-Za-z0-9_]+/g) ?? []).length;
  const stripped = text.replace(/\p{Script=Han}+|[A-Za-z0-9_]+|\s+/gu, '');
  return Math.ceil(hanCount * 0.85 + wordCount * 1.25 + stripped.length * 0.5);
}

describe('V3 常驻系统提示词预算（字符 + 估算 Token 双重门禁）', () => {
  it('单次分工不超过 4500 字 / 2800 tokens 且保留完整分镜、剧情贴合、命名衣橱、沉浸视角、主动承受方向和视觉协议', () => {
    expect(V3_SINGLE_SYSTEM.length).toBeLessThanOrEqual(4500);
    expect(estimateTokens(V3_SINGLE_SYSTEM)).toBeLessThanOrEqual(2800);
    for (const field of ['identityUpdates', 'events', 'wardrobePatch', 'use_preset', 'observe', 'wear', 'slotConditions', 'clearSlots', 'shots', 'visual', 'viewer', '纯男', 'motion blur', '承托面', '关键剧情道具', '1:1 忠实直译', '纯英文', '禁中文', '主动/承受铁律', 'pov crotch, penis', 'modest breasts']) {
      expect(V3_SINGLE_SYSTEM.includes(field), field).toBe(true);
    }
  });

  it('第一阶段不超过 4500 字 / 2800 tokens 且保留身份、人设胸型、命名衣橱、剧情五要素、沉浸视角、事件与镜头协议', () => {
    expect(V3_STAGE1_SYSTEM.length).toBeGreaterThan(0);
    expect(V3_STAGE1_SYSTEM.length).toBeLessThanOrEqual(4500);
    expect(estimateTokens(V3_STAGE1_SYSTEM)).toBeLessThanOrEqual(2800);
    for (const field of ['identityUpdates', 'events', 'wardrobePatch', 'use_preset', 'observe', 'wear', 'slotConditions', 'clearSlots', 'shots', 'viewer', '纯男', '承托面', '关键道具', 'modest breasts']) {
      expect(V3_STAGE1_SYSTEM.includes(field), field).toBe(true);
    }
  });

  it.each([
    ['单次分工', V3_SINGLE_SYSTEM],
    ['第一阶段', V3_STAGE1_SYSTEM],
  ])('%s 明示纯英文限制，且 JSON 示例的外貌及衣槽可直接用于生图', (_, prompt) => {
    expect(prompt).toContain('纯英文');
    expect(prompt).toContain('禁中文');
    const template = prompt.match(/^\{\r?\n[\s\S]*?^\}/m);
    expect(template).not.toBeNull();
    const example = JSON.parse(template![0]) as {
      identityUpdates: { body: Record<string, string> }[];
      events: { wardrobePatch: Record<string, Record<string, string>> }[];
    };
    const checkEnglish = (value: string, field: string) => {
      expect(value, field).not.toMatch(/[\u4e00-\u9fff]/);
      expect(value.split(',').every(isEnglishVisualTag), field).toBe(true);
    };
    const body = example.identityUpdates[0].body;
    for (const slot of ['hair', 'eyes', 'body', 'extra']) checkEnglish(body[slot], slot);
    const wardrobe = Object.values(example.events[0].wardrobePatch)[0];
    for (const slot of SLOTS) {
      if (slot === 'dress' && wardrobe.dress === '') {
        // 上下装示例明确留空互斥的连衣裙槽。
        expect(wardrobe.top && wardrobe.bottom).toBeTruthy();
      } else {
        checkEnglish(wardrobe[slot], slot);
      }
    }
  });

  it('第二阶段不超过 3100 字 / 2100 tokens 且保留图片、主动承受方向、男主下身锚点、禁残影与忠实直译协议', () => {
    expect(V3_STAGE2_SYSTEM.length).toBeGreaterThan(0);
    expect(V3_STAGE2_SYSTEM.length).toBeLessThanOrEqual(3100);
    expect(estimateTokens(V3_STAGE2_SYSTEM)).toBeLessThanOrEqual(2100);
    for (const field of ['images', '1:1 忠实还原', 'motion blur', '承托面', '道具', '主动/承受铁律', 'pov crotch, penis']) {
      expect(V3_STAGE2_SYSTEM.includes(field), field).toBe(true);
    }
  });
});
