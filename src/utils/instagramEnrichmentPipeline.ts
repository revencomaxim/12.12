/**
 * Pure two-step Instagram video ingestion, Bright Data Instagram Scraper API helpers,
 * and normalized single-post / profile metadata parsing.
 *
 * Design rules:
 * 1. NEVER extract view counts from embeds, hashtag/search responses, window._sharedData,
 *    or deprecated Graph API metrics.
 * 2. Step 1 stores each video's shortcode (from /reel/{shortcode}/, /reels/{shortcode}/, or /p/{shortcode}/).
 * 3. Step 2 enriches metadata asynchronously via the official Bright Data Datasets v3 API:
 *    - Reels (/reel/ or /reels/): gd_lyclm20il4r5helnj
 *    - Posts (/p/): gd_lk5ns7kz21pck8jpis
 *    - Profiles: gd_l1vikfch901nx3by4
 * 4. Parse views strictly via fallback chain:
 *    `video_play_count` -> `views` -> `play_count` -> `video_view_count` -> `null`.
 * 5. Cache with `views_updated_at` timestamp (24h cooldown) —
 *    NEVER overwrite an existing valid view count with 0 or null if a later job fails.
 */

import { getActiveUiLanguage } from '../i18n/activeUiLanguageStore.ts';
import { getIntlLocale } from '../i18n/formatters.ts';

export const DEFAULT_IG_METRICS_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const DEFAULT_IG_UNAVAILABLE_RETRY_TTL_MS = 24 * 60 * 60 * 1000; // 24-hour credit-protection cooldown

export const BRIGHTDATA_API_BASE_URL = 'https://api.brightdata.com/datasets/v3';
export const BRIGHTDATA_DATASET_REEL = 'gd_lyclm20il4r5helnj';
export const BRIGHTDATA_DATASET_POST = 'gd_lk5ns7kz21pck8jpis';
export const BRIGHTDATA_DATASET_PROFILE = 'gd_l1vikfch901nx3by4';

export type BrightDataDatasetId =
  | typeof BRIGHTDATA_DATASET_REEL
  | typeof BRIGHTDATA_DATASET_POST
  | typeof BRIGHTDATA_DATASET_PROFILE;

export type EnrichedInstagramViewSource =
  | 'scrapecreators_api'
  | 'brightdata_api'
  | 'apify_residential_proxy'
  | 'user_verified'
  | null;

export type InstagramEnrichmentStatus = 'pending' | 'enriched' | 'unavailable';

export interface ExtractedInstagramShortcode {
  kind: 'reel' | 'p';
  shortcode: string;
  canonicalUrl: string;
}

export interface BrightDataInstagramTarget {
  kind: 'reel' | 'p' | 'profile';
  datasetId: BrightDataDatasetId;
  canonicalUrl: string;
  shortcode?: string;
  username?: string;
}

export interface InstagramVideoIngestInput {
  url?: string;
  shortcode?: string;
  kind?: 'reel' | 'p';
  username?: string;
  mediaId?: string;
  isVideo?: boolean;
  title?: string;
  caption?: string;
  likeCount?: number;
  commentCount?: number;
  durationLabel?: string;
  takenAt?: number;
  publishedLabel?: string;
  thumbnailUrl?: string;
  videoUrl?: string;
}

export interface InstagramEnrichedVideoRecord {
  shortcode: string;
  kind: 'reel' | 'p';
  username: string;
  url: string;
  mediaId: string | null;
  isVideo: boolean;
  title: string;
  caption: string;
  likeCount: number;
  commentCount: number;
  durationLabel: string;
  takenAt: number;
  publishedLabel: string;
  thumbnailUrl: string;
  videoUrl: string;
  /** Real view count from Bright Data Instagram Scraper API, or null when unavailable. */
  views: number | null;
  viewSource: EnrichedInstagramViewSource;
  /** Primary ISO timestamp for when views were last updated (24h freshness window). */
  views_updated_at: string | null;
  /** Backwards-compatible camelCase mirror of `views_updated_at`. */
  viewsFetchedAt: string | null;
  /** ISO timestamp of the last Bright Data scrape attempt (for 24h credit-protection cooldown). */
  lastBrightDataAttemptAt?: string | null;
  nextRefreshAt: string | null;
  enrichmentStatus: InstagramEnrichmentStatus;
  ingestedAt: string;
  updatedAt: string;
}

export interface ParsedInstagramSinglePostMetadata {
  id?: string;
  shortcode: string | null;
  permalink?: string;
  canonicalUrl?: string;
  views: number | null;
  likeCount: number | null;
  commentCount: number | null;
  caption: string;
  title: string;
  username: string;
  thumbnailUrl: string;
  thumbnail_url?: string;
  videoUrl: string;
  media_url?: string;
  durationSec: number | null;
  takenAt: number | null;
  timestamp?: string;
  publishedLabel?: string;
  isVideo: boolean | null;
}

export interface ParsedBrightDataProfilePost {
  shortcode: string;
  url: string;
  isVideo: boolean;
  title: string;
  caption: string;
  views: number | null;
  likeCount: number;
  commentCount: number;
  durationLabel: string;
  takenAt: number;
  publishedLabel: string;
  thumbnailUrl: string;
  videoUrl: string;
}

export interface ParsedBrightDataProfileData {
  username: string;
  fullName: string;
  profileUrl: string;
  followersCount: number;
  postsCount: number;
  profilePicUrl: string;
  recentPosts: ParsedBrightDataProfilePost[];
}

const IG_RESERVED_PATHS = new Set([
  'p',
  'reel',
  'reels',
  'stories',
  'explore',
  'accounts',
  'direct',
  'tv',
  'about',
  'legal',
  'developer',
  'api',
  'graphql',
]);

