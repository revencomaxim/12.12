import type { SupabaseClient } from '@supabase/supabase-js';
import { setBoundedMapEntry, touchBoundedMapEntry } from '../../utils/boundedMap.ts';
import {
  classifyReelVideoFormat,
  normalizeVideoRadarFormat,
  type ClassifiableReelLike,
  type VideoRadarFormatId,
} from '../../utils/videoRadarFormats.ts';
import { normalizeVideoRadarId, toCanonicalVideoIdKey } from '../../utils/videoRadarSeenHistory.ts';
import { normalizeInstagramHandle } from '../reelsDatabaseService.ts';

export type RadarFeedbackSignal = 'more_like_this' | 'less_like_this' | 'remove';
export type ActiveRadarFeedbackSignal = 'more_like_this' | 'less_like_this';
export type RadarDurationBucket = 'short' | 'mid' | 'long';

export interface ExtractedReelTasteFeatures {
  videoFormat: VideoRadarFormatId | string;
  clusters: string[];
  keywords: string[];
  durationBucket: RadarDurationBucket | null;
  creatorHandle: string;
}

export interface RadarTasteSummary {
  topFormats: string[];
  topAngles: string[];
  topClusters: string[];
}

export interface RadarTasteVector {
  formats: Record<string, number>;
  clusters: Record<string, number>;
  keywords: Record<string, number>;
  durations: Record<string, number>;
  creators: Record<string, number>;
  summary: RadarTasteSummary;
}

export interface RadarTasteProfile {
  userId: string;
  profileId: string;
  signalCount: number;
  moreLikeThisCount: number;
  lessLikeThisCount: number;
  tasteVector: RadarTasteVector;
  summary: RadarTasteSummary;
  likedVideoIds: string[];
  dislikedVideoIds: string[];
  lastResetAt: string | null;
  updatedAt: string | null;
}

export interface RadarTasteFeedbackRow {
  user_id: string;
  profile_id: string;
  video_id: string;
  signal: ActiveRadarFeedbackSignal;
  features?: Partial<ExtractedReelTasteFeatures> | Record<string, unknown> | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface RadarTasteFeedbackResult {
  ok: true;
  videoId: string;
  signal: RadarFeedbackSignal;
  activeSignal: ActiveRadarFeedbackSignal | null;
  signalCount: number;
  tasteSummary: RadarTasteSummary;
  likedVideoIds: string[];
  profile: RadarTasteProfile;
}

export interface ReelTasteMetadataInput extends ClassifiableReelLike {
  shortcode?: string | null;
  video_id?: string | null;
  videoId?: string | null;
  videoFormat?: string | null;
  niche_clusters?: string[] | null;
  niche_tags?: string[] | null;
  clusters?: string[] | null;
  creator_handle?: string | null;
  creatorHandle?: string | null;
  duration?: number | null;
  duration_sec?: number | null;
  video_duration?: number | null;
  video_duration_sec?: number | null;
}

const HALF_LIFE_DAYS = 14;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const FEEDBACK_HISTORY_LIMIT = 60;
const MAX_CLUSTERS_PER_REEL = 6;
const MAX_KEYWORDS_PER_REEL = 8;
const MAX_AXIS_FORMAT_KEYS = 15;
const MAX_AXIS_CLUSTER_KEYS = 20;
const MAX_AXIS_KEYWORD_KEYS = 20;
const MAX_AXIS_CREATOR_KEYS = 20;
const CREATOR_AXIS_HARD_CAP = 0.15;
const MORE_LIKE_THIS_WEIGHT = 1.0;
const LESS_LIKE_THIS_WEIGHT = -0.35;

const TASTE_CACHE_MAX_SCOPES = 2_000;
const TASTE_CACHE_TTL_MS = 60_000;
const MEMORY_FEEDBACK_MAX_SCOPES = 2_000;

interface CachedTasteEntry {
  profile: RadarTasteProfile;
  cachedAt: number;
}

const tasteProfileCache = new Map<string, CachedTasteEntry>();
const memoryFeedbackByScope = new Map<string, RadarTasteFeedbackRow[]>();
const memoryResetAtByScope = new Map<string, string | null>();
let warnedMissingTasteTable = false;

const KEYWORD_STOPWORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'had', 'her', 'was',
  'one', 'our', 'out', 'day', 'get', 'has', 'him', 'his', 'how', 'man', 'new', 'now',
  'old', 'see', 'two', 'way', 'who', 'did', 'its', 'let', 'put', 'say', 'she', 'too',
  'use', 'with', 'from', 'that', 'this', 'your', 'they', 'what', 'when', 'have', 'will',
  'more', 'just', 'about', 'into', 'than', 'them', 'then', 'some', 'make', 'like', 'time',
  'very', 'know', 'take', 'want', 'year', 'good', 'most', 'only', 'over', 'such', 'even',
  'back', 'also', 'well', 'been', 'were', 'here', 'there', 'their', 'which', 'these',
  'those', 'because', 'could', 'would', 'should', 'after', 'before', 'every', 'still',
  'thing', 'things', 'really', 'going', 'being', 'where', 'while', 'never', 'always',
  // Generic social/IG filler words required to be excluded
  'video', 'videos', 'reel', 'reels', 'link', 'bio', 'follow', 'following', 'comment',
  'comments', 'share', 'save', 'saved', 'instagram', 'insta', 'shorts', 'tiktok', 'viral',
  'fyp', 'explore', 'trending', 'watch', 'watching', 'today', 'click', 'check', 'drop',
  'below', 'caption', 'part', 'tag', 'dm', 'subscribe',
]);

export function clearRadarTasteCachesForTests(): void {
  tasteProfileCache.clear();
  memoryFeedbackByScope.clear();
  memoryResetAtByScope.clear();
  warnedMissingTasteTable = false;
}

