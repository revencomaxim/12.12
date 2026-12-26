/**
 * Shared pure Channel Pulse helpers (Node 22 native ESM + Vite browser safe).
 *
 * Handles:
 * 1. Strict @handle / profile URL sanitization BEFORE credit reservation or upstream calls.
 * 2. Real Instagram play count extraction (`extractRealInstagramViewCount`) inspecting ALL
 *    known primary play count fields (`play_count`, `video_play_count`, `ig_play_count`,
 *    `fb_play_count`, `playCount`, `videoPlayCount`) across nested `media.*`, `node.*`,
 *    `shortcode_media`, `xdt_shortcode_media`, `clips_metadata`, and `statistics` objects,
 *    taking the highest positive integer and falling back to view counts ONLY when play
 *    counts are absent or 0.
 * 3. Merging `user/reels` + `user/posts` + `profile` by canonical shortcode (or pk/id)
 *    without dropping pinned/recent reels or overwriting real play counts with 0/smaller values.
 * 4. Safe engagement rate calculation with double-multiplication prevention and anomaly guards.
 */

import {
  getActiveUiLanguage,
  translateFromActiveLanguage,
} from '../i18n/activeUiLanguageStore.ts';
import { formatRelativeTime, getIntlLocale } from '../i18n/formatters.ts';

export const PUBLIC_IG_PLAYS_NOTE =
  'Public Instagram plays (excludes cross-posted Facebook views)';

export function getLocalizedPublicIgPlaysNote(): string {
  return translateFromActiveLanguage(
    'workspace:channelPulse.publicIgPlaysNote',
    undefined,
    PUBLIC_IG_PLAYS_NOTE
  );
}

const RESERVED_IG_PATHS = new Set([
  'p',
  'reel',
  'reels',
  'stories',
  'explore',
  'accounts',
  'direct',
  'tv',
  'tags',
  'audio',
  'about',
  'legal',
  'privacy',
  'terms',
  'developer',
  'directory',
  'emails',
  'web',
]);

const PRIMARY_PLAY_COUNT_KEYS = [
  'play_count',
  'video_play_count',
  'ig_play_count',
  'fb_play_count',
  'playCount',
  'videoPlayCount',
] as const;

const SECONDARY_VIEW_COUNT_KEYS = [
  'video_view_count',
  'view_count',
  'views',
  'videoViewCount',
  'viewCount',
] as const;

export type SanitizeHandleResult =
  | { ok: true; handle: string }
  | { ok: false; error: string };

/**
 * Strips URLs, leading `@`, whitespace, query strings, and fragments from an Instagram
 * handle input. Returns a clean lowercase username (without `@`) or a descriptive error.
 */
