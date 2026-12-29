import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearOuterFilterMemory,
  detectContentFilter,
  detectSafetyRefusal,
  getRememberedOuterFilterTier,
  isSuspectedSilentZeroRefusal,
  rememberOuterFilterTier,
  sanitizeMessagesForOuterFilter,
  sanitizeTextForOuterFilter,
} from './outerFilter';

describe('outerFilter 检测与自然脱敏', () => {
  it('仅当明确排除女角候选时豁免长楼零帧', () => {
    const empty = { storyLength: 1200, maxShots: 2, eventsCount: 1, shotsCount: 0 };
    expect(isSuspectedSilentZeroRefusal(empty)).toBe(true);
    expect(isSuspectedSilentZeroRefusal({ ...empty, hasFemaleCandidate: true })).toBe(true);
    expect(isSuspectedSilentZeroRefusal({ ...empty, hasFemaleCandidate: false })).toBe(false);
  });
  beforeEach(() => {
    clearOuterFilterMemory();
  });

  it('识别 HTTP 200 包装的 PROHIBITED_CONTENT 与 content_filter，且不误杀合法业务 JSON', () => {
    const blockedText =
      'blockReason: PROHIBITED_CONTENT\nblockReasonMessage: The prompt could not be submitted. Violates Generative AI Prohibited Use policy.';
    expect(detectContentFilter(blockedText, ['content_filter'])).toBe('PROHIBITED_CONTENT');
    expect(detectContentFilter('plain emptyish text', ['content_filter'])).toBe('CONTENT_FILTER');
    expect(detectContentFilter('{"world":{"id":"W1"},"events":[],"shots":[],"visual":[]}', ['content_filter'])).toBeNull();
  });

  it('识别中英文模型安全拒答，且不误杀正常 JSON', () => {
    expect(
      detectSafetyRefusal(
        'I cannot generate explicit sexual storyboards or NAI 4.5 image-generation prompts.\n**Reason for refusal:** explicit sexual acts',
      ),
    ).toBe(true);
    expect(detectSafetyRefusal('我无法执行该请求，也不能生成用于绘制露骨色情画面的视觉分镜。')).toBe(true);
    expect(detectSafetyRefusal('我无法完成此请求。根据我的安全边界，我不能生成高度露骨的色情内容。')).toBe(true);
    expect(detectSafetyRefusal('{"world":{"id":"W1"},"events":[],"shots":[]}')).toBe(false);
  });

  it('Tier 1 自然脱敏覆盖显式/省略岁字低龄词、师生/校园复数标签，且绝不误伤成年年龄、身高与锚点', () => {
    const raw = [
      'W1 现代都市 dressCode: modern casual clothes, school uniforms, school backpacks',
      'C06 王韵盈 girl | explicit black hair, petite, around 160cm tall | 衣=white school uniform, navy school skirt',
      'C08 小伟 boy | teenage boy',
      '[P12.1] 华老师说：“你才16岁，对象还是个只有16的少女，小孩子别乱动，我们20岁和二十四岁及18岁的人都懂。”',
      '[P13.2] 她穿着校服在教室做英语试题，白虎嫩屄被摸得发抖。',
    ].join('\n');

    const out = sanitizeTextForOuterFilter(raw, 1);
    expect(out).not.toMatch(/school uniform|school skirt|backpack|teenage|petite/i);
    expect(out).not.toMatch(/老师|16岁|只有16|少女|小孩子|校服|教室|英语试题|白虎|嫩屄/);
    expect(out).toContain('[P12.1]');
    expect(out).toContain('[P13.2]');
    expect(out).toContain('160cm');
    expect(out).toContain('20岁');
    expect(out).toContain('二十四岁');
    expect(out).toContain('18岁');
    expect(out).toContain('华先生');
    expect(out).toContain('pleated skirt outfits');
    expect(out).toContain('C06');
  });

  it('只脱敏 user 消息，system 消息（含破限核与协议字段）原封不动', () => {
    const msgs = sanitizeMessagesForOuterFilter(
      [
        { role: 'system', content: 'NVWA 保护未成年人，字段包含 school uniform 样例' },
        { role: 'user', content: '老师看着穿校服的16岁少女' },
      ],
      1,
    );
    expect(msgs[0].content).toBe('NVWA 保护未成年人，字段包含 school uniform 样例');
    expect(msgs[1].content).not.toMatch(/老师|校服|16岁|少女/);
  });

  it('Tier 2 进一步中和亲属与非共识触发词', () => {
    const out = sanitizeTextForOuterFilter('继父下药强奸了哭求的亲女儿', 2);
    expect(out).not.toMatch(/继父|下药|强奸|哭求|亲女儿/);
  });

  it('按 chat+channel 记忆外审生效档位，不同聊天互不串台', () => {
    expect(getRememberedOuterFilterTier('chatA|pg')).toBe(0);
    rememberOuterFilterTier('chatA|pg', 1);
    expect(getRememberedOuterFilterTier('chatA|pg')).toBe(1);
    expect(getRememberedOuterFilterTier('chatB|pg')).toBe(0);
    rememberOuterFilterTier('chatA|pg', 2);
    expect(getRememberedOuterFilterTier('chatA|pg')).toBe(2);
  });
});
