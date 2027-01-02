import { describe, expect, it } from 'vitest';

import {
  analyzeNonInteractiveObserver,
  contactKey,
  hasPairInteractionCue,
  injectImageTags,
  isSingleHand,
  lintAndFixFrame,
  normalizeFrameInteractions,
  normalizeInteractionTag,
  parseComicPlan,
  parseImagePlan as parseImagePlanWithRange,
} from '@/autoTag/protocol';
import { parseImageTagContent, parseImageTags } from '@/st/imageTagRegex';

const segments = [
  { id: 'P1', sourceLine: 0, text: '第一幕结束' },
  { id: 'P2', sourceLine: 2, text: '第二幕结束' },
];

describe('配对前严格清洗交互', () => {
  const cast = (first: string, second = '') => [
    { name: '甲', tag: ['girl', first].filter(Boolean).join(', '), nl: '' },
    { name: '乙', tag: ['girl', second].filter(Boolean).join(', '), nl: '' },
  ];
  const fix = (first: string, second?: string) => lintAndFixFrame('2girls', '', cast(first, second), 'portrait');

  it('丢弃裸代词、内部 ID 和镜头标签，即使带权重也不触发配对', () => {
    const invalid = ['source#another', 'target#another', 'source#C02', 'source#her', 'target#him',
      'target#girl focus', 'target#close-up', '1.2::source#another::'];
    const diagnostic: string[] = [];
    const result = lintAndFixFrame('2girls', '', cast(invalid.join(', ')), 'portrait', { removedInvalidInteractions: diagnostic });
    expect(result.characters.map(ch => ch.tag)).toEqual(['girl', 'girl']);
    expect(diagnostic).toEqual(invalid);
    expect(invalid.some(hasPairInteractionCue)).toBe(false);
  });

  it('归一化别名后按原生动作配对', () => {
    const result = fix("source#hairpat, source#holding another's hand, source#grabbing another's breast");
    expect(result.characters.map(ch => ch.tag)).toEqual([
      'girl, source#headpat, source#holding hands, source#breast grab',
      'girl, target#headpat, target#holding hands, target#breast grab',
    ]);
  });

  it('非原生短句仅保留主动动作，从被动方移除并保留主动加权语法', () => {
    const actions = ["one hand on another's breast", "hand on another's chin", "hands on another's waist"];
    const result = fix(['1.2::source#helping_undress::', ...actions.map(s => 'source#' + s)].join(', '),
      ['target#helping undress', ...actions.map(s => 'target#' + s)].join(', '));
    expect(result.characters[0].tag).toBe(['girl', '1.2::helping undress::', ...actions].join(', '));
    expect(result.characters[1].tag).toBe('girl');
  });

  it('明确双向 mutual 优先；明确 source/target 成对时去掉单边 mutual', () => {
    expect(fix('mutual#kiss, source#kiss', 'mutual#kiss, target#kiss').characters.map(ch => ch.tag))
      .toEqual(['girl, mutual#kiss', 'girl, mutual#kiss']);
    expect(fix('mutual#kiss, source#kiss', 'target#kiss').characters.map(ch => ch.tag))
      .toEqual(['girl, source#kiss', 'girl, target#kiss']);
  });

  it('去权键配对、去重并保留既有权重，完整 lint 幂等', () => {
    const first = fix('source#holding hands, 1.3::source#holding_hands::', '1.1::target#hands_held::');
    expect(first.characters.map(ch => ch.tag)).toEqual(['girl, 1.3::source#holding_hands::', 'girl, 1.1::target#hands_held::']);
    expect(lintAndFixFrame(first.tag, first.nl, first.characters, first.size)).toEqual(first);
    expect(fix('1.3::source#holding_hands::').characters[1].tag).toBe('girl, target#holding_hands');
  });

  it('纯清洗不写入原角色数据，背影兜底也独立保留搭档眼部', () => {
    const original = Object.freeze([{ tags: Object.freeze(['target#her', '1.2::source#hairpat::']) }]);
    const normalized = normalizeFrameInteractions(original);
    expect(normalized[0].tags).toEqual(['1.2::source#headpat::']);
    expect(original[0].tags).toEqual(['target#her', '1.2::source#hairpat::']);
    const frame = fix('back turned, gold eyes, round pupils, eye contact, glasses', 'front view, brown eyes');
    expect(frame.characters.map(ch => ch.tag)).toEqual(['girl, back turned, glasses', 'girl, front view, brown eyes']);
  });
});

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

