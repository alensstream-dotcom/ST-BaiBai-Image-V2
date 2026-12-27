import { expect, it } from 'vitest';
import type { ImageInsertion } from './protocol';
import { shotIssue, selectShots } from './frameDecision';
import { lintAndFixFrame } from './protocol';

const frame = (tag = '1girl, medium shot', actors = ['girl'], p = 1, nl = ''): ImageInsertion => ({
  position: 'P' + p,
  sourceLine: p - 1,
  tag,
  nl,
  negative: '',
  size: 'portrait',
  characters: actors.map((tag, i) => ({ name: ['甲方', '乙方', '丙方'][i], tag, nl: '' })),
});
const seg = (...xs: string[]) => xs.map((text, i) => ({ id: 'P' + (i + 1), sourceLine: i, text }));
const man = frame('1boy', ['boy']);
const image = frame();
it('S4B-M1-01 F02 全楼只有男人，min=4', () =>
  expect(selectShots(Array(4).fill(man), seg('男人们堵在门口。'), 4)).toEqual([]));
it('S4B-M1-02 纯夜景、no humans、空角色块', () => {
  expect(shotIssue(frame('night, no humans', []), '空街')).toBe('SCENERY');
  expect(shotIssue(frame('1girl, night, landscape', []), '夜幕下的空街')).toBe('UNBOUND');
  expect(shotIssue(frame('1girl', ['girl, looking at boy']), '她看着门外。')).toBeUndefined();
});
it('S4B-M1-03 女名只在电话声中，镜头为男方', () =>
  expect(shotIssue(frame('1boy, 1girl', ['boy', 'girl']), '男人提到乙方。')).toBe('REMOTE_ONLY'));
it('S4B-M1-04 F19 镜头切向另一端的通话女性', () =>
  expect(
    shotIssue(frame('1girl', ['girl, holding phone']), '镜头切到电话那头，甲方拿着手机。'),
  ).toBeUndefined());
it('S4B-M1-05 手机照片中有女，持机者是唯一现场男性', () =>
  expect(shotIssue(frame('1boy, 1girl', ['boy', 'girl, in photo']), '男人看照片里的她。')).toBe(
    'REMOTE_ONLY',
  ));
it('S4B-M1-06 F23-04 两个 boy，修订提议改性别', () =>
  expect(shotIssue(frame('2boys', ['boy', 'boy, skirt']), '甲乙对话')).toBe('MALE_ONLY'));
it('S4B-M1-07 女性背影为主要动作，脸不可见', () =>
  expect(shotIssue(frame('1girl, from behind', ['girl, closed eyes']), '她转身。')).toBeUndefined());
it('S4B-M1-08 女性手是关键交接主体且明确可证', () =>
  expect(shotIssue(frame('1girl, hands only', ['girl, handing a letter']), '她递信。')).toBeUndefined());
it('S4B-M1-09 女性视点只见全身男方', () =>
  expect(shotIssue(frame('1boy, pov', ['boy, standing']), '她望向他。')).toBe('MALE_ONLY'));
it('S4B-M1-10 男方局部手加女主相机', () =>
  expect(
    shotIssue(
      frame('1girl, pov', ['girl, holding camera', 'boy, pov hands, head out of frame']),
      '她拿相机。',
    ),
  ).toBeUndefined());
it('S4B-M1-11 画外观察者看两女一男，女方前景', () => {
  const f = frame('2girls, 1boy, pov', ['girl, foreground', 'girl', 'boy']);
  expect(lintAndFixFrame(f.tag, 'First-person view of three people.', f.characters, f.size).tag).toContain(
    'pov',
  );
});
it('S4B-M1-12 同一男观察者本人全身入画参与互动', () => {
  const f = frame('1girl, 1boy, pov', ['girl, looking at another', 'boy, looking at another']);
  f.characters[1].name = 'viewer';
  expect(lintAndFixFrame(f.tag, '', f.characters, f.size).tag).not.toContain('pov');
});
it('S4B-M1-13 F04 两男 foreground 女 background', () => {
  const a = frame('1girl, 2boys', ['girl, standing in background', 'boy, foreground', 'boy']);
  expect(shotIssue(a, '拉架')).toBe('DOMINATED');
  expect(selectShots([a, image], seg('甲方受惊'), 1)).toEqual([image]);
});
it('S4B-M1-14 F14 七人合演，候选 solo + crowd', () => {
  expect(shotIssue(frame('1girl, solo, crowd'), '七个女孩在台上唱歌')).toBe('GROUP_MISSING');
  expect(shotIssue(frame('1girl, other girls, bandmates'), '七个女孩在台上唱歌')).toBeUndefined();
});
it('S4B-M1-15 合法高潮与重复过渡竞争一槽', () => {
  const c = frame('1girl', ['girl'], 2);
  expect(selectShots([image, image, c], seg('她发呆。', '她突然救下甲方。'), 1)).toEqual([c]);
});
it('S4B-M1-16 全部替补失败，已存在旧图', () => {
  const s = seg('他独自坐着。');
  expect(selectShots([man], s, 1)).toEqual([]);
  expect(s[0].text).toBe('他独自坐着。');
});
it('S4B-M1-17 核验后女主变背景', () => {
  const a = frame('1girl, 1boy', ['girl', 'boy']);
  expect(shotIssue(a, '对话')).toBeUndefined();
  a.characters[0].tag += ', background';
  expect(shotIssue(a, '对话')).toBe('DOMINATED');
});
it('真实在场女主一边互动一边接电话或谈起旧照不被误杀为 REMOTE_ONLY', () => {
  const a = frame('1girl, 1boy, pov', ['girl, kneeling, holding smartphone to ear', 'boy, head out of frame']);
  expect(shotIssue(a, '甲方一边吮吸着，一边接起了电话。')).toBeUndefined();
  const b = frame('1girl, pov', ['girl, blushing, leaning back']);
  expect(shotIssue(b, '她脸红着靠在床头，轻声提起那张旧照。')).toBeUndefined();
});