export function normalizeTasteProfileId(raw: unknown): string {
  const cleaned = typeof raw === 'string' ? raw.trim().slice(0, 80) : '';
  return cleaned || 'default';
}

function buildScopeKey(userId: string, profileId: string): string {
  return `${userId.trim()}:${normalizeTasteProfileId(profileId)}`;
}

function isPersistentDbUserId(userId: string): boolean {
  const uid = userId.trim();
  return Boolean(uid && uid !== 'guest' && uid !== 'local-user');
}

function isMissingTasteTableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as { code?: unknown; message?: unknown };
  const code = String(rec.code || '').trim();
  const msg = String(rec.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    ((msg.includes('user_radar_feedback') || msg.includes('user_radar_taste')) &&
      (msg.includes('does not exist') || msg.includes('schema cache')))
  );
}

function roundWeight(val: number): number {
  return Math.round(val * 10_000) / 10_000;
}

export function createEmptyTasteSummary(): RadarTasteSummary {
  return {
    topFormats: [],
    topAngles: [],
    topClusters: [],
  };
}

export function createEmptyTasteVector(): RadarTasteVector {
  return {
    formats: {},
    clusters: {},
    keywords: {},
    durations: {},
    creators: {},
    summary: createEmptyTasteSummary(),
  };
}

export function createEmptyTasteProfile(
  userId: string,
  profileId = 'default',
  lastResetAt: string | null = null
): RadarTasteProfile {
  const vector = createEmptyTasteVector();
  return {
    userId,
    profileId: normalizeTasteProfileId(profileId),
    signalCount: 0,
    moreLikeThisCount: 0,
    lessLikeThisCount: 0,
    tasteVector: vector,
    summary: vector.summary,
    likedVideoIds: [],
    dislikedVideoIds: [],
    lastResetAt,
    updatedAt: null,
  };
}

function resolveDurationBucket(reel: ReelTasteMetadataInput): RadarDurationBucket | null {
  const candidates = [
    reel.duration_sec,
    reel.duration,
    reel.video_duration_sec,
    reel.video_duration,
  ];
  for (const raw of candidates) {
    if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
      if (raw < 25) return 'short';
      if (raw <= 55) return 'mid';
      return 'long';
    }
  }
  return null;
}

const TASTE_BEAUTY_NAIL_CONTEXT_RE =
  /\b(nail\s*tech|nails|manicure|pedicure|acrylics?|biab|gel[\s-]?x|gel\s+polish|builder\s+gel|cuticle|press[\s-]?on\s+nails|nail\s+prep|lash\s*tech|eyelash|brow\s+lamination|balayage|hair\s+salon|hairstylist|makeup\s+tutorial|sephora|skincare\s+routine|esthetician|crochet|knitting)\b/i;

const TASTE_STRONG_FITNESS_ANCHOR_RE =
  /\b(gym|workout|barbell|dumbbell|deadlift|squat|bench\s*press|hypertrophy|glutes|calisthenics|cardio|protein|macros|creatine|bodybuilding|powerlifting|crossfit|kettlebell|pilates|yoga|weightlifting)\b/i;

const TASTE_BEAUTY_HOMONYM_STOPWORDS = new Set([
  'lifting',
  'lift',
  'prep',
  'cut',
  'tone',
  'pump',
  'set',
  'sets',
  'retention',
  'fitness',
  'gym',
  'workout',
]);

function isBeautyNailNonFitnessText(text: string): boolean {
  return TASTE_BEAUTY_NAIL_CONTEXT_RE.test(text) && !TASTE_STRONG_FITNESS_ANCHOR_RE.test(text);
}

