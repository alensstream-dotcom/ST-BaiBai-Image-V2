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

import { collectEvidence } from './storyEvidence';
import { copyFrames, vetFixes, previewFloor } from './frameDecision';
import { parseOutfit } from './wardrobeLayers';
const sample = (position = 'P1', tag = '1girl, full body', nl = 'She waits.'): ImageInsertion => ({
  position,
  tag,
  nl,
  negative: '',
  size: 'portrait',
  sourceLine: Number(position.slice(1)) - 1,
  characters: [{ name: '林雪', tag: 'girl, red shirt', nl: '' }],
});
const parts = (...texts: string[]) => texts.map((text, i) => ({ text, id: 'P' + (i + 1), sourceLine: i }));
function review(frames: ImageInsertion[], fixes: unknown[], line = '林雪等着。', nl = true, allowed = [0]) {
  return vetFixes(
    collectEvidence({ segments: parts(line, '林雪换上蓝色衬衫。') }),
    frames,
    copyFrames(frames),
    JSON.stringify({ fixes }),
    new Set(allowed),
    nl,
  );
}
const fixShirt = { index: 0, characters: [{ name: '林雪', tag: 'girl, green blouse' }] };
it('[H01] 前楼尾部卷名、PS、横线，另有系统与纯图楼', () => {
  const msg = (mes: string) => ({ mes, name: 'N', is_system: false, is_user: false });
  expect(
    previousSceneHandover(
      [
        msg('她进屋。\n她坐下。\n卷一\nPS：注\n-------'),
        { ...msg('系统'), is_system: true, extra: { type: 'sys' } },
        msg('<bbi_image>ink</bbi_image>'),
      ],
      3,
    ),
  ).toBe('她进屋。\n她坐下。');
});

it('[H02] F18 P131，关键证据在 P126 和 P128', () => {
  const a = parts(...Array(131).fill('她看窗外。'));
  a[125].text = '林雪已经坐上车。';
  a[127].text = '她靠在车里。';
  const win = buildGroundingWindow(a, 'P131', collectEvidence({ segments: a }));
  expect(win).toContain('P126');
  expect(win).toContain('P128');
});

it('[H03] F15 P143 临时色、F12 P135 穿衣', () => {
  for (const [i, text] of [
    [54, '林雪本次拍摄用黄发造型。'],
    [124, '林雪起身穿衣服。'],
  ] as const) {
    const a = parts(...Array(143).fill('她点头。'));
    a[i - 1].text = text;
    expect(buildGroundingWindow(a, 'P143', collectEvidence({ segments: a, actors: ['林雪'] }))).toContain(text);
  }
});

it('[H04] P3 截止，在 P4 正文、档案、事件、NL、范例扫描插哨兵', () => {
  const segments = parts('第三章 开始', '她抬头', '她微笑', 'FUTURE');
  const tape = collectEvidence({ segments, events: [{ op: 'scene', p: 'P4', q: 'FUTURE', value: 'FUTURE' }] });
  const messages = buildGroundingVerifyMessages({
    segments,
    tape,
    images: [sample('P3'), sample('P4', 'FUTURE', 'FUTURE')],
    cutoff: 'P3',
    profileUpdates: [{ position: 'P4', field: 'hair', value: 'FUTURE', name: 'FUTURE' }],
    nlOn: true,
    lockedSize: null,
  });
  expect(JSON.stringify(messages)).not.toMatch(/FUTURE|第三章/);
  expect(JSON.stringify(messages)).toContain('她微笑');
});

it('[H05] 数组首帧 P8、次帧 P3、第三帧 P3', () => {
  const messages = buildGroundingVerifyMessages({
    segments: parts(...Array(8).fill('她走了')),
    images: ['P8', 'P3', 'P3'].map((p) => sample(p)),
    cutoff: 'P3',
    nlOn: true,
    lockedSize: null,
  });
  const user = messages.at(-1)!.content;
  expect(user).toContain('"index":1');
  expect(user).toContain('"index":2');
  expect(user).not.toContain('"index":0');
});

it('[H06] 补丁含负数、小数、越界、未选 index 或冲突重复行', () => {
  const r = review(
    [sample(), sample(), sample()],
    [-1, 0.1, 99, 0, 0, 1, 2].map((index) => ({ ...fixShirt, index })),
    '林雪穿着绿色衬衫',
    true,
    [0, 1],
  );
  expect(r.reasons.map((x) => x.index)).toEqual([1]);
  expect(r.rejected).toContain(0);
});

it('[H07] 补丁角色换序、漏人、改名、隐藏嵌套标签', () => {
  const f = sample();
  f.characters.push({ name: '周文', tag: 'boy', nl: '' });
  const [a, b] = f.characters;
  for (const characters of [[b, a], [a], [{ ...a, name: '林' }, b], [{ ...a, nl: '<size>bad</size>' }, b]])
    expect(review([f], [{ index: 0, tag: 'unsafe', characters }]).images[0]).toEqual(f);
});

