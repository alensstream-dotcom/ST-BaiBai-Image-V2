import { describe, expect, it, vi } from 'vitest';

import {
  analyzeNaiFrameBudget,
  analyzeQualityTags,
  applyPreciseRefs,
  applyVibes,
  buildNaiParameters,
  buildNaiRequestInit,
  BUILTIN_NAI_ARTISTS,
  fullNegativePrompt,
  fullPositivePrompt,
  generateNaiImage,
  isBuiltinNaiArtist,
  naiArtistPrompt,
  naiDefaultQualityTags,
  naiDefaultUndesired,
  naiEndpoint,
  naiFixedSettings,
  naiPreciseRefCaps,
  naiRandomSeed,
  naiSupportsCharacterPrompts,
  naiSupportsPreciseRef,
  naiSupportsVibes,
  parseNaiv4vibe,
  parseResolution,
  resolvePreciseRefCaption,
  resolveNaiCoords,
  sanitizeNaiWeightSyntax,
  skipCfgAboveSigma,
  stripExtraCharactersFromUc,
  unzipNaiImage,
  vibeModelKey,
  NaiError,
} from '@/backends/nai';
import type {
  NaiArtistPreset,
  NaiModel,
  NaiPreciseRef,
  NaiRunConfig,
  NaiVibe,
  NaiVibeData,
} from '@/state/settings';
import { strToU8, zipSync } from 'fflate';

const coordinatePair = (left: string, right: string) => [
  { name: 'A', tag: 'girl, ' + left, nl: '' },
  { name: 'B', tag: 'girl, ' + right, nl: '' },
];

describe('NAI 4.5 双人构图坐标', () => {
  it('横屏独立对话可分开，杯子和书仍是独立持物', () => {
    expect(resolveNaiCoords('2girls, full body', 'They speak side by side.',
      coordinatePair('standing, holding cup', 'standing, holding book'), 'landscape'))
      .toMatchObject({ mode: 'pair', useCoords: true, xs: [0.32, 0.68] });
  });

  it('竖屏需明确的互补位置或独立构图，并拒绝上身裁切与不明站位', () => {
    expect(resolveNaiCoords('2girls, full body', '', coordinatePair('1.2::on_left::', 'at right'), 'portrait').xs).toEqual([0.36, 0.64]);
    expect(resolveNaiCoords('2girls, walking side by side', '', coordinatePair('walking', 'walking'), 'portrait').useCoords).toBe(true);
    expect(resolveNaiCoords('2girls, upper body, side by side', '', coordinatePair('standing', 'standing'), 'portrait').useCoords).toBe(false);
    expect(resolveNaiCoords('2girls, full body', '', coordinatePair('standing', 'standing'), 'portrait').useCoords).toBe(false);
  });

  it('拒绝接触、局部观察者、低距离裁切及前后分层', () => {
    const cast = coordinatePair('standing on the left', 'standing on the right');
    for (const cue of ['holding hands', 'hugging', 'grabbing wrist', 'supporting', 'helping undress',
      'pov', 'pov hands', 'portrait', 'close-up', 'face focus', 'through a window', 'door crack', 'security camera',
      'foreground, background']) {
      expect(resolveNaiCoords('2girls, side by side, ' + cue, '', cast, 'landscape').useCoords, cue).toBe(false);
    }
    expect(resolveNaiCoords('2girls, side by side', '', coordinatePair('standing', 'head out of frame'), 'landscape').useCoords).toBe(false);
  });

  it('横屏持械防冲突，双侧和人数有效时保持武器坐标', () => {
    const resolve = (base: string, a: string, b: string) => resolveNaiCoords(base, '', coordinatePair(a, b), 'landscape');
    expect(resolve('2girls', 'on left, holding sword', 'on right')).toMatchObject({ mode: 'weapon', xs: [0.28, 0.72] });
    for (const locations of [['on right', 'on left'], ['on left', 'on left'], ['on left, on right', '']]) {
      expect(resolve('2girls', 'holding sword, ' + locations[0], locations[1]).useCoords).toBe(false);
    }
    for (const counts of ['solo', '3girls', '1girl, 1boy', '1person', '2girls, 1boy']) {
      expect(resolve(counts, 'on left, holding sword', 'on right').useCoords).toBe(false);
    }
  });

  it('请求中同步两套标题的 centers 和双处 use_coords，保留输入顺序', () => {
    const chars = coordinatePair('on left, standing', 'on right, standing');
    const before = structuredClone(chars);
    const params = buildNaiParameters(nai(), { prompt: '2girls, full body', nl: '', characters: chars, size: 'portrait' });
    const expected = [[{ x: 0.36, y: 0.5 }], [{ x: 0.64, y: 0.5 }]];
    const positive = params.v4_prompt as { use_coords: boolean; caption: { char_captions: { centers: unknown }[] } };
    const negative = params.v4_negative_prompt as { caption: { char_captions: { centers: unknown }[] } };
    expect(positive.caption.char_captions.map(ch => ch.centers)).toEqual(expected);
    expect(negative.caption.char_captions.map(ch => ch.centers)).toEqual(expected);
    expect([params.use_coords, positive.use_coords]).toEqual([true, true]);
    expect(chars).toEqual(before);
  });

  it('V5 普通双人继续居中，三人保留原来的横向展开', () => {
    const cast = coordinatePair('on left', 'on right');
    expect(resolveNaiCoords('2girls, side by side', '', cast, 'landscape', 'nai-diffusion-5-full').xs).toEqual([0.5, 0.5]);
    const three = [cast[0], { name: 'C', tag: 'girl, center', nl: '' }, cast[1]];
    expect(resolveNaiCoords('3girls', '', three, 'portrait').xs).toEqual([0.2, 0.5, 0.8]);
  });
});

/** 一次请求的已解析配置(effectiveNai 的产物);后端只认它,不碰 settings。 */
function nai(overrides: Partial<NaiRunConfig> = {}): NaiRunConfig {
  return {
    endpointId: 'nep_official',
    url: 'https://image.novelai.net',
    key: 'nai-test',
    model: 'nai-diffusion-4-5-full',
    artist: null,
    qualityTags: '',
    undesiredContent: '',
    sampler: 'k_euler',
    steps: 28,
    scale: 5,
    cfgRescale: 0,
    noiseSchedule: 'karras',
    seed: 0,
    varietyBoost: true,
    normalizeRefStrength: true,
    vibes: [],
    portraitSize: '832×1216',
    landscapeSize: '1216×832',
    ...overrides,
  };
}

function vibe(overrides: Partial<NaiVibe> = {}): NaiVibe {
  return {
    id: 'v1',
    name: '测试Vibe',
    dataPath: '/user/files/v1.json',
    thumbnailPath: '/user/files/v1.jpg',
    modelKeys: ['v4-5full'],
    hasImage: true,
    fingerprint: 'v4-5full:ZW5jb2Rpbmc=',
    strength: 0.6,
    group: '',
    ...overrides,
  };
}

function vibeData(overrides: Partial<NaiVibeData> = {}): NaiVibeData {
  return {
    image: 'aW1hZ2U=',
    thumbnail: '',
    encodings: { 'v4-5full': { encoding: 'ZW5jb2Rpbmc=', infoExtracted: 1 } },
    ...overrides,
  };
}

describe('naiEndpoint', () => {
  it('自动补 /ai 前缀', () => {
    expect(naiEndpoint('https://image.novelai.net', 'generate-image')).toBe(
      'https://image.novelai.net/ai/generate-image',
    );
    expect(naiEndpoint('https://mirror.example.com/', 'encode-vibe')).toBe(
      'https://mirror.example.com/ai/encode-vibe',
    );
  });

  it('base 已是完整端点时原样使用', () => {
    expect(naiEndpoint('https://x.com/proxy/ai/generate-image', 'generate-image')).toBe(
      'https://x.com/proxy/ai/generate-image',
    );
  });

  it('空地址报错', () => {
    expect(() => naiEndpoint('  ', 'generate-image')).toThrow(NaiError);
  });
});

