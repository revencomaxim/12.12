/**
 * Unified provider-agnostic Instagram data contract & shared normalizers.
 *
 * Consumed by:
 *   - ShortVidAPI adapter (primary for profile, userReels, post)
 *   - Herascrape adapter (secondary/failover + primary for search, hashtags/top, similar, audio/trending)
 *   - ScrapeCreators adapter (optional tertiary fallback when legacy keys exist)
 *   - instagramProviderRouter (priority routing, circuit breaker, instant 402 failover)
 *
 * Security invariant: NEVER store, echo, or log raw API keys or secrets.
 */

export type IgProviderName = 'shortvidapi' | 'herascrape' | 'scrapecreators';

export type IgProviderOperation =
  | 'profile'
  | 'userReels'
  | 'userPosts'
  | 'post'
  | 'searchUsers'
  | 'hashtagTop'
  | 'similarCreators'
  | 'trendingAudio'
  | 'audioReels';

export type IgProviderCapabilities = Record<IgProviderOperation, boolean>;

export interface NormalizedIgProfile {
  username: string;
  userId: string;
  fullName: string;
  bio: string;
  followersCount: number;
  followingCount: number;
  mediaCount: number;
  avatarUrl: string;
  isPrivate: boolean;
  isVerified: boolean;
  provider: IgProviderName;
}

export interface NormalizedIgReel {
  shortcode: string;
  id: string;
  username: string;
  userId: string;
  caption: string;
  postedAt: string | null;
  durationSec: number | null;
  views: number | null;
  likes: number;
  comments: number;
  engagementRate: number | null;
  thumbnailUrl: string;
  videoUrl: string;
  audioId: string | null;
  audioTitle: string | null;
  audioArtist: string | null;
  isOriginalAudio: boolean | null;
  productType: string | null;
  provider: IgProviderName;
}

export interface NormalizedIgAudio {
  audioId: string;
  title: string;
  artist: string;
  durationSec: number | null;
  usageCount: number | null;
  isTrending: boolean;
  coverUrl: string;
  provider: IgProviderName;
}

export interface NormalizedIgSearchUser {
  username: string;
  userId: string;
  fullName: string;
  followersCount: number;
  avatarUrl: string;
  isPrivate: boolean;
  isVerified: boolean;
  provider: IgProviderName;
}

export interface NormalizedIgPage<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
  provider: IgProviderName;
}

export interface NormalizedIgBalance {
  provider: IgProviderName;
  balanceUsd: number | null;
  rawStatus?: string;
}

export interface IgProviderCallOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  /** Optional cursor for paginated operations. */
  cursor?: string | null;
  /** Optional item count hint (where supported by upstream). */
  count?: number;
  /** Herascrape: sort user reels by view count. */
  sortByViews?: boolean;
  /** Herascrape: filter hashtag top results to `product_type === 'clips'`. */
  clipsOnly?: boolean;
  /** Herascrape: expand similar creators with recent media previews. */
  expand?: boolean;
  /** Optional pre-resolved Supabase numeric `pk` lookup hook (zero new SQL migrations). */
  lookupCreatorUserId?: (username: string) => Promise<string | null>;
  /** Optional callback to persist newly resolved `username -> pk` mapping. */
  persistCreatorUserId?: (username: string, userId: string) => Promise<void>;
}

export type IgProviderErrorCode =
  | 'CREDIT_EXHAUSTED'
  | 'RATE_LIMITED'
  | 'UPSTREAM_UNAVAILABLE'
  | 'NOT_FOUND_OR_PRIVATE'
  | 'UNSUPPORTED_CAPABILITY'
  | 'INVALID_INPUT'
  | 'ALL_IG_PROVIDERS_EXHAUSTED';

export class IgProviderError extends Error {
  readonly provider: IgProviderName;
  readonly code: IgProviderErrorCode;
  readonly statusCode: number;
  readonly errorCode?: string;
  readonly detail?: string;

