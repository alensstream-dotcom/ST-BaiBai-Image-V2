import { it, expect } from 'vitest';
import { buildMask } from './visibilityMask';
import { parseImagePlan } from './protocol';
const mask = (base: string, actor = 'girl') => buildMask(base, actor);
it('[V01] upper body + close-up、portrait、face focus', () => {
  for (const s of ['upper body, close-up', 'portrait', 'face focus']) {
    const m = mask(s);
    expect([m.hair, m.iris, m.length, m.body, m.exemptLayers.size]).toEqual([true, true, false, false, 8]);
  }
});

it('[V02] eyes focus、hair focus', () => {
  expect(mask('eyes focus')).toMatchObject({ hair: false, iris: true });
  expect(mask('hair focus')).toMatchObject({ hair: true, iris: false });
});

it('[V03] 闭眼配 dark blue eyes、bright emerald eyes', () => {
  for (const color of ['dark blue', 'bright emerald']) {
    const p = parseImagePlan(
      JSON.stringify({
        images: [
          {
            position: 'P1',
            tag: '1girl, close-up',
            characters: [{ name: '甲', tag: 'girl, closed eyes, ' + color + ' eyes' }],
          },
        ],
      }),
      [{ id: 'P1', sourceLine: 0, text: '她闭眼' }],
      0,
      6,
    );
    expect(p.images[0].characters[0].tag).not.toContain(color);
  }
});

it('[V04] 墨镜、眼罩、wink', () => {
  for (const t of ['sunglasses', 'blindfold', 'wink']) expect(mask('upper body', t).iris).toBe(false);
});

it('[V05] back view、back of head', () => {
  for (const t of ['back view', 'back of head'])
    expect(mask(t, 'black hair')).toMatchObject({ face: false, iris: false, hair: false });
});

it('[V06] head out of frame、hands only、foot_focus', () => {
  for (const t of ['head out of frame', 'hands only', 'foot_focus'])
    expect(mask(t)).toMatchObject({ hair: false, face: false, iris: false });
});

it('[V07] 局部 POV 男手和画内睁眼女主', () => {
  expect(mask('pov, upper body', 'boy, head out of frame').hair).toBe(false);
  expect(mask('pov, upper body', 'girl, green eyes').iris).toBe(true);
});

it('[V08] 甲闭眼乙睁眼，人物块调换次序', () => {
  for (const tags of [
    ['closed eyes', 'blue eyes'],
    ['blue eyes', 'closed eyes'],
  ])
    expect(tags.map((t) => mask('upper body', t).iris)).toEqual(tags.map((t) => t === 'blue eyes'));
});

it('[V09] upper body、medium、cowboy', () => {
  for (const t of ['upper body', 'medium shot', 'cowboy shot']) {
    const m = mask(t);
    expect(m.exemptLayers.has('footwear')).toBe(true);
    expect(m.exemptLayers.has('bottom')).toBe(t === 'upper body');
  }
});

it('[V10] 外套遮住内层，完整历史可用', () => {
  for (const k of ['innerwear', 'accessory', 'top'] as const)
    expect(mask('full body', 'black jacket').cells.get(k)?.fill).toBe(false);
});

it('[V11] open、lifted、lowered、torn、removed', () => {
  for (const t of ['open shirt', 'shirt lifted', 'shirt pulled down', 'torn shirt', 'shirt removed'])
    expect(mask('full body', t).cells.get('top')).toMatchObject({
      fill: false,
      removeConflict: false,
      observe: true,
    });
});

it('[V12] 明确脱鞋发生在脸部特写段', () => {
  expect(mask('portrait').cells.get('footwear')).toMatchObject({ fill: false, observe: false });
});

it('[V13] 演员未决或无可见证据', () => {
  for (const cell of buildMask('full body', 'girl', false).cells.values())
    expect(cell).toMatchObject({ fill: false, removeConflict: false, observe: false });
});

it('[V14] 核验改成闭眼或局部裁切', () => {
  expect(mask('upper body', 'girl, open eyes').iris).toBe(true);
  expect(mask('portrait', 'girl, closed eyes').iris).toBe(false);
});
