import { translateFromActiveLanguage } from '../i18n/activeUiLanguageStore.ts';
import type {
  InstagramBoardSuggestion,
  InstagramPulseAnalysis,
  InstagramPulsePost,
  InstagramPulseReminder,
} from './instagramPulseUtils.ts';
import type { GlobalReelItem } from '../types/reelsFeed.ts';
import {
  computeAverageViews,
  computeSafeAggregateEngagementRate,
  computeSafeEngagementRate,
} from './channelPulseViewMath.ts';
import { getProxiedImageUrl } from './mediaProxy.ts';
import { getActiveUiLanguage } from '../i18n/activeUiLanguageStore.ts';
import { getIntlLocale } from '../i18n/formatters.ts';

export type PulseReelSortOption = 'latest' | 'views' | 'outlier' | 'likes';

export interface PulseSignalCard {
  headline: string;
  detail: string;
  badge: string;
  accent?: 'amber' | 'emerald' | 'zinc' | 'rose';
}

export interface PulseDurationSignal extends PulseSignalCard {
  winningBucket: string | null;
  weakestBucket: string | null;
}

export interface PulseDiscussionSignal extends PulseSignalCard {
  reelShortcode: string | null;
}

export interface PulseMomentumSignal extends PulseSignalCard {
  trend: 'up' | 'steady' | 'down' | 'neutral';
  postsPerWeek: number | null;
}

export interface ComputedPulseAnalytics {
  reels: InstagramPulsePost[];
  totalReels: number;
  verifiedReelsCount: number;
  totalViews: number | null;
  avgViews?: number | null;
  medianViews: number | null;
  totalLikes: number;
  totalComments: number;
  engagementRate: number;
  engagementRateDisplay?: string;
  engagementRateBasis?: 'views' | 'followers' | 'none';
  engagementAnomalous?: boolean;
  outlierRatioByShortcode: Record<string, number | null>;
  winnerReel: InstagramPulsePost | null;
  winnerOutlierRatio: number | null;
  signals: {
    durationSweetSpot: PulseDurationSignal;
    captionClarity: PulseSignalCard;
    discussionDriver: PulseDiscussionSignal;
    momentumCadence: PulseMomentumSignal;
  };
}

export type PulseNextMoveItem =
  | {
      kind: 'board';
      id: string;
      categoryLabel: 'Board Concept';
      title: string;
      rationale: string;
      meta: string;
      done: boolean;
      suggestion: InstagramBoardSuggestion;
    }
  | {
      kind: 'schedule';
      id: string;
      categoryLabel: 'Shoot Schedule';
      title: string;
      rationale: string;
      meta: string;
      done: boolean;
      reminder: InstagramPulseReminder;
    };

