import { describe, expect, it } from 'vitest';
import { CharIdentityIndex } from '../state/charIdentity';
import type { STMessage } from '../st/context';
import { frame, person, seg } from './space4.testSupport';
import { bindFrameCharacters, type SceneLook } from './appearanceGuard';
import { collectEvidence } from './storyEvidence';
import { previewFloor } from './frameDecision';
import { mergeWardrobe, outfitText, parseOutfit } from './wardrobeLayers';
import {
  coldReference, formatWardrobeBlock, makeWardrobeFloorDelta, readWardrobeFloorDelta,
  wardrobeDelta, wardrobeHistory, withContinuity, type WardrobeHistory,
} from './wardrobe';

const message = (mes: string, delta?: unknown): STMessage => ({
  name: '助手', is_user: false, is_system: false, mes,
  extra: delta ? { bbiWardrobeState: delta } : {},
});
const historyOf = (...chat: STMessage[]) => wardrobeHistory(chat, chat.length, {}, []);
const saved = (outfit: string, text = '甲在等车。') =>
  message(text, makeWardrobeFloorDelta({ 甲: outfit }, 0));
function project(history: WardrobeHistory, text: string, tag: string, base = 'full body', name = '甲',
  summary?: string) {
  const segments = seg(text);
  const plan = { images: [frame(tag, base, '', name)], changes: [], wardrobe: summary ? { [name]: summary } : undefined };
  const view = previewFloor(collectEvidence({ segments }), plan, {
    wardrobe: { history, segments, profiles: [], swipe: 0 },
  });
  return { ...view, actor: view.images[0].characters[0], base: view.images[0].tag };
}

describe('v2.10 临时动作与持久衣着', () => {
  const moves = ['skirt lift', 'shirt lift', 'dress lift', 'hands lifting skirt',
    "one hand lifting another's skirt", 'lifting another skirt', 'pants down', 'trousers down',
    'shorts pulled down', 'pulled shirt', 'underwear pulled down', 'pulled aside', 'pulled up',
    'clothes lift', 'clothes pull', 'skirt_lift', 'shirt pulled-down'];
  it.each(moves)('只允许 %s 留在当前镜头', move => {
    const outfit = 'blue skirt, black boots';
    expect(parseOutfit(move, true)).toEqual({ layers: {}, conditions: {} });
    const old = saved(outfit + ', ' + move);
    expect(readWardrobeFloorDelta(old)?.entries.甲).toBe(outfit);
    const step = project(historyOf(old), '甲停下。', 'smile, ' + move, 'full body', '甲', outfit + ', ' + move);
    expect(step.actor.tag).toContain(move);
    expect(JSON.stringify(step.delta)).not.toContain(move);
    const later = historyOf(old, message('甲停下。', step.delta), message('茶会开始。'));
    expect(later.entries[0].outfit).toBe(outfit);
    expect(project(later, '甲喝茶。', 'smile').actor.tag).not.toContain(move);
  });
  it('旧结构中的附着状态和整身动作都不能复活，保留材质、开扣、湿润与污渍', () => {
    const state = parseOutfit('wet silk shirt, unbuttoned, stained skirt, button-down cardigan');
    state.layers.top!.tags.push('shirt lift');
    state.layers.top!.conditions.lifted = 'shirt lift';
    state.conditions.lowered = 'clothes pulled aside';
    const raw = { v: 1, swipe: 0, entries: { 甲: 'shirt lift' }, states: { 甲: state } };
    for (const data of [readWardrobeFloorDelta(message('甲出门。', raw)), wardrobeDelta(new Map([['甲', state]]), 0)]) {
      expect(JSON.stringify(data)).not.toMatch(/shirt lift|pulled aside/);
      expect(data?.states?.甲.layers.top?.conditions).toMatchObject({ wet: 'wet silk shirt', open: 'unbuttoned' });
      expect(data?.states?.甲.layers.bottom?.conditions.stain).toBe('stained skirt');
      expect(data?.states?.甲.layers.outer?.tags).toContain('button-down cardigan');
    }
  });
  it.each(['topless', 'shirtless', 'no shirt'])('整套新装使旧标记 %s 失效', old => {
    const dressed = mergeWardrobe(parseOutfit(old), parseOutfit('blue dress, cream cardigan'));
    expect(outfitText(dressed)).toBe('cream cardigan, blue dress');
    expect(JSON.stringify(dressed)).not.toContain(old);
    const replay = historyOf(saved(old), saved('blue dress, cream cardigan'));
    expect(replay.entries[0].outfit).toBe('cream cardigan, blue dress');
  });
});

