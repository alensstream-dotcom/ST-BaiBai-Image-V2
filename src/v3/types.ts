import type { Orientation } from '@/backends/size';

export type WorldEra = 'modern' | 'medieval_fantasy' | 'ancient_wuxia' | 'scifi' | (string & {});

export type TimelineKind = 'present' | 'memory' | 'dream' | 'video' | 'hypothetical' | (string & {});

export type GenderKind = 'girl' | 'boy' | 'other';

export type BodySource = 'explicit' | 'inferred';

export type WardrobePatchMode = 'replace_all' | 'patch' | 'undress_all';

export type CameraKind = 'pov' | 'third_person';

export type V3CallMode = 'single' | 'deep';

export interface WorldRecord {
  id: string;
  name: string;
  era: WorldEra;
  dressCode: string;
  summary: string;
}

export interface IdentityRecord {
  id: string;
  canonical: string;
  aliases: string[];
  gender: GenderKind;
  notes: string;
}

export interface BodyRecord {
  hair: string;
  eyes: string;
  body: string;
  extra: string;
  source: BodySource;
}

export interface WardrobeRecord {
  outer: string;
  dress: string;
  top: string;
  bottom: string;
  legwear: string;
  footwear: string;
  innerwear: string;
  accessory: string;
  state: string[];
  updatedAt: number;
  /** 仅换衣而沿用临时状态时，保留原状态楼号。旧快照默认使用 updatedAt。 */
  stateUpdatedAt?: number;
  /** 仅供本地公共场景投影，不属于当前衣槽或模型上下文。 */
  lastClothed?: Partial<Record<'outer' | 'dress' | 'top' | 'bottom' | 'legwear' | 'footwear', string>>;
}

export interface SceneRecord {
  worldId: string;
  location: string;
  timeOfDay: string;
  summary: string;
}

export interface WardrobePatchInput {
  mode?: WardrobePatchMode;
  outer?: string | null;
  dress?: string | null;
  top?: string | null;
  bottom?: string | null;
  legwear?: string | null;
  footwear?: string | null;
  innerwear?: string | null;
  accessory?: string | null;
  state?: string[] | null;
  clearSlots?: string[];
  clearState?: boolean;
}

export interface BodyPatchInput {
  hair?: string;
  eyes?: string;
  body?: string;
  extra?: string;
  source?: BodySource;
  timeline?: TimelineKind;
}

export interface IdentityUpdateInput {
  id?: string;
  canonical?: string;
  aliases?: string[];
  gender?: GenderKind;
  notes?: string;
  worldId?: string;
  eventId?: string;
  timeline?: TimelineKind;
  body?: BodyPatchInput;
}

export interface Stage1EventInput {
  id: string;
  pos?: string;
  world?: string;
  timeline?: TimelineKind;
  type?: string;
  location?: string;
  timeOfDay?: string;
  summary?: string;
  evidence?: string;
  actors?: string[];
  bodyPatch?: Record<string, BodyPatchInput>;
  wardrobePatch?: Record<string, WardrobePatchInput>;
}

export interface Stage1ShotInput {
  id: string;
  eventId: string;
  pos?: string;
  location?: string;
  lighting?: string;
  visible?: string[];
  camera?: CameraKind;
  shotSize?: string;
  size?: Orientation;
  action?: string;
  evidence?: string;
}

export interface Stage1Output {
  world?: Partial<WorldRecord>;
  sceneEnd?: Partial<Omit<SceneRecord, 'worldId'>>;
  identityUpdates?: IdentityUpdateInput[];
  events?: Stage1EventInput[];
  shots?: Stage1ShotInput[];
}

export interface ShotCharacterSnapshot {
  id: string;
  canonical: string;
  gender: GenderKind;
  body: BodyRecord | null;
  wardrobe: WardrobeRecord | null;
  /** 仅在当前事件取镜时使用，不写入档案或模型请求。 */
  eyewearOff?: boolean;
}

export interface ShotSnapshot {
  shotId: string;
  eventId: string;
  timeline: TimelineKind;
  pos: string;
  worldId: string;
  worldEra: WorldEra;
  location: string;
  lighting: string;
  camera: CameraKind;
  shotSize: string;
  size: Orientation;
  action: string;
  evidence: string;
  characters: ShotCharacterSnapshot[];
}

