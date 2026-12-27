import { witnessesEnabled, factsEnabled, shotsEnabled, nextEnabled } from './visibilityMask';
import type { TargetSegment } from './clean';
import type { ImageInsertion, StoryEvent } from './protocol';
import { outfitText, removalOnly, type WardrobeState } from './wardrobeLayers';

const alternate = /回忆(?:中|里|起|画面|片段|往事|当年|开始|[：:，。])|陷入回忆|记忆[中里]|闪回|梦(?:境|里|中|见|到)|做了个梦|幻想[中里]|想象[中里]|想象着|脑海中浮现|(?:照片|相片|旧照|合照|相册|照片上|相片上|相框|手机屏幕|录像)[中里上内的]|旧照|翻看.{0,6}(?:照片|相册)|\b(?:flashback|dream(?:ing| sequence)?|memory scene|daydream|imagined scene|in (?:the |a )?(?:photo|photograph|memory)|old photo(?:graph)?|photo inset|photo within a photo|picture in picture)\b/i;
const resume = /回到(?:了)?(?:现实|眼前|现在|当下)|现实[中里]|(?:梦|惊|猛然|忽然|终于)醒|醒来|从梦中醒|(?:回忆|梦境|闪回|幻想)结束|\b(?:back to (?:reality|the present)|woke up|wakes up|present day|end of flashback)\b/i;
const crossDay = /(?<!首|每|上|这|第)次(?:日(?!本)|晨)|翌[日晨]|隔[天日]|第二天|第[三四五六七八九十\d]+天|[一二两三四五六七八九十几数多\d]+(?:个多?|多)?(?:天|日|周|星期|个月|年)(?:(?:之|以)?后|过去了)|一夜过去|过了(?:一夜|几天|[一二两三四五六七八九十几数多\d]+天)|日上三竿|住了一晚|\b(?:next (?:day|morning)|following (?:day|morning)|(?:days?|weeks?|months?|years?) later|overnight)\b/i;
const sameOutfit = /(?:仍(?:然|旧)?|还|依旧|一直)穿|(?:没|未|不曾|没有)换(?:过)?(?:衣|装)|还是(?:昨晚|昨天|原来)那|still wearing|same (?:clothes|outfit)|without changing/i;
const socialVenue = /茶室|茶会|茶沙龙|大厅|会客厅|餐厅|宴会厅|宴会/;
const publicScene = new RegExp(
  '(?:到了?|走进|进入|来到|抵达|踏进|站在|身处|赶往|走上|前往|回到|步入|出席|参加|走入).{0,8}(?:公司|办公室|学校|校园|教室|会场|大街|街上|街道|商场|车站|机场|' + socialVenue.source + ')' +
  '|(?:^|，|在|【)(?:' + socialVenue.source + ')(?:里|内|中|上|开始|举行|，|】|$)' +
  '|出门(?:上班|上学|见客)|(?:arrived at|entered|walked into) (?:the )?(?:office|school|classroom|street|tea room|tea party|lobby|hall|restaurant|banquet hall)', 'i');
const incompatible = /\b(?:sleepwear|nightgown|p[ay]jamas|pyjamas|pajama|bathrobe|robe|swimsuit|bikini|wet|soaked|drenched|nude|naked|barefoot|undressed)\b/i;
const change = /(?:换(?:了|好|成|回|上|掉|下|装|衣)|穿(?:好|上|回|了)|脱(?:了|下|去|掉)|戴(?:上|好)|取下|摘(?:下|掉)|披上|系上|解开|卷起|拉下|弄湿|淋湿|撕破|擦干|洗净|擦掉|擦去)|\b(?:chang(?:ed|es|ing) (?:into|out of|clothes)|put(?:s|ting)? on|took off|takes? off|removed|donned|switched to)\b/i;

export type Era = 'modern' | 'wuxia' | 'fantasy' | 'period';