function extractMeaningfulKeywords(titleRaw?: string | null, captionRaw?: string | null): string[] {
  const combinedRaw = `${String(titleRaw || '')} ${String(captionRaw || '')}`;
  const suppressFitnessHomonyms = isBeautyNailNonFitnessText(combinedRaw);

  const cleanText = (input: string): string[] => {
    const noUrls = input.replace(/https?:\/\/\S+|www\.\S+/gi, ' ');
    const noMentions = noUrls.replace(/@[A-Za-z0-9_.]+/g, ' ');
    // Remove excessive trailing hashtag blocks (#tag #tag #tag) while keeping single meaningful inline tags stripped of `#`
    const trimmedHashSpam = noMentions.replace(/(?:\s+#[A-Za-z0-9_]+){4,}\s*$/g, ' ');
    const normalized = trimmedHashSpam.replace(/#/g, ' ').toLowerCase();
    const rawTokens = normalized.split(/[^a-z0-9]+/).filter(Boolean);
    const tokens: string[] = [];
    for (const token of rawTokens) {
      if (token.length < 3 || token.length > 28) continue;
      if (/^\d+$/.test(token)) continue;
      if (KEYWORD_STOPWORDS.has(token)) continue;
      if (suppressFitnessHomonyms && TASTE_BEAUTY_HOMONYM_STOPWORDS.has(token)) continue;
      tokens.push(token);
    }
    return tokens;
  };

  const titleTokens = cleanText(String(titleRaw || ''));
  const captionTokens = cleanText(String(captionRaw || ''));

  const scoreByTerm = new Map<string, number>();
  const addTerm = (term: string, weight: number) => {
    if (!term || term.length < 3) return;
    scoreByTerm.set(term, (scoreByTerm.get(term) || 0) + weight);
  };

  // Title hook tokens & bigrams get priority weight
  for (let i = 0; i < titleTokens.length; i += 1) {
    addTerm(titleTokens[i], 2.2);
    if (i + 1 < titleTokens.length && titleTokens[i] !== titleTokens[i + 1]) {
      addTerm(`${titleTokens[i]} ${titleTokens[i + 1]}`, 2.6);
    }
  }

  for (let i = 0; i < Math.min(36, captionTokens.length); i += 1) {
    addTerm(captionTokens[i], 1.1);
    if (i + 1 < Math.min(28, captionTokens.length) && captionTokens[i] !== captionTokens[i + 1]) {
      addTerm(`${captionTokens[i]} ${captionTokens[i + 1]}`, 1.4);
    }
  }

  return Array.from(scoreByTerm.entries())
    .sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      // Prefer bigrams slightly on ties when equally supported
      return b[0].length - a[0].length;
    })
    .map(([term]) => term)
    .slice(0, MAX_KEYWORDS_PER_REEL);
}

function extractNormalizedClusters(reel: ReelTasteMetadataInput): string[] {
  const combinedRaw = `${String(reel.title || '')} ${String(reel.caption || '')} ${String(reel.creator_handle ?? reel.creatorHandle ?? '')}`;
  const suppressFitnessClusters = isBeautyNailNonFitnessText(combinedRaw);

  const sources: unknown[] = [
    ...(Array.isArray(reel.niche_clusters) ? reel.niche_clusters : []),
    ...(Array.isArray(reel.niche_tags) ? reel.niche_tags : []),
    ...(Array.isArray(reel.clusters) ? reel.clusters : []),
    ...(Array.isArray(reel.search_tags) ? reel.search_tags : []),
    ...(Array.isArray(reel.trend_keywords) ? reel.trend_keywords : []),
  ];

  const out: string[] = [];
  const seen = new Set<string>();

  for (const raw of sources) {
    if (typeof raw !== 'string') continue;
    let cleaned = raw.trim().toLowerCase().replace(/^#+/, '').replace(/\s+/g, ' ');
    if (!cleaned || cleaned.length < 2 || cleaned.length > 48) continue;
    // Skip internal bookkeeping tags
    if (
      cleaned.startsWith('ch:') ||
      cleaned.startsWith('lang:') ||
      cleaned.startsWith('fmt:') ||
      cleaned.startsWith('fmt2:') ||
      cleaned.startsWith('q:') ||
      cleaned.startsWith('src:')
    ) {
      continue;
    }
    if (KEYWORD_STOPWORDS.has(cleaned)) continue;
    if (suppressFitnessClusters && /\b(fitness|gym|workout|weightlifting|lifting|bodybuilding|strength)\b/i.test(cleaned)) {
      continue;
    }
    if (seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
    if (out.length >= MAX_CLUSTERS_PER_REEL) break;
  }

  return out;
}

/**
 * Deterministic 5-axis feature extractor (<1ms, zero LLM or transcript calls).
 */
export function extractReelTasteFeatures(
  reel: ReelTasteMetadataInput
): ExtractedReelTasteFeatures {
  const explicitFormat = normalizeVideoRadarFormat(reel.video_format ?? reel.videoFormat);
  const videoFormat =
    explicitFormat !== 'all' ? explicitFormat : classifyReelVideoFormat(reel).primaryFormat;

  const clusters = extractNormalizedClusters(reel);
  const keywords = extractMeaningfulKeywords(reel.title, reel.caption);
  const durationBucket = resolveDurationBucket(reel);

  const rawHandle = normalizeInstagramHandle(reel.creator_handle ?? reel.creatorHandle ?? '');
  const creatorHandle = rawHandle && rawHandle !== 'unknown' ? rawHandle : '';

  return {
    videoFormat,
    clusters,
    keywords,
    durationBucket,
    creatorHandle,
  };
}

function coerceStoredFeatures(
  rawFeatures: unknown,
  fallbackMeta?: ReelTasteMetadataInput | null
): ExtractedReelTasteFeatures {
  if (rawFeatures && typeof rawFeatures === 'object' && !Array.isArray(rawFeatures)) {
    const rec = rawFeatures as Record<string, unknown>;
    const fmtRaw = normalizeVideoRadarFormat(rec.videoFormat ?? rec.video_format);
    const clusters = Array.isArray(rec.clusters)
      ? rec.clusters
          .filter((c): c is string => typeof c === 'string' && c.trim().length > 1)
          .map((c) => c.trim().toLowerCase())
          .slice(0, MAX_CLUSTERS_PER_REEL)
      : [];
    const keywords = Array.isArray(rec.keywords)
      ? rec.keywords
          .filter((k): k is string => typeof k === 'string' && k.trim().length > 2)
          .map((k) => k.trim().toLowerCase())
          .slice(0, MAX_KEYWORDS_PER_REEL)
      : [];
    const durRaw = rec.durationBucket;
    const durationBucket: RadarDurationBucket | null =
      durRaw === 'short' || durRaw === 'mid' || durRaw === 'long' ? durRaw : null;
    const creatorHandle = normalizeInstagramHandle(
      typeof rec.creatorHandle === 'string' ? rec.creatorHandle : ''
    );

    if (fmtRaw !== 'all' || clusters.length > 0 || keywords.length > 0 || creatorHandle) {
      return {
        videoFormat:
          fmtRaw !== 'all'
            ? fmtRaw
            : fallbackMeta
              ? extractReelTasteFeatures(fallbackMeta).videoFormat
              : 'talking_head',
        clusters,
        keywords,
        durationBucket,
        creatorHandle: creatorHandle === 'unknown' ? '' : creatorHandle,
      };
    }
  }
  return extractReelTasteFeatures(fallbackMeta || {});
}

function saturateTopAxis(
  sums: Map<string, number>,
  scale: number,
  maxKeys: number,
  maxAbsMagnitude = 1.0
): Record<string, number> {
  const entries = Array.from(sums.entries())
    .map(([key, rawSum]) => {
      const saturated = Math.tanh(rawSum / scale) * maxAbsMagnitude;
      return [key, roundWeight(saturated)] as [string, number];
    })
    .filter(([, val]) => Math.abs(val) >= 0.01)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .slice(0, maxKeys);

  const out: Record<string, number> = {};
  for (const [k, v] of entries) {
    out[k] = v;
  }
  return out;
}

function topPositiveKeys(axis: Record<string, number>, limit: number, minThreshold = 0.05): string[] {
  return Object.entries(axis)
    .filter(([, v]) => typeof v === 'number' && v >= minThreshold)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([k]) => k);
}

/**
 * Pure deterministic taste vector aggregation over up to 60 recent feedback rows.
 * Uses 14-day exponential time decay + `Math.tanh` soft saturation + hard <= 0.15 creator cap.
 */
export function buildTasteProfileFromFeedbackRows(params: {
  userId: string;
  profileId: string;
  rows: RadarTasteFeedbackRow[];
  lastResetAt?: string | null;
  nowMs?: number;
}): RadarTasteProfile {
  const userId = String(params.userId || '').trim();
  const profileId = normalizeTasteProfileId(params.profileId);
  const nowMs = params.nowMs ?? Date.now();

  const recentRows = [...params.rows]
    .sort((a, b) => {
      const ta = Date.parse(a.updated_at || a.created_at || '') || 0;
      const tb = Date.parse(b.updated_at || b.created_at || '') || 0;
      return tb - ta;
    })
    .slice(0, FEEDBACK_HISTORY_LIMIT);

  if (recentRows.length === 0) {
    return createEmptyTasteProfile(userId, profileId, params.lastResetAt ?? null);
  }

  const formatSums = new Map<string, number>();
  const clusterSums = new Map<string, number>();
  const keywordSums = new Map<string, number>();
  const durationSums = new Map<string, number>();
  const creatorSums = new Map<string, number>();

  const likedVideoIds: string[] = [];
  const dislikedVideoIds: string[] = [];

  for (const row of recentRows) {
    const normVideoId = toCanonicalVideoIdKey(row.video_id);
    if (!normVideoId) continue;

    const signalWeight =
      row.signal === 'less_like_this' ? LESS_LIKE_THIS_WEIGHT : MORE_LIKE_THIS_WEIGHT;
    if (row.signal === 'less_like_this') {
      dislikedVideoIds.push(normVideoId);
    } else {
      likedVideoIds.push(normVideoId);
    }

    const rowTs = Date.parse(row.updated_at || row.created_at || '');
    const ageDays = Number.isFinite(rowTs) ? Math.max(0, (nowMs - rowTs) / MS_PER_DAY) : 0;
    const decay = Math.pow(0.5, ageDays / HALF_LIFE_DAYS);
    const effWeight = signalWeight * decay;

    const feats = coerceStoredFeatures(row.features);

    if (feats.videoFormat) {
      formatSums.set(feats.videoFormat, (formatSums.get(feats.videoFormat) || 0) + effWeight);
    }
    for (const cluster of feats.clusters.slice(0, MAX_CLUSTERS_PER_REEL)) {
      clusterSums.set(cluster, (clusterSums.get(cluster) || 0) + effWeight);
    }
    for (const kw of feats.keywords.slice(0, MAX_KEYWORDS_PER_REEL)) {
      keywordSums.set(kw, (keywordSums.get(kw) || 0) + effWeight);
    }
    if (feats.durationBucket) {
      durationSums.set(
        feats.durationBucket,
        (durationSums.get(feats.durationBucket) || 0) + effWeight
      );
    }
    if (feats.creatorHandle) {
      creatorSums.set(
        feats.creatorHandle,
        (creatorSums.get(feats.creatorHandle) || 0) + effWeight
      );
    }
  }

  const formats = saturateTopAxis(formatSums, 2.0, MAX_AXIS_FORMAT_KEYS, 1.0);
  const clusters = saturateTopAxis(clusterSums, 2.0, MAX_AXIS_CLUSTER_KEYS, 1.0);
  const keywords = saturateTopAxis(keywordSums, 2.2, MAX_AXIS_KEYWORD_KEYS, 1.0);
  const durations = saturateTopAxis(durationSums, 2.0, 3, 1.0);
  // HARD ANTI-CREATOR-TUNNELING CAP: creator affinity capped to <= 0.15 magnitude
  const creators = saturateTopAxis(
    creatorSums,
    2.5,
    MAX_AXIS_CREATOR_KEYS,
    CREATOR_AXIS_HARD_CAP
  );

  const summary: RadarTasteSummary = {
    topFormats: topPositiveKeys(formats, 3, 0.05),
    topAngles: topPositiveKeys(keywords, 4, 0.05),
    topClusters: topPositiveKeys(clusters, 3, 0.05),
  };

  const tasteVector: RadarTasteVector = {
    formats,
    clusters,
    keywords,
    durations,
    creators,
    summary,
  };

  const latestTs = recentRows[0]?.updated_at || recentRows[0]?.created_at || new Date(nowMs).toISOString();

  return {
    userId,
    profileId,
    signalCount: likedVideoIds.length + dislikedVideoIds.length,
    moreLikeThisCount: likedVideoIds.length,
    lessLikeThisCount: dislikedVideoIds.length,
    tasteVector,
    summary,
    likedVideoIds,
    dislikedVideoIds,
    lastResetAt: params.lastResetAt ?? null,
    updatedAt: latestTs,
  };
}

/**
 * Computes bounded taste affinity adjustment for a candidate reel against the user's taste profile.
 *
 * Guarantees:
 * - Total boost is bounded in [-14, +28] points (typically <= 30–35% of total score vs base DNA).
 * - Creator handle share is strictly capped <= 15% of max positive taste boost, so liked formats,
 *   clusters, and angles lift OTHER creators with similar creative styles instead of tunneling on 1 account.
 */
export function computeTasteAffinityScore(
  reel: ReelTasteMetadataInput,
  tasteProfile: RadarTasteProfile | null | undefined,
  maxPositiveBoost = 28
): {
  totalBoost: number;
  creatorComponent: number;
  styleComponent: number;
} {
  if (!tasteProfile || tasteProfile.signalCount <= 0) {
    return { totalBoost: 0, creatorComponent: 0, styleComponent: 0 };
  }

  const vec = tasteProfile.tasteVector;
  const feats = extractReelTasteFeatures(reel);

  const fmtAffinity = feats.videoFormat ? vec.formats[feats.videoFormat] || 0 : 0;

  let clusterSum = 0;
  let clusterHits = 0;
  for (const cluster of feats.clusters) {
    const w = vec.clusters[cluster];
    if (typeof w === 'number' && w !== 0) {
      clusterSum += w;
      clusterHits += 1;
    }
  }
  const clusterAffinity =
    clusterHits > 0 ? Math.max(-1, Math.min(1, clusterSum / Math.min(3, clusterHits))) : 0;

  let keywordSum = 0;
  let keywordHits = 0;
  for (const kw of feats.keywords) {
    const w = vec.keywords[kw];
    if (typeof w === 'number' && w !== 0) {
      keywordSum += w;
      keywordHits += 1;
    }
  }
  const keywordAffinity =
    keywordHits > 0 ? Math.max(-1, Math.min(1, keywordSum / Math.min(3, keywordHits))) : 0;

  const durationAffinity = feats.durationBucket ? vec.durations[feats.durationBucket] || 0 : 0;

  // Normalized style contribution (excludes creator handle; drives ~92% of potential boost)
  const rawStyleAffinity =
    fmtAffinity * 0.4 +
    clusterAffinity * 0.32 +
    keywordAffinity * 0.22 +
    durationAffinity * 0.06;

  const styleComponent = Math.max(
    -maxPositiveBoost * 0.5,
    Math.min(maxPositiveBoost * 0.92, rawStyleAffinity * maxPositiveBoost)
  );

  // Strictly cap creator contribution at <= 15% of maxPositiveBoost (and vec.creators already <= 0.15)
  const rawCreatorWeight = feats.creatorHandle ? vec.creators[feats.creatorHandle] || 0 : 0;
  const clampedCreatorWeight = Math.max(
    -CREATOR_AXIS_HARD_CAP,
    Math.min(CREATOR_AXIS_HARD_CAP, rawCreatorWeight)
  );
  const maxCreatorPoints = maxPositiveBoost * 0.15;
  const creatorComponent = Math.max(
    -maxCreatorPoints,
    Math.min(maxCreatorPoints, (clampedCreatorWeight / CREATOR_AXIS_HARD_CAP) * maxCreatorPoints)
  );

  const totalBoost = roundWeight(
    Math.max(-maxPositiveBoost * 0.5, Math.min(maxPositiveBoost, styleComponent + creatorComponent))
  );

  return {
    totalBoost,
    creatorComponent: roundWeight(creatorComponent),
    styleComponent: roundWeight(styleComponent),
  };
}

function hydrateTasteVector(raw: unknown): RadarTasteVector {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createEmptyTasteVector();
  }
  const rec = raw as Record<string, unknown>;
  const sanitizeAxis = (axis: unknown, maxKeys: number, cap = 1): Record<string, number> => {
    if (!axis || typeof axis !== 'object' || Array.isArray(axis)) return {};
    const out: Record<string, number> = {};
    let count = 0;
    for (const [k, v] of Object.entries(axis as Record<string, unknown>)) {
      if (count >= maxKeys) break;
      if (typeof v === 'number' && Number.isFinite(v)) {
        out[k] = roundWeight(Math.max(-cap, Math.min(cap, v)));
        count += 1;
      }
    }
    return out;
  };

  const formats = sanitizeAxis(rec.formats, MAX_AXIS_FORMAT_KEYS, 1);
  const clusters = sanitizeAxis(rec.clusters, MAX_AXIS_CLUSTER_KEYS, 1);
  const keywords = sanitizeAxis(rec.keywords, MAX_AXIS_KEYWORD_KEYS, 1);
  const durations = sanitizeAxis(rec.durations, 3, 1);
  const creators = sanitizeAxis(rec.creators, MAX_AXIS_CREATOR_KEYS, CREATOR_AXIS_HARD_CAP);

  const rawSummary =
    rec.summary && typeof rec.summary === 'object' && !Array.isArray(rec.summary)
      ? (rec.summary as Record<string, unknown>)
      : null;

  const cleanStrArr = (arr: unknown, limit: number): string[] =>
    Array.isArray(arr)
      ? arr.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, limit)
      : [];

  const summary: RadarTasteSummary = {
    topFormats:
      rawSummary && Array.isArray(rawSummary.topFormats)
        ? cleanStrArr(rawSummary.topFormats, 3)
        : topPositiveKeys(formats, 3, 0.05),
    topAngles:
      rawSummary && Array.isArray(rawSummary.topAngles)
        ? cleanStrArr(rawSummary.topAngles, 4)
        : topPositiveKeys(keywords, 4, 0.05),
    topClusters:
      rawSummary && Array.isArray(rawSummary.topClusters)
        ? cleanStrArr(rawSummary.topClusters, 3)
        : topPositiveKeys(clusters, 3, 0.05),
  };

  return {
    formats,
    clusters,
    keywords,
    durations,
    creators,
    summary,
  };
}

