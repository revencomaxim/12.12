import type { SupabaseClient } from '@supabase/supabase-js';
import { setBoundedMapEntry, touchBoundedMapEntry } from '../../utils/boundedMap.ts';
import {
  classifyReelVideoFormat,
  getVideoRadarFormatMeta,
  normalizeVideoRadarFormat,
  type ClassifiableReelLike,
  type VideoRadarFormatId,
} from '../../utils/videoRadarFormats.ts';
import { normalizeVideoRadarId, toCanonicalVideoIdKey } from '../../utils/videoRadarSeenHistory.ts';
import { normalizeInstagramHandle } from '../reelsDatabaseService.ts';

export type RadarFeedbackSignal = 'more_like_this' | 'less_like_this' | 'adapted' | 'remove';
export type ActiveRadarFeedbackSignal = 'more_like_this' | 'less_like_this' | 'adapted';
export type RadarDurationBucket = 'short' | 'mid' | 'long';
export type FeedMemoryCategory = 'niche' | 'keyword' | 'format' | 'creator';
export type FeedMemoryAddCategory = 'niche' | 'keyword' | 'creator';

export interface RadarTasteSuppressed {
  niche: string[];
  keyword: string[];
  format: string[];
  creator: string[];
}

export interface RadarTastePinned {
  niche: string[];
  keyword: string[];
  creator: string[];
}

export interface FeedMemoryItem {
  key: string;
  label: string;
  weight: number;
  source: 'learned' | 'pinned';
}

export interface FeedMemoryCreatorItem {
  handle: string;
  weight: number;
  source: 'learned' | 'pinned';
}

export interface FeedMemoryView {
  profileId: string;
  memoryEnabled: boolean;
  signalCount: number;
  positiveSignalCount: number;
  negativeSignalCount: number;
  creatorPersona?: string;
  niches: FeedMemoryItem[];
  keywords: FeedMemoryItem[];
  formats: FeedMemoryItem[];
  creators: FeedMemoryCreatorItem[];
  suppressed: RadarTasteSuppressed;
  pinned: RadarTastePinned;
  tasteSummary: RadarTasteSummary;
  likedVideoIds: string[];
  lastResetAt: string | null;
  updatedAt: string | null;
}

export interface ExtractedReelTasteFeatures {
  videoFormat: VideoRadarFormatId | string;
  clusters: string[];
  keywords: string[];
  durationBucket: RadarDurationBucket | null;
  creatorHandle: string;
  presenterPersona?: string | null;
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
  personas?: Record<string, number>;
  memoryEnabled?: boolean;
  suppressed?: RadarTasteSuppressed;
  pinned?: RadarTastePinned;
  positiveSignalCount?: number;
  negativeSignalCount?: number;
  lastResetAt?: string | null;
  summary: RadarTasteSummary;
}

export interface RadarTasteProfile {
  userId: string;
  profileId: string;
  memoryEnabled: boolean;
  signalCount: number;
  positiveSignalCount: number;
  negativeSignalCount: number;
  moreLikeThisCount: number;
  lessLikeThisCount: number;
  tasteVector: RadarTasteVector;
  summary: RadarTasteSummary;
  suppressed: RadarTasteSuppressed;
  pinned: RadarTastePinned;
  likedVideoIds: string[];
  dislikedVideoIds: string[];
  lastResetAt: string | null;
  updatedAt: string | null;
}

export interface RadarTasteFeedbackRow {
  user_id: string;
  profile_id: string;
  video_id: string;
  shortcode?: string;
  signal: ActiveRadarFeedbackSignal;
  features?: Partial<ExtractedReelTasteFeatures> | Record<string, unknown> | null;
  features_json?: Partial<ExtractedReelTasteFeatures> | Record<string, unknown> | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface RadarTasteFeedbackResult {
  ok: true;
  videoId: string;
  signal: RadarFeedbackSignal;
  activeSignal: ActiveRadarFeedbackSignal | null;
  signalCount: number;
  positiveSignalCount: number;
  negativeSignalCount: number;
  memoryEnabled: boolean;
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
  presenterPersona?: string | null;
  presenter_persona?: string | null;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const FEEDBACK_HISTORY_LIMIT = 120;
const MAX_CLUSTERS_PER_REEL = 6;
const MAX_KEYWORDS_PER_REEL = 8;
const MAX_AXIS_FORMAT_KEYS = 15;
const MAX_AXIS_CLUSTER_KEYS = 24;
const MAX_AXIS_KEYWORD_KEYS = 24;
const MAX_AXIS_CREATOR_KEYS = 20;
const MAX_AXIS_PERSONA_KEYS = 6;
const MAX_SUPPRESSED_PER_CATEGORY = 100;
const MAX_PINNED_PER_CATEGORY = 40;
const CREATOR_AXIS_HARD_CAP = 0.15;
export const CREATOR_AXIS_POOL_A_BOOST_SHARE = 0.25;
const MORE_LIKE_THIS_WEIGHT = 1.0;
const ADAPTED_SIGNAL_WEIGHT = 0.8;
const LESS_LIKE_THIS_WEIGHT = -0.35;
const PINNED_STYLE_WEIGHT = 0.92;
const PINNED_CREATOR_WEIGHT = CREATOR_AXIS_HARD_CAP;

const TASTE_CACHE_MAX_SCOPES = 2_000;
const TASTE_CACHE_TTL_MS = 60_000;
const MEMORY_FEEDBACK_MAX_SCOPES = 2_000;

interface CachedTasteEntry {
  profile: RadarTasteProfile;
  cachedAt: number;
}

interface StoredMemoryPrefs {
  memoryEnabled: boolean;
  suppressed: RadarTasteSuppressed;
  pinned: RadarTastePinned;
}

const tasteProfileCache = new Map<string, CachedTasteEntry>();
const memoryFeedbackByScope = new Map<string, RadarTasteFeedbackRow[]>();
const memoryResetAtByScope = new Map<string, string | null>();
const memoryPrefsByScope = new Map<string, StoredMemoryPrefs>();
let warnedMissingTasteTable = false;

type FeedbackTableShape = 'canonical' | 'legacy' | 'prod_slim';
type TasteTableShape = 'canonical' | 'legacy' | 'prod_no_reset';

let detectedFeedbackShape: FeedbackTableShape | null = null;
let detectedTasteShape: TasteTableShape | null = null;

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
  'actually',
  // Contraction stems (apostrophe-stripped & split leftovers)
  'didnt', 'didn', 'dont', 'don', 'wont', 'won', 'isnt', 'isn', 'arent', 'aren',
  'wasnt', 'wasn', 'werent', 'weren', 'cant', 'couldnt', 'couldn', 'wouldnt', 'wouldn',
  'shouldnt', 'shouldn', 'havent', 'haven', 'hasnt', 'hasn', 'hadnt', 'hadn',
  'ive', 'youre', 'theyre', 'thats', 'theres', 'whats', 'heres', 'lets', 'youll',
  // Episodic & generic social/IG filler words
  'welcome', 'episode', 'part', 'step', 'steps', 'chapter', 'series',
  'video', 'videos', 'reel', 'reels', 'link', 'bio', 'follow', 'following', 'comment',
  'comments', 'share', 'save', 'saved', 'instagram', 'insta', 'shorts', 'tiktok', 'viral',
  'fyp', 'explore', 'trending', 'watch', 'watching', 'today', 'click', 'check', 'drop',
  'below', 'caption', 'tag', 'dm', 'subscribe',
]);

export function clearRadarTasteCachesForTests(): void {
  tasteProfileCache.clear();
  memoryFeedbackByScope.clear();
  memoryResetAtByScope.clear();
  memoryPrefsByScope.clear();
  warnedMissingTasteTable = false;
  detectedFeedbackShape = null;
  detectedTasteShape = null;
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
      (msg.includes('does not exist') || msg.includes('schema cache')) &&
      !msg.includes('column'))
  );
}

function isMissingTasteColumnError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as { code?: unknown; message?: unknown };
  const code = String(rec.code || '').trim();
  const msg = String(rec.message || '').toLowerCase();
  if (code === '42703' || code === 'PGRST204') return true;
  if (
    msg.includes('column') &&
    (msg.includes('does not exist') || msg.includes('could not find')) &&
    (msg.includes('shortcode') ||
      msg.includes('features_json') ||
      msg.includes('features') ||
      msg.includes('taste_vector_json') ||
      msg.includes('video_id') ||
      msg.includes('video_format') ||
      msg.includes('creator_handle') ||
      msg.includes('taste_vector') ||
      msg.includes('last_reset_at'))
  ) {
    return true;
  }
  return false;
}

function normalizeDbFeedbackRow(
  raw: Record<string, unknown>,
  fallbackUserId: string,
  fallbackProfileId: string
): RadarTasteFeedbackRow | null {
  const rawId = String(raw.shortcode ?? raw.video_id ?? '').trim();
  if (!rawId) return null;
  const rawSignal: ActiveRadarFeedbackSignal =
    raw.signal === 'less_like_this'
      ? 'less_like_this'
      : raw.signal === 'adapted'
        ? 'adapted'
        : 'more_like_this';
  const rawFeatures =
    raw.features_json !== undefined
      ? raw.features_json
      : raw.features !== undefined
        ? raw.features
        : null;
  return {
    user_id: String(raw.user_id || fallbackUserId),
    profile_id: normalizeTasteProfileId(raw.profile_id || fallbackProfileId),
    video_id: rawId,
    shortcode: rawId,
    signal: rawSignal,
    features:
      rawFeatures && typeof rawFeatures === 'object'
        ? (rawFeatures as Partial<ExtractedReelTasteFeatures> | Record<string, unknown>)
        : null,
    features_json:
      rawFeatures && typeof rawFeatures === 'object'
        ? (rawFeatures as Partial<ExtractedReelTasteFeatures> | Record<string, unknown>)
        : null,
    created_at: typeof raw.created_at === 'string' ? raw.created_at : null,
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : null,
  };
}