describe('Wave 8 单帧清洗', () => {
  const person = (tag: string, nl = '') => ({ name: '甲', tag, nl });
  const fix = (base: string, ...actors: string[]) => lintAndFixFrame(base, '', actors.map(tag => person(tag)), 'portrait');
  const observer = 'boy, head out of frame';
  const hands = 'pov, pov hands';
  const group = '2girls, 1boy';

  it.each(['pov hands out of frame', 'knees resting out of frame', '1.2::HANDS_IMPLIED::', 'lower edge implied'])(
    'W8-3 局部观察者先去掉 %s，再判定双手', cue => {
      const frame = fix(hands, 'girl, hands out of frame', observer + ', ' + cue);
      expect(frame.tag).toBe('pov');
      expect(frame.characters.map(ch => ch.tag)).toEqual(['girl, hands out of frame', observer]);
      expect(lintAndFixFrame(frame.tag, frame.nl, frame.characters, frame.size)).toEqual(frame);
    },
  );
  it('W8-3 画外或暗示的双手不抵消单手或被动接触，仍尊重其它可见动作', () => {
    const single = fix(hands, 'girl', observer + ', pov hands, right hand raised, both hands implied');
    expect(single.tag).toBe('pov');
    expect(single.characters[1].tag).toBe(observer + ', right hand raised');
    expect(fix(hands, observer + ', collar grabbed, arms out of frame').tag).toBe('pov');
    expect(fix('pov hands', observer + ', pov hands out of frame').tag).toBe('');
    expect(fix(hands, observer + ', pov hands out of frame, pov crotch').tag).toBe('pov');
    expect(fix(hands, observer + ', legs out of frame, both hands visible').tag).toBe(hands);
    expect(fix(hands, observer + ', hands implied', observer + ', both hands raised').tag).toBe(hands);
    expect(fix(hands, observer).tag).toBe(hands);
    expect(fix('portrait', 'girl, hands implied').characters[0].tag).toBe('girl, hands implied');
  });

  it.each(['double oral', 'DOUBLE FELLATIO', 'double_blowjob'])('W8-4 多女单男统一 %s 和关系前缀，只补一次约束', cue => {
    const frame = fix(group + ', ' + cue, 'girl, source#' + cue, 'girl, mutual#' + cue, 'boy, target#' + cue);
    expect(frame.tag).toBe(group + ', cooperative fellatio, -1::multiple penises::');
    expect(frame.characters.map(ch => ch.tag)).toEqual([
      'girl, source#cooperative fellatio', 'girl, mutual#cooperative fellatio', 'boy, target#cooperative fellatio',
    ]);
    expect(lintAndFixFrame(frame.tag, frame.nl, frame.characters, frame.size)).toEqual(frame);
  });
  it('W8-4 仅角色命中也触发，保留权重、已有负约束和不相关长词', () => {
    const base = '3girls, 1boy, double oral scene';
    for (const negative of ['-1::multiple penises::', '-1::2penises::', '-1::2 PENISES::']) {
      const frame = fix(base + ', ' + negative, 'girl, 1.2::double oral::');
      expect(frame.tag).toBe(base + ', ' + negative);
      expect(frame.characters[0].tag).toBe('girl, 1.2::cooperative fellatio::');
    }
    expect(fix(base, 'girl, double oral').tag).toBe(base + ', -1::multiple penises::');
    expect(fix(base, 'girl, cooperative fellatio').tag).toBe(base);
  });
  it.each(['1girl, 1boy', '2girls', '2girls, 2boys', '3girls, 4boys', group + ', 2boys', group + ', 10boys'])(
    'W8-4 人数 %s 不改动作或增加约束', counts => {
      const frame = fix(counts + ', double oral', 'girl, source#double blowjob');
      expect(frame.tag).toBe(counts + ', double oral');
      expect(frame.characters[0].tag).toBe('girl, source#double blowjob');
    },
  );

  it.each(['source#fellatio', 'target#oral', '1.2::PERFORMING_ORAL::', 'source#licking penis', 'imminent oral'])(
    'W8-5 仅角色的 %s 也保护上下文并裁掉俯拍画外下装', cue => {
      const frame = fix('pov, high angle, upper body, vaginal', 'girl, blue jeans, source#sex, ' + cue, observer + ', gray trousers');
      expect(frame.tag).toContain('vaginal');
      expect(frame.characters[0].tag).toBe('girl, source#sex, ' + cue);
      expect(frame.characters[1].tag).toContain('gray trousers');
      expect(frame.characters[1].tag).toContain('target#sex');
    },
  );
  it('W8-5 Base 同义词和另一角色都能触发，角度或动作不符时不裁下装', () => {
    const girl = 'girl, black pleated skirt';
    for (const cue of ['fellatio', 'oral', 'licking penis', 'imminent oral']) {
      const frame = fix('pov, from above, upper body, sex, ' + cue, girl);
      expect(frame.tag).toContain('sex');
      expect(frame.characters[0].tag).toBe('girl');
    }
    expect(fix('pov, high angle', girl, observer + ', performing oral').characters[0].tag).toBe('girl');
    expect(fix('pov, upper body', girl + ', oral').characters[0].tag).toBe(girl + ', oral');
    expect(fix('high angle', girl + ', oral').characters[0].tag).toBe(girl + ', oral');
    const frame = fix('pov, high angle, upper body, sex', girl + ', oral fixation, target#sex');
    expect(frame.tag).not.toContain('sex');
    expect(frame.characters[0].tag).toBe(girl + ', oral fixation');
  });

  it.each(['vaginal', 'vaginal penetration', 'missionary', 'doggystyle', 'cowgirl position', 'mating press', 'sex from behind',
    'reverse cowgirl', 'suspended congress', 'source#sex', 'target#sex', 'mutual#sex', 'source#vaginal', 'target#vaginal'])(
    'W8-6 %s 仅清理女性未移位的完整下身内衣', cue => {
      const girl = 'girl, panties, white lace panties, briefs, black thong, lingerie bottom, silk lingerie bottoms, 1.1::LOW_RISE_RED_BRIEFS::';
      const keep = 'no panties, without panties, wearing no panties, 1.2::WITHOUT_PANTIES::, white bra, black stockings, skirt, panties visible';
      const frame = fix(cue, girl + ', ' + keep, 'boy, white briefs', 'blue briefs');
      expect(frame.characters.map(ch => ch.tag)).toEqual(['girl, ' + keep, 'boy, white briefs', 'blue briefs']);
      expect(fix('', 'girl, white panties, ' + cue).characters[0].tag).toBe('girl, ' + cue);
    },
  );
  it.each(['clothed sex', 'dry humping', 'through clothes', 'over clothes', 'grinding', 'frottage', 'thighjob', 'intercrural'])(
    'W8-6 %s 在任意角色或场景叙述中保护穿着', cue => {
      const tag = 'girl, red panties';
      expect(fix('missionary', tag, 'boy, ' + cue).characters[0].tag).toBe(tag);
      expect(lintAndFixFrame('missionary', cue, [person(tag)], 'portrait').characters[0].tag).toBe(tag);
      expect(lintAndFixFrame('missionary', '', [person(tag), person('boy', cue)], 'portrait').characters[0].tag).toBe(tag);
    },
  );
  it.each(['panties aside', 'panties pulled down', 'panties around ankles', 'pulling down white lace panties',
    'taking off underwear', 'removing silk thong', 'slipping off briefs', 'lowering panties'])(
    'W8-6 %s 只保护本人的描述', cue => {
      const tag = 'girl, black lace panties, ' + cue;
      expect(fix('missionary', tag, 'girl, white panties').characters.map(ch => ch.tag)).toEqual([tag, 'girl']);
    },
  );
  it('W8-6 仅有泛称、近似词或非接触动作时不删内衣', () => {
    const tag = 'girl, white panties, thong';
    expect(fix('sex, straddling, fellatio, vaginal focus', tag).characters[0].tag).toBe(tag);
  });
  it('W8-6 本人的叙述可明确内衣移位或脱下，其他角色仍独立清理', () => {
    const tag = 'girl, white panties';
    const frame = lintAndFixFrame('missionary', '', [
      person(tag, 'Her panties aside.'), person(tag, 'Removing white panties.'), person(tag),
    ], 'portrait');
    expect(frame.characters.map(ch => ch.tag)).toEqual([tag, tag, 'girl']);
  });

  it.each(['hands on chest', 'one hand on chest', 'both hands on chest', 'hands pressed on chest', 'hands bracing on chest',
    'hands resting on chest', 'hands resting weakly on chest', 'hand pressed against chest', 'hands pressing on chest'])(
    'W8-7 跨坐时为女方的 %s 补齐归属', action => {
      const frame = fix('1girl, 1boy, cowgirl position', 'girl, ' + action, 'man, ' + action);
      expect(frame.characters.map(ch => ch.tag)).toEqual(['girl, ' + action.replace('chest', "another's chest"), 'man, ' + action]);
      expect(lintAndFixFrame(frame.tag, frame.nl, frame.characters, frame.size)).toEqual(frame);
    },
  );
  it.each(['straddling', 'sitting on lap', 'on top'])('W8-7 角色的 %s 只影响本人，不改已有归属', pose => {
    const other = 'girl, hands on chest';
    const keep = "hands on own chest, hand on her chest, hand on his chest, one hand on another's chest, hand on viewer's chest, self hug, hands covering chest, hand clutching chest";
    const frame = fix(group, other + ', ' + pose + ', ' + keep, 'mature male', other);
    expect(frame.characters.map(ch => ch.tag)).toEqual(["girl, hands on another's chest, " + pose + ', ' + keep, 'mature male', other]);
  });
  it('W8-7 独照、无男方、无姿势和仅男方跨坐时不推断', () => {
    const tag = 'girl, hands on chest';
    for (const frame of [fix('solo, straddling', tag), fix('1girl, 1boy, solo, on top', tag, 'boy'),
      fix('straddling', tag, 'girl'), fix('1girl, 1boy', tag, 'boy, on top'), fix('on top', tag)]) {
      expect(frame.characters[0].tag).toBe(tag);
    }
  });

  it.each([
    ['red puffy eyes', 'puffy eyes'], ['puffy red eyes', 'puffy eyes'], ['teary red eyes', 'teary eyes'],
    ['red teary eyes', 'teary eyes'], ['reddened eyes', 'flushed eye corners'], ['lightly reddened eyes', 'flushed eye corners'],
    ['faintly red eyes', 'flushed eye corners'], ['mildly_red_eyes', 'flushed eye corners'],
  ])('W8-8 %s 只改角色标签且不重复补词', (cue, expected) => {
    const frame = lintAndFixFrame(cue, '', [person('girl, ' + cue + ', ' + expected + ', red eyes', cue)], 'portrait');
    expect(frame.tag).toBe(cue);
    expect(frame.characters[0]).toMatchObject({ tag: 'girl, ' + expected + ', red eyes', nl: cue });
  });
  it('W8-8 保留首词权重、真实瞳色及非独立描述', () => {
    const keep = 'red eyes, deep red eyes, 1.2::RED_EYES::, red eyes shining';
    const tag = 'boy, 1.1::SLIGHTLY_RED_EYES::, reddened eyes, 1.2::teary red eyes::, teary eyes, ' + keep;
    expect(fix('', tag).characters[0].tag).toBe('boy, 1.1::flushed eye corners::, 1.2::teary eyes::, ' + keep);
  });
  it.each(['reddened wet eyes', 'wet reddened eyes', 'reddened teary eyes', 'teary reddened eyes', 'red wet eyes', 'wet_red_eyes'])(
    'W9-6 F138_4 将 %s 改为泪眼，保留权重与真实红瞳', cue => {
      const tag = 'girl, 1.2::' + cue + '::, red eyes';
      expect(fix('', tag).characters[0].tag).toBe('girl, 1.2::teary eyes::, red eyes');
    },
  );

  it.each([
    ['flying white paper document', 'throwing white paper document'], ['paper document', 'flinging document'],
    ['document', 'tossing paper document'], ['document folder', 'holding folder'], ['folder', 'holding document folder'],
    ['document folder', 'holding document folder'], ['paperwork', 'throwing paperwork'], ['white letter', 'flinging letter'],
  ])('W8-9 移除 %s 的副本，保留 %s', (base, action) => {
    const frame = fix(base + ', desk', 'girl, ' + action);
    expect(frame.tag).toBe('desk');
    expect(frame.characters[0].tag).toBe('girl, ' + action);
  });
  it('W8-9 文件夹和文件是不同物件，保留环境、动作及无动作单次提及', () => {
    const base = 'document, letter, folder on desk, near folder, throwing folder, letter opener';
    expect(fix(base, 'girl, holding document folder, letter').tag).toBe(base);
    expect(fix('folder, document folder', 'girl, holding paper document').tag).toBe('folder, document folder');
  });

  it.each(['arm', 'forearm'])('W8-10 被动 %s 先出现或只写在对方时，配对后仍优先保留主动咬臂', part => {
    const active = "biting another's arm", passive = 'bitten on ' + part;
    for (const first of ['girl, source#' + active, 'girl, source#' + passive + ', source#' + active]) {
      const frame = fix('1girl, 1boy', first, 'boy, target#' + passive + ', target#' + active);
      expect(frame.characters.map(ch => ch.tag)).toEqual(['girl, source#' + active, 'boy, target#' + active]);
      expect(lintAndFixFrame(frame.tag, frame.nl, frame.characters, frame.size)).toEqual(frame);
    }
  });
  it('W8-10 同方向词形去重，不误删独立被动动作、其它部位或相反方向', () => {
    const tag = 'girl, source#biting left arm, source#bitten on right arm, source#bitten on neck, target#bitten on left arm';
    expect(fix('', tag + ', source#bite left arm, source#bites left arm, source#left arm bitten, source#bit left arm')
      .characters[0].tag).toBe(tag);
    expect(fix('', 'boy, source#bitten on forearm').characters[0].tag).toBe('boy, source#bitten on forearm');
  });
});