function getMemoryFeedbackRows(scopeKey: string): RadarTasteFeedbackRow[] {
  return touchBoundedMapEntry(memoryFeedbackByScope, scopeKey) || [];
}

function setMemoryFeedbackRows(scopeKey: string, rows: RadarTasteFeedbackRow[]): void {
  setBoundedMapEntry(
    memoryFeedbackByScope,
    scopeKey,
    rows.slice(0, FEEDBACK_HISTORY_LIMIT),
    MEMORY_FEEDBACK_MAX_SCOPES
  );
}

function upsertMemoryFeedbackRow(
  scopeKey: string,
  videoId: string,
  row: RadarTasteFeedbackRow | null
): RadarTasteFeedbackRow[] {
  const existing = getMemoryFeedbackRows(scopeKey);
  const filtered = existing.filter((r) => toCanonicalVideoIdKey(r.video_id) !== videoId);
  const next = row ? [row, ...filtered].slice(0, FEEDBACK_HISTORY_LIMIT) : filtered;
  setMemoryFeedbackRows(scopeKey, next);
  return next;
}

function updateTasteCache(scopeKey: string, profile: RadarTasteProfile): void {
  setBoundedMapEntry(
    tasteProfileCache,
    scopeKey,
    { profile, cachedAt: Date.now() },
    TASTE_CACHE_MAX_SCOPES
  );
}

