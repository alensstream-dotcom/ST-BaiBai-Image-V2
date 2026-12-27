import { describe, expect, it } from 'vitest';

import {
  injectImageTags,
  lintAndFixFrame,
  parseComicPlan,
  parseImagePlan as parseImagePlanWithRange,
} from '@/autoTag/protocol';
import { parseImageTagContent, parseImageTags } from '@/st/imageTagRegex';

const segments = [
  { id: 'P1', sourceLine: 0, text: '第一幕结束' },
  { id: 'P2', sourceLine: 2, text: '第二幕结束' },
];

/** 大部分协议测试关注内容解析,沿用允许 0 张的默认范围;数量下限另列专门用例。 */
function parseImagePlan(
  raw: string,
  targetSegments: typeof segments,
  maxImages: number,
) {
  return parseImagePlanWithRange(raw, targetSegments, 0, maxImages);
}

describe('auto tag position protocol', () => {
  it('accepts seven optional event kinds and discards malformed, unsupported and mismatched quote rows', () => {
    const clean = [
      { op: 'wear', who: '林雪', what: 'red coat', q: '第一幕' },
      { op: 'takeOff', who: '林雪', what: 'shoes' },
      { op: 'handoff', who: '甲', to: '乙', what: 'umbrella' },
      { op: 'break', what: 'camera' },
      { op: 'condition', who: '甲', value: 'sweat' },
      { op: 'scene', value: 'next day' },
      { op: 'world', value: 'dream' },
    ].map(row => ({ ...row, p: 'P1' }));
    const bad = [
      null, {}, 12, 'wear', ['P1'], { ...clean[0], p: 1.1 }, { ...clean[0], op: 'rename' },
      { ...clean[0], p: 'P99' }, { ...clean[0], p: 'P2' }, { ...clean[1], who: [] },
      { ...clean[0], what: '<bbi_image>' }, { ...clean[0], value: 'X'.repeat(100) },
      { ...clean[2], to: '' }, { ...clean[6], value: 'unknown' }, { p: 'P1', op: 'scene' },
    ];
    const images = [{ position: 'P1', tag: '1girl, ink' }];
    const parse = (events?: unknown) => parseImagePlan(JSON.stringify({ images, events }), segments, 2);
    expect(parse([...bad, ...clean]).events).toEqual(clean);
    expect(parse(bad)).toEqual(parse());
    expect(parse('bad')).toEqual(parse());
    expect(parse(null)).toEqual(parse());
    expect(parse(new Array(55).fill(clean[0])).events).toHaveLength(32);
    expect(parse([clean[0]]).images).toEqual(parse().images);
  });
  it('handles an old single-person Base and keeps another actor’s open eyes independent', () => {
    const raw = JSON.stringify({ images: [
      { position: 'P1', tag: '1girl, dark blue eyes, dirty hands, closed eyes, ink' },
      { position: 'P2', tag: '2girls, ink', characters: [
        { name: '甲', tag: 'girl, closed eyes, dark blue eyes' },
        { name: '乙', tag: 'girl, bright emerald eyes' },
      ] },
    ] });
    const [solo, pair] = parseImagePlan(raw, segments, 2).images;
    expect(solo.tag).toBe('1girl, dirty hands, closed eyes, ink');
    expect(pair.characters.map(c => c.tag)).toEqual(['girl, closed eyes', 'girl, bright emerald eyes']);
  });

  it.each(['dark blue eyes', 'bright emerald eyes', 'light_brown_eyes', '1.2::dark blue eyes::'])(
    'cleans closed iris %s but preserves hands, style order and quoted Base prose', iris => {
      const raw = JSON.stringify({ images: [{
        position: 'P1', tag: '1girl, ink, night', nl: '"She stands still in the rain."',
        characters: [{ name: '甲', tag: 'girl, dirty hands, ' + iris + ', closed eyes, wet hair', nl: 'Dirty hands.' }],
      }] });
      const img = parseImagePlan(raw, segments, 1).images[0];
      expect(img.tag).toBe('1girl, ink, night');
      expect(img.nl).toBe('She stands still in the rain.');
      expect(img.characters[0]).toEqual({ name: '甲', tag: 'girl, dirty hands, closed eyes, wet hair', nl: 'Dirty hands.' });
    },
  );

  it('parses a fenced JSON response and applies the local maximum', () => {
    const raw = `说明文字\n\`\`\`json
{"images":[{"position":"P1","tag":"first scene"},{"position":"P2","tag":"second scene"}]}
\`\`\``;
    expect(parseImagePlan(raw, segments, 1)).toEqual({
      images: [
        { position: 'P1', sourceLine: 0, tag: 'first scene', nl: '', negative: '', characters: [], size: 'portrait' },
      ],
      changes: [],
    });
  });

  it('rejects a result below the configured minimum so the runner can retry', () => {
    expect(() =>
      parseImagePlanWithRange(
        '{"images":[{"position":"P1","tag":"only one"}]}',
        segments,
        2,
        3,
      ),
    ).toThrow('少于设置的最少图片数 2');
  });

  it('accepts an empty image list when the configured minimum is zero', () => {
    expect(parseImagePlanWithRange('{"images":[],"changes":[]}', segments, 0, 2)).toEqual({
      images: [],
      changes: [],
    });
  });

  it('clamps a dirty minimum to the maximum before validating', () => {
    const raw =
      '{"images":[{"position":"P1","tag":"first"},{"position":"P2","tag":"second"}]}';
    expect(parseImagePlanWithRange(raw, segments, 9, 2).images).toHaveLength(2);
  });

  it('preserves natural-language appearance when creating a character profile', () => {
    const raw = JSON.stringify({
      images: [],
      changes: [{
        name: 'A', field: 'new', fields: { hair: 'long black hair', eyes: 'blue eyes' },
        nl: 'A Chinese fixed-appearance description.', position: 'P1',
      }],
    });
    expect(parseImagePlan(raw, segments, 1).changes[0].nl).toBe('A Chinese fixed-appearance description.');
  });

  it('accepts the legacy prompt key as an alias of tag', () => {
    expect(parseImagePlan('{"images":[{"position":"P1","prompt":"scene"}]}', segments, 1)).toEqual({
      images: [{ position: 'P1', sourceLine: 0, tag: 'scene', nl: '', negative: '', characters: [], size: 'portrait' }],
      changes: [],
    });
  });

  it('keeps the optional nl part and collapses its newlines', () => {
    const raw = '{"images":[{"position":"P1","tag":"1girl","nl":"A girl.\\nShe smiles."}]}';
    expect(parseImagePlan(raw, segments, 1)).toEqual({
      images: [
        {
          position: 'P1',
          sourceLine: 0,
          tag: '1girl',
          nl: 'A girl. She smiles.',
          negative: '',
          characters: [],
          size: 'portrait',
        },
      ],
      changes: [],
    });
  });


  it('parses V5 character prompts and drops malformed character entries only', () => {
    const raw = JSON.stringify({
      images: [{
        position: 'P1',
        tag: '2girls, classroom',
        nl: 'base scene',
        characters: [
          { name: 'A', tag: 'girl, black hair', nl: 'left' },
          { name: '', tag: 'girl' },
          { name: 'B', prompt: 'girl, silver hair' },
        ],
      }],
    });
    expect(parseImagePlan(raw, segments, 1).images[0].characters).toEqual([
      { name: 'A', tag: 'girl, black hair', nl: 'left' },
      { name: 'B', tag: 'girl, silver hair', nl: '' },
    ]);
  });

  it('takes the landscape orientation from the size key', () => {
    const raw = '{"images":[{"position":"P1","tag":"2girls","size":"landscape"}]}';
    expect(parseImagePlan(raw, segments, 1)).toEqual({
      images: [
        { position: 'P1', sourceLine: 0, tag: '2girls', nl: '', negative: '', characters: [], size: 'landscape' },
      ],
      changes: [],
    });
  });

  it('falls back to portrait for a missing or garbled size instead of throwing', () => {
    // 为方向抛错会白白吃掉 runner 的重试次数,所以一律容忍降级
    expect(parseImagePlan('{"images":[{"position":"P1","tag":"a"}]}', segments, 1).images[0].size).toBe('portrait');
    expect(parseImagePlan('{"images":[{"position":"P1","tag":"a","size":"随便"}]}', segments, 1).images[0].size).toBe('portrait');
    expect(parseImagePlan('{"images":[{"position":"P1","tag":"a","size":123}]}', segments, 1).images[0].size).toBe('portrait');
  });

  it('still reads the orientation out of loose Chinese wording', () => {
    expect(parseImagePlan('{"images":[{"position":"P1","tag":"a","size":"横屏"}]}', segments, 1).images[0].size).toBe('landscape');
    expect(parseImagePlan('{"images":[{"position":"P1","tag":"a","size":"竖版"}]}', segments, 1).images[0].size).toBe('portrait');
  });

  it('accepts orientation/aspect as aliases of size', () => {
    expect(
      parseImagePlan('{"images":[{"position":"P1","tag":"a","orientation":"landscape"}]}', segments, 1).images[0].size,
    ).toBe('landscape');
    expect(parseImagePlan('{"images":[{"position":"P1","tag":"a","aspect":"16:9"}]}', segments, 1).images[0].size).toBe(
      'landscape',
    );
  });

  it('normalizes lowercase position IDs and accepts id as an alias', () => {
    expect(parseImagePlan('{"images":[{"id":"p2","tag":"scene"}]}', segments, 1).images[0]).toMatchObject({
      position: 'P2',
      sourceLine: 2,
    });
  });

  it('rejects positions missing from the target source', () => {
    expect(() =>
      parseImagePlan('{"images":[{"position":"P9","tag":"scene"}]}', segments, 2),
    ).toThrow('不在目标正文');
  });

  it('rejects malformed position IDs', () => {
    expect(() =>
      parseImagePlan('{"images":[{"position":"第二段","tag":"scene"}]}', segments, 2),
    ).toThrow('P编号');
  });

  it('rejects nested bbi tags in prompts', () => {
    expect(() =>
      parseImagePlan(
        '{"images":[{"position":"P1","tag":"<bbi_image>bad</bbi_image>"}]}',
        segments,
        1,
      ),
    ).toThrow('不得包含');
  });

  it('rejects sub-tag literals in the nl part', () => {
    expect(() =>
      parseImagePlan('{"images":[{"position":"P1","tag":"ok","nl":"bad</nl>"}]}', segments, 1),
    ).toThrow('不得包含');
  });

  it('rejects a fake size sub-tag smuggled into the tag text', () => {
    expect(() =>
      parseImagePlan('{"images":[{"position":"P1","tag":"1girl<size>landscape</size>"}]}', segments, 1),
    ).toThrow('不得包含');
  });

  it('keeps the optional dynamic negative part and accepts negative_prompt as an alias', () => {
    const raw =
      '{"images":[{"position":"P1","tag":"1girl","negative_prompt":"extra people, duplicate"}]}';
    expect(parseImagePlan(raw, segments, 1).images[0].negative).toBe('extra people, duplicate');
  });

  it('rejects sub-tag literals in the negative part', () => {
    expect(() =>
      parseImagePlan(
        '{"images":[{"position":"P1","tag":"ok","negative":"bad</negative>"}]}',
        segments,
        1,
      ),
    ).toThrow('不得包含');
  });

  it('inserts multiple tags after the same line in array order', () => {
    expect(
      injectImageTags('第一行\n第二行', [
        { position: 'P1', sourceLine: 0, tag: 'prompt a', nl: '', negative: '', characters: [], size: 'portrait' },
        { position: 'P1', sourceLine: 0, tag: 'prompt b', nl: '', negative: '', characters: [], size: 'landscape' },
      ]),
    ).toBe(
      '第一行\n<bbi_image>prompt a<size>portrait</size></bbi_image>\n<bbi_image>prompt b<size>landscape</size></bbi_image>\n第二行',
    );
  });

  it('wraps the nl part in a <nl> sub-tag, keeping the tag part bare', () => {
    expect(
      injectImageTags('第一行', [
        {
          position: 'P1',
          sourceLine: 0,
          tag: '1girl, moonlight',
          nl: 'A girl in moonlight.',
          negative: '',
          characters: [],
          size: 'portrait',
        },
      ]),
    ).toBe(
      '第一行\n<bbi_image>1girl, moonlight<nl>A girl in moonlight.</nl><size>portrait</size></bbi_image>',
    );
  });

  it('wraps the dynamic negative part in a <negative> sub-tag', () => {
    expect(
      injectImageTags('第一行', [
        {
          position: 'P1',
          sourceLine: 0,
          tag: '1girl',
          nl: '',
          negative: 'extra people, duplicate character',
          characters: [],
          size: 'portrait',
        },
      ]),
    ).toBe(
      '第一行\n<bbi_image>1girl<negative>extra people, duplicate character</negative><size>portrait</size></bbi_image>',
    );
  });


  it('serializes V5 character prompts as a JSON sub-tag', () => {
    const output = injectImageTags('line', [{
      position: 'P1', sourceLine: 0, tag: '1girl', nl: 'base', negative: '',
      characters: [{ name: 'A', tag: 'girl, black hair', nl: 'left' }], size: 'portrait',
    }]);
    expect(output).toContain('<characters>[{"name":"A","tag":"girl, black hair","nl":"left"}]</characters>');
  });

  it('preserves CRLF and appends correctly after the final line', () => {
    expect(
      injectImageTags('第一行\r\n\r\n第三行', [
        { position: 'P1', sourceLine: 0, tag: 'prompt a', nl: '', negative: '', characters: [], size: 'portrait' },
        { position: 'P2', sourceLine: 2, tag: 'prompt c', nl: '', negative: '', characters: [], size: 'portrait' },
      ]),
    ).toBe(
      '第一行\r\n<bbi_image>prompt a<size>portrait</size></bbi_image>\r\n\r\n第三行\r\n<bbi_image>prompt c<size>portrait</size></bbi_image>',
    );
  });
});

