import { persistentAccessories, extractGarmentColor, isPulloverOuter } from './clothingCompiler';
import { tokenKey } from '@/autoTag/visibilityMask';
import type { STMessage } from '@/st/context';
import {
  appearanceDimensions, dimensions, inferFallbackAppearance, normalizeAppearanceForRender, stableIndex, unlockedAppearanceParts,
  buildAppearanceDiversityGuide, mergeBodySlotPreservingDims,
} from './appearancePool';
import { collectVisualRequirements, isFramingTag, isOverheadFraming, reconcileFraming, selectedSentence } from './frameIntent';
import { deriveRenderHair } from './hairProjection';
import type {
  BodyPatchInput, BodyRecord, ConditionSlot, IdentityRecord, IdentityUpdateInput, OutfitPreset,
  SceneRecord, ShotSnapshot, SlotConditionMap, Stage1EventInput, Stage1Output, Stage2ShotPayload,
  V3FloorStateExtra, V3SegmentedStory, V3StoryStoreSnapshot, WardrobeFrameDiagnostic, WardrobePatchInput, WardrobeRecord,
  WardrobeSource, WardrobeWearState, WorldRecord,
} from './types';
import {
  buildWardrobeTemplateSuggestions, getWardrobeTemplateById, templateToPreset,
} from './wardrobePool';

export const BBI_V3_STATE_EXTRA_KEY = 'bbi_v3_state';

export const SLOTS = ['outer', 'dress', 'top', 'bottom', 'legwear', 'footwear', 'innerwear', 'accessory'] as const;
export const CONDITION_SLOTS: readonly ConditionSlot[] = ['outer', 'dress', 'top', 'bottom', 'legwear', 'footwear'] as const;
const LOOK = ['hair', 'eyes', 'body', 'extra'] as const;
const SCENE = ['location', 'timeOfDay', 'summary'] as const;
const MAX_PRESETS_PER_CHARACTER = 12;
const trim = (s?: string) => s?.trim() ?? '';
const unique = (values: string[]) => [...new Set(values.filter(Boolean))];
const emptyScene = (worldId: string): SceneRecord => ({ worldId, location: '', timeOfDay: '', summary: '' });

function describe<T>(record: T | null, keys: readonly (keyof T)[]) {
  return record ? unique(keys.map(k => String(record[k]))).join(', ') : '';
}

function allocate(map: ReadonlyMap<string, unknown>, prefix: 'C' | 'W', reserved: Set<string>) {
  for (let i = 1; ; i++) {
    const id = prefix + String(i).padStart(prefix === 'C' ? 2 : 1, '0');
    if (!map.has(id) && !reserved.has(id)) return id;
  }
}

function findIdentity(identities: Map<string, IdentityRecord>, name: string) {
  if (!name) return;
  if (identities.has(name)) return identities.get(name);
  let match: IdentityRecord | null | undefined;
  for (const person of identities.values()) {
    if (person.canonical === name) return person;
    if (person.aliases.includes(name)) match = match === undefined ? person : null;
  }
  return match ?? undefined; // 简称有歧义时不猜测
}

const SHARED_TITLES = new Set(('姐姐 妹妹 哥哥 弟弟 学姐 学长 学弟 学妹 同学 老师 小姐 大小姐 少爷 大少爷 夫人 女士 先生 '
  + '队长 副队长 警官 局长 老板 经理 医生 护士 大叔 阿姨 男人 女人 女生 男生 女孩 男孩 主角 主人公 随从 管家 秘书 '
  + '执事 职员 前辈 后辈 班长 会长 部长 组长 师兄 师姐 师弟 师妹 前女友 女友 男友 室友 朋友 同事 店员 保安').split(' '));

export function isSharedTitleAlias(alias: string): boolean {
  return SHARED_TITLES.has(alias)
    || /^.(?:学姐|学长|学弟|学妹|老师|同学|小姐|少爷|队长|警官|医生|老板|经理|先生|女士|夫人|前辈|哥|姐|弟|妹)$/u.test(alias);
}

function shortName(name: string) {
  if (isSharedTitleAlias(name)) return '';
  if (/^\p{Script=Han}{3}$/u.test(name)) return [...name].slice(1).join('');
  return name.includes('·') ? name.split('·')[0] : '';
}

function singleTypo(a: string, b: string) {
  if (!/^\p{Script=Han}{2,}$/u.test(a) || !/^\p{Script=Han}{2,}$/u.test(b)) return false;
  const left = [...a], right = [...b];
  return left.length === right.length && left.filter((c, i) => c !== right[i]).length === 1;
}

const PLACEHOLDER_CANONICAL_SUFFIX = /(?:母亲|妈妈|父亲|爸爸|岳母|岳父|男友|女友|女学生|男学生|学生|女生|男生|女孩|男孩|女子|女人|少女|美女|少妇|熟女|御姐|妹子|姑娘|妇人|室友|同学|老师|班主任|医生|大夫|护士|店员|服务员|老板|民工|师傅|徒弟|副局长|局长|处长|部长|路人|壮汉|保安|阿姨|大叔|保镖|司机|秘书|前台|房东|邻居|老头|老妇|陌生人|神秘人|黑衣人|目标|猎物|对象|实验体|人质|校花|班花)(?:[甲乙丙丁戊己庚辛一二三四五六七八九十\dA-Za-z]+号?)?$/u;
const PLACEHOLDER_CODENAME = /^(?:(?:目标|猎物|对象|实验体|人物|角色|女孩|女生|女子|女人|少女|男生|男子|男人|路人|陌生|神秘|未知|无名|某)[一二三四五六七八九十\dA-Za-z甲乙丙丁]+号?|第?[一二三四五六七八九十\d]+号(?:目标|猎物|女|男|人物|女孩|女子|女生)?)$/u;

export function isPlaceholderCanonical(name: string): boolean {
  const n = trim(name);
  if (!n) return false;
  return SHARED_TITLES.has(n) || PLACEHOLDER_CANONICAL_SUFFIX.test(n) || PLACEHOLDER_CODENAME.test(n);
}