describe('parseResolution', () => {
  it('支持 × / x / * 分隔', () => {
    expect(parseResolution('832×1216')).toEqual({ width: 832, height: 1216 });
    expect(parseResolution('1024x1024')).toEqual({ width: 1024, height: 1024 });
  });

  it('拒绝非 64 倍数与非法格式', () => {
    expect(() => parseResolution('830×1216')).toThrow(/64/);
    expect(() => parseResolution('')).toThrow(NaiError);
    expect(() => parseResolution('4096×4096')).toThrow(/范围/);
  });
});

describe('提示词拼装', () => {
  it('使用模型官方质量词并拼到提示词末尾', () => {
    const full = fullPositivePrompt(nai(), '1girl, sitting');
    expect(full).toBe('1girl, sitting, location, very aesthetic, masterpiece, no text');
  });

  it('按模型切换官方质量词', () => {
    expect(fullPositivePrompt(nai({ model: 'nai-diffusion-4-5-curated' }), '1girl')).toBe(
      '1girl, location, masterpiece, no text, -0.8::feet::, rating:general',
    );
  });

  it('负面 = 模型官方默认词', () => {
    const neg = fullNegativePrompt(nai());
    expect(neg).toContain('worst quality');
  });

  it('方案旧字段不参与出图:未选画师串时使用模型官方词', () => {
    expect(fullPositivePrompt(nai({ qualityTags: 'legacy plan quality' }), '1girl')).toBe(
      '1girl, location, very aesthetic, masterpiece, no text',
    );
    expect(fullNegativePrompt(nai({ undesiredContent: 'legacy plan negative' }))).toBe(
      naiDefaultUndesired('nai-diffusion-4-5-full'),
    );
  });

  it('画师串覆盖值留空 = 跟随模型官方词(切模型内容跟着换)', () => {
    // 这是「空串 = 跟随官方」这条存储口径的核心契约
    const artist = { id: 'art_a', name: 'A', prompt: '', quality: '', negative: '' };
    const asFull = fullPositivePrompt(nai({ artist, model: 'nai-diffusion-3' }), '1girl');
    expect(asFull).toBe('1girl, best quality, amazing quality, very aesthetic, absurdres');
    expect(fullNegativePrompt(nai({ artist, model: 'nai-diffusion-3' }))).toContain('{bad}');
  });

  it('画师串纯空白覆盖值等同留空', () => {
    const artist = { id: 'art_a', name: 'A', prompt: '', quality: '   ', negative: '  \n ' };
    expect(fullPositivePrompt(nai({ artist }), '1girl')).toBe(
      '1girl, location, very aesthetic, masterpiece, no text',
    );
    expect(fullNegativePrompt(nai({ artist }))).toBe(naiDefaultUndesired('nai-diffusion-4-5-full'));
  });

  it('未知模型无官方词时回落空串,不抛', () => {
    expect(naiDefaultQualityTags('nai-diffusion-9')).toBe('');
    expect(naiDefaultUndesired('nai-diffusion-9')).toBe('');
    const odd = nai({ model: 'nai-diffusion-9' as NaiModel });
    expect(fullPositivePrompt(odd, '1girl')).toBe('1girl');
    expect(fullNegativePrompt(odd)).toBe('');
  });
});

describe('画师串拼装', () => {
  const preset = (prompt: string, id = 'art_a', extra: Partial<NaiArtistPreset> = {}): NaiArtistPreset => ({
    id,
    name: 'A',
    prompt,
    quality: '',
    negative: '',
    ...extra,
  });

  it('未选画师串 → 输出与本功能上线前逐字节一致(存量用户零变化)', () => {
    expect(fullPositivePrompt(nai(), '1girl')).toBe(
      '1girl, location, very aesthetic, masterpiece, no text',
    );
  });

  it('画师串拼在最前:画师串 → 画面 tag → 质量词', () => {
    const s = nai({ artist: preset('artist:wlop, artist:krenz') });
    expect(fullPositivePrompt(s, '1girl, sitting')).toBe(
      'artist:wlop, artist:krenz, 1girl, sitting, location, very aesthetic, masterpiece, no text',
    );
  });

  it('选中条目内容全空白 → 等同不使用,不留前导逗号', () => {
    // '   ' 是 truthy,filter(Boolean) 兜不住,故 naiArtistPrompt 内部必须 trim
    const s = nai({ artist: preset('   ') });
    expect(fullPositivePrompt(s, '1girl')).toBe(
      '1girl, location, very aesthetic, masterpiece, no text',
    );
  });

  it('与画师串质量词共存,顺序仍是 画师串 → tag → 质量词', () => {
    const s = nai({ artist: preset('artist:a', 'art_a', { quality: 'best quality' }) });
    expect(fullPositivePrompt(s, '1girl')).toBe('artist:a, 1girl, best quality');
  });

  it('naiArtistPrompt 两态:未选 / 选中(选中时首尾空白被去掉)', () => {
    expect(naiArtistPrompt(nai())).toBe('');
    expect(naiArtistPrompt(nai({ artist: preset(' artist:a ') }))).toBe('artist:a');
  });
});