export function sanitizeInstagramHandleInput(raw: unknown): SanitizeHandleResult {
  if (typeof raw !== 'string') {
    return {
      ok: false,
      error: 'Enter a valid public Instagram handle or profile URL (e.g. @yourhandle).',
    };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: 'Enter a public Instagram handle or profile URL (e.g. @yourhandle).',
    };
  }

  let candidate = trimmed;

  // Accept full profile URLs (with or without protocol / www / trailing tabs like /reels/)
  if (/instagram\.com/i.test(trimmed)) {
    const urlMatch = trimmed.match(
      /(?:https?:\/\/)?(?:www\.|m\.)?instagram\.com\/([A-Za-z0-9._]{1,35})(?:[/?#]|$)/i
    );
    if (!urlMatch?.[1]) {
      return {
        ok: false,
        error: 'Could not extract an Instagram username from that URL.',
      };
    }
    candidate = urlMatch[1];
  } else if (/^https?:\/\//i.test(trimmed) || trimmed.includes('/')) {
    return {
      ok: false,
      error: 'Enter a valid Instagram @handle or instagram.com profile URL.',
    };
  }

  const cleaned = candidate
    .replace(/^@+/, '')
    .replace(/[/?#].*$/, '')
    .replace(/\s+/g, '')
    .trim();

  if (!cleaned) {
    return {
      ok: false,
      error: 'Enter a valid public Instagram handle or profile URL (e.g. @yourhandle).',
    };
  }
  if (cleaned.length > 30 || !/^[A-Za-z0-9._]+$/.test(cleaned)) {
    return {
      ok: false,
      error: 'Instagram handles can only contain letters, numbers, dots, and underscores (max 30 chars).',
    };
  }
  if (cleaned.startsWith('.') || cleaned.endsWith('.') || cleaned.includes('..')) {
    return {
      ok: false,
      error: 'Enter a valid Instagram username without leading, trailing, or consecutive dots.',
    };
  }
  if (RESERVED_IG_PATHS.has(cleaned.toLowerCase())) {
    return {
      ok: false,
      error: 'Paste a public profile URL (instagram.com/username/), not a single post or system link.',
    };
  }

  return { ok: true, handle: cleaned.toLowerCase() };
}

/**
 * Parses a positive finite integer count from a number or numeric string.
 * Rejects 0, negatives, NaN, Infinity, and malformed strings.
 */
export function parsePositiveIntCount(raw: unknown): number | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    return Math.round(raw);
  }
  if (typeof raw === 'string') {
    const cleaned = raw.trim().replace(/,/g, '').replace(/_/g, '');
    if (!cleaned || !/^\d+(?:\.\d+)?$/.test(cleaned)) return null;
    const n = Number(cleaned);
    if (!Number.isFinite(n) || n <= 0) return null;
    return Math.round(n);
  }
  return null;
}

function parseNonNegativeIntCount(raw: unknown): number {
  const pos = parsePositiveIntCount(raw);
  return pos ?? 0;
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function collectCandidateMediaObjects(rawMedia: Record<string, unknown>): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const seen = new Set<Record<string, unknown>>();
  const push = (obj: unknown) => {
    if (!isPlainRecord(obj) || seen.has(obj)) return;
    seen.add(obj);
    out.push(obj);
  };

  push(rawMedia);
  const topContainers = [
    rawMedia.media,
    rawMedia.node,
    rawMedia.shortcode_media,
    rawMedia.xdt_shortcode_media,
    rawMedia.post,
    rawMedia.item,
  ];
  for (const container of topContainers) {
    if (!isPlainRecord(container)) continue;
    push(container);
    push(container.clips_metadata);
    push(container.statistics);
    push(container.stats);
    push(container.media_metrics);
    push(container.insights);
  }
  push(rawMedia.clips_metadata);
  push(rawMedia.statistics);
  push(rawMedia.stats);
  push(rawMedia.media_metrics);
  push(rawMedia.insights);

  return out;
}

function maxFieldValue(
  objects: readonly Record<string, unknown>[],
  keys: readonly string[]
): number | null {
  let best = 0;
  for (const obj of objects) {
    for (const key of keys) {
      const parsed = parsePositiveIntCount(obj[key]);
      if (parsed !== null && parsed > best) {
        best = parsed;
      }
    }
  }
  return best > 0 ? best : null;
}

function isExplicitNonVideoMedia(obj: Record<string, unknown>): boolean {
  const typename = String(obj.__typename || obj.post_type || '');
  if (
    typename === 'XDTGraphSidecar' ||
    typename === 'GraphSidecar' ||
    typename === 'GraphImage'
  ) {
    return true;
  }
  const contentType = String(obj.content_type || obj.type || '').toLowerCase();
  if (
    contentType === 'image' ||
    contentType === 'photo' ||
    contentType === 'carousel' ||
    contentType === 'sidecar'
  ) {
    return true;
  }
  if (obj.media_type === 1 || obj.media_type === 8) return true;
  if (obj.is_video === false) return true;
  return false;
}

/**
 * Extracts the real Instagram play/view count across ALL known top-level and nested fields.
 *
 * Priority:
 * 1. Primary play counts (`play_count`, `video_play_count`, `ig_play_count`, `fb_play_count`,
 *    `playCount`, `videoPlayCount`) — takes `Math.max` across all valid positive integers so
 *    a smaller `video_view_count` or `0` NEVER overwrites real `play_count`.
 * 2. Secondary view counts (`video_view_count`, `view_count`, `views`, `videoViewCount`,
 *    `viewCount`) — ONLY when all primary play counts are absent or 0.
 *
 * Note: Returns `null` when no positive count exists (or for pure static photos/carousels
 * with no play counts).
 */
export function extractRealInstagramViewCount(rawMedia: unknown): number | null {
  if (!isPlainRecord(rawMedia)) return null;
  const candidates = collectCandidateMediaObjects(rawMedia);

  // Always check primary play counts first (even if nested flags are quirky on reels)
  const primaryMax = maxFieldValue(candidates, PRIMARY_PLAY_COUNT_KEYS);
  if (primaryMax !== null) return primaryMax;

  // If explicitly a non-video image/carousel without play counts, return null
  const primaryObj =
    (isPlainRecord(rawMedia.media) && rawMedia.media) ||
    (isPlainRecord(rawMedia.node) && rawMedia.node) ||
    (isPlainRecord(rawMedia.shortcode_media) && rawMedia.shortcode_media) ||
    rawMedia;
  if (isExplicitNonVideoMedia(primaryObj)) {
    return null;
  }

  return maxFieldValue(candidates, SECONDARY_VIEW_COUNT_KEYS);
}

/**
 * Computes average positive views across a list of numbers (excludes null/0).
 */
export function computeAverageViews(viewsList: ReadonlyArray<number | null | undefined>): number | null {
  const valid = viewsList.filter(
    (v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0
  );
  if (valid.length === 0) return null;
  const sum = valid.reduce((acc, v) => acc + v, 0);
  return Math.round(sum / valid.length);
}

/**
 * Computes median positive views across a list of numbers (excludes null/0).
 * Defaults to `minCount = 3` to match existing Channel Pulse baseline semantics.
 */
export function computeMedianViews(
  viewsList: ReadonlyArray<number | null | undefined>,
  minCount = 3
): number | null {
  const valid = viewsList
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);
  if (valid.length < minCount) return null;
  const mid = Math.floor(valid.length / 2);
  return valid.length % 2 === 1
    ? Math.round(valid[mid])
    : Math.round((valid[mid - 1] + valid[mid]) / 2);
}

export function isAnomalousEngagementRatio(
  likes: number,
  comments: number,
  views: number | null | undefined
): boolean {
  if (typeof views !== 'number' || !Number.isFinite(views) || views <= 0) return false;
  const safeLikes = Math.max(0, Number.isFinite(likes) ? likes : 0);
  const safeComments = Math.max(0, Number.isFinite(comments) ? comments : 0);
  if (safeLikes > views) return true;
  const ratio = (safeLikes + safeComments) / views;
  return ratio > 1.0;
}

export interface SafeEngagementResult {
  rate: number | null;
  basis: 'views' | 'followers' | 'none';
  anomalous: boolean;
}

/**
 * Safe single-post engagement rate calculation:
 * - Never double-multiplies by 100.
 * - Uses merged real `views` (`play_count`) for video posts when `views > 0`.
 * - Falls back to `followersCount` for static/carousel posts with no video views.
 * - Flags anomalous ratios (`likes > views` or `> 100%`) cleanly by returning `rate: null, anomalous: true`.
 */
export function computeSafeEngagementRate(input: {
  likes: number;
  comments: number;
  views: number | null | undefined;
  followersCount: number;
  itemCount?: number;
  isVideo?: boolean;
}): SafeEngagementResult {
  const likes = Math.max(0, Number.isFinite(input.likes) ? input.likes : 0);
  const comments = Math.max(0, Number.isFinite(input.comments) ? input.comments : 0);
  const followers = Math.max(0, Number.isFinite(input.followersCount) ? input.followersCount : 0);
  const interactions = likes + comments;
  const views =
    typeof input.views === 'number' && Number.isFinite(input.views) && input.views > 0
      ? input.views
      : null;

  if (input.isVideo !== false && views !== null) {
    if (isAnomalousEngagementRatio(likes, comments, views)) {
      return { rate: null, basis: 'views', anomalous: true };
    }
    const pct = (interactions / views) * 100;
    return {
      rate: Number(pct.toFixed(2)),
      basis: 'views',
      anomalous: false,
    };
  }

  if (followers > 0) {
    const denom = followers * Math.max(1, Math.round(input.itemCount ?? 1));
    const pct = (interactions / denom) * 100;
    if (!Number.isFinite(pct) || pct > 100) {
      return { rate: null, basis: 'followers', anomalous: true };
    }
    return {
      rate: Number(pct.toFixed(2)),
      basis: 'followers',
      anomalous: false,
    };
  }

  return { rate: null, basis: 'none', anomalous: false };
}

/**
 * Computes aggregate Channel Pulse engagement rate across a list of posts.
 * Prefers view-based denominator across non-anomalous positive-view posts.
 * Falls back to follower-based denominator when no valid view counts are available.
 * Returns `rate: null, anomalous: true` if ratio exceeds 100% or all view-backed posts have `likes > views`.
 */
export function computeSafeAggregateEngagementRate(
  posts: ReadonlyArray<{
    likeCount?: number;
    commentCount?: number;
    viewCount?: number | null;
    isVideo?: boolean;
  }>,
  followersCount: number
): SafeEngagementResult {
  const list = Array.isArray(posts) ? posts : [];
  if (list.length === 0) {
    return { rate: null, basis: 'none', anomalous: false };
  }

  const withViews = list.filter(
    (p): p is typeof p & { viewCount: number } =>
      typeof p.viewCount === 'number' && Number.isFinite(p.viewCount) && p.viewCount > 0
  );

  if (withViews.length > 0) {
    const validViewPosts = withViews.filter(
      (p) => !isAnomalousEngagementRatio(p.likeCount || 0, p.commentCount || 0, p.viewCount)
    );
    if (validViewPosts.length === 0) {
      return { rate: null, basis: 'views', anomalous: true };
    }
    const sumViews = validViewPosts.reduce((s, p) => s + p.viewCount, 0);
    const sumInteractions = validViewPosts.reduce(
      (s, p) => s + Math.max(0, p.likeCount || 0) + Math.max(0, p.commentCount || 0),
      0
    );
    if (sumViews <= 0) {
      return { rate: null, basis: 'views', anomalous: true };
    }
    const pct = (sumInteractions / sumViews) * 100;
    if (!Number.isFinite(pct) || pct > 100) {
      return { rate: null, basis: 'views', anomalous: true };
    }
    return {
      rate: Number(pct.toFixed(2)),
      basis: 'views',
      anomalous: false,
    };
  }

  const followers = Math.max(0, Number.isFinite(followersCount) ? followersCount : 0);
  if (followers > 0) {
    const totalInteractions = list.reduce(
      (s, p) => s + Math.max(0, p.likeCount || 0) + Math.max(0, p.commentCount || 0),
      0
    );
    const denom = followers * list.length;
    const pct = (totalInteractions / denom) * 100;
    if (!Number.isFinite(pct) || pct > 100) {
      return { rate: null, basis: 'followers', anomalous: true };
    }
    return {
      rate: Number(pct.toFixed(2)),
      basis: 'followers',
      anomalous: false,
    };
  }

  return { rate: null, basis: 'none', anomalous: false };
}

export interface MergedChannelPulsePost {
  shortcode: string;
  numericId?: string;
  url: string;
  isVideo: boolean;
  title: string;
  caption: string;
  viewCount: number | null;
  viewSource: 'scrapecreators_api' | 'brightdata_api' | 'unavailable';
  likeCount: number;
  commentCount: number;
  durationLabel: string;
  takenAt: number;
  publishedLabel: string;
  rawThumbnailUrl: string;
  rawVideoUrl: string;
  sourceHits: Array<'profile' | 'reels' | 'posts'>;
}

function unwrapMediaNode(raw: unknown): Record<string, unknown> | null {
  if (!isPlainRecord(raw)) return null;
  if (isPlainRecord(raw.node)) return raw.node;
  if (isPlainRecord(raw.media)) return raw.media;
  if (isPlainRecord(raw.shortcode_media)) return raw.shortcode_media;
  if (isPlainRecord(raw.xdt_shortcode_media)) return raw.xdt_shortcode_media;
  return raw;
}

function extractShortcodeAndId(raw: unknown): { shortcode: string; numericId: string; permalink: string } {
  const obj = isPlainRecord(raw) ? raw : {};
  const node = unwrapMediaNode(raw) || obj;

  const permalink = String(
    node.permalink ||
      obj.permalink ||
      node.url ||
      obj.url ||
      node.link ||
      obj.link ||
      ''
  ).trim();

  const rawCodeCandidates = [
    node.shortcode,
    node.code,
    obj.shortcode,
    obj.code,
  ];
  let shortcode = '';
  for (const cand of rawCodeCandidates) {
    const s = typeof cand === 'string' ? cand.trim() : '';
    if (s && !s.startsWith('POLARIS_') && /^[A-Za-z0-9_-]{5,32}$/.test(s) && !/^\d{15,24}$/.test(s)) {
      shortcode = s;
      break;
    }
  }
  if (!shortcode && permalink) {
    const m = permalink.match(/instagram\.com\/(?:[^/]+\/)?(?:reel|reels|p|tv)\/([A-Za-z0-9_-]{5,32})/i);
    if (m?.[1] && !m[1].startsWith('POLARIS_')) {
      shortcode = m[1];
    }
  }

  const rawId = String(node.pk || node.id || obj.pk || obj.id || '')
    .split('_')[0]
    .trim();
  const numericId = /^\d{6,24}$/.test(rawId) ? rawId : '';

  return { shortcode, numericId, permalink };
}

function extractCaptionFromRaw(raw: unknown): string {
  const obj = isPlainRecord(raw) ? raw : {};
  const node = unwrapMediaNode(raw) || obj;
  const check = (val: unknown): string => {
    if (typeof val === 'string') return val.trim();
    if (isPlainRecord(val) && typeof val.text === 'string') return val.text.trim();
    return '';
  };
  const edgeText = (target: Record<string, unknown>): string => {
    const edges = (target.edge_media_to_caption as { edges?: Array<{ node?: { text?: string } }> } | undefined)?.edges;
    if (Array.isArray(edges) && typeof edges[0]?.node?.text === 'string') {
      return edges[0].node.text.trim();
    }
    return '';
  };
  return (
    check(node.caption) ||
    edgeText(node) ||
    check(obj.caption) ||
    edgeText(obj) ||
    check(node.description) ||
    check(obj.description) ||
    ''
  ).replace(/\s+/g, ' ').trim();
}

function extractThumbFromRaw(raw: unknown): string {
  const obj = isPlainRecord(raw) ? raw : {};
  const node = unwrapMediaNode(raw) || obj;
  const imageVersions = node.image_versions2 as { candidates?: Array<{ url?: string }> } | undefined;
  const objImageVersions = obj.image_versions2 as { candidates?: Array<{ url?: string }> } | undefined;
  const candidates = [
    node.display_url,
    node.thumbnail_url,
    node.thumbnail_src,
    node.cover_frame_url,
    imageVersions?.candidates?.[0]?.url,
    obj.display_url,
    obj.thumbnail_url,
    obj.thumbnail_src,
    objImageVersions?.candidates?.[0]?.url,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim().startsWith('http')) {
      return c.trim();
    }
  }
  return '';
}