it('[H08] F18 P131 返回室内木窗和对应 NL', () => {
  const f = sample('P1', '1girl, car interior', 'She sits in a car.');
  const r = review(
    [f],
    [{ index: 0, tag: 'indoors, wooden windowsill', nl: 'She sits in a room.' }],
    '她在车里。',
  );
  expect(r.rejected).toEqual([0]);
  expect(r.images[0]).toEqual(f);
});

it('[H09] F14 P30 删除握拳，返回支持垮肩的无拳句', () => {
  const f = sample('P1', '1girl, clenched fists', 'She clenches her fists.');
  const nl = 'She lowers her shoulders with arms at her sides.';
  expect(review([f], [{ index: 0, tag: '1girl, arms at sides', nl }], '她双手垂在身侧。').images[0]).toMatchObject(
    { nl, tag: '1girl, arms at sides' },
  );
});

it('[H10] 光线改夜晚但 NL 仍强烈晨光', () => {
  const f = sample('P1', 'morning', 'Bright morning sunlight.');
  expect(review([f], [{ index: 0, tag: 'night', nl: 'Strong morning sunlight.' }], '夜晚。').rejected).toContain(
    0,
  );
});

it('[H11] 只改衣色却附不相关新 NL', () => {
  const r = review([sample()], [{ ...fixShirt, nl: 'She flies away.' }], '林雪换上绿色上衣。');
  expect(r.appliedCount).toBe(1);
  expect(r.images[0].nl).toBe('She waits.');
});

it('[H12] 补丁缺 NL、空 NL、超长 NL、nlOn=false', () => {
  for (const nl of [undefined, '', 'x'.repeat(361)])
    expect(review([sample()], [{ index: 0, tag: 'night', nl }], '夜晚。').images[0].nl).toBe('She waits.');
  expect(review([sample()], [fixShirt], '林雪站着', false).images[0].nl).toBe('');
});

it('[H13] 核验删除被否决衣物，后文更晚真实换衣', () => {
  const segments = parts('她换衣服。', '林雪换上蓝色衬衫。');
  const tape = collectEvidence({ segments, actors: ['林雪'] });
  const f = [sample(), sample('P2')];
  f[1].characters[0].tag = 'girl, blue shirt';
  const r = review(f, [fixShirt]);
  const p = previewFloor(
    tape,
    { images: r.images, changes: [], wardrobe: { 林雪: 'red shirt' } },
    { wardrobe: { history: { entries: [], continuing: false }, original: f, segments, swipe: 0, profiles: [] } },
  );
  expect(p.delta?.entries.林雪).toContain('blue shirt');
});

it('[H14] 补丁原样回显自动补词', () => {
  const f = [sample()];
  const shown = copyFrames(f);
  shown[0].characters[0].tag += ', black boots';
  const r = vetFixes(
    collectEvidence({ segments: parts('她站着。') }),
    f,
    shown,
    JSON.stringify({ fixes: [{ index: 0, characters: shown[0].characters }] }),
    new Set([0]),
  );
  expect(r.images).toEqual(f);
  expect(r.appliedCount).toBe(0);
  expect(parseOutfit(r.images[0].characters[0].tag).layers.footwear).toBeUndefined();
});

it('[H15] 坏核验 JSON、无 fixes、空返回', () => {
  for (const raw of ['bad', '{}', ''])
    expect(
      vetFixes(collectEvidence({ segments: parts('她站着') }), [sample()], [sample()], raw, new Set([0]))
        .appliedCount,
    ).toBe(0);
});

it('[H16] 第一帧补丁若生效会导致下一帧人物错乱', () => {
  const a = [sample(), sample('P2')];
  a[1].characters[0].name = '周文';
  const r = review(a, [fixShirt]);
  expect(r.images[1]).toEqual(a[1]);
  expect(a[0].characters[0].tag).toContain('red shirt');
});

import { newConflicts } from './frameDecision';
import { extractVerifierJson } from './groundingVerifier';
const splitFix = () => {
  const raw = sample();
  raw.characters[0].tag = 'boy, white shirt, clenched fist';
  const corrected = review(
    [{ ...raw, characters: [{ ...raw.characters[0], tag: raw.characters[0].tag + ', black blazer' }] }],
    [
      {
        index: 0,
        characters: [{ name: '林雪', tag: 'boy, white shirt, clenched fists' }],
        nl: 'She clenches both fists.',
      },
    ],
    '林雪穿着白衬衫。',
  );
  return corrected;
};

import { projectionPolicy as s4Policy } from './visibilityMask';
import { beforeEach as beforeS4 } from 'vitest';
beforeS4(({ task }) => {
  if (!/^\[[A-Z]\d*-\d+\]/.test(task.name)) return;
  const prior = s4Policy.nextMode;
  s4Policy.nextMode = 'enforced';
  return () => {
    s4Policy.nextMode = prior;
  };
});

