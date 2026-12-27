import { describe, expect, it } from 'vitest';
import { composeFrameFromSnapshot } from './composer';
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

describe('本地组装 Base、锚点及画幅', () => {
  it.each([
    [[girl], '1girl, solo'], [[boy], '1boy, solo'], [[girl, boy], '1girl, 1boy, hetero, girl focus'],
    [[girl, girl], '2girls'], [[girl, boy, girl], '2girls, 1boy'], [[girl, girl, girl], '3girls'],
    [[boy, boy], '2boys'],
  ] as const)('按可见角色补齐人数 %#', (characters, expected) => {
    expect(compose({ characters: [...characters] }).tag).toBe(expected + ', upper body, rain');
  });

  it('保留已有景别和人数，清除第三人称 POV、中文与重复项，应用最终清洗', () => {
    const image = compose({}, {
      scene: ['1girl, close-up', 'pov', 'POV hands', 'pov_crotch', '走廊', 'rain', 'RAIN', 'side view'],
      nl: 'She turns.', negative: ['blur', 'blur', '中文', 'text'],
    });
    expect(image).toMatchObject({
      position: 'P3', sourceLine: 9, tag: '1girl, close-up, rain, from side', nl: 'She turns.',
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

describe('角色和动作绑定', () => {
  it('角色按快照顺序，支持 ID 重映射与规范名，未知引用不能占位', () => {
    const image = compose({ characters: [girl, boy] }, {
      actors: [actor('未知', 'walking'), actor('阿林', 'sitting'), actor('C77', 'waving')],
    });
    expect(image.characters).toMatchObject([
      { name: '小青', tag: expect.stringContaining('waving'), nl: 'Action C77' },
      { name: '阿林', tag: expect.stringContaining('sitting'), nl: 'Action 阿林' },
    ]);
    const missing = compose({ characters: [girl, boy] }, { actors: [actor('C02', 'jumping')] });
    expect(missing.characters[0].tag).not.toContain('jumping');
    expect(missing.characters[0].nl).toBe('');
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
    expect(image.characters[1].tag).toBe('boy, head out of frame, pov hands');
    expect(compose({ camera: 'pov', characters: [boy] }).characters[0].tag).toContain('black hair');
    expect(compose({ camera: 'pov', characters: [boy, girl] },
      { actors: [actor('C02', 'sitting on chair')] }).characters[0].tag).toContain('black hair');
  });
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
    expect(tag.includes('black socks')).toBe(lower);
    expect(tag.includes('red boots')).toBe(shoes);
  });
  it.each(['medium shot', 'cowboy shot'])('%s 在 foot focus 时保留鞋', shotSize => {
    expect(compose({ shotSize }, { scene: ['foot focus'] }).characters[0].tag).toContain('red boots');
  });
  it('八槽确实为空才按裸身处理，未知衣橱、仅画外槽、仅泛词都不推断', () => {
    const empty = mergeWardrobe(undefined, { mode: 'undress_all' }, 2);
    const project = (wardrobe: typeof girl.wardrobe) => compose({ characters: [{ ...girl, wardrobe }] }).characters[0].tag;
    expect(project(empty)).toContain('nude, bare shoulders');
    for (const outfit of [null, { ...empty, bottom: 'blue skirt' }, { ...empty, top: 'casual top' }]) {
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
        expect(tag).not.toMatch(/shirt|coat|dress|boots|全裸|赤裸|naked/);
      }
    }
  });
});
