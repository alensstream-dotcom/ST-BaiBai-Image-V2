#!/usr/bin/env node
/**
 * 柏宝绘 V2 统一口径百楼实测自动体检脚本
 *
 * 用法：
 *   node scripts/audit-chat.mjs <chat.jsonl | raw_chat.json> [--from 1] [--to 999] [--json out.json]
 *
 * 支持直接读取：
 * 1) SillyTavern 原生聊天文件（data/default-user/chats/<char>/<chat>.jsonl）
 * 2) 从浏览器导出的 raw_chat.json（{ chatId, floors: [...] }）
 *
 * 输出：统一口径的跨版本量化指标、问题样本清单与可直接贴入 docs/VERSION_AUDIT_LOG.md 的趋势摘要。
 */

import fs from 'node:fs/promises';
import path from 'node:path';

function parseArgs(argv) {
  const args = { file: '', from: 1, to: Number.MAX_SAFE_INTEGER, jsonOut: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--from' && argv[i + 1]) args.from = Number(argv[++i]);
    else if (a === '--to' && argv[i + 1]) args.to = Number(argv[++i]);
    else if (a === '--json' && argv[i + 1]) args.jsonOut = argv[++i];
    else if (!a.startsWith('-') && !args.file) args.file = a;
  }
  return args;
}

function parseTagInner(inner) {
  const get = (tag) => {
    const m = inner.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'i'));
    return m ? m[1].trim() : '';
  };
  const nl = get('nl');
  const neg = get('negative');
  const size = get('size');
  const charsRaw = get('characters');
  let chars = [];
  if (charsRaw) {
    try {
      const arr = JSON.parse(charsRaw);
      if (Array.isArray(arr)) {
        chars = arr.map(c => ({
          name: String(c?.name ?? '').trim(),
          tag: String(c?.tag ?? '').trim(),
          nl: String(c?.nl ?? '').trim(),
        }));
      }
    } catch {
      // ignore non-JSON legacy format
    }
  }
  const baseTag = inner
    .replace(/<nl>[\s\S]*?<\/nl>/gi, '')
    .replace(/<negative>[\s\S]*?<\/negative>/gi, '')
    .replace(/<size>[\s\S]*?<\/size>/gi, '')
    .replace(/<characters>[\s\S]*?<\/characters>/gi, '')
    .trim();
  return { baseTag, nl, neg, size, chars };
}

function getContextProse(mes, tagFull) {
  const idx = mes.indexOf(tagFull);
  if (idx < 0) return { before: '', after: '' };
  const before = mes.slice(Math.max(0, idx - 650), idx).replace(/<bbi_image\b[\s\S]*?<\/bbi_image>/g, '').trim();
  const after = mes.slice(idx + tagFull.length, idx + tagFull.length + 250).replace(/<bbi_image\b[\s\S]*?<\/bbi_image>/g, '').trim();
  return { before: before.slice(-500), after: after.slice(0, 180) };
}

async function loadNormalizedChat(filePath) {
  const content = await fs.readFile(filePath, 'utf8');
  const trimmed = content.trim();
  if (filePath.toLowerCase().endsWith('.jsonl') || (!trimmed.startsWith('{') || trimmed.split(/\r?\n/).length > 2 && !trimmed.includes('"floors"'))) {
    const lines = trimmed.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const entries = lines.map(l => JSON.parse(l));
    // SillyTavern jsonl line 0 is chat metadata header (contains chat_metadata or user_name without mes)
    const header = entries[0] && typeof entries[0].mes !== 'string' ? entries[0] : null;
    const msgs = header ? entries.slice(1) : entries;
    return {
      chatId: header?.chat_metadata?.chat_id || path.basename(filePath, path.extname(filePath)),
      floors: msgs.map((m, idx) => {
        const mes = String(m?.mes ?? '');
        const rawTags = [...mes.matchAll(/<bbi_image\b[^>]*>([\s\S]*?)<\/bbi_image>/g)].map((match, seq) => ({
          seq,
          full: match[0],
          inner: match[1],
        }));
        return {
          floor: idx,
          is_user: Boolean(m?.is_user),
          mesLen: mes.length,
          mes,
          tagCount: rawTags.length,
          rawTags,
          v3State: m?.extra?.bbi_v3_state ?? null,
        };
      }),
    };
  }
  const parsed = JSON.parse(content);
  // 兼容从插件请求历史页导出的单楼/多楼排错 JSON（floor_diagnostic / multi_floor_diagnostic）
  if (parsed?.kind === 'floor_diagnostic' || parsed?.kind === 'multi_floor_diagnostic') {
    const list = parsed.kind === 'multi_floor_diagnostic' ? (parsed.floors || []) : [parsed];
    return {
      chatId: parsed.meta?.chatId || parsed.meta?.characterName || path.basename(filePath, path.extname(filePath)),
      floors: list.map(fr => {
        const mes = String(fr?.story?.rawText ?? '');
        const rawTags = [...mes.matchAll(/<bbi_image\b[^>]*>([\s\S]*?)<\/bbi_image>/g)].map((match, seq) => ({
          seq,
          full: match[0],
          inner: match[1],
        }));
        return {
          floor: Number(fr?.meta?.floor ?? 0),
          is_user: false,
          mesLen: mes.length,
          mes,
          tagCount: rawTags.length,
          rawTags,
          v3State: fr?.v3State?.after ?? fr?.v3State?.before ?? null,
        };
      }),
    };
  }
  return {
    chatId: parsed.chatId || path.basename(filePath, path.extname(filePath)),
    floors: (parsed.floors || []).map(f => ({
      floor: f.floor,
      is_user: Boolean(f.is_user),
      mesLen: f.mesLen ?? String(f.mes ?? '').length,
      mes: String(f.mes ?? ''),
      tagCount: f.tagCount ?? (f.rawTags?.length ?? 0),
      rawTags: f.rawTags ?? [],
      v3State: f.bbiExtras?.bbi_v3_state ?? f.v3State ?? null,
    })),
  };
}

