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
  mergeBodySlotPreservingDims,
} from './appearancePool';
import { V3StoryStore, cleanBodyFragments } from './storyStore';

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
