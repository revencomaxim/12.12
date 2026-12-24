import type { AiBoardNode, BrandProfile, ReferenceVideoItem } from '../types/aiBoard.ts';
import type { CalendarPlanCategory, IdeaNotePriority } from '../types/script.ts';
import { resolveAccurateInstagramPostTimestamp } from './instagramEnrichmentPipeline.ts';
import {
  computeAverageViews,
  computeSafeAggregateEngagementRate,
} from './channelPulseViewMath.ts';
import { buildProfileStorageKey, getActiveStorageScope } from './scopedStorage.ts';
import { getActiveUiLanguage } from '../i18n/activeUiLanguageStore.ts';
import { getIntlLocale } from '../i18n/formatters.ts';

export type InstagramViewSource =
  | 'scrapecreators_api'
  | 'brightdata_api'
  | 'apify_residential_proxy'
  | 'user_verified'
  | 'unavailable';

export type InstagramReelContextSource =
  | 'linked_script'
  | 'video_analysis'
  | 'manual_summary'
  | 'caption'
  | 'none';

export interface InstagramReelContextRecord {
  reelId: string;
  shortcode: string;
  permalink: string;
  caption: string;
  thumbnailUrl: string;
  mediaUrl: string;
  timestamp: string;
  customTitle: string;
  aiTopicTitle: string;
  linkedScriptId: string;
  attachedAnalysisId: string;
  attachedTranscript: string;
  attachedHookSummary: string;
  contextSource: InstagramReelContextSource;
  updatedAt: string;
}

export interface InstagramPulsePost {
  /** Official Instagram Graph API media ID when available */
  id?: string;
  /** Exact case-sensitive Instagram shortcode (NEVER uppercased) */
  shortcode: string;
  url: string;
  /** Exact case-sensitive canonical Instagram permalink */
  permalink?: string;
  isVideo: boolean;
  title: string;
  caption: string;
  /** Real view count when enriched/verified, or null when unavailable (UI omits counter instead of showing 0). */
  viewCount: number | null;
  viewSource?: InstagramViewSource;
  views_updated_at?: string | null;
  viewsFetchedAt?: string | null;
  enrichmentStatus?: 'pending' | 'enriched' | 'unavailable';
  likeCount: number;
  commentCount: number;
  viewDelta: number;
  likeDelta: number;
  commentDelta: number;
  durationLabel: string;
  takenAt: number;
  /** ISO-8601 posted timestamp from Instagram Graph API / metadata */
  timestamp?: string;
  publishedLabel: string;
  isPastWeek: boolean;
  thumbnailUrl: string;
  thumbnail_url?: string;
  videoUrl: string;
  media_url?: string;
  /** User-assigned custom display title saved to Firestore */
  customTitle?: string;
  /** AI-analyzed topic title from dissection / video analysis */
  aiTopicTitle?: string;
  /** Vault ScriptBlueprint ID linked to this Reel */
  linkedScriptId?: string;
  /** Saved VideoAnalysisResult ID attached to this Reel */
  attachedAnalysisId?: string;
  /** Video analysis breakdown / transcript text attached to this Reel */
  attachedTranscript?: string;
  /** Creator-pasted spoken hook or quick summary */
  attachedHookSummary?: string;
  contextSource?: InstagramReelContextSource;
  contextUpdatedAt?: string;
}

export interface InstagramDailySnapshot {
  dateKey: string;
  syncedAt: string;
  username: string;
  fullName: string;
  profileUrl: string;
  profilePicUrl: string;
  followersCount: number;
  postsCount: number;
  /** Aggregate verified/enriched views across tracked Reels, or null when no post has views yet. */
  totalViews: number | null;
  avgViews?: number | null;
  totalLikes: number;
  totalComments: number;
  avgEngagementRate: number;
  engagementRateBasis?: 'views' | 'followers' | 'none';
  engagementAnomalous?: boolean;
  partialWarnings?: string[];
  viewCountSourceLabel?: string;
  followersDelta: number;
  totalViewsDelta: number;
  totalLikesDelta: number;
  syncedTimelineWindow?: PulseTimelineWindow;
  recentPosts: InstagramPulsePost[];
}

export interface InstagramPulseReminder {
  id: string;
  dateKey: string;
  title: string;
  notes: string;
  category: CalendarPlanCategory;
  priority: IdeaNotePriority;
}

export interface InstagramBoardSuggestion {
  id: string;
  title: string;
  targetGroup: string;
  hook: string;
  content: string;
  whyItWorks: string;
  highlights: string[];
}

export interface InstagramPulseAnalysis {
  executiveSummary: string;
  weeklyPatterns: string[];
  reminders: InstagramPulseReminder[];
  boardSuggestions: InstagramBoardSuggestion[];
  analyzedTimelineWindow?: PulseTimelineWindow;
}

export type PulseTimelineWindow = '7d' | '30d' | 'last5' | 'last10' | 'last25' | 'all';

export interface InstagramDailyPulseState {
  instagramUrlOrHandle: string;
  autoSyncDaily: boolean;
  timelineWindow?: PulseTimelineWindow;
  lastSyncedDateKey: string | null;
  latestSnapshot: InstagramDailySnapshot | null;
  latestAnalysis: InstagramPulseAnalysis | null;
  history: InstagramDailySnapshot[];
  scheduledReminderIds: string[];
  droppedSuggestionIds: string[];
  /** Exact Instagram Insights view counts verified manually by the creator, keyed by post shortcode */
  manualVerifiedViews?: Record<string, number>;
}

export const LS_INSTAGRAM_DAILY_PULSE = 'cutline_ig_daily_pulse_v1';

export function createDefaultInstagramPulseState(defaultHandle = ''): InstagramDailyPulseState {
  return {
    instagramUrlOrHandle: defaultHandle,
    autoSyncDaily: true,
    timelineWindow: '30d',
    lastSyncedDateKey: null,
    latestSnapshot: null,
    latestAnalysis: null,
    history: [],
    scheduledReminderIds: [],
    droppedSuggestionIds: [],
    manualVerifiedViews: {},
  };
}

export function normalizePulseTimelineWindow(raw?: unknown): PulseTimelineWindow {
  switch (raw) {
    case '7d':
    case '30d':
    case 'last5':
    case 'last10':
    case 'last25':
    case 'all':
      return raw;
    default:
      return '30d';
  }
}

export function filterPulsePostsByTimeline<
  T extends Pick<InstagramPulsePost, 'shortcode' | 'takenAt' | 'isPastWeek'>
>(
  posts: T[],
  timelineWindow: PulseTimelineWindow = '30d',
  nowMs: number = Date.now()
): T[] {
  const list = Array.isArray(posts) ? [...posts] : [];
  if (list.length === 0) return [];
  const normalized = list.map((p) => {
    const resolved = resolveAccurateInstagramPostTimestamp(p.shortcode, p.takenAt, '', nowMs);
    if (resolved.takenAt !== p.takenAt) {
      return { ...p, takenAt: resolved.takenAt };
    }
    return p;
  });
  const sorted = normalized.sort(
    (a, b) => (b.takenAt || 0) - (a.takenAt || 0) || a.shortcode.localeCompare(b.shortcode)
  );
  const nowSec = Math.floor(nowMs / 1000);
  switch (timelineWindow) {
    case 'last5':
      return sorted.slice(0, 5);
    case 'last10':
      return sorted.slice(0, 10);
    case 'last25':
      return sorted.slice(0, 25);
    case 'all':
      return sorted;
    case '7d': {
      const cutoff = nowSec - 7 * 86400;
      return sorted.filter((p) => (p.takenAt > 0 ? p.takenAt >= cutoff : Boolean(p.isPastWeek)));
    }
    case '30d':
    default: {
      const cutoff = nowSec - 30 * 86400;
      return sorted.filter((p) => (p.takenAt > 0 ? p.takenAt >= cutoff : true));
    }
  }
}

