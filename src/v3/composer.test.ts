import { lintAndFixFrame } from '@/autoTag/protocol';
import { describe, expect, it } from 'vitest';
import { finalizeTranslatedCast, projectTranslatedCast, composeFrameFromSnapshot, deriveRenderHair, isSelfHairChange, promoteActionAnchors } from './composer';
import { buildV3SegmentedStory } from './segmenter';
import { mergeWardrobe } from './storyStore';
import type { ShotCharacterSnapshot, ShotSnapshot, SingleVisualShot } from './types';

const outfit = mergeWardrobe(undefined, {
  outer: 'grey coat', dress: 'silk dress', top: 'white shirt', bottom: 'blue jeans',
  legwear: 'black socks', footwear: 'red boots', innerwear: 'silk undershirt', accessory: 'silver necklace',
  state: ['sweating, bruised', '湿透', 'wet clothes'],
}, 1);
const girl: ShotCharacterSnapshot = {
  id: 'C01', canonical: '小青', gender: 'girl', wardrobe: outfit,
  body: { hair: 'sky blue hair, long hair', eyes: 'gold eyes', body: 'tall', extra: 'glasses', source: 'explicit' },
};
const boy: ShotCharacterSnapshot = {
  id: 'C02', canonical: '阿林', gender: 'boy',
  body: { hair: 'black hair, short hair', eyes: 'brown eyes', body: 'muscular', extra: '', source: 'explicit' },
  wardrobe: mergeWardrobe(undefined, { top: 'green shirt', bottom: 'black pants', footwear: 'white shoes' }, 1),
};
const snapshot: ShotSnapshot = {
  shotId: 's', eventId: 'e', pos: 'P3.2', timeline: 'present', worldId: 'W1', worldEra: 'modern',
  location: '', lighting: '', action: '', evidence: '', camera: 'third_person', shotSize: 'upper body',
  size: 'portrait', characters: [girl],
};
const options = {
  nlOn: true, lockedSize: null, resolveRef: (ref: string) => ref === 'C77' ? 'C01' : ref,
  segmented: buildV3SegmentedStory([{ id: 'P3', sourceLine: 9, text: '她回头。窗外下着雨。' }]),
};
const actor = (ref: string, ...motion: string[]) => ({ ref, motion, nl: 'Action ' + ref });
function compose(shot: Partial<ShotSnapshot> = {}, visual: Partial<SingleVisualShot> = {},
  opts: Partial<Parameters<typeof composeFrameFromSnapshot>[2]> = {}) {
  return composeFrameFromSnapshot({ ...snapshot, ...shot },
    { shotId: 's', scene: ['rain'], actors: [], ...visual }, { ...options, ...opts });
}

describe('v3.5.5 单棒逐镜投影', () => {
  it('旧扎发长度只进入头发原子块，渲染输入保持原样', () => {
    const person = { ...girl, body: Object.freeze({ ...girl.body!, hair: 'jet black hair, neat low hair bun, sleek updo' }) };
    const visual = { actors: [actor('C01', 'holding cup')] };
    const frame = compose({ characters: [person] }, visual, { renderHairAnchors: true });
    expect(frame.characters[0].tag).toContain('jet black hair, neat low hair bun, sleek updo, medium hair, gold eyes');
    expect(person.body.hair).toBe('jet black hair, neat low hair bun, sleek updo');
    expect(deriveRenderHair('high ponytail, very long hair', ['short choppy bangs']).tags).toEqual(['high ponytail', 'very long hair']);
  });

  it('操作他人发型、风吹和发饰不清除本人马尾，真正散发保留长度', () => {
    const touches = ["holding another's hair", "grabbing another's twintails", 'pulling her ponytail',
      "touching another's braid", 'source#hair pulling', 'windblown hair', 'flowing hair', 'hairpin'];
    const person = { ...girl, body: { ...girl.body!, hair: 'black hair, high ponytail' } };
    for (const change of touches) {
      expect(isSelfHairChange(change)).toBe(false);
      expect(compose({ characters: [person] }, { actors: [actor('C01', change)] }, { renderHairAnchors: true })
        .characters[0].tag).toContain('black hair, high ponytail, long hair');
    }
    expect(deriveRenderHair(person.body.hair, ['hair down']).tags).toEqual(['black hair', 'long hair']);
    expect(isSelfHairChange('hair down')).toBe(true);
  });

  it('精确足部证据早于衣物裁剪并同步最终景别和锁定画幅', () => {
    const segmented = buildV3SegmentedStory([{ id: 'P3', sourceLine: 9, text: '她弯腰系上鞋带。她随后站直。' }]);
    const diagnostics: unknown[] = [];
    const opts = { segmented, lockedSize: 'landscape' as const, onDiagnostic: (value: unknown) => diagnostics.push(value) };
    const first = compose({ pos: 'P3.1' }, {}, opts);
    expect(first.tag).toContain('full body');
    expect(first.size).toBe('landscape');
    expect(first.characters[0].tag).toContain('red boots');
    expect(first.characters[0].tag).toContain('bending forward');
    expect(compose({ pos: 'P3.2' }, {}, opts).characters[0].tag).not.toContain('red boots');
    expect(diagnostics[0]).toMatchObject({ framing: 'full body', originalFraming: 'upper body', finalFraming: 'full body' });
  });

  it('单人背影清掉固定和复述眼部，搭档及眼镜继续可见', () => {
    const frame = compose({ characters: [girl, boy] }, { actors: [
      { ref: 'C01', motion: ['back turned', 'round pupils', 'looking at viewer', 'hazel eyes'], nl: 'She has gold eyes.' },
      actor('C02', 'front view'),
    ] });
    expect(frame.characters[0].tag).toContain('glasses');
    expect(frame.characters[0].tag).not.toMatch(/gold eyes|hazel eyes|pupils|looking at viewer/);
    expect(frame.characters[0].nl).toBe('');
    expect(frame.characters[1].tag).toContain('brown eyes');
  });

  it('衣物投影验证远侧归属，镜内名字与动作仍跟随角色绑定', () => {
    const first = { ...girl, canonical: '许言雨', wardrobe: boy.wardrobe };
    const second = { ...girl, id: 'C08', canonical: '林清' };
    const frame = compose({ characters: [first, second], shotSize: 'full body' }, {
      scene: ['coat', 'coat rack'], nl: 'Xu-Yanyu reaches toward Lin Qing.',
      actors: [actor('C08', 'on left'), actor('C01', 'on right', 'hands on coat')],
    });
    expect(frame.tag.split(', ')).not.toContain('coat');
    expect(frame.tag).toContain('coat rack');
    expect(frame.nl).toBe('The girl on the right reaches toward the girl on the left.');
    expect(frame.characters.map(ch => ch.name)).toEqual(['林清', '许言雨']);
    expect(frame.characters[1].tag).toContain("hands on another's coat");
  });
});

describe('本地组装 Base、锚点及画幅', () => {
  it.each([
    [[girl], '1girl, solo'], [[boy], '1boy, solo'], [[girl, boy], '1girl, 1boy, hetero, girl focus'],
    [[girl, girl], '2girls'], [[girl, boy, girl], '2girls, 1boy'], [[girl, girl, girl], '3girls'],
    [[boy, boy], '2boys'],
  ] as const)('按可见角色补齐人数 %#', (characters, expected) => {
    expect(compose({ characters: [...characters] }).tag).toBe(expected + ', upper body, rain');
  });

  it('保留已有景别并补全单人标签，清除第三人称 POV、中文与重复项，应用最终清洗', () => {
    const image = compose({}, {
      scene: ['1girl, close-up', 'pov', 'POV hands', 'pov_crotch', '走廊', 'rain', 'RAIN', 'side view'],
      nl: 'She turns.', negative: ['blur', 'blur', '中文', 'text'],
    });
    expect(image).toMatchObject({
      position: 'P3', sourceLine: 9, tag: '1girl, solo, close-up, rain, from side', nl: 'She turns.',
      negative: 'blur, text', size: 'portrait',
    });
  });

  it('关闭 NL 同时清掉角色和 Base，锁定画幅优先于 lint 改向', () => {
    const visual = { scene: ['piggyback'], nl: 'A ride.', actors: [actor('C01', 'smiling')] };
    const shot = { characters: [girl, boy], size: 'landscape' as const };
    expect(compose(shot, visual).size).toBe('portrait');
    const image = compose(shot, visual, { lockedSize: 'landscape', nlOn: false });
    expect(image.size).toBe('landscape');
    expect([image.nl, ...image.characters.map(c => c.nl)]).toEqual(['', '', '']);
  });
});

describe('清洗后全局动作锚点', () => {
  const promote = (base: string, ...tags: string[]) => promoteActionAnchors(base, tags.map(tag => ({ tag })));

  it('单人景别之后、环境之前最多两项，已有加权词不重复且幂等', () => {
    const base = '1girl, solo, forest, full body, sunset, 1.2::running::';
    const motion = 'girl, running, holding_sword, crying';
    const result = promote(base, motion);
    expect(result).toBe('1girl, solo, full body, 1.2::running::, crying, forest, sunset');
    expect(promote(result, motion)).toBe(result);
    expect(compose({ shotSize: 'full body' }, { actors: [actor('C01', 'kneeling', 'holding sword')] }).tag)
      .toBe('1girl, solo, full body, kneeling, holding sword, rain');
  });

  it('景别、观察者、冲突姿势与局部手势不得触发错误全局姿态', () => {
    expect(promote('1girl, portrait', 'running, holding sword, crying')).toBe('1girl, portrait, crying');
    expect(promote('1girl, upper body', 'kneeling')).toBe('1girl, upper body');
    expect(promote('1girl, sitting', 'running')).toBe('1girl, sitting');
    expect(promote('1girl', 'standing, kneeling')).toBe('1girl');
    expect(promote('1girl', 'head out of frame, running')).toBe('1girl');
    expect(promote('2girls, pov', 'source#hug', 'target#hug')).toBe('2girls, pov');
    expect(promote('2girls', 'source#grabbing wrist, source#hand on shoulder', 'target#grabbing wrist, target#hand on shoulder')).toBe('2girls');
  });

  it('双人同词干配对或双方 mutual 才晋升，单边或同一角色自配不晋升', () => {
    expect(promote('2girls, indoors', 'source#holding hands', 'target#hands held')).toBe('2girls, holding hands, indoors');
    expect(promote('2girls', 'mutual#sword fighting', 'mutual#sword_fighting')).toBe('2girls, sword fighting');
    expect(promote('2girls', 'source#hug, target#hug', 'smiling')).toBe('2girls');
    expect(promote('2girls', 'mutual#hug', 'target#hug')).toBe('2girls');
    expect(promote('2girls', 'source#hug', 'target#piggyback')).toBe('2girls');
    expect(promote('2girls', 'hug', 'hug')).toBe('2girls');
  });

  it('三人必须明确共享，不能从两人小组外推', () => {
    expect(promote('3girls, full body', 'running', 'running', 'running, jumping')).toBe('3girls, full body, running');
    expect(promote('3girls', 'running', 'running', 'smiling')).toBe('3girls');
    expect(promote('3girls', 'source#hug', 'target#hug', 'smiling')).toBe('3girls');
  });

  it('只从 lint 后的角色块晋升动作，具体双手覆盖后不复活 hug', () => {
    const frame = (details: string[]) => compose({ characters: [girl, boy] }, {
      scene: ['rain'], actors: [actor('C01', 'source#hug', ...details), actor('C02', 'target#hug')],
    });
    expect(frame([]).tag).toContain('upper body, hug, rain');
    expect(frame(['both hands holding bag']).tag).not.toContain('hug');
  });

  it('长描述提前主动作并记录预算，不修改固定外貌与当前衣橱', () => {
    const person = {
      ...girl, body: { ...girl.body!, body: 'young woman, fair skin, refined delicate oval face, slender figure, long legs, balanced proportions, defined cheekbones',
        extra: 'round gold glasses, pearl earrings, silk hair ribbon, silver watch, tiny flower hairpin' },
      wardrobe: { ...outfit, accessory: 'silver bracelet, white hair ornament, bright blue bow tie, woven straw beach bag, yellow gloves, embroidered winter scarf, silver wristwatch, brass pocket compass' },
    };
    const before = structuredClone(person);
    const frame = compose({ shotSize: 'full body', characters: [person] }, {
      actors: [actor('C01', 'smiling', 'running', 'holding sword')],
    }, { onDiagnostic: d => {
      const diag = d.actors[0];
      expect(diag.captionWordsBefore).toBeGreaterThan(55);
      expect(diag.captionWordsAfter).toBeLessThanOrEqual(60);
      expect(diag.motionFirstWord).toBeLessThanOrEqual(20);
      expect(diag.budgetTrimmed?.length).toBeGreaterThan(0);
      expect(diag.budgetOverflow).toBe(false);
      expect(diag.finalClothingTags).toContain('grey coat');
    } });
    expect(frame.characters[0].tag).toContain('gold eyes, running, holding sword, grey coat');
    expect(person).toEqual(before);
  });
});

describe('W9 只按本帧场景和本人动作投影衣橱', () => {
  const daily = mergeWardrobe(undefined, { top: 'black t-shirt', bottom: 'dark gray trousers' }, 134);
  const empty = mergeWardrobe(daily, { mode: 'undress_all' }, 135);
  const project = (state: string[], scene: string, ...motion: string[]) => compose({
    shotSize: 'full body', characters: [{ ...boy, body: null, wardrobe: { ...daily, state } }],
  }, { scene: [scene], actors: [actor('C02', ...motion)] }).characters[0].tag;

  it('W9-1 完整衣槽仍清理旧露出状态，保留污损且不再露出内衣', () => {
    const state = [
      'lowered trousers, exposed penis, muddy', 'torn crotch black pantyhose', 'semen-stained black pantyhose feet',
      '1.2::PANTS_DOWN::', 'cum on shirt', 'cumstained', 'exposed breasts', 'erection', 'unzipped jeans', 'open fly',
      'dusty, bruised, torn shirt',
    ];
    const wardrobe = { ...daily, innerwear: 'black briefs', state };
    const characters = [{ ...boy, body: null, wardrobe }, girl];
    const before = structuredClone(wardrobe);
    for (const place of ['mountain trail', 'living room']) {
      const actors = [actor('C02', 'walking'), actor('C01', 'undressing')];
      const frame = compose({ shotSize: 'full body', characters }, { scene: [place], actors });
      expect(frame.characters[0].tag).toBe('boy, black t-shirt, dark gray trousers, muddy, dusty, bruised, torn shirt, walking');
    }
    expect(wardrobe).toEqual(before);
  });

  it('W9-1 本人明确露出或脱衣、私密及未知场景仍保留状态', () => {
    const state = ['lowered trousers', 'torn crotch black pantyhose'];
    for (const cue of ['open fly', 'nude', 'bottomless', 'bare chest', 'unbuttoning shirt']) {
      expect(project(state, 'hallway', cue), cue).toContain(state.join(', '));
    }
    for (const place of ['hallway, bedroom', 'sofa, nsfw', 'mist']) {
      expect(project(state, place), place).toContain(state.join(', '));
    }
    expect(compose({ characters: [{ ...boy, wardrobe: { ...empty, state } }] },
      { scene: ['forest'] }).characters[0].tag).not.toMatch(/lowered|torn crotch/);
  });

  it('W9-2 绕过存档清洗的旧快照也只输出可见的妊娠特征', () => {
    const visible = 'pregnant belly, visibly pregnant, heavily pregnant, large pregnant belly, baby bump';
    const state = ['1.2::PREGNANT::, early pregnancy, possibly_pregnant, ' + visible];
    const characters = [{ ...girl, body: null, wardrobe: { ...daily, state } }];
    expect(compose({ characters }).characters[0].tag).toBe('girl, black t-shirt, ' + visible);
  });

  it.each(['unfinished building', 'unfinished steel-frame high-rise apartment', 'unfinished bare room', 'unfinished floor',
    'unfinished high-rise', 'concrete apartment', 'concrete room', 'concrete building', 'concrete floor', 'concrete wall',
    'construction_site', 'abandoned building', 'warehouse', 'factory', 'basement', 'garage', 'parking garage',
    'rooftop edge', 'building edge', 'exterior red-brick wall'])('W9-3 %s 空衣槽和睡衣都恢复常服', place => {
    const rescuer = { ...girl, body: null, wardrobe: { ...empty, top: 'oversized pajama shirt' } };
    const characters = [{ ...boy, body: null, wardrobe: empty }, rescuer];
    const frame = compose({ characters }, { scene: [place], actors: [actor('C01', 'kicking steel door')] });
    expect(frame.characters.map(c => c.tag)).toEqual(['boy, black t-shirt', 'girl, black t-shirt, kicking steel door']);
  });

  it('W9-4 自由动作只清理本人的旧束缚，不影响同帧其他人或明确束缚的动作', () => {
    const restraints = 'bound wrists, bound ankles, tied back to back, bound with rope, handcuffed, wrists tied, arms tied, tied up';
    const state = [restraints, '1.2::TIED_BACK-TO-BACK::, bruised'];
    const wardrobe = { ...daily, state };
    const characters = [{ ...boy, wardrobe }, { ...girl, wardrobe }];
    const frame = compose({ characters, shotSize: 'full body' }, { actors: [actor('C02', 'hugging girl tightly')] });
    expect(frame.characters[0].tag).toContain('dark gray trousers, bruised, hugging girl tightly');
    expect(frame.characters[1].tag).toContain(restraints);
    for (const cue of ['both hands clutching his chest', 'right hand shoving', 'holding hands', 'dangling', 'reaching out',
      'both arms wrapped around another', 'running', 'opening door', '1.2::STANDING_UP::']) {
      expect(project(state, 'warehouse', cue), cue).toBe('boy, black t-shirt, dark gray trousers, bruised, ' + cue);
    }
    for (const cue of ['bound wrists', 'arms bound behind back', 'hands tied', 'sawing rope', 'wearing handcuffs']) {
      expect(project(state, 'warehouse', 'walking', cue), cue).toContain(restraints);
    }
    expect(project(state, 'warehouse', 'standing')).toContain(restraints);
  });

  it('W9-5 同帧另一人明示裸身或主衣槽全空才给缺档者补常服，并按景别裁切', () => {
    const visitor = { ...boy, body: null, wardrobe: null };
    const guest = { ...girl, body: null, wardrobe: null };
    for (const cue of ['nude', 'bare', 'topless', 'shirtless']) {
      const frame = compose({ characters: [guest, visitor], shotSize: 'full body' },
        { scene: ['entryway'], actors: [actor('C01', cue), actor('C02', 'walking in')] });
      expect(frame.characters[0].tag).not.toContain('casual');
      expect(frame.characters[1].tag).toBe('boy, casual shirt, dark trousers, walking in');
    }
    for (const wardrobe of [empty, { ...daily, state: ['hair down, 1.2::SHIRTLESS::'] }]) {
      const characters = [guest, { ...boy, wardrobe }];
      expect(compose({ characters, shotSize: 'full body' }, { scene: ['hallway'] }).characters[0].tag)
        .toBe('girl, casual top, dark skirt');
      expect(compose({ characters }, { scene: ['hallway'] }).characters[0].tag).toBe('girl, casual top');
    }
    expect(guest.wardrobe).toBeNull();
    expect(visitor.wardrobe).toBeNull();
  });

  it('W9-5 不干涉警局常规推断、本人穿脱衣物、私密场景或画外观察者', () => {
    const chief = { ...boy, body: null, wardrobe: null };
    const scene = ['police station office'];
    for (const partner of [girl, { ...girl, wardrobe: null }]) {
      expect(compose({ characters: [chief, partner] }, { scene, actors: [actor('C01', 'bare feet')] })
        .characters[0].tag).toBe('boy');
    }
    const characters = [chief, { ...girl, wardrobe: empty }];
    for (const cue of ['blue police uniform', 'wearing a suit', 'pajamas', 'shirtless', 'bare chest', 'taking off jacket', 'undressing']) {
      expect(compose({ characters }, { scene, actors: [actor('C02', cue)] }).characters[0].tag, cue).toBe('boy, ' + cue);
    }
    for (const place of ['bedroom, sofa', 'office, nsfw', 'indoors']) {
      expect(compose({ characters }, { scene: [place] }).characters[0].tag).toBe('boy');
    }
    const pov = [{ ...girl, body: null, wardrobe: null }, { ...boy, wardrobe: empty }];
    expect(compose({ characters: pov, camera: 'pov' }, { scene }).characters.map(c => c.tag)).toEqual(['girl']);
  });
});