// A carriage or a robe alone cannot distinguish an eastern from a western setting.
export function sceneEra(raw: string): Era | undefined {
  const text = raw.replace(/_/g, ' ');
  const explicit = text.match(/\[(modern|wuxia|fantasy)(?:\/|\])/i);
  if (explicit) return explicit[1].toLowerCase() as Era;
  if (/现代(?:都市|城市|校园|社会|世界|副本)|回到现代|都市校园|\bmodern (?:city|school|campus|world)\b/i.test(text)) return 'modern';
  if (/武侠|江湖|古风|汉服|古装|仙侠|古代(?:石室|医馆|学院|建筑)|\b(?:wuxia|xianxia|hanfu|ruqun|martial arts robes?|ancient chinese)\b/i.test(text)) return 'wuxia';
  if (/中世纪|西幻|奇幻|魔法学院|骑士|贵族庄园|魔法师|\b(?:medieval|fantasy|knights?|magic(?:al)? academy|noble manor|bodice vest|tunic)\b/i.test(text)) return 'fantasy';
  if (/马车|古代|长袍|盔甲|铠甲|\b(?:horse[ -]drawn carriage|carriage interior|inside (?:a |the )?carriage|ancient stone chamber|breastplate|armou?r)\b/i.test(text)) return 'period';
  if (/现代|都市|校园|校服|地铁|写字楼|教学楼|学校|教室|办公室|\b(?:school uniform|school blazer|campus|classroom|casual (?:pants|trousers)|sneakers|jeans|t[ -]?shirt|hoodie|necktie)\b/i.test(text)) return 'modern';
}

export function differentEra(a: Era, b: Era) {
  return a !== b && (a === 'modern' || b === 'modern' || (a !== 'period' && b !== 'period'));
}

export function eraConflict(state: WardrobeState, next?: Era, previous?: Era): boolean {
  if (!next) return false;
  const outfit = outfitText(state);
  const old = sceneEra(outfit) ?? previous;
  if (old) return differentEra(old, next);
  // Old v1 snapshots can lack scene text. Only retire specific incompatible remnants.
  return next !== 'modern' && /\b(?:frilled apron|lab coat|business suit|loafers|school shoes)\b/i.test(outfit);
}

export function isOtherWorld(value: unknown): boolean {
  return typeof value === 'string' &&
    /^(?:flashback|memory|dream|dream[ _-]sequence|dreamscape|(?:(?:old|phone)[ _-])?photo(?:graph)?|picture|fantasy|imagination|imagined|non[-_ ]?real(?:ity)?|past|回忆|梦境|照片|旧照|幻想|想象)$/i.test(value.trim());
}

export function nonRealFrame(frame: Pick<ImageInsertion, 'tag' | 'nl' | 'world'>): boolean {
  return isOtherWorld(frame.world) ||
    alternate.test((frame.tag + ', ' + frame.nl).replace(/_/g, ' ')) ||
    frame.tag.split(',').some(t => isOtherWorld(t) || /^(?:phone screen photo|photo on phone|fantasy scene)$/i.test(t.trim().replace(/_/g, ' ')));
}

/** Keep the same high-confidence rule for old empty ledgers and current drafts. */
export function shirtEvidence(text: string) {
  const shirt = text.match(/(红|白|黑|蓝|灰|绿|黄)色?(长袖|短袖)?衬[衫衣]/);
  if (!shirt || (!/穿着|身穿/.test(text) && !(factsEnabled() && /换上|穿上/.test(text)))) return;
  const colors: Record<string, string> = {
    红: 'red',
    白: 'white',
    黑: 'black',
    蓝: 'blue',
    灰: 'grey',
    绿: 'green',
    黄: 'yellow',
  };
  const length = /长袖/.test(text) ? ' long-sleeve' : /短袖/.test(text) ? ' short-sleeve' : '';
  const shade = /浅蓝/.test(text) ? 'light blue' : /深蓝/.test(text) ? 'dark blue' : colors[shirt[1]];
  return shade + length + ' shirt';
}
export type StoryWorld = 'main' | 'dream' | 'memory' | 'photo' | 'imagined' | 'uncertain';
export const pending =
  /正要|差点|还没|未曾|即将|悬停|险些|刚要|准备|尚未|将要|打算|没有|并未|假如|要是|如果|不曾|未能|拒绝|(?:就算|哪怕|即使).{0,8}梦|almost|about to|not yet|did not/i;