/**
 * Checks whether a hostname is a strict Instagram public web host (SSRF protection).
 */
export function isAllowedInstagramHost(hostname: string): boolean {
  const host = (hostname || '').trim().toLowerCase();
  return host === 'instagram.com' || host === 'www.instagram.com' || host === 'm.instagram.com';
}

/**
 * Extracts a validated Instagram shortcode from `/reel/{shortcode}/`, `/reels/{shortcode}/`,
 * `/p/{shortcode}/`, or a raw shortcode string.
 */
export function extractInstagramShortcode(
  input: string | null | undefined,
  fallbackKind: 'reel' | 'p' = 'reel'
): ExtractedInstagramShortcode | null {
  const raw = (input || '').trim();
  if (!raw) return null;

  if (/^https?:\/\//i.test(raw)) {
    try {
      const parsed = new URL(raw);
      if (!isAllowedInstagramHost(parsed.hostname)) {
        return null;
      }
      const match = parsed.pathname.match(
        /^\/(?:[^/]+\/)?(reel|reels|p)\/([A-Za-z0-9_-]{5,32})(?:\/|$)/i
      );
      if (match) {
        const kind: 'reel' | 'p' = match[1].toLowerCase() === 'p' ? 'p' : 'reel';
        const shortcode = match[2];
        return {
          kind,
          shortcode,
          canonicalUrl: `https://www.instagram.com/${kind}/${shortcode}/`,
        };
      }
      return null;
    } catch {
      return null;
    }
  }

  const urlMatch = raw.match(
    /instagram\.com\/(?:[^/?#]+\/)?(reel|reels|p)\/([A-Za-z0-9_-]{5,32})/i
  );
  if (urlMatch) {
    const kind: 'reel' | 'p' = urlMatch[1].toLowerCase() === 'p' ? 'p' : 'reel';
    const shortcode = urlMatch[2];
    return {
      kind,
      shortcode,
      canonicalUrl: `https://www.instagram.com/${kind}/${shortcode}/`,
    };
  }

  if (/^[A-Za-z0-9_-]{5,32}$/.test(raw)) {
    return {
      kind: fallbackKind,
      shortcode: raw,
      canonicalUrl: `https://www.instagram.com/${fallbackKind}/${raw}/`,
    };
  }

  return null;
}

/**
 * Resolves any Instagram Reel, Post, or Profile URL/handle into its exact Bright Data Dataset ID
 * and canonical `https://www.instagram.com/...` URL. Rejects non-Instagram hosts (SSRF-safe).
 */
export function resolveBrightDataInstagramTarget(
  input: string | null | undefined,
  fallbackKind: 'reel' | 'p' = 'reel'
): BrightDataInstagramTarget | null {
  const raw = (input || '').trim();
  if (!raw) return null;

  // Handle full URLs strictly via URL parser + Instagram host allowlist
  if (/^https?:\/\//i.test(raw)) {
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      return null;
    }
    if (!isAllowedInstagramHost(parsed.hostname)) {
      return null;
    }

    const mediaMatch = parsed.pathname.match(
      /^\/(?:[^/]+\/)?(reel|reels|p)\/([A-Za-z0-9_-]{5,32})(?:\/|$)/i
    );
    if (mediaMatch) {
      const kind: 'reel' | 'p' = mediaMatch[1].toLowerCase() === 'p' ? 'p' : 'reel';
      const shortcode = mediaMatch[2];
      return {
        kind,
        datasetId: kind === 'p' ? BRIGHTDATA_DATASET_POST : BRIGHTDATA_DATASET_REEL,
        canonicalUrl: `https://www.instagram.com/${kind}/${shortcode}/`,
        shortcode,
      };
    }

    const profileMatch = parsed.pathname.match(
      /^\/([A-Za-z0-9._]{2,35})(?:\/(?:reels|tagged)?)?\/?$/i
    );
    if (profileMatch) {
      const username = profileMatch[1].toLowerCase();
      if (IG_RESERVED_PATHS.has(username)) return null;
      return {
        kind: 'profile',
        datasetId: BRIGHTDATA_DATASET_PROFILE,
        canonicalUrl: `https://www.instagram.com/${username}/`,
        username,
      };
    }
    return null;
  }

  // Handle `@username` profile shorthand
  if (raw.startsWith('@') && /^@[A-Za-z0-9._]{2,35}$/.test(raw)) {
    const username = raw.slice(1).toLowerCase();
    if (IG_RESERVED_PATHS.has(username)) return null;
    return {
      kind: 'profile',
      datasetId: BRIGHTDATA_DATASET_PROFILE,
      canonicalUrl: `https://www.instagram.com/${username}/`,
      username,
    };
  }

  // Handle bare shortcode or `instagram.com/...` without scheme
  const extracted = extractInstagramShortcode(raw, fallbackKind);
  if (extracted) {
    return {
      kind: extracted.kind,
      datasetId: extracted.kind === 'p' ? BRIGHTDATA_DATASET_POST : BRIGHTDATA_DATASET_REEL,
      canonicalUrl: extracted.canonicalUrl,
      shortcode: extracted.shortcode,
    };
  }

  if (/^[A-Za-z0-9._]{2,35}$/.test(raw) && !IG_RESERVED_PATHS.has(raw.toLowerCase())) {
    const username = raw.toLowerCase();
    return {
      kind: 'profile',
      datasetId: BRIGHTDATA_DATASET_PROFILE,
      canonicalUrl: `https://www.instagram.com/${username}/`,
      username,
    };
  }

  return null;
}

const IG_SHORTCODE_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

const IG_SNOWFLAKE_EPOCH_MS = 1314220021721n;

/**
 * Decodes an Instagram shortcode (base64 alphabet) into its 64-bit numeric media PK string.
 */
export function shortcodeToInstagramMediaId(shortcode: string | null | undefined): string | null {
  const clean = (shortcode || '').trim().slice(0, 11);
  if (!clean || !/^[A-Za-z0-9_-]{5,11}$/.test(clean)) return null;
  let id = 0n;
  for (const ch of clean) {
    const idx = IG_SHORTCODE_ALPHABET.indexOf(ch);
    if (idx < 0) return null;
    id = id * 64n + BigInt(idx);
  }
  return id.toString();
}

/**
 * Decodes the true Instagram creation Unix timestamp (seconds) embedded inside a standard
 * 10–11 character Instagram shortcode Snowflake ID. Returns null for non-standard or out-of-range codes.
 */
export function shortcodeToInstagramTakenAt(
  shortcode: string | null | undefined,
  nowMs: number = Date.now()
): number | null {
  const clean = (shortcode || '').trim();
  if (!/^[A-Za-z0-9_-]{10,11}$/.test(clean)) return null;
  const mediaIdStr = shortcodeToInstagramMediaId(clean);
  if (!mediaIdStr) return null;
  try {
    const ms = Number((BigInt(mediaIdStr) >> 23n) + IG_SNOWFLAKE_EPOCH_MS);
    const sec = Math.round(ms / 1000);
    const maxAllowedSec = Math.floor(nowMs / 1000) + 86400;
    if (!Number.isFinite(sec) || sec < 1325376000 || sec > maxAllowedSec) {
      return null;
    }
    return sec;
  } catch {
    return null;
  }
}

function toPositiveIntegerOrNull(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n =
    typeof val === 'string' ? Number(val.replace(/,/g, '').trim()) : Number(val);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n);
}

