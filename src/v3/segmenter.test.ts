import { describe, expect, it } from 'vitest';
import { prepareTargetText } from '@/autoTag/clean';
import { buildV3SegmentedStory, resolveAnchor } from './segmenter';

describe('V3 句级锚点', () => {
  const story = buildV3SegmentedStory([
    { id: 'P12', text: '“到了！？”（「真的？」） Next. Yes! What? 尾句', sourceLine: 21 },
    { id: 'P16', text: '价格 3.14。', sourceLine: 27 },
  ]);
  it('标点簇与连用的右引号、括号不产生空句，单句段也编号', () => {
    expect(story.formattedText).toBe([
      '[P12.1] “到了！？”', '[P12.2] （「真的？」）', '[P12.3] Next.', '[P12.4] Yes!',
      '[P12.5] What?', '[P12.6] 尾句', '[P16.1] 价格 3.14。',
    ].join('\n'));
    expect(story.anchorMap.get('P12.4')).toEqual(story.anchorMap.get('P12'));
    expect(story.anchorMap.size).toBe(9);
  });
  it.each(['P12', 'P12.2', '[P12.999]', '【 p12.1 】', 'P13.2', 'P14', '???', undefined])('按段落回退 %s', pos => {
    expect(resolveAnchor(pos, story)).toEqual({ paragraphId: 'P12', sourceLine: 21 });
  });
  it('越界优先靠近有效段，空输入也不抛异常', () => {
    expect(resolveAnchor('P100.1', story)).toEqual({ paragraphId: 'P16', sourceLine: 27 });
    expect(resolveAnchor('', buildV3SegmentedStory([]))).toEqual({ paragraphId: 'P1', sourceLine: 0 });
  });
  it('清洗后相同文本仍能回查各自物理行', () => {
    const { segments } = prepareTargetText('一样。\n\n<skip>隐藏</skip>\n一样。', ['skip']);
    expect(resolveAnchor('[P2.1]', buildV3SegmentedStory(segments))).toEqual({ paragraphId: 'P2', sourceLine: 3 });
  });
});
