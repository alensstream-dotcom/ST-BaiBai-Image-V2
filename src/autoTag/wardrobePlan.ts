import type { CharTagEntry } from '@/state/charTags';
import { CharIdentityIndex, shortName, nameKey } from '@/state/charIdentity';
import type { TargetSegment } from './clean';
import type { ImageInsertion, ImagePlan, StoryEvent } from './protocol';
import {
  witnessesEnabled,
  projectCrop,
  periodUpper,
  shoulderView,
  uncoveredTop,
  factsEnabled,
  shotsEnabled,
  nextEnabled,
  tokenKey,
  buildMask,
} from './visibilityMask';
import {
  cleanWardrobeNote,
  transientGarment,
  emptyWardrobe,
  globalRemoval,
  garmentLayer,
  hasWardrobe,
  LAYER_ORDER,
  layerTokens,
  mergeWardrobe,
  parseOutfit,
  staleWardrobe,
  type LayerRecord,
  type Condition,
  type GarmentLayer,
  type WardrobeState,
} from './wardrobeLayers';
import {
  type Era,
  sceneEra,
  eraConflict,
  differentEra,
  outfitTransitions,
  outfitTransition,
  bedScene,
  shirtEvidence,
  incompatibleOutfit,
  invalidates,
  nonRealFrame,
  wardrobeScene,
  type ScenePoint,
} from './wardrobeScene';
import { inferBeat, type FloorEvidence } from './storyEvidence';
import { withContinuity, packEvidence, wardrobeDelta, wardrobeName, type WardrobeHistory } from './wardrobe';

interface Track {
  era?: Era;
  retired?: Set<string>;
  /** Same-floor transient bare/nude state so a follow-up close-up keeps bare shoulders instead of resurrecting pre-floor clothes. */
  bareInFloor?: boolean;
  context: string;
  home?: boolean;
  protectSocks?: boolean;
  avoidStockings?: boolean;
  bed?: boolean;
  outfit?: 'home' | 'robe' | 'costume' | 'other';
  /** Confirmed changes release only that layer's earlier veto. */
  suspended: Set<GarmentLayer>;
  epoch: number;
  removed: Set<GarmentLayer>;
  explicit: Map<GarmentLayer, string>;
  before: WardrobeState;
  patch: WardrobeState;
  corrected: Set<GarmentLayer>;
  correctedConditions: Set<Condition>;
  changing: Set<GarmentLayer>;
  /** 混合世界线中，只有最后一个非现实段落之后点名换过的层可采纳无段号摘要。 */
  resumed: Set<GarmentLayer>;
  real: boolean;
  reset: boolean;
}