describe('W8-1/2 场景和穿衣状态只修正本帧衣橱', () => {
  const empty = mergeWardrobe(boy.wardrobe!, { mode: 'undress_all' }, 2);
  const dressed = 'boy, green shirt, black pants, white shoes';
  const project = (wardrobe: typeof empty, scene: string, ...motion: string[]) => compose({
    characters: [{ ...boy, body: null, wardrobe }], shotSize: 'full body',
  }, { scene: [scene], actors: [actor('C02', ...motion)] }).characters[0].tag;

  it.each(['rooftop', 'interrogation room', 'service_counter', 'stairwell', 'bleachers', 'waiting room', 'balcony', 'porch'])(
    'W8-1 %s 按公共场景处理，优先于同帧的沙发', place => {
      expect(project(empty, place)).toBe(dressed);
      expect(project({ ...empty, top: 'silk pajamas' }, place + ', sofa')).toBe(dressed);
      expect(project(empty, place + ', bedroom')).toBe('boy, nude');
    },
  );
  it.each(['living room', 'dining room', 'kitchen', 'study', 'foyer', 'entryway', 'sofa', 'couch', 'coffee table', 'dining_table'])(
    'W8-1 %s 恢复空槽、内衣或泳装，允许在家穿睡衣', place => {
      for (const item of [{}, { innerwear: 'boxers' }, { bottom: 'swim trunks' }, { dress: 'swimsuit' }]) {
        expect(project({ ...empty, ...item }, place)).toBe(dressed);
      }
      expect(project({ ...empty, top: 'silk pajamas' }, place)).toBe('boy, silk pajamas');
      expect(project({ ...empty, outer: 'bathrobe' }, place)).toBe('boy, bathrobe');
    },
  );
  it('W8-1 角色动作也能定位，旧半脱状态按本人清理，不写回旧档', () => {
    const wardrobe = { ...empty, lastClothed: undefined, state: ['half-undressed jacket, hair down'] };
    const characters = [{ ...girl, body: null, wardrobe }, { ...boy, body: null, wardrobe }];
    const actors = [actor('C02', 'sitting on sofa', 'undressing')];
    const frame = compose({ characters, shotSize: 'full body' }, { actors });
    expect(frame.characters.map(ch => ch.tag)).toEqual([
      'girl, casual top, dark skirt, hair down', 'boy, nude, half-undressed jacket, hair down, sitting on sofa, undressing',
    ]);
    expect(project({ ...wardrobe, top: 'blue shirt' }, 'foyer')).toBe('boy, blue shirt, hair down');
    expect(wardrobe.state).toEqual(['half-undressed jacket, hair down']);
  });
  it('W8-1 私密场景、水边、洞穴、明确露肤或脱衣时不恢复', () => {
    for (const cue of ['bedroom', 'bathroom', 'bed', 'sex', 'nsfw', 'pool', 'cave', 'shirtless', 'nude', 'undressing']) {
      expect(project(empty, 'sofa, ' + cue), cue).toBe('boy, nude');
    }
    for (const cue of ['bottomless', 'bare chest', 'briefs', 'underwear', 'undressing', 'taking off shirt', 'swim trunks']) {
      expect(project(empty, 'kitchen', cue), cue).not.toContain('green shirt');
    }
    expect(project(empty, 'sofa', 'lying on bed')).toBe('boy, nude, lying on bed');
  });
  it('W8-1 旧档把睡衣记在内衣槽或残留衣物状态时仍尊重本帧穿着', () => {
    expect(project({ ...empty, innerwear: 'blue pajamas' }, 'kitchen')).toBe('boy, blue pajamas');
    const stale = { ...empty, state: ['wrinkled shirt'] };
    expect(project(stale, 'living room', 'bottomless')).not.toContain('green shirt');
    expect(project(stale, 'living room', 'briefs')).not.toContain('green shirt');
  });
  it.each(['unzipped pants', 'unzipped trousers', 'unzipped jeans', 'unzipped shorts', 'unzipped slacks', 'unzipped fly',
    'open fly', 'unbuttoned shirt', 'disheveled blouse', 'rumpled jacket', 'wrinkled coat', 'torn uniform', 'tattered dress',
    'stained skirt', 'wet pants', 'muddy trousers', 'dusty sweater', 'wet top', 'unbuttoned collar', 'loosened collar',
    'loosened tie', '1.2::LOOSENED_NECKTIE::'])('W8-2 %s 恢复常服且保留状态原词', tag => {
    const wardrobe = { ...empty, state: ['nude, ' + tag] };
    expect(project(wardrobe, 'mist')).toBe(dressed + ', ' + tag);
    expect(project(wardrobe, 'mist', 'shirtless')).not.toContain('green shirt');
    expect(wardrobe.state).toEqual(['nude, ' + tag]);
  });
  it('W8-2 非衣物、未指定衣物或衣槽已有外衣时不替换', () => {
    for (const tag of ['wet hair', 'torn paper', 'unzipped bag', 'dirty collar', 'loosened grip', 'unbuttoned']) {
      expect(project({ ...empty, state: [tag] }, 'mist')).toBe('boy, nude, ' + tag);
    }
    expect(project({ ...empty, top: 'blue shirt', state: ['unbuttoned shirt'] }, 'mist')).toBe('boy, blue shirt, unbuttoned shirt');
  });
});

describe('W8-3 POV 画外描述不算入镜', () => {
  const wardrobe = mergeWardrobe(undefined, { mode: 'undress_all' }, 1);
  const pov = { camera: 'pov' as const, characters: [girl, { ...boy, wardrobe }] };
  const project = (motion: string, nl = '') => compose(pov, {
    scene: ['pov hands'], actors: [{ ref: 'C02', motion: ['head out of frame', motion], nl }],
  });
  it.each(['pov hands out of frame', 'knees resting out of frame', '1.2::ARMS_IMPLIED::', 'lower edge implied',
    'source#holding hands out of frame'])('%s 不保留空壳观察者或双手', motion => {
    expect(project(motion).tag).toBe('1girl, solo, pov, upper body');
    expect(project(motion).characters).toHaveLength(1);
  });
  it.each(['His POV hands out of frame.', 'Hands are out of frame.', 'Knees resting out of frame.',
    'Only his arms are implied.', 'Implied hands at the lower edge.'])('NL 的 %s 不能单独保留观察者', nl => {
    expect(project('', nl).characters).toHaveLength(1);
  });
  it.each(['shoulder', 'shoulders'])('仅 %s 入镜时补躯干覆盖，不因画外手臂补袖子或双手', part => {
    const visible = part + ' visible at bottom edge';
    const frame = project(visible + ', pov hands out of frame', 'His hands are implied.');
    expect(frame.tag).not.toContain('pov hands');
    expect(frame.characters[1].tag).toBe('boy, head out of frame, ' + visible + ', nude');
  });
  it('混合描述仍按可见手数和部位投影，保留原 NL 和非观察者动作', () => {
    const nl = 'Both hands out of frame, but his right hand is visible.';
    const frame = project('knees resting out of frame', nl);
    expect(frame.characters[1]).toMatchObject({ tag: 'boy, head out of frame, bare arms', nl });
    expect(frame.tag).not.toContain('pov hands');
    expect(project('pov hands, lower edge implied').tag).toContain('pov hands');
    expect(project('', 'His hands are out of frame and his shoulders are visible.').characters[1].tag)
      .toBe('boy, head out of frame, nude');
    expect(project('', 'His arms and hands are out of frame.').characters).toHaveLength(1);
    expect(compose({}, { actors: [actor('C01', 'hands out of frame')] }).characters[0].tag).toContain('hands out of frame');
  });
});

describe('W7-2/3 旧外貌与本帧双眼可见性', () => {
  it('直接投影旧快照也剔除同貌、亲属和临时伤痕，保留复合发型', () => {
    const body = { ...girl.body!, body: 'identical twin sister, tall, soot smudges on face, twin braids',
      extra: 'subtle resemblance to Liu Yifei, freckles, resembles Wu Yifan, twintails, minor scrapes on arms' };
    const { tag } = compose({ characters: [{ ...girl, body, wardrobe: null }] }).characters[0];
    expect(tag).toBe('girl, sky blue hair, long hair, gold eyes, tall, twin braids, freckles, twintails');
    expect(body.body).toContain('identical twin sister');
  });
  it.each(['gauze wrapped over eyes', 'blindfolded', '1.3::BANDAGES_OVER_BOTH_EYES::', 'eyes bandaged'])(
    'F89 %s 来自动作或衣橱时均跳过整段眼部档案', cover => {
      const body = { ...girl.body!, eyes: 'dark eyes, sparkling pupils' };
      for (const inState of [true, false]) {
        const wardrobe = { ...outfit, state: inState ? [cover] : [] };
        const actors = [actor('C01', inState ? '' : cover, 'looking at viewer', 'head tilted')];
        const { tag } = compose({ characters: [{ ...girl, body, wardrobe }] }, { actors }).characters[0];
        expect(tag).toContain(cover);
        expect(tag).toContain('head tilted');
        expect(tag).not.toMatch(/dark eyes|sparkling pupils|looking at/);
      }
    },
  );
  it('单眼包扎仍投影另一只眼的颜色和视线', () => {
    const { tag } = compose({}, { actors: [actor('C01', 'bandage over left eye', 'looking to the side')] }).characters[0];
    expect(tag).toContain('gold eyes');
    expect(tag).toContain('looking to the side');
  });
});

describe('W7-5/6 当前镜头与衣橱的冲突', () => {
  it('F93_3 楼末已脱衣，过渡帧仍穿着完整内衣', () => {
    const wardrobe = mergeWardrobe(undefined, { mode: 'undress_all' }, 93);
    const actors = [actor('C01', 'dress slipping off shoulders', 'white lace bra exposed')];
    const image = compose({ characters: [{ ...girl, wardrobe }] }, { actors });
    expect(image.characters[0].tag).toContain('bare shoulders, dress slipping off shoulders, white lace bra exposed');
    expect(image.characters[0].tag).not.toMatch(/nude|nipples|topless/);
  });
  it.each(['unconscious', 'sleeping', 'asleep', 'passed out', '1.2::FAINTED::'])(
    'F94_6 清醒动作只覆盖本人的旧 %s，保留本帧明确的睡眠状态', stale => {
      const wardrobe = { ...outfit, state: [stale + ', hair down'] };
      const characters = [{ ...girl, wardrobe }, { ...boy, wardrobe }];
      const project = (...motion: string[]) => compose({ characters }, { actors: [actor('C01', ...motion)] }).characters;
      const [awake, other] = project('sitting on bed', 'guarded expression', 'looking to the side');
      expect(awake.tag).not.toContain(stale);
      expect(awake.tag).toContain('hair down');
      expect(other.tag).toContain(stale);
      expect(project('sitting', 'asleep')[0].tag).toContain(stale);
      expect(project('lying down')[0].tag).toContain(stale);
      expect(wardrobe.state).toEqual([stale + ', hair down']);
    },
  );
  it.each(['standing', 'speaking', 'glaring', 'wide eyes', 'looking at C02', 'smiling', 'clutching blanket to chest',
    'pointing', '1.2::WAVING::'])('%s 单独出现即可推翻旧昏迷状态', motion => {
    const characters = [{ ...girl, wardrobe: { ...outfit, state: ['unconscious'] } }];
    expect(compose({ characters }, { actors: [actor('C01', motion)] }).characters[0].tag).not.toContain('unconscious');
  });
  it.each([true, false])('F95 公共场景滤除半脱状态，既有常服 %s', clothed => {
    const state = ['half-undressed jacket, hair down', 'half_undressed'];
    const wardrobe = { ...(clothed ? outfit : mergeWardrobe(undefined, { mode: 'undress_all' }, 95)), state };
    const frame = (place: string, motion: string) => compose({ characters: [{ ...girl, wardrobe }] },
      { scene: [place], actors: [actor('C01', motion)] }).characters[0].tag;
    const street = frame('campus', 'walking');
    expect(street).not.toMatch(/half[-_ ]undressed/);
    expect(street).toContain('hair down');
    expect(frame('campus', 'undressing')).toContain('half-undressed jacket');
    expect(frame('bedroom', 'sitting')).toContain('half-undressed jacket');
    expect(wardrobe.state).toEqual(state);
  });
});

describe('W7-7 F96 动作和叙述按本帧站位指认人物', () => {
  const left = { ...girl, id: 'C04' }, center = { ...girl, id: 'C20', canonical: '林女士' };
  const right = { ...boy, id: 'C03' };
  const characters = [right, center, left];
  it('由原始站位解析多处引用和重映射 ID，排序后手部动作仍指向左侧', () => {
    const actors = [
      { ...actor('C20', 'sitting in center', 'leaning toward C04', "one hand gently patting C04's hand", 'looking at C03'),
        nl: 'She leans toward C04 and pats C77’s hand. C03 watches.' },
      actor('C77', '1.2::ON_LEFT::', 'speaking with C20'), actor('C03', 'seated on the right', 'patting_C77'),
    ];
    const result = compose({ characters }, { actors, nl: 'C20 sits with C04 and C03. Rain falls.' },
      { resolveRef: ref => ref === 'C77' ? 'C04' : ref });
    expect(result.characters.map(c => c.name)).toEqual([left.canonical, center.canonical, right.canonical]);
    expect(result.characters[0].tag).toContain('speaking with girl in center');
    expect(result.characters[1].tag).toContain("leaning toward girl on left, one hand gently patting girl on left's hand, looking at boy on right");
    expect(result.characters[1].nl).toBe("She leans toward girl on left and pats girl on left's hand. boy on right watches.");
    expect(result.characters[2].tag).toContain('patting girl on left');
    expect(result.nl).toBe('girl in center sits with girl on left and boy on right. Rain falls.');
    expect(JSON.stringify(result)).not.toMatch(/\bC\d+/);
  });
  it('双人镜替换任意介词和两种所有格，整条 ID 与未解析世界引用仍丢弃', () => {
    const actors = [{ ...actor('C01', "chest pressed against C02's back", 'both arms wrapped around C02’s waist',
      'looking down at C02', 'laughing with C02', 'C02', '1.2::C02::', 'standing with C02 in W2'),
      nl: 'She rests against C02. C02. In W2.' }];
    const result = compose({ characters: [girl, boy] }, { actors, nl: "She touches C02's sleeve." });
    expect(result.characters[0].tag).toContain("chest pressed against another's back, both arms wrapped around another's waist, looking down at another, laughing with another");
    expect(result.characters[0].tag.split(', ')).not.toContain('another');
    expect(result.characters[0].tag).not.toMatch(/standing|C02|W2/);
    expect(result.characters[0].nl).toBe('She rests against another.');
    expect(result.nl).toBe("She touches another's sleeve.");
  });
  it('本楼重映射与旧 ID 都在场时，动作和角色绑定使用同一个解析结果', () => {
    const actors = [actor('C03', 'on left'), actor(right.canonical, 'on right'), actor('C20', 'in center', 'looking at C03')];
    const result = compose({ characters }, { actors, nl: 'She waves at C03.' },
      { resolveRef: ref => ref === 'C03' ? 'C04' : ref });
    expect(result.characters[0].name).toBe(left.canonical);
    expect(result.characters[1].tag).toContain('looking at girl on left');
    expect(result.nl).toBe('She waves at girl on left.');
  });
  it('未知、重复站位或性别不明时不伪造方向', () => {
    const actors = [actor('C04', 'on left'), actor('C03', 'on left'),
      actor('C20', 'looking at C03', 'touching C04’s hand', 'with C99', 'talking to C20')];
    const result = compose({ characters }, { actors });
    expect(result.characters[1].tag).toContain("looking at another, touching another's hand, with another, talking to another");
    const unknown = compose({ characters: [right, center, { ...left, gender: 'other' }] },
      { actors: [actor('C04', 'on left'), actor('C20', 'reaching toward C04')] });
    expect(unknown.characters[1].tag).toContain('reaching toward another');
  });
});

