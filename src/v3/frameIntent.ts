import {
  BACK_VIEW_TAG_RE, hasDepthSeparation, INDEPENDENT_PAIR_RE, PAIR_CLOSE_FRAMING_RE, PAIR_CONTACT_RE,
  PAIR_TIGHT_GEOMETRY_RE, parseHorizontalSlot, REMOTE_COMPOSITION_RE,
} from '@/autoTag/frameGeometry';
import { contactKey, isRemoteObserverFraming } from '@/autoTag/protocol';
import { lookupSegmentedSentence } from './segmenter';
import { tokenKey } from '@/autoTag/visibilityMask';
import type { ConditionSlot, V3SegmentedStory } from './types';

export { shouldHideEyesInBackView } from '@/autoTag/frameGeometry';

export function selectedSentence(pos: string, segmented?: V3SegmentedStory): string | undefined {
  return lookupSegmentedSentence(pos, segmented);
}

const CLOSE = /^(?:(?:extreme |medium )?close[ -]?up|portrait)$/;
const MID = /^(?:cowboy shot|(?:wide )?medium shot)$/;
export const isFramingTag = (key: string) => CLOSE.test(key) || MID.test(key) || /^(?:upper body|lower body|full body|wide shot|long shot)$/.test(key);
const WALK = /\bwalk(?:ing|s|ed)?\b/;
const WALK_RELATION = /\b(?:hold(?:ing)? hands|hands held|side[- ]by[- ]side|walking together|(?:walking )?beside (?:her|him|boy|girl|another|each other|(?:the )?(?:other )?(?:girl|boy|woman|man|companion|partner)))\b/;
const EXCLUDE_TRAVEL = /\b(?:opposite directions?|different directions?|walking apart|walking in reverse|going separate ways|背道而驰|反向走|parting ways|facing each other|face[- ]to[- ]face|saying goodbye|waving goodbye|farewell|chasing|running after|following|tailing|trailing behind|sneaking behind)\b|面对面|道别|告别|追赶|追逐|尾随|跟踪|隔窗|门缝|监控/;
const OBSTRUCTED_REMOTE_TRAVEL = /\b(?:(?:through|behind|across) (?:(?:a|an|the) )?(?:closed |open |cracked )?(?:glass|pane of glass|window|door gap|door crack|crack in (?:a|the) door)|door (?:crack|gap)|cracked door|window between|security camera|surveillance|cctv|hidden camera|spy cam|binoculars|telescope)\b/i;
const ISOLATED_BACKGROUND = /^(?:background|in (?:the )?background|background figure)$/;
const VIEW = /^(?:from behind|from side|front view|three-quarter view)$/;
const PROSE_CONTACT = /牵(?:着|住|起)?手|手牵手|搀扶|相拥|拥抱|挽(?:着|住).{0,5}(?:手|胳膊)|扶(?:着|住).{0,6}(?:她|他|对方)|帮.{0,7}(?:脱衣|脱掉外套)/;

interface IntentActor {
  id: string;
  canonical: string;
  tags: readonly string[];
  nl?: string;
  partial?: boolean;
  gender?: string;
}

type BodyRegion = 'chest' | 'waist' | 'feet';
export interface VisualRequirement {
  region: BodyRegion;
  evidence: 'sentence' | 'shot-action' | 'contact' | 'weak';
  slots: readonly ConditionSlot[];
  actorId?: string;
  explicitWaist?: boolean;
}