describe('v2.10 时代切换', () => {
  const modern = 'school uniform, dark grey casual pants, sneakers, white frilled apron';
  it.each([
    ['[wuxia/山庄] 甲走进古代石室。', 'blue hanfu'],
    ['[fantasy/学院] 甲登上马车。', 'knight armor'],
    ['甲推门。', 'martial arts robes'],
    ['甲推门。', 'steel breastplate'],
    ['甲推门。', 'green tunic'],
  ])('清除现代残留，保留 %s %s', (text, outfit) => {
    const old = saved(modern, '甲在现代校园。');
    const result = project(historyOf(old), text, outfit + ', sneakers', 'full body', '甲', modern);
    for (const value of [result.actor.tag, result.delta?.entries.甲, historyOf(old, message(text, result.delta)).entries[0].outfit]) {
      expect(value).toContain(outfit);
      expect(value).not.toMatch(/school uniform|casual pants|sneakers|apron/);
    }
  });
  it('无图切换与反向切换也不从旧楼带回服饰', () => {
    const old = saved('red hanfu, embroidered boots', '甲来到江湖。');
    const text = '甲回到现代都市的校园。';
    expect(formatWardrobeBlock(historyOf(old), seg(text))).toBe('');
    expect(historyOf(old, message(text)).entries.filter(e => e.outfit)).toHaveLength(0);
    const next = project(historyOf(old), text, 'casual t-shirt, jeans');
    expect(next.actor.tag).toContain('casual t-shirt');
    expect(next.actor.tag).not.toMatch(/hanfu|boots/);
    expect(next.delta?.entries.甲).not.toMatch(/hanfu|boots/);
  });
  it('同一题材普通转场保持连续，旧照不改主线', () => {
    const h = historyOf(saved('medieval dress, brown boots', '魔法学院。'), message('旧照里甲在现代校园。'));
    expect(project(h, '甲走进马车。', 'smile').actor.tag).toContain('brown boots');
    expect(project(historyOf(saved(modern)), '甲走进教室。', 'smile').actor.tag).toContain('sneakers');
  });
});

function coldHistory(names: string[], firstText: string, change?: string) {
  const looks: SceneLook[] = names.map(name => ({
    name, hair: 'sky blue hair, long hair, parted bangs', eyes: 'green eyes', style: 'hair down',
  }));
  const delta = withContinuity(wardrobeDelta(new Map(), 0), collectEvidence({ segments: seg(firstText) }), firstText, 0);
  return historyOf(...Array.from({ length: 45 }, (_, i) =>
    i === 13 ? message(firstText, { ...delta, looks }) : message(i === 30 && change ? change : '风吹过。')));
}

describe('v2.10 首见索引与身份', () => {
  it.each([['露易丝·克莱因', '露易丝'], ['申雅娜', '雅娜'], ['李尤娜', '尤娜'], ['甘书允', '书允']])(
    'F13 到 F45 仅用 %s 的简称 %s', (name, short) => {
      const h = coldHistory([name], '旁人在回忆旧日的造型。' + name + '推门而入。');
      const ref = coldReference(h, short + '来了。');
      expect(ref).toContain(name + ' sky blue hair, long hair, parted bangs, green eyes');
      expect(ref).not.toContain('hair down');
      const actor = frame('smile', 'full body', '', short).characters;
      expect(bindFrameCharacters(actor, [person(name)])[0]?.name).toBe(name);
      const result = project(h, short + '回来了。', 'ash grey hair, swept bangs', 'full body', short);
      expect(result.actor.name).toBe(name);
      expect(result.actor.tag).toContain('sky blue hair');
      expect(result.actor.tag).not.toMatch(/ash grey|swept bangs/);
      expect(result.delta?.looks).toBeUndefined();
    });
  it.each([['露易丝·克莱因', '露易丝·温特', '露易丝'], ['申雅娜', '李雅娜', '雅娜'],
    ['露易丝·克莱因', '露易丝安', '露易丝']])('冲突 %s 和 %s 不得共用 %s', (a, b, short) => {
    const h = coldHistory([a, b], a + '遇到了' + b + '。');
    expect(new CharIdentityIndex([person(a), person(b)]).resolve(short).kind).toBe('ambiguous');
    expect(coldReference(h, short + '来了。')).toBe('');
    expect(project(h, short + '来了。', 'smile', 'full body', short).actor.tag).not.toContain('sky blue');
    expect(coldReference(h, a + '来了。')).toContain(a);
  });
  it('通称不回退，手动别名与推断简称相撞也必须拒绑', () => {
    for (const title of ['老师', '同学', '先生', '小姐', '阿姨', '管家'])
      expect(new CharIdentityIndex([person('林' + title)]).resolve(title).kind).toBe('unknown');
    expect(new CharIdentityIndex([person('申雅娜'), person('甲', ['雅娜'])]).resolve('雅娜').kind).toBe('ambiguous');
  });
  it('临时扮相和后续简称改发不能进入参考，整段预算不超过 640 字节', () => {
    expect(coldHistory(['申雅娜'], '申雅娜戴着假发。').cold).toBeUndefined();
    expect(coldHistory(['申雅娜'], '申雅娜来了。', '雅娜剪短了头发。').cold).toBeUndefined();
    const names = Array.from({ length: 15 }, (_, i) => '演员' + i);
    const ref = coldReference(coldHistory(names, names.join('、')), names.join('、'));
    expect(ref).toContain('sky blue hair');
    expect(new TextEncoder().encode(ref).length).toBeLessThanOrEqual(640);
  });
});