function extractVideoUrlFromRaw(raw: unknown): string {
  const obj = isPlainRecord(raw) ? raw : {};
  const node = unwrapMediaNode(raw) || obj;
  const vv = Array.isArray(node.video_versions) ? node.video_versions : [];
  const objVv = Array.isArray(obj.video_versions) ? obj.video_versions : [];
  const candidates = [
    node.video_url,
    vv[0]?.url,
    obj.video_url,
    objVv[0]?.url,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim().startsWith('http')) {
      return c.trim();
    }
  }
  return '';
}

function extractTakenAtSecFromRaw(raw: unknown): number {
  const obj = isPlainRecord(raw) ? raw : {};
  const node = unwrapMediaNode(raw) || obj;
  const numericCandidates = [
    node.taken_at_timestamp,
    node.taken_at,
    obj.taken_at_timestamp,
    obj.taken_at,
    node.device_timestamp,
  ];
  for (const c of numericCandidates) {
    const n = Number(c);
    if (Number.isFinite(n) && n > 1_000_000_000) {
      return n > 10_000_000_000 ? Math.floor(n / 1000) : Math.floor(n);
    }
  }
  const isoCandidates = [node.timestamp, obj.timestamp, node.taken_at_iso];
  for (const c of isoCandidates) {
    if (typeof c === 'string' && c.trim()) {
      const ms = Date.parse(c.trim());
      if (Number.isFinite(ms) && ms > 1_000_000_000_000) {
        return Math.floor(ms / 1000);
      }
    }
  }
  return 0;
}