export function formatPulseWindowDateRange(
  posts: Array<Pick<InstagramPulsePost, 'takenAt'>>
): string {
  const timestamps = (posts || [])
    .map((p) => (typeof p.takenAt === 'number' && p.takenAt > 0 ? p.takenAt : 0))
    .filter((t) => t > 0);
  if (timestamps.length === 0) return '';
  const minTs = Math.min(...timestamps);
  const maxTs = Math.max(...timestamps);
  const bcp47 = getIntlLocale(getActiveUiLanguage());
  const fmtShort = (sec: number, includeYear: boolean) =>
    new Date(sec * 1000).toLocaleDateString(bcp47, {
      month: 'short',
      day: 'numeric',
      ...(includeYear ? { year: 'numeric' } : {}),
    });
  const sameDay = fmtShort(minTs, true) === fmtShort(maxTs, true);
  if (sameDay) return fmtShort(maxTs, true);
  const sameYear = new Date(minTs * 1000).getFullYear() === new Date(maxTs * 1000).getFullYear();
  return `${fmtShort(minTs, !sameYear)} – ${fmtShort(maxTs, true)}`;
}

export function computePulseWindowMetrics(
  snapshot: InstagramDailySnapshot,
  timelineWindow: PulseTimelineWindow = '30d',
  nowMs: number = Date.now()
): {
  filteredPosts: InstagramPulsePost[];
  totalViews: number | null;
  verifiedReelsCount: number;
  totalLikes: number;
  totalComments: number;
  avgEngagementRate: number;
  engagementRateDisplay: string;
  engagementAnomalous: boolean;
} {
  const filteredPosts = filterPulsePostsByTimeline(snapshot.recentPosts || [], timelineWindow, nowMs);
  const verifiedPosts = filteredPosts.filter(
    (p): p is InstagramPulsePost & { viewCount: number } =>
      typeof p.viewCount === 'number' && p.viewCount > 0
  );
  const totalViews: number | null =
    verifiedPosts.length > 0 ? verifiedPosts.reduce((sum, p) => sum + p.viewCount, 0) : null;
  const totalLikes = filteredPosts.reduce((sum, p) => sum + (p.likeCount || 0), 0);
  const totalComments = filteredPosts.reduce((sum, p) => sum + (p.commentCount || 0), 0);
  const safeEng = computeSafeAggregateEngagementRate(filteredPosts, snapshot.followersCount);
  const avgEngagementRate = safeEng.rate ?? 0;
  const engagementRateDisplay = safeEng.rate !== null ? `${safeEng.rate}%` : '—';

  return {
    filteredPosts,
    totalViews,
    verifiedReelsCount: verifiedPosts.length,
    totalLikes,
    totalComments,
    avgEngagementRate,
    engagementRateDisplay,
    engagementAnomalous: safeEng.anomalous,
  };
}

function recalculateSnapshotMetrics(
  snapshot: InstagramDailySnapshot,
  manualViews: Record<string, number>,
  nowMs: number = Date.now()
): InstagramDailySnapshot {
  const sevenDaysAgoSec = Math.floor(nowMs / 1000) - 7 * 86400;
  const updatedPosts: InstagramPulsePost[] = (snapshot.recentPosts || []).map((post) => {
    const resolvedTime = resolveAccurateInstagramPostTimestamp(
      post.shortcode,
      post.takenAt,
      post.publishedLabel,
      nowMs
    );
    const fixedIsPastWeek =
      resolvedTime.takenAt > 0 ? resolvedTime.takenAt >= sevenDaysAgoSec : Boolean(post.isPastWeek);
    const timePatch = {
      takenAt: resolvedTime.takenAt,
      publishedLabel: resolvedTime.publishedLabel,
      isPastWeek: fixedIsPastWeek,
    };

    const numericView =
      typeof post.viewCount === 'number' && Number.isFinite(post.viewCount) && post.viewCount > 0
        ? Math.round(post.viewCount)
        : null;

    // 1. Creator-verified manual override
    const manualVal = manualViews[post.shortcode];
    if (typeof manualVal === 'number' && Number.isFinite(manualVal) && manualVal > 0) {
      return {
        ...post,
        ...timePatch,
        viewCount: Math.round(manualVal),
        viewSource: 'user_verified',
        enrichmentStatus: 'enriched',
      };
    }
    // 2. ScrapeCreators / Bright Data API (or legacy/verified) enriched view count
    if (
      (post.viewSource === 'scrapecreators_api' ||
        post.viewSource === 'brightdata_api' ||
        post.viewSource === 'apify_residential_proxy' ||
        post.viewSource === 'user_verified') &&
      numericView !== null
    ) {
      return { ...post, ...timePatch, viewCount: numericView };
    }
    // Unavailable or restricted format -> strictly null (UI omits view counter instead of showing 0)
    return {
      ...post,
      ...timePatch,
      viewCount: null,
      viewDelta: 0,
      viewSource: 'unavailable',
      enrichmentStatus: post.enrichmentStatus === 'pending' ? 'pending' : 'unavailable',
    };
  });
  updatedPosts.sort(
    (a, b) => (b.takenAt || 0) - (a.takenAt || 0) || a.shortcode.localeCompare(b.shortcode)
  );

  const verifiedPosts = updatedPosts.filter(
    (p): p is InstagramPulsePost & { viewCount: number } =>
      typeof p.viewCount === 'number' && p.viewCount > 0
  );
  const totalViews: number | null =
    verifiedPosts.length > 0 ? verifiedPosts.reduce((sum, p) => sum + p.viewCount, 0) : null;
  const avgViews = computeAverageViews(verifiedPosts.map((p) => p.viewCount));
  const totalLikes = updatedPosts.reduce((sum, p) => sum + (p.likeCount || 0), 0);
  const totalComments = updatedPosts.reduce((sum, p) => sum + (p.commentCount || 0), 0);
  const safeEng = computeSafeAggregateEngagementRate(updatedPosts, snapshot.followersCount);
  const avgEngagementRate = safeEng.rate ?? 0;

  return {
    ...snapshot,
    totalViews,
    avgViews,
    totalViewsDelta: totalViews !== null && totalViews > 0 ? snapshot.totalViewsDelta : 0,
    totalLikes,
    totalComments,
    avgEngagementRate,
    engagementRateBasis: safeEng.basis,
    engagementAnomalous: safeEng.anomalous,
    recentPosts: updatedPosts,
  };
}

export interface CachedEnrichedMetricEntry {
  shortcode: string;
  views: number | null;
  viewSource: 'scrapecreators_api' | 'brightdata_api' | 'apify_residential_proxy' | 'user_verified' | null;
  views_updated_at?: string | null;
  viewsFetchedAt: string | null;
  enrichmentStatus: 'pending' | 'enriched' | 'unavailable';
}

const PLACEHOLDER_IG_HANDLES = new Set(['mr', 'yourhandle', 'creator', 'handle', 'yourbrand']);

/**
 * Extracts a normalized Instagram username (without leading @) from a handle or profile URL,
 * returning '' for empty or generic placeholder handles.
 */
export function extractInstagramUsername(input?: string | null): string {
  const raw = typeof input === 'string' ? input.trim() : '';
  if (!raw) return '';
  let candidate = raw;
  const urlMatch = raw.match(/instagram\.com\/([A-Za-z0-9._]{2,35})/i);
  if (urlMatch?.[1]) {
    candidate = urlMatch[1];
  }
  const clean = candidate.replace(/^@+/, '').replace(/\/+$/, '').trim();
  if (!clean || !/^[A-Za-z0-9._]{2,35}$/.test(clean)) return '';
  if (PLACEHOLDER_IG_HANDLES.has(clean.toLowerCase())) return '';
  return clean;
}

/**
 * Builds a ready-to-render InstagramDailySnapshot from cached server DB posts
 * (returned by read-only `GET /api/instagram/videos/metrics?username=...`) so fresh
 * desktop sessions hydrate My Channel Pulse automatically with zero paid live scrapes.
 */