function toNonNegativeIntegerOrNull(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n =
    typeof val === 'string' ? Number(val.replace(/,/g, '').trim()) : Number(val);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n);
}

function isNonVideoOrSidecar(media: Record<string, unknown>): boolean {
  const typename = String(media.__typename || media.post_type || '');
  if (
    typename === 'XDTGraphSidecar' ||
    typename === 'GraphSidecar' ||
    typename === 'GraphImage'
  ) {
    return true;
  }
  const contentType = String(media.content_type || media.type || '').toLowerCase();
  if (contentType === 'image' || contentType === 'photo' || contentType === 'carousel' || contentType === 'sidecar') {
    return true;
  }
  if (media.media_type === 8 || media.media_type === 1) return true;
  if (media.is_video === false) return true;
  return false;
}

/**
 * Extracts integer view count from a Bright Data or Instagram media object using the exact fallback chain:
 *   `video_play_count` -> `views` -> `play_count` -> `video_view_count` -> `null`
 * Returns `null` for carousels, non-video posts, or 0/missing counts.
 */
export function extractViewsFromMediaObject(media: unknown): number | null {
  if (!media || typeof media !== 'object') return null;
  const obj = media as Record<string, unknown>;
  if (isNonVideoOrSidecar(obj)) return null;

  const videoPlayCount = toPositiveIntegerOrNull(obj.video_play_count);
  if (videoPlayCount !== null) return videoPlayCount;

  const views = toPositiveIntegerOrNull(obj.views);
  if (views !== null) return views;

  const playCount = toPositiveIntegerOrNull(obj.play_count);
  if (playCount !== null) return playCount;

  const videoViewCount = toPositiveIntegerOrNull(obj.video_view_count);
  if (videoViewCount !== null) return videoViewCount;

  return null;
}

function extractCaptionText(media: Record<string, any>): string {
  if (typeof media.description === 'string' && media.description.trim()) {
    return media.description.trim();
  }
  if (typeof media.caption === 'string') return media.caption.trim();
  if (typeof media.caption?.text === 'string') return media.caption.text.trim();
  const edgeText = media.edge_media_to_caption?.edges?.[0]?.node?.text;
  if (typeof edgeText === 'string') return edgeText.trim();
  return '';
}

function deriveTitleFromCaption(
  caption: string,
  shortcode: string | null,
  isVideo: boolean | null
): string {
  const clean = caption
    .replace(/#[A-Za-z0-9_]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.length >= 6) {
    return clean.slice(0, 110);
  }
  return shortcode ? `${isVideo === false ? 'Post' : 'Reel'} ${shortcode}` : '';
}

function pickFirstHttpUrl(candidates: unknown[]): string {
  for (const c of candidates) {
    if (typeof c === 'string' && /^https?:\/\//i.test(c.trim())) {
      return c.trim();
    }
    if (c && typeof c === 'object' && typeof (c as any).url === 'string' && /^https?:\/\//i.test((c as any).url.trim())) {
      return (c as any).url.trim();
    }
  }
  return '';
}

