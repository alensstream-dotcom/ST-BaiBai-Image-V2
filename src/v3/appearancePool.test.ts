import { describe, expect, it } from 'vitest';
import {
  BANGS_STYLES,
  BODY_BUILDS,
  EYE_COLORS_FANTASY,
  EYE_COLORS_MODERN,
  EYE_SHAPES,
  FACE_AND_JEWELRY_EXTRAS,
  FACE_SHAPES,
  HAIR_ACCESSORIES,
  HAIR_COLORS_FANTASY,
  HAIR_COLORS_MODERN,
  HAIR_STYLES,
  PUPIL_STYLES,
  SKIN_TONES,
  buildAppearanceDiversityGuide,
  explicitHairLength,
  hairLength,
  inferTiedHairAnchor,
  mergeBodySlotPreservingDims,
} from './appearancePool';
import { V3StoryStore, cleanBodyFragments } from './storyStore';

it.each([
  ['collarbone-length hair', 'medium'], ['shoulder_length wavy bob cut', 'medium'],
  ['medium hair', 'medium'], ['medium wavy hair', 'medium'], ['pixie cut, long bangs', 'short'],
  ['chin-length bob', 'short'], ['waist-length', 'long'], ['long curly hair', 'long'],
  ['windblown hair', undefined],
] as const)('三档发长 %s', (hair, length) => expect(hairLength(hair)).toBe(length));

describe('扎发渲染发长锚点', () => {
  it('五条模板追加对应长度，维持现有长度桶和轮廓', () => {
    const templates = [
      ['neat low hair bun, sleek updo', 'medium', 'bun'], ['messy high bun, loose hair strands', 'medium', 'bun'],
      ['double buns, symmetrical hair buns', 'medium', 'bun'], ['single side bun, asymmetrical updo', 'medium', 'bun'],
      ['crown braid, braided updo', 'long', 'braid'],
    ];
    for (const [style, length, silhouette] of templates) {
      expect(HAIR_STYLES.find(item => item.tag.startsWith(style))).toMatchObject({ tag: style + ', ' + length + ' hair', length, silhouette });
    }
  });

  it('识别明确整体长度及混合发型', () => {
    for (const [tag, length] of [
      ['very short hair', 'short'], ['short hair', 'short'], ['very long hair', 'long'], ['extra long hair', 'long'],
      ['1.2::shoulder_length dark hair::', 'medium'], ['chin-length hair', 'short'], ['collarbone-length hair', 'medium'],
      ['waist-length hair', 'long'], ['hip-length hair', 'long'], ['bob cut', 'short'], ['pixie cut', 'short'],
      ['水母头', 'long'], ['jellyfish cut, short outer hair, long inner hair', 'long'],
    ] as const) expect(explicitHairLength(tag)).toBe(length);
  });

  it('局部刘海、鬓发和发丝不充当整体长度', () => {
    for (const part of ['long side bangs', 'short choppy bangs', 'medium parted bangs', 'long sidelocks', 'very long hair strands', 'medium brown hair']) {
      expect(explicitHairLength(part)).toBeUndefined();
      expect(inferTiedHairAnchor([part, 'side ponytail'])?.tag).toBe('medium hair');
    }
  });

  it('扎发匹配优先采用完整词组', () => {
    for (const [tag, length] of [
      ['braided updo', 'long'], ['crown braid', 'long'], ['half updo', 'long'], ['half-up hair', 'long'],
      ['side ponytail', 'medium'], ['low twintails', 'medium'], ['high ponytail', 'long'], ['loose low ponytail', 'long'],
      ['bubble ponytail', 'long'], ['high twintails', 'long'], ['single braid', 'long'], ['twin braids', 'long'],
      ['side braid', 'long'], ['hair bun', 'medium'], ['low bun', 'medium'], ['double buns', 'medium'], ['asymmetrical updo', 'medium'],
    ] as const) expect(inferTiedHairAnchor([tag])).toEqual({ length, tag: length + ' hair', inferred: true });
  });

  it('任何显式长度优先，套叠发型和纯发饰不推断', () => {
    for (const tags of [
      ['high ponytail', 'very long hair'], ['bun', 'short hair'], ['jellyfish cut', 'braided updo'],
      ['long inner hair', 'short outer hair', 'ponytail'], ['hairpin', 'ribbon', 'scrunchie', 'ponytail ribbon'],
    ]) expect(inferTiedHairAnchor(tags)).toBeUndefined();
  });
});

