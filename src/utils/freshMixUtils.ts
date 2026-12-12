export type ReelInteractionType = 'viewed' | 'played' | 'skipped' | 'saved';

export const VALID_REEL_INTERACTIONS = new Set<ReelInteractionType>([
  'viewed',
  'played',
  'skipped',
  'saved',
]);

export interface ReelImpressionInputItem {
  shortcode: string;
  interaction: ReelInteractionType;
}

export interface ReelImpressionRecord {
  user_id: string;
  shortcode: string;
  seen_count: number;
  last_seen_at: string;
  interaction: ReelInteractionType;
}

export const IMPRESSION_STALE_DAYS = 14;
export const IMPRESSION_STALE_MS = IMPRESSION_STALE_DAYS * 24 * 60 * 60 * 1000;

const INTERACTION_RANK: Record<ReelInteractionType, number> = {
  viewed: 1,
  played: 2,
  saved: 3,
  skipped: 4,
};

export function normalizeReelInteraction(raw: unknown): ReelInteractionType | null {
  const val = String(raw || '').trim().toLowerCase() as ReelInteractionType;
  return VALID_REEL_INTERACTIONS.has(val) ? val : null;
}

/**
 * Preserves higher-priority interactions so `"skipped"` or `"saved"` is never downgraded
 * back to `"viewed"` (or `"played"`).
 */
export function prioritizeInteraction(
  existing: ReelInteractionType | null | undefined,
  incoming: ReelInteractionType
): ReelInteractionType {
  if (!existing) return incoming;
  return INTERACTION_RANK[incoming] >= INTERACTION_RANK[existing] ? incoming : existing;
}

/**
 * Deduplicates incoming impression items by shortcode, merging duplicate entries
 * via `prioritizeInteraction`.
 */
export function dedupeImpressionItems(
  items: ReadonlyArray<{ shortcode: string; interaction: unknown }>
): ReelImpressionInputItem[] {
  const map = new Map<string, ReelImpressionTypeWrapper>();
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const code = String(item.shortcode || '').trim();
    const interaction = normalizeReelInteraction(item.interaction);
    if (!code || !interaction) continue;
    const prev = map.get(code);
    if (prev) {
      prev.interaction = prioritizeInteraction(prev.interaction, interaction);
    } else {
      map.set(code, { shortcode: code, interaction });
    }
  }
  return Array.from(map.values());
}

interface ReelImpressionTypeWrapper {
  shortcode: string;
  interaction: ReelInteractionType;
}

/**
 * Deterministic 32-bit FNV-1a -> SplitMix32 hash mapped cleanly to [0, 1).
 * Same `(seed + ":" + shortcode)` ALWAYS returns the exact same float across pages
 * (`offset=0`, `offset=16`, etc.), while changing `seed` produces a completely fresh mix.
 */
