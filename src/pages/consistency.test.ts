import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { describe, expect, it } from 'vitest';
import { createDiagnostic } from '@/autoTag/consistencyDiagnostic';
import { parseOutfit } from '@/autoTag/wardrobeLayers';
import { layerNames } from './wardrobeLabels';
import WardrobeCard from './characters/WardrobeCard.vue';
import ConsistencyDetails from './history/ConsistencyDetails.vue';

describe('角色与诊断面板', () => {
  it('八层可见，标明来源、物理状态与移除屏障，只让手动层恢复', async () => {
    const state = parseOutfit('wet coat, white shirt, no shoes, blue skirt, tear trails');
    state.layers.legwear = { state: 'stale', tags: [], conditions: {} };
    const html = await renderToString(createSSRApp(() => h(WardrobeCard, { item: {
      name: '林雪', floor: -1, source: 'manual', state, outfit: '',
      origins: { outer: { source: 'image-fallback', floor: 2 }, top: { source: 'floor', floor: 6 },
        legwear: { source: 'floor', floor: 3 }, footwear: { source: 'floor', floor: 4 } },
    } })));
    for (const name of Object.values(layerNames)) expect(html).toContain(name);
    for (const label of ['旧图兜底 · 第 2 楼', '第 6 楼', '手动设定', '已移除', '待确认', '湿透', '泪痕', '整串编辑']) {
      expect(html).toContain(label);
    }
    expect(html.match(/aria-label="[^"]+恢复自动继承"/g)).toHaveLength(1);
    expect(html).toContain('林雪 · 下装恢复自动继承');
    expect(html).not.toContain('林雪 · 鞋恢复自动继承');
  });
  it('默认收起诊断，可复制脱敏摘要，并区分 L0 与关闭核验', async () => {
    const report = createDiagnostic(4, 'manual');
    report.path = 'L0';
    report.calls = { total: 1, planning: 1, verification: 0 };
    const render = () => renderToString(createSSRApp(() => h(ConsistencyDetails, { diagnostic: report })));
    const html = await render();
    for (const label of ['一致性诊断', 'aria-expanded="false"', '复制脱敏诊断摘要', 'L0 快速跳过', '整轮写词 1 次']) {
      expect(html).toContain(label);
    }
    report.path = 'off';
    expect(await render()).toContain('未执行 Pass-2');
  });
});