  constructor(params: {
    provider: IgProviderName;
    code: IgProviderErrorCode;
    statusCode: number;
    message: string;
    errorCode?: string;
    detail?: string;
    cause?: unknown;
  }) {
    super(params.message);
    this.name = 'IgProviderError';
    this.provider = params.provider;
    this.code = params.code;
    this.statusCode = params.statusCode;
    this.errorCode = params.errorCode;
    this.detail = params.detail;
    if (params.cause !== undefined) {
      (this as { cause?: unknown }).cause = params.cause;
    }
  }
}

export class AllIgProvidersExhaustedError extends Error {
  readonly code = 'ALL_IG_PROVIDERS_EXHAUSTED' as const;
  readonly statusCode = 402 as const;
  readonly operation: IgProviderOperation;
  readonly attemptedProviders: IgProviderName[];
  readonly errors: Array<{ provider: IgProviderName; code: IgProviderErrorCode; statusCode: number }>;

  constructor(params: {
    operation: IgProviderOperation;
    attemptedProviders: IgProviderName[];
    errors: Array<{ provider: IgProviderName; code: IgProviderErrorCode; statusCode: number }>;
    message?: string;
  }) {
    super(
      params.message ||
        `All configured Instagram data providers are exhausted or unavailable for "${params.operation}".`
    );
    this.name = 'AllIgProvidersExhaustedError';
    this.operation = params.operation;
    this.attemptedProviders = params.attemptedProviders;
    this.errors = params.errors;
  }
}

export interface IgProviderAdapter {
  readonly name: IgProviderName;
  readonly supports: IgProviderCapabilities;
  isConfigured(env?: Record<string, string | undefined>): boolean;
  getProfile(username: string, opts?: IgProviderCallOptions): Promise<NormalizedIgProfile>;
  getUserReels(
    usernameOrId: string,
    cursor?: string | null,
    opts?: IgProviderCallOptions
  ): Promise<NormalizedIgPage<NormalizedIgReel>>;
  getUserPosts?(
    usernameOrId: string,
    cursor?: string | null,
    opts?: IgProviderCallOptions
  ): Promise<NormalizedIgPage<NormalizedIgReel>>;
  getPost(shortcodeOrUrl: string, opts?: IgProviderCallOptions): Promise<NormalizedIgReel>;
  searchUsers?(
    query: string,
    cursor?: string | null,
    opts?: IgProviderCallOptions
  ): Promise<NormalizedIgPage<NormalizedIgSearchUser>>;
  searchHashtagTop?(
    tag: string,
    cursor?: string | null,
    opts?: IgProviderCallOptions
  ): Promise<NormalizedIgPage<NormalizedIgReel>>;
  getSimilarCreators?(
    userIdOrUsername: string,
    opts?: IgProviderCallOptions
  ): Promise<NormalizedIgPage<NormalizedIgSearchUser>>;
  getTrendingAudio?(
    cursor?: string | null,
    opts?: IgProviderCallOptions
  ): Promise<NormalizedIgPage<NormalizedIgAudio>>;
  getAudioReels?(
    audioId: string,
    cursor?: string | null,
    opts?: IgProviderCallOptions
  ): Promise<NormalizedIgPage<NormalizedIgReel>>;
  getBalance?(opts?: IgProviderCallOptions): Promise<NormalizedIgBalance>;
}

const PLACEHOLDER_VALUE_RE =
  /^(MY_GEMINI_API_KEY|YOUR_API_KEY|REPLACE_ME|CHANGE_ME|PLACEHOLDER|NONE|NULL|UNDEFINED|VALUE|<[^>]+>|\$\{\{?[^}]+\}?})$/i;

export function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

export function pickFirstString(...candidates: unknown[]): string {
  for (const c of candidates) {
    if (typeof c === 'string') {
      const trimmed = c.trim();
      if (trimmed) return trimmed;
    }
  }
  return '';
}

export function toCleanIdString(val: unknown): string {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return '';
    return trimmed;
  }
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
    return String(Math.trunc(val));
  }
  if (typeof val === 'bigint' && val > 0n) {
    return val.toString();
  }
  return '';
}