export function hashSeed(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  // Final avalanche mix for strong uniformity
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export interface FreshMixCandidate {
  shortcode: string;
  views?: number | null;
  outlier_score?: number | null;
  posted_at?: string | null;
  updated_at?: string | null;
}

export interface BuildFreshMixResult<T extends FreshMixCandidate> {
  orderedReels: T[];
  unseenRemaining: number;
  seenFallbackCount: number;
  skippedExcludedCount: number;
}

function getReelTimestampMs(reel: FreshMixCandidate): number {
  const p = reel.posted_at ? Date.parse(reel.posted_at) : Number.NaN;
  if (Number.isFinite(p)) return p;
  const u = reel.updated_at ? Date.parse(reel.updated_at) : Number.NaN;
  return Number.isFinite(u) ? u : 0;
}

function getPerformanceScore(reel: FreshMixCandidate): number {
  const outlier =
    typeof reel.outlier_score === 'number' && Number.isFinite(reel.outlier_score) && reel.outlier_score > 0
      ? reel.outlier_score
      : 0;
  const views =
    typeof reel.views === 'number' && Number.isFinite(reel.views) && reel.views > 0
      ? reel.views
      : 0;
  // Blend outlier multiplier with log10(views) so true breakouts & viral hits stay in top 70%
  return outlier * 10 + Math.log10(Math.max(1, views));
}

/**
 * Applies the Fresh Mix anti-repeat ordering algorithm:
 * 1. Permanently excludes Reels with `interaction === 'skipped'`.
 * 2. Splits remaining Reels into Unseen Pool (never seen OR last seen > 14 days ago)
 *    and Seen Pool (seen within last 14 days, sorted by `last_seen_at ASC`).
 * 3. Splits Unseen Pool into 3 deduplicated buckets interleaved 7-2-1 (70% high-outlier/views,
 *    20% newest, 10% under-the-radar niche discoveries), each deterministically ordered
 *    using `hashSeed(seed + ":" + bucket + ":" + shortcode)`.
 * 4. Appends Seen Pool strictly AFTER all Unseen Reels are exhausted.
 */
export function buildFreshMixOrder<T extends FreshMixCandidate>(params: {
  reels: readonly T[];
  impressionsByShortcode: ReadonlyMap<string, Pick<ReelImpressionRecord, 'interaction' | 'last_seen_at'>>;
  seed: string;
  nowMs?: number;
}): BuildFreshMixResult<T> {
  const nowMs = typeof params.nowMs === 'number' && Number.isFinite(params.nowMs) ? params.nowMs : Date.now();
  const seed = String(params.seed || 'default-session').trim() || 'default-session';

  const unseen: T[] = [];
  const seenRecent: Array<{ reel: T; lastSeenMs: number }> = [];
  let skippedExcludedCount = 0;

  for (const reel of params.reels) {
    const imp = params.impressionsByShortcode.get(reel.shortcode);
    if (imp?.interaction === 'skipped') {
      skippedExcludedCount += 1;
      continue;
    }
    const lastSeenMs = imp?.last_seen_at ? Date.parse(imp.last_seen_at) : Number.NaN;
    if (!imp || !Number.isFinite(lastSeenMs) || nowMs - lastSeenMs > IMPRESSION_STALE_MS) {
      unseen.push(reel);
    } else {
      seenRecent.push({ reel, lastSeenMs });
    }
  }

  // Partition Unseen Pool into 3 mutually exclusive buckets:
  // ~70% high-outlier/high-view, ~20% newest, ~10% under-the-radar discoveries
  const n = unseen.length;
  const highTarget = n === 0 ? 0 : Math.max(1, Math.round(n * 0.7));
  const newestTarget = n <= 1 ? 0 : Math.max(n >= 4 ? 1 : 0, Math.round(n * 0.2));

  const usedCodes = new Set<string>();

  const byPerf = [...unseen].sort((a, b) => {
    const diff = getPerformanceScore(b) - getPerformanceScore(a);
    if (Math.abs(diff) > 1e-6) return diff;
    return hashSeed(`${seed}:tie:${a.shortcode}`) - hashSeed(`${seed}:tie:${b.shortcode}`);
  });
  const highBucketRaw = byPerf.slice(0, highTarget);
  for (const r of highBucketRaw) usedCodes.add(r.shortcode);

  const remainingAfterHigh = unseen.filter((r) => !usedCodes.has(r.shortcode));
  const byNewest = [...remainingAfterHigh].sort((a, b) => {
    const diff = getReelTimestampMs(b) - getReelTimestampMs(a);
    if (diff !== 0) return diff;
    return hashSeed(`${seed}:newtie:${a.shortcode}`) - hashSeed(`${seed}:newtie:${b.shortcode}`);
  });
  const newestBucketRaw = byNewest.slice(0, newestTarget);
  for (const r of newestBucketRaw) usedCodes.add(r.shortcode);

  const discoveryBucketRaw = unseen.filter((r) => !usedCodes.has(r.shortcode));

  // Deterministically shuffle each bucket using `seed`
  const highBucket = [...highBucketRaw].sort(
    (a, b) => hashSeed(`${seed}:high:${a.shortcode}`) - hashSeed(`${seed}:high:${b.shortcode}`)
  );
  const newestBucket = [...newestBucketRaw].sort(
    (a, b) => hashSeed(`${seed}:new:${a.shortcode}`) - hashSeed(`${seed}:new:${b.shortcode}`)
  );
  const discoveryBucket = [...discoveryBucketRaw].sort(
    (a, b) => hashSeed(`${seed}:disc:${a.shortcode}`) - hashSeed(`${seed}:disc:${b.shortcode}`)
  );

  // Interleave Unseen Pool in 7-2-1 pattern
  const orderedUnseen: T[] = [];
  let hi = 0;
  let ni = 0;
  let di = 0;

  while (hi < highBucket.length || ni < newestBucket.length || di < discoveryBucket.length) {
    for (let k = 0; k < 7 && hi < highBucket.length; k += 1) {
      orderedUnseen.push(highBucket[hi++]);
    }
    for (let k = 0; k < 2 && ni < newestBucket.length; k += 1) {
      orderedUnseen.push(newestBucket[ni++]);
    }
    if (di < discoveryBucket.length) {
      orderedUnseen.push(discoveryBucket[di++]);
    }
    // If high & discovery emptied, drain remaining newest; if high & newest emptied, drain discovery
    if (hi >= highBucket.length && ni >= newestBucket.length) {
      while (di < discoveryBucket.length) orderedUnseen.push(discoveryBucket[di++]);
    } else if (hi >= highBucket.length && di >= discoveryBucket.length) {
      while (ni < newestBucket.length) orderedUnseen.push(newestBucket[ni++]);
    }
  }

  // Sort Seen Pool oldest-seen first (`last_seen_at ASC`) with deterministic tie-breaker
  seenRecent.sort((a, b) => {
    if (a.lastSeenMs !== b.lastSeenMs) return a.lastSeenMs - b.lastSeenMs;
    return hashSeed(`${seed}:seen:${a.reel.shortcode}`) - hashSeed(`${seed}:seen:${b.reel.shortcode}`);
  });

  const orderedReels = [...orderedUnseen, ...seenRecent.map((s) => s.reel)];

  return {
    orderedReels,
    unseenRemaining: orderedUnseen.length,
    seenFallbackCount: seenRecent.length,
    skippedExcludedCount,
  };
}

export interface ForYouCandidate extends FreshMixCandidate {
  title?: string | null;
  caption?: string | null;
  creator_handle?: string | null;
  engagement_rate?: number | null;
  niche_tags?: string[] | null;
  trend_keywords?: string[] | null;
  search_tags?: string[] | null;
}

function buildNormalizedDnaTerms(params: {
  nicheKey?: string | null;
  interestTags?: readonly string[];
  nicheKeywords?: readonly string[];
}): { phrases: string[]; tokens: string[] } {
  const phraseSet = new Set<string>();
  const tokenSet = new Set<string>();

  const addPhrase = (raw: string) => {
    const cleaned = String(raw || '')
      .toLowerCase()
      .replace(/[_-]+/g, ' ')
      .replace(/[^\w\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) return;
    if (cleaned.length >= 3) phraseSet.add(cleaned);
    for (const part of cleaned.split(' ')) {
      if (part.length >= 3) tokenSet.add(part);
    }
  };

  if (params.nicheKey) addPhrase(params.nicheKey);
  for (const tag of params.interestTags || []) addPhrase(tag);
  for (const kw of params.nicheKeywords || []) addPhrase(kw);

  return {
    phrases: Array.from(phraseSet),
    tokens: Array.from(tokenSet),
  };
}

export function scoreReelForPersonalization(
  reel: ForYouCandidate,
  dnaTerms: { phrases: readonly string[]; tokens: readonly string[] },
  trackedHandles?: ReadonlySet<string>
): number {
  const tagPool = [
    ...(Array.isArray(reel.niche_tags) ? reel.niche_tags : []),
    ...(Array.isArray(reel.trend_keywords) ? reel.trend_keywords : []),
    ...(Array.isArray(reel.search_tags) ? reel.search_tags : []),
  ]
    .map((t) => String(t || '').toLowerCase().replace(/[_-]+/g, ' ').trim())
    .filter(Boolean);
  const tagHaystack = tagPool.join(' ');
  const textHaystack = `${reel.title || ''} ${reel.caption || ''} ${reel.creator_handle || ''}`.toLowerCase();

  let tagScore = 0;
  let textScore = 0;
  for (const phrase of dnaTerms.phrases) {
    if (tagHaystack.includes(phrase)) tagScore += 35;
    if (textHaystack.includes(phrase)) textScore += 22;
  }
  for (const tok of dnaTerms.tokens) {
    if (tagHaystack.includes(tok)) tagScore += 14;
    if (textHaystack.includes(tok)) textScore += 10;
  }

  const cappedRelevance = Math.min(90, tagScore) + Math.min(75, textScore);
  const cleanHandle = String(reel.creator_handle || '').trim().replace(/^@+/, '').toLowerCase();
  const trackedBonus = cleanHandle && trackedHandles?.has(cleanHandle) ? 25 : 0;

  const outlier =
    typeof reel.outlier_score === 'number' && Number.isFinite(reel.outlier_score) && reel.outlier_score > 0
      ? Math.min(25, reel.outlier_score)
      : 0;
  const eng =
    typeof reel.engagement_rate === 'number' && Number.isFinite(reel.engagement_rate) && reel.engagement_rate > 0
      ? Math.min(25, reel.engagement_rate)
      : 0;
  const views =
    typeof reel.views === 'number' && Number.isFinite(reel.views) && reel.views > 0
      ? reel.views
      : 0;
  const performanceScore = outlier * 6 + eng * 2.5 + Math.log10(Math.max(1, views)) * 3.5;

  return cappedRelevance + trackedBonus + performanceScore;
}

/**
 * Ranks Reels for the personalized "For You" feed perspective:
 * 1. Permanently excludes Reels with `interaction === 'skipped'`.
 * 2. Keeps Unseen Reels ahead of recently Seen Reels (14-day window).
 * 3. Ranks Unseen Reels by Creator DNA / niche / interest-tag affinity + tracked creator
 *    affinity + outlier/engagement/view momentum, yielding an ordering clearly distinct
 *    from broad un-personalized "Discover" Fresh Mix.
 */
export function buildForYouPersonalizationOrder<T extends ForYouCandidate>(params: {
  reels: readonly T[];
  impressionsByShortcode: ReadonlyMap<string, Pick<ReelImpressionRecord, 'interaction' | 'last_seen_at'>>;
  nicheKey?: string | null;
  interestTags?: readonly string[];
  nicheKeywords?: readonly string[];
  trackedHandles?: ReadonlySet<string>;
  seed: string;
  nowMs?: number;
}): BuildFreshMixResult<T> {
  const nowMs = typeof params.nowMs === 'number' && Number.isFinite(params.nowMs) ? params.nowMs : Date.now();
  const seed = String(params.seed || 'default-session').trim() || 'default-session';

  const dnaTerms = buildNormalizedDnaTerms({
    nicheKey: params.nicheKey,
    interestTags: params.interestTags,
    nicheKeywords: params.nicheKeywords,
  });

  const unseenScored: Array<{ reel: T; score: number; tie: number }> = [];
  const seenRecent: Array<{ reel: T; lastSeenMs: number }> = [];
  let skippedExcludedCount = 0;

  for (const reel of params.reels) {
    const imp = params.impressionsByShortcode.get(reel.shortcode);
    if (imp?.interaction === 'skipped') {
      skippedExcludedCount += 1;
      continue;
    }
    const lastSeenMs = imp?.last_seen_at ? Date.parse(imp.last_seen_at) : Number.NaN;
    if (!imp || !Number.isFinite(lastSeenMs) || nowMs - lastSeenMs > IMPRESSION_STALE_MS) {
      unseenScored.push({
        reel,
        score: scoreReelForPersonalization(reel, dnaTerms, params.trackedHandles),
        tie: hashSeed(`${seed}:for_you:${reel.shortcode}`),
      });
    } else {
      seenRecent.push({ reel, lastSeenMs });
    }
  }

  unseenScored.sort((a, b) => {
    const diff = b.score - a.score;
    if (Math.abs(diff) > 0.05) return diff;
    return a.tie - b.tie;
  });

  seenRecent.sort((a, b) => {
    if (a.lastSeenMs !== b.lastSeenMs) return a.lastSeenMs - b.lastSeenMs;
    return hashSeed(`${seed}:for_you_seen:${a.reel.shortcode}`) - hashSeed(`${seed}:for_you_seen:${b.reel.shortcode}`);
  });

  const orderedReels = [...unseenScored.map((s) => s.reel), ...seenRecent.map((s) => s.reel)];
  return {
    orderedReels,
    unseenRemaining: unseenScored.length,
    seenFallbackCount: seenRecent.length,
    skippedExcludedCount,
  };
}