describe('Wave 7 实图回归', () => {
  const person = (tag: string, nl = '') => ({ name: '甲', tag, nl });
  const single = (tag: string, nl = '', base = '1girl', baseNl = '') =>
    lintAndFixFrame(base, baseNl, [person(tag, nl)], 'portrait');

  it.each(['red ears', 'bright red ears', 'deep RED EARS', 'flushed_red_ears', 'very   red ears'])(
    'W7-1 F91/F103 独立的 %s 合并为 ear blush，不改耳环或长描述', ears => {
      const { characters } = single('girl, ' + ears + ', red earrings, ear blush, red ears under hair');
      expect(characters[0].tag).toBe('girl, ear blush, red earrings, red ears under hair');
    },
  );
  it('W7-1 保留首次权重，按规范键去重，不改 Base 或 NL', () => {
    const image = single('girl, 1.3::DEEP_RED_EARS::, ear blush, very red ears', 'Red ears.', '1girl, red ears');
    expect(image.characters[0]).toMatchObject({ tag: 'girl, 1.3::ear blush::', nl: 'Red ears.' });
    expect(image.tag).toBe('1girl, red ears');
  });

  it.each(['blindfold', 'blindfolded', 'eyes covered', 'eyes bandaged', 'gauze wrapped over eyes',
    '1.1::BANDAGES_OVER_BOTH_EYES::', 'cloth tied over both eyes', 'ribbon bound over eyes', 'strip over eyes',
    'wrap over eyes', 'bandage-over-eyes'])('W7-3 F89 %s 只清除被遮角色的瞳色与视线', cover => {
    const visible = 'girl, blue eyes, looking at viewer';
    const frame = lintAndFixFrame('2girls, green eyes', '', [
      person('girl, dark eyes, 1.3::sky_blue_eyes::, looking to the side, looking away, facing viewer, head tilted, ' + cover),
      person(visible),
    ], 'portrait');
    expect(frame.tag).toBe('2girls, green eyes');
    expect(frame.characters.map(c => c.tag)).toEqual(['girl, facing viewer, head tilted, ' + cover, visible]);
  });
  it.each(['eyepatch', 'eye patch', 'one eye covered', 'covering one eye', 'single eye blindfold',
    'blindfold over left eye', 'right eye covered', 'eyepatch over eyes'])('W7-3 %s 保留可见眼', cue => {
    const tag = 'girl, dark brown eyes, looking up, ' + cue;
    expect(single(tag).characters[0].tag).toBe(tag);
  });
  it('W7-3 单人镜双向清理 Base 与角色，旧式纯 Base 也生效', () => {
    const base = '1girl, dark eyes, looking at viewer, facing viewer';
    const tag = 'girl, blue eyes, looking back, head tilted';
    const fromBase = single(tag, '', base + ', blindfolded');
    expect(fromBase.tag).toBe('1girl, facing viewer, blindfolded');
    expect(fromBase.characters[0].tag).toBe('girl, head tilted');
    expect(single(tag + ', blindfold', '', base).tag).toBe('1girl, facing viewer');
    expect(lintAndFixFrame(base + ', eyes bandaged', '', [], 'portrait').tag).toBe('1girl, facing viewer, eyes bandaged');
  });

  it.each([
    ['glass cocktail cup', 'glass cup'], ['cocktail cup', 'cocktail glass'], ['cocktail glass', 'glass cocktail cup'],
    ['wine glass', 'crystal wine glass'], ['crystal wine glass', 'glass of wine'], ['water glass', 'glass of water'],
    ['glass of water', 'clear water glass'], ['clear champagne flute', 'champagne glass'],
    ['beer glass', 'glass beer cup'], ['drinking glass', 'glass cup'], ['glass of juice', 'glass of juice'],
    ['glass of liquor', 'glass of liquor'], ['glass of milk', 'glass of milk'],
    ['silver spoon', 'spoon'], ['fork', 'silver fork'], ['chopsticks', 'wooden chopsticks'], ['ceramic bowl', 'bowl'],
  ])('W7-4 F92 Base 的 %s 与手持 %s 归并，保留其它道具', (base, held) => {
    const tag = 'girl, holding ' + held;
    const frame = single(tag, '', '1girl, ' + base + ', umbrella');
    expect(frame.tag).toBe('1girl, umbrella');
    expect(frame.characters[0].tag).toBe(tag);
  });
  it('W7-4 保留环境、动作、多个物件及不同饮品，单人无动作时不去重', () => {
    const base = '1girl, glass of water on table, pouring water glass, beside water glass, wine glass, spoon and bowl';
    expect(single('girl, holding glass of water, holding bowl, holding spoon', '', base).tag).toBe(base);
    expect(single('girl, glass cup', '', '1girl, glass cocktail cup').tag).toBe('1girl, glass cocktail cup');
  });

  it.each(['white lace bra exposed', 'open shirt, white bra', 'bralette', 'black bustier', 'swimsuit',
    'striped bikini top', 'shirt lifted, white bra', '1.2::WHITE_LACE_BRA::'])(
    'W7-5 F93 完整的 %s 优先于冲突的裸身标签，保留露肩', garment => {
      for (const bare of ['nude', 'topless']) {
        const tag = 'girl, ' + bare + ', bare shoulders';
        expect(single(tag + ', ' + garment).characters[0].tag).toBe('girl, bare shoulders, ' + garment);
        expect(single(tag, 'She wears a ' + garment + '.').characters[0].tag).toBe('girl, bare shoulders');
      }
    },
  );
  it.each(['camisole', 'tank top', 'blouse', 'shirt', 'sweater', 'hoodie', 't-shirt', 'tshirt', 'holding blanket',
    'clutching a thick white duvet', 'holding a bath towel', 'covered with a patterned quilt', 'wrapped in a white sheet',
    'clinging to pillow against chest', 'pulling fabric up to her chest'])('W7-5 %s 阻止自动补词', cue => {
    expect(single('girl, nude, ' + cue).characters[0].tag).toBe('girl, nude, ' + cue);
    expect(single('girl, nude', cue).characters[0].tag).toBe('girl, nude');
  });
  it.each(['bra pulled down', 'bra pushed aside', 'bra lifted', 'bra removed', 'bra unfastened', 'unfastened bra',
    'open bra', 'bra off', 'no bra', 'shirt lifted', 'blouse lifted', 'pulled up shirt', 'open shirt showing bare chest',
    'bra, breasts out', 'bra, exposed breasts', 'bra, nipple slip', 'bra, areola'])(
    'W7-5 %s 不算完整遮挡', cue => {
      const tag = 'girl, nude, ' + cue;
      expect(single(tag).characters[0].tag).toBe(tag + ', nipples');
    },
  );
  it('W7-5 主动指定的暴露优先于内衣，且不重复补权重词', () => {
    const tag = 'girl, nude, white bra, 1.2::nipples::';
    expect(single(tag).characters[0].tag).toBe(tag);
    expect(single('girl, nude, swimsuit', 'Her breasts out.').characters[0].tag).toContain('nude');
  });
  it.each(['covered by blanket up to chest', 'clutching blanket to chest', 'clutching blanket tightly over body',
    'wrapped in a thick white duvet', 'wrapped in bath towel', 'chest covered with a blanket',
    'pulling the duvet up to her chest', '1.2::HOLDING_TOWEL_ACROSS_OWN_CHEST::'])(
    'W7-5 F94/F102 %s 遮胸时只保留一次露肩，独立处理角色和 NL', cover => {
      const frame = lintAndFixFrame('2girls', '', [
        person('girl, 1.2::nude::, nipples, ' + cover), person('girl, nude'),
      ], 'portrait');
      expect(frame.characters.map(c => c.tag)).toEqual(['girl, bare shoulders, ' + cover, 'girl, nude, nipples']);
      expect(single('girl, nude, 1.1::bare_shoulders::, nipples', 'She is ' + cover + '.').characters[0].tag)
        .toBe('girl, 1.1::bare_shoulders::');
    },
  );
  it.each(['sex', 'vaginal', 'anal', 'pussy', 'crotch focus', 'missionary', 'cowgirl position', 'doggystyle',
    'fellatio', 'cunnilingus', 'spread legs', 'breasts out', 'exposed breasts', 'nipple slip'])(
    'W7-5 明确的 %s 保留裸身与手写标签，仍不自动追加', cue => {
      const tag = 'girl, nude, clutching blanket to chest';
      expect(single(tag, '', '1girl, ' + cue).characters[0].tag).toBe(tag);
      expect(single(tag + ', nipples', '', '1girl', cue).characters[0].tag).toBe(tag + ', nipples');
    },
  );
  it('W7-5 全帧检查另一角色的明确动作，男性不降级', () => {
    const tag = 'girl, nude, nipples, covered by blanket up to chest';
    const image = lintAndFixFrame('1girl, 1boy', '', [person(tag), person('boy', 'Spread legs.')], 'portrait');
    expect(image.characters[0].tag).toBe(tag);
    expect(single('man, nude, wrapped in towel', '', '1boy').characters[0].tag).toBe('man, nude, wrapped in towel');
  });

  it.each(['old man', 'mature male', 'man', 'boy'])('W7-8 %s 沿用男性视角、可见头部、配对和遮挡规则', male => {
    const maleTag = male + ', nude, forearms reaching, standing';
    const base = '1girl, 1boy, pov, pov crotch, sex';
    const pov = lintAndFixFrame(base, '', [person('girl'), person(maleTag)], 'portrait');
    expect(pov.tag).toContain('hetero, pov, pov crotch');
    expect(pov.characters[1].tag).toBe(male + ', head out of frame, nude, forearms reaching');
    const head = lintAndFixFrame('1boy, pov', '', [person(male + ', profile')], 'portrait');
    expect(head.tag).toBe('1boy');
    const carry = lintAndFixFrame('1girl, 1boy, piggyback', '', [person('girl'), person(male)], 'portrait');
    expect(carry.characters[1].tag).toContain('source#piggyback');
  });
  it('W7-8 F97_4 将剖面描述改为连续侧视，保留桌面描述和后续句子', () => {
    const image = single('girl', '', '1girl, cutaway view showing beneath wooden table, dining room',
      'A side cutaway composition splits the dining table plane: two diners sit across from each other. Warm light.');
    expect(image.tag).toBe('1girl, dining room, from side');
    expect(image.nl).toBe('A continuous low side view across dining table plane: two diners sit across from each other. Warm light.');
    expect(lintAndFixFrame(image.tag, image.nl, image.characters, image.size)).toEqual(image);
  });
  it.each(['cutaway', 'cutaway shot', 'split-screen', 'split screen', 'splitview', 'split-panel', 'comic panel',
    'comic panels', 'multiple views', '1.2::SPLIT_VIEW::'])('W7-8 清除 %s，保留其他角度和普通物件', cue => {
    const image = single('girl', '', '1girl, ' + cue + ', from above, wooden panel, window screen',
      'A cutaway view shows the floor. A split-screen shows two hands.');
    expect(image.tag).toBe('1girl, from above, wooden panel, window screen');
    expect(image.nl).toBe('A continuous side view shows the floor. A continuous side view shows two hands.');
  });
});

describe('W5-4 遮挡与服装位置按人清洗', () => {
  const person = (tag: string, nl = '') => ({ name: '甲', tag, nl });
  it.each([
    'covered nipples', 'pasties', 'covering own breasts', 'covering her chest', 'covering nipples',
    'arm across her chest', 'hands over breasts', 'arms shielding own chest', 'hand hiding breast',
    'hands on own chest', 'clutching a folded shirt against her chest', 'holding a towel over her breasts',
    'hugging a pillow across own chest', 'pressing the fabric against her chest', 'pulling a sheet over her chest',
    'wrapping a jacket across her breasts', 'clothes over her chest', 'towel covering breasts', 'bedsheet hiding chest',
    'hoodie over chest', 'breasts covered', 'under blanket', 'covered by blanket', 'from behind',
    'lying on stomach', 'back turned', '1.2::ARMS_OVER_HER_CHEST::',
  ])('角色标签或 NL 包含 %s 均阻止自动补词，另一角色不受影响', cue => {
    for (const inNl of [true, false]) {
      const tag = inNl ? 'girl, nude' : 'girl, nude, ' + cue;
      const nl = inNl ? 'She is ' + cue.toUpperCase().replaceAll(' ', '_') + '.' : '';
      const result = lintAndFixFrame('2girls', '', [person(tag, nl), person('girl, topless')], 'portrait');
      // W7-5 明确用浴巾遮胸时还要消除冲突的裸身标签。
      const expected = cue.includes('towel') ? tag.replace('nude', 'bare shoulders') : tag;
      expect(result.characters.map(c => c.tag)).toEqual([expected, 'girl, topless, nipples']);
    }
  });
  it('不主动删除明确写出的标签，手持物远离胸前时不判作遮挡', () => {
    const frame = lintAndFixFrame('2girls', '', [
      person('girl, nude, nipples, back turned'), person('girl, nude', 'Holding a towel over her shoulders.'),
    ], 'portrait');
    expect(frame.characters.map(c => c.tag)).toEqual(['girl, nude, nipples, back turned', 'girl, nude, nipples']);
  });
  it.each(['panties pulled down', 'panties down', 'panties around thighs', 'panties aside', 'panties to the side',
    'underwear pulled down', 'underwear aside', 'panties on one leg', '1.2::PANTIES_AROUND_ANKLES::'])(
    '%s 只消除同一人的静态重复标签', displaced => {
      const frame = lintAndFixFrame('2girls', '', [
        person('girl, exposed_panties, 1.1::panties::, ' + displaced + ', skirt'),
        person('girl, exposed panties, panties'),
      ], 'portrait');
      expect(frame.characters.map(c => c.tag)).toEqual(['girl, ' + displaced + ', skirt', 'girl, exposed panties, panties']);
    },
  );
});