describe('W7-8 F97 男性年龄与人数分开投影', () => {
  it.each([
    ['body', 'lean weathered elderly build', 'old man'], ['hair', 'short gray hair, grandpa', 'old man'],
    ['eyes', 'sharp aged dark eyes', 'old man'], ['extra', 'wrinkled skin', 'old man'],
    ['body', 'middle-aged man', 'mature male'], ['extra', 'middle aged', 'mature male'],
    ['body', 'middle-aged, wrinkled face', 'old man'], ['body', 'muscular', 'boy'],
  ])('%s 含 %s 时以 %s 开头，不修改 Base 人数', (key, cue, lead) => {
    const person = { ...boy, body: { ...boy.body!, [key]: cue } };
    const image = compose({ characters: [person, { ...boy, id: 'C03' }] });
    expect(image.tag).toBe('2boys, upper body, rain');
    expect(image.characters[0].tag.split(', ')[0]).toBe(lead);
    expect(image.characters[1].tag).toMatch(/^boy, /);
  });
  it('年长 POV 男性仍按男性局部块处理，女性不改前缀', () => {
    const body = { ...boy.body!, body: 'elderly' };
    const characters = [{ ...girl, body }, { ...boy, body }];
    const image = compose({ characters, camera: 'pov' }, { actors: [actor('C02', 'pov hands')] });
    expect(image.tag).toContain('1girl, 1boy');
    expect(image.characters[0].tag).toMatch(/^girl, /);
    expect(image.characters[1].tag).toMatch(/^old man, head out of frame, pov hands/);
  });
  it('动作复述的男性人数或性别标签不能抵消年龄锚点', () => {
    const body = { ...boy.body!, body: 'middle-aged' };
    const image = compose({ characters: [{ ...boy, body }] }, { actors: [actor('C02', 'boy', '1boy', 'waving')] });
    expect(image.tag).toContain('1boy, solo');
    expect(image.characters[0].tag).toMatch(/^mature male, /);
    expect(image.characters[0].tag).not.toContain('boy');
  });
});

describe('W3-2 泛人数与性别锚点', () => {
  it.each(['2people', '2 people', 'multiple people', 'multiple_others', '1.2::2others::'])(
    '双人镜移除 %s 并补全性别和关系', count => {
      const image = compose({ characters: [boy, girl] }, { scene: [count, 'rain'] });
      expect(image.tag).toBe('1girl, 1boy, hetero, girl focus, upper body, rain');
    },
  );
  it('三人镜以可见人数替换泛人数和模糊性别人数', () => {
    const characters = [boy, girl, { ...girl, id: 'C03', canonical: '小红' }];
    expect(compose({ characters }, { scene: ['3people, rain'] }).tag).toBe('2girls, 1boy, upper body, rain');
    expect(compose({ characters }, { scene: ['3people, multiple girls, rain'] }).tag).toBe('2girls, 1boy, upper body, rain');
  });
  it('全为 other 保留泛人数，部分已知时仍输出已知性别', () => {
    const other = { ...girl, gender: 'other' as const };
    const scene = ['2people', 'rain'];
    expect(compose({ characters: [other, { ...boy, gender: 'other' }] }, { scene }).tag).toBe('upper body, 2people, rain');
    expect(compose({ characters: [other, boy] }, { scene }).tag).toBe('1boy, upper body, rain');
  });
});

describe('W5-1 第三人称按实际角色重算人数', () => {
  const secondBoy = { ...boy, id: 'C03', canonical: '阿明' };
  it('三人镜修正颠倒的性别数量，同时去除泛人数和 solo', () => {
    const scene = ['1boy, 2girls, multiple people, solo, rain'];
    expect(compose({ characters: [girl, boy, secondBoy] }, { scene }).tag).toBe('1girl, 2boys, upper body, rain');
  });
  it('双人镜覆盖带权重的人数，按实际组合补关系词', () => {
    const scene = ['1.2::2_girls::, 2 others, solo, rain'];
    expect(compose({ characters: [boy, girl] }, { scene }).tag).toBe('1girl, 1boy, hetero, girl focus, upper body, rain');
    expect(compose({ characters: [boy, secondBoy] }, { scene }).tag).toBe('2boys, upper body, rain');
  });
  it('全为 other 的多人镜也删除 solo，但保留泛人数', () => {
    const characters = [girl, boy].map(person => ({ ...person, gender: 'other' as const }));
    expect(compose({ characters }, { scene: ['solo, 2people'] }).tag).toBe('upper body, 2people');
  });
});

describe('W3-3 多人横向站位', () => {
  const middle = { ...girl, id: 'C03', canonical: '小红' };
  const characters = [boy, girl, middle];
  it.each([
    ['standing on left', 'sitting in the center', 'seated on the right'],
    ['kneeling slightly behind another on the left', 'standing center', 'crouching in front on right'],
    ['lying on back on left', 'in center', 'lying back on the right'],
    ['foreground center-left', 'kneeling in center', 'foreground center-right'],
    ['smiling, on the left', 'seated in the center', '1.2::on_right::'],
    ['sitting on sofa on left', 'standing in center', 'standing near wall on right'],
  ])('按 %s / %s / %s 排序，动作、姓名和 NL 一起移动', (left, center, right) => {
    const actors = [
      { ...actor('C03', center), nl: 'She waits.' }, { ...actor('C02', right), nl: 'He waves.' },
      { ...actor('C77', left), nl: 'She smiles.' },
    ];
    const result = compose({ characters }, { actors });
    expect(result.characters).toMatchObject([
      { name: '小青', tag: expect.stringContaining(left), nl: 'She smiles.' },
      { name: '小红', tag: expect.stringContaining(center), nl: 'She waits.' },
      { name: '阿林', tag: expect.stringContaining(right), nl: 'He waves.' },
    ]);
    expect(characters.map(c => c.canonical)).toEqual(['阿林', '小青', '小红']);
  });
  it('未知位置按中间处理，中位与相同站位都保持原相对顺序', () => {
    const other = { ...boy, id: 'C04', canonical: '阿明' };
    const actors = [actor('C02', 'on right'), actor('C03', 'in the center'), actor('C04', 'foreground right')];
    const result = compose({ characters: [...characters, other] }, { actors });
    expect(result.characters.map(c => c.name)).toEqual(['小青', '小红', '阿林', '阿明']);
  });
  it.each(['', 'on the right', 'facing left', 'looking at left', 'left hand', 'left arm', 'left leg',
    'left foot', 'left cheek', 'on the left cheek', 'standing on left leg', 'foreground left hand'])(
    '右位加「%s」不足两个不同站位，不改变原顺序', phrase => {
      const actors = [actor('C02', 'standing on right'), actor('C01', phrase)];
      expect(compose({ characters }, { actors }).characters.map(c => c.name)).toEqual(['阿林', '小青', '小红']);
    },
  );
  it('POV 即使站位明确也不排序', () => {
    const actors = [actor('C02', 'pov hands', 'on right'), actor('C01', 'sitting on left')];
    expect(compose({ characters: [boy, girl], camera: 'pov' }, { actors }).characters.map(c => c.name))
      .toEqual(['阿林', '小青']);
  });
});

describe('角色和动作绑定', () => {
  it('角色按快照顺序，支持 ID 重映射与规范名，未知引用不能占位', () => {
    const image = compose({ characters: [girl, boy] }, {
      actors: [actor('未知', 'walking'), actor('阿林', 'sitting'), { ...actor('C77', 'waving'), nl: 'She waves.' }],
    });
    expect(image.characters).toMatchObject([
      { name: '小青', tag: expect.stringContaining('waving'), nl: 'She waves.' },
      { name: '阿林', tag: expect.stringContaining('sitting'), nl: 'Action 阿林' },
    ]);
    const missing = compose({ characters: [girl, boy] }, { actors: [actor('C02', 'jumping')] });
    expect(missing.characters[0].tag).not.toContain('jumping');
    expect(missing.characters[0].nl).toBe('');
  });

  it('快照、动态、场景、负面词和 NL 都按片段过滤内部引用和精确占位词', () => {
    const image = compose({ characters: [{
      ...girl, body: { ...girl.body!, hair: 'hair like C08', extra: 'None, identical twin features to C08, glasses' },
      wardrobe: { ...outfit, outer: 'n/a', top: 'same_as_C06', state: ['unknown', 'from W1', 'empty hands'] },
    }] }, {
      scene: ['rain, W1, NULL', 'same as c08', 'empty street'], negative: ['nil, W2, blur', 'nothing'],
      nl: 'Same as C06. Rain falls.',
      actors: [{ ref: 'C01', motion: ['same as C123, red hair, NA, smiling'], nl: 'She smiles. Identical twin features to C08.' }],
    });
    expect(image).toMatchObject({
      tag: '1girl, solo, upper body, rain, empty street', negative: 'blur', nl: 'Rain falls.',
      characters: [{ tag: 'girl, gold eyes, tall, glasses, silk dress, silk undershirt, silver necklace, empty hands, red hair, smiling',
        nl: 'She smiles.' }],
    });
    expect(compose({}, { nl: 'none', actors: [actor('C77', 'waving')] })).toMatchObject({
      nl: '', characters: [{ nl: '', tag: expect.stringContaining('waving') }],
    });
  });

  it('固定外貌优先，动态发色冲突、衣物和状态重复、脏值按词清理', () => {
    const image = compose({ characters: [{
      ...girl, body: { ...girl.body!, extra: '旧标签, glasses' },
      wardrobe: { ...outfit, outer: '普通外套', dress: 'casual outfit', accessory: '项链' },
    }] }, { actors: [actor('C01', 'blonde hair, long hair', 'white_shirt', 'SWEATING', 'waving', '动作')] });
    expect(image.characters[0].tag).toBe(
      'girl, sky blue hair, long hair, gold eyes, tall, glasses, white shirt, silk undershirt, sweating, bruised, wet clothes, waving',
    );
  });

  it('闭眼不注入任何眼部档案，中文发色不覆盖有效动态值', () => {
    const body = { ...girl.body!, hair: '蓝色 hair', eyes: 'gold eyes, bright pupils' };
    const result = compose({ characters: [{ ...girl, body }] }, { actors: [actor('C01', 'red hair', 'closed eyes')] });
    expect(result.characters[0].tag).toContain('red hair, closed eyes');
    expect(result.characters[0].tag).not.toMatch(/gold|pupils|蓝/);
  });

  it('组合发色仍以静态为准，画外衣物不会被 motion 带回，保留实际交互动作', () => {
    const person = { ...girl, body: { ...girl.body!, hair: 'long wavy sky blue hair' } };
    const actors = [
      actor('C01', 'short blonde hair', 'blue jeans', 'black_socks', 'silk undershirt'),
      actor('C02', 'source#touching hair'),
    ];
    const { characters } = compose({ camera: 'pov', characters: [person, boy], shotSize: 'close-up' }, { actors });
    expect(characters[0].tag).toContain('long wavy sky blue hair');
    expect(characters[0].tag).not.toMatch(/blonde|jeans|socks|undershirt/);
    expect(characters[1].tag).toContain('source#touching hair');
    expect(characters[0].tag).toContain('target#touching hair');
  });

  it.each([['hands reaching'], ['head out of frame', 'standing'], ['pov hands', 'sitting']])(
    'POV 观察者极简化 %s', (...motion) => {
      const image = compose({ camera: 'pov', characters: [girl, boy] }, {
        actors: [actor('C02', ...motion, 'waving', 'waving', 'black hair', 'brown eyes', 'black pants')],
      });
      expect(image.tag.split(', ')).toContain('pov');
      expect(image.characters[1].tag).toMatch(/^boy, head out of frame, /);
      expect(image.characters[1].tag).not.toMatch(/hair|eyes|muscular|shirt|pants|shoes/);
      expect(image.characters[1].tag.match(/waving/g)).toHaveLength(1);
    },
  );

  it('POV 多男性只精简标明的观察者，单人和明确坐姿的可见角色保留外貌', () => {
    const other = { ...boy, id: 'C03', canonical: '阿明' };
    const image = compose({ camera: 'pov', characters: [boy, other] }, { actors: [actor('C03', 'pov hands')] });
    expect(image.characters[0].tag).toContain('black hair');
    expect(image.characters[1].tag).toBe('boy, head out of frame, pov hands, green sleeves');
    expect(compose({ camera: 'pov', characters: [boy] }).characters[0].tag).toContain('black hair');
    expect(compose({ camera: 'pov', characters: [boy, girl] },
      { actors: [actor('C02', 'sitting on chair')] }).characters[0].tag).toContain('black hair');
  });
});

describe('W5-3 / W5-5 旧档的痕迹和眼睛投影', () => {
  it('旧档 body 和 extra 去除临时痕迹，保留永久特征和本帧新增伤势', () => {
    const body = { ...boy.body!, body: 'fair skin, bite marks, bruised wrist, tattoo', extra: 'stubble, wet skin, band-aid, deep scar' };
    const { tag } = compose({ characters: [{ ...boy, body }] }, { actors: [actor('C02', 'red mark on cheek')] }).characters[0];
    expect(tag).toBe('boy, black hair, short hair, brown eyes, fair skin, tattoo, stubble, deep scar, green shirt, red mark on cheek');
    expect(body.body).toContain('bite marks');
  });
  it.each(['half-closed eyes', 'half closed eyes', 'partially closed eyes', 'semi-closed eyes',
    '1.2::HALF_CLOSED_EYES::', 'sleepy with half-shut eyes'])('%s 不删除档案瞳色', cue => {
    const person = { ...girl, body: { ...girl.body!, eyes: 'dark brown eyes' } };
    const { tag } = compose({ characters: [person] }, { actors: [actor('C01', cue)] }).characters[0];
    expect(tag).toContain('dark brown eyes');
    expect(tag).toContain(cue);
  });
  it.each(['closed eyes', 'eyes closed', 'shut eyes', 'eyes shut', 'smiling with closed eyes'])('%s 仍隐藏瞳色', cue => {
    expect(compose({}, { actors: [actor('C01', cue)] }).characters[0].tag).not.toContain('gold eyes');
  });
});

describe('W4-1 摘镜只作用于当前角色和当前帧', () => {
  const person = {
    ...girl, body: { ...girl.body!, extra: 'small thin-rimmed glasses, freckles, no makeup' },
    wardrobe: { ...outfit, accessory: 'silver necklace, eyeglasses' },
  };
  it.each(['no glasses', 'without glasses', 'not wearing thin-framed glasses', 'glasses lost', 'glasses removed',
    'glasses off', 'took off glasses', 'removed her glasses', 'thin-framed glasses lost in sea',
    '1.2::SUNGLASSES_MISSING::', 'spectacles broken', 'eyeglasses gone'])('%s 在 motion 和原始 state 清洗前生效', change => {
    const other = { ...boy, body: { ...boy.body!, extra: 'wearing thin-framed glasses' } };
    for (const fromState of [false, true]) {
      const current = fromState ? { ...person, wardrobe: { ...person.wardrobe, state: ['soaked, ' + change] } } : person;
      const motion = fromState ? 'waving' : 'waving, ' + change;
      const [a, b] = compose({ characters: [current, other] }, { actors: [actor('C77', motion)] }).characters;
      expect(a.tag).not.toMatch(/glasses|spectacles/i);
      expect(a.tag).toContain('freckles, no makeup');
      expect(a.tag).toContain('silver necklace');
      expect(a.tag).toContain('waving');
      expect(b.tag).toContain('wearing thin-framed glasses');
    }
    expect(compose({ characters: [person] }).characters[0].tag).toContain('small thin-rimmed glasses');
  });

  it('直接合成未清洗的 F42/F45 外貌时，剔除否定片段且不把它当成当镜动作', () => {
    const body = { ...girl.body!, body: 'tall, no glasses, no bra', extra: 'thin-framed glasses lost in sea, no panties, glasses' };
    const frame = compose({ characters: [{ ...girl, body }] }, { scene: ['beach, no glasses'] });
    expect(frame.tag).toBe('1girl, solo, upper body, beach');
    const { tag } = frame.characters[0];
    expect(tag).toContain('tall, no bra, no panties, glasses');
    expect(tag).not.toMatch(/no glasses|lost/);
  });
});