function roundWeight(val: number): number {
  return Math.round(val * 10_000) / 10_000;
}

const INTERNAL_TAG_PREFIXES = [
  'ch:',
  'lang:',
  'fmt:',
  'fmt2:',
  'q:',
  'src:',
  'src_handle:',
  'presenter:',
  'rel:',
  'spam:',
];

export function isInternalRadarTag(raw: string): boolean {
  const lowered = raw.trim().toLowerCase();
  return INTERNAL_TAG_PREFIXES.some((prefix) => lowered.startsWith(prefix));
}

function isValidTasteKeywordTerm(rawTerm: string): boolean {
  const cleaned = String(rawTerm || '').trim().toLowerCase();
  if (!cleaned || cleaned.startsWith('@') || isInternalRadarTag(cleaned)) return false;
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  if (tokens.length === 0 || tokens.length > 3) return false;
  for (const tok of tokens) {
    if (tok.length < 3 || tok.length > 28) return false;
    if (/^\d+$/.test(tok)) return false;
    if (KEYWORD_STOPWORDS.has(tok)) return false;
  }
  return true;
}

function splitCompoundClusterToAtomicTopics(
  raw: string,
  creatorHandleNorm?: string
): string[] {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('@') || isInternalRadarTag(trimmed.toLowerCase())) return [];
  const compactRaw = trimmed.toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9_.]/g, '');
  if (creatorHandleNorm && compactRaw && compactRaw === creatorHandleNorm) return [];

  // Split compound multi-pillar strings on +, |, /, ,, &
  const rawSegments = trimmed.split(/[+|/,&]+/);
  const out: string[] = [];
  for (const seg of rawSegments) {
    let cleaned = seg
      .trim()
      .toLowerCase()
      .replace(/^#+/, '')
      .replace(/_+/g, ' ')
      .replace(/-{2,}/g, '-')
      .replace(/^-+|-+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned || cleaned.length < 2 || cleaned.startsWith('@') || isInternalRadarTag(cleaned)) {
      continue;
    }
    const compactSeg = cleaned.replace(/[^a-z0-9]/g, '');
    if (creatorHandleNorm && compactSeg && compactSeg === creatorHandleNorm.replace(/[^a-z0-9]/g, '')) {
      continue;
    }
    const words = cleaned.split(/[\s-]+/).filter(Boolean);
    if (words.length === 0) continue;
    // Reject tokens that are just stopwords
    if (words.length === 1 && KEYWORD_STOPWORDS.has(words[0])) continue;
    // If still > 3 words, split into atomic <= 3-word topics (max 2-word chunks, avoiding stopword junk)
    if (words.length > 3) {
      const meaningful = words.filter((w) => w.length >= 2 && !KEYWORD_STOPWORDS.has(w));
      if (meaningful.length >= 2) {
        const firstChunk = meaningful.slice(0, 2).join(' ');
        if (firstChunk.length >= 3 && firstChunk.length <= 48) out.push(firstChunk);
        if (meaningful.length >= 4) {
          const secondChunk = meaningful.slice(2, 4).join(' ');
          if (secondChunk.length >= 3 && secondChunk.length <= 48) out.push(secondChunk);
        }
      }
      continue;
    }
    if (cleaned.length <= 48) {
      out.push(cleaned);
    }
  }
  return out;
}

export function createEmptySuppressed(): RadarTasteSuppressed {
  return { niche: [], keyword: [], format: [], creator: [] };
}

export function createEmptyPinned(): RadarTastePinned {
  return { niche: [], keyword: [], creator: [] };
}

export function normalizeFeedMemoryItemKey(category: FeedMemoryCategory, rawValue: unknown): string {
  const str = typeof rawValue === 'string' ? rawValue.trim() : '';
  if (!str) return '';
  if (category === 'creator') {
    const handle = normalizeInstagramHandle(str);
    return handle && handle !== 'unknown' ? handle : '';
  }
  if (category === 'format') {
    const normalizedFmt = normalizeVideoRadarFormat(str);
    if (normalizedFmt && normalizedFmt !== 'all') return normalizedFmt;
    const cleaned = str.toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '').slice(0, 48);
    return cleaned && !isInternalRadarTag(cleaned) ? cleaned : '';
  }
  const cleaned = str
    .toLowerCase()
    .replace(/^#+/, '')
    .replace(/[<>{}[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64);
  if (cleaned.length < 2 || isInternalRadarTag(cleaned)) return '';
  return cleaned;
}

function sanitizeStringListForCategory(
  category: FeedMemoryCategory,
  raw: unknown,
  limit: number
): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    const key = normalizeFeedMemoryItemKey(category, entry);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
    if (out.length >= limit) break;
  }
  return out;
}

export function sanitizeRadarTasteSuppressed(raw: unknown): RadarTasteSuppressed {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createEmptySuppressed();
  }
  const rec = raw as Record<string, unknown>;
  return {
    niche: sanitizeStringListForCategory('niche', rec.niche, MAX_SUPPRESSED_PER_CATEGORY),
    keyword: sanitizeStringListForCategory('keyword', rec.keyword, MAX_SUPPRESSED_PER_CATEGORY),
    format: sanitizeStringListForCategory('format', rec.format, MAX_SUPPRESSED_PER_CATEGORY),
    creator: sanitizeStringListForCategory('creator', rec.creator, MAX_SUPPRESSED_PER_CATEGORY),
  };
}

export function sanitizeRadarTastePinned(raw: unknown): RadarTastePinned {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createEmptyPinned();
  }
  const rec = raw as Record<string, unknown>;
  return {
    niche: sanitizeStringListForCategory('niche', rec.niche, MAX_PINNED_PER_CATEGORY),
    keyword: sanitizeStringListForCategory('keyword', rec.keyword, MAX_PINNED_PER_CATEGORY),
    creator: sanitizeStringListForCategory('creator', rec.creator, MAX_PINNED_PER_CATEGORY),
  };
}

export function hasPinnedFeedMemoryItems(
  profile:
    | Pick<RadarTasteProfile, 'pinned'>
    | { tasteVector?: { pinned?: RadarTastePinned } }
    | null
    | undefined
): boolean {
  if (!profile) return false;
  const pinned =
    'pinned' in profile && profile.pinned
      ? profile.pinned
      : 'tasteVector' in profile
        ? profile.tasteVector?.pinned
        : undefined;
  if (!pinned) return false;
  return pinned.niche.length > 0 || pinned.keyword.length > 0 || pinned.creator.length > 0;
}

export function hasActiveFeedMemory(profile: RadarTasteProfile | null | undefined): boolean {
  if (!profile) return false;
  if (profile.memoryEnabled === false) return false;
  return profile.positiveSignalCount > 0 || hasPinnedFeedMemoryItems(profile);
}