async function resolveReelMetadataForFeedback(params: {
  videoId: string;
  displayShortcode: string;
  reelMetadata?: ReelTasteMetadataInput | null;
  supabase?: SupabaseClient | null;
}): Promise<ReelTasteMetadataInput> {
  const baseMeta: ReelTasteMetadataInput = params.reelMetadata
    ? { ...params.reelMetadata }
    : {};

  // Fast path: if client metadata already has rich fields, avoid extra DB round-trip unless needed
  const hasRichMeta =
    Boolean(baseMeta.title || baseMeta.caption) &&
    Boolean(baseMeta.video_format || baseMeta.niche_clusters?.length || baseMeta.niche_tags?.length);

  if (params.supabase && !hasRichMeta && params.displayShortcode) {
    try {
      const { data } = await params.supabase
        .from('global_reels')
        .select(
          'shortcode, creator_handle, title, caption, video_format, video_format_secondary, niche_clusters, niche_tags, search_tags, trend_keywords'
        )
        .eq('shortcode', params.displayShortcode)
        .maybeSingle();

      if (data && typeof data === 'object') {
        const dbRow = data as ReelTasteMetadataInput;
        return {
          ...dbRow,
          ...baseMeta,
          title: baseMeta.title || dbRow.title,
          caption: baseMeta.caption || dbRow.caption,
          creator_handle: baseMeta.creator_handle || dbRow.creator_handle,
          video_format: baseMeta.video_format || dbRow.video_format,
          niche_clusters:
            baseMeta.niche_clusters?.length ? baseMeta.niche_clusters : dbRow.niche_clusters,
          niche_tags: baseMeta.niche_tags?.length ? baseMeta.niche_tags : dbRow.niche_tags,
          search_tags: baseMeta.search_tags?.length ? baseMeta.search_tags : dbRow.search_tags,
          trend_keywords:
            baseMeta.trend_keywords?.length ? baseMeta.trend_keywords : dbRow.trend_keywords,
        };
      }
    } catch {
      // Non-fatal: use request metadata cleanly
    }
  }

  return baseMeta;
}