describe('W2 单帧清洗', () => {
  it('W2-1/2 绕过 store 的旧档仍清洗，角色当帧表情和合法标准词照常输出', () => {
    const person = {
      ...girl, body: { ...girl.body!, body: 'refined delicate face, bright smile', extra: 'cold beauty, flustered' },
      wardrobe: { ...outfit, accessory: 'silver ring, flower crown lost', state: [
        'composed, cold, dominant', 'panicked', 'one shoe missing', 'neck bandage free with cut mark', 'no makeup',
      ] },
    };
    const motion = ['without a jacket', 'removed her glasses', 'flower crown lost', 'neck bandage-free with cut mark',
      'one shoe missing', 'no longer wearing hat', 'no bra', 'no panties', 'one barefoot', 'backless', 'teary eyes', 'shy scared expression'];
    const { tag } = compose({ characters: [person], shotSize: 'full body' }, { actors: [actor('C01', ...motion)] }).characters[0];
    expect(tag).toContain('refined delicate face, cold beauty');
    expect(tag).toContain('silver ring, no makeup, no bra, no panties, one barefoot, backless, teary eyes, shy scared expression');
    expect(tag).not.toMatch(/smile|flustered|composed|, cold,|dominant|panicked|bandage|cut mark|shoe|crown|glasses|jacket|hat/);
  });

  it.each([
    ['long wavy dark brown hair tied in high ponytail', 'hair down', 'long wavy dark brown hair'],
    ['shoulder-length dark brown hair pinned up with a simple wooden hairpin', 'loose hair', 'shoulder-length dark brown hair, medium hair'],
    ['black hair gathered into a bun', 'untied_hair', 'black hair'],
    ['black hair, high ponytail, wooden hairpin', 'flowing hair', 'black hair, high ponytail, wooden hairpin'],
    ['black hair, high ponytail, wooden hairpin', 'hair untied', 'black hair, wooden hairpin'],
    ['black hair, high ponytail', 'windblown hair', 'black hair, high ponytail'],
    ['black hair, hair bun', 'wooden hairpin', 'black hair, hair bun'],
    ['black hair, twintails, braid, hair bun', 'hair spread out', 'black hair'],
    ['black hair, low ponytail', 'high ponytail', 'black hair, high ponytail'],
    ['long black hair in a low ponytail', 'hair down', 'long black hair'],
    ['black hair styled in twintails', 'braided hair', 'black hair, braided hair'],
    ['black hair bound in a braid', 'double bun', 'black hair, double bun'],
    ['black hair worn in a side ponytail', 'half updo', 'black hair, half updo'],
    ['long black hair tied in a high ponytail', 'hair untied', 'long black hair'],
    ['long black hair tied in a high ponytail', 'untied hair', 'long black hair'],
    ['long black hair tied in a high ponytail', 'hair spread', 'long black hair'],
    ['long black hair tied in a high ponytail', 'hair spread on pillow', 'long black hair'],
    ['long black hair tied in a high ponytail', 'messy hair spread', 'long black hair'],
    ['long black hair tied in a high ponytail', 'loose messy hair', 'long black hair'],
  ])('W2-6/W3-5 %s 临时改为 %s，保留颜色和长度，不改写下一帧', (hair, change, expected) => {
    const person = { ...girl, body: { ...girl.body!, hair } };
    for (const state of [false, true]) {
      const characters = [{ ...person, wardrobe: { ...outfit, state: state ? [change] : [] } }];
      const actors = [actor('C01', state ? 'waving' : change)];
      const tag = compose({ characters }, { actors }).characters[0].tag;
      expect(tag).toContain('girl, ' + expected + ', gold eyes');
      expect(tag).toContain(change);
      expect(person.body.hair).toBe(hair);
    }
    const lockedHair = hair.startsWith('shoulder-length') ? hair + ', medium hair' : hair;
    expect(compose({ characters: [person] }).characters[0].tag).toContain('girl, ' + lockedHair + ', gold eyes');
  });

  it('W2-6 同款马尾、已遗失的发簪和别人的临时发型不会清掉固定发型', () => {
    const hair = 'long brown hair tied in high ponytail';
    const characters = [{ ...girl, body: { ...girl.body!, hair } }, boy];
    const actors = [actor('C02', 'hair down'), actor('C01', 'high ponytail', 'hairpin lost')];
    const result = compose({ characters }, { actors });
    expect(result.characters[0].tag).toContain(hair);
    expect(result.characters[0].tag).not.toContain('hairpin');
  });

  it.each(['upper body', 'portrait', 'close-up', 'extreme close-up'])('W2-7 %s 裁掉画外脚踝，foot focus 例外', shotSize => {
    const state = ['bare swollen ankle', 'barefoot', 'bare_foot', 'bare feet', 'muddy sneakers', 'boots scuffed',
      'white stockings', 'dirty socks', 'tights', 'heels', 'single shoe', 'damp hair', 'rolled sleeves'];
    const characters = [{ ...girl, wardrobe: { ...outfit, state } }];
    const tag = compose({ characters, shotSize }).characters[0].tag;
    expect(tag).toContain('damp hair, rolled sleeves');
    expect(tag).not.toMatch(/bare|ankle|sneaker|boot|stocking|sock|tights|heel|shoe/);
    expect(compose({ characters, shotSize }, { scene: ['foot focus'] }).characters[0].tag).toContain('bare swollen ankle');
  });

  it.each([
    ['full body', 'full body, portrait, landscape, square', 'full body'],
    ['upper body', 'portrait, landscape', 'upper body'],
    ['portrait', 'portrait, full body', 'portrait'],
    ['', 'portrait, landscape, square', 'portrait'],
    ['', 'medium shot, wide medium shot', 'wide medium shot'],
    ['medium shot', 'wide medium shot, medium shot', 'medium shot'],
    ['cowboy shot', 'full body, cowboy shot, upper body', 'cowboy shot'],
    ['', 'close-up, extreme close-up, portrait', 'extreme close-up'],
    ['square', 'square, landscape', ''],
  ])('W2-7 %s 与场景 %s 合成后只保留有效景别', (shotSize, sizes, expected) => {
    const scene = [sizes, 'landscape painting', 'town square', 'portrait on wall'];
    const image = compose({ shotSize }, { scene });
    expect(image.tag).toBe(['1girl, solo', expected, 'landscape painting, town square, portrait on wall'].filter(Boolean).join(', '));
  });

  it('W2-7 按 Base 最终景别裁切，不允许动态景别或尺寸覆盖', () => {
    const motion = ['full body, cowboy shot, medium shot, wide medium shot, upper body, lower body',
      'close-up, extreme close-up, wide shot, long shot, portrait, landscape, square', 'smiling'];
    const image = compose({ shotSize: 'full body' }, { scene: ['upper body'], actors: [actor('C01', ...motion)] });
    expect(image.tag).toBe('1girl, solo, upper body');
    expect(image.characters[0].tag).toContain('smiling');
    expect(image.characters[0].tag).not.toMatch(/jeans|boots|socks|shot|body|close|portrait|landscape|square/);
  });

  it('W2-7 动作保留第一选项和惯用语，先换写关系与所有格再过滤剩余 ID', () => {
    const actors = [actor('C01', 'arms crossed slightly or straight posture, more or less upright',
      'looking at C01', 'looking at back of C08', "holding C04's hand", 'touching C4’s shoulder',
      'toward C08', 'next_to_C100', 'gazing at c07', 'facing C1 or W9', 'inside W2', 'C03 waves', 'behind C01 in W3')];
    const { tag } = compose({}, { actors }).characters[0];
    expect(tag).toContain('arms crossed slightly, more or less upright, looking at another, looking at back of another');
    expect(tag).toContain("holding another's hand, touching another's shoulder, toward another, next to another, gazing at another, facing another");
    expect(tag).toContain('another waves');
    expect(tag).not.toMatch(/[CW]\d|straight posture|inside|behind/i);
  });
});

describe('W2-8 POV 观察者入镜', () => {
  const pov = { camera: 'pov' as const, characters: [girl, boy] };
  it.each(['', 'head out of frame', 'head out of frame, pov', 'looking at C01', 'black hair, brown eyes, black pants'])(
    '纯观看 %s 清除空壳男块和旧人数，只留单人 POV', motion => {
      const actors = motion ? [actor('C02', motion)] : [];
      for (const scene of [['rain'], ['1girl, 1boy, hetero, girl focus, pov hands, rain']]) {
        const result = compose(pov, { scene, actors });
        expect(result.tag).toBe('1girl, solo, pov, upper body, rain');
        expect(result.characters.map(c => c.name)).toEqual(['小青']);
      }
    },
  );
  it('剔除观察者后多人计数也重新计算，第三人称不剔角色', () => {
    const other = { ...girl, id: 'C03', canonical: '小红' };
    const shot = { ...pov, characters: [boy, girl, other] };
    const result = compose(shot, { scene: ['1boy, 2girls, hetero, girl focus'] });
    expect(result.tag).toBe('2girls, upper body');
    expect(result.characters.map(c => c.name)).toEqual(['小青', '小红']);
    expect(compose({ characters: [girl, boy] }).characters).toHaveLength(2);
  });
  it.each(['holding chocolate bar', 'placing flower crown', 'massaging foot', 'adjusting collar', 'visible cuff',
    'wrist', 'hands clasped', 'shirt collar', 'source#offer', 'target#offer', 'mutual#high five'])(
    '观察者入镜 %s 保留角色、交互和双人人数', motion => {
      const result = compose(pov, { scene: ['1girl, solo'], actors: [actor('C02', motion)] });
      expect(result.tag).toBe('1girl, 1boy, hetero, girl focus, pov, upper body');
      expect(result.characters[1].tag).toContain('boy, head out of frame, ' + motion);
    },
  );
  it('即使关闭 NL，入镜判定仍使用原始观察者描述', () => {
    const actors = [{ ref: 'C02', motion: ['head out of frame'], nl: 'His shirt collar is visible.' }];
    expect(compose(pov, { actors }, { nlOn: false }).characters[1]).toMatchObject({ tag: 'boy, head out of frame', nl: '' });
  });
  it.each(['single hand', 'one male hand', 'left hand holding chocolate bar', 'right_hand', 'single arm'])(
    '单手 %s 同步移除两处 pov hands，保留另一角色的手部动作', motion => {
      const actors = [actor('C01', 'both hands raised'), actor('C02', 'pov_hands', motion, 'without jacket')];
      const result = compose(pov, { scene: ['pov hands'], actors });
      expect(result.tag).toBe('1girl, 1boy, hetero, girl focus, pov, upper body');
      expect(result.characters[0].tag).toContain('both hands raised');
      expect(result.characters[1].tag).toBe('boy, head out of frame, ' + motion + ', green sleeves');
    },
  );
  it.each(['both hands', 'two hands', 'both arms', 'left hand raised'])('双手 %s 仍保留复数', other => {
    const actors = [actor('C02', 'pov hands', 'right hand reaching', other)];
    const result = compose(pov, { scene: ['pov hands'], actors });
    expect(result.tag).toContain('pov hands');
    expect(result.characters[1].tag).toContain('pov hands');
  });
  it('对方单手伸出不影响观察者的双手', () => {
    const actors = [actor('C01', 'right hand reaching'), actor('C02', 'pov hands', 'both hands raised')];
    const result = compose(pov, { scene: ['pov hands'], actors });
    expect(result.tag).toContain('pov hands');
    expect(result.characters[1].tag).toContain('pov hands');
  });
});

describe('W3-5 POV 观察者姿态', () => {
  const pov = { camera: 'pov' as const, characters: [girl, boy] };
  it.each(['seated', 'seated on bed edge', 'sitting on chair', 'standing by window', 'kneeling beside the sofa',
    'crouching at door', '1.2::SEATED_on_bed-edge::'])('只在观察者上移除 %s，保留肢体与交互', pose => {
      const actors = [actor('C01', pose), actor('C02', pose, 'pov hands', 'pov thighs', 'pov crotch', 'source#offer', 'target#touch')];
      const result = compose(pov, { actors });
      expect(result.characters[0].tag).toContain(pose);
      expect(result.characters[1].tag).toBe('boy, head out of frame, pov hands, pov thighs, pov crotch, source#offer, target#touch, green sleeves');
    });
  it('姿态本身不能让观察者入镜，单手交互仍可见', () => {
    const observer = (motion: string[]) => compose(pov, { actors: [actor('C02', 'head out of frame', 'seated on chair', ...motion)] });
    expect(observer([]).characters).toHaveLength(1);
    expect(observer(['one hand resting on chair']).characters[1].tag).toBe('boy, head out of frame, one hand resting on chair, green sleeves');
  });
});

describe('W5-2 局部脱衣', () => {
  it('状态与动作同义时只保留动作中的原词和权重', () => {
    const characters = [{ ...girl, wardrobe: { ...outfit, state: ['bottomless'] } }];
    const actors = [actor('C01', 'pants down', '1.2::lower_body_nude::', 'bare lower body')];
    const { tag } = compose({ characters, shotSize: 'full body' }, { actors }).characters[0];
    expect(tag).toContain('1.2::lower_body_nude::');
    expect(tag).not.toMatch(/bottomless|bare lower body|jeans|undershirt/);
  });
  it.each(['bottomless', 'lower body nude', 'nude lower body', 'bare lower body'])('%s 只跳过下装和内衣，动作不能带回旧衣', cue => {
    for (const source of ['motion', 'state', 'both']) {
      const wardrobe = { ...outfit, state: source === 'motion' ? [] : [cue] };
      const characters = [{ ...girl, body: null, wardrobe }];
      const clothingEcho = ['blue jeans', 'silk undershirt', ...(source === 'state' ? [] : [cue, cue])];
      const project = (shotSize: string, motion: string[] = []) => compose({ characters, shotSize }, {
        actors: [actor('C01', ...clothingEcho, ...motion)],
      }).characters[0].tag;
      expect(project('full body', ['pants down']).split(', ')).toEqual(expect.arrayContaining(['white shirt', cue, 'pants down']));
      expect(project('full body', ['pants down'])).not.toMatch(/blue jeans|silk undershirt/);
      expect(project('full body')).toContain('blue jeans');
      expect(project('full body').split(', ')).not.toContain(cue);
      expect(project('upper body')).toBe('girl, grey coat, silk dress, white shirt, silk undershirt, silver necklace');
      expect(wardrobe.bottom).toBe('blue jeans');
    }
  });
});

describe('W5-2 POV 只补入镜部位的皮肤或袖子', () => {
  function observer(wardrobe: ShotCharacterSnapshot['wardrobe'], motion = 'pov hands', nl = '', nlOn = true) {
    const characters = [girl, { ...boy, wardrobe }];
    return compose({ camera: 'pov', characters }, { actors: [{ ref: 'C02', motion: [motion], nl }] }, { nlOn }).characters[1];
  }
  const empty = mergeWardrobe(undefined, { mode: 'undress_all' }, 1);
  it('衣橱未知时不猜，只有明确露肤才推断，躯干不入镜不补全身词', () => {
    expect(observer(null).tag).toBe('boy, head out of frame, pov hands');
    expect(observer(null, 'bare chest, pov arms').tag).toBe('boy, head out of frame, bare chest, pov arms, nude, bare arms');
    expect(observer(empty).tag).toBe('boy, head out of frame, pov hands, bare arms');
    expect(observer(empty, 'pov thighs').tag).toBe('boy, head out of frame, pov thighs, nude');
    expect(observer(empty, 'hands resting on lap').tag).toBe('boy, head out of frame, hands resting on lap, nude, bare arms');
    expect(observer(empty, 'hands, bare skin, waist').tag).toBe('boy, head out of frame, hands, bare skin, waist');
    expect(observer({ ...empty, bottom: 'blue jeans' }, 'pov hands, lap').tag).toBe('boy, head out of frame, pov hands, lap, bare arms');
    expect(observer({ ...boy.wardrobe!, state: ['shirtless'] }).tag).toBe('boy, head out of frame, pov hands, bare arms');
  });
  it.each([
    ['charcoal gray turtleneck', 'charcoal gray sleeves'], ['black leather jacket', 'black leather sleeves'],
    ['off-white long-sleeve blouse', 'off-white sleeves'], ['navy_blue_sweater', 'navy blue sleeves'],
    ['white shirt', 'white sleeves'], ['wool cardigan', 'long sleeves'], ['denim jacket', 'denim sleeves'],
    ['sleeveless shirt', 'bare arms'], ['red T-shirt', 'bare arms'], ['tank top', 'bare arms'],
    ['short-sleeve shirt', 'bare arms'], ['blue polo', 'bare arms'], ['grey tee', 'bare arms'],
  ])('%s 仅输出 %s，不渲染整件衣服或下装', (top, expected) => {
    const wardrobe = { ...boy.wardrobe!, top };
    expect(observer(wardrobe, 'right hand reaching, turtleneck, black trousers').tag)
      .toBe('boy, head out of frame, right hand reaching, ' + expected);
  });
  it('外套优先，背心让位给有袖上衣，过滤占位或缺失衣物后可取连衣裙', () => {
    expect(observer({ ...boy.wardrobe!, outer: 'black coat' }).tag).toContain('black sleeves');
    expect(observer({ ...boy.wardrobe!, outer: 'sleeveless brown vest' }).tag).toContain('green sleeves');
    expect(observer({ ...empty, outer: 'without jacket', top: 'casual shirt', dress: 'white robe' }).tag).toContain('white sleeves');
    expect(observer({ ...empty, top: 'shirtless', bottom: 'black pants' }).tag).toContain('bare arms');
    expect(observer(boy.wardrobe, 'pov thighs').tag).toBe('boy, head out of frame, pov thighs');
    expect(observer(boy.wardrobe, 'head out of frame', 'His fingers are visible.', false)).toMatchObject({
      tag: 'boy, head out of frame, green sleeves', nl: '',
    });
  });
  it.each(['bare arm', 'bare forearms', 'bare skin', 'nude', 'shirtless', 'red sleeves', 'white cuff', 'leather gloves'])(
    '显式 %s 不叠加新袖子或裸臂', coverage => {
      const motion = 'pov hands, ' + coverage;
      expect(observer(boy.wardrobe, motion).tag).toBe('boy, head out of frame, ' + motion);
    },
  );
});