describe('changes parsing', () => {
  it('parses valid character changes alongside images', () => {
    const raw =
      '{"images":[{"position":"P1","tag":"@小雪"}],"changes":[{"name":"小雪","field":"hair","value":"short black hair","position":"P2","reason":"剪了短发"}]}';
    expect(parseImagePlan(raw, segments, 1).changes).toEqual([
      {
        name: '小雪',
        field: 'hair',
        value: 'short black hair',
        nl: undefined,
        reason: '剪了短发',
        position: 'P2',
        sourceLine: 2,
      },
    ]);
  });

  it('accepts structured new-entry changes with required identity fields', () => {
    const raw =
      '{"images":[],"changes":[{"name":"结构角色","field":"new","fields":{"sex":"1girl","hair":"long blonde hair","eyes":"blue eyes","bogus":"drop"},"position":"P1","reason":"建档"}]}';
    expect(parseImagePlan(raw, segments, 1).changes).toEqual([
      {
        name: '结构角色',
        field: 'new',
        value: '{"sex":"1girl","hair":"long blonde hair","eyes":"blue eyes"}',
        nl: undefined,
        reason: '建档',
        position: 'P1',
        sourceLine: 0,
      },
    ]);
  });

  it('drops unusable new profiles without failing the whole plan', () => {
    // 建档坏一条只该丢这条:为它作废整次输出会连图一起没有,那是更坏的结果
    const raw =
      '{"images":[{"position":"P1","tag":"a"}],"changes":[{"name":"旧格式","field":"new","value":"1girl, red eyes","position":"P1"},{"name":"缺瞳色","field":"new","fields":{"hair":"long black hair"},"position":"P1"}]}';
    const plan = parseImagePlan(raw, segments, 1);
    expect(plan.changes).toEqual([]);
    expect(plan.images).toHaveLength(1);
  });

  it('treats a new profile as floor-wide, defaulting a missing or unknown position', () => {
    // 建档不是「从某处开始」的变化,位置只作记录 —— 缺了/坏了都不该丢掉这条档案
    const raw =
      '{"images":[],"changes":[{"name":"无位置","field":"new","fields":{"hair":"silver hair","eyes":"red eyes"}},{"name":"坏位置","field":"new","fields":{"hair":"black hair","eyes":"blue eyes"},"position":"P9"}]}';
    expect(parseImagePlan(raw, segments, 1).changes).toMatchObject([
      { name: '无位置', field: 'new', position: 'P1', sourceLine: 0 },
      { name: '坏位置', field: 'new', position: 'P1', sourceLine: 0 },
    ]);
  });

  it('drops permanent changes without a valid effective position', () => {
    // 永久变化必须知道从哪一格开始生效,位置坏 = 无法定位 = 丢弃(但不连累 images)
    const raw =
      '{"images":[{"position":"P1","tag":"a"}],"changes":[{"name":"小雪","field":"hair","value":"red hair"},{"name":"小雪","field":"eyes","value":"red eyes","position":"P9"}]}';
    const plan = parseImagePlan(raw, segments, 1);
    expect(plan.changes).toEqual([]);
    expect(plan.images).toHaveLength(1);
  });

  it('drops invalid change records but keeps the rest', () => {
    const raw =
      '{"images":[],"changes":[{"name":"","field":"hair","value":"x"},{"name":"A","field":"bogus","value":"x"},{"name":"B","field":"hair","value":"ok","position":"P1","reason":"r"},"junk",{"name":"C","field":"nl","nl":"a girl with long hair","position":"P2"}]}';
    expect(parseImagePlan(raw, segments, 1).changes).toEqual([
      {
        name: 'B',
        field: 'hair',
        value: 'ok',
        nl: undefined,
        reason: 'r',
        position: 'P1',
        sourceLine: 0,
      },
      {
        name: 'C',
        field: 'nl',
        value: '',
        nl: 'a girl with long hair',
        reason: '',
        position: 'P2',
        sourceLine: 2,
      },
    ]);
  });

  it('missing changes key yields an empty array', () => {
    expect(parseImagePlan('{"images":[{"position":"P1","tag":"a"}]}', segments, 1).changes).toEqual([]);
  });

  it('reports user-friendly errors for empty replies vs malformed/refusal replies', () => {
    expect(() => parseImagePlan('', segments, 1)).toThrow('空回复');
    expect(() => parseImagePlan('   \n  ', segments, 1)).toThrow('空回复');
    expect(() => parseImagePlan('抱歉，我无法生成此类内容。', segments, 1)).toThrow('AI破甲失败或掉格式');
    expect(() => parseImagePlan('{"other":1}', segments, 1)).toThrow('AI破甲失败或掉格式');
    expect(() => parseComicPlan('   ', segments)).toThrow('空回复');
    expect(() => parseComicPlan('直接续写了剧情段落', segments)).toThrow('AI破甲失败或掉格式');
    expect(() => parseComicPlan('{"other":1}', segments)).toThrow('AI破甲失败或掉格式');
  });

  it('no longer requires a character audit array', () => {
    expect(parseImagePlan('{"images":[],"changes":[]}', segments, 1)).toEqual({
      images: [],
      changes: [],
    });
  });
});

