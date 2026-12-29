import type { NaiArtistPreset } from '@/state/settings';

// Builtins stay outside settings so updates can refresh them without rewriting user presets.
export const BUILTIN_NAI_ARTISTS: readonly NaiArtistPreset[] = [
  {
    id: 'bi_default',
    name: '默认画师串',
    prompt:
      '0.8::nnmbpx::,0.8::artist:yalmyu::,0.1::smilesmile1312,::,  artist:sh_(shinh), 0.4::chen bin::,0.4::dayama::,healthyman,bacheally,',
    quality: '',
    negative: '',
  },
];

export interface ArtistPlacementCandidate {
  raw: string;
  confidence: 'high' | 'possible';
}

export interface ArtistPlacementAnalysis {
  hasMisplacedArtists: boolean;
  candidates: ArtistPlacementCandidate[];
  styleConflicts: string[];
  suggestedArtist: string;
  suggestedQuality: string;
}

const WEIGHTED_BLOCK = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))::((?:(?!::)[\s\S])*)::$/;
const ARTIST_PREFIX = /^artist\s*:\s*(?=\S)/i;
const ARTIST_ALIAS = /^(?:[\p{L}\p{N}][\p{L}\p{N}_. '-]*\s*)?\([\p{L}\p{N}][\p{L}\p{N}_. '-]*\)$/u;
const IDENTIFIER = /^(?=.*\p{L})[\p{L}\p{N}_-]+$/u;
const HANDLE = /^(?=(?:.*\p{L}){2})(?=.*\d)[\p{L}\p{N}_-]+$/u;
const REALISM = /^(?:realistic|photorealistic|photorealism|photo realistic)$/;
const QUALITY_TAGS = new Set([
  'masterpiece', 'absurdres', 'ultra detailed', 'detailed', 'depth of field', 'highres',
  'lowres', 'original', 'hyperdetailed skin', 'highly detailed skin', 'realistic', 'cinematic',
  'intricate details', 'finely detailed features', 'illustration', 'full color', 'location',
  'no text', 'artist collaboration', 'anime', 'manga', 'bokeh', 'monochrome', 'sunlight',
  'backlighting', 'rimlight', 'film grain', 'hdr', 'sharp focus',
]);

function splitSegments(text: string): string[] {
  const segments: string[] = [];
  let start = 0;
  let weighted = false;
  let parentheses = 0;
  for (const match of text.matchAll(/::|[(),]/g)) {
    const token = match[0];
    if (token === '::') weighted = !weighted;
    if (weighted) continue;
    if (token === '(') parentheses++;
    if (token === ')') parentheses = Math.max(0, parentheses - 1);
    if (token === ',' && parentheses === 0) {
      segments.push(text.slice(start, match.index).trim());
      start = match.index + 1;
    }
  }
  segments.push(text.slice(start).trim());
  return segments.filter(Boolean);
}

function tagKey(tag: string): string {
  return tag.replace(ARTIST_PREFIX, '').toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function isQualityTag(key: string): boolean {
  return QUALITY_TAGS.has(key) || REALISM.test(key) ||
    /\b(?:quality|aesthetic|lighting|shading)\b|^(?:\d+[kpd]|year \d{4}|rating\s*:.*|general|sensitive|questionable|explicit)$/.test(key);
}

function positiveTags(raw: string): { weighted: boolean; tags: string[] } {
  const block = raw.match(WEIGHTED_BLOCK);
  if (block && Number(block[1]) > 0) return { weighted: true, tags: splitSegments(block[2]) };
  return { weighted: false, tags: raw.includes('::') ? [] : [raw] };
}

const BUILTIN_NAMES = new Set(BUILTIN_NAI_ARTISTS.flatMap(preset =>
  splitSegments(preset.prompt).flatMap(raw => positiveTags(raw).tags.map(tagKey)),
));

export function analyzeArtistPlacement(artist: string, quality: string): ArtistPlacementAnalysis {
  const segments = splitSegments(quality).map(raw => {
    const { weighted, tags } = positiveTags(raw);
    const keys = tags.map(tagKey);
    const eligible = tags.length > 0 && !keys.some(isQualityTag);
    const high = eligible && tags.some((tag, index) =>
      ARTIST_PREFIX.test(tag) || BUILTIN_NAMES.has(keys[index]) || (weighted && ARTIST_ALIAS.test(tag)),
    );
    const identifierBlock = eligible && weighted && tags.every(tag => IDENTIFIER.test(tag));
    return {
      raw, keys, high, identifierBlock,
      possible: identifierBlock && (tags.length > 1 || tags.every(tag => HANDLE.test(tag))),
    };
  });

  const candidates: ArtistPlacementCandidate[] = [];
  const remaining: string[] = [];
  segments.forEach((segment, index) => {
    const inWeightedRun = !artist.trim() && segment.identifierBlock &&
      (segments[index - 1]?.identifierBlock || segments[index + 1]?.identifierBlock);
    if (segment.high || inWeightedRun || segment.possible) {
      candidates.push({ raw: segment.raw, confidence: segment.high || inWeightedRun ? 'high' : 'possible' });
    } else {
      remaining.push(segment.raw);
    }
  });

  const hasMisplacedArtists = candidates.length > 0;
  const styleConflicts = (artist.trim() || hasMisplacedArtists) &&
    segments.some(segment => segment.keys.some(key => REALISM.test(key)))
    ? ['写实风格词可能与画师串的画风相互影响，可按预期画风调整。']
    : [];

  return {
    hasMisplacedArtists,
    candidates,
    styleConflicts,
    suggestedArtist: hasMisplacedArtists
      ? [...splitSegments(artist), ...candidates.map(candidate => candidate.raw)].join(', ')
      : artist,
    suggestedQuality: hasMisplacedArtists ? remaining.join(', ') : quality,
  };
}
