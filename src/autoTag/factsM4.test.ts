import { beforeEach, afterEach, it, expect } from 'vitest';
import { factPolicy } from './visibilityMask';
import type { ImageInsertion } from './protocol';
import { readFileSync } from 'node:fs';
const cases = JSON.parse(readFileSync(new URL('./factReplay.test.json', import.meta.url), 'utf8'))
  .cases as Array<{
  anchor: string;
  segments: { id: string; text: string }[];
  signals: string[];
  cutoff: string;
  expect: { op: string; target: string; values: string[] }[];
}>;
function replay(anchor: string) {
  return cases.find((x) => x.anchor === 'F' + anchor)!;
}
const saved = factPolicy.mode;
beforeEach(() => {
  factPolicy.mode = 'enforced';
});
afterEach(() => {
  factPolicy.mode = saved;
});
const frame = (actor = 'girl', base = '1girl, medium shot', nl = '', names = ['甲']): ImageInsertion => ({
  position: 'P1',
  sourceLine: 0,
  size: 'portrait',
  tag: base,
  nl,
  negative: '',
  characters: names.map((name) => ({ name, tag: actor, nl: '' })),
});
import { collectEvidence, inspectBeat, candidateAt, atPoint } from './storyEvidence';
import { previewFloor, selectShots, shotIssue } from './frameDecision';
const actors = ['甲', '乙', '丙'];
function tape(xs: string[] | string) {
  const segments =
    typeof xs === 'string' ? replay(xs).segments : xs.map((text, i) => ({ id: 'P' + (i + 1), text }));
  return collectEvidence({ segments: segments.map((s, sourceLine) => ({ ...s, sourceLine })), actors });
}
function at(xs: string[] | string, f: ImageInsertion, p?: string) {
  const t = tape(xs);
  f.position = p ?? (typeof xs === 'string' ? replay(xs).cutoff : t.points.at(-1)!.id);
  f.sourceLine = t.index.get(f.position)!;
  const scan = inspectBeat(t, f);
  const out = previewFloor(t, { images: [f], changes: [] }).images[0];
  return { t, f, scan, out, after: inspectBeat(t, out), blocked: candidateAt(t, out).blocked };
}
const pair = (a: string, b: string, base = '1girl, 1boy, medium shot') => {
  const f = frame('girl, ' + a, base, '', ['甲', '乙']);
  f.characters[1].tag = 'boy, ' + b;
  return f;
};
const segments = (id: string) => replay(id).segments.map((x, sourceLine) => ({ ...x, sourceLine }));