describe('W5-5 半闭眼不触发闭眼清洗', () => {
  it.each(['half-closed eyes', 'half closed eyes', 'partially closed eyes', 'semi-closed eyes', '1.2::half_closed_eyes::'])(
    'Base 和角色保留 %s 的瞳色和视线', cue => {
      const base = '1girl, dark brown eyes, ' + cue;
      const tag = 'girl, dark brown eyes, looking at viewer, ' + cue;
      const result = lintAndFixFrame(base, '', [{ name: '甲', tag, nl: '' }], 'portrait');
      expect(result.tag).toBe(base);
      expect(result.characters[0].tag).toBe(tag);
    },
  );
});

describe('W3-4 单腿模板与已有环境、姿势', () => {
  const frame = (place: string, pose = 'lying on back', nl = '') => lintAndFixFrame(
    '2girls, foot licking, ' + place, nl, [
      { name: '甲', tag: 'girl, ' + pose, nl: '' },
      { name: '乙', tag: 'girl, kneeling, source#foot licking', nl: '' },
    ], 'portrait',
  );
  it.each(['bathtub', 'bathroom', 'shower', 'tub', 'sofa', 'couch', 'chair', 'bench', 'car', 'wooden_floor', 'outdoors'])(
    '%s 无床时只补单腿前伸，配对仍生效', place => {
      const result = frame(place);
      expect(result.size).toBe('landscape');
      expect(result.characters[0].tag).toContain('target#foot licking, one leg extended forward');
      expect(result.characters[0].tag).not.toContain('other leg flat on bed');
      expect(result.characters[1].tag).toBe('girl, kneeling, source#foot licking');
    },
  );
  it('仅 Base NL 出现非床铺环境也会阻止补床，其他单腿描述不被覆盖', () => {
    const target = frame('indoors', 'one leg raised', 'A white BATHTUB.').characters[0];
    expect(target.tag).toBe('girl, one leg raised, target#foot licking');
  });
  it.each(['leg extended toward right', 'left leg raised', 'right leg lifted', 'leg lifted slightly', '1.2::ONE_LEG_EXTENDED::'])(
    'W5-4 保留 %s，不再重复注入前伸姿势', pose => {
      expect(frame('chair', pose).characters[0].tag).toBe('girl, ' + pose + ', target#foot licking');
    },
  );
  it.each(['bed', 'bedroom', 'bedsheets', 'pillow', ''])('床铺语境或未知环境 %s 仍使用标准模板', place => {
    const result = frame(place ? 'chair' : 'carpet', 'sitting', place);
    expect(result.characters[0].tag).toContain('one leg extended forward, other leg flat on bed');
  });
  it.each(['legs together', 'legs pressed together', 'legs lifted together', 'both legs raised', 'both legs bent',
    'kneeling', 'standing', 'standing on the left', 'legs_pressed_together'])(
    '保留目标已有的 %s，不叠加单腿模板', pose => {
      const target = frame('bedroom', pose).characters[0];
      expect(target.tag).toBe('girl, ' + pose + ', target#foot licking');
    },
  );
  it('多人镜只给明确的目标补动作，不改变旁观者', () => {
    const result = lintAndFixFrame('3girls, foot licking, bed', '', [
      { name: '甲', tag: 'girl, sitting', nl: '' },
      { name: '乙', tag: 'girl, target#foot licking', nl: '' },
      { name: '丙', tag: 'girl, source#foot licking', nl: '' },
    ], 'portrait');
    expect(result.characters[0].tag).toBe('girl, sitting');
    expect(result.characters[1].tag).toContain('one leg extended forward, other leg flat on bed');
    expect(result.characters[2].tag).toBe('girl, source#foot licking');
  });
});

describe('W3-6 电话话筒与独立麦克风', () => {
  const frame = (base: string, nl: string, first: string, second = 'boy') => lintAndFixFrame(base, nl, [
    { name: '甲', tag: first, nl: 'She speaks.' }, { name: '乙', tag: second, nl: '' },
  ], 'portrait');
  it.each(['smartphone', 'cellphone', 'phone', 'mobile phone'])('%s 场景改写遮挡动作，清掉其他话筒标签', phone => {
    const result = frame(phone + ', microphone, wireless microphone, indoors', '',
      'girl, hand covering microphone, covering the microphone, microphone stand, smiling', 'boy, holding a microphone');
    expect(result.tag).toBe(phone + ', indoors');
    expect(result.characters.map(c => c.tag)).toEqual(['girl, hand covering phone bottom, smiling', 'boy']);
    expect(result.characters[0].nl).toBe('She speaks.');
  });
  it('仅 Base NL 出现手机也生效，保留权重、左右限定及原 NL', () => {
    const nl = 'She answers a PHONE.';
    const result = frame('desk_microphone', nl, 'girl, 1.2::left_hand_covering_the_microphone::, microphone');
    expect(result.tag).toBe('');
    expect(result.nl).toBe(nl);
    expect(result.characters[0].tag).toBe('girl, 1.2::left hand covering phone bottom::');
  });
  it('其他角色持手机时也清理全帧，交互在改写后配对', () => {
    const result = frame('microphone, night', '', 'girl, source#covering microphone', 'boy, holding smartphone');
    expect(result.tag).toBe('night');
    expect(result.characters.map(c => c.tag)).toEqual([
      'girl, source#hand covering phone bottom', 'boy, holding smartphone, target#hand covering phone bottom',
    ]);
  });
  it.each(['singing', 'singer', 'karaoke', 'ktv', 'stage', 'concert', 'interview', 'podcast', 'studio', 'broadcast', 'announcer'])(
    '%s 语境保留真实麦克风', word => {
      const first = 'girl, hand covering microphone';
      const base = 'cellphone, microphone';
      for (const result of [frame(base + ', ' + word, '', first), frame(base, 'A ' + word + '.', first),
        frame(base, '', first, 'boy, ' + word)]) {
        expect(result.tag).toContain('microphone');
        expect(result.characters[0].tag).toBe(first);
      }
    },
  );
  it('没有手机或仅有相似词时不改写', () => {
    const result = frame('microphone, headphones', '', 'girl, hand covering microphone');
    expect(result.tag).toBe('microphone, headphones');
    expect(result.characters[0].tag).toBe('girl, hand covering microphone');
  });
});

describe('W2-8/9 POV 手数与道具归属', () => {
  const person = (tag: string, name = '甲', nl = '') => ({ name, tag, nl });
  const fix = (base: string, ...actors: string[]) => lintAndFixFrame(
    base, '', actors.map((tag, i) => person(tag, String(i))), 'portrait',
  );

  it.each(['one hand raised', 'single male hand', 'right hand holding key', 'left_hand', 'single arm'])(
    '观察者 %s 单手动作同时清理 Base 和观察者复数，不动对方', action => {
      const frame = fix('1girl, 1boy, pov, POV hands', 'girl, left hand, both hands raised',
        'boy, head out of frame, pov_hands, ' + action);
      expect(frame.tag).toBe('1girl, 1boy, pov');
      expect(frame.characters.map(c => c.tag)).toEqual([
        'girl, left hand, both hands raised', 'boy, head out of frame, ' + action,
      ]);
    },
  );
  it('单手信息可以只在 NL 中，双手信息同样有效，第三人称不处理', () => {
    const base = 'pov, pov hands';
    const tag = 'boy, head out of frame, pov hands';
    const fixNl = (nl: string) => lintAndFixFrame(base, '', [person(tag, '甲', nl)], 'portrait');
    expect(fixNl('One male hand enters.').tag).toBe('pov');
    for (const nl of ['Both hands, right hand visible.', 'Two hands, left hand open.', 'Left hand and right hand.', 'Both arms and one hand.']) {
      expect(fixNl(nl)).toMatchObject({ tag: base, characters: [{ tag }] });
    }
    expect(fix('side view', tag + ', right hand open').characters[0].tag).toContain('pov hands');
  });
  it('pov hands 是唯一识别标记时，降级后重复清洗仍能认出观察者', () => {
    const frame = fix('1girl, 1boy, pov, pov hands', 'girl', 'boy, pov hands, right hand holding mug');
    expect(frame.tag).toBe('1girl, 1boy, pov');
    expect(frame.characters[1].tag).toBe('boy, head out of frame, right hand holding mug');
    expect(lintAndFixFrame(frame.tag, frame.nl, frame.characters, frame.size)).toEqual(frame);
  });

  it.each([
    ['thermos cup', 'holding thermos cup', 'passing thermos cup'],
    ['large hiking backpack', 'pushing backpack', 'catching backpack'],
    ['open black backpack', 'backpack', 'black backpack'],
    ['small metal key', 'offering key', 'key in palm'],
  ])('双人传递 %s 仅移除 Base 孤立副本，角色原词和其他道具不动', (prop, a, b) => {
    const frame = fix('1girl, 1boy, ' + prop + ', umbrella, rain', 'girl, ' + a, 'boy, ' + b);
    expect(frame.tag).toBe('1girl, 1boy, umbrella, rain');
    expect(frame.characters.map(c => c.tag)).toEqual(['girl, ' + a, 'boy, ' + b]);
    expect(lintAndFixFrame(frame.tag, frame.nl, frame.characters, frame.size)).toEqual(frame);
  });

  it.each(['thermos cup', 'thermos', 'cup', 'mug', 'smartphone', 'phone', 'cellphone', 'key', 'metal key',
    'backpack', 'hiking backpack', 'handbag', 'purse', 'umbrella', 'knife', 'utility knife', 'bottle', 'water bottle',
    'wet wipe', 'towel', 'screwdriver', 'chocolate bar', 'candy bar', 'book', 'notebook', 'envelope', 'flower crown'])(
    '单角色手持 %s 时清除独立物件，保留原动作', prop => {
      const frame = fix('1girl, 1.2::' + prop.replaceAll(' ', '_') + '::, rain', 'girl, holding ' + prop);
      expect(frame.tag).toBe('1girl, rain');
      expect(frame.characters[0].tag).toBe('girl, holding ' + prop);
    },
  );
  it.each(['passing', 'handing', 'pushing', 'catching', 'giving', 'receiving', 'source#offer', 'target#offer'])(
    '%s 提到同一物件时移除 Base，不能把手持动作归给另一物件', action => {
      expect(fix('phone, book, key', 'girl, ' + action + ' smartphone, book, red book').tag).toBe('book, key');
    },
  );
  it('不误删地面、背景、包内物、复合场景、长描述、相似词以及只有单人静态提及的物件', () => {
    const context = ['office desk with audio equipment in background', 'black pantyhose inside open backpack',
      'socks inside backpack', 'backpack on floor', 'on ground backpack', 'backpack in background',
      'scattered backpack', 'desk with backpack', 'very large open black backpack', 'backpack strap',
      'key light', 'cupboard', 'notebook', 'book', 'opening backpack', 'girl wearing backpack'];
    const frame = fix(context.join(', '), 'girl, holding backpack, holding key, holding cup, book, red book');
    expect(frame.tag).toBe(context.join(', '));
  });
  it.each(['handbag', 'purse', 'bag'])('手持 %s 与带子同时出现时只删同槽冗余，单独握带不删', bag => {
    const strap = 'right hand holding ' + bag + ' strap';
    const frame = fix('1girl, 1boy', 'girl, ' + strap + ', holding ' + bag + ', shoulder strap', 'boy, ' + strap);
    expect(frame.characters.map(c => c.tag)).toEqual(['girl, holding ' + bag + ', shoulder strap', 'boy, ' + strap]);
  });
});

