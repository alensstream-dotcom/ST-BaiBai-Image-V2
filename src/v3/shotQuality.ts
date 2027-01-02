import type { ShotSnapshot } from './types';

export interface ShotQualityEntry {
  shotId: string;
  sceneKey: string;
  subjectKey: string;
  camera: string;
  framingBucket: string;
  poseFamily: 'standing' | 'sitting' | 'other';
  lowInfo: boolean;
  reasons: string[];
}

export interface PruneRedundantOptions {
  minShots: number;
  taskMode: 'whole' | 'slot' | 'focus';
}

const STRONG_VISUAL_ACTION_RE =
  /泼|洒|溅|喷|呛|摔|砸|打翻|跌倒|摔倒|扑进|扑倒|推开|推门|开门|拉着|扯|掀|脱|褪|解开|解扣|吻|亲|抱|搂|揉|捏|摸|擦|拭|舔|吸|吮|咬(?!唇|下唇|住下唇)|夹|跨坐|骑乘|后入|跪|蹲|趴|躺|卧|遮|捂|挡|举手|挥手|指着|递给|递出|捧着|拿起|端起|握手|握住|抓|掐|绑|拷|哭|流泪|落泪|泣|尖叫|惊呼|瞪大|喘|潮红|发抖|颤抖|忍尿|摩擦|湿透|水渍|鼓包|换上|换完|试穿|自拍|耳语|贴耳|鞠躬|弯腰|下跪|上车|下楼|奔跑|走进|冲进|追|躲|偷窥|门缝|监控|\b(?:kiss|hug|grab|touch|wip(?:e|ing)|pull(?:ing)?|push(?:ing)?|spill|splash|spit|chok|drop|fall|undress|naked|nude|topless|sex|vaginal|oral|fellatio|handjob|footjob|paizuri|cunnilingus|breast|crying|tears|scream|gasp|shush|hand up|arm up|bowing|kneeling|squatting|crouching|lying|straddling|whisper|carrying|pouring|drinking|eating|running)\b/i;

const STAND_POSE_RE = /站姿|站立|站在|立于|迎面走|\bstanding\b/i;
const SIT_POSE_RE = /坐姿|坐在|坐着|落座|\bsitting\b|\bseated\b/i;
const BLAND_TALK_SMILE_RE = /微笑|浅笑|露笑|笑着|交谈|聊天|说话|汇报|对话|站着|坐着|望向|看着|撅嘴|嘟嘴|瞥|撇嘴|摊手|点头|摇头|敷衍|\bsmil(?:e|ing)\b|\btalking\b|\bchatting\b|\bpout(?:ing)?\b|\bshrugging\b/i;

function normalizeSceneKey(location = ''): string {
  return location
    .trim()
    .toLowerCase()
    .replace(/^(?:在|于)/, '')
    .replace(/^小区(?=网球场工地$)/, '')
    .replace(/(客厅|卧室|书房|教室)书桌(?:旁|前|边)?$/, '$1')
    .replace(/(?:室内|里面|内部|门口|门前|门旁|桌旁|桌边|餐桌|衣架前|柜台旁|窗边|一旁)$/g, '')
    .replace(/\s+/g, '');
}

function framingBucket(shotSize = ''): string {
  const s = shotSize.trim().toLowerCase();
  if (!s || /^(?:close-?up|portrait|upper body|bust)$/.test(s)) return 'upper';
  if (/^(?:cowboy shot|medium shot|three-quarter body)$/.test(s)) return 'medium';
  if (/^(?:full body|wide shot|long shot)$/.test(s)) return 'full';
  return s;
}

function detectPoseFamily(text: string): 'standing' | 'sitting' | 'other' {
  if (SIT_POSE_RE.test(text)) return 'sitting';
  if (STAND_POSE_RE.test(text)) return 'standing';
  return 'other';
}

function isStaticDialoguePortrait(text: string, bucket: string): boolean {
  return (bucket === 'upper' || bucket === 'medium') && BLAND_TALK_SMILE_RE.test(text);
}

function wardrobeSignature(shot: ShotSnapshot): string {
  return shot.characters
    .map(c => {
      const w = c.wardrobe;
      if (!w) return `${c.id}:none`;
      return `${c.id}:${w.activePresetId || ''}|${w.outer}|${w.dress}|${w.top}|${w.bottom}|${(w.state || []).join(',')}`;
    })
    .join(';');
}

export function analyzeShotQuality(shots: readonly ShotSnapshot[]): ShotQualityEntry[] {
  return shots.map(shot => {
    const text = [shot.action, shot.evidence].filter(Boolean).join(' ');
    const poseFamily = detectPoseFamily(text);
    const bucket = framingBucket(shot.shotSize);
    const hasStrong = STRONG_VISUAL_ACTION_RE.test(text);
    const hasBland = BLAND_TALK_SMILE_RE.test(text);
    const lowInfo = !hasStrong
      && ((poseFamily !== 'other' && (hasBland || text.trim().length < 28))
        || (poseFamily === 'other' && isStaticDialoguePortrait(text, bucket)));
    const reasons: string[] = [];
    if (lowInfo) reasons.push('static_bland_pose');
    if (hasStrong) reasons.push('has_visual_action');
    return {
      shotId: shot.shotId,
      sceneKey: normalizeSceneKey(shot.location),
      subjectKey: [...shot.characters.map(c => c.id)].sort().join('+'),
      camera: shot.camera,
      framingBucket: bucket,
      poseFamily,
      lowInfo,
      reasons,
    };
  });
}

/**
 * 保守高置信去重：
 * 仅在整楼模式（whole）下，当连续两个镜头同世界、同场景、同主体、同机位、同景别、同服装状态，
 * 且双方均无明确动作转折/道具交互/亲密/强情绪（均为平淡站坐聊天照）时，删除后者，
 * 绝不误删有新物理结果的连戏镜头，也绝不跌破用户指定的 minShots 下限。
 */
export function pruneRedundantLowInfoShots(
  shots: readonly ShotSnapshot[],
  { minShots, taskMode }: PruneRedundantOptions,
): { kept: ShotSnapshot[]; droppedIds: string[] } {
  if (taskMode !== 'whole' || shots.length <= Math.max(1, minShots)) {
    return { kept: [...shots], droppedIds: [] };
  }
  const quality = analyzeShotQuality(shots);
  const kept: ShotSnapshot[] = [];
  const droppedIds: string[] = [];
  let lastKeptIdx = -1;

  for (let i = 0; i < shots.length; i++) {
    const cur = shots[i];
    const qCur = quality[i];
    const canDrop = kept.length + (shots.length - i - 1) >= Math.max(1, minShots);
    if (canDrop && lastKeptIdx >= 0) {
      const prev = shots[lastKeptIdx];
      const qPrev = quality[lastKeptIdx];
      const sameContext =
        prev.worldId === cur.worldId
        && !!qPrev.sceneKey
        && qPrev.sceneKey === qCur.sceneKey
        && !!qPrev.subjectKey
        && qPrev.subjectKey === qCur.subjectKey
        && qPrev.camera === qCur.camera
        && qPrev.framingBucket === qCur.framingBucket
        && qPrev.poseFamily === qCur.poseFamily
        && wardrobeSignature(prev) === wardrobeSignature(cur);
      if (sameContext && qPrev.lowInfo && qCur.lowInfo) {
        droppedIds.push(cur.shotId);
        continue;
      }
    }
    kept.push(cur);
    lastKeptIdx = i;
  }

  return { kept, droppedIds };
}