function extractBestThumbnailUrl(media: Record<string, any>): string {
  const direct = pickFirstHttpUrl([
    media.thumbnail,
    media.thumbnail_url,
    media.display_url,
    media.display_uri,
    media.thumbnail_src,
    media.image_url,
  ]);
  if (direct) return direct;

  if (Array.isArray(media.photos) && media.photos.length > 0) {
    const fromPhotos = pickFirstHttpUrl(media.photos);
    if (fromPhotos) return fromPhotos;
  }
  if (Array.isArray(media.images) && media.images.length > 0) {
    const fromImages = pickFirstHttpUrl(media.images);
    if (fromImages) return fromImages;
  }
  if (Array.isArray(media.post_content)) {
    const imgItem = media.post_content.find(
      (p: any) => String(p?.type || '').toLowerCase() === 'image' && typeof p?.url === 'string'
    );
    if (imgItem?.url && /^https?:\/\//i.test(imgItem.url)) return imgItem.url;
  }
  const candidates = media.image_versions2?.candidates;
  if (Array.isArray(candidates) && candidates.length > 0) {
    const fromCandidates = pickFirstHttpUrl(candidates);
    if (fromCandidates) return fromCandidates;
  }
  return '';
}

function extractBestVideoUrl(media: Record<string, any>): string {
  const direct = pickFirstHttpUrl([media.video_url]);
  if (direct) return direct;

  if (Array.isArray(media.videos) && media.videos.length > 0) {
    const fromVideos = pickFirstHttpUrl(media.videos);
    if (fromVideos) return fromVideos;
  }
  if (Array.isArray(media.post_content)) {
    const vidItem = media.post_content.find(
      (p: any) => String(p?.type || '').toLowerCase() === 'video' && typeof p?.url === 'string'
    );
    if (vidItem?.url && /^https?:\/\//i.test(vidItem.url)) return vidItem.url;
  }
  const versions = media.video_versions;
  if (Array.isArray(versions) && versions.length > 0) {
    const fromVersions = pickFirstHttpUrl(versions);
    if (fromVersions) return fromVersions;
  }
  return '';
}

function parseTimestampToUnixSeconds(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw > 1e12 ? Math.round(raw / 1000) : Math.round(raw);
  }
  if (typeof raw === 'string' && raw.trim()) {
    const trimmed = raw.trim();
    if (/^\d{9,14}$/.test(trimmed)) {
      const n = Number(trimmed);
      return n > 1e12 ? Math.round(n / 1000) : Math.round(n);
    }
    const ms = Date.parse(trimmed);
    if (Number.isFinite(ms) && ms > 0) {
      return Math.round(ms / 1000);
    }
  }
  return null;
}

function formatDurationSeconds(sec: number | null): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const rounded = Math.round(sec);
  const mins = Math.floor(rounded / 60);
  const rem = rounded % 60;
  return `${mins}:${rem.toString().padStart(2, '0')}`;
}

export function formatTakenAtLabel(
  takenAt: number | null | undefined,
  uiLanguage?: string
): string {
  if (!takenAt || takenAt <= 0) return '';
  try {
    return new Date(takenAt * 1000).toLocaleDateString(
      getIntlLocale(uiLanguage || getActiveUiLanguage()),
      {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }
    );
  } catch {
    return '';
  }
}

/**
 * Ensures an Instagram post's `takenAt` & `publishedLabel` reflect the true posting date:
 * repairs missing timestamps or poisoned crawl timestamps (>6h newer than the IG Snowflake ID).
 */
export function resolveAccurateInstagramPostTimestamp(
  shortcode: string | null | undefined,
  currentTakenAt: number | null | undefined,
  currentPublishedLabel?: string | null,
  nowMs: number = Date.now()
): { takenAt: number; publishedLabel: string } {
  const numericTakenAt =
    typeof currentTakenAt === 'number' && Number.isFinite(currentTakenAt) && currentTakenAt > 0
      ? Math.round(currentTakenAt)
      : 0;
  const scTakenAt = shortcodeToInstagramTakenAt(shortcode, nowMs);

  let finalTakenAt = numericTakenAt;
  if (scTakenAt !== null && (finalTakenAt <= 0 || finalTakenAt > scTakenAt + 6 * 3600)) {
    finalTakenAt = scTakenAt;
  }

  const formatted = finalTakenAt > 0 ? formatTakenAtLabel(finalTakenAt) : '';
  const cleanExisting = (currentPublishedLabel || '').trim();
  const finalLabel =
    finalTakenAt !== numericTakenAt || !cleanExisting ? formatted || cleanExisting : cleanExisting;

  return { takenAt: finalTakenAt, publishedLabel: finalLabel };
}

/**
 * Parses Bright Data Datasets v3 JSON or NDJSON response payloads into an array of item objects.
 */
export function parseBrightDataResponseItems(payload: unknown): Record<string, any>[] {
  if (Array.isArray(payload)) {
    return payload.filter((item): item is Record<string, any> => Boolean(item && typeof item === 'object'));
  }
  if (typeof payload === 'string') {
    const trimmed = payload.trim();
    if (!trimmed) return [];
    try {
      const parsed = JSON.parse(trimmed);
      return parseBrightDataResponseItems(parsed);
    } catch {
      // Handle NDJSON fallback (one JSON object per line)
      const items: Record<string, any>[] = [];
      for (const line of trimmed.split(/\r?\n/)) {
        const cleanLine = line.trim();
        if (!cleanLine || !cleanLine.startsWith('{')) continue;
        try {
          const parsedLine = JSON.parse(cleanLine);
          if (parsedLine && typeof parsedLine === 'object' && !Array.isArray(parsedLine)) {
            items.push(parsedLine as Record<string, any>);
          }
        } catch {
          // ignore malformed line
        }
      }
      return items;
    }
  }
  if (payload && typeof payload === 'object') {
    return [payload as Record<string, any>];
  }
  return [];
}

/**
 * Parses a single Bright Data Instagram Reel (`gd_lyclm20il4r5helnj`) or Post (`gd_lk5ns7kz21pck8jpis`)
 * JSON item into normalized metadata + strict fallback views (`video_play_count -> views -> play_count -> video_view_count -> null`).
 */
