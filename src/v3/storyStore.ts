import type { STMessage } from '@/st/context';
import type {
  BodyPatchInput, BodyRecord, IdentityRecord, IdentityUpdateInput, SceneRecord, ShotSnapshot,
  Stage1EventInput, Stage1Output, Stage2ShotPayload, V3FloorStateExtra, V3StoryStoreSnapshot,
  WardrobePatchInput, WardrobeRecord, WorldRecord,
} from './types';

export const BBI_V3_STATE_EXTRA_KEY = 'bbi_v3_state';

export const SLOTS = ['outer', 'dress', 'top', 'bottom', 'legwear', 'footwear', 'innerwear', 'accessory'] as const;
const LOOK = ['hair', 'eyes', 'body', 'extra'] as const;
const SCENE = ['location', 'timeOfDay', 'summary'] as const;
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

function register(identities: Map<string, IdentityRecord>, update: IdentityUpdateInput, reserved: Set<string>) {
  const name = trim(update.canonical);
  const aliases = unique((update.aliases ?? []).map(trim));
  const requested = trim(update.id);
  const short = /^\p{Script=Han}{3}$/u.test(name) ? [...name].slice(1).join('') :
    name.includes('·') ? name.split('·')[0] : '';
  let person = findIdentity(identities, name) ?? aliases.map(a => findIdentity(identities, a)).find(Boolean);
  if (!person && short) {
    const candidate = findIdentity(identities, short);
    if (candidate?.canonical === short) person = candidate;
  }
  if (!person && !name) person = identities.get(requested);
  if (!person && !name) throw new TypeError('新角色缺少 canonical');
  const id = person?.id ?? (/^C\d+$/.test(requested) && !identities.has(requested)
    ? requested : allocate(identities, 'C', reserved));
  const canonical = person && person.canonical !== short ? person.canonical : name;
  // 替换记录，避免改到正在用于现实时间线的同一对象。
  identities.set(id, {
    id, canonical,
    aliases: unique([...(person?.aliases ?? []), person?.canonical ?? '', name, ...aliases, short])
      .filter(a => a !== canonical),
    gender: update.gender ?? person?.gender ?? 'other',
    notes: trim(update.notes) || person?.notes || '',
  });
  return id;
}

function mergeBody(old: BodyRecord | undefined, patch: BodyPatchInput): BodyRecord {
  const next: BodyRecord = { hair: '', eyes: '', body: '', extra: '', source: 'inferred', ...old };
  if (patch.source === 'explicit') next.source = 'explicit';
  for (const key of LOOK) {
    const value = trim(patch[key]);
    if (value && (patch.source === 'explicit' || !next[key])) next[key] = value;
  }
  return next;
}

// 逐个标签过滤，避免动作混入任意衣物槽或附着状态。
const MOTION = /\b(?:(?:lift|pull|hold|adjust|push|reach|touch)(?:s|ed|ing)?|(?:tug|drag)(?:s|ged|ging)?|grab(?:s|bed|bing)?|(?:rais|remov|tak)(?:es?|ed|ing)|put(?:s|ting)?|hands?\s+(?:up|on|over))\b|掀|提起|拉[起开下扯]|扯开|抓住|抬手|脱下|穿上|举起|撩起|伸进|拽/iu;

function stableTags(value: string) {
  return value.split(/[,，;；\n]+/).map(trim).filter(tag => tag && !MOTION.test(tag.replace(/[_-]/g, ' ')));
}

// 只认整段都由泛称组成的描述。颜色、面料和未知修饰都视为有效信息；确定的短裙与未定的二选一分开处理。
const GENERIC_ZH = /^(?:现代|日常|校园|普通|一般|常规|休闲|便服|便装|常服|基础款|的)*(?:上衣|上装|下装|长裤|裤子|裤装|短裙或裤装|短裙或长裤|衬衫|衣服|衣物|服装|穿搭|装束|便服|便装|常服|休闲服|休闲装|日常装|鞋子|鞋|配饰)$/;
const GENERIC_EN = /^(?:(?:modern|casual|everyday|daily|campus|ordinary|regular|basic|plain|simple)\s+)*(?:top|shirt|bottoms?|pants|trousers|clothes|clothing|outfit|wear|shoes|accessories)$/i;