describe('衣橱投影', () => {
  it.each([
    ['close-up', false, false, false], ['portrait', false, false, false], ['upper body', true, false, false],
    ['cowboy shot', true, true, false], ['medium shot', true, true, false], ['full body', true, true, true],
  ] as const)('%s 按衣槽投影', (shotSize, innerwear, lower, shoes) => {
    const { tag } = compose({ shotSize }).characters[0];
    for (const item of ['grey coat', 'silk dress', 'white shirt', 'silver necklace']) expect(tag).toContain(item);
    expect(tag.includes('silk undershirt')).toBe(innerwear);
    expect(tag.includes('blue jeans')).toBe(lower);
    expect(tag.includes('black socks')).toBe(lower && shotSize !== 'cowboy shot');
    expect(tag.includes('red boots')).toBe(shoes);
  });
  it.each(['medium shot', 'cowboy shot'])('%s 在 foot focus 时保留鞋', shotSize => {
    expect(compose({ shotSize }, { scene: ['foot focus'] }).characters[0].tag).toContain('red boots');
  });
  it('主衣槽确实为空才按裸身处理，未知衣橱、仅画外主衣槽、仅泛词都不推断', () => {
    const empty = mergeWardrobe(undefined, { mode: 'undress_all' }, 2);
    const project = (wardrobe: typeof girl.wardrobe) => compose({ characters: [{ ...girl, wardrobe }] }).characters[0].tag;
    expect(project(empty)).toContain('nude, bare shoulders');
    expect(project({ ...empty, bottom: 'blue skirt' })).toContain('topless, bare shoulders');
    for (const outfit of [null, { ...empty, top: 'casual top' },
      { ...empty, outer: 'grey coat' }, { ...empty, dress: 'silk dress' }, { ...empty, innerwear: 'silk bra' }]) {
      expect(project(outfit)).not.toMatch(/nude|bare shoulders|skirt|casual top/);
    }
  });
  it.each(['nude', 'naked', 'topless', '全裸', '赤裸'])('衣橱状态或动态标明 %s 时不带旧衣物', flag => {
    for (const fromMotion of [true, false]) {
      const wardrobe = { ...outfit, state: fromMotion ? ['sweating'] : [flag, 'sweating'] };
      const characters = [{ ...girl, wardrobe }];
      const actors = [actor('C01', 'white shirt', ...(fromMotion ? [flag] : []))];
      for (const shotSize of ['close-up', 'portrait', 'upper body', 'full body']) {
        const { tag } = compose({ characters, shotSize }, { actors }).characters[0];
        expect(tag).toContain(flag === 'topless' ? 'topless' : 'nude');
        expect(tag).toContain('sweating');
        expect(tag.includes('bare shoulders')).toBe(shotSize !== 'full body');
        expect(tag).not.toMatch(/shirt|coat|dress|jeans|全裸|赤裸|naked/);
        expect(tag.includes('black socks, red boots')).toBe(shotSize === 'full body');
        expect(tag).toContain('silver necklace');
      }
    }
  });
});

describe('W5-7 公共场景只在当前帧恢复常服', () => {
  const empty = mergeWardrobe(undefined, { mode: 'undress_all' }, 1);
  const wardrobe = mergeWardrobe(boy.wardrobe!, { mode: 'undress_all' }, 2);
  const visitor = { ...boy, body: null, wardrobe };
  const partner = { ...girl, wardrobe: { ...outfit, state: ['open shirt', 'unbuttoned', 'exposed panties'] } };
  const shot = { characters: [visitor, partner], shotSize: 'full body' };
  it.each([
    ['archive room', 'hug'], ['school archive room', 'mutual#kiss'], ['archive_room', 'standing behind another'],
    ['university library', 'foot rub under table'], ['street', 'walking'],
  ])('%s 的 %s 恢复旧衣，另一人局部露肤不阻止恢复，也不写回衣橱', (place, action) => {
    const before = structuredClone(shot);
    const actors = [actor('C02', action), actor('C01', 'skirt lifted', 'exposed panties')];
    const [a, b] = compose(shot, { scene: [place], actors }).characters;
    expect(a.tag).toBe('boy, green shirt, black pants, white shoes, ' + action);
    expect(b.tag).toContain('exposed panties');
    expect(shot).toEqual(before);
    expect(compose(shot, { scene: ['bathroom'] }).characters[0].tag).toBe('boy, nude');
  });
  it.each(['bedroom', 'bathroom', 'shower', 'bathtub', 'hotel', 'motel', 'bedsheets', 'mattress',
    'foot licking', 'undressing', 'uncensored', 'nsfw', 'nude', 'naked'])(
    '同时出现公共地点和 %s 时不恢复', cue => {
      const frame = compose(shot, { scene: ['archive room', cue] });
      expect(frame.characters[0].tag).toBe('boy, nude');
    },
  );
  it.each(['standing sex', 'sex from behind', 'handjob'])(
    '同时出现公共地点和 %s 时不恢复且补齐男角下身锚点', cue => {
      const frame = compose(shot, { scene: ['archive room', cue] });
      expect(frame.characters[0].tag).toBe('boy, nude, penis');
    },
  );
  it('从场景、角色动作和 NL 识别地点或明确行为，未命中地点不恢复', () => {
    const tag = (visual: Partial<SingleVisualShot>) => compose(shot, visual).characters[0].tag;
    expect(tag({ nl: 'At the BUS station.' })).toContain('green shirt');
    expect(tag({ actors: [actor('C01', 'inside classroom')] })).toContain('green shirt');
    expect(tag({ actors: [{ ref: 'C01', motion: [], nl: 'She waits at the cafe.' }] })).toContain('green shirt');
    expect(tag({ scene: ['office'], actors: [actor('C01', 'target#sex')] })).toBe('boy, nude, penis, source#sex');
    expect(tag({ scene: ['library'], actors: [{ ref: 'C01', motion: [], nl: 'In a hotel.' }] })).toBe('boy, nude');
    expect(tag({ scene: ['indoors'] })).toBe('boy, nude');
  });
  it.each(['nude', 'naked', 'nude except boots', 'topless', 'shirtless', 'bottomless', 'bare lower body', 'lower body nude'])(
    'W6-1 本人 motion 明写 %s 时不恢复，仅旧 state 残留时恢复', cue => {
      const scene = ['library'];
      const { tag } = compose({ characters: [visitor] }, { scene, actors: [actor('C02', cue)] }).characters[0];
      expect(tag).not.toMatch(/green shirt|casual shirt|black pants|dark trousers/);
      expect(tag).toMatch(/nude|topless/);
      const characters = [{ ...visitor, wardrobe: { ...wardrobe, state: [cue] } }];
      expect(compose({ characters }, { scene }).characters[0].tag).toBe('boy, green shirt');
    },
  );
  it.each([
    ['boy', 'boy, casual shirt, dark trousers'], ['girl', 'girl, casual top, dark skirt'], ['other', 'casual shirt, dark trousers'],
  ] as const)('旧快照没有可用常服时按 %s 使用中性穿着，未知衣橱不补', (gender, expected) => {
    for (const lastClothed of [undefined, { dress: 'swimsuit' }, { top: 'pajamas' }, { footwear: 'brown shoes' }]) {
      const characters = [{ ...visitor, gender, wardrobe: { ...empty, lastClothed } }];
      expect(compose({ characters, shotSize: 'full body' }, { scene: ['campus'] }).characters[0].tag).toBe(expected);
    }
    const characters = [{ ...visitor, gender, wardrobe: null }];
    expect(compose({ characters }, { scene: ['campus'] }).characters[0].tag).toBe(gender === 'other' ? '' : gender);
  });
  it('恢复的衣物仍按景别裁切，保留已有外衣，W6-1 仅有内衣时恢复', () => {
    const frame = (shotSize: string) => compose({ ...shot, shotSize }, { scene: ['library'] }).characters[0].tag;
    expect(frame('close-up')).toBe('boy, green shirt');
    expect(frame('upper body')).toBe('boy, green shirt');
    expect(frame('medium shot')).toBe('boy, green shirt, black pants');
    for (const [item, expected] of [[{ top: 'navy shirt' }, 'navy shirt'], [{ innerwear: 'boxers' }, 'green shirt']] as const) {
      const characters = [{ ...visitor, wardrobe: { ...wardrobe, ...item } }];
      expect(compose({ characters }, { scene: ['library'] }).characters[0].tag).toBe('boy, ' + expected);
    }
  });
  it('POV 恢复后只补袖子，卧室、本人明示或明确行为仍补裸臂', () => {
    const arms = (place: string, saved = wardrobe, motion = 'pov hands') => {
      const characters = [{ ...visitor, wardrobe: saved }, partner];
      return compose({ camera: 'pov', characters }, { scene: [place], actors: [actor('C02', motion)] }).characters[0].tag;
    };
    expect(arms('library')).toBe('boy, head out of frame, pov hands, green sleeves');
    expect(arms('library', empty)).toBe('boy, head out of frame, pov hands, long sleeves');
    expect(arms('bedroom')).toBe('boy, head out of frame, pov hands, bare arms');
    expect(arms('archive room, standing sex')).toBe('boy, head out of frame, pov hands, bare arms, pov crotch, penis');
    expect(arms('library', { ...wardrobe, state: ['shirtless'] })).toBe('boy, head out of frame, pov hands, green sleeves');
    expect(arms('library', wardrobe, 'pov hands, shirtless')).toBe('boy, head out of frame, pov hands, shirtless');
  });
});

describe('W6-1 公共场景常服和衣物状态冲突', () => {
  const daily = mergeWardrobe(undefined, { top: 'gray hoodie', bottom: 'blue jeans' }, 81);
  const empty = mergeWardrobe(daily, { mode: 'undress_all' }, 82);
  const underwear = mergeWardrobe(daily, { mode: 'replace_all', top: 'white lace bra', bottom: 'white cotton panties' }, 82);
  const project = (wardrobe: typeof daily, scene: string, ...motion: string[]) => compose({
    shotSize: 'full body', characters: [{ ...girl, body: null, wardrobe }],
  }, { scene: [scene], actors: [actor('C01', ...motion)] }).characters[0].tag;
  const dressed = 'girl, gray hoodie, blue jeans';
  const original = 'girl, white lace bra, white cotton panties';

  it('F83 从卧室到校园只改当镜，旧档内衣不能从历史或当前槽泄漏', () => {
    const before = structuredClone(underwear);
    expect(project(underwear, 'sunny university campus', 'walking')).toBe(dressed + ', walking');
    expect(project(underwear, 'bedroom')).toBe(original);
    expect(underwear).toEqual(before);
    const legacy = { ...underwear, innerwear: 'pink bra, silk panties', lastClothed: { top: underwear.top, bottom: underwear.bottom } };
    expect(project(legacy, 'campus')).toBe('girl, casual top, dark skirt');
    expect(project({ ...legacy, lastClothed: { dress: 'green sundress' } }, 'campus')).toBe('girl, green sundress');
  });
  it('F88 两人离开岩洞遇到救援人员，保留各自衣服破损和泥污', () => {
    const officer = mergeWardrobe(undefined, { top: 'blue police uniform shirt', bottom: 'navy skirt' }, 86);
    const a = mergeWardrobe(officer, { mode: 'replace_all', top: 'thin light-colored lace bra',
      bottom: 'matching thin light-colored panties', state: ['muddy', 'tattered clothes'] }, 88);
    const b = mergeWardrobe(undefined, { state: ['nude', 'torn clothes', 'muddy', 'broken belt'] }, 88);
    const characters = [{ ...girl, body: null, wardrobe: a }, { ...boy, body: null, wardrobe: b }];
    const frame = compose({ characters, shotSize: 'full body' }, { scene: ['misty mountain forest', 'police rescuers'] });
    expect(frame.characters.map(c => c.tag)).toEqual([
      'girl, blue police uniform shirt, navy skirt, muddy, tattered clothes',
      'boy, casual shirt, dark trousers, torn clothes, muddy, broken belt',
    ]);
  });
  it('户外和公共场所都启用，景别、分隔符、权重不影响匹配', () => {
    for (const place of ['mountain', 'forest', 'cliff', 'cliffside', 'trail', 'clearing', 'woods', 'hillside',
      'footpath', 'walkway', 'plaza', 'bridge', 'stairway', 'staircase', 'infirmary', 'clinic', 'lobby', 'reception',
      'meeting_room', 'student union', 'student council', '1.2::OUTDOORS::']) {
      expect(project(underwear, place), place).toBe(dressed);
      expect(project(empty, place), place).toBe(dressed);
    }
  });
  it('F82/F87/F88 私密空间、海滩和泳池不因同时命中户外词而恢复', () => {
    for (const place of ['cave', 'rock hollow', 'rock alcove', 'bedroom', 'bathroom', 'hotel', 'motel', 'bed',
      'beach', 'seaside', 'ocean', 'sea', 'shore', 'coast', 'pool', 'swimming pool', 'hot spring', 'onsen', 'waterpark', 'bathhouse']) {
      const scene = 'mountain, outdoors, ' + place;
      expect(project(underwear, scene), place).toBe(original);
      expect(project(empty, scene), place).toContain('nude');
    }
  });
  it.each(['torn clothes', 'tattered clothes', 'wet clothes', 'muddy clothes', 'scuffed clothes', 'disheveled clothes',
    'dusty clothes', '1.2::BROKEN_BELT::'])('地点不明时 %s 仍说明在穿衣，尊重本人明确动作', tag => {
    for (const current of [empty, underwear]) {
      const wardrobe = { ...current, state: [tag] };
      expect(project(wardrobe, 'mist')).toBe(dressed + ', ' + tag);
      for (const motion of ['nude', 'shirtless', 'bra', 'panties']) {
        expect(project(wardrobe, 'mist', motion)).not.toContain('gray hoodie');
      }
    }
  });
  it('泥污本身不代表穿衣，正常衣物和带有内衣描述的外衣不触发恢复', () => {
    expect(project({ ...underwear, state: ['muddy', 'wet hair'] }, 'mist')).toBe(original + ', muddy, wet hair');
    for (const item of [{ outer: 'long coat' }, { dress: 'red dress' }, { top: 'white shirt, black bra' },
      { top: 'black bra under uniform' }, { bottom: 'blue skirt with panties' }, { bottom: 'green shorts' }]) {
      expect(project({ ...underwear, ...item }, 'campus')).toContain(Object.values(item)[0]);
    }
    for (const item of [{ top: 'blue bralette, lace bustier' }, { bottom: 'white thong' },
      { innerwear: 'black briefs' }, { top: 'lingerie' }, { bottom: 'underwear' }]) {
      expect(project({ ...empty, ...item }, 'campus')).toBe(dressed);
    }
  });
  it('角色自己的露肤或特殊穿着动作优先，另一人的动作不抵消恢复', () => {
    for (const cue of ['bra', 'panties', 'lingerie', 'swimsuit', 'bikini', 'pajamas', 'nightdress', 'undressing',
      'skirt lift', 'skirt lifted', 'exposed panties', 'exposed bra']) {
      expect(project(underwear, 'campus', cue), cue).toContain(original);
    }
    const characters = [{ ...girl, wardrobe: underwear, body: null }, { ...boy, wardrobe: empty, body: null }];
    for (const cue of ['exposed bra', 'undressing']) {
      const frame = compose({ characters, shotSize: 'full body' }, { scene: ['campus'], actors: [actor('C01', cue)] });
      expect(frame.characters.map(c => c.tag)).toEqual([original + ', ' + cue, 'boy, gray hoodie, blue jeans']);
    }
  });
  it.each(['swimsuit', 'bikini', 'one-piece', 'swim trunks', 'swimwear'])('F17/F20 %s 离开泳池与更衣室后恢复', dress => {
    const special = { ...empty, dress, innerwear: 'old bra' };
    for (const place of ['hallway', 'supermarket']) expect(project(special, place)).toBe(dressed);
    for (const place of ['beach', 'pool', 'water', 'locker room']) {
      expect(project(special, 'school, ' + place)).toBe('girl, ' + dress);
    }
    expect(project(special, 'school', 'bikini')).toContain(dress);
  });
  it.each(['pajama shirt', 'pajamas', 'pyjamas', 'nightgown', 'nightdress', 'sleepwear', 'bathrobe', 'bath towel'])(
    'F28 %s 在办公室恢复，在宿舍或家中保留', outer => {
      const special = { ...empty, outer };
      expect(project(special, 'office')).toBe(dressed);
      for (const place of ['bedroom', 'dorm', 'dormitory', 'hotel', 'home', 'bathroom']) {
        expect(project(special, place + ' hallway')).toBe('girl, ' + outer);
      }
    },
  );
  it('训练服和运动装不受泳装睡衣规则影响', () => {
    for (const top of ['athletic t-shirt', 'taekwondo dobok', 'training uniform', 'sportswear']) {
      for (const place of ['dojo', 'gym', 'school', 'outdoors']) expect(project({ ...empty, top }, place)).toBe('girl, ' + top);
    }
  });
});