export function buildHydratedPulseSnapshotFromCachedPosts(
  handleOrUrl: string,
  profilePosts: readonly InstagramPulsePost[],
  metricsByShortcode: Record<string, CachedEnrichedMetricEntry> = {},
  options?: {
    manualVerifiedViews?: Record<string, number>;
    followersCount?: number;
    fullName?: string;
    profilePicUrl?: string;
    timelineWindow?: PulseTimelineWindow;
    nowMs?: number;
  }
): InstagramDailySnapshot | null {
  const username = extractInstagramUsername(handleOrUrl);
  const validPosts = (Array.isArray(profilePosts) ? profilePosts : []).filter(
    (p) => Boolean(p?.shortcode)
  );
  if (!username || validPosts.length === 0) return null;

  const nowMs = options?.nowMs ?? Date.now();
  const nowDate = new Date(nowMs);
  const yyyy = nowDate.getFullYear();
  const mm = String(nowDate.getMonth() + 1).padStart(2, '0');
  const dd = String(nowDate.getDate()).padStart(2, '0');
  const dateKey = `${yyyy}-${mm}-${dd}`;

  const enrichedPosts: InstagramPulsePost[] = validPosts.slice(0, 30).map((post) => {
    const cached = metricsByShortcode?.[post.shortcode];
    const cachedViews =
      cached && typeof cached.views === 'number' && cached.views > 0
        ? Math.round(cached.views)
        : null;
    const baseViews =
      typeof post.viewCount === 'number' && post.viewCount > 0 ? Math.round(post.viewCount) : null;
    const viewCount = baseViews ?? cachedViews;
    const viewSource: InstagramViewSource =
      viewCount !== null
        ? (post.viewSource && post.viewSource !== 'unavailable'
            ? post.viewSource
            : cached?.viewSource || 'brightdata_api')
        : 'unavailable';
    return {
      ...post,
      viewCount,
      viewSource,
      views_updated_at: post.views_updated_at ?? cached?.views_updated_at ?? cached?.viewsFetchedAt ?? null,
      viewsFetchedAt: post.viewsFetchedAt ?? cached?.viewsFetchedAt ?? cached?.views_updated_at ?? null,
      enrichmentStatus: viewCount !== null ? 'enriched' : post.enrichmentStatus || 'unavailable',
    };
  });

  const baseSnapshot: InstagramDailySnapshot = {
    dateKey,
    syncedAt: new Date(nowMs).toISOString(),
    username,
    fullName: options?.fullName?.trim() || `@${username}`,
    profileUrl: `https://www.instagram.com/${username}/`,
    profilePicUrl: options?.profilePicUrl || '',
    followersCount:
      typeof options?.followersCount === 'number' && Number.isFinite(options.followersCount)
        ? Math.max(0, Math.round(options.followersCount))
        : 0,
    postsCount: enrichedPosts.length,
    totalViews: null,
    totalLikes: 0,
    totalComments: 0,
    avgEngagementRate: 0,
    followersDelta: 0,
    totalViewsDelta: 0,
    totalLikesDelta: 0,
    syncedTimelineWindow: normalizePulseTimelineWindow(options?.timelineWindow),
    recentPosts: enrichedPosts,
  };

  return recalculateSnapshotMetrics(baseSnapshot, options?.manualVerifiedViews || {}, nowMs);
}

/**
 * Compactly sanitizes InstagramDailyPulseState for cloud workspace settings persistence
 * so fresh browser sessions immediately restore the latest Pulse snapshot.
 */
export function sanitizeInstagramPulseForCloud(
  raw: unknown
): InstagramDailyPulseState | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<InstagramDailyPulseState>;
  const manualViews: Record<string, number> = {};
  if (obj.manualVerifiedViews && typeof obj.manualVerifiedViews === 'object') {
    for (const [k, v] of Object.entries(obj.manualVerifiedViews)) {
      if (k.trim() && typeof v === 'number' && Number.isFinite(v) && v > 0) {
        manualViews[k.trim()] = Math.round(v);
      }
    }
  }
  const sanitizeSnap = (snap: unknown): InstagramDailySnapshot | null => {
    if (!snap || typeof snap !== 'object') return null;
    const s = snap as Partial<InstagramDailySnapshot>;
    const username = extractInstagramUsername(s.username || s.profileUrl);
    if (!username) return null;
    const posts = Array.isArray(s.recentPosts) ? s.recentPosts.slice(0, 30) : [];
    const normalized: InstagramDailySnapshot = {
      dateKey: typeof s.dateKey === 'string' && s.dateKey ? s.dateKey : new Date().toISOString().slice(0, 10),
      syncedAt: typeof s.syncedAt === 'string' && s.syncedAt ? s.syncedAt : new Date().toISOString(),
      username,
      fullName: typeof s.fullName === 'string' ? s.fullName.slice(0, 120) : `@${username}`,
      profileUrl: typeof s.profileUrl === 'string' && s.profileUrl ? s.profileUrl : `https://www.instagram.com/${username}/`,
      profilePicUrl: typeof s.profilePicUrl === 'string' ? s.profilePicUrl.slice(0, 600) : '',
      followersCount: typeof s.followersCount === 'number' && Number.isFinite(s.followersCount) ? Math.max(0, Math.round(s.followersCount)) : 0,
      postsCount: typeof s.postsCount === 'number' && Number.isFinite(s.postsCount) ? Math.max(0, Math.round(s.postsCount)) : posts.length,
      totalViews: typeof s.totalViews === 'number' && Number.isFinite(s.totalViews) && s.totalViews > 0 ? Math.round(s.totalViews) : null,
      totalLikes: typeof s.totalLikes === 'number' && Number.isFinite(s.totalLikes) ? Math.max(0, Math.round(s.totalLikes)) : 0,
      totalComments: typeof s.totalComments === 'number' && Number.isFinite(s.totalComments) ? Math.max(0, Math.round(s.totalComments)) : 0,
      avgEngagementRate: typeof s.avgEngagementRate === 'number' && Number.isFinite(s.avgEngagementRate) ? s.avgEngagementRate : 0,
      followersDelta: typeof s.followersDelta === 'number' && Number.isFinite(s.followersDelta) ? Math.round(s.followersDelta) : 0,
      totalViewsDelta: typeof s.totalViewsDelta === 'number' && Number.isFinite(s.totalViewsDelta) ? Math.round(s.totalViewsDelta) : 0,
      totalLikesDelta: typeof s.totalLikesDelta === 'number' && Number.isFinite(s.totalLikesDelta) ? Math.round(s.totalLikesDelta) : 0,
      ...(s.syncedTimelineWindow ? { syncedTimelineWindow: normalizePulseTimelineWindow(s.syncedTimelineWindow) } : {}),
      recentPosts: posts,
    };
    return recalculateSnapshotMetrics(normalized, manualViews);
  };

  const latestSnapshot = sanitizeSnap(obj.latestSnapshot);
  const history = Array.isArray(obj.history)
    ? obj.history
        .slice(0, 7)
        .map((h) => sanitizeSnap(h))
        .filter((h): h is InstagramDailySnapshot => Boolean(h))
    : [];

  const handle = typeof obj.instagramUrlOrHandle === 'string' ? obj.instagramUrlOrHandle.trim().slice(0, 240) : '';
  if (!latestSnapshot && !handle && history.length === 0) return null;

  return {
    instagramUrlOrHandle: handle || latestSnapshot?.profileUrl || '',
    autoSyncDaily: obj.autoSyncDaily !== false,
    timelineWindow: normalizePulseTimelineWindow(obj.timelineWindow),
    lastSyncedDateKey: typeof obj.lastSyncedDateKey === 'string' ? obj.lastSyncedDateKey : latestSnapshot?.dateKey || null,
    latestSnapshot,
    latestAnalysis: obj.latestAnalysis && typeof obj.latestAnalysis === 'object' ? obj.latestAnalysis : null,
    history,
    scheduledReminderIds: Array.isArray(obj.scheduledReminderIds) ? obj.scheduledReminderIds.slice(-80) : [],
    droppedSuggestionIds: Array.isArray(obj.droppedSuggestionIds) ? obj.droppedSuggestionIds.slice(-80) : [],
    manualVerifiedViews: manualViews,
  };
}

/**
 * Hydrates cached background-enriched view counts from `GET /api/instagram/videos/metrics`
 * into the active Pulse snapshot without triggering any live scraping.
 * Never overwrites an existing valid view count with 0 or null.
 */