const FEMALE_LOOK_CUE = /\b(?:large breasts|medium breasts|small breasts|breasts|busty|curvaceous|hourglass|mature woman|young woman|woman|girl|female|feminine|skirt|dress|blouse|lipstick)\b/;
const MALE_LOOK_CUE = /\b(?:man|male|boy|beard|stubble|muscular male|broad shoulders|adam'?s apple)\b/;

function normalizeUpdateGender(update: IdentityUpdateInput, prev?: IdentityRecord): IdentityRecord['gender'] {
  const raw = update.gender ?? prev?.gender ?? 'other';
  if (raw === 'boy' && update.body) {
    const look = [update.body.hair, update.body.body, update.body.extra].filter(Boolean).join(', ').toLowerCase();
    if (FEMALE_LOOK_CUE.test(look) && !MALE_LOOK_CUE.test(look)) return 'girl';
  }
  return raw;
}

// 临时登记和现实存档沿用同一 ID，但只写入各自时间线上的别名。
function writeIdentity(identities: Map<string, IdentityRecord>, id: string, update: IdentityUpdateInput) {
  const person = identities.get(id);
  const name = trim(update.canonical);
  const aliases = (update.aliases ?? []).map(trim);
  const exactOldAliasPromote = !!person && !!name && !update.body
    && !isPlaceholderCanonical(name)
    && !isSharedTitleAlias(person.canonical)
    && aliases.includes(person.canonical);
  const shouldPromote = !!person && !!name && (person.provisional || !isPlaceholderCanonical(name))
    && (isPlaceholderCanonical(person.canonical) || exactOldAliasPromote);
  const canonical = person && !shouldPromote && person.canonical !== shortName(name) ? person.canonical : (name || person?.canonical || '');
  if (!canonical) throw new TypeError('新角色缺少 canonical');
  // 替换记录，避免改到正在用于现实时间线的同一对象。
  identities.set(id, {
    id, canonical,
    ...(person?.provisional && !name && { provisional: true, provisionalSource: person.provisionalSource }),
    aliases: unique([...(person?.aliases ?? []), person?.canonical ?? '', name, ...aliases, shortName(canonical)])
      .filter(a => a !== canonical),
    gender: normalizeUpdateGender(update, person),
    notes: trim(update.notes) || person?.notes || '',
  });
}

function register(
  identities: Map<string, IdentityRecord>, update: IdentityUpdateInput, reserved: Set<string>,
  batch: IdentityUpdateInput[], remap: Map<string, string>, promoted?: Set<string>,
  occupiedIds?: ReadonlySet<string>,
) {
  const name = trim(update.canonical);
  const requested = trim(update.id);
  const short = shortName(name);
  const byId = identities.get(remap.get(requested) ?? requested);
  const direct = findIdentity(identities, name);
  const abbreviated = findIdentity(identities, short);
  const rawAliases = (update.aliases ?? []).map(trim).filter(a => a && !isSharedTitleAlias(a));
  const aliasHits = rawAliases.map(a => findIdentity(identities, a));
  const candidates = [
    direct, abbreviated?.canonical === short ? abbreviated : undefined, byId,
    ...aliasHits,
  ];
  const updateGender = normalizeUpdateGender(update);
  const sameOrCompatibleGender = (candidate: IdentityRecord) =>
    !updateGender || updateGender === 'other' || candidate.gender === 'other' || candidate.gender === updateGender;
  const person = candidates.find(candidate => {
    if (!candidate) return false;
    if (!name) return true;
    // 既保护先前重映射过的 ID，也为本批尚未处理的原名保留其已有档案。
    if (requested && batch.some(other => other.id && other.id !== requested && other.canonical && other.canonical !== name
      && (remap.get(other.id) === candidate.id || other.canonical === candidate.canonical))) return false;
    if (candidate.canonical === name) return true;
    if (candidate.provisional && candidate === byId && sameOrCompatibleGender(candidate)) return true;
    // 无名描述/关系/代号占位（如「目标一」「马尾女学生」「盈盈妈妈」）揭晓真名时原地合并升格，
    // 要求同性别且由非共享泛称别名或同 ID 指向，绝不误并两个不同真名的双胞胎。
    const canPromotePlaceholder = isPlaceholderCanonical(candidate.canonical)
      && !isPlaceholderCanonical(name)
      && sameOrCompatibleGender(candidate)
      && (candidate === byId || aliasHits.includes(candidate));
    if (canPromotePlaceholder) return true;
    // 通用兜底：新角色的非泛称别名精确等于现存唯一同性别角色的 canonical，且未传新 body（模型视其为老角改名）。
    if (!update.body && !isPlaceholderCanonical(name) && sameOrCompatibleGender(candidate)
      && rawAliases.includes(candidate.canonical)) {
      return true;
    }
    if (isSharedTitleAlias(name) || isSharedTitleAlias(candidate.canonical)) return false;
    if (candidate === direct && candidate.aliases.includes(name)) return true;
    if (candidate.canonical === short) return true;
    // 仅在 ID 或非泛称别名已指向候选人时容忍笔误，不能在全书按一字之差猜人。
    return singleTypo(candidate.canonical, name);
  });
  if (person && name && !isPlaceholderCanonical(name)
    && (isPlaceholderCanonical(person.canonical) || (!update.body && rawAliases.includes(person.canonical)))) {
    promoted?.add(person.id);
  }
  const taken = new Set([...reserved, ...(occupiedIds ?? [])]);
  const canUseRequested = /^C\d+$/.test(requested) && !identities.has(requested) && !occupiedIds?.has(requested);
  const id = person?.id ?? (canUseRequested ? requested : allocate(identities, 'C', taken));
  writeIdentity(identities, id, update);
  if (requested) remap.set(requested, id);
  return id;
}

const EMPTY_VISUAL = /^(?:none|n\/a|na|null|nil|empty|unknown|nothing|无|没有|暂无)$/i;
const INTERNAL_REF = /\b[CW]\d+\b/i;

export function isVisualFragment(value: string) {
  return !!value && !EMPTY_VISUAL.test(value) && !INTERNAL_REF.test(value.replace(/_/g, ' '));
}

export function visualFragments(value: string) {
  return value.split(/[,，;；\n]+/).map(trim);
}

export function splitVisualTags(value: string) {
  return visualFragments(value).filter(isVisualFragment);
}

const CHINESE_FRAGMENT = /[\u4e00-\u9fff]/;

export function isEnglishVisualTag(tag: string): boolean {
  return /[A-Za-z]{2,}/.test(tag) && !CHINESE_FRAGMENT.test(tag);
}

export function hasEnglishVisualTags(value = ''): boolean {
  return splitVisualTags(value).some(isEnglishVisualTag);
}

function hasUnrenderableChineseFragment(value: string): boolean {
  return splitVisualTags(value).some(tag => CHINESE_FRAGMENT.test(tag));
}

function bodySlotsToRepair(body?: BodyRecord) {
  if (!body) return [...LOOK];
  const hasChinese = LOOK.some(key => hasUnrenderableChineseFragment(body[key]));
  if (hasChinese || !LOOK.some(key => hasEnglishVisualTags(body[key]))) {
    return LOOK.filter(key => hasUnrenderableChineseFragment(body[key]) || !hasEnglishVisualTags(body[key]));
  }
  // 0 中文且已有有效英文的成熟档案：只补缺失的核心三槽（hair/eyes/body），不把仅 extra 留空的旧档误报成「外貌非英文」。
  return (['hair', 'eyes', 'body'] as const).filter(key => !hasEnglishVisualTags(body[key]));
}

const words = (tag: string) => tokenKey(tag).replace(/[-\s]+/g, ' ');
const EXPRESSION = new Set((
  'smile smiling grin grinning smirk smirking pout pouting frown frowning scowl glare glaring blush blushing '
  + 'crying teary sobbing laughing giggling wincing gasping shouting screaming composed cold dominant panicked '
  + 'flustered nervous anxious angry furious annoyed shy embarrassed shocked surprised scared frightened terrified '
  + 'worried happy cheerful sad depressed somber relaxed tense stern confident playful tired exhausted determined '
  + 'resolved vulnerable defiant weak trembling helpless relieved guilty jealous smug mocking cunning malicious'
).split(' '));
const MODIFIER = /^(?:slight|slightly|soft|softly|sweet|sweetly|bright|brightly|subtle|subtly|very|faint|faintly|gentle|gently)$/;

// 整条必须是表情或情绪。cold beauty、calm dark eyes 等带外貌中心词的短语原样保留。
export function isTransientExpression(tag: string) {
  const parts = words(tag).replace(/\bteary eyes\b/g, 'teary').replace(/ expression$/, '').split(' ');
  return parts.some(word => EXPRESSION.has(word))
    && parts.every(word => EXPRESSION.has(word) || MODIFIER.test(word));
}

const TRANSIENT_MARK = /\b(?:bite marks?|hickeys?|kiss marks?|love bites?|bruise[ds]?|bleeding(?: cut)?|nosebleed|blood on|bloody|bloodstain(?:ed)?|scratch(?:es)?|bandage[ds]?|band ?aid|wound(?:ed|s)?|gunshot wounds?|(?:minor )?scrapes?|cut on (?:arm|hand|face|forearm)|swollen|red marks?|finger marks?|slap marks?|handprints?|palm prints?|reddened cheeks?|blurred unfocused eyes|blinded eyes(?: closed)?|milk tea splash(?:es)?|cream smudges?|gray powder|powder on face|dust smudges?|(?:soot|ash(?: and soot)?)(?: smudges?)?|sweat(?:y|ing|drops?)?|soaked|drenched|wet|mud(?:dy| stains?)|dirt(?:y| stains?)|tears?|teary)\b/;

export function isTransientMark(tag: string): boolean {
  return TRANSIENT_MARK.test(words(tag));
}

export function isKinshipClonePhrase(tag: string): boolean {
  const key = words(tag);
  return /\b(?:identical )?twins?\b(?! (?:braids?|tails?|buns?|ponytails?|pigtails?|drills?|spiral|curls?|waves?|ringlets?|locks?|ribbons?|bows?|clips?|hairpins?|hair ties?)\b)/.test(key)
    || /\b(?:(?:subtle|slight|strong|close|striking) )?resembl(?:es?|ing|ance to)\b/.test(key)
    || /\blooks?(?: just| almost| slightly)? like\b/.test(key)
    || /\b(?:older|elder|younger|little|big) (?:sister|brother) (?:of|to)\b/.test(key);
}

// 只匹配指定物件和否定关系，避免误杀 no makeup、no bra、one barefoot 等原生标签。
const EYEWEAR = /\b(?:glasses|eyeglasses|spectacles|sunglasses)\b/;
// 按整个标签取舍，后置的 lost in sea、removed during ... 等只需判到状态词。
const ABSENT_EYEWEAR = new RegExp(
  '^(?:no|without|not wearing) (?:[\\w-]+ ){0,2}' + EYEWEAR.source
  + '|' + EYEWEAR.source + ' (?:lost|missing|removed|off|gone|broken|taken off)\\b'
  + '|\\b(?:took off|taking off|removed|lost|missing|without|no longer wearing) (?:[\\w-]+ ){0,4}' + EYEWEAR.source,
);
export const hasEyewear = (tag: string) => EYEWEAR.test(tokenKey(tag));
export const isAbsentEyewear = (tag: string) => ABSENT_EYEWEAR.test(tokenKey(tag));

const ITEM = '(?:bandages?|shoes?|boots?|socks?|crown|hairpin|glasses|jacket|coat|outerwear|tie|hat|bag|ring|bracelet|necklace|watch|gloves?)';
const ABSENT_ITEM = new RegExp(
  '\\b(?:bandage free|no longer wearing|' + ITEM + ' (?:missing|lost|gone|removed|taken off|off)'
  + '|(?:missing|lost|removed|without) (?:(?:one|a|an|the|her|his|their) )?(?:\\w+ ){0,3}' + ITEM + ')\\b',
);
export const isAbsentItem = (tag: string) => ABSENT_ITEM.test(words(tag)) || isAbsentEyewear(tag);

const BODY_PART_TAIL = /^(?:and )?(?:face|cheeks?|neck|collarbone|clavicle|shoulders?|chest|breasts?|back|arms?|forearms?|wrists?|hands?|waist|stomach|abdomen|hips?|thighs?|legs?|knees?|ankles?|foot|feet)$/;

// 非永久外貌：医疗辅具、职业身份词、随身包具/手持外物，严禁污染固定 body/extra 槽。
const MEDICAL_AID = /\b(?:(?:walking |forearm |underarm )?crutch(?:es)?|(?:(?:arm|leg|wrist|foot|ankle) )?in (?:a )?(?:plaster |medical )?cast|plaster cast|cast on (?:arm|leg|wrist|hand)|wheelchair|arm sling|neck brace|iv drip|medical brace|splint|stethoscope(?: around neck)?|walking stick|cane)\b/;
const OCCUPATION_TITLE = /^(?:(?:hospital|clinic|female|male|young|senior|chief|head|private|personal|high school|middle school|college|university|office|company|boutique|store|shop|massage|medical|school|male|department) )*(?:doctor|physician|surgeon|nurse|teacher|professor|instructor|student|schoolgirl|schoolboy|secretary|assistant|boss|ceo|manager|director|waiter|waitress|clerk|cashier|salesperson|receptionist|guard|policeman|policewoman|police officer|officer|worker|laborer|therapist|apprentice)$/;
const CARRY_BAG = /\b(?:(?:school |student |canvas |leather |small |large |designer |black |white |brown )?(?:backpacks?|school ?bags?|handbags?|shoulder bags?|tote bags?|crossbody bags?|briefcases?|suitcases?|luggage|umbrellas?))\b/;
const WATCH_EXTRA = /(?:^| )(?:wrist ?|smart ?|pocket )?watch(?:es)?$|(?:手表|腕表)$/;
const PRIVATE_ANATOMY = /\b(?:(?:sparse |trimmed |neat |small triangle of |shaved |hairless )?pubic hair|(?:pink |dark |erect |hard |small |large |puffy )?nipples?|areolas?|pussy|vulva|clitoris|labia|vagina|anus|penis|cock|dick|erect penis|erection|testicles|scrotum|genitals?)\b/;

export function isNonPermanentExtra(tag: string): boolean {
  const key = words(tag);
  return MEDICAL_AID.test(key) || OCCUPATION_TITLE.test(key) || CARRY_BAG.test(key) || WATCH_EXTRA.test(key);
}

export function isPrivateAnatomy(tag: string): boolean {
  return PRIVATE_ANATOMY.test(words(tag));
}

export function cleanBodyFragments(value = ''): string[] {
  const parts = visualFragments(value);
  const keep: string[] = [];
  let dropBodyTail = false;
  for (const tag of parts) {
    if (!isVisualFragment(tag)) { dropBodyTail = false; continue; }
    if (dropBodyTail && BODY_PART_TAIL.test(words(tag))) {
      if (/^and /i.test(words(tag))) dropBodyTail = false;
      continue;
    }
    dropBodyTail = false;
    if (isTransientMark(tag)) {
      if (/\b(?:across|on|over|along)\b/.test(words(tag))) dropBodyTail = true;
      continue;
    }
    if (
      isKinshipClonePhrase(tag)
      || isTransientExpression(tag)
      || isAbsentEyewear(tag)
      || isNonPermanentExtra(tag)
      || isPrivateAnatomy(tag)
    ) continue;
    keep.push(tag);
  }
  return keep;
}

function cleanLook(value = '', key: typeof LOOK[number] | typeof SLOTS[number]) {
  // 无污染时保留原排版，尤其是换行分隔的发型描述。
  const parts = visualFragments(value);
  if (key === 'body' || key === 'extra') {
    const keep = cleanBodyFragments(value);
    return keep.length === parts.length ? trim(value) : keep.join(', ');
  }
  const keep = parts.filter(tag => {
    if (!isVisualFragment(tag)) return false;
    if (key === 'hair' || key === 'eyes') return true;
    // 旧衣槽不重新套用动作过滤，避免丢失 raised collar 等实物细节。
    return !isAbsentItem(tag);
  });
  return keep.length === parts.length ? trim(value) : keep.join(', ');
}

function mergeBody(
  old: BodyRecord | undefined,
  patch: BodyPatchInput,
  preserveHairEyes = false,
  allowExplicitOverwrite = false,
): BodyRecord {
  const hadOld = !!old;
  const oldSource = old?.source ?? 'inferred';
  const oldFilledCount = old ? LOOK.filter(k => !!trim(old[k])).length : 0;
  const oldHasAnyEnglish = old ? LOOK.some(k => hasEnglishVisualTags(old[k])) : false;
  const oldEnglishCount = old ? LOOK.filter(k => hasEnglishVisualTags(old[k])).length : 0;
  // 已成熟建档（至少 2 槽非空）的 explicit 档案在无明确变更事件时锁死已有槽位，防止后续楼层顺手重发 identityUpdates 导致换脸/改发色。
  // 但若旧档案全是非英文（例如误写成了中文），不锁死，允许后续纯英文外貌原地覆盖自愈！
  const lockExistingExplicit = hadOld && oldSource === 'explicit' && !allowExplicitOverwrite
    && (oldHasAnyEnglish ? oldEnglishCount >= 2 : oldFilledCount >= 2);
  const next: BodyRecord = { hair: '', eyes: '', body: '', extra: '', source: 'inferred', ...old };
  for (const key of LOOK) {
    let value = cleanLook(patch[key], key);
    if (!value) continue;
    const oldValue = next[key];
    const oldHasEn = hasEnglishVisualTags(oldValue);
    const newHasEn = hasEnglishVisualTags(value);
    // 保留纯中文旧档兼容性，但含有效英文的补丁只写可生图词。
    if (oldHasEn && !newHasEn) continue;
    if (newHasEn && hasUnrenderableChineseFragment(value)) {
      value = splitVisualTags(value).filter(isEnglishVisualTag).join(', ');
    }
    // 修复中文脏档时保留槽内已有效的英文维度，绕过成熟外貌的锁。
    if (oldValue && newHasEn && (!oldHasEn || hasUnrenderableChineseFragment(oldValue))) {
      const oldEnglish = splitVisualTags(oldValue).filter(isEnglishVisualTag).join(', ');
      next[key] = oldEnglish ? mergeBodySlotPreservingDims(value, oldEnglish, key) : value;
      if (patch.source === 'explicit') next.source = 'explicit';
      continue;
    }
    if (next.dimensionSources) {
      if (patch.source !== 'explicit') continue;
      const sources = { ...next.dimensionSources };
      const accepted = splitVisualTags(value).flatMap(tag => unlockedAppearanceParts(key, tag, sources));
      if (!accepted.length) continue;
      for (const tag of accepted) for (const dim of appearanceDimensions(key, tag)) sources[dim] = 'explicit';
      next.dimensionSources = sources;
      next[key] = mergeBodySlotPreservingDims(oldValue, accepted.join(', '), key);
      next.source = 'explicit';
      continue;
    }
    if (preserveHairEyes && (key === 'hair' || key === 'eyes') && next[key]) continue;
    if (!next[key]) {
      // 原槽为空：无论 explicit 还是 inferred 都允许补全，保证 4 槽零留白。
      next[key] = value;
      if (patch.source === 'explicit') next.source = 'explicit';
      continue;
    }
    if (patch.source !== 'explicit') continue;
    if (lockExistingExplicit) continue;
    if (!allowExplicitOverwrite && hadOld && oldSource === 'inferred') {
      // 旧档案本是 inferred，本次为正文首次明确揭晓外貌：升级为 explicit 并做维度级保留合并（不洗白旧未提维度）。
      next[key] = mergeBodySlotPreservingDims(next[key], value, key);
      next.source = 'explicit';
    } else {
      next[key] = value;
      next.source = 'explicit';
    }
  }
  return next;
}

// 逐个标签过滤，避免动作混入任意衣物槽或附着状态。
const MOTION = /\b(?:(?:lift|pull|hold|adjust|push|reach|touch)(?:s|ed|ing)?|(?:tug|drag)(?:s|ged|ging)?|grab(?:s|bed|bing)?|(?:rais|remov|tak)(?:es?|ed|ing)|put(?:s|ting)?|hands?\s+(?:up|on|over))\b|掀|提起|拉[起开下扯]|扯开|抓住|抬手|脱下|穿上|举起|撩起|伸进|拽/iu;

function isStableTag(tag: string) {
  return !MOTION.test(words(tag)) && !isAbsentItem(tag);
}

const NON_VISUAL_STATUS = /^(?:(?:early|newly|recently|secretly|possibly) )?pregnant$|^early pregnancy$/;
const WARDROBE_STATE_NOISE = /^(?:clean|neat|tidy|formal|work|casual|sporty|sexy|daily|everyday|normal|ordinary|dressed|home ?wear|sleep ?wear|lounge ?wear|home pajamas?|school uniforms?|pleated skirt outfits?)$/;

export function stableStateTags(value: string) {
  return splitVisualTags(value).filter(tag => {
    const key = words(tag);
    // 只在状态槽中接受已拉下的裤子，仍过滤 pulling down 等进行中的动作与纯元数据/风格废词。
    return key === 'pulled down pants'
      || (isStableTag(tag) && !NON_VISUAL_STATUS.test(key) && !WARDROBE_STATE_NOISE.test(key) && !isTransientExpression(tag));
  });
}

const TRANSIENT_LOWER_EXPOSURE = /\b(?:bottomless|(?:nude|naked) below (?:the )?waist|(?:briefs|panties|underwear) (?:down|lowered)|(?:shorts|pants|trousers) (?:down|lowered)|wet panties|erect(?: penis)?)\b/;
const TRANSIENT = new RegExp(
  '\\b(?:damp|smudge|dirt|dusty?|barefoot|bare foot|cut mark|soaking|stains?|stained|blood|mud|tearing'
  + '|scuffed|torn|ripped|disheveled|messy|rumpled|wrinkled|flower crown|vine crown|crying'
  + '|flushed|frightened|pale|anxious|embarrassed|shy|angry|shocked|plastic bag|head covered|covered with'
  + '|blindfold(?:ed)?|gagged|handcuffed|tied up|bound|in sea|in water|lying on|drunk|aroused|just woke up'
  + '|sleeping|unconscious|asleep|passed out|fainted|half undressed|unbuttoned (?:shirt|blouse|pants|trousers|fly)|unzipped|open fly'
  + '|lowered (?:trousers|pants)|(?:pants|trousers) down|pulled down pants|exposed (?:penis|pussy|breasts)|topless|no bra'
  + '|(?:semen|cum)[- ]?stained|cum on|torn crotch'
  + '|exposed makeshift bomb vest|dead|erection)\\b|' + TRANSIENT_MARK.source,
);
const transient = (tag: string) => TRANSIENT.test(words(tag)) || TRANSIENT_LOWER_EXPOSURE.test(words(tag));

const SOURCE_RANK: Record<WardrobeSource, number> = { template: 1, inferred: 2, explicit: 3 };

function cleanWearState(wear?: WardrobeWearState | null): WardrobeWearState | undefined {
  if (!wear) return undefined;
  const out: WardrobeWearState = {};
  if (wear.outerClosure === 'open' || wear.outerClosure === 'closed') out.outerClosure = wear.outerClosure;
  if (wear.outerPlacement === 'worn' || wear.outerPlacement === 'draped'
    || wear.outerPlacement === 'waist' || wear.outerPlacement === 'held') {
    out.outerPlacement = wear.outerPlacement;
  }
  if (wear.sleeves === 'normal' || wear.sleeves === 'rolled') out.sleeves = wear.sleeves;
  if (wear.collar === 'normal' || wear.collar === 'open') out.collar = wear.collar;
  return Object.keys(out).length ? out : undefined;
}

function sameLayer(outer: string, item: string) {
  const a = words(outer), b = words(item);
  if (!a || !b) return false;
  if (a === b) return true;
  const color = extractGarmentColor(a);
  if (!color || color !== extractGarmentColor(b)) return false;
  const noun = /\b(?:vest|sweater|hoodie|jacket|coat|cardigan|blazer|shirt)$/;
  if (!noun.test(a) || a.match(noun)?.[0] !== b.match(noun)?.[0]) return false;
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return short.split(' ').every(word => long.split(' ').includes(word));
}

type Layers = Partial<Pick<WardrobeRecord, 'outer' | 'top' | 'slotConditions' | 'wear'>>;
function reconcileGarmentLayers(next: Layers, previous?: Layers) {
  const outer = next.outer ?? '';
  if (next.wear?.outerClosure && isPulloverOuter(outer)) {
    next.wear = { ...next.wear };
    delete next.wear.outerClosure;
    if (!Object.keys(next.wear).length) delete next.wear;
  }
  if (!outer || !next.top) return;
  const parts = splitVisualTags(next.top);
  const kept = parts.filter(item => !sameLayer(outer, item));
  if (kept.length === parts.length) return;
  const prior = splitVisualTags(previous?.top ?? '').filter(item =>
    !sameLayer(outer, item) && !isGenericGarment(item) && !isSpecialSceneGarment(item));
  next.top = (kept.length ? kept : prior).join(', ');
  const conditions = next.slotConditions;
  if (conditions?.top?.length) {
    conditions.outer = [...new Set([...(conditions.outer ?? []), ...conditions.top])];
    if (!kept.length) delete conditions.top;
  }
  // 纠正误填并恢复原内搭时，原内搭本身没有被替换。
  if (!kept.length && next.top && next.top === previous?.top && previous.slotConditions?.top) {
    next.slotConditions ??= {};
    next.slotConditions.top = [...previous.slotConditions.top];
  }
}

/** 套装本体只保留外套天然开合与正常穿着基线，绝不把临时解开的领口、卷袖或手拿/搭肩/系腰态永久焊死到衣柜预设。 */
function presetWear(wear?: WardrobeWearState | null, outer = ''): WardrobeWearState | undefined {
  if (!wear) return undefined;
  const out: WardrobeWearState = {};
  if (wear.outerClosure === 'open' || wear.outerClosure === 'closed') out.outerClosure = wear.outerClosure;
  if (isPulloverOuter(outer)) delete out.outerClosure;
  if (wear.outerPlacement === 'worn') out.outerPlacement = 'worn';
  return Object.keys(out).length ? out : undefined;
}

const UPPER_INNER_ONLY = /\b(?:bra|bralette|bustier|pasties)\b/i;
const LOWER_INNER_ONLY = /\b(?:panties|thong|briefs|boxers|underwear)\b/i;

/** 脱去胸罩/上身全裸时，从合并内衣串（如 "cute white bra and panties"）中仅剥除 bra，保留 panties。 */
export function stripBraFromInnerwear(innerwear: string): string {
  const out: string[] = [];
  for (const part of splitVisualTags(innerwear)) {
    const k = words(part);
    if (!UPPER_INNER_ONLY.test(k)) {
      out.push(part);
      continue;
    }
    if (!LOWER_INNER_ONLY.test(k)) continue;
    const stripped = part
      .replace(/\b(?:matching\s+)?(?:sports\s+|lace\s+|cotton\s+|silk\s+)?(?:bra|bralette|bustier)\s*(?:and|&|\+)\s*/gi, '')
      .replace(/\s*(?:and|&|\+)\s*(?:matching\s+)?(?:sports\s+|lace\s+|cotton\s+|silk\s+)?(?:bra|bralette|bustier)\b/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    if (stripped) out.push(stripped);
  }
  return out.join(', ');
}

function cleanSlotConditions(map?: SlotConditionMap | null): SlotConditionMap | undefined {
  if (!map) return undefined;
  const out: SlotConditionMap = {};
  for (const slot of CONDITION_SLOTS) {
    const raw = map[slot];
    if (!Array.isArray(raw)) continue;
    const cleaned = unique(raw.flatMap(stableStateTags));
    if (cleaned.length) out[slot] = cleaned;
  }
  return Object.keys(out).length ? out : undefined;
}

function cloneSlotConditions(map?: SlotConditionMap): SlotConditionMap | undefined {
  if (!map) return undefined;
  const out: SlotConditionMap = {};
  for (const slot of CONDITION_SLOTS) {
    if (map[slot]?.length) out[slot] = [...map[slot]!];
  }
  return Object.keys(out).length ? out : undefined;
}

function mergeSlotConditions(
  base: SlotConditionMap | undefined,
  patch: SlotConditionMap | null | undefined,
): SlotConditionMap | undefined {
  if (patch === null) return undefined;
  if (!patch) return cloneSlotConditions(base);
  const next: SlotConditionMap = cloneSlotConditions(base) ?? {};
  for (const slot of CONDITION_SLOTS) {
    if (!(slot in patch)) continue;
    const raw = patch[slot];
    if (!raw || !raw.length) {
      delete next[slot];
      continue;
    }
    const cleaned = unique(raw.flatMap(stableStateTags));
    if (cleaned.length) next[slot] = cleaned;
    else delete next[slot];
  }
  return Object.keys(next).length ? next : undefined;
}

// 只合并有明确中心名词的同一件配饰，不把不同颜色、左右侧或不同种类的饰品吞掉。
const ACCESSORY_NOUN = /\b(scarf|scarves|gloves?|belts?|wristwatch|watch|necktie|tie|choker|necklace|earrings?|ring|bracelet|brooch|headband|hairpin|hair clip|hair ribbon|backpack|handbag|shoulder bag|tote bag|bag|glasses|sunglasses|hat|cap)$/;
const ACCESSORY_COLOR = /\b(black|white|grey|gray|red|blue|green|orange|pink|purple|yellow|brown|tan|navy|beige|cream|silver|gold|golden)\b/;

function sameAccessory(a: string, b: string) {
  const noun = (s: string) => s.match(ACCESSORY_NOUN)?.[1]?.replace(/^scarves$/, 'scarf')
    .replace(/^wristwatch$/, 'watch').replace(/^(glove|belt|earring)s$/, '$1');
  const kind = noun(a);
  if (!kind || kind !== noun(b)) return false;
  if (a.match(/\b(?:left|right)\b/)?.[0] !== b.match(/\b(?:left|right)\b/)?.[0]) return false;
  const color = (s: string) => s.match(ACCESSORY_COLOR)?.[0].replace('golden', 'gold').replace('gray', 'grey');
  if (color(a) && color(b) && color(a) !== color(b)) return false;
  // 可叠戴的小物件须有更强证据，避免仅凭名词合并不同设计。
  if (/^(?:earring|ring|bracelet|brooch|necklace|hairpin|hair clip|hair ribbon|bag)$/.test(kind)) {
    return a.split(' ').every(w => b.split(' ').includes(w)) || b.split(' ').every(w => a.split(' ').includes(w));
  }
  return true;
}

function applyAccessoryDelta(current: string, add?: string[], remove?: string[]): string {
  let items = splitVisualTags(current);
  if (remove?.length) {
    const needles = remove.map(r => words(r)).filter(Boolean);
    items = items.filter(item => {
      const k = words(item);
      return !needles.some(needle => (' ' + k + ' ').includes(' ' + needle + ' '));
    });
  }
  if (add?.length) {
    for (const raw of add) {
      for (const tag of splitVisualTags(raw).filter(isStableTag)) {
        const key = words(tag);
        const index = items.findIndex(item => words(item) === key || sameAccessory(words(item), key));
        if (index < 0) items.push(tag);
        else if (key.split(' ').length >= words(items[index]).split(' ').length) items[index] = tag;
      }
    }
  }
  return items.join(', ');
}

function clonePreset(preset: OutfitPreset): OutfitPreset {
  return {
    ...preset,
    ...(preset.slotColorSources && { slotColorSources: { ...preset.slotColorSources } }),
    ...(preset.wear && { wear: { ...preset.wear } }),
  };
}

function findMatchingPreset(closet: readonly OutfitPreset[] | undefined, query: string): OutfitPreset | undefined {
  const q = trim(query);
  if (!q || !closet?.length) return undefined;
  const upper = q.toUpperCase();
  const byId = closet.find(p => p.id.toUpperCase() === upper);
  if (byId) return byId;
  const lower = q.toLowerCase();
  const exactName = closet.find(p => p.name.toLowerCase() === lower);
  if (exactName) return exactName;
  return closet.find(p => p.name.toLowerCase().includes(lower) || lower.includes(p.name.toLowerCase()));
}

export function inferPresetName(
  outfit: Pick<WardrobeRecord, 'outer' | 'dress' | 'top' | 'bottom' | 'innerwear'>,
  explicitName?: string,
  occasion?: string,
  existingCount = 0,
): string {
  const custom = trim(explicitName);
  if (custom) {
    if (custom.length <= 32) return custom;
    const cut = custom.slice(0, 32);
    const spaceIdx = cut.lastIndexOf(' ');
    return spaceIdx >= 12 ? cut.slice(0, spaceIdx) : cut;
  }
  const all = [outfit.outer, outfit.dress, outfit.top, outfit.bottom, outfit.innerwear].map(words).join(', ');
  if (occasion === 'school' || /\b(?:school (?:uniform|blazer|shirt|skirt)|sailor (?:uniform|blouse|collar)|academy)\b|校服/.test(all)) return '校服';
  if (occasion === 'gym' || /\b(?:tracksuit|track jacket|athletic|gym (?:wear|uniform)|sportswear)\b|运动服|运动装/.test(all)) return '运动服';
  if (occasion === 'swim' || SWIMWEAR.test(all)) return '泳装';
  if (occasion === 'sleep' || SLEEPWEAR.test(all)) return '睡衣';
  if (occasion === 'hospital' || HOSPITAL_WEAR.test(all)) return '病号服';
  if (occasion === 'formal' || /\b(?:evening gown|ball gown|formal dress|tuxedo)\b|礼服/.test(all)) return '礼服';
  if (occasion === 'work' || /\b(?:suit jacket|pencil skirt|office|business suit)\b|西装|职业装/.test(all)) return '职场正装';
  if (occasion === 'home' || /\b(?:lounge|loungewear|indoor slippers)\b|居家服/.test(all)) return '居家服';
  if (outfit.outer && /\btrench|overcoat|wool coat\b/i.test(outfit.outer)) return '风衣日常装';
  if (outfit.outer && /\bcardigan\b/i.test(outfit.outer)) return '开衫日常装';
  if (outfit.outer && /\bjacket|blazer\b/i.test(outfit.outer)) return '夹克日常装';
  if (outfit.dress) return '连衣裙装';
  return existingCount === 0 ? '日常装' : `日常装${existingCount + 1}`;
}

export function inferPresetOccasion(
  outfit: Pick<WardrobeRecord, 'outer' | 'dress' | 'top' | 'bottom' | 'innerwear'>,
  explicitOccasion?: string,
): string {
  const custom = trim(explicitOccasion).toLowerCase();
  if (custom) return custom;
  const all = [outfit.outer, outfit.dress, outfit.top, outfit.bottom, outfit.innerwear].map(words).join(', ');
  if (SWIMWEAR.test(all)) return 'swim';
  if (SLEEPWEAR.test(all)) return 'sleep';
  if (HOSPITAL_WEAR.test(all)) return 'hospital';
  if (/\b(?:school|sailor|academy)\b|校服/.test(all)) return 'school';
  if (/\b(?:tracksuit|athletic|gym|sportswear)\b|运动/.test(all)) return 'gym';
  if (/\b(?:evening gown|ball gown|formal)\b|礼服/.test(all)) return 'formal';
  if (/\b(?:lounge|loungewear)\b|居家/.test(all)) return 'home';
  if (/\b(?:business suit|pencil skirt|office)\b|职场/.test(all)) return 'work';
  return 'daily';
}

const CORE = ['outer', 'dress', 'top', 'bottom'] as const;
const occasionFamily = (occasion = '') => /^(home|sleep)$/.test(occasion) ? 'home_rest' : occasion;

function samePresetSignature(a: Pick<OutfitPreset, typeof SLOTS[number]>, b: Pick<OutfitPreset, typeof SLOTS[number]>): boolean {
  return (['outer', 'dress', 'top', 'bottom'] as const).every(k => words(a[k]) === words(b[k]));
}

function allocatePresetId(closet: readonly OutfitPreset[]): string {
  const used = new Set(closet.map(p => p.id.toUpperCase()));
  for (let i = 1; ; i++) {
    const id = 'O' + String(i).padStart(2, '0');
    if (!used.has(id)) return id;
  }
}

const OCCASION_ZH: Record<string, string> = {
  sleep: '睡衣',
  home: '居家',
  school: '校服',
  gym: '运动',
  work: '职场',
  formal: '礼服',
  swim: '泳装',
  hospital: '病号服',
  daily: '日常',
};

function presetSummary(preset: OutfitPreset): string {
  const main = [preset.outer, preset.dress, preset.top, preset.bottom].filter(Boolean).slice(0, 2);
  const occ = preset.occasion ? OCCASION_ZH[preset.occasion] ?? preset.occasion : '';
  return `${preset.id} ${preset.name}${occ ? `[${occ}]` : ''}${main.length ? '(' + main.join(' / ') + ')' : ''}`;
}

function wardrobeAt(outfit: WardrobeRecord | undefined, floor: number) {
  if (!outfit?.state.length) return outfit;
  const state = outfit.state.flatMap(stableStateTags);
  const expired = floor - (outfit.stateUpdatedAt ?? outfit.updatedAt) >= 2;
  return { ...outfit, state: expired ? state.filter(tag => !transient(tag)) : state };
}

function hasOutfitDetails(outfit: WardrobeRecord) {
  return outfit.state.length > 0 || SLOTS.some(key => outfit[key]);
}

// 只认整段都由泛称组成的描述。颜色、面料和未知修饰都视为有效信息；确定的短裙与未定的二选一分开处理。
const GENERIC_ZH = /^(?:现代|日常|校园|普通|一般|常规|休闲|便服|便装|常服|基础款|的)*(?:上衣|上装|下装|长裤|裤子|裤装|短裙或裤装|短裙或长裤|衬衫|衣服|衣物|服装|穿搭|装束|便服|便装|常服|休闲服|休闲装|日常装|鞋子|鞋|配饰)$/;
const GENERIC_EN = /^(?:(?:modern|casual|everyday|daily|campus|ordinary|regular|basic|plain|simple)\s+)*(?:top|shirt|bottoms?|pants|trousers|clothes|clothing|outfit|wear|shoes|accessories)$/i;

export function isGenericGarment(value: string): boolean {
  const parts = value.normalize('NFKC').replace(/[_-]/g, ' ').split(/[,;、\n]+/).map(trim).filter(Boolean);
  return parts.length > 0 && parts.every(part => GENERIC_ZH.test(part.replace(/\s+/g, '')) || GENERIC_EN.test(part));
}

const isSpecificGarment = (value: string) => !!trim(value) && !isGenericGarment(value);

// 合写外衣和内衣的描述（如 open blouse showing bra）仍是外衣。只在分隔符处拆件。
export const OUTER_GARMENT = /\b(?:shirt|blouse|sweater|cardigan|hoodie|jacket|coat|vest|tshirt|tee|top|dress|blazer|uniform|tank|polo|sweatshirt|camisole|kimono|robe|suit|dobok|skirt|pants|jeans|shorts|trousers|leggings|slacks|culottes|bikini|swim)\b|衬衫|上衣|毛衣|外套|裙|裤|t恤|卫衣|西装|制服/;
const PURE_TOP_INNER = (key: string) => /\b(?:bra|bralette|bustier|lingerie|pasties)\b|胸罩|文胸|内衣/.test(key)
  && !OUTER_GARMENT.test(key);
const PURE_BOTTOM_INNER = (key: string) => /\b(?:panties|thong|briefs|boxers|underwear|lingerie)\b|内裤|底裤/.test(key)
  && !OUTER_GARMENT.test(key.replace(/内裤|底裤/g, ''));

export function isPureInnerwear(tag: string, slot?: 'top' | 'bottom') {
  const key = words(tag);
  return (slot !== 'bottom' && PURE_TOP_INNER(key)) || (slot !== 'top' && PURE_BOTTOM_INNER(key));
}

const INNER_SLOT_TOP = /(?:^| )(?:cami(?:sole)?s?|slips?|chemises?|(?:tank|tube) tops?)$/;

/** 专用于 innerwear 槽的上身遮挡判定：白衬衫内搭吊带/打底衫在闭合并完整穿衣时必须隐藏，而不影响外穿在 top 槽的吊带。 */
export function isUpperInnerSlotTag(tag: string): boolean {
  if (isPureInnerwear(tag, 'top')) return true;
  const key = words(tag).replace(/[-_\s]+/g, ' ').trim();
  const match = INNER_SLOT_TOP.exec(key);
  return !!match
    && !OUTER_GARMENT.test(key.slice(0, match.index))
    && !/(?:^| )(?:non|anti|half|waist) slip$/.test(key);
}

export function isPureLegwear(tag: string) {
  const key = words(tag);
  return /\b(?:pantyhose|tights|stockings?|thigh ?highs?|knee ?highs?|over ?the ?knee socks?|calf socks?|ankle socks?|socks?|leg ?warmers?|fishnets?)\b|丝袜|连裤袜|过膝袜|长筒袜|中筒袜|小腿袜|短袜|袜子/.test(key)
    && !/\b(?:skirt|pants|jeans|shorts|trousers|leggings|slacks|culottes|dress|bikini|swim)\b|裙|裤(?!袜)/.test(key);
}

function splitBottom(parts: string[]) {
  const bottom: string[] = [], legwear: string[] = [];
  for (const tag of parts) (isPureLegwear(tag) ? legwear : bottom).push(tag);
  return { bottom, legwear };
}

export const SWIMWEAR = /\b(?:swimsuit|bikini|one[ -]piece|swim trunks|swimwear)\b/;
export const SLEEPWEAR = /\b(?:pajamas?|pyjamas?|nightgown|nightdress|sleepwear|bathrobe|bath towel|shower cap)\b/;
export const HOSPITAL_WEAR = /\b(?:hospital gown|hospital pants|patient gown|patient uniform)\b/;
export const APRON_WEAR = /\b(?:kitchen apron|apron)\b/;
const OVER_TOP_DRESS = /\b(?:pinafore|jumper dress|suspender skirt|overall dress|overalls|apron dress|salopette)\b|背带裙|吊带罩裙/i;
const REDUNDANT_DRESS_SKIRT = /\bskirt\b|裙/i;
const NON_SKIRT_BOTTOM = /\b(?:pants|jeans|shorts|trousers|leggings|slacks|culottes)\b|裤/i;

export function isSpecialSceneGarment(value: string): boolean {
  const key = words(value);
  return PURE_TOP_INNER(key) || PURE_BOTTOM_INNER(key) || SWIMWEAR.test(key) || SLEEPWEAR.test(key)
    || HOSPITAL_WEAR.test(key) || APRON_WEAR.test(key)
    || /\b(?:beach shirt|lounge (?:tee|shirt|top|shorts|pants|wear)|loungewear|towel|lingerie|underwear|dobok|taekwondo|training uniform)\b/.test(key)
    || /\b(?:athletic (?:t ?shirt|tee|shorts|mini skirt|skirt|tank|top|leggings|tracksuit|track pants|wear)|sportswear|gym (?:wear|clothes|uniform)|maid (?:dress|outfit)|cosplay)\b/.test(key)
    || /泳衣|泳装|比基尼|睡衣|睡裙|居家服|浴袍|浴巾|道服|练功服|围裙|病号服|运动服|运动装|球服|女仆装/.test(key);
}

const DAILY_CORE = ['outer', 'dress', 'top', 'bottom'] as const;
const DAILY_SLOTS = [...DAILY_CORE, 'legwear', 'footwear'] as const;

function specialOutfit(outfit: WardrobeRecord) {
  const main = DAILY_CORE.map(slot => outfit[slot]).filter(Boolean);
  return main.length ? main.some(isSpecialSceneGarment) : isSpecialSceneGarment(outfit.innerwear);
}

// 只拷贝可回用的日常衣物。旧快照可能只有当前衣槽，没有穿衣历史。
export function everydayClothes(outfit: WardrobeRecord['lastClothed']) {
  if (!outfit) return;
  const saved: NonNullable<WardrobeRecord['lastClothed']> = {};
  for (const slot of DAILY_SLOTS) {
    if (!outfit[slot]) continue;
    const parts = splitVisualTags(outfit[slot]).filter(tag => !isSpecialSceneGarment(tag));
    if (slot === 'bottom') {
      const { bottom, legwear } = splitBottom(parts);
      if (bottom.length) saved.bottom = bottom.join(', ');
      if (legwear.length) saved.legwear = legwear.join(', '); // 后续独立袜装槽优先
    } else if (parts.length) saved[slot] = parts.join(', ');
  }
  return DAILY_CORE.some(slot => saved[slot]) ? saved : undefined;
}

// 已有常服时，局部换成睡衣、泳装等不能让残留的日常单品覆盖整套记忆。
function clothingHistory(outfit: WardrobeRecord, previous: WardrobeRecord['lastClothed']) {
  if (previous && specialOutfit(outfit)) return previous;
  return everydayClothes(outfit) ?? previous;
}

function syncWearAndConditionsOnSlotChange(
  next: WardrobeRecord,
  old: WardrobeRecord | undefined,
  cleared: (key: typeof SLOTS[number]) => boolean,
) {
  if (next.slotConditions) {
    const conds: SlotConditionMap = { ...next.slotConditions };
    for (const slot of CONDITION_SLOTS) {
      if (cleared(slot) || !next[slot].trim() || (old && old[slot] && next[slot] !== old[slot])) {
        delete conds[slot];
      }
    }
    if (Object.keys(conds).length) next.slotConditions = conds;
    else delete next.slotConditions;
  }
  if (next.wear && (cleared('outer') || !next.outer.trim())) {
    const w: WardrobeWearState = { ...next.wear };
    delete w.outerClosure;
    delete w.outerPlacement;
    if (Object.keys(w).length) next.wear = w;
    else delete next.wear;
  }
}

export function mergeWardrobe(
  old: WardrobeRecord | undefined,
  patch: WardrobePatchInput,
  floor: number,
  closet?: readonly OutfitPreset[],
) {
  return mergeWardrobeDetails(old, patch, floor, closet).outfit;
}

type WardrobeDetails = Partial<Record<typeof SLOTS[number], string>>;

const BARE_DRESS = /^(?:(black|white|gr[ae]y|red|blue|green|yellow|orange|purple|pink|brown|beige|cream|ivory|navy|teal|cyan|silver|gold|burgundy|maroon|lavender|lilac|violet|coral|khaki|tan|emerald|magenta|turquoise|crimson|charcoal|off-white)[ _]+)?dress$/i;
const DRESS_SILHOUETTES = new Map([
  ['ancient_wuxia', 'long-sleeved traditional robe dress'],
  ['medieval_fantasy', 'laced-bodice long dress'],
  ['scifi', 'fitted techwear dress'],
]);

function anchorDressSilhouette(garment: string, era: WorldRecord['era'], existing: string) {
  const match = BARE_DRESS.exec(garment);
  if (!match) return garment;
  if (existing && !BARE_DRESS.test(existing) && hasEnglishVisualTags(existing)
    && (!match[1] || tokenKey(existing).startsWith(match[1].toLowerCase() + ' '))) return existing;
  const silhouette = DRESS_SILHOUETTES.get(era) ?? 'short-sleeved knee-length dress';
  return match[1] ? match[1] + ' ' + silhouette : silhouette;
}

function isWardrobeLanguageRepair(current: string, incoming: string): boolean {
  return hasUnrenderableChineseFragment(current) && !hasEnglishVisualTags(current) && hasEnglishVisualTags(incoming);
}

function mergeWardrobeDetails(
  old: WardrobeRecord | undefined, patch: WardrobePatchInput, floor: number, closet?: readonly OutfitPreset[],
  era: WorldRecord['era'] = '',
) {
  const details: WardrobeDetails = {};
  let repairedLanguage = false;
  const effectiveMode = patch.mode ?? (trim(patch.usePreset) ? 'use_preset' : 'patch');
  const previous = old && clothingHistory(old, old.lastClothed);

  if (effectiveMode === 'undress_all') {
    const bare: WardrobeRecord = {
      outer: '', dress: '', top: '', bottom: '', legwear: '', footwear: '', innerwear: '', accessory: '',
      state: [], updatedAt: floor,
    };
    if (previous) bare.lastClothed = { ...previous };
    return { outfit: bare, details, reusedSameOccasionPreset: false };
  }

  if (
    effectiveMode !== 'patch'
    && effectiveMode !== 'replace_all'
    && effectiveMode !== 'use_preset'
    && effectiveMode !== 'observe'
  ) {
    throw new TypeError('未知衣橱模式 ' + effectiveMode);
  }

  // 1) 解析基底：use_preset 优先查角色衣橱，再查本地模板池 ID；未命中则安全退回 patch 保底不清空！
  let resolvedMode: 'patch' | 'replace_all' | 'observe' = effectiveMode === 'use_preset' ? 'patch' : effectiveMode;
  let base: WardrobeRecord | undefined;
  let switchedPreset = false;
  let reusedSameOccasionPreset = false;

  if (effectiveMode === 'use_preset') {
    const query = trim(patch.usePreset);
    const matchedPreset = query ? findMatchingPreset(closet, query) : undefined;
    const matchedTemplate = !matchedPreset && query ? getWardrobeTemplateById(query) : undefined;
    const targetPreset = matchedPreset ?? (matchedTemplate ? templateToPreset(matchedTemplate, '') : undefined);
    if (targetPreset) {
      switchedPreset = true;
      const baseWear = presetWear(targetPreset.wear, targetPreset.outer);
      base = {
        outer: targetPreset.outer,
        dress: targetPreset.dress,
        top: targetPreset.top,
        bottom: targetPreset.bottom,
        legwear: targetPreset.legwear,
        footwear: targetPreset.footwear,
        innerwear: targetPreset.innerwear,
        accessory: targetPreset.accessory,
        ...(targetPreset.slotColorSources && { slotColorSources: { ...targetPreset.slotColorSources } }),
        state: [],
        updatedAt: floor,
        ...(targetPreset.id && { activePresetId: targetPreset.id }),
        source: targetPreset.source,
        ...(baseWear && { wear: baseWear }),
      };
    } else {
      // 未命中任何套装时保守退回现有衣橱，绝不置空变裸体
      base = wardrobeAt(old, floor);
    }
  } else if (effectiveMode === 'replace_all' && closet?.length && patch.source !== 'explicit') {
    // 剧情未明确写新款式/新颜色时，避免为睡衣/居家/校服/运动等固定场合重复臆造新套装。
    const preview = {
      outer: trim(patch.outer ?? ''),
      dress: trim(patch.dress ?? ''),
      top: trim(patch.top ?? ''),
      bottom: trim(patch.bottom ?? ''),
      innerwear: trim(patch.innerwear ?? ''),
    };
    const hasPreviewCore = DAILY_CORE.some(slot => isSpecificGarment(preview[slot]));
    if (hasPreviewCore) {
      const incomingOccasion = inferPresetOccasion(preview, patch.occasion);
      const canReuseOccasion = (patch.source === 'inferred' && /^(?:sleep|home|school|gym|hospital)$/.test(incomingOccasion))
        || /^(?:sleep|home)$/.test(incomingOccasion);
      const existingSameOccasion = canReuseOccasion
        ? closet.find(p => occasionFamily(p.occasion) === occasionFamily(incomingOccasion))
        : undefined;
      if (existingSameOccasion) {
        reusedSameOccasionPreset = true;
        switchedPreset = true;
        resolvedMode = 'patch';
        const baseWear = presetWear(existingSameOccasion.wear, existingSameOccasion.outer);
        base = {
          outer: existingSameOccasion.outer,
          dress: existingSameOccasion.dress,
          top: existingSameOccasion.top,
          bottom: existingSameOccasion.bottom,
          legwear: existingSameOccasion.legwear,
          footwear: existingSameOccasion.footwear,
          innerwear: existingSameOccasion.innerwear,
          accessory: existingSameOccasion.accessory,
          ...(existingSameOccasion.slotColorSources && { slotColorSources: { ...existingSameOccasion.slotColorSources } }),
          state: [],
          updatedAt: floor,
          activePresetId: existingSameOccasion.id,
          source: existingSameOccasion.source,
          ...(baseWear && { wear: baseWear }),
        };
      }
    }
  } else if (effectiveMode === 'patch' || effectiveMode === 'observe') {
    base = wardrobeAt(old, floor);
  }

  const next: WardrobeRecord = {
    outer: '', dress: '', top: '', bottom: '', legwear: '', footwear: '', innerwear: '', accessory: '',
    ...base,
    state: [...(base?.state ?? [])],
    updatedAt: floor,
    ...(base?.wear && { wear: { ...base.wear } }),
    ...(base?.slotConditions && { slotConditions: cloneSlotConditions(base.slotConditions) }),
  };
  if (resolvedMode === 'replace_all') {
    delete next.wear;
    delete next.slotConditions;
    delete next.activePresetId;
    delete next.source;
  }

  const cleared = (key: typeof SLOTS[number]) => patch[key] === null || patch.clearSlots?.includes(key)
    || (key === 'legwear' && EMPTY_VISUAL.test(trim(patch.legwear ?? '')));
  const inner: string[] = [];
  const incomingRank = SOURCE_RANK[patch.source ?? (resolvedMode === 'observe' ? 'explicit' : 'inferred')];
  const existingRank = SOURCE_RANK[next.source ?? 'inferred'];
  const activePreset = next.activePresetId && closet?.find(preset => preset.id === next.activePresetId);
  const setDetail = (slot: typeof SLOTS[number], garment: string) => {
    const repairsLanguage = isWardrobeLanguageRepair(next[slot], garment)
      || (!!activePreset && isWardrobeLanguageRepair(activePreset[slot], garment));
    if (reusedSameOccasionPreset && (slot !== 'innerwear' || !!next.innerwear) && !repairsLanguage) return;
    if (!repairsLanguage) {
      if (resolvedMode === 'observe' && (isGenericGarment(garment) || (next[slot] && incomingRank < existingRank))) return;
      if (resolvedMode === 'patch' && isSpecificGarment(next[slot]) && isGenericGarment(garment)
        && !isSpecialSceneGarment(next[slot])) return;
    }
    const cleaned = repairsLanguage ? splitVisualTags(garment).filter(isEnglishVisualTag).join(', ') : garment;
    const color = extractGarmentColor(cleaned);
    const oldColor = extractGarmentColor(next[slot]);
    const reveal = (effectiveMode === 'observe' || effectiveMode === 'patch')
      && isCore(slot) && next.slotColorSources?.[slot] === 'inferred' && oldColor && color
      && patch.source !== 'inferred' && patch.source !== 'template';
    const structure = cleaned.toLowerCase().replace(color, '').trim();
    const retainColor = effectiveMode === 'observe' && !color && oldColor && isCore(slot) && next.slotColorSources?.[slot]
      && /[a-z]/i.test(cleaned);
    let value = cleaned;
    if (retainColor) value = oldColor + ' ' + cleaned;
    else if (reveal && (!structure || next[slot].toLowerCase().endsWith(structure))) {
      value = next[slot].replace(new RegExp('\\b' + oldColor + '\\b', 'i'), color);
    } else if (slot === 'dress' && effectiveMode !== 'use_preset') {
      value = anchorDressSilhouette(cleaned, era, next.dress || old?.dress || '');
    }
    next[slot] = value;
    details[slot] = value;
    repairedLanguage ||= repairsLanguage;
  };

  for (const key of SLOTS) {
    const value = patch[key];
    if (cleared(key)) {
      if (resolvedMode !== 'observe' && !reusedSameOccasionPreset) next[key] = '';
    } else if (value) {
      let parts = splitVisualTags(value).filter(isStableTag);
      if (key === 'bottom') {
        const { bottom, legwear } = splitBottom(parts);
        if (legwear.length && (resolvedMode !== 'replace_all' || bottom.length)) {
          // legwear 在 bottom 之后处理，明写的袜装或清空指令仍优先。
          setDetail('legwear', legwear.join(', '));
          parts = bottom;
        }
      }
      const garment = parts.join(', ');
      if (!garment) continue;
      if (resolvedMode === 'patch' && !reusedSameOccasionPreset && next[key]
        && (key === 'top' || key === 'bottom') && isPureInnerwear(garment, key)) {
        inner.push(garment);
        continue;
      }
      setDetail(key, garment);
    }
  }

  // 独立配饰增删：addAccessory / removeAccessory 绝不冲掉其余未提及配饰。
  if (patch.addAccessory?.length || patch.removeAccessory?.length) {
    next.accessory = applyAccessoryDelta(next.accessory, patch.addAccessory, patch.removeAccessory);
  }

  // 连衣裙与上下装互斥防叠穿：
  // 1) 跨轮 patch 换穿连衣裙时，自动清空旧上下装（背带裙/罩裙保留内搭 top，仅清 bottom）；
  // 2) 跨轮 patch 同时换穿具体新上下装时，自动清空旧连衣裙；
  // 3) 同一次补丁里同时写连衣裙与重复裙摆描述（无独立上衣、bottom 仅为裙）时，去重清空冗余 bottom。
  const newDress = !cleared('dress') && isSpecificGarment(patch.dress ?? '');
  const newTop = !cleared('top') && isSpecificGarment(patch.top ?? '') && !isPureInnerwear(patch.top ?? '', 'top');
  const newBottom = !cleared('bottom') && isSpecificGarment(patch.bottom ?? '') && !isPureInnerwear(patch.bottom ?? '', 'bottom');
  const redundantDressSkirt = newDress && newBottom && !newTop && !!next.dress && !OVER_TOP_DRESS.test(next.dress)
    && REDUNDANT_DRESS_SKIRT.test(next.bottom) && !NON_SKIRT_BOTTOM.test(next.bottom);
  if (redundantDressSkirt) next.bottom = '';
  const effectiveNewBottom = newBottom && !redundantDressSkirt;
  if (resolvedMode === 'patch' && !reusedSameOccasionPreset && (old || switchedPreset)) {
    if (newDress && !newTop && !effectiveNewBottom && next.dress) {
      if (OVER_TOP_DRESS.test(next.dress)) next.bottom = '';
      else { next.top = ''; next.bottom = ''; }
    } else if (!newDress && newTop && effectiveNewBottom && next.dress) {
      next.dress = '';
    }
  }
  // 旧快照的袜装可能仍附在裙裤后，清空时一并移除。
  if (resolvedMode === 'patch' && cleared('legwear')) {
    next.bottom = splitBottom(splitVisualTags(next.bottom)).bottom.join(', ');
  }
  // 明写的内衣槽和清空指令优先；上下两件同时误写时保留两件。
  if (inner.length && !cleared('innerwear') && !trim(patch.innerwear ?? '')) next.innerwear = unique(inner).join(', ');
  // 整套都没有新细节时不叠加占位上衣、裤装。显式清空仍优先，state 沿用整套更新语义。
  let revertedReplaceAll = false;
  if (resolvedMode === 'replace_all' && old && !SLOTS.some(k => isSpecificGarment(next[k]))
    && !(specialOutfit(old) && SLOTS.some(k => next[k]))
    && SLOTS.some(k => isSpecificGarment(old[k]))) {
    revertedReplaceAll = true;
    for (const key of SLOTS) if (!cleared(key)) next[key] = old[key];
    if (old.wear) next.wear = { ...old.wear };
    if (old.activePresetId) next.activePresetId = old.activePresetId;
    if (old.source) next.source = old.source;
    if (old.slotConditions) next.slotConditions = cloneSlotConditions(old.slotConditions);
  }

  // 持久穿戴态 wear 合并
  if (patch.wear === null) {
    delete next.wear;
  } else if (patch.wear) {
    const mergedWear = cleanWearState({ ...(next.wear ?? {}), ...patch.wear });
    if (mergedWear) next.wear = mergedWear;
    else delete next.wear;
  }

  // 先解绑旧衣物，再写入本次事件的污损。
  if (!revertedReplaceAll && resolvedMode !== 'replace_all') {
    syncWearAndConditionsOnSlotChange(next, switchedPreset ? base : old, cleared);
  }
  if (patch.slotConditions !== undefined) {
    const merged = mergeSlotConditions(next.slotConditions, patch.slotConditions);
    if (merged) for (const slot of CONDITION_SLOTS) if (!next[slot].trim()) delete merged[slot];
    if (merged && Object.keys(merged).length) next.slotConditions = merged;
    else delete next.slotConditions;
  }
  reconcileGarmentLayers(next, base ?? old);
  if (details.top && details.top !== next.top) details.top = next.top;

  // 来源标注（仅在显式提供或 observe/use_preset 升级时维护，避免污染旧快照）
  if (patch.source) {
    next.source = (resolvedMode === 'observe' || repairedLanguage) && next.source && SOURCE_RANK[next.source] > SOURCE_RANK[patch.source]
      ? next.source
      : patch.source;
  } else if (resolvedMode === 'observe') {
    next.source = 'explicit';
  }

  const rawStateList = patch.state ?? [];
  const rawStateText = rawStateList.map(words).join(', ');
  const upperBarePatch = /\b(?:topless|no bra|bra removed|bra off|braless)\b/.test(rawStateText);
  const putOnUpper = !!(trim(patch.outer ?? '') || trim(patch.dress ?? '') || trim(patch.top ?? ''));
  const putOnBra = UPPER_INNER_ONLY.test(trim(patch.innerwear ?? ''));
  if (upperBarePatch && !putOnUpper && !putOnBra && !next.outer && !next.dress && !next.top && next.innerwear) {
    next.innerwear = stripBraFromInnerwear(next.innerwear);
  }

  const tags = unique(rawStateList.flatMap(stableStateTags));
  delete next.stateUpdatedAt;
  if (patch.clearState || patch.state === null || patch.clearSlots?.includes('state')) next.state = [];
  else if (tags.length) next.state = tags;
  // 只改衣物不为旧状态续期。时间与 updatedAt 一致时仍用原快照结构。
  else if (base && base.state.some(transient)) next.stateUpdatedAt = base.stateUpdatedAt ?? base.updatedAt;
  if (upperBarePatch && !putOnUpper && !putOnBra && !next.outer && !next.dress && !next.top
    && !next.state.some(s => /\b(?:topless|no bra)\b/i.test(s))) {
    next.state = [...next.state, 'topless'];
  }
  if ((putOnUpper || switchedPreset) && next.state.length) {
    // 穿上上衣或换回有上衣的预设时，仅清理残留的 topless，不误删本次显式传入的合法状态（如白衬衫下的 no bra）。
    const hasUpperGarment = !!(next.outer || next.dress || next.top);
    if (hasUpperGarment) {
      next.state = next.state.filter(s => words(s) !== 'topless');
    }
  }
  const changedIntoDailyOutfit = !specialOutfit(next) && !revertedReplaceAll
    && (switchedPreset || resolvedMode === 'replace_all' || (resolvedMode === 'patch' && (!!details.dress || (details.top && details.bottom))))
    && !!(next.dress || (next.top && next.bottom));
  if (changedIntoDailyOutfit && !tags.length) {
    next.state = next.state.filter(tag => !TRANSIENT_LOWER_EXPOSURE.test(words(tag)));
  }
  if (next.stateUpdatedAt === floor || !next.state.some(transient)) delete next.stateUpdatedAt;
  const daily = clothingHistory(next, previous);
  if (daily) next.lastClothed = { ...daily };
  return { outfit: next, details, reusedSameOccasionPreset };
}

function clip(value: string, limit: number) {
  if (limit <= 0) return '';
  if (value.length <= limit) return value;
  return value.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/, '') + '…';
}

function worldDirectory(worlds: Map<string, WorldRecord>) {
  if (!worlds.size) return '';
  const limit = 480;
  const entries = [...worlds.values()];
  const line = (parts: string[]) => 'Worlds: ' + parts.join(' | ');
  const full = line(entries.map(({ id, name, era }) =>
    id + (name ? ' ' + clip(name.replace(/\s+/g, ' '), 32) : '') + (era ? '(' + era + ')' : '')));
  if (full.length <= limit) return full;
  // 先舍弃年代再均分名额，避免长名称挤掉后面的 ID。
  const ids = line([...worlds.keys()]);
  const width = Math.floor((limit - ids.length) / entries.length) - 1;
  if (width < 1) return clip(ids, limit);
  return line(entries.map(({ id, name }) => id + ' ' + clip(name.replace(/\s+/g, ' '), width)));
}

function referenceBodies(bodies: Map<string, BodyRecord>) {
  const best = new Map<string, { worldId: string; body: BodyRecord }>();
  for (const [key, body] of bodies) {
    const [id, worldId] = key.split('@');
    if (!LOOK.some(k => body[k])) continue;
    if (body.source !== 'explicit' && best.get(id)?.body.source === 'explicit') continue;
    best.set(id, { worldId, body });
  }
  return best;
}

// 仅忽略排版、通用后缀。学院、城镇等有区分度的背景词必须保留。
function worldNameKey(name: string) {
  return name.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu, '')
    .replace(/异世界/g, '世界').replace(/的?(世界|异界)$/, '');
}