export function usableLine(text: string): boolean {
  return (
    !!text.trim() &&
    !/^(?:【第.{1,100}】|第[零一二两三四五六七八九十百千万\d]+[章节卷回](?:\s.*)?|卷[一二三四五六七八九十\d]+|[-—=_*·\s]+|(?:PS|作者有话说|作者注)\s*[：:].*)$/i.test(
      text.trim(),
    )
  );
}
export function factualText(raw: string) {
  if (!usableLine(raw)) return '';
  return raw
    .replace(/[“「『《][^”」』》]*[”」』》]|"[^"]*"/gu, '')
    .split(/[，。！？；,;!]/)
    .filter((t) => !pending.test(t) && !/将于|预告|计划|曾经|曾住过|新闻|希望见到/.test(t))
    .join('，');
}
function worldCue(text: string, event?: StoryEvent): StoryWorld | undefined {
  if (factsEnabled() && /做梦$/.test(text)) return 'dream';
  if (factsEnabled() && /^旧照片中/.test(text)) return 'photo';
  if (factsEnabled() && /剧中.*(?:扮演|角色)|戏中角色/.test(text)) return 'imagined';
  const label = event?.value ?? event?.what;
  if (label && !isOtherWorld(label)) return 'main';
  if (resume.test(text)) return 'main';
  const t = label ?? text;
  if (/就算|即便|即使|哪怕|仿佛|好像|好似|似乎|回忆.{0,5}(神情|神色|表情)|梦里.{0,6}没/.test(t)) return;
  if (/梦见|梦到|做了个梦|进入梦境|梦境开始|【梦境】|\bdream(?: sequence)?\b/i.test(t) || label === '梦境')
    return 'dream';
  if (
    /闪回开始|回忆开始|陷入回忆|【回忆】|flashback begins/i.test(t) ||
    (label && /memory|flashback|past|回忆/i.test(t))
  )
    return 'memory';
  if (label && /photo|picture|照片|旧照/i.test(label)) return 'photo';
  if (label) return 'imagined';
  if (
    /^(?:在)?(?:手机|旧)?(?:照片|相片|相册|旧照|录像)[中里上](?!的|人物|[^，。]{0,12}下落)|(?:照片|旧照)[中里上][，：]|翻出旧照|【(?:旧照|照片)】|photo inset/i.test(
      t.trim(),
    )
  )
    return 'photo';
  if (
    /^(?:在)?(?:回忆[中里]|记忆[中里]|闪回|梦[中里]|幻想[中里]|想象[中里])|脑海中浮现|^flashback/i.test(t.trim())
  )
    return 'imagined';
}
export interface ScenePoint {
  beats?: StoryBeat[];
  scope?: string;
  parent?: StoryWorld;
  world: StoryWorld;
  narrative: string;
  keepOutfit: boolean;
  line: number;
  text: string;
  away: boolean;
  day: boolean;
  publicScene: boolean;
  change: boolean;
  events: StoryEvent[];
}