export function mergeCachedEnrichedMetrics(
  prev: InstagramDailyPulseState,
  metricsByShortcode: Record<string, CachedEnrichedMetricEntry>,
  options?: {
    clearStalePending?: boolean;
    extraProfilePosts?: InstagramPulsePost[];
    fallbackUsername?: string;
  }
): InstagramDailyPulseState {
  const extraPosts = Array.isArray(options?.extraProfilePosts) ? options.extraProfilePosts : [];
  if (!prev.latestSnapshot) {
    const resolvedHandle =
      options?.fallbackUsername || extractInstagramUsername(prev.instagramUrlOrHandle);
    if (!resolvedHandle || extraPosts.length === 0) {
      return prev;
    }
    const hydratedSnap = buildHydratedPulseSnapshotFromCachedPosts(
      resolvedHandle,
      extraPosts,
      metricsByShortcode,
      {
        manualVerifiedViews: prev.manualVerifiedViews,
        timelineWindow: prev.timelineWindow,
      }
    );
    if (!hydratedSnap) return prev;
    return {
      ...prev,
      instagramUrlOrHandle: prev.instagramUrlOrHandle || hydratedSnap.profileUrl,
      lastSyncedDateKey: prev.lastSyncedDateKey || hydratedSnap.dateKey,
      latestSnapshot: hydratedSnap,
      history: prev.history.length > 0 ? prev.history : [hydratedSnap],
    };
  }
  const hasMetrics = Boolean(metricsByShortcode && Object.keys(metricsByShortcode).length > 0);
  if (!hasMetrics && extraPosts.length === 0 && !options?.clearStalePending) {
    return prev;
  }

  let changed = false;
  const extraByShortcode = new Map<string, InstagramPulsePost>();
  for (const ep of extraPosts) {
    if (ep?.shortcode) extraByShortcode.set(ep.shortcode, ep);
  }

  const nowMs = Date.now();
  const sevenDaysAgoSec = Math.floor(nowMs / 1000) - 7 * 86400;
  const basePosts = prev.latestSnapshot.recentPosts.map((post) => {
    const ep = extraByShortcode.get(post.shortcode);
    const resolvedTime = resolveAccurateInstagramPostTimestamp(
      post.shortcode,
      ep?.takenAt && ep.takenAt > 0 && ep.takenAt < (post.takenAt || Number.MAX_SAFE_INTEGER)
        ? ep.takenAt
        : post.takenAt,
      ep?.publishedLabel || post.publishedLabel,
      nowMs
    );
    const fixedIsPastWeek =
      resolvedTime.takenAt > 0 ? resolvedTime.takenAt >= sevenDaysAgoSec : Boolean(post.isPastWeek);
    if (
      resolvedTime.takenAt !== post.takenAt ||
      resolvedTime.publishedLabel !== post.publishedLabel ||
      fixedIsPastWeek !== post.isPastWeek ||
      (ep && ((!post.thumbnailUrl && ep.thumbnailUrl) || (!post.videoUrl && ep.videoUrl)))
    ) {
      changed = true;
      return {
        ...post,
        takenAt: resolvedTime.takenAt,
        publishedLabel: resolvedTime.publishedLabel,
        isPastWeek: fixedIsPastWeek,
        thumbnailUrl: post.thumbnailUrl || ep?.thumbnailUrl || '',
        videoUrl: post.videoUrl || ep?.videoUrl || '',
        likeCount: ep && ep.likeCount > post.likeCount ? ep.likeCount : post.likeCount,
        commentCount: ep && ep.commentCount > post.commentCount ? ep.commentCount : post.commentCount,
      };
    }
    return post;
  });

  const seenCodes = new Set(basePosts.map((p) => p.shortcode));
  for (const ep of extraPosts) {
    if (ep?.shortcode && !seenCodes.has(ep.shortcode)) {
      seenCodes.add(ep.shortcode);
      const resolvedTime = resolveAccurateInstagramPostTimestamp(
        ep.shortcode,
        ep.takenAt,
        ep.publishedLabel,
        nowMs
      );
      basePosts.push({
        ...ep,
        takenAt: resolvedTime.takenAt,
        publishedLabel: resolvedTime.publishedLabel,
        isPastWeek:
          resolvedTime.takenAt > 0
            ? resolvedTime.takenAt >= sevenDaysAgoSec
            : Boolean(ep.isPastWeek),
      });
      changed = true;
    }
  }

  const nextPosts = basePosts.map((post) => {
    const cached = metricsByShortcode?.[post.shortcode];
    if (!cached) {
      if (options?.clearStalePending && post.enrichmentStatus === 'pending') {
        changed = true;
        return {
          ...post,
          enrichmentStatus:
            typeof post.viewCount === 'number' && post.viewCount > 0
              ? ('enriched' as const)
              : ('unavailable' as const),
        };
      }
      return post;
    }
    // Never overwrite any existing valid positive view count with 0 or null
    if (
      typeof post.viewCount === 'number' &&
      post.viewCount > 0 &&
      (cached.views === null || cached.views <= 0)
    ) {
      if (post.enrichmentStatus !== 'enriched') {
        changed = true;
        return { ...post, enrichmentStatus: 'enriched' as const };
      }
      return post;
    }
    const nextViews = typeof cached.views === 'number' && cached.views > 0 ? Math.round(cached.views) : null;
    const nextSource: InstagramViewSource =
      nextViews !== null && cached.viewSource ? cached.viewSource : 'unavailable';
    const nextUpdatedAt = cached.views_updated_at ?? cached.viewsFetchedAt ?? null;
    const nextStatus =
      nextViews !== null
        ? ('enriched' as const)
        : options?.clearStalePending && cached.enrichmentStatus === 'pending'
          ? ('unavailable' as const)
          : cached.enrichmentStatus;
    if (
      post.viewCount !== nextViews ||
      post.viewSource !== nextSource ||
      post.viewsFetchedAt !== nextUpdatedAt ||
      post.enrichmentStatus !== nextStatus
    ) {
      changed = true;
      return {
        ...post,
        viewCount: nextViews,
        viewSource: nextSource,
        views_updated_at: nextUpdatedAt,
        viewsFetchedAt: nextUpdatedAt,
        enrichmentStatus: nextStatus,
      };
    }
    return post;
  });

  if (!changed) return prev;

  nextPosts.sort((a, b) => (b.takenAt || 0) - (a.takenAt || 0));

  const updatedSnap = recalculateSnapshotMetrics(
    { ...prev.latestSnapshot, recentPosts: nextPosts.slice(0, 30) },
    prev.manualVerifiedViews || {}
  );
  const nextHistory = (prev.history || []).map((snap, idx) =>
    idx === 0 && snap.dateKey === updatedSnap.dateKey ? updatedSnap : snap
  );

  return {
    ...prev,
    latestSnapshot: updatedSnap,
    history: nextHistory,
  };
}

/**
 * Parses compact human view inputs like "1450", "1,450", "12.4k", or "1.2M" into an exact integer.
 */
export function parseVerifiedViewsInput(raw: string): number | null {
  const cleaned = raw.trim().toLowerCase().replace(/,/g, '').replace(/\s+/g, '');
  if (!cleaned) return null;
  const match = cleaned.match(/^(\d+(?:\.\d+)?)([km])?$/);
  if (!match) return null;
  const num = Number(match[1]);
  if (!Number.isFinite(num) || num <= 0) return null;
  const suffix = match[2];
  if (suffix === 'm') return Math.round(num * 1_000_000);
  if (suffix === 'k') return Math.round(num * 1_000);
  return Math.round(num);
}

/**
 * Stores or clears a user-verified Instagram Insights view count for a specific Reel shortcode
 * and immediately recalculates snapshot totals & engagement rate.
 */
export function applyManualVerifiedViews(
  prev: InstagramDailyPulseState,
  shortcode: string,
  exactViews: number | null
): InstagramDailyPulseState {
  const nextManual: Record<string, number> = { ...(prev.manualVerifiedViews || {}) };
  if (typeof exactViews === 'number' && Number.isFinite(exactViews) && exactViews > 0) {
    nextManual[shortcode] = Math.round(exactViews);
  } else {
    delete nextManual[shortcode];
  }

  const nextLatest = prev.latestSnapshot
    ? recalculateSnapshotMetrics(prev.latestSnapshot, nextManual)
    : null;
  const nextHistory = (prev.history || []).map((snap, idx) =>
    idx === 0 && nextLatest && snap.dateKey === nextLatest.dateKey ? nextLatest : snap
  );

  return {
    ...prev,
    manualVerifiedViews: nextManual,
    latestSnapshot: nextLatest,
    history: nextHistory,
  };
}

export interface ImportedViewEntry {
  shortcode?: string;
  matchedTitle?: string;
  coverText?: string;
  gridIndex?: number;
  likeCount?: number;
  viewCount: number;
}