const CHEST_ACTION = /\b(?:unbuttoned collar|downblouse|visible bra|(?:open(?:ing|s|ed)?|unbutton(?:ing|s|ed)?|loos(?:en|ening|ens|ened)|grabb?(?:ing|ed|s)?|adjust(?:ing|s|ed)?|pull(?:ing|s|ed)?|tug(?:ging|ged|s)?) (?:[\w'’-]+ ){0,3}(?:collar|neckline|blouse|lapel|inner layer|bra)|(?:one |both )?hands? (?:on|against|over) (?:[\w'’-]+ ){0,3}(?:chest|breasts?|collar|lapel)|breast grab|cleavage)\b|(?:解开|松开|揪住|抓住|攥住|扯开|拉开|解了).{0,8}(?:衣领|领口|胸前|翻领|衬衫|内衣|胸罩)|(?:露出|看到).{0,8}(?:乳球|乳沟|酥胸|内衣|胸罩)|手.{0,5}(?:抵|按|贴|放).{0,7}胸前/i;
const WAIST_SUPPORT = /\b(?:hand (?:resting )?on|arms? (?:wrapped )?around) (?:[\w'’-]+ ){0,3}waist\b|(?:扶|搂|揽|抱).{0,8}腰/gi;
const EXPLICIT_WAIST = /\b(?:(?:grabb?(?:ing|ed|s)?|lift(?:ing|ed|s)?|pull(?:ing|ed|s)?|tugg?(?:ing|ed|s)?|adjust(?:ing|ed|s)?|smooth(?:ing|ed|s)?|straighten(?:ing|ed|s)?) (?:[\w'’-]+ ){0,3}(?:skirt|hemline|hem of (?:her |his |the )?skirt)|ass grab|skirt hem|skirt lift(?:ed|ing)?|lifted skirt|panties aside|spread legs|(?:pants|shorts|trousers) down|bottomless|(?:nude|naked) below (?:the )?waist|crotch focus|pussy(?: focus)?|sex from behind|doggystyle|cowgirl(?: position)?|vaginal|penetration|cunnilingus|squirting|cum drip(?:ping)?|after sex)\b|(?:提|掀|拉|拽|抚|理|扯).{0,8}(?:裙摆|内裤)|裙摆.{0,7}(?:提起|掀起|拽住)|(?:私处|花穴|下身|下体).{0,10}(?:流出|喷出|涌出|张开|闭合|湿透|拔出|抽出|摩擦)|(?:拔出|抽出).{0,8}(?:震动棒|自慰棒|按摩棒|肉棒)/i;
const STATIC_LOWER_STATE = /^(?:bottomless|lower body nude|nude lower body|bare lower body|(?:nude|naked) below (?:the )?waist|(?:pants|trousers|shorts) down)$/;
const WAIST_CONTACT = /\b(?:(?:hands? (?:on|around)|(?:grab|grasp|touch|hold|wrapp?|squeez)(?:s|es|ed|ing)?) (?:[\w'’-]+ ){0,3}(?:waist|hips?|thighs?|buttocks?|ass))\b|(?:扶|搂|揽|抱|揉|捏|抓|按|摸|托).{0,8}(?:腰|臀|屁股|大腿)/i;
export const isOverheadFraming = (value: string) => /\b(?:from (?:directly |high )?above|high[- ]angle|overhead|top[- ]down|bird['’]s[- ]eye view)\b/i.test(value);
const FEET_ACTION = /\b(?:(?:un)?tying(?: up)?|(?:un)?tie(?:s|d)?|lacing(?: up)?|lace(?:s|d)?(?: up)?|taking off|removing|putting on|(?:check|inspect|examin|bandag|wrap|grasp|grab|touch|wash|massag)(?:s|e|d|ed|ing|ped|ping|bed|bing)?) (?:[\w'’-]+ ){0,4}(?:shoe[- ]?laces?|laces|shoes?|boots?|feet|foot|toes?|ankles?|socks?|stockings?)\b|(?:系|繫|绑|綁|解|松).{0,6}(?:鞋带|鞋帶)|(?:检查|查看|端详|包扎|扶|按|握|抓|揉|触碰).{0,8}(?:足踝|脚踝|脚腕|脚背|脚掌|脚趾|脚底)/i;
const FOOT_CLOSE_ACTION = /\b(?:footjob|foot licking|lick(?:ing|s|ed)? (?:[\w'’-]+ ){0,3}(?:feet|foot|toes?|soles?))\b|舔.{0,6}(?:小脚|脚趾|脚心|脚底|玉足)|足交/i;
const BENDING = /\b(?:bends? forward|bending forward|bent forward|bends? down|bending down|bent down)\b|弯(?:下)?腰|俯下身|俯身|屈身前倾/;
const COLLAR_OPEN = /\b(?:unbuttoned (?:her |his |the )?collar|collar (?:is |was )?unbuttoned)\b|(?:解开|解了|松开).{0,6}(?:衣领|领口|扣子|纽扣)|(?:衣领|领口).{0,6}(?:解开|敞开)/;
const DOWNBLOUSE_CUE = /(?:弯(?:下)?腰|俯身|俯下身).{0,24}(?:乳球|乳沟|胸口|酥胸|白嫩)|(?:乳球|乳沟).{0,12}(?:看的一清二楚|看到了|映入眼帘)/;
const VISIBLE_BRA_CUE = /(?:解开|松开|敞开|拉开).{0,14}(?:衬衫|衣领|扣子).{0,14}(?:内衣|胸罩|文胸|乳沟)|露出.{0,8}(?:内衣|胸罩|文胸)/;
const SQUIRT_SPREAD_CUE = /(?:私处|花穴|下体).{0,12}(?:喷出|喷涌|激流)|(?:拔出|抽出).{0,8}(?:震动棒|自慰棒).{0,16}(?:喷出|喷涌|激流)/;
const PARTIAL_UNDERWATER_LOWER = /\b(?:handjob|penis|pussy|pov crotch|sex|vaginal|reaching underwater|touching underwater|groping)\b|水下.{0,6}(?:手交|撸动|套弄|握住|摸|爱抚|进入|交合)/i;

// Quoted speech, comparisons and negated or hypothetical predicates cannot supply visual evidence.
function observableText(text: string): string {
  return text.replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"|(?<!\w)'[^']*'(?!\w)/g, '')
    .split(/[。！？.!?；;，,]+/u)
    .filter(clause => !/["“”「」『』]|\b(?:not|never|no|without|imagined?|pretend\w*|remembers?|if|wish\w*|would|could|might|will|as if|as though|like|said|says|asked|asks|told|mentioned|promised|wanted|plans? to|about to|going to|didn['’]t|isn['’]t|wasn['’]t|doesn['’]t)\b|仿佛|好像|像是|似乎|没有|并未|不会|没能|不曾|没|未曾|想起|想象|打算|只想|如果|将要|准备|说道|说着|说[:：]|问道|问[:：]/i.test(clause))
    .join(', ');
}

function requirementFor(text: string, evidence: VisualRequirement['evidence'], actorId?: string, romantic = false): VisualRequirement[] {
  const requirements: VisualRequirement[] = [];
  if (CHEST_ACTION.test(text)) requirements.push({ region: 'chest', slots: ['top'], evidence, actorId });
  const explicitWaist = EXPLICIT_WAIST.test(text);
  const withoutSupport = text.replace(WAIST_SUPPORT, '').replace(
    /\bhands (?:resting )?on (?:[\w'’-]+ ){0,3}waist\b/gi, match => romantic ? '' : match,
  );
  if (explicitWaist || WAIST_CONTACT.test(withoutSupport)) {
    requirements.push({ region: 'waist', slots: ['bottom', 'dress'], evidence, actorId, ...(explicitWaist && { explicitWaist }) });
  }
  if (FEET_ACTION.test(text)) requirements.push({ region: 'feet', slots: ['footwear', 'legwear'], evidence, actorId });
  else if (FOOT_CLOSE_ACTION.test(text)) requirements.push({ region: 'waist', slots: ['footwear', 'legwear'], evidence, actorId });
  return requirements;
}

function sentenceSubject(text: string, actors: readonly IntentActor[]) {
  const matched = actors.filter(actor => actor.canonical && text.includes(actor.canonical));
  return (actors.length === 1 ? actors[0] : matched.length === 1 ? matched[0] : undefined)?.id;
}

export function collectVisualRequirements(
  sentence: string | undefined, action: string, actors: readonly IntentActor[], scene: readonly string[] = [],
): VisualRequirement[] {
  const full = actors.filter(actor => !actor.partial);
  const romantic = [observableText(sentence ?? ''), observableText(action), ...scene, ...actors.flatMap(actor => actor.tags)]
    .some(tag => /\b(?:kiss(?:es|ed|ing)?|hugs?|hugging|embrac(?:e|ed|ing))\b|亲吻|接吻|拥抱/i.test(tokenKey(tag)));
  const prose = (value: string, evidence: VisualRequirement['evidence']) => {
    const clean = observableText(value);
    const ambiguousTarget = full.length > 1 && /\b(?:another|partner|her|his|their)\b|对方|另一|她的|他的/.test(clean);
    return requirementFor(clean, evidence, ambiguousTarget ? undefined : sentenceSubject(clean, full), romantic);
  };
  const sceneReqs = scene.flatMap<VisualRequirement>(tag => {
    const key = tokenKey(tag);
    if (/^(?:unbuttoned collar|open collar|barefoot)$/.test(key) || STATIC_LOWER_STATE.test(key)) return [];
    return requirementFor(key, 'contact', full.length === 1 ? full[0].id : undefined, romantic);
  });
  const hasPartialUnderwater = scene.some(tag => tokenKey(tag) === 'partially underwater shot');
  const underwaterSignals = [
    observableText(sentence ?? ''), observableText(action),
    ...scene.map(tokenKey), ...actors.flatMap(actor => actor.tags.map(tokenKey)),
  ].join(', ');
  const underwaterWaistReq: VisualRequirement[] = hasPartialUnderwater && PARTIAL_UNDERWATER_LOWER.test(underwaterSignals)
    ? [{ region: 'waist', slots: ['bottom', 'dress'], evidence: 'contact', explicitWaist: true }]
    : [];
  return [
    ...prose(sentence ?? '', 'sentence'), ...prose(action, 'shot-action'),
    ...sceneReqs, ...underwaterWaistReq,
    ...actors.flatMap(actor => actor.tags.flatMap<VisualRequirement>(tag => {
      const key = tokenKey(tag);
      if (!actor.partial && /^(?:skirt held down|pressing skirt down|pressing down own skirt)$/.test(key)) {
        return [{ region: 'waist', slots: ['bottom', 'dress'], evidence: 'contact', explicitWaist: true, actorId: actor.id }];
      }
      if (/^target#/.test(key)) return [];
      if (/^(?:unbuttoned collar|open collar|lifted skirt|skirt lifted|barefoot)$/.test(key) || STATIC_LOWER_STATE.test(key)) {
        if (actor.partial) return [];
        const region: BodyRegion = key === 'barefoot' ? 'feet' : key.includes('collar') ? 'chest' : 'waist';
        return [{ region, slots: [], evidence: 'weak', actorId: actor.id }];
      }
      const partner = /\b(?:another['’]s|partner['’]s|her|his|their)\b|^source#(?:breast grab|ass grab)$/.test(key);
      if (actor.partial && !partner) return [];
      const owner = actor.partial
        ? (full.length === 1 ? full[0].id : undefined)
        : (partner && full.length === 2 ? full.find(other => other.id !== actor.id)?.id : partner ? undefined : actor.id);
      return requirementFor(observableText(key), 'contact', owner, romantic);
    })),
  ];
}

export function reconcileFraming(
  requested: string, requirements: readonly VisualRequirement[], context: { pov: boolean; footFocus: boolean; fromAbove?: boolean },
) {
  const close = CLOSE.test(requested);
  const upper = requested === 'upper body';
  const overheadPov = upper && context.pov && context.fromAbove;
  const strong = requirements.filter(requirement => requirement.evidence !== 'weak'
    && (!overheadPov || requirement.region !== 'waist' || (requirement.evidence === 'sentence' && requirement.explicitWaist)));
  const needs = (region: BodyRegion) => strong.some(requirement => requirement.region === region);
  let framing = requested;
  let footFocus = context.footFocus;
  if (needs('feet')) {
    if (context.pov) {
      if (close || upper || !requested || requested === 'full body' || (MID.test(requested) && !footFocus)) framing = 'medium shot';
      footFocus = true;
    } else if (close || upper || !requested || (MID.test(requested) && !footFocus)) framing = 'full body';
  } else if (needs('waist') && (close || upper)) {
    framing = 'cowboy shot';
  } else if (needs('chest') && close) {
    framing = 'upper body';
  }
  return { framing, footFocus, requiredSlots: strong };
}

export function completeVisibleStates(sentence: string | undefined, actors: readonly IntentActor[], scene: readonly string[] = []) {
  const clean = observableText(sentence ?? '');
  const full = actors.filter(actor => !actor.partial);
  const subject = sentenceSubject(clean, full);
  const sceneKeys = scene.map(tokenKey).join(', ');
  return actors.map(actor => {
    const keys = actor.tags.map(tokenKey).join(', ');
    const states: string[] = [];
    if (subject === actor.id) {
      if (BENDING.test(clean) && !BENDING.test(keys) && !/\b(?:bent over|leaning (?:down|forward))\b/.test(keys)) {
        states.push('bending forward');
      }
      if (COLLAR_OPEN.test(clean) && !COLLAR_OPEN.test(keys) && !/\bopen collar\b/.test(keys)) {
        states.push('unbuttoned collar');
      }
      if (DOWNBLOUSE_CUE.test(clean) && !/\b(?:downblouse|cleavage)\b/.test(keys)) {
        states.push('downblouse', 'cleavage');
      } else if (VISIBLE_BRA_CUE.test(clean) && !/\b(?:visible bra|cleavage)\b/.test(keys)) {
        states.push('visible bra', 'cleavage');
      }
      if (SQUIRT_SPREAD_CUE.test(clean) && !/\b(?:spread legs|squirting)\b/.test(keys)) {
        if (!/\bspread legs\b/.test(keys)) states.push('spread legs');
        if (!/\bsquirting\b/.test(keys) && /\bsquirting\b/.test(sceneKeys)) states.push('squirting');
      }
    }
    return { ...actor, tags: [...actor.tags, ...states] };
  });
}

function sentenceDirection(text: string) {
  if (/\b(?:from behind|rear view|back view|backs? (?:turned |facing )?(?:to|toward) the (?:viewer|camera))\b|(?:两人|她们|他们|双双|并肩).{0,12}(?:背对|背朝)|从(?:两人|她们|他们)?背后(?:看|拍)|(?:镜头|画面).{0,6}背影/i.test(text)) return 'from behind';
  if (/\b(?:front view|facing the (?:camera|viewer)|from the front)\b|(?:正面|迎面)(?:拍|看|走来)/i.test(text)) return 'front view';
  if (/\b(?:from the side|from side|side view|in profile)\b|从侧面(?:看|拍)/i.test(text)) return 'from side';
  if (/\bthree-quarter view\b/i.test(text)) return 'three-quarter view';
  return undefined;
}

const orientationTag = (key: string) => BACK_VIEW_TAG_RE.test(key) ? 'from behind'
  : /^(?:side view|from side|profile)$/.test(key) ? 'from side'
    : /^(?:front view|from front|facing viewer)$/.test(key) ? 'front view' : VIEW.test(key) ? key : undefined;

export function analyzeSharedTravel(
  scene: readonly string[], actors: readonly IntentActor[], sentence: string | undefined, pov: boolean, action = '',
) {
  const own = actors.map(actor => actor.tags.map(tokenKey));
  const base = scene.map(tokenKey);
  const keys = [...base, ...own.flat()];
  const clean = observableText(sentence ?? '');
  const combined = [...keys, tokenKey(clean), tokenKey(observableText(action)), ...actors.map(actor => tokenKey(actor.nl ?? ''))].join(', ');
  const proseWalk = /\b(?:walk(?:s|ed|ing)? (?:together|side[- ]by[- ]side|beside (?:each other|her|him))|side[- ]by[- ]side (?:as they )?walk\w*)\b|并肩(?:走|步行|前行|同行|而行|散步)|并排(?:走|步行|前行|散步)/i.test(clean);
  const relation = /牵手|手牵手/.test(combined) || proseWalk || WALK_RELATION.test(combined);
  const linked = /\b(?:holding hands|hands held|side[- ]by[- ]side)\b|牵手|手牵手|并肩/.test(combined);
  const shared = (linked && base.some(key => WALK.test(key))) || proseWalk || /\bwalking together\b/.test(combined)
    || (base.some(key => WALK.test(key)) && own.some(tags => tags.some(key => WALK.test(key))))
    || own.every(tags => tags.some(key => WALK.test(key)));
  if (pov || actors.length < 2 || actors.some(actor => actor.partial) || !relation || !shared || EXCLUDE_TRAVEL.test(combined)
    || OBSTRUCTED_REMOTE_TRAVEL.test(combined)) {
    return { scene: [...scene], actors: actors.map(actor => ({ ...actor, tags: [...actor.tags] })), repaired: [] as string[] };
  }

  const explicit = sentenceDirection(clean);
  const baseDirections = new Set(base.map(orientationTag).filter(Boolean));
  const actorDirections = new Set(own.flatMap(tags => tags.map(orientationTag)).filter(Boolean));
  const direction = explicit ?? (baseDirections.size === 1 ? [...baseDirections][0] : undefined)
    ?? (!baseDirections.size && actorDirections.size === 1 && own.every(tags => tags.some(orientationTag)) ? [...actorDirections][0] : undefined);
  const opposed = own.every(tags => tags.some(orientationTag)) && actorDirections.size > 1;
  const align = direction === 'three-quarter view' && actors.length === 2 && (linked || opposed);
  const loneBack = !direction && own.filter(tags => tags.some(k => BACK_VIEW_TAG_RE.test(k))).length === 1;
  const repaired: string[] = [];
  const layered = hasDepthSeparation(keys, actors.map(actor => actor.nl).join(', '))
    || /\b(?:foreground (?:figure|person|subject)|in the foreground|depth layers?|far behind|in the distance)\b/.test(combined)
    || keys.some(key => /^(?:distant view|wide shot|long shot)$/.test(key));
  const result = actors.map((actor, index) => {
    let tags = actor.tags.map((tag, tagIndex) => {
      const key = own[index][tagIndex];
      const marker = orientationTag(key);
      if (!layered && ISOLATED_BACKGROUND.test(key)) return '';
      const conflict = marker && ((direction && direction !== marker) || (loneBack && marker === 'from behind'));
      if (conflict || (align && /^three-quarter (?:rear |side )?view$/.test(key))) {
        return /^walking away\b/.test(key) ? tag.replace(/walking[ _]away[^:]+|walking[ _]away/i, 'walking') : '';
      }
      return tag;
    }).filter(Boolean);
    if (align && !tags.some(tag => tokenKey(tag) === 'three-quarter front view')) tags.push('three-quarter front view');
    if (direction === 'from behind' && !tags.some(tag => BACK_VIEW_TAG_RE.test(tokenKey(tag)))) tags = [...tags, direction];
    if (tags.length !== actor.tags.length || tags.some((tag, i) => tag !== actor.tags[i])) repaired.push(actor.id);
    return { ...actor, tags };
  });
  const sceneResult = explicit ? scene.filter(tag => {
    const known = orientationTag(tokenKey(tag));
    return !known || known === explicit;
  }) : [...scene];
  if (explicit && !sceneResult.some(tag => orientationTag(tokenKey(tag)) === explicit)) sceneResult.push(explicit);
  return { scene: sceneResult, actors: result, repaired };
}

function slotFromBaseNl(actor: IntentActor, actors: readonly IntentActor[], baseNl: string) {
  const sidePhrase = String.raw`(?:on|at|to) (?:the )?(left|right)(?: side)?`;
  const names = [actor.canonical, actor.id].filter(Boolean).map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (actor.gender && actors.filter(other => other.gender === actor.gender).length === 1) {
    if (actor.gender === 'girl') names.push('(?:the )?(?:girl|woman)');
    if (actor.gender === 'boy') names.push('(?:the )?(?:boy|man)');
  }
  if (!names.length || !baseNl) return { slot: null, conflict: false };
  const subject = '(?<![\\p{L}\\p{N}])(?:' + names.join('|') + ')(?![\\p{L}\\p{N}])';
  const afterSubject = new RegExp(subject + String.raw` (?:is |stands? |sits? |waits? |(?:is )?sitting |(?:is )?standing |(?:is )?seated )?` + sidePhrase, 'giu');
  const beforeSubject = new RegExp(String.raw`(?:^|[.!?;]\s*)` + sidePhrase + String.raw`[,]? (?:(?:is|sits?|stands?|waits?) )?` + subject, 'giu');
  const cues = [...baseNl.matchAll(afterSubject), ...baseNl.matchAll(beforeSubject)].map(match => 'on ' + match[1]);
  return parseHorizontalSlot(cues);
}

const hasActorLayer = (keys: readonly string[]) => keys.some(key =>
  /^(?:in (?:the )?|left |right |center )?(?:foreground|midground|background)(?: left| right| center| figure| subject| person)?$/.test(key));

function positionPair(
  scene: readonly string[], actors: readonly IntentActor[], pov: boolean, sentence?: string, action = '', baseNl = '', observed = false,
) {
  const unchanged = actors.map(actor => ({ ...actor, tags: [...actor.tags] }));
  const existingSlots = actors.map(actor => parseHorizontalSlot(actor.tags));
  const slots = actors.map((actor, index) => {
    const tagged = existingSlots[index];
    const described = slotFromBaseNl(actor, actors, baseNl);
    return tagged.conflict || described.conflict || (tagged.slot !== null && described.slot !== null && tagged.slot !== described.slot)
      ? { slot: null, conflict: true } : tagged.slot === null ? described : tagged;
  });
  const keys = [...scene, ...actors.flatMap(actor => actor.tags)].map(tokenKey);
  const prose = tokenKey(observableText(sentence ?? '') + ', ' + observableText(action));
  const descriptions = [baseNl, ...actors.map(actor => actor.nl ?? ''), prose].join(', ');
  const combined = [...keys, tokenKey(descriptions)].join(', ');
  const parallel = INDEPENDENT_PAIR_RE.test(combined)
    || /并肩(?:站|坐|走|同行|前行|而行)|并排(?:站|坐|走)/.test(prose);
  const side = slots.some(({ slot }) => slot === -1 || slot === 1);
  const independentPosture = (tags: readonly string[]) =>
    tags.some(tag => /^(?:standing|walking|seated|sitting|crouching|squatting|kneeling|arms crossed|gesturing|talking|speaking|leaning|coughing|reading|writing|holding .+)\b/.test(tokenKey(tag)));
  const bothPosture = actors.every(actor => independentPosture(actor.tags));
  const distinctStanding = side && bothPosture;
  const openTwoPersonFrame = bothPosture && !keys.includes('lower body')
    && (keys.some(key => /^(?:upper body|(?:wide )?medium shot|cowboy shot|full body|wide shot|long shot|2girls|2boys)$/.test(key)) || side);
  if (pov || actors.length !== 2 || actors.some(actor => actor.partial) || (!parallel && !distinctStanding && !openTwoPersonFrame)
    || slots.some(result => result.conflict || result.slot === 0)
    || (slots[0].slot !== null && slots[0].slot === slots[1].slot)
    || hasDepthSeparation(keys, descriptions) || (observed && hasActorLayer(keys))
    || (!observed && (REMOTE_COMPOSITION_RE.test(combined) || isRemoteObserverFraming(combined)))
    || (observed && (!bothPosture || /\b(?:walking|running|chasing|following)\b/.test(combined)))
    || /(?:source|target|mutual)#/.test(combined)
    || PAIR_CLOSE_FRAMING_RE.test(combined) || PAIR_CONTACT_RE.test(combined) || PROSE_CONTACT.test(prose)
    || PAIR_TIGHT_GEOMETRY_RE.test(combined)) {
    return { actors: unchanged, assigned: [] as string[] };
  }
  const assigned: string[] = [];
  const result = unchanged.map((actor, index) => {
    if (existingSlots[index].slot !== null) return actor;
    const ownSlot = slots[index].slot;
    const counterpart = slots[1 - index].slot;
    const left = ownSlot === -1 || (ownSlot === null && (counterpart === 1 || (counterpart === null && index === 0)));
    const tag = left ? 'on left' : 'on right';
    assigned.push(actor.id);
    return { ...actor, tags: [...actor.tags, tag] };
  });
  return { actors: result, assigned };
}

export function assignPairPositions(
  scene: readonly string[], actors: readonly IntentActor[], pov: boolean, sentence?: string, action = '', baseNl = '',
) {
  return positionPair(scene, actors, pov, sentence, action, baseNl);
}

export function assignObservedPairTextPositions(
  scene: readonly string[], actors: readonly IntentActor[], pov: boolean, confirmed = false, baseNl = '',
) {
  const fixed = scene.some(tag => /^(?:security camera(?: view)?|surveillance footage|cctv footage)$/.test(tokenKey(tag)));
  return positionPair(scene, actors, pov || !(confirmed || fixed), undefined, '', baseNl, true);
}

const permutations = [[-1, 0, 1], [-1, 1, 0], [0, -1, 1], [0, 1, -1], [1, -1, 0], [1, 0, -1]];

export function assignTrioPositions(
  scene: readonly string[], actors: readonly IntentActor[], pov: boolean, baseNl = '',
) {
  const unchanged = { actors: actors.map(a => ({ ...a, tags: [...a.tags] })), assigned: [] as string[] };
  const keys = [...scene, ...actors.flatMap(a => a.tags)].map(tokenKey);
  const prose = [baseNl, ...actors.map(a => a.nl)].join(', ');
  const text = [...keys, prose].join(', ');
  if (pov || actors.length !== 3 || actors.some(a => a.partial) || hasDepthSeparation(keys, prose) || hasActorLayer(keys)
    || !keys.some(k => /^(?:upper body|(?:wide )?medium shot|cowboy shot|full body|wide shot|long shot)$/.test(k))
    || PAIR_CLOSE_FRAMING_RE.test(text) || PAIR_TIGHT_GEOMETRY_RE.test(text)
    || /\b(?:overlap\w*|piggyback|grappling|on lap|lower body only)\b/i.test(text)) return unchanged;
  const slots = actors.map(a => {
    const own = parseHorizontalSlot(a.tags);
    const described = slotFromBaseNl(a, actors, baseNl);
    return { slot: own.slot ?? described.slot, conflict: own.conflict || described.conflict
      || (own.slot !== null && described.slot !== null && own.slot !== described.slot) };
  });
  if (slots.some(s => s.conflict)) return unchanged;
  const edge = actors.flatMap((actor, i) => actor.tags.flatMap(tag => {
    const match = tokenKey(tag).match(/^(source|target|mutual)#(.+)$/);
    if (!match) return [];
    const key = contactKey(match[1] === 'mutual' ? 'source#' + match[2] : tag);
    return [{ i, role: match[1], key: key?.split('#')[1] }];
  }));
  // 校验所有交互边是否严格落在同一对不同角色 {a, b} 上（允许该对角色同时持有 1~2 条合法对称/主被动边，如 hug + kiss）
  const edgePairs = new Map<string, typeof edge>();
  for (const e of edge) {
    if (!e.key) return unchanged;
    const list = edgePairs.get(e.key) ?? [];
    list.push(e);
    edgePairs.set(e.key, list);
  }
  const actorPairSet = new Set<number>();
  for (const list of edgePairs.values()) {
    if (list.length !== 2 || list[0].i === list[1].i
      || !['mutual,mutual', 'source,target'].includes(list.map(e => e.role).sort().join(','))) return unchanged;
    actorPairSet.add(list[0].i);
    actorPairSet.add(list[1].i);
  }
  if (actorPairSet.size > 2) return unchanged;
  const linkedPair = actorPairSet.size === 2 ? [...actorPairSet].sort((a, b) => a - b) : null;
  const separatedPair = !!linkedPair && Math.abs(linkedPair[0] - linkedPair[1]) === 2;
  const closeAffection = /\b(?:hug|hugging|embracing|kiss\w*|breast sucking|breast grab)\b/i.test(text);
  // 只有当亲密/吻抱互动的双方在原始数组里被第 3 个旁观者隔开（0 和 2）时才补位把互动双方拉邻、旁观者置边；
  // 若互动双方原本已相邻（如 0 和 1 拥抱），或无合法互动边，则维持原状不强行拆开拥抱。
  if (closeAffection && !separatedPair) return unchanged;
  if (!linkedPair && PAIR_CONTACT_RE.test(text)) return unchanged;
  // Prefer snapshot order. Only relax it for explicit positions or already centered groups.
  const centered = /\b(?:holding|grabbing|supporting|restraining|dragging|lifting|kiss\w*|hug|hugging|embracing|breast sucking|breast grab)\b/i.test(keys.join(', '));
  const displacement = (p: number[]) => p.reduce((cost, slot, i) => cost + Math.abs(slot - (i - 1)), 0);
  const order = permutations.filter(p => slots.every(({ slot }, i) => slot === null || slot === p[i])
    && (!linkedPair || Math.abs(p[linkedPair[0]] - p[linkedPair[1]]) === 1))
    .sort((a, b) => displacement(a) - displacement(b))[0];
  const explicitOrder = actors.some((actor, i) => {
    const { slot } = parseHorizontalSlot(actor.tags);
    return slot !== null && slot !== i - 1;
  });
  if (!order || (order !== permutations[0] && !centered && !explicitOrder)) return unchanged;
  const assigned: string[] = [];
  const result = unchanged.actors.map((actor, i) => {
    if (parseHorizontalSlot(actor.tags).slot !== null) return actor;
    assigned.push(actor.id);
    return { ...actor, tags: [...actor.tags, ['on left', 'in center', 'on right'][order[i] + 1]] };
  });
  return { actors: result, assigned };
}

export function analyzeFrameIntent(
  scene: readonly string[], actors: readonly IntentActor[], requested: string, action: string,
  sentence: string | undefined, pov: boolean, footFocus: boolean, baseNl = '',
) {
  const completed = completeVisibleStates(sentence, actors, scene);
  const requirements = collectVisualRequirements(sentence, action, completed, scene);
  const fromAbove = [baseNl, ...scene].some(tag => isOverheadFraming(tokenKey(tag)));
  const framing = reconcileFraming(requested, requirements, { pov, footFocus, fromAbove });
  const context = [sentence, action, baseNl, ...scene, ...actors.flatMap(a => [...a.tags, a.nl])].join(', ');
  const speaking = /举手|举起(?:一只|左|右)?手.{0,8}(?:回答|发言|提问)/.test(context)
    || (/\brais(?:e[sd]?|ing) (?:(?:a|her|his|one|left|right) ){0,2}hand\b/i.test(context)
      && /课堂|教室|提问|回答|发言|\b(?:class(?:room)?|teacher|questions?|ask(?:ing)?|answer(?:ing)?)\b/i.test(context));
  if (speaking && /^(?:close[- ]up|upper body)$/.test(framing.framing)
    && !/敬礼|遮眼|挥手|捂嘴|双手|抓住.{0,6}手|\b(?:salute|saluting|shielding (?:her |his )?eyes|waving|covering (?:her |his )?mouth|both arms up|grabbing .{0,20}hand)\b/i.test(context)) {
    framing.framing = 'medium shot';
  }
  const travel = analyzeSharedTravel(scene, completed, sentence, pov, action);
  const subjects = travel.actors.filter(actor => !actor.partial);
  const partialPov = pov && travel.actors.length === 3 && subjects.length === 2;
  const positions = partialPov
    ? positionPair(travel.scene.filter(t => !/^pov\b|^first[- ]person/.test(tokenKey(t))), subjects, false, sentence, action, baseNl, true)
    : assignPairPositions(travel.scene, travel.actors, pov, sentence, action, baseNl);
  if (partialPov) {
    positions.actors = travel.actors.map(actor => positions.actors.find(a => a.id === actor.id) ?? actor);
  }
  return { ...framing, scene: travel.scene, actors: positions.actors, repaired: travel.repaired, assigned: positions.assigned };
}