function sharesWorldName(name: string, knownName: string) {
  const meaningfulKey = (value: string) => worldNameKey(value).replace(/^(?:现代|当代|近代|古代|未来|modern|ancient|medieval)(?=.)/, '');
  const keys = [meaningfulKey(name), meaningfulKey(knownName)].sort((a, b) => a.length - b.length);
  const [shorter, longer] = keys;
  // Two CJK characters can carry a name element. Short Latin overlaps are often incidental.
  const hanPairs = [...shorter.matchAll(/(?=(\p{Script=Han}{2}))/gu)];
  if (hanPairs.some(pair => longer.includes(pair[1]))) return true;
  const meaningfulLength = Math.max(4, Math.ceil(shorter.length / 2));
  for (let i = 0; i <= shorter.length - meaningfulLength; i++) {
    if (longer.includes(shorter.slice(i, i + meaningfulLength))) return true;
  }
  return false;
}

const populatedBody = (body?: BodyRecord): body is BodyRecord => !!body && LOOK.some(slot => !!trim(body[slot]));

function fallbackBody(bodies: ReadonlyMap<string, BodyRecord>, id: string, lastWorldId: string) {
  const previous = bodies.get(id + '@' + lastWorldId);
  if (populatedBody(previous)) return previous;
  let latest: BodyRecord | undefined;
  let explicit: BodyRecord | undefined;
  for (const [key, body] of bodies) {
    if (!key.startsWith(id + '@') || !populatedBody(body)) continue;
    latest = body;
    if (body.source === 'explicit') explicit = body;
  }
  return explicit ?? latest ?? null;
}

