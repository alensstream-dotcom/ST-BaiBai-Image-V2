<script setup lang="ts">
import { computed } from 'vue';
import { layerOrigin, type ActiveWardrobeEntry, type WardrobeOrigin } from '@/autoTag/wardrobe';
import { LAYER_ORDER, layerTokens, type Condition, type Conditions, type GarmentLayer } from '@/autoTag/wardrobeLayers';
import { conditionNames, layerNames, statusNames } from '@/pages/wardrobeLabels';

const props = defineProps<{ item: ActiveWardrobeEntry }>();
defineEmits<{ edit: []; release: [layer: GarmentLayer] }>();

function conditions(values: Conditions) {
  return (Object.keys(values) as Condition[]).filter(k => values[k]).map(k => conditionNames[k]);
}
function sourceLabel({ source, floor }: WardrobeOrigin) {
  if (source === 'manual') return '手动设定';
  return (source === 'image-fallback' ? '旧图兜底 · ' : '') + '第 ' + floor + ' 楼';
}
const physical = computed(() => {
  const { state, conditionOrigins } = props.item;
  return (Object.keys(state.conditions) as Condition[]).filter(k => state.conditions[k]).map(k => ({
    key: k, tag: state.conditions[k], label: conditionNames[k], source: sourceLabel(conditionOrigins?.[k] ?? props.item),
  }));
});
const rows = computed(() => LAYER_ORDER.map(key => {
  const layer = props.item.state.layers[key];
  const origin = layerOrigin(props.item, key);
  return {
    key, layer, source: sourceLabel(origin),
    manual: origin.source === 'manual' && !!layer?.tags.length,
    tags: layer ? layerTokens(layer).join(', ') : '',
    badges: layer ? conditions(layer.conditions) : [],
  };
}));
</script>

<template>
  <li class="wardrobe">
    <header>
      <strong>{{ item.name }}</strong>
      <button type="button" class="bbi-btn bbi-btn-ghost" :aria-label="item.name + ' · 整串编辑'" @click="$emit('edit')">整串编辑</button>
    </header>
    <dl>
      <div v-for="status in physical" :key="status.key" class="layer">
        <dt>人物状态</dt>
        <dd><span class="badge">{{ status.label }}</span> {{ status.tag }}</dd>
        <dd class="origin">{{ status.source }}</dd>
      </div>
      <div v-for="row in rows" :key="row.key" class="layer">
        <dt>{{ layerNames[row.key] }}</dt>
        <dd v-if="row.layer">
          <span v-if="row.layer.state !== 'set'" class="badge" :class="row.layer.state" :title="row.layer.state">
            {{ statusNames[row.layer.state] }}
          </span>
          {{ row.tags }}
          <span v-for="label in row.badges" :key="label" class="badge">{{ label }}</span>
        </dd>
        <dd v-else class="unknown">未记录</dd>
        <dd v-if="row.layer" class="origin">
          {{ row.source }}
          <button v-if="row.manual" type="button" :aria-label="item.name + ' · ' + layerNames[row.key] + '恢复自动继承'"
            title="只清除此层手动覆盖，恢复自动继承" @click="$emit('release', row.key)">恢复</button>
        </dd>
      </div>
    </dl>
    <p v-if="item.state.notes?.length" class="bbi-field-hint">附注 · {{ item.state.notes.join(', ') }}</p>
  </li>
</template>

<style scoped>
.wardrobe {
  min-width: 0;
  padding: 10px 14px;
  background: var(--bbi-surface);
  border: 1px solid var(--bbi-line);
  border-radius: var(--bbi-radius);
  overflow-wrap: anywhere;
  container-type: inline-size;
}
header {
  display: flex; align-items: center; justify-content: space-between;
  gap: 6px; margin-bottom: 8px; font-size: 15px;
}
header button { flex: none; font-size: 12px; padding: 5px 10px; }
dl, dd { margin: 0; }
.layer {
  display: grid;
  grid-template-columns: 4.2em 1fr auto;
  align-items: baseline;
  gap: 2px 8px;
  padding: 7px 0;
  border-top: 1px solid var(--bbi-line);
  line-height: 1.5;
  font-size: 13px;
}
dt, .origin, .unknown { color: var(--bbi-ink-muted); font-size: 12px; }
.origin { text-align: right; }
.origin button {
  background: none; border: 0; padding: 2px 4px; color: var(--bbi-accent);
  cursor: pointer; text-decoration: underline; text-underline-offset: 3px; font: inherit;
}
.badge {
  display: inline-block;
  background: var(--bbi-surface-2);
  color: var(--bbi-ink-soft);
  padding: 1px 7px;
  border-radius: var(--bbi-radius-pill);
  font-size: 11px;
}
.cleared { border: 1px solid var(--bbi-line); }
.stale { color: var(--bbi-accent); }
@container (max-width: 350px) {
  .layer { grid-template-columns: 4.2em 1fr; }
  .origin { grid-column: 2; text-align: left; }
}
</style>
