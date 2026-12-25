import { describe, expect, it } from 'vitest';
import { buildRecentWardrobeBlock, extractRecentWardrobes } from '@/autoTag/wardrobe';
import type { STMessage } from '@/st/context';

function aiMsg(mes: string): STMessage {
  return { name: 'Char', is_user: false, is_system: false, mes };
}

function userMsg(mes: string): STMessage {
  return { name: 'User', is_user: true, is_system: false, mes };
}

function imgTag(base: string, characters: Array<{ name: string; tag: string; nl?: string }>): string {
  return `<bbi_image>${base}<characters>${JSON.stringify(characters)}</characters><size>portrait</size></bbi_image>`;
}

describe('cross-floor wardrobe ledger', () => {
  it('merges earlier full-body legwear/footwear with later upper-body shots without losing outfit fingerprint', () => {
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
      aiMsg('纯对话楼层，没有配图。'),
      userMsg('继续'),
      aiMsg(
        `近景。\n${imgTag('1girl, pov, upper body, classroom', [
          {
            name: '陈都灵',
            tag: 'girl, black hair, long hair, wavy hair, closed eyes, smile, white collared short-sleeve shirt, dark necktie',
          },
        ])}`,
      ),
      userMsg('下一楼'),
      aiMsg('目标楼层'),
    ];

    const snaps = extractRecentWardrobes(chat, 7);
    expect(snaps).toHaveLength(1);
    const snap = snaps[0];
    expect(snap.name).toBe('陈都灵');
    expect(snap.lastFloor).toBe(5);
    expect(snap.layers.top?.tags).toContain('white collared short-sleeve shirt');
    expect(snap.layers.bottom?.floor).toBe(1);
    expect(snap.layers.bottom?.tags).toContain('dark pleated skirt');
    expect(snap.layers.legwear?.tags).toContain('black pantyhose');
    expect(snap.layers.footwear?.tags).toContain('brown loafers');

    const block = buildRecentWardrobeBlock(chat, 7);
    expect(block).toContain('【近期已穿衣着参考】');
    expect(block).toContain('陈都灵（最近可见第5楼）');
    expect(block).toContain('white collared short-sleeve shirt');
    expect(block).toContain('[第1楼未拍到部位延续]');
    expect(block).toContain('dark pleated skirt');
    expect(block).toContain('black pantyhose');
    expect(block).toContain('brown loafers');
    // Must not leak permanent hair/eyes or poses into garment block
    expect(block).not.toContain('black hair');
    expect(block).not.toContain('closed eyes');
    expect(block).not.toContain('standing');
  });

  it('tracks recurring male stable appearance traits and drops old separates when switching to a dress', () => {
    const chat: STMessage[] = [
      aiMsg(
        imgTag('1girl, 1boy, full body', [
          {
            name: '陈都灵',
            tag: 'girl, black hair, white collared shirt, dark pleated skirt',
          },
          {
            name: '陆辰东',
            tag: 'boy, short black hair, forehead scar, black eyes, dark jacket, dark pants, standing',
          },
        ]),
      ),
      aiMsg(
        imgTag('1girl, pov, cowboy shot', [
          {
            name: '陈都灵',
            tag: 'girl, black hair, off-white sleeveless dress, pearl earrings, looking at viewer',
          },
        ]),
      ),
      aiMsg('目标楼'),
    ];

    const block = buildRecentWardrobeBlock(chat, 2);
    expect(block).toContain('off-white sleeveless dress');
    // Switched to dress -> old shirt/skirt should be cleared
    expect(block).not.toContain('dark pleated skirt');
    expect(block).not.toContain('white collared shirt');
    // Male recurring stable traits preserved
    expect(block).toContain('陆辰东（男角稳定特征：short black hair, forehead scar；最近可见第0楼）');
    expect(block).toContain('dark jacket, dark pants');
  });

  it('returns empty string when no prior image tags exist', () => {
    const chat: STMessage[] = [userMsg('hi'), aiMsg('hello'), aiMsg('target')];
    expect(buildRecentWardrobeBlock(chat, 2)).toBe('');
  });
});