function returningWorld(
  store: V3StoryStore, identities: Map<string, IdentityRecord>, world: Partial<WorldRecord>,
  actors: Set<string>, protagonistName?: string,
) {
  const era = trim(world.era);
  const key = worldNameKey(trim(world.name));
  const candidates = [...store.worlds.values()].filter(w => !era || !w.era || w.era === era);
  if (key.length >= 2) {
    const similar = candidates.filter(w => worldNameKey(w.name) === key);
    if (similar.length === 1) return similar[0];
  }

  const resident = new Set<string>();
  const firstWorld = new Map<string, string>();
  for (const layer of [store.bodies, store.wardrobes]) {
    for (const key of layer.keys()) {
      const [id, worldId] = key.split('@');
      if (firstWorld.has(id) && firstWorld.get(id) !== worldId) resident.add(id);
      firstWorld.set(id, worldId);
    }
  }
  const markers = ['我', '主角', '主人公', 'user', trim(protagonistName).toLowerCase()].filter(Boolean);
  const populated = new Set<string>();
  for (const [key, body] of store.bodies) if (populatedBody(body)) populated.add(key);
  for (const [key, outfit] of store.wardrobes) if (hasOutfitDetails(outfit)) populated.add(key);
  // 未解析 ID 无法判断是否为常驻人物，不凭局部重合猜测世界。
  if ([...actors].some(id => !identities.has(id))) return;
  const cast = [...actors].filter(id => {
    const person = identities.get(id);
    return !person?.provisional && !store.identities.get(id)?.provisional && !resident.has(id) && populated.has(id + '@' + firstWorld.get(id))
      && ![person?.canonical ?? id, ...(person?.aliases ?? [])]
      .some(name => markers.some(marker => name.toLowerCase().includes(marker)));
  });
  if (!era || !cast.length) return;
  // 有明确外貌可比的非主角至少三分之二来自同一世界，且最优世界唯一。
  let best: WorldRecord | undefined;
  let highest = 0;
  for (const candidate of candidates) {
    if (candidate.era !== era) continue;
    const count = cast.filter(id => populated.has(id + '@' + candidate.id)).length;
    if (count * 3 < cast.length * 2 || count < highest) continue;
    best = count === highest ? undefined : candidate;
    highest = count;
  }
  return best;
}