export function isGenericGarment(value: string): boolean {
  const parts = value.normalize('NFKC').replace(/[_-]/g, ' ').split(/[,;、\n]+/).map(trim).filter(Boolean);
  return parts.length > 0 && parts.every(part => GENERIC_ZH.test(part.replace(/\s+/g, '')) || GENERIC_EN.test(part));
}

const isSpecificGarment = (value: string) => !!trim(value) && !isGenericGarment(value);

export function mergeWardrobe(old: WardrobeRecord | undefined, patch: WardrobePatchInput, floor: number) {
  const mode = patch.mode ?? 'patch';
  const base = mode === 'patch' ? old : undefined;
  const next: WardrobeRecord = {
    outer: '', dress: '', top: '', bottom: '', legwear: '', footwear: '', innerwear: '', accessory: '',
    ...base, state: [...(base?.state ?? [])], updatedAt: floor,
  };
  if (mode === 'undress_all') return next;
  if (mode !== 'patch' && mode !== 'replace_all') throw new TypeError('未知衣橱模式 ' + mode);
  const cleared = (key: typeof SLOTS[number]) => patch[key] === null || patch.clearSlots?.includes(key);
  for (const key of SLOTS) {
    const value = patch[key];
    if (cleared(key)) next[key] = '';
    else if (value) {
      const garment = stableTags(value).join(', ');
      if (!garment || (mode === 'patch' && isSpecificGarment(next[key]) && isGenericGarment(garment))) continue;
      next[key] = garment;
    }
  }
  // 整套都没有新细节时不叠加占位上衣、裤装。显式清空仍优先，state 沿用整套更新语义。
  if (mode === 'replace_all' && old && !SLOTS.some(k => isSpecificGarment(next[k]))
    && SLOTS.some(k => isSpecificGarment(old[k]))) {
    for (const key of SLOTS) if (!cleared(key)) next[key] = old[key];
  }
  if (patch.clearState || patch.state === null || patch.clearSlots?.includes('state')) next.state = [];
  else if (patch.state) {
    const tags = unique(patch.state.flatMap(stableTags));
    if (tags.length) next.state = tags;
  }
  return next;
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
  const cast = [...actors].filter(id => {
    const person = identities.get(id);
    return !resident.has(id) && ![person?.canonical ?? id, ...(person?.aliases ?? [])]
      .some(name => markers.some(marker => name.toLowerCase().includes(marker)));
  });
  if (!era || !cast.length) return;
  // 至少三分之二的非主角有明确外貌，且最优世界唯一。
  let best: WorldRecord | undefined;
  let highest = 0;
  for (const candidate of candidates) {
    if (candidate.era !== era) continue;
    const count = cast.filter(id => {
      const body = store.bodies.get(id + '@' + candidate.id);
      return body?.source === 'explicit' && LOOK.some(k => body[k]);
    }).length;
    if (count * 3 < cast.length * 2 || count < highest) continue;
    best = count === highest ? undefined : candidate;
    highest = count;
  }
  return best;
}

