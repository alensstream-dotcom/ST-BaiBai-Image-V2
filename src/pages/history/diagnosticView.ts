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
  const stages={protocol:'协议',scope:'世界线',profile:'档案',wardrobe:'衣着',verify:'核验',commit:'保存',coverage:'选帧'};
  const outcomes={boundary:'场景边界',away:'隔离',resume:'返回主线',ambiguous:'歧义',filtered:'已过滤',masked:'不可见',projected:'已投影',
    rejected:'补丁已拒绝',applied:'已采纳',deferred:'未选中',unresolved:'未解决',budget:'预算不足',timeout:'超时',saved:'已保存',stale:'未提交',pov:'视点',discarded:'已降级'};
  const sections = [
    ...(d.projection
      ? [
          {
            label: '投影与实际核验',
            items: [
              '首次投影变更 ' +
                d.projection.changed +
                ' 帧，部分采纳 ' +
                d.projection.partial +
                ' 帧，疑似剧透暂停自动生成 ' +
                d.projection.blocked +
                ' 帧',
              '图像接触与受力尚未人工验收',
            ],
          },
        ]
      : []),
    ...(d.trace?.length
      ? [
          {
            label: '处理路径',
            items: [
              [
                d.cutoff ? '截止 ' + d.cutoff : '',
                d.elapsedMs !== undefined ? d.elapsedMs + ' ms' : '',
                d.addedBytes !== undefined ? '附加证据 ' + d.addedBytes + ' B' : '',
              ]
                .filter(Boolean)
                .join(' · '),
              ...d.trace.map((t) =>
                [
                  stages[t.stage],
                  t.p,
                  t.index !== undefined && t.index >= 0 ? '帧 ' + (t.index + 1) : '',
                  outcomes[t.code],
                  t.proof?.join('、'),
                ]
                  .filter(Boolean)
                  .join(' · '),
              ),
              ...Object.entries(d.overflow ?? {}).map(([stage, n]) => stage + ' 另 ' + n + ' 项'),
            ].filter(Boolean),
          },
        ]
      : []),
    ...(d.risks?.length
      ? [
          {
            label: '风险与依据',
            items: d.risks.map((r) =>
              [
                r.position,
                r.beat ? '第 ' + r.beat + ' 拍' : '',
                r.actorIndex !== undefined ? '角色块 ' + (r.actorIndex + 1) : '',
                r.origin ? (r.origin === 'draft' ? '原稿' : '投影后') : '',
                r.code,
                '依据 ' + r.proof,
                r.resolved ? '已解决' : '待核对',
              ]
                .filter(Boolean)
                .join(' · '),
            ),
          },
        ]
      : []),
    {
      label: '体检命中 ' + d.lintHints.length + ' 项',
      items: d.lintHints.map(
        (h) => '帧 ' + (h.index + 1) + ' · ' + h.position + ' · ' + h.code + '　' + h.message,
      ),
    },
    {
      label: '外貌守卫修正 ' + count + ' 个角色块',
      items: d.appearance.map((a) => a.name + ' × ' + a.count),
    },
    {
      label: '衣着与附着状态变化',
      items: d.wardrobe.map(
        (w) =>
          w.name +
          ' · ' +
          [
            ...w.layers.map((l) =>
              [
                layerNames[l.layer],
                l.previous === 'unknown' ? '原未知' : '',
                l.state === 'set' ? '更新' : statusNames[l.state],
                physical(l),
              ]
                .filter(Boolean)
                .join(' '),
            ),
            physical(w),
          ]
            .filter(Boolean)
            .join('，'),
      ),
    },
    {
      label: '核验修正',
      items: d.reasons.map(
        (f) => '帧 ' + (f.index + 1) + ' · ' + f.position + ' · ' + f.reason + ' · Base.nl ' + nlNames[f.nl],
      ),
    },
  ];
  const text = ['【一致性诊断】' + title, route + ' · ' + calls, ...sections.map(s =>
    s.label + (s.items.length ? '\n' + s.items.map(line => '  ' + line).join('\n') : ' · 无'))].join('\n');
  return { route, title, calls, sections, text };
}