export function parseBrightDataInstagramPostItem(
  item: unknown,
  targetShortcode?: string | null
): ParsedInstagramSinglePostMetadata | null {
  if (!item || typeof item !== 'object') return null;
  const media = item as Record<string, any>;

  const rawUrl = String(media.url || media.post_url || media.input?.url || '').trim();
  const extractedFromUrl = rawUrl ? extractInstagramShortcode(rawUrl) : null;
  const shortcode =
    String(media.shortcode || media.code || extractedFromUrl?.shortcode || targetShortcode || '').trim() ||
    null;

  // Bright Data sometimes returns item-level error objects `{ url, error, error_code }`
  if (
    typeof media.error === 'string' &&
    media.video_play_count === undefined &&
    media.views === undefined &&
    media.play_count === undefined &&
    media.likes === undefined &&
    media.like_count === undefined &&
    !media.video_url &&
    !media.thumbnail
  ) {
    return null;
  }

  const videoUrl = extractBestVideoUrl(media);
  const views = extractViewsFromMediaObject(media);

  const isVideo: boolean | null = isNonVideoOrSidecar(media)
    ? false
    : media.is_video === true ||
        media.media_type === 2 ||
        media.product_type === 'clips' ||
        extractedFromUrl?.kind === 'reel' ||
        Boolean(videoUrl) ||
        views !== null
      ? true
      : null;

  const likeCount =
    toNonNegativeIntegerOrNull(media.likes) ??
    toNonNegativeIntegerOrNull(media.like_count) ??
    toNonNegativeIntegerOrNull(media.likes_count) ??
    toNonNegativeIntegerOrNull(media.edge_media_preview_like?.count) ??
    toNonNegativeIntegerOrNull(media.edge_liked_by?.count);

  const commentCount =
    toNonNegativeIntegerOrNull(media.num_comments) ??
    toNonNegativeIntegerOrNull(media.comment_count) ??
    toNonNegativeIntegerOrNull(media.comments_count) ??
    toNonNegativeIntegerOrNull(media.edge_media_to_comment?.count) ??
    toNonNegativeIntegerOrNull(media.edge_media_to_parent_comment?.count);

  const caption = extractCaptionText(media).slice(0, 1200);
  const username = String(
    media.user_posted || media.username || media.owner_username || media.owner?.username || media.user?.username || ''
  )
    .trim()
    .replace(/^@+/, '');

  const rawDuration = Number(media.video_duration ?? media.duration ?? media.length ?? 0);
  const durationSec = Number.isFinite(rawDuration) && rawDuration > 0 ? Math.round(rawDuration) : null;

  const explicitTakenAt =
    parseTimestampToUnixSeconds(media.taken_at_timestamp) ??
    parseTimestampToUnixSeconds(media.taken_at) ??
    parseTimestampToUnixSeconds(media.date_posted) ??
    parseTimestampToUnixSeconds(media.taken_at_date) ??
    parseTimestampToUnixSeconds(media.datetime) ??
    parseTimestampToUnixSeconds(media.created_at);
  const rawCrawlTimestamp = parseTimestampToUnixSeconds(media.timestamp);
  const resolvedTs = resolveAccurateInstagramPostTimestamp(
    shortcode,
    explicitTakenAt ?? rawCrawlTimestamp ?? 0
  );
  const takenAt = resolvedTs.takenAt > 0 ? resolvedTs.takenAt : null;

  const canonicalKind = isVideo === false || extractedFromUrl?.kind === 'p' ? 'p' : 'reel';
  const rawPermalink = typeof media.permalink === 'string' && /^https?:\/\//i.test(media.permalink.trim())
    ? media.permalink.trim()
    : undefined;
  const canonicalUrl =
    rawPermalink ||
    extractedFromUrl?.canonicalUrl ||
    (shortcode ? `https://www.instagram.com/${canonicalKind}/${shortcode}/` : undefined);
  const resolvedThumb = extractBestThumbnailUrl(media);
  const resolvedTimestamp =
    typeof media.timestamp === 'string' && media.timestamp.trim()
      ? media.timestamp.trim()
      : takenAt
        ? new Date(takenAt * 1000).toISOString()
        : undefined;
  const mediaId =
    typeof media.id === 'string' && media.id.trim()
      ? media.id.trim()
      : typeof media.post_id === 'string' && media.post_id.trim()
        ? media.post_id.trim()
        : undefined;

  return {
    ...(mediaId ? { id: mediaId } : {}),
    shortcode,
    permalink: canonicalUrl,
    canonicalUrl,
    views,
    likeCount,
    commentCount,
    caption,
    title: deriveTitleFromCaption(caption, shortcode, isVideo),
    username,
    thumbnailUrl: resolvedThumb,
    thumbnail_url: resolvedThumb,
    videoUrl,
    media_url: videoUrl,
    durationSec,
    takenAt,
    timestamp: resolvedTimestamp,
    publishedLabel: resolvedTs.publishedLabel || formatTakenAtLabel(takenAt),
    isVideo,
  };
}

/**
 * Parses an official Meta / Instagram Graph API media object requested with
 * `fields=id,caption,permalink,shortcode,thumbnail_url,media_url,timestamp,media_type,like_count,comments_count`
 * while strictly preserving case-sensitive `shortcode` and `permalink` (never calling .toUpperCase()).
 */
