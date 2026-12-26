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

import { revisionRights } from './visibilityMask';
const normalizeS4 = (tag: string) =>
  parseImagePlan(
    JSON.stringify({
      images: [{ position: 'P1', tag: '1girl, upper body', characters: [{ name: '甲', tag }] }],
    }),
    [{ id: 'P1', sourceLine: 0, text: '甲站在那里。' }],
    0,
    1,
  ).images[0].characters[0].tag;

import { projectionPolicy as s4Policy } from './visibilityMask';
import { beforeEach as beforeS4 } from 'vitest';
beforeS4(({ task }) => {
  if (!/^\[[A-Z]\d*-\d+\]/.test(task.name)) return;
  const prior = s4Policy.nextMode;
  s4Policy.nextMode = 'enforced';
  return () => {
    s4Policy.nextMode = prior;
  };
});

it('[V-01] upper body 与 close-up 并存', () => {
  const m = mask('upper body, close-up');
  expect(m).toMatchObject({ hair: true, face: true, iris: true, length: false, body: false });
  expect(m.exemptLayers.size).toBe(8);
});

it('[V-02] eyes focus 正面开放眼', () => {
  expect(mask('eyes focus')).toMatchObject({ hair: false, face: false, iris: true });
});

it('[V-03] hair focus 可见发色', () => {
  expect(mask('hair focus')).toMatchObject({ hair: true, length: false, iris: false });
});

it('[V-04] head out of frame 并有误残 hair tag', () => {
  const m = mask('medium shot', 'head out of frame, red hair');
  expect([m.hair, m.iris, m.face, m.exemptLayers.size]).toEqual([false, false, false, 8]);
});

it('[V-05] hands only、foot_focus、detail crop', () => {
  for (const v of ['hands only', 'foot_focus', 'detail shot, hand focus'])
    expect(mask(v)).toMatchObject({ hair: false, iris: false, body: false });
});

it('[V-06] back view 与湿发', () => {
  expect(mask('back view', 'wet hair')).toMatchObject({ iris: false, face: false });
  expect(normalizeS4('girl, wet hair')).toContain('wet hair');
});

it('[V-07] F9 P61 head buried in knees 带 grey eyes', () => {
  expect(mask('medium shot', 'head buried in knees, grey eyes').iris).toBe(false);
});

it('[V-08] closed eyes 并有 bright emerald eyes', () => {
  expect(normalizeS4('girl, closed eyes, bright emerald eyes')).not.toContain('emerald');
});

it('[V-09] 一人墨镜或遮眼，另一人正常', () => {
  expect([mask('portrait', 'sunglasses').iris, mask('portrait', 'girl').iris]).toEqual([false, true]);
});

it('[V-10] POV 一只手和正面目标', () => {
  expect(mask('pov, upper body', 'pov hand').hair).toBe(false);
  expect(mask('pov, upper body', 'girl, blonde hair').hair).toBe(true);
});

it('[V-11] 核验删除遮挡词同时添加隐藏特征', () => {
  expect(revisionRights('medium shot', 'head out of frame', 'medium shot', 'black hair', 'hair').fill).toBe(
    false,
  );
});

it('[V-12] dirty hands 和 wet hands', () => {
  const s = normalizeS4('girl, dirty hands, wet hands');
  expect(s).toContain('dirty hands');
  expect(s).toContain('wet hands');
  expect(s).not.toMatch(/raised|wet face/);
});