function tokenizeHeadline(text: string): string[] {
  const raw = (text || '').toLowerCase();
  const baseWords = raw
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !['the', 'and', 'for', 'your', 'with', 'all', 'this', 'that', 'you', 'are', 'out', 'day'].includes(w));
  const compactHyph = (raw.match(/[\p{L}\p{N}]+-[\p{L}\p{N}]+/gu) || []).map((m) => m.replace(/-/g, ''));
  return Array.from(new Set([...baseWords, ...compactHyph]));
}

/**
 * Matches extracted /reels/ grid or Likes->Views entries to tracked Instagram posts by:
 * 1) exact shortcode, 2) approximate likeCount, 3) coverText/matchedTitle keyword overlap,
 * and 4) top-left-to-bottom-right /reels/ gridIndex across video Reels.
 */
export function matchImportedViewEntriesToPosts(
  entries: ImportedViewEntry[],
  recentPosts: Array<Pick<InstagramPulsePost, 'shortcode' | 'title' | 'caption' | 'likeCount' | 'isVideo'>>
): Record<string, number> {
  const out: Record<string, number> = {};
  if (!Array.isArray(entries) || entries.length === 0) return out;
  const posts = recentPosts || [];
  const videoPosts = posts.filter((p) => p.isVideo !== false);
  const unassigned = [...posts];
  const takePost = (sc: string) => {
    const idx = unassigned.findIndex((p) => p.shortcode === sc);
    if (idx >= 0) unassigned.splice(idx, 1);
  };

  for (const ent of entries) {
    const cleanViews = Math.round(Number(ent?.viewCount || 0));
    if (!Number.isFinite(cleanViews) || cleanViews <= 0) continue;

    // 1. Exact shortcode match
    if (ent.shortcode) {
      const cleanCode = ent.shortcode.trim();
      const byCode = posts.find((p) => p.shortcode.toLowerCase() === cleanCode.toLowerCase());
      if (byCode) {
        out[byCode.shortcode] = cleanViews;
        takePost(byCode.shortcode);
        continue;
      }
      if (posts.length === 0) {
        out[cleanCode] = cleanViews;
        continue;
      }
    }

    // 2. Like-count match (from Likes -> Views modal)
    if (typeof ent.likeCount === 'number' && ent.likeCount > 0) {
      const byLikes = unassigned.find(
        (p) => Math.abs((p.likeCount || 0) - ent.likeCount!) <= Math.max(3, Math.round((p.likeCount || 0) * 0.02))
      );
      if (byLikes) {
        out[byLikes.shortcode] = cleanViews;
        takePost(byLikes.shortcode);
        continue;
      }
    }

    // 3. Thumbnail cover text or caption/title keyword match (from /reels/ grid)
    const hintText = [ent.coverText, ent.matchedTitle].filter(Boolean).join(' ').trim();
    if (hintText) {
      const needle = hintText.toLowerCase().slice(0, 28);
      const exactSub = unassigned.find(
        (p) =>
          needle.length >= 6 && (p.title.toLowerCase().includes(needle) || p.caption.toLowerCase().includes(needle))
      );
      if (exactSub) {
        out[exactSub.shortcode] = cleanViews;
        takePost(exactSub.shortcode);
        continue;
      }

      const hintTokens = tokenizeHeadline(hintText);
      if (hintTokens.length > 0) {
        let bestPost: (typeof unassigned)[number] | null = null;
        let bestScore = 0;
        for (const candidate of unassigned) {
          const candTokens = new Set(tokenizeHeadline(`${candidate.title} ${candidate.caption}`));
          const overlap = hintTokens.filter((tok) => candTokens.has(tok));
          const minRequired =
            hintTokens.length === 1 && hintTokens[0].length >= 4
              ? 1
              : Math.min(2, hintTokens.length);
          if (overlap.length >= minRequired && overlap.length > bestScore) {
            bestScore = overlap.length;
            bestPost = candidate;
          }
        }
        if (bestPost) {
          out[bestPost.shortcode] = cleanViews;
          takePost(bestPost.shortcode);
          continue;
        }
      }
    }

    // 4. Positional /reels/ gridIndex match (0-based top-left to bottom-right newest-first across video Reels only)
    if (
      typeof ent.gridIndex === 'number' &&
      Number.isInteger(ent.gridIndex) &&
      ent.gridIndex >= 0 &&
      ent.gridIndex < videoPosts.length
    ) {
      const target = videoPosts[ent.gridIndex];
      if (target && !out[target.shortcode]) {
        out[target.shortcode] = cleanViews;
        takePost(target.shortcode);
        continue;
      }
    }

    // Preserve explicit unknown shortcode only when no tracked posts matched
    if (ent.shortcode && /^[A-Za-z0-9_-]{5,32}$/.test(ent.shortcode.trim()) && posts.length === 0) {
      out[ent.shortcode.trim()] = cleanViews;
    }
  }

  return out;
}

/**
 * Deterministic parser for bulk-imported Reel views (Bookmarklet JSON `{ shortcode: count }`,
 * pasted lines like `DHvC_k6oX7V: 14.2K`, `/reels/` cover headline lines like
 * `Day 23/30 unlock all your S-Log3 dynamic range: 2,185`, or pure sequential `/reels/` grid counts).
 */
