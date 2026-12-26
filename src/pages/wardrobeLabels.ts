import type { Condition, GarmentLayer } from '@/autoTag/wardrobeLayers';

export const layerNames: Record<GarmentLayer, string> = {
  outer: '外套', dress: '连身装', top: '上装', bottom: '下装',
  legwear: '袜类', footwear: '鞋', innerwear: '内层衣物', accessory: '配饰',
};
export const conditionNames: Record<Condition, string> = {
  wet: '湿透', sweat: '汗湿', tearTrail: '泪痕', blood: '血迹', dust: '沾灰',
  stain: '污渍', torn: '破损', rolled: '卷起', open: '敞开', lifted: '掀起', lowered: '拉下',
};
export const statusNames = { set: '穿戴', cleared: '已移除', stale: '待确认' };
