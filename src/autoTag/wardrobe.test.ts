import { describe, expect, it, vi } from 'vitest';
import {
  BBI_WARDROBE_EXTRA_KEY,
  WARDROBE_META_OVERRIDE_KEY,
  buildRecentWardrobeBlock,
  extractRecentWardrobes,
  makeWardrobeFloorDelta,
  readWardrobeFloorDelta, wardrobeDelta, wardrobeHistory,
  currentChatWardrobeEntries, layerOrigin, readInheritedLayers,
  setManualWardrobeOverride, removeManualWardrobeOverride,
  wardrobeStateBeforeFloor,
} from '@/autoTag/wardrobe';
import type { STMessage } from '@/st/context';
import { emptyCharFields, hydrateCharTags, type CharTagEntry } from '@/state/charTags';
import { mergeWardrobe, parseOutfit, outfitText } from './wardrobeLayers';
import { reconcileWardrobe } from './wardrobePlan';
import { parseImagePlan } from './protocol';
import { prepareTargetText } from './clean';

function aiMsg(mes: string, extra?: Record<string, unknown>, swipe_id = 0): STMessage {
  return { name: 'Char', is_user: false, is_system: false, mes, extra, swipe_id };
}

function userMsg(mes: string): STMessage {
  return { name: 'User', is_user: true, is_system: false, mes };
}

function imgTag(base: string, characters: Array<{ name: string; tag: string; nl?: string }>): string {
  return `<bbi_image>${base}<characters>${JSON.stringify(characters)}</characters><size>portrait</size></bbi_image>`;
}

describe('per-floor wardrobe state store & legacy fallback', () => {
  it('persists and replays floor-end wardrobe across imageless floors and respects swipe_id', () => {
    const floor1Extra = {
      [BBI_WARDROBE_EXTRA_KEY]: makeWardrobeFloorDelta(
        {
          陈都灵: 'white collared short-sleeve shirt, dark necktie, dark pleated skirt, black pantyhose, brown loafers',
          陆辰东: 'short black hair, forehead scar; dark jacket, dark t-shirt, dark pants',
        },
        0,
      ),
    };
    // Imageless floor 3: she removed shoes and changed into silk pajamas!
    const floor3Extra = {
      [BBI_WARDROBE_EXTRA_KEY]: makeWardrobeFloorDelta(
        {
          陈都灵: 'pale pink satin pajama shirt, matching pajama pants, barefoot [sleep/home]',
        },
        0,
      ),
    };
    // Floor 5 has a stale delta from swipe 1 while active swipe is 0 -> must be ignored!
    const floor5WrongSwipe = {
      [BBI_WARDROBE_EXTRA_KEY]: makeWardrobeFloorDelta(
        {
          陈都灵: 'red evening gown',
        },
        1,
      ),
    };

    const chat: STMessage[] = [
      userMsg('开场'),
      aiMsg('第1楼', floor1Extra, 0),
      userMsg('继续'),
      aiMsg('第3楼无图换睡衣', floor3Extra, 0),
      userMsg('继续'),
      aiMsg('第5楼滑楼', floor5WrongSwipe, 0),
      userMsg('次日'),
      aiMsg('第7楼目标'),
    ];

    const entries = wardrobeStateBeforeFloor(chat, 7);
    const byName = Object.fromEntries(entries.map(e => [e.name, e]));
    expect(byName['陈都灵']?.outfit).toBe('pale pink satin pajama shirt, matching pajama pants, barefoot [sleep/home]');
    expect(byName['陈都灵']?.floor).toBe(3);
    expect(byName['陈都灵']?.source).toBe('floor');
    expect(byName['陆辰东']?.outfit).toContain('forehead scar');
    expect(byName['陆辰东']?.floor).toBe(1);

    const block = buildRecentWardrobeBlock(chat, 7);
    expect(block).toContain('【角色当前衣着与状态库】');
    expect(block).toContain('跨日或明显换场不兼容');
    expect(block).toContain('陈都灵（第3楼楼末）：pale pink satin pajama shirt');
    expect(block).toContain('陆辰东（第1楼楼末）：short black hair, forehead scar');
  });

  it('manual chatMetadata override supersedes floor state without modifying messages', () => {
    const chat: STMessage[] = [
      aiMsg('第0楼', {
        [BBI_WARDROBE_EXTRA_KEY]: makeWardrobeFloorDelta({ 林雪: 'white bathrobe, barefoot' }, 0),
      }),
      aiMsg('目标楼'),
    ];
    const meta = {
      [WARDROBE_META_OVERRIDE_KEY]: {
        林雪: 'charcoal cropped blazer, ivory silk blouse, black pencil skirt, black pumps',
      },
    };
    const entries = wardrobeStateBeforeFloor(chat, 1, meta);
    expect(entries[0].source).toBe('manual');
    expect(entries[0].outfit).toContain('charcoal cropped blazer');
  });

  it('falls back to extracting recent <bbi_image> layers for legacy chats without floor deltas', () => {
    const chat: STMessage[] = [
      userMsg('开场'),
      aiMsg(
        `走廊里。\n${imgTag('1girl, full body, hallway', [
          {
            name: '陈都灵',
            tag: 'girl, black hair, long hair, wavy hair, black eyes, white collared short-sleeve shirt, dark pleated skirt, black pantyhose, brown loafers, standing',
          },
        ])}`,
      ),
      userMsg('继续'),
      aiMsg(
        `近景。\n${imgTag('1girl, pov, upper body, classroom', [
          {
            name: '陈都灵',
            tag: 'girl, black hair, long hair, wavy hair, closed eyes, smile, white collared short-sleeve shirt, dark necktie',
          },
        ])}`,
      ),
      aiMsg('目标楼层'),
    ];

    const snaps = extractRecentWardrobes(chat, 4);
    expect(snaps).toHaveLength(1);
    const block = buildRecentWardrobeBlock(chat, 4);
    expect(block).toContain('陈都灵（第3楼旧图延续）');
    expect(block).toContain('white collared short-sleeve shirt');
    expect(block).toContain('[第1楼未拍到部位延续] dark pleated skirt, black pantyhose, brown loafers');
    expect(block).not.toContain('black hair');
  });
});