describe('W6-5 POV 朝向、被动衣物接触与动作规范化', () => {
  const person = (tag: string, nl = '') => ({ name: '甲', tag, nl });
  const fix = (base: string, ...actors: string[]) => lintAndFixFrame(base, '', actors.map(tag => person(tag)), 'portrait');
  const observer = 'boy, head out of frame';
  const grab = "grabbing another's ass", hips = "hands on another's hips";
  const base = '1girl, 1boy, pov, cowgirl position';

  it.each([grab, "hands on another's buttocks", "holding another's buttocks", "squeezing another's buttocks"])(
    'F73_3 正面骑乘把观察者的 %s 归到髋部，去重且不改另一人', contact => {
      const other = 'girl, ' + contact;
      const frame = fix(base, other, [observer, contact, hips].join(', '));
      expect(frame.characters.map(ch => ch.tag)).toEqual([other, observer + ', ' + hips]);
      expect(lintAndFixFrame(frame.tag, frame.nl, frame.characters, frame.size)).toEqual(frame);
    },
  );
  it('角色槽也能提供骑乘标签，完整男性角色与非 POV 保持原动作', () => {
    const partial = observer + ', ' + grab;
    expect(fix('pov', 'girl, 1.2::COWGIRL_POSITION::', partial).characters[1].tag).toBe(observer + ', ' + hips);
    expect(fix('cowgirl position', 'girl', partial).characters[1].tag).toBe(partial);
    expect(fix('pov', 'girl', partial).characters[1].tag).toBe(partial);
    expect(fix(base, 'boy, ' + grab).characters[0].tag).toBe('boy, ' + grab);
  });
  it.each(['reverse cowgirl', 'from behind', 'back_turned', 'facing away'])('背面线索 %s 出现在任意槽时保留原动作', cue => {
    const partial = observer + ', ' + grab;
    expect(fix(base + ', ' + cue, 'girl', partial).characters[1].tag).toBe(partial);
    expect(fix(base, 'girl, ' + cue, partial).characters[1].tag).toBe(partial);
    expect(lintAndFixFrame(base, '', [person('girl', cue), person(partial)], 'portrait').characters[1].tag).toBe(partial);
  });
  it('F68_1 在动作配对之前将 hairpat 规范为 headpat，保留非关系词并去重', () => {
    const pair = fix('1girl, 1boy', 'girl, target#HAIRPAT, target#headpat, hairpat', 'boy, source#hairpat');
    expect(pair.characters.map(ch => ch.tag)).toEqual(['girl, target#headpat, hairpat', 'boy, source#headpat']);
    expect(fix('pov', 'girl, target#hairpat', observer).characters[1].tag).toBe(observer + ', source#headpat');
    expect(fix('pov', 'girl', observer + ', source#hairpat').characters[0].tag).toBe('girl, target#headpat');
  });

  const hands = 'pov, 1.2::POV_HANDS::';
  it.each(['shirt hem', 'edge of shirt grabbed', 'hem_grabbed', 'collar grabbed'])(
    'F86_3 被动接触 %s 去掉 Base 中多余的双手，保留另一人的主动动作', contact => {
      const target = observer + ', ' + contact;
      const source = 'girl, grabbing shirt hem, both hands';
      const frame = fix(hands, source, target);
      expect(frame.tag).toBe('pov');
      expect(frame.characters.map(ch => ch.tag)).toEqual([source, target]);
    },
  );
  it('必须有男性观察者，且每个观察者都只有被动接触', () => {
    const passive = observer + ', shirt hem';
    expect(fix(hands, 'girl, shirt hem').tag).toBe(hands);
    expect(fix(hands, 'girl', observer).tag).toBe(hands);
    expect(fix(hands, 'girl', passive, observer + ', collar grabbed').tag).toBe('pov');
    expect(fix(hands, 'girl', passive, observer + ', arm visible').tag).toBe(hands);
    expect(fix('pov hands', 'girl', passive).tag).toBe('pov hands');
    expect(lintAndFixFrame(hands, '', [person(passive, 'Both hands reach forward.')], 'portrait').tag).toBe(hands);
    for (const cue of ['hand', 'hands', 'arm', 'arms', 'forearm', 'finger', 'thumb', 'palm', 'fist', 'wrist', 'holding',
      'grabbing', 'gripping', 'touching', 'reaching', 'stroking', 'patting', 'pulling', 'pushing', 'lifting', 'penis',
      'crotch', 'pov crotch', 'pov hands']) {
      expect(fix(hands, 'girl', passive + ', ' + cue).tag, cue).toBe(hands);
    }
  });
});

describe('W6-5 F83/F85/F87 道具去重', () => {
  it.each([
    ['foam kick pad', 'kick pad'], ['foam pad', 'foam kick pad'], ['kick pad', 'foam pad'], ['dagger', 'dagger'],
    ['wild berries', 'berries'], ['berries', 'wild berries'], ['wireless earbuds', 'earbud'], ['earbuds', 'wireless earbud'],
    ['wireless earbud', 'earbuds'], ['milk tea cup', 'milk tea cup'],
  ])('去掉 Base 的 %s 副本，保留 %s 的动作、背景和其他物品', (base, held) => {
    const props = '1.2::' + base.replaceAll(' ', '_') + '::';
    const context = '1girl, ' + base + ' on table, cup, knife';
    const person = { name: '甲', tag: 'girl, holding ' + held, nl: '' };
    const frame = lintAndFixFrame(context + ', ' + props, '', [person], 'portrait');
    expect(frame.tag).toBe(context);
    expect(frame.characters).toEqual([person]);
    const mention = { ...person, tag: 'girl, ' + held };
    expect(lintAndFixFrame(props, '', [mention], 'portrait').tag).toBe(props);
    expect(lintAndFixFrame(props, '', [mention, { ...person, tag: 'boy, ' + base }], 'portrait').tag).toBe('');
  });
});

describe('W5-4 道具别名归一化', () => {
  it.each([
    ['comb', 'comb'], ['hairbrush', 'hairbrush'], ['helmet', 'helmet'], ['ticket', 'ticket'],
    ['iron pipe', 'pipe'], ['pipe', 'steel pipe'], ['steel pipe', 'metal pipe'], ['metal pipe', 'iron pipe'],
    ['baseball bat', 'bat'], ['banana', 'banana'], ['vinyl record sleeve', 'record sleeve'],
    ['record sleeve', 'vinyl record'], ['vinyl record', 'vinyl record sleeve'],
  ])('Base 的 %s 与手持的 %s 去重，保留背景实物和未被拿起的物品', (base, held) => {
    const tag = 'boy, holding ' + held;
    const setting = '1boy, ' + base + ' on table, book';
    const frame = lintAndFixFrame(setting + ', 1.2::' + base.replaceAll(' ', '_') + '::', '',
      [{ name: '甲', tag, nl: '' }], 'portrait');
    expect(frame.tag).toBe(setting);
    expect(frame.characters[0].tag).toBe(tag);
    expect(lintAndFixFrame(base, '', [{ name: '甲', tag: 'boy, ' + held, nl: '' }], 'portrait').tag).toBe(base);
  });
});

