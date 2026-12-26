import type { ConsistencyDiagnostic } from '@/autoTag/consistencyDiagnostic';
import type { Condition } from '@/autoTag/wardrobeLayers';
import { conditionNames, layerNames, statusNames } from '@/pages/wardrobeLabels';

const modeNames = { auto: '自动', manual: '手动', replace: '整楼重写', focus: '选段', slot: '单槽重写' };
const nlNames = { synced: '已同步', preserved: '保留原句', off: '已关闭' };

function physical(diff: { added: Condition[]; removed: Condition[] }) {
  return [...diff.added.map(k => '+' + conditionNames[k]), ...diff.removed.map(k => '−' + conditionNames[k])].join(' ');
}

/** 页面与剪贴板共用显式字段投影。这里不接收 HistoryRecord，也不序列化原始请求。 */
export function diagnosticView(d: ConsistencyDiagnostic) {
  const { planning, verification, total } = d.calls;
  const route = d.path === 'L0' ? 'L0 快速跳过' : verification
    ? d.path + ' · Pass-2 ' + (d.verificationFailed ? '失败，沿用规划' : '应用 ' + d.reasons.length + ' 处')
    : '未执行 Pass-2';
  const title = ['第 ' + d.floor + ' 楼', modeNames[d.mode], d.saved ? '本轮已写入' : '本轮未写入'].join(' · ');
  const calls = '整轮写词 ' + total + ' 次（规划 ' + planning + '，核验 ' + verification + '）';
  const count = d.appearance.reduce((sum, item) => sum + item.count, 0);
  const sections = [
    { label: '体检命中 ' + d.lintHints.length + ' 项', items: d.lintHints.map(h =>
      '帧 ' + (h.index + 1) + ' · ' + h.position + ' · ' + h.code + '　' + h.message) },
    { label: '外貌守卫修正 ' + count + ' 个角色块', items: d.appearance.map(a => a.name + ' × ' + a.count) },
    { label: '衣着与附着状态变化', items: d.wardrobe.map(w => w.name + ' · ' + [
      ...w.layers.map(l => [layerNames[l.layer], l.state === 'set' ? '更新' : statusNames[l.state], physical(l)]
        .filter(Boolean).join(' ')), physical(w),
    ].filter(Boolean).join('，')) },
    { label: '核验修正', items: d.reasons.map(f =>
      '帧 ' + (f.index + 1) + ' · ' + f.position + ' · ' + f.reason + ' · Base.nl ' + nlNames[f.nl]) },
  ];
  const text = ['【一致性诊断】' + title, route + ' · ' + calls, ...sections.map(s =>
    s.label + (s.items.length ? '\n' + s.items.map(line => '  ' + line).join('\n') : ' · 无'))].join('\n');
  return { route, title, calls, sections, text };
}