const person: CharTagEntry = {
  name: '林雪', aliases: ['阿雪', 'Snow'], fields: emptyCharFields(),
  raw: '', nl: '', source: 'manual', desc: '', history: [],
};
const outfit = 'grey coat, white blouse, blue skirt, black tights, brown loafers, white underwear, green scarf';
const saved = (value: string, text = '走廊里。', name = '林雪') =>
  aiMsg(text, { [BBI_WARDROBE_EXTRA_KEY]: { v: 1, swipe: 0, entries: { [name]: value } } });
const latest = (chat: STMessage[]) => wardrobeStateBeforeFloor(chat, chat.length, null, [person])[0];
const legacy = (tag: string, text = '她站在门前。') => aiMsg(text + '\n' + imgTag('full body', [{ name: '阿雪', tag }]));

describe('sparse ledger replay', () => {
  it('shows the last contributing floor for every layer, including mixed fallback and stale barriers', () => {
    const chat = [legacy('brown shoes, tear trails'), saved('white blouse, blue skirt, wet hair'), saved('wet black blouse')];
    const entry = latest(chat);
    expect(entry.conditionOrigins).toMatchObject({
      wet: { source: 'floor', floor: 1 }, tearTrail: { source: 'image-fallback', floor: 0 },
    });
    expect(layerOrigin(entry, 'footwear')).toEqual({ source: 'image-fallback', floor: 0 });
    expect(layerOrigin(entry, 'bottom')).toEqual({ source: 'floor', floor: 1 });
    expect(layerOrigin(entry, 'top')).toEqual({ source: 'floor', floor: 2 });
    const stale = latest([...chat, aiMsg('次日清晨，她走出门。')]);
    expect(stale.state.layers.bottom?.state).toBe('stale');
    expect(layerOrigin(stale, 'bottom')).toEqual({ source: 'floor', floor: 3 });
  });
  it('restores only one manual layer, follows swipe and cleared barriers and releases the final override', () => {
    const ctx = {
      chat: [saved('green skirt, white shoes'), saved('no shoes')],
      chatMetadata: { baibai_image_char_tags: { version: 3, entries: [{ ...person, raw: 'black hair' }] } },
      saveMetadataDebounced: vi.fn(),
    };
    vi.stubGlobal('window', { SillyTavern: { getContext: () => ctx } });
    try {
      hydrateCharTags();
      const entry = () => currentChatWardrobeEntries()[0];
      expect(setManualWardrobeOverride('阿雪', 'wet red blouse, blue boots')).toBe(true);
      expect(removeManualWardrobeOverride('ＳＮＯＷ', 'footwear')).toBe(true);
      expect(entry().state.layers.footwear?.state).toBe('cleared');
      expect(layerOrigin(entry(), 'footwear')).toEqual({ source: 'floor', floor: 1 });
      expect(layerOrigin(entry(), 'top').source).toBe('manual');
      expect(entry().state.layers.bottom).toBeUndefined();
      expect(removeManualWardrobeOverride('阿雪', 'footwear')).toBe(false);
      ctx.chat[1].swipe_id = 1;
      expect(entry().outfit).toBe('wet red blouse, white shoes');
      ctx.chat.push(aiMsg('次日清晨，她走到门外。'));
      const nextDay = buildRecentWardrobeBlock(ctx.chat, 2, ctx.chatMetadata, [person]);
      expect(nextDay).toContain('wet red blouse');
      expect(nextDay).not.toContain('white shoes');
      expect(entry().state.layers.footwear?.state).toBe('stale');
      ctx.chat.pop();
      expect(removeManualWardrobeOverride('阿雪', 'top')).toBe(true);
      expect(entry().outfit).toBe('green skirt, white shoes');
      expect(readInheritedLayers(ctx.chatMetadata)).toEqual({});
      expect(ctx.saveMetadataDebounced).toHaveBeenCalledTimes(3);
      setManualWardrobeOverride('林雪', 'white shirt, blue heels');
      removeManualWardrobeOverride('林雪', 'top');
      setManualWardrobeOverride('林雪', 'red shirt');
      expect(entry().outfit).toBe('red shirt');
      expect(readInheritedLayers(ctx.chatMetadata)).toEqual({});
      expect(removeManualWardrobeOverride('林雪')).toBe(true);
      expect(entry().source).toBe('floor');
    } finally {
      vi.unstubAllGlobals();
      hydrateCharTags();
    }
  });
  it('keeps missing layers through close-ups, no-image floors and exact alias changes', () => {
    const chat = [saved(outfit), saved('white blouse', '只看见上身。', '阿雪'), aiMsg('她点头。'),
      saved('sweat, tear trails', '近景。', 'ＳＮＯＷ')];
    const entries = wardrobeStateBeforeFloor(chat, chat.length, null, [person]);
    expect(entries).toHaveLength(1);
    expect(entries[0].name).toBe('林雪');
    for (const item of outfit.split(', ')) expect(entries[0].outfit).toContain(item);
    expect(entries[0].state.layers.innerwear?.tags).toEqual(['white underwear']);
    expect(entries[0].state.conditions).toEqual({ sweat: 'sweat', tearTrail: 'tear trails' });
  });
  it('does not match suffixes or assign shared aliases to anyone', () => {
    const list = wardrobeStateBeforeFloor([saved(outfit), saved('blue dress', '', '阿雪'), saved('red dress', '', '雪')],
      3, null, [person, { ...person, name: '许雪' }]);
    expect(list.map(e => e.name)).toEqual(['雪', '林雪']);
    expect(list[1].outfit).not.toContain('blue dress');
  });
  it('keeps manual aliases authoritative and immutable', () => {
    const chat = [saved(outfit)];
    const meta = { [WARDROBE_META_OVERRIDE_KEY]: { 阿雪: 'green dress, no shoes' } };
    const list = wardrobeStateBeforeFloor(chat, 1, meta, [person]);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: '林雪', source: 'manual', outfit: 'green dress, no shoes' });
    expect(latest(chat).outfit).toBe(outfit);
  });
  it('replaces a dress with separates and back while respecting generic uniform', () => {
    const dress = latest([saved(outfit), saved('black dress')]);
    expect(dress.state.layers.top?.state).toBe('cleared');
    expect(dress.state.layers.bottom?.state).toBe('cleared');
    expect(dress.outfit).not.toMatch(/blouse|skirt/);
    const pieces = latest([saved('green dress'), saved('white blouse, blue skirt')]);
    expect(pieces.outfit).toBe('white blouse, blue skirt');
    expect(pieces.state.layers.dress?.state).toBe('cleared');
    expect(latest([saved(outfit), saved('school uniform')]).outfit).toContain('blue skirt');
    expect(latest([saved('school uniform'), saved('white blouse, blue skirt')]).outfit).toContain('school uniform');
  });
  it('preserves attached physical conditions independently and discards them on replacement', () => {
    const old = parseOutfit('open grey coat, wet white shirt, rolled-up sleeves, torn blue skirt, sweat, tear tracks, blood on face, dusty hands');
    const next = mergeWardrobe(old, parseOutfit('white shirt, blue skirt'));
    expect(next.layers.top?.conditions).toMatchObject({ wet: 'wet white shirt', rolled: 'rolled-up sleeves' });
    expect(next.layers.bottom?.conditions.torn).toBe('torn blue skirt');
    expect(next.layers.outer?.conditions.open).toBe('open grey coat');
    expect(next.conditions).toMatchObject({ sweat: 'sweat', tearTrail: 'tear tracks', blood: 'blood on face', dust: 'dusty hands' });
    const clean = mergeWardrobe(next, parseOutfit('pink blouse, tears wiped'));
    expect(clean.layers.top?.conditions).toEqual({});
    expect(outfitText(clean)).not.toMatch(/wet white shirt|tear tracks/);
    expect(outfitText(clean)).toContain('blood on face');
  });
  it('keeps explicit clear barriers even when old and later untrusted images show the item', () => {
    const entry = latest([legacy(outfit), saved('white blouse, no shoes, no bra'), legacy('red shirt, red shoes, black bra')]);
    expect(entry.state.layers.footwear?.state).toBe('cleared');
    expect(entry.state.layers.innerwear?.state).toBe('cleared');
    expect(entry.outfit).not.toMatch(/loafers|red shoes|black bra|red shirt/);
    expect(entry.outfit).toContain('blue skirt');
    expect(entry.outfit).toContain('white blouse');
  });
  it.each(['次日清晨，她出门了。', '两周后，她又来了。', '她已经走进了公司。'])('invalidates old sleepwear: %s', text => {
    const chat = [saved('pink pajamas, wet hair, socks'), aiMsg(text), legacy('pink pajamas, socks')];
    const entry = latest(chat);
    expect(entry.state.layers.dress?.state).toBe('stale');
    expect(entry.state.layers.legwear?.state).toBe('stale');
    expect(entry.outfit).not.toMatch(/pajamas|wet hair|socks/);
    expect(buildRecentWardrobeBlock(chat, chat.length, null, [person])).not.toContain('pink pajamas');
  });
  it('does not prefill sleepwear into a new-day opening and respects explicit continuity', () => {
    const chat = [saved('silk pajamas'), aiMsg('次日，她推门出去。')];
    expect(buildRecentWardrobeBlock(chat, 1)).not.toContain('silk pajamas');
    chat[1] = aiMsg('次日，她仍穿着昨晚那身睡衣。');
    expect(buildRecentWardrobeBlock(chat, 1)).toContain('silk pajamas');
    expect(latest(chat).outfit).toContain('silk pajamas');
  });
  it('does not resurrect older images after a day boundary with only image history', () => {
    expect(latest([legacy(outfit), aiMsg('次日清晨。'), legacy('red shoes')]).state.layers.footwear?.state).toBe('stale');
  });
  it('does not accept an identical old v1 sleep snapshot repeated at the office', () => {
    const r = latest([saved('pink pajamas, barefoot'), saved('pink pajamas, barefoot', '次日，她走进公司。')]);
    expect(r.state.layers.dress?.state).toBe('stale');
    expect(r.outfit).toBe('');
  });
  it('can recover real legacy images from both sides of a photo cutaway', () => {
    const old = aiMsg('她微笑。\n' + imgTag('full body', [{ name: '林雪', tag: 'grey skirt' }]) +
      '\n她翻出旧照。\n' + imgTag('full body', [{ name: '林雪', tag: 'red dress, sweat' }]) +
      '\n她收起照片。\n' + imgTag('upper body', [{ name: '林雪', tag: 'white shirt' }]));
    const r = latest([old]);
    expect(r.outfit).toContain('grey skirt');
    expect(r.outfit).toContain('white shirt');
    expect(r.outfit).not.toMatch(/sweat|red dress/);
  });
  it('persists v1 strings with sparse typed additions and replays the active prefix only', () => {
    const delta = wardrobeDelta(new Map([['林雪', parseOutfit('wet blouse, no shoes')]]), 1);
    const floor = aiMsg('她停步。', { [BBI_WARDROBE_EXTRA_KEY]: JSON.parse(JSON.stringify(delta)) }, 1);
    const chat = [saved('black skirt, white shoes'), floor];
    expect(readWardrobeFloorDelta(floor)).toMatchObject({ v: 1, swipe: 1, entries: { 林雪: 'wet blouse, no shoes' } });
    expect(delta.states?.林雪.layers.bottom).toBeUndefined();
    expect(latest(chat).outfit).toContain('black skirt');
    chat[0] = saved('green trousers, tan boots');
    expect(latest(chat).outfit).toContain('green trousers');
    expect(latest(chat).outfit).not.toMatch(/black skirt|tan boots/);
    floor.swipe_id = 2;
    expect(latest(chat).outfit).toBe('green trousers, tan boots');
    expect(readWardrobeFloorDelta(floor)).toBeNull();
    chat.pop();
    expect(latest(chat).outfit).toBe('green trousers, tan boots');
  });
  it.each(['旧照片里，林雪穿着校服。', '回忆中，她穿着红裙。', '梦里，次日她到了公司。'])(
    'isolates old snapshots and old image fallback for %s', text => {
      const other = legacy('red dress, wet hair', text);
      other.extra = saved('red dress, sweat').extra;
      expect(latest([saved('blue skirt'), other]).outfit).toBe('blue skirt');
    },
  );
});