describe('W6-2 内衣按上下身遮挡分别投影', () => {
  const top = 'light cream cotton long-sleeve pajama shirt', bottom = 'light cream cotton pajama pants';
  const bra = 'thin light-colored lace bra', panties = 'white lace panties';
  const outfit = mergeWardrobe(undefined, { top, bottom, innerwear: bra + ', ' + panties }, 78);
  const project = (wardrobe: typeof outfit, ...motion: string[]) => compose({
    shotSize: 'full body', characters: [{ ...girl, body: null, wardrobe }],
  }, { scene: ['bedroom'], actors: [actor('C01', ...motion)] }).characters[0].tag;
  it('F78 睡觉时不输出内衣，脱下睡裤后只露出下身内衣，存档不变', () => {
    expect(project(outfit, 'sleeping')).toBe('girl, ' + top + ', ' + bottom + ', sleeping');
    const next = mergeWardrobe(outfit, { bottom: null }, 78);
    expect(project(next)).toBe('girl, ' + top + ', ' + panties);
    expect(outfit.innerwear).toBe(bra + ', ' + panties);
    expect(project({ ...next, bottom: 'black pantyhose' })).toContain(panties);
    expect(project({ ...outfit, top: '' })).toBe('girl, ' + bottom + ', ' + bra);
  });
  it('F65/F72 动作、状态、外衣槽的露出信号彼此独立', () => {
    for (const cue of ['skirt lifted', 'exposed panties', 'pants down', 'pulling down', 'flashing', 'sheer skirt']) {
      const tag = project(outfit, cue);
      expect(tag, cue).toContain(panties);
      expect(tag, cue).not.toContain(bra);
    }
    for (const cue of ['exposed bra', 'open shirt', 'unbuttoned', 'shirt lift', 'slipped off', 'sheer blouse']) {
      const tag = project({ ...outfit, state: [cue] });
      expect(tag, cue).toContain(bra);
      expect(tag, cue).not.toContain(panties);
    }
    expect(project({ ...outfit, top: 'open jacket', bottom: 'lifted skirt' })).toContain(bra + ', ' + panties);
  });
  it('连衣裙遮挡两件，透明或脱衣时可见，不误删其他内搭', () => {
    const dress = { ...outfit, dress: 'silk dress', top: '', bottom: '', innerwear: outfit.innerwear + ', silk undershirt' };
    expect(project(dress)).toBe('girl, silk dress, silk undershirt');
    for (const cue of ['undressing', 'transparent', 'see-through']) expect(project(dress, cue)).toContain(dress.innerwear);
    expect(project({ ...dress, dress: '', outer: 'blue coat' })).toBe('girl, blue coat, ' + panties + ', silk undershirt');
  });
});

describe('W6-3 F86/F87 旧快照的裸腿与袜装', () => {
  const skirt = 'blue police uniform skirt';
  const legacy = { ...mergeWardrobe(undefined, { top: 'navy uniform shirt' }, 86),
    bottom: skirt + ', black pantyhose', legwear: 'white stockings, thighhighs, gray tights, fishnets' };
  const project = (motion: string[], state: string[]) => compose({
    shotSize: 'full body', characters: [{ ...girl, body: null, wardrobe: { ...legacy, state } }],
  }, { actors: [actor('C01', ...motion)] }).characters[0].tag;
  it('恢复含有复合下装的旧常服时保留袜装，裸腿只影响本帧', () => {
    const lastClothed = { top: legacy.top, bottom: legacy.bottom };
    const wardrobe = { ...mergeWardrobe(undefined, { mode: 'undress_all' }, 87), lastClothed };
    const characters = [{ ...girl, body: null, wardrobe }];
    const frame = (...motion: string[]) => compose({ shotSize: 'full body', characters },
      { scene: ['forest'], actors: [actor('C01', ...motion)] }).characters[0].tag;
    expect(frame('bare legs')).toBe('girl, navy uniform shirt, ' + skirt + ', bare legs');
    expect(frame()).toBe('girl, navy uniform shirt, ' + legacy.bottom);
  });
  it.each(['bare leg', 'bare legs', 'bare thigh', '1.2::BARE_THIGHS::'])('动作或状态为 %s 时仅移除袜装片段', cue => {
    const expected = 'girl, navy uniform shirt, ' + skirt + ', ' + cue;
    expect(project([cue], [])).toBe(expected);
    expect(project([], [cue, 'barefoot'])).toBe(expected + ', barefoot');
  });
  it.each(['pulling down black pantyhose', 'removing sheer silk stockings', 'taking off tights', 'torn black thighhighs',
    'ripped stockings', 'pantyhose pulled down', 'stockings around knees', 'tights around ankles'])(
    'F86_4 %s 时保留仍然可见的袜装', cue => {
      expect(project([cue], ['bare legs'])).toContain(legacy.bottom);
      expect(project(['bare legs'], [cue])).toContain(legacy.legwear);
    },
  );
});

describe('W3-1 裸身与非主衣槽', () => {
  const legwear = 'black over-the-knee thighhigh stockings';
  const wardrobe = mergeWardrobe(undefined, { legwear, footwear: 'red boots', accessory: 'gold earrings' }, 1);

  it.each([
    ['close-up', false, 'nude, bare shoulders, gold earrings'],
    ['upper body', true, 'nude, bare shoulders, gold earrings'],
    ['cowboy shot', false, 'nude, ' + legwear + ', gold earrings'],
    ['medium shot', false, 'nude, ' + legwear + ', gold earrings'],
    ['wide medium shot', true, 'nude, ' + legwear + ', red boots, gold earrings'],
    ['cowboy shot', true, 'nude, ' + legwear + ', red boots, gold earrings'],
    ['full body', false, 'nude, ' + legwear + ', red boots, gold earrings'],
    ['', false, 'nude, ' + legwear + ', gold earrings'],
  ] as const)('%s 足部焦点 %s 按景别保留配件，动作不能带回画外衣槽', (shotSize, focus, expected) => {
    const { tag } = compose({ shotSize, characters: [{ ...girl, wardrobe, body: null }] }, {
      scene: focus ? ['foot focus'] : [], actors: [actor('C01', legwear, 'red boots')],
    }).characters[0];
    expect(tag).toBe('girl, ' + expected + ', nipples');
  });

  it.each(['legwear', 'footwear', 'accessory'] as const)('仅有 %s 也补裸身', slot => {
    const only = mergeWardrobe(undefined, { [slot]: wardrobe[slot] }, 1);
    expect(compose({ shotSize: 'full body', characters: [{ ...girl, wardrobe: only }] }).characters[0].tag)
      .toContain('nude, ' + wardrobe[slot]);
  });

  it.each([
    ['nude except black thighhighs', 'nude'], ['Naked only in boots', 'nude'],
    ['nude_wearing_earrings', 'nude'], ['topless with necklace', 'topless'],
  ])('状态或动作 %s 只输出标准标签', (phrase, expected) => {
    for (const fromMotion of [false, true]) {
      const state = fromMotion ? ['damp hair'] : [phrase, 'damp hair'];
      const characters = [{ ...girl, body: null, wardrobe: { ...outfit, state } }];
      const actors = fromMotion ? [actor('C01', phrase)] : [];
      const { tag } = compose({ characters, shotSize: 'full body' }, { actors }).characters[0];
      expect(tag).toBe('girl, ' + expected + ', black socks, red boots, silver necklace, damp hair, nipples');
    }
  });

  it('局部裸露和衣物颜色保留原义，缺档仍可显式声明裸身', () => {
    const actors = [actor('C01', 'lower body nude', 'nude colored tights')];
    const wardrobe = mergeWardrobe(undefined, { top: 'white shirt', legwear: 'nude colored tights' }, 1);
    const { tag } = compose({ shotSize: 'full body', characters: [{ ...girl, wardrobe }] }, { actors }).characters[0];
    expect(tag).toContain('white shirt');
    expect(tag.split(', ')).toEqual(expect.arrayContaining(['lower body nude', 'nude colored tights']));
    expect(tag.split(', ')).not.toContain('nude');
    expect(compose({ characters: [{ ...girl, wardrobe: null }] }, { actors: [actor('C01', 'naked except earrings')] })
      .characters[0].tag).toContain('nude, bare shoulders');
  });

  it('v3.3.1 过滤 scene 里的 third_person/first_person 枚举词，并拦截 motion 冲突的发长、异色瞳眼色与小麦肤色', () => {
    const animeGirl = {
      ...girl,
      body: {
        hair: 'jet black hair, long straight hime-cut hair, blunt bangs',
        eyes: 'heterochromatic eyes, left amber and right pale violet, star-shaped pupils',
        body: 'young woman, healthy wheat-tan skin, slim athletic build',
        extra: 'delicate silver chain hair ornament',
        source: 'explicit' as const,
      },
    };
    const frame = compose(
      { characters: [animeGirl], shotSize: 'medium shot' },
      {
        scene: ['third_person', 'first_person', 'outdoors', 'sunset'],
        actors: [actor('C01', 'short bob cut', 'blue eyes', 'fair porcelain skin', 'smiling', 'windblown hair')],
      },
    );
    expect(frame.tag).not.toMatch(/third_person|first_person/i);
    expect(frame.characters[0].tag).toContain('hime-cut hair');
    expect(frame.characters[0].tag).toContain('heterochromatic eyes');
    expect(frame.characters[0].tag).toContain('athletic tanned skin, tanned');
    expect(frame.characters[0].tag).toContain('smiling');
    expect(frame.characters[0].tag).toContain('windblown hair');
    expect(frame.characters[0].tag).not.toMatch(/short bob cut|blue eyes|fair porcelain skin/i);
  });
});

describe('v3.5 第一人称与男配', () => {
  const observer = { ...girl, id: 'C03', canonical: '宁' };
  const pov = { camera: 'pov' as const, viewerId: 'C03', characters: [girl, boy, observer] };
  it('女性观察者纯观看男女时零标签且剥离互动 pov 保侧角，画面内男性不被误认为观察者', () => {
    for (const characters of [pov.characters, [girl, boy]]) {
      const result = compose({ ...pov, characters }, {
        scene: ['pov hands', 'from side', '2girls'],
        actors: [actor('C02', 'profile'), actor('C03', 'sitting', 'watching', 'smiling')],
      });
      expect(result.tag).toContain('1girl, 1boy, hetero, girl focus, upper body, from side');
      expect(result.tag).not.toMatch(/\bpov\b|hands|2girls/);
      expect(result.characters.map(c => c.name)).toEqual(['小青', '阿林']);
      expect(result.characters[1].tag).toContain('black hair');
    }
  });
  it('女性观察者只投影手、道具与衣袖，保留单手约束', () => {
    const result = compose(pov, {
      scene: ['pov hands'], actors: [actor('C03', 'pov hands', 'right hand holding cup', 'smiling', 'blonde hair', 'profile')],
    });
    expect(result.characters[2].tag).toBe('girl, head out of frame, right hand holding cup, grey sleeves');
    expect(result.tag).not.toContain('pov hands');
  });
  it.each(['old man', 'mature male'])('第三人称同框男配保留 %s、配对、主衣并限制预算', age => {
    const support = { ...boy, body: { ...boy.body!, body: age + ', tall, muscular, broad shoulders, balanced proportions, long legs, fair skin',
      extra: 'gold glasses, white scarf, dark hat, leather gloves, silver pendant' } };
    const shot = { characters: [girl, support] };
    const original = structuredClone(shot);
    const result = compose(shot, {
      actors: [actor('C01', 'target#holding hands'), actor('C02', 'source#holding hands', 'standing', 'smiling', 'on right')],
    }, { onDiagnostic: diag => expect(diag.actors[1].captionWordsAfter).toBeLessThanOrEqual(26) });
    const tag = result.characters[1].tag;
    expect(tag.startsWith(age)).toBe(true);
    expect(tag).toContain('source#holding hands');
    expect(tag).toContain('green shirt');
    expect(shot).toEqual(original);
  });
  it.each([
    ['left foreground', 'center background', 'right foreground'],
    ['left background', 'center foreground', 'right background'],
    ['background left', 'center background', 'background right'],
    ['center left', 'center foreground', 'center right'],
  ])('复合位置 %s %s %s 排序', (left, middle, right) => {
    const result = compose({ characters: [girl, boy, observer] }, {
      actors: [actor('C01', right), actor('C02', middle), actor('C03', left)],
    });
    expect(result.characters.map(c => c.name)).toEqual(['宁', '阿林', '小青']);
  });
});

describe('v3.5 结构发型与全通道清洗', () => {
  it.each(['short curly hair', 'collarbone-length hair, braid', 'shoulder-length hair, updo', 'medium wavy hair', 'medium hair, high bun'])(
    '%s 不被潮湿和凌乱词拉长或拉直', hair => {
      const person = { ...girl, body: { ...girl.body!, hair }, wardrobe: null };
      const wet = 'wet hair plastered to face and shoulders';
      const result = compose({ characters: [person] }, {
        actors: [actor('C01', wet, 'wet hair', 'windblown hair', 'messy hair', 'long hair')],
      }, { onDiagnostic: diag => expect(diag.removedHairConflicts).toEqual([wet, 'messy hair', 'long hair']) });
      const tag = result.characters[0].tag;
      expect(tag).toContain(hair.replace(/length hair,/, 'length hair, medium hair,'));
      expect(tag).toContain('damp strands against cheeks, wet hair, windblown hair, slightly tousled strands');
      expect(tag).not.toMatch(/shoulders|messy hair|long hair/);
    });
  it('清除所有正向通道中的特效，不污染负面和输入', () => {
    const visual = {
      scene: ['1.2::speed lines', 'rain::', 'raw photo', 'photograph on desk'], nl: 'She runs with motion blur.',
      actors: [{ ref: 'C01', motion: ['1.3::afterimage::', 'running'], nl: 'She runs with motion trails.' }],
      negative: ['motion blur', 'raw photo'],
    };
    const before = structuredClone(visual);
    const result = compose({}, visual, { onDiagnostic: diag => {
      expect(diag.removedEffects).toEqual(expect.arrayContaining(['speed lines', 'raw photo', 'motion blur', 'afterimage', 'motion trails']));
    } });
    expect(result.tag).toContain('1.2::rain::, photograph on desk');
    expect(result.characters[0].tag).not.toMatch(/afterimage|::/);
    expect(result.nl).toBe('She runs.');
    expect(result.characters[0].nl).toBe('She runs.');
    expect(result.negative).toBe('motion blur, raw photo');
    expect(visual).toEqual(before);
  });

  it('v3.5.1: no bra/裸胸状态下从合并内衣单剥 bra 保留 panties，单主体未建档幽灵ID补齐性别 lead', () => {
    const stripped = compose({
      shotSize: 'cowboy shot',
      characters: [{
        ...girl,
        wardrobe: {
          outer: '', dress: '', top: '', bottom: '', legwear: '', footwear: '',
          innerwear: 'cute white bra and panties', accessory: '', state: ['no bra'], updatedAt: 1,
        },
      }],
    }, {
      scene: ['cowboy shot', 'bedroom'],
      actors: [actor('C01', 'lying back', 'wet panties', 'bare breasts')],
    });
    expect(stripped.characters[0].tag).toContain('cute white panties');
    expect(stripped.characters[0].tag).not.toContain('white bra');

    const ghost = compose({
      shotSize: 'medium shot',
      action: '她收拾行李转身看过来',
      evidence: '她露出心疼的眼神',
      characters: [{
        id: 'C02', canonical: 'C02', gender: 'other', body: null,
        wardrobe: {
          outer: 'beige trench coat', dress: '', top: 'white sweater', bottom: 'black trousers',
          legwear: '', footwear: '', innerwear: '', accessory: '', state: [], updatedAt: 1,
        },
      }],
    }, {
      scene: ['pov', 'medium shot', 'room'],
      nl: 'She turns toward the viewer with a sympathetic gaze.',
      actors: [actor('C02', 'standing', 'looking at viewer')],
    });
    expect(ghost.tag).toContain('1girl, solo');
    expect(ghost.characters[0].tag).toMatch(/^girl, /);
  });

  it('v3.5.2: 旁观男女/隔窗/监控剥离互动 pov 保留角度并上浮动作，前景手擦泪与 FFM 双女保留 pov，非兽耳柔化 fox eyes', () => {
    const coupleWalk = compose({
      camera: 'pov', viewerId: 'C09', shotSize: 'cowboy shot',
      characters: [girl, boy],
    }, {
      scene: ['cowboy shot', 'from side', 'outdoors', 'sidewalk', 'distant view'],
      nl: 'Watched from a distance outside the school gate, the girl walks beside her boyfriend.',
      actors: [
        actor('C01', 'walking', 'beside companion', 'looking forward'),
        actor('C02', 'walking', 'profile', 'beside her'),
      ],
    });
    expect(coupleWalk.tag).not.toMatch(/\bpov\b/);
    expect(coupleWalk.tag).toContain('from side');
    expect(coupleWalk.tag).toContain('walking');

    const windowPeek = compose({
      camera: 'pov', viewerId: 'C09', shotSize: 'upper body',
      characters: [girl],
    }, {
      scene: ['upper body', 'looking through window', 'bedroom', 'wooden desk'],
      nl: 'Seen across through an open window at her bedroom desk, she writes in her textbook.',
      actors: [actor('C01', 'sitting at desk', 'writing', 'looking down')],
    });
    expect(windowPeek.tag).not.toMatch(/\bpov\b/);
    expect(windowPeek.tag).toContain('looking through window');

    const cctvUnaware = compose({
      camera: 'pov', viewerId: 'C09', shotSize: 'cowboy shot',
      characters: [girl],
    }, {
      scene: ['from above', 'high angle', 'security camera view', 'bedroom'],
      nl: 'Viewed from a high bedroom security camera at night, she relaxes on bed.',
      actors: [actor('C01', 'on bed', 'looking at viewer', 'smile')],
    });
    expect(cctvUnaware.tag).not.toMatch(/\bpov\b/);
    expect(cctvUnaware.characters[0].tag).not.toContain('looking at viewer');

    const wipeTears = compose({
      camera: 'pov', viewerId: 'C02', shotSize: 'upper body',
      characters: [girl, boy],
    }, {
      scene: ['upper body', 'outdoors', 'tissue'],
      nl: 'Standing outdoors, she looks up teary-eyed as a single male hand wipes her cheek with a tissue.',
      actors: [
        actor('C01', 'standing', 'teary eyes', 'looking up at viewer'),
        actor('C02', 'head out of frame', 'single male hand', 'holding tissue', "wiping another's eye"),
      ],
    });
    expect(wipeTears.tag).toContain('pov');
    expect(wipeTears.tag).not.toContain('pov hands');
    expect(wipeTears.characters.some(c => c.tag.includes('head out of frame'))).toBe(true);

    const girl2 = { ...girl, id: 'C03', canonical: '小红' };
    const ffm = compose({
      camera: 'pov', viewerId: 'C02', shotSize: 'cowboy shot',
      characters: [girl, girl2],
    }, {
      scene: ['cowboy shot', 'living room'],
      nl: 'Two girls look toward the viewer from the sofa.',
      actors: [
        actor('C01', 'sitting', 'smile', 'looking at viewer'),
        actor('C03', 'sitting', 'blush', 'looking at viewer'),
      ],
    });
    expect(ffm.tag).toContain('2girls, pov');

    const foxEyeGirl = {
      ...girl,
      body: { ...girl.body!, eyes: 'warm amber eyes, tsurime, upturned fox eyes, glossy pupils' },
    };
    const modernRes = compose({ characters: [foxEyeGirl] }, {
      scene: ['upper body', 'classroom'], actors: [actor('C01', 'smiling')],
    });
    expect(modernRes.characters[0].tag).toContain('upturned sharp eyes');
    expect(modernRes.characters[0].tag).not.toContain('fox eyes');

    const kitsuneGirl = {
      ...foxEyeGirl,
      body: { ...foxEyeGirl.body!, extra: 'fox ears, fox tail' },
    };
    const fantasyRes = compose({ characters: [kitsuneGirl] }, {
      scene: ['upper body', 'shrine'], actors: [actor('C01', 'smiling')],
    });
    expect(fantasyRes.characters[0].tag).toContain('upturned fox eyes');
  });
});

