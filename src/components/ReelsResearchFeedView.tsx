import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { lazyWithRetry } from '../utils/chunkLoadRecovery';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  Check,
  Clock,
  Compass,
  Film,
  Globe,
  Link2,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  ThumbsUp,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  buildTrackedHandleSet,
  isCreatorTracked,
  normalizeInstagramHandle,
} from '../utils/trackedChannelIntelligence';
import { TRACKED_CHANNELS_SYNC_EVENT } from './TrackedChannelsIntelligenceView';
import { aiFetch } from '../utils/aiClientUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { getUiLanguageMeta } from '../i18n/supportedLanguages';
import { getLocalizedNicheLabel, translateNicheFromActiveLanguage } from '../i18n/nicheLabels';
import { useBillingWallet } from '../contexts/BillingWalletContext';
import { PUBLIC_PLANS, formatEurCents } from '../utils/publicPricingCatalog';
import { emitEcosystemEvent } from '../utils/ecosystemBus';
import {
  extractVaultCategories,
  filterVaultReels,
  normalizeVaultAnalysisStatus,
} from '../utils/vaultAnalysisUtils';
import { getProxiedImageUrl } from '../utils/mediaProxy';
import {
  cancelAllPrewarms,
  releasePrewarmedVideoElement,
} from '../utils/videoPrewarmer';
import { sanitizeForYouNicheSubtitle } from '../utils/reelToScriptDraft';
import { OverlayPortal } from './OverlayPortal';
const ReelNativePlayerModal = lazyWithRetry(() =>
  import('./ReelNativePlayerModal').then((m) => ({ default: m.ReelNativePlayerModal }))
);
import { VideoRadarFiltersSheet } from './VideoRadarFiltersSheet';
import {
  VIDEO_RADAR_CARD_SHELL_CLASS,
  VIDEO_RADAR_FOOTER_CLASS,
  VideoRadarCard,
} from './VideoRadarCard';
import { preloadUpcomingRadarThumbnails } from '../utils/videoRadarThumbCache';
import {
  normalizeExcludeVideoIds,
  recordClientSeenVideoIds,
  toCanonicalVideoIdKey,
  VIDEO_RADAR_SEEN_MAX_IDS,
} from '../utils/videoRadarSeenHistory';
import type { ReelInteractionType } from '../utils/freshMixUtils';
import {
  createInitialUniversalLaneState,
  detectUniversalSearchIntent,
  type UniversalSearchCreatorMatch,
  type UniversalSearchLane,
  type UniversalSearchLaneState,
  type UniversalSearchScope,
} from '../utils/universalSearchUtils';
import {
  canAutoTriggerSearchLoadMore,
  extractRecentCreatorHandles,
  filterReelsBySearchInput,
  buildBatchEnterDelayMap,
  formatSearchSourceBannerText,
  getVideoRadarGridClass,
  mergeDeduplicatedReels,
  parseNumericMinViews,
  resolveBatchEmptyReason,
  shouldAutoPausePlayingCard,
  shouldRenderVideoRadarSkeletons,
  toSearchApiSortParam,
  type VideoRadarEmptyReason,
  type VideoRadarMode,
} from '../utils/videoRadarStateUtils';
import {
  canObserverTriggerLoadMore,
  createInitialAutoScrollGuardState,
  mergeIncomingBatchWithRelaxFallback,
  OBSERVER_LOAD_MORE_COOLDOWN_MS,
  resolveAfterLoadMoreOutcome,
  type AutoScrollGuardState,
} from '../utils/videoRadarScrollGuard';
import {
  formatCompactMetric,
  formatEngagementPercent,
  formatOutlierMultiplier,
  formatRelativeReelAge,
  getSafeR2MediaUrl,
  getSafeStreamProxyUrl,
  isTrendOnlyOutlier,
  normalizeNicheKey,
  type DissectReelPayload,
  type GlobalCreatorItem,
  type GlobalReelItem,
  type RadarTasteSummary,
  type ReelWorkspaceTransferPayload,
  type ReelsFeedSortOption,
  type ReelsFeedTabOption,
  type UserRadarStatusPayload,
} from '../types/reelsFeed';
import {
  getVideoRadarFormatMeta,
  VIDEO_RADAR_FORMATS,
  getLocalizedVideoRadarFormats,
  type VideoRadarFormatFilter,
} from '../utils/videoRadarFormats';

import { buildProfileStorageKey } from '../utils/scopedStorage';
import {
  subscribeAgentUiCommand,
  subscribeEcosystemEvent,
  updateLiveWorkspaceState,
} from '../utils/ecosystemBus';
import { computeRadarNicheSignature } from '../utils/videoRadarNicheUtils';
import {
  CREATOR_ON_CAMERA_PERSONA_OPTIONS,
  normalizeCreatorOnCameraPersona,
  type CreatorOnCameraPersona,
  type CreatorProfileRadarSnapshot,
} from '../types/creatorPersonalization';
import {
  VideoRadarPrefetchController,
  type LoadedFeedBatch,
} from '../utils/videoRadarPrefetchController';
import {
  computeSlidingCardWindow,
  resolveVideoRadarColumnCount,
  VideoRadarScopeCoordinator,
  type VideoRadarScope,
} from '../utils/videoRadarFeedState';
import {
  collectSeenShortcodesForFreshReset,
  computeVideoRadarFallbackRowHeightPx,
  shouldShowBackToTopPill,
  VIDEO_RADAR_BACK_TO_TOP_THRESHOLD_PX,
  VIDEO_RADAR_DESKTOP_ROW_GAP_PX,
  VIDEO_RADAR_MOBILE_ROW_GAP_PX,
} from '../utils/videoRadarScrollUtils';
import {
  areVideoRadarFiltersEqual,
  countActiveVideoRadarFilters,
  createDefaultVideoRadarFilterSnapshot,
  DEFAULT_VIDEO_RADAR_MIN_VIEWS,
  hasNonDefaultVideoRadarFilters,
  RADAR_SCOPE_OPTIONS,
  type VideoRadarFilterSnapshot,
} from '../utils/videoRadarFilterDraftUtils';
import {
  appendRadarSessionQueueItems,
  buildRadarQueueKey,
  flushPendingRadarMarkSeen,
  getRadarQueueExcludeIds,
  getRadarQueueViewedIds,
  markRadarShortcodeViewed,
  resetRadarSessionQueueKey,
  resumeRadarSessionQueue,
  setActiveRadarQueueContext,
  setRadarSessionQueueItems,
  shouldTriggerMidQueuePrefetch,
} from '../services/radar/radarSessionQueue';
import { createRadarFlushScheduler } from '../utils/radarFlushScheduler';
import {
  buildVideoRadarDeckKey,
  clearDeckSnapshot,
  loadDeckSnapshot,
  markReelSeen,
  removeReelFromDeck,
  saveDeckSnapshot,
  updateDeckScrollTop,
  type VideoRadarDeckFilters,
} from '../utils/videoRadarSessionDeck';
import {
  FeedMemoryDrawer,
  type FeedMemoryAddCategory,
  type FeedMemoryCategory,
  type FeedMemoryDrawerState,
} from './FeedMemoryDrawer';

const FEED_PAGE_SIZE = 16;
const SEARCH_PAGE_SIZE = 20;
const DEFAULT_CARD_ROW_HEIGHT_PX = 660;

function createFreshSessionSeed(): string {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

const RECENT_LOCAL_SEEN_STORAGE_KEY = 'ytm_recent_seen_shortcodes_v1';
const RECENT_LOCAL_SEEN_MAX = 30;

function readRecentLocalSeenShortcodes(): string[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(RECENT_LOCAL_SEEN_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => String(item || '').trim())
      .filter(Boolean)
      .slice(0, RECENT_LOCAL_SEEN_MAX);
  } catch {
    return [];
  }
}

function recordRecentLocalSeenShortcode(shortcode: string): void {
  const clean = String(shortcode || '').trim();
  if (!clean || typeof window === 'undefined' || !window.localStorage) return;
  try {
    const prev = readRecentLocalSeenShortcodes();
    const next = [clean, ...prev.filter((code) => code !== clean)].slice(0, RECENT_LOCAL_SEEN_MAX);
    window.localStorage.setItem(RECENT_LOCAL_SEEN_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Non-fatal in private browsing or quota-limited storage
  }
}

const STARTER_MONTHLY_PRICE_LABEL = formatEurCents(PUBLIC_PLANS.starter.monthlyPriceCents, {
  trimWholeEuros: true,
});
const FREE_TIER_VIDEORADAR_LOCKED_MSG = `Your Free account includes a 12-video starter batch. Upgrade to Starter (${STARTER_MONTHLY_PRICE_LABEL}/mo) for unlimited VideoRadar batches and fresh niche pulls.`;

function isPlanUpgradeRequiredResponse(res: Response, data: Record<string, unknown>): boolean {
  return (
    res.status === 403 &&
    (data.code === 'PLAN_UPGRADE_REQUIRED' || data.error === 'PLAN_UPGRADE_REQUIRED')
  );
}

interface SavedRadarTopic {
  label: string;
  key: string;
  batches: number;
  usedQueries?: string[];
}

interface ReelsResearchFeedViewProps {
  initialMode?: 'feed' | 'vault' | 'tracked';
  defaultNicheLabel?: string;
  userId?: string;
  activeProfileId?: string;
  activeProfileHandle?: string;
  activeProfileRadar?: CreatorProfileRadarSnapshot | null;
  secondaryNiches?: string[];
  targetAudience?: string;
  nicheSignature?: string;
  contentOutputLanguage?: string;
  creatorPersona?: CreatorOnCameraPersona;
  gearFormat?: string;
  activeCreatorDna?: Record<string, unknown> | null;
  initialTunedEnabled?: boolean;
  onToggleRadarTuned?: (enabled: boolean) => void;
  onChangeCreatorPersona?: (persona: CreatorOnCameraPersona) => void;
  initialReelShortcode?: string | null;
  onConsumeInitialReelShortcode?: () => void;
  initialSearchQuery?: string | null;
  onConsumeInitialSearchQuery?: () => void;
  initialFormatFilter?: VideoRadarFormatFilter | null;
  onConsumeInitialFormatFilter?: () => void;
  showFirstWinActivationBanner?: boolean;
  onDismissFirstWinActivationBanner?: () => void;
  onStartBlankInStudio?: () => void;
  onDissectReelIntoScript?: (payload: DissectReelPayload) => void;
  onSendReelToVideoAnalyzer?: (payload: ReelWorkspaceTransferPayload) => void;
  onSendReelToBoardAgent?: (payload: ReelWorkspaceTransferPayload) => void;
  onAddReelToBoard?: (reel: GlobalReelItem) => Promise<void> | void;
  onAdaptInStudio?: (reel: GlobalReelItem) => void;
  enableMobileCardSnap?: boolean;
  isAiDrawerOpen?: boolean;
  /** True when the VideoRadar tab is currently visible in the persistent WorkspaceShell slot */
  isActiveTab?: boolean;
  /** Monotonic counter incremented by logo click, fresh VideoRadar open, or Discover-at-top tap */
  freshResetNonce?: number;
}

function formatCooldownLabel(remainingMs: number): string {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return '';
  const totalMinutes = Math.max(1, Math.ceil(remainingMs / 60_000));
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const hours = Math.ceil(totalMinutes / 60);
  return `${hours}h`;
}

function resolveRadarTopicsStorageKey(userId?: string, activeProfileId?: string): string {
  return buildProfileStorageKey(userId || 'local-user', activeProfileId || 'default', 'radar_topics');
}

function loadSavedTopics(userId?: string, activeProfileId?: string): SavedRadarTopic[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(resolveRadarTopicsStorageKey(userId, activeProfileId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.label === 'string' && item.label.trim().length > 0)
      .map((item) => ({
        label: String(item.label).trim(),
        key: normalizeNicheKey(String(item.key || item.label)),
        batches: typeof item.batches === 'number' && item.batches > 0 ? item.batches : 1,
        usedQueries: Array.isArray(item.usedQueries)
          ? item.usedQueries.map((q: unknown) => String(q)).filter(Boolean)
          : [],
      }));
  } catch {
    return [];
  }
}

function persistSavedTopics(
  topics: SavedRadarTopic[],
  userId?: string,
  activeProfileId?: string
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      resolveRadarTopicsStorageKey(userId, activeProfileId),
      JSON.stringify(topics)
    );
  } catch {
    // ignore storage errors
  }
}

const INTERACTION_PRIORITY: Record<ReelInteractionType, number> = {
  viewed: 1,
  played: 2,
  saved: 3,
  skipped: 4,
};

export const ReelsResearchFeedView: React.FC<ReelsResearchFeedViewProps> = ({
  initialMode = 'feed',
  defaultNicheLabel = '',
  userId = 'local-user',
  activeProfileId = 'default',
  activeProfileHandle = '',
  activeProfileRadar = null,
  secondaryNiches = [],
  targetAudience = '',
  nicheSignature = '',
  contentOutputLanguage = 'English',
  creatorPersona = 'any',
  gearFormat = '',
  activeCreatorDna = null,
  initialTunedEnabled = true,
  onToggleRadarTuned,
  onChangeCreatorPersona,
  initialReelShortcode = null,
  onConsumeInitialReelShortcode,
  initialSearchQuery = null,
  onConsumeInitialSearchQuery,
  initialFormatFilter = null,
  onConsumeInitialFormatFilter,
  showFirstWinActivationBanner = false,
  onDismissFirstWinActivationBanner,
  onStartBlankInStudio,
  onDissectReelIntoScript,
  onSendReelToVideoAnalyzer,
  onSendReelToBoardAgent,
  onAddReelToBoard,
  onAdaptInStudio,
  enableMobileCardSnap = false,
  isAiDrawerOpen = false,
  isActiveTab = true,
  freshResetNonce = 0,
}) => {
  useRequireNamespace('explore');
  const { t: tUi } = useLanguage();
  const normalizedCreatorPersona = useMemo(
    () => normalizeCreatorOnCameraPersona(creatorPersona),
    [creatorPersona]
  );
  const [tunedEnabled, setTunedEnabled] = useState<boolean>(() => initialTunedEnabled !== false);
  const tunedEnabledRef = useRef<boolean>(tunedEnabled);
  tunedEnabledRef.current = tunedEnabled;
  useEffect(() => {
    const next = initialTunedEnabled !== false;
    setTunedEnabled(next);
    tunedEnabledRef.current = next;
  }, [activeProfileId, initialTunedEnabled]);

  const activeCreatorDnaKey = activeCreatorDna ? JSON.stringify(activeCreatorDna) : '';
  const effectiveCreatorDnaPayload = useMemo(() => {
    const parsed = activeCreatorDnaKey
      ? (JSON.parse(activeCreatorDnaKey) as Record<string, unknown>)
      : {};
    if (gearFormat && !parsed.gearFormat) {
      parsed.gearFormat = gearFormat;
    }
    parsed.creatorPersona = normalizedCreatorPersona;
    return Object.keys(parsed).length > 0 ? parsed : undefined;
  }, [activeCreatorDnaKey, gearFormat, normalizedCreatorPersona]);
  const { t: tRadar, language: uiLanguage } = useLanguage();
  const uiLangMeta = getUiLanguageMeta(uiLanguage);
  const RADAR_LANG_OVERRIDE_KEY = 'ytm_radar_lang_override_v1';
  const [radarLangOverride, setRadarLangOverride] = useState<{
    mode: 'smart_mix' | 'strict' | 'all';
    language: string;
  } | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const raw = window.localStorage.getItem('ytm_radar_lang_override_v1');
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { mode?: unknown; language?: unknown };
      if (
        (parsed.mode === 'smart_mix' || parsed.mode === 'strict' || parsed.mode === 'all') &&
        typeof parsed.language === 'string' &&
        parsed.language.trim()
      ) {
        return { mode: parsed.mode, language: parsed.language.trim() };
      }
    } catch {
      // ignore storage errors
    }
    return null;
  });

  const handleSelectRadarLanguageMode = useCallback(
    (mode: 'smart_mix' | 'strict' | 'all', targetLanguage: string) => {
      const next = { mode, language: targetLanguage };
      setRadarLangOverride(next);
      try {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(RADAR_LANG_OVERRIDE_KEY, JSON.stringify(next));
        }
      } catch {
        // ignore storage errors
      }
    },
    []
  );

  const effectiveLanguageMode: 'smart_mix' | 'strict' | 'all' = useMemo(() => {
    if (radarLangOverride) return radarLangOverride.mode;
    return uiLanguage !== 'en' ? 'smart_mix' : 'strict';
  }, [radarLangOverride, uiLanguage]);

  const effectiveLocalShareTarget = 0.35;

  const effectiveTargetLanguage = useMemo(() => {
    if (radarLangOverride) return radarLangOverride.language;
    if (uiLanguage !== 'en') return uiLangMeta.radarLanguageLabel;
    const trimmed = String(contentOutputLanguage || '').trim();
    return trimmed || 'English';
  }, [radarLangOverride, uiLanguage, uiLangMeta.radarLanguageLabel, contentOutputLanguage]);

  const radarLanguagePillLabel = useMemo(() => {
    const nativeDisplay =
      uiLanguage !== 'en' && effectiveTargetLanguage === uiLangMeta.radarLanguageLabel
        ? uiLangMeta.nativeName
        : effectiveTargetLanguage;
    if (effectiveLanguageMode === 'smart_mix') {
      return tRadar('explore:videoRadar.langMixPill', { language: nativeDisplay });
    }
    if (effectiveLanguageMode === 'all') {
      return tRadar('explore:videoRadar.allLanguagesPill');
    }
    return nativeDisplay;
  }, [effectiveLanguageMode, effectiveTargetLanguage, uiLanguage, uiLangMeta, tRadar]);
  const [activeTab, setActiveTab] = useState<ReelsFeedTabOption>(
    initialMode === 'vault' ? 'vault' : initialMode === 'tracked' ? 'tracked' : 'all'
  );
  const [radarScope, setRadarScope] = useState<VideoRadarScope>('my_niche');
  const [activeNicheLabel, setActiveNicheLabel] = useState<string>(() =>
    (defaultNicheLabel || activeProfileRadar?.nicheLabel || '').trim()
  );
  const [savedTopics, setSavedTopics] = useState<SavedRadarTopic[]>(() =>
    loadSavedTopics(userId, activeProfileId)
  );
  const [statusStripDismissed, setStatusStripDismissed] = useState(false);

  // Single canonical active-profile niche, pillar, audience & signature snapshot
  // Prefer edited Creator DNA `defaultNicheLabel` over cached `activeProfileRadar.nicheLabel` so edits reflect immediately.
  const canonicalProfileNiche = (
    defaultNicheLabel ||
    activeProfileRadar?.nicheLabel ||
    ''
  ).trim();
  const normalizedSecondaryNiches = useMemo(
    () =>
      Array.from(
        new Set(
          (Array.isArray(secondaryNiches) ? secondaryNiches : [])
            .map((s) => String(s || '').trim())
            .filter(Boolean)
        )
      ).slice(0, 3),
    [secondaryNiches]
  );
  const normalizedTargetAudience = String(targetAudience || '').trim();
  const activeNicheSignature = useMemo(() => {
    const explicit = String(nicheSignature || '').trim();
    if (explicit) return explicit;
    return computeRadarNicheSignature({
      primaryNiche: canonicalProfileNiche,
      secondaryNiches: normalizedSecondaryNiches,
      targetAudience: normalizedTargetAudience,
      language: effectiveTargetLanguage,
      creatorPersona: normalizedCreatorPersona,
    });
  }, [
    nicheSignature,
    canonicalProfileNiche,
    normalizedSecondaryNiches,
    normalizedTargetAudience,
    effectiveTargetLanguage,
    normalizedCreatorPersona,
  ]);
  const canonicalProfileHandle = (activeProfileHandle || '').replace(/^@+/, '').trim();
  const canonicalProfileKeywords = useMemo(() => {
    const terms: string[] = [];
    if (canonicalProfileNiche) terms.push(canonicalProfileNiche);
    for (const sec of normalizedSecondaryNiches) {
      if (sec) terms.push(sec);
    }
    if (Array.isArray(activeProfileRadar?.interestTags)) {
      for (const tag of activeProfileRadar.interestTags) {
        if (typeof tag === 'string' && tag.trim()) terms.push(tag.trim());
      }
    }
    return Array.from(new Set(terms));
  }, [canonicalProfileNiche, normalizedSecondaryNiches, activeProfileRadar]);

  const [sessionSeed, setSessionSeed] = useState<string>(() =>
    Math.random().toString(36).slice(2, 10)
  );
  const [sortBy, setSortBy] = useState<ReelsFeedSortOption>('fresh_mix');
  const [unseenRemaining, setUnseenRemaining] = useState<number | null>(null);
  const unseenRemainingRef = useRef<number | null>(null);
  unseenRemainingRef.current = unseenRemaining;
  const lastLoadMoreAddedRef = useRef<number | null>(null);
  const debouncedRetryTimerRef = useRef<number | null>(null);
  const [backgroundScoutingActive, setBackgroundScoutingActive] = useState(false);
  const [selectedChannels, setSelectedChannels] = useState<string[]>([]);
  const [minOutlier, setMinOutlier] = useState<string>('');
  const [maxOutlier, setMaxOutlier] = useState<string>('');
  const [minViews, setMinViews] = useState<string>(DEFAULT_VIDEO_RADAR_MIN_VIEWS);
  const [maxViews, setMaxViews] = useState<string>('');
  const [minEngagement, setMinEngagement] = useState<string>('');
  const [maxEngagement, setMaxEngagement] = useState<string>('');
  const [selectedFormat, setSelectedFormat] = useState<VideoRadarFormatFilter>('all');
  const [postedWithinDays, setPostedWithinDays] = useState<number | ''>('');
  const [keywordInput, setKeywordInput] = useState<string>('');
  const [debouncedKeyword, setDebouncedKeyword] = useState<string>('');
  const [filterEmptyReason, setFilterEmptyReason] = useState<string | null>(null);
  const [emptyReason, setEmptyReason] = useState<VideoRadarEmptyReason | null>(null);
  const [batchEnterDelays, setBatchEnterDelays] = useState<Record<string, number>>({});
  const [showFiltersPanel, setShowFiltersPanel] = useState(false);

  // Unified VideoRadar mode & Universal Search state
  const [activeMode, setActiveMode] = useState<VideoRadarMode>('feed');
  const [universalQuery, setUniversalQuery] = useState<string>('');
  const [universalScope, setUniversalScope] = useState<UniversalSearchScope>('auto');
  const [localPreview, setLocalPreview] = useState<{
    query: string;
    cachedCount: number;
  } | null>(null);
  const [activeSearchQuery, setActiveSearchQuery] = useState<string | null>(null);
  const [activeSearchMeta, setActiveSearchMeta] = useState<{
    liveFetched: boolean;
    source: 'local_cache' | 'live_instagram';
    cachedCount: number;
    totalMatching: number;
    creditsUsed: number;
    newlyAddedCount: number;
    livePageShown: number;
    liveCount: number;
    localCount: number;
    lane: UniversalSearchLane;
    intent: string;
    isZeroMatch?: boolean;
  } | null>(null);
  const [matchedCreators, setMatchedCreators] = useState<UniversalSearchCreatorMatch[]>([]);
  const [previewingCreatorHandle, setPreviewingCreatorHandle] = useState<string | null>(null);
  const [newShortcodes, setNewShortcodes] = useState<Record<string, boolean>>({});
  const [totalMatching, setTotalMatching] = useState<number>(0);

  const [reels, setReels] = useState<GlobalReelItem[]>([]);
  const [creators, setCreators] = useState<GlobalCreatorItem[]>([]);
  const [trackedHandles, setTrackedHandles] = useState<string[]>([]);
  const [trackedOnlyFilter, setTrackedOnlyFilter] = useState<boolean>(false);

  const trackedHandlesSet = useMemo(
    () =>
      buildTrackedHandleSet([
        ...trackedHandles,
        ...creators.filter((c) => c.is_tracked),
      ]),
    [trackedHandles, creators]
  );

  // Hydrate tracked channels once on mount (0 scraping cost) + stay in sync with Discover → Tracked Channels
  useEffect(() => {
    let cancelled = false;
    const hydrateTracked = async () => {
      try {
        const res = await aiFetch('/api/reels/creators?limit=100&includeEmpty=1');
        if (!res.ok || cancelled) return;
        const data = (await res.json().catch(() => ({}))) as {
          creators?: GlobalCreatorItem[];
          trackedHandles?: string[];
        };
        if (cancelled) return;
        if (Array.isArray(data.creators) && data.creators.length > 0) {
          setCreators(data.creators);
        }
        const fromCreators = Array.isArray(data.creators)
          ? data.creators.filter((c) => c.is_tracked).map((c) => c.handle)
          : [];
        const fromList = Array.isArray(data.trackedHandles) ? data.trackedHandles : [];
        const merged = Array.from(buildTrackedHandleSet([...fromList, ...fromCreators]));
        if (merged.length > 0) {
          setTrackedHandles((prev) => Array.from(buildTrackedHandleSet([...prev, ...merged])));
        }
      } catch {
        // Silent fallback — POST /api/reels/feed also carries trackedHandles
      }
    };
    void hydrateTracked();

    const onSyncEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ trackedHandles?: string[] }>).detail;
      if (Array.isArray(detail?.trackedHandles)) {
        const nextSet = buildTrackedHandleSet(detail.trackedHandles);
        setTrackedHandles(Array.from(nextSet));
        setCreators((prev) =>
          prev.map((c) => ({
            ...c,
            is_tracked: isCreatorTracked(c.handle, nextSet),
          }))
        );
      }
    };
    window.addEventListener(TRACKED_CHANNELS_SYNC_EVENT, onSyncEvent);
    return () => {
      cancelled = true;
      window.removeEventListener(TRACKED_CHANNELS_SYNC_EVENT, onSyncEvent);
    };
  }, [userId]);
  const [isLoadingInitial, setIsLoadingInitial] = useState<boolean>(true);
  const [isAdaptingNiche, setIsAdaptingNiche] = useState<boolean>(false);
  const [coldStartSeeding, setColdStartSeeding] = useState<boolean>(false);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [liveFetchError, setLiveFetchError] = useState<{
    kind: 'exhausted' | 'rate_limited' | 'error';
    message: string;
  } | null>(null);
  const [backendUnconfigured, setBackendUnconfigured] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [addedToBoardCodes, setAddedToBoardCodes] = useState<Record<string, boolean>>({});

  // Two-stage infinite scroll & Live-First waterfall pagination state
  const [hasMoreLocal, setHasMoreLocal] = useState<boolean>(false);
  const [canFetchMoreLive, setCanFetchMoreLive] = useState<boolean>(initialMode !== 'vault');
  const [nextDbOffset, setNextDbOffset] = useState<number>(0);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
  const [loadingMoreStage, setLoadingMoreStage] = useState<'local' | 'live'>('local');
  const [livePage, setLivePage] = useState<number>(2);
  const livePageRef = useRef<number>(livePage);
  livePageRef.current = livePage;
  const activeModeRef = useRef<VideoRadarMode>(activeMode);
  activeModeRef.current = activeMode;
  const activeTabRef = useRef<ReelsFeedTabOption>(activeTab);
  activeTabRef.current = activeTab;
  const [laneState, setLaneState] = useState<UniversalSearchLaneState>(() =>
    createInitialUniversalLaneState('topic', 1)
  );
  const [hasMoreSearch, setHasMoreSearch] = useState<boolean>(true);
  const [searchEmptyNeedsClick, setSearchEmptyNeedsClick] = useState<boolean>(false);

  // Active player modal, inline feed playback & sliding-window DOM virtualization
  const billingWallet = useBillingWallet();
  const isFreePlanTier = billingWallet.planTier === 'free' && !billingWallet.isUnlimitedOwner;
  const [liveScoutLocked, setLiveScoutLocked] = useState<boolean>(false);
  const isRadarLockedForFree = isFreePlanTier || liveScoutLocked;
  const isRadarLockedForFreeRef = useRef<boolean>(isRadarLockedForFree);
  isRadarLockedForFreeRef.current = isRadarLockedForFree;
  const openStarterRadarUpgrade = useCallback(() => {
    billingWallet.openUpgradeModal({
      type: 'plan_upgrade_required',
      feature: 'videoradar_fresh_pulls',
      requiredPlan: 'starter',
      message: FREE_TIER_VIDEORADAR_LOCKED_MSG,
    });
  }, [billingWallet]);
  useEffect(() => {
    if (!isFreePlanTier && liveScoutLocked) {
      setLiveScoutLocked(false);
    }
  }, [isFreePlanTier, liveScoutLocked]);
  const [activeReel, setActiveReel] = useState<GlobalReelItem | null>(null);
  const [playingReelId, setPlayingReelId] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState<boolean>(true);
  const [thumbRetryVersion, setThumbRetryVersion] = useState<number>(0);
  const [viewportMetrics, setViewportMetrics] = useState<{
    scrollTop: number;
    viewportHeight: number;
    viewportWidth: number;
    containerOffsetTop: number;
    rowHeightPx: number;
  }>(() => ({
    scrollTop: 0,
    viewportHeight: typeof window !== 'undefined' ? window.innerHeight : 900,
    viewportWidth: typeof window !== 'undefined' ? window.innerWidth : 1280,
    containerOffsetTop: 0,
    rowHeightPx: DEFAULT_CARD_ROW_HEIGHT_PX,
  }));
  const [showBackToTop, setShowBackToTop] = useState<boolean>(false);

  // Track Channel dialog
  const [showTrackChannelModal, setShowTrackChannelModal] = useState(false);
  const [channelHandleInput, setChannelHandleInput] = useState('');
  const [isSyncingChannel, setIsSyncingChannel] = useState(false);
  const [syncingHandle, setSyncingHandle] = useState<string | null>(null);
  const [channelModalError, setChannelModalError] = useState<string | null>(null);

  // Scout Fresh Batch / New Topic dialog + Batch New Videos + radar status
  const [showScoutNicheModal, setShowScoutNicheModal] = useState(false);
  const [nicheScoutInput, setNicheScoutInput] = useState(defaultNicheLabel);
  const [isScoutingNiche, setIsScoutingNiche] = useState(false);
  const [isBatchingMore, setIsBatchingMore] = useState(false);
  const [nicheModalError, setNicheModalError] = useState<string | null>(null);
  const [radarStatus, setRadarStatus] = useState<UserRadarStatusPayload | null>(null);

  // Add Video URL dialog
  const [showAddUrlModal, setShowAddUrlModal] = useState(false);
  const [reelUrlInput, setReelUrlInput] = useState('');
  const [isIngestingUrl, setIsIngestingUrl] = useState(false);
  const [urlModalError, setUrlModalError] = useState<string | null>(null);
  const [isRepairingCovers, setIsRepairingCovers] = useState(false);

  const toastTimerRef = useRef<number | null>(null);
  const lastPolledSeededCountRef = useRef<number>(0);
  const isLoadingMoreRef = useRef<boolean>(false);
  const consecutiveEmptyLiveRef = useRef<number>(0);
  const consecutiveEmptyLoadMoreRef = useRef<number>(0);
  const hasAutoRetriedEmptyRef = useRef<boolean>(false);
  const [autoScrollGuard, setAutoScrollGuard] = useState<AutoScrollGuardState>(() =>
    createInitialAutoScrollGuardState()
  );
  const autoScrollGuardRef = useRef<AutoScrollGuardState>(autoScrollGuard);
  autoScrollGuardRef.current = autoScrollGuard;
  const scoutingPollTimerRef = useRef<number | null>(null);
  const loadMoreRef = useRef<
    ((opts?: {
      manual?: boolean;
      pageOverride?: number;
      freshPull?: boolean;
      isScoutingRecheck?: boolean;
      autoReplenish?: boolean;
    }) => Promise<void>) | null
  >(null);
  const reelsRef = useRef<GlobalReelItem[]>(reels);
  reelsRef.current = reels;
  const laneStateRef = useRef<UniversalSearchLaneState>(laneState);
  laneStateRef.current = laneState;
  const searchOriginRef = useRef<'universal' | 'creator_preview'>('universal');
  const pendingSearchFetchOptsRef = useRef<{
    forceLive: boolean;
    allowAutoLive: boolean;
    livePage: number;
  } | null>(null);
  const scopeCoordinatorRef = useRef<VideoRadarScopeCoordinator<GlobalReelItem>>(
    new VideoRadarScopeCoordinator<GlobalReelItem>('my_niche')
  );
  const feedAbortControllerRef = useRef<AbortController | null>(null);
  const loadMoreAbortControllerRef = useRef<AbortController | null>(null);
  const feedRequestIdRef = useRef<number>(0);
  const radarStatusRequestIdRef = useRef<number>(0);
  const lastRadarStatusReqRef = useRef<{ key: string; at: number } | null>(null);
  const inFlightRadarStatusRef = useRef<{
    key: string;
    promise: Promise<UserRadarStatusPayload | null>;
  } | null>(null);
  const searchAbortControllerRef = useRef<AbortController | null>(null);
  const searchRequestIdRef = useRef<number>(0);
  const activeScopeRef = useRef<VideoRadarScope>(radarScope);
  activeScopeRef.current = radarScope;
  const radarNicheLabelRef = useRef<string>(radarStatus?.nicheLabel || '');
  radarNicheLabelRef.current = radarStatus?.nicheLabel || '';
  const skipNextAutoFetchScopeRef = useRef<VideoRadarScope | null>(null);
  const universalQueryRef = useRef<string>(universalQuery);
  universalQueryRef.current = universalQuery;
  const activeSearchQueryRef = useRef<string | null>(activeSearchQuery);
  activeSearchQueryRef.current = activeSearchQuery;
  const universalScopeRef = useRef<UniversalSearchScope>(universalScope);
  universalScopeRef.current = universalScope;
  const sortByRef = useRef<ReelsFeedSortOption>(sortBy);
  sortByRef.current = sortBy;
  const minViewsRef = useRef<string>(minViews);
  minViewsRef.current = minViews;
  const savedTopicsRef = useRef<SavedRadarTopic[]>(savedTopics);
  savedTopicsRef.current = savedTopics;
  const inFlightFeedRef = useRef<{ key: string; promise: Promise<void> } | null>(null);
  const inFlightLoadMoreRef = useRef<Promise<void> | null>(null);
  const lastCompletedFeedRef = useRef<{ key: string; at: number } | null>(null);
  const isSentinelIntersectingRef = useRef<boolean>(false);
  const shortPageAutoFillCountRef = useRef<number>(0);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);
  const gridContainerRef = useRef<HTMLDivElement | null>(null);
  const failedThumbCodesRef = useRef<Set<string>>(new Set());
  const viewedSentRef = useRef<Set<string>>(new Set());
  const pendingSeenIdsRef = useRef<Set<string>>(new Set());
  const sentSeenIdsRef = useRef<Set<string>>(new Set());
  const pendingImpressionsRef = useRef<Map<string, ReelInteractionType>>(new Map());
  const dwellTimersRef = useRef<Map<string, number>>(new Map());
  const visibleInViewportShortcodesRef = useRef<Set<string>>(new Set());
  const cardRefsMap = useRef<Map<string, HTMLElement>>(new Map());
  const lastHandledFreshResetNonceRef = useRef<number>(freshResetNonce);
  const pendingFreshForcePullRef = useRef<boolean>(false);
  const pendingScrollTopAfterApplyRef = useRef<boolean>(false);
  const batchPollAbortRef = useRef<AbortController | null>(null);
  const batchPollTimerRef = useRef<number | null>(null);
  const initialAutoScoutAbortRef = useRef<AbortController | null>(null);
  const initialAutoScoutTimerRef = useRef<number | null>(null);
  const [isAutoScoutingInitial, setIsAutoScoutingInitial] = useState(false);
  const isRestoringScrollRef = useRef<boolean>(false);
  const scrollRestoreUnlockTimerRef = useRef<number | null>(null);
  const scrollRestoreReverifyTimerRef = useRef<number | null>(null);
  const lastActiveScrollTopRef = useRef<number>(0);
  const hiddenShortcodesRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    setActiveTab(initialMode === 'vault' ? 'vault' : initialMode === 'tracked' ? 'tracked' : 'all');
  }, [initialMode]);

  const clearScoutingPollTimer = useCallback(() => {
    if (scoutingPollTimerRef.current !== null) {
      window.clearTimeout(scoutingPollTimerRef.current);
      scoutingPollTimerRef.current = null;
    }
    if (debouncedRetryTimerRef.current !== null) {
      window.clearTimeout(debouncedRetryTimerRef.current);
      debouncedRetryTimerRef.current = null;
    }
  }, []);

  const clearInitialAutoScout = useCallback(() => {
    if (initialAutoScoutTimerRef.current !== null) {
      window.clearTimeout(initialAutoScoutTimerRef.current);
      initialAutoScoutTimerRef.current = null;
    }
    if (initialAutoScoutAbortRef.current) {
      initialAutoScoutAbortRef.current.abort();
      initialAutoScoutAbortRef.current = null;
    }
    setIsAutoScoutingInitial(false);
  }, []);

  const clearBatchPoll = useCallback(() => {
    if (batchPollTimerRef.current !== null) {
      window.clearTimeout(batchPollTimerRef.current);
      batchPollTimerRef.current = null;
    }
    if (batchPollAbortRef.current) {
      batchPollAbortRef.current.abort();
      batchPollAbortRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearBatchPoll();
      clearInitialAutoScout();
    };
  }, [clearBatchPoll, clearInitialAutoScout]);

  const resetAutoScrollGuard = useCallback(() => {
    clearScoutingPollTimer();
    consecutiveEmptyLoadMoreRef.current = 0;
    shortPageAutoFillCountRef.current = 0;
    const fresh = createInitialAutoScrollGuardState();
    autoScrollGuardRef.current = fresh;
    setAutoScrollGuard(fresh);
  }, [clearScoutingPollTimer]);

  // Pause inline video & reset auto-scroll pause/scouting state cleanly when filters/search/tab change
  useEffect(() => {
    setPlayingReelId(null);
    resetAutoScrollGuard();
  }, [
    activeMode,
    activeTab,
    radarScope,
    selectedFormat,
    sortBy,
    activeSearchQuery,
    activeNicheLabel,
    minViews,
    maxViews,
    minOutlier,
    maxOutlier,
    minEngagement,
    maxEngagement,
    postedWithinDays,
    debouncedKeyword,
    resetAutoScrollGuard,
  ]);

  // Keep playingReelId intact across tab switches/phone unlocks so returning to the tab
  // never unexpectedly resets the user's currently playing inline Reel back to an idle card.

  // ONE shared IntersectionObserver + passive scroll guard for the single active playing card
  // to auto-pause reliably when scrolled out of view without interfering with instant first-click playback.
  useEffect(() => {
    if (!playingReelId) return;
    const cardEl = cardRefsMap.current.get(playingReelId);
    if (!cardEl) return;

    const playStartedAt = Date.now();
    const scrollRoot =
      typeof document !== 'undefined'
        ? document.querySelector<HTMLElement>('[data-workspace-scroll-container="true"]')
        : null;
    const useScrollRoot =
      Boolean(scrollRoot && scrollRoot.contains(cardEl) && scrollRoot.scrollHeight > scrollRoot.clientHeight + 2);
    const effectiveRoot = useScrollRoot ? scrollRoot : null;

    const pauseIfStillActive = () => {
      const activeVideo = cardEl.querySelector('video');
      if (activeVideo && !activeVideo.paused) {
        try {
          activeVideo.pause();
        } catch {
          // Ignore pause errors on detached media elements
        }
      }
      setPlayingReelId((curr) => (curr === playingReelId ? null : curr));
    };

    const observer =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              const entry = entries[0];
              if (!entry) return;
              if (
                shouldAutoPausePlayingCard({
                  elapsedSincePlayMs: Date.now() - playStartedAt,
                  rectHeight: entry.boundingClientRect.height,
                  isIntersecting: entry.isIntersecting,
                  intersectionRatio: entry.intersectionRatio,
                  threshold: 0.35,
                })
              ) {
                pauseIfStillActive();
              }
            },
            {
              root: effectiveRoot,
              threshold: [0, 0.35],
            }
          )
        : null;

    observer?.observe(cardEl);

    // Passive scroll check covers scrolling on either `[data-workspace-scroll-container]` or `window`
    const handleScrollVisibilityCheck = () => {
      const rect = cardEl.getBoundingClientRect();
      const rootRect = effectiveRoot
        ? effectiveRoot.getBoundingClientRect()
        : {
            top: 0,
            bottom: typeof window !== 'undefined' ? window.innerHeight : 900,
          };
      const visibleTop = Math.max(rect.top, rootRect.top);
      const visibleBottom = Math.min(rect.bottom, rootRect.bottom);
      const visibleHeight = Math.max(0, visibleBottom - visibleTop);
      const ratio = rect.height > 0 ? visibleHeight / rect.height : 0;

      if (
        shouldAutoPausePlayingCard({
          elapsedSincePlayMs: Date.now() - playStartedAt,
          rectHeight: rect.height,
          isIntersecting: visibleHeight > 0,
          intersectionRatio: ratio,
          threshold: 0.35,
        })
      ) {
        pauseIfStillActive();
      }
    };

    if (scrollRoot) {
      scrollRoot.addEventListener('scroll', handleScrollVisibilityCheck, { passive: true });
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('scroll', handleScrollVisibilityCheck, { passive: true });
    }

    return () => {
      observer?.disconnect();
      if (scrollRoot) {
        scrollRoot.removeEventListener('scroll', handleScrollVisibilityCheck);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('scroll', handleScrollVisibilityCheck);
      }
    };
  }, [playingReelId]);

  const upsertSavedTopic = useCallback(
    (label: string, updates?: Partial<SavedRadarTopic>) => {
      const cleaned = label.trim();
      const key = normalizeNicheKey(cleaned);
      if (!key) return;
      setSavedTopics((prev) => {
        const existing = prev.find((t) => t.key === key);
        if (
          existing &&
          existing.label === (cleaned || existing.label) &&
          (updates?.batches === undefined || updates.batches === existing.batches) &&
          (updates?.usedQueries === undefined || updates.usedQueries === existing.usedQueries)
        ) {
          return prev;
        }
        const nextList: SavedRadarTopic[] = existing
          ? prev.map((t) =>
              t.key === key
                ? {
                    ...t,
                    label: cleaned || t.label,
                    batches: updates?.batches ?? t.batches,
                    usedQueries: updates?.usedQueries ?? t.usedQueries,
                  }
                : t
            )
          : [
              {
                label: cleaned,
                key,
                batches: updates?.batches ?? 1,
                usedQueries: updates?.usedQueries ?? [],
              },
              ...prev,
            ];
        persistSavedTopics(nextList, userId, activeProfileId);
        return nextList;
      });
    },
    [userId, activeProfileId]
  );

  const [trainedShortcodes, setTrainedShortcodes] = useState<Record<string, boolean>>({});
  const [trainingShortcodes, setTrainingShortcodes] = useState<Record<string, boolean>>({});
  const [tasteSignalCount, setTasteSignalCount] = useState<number>(0);
  const [tastePositiveSignalCount, setTastePositiveSignalCount] = useState<number>(0);
  const [tasteDiagnostics, setTasteDiagnostics] = useState<{
    tunedMode: 'tuned_65_35' | 'broad_100';
    personaMatchedCount: number;
    tasteGuidedCount: number;
    explorationCount: number;
  } | null>(null);
  const [tasteSummary, setTasteSummary] = useState<RadarTasteSummary>({
    topFormats: [],
    topAngles: [],
    topClusters: [],
  });
  const [feedMemory, setFeedMemory] = useState<FeedMemoryDrawerState>(() => ({
    memoryEnabled: initialTunedEnabled !== false,
    signalCount: 0,
    positiveSignalCount: 0,
    negativeSignalCount: 0,
    niches: [],
    keywords: [],
    formats: [],
    creators: [],
  }));
  const [isUpdatingFeedMemory, setIsUpdatingFeedMemory] = useState<boolean>(false);
  const [likedVideoIdsMap, setLikedVideoIdsMap] = useState<Record<string, boolean>>({});
  const [updatingTasteMap, setUpdatingTasteMap] = useState<Record<string, boolean>>({});
  const [showTunedPopover, setShowTunedPopover] = useState<boolean>(false);
  const [isResettingTaste, setIsResettingTaste] = useState<boolean>(false);
  const tunedPopoverRef = useRef<HTMLDivElement | null>(null);
  const activeProfileIdRef = useRef<string>(activeProfileId || 'default');
  activeProfileIdRef.current = activeProfileId || 'default';

  const applyFeedMemoryPayload = useCallback(
    (data: Record<string, unknown> | null | undefined) => {
      if (!data || typeof data !== 'object') return;
      const nextSignalCount =
        typeof data.signalCount === 'number' ? data.signalCount : undefined;
      const nextPositiveCount =
        typeof data.positiveSignalCount === 'number'
          ? data.positiveSignalCount
          : Array.isArray(data.likedVideoIds)
            ? data.likedVideoIds.length
            : undefined;
      const nextNegativeCount =
        typeof data.negativeSignalCount === 'number' ? data.negativeSignalCount : undefined;
      if (typeof nextSignalCount === 'number') setTasteSignalCount(nextSignalCount);
      if (typeof nextPositiveCount === 'number') setTastePositiveSignalCount(nextPositiveCount);

      if (typeof data.memoryEnabled === 'boolean') {
        tunedEnabledRef.current = data.memoryEnabled;
        setTunedEnabled(data.memoryEnabled);
      }

      const rawSummary = (data.tasteSummary || data.summary) as
        | { topFormats?: unknown; topAngles?: unknown; topClusters?: unknown }
        | undefined;
      if (rawSummary && typeof rawSummary === 'object') {
        setTasteSummary({
          topFormats: Array.isArray(rawSummary.topFormats)
            ? rawSummary.topFormats.filter((x): x is string => typeof x === 'string')
            : [],
          topAngles: Array.isArray(rawSummary.topAngles)
            ? rawSummary.topAngles.filter((x): x is string => typeof x === 'string')
            : [],
          topClusters: Array.isArray(rawSummary.topClusters)
            ? rawSummary.topClusters.filter((x): x is string => typeof x === 'string')
            : [],
        });
      }

      if (Array.isArray(data.likedVideoIds)) {
        const nextLiked: Record<string, boolean> = {};
        for (const rawId of data.likedVideoIds) {
          const key = toCanonicalVideoIdKey(String(rawId || ''));
          if (key) nextLiked[key] = true;
        }
        setLikedVideoIdsMap(nextLiked);
      }

      setFeedMemory((prev) => ({
        memoryEnabled:
          typeof data.memoryEnabled === 'boolean' ? data.memoryEnabled : prev.memoryEnabled,
        signalCount:
          typeof nextSignalCount === 'number' ? nextSignalCount : prev.signalCount,
        positiveSignalCount:
          typeof nextPositiveCount === 'number' ? nextPositiveCount : prev.positiveSignalCount,
        negativeSignalCount:
          typeof nextNegativeCount === 'number' ? nextNegativeCount : prev.negativeSignalCount,
        niches: Array.isArray(data.niches)
          ? (data.niches as FeedMemoryDrawerState['niches'])
          : prev.niches,
        keywords: Array.isArray(data.keywords)
          ? (data.keywords as FeedMemoryDrawerState['keywords'])
          : prev.keywords,
        formats: Array.isArray(data.formats)
          ? (data.formats as FeedMemoryDrawerState['formats'])
          : prev.formats,
        creators: Array.isArray(data.creators)
          ? (data.creators as FeedMemoryDrawerState['creators'])
          : prev.creators,
      }));
    },
    []
  );

  // Strictly abort in-flight requests, clear stale cards, and invalidate cache on (userId, activeProfileId) switch OR Creator DNA nicheSignature edit
  const lastProfileScopeRef = useRef<string>(`${userId}:${activeProfileId}`);
  const lastNicheSignatureRef = useRef<string>(activeNicheSignature);
  useEffect(() => {
    const nextScope = `${userId}:${activeProfileId}`;
    const scopeChanged = lastProfileScopeRef.current !== nextScope;
    const signatureChanged = lastNicheSignatureRef.current !== activeNicheSignature;
    if (!scopeChanged && !signatureChanged) return;

    lastProfileScopeRef.current = nextScope;
    lastNicheSignatureRef.current = activeNicheSignature;

    scopeCoordinatorRef.current.invalidateAll();
    feedAbortControllerRef.current?.abort();
    loadMoreAbortControllerRef.current?.abort();
    searchAbortControllerRef.current?.abort();
    prefetchControllerRef.current?.abortAndReset('');
    feedRequestIdRef.current += 1;
    searchRequestIdRef.current += 1;
    pendingSearchFetchOptsRef.current = null;
    inFlightFeedRef.current = null;
    lastCompletedFeedRef.current = null;
    isLoadingMoreRef.current = false;
    skipNextAutoFetchScopeRef.current = null;

    reelsRef.current = [];
    setReels([]);
    setLoadedBatches([]);
    setIsLoadingMore(false);
    setTotalMatching(0);
    setNextDbOffset(0);
    setHasMoreLocal(false);
    setUnseenRemaining(null);
    setPlayingReelId(null);
    setRadarStatus(null);
    setColdStartSeeding(false);
    setFeedError(null);
    setLiveFetchError(null);
    setMatchedCreators([]);
    setActiveSearchQuery(null);
    setActiveSearchMeta(null);
    setActiveMode('feed');
    setIsAdaptingNiche(true);
    setIsLoadingInitial(true);

    if (scopeChanged) {
      const scopedTopics = loadSavedTopics(userId, activeProfileId);
      setSavedTopics(scopedTopics);
      setTrainedShortcodes({});
      setTrainingShortcodes({});
      setTasteSignalCount(0);
      setTastePositiveSignalCount(0);
      setTasteDiagnostics(null);
      setTasteSummary({ topFormats: [], topAngles: [], topClusters: [] });
      setFeedMemory({
        memoryEnabled: initialTunedEnabled !== false,
        signalCount: 0,
        positiveSignalCount: 0,
        negativeSignalCount: 0,
        niches: [],
        keywords: [],
        formats: [],
        creators: [],
      });
      setLikedVideoIdsMap({});
      setUpdatingTasteMap({});
      setShowTunedPopover(false);
      setSelectedChannels([]);
      viewedSentRef.current.clear();
      pendingSeenIdsRef.current.clear();
      sentSeenIdsRef.current.clear();
    }

    setNicheScoutInput(canonicalProfileNiche);
    setActiveNicheLabel(canonicalProfileNiche);
    setSessionSeed(Math.random().toString(36).slice(2, 10));
  }, [userId, activeProfileId, activeNicheSignature, canonicalProfileNiche]);

  // Hydrate personal-trained Reel shortcodes for the active (userId, activeProfileId)
  useEffect(() => {
    if (!userId || userId === 'local-user') {
      setTrainedShortcodes({});
      return;
    }
    let cancelled = false;
    const loadTrained = async () => {
      try {
        const res = await aiFetch(
          `/api/creator-brain/trained-shortcodes?profileId=${encodeURIComponent(activeProfileId || 'default')}`
        );
        if (!res.ok || cancelled) return;
        const data = await res.json().catch(() => ({}));
        if (cancelled || !Array.isArray(data.shortcodes)) return;
        const nextMap: Record<string, boolean> = {};
        for (const code of data.shortcodes) {
          if (typeof code === 'string' && code.trim()) {
            nextMap[code.trim()] = true;
          }
        }
        setTrainedShortcodes(nextMap);
      } catch {
        // Non-fatal: Train Brain remains clickable
      }
    };
    void loadTrained();
    return () => {
      cancelled = true;
    };
  }, [userId, activeProfileId]);

  // Hydrate permanent VideoRadar Feed Memory & liked video IDs for active (userId, activeProfileId)
  useEffect(() => {
    let cancelled = false;
    const targetProfileId = activeProfileId || 'default';
    const loadTasteProfile = async () => {
      try {
        const res = await aiFetch(
          `/api/reels/taste?profileId=${encodeURIComponent(targetProfileId)}`
        );
        if (!res.ok || cancelled || activeProfileIdRef.current !== targetProfileId) return;
        const data = await res.json().catch(() => ({}));
        if (cancelled || activeProfileIdRef.current !== targetProfileId) return;
        applyFeedMemoryPayload(data as Record<string, unknown>);
      } catch {
        // Non-fatal: Feed Memory defaults cleanly to baseline
      }
    };
    void loadTasteProfile();
    return () => {
      cancelled = true;
    };
  }, [userId, activeProfileId, applyFeedMemoryPayload]);

  useEffect(() => {
    if (!showTunedPopover) return;
    const handlePointerDown = (ev: MouseEvent) => {
      // On mobile (<768px), FeedMemoryDrawer renders inside MobileSheet (portaled to document.body)
      // which handles backdrop taps and Escape directly.
      if (typeof window !== 'undefined' && window.innerWidth < 768) return;
      if (
        ev.target instanceof Element &&
        ev.target.closest('[data-testid="videoradar-feed-memory-sheet"]')
      ) {
        return;
      }
      if (
        tunedPopoverRef.current &&
        ev.target instanceof Node &&
        !tunedPopoverRef.current.contains(ev.target)
      ) {
        setShowTunedPopover(false);
      }
    };
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setShowTunedPopover(false);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showTunedPopover]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(null), 4500);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedKeyword(keywordInput.trim());
    }, 260);
    return () => window.clearTimeout(timer);
  }, [keywordInput]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const preferred = canonicalProfileNiche;
    if (preferred) {
      upsertSavedTopic(preferred);
      setNicheScoutInput(preferred);
      setActiveNicheLabel((prev) => prev || preferred);
    }
  }, [canonicalProfileNiche, upsertSavedTopic]);

  const fetchRadarStatus = useCallback(async (): Promise<UserRadarStatusPayload | null> => {
    if (activeTab !== 'all') return null;
    const qs = new URLSearchParams();
    if (activeProfileId) qs.set('profileId', activeProfileId);
    const effectiveNiche = activeNicheLabel.trim() || canonicalProfileNiche;
    const effectiveKey = normalizeNicheKey(effectiveNiche);
    if (effectiveKey) qs.set('nicheKey', effectiveKey);
    if (activeNicheSignature) qs.set('nicheSignature', activeNicheSignature);
    const statusKey = qs.toString();
    if (inFlightRadarStatusRef.current && inFlightRadarStatusRef.current.key === statusKey) {
      return inFlightRadarStatusRef.current.promise;
    }
    if (
      lastRadarStatusReqRef.current &&
      lastRadarStatusReqRef.current.key === statusKey &&
      Date.now() - lastRadarStatusReqRef.current.at < 8000
    ) {
      return null;
    }
    lastRadarStatusReqRef.current = { key: statusKey, at: Date.now() };
    const statusReqId = ++radarStatusRequestIdRef.current;
    const reqPromise = (async (): Promise<UserRadarStatusPayload | null> => {
      try {
        const res = await aiFetch(`/api/radar/status?${statusKey}`);
        if (!res.ok || radarStatusRequestIdRef.current !== statusReqId) return null;
        const data = (await res.json().catch(() => null)) as UserRadarStatusPayload | null;
        if (radarStatusRequestIdRef.current !== statusReqId) return null;
        if (data && typeof data.radarStatus === 'string') {
          setRadarStatus(data);
          return data;
        }
        return null;
      } catch {
        return null;
      } finally {
        if (inFlightRadarStatusRef.current?.key === statusKey) {
          inFlightRadarStatusRef.current = null;
        }
      }
    })();
    inFlightRadarStatusRef.current = { key: statusKey, promise: reqPromise };
    return reqPromise;
  }, [activeTab, activeProfileId, activeNicheLabel, canonicalProfileNiche, activeNicheSignature]);

  const buildFeedQueryParams = useCallback(
    (offsetVal: number, limitVal: number = FEED_PAGE_SIZE) => {
      const qs = new URLSearchParams();
      qs.set('tab', activeTab);
      if (activeProfileId) {
        qs.set('profileId', activeProfileId);
      }
      if (activeTab !== 'vault') {
        if (activeNicheSignature) {
          qs.set('nicheSignature', activeNicheSignature);
        }
        if (canonicalProfileNiche) {
          qs.set('primaryNiche', canonicalProfileNiche);
        }
        if (normalizedSecondaryNiches.length > 0) {
          qs.set('secondaryNiches', normalizedSecondaryNiches.join(','));
        }
        if (normalizedTargetAudience) {
          qs.set('targetAudience', normalizedTargetAudience.slice(0, 240));
        }
        if (canonicalProfileHandle) {
          qs.set('username', canonicalProfileHandle);
        }
      }
      if (activeTab === 'all') {
        qs.set('scope', radarScope);
        const hintTerms = Array.from(
          new Set(
            [activeNicheLabel.trim(), ...canonicalProfileKeywords].filter(Boolean)
          )
        );
        if (hintTerms.length > 0) {
          qs.set('dnaKeywords', hintTerms.join(','));
        }
        const targetNicheForKey = activeNicheLabel.trim() || canonicalProfileNiche;
        if (targetNicheForKey) {
          const canonicalKey = normalizeNicheKey(targetNicheForKey);
          if (canonicalKey) qs.set('nicheKey', canonicalKey);
        }
      }
      if (selectedChannels.length > 0) qs.set('channels', selectedChannels.join(','));
      if (minOutlier.trim()) qs.set('minOutlier', minOutlier.trim());
      if (maxOutlier.trim()) qs.set('maxOutlier', maxOutlier.trim());
      const isDiscoveryView = activeTab === 'all' && selectedChannels.length === 0;
      if (minViews.trim()) {
        qs.set('minViews', minViews.trim());
      } else if (isDiscoveryView) {
        qs.set('minViews', '0');
      }
      if (maxViews.trim()) qs.set('maxViews', maxViews.trim());
      if (minEngagement.trim()) qs.set('minEngagement', minEngagement.trim());
      if (maxEngagement.trim()) qs.set('maxEngagement', maxEngagement.trim());
      if (postedWithinDays !== '') qs.set('postedWithinDays', String(postedWithinDays));
      if (debouncedKeyword) qs.set('keyword', debouncedKeyword);
      if (selectedFormat !== 'all') {
        qs.set('format', selectedFormat);
        qs.set('videoFormat', selectedFormat);
      }
      qs.set('sort', sortBy);
      qs.set('sortBy', sortBy);
      if (activeTab !== 'vault') {
        if (sortBy === 'fresh_mix') {
          qs.set('seed', sessionSeed);
        }
        qs.set('language', effectiveTargetLanguage);
      }
      qs.set('limit', String(limitVal));
      qs.set('offset', String(offsetVal));
      return qs;
    },
    [
      activeTab,
      activeProfileId,
      activeNicheSignature,
      canonicalProfileNiche,
      normalizedSecondaryNiches,
      normalizedTargetAudience,
      canonicalProfileHandle,
      canonicalProfileKeywords,
      radarScope,
      activeNicheLabel,
      selectedChannels,
      selectedFormat,
      minOutlier,
      maxOutlier,
      minViews,
      maxViews,
      minEngagement,
      maxEngagement,
      postedWithinDays,
      debouncedKeyword,
      sortBy,
      sessionSeed,
      effectiveTargetLanguage,
    ]
  );

  const queueImpression = useCallback(
    (shortcode: string, interaction: ReelInteractionType) => {
      if (!shortcode) return;
      const prev = pendingImpressionsRef.current.get(shortcode);
      if (!prev || INTERACTION_PRIORITY[interaction] >= INTERACTION_PRIORITY[prev]) {
        pendingImpressionsRef.current.set(shortcode, interaction);
      }
    },
    []
  );

  const queueSeenVideoIds = useCallback((shortcodes: string[]) => {
    for (const raw of shortcodes) {
      const code = String(raw || '').trim();
      if (!code || sentSeenIdsRef.current.has(code)) continue;
      pendingSeenIdsRef.current.add(code);
    }
  }, []);

  const activeQueueKey = useMemo(
    () =>
      buildRadarQueueKey({
        userId,
        profileId: activeProfileId || 'default',
        scope: radarScope,
        minViews: parseNumericMinViews(minViews),
        videoFormat: selectedFormat,
        sortOrder: sortBy,
        searchQuery: activeSearchQuery || debouncedKeyword || '',
      }),
    [
      userId,
      activeProfileId,
      radarScope,
      minViews,
      selectedFormat,
      sortBy,
      activeSearchQuery,
      debouncedKeyword,
    ]
  );
  const activeQueueKeyRef = useRef<string>(activeQueueKey);
  activeQueueKeyRef.current = activeQueueKey;
  const activeDeckNicheKey = useMemo(
    () =>
      normalizeNicheKey(
        activeNicheLabel.trim() ||
          canonicalProfileNiche ||
          radarStatus?.nicheLabel ||
          defaultNicheLabel ||
          'general'
      ) || 'general',
    [activeNicheLabel, canonicalProfileNiche, radarStatus?.nicheLabel, defaultNicheLabel]
  );
  const activeDeckKey = useMemo(
    () =>
      buildVideoRadarDeckKey({
        userId,
        activeProfileId: activeProfileId || 'default',
        nicheKey: activeDeckNicheKey,
        language: `${effectiveTargetLanguage}:${effectiveLanguageMode}`,
      }),
    [userId, activeProfileId, activeDeckNicheKey, effectiveTargetLanguage, effectiveLanguageMode]
  );
  const activeDeckKeyRef = useRef<string>(activeDeckKey);
  activeDeckKeyRef.current = activeDeckKey;
  const isActiveTabRef = useRef<boolean>(isActiveTab);
  isActiveTabRef.current = isActiveTab;
  const midQueuePrefetchInFlightRef = useRef<boolean>(false);

  const getCurrentDeckFilters = useCallback(
    (overrides?: Partial<VideoRadarDeckFilters>): VideoRadarDeckFilters => ({
      formatFilter: overrides?.formatFilter ?? selectedFormat,
      searchQuery: overrides?.searchQuery ?? (activeSearchQuery || debouncedKeyword || ''),
      language: overrides?.language ?? effectiveTargetLanguage,
      sortBy: overrides?.sortBy ?? sortBy,
      minViews: overrides?.minViews ?? minViews,
      postedWithinDays: overrides?.postedWithinDays ?? postedWithinDays,
      radarScope: overrides?.radarScope ?? radarScope,
      tunedEnabled: overrides?.tunedEnabled ?? tunedEnabledRef.current,
      creatorPersona: overrides?.creatorPersona ?? normalizedCreatorPersona,
    }),
    [
      selectedFormat,
      activeSearchQuery,
      debouncedKeyword,
      effectiveTargetLanguage,
      sortBy,
      minViews,
      postedWithinDays,
      radarScope,
      normalizedCreatorPersona,
    ]
  );

  const restoreRadarScrollTop = useCallback((targetScrollTop: number) => {
    if (typeof window === 'undefined') return;
    const safeTop = Math.max(0, Math.round(Number.isFinite(targetScrollTop) ? targetScrollTop : 0));
    lastActiveScrollTopRef.current = safeTop;

    if (scrollRestoreReverifyTimerRef.current !== null) {
      window.clearTimeout(scrollRestoreReverifyTimerRef.current);
      scrollRestoreReverifyTimerRef.current = null;
    }
    if (scrollRestoreUnlockTimerRef.current !== null) {
      window.clearTimeout(scrollRestoreUnlockTimerRef.current);
      scrollRestoreUnlockTimerRef.current = null;
    }

    isRestoringScrollRef.current = true;
    const setScrollSnapSuspended = (suspended: boolean) => {
      const scrollRoot = document.querySelector<HTMLElement>(
        '[data-workspace-scroll-container="true"]'
      );
      if (scrollRoot) {
        scrollRoot.style.scrollSnapType = suspended ? 'none' : '';
      }
    };
    const applyScroll = () => {
      const slot = document.querySelector<HTMLElement>('[data-testid="persistent-videoradar-slot"]');
      if (slot && (slot.classList.contains('hidden') || getComputedStyle(slot).display === 'none')) {
        return;
      }
      const scrollRoot = document.querySelector<HTMLElement>(
        '[data-workspace-scroll-container="true"]'
      );
      if (scrollRoot) {
        scrollRoot.style.scrollSnapType = 'none';
        scrollRoot.scrollTop = safeTop;
      }
    };

    setScrollSnapSuspended(true);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        applyScroll();
        scrollRestoreReverifyTimerRef.current = window.setTimeout(() => {
          scrollRestoreReverifyTimerRef.current = null;
          applyScroll();
          window.requestAnimationFrame(() => {
            setScrollSnapSuspended(false);
          });
        }, 80);
      });
    });

    scrollRestoreUnlockTimerRef.current = window.setTimeout(() => {
      scrollRestoreUnlockTimerRef.current = null;
      setScrollSnapSuspended(false);
      isRestoringScrollRef.current = false;
    }, 400);
  }, []);

  const cancelAllDwellTimers = useCallback(() => {
    for (const timer of dwellTimersRef.current.values()) {
      window.clearTimeout(timer);
    }
    dwellTimersRef.current.clear();
  }, []);

  const flushSeenVideoIds = useCallback(async () => {
    await flushPendingRadarMarkSeen(activeQueueKeyRef.current, {
      profileId: activeProfileIdRef.current,
      keepalive: true,
    });
    if (pendingSeenIdsRef.current.size === 0) return;
    const batch = Array.from(pendingSeenIdsRef.current).slice(0, 50);
    for (const id of batch) {
      pendingSeenIdsRef.current.delete(id);
      sentSeenIdsRef.current.add(id);
    }
    try {
      await aiFetch('/api/reels/mark-seen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shortcodes: batch,
          profileId: activeProfileIdRef.current,
        }),
        keepalive: true,
      });
    } catch {
      // Non-fatal: restore unsent IDs for next flush
      for (const id of batch) {
        sentSeenIdsRef.current.delete(id);
        pendingSeenIdsRef.current.add(id);
      }
    }
  }, []);

  const triggerSilentMidQueuePrefetch = useCallback(() => {
    if (
      midQueuePrefetchInFlightRef.current ||
      isLoadingMoreRef.current ||
      activeTab !== 'all' ||
      activeMode !== 'feed' ||
      selectedChannels.length > 0
    ) {
      return;
    }
    midQueuePrefetchInFlightRef.current = true;
    void Promise.resolve(loadMoreRef.current?.()).finally(() => {
      midQueuePrefetchInFlightRef.current = false;
    });
  }, [activeMode, activeTab, selectedChannels.length]);

  const markReelViewedAndCheckPrefetch = useCallback(
    (
      shortcode: string,
      opts?: { interaction?: ReelInteractionType; flushNow?: boolean }
    ) => {
      const code = String(shortcode || '').trim();
      if (!code) return;
      const interaction = opts?.interaction || 'viewed';
      markRadarShortcodeViewed(activeQueueKeyRef.current, code);
      markReelSeen(activeDeckKeyRef.current, code);
      recordClientSeenVideoIds(userId, [code]);
      recordRecentLocalSeenShortcode(code);
      if (interaction !== 'viewed' || !viewedSentRef.current.has(code)) {
        if (interaction === 'viewed') {
          viewedSentRef.current.add(code);
        }
        queueImpression(code, interaction);
      }
      if (opts?.flushNow) {
        void flushPendingRadarMarkSeen(activeQueueKeyRef.current, {
          profileId: activeProfileIdRef.current,
          keepalive: true,
        });
      }
    },
    [userId, queueImpression]
  );

  const flushImpressions = useCallback(async () => {
    if (pendingImpressionsRef.current.size === 0) return;
    const items = Array.from(pendingImpressionsRef.current.entries()).map(
      ([shortcode, interaction]) => ({ shortcode, interaction })
    );
    pendingImpressionsRef.current.clear();
    try {
      await aiFetch('/api/reels/impressions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items }),
        keepalive: true,
      });
    } catch {
      // Non-fatal: restore unsent items if transient network issue
      for (const item of items) {
        queueImpression(item.shortcode, item.interaction);
      }
    }
  }, [queueImpression]);

  const flushSchedulerRef = useRef<ReturnType<typeof createRadarFlushScheduler> | null>(null);
  const flushImpressionsRef = useRef(flushImpressions);
  flushImpressionsRef.current = flushImpressions;
  const flushSeenVideoIdsRef = useRef(flushSeenVideoIds);
  flushSeenVideoIdsRef.current = flushSeenVideoIds;
  const cancelAllDwellTimersRef = useRef(cancelAllDwellTimers);
  cancelAllDwellTimersRef.current = cancelAllDwellTimers;

  const commitVisibleViewportAsViewed = useCallback(() => {
    if (activeMode !== 'feed' || activeTab !== 'all') {
      visibleInViewportShortcodesRef.current.clear();
      return;
    }
    const candidates = new Set<string>();
    for (const code of visibleInViewportShortcodesRef.current) {
      if (code) candidates.add(code);
    }
    for (const code of dwellTimersRef.current.keys()) {
      if (code) candidates.add(code);
    }
    visibleInViewportShortcodesRef.current.clear();
    for (const code of candidates) {
      if (!viewedSentRef.current.has(code)) {
        markReelViewedAndCheckPrefetch(code, { interaction: 'viewed' });
      }
    }
  }, [activeMode, activeTab, markReelViewedAndCheckPrefetch]);
  const commitVisibleViewportAsViewedRef = useRef(commitVisibleViewportAsViewed);
  commitVisibleViewportAsViewedRef.current = commitVisibleViewportAsViewed;

  const commitRenderedReelsAsSeen = useCallback(
    async (opts?: { flushNow?: boolean }) => {
      if (activeModeRef.current !== 'feed' || activeTabRef.current !== 'all') return;
      const renderedCodes = Array.from(
        new Set(
          reelsRef.current
            .map((r) => String(r?.shortcode || '').trim())
            .filter(Boolean)
        )
      );
      if (renderedCodes.length === 0) return;

      recordClientSeenVideoIds(userId, renderedCodes);
      queueSeenVideoIds(renderedCodes);
      for (const code of renderedCodes) {
        markRadarShortcodeViewed(activeQueueKeyRef.current, code);
        markReelSeen(activeDeckKeyRef.current, code);
        if (!viewedSentRef.current.has(code)) {
          viewedSentRef.current.add(code);
          queueImpression(code, 'viewed');
        }
      }
      if (opts?.flushNow) {
        await flushSeenVideoIds().catch(() => undefined);
      }
    },
    [userId, queueSeenVideoIds, queueImpression, flushSeenVideoIds]
  );

  useEffect(() => {
    const isDocVisible = () =>
      typeof document === 'undefined' ? true : document.visibilityState === 'visible';

    const scheduler = createRadarFlushScheduler({
      intervalMs: 2000,
      isActiveTab: Boolean(isActiveTab),
      isVisible: isDocVisible(),
      onFlush: () => {
        void flushImpressionsRef.current();
        void flushSeenVideoIdsRef.current();
      },
      onPauseOrDeactivate: () => {
        commitVisibleViewportAsViewedRef.current();
        cancelAllDwellTimersRef.current();
      },
    });
    flushSchedulerRef.current = scheduler;

    const handleVisibilityChange = () => {
      scheduler.updateState({ isVisible: isDocVisible() });
    };
    const handlePageHide = () => {
      commitVisibleViewportAsViewedRef.current();
      scheduler.flushNow();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
      scheduler.destroy();
      flushSchedulerRef.current = null;
    };
  }, []);

  useEffect(() => {
    flushSchedulerRef.current?.updateState({ isActiveTab: Boolean(isActiveTab) });
  }, [isActiveTab]);

  const openReelModal = useCallback(
    (reel: GlobalReelItem) => {
      setPlayingReelId(null);
      setActiveReel(reel);
      markReelViewedAndCheckPrefetch(reel.shortcode, {
        interaction: 'played',
        flushNow: true,
      });
      void flushImpressions();
    },
    [markReelViewedAndCheckPrefetch, flushImpressions]
  );

  const handleStartInlinePlay = useCallback(
    (e: React.MouseEvent, reel: GlobalReelItem) => {
      e.stopPropagation();
      setPlayingReelId(reel.shortcode);
      markReelViewedAndCheckPrefetch(reel.shortcode, { interaction: 'played' });
    },
    [markReelViewedAndCheckPrefetch]
  );

  const [loadedBatches, setLoadedBatches] = useState<LoadedFeedBatch[]>([]);
  const prefetchControllerRef = useRef<VideoRadarPrefetchController<GlobalReelItem> | null>(null);

  const activePrefetchViewKey = useMemo(
    () =>
      [
        activeMode,
        activeTab,
        radarScope,
        selectedFormat,
        activeProfileId || 'default',
        activeNicheSignature || '',
        activeNicheLabel.trim(),
        sortBy,
        minViews,
        postedWithinDays === '' ? '' : String(postedWithinDays),
        debouncedKeyword,
        selectedChannels.join(','),
        sessionSeed,
        normalizedCreatorPersona,
        tunedEnabled ? 'tuned' : 'broad',
      ].join('|'),
    [
      activeMode,
      activeTab,
      radarScope,
      selectedFormat,
      activeProfileId,
      activeNicheSignature,
      activeNicheLabel,
      sortBy,
      minViews,
      postedWithinDays,
      debouncedKeyword,
      selectedChannels,
      sessionSeed,
      normalizedCreatorPersona,
      tunedEnabled,
    ]
  );

  const activePrefetchViewKeyRef = useRef<string>(activePrefetchViewKey);
  activePrefetchViewKeyRef.current = activePrefetchViewKey;

  const buildScopeFilterKey = useCallback(
    (
      _scope: VideoRadarScope,
      overrides?: {
        nicheLabel?: string;
        sort?: ReelsFeedSortOption;
        format?: VideoRadarFormatFilter;
        tunedEnabled?: boolean;
      }
    ) => {
      const effectiveSort = overrides?.sort ?? sortBy;
      const effectiveFmt = overrides?.format ?? selectedFormat;
      const effectiveTuned = overrides?.tunedEnabled ?? tunedEnabledRef.current;
      const effectiveNiche =
        overrides?.nicheLabel !== undefined
          ? overrides.nicheLabel.trim()
          : activeNicheLabel.trim() || canonicalProfileNiche;
      return [
        activeProfileId || 'default',
        activeNicheSignature || '',
        effectiveFmt,
        effectiveSort,
        minViews,
        maxViews,
        minOutlier,
        maxOutlier,
        minEngagement,
        maxEngagement,
        postedWithinDays === '' ? '' : String(postedWithinDays),
        debouncedKeyword,
        selectedChannels.join(','),
        `${effectiveTargetLanguage}:${effectiveLanguageMode}`,
        sessionSeed,
        effectiveNiche,
        normalizedCreatorPersona,
        effectiveTuned ? 'tuned' : 'broad',
      ].join('|');
    },
    [
      activeProfileId,
      activeNicheSignature,
      selectedFormat,
      sortBy,
      minViews,
      maxViews,
      minOutlier,
      maxOutlier,
      minEngagement,
      maxEngagement,
      postedWithinDays,
      debouncedKeyword,
      selectedChannels,
      effectiveTargetLanguage,
      sessionSeed,
      activeNicheLabel,
      canonicalProfileNiche,
      normalizedCreatorPersona,
    ]
  );

  const prefetchParamsRef = useRef({
    activeTab,
    radarScope,
    selectedFormat,
    activeProfileId,
    activeNicheSignature,
    activeNicheLabel,
    canonicalProfileNiche,
    normalizedSecondaryNiches,
    normalizedTargetAudience,
    canonicalProfileKeywords,
    radarNicheLabel: radarStatus?.nicheLabel || '',
    defaultNicheLabel,
    minViews,
    minOutlier,
    minEngagement,
    postedWithinDays,
    debouncedKeyword,
    sortBy,
    sessionSeed,
    effectiveTargetLanguage,
    effectiveLanguageMode,
    effectiveLocalShareTarget,
    creatorPersona: normalizedCreatorPersona,
    gearFormat,
    creatorDna: effectiveCreatorDnaPayload,
    tunedEnabled,
    userId,
    queueImpression,
    queueSeenVideoIds,
  });
  prefetchParamsRef.current = {
    activeTab,
    radarScope,
    selectedFormat,
    activeProfileId,
    activeNicheSignature,
    activeNicheLabel,
    canonicalProfileNiche,
    normalizedSecondaryNiches,
    normalizedTargetAudience,
    canonicalProfileKeywords,
    radarNicheLabel: radarStatus?.nicheLabel || '',
    defaultNicheLabel,
    minViews,
    minOutlier,
    minEngagement,
    postedWithinDays,
    debouncedKeyword,
    sortBy,
    sessionSeed,
    effectiveTargetLanguage,
    effectiveLanguageMode,
    effectiveLocalShareTarget,
    creatorPersona: normalizedCreatorPersona,
    gearFormat,
    creatorDna: effectiveCreatorDnaPayload,
    tunedEnabled,
    userId,
    queueImpression,
    queueSeenVideoIds,
  };

  if (!prefetchControllerRef.current) {
    prefetchControllerRef.current = new VideoRadarPrefetchController<GlobalReelItem>({
      getExtraExcludeIds: () =>
        normalizeExcludeVideoIds(
          reelsRef.current.map((r) => r.shortcode),
          VIDEO_RADAR_SEEN_MAX_IDS
        ),
      fetchNextBatch: async ({ targetBatchIndex, page, excludeIds, signal, freshPull, manualTrigger, triggerSource }) => {
        const ctx = prefetchParamsRef.current;
        const effectiveTriggerSource =
          triggerSource ?? (freshPull || manualTrigger ? 'manual' : 'prefetch');
        const isPrefetchReq = effectiveTriggerSource === 'prefetch';
        const isInitialPassivePrefetch = isPrefetchReq && targetBatchIndex <= 1;
        const effectiveNiche =
          ctx.activeNicheLabel.trim() ||
          ctx.canonicalProfileNiche ||
          ctx.radarNicheLabel ||
          ctx.defaultNicheLabel ||
          '';
        // Send ONLY currently rendered active-session shortcodes (never historical client seen IDs)
        // plus explicitly hidden (`less_like_this`) shortcodes so the server's 3-tier waterfall
        // guarantees zero duplicates in-session and never dead-ends at 12 videos.
        const sessionShownShortcodes = normalizeExcludeVideoIds(
          [...excludeIds, ...reelsRef.current.map((r) => r.shortcode)],
          VIDEO_RADAR_SEEN_MAX_IDS
        );
        const hiddenShortcodes = Array.from(hiddenShortcodesRef.current);
        const recentExcludeHandles = extractRecentCreatorHandles(reelsRef.current, 15);
        const remainingHint =
          typeof unseenRemainingRef.current === 'number' ? unseenRemainingRef.current : null;
        const isThinningCachedPool =
          (remainingHint !== null && remainingHint < 12) ||
          (lastLoadMoreAddedRef.current !== null && lastLoadMoreAddedRef.current < 6) ||
          consecutiveEmptyLiveRef.current > 0;
        const autoReplenishForScroll =
          !isInitialPassivePrefetch &&
          !isRadarLockedForFreeRef.current &&
          !freshPull &&
          !manualTrigger &&
          isThinningCachedPool;
        const res = await aiFetch('/api/reels/load-more', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal,
          body: JSON.stringify({
            tab: ctx.activeTab,
            scope: ctx.radarScope,
            format: ctx.selectedFormat,
            videoFormat: ctx.selectedFormat,
            profileId: ctx.activeProfileId || 'default',
            nicheSignature: ctx.activeNicheSignature || undefined,
            nicheLabel: effectiveNiche || undefined,
            nicheKey: normalizeNicheKey(effectiveNiche) || undefined,
            primaryNiche: ctx.canonicalProfileNiche || effectiveNiche || undefined,
            secondaryNiches:
              ctx.normalizedSecondaryNiches.length > 0 ? ctx.normalizedSecondaryNiches : undefined,
            targetAudience: ctx.normalizedTargetAudience || undefined,
            dnaKeywords:
              ctx.canonicalProfileKeywords.length > 0 ? ctx.canonicalProfileKeywords : undefined,
            creatorPersona: ctx.creatorPersona,
            gearFormat: ctx.gearFormat || undefined,
            creatorDna: ctx.creatorDna,
            tunedEnabled: ctx.tunedEnabled,
            memoryEnabled: ctx.tunedEnabled,
            page,
            batchSize: 12,
            sort: ctx.sortBy,
            minViews: parseNumericMinViews(ctx.minViews),
            minOutlier:
              Number.isFinite(Number(ctx.minOutlier)) && Number(ctx.minOutlier) > 0
                ? Number(ctx.minOutlier)
                : undefined,
            minEngagement:
              Number.isFinite(Number(ctx.minEngagement)) && Number(ctx.minEngagement) > 0
                ? Number(ctx.minEngagement)
                : undefined,
            postedWithinDays:
              ctx.postedWithinDays !== '' ? Number(ctx.postedWithinDays) : undefined,
            keyword: ctx.debouncedKeyword || undefined,
            excludeIds: sessionShownShortcodes,
            excludeShortcodes: sessionShownShortcodes,
            sessionShownShortcodes,
            hiddenShortcodes,
            excludeHandles: recentExcludeHandles,
            sessionSeed: ctx.sessionSeed,
            language: ctx.effectiveTargetLanguage,
            languageMode: ctx.effectiveLanguageMode,
            localShareTarget: ctx.effectiveLocalShareTarget,
            deferSeenTracking: true,
            allowLiveScout: Boolean(freshPull || manualTrigger),
            autoReplenish: autoReplenishForScroll,
            backgroundPrefetch: autoReplenishForScroll ? false : isPrefetchReq,
            ...(freshPull ? { freshPull: true, explicitPull: true } : {}),
            ...(manualTrigger ? { manualTrigger: true, explicitPull: true } : {}),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (signal.aborted) {
          return { reels: [], hasMore: false, keysExhausted: false, nextPage: page };
        }
        if (!res.ok) {
          if (data.code === 'DEBOUNCED_DUPLICATE') {
            return {
              reels: [],
              hasMore: true,
              keysExhausted: false,
              debouncedDuplicate: true,
              nextPage: page,
            };
          }
          if (isPlanUpgradeRequiredResponse(res, data as Record<string, unknown>)) {
            setLiveScoutLocked(true);
            setCanFetchMoreLive(false);
            setHasMoreLocal(false);
            setLiveFetchError(null);
            return { reels: [], hasMore: false, keysExhausted: true, nextPage: null };
          }
          const isExhausted =
            res.status === 402 ||
            Boolean(data.keyExhausted) ||
            Boolean(data.keysExhausted) ||
            data.code === 'ALL_SCRAPECREATORS_KEYS_EXHAUSTED' ||
            data.code === 'ALL_IG_PROVIDERS_EXHAUSTED';
          const isRateLimited =
            res.status === 429 ||
            Boolean(data.rateLimited) ||
            data.code === 'ALL_SCRAPECREATORS_KEYS_RATE_LIMITED';
          if (isExhausted || isRateLimited) {
            setLiveFetchError({
              kind: isExhausted ? 'exhausted' : 'rate_limited',
              message:
                data.error ||
                (isExhausted
                  ? 'All ScrapeCreators API keys are out of credits. Add credits or click Sync Keys in Admin -> System Status.'
                  : 'Live Instagram rate limit reached across active keys. Wait a few seconds and click Try Fresh Pull.'),
            });
            setCanFetchMoreLive(false);
            return { reels: [], hasMore: false, keysExhausted: true, nextPage: null };
          }
          throw new Error(data.error || 'Could not pull next batch from Instagram.');
        }

        const responseExhaustedKeys = Boolean(data.keysExhausted || data.keyExhausted);
        const responseRateLimited = Boolean(data.rateLimited);
        const responseUnseenRemaining =
          typeof data.unseenRemaining === 'number'
            ? data.unseenRemaining
            : typeof data.unseen_remaining === 'number'
              ? data.unseen_remaining
              : 0;
        if (
          typeof data.unseenRemaining === 'number' ||
          typeof data.unseen_remaining === 'number'
        ) {
          unseenRemainingRef.current = responseUnseenRemaining;
          setUnseenRemaining(responseUnseenRemaining);
        }
        setBackgroundScoutingActive(Boolean(data.scoutingInProgress));
        const hasCachedUnseenMore =
          Boolean(typeof data.hasMore === 'boolean' ? data.hasMore : !data.exhausted) &&
          responseUnseenRemaining > 0;
        if (responseExhaustedKeys || responseRateLimited) {
          setLiveFetchError({
            kind: responseExhaustedKeys ? 'exhausted' : 'rate_limited',
            message:
              data.keyError ||
              (responseExhaustedKeys
                ? hasCachedUnseenMore
                  ? 'ScrapeCreators API keys are out of credits. Showing unseen saved reels while live scouting is paused.'
                  : 'All ScrapeCreators API keys are currently exhausted. Add or top up a key in Doppler.'
                : 'All ScrapeCreators API keys are temporarily rate limited. Please wait a moment and click Try Fresh Pull.'),
          });
          if (!hasCachedUnseenMore) {
            setCanFetchMoreLive(false);
          }
        } else {
          setLiveFetchError(null);
        }

        const incomingReels = Array.isArray(data.reels) ? (data.reels as GlobalReelItem[]) : [];
        if (data.taste && typeof data.taste === 'object') {
          const nextMode: 'tuned_65_35' | 'broad_100' =
            data.taste.tunedMode === 'broad_100' ? 'broad_100' : 'tuned_65_35';
          const addGuided =
            typeof data.taste.tasteGuidedCount === 'number' ? data.taste.tasteGuidedCount : 0;
          const addExplore =
            typeof data.taste.explorationCount === 'number' ? data.taste.explorationCount : 0;
          const addPersona =
            typeof data.taste.personaMatchedCount === 'number' ? data.taste.personaMatchedCount : 0;
          setTasteDiagnostics((prev) => {
            if (!prev || prev.tunedMode !== nextMode) {
              return {
                tunedMode: nextMode,
                personaMatchedCount: addPersona,
                tasteGuidedCount: addGuided,
                explorationCount: addExplore,
              };
            }
            return {
              tunedMode: nextMode,
              personaMatchedCount: prev.personaMatchedCount + addPersona,
              tasteGuidedCount: prev.tasteGuidedCount + addGuided,
              explorationCount: prev.explorationCount + addExplore,
            };
          });
        }
        const serverHasMore =
          hasCachedUnseenMore ||
          (!responseExhaustedKeys &&
            !responseRateLimited &&
            (typeof data.hasMore === 'boolean' ? data.hasMore : !data.exhausted));
        const allowReplenishOnScroll =
          isPrefetchReq &&
          incomingReels.length === 0 &&
          !serverHasMore &&
          !responseExhaustedKeys &&
          !responseRateLimited &&
          !isRadarLockedForFreeRef.current;
        const nextP =
          typeof data.nextPage === 'number'
            ? data.nextPage
            : page >= 11
              ? 1
              : page + 1;
        return {
          reels: incomingReels,
          hasMore: serverHasMore,
          allowLiveReplenish: allowReplenishOnScroll,
          scoutingInProgress: Boolean(data.scoutingInProgress),
          keysExhausted: !hasCachedUnseenMore && (responseExhaustedKeys || responseRateLimited),
          nextPage: nextP,
          filterEmptyReason:
            typeof data.filterEmptyReason === 'string' ? data.filterEmptyReason : null,
          warning: typeof data.warning === 'string' ? data.warning : undefined,
        };
      },
      onBatchReady: ({ viewKey, batch, newReels, result }) => {
        if (viewKey !== activePrefetchViewKeyRef.current) return;
        const ctx = prefetchParamsRef.current;
        const existingCanonical = new Set(
          reelsRef.current.map((r) => toCanonicalVideoIdKey(r.shortcode)).filter(Boolean)
        );
        const seenIncomingCanonical = new Set<string>();
        const dedupedNewReels = newReels.filter((r) => {
          const k = toCanonicalVideoIdKey(r?.shortcode);
          if (!k || existingCanonical.has(k) || seenIncomingCanonical.has(k)) return false;
          seenIncomingCanonical.add(k);
          return true;
        });
        if (dedupedNewReels.length > 0) {
          // Do NOT eagerly mark prefetched reels as seen — viewport dwell (>=55% for >=1200ms)
          // or explicit card interaction marks them seen so unseen preloaded cards are never wasted.
          appendRadarSessionQueueItems(activeQueueKeyRef.current, dedupedNewReels, {
            hasMore: Boolean(result.hasMore) && !result.keysExhausted,
            nextPage: typeof result.nextPage === 'number' ? result.nextPage : undefined,
          });
          const { merged, addedCount: actuallyAdded } = mergeIncomingBatchWithRelaxFallback(
            reelsRef.current,
            dedupedNewReels,
            15
          );
          const existingCodes = new Set(reelsRef.current.map((r) => r.shortcode));
          const brandNewCodes = merged
            .filter((r) => !existingCodes.has(r.shortcode))
            .map((r) => r.shortcode);
          reelsRef.current = merged;
          setReels(merged);
          if (brandNewCodes.length > 0) {
            setBatchEnterDelays(buildBatchEnterDelayMap(brandNewCodes));
          }
          setNewShortcodes((prev) => {
            const next = { ...prev };
            for (const code of brandNewCodes) next[code] = true;
            return next;
          });
          if (actuallyAdded > 0) {
            setEmptyReason(null);
            setFilterEmptyReason(null);
            consecutiveEmptyLiveRef.current = 0;
            consecutiveEmptyLoadMoreRef.current = 0;
            shortPageAutoFillCountRef.current = 0;
            lastLoadMoreAddedRef.current = actuallyAdded;
            setNextDbOffset((prev) => prev + actuallyAdded);
            // Resume continuous infinite scroll automatically whenever a prefetched batch lands
            const resumedGuard = createInitialAutoScrollGuardState();
            autoScrollGuardRef.current = resumedGuard;
            setAutoScrollGuard(resumedGuard);
          }
          const snapBatches = prefetchControllerRef.current?.getSnapshot().batches ?? [];
          scopeCoordinatorRef.current.saveBucketSnapshot(ctx.radarScope, {
            reels: merged,
            canFetchMoreLive: Boolean(result.hasMore) && !result.keysExhausted,
            livePage: typeof result.nextPage === 'number' ? result.nextPage : undefined,
            loadedBatches: snapBatches,
            hasLoaded: true,
            loadedAt: Date.now(),
          });
          saveDeckSnapshot(activeDeckKeyRef.current, {
            loadedReels: merged,
            scrollTop: lastActiveScrollTopRef.current,
            hasMore: Boolean(result.hasMore) && !result.keysExhausted,
            nextPage: typeof result.nextPage === 'number' ? result.nextPage : undefined,
          });
        }
        if (typeof result.nextPage === 'number') {
          setLivePage(result.nextPage);
          livePageRef.current = result.nextPage;
        }
        setCanFetchMoreLive(Boolean(result.hasMore) && !result.keysExhausted);
        void batch;
      },
      onStateChange: (snapshot) => {
        if (snapshot.activeViewKey && snapshot.activeViewKey !== activePrefetchViewKeyRef.current) {
          return;
        }
        setLoadedBatches(snapshot.batches);
      },
    });
  }

  const fetchFeed = useCallback(
    async (opts?: {
      silent?: boolean;
      force?: boolean;
      tunedEnabledOverride?: boolean;
      allowLiveScout?: boolean;
    }) => {
      const effectiveTuned =
        typeof opts?.tunedEnabledOverride === 'boolean'
          ? opts.tunedEnabledOverride
          : tunedEnabledRef.current;
      const qs = buildFeedQueryParams(0, FEED_PAGE_SIZE);
      const targetScope = radarScope;
      const targetFilterKey = buildScopeFilterKey(targetScope, { tunedEnabled: effectiveTuned });
      const isFreshFirstDiscovery = activeTab === 'all' && selectedChannels.length === 0;
      const requestKey = `${isFreshFirstDiscovery ? 'v2-dna' : 'db'}:${normalizedCreatorPersona}:${effectiveTuned ? 'tuned' : 'broad'}:${qs.toString()}`;

      if (!opts?.force) {
        if (inFlightFeedRef.current?.key === requestKey) {
          return inFlightFeedRef.current.promise;
        }
        if (
          lastCompletedFeedRef.current &&
          lastCompletedFeedRef.current.key === requestKey &&
          Date.now() - lastCompletedFeedRef.current.at < 1800
        ) {
          return;
        }
      }

      const reqId = ++feedRequestIdRef.current;
      const { generation: scopeGen, controller } = scopeCoordinatorRef.current.beginFeedRequest();
      feedAbortControllerRef.current?.abort();
      loadMoreAbortControllerRef.current?.abort();
      isLoadingMoreRef.current = false;
      setIsLoadingMore(false);
      prefetchControllerRef.current?.abortAndReset(
        isFreshFirstDiscovery ? activePrefetchViewKey : ''
      );
      feedAbortControllerRef.current = controller;

      if (!opts?.silent) {
        setIsLoadingInitial(true);
      }
      setFeedError(null);
      setLiveFetchError(null);
      setFilterEmptyReason(null);
      setBackendUnconfigured(false);
      consecutiveEmptyLiveRef.current = 0;
      clearInitialAutoScout();
      resetAutoScrollGuard();
      setLivePage(2);
      setCanFetchMoreLive(activeTab !== 'vault');

      const run = (async () => {
        try {
          let res: Response;
          if (isFreshFirstDiscovery) {
            const effectiveNiche =
              activeNicheLabel.trim() ||
              canonicalProfileNiche ||
              radarNicheLabelRef.current ||
              defaultNicheLabel ||
              '';
            // Page-1 fetch starts a fresh session window: never hard-exclude historical
            // `user_seen_videos` (the server's 3-tier waterfall handles soft-seen ranking cleanly).
            const hiddenShortcodes = Array.from(hiddenShortcodesRef.current);
            res = await aiFetch('/api/reels/feed', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal: controller.signal,
              body: JSON.stringify({
                scope: targetScope,
                format: selectedFormat,
                videoFormat: selectedFormat,
                profileId: activeProfileId || 'default',
                nicheSignature: activeNicheSignature || undefined,
                nicheLabel: effectiveNiche || undefined,
                nicheKey: normalizeNicheKey(effectiveNiche) || undefined,
                primaryNiche: canonicalProfileNiche || effectiveNiche || undefined,
                secondaryNiches:
                  normalizedSecondaryNiches.length > 0 ? normalizedSecondaryNiches : undefined,
                targetAudience: normalizedTargetAudience || undefined,
                dnaKeywords:
                  canonicalProfileKeywords.length > 0 ? canonicalProfileKeywords : undefined,
                creatorPersona: normalizedCreatorPersona,
                gearFormat: gearFormat || undefined,
                creatorDna: effectiveCreatorDnaPayload,
                tunedEnabled: effectiveTuned,
                memoryEnabled: effectiveTuned,
                minViews: parseNumericMinViews(minViews),
                minOutlier:
                  Number.isFinite(Number(minOutlier)) && Number(minOutlier) > 0
                    ? Number(minOutlier)
                    : undefined,
                minEngagement:
                  Number.isFinite(Number(minEngagement)) && Number(minEngagement) > 0
                    ? Number(minEngagement)
                    : undefined,
                postedWithinDays: postedWithinDays !== '' ? Number(postedWithinDays) : undefined,
                keyword: debouncedKeyword || undefined,
                sort: sortBy,
                language: effectiveTargetLanguage,
                languageMode: effectiveLanguageMode,
                localShareTarget: effectiveLocalShareTarget,
                page: 1,
                batchSize: 12,
                sessionShownShortcodes: [],
                recentLocalSeenShortcodes: readRecentLocalSeenShortcodes(),
                hiddenShortcodes,
                sessionSeed,
                deferSeenTracking: true,
                ...(typeof opts?.allowLiveScout === 'boolean'
                  ? { allowLiveScout: opts.allowLiveScout }
                  : {}),
                ...(opts?.force && opts?.allowLiveScout ? { freshPull: true, explicitPull: true } : {}),
              }),
            });
          } else {
            res = await aiFetch(`/api/reels/feed?${qs.toString()}`, {
              signal: controller.signal,
            });
          }

          const data = await res.json().catch(() => ({}));
          if (
            controller.signal.aborted ||
            feedRequestIdRef.current !== reqId ||
            (activeTab === 'all' && activeScopeRef.current !== targetScope)
          ) {
            return;
          }
          setColdStartSeeding(Boolean(data.coldStartSeeding));
          if (!res.ok) {
            if (isPlanUpgradeRequiredResponse(res, data as Record<string, unknown>)) {
              setLiveScoutLocked(true);
              setCanFetchMoreLive(false);
              setHasMoreLocal(false);
              setLiveFetchError(null);
              setFeedError(null);
              openStarterRadarUpgrade();
              return;
            }
            if (res.status === 503 || data.code === 'REELS_BACKEND_UNCONFIGURED') {
              setBackendUnconfigured(true);
            }
            const isExhausted =
              res.status === 402 ||
              Boolean(data.keyExhausted) ||
              Boolean(data.keysExhausted) ||
              data.code === 'ALL_SCRAPECREATORS_KEYS_EXHAUSTED' ||
            data.code === 'ALL_IG_PROVIDERS_EXHAUSTED';
            const isRateLimited =
              res.status === 429 ||
              Boolean(data.rateLimited) ||
              data.code === 'ALL_SCRAPECREATORS_KEYS_RATE_LIMITED';
            if (isExhausted || isRateLimited) {
              setLiveFetchError({
                kind: isExhausted ? 'exhausted' : 'rate_limited',
                message:
                  data.error ||
                  (isExhausted
                    ? 'All ScrapeCreators API keys are currently exhausted. Add or top up a key in Doppler.'
                    : 'All ScrapeCreators API keys are temporarily rate limited. Please wait a moment and click Try Fresh Pull.'),
              });
              setCanFetchMoreLive(false);
            }
            throw new Error(data.error || 'Could not load Reels feed.');
          }

          const rawLoadedReels = Array.isArray(data.reels)
            ? (data.reels as GlobalReelItem[])
            : Array.isArray(data.items)
              ? (data.items as GlobalReelItem[])
              : [];
          const hiddenCanonicalSet = new Set<string>(
            Array.from(hiddenShortcodesRef.current).map((id) => toCanonicalVideoIdKey(id))
          );
          const loadedReels = isFreshFirstDiscovery
            ? rawLoadedReels.filter((item) => {
                const key = toCanonicalVideoIdKey(item?.shortcode);
                return Boolean(key) && !hiddenCanonicalSet.has(key);
              })
            : rawLoadedReels;
          reelsRef.current = loadedReels;
          setReels(loadedReels);
          const nextFilterEmptyReason =
            typeof data.filterEmptyReason === 'string' && data.filterEmptyReason.trim()
              ? data.filterEmptyReason.trim()
              : typeof data.composition?.filterEmptyReason === 'string' &&
                  data.composition.filterEmptyReason.trim()
                ? data.composition.filterEmptyReason.trim()
                : null;
          setFilterEmptyReason(loadedReels.length === 0 ? nextFilterEmptyReason : null);
          setEmptyReason(
            loadedReels.length === 0
              ? resolveBatchEmptyReason(
                  data as Record<string, unknown>,
                  hasNonDefaultVideoRadarFilters(liveFilterSnapshot, canonicalProfileNiche)
                )
              : null
          );
          setBatchEnterDelays(
            loadedReels.length > 0
              ? buildBatchEnterDelayMap(loadedReels.map((r) => r.shortcode))
              : {}
          );
          lastCompletedFeedRef.current = { key: requestKey, at: Date.now() };

          let nextBadges: Record<string, boolean> = {};
          if (isFreshFirstDiscovery && loadedReels.length > 0) {
            // Do NOT eagerly mark fetched reels as seen; viewport-seen tracker marks cards
            // only when >=55% visible for >=1200ms or upon explicit card interaction.
            const liveNewCodes = Array.isArray(data.liveNewShortcodes)
              ? (data.liveNewShortcodes as string[])
              : [];
            if (liveNewCodes.length > 0) {
              for (const code of liveNewCodes) nextBadges[code] = true;
            }
            setNewShortcodes(nextBadges);
          }

          const responseExhaustedKeys = Boolean(data.keysExhausted || data.keyExhausted);
          const responseRateLimited = Boolean(data.rateLimited);
          const nextLiveError =
            responseExhaustedKeys || responseRateLimited
              ? {
                  kind: (responseExhaustedKeys ? 'exhausted' : 'rate_limited') as
                    | 'exhausted'
                    | 'rate_limited',
                  message:
                    data.keyError ||
                    (responseExhaustedKeys
                      ? 'All ScrapeCreators API keys are currently exhausted. Showing unseen saved reels as fallback.'
                      : 'All ScrapeCreators API keys are temporarily rate limited. Please wait a moment and click Try Fresh Pull.'),
                }
              : null;
          if (nextLiveError) {
            setLiveFetchError(nextLiveError);
          }

          const nextOff = typeof data.nextOffset === 'number' ? data.nextOffset : loadedReels.length;
          const totalMatch =
            typeof data.total_matching === 'number'
              ? data.total_matching
              : typeof data.totalMatchingCount === 'number'
                ? data.totalMatchingCount
                : typeof data.total === 'number'
                  ? data.total
                  : loadedReels.length;
          const dbHasMore = isFreshFirstDiscovery
            ? false
            : typeof data.has_more_local === 'boolean'
              ? data.has_more_local
              : typeof data.hasMoreInDb === 'boolean'
                ? data.hasMoreInDb
                : nextOff < totalMatch;

          const serverLocked =
            Boolean(data.liveScoutLocked || data.starterBatchLocked) || isFreePlanTier;
          if (serverLocked && activeTab === 'all') {
            setLiveScoutLocked(true);
            setLiveFetchError(null);
            setFeedError(null);
          } else if (!isFreePlanTier) {
            setLiveScoutLocked(false);
          }
          setTotalMatching(totalMatch);
          setNextDbOffset(nextOff);
          setHasMoreLocal(serverLocked && activeTab === 'all' ? false : dbHasMore);
          const resolvedUnseen =
            typeof data.unseenRemaining === 'number'
              ? data.unseenRemaining
              : typeof data.unseen_remaining === 'number'
                ? data.unseen_remaining
                : null;
          const hasCachedUnseenMore =
            Boolean(typeof data.hasMore === 'boolean' ? data.hasMore : !data.exhausted) &&
            typeof resolvedUnseen === 'number' &&
            resolvedUnseen > 0;
          const nextCanFetchMoreLive =
            activeTab !== 'vault' &&
            !(serverLocked && activeTab === 'all') &&
            (hasCachedUnseenMore ||
              (!responseExhaustedKeys &&
                !responseRateLimited &&
                (typeof data.hasMore === 'boolean' ? data.hasMore : true)));
          const resolvedNextPage = typeof data.nextPage === 'number' ? data.nextPage : 2;
          setCanFetchMoreLive(nextCanFetchMoreLive);
          setLivePage(resolvedNextPage);
          unseenRemainingRef.current = resolvedUnseen;
          setUnseenRemaining(resolvedUnseen);
          lastLoadMoreAddedRef.current = null;
          setBackgroundScoutingActive(Boolean(data.scoutingInProgress));

          // Store loaded batch in persistent Session Queue & prefetch Batch 1 silently in the background
          if (isFreshFirstDiscovery && loadedReels.length > 0) {
            setRadarSessionQueueItems(activeQueueKeyRef.current, loadedReels, {
              hasMore: nextCanFetchMoreLive,
              nextPage: resolvedNextPage,
            });
            void prefetchControllerRef.current?.registerInitialBatch(
              activePrefetchViewKey,
              loadedReels,
              {
                hasMore: nextCanFetchMoreLive,
                keysExhausted:
                  serverLocked || (!hasCachedUnseenMore && (responseExhaustedKeys || responseRateLimited)),
                nextPage: resolvedNextPage,
                autoPrefetchBatch1: !serverLocked,
              }
            );
            scopeCoordinatorRef.current.commitFeedResponse(
              scopeGen,
              targetScope,
              targetFilterKey,
              {
                reels: loadedReels,
                newShortcodes: nextBadges,
                totalMatching: totalMatch,
                nextDbOffset: nextOff,
                hasMoreLocal: dbHasMore,
                canFetchMoreLive: nextCanFetchMoreLive,
                livePage: resolvedNextPage,
                liveFetchError: nextLiveError,
                feedError: null,
                unseenRemaining: resolvedUnseen,
                loadedBatches: prefetchControllerRef.current?.getSnapshot().batches ?? [],
              }
            );
            saveDeckSnapshot(activeDeckKeyRef.current, {
              loadedReels,
              scrollTop: lastActiveScrollTopRef.current,
              hasMore: nextCanFetchMoreLive,
              nextPage: resolvedNextPage,
              activeFilters: getCurrentDeckFilters({ tunedEnabled: effectiveTuned }),
            });
          } else if (
            isFreshFirstDiscovery &&
            loadedReels.length === 0 &&
            !responseExhaustedKeys &&
            !responseRateLimited &&
            !debouncedKeyword.trim() &&
            (Boolean(data.scoutingInProgress) || Boolean(data.coldStartSeeding))
          ) {
            // Auto-recover from an empty Page-1 while background scouting is running (or eligible)
            // instead of dead-ending on "No unseen Reels available right now" and forcing a Batch New click.
            const effectiveNiche =
              activeNicheLabel.trim() ||
              canonicalProfileNiche ||
              radarNicheLabelRef.current ||
              defaultNicheLabel ||
              '';
            const autoScoutController = new AbortController();
            initialAutoScoutAbortRef.current = autoScoutController;
            setIsAutoScoutingInitial(true);
            setEmptyReason(null);

            const retryDelaysMs = Boolean(data.scoutingInProgress)
              ? [2_000, 3_500, 5_000]
              : [400, 3_000, 4_500];

            void (async () => {
              let recovered = false;
              let lastAutoPayload: Record<string, unknown> = data as Record<string, unknown>;
              try {
                for (let idx = 0; idx < retryDelaysMs.length; idx += 1) {
                  const delayMs = retryDelaysMs[idx];
                  await new Promise<void>((resolve) => {
                    if (autoScoutController.signal.aborted) {
                      resolve();
                      return;
                    }
                    const tid = window.setTimeout(() => {
                      initialAutoScoutTimerRef.current = null;
                      resolve();
                    }, delayMs);
                    initialAutoScoutTimerRef.current = tid;
                    autoScoutController.signal.addEventListener(
                      'abort',
                      () => {
                        window.clearTimeout(tid);
                        initialAutoScoutTimerRef.current = null;
                        resolve();
                      },
                      { once: true }
                    );
                  });

                  if (
                    autoScoutController.signal.aborted ||
                    feedRequestIdRef.current !== reqId ||
                    activeScopeRef.current !== targetScope
                  ) {
                    return;
                  }

                  const retryHiddenShortcodes = Array.from(hiddenShortcodesRef.current);
                  const retryRes = await aiFetch('/api/reels/feed', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    signal: autoScoutController.signal,
                    body: JSON.stringify({
                      scope: targetScope,
                      format: selectedFormat,
                      profileId: activeProfileId || 'default',
                      nicheSignature: activeNicheSignature || undefined,
                      nicheLabel: effectiveNiche || undefined,
                      nicheKey: normalizeNicheKey(effectiveNiche) || undefined,
                      primaryNiche: canonicalProfileNiche || effectiveNiche || undefined,
                      secondaryNiches:
                        normalizedSecondaryNiches.length > 0 ? normalizedSecondaryNiches : undefined,
                      targetAudience: normalizedTargetAudience || undefined,
                      dnaKeywords:
                        canonicalProfileKeywords.length > 0 ? canonicalProfileKeywords : undefined,
                      creatorPersona: normalizedCreatorPersona,
                      gearFormat: gearFormat || undefined,
                      creatorDna: effectiveCreatorDnaPayload,
                      tunedEnabled: effectiveTuned,
                      minViews: parseNumericMinViews(minViews),
                      postedWithinDays:
                        postedWithinDays !== '' ? Number(postedWithinDays) : undefined,
                      keyword: debouncedKeyword || undefined,
                      sort: sortBy,
                      language: effectiveTargetLanguage,
                      page: 1,
                      batchSize: 12,
                      sessionShownShortcodes: [],
                      hiddenShortcodes: retryHiddenShortcodes,
                      sessionSeed,
                      deferSeenTracking: true,
                      allowLiveScout: false,
                    }),
                  });
                  if (!retryRes.ok) {
                    const errBody = (await retryRes.json().catch(() => ({}))) as Record<string, unknown>;
                    if (
                      retryRes.status === 402 ||
                      retryRes.status === 429 ||
                      Boolean(errBody.keysExhausted || errBody.keyExhausted || errBody.rateLimited)
                    ) {
                      setCanFetchMoreLive(false);
                    }
                    break;
                  }
                  const retryData = (await retryRes.json().catch(() => ({}))) as Record<string, unknown>;
                  if (
                    autoScoutController.signal.aborted ||
                    feedRequestIdRef.current !== reqId ||
                    activeScopeRef.current !== targetScope
                  ) {
                    return;
                  }
                  lastAutoPayload = retryData;
                  const retryReels = Array.isArray(retryData.reels)
                    ? (retryData.reels as GlobalReelItem[])
                    : [];
                  const retryExhausted = Boolean(retryData.keysExhausted || retryData.keyExhausted);
                  const retryRateLimited = Boolean(retryData.rateLimited);
                  if (retryReels.length > 0) {
                    recovered = true;
                    reelsRef.current = retryReels;
                    setReels(retryReels);
                    setEmptyReason(null);
                    setFilterEmptyReason(null);
                    setColdStartSeeding(false);
                    setBatchEnterDelays(buildBatchEnterDelayMap(retryReels.map((r) => r.shortcode)));
                    const retryHasMore =
                      !retryExhausted &&
                      !retryRateLimited &&
                      (typeof retryData.hasMore === 'boolean' ? retryData.hasMore : true);
                    const retryNextPage =
                      typeof retryData.nextPage === 'number' ? retryData.nextPage : 2;
                    setCanFetchMoreLive(retryHasMore);
                    setLivePage(retryNextPage);
                    setRadarSessionQueueItems(activeQueueKeyRef.current, retryReels, {
                      hasMore: retryHasMore,
                      nextPage: retryNextPage,
                    });
                    void prefetchControllerRef.current?.registerInitialBatch(
                      activePrefetchViewKey,
                      retryReels,
                      {
                        hasMore: retryHasMore,
                        keysExhausted: retryExhausted || retryRateLimited,
                        nextPage: retryNextPage,
                        autoPrefetchBatch1: true,
                      }
                    );
                    scopeCoordinatorRef.current.commitFeedResponse(
                      scopeGen,
                      targetScope,
                      targetFilterKey,
                      {
                        reels: retryReels,
                        newShortcodes: {},
                        totalMatching: retryReels.length,
                        nextDbOffset: retryReels.length,
                        hasMoreLocal: false,
                        canFetchMoreLive: retryHasMore,
                        livePage: retryNextPage,
                        liveFetchError: null,
                        feedError: null,
                        unseenRemaining:
                          typeof retryData.unseenRemaining === 'number'
                            ? retryData.unseenRemaining
                            : null,
                        loadedBatches: prefetchControllerRef.current?.getSnapshot().batches ?? [],
                      }
                    );
                    break;
                  }
                  if (retryExhausted || retryRateLimited || !retryData.scoutingInProgress) {
                    break;
                  }
                }
              } catch {
                // Aborted or transient error -> fall through cleanly
              } finally {
                if (initialAutoScoutAbortRef.current === autoScoutController) {
                  initialAutoScoutAbortRef.current = null;
                }
                if (!autoScoutController.signal.aborted && feedRequestIdRef.current === reqId) {
                  setIsAutoScoutingInitial(false);
                  if (!recovered && reelsRef.current.length === 0) {
                    setEmptyReason(
                      resolveBatchEmptyReason(
                        lastAutoPayload,
                        hasNonDefaultVideoRadarFilters(liveFilterSnapshot, canonicalProfileNiche)
                      )
                    );
                  }
                }
              }
            })();
          }

          if (Array.isArray(data.creators)) {
            setCreators(data.creators as GlobalCreatorItem[]);
          }
          if (Array.isArray(data.trackedHandles)) {
            const normHandles = Array.from(buildTrackedHandleSet(data.trackedHandles as string[]));
            setTrackedHandles(normHandles);
          }
          if (data.taste && typeof data.taste === 'object') {
            if (typeof data.taste.signalCount === 'number') {
              setTasteSignalCount(data.taste.signalCount);
            }
            if (typeof data.taste.positiveSignalCount === 'number') {
              setTastePositiveSignalCount(data.taste.positiveSignalCount);
            } else if (Array.isArray(data.likedVideoIds)) {
              setTastePositiveSignalCount(data.likedVideoIds.length);
            }
            const flatFormats = Array.isArray(data.taste.topFormats)
              ? data.taste.topFormats
              : Array.isArray(data.taste.summary?.topFormats)
                ? data.taste.summary.topFormats
                : [];
            const flatAngles = Array.isArray(data.taste.topAngles)
              ? data.taste.topAngles
              : Array.isArray(data.taste.summary?.topAngles)
                ? data.taste.summary.topAngles
                : [];
            const flatClusters = Array.isArray(data.taste.topClusters)
              ? data.taste.topClusters
              : Array.isArray(data.taste.summary?.topClusters)
                ? data.taste.summary.topClusters
                : [];
            setTasteSummary({
              topFormats: flatFormats,
              topAngles: flatAngles,
              topClusters: flatClusters,
            });
            setTasteDiagnostics({
              tunedMode: data.taste.tunedMode === 'broad_100' ? 'broad_100' : 'tuned_65_35',
              personaMatchedCount:
                typeof data.taste.personaMatchedCount === 'number'
                  ? data.taste.personaMatchedCount
                  : 0,
              tasteGuidedCount:
                typeof data.taste.tasteGuidedCount === 'number' ? data.taste.tasteGuidedCount : 0,
              explorationCount:
                typeof data.taste.explorationCount === 'number' ? data.taste.explorationCount : 0,
            });
          }
          if (Array.isArray(data.likedVideoIds)) {
            const nextLiked: Record<string, boolean> = {};
            for (const rawId of data.likedVideoIds) {
              const key = toCanonicalVideoIdKey(String(rawId || ''));
              if (key) nextLiked[key] = true;
            }
            setLikedVideoIdsMap(nextLiked);
          }
        } catch (err) {
          if ((err as { name?: string })?.name === 'AbortError' || feedRequestIdRef.current !== reqId) {
            return;
          }
          setFeedError(err instanceof Error ? err.message : 'Unable to load Reels feed.');
        } finally {
          if (inFlightFeedRef.current?.key === requestKey) {
            inFlightFeedRef.current = null;
          }
          if (feedRequestIdRef.current === reqId) {
            setIsLoadingInitial(false);
            setIsAdaptingNiche(false);
          }
        }
      })();

      inFlightFeedRef.current = { key: requestKey, promise: run };
      return run;
    },
    [
      activeTab,
      selectedChannels.length,
      buildFeedQueryParams,
      buildScopeFilterKey,
      activeNicheLabel,
      canonicalProfileNiche,
      defaultNicheLabel,
      userId,
      radarScope,
      selectedFormat,
      activeProfileId,
      activeNicheSignature,
      normalizedSecondaryNiches,
      normalizedTargetAudience,
      canonicalProfileKeywords,
      minViews,
      postedWithinDays,
      debouncedKeyword,
      sortBy,
      effectiveTargetLanguage,
      normalizedCreatorPersona,
      gearFormat,
      effectiveCreatorDnaPayload,
      sessionSeed,
      queueImpression,
      queueSeenVideoIds,
      activePrefetchViewKey,
      getCurrentDeckFilters,
      isFreePlanTier,
      openStarterRadarUpgrade,
    ]
  );

  const executeUniversalSearch = useCallback(
    async (
      queryOverride?: string,
      scopeOverride?: UniversalSearchScope,
      opts?: {
        live?: boolean;
        allowAutoLive?: boolean;
        livePage?: number;
        silent?: boolean;
        laneState?: UniversalSearchLaneState;
        excludeShortcodes?: string[];
        freshPull?: boolean;
      }
    ) => {
      const q = (
        queryOverride ??
        activeSearchQueryRef.current ??
        universalQueryRef.current
      ).trim();
      const scopeToUse = scopeOverride ?? universalScopeRef.current;
      const currentSort = sortByRef.current;
      const currentMinViews = minViewsRef.current;
      if (!q) {
        setIsLoadingInitial(false);
        return;
      }

      // Cancel stale feed & batch-ahead prefetches so a slow background feed response never overwrites search results
      feedAbortControllerRef.current?.abort();
      prefetchControllerRef.current?.abortAndReset('');
      const reqId = ++searchRequestIdRef.current;
      searchAbortControllerRef.current?.abort();
      const controller = new AbortController();
      searchAbortControllerRef.current = controller;

      searchOriginRef.current = 'universal';
      if (!opts?.silent) {
        setIsLoadingInitial(true);
        // Clear previous Discover feed cards immediately so stale unfiltered cards never render under an active search
        reelsRef.current = [];
        setReels([]);
      }
      setLocalPreview(null);
      setFeedError(null);
      setLiveFetchError(null);
      consecutiveEmptyLiveRef.current = 0;
      hasAutoRetriedEmptyRef.current = false;
      setSearchEmptyNeedsClick(false);

      const requestedLivePage = opts?.livePage ?? 1;
      const forceLive = opts?.live !== false;
      const allowAutoLive = opts?.allowAutoLive ?? forceLive;
      const parsedIntent = detectUniversalSearchIntent(q, scopeToUse);
      const initialLaneState =
        opts?.laneState ??
        createInitialUniversalLaneState(parsedIntent.intent, requestedLivePage);

      try {
        const res = await aiFetch('/api/reels/universal-search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            query: q,
            scope: scopeToUse,
            mode: forceLive ? 'live' : 'local',
            localOnly: !forceLive,
            live: forceLive,
            sort: toSearchApiSortParam(currentSort),
            min_views: parseNumericMinViews(currentMinViews),
            offset: 0,
            limit: SEARCH_PAGE_SIZE,
            seed: sessionSeed,
            force_live: forceLive,
            allow_auto_live: allowAutoLive,
            live_page: requestedLivePage,
            exclude_shortcodes: opts?.excludeShortcodes ?? [],
            lane_state: initialLaneState,
            language: effectiveTargetLanguage,
            ...(opts?.freshPull ? { freshPull: true } : {}),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (controller.signal.aborted || searchRequestIdRef.current !== reqId) return;
        if (!res.ok) {
          if (isPlanUpgradeRequiredResponse(res, data as Record<string, unknown>)) {
            setLiveScoutLocked(true);
            setHasMoreSearch(false);
            setCanFetchMoreLive(false);
            setLiveFetchError(null);
            return;
          }
          const isExhausted =
            res.status === 402 ||
            Boolean(data.keyExhausted) ||
            data.code === 'ALL_SCRAPECREATORS_KEYS_EXHAUSTED' ||
            data.code === 'ALL_IG_PROVIDERS_EXHAUSTED';
          const isRateLimited =
            res.status === 429 ||
            Boolean(data.rateLimited) ||
            data.code === 'ALL_SCRAPECREATORS_KEYS_RATE_LIMITED';
          const errMsg =
            data.error ||
            (isExhausted
              ? 'All ScrapeCreators API keys are out of credits. Add credits or click Sync Keys in Admin -> System Status.'
              : isRateLimited
                ? 'Live Instagram search is temporarily rate-limited across active keys. Wait a few seconds and click Try Fresh Pull.'
                : 'Universal search failed.');
          setLiveFetchError({
            kind: isExhausted ? 'exhausted' : isRateLimited ? 'rate_limited' : 'error',
            message: errMsg,
          });
          setHasMoreSearch(false);
          setCanFetchMoreLive(false);
          throw new Error(errMsg);
        }
        const foundReels = Array.isArray(data.reels)
          ? (data.reels as GlobalReelItem[])
          : Array.isArray(data.items)
            ? (data.items as GlobalReelItem[])
            : [];
        const foundCreators = Array.isArray(data.creators)
          ? (data.creators as UniversalSearchCreatorMatch[])
          : [];
        const resolvedSource: 'local_cache' | 'live_instagram' =
          data.source === 'live_instagram' || data.liveFetched
            ? 'live_instagram'
            : 'local_cache';
        const totalMatch =
          typeof data.total_matching === 'number' ? data.total_matching : foundReels.length;
        const newlyAddedCodes = Array.isArray(data.newly_added_shortcodes)
          ? (data.newly_added_shortcodes as string[])
          : [];
        const nextLaneState = (data.lane_state ?? initialLaneState) as UniversalSearchLaneState;
        const serverHasMore =
          typeof data.has_more === 'boolean' ? data.has_more : true;
        const serverLiveCount =
          typeof data.live_count === 'number' ? data.live_count : newlyAddedCodes.length;
        const serverLocalCount =
          typeof data.local_count === 'number'
            ? data.local_count
            : Math.max(0, foundReels.length - serverLiveCount);

        const serverIsZeroMatch =
          Boolean(data.isZeroMatch) || (foundReels.length === 0 && foundCreators.length === 0);
        const effectiveFoundReels = serverIsZeroMatch ? [] : foundReels;
        const effectiveFoundCreators = serverIsZeroMatch ? [] : foundCreators;
        const effectiveTotalMatch = serverIsZeroMatch ? 0 : totalMatch;
        const effectiveServerHasMore = serverIsZeroMatch ? false : serverHasMore;

        if (!serverIsZeroMatch && newlyAddedCodes.length > 0) {
          setNewShortcodes(() => {
            const next: Record<string, boolean> = {};
            for (const code of newlyAddedCodes) next[code] = true;
            return next;
          });
        } else {
          setNewShortcodes({});
        }

        reelsRef.current = effectiveFoundReels;
        setReels(effectiveFoundReels);
        laneStateRef.current = nextLaneState;
        setLaneState(nextLaneState);
        setMatchedCreators(effectiveFoundCreators);
        setActiveMode('search');
        setActiveSearchQuery(q);
        setTotalMatching(effectiveTotalMatch);
        setNextDbOffset(effectiveFoundReels.length);
        setHasMoreLocal(false);
        setHasMoreSearch(effectiveServerHasMore);
        setCanFetchMoreLive(effectiveServerHasMore);
        setLivePage(
          typeof data.next_live_page === 'number'
            ? data.next_live_page
            : requestedLivePage + 1
        );
        setActiveSearchMeta({
          liveFetched: resolvedSource === 'live_instagram',
          source: resolvedSource,
          cachedCount:
            typeof data.cached_count === 'number'
              ? data.cached_count
              : typeof data.cachedCount === 'number'
                ? data.cachedCount
                : effectiveTotalMatch,
          totalMatching: effectiveTotalMatch,
          creditsUsed: typeof data.creditsUsed === 'number' ? data.creditsUsed : 0,
          newlyAddedCount: serverIsZeroMatch ? 0 : newlyAddedCodes.length,
          livePageShown: requestedLivePage,
          liveCount: serverIsZeroMatch ? 0 : serverLiveCount,
          localCount: serverIsZeroMatch ? 0 : serverLocalCount,
          lane: nextLaneState.lane || 'popular',
          intent:
            typeof data.resolved_scope === 'string'
              ? data.resolved_scope
              : typeof data.intent === 'string'
                ? data.intent
                : 'topic',
          isZeroMatch: serverIsZeroMatch,
        });
        if (data.keyExhausted || data.rateLimited) {
          const isRateLimited = Boolean(data.rateLimited);
          setLiveFetchError({
            kind: isRateLimited ? 'rate_limited' : 'exhausted',
            message:
              typeof data.keyError === 'string' && data.keyError.trim()
                ? data.keyError
                : isRateLimited
                  ? 'Live Instagram search hit a temporary rate limit across active keys. Wait a few seconds and click Try Fresh Pull.'
                  : 'All ScrapeCreators API keys are out of credits. Add credits or click Sync Keys in Admin -> System Status.',
          });
        }
        setLocalPreview(null);
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError' || searchRequestIdRef.current !== reqId) {
          return;
        }
        const msg = err instanceof Error ? err.message : 'Universal search failed.';
        setLiveFetchError((prev) => prev ?? { kind: 'error', message: msg });
        showToast(msg);
      } finally {
        if (searchRequestIdRef.current === reqId) {
          setIsLoadingInitial(false);
        }
      }
    },
    [sessionSeed, showToast, effectiveTargetLanguage]
  );

  const scrollRadarToTop = useCallback((behavior: ScrollBehavior = 'smooth') => {
    if (typeof window === 'undefined') return;
    const scrollRoot = document.querySelector<HTMLElement>(
      '[data-workspace-scroll-container="true"]'
    );
    if (scrollRoot) {
      scrollRoot.scrollTo({ top: 0, behavior });
    }
    window.scrollTo({ top: 0, behavior });
  }, []);

  useEffect(() => {
    if (!showFiltersPanel && pendingScrollTopAfterApplyRef.current) {
      pendingScrollTopAfterApplyRef.current = false;
      scrollRadarToTop('auto');
    }
  }, [showFiltersPanel, scrollRadarToTop]);

  const resetAndLoadFreshRadar = useCallback(() => {
    lastActiveScrollTopRef.current = 0;
    clearDeckSnapshot(activeDeckKeyRef.current);
    scrollRadarToTop('auto');
    cancelAllDwellTimers();
    setPlayingReelId(null);
    setActiveReel(null);
    setShowTunedPopover(false);
    setShowFiltersPanel(false);

    // Explicit fresh reset flushes pending truly-viewed shortcodes to /api/reels/mark-seen
    // and clears the active session queue key so a fresh batch loads cleanly from the top.
    void resetRadarSessionQueueKey(activeQueueKeyRef.current, {
      profileId: activeProfileIdRef.current,
      keepalive: true,
    });
    void flushImpressions();
    void flushSeenVideoIds();

    scopeCoordinatorRef.current.invalidateAll();
    feedAbortControllerRef.current?.abort();
    loadMoreAbortControllerRef.current?.abort();
    searchAbortControllerRef.current?.abort();
    prefetchControllerRef.current?.abortAndReset('');
    feedRequestIdRef.current += 1;
    searchRequestIdRef.current += 1;
    pendingSearchFetchOptsRef.current = null;
    inFlightFeedRef.current = null;
    lastCompletedFeedRef.current = null;
    isLoadingMoreRef.current = false;
    skipNextAutoFetchScopeRef.current = null;
    hasAutoRetriedEmptyRef.current = false;
    consecutiveEmptyLiveRef.current = 0;

    reelsRef.current = [];
    setReels([]);
    setLoadedBatches([]);
    setNewShortcodes({});
    setIsLoadingMore(false);
    setTotalMatching(0);
    setNextDbOffset(0);
    setHasMoreLocal(false);
    setCanFetchMoreLive(true);
    setUnseenRemaining(null);
    setFeedError(null);
    setLiveFetchError(null);
    setMatchedCreators([]);
    setLocalPreview(null);
    setActiveSearchMeta(null);
    setActiveSearchQuery(null);
    setUniversalQuery('');
    setSelectedChannels([]);
    setActiveMode('feed');
    setActiveTab('all');
    setShowBackToTop(false);
    setIsLoadingInitial(true);

    pendingFreshForcePullRef.current = true;
    setSessionSeed(createFreshSessionSeed());
  }, [cancelAllDwellTimers, flushImpressions, flushSeenVideoIds, scrollRadarToTop]);

  useEffect(() => {
    if (freshResetNonce === lastHandledFreshResetNonceRef.current) return;
    lastHandledFreshResetNonceRef.current = freshResetNonce;
    resetAndLoadFreshRadar();
  }, [freshResetNonce, resetAndLoadFreshRadar]);

  // Publish active VideoRadar queue metadata so App-level background warmer can politely
  // pre-batch warm Supabase reels while the user works in Studio / Vault / Board / Carousels.
  useEffect(() => {
    if (activeMode !== 'feed' || activeTab !== 'all' || selectedChannels.length > 0) return;
    const effectiveNiche =
      activeNicheLabel.trim() ||
      canonicalProfileNiche ||
      radarNicheLabelRef.current ||
      defaultNicheLabel ||
      '';
    setActiveRadarQueueContext({
      queueKey: activeQueueKey,
      userId,
      profileId: activeProfileId || 'default',
      payload: {
        tab: 'all',
        scope: radarScope,
        format: selectedFormat,
        profileId: activeProfileId || 'default',
        nicheSignature: activeNicheSignature || undefined,
        nicheLabel: effectiveNiche || undefined,
        nicheKey: normalizeNicheKey(effectiveNiche) || undefined,
        primaryNiche: canonicalProfileNiche || effectiveNiche || undefined,
        secondaryNiches:
          normalizedSecondaryNiches.length > 0 ? normalizedSecondaryNiches : undefined,
        targetAudience: normalizedTargetAudience || undefined,
        dnaKeywords:
          canonicalProfileKeywords.length > 0 ? canonicalProfileKeywords : undefined,
        batchSize: 12,
        sort: sortBy,
        minViews: parseNumericMinViews(minViews),
        postedWithinDays: postedWithinDays !== '' ? Number(postedWithinDays) : undefined,
        keyword: debouncedKeyword || undefined,
        sessionSeed,
        language: effectiveTargetLanguage,
      },
    });
  }, [
    activeMode,
    activeTab,
    selectedChannels.length,
    activeQueueKey,
    userId,
    activeProfileId,
    radarScope,
    selectedFormat,
    activeNicheSignature,
    activeNicheLabel,
    canonicalProfileNiche,
    defaultNicheLabel,
    normalizedSecondaryNiches,
    normalizedTargetAudience,
    canonicalProfileKeywords,
    sortBy,
    minViews,
    postedWithinDays,
    debouncedKeyword,
    sessionSeed,
    effectiveTargetLanguage,
  ]);

  // Continuously persist VideoRadar scrollTop (throttled 150ms) from the exact workspace scroll container.
  useEffect(() => {
    if (typeof window === 'undefined' || !isActiveTab) return;
    const scrollRoot = document.querySelector<HTMLElement>(
      '[data-workspace-scroll-container="true"]'
    );
    if (!scrollRoot) return;

    let throttleTimer: number | null = null;
    const isSlotHidden = () => {
      const slot = document.querySelector<HTMLElement>('[data-testid="persistent-videoradar-slot"]');
      return Boolean(slot && (slot.classList.contains('hidden') || getComputedStyle(slot).display === 'none'));
    };
    const handleScroll = () => {
      if (!isActiveTabRef.current || isRestoringScrollRef.current || isSlotHidden()) return;
      const top = Math.max(0, Math.round(scrollRoot.scrollTop));
      lastActiveScrollTopRef.current = top;
      if (throttleTimer !== null) return;
      throttleTimer = window.setTimeout(() => {
        throttleTimer = null;
        if (!isActiveTabRef.current || isRestoringScrollRef.current || isSlotHidden()) return;
        updateDeckScrollTop(activeDeckKeyRef.current, lastActiveScrollTopRef.current);
        // Fast-scroll seen capture: mark cards whose bottom already scrolled above the viewport top
        // so fast swipers don't get the exact same unseen cards again on reloads or fresh pulls.
        if (activeModeRef.current === 'feed' && activeTabRef.current === 'all') {
          const viewportTop = scrollRoot.getBoundingClientRect().top;
          for (const [code, cardEl] of cardRefsMap.current.entries()) {
            if (!code || viewedSentRef.current.has(code) || !cardEl?.isConnected) continue;
            const rect = cardEl.getBoundingClientRect();
            if (rect.height > 0 && rect.bottom <= viewportTop + 40) {
              markReelViewedAndCheckPrefetch(code, { interaction: 'viewed' });
            }
          }
        }
      }, 150);
    };

    scrollRoot.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      scrollRoot.removeEventListener('scroll', handleScroll);
      if (throttleTimer !== null) {
        window.clearTimeout(throttleTimer);
        throttleTimer = null;
      }
    };
  }, [isActiveTab, activeDeckKey]);

  // Zero-Refetch Tab Switch & Exact Scroll Restore:
  // - On leave: cancel dwell timers, persist exact scrollTop into RAM + localStorage, flush impressions.
  // - On return: hydrate exact loadedReels from RAM deck in 0ms with ZERO /api/reels/feed calls and restore scrollTop.
  const prevActiveTabRef = useRef<boolean>(isActiveTab);
  useEffect(() => {
    const wasActive = prevActiveTabRef.current;
    prevActiveTabRef.current = isActiveTab;
    if (wasActive === isActiveTab) return;

    if (!isActiveTab) {
      cancelAllDwellTimers();
      const scrollRoot =
        typeof document !== 'undefined'
          ? document.querySelector<HTMLElement>('[data-workspace-scroll-container="true"]')
          : null;
      const slot =
        typeof document !== 'undefined'
          ? document.querySelector<HTMLElement>('[data-testid="persistent-videoradar-slot"]')
          : null;
      const slotHidden = Boolean(
        slot && (slot.classList.contains('hidden') || getComputedStyle(slot).display === 'none')
      );
      const capturedTop =
        scrollRoot && !slotHidden && scrollRoot.scrollTop > 0
          ? Math.round(scrollRoot.scrollTop)
          : lastActiveScrollTopRef.current;
      lastActiveScrollTopRef.current = capturedTop;
      updateDeckScrollTop(activeDeckKeyRef.current, capturedTop);
      void flushImpressions();
      void flushSeenVideoIds();
      return;
    }

    if (
      activeMode !== 'feed' ||
      activeTab !== 'all' ||
      selectedChannels.length > 0 ||
      pendingFreshForcePullRef.current
    ) {
      return;
    }

    const ramDeck = loadDeckSnapshot(activeDeckKeyRef.current);
    if (ramDeck && ramDeck.source === 'ram' && ramDeck.loadedReels.length > 0) {
      reelsRef.current = ramDeck.loadedReels;
      setReels(ramDeck.loadedReels);
      setCanFetchMoreLive(ramDeck.hasMore);
      setLivePage(ramDeck.nextPage);
      setIsLoadingInitial(false);
      restoreRadarScrollTop(Math.max(ramDeck.scrollTop, lastActiveScrollTopRef.current));
      return;
    }

    if (reelsRef.current.length > 0 && lastActiveScrollTopRef.current > 0) {
      restoreRadarScrollTop(lastActiveScrollTopRef.current);
    }
  }, [
    isActiveTab,
    activeMode,
    activeTab,
    selectedChannels.length,
    cancelAllDwellTimers,
    flushImpressions,
    flushSeenVideoIds,
    restoreRadarScrollTop,
  ]);

  // Trigger unified reload whenever mode, submitted query, or filter/sort controls change.
  // Explicit search submit sets `pendingSearchFetchOptsRef` so initial submit never double-fires,
  // and typing in the search input NEVER aborts or overwrites in-flight universal-search requests.
  useEffect(() => {
    if (activeMode === 'search' && activeSearchQuery) {
      if (searchOriginRef.current === 'creator_preview') return;
      const pendingOpts = pendingSearchFetchOptsRef.current;
      pendingSearchFetchOptsRef.current = null;
      void executeUniversalSearch(activeSearchQuery, universalScope, {
        live: pendingOpts?.forceLive ?? true,
        allowAutoLive: pendingOpts?.allowAutoLive ?? true,
        livePage: pendingOpts?.livePage ?? 1,
      });
      return;
    }
    searchAbortControllerRef.current?.abort();
    const forceFreshPull = pendingFreshForcePullRef.current;
    pendingFreshForcePullRef.current = false;
    if (
      !forceFreshPull &&
      activeTab === 'all' &&
      skipNextAutoFetchScopeRef.current === radarScope &&
      reelsRef.current.length > 0
    ) {
      skipNextAutoFetchScopeRef.current = null;
      return;
    }
    skipNextAutoFetchScopeRef.current = null;

    // Stateful Tab-Switch Session Restore (0 network calls):
    // Restores in-session `loadedReels[]`, `activeFilters`, `hasMore`, and exact `scrollTop`
    // across Discover -> Studio -> Discover switches. All pagination flows through the single server waterfall.
    if (!forceFreshPull && activeMode === 'feed' && activeTab === 'all' && selectedChannels.length === 0) {
      const currentFilters = getCurrentDeckFilters();
      const deckSnap = loadDeckSnapshot(activeDeckKey);
      const filtersMatchSnapshot =
        Boolean(deckSnap) &&
        (deckSnap!.activeFilters.formatFilter ?? 'all') === (currentFilters.formatFilter ?? 'all') &&
        (deckSnap!.activeFilters.sortBy ?? 'fresh_mix') === (currentFilters.sortBy ?? 'fresh_mix') &&
        String(deckSnap!.activeFilters.minViews ?? '') === String(currentFilters.minViews ?? '') &&
        String(deckSnap!.activeFilters.searchQuery ?? '') === String(currentFilters.searchQuery ?? '') &&
        (deckSnap!.activeFilters.radarScope ?? 'my_niche') === (currentFilters.radarScope ?? 'my_niche') &&
        Boolean(deckSnap!.activeFilters.tunedEnabled ?? true) === Boolean(currentFilters.tunedEnabled ?? true) &&
        (deckSnap!.activeFilters.creatorPersona ?? 'any') === (currentFilters.creatorPersona ?? 'any');

      if (deckSnap && deckSnap.source === 'ram' && filtersMatchSnapshot && deckSnap.loadedReels.length > 0) {
        reelsRef.current = deckSnap.loadedReels;
        setReels(deckSnap.loadedReels);
        setCanFetchMoreLive(deckSnap.hasMore);
        setLivePage(deckSnap.nextPage);
        setIsLoadingInitial(false);
        if (deckSnap.scrollTop > 0) {
          restoreRadarScrollTop(deckSnap.scrollTop);
        }
        return;
      }
    }

    const isFilteredFeedRequest =
      selectedFormat !== 'all' ||
      Boolean(String(minViews || '').trim()) ||
      Boolean(String(debouncedKeyword || '').trim()) ||
      postedWithinDays !== '';
    void fetchFeed(
      forceFreshPull
        ? { force: true, allowLiveScout: true }
        : isFilteredFeedRequest
          ? { allowLiveScout: false }
          : undefined
    );
  }, [
    activeMode,
    activeTab,
    radarScope,
    activeSearchQuery,
    universalScope,
    sortBy,
    minViews,
    activeQueueKey,
    activeDeckKey,
    selectedChannels.length,
    executeUniversalSearch,
    fetchFeed,
    getCurrentDeckFilters,
    restoreRadarScrollTop,
  ]);

  // Publish live VideoRadar filters & top 5 visible shortcodes to EcosystemBus (0ms, zero extra DB calls)
  useEffect(() => {
    const visibleShortcodes = reels
      .slice(0, 5)
      .map((r) => String(r.shortcode || '').trim())
      .filter(Boolean);
    updateLiveWorkspaceState({
      radarFilters: {
        scope: radarScope,
        minViews: Number(minViews || 0) || 0,
        videoFormat: selectedFormat,
        sortOrder: sortBy,
      },
      visibleReelShortcodes: visibleShortcodes,
    });
  }, [radarScope, minViews, selectedFormat, sortBy, reels]);

  // Hand 2 UI Pilot: live VideoRadar filter control (`radar_set_filters`)
  useEffect(() => {
    return subscribeAgentUiCommand((cmd) => {
      if (cmd.command !== 'radar_set_filters') return;
      if (cmd.scope) {
        const mappedScope: VideoRadarScope =
          cmd.scope === 'adjacent' || cmd.scope === 'adjacent_craft'
            ? 'adjacent_craft'
            : 'my_niche';
        setRadarScope(mappedScope);
      }
      if (typeof cmd.minViews === 'number' && Number.isFinite(cmd.minViews)) {
        setMinViews(cmd.minViews > 0 ? String(Math.round(cmd.minViews)) : '');
      }
      if (cmd.videoFormat) {
        setSelectedFormat(cmd.videoFormat as VideoRadarFormatFilter);
      }
      if (cmd.sortOrder) {
        setSortBy(cmd.sortOrder as ReelsFeedSortOption);
      }
      setActiveMode('feed');
      setActiveTab('all');
      if (cmd.autoFetch !== false) {
        skipNextAutoFetchScopeRef.current = null;
      }
    });
  }, []);

  // Live Four-Hands EcosystemBus sync for Vault, Radar Taste, and Tracked Channels
  useEffect(() => {
    const unsubVault = subscribeEcosystemEvent('vault:updated', () => {
      if (activeTab === 'vault') {
        void fetchFeed({ silent: true, force: true });
      }
    });
    const unsubRadar = subscribeEcosystemEvent('radar:updated', () => {
      const targetProfileId = activeProfileId || 'default';
      void aiFetch(`/api/reels/taste?profileId=${encodeURIComponent(targetProfileId)}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!data) return;
          applyFeedMemoryPayload(data as Record<string, unknown>);
        })
        .catch(() => {});
    });
    const unsubChannels = subscribeEcosystemEvent('channels:updated', () => {
      if (activeTab === 'tracked') {
        void fetchFeed({ silent: true, force: true });
      }
    });
    return () => {
      unsubVault();
      unsubRadar();
      unsubChannels();
    };
  }, [activeTab, activeProfileId, fetchFeed]);

  const applyFeedLoadMoreGuard = useCallback(
    (params: {
      netNewAddedCount: number;
      scoutingInProgress: boolean;
      hasMore: boolean;
      manualTrigger: boolean;
      caughtUpReason?: string | null;
      expectedFeedReqId: number;
    }) => {
      clearScoutingPollTimer();
      const { next, scheduleRecheckAfterMs } = resolveAfterLoadMoreOutcome({
        prev: autoScrollGuardRef.current,
        netNewAddedCount: params.netNewAddedCount,
        scoutingInProgress: params.scoutingInProgress,
        hasMore: params.hasMore,
        manualTrigger: params.manualTrigger,
        caughtUpReason: params.caughtUpReason,
      });
      consecutiveEmptyLoadMoreRef.current = next.consecutiveEmptyLoadMore;
      autoScrollGuardRef.current = next;
      setAutoScrollGuard(next);

      if (!params.hasMore) {
        const exhaustedGuard: AutoScrollGuardState = {
          ...next,
          autoScrollPaused: true,
          isScoutingMore: false,
          showPullFreshButton: !isFreePlanTier,
          caughtUpMessage:
            (typeof params.caughtUpReason === 'string' && params.caughtUpReason.trim()) ||
            next.caughtUpMessage ||
            'All caught up for now — try widening filters or check back shortly',
        };
        autoScrollGuardRef.current = exhaustedGuard;
        setAutoScrollGuard(exhaustedGuard);
        setCanFetchMoreLive(false);
      } else {
        setCanFetchMoreLive(true);
      }

      if (scheduleRecheckAfterMs !== null) {
        const expectedReqId = params.expectedFeedReqId;
        scoutingPollTimerRef.current = window.setTimeout(() => {
          scoutingPollTimerRef.current = null;
          if (feedRequestIdRef.current !== expectedReqId) return;
          void loadMoreRef.current?.({ manual: false, isScoutingRecheck: true });
        }, scheduleRecheckAfterMs);
      }
    },
    [clearScoutingPollTimer, isFreePlanTier]
  );

  const loadMore = useCallback(
    async (opts?: {
      manual?: boolean;
      pageOverride?: number;
      freshPull?: boolean;
      isScoutingRecheck?: boolean;
      autoReplenish?: boolean;
    }) => {
      if (isLoadingInitial) return;
      if (inFlightLoadMoreRef.current) {
        await inFlightLoadMoreRef.current;
        return;
      }
      if (isLoadingMoreRef.current) return;

      if (opts?.manual) {
        clearScoutingPollTimer();
        setLiveFetchError(null);
        const resumed: AutoScrollGuardState = {
          ...autoScrollGuardRef.current,
          isScoutingMore: false,
          showPullFreshButton: false,
          caughtUpMessage: null,
        };
        autoScrollGuardRef.current = resumed;
        setAutoScrollGuard(resumed);
      }

      if (activeMode === 'search' && activeSearchQuery) {
        if (searchOriginRef.current !== 'universal') return;
        if (!hasMoreSearch && !opts?.manual) return;
        if (opts?.manual) {
          hasAutoRetriedEmptyRef.current = false;
          setSearchEmptyNeedsClick(false);
        } else if (searchEmptyNeedsClick) {
          return;
        }

        isLoadingMoreRef.current = true;
        setIsLoadingMore(true);
        setLoadingMoreStage('live');
        let shouldAutoRetry = false;
        try {
          const excludeShortcodes = reelsRef.current.map((r) => r.shortcode);
          const res = await aiFetch('/api/reels/universal-search', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              query: activeSearchQuery,
              scope: universalScope,
              sort: toSearchApiSortParam(sortBy),
              min_views: parseNumericMinViews(minViews),
              offset: 0,
              limit: SEARCH_PAGE_SIZE,
              seed: sessionSeed,
              force_live: true,
              allow_auto_live: true,
              exclude_shortcodes: excludeShortcodes,
              lane_state: laneStateRef.current,
              language: effectiveTargetLanguage,
              ...(opts?.freshPull ? { freshPull: true } : {}),
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            if (isPlanUpgradeRequiredResponse(res, data as Record<string, unknown>)) {
              setLiveScoutLocked(true);
              setHasMoreSearch(false);
              setCanFetchMoreLive(false);
              setSearchEmptyNeedsClick(true);
              setLiveFetchError(null);
              return;
            }
            const isExhausted =
              res.status === 402 ||
              Boolean(data.keyExhausted) ||
              data.code === 'ALL_SCRAPECREATORS_KEYS_EXHAUSTED' ||
            data.code === 'ALL_IG_PROVIDERS_EXHAUSTED';
            const isRateLimited =
              res.status === 429 ||
              Boolean(data.rateLimited) ||
              data.code === 'ALL_SCRAPECREATORS_KEYS_RATE_LIMITED';
            const errMsg =
              data.error ||
              (isExhausted
                ? 'All ScrapeCreators API keys are out of credits. Add credits or click Sync Keys in Admin -> System Status.'
                : isRateLimited
                  ? 'Live Instagram rate limit reached across active keys. Wait a few seconds and click Try Fresh Pull.'
                  : 'Could not pull more Reels from Instagram.');
            setLiveFetchError({
              kind: isExhausted ? 'exhausted' : isRateLimited ? 'rate_limited' : 'error',
              message: errMsg,
            });
            setHasMoreSearch(false);
            setCanFetchMoreLive(false);
            setSearchEmptyNeedsClick(true);
            return;
          }
          const incoming = Array.isArray(data.reels)
            ? (data.reels as GlobalReelItem[])
            : Array.isArray(data.items)
              ? (data.items as GlobalReelItem[])
              : [];
          const incomingCreators = Array.isArray(data.creators)
            ? (data.creators as UniversalSearchCreatorMatch[])
            : [];

          const prevSet = new Set(reelsRef.current.map((r) => r.shortcode));
          const merged = mergeDeduplicatedReels(reelsRef.current, incoming);
          const actuallyAdded = merged.length - prevSet.size;
          reelsRef.current = merged;
          setReels(merged);

          if (incomingCreators.length > 0) {
            setMatchedCreators((prev) => {
              const seen = new Set(prev.map((c) => c.handle.toLowerCase()));
              const additions = incomingCreators.filter(
                (c) => c.handle && !seen.has(c.handle.toLowerCase())
              );
              return additions.length > 0 ? [...prev, ...additions].slice(0, 12) : prev;
            });
          }

          const newlyAddedCodes = Array.isArray(data.newly_added_shortcodes)
            ? (data.newly_added_shortcodes as string[])
            : [];
          if (newlyAddedCodes.length > 0) {
            setNewShortcodes((prev) => {
              const next = { ...prev };
              for (const code of newlyAddedCodes) next[code] = true;
              return next;
            });
          }

          const nextLaneState = (data.lane_state ?? laneStateRef.current) as UniversalSearchLaneState;
          laneStateRef.current = nextLaneState;
          setLaneState(nextLaneState);

          const serverHasMore =
            typeof data.has_more === 'boolean' ? data.has_more : true;
          setHasMoreSearch(serverHasMore);
          setHasMoreLocal(false);
          setCanFetchMoreLive(serverHasMore);

          if (typeof data.next_live_page === 'number') {
            setLivePage(data.next_live_page);
          }

          const totalMatch =
            typeof data.total_matching === 'number'
              ? data.total_matching
              : merged.length;
          setTotalMatching(totalMatch);
          setNextDbOffset(merged.length);

          const batchLiveCount =
            typeof data.live_count === 'number' ? data.live_count : newlyAddedCodes.length;
          const batchLocalCount =
            typeof data.local_count === 'number'
              ? data.local_count
              : Math.max(0, actuallyAdded - batchLiveCount);

          setActiveSearchMeta((prev) =>
            prev
              ? {
                  ...prev,
                  liveFetched: prev.liveFetched || batchLiveCount > 0,
                  source: batchLiveCount > 0 ? 'live_instagram' : prev.source,
                  totalMatching: totalMatch,
                  creditsUsed:
                    prev.creditsUsed + (typeof data.creditsUsed === 'number' ? data.creditsUsed : 0),
                  newlyAddedCount: newlyAddedCodes.length || actuallyAdded,
                  livePageShown: nextLaneState.reels_page ?? prev.livePageShown,
                  liveCount: batchLiveCount,
                  localCount: batchLocalCount,
                  lane: nextLaneState.lane || prev.lane,
                }
              : prev
          );

          if (actuallyAdded > 0) {
            hasAutoRetriedEmptyRef.current = false;
            setSearchEmptyNeedsClick(false);
          } else if (serverHasMore) {
            if (!hasAutoRetriedEmptyRef.current) {
              hasAutoRetriedEmptyRef.current = true;
              shouldAutoRetry = true;
            } else {
              setSearchEmptyNeedsClick(true);
            }
          } else {
            setSearchEmptyNeedsClick(false);
          }
        } catch (err) {
          setLiveFetchError({
            kind: 'error',
            message:
              err instanceof Error ? err.message : 'Could not pull more Reels from Instagram.',
          });
          setSearchEmptyNeedsClick(true);
        } finally {
          isLoadingMoreRef.current = false;
          setIsLoadingMore(false);
          if (shouldAutoRetry) {
            window.setTimeout(() => {
              void loadMore({ manual: false });
            }, 0);
          }
        }
        return;
      }

    // Feed Mode infinite scroll:
    // Discovery feeds (`For You` & `Discover`) route ALL scroll & freshPull fetches through the
    // ONE single-flight VideoRadarPrefetchController so dual triggers never overlap.
    const isFreshFirstDiscovery = activeTab === 'all' && selectedChannels.length === 0;
    if (isFreshFirstDiscovery && isRadarLockedForFree) {
      if (opts?.manual || opts?.freshPull) {
        openStarterRadarUpgrade();
      }
      return;
    }
    const prefetchCtrl = prefetchControllerRef.current;
    if (isFreshFirstDiscovery && prefetchCtrl) {
      const snap = prefetchCtrl.getSnapshot();
      const controllerOwnsView = snap.activeViewKey === activePrefetchViewKey;
      const shouldUseController =
        controllerOwnsView &&
        (opts?.freshPull || opts?.manual || opts?.isScoutingRecheck || snap.isPrefetching || snap.hasMore);
      if (shouldUseController) {
        const expectedReqId = feedRequestIdRef.current;
        const beforeCount = reelsRef.current.length;
        isLoadingMoreRef.current = true;
        if (!opts?.isScoutingRecheck) {
          setIsLoadingMore(true);
        }
        setLoadingMoreStage('live');
        let prefetchRun: Promise<void> | null = null;
        prefetchRun = (async () => {
          try {
            const finalResult = await prefetchCtrl.attachOrLoadNext({
              freshPull: Boolean(opts?.freshPull),
              manualTrigger: Boolean(opts?.manual),
              pageOverride: opts?.pageOverride,
            });
            if (finalResult && feedRequestIdRef.current === expectedReqId) {
              const netNewAdded = Math.max(0, reelsRef.current.length - beforeCount);
              if (finalResult.debouncedDuplicate) {
                const { next: resumedState } = resolveAfterLoadMoreOutcome({
                  prev: autoScrollGuardRef.current,
                  netNewAddedCount: 0,
                  scoutingInProgress: false,
                  hasMore: true,
                  debouncedDuplicate: true,
                });
                autoScrollGuardRef.current = resumedState;
                setAutoScrollGuard(resumedState);
                if (debouncedRetryTimerRef.current !== null) {
                  window.clearTimeout(debouncedRetryTimerRef.current);
                }
                debouncedRetryTimerRef.current = window.setTimeout(() => {
                  debouncedRetryTimerRef.current = null;
                  if (feedRequestIdRef.current !== expectedReqId) return;
                  void loadMoreRef.current?.({
                    manual: Boolean(opts?.manual),
                    freshPull: Boolean(opts?.freshPull),
                    autoReplenish: opts?.autoReplenish,
                  });
                }, 850);
              } else if (finalResult.keysExhausted) {
                clearScoutingPollTimer();
                setCanFetchMoreLive(false);
              } else {
                if (netNewAdded > 0) {
                  shortPageAutoFillCountRef.current = 0;
                  consecutiveEmptyLiveRef.current = 0;
                  lastLoadMoreAddedRef.current = netNewAdded;
                } else {
                  consecutiveEmptyLiveRef.current += 1;
                  lastLoadMoreAddedRef.current = 0;
                }
                const stillHasMore = Boolean(finalResult.hasMore);
                applyFeedLoadMoreGuard({
                  netNewAddedCount: netNewAdded,
                  scoutingInProgress: Boolean(finalResult.scoutingInProgress),
                  hasMore: stillHasMore,
                  manualTrigger: Boolean(opts?.manual || opts?.freshPull),
                  caughtUpReason: stillHasMore
                    ? null
                    : finalResult.filterEmptyReason || finalResult.warning || null,
                  expectedFeedReqId: expectedReqId,
                });
              }
            }
          } finally {
            isLoadingMoreRef.current = false;
            setIsLoadingMore(false);
            if (inFlightLoadMoreRef.current === prefetchRun) {
              inFlightLoadMoreRef.current = null;
            }
          }
        })();
        inFlightLoadMoreRef.current = prefetchRun;
        await prefetchRun;
        return;
      }
    }

    const canFeedStageA = !isFreshFirstDiscovery && hasMoreLocal && !opts?.freshPull;
    const forceManualLive = Boolean(opts?.manual) && activeTab !== 'vault' && !canFeedStageA;
    if (forceManualLive) {
      consecutiveEmptyLiveRef.current = 0;
    }
    const canFeedStageB =
      !canFeedStageA &&
      activeTab !== 'vault' &&
      (forceManualLive || canFetchMoreLive);
    if (!canFeedStageA && !canFeedStageB) {
      return;
    }

    const loadMoreReqId = feedRequestIdRef.current;
    const loadMoreScope = radarScope;
    loadMoreAbortControllerRef.current?.abort();
    const loadMoreController = new AbortController();
    loadMoreAbortControllerRef.current = loadMoreController;

    isLoadingMoreRef.current = true;
    setIsLoadingMore(true);
    setLoadingMoreStage(canFeedStageA ? 'local' : 'live');
    try {
      if (canFeedStageA) {
        const qs = buildFeedQueryParams(nextDbOffset, FEED_PAGE_SIZE);
        const res = await aiFetch(`/api/reels/feed?${qs.toString()}`, {
          signal: loadMoreController.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (
          loadMoreController.signal.aborted ||
          feedRequestIdRef.current !== loadMoreReqId ||
          activeScopeRef.current !== loadMoreScope
        ) {
          return;
        }
        if (res.ok && Array.isArray(data.reels)) {
          const nextBatch = data.reels as GlobalReelItem[];
          const merged = mergeDeduplicatedReels(reelsRef.current, nextBatch);
          reelsRef.current = merged;
          setReels(merged);
          const nextOff =
            typeof data.nextOffset === 'number'
              ? data.nextOffset
              : nextDbOffset + nextBatch.length;
          const totalMatch =
            typeof data.total_matching === 'number'
              ? data.total_matching
              : typeof data.totalMatchingCount === 'number'
                ? data.totalMatchingCount
                : nextOff;
          const dbHasMore =
            typeof data.has_more_local === 'boolean'
              ? data.has_more_local
              : typeof data.hasMoreInDb === 'boolean'
                ? data.hasMoreInDb
                : nextOff < totalMatch;

          setTotalMatching(totalMatch);
          setNextDbOffset(nextOff);
          setHasMoreLocal(dbHasMore);
        }
        return;
      }

      const effectiveNiche =
        activeNicheLabel.trim() ||
        canonicalProfileNiche ||
        radarNicheLabelRef.current ||
        defaultNicheLabel ||
        '';
      const effectiveDiscoveryMinViews = parseNumericMinViews(minViews);
      const requestPage =
        typeof opts?.pageOverride === 'number'
          ? opts.pageOverride
          : opts?.manual && livePage > 11
            ? 1
            : livePage;
      const sessionShownShortcodes = normalizeExcludeVideoIds(
        reelsRef.current.map((r) => r.shortcode),
        VIDEO_RADAR_SEEN_MAX_IDS
      );
      const hiddenShortcodes = Array.from(hiddenShortcodesRef.current);
      const excludeHandles = extractRecentCreatorHandles(reelsRef.current, 15);
      const remainingCachedHint =
        typeof unseenRemainingRef.current === 'number' ? unseenRemainingRef.current : null;
      const isNearingCachedEnd =
        Boolean(opts?.autoReplenish) ||
        (remainingCachedHint !== null && remainingCachedHint < 12) ||
        (lastLoadMoreAddedRef.current !== null && lastLoadMoreAddedRef.current < 6) ||
        !hasMoreLocal ||
        consecutiveEmptyLiveRef.current > 0;
      const autoReplenishForRequest =
        !isRadarLockedForFreeRef.current &&
        !opts?.freshPull &&
        !opts?.manual &&
        isNearingCachedEnd;
      const res = await aiFetch('/api/reels/load-more', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: loadMoreController.signal,
        body: JSON.stringify({
          tab: activeTab,
          scope: loadMoreScope,
          format: selectedFormat,
          videoFormat: selectedFormat,
          profileId: activeProfileId || 'default',
          nicheSignature: activeNicheSignature || undefined,
          nicheLabel: effectiveNiche || undefined,
          nicheKey: normalizeNicheKey(effectiveNiche) || undefined,
          primaryNiche: canonicalProfileNiche || effectiveNiche || undefined,
          secondaryNiches:
            normalizedSecondaryNiches.length > 0 ? normalizedSecondaryNiches : undefined,
          targetAudience: normalizedTargetAudience || undefined,
          dnaKeywords:
            canonicalProfileKeywords.length > 0 ? canonicalProfileKeywords : undefined,
          creatorPersona: normalizedCreatorPersona,
          gearFormat: gearFormat || undefined,
          creatorDna: effectiveCreatorDnaPayload,
          tunedEnabled: tunedEnabledRef.current,
          memoryEnabled: tunedEnabledRef.current,
          channels: selectedChannels.length > 0 ? selectedChannels : undefined,
          page: requestPage,
          batchSize: 12,
          sort: sortBy,
          minViews: effectiveDiscoveryMinViews,
          minOutlier:
            Number.isFinite(Number(minOutlier)) && Number(minOutlier) > 0
              ? Number(minOutlier)
              : undefined,
          minEngagement:
            Number.isFinite(Number(minEngagement)) && Number(minEngagement) > 0
              ? Number(minEngagement)
              : undefined,
          postedWithinDays: postedWithinDays !== '' ? Number(postedWithinDays) : undefined,
          keyword: debouncedKeyword || undefined,
          excludeIds: sessionShownShortcodes,
          excludeShortcodes: sessionShownShortcodes,
          sessionShownShortcodes,
          hiddenShortcodes,
          excludeHandles,
          sessionSeed,
          language: effectiveTargetLanguage,
          languageMode: effectiveLanguageMode,
          localShareTarget: effectiveLocalShareTarget,
          deferSeenTracking: true,
          allowLiveScout: Boolean(opts?.freshPull || opts?.manual),
          autoReplenish: autoReplenishForRequest,
          backgroundPrefetch: false,
          ...(opts?.freshPull ? { freshPull: true, explicitPull: true } : {}),
          ...(opts?.manual ? { manualTrigger: true, explicitPull: true } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (
        loadMoreController.signal.aborted ||
        feedRequestIdRef.current !== loadMoreReqId ||
        activeScopeRef.current !== loadMoreScope
      ) {
        return;
      }
      if (!res.ok) {
        if (data.code === 'DEBOUNCED_DUPLICATE') {
          const { next: resumedState } = resolveAfterLoadMoreOutcome({
            prev: autoScrollGuardRef.current,
            netNewAddedCount: 0,
            scoutingInProgress: false,
            hasMore: true,
            debouncedDuplicate: true,
          });
          autoScrollGuardRef.current = resumedState;
          setAutoScrollGuard(resumedState);
          if (debouncedRetryTimerRef.current !== null) {
            window.clearTimeout(debouncedRetryTimerRef.current);
          }
          const expectedReqId = loadMoreReqId;
          debouncedRetryTimerRef.current = window.setTimeout(() => {
            debouncedRetryTimerRef.current = null;
            if (feedRequestIdRef.current !== expectedReqId) return;
            void loadMoreRef.current?.({
              manual: Boolean(opts?.manual),
              freshPull: Boolean(opts?.freshPull),
              autoReplenish: autoReplenishForRequest,
            });
          }, 850);
          return;
        }
        if (isPlanUpgradeRequiredResponse(res, data as Record<string, unknown>)) {
          setLiveScoutLocked(true);
          setCanFetchMoreLive(false);
          setHasMoreLocal(false);
          setLiveFetchError(null);
          setFeedError(null);
          if (opts?.manual || opts?.freshPull) {
            openStarterRadarUpgrade();
          }
          return;
        }
        const isExhausted =
          res.status === 402 ||
          Boolean(data.keyExhausted) ||
          Boolean(data.keysExhausted) ||
          data.code === 'ALL_SCRAPECREATORS_KEYS_EXHAUSTED' ||
            data.code === 'ALL_IG_PROVIDERS_EXHAUSTED';
        const isRateLimited =
          res.status === 429 ||
          Boolean(data.rateLimited) ||
          data.code === 'ALL_SCRAPECREATORS_KEYS_RATE_LIMITED';
        const errMsg =
          data.error ||
          (isExhausted
            ? 'All ScrapeCreators API keys are out of credits. Add credits or click Sync Keys in Admin -> System Status.'
            : isRateLimited
              ? 'Live Instagram rate limit reached across active keys. Wait a few seconds and click Try Fresh Pull.'
              : 'Could not pull more Reels from Instagram.');
        setLiveFetchError({
          kind: isExhausted ? 'exhausted' : isRateLimited ? 'rate_limited' : 'error',
          message: errMsg,
        });
        if (isExhausted || isRateLimited) {
          setCanFetchMoreLive(false);
        } else {
          consecutiveEmptyLiveRef.current += 1;
          if (consecutiveEmptyLiveRef.current >= 3) setCanFetchMoreLive(false);
        }
        return;
      }

      const newlyAdded = Array.isArray(data.reels) ? (data.reels as GlobalReelItem[]) : [];
      let actuallyAdded = 0;
      if (newlyAdded.length > 0) {
        // Keep newly loaded reels truly unseen until >=55% viewport dwell (>=1200ms) or explicit card interaction
        const useCreatorWindow = activeTab === 'all' && selectedChannels.length === 0;
        if (useCreatorWindow) {
          const { merged, addedCount } = mergeIncomingBatchWithRelaxFallback(
            reelsRef.current,
            newlyAdded,
            15
          );
          actuallyAdded = addedCount;
          reelsRef.current = merged;
          setReels(merged);
        } else {
          const prevSet = new Set(reelsRef.current.map((r) => r.shortcode));
          const merged = mergeDeduplicatedReels(reelsRef.current, newlyAdded);
          actuallyAdded = merged.length - prevSet.size;
          reelsRef.current = merged;
          setReels(merged);
        }
        const liveNewCodes = Array.isArray(data.liveNewShortcodes)
          ? (data.liveNewShortcodes as string[])
          : newlyAdded.map((r) => r.shortcode);
        setNewShortcodes((prev) => {
          const next = { ...prev };
          for (const code of liveNewCodes) next[code] = true;
          return next;
        });
      }

      const responseExhaustedKeys = Boolean(data.keysExhausted || data.keyExhausted);
      const responseRateLimited = Boolean(data.rateLimited);
      if (responseExhaustedKeys || responseRateLimited) {
        setLiveFetchError({
          kind: responseExhaustedKeys ? 'exhausted' : 'rate_limited',
          message:
            data.keyError ||
            (responseExhaustedKeys
              ? 'All ScrapeCreators API keys are currently exhausted. Add or top up a key in Doppler.'
              : 'All ScrapeCreators API keys are temporarily rate limited. Please wait a moment and click Try Fresh Pull.'),
        });
        setCanFetchMoreLive(false);
        return;
      }

      if (data.taste && typeof data.taste === 'object') {
        const nextMode: 'tuned_65_35' | 'broad_100' =
          data.taste.tunedMode === 'broad_100' ? 'broad_100' : 'tuned_65_35';
        const addGuided =
          typeof data.taste.tasteGuidedCount === 'number' ? data.taste.tasteGuidedCount : 0;
        const addExplore =
          typeof data.taste.explorationCount === 'number' ? data.taste.explorationCount : 0;
        const addPersona =
          typeof data.taste.personaMatchedCount === 'number' ? data.taste.personaMatchedCount : 0;
        setTasteDiagnostics((prev) => {
          if (!prev || prev.tunedMode !== nextMode) {
            return {
              tunedMode: nextMode,
              personaMatchedCount: addPersona,
              tasteGuidedCount: addGuided,
              explorationCount: addExplore,
            };
          }
          return {
            tunedMode: nextMode,
            personaMatchedCount: prev.personaMatchedCount + addPersona,
            tasteGuidedCount: prev.tasteGuidedCount + addGuided,
            explorationCount: prev.explorationCount + addExplore,
          };
        });
      }

      setLiveFetchError(null);
      const nextP =
        typeof data.nextPage === 'number'
          ? data.nextPage
          : requestPage >= 11
            ? 1
            : requestPage + 1;
      setLivePage(nextP);
      const serverHasMore =
        typeof data.hasMore === 'boolean' ? data.hasMore : !data.exhausted;

      if (newlyAdded.length > 0 && activeTab === 'all' && selectedChannels.length === 0) {
        appendRadarSessionQueueItems(activeQueueKeyRef.current, newlyAdded, {
          hasMore: serverHasMore,
          nextPage: nextP,
        });
        saveDeckSnapshot(activeDeckKeyRef.current, {
          loadedReels: reelsRef.current,
          scrollTop: lastActiveScrollTopRef.current,
          hasMore: serverHasMore,
          nextPage: nextP,
          activeFilters: getCurrentDeckFilters(),
        });
      }

      const nextUnseenRemaining =
        typeof data.unseenRemaining === 'number'
          ? data.unseenRemaining
          : typeof data.unseen_remaining === 'number'
            ? data.unseen_remaining
            : null;
      if (nextUnseenRemaining !== null) {
        unseenRemainingRef.current = nextUnseenRemaining;
        setUnseenRemaining(nextUnseenRemaining);
      }
      setBackgroundScoutingActive(Boolean(data.scoutingInProgress));
      lastLoadMoreAddedRef.current = actuallyAdded;

      if (actuallyAdded === 0) {
        consecutiveEmptyLiveRef.current += 1;
      } else {
        consecutiveEmptyLiveRef.current = 0;
        shortPageAutoFillCountRef.current = 0;
        setNextDbOffset((prev) => prev + actuallyAdded);
      }

      applyFeedLoadMoreGuard({
        netNewAddedCount: actuallyAdded,
        scoutingInProgress: Boolean(data.scoutingInProgress),
        hasMore: serverHasMore,
        manualTrigger: Boolean(opts?.manual || opts?.freshPull),
        caughtUpReason:
          (typeof data.filterEmptyReason === 'string' && data.filterEmptyReason) ||
          (typeof data.warning === 'string' && data.warning) ||
          null,
        expectedFeedReqId: loadMoreReqId,
      });

      const stillHasLive =
        actuallyAdded > 0 ||
        (serverHasMore && consecutiveEmptyLiveRef.current < 3);
      setCanFetchMoreLive(stillHasLive);
    } catch (err) {
      if (
        loadMoreController.signal.aborted ||
        (err as { name?: string })?.name === 'AbortError' ||
        feedRequestIdRef.current !== loadMoreReqId
      ) {
        return;
      }
      if (!canFeedStageA) {
        setLiveFetchError({
          kind: 'error',
          message:
            err instanceof Error ? err.message : 'Could not pull more Reels from Instagram.',
        });
        consecutiveEmptyLiveRef.current += 1;
        if (consecutiveEmptyLiveRef.current >= 3) setCanFetchMoreLive(false);
      }
    } finally {
      if (loadMoreAbortControllerRef.current === loadMoreController) {
        loadMoreAbortControllerRef.current = null;
      }
      isLoadingMoreRef.current = false;
      setIsLoadingMore(false);
    }
  }, [
    isLoadingInitial,
    activeMode,
    activeSearchQuery,
    hasMoreSearch,
    searchEmptyNeedsClick,
    hasMoreLocal,
    canFetchMoreLive,
    livePage,
    universalScope,
    sortBy,
    minViews,
    nextDbOffset,
    sessionSeed,
    activeTab,
    radarScope,
    selectedFormat,
    activeProfileId,
    activeNicheSignature,
    canonicalProfileNiche,
    normalizedSecondaryNiches,
    normalizedTargetAudience,
    canonicalProfileKeywords,
    buildFeedQueryParams,
    activeNicheLabel,
    radarStatus?.nicheLabel,
    defaultNicheLabel,
    selectedChannels,
    effectiveTargetLanguage,
    userId,
    queueImpression,
    queueSeenVideoIds,
    activePrefetchViewKey,
    applyFeedLoadMoreGuard,
    clearScoutingPollTimer,
    isRadarLockedForFree,
    openStarterRadarUpgrade,
  ]);
  loadMoreRef.current = loadMore;

  const resetSearchWaterfallState = useCallback(
    (queryStr: string, scopeToUse: UniversalSearchScope) => {
      const parsed = detectUniversalSearchIntent(queryStr, scopeToUse);
      const freshLane = createInitialUniversalLaneState(parsed.intent, 1);
      laneStateRef.current = freshLane;
      setLaneState(freshLane);
      setHasMoreSearch(true);
      setSearchEmptyNeedsClick(false);
      hasAutoRetriedEmptyRef.current = false;
      consecutiveEmptyLiveRef.current = 0;
      return freshLane;
    },
    []
  );

  // Debounced live Universal Search (~260ms): cancels prior in-flight requests and renders live Reels directly in the Discover grid
  useEffect(() => {
    const trimmed = universalQuery.trim();
    if (trimmed.length < 2) {
      setLocalPreview(null);
      return;
    }
    if (
      activeMode === 'search' &&
      activeSearchQuery &&
      activeSearchQuery.trim().toLowerCase() === trimmed.toLowerCase()
    ) {
      setLocalPreview(null);
      return;
    }

    const timer = window.setTimeout(() => {
      searchOriginRef.current = 'universal';
      setNewShortcodes({});
      resetSearchWaterfallState(trimmed, universalScope);
      pendingSearchFetchOptsRef.current = {
        forceLive: true,
        allowAutoLive: true,
        livePage: 1,
      };
      setActiveTab('all');
      setActiveMode('search');
      setActiveSearchQuery(trimmed);
    }, 260);

    return () => {
      window.clearTimeout(timer);
    };
  }, [universalQuery, universalScope, activeMode, activeSearchQuery, resetSearchWaterfallState]);

  const submitUniversalSearch = useCallback(
    (
      queryOverride?: string,
      scopeOverride?: UniversalSearchScope,
      opts?: { live?: boolean; livePage?: number }
    ) => {
      const q = (queryOverride ?? universalQuery).trim();
      const scopeToUse = scopeOverride ?? universalScope;
      if (!q) return;
      searchOriginRef.current = 'universal';
      setNewShortcodes({});
      const freshLane = resetSearchWaterfallState(q, scopeToUse);
      const useLive = opts?.live !== false;
      if (activeMode === 'search' && activeSearchQuery === q && universalScope === scopeToUse) {
        void executeUniversalSearch(q, scopeToUse, {
          live: useLive,
          allowAutoLive: useLive,
          livePage: opts?.livePage ?? 1,
          laneState: freshLane,
          excludeShortcodes: [],
        });
        return;
      }
      pendingSearchFetchOptsRef.current = {
        forceLive: useLive,
        allowAutoLive: useLive,
        livePage: opts?.livePage ?? 1,
      };
      setUniversalScope(scopeToUse);
      setActiveTab('all');
      setActiveMode('search');
      setActiveSearchQuery(q);
    },
    [
      universalQuery,
      universalScope,
      activeMode,
      activeSearchQuery,
      executeUniversalSearch,
      resetSearchWaterfallState,
    ]
  );

  const handleExitSearchMode = useCallback(() => {
    searchAbortControllerRef.current?.abort();
    searchRequestIdRef.current += 1;
    cancelAllPrewarms();
    searchOriginRef.current = 'universal';
    pendingSearchFetchOptsRef.current = null;
    setActiveMode('feed');
    setActiveSearchQuery(null);
    setActiveSearchMeta(null);
    setMatchedCreators([]);
    setNewShortcodes({});
    setUniversalQuery('');
    setLocalPreview(null);
    setHasMoreSearch(true);
    setSearchEmptyNeedsClick(false);
    setLiveFetchError(null);
    hasAutoRetriedEmptyRef.current = false;
    consecutiveEmptyLiveRef.current = 0;
  }, []);

  const handleRadarScopeChange = useCallback(
    (nextScope: VideoRadarScope) => {
      const prevScope = activeScopeRef.current;
      const nextNicheLabel =
        activeNicheLabel.trim() || canonicalProfileNiche || savedTopics[0]?.label || '';

      if (activeTab === 'all' && activeMode === 'feed' && reelsRef.current.length > 0) {
        scopeCoordinatorRef.current.saveBucketSnapshot(prevScope, {
          filterKey: buildScopeFilterKey(prevScope),
          reels: reelsRef.current,
          newShortcodes,
          totalMatching,
          nextDbOffset,
          hasMoreLocal,
          canFetchMoreLive,
          livePage,
          liveFetchError,
          feedError,
          unseenRemaining,
          loadedBatches,
          hasLoaded: true,
        });
      }

      // Immediately abort previous scope's in-flight feed, load-more, search & prefetch requests
      // and bump monotonic request ID so stale responses can NEVER overwrite the new scope.
      feedAbortControllerRef.current?.abort();
      loadMoreAbortControllerRef.current?.abort();
      searchAbortControllerRef.current?.abort();
      prefetchControllerRef.current?.abortAndReset('');
      clearBatchPoll();
      clearInitialAutoScout();
      feedRequestIdRef.current += 1;
      inFlightFeedRef.current = null;
      lastCompletedFeedRef.current = null;
      isLoadingMoreRef.current = false;
      setIsLoadingMore(false);
      setEmptyReason(null);
      setFilterEmptyReason(null);
      setBatchEnterDelays({});
      setPlayingReelId(null);
      searchOriginRef.current = 'universal';
      pendingSearchFetchOptsRef.current = null;

      const nextFilterKey = buildScopeFilterKey(nextScope, {
        nicheLabel: nextNicheLabel,
        sort: sortBy,
      });
      const switchResult = scopeCoordinatorRef.current.switchScope(nextScope, nextFilterKey);
      const bucket = switchResult.bucket;
      const nextPrefetchViewKey = [
        'feed',
        'all',
        nextScope,
        selectedFormat,
        activeProfileId || 'default',
        activeNicheSignature || '',
        nextNicheLabel,
        sortBy,
        minViews,
        postedWithinDays === '' ? '' : String(postedWithinDays),
        debouncedKeyword,
        selectedChannels.join(','),
        sessionSeed,
      ].join('|');

      commitVisibleViewportAsViewedRef.current();
      void flushSeenVideoIds();

      activeScopeRef.current = nextScope;
      activePrefetchViewKeyRef.current = nextPrefetchViewKey;

      const restoredUnseenReels =
        switchResult.mode === 'restored_cache'
          ? (() => {
              const hiddenCanonical = new Set<string>(
                Array.from(hiddenShortcodesRef.current).map((id) => toCanonicalVideoIdKey(id))
              );
              return bucket.reels.filter((item) => {
                const key = toCanonicalVideoIdKey(item?.shortcode);
                return Boolean(key) && !hiddenCanonical.has(key);
              });
            })()
          : [];

      if (switchResult.mode === 'restored_cache' && restoredUnseenReels.length > 0) {
        skipNextAutoFetchScopeRef.current = nextScope;
        reelsRef.current = restoredUnseenReels;
        setReels(restoredUnseenReels);
        setNewShortcodes(bucket.newShortcodes);
        setTotalMatching(bucket.totalMatching);
        setNextDbOffset(bucket.nextDbOffset);
        setHasMoreLocal(bucket.hasMoreLocal);
        setCanFetchMoreLive(bucket.canFetchMoreLive);
        setLivePage(bucket.livePage);
        setLiveFetchError(bucket.liveFetchError);
        setFeedError(bucket.feedError);
        setUnseenRemaining(bucket.unseenRemaining);
        setLoadedBatches(bucket.loadedBatches);
        setIsLoadingInitial(false);
        prefetchControllerRef.current?.restoreCachedBatches(
          nextPrefetchViewKey,
          restoredUnseenReels,
          bucket.loadedBatches,
          {
            hasMore: bucket.canFetchMoreLive,
            keysExhausted:
              bucket.liveFetchError?.kind === 'exhausted' ||
              bucket.liveFetchError?.kind === 'rate_limited',
            nextPage: bucket.livePage,
          }
        );
      } else {
        skipNextAutoFetchScopeRef.current = null;
        reelsRef.current = [];
        setReels([]);
        setNewShortcodes({});
        setTotalMatching(0);
        setNextDbOffset(0);
        setHasMoreLocal(false);
        setCanFetchMoreLive(true);
        setLivePage(2);
        setLiveFetchError(null);
        setFeedError(null);
        setUnseenRemaining(null);
        setLoadedBatches([]);
        setIsLoadingInitial(true);
      }

      setRadarScope(nextScope);
      setActiveTab('all');
      setActiveMode('feed');
      setActiveSearchQuery(null);
      setActiveSearchMeta(null);
      setMatchedCreators([]);
      setHasMoreSearch(true);
      setSearchEmptyNeedsClick(false);
      hasAutoRetriedEmptyRef.current = false;
      consecutiveEmptyLiveRef.current = 0;
    },
    [
      activeTab,
      activeMode,
      activeProfileId,
      activeNicheLabel,
      activeNicheSignature,
      buildScopeFilterKey,
      canonicalProfileNiche,
      canFetchMoreLive,
      feedError,
      hasMoreLocal,
      liveFetchError,
      livePage,
      loadedBatches,
      minViews,
      newShortcodes,
      nextDbOffset,
      savedTopics,
      selectedChannels,
      selectedFormat,
      sessionSeed,
      sortBy,
      totalMatching,
      unseenRemaining,
      flushSeenVideoIds,
      userId,
    ]
  );

  const handleFormatChange = useCallback(
    (nextFormat: VideoRadarFormatFilter) => {
      const resolvedFormat: VideoRadarFormatFilter =
        nextFormat === 'all' ? 'all' : selectedFormat === nextFormat ? 'all' : nextFormat;
      if (resolvedFormat === selectedFormat) return;
      feedAbortControllerRef.current?.abort();
      loadMoreAbortControllerRef.current?.abort();
      prefetchControllerRef.current?.abortAndReset('');
      clearBatchPoll();
      clearInitialAutoScout();
      feedRequestIdRef.current += 1;
      inFlightFeedRef.current = null;
      lastCompletedFeedRef.current = null;
      skipNextAutoFetchScopeRef.current = null;
      scopeCoordinatorRef.current.invalidateAll();
      isLoadingMoreRef.current = false;
      setIsLoadingMore(false);
      setPlayingReelId(null);
      reelsRef.current = [];
      setReels([]);
      setLoadedBatches([]);
      setNewShortcodes({});
      setBatchEnterDelays({});
      setLiveFetchError(null);
      setFeedError(null);
      setFilterEmptyReason(null);
      setEmptyReason(null);
      setIsLoadingInitial(true);
      setLivePage(2);
      setCanFetchMoreLive(activeTab !== 'vault');
      consecutiveEmptyLiveRef.current = 0;
      setSelectedFormat(resolvedFormat);
    },
    [selectedFormat, activeTab]
  );

  const handleSortChange = useCallback(
    (nextSort: ReelsFeedSortOption) => {
      if (nextSort === sortBy) return;
      feedAbortControllerRef.current?.abort();
      loadMoreAbortControllerRef.current?.abort();
      prefetchControllerRef.current?.abortAndReset('');
      feedRequestIdRef.current += 1;
      inFlightFeedRef.current = null;
      lastCompletedFeedRef.current = null;
      skipNextAutoFetchScopeRef.current = null;
      scopeCoordinatorRef.current.invalidateAll();
      isLoadingMoreRef.current = false;
      setIsLoadingMore(false);
      setPlayingReelId(null);
      consecutiveEmptyLiveRef.current = 0;
      setNewShortcodes({});
      setFilterEmptyReason(null);
      if (activeMode === 'search' && activeSearchQuery) {
        resetSearchWaterfallState(activeSearchQuery, universalScope);
      } else {
        reelsRef.current = [];
        setReels([]);
        setLoadedBatches([]);
        setIsLoadingInitial(true);
        setLivePage(2);
        setCanFetchMoreLive(activeTab !== 'vault');
      }
      setSortBy(nextSort);
    },
    [sortBy, activeMode, activeSearchQuery, activeTab, universalScope, resetSearchWaterfallState]
  );

  const handleMinViewsChange = useCallback(
    (nextMinViews: string) => {
      if (nextMinViews === minViews) return;
      feedAbortControllerRef.current?.abort();
      loadMoreAbortControllerRef.current?.abort();
      prefetchControllerRef.current?.abortAndReset('');
      feedRequestIdRef.current += 1;
      inFlightFeedRef.current = null;
      lastCompletedFeedRef.current = null;
      skipNextAutoFetchScopeRef.current = null;
      scopeCoordinatorRef.current.invalidateAll();
      isLoadingMoreRef.current = false;
      setIsLoadingMore(false);
      setPlayingReelId(null);
      consecutiveEmptyLiveRef.current = 0;
      setNewShortcodes({});
      setFilterEmptyReason(null);
      if (activeMode === 'search' && activeSearchQuery) {
        resetSearchWaterfallState(activeSearchQuery, universalScope);
      } else {
        reelsRef.current = [];
        setReels([]);
        setLoadedBatches([]);
        setIsLoadingInitial(true);
        setLivePage(2);
        setCanFetchMoreLive(activeTab !== 'vault');
      }
      setMinViews(nextMinViews);
    },
    [minViews, activeMode, activeSearchQuery, activeTab, universalScope, resetSearchWaterfallState]
  );

  const handlePreviewCreatorReels = useCallback(
    async (creatorHandle: string) => {
      const cleanHandle = creatorHandle.trim().replace(/^@+/, '').toLowerCase();
      if (!cleanHandle) return;
      const reqId = ++searchRequestIdRef.current;
      searchAbortControllerRef.current?.abort();
      setPreviewingCreatorHandle(cleanHandle);
      searchOriginRef.current = 'creator_preview';
      try {
        const res = await aiFetch('/api/reels/creator-preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ handle: cleanHandle, limit: 12 }),
        });
        const data = await res.json().catch(() => ({}));
        if (searchRequestIdRef.current !== reqId) return;
        if (!res.ok) {
          throw new Error(data.error || `Could not preview @${cleanHandle}`);
        }
        const previewReels = Array.isArray(data.reels) ? (data.reels as GlobalReelItem[]) : [];
        reelsRef.current = previewReels;
        setReels(previewReels);
        setActiveMode('search');
        setActiveSearchQuery(`@${cleanHandle}`);
        setTotalMatching(previewReels.length);
        setNextDbOffset(previewReels.length);
        setActiveSearchMeta({
          liveFetched: !data.fromCache,
          source: data.fromCache ? 'local_cache' : 'live_instagram',
          cachedCount: data.fromCache ? previewReels.length : 0,
          totalMatching: previewReels.length,
          creditsUsed: typeof data.creditsUsed === 'number' ? data.creditsUsed : 0,
          newlyAddedCount: !data.fromCache ? previewReels.length : 0,
          livePageShown: 1,
          liveCount: !data.fromCache ? previewReels.length : 0,
          localCount: data.fromCache ? previewReels.length : 0,
          lane: 'creator_snowball',
          intent: 'creator',
        });
        setHasMoreLocal(false);
        setHasMoreSearch(false);
        setCanFetchMoreLive(false);
        showToast(
          data.fromCache
            ? `Loaded ${previewReels.length} cached Reels from @${cleanHandle} (0 credits).`
            : `Loaded ${previewReels.length} Reels from @${cleanHandle}.`
        );
      } catch (err) {
        if (searchRequestIdRef.current !== reqId) return;
        showToast(err instanceof Error ? err.message : 'Creator preview failed.');
      } finally {
        if (searchRequestIdRef.current === reqId) {
          setIsLoadingInitial(false);
        }
        setPreviewingCreatorHandle(null);
      }
    },
    [showToast]
  );

  const handleShuffleFreshMix = useCallback(() => {
    consecutiveEmptyLiveRef.current = 0;
    setNewShortcodes({});
    if (activeMode === 'search' && activeSearchQuery) {
      resetSearchWaterfallState(activeSearchQuery, universalScope);
    }
    setSessionSeed(Math.random().toString(36).slice(2, 10));
    setSortBy('fresh_mix');
    if (activeMode === 'search' && activeSearchQuery) {
      showToast(`Shuffled a fresh mix for "${activeSearchQuery}".`);
    } else {
      showToast('Shuffled a fresh mix from your library (0 credits).');
    }
  }, [activeMode, activeSearchQuery, universalScope, resetSearchWaterfallState, showToast]);

  const handleFreshPullRetry = useCallback(() => {
    if (isRadarLockedForFree) {
      openStarterRadarUpgrade();
      return;
    }
    if (activeMode === 'search' && activeSearchQuery) {
      setLiveFetchError(null);
      consecutiveEmptyLiveRef.current = 0;
      resetAutoScrollGuard();
      setHasMoreSearch(true);
      const freshLane = resetSearchWaterfallState(activeSearchQuery, universalScope);
      void executeUniversalSearch(activeSearchQuery, universalScope, {
        live: true,
        allowAutoLive: true,
        livePage: 1,
        laneState: freshLane,
        excludeShortcodes: reelsRef.current.map((r) => r.shortcode),
        freshPull: true,
      });
      return;
    }
    const nextPage = livePageRef.current > 11 || livePageRef.current < 1 ? 1 : livePageRef.current;
    void (async () => {
      await commitRenderedReelsAsSeen({ flushNow: true });
      setLiveFetchError(null);
      consecutiveEmptyLiveRef.current = 0;
      resetAutoScrollGuard();
      setCanFetchMoreLive(true);
      setLivePage(nextPage);
      livePageRef.current = nextPage;
      await loadMore({ manual: true, pageOverride: nextPage, freshPull: true });
    })();
  }, [
    isRadarLockedForFree,
    openStarterRadarUpgrade,
    activeMode,
    activeSearchQuery,
    universalScope,
    resetAutoScrollGuard,
    resetSearchWaterfallState,
    executeUniversalSearch,
    commitRenderedReelsAsSeen,
    loadMore,
  ]);

  // Handle deep-link from AI Agent Action Receipts (specific Reel or search query)
  useEffect(() => {
    if (!initialSearchQuery) return;
    const q = initialSearchQuery.trim();
    onConsumeInitialSearchQuery?.();
    if (!q) return;
    setUniversalQuery(q);
    submitUniversalSearch(q, 'auto', { live: true });
  }, [initialSearchQuery, onConsumeInitialSearchQuery, submitUniversalSearch]);

  // Apply preferred format pre-filter from post-signup onboarding activation
  useEffect(() => {
    if (!initialFormatFilter) return;
    onConsumeInitialFormatFilter?.();
    if (initialFormatFilter !== 'all') {
      setSelectedFormat(initialFormatFilter);
    }
  }, [initialFormatFilter, onConsumeInitialFormatFilter]);

  useEffect(() => {
    if (!initialReelShortcode) return;
    const code = initialReelShortcode.trim();
    onConsumeInitialReelShortcode?.();
    if (!code) return;
    const existing = reels.find((r) => r.shortcode === code);
    if (existing) {
      openReelModal(existing);
      return;
    }
    void aiFetch(`/api/reels/feed?tab=all&keyword=${encodeURIComponent(code)}&minViews=0&limit=8`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const list = Array.isArray(data?.reels) ? (data.reels as GlobalReelItem[]) : [];
        const match = list.find((r) => r.shortcode === code) || list[0];
        if (match) {
          openReelModal(match);
        }
      })
      .catch(() => {
        // Non-fatal
      });
  }, [initialReelShortcode, onConsumeInitialReelShortcode, reels, openReelModal]);

  const isSearchActive = activeMode === 'search' && Boolean(activeSearchQuery?.trim());

  // Vault Auto-Categorization Filter, Ready-Only Toggle, Instant Search & Smart 3s Poller
  const [vaultCategoryFilter, setVaultCategoryFilter] = useState<string>('all');
  const [vaultReadyOnly, setVaultReadyOnly] = useState<boolean>(false);
  const [vaultSearchQuery, setVaultSearchQuery] = useState<string>('');
  const [retryingVaultShortcodes, setRetryingVaultShortcodes] = useState<Record<string, boolean>>(
    {}
  );
  const vaultPollCountRef = useRef<number>(0);

  const vaultCategories = useMemo(
    () => (activeTab === 'vault' ? extractVaultCategories(reels) : []),
    [activeTab, reels]
  );

  const vaultReadyCount = useMemo(
    () =>
      activeTab === 'vault'
        ? reels.filter((r) => normalizeVaultAnalysisStatus(r.analysis_status) === 'ready').length
        : 0,
    [activeTab, reels]
  );

  const pendingVaultShortcodesKey = useMemo(() => {
    if (activeTab !== 'vault') return '';
    return reels
      .filter((r) => {
        const st = normalizeVaultAnalysisStatus(r.analysis_status);
        return st === 'queued' || st === 'analyzing';
      })
      .map((r) => r.shortcode)
      .slice(0, 30)
      .join(',');
  }, [activeTab, reels]);

  // Reset poll budget whenever a new batch of pending Vault items appears
  useEffect(() => {
    if (pendingVaultShortcodesKey) {
      vaultPollCountRef.current = 0;
    }
  }, [pendingVaultShortcodesKey]);

  // Bounded 3s Smart Polling: runs ONLY while Vault is active and >=1 card is queued/analyzing (max 30 polls / 90s)
  useEffect(() => {
    if (activeTab !== 'vault' || !pendingVaultShortcodesKey) return;
    let cancelled = false;
    let activeAbort: AbortController | null = null;
    const MAX_VAULT_POLLS = 30;

    const runPoll = async () => {
      if (cancelled) return;
      if (vaultPollCountRef.current >= MAX_VAULT_POLLS) return;
      vaultPollCountRef.current += 1;

      activeAbort?.abort();
      const ctrl = new AbortController();
      activeAbort = ctrl;

      try {
        const params = new URLSearchParams({
          shortcodes: pendingVaultShortcodesKey,
          profileId: activeProfileId || 'default',
        });
        const res = await aiFetch(`/api/reels/vault/analysis-status?${params.toString()}`, {
          method: 'GET',
          signal: ctrl.signal,
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          statuses?: Record<
            string,
            {
              status?: string;
              vaultCategory?: string | null;
              vaultTags?: string[];
              dnaFingerprint?: string | null;
              dnaAdaptPrep?: GlobalReelItem['dna_adapt_prep_json'];
              deepAnalysis?: GlobalReelItem['deep_analysis_json'];
              error?: string | null;
              updatedAt?: string | null;
            }
          >;
        };
        const statusMap = data?.statuses;
        if (!statusMap || typeof statusMap !== 'object' || cancelled) return;

        const newlyReadyCodes: string[] = [];
        setReels((prev) => {
          let changed = false;
          const next = prev.map((item) => {
            const incoming = statusMap[item.shortcode];
            if (!incoming) return item;
            const nextStatus = normalizeVaultAnalysisStatus(incoming.status);
            const prevStatus = normalizeVaultAnalysisStatus(item.analysis_status);
            const nextCat = incoming.vaultCategory ?? item.vault_category ?? null;
            const nextTags =
              Array.isArray(incoming.vaultTags) && incoming.vaultTags.length > 0
                ? incoming.vaultTags
                : item.vault_tags ?? null;
            const nextPrep = incoming.dnaAdaptPrep ?? item.dna_adapt_prep_json ?? null;
            const nextDeep = incoming.deepAnalysis ?? item.deep_analysis_json ?? null;
            const nextErr = incoming.error ?? null;
            if (
              prevStatus === nextStatus &&
              item.vault_category === nextCat &&
              Boolean(item.dna_adapt_prep_json) === Boolean(nextPrep) &&
              item.analysis_error === nextErr
            ) {
              return item;
            }
            changed = true;
            if (prevStatus !== 'ready' && nextStatus === 'ready') {
              newlyReadyCodes.push(item.shortcode);
            }
            return {
              ...item,
              analysis_status: nextStatus,
              analysis_error: nextErr,
              vault_category: nextCat,
              vault_tags: nextTags,
              dna_fingerprint: incoming.dnaFingerprint ?? item.dna_fingerprint ?? null,
              dna_adapt_prep_json: nextPrep,
              deep_analysis_json: nextDeep,
            };
          });
          return changed ? next : prev;
        });

        for (const sc of newlyReadyCodes) {
          emitEcosystemEvent('vault:updated', {
            source: 'ui',
            shortcode: sc,
            itemId: sc,
          });
        }
      } catch {
        // Non-fatal polling retry
      }
    };

    const timerId = window.setInterval(() => {
      if (vaultPollCountRef.current >= MAX_VAULT_POLLS) {
        window.clearInterval(timerId);
        return;
      }
      void runPoll();
    }, 3000);

    // Quick first poll after 1.5s so fast Layer 1+2 completions snap into Ready immediately
    const initialTimerId = window.setTimeout(() => {
      void runPoll();
    }, 1500);

    return () => {
      cancelled = true;
      window.clearInterval(timerId);
      window.clearTimeout(initialTimerId);
      activeAbort?.abort();
    };
  }, [activeTab, pendingVaultShortcodesKey, activeProfileId]);

  const handleRetryVaultAnalysis = useCallback(
    async (e: React.MouseEvent, reel: GlobalReelItem) => {
      e.stopPropagation();
      const sc = reel.shortcode;
      setRetryingVaultShortcodes((prev) => ({ ...prev, [sc]: true }));
      setReels((prev) =>
        prev.map((item) =>
          item.shortcode === sc
            ? { ...item, analysis_status: 'queued', analysis_error: null }
            : item
        )
      );
      vaultPollCountRef.current = 0;
      try {
        const res = await aiFetch(`/api/reels/vault/${encodeURIComponent(sc)}/reanalyze`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ profileId: activeProfileId || 'default' }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Could not restart analysis.');
        }
        showToast('Re-analyzing this Reel for your Creator DNA...');
      } catch (err) {
        setReels((prev) =>
          prev.map((item) =>
            item.shortcode === sc ? { ...item, analysis_status: 'failed' } : item
          )
        );
        showToast(err instanceof Error ? err.message : 'Could not restart analysis.');
      } finally {
        setRetryingVaultShortcodes((prev) => {
          const next = { ...prev };
          delete next[sc];
          return next;
        });
      }
    },
    [activeProfileId, showToast]
  );

  const filteredReels = useMemo(() => {
    if (activeTab === 'vault') {
      return filterVaultReels(reels, {
        categoryFilter: vaultCategoryFilter,
        readyOnly: vaultReadyOnly,
        query: vaultSearchQuery || universalQuery,
      });
    }
    const baseList =
      isSearchActive || universalQuery.trim().length >= 2
        ? [...reels]
        : filterReelsBySearchInput({
            reels,
            inputQuery: universalQuery,
            activeMode,
            activeSearchQuery,
          });
    if (trackedOnlyFilter && activeTab === 'all') {
      return baseList.filter((r) => isCreatorTracked(r.creator_handle, trackedHandlesSet));
    }
    return baseList;
  }, [
    activeTab,
    isSearchActive,
    reels,
    universalQuery,
    activeMode,
    activeSearchQuery,
    vaultCategoryFilter,
    vaultReadyOnly,
    vaultSearchQuery,
    trackedOnlyFilter,
    trackedHandlesSet,
  ]);
  // Track scroll + viewport metrics via rAF-throttled listener for true sliding-window virtualization
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const scrollRoot =
      document.querySelector<HTMLElement>('[data-workspace-scroll-container="true"]') || null;
    let rafId: number | null = null;

    const measureAndUpdate = () => {
      rafId = null;
      const useScrollRoot = Boolean(
        scrollRoot && scrollRoot.scrollHeight > scrollRoot.clientHeight + 2
      );
      const scrollTop = useScrollRoot && scrollRoot ? scrollRoot.scrollTop : window.scrollY;
      const viewportHeight =
        useScrollRoot && scrollRoot ? scrollRoot.clientHeight : window.innerHeight;
      const viewportWidth = window.innerWidth;

      const pastBackToTop = scrollTop > VIDEO_RADAR_BACK_TO_TOP_THRESHOLD_PX;
      setShowBackToTop((prev) => (prev === pastBackToTop ? prev : pastBackToTop));

      let containerOffsetTop = 0;
      const containerEl = gridContainerRef.current;
      if (containerEl) {
        const rect = containerEl.getBoundingClientRect();
        const rootTop = useScrollRoot && scrollRoot ? scrollRoot.getBoundingClientRect().top : 0;
        containerOffsetTop = Math.max(0, rect.top - rootTop + scrollTop);
      }

      const defaultGap =
        viewportWidth < 768 ? VIDEO_RADAR_MOBILE_ROW_GAP_PX : VIDEO_RADAR_DESKTOP_ROW_GAP_PX;
      let rowGapPx = defaultGap;
      const gridEl = containerEl?.querySelector<HTMLElement>('[data-testid="videoradar-reels-grid"]');
      if (gridEl && typeof window.getComputedStyle === 'function') {
        const parsedGap = Number.parseFloat(window.getComputedStyle(gridEl).rowGap);
        if (Number.isFinite(parsedGap) && parsedGap > 0) {
          rowGapPx = parsedGap;
        }
      }

      // Measure actual rendered grid row pitch from connected DOM children so virtual spacers stay pixel-accurate
      let measuredRowHeight = DEFAULT_CARD_ROW_HEIGHT_PX;
      const liveFirstCard =
        (gridEl?.firstElementChild as HTMLElement | null) ||
        Array.from(cardRefsMap.current.values()).find((node) => node.isConnected && node.offsetHeight > 240);
      const colCountForPitch = resolveVideoRadarColumnCount(viewportWidth, isAiDrawerOpen);
      const secondRowFirstCard =
        gridEl && gridEl.children.length > colCountForPitch
          ? (gridEl.children[colCountForPitch] as HTMLElement | null)
          : null;
      if (liveFirstCard && secondRowFirstCard) {
        const pitch = Math.round(
          secondRowFirstCard.getBoundingClientRect().top -
            liveFirstCard.getBoundingClientRect().top
        );
        if (Number.isFinite(pitch) && pitch > 240 && pitch < 1600) {
          measuredRowHeight = pitch;
        } else if (liveFirstCard.offsetHeight > 240) {
          measuredRowHeight = Math.round(liveFirstCard.offsetHeight + rowGapPx);
        }
      } else if (liveFirstCard && liveFirstCard.offsetHeight > 240) {
        measuredRowHeight = Math.round(liveFirstCard.offsetHeight + rowGapPx);
      } else {
        measuredRowHeight = computeVideoRadarFallbackRowHeightPx({
          viewportWidth,
          viewportHeight,
          rowGapPx,
        });
      }

      setViewportMetrics((prev) => {
        if (
          Math.abs(prev.scrollTop - scrollTop) < 32 &&
          prev.viewportHeight === viewportHeight &&
          prev.viewportWidth === viewportWidth &&
          Math.abs(prev.containerOffsetTop - containerOffsetTop) < 16 &&
          Math.abs(prev.rowHeightPx - measuredRowHeight) < 8
        ) {
          return prev;
        }
        return {
          scrollTop,
          viewportHeight,
          viewportWidth,
          containerOffsetTop,
          rowHeightPx: measuredRowHeight,
        };
      });
    };

    const scheduleMeasure = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(measureAndUpdate);
    };

    measureAndUpdate();
    scrollRoot?.addEventListener('scroll', scheduleMeasure, { passive: true });
    window.addEventListener('scroll', scheduleMeasure, { passive: true });
    window.addEventListener('resize', scheduleMeasure, { passive: true });

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      scrollRoot?.removeEventListener('scroll', scheduleMeasure);
      window.removeEventListener('scroll', scheduleMeasure);
      window.removeEventListener('resize', scheduleMeasure);
    };
  }, [isAiDrawerOpen, filteredReels.length, isLoadingInitial]);

  const gridColumnCount = useMemo(
    () => resolveVideoRadarColumnCount(viewportMetrics.viewportWidth, isAiDrawerOpen),
    [viewportMetrics.viewportWidth, isAiDrawerOpen]
  );

  const slidingWindow = useMemo(
    () =>
      computeSlidingCardWindow({
        totalItems: filteredReels.length,
        scrollTop: viewportMetrics.scrollTop,
        viewportHeight: viewportMetrics.viewportHeight,
        containerOffsetTop: viewportMetrics.containerOffsetTop,
        columnCount: gridColumnCount,
        rowHeightPx: viewportMetrics.rowHeightPx,
      }),
    [filteredReels.length, viewportMetrics, gridColumnCount]
  );

  const visibleReels = useMemo(
    () => filteredReels.slice(slidingWindow.startIndex, slidingWindow.endIndex),
    [filteredReels, slidingWindow.startIndex, slidingWindow.endIndex]
  );
  const hasMoreWindowed = false;

  // Preload next 4 thumbnails ahead of the sliding window for instant zero-flicker scrolling
  useEffect(() => {
    if (!isActiveTab || filteredReels.length === 0) return;
    preloadUpcomingRadarThumbnails(filteredReels, slidingWindow.endIndex, 4);
  }, [isActiveTab, filteredReels, slidingWindow.endIndex]);

  useEffect(() => {
    return () => {
      updateDeckScrollTop(activeDeckKeyRef.current, lastActiveScrollTopRef.current);
      if (scrollRestoreReverifyTimerRef.current !== null) {
        window.clearTimeout(scrollRestoreReverifyTimerRef.current);
        scrollRestoreReverifyTimerRef.current = null;
      }
      if (scrollRestoreUnlockTimerRef.current !== null) {
        window.clearTimeout(scrollRestoreUnlockTimerRef.current);
        scrollRestoreUnlockTimerRef.current = null;
      }
      cancelAllDwellTimersRef.current();
      void flushSeenVideoIdsRef.current();
      clearScoutingPollTimer();
      scopeCoordinatorRef.current.abortAllRequests();
      feedAbortControllerRef.current?.abort();
      loadMoreAbortControllerRef.current?.abort();
      searchAbortControllerRef.current?.abort();
      prefetchControllerRef.current?.dispose();
      cancelAllPrewarms();
      releasePrewarmedVideoElement();
    };
  }, [clearScoutingPollTimer]);

  // ONE shared Visibility-Safe IntersectionObserver scoped strictly to mounted windowed cards:
  // >= 50% visible for >= 1,200ms ONLY while document is visible AND scroll restoration is idle.
  useEffect(() => {
    if (
      !isActiveTab ||
      isLoadingInitial ||
      visibleReels.length === 0 ||
      typeof IntersectionObserver === 'undefined'
    ) {
      visibleInViewportShortcodesRef.current.clear();
      cancelAllDwellTimers();
      return;
    }
    const mountedShortcodes = new Set(visibleReels.map((r) => r.shortcode));
    for (const [code, timer] of dwellTimersRef.current.entries()) {
      if (!mountedShortcodes.has(code)) {
        window.clearTimeout(timer);
        dwellTimersRef.current.delete(code);
      }
    }
    for (const code of Array.from(visibleInViewportShortcodesRef.current)) {
      if (!mountedShortcodes.has(code)) {
        visibleInViewportShortcodesRef.current.delete(code);
      }
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') {
        cancelAllDwellTimers();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const dwellScrollRoot =
      typeof document !== 'undefined'
        ? document.querySelector<HTMLElement>('[data-workspace-scroll-container="true"]')
        : null;
    const effectiveDwellScrollRoot =
      dwellScrollRoot &&
      gridContainerRef.current &&
      dwellScrollRoot.contains(gridContainerRef.current)
        ? dwellScrollRoot
        : null;

    const observer = new IntersectionObserver(
      (entries) => {
        if (
          !isActiveTabRef.current ||
          document.visibilityState !== 'visible' ||
          isRestoringScrollRef.current
        ) {
          cancelAllDwellTimers();
          return;
        }
        for (const entry of entries) {
          const el = entry.target as HTMLElement;
          const shortcode = el.dataset.shortcode || '';
          if (!shortcode) continue;
          if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
            visibleInViewportShortcodesRef.current.add(shortcode);
            if (viewedSentRef.current.has(shortcode) || dwellTimersRef.current.has(shortcode)) {
              continue;
            }
            const timerId = window.setTimeout(() => {
              dwellTimersRef.current.delete(shortcode);
              if (
                !isActiveTabRef.current ||
                document.visibilityState !== 'visible' ||
                isRestoringScrollRef.current
              ) {
                return;
              }
              markReelViewedAndCheckPrefetch(shortcode, { interaction: 'viewed' });
            }, 1_200);
            dwellTimersRef.current.set(shortcode, timerId);
          } else {
            visibleInViewportShortcodesRef.current.delete(shortcode);
            const existingTimer = dwellTimersRef.current.get(shortcode);
            if (existingTimer !== undefined) {
              window.clearTimeout(existingTimer);
              dwellTimersRef.current.delete(shortcode);
            }
          }
        }
      },
      { root: effectiveDwellScrollRoot, threshold: 0.5 }
    );

    for (const el of cardRefsMap.current.values()) {
      observer.observe(el);
    }

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      cancelAllDwellTimers();
      observer.disconnect();
    };
  }, [isActiveTab, isLoadingInitial, visibleReels, cancelAllDwellTimers, markReelViewedAndCheckPrefetch]);

  // Sliding-window Batch-Ahead trigger:
  // Observes Video #1 of each loaded batch (batchIndex >= 1) AND also fires cleanly when
  // the active viewport window crosses a batch boundary, strictly deduplicated by the
  // single-flight VideoRadarPrefetchController (`maxPrefetchAhead = 1`).
  useEffect(() => {
    if (
      isLoadingInitial ||
      activeMode !== 'feed' ||
      activeTab !== 'all' ||
      selectedChannels.length > 0 ||
      loadedBatches.length < 2
    ) {
      return;
    }

    // If the user's active viewport row has already reached Video #1 of Batch K, trigger K + 1 immediately
    const activeViewportCardEnd = (slidingWindow.activeEndRow + 1) * gridColumnCount;
    for (const batch of loadedBatches) {
      if (batch.batchIndex >= 1 && batch.batchStartIndex < activeViewportCardEnd) {
        void prefetchControllerRef.current?.onBatchFirstCardVisible(batch.batchIndex);
      }
    }

    if (typeof IntersectionObserver === 'undefined') return;

    const batchStartToIndex = new Map<string, number>();
    for (const batch of loadedBatches) {
      if (batch.batchIndex >= 1 && batch.firstShortcode) {
        batchStartToIndex.set(batch.firstShortcode, batch.batchIndex);
        // Also observe the midpoint card of each batch so fast scrolling never skips a batch trigger
        const midShortcode =
          batch.shortcodes.length >= 4
            ? batch.shortcodes[Math.floor(batch.shortcodes.length / 2)]
            : null;
        if (midShortcode) {
          batchStartToIndex.set(midShortcode, batch.batchIndex);
        }
      }
    }
    if (batchStartToIndex.size === 0) return;

    const batchScrollRoot =
      typeof document !== 'undefined'
        ? document.querySelector<HTMLElement>('[data-workspace-scroll-container="true"]')
        : null;
    const effectiveBatchRoot =
      batchScrollRoot &&
      gridContainerRef.current &&
      batchScrollRoot.contains(gridContainerRef.current)
        ? batchScrollRoot
        : null;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target as HTMLElement;
          const shortcode = el.dataset.shortcode || '';
          const batchIdx = batchStartToIndex.get(shortcode);
          if (batchIdx !== undefined) {
            void prefetchControllerRef.current?.onBatchFirstCardVisible(batchIdx);
          }
        }
      },
      { root: effectiveBatchRoot, rootMargin: '800px 0px', threshold: 0.05 }
    );

    for (const shortcode of batchStartToIndex.keys()) {
      const el = cardRefsMap.current.get(shortcode);
      if (el) observer.observe(el);
    }

    return () => {
      observer.disconnect();
    };
  }, [
    isLoadingInitial,
    activeMode,
    activeTab,
    selectedChannels.length,
    loadedBatches,
    slidingWindow.activeEndRow,
    gridColumnCount,
    visibleReels.length,
  ]);

  // ONE shared bottom sentinel IntersectionObserver + passive scroll proximity check:
  // Targets the real `[data-workspace-scroll-container="true"]` root and stays mounted across
  // `isLoadingMore` transitions (checking `isLoadingMoreRef.current` inside callback) so wide grids never stall.
  useEffect(() => {
    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') return;
    if (
      isLoadingInitial ||
      autoScrollGuard.autoScrollPaused ||
      autoScrollGuard.isScoutingMore
    ) {
      return;
    }
    const hasMoreForMode =
      activeMode === 'search'
        ? hasMoreSearch && !searchEmptyNeedsClick
        : !isRadarLockedForFree && (hasMoreLocal || canFetchMoreLive);
    if (!hasMoreForMode) return;

    const scrollRoot =
      typeof document !== 'undefined'
        ? document.querySelector<HTMLElement>('[data-workspace-scroll-container="true"]')
        : null;
    const useScrollRoot = Boolean(scrollRoot && scrollRoot.contains(sentinel));
    const effectiveRoot = useScrollRoot ? scrollRoot : null;

    const tryAutoLoadMore = () => {
      if (isLoadingMoreRef.current) return;
      const nowMs = Date.now();
      const canTriggerServerFetch =
        canObserverTriggerLoadMore({
          state: autoScrollGuardRef.current,
          isLoadingInitial,
          isLoadingMore: isLoadingMoreRef.current,
          hasMoreForMode,
          nowMs,
        }) &&
        canAutoTriggerSearchLoadMore({
          activeMode,
          hasMoreLocal,
          canFetchMoreLive,
          hasMoreSearch,
          pausedAfterEmpty: searchEmptyNeedsClick,
        });
      if (!canTriggerServerFetch) return;
      autoScrollGuardRef.current = {
        ...autoScrollGuardRef.current,
        lastObserverTriggerAt: nowMs,
      };
      void loadMore({ manual: false });
    };

    const sentinelMarginPx =
      activeMode === 'feed' && activeTab === 'all' && selectedChannels.length === 0 ? 500 : 1200;

    const observer = new IntersectionObserver(
      (entries) => {
        const intersecting = Boolean(entries[0]?.isIntersecting);
        isSentinelIntersectingRef.current = intersecting;
        if (intersecting) {
          tryAutoLoadMore();
        }
      },
      { root: effectiveRoot, rootMargin: `${sentinelMarginPx}px 0px`, threshold: 0 }
    );
    observer.observe(sentinel);

    // Passive scroll proximity fallback: guarantees continuous loading if the sentinel
    // stays inside the trigger zone after a batch append without crossing an edge.
    const handleScrollProximity = () => {
      const rect = sentinel.getBoundingClientRect();
      const viewportBottom = effectiveRoot
        ? effectiveRoot.getBoundingClientRect().bottom
        : window.innerHeight;
      if (rect.top - viewportBottom <= sentinelMarginPx) {
        isSentinelIntersectingRef.current = true;
        tryAutoLoadMore();
      }
    };
    const scrollTarget: HTMLElement | Window = effectiveRoot || window;
    scrollTarget.addEventListener('scroll', handleScrollProximity, { passive: true });

    // Bounded short-page / already-visible-sentinel continuation:
    // Prevents short filtered feeds or wide desktop grids from stalling when the sentinel
    // is already near/inside the viewport and `hasMore` is true.
    let shortPageAutoFillTimer: number | null = null;
    if (
      activeMode === 'feed' &&
      reels.length > 0 &&
      shortPageAutoFillCountRef.current < 2
    ) {
      const rect = sentinel.getBoundingClientRect();
      const viewportBottom = effectiveRoot
        ? effectiveRoot.getBoundingClientRect().bottom
        : window.innerHeight;
      const sentinelAlreadyNearViewport = rect.top - viewportBottom <= sentinelMarginPx;
      if (sentinelAlreadyNearViewport || reels.length < 12) {
        shortPageAutoFillTimer = window.setTimeout(() => {
          shortPageAutoFillTimer = null;
          if (shortPageAutoFillCountRef.current >= 2 || isLoadingMoreRef.current) return;
          const liveRect = sentinel.getBoundingClientRect();
          const liveBottom = effectiveRoot
            ? effectiveRoot.getBoundingClientRect().bottom
            : window.innerHeight;
          if (liveRect.top - liveBottom <= sentinelMarginPx || reelsRef.current.length < 12) {
            shortPageAutoFillCountRef.current += 1;
            tryAutoLoadMore();
          }
        }, 180);
      }
    }

    return () => {
      if (shortPageAutoFillTimer !== null) {
        window.clearTimeout(shortPageAutoFillTimer);
      }
      observer.disconnect();
      scrollTarget.removeEventListener('scroll', handleScrollProximity);
    };
  }, [
    loadMore,
    reels.length,
    hasMoreSearch,
    searchEmptyNeedsClick,
    hasMoreLocal,
    canFetchMoreLive,
    isLoadingInitial,
    autoScrollGuard.autoScrollPaused,
    autoScrollGuard.isScoutingMore,
    activeMode,
    activeTab,
    selectedChannels.length,
    activeSearchQuery,
    isRadarLockedForFree,
  ]);

  // Post-batch sentinel re-check: if the sentinel remained inside the trigger zone after
  // `isLoadingMore` settles and more items are available, schedule one clean follow-up check.
  useEffect(() => {
    if (
      isLoadingInitial ||
      isLoadingMore ||
      autoScrollGuard.autoScrollPaused ||
      autoScrollGuard.isScoutingMore
    ) {
      return;
    }
    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel) return;
    const hasMoreForMode =
      activeMode === 'search'
        ? hasMoreSearch && !searchEmptyNeedsClick
        : !isRadarLockedForFree && (hasMoreLocal || canFetchMoreLive);
    if (!hasMoreForMode) return;

    const scrollRoot =
      typeof document !== 'undefined'
        ? document.querySelector<HTMLElement>('[data-workspace-scroll-container="true"]')
        : null;
    const effectiveRoot = scrollRoot && scrollRoot.contains(sentinel) ? scrollRoot : null;
    const sentinelMarginPx =
      activeMode === 'feed' && activeTab === 'all' && selectedChannels.length === 0 ? 500 : 1200;

    const rect = sentinel.getBoundingClientRect();
    const viewportBottom = effectiveRoot
      ? effectiveRoot.getBoundingClientRect().bottom
      : window.innerHeight;
    const nearViewport =
      isSentinelIntersectingRef.current || rect.top - viewportBottom <= sentinelMarginPx;
    if (!nearViewport) return;

    const elapsed = Date.now() - autoScrollGuardRef.current.lastObserverTriggerAt;
    const delayMs = Math.max(120, OBSERVER_LOAD_MORE_COOLDOWN_MS - elapsed + 30);
    const timer = window.setTimeout(() => {
      if (isLoadingMoreRef.current) return;
      const nowMs = Date.now();
      const canTrigger =
        canObserverTriggerLoadMore({
          state: autoScrollGuardRef.current,
          isLoadingInitial: false,
          isLoadingMore: false,
          hasMoreForMode,
          nowMs,
        }) &&
        canAutoTriggerSearchLoadMore({
          activeMode,
          hasMoreLocal,
          canFetchMoreLive,
          hasMoreSearch,
          pausedAfterEmpty: searchEmptyNeedsClick,
        });
      if (!canTrigger) return;
      const liveRect = sentinel.getBoundingClientRect();
      const liveBottom = effectiveRoot
        ? effectiveRoot.getBoundingClientRect().bottom
        : window.innerHeight;
      if (liveRect.top - liveBottom <= sentinelMarginPx) {
        autoScrollGuardRef.current = {
          ...autoScrollGuardRef.current,
          lastObserverTriggerAt: nowMs,
        };
        void loadMore({ manual: false });
      }
    }, delayMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    isLoadingMore,
    isLoadingInitial,
    reels.length,
    hasMoreLocal,
    canFetchMoreLive,
    hasMoreSearch,
    searchEmptyNeedsClick,
    autoScrollGuard.autoScrollPaused,
    autoScrollGuard.isScoutingMore,
    activeMode,
    activeTab,
    selectedChannels.length,
    isRadarLockedForFree,
    loadMore,
  ]);

  // Mobile (< 768px) center card snapping is handled natively by CSS Scroll Snap:
  // `max-md:snap-y max-md:snap-mandatory` on `[data-workspace-scroll-container="true"]`,
  // `max-md:snap-center max-md:snap-always` on every `VideoRadarCard`,
  // `max-md:snap-start` on top controls/anchor, and `max-md:snap-end` on the bottom footer.
  // Desktop (>= 768px) keeps `md:snap-none`.

  useEffect(() => {
    void fetchRadarStatus();
  }, [fetchRadarStatus]);

  useEffect(() => {
    if (radarStatus?.radarStatus !== 'seeding') return;
    lastPolledSeededCountRef.current = radarStatus.seededCount || 0;

    let cancelled = false;
    const intervalId = window.setInterval(() => {
      void fetchRadarStatus().then((next) => {
        if (cancelled || !next) return;
        const countGrew = (next.seededCount || 0) > lastPolledSeededCountRef.current;
        if (countGrew) {
          lastPolledSeededCountRef.current = next.seededCount || 0;
        }
        if (next.radarStatus === 'ready') {
          if (activeMode === 'feed') void fetchFeed({ silent: true, force: true });
          showToast(
            tUi('explore:auto.radarLibraryReadyForNiche', {
              v1: translateNicheFromActiveLanguage(
                next.nicheLabel || defaultNicheLabel || tUi('explore:auto.yourNicheFallback')
              ),
            })
          );
        } else if (next.radarStatus === 'seeding' && countGrew) {
          if (activeMode === 'feed') void fetchFeed({ silent: true, force: true });
        }
      });
    }, 3000);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [
    radarStatus?.radarStatus,
    radarStatus?.seededCount,
    activeMode,
    fetchRadarStatus,
    fetchFeed,
    showToast,
    defaultNicheLabel,
  ]);

  const creatorsByHandle = useMemo(() => {
    const map = new Map<string, GlobalCreatorItem>();
    for (const c of creators) {
      const h = normalizeInstagramHandle(c.handle);
      if (h) map.set(h, c);
    }
    return map;
  }, [creators]);

  const displayedCreators = useMemo(() => {
    if (activeTab === 'tracked' && trackedHandlesSet.size > 0) {
      return creators.filter(
        (c) => isCreatorTracked(c.handle, trackedHandlesSet) || Boolean(c.is_tracked)
      );
    }
    return creators;
  }, [activeTab, creators, trackedHandlesSet]);

  const liveFilterSnapshot = useMemo<VideoRadarFilterSnapshot>(
    () => ({
      radarScope,
      selectedFormat,
      activeNicheLabel,
      minViews,
      sortBy,
      universalScope,
      keywordInput,
      postedWithinDays,
      minOutlier,
      maxOutlier,
      minEngagement,
      maxEngagement,
      maxViews,
      selectedChannels,
    }),
    [
      radarScope,
      selectedFormat,
      activeNicheLabel,
      minViews,
      sortBy,
      universalScope,
      keywordInput,
      postedWithinDays,
      minOutlier,
      maxOutlier,
      minEngagement,
      maxEngagement,
      maxViews,
      selectedChannels,
    ]
  );

  const extraFilterCount = useMemo(
    () =>
      countActiveVideoRadarFilters(liveFilterSnapshot, canonicalProfileNiche, {
        includeFormat: false,
      }),
    [liveFilterSnapshot, canonicalProfileNiche]
  );

  const floatingFilterCount = useMemo(
    () =>
      countActiveVideoRadarFilters(liveFilterSnapshot, canonicalProfileNiche, {
        includeFormat: true,
      }),
    [liveFilterSnapshot, canonicalProfileNiche]
  );

  const hasActiveFilters = useMemo(
    () => hasNonDefaultVideoRadarFilters(liveFilterSnapshot, canonicalProfileNiche),
    [liveFilterSnapshot, canonicalProfileNiche]
  );

  const handleApplyFiltersFromSheet = useCallback(
    (nextSnapshot: VideoRadarFilterSnapshot) => {
      if (areVideoRadarFiltersEqual(nextSnapshot, liveFilterSnapshot)) {
        setShowFiltersPanel(false);
        return;
      }

      pendingScrollTopAfterApplyRef.current = true;
      setShowFiltersPanel(false);

      feedAbortControllerRef.current?.abort();
      loadMoreAbortControllerRef.current?.abort();
      searchAbortControllerRef.current?.abort();
      prefetchControllerRef.current?.abortAndReset('');
      feedRequestIdRef.current += 1;
      inFlightFeedRef.current = null;
      lastCompletedFeedRef.current = null;
      skipNextAutoFetchScopeRef.current = null;
      scopeCoordinatorRef.current.invalidateAll();
      isLoadingMoreRef.current = false;
      setIsLoadingMore(false);
      resetAutoScrollGuard();
      setPlayingReelId(null);

      if (activeMode === 'search' && activeSearchQuery) {
        resetSearchWaterfallState(activeSearchQuery, nextSnapshot.universalScope);
      }

      reelsRef.current = [];
      setReels([]);
      setLoadedBatches([]);
      setNewShortcodes({});
      setLiveFetchError(null);
      setFeedError(null);
      setFilterEmptyReason(null);
      setIsLoadingInitial(true);
      setLivePage(2);
      setCanFetchMoreLive(activeTab !== 'vault');
      consecutiveEmptyLiveRef.current = 0;

      activeScopeRef.current = nextSnapshot.radarScope;
      setRadarScope(nextSnapshot.radarScope);
      setSelectedFormat(nextSnapshot.selectedFormat);
      setActiveNicheLabel(nextSnapshot.activeNicheLabel);
      setMinViews(nextSnapshot.minViews);
      setSortBy(nextSnapshot.sortBy);
      setUniversalScope(nextSnapshot.universalScope);
      setKeywordInput(nextSnapshot.keywordInput);
      setDebouncedKeyword(nextSnapshot.keywordInput.trim());
      setPostedWithinDays(nextSnapshot.postedWithinDays);
      setMinOutlier(nextSnapshot.minOutlier);
      setMaxOutlier(nextSnapshot.maxOutlier);
      setMinEngagement(nextSnapshot.minEngagement);
      setMaxEngagement(nextSnapshot.maxEngagement);
      setMaxViews(nextSnapshot.maxViews);
      setSelectedChannels(nextSnapshot.selectedChannels);
    },
    [
      activeMode,
      activeSearchQuery,
      activeTab,
      liveFilterSnapshot,
      resetSearchWaterfallState,
    ]
  );

  const handleResetFilters = () => {
    const defaults = createDefaultVideoRadarFilterSnapshot(canonicalProfileNiche);
    scopeCoordinatorRef.current.invalidateAll();
    clearBatchPoll();
    clearInitialAutoScout();
    feedAbortControllerRef.current?.abort();
    loadMoreAbortControllerRef.current?.abort();
    prefetchControllerRef.current?.abortAndReset('');
    inFlightFeedRef.current = null;
    lastCompletedFeedRef.current = null;
    skipNextAutoFetchScopeRef.current = null;
    reelsRef.current = [];
    setReels([]);
    setLoadedBatches([]);
    setFilterEmptyReason(null);
    setEmptyReason(null);
    setBatchEnterDelays({});
    isLoadingMoreRef.current = false;
    setIsLoadingMore(false);
    resetAutoScrollGuard();
    setCanFetchMoreLive(activeTab !== 'vault');
    setIsLoadingInitial(true);
    activeScopeRef.current = defaults.radarScope;
    setRadarScope(defaults.radarScope);
    setSelectedFormat(defaults.selectedFormat);
    setActiveNicheLabel(defaults.activeNicheLabel);
    setUniversalScope(defaults.universalScope);
    setSelectedChannels(defaults.selectedChannels);
    setMinOutlier(defaults.minOutlier);
    setMaxOutlier(defaults.maxOutlier);
    setMinViews(defaults.minViews);
    setMaxViews(defaults.maxViews);
    setMinEngagement(defaults.minEngagement);
    setMaxEngagement(defaults.maxEngagement);
    setPostedWithinDays(defaults.postedWithinDays);
    setKeywordInput(defaults.keywordInput);
    setDebouncedKeyword('');
    setSortBy(defaults.sortBy);
    setActiveMode('feed');
    setActiveSearchQuery(null);
    setActiveSearchMeta(null);
    setMatchedCreators([]);
    setNewShortcodes({});
    consecutiveEmptyLiveRef.current = 0;
  };

  const handleShowAllFormats = () => {
    scopeCoordinatorRef.current.invalidateAll();
    clearBatchPoll();
    clearInitialAutoScout();
    feedAbortControllerRef.current?.abort();
    loadMoreAbortControllerRef.current?.abort();
    prefetchControllerRef.current?.abortAndReset('');
    inFlightFeedRef.current = null;
    lastCompletedFeedRef.current = null;
    skipNextAutoFetchScopeRef.current = null;
    clearDeckSnapshot(activeDeckKeyRef.current);
    reelsRef.current = [];
    setReels([]);
    setLoadedBatches([]);
    setFilterEmptyReason(null);
    setEmptyReason(null);
    setBatchEnterDelays({});
    isLoadingMoreRef.current = false;
    setIsLoadingMore(false);
    resetAutoScrollGuard();
    setCanFetchMoreLive(activeTab !== 'vault');
    setIsLoadingInitial(true);
    setSelectedFormat('all');
    setActiveMode('feed');
    setNewShortcodes({});
    consecutiveEmptyLiveRef.current = 0;
    lastLoadMoreAddedRef.current = null;
  };

  const toggleChannelSelection = (handle: string) => {
    const normalized = handle.toLowerCase();
    setSelectedChannels((prev) =>
      prev.includes(normalized)
        ? prev.filter((item) => item !== normalized)
        : [...prev, normalized]
    );
  };

  const handleTrackChannel = async (handleValue: string, force = false) => {
    const cleaned = handleValue.trim();
    if (!cleaned) {
      setChannelModalError('Enter an Instagram handle (e.g. @kallaway).');
      return;
    }
    setIsSyncingChannel(true);
    setSyncingHandle(cleaned.replace(/^@+/, '').toLowerCase());
    setChannelModalError(null);
    try {
      const res = await aiFetch('/api/reels/track-channel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ handle: cleaned, force }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not track Instagram channel.');
      }
      setShowTrackChannelModal(false);
      setChannelHandleInput('');
      const handleLabel = data.creator?.handle ? `@${data.creator.handle}` : cleaned;
      const count = Array.isArray(data.reels) ? data.reels.length : 0;
      showToast(
        data.fromCache
          ? `Tracking ${handleLabel} — loaded ${count} cached Reels (synced within 12h).`
          : `Tracking ${handleLabel} — synced ${count} Reels with permanent R2 covers.`
      );
      await fetchFeed();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Channel sync failed.';
      setChannelModalError(msg);
      showToast(msg);
    } finally {
      setIsSyncingChannel(false);
      setSyncingHandle(null);
    }
  };

  const handleUntrackChannel = async (e: React.MouseEvent, handle: string) => {
    e.stopPropagation();
    try {
      const res = await aiFetch(`/api/reels/track-channel/${encodeURIComponent(handle)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Could not remove tracked channel.');
      }
      setSelectedChannels((prev) => prev.filter((h) => h !== handle.toLowerCase()));
      setTrackedHandles((prev) => prev.filter((h) => h.toLowerCase() !== handle.toLowerCase()));
      setCreators((prev) =>
        prev.map((c) =>
          c.handle.toLowerCase() === handle.toLowerCase() ? { ...c, is_tracked: false } : c
        )
      );
      showToast(`Stopped tracking @${handle}.`);
      await fetchFeed();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not untrack channel.');
    }
  };

  const handleQuickToggleTrackCreator = useCallback(
    async (rawHandle: string, e?: React.MouseEvent) => {
      if (e) e.stopPropagation();
      const handle = normalizeInstagramHandle(rawHandle);
      if (!handle) return;

      const currentlyTracked = isCreatorTracked(handle, trackedHandlesSet);
      const nextTracked = !currentlyTracked;
      const broadcastNext = (nextList: string[]) => {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent(TRACKED_CHANNELS_SYNC_EVENT, {
              detail: { trackedHandles: nextList },
            })
          );
        }
      };

      if (nextTracked) {
        const nextList = Array.from(buildTrackedHandleSet([...trackedHandles, handle]));
        setTrackedHandles(nextList);
        broadcastNext(nextList);
        setCreators((prev) => {
          const exists = prev.some((c) => normalizeInstagramHandle(c.handle) === handle);
          if (exists) {
            return prev.map((c) =>
              normalizeInstagramHandle(c.handle) === handle ? { ...c, is_tracked: true } : c
            );
          }
          return [
            {
              handle,
              display_name: handle,
              full_name: handle,
              avatar_r2_url: null,
              followers_count: 0,
              median_views: 0,
              last_synced_at: new Date().toISOString(),
              is_tracked: true,
            },
            ...prev,
          ];
        });
        showToast(`Tracking @${handle} — syncing channel in background.`);
      } else {
        const nextList = trackedHandles.filter((h) => normalizeInstagramHandle(h) !== handle);
        setTrackedHandles(nextList);
        broadcastNext(nextList);
        setCreators((prev) =>
          prev.map((c) =>
            normalizeInstagramHandle(c.handle) === handle ? { ...c, is_tracked: false } : c
          )
        );
        showToast(`Stopped tracking @${handle}.`);
      }

      try {
        if (nextTracked) {
          const res = await aiFetch('/api/reels/track-channel', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ handle, force: false }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || `Could not track @${handle}.`);
          if (data.creator) {
            const syncedCreator = {
              ...(data.creator as GlobalCreatorItem),
              is_tracked: true,
            };
            setCreators((prev) => {
              const filtered = prev.filter((c) => c.handle.toLowerCase() !== handle);
              return [syncedCreator, ...filtered];
            });
          }
          if (data.liveSyncSkipped) {
            showToast(`Saved @${handle} to Tracked (cached reels only on Free).`);
          }
        } else {
          const res = await aiFetch(`/api/reels/track-channel/${encodeURIComponent(handle)}`, {
            method: 'DELETE',
          });
          if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            throw new Error(data.error || `Could not untrack @${handle}.`);
          }
        }
      } catch (err) {
        if (nextTracked) {
          setTrackedHandles((prev) => prev.filter((h) => h.toLowerCase() !== handle));
          setCreators((prev) =>
            prev.map((c) =>
              c.handle.toLowerCase() === handle ? { ...c, is_tracked: false } : c
            )
          );
        } else {
          setTrackedHandles((prev) => [...prev, handle]);
          setCreators((prev) =>
            prev.map((c) =>
              c.handle.toLowerCase() === handle ? { ...c, is_tracked: true } : c
            )
          );
        }
        showToast(err instanceof Error ? err.message : 'Creator tracking update failed.');
      }
    },
    [trackedHandles, trackedHandlesSet, showToast]
  );

  const handleBatchNewVideos = async () => {
    if (isBatchingMore) return;
    if (isRadarLockedForFree) {
      openStarterRadarUpgrade();
      return;
    }
    const batchScope = radarScope;
    const batchReqId = feedRequestIdRef.current;
    const effectiveNiche =
      activeNicheLabel.trim() ||
      canonicalProfileNiche ||
      radarNicheLabelRef.current ||
      defaultNicheLabel ||
      savedTopics[0]?.label ||
      'Creator Growth & Storytelling';

    clearBatchPoll();
    clearInitialAutoScout();
    const pollController = new AbortController();
    batchPollAbortRef.current = pollController;

    setIsBatchingMore(true);
    setLiveFetchError(null);
    setFilterEmptyReason(null);
    setEmptyReason(null);
    resetAutoScrollGuard();
    consecutiveEmptyLiveRef.current = 0;

    try {
      await commitRenderedReelsAsSeen({ flushNow: true });
      await resetRadarSessionQueueKey(activeQueueKeyRef.current, {
        profileId: activeProfileId || 'default',
      }).catch(() => undefined);

      if (
        pollController.signal.aborted ||
        feedRequestIdRef.current !== batchReqId ||
        activeScopeRef.current !== batchScope
      ) {
        return;
      }

      const requestPage =
        livePageRef.current >= 1 && livePageRef.current <= 11 ? livePageRef.current : 1;
      const effectiveMinViews = parseNumericMinViews(minViews);
      const excludeShortcodes = normalizeExcludeVideoIds(
        reelsRef.current.map((r) => r.shortcode),
        VIDEO_RADAR_SEEN_MAX_IDS
      );
      const hiddenShortcodes = Array.from(hiddenShortcodesRef.current);
      const excludeHandles = extractRecentCreatorHandles(reelsRef.current, 15);
      const requestBody = {
        scope: batchScope,
        format: selectedFormat,
        videoFormat: selectedFormat,
        profileId: activeProfileId || 'default',
        nicheSignature: activeNicheSignature || undefined,
        nicheLabel: effectiveNiche,
        nicheKey: normalizeNicheKey(effectiveNiche),
        primaryNiche: canonicalProfileNiche || effectiveNiche,
        secondaryNiches:
          normalizedSecondaryNiches.length > 0 ? normalizedSecondaryNiches : undefined,
        targetAudience: normalizedTargetAudience || undefined,
        dnaKeywords:
          canonicalProfileKeywords.length > 0 ? canonicalProfileKeywords : undefined,
        creatorPersona: normalizedCreatorPersona,
        gearFormat: gearFormat || undefined,
        creatorDna: effectiveCreatorDnaPayload,
        tunedEnabled: tunedEnabledRef.current,
        memoryEnabled: tunedEnabledRef.current,
        page: requestPage,
        batchSize: 12,
        minViews: effectiveMinViews,
        minOutlier:
          Number.isFinite(Number(minOutlier)) && Number(minOutlier) > 0
            ? Number(minOutlier)
            : undefined,
        minEngagement:
          Number.isFinite(Number(minEngagement)) && Number(minEngagement) > 0
            ? Number(minEngagement)
            : undefined,
        postedWithinDays: postedWithinDays !== '' ? Number(postedWithinDays) : undefined,
        keyword: debouncedKeyword || undefined,
        sort: sortBy,
        excludeIds: excludeShortcodes,
        excludeShortcodes,
        sessionShownShortcodes: excludeShortcodes,
        hiddenShortcodes,
        excludeHandles,
        sessionSeed,
        manualTrigger: true,
        forceFresh: true,
        bypassSearchCooldown: true,
        freshPull: true,
        allowLiveScout: true,
        explicitPull: true,
        deferSeenTracking: true,
        language: effectiveTargetLanguage,
      };

      const res = await aiFetch('/api/reels/batch-more', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: pollController.signal,
        body: JSON.stringify(requestBody),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (
        pollController.signal.aborted ||
        feedRequestIdRef.current !== batchReqId ||
        activeScopeRef.current !== batchScope
      ) {
        return;
      }
      if (!res.ok) {
        if (isPlanUpgradeRequiredResponse(res, data)) {
          setLiveScoutLocked(true);
          setCanFetchMoreLive(false);
          setHasMoreLocal(false);
          setLiveFetchError(null);
          setFeedError(null);
          openStarterRadarUpgrade();
          return;
        }
        const isExhausted =
          res.status === 402 ||
          Boolean(data.keyExhausted) ||
          Boolean(data.keysExhausted) ||
          data.code === 'ALL_SCRAPECREATORS_KEYS_EXHAUSTED' ||
            data.code === 'ALL_IG_PROVIDERS_EXHAUSTED';
        const isRateLimited =
          res.status === 429 ||
          Boolean(data.rateLimited) ||
          data.code === 'ALL_SCRAPECREATORS_KEYS_RATE_LIMITED';
        const msg =
          (typeof data.error === 'string' && data.error) ||
          (isExhausted
            ? 'All ScrapeCreators API keys are currently exhausted. Add or top up a key in Doppler.'
            : isRateLimited
              ? 'All ScrapeCreators API keys are temporarily rate limited. Wait a moment and click Load Fresh.'
              : 'Could not batch fresh viral Reels.');
        if (isExhausted || isRateLimited) {
          setLiveFetchError({
            kind: isExhausted ? 'exhausted' : 'rate_limited',
            message: msg,
          });
          setCanFetchMoreLive(false);
        }
        if (reelsRef.current.length === 0) {
          setEmptyReason('upstream_error');
          setFilterEmptyReason(msg);
        }
        throw new Error(msg);
      }

      const shownCanonicalKeys = () =>
        new Set(
          [
            ...Array.from(hiddenShortcodesRef.current).map((id) => toCanonicalVideoIdKey(id)),
            ...reelsRef.current.map((r) => toCanonicalVideoIdKey(r.shortcode)),
          ].filter(Boolean)
        );
      const filterOnlyFresh = (candidates: GlobalReelItem[]): GlobalReelItem[] => {
        const excludeSet = shownCanonicalKeys();
        const batchSeen = new Set<string>();
        const out: GlobalReelItem[] = [];
        for (const r of candidates) {
          const k = toCanonicalVideoIdKey(r?.shortcode);
          if (!k || excludeSet.has(k) || batchSeen.has(k)) continue;
          batchSeen.add(k);
          out.push(r);
        }
        return out;
      };

      let lastPayload: Record<string, unknown> = data;
      let newReels = filterOnlyFresh(
        Array.isArray(data.reels) ? (data.reels as GlobalReelItem[]) : []
      );

      const responseExhaustedKeys = Boolean(data.keysExhausted || data.keyExhausted);
      const responseRateLimited = Boolean(data.rateLimited);

      // If background scouting started cleanly after 0 net-new hits, perform up to 3 short polls (3.5s)
      if (
        newReels.length === 0 &&
        Boolean(data.scoutingInProgress) &&
        !responseExhaustedKeys &&
        !responseRateLimited
      ) {
        for (let attempt = 1; attempt <= 3; attempt += 1) {
          await new Promise<void>((resolve) => {
            if (pollController.signal.aborted) {
              resolve();
              return;
            }
            const timerId = window.setTimeout(() => {
              batchPollTimerRef.current = null;
              resolve();
            }, 3_500);
            batchPollTimerRef.current = timerId;
            pollController.signal.addEventListener(
              'abort',
              () => {
                window.clearTimeout(timerId);
                batchPollTimerRef.current = null;
                resolve();
              },
              { once: true }
            );
          });

          if (
            pollController.signal.aborted ||
            feedRequestIdRef.current !== batchReqId ||
            activeScopeRef.current !== batchScope
          ) {
            return;
          }

          const pollRes = await aiFetch('/api/reels/feed', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: pollController.signal,
            body: JSON.stringify({
              ...requestBody,
              page: 1,
              manualTrigger: false,
              forceFresh: false,
              bypassSearchCooldown: false,
              freshPull: false,
              allowLiveScout: false,
              explicitPull: false,
            }),
          });
          if (!pollRes.ok) break;
          const pollData = (await pollRes.json().catch(() => ({}))) as Record<string, unknown>;
          if (
            pollController.signal.aborted ||
            feedRequestIdRef.current !== batchReqId ||
            activeScopeRef.current !== batchScope
          ) {
            return;
          }
          lastPayload = pollData;
          const polled = filterOnlyFresh(
            Array.isArray(pollData.reels) ? (pollData.reels as GlobalReelItem[]) : []
          );
          if (polled.length > 0) {
            newReels = polled;
            break;
          }
          if (!pollData.scoutingInProgress || pollData.keysExhausted || pollData.rateLimited) {
            break;
          }
        }
      }

      const existingTopic = savedTopics.find((t) => t.key === normalizeNicheKey(effectiveNiche));
      const nextBatchCount =
        typeof lastPayload.totalBatches === 'number'
          ? lastPayload.totalBatches
          : (existingTopic?.batches || 0) + 1;
      upsertSavedTopic(effectiveNiche, {
        batches: nextBatchCount,
        usedQueries: Array.isArray(lastPayload.usedQueries)
          ? (lastPayload.usedQueries as string[])
          : existingTopic?.usedQueries,
      });

      const finalExhaustedKeys = Boolean(lastPayload.keysExhausted || lastPayload.keyExhausted);
      const finalRateLimited = Boolean(lastPayload.rateLimited);
      const nextBatchPage =
        typeof lastPayload.nextPage === 'number' &&
        lastPayload.nextPage >= 1 &&
        lastPayload.nextPage <= 11
          ? lastPayload.nextPage
          : (requestPage % 11) + 1;
      setLivePage(nextBatchPage);
      livePageRef.current = nextBatchPage;

      const fresh = filterOnlyFresh(newReels);
      const serverHasMore =
        !finalExhaustedKeys &&
        !finalRateLimited &&
        (typeof lastPayload.hasMore === 'boolean'
          ? lastPayload.hasMore
          : !lastPayload.exhausted);

      if (fresh.length > 0) {
        const freshCodes = fresh.map((r) => r.shortcode);
        const merged = [...fresh, ...reelsRef.current];

        reelsRef.current = merged;
        setReels(merged);
        setBatchEnterDelays(buildBatchEnterDelayMap(freshCodes));
        setNewShortcodes((prev) => {
          const next = { ...prev };
          for (const code of freshCodes) next[code] = true;
          return next;
        });
        setEmptyReason(null);
        setFilterEmptyReason(null);
        appendRadarSessionQueueItems(activeQueueKeyRef.current, fresh, {
          hasMore: serverHasMore,
          nextPage: nextBatchPage,
        });
        void prefetchControllerRef.current?.registerInitialBatch(
          activePrefetchViewKey,
          merged,
          {
            hasMore: serverHasMore,
            keysExhausted: finalExhaustedKeys || finalRateLimited,
            nextPage: nextBatchPage,
            autoPrefetchBatch1: false,
          }
        );
        scopeCoordinatorRef.current.saveBucketSnapshot(batchScope, {
          reels: merged,
          canFetchMoreLive: serverHasMore,
          livePage: nextBatchPage,
          loadedBatches: prefetchControllerRef.current?.getSnapshot().batches ?? [],
          hasLoaded: true,
          loadedAt: Date.now(),
        });
        lastActiveScrollTopRef.current = 0;
        saveDeckSnapshot(activeDeckKeyRef.current, {
          loadedReels: merged,
          scrollTop: 0,
          hasMore: serverHasMore,
          nextPage: nextBatchPage,
          activeFilters: getCurrentDeckFilters(),
        });
        scrollRadarToTop('smooth');
      } else if (reelsRef.current.length === 0) {
        const nextFilterEmpty =
          typeof lastPayload.filterEmptyReason === 'string' && lastPayload.filterEmptyReason.trim()
            ? lastPayload.filterEmptyReason.trim()
            : null;
        setFilterEmptyReason(nextFilterEmpty);
        setEmptyReason(
          resolveBatchEmptyReason(
            lastPayload,
            hasNonDefaultVideoRadarFilters(liveFilterSnapshot, canonicalProfileNiche)
          )
        );
      }

      if (finalExhaustedKeys || finalRateLimited) {
        setLiveFetchError({
          kind: finalExhaustedKeys ? 'exhausted' : 'rate_limited',
          message:
            (typeof lastPayload.keyError === 'string' && lastPayload.keyError) ||
            (finalExhaustedKeys
              ? 'All ScrapeCreators API keys are currently exhausted. Add or top up a key in Doppler.'
              : 'All ScrapeCreators API keys are temporarily rate limited. Wait a moment and click Load Fresh.'),
        });
        setCanFetchMoreLive(false);
      } else {
        setCanFetchMoreLive(serverHasMore);
      }

      const localizedEffectiveNiche = translateNicheFromActiveLanguage(effectiveNiche);
      showToast(
        fresh.length > 0
          ? tUi('explore:auto.batchedFreshReelsFor', {
              v1: fresh.length,
              v2: localizedEffectiveNiche,
            })
          : finalExhaustedKeys
            ? tUi('explore:auto.allScrapeKeysExhausted')
            : typeof lastPayload.filterEmptyReason === 'string' && lastPayload.filterEmptyReason.trim()
              ? lastPayload.filterEmptyReason.trim()
              : tUi('explore:auto.noAdditionalUnseenReels', { v1: localizedEffectiveNiche })
      );
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      showToast(err instanceof Error ? err.message : 'Batch discovery failed.');
    } finally {
      if (batchPollAbortRef.current === pollController) {
        batchPollAbortRef.current = null;
      }
      setIsBatchingMore(false);
    }
  };

  const handleScoutNiche = async (e: React.FormEvent) => {
    e.preventDefault();
    const label = nicheScoutInput.trim();
    if (!normalizeNicheKey(label)) {
      setNicheModalError('Enter a niche (e.g. "Cinematic Filmmaking").');
      return;
    }
    setIsScoutingNiche(true);
    setNicheModalError(null);
    try {
      const parsedMinViews = minViews.trim() ? Number(minViews.trim()) : 0;
      const effectiveScoutMinViews =
        Number.isFinite(parsedMinViews) && parsedMinViews >= 0 ? parsedMinViews : 25_000;
      const res = await aiFetch('/api/reels/scout-niche', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nicheLabel: label,
          manualFreshBatch: true,
          minViews: effectiveScoutMinViews,
          language: effectiveTargetLanguage,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 429 && typeof data.cooldownRemainingMs === 'number') {
          setRadarStatus((prev) =>
            prev
              ? {
                  ...prev,
                  cooldownRemainingMs: data.cooldownRemainingMs,
                  nextScoutAllowedAt: data.nextScoutAllowedAt ?? prev.nextScoutAllowedAt,
                }
              : prev
          );
        }
        throw new Error(data.error || 'Could not scout a fresh batch.');
      }
      setShowScoutNicheModal(false);
      setActiveTab('all');
      setActiveNicheLabel(label);
      upsertSavedTopic(label, { batches: 1 });
      const discoveredCount = Array.isArray(data.reels) ? data.reels.length : 0;
      showToast(
        data.fromCache
          ? `Loaded ${discoveredCount} cached Reels for "${label}".`
          : `Scouted ${discoveredCount} fresh viral Reels (${formatCompactMetric(effectiveScoutMinViews)}+ views) for "${label}".`
      );
      void fetchRadarStatus();
    } catch (err) {
      setNicheModalError(err instanceof Error ? err.message : 'Fresh batch scout failed.');
    } finally {
      setIsScoutingNiche(false);
    }
  };

  const handleSetPrimaryNiche = async (label: string) => {
    const key = normalizeNicheKey(label);
    if (!key) return;
    setActiveNicheLabel(label);
    setActiveTab('all');
    try {
      await aiFetch('/api/radar/bootstrap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileId: activeProfileId || 'default',
          nicheSignature: computeRadarNicheSignature({
            primaryNiche: label,
            secondaryNiches: normalizedSecondaryNiches,
            targetAudience: normalizedTargetAudience,
            language: effectiveTargetLanguage,
          }),
          secondaryNiches: normalizedSecondaryNiches,
          targetAudience: normalizedTargetAudience,
          nicheLabel: label,
          nicheKey: key,
          language: effectiveTargetLanguage,
        }),
      });
      await fetchRadarStatus();
      showToast(`Primary niche set to "${label}".`);
    } catch {
      showToast(`Switched active topic to "${label}".`);
    }
  };

  const handleIngestUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = reelUrlInput.trim();
    if (!trimmed) {
      setUrlModalError('Paste a valid Instagram Reel link (including mobile /share/ links).');
      return;
    }
    setIsIngestingUrl(true);
    setUrlModalError(null);
    try {
      const res = await aiFetch('/api/reels/ingest-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed, markVaultSaved: true, savedFrom: 'add_url' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not ingest Instagram Reel URL.');
      }
      setShowAddUrlModal(false);
      setReelUrlInput('');
      if (data.reel) {
        const ingestedReel = data.reel as GlobalReelItem;
        setReels((prev) => {
          const rest = prev.filter((item) => item.shortcode !== ingestedReel.shortcode);
          return [ingestedReel, ...rest];
        });
        setActiveReel(ingestedReel);
        showToast(
          data.fromCache
            ? 'Loaded Reel instantly from permanent Vault cache.'
            : 'Saved Reel to Vault with permanent HD video & cover.'
        );
      }
      void fetchFeed();
    } catch (err) {
      setUrlModalError(err instanceof Error ? err.message : 'Failed to ingest Reel URL.');
    } finally {
      setIsIngestingUrl(false);
    }
  };

  const handleReelUpdated = useCallback((updated: GlobalReelItem) => {
    setReels((prev) => prev.map((item) => (item.shortcode === updated.shortcode ? updated : item)));
    setActiveReel((curr) => (curr && curr.shortcode === updated.shortcode ? updated : curr));
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onVaultChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        shortcode?: string;
        vault_saved?: boolean;
        reel?: GlobalReelItem;
      }>).detail;
      if (!detail?.shortcode) return;
      const targetCode = detail.shortcode;
      const savedFlag = Boolean(detail.vault_saved);
      setReels((prev) => {
        if (activeTab === 'vault' && !savedFlag) {
          return prev.filter((item) => item.shortcode !== targetCode);
        }
        return prev.map((item) =>
          item.shortcode === targetCode
            ? { ...(detail.reel || item), vault_saved: savedFlag }
            : item
        );
      });
      setActiveReel((curr) =>
        curr && curr.shortcode === targetCode
          ? { ...(detail.reel || curr), vault_saved: savedFlag }
          : curr
      );
    };
    window.addEventListener('youtumax:reel-vault-changed', onVaultChanged);
    return () => window.removeEventListener('youtumax:reel-vault-changed', onVaultChanged);
  }, [activeTab]);

  const missingCoverShortcodes = useMemo(
    () =>
      reels
        .filter((r) => !getSafeR2MediaUrl(r.thumb_r2_url) || failedThumbCodesRef.current.has(r.shortcode))
        .map((r) => r.shortcode),
    [reels, thumbRetryVersion]
  );

  const handleThumbFailed = useCallback((shortcode: string) => {
    failedThumbCodesRef.current.add(shortcode);
  }, []);

  const registerCardRef = useCallback((shortcode: string, node: HTMLElement | null) => {
    if (node) {
      cardRefsMap.current.set(shortcode, node);
    } else {
      cardRefsMap.current.delete(shortcode);
    }
  }, []);

  const handleStopInlinePlay = useCallback(() => {
    setPlayingReelId(null);
  }, []);

  const handleToggleMute = useCallback(() => {
    setIsMuted((m) => !m);
  }, []);

  const handleRepairMissingCovers = async () => {
    const dynamicTargets = reels
      .filter(
        (r) => !getSafeR2MediaUrl(r.thumb_r2_url) || failedThumbCodesRef.current.has(r.shortcode)
      )
      .map((r) => r.shortcode);
    if (isRepairingCovers || dynamicTargets.length === 0) return;
    setIsRepairingCovers(true);
    try {
      const targets = dynamicTargets.slice(0, 24);
      const BATCH_SIZE = 6;
      let totalRepaired = 0;
      let totalUnavailableRemoved = 0;

      for (let i = 0; i < targets.length; i += BATCH_SIZE) {
        const chunk = targets.slice(i, i + BATCH_SIZE);
        const res = await aiFetch('/api/reels/repair-thumbnails', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            shortcodes: chunk,
            limit: BATCH_SIZE,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.details || data.error || 'Could not repair missing covers.');
        }

        const repairedReels = Array.isArray(data.reels) ? (data.reels as GlobalReelItem[]) : [];
        const unavailableCodes = Array.isArray(data.unavailableShortcodes)
          ? (data.unavailableShortcodes as string[])
          : [];

        if (repairedReels.length > 0 || unavailableCodes.length > 0) {
          const byCode = new Map(repairedReels.map((r) => [r.shortcode, r]));
          const unavailableSet = new Set(unavailableCodes);
          totalRepaired += repairedReels.length;
          totalUnavailableRemoved += unavailableCodes.length;

          setReels((prev) =>
            prev
              .filter((item) => !unavailableSet.has(item.shortcode))
              .map((item) => byCode.get(item.shortcode) || item)
          );
          if (repairedReels.length > 0) {
            for (const r of repairedReels) {
              failedThumbCodesRef.current.delete(r.shortcode);
            }
            setThumbRetryVersion((v) => v + 1);
          }
        }
      }

      if (totalRepaired > 0) {
        showToast(
          `Repaired ${totalRepaired} missing ${totalRepaired === 1 ? 'cover' : 'covers'}.`
        );
      } else if (totalUnavailableRemoved > 0) {
        showToast(
          `Removed ${totalUnavailableRemoved} unavailable Instagram ${
            totalUnavailableRemoved === 1 ? 'post' : 'posts'
          }.`
        );
      } else {
        failedThumbCodesRef.current.clear();
        setThumbRetryVersion((v) => v + 1);
        showToast('Refreshed cover streams.');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Cover repair failed.');
    } finally {
      setIsRepairingCovers(false);
    }
  };

  const handleQuickVaultToggle = useCallback(
    async (e: React.MouseEvent, reel: GlobalReelItem) => {
      e.stopPropagation();
      const nextSaved = !Boolean(reel.vault_saved);
      handleReelUpdated({
        ...reel,
        vault_saved: nextSaved,
        ...(nextSaved && normalizeVaultAnalysisStatus(reel.analysis_status) !== 'ready'
          ? { analysis_status: 'queued', analysis_error: null }
          : {}),
      });
      if (nextSaved) {
        showToast('Saved to Vault — analyzing for your DNA in the background');
      }
      markReelViewedAndCheckPrefetch(reel.shortcode, {
        interaction: nextSaved ? 'saved' : 'viewed',
      });
      if (nextSaved) {
        void flushImpressions();
      }
      try {
        const res = nextSaved
          ? await aiFetch('/api/reels/vault', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                shortcode: reel.shortcode,
                savedFrom: 'manual',
                profileId: activeProfileId || 'default',
              }),
            })
          : await aiFetch(`/api/reels/vault/${encodeURIComponent(reel.shortcode)}`, {
              method: 'DELETE',
            });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Could not update Vault.');
        const resolvedReel: GlobalReelItem = data.reel
          ? ({
              ...(data.reel as GlobalReelItem),
              analysis_status:
                (data.analysisStatus as GlobalReelItem['analysis_status']) ??
                (data.reel as GlobalReelItem).analysis_status ??
                (nextSaved ? 'queued' : null),
            } as GlobalReelItem)
          : {
              ...reel,
              vault_saved: nextSaved,
              analysis_status: nextSaved ? (data.analysisStatus || 'queued') : null,
            };
        if (data.reel || data.analysisStatus) {
          handleReelUpdated(resolvedReel);
        }
        if (activeTab === 'vault' && !nextSaved) {
          setReels((prev) => prev.filter((item) => item.shortcode !== reel.shortcode));
        }
        emitEcosystemEvent('vault:updated', {
          source: 'ui',
          shortcode: reel.shortcode,
          itemId: reel.shortcode,
        });
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('youtumax:reel-vault-changed', {
              detail: {
                shortcode: reel.shortcode,
                vault_saved: nextSaved,
                reel: resolvedReel,
              },
            })
          );
        }
      } catch (err) {
        handleReelUpdated(reel);
        showToast(err instanceof Error ? err.message : 'Could not update Vault.');
      }
    },
    [
      activeProfileId,
      activeTab,
      flushImpressions,
      handleReelUpdated,
      markReelViewedAndCheckPrefetch,
      showToast,
    ]
  );

  const handleTrainBrainFromReel = useCallback(
    async (reel: GlobalReelItem, e?: React.MouseEvent) => {
      if (e) e.stopPropagation();
      const code = String(reel.shortcode || '').trim();
      if (!code) return;

      setTrainingShortcodes((prev) => ({ ...prev, [code]: true }));
      try {
        const res = await aiFetch('/api/creator-brain/train-from-reel', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            profileId: activeProfileId || 'default',
            shortcode: code,
            url: reel.permalink || `https://www.instagram.com/reel/${code}/`,
            platform: 'instagram',
            caption: reel.caption || reel.title || '',
            transcript: reel.transcript || '',
            views: typeof reel.views === 'number' ? reel.views : undefined,
            likes: typeof reel.likes === 'number' ? reel.likes : undefined,
            comments: typeof reel.comments === 'number' ? reel.comments : undefined,
            creatorHandle: reel.creator_handle || '',
            thumbnailUrl: reel.thumb_r2_url || reel.thumb_proxy_url || '',
            primaryNiche: canonicalProfileNiche || activeNicheLabel || '',
            pillarNiche:
              (Array.isArray(reel.niche_tags) && reel.niche_tags[0]) ||
              canonicalProfileNiche ||
              '',
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Could not train Creator Brain from this Reel.');
        }
        setTrainedShortcodes((prev) => ({ ...prev, [code]: true }));
        const countNote =
          typeof data.personalWinnersCount === 'number' && data.personalWinnersCount > 0
            ? ` (${data.personalWinnersCount} trained)`
            : '';
        showToast(
          data.alreadyTrained
            ? `Refreshed in your Creator Brain${countNote} — active across all AI tools.`
            : `Trained in your Creator Brain${countNote} — active across all AI tools.`
        );
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Could not train Creator Brain from this Reel.'
        );
      } finally {
        setTrainingShortcodes((prev) => {
          const next = { ...prev };
          delete next[code];
          return next;
        });
      }
    },
    [activeNicheLabel, activeProfileId, canonicalProfileNiche, showToast]
  );

  const handleToggleMoreLikeThis = useCallback(
    async (reel: GlobalReelItem, e?: React.MouseEvent) => {
      if (e) e.stopPropagation();
      const rawCode = String(reel.shortcode || '').trim();
      const canonicalKey = toCanonicalVideoIdKey(rawCode);
      if (!rawCode || !canonicalKey) return;

      const targetProfileId = activeProfileId || 'default';
      const wasLiked = Boolean(likedVideoIdsMap[canonicalKey]);
      const nextSignal = wasLiked ? 'remove' : 'more_like_this';
      const prevCount = tasteSignalCount;
      const prevPositiveCount = tastePositiveSignalCount;

      setLikedVideoIdsMap((prev) => {
        const next = { ...prev };
        if (wasLiked) {
          delete next[canonicalKey];
        } else {
          next[canonicalKey] = true;
        }
        return next;
      });
      setTasteSignalCount((prev) => (wasLiked ? Math.max(0, prev - 1) : prev + 1));
      setTastePositiveSignalCount((prev) => (wasLiked ? Math.max(0, prev - 1) : prev + 1));
      setUpdatingTasteMap((prev) => ({ ...prev, [canonicalKey]: true }));

      if (!wasLiked) {
        showToast('Noted — tuning your Radar for similar styles');
        // Gently boost unseen queued items below the clicked card without shifting visible cards
        setReels((prev) => {
          const clickedIdx = prev.findIndex(
            (item) => toCanonicalVideoIdKey(item.shortcode) === canonicalKey
          );
          if (clickedIdx < 0 || clickedIdx >= prev.length - 2) return prev;
          const keepEnd = Math.min(prev.length, Math.max(clickedIdx + 2, 4));
          const head = prev.slice(0, keepEnd);
          const tail = prev.slice(keepEnd);
          if (tail.length < 2) return prev;
          const targetFormat = String(reel.video_format || '').toLowerCase();
          const targetHandle = String(reel.creator_handle || '').toLowerCase();
          const targetClusters = new Set(
            (Array.isArray(reel.niche_clusters) ? reel.niche_clusters : [])
              .map((c) => String(c || '').toLowerCase())
              .filter(Boolean)
          );
          const scoreUnseen = (item: GlobalReelItem): number => {
            let s = 0;
            if (targetFormat && String(item.video_format || '').toLowerCase() === targetFormat) {
              s += 2;
            }
            if (targetHandle && String(item.creator_handle || '').toLowerCase() === targetHandle) {
              s += 2;
            }
            if (Array.isArray(item.niche_clusters)) {
              for (const c of item.niche_clusters) {
                if (targetClusters.has(String(c || '').toLowerCase())) {
                  s += 1;
                  break;
                }
              }
            }
            return s;
          };
          const sortedTail = [...tail].sort((a, b) => scoreUnseen(b) - scoreUnseen(a));
          const merged = [...head, ...sortedTail];
          reelsRef.current = merged;
          saveDeckSnapshot(activeDeckKeyRef.current, {
            loadedReels: merged,
            mergeUnseen: true,
            scrollTop: lastActiveScrollTopRef.current,
            activeFilters: getCurrentDeckFilters(),
          });
          return merged;
        });
      }

      try {
        const res = await aiFetch('/api/reels/feedback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            profileId: targetProfileId,
            videoId: rawCode,
            signal: nextSignal,
            reelMetadata: {
              title: reel.title,
              caption: reel.caption,
              creator_handle: reel.creator_handle,
              video_format: reel.video_format,
              duration_sec: reel.duration_sec,
              niche_clusters: reel.niche_clusters,
              niche_tags: reel.niche_tags,
              search_tags: reel.search_tags,
              trend_keywords: reel.trend_keywords,
              presenterPersona:
                (reel as { presenterPersona?: string | null }).presenterPersona ??
                (Array.isArray(reel.search_tags)
                  ? reel.search_tags
                      .find((t) => typeof t === 'string' && t.toLowerCase().startsWith('presenter:'))
                      ?.slice('presenter:'.length)
                  : undefined),
            },
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Could not update Radar taste feedback.');
        }
        if (activeProfileIdRef.current !== targetProfileId) return;
        applyFeedMemoryPayload(data as Record<string, unknown>);
      } catch (err) {
        if (activeProfileIdRef.current === targetProfileId) {
          setLikedVideoIdsMap((prev) => {
            const next = { ...prev };
            if (wasLiked) {
              next[canonicalKey] = true;
            } else {
              delete next[canonicalKey];
            }
            return next;
          });
          setTasteSignalCount(prevCount);
          setTastePositiveSignalCount(prevPositiveCount);
          showToast(
            err instanceof Error ? err.message : 'Could not update Radar taste feedback.'
          );
        }
      } finally {
        setUpdatingTasteMap((prev) => {
          const next = { ...prev };
          delete next[canonicalKey];
          return next;
        });
      }
    },
    [activeProfileId, applyFeedMemoryPayload, likedVideoIdsMap, tasteSignalCount, tastePositiveSignalCount, showToast]
  );

  // Stable card-level callbacks so React.memo on VideoRadarCard never re-renders cards when footer loading toggles
  const handleCardTrainBrain = useCallback(
    (e: React.MouseEvent, targetReel: GlobalReelItem) => {
      void handleTrainBrainFromReel(targetReel, e);
    },
    [handleTrainBrainFromReel]
  );

  const handleCardToggleMoreLikeThis = useCallback(
    (e: React.MouseEvent, targetReel: GlobalReelItem) => {
      markReelViewedAndCheckPrefetch(targetReel.shortcode, { interaction: 'viewed' });
      void handleToggleMoreLikeThis(targetReel, e);
    },
    [handleToggleMoreLikeThis, markReelViewedAndCheckPrefetch]
  );

  const handleResetTaste = useCallback(async () => {
    const targetProfileId = activeProfileId || 'default';
    setIsResettingTaste(true);
    try {
      const res = await aiFetch('/api/reels/taste/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profileId: targetProfileId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not reset Radar taste.');
      }
      if (activeProfileIdRef.current !== targetProfileId) return;
      setLikedVideoIdsMap({});
      setTasteSignalCount(0);
      setTastePositiveSignalCount(0);
      setTasteDiagnostics(null);
      setTasteSummary({ topFormats: [], topAngles: [], topClusters: [] });
      setFeedMemory({
        memoryEnabled: true,
        signalCount: 0,
        positiveSignalCount: 0,
        negativeSignalCount: 0,
        niches: [],
        keywords: [],
        formats: [],
        creators: [],
      });
      tunedEnabledRef.current = true;
      setTunedEnabled(true);
      onToggleRadarTuned?.(true);
      setShowTunedPopover(false);
      scopeCoordinatorRef.current.invalidateAll();
      lastCompletedFeedRef.current = null;
      showToast('Feed Memory cleared back to Creator DNA baseline');
      if (activeTab === 'all' && activeMode === 'feed') {
        void fetchFeed({ force: false, allowLiveScout: false, tunedEnabledOverride: true });
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not clear Feed Memory.');
    } finally {
      setIsResettingTaste(false);
    }
  }, [activeProfileId, activeTab, activeMode, fetchFeed, onToggleRadarTuned, showToast]);

  const handleToggleFeedMemoryEnabled = useCallback(
    async (nextEnabled: boolean) => {
      const targetProfileId = activeProfileId || 'default';
      const prevEnabled = tunedEnabledRef.current;
      tunedEnabledRef.current = nextEnabled;
      setTunedEnabled(nextEnabled);
      setFeedMemory((prev) => ({ ...prev, memoryEnabled: nextEnabled }));
      onToggleRadarTuned?.(nextEnabled);
      setIsUpdatingFeedMemory(true);
      try {
        const res = await aiFetch('/api/reels/taste/item', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            profileId: targetProfileId,
            action: 'toggle_enabled',
            enabled: nextEnabled,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Could not update Feed Memory setting.');
        }
        if (activeProfileIdRef.current === targetProfileId) {
          applyFeedMemoryPayload(data as Record<string, unknown>);
        }
        scopeCoordinatorRef.current.invalidateAll();
        lastCompletedFeedRef.current = null;
        void resetRadarSessionQueueKey(activeQueueKeyRef.current, {
          profileId: targetProfileId,
        }).catch(() => undefined);
        showToast(
          nextEnabled
            ? 'Feed Memory ON — ~65% matched to your preferences + ~35% fresh discovery'
            : 'Feed Memory OFF — showing 100% broad niche discovery'
        );
        if (activeTab === 'all' && activeMode === 'feed') {
          void fetchFeed({
            force: false,
            allowLiveScout: false,
            tunedEnabledOverride: nextEnabled,
          });
        }
      } catch (err) {
        if (activeProfileIdRef.current === targetProfileId) {
          tunedEnabledRef.current = prevEnabled;
          setTunedEnabled(prevEnabled);
          setFeedMemory((prev) => ({ ...prev, memoryEnabled: prevEnabled }));
          onToggleRadarTuned?.(prevEnabled);
          showToast(err instanceof Error ? err.message : 'Could not update Feed Memory.');
        }
      } finally {
        setIsUpdatingFeedMemory(false);
      }
    },
    [
      activeProfileId,
      activeTab,
      activeMode,
      applyFeedMemoryPayload,
      fetchFeed,
      onToggleRadarTuned,
      showToast,
    ]
  );

  const handleRemoveFeedMemoryItem = useCallback(
    async (category: FeedMemoryCategory, value: string) => {
      const targetProfileId = activeProfileId || 'default';
      const prevMemory = feedMemory;
      const normVal = value.trim().toLowerCase().replace(/^@+/, '');

      setFeedMemory((prev) => ({
        ...prev,
        niches:
          category === 'niche' ? prev.niches.filter((i) => i.key !== normVal) : prev.niches,
        keywords:
          category === 'keyword' ? prev.keywords.filter((i) => i.key !== normVal) : prev.keywords,
        formats:
          category === 'format' ? prev.formats.filter((i) => i.key !== normVal) : prev.formats,
        creators:
          category === 'creator'
            ? prev.creators.filter((c) => c.handle !== normVal)
            : prev.creators,
      }));
      setIsUpdatingFeedMemory(true);
      try {
        const res = await aiFetch('/api/reels/taste/item', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            profileId: targetProfileId,
            action: 'remove',
            category,
            value,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Could not remove Feed Memory item.');
        }
        if (activeProfileIdRef.current === targetProfileId) {
          applyFeedMemoryPayload(data as Record<string, unknown>);
        }
        scopeCoordinatorRef.current.invalidateAll();
        lastCompletedFeedRef.current = null;
        showToast(`Removed "${category === 'creator' ? `@${normVal}` : value}" from Feed Memory`);
        if (activeTab === 'all' && activeMode === 'feed') {
          void fetchFeed({ force: false, allowLiveScout: false, silent: true });
        }
      } catch (err) {
        if (activeProfileIdRef.current === targetProfileId) {
          setFeedMemory(prevMemory);
          showToast(err instanceof Error ? err.message : 'Could not remove Feed Memory item.');
        }
      } finally {
        setIsUpdatingFeedMemory(false);
      }
    },
    [activeProfileId, activeTab, activeMode, applyFeedMemoryPayload, feedMemory, fetchFeed, showToast]
  );

  const handleAddFeedMemoryItem = useCallback(
    async (category: FeedMemoryAddCategory, value: string) => {
      const targetProfileId = activeProfileId || 'default';
      const cleaned = value.trim();
      if (cleaned.length < 2) return;
      const normVal = cleaned.toLowerCase().replace(/^[@#]+/, '');
      const prevMemory = feedMemory;

      setFeedMemory((prev) => {
        if (category === 'creator') {
          if (prev.creators.some((c) => c.handle === normVal)) return prev;
          return {
            ...prev,
            creators: [{ handle: normVal, weight: 0.15, source: 'pinned' }, ...prev.creators],
          };
        }
        if (category === 'niche') {
          if (prev.niches.some((i) => i.key === normVal)) return prev;
          return {
            ...prev,
            niches: [{ key: normVal, label: normVal, weight: 0.92, source: 'pinned' }, ...prev.niches],
          };
        }
        if (prev.keywords.some((i) => i.key === normVal)) return prev;
        return {
          ...prev,
          keywords: [{ key: normVal, label: normVal, weight: 0.92, source: 'pinned' }, ...prev.keywords],
        };
      });
      setIsUpdatingFeedMemory(true);
      try {
        const res = await aiFetch('/api/reels/taste/item', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            profileId: targetProfileId,
            action: 'add',
            category,
            value: cleaned,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Could not add item to Feed Memory.');
        }
        if (activeProfileIdRef.current === targetProfileId) {
          applyFeedMemoryPayload(data as Record<string, unknown>);
        }
        scopeCoordinatorRef.current.invalidateAll();
        lastCompletedFeedRef.current = null;
        showToast(`Saved "${category === 'creator' ? `@${normVal}` : cleaned}" to Feed Memory`);
        if (activeTab === 'all' && activeMode === 'feed') {
          void fetchFeed({ force: false, allowLiveScout: false, silent: true });
        }
      } catch (err) {
        if (activeProfileIdRef.current === targetProfileId) {
          setFeedMemory(prevMemory);
          showToast(err instanceof Error ? err.message : 'Could not add item to Feed Memory.');
        }
      } finally {
        setIsUpdatingFeedMemory(false);
      }
    },
    [activeProfileId, activeTab, activeMode, applyFeedMemoryPayload, feedMemory, fetchFeed, showToast]
  );

  const handleSkipReel = useCallback(
    async (e: React.MouseEvent, reel: GlobalReelItem) => {
      e.stopPropagation();
      const targetProfileId = activeProfileId || 'default';
      const existingTimer = dwellTimersRef.current.get(reel.shortcode);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
        dwellTimersRef.current.delete(reel.shortcode);
      }
      pendingImpressionsRef.current.delete(reel.shortcode);
      hiddenShortcodesRef.current.add(reel.shortcode);
      removeReelFromDeck(activeDeckKeyRef.current, reel.shortcode);
      markReelViewedAndCheckPrefetch(reel.shortcode, {
        interaction: 'skipped',
        flushNow: true,
      });
      setReels((prev) => {
        const next = prev.filter((item) => item.shortcode !== reel.shortcode);
        reelsRef.current = next;
        return next;
      });
      setActiveReel((curr) => (curr && curr.shortcode === reel.shortcode ? null : curr));
      try {
        await aiFetch('/api/reels/impressions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            items: [{ shortcode: reel.shortcode, interaction: 'skipped' }],
          }),
        });
      } catch {
        // Non-fatal
      }
      try {
        const res = await aiFetch('/api/reels/feedback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            profileId: targetProfileId,
            videoId: reel.shortcode,
            signal: 'less_like_this',
            reelMetadata: {
              title: reel.title,
              caption: reel.caption,
              creator_handle: reel.creator_handle,
              video_format: reel.video_format,
              duration_sec: reel.duration_sec,
              niche_clusters: reel.niche_clusters,
              niche_tags: reel.niche_tags,
              search_tags: reel.search_tags,
              trend_keywords: reel.trend_keywords,
              presenterPersona:
                (reel as { presenterPersona?: string | null }).presenterPersona ??
                (Array.isArray(reel.search_tags)
                  ? reel.search_tags
                      .find((t) => typeof t === 'string' && t.toLowerCase().startsWith('presenter:'))
                      ?.slice('presenter:'.length)
                  : undefined),
            },
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok && activeProfileIdRef.current === targetProfileId) {
          applyFeedMemoryPayload(data as Record<string, unknown>);
        }
      } catch {
        // Non-fatal mild taste calibration
      }
    },
    [activeProfileId, markReelViewedAndCheckPrefetch]
  );

  const handleQuickAddToBoard = useCallback(
    async (e: React.MouseEvent, reel: GlobalReelItem) => {
      e.stopPropagation();
      markReelViewedAndCheckPrefetch(reel.shortcode, { interaction: 'saved' });
      setAddedToBoardCodes((prev) => ({ ...prev, [reel.shortcode]: true }));
      if (onAddReelToBoard) {
        await onAddReelToBoard(reel);
      } else if (onSendReelToBoardAgent) {
        onSendReelToBoardAgent({
          reel,
          videoUrl:
            getSafeR2MediaUrl(reel.video_r2_url) ||
            `/api/reels/${encodeURIComponent(reel.shortcode)}/stream`,
          transcript: (reel.transcript || '').trim(),
          breakdown: null,
        });
      }
      showToast(`Added "${reel.title.slice(0, 32)}" to Strategy Board.`);
    },
    [markReelViewedAndCheckPrefetch, onAddReelToBoard, onSendReelToBoardAgent, showToast]
  );

  const handleAdaptCardInStudio = useCallback(
    (e: React.MouseEvent, reel: GlobalReelItem) => {
      e.stopPropagation();
      setPlayingReelId(null);
      markReelViewedAndCheckPrefetch(reel.shortcode, {
        interaction: 'played',
        flushNow: true,
      });
      // Lightweight permanent Feed Memory signal (+0.8) on Adapt Script without blocking navigation
      const targetProfileId = activeProfileId || 'default';
      void aiFetch('/api/reels/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileId: targetProfileId,
          videoId: reel.shortcode,
          signal: 'adapted',
          reelMetadata: {
            title: reel.title,
            caption: reel.caption,
            creator_handle: reel.creator_handle,
            video_format: reel.video_format,
            duration_sec: reel.duration_sec,
            niche_clusters: reel.niche_clusters,
            niche_tags: reel.niche_tags,
            search_tags: reel.search_tags,
            trend_keywords: reel.trend_keywords,
          },
        }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && data.ok && activeProfileIdRef.current === targetProfileId) {
            applyFeedMemoryPayload(data as Record<string, unknown>);
          }
        })
        .catch(() => undefined);
      if (onAdaptInStudio) {
        onAdaptInStudio(reel);
      } else {
        void handleQuickAddToBoard(e, reel);
      }
    },
    [
      activeProfileId,
      applyFeedMemoryPayload,
      markReelViewedAndCheckPrefetch,
      onAdaptInStudio,
      handleQuickAddToBoard,
    ]
  );

  const activeTopicDisplay =
    activeNicheLabel.trim() || canonicalProfileNiche || 'All Niches';
  const activeTopicObj = savedTopics.find(
    (t) => t.key === normalizeNicheKey(activeTopicDisplay)
  );
  const isActivelySyncing =
    radarStatus?.radarStatus === 'seeding' || isBatchingMore || isScoutingNiche;

  const activeReelIndex = activeReel
    ? reels.findIndex((r) => r.shortcode === activeReel.shortcode)
    : -1;

  return (
    <div data-testid="videoradar-view" className="min-h-0 flex flex-col bg-[#08090a] text-[#f7f8f8]">
      {/* Slim Active-Sync Status Banner (shown only while actively seeding or batching) */}
      {isActivelySyncing && !statusStripDismissed && (
        <div
          id="radar-status-strip"
          data-testid="videoradar-status-strip"
          className="h-9 shrink-0 rounded-lg mb-3 bg-[#111215] border border-white/[0.1] px-3.5 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#7c3aed] shrink-0" />
            <p className="font-body text-[12px] text-[#f7f8f8] truncate">
              {radarStatus?.radarStatus === 'seeding'
                ? tUi('explore:auto.videoradarIsSeedingNewReels', { v1: activeTopicDisplay })
                : tUi('explore:auto.batchingFreshHighViewReels', { v1: activeTopicDisplay })}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setStatusStripDismissed(true)}
            aria-label={tUi('explore:reelsResearchFeed.dismissStatusStrip')}
            className="inline-flex items-center justify-center w-6 h-6 rounded-[6px] text-[#8a8f98] hover:text-[#f7f8f8] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Compact Visual 3-Step First-Win Activation Strip (shown ONLY when scriptsCount === 0) */}
      {showFirstWinActivationBanner && (
        <div
          role="region"
          aria-label={tUi('explore:reelsResearchFeed.firstWinQuickStart')}
          data-testid="first-win-activation-banner"
          className="mb-1.5 sm:mb-3 rounded-xl border border-white/[0.09] bg-[#111215] px-2.5 py-1.5 sm:px-4 sm:py-3 flex flex-row flex-nowrap lg:flex-row lg:items-center justify-between gap-1.5 sm:gap-2.5 min-w-0 max-w-full overflow-hidden"
        >
          <ol className="flex flex-row flex-nowrap sm:flex-wrap items-center gap-1.5 sm:gap-2 min-w-0 flex-1 overflow-x-auto scrollbar-none">
            <li className="inline-flex items-center gap-1.5 sm:gap-2 rounded-lg border border-white/[0.14] bg-[#191a1f] px-2 sm:px-2.5 py-1 sm:py-1.5 text-[11px] sm:text-xs font-semibold text-[#f7f8f8] shrink-0 sm:shrink sm:min-w-0 whitespace-nowrap">
              <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#ffffff] text-[10px] font-bold text-[#08090a]">
                1
              </span>
              <span className="sm:truncate">{tUi('explore:reelsResearchFeed.pickAStarterReel')}</span>
            </li>
            <li className="hidden sm:inline text-[#8a8f98] text-xs select-none" aria-hidden="true">
              →
            </li>
            <li className="inline-flex items-center gap-1.5 sm:gap-2 rounded-lg border border-white/[0.09] bg-[#08090a] px-2 sm:px-2.5 py-1 sm:py-1.5 text-[11px] sm:text-xs font-medium text-[#d0d6e0] shrink-0 sm:shrink sm:min-w-0 whitespace-nowrap">
              <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-white/[0.1] text-[10px] font-bold text-[#d0d6e0]">
                2
              </span>
              <span className="sm:truncate">{tUi('explore:reelsResearchFeed.clickAdaptScript5Cr')}</span>
            </li>
            <li className="hidden sm:inline text-[#8a8f98] text-xs select-none" aria-hidden="true">
              →
            </li>
            <li className="inline-flex items-center gap-1.5 sm:gap-2 rounded-lg border border-white/[0.09] bg-[#08090a] px-2 sm:px-2.5 py-1 sm:py-1.5 text-[11px] sm:text-xs font-medium text-[#d0d6e0] shrink-0 sm:shrink sm:min-w-0 whitespace-nowrap">
              <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-white/[0.1] text-[10px] font-bold text-[#d0d6e0]">
                3
              </span>
              <span className="sm:truncate">{tUi('explore:reelsResearchFeed.getYourDnaShootPlan')}</span>
            </li>
          </ol>
          <div className="flex items-center justify-end gap-1.5 sm:gap-2 shrink-0 min-w-0">
            {onStartBlankInStudio && (
              <button
                type="button"
                data-testid="first-win-start-blank-studio-btn"
                onClick={onStartBlankInStudio}
                className="hidden sm:inline-flex items-center justify-center gap-1 min-h-[44px] px-3 rounded-lg border border-white/[0.12] bg-[#191a1f] hover:border-white/[0.24] text-xs font-medium text-[#d0d6e0] hover:text-[#f7f8f8] transition-colors cursor-pointer whitespace-nowrap"
              >{tUi('explore:reelsResearchFeed.orStartFrom4Blueprints')}{' '}</button>
            )}
            {onDismissFirstWinActivationBanner && (
              <button
                type="button"
                data-testid="first-win-dismiss-btn"
                onClick={onDismissFirstWinActivationBanner}
                aria-label={tUi('explore:reelsResearchFeed.dismissActivationBanner')}
                className="inline-flex items-center justify-center min-h-[34px] min-w-[34px] sm:min-h-[44px] sm:min-w-[44px] rounded-lg text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-[#191a1f] transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}

      <main
        className={`flex-1 max-w-[1440px] w-full mx-auto flex flex-col gap-2 sm:gap-4 ${
          enableMobileCardSnap ? 'px-0 sm:px-0 py-0' : 'px-4 sm:px-6 py-5'
        }`}
      >
        {/* Compact Controls: Mobile strictly 2 rows (Search+Filters+Pull | Scrollable Pills+Formats); Desktop 3 rows */}
        {!(activeTab === 'tracked' && !isSearchActive && trackedHandles.length === 0) && (
        <section
          aria-label={tUi('explore:reelsResearchFeed.videoradarControls')}
          data-testid="videoradar-compact-controls"
          className={`scroll-mt-28 md:scroll-mt-20 ${
            enableMobileCardSnap ? 'max-md:snap-start md:snap-none ' : ''
          }flex flex-col gap-1.5 sm:gap-2 pb-2 sm:pb-3 border-b border-white/[0.08] min-w-0 max-w-full`}
        >
          {/* Mobile 2-row ceiling (< md): Row 1 = Search + Filters(lang badge) + Pull | Row 2 = Scrollable Scope + Memory + Tracked + Formats */}
          {/* Desktop (>= md): Clean 3-row layout preserved */}
          <div className="flex flex-col gap-1.5 sm:gap-2 min-w-0 max-w-full">
            {/* Search | Filters (with mobile language badge) | Desktop Language Pill | Pull Fresh */}
            {activeTab === 'vault' ? (
              <div className="flex items-center gap-2 min-w-0">
                <div className="relative flex-1 min-w-0">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#8a8f98]" />
                  <input
                    type="text"
                    data-testid="vault-instant-search-input"
                    value={vaultSearchQuery}
                    onChange={(e) => setVaultSearchQuery(e.target.value)}
                    placeholder={tUi('explore:reelsResearchFeed.searchSavedReelsHandlesTags')}
                    aria-label={tUi('explore:reelsResearchFeed.searchSavedVaultReels')}
                    className="w-full min-w-0 min-h-[40px] md:min-h-[40px] rounded-[8px] border border-white/[0.1] bg-[#191a1f] pl-9 pr-11 md:pr-8 py-1.5 md:py-2 text-base sm:text-sm text-[#f7f8f8] placeholder:text-[#8a8f98] focus:border-[#7c3aed] focus:outline-none"
                  />
                  {vaultSearchQuery && (
                    <button
                      type="button"
                      aria-label={tUi('explore:reelsResearchFeed.clearVaultSearch')}
                      onClick={() => setVaultSearchQuery('')}
                      className="absolute right-0.5 md:right-2 top-1/2 -translate-y-1/2 inline-flex items-center justify-center min-w-[40px] min-h-[40px] md:min-w-[28px] md:min-h-[28px] text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submitUniversalSearch(universalQuery, universalScope, {
                    live: true,
                  });
                }}
                className="flex flex-nowrap items-center gap-1.5 sm:gap-2 min-w-0 md:order-2"
              >
                <div className="relative flex-1 min-w-0">
                  <Search className="pointer-events-none absolute left-2.5 sm:left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#8a8f98]" />
                  <input
                    type="text"
                    data-testid="videoradar-universal-search-input"
                    value={universalQuery}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setUniversalQuery(nextVal);
                      if (nextVal.trim() === '') {
                        if (activeMode === 'search') {
                          handleExitSearchMode();
                        } else {
                          setLocalPreview(null);
                        }
                      }
                    }}
                    placeholder={tUi('explore:reelsResearchFeed.searchTopicsNichesOrHandles')}
                    aria-label={tUi('explore:reelsResearchFeed.searchTopicsCreatorsHashtagsOrAudio')}
                    className="w-full min-w-0 min-h-[40px] rounded-[8px] border border-white/[0.1] bg-[#191a1f] pl-8 sm:pl-9 pr-8 py-1.5 md:py-2 text-base sm:text-sm text-[#f7f8f8] placeholder:text-[#8a8f98] focus:border-[#7c3aed] focus:outline-none"
                  />
                  {universalQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        if (activeMode === 'search') {
                          handleExitSearchMode();
                        } else {
                          setUniversalQuery('');
                          setLocalPreview(null);
                        }
                      }}
                      aria-label={tUi('explore:reelsResearchFeed.clearSearchQuery')}
                      className="absolute right-0.5 md:right-2 top-1/2 -translate-y-1/2 inline-flex items-center justify-center min-w-[40px] min-h-[40px] md:min-w-[28px] md:min-h-[28px] text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  data-testid="videoradar-filters-btn"
                  onClick={() => setShowFiltersPanel((v) => !v)}
                  aria-expanded={showFiltersPanel}
                  aria-haspopup="dialog"
                  aria-label={tUi('explore:reelsResearchFeed.filters')}
                  title={tUi('explore:auto.feedLanguageClickToSwitch', { v1: radarLanguagePillLabel })}
                  className={`inline-flex items-center justify-center gap-1 sm:gap-1.5 min-h-[40px] px-2.5 sm:px-3 rounded-[8px] border text-[12px] font-semibold transition-colors duration-[120ms] shrink-0 whitespace-nowrap cursor-pointer ${
                    showFiltersPanel || extraFilterCount > 0
                      ? 'bg-[#191a1f] border-white/[0.2] text-[#f7f8f8]'
                      : 'bg-[#111215] border-white/[0.09] hover:border-white/[0.18] text-[#d0d6e0] hover:text-[#f7f8f8]'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#d0d6e0] shrink-0" />
                  <span className="hidden sm:inline">{tUi('explore:reelsResearchFeed.filters')}</span>
                  <span
                    data-testid="videoradar-mobile-language-pill"
                    className="md:hidden inline-flex items-center gap-0.5 font-mono text-[10px] font-semibold text-[#38bdf8] leading-none"
                  >
                    {effectiveLanguageMode === 'all' ? (
                      <Globe className="w-3 h-3 shrink-0" aria-hidden="true" />
                    ) : (
                      <span>
                        {getUiLanguageMeta(effectiveTargetLanguage).shortBadge}
                        {effectiveLanguageMode === 'smart_mix' ? '+' : ''}
                      </span>
                    )}
                  </span>
                  {extraFilterCount > 0 && (
                    <span
                      data-testid="videoradar-filters-count-badge"
                      className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[#ffffff] text-[#08090a] tabular-nums leading-none"
                    >
                      {extraFilterCount}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  data-testid="videoradar-language-filter-badge"
                  onClick={() => setShowFiltersPanel(true)}
                  title={tUi('explore:auto.feedLanguageClickToSwitch', { v1: radarLanguagePillLabel })}
                  className="hidden md:inline-flex items-center gap-1.5 min-h-[40px] max-w-[260px] lg:max-w-none px-2.5 rounded-[8px] border border-white/[0.09] hover:border-white/[0.18] bg-[#111215] text-[11px] font-mono text-[#d0d6e0] hover:text-[#f7f8f8] whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                >
                  <Globe className="w-3.5 h-3.5 text-[#8a8f98] shrink-0" />
                  <span>{radarLanguagePillLabel}</span>
                </button>

                <button
                  type="button"
                  data-testid="videoradar-batch-new-videos-btn"
                  onClick={() => void handleBatchNewVideos()}
                  disabled={isBatchingMore}
                  className={`inline-flex items-center justify-center gap-1 sm:gap-1.5 min-h-[40px] px-2.5 sm:px-3.5 rounded-[8px] font-body text-[11.5px] sm:text-[12px] font-semibold transition-colors duration-[120ms] shrink-0 whitespace-nowrap cursor-pointer max-w-[155px] sm:max-w-none ${
                    isRadarLockedForFree
                      ? 'border border-white/[0.14] bg-[#191a1f] text-[#f7f8f8] hover:border-white/[0.26]'
                      : 'bg-[#ffffff] text-[#08090a] hover:bg-[#e7e9ee] disabled:opacity-60'
                  }`}
                >
                  {isRadarLockedForFree ? (
                    <>
                      <Lock className="w-3.5 h-3.5 text-[#8a8f98] shrink-0" aria-hidden="true" />
                      <span className="hidden sm:inline">{tUi('explore:reelsResearchFeed.pullFreshVideos')}</span>
                      <span className="sm:hidden truncate">{tUi('explore:reelsResearchFeed.pullFresh')}</span>
                      <span className="hidden sm:inline rounded px-1 py-0.5 font-mono text-[10px] border border-white/[0.14] bg-[#111215] text-[#d0d6e0] tabular-nums">{tUi('explore:reelsResearchFeed.starter')}{' '}</span>
                    </>
                  ) : (
                    <>
                      {isBatchingMore && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
                      <span className="hidden sm:inline">
                        {isBatchingMore ? tUi('explore:auto.pulling') : tUi('explore:reelsResearchFeed.pullFreshVideos')}
                      </span>
                      <span className="sm:hidden truncate">
                        {isBatchingMore ? tUi('explore:auto.pulling') : tUi('explore:reelsResearchFeed.pullFresh')}
                      </span>
                      {!isBatchingMore && (
                        <span className="hidden sm:inline rounded px-1 py-0.5 font-mono text-[10px] border border-black/15 bg-black/10 text-[#08090a]/85 tabular-nums">
                          {tUi('explore:reelsResearchFeed.creditsBadge', { count: 3 })}
                        </span>
                      )}
                    </>
                  )}
                </button>
              </form>
            )}

            {/* Mobile Row 2: Single horizontally scrollable strip merging Scope + Feed Memory + Tracked Only + Formats */}
            {/* Desktop Row 1 & Row 3 via md:flex-col */}
            {activeTab !== 'vault' && (
              <div className="flex flex-nowrap md:flex-col items-center md:items-stretch gap-1.5 sm:gap-2 overflow-x-auto md:overflow-visible scrollbar-none pb-0.5 md:pb-0 min-w-0 max-w-full md:contents">
                {activeTab === 'all' && (
                  <div className="flex flex-nowrap md:flex-row items-center md:justify-between gap-1.5 md:gap-2 shrink-0 md:shrink min-w-0 md:order-1">
                    <div className="hidden sm:flex items-center gap-2 min-w-0">
                      <Sparkles className="w-3.5 h-3.5 text-[#7c3aed] shrink-0" />
                      <span
                        data-testid="videoradar-dna-subtitle"
                        className="font-mono text-[11px] text-[#8a8f98] truncate max-w-[300px] sm:max-w-[520px]"
                      >
                        {radarScope === 'my_niche'
                          ? getLocalizedNicheLabel(
                              sanitizeForYouNicheSubtitle(activeNicheLabel || canonicalProfileNiche),
                              tUi
                            ) || tUi('explore:reelsResearchFeed.dnaTailoredFallback')
                          : tUi('explore:reelsResearchFeed.adjacentCraftFallback')}
                      </span>
                    </div>

                    <div className="flex flex-nowrap md:flex-wrap items-center gap-1.5 md:gap-2 shrink-0 md:w-auto min-w-0">
                      <div
                        data-testid="videoradar-scope-switcher"
                        role="tablist"
                        aria-label={tUi('explore:reelsResearchFeed.creatorRadarScope')}
                        className="relative z-20 w-fit inline-flex items-center p-0.5 md:p-1 rounded-full bg-[#111215] border border-white/[0.09] gap-0.5 md:gap-1 shrink-0 md:order-3"
                      >
                        {RADAR_SCOPE_OPTIONS.map((item) => {
                          const isSelected = radarScope === item.id && activeMode === 'feed';
                          return (
                            <button
                              key={item.id}
                              type="button"
                              role="tab"
                              aria-selected={isSelected}
                              data-testid={item.testId}
                              onClick={() => handleRadarScopeChange(item.id)}
                              className={`relative min-h-[32px] px-2.5 md:px-3.5 py-1 rounded-full font-body text-[11px] md:text-[12px] font-semibold transition-colors duration-[120ms] whitespace-nowrap cursor-pointer ${
                                isSelected
                                  ? 'text-[#f7f8f8]'
                                  : 'text-[#8a8f98] hover:text-[#f7f8f8]'
                              }`}
                            >
                              {isSelected && (
                                <motion.span
                                  layoutId="videoradar-scope-pill"
                                  transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                                  className="pointer-events-none absolute inset-0 rounded-full bg-[#191a1f] border border-white/[0.14]"
                                />
                              )}
                              <span className="relative z-10 inline-flex items-center gap-1.5 pointer-events-none">
                                <span>
                                  {item.id === 'my_niche'
                                    ? tUi('explore:auto.myNicheScope')
                                    : tUi('explore:auto.creativeInspoScope')}
                                </span>
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      {(() => {
                        const totalSavedMemoryChips =
                          feedMemory.niches.length +
                          feedMemory.keywords.length +
                          feedMemory.formats.length +
                          feedMemory.creators.length;
                        const memoryBadgeCount = Math.max(
                          tastePositiveSignalCount,
                          totalSavedMemoryChips
                        );
                        const personaShortLabel =
                          normalizedCreatorPersona !== 'any'
                            ? CREATOR_ON_CAMERA_PERSONA_OPTIONS.find(
                                (opt) => opt.id === normalizedCreatorPersona
                              )?.shortLabel || normalizedCreatorPersona
                            : null;
                        const isMemoryActive =
                          tunedEnabled && (memoryBadgeCount > 0 || Boolean(personaShortLabel));
                        const pillLabel = !tunedEnabled
                          ? tUi('explore:feedMemory.pillOff')
                          : memoryBadgeCount > 0
                            ? tUi('explore:feedMemory.pillCount', { count: memoryBadgeCount })
                            : personaShortLabel
                              ? tUi('explore:feedMemory.pillPersona', { persona: personaShortLabel })
                              : tUi('explore:feedMemory.pillDefault');

                        return (
                          <div ref={tunedPopoverRef} className="relative z-30 inline-flex items-center shrink-0 md:order-1">
                            <button
                              type="button"
                              data-testid="videoradar-feed-memory-btn"
                              aria-expanded={showTunedPopover}
                              aria-haspopup="dialog"
                              onClick={() => setShowTunedPopover((prev) => !prev)}
                              title={
                                tunedEnabled
                                  ? tUi('explore:auto.inspectOrEditYourPermanent')
                                  : tUi('explore:auto.feedMemoryIsPaused100')
                              }
                              className={`inline-flex items-center gap-1.5 md:gap-2 min-h-[34px] px-2.5 md:px-3 rounded-full border font-mono text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                                isMemoryActive
                                  ? 'bg-[#191a1f] border-white/[0.16] text-[#f7f8f8] hover:border-white/[0.26]'
                                  : tunedEnabled
                                    ? 'bg-[#111215] border-white/[0.09] text-[#d0d6e0] hover:text-[#f7f8f8] hover:border-white/[0.18]'
                                    : 'bg-[#111215] border-white/[0.09] text-[#8a8f98] hover:text-[#f7f8f8]'
                              } ${showTunedPopover ? 'ring-1 ring-[#7c3aed]/60' : ''}`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                  isMemoryActive
                                    ? 'bg-[#22c55e]'
                                    : tunedEnabled
                                      ? 'bg-[#8a8f98]'
                                      : 'bg-white/25'
                                }`}
                                aria-hidden="true"
                              />
                              <span>{pillLabel}</span>
                              <SlidersHorizontal
                                className="w-3 h-3 md:w-3.5 md:h-3.5 text-[#8a8f98] shrink-0"
                                aria-hidden="true"
                              />
                            </button>

                            <FeedMemoryDrawer
                              open={showTunedPopover}
                              onClose={() => setShowTunedPopover(false)}
                              memory={{
                                ...feedMemory,
                                memoryEnabled: tunedEnabled,
                                signalCount: tasteSignalCount,
                                positiveSignalCount: tastePositiveSignalCount,
                              }}
                              creatorPersona={normalizedCreatorPersona}
                              diagnostics={tasteDiagnostics}
                              isUpdating={isUpdatingFeedMemory}
                              isResetting={isResettingTaste}
                              onToggleEnabled={handleToggleFeedMemoryEnabled}
                              onRemoveItem={handleRemoveFeedMemoryItem}
                              onAddItem={handleAddFeedMemoryItem}
                              onClearAll={handleResetTaste}
                              onChangeCreatorPersona={onChangeCreatorPersona}
                            />
                          </div>
                        );
                      })()}

                      <button
                        type="button"
                        data-testid="videoradar-tracked-only-pill"
                        aria-pressed={trackedOnlyFilter}
                        onClick={() => setTrackedOnlyFilter((prev) => !prev)}
                        className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 md:px-3 rounded-full border font-mono text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 md:order-2 ${
                          trackedOnlyFilter
                            ? 'bg-[#38bdf8]/12 border-[#38bdf8]/45 text-[#38bdf8]'
                            : 'bg-[#111215] border-white/[0.09] text-[#d0d6e0] hover:text-[#f7f8f8] hover:border-white/[0.18]'
                        }`}
                      >
                        <Users className="w-3 h-3 md:w-3.5 md:h-3.5 shrink-0" aria-hidden="true" />
                        <span>{tUi('explore:reelsResearchFeed.trackedOnly')}{trackedHandlesSet.size > 0 ? ` (${trackedHandlesSet.size})` : ''}
                        </span>
                      </button>
                    </div>
                  </div>
                )}

                {!isSearchActive && (
                  <div
                    data-testid="videoradar-format-filter-bar"
                    role="group"
                    aria-label={tUi('explore:reelsResearchFeed.filterByVideoFormat')}
                    className="flex items-center flex-nowrap md:overflow-x-auto scrollbar-none gap-1.5 shrink-0 md:shrink min-w-0 md:max-w-full md:order-3 md:pb-0.5"
                  >
                    <span className="md:hidden h-4 w-px bg-white/[0.12] shrink-0 mx-0.5" aria-hidden="true" />
                    <span className="inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-[0.06em] text-[#8a8f98] shrink-0 pr-0.5">
                      <Film className="w-3 h-3 text-[#8a8f98]" />
                      <span className="hidden md:inline">{tUi('explore:reelsResearchFeed.format')}</span>
                    </span>
                    <button
                      type="button"
                      data-testid="videoradar-format-all"
                      aria-pressed={selectedFormat === 'all'}
                      onClick={() => handleFormatChange('all')}
                      className={`inline-flex items-center justify-center min-h-[34px] md:min-h-0 px-2.5 py-1 rounded-[7px] border font-body text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors duration-[120ms] cursor-pointer ${
                        selectedFormat === 'all'
                          ? 'bg-[#ffffff] border-[#ffffff] text-[#08090a] font-semibold'
                          : 'bg-[#111215] border-white/[0.09] text-[#8a8f98] hover:text-[#f7f8f8] hover:border-white/[0.18]'
                      }`}
                    >{tUi('explore:reelsResearchFeed.allFormats')}{' '}</button>
                    {getLocalizedVideoRadarFormats(tUi).map((fmt) => {
                      const isSelected = selectedFormat === fmt.id;
                      return (
                        <button
                          key={fmt.id}
                          type="button"
                          data-testid={`videoradar-format-${fmt.id}`}
                          aria-pressed={isSelected}
                          title={fmt.description}
                          onClick={() => handleFormatChange(fmt.id)}
                          className={`inline-flex items-center justify-center min-h-[34px] md:min-h-0 px-2.5 py-1 rounded-[7px] border font-body text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors duration-[120ms] cursor-pointer ${
                            isSelected
                              ? 'bg-[#ffffff] border-[#ffffff] text-[#08090a] font-semibold'
                              : 'bg-[#111215] border-white/[0.09] text-[#8a8f98] hover:text-[#f7f8f8] hover:border-white/[0.18]'
                          }`}
                        >
                          {fmt.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Vault Category Bar */}
            {activeTab === 'vault' && (
              <div
                data-testid="vault-auto-category-filter-bar"
                className="flex flex-col gap-2 pt-0.5 min-w-0 max-w-full"
              >
                <div
                  role="group"
                  aria-label={tUi('explore:reelsResearchFeed.filterVaultByAutoDetectedCategory')}
                  className="flex items-center flex-nowrap md:flex-wrap overflow-x-auto md:overflow-visible scrollbar-none gap-1.5 min-w-0"
                >
                  <button
                    type="button"
                    data-testid="vault-filter-all"
                    aria-pressed={vaultCategoryFilter === 'all' && !vaultReadyOnly}
                    onClick={() => {
                      setVaultCategoryFilter('all');
                      setVaultReadyOnly(false);
                    }}
                    className={`inline-flex items-center justify-center min-h-[34px] md:min-h-0 px-2.5 py-1 rounded-[7px] border font-body text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      vaultCategoryFilter === 'all' && !vaultReadyOnly
                        ? 'bg-[#ffffff] border-[#ffffff] text-[#08090a] font-semibold'
                        : 'bg-[#111215] border-white/[0.09] text-[#8a8f98] hover:text-[#f7f8f8] hover:border-white/[0.18]'
                    }`}
                  >{tUi('explore:reelsResearchFeed.allSaved')}{reels.length})
                  </button>

                  <button
                    type="button"
                    data-testid="vault-filter-ready"
                    aria-pressed={vaultReadyOnly}
                    onClick={() => setVaultReadyOnly((prev) => !prev)}
                    className={`inline-flex items-center justify-center gap-1 min-h-[34px] md:min-h-0 px-2.5 py-1 rounded-[7px] border font-body text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      vaultReadyOnly
                        ? 'bg-[#22c55e]/15 border-[#22c55e]/45 text-[#22c55e] font-semibold'
                        : 'bg-[#111215] border-white/[0.09] text-[#8a8f98] hover:text-[#f7f8f8] hover:border-[#22c55e]/45'
                    }`}
                  >
                    <span className="text-[#22c55e]">✦</span>
                    <span>{tUi('explore:reelsResearchFeed.readyToAdapt')}{vaultReadyCount})</span>
                  </button>

                  {vaultCategories.map(({ category, count }) => {
                    const isSelected = vaultCategoryFilter.toLowerCase() === category.toLowerCase();
                    return (
                      <button
                        key={category}
                        type="button"
                        data-testid={`vault-category-chip-${category.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                        aria-pressed={isSelected}
                        onClick={() =>
                          setVaultCategoryFilter((prev) =>
                            prev.toLowerCase() === category.toLowerCase() ? 'all' : category
                          )
                        }
                        className={`inline-flex items-center justify-center min-h-[34px] md:min-h-0 px-2.5 py-1 rounded-[7px] border font-body text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#ffffff] border-[#ffffff] text-[#08090a] font-semibold'
                            : 'bg-[#111215] border-white/[0.09] text-[#8a8f98] hover:text-[#f7f8f8] hover:border-white/[0.18]'
                        }`}
                      >
                        {category}{' '}
                        <span className="font-mono text-[10px] opacity-75">({count})</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Instant 0-credit preview hint while typing a query (hidden once search results are active) */}
          {!isSearchActive && localPreview && localPreview.query === universalQuery.trim() && (
            <div
              data-testid="videoradar-local-preview-banner"
              className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-white/[0.09] bg-[#111215] px-3 py-1.5 text-[11px] text-[#8a8f98]"
            >
              <span className="font-mono tabular-nums text-[#f7f8f8]">
                {localPreview.cachedCount}{' '}{tUi('explore:reelsResearchFeed.cached')}{' '}
                {localPreview.cachedCount === 1 ? 'match' : 'matches'}
              </span>
              <div className="flex items-center gap-3">
                {localPreview.cachedCount > 0 && (
                  <button
                    type="button"
                    data-testid="videoradar-view-cached-btn"
                    onClick={() =>
                      submitUniversalSearch(universalQuery, universalScope, {
                        live: false,
                      })
                    }
                    className="font-semibold text-[#d0d6e0] hover:text-[#f7f8f8] hover:underline cursor-pointer"
                  >{tUi('explore:reelsResearchFeed.showCached')}{' '}</button>
                )}
                <button
                  type="button"
                  data-testid="videoradar-search-live-btn"
                  disabled={isLoadingInitial && activeMode === 'search'}
                  onClick={() =>
                    submitUniversalSearch(universalQuery, universalScope, {
                      live: true,
                    })
                  }
                  className="font-semibold text-[#f7f8f8] hover:underline cursor-pointer"
                >{tUi('explore:reelsResearchFeed.searchLiveInstagram')}{' '}</button>
              </div>
            </div>
          )}

          {/* Active Search Source Transparency Banner */}
          {activeMode === 'search' && activeSearchQuery && (
            <div
              data-testid="videoradar-active-search-bar"
              className="flex flex-wrap items-center justify-between gap-2.5 rounded-[8px] bg-[#123138]/75 border border-[#1D4D57] px-3 py-2"
            >
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="font-body text-[12px] text-[#F3F5F7] truncate">{tUi('explore:reelsResearchFeed.search')}{' '}
                  <strong className="text-[#38bdf8]">{"“"}{activeSearchQuery}{"”"}</strong>
                </span>
                {activeSearchMeta && (
                  <span
                    data-testid={
                      activeSearchMeta.source === 'local_cache'
                        ? 'videoradar-active-local-info'
                        : 'videoradar-active-live-info'
                    }
                    className={`inline-flex items-center gap-2 font-mono text-[11px] px-2 py-0.5 rounded-[4px] bg-[#0B0E11] border tabular-nums ${
                      activeSearchMeta.source === 'live_instagram'
                        ? 'border-[#38B27A]/50 text-[#38B27A]'
                        : 'border-[#222B35] text-[#8D99A6]'
                    }`}
                  >
                    {formatSearchSourceBannerText({
                      source: activeSearchMeta.source,
                      shownCount: reels.length,
                      totalMatching: activeSearchMeta.totalMatching,
                      query: activeSearchQuery,
                      newlyAddedCount: activeSearchMeta.newlyAddedCount,
                      livePageShown: activeSearchMeta.livePageShown,
                      liveCount: activeSearchMeta.liveCount,
                      localCount: activeSearchMeta.localCount,
                      lane: activeSearchMeta.lane,
                    })}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {searchOriginRef.current === 'universal' && hasMoreSearch && (
                  <button
                    type="button"
                    data-testid="videoradar-pull-fresh-batch-btn"
                    disabled={isLoadingInitial || isLoadingMore}
                    onClick={() => {
                      if (reels.length > 0) {
                        void loadMore({ manual: true });
                      } else {
                        void executeUniversalSearch(activeSearchQuery, universalScope, {
                          live: true,
                          allowAutoLive: true,
                          laneState: laneStateRef.current,
                          excludeShortcodes: [],
                        });
                      }
                    }}
                    className="inline-flex items-center justify-center gap-1 min-h-[44px] md:min-h-[30px] px-3 md:px-2.5 py-1 rounded-[6px] bg-[#0B0E11] border border-[#38bdf8]/70 hover:bg-[#ffffff] text-[#38bdf8] hover:text-[#0B0E11] font-body text-[11px] font-semibold disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    {(isLoadingInitial || isLoadingMore) && (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    )}
                    <span>{tUi('explore:reelsResearchFeed.pullMore')}</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="videoradar-back-to-fresh-mix-btn"
                  onClick={handleExitSearchMode}
                  className="inline-flex items-center justify-center gap-1 min-h-[44px] md:min-h-[30px] px-3 md:px-2.5 py-1 rounded-[6px] bg-[#0B0E11] border border-[#222B35] hover:border-[#38bdf8] text-[#F3F5F7] font-body text-[11px] font-medium cursor-pointer"
                >
                  <ArrowLeft className="w-3 h-3" />
                  <span>{tUi('explore:reelsResearchFeed.back')}</span>
                </button>
                <button
                  type="button"
                  data-testid="videoradar-save-search-niche-btn"
                  onClick={() => {
                    upsertSavedTopic(activeSearchQuery);
                    showToast(`Saved "${activeSearchQuery}" to your saved topics in Filters.`);
                  }}
                  className="inline-flex items-center justify-center gap-1 min-h-[44px] md:min-h-[30px] px-3 md:px-2.5 py-1 rounded-[6px] bg-[#0B0E11] border border-[#222B35] hover:border-[#38B27A] text-[#38B27A] font-body text-[11px] font-medium cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>{tUi('explore:reelsResearchFeed.saveTopic')}</span>
                </button>
              </div>
            </div>
          )}

          {/* Matched Creators Strip (Universal Search Creator matches) */}
          {activeSearchQuery && matchedCreators.length > 0 && (
            <div
              data-testid="videoradar-matched-creators-strip"
              className="flex items-center gap-2.5 overflow-x-auto pb-1 max-w-full"
            >
              {matchedCreators.map((c) => {
                const safeAvatar =
                  getSafeR2MediaUrl(c.avatar_url) || getProxiedImageUrl(c.avatar_url);
                const handleLower = normalizeInstagramHandle(c.handle);
                const isTracked = isCreatorTracked(c.handle, trackedHandlesSet) || Boolean(c.is_tracked);
                const isPreviewing = previewingCreatorHandle === handleLower;
                const initials = c.handle.slice(0, 2).toUpperCase();
                const followerCount =
                  typeof c.followers === 'number' ? c.followers : c.followers_count || 0;
                const hasDistinctFullName =
                  Boolean(c.full_name) &&
                  c.full_name!.trim().toLowerCase() !== c.handle.trim().toLowerCase();
                return (
                  <div
                    key={c.handle}
                    className="shrink-0 flex items-center gap-2.5 rounded-[10px] border border-[#222B35] bg-[#13181E] px-3 py-2"
                  >
                    {safeAvatar ? (
                      <img
                        src={safeAvatar}
                        alt={`@${c.handle}`}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          const img = e.currentTarget;
                          img.style.display = 'none';
                          const fallback = img.nextElementSibling as HTMLElement | null;
                          if (fallback) fallback.style.display = 'flex';
                        }}
                        className="w-8 h-8 rounded-full object-cover border border-white/[0.12] shrink-0"
                      />
                    ) : null}
                    <div
                      style={safeAvatar ? { display: 'none' } : undefined}
                      className="w-8 h-8 rounded-full bg-[#191a1f] border border-white/[0.12] flex items-center justify-center font-mono text-[11px] font-semibold text-[#f7f8f8] shrink-0"
                    >
                      {initials}
                    </div>
                    <div className="min-w-0 max-w-[165px]">
                      <div className="font-body text-[12px] font-semibold text-[#F3F5F7] truncate">
                        @{c.handle}
                      </div>
                      <div className="font-mono text-[10px] text-[#8D99A6] truncate">
                        {hasDistinctFullName ? `${c.full_name} · ` : ''}
                        {followerCount > 0
                          ? `${formatCompactMetric(followerCount)} followers`
                          : tUi('explore:auto.creator')}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={isPreviewing}
                        onClick={() => void handlePreviewCreatorReels(c.handle)}
                        className="min-h-[44px] md:min-h-[30px] px-3 md:px-2 py-1 rounded-[6px] bg-[#0B0E11] border border-[#222B35] hover:border-[#38bdf8] text-[11px] font-medium text-[#F3F5F7] disabled:opacity-50 cursor-pointer"
                      >
                        {isPreviewing ? tUi('explore:auto.loading') : tUi('explore:auto.previewReels')}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => void handleQuickToggleTrackCreator(c.handle, e)}
                        className={`min-h-[44px] md:min-h-[30px] px-3 md:px-2 py-1 rounded-[6px] border text-[11px] font-medium cursor-pointer ${
                          isTracked
                            ? 'bg-[#123138] border-[#38B27A]/60 text-[#38B27A]'
                            : 'bg-[#0B0E11] border-[#222B35] hover:border-[#1D4D57] text-[#F3F5F7]'
                        }`}
                      >
                        {isTracked ? tUi('explore:auto.tracked') : tUi('explore:reelPlayerModal.track')}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
        )}

        {/* Slide-Up Filters Bottom Sheet (Mobile) & Centered Filters Dialog (Desktop) */}
        <VideoRadarFiltersSheet
          isOpen={showFiltersPanel}
          liveSnapshot={liveFilterSnapshot}
          canonicalProfileNiche={canonicalProfileNiche}
          effectiveTargetLanguage={effectiveTargetLanguage}
          languageMode={effectiveLanguageMode}
          localShareTarget={effectiveLocalShareTarget}
          nativeLanguageLabel={uiLangMeta.nativeName}
          onSelectLanguageMode={handleSelectRadarLanguageMode}
          activeDnaNicheSubtitle={
            radarScope === 'my_niche'
              ? sanitizeForYouNicheSubtitle(activeNicheLabel || canonicalProfileNiche) ||
                'DNA-tailored creators & fresh breakout videos'
              : 'Adjacent high-craft storytelling & creative peers outside your core niche'
          }
          savedTopics={savedTopics}
          primaryNicheLabel={radarStatus?.nicheLabel || ''}
          displayedCreators={displayedCreators}
          tasteSignalCount={tastePositiveSignalCount}
          tasteSummary={tasteSummary}
          isResettingTaste={isResettingTaste}
          isBatchingMore={isBatchingMore}
          activeMode={activeMode}
          activeTab={activeTab}
          unseenRemaining={unseenRemaining}
          missingCoverCount={missingCoverShortcodes.length}
          isRepairingCovers={isRepairingCovers}
          onClose={() => setShowFiltersPanel(false)}
          onApplyFilters={handleApplyFiltersFromSheet}
          onResetTaste={handleResetTaste}
          onShuffleFreshMix={handleShuffleFreshMix}
          onBatchNewVideos={handleBatchNewVideos}
          onOpenNewTopicModal={() => {
            setNicheModalError(null);
            setShowScoutNicheModal(true);
          }}
          onSetPrimaryNiche={handleSetPrimaryNiche}
          onRemoveSavedTopic={(topicKey) => {
            setSavedTopics((prev) => {
              const next = prev.filter((t) => t.key !== topicKey);
              persistSavedTopics(next, userId, activeProfileId);
              return next;
            });
            if (normalizeNicheKey(activeNicheLabel) === topicKey) {
              setActiveNicheLabel('');
            }
          }}
          onUntrackChannel={handleUntrackChannel}
          onOpenAddUrlModal={() => {
            setUrlModalError(null);
            setShowAddUrlModal(true);
          }}
          onRepairMissingCovers={handleRepairMissingCovers}
        />

        {/* Inline Toast */}
        {toastMessage && (
          <div className="flex items-center justify-between rounded-[10px] border border-[#1D4D57] bg-[#123138] px-4 py-2 text-[12px] text-[#F3F5F7]">
            <span>{toastMessage}</span>
            <button
              type="button"
              onClick={() => setToastMessage(null)}
              className="text-[#8D99A6] hover:text-[#F3F5F7] cursor-pointer"
              aria-label={tUi('explore:reelsResearchFeed.dismissNotification')}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Cold-start DNA Seeding or Adapting Banner */}
        {(coldStartSeeding || radarStatus?.radarStatus === 'seeding' || isAdaptingNiche) &&
          isLoadingInitial &&
          reels.length === 0 && (
            <div
              data-testid={
                coldStartSeeding || radarStatus?.radarStatus === 'seeding'
                  ? 'videoradar-cold-start-banner'
                  : 'videoradar-adapting-banner'
              }
              className="flex items-center gap-2.5 rounded-[10px] border border-[#38bdf8]/35 bg-[#191a1f]/75 px-3.5 py-2.5 text-[12px] text-[#7dd3fc]"
            >
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#38bdf8] shrink-0" />
              <span className="truncate">
                {coldStartSeeding || radarStatus?.radarStatus === 'seeding'
                  ? tUi('explore:auto.buildingYourDnaRadarScouting')
                  : (
                    <>{tUi('explore:reelsResearchFeed.adaptingVideoradarTo')}{' '}
                      <strong className="text-[#F8FAFC] font-semibold">
                        {canonicalProfileNiche || activeTopicDisplay || tUi('explore:auto.yourProfile')}
                      </strong>
                      ...
                    </>
                  )}
              </span>
            </div>
          )}

        {/* Responsive Centered VideoRadar Grid */}
        {shouldRenderVideoRadarSkeletons(isLoadingInitial, reels.length) ? (
          <section className={getVideoRadarGridClass(isAiDrawerOpen)}>
            {Array.from({ length: 8 }).map((_, idx) => (
              <div key={idx} className={VIDEO_RADAR_CARD_SHELL_CLASS}>
                <div className="flex-1 min-h-0 w-full shimmer-skeleton" />
                <div className={VIDEO_RADAR_FOOTER_CLASS}>
                  <div className="h-3.5 w-4/5 shimmer-skeleton rounded" />
                  <div className="h-3 w-1/2 shimmer-skeleton rounded" />
                  <div className="grid grid-cols-3 gap-2 pt-1.5 border-t border-[#222B35]">
                    <div className="h-6 shimmer-skeleton rounded" />
                    <div className="h-6 shimmer-skeleton rounded" />
                    <div className="h-6 shimmer-skeleton rounded" />
                  </div>
                  <div className="h-8 w-full shimmer-skeleton rounded-lg mt-1" />
                </div>
              </div>
            ))}
          </section>
        ) : reels.length === 0 && backendUnconfigured ? (
          <div className="rounded-[10px] border border-[#222B35] bg-[#13181E] p-8 text-center">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-[10px] border border-[#222B35] bg-[#0B0E11] text-[#38bdf8]">
              <Film className="h-5 w-5" />
            </div>
            <h3 className="mt-4 text-[15px] font-semibold text-[#F3F5F7]">{tUi('explore:reelsResearchFeed.discoveryFeedIsTemporarilyUnavailable')}{' '}</h3>
            <p className="mt-2 mx-auto max-w-md text-[13px] leading-relaxed text-[#8D99A6]">{tUi('explore:reelsResearchFeed.liveVideoDiscoveryIsOfflineRight')}{' '}</p>
            <button
              type="button"
              onClick={() => void fetchFeed()}
              className="mt-4 inline-flex items-center gap-1.5 rounded-[6px] border border-[#222B35] bg-[#0B0E11] px-4 py-2 text-[12px] font-medium text-[#F3F5F7] hover:border-[#38bdf8] transition-colors cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />{tUi('explore:reelsResearchFeed.tryAgain')}{' '}</button>
          </div>
        ) : reels.length === 0 && (feedError || liveFetchError) ? (
          <div
            data-testid="videoradar-live-fetch-error"
            className="rounded-[10px] border border-[#222B35] bg-[#13181E] p-7 text-center"
          >
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-[10px] border border-[#222B35] bg-[#0B0E11] text-[#38bdf8]">
              <Film className="h-4.5 w-4.5" />
            </div>
            <h3 className="mt-3.5 text-[14px] font-semibold text-[#F3F5F7]">{tUi('explore:reelsResearchFeed.liveDiscoveryIsTemporarilyAtCapacity')}{' '}</h3>
            <p className="mt-1.5 mx-auto max-w-md text-[12.5px] leading-relaxed text-[#8D99A6]">
              {(() => {
                const rawMsg = String(liveFetchError?.message || feedError || '').trim();
                const looksInternal =
                  /scrapecreators|doppler|supabase|api[_ ]?key|r2|secret|exhausted|http\s*4\d\d|http\s*5\d\d/i.test(
                    rawMsg
                  );
                return !rawMsg || looksInternal
                  ? 'Fresh video discovery is taking a brief pause. Try again in a moment, or explore your Saved Library and Script Studio.'
                  : rawMsg;
              })()}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {isRadarLockedForFree && activeTab === 'all' && !isSearchActive ? (
                <button
                  type="button"
                  data-testid="videoradar-error-unlock-starter-btn"
                  onClick={openStarterRadarUpgrade}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] rounded-[6px] bg-[#38bdf8] px-4 py-2 text-[12px] font-semibold text-[#0B0E11] hover:bg-sky-400 cursor-pointer"
                >
                  <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{tUi('explore:reelsResearchFeed.upgradeToStarter')}</span>
                  <span className="rounded px-1 py-0.5 font-mono text-[10px] border border-black/20 bg-black/10 tabular-nums">{tUi('explore:reelsResearchFeed.starter')}{' '}</span>
                </button>
              ) : (
                <button
                  type="button"
                  data-testid={activeTab !== 'vault' ? 'videoradar-try-fresh-pull-btn' : undefined}
                  onClick={() => void fetchFeed(activeTab !== 'vault' ? { force: true } : undefined)}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] rounded-[6px] bg-[#38bdf8] px-4 py-2 text-[12px] font-semibold text-[#0B0E11] hover:opacity-90 cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />{tUi('explore:reelsResearchFeed.tryAgain')}{' '}</button>
              )}
            </div>
          </div>
        ) : filteredReels.length === 0 && isSearchActive && matchedCreators.length === 0 ? (
          <div
            data-testid="videoradar-zero-match-empty-state"
            className="rounded-xl border border-[#191a1f] bg-[#111215] p-8 sm:p-10 text-center"
          >
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-[#191a1f] bg-[#08090a] text-[#8a8f98]">
              <Search className="h-5 w-5" />
            </div>
            <h3 className="mt-4 text-[15px] font-semibold text-[#f7f8f8]">
              {tUi('explore:reelsResearchFeed.zeroMatchTitle', {
                query: activeSearchQuery ?? universalQuery.trim(),
              })}
            </h3>
            <p className="mt-1.5 mx-auto max-w-md text-[13px] text-[#8a8f98]">
              {tUi('explore:reelsResearchFeed.zeroMatchDesc')}
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                data-testid="videoradar-zero-match-reset-btn"
                onClick={handleExitSearchMode}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] px-4 py-2 text-[12px] font-semibold text-[#08090a] transition-colors cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{tUi('explore:reelsResearchFeed.resetSearch')}</span>
              </button>
              <button
                type="button"
                data-testid="videoradar-zero-match-explore-popular-btn"
                onClick={() => {
                  handleExitSearchMode();
                  setSortBy('views');
                }}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] rounded-lg bg-[#191a1f] hover:bg-[#23252d] border border-white/15 px-4 py-2 text-[12px] font-medium text-[#f7f8f8] transition-colors cursor-pointer"
              >
                <Compass className="h-3.5 w-3.5" />
                <span>{tUi('explore:reelsResearchFeed.explorePopular')}</span>
              </button>
            </div>
          </div>
        ) : filteredReels.length === 0 ? (
          <div
            data-testid="videoradar-filter-empty-state"
            className="rounded-xl border border-dashed border-[#191a1f] bg-[#111215] p-8 sm:p-10 text-center"
          >
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-[#191a1f] bg-[#08090a] text-[#8a8f98]">
              {isBatchingMore || isAutoScoutingInitial || coldStartSeeding ? (
                <Loader2 className="h-5 w-5 animate-spin text-[#f7f8f8]" />
              ) : (
                <Film className="h-5 w-5" />
              )}
            </div>
            <h3 className="mt-4 text-[15px] font-semibold text-[#f7f8f8]">
              {isBatchingMore || isAutoScoutingInitial || coldStartSeeding
                ? tUi('explore:auto.scoutingFreshNicheVideos')
                : isSearchActive && matchedCreators.length > 0
                  ? tUi('explore:auto.creatorMatchedAbove', { v1: matchedCreators.length, v2: matchedCreators.length === 1 ? 'profile' : 'profiles' })
                  : isSearchActive
                    ? tUi('explore:auto.noMatchingReelsFoundFor', { v1: activeSearchQuery ?? '' })
                    : universalQuery.trim()
                      ? tUi('explore:auto.noLoadedReelsMatch', { v1: universalQuery.trim() })
                      : activeTab === 'vault'
                        ? tUi('explore:auto.yourVaultIsEmpty')
                        : activeTab === 'tracked'
                          ? tUi('explore:auto.noTrackedChannelsYet')
                          : emptyReason === 'filters_too_strict' || hasActiveFilters
                            ? tUi('explore:auto.noReelsMatchThoseFilters')
                            : emptyReason === 'upstream_error'
                              ? tUi('explore:auto.liveDiscoveryTemporarilyUnavailable')
                              : emptyReason === 'scout_exhausted'
                                ? tUi('explore:auto.noUnseenReelsAvailableRight')
                                : filterEmptyReason
                                  ? tUi('explore:auto.scoutingMoreMatchingReels')
                                  : tUi('explore:auto.startBuildingYourReelsResearch')}
            </h3>
            <p className="mt-1.5 mx-auto max-w-md text-[13px] text-[#8a8f98]">
              {isBatchingMore || isAutoScoutingInitial || coldStartSeeding
                ? tUi('explore:auto.automaticallyPullingVerifiedCreatorsAnd')
                : isSearchActive && matchedCreators.length > 0
                  ? tUi('explore:auto.clickPreviewReelsOnAny')
                  : isSearchActive
                    ? tUi('explore:auto.tryPullingFreshResultsFrom')
                    : universalQuery.trim()
                      ? tUi('explore:auto.pressEnterOrClickSearch')
                      : activeTab === 'vault'
                        ? tUi('explore:auto.saveStandoutReelsFromVideoradar')
                        : activeTab === 'tracked'
                          ? tUi('explore:auto.trackAnyPublicInstagramCreator')
                          : filterEmptyReason
                            ? filterEmptyReason
                            : emptyReason === 'filters_too_strict' || hasActiveFilters
                              ? tUi('explore:auto.yourCurrentMinimumViewsFormat')
                              : emptyReason === 'upstream_error'
                                ? tUi('explore:auto.liveSearchHitATemporary')
                                : tUi('explore:auto.clickLoadFreshVideosSwitch')}
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              {universalQuery.trim() && !isSearchActive && (
                <button
                  type="button"
                  onClick={() => submitUniversalSearch(universalQuery, universalScope, { live: true })}
                  disabled={isLoadingInitial}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] px-4 py-2 text-[12px] font-semibold text-[#08090a] disabled:opacity-50 cursor-pointer"
                >
                  <Search className="h-3.5 w-3.5" />{tUi('explore:reelsResearchFeed.search2')}{universalQuery.trim()}{"”"}{' '}</button>
              )}
              {isSearchActive && activeSearchQuery && searchOriginRef.current === 'universal' && (
                <button
                  type="button"
                  data-testid="videoradar-empty-pull-more-btn"
                  onClick={() =>
                    void executeUniversalSearch(activeSearchQuery, universalScope, {
                      live: true,
                      allowAutoLive: true,
                      livePage: 1,
                      laneState: laneStateRef.current,
                      excludeShortcodes: [],
                    })
                  }
                  disabled={isLoadingInitial}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] px-4 py-2 text-[12px] font-semibold text-[#08090a] disabled:opacity-50 cursor-pointer"
                >
                  <Search className="h-3.5 w-3.5" />{tUi('explore:reelsResearchFeed.pullMore2')}{' '}</button>
              )}
              {(isSearchActive || universalQuery.trim()) && (
                <button
                  type="button"
                  data-testid="videoradar-empty-clear-search-btn"
                  onClick={handleExitSearchMode}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] rounded-lg bg-[#191a1f] border border-white/15 hover:border-white/30 px-4 py-2 text-[12px] font-medium text-[#f7f8f8] cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />{tUi('explore:reelsResearchFeed.clearSearch')}{' '}</button>
              )}
              {selectedFormat !== 'all' && (
                <button
                  type="button"
                  onClick={() => handleFormatChange('all')}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] rounded-[6px] bg-[#0B0E11] border border-[#222B35] hover:border-[#38bdf8] px-4 py-2 text-[12px] font-medium text-[#F3F5F7] cursor-pointer"
                >{tUi('explore:reelsResearchFeed.allFormats')}{' '}</button>
              )}
              {minViews !== '' && (
                <button
                  type="button"
                  onClick={() => handleMinViewsChange('')}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] rounded-[6px] bg-[#0B0E11] border border-[#222B35] hover:border-[#38bdf8] px-4 py-2 text-[12px] font-medium text-[#F3F5F7] cursor-pointer"
                >{tUi('explore:reelsResearchFeed.showAllViews')}{' '}</button>
              )}
              {(hasActiveFilters || emptyReason === 'filters_too_strict') && (
                <button
                  type="button"
                  data-testid="videoradar-empty-reset-filters-btn"
                  onClick={handleResetFilters}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] rounded-[6px] bg-[#0B0E11] border border-[#222B35] hover:border-[#38bdf8] px-4 py-2 text-[12px] font-medium text-[#F3F5F7] cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />{tUi('explore:reelsResearchFeed.resetFilters')}{' '}</button>
              )}
              {!isSearchActive && activeTab === 'all' && (
                isRadarLockedForFree ? (
                  <button
                    type="button"
                    data-testid="videoradar-empty-unlock-starter-btn"
                    onClick={openStarterRadarUpgrade}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] rounded-[6px] bg-[#38bdf8] px-4 py-2 text-[12px] font-semibold text-[#0B0E11] hover:bg-sky-400 cursor-pointer"
                  >
                    <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{tUi('explore:reelsResearchFeed.loadFreshVideos')}</span>
                    <span className="rounded px-1 py-0.5 font-mono text-[10px] border border-black/20 bg-black/10 tabular-nums">{tUi('explore:reelsResearchFeed.starter')}{' '}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid="videoradar-empty-batch-new-btn"
                    disabled={isBatchingMore}
                    onClick={() => void handleBatchNewVideos()}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] rounded-[6px] bg-[#38bdf8] px-4 py-2 text-[12px] font-semibold text-[#0B0E11] hover:opacity-90 disabled:opacity-60 cursor-pointer"
                  >
                    {isBatchingMore ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Compass className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {isBatchingMore
                        ? 'Scouting...'
                        : emptyReason === 'upstream_error'
                          ? tUi('explore:auto.tryAgain')
                          : tUi('explore:reelsResearchFeed.loadFreshVideos')}
                    </span>
                    {!isBatchingMore && (
                      <span className="rounded px-1 py-0.5 font-mono text-[10px] border border-black/20 bg-black/10 text-[#0B0E11]/85 tabular-nums">
                        {tUi('explore:reelsResearchFeed.creditsBadge', { count: 3 })}
                      </span>
                    )}
                  </button>
                )
              )}
              {!isSearchActive && activeTab === 'all' && radarScope === 'my_niche' && (
                <button
                  type="button"
                  data-testid="videoradar-empty-adjacent-btn"
                  onClick={() => handleRadarScopeChange('adjacent_craft')}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] rounded-[6px] bg-[#123138] border border-[#1D4D57] hover:border-[#38bdf8] px-4 py-2 text-[12px] font-medium text-[#F3F5F7] cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[#8b5cf6]" />{tUi('explore:reelsResearchFeed.tryCreativeInspo')}{' '}</button>
              )}
              {activeTab === 'tracked' && (
                <button
                  type="button"
                  data-testid="tracked-empty-add-channel-btn"
                  onClick={() => setShowTrackChannelModal(true)}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] rounded-[6px] bg-[#38bdf8] px-4 py-2 text-[12px] font-semibold text-[#0B0E11] hover:opacity-90 cursor-pointer"
                >
                  <UserPlus className="h-3.5 w-3.5" />{tUi('explore:reelsResearchFeed.trackChannel')}{' '}</button>
              )}
              {activeTab !== 'tracked' && (
                <button
                  type="button"
                  onClick={() => setShowAddUrlModal(true)}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] rounded-[6px] bg-[#0B0E11] border border-[#222B35] hover:border-[#1D4D57] px-4 py-2 text-[12px] font-medium text-[#F3F5F7] cursor-pointer"
                >
                  <Link2 className="h-3.5 w-3.5" />{tUi('explore:reelsResearchFeed.addUrl')}{' '}</button>
              )}
            </div>
          </div>
        ) : (
          <>
            <div ref={gridContainerRef} className="w-full [overflow-anchor:none]">
              <div
                aria-hidden="true"
                data-testid="videoradar-virtual-top-spacer"
                className="w-full pointer-events-none [overflow-anchor:none]"
                style={{ height: `${slidingWindow.topSpacerPx}px` }}
              />
              <section
                aria-label={tUi('explore:reelsResearchFeed.outlierReelsGrid')}
                data-testid="videoradar-reels-grid"
                className={`${getVideoRadarGridClass(isAiDrawerOpen)} [overflow-anchor:none]`}
                style={{ gridTemplateColumns: `repeat(${gridColumnCount}, minmax(0, 1fr))` }}
              >
                {visibleReels.map((reel, localIdx) => {
                  const handleLower = normalizeInstagramHandle(reel.creator_handle);
                  const creator = handleLower ? creatorsByHandle.get(handleLower) : undefined;
                  const isTracked =
                    isCreatorTracked(reel.creator_handle, trackedHandlesSet) ||
                    Boolean(creator?.is_tracked);
                  const hasEnterDelay = Object.prototype.hasOwnProperty.call(
                    batchEnterDelays,
                    reel.shortcode
                  );

                  return (
                    <VideoRadarCard
                      key={reel.shortcode}
                      reel={reel}
                      cardIndex={slidingWindow.startIndex + localIdx}
                      animateEntrance={hasEnterDelay}
                      enterDelayMs={hasEnterDelay ? batchEnterDelays[reel.shortcode] : 0}
                      isTracked={isTracked}
                      isAddedToBoard={Boolean(addedToBoardCodes[reel.shortcode])}
                      isNew={Boolean(newShortcodes[reel.shortcode])}
                      isPlayingInline={playingReelId === reel.shortcode}
                      isMuted={isMuted}
                      enableMobileCardSnap={enableMobileCardSnap}
                      adaptButtonLabel={tUi('explore:reelPlayerModal.adaptScript')}
                      thumbRetryVersion={thumbRetryVersion}
                      registerCardRef={registerCardRef}
                      onOpenDetails={openReelModal}
                      onStartInlinePlay={handleStartInlinePlay}
                      onStopInlinePlay={handleStopInlinePlay}
                      onToggleMute={handleToggleMute}
                      onSkipReel={handleSkipReel}
                      onQuickVaultToggle={handleQuickVaultToggle}
                      onQuickAddToBoard={handleQuickAddToBoard}
                      onAdaptInStudio={handleAdaptCardInStudio}
                      onQuickToggleTrackCreator={handleQuickToggleTrackCreator}
                      onThumbFailed={handleThumbFailed}
                      isTrainedInBrain={Boolean(trainedShortcodes[reel.shortcode])}
                      isTrainingBrain={Boolean(trainingShortcodes[reel.shortcode])}
                      onTrainBrain={handleCardTrainBrain}
                      isMoreLikeThis={Boolean(
                        likedVideoIdsMap[toCanonicalVideoIdKey(reel.shortcode)]
                      )}
                      isUpdatingTaste={Boolean(
                        updatingTasteMap[toCanonicalVideoIdKey(reel.shortcode)]
                      )}
                      hideMoreLikeThis={activeTab === 'vault'}
                      isVaultView={activeTab === 'vault'}
                      isRetryingVaultAnalysis={Boolean(retryingVaultShortcodes[reel.shortcode])}
                      onRetryVaultAnalysis={
                        activeTab === 'vault' ? handleRetryVaultAnalysis : undefined
                      }
                      onToggleMoreLikeThis={
                        activeTab === 'vault' ? undefined : handleCardToggleMoreLikeThis
                      }
                      onShowToast={showToast}
                      highlightAdaptCue={Boolean(
                        showFirstWinActivationBanner &&
                          activeTab === 'all' &&
                          !isSearchActive &&
                          slidingWindow.startIndex + localIdx === 0
                      )}
                    />
                  );
                })}
              </section>
              <div
                aria-hidden="true"
                data-testid="videoradar-virtual-bottom-spacer"
                className="w-full pointer-events-none [overflow-anchor:none]"
                style={{ height: `${slidingWindow.bottomSpacerPx}px` }}
              />
            </div>

            {/* Endless Waterfall / Windowed + Two-Stage Infinite-Scroll Sentinel & Footer */}
            <footer
              ref={loadMoreSentinelRef}
              data-testid="videoradar-infinite-scroll-sentinel"
              className={`min-h-12 pt-4 pb-[calc(132px+env(safe-area-inset-bottom))] md:pb-8 flex flex-col items-center justify-center gap-3 text-center [overflow-anchor:none]${
                enableMobileCardSnap ? ' max-md:snap-end md:snap-none' : ''
              }`}
            >
              {isRadarLockedForFree && activeTab === 'all' && !isSearchActive ? (
                <div
                  data-testid="videoradar-free-starter-endcap"
                  className="relative overflow-hidden w-full max-w-2xl rounded-2xl border border-white/[0.1] bg-[#111215] px-5 py-6 sm:px-7 sm:py-7 text-center"
                >
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-[radial-gradient(ellipse_at_top,rgba(124,58,237,0.16)_0%,transparent_72%)]"
                  />
                  <div className="relative mx-auto mb-3 inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.12] bg-[#191a1f] text-[#f7f8f8]">
                    <Lock className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <h3 className="relative text-[16px] font-semibold tracking-[-0.02em] text-[#f7f8f8]">{tUi('explore:reelsResearchFeed.youVeReachedThe12Video')}{' '}</h3>
                  <p className="relative mt-2 mx-auto max-w-lg text-[13px] leading-relaxed text-[#8a8f98]">{tUi('explore:reelsResearchFeed.upgradeToStarter2')}{STARTER_MONTHLY_PRICE_LABEL}{tUi('explore:reelsResearchFeed.moForUnlimitedScrollFreshPulls')}{' '}</p>
                  <div className="relative mt-5 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5">
                    <button
                      type="button"
                      data-testid="videoradar-endcap-unlock-starter-btn"
                      onClick={openStarterRadarUpgrade}
                      className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-lg bg-[#ffffff] hover:bg-[#e7e9ee] text-[#08090a] text-[13px] font-semibold transition-colors cursor-pointer"
                    >
                      <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{tUi('explore:reelsResearchFeed.upgradeToStarter2')}{STARTER_MONTHLY_PRICE_LABEL}{tUi('explore:reelsResearchFeed.mo')}</span>
                    </button>
                    {onStartBlankInStudio && (
                      <button
                        type="button"
                        data-testid="videoradar-endcap-create-blueprints-btn"
                        onClick={onStartBlankInStudio}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-5 rounded-lg border border-white/[0.12] bg-[#191a1f] hover:border-white/[0.24] text-[#f7f8f8] text-[13px] font-medium transition-colors cursor-pointer"
                      >
                        <span>{tUi('explore:reelsResearchFeed.createFrom4Blueprints')}</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : isLoadingMore ? (
                <div
                  data-testid="videoradar-bottom-prefetch-indicator"
                  className="inline-flex items-center gap-2 px-3 py-1.5 text-[11px] font-medium text-[#8a8f98]"
                >
                  <Loader2 className="h-3 w-3 animate-spin text-[#7c3aed]" />
                  <span>
                    {activeMode === 'search' || loadingMoreStage === 'live'
                      ? tUi('explore:auto.loadingNextBatch')
                      : tUi('explore:auto.loadingMore')}
                  </span>
                </div>
              ) : autoScrollGuard.isScoutingMore ? (
                <div
                  data-testid="videoradar-scouting-more-indicator"
                  className="inline-flex items-center gap-2 px-3 py-1.5 text-[11px] font-medium text-[#8a8f98]"
                >
                  <Loader2 className="h-3 w-3 animate-spin text-[#8b5cf6]" />
                  <span>{tUi('explore:reelsResearchFeed.pullingFreshMatchesInTheBackground')}</span>
                </div>
              ) : liveFetchError && !hasMoreWindowed && !hasMoreLocal ? (
                <div
                  data-testid="videoradar-live-fetch-error"
                  className={`inline-flex flex-wrap items-center justify-center gap-3 rounded-[8px] border px-4 py-2.5 text-left ${
                    liveFetchError.kind === 'exhausted'
                      ? 'border-[#ef4444]/40 bg-[#ef4444]/10 text-[#fecaca]'
                      : liveFetchError.kind === 'rate_limited'
                        ? 'border-white/[0.14] bg-[#191a1f] text-[#d0d6e0]'
                        : 'border-white/[0.1] bg-[#111215] text-[#d0d6e0]'
                  }`}
                >
                  <span className="font-body text-[12px] leading-snug max-w-xl">
                    {liveFetchError.message}
                  </span>
                  {activeTab !== 'vault' && activeMode === 'search' && (
                    <button
                      type="button"
                      data-testid="videoradar-try-fresh-pull-btn"
                      onClick={handleFreshPullRetry}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[34px] rounded-[6px] border border-white/[0.14] bg-[#191a1f] hover:border-white/[0.26] px-3.5 py-1.5 font-body text-[11px] font-medium text-[#f7f8f8] transition-colors cursor-pointer shrink-0"
                    >
                      {isRadarLockedForFree && <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />}
                      <span>{tUi('explore:reelsResearchFeed.tryFreshPull')}</span>
                      <span className="rounded px-1 py-0.5 font-mono text-[10px] border border-current/25 opacity-85 tabular-nums">
                        {isRadarLockedForFree ? tUi('explore:reelsResearchFeed.starter') : tUi('explore:reelsResearchFeed.creditsBadge', { count: 3 })}
                      </span>
                    </button>
                  )}
                </div>
              ) : hasMoreWindowed ||
                (activeMode === 'search' ? hasMoreSearch : hasMoreLocal || canFetchMoreLive) ? (
                <div className="flex flex-col items-center justify-center gap-2.5 w-full max-w-2xl px-2">
                  <span className="font-mono text-[11px] text-[#8D99A6] tabular-nums">
                    {activeMode === 'search'
                      ? searchEmptyNeedsClick
                        ? tUi('explore:auto.showingNoNewMatchesIn', {
                            v1: filteredReels.length,
                            v2: filteredReels.length === 1
                              ? tUi('explore:reelsResearchFeed.videoSingular')
                              : tUi('explore:reelsResearchFeed.videoPlural'),
                          })
                        : tUi('explore:auto.showingLiveInstagramWaterfallActive', {
                            v1: filteredReels.length,
                            v2: filteredReels.length === 1
                              ? tUi('explore:reelsResearchFeed.videoSingular')
                              : tUi('explore:reelsResearchFeed.videoPlural'),
                          })
                      : hasMoreLocal
                        ? tUi('explore:auto.showingOf', {
                            v1: filteredReels.length,
                            v2: totalMatching || reels.length,
                            v3: totalMatching === 1 || (totalMatching === 0 && reels.length === 1)
                              ? tUi('explore:reelsResearchFeed.videoSingular')
                              : tUi('explore:reelsResearchFeed.videoPlural'),
                          })
                        : tUi('explore:auto.showingScrollOrTapBelow', {
                            v1: filteredReels.length,
                            v2: filteredReels.length === 1
                              ? tUi('explore:reelsResearchFeed.videoSingular')
                              : tUi('explore:reelsResearchFeed.videoPlural'),
                          })}
                  </span>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      data-testid="videoradar-load-more-btn"
                      onClick={() => {
                        shortPageAutoFillCountRef.current = 0;
                        void loadMore({ manual: activeMode === 'search' });
                      }}
                      className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] rounded-[8px] border px-4 py-2 font-body text-[12px] font-semibold transition-colors cursor-pointer ${
                        activeMode === 'search' && searchEmptyNeedsClick
                          ? 'border-[#38bdf8] bg-[#123138] text-[#38bdf8] hover:bg-[#ffffff] hover:text-[#0B0E11]'
                          : 'border-[#222B35] bg-[#13181E] hover:border-[#38bdf8] text-[#F3F5F7] hover:text-[#38bdf8]'
                      }`}
                    >
                      <span>
                        {activeMode === 'search'
                          ? tUi('explore:auto.pullNextBatchFromInstagram')
                          : tUi('explore:auto.loadMore0Cr')}
                      </span>
                    </button>
                    {activeTab !== 'vault' && activeMode === 'feed' && (
                      <>
                        {isRadarLockedForFree ? (
                          <button
                            type="button"
                            data-testid="videoradar-footer-unlock-starter-btn"
                            onClick={openStarterRadarUpgrade}
                            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] rounded-[8px] border border-[#38bdf8]/55 bg-[#191a1f] hover:bg-[#38bdf8]/15 px-4 py-2 font-body text-[12px] font-semibold text-[#7dd3fc] transition-colors cursor-pointer"
                          >
                            <Lock className="h-3.5 w-3.5 text-[#38bdf8] shrink-0" aria-hidden="true" />
                            <span>{tUi('explore:reelsResearchFeed.pullFreshVideos')}</span>
                            <span className="rounded px-1 py-0.5 font-mono text-[10px] border border-[#38bdf8]/40 text-[#7dd3fc]/90 tabular-nums">{tUi('explore:reelsResearchFeed.starter')}{' '}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            data-testid="videoradar-footer-pull-fresh-btn"
                            onClick={() => void handleBatchNewVideos()}
                            disabled={isBatchingMore}
                            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] rounded-[8px] bg-[#38bdf8] hover:opacity-90 disabled:opacity-60 px-4 py-2 font-body text-[12px] font-semibold text-[#0B0E11] transition-colors cursor-pointer"
                          >
                            {isBatchingMore && <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />}
                            <span>
                              {hasActiveFilters
                                ? tUi('explore:auto.pullFreshForThisFilter')
                                : tUi('explore:reelsResearchFeed.pullFreshVideos')}
                            </span>
                            {!isBatchingMore && (
                              <span className="rounded px-1 py-0.5 font-mono text-[10px] border border-black/20 bg-black/10 text-[#0B0E11]/85 tabular-nums">
                                {tUi('explore:reelsResearchFeed.creditsBadge', { count: 3 })}
                              </span>
                            )}
                          </button>
                        )}
                        {hasActiveFilters && (
                          <button
                            type="button"
                            data-testid="videoradar-footer-clear-filters-btn"
                            onClick={handleResetFilters}
                            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] rounded-[8px] border border-[#222B35] bg-[#0B0E11] hover:border-[#1D4D57] px-4 py-2 font-body text-[12px] font-medium text-[#CBD5E1] hover:text-[#F3F5F7] transition-colors cursor-pointer"
                          >
                            <span>{tUi('explore:reelsResearchFeed.clearFilters')}</span>
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              ) : (
                <div
                  data-testid="videoradar-caught-up-footer"
                  className="flex flex-col items-center justify-center gap-2.5 w-full max-w-2xl px-2"
                >
                  <span className="font-mono text-[11px] text-[#8a8f98] tabular-nums text-center">
                    {backgroundScoutingActive && !isRadarLockedForFree
                      ? tUi('explore:reelsResearchFeed.showingVideosPullingFresh', { count: filteredReels.length })
                      : hasActiveFilters
                        ? tUi('explore:reelsResearchFeed.showingVideosEndOfFilter', { count: filteredReels.length })
                        : tUi('explore:reelsResearchFeed.showingVideosEndOfSession', { count: filteredReels.length })}
                  </span>
                  {activeTab !== 'vault' && activeMode === 'feed' && (
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      {selectedFormat !== 'all' && (
                        <button
                          type="button"
                          data-testid="videoradar-footer-show-all-formats-btn"
                          onClick={handleShowAllFormats}
                          className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] rounded-[8px] bg-[#ffffff] hover:bg-[#e5e7eb] px-4 py-2 font-body text-[12px] font-semibold text-[#08090a] transition-colors cursor-pointer"
                        >
                          <span>{tUi('explore:reelsResearchFeed.showAllFormats')}</span>
                        </button>
                      )}
                      {isRadarLockedForFree ? (
                        <button
                          type="button"
                          data-testid="videoradar-footer-unlock-starter-btn"
                          onClick={openStarterRadarUpgrade}
                          className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] rounded-[8px] border border-[#38bdf8]/55 bg-[#191a1f] hover:bg-[#38bdf8]/15 px-4 py-2 font-body text-[12px] font-semibold text-[#7dd3fc] transition-colors cursor-pointer"
                        >
                          <Lock className="h-3.5 w-3.5 text-[#38bdf8] shrink-0" aria-hidden="true" />
                          <span>{tUi('explore:reelsResearchFeed.pullFreshVideos')}</span>
                          <span className="rounded px-1 py-0.5 font-mono text-[10px] border border-[#38bdf8]/40 text-[#7dd3fc]/90 tabular-nums">{tUi('explore:reelsResearchFeed.starter')}{' '}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          data-testid="videoradar-footer-pull-fresh-btn"
                          onClick={() => void handleBatchNewVideos()}
                          disabled={isBatchingMore}
                          className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] rounded-[8px] border border-white/[0.14] bg-[#191a1f] hover:border-white/[0.24] disabled:opacity-60 px-4 py-2 font-body text-[12px] font-semibold text-[#f7f8f8] transition-colors cursor-pointer"
                        >
                          {isBatchingMore && <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />}
                          <span>
                            {hasActiveFilters
                              ? tUi('explore:auto.pullFreshForThisFilter')
                              : tUi('explore:reelsResearchFeed.pullFreshVideos')}
                          </span>
                          {!isBatchingMore && (
                            <span className="rounded px-1 py-0.5 font-mono text-[10px] border border-white/[0.14] bg-white/[0.06] text-[#d0d6e0] tabular-nums">
                              {tUi('explore:reelsResearchFeed.creditsBadge', { count: 3 })}
                            </span>
                          )}
                        </button>
                      )}
                      {hasActiveFilters && (
                        <button
                          type="button"
                          data-testid="videoradar-footer-clear-filters-btn"
                          onClick={handleResetFilters}
                          className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] rounded-[8px] border border-white/[0.09] bg-[#111215] hover:border-white/[0.18] px-4 py-2 font-body text-[12px] font-medium text-[#d0d6e0] hover:text-[#f7f8f8] transition-colors cursor-pointer"
                        >
                          <span>{tUi('explore:reelsResearchFeed.clearFilters')}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </footer>
          </>
        )}
      </main>

      {/* Native HTML5 Video Player + Analyzer Modal — lazy-mounted only when a Reel is opened */}
      {activeReel && (
        <Suspense fallback={null}>
          <ReelNativePlayerModal
            reel={activeReel}
            creator={creatorsByHandle.get(activeReel.creator_handle.toLowerCase()) || null}
            isCreatorTracked={isCreatorTracked(activeReel.creator_handle, trackedHandlesSet)}
            onToggleTrackCreator={(handle) => void handleQuickToggleTrackCreator(handle)}
            onClose={() => setActiveReel(null)}
            onReelUpdated={handleReelUpdated}
            onDissectIntoScript={onDissectReelIntoScript}
            onSendToVideoAnalyzer={onSendReelToVideoAnalyzer}
            onSendToBoardAgent={onSendReelToBoardAgent}
            onAddReelToBoard={onAddReelToBoard}
            onNavigatePrev={
              activeReelIndex > 0 ? () => openReelModal(reels[activeReelIndex - 1]) : undefined
            }
            onNavigateNext={
              activeReelIndex >= 0 && activeReelIndex < reels.length - 1
                ? () => openReelModal(reels[activeReelIndex + 1])
                : undefined
            }
            userId={userId}
            isTrainedInBrain={Boolean(trainedShortcodes[activeReel.shortcode])}
            isTrainingBrain={Boolean(trainingShortcodes[activeReel.shortcode])}
            onTrainBrain={(targetReel) => handleTrainBrainFromReel(targetReel)}
            isMoreLikeThis={Boolean(
              likedVideoIdsMap[toCanonicalVideoIdKey(activeReel.shortcode)]
            )}
            isUpdatingMoreLikeThis={Boolean(
              updatingTasteMap[toCanonicalVideoIdKey(activeReel.shortcode)]
            )}
            onToggleMoreLikeThis={(targetReel) => void handleToggleMoreLikeThis(targetReel)}
            onShowToast={showToast}
          />
        </Suspense>
      )}

      {/* New Topic / Scout Niche Modal */}
      {showScoutNicheModal && (
        <OverlayPortal>
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0E11]/80 backdrop-blur-sm p-4"
            onClick={() => !isScoutingNiche && setShowScoutNicheModal(false)}
          >
            <div
              className="w-full max-w-md rounded-[12px] border border-[#222B35] bg-[#13181E] p-5"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h3 className="font-title text-[15px] font-semibold text-[#F3F5F7]">{tUi('explore:reelsResearchFeed.addNicheTopicScout')}{' '}</h3>
                <button
                  type="button"
                  onClick={() => !isScoutingNiche && setShowScoutNicheModal(false)}
                  className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-[32px] md:min-w-[32px] rounded-[6px] p-1 text-[#8D99A6] hover:bg-[#0B0E11] hover:text-[#F3F5F7] cursor-pointer"
                  aria-label={tUi('explore:reelsResearchFeed.closeScoutTopicModal')}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-1.5 text-[12px] text-[#8D99A6]">{tUi('explore:reelsResearchFeed.discoverBreakoutHighViewReelsFor')}{' '}</p>

              {(() => {
                const inputKey = normalizeNicheKey(nicheScoutInput);
                const matchesProfileCooldown =
                  Boolean(inputKey) &&
                  Boolean(radarStatus?.nicheKey) &&
                  inputKey === radarStatus?.nicheKey &&
                  (radarStatus?.cooldownRemainingMs || 0) > 0;
                const cooldownText = formatCooldownLabel(radarStatus?.cooldownRemainingMs || 0);
                return (
                  <form className="mt-4 space-y-3" onSubmit={handleScoutNiche}>
                    <input
                      type="text"
                      value={nicheScoutInput}
                      onChange={(e) => setNicheScoutInput(e.target.value)}
                      placeholder={tUi('explore:reelsResearchFeed.eGFilmmakingAiFoundersCoffee')}
                      autoFocus
                      className="w-full min-h-[44px] md:min-h-[38px] rounded-[6px] border border-[#222B35] bg-[#0B0E11] px-3 py-2 text-base md:text-[13px] text-[#F3F5F7] placeholder:text-[#8D99A6] focus:border-[#38bdf8] focus:outline-none"
                    />

                    {matchesProfileCooldown && (
                      <div className="flex items-center gap-2 rounded-[6px] border border-[#222B35] bg-[#0B0E11] px-3 py-2 text-[12px] text-[#F3F5F7]">
                        <Clock className="h-3.5 w-3.5 shrink-0 text-[#38bdf8]" />
                        <span>{tUi('explore:reelsResearchFeed.cooldownActiveForThisNiche')}{cooldownText}{' '}{tUi('explore:reelsResearchFeed.leftExistingLibraryVideosAreReady')}{' '}</span>
                      </div>
                    )}

                    {nicheModalError && (
                      <p className="text-[12px] text-[#E04F4F]">{nicheModalError}</p>
                    )}

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setShowScoutNicheModal(false)}
                        disabled={isScoutingNiche}
                        className="inline-flex items-center justify-center min-h-[44px] md:min-h-[36px] rounded-[6px] border border-[#222B35] bg-[#0B0E11] px-3.5 py-2 text-[12px] font-medium text-[#8D99A6] hover:text-[#F3F5F7] cursor-pointer"
                      >{tUi('explore:reelsResearchFeed.cancel')}{' '}</button>
                      <button
                        type="submit"
                        disabled={isScoutingNiche || matchesProfileCooldown}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[36px] rounded-[6px] bg-[#38bdf8] px-4 py-2 text-[12px] font-semibold text-[#0B0E11] hover:opacity-90 disabled:opacity-50 cursor-pointer"
                      >
                        {isScoutingNiche ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            <span>{tUi('explore:reelsResearchFeed.scouting')}</span>
                          </>
                        ) : matchesProfileCooldown ? (
                          <>
                            <Clock className="h-3.5 w-3.5" />
                            <span>{tUi('explore:reelsResearchFeed.cooldown')}{cooldownText})</span>
                          </>
                        ) : (
                          <>
                            <Compass className="h-3.5 w-3.5" />
                            <span>{tUi('explore:reelsResearchFeed.scoutTopic')}</span>
                          </>
                        )}
                      </button>
                    </div>
                  </form>
                );
              })()}
            </div>
          </div>
        </OverlayPortal>
      )}

      {/* Track Channel Modal */}
      {showTrackChannelModal && (
        <OverlayPortal>
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0E11]/80 backdrop-blur-sm p-4"
            onClick={() => !isSyncingChannel && setShowTrackChannelModal(false)}
          >
            <div
              className="w-full max-w-md rounded-[12px] border border-[#222B35] bg-[#13181E] p-5"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h3 className="font-title text-[15px] font-semibold text-[#F3F5F7]">{tUi('explore:reelsResearchFeed.trackInstagramChannel')}{' '}</h3>
                <button
                  type="button"
                  onClick={() => !isSyncingChannel && setShowTrackChannelModal(false)}
                  className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-[32px] md:min-w-[32px] rounded-[6px] p-1 text-[#8D99A6] hover:bg-[#0B0E11] hover:text-[#F3F5F7] cursor-pointer"
                  aria-label={tUi('explore:reelsResearchFeed.closeTrackChannelModal')}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-1.5 text-[12px] text-[#8D99A6]">{tUi('explore:reelsResearchFeed.enterAnyPublicInstagramCreatorHandle')}{' '}</p>

              <form
                className="mt-4 space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleTrackChannel(channelHandleInput, false);
                }}
              >
                <input
                  type="text"
                  value={channelHandleInput}
                  onChange={(e) => setChannelHandleInput(e.target.value)}
                  placeholder={tUi('explore:auto.handleOrInstagramLink')}
                  autoFocus
                  className="w-full min-h-[44px] md:min-h-[38px] rounded-[6px] border border-[#222B35] bg-[#0B0E11] px-3 py-2 text-base md:text-[13px] text-[#F3F5F7] placeholder:text-[#8D99A6] focus:border-[#38bdf8] focus:outline-none"
                />

                {channelModalError && (
                  <p className="text-[12px] text-[#E04F4F]">{channelModalError}</p>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowTrackChannelModal(false)}
                    disabled={isSyncingChannel}
                    className="inline-flex items-center justify-center min-h-[44px] md:min-h-[36px] rounded-[6px] border border-[#222B35] bg-[#0B0E11] px-3.5 py-2 text-[12px] font-medium text-[#8D99A6] hover:text-[#F3F5F7] cursor-pointer"
                  >{tUi('explore:reelsResearchFeed.cancel')}{' '}</button>
                  <button
                    type="submit"
                    disabled={isSyncingChannel}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[36px] rounded-[6px] bg-[#38bdf8] px-4 py-2 text-[12px] font-semibold text-[#0B0E11] hover:opacity-90 disabled:opacity-60 cursor-pointer"
                  >
                    {isSyncingChannel ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>{tUi('explore:reelsResearchFeed.syncingReels')}</span>
                      </>
                    ) : (
                      <>
                        <UserPlus className="h-3.5 w-3.5" />
                        <span>{tUi('explore:reelsResearchFeed.trackSync')}</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </OverlayPortal>
      )}

      {/* Add Video URL Modal */}
      {showAddUrlModal && (
        <OverlayPortal>
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#08090a]/82 backdrop-blur-sm p-4"
            onClick={() => !isIngestingUrl && setShowAddUrlModal(false)}
          >
            <div
              className="w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#111215] p-5"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h3 className="font-title text-[15px] font-semibold tracking-[-0.02em] text-[#f7f8f8]">{tUi('explore:reelsResearchFeed.addInstagramReelUrl')}{' '}</h3>
                <button
                  type="button"
                  onClick={() => !isIngestingUrl && setShowAddUrlModal(false)}
                  className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-[32px] md:min-w-[32px] rounded-[6px] p-1 text-[#8a8f98] hover:bg-[#191a1f] hover:text-[#f7f8f8] cursor-pointer"
                  aria-label={tUi('explore:reelsResearchFeed.closeAddVideoUrlModal')}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-1.5 text-[12px] text-[#8a8f98]">{tUi('explore:reelsResearchFeed.pasteAnyInstagramReelLinkIncluding')}{' '}<code className="text-[#f7f8f8]">/share/</code>{' '}{tUi('explore:reelsResearchFeed.linksBothHdMp4AndCover')}{' '}</p>

              <form className="mt-4 space-y-3" onSubmit={handleIngestUrl}>
                <input
                  type="url"
                  value={reelUrlInput}
                  onChange={(e) => setReelUrlInput(e.target.value)}
                  placeholder={tUi('explore:reelsResearchFeed.pasteInstagramReelLink')}
                  autoFocus
                  className="w-full min-h-[44px] md:min-h-[38px] rounded-[8px] border border-white/[0.1] bg-[#191a1f] px-3 py-2 text-base md:text-[13px] text-[#f7f8f8] placeholder:text-[#8a8f98] focus:border-[#7c3aed] focus:outline-none"
                />

                {urlModalError && (
                  <p className="text-[12px] text-[#ef4444]">{urlModalError}</p>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowAddUrlModal(false)}
                    disabled={isIngestingUrl}
                    className="inline-flex items-center justify-center min-h-[44px] md:min-h-[36px] rounded-[8px] border border-white/[0.1] bg-[#191a1f] px-3.5 py-2 text-[12px] font-medium text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer"
                  >{tUi('explore:reelsResearchFeed.cancel')}{' '}</button>
                  <button
                    type="submit"
                    disabled={isIngestingUrl}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[36px] rounded-[8px] bg-[#ffffff] px-4 py-2 text-[12px] font-semibold text-[#08090a] hover:bg-[#e7e9ee] disabled:opacity-60 cursor-pointer"
                  >
                    {isIngestingUrl ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>{tUi('explore:reelsResearchFeed.mirroringHdVideo')}</span>
                      </>
                    ) : (
                      <>
                        <Link2 className="h-3.5 w-3.5" />
                        <span>{tUi('explore:reelsResearchFeed.savePlay')}</span>
                        <span className="rounded px-1 py-0.5 font-mono text-[10px] font-semibold bg-black/10 text-[#08090a]/80 tabular-nums">
                          2 cr
                        </span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </OverlayPortal>
      )}

      {/* Floating Bottom Filters Sheet Trigger Pill (fades in smoothly past Card #1; opens slide-up Filters sheet over current card) */}
      {(() => {
        const floatingFiltersVisible = shouldShowBackToTopPill({
          scrollTop: showBackToTop ? VIDEO_RADAR_BACK_TO_TOP_THRESHOLD_PX + 1 : 0,
          isLoadingInitial,
          visibleCount: filteredReels.length,
          isDetailsOpen: Boolean(activeReel),
          isFiltersOpen: showFiltersPanel,
        });
        return (
          <button
            type="button"
            data-testid="videoradar-floating-filters-pill"
            data-visible={floatingFiltersVisible ? 'true' : 'false'}
            aria-label={
              floatingFilterCount > 0
                ? tUi('explore:auto.openRadarFiltersActive', { v1: floatingFilterCount })
                : tUi('explore:auto.openRadarFilters')
            }
            aria-expanded={showFiltersPanel}
            aria-haspopup="dialog"
            aria-hidden={!floatingFiltersVisible}
            tabIndex={floatingFiltersVisible ? 0 : -1}
            onClick={() => setShowFiltersPanel(true)}
            className={`fixed z-30 bottom-[calc(var(--bottom-nav-height,64px)+env(safe-area-inset-bottom,0px)+8px)] left-1/2 -translate-x-1/2 md:left-auto md:translate-x-0 md:bottom-6 ${
              isAiDrawerOpen ? 'md:right-[460px]' : 'md:right-6'
            } inline-flex items-center gap-1.5 min-h-[44px] md:h-8 md:min-h-0 px-4 md:px-3.5 rounded-full bg-[#111215]/95 backdrop-blur-md border ${
              floatingFilterCount > 0
                ? 'border-white/[0.24] text-[#f7f8f8]'
                : 'border-white/[0.14] hover:border-white/[0.26] text-[#f7f8f8]'
            } text-[11px] font-semibold shadow-[0_8px_24px_rgba(0,0,0,0.65)] transition-all duration-150 cursor-pointer ${
              floatingFiltersVisible
                ? 'opacity-100 translate-y-0 pointer-events-auto'
                : 'opacity-0 translate-y-2 pointer-events-none'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#d0d6e0] shrink-0" />
            <span>{tUi('explore:reelsResearchFeed.filters')}</span>
            {floatingFilterCount > 0 && (
              <span
                data-testid="videoradar-floating-filters-badge"
                className="inline-flex items-center gap-1 font-mono text-[10px] font-bold text-[#22c55e] tabular-nums leading-none"
              >
                <span aria-hidden="true">·</span>
                <span>{floatingFilterCount}</span>
              </span>
            )}
          </button>
        );
      })()}
    </div>
  );
};