describe('v2.10 肩颈可见性', () => {
  it.each(['close-up', 'portrait'])('%s 可保留裸肩，不恢复全身衣着', shot => {
    const h = historyOf(saved('topless, blue pants'));
    const result = project(h, '甲微笑。', 'closed eyes', shot);
    expect(result.actor.tag).toContain('bare shoulders');
    expect(result.actor.tag).not.toMatch(/pants|shirt|necktie|topless/);
    expect(project(historyOf(), '甲微笑。', 'bare shoulders', shot).actor.tag).toBe('bare shoulders');
    expect(project(historyOf(), '甲微笑。', 'smile', shot).actor.tag).toBe('smile');
  });
  it.each(['hanfu', 'medieval dress', 'bodice vest', 'armor'])('可见时保留 %s 核心上装', outfit => {
    for (const shot of ['close-up', 'portrait', 'upper body']) {
      const h = historyOf(saved(outfit + ', boots'));
      expect(project(h, '甲微笑。', 'smile', shot).actor.tag).toContain(outfit);
      expect(project(historyOf(), '甲微笑。', outfit, shot).actor.tag).toContain(outfit);
    }
  });
  it.each(['eyes focus', 'hair focus'])('%s 禁止泄漏领口肩颈或历史衣着', shot => {
    for (const outfit of ['hanfu', 'medieval dress', 'armor', 'topless', 'bare shoulders']) {
      const h = historyOf(saved(outfit));
      expect(project(h, '甲微笑。', 'smile, ' + outfit + ', high collar', 'close-up, ' + shot).actor.tag).toBe('smile');
    }
  });
  it('同楼前帧全裸后，后续 close-up 延续 bare shoulders 且不回填前楼汉服', () => {
    const h = historyOf(saved('celadon silk cross-collar ruqun hanfu', '甲走在山路上。'));
    const segments = seg('甲靠在床榻上。', '甲微微闭眼。');
    const f1 = frame('nude, lying on bed', 'medium shot', '', '甲');
    const f2 = { ...frame('closed eyes, blush', 'close-up', '', '甲'), position: 'P2', sourceLine: 1 };
    const view = previewFloor(collectEvidence({ segments }), { images: [f1, f2], changes: [] }, {
      wardrobe: { history: h, segments, profiles: [], swipe: 0 },
    });
    expect(view.images[1].characters[0].tag).toContain('bare shoulders');
    expect(view.images[1].characters[0].tag).not.toContain('hanfu');
  });
  it('单字人名不触发全文子串误命中冷参考', () => {
    const h = coldHistory(['金'], '金站在原地。');
    expect(coldReference(h, '她拿起一枚金色发簪和黄金饰品。')).toBe('');
  });
});

