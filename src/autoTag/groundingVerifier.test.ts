import { describe, expect, it } from 'vitest';

import type { TargetSegment } from '@/autoTag/clean';
import {
  applyGroundingFixes,
  buildGroundingVerifyMessages,
  buildGroundingWindow,
  previousSceneHandover,
} from '@/autoTag/groundingVerifier';
import type { ImageInsertion } from '@/autoTag/protocol';

const storySegments: TargetSegment[] = [
  { id: 'P1', sourceLine: 0, text: '深夜十一点，酒店房间里只开着一盏暖黄床头灯，窗外漆黑一片。' },
  { id: 'P2', sourceLine: 2, text: '林雪脱掉外套随手搭在椅背上，只穿着白色短袖坐在床边。' },
  { id: 'P3', sourceLine: 4, text: '男主坐到她身旁，低头帮她揉着发酸的小腿。' },
  { id: 'P4', sourceLine: 6, text: '林雪脸颊泛红，紧张地攥着床单。' },
  { id: 'P5', sourceLine: 8, text: '过了一会儿，她忽然伸手推了推鼻梁上的黑框眼镜，起身倒了杯水。' },
];

describe('groundingVerifier', () => {
  const frame = (): ImageInsertion => ({
    position: 'P1', sourceLine: 0, size: 'portrait', tag: '2girls, hall', nl: 'Two friends wait.', negative: '',
    characters: [{ name: '甲', tag: 'girl, looking up', nl: 'Left.' }, { name: '乙', tag: 'girl, reading', nl: 'Right.' }],
  });

  it.each([
    { index: 0.9 }, { index: '0' }, { index: -1 }, { position: 'P2' },
    { characters: [] }, { characters: [{ name: '路人', tag: 'girl' }] },
    { characters: [{ name: '甲', tag: 'girl' }, { name: '甲', tag: 'girl' }] },
    { characters: [{ name: '甲', tag: 'girl' }, { name: '乙', tag: '  ' }] },
    { tag: 'night, <size>bad</size>' }, { nl: '</bbi_image>' },
    { characters: [{ name: '甲', tag: '<characters>' }] },
    { characters: [{ name: '甲', tag: 'girl', nl: '</nl>' }] },
  ])('rejects malformed or destructive frame patch %j atomically', patch => {
    const image = frame();
    const result = applyGroundingFixes([image], JSON.stringify({ fixes: [{ index: 0, tag: 'night', ...patch }] }), true, null);
    expect(result.appliedCount).toBe(0);
    expect(image).toEqual(frame());
  });
  it('does not replace the roster or rewrite Base prose for a partial patch', () => {
    const image = frame();
    const result = applyGroundingFixes([image], JSON.stringify({ fixes: [{
      index: 0, tag: '2girls, night', nl: 'Overwrite', characters: [{ name: '乙', tag: 'girl, smiling' }],
    }] }), true, null);
    expect(result.appliedCount).toBe(1);
    expect(image.nl).toBe(frame().nl);
    expect(image.characters).toEqual([frame().characters[0], { name: '乙', tag: 'girl, smiling', nl: 'Right.' }]);
  });
  it('rejects both duplicates without losing independent valid patches', () => {
    const images = [frame(), frame()];
    const fixes = [0, 1, 0].map(index => ({ index, tag: 'night' }));
    expect(applyGroundingFixes(images, JSON.stringify({ fixes }), true, null).appliedCount).toBe(1);
    expect(images[0]).toEqual(frame());
    expect(images[1].tag).toBe('night');
  });
  it('keeps shared style and shot order when a verifier reorders other atoms', () => {
    const image = frame();
    image.tag = 'ink, medium shot, day, soft shadows';
    const fixes = [{ index: 0, tag: 'soft shadows, medium shot, night, ink',
      characters: [{ name: '甲', tag: 'looking up, girl, waving', nl: '' }] }];
    expect(applyGroundingFixes([image], JSON.stringify({ fixes }), true, null).appliedCount).toBe(1);
    expect(image.tag).toBe('ink, medium shot, night, soft shadows');
    expect(image.characters[0]).toEqual({ name: '甲', tag: 'girl, looking up, waving', nl: 'Left.' });
  });

  it('physically masks paragraphs after anchor position to prevent A06 spoilers', () => {
    const win = buildGroundingWindow(storySegments, 'P4');
    // 保留 P1 开场时间/地点锚点 + P2..P4 局部原文
    expect(win).toContain('深夜十一点');
    expect(win).toContain('林雪脱掉外套');
    expect(win).toContain('紧张地攥着床单。 ⟦P4⟧');
    // 物理隔绝 P5 之后的剧透内容
    expect(win).not.toContain('推了推鼻梁上的黑框眼镜');
    expect(win).not.toContain('P5');
  });

  it('never falls back to the first paragraphs when a cutoff is missing', () => {
    expect(buildGroundingWindow(storySegments, 'P99')).toBe('');
    expect(buildGroundingVerifyMessages({
      segments: storySegments, images: [frame()], cutoff: 'P99', nlOn: true, lockedSize: null,
    })).toEqual([]);
  });
  it('uses only the last two cleaned paragraphs from the nearest active story message', () => {
    const msg = (mes: string) => ({ name: 'N', is_user: false, is_system: false, mes });
    const old = '<bbi_image>IMAGE_MARK<size>portrait</size></bbi_image>';
    const chat = [
      { ...msg('FIRST\n深夜。\n' + old + '\n她在走廊。<note>PRIVATE</note>'), swipes: ['WRONG_SWIPE'] },
      msg(old), { ...msg('SYSTEM_MARK'), is_system: true, extra: { type: 'sys' } }, msg('TARGET'), msg('FUTURE'),
    ];
    expect(previousSceneHandover(chat, 3, ['note'])).toBe('深夜。\n她在走廊。');
    expect(previousSceneHandover(chat, 0)).toBe('');
    expect(previousSceneHandover([msg('光'.repeat(2000))], 1).length).toBeLessThanOrEqual(600);
  });
  it('isolates the whole verification payload including late images, hints, and changes', () => {
    const sections = storySegments.map(p => p.id === 'P2' ? { ...p, text: 'FUTURE_TEXT' } : p);
    const images = [{ ...frame(), position: 'P2', sourceLine: 2, tag: 'FUTURE_TAG', nl: 'FUTURE_NL' }, frame(), frame()];
    const messages = buildGroundingVerifyMessages({
      segments: sections, images, cutoff: 'P1', handover: 'PREV_SCENE', nlOn: true, lockedSize: null,
      lintHints: [{ index: 1, position: 'P1', code: 'POV_MISSING', message: '核对视角' },
        { index: 0, position: 'P2', code: 'CAST_COUNT', message: 'FUTURE_HINT' }],
      profileUpdates: [{ position: 'P2', name: 'FUTURE_NAME', field: 'hair', value: 'FUTURE_HAIR' }],
    });
    const input = messages.at(-1)!.content;
    expect(input).toContain('【前楼场景交接】');
    expect(input).toContain('PREV_SCENE');
    expect(input).toContain('POV_MISSING');
    expect(input).toContain('"index":1');
    expect(input).toContain('"index":2');
    expect(input).not.toMatch(/FUTURE_|P2|候选帧 #0/);
    expect(input.match(/深夜十一点/g)).toHaveLength(1);
    const fixes = [{ index: 0, tag: 'stolen' }, { index: 2, tag: 'night' }];
    expect(applyGroundingFixes(images, JSON.stringify({ fixes }), true, null, new Set([1, 2])).appliedCount).toBe(1);
    expect(images[0].tag).toBe('FUTURE_TAG');
    expect(images[2].tag).toBe('night');
  });
  it.each([
    ['morning sunlight', 'night, warm lamp', '"She waits by a warm lamp at night."', 'She waits by a warm lamp at night.'],
    ['night', 'night, ink', 'The room is dark at night.', 'Original.'],
    ['morning sunlight', 'night, warm lamp', 'Warm light in morning sunlight.', 'Original.'],
    ['indoors', 'outdoors', 'They wait outside.', 'They wait outside.'],
    ['morning', 'night', '', 'Original.'],
    ['night, lamp', 'lamp, night', 'They wait at night.', 'Original.'],
    ['morning', 'night', 'Night falls.', 'Night falls.'],
    ['bedroom', 'corridor', 'They wait in the bedroom.', 'Original.'],
    ['sitting', 'standing', 'She sits on a bench.', 'Original.'],
    ['night', 'night, light blue shirt', 'A light blue shirt.', 'Original.'],
    ['night', 'night, 1.2::night::', 'She looks around at night.', 'Original.'],
  ])('syncs only an aligned semantic change: %s -> %s / %s', (tag, fixed, nl, expected) => {
    const image = { ...frame(), tag, nl: 'Original.' };
    applyGroundingFixes([image], JSON.stringify({ fixes: [{ index: 0, tag: fixed, nl }] }), true, null);
    expect(image.nl).toBe(expected);
  });
  it('accepts a core interaction fix but not a wardrobe-only prose replacement', () => {
    const image = frame();
    const apply = (tag: string, nl: string) => applyGroundingFixes([image], JSON.stringify({
      fixes: [{ index: 0, characters: [{ name: '甲', tag }], nl }],
    }), true, null);
    apply('girl, holding umbrella', 'She holds an umbrella over her friend.');
    expect(image.nl).toBe('She holds an umbrella over her friend.');
    apply('girl, holding umbrella, blue shirt', 'She holds a green book.');
    expect(image.nl).toBe('She holds an umbrella over her friend.');
  });

  it('builds concise verification messages containing masked windows and candidate JSON', () => {
    const images: ImageInsertion[] = [
      {
        position: 'P4',
        sourceLine: 6,
        size: 'portrait',
        tag: '1girl, morning, sunlight, pink pajamas',
        nl: 'In bright morning sunlight she adjusts her glasses.',
        negative: '',
        characters: [
          { name: '林雪', tag: 'girl, black hair, glasses, pink pajamas', nl: 'Adjusting her glasses.' },
        ],
      },
    ];
    const msgs = buildGroundingVerifyMessages({
      segments: storySegments,
      images,
      wardrobeBlock: '【当前衣着】林雪：white t-shirt',
      charLibraryText: '【角色固定外貌库】林雪：black hair, brown eyes',
      nlOn: true,
      lockedSize: null,
    });
    expect(msgs).toHaveLength(2);
    expect(msgs[0].role).toBe('system');
    expect(msgs[1].role).toBe('user');
    expect(msgs[1].content).toContain('深夜十一点');
    expect(msgs[1].content).not.toContain('黑框眼镜');
    expect(msgs[1].content).toContain('pink pajamas');

    const msgsWithJb = buildGroundingVerifyMessages({
      segments: storySegments,
      images,
      nlOn: true,
      lockedSize: null,
      jailbreak: 'CUSTOM_JB_HEADER',
    });
    expect(msgsWithJb).toHaveLength(3);
    expect(msgsWithJb[0]).toEqual({ role: 'system', content: 'CUSTOM_JB_HEADER' });
  });

  it('applies valid grounding patches and re-runs deterministic lintAndFixFrame', () => {
    const images: ImageInsertion[] = [
      {
        position: 'P4',
        sourceLine: 6,
        size: 'portrait',
        tag: '1girl, 1boy, morning, sunlight, piggyback, from behind',
        nl: 'Morning rear view piggyback.',
        negative: '',
        characters: [
          { name: '林雪', tag: 'girl, black hair, piggyback', nl: 'On his back.' },
          { name: '陆辰东', tag: 'boy, short black hair, carrying another on back', nl: 'Carrying her.' },
        ],
      },
      {
        position: 'P2',
        sourceLine: 2,
        size: 'portrait',
        tag: '1girl, solo, hotel bedroom, night',
        nl: 'Untouched accurate frame.',
        negative: '',
        characters: [
          { name: '林雪', tag: 'girl, black hair, white t-shirt', nl: 'Sitting on bed.' },
        ],
      },
    ];

    const raw = `<thinking>Frame 0 has wrong time (morning) and rear piggyback.</thinking>
\`\`\`json
{
  "fixes": [
    {
      "index": 0,
      "reason": "修正夜晚光影，并将背人改为侧身全身与显式托住大腿双手",
      "size": "portrait",
      "tag": "1girl, 1boy, piggyback, from behind, hotel corridor, night",
      "nl": "From the side in the dimly lit hotel corridor at night.",
      "characters": [
        { "name": "林雪", "tag": "girl, black hair, white t-shirt, piggyback", "nl": "Riding on his back." },
        { "name": "陆辰东", "tag": "boy, short black hair, carrying another on back", "nl": "Holding under her thighs." }
      ]
    }
  ]
}
\`\`\``;

    const report = applyGroundingFixes(images, raw, true, null);
    expect(report.appliedCount).toBe(1);
    expect(report.reasons[0].position).toBe('P4');
    // 经 lintAndFixFrame 二次兜底：piggyback 自动锁定 portrait + cowboy shot + three-quarter view + source#/target#piggyback
    expect(images[0].size).toBe('portrait');
    expect(images[0].tag).toContain('cowboy shot');
    expect(images[0].tag).toContain('three-quarter view');
    expect(images[0].tag).toContain('-1::full body::');
    expect(images[0].tag).toContain('night');
    expect(images[0].tag).not.toContain('from behind');
    expect(images[0].characters[0].tag).toContain('target#piggyback');
    expect(images[0].characters[1].tag).toContain('source#piggyback');
    // 未在 fixes 中的第 1 帧原封不动
    expect(images[1].nl).toBe('Untouched accurate frame.');
  });

  it('safely ignores malformed verifier output and preserves existing frames', () => {
    const images: ImageInsertion[] = [
      {
        position: 'P2',
        sourceLine: 2,
        size: 'portrait',
        tag: '1girl, night',
        nl: 'Original.',
        negative: '',
        characters: [{ name: '林雪', tag: 'girl, black hair', nl: 'Original char.' }],
      },
    ];
    const report = applyGroundingFixes(images, 'not valid json at all', true, null);
    expect(report.appliedCount).toBe(0);
    expect(images[0].tag).toBe('1girl, night');
    expect(images[0].characters).toHaveLength(1);
  });

  it('respects nlOn=false and lockedSize when applying fixes', () => {
    const images: ImageInsertion[] = [
      {
        position: 'P3',
        sourceLine: 4,
        size: 'portrait',
        tag: '1girl, morning',
        nl: '',
        negative: '',
        characters: [{ name: '林雪', tag: 'girl, black hair', nl: '' }],
      },
    ];
    const raw = JSON.stringify({
      fixes: [
        {
          index: 0,
          reason: '改为夜晚',
          size: 'landscape',
          tag: '1girl, night',
          nl: 'Should be stripped',
          characters: [{ name: '林雪', tag: 'girl, black hair, white t-shirt', nl: 'Also stripped' }],
        },
      ],
    });
    const report = applyGroundingFixes(images, raw, false, 'portrait');
    expect(report.appliedCount).toBe(1);
    expect(images[0].size).toBe('portrait');
    expect(images[0].nl).toBe('');
    expect(images[0].characters[0].nl).toBe('');
  });
});