/**
 * Recomputes the user's compact taste profile for `(userId, profileId)` from `user_radar_feedback`,
 * upserts `user_radar_taste`, updates the bounded TTL cache, and returns the updated profile.
 */
export async function recomputeTasteProfile(params: {
  userId: string;
  profileId?: string | null;
  supabase?: SupabaseClient | null;
  fallbackResetAt?: string | null;
}): Promise<RadarTasteProfile> {
  const userId = String(params.userId || '').trim();
  const profileId = normalizeTasteProfileId(params.profileId);
  const scopeKey = buildScopeKey(userId, profileId);

  let feedbackRows: RadarTasteFeedbackRow[] = getMemoryFeedbackRows(scopeKey);
  let lastResetAt =
    params.fallbackResetAt ?? touchBoundedMapEntry(memoryResetAtByScope, scopeKey) ?? null;

  if (params.supabase && isPersistentDbUserId(userId)) {
    try {
      const [{ data: fbData, error: fbError }, { data: tasteData }] = await Promise.all([
        params.supabase
          .from('user_radar_feedback')
          .select('user_id, profile_id, video_id, signal, features, created_at, updated_at')
          .eq('user_id', userId)
          .eq('profile_id', profileId)
          .order('updated_at', { ascending: false })
          .limit(FEEDBACK_HISTORY_LIMIT),
        params.supabase
          .from('user_radar_taste')
          .select('last_reset_at')
          .eq('user_id', userId)
          .eq('profile_id', profileId)
          .maybeSingle(),
      ]);

      if (!fbError && Array.isArray(fbData)) {
        feedbackRows = fbData as RadarTasteFeedbackRow[];
        setMemoryFeedbackRows(scopeKey, feedbackRows);
      } else if (fbError && !isMissingTasteTableError(fbError)) {
        console.warn('[RadarTasteService] Failed reading user_radar_feedback:', fbError.message);
      }

      if (tasteData && typeof tasteData === 'object' && 'last_reset_at' in tasteData) {
        const dbReset = (tasteData as { last_reset_at?: string | null }).last_reset_at ?? null;
        if (dbReset) lastResetAt = dbReset;
      }
    } catch (err) {
      if (!isMissingTasteTableError(err)) {
        console.warn(
          '[RadarTasteService] Recompute DB read error:',
          err instanceof Error ? err.message : String(err)
        );
      }
    }
  }

  const profile = buildTasteProfileFromFeedbackRows({
    userId,
    profileId,
    rows: feedbackRows,
    lastResetAt,
  });

  if (params.supabase && isPersistentDbUserId(userId)) {
    try {
      const nowIso = new Date().toISOString();
      const { error } = await params.supabase.from('user_radar_taste').upsert(
        {
          user_id: userId,
          profile_id: profileId,
          signal_count: profile.signalCount,
          taste_vector: profile.tasteVector,
          last_reset_at: profile.lastResetAt,
          updated_at: nowIso,
        },
        { onConflict: 'user_id,profile_id' }
      );
      if (error) {
        if (isMissingTasteTableError(error)) {
          if (!warnedMissingTasteTable) {
            warnedMissingTasteTable = true;
            console.warn(
              '[RadarTasteService] Taste tables missing — using bounded in-memory taste fallback.'
            );
          }
        } else {
          console.warn('[RadarTasteService] user_radar_taste upsert warning:', error.message);
        }
      }
    } catch (err) {
      if (!isMissingTasteTableError(err)) {
        console.warn(
          '[RadarTasteService] user_radar_taste upsert error:',
          err instanceof Error ? err.message : String(err)
        );
      }
    }
  }

  updateTasteCache(scopeKey, profile);
  return profile;
}

