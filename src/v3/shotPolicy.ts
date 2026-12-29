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

export function evaluateShotPolicy(shot: ShotSnapshot, options: PolicyOptions = {}) {
  if (hasFemaleSubject(shot) || allowMaleOnly(options)) return { skip: false } as const;
  // 无人空镜、未解析身份、other 均没有足够证据判为全男。
  const subjects = shot.characters.filter(c => c.id !== shot.viewerId);
  if (subjects.length && subjects.every(c => c.gender === 'boy')) {
    return { skip: true, reason: 'male_only' } as const;
  }
  return { skip: false } as const;
}
