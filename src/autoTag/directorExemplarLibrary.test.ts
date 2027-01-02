import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DIRECTOR_EXEMPLARS_TEXT,
  DIRECTOR_EXEMPLARS,
  parseDirectorExemplarsText,
  scanDirectorExemplars,
  serializeDirectorExemplarsToText,
} from './directorExemplarLibrary';
import { analyzeNonInteractiveObserver, normalizeInteractionTag } from './protocol';

describe('directorExemplarLibrary', () => {
  it('ships 96 distinct single-prototype director exemplars with unique ids', () => {
    expect(DIRECTOR_EXEMPLARS).toHaveLength(96);
    const ids = new Set(DIRECTOR_EXEMPLARS.map(e => e.id));
    expect(ids.size).toBe(DIRECTOR_EXEMPLARS.length);
  });

  it('routes spilling drinks, spit-take choking, and classroom raising hand cleanly without D30/D01 mismatch', () => {
    const spill = scanDirectorExemplars({
      targetStoryText: '店员端着玻璃杯走过来假装一个踉跄，整杯冰红茶全都泼洒到了他的裤子上。',
      nlOn: true,
      lockedSize: null,
    });
    expect(spill.matchedIds[0]).toBe('D94_spill_drink_splash');
    expect(spill.matchedIds).not.toContain('D30_obj_smash_splash_hold');
    expect(spill.matchedIds).not.toContain('D01_solo_run_fall');

    const spit = scanDirectorExemplars({
      targetStoryText: '她刚喝了一口水，听到那个称呼噗的一声就把水喷了出来。',
      nlOn: true,
      lockedSize: null,
    });
    expect(spit.matchedIds).toContain('D95_spit_take_choke');

    const raiseHand = scanDirectorExemplars({
      targetStoryText: '教室里同学们都很安静，只有坐在课桌后的她举手回答问题。',
      nlOn: true,
      lockedSize: null,
    });
    expect(raiseHand.matchedIds).toContain('D96_classroom_raise_hand');
    expect(raiseHand.text).toContain('above her head');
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

  it('round-trips all 96 built-in exemplars via editable text and applies custom cards / wildcards / raw notes', () => {
    expect(DEFAULT_DIRECTOR_EXEMPLARS_TEXT).toBe(serializeDirectorExemplarsToText());
    const parsed = parseDirectorExemplarsText(DEFAULT_DIRECTOR_EXEMPLARS_TEXT);
    expect(parsed.exemplars).toHaveLength(96);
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

  it('v3.5.6: matches newly expanded rare poses & camera angles (D60-D87) and keeps all 87 cards clean & protocol-safe', () => {
    const cases: Array<[string, string, string]> = [
      ['他从身后穿过她的膝弯，用全纳尔逊姿势把她双腿高高架起折叠托举起来进入。', 'D60_nsfw_full_nelson', 'full nelson'],
      ['拔出之后白浊精液从私处缓缓流出滴落在床单上，她事后脱力趴在床上回头喘息。', 'D61_nsfw_aftersex_prone_drip', 'bowlegged pose, cumdrip'],
      ['他从背后贴上来，一手撩起上衣揉胸，另一只手探进裙底腿间指交。', 'D62_nsfw_behind_lift_grope_finger', 'clothes lift'],
      ['她背对着弯腰撅起屁股，双手从身后掰开臀瓣回头挑逗地看着镜头。', 'D63_nsfw_rear_spread_present', 'spread ass, spread pussy'],
      ['第一人称视角里我从背后拉住她双腕往后拉，她站立后入时回眸看着我。', 'D64_nsfw_pov_doggy_pull_wrists', "holding another's wrists"],
      ['两个女孩在床上亲密互动，她捧着她的玉足含住脚趾吮吸，又俯身舔她腋窝。', 'D65_nsfw_yuri_fetish_closeups', 'armpit licking'],
      ['她躲在树干后面捂住嘴不敢出声，背着男友偷情后入，而远处树林里有人背影路过寻找。', 'D66_nsfw_stealth_nearby_third', 'tiny distant background figure'],
      ['她举起手臂把炙热的肉棒夹在腋下摩擦腋交，挑逗地看着镜头。', 'D67_nsfw_armpit_sex', 'armpit sex'],
      ['她坐在身后把双脚伸到前面夹住足交，同时侧头与他舌吻拉丝。', 'D68_nsfw_behind_footjob_kiss', 'two-footed footjob'],
      ['她一边害羞地给他吸乳，一边单手握住肉棒上下套弄哺乳手交。', 'D69_nsfw_nursing_handjob', 'nursing handjob'],
      ['极近大特写下那物横在眼前遮住双眼，她吐着舌头竖起双手中指，胸口满是红掌印。', 'D70_nsfw_closeup_covered_eyes_tongue', 'fisheye lens'],
      ['她跪在地上突然愣住了，眼睛瞪圆，目光死死对准了我裤裆里隆起勃起的巨物。', 'D71_nsfw_shocked_gaze_foreground', 'wavy mouth'],
      ['他跪坐着抓着她的后脑头发仰起头霸道深吻，另一只手托住胸揉捏，她沉醉垂臂迷离。', 'D72_nsfw_kneeling_side_hairgrab_kiss', 'arms resting loosely at sides'],
      ['两个女孩一左一右贴胸挤压给他洗面奶，两对巨乳左右夹住他的头。', 'D73_nsfw_double_paizuri_head_sandwich', 'mutual#symmetrical docking'],
      ['他透过门缝偷看床上反拉双腕的后入，女主突然惊愕抬头与门缝里的我对上视线。', 'D74_nsfw_door_peek_spotted_shock', 'noticing the observer peeking through the doorway crack'],
      ['两女在酒店大床上百合缠绵，她高高架起双腿倒架在肩头俯身舔阴。', 'D75_nsfw_yuri_piledriver_cunnilingus', 'piledriver'],
      ['她双手被手铐举过头顶，他一边扣住脖颈一边挺身交合。', 'D76_nsfw_pov_restrained_choke_sex', "hand on another's neck"],
      ['三个女孩脱光了在床上玩起叠罗汉叠叠乐，层层叠叠趴着一起回眸展示。', 'D77_nsfw_3girls_human_stacking', 'human stacking, girl sandwich'],
      ['两女面对面一左一右对称合口，共同口交一起舔着中央的肉棒还双手比心。', 'D78_nsfw_coop_fellatio_symmetrical', 'cooperative fellatio'],
      ['他拿肉棒轻轻拍打蹭着她害羞偏开的脸颊，脸蛋被顶出微微凹陷。', 'D79_nsfw_cheek_poke_closeup', "penis poking another's cheek"],
      ['拥挤的电车车厢里一群男人将她团团围住上下其手，轮番吸乳揉胸让她动弹不得。', 'D80_nsfw_crowd_surrounded_train', 'train interior, surrounded, faceless male'],
      ['透视视角清晰展现内射中出的瞬间，浓稠精液灌满子宫口溢流出来。', 'D81_nsfw_xray_internal_creampie', 'x-ray, creampie, internal cumshot'],
      ['她全身被 glossy 红丝带缠绕捆绑成礼物绑，凌空吊缚悬吊在半空。', 'D82_nsfw_ribbon_suspension_bondage', 'naked ribbon, red ribbon, bondage, suspension'],
      ['她靠窗单腿站立一字马把另一条腿笔直高举过头顶，单手扶腿展示柔韧度。', 'D83_solo_standing_split_pose', 'standing split, standing on one leg'],
      ['两女并肩紧贴在一起左右夹着共同乳交，一左一右微笑着直视镜头。', 'D84_nsfw_coop_paizuri_pov', 'cooperative paizuri, pov'],
      ['她悄悄钻到办公桌下跪着深喉口交，仰起头从桌下直直望着上方。', 'D85_nsfw_under_table_oral', 'under table, from above'],
      ['健身房瑜伽垫上她穿着运动内衣做鸽子式韧带拉伸，双臂高举微微出汗。', 'D86_solo_yoga_stretch_flexible', 'yoga mat, stretching, pigeon pose'],
      ['阳光下的户外网球场里，他站立托起她一条腿单腿高举进入交合。', 'D87_nsfw_standing_leg_lift_outdoor', 'standing sex, leg lift'],
      ['昏暗房间里红绳将她单腿悬吊高抬，做着绳艺龟甲缚与股绳的侧后入交合。', 'D88_nsfw_shibari_bondage_sex', 'shibari, bondage, red rope'],
      ['床上两人摆出六九式姿势互相口交，她倒趴在他身上嘴对准下身同时被舔。', 'D89_nsfw_sixtynine_clean', 'mutual#69'],
      ['他站立双手托起她的臀部将她悬空抱起，她双腿缠住他的腰做着火车便当交合。', 'D90_nsfw_suspended_congress_side', 'from side, suspended congress'],
      ['清澈泳池里她绕到他身后贴在背上，双手伸进水下绕到前面给他手交撸动。', 'D91_nsfw_partially_underwater_handjob', 'partially underwater shot, caustics'],
      ['床上她仰躺着被他高高抓起双腿折起分开，倒置视角下正面进入传教士交合。', 'D92_nsfw_upside_down_missionary_legs_lift', 'dutch angle, upside-down'],
      ['她仰躺在床上害羞地抱住双腿，他伸手拨开内裤掰开花唇将硬物抵在入口即将插入。', 'D93_nsfw_imminent_penetration_hugging_legs_pov', 'hugging own legs, legs up'],
    ];

    for (const [story, expectedId, expectedSnippet] of cases) {
      const hit = scanDirectorExemplars({ targetStoryText: story, nlOn: true, lockedSize: null });
      expect(hit.matchedIds, expectedId).toContain(expectedId);
      expect(hit.text, expectedId).toContain(expectedSnippet);
    }

    // 全库 87 套严禁出现残影违禁词与易诱发上游软回避的高危校园+成人/窒息/暴力红线词
    const forbiddenFx = /\b(?:motion lines|speed lines|impact lines|motion blur|afterimage|dynamic angle)\b/i;
    const forbiddenRisk = /\b(?:school restroom|uniform skirt|strangled|struggling for breath|shackles|chained|arms pinned|slap marks|blank unfocused|limp hanging arms)\b/i;
    for (const ex of DIRECTOR_EXEMPLARS) {
      const payload = [ex.baseTag, ex.baseNl, ...ex.chars].join(' ');
      expect(forbiddenFx.test(payload), ex.id).toBe(false);
      expect(forbiddenRisk.test(payload), `${ex.id} risk`).toBe(false);
      if (Number(ex.id.slice(1, 3)) >= 60) {
        expect(ex.priority, `${ex.id} priority`).toBeLessThanOrEqual(10);
      }
    }

    // D81 仅在明确描写透视/断面视角时触发，不误触普通文本中的精液/子宫共现
    const ordinaryTalk = scanDirectorExemplars({
      targetStoryText: '她红着脸小声聊起生理知识，提到精液进入子宫会让身体发热。',
      nlOn: true,
      lockedSize: null,
    });
    expect(ordinaryTalk.matchedIds).not.toContain('D81_nsfw_xray_internal_creampie');

    // 新增原生交互词均应被 protocol.ts 完整放行不被误删
    for (const tag of [
      'source#two-footed footjob',
      'target#two-footed footjob',
      'source#leg lock',
      'target#leg lock',
      'source#behind another',
      'target#behind another',
      "source#hand on another's shoulder",
      'mutual#symmetrical docking',
      'mutual#french kiss',
    ]) {
      expect(normalizeInteractionTag(tag), tag).toBe(tag);
    }

    // D74 门缝撞破现场必须保留惊恐直视镜头（stripViewerGaze === false）
    const d74 = DIRECTOR_EXEMPLARS.find(ex => ex.id === 'D74_nsfw_door_peek_spotted_shock')!;
    const observerCheck = analyzeNonInteractiveObserver({
      baseTags: d74.baseTag.split(',').map(s => s.trim()),
      baseNl: d74.baseNl,
      chars: [
        { tags: ['girl', 'kneeling on bed', 'wide shocked eyes', 'looking straight at viewer'] },
        { tags: ['boy', 'head out of frame', 'faceless male'] },
      ],
      hasPartialObserver: false,
    });
    expect(observerCheck.stripViewerGaze).toBe(false);
  });
});