export function isNumericPkString(val: string | null | undefined): val is string {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  return /^\d{1,14}$/.test(trimmed);
}

export function toSafeCount(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return Math.max(0, Math.round(val));
  }
  if (typeof val === 'string') {
    const cleaned = val.replace(/,/g, '').trim();
    if (cleaned) {
      const n = Number(cleaned);
      if (Number.isFinite(n)) return Math.max(0, Math.round(n));
    }
  }
  return 0;
}

export function toNullableCount(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
    return Math.round(val);
  }
  if (typeof val === 'string') {
    const cleaned = val.replace(/,/g, '').trim();
    if (cleaned) {
      const n = Number(cleaned);
      if (Number.isFinite(n) && n >= 0) return Math.round(n);
    }
  }
  return null;
}

/**
 * Shared view-count extractor.
 * ALWAYS prioritizes real play counts (`play_count`, `video_play_count`, `ig_play_count`,
 * `playCount`, `videoPlayCount`, `igPlayCount`) across ALL provided records before ever
 * falling back to `video_view_count` / `view_count` / `views`.
 */
export function extractNormalizedPlayCount(
  ...records: Array<Record<string, unknown> | null | undefined>
): number | null {
  const playKeys = [
    'play_count',
    'video_play_count',
    'ig_play_count',
    'fb_play_count',
    'playCount',
    'videoPlayCount',
    'igPlayCount',
  ] as const;
  const fallbackKeys = [
    'video_view_count',
    'videoViewCount',
    'view_count',
    'viewCount',
    'views',
  ] as const;

  let maxPrimaryPositive = 0;
  let maxFallbackPositive = 0;
  let sawExplicitZero = false;

  for (const key of playKeys) {
    for (const rec of records) {
      if (!rec) continue;
      const n = toNullableCount(rec[key]);
      if (n !== null) {
        if (n > maxPrimaryPositive) maxPrimaryPositive = n;
        else if (n === 0) sawExplicitZero = true;
      }
    }
  }
  if (maxPrimaryPositive > 0) return maxPrimaryPositive;

  for (const key of fallbackKeys) {
    for (const rec of records) {
      if (!rec) continue;
      const n = toNullableCount(rec[key]);
      if (n !== null) {
        if (n > maxFallbackPositive) maxFallbackPositive = n;
        else if (n === 0) sawExplicitZero = true;
      }
    }
  }
  if (maxFallbackPositive > 0) return maxFallbackPositive;

  return sawExplicitZero ? 0 : null;
}

/**
 * Safe engagement rate calculator:
 * - Returns `null` when `views` is null/<=0
 * - Returns `null` when `likes + comments > views` (impossible >100% engagement)
 * - Caps result at `<= 100`, rounded to 2 decimal places.
 */
export function computeSafeNormalizedEngagementRate(
  views: number | null | undefined,
  likes: number | null | undefined,
  comments: number | null | undefined
): number | null {
  if (typeof views !== 'number' || !Number.isFinite(views) || views <= 0) return null;
  const safeLikes = typeof likes === 'number' && Number.isFinite(likes) && likes > 0 ? likes : 0;
  const safeComments =
    typeof comments === 'number' && Number.isFinite(comments) && comments > 0 ? comments : 0;
  const total = safeLikes + safeComments;
  if (total > views) return null;
  const pct = (total / views) * 100;
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) return null;
  return Number(Math.min(100, pct).toFixed(2));
}

export function toSafeIsoTimestamp(val: unknown): string | null {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
    const ms = val > 1e12 ? val : val * 1000;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const numeric = Number(trimmed);
    if (Number.isFinite(numeric) && numeric > 1_000_000_000) {
      const ms = numeric > 1e12 ? numeric : numeric * 1000;
      const d = new Date(ms);
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }
    const parsed = Date.parse(trimmed);
    if (!Number.isNaN(parsed)) {
      return new Date(parsed).toISOString();
    }
  }
  return null;
}

