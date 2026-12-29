import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DIRECTOR_EXEMPLARS_TEXT,
  DIRECTOR_EXEMPLARS,
  parseDirectorExemplarsText,
  scanDirectorExemplars,
  serializeDirectorExemplarsToText,
} from './directorExemplarLibrary';

describe('directorExemplarLibrary', () => {
  it('ships 59 distinct single-prototype director exemplars with unique ids', () => {
    expect(DIRECTOR_EXEMPLARS).toHaveLength(59);
    const ids = new Set(DIRECTOR_EXEMPLARS.map(e => e.id));
    expect(ids.size).toBe(DIRECTOR_EXEMPLARS.length);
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
    expect(peeking.text).toContain('cracked door foreground');
    expect(peeking.text).not.toMatch(/Base\.tag 骨架:.*\bpov\b/);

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

  it('round-trips all 59 built-in exemplars via editable text and applies custom cards / wildcards / raw notes', () => {
    expect(DEFAULT_DIRECTOR_EXEMPLARS_TEXT).toBe(serializeDirectorExemplarsToText());
    const parsed = parseDirectorExemplarsText(DEFAULT_DIRECTOR_EXEMPLARS_TEXT);
    expect(parsed.exemplars).toHaveLength(59);
    expect(parsed.preamble.length).toBeGreaterThanOrEqual(4);

    // 自定义新增一张姿势范例卡（支持普通中文词 + * 必中）
    const customText = `
【自定义导演总则】
=== [C_CUSTOM_SPIN] 旋转托举 ===
优先级: 10
画幅: landscape
关键词: 旋转托举, 空中转圈
导演思路: 侧面中景展示双手稳托腰侧。
Base.tag: 1girl, 1boy, lifting another, medium shot, from side
Base.nl: He lifts her waist spinning in warm light.
角色分工:
- 男主: boy, hands on waist, source#lifting
- 女主: girl, arms out, target#lifting

=== [C_ALWAYS] 通用光影规范 ===
优先级: 5
画幅: portrait
关键词: *
导演思路: 永远保持柔和体积光。
Base.tag: volumetric lighting
Base.nl: Soft light fills the frame.
角色分工:
- 主体: girl, soft rim light
`;
    const hit = scanDirectorExemplars({
      targetStoryText: '他在夕阳下把她旋转托举起来。',
      nlOn: true,
      lockedSize: null,
      customLibraryText: customText,
    });
    expect(hit.matchedIds).toEqual(['C_CUSTOM_SPIN', 'C_ALWAYS']);
    expect(hit.text).toContain('【自定义导演总则】');
    expect(hit.text).toContain('lifting another');
    expect(hit.text).toContain('volumetric lighting');

    // 用户删掉卡片结构只写纯文本参考时，降级整段注入不报错
    const rawOnly = scanDirectorExemplars({
      targetStoryText: '两人并肩散步。',
      nlOn: true,
      lockedSize: null,
      customLibraryText: '自定义纯文本构图提醒：多用三分法构图。',
    });
    expect(rawOnly.matchedIds).toEqual(['custom_raw']);
    expect(rawOnly.text).toBe('自定义纯文本构图提醒：多用三分法构图。');
  });

  it('v3.5.2: matches upgraded camera/POV exemplars (D12/D39/D43/D55-D59) cleanly', () => {
    const walk = scanDirectorExemplars({
      targetStoryText: '夕阳下她走在前面和我一起散步，忽然回过头朝我露出明亮的笑容。',
      nlOn: true,
      lockedSize: null,
    });
    expect(walk.matchedIds).toContain('D55_2p_walk_behind_glance');
    expect(walk.text).toContain('from behind, looking back, walking');

    const headpat = scanDirectorExemplars({
      targetStoryText: '我伸出手轻轻摸了摸她的头，替她拭去眼角挂着的泪珠。',
      nlOn: true,
      lockedSize: null,
    });
    expect(headpat.matchedIds).toContain('D12_2p_touch_face_hands');
    expect(headpat.text).toContain('single male hand');

    const footjob = scanDirectorExemplars({
      targetStoryText: '她笑着抬起修长双腿，用一双白嫩玉足踩住胯下轻轻揉动足交起来。',
      nlOn: true,
      lockedSize: null,
    });
    expect(footjob.matchedIds).toContain('D43_nsfw_footjob_footlick');
    expect(footjob.text).toContain('low angle, foreshortening, foot focus, soles');
    expect(footjob.text).toContain("worm's-eye view");

    const rearSole = scanDirectorExemplars({
      targetStoryText: '她趴在床上悠闲地晃着脚，白嫩脚底凑近眼前，俏皮地回头看着我笑。',
      nlOn: true,
      lockedSize: null,
    });
    expect(rearSole.matchedIds).toContain('D56_closeup_low_rear_sole_leg');
    expect(rearSole.text).toContain('from behind, low angle, foreshortening');

    const behindMale = scanDirectorExemplars({
      targetStoryText: '她悄悄绕到我身后贴在我背上，双手环住我的胸口凑在耳后轻声低语。',
      nlOn: true,
      lockedSize: null,
    });
    expect(behindMale.matchedIds).toContain('D57_2p_girl_behind_male_high');
    expect(behindMale.text).toContain('high angle, from above, three-quarter view');

    const doggy = scanDirectorExemplars({
      targetStoryText: '他从后面扶着腰胯拉住双腕，让她跪趴在床上塌腰撅臀后入顶撞。',
      nlOn: true,
      lockedSize: null,
    });
    expect(doggy.matchedIds).toContain('D39_nsfw_doggy_twintails');
    expect(doggy.text).toContain('three-quarter front view, from below, foreshortening');
    expect(doggy.text).toContain('far upper right edge');

    const underview = scanDirectorExemplars({
      targetStoryText: '一阵微风拂过校园操场，把她的百褶裙摆吹起差点走光，她红着脸赶紧伸手按住。',
      nlOn: true,
      lockedSize: null,
    });
    expect(underview.matchedIds).toContain('D58_low_underview_wind_peek');
    expect(underview.text).toContain('-1::split view, multiple views, comic::');

    const selfie = scanDirectorExemplars({
      targetStoryText: '海边阳光正好，她举起手机对着镜头拍自拍，笑着冲前置摄像头眨眼。',
      nlOn: true,
      lockedSize: null,
    });
    expect(selfie.matchedIds).toContain('D59_solo_selfie_pov');
    expect(selfie.text).toContain('selfie, pov');
    expect(selfie.text).toContain('one arm extended toward viewer, hand out of frame');
  });
});