describe('W4-4 手持道具去重与正面 POV 拍肩', () => {
  const person = (tag: string) => ({ name: '', tag, nl: '' });
  const fix = (base: string, ...actors: string[]) => lintAndFixFrame(base, '', actors.map(person), 'portrait');
  it.each([
    ['cotton swab', 'first aid cotton swab'], ['first aid cotton swab', 'cotton swab'],
    ['medicine bottle', 'medicine bottle'], ['voice recorder', 'recorder'], ['recorder', 'voice recorder'],
    ['flashlight', 'flashlight'], ['plush cat', 'plush cat'], ['plush toy', 'plush toy'],
    ['textbook', 'open textbook'], ['open textbook', 'textbook'], ['badminton racket', 'racket'],
    ['racket', 'badminton racket'], ['fishing rod', 'bamboo fishing rod'], ['bamboo fishing rod', 'fishing rod'],
  ])('Base 的 %s 与角色手持的 %s 只保留角色动作，保留背景物件', (base, held) => {
    const action = 'girl, holding ' + held;
    const frame = fix('1girl, 1boy, 1.2::' + base.replaceAll(' ', '_') + '::, ' + base + ' on table', action, 'boy');
    expect(frame.tag).toBe('1girl, 1boy, ' + base + ' on table');
    expect(frame.characters[0].tag).toBe(action);
    expect(fix(base, 'girl, ' + held).tag).toBe(base);
  });

  const pat = "hand on another's shoulder";
  const observer = 'boy, head out of frame, one hand reaching forward, patting shoulder';
  it.each(['facing viewer', 'looking at viewer', 'looking straight at viewer', 'looking_up_at_viewer'])(
    'F49_6 %s 时清除双向拍肩标签，单侧补齐后也清除，其他配对不动', facing => {
      for (const action of [pat, 'shoulder pat']) {
        const target = 'girl, ' + facing + ', target#holding hands';
        const source = observer + ', source#holding hands';
        for (const [a, b] of [['', ', target#' + action], [', source#' + action, ''], [', source#' + action, ', target#' + action]]) {
          const frame = fix('1girl, 1boy, pov', source + a, target + b);
          expect(frame.characters.map(ch => ch.tag)).toEqual([source, target]);
          expect(lintAndFixFrame(frame.tag, frame.nl, frame.characters, frame.size)).toEqual(frame);
        }
      }
    },
  );
  it.each(['from behind', 'back turned', 'looking back'])('POV 目标含 %s 时不移除拍肩配对', back => {
    const tags = ['girl, ' + back + ', looking at viewer, target#' + pat, observer + ', source#' + pat];
    expect(fix('1girl, 1boy, pov', ...tags).characters.map(c => c.tag)).toEqual(tags);
  });
  it('F49_4 第三人称、无明确观察者或目标方向不明时保持拍肩配对', () => {
    for (const [base, source, target] of [
      ['1girl, 1boy, from side', 'boy, standing beside another', 'girl, facing viewer'],
      ['1girl, 1boy', observer, 'girl, facing viewer'],
      ['1girl, 1boy, pov', 'boy, pov hand', 'girl, facing viewer'],
      ['1girl, 1boy, pov', observer, 'girl, looking down'],
    ]) {
      const frame = fix(base, target + ', target#' + pat, source + ', source#' + pat);
      expect(frame.characters[0].tag).toBe(target + ', target#' + pat);
      expect(frame.characters[1].tag).toContain('source#' + pat);
    }
  });
  it('多人 POV 只移除正面目标的配对，背面角色仍有目标时保留观察者来源', () => {
    const frame = lintAndFixFrame('2girls, 1boy, pov', 'First-person view.', [
      person('girl, facing viewer, target#shoulder pat, target#' + pat),
      person('girl, back turned, target#shoulder pat'),
      person(observer + ', source#shoulder pat, source#' + pat),
    ], 'portrait');
    expect(frame.characters.map(c => c.tag)).toEqual([
      'girl, facing viewer', 'girl, back turned, target#shoulder pat', observer + ', source#shoulder pat',
    ]);
  });
});