describe('v2.10 时代环境净化', () => {
  const base = 'full body, leather car seat, distant city skyline, computer monitor, modern skyscraper';
  const tag = 'smile, office chair, white lab coat sleeve';
  it.each(['中世纪马车经过贵族庄园。', '甲走进魔法学院。', '甲走进古代石室。'])('%s 只清除现代误写', text => {
    const result = project(historyOf(), text, tag, base);
    expect(result.base).toContain('wooden carriage bench');
    expect(result.base).toMatch(/(?:medieval|ancient) town skyline/);
    expect(result.base).not.toMatch(/monitor|skyscraper|city skyline/);
    expect(result.actor.tag).toBe('smile, wooden chair, white linen sleeve');
  });
  it.each(['现代都市校园里。', '中世纪马车里，甲取出智能手机。', '甲在魔法学院研究现代武器。', '甲推门。'])(
    '%s 保护现代或不确定场景', text => {
      const result = project(historyOf(), text, tag, base);
      expect(result.base).toBe(base);
      expect(result.actor.tag).toBe(tag);
    });
});

import { candidateAt, planningEvidence } from './storyEvidence';
import { finalizeProjection, selectShots } from './frameDecision';
import { emptyWardrobe, removalOnly, staleWardrobe } from './wardrobeLayers';
import { invalidates, wardrobeScene } from './wardrobeScene';
import { WARDROBE_META_OVERRIDE_KEY } from './wardrobe';

const look = (name: string, hair = 'long black hair, side ponytail'): SceneLook =>
  ({ name, hair, eyes: 'brown eyes', style: 'one side up, blunt bangs' });

function recent(looks: SceneLook[], text: string) {
  const delta = withContinuity(wardrobeDelta(new Map(), 0), collectEvidence({ segments: seg(text) }), text, 0);
  return message(text, { ...delta, looks });
}

describe('v2.10 规划热窗', () => {
  it('近八楼未建档外貌以简称命中，冷热同名只取热窗稳定轴，读取不写回', () => {
    const names = ['申雅娜', '露易丝·克莱因'];
    const h = historyOf(recent(names.map(n => look(n)), names.join('和') + '出现。'));
    expect(h.cold).toBeUndefined();
    h.cold = [look(names[0], 'silver hair'), look('李尤娜', 'red hair')];
    const snapshot = structuredClone(h);
    const text = '雅娜与露易丝见到了尤娜。';
    const block = coldReference(h, text);
    expect(block).toContain('申雅娜 black hair, long hair, blunt bangs, brown eyes');
    expect(block).toContain('露易丝·克莱因 black hair');
    expect(block.indexOf('李尤娜')).toBeGreaterThan(block.indexOf('露易丝'));
    expect(block.match(/申雅娜/g)).toHaveLength(1);
    expect(block).not.toMatch(/ponytail|one side up|silver hair/);
    expect(coldReference(h, text)).toBe(block);
    expect(h).toEqual(snapshot);
  });
  it('正式名、手动别名、已终止、未提及和冲突简称均不输出', () => {
    const first = recent([look('申雅娜'), look('小雨'), look('李尤娜')], '申雅娜和小雨见到李尤娜。');
    const profiles = [person('申雅娜'), person('林雨', ['小雨'])];
    const snapshot = structuredClone(profiles);
    const h = wardrobeHistory([first], 1, {}, profiles);
    expect(coldReference(h, '雅娜遇到小雨。')).toBe('');
    expect(profiles).toEqual(snapshot);
    h.looks = [...h.looks!, { ...look('林冰'), end: true }, look('赵尤娜')];
    h.cold = [look('林冰')];
    expect(coldReference(h, '林冰与尤娜回来了。')).toBe('');
    expect(coldReference(h, '李尤娜回来了。')).toContain('李尤娜');
  });
  it.each(['染成红发', '戴着假发', '换上临时扮相', '剪短头发', '瞳色变成蓝色'])('有反证时跳过 %s', change => {
    const h = historyOf(recent([look('申雅娜')], '申雅娜来了。'));
    expect(coldReference(h, '雅娜' + change + '。')).toBe('');
    expect(coldReference(h, '路人' + change + '。雅娜来了。')).toContain('black hair');
  });
  it('临时造型来源不进入参考，冷热共用行及块字节预算', () => {
    expect(coldReference(historyOf(recent([look('小雨')], '小雨戴着假发。')), '小雨到了。')).toBe('');
    const cold = Array.from({ length: 20 }, (_, i) => look('演员' + i));
    const h = { ...historyOf(), looks: [look('申雅娜')], cold };
    const block = coldReference(h, '申雅娜、' + cold.map(c => c.name).join('、'));
    expect(block.split('\n')[2]).toContain('申雅娜');
    expect(block).toContain('演员0');
    expect(new TextEncoder().encode(block.split('\n').slice(2).join('\n')).length).toBeLessThanOrEqual(540);
    expect(new TextEncoder().encode(block).length).toBeLessThanOrEqual(640);
  });
});