export function buildStage2Payload(snapshot: ShotSnapshot, segmented?: V3SegmentedStory): Stage2ShotPayload;
export function buildStage2Payload(snapshot: readonly ShotSnapshot[], segmented?: V3SegmentedStory): Stage2ShotPayload[];
export function buildStage2Payload(
  snapshot: ShotSnapshot | readonly ShotSnapshot[], segmented?: V3SegmentedStory,
): Stage2ShotPayload | Stage2ShotPayload[] {
  if (!('shotId' in snapshot)) return snapshot.map(shot => buildStage2Payload(shot, segmented));
  const { shotId, pos, worldEra, location, lighting, camera, shotSize, size, action, evidence, characters } = snapshot;
  const sizeTags = splitVisualTags(shotSize);
  const requested = sizeTags.map(tokenKey).find(isFramingTag) ?? '';
  const footFocus = sizeTags.some(tag => tokenKey(tag) === 'foot focus');
  const requirements = collectVisualRequirements(selectedSentence(pos, segmented), action, []);
  const framing = reconcileFraming(requested, requirements, {
    pov: camera === 'pov', footFocus, fromAbove: sizeTags.some(tag => isOverheadFraming(tokenKey(tag))),
  });
  const renderedSize = framing.framing !== requested || framing.footFocus !== footFocus
    ? [framing.framing, ...sizeTags.filter(tag => !isFramingTag(tokenKey(tag)) && tokenKey(tag) !== 'foot focus'),
      ...(framing.footFocus ? ['foot focus'] : [])].filter(Boolean).join(', ') : shotSize;
  return {
    shotId, pos, worldEra, location, lighting, camera, shotSize: renderedSize, size, action, evidence,
    ...(snapshot.viewerId && { viewer: characters.find(c => c.id === snapshot.viewerId)?.canonical ?? 'off-screen' }),
    characters: characters.map(({ canonical, gender, body, wardrobe, eyewearOff }) => {
      const visible = (value: string) => eyewearOff ? splitVisualTags(value).filter(tag => !hasEyewear(tag)).join(', ') : value;
      const projectedBody = body && { ...body, hair: deriveRenderHair(body.hair, wardrobe?.state ?? []).tags.join(', ') };
      return {
        canonical, gender,
        fixedLook: visible(normalizeAppearanceForRender([describe(projectedBody, LOOK)])[0]),
        currentOutfit: visible(describe(wardrobe, SLOTS)),
        currentState: (wardrobe?.state ?? []).filter(tag => !eyewearOff || !hasEyewear(tag)),
      };
    }),
  };
}

/** 事件按叙事顺序执行，镜头则按原始下标写入返回数组。 */
export function groupShots({ events = [], shots = [] }: Stage1Output) {
  const groups = new Map<string, number[]>();
  for (const event of events) {
    if (!event.id || groups.has(event.id)) throw new TypeError('事件 ID 缺失或重复');
    groups.set(event.id, []);
  }
  const ids = new Set<string>();
  shots.forEach((shot, index) => {
    if (!shot.id || ids.has(shot.id)) throw new TypeError('镜头 ID 缺失或重复');
    ids.add(shot.id);
    const group = groups.get(shot.eventId);
    if (!group) throw new TypeError('镜头引用未知事件 ' + shot.eventId);
    group.push(index);
  });
  return groups;
}

type EventLookPatch = { patch: BodyPatchInput; preserveHairEyes?: boolean; allowExplicitOverwrite?: boolean };

type EventPlan = {
  event: Stage1EventInput;
  indices: number[];
  actors: Set<string>;
  worldId: string;
  looks: Map<string, EventLookPatch[]>;
};

function addLook(
  plan: EventPlan,
  id: string,
  patch: BodyPatchInput,
  preserveHairEyes = false,
  allowExplicitOverwrite = false,
) {
  if (patch.timeline && patch.timeline !== plan.event.timeline) return;
  const patches = plan.looks.get(id) ?? [];
  patches.push({ patch, preserveHairEyes, allowExplicitOverwrite });
  plan.looks.set(id, patches);
}

type DesignChange = {
  key: string;
  patch: WardrobePatchInput;
  old?: WardrobeRecord;
  outfit: WardrobeRecord;
  details: WardrobeDetails;
};

const dynamicDesign = /\b(?:wet|dirty|torn|muddy|unbuttoned|rolled|soaked|ripped|stained|unzipped|damp|bloodied)\b/i;
const isCore = (slot: typeof SLOTS[number]): slot is typeof CORE[number] => CORE.some(k => k === slot);

// Track each garment independently. Only snapshot clones are edited, never the simulated state.
function backfillDesigns(plans: EventPlan[], changes: Map<EventPlan, DesignChange[]>, shots: ShotSnapshot[]) {
  const earlier = new Map<string, WardrobeRecord[]>();
  for (const plan of plans) {
    if (plan.event.timeline !== 'present') continue;
    for (const { key, patch, old, outfit, details } of changes.get(plan) ?? []) {
      const switched = patch.mode === 'replace_all' || patch.mode === 'use_preset' || patch.usePreset
        || patch.mode === 'undress_all';
      for (const slot of SLOTS) {
        const historyKey = key + ':' + slot;
        if (switched || patch.clearSlots?.includes(slot) || patch[slot] === null || !outfit[slot]
          || (patch.mode !== 'observe' && old?.[slot] !== outfit[slot])) earlier.delete(historyKey);
        if (patch.mode !== 'observe' || !details[slot] || !outfit[slot] || slot === 'accessory'
          || dynamicDesign.test(outfit[slot])) continue;
        const color = extractGarmentColor(outfit[slot]);
        for (const prior of earlier.get(historyKey) ?? []) {
          const revealsColor = color && (color !== extractGarmentColor(prior[slot])
            || (isCore(slot) && prior.slotColorSources?.[slot] === 'inferred' && outfit.slotColorSources?.[slot] === 'explicit'));
          if (!revealsColor && outfit[slot].length <= prior[slot].length) continue;
          prior[slot] = outfit[slot];
          if (isCore(slot) && outfit.slotColorSources?.[slot]) {
            (prior.slotColorSources ??= {})[slot] = outfit.slotColorSources[slot];
          }
        }
      }
    }
    for (const index of plan.indices) for (const { id, wardrobe } of shots[index].characters) {
      if (!wardrobe) continue;
      for (const slot of SLOTS) if (wardrobe[slot]) {
        const key = id + '@' + plan.worldId + ':' + slot;
        const list = earlier.get(key) ?? [];
        list.push(wardrobe);
        earlier.set(key, list);
      }
    }
  }
}

function finalizeColors(
  key: string, era: string, outfit: WardrobeRecord, preset: OutfitPreset | undefined,
  patch: WardrobePatchInput, details: WardrobeDetails, used: Set<string>,
) {
  const [character, world] = key.split('@');
  const occasion = occasionFamily(preset?.occasion ?? inferPresetOccasion(outfit, patch.occasion));
  const pool = occasion === 'home_rest' ? ['cream', 'lavender', 'pink', 'sky blue', 'mint']
    : occasion === 'school' ? ['navy', 'white', 'gray', 'burgundy', 'black']
    : /ancient|medieval/.test(era) ? ['ivory', 'jade green', 'crimson', 'indigo', 'brown']
    : ['burgundy', 'navy', 'ivory', 'beige', 'teal', 'sage', 'cream', 'blue', 'olive', 'gray', 'white', 'black'];
  for (const slot of CORE) used.add(extractGarmentColor(outfit[slot]));
  const sources = { ...outfit.slotColorSources };
  for (const slot of CORE) {
    const raw = outfit[slot];
    if (!raw) { delete sources[slot]; continue; }
    if (!details[slot]) {
      if (preset && preset[slot] === raw && sources[slot]) (preset.slotColorSources ??= {})[slot] = sources[slot];
      continue;
    }
    const color = extractGarmentColor(raw);
    if (!color) {
      if (/^(?:casual|torn|plain|basic|simple) \w+$/i.test(raw) || trim(patch[slot] ?? '') === 'dress'
        || !/^[a-z][a-z '-]*\s[a-z'-]+$/i.test(raw) || !isSpecificGarment(raw)
        || !/(?:shirt|blouse|sweater|cardigan|hoodie|jacket|coat|vest|tee|top|dress|blazer|uniform|polo|camisole|kimono|robe|suit|skirt|pants|jeans|shorts|trousers|leggings|slacks|nightgown)\b/i.test(raw)) {
        delete sources[slot];
        continue;
      }
      const free = pool.filter(c => !used.has(c));
      const choices = free.length ? free : pool;
      const seed = [world, character, outfit.activePresetId ?? 'O01', slot].join('|');
      const chosen = choices[stableIndex(seed, choices.length)];
      outfit[slot] = chosen + ' ' + raw;
      used.add(chosen);
      sources[slot] = 'inferred';
    } else if (!sources[slot] || extractGarmentColor(patch[slot] ?? '')) {
      sources[slot] = patch.source === 'inferred' || patch.source === 'template' ? 'inferred' : 'explicit';
    }
    const presetSlot = preset?.[slot] ?? '';
    const sameGarmentType = (a: string, b: string) => {
      const stripColor = (v: string) => words(v).replace(new RegExp('\\b' + extractGarmentColor(v) + '\\b', 'gi'), '').replace(/\s+/g, ' ').trim();
      const sa = stripColor(a), sb = stripColor(b);
      return !!sa && !!sb && (sa === sb || sa.endsWith(sb) || sb.endsWith(sa));
    };
    if (preset && (presetSlot === raw || (patch.mode !== 'use_preset' && preset.slotColorSources?.[slot] === 'inferred'
      && sources[slot] === 'explicit' && sameGarmentType(presetSlot, outfit[slot])))) {
      preset[slot] = outfit[slot];
      (preset.slotColorSources ??= {})[slot] = sources[slot];
    }
  }
  if (outfit.lastClothed && !specialOutfit(outfit)) {
    for (const slot of CORE) if (details[slot] && outfit.lastClothed[slot] === details[slot]) {
      outfit.lastClothed[slot] = outfit[slot];
    }
  }
  if (Object.keys(sources).length) outfit.slotColorSources = sources;
  else delete outfit.slotColorSources;
}