/**
 * Records or removes explicit VideoRadar taste feedback (`more_like_this` | `less_like_this` | `remove`),
 * extracts deterministic 5-axis features (<10ms, zero AI/transcript calls), recomputes `user_radar_taste`,
 * and invalidates stale cached taste entries.
 */
export async function recordRadarFeedback(params: {
  userId: string;
  profileId?: string | null;
  videoId: string;
  signal: RadarFeedbackSignal;
  reelMetadata?: ReelTasteMetadataInput | null;
  supabase?: SupabaseClient | null;
}): Promise<RadarTasteFeedbackResult> {
  const userId = String(params.userId || '').trim() || 'guest';
  const profileId = normalizeTasteProfileId(params.profileId);
  const canonicalVideoId = toCanonicalVideoIdKey(params.videoId);
  if (!canonicalVideoId) {
    throw new Error('Invalid videoId for taste feedback.');
  }
  const displayShortcode = normalizeVideoRadarId(params.videoId) || canonicalVideoId;
  const scopeKey = buildScopeKey(userId, profileId);
  const nowIso = new Date().toISOString();

  tasteProfileCache.delete(scopeKey);

  let activeSignal: ActiveRadarFeedbackSignal | null = null;

  if (params.signal === 'remove') {
    upsertMemoryFeedbackRow(scopeKey, canonicalVideoId, null);

    if (params.supabase && isPersistentDbUserId(userId)) {
      try {
        const { error } = await params.supabase
          .from('user_radar_feedback')
          .delete()
          .eq('user_id', userId)
          .eq('profile_id', profileId)
          .eq('video_id', canonicalVideoId);
        if (error && !isMissingTasteTableError(error)) {
          console.warn('[RadarTasteService] feedback delete warning:', error.message);
        }
      } catch (err) {
        if (!isMissingTasteTableError(err)) {
          console.warn(
            '[RadarTasteService] feedback delete error:',
            err instanceof Error ? err.message : String(err)
          );
        }
      }
    }
  } else {
    activeSignal = params.signal === 'less_like_this' ? 'less_like_this' : 'more_like_this';
    const meta = await resolveReelMetadataForFeedback({
      videoId: canonicalVideoId,
      displayShortcode,
      reelMetadata: params.reelMetadata,
      supabase: params.supabase,
    });
    const features = extractReelTasteFeatures(meta);

    const feedbackRow: RadarTasteFeedbackRow = {
      user_id: userId,
      profile_id: profileId,
      video_id: canonicalVideoId,
      signal: activeSignal,
      features,
      created_at: nowIso,
      updated_at: nowIso,
    };

    upsertMemoryFeedbackRow(scopeKey, canonicalVideoId, feedbackRow);

    if (params.supabase && isPersistentDbUserId(userId)) {
      try {
        const { error } = await params.supabase
          .from('user_radar_feedback')
          .upsert(feedbackRow, { onConflict: 'user_id,profile_id,video_id' });
        if (error) {
          if (isMissingTasteTableError(error)) {
            if (!warnedMissingTasteTable) {
              warnedMissingTasteTable = true;
              console.warn(
                '[RadarTasteService] user_radar_feedback missing — using bounded in-memory taste fallback.'
              );
            }
          } else {
            console.warn('[RadarTasteService] user_radar_feedback upsert warning:', error.message);
          }
        }
      } catch (err) {
        if (!isMissingTasteTableError(err)) {
          console.warn(
            '[RadarTasteService] user_radar_feedback upsert error:',
            err instanceof Error ? err.message : String(err)
          );
        }
      }
    }
  }

  const profile = await recomputeTasteProfile({
    userId,
    profileId,
    supabase: params.supabase,
  });

  return {
    ok: true,
    videoId: canonicalVideoId,
    signal: params.signal,
    activeSignal,
    signalCount: profile.signalCount,
    tasteSummary: profile.summary,
    likedVideoIds: profile.likedVideoIds,
    profile,
  };
}

/**
 * Fast taste profile read for `(userId, profileId)` backed by bounded TTL cache,
 * single primary-key `user_radar_taste` lookup + active `user_radar_feedback` video IDs.
 */