export function parseInstagramGraphMediaItem(
  item: unknown
): ParsedInstagramSinglePostMetadata | null {
  if (!item || typeof item !== 'object') return null;
  const media = item as Record<string, any>;
  const rawPermalink =
    typeof media.permalink === 'string' && /^https?:\/\//i.test(media.permalink.trim())
      ? media.permalink.trim()
      : '';
  const extractedFromPermalink = rawPermalink ? extractInstagramShortcode(rawPermalink) : null;
  const shortcode =
    (typeof media.shortcode === 'string' && media.shortcode.trim()) ||
    extractedFromPermalink?.shortcode ||
    null;
  const mediaId = typeof media.id === 'string' && media.id.trim() ? media.id.trim() : undefined;
  if (!shortcode && !mediaId) return null;

  const mediaType = String(media.media_type || '').toUpperCase();
  const isVideo =
    mediaType === 'VIDEO' ||
    mediaType === 'REELS' ||
    extractedFromPermalink?.kind === 'reel' ||
    Boolean(media.thumbnail_url && media.media_url);

  const permalink =
    rawPermalink ||
    (shortcode ? `https://www.instagram.com/${isVideo ? 'reel' : 'p'}/${shortcode}/` : undefined);
  const caption = typeof media.caption === 'string' ? media.caption.trim().slice(0, 2200) : '';
  const thumbnailUrl =
    typeof media.thumbnail_url === 'string' && /^https?:\/\//i.test(media.thumbnail_url.trim())
      ? media.thumbnail_url.trim()
      : !isVideo && typeof media.media_url === 'string' && /^https?:\/\//i.test(media.media_url.trim())
        ? media.media_url.trim()
        : '';
  const mediaUrl =
    typeof media.media_url === 'string' && /^https?:\/\//i.test(media.media_url.trim())
      ? media.media_url.trim()
      : '';
  const timestamp =
    typeof media.timestamp === 'string' && media.timestamp.trim() ? media.timestamp.trim() : undefined;
  const parsedTakenAt = parseTimestampToUnixSeconds(timestamp);
  const resolvedTs = resolveAccurateInstagramPostTimestamp(shortcode, parsedTakenAt ?? 0);
  const takenAt = resolvedTs.takenAt > 0 ? resolvedTs.takenAt : null;

  return {
    ...(mediaId ? { id: mediaId } : {}),
    shortcode,
    permalink,
    canonicalUrl: permalink,
    views: extractViewsFromMediaObject(media),
    likeCount: toNonNegativeIntegerOrNull(media.like_count),
    commentCount: toNonNegativeIntegerOrNull(media.comments_count),
    caption,
    title: deriveTitleFromCaption(caption, shortcode, isVideo),
    username: typeof media.username === 'string' ? media.username.trim().replace(/^@+/, '') : '',
    thumbnailUrl,
    thumbnail_url: thumbnailUrl,
    videoUrl: isVideo ? mediaUrl : '',
    media_url: mediaUrl,
    durationSec: null,
    takenAt,
    timestamp,
    publishedLabel: resolvedTs.publishedLabel || formatTakenAtLabel(takenAt),
    isVideo,
  };
}

/**
 * Parses a Bright Data Instagram Profile (`gd_l1vikfch901nx3by4`) response item
 * into profile metrics and normalized recent posts.
 */
export function parseBrightDataInstagramProfileItem(
  item: unknown
): ParsedBrightDataProfileData | null {
  if (!item || typeof item !== 'object') return null;
  const obj = item as Record<string, any>;
  if (typeof obj.error === 'string' && !obj.account && !obj.username && !Array.isArray(obj.posts)) {
    return null;
  }

  const rawUsername = String(
    obj.account || obj.username || extractInstagramShortcode(obj.url)?.shortcode || ''
  )
    .trim()
    .replace(/^@+/, '');
  let username = rawUsername;
  if (!username && typeof obj.url === 'string') {
    const target = resolveBrightDataInstagramTarget(obj.url);
    if (target?.kind === 'profile' && target.username) {
      username = target.username;
    }
  }
  if (!username) return null;

  const fullName = String(obj.full_name || obj.profile_name || username).trim();
  const followersCount = toNonNegativeIntegerOrNull(obj.followers ?? obj.followers_count) ?? 0;
  const postsCount = toNonNegativeIntegerOrNull(obj.posts_count) ?? 0;
  const profilePicUrl = pickFirstHttpUrl([obj.profile_image_link, obj.profile_pic_url]);

  const rawPosts = Array.isArray(obj.posts) ? obj.posts.slice(0, 30) : [];
  const recentPosts: ParsedBrightDataProfilePost[] = [];
  for (const p of rawPosts) {
    const parsedPost = parseBrightDataInstagramPostItem(p);
    if (!parsedPost || !parsedPost.shortcode) continue;
    const isVid = Boolean(parsedPost.isVideo);
    const postUrl =
      parsedPost.canonicalUrl ||
      `https://www.instagram.com/${username}/${isVid ? 'reel' : 'p'}/${parsedPost.shortcode}/`;
    recentPosts.push({
      shortcode: parsedPost.shortcode,
      url: postUrl,
      isVideo: isVid,
      title: parsedPost.title || `${isVid ? 'Reel' : 'Post'} ${parsedPost.shortcode}`,
      caption: parsedPost.caption,
      views: parsedPost.views,
      likeCount: parsedPost.likeCount ?? 0,
      commentCount: parsedPost.commentCount ?? 0,
      durationLabel: formatDurationSeconds(parsedPost.durationSec) || (isVid ? '0:30' : ''),
      takenAt: parsedPost.takenAt ?? 0,
      publishedLabel: parsedPost.publishedLabel || '',
      thumbnailUrl: parsedPost.thumbnailUrl,
      videoUrl: parsedPost.videoUrl,
    });
  }

  return {
    username,
    fullName,
    profileUrl: `https://www.instagram.com/${username}/`,
    followersCount,
    postsCount: postsCount || recentPosts.length,
    profilePicUrl,
    recentPosts,
  };
}