function upsertClosetPreset(
  closetMap: Map<string, OutfitPreset[]>,
  key: string,
  outfit: WardrobeRecord,
  patch: WardrobePatchInput,
  details: WardrobeDetails,
  reusedSameOccasionPreset = false,
): OutfitPreset | undefined {
  const effectiveMode = patch.mode ?? (trim(patch.usePreset) ? 'use_preset' : 'patch');
  const existing = (closetMap.get(key) ?? []).map(clonePreset);

  if (effectiveMode === 'undress_all') return undefined;
  const repairPresetSlots = (target: OutfitPreset) => {
    let changed = false;
    for (const slot of SLOTS) {
      const value = details[slot];
      if (!value || !outfit[slot] || !isWardrobeLanguageRepair(target[slot], value)) continue;
      target[slot] = value;
      changed = true;
    }
    reconcileGarmentLayers(target);
    if (changed) closetMap.set(key, existing);
    return target;
  };
  if (reusedSameOccasionPreset && outfit.activePresetId) {
    const target = existing.find(p => p.id === outfit.activePresetId);
    return target && repairPresetSlots(target);
  }

  const hasCore = DAILY_CORE.some(slot => isSpecificGarment(outfit[slot]));

  // 1) use_preset 命中已有衣柜套装：不新建；若来自模板池（activePresetId 为空），则落库建新 preset
  const requestedPreset = trim(patch.usePreset);
  if (effectiveMode === 'use_preset' && requestedPreset) {
    const matched = outfit.activePresetId
      ? existing.find(p => p.id === outfit.activePresetId)
      : findMatchingPreset(existing, requestedPreset);
    if (matched) {
      outfit.activePresetId = matched.id;
      return repairPresetSlots(matched);
    }
    if (!hasCore) return undefined;
  }

  // 2) 仅回写通过来源与具体性检查的揭晓项，不把当前穿着或增量配饰当作套装设计。
  if (effectiveMode === 'observe' && outfit.activePresetId) {
    const target = existing.find(p => p.id === outfit.activePresetId);
    if (!target) return undefined;
    const source = patch.source ?? 'explicit';
    let changed = false;
    for (const slot of SLOTS) {
      const value = details[slot];
      if (!value || !outfit[slot]) continue;
      if (target[slot] && SOURCE_RANK[source] < SOURCE_RANK[target.source]
        && !isWardrobeLanguageRepair(target[slot], value)) continue;
      target[slot] = value;
      changed = true;
    }
    const wear = presetWear(cleanWearState(patch.wear), target.outer);
    if (wear && SOURCE_RANK[source] >= SOURCE_RANK[target.source]) {
      target.wear = { ...presetWear(target.wear, target.outer), ...wear };
      changed = true;
    }
    reconcileGarmentLayers(target);
    if (changed) {
      if (SOURCE_RANK[source] >= SOURCE_RANK[target.source]) target.source = source;
      closetMap.set(key, existing);
    }
    return target;
  }
  let design = outfit;
  if (effectiveMode === 'observe') {
    // 首次建档也只用本次揭晓的具体衣物，避免用当前快照整套覆盖旧预设。
    if (existing.length || !DAILY_CORE.some(slot => details[slot])) return undefined;
    design = { ...outfit, wear: cleanWearState(patch.wear) };
    for (const slot of SLOTS) design[slot] = details[slot] ?? '';
  }

  // 3) patch 模式：保护原有套装不被临时脱外套破坏！仅在衣柜为空且首次凑齐具体衣槽时建 O01，
  //    或为已有套装的空槽/template 槽温和补全。
  if (effectiveMode === 'patch' && existing.length > 0) {
    const current = outfit.activePresetId
      ? existing.find(p => p.id === outfit.activePresetId)
      : undefined;
    if (current) {
      repairPresetSlots(current);
      let changed = false;
      for (const slot of SLOTS) {
        if (slot === 'accessory' && (!patch.accessory || patch.addAccessory?.length || patch.removeAccessory?.length)) continue;
        if (!current[slot] && outfit[slot] && isSpecificGarment(outfit[slot])) {
          current[slot] = outfit[slot];
          changed = true;
        } else if (
          current.source === 'template'
          && patch.source === 'explicit'
          && patch[slot]
          && outfit[slot]
        ) {
          current[slot] = outfit[slot];
          current.source = 'explicit';
          changed = true;
        }
      }
      reconcileGarmentLayers(current);
      if (changed) closetMap.set(key, existing);
      return current;
    }
    return undefined;
  }

  if (!hasCore) return undefined;

  reconcileGarmentLayers(design);
  const tpl = requestedPreset ? getWardrobeTemplateById(requestedPreset) : undefined;
  const presetName = inferPresetName(design, patch.presetName ?? tpl?.name, patch.occasion ?? tpl?.occasion, existing.length);
  const occasion = inferPresetOccasion(design, patch.occasion ?? tpl?.occasion);
  const source: WardrobeSource = design.source ?? (tpl ? 'template' : patch.source ?? 'inferred');

  // 若已有同名或核心 4 槽完全相同的套装，原地更新并复用 ID（防止重复刷出一堆一模一样的 O01..O12）
  // A repeated colorless description of the same design keeps its issued color.
  const repeat = existing.find(p => CORE.every(slot => {
    if (p[slot] === design[slot]) return true;
    if (p.slotColorSources?.[slot] !== 'inferred' || !design[slot]) return false;
    const color = extractGarmentColor(p[slot]);
    return !!color && p[slot] === color + ' ' + design[slot];
  }) && (!patch.presetName || p.name === presetName));
  if (repeat) {
    for (const slot of CORE) if (repeat[slot] !== design[slot]) {
      design[slot] = outfit[slot] = repeat[slot];
      (outfit.slotColorSources ??= {})[slot] = 'inferred';
    }
  }
  const same = existing.find(p =>
    (trim(patch.presetName) && p.name.toLowerCase() === presetName.toLowerCase()
      && CORE.some(slot => p[slot] && design[slot])
      && !CORE.some(slot => p[slot] && design[slot] && words(p[slot]) !== words(design[slot]))
      && !((p.dress && (design.top || design.bottom)) || (design.dress && (p.top || p.bottom))))
    || samePresetSignature(p, design),
  );
  if (same) {
    for (const slot of SLOTS) same[slot] = design[slot];
    same.name = presetName;
    same.occasion = occasion;
    same.source = SOURCE_RANK[source] >= SOURCE_RANK[same.source] ? source : same.source;
    const savedWear = presetWear(design.wear, design.outer);
    if (savedWear) same.wear = savedWear;
    else delete same.wear;
    outfit.activePresetId = same.id;
    closetMap.set(key, existing);
    return same;
  }

  const id = allocatePresetId(existing);
  const savedWear = presetWear(design.wear, design.outer);
  const created: OutfitPreset = {
    id,
    name: presetName,
    occasion,
    source,
    outer: design.outer,
    dress: design.dress,
    top: design.top,
    bottom: design.bottom,
    legwear: design.legwear,
    footwear: design.footwear,
    innerwear: design.innerwear,
    accessory: design.accessory,
    ...(savedWear && { wear: savedWear }),
  };
  const updated = [...existing, created];
  // 超过衣橱上限时淘汰最旧的非激活套装，保留 O01 核心套装优先
  while (updated.length > MAX_PRESETS_PER_CHARACTER) {
    const dropIndex = updated.findIndex((p, idx) => idx > 0 && p.id !== id);
    updated.splice(dropIndex >= 0 ? dropIndex : 0, 1);
  }
  outfit.activePresetId = id;
  closetMap.set(key, updated);
  return created;
}

function migrateLegacyClosets(store: V3StoryStore) {
  for (const [key, outfit] of store.wardrobes) {
    if (store.closets.has(key)) continue;
    const list: OutfitPreset[] = [];
    if (DAILY_CORE.some(slot => isSpecificGarment(outfit[slot]))) {
      const id = 'O01';
      list.push({
        id,
        name: inferPresetName(outfit, undefined, undefined, 0),
        occasion: inferPresetOccasion(outfit),
        source: outfit.source ?? 'inferred',
        outer: outfit.outer,
        dress: outfit.dress,
        top: outfit.top,
        bottom: outfit.bottom,
        legwear: outfit.legwear,
        footwear: outfit.footwear,
        innerwear: outfit.innerwear,
        accessory: persistentAccessories(outfit.accessory),
        ...(outfit.slotColorSources && { slotColorSources: { ...outfit.slotColorSources } }),
        ...(presetWear(outfit.wear, outfit.outer) && { wear: presetWear(outfit.wear, outfit.outer) }),
      });
      if (!outfit.activePresetId) outfit.activePresetId = id;
    }
    if (outfit.lastClothed) {
      const lc: OutfitPreset = {
        id: list.length ? 'O02' : 'O01',
        name: inferPresetName(
          {
            outer: outfit.lastClothed.outer ?? '',
            dress: outfit.lastClothed.dress ?? '',
            top: outfit.lastClothed.top ?? '',
            bottom: outfit.lastClothed.bottom ?? '',
            innerwear: '',
          },
          undefined,
          'daily',
          list.length,
        ),
        occasion: 'daily',
        source: 'inferred',
        outer: outfit.lastClothed.outer ?? '',
        dress: outfit.lastClothed.dress ?? '',
        top: outfit.lastClothed.top ?? '',
        bottom: outfit.lastClothed.bottom ?? '',
        legwear: outfit.lastClothed.legwear ?? '',
        footwear: outfit.lastClothed.footwear ?? '',
        innerwear: '',
        accessory: '',
      };
      if (DAILY_CORE.some(slot => isSpecificGarment(lc[slot]))
        && !list.some(p => samePresetSignature(p, lc))) {
        list.push(lc);
      }
    }
    if (list.length) store.closets.set(key, list);
  }
}

export function diagnoseSnapshotIntegrity(snapshot: V3StoryStoreSnapshot) {
  function duplicates(ids: string[]) {
    const seen = new Set<string>();
    const repeated = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) repeated.add(id);
      seen.add(id);
    }
    return [...repeated];
  }
  const closets = new Map(snapshot.closets ?? []);
  return {
    duplicateIdentityIds: duplicates(snapshot.identities.map(([id]) => id)),
    duplicateBodyKeys: duplicates(snapshot.bodies.map(([key]) => key)),
    duplicateWardrobeKeys: duplicates(snapshot.wardrobes.map(([key]) => key)),
    duplicateClosetKeys: duplicates((snapshot.closets ?? []).map(([key]) => key)),
    duplicatePresetIds: (snapshot.closets ?? []).flatMap(([key, list]) =>
      duplicates(list.map(p => p.id)).map(id => ({ key, id }))),
    danglingActivePresetIds: snapshot.wardrobes.flatMap(([key, { activePresetId: id }]) =>
      id && !closets.get(key)?.some(p => p.id === id) ? [{ key, id }] : []),
  };
}

export class V3StoryStore {
  private currentFloor = 0;
  worlds = new Map<string, WorldRecord>();
  identities = new Map<string, IdentityRecord>();
  bodies = new Map<string, BodyRecord>();
  wardrobes = new Map<string, WardrobeRecord>();
  closets = new Map<string, OutfitPreset[]>();
  lastScene = emptyScene('');

  toSnapshot(): V3StoryStoreSnapshot {
    return {
      version: 3,
      worlds: [...this.worlds].map(([key, world]) => [key, { ...world }]),
      identities: [...this.identities].map(([key, person]) => [key, { ...person, aliases: [...person.aliases] }]),
      bodies: [...this.bodies].map(([key, body]) => [key, { ...body, ...(body.dimensionSources && { dimensionSources: { ...body.dimensionSources } }) }]),
      wardrobes: [...this.wardrobes].map(([key, outfit]) => [key, {
        ...outfit,
        ...(outfit.slotColorSources && { slotColorSources: { ...outfit.slotColorSources } }),
        state: [...outfit.state],
        ...(outfit.lastClothed && { lastClothed: { ...outfit.lastClothed } }),
        ...(outfit.wear && { wear: { ...outfit.wear } }),
        ...(outfit.slotConditions && { slotConditions: cloneSlotConditions(outfit.slotConditions) }),
      }]),
      ...(this.closets.size > 0 && {
        closets: [...this.closets].map(([key, list]) => [key, list.map(clonePreset)]),
      }),
      lastScene: { ...this.lastScene },
    };
  }

  private static restore(snap: V3StoryStoreSnapshot, floor: number) {
    const store = new V3StoryStore();
    store.currentFloor = floor;
    store.worlds = new Map(snap.worlds);
    store.identities = new Map(snap.identities);
    store.bodies = new Map(snap.bodies);
    store.wardrobes = new Map(snap.wardrobes);
    store.closets = new Map((snap.closets ?? []).map(([key, list]) => [key, list.map(clonePreset)]));
    store.lastScene = snap.lastScene;
    return store;
  }

  clone() {
    return V3StoryStore.restore(this.toSnapshot(), this.currentFloor);
  }

  static fromSnapshot(snap: V3StoryStoreSnapshot, floor = 0) {
    if (!validSnapshot(snap)) throw new TypeError('无效的 V3 状态快照');
    const store = V3StoryStore.restore(snap, floor).clone();
    // 兼容旧楼的未清洗数据，不改写原消息快照。
    for (const [key, body] of store.bodies) {
      for (const field of LOOK) body[field] = cleanLook(body[field], field);
      const id = key.split('@')[0];
      const person = store.identities.get(id);
      if (person?.gender === 'boy') {
        const look = [body.hair, body.body, body.extra].filter(Boolean).join(', ').toLowerCase();
        if (FEMALE_LOOK_CUE.test(look) && !MALE_LOOK_CUE.test(look)) person.gender = 'girl';
      }
    }
    for (const [key, outfit] of store.wardrobes) {
      const hadDetails = hasOutfitDetails(outfit);
      for (const slot of SLOTS) outfit[slot] = cleanLook(outfit[slot], slot);
      outfit.accessory = persistentAccessories(outfit.accessory);
      outfit.state = outfit.state.flatMap(stableStateTags);
      if (outfit.wear) {
        const cleaned = cleanWearState(outfit.wear);
        if (cleaned) outfit.wear = cleaned;
        else delete outfit.wear;
      }
      if (outfit.slotConditions) {
        const cleaned = cleanSlotConditions(outfit.slotConditions);
        if (cleaned) outfit.slotConditions = cleaned;
        else delete outfit.slotConditions;
      }
      reconcileGarmentLayers(outfit);
      if (outfit.lastClothed) reconcileGarmentLayers(outfit.lastClothed);
      if (hadDetails && !hasOutfitDetails(outfit)) store.wardrobes.delete(key);
    }
    // 旧快照若没有 closets，自动将现有服装与 lastClothed 幂等迁移为 O01/O02 命名套装；已有 closets 同步清洗被临时穿戴态污染的 wear。
    if (!snap.closets) migrateLegacyClosets(store);
    else {
      for (const list of store.closets.values()) {
        for (const preset of list) {
          preset.accessory = persistentAccessories(preset.accessory);
          reconcileGarmentLayers(preset);
          if (!preset.wear) continue;
          const cleaned = presetWear(preset.wear, preset.outer);
          if (cleaned) preset.wear = cleaned;
          else delete preset.wear;
        }
      }
    }
    return store;
  }

