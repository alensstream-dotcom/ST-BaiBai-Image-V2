import { expect, it } from 'vitest';
import { V3_SINGLE_SYSTEM, V3_STAGE1_SYSTEM, V3_STAGE2_SYSTEM } from './prompts';

it.each([
  [V3_SINGLE_SYSTEM, ['回旧世界复用Worlds原world.id', '禁跨句拼帧快进', '禁站桩', '可见状态',
    '关键剧情道具及归属', 'viewer填观察者ID', '1:1 忠实直译', 'actors[].ref填visible的charId', '-1::extra people, crowd::']],
  [V3_STAGE1_SYSTEM, ['必须复用原 world.id', '严禁跨句拼帧或快进', '禁泛泛站桩', '可见状态',
    '关键道具及归属', '填观察者 charId']],
  [V3_STAGE2_SYSTEM, ['1:1 忠实还原快照', '改镜、换人、篡改外貌或跳过任何输入镜头', '原序排列，一个不漏',
    '100% 翻全', '道具归属', '-1::extra people, crowd::']],
] as const)('golden-v3.5.8 prompt contract #%#', (prompt, clauses) => {
  for (const clause of clauses) expect(prompt).toContain(clause);
});