const narrativeLayers: Record<GarmentLayer, RegExp> = {
  outer: /外套|风衣|大衣|夹克|开衫|西装|披风|\b(?:coat|jacket|blazer|cardigan)\b/i,
  dress: /连衣裙|长袍|礼服|睡衣|浴袍|泳装|婚纱|旗袍|\b(?:dress|gown|pajamas|swimsuit|robe)\b/i,
  top: /衬[衣衫]|上衣|毛衣|短袖|卫衣|T恤|背心|\b(?:shirt|blouse|sweater|top)\b/i,
  bottom: /(?<!连衣)裙|(?<!内)裤|\b(?:pants|trousers|skirt|jeans|shorts)\b/i,
  legwear: /袜|丝袜|\b(?:socks|tights|stockings)\b/i,
  footwear: /鞋|靴|\b(?:shoes|boots|sneakers|heels)\b/i,
  innerwear: /内衣|内裤|胸罩|\b(?:underwear|bra|panties)\b/i,
  accessory: /眼镜|围巾|手套|帽|领带|项链|\b(?:glasses|hat|scarf|gloves|tie)\b/i,
};
const absent: Record<GarmentLayer, string> = {
  outer: 'no jacket', dress: 'dress removed', top: 'shirt removed', bottom: 'bottoms removed',
  innerwear: 'underwear removed', legwear: 'no socks', footwear: 'no shoes', accessory: 'accessory removed',
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const stateOf = (track: Track) => mergeWardrobe(track.before, track.patch);

/** 文中的长名占用完整位置，不能把同一处“林雪”再算作另一个人“雪”。 */
function mentionedActors(text: string, spellings: readonly string[], names: CharIdentityIndex): Set<string> {
  const targets = new Set<string>();
  let rest = nameKey(text);
  for (const spelling of spellings) {
    if (!rest.includes(spelling)) continue;
    const found = names.resolve(spelling);
    targets.add(found.kind === 'bound' ? found.name : '');
    rest = rest.replaceAll(spelling, '\n');
  }
  return targets;
}

function suspend(track: Track, layer: GarmentLayer) {
  track.suspended.add(layer);
  track.explicit.delete(layer);
  track.corrected.delete(layer);
  track.changing.delete(layer);
  track.patch.layers[layer] = { state: 'stale', tags: [], conditions: {} };
}
/** Match a wearing predicate to its clause, independently of nearby observers. */
export function clothingSubjects(text: string, spellings: readonly string[], names: CharIdentityIndex) {
  const byName = new Map<string, string>();
  let subject: string[] = [];
  for (const clause of text.split(/(?<=[。；;])|[，,]/)) {
    if (!clause) continue;
    const verb = outfitTransition(clause)
      ? witnessesEnabled()
        ? clause.search(/已(?:经)?不是|换|穿|披|裹|围|解开|扣|敞开|脱|更衣/)
        : clause.search(/换|穿|披|裹|解开|扣|敞开|脱|更衣/)
      : clause.search(
          /换上|换好|去换装|上车换装|开始换装|完成换装|穿[了上着回好]|摘下|摘掉|脱[下掉去]|身穿|一件紧身短袖|披上|戴上/,
        );
    if (shotsEnabled() && /穿了起来|穿上它/.test(clause) && /睡袍|浴袍/.test(text)) {
      const owner = [...mentionedActors(clause, spellings, names)].filter(Boolean);
      const item = text
        .slice(0, text.indexOf(clause))
        .match(/(?:睡袍|浴袍)/g)
        ?.at(-1);
      if (item && owner.length === 1) {
        // An indirect "put it on" retains the legacy coarse descriptor. Only
        // a named wear predicate is strong enough to choose the new form.
        byName.set(owner[0], witnessesEnabled() && item === '睡袍' ? item + '，' + clause : '穿上' + item);
        continue;
      }
    }
    if (verb < 0 || /为何不|怎么不|没有|不去|正要|别去/.test(clause)) {
      subject = [];
      continue;
    }
    const prefix = clause.slice(0, verb);
    const refs = [...mentionedActors(prefix, spellings, names)].filter(Boolean);
    const last = refs.sort((x, y) => prefix.lastIndexOf(y) - prefix.lastIndexOf(x))[0];
    const group = /去换装|上车换装|一起|都/.test(clause);
    // Comma-coordinated garments can share the same subject, never across sentence boundaries.
    subject = refs.length
      ? group
        ? refs
        : [last]
      : /^(?:又|再|并|随后)?(?:换|穿|披|戴|摘|脱)/.test(clause)
        ? subject
        : [];
    for (const ref of subject) byName.set(ref, [byName.get(ref), clause].filter(Boolean).join('，'));
    if (/[。；;]$/.test(clause)) subject = [];
  }
  return byName;
}
function resetTrack(track: Track) {
  track.suspended.clear();
  track.explicit.clear();
  track.removed.clear();
  track.patch = staleWardrobe();
  track.reset = true;
  track.outfit = undefined;
  track.corrected.clear();
  track.correctedConditions.clear();
  track.changing.clear();
  track.resumed.clear();
  track.real = false;
  track.bed = track.home = track.protectSocks = track.avoidStockings = false;
}

function enterEra(track: Track, next: Era) {
  const state = stateOf(track);
  if (hasWardrobe(state) && eraConflict(state, next, track.era)) {
    track.retired = new Set(Object.values(state.layers).flatMap(item => item.tags.map(tokenKey)));
    resetTrack(track);
  }
  if (next !== 'period' || !track.era || track.era === 'modern') track.era = next;
}

function advance(track: Track, point: ScenePoint, targeted: boolean): void {
  if (invalidates(point, stateOf(track))) resetTrack(track);
  if (point.day || point.publicScene) track.bed = false;
  if (!targeted) return;
  if (bedScene(point.text)) track.bed = true;
  if (!point.change) return;
  track.bed = false;
  const transfer = outfitTransition(point.narrative);
  if (transfer?.kind === 'ensemble' || transfer?.kind === 'robe') {
    track.epoch++;
    track.outfit =
      transfer.kind === 'robe'
        ? 'robe'
        : /家居服|居家服|睡衣/.test(point.narrative)
          ? 'home'
          : /戏服/.test(point.narrative)
            ? 'costume'
            : 'other';
    for (const layer of ['outer', 'dress', 'top', 'bottom'] as const) {
      if (!track.removed.has(layer)) suspend(track, layer);
    }
    if (witnessesEnabled()) {
      const acc = stateOf(track).layers.accessory;
      if (acc?.state === 'set') {
        const tags = acc.tags.filter((x) => !/\b(?:tie|necktie|bowtie|hat|cap)\b/i.test(x));
        if (tags.length !== acc.tags.length) {
          track.patch.layers.accessory = { state: tags.length ? 'set' : 'stale', tags, conditions: {} };
          track.corrected.add('accessory');
        }
      }
    }
    if (transfer.kind === 'robe') {
      track.explicit.set('dress', transfer.garment);
      track.removed.delete('dress');
      track.suspended.delete('dress');
      track.changing.add('dress');
    }
    return;
  }
  if (transfer?.kind === 'outer') {
    const coat = stateOf(track).layers.outer;
    if (coat?.state === 'set') {
      const fit = transfer.fit ?? coat.fit,
        closure = transfer.closure ?? coat.closure;
      const plain = coat.tags[0]
        .replace(/\b(?:draped|partially buttoned|open|unbuttoned|closed|buttoned|zipped|unzipped)\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
      const tag = [
        fit === 'draped' ? 'draped' : '',
        closure === 'partial' ? 'partially buttoned' : closure === 'closed' ? 'buttoned' : closure,
        plain,
      ]
        .filter(Boolean)
        .join(' ');
      track.patch.layers.outer = {
        ...coat,
        fit,
        closure,
        tags: [tag, ...coat.tags.slice(1)],
        conditions: { ...coat.conditions, open: closure === 'open' ? tag : null },
      };
      track.corrected.add('outer');
      track.explicit.set('outer', tag);
      return;
    }
  }
  if (transfer?.kind === 'bottom') {
    track.changing.add('bottom');
    track.patch.layers.bottom = { state: 'stale', tags: [], conditions: {} };
    track.corrected.delete('bottom');
    track.suspended.delete('bottom');
    return;
  }
  const text = point.narrative;
  if (nextEnabled()) {
    if (/摘(?:下|掉).{0,4}(帽子|眼镜|围巾|项链)/.test(text)) {
      const old = stateOf(track).layers.accessory;
      const key = /帽子/.test(text)
        ? /hat|cap|beret/
        : /眼镜/.test(text)
          ? /glasses/
          : /围巾/.test(text)
            ? /scarf/
            : /necklace/;
      if (old?.state === 'set' && old.tags.some((t) => key.test(t))) {
        const rest = old.tags.filter((t) => !key.test(t));
        track.patch.layers.accessory = rest.length
          ? { ...old, tags: rest }
          : { state: 'cleared', tags: ['accessory removed'], conditions: {} };
        track.corrected.add('accessory');
        return;
      }
    }
    const ensemble = /(?:换上|穿了?|身穿).{0,10}皮衣|(?:去|上车|已经|完成|开始)换装|换好(?:了)?衣服/.test(
      text,
    );
    if (ensemble) {
      track.outfit = undefined;
      track.epoch++;
      for (const layer of ['outer', 'dress', 'top', 'bottom'] as const) {
        if (!track.removed.has(layer)) suspend(track, layer);
      }
      const leather = text.match(/(红|黑|白|蓝|棕)色?(?:紧身)?皮衣/);
      if (leather) {
        const colors: Record<string, string> = {
          红: 'red',
          黑: 'black',
          白: 'white',
          蓝: 'blue',
          棕: 'brown',
        };
        track.explicit.set('outer', colors[leather[1]] + ' leather jacket');
        track.suspended.delete('outer');
        track.changing.add('outer');
        track.removed.delete('outer');
      }
      return;
    }
    if (
      (shirtEvidence(text) || /紧身短袖/.test(text)) &&
      !/敞开|外套|西装|披着|仍穿/.test(text) &&
      stateOf(track).layers.outer?.state === 'set'
    )
      suspend(track, 'outer');
  }
  const layers = LAYER_ORDER.filter(k => narrativeLayers[k].test(point.narrative));
  for (const layer of layers) track.resumed.add(layer);
  const takeOff = /脱(?:下|掉|去|了)|摘(?:下|掉)|取下|took off|removed|takes? off/i.test(point.narrative);
  const changing = /换|穿着|穿衣|身穿|一件|穿上|穿回|穿好|穿了|披上|戴上|put on|changed|switched/i.test(
    point.narrative,
  );
  if (!layers.length && changing && /穿衣服|换装|换衣|换.{0,6}(?:衣服|一套|衣裳)|changed clothes/i.test(text)) {
    for (const k of LAYER_ORDER) {
      const old = stateOf(track).layers[k];
      if (track.removed.has(k) || (old?.state === 'cleared' && old.tags.some((t) => !globalRemoval(t)))) continue;
      if (old?.state === 'cleared' && old.tags.some(globalRemoval)) {
        track.patch.layers[k] = { state: 'stale', tags: [], conditions: {} };
      }
      layers.push(k);
      track.resumed.add(k);
    }
  }
  if (changing && layers.includes('top')) {
    track.explicit.delete('top');
    const shirt = shirtEvidence(text);
    if (shirt) track.explicit.set('top', shirt);
  }
  if (layers.includes('dress') && changing) layers.push('top', 'bottom');
  if ((layers.includes('top') || layers.includes('bottom')) && changing) layers.push('dress');
  for (const layer of layers) {
    track.suspended.delete(layer);
    track.corrected.delete(layer);
    if (changing) track.removed.delete(layer);
    track.changing.add(layer);
    if (takeOff && !changing && (layers.length === 1 || /鞋袜|袜子和鞋|鞋和袜子|shoes and socks/i.test(point.narrative))) {
      track.removed.add(layer);
      track.explicit.delete(layer);
      track.patch.layers[layer] = { state: 'cleared', tags: [absent[layer]], conditions: {} };
      track.corrected.add(layer);
    } else if (changing && narrativeLayers[layer].test(point.narrative)) {
      // 发生换装但没有画面证据，等待楼末声明，不沿用前一个游标的同层。
      track.patch.layers[layer] = { state: 'stale', tags: [], conditions: {} };
    }
  }
  if (/擦干|洗净|擦掉|擦去/.test(point.narrative)) track.correctedConditions.clear();
  if (/擦(?:干|去|掉).{0,4}泪/.test(point.narrative)) {
    track.patch.conditions.tearTrail = null;
    track.correctedConditions.add('tearTrail');
  }
}

function eventLayer(raw: string): GarmentLayer | undefined {
  const key = tokenKey(raw);
  return LAYER_ORDER.find(layer => layer === key) ?? garmentLayer(key);
}

/** 只消费能解析成已知衣物或物理状态的事件。持有衣物不等于穿上它。 */
function applyEvent(track: Track, event: StoryEvent): void {
  const { op, value, what } = event;
  const subject = what ?? value ?? '';
  if (transientGarment(subject) || (value && transientGarment(value))) return;
  const layer = eventLayer(subject);
  const patch = emptyWardrobe();
  if (op === 'takeOff' || op === 'handoff') {
    if (!layer) return;
    const removal = parseOutfit(subject + ' removed').layers[layer];
    patch.layers[layer] = removal?.state === 'cleared' ? removal :
      { state: 'cleared', tags: [absent[layer]], conditions: {} };
  } else if (op === 'wear') {
    const garment = value && eventLayer(value) ? value : subject;
    if (!garmentLayer(garment) || garment.includes(',')) return;
    const item = parseOutfit(garment);
    const target = garmentLayer(garment)!;
    if (item.layers[target]?.state !== 'set' || (layer && target !== layer)) return;
    patch.layers[target] = item.layers[target];
  } else if (op === 'condition' || op === 'break') {
    const word = op === 'break' ? 'torn' : (value ?? what ?? '').replace(/^tearTrail$/, 'tear trails');
    if (!word || word.includes(',')) return;
    if (layer) {
      const worn = stateOf(track).layers[layer];
      if (worn?.state !== 'set') return;
      const changed = parseOutfit(word + ' ' + worn.tags[0]).layers[layer];
      if (!changed || !Object.keys(changed.conditions).length) return;
      patch.layers[layer] = changed;
    } else if (op === 'condition') {
      patch.conditions = parseOutfit(word).conditions;
      for (const k of Object.keys(patch.conditions) as Condition[]) track.correctedConditions.add(k);
    }
  }
  for (const key of LAYER_ORDER) {
    if (patch.layers[key]) {
      track.suspended.delete(key);
      track.explicit.delete(key);
      if (patch.layers[key]?.state === 'cleared') track.removed.add(key);
      else track.removed.delete(key);
    }
    if (!patch.layers[key]) continue;
    track.changing.delete(key);
    track.corrected.add(key);
  }
  track.patch = mergeWardrobe(track.patch, patch);
}

/** 只改已知可见的衣物原子。内层、饰品、遮挡及任何显式修饰都不猜。 */
// Never let a fallback or a slightly reworded floor summary overwrite a
// positive change of outfit. A new, explicit wear event releases that layer.
function outdated(track:Track, layer:GarmentLayer, tags:string[]) {
  if(!shotsEnabled() || track.changing.has(layer))return false;
  const text=tags.join(' ').toLowerCase();
  const robe=track.outfit==='robe'||(!track.reset && !track.outfit &&
    track.before.layers.dress?.tags.some(t=>/\b(?:bathrobe|wrapped towel|nightgown)\b/i.test(t)));
  if(robe && (layer==='outer'||layer==='top'||layer==='bottom')) return true;
  if(robe && layer==='dress')return /school|uniform|blazer/.test(text);
  if(track.outfit==='home')return /\b(?:trench coat|overcoat|school|blazer|jeans|uniform|business suit)\b/.test(text);
  return false;
}
function projectVisible(
  base: string,
  tag: string,
  track: Track,
  observed: WardrobeState,
  revised: Set<GarmentLayer>,
  veto: readonly GarmentLayer[] = [],
): string {
  const mask = buildMask(base, tag);
  const active = stateOf(track);
  const remove = new Set<string>();
  const add: string[] = [];
  const view = tokenKey(base + ', ' + tag);
  if (mask.face && shoulderView(view) && /\b(?:portrait|close[ -]?up)\b/.test(view)) {
    const upper = ['outer', 'dress', 'top'] as const;
    const shown = upper.some(k => observed.layers[k]?.state === 'set');
    if (!shown && !tag.split(',').some(t => uncoveredTop.test(tokenKey(t)))) {
      if (track.bareInFloor && !veto.includes('top')) {
        add.push('bare shoulders');
      } else {
        for (const k of upper) {
          if (veto.includes(k) || track.suspended.has(k) || track.changing.has(k) || mask.modifiers.has(k)) continue;
          const item = active.layers[k];
          if (item?.state !== 'set') continue;
          const core = item.tags.find(t => periodUpper.test(tokenKey(t)));
          if (core) add.push(core);
          break;
        }
        if (!add.length && !veto.includes('top') && !upper.some(k => active.layers[k]?.state === 'set') &&
            active.layers.top?.tags.some(t => uncoveredTop.test(tokenKey(t))))
          add.push('bare shoulders');
      }
    }
  }
  for (const layer of LAYER_ORDER) {
    if (nextEnabled() && veto.includes(layer)) continue;
    if (
      factsEnabled() &&
      layer === 'accessory' &&
      active.layers.accessory?.tags.includes('face mask') &&
      mask.face &&
      !observed.layers.accessory?.tags.includes('face mask')
    )
      add.push('face mask');
    if (witnessesEnabled() && track.home && layer === 'footwear' && !/鞋|靴/.test(track.context)) continue;
    if (track.bed && (layer === 'outer' || layer === 'footwear')) continue;
    const old = active.layers[layer];
    const shown = observed.layers[layer];
    const rights = mask.cells.get(layer)!;
    if (
      witnessesEnabled() &&
      layer === 'innerwear' &&
      /wrap robe|wrapped towel|bathrobe/.test(
        track.explicit.get('dress') ?? active.layers.dress?.form ?? active.layers.dress?.tags.join(' ') ?? '',
      ) &&
      !/open robe|open bathrobe/.test(tag)
    ) {
      for (const v of shown?.tags ?? []) remove.add(tokenKey(v));
      delete observed.layers[layer];
      continue;
    }
    const explicit = track.explicit.get(layer);
    if (shown?.state === 'set' && !explicit && outdated(track, layer, shown.tags)) {
      if (rights.removeConflict) for (const word of shown.tags) remove.add(tokenKey(word));
      delete observed.layers[layer];
      continue;
    }
    if (
      shotsEnabled() &&
      layer === 'outer' &&
      observed.layers.dress?.tags.some((t) => /\b(?:bathrobe|nightgown|wrapped towel)\b/i.test(t)) &&
      !shown
    )
      continue;
    if (nextEnabled() && track.suspended.has(layer) && shown?.state === 'set') {
      if (same(track.before.layers[layer], shown) && (!revised.has(layer) || shotsEnabled())) {
        if (rights.removeConflict) for (const word of shown.tags) remove.add(tokenKey(word));
        delete observed.layers[layer];
        continue;
      }
      if (rights.observe) {
        track.suspended.delete(layer);
        track.resumed.add(layer);
      }
    }
    const matches =
      explicit &&
      shown?.tags.some((t) =>
        explicit
          .split(' ')
          .every(
            (atom) =>
              tokenKey(t).split(' ').includes(atom) ||
              (nextEnabled() && atom === 'jacket' && /leather (?:suit|outfit)/.test(t)),
          ),
      );
    if (
      matches &&
      shown &&
      !shown.conditions.rolled &&
      (!nextEnabled() || !track.explicit.get(layer)?.includes('leather'))
    )
      track.explicit.set(layer, shown.tags[0]);
    if (
      nextEnabled() &&
      layer === 'bottom' &&
      /(?:sitting at (?:a )?table|behind (?:the )?(?:desk|table))/.test(tag) &&
      /medium shot/.test(base) &&
      !shown
    )
      continue;
    if (explicit && rights.fill && (!matches || shown?.conditions.rolled)) {
      for (const t of shown?.tags ?? []) remove.add(tokenKey(t));
      add.push(explicit);
      delete observed.layers[layer];
      continue;
    }
    if (revised.has(layer) && !explicit) continue;
    if (mask.exemptLayers.has(layer) || mask.modifiers.has(layer)) {
      // 裁切造成的不可见层不能从推测性帧词更新。显式状态和核验补丁仍是证据。
      if (shown?.state === 'set' && !mask.modifiers.has(layer) && !Object.keys(shown.conditions).length &&
        !rights.observe && (!old || !same(old, shown))) delete observed.layers[layer];
      continue;
    }
    if (!rights.fill || track.changing.has(layer) || !old) continue;
    const closureOnly =
      shotsEnabled() &&
      layer === 'outer' &&
      old.state === 'set' &&
      !!(old.fit || old.closure) &&
      shown?.closure &&
      Object.keys(shown.conditions).every((k) => k === 'open');
    if (shown?.state === 'cleared' || (shown && Object.keys(shown.conditions).length && !closureOnly))
      continue;
    if (
      layer === 'top' &&
      !(factsEnabled() && (observed.layers.outer?.closure ?? active.layers.outer?.closure) === 'open') &&
      (active.layers.outer?.state === 'set' || observed.layers.outer?.state === 'set')
    )
      continue;
    if (layer === 'dress' && (observed.layers.top || observed.layers.bottom)) continue;
    if ((layer === 'top' || layer === 'bottom') && observed.layers.dress) continue;
    if (old.state === 'stale' || (old.state === 'cleared' && !old.tags.length)) continue;
    if (old.state === 'cleared') {
      if (shown) for (const atom of shown.tags) remove.add(tokenKey(atom));
      delete observed.layers[layer];
      continue;
    }
    if (shown && same(old, shown)) continue;
    if (shown) {
      // 普通连续帧同类服装换色。穿脱动作、核验结果、材质状态均在前面豁免。
      if (garmentLayer(shown.tags[0]) !== layer || garmentLayer(old.tags[0]) !== layer) continue;
      for (const atom of shown.tags) remove.add(tokenKey(atom));
      delete observed.layers[layer];
      track.corrected.add(layer);
    }
    add.push(...layerTokens(old));
  }
  if (!remove.size && !add.length) return tag;
  const keep = tag.split(',').map(t => t.trim()).filter(t => t && !remove.has(tokenKey(t)));
  const seen = new Set(keep.map(tokenKey));
  for (const atom of add) {
    if (!seen.has(tokenKey(atom))) keep.push(atom);
    seen.add(tokenKey(atom));
  }
  return keep.join(', ') || tag;
}

function observe(track: Track, frame: ImageInsertion, index: number, original?: ImageInsertion) {
  const actor = frame.characters[index];
  if (shotsEnabled()) actor.tag = cleanWardrobeNote(actor.tag);
  actor.tag = eligibleAtoms(actor.tag, track);
  const after = parseOutfit(actor.tag);
  // Explicit nulls retire any legacy motion conditions while keeping the worn item.
  if (actor.tag.split(',').some(transientGarment)) {
    const active = stateOf(track);
    for (const [layer, marks] of buildMask(frame.tag, actor.tag).modifiers) {
      const worn = active.layers[layer];
      if (after.layers[layer] || worn?.state !== 'set') continue;
      const conditions = { ...worn.conditions };
      if (marks.has('lifted')) conditions.lifted = null;
      if (marks.has('lowered')) conditions.lowered = null;
      if (marks.has('lifted') || marks.has('lowered')) after.layers[layer] = { ...worn, conditions };
    }
  }
  if (
    factsEnabled() &&
    track.suspended.has('footwear') &&
    track.outfit &&
    after.layers.footwear?.state === 'set'
  ) {
    const inactive = after.layers.footwear.tags;
    if (inactive.some((t) => /boots?|heels?|sneakers?/i.test(t)))
      actor.tag = actor.tag
        .split(',')
        .filter((t) => !inactive.includes(t.trim()))
        .join(',');
    delete after.layers.footwear;
  }
  const hasUpperSet = (['outer', 'dress', 'top'] as const).some(k => after.layers[k]?.state === 'set');
  if (hasUpperSet) track.bareInFloor = false;
  else if (actor.tag.split(',').some(t => uncoveredTop.test(tokenKey(t)))) track.bareInFloor = true;
  for (const layer of LAYER_ORDER) {
    if (after.layers[layer]?.tags.some(globalRemoval)) delete after.layers[layer];
  }
  const old = original?.characters[index];
  const before = old && old.tag !== actor.tag ? parseOutfit(old.tag) : after;
  const revised = new Set<GarmentLayer>();
  for (const layer of LAYER_ORDER) {
    if (same(before.layers[layer], after.layers[layer])) continue;
    revised.add(layer);
    track.corrected.add(layer);
    const fixed = after.layers[layer];
    if (fixed?.state === 'set') {
      // 明确修掉的附着状态也要写回，否则回放同一件衣物时又会继承旧污渍。
      for (const key of Object.keys(before.layers[layer]?.conditions ?? {}) as Condition[]) {
        if (fixed.conditions[key] === undefined) fixed.conditions[key] = null;
      }
    }
    // 修正为省略不代表脱掉。只撤回被否决的候选，不制造显式脱衣。
    if (!after.layers[layer] && same(track.patch.layers[layer], before.layers[layer])) delete track.patch.layers[layer];
  }
  const keys = Object.keys({ ...before.conditions, ...after.conditions }) as Condition[];
  for (const key of keys) {
    if (before.conditions[key] !== after.conditions[key]) {
      track.correctedConditions.add(key);
      if (after.conditions[key] === undefined) after.conditions[key] = null;
    } else if (track.correctedConditions.has(key)) delete after.conditions[key];
  }
  if (track.reset) {
    // 新场合模型若原样复述旧睡衣、湿衣，不能用这帧把刚作废的层再激活。
    for (const layer of LAYER_ORDER) {
      const item = after.layers[layer];
      if (!item || revised.has(layer) || track.changing.has(layer)) continue;
      if (same(track.before.layers[layer], item) && incompatibleOutfit({ layers: { [layer]: item }, conditions: {} })) {
        delete after.layers[layer];
      }
    }
    for (const key of keys) {
      if (after.conditions[key] === track.before.conditions[key] && !track.correctedConditions.has(key)) {
        delete after.conditions[key];
      }
    }
  }
  actor.tag = projectVisible(frame.tag, actor.tag, track, after, revised, actor.suppressHistory);
  for (const layer of LAYER_ORDER) {
    const item = after.layers[layer];
    if (item?.state === 'cleared' || (item && Object.keys(item.conditions).length)) track.corrected.add(layer);
    else if (track.corrected.has(layer) && !revised.has(layer)) delete after.layers[layer];
    if (item) track.changing.delete(layer);
  }
  track.patch = mergeWardrobe(track.patch, after);
  track.real = true;
}

export interface WardrobePlanInput {
  history: WardrobeHistory;
  profiles: readonly CharTagEntry[];
  segments: readonly TargetSegment[];
  plan: ImagePlan;
  original?: readonly ImageInsertion[];
  swipe: number;
  tape?: Pick<ReturnType<typeof wardrobeScene>,'points'|'mixed'|'continuing'>;
}

/** 按段号推进，先处理转场，再应用同段最终帧，最后合并没有更强证据的楼末值。 */
export function reconcileWardrobe({ history, profiles, segments, plan, original, swipe, tape }: WardrobePlanInput) {
  const names = new CharIdentityIndex(profiles);
  const scene = tape ?? wardrobeScene(segments, history.continuing, plan.events);
  const tracks = new Map<string, Track>();
  const proposals = new Map<string, WardrobeState>();
  const ensure = (raw: string) => {
    const name = wardrobeName(names, raw);
    if (name && !tracks.has(name))
      tracks.set(name, {
        context: '',
        era: history.era,
        epoch: 0,
        suspended: new Set(),
        removed: new Set(),
        explicit: new Map(),
        before: emptyWardrobe(),
        patch: emptyWardrobe(),
        corrected: new Set(),
        correctedConditions: new Set(),
        changing: new Set(),
        resumed: new Set(),
        real: false,
        reset: false,
      });
    return name;
  };
  for (const entry of history.entries) {
    const name = ensure(entry.name);
    if (name) tracks.get(name)!.before = entry.state;
  }
  for(const profile of profiles)if(scene.points.some(p=>!p.away&&p.change&&
    [profile.name,...profile.aliases??[]].some(n=>p.narrative.includes(n))))ensure(profile.name);
  for (const event of plan.events ?? []) if (event.who) ensure(event.who);
  for (const [key, text] of Object.entries(plan.wardrobe ?? {})) {
    const name = ensure(key);
    if (!name) continue;
    // 先按层筛选现实证据，再做连衣裙互斥。旧照中的裙子不能提前抹掉现实的衬衫。
    const proposed = proposals.get(name) ?? emptyWardrobe();
    const parsed = parseOutfit(text);
    Object.assign(proposed.layers, parsed.layers);
    Object.assign(proposed.conditions, parsed.conditions);
    proposals.set(name, proposed);
  }
  const frames = new Map<number, number[]>();
  for (const [index, image] of plan.images.entries()) {
    for (const c of image.characters) ensure(c.name);
    const list = frames.get(image.sourceLine) ?? [];
    list.push(index);
    frames.set(image.sourceLine, list);
  }
  if (factsEnabled() && !original) plan.images.forEach(projectCrop);
  if (factsEnabled())
    for (const point of scene.points) {
      if (point.away) continue;
      const subject = point.narrative.match(/(?:连|脱下|脱掉)([\p{Script=Han}]{1,4})的袜/u)?.[1];
      if (
        subject &&
        names.resolve(subject).kind === 'unknown' &&
        !/这个|那个|自己|对方|她|他|别人/.test(subject)
      )
        ensure(subject);
    }
  const changes = new Map<string, WardrobeState>();
  if (plan.world === 'nonreal') return wardrobeDelta(changes, swipe);
  const spellings = [...new Set([...tracks.keys(), ...profiles.flatMap(p => p.aliases ?? []),
    ...[...tracks.keys()].map(shortName).filter((s): s is string => !!s)]
    .map(nameKey).filter(Boolean))].sort((a, b) => b.length - a.length);
  let isolated = scene.mixed;
  let reset: 'day' | 'public' | undefined;
  // Only expand paragraphs with an observed early beat. The final unillustrated
  // tail still runs, so that the end-of-floor ledger follows the story.
  function* moments() {
    for (const point of scene.points) {
      const indices = frames.get(point.line) ?? [];
      if (!nextEnabled() || !indices.length || point.away || !point.beats?.length) {
        yield { point, indices };
        continue;
      }
      const last = point.beats.length - 1;
      const assigned = indices.map((i) => inferBeat(point, original?.[i] ?? plan.images[i]));
      if (assigned.every((b) => b === last)) {
        yield { point, indices };
        continue;
      }
      const id = plan.images[indices[0]].position;
      let start = 0;
      for (const beat of [...new Set([...assigned, last])].sort((a, b) => a - b)) {
        const end = point.beats[beat].end;
        const text = point.text.slice(start, end);
        start = end;
        const events = point.events.filter((e) => (e.q ? text.includes(e.q) : beat === last));
        const part = wardrobeScene([{ id, text, sourceLine: point.line }], false, events).points[0];
        yield { point: part, indices: indices.filter((_, i) => assigned[i] === beat) };
      }
    }
  }
  let sequence = 0;
  // Unowned descriptions are pending for one adjacent real paragraph only.
  let pendingRobe = false,
    pendingLegs = false;
  let observer: string | undefined;
  for (const { point: sourcePoint, indices } of moments()) {
    const point = { ...sourcePoint };
    if (witnessesEnabled()) {
      if (point.away || point.day) pendingRobe = pendingLegs = false;
      const text = point.narrative;
      const owners = [...mentionedActors(text, spellings, names)].filter(Boolean);
      const target = owners.length === 1 ? tracks.get(owners[0]) : undefined;
      if (target && pendingRobe && /穿好|穿上|穿了起来/.test(text) && !/没|未|想|准备/.test(text)) {
        point.narrative = text.replace(/穿好|穿上|穿了起来/, '穿好内层和睡袍');
        point.change = true;
      }
      if (
        target &&
        owners[0] !== observer &&
        pendingLegs &&
        /停在.{0,5}面前|来人是|走到.{0,5}面前/.test(text)
      ) {
        target.patch.layers.legwear = { state: 'set', tags: ['black long stockings'], conditions: {} };
        target.corrected.add('legwear');
      }
      pendingLegs = !point.away && /(?:看到|看见|望见).{0,12}腿.{0,6}长筒黑丝/.test(text);
      observer = pendingLegs ? owners[0] : undefined;
      pendingRobe = !point.away && /床上.{0,12}内层.{0,4}睡袍/.test(text);
    }
    const real = indices.filter(
      (i) => !nonRealFrame(plan.images[i]) && !(original?.[i] && nonRealFrame(original[i])),
    );
    if (point.away || real.length !== indices.length) {
      isolated = true;
      for (const track of tracks.values()) track.resumed.clear();
      if (point.away || !real.length) continue;
    }
    if (!point.keepOutfit) {
      const scene = sceneEra(point.narrative);
      const byActor = new Map<string, Era>();
      for (const i of real) {
        const frame = plan.images[i];
        for (const actor of frame.characters) {
          const cue = sceneEra(frame.tag) ?? sceneEra(actor.tag);
          if (cue) byActor.set(wardrobeName(names, actor.name), cue);
        }
      }
      for (const [name, track] of tracks) {
        const cue = scene ?? byActor.get(name);
        if (cue) enterEra(track, cue);
      }
    }
    if (point.day || point.publicScene || point.change || bedScene(point.text)) {
      if (point.day || point.publicScene) {
        for (const track of tracks.values()) track.bareInFloor = false;
      }
      if (point.day && !point.keepOutfit) reset = 'day';
      else if (point.publicScene && !point.keepOutfit && !reset) reset = 'public';
      const named = mentionedActors(point.narrative, spellings, names);
      // A named off-screen subject must not fall back to the only on-screen actor.
      if (
        !named.size &&
        /^(?!她|他|我|你|自己|这时|随后|然后|忽然)[\p{Script=Han}]{2,4}(?=换上|穿上|穿着|脱掉|脱下|摘下)/u.test(
          point.narrative,
        )
      )
        named.add('');
      // A named exception to a day boundary is local. Reset the whole
      // domain before replaying explicit exceptions, even beyond 32 actors.
      const localKeep = shotsEnabled() && point.day && point.keepOutfit && named.size > 0 && tracks.size > 1;
      if (localKeep) reset = 'day';
      const clauses = nextEnabled()
        ? clothingSubjects(point.narrative, spellings, names)
        : new Map<string, string>();
      const cast = new Set(
        real.flatMap((i) => plan.images[i].characters.map((c) => wardrobeName(names, c.name))),
      );
      for (const [name, track] of tracks) {
        const unresolved =
          outfitTransition(point.narrative) &&
          !named.size &&
          (tracks.size > 1 || /别人|有人|另一人|旁人|另一个|其余人/.test(point.narrative));
        const targets = unresolved
          ? false
          : named.size
            ? named.size === 1 && named.has(name)
            : cast.size
              ? cast.size === 1 && cast.has(name)
              : tracks.size === 1 ||
                (!outfitTransition(point.narrative) && proposals.size === 1 && proposals.has(name));
        const clause = clauses.get(name);
        if (localKeep) {
          const saved = stateOf(track);
          advance(track, { ...point, keepOutfit: false }, false);
          if (named.has(name)) {
            const kept = LAYER_ORDER.filter((k) => narrativeLayers[k].test(point.narrative));
            for (const layer of kept.length ? kept : LAYER_ORDER) {
              const row = saved.layers[layer];
              if (row?.state === 'set') track.patch.layers[layer] = row;
            }
          }
          continue;
        }
        if (
          factsEnabled() &&
          /袜子都脱|脱下.{1,6}的袜|未穿袖|没扣|建议.*短袖/.test(point.narrative) &&
          !point.day
        )
          continue;
        advance(track, clause ? { ...point, narrative: clause } : point, clauses.size ? !!clause : targets);
      }
    }
    for (const event of point.events) {
      if (!event.who || event.op === 'world' || event.op === 'scene') continue;
      const name = wardrobeName(names, event.who);
      const track = tracks.get(name);
      if (!track) continue;
      if (event.op === 'handoff') {
        const to = wardrobeName(names, event.to ?? '');
        if (!to || to === name) continue;
      }
      applyEvent(track, event);
    }
    // Siblings at the same cursor never see each other's observations.
    if (factsEnabled()) garmentFacts(point, tracks, names, spellings, ++sequence, !!tape);
    const common = new Map<string,Track>();
    const seenAtPoint = new Map<string,Track[]>();
    for (const i of real) {
      const frame = plan.images[i];
      const actors = frame.characters.map(c => wardrobeName(names, c.name));
      actors.forEach((name, j) => {
        if (!name || actors.indexOf(name) !== actors.lastIndexOf(name)) return;
        const base = tracks.get(name)!;
        if (real.length === 1) {
          observe(base, frame, j, original?.[i]);
          return;
        }
        common.set(name, base);
        const draft: Track = {
          ...base,
          ...(nextEnabled()
            ? {
                explicit: new Map(base.explicit),
                removed: new Set(base.removed),
                resumed: new Set(base.resumed),
              }
            : {}),
          suspended: new Set(base.suspended),
          corrected: new Set(base.corrected),
          correctedConditions: new Set(base.correctedConditions),
          changing: new Set(base.changing),
        };
        observe(draft, frame, j, original?.[i]);
        const siblings = seenAtPoint.get(name) ?? [];
        siblings.push(draft);
        seenAtPoint.set(name, siblings);
      });
    }
    for (const [name, siblings] of seenAtPoint) {
      const before = common.get(name)!;
      const target = nextEnabled()
        ? {
            ...siblings[0],
            patch: { layers: { ...before.patch.layers }, conditions: { ...before.patch.conditions } },
            resumed: new Set(siblings.flatMap((s) => [...s.resumed])),
          }
        : siblings[0];
      if (nextEnabled()) {
        target.explicit = new Map(before.explicit);
        target.suspended = new Set(before.suspended);
        target.changing = new Set(before.changing);
        target.corrected = new Set(siblings.flatMap((s) => [...s.corrected]));
        target.correctedConditions = new Set(siblings.flatMap((s) => [...s.correctedConditions]));
        const conditionKeys = new Set(
          siblings.flatMap((s) => Object.keys(s.patch.conditions) as Condition[]),
        );
        for (const key of conditionKeys) {
          const values = siblings.map((s) => s.patch.conditions[key]);
          if (values.every((x) => x === values[0]) && values[0] !== undefined)
            target.patch.conditions[key] = values[0];
        }
      }
      for (const k of LAYER_ORDER) {
        const observed = siblings.filter((s) => !same(s.patch.layers[k], before.patch.layers[k]));
        if (!observed.length) continue;
        const value = observed[0].patch.layers[k];
        if (!observed.every((s) => same(s.patch.layers[k], value))) {
          if (before.patch.layers[k]) target.patch.layers[k] = before.patch.layers[k];
          else delete target.patch.layers[k];
          target.corrected.add(k);
        } else if (value) {
          target.patch.layers[k] = value;
          if (nextEnabled()) {
            target.suspended.delete(k);
            target.changing.delete(k);
            if (before.explicit.has(k) && value.state === 'set') target.explicit.set(k, value.tags[0]);
          }
        }
      }
      tracks.set(name, target);
    }
  }
  for (const [name, track] of tracks) {
    const proposed = proposals.get(name);
    if (factsEnabled() && proposed)
      for (const k of LAYER_ORDER) {
        const item = proposed.layers[k];
        if (
          item &&
          ((k === 'footwear' && track.suspended.has(k)) ||
            item.tags.some((t) => !eligibleAtoms(t, track).trim()))
        )
          delete proposed.layers[k];
      }
    // 混合世界线没有可靠的楼末来源，限用已定位的现实帧和明确的现实换装。
    if (proposed && (!isolated || track.resumed.size)) {
      const active = stateOf(track);
      for (const layer of LAYER_ORDER) {
        const item = proposed.layers[layer];
        if (!item) continue;
        if (item.state === 'set' && outdated(track, layer, item.tags)) {
          delete proposed.layers[layer];
          continue;
        }
        if (
          shotsEnabled() &&
          track.suspended.has(layer) &&
          track.outfit &&
          !isolated &&
          item.state === 'set' &&
          !same(track.before.layers[layer], item) &&
          !track.explicit.has('dress')
        ) {
          track.suspended.delete(layer);
          track.changing.add(layer);
        }
        const changing = track.changing.has(layer);
        const current = active.layers[layer];
        if (
          track.suspended.has(layer) ||
          (isolated && (!changing || !track.resumed.has(layer))) ||
          track.corrected.has(layer) ||
          (!changing &&
            track.reset &&
            (same(track.before.layers[layer], item) || incompatibleOutfit(proposed))) ||
          (!changing && current?.state === 'cleared' && item.state === 'set') ||
          (!changing && current?.state === 'set' && item.state === 'set' && !Object.keys(item.conditions).length &&
            !same(current, item) && !track.reset) ||
          (!changing && track.patch.layers[layer]?.state === 'set' && item.state === 'set' &&
            !Object.keys(item.conditions).length)) delete proposed.layers[layer];
      }
      for (const key of Object.keys(proposed.conditions) as Condition[]) {
        if (isolated || track.correctedConditions.has(key) ||
          (track.reset && (!track.real || proposed.conditions[key] === track.before.conditions[key]))) {
          delete proposed.conditions[key];
        }
      }
      track.patch = mergeWardrobe(track.patch, proposed);
    }
    for (const [layer, atom] of track.explicit) {
      if (
        nextEnabled() &&
        atom.includes('leather') &&
        track.patch.layers[layer]?.tags.some((t) => t.includes('leather'))
      )
        continue;
      const record = parseOutfit(atom).layers[layer];
      if (witnessesEnabled() && record && atom === 'wrap robe') {
        record.form = 'wrap robe';
        record.tags = ['nightgown']; // v1 readers use the generic sleepwear category
      }
      const fit = track.patch.layers[layer]?.fit;
      if (shotsEnabled() && record && layer === 'outer' && fit) record.fit = fit;
      if (witnessesEnabled() && record && layer === 'outer' && track.patch.layers.outer?.state === 'set') {
        // A closure or fit update is not a replacement. Keep ID and orthogonal damage axes.
        const before = track.patch.layers.outer;
        record.itemId = before.itemId;
        record.conditions = { ...before.conditions, ...record.conditions };
        record.closure = before.closure ?? record.closure;
      }
      track.patch.layers[layer] = record;
    }
    if (hasWardrobe(track.patch)) changes.set(name, track.patch);
  }
  if (factsEnabled()) plan.images.forEach(projectCrop);
  const hasWorld = plan.events?.some(e => e.op === 'world');
  if (!changes.size && !plan.images.length && !isolated && !reset && !hasWorld) return null;
  const delta = wardrobeDelta(changes, swipe, history.entries);
  if (hasWorld) delta.continuing = scene.continuing;
  if (reset) delta.reset = reset;
  return delta;
}

/** No write authority for selection and slot runs. Attach only this floor's changes. */
export function materialize(
  delta: ReturnType<typeof reconcileWardrobe>,
  tape: FloorEvidence | undefined,
  source: string,
  swipe: number,
  local: boolean,
  branchKey = '',
) {
  if (local) return null;
  if (!tape) return delta;
  const evidence = packEvidence(tape, source);
  const saved = evidence
    ? { ...(delta ?? wardrobeDelta(new Map(), swipe)), evidence, continuing: tape.continuing }
    : delta;
  return withContinuity(saved, tape, source, swipe, branchKey);
}

// Facts are applied to the named owner, never to the camera or the searcher.
function garmentFacts(
  point: ScenePoint,
  tracks: Map<string, Track>,
  names: CharIdentityIndex,
  spellings: string[],
  seq: number,
  hasTape: boolean,
) {
  const resolve = (s: string) => [...mentionedActors(s, spellings, names)].filter(Boolean);
  let owner = tracks.size === 1 ? [...tracks.keys()][0] : '';
  // Allow a current sleeve complaint only when we know the speaker.
  const speech = point.text.match(/([^，。；“”]{1,32})(?:说|抱怨|嘟囔|喊)(?:道)?[：:]?[“「][^”」]{0,24}还(?:是|穿着)?长袖/);
  const speaker = speech && resolve(speech[1]);
  const assertion = speaker?.length === 1 && !/建议|下次|剧本|曾经|转述/.test(speech?.[0] ?? '')
    ? '，' + speaker[0] + '还是长袖' : '';
  const text = point.narrative + assertion;
  for (const t of tracks.values()) {
    if (point.day) {
      t.context = '';
      t.home = t.protectSocks = t.avoidStockings = false;
    }
    if (point.publicScene) t.home = false;
    if (/搜.{0,15}袜|袜子都脱|脱下.{1,6}的袜/.test(text)) t.protectSocks = true;
    if (/早餐|睡觉|洗浴|被窝/.test(text)) t.home = true;
    if (/职业短裙|丝袜|长筒袜/.test(text)) t.avoidStockings = true;
  }
  for (const c of text.split(/[，。；]/)) {
    const refs = resolve(c);
    if (refs.length) owner = refs.length === 1 ? refs[0] : '';
    const searched = c.match(/(?:连|脱下|脱掉)([^的，]{1,8})的袜/);
    if (searched) owner = resolve(searched[1])[0] ?? '';
    const send = c.match(/(.+?)脱下(?:了)?外套(?:递)?给(.+)/);
    if (send) owner = resolve(send[1])[0] ?? '';
    const t = tracks.get(owner);
    if (!t || !c || /打算|建议|剧本|下次|曾穿|没有|提到|谈及|正要|未穿|没扣|想要/.test(c)) continue;
    t.context = (t.context + '，' + c.split(/看到|看见|望见/)[0]).slice(-384);
    const state = stateOf(t);
    const old = (k: GarmentLayer) =>
      state.layers[k]?.state === 'set'
        ? state.layers[k]
        : !t.reset && t.changing.has(k)
          ? t.before.layers[k]
          : undefined;
    const id = (k: string, prior = '') => {
      let h = 2166136261;
      for (const ch of [owner, k, prior, seq, point.line, c].join('|'))
        h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
      return 'g' + (h >>> 0).toString(36);
    };
    function commit(k: GarmentLayer, row: LayerRecord) {
      t!.patch.layers[k] = row;
      t!.explicit.delete(k);
      t!.corrected.add(k);
      t!.changing.delete(k);
      t!.resumed.add(k);
      if (row.state === 'cleared') t!.removed.add(k);
      else {
        t!.removed.delete(k);
        t!.suspended.delete(k);
      }
    }
    const clear = (k: GarmentLayer, itemId = old(k)?.itemId) =>
      commit(k, { state: 'cleared', tags: [absent[k]], conditions: {}, ...(itemId ? { itemId } : {}) });
    if (witnessesEnabled()) {
      const set = (k: GarmentLayer, tag: string) =>
        commit(k, { state: 'set', tags: [tag], conditions: {}, itemId: id(k, old(k)?.itemId) });
      // Adjacent nominal descriptions may complete the wear predicate. A
      // bystander's description cannot trigger an unowned outfit change.
      const palette: Record<string, string> = {
        米白: 'ivory',
        白: 'white',
        黑: 'black',
        蓝: 'blue',
        红: 'red',
        粉: 'pink',
        灰: 'gray',
        米: 'beige',
      };
      const phrase = c.match(
        /(米白|白|黑|蓝|红|粉|灰|米)?(?:色)?的?(短袖|长袖)(?:的)?(短裤|长裤|大花裙|碎花裙|印花裙|连衣裙)/,
      );
      if (phrase && !/看到|见到|望着|衣架|打量|打算|喜欢/.test(c) && (t.outfit || /穿|换|一身/.test(c))) {
        const shade = phrase[1] ? palette[phrase[1]] + ' ' : '';
        const sleeve = phrase[2] === '长袖' ? 'long sleeve' : 'short sleeve';
        if (phrase[3].endsWith('裙'))
          set('dress', shade + sleeve + (phrase[3] === '连衣裙' ? ' dress' : ' floral dress'));
        else {
          set('top', shade + sleeve + ' shirt');
          set('bottom', shade + (phrase[3] === '短裤' ? 'shorts' : 'pants'));
        }
      }
      if (/斜戴.{0,5}圆帽/.test(c)) set('accessory', 'tilted round hat');
      if (/披着睡衣/.test(c)) {
        set('dress', 'draped pajamas');
        t.home = true;
      }
      if (/睡衣外.{0,4}披.{0,5}牛仔(?:服|外套|夹克)/.test(c)) {
        set('dress', 'pajamas');
        commit('outer', {
          state: 'set',
          tags: ['draped denim jacket'],
          fit: 'draped',
          conditions: {},
          itemId: t.before.layers.outer?.itemId ?? id('outer'),
        });
      }
      if (/进(?:了)?家门|回到家/.test(c) && !/鞋|靴/.test(text)) t.home = true;
      if (/染血|渗血|沾血|血迹/.test(c) && /衣袖|袖口/.test(c)) {
        const layer = /外套|风衣/.test(c) ? 'outer' : 'top';
        const row = old(layer);
        if (row) commit(layer, { ...row, conditions: { ...row.conditions, blood: 'blood on sleeve' } });
      }
      if (/脱(?:下|了|掉)?外套/.test(c) && !send) clear('outer');
    }
    if (!hasTape && /手心|掌心/.test(c) && /汗/.test(c)) t.patch.conditions.sweat = 'sweaty palms';
    if (/脱(?:下|掉|去|了)?鞋|赤脚|没穿鞋/.test(c)) clear('footwear');
    if (/裸腿|脱(?:下|掉|去|了)?.{0,5}袜|袜子都脱/.test(c)) clear('legwear');
    if (/仍穿/.test(c))
      for (const k of ['legwear', 'footwear'] as const) {
        if (narrativeLayers[k].test(c.split('仍穿').at(-1)!) && old(k)?.state === 'set') commit(k, old(k)!);
      }
    if (
      /(?:换|穿).{0,4}(?:家居服|居家服|睡袍|浴袍)/.test(c) &&
      !/仍穿.{0,4}(靴|鞋)/.test(text) &&
      old('footwear')?.tags.some((s) => /boots?|heels?|sneakers?/i.test(s))
    )
      suspend(t, 'footwear');
    if (/换.{0,3}新连衣裙/.test(c)) {
      commit('dress', {
        state: 'set',
        tags: ['dress'],
        conditions: {},
        itemId: id('dress', old('dress')?.itemId),
      });
      for (const k of ['top', 'bottom'] as const) clear(k);
      if (old('outer')?.tags.some((s) => /corset vest|waistcoat/.test(s))) suspend(t, 'outer');
    }
    if (/脱(?:掉|下|去|了)外衣/.test(c)) clear('outer');
    if (/穿.{0,6}黑长筒(?:丝)?袜/.test(c) && !/(看见|看到|望见)/.test(c) && !old('legwear'))
      commit('legwear', { state: 'set', tags: ['black thighhighs'], conditions: {}, itemId: id('legwear') });
    const coat = old('outer') ?? t.before.layers.outer;
    if (send || /外套放(?:在)?椅背/.test(c)) {
      const receiver = send ? resolve(send[2])[0] : owner;
      const dest = tracks.get(receiver);
      if (dest) {
        const itemId = coat?.itemId ?? id('outer');
        clear('outer', itemId);
        dest.patch.objects = [
          ...(stateOf(dest).objects ?? []),
          {
            itemId,
            tag: coat?.tags[0] ?? 'coat',
            conditions: coat?.conditions,
            holder: send ? receiver : null,
            ...(!send ? { place: '椅背' } : {}),
          },
        ].slice(-8);
      }
    }
    for (const step of outfitTransitions(c)) {
      const objects = stateOf(t).objects ?? [];
      if (step.garment === '浴巾') {
        const left = objects.filter((x) => x.tag !== 'towel');
        t.patch.objects =
          step.relation === 'held' ? [...left, { itemId: id('towel'), holder: owner, tag: 'towel' }] : left;
      }
      if (step.garment === '外套' && step.relation !== 'held') {
        const held = objects.find((x) => x.holder === owner && garmentLayer(x.tag) === 'outer');
        if (held) {
          commit('outer', {
            state: 'set',
            tags: [held.tag],
            itemId: held.itemId,
            fit: step.relation === 'draped' ? 'draped' : 'sleeved',
            conditions: held.conditions ?? {},
          });
          t.patch.objects = objects.filter((x) => x !== held);
        }
      }
      if (/内衣|内层/.test(step.garment) && step.relation === 'worn')
        commit('innerwear', {
          state: 'set',
          tags: ['underwear'],
          conditions: {},
          itemId: id('innerwear', old('innerwear')?.itemId),
        });
    }
    if (/(?:戴上|戴着|摘下)口罩/.test(c)) {
      const rest = (old('accessory')?.tags ?? []).filter((x) => !/\bmask\b/.test(x));
      if (!c.includes('摘下')) rest.push('face mask');
      if (rest.length) commit('accessory', { state: 'set', tags: rest, conditions: {} });
      else clear('accessory');
    }
    if (/换.{0,8}新衬衫/.test(c)) {
      const shirt = old('top');
      const tag = (shirt?.tags[0] ?? 'shirt').replace(/\b(?:dirty|wet|torn|stained|bloody)\s+/gi, '');
      commit('top', { state: 'set', tags: [tag], conditions: {}, itemId: id('top', shirt?.itemId) });
    }
    const k = /风衣|外套|大衣/.test(c)
      ? 'outer'
      : /衫|袖|纽扣|长袖/.test(c)
        ? 'top'
        : /晾干/.test(c) && /外套/.test(t.context)
          ? 'outer'
          : undefined;
    if (!k) continue;
    const row =
      old(k) ??
      (k === 'top' && /还是长袖/.test(c) && /衬衫/.test(t.context)
        ? parseOutfit('shirt').layers.top
        : undefined);
    if (!row || row.state !== 'set') continue;
    const change = { ...row, conditions: { ...row.conditions }, tags: [...row.tags] };
    const cond = change.conditions;
    const noun = k === 'outer' ? 'coat' : 'shirt';
    if (/淋湿|湿透/.test(c)) cond.wet = 'wet ' + noun;
    if (/撕破|裂口/.test(c)) cond.torn = 'torn ' + noun;
    if (/血迹/.test(c)) cond.blood = 'blood on sleeve';
    if (/卷起|挽起/.test(c)) cond.rolled = 'rolled sleeves';
    if (/放下.*袖/.test(c)) {
      cond.rolled = null;
      change.tags = change.tags.filter(s => !/^rolled(?: up)? sleeves$/i.test(s));
    }
    if (/扣好/.test(c)) {
      change.closure = 'closed';
      cond.open = null;
      const closed = (s:string) => s.replace(/\b(?:open|unbuttoned|unzipped)\s+/gi, '');
      change.tags = change.tags.map(closed);
      for (const axis of Object.keys(cond) as Condition[]) {
        const tag = cond[axis];
        if (tag) cond[axis] = closed(tag);
      }
    }
    if (/晾干|已干/.test(c)) {
      cond.wet = null;
      const dry = (s: string) => s.replace(/\b(?:wet|soaked|damp|drenched)\s*/gi, '').trim();
      change.tags = change.tags.map(dry).filter(Boolean);
      for (const axis of Object.keys(cond) as Condition[]) if (cond[axis]) cond[axis] = dry(cond[axis]!);
    }
    if (/还是长袖|还穿着长袖/.test(c))
      change.tags[0] = 'long sleeve ' + row.tags[0].replace(/\b(?:short|long)[ -]sleeves?\s*/gi, '');
    if (!same(change, row) && change.tags.length) commit(k, change);
  }
}
function eligibleAtoms(tag: string, t: Track) {
  if (!factsEnabled()) return tag;
  const state = stateOf(t);
  const held = state.layers.accessory?.tags ?? [];
  const keep = tag.split(',').filter((atom) => {
    const key = tokenKey(atom);
    if (t.retired && t.era) {
      const cue = sceneEra(key);
      if (cue && differentEra(cue, t.era)) return false;
      if (t.retired.has(key) && !cue && /apron|loafers|lab coat|school|casual pants/.test(key)) return false;
    }
    if (witnessesEnabled()) {
      if (t.home && !/鞋|靴|赤脚/.test(t.context) && /barefoot|boots?|heels?|sneakers?/.test(key))
        return false;
      if (
        t.context.includes('床边') &&
        !/睡衣|睡裙/.test(t.context) &&
        !state.layers.dress?.tags.some((x) => /pajamas|nightgown/.test(x)) &&
        /pajamas|nightgown/.test(key)
      )
        return false;
      if (
        (t.bed || t.home) &&
        !/眼镜|墨镜/.test(t.context) &&
        /^(?:sunglasses|glasses|wearing glasses)$/.test(key) &&
        !held.some((t) => tokenKey(t) === key)
      )
        return false;
      if (t.context.includes('装束') && /\b(?:necktie|tie)\b/.test(key) && !/领带/.test(t.context))
        return false;
    }
    if (t.protectSocks && /no socks|socks removed/.test(key)) return false;
    if ((t.bed || /被窝|被下/.test(t.context)) && /barefoot/.test(key)) return false;
    if (
      t.avoidStockings &&
      !state.layers.legwear &&
      !/丝袜|长筒袜/.test(t.context) &&
      /pantyhose|thighhighs|stockings/.test(key)
    )
      return false;
    if (
      witnessesEnabled() &&
      ((/摘下眼罩|解开.{0,3}绳|解除束缚|回到现实/.test(t.context) && /blindfold|rope/.test(key)) ||
        (/建议|拒绝/.test(t.context) && /face mask/.test(key) && !/戴上口罩/.test(t.context)))
    )
      return false;
    if (held.some((x) => tokenKey(x) === key)) return true;
    const needed = [
      [/blindfold/, /眼罩/],
      [/gloves/, /手套/],
      [/\brope\b/, /绳/],
      [/face mask/, /口罩/],
      ...(t.home
        ? [
            [/\bhat\b/, /帽/],
            [/heavy makeup/, /浓妆/],
            [/glasses/, /眼镜/],
          ]
        : []),
    ];
    return !needed.some(([tag, proof]) => tag.test(key) && !proof.test(t.context));
  });
  return keep.join(',');
}
