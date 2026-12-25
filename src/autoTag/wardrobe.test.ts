import { describe, expect, it } from 'vitest';
import {
  BBI_WARDROBE_EXTRA_KEY,
  WARDROBE_META_OVERRIDE_KEY,
  buildRecentWardrobeBlock,
  extractRecentWardrobes,
  makeWardrobeFloorDelta,
  wardrobeStateBeforeFloor,
} from '@/autoTag/wardrobe';
import type { STMessage } from '@/st/context';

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