function runPlan(
  chat: STMessage[], text: string, tags: string[], end?: string, finalTags?: string[], base = 'full body',
) {
  const segments = prepareTargetText(text, []).segments;
  const make = (items: string[]) => parseImagePlan(JSON.stringify({
    changes: [], images: items.map((tag, i) => ({ tag: base, position: segments[i].id, nl: 'Her story.',
      characters: [{ name: '阿雪', tag: 'girl, ' + tag }] })),
    wardrobe: end ? { 林雪: end } : undefined,
  }), segments, 0, 8);
  const plan = make(finalTags ?? tags);
  const history = wardrobeHistory(chat, chat.length, null, [person]);
  const delta = reconcileWardrobe({
    history, profiles: [person], segments, plan, original: make(tags).images, swipe: 0,
  });
  const floor = aiMsg(text, { [BBI_WARDROBE_EXTRA_KEY]: delta });
  return { tags: plan.images.map(i => i.characters[0].tag), delta, entry: latest([...chat, floor]) };
}

describe('frame to end-of-floor reconciliation', () => {
  function eventsFloor(chat: STMessage[], events: unknown, wardrobe?: Record<string, string>, images: object[] = []) {
    const text = '她点头。\n她停步。\n她坐下。';
    const segments = prepareTargetText(text, []).segments;
    const plan = parseImagePlan(JSON.stringify({ events, wardrobe, images }), segments, 0, 5);
    const history = wardrobeHistory(chat, chat.length, null, [person]);
    const delta = reconcileWardrobe({ history, profiles: [person], segments, plan, swipe: 0 });
    const floor = aiMsg(text, { [BBI_WARDROBE_EXTRA_KEY]: JSON.parse(JSON.stringify(delta)) });
    return { floor, delta, plan, entry: latest([...chat, floor]) };
  }
  it('consumes wear, takeOff, and attached and person conditions without requiring an image', () => {
    const { entry } = eventsFloor([saved('blue shirt, grey skirt, black boots')], [
      { p: 'P3', op: 'condition', who: '林雪', what: 'top', value: 'wet' },
      { p: 'P1', op: 'wear', who: '阿雪', what: 'top', value: 'white blouse' },
      { p: 'P2', op: 'takeOff', who: '阿雪', what: 'shoes' },
      { p: 'P3', op: 'condition', who: '阿雪', value: 'tearTrail' },
    ], { 林雪: 'blue shirt, brown boots' });
    expect(entry.state.layers.footwear?.state).toBe('cleared');
    expect(entry.state.layers.top?.conditions.wet).toBe('wet white blouse');
    expect(entry.outfit).toContain('grey skirt');
    expect(entry.state.conditions.tearTrail).toBe('tear trails');
    expect(entry.outfit).not.toMatch(/blue shirt|boots/);
  });
  it('uses sparse events only at their own position and observes shot exemptions', () => {
    const images = ['P1', 'P2', 'P3'].map(position => ({
      position, tag: position === 'P3' ? 'close-up' : 'full body', characters: [{ name: '阿雪', tag: 'girl' }],
    }));
    const r = eventsFloor([saved('blue shirt')], [
      { p: 'P2', op: 'wear', who: '林雪', what: 'pink shirt' },
    ], undefined, images);
    expect(r.plan.images.map(i => i.characters[0].tag)).toEqual(['girl, blue shirt', 'girl, pink shirt', 'girl']);
    expect(r.entry.outfit).toBe('pink shirt');
  });
  it('hands off a garment without dressing the recipient or merging an ambiguous holder', () => {
    const result = eventsFloor([saved('black coat, jeans'), saved('white shirt', '她等候。', '周雨')], [
      { p: 'P1', op: 'handoff', who: '阿雪', what: 'black coat', to: '周雨' },
    ]);
    expect(result.delta?.states?.林雪.layers.outer?.state).toBe('cleared');
    expect(result.delta?.states?.周雨).toBeUndefined();
    const self = eventsFloor([saved('black coat')], [
      { p: 'P1', op: 'handoff', who: '林雪', what: 'black coat', to: '阿雪' },
    ]);
    expect(self.entry.outfit).toBe('black coat');
  });
  it('consumes break on a worn layer, without creating clothing for an unrelated prop', () => {
    const r = eventsFloor([saved('blue jacket')], [
      { p: 'P1', op: 'break', who: '阿雪', what: 'jacket' },
      { p: 'P2', op: 'break', who: '阿雪', what: 'camera' },
    ]);
    expect(r.entry.state.layers.outer?.conditions.torn).toBe('torn blue jacket');
    expect(r.entry.outfit).not.toContain('camera');
  });
  it('consumes scene resets and shields them inside a non-real world until an explicit return', () => {
    const chat = [saved('pink pajamas')];
    const away = eventsFloor(chat, [
      { p: 'P1', op: 'world', value: 'dream' },
      { p: 'P2', op: 'scene', value: 'next day' },
      { p: 'P3', op: 'wear', who: '阿雪', what: 'red dress' },
    ], { 林雪: 'wet hair, red dress' });
    expect(away.entry.outfit).toBe('pink pajamas');
    expect(away.delta?.continuing).toBe(true);
    chat.push(away.floor);
    const now = eventsFloor(chat, [
      { p: 'P1', op: 'world', value: 'real' },
      { p: 'P2', op: 'scene', value: 'next day' },
      { p: 'P3', op: 'wear', who: '林雪', what: 'green blouse' },
    ]);
    expect(now.delta?.continuing).toBe(false);
    expect(now.delta?.reset).toBe('day');
    expect(now.entry.outfit).toBe('green blouse');
  });
  it('does not allow invalid events to override ordinary text rules', () => {
    const without = eventsFloor([saved('white shirt')], undefined, { 林雪: 'white shirt' });
    const withBad = eventsFloor([saved('white shirt')], [
      { p: 'P9', op: 'takeOff', who: '阿雪', what: 'shirt' }, null, { p: 'P1', op: 'break', what: '<nl>' },
      { p: 'P1', op: 'world', value: 'dream', q: 'unrelated evidence' },
    ], { 林雪: 'white shirt' });
    expect(withBad.delta).toEqual(without.delta);
  });
  it('provides a full v1 outfit projection and replays sparse state on a different branch', () => {
    const r = runPlan([saved('blue trousers, white socks, green shoes')], '林雪抬头。', ['white blouse'], 'white blouse');
    expect(r.delta?.entries.林雪).toBe('white blouse, blue trousers, white socks, green shoes');
    expect(r.delta?.states?.林雪.layers.bottom).toBeUndefined();
    const replay = latest([saved('grey skirt, red boots'), aiMsg('林雪抬头。', { [BBI_WARDROBE_EXTRA_KEY]: r.delta })]);
    expect(replay.outfit).toBe('white blouse, grey skirt, red boots');
  });
  it('clears an explicitly corrected wet state instead of restoring it during replay', () => {
    const r = runPlan([saved('wet white shirt, blue pants')], '她站着。', ['wet white shirt'], 'wet white shirt', ['white shirt']);
    expect(r.entry.outfit).toBe('white shirt, blue pants');
    expect(r.entry.state.layers.top?.conditions.wet).toBeNull();
  });
  it('does not turn a prop or discarded clothing into worn items', () => {
    expect(parseOutfit('holding a coat, jacket on the chair, shoes on floor, red dress in her hands').layers).toEqual({});
  });
  it('keeps an ungrounded color change out of both the tag and end summary', () => {
    const r = runPlan([saved('white shirt, black pants')], '她继续走。', ['red shirt, ink, looking away'], 'red shirt');
    expect(r.tags[0]).toBe('girl, ink, looking away, white shirt, black pants');
    expect(r.entry.outfit).toBe('white shirt, black pants');
  });
  it('does not resurrect the former outfit or wetness repeated by a new-day frame', () => {
    const r = runPlan([saved('pink pajamas, wet hair')], '次日，她走进公司。', ['pink pajamas, wet hair'], 'pink pajamas, wet hair');
    expect(r.entry.outfit).toBe('');
    expect(r.entry.state.layers.dress?.state).toBe('stale');
  });
  it('does not suppress a legitimate real change with an explicit continuity marker', () => {
    const r = runPlan([saved('green shirt, black trousers')], '次日，她仍然穿着昨天的衣服。', ['smile']);
    expect(r.entry.outfit).toBe('green shirt, black trousers');
    expect(r.tags[0]).toContain('black trousers');
  });
  it('uses an explicit removal before a face crop without relying on wardrobe or a second picture', () => {
    const r = runPlan([saved('white shoes, green skirt')], '她低头。\n林雪脱掉了鞋。', ['smile'], undefined, undefined, 'portrait');
    expect(r.entry.outfit).toBe('green skirt, no shoes');
  });
  it('does not reinterpret an off-screen change for a different actor', () => {
    const segments = prepareTargetText('林雪换上了红色衬衫。', []).segments;
    const history = wardrobeHistory([saved('white shirt'), saved('grey shirt', '她看着。', '周雨')], 2, null, [person]);
    const delta = reconcileWardrobe({ history, profiles: [person], segments, swipe: 0,
      plan: { images: [], changes: [], wardrobe: { 阿雪: 'red shirt', 周雨: 'yellow shirt' } } });
    expect(delta?.entries.林雪).toBe('red shirt');
    expect(delta?.entries.周雨).toBeUndefined();
  });
  it('does not strip shoes from another character whose entire name is a suffix', () => {
    const segments = prepareTargetText('林雪脱下了鞋。', []).segments;
    const history = wardrobeHistory([saved('red shoes'), saved('white shoes', '她看着。', '雪')], 2, null, [person]);
    const delta = reconcileWardrobe({ history, profiles: [person], segments, swipe: 0, plan: { images: [], changes: [] } });
    expect(delta?.entries).toEqual({ 林雪: 'no shoes' });
  });
  it.each(['head out of frame', 'portrait', 'face focus', 'close-up', 'foot_focus', 'hands only'])(
    'does not fill cropped clothing on %s', base => {
      const result = runPlan([saved(outfit)], '她等着。', ['smile'], 'white blouse', undefined, base);
      expect(result.tags[0]).toBe('girl, smile');
      expect(result.entry.outfit).toContain('brown loafers');
    },
  );
  it.each(['no shoes', 'shoes removed', 'shoes off', 'damaged shoes'])('honors %s', action => {
    const result = runPlan([saved('brown loafers')], '她坐着。', [action], 'brown loafers');
    expect(result.tags[0]).toBe('girl, ' + action);
    expect(result.entry.outfit).not.toContain('brown loafers');
  });
  it.each(['open shirt', 'shirt lifted', 'shirt pulled down', 'torn shirt'])('never overlays a plain shirt on %s', value => {
    const result = runPlan([saved('white shirt')], '她站着。', [value], 'white shirt');
    expect(result.tags[0]).toBe('girl, ' + value);
    expect(result.entry.state.layers.top?.conditions).not.toEqual({});
  });
  it('fills only known visible layers and never exposes hidden innerwear', () => {
    const result = runPlan([saved(outfit)], '她微笑。', ['smile']);
    expect(result.tags[0]).toContain('grey coat');
    expect(result.tags[0]).toContain('blue skirt');
    expect(result.tags[0]).toContain('brown loafers');
    expect(result.tags[0]).not.toMatch(/white underwear|white blouse/);
  });
  it('persists the corrected early shirt even when the final frame is cropped', () => {
    const r = runPlan([saved('grey skirt, white shoes')], '她停下。\n她抬头。', ['red shirt', 'smile'],
      'red shirt, grey skirt', ['green blouse', 'smile'], 'close-up');
    expect(r.entry.outfit).toBe('green blouse, grey skirt, white shoes');
    expect(r.delta?.entries.林雪).not.toContain('red shirt');
  });
  it('keeps the verified style over a later ungrounded repeat of the rejected style', () => {
    const r = runPlan([], '她停下。\n她抬头。', ['red shirt', 'red shirt'], 'red shirt', ['green blouse', 'red shirt']);
    expect(r.entry.outfit).toBe('green blouse');
    expect(r.tags[1]).toContain('green blouse');
  });
  it('uses a later explicit outfit even without a later picture', () => {
    const r = runPlan([], '她停下。\n林雪换上了黑色衬衫。', ['red shirt'], 'black shirt', ['green blouse']);
    expect(r.entry.outfit).toBe('black shirt');
  });
  it('applies explicit off-screen removal and persists it through a face close-up', () => {
    const r = runPlan([saved('black shoes, white socks')], '林雪脱下了鞋。\n她低头。', [], 'black shoes');
    expect(r.entry.state.layers.footwear?.state).toBe('cleared');
    expect(r.entry.outfit).toContain('white socks');
  });
  it('does not reset for a hypothetical change', () => {
    const r = runPlan([], '她停下。\n她正要换上红色衬衫。', ['red shirt'], 'red shirt', ['blue shirt']);
    expect(r.entry.outfit).toBe('blue shirt');
  });
  it('uses the new outfit after the last real transition rather than an early fix', () => {
    const r = runPlan([], '她停下。\n她换上黑色礼服。', ['red shirt', 'black gown'], 'black gown', ['blue shirt', 'black gown']);
    expect(r.entry.outfit).toBe('black gown');
  });
  it('blocks an old sleep outfit after a later day break with no new frame', () => {
    const r = runPlan([saved('pink pajamas, wet hair')], '她闭眼。\n第二天，她到达了公司。', ['pink pajamas'], 'pink pajamas, wet hair');
    expect(r.entry.outfit).toBe('');
    expect(r.entry.state.layers.dress?.state).toBe('stale');
  });
  it('keeps the present through an old photo and lets real evidence resume', () => {
    const r = runPlan([], '她站着。\n手机照片里，她在海边。\n她收起手机，回到现实。', ['grey shirt', 'wet swimsuit', 'grey shirt'],
      'wet swimsuit, sweat, blood on face');
    expect(r.tags[1]).not.toContain('grey shirt');
    expect(r.entry.outfit).toBe('grey shirt');
  });
  it('cannot use an earlier real change to authorize the incompatible outfit from a later photo', () => {
    const r = runPlan([], '林雪换上了蓝色衬衫。\n她翻出旧照。', ['blue shirt', 'red dress'], 'red dress, wet hair');
    expect(r.entry.outfit).toBe('blue shirt');
  });
  it('accepts only the real layer explicitly changed after a photo without a later image', () => {
    const r = runPlan([saved('white shirt, blue skirt')], '照片中，她穿着礼服。\n她收起手机，换上黑色衬衫。',
      ['red dress'], 'black shirt, red dress, sweat');
    expect(r.entry.outfit).toBe('black shirt, blue skirt');
  });
  it('keeps the real ledger across an ongoing dream until waking', () => {
    const chat = [saved('white shirt'), aiMsg('她梦见大海。')];
    const dream = runPlan(chat, '她在岸上。', ['wet swimsuit'], 'wet swimsuit');
    expect(dream.entry.outfit).toBe('white shirt');
    const present = runPlan(chat, '她醒来，换上红色连衣裙。', ['red dress'], 'red dress');
    expect(present.entry.outfit).toBe('red dress');
  });
});