export function formatFeedMemoryDisplayLabel(category: FeedMemoryCategory, key: string): string {
  if (category === 'creator') {
    const clean = key.replace(/^@+/, '');
    return clean ? `@${clean}` : key;
  }
  if (category === 'format') {
    const meta = getVideoRadarFormatMeta(key);
    if (meta?.shortLabel) return meta.shortLabel;
    if (meta?.label) return meta.label;
    return key
      .replace(/[_-]+/g, ' ')
      .replace(/\b\w/g, (ch) => ch.toUpperCase());
  }
  return key
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildFeedMemoryView(
  profile: RadarTasteProfile,
  creatorPersona?: string | null
): FeedMemoryView {
  const vec = profile.tasteVector || createEmptyTasteVector(profile.lastResetAt);
  const suppressed = sanitizeRadarTasteSuppressed(profile.suppressed ?? vec.suppressed);
  const pinned = sanitizeRadarTastePinned(profile.pinned ?? vec.pinned);

  const supNiche = new Set(suppressed.niche);
  const supKeyword = new Set(suppressed.keyword);
  const supFormat = new Set(suppressed.format);
  const supCreator = new Set(suppressed.creator);

  const pinNiche = new Set(pinned.niche);
  const pinKeyword = new Set(pinned.keyword);
  const pinCreator = new Set(pinned.creator);

  const creatorKeysForFilter = new Set<string>([
    ...pinned.creator.map((h) => normalizeInstagramHandle(h)).filter(Boolean),
    ...Object.keys(vec.creators || {}).map((h) => normalizeInstagramHandle(h)).filter(Boolean),
  ]);

  const buildItems = (
    category: 'niche' | 'keyword' | 'format',
    axis: Record<string, number>,
    supSet: Set<string>,
    pinList: string[],
    pinSet: Set<string>,
    limit: number
  ): FeedMemoryItem[] => {
    const map = new Map<string, FeedMemoryItem>();
    for (const pinnedKey of pinList) {
      if (supSet.has(pinnedKey)) continue;
      if (category === 'keyword' && !isValidTasteKeywordTerm(pinnedKey)) continue;
      if (category === 'niche' && (pinnedKey.startsWith('@') || isInternalRadarTag(pinnedKey))) continue;
      const weight = typeof axis[pinnedKey] === 'number' && axis[pinnedKey] > 0 ? axis[pinnedKey] : PINNED_STYLE_WEIGHT;
      map.set(pinnedKey, {
        key: pinnedKey,
        label: formatFeedMemoryDisplayLabel(category, pinnedKey),
        weight: roundWeight(weight),
        source: 'pinned',
      });
    }
    for (const [rawKey, weight] of Object.entries(axis || {})) {
      if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0.05) continue;
      if (category === 'niche') {
        if (rawKey.trim().startsWith('@') || isInternalRadarTag(rawKey)) continue;
        const compactKey = rawKey.trim().toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9]/g, '');
        if (
          compactKey &&
          Array.from(creatorKeysForFilter).some(
            (ch) => ch.replace(/[^a-z0-9]/g, '') === compactKey
          )
        ) {
          continue;
        }
        const splitTopics = splitCompoundClusterToAtomicTopics(rawKey);
        if (splitTopics.length === 0) continue;
        const key = normalizeFeedMemoryItemKey('niche', splitTopics[0]);
        if (!key || supSet.has(key) || map.has(key)) continue;
        map.set(key, {
          key,
          label: formatFeedMemoryDisplayLabel(category, key),
          weight: roundWeight(weight),
          source: pinSet.has(key) ? 'pinned' : 'learned',
        });
        continue;
      }
      const key = normalizeFeedMemoryItemKey(category, rawKey);
      if (!key || supSet.has(key)) continue;
      if (category === 'keyword' && !isValidTasteKeywordTerm(key)) continue;
      if (map.has(key)) continue;
      map.set(key, {
        key,
        label: formatFeedMemoryDisplayLabel(category, key),
        weight: roundWeight(weight),
        source: pinSet.has(key) ? 'pinned' : 'learned',
      });
    }
    return Array.from(map.values())
      .sort((a, b) => {
        if (a.source !== b.source) return a.source === 'pinned' ? -1 : 1;
        return b.weight - a.weight;
      })
      .slice(0, limit);
  };

  const creatorMap = new Map<string, FeedMemoryCreatorItem>();
  for (const handle of pinned.creator) {
    if (supCreator.has(handle)) continue;
    const weight =
      typeof vec.creators?.[handle] === 'number' && vec.creators[handle] > 0
        ? vec.creators[handle]
        : PINNED_CREATOR_WEIGHT;
    creatorMap.set(handle, { handle, weight: roundWeight(weight), source: 'pinned' });
  }
  for (const [rawHandle, weight] of Object.entries(vec.creators || {})) {
    if (typeof weight !== 'number' || !Number.isFinite(weight) || weight <= 0.01) continue;
    const handle = normalizeFeedMemoryItemKey('creator', rawHandle);
    if (!handle || supCreator.has(handle) || creatorMap.has(handle)) continue;
    creatorMap.set(handle, {
      handle,
      weight: roundWeight(weight),
      source: pinCreator.has(handle) ? 'pinned' : 'learned',
    });
  }
  const creators = Array.from(creatorMap.values())
    .sort((a, b) => {
      if (a.source !== b.source) return a.source === 'pinned' ? -1 : 1;
      return b.weight - a.weight;
    })
    .slice(0, 12);

  return {
    profileId: profile.profileId,
    memoryEnabled: profile.memoryEnabled !== false,
    signalCount: profile.signalCount,
    positiveSignalCount: profile.positiveSignalCount,
    negativeSignalCount: profile.negativeSignalCount,
    ...(creatorPersona ? { creatorPersona } : {}),
    niches: buildItems('niche', vec.clusters || {}, supNiche, pinned.niche, pinNiche, 16),
    keywords: buildItems('keyword', vec.keywords || {}, supKeyword, pinned.keyword, pinKeyword, 20),
    formats: buildItems('format', vec.formats || {}, supFormat, [], new Set(), 10),
    creators,
    suppressed,
    pinned,
    tasteSummary: profile.summary,
    likedVideoIds: profile.likedVideoIds,
    lastResetAt: profile.lastResetAt,
    updatedAt: profile.updatedAt,
  };
}

export function createEmptyTasteSummary(): RadarTasteSummary {
  return {
    topFormats: [],
    topAngles: [],
    topClusters: [],
  };
}

export function createEmptyTasteVector(
  lastResetAt: string | null = null,
  prefs?: Partial<StoredMemoryPrefs>
): RadarTasteVector {
  return {
    formats: {},
    clusters: {},
    keywords: {},
    durations: {},
    creators: {},
    personas: {},
    memoryEnabled: prefs?.memoryEnabled !== false,
    suppressed: sanitizeRadarTasteSuppressed(prefs?.suppressed),
    pinned: sanitizeRadarTastePinned(prefs?.pinned),
    positiveSignalCount: 0,
    negativeSignalCount: 0,
    ...(lastResetAt ? { lastResetAt } : {}),
    summary: createEmptyTasteSummary(),
  };
}