function recolor(f: ReturnType<typeof frame>, profiles = [person()]) {
  const segments = seg('甲与乙交谈。');
  const plan = { images: [f], changes: [] };
  const before = structuredClone(plan);
  const result = previewFloor(collectEvidence({ segments, profiles }), plan, { profiles });
  expect(plan).toEqual(before);
  return result.images[0];
}

describe('v2.10 外貌与自然语言同步', () => {
  it.each([
    ['blonde', 'a blonde girl with blue eyes', 'a black-haired girl with brown eyes'],
    ['blonde', 'A blonde-haired woman has blue eyes.', 'A black-haired woman has brown eyes.'],
    ['light brown', 'a light brown-haired girl with blue eyes', 'a black-haired girl with brown eyes'],
    ['red', 'long red hair, blue eyes, blue dress', 'long black hair, brown eyes, blue dress'],
  ])('同步两处 NL，保留无关颜色和原始计划 %s %s', (hair, nl, expected) => {
    const f = frame('long ' + hair + ' hair, blue eyes', 'portrait', nl);
    f.characters[0].nl = nl;
    const out = recolor(f);
    expect(out.nl).toBe(expected);
    expect(out.characters[0].nl).toBe(expected);
    expect(out.characters[0].tag).toContain('brown eyes');
  });
  it('冷参考投影也同步且不刷新 looks', () => {
    const history = coldHistory(['申雅娜'], '申雅娜进门。');
    const segments = seg('雅娜回来了。');
    const f = frame('blonde hair, blue eyes', 'portrait', 'a blonde girl with blue eyes', '雅娜');
    f.characters[0].nl = 'with blue eyes';
    const out = previewFloor(collectEvidence({ segments }), { images: [f], changes: [] }, {
      wardrobe: { history, segments, profiles: [], swipe: 0 },
    });
    expect(out.images[0].nl).toBe('a sky blue-haired girl with green eyes');
    expect(out.images[0].characters[0].nl).toBe('with green eyes');
    expect(out.delta?.looks).toBeUndefined();
  });
  const pair = (second = 'black hair, blue eyes') => {
    const f = frame('blonde hair, blue eyes', '2girls, medium shot',
      'A blonde girl with blue eyes meets a black-haired woman with blue eyes.');
    f.characters[0].nl = 'blonde hair, blue eyes';
    f.characters.push({ name: '乙', tag: second, nl: 'black-haired woman with blue eyes' });
    return f;
  };
  const second = person('乙');
  second.fields.hair = 'blonde hair';
  second.fields.eyes = 'green eyes';
  it('双人互换只映射一次，共享瞳色仅随同一短语改写', () => {
    const out = recolor(pair(), [person(), second]);
    expect(out.nl).toBe('A black-haired girl with brown eyes meets a blonde-haired woman with green eyes.');
    expect(out.characters[0].nl).toBe('black hair, blue eyes');
    expect(out.characters[1].nl).toBe('blonde-haired woman with green eyes');
  });
  it('唯一瞳色须有明确归属，同色未绑定旁人也计入原帧', () => {
    const f = pair('red hair, green eyes');
    f.nl = '甲 has blue eyes. She has blue eyes.';
    expect(recolor(f).nl).toBe('甲 has brown eyes. She has blue eyes.');
    expect(recolor(f).characters[0].nl).toBe('black hair, brown eyes');
    const shared = pair('blonde hair, green eyes');
    expect(recolor(shared).nl).toBe(shared.nl);
    expect(recolor(shared).characters[0].nl).toBe(shared.characters[0].nl);
  });
  it.each([
    ['blonde hair, blue eyes', 'She does not have blonde hair or blue eyes.'],
    ['blonde hair, blue eyes', 'Another woman has blonde hair.'],
    ['blonde hair, blue eyes, heterochromia', 'blonde girl with blue eyes'],
    ['blonde hair, blue eyes, green eyes', 'blonde girl with blue eyes'],
    ['brown hair', 'light brown-haired woman'],
    ['black hair, brown eyes', 'blonde hair, blue eyes'],
    ['smile', 'blonde hair, blue eyes'],
    ['blonde hair', 'blonde coat, blue eyes'],
  ])('否定、歧义、无明确替换或非目标短语保持原文 %s %s', (tag, nl) => {
    const f = frame(tag, 'portrait', nl);
    f.characters[0].nl = nl;
    const out = recolor(f);
    finalizeProjection(out);
    expect(out.nl).toBe(nl);
    expect(out.characters[0].nl).toBe(nl);
  });
});