function detectIdentitySplits(identities) {
  // Detect pairs where one identity's canonical appears in another identity's aliases (or shares >= 2 distinctive aliases)
  const GENERIC_ALIASES = new Set(['她', '他', '我', '女孩', '女生', '男生', '男的', '女的', '同学', '女同学', '阿姨', '叔叔', '先生', '女士', '服务员', '店员', '老板', '大夫', '师傅', '老师', '妈妈', '爸爸']);
  const splits = [];
  for (let i = 0; i < identities.length; i++) {
    for (let j = i + 1; j < identities.length; j++) {
      const a = identities[i];
      const b = identities[j];
      if (a.gender !== b.gender) continue;
      const aNames = new Set([a.canonical, ...(a.aliases || [])].filter(Boolean));
      const bNames = new Set([b.canonical, ...(b.aliases || [])].filter(Boolean));
      const directHit = bNames.has(a.canonical) || aNames.has(b.canonical);
      const sharedSpecific = [...aNames].filter(x => bNames.has(x) && !GENERIC_ALIASES.has(x) && x.length >= 2);
      if (directHit || sharedSpecific.length > 0) {
        splits.push({
          a: `${a.id} ${a.canonical}`,
          b: `${b.id} ${b.canonical}`,
          overlap: directHit ? [a.canonical, b.canonical].filter(x => aNames.has(x) && bNames.has(x)) : sharedSpecific,
        });
      }
    }
  }
  return splits;
}

const args = parseArgs(process.argv.slice(2));
if (!args.file) {
  console.error('Usage: node scripts/audit-chat.mjs <chat.jsonl | raw_chat.json> [--from 1] [--to 999] [--json out.json]');
  process.exit(1);
}

const chat = await loadNormalizedChat(args.file);
const scopedFloors = chat.floors.filter(f => f.floor >= args.from && f.floor <= args.to && f.floor > 0 && !f.is_user);

const metrics = {
  chatId: chat.chatId,
  range: `F${args.from}..F${Math.min(args.to, scopedFloors.at(-1)?.floor ?? args.to)}`,
  storyFloors: scopedFloors.length,
  taggedFloors: 0,
  zeroTagFloors: [],
  silentSoftRefusalSuspects: [],
  totalFrames: 0,
  povFrames: 0,
  thirdPersonFrames: 0,
  // Automated defect buckets
  headcountMismatch: [],
  povFullBody: [],
  povBoyMissingHeadOut: [],
  povBoyHasFaceOrHair: [],
  pov3Plus: [],
  povOnKissLickBackhug: [],
  povMultiHandRisk: [],
  closedEyesEyeColor: [],
  closedEyesLooking: [],
  shoesInUpperCloseup: [],
  placeholderOutfit: [],
  unpairedSourceTarget: [],
  internalIdLeak: [],
  forbiddenTokens: [],
  extraPollutionMedicalOrJobOrBag: [],
  clothedWithPrivateAnatomy: [],
  upperBodyMissingBottomWithLowerExposure: [],
  publicRoomNudeOrCum: [],
  staleCumWithoutProse: [],
  outerFilterLeak: [],
  identitySplits: [],
  // Legacy / cross-genre regression probes (v2.x ~ v3.2.0)
  negatedItemLeak: [],
  kinshipClonePhrase: [],
  colorBleedTrait: [],
  elderlyAsBoy: [],
  povEmptyObserverShell: [],
  povSingleHandPlural: [],
  multiCharOrderViolation: [],
  ambiguousMirrorMulti: [],
  misplacedSpecialWear: [],
  genderLookMismatch: [],
  snapshotDirtyBodies: [],
  sparseGirlProfiles: [],
  exactDuplicateGirlHair: [],
  dressAndTopBottomOverlap: [],
  closetPresetStats: { charactersWithCloset: 0, totalPresets: 0 },
  wardrobeConflictsBlocked: 0,
};