describe('comic plan parsing', () => {
  const page = (position: string, extra: Record<string, unknown> = {}) => ({
    position,
    size: 'portrait',
    summary: 'manga page',
    items: [{ label: 'character', name: '小雪', caption: 'smiles', bbox: [0, 0, 500, 1000] }],
    ...extra,
  });

  it('parses pages into comic insertions without any page cap', () => {
    const pages = Array.from({ length: 12 }, () => page('P2'));
    const plan = parseComicPlan(JSON.stringify({ pages, changes: [] }), segments);
    expect(plan.images).toHaveLength(12);
    expect(plan.images[0]).toMatchObject({
      position: 'P2',
      sourceLine: 2,
      tag: '',
      kind: 'comic',
      size: 'portrait',
      layout: { summary: 'manga page', items: [{ label: 'character', name: '小雪', caption: 'smiles' }] },
    });
  });

  it('sorts pages back into story order', () => {
    const plan = parseComicPlan(JSON.stringify({ pages: [page('P2'), page('P1')] }), segments);
    expect(plan.images.map(image => image.position)).toEqual(['P1', 'P2']);
  });

  it('rejects zero pages and any malformed page (whole plan retries)', () => {
    expect(() => parseComicPlan('{"pages":[]}', segments)).toThrow(/一页/);
    expect(() => parseComicPlan(JSON.stringify({ pages: [page('P1'), page('P2', { summary: '' })] }), segments)).toThrow(
      /summary/,
    );
    expect(() => parseComicPlan(JSON.stringify({ pages: [page('P9')] }), segments)).toThrow(/P9/);
  });

  it('injects pages as <type>comic</type> tags that parse back', () => {
    const plan = parseComicPlan(JSON.stringify({ pages: [page('P1')] }), segments);
    const output = injectImageTags(['第一幕结束', '', '第二幕结束'].join('\n'), plan.images);
    const tags = parseImageTags(output);
    expect(tags).toHaveLength(1);
    expect(tags[0]).toContain('<type>comic</type>');
    expect(parseImageTagContent(tags[0]).layout).toEqual(plan.images[0].layout);
  });
});