/**
 * Parses a Bright Data or generic Instagram JSON payload into normalized metadata + strict fallback views.
 */
export function parseInstagramSinglePostPayload(
  payload: unknown,
  targetShortcode?: string | null
): ParsedInstagramSinglePostMetadata | null {
  if (typeof payload === 'string') {
    const items = parseBrightDataResponseItems(payload);
    if (items.length === 0) return null;
    return parseInstagramSinglePostPayload(items, targetShortcode);
  }

  if (Array.isArray(payload)) {
    const items = parseBrightDataResponseItems(payload);
    if (items.length === 0) return null;
    if (targetShortcode) {
      const exact = items.find((it) => {
        const parsed = parseBrightDataInstagramPostItem(it, targetShortcode);
        return parsed?.shortcode === targetShortcode;
      });
      if (exact) return parseBrightDataInstagramPostItem(exact, targetShortcode);
    }
    return parseBrightDataInstagramPostItem(items[0], targetShortcode);
  }

  if (!payload || typeof payload !== 'object') return null;
  const r = payload as Record<string, any>;
  const unwrapped =
    r.data?.xdt_shortcode_media ||
    r.xdt_shortcode_media ||
    r.data?.shortcode_media ||
    r.shortcode_media ||
    (Array.isArray(r.items) ? r.items[0] : null) ||
    r.media ||
    r;
  return parseBrightDataInstagramPostItem(unwrapped, targetShortcode);
}

/**
 * Convenience helper returning ONLY the integer view count (or `null`) via the strict fallback chain:
 *   `video_play_count` -> `views` -> `play_count` -> `video_view_count` -> `null`
 */
export function parseEnrichedInstagramViews(
  payload: unknown,
  targetShortcode?: string | null
): number | null {
  const parsed = parseInstagramSinglePostPayload(payload, targetShortcode);
  return parsed ? parsed.views : null;
}

/**
 * Returns true if the cached views timestamp (`views_updated_at` / `viewsFetchedAt`) or recent Bright Data
 * attempt is still within its 24-hour credit-protection cooldown and does NOT need re-scraping.
 */
export function isInstagramMetricCacheFresh(
  record: Pick<
    InstagramEnrichedVideoRecord,
    'views' | 'views_updated_at' | 'viewsFetchedAt' | 'lastBrightDataAttemptAt' | 'nextRefreshAt' | 'enrichmentStatus'
  >,
  nowMs: number = Date.now(),
  ttlMs: number = DEFAULT_IG_METRICS_CACHE_TTL_MS,
  options?: { allowRetryIfViewsNull?: boolean }
): boolean {
  if (record.enrichmentStatus === 'pending') return false;

  const hasValidViews =
    typeof record.views === 'number' && Number.isFinite(record.views) && record.views > 0;

  // Even on manual retries, enforce a 60s double-click guard after any Bright Data attempt
  if (options?.allowRetryIfViewsNull && !hasValidViews) {
    if (record.lastBrightDataAttemptAt) {
      const attemptMs = Date.parse(record.lastBrightDataAttemptAt);
      if (Number.isFinite(attemptMs) && nowMs - attemptMs < 60_000) {
        return true;
      }
    }
    return false;
  }

  // Enforce 24h credit-protection cooldown if Bright Data already scraped this record recently
  if (record.lastBrightDataAttemptAt) {
    const attemptMs = Date.parse(record.lastBrightDataAttemptAt);
    if (Number.isFinite(attemptMs) && nowMs - attemptMs < ttlMs) {
      return true;
    }
  }

  if (record.nextRefreshAt) {
    const nextMs = Date.parse(record.nextRefreshAt);
    if (Number.isFinite(nextMs)) {
      return nextMs > nowMs;
    }
  }
  const ts = record.views_updated_at || record.viewsFetchedAt;
  if (!ts) return false;
  const updatedMs = Date.parse(ts);
  if (!Number.isFinite(updatedMs)) return false;
  return nowMs - updatedMs < ttlMs;
}

export function computeNextRefreshIso(
  nowMs: number = Date.now(),
  ttlMs: number = DEFAULT_IG_METRICS_CACHE_TTL_MS
): string {
  return new Date(nowMs + Math.max(60_000, ttlMs)).toISOString();
}

/**
 * Applies a Step-2 Bright Data enrichment result to an existing stored record while strictly guaranteeing:
 * - NEVER overwrite an existing valid (`> 0`) view count with `0` or `null` if a later refresh fails!
 * - Always records `views_updated_at` (and `viewsFetchedAt` + `lastBrightDataAttemptAt`) for 24h credit protection.
 */