/** 段落按物理行推进；旧照只约束本楼，跨楼仅延续明确开启的梦境/回忆段。 */
export function wardrobeScene(
  segments: readonly TargetSegment[],
  initialAway = false,
  events: readonly StoryEvent[] = [],
  initialWorld?: 'dream' | 'memory',
) {
  let carry: StoryWorld = initialAway ? (initialWorld ?? 'dream') : 'main';
  const points: ScenePoint[] = [];
  const stack: StoryWorld[] = [];
  let epoch = 0;
  const buckets = new Map<string, StoryEvent[]>();
  for (const event of events) {
    const bucket = buckets.get(event.p) ?? [];
    bucket.push(event);
    buckets.set(event.p, bucket);
  }
  for (const { text, id, sourceLine } of segments) {
    const narrative = factualText(text);
    const here = (buckets.get(id) ?? []).filter((e) => !pending.test(text) || (!!e.q && narrative.includes(e.q)));
    let cue = worldCue(narrative, here.filter((e) => e.op === 'world').at(-1));
    const parent = carry;
    if (nextEnabled()) {
      if (/脑子里.{0,5}浮现|脑海.{0,5}闪过/.test(narrative)) cue = 'imagined';
      if (/^(?:电视|屏幕|手机画面)(?:上|里|中|显示)|(?:照片|旧照)中(?:自己|她|他)/.test(narrative))
        cue = 'photo';
      if (/做梦也|做梦都|想起昨晚/.test(text)) cue = undefined;
      if (cue === 'main') {
        if (/回到现实|醒来/.test(narrative)) stack.length = 0;
        else cue = stack.pop() ?? 'main';
      } else if ((cue === 'dream' || cue === 'memory') && carry !== cue) {
        if (stack.length >= 4) cue = 'uncertain';
        else stack.push(carry);
      }
      if (cue && cue !== carry) epoch++;
    }
    if (cue === 'main' || cue === 'dream' || cue === 'memory') carry = cue;
    const world = cue ?? carry;
    const active = world === 'main';
    const changes = here
      .filter((e) => e.op === 'scene')
      .map((e) => [e.what, e.value].join(' '))
      .join(' ')
      .replace(/_/g, ' ');
    const keepOutfit = sameOutfit.test(text) && !outfitTransition(narrative);
    const clothes =
      /外[套衣]|上衣|短袖|长袖|裙|裤|衬[衫衣]|衣服|毛衣|风衣|夹克|制服|袜|鞋|靴|帽子|围巾|手套|耳环|项链|领带|眼镜|袖子|浴袍|礼服|内衣|大衣|背心|T恤|西装|开衫|卫衣|睡衣|一套|换衣|换装/i;
    const wearing =
      !!outfitTransition(narrative) ||
      (nextEnabled() &&
        /(?:穿了?|换上|身穿).{0,10}皮衣|去换装|换好了衣服|穿回.{0,5}外套|一件紧身短袖/.test(narrative)) ||
      narrative
        .split('，')
        .some(
          (clause) =>
            clothes.test(clause) &&
            /换[上了下成好回掉衣装]|穿[上着了回好衣]|脱[掉了下去]|戴[着上好]|摘[掉下]|取下|披上|身穿|一件|卷起|解开|系上|拉下/.test(
              clause,
            ),
        );
    points.push({
      ...(nextEnabled()
        ? { beats: storyBeats(text), scope: active ? 'main' : world + '-' + epoch, parent }
        : {}),
      line: sourceLine,
      text,
      narrative,
      world,
      keepOutfit,
      away: !active,
      events: here,
      day: active && (crossDay.test(narrative) || crossDay.test(changes)),
      publicScene:
        active &&
        !keepOutfit &&
        (publicScene.test(narrative) ||
          socialVenue.test(changes) || /\b(?:office|school|classroom|public|street)\b|公司|学校|教室|街上/.test(changes)),
      change:
        active &&
        !keepOutfit &&
        (wearing ||
          /弄湿|淋湿|撕破|擦干|洗净|擦掉|擦去/.test(narrative) ||
          (/[A-Za-z]/.test(narrative) && change.test(narrative.replace(/[\u3400-\u9fff]/g, '')))),
    });
  }
  return { points, carry, continuing: carry !== 'main', mixed: points.some((p) => p.away) };
}

export function incompatibleOutfit(s: WardrobeState): boolean {
  return removalOnly(s) || incompatible.test(outfitText(s).replace(/_/g, ' '));
}

export function invalidates(point: Pick<ScenePoint, 'day' | 'publicScene'>, s: WardrobeState): boolean {
  return (
    !('away' in point && point.away) && !('keepOutfit' in point && point.keepOutfit) &&
    (point.day || (point.publicScene && incompatibleOutfit(s)))
  );
}