  buildStage1Memory(currentWorldHint?: string | Partial<WorldRecord>, targetText = '', currentFloor = this.currentFloor) {
    const hint = (typeof currentWorldHint === 'string' ? currentWorldHint :
      currentWorldHint?.id || currentWorldHint?.name) || this.lastScene.worldId;
    const world = this.worlds.get(hint) ?? [...this.worlds.values()].find(w => w.name === hint);
    const worldId = world?.id ?? trim(hint);
    const lines = [worldDirectory(this.worlds)];
    if (world) lines.push(clip([worldId, world.name, world.era, world.dressCode, world.summary].filter(Boolean).join(' '), 260));
    if (worldId && this.lastScene.worldId === worldId) {
      lines.push(clip(describe(this.lastScene, ['location', 'timeOfDay', 'summary']), 180));
    }
    const story = trim(targetText);
    const hits = [];
    const hitIds = new Set<string>();
    const looks: string[] = [];
    const unnamedCandidates: Array<{ person: IdentityRecord; updatedAt: number; body?: BodyRecord; ref?: { worldId: string; body: BodyRecord } }> = [];
    let references: ReturnType<typeof referenceBodies> | undefined;
    for (const person of this.identities.values()) {
      const names = [person.canonical, ...person.aliases].filter(name => name && story.includes(name)
        && (name === person.canonical || findIdentity(this.identities, name) === person));
      const key = person.id + '@' + worldId;
      const local = this.bodies.get(key);
      if (!names.length) {
        if (worldId && person.gender === 'girl' && (isPlaceholderCanonical(person.canonical) || person.provisional)) {
          const w = this.wardrobes.get(key);
          const updatedAt = w?.updatedAt ?? 0;
          if (!currentFloor || updatedAt === 0 || currentFloor - updatedAt <= 3) {
            const body = local && LOOK.some(k => local[k]) ? local : undefined;
            if (!body) references ??= referenceBodies(this.bodies);
            unnamedCandidates.push({ person, updatedAt, body, ref: body ? undefined : references?.get(person.id) });
          }
        }
        if (worldId && person.gender === 'girl' && local?.hair.trim()) {
          const hair = clip(local.hair.replace(/[\s|]+/g, ' ').trim(), 40);
          const glasses = /(?:^|[,，;；])\s*(?:glasses|眼镜|戴眼镜)\s*(?:[,，;；]|$)/i.test(local.extra);
          looks.push(person.id + ' ' + hair + (glasses && !/glasses|眼镜/i.test(hair) ? '+glasses' : ''));
        }
        continue;
      }
      hitIds.add(person.id);
      const body = local && LOOK.some(k => local[k]) ? local : undefined;
      if (!body) references ??= referenceBodies(this.bodies);
      const ref = body ? undefined : references?.get(person.id);
      const outfit = wardrobeAt(this.wardrobes.get(key), currentFloor);
      const label = [person.id, person.canonical, ...names.filter(n => n !== person.canonical)].join(' ');
      const lightweight = person.gender === 'boy' && !body && !outfit && !ref;
      const placeholderTag = isPlaceholderCanonical(person.canonical)
        ? `待定名占位(揭晓真名须复用${person.id})`
        : '';
      const activeBody = body ?? ref?.body;
      const repairSlots = person.gender === 'girl' ? bodySlotsToRepair(activeBody) : [];
      const hasChineseLook = !!activeBody && LOOK.some(k => hasUnrenderableChineseFragment(activeBody[k]));
      const missingBodyTag = person.gender === 'girl' && !body && !ref
        ? `外貌缺失(本楼须补全${person.id}四槽body)(${repairSlots.join('/')}, 限纯英文)`
        : repairSlots.length
          ? `${hasChineseLook ? '外貌非英文待重写' : '外貌不完整待补齐'}(${repairSlots.join('/')}，本楼须用纯英文Danbooru短词)`
          : '';
      const detail = lightweight ? ['boy', placeholderTag, clip(person.notes, 36)].filter(Boolean).join(' ') : [
        person.gender, placeholderTag, missingBodyTag, body && body.source + ' ' + describe(body, LOOK),
        ref && ('他界外貌参考@' + ref.worldId + ' ' + ref.body.source + ' ' + describe(ref.body, LOOK)),
        outfit && ('衣=' + (describe(outfit, SLOTS) || '空')), outfit?.state.join(', '), person.notes,
      ].filter(Boolean).join(' | ');
      hits.push({ label, detail, index: Math.min(...names.map(n => story.indexOf(n))) });
    }
    hits.sort((a, b) => a.index - b.index);
    // 近期未揭晓真名的占位女角（最多 2 名）即使本楼正文改叫真名不再提旧占位词，仍须暴露给 Stage1 以防另建重名分裂。
    const recentUnnamed = unnamedCandidates
      .filter(c => !hitIds.has(c.person.id))
      .sort((a, b) => b.updatedAt - a.updatedAt || a.person.id.localeCompare(b.person.id))
      .slice(0, 2);
    for (const { person, body, ref } of recentUnnamed) {
      const aliasNote = person.aliases.length ? '别名:' + person.aliases.slice(0, 3).join('/') : '';
      const activeBody = body ?? ref?.body;
      const lookBrief = activeBody ? clip([activeBody.hair, activeBody.eyes].filter(Boolean).join(', '), 80) : '';
      hits.push({
        label: [person.id, person.canonical].join(' '),
        detail: [person.gender, `待定名占位(本楼若揭晓真名须复用${person.id}禁新建)`, aliasNote, lookBrief].filter(Boolean).join(' | '),
        index: Number.MAX_SAFE_INTEGER,
      });
    }
    // 优先容纳所有命中实体的 ID 和名字，再分配剩余预算，按 UTF-16 长度计数。
    const limit = 1500;
    const header = lines.filter(Boolean).join('\n');
    let remaining = limit - header.length - hits.reduce((n, h) => n + h.label.length + 1, 0);
    const rows = hits.map(({ label, detail }, i) => {
      const part = clip(' ' + detail, Math.floor(remaining / (hits.length - i)));
      remaining -= part.length;
      return label + part;
    });
    const memory = clip([header, ...rows].filter(Boolean).join('\n'), limit);
    // 只使用最终余量，按完整条目追加，不让摘要挤占命中人物的详情。
    const budget = Math.min(180, limit - memory.length - 1);
    let summary = '';
    for (const look of looks) {
      const entry = (summary ? ' | ' : 'ExistingLooks(' + worldId + '): ') + look;
      if (summary.length + entry.length <= budget) summary += entry;
    }
    return summary ? memory + '\n' + summary : memory;
  }

  buildAppearanceGuide(currentWorldHint?: string | Partial<WorldRecord>, targetText = '') {
    const hint = (typeof currentWorldHint === 'string' ? currentWorldHint :
      currentWorldHint?.id || currentWorldHint?.name) || this.lastScene.worldId;
    const world = this.worlds.get(hint) ?? [...this.worlds.values()].find(w => w.name === hint);
    const worldId = world?.id ?? trim(hint);
    const guide = buildAppearanceDiversityGuide({
      identities: this.identities,
      bodies: this.bodies,
      world,
      worldId,
      targetText,
    });
    const story = trim(targetText);
    if (!story || !worldId) return guide;
    const missingGirls: string[] = [];
    for (const person of this.identities.values()) {
      if (person.gender !== 'girl') continue;
      const names = [person.canonical, ...person.aliases].filter(name => name && story.includes(name)
        && (name === person.canonical || findIdentity(this.identities, name) === person));
      if (!names.length) continue;
      const body = this.bodies.get(person.id + '@' + worldId);
      const repairSlots = bodySlotsToRepair(body);
      if (repairSlots.length) {
        const hasChineseLook = !!body && LOOK.some(k => hasUnrenderableChineseFragment(body[k]));
        const label = !body
          ? `外貌缺失(本楼须补全${person.id}四槽body)`
          : hasChineseLook ? '外貌非英文待重写' : '外貌不完整待补齐';
        missingGirls.push(`${person.id} ${person.canonical} ${label}[${repairSlots.join('/')}]`);
      }
    }
    if (!missingGirls.length) return guide;
    const repairHeader = `【⚠ 老女角外貌缺失或非英文待补全】本楼务必在 identityUpdates 中复用原 ID，用纯英文 Danbooru 短词（严禁中文）补齐/重写所列 body 槽：${missingGirls.join('、')}`;
    return guide ? `${repairHeader}\n${guide}` : repairHeader;
  }

  /**
   * 独立生成本楼命中角色的带槽位衣橱总表 + 已保存命名套装目录 + 时代防撞衫推荐池，
   * 彻底避免因 1500 字核心记忆被多角色 8 维外貌占满而截断服装信息。
   */
  buildWardrobeGuide(currentWorldHint?: string | Partial<WorldRecord>, targetText = '', currentFloor = this.currentFloor) {
    const hint = (typeof currentWorldHint === 'string' ? currentWorldHint :
      currentWorldHint?.id || currentWorldHint?.name) || this.lastScene.worldId;
    const world = this.worlds.get(hint) ?? [...this.worlds.values()].find(w => w.name === hint);
    const worldId = world?.id ?? trim(hint);
    const story = trim(targetText);
    if (!story) return '';

    const hits: Array<{
      id: string;
      canonical: string;
      gender: IdentityRecord['gender'];
      index: number;
      outfit: WardrobeRecord | undefined;
      closet: readonly OutfitPreset[] | undefined;
    }> = [];
    for (const person of this.identities.values()) {
      const names = [person.canonical, ...person.aliases].filter(name => name && story.includes(name)
        && (name === person.canonical || findIdentity(this.identities, name) === person));
      if (!names.length) continue;
      const key = worldId ? person.id + '@' + worldId : '';
      hits.push({
        id: person.id,
        canonical: person.canonical,
        gender: person.gender,
        index: Math.min(...names.map(n => story.indexOf(n))),
        outfit: key ? wardrobeAt(this.wardrobes.get(key), currentFloor) : undefined,
        closet: key ? this.closets.get(key) : undefined,
      });
    }

    const lines: string[] = [];
    let needGirlCount = 0;

    const listed = hits.filter(h => h.gender !== 'boy' || h.outfit || h.closet?.length);
    if (listed.length && worldId) {
      listed.sort((a, b) => a.index - b.index);
      lines.push(
        `【本楼在场角色锁定衣橱（${worldId}；无换衣/穿脱严禁重发 wardrobePatch；衣橱 8 槽与 state 必须填纯英文短 tag 严禁中文；同场合[睡衣/居家/校服/运动]优先 use_preset 复用，未写新色新款禁 replace_all 造新套；补细节/纠偏用 mode:"observe"）】`,
      );
      for (const { id, canonical, gender, outfit, closet } of listed) {
        const activePreset = outfit?.activePresetId
          ? closet?.find(p => p.id === outfit.activePresetId)
          : undefined;
        const tagHeader = activePreset ? `[${activePreset.id} ${activePreset.name}] ` : '';
        if (!outfit && gender === 'boy') {
          lines.push('- ' + id + ' ' + canonical);
        } else if (!outfit) {
          needGirlCount++;
          lines.push(`- ${id} ${canonical}: (衣橱待初始化；正文有写按正文，未写可直接选用下方参考池模板 ID 或填具体英文四要素，禁留空)`);
        } else {
          const slotParts = SLOTS.filter(slot => !!outfit[slot]).map(slot => `${slot}=${outfit[slot]}`);
          if (outfit.wear) {
            const wParts = [
              outfit.wear.outerClosure && `outer:${outfit.wear.outerClosure}`,
              outfit.wear.outerPlacement && outfit.wear.outerPlacement !== 'worn' && `place:${outfit.wear.outerPlacement}`,
              outfit.wear.sleeves && outfit.wear.sleeves !== 'normal' && `sleeves:${outfit.wear.sleeves}`,
              outfit.wear.collar && outfit.wear.collar !== 'normal' && `collar:${outfit.wear.collar}`,
            ].filter(Boolean);
            if (wParts.length) slotParts.push(`wear={${wParts.join(',')}}`);
          }
          if (outfit.slotConditions) {
            const cParts = CONDITION_SLOTS
              .filter(s => outfit.slotConditions?.[s]?.length)
              .map(s => `${s}:${outfit.slotConditions![s]!.join('+')}`);
            if (cParts.length) slotParts.push(`cond={${cParts.join(',')}}`);
          }
          if (outfit.state.length) slotParts.push(`state=[${outfit.state.join(', ')}]`);
          if (!slotParts.length) {
            lines.push(`- ${id} ${canonical}: (当前全裸；若进入公共场景请用 use_preset 或 replace_all 换回具体常服)`);
          } else {
            lines.push(`- ${id} ${canonical}: ${tagHeader}${slotParts.join(' | ')}`);
          }
        }
        if (closet?.length) {
          const others = closet.filter(p => p.id !== outfit?.activePresetId);
          if (others.length) {
            lines.push(`  ↳ 已存套装可复用: ${others.map(presetSummary).join(' | ')}`);
          }
        }
      }
    }

    // 首楼或存在待初始化角色时，注入时代防撞衫推荐穿搭池（含模板 ID，LLM 可一键 usePreset 引用）
    if (!hits.length) {
      needGirlCount = 2;
    }
    if (needGirlCount > 0) {
      const suggestion = buildWardrobeTemplateSuggestions({
        world,
        worldId: worldId || 'W1',
        wardrobes: this.wardrobes,
        targetText: story,
        needGirlCount,
        needBoyCount: 0,
      });
      if (suggestion) lines.push(suggestion);
    }

    return lines.join('\n');
  }

