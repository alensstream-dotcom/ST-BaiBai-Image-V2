import { describe, expect, it } from 'vitest';

import { scanDirectorExemplars } from '@/autoTag/directorExemplarLibrary';

describe('directorExemplarLibrary', () => {
  it('matches multi-part compound actions (single hand pinning crossed wrists + groping) and behind hug + grope + neck kiss', () => {
    const res1 = scanDirectorExemplars({
      targetStoryText: '他单手将她交叠的双手举过头顶按在枕头上，另一只手顺着衣襟探进去揉捏着她的胸口。',
      nlOn: true,
      lockedSize: null,
    });
    expect(res1.matchedIds).toContain('D02_pin_and_grope_compound');
    expect(res1.text).toContain('Base.nl 示范');
    expect(res1.text).toContain('选帧隔离');

    const res2 = scanDirectorExemplars({
      targetStoryText: '他从背后贴近，一只手环抱住她的细腰，另一只手覆上胸前轻轻揉捏，嘴唇同时吻上她敏感的脖颈。',
      nlOn: true,
      lockedSize: null,
    });
    expect(res2.matchedIds).toContain('D03_behind_hug_grope_kiss');
  });

  it('matches ternary weapon-at-throat threat via same-window co-occurrence without false positives on plain mentions', () => {
    const threat = scanDirectorExemplars({
      targetStoryText: '冷光一闪，他手腕一抖，冰冷的长剑剑尖已经稳稳抵在她的脖颈侧面。',
      nlOn: true,
      lockedSize: null,
    });
    expect(threat.matchedIds).toContain('D07_ternary_weapon_threat');
    expect(threat.text).toContain('unarmed, empty hands raised');
    expect(threat.text).toContain('gripping sword hilt firmly');

    const plainMention = scanDirectorExemplars({
      targetStoryText: '墙上挂着一把装饰用的长剑，屋里安静得很，两人隔着茶桌喝茶聊天。',
      nlOn: true,
      lockedSize: null,
    });
    expect(plainMention.matchedIds).not.toContain('D07_ternary_weapon_threat');
  });

  it('enforces Top-K cap (<=3), respects nlOn=false and lockedSize, and strips <bbi_image> tags before scanning', () => {
    const rich = [
      '她摔碎了手机，怒不可遏地揪住他的衣领扇了一巴掌。',
      '随后他背起她走出走廊，门口三个人冷眼旁观着他们。',
      '回到床上他单手把她双手举过头顶按住，另一只手撕破黑丝揉着胸口，又吻上脖颈。',
      '<bbi_image>1girl, holding katana, sword at neck</bbi_image>',
    ].join('\n');

    const res = scanDirectorExemplars({
      targetStoryText: rich,
      nlOn: false,
      lockedSize: 'portrait',
    });
    expect(res.matchedIds.length).toBeLessThanOrEqual(3);
    expect(res.matchedIds).not.toContain('D07_ternary_weapon_threat');
    expect(res.text).not.toContain('Base.nl 示范');
    expect(res.text).toContain('服从渠道锁定 "portrait"');
  });
});