export function createEmptyTasteProfile(
  userId: string,
  profileId = 'default',
  lastResetAt: string | null = null,
  prefs?: Partial<StoredMemoryPrefs>
): RadarTasteProfile {
  const vector = createEmptyTasteVector(lastResetAt, prefs);
  return {
    userId,
    profileId: normalizeTasteProfileId(profileId),
    memoryEnabled: vector.memoryEnabled !== false,
    signalCount: 0,
    positiveSignalCount: 0,
    negativeSignalCount: 0,
    moreLikeThisCount: 0,
    lessLikeThisCount: 0,
    tasteVector: vector,
    summary: vector.summary,
    suppressed: vector.suppressed || createEmptySuppressed(),
    pinned: vector.pinned || createEmptyPinned(),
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
    // Contraction-safe normalization: collapse apostrophes before letters (didn't -> didnt, don't -> dont)
    const noContractions = trimmedHashSpam.replace(/['’](?=[a-z])/gi, '');
    const normalized = noContractions.replace(/#/g, ' ').toLowerCase();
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
    if (!isValidTasteKeywordTerm(term)) return;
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
  const creatorHandleRaw = String(reel.creator_handle ?? reel.creatorHandle ?? '');
  const creatorHandleNorm = normalizeInstagramHandle(creatorHandleRaw);
  const effectiveHandle = creatorHandleNorm && creatorHandleNorm !== 'unknown' ? creatorHandleNorm : '';
  const combinedRaw = `${String(reel.title || '')} ${String(reel.caption || '')} ${creatorHandleRaw}`;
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
    if (raw.trim().startsWith('@')) continue;
    const topics = splitCompoundClusterToAtomicTopics(raw, effectiveHandle);
    for (const cleaned of topics) {
      if (suppressFitnessClusters && /\b(fitness|gym|workout|weightlifting|lifting|bodybuilding|strength)\b/i.test(cleaned)) {
        continue;
      }
      if (seen.has(cleaned)) continue;
      seen.add(cleaned);
      out.push(cleaned);
      if (out.length >= MAX_CLUSTERS_PER_REEL) return out;
    }
  }

  return out;
}

const VALID_TASTE_PERSONAS = new Set(['female', 'male', 'couple', 'faceless', 'group']);

export function extractPresenterPersonaFromReel(reel: ReelTasteMetadataInput): string | null {
  const direct = String(reel.presenterPersona ?? reel.presenter_persona ?? '')
    .trim()
    .toLowerCase();
  if (VALID_TASTE_PERSONAS.has(direct)) return direct;
  const tags = Array.isArray(reel.search_tags) ? reel.search_tags : [];
  for (const tag of tags) {
    if (typeof tag !== 'string') continue;
    const lowered = tag.trim().toLowerCase();
    if (lowered.startsWith('presenter:')) {
      const val = lowered.slice('presenter:'.length).trim();
      if (VALID_TASTE_PERSONAS.has(val)) return val;
    }
  }
  return null;
}

/**
 * Deterministic 6-axis feature extractor (<1ms, zero LLM or transcript calls).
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
  const presenterPersona = extractPresenterPersonaFromReel(reel);

  const rawHandle = normalizeInstagramHandle(reel.creator_handle ?? reel.creatorHandle ?? '');
  const creatorHandle = rawHandle && rawHandle !== 'unknown' ? rawHandle : '';

  return {
    videoFormat,
    clusters,
    keywords,
    durationBucket,
    creatorHandle,
    ...(presenterPersona ? { presenterPersona } : {}),
  };
}

function coerceStoredFeatures(
  rawFeatures: unknown,
  fallbackMeta?: ReelTasteMetadataInput | null
): ExtractedReelTasteFeatures {
  if (rawFeatures && typeof rawFeatures === 'object' && !Array.isArray(rawFeatures)) {
    const rec = rawFeatures as Record<string, unknown>;
    const fmtRaw = normalizeVideoRadarFormat(rec.videoFormat ?? rec.video_format);
    const creatorHandle = normalizeInstagramHandle(
      typeof rec.creatorHandle === 'string' ? rec.creatorHandle : ''
    );
    const effectiveHandle = creatorHandle && creatorHandle !== 'unknown' ? creatorHandle : '';
    const clusters = Array.isArray(rec.clusters)
      ? Array.from(
          new Set(
            rec.clusters
              .filter((c): c is string => typeof c === 'string' && c.trim().length > 1)
              .flatMap((c) => splitCompoundClusterToAtomicTopics(c, effectiveHandle))
          )
        ).slice(0, MAX_CLUSTERS_PER_REEL)
      : [];
    const keywords = Array.isArray(rec.keywords)
      ? rec.keywords
          .filter((k): k is string => typeof k === 'string' && isValidTasteKeywordTerm(k))
          .map((k) => k.trim().toLowerCase())
          .slice(0, MAX_KEYWORDS_PER_REEL)
      : [];
    const durRaw = rec.durationBucket;
    const durationBucket: RadarDurationBucket | null =
      durRaw === 'short' || durRaw === 'mid' || durRaw === 'long' ? durRaw : null;
    const rawPersona = String(rec.presenterPersona ?? rec.presenter_persona ?? '')
      .trim()
      .toLowerCase();
    const presenterPersona = VALID_TASTE_PERSONAS.has(rawPersona) ? rawPersona : null;

    if (fmtRaw !== 'all' || clusters.length > 0 || keywords.length > 0 || creatorHandle || presenterPersona) {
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
        ...(presenterPersona ? { presenterPersona } : {}),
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
 * Pure deterministic permanent Feed Memory vector aggregation over up to 120 feedback rows.
 * Uses permanent retention (no 14-day decay wipe; only a mild +0.1 recency tie-breaker),
 * respects user-suppressed items (never resurrected), and boosts user-pinned topics/creators.
 */
export function buildTasteProfileFromFeedbackRows(params: {
  userId: string;
  profileId: string;
  rows: RadarTasteFeedbackRow[];
  lastResetAt?: string | null;
  memoryEnabled?: boolean;
  suppressed?: Partial<RadarTasteSuppressed> | null;
  pinned?: Partial<RadarTastePinned> | null;
  nowMs?: number;
}): RadarTasteProfile {
  const userId = String(params.userId || '').trim();
  const profileId = normalizeTasteProfileId(params.profileId);
  const nowMs = params.nowMs ?? Date.now();
  const memoryEnabled = params.memoryEnabled !== false;
  const suppressed = sanitizeRadarTasteSuppressed(params.suppressed);
  const pinned = sanitizeRadarTastePinned(params.pinned);

  const supNicheSet = new Set(suppressed.niche);
  const supKeywordSet = new Set(suppressed.keyword);
  const supFormatSet = new Set(suppressed.format);
  const supCreatorSet = new Set(suppressed.creator);

  const recentRows = [...params.rows]
    .sort((a, b) => {
      const ta = Date.parse(a.updated_at || a.created_at || '') || 0;
      const tb = Date.parse(b.updated_at || b.created_at || '') || 0;
      return tb - ta;
    })
    .slice(0, FEEDBACK_HISTORY_LIMIT);

  const hasPinned =
    pinned.niche.length > 0 || pinned.keyword.length > 0 || pinned.creator.length > 0;

  if (recentRows.length === 0 && !hasPinned) {
    return createEmptyTasteProfile(userId, profileId, params.lastResetAt ?? null, {
      memoryEnabled,
      suppressed,
      pinned,
    });
  }

  const formatSums = new Map<string, number>();
  const clusterSums = new Map<string, number>();
  const keywordSums = new Map<string, number>();
  const durationSums = new Map<string, number>();
  const creatorSums = new Map<string, number>();
  const personaSums = new Map<string, number>();

  const likedVideoIds: string[] = [];
  const dislikedVideoIds: string[] = [];
  let positiveSignalCount = 0;

  for (const row of recentRows) {
    const normVideoId = toCanonicalVideoIdKey(row.shortcode ?? row.video_id);
    if (!normVideoId) continue;

    const signalWeight =
      row.signal === 'less_like_this'
        ? LESS_LIKE_THIS_WEIGHT
        : row.signal === 'adapted'
          ? ADAPTED_SIGNAL_WEIGHT
          : MORE_LIKE_THIS_WEIGHT;
    if (row.signal === 'less_like_this') {
      dislikedVideoIds.push(normVideoId);
    } else {
      positiveSignalCount += 1;
      if (row.signal === 'more_like_this') {
        likedVideoIds.push(normVideoId);
      }
    }

    // Permanent retention: weight NEVER decays toward 0 even after 90+ days.
    // Apply only a gentle +0.1 recency tie-breaker for signals within the last 30 days.
    const rowTs = Date.parse(row.updated_at || row.created_at || '');
    const ageDays = Number.isFinite(rowTs) ? Math.max(0, (nowMs - rowTs) / MS_PER_DAY) : 0;
    const recencyTieBreaker = Number.isFinite(rowTs)
      ? Math.max(0, 0.1 * Math.max(0, 1 - ageDays / 30))
      : 0;
    const effWeight = signalWeight > 0 ? signalWeight + recencyTieBreaker : signalWeight;

    const feats = coerceStoredFeatures(row.features_json ?? row.features);

    if (feats.videoFormat && !supFormatSet.has(feats.videoFormat)) {
      formatSums.set(feats.videoFormat, (formatSums.get(feats.videoFormat) || 0) + effWeight);
    }
    for (const cluster of feats.clusters.slice(0, MAX_CLUSTERS_PER_REEL)) {
      if (isInternalRadarTag(cluster) || supNicheSet.has(cluster)) continue;
      clusterSums.set(cluster, (clusterSums.get(cluster) || 0) + effWeight);
    }
    for (const kw of feats.keywords.slice(0, MAX_KEYWORDS_PER_REEL)) {
      if (isInternalRadarTag(kw) || supKeywordSet.has(kw)) continue;
      keywordSums.set(kw, (keywordSums.get(kw) || 0) + effWeight);
    }
    if (feats.durationBucket) {
      durationSums.set(
        feats.durationBucket,
        (durationSums.get(feats.durationBucket) || 0) + effWeight
      );
    }
    if (feats.creatorHandle && !supCreatorSet.has(feats.creatorHandle)) {
      creatorSums.set(
        feats.creatorHandle,
        (creatorSums.get(feats.creatorHandle) || 0) + effWeight
      );
    }
    if (feats.presenterPersona) {
      personaSums.set(
        feats.presenterPersona,
        (personaSums.get(feats.presenterPersona) || 0) + effWeight
      );
    }
  }

  const formats = saturateTopAxis(formatSums, 2.0, MAX_AXIS_FORMAT_KEYS, 1.0);
  const clusters = saturateTopAxis(clusterSums, 2.0, MAX_AXIS_CLUSTER_KEYS, 1.0);
  const keywords = saturateTopAxis(keywordSums, 2.2, MAX_AXIS_KEYWORD_KEYS, 1.0);
  const durations = saturateTopAxis(durationSums, 2.0, 3, 1.0);
  const personas = saturateTopAxis(personaSums, 2.0, MAX_AXIS_PERSONA_KEYS, 1.0);
  // HARD ANTI-CREATOR-TUNNELING CAP: stored creator vector capped <= 0.15 magnitude
  const creators = saturateTopAxis(
    creatorSums,
    2.5,
    MAX_AXIS_CREATOR_KEYS,
    CREATOR_AXIS_HARD_CAP
  );

  // Inject user-pinned items with strong permanent positive weight (never overriding suppressed)
  for (const pinnedNiche of pinned.niche) {
    if (supNicheSet.has(pinnedNiche)) continue;
    clusters[pinnedNiche] = Math.max(clusters[pinnedNiche] || 0, PINNED_STYLE_WEIGHT);
  }
  for (const pinnedKeyword of pinned.keyword) {
    if (supKeywordSet.has(pinnedKeyword)) continue;
    keywords[pinnedKeyword] = Math.max(keywords[pinnedKeyword] || 0, PINNED_STYLE_WEIGHT);
  }
  for (const pinnedCreator of pinned.creator) {
    if (supCreatorSet.has(pinnedCreator)) continue;
    creators[pinnedCreator] = Math.max(creators[pinnedCreator] || 0, PINNED_CREATOR_WEIGHT);
  }

  // Strictly enforce suppression across all axes
  for (const key of supFormatSet) delete formats[key];
  for (const key of supNicheSet) delete clusters[key];
  for (const key of supKeywordSet) delete keywords[key];
  for (const key of supCreatorSet) delete creators[key];

  const summary: RadarTasteSummary = {
    topFormats: topPositiveKeys(formats, 3, 0.05),
    topAngles: topPositiveKeys(keywords, 5, 0.05),
    topClusters: topPositiveKeys(clusters, 4, 0.05),
  };

  const tasteVector: RadarTasteVector = {
    formats,
    clusters,
    keywords,
    durations,
    creators,
    personas,
    memoryEnabled,
    suppressed,
    pinned,
    positiveSignalCount,
    negativeSignalCount: dislikedVideoIds.length,
    ...(params.lastResetAt ? { lastResetAt: params.lastResetAt } : {}),
    summary,
  };

  const latestTs =
    recentRows[0]?.updated_at || recentRows[0]?.created_at || new Date(nowMs).toISOString();

  return {
    userId,
    profileId,
    memoryEnabled,
    signalCount: positiveSignalCount + dislikedVideoIds.length,
    positiveSignalCount,
    negativeSignalCount: dislikedVideoIds.length,
    moreLikeThisCount: likedVideoIds.length,
    lessLikeThisCount: dislikedVideoIds.length,
    tasteVector,
    summary,
    suppressed,
    pinned,
    likedVideoIds,
    dislikedVideoIds,
    lastResetAt: params.lastResetAt ?? null,
    updatedAt: latestTs,
  };
}

/**
 * Computes bounded taste affinity adjustment for a candidate reel against the user's Feed Memory profile.
 *
 * Guarantees:
 * - Total boost is bounded in [-14, +28] points (typically <= 30–35% of total score vs base DNA).
 * - Returns 0 when `memoryEnabled === false` or when no feedback signals AND no pinned items exist.
 * - Creator handle share defaults to <= 15% of maxPositiveBoost (or up to 25% inside Pool A when
 *   explicitly enabled via `options.creatorBoostShare`), so liked formats, clusters, and angles
 *   lift OTHER creators with similar creative styles instead of tunneling on 1 account.
 */
export function computeTasteAffinityScore(
  reel: ReelTasteMetadataInput,
  tasteProfile: RadarTasteProfile | null | undefined,
  maxPositiveBoost = 28,
  options?: { creatorBoostShare?: number }
): {
  totalBoost: number;
  creatorComponent: number;
  styleComponent: number;
} {
  if (
    !tasteProfile ||
    tasteProfile.memoryEnabled === false ||
    (tasteProfile.signalCount <= 0 && !hasPinnedFeedMemoryItems(tasteProfile))
  ) {
    return { totalBoost: 0, creatorComponent: 0, styleComponent: 0 };
  }

  const vec = tasteProfile.tasteVector;
  const feats = extractReelTasteFeatures(reel);

  const fmtAffinity = feats.videoFormat ? vec.formats[feats.videoFormat] || 0 : 0;

  let clusterSum = 0;
  let clusterHits = 0;
  const matchedClusterKeys = new Set<string>();
  for (const cluster of feats.clusters) {
    const w = vec.clusters[cluster];
    if (typeof w === 'number' && w !== 0) {
      clusterSum += w;
      clusterHits += 1;
      matchedClusterKeys.add(cluster);
    }
  }

  // Also match user-pinned niches/keywords against candidate title + caption + clusters
  const haystack = `${String(reel.title || '')} ${String(reel.caption || '')} ${feats.clusters.join(' ')}`.toLowerCase();
  const pinnedNiches = tasteProfile.pinned?.niche || vec.pinned?.niche || [];
  for (const pinnedNiche of pinnedNiches) {
    if (matchedClusterKeys.has(pinnedNiche)) continue;
    const w = vec.clusters[pinnedNiche];
    if (typeof w === 'number' && w > 0 && haystack.includes(pinnedNiche)) {
      clusterSum += w;
      clusterHits += 1;
      matchedClusterKeys.add(pinnedNiche);
    }
  }
  const clusterAffinity =
    clusterHits > 0 ? Math.max(-1, Math.min(1, clusterSum / Math.min(3, clusterHits))) : 0;

  let keywordSum = 0;
  let keywordHits = 0;
  const matchedKeywordKeys = new Set<string>();
  for (const kw of feats.keywords) {
    const w = vec.keywords[kw];
    if (typeof w === 'number' && w !== 0) {
      keywordSum += w;
      keywordHits += 1;
      matchedKeywordKeys.add(kw);
    }
  }
  const pinnedKeywords = tasteProfile.pinned?.keyword || vec.pinned?.keyword || [];
  for (const pinnedKw of pinnedKeywords) {
    if (matchedKeywordKeys.has(pinnedKw)) continue;
    const w = vec.keywords[pinnedKw];
    if (typeof w === 'number' && w > 0 && haystack.includes(pinnedKw)) {
      keywordSum += w;
      keywordHits += 1;
      matchedKeywordKeys.add(pinnedKw);
    }
  }
  const keywordAffinity =
    keywordHits > 0 ? Math.max(-1, Math.min(1, keywordSum / Math.min(3, keywordHits))) : 0;

  const durationAffinity = feats.durationBucket ? vec.durations[feats.durationBucket] || 0 : 0;
  const personaAffinity =
    feats.presenterPersona && vec.personas ? vec.personas[feats.presenterPersona] || 0 : 0;

  // Normalized style contribution (excludes creator handle; drives ~92% of potential boost)
  const rawStyleAffinity =
    fmtAffinity * 0.38 +
    clusterAffinity * 0.30 +
    keywordAffinity * 0.20 +
    durationAffinity * 0.06 +
    personaAffinity * 0.06;

  const styleComponent = Math.max(
    -maxPositiveBoost * 0.5,
    Math.min(maxPositiveBoost * 0.92, rawStyleAffinity * maxPositiveBoost)
  );

  // Bounded creator contribution (15% default, up to 25% in Tuned Pool A)
  const creatorBoostShare =
    typeof options?.creatorBoostShare === 'number' &&
    Number.isFinite(options.creatorBoostShare) &&
    options.creatorBoostShare > 0
      ? Math.min(0.25, options.creatorBoostShare)
      : CREATOR_AXIS_HARD_CAP;
  const rawCreatorWeight = feats.creatorHandle ? vec.creators[feats.creatorHandle] || 0 : 0;
  const clampedCreatorWeight = Math.max(
    -CREATOR_AXIS_HARD_CAP,
    Math.min(CREATOR_AXIS_HARD_CAP, rawCreatorWeight)
  );
  const maxCreatorPoints = maxPositiveBoost * creatorBoostShare;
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
      if (isInternalRadarTag(k)) continue;
      if (typeof v === 'number' && Number.isFinite(v)) {
        out[k] = roundWeight(Math.max(-cap, Math.min(cap, v)));
        count += 1;
      }
    }
    return out;
  };

  const memoryEnabled = rec.memoryEnabled !== false;
  const suppressed = sanitizeRadarTasteSuppressed(rec.suppressed);
  const pinned = sanitizeRadarTastePinned(rec.pinned);

  const formats = sanitizeAxis(rec.formats, MAX_AXIS_FORMAT_KEYS, 1);
  const rawClusters = sanitizeAxis(rec.clusters, MAX_AXIS_CLUSTER_KEYS * 2, 1);
  const rawKeywords = sanitizeAxis(rec.keywords, MAX_AXIS_KEYWORD_KEYS * 2, 1);
  const durations = sanitizeAxis(rec.durations, 3, 1);
  const creators = sanitizeAxis(rec.creators, MAX_AXIS_CREATOR_KEYS, CREATOR_AXIS_HARD_CAP);
  const personas = sanitizeAxis(rec.personas, MAX_AXIS_PERSONA_KEYS, 1);
  const lastResetAt = typeof rec.lastResetAt === 'string' ? rec.lastResetAt : null;

  // Read-time sanitizer: purge legacy garbage keywords (didn, episode didn, welcome, etc.)
  const keywords: Record<string, number> = {};
  for (const [k, v] of Object.entries(rawKeywords)) {
    if (Object.keys(keywords).length >= MAX_AXIS_KEYWORD_KEYS) break;
    if (!isValidTasteKeywordTerm(k)) continue;
    keywords[k.trim().toLowerCase()] = v;
  }

  // Read-time sanitizer: purge @handle duplicates and split 4+ word compound slugs in clusters
  const creatorNormCompact = new Set<string>([
    ...Object.keys(creators).map((h) => normalizeInstagramHandle(h).replace(/[^a-z0-9]/g, '')),
    ...pinned.creator.map((h) => normalizeInstagramHandle(h).replace(/[^a-z0-9]/g, '')),
  ].filter(Boolean));
  const clusters: Record<string, number> = {};
  for (const [rawKey, v] of Object.entries(rawClusters)) {
    if (rawKey.trim().startsWith('@') || isInternalRadarTag(rawKey)) continue;
    const compactRaw = rawKey.trim().toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9]/g, '');
    if (compactRaw && creatorNormCompact.has(compactRaw)) continue;
    const splitTopics = splitCompoundClusterToAtomicTopics(rawKey);
    for (const topic of splitTopics) {
      if (Object.keys(clusters).length >= MAX_AXIS_CLUSTER_KEYS) break;
      const compactTopic = topic.replace(/[^a-z0-9]/g, '');
      if (compactTopic && creatorNormCompact.has(compactTopic)) continue;
      if (clusters[topic] === undefined || Math.abs(v) > Math.abs(clusters[topic])) {
        clusters[topic] = v;
      }
    }
  }

  // Enforce suppressed & pinned consistency on hydration
  for (const key of suppressed.format) delete formats[key];
  for (const key of suppressed.niche) delete clusters[key];
  for (const key of suppressed.keyword) delete keywords[key];
  for (const key of suppressed.creator) delete creators[key];

  for (const key of pinned.niche) {
    if (!suppressed.niche.includes(key)) {
      clusters[key] = Math.max(clusters[key] || 0, PINNED_STYLE_WEIGHT);
    }
  }
  for (const key of pinned.keyword) {
    if (!suppressed.keyword.includes(key)) {
      keywords[key] = Math.max(keywords[key] || 0, PINNED_STYLE_WEIGHT);
    }
  }
  for (const key of pinned.creator) {
    if (!suppressed.creator.includes(key)) {
      creators[key] = Math.max(creators[key] || 0, PINNED_CREATOR_WEIGHT);
    }
  }

  const summary: RadarTasteSummary = {
    topFormats: topPositiveKeys(formats, 3, 0.05),
    topAngles: topPositiveKeys(keywords, 5, 0.05),
    topClusters: topPositiveKeys(clusters, 4, 0.05),
  };

  return {
    formats,
    clusters,
    keywords,
    durations,
    creators,
    personas,
    memoryEnabled,
    suppressed,
    pinned,
    ...(typeof rec.positiveSignalCount === 'number'
      ? { positiveSignalCount: Math.max(0, rec.positiveSignalCount) }
      : {}),
    ...(typeof rec.negativeSignalCount === 'number'
      ? { negativeSignalCount: Math.max(0, rec.negativeSignalCount) }
      : {}),
    ...(lastResetAt ? { lastResetAt } : {}),
    summary,
  };
}

