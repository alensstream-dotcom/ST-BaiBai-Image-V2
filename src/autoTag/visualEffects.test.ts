import { describe, expect, it } from 'vitest';
import { scrubVisualNl, scrubVisualTags } from './visualEffects';

describe('正向画面特效清洗', () => {
  it('清除特效并恢复组内其余标签的权重', () => {
    const removed: string[] = [];
    const fx = ['motion lines', 'impact motion lines', 'action lines', 'speed lines', 'impact lines',
      'sharp motion lines', 'motion blur', 'afterimage', 'afterimages', 'motion trail', 'motion trails',
      'multiple exposure', 'smear frame', 'smear frames', 'dynamic angle'];
    expect(scrubVisualTags(fx.join(', '), removed)).toBe('');
    expect(removed).toEqual(fx);
    const result = scrubVisualTags('rain, 1.3::motion lines::, 1.2::speed_lines, running, motion blur, waving::, .8::sun, afterimage::', removed);
    expect(result).toBe('rain, 1.2::running, waving::, .8::sun::');
    expect(scrubVisualTags(result, [])).toBe(result);
  });
  it('独立照片风格仅在场景移除，剧情道具与其他效果原样保留', () => {
    const safe = 'photograph on desk, small paper photograph prop, photographing, camera tripod, blurred background, dynamic lighting, windblown hair, smudged makeup, smeared paint';
    expect(scrubVisualTags('photorealistic, 1.2::raw photo::, ' + safe, [], true)).toBe(safe);
    expect(scrubVisualTags('photorealistic, raw photo', [])).toBe('photorealistic, raw photo');
    expect(scrubVisualNl(safe, [])).toBe(safe);
  });
  it.each([
    ['She waves with motion blur and speed lines.', 'She waves.'],
    ['Motion lines trail behind her. She turns.', 'She turns.'],
    ['She waves, sharp motion lines around her hand, then turns.', 'She waves, then turns.'],
    ['She waves. Dynamic angle. He smiles.', 'She waves. He smiles.'],
    ['She runs with motion blur and windblown hair.', 'She runs with windblown hair.'],
    ['He turns, with afterimages.', 'He turns.'],
  ])('清理自然语言从句 %s', (input, expected) => {
    expect(scrubVisualNl(input, [])).toBe(expected);
    expect(scrubVisualNl(expected, [])).toBe(expected);
  });
});

it('normalizes only positive scene camera entities, retaining group weight and props', () => {
  const source = '1.2::rain, CCTV_camera::, surveillance-camera, security camera view, -1::cctv, ui::';
  expect(scrubVisualTags(source, [], true)).toBe('1.2::rain, security camera view::, -1::cctv, ui::');
  expect(scrubVisualTags(source, [])).toBe(source);
  expect(scrubVisualTags('CCTV, 1.5::security camera view::', [], true)).toBe('1.5::security camera view::');
  const props = 'holding camera, broken security camera, security camera on wall';
  expect(scrubVisualTags(props, [], true)).toBe(props);
  expect(scrubVisualNl('A surveillance camera.', [])).toBe('A surveillance camera.');
});

it('prefers weighted camera members and preserves mounted hardware', () => {
  expect(scrubVisualTags('CCTV, 1.4::rain, surveillance camera::', [], true)).toBe('1.4::rain, security camera view::');
  expect(scrubVisualTags('CCTV, wall mounted', [], true)).toBe('CCTV, wall mounted');
});