describe('lintAndFixFrame deterministic post-processing', () => {
  it('removes Chinese lettering from Base and characters but preserves props, names and unrelated Chinese', () => {
    const frame = lintAndFixFrame(
      '1girl, golden pennant banner, bold gold Chinese text 见义勇为, chinese text, Chinese dress, 校园',
      '小青 holds a golden pennant banner with Chinese characters “见义勇为”.',
      [{
        name: '小青', tag: 'girl, holding banner with Chinese characters, chinese text 见义勇为, smile',
        nl: 'She holds a red banner with bold gold Chinese text: "见义勇为" in both hands.',
      }], 'portrait',
    );
    expect(frame.tag).toBe('1girl, golden pennant banner, Chinese dress, 校园');
    expect(frame.nl).toBe('小青 holds a golden pennant banner.');
    expect(frame.characters).toEqual([{
      name: '小青', tag: 'girl, holding banner, smile', nl: 'She holds a red banner in both hands.',
    }]);
  });

  it('handles quoted, reversed, weighted and standalone lettering without stripping Chinese scenery', () => {
    const frame = lintAndFixFrame(
      'banner, 1.3::chinese text 见义勇为::, Chinese architecture, 湖水',
      'A plaque bearing 「见义勇为」 in gold Chinese characters hangs on the wall.',
      [{ name: '甲', tag: 'girl, Chinese_text_见义勇为', nl: 'With Chinese characters reading “见义勇为”.' }],
      'portrait',
    );
    expect(frame.tag).toBe('banner, Chinese architecture, 湖水');
    expect(frame.nl).toBe('A plaque hangs on the wall.');
    expect(frame.characters[0]).toEqual({ name: '甲', tag: 'girl', nl: '' });
  });

  it('softens only blood on bedding in a quiet frame and deduplicates the replacement', () => {
    const frame = lintAndFixFrame(
      'bedroom, bloodstain on bedsheets, blood on bedsheets, blood on white sheet, blood on face',
      'She notices a blood stain on the white bed sheets.',
      [{ name: '甲', tag: 'girl, blood on sheet, blood on bed, blood on clothes, bleeding scratch',
        nl: 'There is a bloodstain on her sheet.' }], 'portrait',
    );
    expect(frame.tag).toBe('bedroom, tiny faint red spot, blood on face');
    expect(frame.nl).toBe('She notices a tiny faint red spot.');
    expect(frame.characters[0].tag).toBe('girl, tiny faint red spot, blood on clothes, bleeding scratch');
    expect(frame.characters[0].nl).toBe('There is a tiny faint red spot.');
    expect(lintAndFixFrame(frame.tag, frame.nl, frame.characters, frame.size)).toEqual(frame);
  });

  it('checks all four text fields for combat cues before softening any bedding', () => {
    for (const context of ['sword', 'dagger', 'knife', 'battle', 'wound', 'injured', 'stab', 'slash', 'fight',
      'corpse', 'dead', 'bandage', 'holding_sword', 'swordfight', 'wounded', 'fighting', 'bandaged', '刀伤']) {
      const frame = lintAndFixFrame('blood on sheet', '', [{ name: '甲', tag: 'girl', nl: context }], 'portrait');
      expect(frame.tag, context).toBe('blood on sheet');
    }
    for (const [tag, nl, charTag] of [
      ['dagger', '', 'girl'], ['indoors', 'He was stabbed.', 'girl'], ['indoors', '', 'girl, holding knife'],
    ]) {
      const frame = lintAndFixFrame(tag, nl, [{ name: '甲', tag: charTag, nl: 'Blood on bed.' }], 'portrait');
      expect(frame.characters[0].nl).toBe('Blood on bed.');
    }
    expect(lintAndFixFrame('deadline, blood on bedpost, blood on bed', '', [], 'portrait').tag)
      .toBe('deadline, blood on bedpost, tiny faint red spot');
  });

  it('reframes retained POV before cropping, leaving negative weights and third-person shots alone', () => {
    const chars = [{ name: '甲', tag: 'girl, white sneakers', nl: '' }];
    const pov = lintAndFixFrame('1girl, POV, full body, cowboy shot, -1::full body::', '', chars, 'portrait');
    expect(pov.tag).toBe('1girl, POV, cowboy shot, -1::full body::');
    expect(pov.characters[0].tag).toBe('girl');
    const feet = lintAndFixFrame('pov, foot focus, full_body', '', chars, 'portrait');
    expect(feet.tag).toBe('pov, foot focus, medium shot');
    expect(feet.characters).toEqual(chars);
    expect(lintAndFixFrame('pov, foot focus, pov crotch, full body', '', [], 'portrait').tag).toContain('cowboy shot');
    expect(lintAndFixFrame('full body', '', chars, 'portrait').tag).toBe('full body');
    expect(lintAndFixFrame('pov, full body', 'Third-person view.', chars, 'portrait').tag).toBe('full body');
  });

  it('recognizes group counts, mixed groups and multiple tags, preserving background blur', () => {
    for (const count of ['3girls', '3boys', '4people', 'multiple girls', 'multiple boys', '12girls', '2girls, 1boy']) {
      const frame = lintAndFixFrame(
        count + ', foreground blurred, blurred foreground, foreground blur, 1.2::blurry_foreground::, blurred background',
        '', [], 'landscape',
      );
      expect(frame.tag).toBe(count + ', blurred background');
    }
  });

  it('uses actual character count too, preserving foreground blur for pairs', () => {
    const chars = ['甲', '乙', '丙'].map(name => ({ name, tag: 'girl, blurred foreground', nl: '' }));
    const group = lintAndFixFrame('outdoors, foreground blurred', '', chars, 'landscape');
    expect(group.tag).toBe('outdoors');
    expect(group.characters.map(ch => ch.tag)).toEqual(['girl', 'girl', 'girl']);
    const pair = lintAndFixFrame('2girls, 2girls, foreground blurred', '', chars.slice(0, 2), 'landscape');
    expect(pair.tag).toBe('2girls, foreground blurred');
    expect(pair.characters).toEqual(chars.slice(0, 2));
  });

  it('strips bystander pov when 2+ full characters interact with each other', () => {
    const raw = JSON.stringify({
      images: [{
        position: 'P1',
        tag: '1girl, 1boy, pov, eye level, upper body, indoors',
        nl: 'Watching two people talk.',
        characters: [
          { name: '刘亦菲', tag: 'girl, blonde hair, purple eyes, touching another\'s hair', nl: '' },
          { name: '吴亦凡', tag: 'boy, short black hair, smile, standing', nl: '' },
        ],
      }],
    });
    const img = parseImagePlan(raw, segments, 1).images[0];
    expect(img.tag).not.toMatch(/\bpov\b/i);
  });

  it('fixes upside-down lower-body close-ups by removing pov/from above/from below/lower body and locking upright front view', () => {
    const raw = JSON.stringify({
      images: [{
        position: 'P1',
        tag: '1girl, solo, pov, pov crotch, from above, lower body, pussy focus, close-up, bed',
        nl: 'First-person close-up view looking down at the girl.',
        characters: [{ name: '陈都灵', tag: 'girl, nude, lying on back, spread legs, pussy', nl: '' }],
      }],
    });
    const img = parseImagePlan(raw, segments, 1).images[0];
    expect(img.tag).not.toMatch(/\bpov\b/i);
    expect(img.tag).not.toMatch(/\bpov crotch\b/i);
    expect(img.tag).not.toMatch(/\bfrom above\b/i);
    expect(img.tag).not.toMatch(/\blower body\b/i);
    expect(img.tag).toMatch(/\bstraight-on\b/i);
    expect(img.tag).toMatch(/\bfront view\b/i);
    expect(img.characters[0].tag).toContain('sitting on bed');
    expect(img.characters[0].tag).toContain('navel');
    expect(img.nl).toContain('Upright front-facing close-up view centered on');
  });

  it('auto-pairs orphaned source#/target# tags and injects hetero on 1M1F NSFW', () => {
    const raw = JSON.stringify({
      images: [{
        position: 'P1',
        tag: '1girl, 1boy, foot licking, side view, medium shot',
        nl: 'Side view.',
        characters: [
          { name: '田曦薇', tag: 'girl, nude, lying on back', nl: '' },
          { name: '陆辰东', tag: 'boy, profile, source#foot licking', nl: '' },
        ],
      }],
    });
    const img = parseImagePlan(raw, segments, 1).images[0];
    expect(img.tag).toContain('hetero');
    expect(img.tag).toContain('from side');
    expect(img.tag).not.toContain('side view');
    expect(img.characters[0].tag).toContain('target#foot licking');
  });

  it('cleans POV male partial block body/hair leaks and conflicting external angles', () => {
    const raw = JSON.stringify({
      images: [{
        position: 'P1',
        tag: '1girl, 1boy, hetero, fellatio, pov, three-quarter view, high angle, upper body',
        nl: 'POV.',
        characters: [
          { name: '田曦薇', tag: 'girl, kneeling, source#fellatio', nl: '' },
          { name: '陆辰东', tag: 'boy, head out of frame, short black hair, standing, pov crotch, penis, target#fellatio', nl: '' },
        ],
      }],
    });
    const img = parseImagePlan(raw, segments, 1).images[0];
    expect(img.tag).toContain('pov');
    expect(img.tag).not.toContain('three-quarter view');
    expect(img.characters[1].tag).not.toContain('short black hair');
    expect(img.characters[1].tag).not.toContain('standing');
  });

  it('cleans closed-eyes conflicts without breaking half-closed eyes, and strips off-frame toes in cowboy shot', () => {
    const raw = JSON.stringify({
      images: [{
        position: 'P1',
        tag: '1girl, 1boy, hetero, missionary, sex, vaginal, cowboy shot',
        nl: 'Scene.',
        characters: [
          { name: '陈都灵', tag: 'girl, brown eyes, closed eyes, looking at viewer, ahegao, curled toes, target#sex', nl: '' },
          { name: '陆辰东', tag: 'boy, back of head, messy hands, source#sex', nl: 'Holding his messy hands away.' },
        ],
      }],
    });
    const img = parseImagePlan(raw, segments, 1).images[0];
    expect(img.characters[0].tag).not.toContain('brown eyes');
    expect(img.characters[0].tag).not.toContain('looking at viewer');
    expect(img.characters[0].tag).not.toContain('ahegao');
    expect(img.characters[0].tag).not.toContain('curled toes');
    expect(img.characters[1].tag).not.toContain('messy hands');
    expect(img.characters[1].nl).toContain('raised hands');
  });

  it('forces portrait cowboy-shot piggyback, open side missionary/cunnilingus, landscape foot licking, and strips window reflection clone triggers', () => {
    const pigRaw = JSON.stringify({
      images: [{
        position: 'P1',
        size: 'landscape',
        tag: '1girl, 1boy, three-quarter rear view, from behind, full body, street',
        nl: 'Rear piggyback.',
        characters: [
          { name: '田曦薇', tag: 'girl, piggyback, arms around another\'s neck', nl: '' },
          { name: '陆辰东', tag: 'boy, carrying another on back, hands cupping another\'s buttocks', nl: '' },
        ],
      }],
    });
    const pig = parseImagePlan(pigRaw, segments, 1).images[0];
    expect(pig.size).toBe('portrait');
    expect(pig.tag).toContain('piggyback');
    expect(pig.tag).toContain('carrying');
    expect(pig.tag).toContain('cowboy shot');
    expect(pig.tag).toContain('three-quarter view');
    expect(pig.tag).toContain('-1::full body::');
    expect(pig.tag).not.toContain('from behind');
    expect(pig.characters[0].tag).toContain('target#piggyback');
    expect(pig.characters[0].tag).toContain('arms around another\'s neck');
    expect(pig.characters[1].tag).toContain('source#piggyback');
    expect(pig.characters[1].tag).not.toContain('hands cupping another\'s buttocks');

    // 外部非 POV 传教士禁用正上方 from above（防男主光背挡死画面），自动转 landscape + from side
    const missRaw = JSON.stringify({
      images: [{
        position: 'P1',
        size: 'portrait',
        tag: '1girl, 1boy, hetero, missionary, sex, vaginal, from above, bedroom',
        nl: 'Missionary.',
        characters: [
          { name: '田曦薇', tag: 'girl, nude, lying on back, target#sex', nl: '' },
          { name: '陆辰东', tag: 'boy, shirtless, on top, source#sex', nl: '' },
        ],
      }],
    });
    const miss = parseImagePlan(missRaw, segments, 1).images[0];
    expect(miss.size).toBe('landscape');
    expect(miss.tag).toContain('from side');
    expect(miss.tag).not.toContain('from above');

    // 外部舔私处自动 landscape + from side，并剔除男块 tongue out 防止串词到女角嘴边
    const cunniRaw = JSON.stringify({
      images: [{
        position: 'P1',
        size: 'portrait',
        tag: '1girl, 1boy, cunnilingus, from above, bed',
        nl: 'Cunnilingus.',
        characters: [
          { name: '陈都灵', tag: 'girl, lying on back, spread legs, target#cunnilingus', nl: '' },
          { name: '陆辰东', tag: 'boy, back of head, tongue out, source#cunnilingus', nl: '' },
        ],
      }],
    });
    const cunni = parseImagePlan(cunniRaw, segments, 1).images[0];
    expect(cunni.size).toBe('landscape');
    expect(cunni.tag).toContain('from side');
    expect(cunni.characters[1].tag).not.toContain('tongue out');
    expect(cunni.characters[1].tag).not.toContain('back of head');

    // 揪衣领（非壁咚）剔除冲突的 against wall（防头顶墙上长出壁咚拳头）
    const collarRaw = JSON.stringify({
      images: [{
        position: 'P1',
        size: 'landscape',
        tag: '1girl, 1boy, clothes pull, grabbing another\'s collar, upper body, from side',
        nl: 'Collar grab.',
        characters: [
          { name: '田曦薇', tag: 'girl, angry, source#grabbing another\'s collar', nl: '' },
          { name: '陆辰东', tag: 'boy, against wall, surprised, target#grabbing another\'s collar', nl: '' },
        ],
      }],
    });
    const collar = parseImagePlan(collarRaw, segments, 1).images[0];
    expect(collar.characters[1].tag).not.toContain('against wall');

    // medium shot 剔除画外高跟鞋防 3人同框退化成简笔画；barefoot 同块剔除 sneaker/sock 防词污染
    const medium3Raw = JSON.stringify({
      images: [{
        position: 'P1',
        size: 'landscape',
        tag: '3girls, three-quarter view, medium shot, hotel corridor, soft ambient indoor lighting',
        nl: 'Three girls.',
        characters: [
          { name: '田曦薇', tag: 'girl, red dress, black ankle strap heels, arms crossed', nl: '' },
          { name: '田曦绾', tag: 'girl, white dress, low heels, hands clasped in front', nl: '' },
          { name: '陈都灵', tag: 'girl, blue dress, barefoot, single white ankle sock, single running shoe', nl: '' },
        ],
      }],
    });
    const m3 = parseImagePlan(medium3Raw, segments, 1).images[0];
    expect(m3.tag).toContain('warm indoor lighting');
    expect(m3.characters[0].tag).not.toContain('heels');
    expect(m3.characters[1].tag).not.toContain('heels');
    expect(m3.characters[2].tag).not.toContain('sock');
    expect(m3.characters[2].tag).not.toContain('shoe');

    const povHandRaw = JSON.stringify({
      images: [{
        position: 'P1',
        size: 'landscape',
        tag: '1girl, 1boy, pov, from slightly above, medium shot, outdoors, night',
        nl: 'POV ankle massage.',
        characters: [
          { name: '田曦薇', tag: 'girl, sitting on ground, bare foot', nl: '' },
          { name: '陆辰东', tag: 'boy, black t-shirt sleeve, forearms reaching from lower edge, both hands cradling another\'s ankle', nl: '' },
        ],
      }],
    });
    const povHand = parseImagePlan(povHandRaw, segments, 1).images[0];
    expect(povHand.tag).toContain('pov');
    expect(povHand.characters[1].tag).toContain('head out of frame');

    const footRaw = JSON.stringify({
      images: [{
        position: 'P1',
        size: 'portrait',
        tag: '1girl, 1boy, hetero, sex, vaginal, foot licking, from side, medium shot',
        nl: 'Foot licking.',
        characters: [
          { name: '田曦薇', tag: 'girl, nude, legs on another\'s shoulders, target#sex, target#foot licking', nl: '' },
          { name: '陆辰东', tag: 'boy, profile, sucking toes, source#sex, source#foot licking', nl: '' },
        ],
      }],
    });
    const foot = parseImagePlan(footRaw, segments, 1).images[0];
    expect(foot.size).toBe('landscape');
    expect(foot.tag).not.toMatch(/\b(sex|vaginal)\b/i);
    expect(foot.characters[0].tag).not.toContain('legs on another\'s shoulders');
    expect(foot.characters[0].tag).not.toContain('target#sex');
    expect(foot.characters[0].tag).toContain('one leg extended forward');
    expect(foot.characters[0].tag).toContain('other leg flat on bed');
    expect(foot.characters[1].tag).toContain('licking another\'s toes');
    expect(foot.characters[1].tag).not.toContain('source#sex');

    const extDoggyRaw = JSON.stringify({
      images: [{
        position: 'P1',
        size: 'landscape',
        tag: '1girl, 1boy, hetero, doggystyle, sex, vaginal, from side, medium shot',
        nl: 'External side doggy.',
        characters: [
          { name: '田曦薇', tag: 'girl, high twintails, nude, all fours, target#sex', nl: '' },
          { name: '陆辰东', tag: 'boy, kneeling behind, both hands reaching from bottom left and bottom right, grabbing another\'s twintails, source#sex', nl: 'His hands reaching symmetrically from bottom left and bottom right to grip her twintails.' },
        ],
      }],
    });
    const extDoggy = parseImagePlan(extDoggyRaw, segments, 1).images[0];
    expect(extDoggy.characters[1].tag).not.toContain('reaching from bottom left');
    expect(extDoggy.characters[1].nl).not.toContain('bottom left');

    const doggyRaw = JSON.stringify({
      images: [{
        position: 'P1',
        size: 'portrait',
        tag: '1girl, 1boy, hetero, doggystyle, sex, vaginal, pov, from behind, high angle',
        nl: 'POV doggy.',
        characters: [
          { name: '田曦薇', tag: 'girl, light brown hair, twintails, nude, all fours, target#sex', nl: '' },
          { name: '陆辰东', tag: 'boy, head out of frame, right arm reaching from bottom edge, grabbing another\'s hair, source#sex', nl: '' },
        ],
      }],
    });
    const doggy = parseImagePlan(doggyRaw, segments, 1).images[0];
    expect(doggy.characters[0].tag).toContain('high twintails');
    expect(doggy.characters[1].tag).toContain('both hands reaching from bottom left and bottom right');
    expect(doggy.characters[1].tag).toContain('grabbing another\'s twintails');

    const winRaw = JSON.stringify({
      images: [{
        position: 'P1',
        size: 'landscape',
        tag: '1girl, 1boy, hetero, sex, vaginal, floor-to-ceiling window',
        nl: 'Window sex.',
        characters: [
          { name: '田曦薇', tag: 'girl, nude, looking at reflection, target#sex', nl: 'Blushing as she catches her own reflection.' },
          { name: '陆辰东', tag: 'boy, profile, source#sex', nl: '' },
        ],
      }],
    });
    const win = parseImagePlan(winRaw, segments, 1).images[0];
    expect(win.characters[0].tag).not.toContain('looking at reflection');
    expect(win.characters[0].nl).not.toContain('reflection');

    // F5_1: POV 俯拍口交自动剥离跪姿女角块中的画外裤子/裙子词，防脑后长出“悬浮黑屁股”
    const oralPantsRaw = JSON.stringify({
      images: [{
        position: 'P1',
        size: 'portrait',
        tag: '1girl, 1boy, hetero, fellatio, pov, pov crotch, from above, high angle, cowboy shot',
        nl: 'POV high-angle oral.',
        characters: [
          { name: '申雅娜', tag: '1girl, blonde hair, white ruffled blouse, black tailored pants, unbuttoned pants, kneeling, source#fellatio', nl: '' },
          { name: '甘管家', tag: '1boy, head out of frame, pov crotch, penis, target#fellatio', nl: '' },
        ],
      }],
    });
    const oralPants = parseImagePlan(oralPantsRaw, segments, 1).images[0];
    expect(oralPants.characters[0].tag).toMatch(/^girl,/);
    expect(oralPants.characters[1].tag).toMatch(/^boy,/);
    expect(oralPants.characters[0].tag).not.toContain('black tailored pants');
    expect(oralPants.characters[0].tag).not.toContain('unbuttoned pants');
    expect(oralPants.characters[0].tag).toContain('white ruffled blouse');

    // F6_1: leg lock 自动剔除互斥的 spread legs / m legs，防 NAI 4.5 长出 4 条腿
    const legLockRaw = JSON.stringify({
      images: [{
        position: 'P1',
        size: 'landscape',
        tag: '1girl, 1boy, hetero, missionary, sex, vaginal, pov, from above',
        nl: 'POV missionary leg lock.',
        characters: [
          { name: '阿姨', tag: 'girl, brown hair, nude, lying on back, leg lock, spread legs, target#sex', nl: '' },
          { name: '男主', tag: 'boy, head out of frame, pov crotch, penis, source#sex', nl: '' },
        ],
      }],
    });
    const legLock = parseImagePlan(legLockRaw, segments, 1).images[0];
    expect(legLock.characters[0].tag).toContain('leg lock');
    expect(legLock.characters[0].tag).not.toContain('spread legs');
    // F10_4: 正面无遮挡全裸自动补 nipples 防小胸贴纸/胶带幻觉
    expect(legLock.characters[0].tag).toContain('nipples');
  });

  it('fixes v2.10 live-audit POV kiss, 2girls foot-licking, duplicate breast-grab hands, mating press, and standing-behind double head', () => {
    // F4#3 / F37#2: 双人互吻禁 POV，防止 NAI 4.5 画成大男手捂脸或空气吻
    const povKissRaw = JSON.stringify({
      images: [{
        position: 'P1',
        size: 'portrait',
        tag: '1girl, 1boy, hetero, pov, pov hands, from slightly above, close-up, kissing, french kiss',
        nl: 'First-person close-up as hands cup her cheeks during a deep kiss.',
        characters: [
          { name: '女', tag: 'girl, purple hair, closed eyes, mutual#kiss', nl: '' },
          { name: '男', tag: 'boy, head out of frame, pov hands, cupping cheeks, mutual#kiss', nl: '' },
        ],
      }],
    });
    const povKiss = parseImagePlan(povKissRaw, segments, 1).images[0];
    expect(povKiss.tag).not.toContain('pov');
    expect(povKiss.tag).toContain('three-quarter view');
    expect(povKiss.characters[1].tag).not.toContain('head out of frame');
    expect(povKiss.characters[1].tag).toContain('profile');

    // F22#5: 2girls 百合舔脚不得给跪着舔脚的一方塞 one leg extended forward
    const yuriFootRaw = JSON.stringify({
      images: [{
        position: 'P1',
        size: 'landscape',
        tag: '2girls, yuri, foot licking, foot focus, from side, medium shot',
        nl: 'Side view foot licking.',
        characters: [
          { name: '左女', tag: 'girl, silver hair, sitting on bed, target#foot licking', nl: '' },
          { name: '右女', tag: 'girl, brown hair, kneeling, leaning forward, source#foot licking, one leg extended forward, other leg flat on bed', nl: '' },
        ],
      }],
    });
    const yuriFoot = parseImagePlan(yuriFootRaw, segments, 1).images[0];
    expect(yuriFoot.characters[0].tag).toContain('one leg extended forward');
    expect(yuriFoot.characters[1].tag).not.toContain('one leg extended forward');

    // F8#4 / F9#1: 背后抱揉胸去重 source#grabbing another's breast 与抢手的 arms around another's torso
    const behindGropeRaw = JSON.stringify({
      images: [{
        position: 'P1',
        size: 'portrait',
        tag: '1girl, 1boy, hetero, hug from behind, breast grab, three-quarter view, upper body',
        nl: 'Hug from behind groping chest.',
        characters: [
          { name: '女', tag: 'girl, auburn hair, standing, target#breast grab, target#grabbing another\'s breast', nl: '' },
          { name: '男', tag: 'boy, short black hair, profile, standing behind another, arms around another\'s torso, hands on another\'s breasts, source#breast grab, source#grabbing another\'s breast', nl: '' },
        ],
      }],
    });
    const behindGrope = parseImagePlan(behindGropeRaw, segments, 1).images[0];
    expect(behindGrope.characters[1].tag).not.toContain('arms around another\'s torso');
    expect(behindGrope.characters[1].tag).not.toContain('source#grabbing another\'s breast');
    expect(behindGrope.characters[1].tag).toContain('source#breast grab');

    // F11#5: mating press 移除冲突 missionary，并把侧角肩扛腿改三四分斜角防穿模
    const matingRaw = JSON.stringify({
      images: [{
        position: 'P1',
        size: 'landscape',
        tag: '1girl, 1boy, hetero, missionary, mating press, sex, vaginal, from side, cowboy shot',
        nl: 'Mating press.',
        characters: [
          { name: '女', tag: 'girl, auburn hair, nude, lying on back, legs on another\'s shoulders, target#sex', nl: '' },
          { name: '男', tag: 'boy, short dark hair, nude, source#sex', nl: '' },
        ],
      }],
    });
    const mating = parseImagePlan(matingRaw, segments, 1).images[0];
    expect(mating.tag).toContain('mating press');
    expect(mating.tag).not.toContain('missionary');
    expect(mating.tag).toContain('three-quarter view');

    // F35#2: 窄空间站姿后入侧拍男方保留 profile 单头向，去掉引发双头的 looking at another
    const standBehindRaw = JSON.stringify({
      images: [{
        position: 'P1',
        size: 'landscape',
        tag: '1girl, 1boy, hetero, standing sex, sex from behind, from side, cowboy shot',
        nl: 'Standing from behind.',
        characters: [
          { name: '女', tag: 'girl, brown hair, bent over, hands on wall, target#sex', nl: '' },
          { name: '男', tag: 'boy, short black hair, profile, standing behind another, hands on another\'s hips, looking at another, source#sex', nl: '' },
        ],
      }],
    });
    const standBehind = parseImagePlan(standBehindRaw, segments, 1).images[0];
    expect(standBehind.characters[1].tag).toContain('profile');
    expect(standBehind.characters[1].tag).not.toContain('looking at another');
  });
});