describe('v2.10 公共场合与缺衣残留', () => {
  it('只认有内容的缺衣或状态，实体衣物、空账、空清除与纯失效都不算', () => {
    for (const tag of ['no shoes', 'no shirt', 'sweat', 'wet hair', 'dirty', 'messy clothes', 'saliva'])
      expect(removalOnly(parseOutfit(tag, true)), tag).toBe(true);
    for (const tag of ['red dress', 'green jacket', 'blue shirt', 'brown pants'])
      expect(removalOnly(parseOutfit(tag + ', no shoes, sweat')), tag).toBe(false);
    const empty = emptyWardrobe();
    expect(removalOnly(empty)).toBe(false);
    empty.layers.top = { state: 'cleared', tags: [], conditions: {} };
    empty.conditions.wet = null;
    expect(removalOnly(empty)).toBe(false);
    expect(removalOnly(staleWardrobe())).toBe(false);
    expect(removalOnly(parseOutfit('boots, hat'))).toBe(false);
  });
  it.each(['走进茶室', '参加茶会', '来到茶沙龙', '步入大厅', '会客厅里', '走进餐厅', '抵达宴会厅'])(
    '%s 隐去残留，结构旧档和无图楼都写失效屏障', scene => {
      const text = '甲' + (scene.includes('里') ? '在' : '') + scene + '。';
      const prior = saved('no shoes, sweat');
      expect(formatWardrobeBlock(historyOf(prior), seg(text), true)).toBe('');
      for (const delta of [undefined, wardrobeDelta(new Map(), 0)]) {
        const entry = historyOf(prior, message(text, delta)).entries[0];
        expect(entry.outfit).toBe('');
        expect(entry.state).toEqual(staleWardrobe());
      }
    });
  it('旧图不能回填已失效各层，本楼新礼服能正常投影和落盘', () => {
    const oldImage = message('甲出场。<bbi_image>full body<characters>[{"name":"甲","tag":"girl, red shirt, black boots"}]</characters><size>portrait</size></bbi_image>');
    expect(historyOf(oldImage).entries[0].outfit).toContain('red shirt');
    const old = saved('no shirt, no shoes, sweat');
    const text = '甲步入宴会厅。';
    const replayed = historyOf(oldImage, old, message(text));
    expect(replayed.entries[0].state).toEqual(staleWardrobe());
    const view = project(historyOf(old), text, 'green evening dress, smile', 'full body', '甲', 'green evening dress');
    expect(view.actor.tag).toContain('green evening dress');
    expect(view.actor.tag).not.toMatch(/no shirt|no shoes|sweat/);
    expect(view.delta?.entries.甲).toBe('green evening dress');
    expect(historyOf(old, message(text, view.delta)).entries[0].outfit).toBe('green evening dress');
  });
  it.each(['甲仍穿原来的衣服走进大厅。', '甲没换衣服，走进茶室。', '甲回到房间。', '甲准备走进大厅。',
    '梦中甲走进大厅。', '旧照里甲在茶室里。', '“甲走进大厅。”'])('%s 不销毁主线', text => {
    const old = saved('no shoes, sweat');
    const p = wardrobeScene(seg(text)).points[0];
    expect(invalidates(p, parseOutfit('no shoes, sweat'))).toBe(false);
    expect(historyOf(old, message(text)).entries[0].outfit).toContain('no shoes');
    if (!p.away) expect(formatWardrobeBlock(historyOf(old), seg(text))).toContain('sweat');
  });
  it('同场保留完整穿搭与手动基线，手动上衣不为自动状态提供豁免', () => {
    const old = saved('no shoes, sweat');
    const meta = { [WARDROBE_META_OVERRIDE_KEY]: { 甲: 'blue shirt' } };
    const h = wardrobeHistory([old], 1, meta, []);
    const block = formatWardrobeBlock(h, seg('茶会开始。'));
    expect(block).toContain('甲（手动设定）：blue shirt');
    expect(block).not.toMatch(/no shoes|sweat/);
    expect(formatWardrobeBlock(h, seg('甲在家里。'))).toContain('sweat');
    expect(formatWardrobeBlock(historyOf(saved('green dress, no shoes')), seg('茶会开始。'))).toContain('green dress');
  });
});