export function parseImportedViewsPayload(
  rawText: string,
  recentPosts: Array<Pick<InstagramPulsePost, 'shortcode' | 'title'> & { caption?: string; isVideo?: boolean }> = []
): Record<string, number> {
  const trimmed = (rawText || '').trim();
  const out: Record<string, number> = {};
  if (!trimmed) return out;

  const normalizeShortcode = (code: string): string | null => {
    const clean = code.trim();
    if (!/^[A-Za-z0-9_-]{5,32}$/.test(clean)) return null;
    if (recentPosts.length === 0) return clean;
    const match = recentPosts.find((p) => p.shortcode.toLowerCase() === clean.toLowerCase());
    return match ? match.shortcode : null;
  };

  // 1. Try JSON object `{ shortcode: viewCount }` or `{ posts: [{ shortcode, views }] }`
  const jsonStart = trimmed.indexOf('{');
  const arrayStart = trimmed.indexOf('[');
  if (jsonStart >= 0 || arrayStart >= 0) {
    try {
      const candidate =
        jsonStart >= 0 && (arrayStart < 0 || jsonStart < arrayStart)
          ? trimmed.slice(jsonStart, trimmed.lastIndexOf('}') + 1)
          : trimmed.slice(arrayStart, trimmed.lastIndexOf(']') + 1);
      const parsed = JSON.parse(candidate) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (!item || typeof item !== 'object') continue;
          const rec = item as Record<string, unknown>;
          const rawCode = String(rec.shortcode || rec.code || rec.id || '');
          const sc = normalizeShortcode(rawCode);
          const cnt =
            typeof rec.views === 'number'
              ? Math.round(rec.views)
              : typeof rec.viewCount === 'number'
                ? Math.round(rec.viewCount)
                : parseVerifiedViewsInput(String(rec.views ?? rec.viewCount ?? ''));
          if (sc && cnt && cnt > 0) out[sc] = cnt;
        }
      } else if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        const nested = Array.isArray(obj.posts) ? obj.posts : Array.isArray(obj.matches) ? obj.matches : null;
        if (nested) {
          for (const item of nested) {
            if (!item || typeof item !== 'object') continue;
            const rec = item as Record<string, unknown>;
            const sc = normalizeShortcode(String(rec.shortcode || rec.code || ''));
            const cnt =
              typeof rec.views === 'number'
                ? Math.round(rec.views)
                : typeof rec.viewCount === 'number'
                  ? Math.round(rec.viewCount)
                  : parseVerifiedViewsInput(String(rec.views ?? rec.viewCount ?? ''));
            if (sc && cnt && cnt > 0) out[sc] = cnt;
          }
        } else {
          for (const [k, v] of Object.entries(obj)) {
            const sc = normalizeShortcode(k);
            const cnt = typeof v === 'number' ? Math.round(v) : parseVerifiedViewsInput(String(v ?? ''));
            if (sc && cnt && cnt > 0) out[sc] = cnt;
          }
        }
      }
      if (Object.keys(out).length > 0) return out;
    } catch {
      // Fall through to line-by-line matching
    }
  }

  // 2. Line-by-line shortcode OR title/cover-text matching (`https://instagram.com/reel/ABC/ 14.2K views`,
  //    `ABC: 8,400 plays`, or `Unlock all your S-Log3 dynamic range: 2,185`)
  const extractCountFromSegment = (seg: string): number | null => {
    const labeled = seg.match(/([0-9][0-9.,]*\s*[kKmM]?)\s*(?:views?|plays?|vizion[aă]ri)\b/i);
    if (labeled?.[1]) {
      const parsed = parseVerifiedViewsInput(labeled[1]);
      if (parsed && parsed > 0) return parsed;
    }
    const trailing = seg.match(/([0-9][0-9.,]*\s*[kKmM]?)\s*$/);
    if (trailing?.[1]) {
      const parsed = parseVerifiedViewsInput(trailing[1]);
      if (parsed && parsed > 0) return parsed;
    }
    const bare = seg.match(/\b([0-9][0-9.,]*\s*[kKmM]?)\b/);
    if (bare?.[1]) {
      const parsed = parseVerifiedViewsInput(bare[1]);
      if (parsed && parsed > 0) return parsed;
    }
    return null;
  };

  const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const pureNumericCounts: number[] = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    let matchedByCode = false;
    for (const post of recentPosts) {
      if (line.includes(post.shortcode)) {
        const afterCode = line
          .slice(line.indexOf(post.shortcode) + post.shortcode.length)
          .replace(/^[/\s:—-]+/, '');
        const cnt = extractCountFromSegment(afterCode) ?? extractCountFromSegment(line);
        if (cnt && cnt > 0) {
          out[post.shortcode] = cnt;
          matchedByCode = true;
        }
      }
    }
    if (matchedByCode || recentPosts.length === 0) continue;

    // Collect pure count lines (e.g. copied straight from /reels/ grid: "372", "519", "2,185", "58.2K")
    const pureLineMatch = line.match(/^([0-9][0-9.,]*\s*[kKmM]?)(?:\s*(?:views?|plays?|vizion[aă]ri))?$/i);
    if (pureLineMatch?.[1]) {
      const parsedPure = parseVerifiedViewsInput(pureLineMatch[1]);
      if (parsedPure && parsedPure > 0) {
        pureNumericCounts.push(parsedPure);
      }
      continue;
    }

    // Try matching by trailing OR leading view count + headline/caption token overlap
    let countVal: number | null = null;
    let strippedHint = '';

    const trailingLabeled = line.match(/^(.*?)[\s:—–=-]+([0-9][0-9.,]*\s*[kKmM]?)\s*(?:views?|plays?|vizion[aă]ri)?[.!]?\s*$/i);
    const leadingLabeled = line.match(/^([0-9][0-9.,]*\s*[kKmM]?)\s*(?:views?|plays?|vizion[aă]ri)?[\s:—–=-]+(.+)$/i);
    if (trailingLabeled && trailingLabeled[1].trim().length >= 4) {
      const parsed = parseVerifiedViewsInput(trailingLabeled[2]);
      if (parsed && parsed > 0) {
        countVal = parsed;
        strippedHint = trailingLabeled[1].trim();
      }
    }
    if (!countVal && leadingLabeled && leadingLabeled[2].trim().length >= 4) {
      const parsed = parseVerifiedViewsInput(leadingLabeled[1]);
      if (parsed && parsed > 0) {
        countVal = parsed;
        strippedHint = leadingLabeled[2].trim();
      }
    }
    // Also support Instagram /reels/ copy-paste where title sits on line[idx] and pure count sits on line[idx + 1]
    if (!countVal && idx + 1 < lines.length && /^[0-9][0-9.,]*\s*[kKmM]?(?:\s*(?:views?|plays?|vizion[aă]ri))?$/i.test(lines[idx + 1])) {
      const parsed = parseVerifiedViewsInput(lines[idx + 1]);
      if (parsed && parsed > 0 && line.length >= 4) {
        countVal = parsed;
        strippedHint = line;
        idx += 1;
      }
    }

    if (countVal && countVal > 0 && strippedHint.length >= 4) {
      const matched = matchImportedViewEntriesToPosts(
        [{ coverText: strippedHint, viewCount: countVal }],
        recentPosts.map((p) => ({
          shortcode: p.shortcode,
          title: p.title,
          caption: p.caption || '',
          likeCount: 0,
          isVideo: p.isVideo !== false,
        }))
      );
      for (const [sc, views] of Object.entries(matched)) {
        if (!out[sc]) out[sc] = views;
      }
    }
  }

  // 3. If user pasted sequential pure /reels/ grid view counts (top-left to bottom-right), assign to video Reels in order
  if (Object.keys(out).length === 0 && pureNumericCounts.length > 0 && recentPosts.length > 0) {
    const videoOnly = recentPosts.filter((p) => p.isVideo !== false);
    pureNumericCounts.slice(0, videoOnly.length).forEach((cnt, idx) => {
      const target = videoOnly[idx];
      if (target) out[target.shortcode] = cnt;
    });
  }

  return out;
}

/**
 * Applies multiple imported/verified Reel view counts atomically and refreshes Pulse snapshot KPIs.
 */
export function applyBulkVerifiedViews(
  prev: InstagramDailyPulseState,
  matchedViews: Record<string, number>
): InstagramDailyPulseState {
  const nextManual: Record<string, number> = { ...(prev.manualVerifiedViews || {}) };
  let appliedAny = false;
  for (const [shortcode, rawVal] of Object.entries(matchedViews || {})) {
    const val = Math.round(Number(rawVal) || 0);
    if (shortcode.trim() && Number.isFinite(val) && val > 0) {
      nextManual[shortcode.trim()] = val;
      appliedAny = true;
    }
  }
  if (!appliedAny) return prev;

  const nextLatest = prev.latestSnapshot
    ? recalculateSnapshotMetrics(prev.latestSnapshot, nextManual)
    : null;
  const nextHistory = (prev.history || []).map((snap, idx) =>
    idx === 0 && nextLatest && snap.dateKey === nextLatest.dateKey ? nextLatest : snap
  );

  return {
    ...prev,
    manualVerifiedViews: nextManual,
    latestSnapshot: nextLatest,
    history: nextHistory,
  };
}

export function getInstagramPulseStorageKey(
  userId?: string | null,
  profileId?: string | null
): string {
  const scope = getActiveStorageScope();
  const uid = userId !== undefined ? userId : scope.userId;
  const pid = profileId !== undefined ? profileId : scope.profileId;
  if (uid) {
    return buildProfileStorageKey(uid, pid, 'ig_daily_pulse');
  }
  return LS_INSTAGRAM_DAILY_PULSE;
}

export function loadInstagramPulseState(
  defaultHandle = '',
  userId?: string | null,
  profileId?: string | null
): InstagramDailyPulseState {
  try {
    const key = getInstagramPulseStorageKey(userId, profileId);
    const raw = localStorage.getItem(key);
    if (!raw) return createDefaultInstagramPulseState(defaultHandle);
    const parsed = JSON.parse(raw) as Partial<InstagramDailyPulseState>;
    const normalizedStoredHandle =
      parsed.instagramUrlOrHandle && /revenco\.film/i.test(parsed.instagramUrlOrHandle) && !parsed.latestSnapshot
        ? defaultHandle
        : parsed.instagramUrlOrHandle ?? defaultHandle;
    const manualViews: Record<string, number> =
      parsed.manualVerifiedViews && typeof parsed.manualVerifiedViews === 'object'
        ? parsed.manualVerifiedViews
        : {};
    const sanitizedLatest = parsed.latestSnapshot
      ? recalculateSnapshotMetrics(parsed.latestSnapshot, manualViews)
      : null;
    const sanitizedHistory = Array.isArray(parsed.history)
      ? parsed.history.slice(0, 30).map((snap) => recalculateSnapshotMetrics(snap, manualViews))
      : [];
    return {
      ...createDefaultInstagramPulseState(defaultHandle),
      ...parsed,
      timelineWindow: normalizePulseTimelineWindow(parsed.timelineWindow),
      instagramUrlOrHandle: normalizedStoredHandle,
      manualVerifiedViews: manualViews,
      latestSnapshot: sanitizedLatest,
      history: sanitizedHistory,
      scheduledReminderIds: Array.isArray(parsed.scheduledReminderIds) ? parsed.scheduledReminderIds : [],
      droppedSuggestionIds: Array.isArray(parsed.droppedSuggestionIds) ? parsed.droppedSuggestionIds : [],
    };
  } catch {
    return createDefaultInstagramPulseState(defaultHandle);
  }
}