it('S2-M4-01 握手', () => {
  for (const s of ['shakes his hand', 'right hand shaking hers', 'handshake']) {
    expect(at('03-04', frame(s)).scan.codes).toContain('PHASE_CONFLICT');
    expect(at('03-04', frame(s), 'P75').scan.codes).not.toContain('PHASE_CONFLICT');
  }
});
it('S2-M4-02 伸手', () => {
  const x = at(['甲伸出右手', '乙才抬头'], pair('shaking hands', 'looking up, both hands'), 'P1');
  expect(x.scan.codes).toContain('PHASE_CONFLICT');
  expect(x.blocked).toBe(true);
});
it('S2-M4-03 移交', () => {
  const x = at('08-02', pair('sliding photograph', 'holding photo'));
  expect(atPoint(x.t, 'P138').props).toContainEqual(expect.objectContaining({ item: 'photo', owner: '乙' }));
  expect(x.scan.codes).toContain('PHASE_CONFLICT');
});
it('S2-M4-04 举拳', () => {
  expect(at('23-01', frame('raising fist')).blocked).toBe(false);
  expect(at('23-01', frame('punching his head')).blocked).toBe(true);
});
it('S2-M4-05 跳起', () => {
  const x = at('08-03', frame(replay('08-03').signals[0]));
  expect(x.scan.codes).toContain('FORCE_ESCALATION');
  expect(x.out.characters[0].tag).not.toContain('fist');
  expect(x.blocked).toBe(false);
});
it('S2-M4-06 词形', () => {
  for (const nl of ['her fists clenched', 'clenching her fists']) {
    const f = frame('standing');
    f.characters[0].nl = nl;
    const x = at('10-03', f);
    expect(x.scan.codes).toContain('FORCE_ESCALATION');
    expect(x.out.characters[0].tag).toContain('standing');
    expect(x.blocked || !x.out.characters[0].nl.includes('fist')).toBe(true);
  }
});
it('S2-M4-07 紧咬', () => {
  expect(at(['甲咬紧牙关'], frame('clenched teeth')).scan.codes).not.toContain('FORCE_ESCALATION');
});
it('S2-M4-08 手数', () => {
  expect(
    at('05-01', frame(replay('05-01').signals[0], '1girl', replay('05-01').signals[1])).scan.codes,
  ).toContain('HAND_BUSY');
});
it('S2-M4-09 手耳', () => {
  const f = frame('left hand holding phone to right ear');
  expect(at(['甲接电话'], f).scan.codes).toContain('HAND_CROSS');
  expect(at(['甲交叉双臂接电话'], f).scan.codes).not.toContain('HAND_CROSS');
});
it('S2-M4-10 施受', () => {
  const f = pair("target#holding another's wrist", "source#holding another's wrist");
  f.characters.reverse();
  const x = at('18-02', f);
  expect(x.scan.codes).toContain('ACTION_REVERSED');
  expect(x.out.characters[1].tag).toMatch(/source#.*arm/);
  expect(x.out.characters[0].tag).toMatch(/target#.*arm/);
  expect(x.blocked).toBe(false);
});
it('S2-M4-11 惯性', () => {
  const e = tape('18-02').points[1].edges!;
  expect(e).toContainEqual(expect.objectContaining({ who: '甲', to: '乙', site: 'arm' }));
  expect(e).toContainEqual(expect.objectContaining({ who: '甲', kind: 'impact', site: 'desk' }));
  expect(e).toContainEqual(expect.objectContaining({ kind: 'cause', who: '乙', to: '甲' }));
});
it('S2-M4-12 承重', () => {
  expect(at(['甲扛起乙'], pair('carrying', 'floating, gap between bodies')).blocked).toBe(true);
  expect(
    at(['甲扛起乙'], pair('carrying on shoulder, supporting legs', 'lying across shoulder')).blocked,
  ).toBe(false);
});
it('S2-M4-13 视线', () => {
  const x = at('16-02', frame(replay('16-02').signals[0]));
  expect(x.scan.codes).toContain('WEAK_DIRECTION');
  expect(x.out.characters[0].tag).toContain('hand on mixer');
  expect(x.out.characters[0].tag).not.toContain('looking at viewer');
  expect(x.out.characters[0].tag).toContain('looking at the fight');
});
it('S2-M4-14 并肩', () => {
  expect(at(['甲乙并肩向下看'], pair('looking at each other', 'looking at each other')).scan.codes).toContain(
    'WEAK_DIRECTION',
  );
});
it('S2-M4-15 捏脸', () => {
  const x = at('25-02', pair('amused smile, blinking', 'pinching cheek'));
  expect(x.scan.codes).toContain('EMOTION_CONFLICT');
  expect(x.out.characters[0].tag).not.toMatch(/smile|blinking/);
  expect(x.out.characters[1].tag).toContain('pinching');
  expect(x.out.characters[1].tag).toContain('smile');
});
it('S2-M4-16 笑的时点', () => {
  expect(at('06-02', frame(replay('06-02').signals[0])).out.characters[0].tag).not.toContain('smile');
  expect(at('06-02', frame('smile'), 'P92').out.characters[0].tag).toContain('smile');
});
it('S2-M4-17 揭晓', () => {
  const story = ['甲看到不明飞物', '甲认出烟盒'];
  expect(at(story, frame('cigarette pack'), 'P1').out.characters[0].tag).toContain('unidentified object');
  expect(at(story, frame('cigarette pack')).out.characters[0].tag).toContain('cigarette pack');
});
it('S2-M4-18 共享', () => {
  const t = tape(['甲乙同撑一伞', '甲放下伞', '乙折断伞', '乙站定']);
  expect(atPoint(t, 'P1').props[0].status).toBe('shared');
  expect(atPoint(t, 'P2').props[0].status).toBe('placed');
  expect(atPoint(t, 'P4').props).toEqual([expect.objectContaining({ status: 'broken' })]);
});
it('S2-M4-19 眼周', () => {
  const x = at('22-01', frame('brown eyes, crying, red eyes'));
  expect(x.out.characters[0].tag).toContain('brown eyes');
  expect(x.out.characters[0].tag).not.toMatch(/crying|red eyes/);
});
it('S2-M4-20 晚段', () => {
  const early = frame('girl, frightened');
  early.position = 'P104';
  const late = frame('girl, standing');
  late.position = 'P110';
  expect(selectShots([early, late], segments('04-02'), 1).map((f) => f.position)).toEqual(['P110']);
});
it('S2-M4-21 换鞋', () => {
  const a = pair('shocked', 'holding shoe, head out of frame', 'pov, 1girl, 1boy');
  const b = pair('shocked', 'holding shoe, one foot raised', 'wide shot, 1girl, 1boy');
  a.position = b.position = 'P151';
  expect(at('24-02', a).scan.codes).toContain('COVERAGE_GAP');
  expect(selectShots([a, b], segments('24-02'), 1)).toEqual([b]);
});
it('S2-M4-22 正例', () => {
  for (const f of [
    frame('girl, from behind'),
    frame('girl, closed eyes'),
    frame('girl, hands only, holding cup'),
    frame('girl', 'pov, 2girls', '', ['甲', '乙']),
  ])
    expect(shotIssue(f, '甲乙一起喝茶')).toBeFalsy();
});
it('S2-M4-23 反例', () => {
  for (const f of [
    frame('boy', '1boy'),
    frame('', 'scenery', '', []),
    frame('girl', '1girl, on phone screen'),
    pair('background', 'foreground'),
  ])
    expect(shotIssue(f, '电话那头的甲没有到场')).toBeTruthy();
});
it('S2-M4-24 窗', () => {
  expect(at(['甲站在普通玻璃窗边'], frame('reflected person in window')).scan.codes).toContain('NO_MIRROR');
  expect(at(['雨夜霓虹'], frame('wet reflections')).scan.codes).not.toContain('NO_MIRROR');
});
it('S2-M4-25 雨夜', () => {
  expect(at(['雨夜车内', '甲说话'], frame('girl', 'morning, sunny, outdoors')).scan.codes).toEqual(
    expect.arrayContaining(['SCENE_CONFLICT', 'SOFT_LIGHT']),
  );
});
it('S2-M4-26 跨门', () => {
  const t = tape(['甲准备推门', '甲在门口停步', '甲跨过门槛进入屋里']);
  expect(t.points.map((p) => p.place)).toEqual(['threshold', 'threshold', 'building']);
});
it('S2-M4-27 座位', () => {
  expect(at(['甲在车内看副驾，乙望窗'], pair('looking at viewer', 'looking at viewer')).scan.codes).toContain(
    'WEAK_DIRECTION',
  );
});
it('S2-M4-28 梦', () => {
  const t = tape(['甲穿外套', '甲做梦', '旧照片中的乙拿着伞', '甲醒来']);
  expect(t.points[2].away).toBe(true);
  expect(t.points[3].away).toBe(false);
  expect(atPoint(t, 'P4').props).toEqual([]);
});
it('S2-M4-29 演出', () => {
  const t = tape(['甲换戏服', '剧中甲扮演的角色手上沾血', '甲收工']);
  expect(t.points[0].away).toBe(false);
  expect(t.points[1].away).toBe(true);
  expect(atPoint(t, 'P3').facts).toEqual([]);
});
it('S2-M4-30 情绪', () => {
  for (const s of ['强忍泪水', '冷战', '恐惧', '讽刺']) {
    expect(at(['甲' + s], frame('smile')).scan.codes).toContain('EMOTION_CONFLICT');
    expect(at(['甲' + s], frame('wry smile')).scan.codes).not.toContain('EMOTION_CONFLICT');
  }
});
