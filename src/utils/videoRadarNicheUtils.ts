import { normalizeNicheKey } from './nicheKeyUtils.ts';

export interface RadarNicheSignatureInput {
  primaryNiche?: string | null;
  secondaryNiches?: readonly (string | null | undefined)[] | null;
  targetAudience?: string | null;
  language?: string | null;
  creatorPersona?: string | null;
}

function normalizeSignatureField(raw: string | null | undefined, maxLen = 160): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function fnv1aHex8(input: string): string {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * Computes a deterministic, URL-safe signature for a profile's VideoRadar niche
 * identity from `(primaryNiche, secondaryNiches/pillars, targetAudience, language, creatorPersona)`.
 * Any change to any of these fields produces a distinct signature so caches and
 * "For You" feeds invalidate cleanly with zero stale-niche bleed.
 */
export function computeRadarNicheSignature(input: RadarNicheSignatureInput): string {
  const primaryNorm = normalizeSignatureField(input.primaryNiche, 120);
  const primaryKey = normalizeNicheKey(primaryNorm) || 'global';

  const seenSecondary = new Set<string>();
  const secondaryList: string[] = [];
  for (const raw of input.secondaryNiches || []) {
    const clean = normalizeSignatureField(raw, 100);
    if (!clean || clean === primaryNorm || seenSecondary.has(clean)) continue;
    seenSecondary.add(clean);
    secondaryList.push(clean);
    if (secondaryList.length >= 6) break;
  }
  secondaryList.sort();

  const audienceNorm = normalizeSignatureField(input.targetAudience, 200);
  const langNorm = normalizeSignatureField(input.language, 48) || 'english';
  const personaNorm = normalizeSignatureField(input.creatorPersona, 32);

  const canonicalPayload = JSON.stringify({
    p: primaryNorm,
    s: secondaryList,
    a: audienceNorm,
    l: langNorm,
    ...(personaNorm && personaNorm !== 'any' ? { cp: personaNorm } : {}),
  });

  return `${primaryKey.slice(0, 36)}_${fnv1aHex8(canonicalPayload)}`;
}

/**
 * Normalizes a `(userId, profileId)` tuple into a deterministic scope key.
 */
export function normalizeRadarProfileScopeKey(
  userId?: string | null,
  profileId?: string | null
): string {
  const cleanUser = String(userId || '').trim() || 'guest';
  const cleanProfile = String(profileId || '').trim() || 'default';
  return `${cleanUser}::${cleanProfile}`;
}

export interface ForYouFeedCacheKeyInput {
  userId?: string | null;
  profileId?: string | null;
  nicheSignature?: string | null;
  perspective?: 'discover' | 'for_you' | string;
  tab?: string;
  nicheKey?: string | null;
  sortBy?: string;
  seed?: string | null;
  keyword?: string | null;
  minViews?: number;
  maxViews?: number;
  minOutlier?: number;
  maxOutlier?: number;
  minEngagement?: number;
  maxEngagement?: number;
  postedWithinDays?: number;
  channels?: readonly string[];
  targetLanguage?: string | null;
  videoFormat?: string | null;
  limit?: number;
  offset?: number;
}

/**
 * Builds a cache key strictly scoped to `(userId, profileId, nicheSignature)` plus query filters.
 */
export function buildForYouFeedCacheKey(input: ForYouFeedCacheKeyInput): string {
  const scopeKey = normalizeRadarProfileScopeKey(input.userId, input.profileId);
  const sig = String(input.nicheSignature || '').trim() || normalizeNicheKey(input.nicheKey) || 'none';
  const channels = Array.isArray(input.channels)
    ? [...input.channels].map((c) => String(c || '').trim().toLowerCase()).filter(Boolean).sort().join(',')
    : '';
  const fmt = String(input.videoFormat || '').trim().toLowerCase();

  return [
    scopeKey,
    `sig=${sig}`,
    `p=${input.perspective || 'default'}`,
    `t=${input.tab || 'all'}`,
    `nk=${normalizeNicheKey(input.nicheKey) || ''}`,
    `s=${input.sortBy || 'outlier_score'}`,
    `sd=${input.sortBy === 'fresh_mix' ? String(input.seed || 'default') : ''}`,
    `kw=${String(input.keyword || '').trim().toLowerCase()}`,
    `mv=${typeof input.minViews === 'number' ? input.minViews : ''}`,
    `xv=${typeof input.maxViews === 'number' ? input.maxViews : ''}`,
    `mo=${typeof input.minOutlier === 'number' ? input.minOutlier : ''}`,
    `xo=${typeof input.maxOutlier === 'number' ? input.maxOutlier : ''}`,
    `me=${typeof input.minEngagement === 'number' ? input.minEngagement : ''}`,
    `xe=${typeof input.maxEngagement === 'number' ? input.maxEngagement : ''}`,
    `pwd=${typeof input.postedWithinDays === 'number' ? input.postedWithinDays : ''}`,
    `ch=${channels}`,
    `lang=${normalizeSignatureField(input.targetLanguage, 40) || 'english'}`,
    ...(fmt && fmt !== 'all' ? [`fmt=${fmt}`] : []),
    `lim=${typeof input.limit === 'number' ? input.limit : 100}`,
    `off=${typeof input.offset === 'number' ? input.offset : 0}`,
  ].join('|');
}
