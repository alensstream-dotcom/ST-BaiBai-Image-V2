<script setup lang="ts">
import { computed } from 'vue';
import type { ConsistencyDiagnostic } from '@/autoTag/consistencyDiagnostic';
import Collapsible from '@/components/Collapsible.vue';
import Icon from '@/components/Icon.vue';
import { copyText } from '@/st/clipboard';
import { diagnosticView } from './diagnosticView';

const props = defineProps<{ diagnostic: ConsistencyDiagnostic }>();
const view = computed(() => diagnosticView(props.diagnostic));
</script>

<template>
  <Collapsible :open="false" class="consistency">
    <template #header>
      <span class="headline">
        一致性诊断
        <span class="route">{{ view.route }}</span>
        <span v-if="diagnostic.lintHints.length" class="hits">命中 {{ diagnostic.lintHints.length }} 项</span>
      </span>
    </template>
    <div class="facts">{{ view.title }} · {{ view.calls }}</div>
    <dl>
      <div v-for="section in view.sections" :key="section.label" class="section">
        <dt>{{ section.label }}</dt>
        <dd v-for="(item, i) in section.items" :key="i">{{ item }}</dd>
        <dd v-if="!section.items.length" class="empty">无</dd>
      </div>
    </dl>
    <button type="button" class="bbi-btn bbi-btn-sm" @click="copyText(view.text, '脱敏诊断摘要已复制')">
      <Icon name="copy" /> 复制脱敏诊断摘要
    </button>
  </Collapsible>
</template>

<style scoped>
.consistency { margin: 12px 0; font-size: 13px; }
.headline { display: flex; align-items: baseline; gap: 6px 10px; flex-wrap: wrap; }
.route, .hits { font-size: 12px; }
.route { color: var(--bbi-accent); }
.hits, .facts, .empty { color: var(--bbi-ink-muted); }
.facts { font-size: 12px; }
dl { margin: 8px 0 12px; }
.section { padding: 8px 0; border-top: 1px solid var(--bbi-line); line-height: 1.6; overflow-wrap: anywhere; }
dt { font-weight: 600; }
dd { margin: 3px 0 0; }
.section:has(.empty) { display: flex; gap: 8px; align-items: baseline; }
</style>
