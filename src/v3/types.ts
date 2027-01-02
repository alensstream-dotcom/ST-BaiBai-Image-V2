import type { Orientation } from '@/backends/size';

export type WorldEra = 'modern' | 'medieval_fantasy' | 'ancient_wuxia' | 'scifi' | (string & {});

export type TimelineKind = 'present' | 'memory' | 'dream' | 'video' | 'hypothetical' | (string & {});

export type GenderKind = 'girl' | 'boy' | 'other';

export type BodySource = 'explicit' | 'inferred';

export type WardrobeSource = 'explicit' | 'inferred' | 'template';

export type WardrobePatchMode = 'replace_all' | 'patch' | 'undress_all' | 'use_preset' | 'observe';

export type OuterClosure = 'closed' | 'open';
export type OuterPlacement = 'worn' | 'draped' | 'waist' | 'held';
export type SleeveStyle = 'normal' | 'rolled';
export type CollarStyle = 'normal' | 'open';

export type ConditionSlot = 'outer' | 'dress' | 'top' | 'bottom' | 'legwear' | 'footwear';

/** 跨楼持续的穿戴态（不随 2 楼瞬态污损过期，直到剧情改变） */
export interface WardrobeWearState {
  outerClosure?: OuterClosure;
  outerPlacement?: OuterPlacement;
  sleeves?: SleeveStyle;
  collar?: CollarStyle;
}

/** 附着在具体衣物槽位上的局部污损/淋湿（脱掉该衣物时自动脱离，绝不传染内搭） */
export type SlotConditionMap = Partial<Record<ConditionSlot, string[]>>;

/** 命名套装预设：用于跨数十/数百楼 100% 精准复现校服、运动服、睡衣、常服等 */
export interface OutfitPreset {
  slotColorSources?: Partial<Record<'outer' | 'dress' | 'top' | 'bottom', BodySource>>;
  id: string;
  name: string;
  occasion?: string;
  source: WardrobeSource;
  outer: string;
  dress: string;
  top: string;
  bottom: string;
  legwear: string;
  footwear: string;
  innerwear: string;
  accessory: string;
  wear?: WardrobeWearState;
}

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
  provisional?: boolean;
  provisionalSource?: 'visible_orphan';
  id: string;
  canonical: string;
  aliases: string[];
  gender: GenderKind;
  notes: string;
}

export interface BodyRecord {
  dimensionSources?: Partial<Record<'hairColor' | 'hairStyle' | 'hairLength' | 'eyeColor' | 'eyeShape' | 'build' | 'extra', BodySource>>;
  hair: string;
  eyes: string;
  body: string;
  extra: string;
  source: BodySource;
}

export interface WardrobeRecord {
  slotColorSources?: OutfitPreset['slotColorSources'];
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
  /** 当前衣橱可信度（explicit > inferred > template），用于后期 observe 精细补全。 */
  source?: WardrobeSource;
  /** 当前激活的命名套装 ID（如 O01，实体存于 V3StoryStore.closets）。 */
  activePresetId?: string;
  /** 跨楼持续的穿戴态（外套开合/搭肩/系腰/手持/卷袖/松领）。 */
  wear?: WardrobeWearState;
  /** 附着在具体衣物槽位上的污损/淋湿条件（脱衣时随该槽清空，不传染其他衣物）。 */
  slotConditions?: SlotConditionMap;
}

export interface SceneRecord {
  worldId: string;
  location: string;
  timeOfDay: string;
  summary: string;
}

export interface WardrobePatchInput {
  mode?: WardrobePatchMode;
  /** 切回衣橱里已保存的命名套装（如 "O01" 或 "校服"）。 */
  usePreset?: string;
  /** 新建或重命名套装时的简短名称（如 "校服"、"运动服"、"风衣常服"）。 */
  presetName?: string;
  /** 场合标签（daily/school/work/gym/home/sleep/swim/formal/hospital）。 */
  occasion?: string;
  /** 服装事实来源（explicit/inferred/template）。 */
  source?: WardrobeSource;
  /** 持久穿戴态增量，填 null 表示恢复默认穿戴态。 */
  wear?: WardrobeWearState | null;
  /** 单件槽位污损增量，填 null 表示清空单件污损。 */
  slotConditions?: SlotConditionMap | null;
  /** 增量追加可换配饰（不影响其余既有配饰）。 */
  addAccessory?: string[];
  /** 精准移除指定配饰（不影响其余既有配饰）。 */
  removeAccessory?: string[];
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
  viewer?: string;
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
  /** 当前激活套装的简短展示名（仅用于诊断，不污染提示词）。 */
  activePresetName?: string;
  /** 仅在当前事件取镜时使用，不写入档案或模型请求。 */
  eyewearOff?: boolean;
}

export interface ShotSnapshot {
  shotId: string;
  viewerId?: string;
  eventId: string;
  timeline: TimelineKind;
  /** 本镜头所属楼层号（可选，用于区分当楼显式特殊穿着与隔楼残留）。 */
  floor?: number;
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

export type SlotVisibilityLevel = 'FULL' | 'PARTIAL' | 'HIDDEN';

export interface SlotVisibilityEntry {
  slot: string;
  level: SlotVisibilityLevel;
  reason?: string;
  compiled?: string;
}

export interface ActorWardrobeDiagnostic {
  id: string;
  canonical: string;
  activePresetId?: string;
  activePresetName?: string;
  source?: WardrobeSource;
  wear?: WardrobeWearState;
  restoredPublic?: boolean;
  visibility: SlotVisibilityEntry[];
  removedMotionConflicts: string[];
  removedActorNlConflicts: string[];
  finalClothingTags: string[];
  estimatedClothingTokens: number;
  captionWordsBefore?: number;
  captionWordsAfter?: number;
  /** 本帧角色标签中核心动作的起始词位（从 1 开始，无动作则省略）。 */
  motionFirstWord?: number;
  budgetTrimmed?: string[];
  budgetOverflow?: boolean;
}

export interface WardrobeFrameDiagnostic {
  shotId: string;
  sourceLine?: number;
  promptHash?: string;
  viewerId?: string;
  removedEffects?: string[];
  removedHairConflicts?: string[];
  baseNlWords?: number;
  framing: string;
  originalFraming?: string;
  finalFraming?: string;
  inferredHairLengths?: Record<string, 'short' | 'medium' | 'long'>;
  hiddenEyeActors?: string[];
  removedInvalidInteractions?: string[];
  assignedPositions?: string[];
  repairedGarmentOwners?: string[];
  repairedTravelActors?: string[];
  rewrittenNameCount?: number;
  backView: boolean;
  removedSceneConflicts: string[];
  removedBaseNlConflicts: string[];
  actors: ActorWardrobeDiagnostic[];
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
  viewer?: string;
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
  /** 可选角色命名套装衣橱（v3.4.0 新增，旧快照缺失时自动从 wardrobes/lastClothed 幂等迁移）。 */
  closets?: Array<[string, OutfitPreset[]]>;
  lastScene: SceneRecord;
}

export interface V3FloorStateExtra {
  version: 3;
  swipe: number;
  floor: number;
  worldId: string;
  snapshot: V3StoryStoreSnapshot;
  /** 本楼逐镜服装编译诊断（可选，供楼层诊断导出排查穿帮/遮挡/冲突清洗）。 */
  wardrobeDiagnostics?: WardrobeFrameDiagnostic[];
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
  /** 动态生成的本楼在场角色带槽位锁定衣橱总表（独立于 1500 字核心记忆，避免被长外貌截断）。 */
  wardrobeGuideText?: string;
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