describe('lintAndFixFrame deterministic post-processing', () => {
  it.each([
    ['hug from behind', 'source#arm around waist, right hand under skirt'],
    ['hug from behind', 'left hand groping clothed breast, right hand under skirt'],
    ['hug', 'left_hand_on_shoulder, source#arm around waist'],
    ['hug', 'left hand on shoulder, right hand holding bag'],
    ['hug', 'both hands holding bag'],
  ])('F08 两手动作覆盖 %s 时同步去掉另一侧的拥抱且不被补回 (%s)', (hug, actions) => {
    const frame = lintAndFixFrame('1girl, 1boy', '', [
      { name: '甲', tag: 'girl, target#' + hug, nl: '' },
      { name: '乙', tag: 'boy, source#' + hug + ', ' + actions, nl: '' },
    ], 'portrait');
    expect(frame.characters.map(c => c.tag)).toEqual([
      actions.includes('arm around waist') ? 'girl, target#arm around waist' : 'girl', 'boy, ' + actions,
    ]);
    expect(lintAndFixFrame(frame.tag, frame.nl, frame.characters, frame.size)).toEqual(frame);
  });

  it('拥抱只有一只手、同侧手重复或另一角色双手忙时不误删，仍自动配对', () => {
    const frame = lintAndFixFrame('1girl, 1boy', '', [
      { name: '甲', tag: 'girl, left hand raised, right hand holding bag', nl: '' },
      { name: '乙', tag: 'boy, source#hug from behind, left hand on shoulder, left hand raised', nl: '' },
    ], 'portrait');
    expect(frame.characters[0].tag).toContain('target#hug from behind');
    expect(frame.characters[1].tag).toContain('source#hug from behind');
  });

  it('F11 同方向同对象主动和被动重复动作保留首词，双人配对不重新引入重复', () => {
    const frame = lintAndFixFrame('1girl, 1boy', '', [
      { name: '甲', tag: 'girl, source#pinching ear, source#ear pinched, source#pinching cheek', nl: '' },
      { name: '乙', tag: 'boy, target#ear pinched, target#pinching ear', nl: '' },
    ], 'portrait');
    expect(frame.characters.map(c => c.tag)).toEqual([
      'girl, source#pinching ear, source#pinching cheek', 'boy, target#ear pinched, target#pinching cheek',
    ]);
  });

  it('同词干去重区分方向、动作及左右部位，多人不串删拥抱', () => {
    const frame = lintAndFixFrame('3girls', '', [
      { name: '甲', tag: 'source#grabbing wrist, source#wrist grabbed, target#grabbing wrist, source#touching wrist', nl: '' },
      { name: '乙', tag: 'target#hug, source#pinching left ear, source#pinching right ear', nl: '' },
      { name: '丙', tag: 'source#hug, left hand raised, right hand holding bag', nl: '' },
    ], 'portrait');
    expect(frame.characters.map(c => c.tag)).toEqual([
      'source#grabbing wrist, target#grabbing wrist, source#touching wrist',
      'target#hug, source#pinching left ear, source#pinching right ear', 'left hand raised, right hand holding bag',
    ]);
  });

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

describe('全局接触动作同步清理', () => {
  const person = (tag: string) => ({ name: '', tag, nl: '' });

  it('共享主动、被动与加权接触词干，并保留左右和方向', () => {
    expect(contactKey('1.2::source#holding_hands::')).toBe('source#hold hands');
    expect(contactKey('target#hands held')).toBe('target#hold hands');
    expect(contactKey('target#left ear pinched')).toBe('target#pinch left ear');
    expect(contactKey('source#pinching right ear')).toBe('source#pinch right ear');
    expect(contactKey('holding hands')).toBeUndefined();
  });

  it('已有左右手接触时同步移除加权拥抱，未触发裁剪则保留', () => {
    const frame = (detail: string) => lintAndFixFrame('1girl, 1boy, 1.2::hug::, hug from behind, indoors', '', [
      person('girl, source#hug, left hand on shoulder' + detail), person('boy, target#hug'),
    ], 'portrait');
    expect(frame(', right hand on waist').tag).not.toMatch(/hug/);
    expect(frame('').tag).toContain('1.2::hug::');
  });

  it('POV 具体按压手位移除 Base 中宽泛按摩，不删地点', () => {
    const result = lintAndFixFrame('1girl, 1boy, pov, massage, shoulder massage, massage room', '', [
      person('girl, target#shoulder massage'), person('boy, head out of frame, pov hands, source#shoulder massage'),
    ], 'landscape');
    expect(result.tag.split(', ')).toContain('massage room');
    expect(result.tag.split(', ')).not.toContain('massage');
    expect(result.tag).not.toContain('shoulder massage');
    expect(result.characters.map(c => c.tag).join()).not.toContain('#shoulder massage');
  });
});

describe('v3.5 画面清洗', () => {
  it('画外观察者旁观互看男女时剥离互动 POV 并保留侧角，面对观察者的单女或双女互动则保留 POV', () => {
    const couple = [{ name: 'A', tag: 'girl, looking at each other', nl: '' },
      { name: 'B', tag: 'boy, profile', nl: '' }];
    expect(lintAndFixFrame('pov, from side', '', couple, 'portrait', { viewerId: 'C03' }).tag).toBe('from side');
    expect(lintAndFixFrame('pov, from side', '', couple, 'portrait').tag).toBe('from side');

    const ffmInteractive = [
      { name: 'A', tag: 'girl, smiling, looking at viewer', nl: '' },
      { name: 'B', tag: 'girl, leaning forward, looking at viewer', nl: '' },
    ];
    expect(lintAndFixFrame('2girls, pov, upper body', '', ffmInteractive, 'landscape', { viewerId: 'C01' }).tag)
      .toContain('pov');

    const cctv = [{ name: 'A', tag: 'girl, sitting, looking at viewer', nl: '' }];
    const cctvRes = lintAndFixFrame(
      '1girl, solo, pov, security camera view, high angle',
      'Viewed from a bedroom security camera at night.',
      cctv,
      'portrait',
      { viewerId: 'C01' },
    );
    expect(cctvRes.tag).not.toContain('pov');
    expect(cctvRes.characters[0].tag).not.toContain('looking at viewer');

    const selfie = [{ name: 'A', tag: 'girl, one arm extended toward viewer, looking at viewer', nl: '' }];
    const selfieRes = lintAndFixFrame('1girl, solo, selfie, pov, upper body', '', selfie, 'portrait', { viewerId: 'C01' });
    expect(selfieRes.tag).toContain('pov');
    expect(selfieRes.characters[0].tag).toContain('looking at viewer');
  });
  it('清理双棒的全部正向通道且重复执行结果不变', () => {
    const removedEffects: string[] = [];
    const result = lintAndFixFrame('raw photo, 1.3::motion blur, cafe::', 'She runs with action lines.', [
      { name: 'A', tag: 'girl, afterimages, running', nl: 'She waves with motion trails.' },
    ], 'portrait', { removedEffects });
    expect(result).toMatchObject({ tag: '1.3::cafe::', nl: 'She runs.',
      characters: [{ tag: 'girl, running', nl: 'She waves.' }] });
    expect(removedEffects).toEqual(expect.arrayContaining(['raw photo', 'motion blur', 'action lines', 'afterimages', 'motion trails']));
    expect(lintAndFixFrame(result.tag, result.nl, result.characters, result.size)).toEqual(result);
  });
  it.each(['slap', 'slaps', 'slapped', 'slapping'])('归一 %s 的双侧配对，保留首个动作和左右限定', verb => {
    const first = "source#slapping another's face";
    expect(contactKey(first)).toBe(contactKey('source#' + verb));
    expect(contactKey('source#slapping left hand')).not.toBe(contactKey('source#slapping right hand'));
    const result = lintAndFixFrame('2girls', '', [
      { name: 'A', tag: 'girl, ' + first + ', source#' + verb, nl: '' },
      { name: 'B', tag: 'girl, target#slapped', nl: '' },
    ], 'portrait');
    expect(result.characters.map(c => c.tag)).toEqual(['girl, ' + first, 'girl, target#slapped']);
  });
  it('isSingleHand 识别单数单臂动作并排除双手动作', () => {
    expect(isSingleHand(['extending arm', 'holding pen'])).toBe(true);
    expect(isSingleHand(['outstretched arm', 'offering cup'])).toBe(true);
    expect(isSingleHand(['both arms', 'extending arm'])).toBe(false);
    expect(isSingleHand(['left hand', 'right hand'])).toBe(false);
  });
});

describe('v3.5.3 旁观检测与视线清理', () => {
  const woman = { name: 'A', tag: 'girl, looking_at_viewer', nl: '' };
  const man = { name: 'B', tag: 'boy, waving_at_viewer', nl: '' };

  it('Base 中的配对动作足以剥离旁观 POV，并保留动作标签', () => {
    const result = lintAndFixFrame('2girls, pov, 1.2::holding_hands::', '', [
      woman, { ...man, tag: 'girl' },
    ], 'portrait', { viewerId: 'C09' });
    expect(result.tag).toBe('2girls, 1.2::holding_hands::');
  });

  it.each([{}, { viewerId: 'C09' }])('全员对观者互动保留 POV，侧脸、背景或散步仍剥离', settings => {
    const check = (partner: typeof man) => lintAndFixFrame(
      'pov, upper body', '', [woman, partner], 'portrait', settings,
    ).tag.split(', ');
    expect(check(man)).toContain('pov');
    expect(check({ ...man, tag: 'boy', nl: 'He talks to the viewer.' })).toContain('pov');
    for (const cue of ['profile', 'background']) {
      expect(check({ ...man, tag: man.tag + ', ' + cue })).not.toContain('pov');
    }
    expect(check({ ...man, tag: 'boy, walking' })).not.toContain('pov');
    expect(check({ ...man, tag: 'boy' })).not.toContain('pov');
  });

  it.each([
    'She noticed her phone light up.',
    'She discovered a scratch on the desk.',
    'She caught a ball.',
  ])('清理监控的双通道镜头视线，保留无关事件 %s', event => {
    const result = lintAndFixFrame(
      'pov, security camera view, 1.2::looking_at_camera::, eye contact',
      event + ' The seated woman looks directly into the lens. She looks directly into the lens and picks up a book. The clock ticks.',
      [{ ...woman, nl: "She puts the book on the desk, looking directly at the camera, then folds her hands. Meeting the viewer’s gaze." }],
      'portrait', { viewerId: 'C09' },
    );
    expect(result.tag).toBe('security camera view, -1::timestamp, watermark, ui, overlay::');
    expect(result.nl).toBe(event + ' She picks up a book. The clock ticks.');
    expect(result.characters[0]).toMatchObject({
      tag: 'girl', nl: 'She puts the book on the desk, then folds her hands.',
    });
  });

  it.each([
    'She noticed the camera and looks directly into the lens.',
    'She caught him peeking and looks directly into the lens.',
    'She is looking back at the camera.',
  ])('察觉偷窥或监控仍保留基底及角色视线 %s', nl => {
    const result = lintAndFixFrame('pov, hidden camera, looking at viewer', '', [{ ...woman, nl }], 'portrait');
    expect(result.tag).toBe('hidden camera, looking at viewer');
    expect(result.characters[0]).toEqual({ ...woman, nl });
  });
});

describe('Action and observer refinements', () => {
  it('accepts the native numeric action and normalizes nipple sucking in both forms', () => {
    expect(normalizeInteractionTag('69')).toBe('69');
    expect(normalizeInteractionTag('mutual#69')).toBe('mutual#69');
    expect(normalizeInteractionTag('1.2::mutual#69::')).toBe('1.2::mutual#69::');
    expect(normalizeInteractionTag('mutual#123')).toBeUndefined();
    expect(normalizeInteractionTag('nipple sucking')).toBe('breast sucking');
    expect(normalizeInteractionTag('source#nipple sucking')).toBe('source#breast sucking');
  });

  it.each(['a hand reaches out', 'his hand is open', 'her hand grips the rail', 'male hand', 'foreground hand',
    'hand covered in paint', 'hand holding a mug', 'hand on the table'])('detects one visible hand in "%s"', cue => {
    expect(isSingleHand(['pov hands'], cue)).toBe(true);
    const frame = lintAndFixFrame('1girl, 1boy, pov, pov hands', '', [
      { name: 'Mira', tag: 'girl', nl: '' },
      { name: 'Jo', tag: 'boy, head out of frame, pov hands, ' + cue, nl: '' },
    ], 'portrait');
    expect(frame.tag.split(', ')).toContain('pov');
    expect(frame.tag).not.toContain('pov hands');
    expect(frame.characters[1].tag).not.toContain('pov hands');
  });

  it.each(['both hands', 'two bare hands', 'hands holding a mug', 'left hand, right hand'])(
    'retains the plural when there is also evidence of %s', cue => {
      expect(isSingleHand(['foreground hand', cue])).toBe(false);
    },
  );

  it.each(['unaware of being watched', 'secretly watching', 'without noticing', 'unaware, looking away',
    'unaware, not looking at viewer'])('removes solo interactive POV for "%s"', cue => {
    const character = { name: 'Mira', tag: 'girl, sitting, ' + cue, nl: '' };
    const policy = analyzeNonInteractiveObserver({
      baseTags: ['1girl', 'solo', 'pov'], chars: [{ tags: character.tag.split(', ') }], hasPartialObserver: false,
    });
    expect(policy).toEqual({ stripPov: true, stripViewerGaze: true });
    const frame = lintAndFixFrame('1girl, solo, pov', '', [character], 'portrait');
    expect(frame.tag.split(', ')).not.toContain('pov');
  });

  it('scrubs accidental viewer gaze on explicit covert frames and preserves normal solo POV', () => {
    const frame = lintAndFixFrame('1girl, solo, pov, secretly watching', 'The subject looks at the viewer.', [
      { name: 'Mira', tag: 'girl, looking at viewer, sitting', nl: 'She sits and looks at the viewer.' },
    ], 'portrait');
    expect([frame.tag, frame.nl, frame.characters[0].tag, frame.characters[0].nl].join(' '))
      .not.toMatch(/\bpov\b|look(?:s|ing)? at (?:the )?viewer/);
    for (const tag of ['sleeping', 'drowsy', 'looking at viewer', 'unaware, looking away, looking at viewer',
      'selfie, secretly watching']) {
      const interactive = lintAndFixFrame('1girl, solo, pov, ' + tag, '', [{ name: 'Mira', tag: 'girl', nl: '' }], 'portrait');
      expect(interactive.tag.split(', ')).toContain('pov');
    }
    expect(analyzeNonInteractiveObserver({
      baseTags: ['pov', 'secretly watching'], chars: [{ tags: ['girl'] }], hasPartialObserver: true,
    })).toEqual({ stripPov: false, stripViewerGaze: false });
  });
});

describe('v3.5.8 交互前缀清洗、负权重保护与固定不对称方向硬纠偏', () => {
  const pair = (boyTag: string, girlTag: string, base = '1girl, 1boy, indoors') => lintAndFixFrame(base, '', [
    { name: '甲', tag: `boy${boyTag ? ', ' + boyTag : ''}`, nl: '' },
    { name: '乙', tag: `girl${girlTag ? ', ' + girlTag : ''}`, nl: '' },
  ], 'portrait');

  it.each([
    'exhausted', 'tired', 'sleepy', 'shy', 'nervous', 'flushed', 'blushing', 'crying', 'smiling',
    'shocked', 'startled', 'angry', 'scared', 'happy', 'sad', 'dizzy', 'panting', 'trembling',
    'sweating', 'asleep', 'sleeping', 'unconscious', 'collapsed', 'unaware', 'relaxed', 'calm', 'relieved',
  ])('单人状态 %s 只保留在实际角色上，绝不经 syncPair 污染对手', state => {
    expect(pair(`source#${state}`, `target#${state}`).characters.map(c => c.tag)).toEqual([`boy, ${state}`, 'girl']);
    expect(pair('', `mutual#${state}`).characters.map(c => c.tag)).toEqual(['boy', `girl, ${state}`]);
  });

  it.each([
    ['extending drink', 'receiving drink', 'receiving drink'],
    ['offering coffee', 'accepting coffee', 'accepting coffee'],
    ['handing mug', 'being handed a mug', ''],
    ['passing the book', 'received the book', ''],
    ['reaching under blanket', 'touched under blanket', ''],
    ['reaching into a bag', '', ''],
  ])('非原生双动词 %s / %s 不互抄，丢弃被动语态垃圾短语', (action, other, expected) => {
    const frame = pair(`source#${action}`, other && `target#${other}`);
    expect(frame.characters.map(c => c.tag)).toEqual([`boy, ${action}`, expected ? `girl, ${expected}` : 'girl']);
    expect(lintAndFixFrame(frame.tag, frame.nl, frame.characters, frame.size)).toEqual(frame);
  });

  it('加权和下划线写法也清理前缀，互锁手指归为 mutual#', () => {
    expect(pair('1.2::SOURCE#VERY_TIRED::, source#interlocked_fingers, -0.5::source#smiling::',
      '1.1::target#blushing::, target#receiving_drink').characters.map(c => c.tag)).toEqual([
      'boy, 1.2::VERY_TIRED::, mutual#interlocked fingers, -0.5::source#smiling::', 'girl, receiving_drink',
    ]);
    expect(pair('', 'target#interlocked fingers').characters.map(c => c.tag)).toEqual(['boy', 'girl, mutual#interlocked fingers']);
  });

  it('未识别自造动作与普通持物不镜像到另一角色，合法定向动作双向补齐', () => {
    const actions = 'source#adjusting the lamp, source#holding a cup, source#pulling on blanket, source#kissing his own hand';
    const frame = pair(actions, 'target#turning the page');
    expect(frame.characters.map(c => c.tag)).toEqual([
      'boy, source#adjusting the lamp, holding a cup, source#pulling on blanket, source#kissing his own hand',
      'girl',
    ]);

    for (const action of [
      'hug', 'kiss', 'headpat', 'slap', 'pinch', 'bite', 'pull', 'pulling wrist', 'wiping tears', 'grab', 'pat',
      'carry', 'piggyback', 'princess carry', "hand on another's shoulder", 'massage',
    ]) {
      for (const res of [pair(`source#${action}`, ''), pair('', `target#${action}`)]) {
        const [source, target] = res.characters.map(c => c.tag.split(', '));
        expect(source, action).toContain(`source#${action}`);
        expect(target, action).toContain(`target#${action}`);
      }
    }
  });

  it('异性双人固定不对称亲密动作方向硬纠偏（专治 F30_0 口交写反与阴道插入写反）', () => {
    const fellatioFlipped = pair('head out of frame, pov crotch, penis', 'target#fellatio', '1girl, 1boy, pov, fellatio');
    expect(fellatioFlipped.characters[0].tag).toContain('target#fellatio');
    expect(fellatioFlipped.characters[1].tag).toContain('source#fellatio');

    const handjobFlipped = pair('source#handjob', 'target#handjob', '1girl, 1boy, handjob');
    expect(handjobFlipped.characters[0].tag).toContain('target#handjob');
    expect(handjobFlipped.characters[1].tag).toContain('source#handjob');

    const vaginalFlipped = pair('target#vaginal', 'source#vaginal', '1girl, 1boy, cowgirl position, vaginal');
    expect(vaginalFlipped.characters[0].tag).toContain('source#vaginal');
    expect(vaginalFlipped.characters[1].tag).toContain('target#vaginal');

    const cunnilingusFlipped = pair('target#cunnilingus', 'source#cunnilingus', '1girl, 1boy, cunnilingus');
    expect(cunnilingusFlipped.characters[0].tag).toContain('source#cunnilingus');
    expect(cunnilingusFlipped.characters[1].tag).toContain('target#cunnilingus');
  });

  it('床单血迹只改写正向标签和正向文本，完整保护带逗号的负权重组', () => {
    const frame = lintAndFixFrame(
      'bedroom, -1::bloodstain on bedsheets::, 1.2::blood on sheet::, blood on bed',
      'A bloodstain on the white sheet.',
      [{ name: '甲', tag: 'girl, -.5::blood on sheet, bloodstain on bedsheets::, +1::blood on bed::',
        nl: '-0.5::bloodstain on bedsheets::' }],
      'portrait',
    );
    expect(frame.tag).toBe('bedroom, -1::bloodstain on bedsheets::, 1.2::tiny faint red spot::, tiny faint red spot');
    expect(frame.nl).toBe('A tiny faint red spot.');
    expect(frame.characters[0].tag).toBe('girl, -.5::blood on sheet, bloodstain on bedsheets::, +1::tiny faint red spot::');
    expect(frame.characters[0].nl).toBe('-0.5::bloodstain on bedsheets::');
  });

  it('渲染角色标签时将上游安全小胸别名还原为 small breasts 并去重', () => {
    const frame = pair('slender chest, modest breasts, tall athletic build', 'modest breasts, flat chest');
    expect(frame.characters.map(c => c.tag)).toEqual(['boy, small breasts, tall athletic build', 'girl, flat chest']);
  });
});

it.each(['security camera', 'surveillance footage', 'CCTV footage', '1.2::rain, CCTV::'])(
  'suppresses camera UI once for %s', scene => {
    const once = lintAndFixFrame(scene, '', [], 'portrait');
    const twice = lintAndFixFrame(once.tag, '', [], 'portrait');
    expect(once.tag).toContain('-1::timestamp, watermark, ui, overlay::');
    expect(twice.tag).toBe(once.tag);
  },
);

it('respects explicit UI and partial negative weights', () => {
  const once = lintAndFixFrame('cctv footage, timestamp, -1.5::UI, watermark::', '', [], 'portrait');
  expect(once.tag).toContain('-1::overlay::');
  expect(lintAndFixFrame(once.tag, '', [], 'portrait').tag).toBe(once.tag);
});

import { classifyEyeVisibility, isHiddenEyeDetail } from './protocol';

it.each(['covering eyes', 'covering both eyes', 'covering own eyes', 'covering both own eyes', 'hands over eyes',
  'hands over own eyes', 'hands over both eyes', 'both hands over eyes', 'both hands covering eyes', 'hands covering own eyes',
  'covering face', 'covering own face', 'hiding face in hands', 'face buried in hands', 'hands on own face'])('遮挡保留动作 %s', tag => {
  expect(classifyEyeVisibility([tag])).toBe('covered');
  expect(isHiddenEyeDetail(tag)).toBe(false);
  expect(classifyEyeVisibility([tag, 'peeking through fingers'])).toBe('visible');
});
it.each(['covering one eye', 'covering left eye', 'hand over one eye', 'one eye covered', 'eyepatch',
  'half-closed eyes', 'semi-closed eyes', 'partially closed eyes', 'covering nose', 'covering mouth', 'hands on cheeks',
  'hand on chin', 'hand on own face', "covering another's eyes", 'peeking through fingers'])('仍可见 %s', tag => {
  expect(classifyEyeVisibility([tag])).toBe('visible');
});
it('遮挡与局部裁切按角色独立，保留眼镜和朝向', () => {
  const [first, second] = lintAndFixFrame('2girls, medium shot', '', [
    { name: 'A', tag: 'girl, covering eyes, blue eyes, star-shaped pupils, eye contact, facing viewer, glasses, earrings, bare shoulders, lower body only', nl: 'She looks at him.' },
    { name: 'B', tag: 'girl, green eyes, bare shoulders, looking at viewer', nl: '' },
  ], 'portrait').characters;
  expect(first.tag).toContain('covering eyes');
  expect(first.tag).toContain('facing viewer, glasses, earrings');
  expect(first.tag).not.toMatch(/blue eyes|pupils|eye contact|bare shoulders/);
  expect(first.nl).not.toContain('looks at');
  expect(second.tag).toContain('green eyes, bare shoulders');
});
it('加权眼部成员移除后保留同组眼镜和遮挡动作', () => {
  const fixed = lintAndFixFrame('1girl, solo, blue eyes, eye contact', 'She has blue eyes. She looks at him.', [
    { name: 'A', tag: 'girl, covering eyes, 1.3::green eyes, glasses::, heterochromia, bright eye highlights', nl: 'She has brown eyes.' },
  ], 'portrait');
  expect(fixed.characters[0].tag).toContain('1.3::glasses::');
  expect(JSON.stringify(fixed)).not.toMatch(/(?:blue|green|brown) eyes|eye contact|heterochromia|eye highlights|looks at/);
});

it('多人自然语言只清理明确的遮挡者', () => {
  const frame = lintAndFixFrame('1girl, 1boy', 'The girl looks at him while the boy looks at her.', [
    { name: 'Ann', tag: 'girl, hiding face in hands', nl: 'She looks at him.' },
    { name: 'Bo', tag: 'boy, brown eyes', nl: 'He looks at her.' },
  ], 'portrait');
  expect(frame.nl).not.toContain('looks at him');
  expect(frame.nl).toContain('the boy looks at her');
  expect(frame.characters[1].nl).toContain('looks at her');
});

it.each(['upper body', 'close-up', 'portrait'])('%s 排除下身裁切并保留肩部', shot => {
  const frame = lintAndFixFrame('1girl, ' + shot, '', [
    { name: 'A', tag: 'girl, bare shoulders, lower body only', nl: '' },
  ], 'portrait');
  expect(frame.characters[0].tag).toContain('bare shoulders');
  expect(frame.characters[0].tag).not.toContain('lower body only');
});

it('下身镜头不复活肩部，非裁切的衣着状态不误删肩部', () => {
  const render = (shot: string, state: string) => lintAndFixFrame('1girl, ' + shot, '', [
    { name: 'A', tag: 'girl, bare shoulders, ' + state, nl: '' },
  ], 'portrait').characters[0].tag;
  expect(render('lower body', 'topless')).not.toContain('bare shoulders');
  for (const state of ['bottomless', 'lower body nude', 'nude lower body', 'bare lower body']) {
    expect(render('full body', state)).toContain('bare shoulders');
  }
});
it.each(['lunch bag', 'shopping bag', 'paper bag', 'tote bag', 'handbag', 'purse', 'backpack'])('%s 仅迁移到唯一持有者', prop => {
  const render = (extra: string, other = '') => lintAndFixFrame('2girls, ' + prop + extra, '', [
    { name: 'A', tag: 'girl, holding bag', nl: '' }, { name: 'B', tag: 'girl' + other, nl: '' },
  ], 'portrait');
  expect(render('').characters[0].tag).toContain('holding ' + prop);
  expect(render('').tag).not.toContain(prop);
  expect(render('', ', holding backpack').tag).toContain(prop);
  for (const cue of ['on table', 'on floor', 'shelf', 'rack', 'handing', 'passing']) {
    expect(render(', ' + cue).tag).toContain(prop);
    expect(render(', ' + cue).characters[0].tag).toBe('girl, holding bag');
  }
});

it.each(['umbrella', 'thermos', 'lunchbox', 'cup', 'glass', 'tray'])('%s 在多人持有或摆放时保留 Base', prop => {
  const frame = (context: string, other: string) => lintAndFixFrame('2girls, ' + prop + context, '', [
    { name: 'A', tag: 'girl, holding ' + prop, nl: '' }, { name: 'B', tag: other, nl: '' },
  ], 'portrait');
  expect(frame('', 'girl').tag).not.toContain(prop);
  expect(frame('', 'girl, carrying ' + prop).tag).toContain(prop);
  expect(frame(', on table', 'girl').tag).toContain(prop);
});