describe('v3.5.3 工程评审回归', () => {
  it('只渲染可用英文外貌片段', () => {
    const mixed = {
      ...girl,
      body: { ...girl.body!, eyes: 'brown eyes, 杏眼, amber eyes 琥珀色, x, glossy pupils' },
    };
    const result = compose({ characters: [mixed] });
    expect(result.characters[0].tag).toContain('brown eyes, glossy pupils');
    expect(result.characters[0].tag).not.toMatch(/amber|(?:^|, )x(?:,|$)|[\u4e00-\u9fff]/);
  });

  it.each([
    ['distant view', '', []],
    ['from side', 'Seen from afar, the two figures wait beside a gate.', []],
    ['from side', '', ['walking']],
    ['from side', '', ['running']],
    ['from side', '', ['profile']],
    ['from side', '', ['in background']],
    ['from side', '', ['beside the girl']],
    ['from side', '', ['mutual#holding hands']],
    ['from side', '', ['source#hug']],
  ] as const)('无 viewerId 时保留远景或明确入镜的男角 %#', (scene, nl, motion) => {
    const result = compose({ camera: 'pov', characters: [girl, boy] }, {
      scene: ['pov', scene], nl, actors: [actor('C02', ...motion)],
    }, { nlOn: false });
    expect(result.tag).toContain('1girl, 1boy');
    expect(result.tag.split(', ')).not.toContain('pov');
    expect(result.characters[1]).toMatchObject({ name: boy.canonical });
    expect(result.characters[1].tag).not.toContain('head out of frame');
  });

  it('无 viewerId 时两位对观者互动的角色均留在 POV 中', () => {
    const result = compose({ camera: 'pov', characters: [girl, boy] }, {
      actors: [actor('C01', 'looking at viewer'), actor('C02', 'waving at viewer')],
    });
    expect(result.tag.split(', ')).toContain('pov');
    expect(result.characters.map(c => c.name)).toEqual([girl.canonical, boy.canonical]);
  });

  it('Base 动作使双女旁观镜头切换机位', () => {
    const other = { ...girl, id: 'C03', canonical: '小红' };
    const result = compose({ camera: 'pov', viewerId: 'C09', characters: [girl, other] }, {
      scene: ['holding_hands', 'from side'],
    });
    expect(result.tag.split(', ')).not.toContain('pov');
    expect(result.tag).toContain('from side');
  });

  it('切换机位后按横向位置排序，并将动作锚点上浮到 Base 前排', () => {
    const other = { ...girl, id: 'C03', canonical: '小红' };
    const result = compose({ camera: 'pov', shotSize: 'medium shot', characters: [girl, other] }, {
      scene: ['rain'],
      actors: [actor('C01', 'on right', 'french kiss'), actor('C03', 'on left', 'french kiss')],
    });
    expect(result.characters.map(c => c.name)).toEqual([other.canonical, girl.canonical]);
    expect(result.tag).toBe('2girls, medium shot, french kiss, rain, three-quarter view');
  });

  it('清理未察觉监控下 Base 与角色的标签和 NL，保留手机与写字动作', () => {
    const visual = {
      scene: ['pov', 'security camera view', 'looking_at_viewer'],
      nl: 'She noticed her phone light up. She looks directly into the lens and picks it up.',
      actors: [{ ref: 'C01', motion: ['looking at camera', 'writing'], nl: "She writes at the desk, meeting the viewer's gaze." }],
    };
    const result = compose({ camera: 'pov', viewerId: 'C09' }, visual);
    expect(result.tag).toContain('security camera view');
    expect(result.tag).not.toMatch(/\bpov\b|looking/);
    expect(result.nl).toBe('She noticed her phone light up. She picks it up.');
    expect(result.characters[0].tag).toContain('writing');
    expect(result.characters[0].tag).not.toContain('looking at camera');
    expect(result.characters[0].nl).toBe('She writes at the desk.');
  });

  it.each(['fox_eyes', 'upturned_fox_eyes'])('仅柔化同框人类角色的 %s', eyeShape => {
    const human = { ...girl, body: { ...girl.body!, eyes: 'gold eyes, ' + eyeShape } };
    const kitsune = { ...human, id: 'C03', canonical: '小红' };
    const result = compose({ characters: [human, kitsune] }, {
      scene: ['shrine'],
      actors: [actor('C01', 'smiling'), actor('C03', 'fox_ears')],
    });
    expect(result.characters[0].tag).toContain('upturned sharp eyes');
    expect(result.characters[0].tag).not.toContain(eyeShape);
    expect(result.characters[1].tag).toContain(eyeShape);
  });
});

describe('Hair length and wardrobe visibility', () => {
  it.each([
    ['collarbone', 'medium'], ['shoulder', 'medium'], ['chin', 'short'], ['ear', 'short'],
    ['waist', 'long'], ['hip', 'long'], ['floor', 'long'],
  ])('projects a canonical anchor for %s-length hair', (length, native) => {
    const descriptive = length + '-length hair';
    const canonical = native + ' hair';
    const fixed = 'espresso brown hair, ' + descriptive;
    expect(deriveRenderHair(fixed + ', airy see-through bangs', []).tags)
      .toEqual(['espresso brown hair', descriptive, canonical, 'airy see-through bangs']);
    expect(deriveRenderHair(fixed + ', ' + canonical, []).tags.filter(tag => tag === canonical)).toHaveLength(1);
  });

  it.each(['twintails', 'ponytail', 'bun', 'braid'])('temporarily removes loose tips when adding %s', style => {
    const hair = 'espresso brown hair, collarbone-length hair, flipped ends, airy see-through bangs';
    const body = { ...girl.body!, hair };
    const characters = [{
      ...girl, body, wardrobe: { ...outfit, state: [style, 'curled ends'] },
    }];
    const frame = compose({ characters, shotSize: 'medium shot' }, { actors: [actor('C01', 'straight ends')] });
    expect(frame.characters[0].tag).toContain('collarbone-length hair, medium hair');
    expect(frame.characters[0].tag.split(', ')).toContain(style);
    expect(frame.characters[0].tag).not.toMatch(/(?:flipped|curled|straight) ends|long hair/);
    expect(body.hair).toBe(hair);
    expect(compose({ characters: [{ ...girl, body }] }).characters[0].tag).toContain('flipped ends');
  });

  it.each(['upper body', 'close-up', 'portrait'])('clears off-frame lower undressing cues in %s', shotSize => {
    const wardrobe = mergeWardrobe(undefined, { top: 'red shirt', state: ['bottomless', 'panties down', 'briefs lowered'] }, 1);
    const frame = compose({ characters: [{ ...girl, wardrobe }], shotSize }, {
      scene: ['bottomless', 'briefs lowered'],
      actors: [actor('C01', 'nude below waist', 'naked below waist', 'no underwear', 'looking up')],
    });
    expect(frame.tag).toContain(shotSize);
    expect(frame.tag).not.toMatch(/bottomless|briefs lowered/);
    const { tag } = frame.characters[0];
    expect(tag).toContain('red shirt');
    expect(tag).toContain('looking up');
    expect(tag).not.toMatch(/bottomless|below waist|no underwear|panties down|briefs lowered/);
  });

  it('keeps an intact skirt and projects the missing upper garment explicitly', () => {
    const wardrobe = mergeWardrobe(undefined, { bottom: 'blue skirt', state: ['naked below waist'] }, 1);
    const { tag } = compose({ characters: [{ ...girl, wardrobe }], shotSize: 'cowboy shot' }, {
      actors: [actor('C01', 'bottomless', 'white sailor shirt')],
    }).characters[0];
    expect(tag).toContain('blue skirt, topless');
    expect(tag).not.toMatch(/bottomless|below waist|sailor shirt/);
  });

  it.each(['upper body', 'close-up'])('protects bare coverage under a supporting-male budget in %s', shotSize => {
    const wardrobe = mergeWardrobe(undefined, { mode: 'undress_all' }, 1);
    const body = { ...boy.body!, hair: 'dark copper brown wavy shoulder-length hair, golden streaks, spiky bangs, voluminous hair' };
    const { characters } = compose({ characters: [girl, { ...boy, body, wardrobe }], shotSize }, {
      actors: [actor('C02', 'standing with arms crossed near the window', 'looking down', 'sighing')],
    });
    expect(characters.find(character => character.name === boy.canonical)?.tag).toContain('nude, bare shoulders');
  });

  it('crops wardrobe and motion footwear when framing was omitted and keeps the kneeling pose', () => {
    const wardrobe = mergeWardrobe(undefined, {
      top: 'red shirt', bottom: 'black shorts', legwear: 'white crew socks, dark thighhighs', footwear: 'white sneakers',
    }, 1);
    const { tag } = compose({ characters: [{ ...girl, wardrobe }], shotSize: '' }, {
      scene: ['indoors'], actors: [actor('C01', 'kneeling', 'sitting on heels', 'black loafers', 'short socks')],
    }).characters[0];
    expect(tag).toMatch(/dark thighhighs.*kneeling.*sitting on heels/);
    expect(tag).not.toMatch(/sneakers|loafers|socks/);
  });

  it('drops stale shorts under a towel while preserving explicit layering', () => {
    const wardrobe = mergeWardrobe(undefined, { outer: 'bath towel', bottom: 'blue shorts' }, 1);
    const run = (...motion: string[]) => compose({ characters: [{ ...boy, wardrobe }], shotSize: 'cowboy shot' }, {
      scene: ['bathroom'], actors: [actor('C02', ...motion)],
    }).characters[0].tag;
    expect(run('black trousers')).toContain('bath towel');
    expect(run('black trousers')).not.toMatch(/shorts|trousers/);
    expect(run('wearing bath towel over blue shorts')).toContain('bath towel, blue shorts');
  });

  it('v3.5.8: preserves POV observer intimate lower-body tags instead of stripping male block to solo (F30_0 / F30_5)', () => {
    const nudeGirl = { ...girl, wardrobe: mergeWardrobe(undefined, { mode: 'undress_all' }, 1) };
    const nudeBoy = { ...boy, wardrobe: mergeWardrobe(undefined, { mode: 'undress_all' }, 1) };
    const povOral = compose({ camera: 'pov', viewerId: 'C02', characters: [nudeBoy, nudeGirl], shotSize: 'upper body' }, {
      scene: ['pov', 'from above', 'upper body', 'fellatio', 'bedroom'],
      nl: 'Looking down on the bed, the girl pauses beside his erect penis.',
      actors: [
        actor('C02', 'head out of frame', 'pov crotch', 'erection', 'penis', 'lying on bed'),
        actor('C01', 'on stomach', 'leaning forward', 'source#fellatio', 'looking up at viewer'),
      ],
    });
    expect(povOral.tag).toContain('1boy');
    expect(povOral.tag).toContain('pov crotch');
    expect(povOral.tag).not.toContain('solo');
    const maleOral = povOral.characters.find(c => c.name === boy.canonical)!;
    expect(maleOral).toBeDefined();
    expect(maleOral.tag).toContain('pov crotch');
    expect(maleOral.tag).toContain('penis');

    const povMissionary = compose({ camera: 'pov', viewerId: 'C02', characters: [nudeBoy, nudeGirl], shotSize: 'cowboy shot' }, {
      scene: ['pov', 'from above', 'cowboy shot', 'vaginal', 'missionary', 'bedroom'],
      actors: [
        actor('C02', 'head out of frame', 'pov crotch', 'source#vaginal', 'thrusting hips', 'penis inserted'),
        actor('C01', 'lying on back', 'spread legs', 'target#vaginal', 'looking up at viewer'),
      ],
    });
    const maleMiss = povMissionary.characters.find(c => c.name === boy.canonical)!;
    expect(maleMiss.tag).toContain('pov crotch');
    expect(maleMiss.tag).toContain('penis');
  });

  it('v3.5.8: synthesizes POV male anchor when omitted and anchors third-person cowgirl / clothed handjob without over-stripping bulge frames', () => {
    const nudeGirl = { ...girl, wardrobe: mergeWardrobe(undefined, { mode: 'undress_all' }, 1) };
    const nudeBoy = { ...boy, wardrobe: mergeWardrobe(undefined, { mode: 'undress_all' }, 1) };

    // F20_4: POV handjob where LLM forgot to put C02 into visible
    const povMissingBoy = compose({ camera: 'pov', viewerId: 'C02', characters: [nudeGirl], shotSize: 'upper body' }, {
      scene: ['pov', 'from above', 'upper body', 'study room'],
      nl: 'Looking down, her hand wraps timidly around the wet erect penis in the foreground.',
      actors: [actor('C01', 'sitting on floor', 'handjob', 'holding penis', 'looking at penis')],
    });
    expect(povMissingBoy.tag).toContain('1boy');
    expect(povMissingBoy.tag).toContain('pov crotch');
    expect(povMissingBoy.tag).not.toContain('solo');
    expect(povMissingBoy.characters.some(c => /\bpenis\b/.test(c.tag) && /\bpov crotch\b/.test(c.tag))).toBe(true);

    // F31_4: POV cowgirl where LLM only wrote pov hands
    const povCowgirl = compose({ camera: 'pov', viewerId: 'C02', characters: [nudeGirl, nudeBoy], shotSize: 'cowboy shot' }, {
      scene: ['pov', 'pov hands', 'from below', 'cowboy shot', 'bedroom'],
      actors: [
        actor('C01', 'nude', 'girl on top', 'cowgirl position', 'straddling', 'leaning forward'),
        actor('C02', 'head out of frame', 'pov hands', 'raised hands'),
      ],
    });
    expect(povCowgirl.tag).toContain('cowgirl position');
    expect(povCowgirl.tag).toContain('pov crotch');
    expect(povCowgirl.tag).toContain('penis');
    const povCowgirlMale = povCowgirl.characters.find(c => c.name === boy.canonical)!;
    expect(povCowgirlMale.tag).toContain('pov crotch');
    expect(povCowgirlMale.tag).toContain('penis');
    expect(povCowgirlMale.tag).toContain('lying on back');

    // F11_5: Third-person cowgirl where male had head out of frame without nude/penis
    const tpCowgirl = compose({ camera: 'third_person', characters: [nudeGirl, { ...boy, wardrobe: null }], shotSize: 'medium shot' }, {
      scene: ['medium shot', 'cowgirl position', 'vaginal', 'sex', 'bedroom'],
      actors: [
        actor('C01', 'nude', 'straddling', 'girl on top', 'source#sex'),
        actor('C02', 'head out of frame', 'lying on back', 'target#sex', "hands on another's hips"),
      ],
    });
    expect(tpCowgirl.tag).toContain('penis');
    const tpMale = tpCowgirl.characters.find(c => c.name === boy.canonical)!;
    expect(tpMale.tag).toContain('nude');
    expect(tpMale.tag).toContain('penis');
    expect(tpMale.tag).toContain('faceless male');

    // F27_5: Clothed shorts-open handjob keeps shorts pulled open and adds penis without forcing nude
    const clothedHandjob = compose({ camera: 'third_person', characters: [girl, { ...boy, wardrobe: null }], shotSize: 'cowboy shot' }, {
      scene: ['from side', 'cowboy shot', 'handjob', 'tennis court'],
      actors: [
        actor('C01', 'source#handjob', 'reaching into pants'),
        actor('C02', 'profile', 'target#handjob', 'shorts pulled open'),
      ],
    });
    const hjMale = clothedHandjob.characters.find(c => c.name === boy.canonical)!;
    expect(hjMale.tag).toContain('shorts pulled open');
    expect(hjMale.tag).toContain('penis');
    expect(hjMale.tag).not.toContain('nude');

    // F14_4: Clothed bulge frame must NOT inject exposed penis
    const bulgeFrame = compose({ camera: 'pov', viewerId: 'C02', characters: [girl], shotSize: 'upper body' }, {
      scene: ['pov', 'upper body', 'study room'],
      nl: 'She stares down in shock at the prominent shorts bulge.',
      actors: [actor('C01', 'sitting', 'wide eyes', 'looking down', 'shocked')],
    });
    expect(bulgeFrame.tag).toContain('solo');
    expect(bulgeFrame.tag).not.toContain('penis');
  });
});