  applyStage1Delta(floor: number, output: Stage1Output, options: { protagonistName?: string } = {}) {
    const { world = {}, events = [], identityUpdates = [], shots = [], sceneEnd = {} } = output;
    const groups = groupShots(output);
    // 临时登记用于解析本楼所有引用。现实身份另行提交，梦境人物及别名不进入存档。
    const identities = new Map(this.identities);
    const reserved = new Set(identityUpdates.map(u => trim(u.id)));
    const occupiedIds = new Set<string>();
    for (const layer of [this.bodies, this.wardrobes, this.closets]) {
      for (const k of layer.keys()) {
        const cid = k.split('@')[0];
        if (cid && !identities.has(cid)) occupiedIds.add(cid);
      }
    }
    const remap = new Map<string, string>();
    const promoted = new Set<string>();
    const updates = identityUpdates.map(update => ({
      update, id: register(identities, update, reserved, identityUpdates, remap, promoted, occupiedIds),
    }));
    const resolve = (ref: string) => remap.get(ref) ?? findIdentity(identities, ref)?.id ?? ref;

    const name = trim(world.name);
    const eventWorld = trim(events.find(e => !e.timeline || e.timeline === 'present')?.world);
    const requestedId = trim(world.id) || eventWorld;
    const usesDefault = (id?: string) => !id || id === requestedId;
    const presentActors = new Set<string>();
    const plans: EventPlan[] = events.map(event => {
      const indices = groups.get(event.id)!;
      const refs = [...(event.actors ?? []), ...Object.keys(event.wardrobePatch ?? {}),
        ...Object.keys(event.bodyPatch ?? {}), ...indices.flatMap(i => shots[i].visible ?? [])];
      const actors = new Set(refs.map(resolve));
      const timeline = event.timeline || 'present';
      if (timeline === 'present' && usesDefault(event.world)) {
        for (const id of actors) presentActors.add(id);
      }
      return { event: { ...event, timeline }, indices, actors, worldId: '', looks: new Map() };
    });

    const era = trim(world.era);
    const named = [...this.worlds.values()].find(w => name && w.name === name && (!era || !w.era || era === w.era));
    const known = this.worlds.get(requestedId);
    const eraConflict = !!(known?.era && era && known.era !== era);
    const nameConflict = !!(known?.name && name && known.name !== name && !sharesWorldName(name, known.name));
    const returning = !named && (!known || eraConflict || nameConflict)
      ? returningWorld(this, identities, { ...world, era: era || known?.era }, presentActors, options.protagonistName)
      : undefined;
    const collision = !!known && (eraConflict || (nameConflict && returning?.id !== known.id));
    const matched = named ?? (collision ? undefined : known) ?? returning;
    const last = this.worlds.get(this.lastScene.worldId);
    const canContinue = last && !name && !collision && (!era || !last.era || last.era === era);
    const defaultId = matched?.id || (!collision && requestedId) || (canContinue && last.id) ||
      allocate(this.worlds, 'W', new Set(events.map(e => trim(e.world))));
    const worldOf = (id?: string) => !id || usesDefault(id) ? defaultId : id;
    for (const plan of plans) plan.worldId = worldOf(plan.event.world);
    const getWorld = (id: string): WorldRecord => {
      const record = { id, name: '', era: '', dressCode: '', summary: '', ...this.worlds.get(id) };
      if (id === defaultId) {
        if (!record.name) record.name = name;
        for (const k of ['era', 'dressCode', 'summary'] as const) if (trim(world[k])) record[k] = trim(world[k]);
      }
      return record;
    };

    const allPresent = plans.every(p => p.event.timeline === 'present');
    const hasPresent = !plans.length || plans.some(p => p.event.timeline === 'present');
    const bodyUpdates: { id: string; worldId: string; pos?: string }[] = [];
    for (const { update, id } of updates) {
      const timeline = update.timeline ?? update.body?.timeline;
      const updateWorld = worldOf(update.worldId);
      const mentions = plans.filter(p => p.actors.has(id) && (!update.worldId || updateWorld === p.worldId));
      // 未标注时间的混合叙事外貌优先归到非现实镜头，避免泄漏到后续现实。
      const scoped = mentions.filter(p => timeline ? p.event.timeline === timeline : p.event.timeline !== 'present');
      const candidates = timeline || scoped.length ? scoped : mentions;
      const plan = update.eventId ? plans.find(p => p.event.id === update.eventId) :
        candidates.find(p => p.worldId === defaultId) ?? candidates[0];
      if (plan && timeline && timeline !== plan.event.timeline) continue;
      const persist = plan ? plan.event.timeline === 'present' :
        !update.eventId && !mentions.length && hasPresent && (timeline === 'present' || (!timeline && allPresent));
      if (persist) writeIdentity(this.identities, id, update);
      if (!update.body || (update.body.timeline && timeline !== update.body.timeline)) continue;
      const preserveHairEyes = promoted.has(id) && !update.eventId;
      const allowExplicitOverwrite = !!update.eventId || (!!plan && plan.event.timeline !== 'present');
      if (plan) addLook(plan, id, update.body, preserveHairEyes, allowExplicitOverwrite);
      else if (persist) {
        const key = id + '@' + updateWorld;
        this.bodies.set(key, mergeBody(this.bodies.get(key), update.body, preserveHairEyes, allowExplicitOverwrite));
      }
      if (persist) bodyUpdates.push({ id, worldId: plan?.worldId ?? updateWorld, pos: plan?.event.pos });
    }

    // Collect evidence across present events, but only issue IDs actually visible in a shot.
    const visibleOrphans = new Map<string, { cue: boolean; aliases: Set<string> }>();
    for (const { event, indices, worldId } of plans) {
      if (event.timeline !== 'present') continue;
      for (const index of indices) {
        const shot = shots[index];
        const visible = unique((shot.visible ?? []).map(resolve));
        for (const id of visible) {
          if (!/^C\d+$/.test(id) || identities.has(id) || (shot.viewer && resolve(shot.viewer) === id)) continue;
          const key = id + '@' + worldId;
          const text = [shot.action, shot.evidence, event.evidence, event.summary].join(' ');
          const cue = visible.length === 1 && /她|女孩|女人|女朋友|女士|女生/.test(text) && !/他|男孩|男人/.test(text);
          const evidence = visibleOrphans.get(key) ?? { cue: false, aliases: new Set<string>() };
          if (cue) {
            evidence.cue = true;
            const features = text.match(/(?:[黑白金银红蓝紫棕粉栗]色?(?:长发|短发|发|马尾)|双马尾|马尾|戴眼镜的?)(?:女学生|女孩|女生|女士|女人)/g);
            for (const feature of features ?? []) evidence.aliases.add(feature);
          }
          visibleOrphans.set(key, evidence);
        }
      }
    }
    for (const [key, { cue, aliases }] of visibleOrphans) {
      const [id, worldId] = key.split('@');
      const fragments = { hair: '', eyes: '', body: '', extra: '' };
      const prior = this.bodies.get(key);
      const inferred = new Set<typeof dimensions[number]>();
      if (prior) for (const slot of LOOK) {
        fragments[slot] = prior[slot];
        if (prior.source === 'inferred') for (const dim of appearanceDimensions(slot, prior[slot])) inferred.add(dim);
      }
      let female = cue;
      for (const plan of plans) {
        if (plan.worldId !== worldId || plan.event.timeline !== 'present') continue;
        const patch = plan.event.bodyPatch?.[id];
        if (patch && (!patch.timeline || patch.timeline === 'present')) {
          for (const slot of LOOK) {
            const value = cleanLook(patch[slot], slot);
            if (!value) continue;
            if (patch.source === 'inferred') {
              for (const dim of appearanceDimensions(slot, value)) {
                if (!appearanceDimensions(slot, fragments[slot]).includes(dim)) inferred.add(dim);
              }
              fragments[slot] = mergeBodySlotPreservingDims(value, fragments[slot], slot);
            } else {
              for (const dim of appearanceDimensions(slot, value)) inferred.delete(dim);
              fragments[slot] = mergeBodySlotPreservingDims(fragments[slot], value, slot);
            }
          }
        }
        const clothes = plan.event.wardrobePatch?.[id];
        if (clothes && clothes.mode !== 'undress_all') {
          const evidence = [clothes.top, clothes.bottom, clothes.innerwear, clothes.legwear].join(', ');
          if (cleanLook(clothes.dress ?? '', 'dress')
            || /\b(?:(?:mini|maxi)?skirt|bra|panties|pantyhose)\b|裙|胸罩/i.test(evidence)) female = true;
        }
      }
      const text = Object.values(fragments).join(', ').toLowerCase();
      if (MALE_LOOK_CUE.test(text) || !(female || FEMALE_LOOK_CUE.test(text) || /女性|女孩|女人/.test(text))) continue;
      const person: IdentityRecord = { id, canonical: '待登记女孩' + (id.replace(/^C0*/i, '') || '1'), aliases: [...aliases], gender: 'girl', notes: '',
        provisional: true, provisionalSource: 'visible_orphan' };
      identities.set(id, person);
      this.identities.set(id, person);
      const body = inferFallbackAppearance({
        worldId, characterId: id, explicitFragments: fragments,
        occupiedAppearances: [...this.bodies].filter(([k]) => k.endsWith('@' + worldId)).map(([, b]) => b),
      });
      if (body.dimensionSources) for (const dim of inferred) body.dimensionSources[dim] = 'inferred';
      this.bodies.set(key, body);
    }

    const changes = new Map<EventPlan, DesignChange[]>();
    // 记录同楼刚刚被 reusedSameOccasionPreset 拦下的臆造衣槽，防止后续 state_change / mode:"patch" 复述同一批被拒单品偷渡换装！
    const rejectedSameOccasion = new Map<string, Partial<Record<typeof CORE[number], string>>>();
    const forgetCarried = () => {
      for (const [key, outfit] of this.wardrobes) {
        const accessory = persistentAccessories(outfit.accessory);
        if (accessory !== outfit.accessory) this.wardrobes.set(key, { ...outfit, accessory });
      }
    };
    let scene = { ...this.lastScene };
    if (!events.length) {
      this.worlds.set(defaultId, getWorld(defaultId));
      if (scene.worldId !== defaultId) scene = emptyScene(defaultId);
    }
    const shotSnapshots = new Array<ShotSnapshot>(shots.length);
    let propLocation = scene.location;
    for (const plan of plans) {
      const { event, indices, worldId, looks } = plan;
      const present = event.timeline === 'present';
      const current = getWorld(worldId);
      const eventScene = scene.worldId === worldId ? { ...scene } : emptyScene(worldId);
      for (const key of SCENE) if (trim(event[key])) eventScene[key] = trim(event[key]);

      // 单事件临时增量，非现实分支取镜后直接丢弃。
      if (present) {
        const location = event.location || shots[indices[0]]?.location || propLocation;
        if (scene.worldId !== worldId || propLocation !== location) forgetCarried();
        propLocation = location;
      }
      const bodies = new Map<string, BodyRecord>();
      const outfits = new Map<string, WardrobeRecord>();
      const eventClosets = new Map<string, OutfitPreset[]>();
      const usedColors = new Set<string>();
      if (event.wardrobePatch) {
        const collect = (item: WardrobePatchInput | OutfitPreset) => {
          for (const slot of CORE) usedColors.add(extractGarmentColor(item[slot] ?? ''));
        };
        for (const [key, list] of this.closets) if (key.endsWith('@' + worldId)) list.forEach(collect);
        for (const [key, wardrobe] of this.wardrobes) if (key.endsWith('@' + worldId)) collect(wardrobe);
        Object.values(event.wardrobePatch).forEach(collect);
      }
      const eyewearOff = new Set<string>();
      for (const [ref, patch] of Object.entries(event.bodyPatch ?? {})) addLook(plan, resolve(ref), patch, false, true);
      for (const [id, patches] of looks) {
        const key = id + '@' + worldId;
        for (const { patch, preserveHairEyes, allowExplicitOverwrite } of patches) {
          bodies.set(key, mergeBody(bodies.get(key) ?? this.bodies.get(key), patch, preserveHairEyes, allowExplicitOverwrite));
        }
      }
      for (const [ref, rawPatch] of Object.entries(event.wardrobePatch ?? {})) {
        const key = resolve(ref) + '@' + worldId;
        const old = outfits.get(key) ?? this.wardrobes.get(key);
        const currentCloset = eventClosets.get(key) ?? this.closets.get(key);
        let patch = rawPatch;
        const rejected = rejectedSameOccasion.get(key);
        if (rejected && (!patch.mode || patch.mode === 'patch') && !patch.usePreset) {
          let filtered: WardrobePatchInput | null = null;
          for (const slot of CORE) {
            const incoming = trim(patch[slot] ?? '');
            if (incoming && rejected[slot] && words(incoming) === rejected[slot]) {
              filtered ??= { ...patch };
              delete filtered[slot];
            }
          }
          if (filtered) patch = filtered;
        }
        // mergeWardrobe 会丢弃否定词。仅给本事件的镜头保留摘镜信号，不写入跨楼状态。
        if (!patch.clearState && !patch.clearSlots?.includes('state') && patch.mode !== 'undress_all'
          && patch.state?.flatMap(visualFragments).some(isAbsentEyewear)) eyewearOff.add(key);
        const { outfit, details, reusedSameOccasionPreset } = mergeWardrobeDetails(old, patch, floor, currentCloset, current.era);
        if (reusedSameOccasionPreset) {
          const blocked: Partial<Record<typeof CORE[number], string>> = {};
          for (const slot of CORE) {
            const incoming = trim(rawPatch[slot] ?? '');
            if (incoming && words(incoming) !== words(outfit[slot])) blocked[slot] = words(incoming);
          }
          if (Object.keys(blocked).length) rejectedSameOccasion.set(key, blocked);
        } else if (patch.mode === 'replace_all' || patch.mode === 'use_preset' || patch.usePreset) {
          rejectedSameOccasion.delete(key);
        }
        // 缺档表示未知，首次仅有占位的补丁不能被投影成已脱衣。
        if (old || patch.mode === 'undress_all' || hasOutfitDetails(outfit)) {
          if (!eventClosets.has(key) && currentCloset) {
            eventClosets.set(key, currentCloset.map(clonePreset));
          }
          const active = currentCloset?.find(p => p.id === outfit.activePresetId);
          const updating = !!active && (!patch.mode || patch.mode === 'patch' || patch.mode === 'observe');
          const accessory = outfit.accessory;
          outfit.accessory = persistentAccessories(accessory, updating) || (updating ? active?.accessory ?? '' : '');
          if (details.accessory) details.accessory = persistentAccessories(details.accessory, updating);
          const preset = upsertClosetPreset(eventClosets, key, outfit, patch, details, reusedSameOccasionPreset);
          outfit.accessory = accessory;
          // The upsert may return a detached clone when only the color source changes.
          const saved = eventClosets.get(key)?.find(p => p.id === preset?.id);
          finalizeColors(key, current.era, outfit, saved, patch, details, usedColors);
          if (present) {
            const list = changes.get(plan) ?? [];
            list.push({ key, patch, old, outfit, details });
            changes.set(plan, list);
          }
          const updatedCloset = eventClosets.get(key) ?? currentCloset;
          if (!outfit.lastClothed && updatedCloset?.length) {
            const dailyPreset = [...updatedCloset].reverse().find(p =>
              p.occasion === 'daily' || p.occasion === 'school' || p.occasion === 'work',
            );
            const fallback = dailyPreset && everydayClothes(dailyPreset);
            if (fallback) outfit.lastClothed = { ...fallback };
          }
          outfits.set(key, outfit);
        }
      }
      for (const index of indices) {
        const shot = shots[index];
        const characters = unique((shot.visible ?? []).map(resolve)).map(id => {
          const key = id + '@' + worldId;
          const person = (present ? this.identities : identities).get(id);
          const wardrobe = outfits.get(key) ?? wardrobeAt(this.wardrobes.get(key), floor) ?? null;
          const closet = eventClosets.get(key) ?? this.closets.get(key);
          const activePresetName = wardrobe?.activePresetId
            ? closet?.find(p => p.id === wardrobe.activePresetId)?.name
            : undefined;
          return {
            id, canonical: person?.canonical ?? id, gender: person?.gender ?? 'other',
            body: bodies.get(key) ?? this.bodies.get(key) ?? fallbackBody(this.bodies, id, this.lastScene.worldId),
            wardrobe,
            ...(activePresetName && { activePresetName }),
            ...(eyewearOff.has(key) && { eyewearOff: true }),
          };
        });
        shotSnapshots[index] = structuredClone({
          shotId: shot.id, eventId: event.id, timeline: event.timeline ?? 'present',
          floor, ...(shot.viewer && { viewerId: resolve(shot.viewer) }),
          pos: shot.pos || event.pos || '', worldId, worldEra: current.era,
          location: shot.location || eventScene.location, lighting: trim(shot.lighting),
          camera: shot.camera ?? 'third_person', shotSize: trim(shot.shotSize), size: shot.size ?? 'portrait',
          action: trim(shot.action) || trim(event.summary), evidence: trim(shot.evidence) || trim(event.evidence),
          characters,
        });
      }
      if (present) {
        this.worlds.set(worldId, current);
        for (const [key, body] of bodies) this.bodies.set(key, body);
        for (const [key, outfit] of outfits) this.wardrobes.set(key, outfit);
        for (const [key, list] of eventClosets) this.closets.set(key, list);
        scene = eventScene;
      }
    }
    if (hasPresent) {
      for (const key of SCENE) if (trim(sceneEnd[key])) scene[key] = trim(sceneEnd[key]);
      this.lastScene = scene;
    }
    backfillDesigns(plans, changes, shotSnapshots);
    forgetCarried();
    this.currentFloor = floor;
    return { worldId: this.lastScene.worldId, shotSnapshots, bodyUpdates, resolveRef: resolve };
  }
}

type Row = Record<string, unknown>;
const object = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v);
const strings = (v: unknown) => Array.isArray(v) && v.every(s => typeof s === 'string');
const fields = (v: Row, keys: readonly string[]) => keys.every(k => typeof v[k] === 'string');
const index = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

function validRows(rows: unknown, valid: (row: Row, key: string) => boolean) {
  return Array.isArray(rows) && rows.every(pair => Array.isArray(pair) && pair.length === 2 &&
    typeof pair[0] === 'string' && !!pair[0] && object(pair[1]) && valid(pair[1], pair[0]));
}

function validWear(v: unknown): boolean {
  if (v === undefined) return true;
  if (!object(v)) return false;
  return (v.outerClosure === undefined || v.outerClosure === 'open' || v.outerClosure === 'closed')
    && (v.outerPlacement === undefined || v.outerPlacement === 'worn' || v.outerPlacement === 'draped'
      || v.outerPlacement === 'waist' || v.outerPlacement === 'held')
    && (v.sleeves === undefined || v.sleeves === 'normal' || v.sleeves === 'rolled')
    && (v.collar === undefined || v.collar === 'normal' || v.collar === 'open');
}

function validSlotConditions(v: unknown): boolean {
  if (v === undefined) return true;
  if (!object(v)) return false;
  return Object.entries(v).every(([k, val]) =>
    (CONDITION_SLOTS as readonly string[]).includes(k) && strings(val),
  );
}

function validWardrobeSource(v: unknown): boolean {
  return v === undefined || v === 'explicit' || v === 'inferred' || v === 'template';
}

function validSources(value: unknown, keys: readonly string[]) {
  return value === undefined || (object(value) && Object.entries(value).every(([key, source]) =>
    keys.includes(key) && (source === 'explicit' || source === 'inferred')));
}

function validPreset(v: unknown): boolean {
  return object(v)
    && typeof v.id === 'string' && !!v.id
    && typeof v.name === 'string'
    && (v.occasion === undefined || typeof v.occasion === 'string')
    && (v.source === 'explicit' || v.source === 'inferred' || v.source === 'template')
    && fields(v, SLOTS) && validSources(v.slotColorSources, CORE)
    && validWear(v.wear);
}

function validClosets(v: unknown): boolean {
  if (v === undefined) return true;
  return Array.isArray(v) && v.every(pair =>
    Array.isArray(pair) && pair.length === 2 && typeof pair[0] === 'string' && !!pair[0]
    && Array.isArray(pair[1]) && pair[1].every(validPreset),
  );
}

function validSnapshot(s: unknown): s is V3StoryStoreSnapshot {
  return object(s) && s.version === 3 && object(s.lastScene) && fields(s.lastScene, ['worldId', ...SCENE]) &&
    validRows(s.worlds, (w, id) => w.id === id && fields(w, ['name', 'era', 'dressCode', 'summary'])) &&
    validRows(s.identities, (p, id) => p.id === id && fields(p, ['canonical', 'notes']) && strings(p.aliases) &&
      (p.provisional === undefined || typeof p.provisional === 'boolean') &&
      (p.provisionalSource === undefined || p.provisionalSource === 'visible_orphan') &&
      (p.gender === 'girl' || p.gender === 'boy' || p.gender === 'other')) &&
    validRows(s.bodies, b => fields(b, LOOK) && validSources(b.dimensionSources, dimensions) && (b.source === 'explicit' || b.source === 'inferred')) &&
    validRows(s.wardrobes, w => fields(w, SLOTS) && validSources(w.slotColorSources, CORE) && index(w.updatedAt) && strings(w.state)
      && (w.stateUpdatedAt === undefined || index(w.stateUpdatedAt))
      && (w.lastClothed === undefined || (object(w.lastClothed) && Object.values(w.lastClothed).every(v => typeof v === 'string')))
      && validWardrobeSource(w.source)
      && (w.activePresetId === undefined || typeof w.activePresetId === 'string')
      && validWear(w.wear)
      && validSlotConditions(w.slotConditions)) &&
    validClosets(s.closets);
}

type FloorMessage = Pick<STMessage, 'extra' | 'swipe_id'>;

export function readV3FloorState(message: FloorMessage | undefined): V3FloorStateExtra | null {
  const extra = message?.extra?.[BBI_V3_STATE_EXTRA_KEY];
  if (!object(extra) || extra.version !== 3 || !index(extra.floor) || !index(extra.swipe) ||
    typeof extra.worldId !== 'string' || !validSnapshot(extra.snapshot)) return null;
  const { floor, swipe, worldId, snapshot } = extra;
  const wardrobeDiagnostics = Array.isArray(extra.wardrobeDiagnostics)
    ? (extra.wardrobeDiagnostics as WardrobeFrameDiagnostic[])
    : undefined;
  return {
    version: 3, floor, swipe, worldId, snapshot,
    ...(wardrobeDiagnostics?.length && { wardrobeDiagnostics }),
  };
}

export function makeV3FloorStateExtra(
  floor: number,
  swipe: number,
  worldId: string,
  store: V3StoryStore,
  wardrobeDiagnostics?: WardrobeFrameDiagnostic[],
): V3FloorStateExtra {
  return {
    version: 3, floor, swipe, worldId, snapshot: store.toSnapshot(),
    ...(wardrobeDiagnostics?.length && { wardrobeDiagnostics }),
  };
}

export function findV3StateBeforeFloor(chat: readonly FloorMessage[], floor: number) {
  for (let i = Math.min(floor, chat.length) - 1; i >= 0; i--) {
    const state = readV3FloorState(chat[i]);
    if (state && state.floor === i && state.swipe === (chat[i].swipe_id ?? 0)) {
      return state;
    }
  }
  return null;
}

export function readV3StoreBeforeFloor(chat: readonly FloorMessage[], floor: number): V3StoryStore {
  const state = findV3StateBeforeFloor(chat, floor);
  return state ? V3StoryStore.fromSnapshot(state.snapshot, floor) : new V3StoryStore();
}