it('[R-01] F16 去掉投影黑衣，改红套装', () => {
  const raw = [sample()];
  raw[0].characters[0].tag = 'girl, red leather jacket';
  const shown = copyFrames(raw);
  shown[0].characters[0].tag = 'girl, black jacket, black skirt';
  const t = collectEvidence({ segments: parts('林雪穿了一身红皮衣。'), actors: ['林雪'] });
  const f = vetFixes(
    t,
    raw,
    shown,
    JSON.stringify({ fixes: [{ index: 0, characters: [{ name: '林雪', tag: 'girl, red leather suit' }] }] }),
    new Set([0]),
  );
  expect(f.images[0].characters[0].suppressHistory).toContain('bottom');
  expect(f.images[0].characters[0].tag).not.toContain('black');
});

it('[R-02] 去衣有效但新 NL 依赖被拒手部动作', () => {
  const r = splitFix();
  expect(r.partial).toEqual([0]);
  expect(r.images[0].characters[0].tag).not.toMatch(/blazer|fists/);
  expect(r.images[0].nl).toBe('She waits.');
});

it('[R-03] 同一风险码同一帧从甲移到乙', () => {
  const r = {
    index: 0,
    position: 'P1',
    level: 2 as const,
    code: 'CONTACT_MISSING' as const,
    proof: 'P1',
    actor: '甲',
    weight: 95,
  };
  expect(newConflicts([r], [{ ...r, actor: '乙' }])).toHaveLength(1);
});

it('[R-04] F17 核验消去未来举手却将指定黑发受事缩成女孩', () => {
  const f = sample('P1', 'morning', "The man pats the black-haired girl's head.");
  f.characters = ['甲', '乙', '丙'].map((name) => ({ name, tag: 'girl', nl: '' }));
  expect(
    review([f], [{ index: 0, tag: 'night', nl: "At night he pats the girl's head." }], '夜晚。').appliedCount,
  ).toBe(0);
});

it('[R-05] F15 两个相冲突同索引 JSON 与工具残片', () => {
  for (const s of ['{"fixes":[]}{"fixes":[{}]}', '<tool_call>{"fixes":[]}</tool_call>'])
    expect(extractVerifierJson(s)).toBeNull();
});

it('[R-06] 已知合法外围包裹且仅一个完整对象', () => {
  expect(extractVerifierJson('<content>{"fixes":[]}</content>')).toEqual({ fixes: [] });
  expect(review([sample()], [{ index: 0, tag: '<nl>x</nl>' }]).appliedCount).toBe(0);
});

it('[R-07] 小数、负数、非授权、重复索引', () => {
  expect(
    review(
      [sample()],
      [-1, 0.3, 2, 0, 0].map((index) => ({ ...fixShirt, index })),
    ).appliedCount,
  ).toBe(0);
});

it('[R-08] 漏角色、换名、调序、子标签注入', () => {
  const f = sample();
  f.characters.push({ name: '周文', tag: 'boy', nl: '' });
  for (const chars of [
    f.characters.slice(0, 1),
    [...f.characters].reverse(),
    f.characters.map((c) => ({ ...c, name: 'X' })),
  ])
    expect(
      review(
        [f, sample()],
        [
          { index: 0, characters: chars },
          { ...fixShirt, index: 1 },
        ],
        '她站着。',
        true,
        [0, 1],
      ).reasons.map((r) => r.index),
    ).toEqual([1]);
});

it('[R-09] 修夜景并给一致合法 NL', () => {
  const r = review(
    [sample('P1', 'ink, morning, rim light')],
    [{ index: 0, tag: 'rim light, night, ink', nl: 'At night.' }],
    '夜晚。',
  );
  expect(r.images[0]).toMatchObject({ tag: 'ink, night, rim light', nl: 'At night.' });
});

it('[R-10] nlOn=false 或补丁无 NL', () => {
  for (const flag of [false, true])
    expect(review([sample()], [fixShirt], '她站着。', flag).images[0].nl).toBe(flag ? 'She waits.' : '');
});

it('[R-11] 后帧出现支持晚装的新证据', () => {
  const parts4 = parts('林雪换上白衬衫。', '林雪换上蓝衬衫。');
  const a = sample(),
    b = sample('P2');
  b.characters[0].tag = 'girl, blue shirt';
  const r = review([a, b], [fixShirt]);
  const p = previewFloor(
    collectEvidence({ segments: parts4, actors: ['林雪'] }),
    { images: r.images, changes: [] },
    {
      wardrobe: {
        segments: parts4,
        profiles: [],
        history: { entries: [], continuing: false },
        swipe: 0,
        original: [a, b],
      },
    },
  );
  expect(p.delta?.entries.林雪).toContain('blue shirt');
});

it('[R-12] 同帧日夜两个相关字段相互依赖', () => {
  const f = sample('P1', 'morning', 'Morning light.');
  expect(review([f], [{ index: 0, tag: 'night, morning', nl: 'At night.' }], '夜晚。').images[0]).toEqual(f);
});