it('keeps translated positive hair weights when a native length is already present', () => {
  const characters = [{ ...girl, body: { ...girl.body!, hair: 'long straight hair' } }];
  const tag = 'girl, 1.3::long hair, straight hair::, waving';
  const projected = projectTranslatedCast({ ...snapshot, characters }, 'upper body',
    [{ name: girl.canonical, tag: tag + ', short hair', nl: '' }], options.resolveRef);
  expect(projected.characters[0].tag).toBe(tag);
});
it.each(['short hair', 'straight hair'])('restores locked length over %s', translated => {
  const characters = [{ ...girl, body: { ...girl.body!, hair: 'long straight hair' } }];
  const frame = projectTranslatedCast({ ...snapshot, characters }, 'upper body',
    [{ name: girl.canonical, tag: 'girl, ' + translated, nl: '' }], options.resolveRef);
  expect(frame.characters[0].tag).toContain('long hair');
  expect(frame.characters[0].tag).not.toContain('short hair');
});

it('isolates lower focus per actor and keeps jacket details', () => {
  const frame = projectTranslatedCast({ ...snapshot, characters: [girl, boy] }, 'upper body, wet leggings', [
    { name: girl.canonical, tag: 'girl, wet leggings, unzipped jacket', nl: '' },
    { name: boy.canonical, tag: 'boy, wet sweatpants', nl: 'crotch focus' },
  ], options.resolveRef);
  expect(frame.base).not.toContain('wet leggings');
  expect(frame.characters[0].tag).not.toContain('wet leggings');
  expect(frame.characters[0].tag).toContain('unzipped jacket');
  expect(frame.characters[1].tag).toContain('wet sweatpants');
});

it('normalizes split underwater aliases into frameIntent framing arbitration without misclassifying full underwater view', () => {
  const swimsuitGirl = {
    ...girl,
    wardrobe: { ...girl.wardrobe!, top: 'white bikini top', bottom: 'blue bikini bottom', dress: '', outer: '', innerwear: '' },
  };
  const single = compose(
    { camera: 'third_person', characters: [swimsuitGirl, boy], shotSize: 'medium close-up' },
    {
      scene: ['medium close-up', 'underwater view edge', 'swimming pool'],
      actors: [
        actor('C01', 'partially submerged', 'source#handjob'),
        actor('C02', 'partially submerged', 'target#handjob'),
      ],
    },
  );
  expect(single.tag).toContain('partially underwater shot');
  expect(single.tag).toContain('caustics');
  expect(single.tag).toContain('cowboy shot');
  expect(single.tag).not.toContain('medium close-up');
  expect(single.characters[0].tag).toContain('blue bikini bottom');

  const dual = projectTranslatedCast(
    { ...snapshot, characters: [swimsuitGirl, boy], shotSize: 'medium close-up' },
    'medium close-up, underwater view edge, swimming pool',
    [
      { name: swimsuitGirl.canonical, tag: 'girl, white bikini top, partially submerged, source#handjob', nl: '' },
      { name: boy.canonical, tag: 'boy, partially submerged, target#handjob', nl: '' },
    ],
    options.resolveRef,
  );
  expect(dual.framing).toBe('cowboy shot');
  expect(dual.base).toContain('partially underwater shot');
  expect(dual.base).toContain('caustics');
  expect(dual.base).toContain('cowboy shot');
  expect(dual.characters[0].tag).toContain('blue bikini bottom');

  // Full underwater view must NOT be forced into partially underwater shot
  const fullUnderwater = compose(
    { camera: 'third_person', characters: [swimsuitGirl], shotSize: 'upper body' },
    { scene: ['upper body', 'underwater view', 'swimming pool'], actors: [actor('C01', 'swimming')] },
  );
  expect(fullUnderwater.tag).toContain('underwater view');
  expect(fullUnderwater.tag).not.toContain('partially underwater shot');
});

it('does not force lying on back when cowgirl male actor already has sitting posture', () => {
  const sittingCowgirl = compose(
    { camera: 'third_person', characters: [girl, { ...boy, wardrobe: null }], shotSize: 'cowboy shot' },
    {
      scene: ['cowboy shot', 'cowgirl position', 'sex', 'sofa'],
      actors: [
        actor('C01', 'nude', 'straddling', 'source#sex'),
        actor('C02', 'sitting', 'head out of frame', 'nude', 'target#sex'),
      ],
    },
  );
  const male = sittingCowgirl.characters.find(c => c.name === boy.canonical)!;
  expect(male.tag).toContain('sitting');
  expect(male.tag).not.toContain('lying on back');
});

it('单双棒均规范化完整角色且隐藏遮挡眼部', () => {
  const one = compose({}, { actors: [actor('C01', 'raising hand', 'covering eyes', 'looking at viewer')] });
  const two = projectTranslatedCast(snapshot, 'upper body', [
    { name: girl.canonical, tag: 'girl, raising hand, covering eyes, gold eyes, looking at viewer', nl: '' },
  ], options.resolveRef);
  for (const frame of [one, two]) {
    expect(frame.characters[0].tag).toContain('hand up, arm up');
    expect(frame.characters[0].tag).toContain('covering eyes');
    expect(frame.characters[0].tag).not.toMatch(/gold eyes|looking at/);
  }
});

it('POV 单主体与前景单手分级提拔', () => {
  const base = '1girl, pov, upper body, rain';
  const subject = { tag: 'girl, 1.2::shushing::, finger to mouth' };
  expect(promoteActionAnchors(base, [subject])).toBe('1girl, pov, upper body, 1.2::shushing::, finger to mouth, rain');
  expect(promoteActionAnchors(base, [subject, { tag: 'head out of frame, one hand, waving' }]))
    .toBe('1girl, pov, upper body, 1.2::shushing::, rain');
  for (const tag of ['head out of frame, both hands', 'head out of frame, lower body only', 'girl, waving']) {
    expect(promoteActionAnchors(base, [subject, { tag }])).toBe(base);
  }
});

it('孤儿显示名只影响渲染副本', () => {
  const orphan = { id: 'C02', canonical: 'C02', gender: 'boy', body: null, wardrobe: null } as const;
  const result = compose({ characters: [orphan] }, { actors: [actor('C02', 'reading')] });
  expect(result.characters[0].name).toBe('未登记人物甲');
  expect(result.characters[0].tag).toContain('average build');
  expect(orphan.canonical).toBe('C02');
  expect(compose({ characters: [orphan] }, { actors: [actor('C02', 'reading')] },
    { identityFor: () => ({ canonical: '林川', aliases: [] }) }).characters[0].name).toBe('林川');
});

it('双棒按原始快照顺序分配显示名并避开重名，观察者不补体型', () => {
  const people = ['C01', 'W2', '未登记人物甲'].map((canonical, i) => ({
    ...girl, id: 'C0' + (i + 1), canonical, body: null, wardrobe: null,
  }));
  const characters = [
    { name: 'W2', tag: 'girl, head out of frame, one hand', nl: '' },
    { name: 'C01', tag: 'girl, athletic build', nl: '' },
    { name: '未登记人物甲', tag: 'girl', nl: '' },
  ];
  const result = finalizeTranslatedCast({ tag: 'pov', nl: '', characters }, { ...snapshot, characters: people },
    options.resolveRef, undefined, 'upper body');
  expect(result.characters.map(c => c.name)).toEqual(['未登记人物丙', '未登记人物乙', '未登记人物甲']);
  expect(result.characters.map(c => c.tag)).toEqual(characters.map(c => c.tag));
});

it('单棒视线反证和自反动作均不丢失', () => {
  const frame = compose({}, { actors: [actor('C01', 'covering eyes', 'peeking through fingers', 'biting own arm')] });
  expect(frame.characters[0].tag).toContain('gold eyes');
  expect(frame.characters[0].tag).toContain('biting own arm');
  expect(frame.characters[0].tag).not.toMatch(/(?:source|target)#/);
});

it('v3.6.3: 厕所马桶与沙发坐姿女上位不强塞 lying on back，且支持 covering nose 提拔', () => {
  const nudeGirl = { ...girl, wardrobe: null };
  const toiletCowgirl = compose(
    { camera: 'pov', viewerId: 'C02', characters: [nudeGirl, { ...boy, wardrobe: null }], action: '在马桶上坐姿女上位' },
    {
      scene: ['pov', 'cowboy shot', 'public restroom', 'toilet stall', 'toilet', 'cowgirl position', 'sex', 'vaginal'],
      nl: 'First-person view from the toilet seat as she straddles him.',
      actors: [
        actor('C01', 'straddling', 'cowgirl position', 'mutual#sex', 'mutual#vaginal'),
        actor('C02', 'head out of frame', 'pov crotch', 'pov hands', 'penis', 'mutual#sex', 'mutual#vaginal'),
      ],
    },
  );
  const male = toiletCowgirl.characters.find(c => c.name === boy.canonical)!;
  expect(male.tag).toContain('pov crotch');
  expect(male.tag).toContain('penis');
  expect(male.tag).not.toContain('lying on back');

  const sofaCowgirl = compose(
    { camera: 'third_person', characters: [nudeGirl, { ...boy, wardrobe: null }] },
    {
      scene: ['cowboy shot', 'living room', 'sofa', 'cowgirl position', 'sex', 'vaginal'],
      nl: 'Seated on the living room sofa as she rides him.',
      actors: [
        actor('C01', 'straddling', 'cowgirl position', 'mutual#sex', 'mutual#vaginal'),
        actor('C02', 'head out of frame', 'penis', 'mutual#sex', 'mutual#vaginal'),
      ],
    },
  );
  const sofaMale = sofaCowgirl.characters.find(c => c.name === boy.canonical)!;
  expect(sofaMale.tag).toContain('sitting');
  expect(sofaMale.tag).not.toContain('lying on back');

  expect(promoteActionAnchors('1girl, solo, pov, upper body, entryway', [{ tag: 'girl, covering nose, frown' }]))
    .toBe('1girl, solo, pov, upper body, covering nose, entryway');
});

it('v3.6.5: 临时双马尾/散发写在 motion 中时单帧无损覆盖锁定高马尾，保留发色发长且不篡改 body 档案', () => {
  const ponytailGirl = {
    ...girl,
    body: {
      hair: 'black hair, long straight hair, high ponytail, blunt bangs',
      eyes: 'amber eyes, almond eyes',
      body: 'young woman, fair skin, slender build, modest breasts',
      extra: 'red hair ribbon',
      source: 'explicit' as const,
      updatedAtFloor: 1,
    },
    wardrobe: mergeWardrobe(undefined, { dress: 'light blue pleated sundress' }, 28),
  };
  const originalHair = ponytailGirl.body.hair;
  const frame = compose(
    { camera: 'pov', viewerId: 'C02', characters: [ponytailGirl], shotSize: 'cowboy shot', action: '她今天在家特地扎着双马尾，站在房间里微笑回望' },
    {
      scene: ['pov', 'cowboy shot', 'bedroom', 'daylight', 'smiling'],
      nl: 'In the bedroom, she smiles toward the viewer with her hair tied in twin tails.',
      actors: [actor('C01', 'twintails', 'standing', 'smile', 'looking at viewer')],
    },
  );
  const tag = frame.characters[0].tag;
  expect(tag).toContain('black hair');
  expect(tag).toContain('long straight hair');
  expect(tag).toContain('twintails');
  expect(tag).not.toContain('high ponytail');
  expect(tag).toContain('light blue pleated sundress');
  expect(ponytailGirl.body.hair).toBe(originalHair);
});
describe('双流水线当镜事实', () => {
  function both(shot: Partial<ShotSnapshot>, scene: string[], first: string[], second: string[] = []) {
    const input = { ...snapshot, ...shot };
    const single = compose(input, { scene, actors: [actor('C01', ...first), actor('C02', ...second)] });
    const projected = projectTranslatedCast(input, scene.join(', '), input.characters.map(person => ({
      name: person.canonical, tag: [person.gender, ...(person.id === 'C01' ? first : second)].join(', '), nl: '',
    })), options.resolveRef);
    const deep = lintAndFixFrame(projected.base, '', projected.characters, input.size, {
      viewerId: input.viewerId, observerProjection: projected.observerProjection,
    });
    return [single, deep];
  }
  const pov = { camera: 'pov' as const, viewerId: boy.id, characters: [girl, boy] };
  it.each(['wet trousers', 'tight underwear', 'damp shorts', 'pants down', 'lowered pants', 'unzipped', 'bulge', 'waistband', 'trouser leg'])(
    '前景保留 %s 和当镜站姿，不补身体或固定外貌', cue => {
      for (const frame of both(pov, ['pov'], [], ['standing', cue, 'black pants', 'black hair', 'brown eyes', 'round face'])) {
        const observer = frame.characters.find(c => c.name === boy.canonical)!;
        expect(observer.tag).toContain(cue);
        expect(observer.tag).toContain('standing');
        expect(observer.tag).not.toMatch(/arms|pov hands|hair|eyes|face|black pants|green shirt|penis/);
      }
    });
  it('手臂入镜保留坐姿，不泄漏整套衣物', () => {
    for (const frame of both(pov, ['pov'], [], ['sitting', 'pov hands', 'black pants', 'green shirt'])) {
      const observer = frame.characters.find(c => c.name === boy.canonical)!;
      expect(observer.tag).toContain('sitting');
      expect(observer.tag).not.toMatch(/black pants|green shirt/);
    }
  });
  it('提问镜头给单手留出空间，普通挥手不扩景', () => {
    for (const action of ['举手发言', '举手挥手']) {
      for (const frame of both({ action }, ['classroom', 'upper body'], ['hand up'])) {
        expect(frame.tag).toContain(action.includes('发言') ? 'medium shot' : 'upper body');
      }
    }
  });
  it('仅姿势、普通裤子及头部出框不独立入镜', () => {
    for (const frame of both(pov, ['pov'], [], ['sitting', 'black pants', 'head out of frame'])) {
      expect(frame.characters).toHaveLength(1);
      expect(frame.tag).not.toContain('1boy');
    }
  });
  it('俯视跪姿只保留核心瞳色，不补视线或提拔跪姿', () => {
    const person = { ...girl, body: { ...girl.body!, eyes: 'emerald green eyes, sharp eyes, eye highlights' } };
    for (const frame of both({ characters: [person] }, ['from behind', 'high angle'], ['kneeling', 'sharp eyes', 'eye highlights', 'school bow tie', 'brooch'])) {
      expect(frame.characters[0].tag).toContain('emerald green eyes');
      expect(frame.characters[0].tag).not.toMatch(/looking back|looking at viewer|sharp eyes|eye highlights|bow tie|brooch/);
      expect(frame.tag).not.toContain('kneeling');
    }
  });
  it('高俯视有闭眼证据时保留闭眼动作，去除瞳色与高光', () => {
    for (const frame of both({}, ['from behind', 'from above'], ['kneeling', 'gold eyes', 'closed eyes', 'eye highlights'])) {
      expect(frame.characters[0].tag).toContain('closed eyes');
      expect(frame.characters[0].tag).not.toMatch(/gold eyes|eye highlights/);
    }
  });
  it('持有者获得具体包名', () => {
    for (const frame of both({ characters: [girl, boy] }, ['lunch bag'], ['holding bag'])) {
      expect(frame.tag).not.toContain('lunch bag');
      expect(frame.characters[0].tag).toContain('holding lunch bag');
      expect(frame.characters[1].tag).not.toContain('bag');
    }
  });
  it('矛盾开合按角色清理', () => {
    const clothes = (outer: string) => mergeWardrobe(undefined, { outer, state: ['open jacket'] }, 1);
    const characters = [{ ...girl, wardrobe: clothes('cream pullover sweater vest') }, { ...boy, wardrobe: clothes('green cardigan') }];
    for (const frame of both({ characters }, [], ['open sweater vest', 'open cardigan', 'open vest'], ['open cardigan'])) {
      expect(frame.characters[0].tag).not.toMatch(/open /);
      expect(frame.characters[1].tag).toContain('open cardigan');
    }
  });
  it('分镜被褥不改变档案，掀被后重新可见', () => {
    const wardrobe = mergeWardrobe(undefined, { top: 'white shirt', bottom: 'blue jeans', accessory: 'black belt' }, 1);
    const shot = { characters: [{ ...girl, wardrobe }], shotSize: 'full body' };
    for (const action of ['under covers', 'under covers, lifting blanket']) {
      for (const frame of both({ ...shot, action }, ['full body'], ['blue jeans', 'black belt'])) {
        expect(frame.characters[0].tag.includes('blue jeans')).toBe(action.includes('lifting'));
        if (!action.includes('lifting')) expect(frame.characters[0].tag).not.toContain('belt');
      }
    }
    expect(wardrobe.bottom).toBe('blue jeans');
  });
});