describe('fullPositivePrompt scene order', () => {
  const artist: NaiArtistPreset = {
    id: 'art_a',
    name: 'A',
    prompt: ' artist:a ',
    quality: '15::best_quality::',
    negative: '',
  };

  it.each(['nai-diffusion-4-5-full', 'nai-diffusion-5-full'] as const)(
    '%s keeps scene tags and prose together before custom quality tags',
    model => {
      const settings = nai({ model, artist });
      expect(fullPositivePrompt(settings, ' 1girl, classroom ', '  A girl waves  ')).toBe(
        'artist:a, 1girl, classroom. A girl waves, 15::best_quality::',
      );
      expect(fullPositivePrompt(settings, '1girl, classroom', ' \n ')).toBe(
        'artist:a, 1girl, classroom, 15::best_quality::',
      );
    },
  );

  it.each([
    ['A girl waves.,  ', 'A girl waves. '],
    ['A girl waves!', 'A girl waves! '],
    ['Does she wave?', 'Does she wave? '],
    ['A girl waves, , ', 'A girl waves, '],
  ])('separates quality tags cleanly after %j', (nl, scene) => {
    expect(fullPositivePrompt(nai({ artist }), '1girl', nl)).toBe(
      `artist:a, 1girl. ${scene}15::best_quality::`,
    );
  });

  it('appends built-in quality tags when no artist is selected', () => {
    expect(fullPositivePrompt(nai(), '1girl', 'A girl waves.')).toBe(
      '1girl. A girl waves. location, very aesthetic, masterpiece, no text',
    );
  });

  it('starts with prose when there are no artist or scene tags', () => {
    expect(fullPositivePrompt(nai(), '', 'A girl waves.')).toBe(
      'A girl waves. location, very aesthetic, masterpiece, no text',
    );
  });

  it('omits the quality separator for a model variant with no default or custom quality', () => {
    const model = 'nai-diffusion-5-test' as NaiModel;
    expect(fullPositivePrompt(nai({ model }), '1girl', 'A girl waves')).toBe('1girl. A girl waves');
  });

  it('keeps NAI3 tag-only even when prose is supplied', () => {
    const settings = nai({ model: 'nai-diffusion-3', artist });
    expect(fullPositivePrompt(settings, '1girl', 'A girl waves.')).toBe('artist:a, 1girl, 15::best_quality::');
  });

  it.each([
    ['nai-diffusion-4-5-full', 'artist:a, 1girl. A girl waves. 15::best_quality::'],
    ['nai-diffusion-5-full', 'artist:a, 1girl. A girl waves. 15::best_quality::'],
    ['nai-diffusion-3', 'artist:a, 1girl, 15::best_quality::'],
  ] as const)('%s records the same positive prompt it sends', async (model, positive) => {
    const zipped = zipSync({ 'image_0.png': strToU8('fake-png-bytes') });
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(zipped.buffer as ArrayBuffer));
    vi.stubGlobal('fetch', fetchMock);
    try {
      const { usage } = await generateNaiImage(
        nai({ model, artist }),
        { prompt: '1girl', nl: 'A girl waves.', seed: 1 },
      );
      const body = JSON.parse(fetchMock.mock.calls[0][1]?.body as string);
      expect(body.input).toBe(positive);
      expect(usage.positive).toBe(positive);
      if (model !== 'nai-diffusion-3') {
        expect(body.parameters.v4_prompt.caption.base_caption).toBe(positive);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('analyzeQualityTags', () => {
  it.each([
    ['15::best_quality::', 'danger', 'extreme_weight'],
    ['+8::best_quality::', 'danger', 'extreme_weight'],
    ['7.99::masterpiece::', 'warn', 'high_weight'],
    ['5::masterpiece::', 'warn', 'high_weight'],
    ['4.5::masterpiece::', 'warn', 'high_weight'],
    ['4::masterpiece::', 'warn', 'high_weight'],
  ])('reports the weight severity for %s', (quality, level, code) => {
    expect(analyzeQualityTags(quality)).toEqual([{ level, code, message: expect.any(String) }]);
  });

  it.each([
    '',
    ' \n ',
    '-3::artist_collaboration::',
    '-15::best_quality::, -0.8::feet::',
    '2::best quality::, 3.99::masterpiece::',
    '1::artist:example15::',
  ])('does not warn for %j', quality => {
    expect(analyzeQualityTags(quality)).toEqual([]);
  });

  it('warns above 40 English words and excludes weight syntax from the count', () => {
    const fortyWords = 'fine detail '.repeat(20).trim();
    expect(analyzeQualityTags(`1.5::${fortyWords}::`)).toEqual([]);
    expect(analyzeQualityTags(`1.5::${fortyWords}, artwork::`)).toEqual([
      { level: 'warn', code: 'verbose_quality', message: expect.stringContaining('512') },
    ]);
  });

  it('warns about an odd delimiter count across weight blocks', () => {
    expect(analyzeQualityTags('1.5::best quality::, 2::masterpiece')).toEqual([
      { level: 'warn', code: 'unclosed_weight', message: expect.stringContaining('::') },
    ]);
  });

  it('reports each applicable warning once', () => {
    expect(analyzeQualityTags('15::best quality::, 8::detail::, 5::masterpiece').map(w => w.code)).toEqual([
      'extreme_weight', 'high_weight', 'unclosed_weight',
    ]);
  });

  const models: Record<NaiModel, true> = {
    'nai-diffusion-5-full': true,
    'nai-diffusion-5-full-medium': true,
    'nai-diffusion-5-curated': true,
    'nai-diffusion-4-5-full': true,
    'nai-diffusion-4-5-curated': true,
    'nai-diffusion-4-full': true,
    'nai-diffusion-4-curated-preview': true,
    'nai-diffusion-3': true,
  };
  it.each(Object.keys(models))('does not warn for the %s built-in quality tags', model => {
    const quality = naiDefaultQualityTags(model);
    expect(quality).not.toBe('');
    expect(analyzeQualityTags(quality)).toEqual([]);
  });
});

describe('画师串正/负面词', () => {
  const preset: NaiArtistPreset = {
    id: 'art_a',
    name: 'A',
    prompt: 'artist:a',
    quality: 'artist quality',
    negative: 'artist negative',
  };

  it('画师串有值就只使用画师串,方案旧值与官方词都不叠加', () => {
    const s = nai({ artist: preset, qualityTags: 'plan quality', undesiredContent: 'plan negative' });
    expect(fullPositivePrompt(s, '1girl')).toBe('artist:a, 1girl, artist quality');
    expect(fullNegativePrompt(s)).toBe('artist negative');
  });

  it('正/负面分别回落:一边留空只让该边使用官方词', () => {
    const qualityOnly = nai({ artist: { ...preset, negative: '' } });
    expect(fullPositivePrompt(qualityOnly, '1girl')).toBe('artist:a, 1girl, artist quality');
    expect(fullNegativePrompt(qualityOnly)).toBe(naiDefaultUndesired('nai-diffusion-4-5-full'));

    const negativeOnly = nai({ artist: { ...preset, quality: '', negative: 'artist negative' } });
    expect(fullPositivePrompt(negativeOnly, '1girl')).toBe(
      'artist:a, 1girl, location, very aesthetic, masterpiece, no text',
    );
    expect(fullNegativePrompt(negativeOnly)).toBe('artist negative');
  });

  it('纯空白等同留空;方案旧值不能截胡官方回落', () => {
    const s = nai({
      artist: { ...preset, quality: '  \n ', negative: '\t' },
      qualityTags: 'plan quality',
      undesiredContent: 'plan negative',
    });
    expect(fullPositivePrompt(s, '1girl')).toBe(
      'artist:a, 1girl, location, very aesthetic, masterpiece, no text',
    );
    expect(fullNegativePrompt(s)).toBe(naiDefaultUndesired('nai-diffusion-4-5-full'));
  });
});

describe('NAI V5 support', () => {
  it('uses official model defaults and params_version 4', () => {
    for (const model of ['nai-diffusion-5-full', 'nai-diffusion-5-curated'] as const) {
      expect(naiDefaultQualityTags(model)).toBe('very aesthetic, masterpiece, no text');
      expect(naiDefaultUndesired(model)).toContain('dithering, halftone, screentone');
      const params = buildNaiParameters(nai({ model }), { prompt: '1girl', seed: 42 });
      expect(params.params_version).toBe(4);
      expect(params.v4_prompt).toBeTruthy();
      expect(params.skip_cfg_above_sigma).toBeNull();
      expect(params.sampler).toBe('k_euler');
    }
    const fallback = buildNaiParameters(nai({ model: 'nai-diffusion-5-full', sampler: 'ddim_v3' }), {
      prompt: '1girl',
      seed: 42,
    });
    expect(fallback.sampler).toBe('k_euler_ancestral');
  });

  it('V5 Full 默认负面只排缺陷,不再禁题材/风格/身材/画师', () => {
    // 老版在官方基线上串过一大串社区词,把 chibi、大胸、暗调、具体画师名等都禁了,
    // 会跟正向词与画师串长期打架(原作者已声明弃用)。这里锁死:通用默认不碰题材偏好。
    const neg = naiDefaultUndesired('nai-diffusion-5-full');
    // 官方基线原样保留(V5 调参依赖它,面板也靠这段认出「未自定义」)
    expect(neg).toContain('worst quality, bad quality, jpeg artifacts');
    expect(neg).toContain('dithering, halftone, screentone');
    for (const banned of [
      'chibi',
      'large breasts',
      'huge breasts',
      'dark',
      'high contrast',
      'artist:',
      'artist collaboration',
      '4koma',
      'oekaki',
      'black face',
      'extra people',
      'honey',
      'tight pants',
      'childish',
    ]) {
      expect(neg).not.toContain(banned);
    }
  });

  // 官方前端对 Medium 档隐藏步数/采样器/负面词/Rescale,发请求时强行改写;照抄同一口径
  it('V5 Full Medium 按官方锁死参数:14 步、Euler Ancestral、无 Rescale、负面词恒为官方 Heavy', () => {
    const model = 'nai-diffusion-5-full-medium' as const;
    const s = nai({
      model,
      steps: 28,
      sampler: 'k_dpmpp_2m',
      cfgRescale: 0.4,
      artist: { id: 'art_a', name: 'A', prompt: '', quality: '', negative: 'my negative' },
    });
    const params = buildNaiParameters(s, { prompt: '1girl', seed: 42 });
    expect(params).toMatchObject({ params_version: 4, steps: 14, sampler: 'k_euler_ancestral', cfg_rescale: 0 });
    expect(params.skip_cfg_above_sigma).toBeNull();
    // 官方 Heavy 原文,不串 5-full 的插件精选层;用户自填的不发
    expect(fullNegativePrompt(s)).toBe(naiDefaultUndesired(model));
    expect(fullNegativePrompt(s)).not.toContain('my negative');
    expect(fullNegativePrompt(s)).not.toContain('plastic skin');
    expect(naiDefaultQualityTags(model)).toBe('very aesthetic, masterpiece, no text');
    expect(naiFixedSettings(model)).toEqual({ steps: 14, sampler: 'k_euler_ancestral' });
    expect(naiFixedSettings('nai-diffusion-5-full')).toBeNull();
    // 与官方同口径:vibe 编码键归 v5full;角色提示照常走 V5 协议
    expect(vibeModelKey(model)).toBe('v5full');
    expect(naiSupportsCharacterPrompts(model)).toBe(true);
    // 正面质量词不受锁定影响,画师串自定义照常生效
    const artist = { id: 'art_a', name: 'A', prompt: '', quality: 'my quality', negative: 'my negative' };
    expect(fullPositivePrompt(nai({ model, artist }), '1girl')).toBe('1girl, my quality');
  });

  it('maps Base Tag + NL and native Character Prompts into the V5 caption schema', () => {
    const settings = nai({
      model: 'nai-diffusion-5-full',
      artist: { id: 'artist', name: 'Artist', prompt: 'artist:test', quality: 'very aesthetic', negative: '' },
    });
    const params = buildNaiParameters(settings, {
      prompt: '2girls, classroom, sunset',
      nl: 'Two girls in a sunset classroom.',
      characters: [
        { name: 'A', tag: '1girl, black hair, white dress', nl: 'On the left, waving.' },
        { name: 'B', tag: 'girl, silver hair, red dress', nl: '' },
      ],
      seed: 42,
    });
    const positive = params.v4_prompt as {
      caption: { base_caption: string; char_captions: Array<{ char_caption: string; centers: unknown[] }> };
      use_coords: boolean;
      use_order: boolean;
    };
    const negative = params.v4_negative_prompt as {
      caption: { char_captions: Array<{ char_caption: string; centers: unknown[] }> };
    };
    expect(positive.caption.base_caption).toBe(
      'artist:test, 2girls, classroom, sunset. Two girls in a sunset classroom. very aesthetic',
    );
    expect(positive.caption.char_captions).toEqual([
      { char_caption: 'girl, black hair, white dress. On the left, waving.', centers: [{ x: 0.5, y: 0.5 }] },
      { char_caption: 'girl, silver hair, red dress', centers: [{ x: 0.5, y: 0.5 }] },
    ]);
    expect(negative.caption.char_captions).toEqual([
      { char_caption: '', centers: [{ x: 0.5, y: 0.5 }] },
      { char_caption: '', centers: [{ x: 0.5, y: 0.5 }] },
    ]);
    expect(positive.use_coords).toBe(false);
    expect(positive.use_order).toBe(true);
  });

  // V5 不支持 Vibe Transfer:有 v5 编码也不发,整组记为跳过
  it('skips vibes on V5 even when a V5 encoding exists', () => {
    expect(vibeModelKey('nai-diffusion-5-full')).toBe('v5full');
    expect(vibeModelKey('nai-diffusion-5-curated')).toBe('v5curated');
    expect(naiSupportsVibes('nai-diffusion-5-full')).toBe(false);
    expect(naiSupportsVibes('nai-diffusion-4-5-full')).toBe(true);
    const settings = nai({ model: 'nai-diffusion-5-full', vibes: [vibe({ name: 'V5 vibe' })] });
    const params = buildNaiParameters(settings, { prompt: 'x', seed: 1 });
    const data = vibeData({ encodings: { v5full: { encoding: 'djU=', infoExtracted: 1 } } });
    expect(applyVibes(params, settings, new Map([['v1', data]])).skipped).toEqual(['V5 vibe']);
    expect(params.reference_image_multiple_cached ?? []).toEqual([]);
  });

  // 回归锁:char_captions 所在字段本就叫 v4_prompt,这套结构是 V4 时代的协议,V5 只是继承。
  // 曾经按 isNai5 卡过,4.5 明明支持却一条角色提示都发不出去(角色外貌全糊进 Base)。
  // 边界在 4.5 而非整个 v4 系:自然语言是 4.5 引入的,原版 NAI4 只吃 tag。
  it('sends native Character Prompts on 4.5 as well as V5, but not on plain NAI 4', () => {
    const values = {
      prompt: '2girls, classroom',
      nl: 'Two girls in a classroom.',
      characters: [{ name: 'A', tag: '1girl, black hair, white dress', nl: 'On the left.' }],
      seed: 1,
    };
    const captionsOf = (model: NaiModel) =>
      (
        buildNaiParameters(nai({ model }), values).v4_prompt as {
          caption: { base_caption: string; char_captions: Array<{ char_caption: string }> };
        }
      ).caption;

    for (const model of ['nai-diffusion-4-5-full', 'nai-diffusion-4-5-curated', 'nai-diffusion-5-full'] as const) {
      const caption = captionsOf(model);
      expect([model, caption.char_captions.map(c => c.char_caption)]).toEqual([
        model,
        ['girl, black hair, white dress. On the left.'],
      ]);
      expect(caption.base_caption).toBe(
        `2girls, classroom. Two girls in a classroom. ${naiDefaultQualityTags(model)}`,
      );
    }

    // 原版 NAI4 保持单串形态:角色提示与 nl 都不发
    for (const model of ['nai-diffusion-4-full', 'nai-diffusion-4-curated-preview'] as const) {
      const caption = captionsOf(model);
      expect([model, caption.char_captions]).toEqual([model, []]);
      expect([model, caption.base_caption.includes('Two girls in a classroom.')]).toEqual([model, false]);
    }
  });

  it('spreads 3+ independent characters horizontally with use_coords and omits verbose prose char.nl on NAI 4.5', () => {
    const verboseNl = 'Standing on the left side of the hotel corridor wearing a long red sleeveless evening dress with wavy golden brown hair and amber eyes while crossing her arms annoyed.';
    const params = buildNaiParameters(nai({ model: 'nai-diffusion-4-5-full' }), {
      prompt: '3girls, medium shot, hotel corridor',
      nl: 'Three girls stand in a dimly lit hotel corridor.',
      characters: [
        { name: 'A', tag: 'girl, blonde hair, red dress, arms crossed', nl: verboseNl },
        { name: 'B', tag: 'girl, brown hair, glasses, white dress', nl: 'In the center.' },
        { name: 'C', tag: 'girl, black hair, light blue dress', nl: '' },
      ],
      size: 'landscape',
      seed: 7,
    });
    const v4 = params.v4_prompt as {
      use_coords: boolean;
      caption: { char_captions: Array<{ char_caption: string; centers: Array<{ x: number; y: number }> }> };
    };
    expect(params.use_coords).toBe(true);
    expect(v4.use_coords).toBe(true);
    expect(v4.caption.char_captions.map(c => c.centers[0].x)).toEqual([0.2, 0.5, 0.8]);
    // 冗长复读散文（>90字符）被省略防稀释画师串，短方位锚点（<=90字符）保留
    expect(v4.caption.char_captions[0].char_caption).toBe('girl, blonde hair, red dress, arms crossed');
    expect(v4.caption.char_captions[1].char_caption).toBe('girl, brown hair, glasses, white dress. In the center.');
    expect(v4.caption.char_captions[2].char_caption).toBe('girl, black hair, light blue dress');
  });

  it('sanitizes trailing-digit weight closures and strips extra characters from multi-character UC', () => {
    expect(sanitizeNaiWeightSyntax('0.7::artist:na_tarapisu153::, 1.5::masterpiece::, -1::full body::')).toBe(
      '0.7::artist:na_tarapisu153, ::, 1.5::masterpiece::, -1::full body::',
    );
    expect(stripExtraCharactersFromUc('2::extra characters, extra fingers::, bad hands', 1)).toContain(
      'extra characters',
    );
    const multiUc = stripExtraCharactersFromUc('2::extra characters, extra fingers::, bad hands', 2);
    expect(multiUc).not.toContain('extra characters');
    expect(multiUc).toContain('extra fingers');
  });
});

describe('buildNaiParameters', () => {
  it('v4 系带 v4_prompt 结构', () => {
    const p = buildNaiParameters(nai(), { prompt: '1girl', seed: 42 });
    expect(p.seed).toBe(42);
    expect(p.width).toBe(832);
    expect(p.height).toBe(1216);
    const v4 = p.v4_prompt as { caption: { base_caption: string }; use_order: boolean };
    expect(v4.caption.base_caption).toContain('1girl');
    expect(v4.use_order).toBe(true);
    expect(p.reference_image_multiple_cached).toEqual([]);
    expect(p.v4_negative_prompt).toBeTruthy();
    expect(p.ucPreset).toBe(3);
    expect(p.qualityToggle).toBe(true);
  });

  it('NAI3 不带 v4 结构,带原图参考数组与 sm 开关', () => {
    const p = buildNaiParameters(nai({ model: 'nai-diffusion-3' }), { prompt: '1girl', seed: 1 });
    expect(p.v4_prompt).toBeUndefined();
    expect(p.reference_image_multiple).toEqual([]);
    expect(p.reference_information_extracted_multiple).toEqual([]);
    expect(p.sm).toBe(false);
    expect(p.reference_image_multiple_cached).toBeUndefined();
  });

  it('v4_prompt 的 base_caption 与 fullPositivePrompt 同源(含画师串)', () => {
    // 顶层 input(generateNaiImage)与 parameters.v4_prompt 各拼一次的话,NAI3 读 input、
    // NAI4/4.5 读 v4_prompt,两者会拿到不同提示词且只在 NAI3 上暴露。此断言把「同源」钉死:
    // 任何拼装改动都必须留在 fullPositivePrompt 内部,不能在调用点单独加料。
    const s = nai({
      artist: { id: 'art_a', name: 'A', prompt: 'artist:a', quality: '', negative: '' },
    });
    const p = buildNaiParameters(s, { prompt: '1girl', seed: 1 });
    const v4 = p.v4_prompt as { caption: { base_caption: string } };
    expect(v4.caption.base_caption).toBe(fullPositivePrompt(s, '1girl'));
    expect(v4.caption.base_caption.startsWith('artist:a, 1girl')).toBe(true);
  });

  it('k_euler_ancestral 附加 brownian 修正', () => {
    const p = buildNaiParameters(nai({ sampler: 'k_euler_ancestral' }), { prompt: 'x', seed: 1 });
    expect(p.prefer_brownian).toBe(true);
    expect(p.deliberate_euler_ancestral_bug).toBe(false);
  });

  it('横屏画面取横屏尺寸,skip_cfg_above_sigma 随像素量同步变化', () => {
    const portrait = buildNaiParameters(nai(), { prompt: '1girl', seed: 1 });
    const landscape = buildNaiParameters(nai(), { prompt: '2girls', seed: 1, size: 'landscape' });
    expect(landscape.width).toBe(1216);
    expect(landscape.height).toBe(832);
    // 832×1216 与 1216×832 像素量相同,sigma 也应相同(证明它确实按尺寸推导)
    expect(landscape.skip_cfg_above_sigma).toBe(portrait.skip_cfg_above_sigma);

    const bigLandscape = buildNaiParameters(nai({ landscapeSize: '1536×1024' }), {
      prompt: '2girls',
      seed: 1,
      size: 'landscape',
    });
    expect(bigLandscape.width).toBe(1536);
    expect(Number(bigLandscape.skip_cfg_above_sigma)).toBeGreaterThan(
      Number(portrait.skip_cfg_above_sigma),
    );
  });

  it('缺 size 时按竖屏出图(与改动前的固定默认一致)', () => {
    const p = buildNaiParameters(nai(), { prompt: '1girl', seed: 1 });
    expect(p.width).toBe(832);
    expect(p.height).toBe(1216);
  });

  it('对应方向未填时回落内置竖屏默认', () => {
    const p = buildNaiParameters(nai({ landscapeSize: '' }), { prompt: 'x', seed: 1, size: 'landscape' });
    expect(p.width).toBe(832);
    expect(p.height).toBe(1216);
  });

  it('固定种子优先于随机', () => {
    const p = buildNaiParameters(nai({ seed: 123 }), { prompt: 'x' });
    expect(p.seed).toBe(123);
    const p2 = buildNaiParameters(nai({ seed: 123 }), { prompt: 'x', seed: 7 });
    expect(p2.seed).toBe(7);
  });
});

describe('skipCfgAboveSigma', () => {
  it('关 variety 时为 null', () => {
    expect(skipCfgAboveSigma(832, 1216, 'nai-diffusion-4-5-full', false)).toBeNull();
  });

  it('4.5 用 58,其余用 19', () => {
    const v45 = skipCfgAboveSigma(1024, 1024, 'nai-diffusion-4-5-full', true)!;
    const v4 = skipCfgAboveSigma(1024, 1024, 'nai-diffusion-4-full', true)!;
    expect(v45 / v4).toBeCloseTo(58 / 19, 5);
  });
});

describe('applyVibes', () => {
  it('NAI4/4.5:编码数据进 cached,强度并进 strength 数组', () => {
    const params = buildNaiParameters(nai(), { prompt: 'x', seed: 1 });
    const { applied, skipped } = applyVibes(params, nai({ vibes: [vibe()] }), new Map([['v1', vibeData()]]));
    expect(skipped).toEqual([]);
    // 随图记录的是面板配置强度与实际发送强度
    expect(applied).toEqual([
      { id: 'v1', name: '测试Vibe', group: '', strength: 0.6, effectiveStrength: 0.6 },
    ]);
    const cached = params.reference_image_multiple_cached as { cache_secret_key: string; data: string }[];
    expect(cached).toHaveLength(1);
    expect(cached[0].data).toBe('ZW5jb2Rpbmc=');
    expect(cached[0].cache_secret_key).toBeTruthy();
    expect(params.reference_strength_multiple).toEqual([0.6]);
  });

  it('缺当前模型编码的 vibe 被跳过并返回名字', () => {
    const params = buildNaiParameters(nai(), { prompt: 'x', seed: 1 });
    const { applied, skipped } = applyVibes(
      params,
      nai({ vibes: [vibe({ name: '旧模型Vibe', modelKeys: ['v3'] })] }),
      new Map([['v1', vibeData({ encodings: { v3: { encoding: 'eQ==', infoExtracted: 1 } } })]]),
    );
    expect(skipped).toEqual(['旧模型Vibe']);
    expect(applied).toEqual([]);
    expect(params.reference_image_multiple_cached).toEqual([]);
  });

  it('强度总和超过 1 且开归一化时按比例压回 1', () => {
    const params = buildNaiParameters(nai(), { prompt: 'x', seed: 1 });
    const { applied } = applyVibes(
      params,
      nai({
        vibes: [vibe({ id: 'a', strength: 0.8 }), vibe({ id: 'b', strength: 0.6 })],
      }),
      new Map([
        ['a', vibeData()],
        ['b', vibeData()],
      ]),
    );
    const strengths = params.reference_strength_multiple as number[];
    expect(strengths[0] + strengths[1]).toBeCloseTo(1, 6);
    // 记录里配置值保持原样，实际发送值反映归一化结果
    expect(applied.map(v => v.strength)).toEqual([0.8, 0.6]);
    expect(applied[0].effectiveStrength).toBeCloseTo(0.8 / 1.4, 6);
    expect(applied[1].effectiveStrength).toBeCloseTo(0.6 / 1.4, 6);
  });

  it('NAI3:参考原图进 reference_image_multiple', () => {
    const settings = nai({ model: 'nai-diffusion-3', vibes: [vibe()] });
    const params = buildNaiParameters(settings, { prompt: 'x', seed: 1 });
    const { skipped } = applyVibes(params, settings, new Map([['v1', vibeData()]]));
    expect(skipped).toEqual([]);
    expect(params.reference_image_multiple).toEqual(['aW1hZ2U=']);
    expect(params.reference_information_extracted_multiple).toEqual([1]);
    expect(params.reference_strength_multiple).toEqual([0.6]);
  });

  it('没勾选任何 vibe(vibes 为空)时什么都不加', () => {
    const params = buildNaiParameters(nai(), { prompt: 'x', seed: 1 });
    expect(applyVibes(params, nai({ vibes: [] }), new Map([['v1', vibeData()]]))).toEqual({
      applied: [],
      skipped: [],
    });
    expect(params.reference_image_multiple_cached).toEqual([]);
  });
});

describe('vibeModelKey', () => {
  it('按模型映射官方 key', () => {
    expect(vibeModelKey('nai-diffusion-4-5-full')).toBe('v4-5full');
    expect(vibeModelKey('nai-diffusion-4-5-curated')).toBe('v4-5curated');
    expect(vibeModelKey('nai-diffusion-4-full')).toBe('v4full');
    expect(vibeModelKey('nai-diffusion-4-curated-preview')).toBe('v4curated');
    expect(vibeModelKey('nai-diffusion-3')).toBe('v3');
  });
});

describe('parseNaiv4vibe', () => {
  it('解析官方格式', () => {
    const text = JSON.stringify({
      identifier: 'novelai-vibe-transfer',
      version: 1,
      image: 'aW1hZ2U=',
      name: 'abc123-def456',
      thumbnail: 'data:image/png;base64,xx',
      encodings: {
        'v4-5full': {
          k: { encoding: 'ZW5jb2Rpbmc=', params: { information_extracted: 1 } },
        },
      },
      importInfo: { model: 'nai-diffusion-4-5-full', information_extracted: 1, strength: 0.7 },
    });
    const v = parseNaiv4vibe(text);
    expect(v.name).toBe('abc123-def456');
    expect(v.encodings['v4-5full'].encoding).toBe('ZW5jb2Rpbmc=');
    expect(v.strength).toBe(0.7);
  });

  it('缺 strength 字段回落 0.6,不静默变成强度 0', () => {
    // 回归:旧实现走 Number(v),而 Number(null) / Number('') 都是 0 ——
    // vibe 会以「强度 0」导入,挂上了却对画面毫无影响,且极难排查。
    const build = (importInfo: unknown) =>
      JSON.stringify({
        identifier: 'novelai-vibe-transfer',
        version: 1,
        image: 'aW1hZ2U=',
        encodings: {
          'v4-5full': {
            k: { encoding: 'ZW5jb2Rpbmc=', params: { information_extracted: 1 } },
          },
        },
        importInfo,
      });
    expect(parseNaiv4vibe(build({ model: 'nai-diffusion-4-5-full' })).strength).toBe(0.6);
    expect(parseNaiv4vibe(build({ strength: null })).strength).toBe(0.6);
    expect(parseNaiv4vibe(build({ strength: '' })).strength).toBe(0.6);
  });

  it('拒绝非 vibe JSON', () => {
    expect(() => parseNaiv4vibe('{"foo":1}')).toThrow(/标识/);
    expect(() => parseNaiv4vibe('not json')).toThrow(NaiError);
  });
});

describe('unzipNaiImage', () => {
  it('解出 zip 内第一张图', () => {
    const zipped = zipSync({ 'image_0.png': strToU8('fake-png-bytes') });
    const { base64, filename } = unzipNaiImage(zipped.buffer as ArrayBuffer);
    expect(filename).toBe('image_0.png');
    expect(atob(base64)).toBe('fake-png-bytes');
  });

  it('非 zip 数据报友好错误', () => {
    expect(() => unzipNaiImage(strToU8('not a zip').buffer as ArrayBuffer)).toThrow(NaiError);
  });
});

describe('naiRandomSeed', () => {
  it('32 位无符号整数', () => {
    const s = naiRandomSeed();
    expect(Number.isInteger(s)).toBe(true);
    expect(s).toBeGreaterThanOrEqual(0);
    expect(s).toBeLessThan(2 ** 32);
  });
});

describe('内置画师串配方(只读、随版本更新、不进 settings)', () => {
  // 引用解析(方案 artistId → 用户库 / 内置库 / 悬空 = null)在 settings.naiArtistFor,
  // 见 settings.naiPlans.test.ts;这里只锁「解析出内置条目后」的拼装。
  it('方案选中内置条目时,画师串照常拼在最前', () => {
    const s = nai({ artist: BUILTIN_NAI_ARTISTS[0] });
    expect(naiArtistPrompt(s)).toBe(BUILTIN_NAI_ARTISTS[0].prompt.trim());
    expect(fullPositivePrompt(s, '1girl')).toBe(
      `${BUILTIN_NAI_ARTISTS[0].prompt.trim()}, 1girl, location, very aesthetic, masterpiece, no text`,
    );
  });

  it('isBuiltinNaiArtist:bi_ 前缀命中,用户条目(art_*)不命中', () => {
    expect(isBuiltinNaiArtist('bi_default')).toBe(true);
    expect(isBuiltinNaiArtist('art_abc')).toBe(false);
    expect(isBuiltinNaiArtist('')).toBe(false);
  });
});

function preciseRef(overrides: Partial<NaiPreciseRef> = {}): NaiPreciseRef {
  return {
    id: 'p1',
    name: '阿黛尔',
    dataPath: '/user/files/p1.json',
    thumbnailPath: '/user/files/p1.jpg',
    enabled: true,
    refType: 'character&style',
    preferSameOutfit: true,
    strength: 1,
    fidelity: 1,
    matchName: '',
    group: '',
    ...overrides,
  };
}

describe('Precise Reference(精准参考)能力表与 caption 映射', () => {
  it('4.5 与 V5 Full/Curated 支持,V5 Medium 档及旧模型不支持', () => {
    expect(naiSupportsPreciseRef('nai-diffusion-5-full')).toBe(true);
    expect(naiSupportsPreciseRef('nai-diffusion-5-curated')).toBe(true);
    expect(naiSupportsPreciseRef('nai-diffusion-4-5-full')).toBe(true);
    expect(naiSupportsPreciseRef('nai-diffusion-4-5-curated')).toBe(true);
    expect(naiSupportsPreciseRef('nai-diffusion-5-full-medium')).toBe(false);
    expect(naiSupportsPreciseRef('nai-diffusion-4-full')).toBe(false);
    expect(naiSupportsPreciseRef('nai-diffusion-3')).toBe(false);

    expect(naiPreciseRefCaps('nai-diffusion-5-full')).toEqual({
      supported: true,
      outfit: true,
      fidelity: false,
      maxStrength: 5,
      imageMode: 'v5',
    });
    expect(naiPreciseRefCaps('nai-diffusion-4-5-full')).toEqual({
      supported: true,
      outfit: false,
      fidelity: true,
      maxStrength: 1,
      imageMode: 'v45',
    });
  });

  it('V5 不对称 base_caption 映射与 V4.5 降级口径完全对齐官方', () => {
    // V5
    expect(resolvePreciseRefCaption('character', false, 'nai-diffusion-5-full')).toBe('character');
    expect(resolvePreciseRefCaption('character', true, 'nai-diffusion-5-full')).toBe('character_mainoutfit');
    expect(resolvePreciseRefCaption('character&style', false, 'nai-diffusion-5-full')).toBe(
      'character&style_anyoutfit',
    );
    expect(resolvePreciseRefCaption('character&style', true, 'nai-diffusion-5-full')).toBe('character&style');
    expect(resolvePreciseRefCaption('style', true, 'nai-diffusion-5-full')).toBe('style');
    expect(resolvePreciseRefCaption('costume', true, 'nai-diffusion-5-full')).toBe('costume');

    // V4.5: 无服装后缀,costume 跳过返回 null
    expect(resolvePreciseRefCaption('character', true, 'nai-diffusion-4-5-full')).toBe('character');
    expect(resolvePreciseRefCaption('character&style', false, 'nai-diffusion-4-5-full')).toBe('character&style');
    expect(resolvePreciseRefCaption('style', false, 'nai-diffusion-4-5-full')).toBe('style');
    expect(resolvePreciseRefCaption('costume', true, 'nai-diffusion-4-5-full')).toBeNull();

    // 不支持的模型返回 null
    expect(resolvePreciseRefCaption('character', true, 'nai-diffusion-5-full-medium')).toBeNull();
  });
});

describe('applyPreciseRefs', () => {
  it('V5 写入 5 个 director_reference_* 字段:支持强度 > 1、服装参考与固定 secondary = 0', () => {
    const s = nai({
      model: 'nai-diffusion-5-full',
      preciseRefs: [
        preciseRef({ id: 'p1', name: '角色A', refType: 'character', preferSameOutfit: true, strength: 1.8, fidelity: 0.3 }),
        preciseRef({ id: 'p2', name: '礼服', refType: 'costume', strength: 2.5 }),
      ],
    });
    const params = buildNaiParameters(s, { prompt: '1girl', seed: 1 });
    const res = applyPreciseRefs(
      params,
      s,
      new Map([
        ['p1', 'AAAA'],
        ['p2', 'BBBB'],
      ]),
    );
    expect(res.skipped).toEqual([]);
    expect(res.images).toEqual(['AAAA', 'BBBB']);
    expect(res.applied).toEqual([
      { id: 'p1', name: '角色A', caption: 'character_mainoutfit', strength: 1.8, fidelity: 1 },
      { id: 'p2', name: '礼服', caption: 'costume', strength: 2.5, fidelity: 1 },
    ]);
    expect(params.director_reference_descriptions).toEqual([
      { caption: { base_caption: 'character_mainoutfit', char_captions: [] }, legacy_uc: false },
      { caption: { base_caption: 'costume', char_captions: [] }, legacy_uc: false },
    ]);
    expect(params.director_reference_information_extracted).toEqual([1, 1]);
    expect(params.director_reference_strength_values).toEqual([1.8, 2.5]);
    // V5 忽略 fidelity,始终发 0
    expect(params.director_reference_secondary_strength_values).toEqual([0, 0]);
    const cached = params.director_reference_images_cached as Array<{ cache_secret_key: string; data: string }>;
    expect(cached.map(c => c.data)).toEqual(['director_ref_0', 'director_ref_1']);
    expect(cached.every(c => !!c.cache_secret_key)).toBe(true);
  });

  it('V4.5 跳过服装参考、强度夹紧到 1、secondary_strength = 1 - fidelity', () => {
    const s = nai({
      model: 'nai-diffusion-4-5-full',
      preciseRefs: [
        preciseRef({ id: 'p1', name: '角色A', refType: 'character&style', preferSameOutfit: false, strength: 3, fidelity: 0.7 }),
        preciseRef({ id: 'p2', name: '礼服', refType: 'costume', strength: 1 }),
      ],
    });
    const params = buildNaiParameters(s, { prompt: '1girl', seed: 1 });
    const res = applyPreciseRefs(
      params,
      s,
      new Map([
        ['p1', 'AAAA'],
        ['p2', 'BBBB'],
      ]),
    );
    expect(res.skipped).toEqual([{ name: '礼服', reason: 'unsupported_outfit' }]);
    expect(res.applied).toEqual([
      { id: 'p1', name: '角色A', caption: 'character&style', strength: 1, fidelity: 0.7 },
    ]);
    expect(params.director_reference_strength_values).toEqual([1]);
    expect(params.director_reference_secondary_strength_values).toEqual([0.3]);
  });

  it('V5 Medium 档整批跳过且不污染 parameters', () => {
    const s = nai({
      model: 'nai-diffusion-5-full-medium',
      preciseRefs: [preciseRef({ id: 'p1', name: '角色A' })],
    });
    const params = buildNaiParameters(s, { prompt: '1girl', seed: 1 });
    const res = applyPreciseRefs(params, s, new Map([['p1', 'AAAA']]));
    expect(res.applied).toEqual([]);
    expect(res.skipped).toEqual([{ name: '角色A', reason: 'unsupported_model' }]);
    expect(params.director_reference_descriptions).toBeUndefined();
    expect(params.director_reference_images_cached).toBeUndefined();
  });

  it('单次最多 16 张,超出部分标记 over_limit 跳过', () => {
    const refs = Array.from({ length: 18 }, (_, i) => preciseRef({ id: `p${i}`, name: `图${i}` }));
    const imgs = new Map(refs.map(r => [r.id, 'AAAA']));
    const s = nai({ model: 'nai-diffusion-5-full', preciseRefs: refs });
    const params = buildNaiParameters(s, { prompt: '1girl', seed: 1 });
    const res = applyPreciseRefs(params, s, imgs);
    expect(res.applied).toHaveLength(16);
    expect(res.skipped).toEqual([
      { name: '图16', reason: 'over_limit' },
      { name: '图17', reason: 'over_limit' },
    ]);
  });
});

describe('buildNaiRequestInit', () => {
  it('无精准参考时维持纯 application/json 请求体', () => {
    const req = buildNaiRequestInit({ model: 'nai-diffusion-5-full', parameters: {} }, [], 'sk-test');
    expect(req.headers['Content-Type']).toBe('application/json');
    expect(req.headers.Authorization).toBe('Bearer sk-test');
    expect(typeof req.body).toBe('string');
  });

  it('有精准参考时打包为 multipart/form-data(request JSON + director_ref_N PNG + 重复图片去重)', async () => {
    const body = {
      model: 'nai-diffusion-5-full',
      parameters: {
        director_reference_images_cached: [
          { cache_secret_key: 'k0', data: 'director_ref_0' },
          { cache_secret_key: 'k1', data: 'director_ref_1' },
          { cache_secret_key: 'k2', data: 'director_ref_2' },
        ],
      },
    };
    // 0 和 2 内容相同,应去重共用 director_ref_0
    const req = buildNaiRequestInit(body, ['AAAA', 'BBBB', 'AAAA'], 'sk-test');
    expect(req.headers['Content-Type']).toBeUndefined();
    expect(req.headers.Authorization).toBe('Bearer sk-test');
    expect(req.body).toBeInstanceOf(FormData);
    const form = req.body as FormData;
    expect(form.get('director_ref_0')).toBeInstanceOf(Blob);
    expect(form.get('director_ref_1')).toBeInstanceOf(Blob);
    expect(form.get('director_ref_2')).toBeNull();
    const requestPart = form.get('request') as Blob;
    expect(requestPart).toBeInstanceOf(Blob);
    const parsed = JSON.parse(await requestPart.text());
    expect(parsed.parameters.director_reference_images_cached.map((x: { data: string }) => x.data)).toEqual([
      'director_ref_0',
      'director_ref_1',
      'director_ref_0',
    ]);
  });
});

describe('3-person coordinate conflicts and frame budget', () => {
  it.each([
    ['depth layers across base and characters', '3girls, foreground', ['center background', 'standing', 'left foreground']],
    ['aligned positions with conflicting depth', '3girls', ['left foreground', 'center background', 'right background']],
    ['grappling in a character tag', '3girls', ['left, restraining another', 'center, covering mouth', 'right']],
    ['support in the base tags', '3girls, carrying under arm', ['left', 'center', 'right']],
    ['POV', '3girls, pov', ['left', 'center', 'right']],
    ['cropped observer', '3girls', ['left', 'center', 'right, head out of frame']],
    ['duplicate sides', '3girls', ['left', 'right', 'right']],
    ['inverted positions', '3girls', ['right', 'center', 'left']],
    ['center in the first position', '3girls', ['center', 'standing', 'right']],
  ])('suppresses coordinate spread for %s', (_label, prompt, tags) => {
    const values = { prompt, characters: tags.map((tag, index) => ({ name: String(index), tag, nl: '' })) };
    const params = buildNaiParameters(nai(), values);
    expect(params.use_coords).toBe(false);
    expect(params.v4_prompt).toMatchObject({
      use_coords: false,
      caption: { char_captions: tags.map(() => ({ centers: [{ x: 0.5, y: 0.5 }] })) },
    });
    expect(analyzeNaiFrameBudget(nai(), values).coordsRisk).toBe(true);
  });

  it('keeps an aligned lineup spread and estimates the positive captions without editing them', () => {
    const config = nai({ artist: { id: 'art_example', name: 'Example', prompt: 'artist:custom', quality: 'detailed, photorealistic', negative: '' } });
    const values = {
      prompt: '3girls, seated', nl: 'Three people sit.',
      characters: [
        { name: 'A', tag: 'girl, on the left', nl: 'verbose '.repeat(20) },
        { name: 'B', tag: 'girl, center', nl: '' },
        { name: 'C', tag: 'girl, on the right', nl: '' },
      ],
    };
    const before = JSON.stringify({ config, values });
    expect(buildNaiParameters(config, values).use_coords).toBe(true);
    expect(analyzeNaiFrameBudget(config, values)).toEqual({
      artistEstimated: 3, qualityEstimated: 3, sceneEstimated: 3, baseNlWords: 3,
      characterEstimated: 12, totalEstimated: 25, styleRisk: true, coordsRisk: false,
    });
    expect(JSON.stringify({ config, values })).toBe(before);
  });
});

describe('2-person landscape weapon threat auto use_coords', () => {
  it('enables left/right coords for 2-person landscape single-weapon threat and sword clash', () => {
    const s = nai({ model: 'nai-diffusion-4-5-full' });
    const params = buildNaiParameters(s, {
      prompt: '1boy, 1girl, cowboy shot, from side, outdoors, moonlit bamboo courtyard, night',
      size: 'landscape',
      characters: [
        { name: 'Boy', tag: 'boy, black robes, gripping sword hilt firmly in right hand', nl: '' },
        { name: 'Girl', tag: 'girl, white hanfu, unarmed, empty hands raised', nl: '' },
      ],
      seed: 1,
    });
    const positive = params.v4_prompt as {
      use_coords: boolean;
      caption: { char_captions: Array<{ centers: Array<{ x: number; y: number }> }> };
    };
    expect(params.use_coords).toBe(true);
    expect(positive.use_coords).toBe(true);
    expect(positive.caption.char_captions.map(c => c.centers[0])).toEqual([
      { x: 0.28, y: 0.5 },
      { x: 0.72, y: 0.5 },
    ]);
  });

  it('keeps use_coords false for close-contact behind hostage or intimate 2-person scenes', () => {
    const s = nai({ model: 'nai-diffusion-4-5-full' });
    const hostage = buildNaiParameters(s, {
      prompt: '1boy, 1girl, hostage, upper body, indoors',
      size: 'landscape',
      characters: [
        { name: 'Girl', tag: 'girl, white dress, unarmed', nl: '' },
        { name: 'Boy', tag: 'boy, dark coat, behind another, holding single dagger', nl: '' },
      ],
      seed: 1,
    });
    expect(hostage.use_coords).toBe(false);

    const intimate = buildNaiParameters(s, {
      prompt: '1boy, 1girl, kiss, upper body, bedroom',
      size: 'landscape',
      characters: [
        { name: 'Boy', tag: 'boy, short black hair, mutual#kiss', nl: '' },
        { name: 'Girl', tag: 'girl, blonde hair, mutual#kiss', nl: '' },
      ],
      seed: 1,
    });
    expect(intimate.use_coords).toBe(false);
  });

  it('omits verbose (>90 chars) per-character NL on both V4.5 and V5 multi-character shots while preserving concise anchors', () => {
    const longNl = 'This is an overly verbose character prose paragraph repeating hair color, dress folds, shoes, and full scene lighting that dilutes artist style.';
    for (const model of ['nai-diffusion-4-5-full', 'nai-diffusion-5-full'] as const) {
      const s = nai({ model });
      const params = buildNaiParameters(s, {
        prompt: '2girls, classroom',
        characters: [
          { name: 'A', tag: 'girl, black hair', nl: longNl },
          { name: 'B', tag: 'girl, blonde hair', nl: 'On the right, smiling.' },
        ],
        seed: 1,
      });
      const positive = params.v4_prompt as {
        caption: { char_captions: Array<{ char_caption: string }> };
      };
      expect(positive.caption.char_captions[0].char_caption).toBe('girl, black hair');
      expect(positive.caption.char_captions[1].char_caption).toBe('girl, blonde hair. On the right, smiling.');
    }
  });
});

describe('NAI upper-body pair coordinates', () => {
  it.each(['portrait', 'landscape'] as const)('uses 0.30/0.70 for independent %s pairs with distinct slots', orientation => {
    const base = '2girls, upper body';
    const cast = coordinatePair('sitting, on left', 'sitting, at right');
    expect(resolveNaiCoords(base, '', cast, orientation)).toMatchObject({ useCoords: true, xs: [0.30, 0.70] });
    expect(resolveNaiCoords(base, '', [...cast].reverse(), orientation)).toMatchObject({ useCoords: true, xs: [0.70, 0.30] });
    expect(resolveNaiCoords(base, '', coordinatePair('sitting', 'sitting'), orientation).useCoords).toBe(false);
    expect(resolveNaiCoords(base, '', cast, orientation, 'nai-diffusion-5-full')).toMatchObject({ useCoords: false, xs: [0.5, 0.5] });
    for (const cue of ['pov', 'close-up', 'portrait', 'hugging', 'holding hands', 'foreground, background']) {
      expect(resolveNaiCoords(base + ', ' + cue, '', cast, orientation).xs).toEqual([0.5, 0.5]);
    }
  });
});

describe('NAI 4.5 observer and complementary subjects', () => {
  const prompt = 'pov, upper body, holding hands';
  const blocks = ['head out of frame, pov hands, hand clutching, gripping bar', '1.2::sitting_on_left::', 'standing on right']
    .map((tag, i) => ({ name: String(i), tag, nl: '' }));
  it.each(['012', '021', '102', '120', '201', '210'])('aligns both caption centers in order %s', order => {
    const characters = [...order].map(i => blocks[Number(i)]);
    const values = { prompt, characters };
    const params = buildNaiParameters(nai(), values);
    const char_captions = [...order].map(i => ({ centers: [{ x: [0.5, 0.3, 0.7][Number(i)], y: 0.5 }] }));
    expect(params.use_coords).toBe(true);
    expect(params.v4_prompt).toMatchObject({ caption: { char_captions } });
    expect(params.v4_negative_prompt).toMatchObject({ caption: { char_captions } });
    expect(analyzeNaiFrameBudget(nai(), values).coordsRisk).toBe(false);
  });
  it('rejects conflicting positions, missing slots and extra observers', () => {
    for (const tags of [['pov hands, left', 'left', 'right'], ['pov hands', 'left, right', 'right'],
      ['pov hands', 'left', 'standing'], ['pov hands', 'left, head out of frame', 'right']]) {
      const cast = blocks.map((block, i) => ({ ...block, tag: tags[i] }));
      expect(resolveNaiCoords(prompt, '', cast, 'portrait').useCoords).toBe(false);
    }
  });

  it('requires POV and an unslotted observer, allowing props and scenic depth', () => {
    const cast = (tag: string) => [{ ...blocks[0], tag }, ...blocks.slice(1)];
    expect(resolveNaiCoords('', '', cast('head out of frame'), 'portrait').useCoords).toBe(false);
    expect(resolveNaiCoords(prompt, '', cast('pov hands, center'), 'portrait').useCoords).toBe(false);
    expect(resolveNaiCoords(prompt, 'hand in foreground against detailed background',
      cast('pov hands, holding a book'), 'portrait').useCoords).toBe(true);
  });

  it('centers unsafe layouts and reports the same risk', () => {
    for (const cue of ['portrait', 'close-up', 'face focus', 'surveillance', 'hugging', 'embracing', 'kissing',
      'grappling', 'wrestling', 'restraining', 'headlock', 'pinned', 'hostage', 'covering mouth', 'carrying',
      'supporting', 'piggyback', 'princess carry', 'sitting on her lap', 'straddling', 'entangled', 'intimate contact',
      'sitting on left foreground, sitting on right background']) {
      expect(resolveNaiCoords(prompt + ', ' + cue, '', blocks, 'portrait').useCoords, cue).toBe(false);
    }
    for (const model of ['nai-diffusion-5-full', 'nai-diffusion-4-full', 'nai-diffusion-4-5-full'] as const) {
      const nl = model.includes('4-5') ? 'One in the foreground, another in the background.' : '';
      const values = { prompt, nl, characters: blocks };
      expect(resolveNaiCoords(prompt, nl, blocks, 'portrait', model).xs).toEqual([0.5, 0.5, 0.5]);
      expect(analyzeNaiFrameBudget(nai({ model }), values).coordsRisk).toBe(model !== 'nai-diffusion-4-full');
      expect(buildNaiParameters(nai({ model }), values).use_coords).toBe(false);
    }
  });
});