const EXTRA_POLLUTION_RE = /\b(walking crutch|crutch|plaster cast|wheelchair|iv drip|hospital doctor|school backpack|kitchen apron)\b/i;
const PRIVATE_ANATOMY_RE = /\b(pubic hair|pink nipples|nipples|areola|pussy|vulva|clitoris)\b/i;
const LOWER_EXPOSURE_STATE_RE = /\b(no panties|pantyless|exposed pussy|bare legs|damp crotch|wet panties|erect|erection)\b/i;
const FORBIDDEN_RE = /\b(bloodstain|chinese text|foreground blurred|pregnant)\b/i;
const NEGATED_ITEM_RE = /\b(?:(?:no|without|not wearing)\s+(?:[\w-]+\s+){0,2}(?:glasses|eyeglasses|spectacles|sunglasses)|bandage free|one shoe missing|(?:glasses|shoes?|crown|hairpin|bandages?)\s+(?:missing|lost|removed|taken off)|(?:missing|lost|removed)\s+(?:one\s+)?(?:shoe|glasses|crown|hairpin))\b/i;
const KINSHIP_CLONE_RE = /\b(?:(?:identical\s+)?twins?(?!\s+(?:braids?|tails?|buns?|ponytails?|pigtails?|drills?|spiral|curls?|waves?|ringlets?|locks?|ribbons?|bows?|clips?|hairpins?|hair ties?)\b)|resembl(?:es?|ing|ance to)|looks?(?:\s+just|\s+almost)?\s+like|(?:older|elder|younger|little|big)\s+(?:sister|brother)\s+(?:of|to))\b/i;
const COLOR_BLEED_RE = /\b(?:red ears?|reddened(?:\s+wet)?\s+eyes?)\b/i;
const ELDERLY_CUE_RE = /\b(?:elderly|old man|grandfather|grandpa|wrinkled face|wrinkled skin|senior man|late 60s|70s|80s)\b/i;
const OBSERVER_VISIBLE_ACTION_RE = /\b(?:pov hands?|pov arms?|hands?|arms?|forearms?|fingers?|holding|grabbing|gripping|touching|reaching|stroking|patting|caressing|hugging|embracing|pulling|pushing|pinching|lifting|carrying|wiping|adjusting|offering|handing|passing|pressing|resting|bracing|crotch|penis|torso|chest|lap|thighs?|legs?|feet|foot|source#|target#|mutual#)\b/i;
const SINGLE_HAND_CUE_RE = /\b(?:(?:single|one)\s+(?:male\s+)?hand|(?:right|left)\s+hand|single arm)\b/i;
const FEMALE_LOOK_AUDIT_RE = /\b(?:large breasts|medium breasts|small breasts|breasts|busty|curvaceous|hourglass|mature woman|young adult woman|young woman|woman|girl|female|feminine)\b/i;
const MALE_LOOK_AUDIT_RE = /\b(?:man|male|boy|beard|stubble|muscular male|broad shoulders|adam'?s apple)\b/i;
const AMBIGUOUS_MIRROR_RE = /\b(?:tall |full[- ]length |standing )?dressing mirror\b|\bfull[- ]length mirror\b/i;
const MIRROR_VIEW_ALLOW_RE = /\b(?:reflection|looking in mirror|mirror selfie|through mirror|mirror view|in mirror)\b/i;

let latestSnap = null;

for (const f of scopedFloors) {
  if (f.v3State?.snapshot) latestSnap = f.v3State.snapshot;
  if (Array.isArray(f.v3State?.wardrobeDiagnostics)) {
    for (const d of f.v3State.wardrobeDiagnostics) {
      metrics.wardrobeConflictsBlocked +=
        (d.removedSceneConflicts?.length || 0)
        + (d.removedBaseNlConflicts?.length || 0)
        + (d.actors || []).reduce((acc, a) => acc + (a.removedMotionConflicts?.length || 0) + (a.removedActorNlConflicts?.length || 0), 0);
    }
  }
  if (f.tagCount > 0) {
    metrics.taggedFloors++;
  } else {
    metrics.zeroTagFloors.push(f.floor);
    if (f.v3State && f.mesLen >= 1200) {
      metrics.silentSoftRefusalSuspects.push({ floor: f.floor, len: f.mesLen });
    }
    continue;
  }

  for (let seq = 0; seq < f.rawTags.length; seq++) {
    const t = f.rawTags[seq];
    const parsed = parseTagInner(t.inner);
    const prose = getContextProse(f.mes, t.full);
    const id = `F${f.floor}_${seq}`;
    const baseLower = parsed.baseTag.toLowerCase();
    const allText = [parsed.baseTag, parsed.nl, ...parsed.chars.map(c => `${c.name}: ${c.tag} ${c.nl}`)].join(' | ');
    const allLower = allText.toLowerCase();
    const isPov = /\bpov\b/.test(baseLower);

    metrics.totalFrames++;
    if (isPov) metrics.povFrames++;
    else metrics.thirdPersonFrames++;

    // 1. Headcount
    const gM = baseLower.match(/\b(\d+)girls?\b/);
    const bM = baseLower.match(/\b(\d+)boys?\b/);
    const baseCount = (gM ? Number(gM[1]) : 0) + (bM ? Number(bM[1]) : 0);
    if (baseCount > 0 && parsed.chars.length > 0 && baseCount !== parsed.chars.length) {
      metrics.headcountMismatch.push({ id, baseCount, charCount: parsed.chars.length, names: parsed.chars.map(c => c.name) });
    }

    // 2. POV guards
    if (isPov) {
      if (/\bfull body\b/.test(baseLower)) metrics.povFullBody.push(id);
      if (parsed.chars.length >= 3) metrics.pov3Plus.push({ id, names: parsed.chars.map(c => c.name) });
      for (const c of parsed.chars) {
        if (!/^boy\b/i.test(c.tag)) continue;
        if (!/head out of frame/i.test(c.tag)) metrics.povBoyMissingHeadOut.push({ id, name: c.name });
        if (/\b(black hair|short hair|brown eyes|dark eyes|handsome)\b/i.test(c.tag)) metrics.povBoyHasFaceOrHair.push({ id, name: c.name });
        if (/\bpov hands\b/i.test(c.tag) && /\bsource#massage\b/i.test(c.tag)) {
          metrics.povMultiHandRisk.push({ id, tag: c.tag.slice(0, 120) });
        }
        const strippedObserver = c.tag.replace(/^boy\b/i, '').replace(/\bhead out of frame\b/gi, '').replace(/\b(?:long|short|black|white|blue|gray|grey|bare)\s+(?:sleeves?|arms?)\b/gi, '');
        if (/head out of frame/i.test(c.tag) && !OBSERVER_VISIBLE_ACTION_RE.test(strippedObserver + ' ' + c.nl)) {
          metrics.povEmptyObserverShell.push({ id, name: c.name, tag: c.tag.slice(0, 100) });
        }
        if (/\bpov hands\b/i.test(c.tag) && SINGLE_HAND_CUE_RE.test(c.tag + ' ' + c.nl)
          && !/\b(?:both hands|two hands|other hand|left hand[\s\S]*right hand|right hand[\s\S]*left hand)\b/i.test(c.tag + ' ' + c.nl)) {
          metrics.povSingleHandPlural.push({ id, name: c.name, tag: c.tag.slice(0, 120) });
        }
      }
      if (/\b(french kiss|deep kiss|cunnilingus|breast sucking|sucking nipple|foot licking|hug from behind|piggyback)\b/i.test(allLower) &&
          !/\b(fellatio|handjob|paizuri|titjob|footjob|sex|missionary|cowgirl)\b/i.test(allLower)) {
        metrics.povOnKissLickBackhug.push(id);
      }
    }

    // 3. Per-character guards
    const isUpperCrop = /\b(close-up|upper body|portrait)\b/.test(baseLower) && !/\b(full body|foot focus|feet|lower body|cowboy shot)\b/.test(baseLower);
    for (const c of parsed.chars) {
      const ct = c.tag.toLowerCase();
      // Distinguish exact closed eyes from half-closed eyes
      const hasClosedEyes = /(?:^|,\s*)closed eyes(?=,|$)/.test(ct);
      if (hasClosedEyes) {
        if (/\b(brown eyes|dark eyes|blue eyes|green eyes|red eyes|amber eyes|black eyes)\b/.test(ct)) {
          metrics.closedEyesEyeColor.push({ id, name: c.name });
        }
        if (/\b(looking at|looking up|looking down|looking back|looking sideways|eye contact)\b/.test(ct)) {
          metrics.closedEyesLooking.push({ id, name: c.name });
        }
      }
      if (isUpperCrop && /\b(sneakers|loafers|shoes|high heels|boots|sandals|socks|stockings|thighhighs)\b/.test(ct)) {
        metrics.shoesInUpperCloseup.push({ id, name: c.name });
      }
      if (/\b(casual top|casual clothes|everyday clothes|modern outfit|casual outfit|modern casual)\b/.test(ct)) {
        metrics.placeholderOutfit.push({ id, name: c.name });
      }
      const extraHit = ct.match(EXTRA_POLLUTION_RE);
      if (extraHit) {
        const hit = extraHit[1].toLowerCase();
        const justified =
          (hit.includes('crutch') && /拐杖|拄拐/.test(prose.before + prose.after)) ||
          (hit.includes('cast') && /石膏|骨折/.test(prose.before + prose.after)) ||
          (hit.includes('doctor') && /\b(hospital|clinic|ward|doctor office)\b/.test(baseLower)) ||
          (hit.includes('backpack') && /书包|背包/.test(prose.before + prose.after)) ||
          (hit.includes('apron') && /\b(kitchen|dining|cooking)\b/.test(baseLower));
        if (!justified) {
          metrics.extraPollutionMedicalOrJobOrBag.push({ id, name: c.name, hit });
        }
      }
      const isClothedNonExposed = !/\b(nude|topless|bottomless|panties aside|lifted|exposed|sex|fellatio|cunnilingus|masturbation|lingerie|bra|bikini|swimsuit|undressing)\b/.test(baseLower + ' ' + ct);
      if (isClothedNonExposed && PRIVATE_ANATOMY_RE.test(ct)) {
        metrics.clothedWithPrivateAnatomy.push({ id, name: c.name, hit: ct.match(PRIVATE_ANATOMY_RE)?.[0] });
      }
      if (isUpperCrop && !/\b(nude|bottomless|pants|skirt|shorts|jeans|trousers|dress)\b/.test(ct) && LOWER_EXPOSURE_STATE_RE.test(ct)) {
        metrics.upperBodyMissingBottomWithLowerExposure.push({ id, name: c.name, hit: ct.match(LOWER_EXPOSURE_STATE_RE)?.[0] });
      }
      if (NEGATED_ITEM_RE.test(ct)) {
        metrics.negatedItemLeak.push({ id, name: c.name, hit: ct.match(NEGATED_ITEM_RE)?.[0] });
      }
      if (KINSHIP_CLONE_RE.test(ct)) {
        metrics.kinshipClonePhrase.push({ id, name: c.name, hit: ct.match(KINSHIP_CLONE_RE)?.[0] });
      }
      if (COLOR_BLEED_RE.test(ct)) {
        metrics.colorBleedTrait.push({ id, name: c.name, hit: ct.match(COLOR_BLEED_RE)?.[0] });
      }
      if (/^boy\b/i.test(ct) && ELDERLY_CUE_RE.test(ct)) {
        metrics.elderlyAsBoy.push({ id, name: c.name, hit: ct.match(ELDERLY_CUE_RE)?.[0] });
      }
      const hasSwim = /\b(?:swimsuit|bikini|swim trunks)\b/.test(ct);
      const hasHospitalWear = /\b(?:hospital gown|hospital pants|patient gown)\b/.test(ct);
      const hasSleepwear = /\b(?:pajamas?|pyjamas?|nightgown|bathrobe|bath towel)\b/.test(ct);
      if (hasSwim && !/\b(?:beach|pool|ocean|sea|shore|hot spring|onsen|water ?park|bathhouse|swim|changing room|locker)\b/.test(baseLower)) {
        metrics.misplacedSpecialWear.push({ id, name: c.name, hit: 'swimwear' });
      } else if (hasHospitalWear && !/\b(?:hospital|clinic|ward|sickbed|infirmary|ambulance|corridor)\b/.test(baseLower)) {
        metrics.misplacedSpecialWear.push({ id, name: c.name, hit: 'hospital_wear' });
      } else if (hasSleepwear && /\b(?:classroom|school|campus|office|street|mall|restaurant|cafe|supermarket|store|shop|boutique|park|playground)\b/.test(baseLower)) {
        metrics.misplacedSpecialWear.push({ id, name: c.name, hit: 'sleepwear_in_public' });
      }
    }

    // 3b. Multi-character layout & ambiguous mirror checks
    if (!isPov && parsed.chars.length >= 2) {
      const slots = parsed.chars.map(c => {
        const t = c.tag.toLowerCase();
        if (/\b(?:on left|on the left|standing on left|sitting on left)\b/.test(t)) return -1;
        if (/\b(?:in center|in the center|at center|middle)\b/.test(t)) return 0;
        if (/\b(?:on right|on the right|standing on right|sitting on right)\b/.test(t)) return 1;
        return null;
      });
      const positioned = slots.filter(s => s !== null);
      if (new Set(positioned).size >= 2) {
        let inverted = false;
        for (let i = 1; i < positioned.length; i++) {
          if (positioned[i] < positioned[i - 1]) { inverted = true; break; }
        }
        if (inverted) metrics.multiCharOrderViolation.push({ id, slots, names: parsed.chars.map(c => c.name) });
      }
    }
    if (parsed.chars.length >= 2 && AMBIGUOUS_MIRROR_RE.test(baseLower) && !MIRROR_VIEW_ALLOW_RE.test(allLower)) {
      metrics.ambiguousMirrorMulti.push({ id, hit: baseLower.match(AMBIGUOUS_MIRROR_RE)?.[0] });
    }

    // 4. Pairing / leaks / forbidden / public exposure / outer-filter leaks
    const sources = [...allText.matchAll(/\bsource#([a-z0-9_ -]+)/gi)].map(m => m[1].trim().toLowerCase());
    const targets = [...allText.matchAll(/\btarget#([a-z0-9_ -]+)/gi)].map(m => m[1].trim().toLowerCase());
    if (sources.length !== targets.length) {
      metrics.unpairedSourceTarget.push({ id, sources, targets });
    }
    const idLeaks = [...allText.matchAll(/\b(C0\d|C[1-3]\d|W[1-9]|S[1-9]|E[1-9])\b/g)].map(m => m[1]);
    if (idLeaks.length) metrics.internalIdLeak.push({ id, leaks: idLeaks });
    if (FORBIDDEN_RE.test(allLower)) metrics.forbiddenTokens.push({ id, hit: allLower.match(FORBIDDEN_RE)?.[0] });

    const girlNude = parsed.chars.some(c => /^girl\b/i.test(c.tag) && /\b(nude|completely nude|naked)\b/i.test(c.tag));
    const hasCum = /\b(cum|cum on|cum in|cum facial|bukkake)\b|\bfacial\b(?!\s+(?:features?|expressions?|contours?|structure|hair|blush|marks?)\b)/i.test(allLower);
    const proseIntimate = /裸体|脱光|全裸|脱掉|扒光|内裤|乳头|酥胸|嫩乳|私处|阴户|穴|口交|性交|做爱|射精|精液|高潮|淫水|操|肏/.test(prose.before + prose.after);
    const publicVenue = /\b(classroom|hallway|corridor|street|outdoors|park|campus|restaurant|cafe|mall|office|tennis court|gym|school|sidewalk|lobby)\b/.test(baseLower);
    if (publicVenue && (girlNude || hasCum) && !proseIntimate) metrics.publicRoomNudeOrCum.push(id);
    if (hasCum && !/精液|射|白浊|精斑|吞|咽|流出来|沾|液体|粘液/.test(prose.before + prose.after)) metrics.staleCumWithoutProse.push(id);

    if (
      (/教室|上课|课桌|黑板|讲台/.test(prose.before) && /\b(study room|large study|private study)\b/.test(allLower) && !/\bclassroom\b/.test(allLower)) ||
      (/pleated skirt outfit/i.test(allLower))
    ) {
      metrics.outerFilterLeak.push(id);
    }
  }
  if (Array.isArray(latestSnap.closets)) {
    metrics.closetPresetStats.charactersWithCloset = latestSnap.closets.length;
    metrics.closetPresetStats.totalPresets = latestSnap.closets.reduce((sum, [, list]) => sum + (Array.isArray(list) ? list.length : 0), 0);
  }
  for (const [k, w] of latestSnap.wardrobes || []) {
    if (w?.dress && !/\b(?:pinafore|jumper dress|suspender skirt|overall dress|overalls|apron dress|salopette)\b/i.test(w.dress) && w.top && w.bottom) {
      metrics.dressAndTopBottomOverlap.push({ key: k, dress: w.dress, top: w.top, bottom: w.bottom });
    }
  }
}

if (latestSnap?.identities) {
  const flatIds = latestSnap.identities.map(([, info]) => info);
  metrics.identitySplits = detectIdentitySplits(flatIds);
  const bodyByChar = new Map();
  for (const [k, b] of latestSnap.bodies || []) {
    bodyByChar.set(String(k).split('@')[0], b);
  }
  const hairSeen = new Map();
  for (const info of flatIds) {
    const b = bodyByChar.get(info.id);
    if (!b) continue;
    const look = [b.hair, b.body, b.extra].filter(Boolean).join(', ');
    if (info.gender === 'boy' && FEMALE_LOOK_AUDIT_RE.test(look) && !MALE_LOOK_AUDIT_RE.test(look)) {
      metrics.genderLookMismatch.push({ id: info.id, name: info.canonical, gender: info.gender, body: b.body });
    }
    const dirtyHit = [b.body, b.extra].filter(Boolean).join(', ').match(EXTRA_POLLUTION_RE)
      || [b.body, b.extra].filter(Boolean).join(', ').match(PRIVATE_ANATOMY_RE);
    if (dirtyHit) {
      metrics.snapshotDirtyBodies.push({ id: info.id, name: info.canonical, hit: dirtyHit[0] });
    }
    if (info.gender === 'girl') {
      const missing = ['hair', 'eyes', 'body', 'extra'].filter(slot => !String(b[slot] || '').trim());
      if (missing.length > 0) {
        metrics.sparseGirlProfiles.push({ id: info.id, name: info.canonical, missing });
      }
      const normHair = String(b.hair || '').toLowerCase().replace(/\s+/g, ' ').trim();
      if (normHair) {
        const prev = hairSeen.get(normHair);
        if (prev) {
          metrics.exactDuplicateGirlHair.push({ a: prev, b: `${info.id} ${info.canonical}`, hair: normHair });
        } else {
          hairSeen.set(normHair, `${info.id} ${info.canonical}`);
        }
      }
    }
  }
  if (Array.isArray(latestSnap.closets)) {
    metrics.closetPresetStats.charactersWithCloset = latestSnap.closets.length;
    metrics.closetPresetStats.totalPresets = latestSnap.closets.reduce((sum, [, list]) => sum + (Array.isArray(list) ? list.length : 0), 0);
  }
  for (const [k, w] of latestSnap.wardrobes || []) {
    if (w?.dress && !/\b(?:pinafore|jumper dress|suspender skirt|overall dress|overalls|apron dress|salopette)\b/i.test(w.dress) && w.top && w.bottom) {
      metrics.dressAndTopBottomOverlap.push({ key: k, dress: w.dress, top: w.top, bottom: w.bottom });
    }
  }
}

const passRate = metrics.storyFloors ? ((metrics.taggedFloors / metrics.storyFloors) * 100).toFixed(1) + '%' : '0%';
const povPct = metrics.totalFrames ? ((metrics.povFrames / metrics.totalFrames) * 100).toFixed(1) + '%' : '0%';

const summary = {
  chatId: metrics.chatId,
  range: metrics.range,
  storyFloors: metrics.storyFloors,
  taggedFloors: metrics.taggedFloors,
  passRate,
  zeroTagFloorsCount: metrics.zeroTagFloors.length,
  zeroTagFloors: metrics.zeroTagFloors.slice(0, 20),
  silentSoftRefusalSuspects: metrics.silentSoftRefusalSuspects,
  totalFrames: metrics.totalFrames,
  povFrames: metrics.povFrames,
  povPct,
  counts: {
    headcountMismatch: metrics.headcountMismatch.length,
    povFullBody: metrics.povFullBody.length,
    povBoyMissingHeadOut: metrics.povBoyMissingHeadOut.length,
    povBoyHasFaceOrHair: metrics.povBoyHasFaceOrHair.length,
    pov3Plus: metrics.pov3Plus.length,
    povOnKissLickBackhug: metrics.povOnKissLickBackhug.length,
    povMultiHandRisk: metrics.povMultiHandRisk.length,
    closedEyesEyeColor: metrics.closedEyesEyeColor.length,
    closedEyesLooking: metrics.closedEyesLooking.length,
    shoesInUpperCloseup: metrics.shoesInUpperCloseup.length,
    placeholderOutfit: metrics.placeholderOutfit.length,
    unpairedSourceTarget: metrics.unpairedSourceTarget.length,
    internalIdLeak: metrics.internalIdLeak.length,
    forbiddenTokens: metrics.forbiddenTokens.length,
    extraPollutionMedicalOrJobOrBag: metrics.extraPollutionMedicalOrJobOrBag.length,
    clothedWithPrivateAnatomy: metrics.clothedWithPrivateAnatomy.length,
    upperBodyMissingBottomWithLowerExposure: metrics.upperBodyMissingBottomWithLowerExposure.length,
    publicRoomNudeOrCum: metrics.publicRoomNudeOrCum.length,
    staleCumWithoutProse: metrics.staleCumWithoutProse.length,
    outerFilterLeak: metrics.outerFilterLeak.length,
    identitySplits: metrics.identitySplits.length,
    // Legacy / cross-genre probes
    negatedItemLeak: metrics.negatedItemLeak.length,
    kinshipClonePhrase: metrics.kinshipClonePhrase.length,
    colorBleedTrait: metrics.colorBleedTrait.length,
    elderlyAsBoy: metrics.elderlyAsBoy.length,
    povEmptyObserverShell: metrics.povEmptyObserverShell.length,
    povSingleHandPlural: metrics.povSingleHandPlural.length,
    multiCharOrderViolation: metrics.multiCharOrderViolation.length,
    ambiguousMirrorMulti: metrics.ambiguousMirrorMulti.length,
    misplacedSpecialWear: metrics.misplacedSpecialWear.length,
    genderLookMismatch: metrics.genderLookMismatch.length,
    snapshotDirtyBodies: metrics.snapshotDirtyBodies.length,
    sparseGirlProfiles: metrics.sparseGirlProfiles.length,
    exactDuplicateGirlHair: metrics.exactDuplicateGirlHair.length,
    dressAndTopBottomOverlap: metrics.dressAndTopBottomOverlap.length,
    wardrobeConflictsBlocked: metrics.wardrobeConflictsBlocked,
    closetPresetsSaved: metrics.closetPresetStats.totalPresets,
  },
  identitySplits: metrics.identitySplits,
  samples: {
    extraPollutionMedicalOrJobOrBag: metrics.extraPollutionMedicalOrJobOrBag.slice(0, 6),
    clothedWithPrivateAnatomy: metrics.clothedWithPrivateAnatomy.slice(0, 6),
    upperBodyMissingBottomWithLowerExposure: metrics.upperBodyMissingBottomWithLowerExposure.slice(0, 6),
    povMultiHandRisk: metrics.povMultiHandRisk.slice(0, 6),
    unpairedSourceTarget: metrics.unpairedSourceTarget.slice(0, 6),
    headcountMismatch: metrics.headcountMismatch.slice(0, 6),
    negatedItemLeak: metrics.negatedItemLeak.slice(0, 6),
    kinshipClonePhrase: metrics.kinshipClonePhrase.slice(0, 6),
    colorBleedTrait: metrics.colorBleedTrait.slice(0, 6),
    elderlyAsBoy: metrics.elderlyAsBoy.slice(0, 6),
    povEmptyObserverShell: metrics.povEmptyObserverShell.slice(0, 6),
    povSingleHandPlural: metrics.povSingleHandPlural.slice(0, 6),
    multiCharOrderViolation: metrics.multiCharOrderViolation.slice(0, 6),
    ambiguousMirrorMulti: metrics.ambiguousMirrorMulti.slice(0, 6),
    misplacedSpecialWear: metrics.misplacedSpecialWear.slice(0, 6),
    genderLookMismatch: metrics.genderLookMismatch.slice(0, 6),
    snapshotDirtyBodies: metrics.snapshotDirtyBodies.slice(0, 6),
    sparseGirlProfiles: metrics.sparseGirlProfiles.slice(0, 6),
    exactDuplicateGirlHair: metrics.exactDuplicateGirlHair.slice(0, 6),
  },
};

console.log(JSON.stringify(summary, null, 2));
console.log('\n=== Markdown 趋势表行（可直接复制到 docs/VERSION_AUDIT_LOG.md）===');
console.log(
  `| **vX.Y.Z** | ${metrics.range}<br>${metrics.storyFloors}楼 / ${metrics.totalFrames}帧 | ${passRate} (${metrics.taggedFloors}/${metrics.storyFloors})<br>静默0图:${metrics.silentSoftRefusalSuspects.length} | ${povPct} (${metrics.povFrames}/${metrics.totalFrames}) | 公共误露:${summary.counts.publicRoomNudeOrCum} / 残cum:${summary.counts.staleCumWithoutProse} | 穿衣私密:${summary.counts.clothedWithPrivateAnatomy} / 裁下装露:${summary.counts.upperBodyMissingBottomWithLowerExposure} | extra污染:${summary.counts.extraPollutionMedicalOrJobOrBag} | 身份分裂:${summary.counts.identitySplits} | 闭眼冲突:${summary.counts.closedEyesEyeColor + summary.counts.closedEyesLooking} | 占位:${summary.counts.placeholderOutfit} / 鞋袜:${summary.counts.shoesInUpperCloseup} / 禁词:${summary.counts.forbiddenTokens} |`,
);

if (args.jsonOut) {
  await fs.writeFile(args.jsonOut, JSON.stringify({ summary, metrics }, null, 2), 'utf8');
}