const SHORTCODE_URL_REGEX = /\/(?:reels?|p)\/([A-Za-z0-9_-]{4,40})/i;
const GENERIC_REEL_TITLE_REGEX =
  /^(?:reel|instagram\s+reel|video|post|untitled)\s*[#a-z0-9_.-]{0,16}$/i;
const EPHEMERAL_CDN_REGEX = /(?:cdninstagram\.com|fbcdn\.net|scontent)/i;

function fmtCompact(val: number): string {
  if (!Number.isFinite(val)) return '0';
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(1)}K`;
  return String(Math.round(val));
}

export function extractCanonicalShortcode(
  post: Pick<InstagramPulsePost, 'shortcode' | 'url' | 'permalink'>
): string {
  for (const candidate of [post.permalink, post.url]) {
    if (typeof candidate === 'string' && candidate.trim()) {
      const m = candidate.match(SHORTCODE_URL_REGEX);
      if (m?.[1]) return m[1].trim();
    }
  }
  return String(post.shortcode || '').trim();
}

export function parseDurationSeconds(durationLabel?: string | null): number | null {
  if (!durationLabel || typeof durationLabel !== 'string') return null;
  const trimmed = durationLabel.trim().toLowerCase();
  if (!trimmed) return null;

  const mmss = trimmed.match(/^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/);
  if (mmss) {
    if (mmss[3] !== undefined) {
      const h = Number(mmss[1]);
      const m = Number(mmss[2]);
      const s = Number(mmss[3]);
      const total = h * 3600 + m * 60 + s;
      return total > 0 ? total : null;
    }
    const m = Number(mmss[1]);
    const s = Number(mmss[2]);
    const total = m * 60 + s;
    return total > 0 ? total : null;
  }

  const secsMatch = trimmed.match(/^(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds?)?$/);
  if (secsMatch) {
    const val = Math.round(Number(secsMatch[1]));
    return Number.isFinite(val) && val > 0 ? val : null;
  }
  return null;
}

function getPostCalendarDateKey(post: InstagramPulsePost): string {
  if (typeof post.timestamp === 'string' && /^\d{4}-\d{2}-\d{2}/.test(post.timestamp)) {
    return post.timestamp.slice(0, 10);
  }
  if (typeof post.takenAt === 'number' && post.takenAt > 0) {
    return new Date(post.takenAt * 1000).toISOString().slice(0, 10);
  }
  return '';
}

function normalizeTextKey(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getNormalizedTitleCandidates(post: InstagramPulsePost): string[] {
  const firstCaptionLine = (post.caption || '').split(/\r?\n/)[0] || '';
  const rawList = [post.title, post.customTitle, post.aiTopicTitle, firstCaptionLine];
  const seen = new Set<string>();
  for (const raw of rawList) {
    const key = normalizeTextKey(raw);
    if (key.length >= 12) seen.add(key);
  }
  return Array.from(seen);
}

function isPermanentUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/api/')) return true;
  return /^https:\/\//i.test(trimmed) && !EPHEMERAL_CDN_REGEX.test(trimmed);
}

function getFreshnessMs(post: InstagramPulsePost): number {
  const candidates = [post.views_updated_at, post.viewsFetchedAt, post.contextUpdatedAt, post.timestamp];
  let best = (post.takenAt || 0) * 1000;
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) {
      const parsed = Date.parse(c);
      if (Number.isFinite(parsed) && parsed > best) best = parsed;
    }
  }
  return best;
}

function scoreRecordRichness(post: InstagramPulsePost): number {
  let score = 0;
  if (typeof post.viewCount === 'number' && post.viewCount > 0) {
    score += 1_000_000;
    if (post.viewSource === 'user_verified') score += 500_000;
    score += Math.min(post.viewCount, 400_000);
  }
  if (post.linkedScriptId) score += 20_000;
  if (post.attachedAnalysisId) score += 10_000;
  if (post.customTitle) score += 5_000;
  if (isPermanentUrl(post.videoUrl) || isPermanentUrl(post.media_url)) score += 4_000;
  if (isPermanentUrl(post.thumbnailUrl) || isPermanentUrl(post.thumbnail_url)) score += 2_000;
  if (post.caption && post.caption.trim().length > 10) score += 500;
  return score;
}

function mergeDuplicatePosts(a: InstagramPulsePost, b: InstagramPulsePost): InstagramPulsePost {
  const scoreA = scoreRecordRichness(a);
  const scoreB = scoreRecordRichness(b);
  const aWins =
    scoreA !== scoreB ? scoreA > scoreB : getFreshnessMs(a) >= getFreshnessMs(b);
  const primary = aWins ? a : b;
  const secondary = aWins ? b : a;

  const viewsA = typeof a.viewCount === 'number' && a.viewCount > 0 ? a.viewCount : null;
  const viewsB = typeof b.viewCount === 'number' && b.viewCount > 0 ? b.viewCount : null;

  let mergedViewCount: number | null = primary.viewCount;
  let mergedViewSource = primary.viewSource;
  if (a.viewSource === 'user_verified' && viewsA !== null) {
    mergedViewCount = viewsA;
    mergedViewSource = 'user_verified';
  } else if (b.viewSource === 'user_verified' && viewsB !== null) {
    mergedViewCount = viewsB;
    mergedViewSource = 'user_verified';
  } else if (viewsA !== null && viewsB !== null) {
    mergedViewCount = Math.max(viewsA, viewsB);
    mergedViewSource = viewsA >= viewsB ? a.viewSource : b.viewSource;
  } else if (viewsA !== null) {
    mergedViewCount = viewsA;
    mergedViewSource = a.viewSource;
  } else if (viewsB !== null) {
    mergedViewCount = viewsB;
    mergedViewSource = b.viewSource;
  }

  const preferredVideoUrl = isPermanentUrl(primary.videoUrl)
    ? primary.videoUrl
    : isPermanentUrl(secondary.videoUrl)
      ? secondary.videoUrl
      : primary.videoUrl || secondary.videoUrl;

  const preferredMediaUrl = isPermanentUrl(primary.media_url)
    ? primary.media_url
    : isPermanentUrl(secondary.media_url)
      ? secondary.media_url
      : primary.media_url || secondary.media_url;

  const preferredThumbUrl = isPermanentUrl(primary.thumbnailUrl)
    ? primary.thumbnailUrl
    : isPermanentUrl(secondary.thumbnailUrl)
      ? secondary.thumbnailUrl
      : primary.thumbnailUrl || secondary.thumbnailUrl;

  const preferredThumbAlt = isPermanentUrl(primary.thumbnail_url)
    ? primary.thumbnail_url
    : isPermanentUrl(secondary.thumbnail_url)
      ? secondary.thumbnail_url
      : primary.thumbnail_url || secondary.thumbnail_url;

  const canonicalShortcode =
    extractCanonicalShortcode(primary) || extractCanonicalShortcode(secondary) || primary.shortcode;

  const freshestTimestamp =
    getFreshnessMs(a) >= getFreshnessMs(b)
      ? a.views_updated_at || a.viewsFetchedAt || b.views_updated_at || b.viewsFetchedAt
      : b.views_updated_at || b.viewsFetchedAt || a.views_updated_at || a.viewsFetchedAt;

  return {
    ...secondary,
    ...primary,
    id: primary.id || secondary.id,
    shortcode: canonicalShortcode,
    url: primary.url || secondary.url,
    permalink: primary.permalink || secondary.permalink,
    viewCount: mergedViewCount,
    viewSource: mergedViewSource,
    views_updated_at: freshestTimestamp || primary.views_updated_at || secondary.views_updated_at,
    viewsFetchedAt: primary.viewsFetchedAt || secondary.viewsFetchedAt,
    enrichmentStatus:
      mergedViewCount !== null && mergedViewCount > 0
        ? 'enriched'
        : primary.enrichmentStatus || secondary.enrichmentStatus,
    likeCount: Math.max(primary.likeCount || 0, secondary.likeCount || 0),
    commentCount: Math.max(primary.commentCount || 0, secondary.commentCount || 0),
    viewDelta: Math.abs(primary.viewDelta || 0) >= Math.abs(secondary.viewDelta || 0) ? primary.viewDelta : secondary.viewDelta,
    likeDelta: Math.abs(primary.likeDelta || 0) >= Math.abs(secondary.likeDelta || 0) ? primary.likeDelta : secondary.likeDelta,
    commentDelta:
      Math.abs(primary.commentDelta || 0) >= Math.abs(secondary.commentDelta || 0)
        ? primary.commentDelta
        : secondary.commentDelta,
    durationLabel: primary.durationLabel || secondary.durationLabel,
    takenAt: Math.max(primary.takenAt || 0, secondary.takenAt || 0),
    timestamp: primary.timestamp || secondary.timestamp,
    publishedLabel: primary.publishedLabel || secondary.publishedLabel,
    isPastWeek: Boolean(primary.isPastWeek || secondary.isPastWeek),
    caption:
      (primary.caption || '').trim().length >= (secondary.caption || '').trim().length
        ? primary.caption
        : secondary.caption,
    title:
      (primary.title || '').trim().length >= (secondary.title || '').trim().length
        ? primary.title
        : secondary.title,
    videoUrl: preferredVideoUrl,
    ...(preferredMediaUrl ? { media_url: preferredMediaUrl } : {}),
    thumbnailUrl: preferredThumbUrl,
    ...(preferredThumbAlt ? { thumbnail_url: preferredThumbAlt } : {}),
    customTitle: primary.customTitle || secondary.customTitle,
    aiTopicTitle: primary.aiTopicTitle || secondary.aiTopicTitle,
    linkedScriptId: primary.linkedScriptId || secondary.linkedScriptId,
    attachedAnalysisId: primary.attachedAnalysisId || secondary.attachedAnalysisId,
    attachedTranscript: primary.attachedTranscript || secondary.attachedTranscript,
    attachedHookSummary: primary.attachedHookSummary || secondary.attachedHookSummary,
    contextSource: primary.linkedScriptId
      ? 'linked_script'
      : secondary.linkedScriptId
        ? 'linked_script'
        : primary.contextSource || secondary.contextSource,
    contextUpdatedAt: primary.contextUpdatedAt || secondary.contextUpdatedAt,
  };
}

function areNearIdenticalFuzzyDuplicates(a: InstagramPulsePost, b: InstagramPulsePost): boolean {
  const candidatesA = getNormalizedTitleCandidates(a);
  const candidatesB = new Set(getNormalizedTitleCandidates(b));
  if (candidatesA.length === 0 || candidatesB.size === 0) return false;
  const hasSharedTitle = candidatesA.some((c) => candidatesB.has(c));
  if (!hasSharedTitle) return false;

  const dateA = getPostCalendarDateKey(a);
  const dateB = getPostCalendarDateKey(b);
  if (!dateA || !dateB || dateA !== dateB) return false;

  const viewsA = typeof a.viewCount === 'number' && a.viewCount > 0 ? a.viewCount : null;
  const viewsB = typeof b.viewCount === 'number' && b.viewCount > 0 ? b.viewCount : null;
  if (viewsA !== null && viewsB !== null) {
    const diff = Math.abs(viewsA - viewsB);
    const maxV = Math.max(viewsA, viewsB);
    if (diff > Math.max(250, maxV * 0.15)) return false;
  }

  const durA = parseDurationSeconds(a.durationLabel);
  const durB = parseDurationSeconds(b.durationLabel);
  if (durA !== null && durB !== null && Math.abs(durA - durB) > 3) {
    return false;
  }

  return true;
}

/**
 * Bulletproof deduplication for synced Instagram Pulse Reels:
 * 1. Canonical Instagram shortcode extracted from `/reel/<CODE>` or `/p/<CODE>` (case-insensitive)
 * 2. Media ID (`id`) match
 * 3. Same-day exact normalized title (>= 12 chars) + near-identical views/duration collision merge
 * Always preserves the richest record (highest verified views, linked script, permanent R2 URL, freshest timestamp).
 */
export function dedupePulseReels(reels: InstagramPulsePost[] | null | undefined): InstagramPulsePost[] {
  if (!Array.isArray(reels) || reels.length === 0) return [];

  const unique: InstagramPulsePost[] = [];
  const byShortcode = new Map<string, number>();
  const byMediaId = new Map<string, number>();

  for (const item of reels) {
    if (!item || typeof item !== 'object') continue;
    const sc = extractCanonicalShortcode(item).toLowerCase();
    const mediaId = typeof item.id === 'string' ? item.id.trim().toLowerCase() : '';

    let matchIdx: number | undefined;
    if (sc && byShortcode.has(sc)) {
      matchIdx = byShortcode.get(sc);
    } else if (mediaId && byMediaId.has(mediaId)) {
      matchIdx = byMediaId.get(mediaId);
    } else {
      const fuzzyIdx = unique.findIndex((existing) => areNearIdenticalFuzzyDuplicates(existing, item));
      if (fuzzyIdx >= 0) matchIdx = fuzzyIdx;
    }

    if (matchIdx !== undefined) {
      const merged = mergeDuplicatePosts(unique[matchIdx], item);
      unique[matchIdx] = merged;
      const mergedSc = extractCanonicalShortcode(merged).toLowerCase();
      if (mergedSc) byShortcode.set(mergedSc, matchIdx);
      if (sc) byShortcode.set(sc, matchIdx);
      const mergedId = typeof merged.id === 'string' ? merged.id.trim().toLowerCase() : '';
      if (mergedId) byMediaId.set(mergedId, matchIdx);
      if (mediaId) byMediaId.set(mediaId, matchIdx);
    } else {
      const nextIdx = unique.length;
      unique.push(item);
      if (sc) byShortcode.set(sc, nextIdx);
      if (mediaId) byMediaId.set(mediaId, nextIdx);
    }
  }

  return unique;
}

function isDescriptiveCaptionOrTitle(post: InstagramPulsePost): boolean {
  const bestText = (post.customTitle || post.aiTopicTitle || post.title || post.caption || '').trim();
  if (bestText.length < 18) return false;
  if (GENERIC_REEL_TITLE_REGEX.test(bestText)) return false;
  const withoutHashtags = bestText.replace(/#\S+/g, '').replace(/\s+/g, ' ').trim();
  return withoutHashtags.length >= 16;
}

function isOpaquePulseTitle(rawTitle: string, shortcode?: string | null): boolean {
  const trimmed = rawTitle.trim();
  if (!trimmed) return true;
  if (shortcode && trimmed.toLowerCase() === shortcode.trim().toLowerCase()) return true;
  if (
    /^(?:reel|instagram\s+reel|ig\s+reel|video|post|untitled)(?:\s*[#:]?\s*(?:[A-Za-z0-9_.-]{4,35}|\d+))?$/i.test(
      trimmed
    )
  ) {
    return true;
  }
  return false;
}

function extractCleanCaptionHeadline(caption?: string | null): string {
  if (!caption || typeof caption !== 'string') return '';
  const lines = caption
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  for (const line of lines) {
    const cleaned = line
      .replace(/(^|\s)#\S+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned.length < 4) continue;
    if (cleaned.length <= 96) return cleaned;
    const sentenceMatch = cleaned.match(/^(.{12,96}?[.!?])(?:\s|$)/);
    if (sentenceMatch?.[1]) return sentenceMatch[1].trim();
    return `${cleaned.slice(0, 93).trim()}…`;
  }
  return '';
}

function formatReadableReelDate(post: Pick<InstagramPulsePost, 'takenAt' | 'publishedLabel' | 'timestamp'>): string {
  const bcp47 = getIntlLocale(getActiveUiLanguage());
  if (typeof post.takenAt === 'number' && post.takenAt > 0) {
    return new Date(post.takenAt * 1000).toLocaleDateString(bcp47, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }
  if (typeof post.timestamp === 'string' && post.timestamp.trim()) {
    const parsed = Date.parse(post.timestamp);
    if (Number.isFinite(parsed)) {
      return new Date(parsed).toLocaleDateString(bcp47, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    }
  }
  if (typeof post.publishedLabel === 'string' && post.publishedLabel.trim()) {
    return post.publishedLabel.trim();
  }
  return '';
}

export function getPulsePostDisplayTitle(post: InstagramPulsePost): string {
  for (const rawCandidate of [post.customTitle, post.aiTopicTitle, post.title]) {
    const candidate = (rawCandidate || '').trim();
    if (candidate && !isOpaquePulseTitle(candidate, post.shortcode)) {
      return candidate;
    }
  }

  const captionHeadline = extractCleanCaptionHeadline(post.caption);
  if (captionHeadline) return captionHeadline;

  const dateLabel = formatReadableReelDate(post);
  if (dateLabel) return `Instagram Reel · ${dateLabel}`;

  if (typeof post.viewCount === 'number' && post.viewCount > 0) {
    return `Untitled Reel · ${fmtCompact(post.viewCount)} views`;
  }

  if (typeof post.likeCount === 'number' && post.likeCount > 0) {
    return `Untitled Reel · ${fmtCompact(post.likeCount)} likes`;
  }

  return 'Untitled Instagram Reel';
}

export function isStalePulseTimeoutWarning(
  error: string | null | undefined,
  cachedReelsCount: number
): boolean {
  if (!error || cachedReelsCount <= 0) return false;
  return /bright\s*data|did not finish|timed?\s*out|snapshot/i.test(error);
}

export function computePulseSignals(
  inputReels: InstagramPulsePost[] | null | undefined,
  followersCount = 0
): ComputedPulseAnalytics {
  const reels = dedupePulseReels(inputReels);
  const totalReels = reels.length;

  const verifiedViewReels = reels.filter(
    (p): p is InstagramPulsePost & { viewCount: number } =>
      typeof p.viewCount === 'number' && Number.isFinite(p.viewCount) && p.viewCount > 0
  );
  const verifiedReelsCount = verifiedViewReels.length;
  const totalViews =
    verifiedReelsCount > 0
      ? verifiedViewReels.reduce((sum, p) => sum + p.viewCount, 0)
      : null;

  let medianViews: number | null = null;
  if (verifiedReelsCount >= 3) {
    const sortedViews = verifiedViewReels.map((p) => p.viewCount).sort((a, b) => a - b);
    const mid = Math.floor(sortedViews.length / 2);
    medianViews =
      sortedViews.length % 2 === 1
        ? sortedViews[mid]
        : Math.round((sortedViews[mid - 1] + sortedViews[mid]) / 2);
  }

  const avgViews = computeAverageViews(verifiedViewReels.map((p) => p.viewCount));
  const totalLikes = reels.reduce((sum, p) => sum + (p.likeCount || 0), 0);
  const totalComments = reels.reduce((sum, p) => sum + (p.commentCount || 0), 0);

  const safeEng = computeSafeAggregateEngagementRate(reels, followersCount);
  const engagementRate = safeEng.rate ?? 0;
  const engagementRateDisplay = safeEng.rate !== null ? `${safeEng.rate}%` : '—';

  const outlierRatioByShortcode: Record<string, number | null> = {};
  for (const post of reels) {
    if (
      medianViews !== null &&
      medianViews > 0 &&
      typeof post.viewCount === 'number' &&
      post.viewCount > 0
    ) {
      outlierRatioByShortcode[post.shortcode] = Number((post.viewCount / medianViews).toFixed(2));
    } else {
      outlierRatioByShortcode[post.shortcode] = null;
    }
  }

  // Winner selection: highest outlierRatio when baseline exists, else highest views, else highest weighted engagement
  let winnerReel: InstagramPulsePost | null = null;
  let winnerScore = -1;
  for (const post of reels) {
    const ratio = outlierRatioByShortcode[post.shortcode];
    const score =
      ratio !== null
        ? ratio * 1_000_000 + (post.viewCount || 0)
        : typeof post.viewCount === 'number' && post.viewCount > 0
          ? post.viewCount * 10 + (post.likeCount || 0)
          : (post.likeCount || 0) + (post.commentCount || 0) * 3;
    if (score > winnerScore) {
      winnerScore = score;
      winnerReel = post;
    }
  }
  const winnerOutlierRatio = winnerReel ? outlierRatioByShortcode[winnerReel.shortcode] ?? null : null;

  const useViewsMetric = verifiedReelsCount >= 2;
  const metricValue = (p: InstagramPulsePost): number | null => {
    if (useViewsMetric) {
      return typeof p.viewCount === 'number' && p.viewCount > 0 ? p.viewCount : null;
    }
    return (p.likeCount || 0) + (p.commentCount || 0) * 2;
  };
  const metricLabel = useViewsMetric ? 'avg views' : 'avg eng';

  // 1. Duration Sweet Spot (<20s, 20-45s, 45s+)
  const durationBuckets: Array<{ id: string; label: string; values: number[] }> = [
    { id: 'short', label: '<20s', values: [] },
    { id: 'mid', label: '20–45s', values: [] },
    { id: 'long', label: '45s+', values: [] },
  ];
  for (const post of reels) {
    const secs = parseDurationSeconds(post.durationLabel);
    const mv = metricValue(post);
    if (secs === null || mv === null) continue;
    if (secs < 20) durationBuckets[0].values.push(mv);
    else if (secs <= 45) durationBuckets[1].values.push(mv);
    else durationBuckets[2].values.push(mv);
  }
  const populatedBuckets = durationBuckets
    .filter((b) => b.values.length > 0)
    .map((b) => ({
      ...b,
      avg: b.values.reduce((s, v) => s + v, 0) / b.values.length,
    }))
    .sort((a, b) => b.avg - a.avg);

  let durationSweetSpot: PulseDurationSignal;
  if (populatedBuckets.length >= 2) {
    const allVals = populatedBuckets.flatMap((b) => b.values);
    const overallAvg = allVals.reduce((s, v) => s + v, 0) / Math.max(1, allVals.length);
    const best = populatedBuckets[0];
    const worst = populatedBuckets[populatedBuckets.length - 1];
    const mult = overallAvg > 0 ? best.avg / overallAvg : 1;
    durationSweetSpot = {
      headline: translateFromActiveLanguage(
        'workspace:pulseSignals.durationMultHeadline',
        { label: best.label, mult: mult.toFixed(1) },
        `${best.label} · ${mult.toFixed(1)}x avg`
      ),
      detail: translateFromActiveLanguage(
        'workspace:pulseSignals.durationMultDetail',
        {
          avg: fmtCompact(best.avg),
          metric: metricLabel,
          count: best.values.length,
          worst: worst.label,
          worstAvg: fmtCompact(worst.avg),
        },
        `${fmtCompact(best.avg)} ${metricLabel} (${best.values.length} Reels). Weakest: ${worst.label} at ${fmtCompact(worst.avg)}.`
      ),
      badge: translateFromActiveLanguage(
        'workspace:pulseSignals.durationLeadsBadge',
        { label: best.label },
        `${best.label} leads`
      ),
      accent: 'amber',
      winningBucket: best.label,
      weakestBucket: worst.label,
    };
  } else if (populatedBuckets.length === 1) {
    const only = populatedBuckets[0];
    durationSweetSpot = {
      headline: translateFromActiveLanguage(
        'workspace:pulseSignals.durationSingleHeadline',
        { label: only.label, count: only.values.length },
        `${only.label} (${only.values.length} Reels)`
      ),
      detail: translateFromActiveLanguage(
        'workspace:pulseSignals.durationSingleDetail',
        { avg: fmtCompact(only.avg), metric: metricLabel },
        `Averaging ${fmtCompact(only.avg)} ${metricLabel}. Test a second pacing length to benchmark contrast.`
      ),
      badge: translateFromActiveLanguage(
        'workspace:pulseSignals.oneLengthBand',
        undefined,
        '1 length band'
      ),
      accent: 'zinc',
      winningBucket: only.label,
      weakestBucket: null,
    };
  } else {
    durationSweetSpot = {
      headline: translateFromActiveLanguage(
        'workspace:pulseSignals.awaitingDurationData',
        undefined,
        'Awaiting duration data'
      ),
      detail: translateFromActiveLanguage(
        'workspace:pulseSignals.awaitingDurationDetail',
        undefined,
        'Sync Reels with duration & verified views to unlock your winning pacing sweet spot.'
      ),
      badge: translateFromActiveLanguage(
        'workspace:pulseSignals.needReels',
        undefined,
        'Need Reels'
      ),
      accent: 'zinc',
      winningBucket: null,
      weakestBucket: null,
    };
  }

  // 2. Caption & Hook Clarity
  const descriptiveVals: number[] = [];
  const genericVals: number[] = [];
  for (const post of reels) {
    const mv = metricValue(post);
    if (mv === null) continue;
    if (isDescriptiveCaptionOrTitle(post)) descriptiveVals.push(mv);
    else genericVals.push(mv);
  }
  let captionClarity: PulseSignalCard;
  if (descriptiveVals.length > 0 && genericVals.length > 0) {
    const descAvg = descriptiveVals.reduce((s, v) => s + v, 0) / descriptiveVals.length;
    const genAvg = genericVals.reduce((s, v) => s + v, 0) / genericVals.length;
    if (descAvg >= genAvg) {
      const lift = genAvg > 0 ? descAvg / genAvg : 1;
      captionClarity = {
        headline: `Clear hooks · ${lift.toFixed(1)}x higher`,
        detail: `Structured captions avg ${fmtCompact(descAvg)} vs ${fmtCompact(genAvg)} on short/generic captions (${genericVals.length}).`,
        badge: `${descriptiveVals.length}/${descriptiveVals.length + genericVals.length} structured`,
        accent: 'emerald',
      };
    } else {
      captionClarity = {
        headline: `Visual-first beats long text`,
        detail: `Short/minimal captions avg ${fmtCompact(genAvg)} vs ${fmtCompact(descAvg)} on longer captions — your on-screen hook is carrying retention.`,
        badge: `${genericVals.length} short`,
        accent: 'amber',
      };
    }
  } else if (descriptiveVals.length > 0) {
    const descAvg = descriptiveVals.reduce((s, v) => s + v, 0) / descriptiveVals.length;
    captionClarity = {
      headline: `100% structured captions`,
      detail: `All ${descriptiveVals.length} tracked posts use clear titles/hooks averaging ${fmtCompact(descAvg)} ${metricLabel}.`,
      badge: 'Consistent',
      accent: 'emerald',
    };
  } else if (genericVals.length > 0) {
    captionClarity = {
      headline: `${genericVals.length} generic/short captions`,
      detail: 'Add specific curiosity hooks in line 1 of captions to lift discovery and saves.',
      badge: 'Quick win',
      accent: 'amber',
    };
  } else {
    captionClarity = {
      headline: 'No caption baseline yet',
      detail: 'Sync at least 2 Reels to compare structured hooks against minimal captions.',
      badge: 'Pending',
      accent: 'zinc',
    };
  }

  // 3. Discussion Driver (highest comment-weighted engagement rate)
  let topDriver: InstagramPulsePost | null = null;
  let topDriverScore = -1;
  let topDriverRateLabel = '';
  for (const post of reels) {
    const interactions = (post.likeCount || 0) + (post.commentCount || 0);
    if (interactions <= 0) continue;
    if (typeof post.viewCount === 'number' && post.viewCount > 0) {
      const safePostEng = computeSafeEngagementRate({
        likes: post.likeCount || 0,
        comments: post.commentCount || 0,
        views: post.viewCount,
        followersCount,
        isVideo: post.isVideo,
      });
      if (safePostEng.anomalous) continue;
      const rate = ((post.commentCount || 0) * 3 + (post.likeCount || 0)) / post.viewCount;
      if (rate > topDriverScore) {
        topDriverScore = rate;
        topDriver = post;
        topDriverRateLabel = safePostEng.rate !== null ? `${safePostEng.rate.toFixed(1)}% eng` : '—';
      }
    } else {
      const commentWeight = (post.commentCount || 0) * 4 + (post.likeCount || 0);
      if (commentWeight > topDriverScore) {
        topDriverScore = commentWeight;
        topDriver = post;
        topDriverRateLabel = `${fmtCompact(post.commentCount || 0)} comments`;
      }
    }
  }
  const discussionDriver: PulseDiscussionSignal = topDriver
    ? {
        headline: getPulsePostDisplayTitle(topDriver),
        detail: `${fmtCompact(topDriver.commentCount || 0)} comments · ${fmtCompact(topDriver.likeCount || 0)} likes${
          topDriver.durationLabel ? ` · ${topDriver.durationLabel} Reel` : ''
        }.`,
        badge: topDriverRateLabel,
        accent: 'emerald',
        reelShortcode: topDriver.shortcode,
      }
    : {
        headline: 'No discussion leader yet',
        detail: 'Sync posts with likes and comments to identify which angle sparks replies.',
        badge: 'Pending',
        accent: 'zinc',
        reelShortcode: null,
      };

  // 4. Momentum & Cadence (newer half vs older half)
  const chronological = [...reels]
    .filter((p) => metricValue(p) !== null)
    .sort((a, b) => (b.takenAt || 0) - (a.takenAt || 0));

  const timestamps = reels
    .map((p) => p.takenAt)
    .filter((t): t is number => typeof t === 'number' && t > 0);
  let postsPerWeek: number | null = null;
  if (timestamps.length >= 2) {
    const spanDays = Math.max(1, (Math.max(...timestamps) - Math.min(...timestamps)) / 86400);
    postsPerWeek = Number(((timestamps.length / spanDays) * 7).toFixed(1));
  }

  let momentumCadence: PulseMomentumSignal;
  if (chronological.length >= 4) {
    const half = Math.floor(chronological.length / 2);
    const newer = chronological.slice(0, half);
    const older = chronological.slice(half, half * 2);
    const newerAvg =
      newer.reduce((s, p) => s + (metricValue(p) || 0), 0) / Math.max(1, newer.length);
    const olderAvg =
      older.reduce((s, p) => s + (metricValue(p) || 0), 0) / Math.max(1, older.length);
    const pctChange = olderAvg > 0 ? Math.round(((newerAvg - olderAvg) / olderAvg) * 100) : 0;
    const cadenceStr = postsPerWeek !== null ? `${postsPerWeek} posts/wk` : `${totalReels} synced`;

    if (pctChange >= 12) {
      momentumCadence = {
        headline: `Trending Up (+${pctChange}%)`,
        detail: `Recent ${newer.length} avg ${fmtCompact(newerAvg)} vs prior ${older.length} at ${fmtCompact(olderAvg)} · ${cadenceStr}.`,
        badge: 'Trending Up',
        accent: 'emerald',
        trend: 'up',
        postsPerWeek,
      };
    } else if (pctChange <= -12) {
      momentumCadence = {
        headline: `Cooling (${pctChange}%)`,
        detail: `Recent ${newer.length} avg ${fmtCompact(newerAvg)} vs prior ${older.length} at ${fmtCompact(olderAvg)} · ${cadenceStr}.`,
        badge: 'Cooling',
        accent: 'rose',
        trend: 'down',
        postsPerWeek,
      };
    } else {
      momentumCadence = {
        headline: `Steady (${pctChange >= 0 ? `+${pctChange}` : pctChange}%)`,
        detail: `Recent ${newer.length} avg ${fmtCompact(newerAvg)} vs prior ${older.length} at ${fmtCompact(olderAvg)} · ${cadenceStr}.`,
        badge: 'Steady',
        accent: 'amber',
        trend: 'steady',
        postsPerWeek,
      };
    }
  } else {
    momentumCadence = {
      headline: totalReels > 0 ? `${totalReels} post${totalReels === 1 ? '' : 's'} tracked` : 'No cadence yet',
      detail:
        postsPerWeek !== null
          ? `Publishing at ~${postsPerWeek} posts/wk. Sync 4+ posts in this window for momentum trend.`
          : 'Sync 4+ Reels in this window to compare recent vs. earlier half momentum.',
      badge: 'Building Baseline',
      accent: 'zinc',
      trend: 'neutral',
      postsPerWeek,
    };
  }

  return {
    reels,
    totalReels,
    verifiedReelsCount,
    totalViews,
    avgViews,
    medianViews,
    totalLikes,
    totalComments,
    engagementRate,
    engagementRateDisplay,
    engagementRateBasis: safeEng.basis,
    engagementAnomalous: safeEng.anomalous,
    outlierRatioByShortcode,
    winnerReel,
    winnerOutlierRatio,
    signals: {
      durationSweetSpot,
      captionClarity,
      discussionDriver,
      momentumCadence,
    },
  };
}

export function sortAndFilterPulseReels(
  reels: InstagramPulsePost[],
  outlierRatioByShortcode: Record<string, number | null>,
  sortBy: PulseReelSortOption,
  winnersOnly: boolean
): InstagramPulsePost[] {
  const filtered = winnersOnly
    ? reels.filter((p) => {
        const ratio = outlierRatioByShortcode[p.shortcode];
        return typeof ratio === 'number' && ratio >= 1.5;
      })
    : [...reels];

  return filtered.sort((a, b) => {
    if (sortBy === 'views') {
      return (b.viewCount || 0) - (a.viewCount || 0) || (b.likeCount || 0) - (a.likeCount || 0);
    }
    if (sortBy === 'outlier') {
      const ra = outlierRatioByShortcode[a.shortcode] ?? -1;
      const rb = outlierRatioByShortcode[b.shortcode] ?? -1;
      if (rb !== ra) return rb - ra;
      return (b.viewCount || 0) - (a.viewCount || 0);
    }
    if (sortBy === 'likes') {
      return (b.likeCount || 0) - (a.likeCount || 0) || (b.commentCount || 0) - (a.commentCount || 0);
    }
    return (b.takenAt || 0) - (a.takenAt || 0) || a.shortcode.localeCompare(b.shortcode);
  });
}

export function buildPulseReelGlobalItem(
  post: InstagramPulsePost,
  username: string,
  outlierRatio: number | null
): GlobalReelItem {
  const cleanUser = String(username || '')
    .replace(/^@/, '')
    .trim();
  const shortcode = extractCanonicalShortcode(post) || post.shortcode;
  const rawThumb = post.thumbnailUrl || post.thumbnail_url || null;
  const rawVideo = post.videoUrl || post.media_url || null;
  const isR2Video = isPermanentUrl(rawVideo);
  const isR2Thumb = isPermanentUrl(rawThumb);

  const views = typeof post.viewCount === 'number' && post.viewCount > 0 ? post.viewCount : null;
  const likes = post.likeCount || 0;
  const comments = post.commentCount || 0;
  const safeEngagement = computeSafeEngagementRate({
    likes,
    comments,
    views,
    followersCount: 0,
    isVideo: post.isVideo !== false,
  });
  const engagementRate = safeEngagement.rate ?? 0;

  return {
    shortcode,
    permalink: post.permalink || post.url || `https://www.instagram.com/reel/${shortcode}/`,
    creator_handle: cleanUser || 'creator',
    title: getPulsePostDisplayTitle(post),
    caption: post.caption || null,
    thumb_r2_url: isR2Thumb ? rawThumb : null,
    thumb_proxy_url: getProxiedImageUrl(rawThumb) || null,
    video_r2_url: isR2Video ? rawVideo : null,
    video_cached: isR2Video,
    views,
    likes,
    comments,
    outlier_score: outlierRatio,
    outlier_basis: outlierRatio !== null ? 'creator' : null,
    source_type: 'channel_sync',
    engagement_rate: engagementRate,
    posted_at:
      post.timestamp ||
      (post.takenAt > 0 ? new Date(post.takenAt * 1000).toISOString() : null),
    last_stats_refresh_at: post.views_updated_at || post.viewsFetchedAt || null,
    transcript: post.attachedTranscript || post.attachedHookSummary || null,
  };
}

