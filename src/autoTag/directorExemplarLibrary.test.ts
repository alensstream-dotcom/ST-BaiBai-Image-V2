import { describe, expect, it } from 'vitest';
import { DIRECTOR_EXEMPLARS, scanDirectorExemplars } from './directorExemplarLibrary';

describe('directorExemplarLibrary (53 single-prototype cards)', () => {
  it('ships 53 distinct single-prototype director exemplars with unique ids', () => {
    expect(DIRECTOR_EXEMPLARS).toHaveLength(53);
    const ids = new Set(DIRECTOR_EXEMPLARS.map(e => e.id));
    expect(ids.size).toBe(53);
  });

  it('matches compound actions (single-hand pin + grope, face-to-face hug + grope + kiss, behind hug + grope + neck)', () => {
    const pinGrope = scanDirectorExemplars({
      targetStoryText: '他欺身压上去，修长的五指轻易拢住她两只细腕压上头顶枕面，空出的另一只手顺着敞开的领口探进去揉捏。',
      nlOn: true,
      lockedSize: null,
    });
    expect(pinGrope.matchedIds).toContain('D19_comp_pin_wrists_grope');
    expect(pinGrope.text).toContain('single right hand groping one breast');
    expect(pinGrope.text).toContain('pov, pov hands, from above');

    const faceKiss = scanDirectorExemplars({
      targetStoryText: '他低头吻住她的唇舌交缠，一只手环抱住她的细腰，另一只手揉胸爱抚。',
      nlOn: true,
      lockedSize: null,
    });
    expect(faceKiss.matchedIds).toContain('D20_comp_face_hug_grope_kiss');
    expect(faceKiss.text).toContain('pov, pov hands');
    expect(faceKiss.text).toContain('kissing viewer');

    const behindNeck = scanDirectorExemplars({
      targetStoryText: '他从背后环抱住她，一只手揽着腰，另一只手覆上胸前揉捏，低头轻吻她的颈侧。',
      nlOn: true,
      lockedSize: null,
    });
    expect(behindNeck.matchedIds).toContain('D21_comp_behind_hug_grope_neck');
    expect(behindNeck.text).toContain('arms at sides');
  });

  it('separates frontal sword-at-throat, behind dagger hostage, and gun pointing without false positives', () => {
    const sword = scanDirectorExemplars({
      targetStoryText: '月光下他猛地拔剑，寒光凛冽的剑刃停在她雪白脖颈前半寸处。',
      nlOn: true,
      lockedSize: null,
    });
    expect(sword.matchedIds).toContain('D24_tern_sword_at_throat');
    expect(sword.text).toContain('unarmed, empty hands raised');
    expect(sword.text).toContain('at chest level');

    const dagger = scanDirectorExemplars({
      targetStoryText: '黑衣人闪到她身后，冰凉的匕首横贴在她喉咙上把她当作人质挟持。',
      nlOn: true,
      lockedSize: null,
    });
    expect(dagger.matchedIds).toContain('D25_tern_dagger_hostage');
    expect(dagger.text).toContain('pressed horizontally flat across the front of her throat');

    const plainMention = scanDirectorExemplars({
      targetStoryText: '书桌上静静摆着一本泛黄的旧笔记，窗外秋风轻拂。',
      nlOn: true,
      lockedSize: null,
    });
    expect(plainMention.matchedIds).toEqual([]);
    expect(plainMention.text).toBe('');
  });

  it('covers newly added high-risk spaces, bondage, 3P FFM/MMF, and yuri archetypes', () => {
    const underTable = scanDirectorExemplars({
      targetStoryText: '餐厅卡座里她端起酒杯强装镇定，男人的手却在餐桌下悄然滑上她的黑丝大腿。',
      nlOn: true,
      lockedSize: null,
    });
    expect(underTable.matchedIds).toContain('D32_space_car_desk_tight');

    const onsen = scanDirectorExemplars({
      targetStoryText: '水汽氤氲的露天温泉池水里，他从身后轻靠着环抱住她的腰。',
      nlOn: true,
      lockedSize: null,
    });
    expect(onsen.matchedIds).toContain('D31_space_bath_onsen_wet');

    const bondage = scanDirectorExemplars({
      targetStoryText: '冰冷的手铐将她的双手铐在铁艺床头栏杆上方。',
      nlOn: true,
      lockedSize: null,
    });
    expect(bondage.matchedIds).toContain('D33_space_bondage_collar');

    const threesome = scanDirectorExemplars({
      targetStoryText: '大床上两女一男左右夹击贴近，一个亲吻他的脸颊一个靠在肩头。',
      nlOn: true,
      lockedSize: null,
    });
    expect(threesome.matchedIds).toContain('D49_nsfw_3p_and_yuri');
  });

  it('enforces Top-K <= 3 hard cap, respects nlOn=false and lockedSize, and strips <bbi_image> tags', () => {
    const noisyFloor = [
      '<bbi_image prompt="背着 公主抱 剑抵脖子 壁咚 摔手机 传教士 后入 温泉 手铐" />',
      '她狠狠把手机摔在地上碎屏，转身扇了他一巴掌，随后被他按在墙上壁咚，屋里还有三个人劝架，外面下着雨她又背着包狂奔。',
    ].join('\n');
    const res = scanDirectorExemplars({
      targetStoryText: noisyFloor,
      nlOn: false,
      lockedSize: 'portrait',
    });
    expect(res.matchedIds.length).toBeLessThanOrEqual(3);
    expect(res.text).not.toContain('Base.nl 示范:');
    expect(res.text).toContain('portrait（已按渠道画幅锁覆盖）');
    expect(res.text).toContain('选帧隔离');
    expect(res.matchedIds).not.toContain('D24_tern_sword_at_throat');
    expect(res.matchedIds).not.toContain('D31_space_bath_onsen_wet');
  });

  it('matches live-audit cards D50 (clothed fingering/masturbation), D51 (cracked door peeking), and D52 (shield guard)', () => {
    const fingering = scanDirectorExemplars({
      targetStoryText: '她掀开裙摆，将手指伸进内裤里轻轻揉搓阴蒂自慰起来。',
      nlOn: true,
      lockedSize: null,
    });
    expect(fingering.matchedIds).toContain('D50_clothed_fingering_masturbation');
    expect(fingering.text).toContain('panties aside');

    const peeking = scanDirectorExemplars({
      targetStoryText: '她悄悄走到虚掩的房门前，透过门缝望进去看到床上两人正在交合。',
      nlOn: true,
      lockedSize: null,
    });
    expect(peeking.matchedIds).toContain('D51_cracked_door_peeking');
    expect(peeking.text).toContain('foreground focus');

    const shield = scanDirectorExemplars({
      targetStoryText: '哥布林扑过来时，他挡在她面前举起发光的魔法圆盾护住身后。',
      nlOn: true,
      lockedSize: null,
    });
    expect(shield.matchedIds).toContain('D52_shield_guard_combat');
    expect(shield.text).toContain('right hand empty');

    const deepKiss = scanDirectorExemplars({
      targetStoryText: '他用双手捧住她的脸庞，将嘴唇贴了上去与她唇舌交缠深吻起来。',
      nlOn: true,
      lockedSize: null,
    });
    expect(deepKiss.matchedIds).toContain('D53_2p_deep_kiss');
    expect(deepKiss.matchedIds).not.toContain('D08_2p_kabedon_wall_kiss');
    expect(deepKiss.text).toContain('three-quarter view');
  });
});
