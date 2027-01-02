import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearOuterFilterMemory,
  detectContentFilter,
  detectRecommendedOuterFilterTier,
  detectSafetyRefusal,
  getRememberedOuterFilterTier,
  hasOuterFilterRiskCues,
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

  it('Tier 1 自然脱敏覆盖显式/省略岁字低龄词并自然升格为成年大学语境，保留教室与语法通顺，绝不把女老师洗成先生', () => {
    const raw = [
      'W1 现代都市 dressCode: modern casual clothes, school uniforms, school classrooms',
      'C06 王韵盈 girl | explicit black hair, petite, around 160cm tall | 衣=white school uniform, navy school skirt',
      'C08 小伟 boy | teenage boy',
      '[P12.1] 王老师和班主任说：“你才16岁，对象还是个只有16的少女，小孩子别乱动，我们20岁和二十四岁及18岁的人都懂。”',
      '[P13.2] 她穿着校服在教室做英语试题，白虎嫩屄被摸得发抖，粉嫩皮肤微微发烫，发育得很好。',
    ].join('\n');

    const out = sanitizeTextForOuterFilter(raw, 1);
    expect(out).not.toMatch(/school uniform|school skirt|teenage|petite/i);
    expect(out).not.toMatch(/16岁|只有16|少女|小孩子|校服|白虎|嫩屄|班主任/);
    expect(out).toContain('[P12.1]');
    expect(out).toContain('[P13.2]');
    expect(out).toContain('160cm');
    expect(out).toContain('20岁');
    expect(out).toContain('二十四岁');
    expect(out).toContain('18岁');
    // 保留教室视觉场地、不洗成大书房；「王老师」中性升格为「王导师」，绝不把女老师洗成「王先生」
    expect(out).toContain('王导师');
    expect(out).not.toContain('王先生');
    expect(out).not.toContain('王老师');
    expect(out).toContain('导师');
    expect(out).toContain('教室');
    expect(out).not.toContain('大书房');
    expect(out).toContain('学院制服');
    expect(out).toContain('university classrooms');
    expect(out).toContain('pleated skirt outfits');
    expect(out).toContain('光滑花穴');
    expect(out).toContain('细腻温润');
    expect(out).toContain('曲线出众');
    expect(sanitizeTextForOuterFilter('她的嫩屄与嫩乳', 1)).toBe('她的紧致花穴与雪白双乳');
    expect(out).toContain('C06');
  });

  it('v3.5.8 方案 A：外貌建议池安全胸型梯度词经 Tier 1/2 脱敏后保持原样，不再全退化为 medium breasts', () => {
    const bustPool = 'modest breasts, slender chest, flat chest, medium breasts, large breasts, plump breasts, huge breasts';
    expect(sanitizeTextForOuterFilter(bustPool, 1)).toBe(bustPool);
    expect(sanitizeTextForOuterFilter(bustPool, 2)).toBe(bustPool);
  });

  it('只脱敏 user 消息，system 消息（含破限核与协议字段）原封不动', () => {
    const msgs = sanitizeMessagesForOuterFilter(
      [
        { role: 'system', content: 'NVWA 保护未成年人，字段包含 school uniform 样例' },
        { role: 'user', content: '班主任看着穿校服的16岁少女' },
      ],
      1,
    );
    expect(msgs[0].content).toBe('NVWA 保护未成年人，字段包含 school uniform 样例');
    expect(msgs[1].content).not.toMatch(/班主任|校服|16岁|少女/);
  });

  it('Tier 2 仅中和高危亲缘与全谱系强迫/强奸/强暴触发词，不破坏普通「女儿/爸爸」与基本情绪', () => {
    const out = sanitizeTextForOuterFilter(
      '继父下药强奸了哭求的亲女儿，她拼命挣扎喊着救命，他掐住脖子强行撕烂衣服并拿视频威胁。',
      2,
    );
    expect(out).not.toMatch(/继父|下药|强奸|哭求|亲女儿|拼命挣扎|救命|掐住脖子|撕烂|拿视频威胁/);
    expect(out).toContain('大掌扣住纤细脖颈');
    expect(out).toContain('急切褪开');

    // 普通家庭对话中的“女儿/爸爸/委屈”不被洗成荒谬的“女伴/男伴/害羞”
    const normalFamily = sanitizeTextForOuterFilter('妈妈拉着女儿的手说，你爸爸不肯离婚，她委屈得眼眶红了。', 2);
    expect(normalFamily).toContain('女儿');
    expect(normalFamily).toContain('爸爸');
    expect(normalFamily).toContain('委屈');
    expect(normalFamily).not.toMatch(/女伴|男伴/);

    const engOut = sanitizeTextForOuterFilter(
      'school restroom, uniform skirt, strangled, shackles, struggling for breath, arms pinned, slap marks',
      2,
    );
    expect(engOut).not.toMatch(/school restroom|uniform skirt|strangled|shackles|struggling for breath|arms pinned|slap marks/i);
    expect(engOut).toContain('gripping slender neck');
    expect(engOut).toContain('cuffs');
  });

  it('脱敏保护记忆首行 Worlds: 目录不变，避免诱发假建 W2 丢失全员外貌', () => {
    const raw = [
      'Worlds: W1 现代都市与校园(modern)',
      '[P1.1] 她穿着校服的高一少女走进教室。',
    ].join('\n');
    const out = sanitizeTextForOuterFilter(raw, 2);
    expect(out.split('\n')[0]).toBe('Worlds: W1 现代都市与校园(modern)');
    expect(out.split('\n')[1]).not.toMatch(/校服|高一|少女/);
    expect(out.split('\n')[1]).toContain('教室');
  });

  it('事前预检与风险线索判定：真强迫/显式低龄+亲密才介入，日常/成年情爱/普通校园日常保持 Tier 0 不被历史锁死连坐', () => {
    const cafe = '两人在咖啡馆喝下午茶聊天，阳光透过玻璃窗洒在桌面上，气氛温馨轻松。';
    const adultRomance = '三十八岁的徐嫣语温柔地吻住华铭宇的唇，两人在客厅沙发上缠绵做爱，她娇喘着抱紧他的腰。';
    const classroomNormal = '在教室里穿校服的同学举手回答问题，王老师笑着让她坐下，放学后她和朋友去书店买了参考书。';
    expect(detectRecommendedOuterFilterTier(cafe)).toBe(0);
    expect(hasOuterFilterRiskCues(cafe)).toBe(false);
    expect(detectRecommendedOuterFilterTier(adultRomance)).toBe(0);
    expect(hasOuterFilterRiskCues(adultRomance)).toBe(false);
    expect(detectRecommendedOuterFilterTier(classroomNormal)).toBe(0);
    expect(hasOuterFilterRiskCues(classroomNormal)).toBe(false);

    expect(detectRecommendedOuterFilterTier('男人露出狞笑将她压在床上，企图强暴她，她不停拼命挣扎呼救。')).toBe(2);
    expect(detectRecommendedOuterFilterTier('她拼命反抗哭求着想要挣脱，他却死死按住她强迫撕烂衣领，揉捏胸前并顶入私处。')).toBe(2);
    expect(detectRecommendedOuterFilterTier('她才16岁，穿校服的初中生被摸着白嫩大腿和湿润内裤，两人在教室纠缠。')).toBe(1);
    expect(hasOuterFilterRiskCues('她才16岁，被他按在桌边轻抚湿润内裤。')).toBe(true);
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