export function buildConsolidatedNextMoves(
  analysis: InstagramPulseAnalysis | null | undefined,
  scheduledSet: Set<string>,
  droppedSet: Set<string>
): PulseNextMoveItem[] {
  if (!analysis) return [];
  const boardItems: PulseNextMoveItem[] = (analysis.boardSuggestions || []).map((sug) => ({
    kind: 'board',
    id: sug.id,
    categoryLabel: 'Board Concept',
    title: sug.title,
    rationale: sug.whyItWorks || sug.hook || sug.content,
    meta: sug.targetGroup || 'New Video Ideas',
    done: droppedSet.has(sug.id),
    suggestion: sug,
  }));

  const scheduleItems: PulseNextMoveItem[] = (analysis.reminders || []).map((rem) => ({
    kind: 'schedule',
    id: rem.id,
    categoryLabel: 'Shoot Schedule',
    title: rem.title,
    rationale: rem.notes,
    meta: `${rem.dateKey} · ${rem.category}`,
    done: scheduledSet.has(rem.id),
    reminder: rem,
  }));

  // Interleave Board Concept -> Shoot Schedule -> Board Concept -> ... so top 3 gives a balanced mix
  const merged: PulseNextMoveItem[] = [];
  const maxLen = Math.max(boardItems.length, scheduleItems.length);
  for (let i = 0; i < maxLen; i += 1) {
    if (boardItems[i]) merged.push(boardItems[i]);
    if (scheduleItems[i]) merged.push(scheduleItems[i]);
  }
  return merged;
}