import { collectEvidence as collectS4, atPoint as readS4 } from './storyEvidence';
import { parseStoryEvents as eventsS4 } from './protocol';
import { reconcileWardrobe as clothesS4 } from './wardrobePlan';
import { emptyCharFields as blankS4 } from '@/state/charTags';
const eventsRun = (raw: unknown, text = '甲方站着。') => {
  const seg = [{ ...segments[0], text }, segments[1]];
  const events = eventsS4(raw, seg);
  const profiles = ['甲方', '乙方', '丙方'].map((name) => ({
    name,
    aliases: name === '甲方' ? ['小甲'] : [],
    fields: blankS4(),
    source: 'manual' as const,
    nl: '',
    desc: '',
    history: [],
    raw: '',
  }));
  const tape = collectS4({ segments: seg, events, profiles });
  const delta = clothesS4({
    history: { entries: [], continuing: false },
    profiles,
    segments: seg,
    plan: { changes: [], images: [], events },
    swipe: 0,
    tape,
  });
  return { events, tape, delta, end: readS4(tape, 'P2') };
};
const wear4 = { p: 'P1', op: 'wear', who: '小甲', what: 'blue shirt' };
const hand4 = { p: 'P1', op: 'handoff', who: '甲方', to: '乙方', what: 'camera' };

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

