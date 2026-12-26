import type { TargetSegment } from './clean';
import type { ImageInsertion, StoryEvent } from './protocol';
import { outfitText, type WardrobeState } from './wardrobeLayers';

const alternate = /回忆(?:中|里|起|画面|片段|往事|当年|开始|[：:，。])|陷入回忆|记忆[中里]|闪回|梦(?:境|里|中|见|到)|做了个梦|幻想[中里]|想象[中里]|想象着|脑海中浮现|(?:照片|相片|旧照|合照|相册|照片上|相片上|相框|手机屏幕|录像)[中里上内的]|旧照|翻看.{0,6}(?:照片|相册)|\b(?:flashback|dream(?:ing| sequence)?|memory scene|daydream|imagined scene|in (?:the |a )?(?:photo|photograph|memory)|old photo(?:graph)?|photo inset|photo within a photo|picture in picture)\b/i;
const resume = /回到(?:了)?(?:现实|眼前|现在|当下)|现实(?:中|里|的她|的他|时间|[，：:])|(?:梦|惊|猛然|忽然|终于)醒|醒来|睁开眼|从梦中醒|回过神|(?:回忆|梦境|闪回|幻想)结束|(?:放下|收起|合上|移开|关掉|熄灭).{0,5}(?:手机|相册|照片|屏幕|相片)|\b(?:back to (?:reality|the present)|woke up|wakes up|present day|end of flashback)\b/i;
const crossDay = /次(?:日|晨)|翌(?:日|晨)|隔(?:天|日)|第二天|第[三四五六七八九十\d]+天|[一二两三四五六七八九十几数多\d]+(?:天|日|周|星期|个月|年)(?:之|以)?后|一夜过去|过了(?:一夜|几天)|\b(?:next (?:day|morning)|following (?:day|morning)|(?:days?|weeks?|months?|years?) later|overnight)\b/i;
const sameOutfit = /(?:仍(?:然|旧)?|还|依旧|一直)穿|(?:没|未|不曾|没有)换(?:过)?(?:衣|装)|还是(?:昨晚|昨天|原来)那|still wearing|same (?:clothes|outfit)|without changing/i;
const publicScene = /(?:到了?|走进|进入|来到|抵达|踏进|站在|身处|赶往|走上|前往|回到).{0,8}(?:公司|办公室|学校|校园|教室|会场|大街|街上|街道|商场|餐厅|宴会|车站|机场)|出门(?:上班|上学|见客)|(?:arrived at|entered|walked into) (?:the )?(?:office|school|classroom|street)/i;
const incompatible = /\b(?:sleepwear|nightgown|p[ay]jamas|pyjamas|pajama|bathrobe|robe|swimsuit|bikini|wet|soaked|drenched|nude|naked|barefoot|undressed)\b/i;
const change = /(?:换(?:了|好|成|回|上|掉|下|装|衣)|穿(?:好|上|回|了)|脱(?:了|下|去|掉)|戴(?:上|好)|取下|摘(?:下|掉)|披上|系上|解开|卷起|拉下|弄湿|淋湿|撕破|擦干|洗净|擦掉|擦去)|\b(?:chang(?:ed|es|ing) (?:into|out of|clothes)|put(?:s|ting)? on|took off|takes? off|removed|donned|switched to)\b/i;

export function isOtherWorld(value: unknown): boolean {
  return typeof value === 'string' &&
    /^(?:flashback|memory|dream|dream[ _-]sequence|dreamscape|(?:(?:old|phone)[ _-])?photo(?:graph)?|picture|fantasy|imagination|imagined|non[-_ ]?real(?:ity)?|past|回忆|梦境|照片|旧照|幻想|想象)$/i.test(value.trim());
}

export function nonRealFrame(frame: Pick<ImageInsertion, 'tag' | 'nl' | 'world'>): boolean {
  return isOtherWorld(frame.world) ||
    alternate.test((frame.tag + ', ' + frame.nl).replace(/_/g, ' ')) ||
    frame.tag.split(',').some(t => isOtherWorld(t) || /^(?:phone screen photo|photo on phone|fantasy scene)$/i.test(t.trim().replace(/_/g, ' ')));
}

export interface ScenePoint {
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
  segments: readonly TargetSegment[], initialAway = false, events: readonly StoryEvent[] = [],
) {
  let away = initialAway;
  let continuing = initialAway;
  const points: ScenePoint[] = [];
  for (const segment of segments) {
    const text = segment.text;
    const here = events.filter(e => e.p === segment.id);
    const world = here.filter(e => e.op === 'world').at(-1);
    const changes = here.filter(e => e.op === 'scene').map(e => [e.what, e.value].filter(Boolean).join(' ')).join(' ').replace(/_/g, ' ');
    const end = resume.test(text);
    const start = alternate.test(text.replace(resume, '')) ||
      /(?:翻出|打开|看着|看向|盯着|展示|屏幕上是).{0,8}(?:旧照|照片|相片|合影)|(?:旧照片|照片|合影)[中里上]|【(?:回忆|梦境|旧照|照片|幻想)】/.test(text);
    if (start) {
      away = true;
      if (/进入梦境|梦见|梦中|梦里|陷入回忆|回忆开始|闪回开始|\b(?:dream sequence|flashback begins)\b/i.test(text)) continuing = true;
    }
    if (end) continuing = away = false;
    if (world) {
      const label = world.value ?? world.what;
      away = isOtherWorld(label) || (start && !end);
      continuing = away && !/photo|picture|照片|旧照/i.test(label ?? '');
    }
    const active = !away && !start;
    const transition = active && !sameOutfit.test(text);
    const factual = !/(?:要是|如果|等到|计划|打算|约好|想象).{0,6}(?:第二天|次日|翌日|隔天)|(?:还没|尚未|没有|并未|正要|打算|即将).{0,6}(?:走进|进入|到达|来到|抵达|到公司|到学校)/.test(text);
    points.push({
      line: segment.sourceLine, text, away: !active, events: here,
      day: transition && factual && (crossDay.test(text) || crossDay.test(changes)),
      publicScene: transition && factual && (publicScene.test(text) ||
        /\b(?:office|school|classroom|public|street)\b|公司|学校|教室|街上/.test(changes)),
      change: transition && change.test(text) &&
        !/(?:正要|准备|想要|差点|打算|并未|还没|没有|不用|不想|即将).{0,5}(?:穿|脱|换|摘|戴)|about to|almost|did not/i.test(text),
    });
  }
  return { points, continuing, mixed: points.some(p => p.away) };
}

export function incompatibleOutfit(s: WardrobeState): boolean {
  return incompatible.test(outfitText(s).replace(/_/g, ' '));
}

export function invalidates(point: Pick<ScenePoint, 'day' | 'publicScene'>, s: WardrobeState): boolean {
  return point.day || (point.publicScene && incompatibleOutfit(s));
}