function formatDurationClock(secRaw: unknown): string {
  const sec = Number(secRaw);
  if (!Number.isFinite(sec) || sec <= 0) return '0:30';
  const total = Math.max(1, Math.round(sec));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatRelativePublishedLabel(takenAtSec: number, uiLanguage?: string): string {
  if (!takenAtSec || takenAtSec <= 0) return '';
  const lang = uiLanguage || getActiveUiLanguage();
  const diffSec = Math.max(0, Math.floor(Date.now() / 1000) - takenAtSec);
  const days = Math.round(diffSec / 86400);
  if (lang !== 'en') {
    if (days < 30) {
      return formatRelativeTime(takenAtSec * 1000, lang);
    }
    return new Date(takenAtSec * 1000).toLocaleDateString(getIntlLocale(lang), {
      month: 'short',
      day: 'numeric',
    });
  }
  if (diffSec < 3600) return `${Math.max(1, Math.round(diffSec / 60))}m ago`;
  if (diffSec < 86400) return `${Math.round(diffSec / 3600)}h ago`;
  if (days < 30) return `${days}d ago`;
  return new Date(takenAtSec * 1000).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

function extractLikesFromRaw(raw: unknown): number {
  const obj = isPlainRecord(raw) ? raw : {};
  const node = unwrapMediaNode(raw) || obj;
  const edgeLiked = (target: Record<string, unknown>) =>
    (target.edge_liked_by as { count?: unknown } | undefined)?.count ??
    (target.edge_media_preview_like as { count?: unknown } | undefined)?.count;
  const candidates = [
    node.like_count,
    node.likeCount,
    node.likes,
    edgeLiked(node),
    obj.like_count,
    obj.likeCount,
    obj.likes,
    edgeLiked(obj),
  ];
  let best = 0;
  for (const c of candidates) {
    const n = parseNonNegativeIntCount(c);
    if (n > best) best = n;
  }
  return best;
}

function extractCommentsFromRaw(raw: unknown): number {
  const obj = isPlainRecord(raw) ? raw : {};
  const node = unwrapMediaNode(raw) || obj;
  const edgeComm = (target: Record<string, unknown>) =>
    (target.edge_media_to_comment as { count?: unknown } | undefined)?.count ??
    (target.edge_media_to_parent_comment as { count?: unknown } | undefined)?.count;
  const candidates = [
    node.comment_count,
    node.commentCount,
    node.comments_count,
    node.comments,
    edgeComm(node),
    obj.comment_count,
    obj.commentCount,
    obj.comments_count,
    obj.comments,
    edgeComm(obj),
  ];
  let best = 0;
  for (const c of candidates) {
    const n = parseNonNegativeIntCount(c);
    if (n > best) best = n;
  }
  return best;
}

function extractIsVideoFromRaw(raw: unknown, source: 'profile' | 'reels' | 'posts'): boolean {
  if (source === 'reels') return true;
  const obj = isPlainRecord(raw) ? raw : {};
  const node = unwrapMediaNode(raw) || obj;
  if (node.is_video === true || obj.is_video === true) return true;
  if (node.media_type === 2 || obj.media_type === 2) return true;
  if (node.product_type === 'clips' || obj.product_type === 'clips') return true;
  const typename = String(node.__typename || obj.typename || obj.__typename || '');
  if (typename === 'GraphVideo' || typename === 'XDTGraphVideo') return true;
  if (node.is_video === false || obj.is_video === false) return false;
  if (node.media_type === 1 || node.media_type === 8) return false;
  return Boolean(extractVideoUrlFromRaw(raw) || extractRealInstagramViewCount(raw) !== null);
}

function deriveShortTitle(caption: string, shortcode: string, isVideo: boolean): string {
  const cleaned = caption
    .replace(/#[A-Za-z0-9_]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 96);
  if (cleaned.length >= 6) return cleaned;
  return `${isVideo ? 'Reel' : 'Post'} ${shortcode}`;
}

/**
 * Merges `profile`, `user/reels`, and `user/posts` items into a deduplicated, newest-first list
 * keyed by canonical shortcode (or numeric `pk`/`id` fallback).
 *
 * - Keeps the richest caption / thumbnail / timestamp from `posts`/`profile`.
 * - Keeps the HIGHEST valid `play_count` (`extractRealInstagramViewCount`) across ALL sources
 *   so `user/reels` real play counts are NEVER overwritten by `0` or smaller `video_view_count`.
 * - Never drops pinned or recent reels returned by `user/reels` just because `profile` caps at 12.
 */
export function mergeChannelPulseMediaSources(params: {
  username: string;
  profileItems?: ReadonlyArray<unknown>;
  reelsItems?: ReadonlyArray<unknown>;
  postsItems?: ReadonlyArray<unknown>;
  maxItems?: number;
}): MergedChannelPulsePost[] {
  const cleanUser = params.username.replace(/^@+/, '').trim() || 'creator';
  const maxItems = Math.max(1, Math.min(60, params.maxItems ?? 30));

  const byKey = new Map<string, MergedChannelPulsePost>();
  const keyByNumericId = new Map<string, string>();

  const ingest = (items: ReadonlyArray<unknown> | undefined, source: 'profile' | 'reels' | 'posts') => {
    if (!Array.isArray(items)) return;
    for (const raw of items) {
      const { shortcode, numericId, permalink } = extractShortcodeAndId(raw);
      if (!shortcode && !numericId) continue;

      const lowerCode = shortcode ? shortcode.toLowerCase() : '';
      const mappedFromId = numericId ? keyByNumericId.get(numericId) : undefined;
      const key =
        (lowerCode && byKey.has(lowerCode) ? lowerCode : undefined) ||
        mappedFromId ||
        lowerCode ||
        `id:${numericId}`;

      const viewCount = extractRealInstagramViewCount(raw);
      const isVideo = extractIsVideoFromRaw(raw, source);
      const caption = extractCaptionFromRaw(raw);
      const rawThumb = extractThumbFromRaw(raw);
      const rawVideo = extractVideoUrlFromRaw(raw);
      const takenAt = extractTakenAtSecFromRaw(raw);
      const likeCount = extractLikesFromRaw(raw);
      const commentCount = extractCommentsFromRaw(raw);
      const obj = isPlainRecord(raw) ? raw : {};
      const node = unwrapMediaNode(raw) || obj;
      const durationSec = node.video_duration ?? obj.video_duration ?? node.duration ?? obj.duration;
      const hasExplicitDuration = Number.isFinite(Number(durationSec)) && Number(durationSec) > 0;
      const durationLabel = hasExplicitDuration ? formatDurationClock(durationSec) : '0:30';
      const canonicalCode = shortcode || numericId;
      const resolvedUrl = permalink.startsWith('http')
        ? permalink
        : `https://www.instagram.com/${cleanUser}/${isVideo ? 'reel' : 'p'}/${canonicalCode}/`;

      const existing = byKey.get(key);
      if (!existing) {
        const entry: MergedChannelPulsePost = {
          shortcode: canonicalCode,
          ...(numericId ? { numericId } : {}),
          url: resolvedUrl,
          isVideo,
          title: deriveShortTitle(caption, canonicalCode, isVideo),
          caption: caption.slice(0, 1200),
          viewCount,
          viewSource: viewCount !== null ? 'scrapecreators_api' : 'unavailable',
          likeCount,
          commentCount,
          durationLabel,
          takenAt,
          publishedLabel: formatRelativePublishedLabel(takenAt),
          rawThumbnailUrl: rawThumb,
          rawVideoUrl: rawVideo,
          sourceHits: [source],
        };
        byKey.set(key, entry);
        if (numericId) keyByNumericId.set(numericId, key);
      } else {
        // Upgrade ID-only placeholder key to canonical shortcode if discovered
        if (shortcode && /^\d{6,24}$/.test(existing.shortcode)) {
          existing.shortcode = shortcode;
          existing.url = resolvedUrl;
        }
        if (numericId && !existing.numericId) {
          existing.numericId = numericId;
          keyByNumericId.set(numericId, key);
        }
        if (isVideo) existing.isVideo = true;
        // Keep HIGHEST real play/view count across all sources — never overwrite positive with 0/null/lower
        if (viewCount !== null && (existing.viewCount === null || viewCount > existing.viewCount)) {
          existing.viewCount = viewCount;
          existing.viewSource = 'scrapecreators_api';
        }
        // Keep richer caption (prefer posts/profile longer text)
        if (caption && caption.length > existing.caption.length) {
          existing.caption = caption.slice(0, 1200);
          existing.title = deriveShortTitle(existing.caption, existing.shortcode, existing.isVideo);
        }
        if (!existing.rawThumbnailUrl && rawThumb) {
          existing.rawThumbnailUrl = rawThumb;
        }
        if (!existing.rawVideoUrl && rawVideo) {
          existing.rawVideoUrl = rawVideo;
        }
        if (takenAt > 0 && (existing.takenAt <= 0 || takenAt < existing.takenAt)) {
          existing.takenAt = takenAt;
          existing.publishedLabel = formatRelativePublishedLabel(takenAt);
        }
        if (hasExplicitDuration && existing.durationLabel === '0:30') {
          existing.durationLabel = durationLabel;
        }
        if (likeCount > existing.likeCount) existing.likeCount = likeCount;
        if (commentCount > existing.commentCount) existing.commentCount = commentCount;
        if (!existing.sourceHits.includes(source)) {
          existing.sourceHits.push(source);
        }
      }
    }
  };

  // Ingest all three sources; reels & posts order does not drop items because merge keeps highest views & richest metadata
  ingest(params.reelsItems, 'reels');
  ingest(params.postsItems, 'posts');
  ingest(params.profileItems, 'profile');

  const merged = Array.from(byKey.values());
  merged.sort(
    (a, b) => (b.takenAt || 0) - (a.takenAt || 0) || a.shortcode.localeCompare(b.shortcode)
  );
  return merged.slice(0, maxItems);
}

/**
 * Formats user-facing error copy distinguishing private/not-found profiles,
 * exhausted ScrapeCreators keys, and genuine upstream timeouts.
 */
export function formatChannelPulseErrorMessage(
  code?: string | null,
  fallbackMessage?: string | null,
  options?: { refunded?: boolean; hasPreviousSnapshot?: boolean }
): string {
  const refundSuffix = options?.refunded ? ' No credits were charged.' : '';
  const keptSuffix = options?.hasPreviousSnapshot
    ? ' Showing your previous synced stats.'
    : '';
  switch (code) {
    case 'PROFILE_PRIVATE_OR_NOT_FOUND':
      return `This Instagram profile appears private or could not be found. Check the @handle and ensure it is public.${refundSuffix}${keptSuffix}`;
    case 'ALL_IG_PROVIDERS_EXHAUSTED':
    case 'SC_KEYS_EXHAUSTED':
      return `Public Instagram data quota is temporarily exhausted. Please try again later or import exact views manually.${refundSuffix}${keptSuffix}`;
    case 'CHANNEL_SYNC_TIMEOUT':
      return `Instagram took too long to respond. Retry in a moment — your saved stats are safe.${refundSuffix}${keptSuffix}`;
    case 'INVALID_HANDLE':
      return fallbackMessage || 'Enter a valid public Instagram handle or profile URL (e.g. @yourhandle).';
    default: {
      const base = fallbackMessage?.trim() || 'Could not sync Instagram channel.';
      if (options?.refunded && !/no credits were charged/i.test(base)) {
        return `${base}${refundSuffix}`;
      }
      return base;
    }
  }
}