export function buildStage2Payload(snapshot: ShotSnapshot): Stage2ShotPayload;
export function buildStage2Payload(snapshot: readonly ShotSnapshot[]): Stage2ShotPayload[];
export function buildStage2Payload(snapshot: ShotSnapshot | readonly ShotSnapshot[]): Stage2ShotPayload | Stage2ShotPayload[] {
  if (!('shotId' in snapshot)) return snapshot.map(shot => buildStage2Payload(shot));
  const { shotId, pos, worldEra, location, lighting, camera, shotSize, size, action, evidence, characters } = snapshot;
  return {
    shotId, pos, worldEra, location, lighting, camera, shotSize, size, action, evidence,
    characters: characters.map(({ canonical, gender, body, wardrobe }) => ({
      canonical, gender,
      fixedLook: describe(body, LOOK),
      currentOutfit: describe(wardrobe, SLOTS),
      currentState: [...(wardrobe?.state ?? [])],
    })),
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

type EventPlan = {
  event: Stage1EventInput;
  indices: number[];
  actors: Set<string>;
  worldId: string;
  looks: Map<string, BodyPatchInput[]>;
};

function addLook(plan: EventPlan, id: string, patch: BodyPatchInput) {
  if (patch.timeline && patch.timeline !== plan.event.timeline) return;
  const patches = plan.looks.get(id) ?? [];
  patches.push(patch);
  plan.looks.set(id, patches);
}

export class V3StoryStore {
  worlds = new Map<string, WorldRecord>();
  identities = new Map<string, IdentityRecord>();
  bodies = new Map<string, BodyRecord>();
  wardrobes = new Map<string, WardrobeRecord>();
  lastScene = emptyScene('');

  toSnapshot(): V3StoryStoreSnapshot {
    return {
      version: 3,
      worlds: [...this.worlds].map(([key, world]) => [key, { ...world }]),
      identities: [...this.identities].map(([key, person]) => [key, { ...person, aliases: [...person.aliases] }]),
      bodies: [...this.bodies].map(([key, body]) => [key, { ...body }]),
      wardrobes: [...this.wardrobes].map(([key, outfit]) => [key, { ...outfit, state: [...outfit.state] }]),
      lastScene: { ...this.lastScene },
    };
  }

  private static restore(snap: V3StoryStoreSnapshot) {
    const store = new V3StoryStore();
    store.worlds = new Map(snap.worlds);
    store.identities = new Map(snap.identities);
    store.bodies = new Map(snap.bodies);
    store.wardrobes = new Map(snap.wardrobes);
    store.lastScene = snap.lastScene;
    return store;
  }

  clone() {
    return V3StoryStore.restore(this.toSnapshot());
  }

  static fromSnapshot(snap: V3StoryStoreSnapshot) {
    if (!validSnapshot(snap)) throw new TypeError('无效的 V3 状态快照');
    return V3StoryStore.restore(snap).clone();
  }

  buildStage1Memory(currentWorldHint?: string | Partial<WorldRecord>, targetText = '') {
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
    const looks: string[] = [];
    let references: ReturnType<typeof referenceBodies> | undefined;
    for (const person of this.identities.values()) {
      const names = [person.canonical, ...person.aliases].filter(name => name && story.includes(name));
      const key = person.id + '@' + worldId;
      const local = this.bodies.get(key);
      if (!names.length) {
        if (worldId && person.gender === 'girl' && local?.hair.trim()) {
          const hair = clip(local.hair.replace(/[\s|]+/g, ' ').trim(), 40);
          const glasses = /(?:^|[,，;；])\s*(?:glasses|眼镜|戴眼镜)\s*(?:[,，;；]|$)/i.test(local.extra);
          looks.push(person.id + ' ' + hair + (glasses && !/glasses|眼镜/i.test(hair) ? '+glasses' : ''));
        }
        continue;
      }
      const body = local && LOOK.some(k => local[k]) ? local : undefined;
      if (!body) references ??= referenceBodies(this.bodies);
      const ref = !body && references?.get(person.id);
      const outfit = this.wardrobes.get(key);
      const label = [person.id, person.canonical, ...names.filter(n => n !== person.canonical)].join(' ');
      const detail = [
        person.gender, body && body.source + ' ' + describe(body, LOOK),
        ref && ('他界外貌参考@' + ref.worldId + ' ' + ref.body.source + ' ' + describe(ref.body, LOOK)),
        outfit && ('衣=' + (describe(outfit, SLOTS) || '空')), outfit?.state.join(', '), person.notes,
      ].filter(Boolean).join(' | ');
      hits.push({ label, detail, index: Math.min(...names.map(n => story.indexOf(n))) });
    }
    hits.sort((a, b) => a.index - b.index);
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

  applyStage1Delta(floor: number, output: Stage1Output, options: { protagonistName?: string } = {}) {
    const { world = {}, events = [], identityUpdates = [], shots = [], sceneEnd = {} } = output;
    const groups = groupShots(output);
    // 临时登记用于解析本楼所有引用。现实身份另行提交，梦境人物及别名不进入存档。
    const identities = new Map(this.identities);
    const reserved = new Set(identityUpdates.map(u => trim(u.id)));
    const remap = new Map<string, string>();
    const updates = identityUpdates.map(update => {
      const id = register(identities, update, reserved);
      if (update.id) remap.set(update.id, id);
      return { update, id };
    });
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
    const collision = known && ((known.name && name && known.name !== name) || (known.era && era && known.era !== era));
    const matched = named ?? (collision ? undefined : known) ??
      returningWorld(this, identities, world, presentActors, options.protagonistName);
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
      if (persist) register(this.identities, { ...update, id }, reserved);
      if (!update.body || (update.body.timeline && timeline !== update.body.timeline)) continue;
      if (plan) addLook(plan, id, update.body);
      else if (persist) {
        const key = id + '@' + updateWorld;
        this.bodies.set(key, mergeBody(this.bodies.get(key), update.body));
      }
      if (persist) bodyUpdates.push({ id, worldId: plan?.worldId ?? updateWorld, pos: plan?.event.pos });
    }

    let scene = { ...this.lastScene };
    if (!events.length) {
      this.worlds.set(defaultId, getWorld(defaultId));
      if (scene.worldId !== defaultId) scene = emptyScene(defaultId);
    }
    const shotSnapshots = new Array<ShotSnapshot>(shots.length);
    for (const plan of plans) {
      const { event, indices, worldId, looks } = plan;
      const present = event.timeline === 'present';
      const current = getWorld(worldId);
      const eventScene = scene.worldId === worldId ? { ...scene } : emptyScene(worldId);
      for (const key of SCENE) if (trim(event[key])) eventScene[key] = trim(event[key]);

      // 单事件临时增量，非现实分支取镜后直接丢弃。
      const bodies = new Map<string, BodyRecord>();
      const outfits = new Map<string, WardrobeRecord>();
      for (const [ref, patch] of Object.entries(event.bodyPatch ?? {})) addLook(plan, resolve(ref), patch);
      for (const [id, patches] of looks) {
        const key = id + '@' + worldId;
        for (const patch of patches) bodies.set(key, mergeBody(bodies.get(key) ?? this.bodies.get(key), patch));
      }
      for (const [ref, patch] of Object.entries(event.wardrobePatch ?? {})) {
        const key = resolve(ref) + '@' + worldId;
        outfits.set(key, mergeWardrobe(outfits.get(key) ?? this.wardrobes.get(key), patch, floor));
      }
      for (const index of indices) {
        const shot = shots[index];
        const characters = unique((shot.visible ?? []).map(resolve)).map(id => {
          const key = id + '@' + worldId;
          const person = (present ? this.identities : identities).get(id);
          return {
            id, canonical: person?.canonical ?? id, gender: person?.gender ?? 'other',
            body: bodies.get(key) ?? this.bodies.get(key) ?? null,
            wardrobe: outfits.get(key) ?? this.wardrobes.get(key) ?? null,
          };
        });
        shotSnapshots[index] = structuredClone({
          shotId: shot.id, eventId: event.id, timeline: event.timeline ?? 'present',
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
        scene = eventScene;
      }
    }
    if (hasPresent) {
      for (const key of SCENE) if (trim(sceneEnd[key])) scene[key] = trim(sceneEnd[key]);
      this.lastScene = scene;
    }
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

function validSnapshot(s: unknown): s is V3StoryStoreSnapshot {
  return object(s) && s.version === 3 && object(s.lastScene) && fields(s.lastScene, ['worldId', ...SCENE]) &&
    validRows(s.worlds, (w, id) => w.id === id && fields(w, ['name', 'era', 'dressCode', 'summary'])) &&
    validRows(s.identities, (p, id) => p.id === id && fields(p, ['canonical', 'notes']) && strings(p.aliases) &&
      (p.gender === 'girl' || p.gender === 'boy' || p.gender === 'other')) &&
    validRows(s.bodies, b => fields(b, LOOK) && (b.source === 'explicit' || b.source === 'inferred')) &&
    validRows(s.wardrobes, w => fields(w, SLOTS) && index(w.updatedAt) && strings(w.state));
}

type FloorMessage = Pick<STMessage, 'extra' | 'swipe_id'>;

export function readV3FloorState(message: FloorMessage | undefined): V3FloorStateExtra | null {
  const extra = message?.extra?.[BBI_V3_STATE_EXTRA_KEY];
  if (!object(extra) || extra.version !== 3 || !index(extra.floor) || !index(extra.swipe) ||
    typeof extra.worldId !== 'string' || !validSnapshot(extra.snapshot)) return null;
  const { floor, swipe, worldId, snapshot } = extra;
  return { version: 3, floor, swipe, worldId, snapshot };
}

export function makeV3FloorStateExtra(
  floor: number, swipe: number, worldId: string, store: V3StoryStore,
): V3FloorStateExtra {
  return { version: 3, floor, swipe, worldId, snapshot: store.toSnapshot() };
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
  return state ? V3StoryStore.fromSnapshot(state.snapshot) : new V3StoryStore();
}
