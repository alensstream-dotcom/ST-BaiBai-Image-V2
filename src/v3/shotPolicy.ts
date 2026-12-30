import type { ImageInsertion } from '@/autoTag/protocol';
import { tokenKey } from '@/autoTag/visibilityMask';
import type { ShotSnapshot, Stage1PromptOptions } from './types';

type PolicyOptions = Pick<Stage1PromptOptions, 'taskMode' | 'userNote'>;

export function hasFemaleSubject(shot: ShotSnapshot) {
  return shot.characters.some(c => c.id !== shot.viewerId && c.gender === 'girl');
}

export function allowMaleOnly({ taskMode, userNote = '' }: PolicyOptions) {
  if (taskMode === 'slot' || taskMode === 'focus') return true;
  // 只接受明确的单男/全男要求，提到男角色或指定男性视角不构成豁免。
  return userNote.split(/[，。；,;.!?\n]/).some(clause =>
    !/(?:不要|禁止|避免|排除|不画|不允许|\b(?:no|avoid|without|not)\b)/i.test(clause)
    && /(?:只(?:画|拍|出|要|有|看|生成|描绘)|仅(?:画|拍|出|有|生成|限)?|纯|全|单)男(?!性?视角|主视角)|男(?:主|性|生|人|角(?:色)?)单人|\b(?:male[s]?[- ]only|men only|only (?:men|males|boys)|solo male|male solo|all[- ]male|1boy solo)\b/i.test(clause));
}

const MALE_BLOCK = /^(?:1?boy|(?:old |young )?man|mature male|male)$/;
const FEMALE_BLOCK = /^(?:1?girl|(?:old |young |mature )?woman|female)$/;
const MALE_COUNT = /^(?:[1-9]\d*\s*boys?|multiple boys)$/;
const FEMALE_COUNT = /^(?:[1-9]\d*\s*girls?|multiple girls)$/;
const FEMALE_EVIDENCE = /\b(?:she|her|hers|women|woman|girls?|female|mother|daughter|sister|wife)\b|她|女人|女子|女孩|女生|少女|母亲|女儿|姐妹/iu;
const MALE_EVIDENCE = /\b(?:he|him|his|men|man|boys?|male|father|son|brother|husband|beard|adam['’]s apple)\b|他(?!们)|男人|男子|男孩|男生|少年|父亲|儿子|兄弟/iu;

export function isRenderedMaleOnlyFrame(frame: Pick<ImageInsertion, 'tag' | 'characters'>, options: PolicyOptions = {}) {
  if (allowMaleOnly(options)) return false;
  const base = frame.tag.split(',').map(tokenKey);
  const blocks = frame.characters.map(character => character.tag.split(',').map(tokenKey));
  if (base.some(tag => FEMALE_COUNT.test(tag) || FEMALE_BLOCK.test(tag))
    || blocks.some(tags => tags.some(tag => FEMALE_BLOCK.test(tag) || FEMALE_COUNT.test(tag)))) return false;
  return base.some(tag => MALE_COUNT.test(tag))
    || (blocks.length > 0 && blocks.every(tags => tags.some(tag => MALE_BLOCK.test(tag) || MALE_COUNT.test(tag))));
}

export function evaluateShotPolicy(shot: ShotSnapshot, options: PolicyOptions = {}) {
  if (hasFemaleSubject(shot) || allowMaleOnly(options)) return { skip: false } as const;
  const subjects = shot.characters.filter(c => c.id !== shot.viewerId);
  const clauses = [shot.action, shot.evidence].flatMap(text => text.split(/[,.!?;，。！？；]/));
  const evidence = (subject: typeof subjects[number]) => {
    const ownClauses = clauses.filter(clause => clause.includes(subject.canonical)
      && !subjects.some(other => other !== subject && clause.includes(other.canonical)));
    return [subject.canonical, subject.body?.body, subject.body?.extra, ...ownClauses].join(', ');
  };
  if (subjects.some(c => c.gender === 'boy') && subjects.every(subject => {
    if (subject.gender === 'boy') return true;
    const text = evidence(subject);
    return MALE_EVIDENCE.test(text) && !FEMALE_EVIDENCE.test(text);
  })) {
    return { skip: true, reason: 'male_only' } as const;
  }
  return { skip: false } as const;
}