export function saveInstagramPulseState(
  state: InstagramDailyPulseState,
  userId?: string | null,
  profileId?: string | null
): void {
  try {
    const key = getInstagramPulseStorageKey(userId, profileId);
    const trimmed: InstagramDailyPulseState = {
      ...state,
      history: (state.history || []).slice(0, 30),
      scheduledReminderIds: (state.scheduledReminderIds || []).slice(-120),
      droppedSuggestionIds: (state.droppedSuggestionIds || []).slice(-120),
    };
    localStorage.setItem(key, JSON.stringify(trimmed));
  } catch {
    // ignore quota errors
  }
}

export function extractSharedInstagramHandle(
  brands: BrandProfile[],
  activeBrandId?: string | null
): string {
  const PLACEHOLDER_HANDLES = new Set(['mr', 'yourhandle', 'creator', 'handle', 'yourbrand']);
  const active = brands.find((b) => b.id === activeBrandId) || brands[0];
  const fromSocial = active?.socialLinks?.instagram?.trim();
  if (
    fromSocial &&
    /instagram\.com\/[A-Za-z0-9._]{2,}/i.test(fromSocial) &&
    !/instagram\.com\/(mr|yourhandle|creator|handle|yourbrand)\/?$/i.test(fromSocial)
  ) {
    return fromSocial;
  }
  const handle = active?.handle?.trim().replace(/^@/, '');
  if (handle && !PLACEHOLDER_HANDLES.has(handle.toLowerCase()) && /^[A-Za-z0-9._]{3,35}$/.test(handle)) {
    return `https://www.instagram.com/${handle}/`;
  }
  return '';
}

export function shouldRunDailyInstagramPulse(
  state: Pick<InstagramDailyPulseState, 'autoSyncDaily' | 'lastSyncedDateKey'> & {
    latestSnapshot?: Pick<InstagramDailySnapshot, 'totalViews' | 'recentPosts'> | null;
  },
  todayDateKey: string
): boolean {
  if (!state.autoSyncDaily) return false;
  if (!todayDateKey || !/^\d{4}-\d{2}-\d{2}$/.test(todayDateKey)) return false;
  if (state.lastSyncedDateKey !== todayDateKey) return true;
  return false;
}

export function mergeDailyPulseResult(
  prev: InstagramDailyPulseState,
  snapshot: InstagramDailySnapshot,
  analysis: InstagramPulseAnalysis
): InstagramDailyPulseState {
  const manualViews = prev.manualVerifiedViews || {};
  const prevPostsByShortcode = new Map(
    (prev.latestSnapshot?.recentPosts || []).map((p) => [p.shortcode, p])
  );
  const mergedIncomingPosts = (snapshot.recentPosts || []).map((post) => {
    const prevPost = prevPostsByShortcode.get(post.shortcode);
    const preservedContext = prevPost
      ? {
          ...(prevPost.id && !post.id ? { id: prevPost.id } : {}),
          ...(prevPost.permalink && !post.permalink ? { permalink: prevPost.permalink } : {}),
          ...(prevPost.thumbnail_url && !post.thumbnail_url
            ? { thumbnail_url: prevPost.thumbnail_url }
            : {}),
          ...(prevPost.media_url && !post.media_url ? { media_url: prevPost.media_url } : {}),
          ...(prevPost.timestamp && !post.timestamp ? { timestamp: prevPost.timestamp } : {}),
          ...(prevPost.customTitle ? { customTitle: prevPost.customTitle } : {}),
          ...(prevPost.aiTopicTitle ? { aiTopicTitle: prevPost.aiTopicTitle } : {}),
          ...(prevPost.linkedScriptId ? { linkedScriptId: prevPost.linkedScriptId } : {}),
          ...(prevPost.attachedAnalysisId
            ? { attachedAnalysisId: prevPost.attachedAnalysisId }
            : {}),
          ...(prevPost.attachedTranscript
            ? { attachedTranscript: prevPost.attachedTranscript }
            : {}),
          ...(prevPost.attachedHookSummary
            ? { attachedHookSummary: prevPost.attachedHookSummary }
            : {}),
          ...(prevPost.contextSource ? { contextSource: prevPost.contextSource } : {}),
          ...(prevPost.contextUpdatedAt ? { contextUpdatedAt: prevPost.contextUpdatedAt } : {}),
        }
      : {};

    if (typeof post.viewCount === 'number' && post.viewCount > 0) {
      return {
        ...preservedContext,
        ...post,
        ...preservedContext,
        caption: post.caption || prevPost?.caption || '',
        thumbnailUrl: post.thumbnailUrl || prevPost?.thumbnailUrl || '',
        videoUrl: post.videoUrl || prevPost?.videoUrl || '',
      };
    }
    if (prevPost && typeof prevPost.viewCount === 'number' && prevPost.viewCount > 0) {
      return {
        ...post,
        ...preservedContext,
        caption: post.caption || prevPost.caption || '',
        thumbnailUrl: post.thumbnailUrl || prevPost.thumbnailUrl || '',
        videoUrl: post.videoUrl || prevPost.videoUrl || '',
        viewCount: prevPost.viewCount,
        viewSource: prevPost.viewSource || 'brightdata_api',
        views_updated_at: prevPost.views_updated_at ?? prevPost.viewsFetchedAt ?? null,
        viewsFetchedAt: prevPost.viewsFetchedAt ?? prevPost.views_updated_at ?? null,
        enrichmentStatus: 'enriched' as const,
      };
    }
    return {
      ...post,
      ...preservedContext,
      caption: post.caption || prevPost?.caption || '',
      thumbnailUrl: post.thumbnailUrl || prevPost?.thumbnailUrl || '',
      videoUrl: post.videoUrl || prevPost?.videoUrl || '',
    };
  });

  const calibratedSnapshot = recalculateSnapshotMetrics(
    { ...snapshot, recentPosts: mergedIncomingPosts },
    manualViews
  );
  const filteredHistory = prev.history.filter(
    (h) =>
      !(
        h.dateKey === calibratedSnapshot.dateKey &&
        h.username.toLowerCase() === calibratedSnapshot.username.toLowerCase()
      )
  );
  const nextHistory = [calibratedSnapshot, ...filteredHistory].slice(0, 30);
  return {
    ...prev,
    instagramUrlOrHandle: calibratedSnapshot.profileUrl || prev.instagramUrlOrHandle,
    lastSyncedDateKey: calibratedSnapshot.dateKey,
    latestSnapshot: calibratedSnapshot,
    latestAnalysis: analysis,
    history: nextHistory,
  };
}

/**
 * Applies attached context (linked script, video analysis, or manual hook summary + custom title)
 * to matching Reel posts inside latestSnapshot and history, preserving case-sensitive shortcodes.
 */
export function applyReelContextToPulseState(
  prev: InstagramDailyPulseState,
  record: InstagramReelContextRecord
): InstagramDailyPulseState {
  const targetCode = (record.shortcode || '').trim();
  if (!targetCode) return prev;
  const targetLower = targetCode.toLowerCase();

  const patchPost = (post: InstagramPulsePost): InstagramPulsePost => {
    if (post.shortcode !== targetCode && post.shortcode.toLowerCase() !== targetLower) {
      return post;
    }
    return {
      ...post,
      ...(record.reelId ? { id: record.reelId } : {}),
      ...(record.permalink ? { permalink: record.permalink, url: post.url || record.permalink } : {}),
      ...(record.caption && !post.caption ? { caption: record.caption } : {}),
      ...(record.thumbnailUrl && !post.thumbnailUrl
        ? { thumbnailUrl: record.thumbnailUrl, thumbnail_url: record.thumbnailUrl }
        : {}),
      ...(record.mediaUrl && !post.videoUrl
        ? { videoUrl: record.mediaUrl, media_url: record.mediaUrl }
        : {}),
      ...(record.timestamp && !post.timestamp ? { timestamp: record.timestamp } : {}),
      customTitle: record.customTitle || post.customTitle || '',
      aiTopicTitle: record.aiTopicTitle || post.aiTopicTitle || '',
      linkedScriptId: record.linkedScriptId || post.linkedScriptId || '',
      attachedAnalysisId: record.attachedAnalysisId || post.attachedAnalysisId || '',
      attachedTranscript: record.attachedTranscript || post.attachedTranscript || '',
      attachedHookSummary: record.attachedHookSummary || post.attachedHookSummary || '',
      contextSource:
        record.contextSource && record.contextSource !== 'none'
          ? record.contextSource
          : post.contextSource,
      contextUpdatedAt: record.updatedAt || new Date().toISOString(),
    };
  };

  const patchSnapshot = (snap: InstagramDailySnapshot): InstagramDailySnapshot => ({
    ...snap,
    recentPosts: (snap.recentPosts || []).map(patchPost),
  });

  return {
    ...prev,
    latestSnapshot: prev.latestSnapshot ? patchSnapshot(prev.latestSnapshot) : null,
    history: (prev.history || []).map(patchSnapshot),
  };
}