export function normalizeIgHandle(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '';
  let s = raw.trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      const firstSeg = u.pathname
        .split('/')
        .map((p) => p.trim())
        .filter(Boolean)[0];
      if (firstSeg) s = firstSeg;
    } catch {
      // fall through
    }
  }
  s = s.replace(/^@+/, '').split(/[/?#]/)[0].trim().toLowerCase();
  if (!/^[a-z0-9._]{1,30}$/.test(s)) return '';
  return s;
}

export function extractIgShortcode(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const urlMatch = trimmed.match(/instagram\.com\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]{5,25})/i);
  if (urlMatch?.[1]) return urlMatch[1];
  const bare = trimmed.split(/[?#]/)[0].replace(/^\/+|\/+$/g, '');
  if (/^[A-Za-z0-9_-]{5,25}$/.test(bare)) return bare;
  return '';
}

export function stripHashtagPrefix(raw: string | null | undefined): string {
  return String(raw || '')
    .trim()
    .replace(/^#+/, '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

export function extractCaptionString(media: Record<string, unknown>, fallback?: Record<string, unknown> | null): string {
  const candidates = [media.caption, fallback?.caption];
  for (const c of candidates) {
    if (typeof c === 'string') return c.trim();
    const obj = asRecord(c);
    if (obj && typeof obj.text === 'string') return obj.text.trim();
  }
  const edge = asRecord(media.edge_media_to_caption);
  if (edge && Array.isArray(edge.edges) && edge.edges[0]) {
    const node = asRecord(asRecord(edge.edges[0])?.node);
    if (node && typeof node.text === 'string') return node.text.trim();
  }
  return '';
}

export function extractAudioFieldsFromMedia(media: Record<string, unknown>): {
  audioId: string | null;
  audioTitle: string | null;
  audioArtist: string | null;
  isOriginalAudio: boolean | null;
  audioDurationSec: number | null;
  audioCoverUrl: string;
} {
  const clipsMeta = asRecord(media.clips_metadata) ?? asRecord(media.clipsMetadata);
  const musicMeta = asRecord(media.music_metadata) ?? asRecord(media.musicMetadata);
  const musicInfo = asRecord(clipsMeta?.music_info) ?? asRecord(musicMeta?.music_info) ?? asRecord(media.music_info);
  const musicAsset = asRecord(musicInfo?.music_asset_info) ?? asRecord(media.music_asset_info);
  const originalSound =
    asRecord(clipsMeta?.original_sound_info) ??
    asRecord(musicMeta?.original_sound_info) ??
    asRecord(media.original_sound_info);

  if (musicAsset) {
    const id = toCleanIdString(musicAsset.audio_asset_id ?? musicAsset.audio_cluster_id ?? musicAsset.id);
    if (id) {
      const durMs = toNullableCount(musicAsset.duration_in_ms);
      return {
        audioId: id,
        audioTitle: pickFirstString(musicAsset.title) || null,
        audioArtist: pickFirstString(musicAsset.display_artist, musicAsset.artist_name) || null,
        isOriginalAudio: false,
        audioDurationSec: durMs && durMs > 0 ? Number((durMs / 1000).toFixed(2)) : null,
        audioCoverUrl: pickFirstString(musicAsset.cover_artwork_thumbnail_uri, musicAsset.cover_artwork_uri),
      };
    }
  }

  if (originalSound) {
    const id = toCleanIdString(originalSound.audio_asset_id ?? originalSound.id);
    if (id) {
      const igArtist = asRecord(originalSound.ig_artist);
      const durMs = toNullableCount(originalSound.duration_in_ms);
      return {
        audioId: id,
        audioTitle: pickFirstString(originalSound.original_audio_title, originalSound.title) || 'Original audio',
        audioArtist:
          pickFirstString(igArtist?.username, igArtist?.full_name, originalSound.artist_name) || null,
        isOriginalAudio: true,
        audioDurationSec: durMs && durMs > 0 ? Number((durMs / 1000).toFixed(2)) : null,
        audioCoverUrl: pickFirstString(igArtist?.profile_pic_url, originalSound.cover_artwork_uri),
      };
    }
  }

  const directId = toCleanIdString(media.audio_id ?? media.audioId);
  if (directId) {
    return {
      audioId: directId,
      audioTitle: pickFirstString(media.audio_title, media.audioTitle) || null,
      audioArtist: pickFirstString(media.audio_artist, media.audioArtist) || null,
      isOriginalAudio:
        typeof media.is_original_audio === 'boolean'
          ? media.is_original_audio
          : typeof media.isOriginalAudio === 'boolean'
            ? media.isOriginalAudio
            : null,
      audioDurationSec: null,
      audioCoverUrl: '',
    };
  }

  return {
    audioId: null,
    audioTitle: null,
    audioArtist: null,
    isOriginalAudio: null,
    audioDurationSec: null,
    audioCoverUrl: '',
  };
}

function cleanSecretValue(raw: string | undefined): string {
  if (typeof raw !== 'string') return '';
  let trimmed = raw.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  if (!trimmed || PLACEHOLDER_VALUE_RE.test(trimmed)) return '';
  return trimmed;
}

/**
 * Discovers API keys for a provider prefix (e.g. `SHORTVID_API_KEY` or `HERASCRAPE_API_KEY`),
 * supporting base var, numbered variants (`_1`, `_2`, ...), and plural comma-separated (`*S`).
 * Returns deduplicated raw values strictly for outbound `x-api-key` headers — NEVER log them.
 */
export function discoverProviderApiKeys(
  baseEnvName: string,
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>
): string[] {
  const escaped = baseEnvName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const singleRe = new RegExp(`^${escaped}(?:_\\d+)?$`, 'i');
  const listRe = new RegExp(`^${escaped}S(?:_\\d+)?$`, 'i');

  const entries: Array<{ name: string; value: string; isList: boolean }> = [];
  for (const [k, v] of Object.entries(env)) {
    if (!v) continue;
    if (singleRe.test(k)) {
      entries.push({ name: k, value: v, isList: false });
    } else if (listRe.test(k)) {
      entries.push({ name: k, value: v, isList: true });
    }
  }

  entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of entries) {
    const parts = entry.isList ? entry.value.split(/[\n,;]+/) : [entry.value];
    for (const part of parts) {
      const cleaned = cleanSecretValue(part);
      if (cleaned && !seen.has(cleaned)) {
        seen.add(cleaned);
        out.push(cleaned);
      }
    }
  }
  return out;
}

export function isTimeoutOrNetworkError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; message?: string; code?: string };
  if (e.name === 'AbortError' || e.name === 'TimeoutError') return true;
  if (
    e.code === 'ECONNRESET' ||
    e.code === 'ETIMEDOUT' ||
    e.code === 'EAI_AGAIN' ||
    e.code === 'ECONNREFUSED' ||
    e.code === 'ENOTFOUND'
  ) {
    return true;
  }
  return /aborted|timed?\s*out|timeout|network|fetch failed|econnreset|socket hang up/i.test(
    String(e.message || '')
  );
}

export function redactTextForLogs(text: string, secrets: readonly string[]): string {
  let out = String(text || '');
  for (const s of secrets) {
    if (s && s.length >= 4) {
      out = out.split(s).join('[REDACTED]');
    }
  }
  return out.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');
}

export function buildCombinedAbortSignal(
  timeoutMs: number,
  parentSignal?: AbortSignal
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    const err = new Error(`Request timed out after ${timeoutMs}ms`);
    err.name = 'TimeoutError';
    controller.abort(err);
  }, timeoutMs);

  const onParentAbort = () => {
    controller.abort(parentSignal?.reason);
  };

  if (parentSignal) {
    if (parentSignal.aborted) {
      clearTimeout(timer);
      controller.abort(parentSignal.reason);
    } else {
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (parentSignal) {
        parentSignal.removeEventListener('abort', onParentAbort);
      }
    },
  };
}
