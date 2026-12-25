import { describe, expect, it } from 'vitest';

import type { TargetSegment } from '@/autoTag/clean';
import {
  applyGroundingFixes,
  buildGroundingVerifyMessages,
  buildGroundingWindow,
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