function getMemoryPrefs(scopeKey: string): StoredMemoryPrefs {
  const existing = touchBoundedMapEntry(memoryPrefsByScope, scopeKey);
  if (existing) return existing;
  return {
    memoryEnabled: true,
    suppressed: createEmptySuppressed(),
    pinned: createEmptyPinned(),
  };
}

function setMemoryPrefs(scopeKey: string, prefs: StoredMemoryPrefs): void {
  setBoundedMapEntry(
    memoryPrefsByScope,
    scopeKey,
    {
      memoryEnabled: prefs.memoryEnabled !== false,
      suppressed: sanitizeRadarTasteSuppressed(prefs.suppressed),
      pinned: sanitizeRadarTastePinned(prefs.pinned),
    },
    MEMORY_FEEDBACK_MAX_SCOPES
  );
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

  // Fast path: only skip DB enrichment when client metadata already has text, format, clusters, and duration
  const hasDuration =
    (typeof baseMeta.duration_sec === 'number' && Number.isFinite(baseMeta.duration_sec) && baseMeta.duration_sec > 0) ||
    (typeof baseMeta.duration === 'number' && Number.isFinite(baseMeta.duration) && baseMeta.duration > 0);
  const hasClusters = Boolean(
    baseMeta.niche_clusters?.length || baseMeta.niche_tags?.length || baseMeta.clusters?.length
  );
  const hasRichMeta =
    Boolean(baseMeta.title || baseMeta.caption) &&
    Boolean(baseMeta.video_format || baseMeta.videoFormat) &&
    hasClusters &&
    hasDuration;

  if (params.supabase && !hasRichMeta && params.displayShortcode) {
    try {
      const { data } = await params.supabase
        .from('global_reels')
        .select(
          'shortcode, creator_handle, title, caption, video_format, video_format_secondary, niche_clusters, niche_tags, search_tags, trend_keywords, duration_sec'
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
          duration_sec:
            typeof baseMeta.duration_sec === 'number' && baseMeta.duration_sec > 0
              ? baseMeta.duration_sec
              : dbRow.duration_sec,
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

async function enrichProdSlimFeedbackRows(
  supabase: SupabaseClient,
  rawRows: Array<Record<string, unknown>>,
  fallbackUserId: string,
  fallbackProfileId: string
): Promise<RadarTasteFeedbackRow[]> {
  const shortcodes = Array.from(
    new Set(
      rawRows
        .map((r) => String(r.video_id ?? r.shortcode ?? '').trim())
        .filter(Boolean)
    )
  ).slice(0, FEEDBACK_HISTORY_LIMIT);

  const reelMetaByCode = new Map<string, ReelTasteMetadataInput>();
  if (shortcodes.length > 0) {
    try {
      const baseQuery = supabase
        .from('global_reels')
        .select(
          'shortcode, creator_handle, title, caption, video_format, video_format_secondary, niche_clusters, niche_tags, search_tags, trend_keywords, duration_sec'
        );
      if (typeof (baseQuery as unknown as { in?: unknown }).in === 'function') {
        const { data: reelRows } = await (
          baseQuery as unknown as {
            in: (col: string, vals: string[]) => Promise<{ data: unknown; error: unknown }>;
          }
        ).in('shortcode', shortcodes);
        if (Array.isArray(reelRows)) {
          for (const rr of reelRows as Array<ReelTasteMetadataInput>) {
            const code = String(rr.shortcode ?? '').trim().toLowerCase();
            if (code) reelMetaByCode.set(code, rr);
          }
        }
      }
    } catch {
      // Non-fatal: derive compact features solely from video_format + creator_handle
    }
  }

  const out: RadarTasteFeedbackRow[] = [];
  for (const raw of rawRows) {
    const rawId = String(raw.video_id ?? raw.shortcode ?? '').trim();
    if (!rawId) continue;
    const rawSignal: ActiveRadarFeedbackSignal =
      raw.signal === 'less_like_this'
        ? 'less_like_this'
        : raw.signal === 'adapted'
          ? 'adapted'
          : 'more_like_this';
    const lookedUp =
      reelMetaByCode.get(rawId.toLowerCase()) ||
      reelMetaByCode.get(toCanonicalVideoIdKey(rawId)) ||
      {};
    const slimMeta: ReelTasteMetadataInput = {
      ...lookedUp,
      shortcode: rawId,
      video_format:
        (typeof raw.video_format === 'string' && raw.video_format.trim()) ||
        lookedUp.video_format ||
        null,
      creator_handle:
        (typeof raw.creator_handle === 'string' && raw.creator_handle.trim()) ||
        lookedUp.creator_handle ||
        null,
    };
    const features = extractReelTasteFeatures(slimMeta);
    out.push({
      user_id: String(raw.user_id || fallbackUserId),
      profile_id: normalizeTasteProfileId(raw.profile_id || fallbackProfileId),
      video_id: rawId,
      shortcode: rawId,
      signal: rawSignal,
      features,
      features_json: features,
      created_at: typeof raw.created_at === 'string' ? raw.created_at : null,
      updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : null,
    });
  }
  return out;
}

function getFeedbackShapeOrder(): FeedbackTableShape[] {
  const all: FeedbackTableShape[] = ['canonical', 'legacy', 'prod_slim'];
  if (!detectedFeedbackShape) return all;
  return [detectedFeedbackShape, ...all.filter((s) => s !== detectedFeedbackShape)];
}

function getTasteShapeOrder(): TasteTableShape[] {
  const all: TasteTableShape[] = ['canonical', 'legacy', 'prod_no_reset'];
  if (!detectedTasteShape) return all;
  return [detectedTasteShape, ...all.filter((s) => s !== detectedTasteShape)];
}

async function fetchFeedbackRowsFromDb(
  supabase: SupabaseClient,
  userId: string,
  profileId: string
): Promise<{ rows: RadarTasteFeedbackRow[] | null; error: unknown }> {
  let lastError: unknown = null;
  for (const shape of getFeedbackShapeOrder()) {
    const selectCols =
      shape === 'canonical'
        ? 'user_id, profile_id, shortcode, signal, features_json, created_at, updated_at'
        : shape === 'legacy'
          ? 'user_id, profile_id, video_id, signal, features, created_at, updated_at'
          : 'user_id, profile_id, video_id, signal, video_format, creator_handle, created_at, updated_at';

    const res = await supabase
      .from('user_radar_feedback')
      .select(selectCols)
      .eq('user_id', userId)
      .eq('profile_id', profileId)
      .order('updated_at', { ascending: false })
      .limit(FEEDBACK_HISTORY_LIMIT);

    if (!res.error && Array.isArray(res.data)) {
      detectedFeedbackShape = shape;
      if (shape === 'prod_slim') {
        const enriched = await enrichProdSlimFeedbackRows(
          supabase,
          res.data as unknown as Array<Record<string, unknown>>,
          userId,
          profileId
        );
        return { rows: enriched, error: null };
      }
      const normalized = res.data
        .map((r) => normalizeDbFeedbackRow(r as unknown as Record<string, unknown>, userId, profileId))
        .filter((r): r is RadarTasteFeedbackRow => r !== null);
      return { rows: normalized, error: null };
    }

    lastError = res.error;
    if (!isMissingTasteColumnError(res.error)) {
      return { rows: null, error: res.error };
    }
  }
  return { rows: null, error: lastError };
}

async function fetchTasteRowFromDb(
  supabase: SupabaseClient,
  userId: string,
  profileId: string
): Promise<{
  row: {
    signal_count?: number;
    taste_vector?: unknown;
    last_reset_at?: string | null;
    updated_at?: string | null;
  } | null;
  error: unknown;
}> {
  let lastError: unknown = null;
  for (const shape of getTasteShapeOrder()) {
    const selectCols =
      shape === 'canonical'
        ? 'user_id, profile_id, signal_count, taste_vector_json, updated_at'
        : shape === 'legacy'
          ? 'user_id, profile_id, signal_count, taste_vector, last_reset_at, updated_at'
          : 'user_id, profile_id, signal_count, taste_vector, updated_at';

    const res = await supabase
      .from('user_radar_taste')
      .select(selectCols)
      .eq('user_id', userId)
      .eq('profile_id', profileId)
      .maybeSingle();

    if (!res.error) {
      detectedTasteShape = shape;
      if (!res.data || typeof res.data !== 'object') {
        return { row: null, error: null };
      }
      const rec = res.data as unknown as Record<string, unknown>;
      const rawVec = rec.taste_vector_json ?? rec.taste_vector;
      const vecLastResetAt =
        rawVec && typeof rawVec === 'object' && !Array.isArray(rawVec)
          ? typeof (rawVec as Record<string, unknown>).lastResetAt === 'string'
            ? ((rawVec as Record<string, unknown>).lastResetAt as string)
            : null
          : null;
      return {
        row: {
          signal_count: typeof rec.signal_count === 'number' ? rec.signal_count : undefined,
          taste_vector: rawVec,
          last_reset_at:
            typeof rec.last_reset_at === 'string' ? rec.last_reset_at : vecLastResetAt,
          updated_at: typeof rec.updated_at === 'string' ? rec.updated_at : null,
        },
        error: null,
      };
    }

    lastError = res.error;
    if (!isMissingTasteColumnError(res.error)) {
      return { row: null, error: res.error };
    }
  }
  return { row: null, error: lastError };
}

async function upsertTasteRowInDb(
  supabase: SupabaseClient,
  params: {
    userId: string;
    profileId: string;
    signalCount: number;
    tasteVector: RadarTasteVector;
    lastResetAt: string | null;
    updatedAt: string;
  }
): Promise<{ error: unknown }> {
  const vectorWithReset: RadarTasteVector = {
    ...params.tasteVector,
    ...(params.lastResetAt ? { lastResetAt: params.lastResetAt } : {}),
  };

  let lastError: unknown = null;
  for (const shape of getTasteShapeOrder()) {
    const payload: Record<string, unknown> =
      shape === 'canonical'
        ? {
            user_id: params.userId,
            profile_id: params.profileId,
            signal_count: params.signalCount,
            taste_vector_json: vectorWithReset,
            updated_at: params.updatedAt,
          }
        : shape === 'legacy'
          ? {
              user_id: params.userId,
              profile_id: params.profileId,
              signal_count: params.signalCount,
              taste_vector: vectorWithReset,
              last_reset_at: params.lastResetAt,
              updated_at: params.updatedAt,
            }
          : {
              user_id: params.userId,
              profile_id: params.profileId,
              signal_count: params.signalCount,
              taste_vector: vectorWithReset,
              updated_at: params.updatedAt,
            };

    const res = await supabase
      .from('user_radar_taste')
      .upsert(payload, { onConflict: 'user_id,profile_id' });

    if (!res.error) {
      detectedTasteShape = shape;
      return { error: null };
    }
    lastError = res.error;
    if (!isMissingTasteColumnError(res.error)) {
      return { error: res.error };
    }
  }
  return { error: lastError };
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
  prefsOverride?: StoredMemoryPrefs | null;
}): Promise<RadarTasteProfile> {
  const userId = String(params.userId || '').trim();
  const profileId = normalizeTasteProfileId(params.profileId);
  const scopeKey = buildScopeKey(userId, profileId);

  let feedbackRows: RadarTasteFeedbackRow[] = getMemoryFeedbackRows(scopeKey);
  let lastResetAt =
    params.fallbackResetAt ?? touchBoundedMapEntry(memoryResetAtByScope, scopeKey) ?? null;
  let prefs: StoredMemoryPrefs = params.prefsOverride
    ? {
        memoryEnabled: params.prefsOverride.memoryEnabled !== false,
        suppressed: sanitizeRadarTasteSuppressed(params.prefsOverride.suppressed),
        pinned: sanitizeRadarTastePinned(params.prefsOverride.pinned),
      }
    : getMemoryPrefs(scopeKey);

  if (params.supabase && isPersistentDbUserId(userId)) {
    try {
      const [fbRes, tasteRes] = await Promise.all([
        fetchFeedbackRowsFromDb(params.supabase, userId, profileId),
        fetchTasteRowFromDb(params.supabase, userId, profileId),
      ]);

      if (!fbRes.error && Array.isArray(fbRes.rows)) {
        feedbackRows = fbRes.rows;
        setMemoryFeedbackRows(scopeKey, feedbackRows);
      } else if (fbRes.error && !isMissingTasteTableError(fbRes.error)) {
        console.warn(
          '[RadarTasteService] Failed reading user_radar_feedback:',
          (fbRes.error as { message?: string }).message || String(fbRes.error)
        );
      }

      if (tasteRes.row?.last_reset_at) {
        lastResetAt = tasteRes.row.last_reset_at;
      }

      if (!params.prefsOverride && tasteRes.row?.taste_vector) {
        const hydrated = hydrateTasteVector(tasteRes.row.taste_vector);
        prefs = {
          memoryEnabled: hydrated.memoryEnabled !== false,
          suppressed: sanitizeRadarTasteSuppressed(hydrated.suppressed),
          pinned: sanitizeRadarTastePinned(hydrated.pinned),
        };
        setMemoryPrefs(scopeKey, prefs);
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

  setMemoryPrefs(scopeKey, prefs);

  const profile = buildTasteProfileFromFeedbackRows({
    userId,
    profileId,
    rows: feedbackRows,
    lastResetAt,
    memoryEnabled: prefs.memoryEnabled,
    suppressed: prefs.suppressed,
    pinned: prefs.pinned,
  });

  if (params.supabase && isPersistentDbUserId(userId)) {
    try {
      const nowIso = new Date().toISOString();
      const { error } = await upsertTasteRowInDb(params.supabase, {
        userId,
        profileId,
        signalCount: profile.signalCount,
        tasteVector: profile.tasteVector,
        lastResetAt: profile.lastResetAt,
        updatedAt: nowIso,
      });
      if (error) {
        if (isMissingTasteTableError(error)) {
          if (!warnedMissingTasteTable) {
            warnedMissingTasteTable = true;
            console.warn(
              '[RadarTasteService] Taste tables missing — using bounded in-memory taste fallback.'
            );
          }
        } else {
          console.warn(
            '[RadarTasteService] user_radar_taste upsert warning:',
            (error as { message?: string }).message || String(error)
          );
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
 * Granular Feed Memory editor (`remove`, `add`, `toggle_enabled`) persisted durably in
 * `user_radar_taste.taste_vector_json` (zero new SQL migrations).
 * - `remove`: strips item from active vector/pinned and records in `suppressed[category]` so
 *   future `More like this` recomputations never resurrect it.
 * - `add`: pins a custom niche, keyword, or creator handle (and clears it from `suppressed`).
 * - `toggle_enabled`: persists the master `Use Feed Memory for VideoRadar` ON/OFF switch.
 */
export async function updateRadarFeedMemoryItem(params: {
  userId: string;
  profileId?: string | null;
  action: 'remove' | 'add' | 'toggle_enabled';
  category?: FeedMemoryCategory;
  value?: string;
  enabled?: boolean;
  supabase?: SupabaseClient | null;
}): Promise<RadarTasteProfile> {
  const userId = String(params.userId || '').trim() || 'guest';
  const profileId = normalizeTasteProfileId(params.profileId);
  const scopeKey = buildScopeKey(userId, profileId);

  // Hydrate latest prefs from DB first so mutations never clobber concurrent changes
  const currentProfile = await getRadarTasteProfile({
    userId,
    profileId,
    supabase: params.supabase,
  });

  const nextPrefs: StoredMemoryPrefs = {
    memoryEnabled: currentProfile.memoryEnabled !== false,
    suppressed: {
      niche: [...currentProfile.suppressed.niche],
      keyword: [...currentProfile.suppressed.keyword],
      format: [...currentProfile.suppressed.format],
      creator: [...currentProfile.suppressed.creator],
    },
    pinned: {
      niche: [...currentProfile.pinned.niche],
      keyword: [...currentProfile.pinned.keyword],
      creator: [...currentProfile.pinned.creator],
    },
  };

  if (params.action === 'toggle_enabled') {
    nextPrefs.memoryEnabled = Boolean(params.enabled);
  } else if (params.action === 'remove') {
    const category = params.category;
    if (!category || !['niche', 'keyword', 'format', 'creator'].includes(category)) {
      throw new Error('Invalid Feed Memory category for remove.');
    }
    const key = normalizeFeedMemoryItemKey(category, params.value);
    if (!key) {
      throw new Error('Invalid Feed Memory value to remove.');
    }
    if (!nextPrefs.suppressed[category].includes(key)) {
      nextPrefs.suppressed[category] = [key, ...nextPrefs.suppressed[category]].slice(
        0,
        MAX_SUPPRESSED_PER_CATEGORY
      );
    }
    if (category === 'niche' || category === 'keyword' || category === 'creator') {
      nextPrefs.pinned[category] = nextPrefs.pinned[category].filter((item) => item !== key);
    }
  } else if (params.action === 'add') {
    const category = params.category;
    if (!category || !['niche', 'keyword', 'creator'].includes(category)) {
      throw new Error('Invalid Feed Memory category for add (expected niche, keyword, or creator).');
    }
    const key = normalizeFeedMemoryItemKey(category, params.value);
    if (!key) {
      throw new Error('Enter a valid topic, keyword, or creator handle.');
    }
    const addCategory = category as FeedMemoryAddCategory;
    nextPrefs.suppressed[addCategory] = nextPrefs.suppressed[addCategory].filter(
      (item) => item !== key
    );
    if (!nextPrefs.pinned[addCategory].includes(key)) {
      nextPrefs.pinned[addCategory] = [key, ...nextPrefs.pinned[addCategory]].slice(
        0,
        MAX_PINNED_PER_CATEGORY
      );
    }
  } else {
    throw new Error('Unsupported Feed Memory action.');
  }

  tasteProfileCache.delete(scopeKey);
  setMemoryPrefs(scopeKey, nextPrefs);

  return recomputeTasteProfile({
    userId,
    profileId,
    supabase: params.supabase,
    fallbackResetAt: currentProfile.lastResetAt,
    prefsOverride: nextPrefs,
  });
}

/**
 * Records or removes explicit VideoRadar taste feedback (`more_like_this` | `less_like_this` | `adapted` | `remove`),
 * extracts deterministic 6-axis features (<10ms, zero AI/transcript calls), recomputes `user_radar_taste`,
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
        let delError: { message?: string } | null = null;
        const idColOrder =
          detectedFeedbackShape === 'canonical'
            ? (['shortcode', 'video_id'] as const)
            : (['video_id', 'shortcode'] as const);
        for (const idCol of idColOrder) {
          const delRes = await params.supabase
            .from('user_radar_feedback')
            .delete()
            .eq('user_id', userId)
            .eq('profile_id', profileId)
            .eq(idCol, canonicalVideoId);
          delError = delRes.error;
          if (!delError) {
            if (idCol === 'shortcode') detectedFeedbackShape = 'canonical';
            else if (detectedFeedbackShape === 'canonical') detectedFeedbackShape = 'prod_slim';
            break;
          }
          if (!isMissingTasteColumnError(delError)) break;
        }
        if (delError && !isMissingTasteTableError(delError)) {
          console.warn('[RadarTasteService] feedback delete warning:', delError.message);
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
    activeSignal =
      params.signal === 'less_like_this'
        ? 'less_like_this'
        : params.signal === 'adapted'
          ? 'adapted'
          : 'more_like_this';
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
      shortcode: canonicalVideoId,
      signal: activeSignal,
      features,
      features_json: features,
      created_at: nowIso,
      updated_at: nowIso,
    };

    upsertMemoryFeedbackRow(scopeKey, canonicalVideoId, feedbackRow);

    if (params.supabase && isPersistentDbUserId(userId)) {
      try {
        let upsertErr: { message?: string } | null = null;
        for (const shape of getFeedbackShapeOrder()) {
          const rowPayload: Record<string, unknown> =
            shape === 'canonical'
              ? {
                  user_id: userId,
                  profile_id: profileId,
                  shortcode: canonicalVideoId,
                  signal: activeSignal,
                  features_json: features,
                  created_at: nowIso,
                  updated_at: nowIso,
                }
              : shape === 'legacy'
                ? {
                    user_id: userId,
                    profile_id: profileId,
                    video_id: canonicalVideoId,
                    signal: activeSignal,
                    features,
                    created_at: nowIso,
                    updated_at: nowIso,
                  }
                : {
                    user_id: userId,
                    profile_id: profileId,
                    video_id: canonicalVideoId,
                    signal: activeSignal,
                    video_format: features.videoFormat || null,
                    creator_handle: features.creatorHandle || null,
                    created_at: nowIso,
                    updated_at: nowIso,
                  };
          const onConflict =
            shape === 'canonical' ? 'user_id,profile_id,shortcode' : 'user_id,profile_id,video_id';
          const res = await params.supabase
            .from('user_radar_feedback')
            .upsert(rowPayload, { onConflict });
          upsertErr = res.error;
          if (!upsertErr) {
            detectedFeedbackShape = shape;
            break;
          }
          if (!isMissingTasteColumnError(upsertErr)) break;
        }
        if (upsertErr) {
          if (isMissingTasteTableError(upsertErr)) {
            if (!warnedMissingTasteTable) {
              warnedMissingTasteTable = true;
              console.warn(
                '[RadarTasteService] user_radar_feedback missing — using bounded in-memory taste fallback.'
              );
            }
          } else {
            console.warn('[RadarTasteService] user_radar_feedback upsert warning:', upsertErr.message);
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
    positiveSignalCount: profile.positiveSignalCount,
    negativeSignalCount: profile.negativeSignalCount,
    memoryEnabled: profile.memoryEnabled,
    tasteSummary: profile.summary,
    likedVideoIds: profile.likedVideoIds,
    profile,
  };
}

/**
 * Fast Feed Memory profile read for `(userId, profileId)` backed by bounded TTL cache,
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
      const [tasteRes, fbRes] = await Promise.all([
        fetchTasteRowFromDb(params.supabase, userId, profileId),
        fetchFeedbackRowsFromDb(params.supabase, userId, profileId),
      ]);

      const fbOk = !fbRes.error && Array.isArray(fbRes.rows);
      const typedRows = fbOk ? fbRes.rows! : getMemoryFeedbackRows(scopeKey);
      if (fbOk) {
        setMemoryFeedbackRows(scopeKey, typedRows);
      } else if (fbRes.error && !isMissingTasteTableError(fbRes.error)) {
        console.warn(
          '[RadarTasteService] Failed reading user_radar_feedback:',
          (fbRes.error as { message?: string }).message || String(fbRes.error)
        );
      }

      const lastResetAt = tasteRes.row?.last_reset_at ?? null;
      if (lastResetAt !== null) {
        setBoundedMapEntry(memoryResetAtByScope, scopeKey, lastResetAt, MEMORY_FEEDBACK_MAX_SCOPES);
      }

      if (tasteRes.row) {
        const rec = tasteRes.row;
        const vector = hydrateTasteVector(rec.taste_vector);
        const suppressed = sanitizeRadarTasteSuppressed(vector.suppressed);
        const pinned = sanitizeRadarTastePinned(vector.pinned);
        const memoryEnabled = vector.memoryEnabled !== false;
        setMemoryPrefs(scopeKey, { memoryEnabled, suppressed, pinned });

        const likedVideoIds: string[] = [];
        const dislikedVideoIds: string[] = [];
        let positiveCount = 0;
        for (const row of typedRows) {
          const normId = toCanonicalVideoIdKey(row.shortcode ?? row.video_id);
          if (!normId) continue;
          if (row.signal === 'less_like_this') {
            dislikedVideoIds.push(normId);
          } else {
            positiveCount += 1;
            if (row.signal === 'more_like_this') {
              likedVideoIds.push(normId);
            }
          }
        }

        const effectivePositiveCount =
          typedRows.length > 0
            ? positiveCount
            : typeof vector.positiveSignalCount === 'number'
              ? vector.positiveSignalCount
              : 0;
        const effectiveNegativeCount =
          typedRows.length > 0
            ? dislikedVideoIds.length
            : typeof vector.negativeSignalCount === 'number'
              ? vector.negativeSignalCount
              : 0;
        const resolvedCount =
          typeof rec.signal_count === 'number' && Number.isFinite(rec.signal_count)
            ? Math.max(0, rec.signal_count)
            : effectivePositiveCount + effectiveNegativeCount;

        const profile: RadarTasteProfile = {
          userId,
          profileId,
          memoryEnabled,
          signalCount: resolvedCount,
          positiveSignalCount: effectivePositiveCount,
          negativeSignalCount: effectiveNegativeCount,
          moreLikeThisCount: typedRows.length > 0 ? likedVideoIds.length : effectivePositiveCount,
          lessLikeThisCount: effectiveNegativeCount,
          tasteVector: vector,
          summary: vector.summary,
          suppressed,
          pinned,
          likedVideoIds,
          dislikedVideoIds,
          lastResetAt: rec.last_reset_at ?? vector.lastResetAt ?? null,
          updatedAt: rec.updated_at ?? null,
        };
        updateTasteCache(scopeKey, profile);
        return profile;
      }

      if (typedRows.length > 0) {
        const memPrefs = getMemoryPrefs(scopeKey);
        const profile = buildTasteProfileFromFeedbackRows({
          userId,
          profileId,
          rows: typedRows,
          lastResetAt,
          memoryEnabled: memPrefs.memoryEnabled,
          suppressed: memPrefs.suppressed,
          pinned: memPrefs.pinned,
        });
        updateTasteCache(scopeKey, profile);
        return profile;
      }

      if (tasteRes.error && !isMissingTasteTableError(tasteRes.error)) {
        console.warn(
          '[RadarTasteService] Failed reading user_radar_taste:',
          (tasteRes.error as { message?: string }).message || String(tasteRes.error)
        );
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
  const memPrefs = getMemoryPrefs(scopeKey);
  const profile = buildTasteProfileFromFeedbackRows({
    userId,
    profileId,
    rows: memRows,
    lastResetAt: memResetAt,
    memoryEnabled: memPrefs.memoryEnabled,
    suppressed: memPrefs.suppressed,
    pinned: memPrefs.pinned,
  });
  updateTasteCache(scopeKey, profile);
  return profile;
}

/**
 * Clean reset for `(userId, profileId)`:
 * - Deletes all `user_radar_feedback` rows for `(userId, profileId)`
 * - Resets `user_radar_taste` (`signal_count = 0`, empty `pinned`/`suppressed`, `memoryEnabled = true`)
 * - Clears bounded cache & in-memory feedback rows/prefs for this profile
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

  const cleanPrefs: StoredMemoryPrefs = {
    memoryEnabled: true,
    suppressed: createEmptySuppressed(),
    pinned: createEmptyPinned(),
  };

  tasteProfileCache.delete(scopeKey);
  setMemoryFeedbackRows(scopeKey, []);
  setMemoryPrefs(scopeKey, cleanPrefs);
  setBoundedMapEntry(memoryResetAtByScope, scopeKey, nowIso, MEMORY_FEEDBACK_MAX_SCOPES);

  if (params.supabase && isPersistentDbUserId(userId)) {
    try {
      const [{ error: delErr }, { error: upsertErr }] = await Promise.all([
        params.supabase
          .from('user_radar_feedback')
          .delete()
          .eq('user_id', userId)
          .eq('profile_id', profileId),
        upsertTasteRowInDb(params.supabase, {
          userId,
          profileId,
          signalCount: 0,
          tasteVector: createEmptyTasteVector(nowIso, cleanPrefs),
          lastResetAt: nowIso,
          updatedAt: nowIso,
        }),
      ]);
      if (delErr && !isMissingTasteTableError(delErr)) {
        console.warn('[RadarTasteService] reset delete warning:', delErr.message);
      }
      if (upsertErr && !isMissingTasteTableError(upsertErr)) {
        console.warn(
          '[RadarTasteService] reset upsert warning:',
          (upsertErr as { message?: string }).message || String(upsertErr)
        );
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

  const resetProfile = createEmptyTasteProfile(userId, profileId, nowIso, cleanPrefs);
  updateTasteCache(scopeKey, resetProfile);
  return resetProfile;
}