export interface Stage2CharacterPayload {
  canonical: string;
  gender: GenderKind;
  fixedLook: string;
  currentOutfit: string;
  currentState: string[];
}

export interface Stage2ShotPayload {
  shotId: string;
  pos: string;
  worldEra: WorldEra;
  location: string;
  lighting: string;
  camera: CameraKind;
  shotSize: string;
  size: Orientation;
  action: string;
  evidence: string;
  characters: Stage2CharacterPayload[];
}

export interface Stage2ImageCharacter {
  name: string;
  tag: string;
  nl: string;
}

export interface Stage2ImageOutput {
  shotId: string;
  position?: string;
  size?: Orientation;
  tag: string;
  nl?: string;
  negative?: string;
  characters?: Stage2ImageCharacter[];
}

export interface Stage2Output {
  images: Stage2ImageOutput[];
}

export interface V3StoryStoreSnapshot {
  version: 3;
  worlds: Array<[string, WorldRecord]>;
  identities: Array<[string, IdentityRecord]>;
  bodies: Array<[string, BodyRecord]>;
  wardrobes: Array<[string, WardrobeRecord]>;
  lastScene: SceneRecord;
}

export interface V3FloorStateExtra {
  version: 3;
  swipe: number;
  floor: number;
  worldId: string;
  snapshot: V3StoryStoreSnapshot;
}

export interface V3SentenceAnchor {
  /** 句级锚点 ID，如 P12.1 */
  id: string;
  /** 对应的原始段落 ID，如 P12 */
  paragraphId: string;
  /** 对应的原文物理行（0-based） */
  sourceLine: number;
  text: string;
}

export interface V3SegmentedStory {
  formattedText: string;
  anchors: V3SentenceAnchor[];
  /** 句级 ID / 段落 ID -> { paragraphId, sourceLine } */
  anchorMap: Map<string, { paragraphId: string; sourceLine: number }>;
}

export interface Stage1PromptOptions {
  memoryBlock: string;
  formattedStory: string;
  minShots: number;
  maxShots: number;
  usePreset: boolean;
  jailbreakPrompt?: string;
  /** 可选自定义 V3 第一棒系统提示词（留空回落内置 V3_STAGE1_SYSTEM）。 */
  stage1SystemPrompt?: string;
  /** 动态生成的同世界女角外貌总表与未占用 8 维特征建议池（不占常驻系统提示词字数）。 */
  appearanceGuideText?: string;
  bookMemoryText?: string;
  userNote?: string;
  /** 选段/单槽局部任务说明 */
  taskMode?: 'whole' | 'focus' | 'slot';
  taskHint?: string;
}

export interface Stage2PromptOptions {
  snapshots: Stage2ShotPayload[];
  usePreset: boolean;
  jailbreakPrompt?: string;
  /** 可选自定义 V3 第二棒系统提示词（留空回落内置 V3_STAGE2_SYSTEM）。 */
  stage2SystemPrompt?: string;
  directorExemplarsText?: string;
  nlOn: boolean;
  lockedSize: Orientation | null;
  isRetryMissing?: boolean;
}

export interface SingleVisualActor {
  /** 角色引用 ID（如 C01）或规范名 */
  ref: string;
  /** 仅写本镜动态姿势、视线、表情、手部与交互（如 source#/target#/mutual#），勿重复固定发色与常驻衣橱 */
  motion: string[];
  /** 可选简短英文动作状态句 */
  nl?: string;
}

export interface SingleVisualShot {
  shotId: string;
  /** 本镜共享构图、机位、环境、光影与道具标签 */
  scene: string[];
  /** 1~2 句简洁英文整体画面描述（受 nlOn 开关控制） */
  nl?: string;
  /** 可选局部负面词 */
  negative?: string[];
  /** 与该镜 visible 角色一一对应的动态表现 */
  actors: SingleVisualActor[];
}

export interface SingleCallOutput extends Stage1Output {
  visual?: SingleVisualShot[];
}

export interface SingleCallPromptOptions extends Stage1PromptOptions {
  /** 可选自定义 V3 单次分工系统提示词（留空回落内置 V3_SINGLE_SYSTEM）。 */
  singleSystemPrompt?: string;
  directorExemplarsText?: string;
  nlOn: boolean;
  lockedSize: Orientation | null;
}