describe('日漫 8 维女性外貌特征库与动态防撞脸池', () => {
  it('涵盖全部 8 大维度且无临时辅具或脏词污染', () => {
    expect(HAIR_COLORS_MODERN.length).toBeGreaterThanOrEqual(10);
    expect(HAIR_COLORS_FANTASY.length).toBeGreaterThanOrEqual(12);
    expect(HAIR_STYLES.length).toBeGreaterThanOrEqual(24);
    expect(BANGS_STYLES.length).toBeGreaterThanOrEqual(10);
    expect(EYE_COLORS_MODERN.length).toBeGreaterThanOrEqual(8);
    expect(EYE_COLORS_FANTASY.length).toBeGreaterThanOrEqual(10);
    expect(EYE_SHAPES.length).toBeGreaterThanOrEqual(8);
    expect(PUPIL_STYLES.length).toBeGreaterThanOrEqual(12);
    expect(SKIN_TONES.length).toBeGreaterThanOrEqual(8);
    expect(FACE_SHAPES.length).toBeGreaterThanOrEqual(8);
    expect(BODY_BUILDS.length).toBeGreaterThanOrEqual(10);
    expect(HAIR_ACCESSORIES.length).toBeGreaterThanOrEqual(16);
    expect(FACE_AND_JEWELRY_EXTRAS.length).toBeGreaterThanOrEqual(16);

    // 确认包含用户特别点名的日漫关键特征：心形瞳、结晶环状瞳、星形瞳、运动小麦肤、姬发、双螺旋、狼尾
    const pupils = PUPIL_STYLES.map(p => p.tag).join(' | ');
    expect(pupils).toContain('heart-shaped pupils');
    expect(pupils).toContain('star-shaped pupils');
    expect(pupils).toContain('crystalline irises');
    expect(SKIN_TONES.map(s => s.tag).join(' | ')).toContain('athletic tanned skin');
    expect(HAIR_STYLES.map(s => s.tag).join(' | ')).toContain('hime cut');
    expect(HAIR_STYLES.map(s => s.tag).join(' | ')).toContain('wolf cut');
    expect(HAIR_STYLES.map(s => s.tag).join(' | ')).toContain('twin drills');

    const allTags = [
      ...HAIR_COLORS_MODERN, ...HAIR_COLORS_FANTASY, ...HAIR_STYLES, ...BANGS_STYLES,
      ...EYE_COLORS_MODERN, ...EYE_COLORS_FANTASY, ...EYE_SHAPES, ...PUPIL_STYLES,
      ...SKIN_TONES, ...FACE_SHAPES, ...BODY_BUILDS, ...HAIR_ACCESSORIES, ...FACE_AND_JEWELRY_EXTRAS,
    ].map(t => t.tag).join(' | ');
    expect(allTags).not.toMatch(/bandage|crutch|plaster|backpack|handbag|nurse|teacher/i);
    // 人类眼型池不含动物名（fox/cat），防止 NAI 4.5 在现代角色上幻觉狐耳/猫耳
    expect(EYE_SHAPES.map(e => e.tag).join(' | ')).not.toMatch(/\b(?:fox|cat|doe)\b/i);
  });

  it('同世界 14 位女角均完整列出多维指纹，并自动过滤已占用特征', () => {
    const store = new V3StoryStore();
    store.applyStage1Delta(1, {
      world: { id: 'W1', name: '星光学院', era: 'modern' },
      identityUpdates: Array.from({ length: 14 }, (_, i) => ({
        id: `C${String(i + 1).padStart(2, '0')}`,
        canonical: `女角${i + 1}号`,
        gender: 'girl' as const,
        body: {
          hair: `${HAIR_COLORS_MODERN[i % HAIR_COLORS_MODERN.length].tag}, ${HAIR_STYLES[i].tag}, ${BANGS_STYLES[i % BANGS_STYLES.length].tag}`,
          eyes: `${EYE_COLORS_MODERN[i % EYE_COLORS_MODERN.length].tag}, ${EYE_SHAPES[i % EYE_SHAPES.length].tag}, ${PUPIL_STYLES[i % PUPIL_STYLES.length].tag}`,
          body: `young woman, ${SKIN_TONES[i % SKIN_TONES.length].tag}, ${FACE_SHAPES[i % FACE_SHAPES.length].tag}, ${BODY_BUILDS[i % BODY_BUILDS.length].tag}`,
          extra: `${HAIR_ACCESSORIES[i].tag}, ${FACE_AND_JEWELRY_EXTRAS[i].tag}`,
          source: 'explicit' as const,
        },
      })),
    });

    const guide = store.buildAppearanceGuide('W1', '新的社团成员推开门走了进来');
    expect(guide).toContain('W1 共 14 位');
    // 14 位全部完整展示，不再被 180 字截断
    for (let i = 1; i <= 14; i++) {
      expect(guide).toContain(`C${String(i).padStart(2, '0')} 女角${i}号`);
    }
    // 14 位之后建议池优先推未用过的发型与发饰（索引 14+）
    const suggestionSection = guide.split('【新女角 8 维未占用特征建议池')[1] ?? '';
    expect(suggestionSection).not.toContain('hime cut');
    expect(suggestionSection).not.toContain('red silk ribbon hair clip');
    // 肤色建议池同时保底白皙与小麦/阳光系
    expect(suggestionSection).toMatch(/skin/);
    expect(suggestionSection).toContain('瞳孔样式:');
  });

  it('首楼空世界时仍输出完整 8 维建议池，辅助首次零留白建档', () => {
    const guide = buildAppearanceDiversityGuide({
      identities: new Map(),
      bodies: new Map(),
      worldId: '',
      targetText: '林知夏在活动室整理海报。',
    });
    expect(guide).not.toContain('同世界已建档女角外貌总表');
    expect(guide).toContain('新女角 8 维未占用特征建议池');
    expect(guide).toContain('- 发色:');
    expect(guide).toContain('- 发型(短/中/长):');
    expect(guide).toContain('- 瞳孔样式:');
    expect(guide).toContain('- 肤色:');
    expect(guide).toContain('- 常驻发饰:');
    expect(guide).toContain('- 面饰/首饰:');
  });

  it('inferred -> explicit 维度级合并：替换原文揭晓的冲突维度，保留未提的已填维度', () => {
    const mergedHair = mergeBodySlotPreservingDims(
      'dark brown hair, sleek short bob cut, airy see-through bangs',
      'light tea-brown hair, wavy shoulder-length hair',
      'hair',
    );
    expect(mergedHair).toContain('light tea-brown hair');
    expect(mergedHair).toContain('wavy shoulder-length hair');
    expect(mergedHair).toContain('airy see-through bangs');
    expect(mergedHair).not.toContain('dark brown hair');
    expect(mergedHair).not.toContain('sleek short bob cut');

    const mergedEyes = mergeBodySlotPreservingDims(
      'dark brown eyes, large round doe eyes, clear glossy pupils',
      'warm amber eyes, sharp almond-shaped eyes',
      'eyes',
    );
    expect(mergedEyes).toContain('warm amber eyes');
    expect(mergedEyes).toContain('sharp almond-shaped eyes');
    expect(mergedEyes).toContain('clear glossy pupils');
    expect(mergedEyes).not.toContain('dark brown eyes');
    expect(mergedEyes).not.toContain('large round doe eyes');

    const mergedExtra = mergeBodySlotPreservingDims(
      'small pearl hairpin, beauty mark under left eye, thin-framed rectangular glasses',
      'round gold-rimmed glasses',
      'extra',
    );
    expect(mergedExtra).toContain('round gold-rimmed glasses');
    expect(mergedExtra).toContain('small pearl hairpin');
    expect(mergedExtra).toContain('beauty mark under left eye');
    expect(mergedExtra).not.toContain('thin-framed rectangular glasses');
  });

  it('池中全部 body/extra 特征都能完整通过 cleanBodyFragments 过滤，零误杀', () => {
    const bodyAndExtraPools = [
      ...SKIN_TONES,
      ...FACE_SHAPES,
      ...BODY_BUILDS,
      ...HAIR_ACCESSORIES,
      ...FACE_AND_JEWELRY_EXTRAS,
    ];
    for (const item of bodyAndExtraPools) {
      const cleaned = cleanBodyFragments(item.tag).join(', ');
      expect(cleaned, `被 cleanBodyFragments 误杀或截断: ${item.tag}`).toBe(item.tag);
    }
  });

  it.each([
    ['cat-like eyes', 'expressive bright eyes'],
    ['fox_eyes', 'upturned sharp eyes'],
    ['large round doe eyes', 'large round eyes'],
  ])('用 %s 的新词替换旧眼型并保留瞳色和瞳孔', (oldShape, newShape) => {
    expect(mergeBodySlotPreservingDims('brown eyes, ' + oldShape + ', glossy pupils', newShape, 'eyes'))
      .toBe(newShape + ', brown eyes, glossy pupils');
  });

  it('人物外貌特征不受世界观时代限制：现代日常首楼同样平等开放亮眼发色、瞳色与日漫瞳孔', () => {
    const guide = buildAppearanceDiversityGuide({
      identities: new Map(),
      bodies: new Map(),
      world: { id: 'W1', name: '现代都市', era: 'modern', dressCode: '现代日常装', summary: '' },
      worldId: 'W1',
      targetText: '周一清晨，她拎着早餐走进写字楼电梯。',
    });
    expect(guide).toContain('不受世界观时代限制');
    const hairLine = guide.split('\n').find(l => l.startsWith('- 发色:')) ?? '';
    const eyeLine = guide.split('\n').find(l => l.startsWith('- 瞳色:')) ?? '';
    // 现代首楼同样推送 3 自然 + 3 二次元发色、2 自然 + 3 二次元瞳色
    expect(hairLine.split(' / ').length).toBe(6);
    expect(eyeLine.split(' / ').length).toBe(5);
    const hasFantasyHair = HAIR_COLORS_FANTASY.some(t => hairLine.includes(t.tag));
    const hasFantasyEye = EYE_COLORS_FANTASY.some(t => eyeLine.includes(t.tag));
    expect(hasFantasyHair).toBe(true);
    expect(hasFantasyEye).toBe(true);
  });
});

