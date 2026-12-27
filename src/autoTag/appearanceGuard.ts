import type { PositionedCharOp } from '@/autoTag/charAnchors';
import type { ImageCharacterPrompt } from '@/autoTag/protocol';
import {
  witnessesEnabled,
  shotsEnabled,
  factsEnabled,
  isColorTrait,
  tokenKey,
  visibilityMask,
  visibleRegion,
  nextEnabled,
} from '@/autoTag/visibilityMask';
import { CharIdentityIndex } from '@/state/charIdentity';
import type { CharTagAutoOp, CharTagEntry, CharTagField } from '@/state/charTags';
import { FORBIDDEN_SUBTAG } from '@/st/imageTagRegex';

const split = (text: string) => text.split(',').map(t => t.trim()).filter(Boolean);
const lengthWord = /^(very long|very short|medium length|medium|long|short|absurdly long|shoulder length|waist length|hip length)(?:[ -])/;
const textureWord = /^(straight|wavy|curly|fluffy|spiky|frizzy|silky|kinky|coily|braided) /;
const silhouette = /^(?:(?:high|low|side|single|long|short|twin|double|braided|loose|half|messy) )?(?:ponytail|twintails|pigtails|hair bun|bun|braids?|bob cut|hime cut|pixie cut|updo|updo hairstyle|hair down|hair up|half up half down|sidelocks|buzz cut)$/;
const bangs = /^(?:(?:blunt|parted|curtain|wispy|short|long|straight|side|swept|asymmetrical|diagonal|side swept|uneven|choppy|no|crossed) )?bangs$|^(?:forehead|exposed forehead|hair over one eye)$/;
const faceMark = /^(?:freckles|facial mark|mole|beauty mark|(?:mole|scar|birthmark|tattoo) (?:under|on|across|above) (?:the )?(?:left |right )?(?:eye|cheek|face|nose|lip|forehead)|pointy ears|elf ears|animal ears|cat ears|fox ears|horns|facial scar)$/;
const eyeMark = /^(?:heterochromia|slit pupils|star-shaped pupils|multicolored eyes)$/;
const transient = /\b(?:wearing|holding|carrying|grabbing|looking|standing|sitting|running|smil(?:e|ing)|crying|laughing|blush|angry|sad|grin|wink|closed eyes|rain|rainy|night|indoors|outdoors|bedroom|street|classroom|wet|soaked|dirty|sweaty|torn|shirt|skirt|jacket|dress|boots?|earrings?|necklace|choker|hair[ -]?(?:clip|pin|band)|(?:sun)?glasses|bracelet|pendant|ribbon|handbag|bag)\b/i;

type Part = 'color' | 'length' | 'texture' | 'style' | 'bangs';
/** 拆解 long black hair 的语义以判断冲突，渲染仍复用原子原词。 */
function hairParts(key: string): Partial<Record<Part, string>> | null {
  if (factsEnabled()) key = key.replace(/^(shoulder|waist|hip|medium)-length /, '$1 length ');
  if ((shotsEnabled() && key === 'one side up') || silhouette.test(key)) return { style: key };
  if (bangs.test(key)) return { bangs: key };
  const parts: Partial<Record<Part, string>> = {};
  const length = key.match(lengthWord);
  if (length) {
    parts.length = length[1];
    key = key.slice(length[0].length);
  }
  const texture = key.match(textureWord);
  if (texture) {
    parts.texture = texture[1];
    key = key.slice(texture[0].length);
  }
  if (isColorTrait(key, 'hair')) parts.color = key;
  else if (key !== 'hair') return null;
  return Object.keys(parts).length ? parts : null;
}

/** Keep all original colours for frame-wide ownership checks, including compound hair tags. */
export function appearanceColors(tag: string) {
  const hair = new Set<string>(), eyes = new Set<string>();
  for (const key of split(tag).map(tokenKey)) {
    const color = hairParts(key)?.color;
    if (color) hair.add(color.slice(0, -5));
    if (isColorTrait(key, 'eyes')) eyes.add(key.slice(0, -5));
  }
  return { hair, eyes, mixed: /\b(?:heterochromia|multicolored|two-tone|gradient|mismatched eyes)\b/i.test(tokenKey(tag)) };
}