/**
 * Hydrates Firestore-persisted Reel context records into the active Instagram Pulse state
 * without mutating unrelated fields or creating unnecessary state updates.
 */
export function mergeCloudReelContextsIntoPulseState(
  prev: InstagramDailyPulseState,
  records: readonly InstagramReelContextRecord[]
): InstagramDailyPulseState {
  if (!prev.latestSnapshot || !Array.isArray(records) || records.length === 0) {
    return prev;
  }

  const byExact = new Map<string, InstagramReelContextRecord>();
  const byLower = new Map<string, InstagramReelContextRecord>();
  for (const r of records) {
    if (!r?.shortcode) continue;
    byExact.set(r.shortcode, r);
    byLower.set(r.shortcode.toLowerCase(), r);
  }

  let changed = false;
  const mergePost = (post: InstagramPulsePost): InstagramPulsePost => {
    const rec = byExact.get(post.shortcode) || byLower.get(post.shortcode.toLowerCase());
    if (!rec) return post;
    const nextCustomTitle = rec.customTitle || post.customTitle || '';
    const nextAiTopicTitle = rec.aiTopicTitle || post.aiTopicTitle || '';
    const nextLinkedScriptId = rec.linkedScriptId || post.linkedScriptId || '';
    const nextAnalysisId = rec.attachedAnalysisId || post.attachedAnalysisId || '';
    const nextTranscript = rec.attachedTranscript || post.attachedTranscript || '';
    const nextSummary = rec.attachedHookSummary || post.attachedHookSummary || '';
    const nextPermalink = post.permalink || rec.permalink || '';
    const nextThumb = post.thumbnailUrl || rec.thumbnailUrl || '';
    const nextSource =
      rec.contextSource && rec.contextSource !== 'none' ? rec.contextSource : post.contextSource;

    if (
      nextCustomTitle === (post.customTitle || '') &&
      nextAiTopicTitle === (post.aiTopicTitle || '') &&
      nextLinkedScriptId === (post.linkedScriptId || '') &&
      nextAnalysisId === (post.attachedAnalysisId || '') &&
      nextTranscript === (post.attachedTranscript || '') &&
      nextSummary === (post.attachedHookSummary || '') &&
      nextPermalink === (post.permalink || '') &&
      nextThumb === (post.thumbnailUrl || '') &&
      nextSource === post.contextSource
    ) {
      return post;
    }

    changed = true;
    return {
      ...post,
      ...(rec.reelId && !post.id ? { id: rec.reelId } : {}),
      ...(nextPermalink ? { permalink: nextPermalink } : {}),
      ...(nextThumb ? { thumbnailUrl: nextThumb, thumbnail_url: nextThumb } : {}),
      ...(rec.mediaUrl && !post.videoUrl ? { videoUrl: rec.mediaUrl, media_url: rec.mediaUrl } : {}),
      ...(rec.timestamp && !post.timestamp ? { timestamp: rec.timestamp } : {}),
      ...(rec.caption && !post.caption ? { caption: rec.caption } : {}),
      customTitle: nextCustomTitle,
      aiTopicTitle: nextAiTopicTitle,
      linkedScriptId: nextLinkedScriptId,
      attachedAnalysisId: nextAnalysisId,
      attachedTranscript: nextTranscript,
      attachedHookSummary: nextSummary,
      contextSource: nextSource,
      contextUpdatedAt: rec.updatedAt || post.contextUpdatedAt,
    };
  };

  const nextLatest: InstagramDailySnapshot = {
    ...prev.latestSnapshot,
    recentPosts: (prev.latestSnapshot.recentPosts || []).map(mergePost),
  };

  if (!changed) return prev;

  return {
    ...prev,
    latestSnapshot: nextLatest,
    history: (prev.history || []).map((snap) => ({
      ...snap,
      recentPosts: (snap.recentPosts || []).map(mergePost),
    })),
  };
}

/**
 * Detects broken legacy Instagram items created before real Instagram discovery,
 * where a YouTube Shorts ID was wrapped into a fake `instagram.com/reel/{ytId}` URL
 * or paired with a `youtube.com` previewVideoUrl / `i.ytimg.com` thumbnail.
 */
export function isBrokenLegacyFakeInstagramItem(
  item: Pick<ReferenceVideoItem, 'platform' | 'sourceUrl' | 'previewVideoUrl' | 'thumbnailUrl'>
): boolean {
  if (item.platform !== 'instagram') return false;
  const src = (item.sourceUrl || '').trim();
  const prev = (item.previewVideoUrl || '').trim();
  const thumb = (item.thumbnailUrl || '').trim();

  if (prev && /youtu\.?be/i.test(prev)) return true;
  if (thumb && /ytimg\.com/i.test(thumb)) return true;
  if (!src || !/instagram\.com\//i.test(src)) return true;
  if (/grounding-api-redirect/i.test(src)) return true;
  // Must point to an individual Reel or Post (/reel/CODE, /reels/CODE, /p/CODE) — reject bare profile URLs
  if (!/instagram\.com\/(?:[^/?#]+\/)?(?:reel|reels|p)\/[A-Za-z0-9_-]{5,32}/i.test(src)) {
    return true;
  }
  // Legacy fake URLs had bare `instagram.com/reel/{11-char-yt-id}/` starting with a lowercase letter
  // (real Instagram Reel shortcodes start with uppercase B/C/D)
  if (/^https?:\/\/(?:www\.)?instagram\.com\/reel\/[a-z][A-Za-z0-9_-]{10}\/?$/.test(src)) {
    return true;
  }
  return false;
}

export function buildBoardNodeFromInstagramSuggestion(
  suggestion: InstagramBoardSuggestion,
  index: number,
  origin: { x: number; y: number }
): AiBoardNode {
  const now = new Date().toISOString();
  const bodyLines = [
    suggestion.hook ? `Opening Hook: "${suggestion.hook}"` : '',
    suggestion.content,
    suggestion.whyItWorks ? `Why It Works: ${suggestion.whyItWorks}` : '',
    `Target Group: ${suggestion.targetGroup}`,
  ].filter(Boolean);

  return {
    id: `node-ig-sug-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
    kind: 'note',
    title: suggestion.title,
    x: origin.x + (index % 2) * 320,
    y: origin.y + Math.floor(index / 2) * 230,
    width: 300,
    height: 215,
    zIndex: 5 + index,
    accentColor: '#38bdf8',
    platform: 'instagram',
    content: bodyLines.join('\n\n'),
    highlights: suggestion.highlights.slice(0, 4),
    createdAt: now,
    updatedAt: now,
  };
}

export function computeCompressionRatioStats(originalBytes: number, compressedBytes: number): {
  savedPercent: number;
  originalLabel: string;
  compressedLabel: string;
  badgeText: string;
} {
  const safeOrig = Math.max(1, Number(originalBytes) || 1);
  const safeComp = Math.max(0, Number(compressedBytes) || 0);
  const savedPercent = Math.max(
    0,
    Math.min(99.9, Number((((safeOrig - safeComp) / safeOrig) * 100).toFixed(1)))
  );
  const fmt = (b: number): string => {
    if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
    if (b >= 1024) return `${Math.round(b / 1024)} KB`;
    return `${Math.round(b)} B`;
  };
  const originalLabel = fmt(safeOrig);
  const compressedLabel = fmt(safeComp);
  return {
    savedPercent,
    originalLabel,
    compressedLabel,
    badgeText: `${originalLabel} → ${compressedLabel} (${savedPercent}% smaller)`,
  };
}