describe('按世界与视觉分组计算饱和度', () => {
  function guide(hairs: string[], worldId = 'W1') {
    return buildAppearanceDiversityGuide({
      worldId,
      identities: new Map(hairs.map((_, i) => [String(i), {
        id: String(i), canonical: 'Name' + i, aliases: [], notes: '', gender: 'girl' as const,
      }])),
      bodies: new Map(hairs.map((hair, i) => [i + '@W1', {
        hair, eyes: i < 7 ? 'brown eyes, glossy pupils, natural eye highlights' : 'heart-shaped pupils',
        body: 'fair skin', extra: '', source: i % 2 ? 'inferred' as const : 'explicit' as const,
      }])),
    });
  }
  const line = (text: string, key: string) => text.split('\n').find(l => l.startsWith('- ' + key + ':'))!;

  it('十人含九种暗发、十长发、十白肤、七普通瞳，隐藏整组而不删档', () => {
    const hairs = ['black', 'charcoal', 'tea-black', 'espresso', 'dark brown', 'chestnut',
      'ash brown', 'deep navy', 'dark chocolate', 'pink'].map(color => color + ' hair, long hair, high ponytail');
    const text = guide(hairs);
    expect(text).toContain('共 10 位');
    expect(text).toContain('Name0 (explicit): black hair, long hair');
    expect(text).toContain('Name9 (inferred)');
    expect(text).toContain('原文已写绝对优先；已隐藏饱和项：深色发、长发、白皙肤色、普通瞳孔');
    expect(line(text, '发色')).not.toMatch(/black|charcoal|espresso|dark|chestnut|ash brown|navy|wine/);
    expect(line(text, '发色')).toMatch(/hair/);
    expect(line(text, '发型(短/中/长)')).not.toMatch(/long|waist-length|ponytail|hime cut/);
    expect(line(text, '发型(短/中/长)')).toContain('short');
    expect(line(text, '肤色')).not.toMatch(/fair|porcelain|ivory/);
    expect(line(text, '瞳孔样式')).not.toMatch(/glossy|eye highlights/);
  });

  it('layered 不占 red，真红发占用，复数同义词仅计一人', () => {
    expect(line(guide(['layered hair', 'medium hair']), '发色')).toContain('crimson red hair');
    expect(line(guide(['red hair', 'medium hair']), '发色')).not.toContain('crimson red hair');
    expect(guide(['black hair, charcoal black hair', 'pink hair', 'silver hair'])).not.toContain('深色发');
  });

  it('跨世界完全隔离，24 人之后仍保留完整名单', () => {
    const hairs = Array(26).fill('dark brown hair, long hair');
    expect(guide(hairs, 'W2')).toEqual(guide([], 'W2'));
    expect(guide(hairs)).toContain('Name0 (explicit)');
    expect(guide(hairs)).toContain('Name25 (inferred)');
  });

  it('十人时四个暗色或马尾、五个长发才饱和，单一发型分组独立于长度', () => {
    const hair = (dark: number, long: number) => Array.from({ length: 10 }, (_, i) =>
      (i < dark ? 'black hair, high ponytail' : 'pink hair') + (i < long ? ', long hair' : ', medium hair'));
    const below = guide(hair(3, 4));
    expect(below).not.toContain('深色发');
    expect(line(below, '发型(短/中/长)')).toMatch(/long|waist-length/);
    const at = guide(hair(4, 4));
    expect(at).toContain('深色发');
    expect(line(at, '发型(短/中/长)')).not.toContain('ponytail');
    expect(line(at, '发型(短/中/长)')).toMatch(/long|waist-length/);
    expect(line(guide(hair(4, 5)), '发型(短/中/长)')).not.toMatch(/long|waist-length/);
  });
});
