import { describe, expect, it } from 'vitest';

import { analyzeArtistPlacement } from './naiStyleAnalysis';

describe('analyzeArtistPlacement', () => {
  it('moves explicit artists, builtin names and weighted aliases while preserving weighted blocks', () => {
    const weighted = '0.50::wanke, mochizuki_kei::';
    const quality = `masterpiece, artist:custom, 1::artist:example15::, ${weighted}, 0.8::daram (sahppydude), ask_(askzy), shion_(mirudakemann), (pigeon666)::, chen bin, -3::artist_collaboration::, no text`;
    const analysis = analyzeArtistPlacement('0.9::existing, ::, ', quality);
    expect(analysis.candidates).toEqual([
      { raw: 'artist:custom', confidence: 'high' },
      { raw: '1::artist:example15::', confidence: 'high' },
      { raw: weighted, confidence: 'possible' },
      { raw: '0.8::daram (sahppydude), ask_(askzy), shion_(mirudakemann), (pigeon666)::', confidence: 'high' },
      { raw: 'chen bin', confidence: 'high' },
    ]);
    expect(analysis.suggestedArtist).toBe(`0.9::existing, ::, ${analysis.candidates.map(candidate => candidate.raw).join(', ')}`);
    expect(analysis.suggestedQuality).toBe('masterpiece, -3::artist_collaboration::, no text');
  });

  it('requires adjacent identifier blocks and an empty artist field for the run heuristic', () => {
    const run = '0.70::ru_zhai::, 1.20::azegome::, 1.20::ohisashiburi::, 1.70::jacknife::';
    const quality = `best quality, ${run}, realistic`;
    expect(analyzeArtistPlacement('artist:existing', quality).hasMisplacedArtists).toBe(false);
    expect(analyzeArtistPlacement('', '1::azegome::, masterpiece, 1::jacknife::').candidates).toEqual([]);
    const analysis = analyzeArtistPlacement(' ', quality);
    expect(analysis.hasMisplacedArtists).toBe(true);
    expect(analysis.candidates.map(candidate => candidate.confidence)).toEqual(['high', 'high', 'high', 'high']);
    expect(analysis.suggestedArtist).toBe(run);
    expect(analysis.suggestedQuality).toBe('best quality, realistic');
    expect(analysis.styleConflicts).toHaveLength(1);
  });

  it('keeps quality, mixed quality blocks, negative weights, and unclosed syntax in place', () => {
    const quality = [
      'best quality', 'masterpiece', 'absurdres', 'very aesthetic', 'ultra-detailed', 'detailed',
      'depth of field', '8k', '4k', 'highres', 'original', 'hyperdetailed skin', 'highly detailed skin',
      'year 2024', 'year 2025', 'realistic', 'cinematic', 'cinematic lighting', 'intricate details',
      'finely detailed features', 'illustration', 'full color', 'location', 'no text', 'amazing quality',
      'rating:general', 'artist_collaboration',
    ].map(tag => `1.1::${tag}::`).concat([
      '-3::artist_collaboration::', '-0.6::artist:custom::', '0::artist:custom::',
      '1.2::artist:custom, masterpiece::', 'artist_collaboration', '1.1::artist:unclosed, remaining tag',
    ]).join(', ');
    expect(analyzeArtistPlacement('', quality)).toEqual({
      hasMisplacedArtists: false, candidates: [], styleConflicts: [], suggestedArtist: '', suggestedQuality: quality,
    });
  });

  it('advises on positive photorealism alongside the existing artist field', () => {
    expect(analyzeArtistPlacement('artist:custom', '1.1::photorealistic::').styleConflicts).toHaveLength(1);
    expect(analyzeArtistPlacement('artist:custom', '-1.1::photorealistic::').styleConflicts).toEqual([]);
  });

  it('captures digit-prefixed artist handles in a full real-world misplaced artist string without catching 8k/3d', () => {
    const quality = [
      '2::best_quality, ultra-detailed, absurdres, very_aesthetic, detailed, masterpiece::',
      '1.75::depth_of_field::',
      '1.2::8k, 4k, highres::',
      'original',
      '1.5::hyperdetailed_skin, highly_detailed_skin::',
      'year_2024',
      'year_2025',
      'realistic',
      'cinematic',
      'cinematic_lighting',
      '1.5::intricate_details, finely_detailed_features, illustration::',
      '0.70::ru_zhai::',
      '1.20::azegome::',
      '0.8::daram (sahppydude)::',
      '1.20::ohisashiburi::',
      '1.70::jacknife::',
      '1.50::ask_(askzy)::',
      '0.60::96yottea::',
      '1.20::shion_(mirudakemann)::',
      '1.20::(pigeon666)::',
      '0.50::wanke, mochizuki_kei::',
      '-3::artist_collaboration::',
      '2.00::full_color::',
    ].join(', ');
    const analysis = analyzeArtistPlacement('', quality);
    expect(analysis.hasMisplacedArtists).toBe(true);
    expect(analysis.candidates.map(c => c.raw)).toEqual([
      '0.70::ru_zhai::',
      '1.20::azegome::',
      '0.8::daram (sahppydude)::',
      '1.20::ohisashiburi::',
      '1.70::jacknife::',
      '1.50::ask_(askzy)::',
      '0.60::96yottea::',
      '1.20::shion_(mirudakemann)::',
      '1.20::(pigeon666)::',
      '0.50::wanke, mochizuki_kei::',
    ]);
    expect(analysis.suggestedQuality).toContain('-3::artist_collaboration::');
    expect(analysis.suggestedQuality).toContain('2.00::full_color::');
    expect(analysis.suggestedQuality).not.toContain('96yottea');
    expect(analyzeArtistPlacement('', '1.1::3d::, 1.1::1080p::').hasMisplacedArtists).toBe(false);
  });
});