it('[W-01] 规划根本没有 events', () => {
  expect(eventsRun(undefined)).toEqual(eventsRun([]));
  expect(parseImagePlanWithRange('{"images":[],"changes":[]}', segments, 0, 6).images).toEqual([]);
});

it('[W-02] 非法 P、错误 q、超长字符串混合法行', () => {
  expect(
    eventsRun([
      wear4,
      { ...wear4, p: 'P99' },
      { ...wear4, q: '并不存在' },
      { ...wear4, value: 'a'.repeat(97) },
    ]).events,
  ).toHaveLength(1);
});

it('[W-03] wear 与 takeOff 使用角色别名', () => {
  const r = eventsRun([wear4, { ...wear4, p: 'P2', op: 'takeOff', what: 'shoes' }]);
  expect(r.delta?.states?.甲方.layers.footwear?.state).toBe('cleared');
  expect(r.delta?.entries.甲方).toContain('blue shirt');
});

it('[W-04] handoff 与 break 指向同一单件', () => {
  const r = eventsRun([hand4, { op: 'break', p: 'P2', what: 'camera' }]);
  expect(readS4(r.tape, 'P1').props[0].owner).toBe('乙方');
  expect(r.end.props).toMatchObject([{ status: 'broken' }]);
});

it('[W-05] condition 指定衣物或身体区域', () => {
  const r = eventsRun([wear4, { op: 'condition', who: '小甲', p: 'P2', what: 'top', value: 'wet' }]);
  expect(r.delta?.states?.甲方.layers.top?.conditions.wet).toBeTruthy();
  expect(r.delta?.states?.甲方.layers.bottom).toBeUndefined();
});

it('[W-06] scene 与 world 切走再恢复', () => {
  const r = eventsRun([
    { op: 'world', p: 'P1', what: 'dream' },
    { op: 'scene', p: 'P1', what: 'office' },
    wear4,
    { op: 'world', p: 'P2', what: 'main' },
  ]);
  expect(r.tape.points.map((p) => p.away)).toEqual([true, false]);
  expect(r.delta?.entries.甲方).toBeUndefined();
});

it('[W-07] 同一物件冲突交付及自己给自己', () => {
  expect(eventsRun([hand4, { ...hand4, to: '丙方' }, { ...hand4, to: '甲方' }]).end.props).toHaveLength(0);
});

it('[W-08] 规划声称已做但正文明确否定', () => {
  expect(eventsRun([hand4], '甲方没有把相机交给乙方。').end.props).toHaveLength(0);
});