function validTrait(field: CharTagField, key: string): boolean {
  if (transient.test(key)) return false;
  switch (field) {
    case 'hair':
      return (
        (key !== 'one side up' && !!hairParts(key)) ||
        /^(?:bald|widow's peak|ahoge|hair intakes|drill hair|undercut|two side up)$/.test(key)
      );
    case 'eyes':
      return isColorTrait(key, 'eyes') || eyeMark.test(key);
    case 'skin':
      return /^(?:(?:very |light |dark )?(?:pale|fair|light|white|dark|tan|tanned|brown|black|olive|porcelain|pink|blue|green) skin|tan|tanned|freckles)$/.test(
        key,
      );
    case 'body':
      return /^(?:tall|short|petite|slim|slender|thin|athletic|muscular|toned|curvy|chubby|plump|broad shoulders|wide hips|narrow waist|small waist|hourglass figure|flat chest|(?:small|medium|large|huge) breasts)$/.test(
        key,
      );
    case 'extra':
      return (
        faceMark.test(key) ||
        eyeMark.test(key) ||
        /^(?:fangs?|sharp teeth|tail|wings|(?:scar|tattoo|birthmark) on (?:left |right )?(?:arm|hand|neck|shoulder|back))$/.test(
          key,
        )
      );
    case 'sex':
      return /^(?:1?girl|1?boy|male|female|androgynous)$/.test(key);
    default:
      return true;
  }
}

export function cleanProfileField(field: CharTagField, raw: string): string {
  if (FORBIDDEN_SUBTAG.test(raw) || /[<>\r\n]/.test(raw)) return '';
  return split(raw).filter(t => validTrait(field, tokenKey(t))).join(', ');
}

export function cleanProfileNl(raw: string): string {
  return transient.test(raw) || /[<>\r\n]/.test(raw) ? '' : raw.trim();
}

/** Filter old automatic notes only at read time. Never rewrite a user profile. */
export function safeProfile(entry:CharTagEntry):CharTagEntry {
  if (entry.source !== 'ai') return entry;
  const nl = cleanProfileNl(entry.nl);
  const fields={...entry.fields};
  for(const key of ['extra','hair','eyes','skin','body'] as const)
    fields[key]=split(fields[key]).filter(t=>!transient.test(tokenKey(t))).join(', ');
  return {...entry,fields,nl};
}

export function withTemporaryHair(entry:CharTagEntry, color?:string):CharTagEntry {
  if(!color || !isColorTrait(tokenKey(color),'hair')) return entry;
  const permanent = split(entry.fields.hair).flatMap(t=>{
    const parts = hairParts(tokenKey(t));
    if (!parts?.color) return [t];
    return [parts.length && parts.length+' hair',parts.texture && parts.texture+' hair'].filter((s):s is string=>!!s);
  });
  return {...entry,nl:'',fields:{...entry.fields,hair:[color,...permanent].join(', ')}};
}

/** 旧楼层的 set 没有保存发生段号。局部重写无法定时，只屏蔽有争议的字段。 */
export function omitUntimedChanges(entries: CharTagEntry[], saved: CharTagAutoOp[], locked: ReadonlySet<string>): CharTagEntry[] {
  const names = new CharIdentityIndex(entries);
  const projected = entries.map(entry => ({ ...entry, fields: { ...entry.fields } }));
  const byName = new Map(projected.map(entry => [entry.name, entry]));
  for (const op of saved) {
    if (op.kind !== 'set') continue;
    const resolved = names.resolve(op.name);
    if (resolved.kind !== 'bound' || locked.has(resolved.name)) continue;
    const entry = byName.get(resolved.name)!;
    entry.nl = '';
    if (op.field === 'raw') entry.raw = '';
    else if (op.field !== 'nl') entry.fields[op.field] = '';
  }
  return projected;
}

/** 只净化模型提交的新操作。旧档案和用户原词原样保留，未知字段不写成清空。 */
export function guardProfileOps(
  proposed: readonly PositionedCharOp[], entries: readonly CharTagEntry[], locked: ReadonlySet<string>,
): PositionedCharOp[] {
  const names = new CharIdentityIndex(entries);
  const accepted: PositionedCharOp[] = [];
  for (const { op, sourceLine } of proposed) {
    const match = names.resolve(op.name);
    if (match.kind === 'ambiguous' || /[<>\r\n]/.test(op.name)) continue;
    const name = match.kind === 'bound' ? match.name : op.name;
    if (locked.has(name)) continue;
    if (op.kind === 'new') {
      if (match.kind === 'bound') continue;
      const fields = { ...op.fields };
      for (const key of Object.keys(fields) as CharTagField[]) fields[key] = cleanProfileField(key, fields[key]);
      if (!fields.hair || !fields.eyes) continue;
      accepted.push({ sourceLine, op: { ...op, name, fields, raw: '', nl: cleanProfileNl(op.nl) } });
      names.add(name);
    } else {
      if (match.kind === 'unknown' || op.field === 'raw') continue;
      const value = op.field === 'nl' ? cleanProfileNl(op.value) : cleanProfileField(op.field, op.value);
      if (value) accepted.push({ sourceLine, op: { ...op, name, value } });
    }
  }
  return accepted;
}

/** 只改可识别的固定词。保留非目标词、顺序、权重及人物和 Base 的 NL。 */
export function guardAppearance(base: string, tag: string, entry: CharTagEntry): string {
  const mask = visibilityMask(base, tag);
  const original = split(tag);
  const expected = new Map<Part, Set<string>>();
  const add: string[] = [];
  const tempStyle = original.some(t => /\b(?:messy hair|wet hair|disheveled hair|hair undone|tied hair|hair bun|soaked hair)\b/.test(tokenKey(t)));
  if (mask.hair) {
    for (let atom of split(entry.fields.hair)) {
      let parts = hairParts(tokenKey(atom));
      // 在近景只投影组合原子中的颜色，不把不可见长度带回画面。
      if (parts?.length && !mask.length && parts.color) {
        atom = parts.color;
        parts = { color: atom };
      }
      if (!parts || (parts.length && !mask.length) ||
        (tempStyle && (parts.style || parts.bangs || parts.texture))) continue;
      for (const key of Object.keys(parts) as Part[]) {
        if (!expected.has(key)) expected.set(key, new Set());
        expected.get(key)!.add(parts[key]!);
      }
      add.push(atom);
    }
  }
  const eyeColors = split(entry.fields.eyes).filter(t => isColorTrait(tokenKey(t), 'eyes'));
  const marks = [...split(entry.fields.extra), ...split(entry.fields.eyes).filter(t => eyeMark.test(tokenKey(t)))];
  const mixedEyes = [...marks, ...split(entry.fields.eyes)].some(t => tokenKey(t) === 'heterochromia');
  const iris = mask.iris && !mixedEyes && eyeColors.length === 1 ? eyeColors[0] : undefined;
  if (iris) add.push(iris);
  for (const atom of marks) {
    const key = tokenKey(atom);
    if ((mask.face && faceMark.test(key)) || (mask.iris && eyeMark.test(key))) add.push(atom);
  }
  if (nextEnabled()) {
    const visible = tokenKey(base + ', ' + tag);
    if (mask.body && /\b(?:full body|clear silhouette|visible build)\b/.test(visible))
      add.push(
        ...split(cleanProfileField('body', entry.fields.body)).filter((t) =>
          /^(?:tall|short|petite|slim|slender|thin|athletic|muscular|toned|curvy|chubby|plump|broad shoulders)$/.test(
            tokenKey(t),
          ),
        ),
      );
    if (
      (mask.face || mask.body) &&
      /exposed skin|bare arms|visible skin/.test(visible) &&
      !/neon|colored light/.test(visible)
    )
      add.push(...split(cleanProfileField('skin', entry.fields.skin)));
    for (const atom of split(cleanProfileField('extra', entry.fields.extra))) {
      const region = tokenKey(atom).match(/ on ((?:left |right )?(?:arm|hand|neck|shoulder|back))$/)?.[1];
      if (region && visibleRegion(base, tag, region)) add.push(atom);
    }
  }
  if (!add.length) return tag;
  const keep = original.filter(atom => {
    const key = tokenKey(atom);
    if (nextEnabled() && !add.some((t) => tokenKey(t) === key)) {
      for (const set of [/^(?:slim|slender|thin|muscular|curvy|chubby|plump)$/, /^(?:short|tall)$/, / skin$/])
        if (set.test(key) && add.filter((t) => set.test(tokenKey(t))).length === 1) return false;
    }
    if (factsEnabled() && mask.face && /^mole (?:on|under|above) /.test(key)) {
      const confirmed = add.filter((t) => /^mole (?:on|under|above) /.test(tokenKey(t)));
      if (confirmed.length === 1) return key === tokenKey(confirmed[0]);
    }
    if (iris && isColorTrait(key, 'eyes')) return key === tokenKey(iris);
    const parts = hairParts(key);
    if (!parts) return true;
    return !(Object.keys(parts) as Part[]).some(k => {
      const allowed = expected.get(k);
      return allowed?.size === 1 && !allowed.has(parts[k]!);
    });
  });
  const seen = new Set(keep.map(tokenKey));
  const present = new Set<string>();
  for (const atom of keep) {
    for (const value of Object.values(hairParts(tokenKey(atom)) ?? {})) present.add(value);
  }
  for (const atom of add) {
    if (seen.has(tokenKey(atom))) continue;
    const parts = hairParts(tokenKey(atom));
    if (parts && Object.values(parts).every(value => present.has(value))) continue;
    keep.push(atom);
    seen.add(tokenKey(atom));
    if (parts) for (const value of Object.values(parts)) present.add(value);
  }
  return keep.length === original.length && keep.every((t, i) => t === original[i]) ? tag : keep.join(', ');
}

export function bindFrameCharacters(
  characters: ImageCharacterPrompt[], entries: readonly CharTagEntry[],
): Array<CharTagEntry | undefined> {
  const names = new CharIdentityIndex(entries);
  const resolved = characters.map(c => names.resolve(c.name));
  return resolved.map((match, i) => {
    if (match.kind !== 'bound' || resolved.some((r, j) =>
      i !== j && r.kind === 'bound' && r.name === match.name)) return undefined;
    characters[i].name = match.name;
    return entries.find(entry => entry.name === match.name);
  });
}

/** Unconfirmed first appearances remain branch-local and never promote themselves by repetition. */
export function admitAppearance(
  ops: PositionedCharOp[],
  segments: readonly { sourceLine: number; text: string }[],
  frames: readonly { sourceLine: number; tag?: string; characters: readonly { name: string }[] }[],
  entries: readonly CharTagEntry[],
) {
  if (!nextEnabled()) return ops;
  return ops
    .filter(({ op, sourceLine }) => {
      const text = segments.find((s) => s.sourceLine === sourceLine)?.text ?? '';
      if (shotsEnabled() && /假发|临时造型|发套|染发喷雾|戏服|剧组造型/.test(text)) {
        if (op.kind === 'new' && /假发|发套|染发喷雾/.test(text)) return false;
        if (op.kind === 'set' && (op.field === 'hair' || op.field === 'nl')) return false;
      }
      const visible = frames.some(
        (f) =>
          f.sourceLine >= sourceLine &&
          (f.sourceLine === sourceLine || text.includes(op.name)) &&
          (f.characters.some((c) => c.name === op.name) || split(f.tag ?? '').includes('@' + op.name)),
      );
      const remote =
        /电话(?:中|里|那头|对面)|通话|只听|听说|提到|提起|短信|发来消息|语音|未到场|没来|不在场/.test(text);
      if (op.kind === 'new') return !remote && (visible || /发色|头发|长发|短发|眼睛|瞳色|发梢/.test(text));
      const entry = entries.find((e) => e.name === op.name);
      if (remote || /假发|临时造型|发套|染发喷雾/.test(text)) return false;
      if (entry && (entry.source === 'manual' || entry.fields[op.field as keyof typeof entry.fields]))
        return (
          /剪短|剪去|染成|永久|天生|本来就是|原本就是|留起|剃光|长出|发色变成/.test(text) ||
          (!!entry.provisional && /头发|发色|瞳色|眼睛|长发|短发/.test(text))
        );
      return true;
    })
    .map(({ op, sourceLine }) => {
      const text = segments.find((s) => s.sourceLine === sourceLine)?.text ?? '';
      if (shotsEnabled() && op.kind === 'new' && /戏服|临时造型|剧组造型/.test(text)) {
        const hair = split(op.fields.hair)
          .filter((t) => tokenKey(t) !== 'blunt bangs')
          .join(', ');
        if (hair !== op.fields.hair) op = { ...op, fields: { ...op.fields, hair }, nl: '' };
      }
      return {
        sourceLine,
        op:
          op.kind === 'new' && op.source === 'ai' && !/发色|头发|长发|短发|瞳色|眼睛/.test(text)
            ? { ...op, provisional: true as const }
            : op,
      };
    })
    .filter(({ op }) => op.kind !== 'new' || !!op.fields.hair);
}

// Sparse observations, never an input to applyCharTagOps. Replayed from at most eight
// preceding story messages. Repeated projections must not refresh the first observation.
// Sparse, branch-scoped overlay. A style-only delta cannot extend the TTL of
// the first sighting. A tombstone records contrary evidence even without images.
export interface SceneLook {
  body?: string;
  extra?: string;
  name: string;
  hair: string;
  eyes: string;
  style: string;
  end?: true;
}
/** Only stable axes are eligible for a cold reference. Never carry a temporary silhouette. */
export function stableLook(x: SceneLook): SceneLook | undefined {
  const hair = new Set<string>();
  for (const atom of split(x.hair + ', ' + x.style)) {
    const parts = hairParts(tokenKey(atom));
    if (parts?.color) hair.add(parts.color);
    if (parts?.length) hair.add(parts.length + ' hair');
    if (parts?.bangs && parts.bangs.endsWith('bangs')) hair.add(parts.bangs);
  }
  if (!hair.size) return;
  const eyes = split(x.eyes).map(tokenKey).filter(t => isColorTrait(t, 'eyes')).join(', ');
  return { name: x.name, hair: [...hair].join(', '), eyes, style: '' };
}

export function readLooks(raw: unknown): SceneLook[] {
  if (!shotsEnabled() || !Array.isArray(raw)) return [];
  return raw.slice(0, 16).flatMap((v) => {
    if (
      !v ||
      typeof v.name !== 'string' ||
      !/^[\p{L}\p{N} ·._'-]{1,48}$/u.test(v.name) ||
      ![v.hair, v.eyes, v.style].every((t) => typeof t === 'string' && t.length < 160)
    )
      return [];
    return [
      {
        name: v.name,
        ...(v.end === true ? { end: true as const } : {}),
        ...(factsEnabled()
          ? {
              body: cleanProfileField('body', typeof v.body === 'string' ? v.body : ''),
              extra: cleanProfileField('extra', typeof v.extra === 'string' ? v.extra : ''),
            }
          : {}),
        hair: cleanProfileField('hair', v.hair),
        eyes: cleanProfileField('eyes', v.eyes),
        style: split(v.style)
          .filter(
            (t) =>
              (witnessesEnabled() && t === 'side ponytail') ||
              /^(?:one side up|blunt bangs|parted bangs|swept bangs|hair down)$/.test(t) ||
              (factsEnabled() && /^(?:black hair|straight hair|long hair|short hair)$/.test(t)),
          )
          .join(', '),
      },
    ];
  });
}
export function lookProfiles(entries: CharTagEntry[], looks: readonly SceneLook[]) {
  if (!shotsEnabled() || !looks.length) return entries;
  const result = [...entries];
  const names = new CharIdentityIndex(entries);
  for (const x of looks) {
    const match = names.resolve(x.name);
    if (match.kind === 'ambiguous') continue;
    const i = result.findIndex((e) => e.name === (match.kind === 'bound' ? match.name : x.name));
    const prior = result[i];
    if (!prior && !x.hair && !x.eyes && !x.style) continue;
    const entry: CharTagEntry = prior ?? {
      name: x.name,
      source: 'ai',
      provisional: true,
      raw: '',
      nl: '',
      history: [],
      desc: '',
      fields: {
        hair: x.hair,
        eyes: x.eyes,
        skin: '',
        extra: x.extra ?? '',
        body: x.body ?? '',
        fandom: '',
        sex: '',
        outfit: '',
      },
    };
    const styles = split(x.style);
    const hair = split(entry.fields.hair).filter(
      (t) =>
        !styles.some((st) =>
          st === 'blunt bangs' ? bangs.test(tokenKey(t)) : !!hairParts(tokenKey(t))?.style,
        ),
    );
    const value = styles.length
      ? {
          ...entry,
          fields: {
            ...entry.fields,
            hair: factsEnabled() ? replaceHair(entry.fields.hair, x.style) : [...hair, ...styles].join(', '),
          },
        }
      : entry;
    if (prior) result[i] = value;
    else result.push(value);
  }
  return result;
}
export function advanceLooks(
  looks: Map<string, SceneLook>,
  story: string,
  day: boolean,
  profiles: readonly CharTagEntry[],
  shots: readonly import('./protocol').ImageInsertion[] = [],
) {
  if (factsEnabled()) story = story.replace(/[“「『"][^”」』"]*[”」』"]/g, '');
  const names = new CharIdentityIndex(profiles);
  const changes: SceneLook[] = [];
  const actors = new Set([
    ...looks.keys(),
    ...profiles.map((e) => e.name),
    ...shots.flatMap((f) => f.characters.map((c) => c.name)),
  ]);
  const subjects = [
    ...new Set(
      [...actors].flatMap((n) => {
        const found = names.resolve(n);
        if (found.kind === 'ambiguous') return [];
        const key = found.kind === 'bound' ? found.name : n;
        if (
          story.includes(n) ||
          profiles.find((p) => p.name === key)?.aliases?.some((a) => story.includes(a))
        )
          return [key];
        return [];
      }),
    ),
  ];
  const entries = new Map<string, SceneLook[]>();
  for (const f of shots)
    for (const c of f.characters) {
      const match = names.resolve(c.name);
      if (match.kind === 'ambiguous') continue;
      const name = match.kind === 'bound' ? match.name : c.name;
      const mask = visibilityMask(f.tag, c.tag);
      const tags = split(c.tag);
      const style = mask.hair
        ? tags
            .map(tokenKey)
            .filter((t) => t === 'one side up' || (t === 'blunt bangs' && /戏服|造型|假发|剧组/.test(story)))
            .join(', ')
        : '';
      const draft = {
        name,
        style,
        hair: mask.hair
          ? cleanProfileField(
              'hair',
              tags.filter((t) => mask.length || !hairParts(tokenKey(t))?.length).join(', '),
            )
          : '',
        ...(factsEnabled()
          ? {
              body:
                mask.body && /full body|visible build/.test(f.tag) ? cleanProfileField('body', c.tag) : '',
              extra: mask.face ? cleanProfileField('extra', c.tag) : '',
            }
          : {}),
        eyes: mask.iris ? cleanProfileField('eyes', c.tag) : '',
      };
      if (style)
        draft.hair = split(draft.hair)
          .filter((t) => !split(style).includes(tokenKey(t)))
          .join(', ');
      const list = entries.get(name) ?? [];
      list.push(draft);
      entries.set(name, list);
    }
  const clauses = new Map<string, string[]>();
  if (factsEnabled()) {
    let subject = '';
    for (const clause of story.split(/(?<=[。；])|[，,]/)) {
      const matches = subjects.filter(
        (n) =>
          clause.includes(n) ||
          profiles
            .find((p) => p.name === n)
            ?.aliases?.some((a) => clause.includes(a) && names.resolve(a).kind === 'bound'),
      );
      if (matches.length) subject = matches.length === 1 ? matches[0] : '';
      if (witnessesEnabled() && /解下.*(?:发带|发绳)/.test(clause)) {
        const patient = matches.filter((n) => clause.slice(clause.indexOf('解下')).includes(n));
        const tied = [...looks.values()].filter((v) => /ponytail|one side up/.test(v.style));
        subject =
          patient.length === 1
            ? patient[0]
            : matches.length === 1 && !/她的|他的|对方的/.test(clause)
              ? matches[0]
              : tied.length === 1 && /她/.test(clause)
                ? tied[0].name
                : '';
      }
      if (subject && !/建议|尚未|打算|准备|没有|未卸|没卸|提到|曾经/.test(clause)) {
        const own = clauses.get(subject) ?? [];
        own.push(clause);
        clauses.set(subject, own);
      }
      if (/[。；]$/.test(clause)) subject = '';
    }
  }
  for (const name of new Set([...actors, ...entries.keys()])) {
    const old = looks.get(name);
    const scoped =
      factsEnabled() && (subjects.length || (witnessesEnabled() && clauses.has(name)))
        ? (clauses.get(name) ?? []).join('，')
        : story;
    const target =
      factsEnabled() && (subjects.length || (witnessesEnabled() && clauses.has(name)))
        ? !!scoped
        : subjects.length === 1
          ? subjects[0] === name
          : !subjects.length && entries.size === 1 && entries.has(name);
    const changed = target && /染成|剪短|发色变成|原本就是|瞳色变成/.test(scoped);
    const preserve = witnessesEnabled() && target && /仍.{0,6}(?:造型|扮相|戏服)|同一扮相/.test(scoped);
    const stylesEnd =
      (day && !preserve) ||
      (target &&
        (factsEnabled()
          ? /摘下假发|(?<!开始)(?<!正在)卸妆(?!中)|结束拍摄|换回常服|解开.{0,4}(?:头发|发绳|马尾)|披散/
          : /摘下假发|卸妆|结束拍摄|换回常服|解开.{0,4}(?:头发|发绳|马尾)|披散/
        ).test(scoped));
    const samples = entries.get(name) ?? [];
    const draft =
      samples.length && samples.every((x) => JSON.stringify(x) === JSON.stringify(samples[0]))
        ? samples[0]
        : undefined;
    const unseen = names.resolve(name).kind === 'unknown' && !old?.hair && !old?.eyes && !changed;
    const style = new Set(split(stylesEnd ? '' : (old?.style ?? '')));
    if (factsEnabled() && target && !/尚未|打算|准备|没有/.test(scoped)) {
      if (/黑长直/.test(scoped)) for (const t of ['black hair', 'long hair', 'straight hair']) style.add(t);
      if (/剪短/.test(scoped)) {
        style.delete('long hair');
        style.add('short hair');
      }
    }
    if (target && !(factsEnabled() && /没有|打算|准备/.test(scoped)) && /齐刘海/.test(scoped))
      style.add('blunt bangs');
    if (target && /解开.{0,4}(?:头发|发绳|马尾)|披散/.test(scoped)) style.add('hair down');
    else if (!stylesEnd && draft?.style && !style.has('hair down'))
      for (const t of split(draft.style)) style.add(t);
    if (witnessesEnabled() && target && !/打算|准备|尚未|没有/.test(scoped)) {
      const untie = /解(?:开|下).{0,12}(?:发带|发绳|马尾)|披散/.test(scoped);
      const side = /斜.{0,7}扎.{0,5}马尾|扎.{0,6}斜马尾|侧马尾/.test(scoped);
      if (untie || side) {
        for (const part of style) if (/hair down|ponytail|one side up/.test(part)) style.delete(part);
        style.add(untie ? 'hair down' : 'side ponytail');
      }
      if (untie && /长发/.test(scoped)) {
        style.delete('short hair');
        style.add('long hair');
      }
    }
    const next = {
      name,
      ...(factsEnabled()
        ? unseen && draft
          ? { body: draft.body, extra: draft.extra }
          : old
            ? { body: old.body, extra: old.extra }
            : {}
        : {}),
      hair: changed
        ? factsEnabled() && old?.hair && /剪短/.test(scoped)
          ? replaceHair(old.hair, 'short hair')
          : ''
        : old?.hair || (unseen ? (draft?.hair ?? '') : ''),
      eyes:
        changed && (!factsEnabled() || /瞳色变成/.test(scoped))
          ? ''
          : old?.eyes || (unseen ? (draft?.eyes ?? '') : ''),
      style: [...style].join(', '),
    };
    if (!old && !next.hair && !next.eyes && !next.style) continue;
    if (JSON.stringify(next) === JSON.stringify(old)) continue;
    looks.set(name, next);
    changes.push({
      ...next,
      ...(!unseen && !(factsEnabled() && changed) ? { hair: '', eyes: '' } : {}),
      ...(changed && !(factsEnabled() && (next.hair || next.eyes)) ? { end: true as const } : {}),
    });
  }
  return changes;
}

export function conflictsWithLook(item: PositionedCharOp, looks: readonly SceneLook[], story: string) {
  if (!shotsEnabled() || item.op.kind !== 'new' || /发色|头发|长发|短发|染成|瞳色|眼睛/.test(story))
    return false;
  const name = item.op.name,
    prior = looks.find((x) => x.name === name);
  if (!prior) return false;
  const color = (s: string, field: 'hair' | 'eyes') =>
    split(s)
      .map(tokenKey)
      .find((t) => isColorTrait(t, field));
  return (['hair', 'eyes'] as const).some((field) => {
    const a = color(prior[field], field),
      b = item.op.kind === 'new' ? color(item.op.fields[field], field) : undefined;
    return !!(a && b && a !== b);
  });
}

/** Keep independently observed axes. A new colour does not authorise a new haircut. */
function replaceHair(raw: string, overlay: string) {
  const keys = new Set(split(overlay).flatMap((x) => Object.keys(hairParts(tokenKey(x)) ?? {})));
  const keep = split(raw).flatMap((x) => {
    const parts = hairParts(tokenKey(x));
    if (!parts || !Object.keys(parts).some((k) => keys.has(k))) return [x];
    return Object.entries(parts).flatMap(([k, v]) =>
      keys.has(k) ? [] : [k === 'texture' || k === 'length' ? v + ' hair' : v],
    );
  });
  return [...new Set([...keep, ...split(overlay)])].join(', ');
}
export function alignProposal(
  item: PositionedCharOp,
  looks: readonly SceneLook[],
  text: string,
): PositionedCharOp {
  if (!factsEnabled() || item.op.kind !== 'new') return item;
  const old = looks.find((x) => !x.end && x.name === item.op.name);
  if (!old) return item;
  const fields = { ...item.op.fields };
  const subject = text.split(/[，。；]/).find((t) => t.includes(item.op.name)) ?? '';
  if (old.hair && !/染成|剪短|发色变成|原本就是/.test(subject))
    fields.hair = replaceHair(fields.hair, old.hair);
  if (old.eyes && !/瞳色变成|原本就是/.test(subject)) fields.eyes = old.eyes;
  if (old.body) fields.body = old.body;
  if (old.extra && faceMark.test(tokenKey(old.extra))) {
    const rest = split(fields.extra).filter((t) => !faceMark.test(tokenKey(t)));
    fields.extra = [...rest, old.extra].join(', ');
  }
  const changed =
    witnessesEnabled() &&
    (fields.hair !== item.op.fields.hair ||
      fields.eyes !== item.op.fields.eyes ||
      fields.body !== item.op.fields.body ||
      fields.extra !== item.op.fields.extra);
  return { ...item, op: { ...item.op, fields, ...(changed ? { nl: '' } : {}) } };
}
export function lookCollision(f: import('./protocol').ImageInsertion) {
  const views = f.characters.flatMap((c) => {
    const mask = visibilityMask(f.tag, c.tag);
    if (!mask.face || !mask.hair || (!witnessesEnabled() && !mask.iris)) return [];
    const cells: Record<string, string> = {};
    for (const t of split(c.tag)) {
      const k = tokenKey(t);
      Object.assign(cells, hairParts(k));
      if (mask.iris && isColorTrait(k, 'eyes')) cells.iris = k;
      if (faceMark.test(k)) cells.mark = k;
    }
    return [{ name: c.name, cells }];
  });
  return views.some((a, i) =>
    views.slice(i + 1).some((b) => {
      if (!a.name || a.name === b.name) return false;
      const fields = Object.keys(a.cells).filter((k) => k in b.cells);
      return fields.length >= 4 && fields.filter((k) => a.cells[k] !== b.cells[k]).length <= 1;
    }),
  );
}