describe('v2.10 本拍动作锚点与软降权', () => {
  it('按真实 P 编号取原文动作，不混入引语、意图、否定和歧义', () => {
    const evidence = planningEvidence(seg('风吹过。', '“甲拉住乙！”甲准备举手，却没有伸手。', '甲突然拉住乙，雨还在下。',
      '她可能接过书。', '乙接过书。', '甲没挥手。', '她拉住他。', '甲似乎要握手。', '甲朝乙挥手。'));
    expect(evidence).toBe('P3 甲突然拉住乙，\nP5 乙接过书。\nP9 甲朝乙挥手。\n');
  });
  it('640B 内仅保留完整的动作分句', () => {
    const lines = seg(...Array.from({ length: 80 }, (_, i) => '演员' + i + '接过一本图册。'));
    const result = planningEvidence(lines);
    expect(result).toContain('P1 ');
    expect(new TextEncoder().encode(result).length).toBeLessThanOrEqual(640);
    for (const row of result.trim().split('\n')) expect(row).toMatch(/^P\d+ 演员\d+接过一本图册。$/);
  });
  it.each([
    ['甲坐下。', '甲站起身。', 'sitting', 'standing'],
    ['甲闭上眼睛。', '甲睁开眼睛。', 'closed eyes', 'open eyes'],
    ['甲伸出右手。', '甲收回右手。', 'outstretched hand', 'withdrawing hand'],
    ['甲举手。', '甲放下手。', 'hand raised', 'lowering hand'],
    ['甲跑近。', '甲停下脚步。', 'running toward her', 'standing still'],
  ])('仅净化与 %s 互斥的相邻动作，%s 仍可出图', (prior, now, old, current) => {
    const segments = seg(prior, now);
    const tape = collectEvidence({ segments, actors: ['甲'] });
    const bad = frame('woman, smile, ' + old + ', ' + current, 'portrait', '', '甲', 2);
    const good = frame('woman, smile, ' + current, 'portrait', '', '甲', 2);
    const candidate = candidateAt(tape, bad);
    expect(candidate.blocked).toBe(false);
    expect(candidate.image.characters[0].tag).toBe(good.characters[0].tag);
    expect(bad.characters[0].tag).toContain(old);
    expect(selectShots([bad, good], segments, 1)).toEqual([good]);
    expect(selectShots([bad], segments, 1)).toEqual([bad]);
  });
  it('下一段独有反向动作只影响候选副本，不新增拦截', () => {
    const f = frame('sitting, standing', 'portrait', 'She is standing.');
    const result = candidateAt(collectEvidence({ segments: seg('甲坐下。', '甲起身。') }), f);
    expect(result.blocked).toBe(false);
    expect(result.image.characters[0].tag).toBe('sitting');
    expect(result.image.nl).toBe('');
  });
  it.each([['甲坐下。', '甲仍保持坐姿，甲站起身。'], ['乙坐下。', '甲起身。'], ['甲坐下。', '次日甲起身。'],
    ['“甲坐下。”', '甲起身。'], ['甲没有坐下。', '甲起身。'], ['梦中甲坐下。', '甲起身。']])(
    '承接、换人、跨日、非事实或非现实不罚 %s %s', (a, b) => {
      const segments = seg(a, b);
      const f = frame('woman, sitting, standing, holding book', 'portrait', '', '甲', 2);
      const result = candidateAt(collectEvidence({ segments }), f);
      expect(result.blocked).toBe(false);
      expect(result.image).toEqual(f);
      expect(selectShots([f, frame('woman, standing', 'portrait', '', '甲', 2)], segments, 1)).toEqual([f]);
    });
  it('持续状态和相容动作不会被错删', () => {
    const f = frame('waving, holding book, running toward town', 'portrait', '', '甲', 2);
    const result = candidateAt(collectEvidence({ segments: seg('甲拿着书挥手。', '甲跑向小镇。') }), f);
    expect(result.blocked).toBe(false);
    expect(result.image).toEqual(f);
  });
});
