import { describe, expect, it } from 'vitest';
import { rewriteActorNames, type ActorNameBinding } from './actorNameRewriter';

const xu: ActorNameBinding = { id: 'C01', canonical: '许言雨', aliases: ['Alice Chen'], gender: 'girl', slot: -1 };
const lin: ActorNameBinding = { id: 'C02', canonical: '林清', aliases: ['Lynn'], gender: 'girl', slot: 1 };

describe('逐镜英文姓名重写', () => {
  it('处理常见拼音拼写、句首和所有格', () => {
    const input = "Xu Yanyu turns. Xu Yan Yu's sleeve brushes Xu-Yanyu. XuYanyu stops.";
    expect(rewriteActorNames(input, [xu, lin])).toEqual({
      text: "The girl on the left turns. The girl on the left's sleeve brushes the girl on the left. The girl on the left stops.", count: 4,
    });
  });

  it('优先最长英文别名并支持明确的成年男女主体', () => {
    const other = { ...lin, aliases: ['Alice', 'Michael Webb'], gender: 'boy', adult: true } as const;
    const input = 'Alice Chen waits with Michael Webb. Alice waves.';
    expect(rewriteActorNames(input, [{ ...xu, adult: true }, other]).text)
      .toBe('The woman waits with the man. The man waves.');
  });

  it('同性未知站位时使用稳定顺序，重复执行幂等，绑定只读', () => {
    const cast = Object.freeze([Object.freeze({ ...xu, slot: null }), Object.freeze({ ...lin, slot: null })]);
    const first = rewriteActorNames("Lynn draws near Lin Qing's friend, Xu Yanyu.", cast);
    expect(first.text).toBe("The other girl draws near the other girl's friend, one girl.");
    expect(rewriteActorNames(first.text, cast)).toEqual({ text: first.text, count: 0 });
    expect(cast.map(actor => actor.canonical)).toEqual(['许言雨', '林清']);
  });

  it('保留普通词、局部字符串、共享泛称、未绑定姓名与中文原文', () => {
    const aliases = ['He', 'She', 'Long', 'May', 'Sun', 'An', 'Fan', 'Song', 'Pan', 'Ren', 'Min', 'Can', 'older sister'];
    const input = 'He, She, Long, May, Sun, An, Fan, Song, Pan, Ren, Min, Can, the older sister and Wang Lin see SuperXuYanyu2.';
    expect(rewriteActorNames(input, [{ ...xu, aliases }])).toEqual({ text: input, count: 0 });
    const chinese = '许言雨转身。';
    expect(rewriteActorNames(chinese, [xu]).text).toBe(chinese);
  });

  it('拒绝在场同拼音与共享英文别名的歧义', () => {
    const other = { ...lin, canonical: '徐妍瑜', aliases: ['Alice Chen'] };
    const input = "Xu-Yanyu walks past Alice Chen's chair.";
    expect(rewriteActorNames(input, [xu, other])).toEqual({ text: input, count: 0 });
  });
});
