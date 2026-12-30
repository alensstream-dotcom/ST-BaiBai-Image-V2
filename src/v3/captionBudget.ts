import { tokenKey } from '@/autoTag/visibilityMask';

export interface CharacterCaptionInput {
  castCount: number;
  supportingMale?: boolean;
  lead: string;
  hair: readonly string[];
  eyes: readonly string[];
  body: readonly string[];
  extra: readonly string[];
  outfit: readonly string[];
  accessories?: readonly string[];
  state?: readonly string[];
  motion: readonly string[];
  clothingTrimmed?: readonly string[];
  requiredOutfit?: readonly string[];
}

const wordCount = (tag: string) => tokenKey(tag).replace(/^(?:source|target|mutual)#/, '')
  .match(/[a-z]+(?:['’][a-z]+)*/g)?.length ?? 0;
const words = (tags: readonly string[]) => tags.reduce((sum, tag) => sum + wordCount(tag), 0);

// 上游按逗号切分过。先恢复跨逗号的权重组，再做排序和整项裁剪。
export function groupWeightedTags(tags: readonly string[]): string[] {
  const groups: string[] = [];
  let open = false;
  for (const tag of tags) {
    if (open) groups[groups.length - 1] += ', ' + tag;
    else groups.push(tag);
    open = (open || /^[+-]?(?:\d+\.?\d*|\.\d+)::/.test(tag)) && !tag.endsWith('::');
  }
  return groups;
}

// 只有明确的表情/视线降到次级。未知动作、道具、方位与所有配对均保底。
const expression = /^(?:looking (?:at viewer|away|up|down|back)|(?:slight |soft |gentle |faint |wide )?(?:smiling|smile|grin|grinning|blush|blushing|angry|nervous|frowning|teary eyes|closed eyes|open mouth|parted lips|surprised|startled|shocked|serious|embarrassed|happy|sad)|[\w -]+ expression)$/;
const position = /^(?:(?:on|at|in) (?:the )?)?(?:left|right|center|foreground|background)(?: (?:left|right|foreground|background|center))?$/;
const staticDetail = /^(?:no .+|(?:one )?barefoot|backless|(?:wet|messy|windblown|flowing) hair|old man|mature male|faceless male)$/;
const actionCue = /^(?:source|target|mutual)#|\b(?:[a-z]+ing|seated|kneel|hug|kiss|pressed|wrapped|hand on|arms? (?:around|raised|crossed)|hands? clasped)\b/;
const filler = /\b(?:balanced proportions|elegant proportions|sculpted facial features|delicate features|natural complexion|beautiful face|graceful posture)\b/;
const importantBody = /\b(?:skin|tanned|freckles|scar|build|figure|stature|tall|petite|slim|muscular|breasts?|woman|man)\b/;

function compactBody(tag: string) {
  if (tag.includes('::')) return tag;
  const concise = tag.replace(/\b(?:slightly|delicate|refined|graceful|elegant|beautiful|soft|lovely|well[- ]proportioned)\s+/gi, '').trim();
  return /^(?:face|body|features|build|figure)?$/i.test(concise) ? tag : concise;
}

/** 单帧软预算。所有操作只作用于标签副本，绝不截断主衣、锁定外貌或动作。 */
export function budgetCharacterCaption(input: CharacterCaptionInput) {
  const target = input.supportingMale ? (input.castCount >= 3 ? 22 : 26)
    : input.castCount >= 3 ? 42 : input.castCount === 2 ? 50 : 60;
  const seen = new Set<string>();
  function unique(tags: readonly string[]) {
    return groupWeightedTags(tags).filter(tag => {
      const key = tokenKey(tag);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  const lead = unique([input.lead]);
  const hair = unique(input.hair);
  const eyes = unique(input.eyes);
  const body = unique(input.body);
  const extra = unique(input.extra);
  const outfit = unique(input.outfit);
  const state = unique(input.state ?? []);
  const motion = unique(input.motion);
  const core = motion.filter(tag => !expression.test(tokenKey(tag)));
  const candidates = core.filter(tag => !staticDetail.test(tokenKey(tag)) && !position.test(tokenKey(tag)));
  const actions = candidates.filter(tag => actionCue.test(tokenKey(tag)));
  if (!actions.length && candidates.length) actions.push(candidates[0]);
  const primaryMotion = actions.slice(0, 2);
  // 第二项若隔着其他核心事实，保持原本相邻动作的顺序。
  if (primaryMotion.length === 2 && candidates.indexOf(primaryMotion[1]) !== candidates.indexOf(primaryMotion[0]) + 1) {
    primaryMotion.pop();
  }
  const secondary = motion.filter(tag => !core.includes(tag));
  const before = [...lead, ...hair, ...eyes, ...body, ...extra, ...outfit, ...state, ...motion];
  const budgetTrimmed = unique(input.clothingTrimmed ?? []);
  const captionWordsBefore = words(before) + words(budgetTrimmed);
  const firstMotion = (tags: string[]) => {
    const index = tags.findIndex(tag => actions.includes(tag));
    return index < 0 ? undefined : words(tags.slice(0, index)) + 1;
  };
  const forward = captionWordsBefore > 55 || (firstMotion(before) ?? 0) > 25;
  const accessoryKeys = new Set(groupWeightedTags(input.accessories ?? []).map(tokenKey));
  const accessories = outfit.filter(tag => accessoryKeys.has(tokenKey(tag)));
  const primary = outfit.filter(tag => !accessoryKeys.has(tokenKey(tag)));

  let tags = before;
  if (forward) {
    // 发色、长度和发型始终作为一个连续块。眼部只在完整词组放得下时前置。
    const head = [...lead, ...hair];
    const rest = [...core.filter(t => !primaryMotion.includes(t)), ...primary, ...body, ...extra,
      ...secondary, ...accessories, ...state];
    const headWords = words(head);
    const earlyEyes = headWords + words(eyes) < 20 ? eyes.length
      : eyes.length && headWords + wordCount(eyes[0]) < 20 ? 1 : 0;
    tags = headWords >= 20
      ? [...lead, ...primaryMotion, ...hair, ...eyes, ...rest]
      : [...head, ...eyes.slice(0, earlyEyes), ...primaryMotion, ...eyes.slice(earlyEyes), ...rest];
  }

  // 先去低信息套话，再删重复装饰，最后才牺牲次要体貌。动作、表情和可见状态均不硬截断。
  const optional = [
    ...body.filter(tag => filler.test(tokenKey(tag))),
    ...accessories.slice().reverse(),
    ...extra.slice(1).reverse(),
    ...body.filter(tag => !importantBody.test(tokenKey(tag))).reverse(),
    ...body.slice().reverse(),
    ...(input.supportingMale ? [...secondary, ...eyes.slice().reverse(), ...primary.slice(1).reverse(),
      ...state.slice().reverse(), ...core.slice().reverse(), ...extra.slice(0, 1)] : []),
  ];
  // 旧快照可能在 extra/body 中复述主衣或动作；即使去重保留的是前项也不得裁掉该事实。
  const required = new Set([...(input.supportingMale
    ? [...primaryMotion, ...primary.slice(0, 1), ...motion.filter(t => position.test(tokenKey(t)))]
    : [...input.motion, ...input.outfit.filter(tag => !accessoryKeys.has(tokenKey(tag)))]),
    ...(input.requiredOutfit ?? []),
  ].map(tokenKey));
  const removed = new Set<string>();
  const compact = (tag: string) => forward && body.includes(tag) ? compactBody(tag) : tag;
  let total = words(tags.map(compact));
  for (const tag of optional) {
    if (total <= target) break;
    if (removed.has(tag) || required.has(tokenKey(tag)) || /(?:source|target|mutual)#|\b(?:old man|mature male|faceless[ _]male)\b/i.test(tag)) continue;
    removed.add(tag);
    budgetTrimmed.push(tag);
    total -= wordCount(compact(tag));
  }
  seen.clear();
  tags = unique(tags.filter(tag => !removed.has(tag)).map(compact));
  const captionWordsAfter = words(tags);
  return {
    tags,
    finalClothingTags: [...outfit, ...state].filter(tag => !removed.has(tag)),
    captionWordsBefore, captionWordsAfter, motionFirstWord: firstMotion(tags),
    budgetTrimmed, budgetOverflow: captionWordsAfter > target,
  };
}