export function applyEnrichmentResultPreservingValidViews(
  existing: InstagramEnrichedVideoRecord,
  result: Partial<ParsedInstagramSinglePostMetadata> | null,
  nowMs: number = Date.now(),
  ttlMs: number = DEFAULT_IG_METRICS_CACHE_TTL_MS
): InstagramEnrichedVideoRecord {
  const nowIso = new Date(nowMs).toISOString();
  const incomingViews =
    typeof result?.views === 'number' && Number.isFinite(result.views) && result.views > 0
      ? Math.round(result.views)
      : null;

  const hasExistingValidViews =
    typeof existing.views === 'number' && Number.isFinite(existing.views) && existing.views > 0;

  const finalViews = incomingViews !== null ? incomingViews : hasExistingValidViews ? existing.views : null;
  const finalSource: EnrichedInstagramViewSource =
    incomingViews !== null
      ? 'brightdata_api'
      : hasExistingValidViews
        ? existing.viewSource || 'brightdata_api'
        : null;

  const finalViewsUpdatedAt =
    incomingViews !== null
      ? nowIso
      : hasExistingValidViews
        ? existing.views_updated_at || existing.viewsFetchedAt || nowIso
        : nowIso;

  const nextRefreshAt = computeNextRefreshIso(nowMs, ttlMs);

  const mergedDurationLabel =
    result?.durationSec && result.durationSec > 0
      ? formatDurationSeconds(result.durationSec)
      : existing.durationLabel;

  const cleanUsername = (result?.username || existing.username || '').trim().replace(/^@+/, '');
  const isVideo = typeof result?.isVideo === 'boolean' ? result.isVideo : existing.isVideo;

  const resolvedTime = resolveAccurateInstagramPostTimestamp(
    existing.shortcode,
    result?.takenAt && result.takenAt > 0 ? result.takenAt : existing.takenAt,
    result?.publishedLabel || existing.publishedLabel,
    nowMs
  );

  return {
    ...existing,
    username: cleanUsername,
    isVideo,
    kind: isVideo ? 'reel' : existing.kind,
    title:
      result?.title && result.title.length >= 6 && existing.title.startsWith('Reel ')
        ? result.title.slice(0, 140)
        : existing.title || result?.title || `Reel ${existing.shortcode}`,
    caption: result?.caption ? result.caption.slice(0, 1200) : existing.caption,
    likeCount:
      typeof result?.likeCount === 'number' && result.likeCount > existing.likeCount
        ? result.likeCount
        : existing.likeCount,
    commentCount:
      typeof result?.commentCount === 'number' && result.commentCount > existing.commentCount
        ? result.commentCount
        : existing.commentCount,
    durationLabel: mergedDurationLabel,
    takenAt: resolvedTime.takenAt,
    publishedLabel: resolvedTime.publishedLabel,
    thumbnailUrl: result?.thumbnailUrl || existing.thumbnailUrl,
    videoUrl: result?.videoUrl || existing.videoUrl,
    views: finalViews,
    viewSource: finalSource,
    views_updated_at: finalViewsUpdatedAt,
    viewsFetchedAt: finalViewsUpdatedAt,
    lastBrightDataAttemptAt: nowIso,
    nextRefreshAt,
    enrichmentStatus: finalViews !== null ? 'enriched' : 'unavailable',
    updatedAt: nowIso,
  };
}

/**
 * Merges incoming Step-1 shortcode metadata with an existing cached DB record
 * without ever wiping out already-enriched views or fresh cache timestamps.
 */
export function mergeIngestedVideoRecord(
  input: InstagramVideoIngestInput,
  existing: InstagramEnrichedVideoRecord | null,
  nowIso: string = new Date().toISOString()
): InstagramEnrichedVideoRecord | null {
  const extracted =
    extractInstagramShortcode(input.url, input.kind || (input.isVideo === false ? 'p' : 'reel')) ||
    extractInstagramShortcode(input.shortcode, input.kind || (input.isVideo === false ? 'p' : 'reel'));
  if (!extracted) return null;

  const isVideo =
    typeof input.isVideo === 'boolean'
      ? input.isVideo
      : existing
        ? existing.isVideo
        : extracted.kind === 'reel';

  const cleanUsername = (input.username || existing?.username || '')
    .trim()
    .replace(/^@+/, '');

  const canonicalUrl = existing?.url || extracted.canonicalUrl;

  const existingViewsUpdatedAt = existing
    ? existing.views_updated_at || existing.viewsFetchedAt || null
    : null;

  return {
    shortcode: extracted.shortcode,
    kind: isVideo ? 'reel' : extracted.kind,
    username: cleanUsername,
    url: canonicalUrl,
    mediaId: input.mediaId?.trim() || existing?.mediaId || null,
    isVideo,
    title: (input.title || existing?.title || `${isVideo ? 'Reel' : 'Post'} ${extracted.shortcode}`).slice(0, 140),
    caption: (input.caption ?? existing?.caption ?? '').slice(0, 1200),
    likeCount:
      typeof input.likeCount === 'number' && Number.isFinite(input.likeCount)
        ? Math.max(0, Math.round(input.likeCount))
        : existing?.likeCount || 0,
    commentCount:
      typeof input.commentCount === 'number' && Number.isFinite(input.commentCount)
        ? Math.max(0, Math.round(input.commentCount))
        : existing?.commentCount || 0,
    durationLabel: input.durationLabel || existing?.durationLabel || (isVideo ? '0:30' : ''),
    ...(() => {
      const candidateTakenAt =
        typeof input.takenAt === 'number' && input.takenAt > 0
          ? Math.round(input.takenAt)
          : existing?.takenAt || 0;
      const candidateLabel = input.publishedLabel || existing?.publishedLabel || '';
      return resolveAccurateInstagramPostTimestamp(extracted.shortcode, candidateTakenAt, candidateLabel);
    })(),
    thumbnailUrl: input.thumbnailUrl || existing?.thumbnailUrl || '',
    videoUrl: input.videoUrl || existing?.videoUrl || '',
    views: existing ? existing.views : null,
    viewSource: existing ? existing.viewSource : null,
    views_updated_at: existingViewsUpdatedAt,
    viewsFetchedAt: existingViewsUpdatedAt,
    lastBrightDataAttemptAt: existing?.lastBrightDataAttemptAt || null,
    nextRefreshAt: existing ? existing.nextRefreshAt : null,
    enrichmentStatus: existing
      ? existing.enrichmentStatus
      : isVideo
        ? 'pending'
        : 'unavailable',
    ingestedAt: existing?.ingestedAt || nowIso,
    updatedAt: nowIso,
  };
}