export async function getRadarTasteProfile(params: {
  userId?: string | null;
  profileId?: string | null;
  supabase?: SupabaseClient | null;
}): Promise<RadarTasteProfile> {
  const userId = String(params.userId || '').trim() || 'guest';
  const profileId = normalizeTasteProfileId(params.profileId);
  const scopeKey = buildScopeKey(userId, profileId);

  const cached = touchBoundedMapEntry(tasteProfileCache, scopeKey);
  if (cached && Date.now() - cached.cachedAt < TASTE_CACHE_TTL_MS) {
    return cached.profile;
  }

  if (params.supabase && isPersistentDbUserId(userId)) {
    try {
      const [{ data: tasteRow, error: tasteErr }, { data: fbRows, error: fbErr }] =
        await Promise.all([
          params.supabase
            .from('user_radar_taste')
            .select('user_id, profile_id, signal_count, taste_vector, last_reset_at, updated_at')
            .eq('user_id', userId)
            .eq('profile_id', profileId)
            .maybeSingle(),
          params.supabase
            .from('user_radar_feedback')
            .select('video_id, signal, features, created_at, updated_at')
            .eq('user_id', userId)
            .eq('profile_id', profileId)
            .order('updated_at', { ascending: false })
            .limit(FEEDBACK_HISTORY_LIMIT),
        ]);

      if (!fbErr && Array.isArray(fbRows)) {
        const typedRows = fbRows.map((r) => ({
          ...(r as Omit<RadarTasteFeedbackRow, 'user_id' | 'profile_id'>),
          user_id: userId,
          profile_id: profileId,
        })) as RadarTasteFeedbackRow[];
        setMemoryFeedbackRows(scopeKey, typedRows);

        const lastResetAt =
          (tasteRow as { last_reset_at?: string | null } | null)?.last_reset_at ?? null;
        if (lastResetAt !== null) {
          setBoundedMapEntry(memoryResetAtByScope, scopeKey, lastResetAt, MEMORY_FEEDBACK_MAX_SCOPES);
        }

        if (tasteRow && typeof tasteRow === 'object') {
          const rec = tasteRow as {
            signal_count?: number;
            taste_vector?: unknown;
            last_reset_at?: string | null;
            updated_at?: string | null;
          };
          const vector = hydrateTasteVector(rec.taste_vector);
          const likedVideoIds: string[] = [];
          const dislikedVideoIds: string[] = [];
          for (const row of typedRows) {
            const normId = toCanonicalVideoIdKey(row.video_id);
            if (!normId) continue;
            if (row.signal === 'less_like_this') dislikedVideoIds.push(normId);
            else likedVideoIds.push(normId);
          }

          const resolvedCount =
            typeof rec.signal_count === 'number' && Number.isFinite(rec.signal_count)
              ? Math.max(0, rec.signal_count)
              : likedVideoIds.length + dislikedVideoIds.length;

          const profile: RadarTasteProfile = {
            userId,
            profileId,
            signalCount: resolvedCount,
            moreLikeThisCount: likedVideoIds.length,
            lessLikeThisCount: dislikedVideoIds.length,
            tasteVector: vector,
            summary: vector.summary,
            likedVideoIds,
            dislikedVideoIds,
            lastResetAt: rec.last_reset_at ?? null,
            updatedAt: rec.updated_at ?? null,
          };
          updateTasteCache(scopeKey, profile);
          return profile;
        }

        if (typedRows.length > 0) {
          const profile = buildTasteProfileFromFeedbackRows({
            userId,
            profileId,
            rows: typedRows,
            lastResetAt,
          });
          updateTasteCache(scopeKey, profile);
          return profile;
        }
      } else if (tasteErr && !isMissingTasteTableError(tasteErr)) {
        console.warn('[RadarTasteService] Failed reading user_radar_taste:', tasteErr.message);
      }
    } catch (err) {
      if (!isMissingTasteTableError(err)) {
        console.warn(
          '[RadarTasteService] Unexpected error loading taste profile:',
          err instanceof Error ? err.message : String(err)
        );
      }
    }
  }

  const memRows = getMemoryFeedbackRows(scopeKey);
  const memResetAt = touchBoundedMapEntry(memoryResetAtByScope, scopeKey) ?? null;
  const profile = buildTasteProfileFromFeedbackRows({
    userId,
    profileId,
    rows: memRows,
    lastResetAt: memResetAt,
  });
  updateTasteCache(scopeKey, profile);
  return profile;
}

/**
 * Instant 1-tap reset for `(userId, profileId)`:
 * - Deletes all `user_radar_feedback` rows for `(userId, profileId)`
 * - Resets `user_radar_taste` (`signal_count = 0`, `taste_vector = {}`, `last_reset_at = now()`)
 * - Clears bounded cache & in-memory feedback rows for this profile
 * - NEVER touches `user_seen_videos` or other profiles
 */
export async function resetRadarTasteProfile(params: {
  userId: string;
  profileId?: string | null;
  supabase?: SupabaseClient | null;
}): Promise<RadarTasteProfile> {
  const userId = String(params.userId || '').trim() || 'guest';
  const profileId = normalizeTasteProfileId(params.profileId);
  const scopeKey = buildScopeKey(userId, profileId);
  const nowIso = new Date().toISOString();

  tasteProfileCache.delete(scopeKey);
  setMemoryFeedbackRows(scopeKey, []);
  setBoundedMapEntry(memoryResetAtByScope, scopeKey, nowIso, MEMORY_FEEDBACK_MAX_SCOPES);

  if (params.supabase && isPersistentDbUserId(userId)) {
    try {
      const [{ error: delErr }, { error: upsertErr }] = await Promise.all([
        params.supabase
          .from('user_radar_feedback')
          .delete()
          .eq('user_id', userId)
          .eq('profile_id', profileId),
        params.supabase.from('user_radar_taste').upsert(
          {
            user_id: userId,
            profile_id: profileId,
            signal_count: 0,
            taste_vector: createEmptyTasteVector(),
            last_reset_at: nowIso,
            updated_at: nowIso,
          },
          { onConflict: 'user_id,profile_id' }
        ),
      ]);
      if (delErr && !isMissingTasteTableError(delErr)) {
        console.warn('[RadarTasteService] reset delete warning:', delErr.message);
      }
      if (upsertErr && !isMissingTasteTableError(upsertErr)) {
        console.warn('[RadarTasteService] reset upsert warning:', upsertErr.message);
      }
    } catch (err) {
      if (!isMissingTasteTableError(err)) {
        console.warn(
          '[RadarTasteService] reset error:',
          err instanceof Error ? err.message : String(err)
        );
      }
    }
  }

  const resetProfile = createEmptyTasteProfile(userId, profileId, nowIso);
  updateTasteCache(scopeKey, resetProfile);
  return resetProfile;
}