export type StoryBeat = { text: string; end: number; phase: 'actual' | 'pending' | 'reported' | 'negated' };
export function storyBeats(text: string): StoryBeat[] {
  const out: StoryBeat[] = [];
  for (const m of text.matchAll(/[“「『"][^”」』"]*[”」』"]|[^，。！？；,;!“「『"]+[，。！？；,;!]?/gu)) {
    const phrase = m[0];
    const phase = /^[“「『"]/.test(phrase)
      ? 'reported'
      : /拒绝|没有|并未|不曾/.test(phrase)
        ? 'negated'
        : pending.test(phrase)
          ? 'pending'
          : 'actual';
    out.push({ text: phrase, phase, end: m.index + phrase.length });
  }
  return out;
}

// Resolve affirmative *local* clauses. Both the scene classifier and the layer
// reducer consume the same transition. Mentioning a robe is not wearing it.
export function outfitTransition(text: string) {
  if (witnessesEnabled()) {
    const current = factualText(text)
      .split(/[，。；]/)
      .filter((c) => !/打算|提到|回忆|打趣|不想|没有|不要|没换|正要|准备|不是要|仍穿|还穿|建议|剧本/.test(c))
      .join('，');
    if (
      /换(?:了|上)?(?:一身|一套)装束|已(?:经)?不(?:再)?是.{0,18}?(?:装束|模样|穿着|打扮|裙子?|套装).{0,7}一身|披着睡衣/.test(
        current,
      )
    )
      return { kind: 'ensemble' } as const;
    const garment = [
      ...current.matchAll(/(?:披|围|裹|穿|换)(?![^，]{0,8}拿着)[^，]{0,10}?(睡袍|浴袍|睡裙|浴巾)/g),
    ].at(-1)?.[1];
    if (garment)
      return {
        kind: 'robe',
        garment:
          garment === '睡袍'
            ? 'wrap robe'
            : garment === '浴袍'
              ? 'bathrobe'
              : garment === '浴巾'
                ? 'wrapped towel'
                : 'nightgown',
      } as const;
  }
  if (!shotsEnabled() || !/(?:换|穿|披|裹|脱|更衣|搭在肩|敞开|解开|扣|拉上)/.test(text)) return;
  const clauses = text
    .split(/[，。；,;]/)
    .filter(
      (s) =>
        !pending.test(s) &&
        !/不换|仍穿|还穿|别换|没换|尚未|没有|不想|想要|建议|要求|让她|让他|提到|拒绝/.test(s),
    );
  const body = clauses.join('，');
  if (/睡袍[^；]{0,42}穿(?:了起来|好|上)/.test(body)) return { kind: 'robe', garment: 'nightgown' } as const;
  if (factsEnabled() && outfitTransitions(body).at(-1)?.garment === '睡袍')
    return { kind: 'robe', garment: 'nightgown' } as const;
  const robe = body.match(
    /(?:换(?:了|上|好|成)?|穿(?:着|好|上|了)?|披[着上]?|裹[着上]?)(?:了|件|一件|一条|条|套|一套|上|白色|新的|崭新的|宽松的|的){0,5}(睡袍|浴袍|浴巾)/,
  );
  if (robe || (/睡袍/.test(body) && /穿了起来|穿好|穿上/.test(body)))
    return {
      kind: 'robe',
      garment: robe?.[1] === '浴巾' ? 'wrapped towel' : robe?.[1] === '浴袍' ? 'bathrobe' : 'nightgown',
    } as const;
  if (
    /换(?:了|上|好|成|回)?(?:一?套|一?身)?(?:新的|宽松的|崭新的|的)?(?:居家服|家居服|常服|戏服|校服|睡衣|衣服|衣裳|便服)|换了(?:一?套|一?身)衣|更衣完毕|脱了衣服/.test(
      body,
    )
  )
    return { kind: 'ensemble' } as const;
  if (
    /(?:披着|披上|搭在肩|敞开|敞着|解开|扣上|扣好|扣了|拉上|穿好|穿袖).{0,8}(?:夹克|大衣|风衣|外套|西装|扣子)|(?:外套|风衣|夹克|西装).{0,5}(?:敞开|解开|扣上|扣好|披在肩)/.test(
      body,
    )
  )
    return {
      kind: 'outer',
      fit: /披|搭在肩/.test(body) ? 'draped' : /穿好|穿袖/.test(body) ? 'sleeved' : undefined,
      closure: /敞开|敞着|解开/.test(body)
        ? 'open'
        : /扣.{0,5}(?:一粒|一颗|一枚)/.test(body)
          ? 'partial'
          : /扣|拉上/.test(body)
            ? 'closed'
            : undefined,
    } as const;
  if (/换(?:了|上|好)?(?:条|一条)?(?:短裤|长裤|牛仔裤)/.test(body)) return { kind: 'bottom' } as const;
}
export function bedScene(text: string) {
  return (
    shotsEnabled() &&
    !/和衣|没睡|床边|床沿|没有钻|还没躺|不想睡/.test(text) &&
    /(?:钻进|躲进|缩进|钻入|裹进|躺进|盖上)(?:了)?被(?:子|窝)|躺在床上.{0,6}(?:入睡|睡觉)|上床睡觉/.test(text)
  );
}

// A towel can change hands before it becomes clothing. Keep verbs in reading order.
export function outfitTransitions(text: string) {
  const steps: Array<{ relation: 'held' | 'draped' | 'worn'; garment: string }> = [];
  for (const clause of factualText(text).split(/[，。]/)) {
    if (/未|不曾|没有|建议|打算|准备|提及/.test(clause)) continue;
    for (const m of clause.matchAll(
      /(接过|拿着|披上?|裹上?|穿上?|换上?|和)(?:[^，。]{0,5}?)(浴巾|内层|内衣|睡袍|浴袍|家居服|戏服|外套)/g,
    )) {
      if (m[1] === '和' && !steps.length) continue;
      steps.push({
        relation: /接过|拿着/.test(m[1]) ? 'held' : /披|裹/.test(m[1]) ? 'draped' : 'worn',
        garment: m[2],
      });
    }
  }
  return steps;
}
