import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlignLeft,
  ArrowRight,
  CalendarPlus,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  Clock,
  Edit3,
  ExternalLink,
  Eye,
  Film,
  Heart,
  Instagram,
  Loader2,
  MessageCircle,
  MessageSquare,
  MoreHorizontal,
  Play,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { ChannelPulseBlueprintCard } from './ChannelPulseBlueprintCard';
import { LAYER_CLASS } from '../utils/layerScale';
import { getProxiedImageUrl } from '../utils/mediaProxy';
import { aiFetch } from '../utils/aiClientUtils';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { formatTakenAtLabel } from '../utils/instagramEnrichmentPipeline';
import { PUBLIC_IG_PLAYS_NOTE } from '../utils/channelPulseViewMath';
import {
  filterPulsePostsByTimeline,
  formatPulseWindowDateRange,
  matchImportedViewEntriesToPosts,
  normalizePulseTimelineWindow,
  parseImportedViewsPayload,
  parseVerifiedViewsInput,
  type ImportedViewEntry,
  type InstagramBoardSuggestion,
  type InstagramDailyPulseState,
  type InstagramPulsePost,
  type InstagramPulseReminder,
  type PulseTimelineWindow,
} from '../utils/instagramPulseUtils';
import {
  buildConsolidatedNextMoves,
  buildPulseReelGlobalItem,
  computePulseSignals,
  dedupePulseReels,
  getPulsePostDisplayTitle,
  isStalePulseTimeoutWarning,
  sortAndFilterPulseReels,
  type PulseReelSortOption,
} from '../utils/pulseAnalytics';
import type { GlobalReelItem } from '../types/reelsFeed';
import type { ScriptBlueprint } from '../types/script';
import { useLanguage, useRequireNamespace, translateFromActiveLanguage } from '../i18n/LanguageContext';
import { getIntlLocale } from '../i18n/formatters.ts';
import { getActiveUiLanguage } from '../i18n/activeUiLanguageStore.ts';

export interface DesktopChannelPulseHubProps {
  pulseState: InstagramDailyPulseState;
  isSyncing: boolean;
  error: string | null;
  connectedIgHandle?: string | null;
  isAiDrawerOpen?: boolean;
  vaultScripts: ScriptBlueprint[];
  onChangeInstagramUrl: (nextUrl: string) => void;
  onToggleAutoSyncDaily: (enabled: boolean) => void;
  onChangeTimelineWindow?: (timelineWindow: PulseTimelineWindow) => void;
  onSyncNow: (overrideUrl?: string, options?: { forceRefresh?: boolean }) => Promise<void>;
  onScheduleReminder: (reminder: InstagramPulseReminder) => void;
  onScheduleAllReminders: (reminders: InstagramPulseReminder[]) => void;
  onDropSuggestionToBoard: (suggestion: InstagramBoardSuggestion) => void;
  onDropAllSuggestionsToBoard: (suggestions: InstagramBoardSuggestion[]) => void;
  onOpenBoardTab: () => void;
  onOpenProfileSettings?: () => void;
  onUpdatePostVerifiedViews?: (shortcode: string, exactViews: number | null) => void;
  onApplyBulkVerifiedViews?: (viewsMap: Record<string, number>) => void;
  onPlayReel: (reel: GlobalReelItem) => void;
  onReplicateReel: (reel: GlobalReelItem) => void;
}

function fmtNum(val: number): string {
  if (!Number.isFinite(val)) return '0';
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(1)}K`;
  return String(Math.round(val));
}

function fmtDelta(val: number): string | null {
  if (!Number.isFinite(val) || val === 0) return null;
  return `${val > 0 ? '+' : ''}${fmtNum(val)}`;
}

function extractCleanHandle(raw?: string | null): string {
  if (!raw) return '';
  return raw
    .trim()
    .replace(/^https?:\/\/(?:www\.)?instagram\.com\//i, '')
    .replace(/^@+/, '')
    .split(/[/?#]/)[0]
    .trim();
}

function formatLastSyncedLabel(syncedAt?: string | null, dateKey?: string | null): string {
  if (syncedAt) {
    const ms = Date.parse(syncedAt);
    if (Number.isFinite(ms)) {
      const diffMins = Math.max(0, Math.round((Date.now() - ms) / 60000));
      if (diffMins < 1) return 'Synced just now';
      if (diffMins < 60) return `Synced ${diffMins}m ago`;
      const diffHrs = Math.round(diffMins / 60);
      if (diffHrs < 24) {
        return translateFromActiveLanguage(
          'workspace:desktopPulseHub.syncedHoursAgo',
          { hours: diffHrs },
          `Synced ${diffHrs}h ago`
        );
      }
      return translateFromActiveLanguage('workspace:desktopPulseHub.syncedOnDate', { date: new Date(ms).toLocaleDateString(getIntlLocale(getActiveUiLanguage()), { month: 'short', day: 'numeric' }) });
    }
  }
  return dateKey
    ? translateFromActiveLanguage('workspace:desktopPulseHub.syncedOnDate', { date: dateKey }, `Synced ${dateKey}`)
    : translateFromActiveLanguage('workspace:desktopPulseHub.notSyncedYet', undefined, 'Not synced yet');
}

const DESKTOP_RANGE_OPTIONS: Array<{ id: PulseTimelineWindow; label: string }> = [
  { id: '7d', label: '7D' },
  { id: '30d', label: '30D' },
  { id: 'last10', label: 'Last 10' },
  { id: 'last25', label: 'Last 25' },
  { id: 'all', label: 'All' },
];

const SORT_OPTIONS: Array<{ id: PulseReelSortOption; label: string }> = [
  { id: 'latest', label: 'Latest' },
  { id: 'views', label: 'Most Views' },
  { id: 'outlier', label: 'Highest Outlier' },
  { id: 'likes', label: 'Most Likes' },
];

export const DesktopChannelPulseHub: React.FC<DesktopChannelPulseHubProps> = ({
  pulseState,
  isSyncing,
  error,
  connectedIgHandle,
  isAiDrawerOpen = false,
  vaultScripts,
  onChangeInstagramUrl,
  onToggleAutoSyncDaily,
  onChangeTimelineWindow,
  onSyncNow,
  onScheduleReminder,
  onScheduleAllReminders,
  onDropSuggestionToBoard,
  onDropAllSuggestionsToBoard,
  onOpenBoardTab,
  onOpenProfileSettings,
  onUpdatePostVerifiedViews,
  onApplyBulkVerifiedViews,
  onPlayReel,
  onReplicateReel,
}) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();
  const snapshot = pulseState.latestSnapshot;
  const analysis = pulseState.latestAnalysis;

  const initialHandle = extractCleanHandle(
    snapshot?.username || pulseState.instagramUrlOrHandle || connectedIgHandle || ''
  );

  const [isEditingHandle, setIsEditingHandle] = useState(false);
  const [handleDraft, setHandleDraft] = useState(
    pulseState.instagramUrlOrHandle || connectedIgHandle || snapshot?.username || ''
  );
  const [handleValidationError, setHandleValidationError] = useState<string | null>(null);
  const [dismissedErrorText, setDismissedErrorText] = useState<string | null>(null);

  const [localTimelineWindow, setLocalTimelineWindow] = useState<PulseTimelineWindow>(() =>
    normalizePulseTimelineWindow(pulseState.timelineWindow)
  );
  const [overflowMenuOpen, setOverflowMenuOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importPasteText, setImportPasteText] = useState('');
  const [isScanningViews, setIsScanningViews] = useState(false);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const [copiedHelper, setCopiedHelper] = useState(false);

  const [aiBreakdownOpen, setAiBreakdownOpen] = useState(false);
  const [sortBy, setSortBy] = useState<PulseReelSortOption>('latest');
  const [winnersOnly, setWinnersOnly] = useState(false);
  const [showAllMoves, setShowAllMoves] = useState(false);

  const [editingViewsShortcode, setEditingViewsShortcode] = useState<string | null>(null);
  const [viewsDraftInput, setViewsDraftInput] = useState('');
  const [brokenThumbSet, setBrokenThumbSet] = useState<Record<string, boolean>>({});

  const overflowMenuRef = useRef<HTMLDivElement | null>(null);
  const screenshotInputRef = useRef<HTMLInputElement | null>(null);
  const handleInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!error) {
      setDismissedErrorText(null);
    }
  }, [error]);

  useEffect(() => {
    const incoming = pulseState.instagramUrlOrHandle || connectedIgHandle || snapshot?.username || '';
    if (incoming && !isEditingHandle) {
      setHandleDraft(incoming);
    }
  }, [pulseState.instagramUrlOrHandle, connectedIgHandle, snapshot?.username, isEditingHandle]);

  useEffect(() => {
    if (pulseState.timelineWindow) {
      setLocalTimelineWindow(normalizePulseTimelineWindow(pulseState.timelineWindow));
    }
  }, [pulseState.timelineWindow]);

  useEffect(() => {
    if (!overflowMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (overflowMenuRef.current && !overflowMenuRef.current.contains(e.target as Node)) {
        setOverflowMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOverflowMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [overflowMenuOpen]);

  const activeTimelineWindow = normalizePulseTimelineWindow(
    onChangeTimelineWindow ? pulseState.timelineWindow : localTimelineWindow
  );

  const handleSelectWindow = (next: PulseTimelineWindow) => {
    setLocalTimelineWindow(next);
    onChangeTimelineWindow?.(next);
  };

  const cleanHandle = extractCleanHandle(
    snapshot?.username || pulseState.instagramUrlOrHandle || connectedIgHandle || ''
  );

  // Deduplicate BEFORE window filtering, KPI math, Winner Spotlight, Signals, or Grid rendering
  const dedupedAllPosts = useMemo(
    () => dedupePulseReels(snapshot?.recentPosts || []),
    [snapshot?.recentPosts]
  );

  const windowedDedupedPosts = useMemo(
    () => filterPulsePostsByTimeline(dedupedAllPosts, activeTimelineWindow),
    [dedupedAllPosts, activeTimelineWindow]
  );

  const analytics = useMemo(
    () => computePulseSignals(windowedDedupedPosts, snapshot?.followersCount || 0),
    [windowedDedupedPosts, snapshot?.followersCount]
  );

  const displayedGridPosts = useMemo(
    () =>
      sortAndFilterPulseReels(
        analytics.reels,
        analytics.outlierRatioByShortcode,
        sortBy,
        winnersOnly
      ),
    [analytics.reels, analytics.outlierRatioByShortcode, sortBy, winnersOnly]
  );

  const winnerCount = useMemo(
    () =>
      analytics.reels.filter((p) => {
        const ratio = analytics.outlierRatioByShortcode[p.shortcode];
        return typeof ratio === 'number' && ratio >= 1.5;
      }).length,
    [analytics.reels, analytics.outlierRatioByShortcode]
  );

  const windowDateRange = useMemo(
    () => formatPulseWindowDateRange(analytics.reels),
    [analytics.reels]
  );

  const activeRangeLabel =
    DESKTOP_RANGE_OPTIONS.find((o) => o.id === activeTimelineWindow)?.label ||
    (activeTimelineWindow === 'last5' ? 'Last 5' : '30D');

  const linkedScriptIds = useMemo(
    () => new Set((vaultScripts || []).map((s) => s.id)),
    [vaultScripts]
  );

  const scheduledSet = useMemo(
    () => new Set(pulseState.scheduledReminderIds || []),
    [pulseState.scheduledReminderIds]
  );
  const droppedSet = useMemo(
    () => new Set(pulseState.droppedSuggestionIds || []),
    [pulseState.droppedSuggestionIds]
  );

  const allNextMoves = useMemo(
    () => buildConsolidatedNextMoves(analysis, scheduledSet, droppedSet),
    [analysis, scheduledSet, droppedSet]
  );
  const visibleNextMoves = showAllMoves ? allNextMoves : allNextMoves.slice(0, 3);
  const unscheduledReminders = useMemo(
    () => (analysis?.reminders || []).filter((r) => !scheduledSet.has(r.id)),
    [analysis?.reminders, scheduledSet]
  );
  const undroppedSuggestions = useMemo(
    () => (analysis?.boardSuggestions || []).filter((s) => !droppedSet.has(s.id)),
    [analysis?.boardSuggestions, droppedSet]
  );

  const igReelsGridUrl =
    cleanHandle && /^[A-Za-z0-9._]{2,35}$/.test(cleanHandle)
      ? `https://www.instagram.com/${encodeURIComponent(cleanHandle)}/reels/`
      : '';

  const submitHandleAndSync = (rawInput: string, options?: { forceRefresh?: boolean }) => {
    const trimmed = rawInput.trim();
    const cleaned = extractCleanHandle(trimmed);
    if (!cleaned) {
      setHandleValidationError('Enter an Instagram @handle or profile URL before syncing.');
      handleInputRef.current?.focus();
      return;
    }
    setHandleValidationError(null);
    setIsEditingHandle(false);
    onChangeInstagramUrl(trimmed);
    void onSyncNow(trimmed, options);
  };

  const handleSyncPrimaryClick = () => {
    const target = (isEditingHandle ? handleDraft : cleanHandle || handleDraft).trim();
    if (!target) {
      setIsEditingHandle(true);
      setHandleValidationError('Enter an Instagram @handle or profile URL before syncing.');
      setTimeout(() => handleInputRef.current?.focus(), 0);
      return;
    }
    submitHandleAndSync(target);
  };

  const openViewsEditor = (post: InstagramPulsePost) => {
    if (!onUpdatePostVerifiedViews) return;
    setEditingViewsShortcode(post.shortcode);
    setViewsDraftInput(
      typeof post.viewCount === 'number' && post.viewCount > 0 ? String(post.viewCount) : ''
    );
  };

  const commitViewsEdit = (shortcode: string) => {
    if (!onUpdatePostVerifiedViews) {
      setEditingViewsShortcode(null);
      return;
    }
    const trimmed = viewsDraftInput.trim();
    if (!trimmed) {
      onUpdatePostVerifiedViews(shortcode, null);
      setEditingViewsShortcode(null);
      return;
    }
    const parsed = parseVerifiedViewsInput(trimmed);
    if (parsed !== null) {
      onUpdatePostVerifiedViews(shortcode, parsed);
    }
    setEditingViewsShortcode(null);
  };

  const applyImportedEntries = (entries: ImportedViewEntry[]) => {
    const nextMap = matchImportedViewEntriesToPosts(entries, dedupedAllPosts);
    const matchedCount = Object.keys(nextMap).length;
    if (matchedCount === 0) {
      setImportFeedback(
        'Found view numbers, but could not match them to synced Reels. Click any view counter below to enter exact views directly.'
      );
      return;
    }
    if (onApplyBulkVerifiedViews) {
      onApplyBulkVerifiedViews(nextMap);
    } else if (onUpdatePostVerifiedViews) {
      for (const [sc, views] of Object.entries(nextMap)) {
        onUpdatePostVerifiedViews(sc, views);
      }
    }
    setImportFeedback(`Applied verified views to ${matchedCount} Reel${matchedCount === 1 ? '' : 's'}.`);
    setImportPasteText('');
  };

  const handleImportTextOrJson = async () => {
    const raw = importPasteText.trim();
    if (!raw) return;
    if (!snapshot || dedupedAllPosts.length === 0) {
      setImportFeedback('Sync your Instagram channel first so we can match these Reels.');
      return;
    }
    setImportFeedback(null);
    const localMap = parseImportedViewsPayload(raw, dedupedAllPosts);
    const localEntries: ImportedViewEntry[] = Object.entries(localMap).map(([shortcode, viewCount]) => ({
      shortcode,
      viewCount,
    }));
    if (localEntries.length > 0) {
      applyImportedEntries(localEntries);
      return;
    }
    setIsScanningViews(true);
    try {
      const resp = await aiFetch('/api/instagram/import-views-scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawText: raw,
          knownPosts: dedupedAllPosts.map((p) => ({
            shortcode: p.shortcode,
            title: p.title,
            caption: p.caption,
            likeCount: p.likeCount,
          })),
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        entries?: ImportedViewEntry[];
        error?: string;
      };
      if (!resp.ok) throw new Error(data.error || 'Could not parse views.');
      if (!data.entries || data.entries.length === 0) {
        setImportFeedback('No Reel view numbers detected. Paste lines like "Reel URL -> 14.2K views" or upload a screenshot.');
      } else {
        applyImportedEntries(data.entries);
      }
    } catch (err) {
      setImportFeedback(err instanceof Error ? err.message : 'Unable to scan pasted text.');
    } finally {
      setIsScanningViews(false);
    }
  };

  const handleScanScreenshotFile = async (file: File) => {
    if (!file) return;
    setImportFeedback(null);
    setIsScanningViews(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '');
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const base64 = dataUrl.split(',')[1] || '';
      const resp = await aiFetch('/api/instagram/import-views-scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: base64,
          mimeType: file.type || 'image/png',
          knownPosts: dedupedAllPosts.map((p) => ({
            shortcode: p.shortcode,
            title: p.title,
            caption: p.caption,
            likeCount: p.likeCount,
          })),
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        entries?: ImportedViewEntry[];
        error?: string;
      };
      if (!resp.ok) throw new Error(data.error || 'Could not read screenshot.');
      if (!data.entries || data.entries.length === 0) {
        setImportFeedback('No Reel views detected in that screenshot. Try uploading your /reels/ grid tab.');
      } else {
        applyImportedEntries(data.entries);
      }
    } catch (err) {
      setImportFeedback(err instanceof Error ? err.message : 'Unable to scan screenshot.');
    } finally {
      setIsScanningViews(false);
    }
  };

  const handleCopyBrowserSyncSnippet = () => {
    const snippet = `(() => { const seen = new Set(); const out = []; for (const a of document.querySelectorAll('a[href*="/reel/"],a[href*="/reels/"]')) { const m = (a.href || '').match(/\\/reels?\\/([A-Za-z0-9_-]{5,32})/); if (!m || seen.has(m[1])) continue; seen.add(m[1]); const raw = (a.innerText || a.parentElement?.innerText || '').trim().replace(/\\s+/g, ' '); const cnt = raw.match(/\\b([0-9][0-9.,]*\\s*[kKmM]?)\\b/); if (cnt) out.push(m[1] + ' ' + cnt[1]); } const payload = out.join('\\n'); if (!payload) { alert('No Reel views found on this page. Open instagram.com/YOURHANDLE/reels/ first.'); return; } if (navigator.clipboard?.writeText) { navigator.clipboard.writeText(payload).then(() => alert('Copied ' + out.length + ' Reel view rows! Paste them back into My Channel Pulse.')).catch(() => prompt('Copy these ' + out.length + ' Reel view rows:', payload)); } else if (typeof copy === 'function') { copy(payload); alert('Copied ' + out.length + ' Reel view rows! Paste them back into My Channel Pulse.'); } else { prompt('Copy these ' + out.length + ' Reel view rows:', payload); } })();`;
    navigator.clipboard
      ?.writeText(snippet)
      .then(() => {
        setCopiedHelper(true);
        setTimeout(() => setCopiedHelper(false), 2600);
      })
      .catch(() => {});
  };

  // =========================================================================
  // UNCONNECTED EMPTY STATE (No snapshot yet & no handle synced)
  // =========================================================================
  if (!snapshot) {
    return (
      <div
        data-testid="desktop-channel-pulse-hub"
        data-tour="ig-pulse-panel"
        className="max-w-6xl mx-auto px-4 sm:px-6 py-10"
      >
        <div className="max-w-xl mx-auto rounded-2xl border border-white/[0.09] bg-[#111215] p-8 space-y-6">
          <div className="flex flex-col items-center text-center space-y-2.5">
            <div className="w-11 h-11 rounded-xl bg-[#191a1f] border border-white/[0.12] flex items-center justify-center text-[#f7f8f8]">
              <Instagram className="w-5 h-5" />
            </div>
            <h1 className="font-display text-xl font-semibold tracking-[-0.02em] text-[#f7f8f8]">{t('workspace:desktopPulseHub.connectYourInstagramChannel')}</h1>
            <p className="text-[13px] text-[#8a8f98] max-w-md leading-relaxed">{t('workspace:desktopPulseHub.syncYourPublicReelsTo')}</p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitHandleAndSync(handleDraft);
            }}
            className="space-y-3"
          >
            <div>
              <label htmlFor="desktop-pulse-setup-handle" className="sr-only">{t('workspace:desktopPulseHub.instagramHandleOrProfileUrl')}</label>
              <input
                ref={handleInputRef}
                id="desktop-pulse-setup-handle"
                data-testid="desktop-pulse-setup-input"
                type="text"
                value={handleDraft}
                aria-invalid={Boolean(handleValidationError)}
                onChange={(e) => {
                  setHandleDraft(e.target.value);
                  if (handleValidationError && e.target.value.trim()) {
                    setHandleValidationError(null);
                  }
                }}
                placeholder={t('workspace:desktopPulseHub.eGYourhandleOrHttps')}
                className={`w-full h-11 px-4 rounded-xl bg-[#191a1f] border text-base sm:text-sm text-[#f7f8f8] placeholder:text-[#8a8f98] focus:outline-none transition-colors ${
                  handleValidationError
                    ? 'border-[#ef4444]/70 focus:border-[#ef4444]'
                    : 'border-white/[0.1] focus:border-[#7c3aed]'
                }`}
              />
              {handleValidationError && (
                <p role="alert" className="mt-2 text-xs text-rose-300 font-medium">
                  {handleValidationError}
                </p>
              )}
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200 flex items-center justify-between gap-2.5 flex-wrap"
              >
                <span className="min-w-0 flex-1">{error}</span>
                <button
                  type="button"
                  disabled={isSyncing}
                  data-testid="desktop-pulse-setup-retry-btn"
                  onClick={() => submitHandleAndSync(handleDraft || initialHandle, { forceRefresh: true })}
                  className="min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-0 px-3 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-xs font-semibold text-rose-100 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0 transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{t('workspace:desktopPulseHub.retry')}</span>
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={isSyncing}
              data-testid="desktop-pulse-connect-sync-btn"
              className="w-full h-11 px-5 rounded-xl bg-[#ffffff] hover:bg-[#e7e9ee] text-[#08090a] text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-55 transition-colors"
            >
              {isSyncing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{t('workspace:desktopPulseHub.syncingChannel')}</span>
                </>
              ) : (
                <>
                  <RefreshCw className="w-4 h-4" />
                  <span>{initialHandle ? t('workspace:auto.connectSync', { v1: initialHandle }) : t('workspace:auto.connectSyncChannel')}</span>
                </>
              )}
            </button>
          </form>

          {onOpenProfileSettings && (
            <div className="pt-3 border-t border-white/[0.09] flex items-center justify-between gap-3 text-xs">
              <span className="text-[#8a8f98]">{t('workspace:desktopPulseHub.wantScriptsAmpHooksTuned')}</span>
              <button
                type="button"
                data-testid="desktop-pulse-empty-dna-btn"
                onClick={onOpenProfileSettings}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/[0.1] bg-[#191a1f] hover:border-white/[0.22] text-[#d0d6e0] hover:text-[#f7f8f8] font-medium cursor-pointer shrink-0 transition-colors"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#7c3aed]" />
                <span>{t('workspace:desktopPulseHub.calibrateCreatorDna')}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // =========================================================================
  // CONNECTED DESKTOP CREATOR ANALYTICS HUB
  // =========================================================================
  const winnerReel = analytics.winnerReel;
  const winnerRatio = analytics.winnerOutlierRatio;
  const winnerThumbSrc = winnerReel
    ? getProxiedImageUrl(winnerReel.thumbnailUrl || winnerReel.thumbnail_url)
    : undefined;
  const winnerHasLinkedScript = Boolean(
    winnerReel?.linkedScriptId &&
      (linkedScriptIds.size === 0 || linkedScriptIds.has(winnerReel.linkedScriptId))
  );

  return (
    <div
      data-testid="desktop-channel-pulse-hub"
      data-tour="ig-pulse-panel"
      className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6 bg-[#08090a] text-[#f7f8f8]"
    >
      {/* 1. SINGLE UNIFIED DARK-ROOM CONTROL HEADER */}
      <header className="rounded-2xl border border-white/[0.09] bg-[#111215] px-4 py-3 flex flex-wrap xl:flex-nowrap items-center justify-between gap-3">
        {/* Left: Connected @handle (inline editable) + Last synced */}
        <div className="flex items-center gap-3 min-w-0">
          {isEditingHandle ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitHandleAndSync(handleDraft);
              }}
              className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full sm:w-auto"
            >
              <input
                ref={handleInputRef}
                type="text"
                autoFocus
                aria-label={t('workspace:desktopPulseHub.editInstagramHandleOrUrl')}
                value={handleDraft}
                onChange={(e) => {
                  setHandleDraft(e.target.value);
                  if (handleValidationError && e.target.value.trim()) setHandleValidationError(null);
                }}
                placeholder={t('workspace:desktopPulseHub.eGYourhandle')}
                className={`min-h-[44px] sm:min-h-[36px] h-11 sm:h-9 w-full sm:w-56 px-3 rounded-lg bg-[#191a1f] border text-base sm:text-xs text-[#f7f8f8] placeholder:text-[#8a8f98] focus:outline-none ${
                  handleValidationError
                    ? 'border-[#ef4444]/70'
                    : 'border-white/[0.12] focus:border-[#7c3aed]'
                }`}
              />
              <button
                type="submit"
                disabled={isSyncing}
                className="min-h-[44px] sm:min-h-[36px] h-11 sm:h-9 px-3 rounded-lg bg-[#ffffff] hover:bg-[#e7e9ee] text-[#08090a] text-xs font-semibold cursor-pointer whitespace-nowrap"
              >{t('workspace:desktopPulseHub.saveAmpSync')}</button>
              <button
                type="button"
                aria-label={t('workspace:desktopPulseHub.cancelHandleEdit')}
                onClick={() => {
                  setIsEditingHandle(false);
                  setHandleValidationError(null);
                  setHandleDraft(
                    pulseState.instagramUrlOrHandle || connectedIgHandle || snapshot.username || ''
                  );
                }}
                className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] h-11 w-11 sm:h-9 sm:w-9 rounded-lg border border-white/[0.09] text-[#8a8f98] hover:text-[#f7f8f8] inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </form>
          ) : (
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                data-testid="desktop-pulse-handle-edit-btn"
                onClick={() => {
                  setHandleDraft(cleanHandle ? `@${cleanHandle}` : '');
                  setIsEditingHandle(true);
                  setTimeout(() => handleInputRef.current?.focus(), 0);
                }}
                title={t('workspace:desktopPulseHub.editConnectedInstagramHandle')}
                className="group inline-flex items-center gap-2 min-h-[44px] sm:min-h-0 h-11 sm:h-9 px-3 rounded-xl bg-[#191a1f] border border-white/[0.09] hover:border-white/[0.2] transition-colors cursor-pointer min-w-0"
              >
                <Instagram className="w-3.5 h-3.5 text-[#d0d6e0] shrink-0" />
                <span className="text-[13px] font-semibold text-[#f7f8f8] truncate">
                  @{cleanHandle || snapshot.username}
                </span>
                <Edit3 className="w-3 h-3 text-[#8a8f98] group-hover:text-[#f7f8f8] shrink-0 transition-colors" />
              </button>
              <div className="hidden xl:flex items-center gap-1.5 text-xs text-[#8a8f98] tabular-nums whitespace-nowrap">
                <span>{formatLastSyncedLabel(snapshot.syncedAt, snapshot.dateKey)}</span>
                {windowDateRange && (
                  <span className="hidden 2xl:inline-flex items-center gap-1.5">
                    <span aria-hidden="true">·</span>
                    <span>{windowDateRange}</span>
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Center/Right: Date-Range Switcher + Auto 1x/day + Primary Sync Now + Overflow Menu */}
        <div className="flex flex-wrap items-center gap-2.5 min-w-0 max-w-full xl:shrink-0">
          <div
            role="group"
            aria-label={t('workspace:desktopPulseHub.dateRange')}
            data-testid="desktop-pulse-range-switcher"
            className="inline-flex items-center gap-0.5 p-1 rounded-xl bg-[#08090a] border border-white/[0.09] max-w-full overflow-x-auto"
          >
            {DESKTOP_RANGE_OPTIONS.map((opt) => {
              const active = activeTimelineWindow === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  data-testid={`desktop-pulse-range-${opt.id}`}
                  onClick={() => handleSelectWindow(opt.id)}
                  className={`min-h-[44px] sm:min-h-0 h-11 sm:h-8 px-2.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#191a1f] border border-white/[0.14] text-[#f7f8f8] font-semibold'
                      : 'border border-transparent text-[#8a8f98] hover:text-[#f7f8f8]'
                  }`}
                >
                  {t(`workspace:desktopPulseHub.range.${opt.id}`)}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={pulseState.autoSyncDaily}
            data-testid="desktop-pulse-auto-sync"
            onClick={() => onToggleAutoSyncDaily(!pulseState.autoSyncDaily)}
            className={`min-h-[44px] sm:min-h-0 h-11 sm:h-9 px-3 rounded-xl border inline-flex items-center gap-2 text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
              pulseState.autoSyncDaily
                ? 'border-[#22c55e]/35 bg-[#22c55e]/[0.08] text-[#f7f8f8]'
                : 'border-white/[0.09] bg-[#191a1f] text-[#8a8f98] hover:text-[#f7f8f8]'
            }`}
          >
            <span
              aria-hidden="true"
              className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                pulseState.autoSyncDaily ? 'bg-[#22c55e]/35' : 'bg-white/[0.10]'
              }`}
            >
              <span
                className={`inline-block h-3 w-3 rounded-full transition-transform ${
                  pulseState.autoSyncDaily
                    ? 'translate-x-3.5 bg-[#22c55e]'
                    : 'translate-x-0.5 bg-[#8a8f98]'
                }`}
              />
            </span>
            <span>{t('workspace:desktopPulseHub.auto1xDay')}</span>
          </button>

          {onOpenProfileSettings && (
            <button
              type="button"
              data-testid="desktop-pulse-header-dna-btn"
              onClick={onOpenProfileSettings}
              className="min-h-[44px] sm:min-h-0 h-11 sm:h-9 px-3 rounded-xl border border-white/[0.09] bg-[#191a1f] hover:border-white/[0.2] text-xs font-medium text-[#d0d6e0] hover:text-[#f7f8f8] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#7c3aed]" />
              <span>{t('workspace:desktopPulseHub.creatorDna')}</span>
            </button>
          )}

          <button
            type="button"
            disabled={isSyncing}
            data-testid="desktop-pulse-sync-now-btn"
            onClick={handleSyncPrimaryClick}
            className="min-h-[44px] sm:min-h-[36px] h-11 sm:h-9 px-4 rounded-xl bg-[#ffffff] hover:bg-[#e7e9ee] text-[#08090a] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-55 whitespace-nowrap shrink-0 transition-colors"
          >
            {isSyncing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>{isSyncing ? t('workspace:auto.syncing') : t('workspace:igPulse.igPulseSyncNow')}</span>
          </button>

          <div ref={overflowMenuRef} className="relative shrink-0">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={overflowMenuOpen}
              aria-label={t('workspace:desktopPulseHub.moreChannelOptions')}
              data-testid="desktop-pulse-overflow-btn"
              onClick={() => setOverflowMenuOpen((v) => !v)}
              className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-9 sm:w-9 rounded-xl border border-white/[0.09] bg-[#191a1f] hover:border-white/[0.2] text-[#8a8f98] hover:text-[#f7f8f8] inline-flex items-center justify-center cursor-pointer transition-colors"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {overflowMenuOpen && (
              <div
                role="menu"
                data-testid="desktop-pulse-overflow-menu"
                className={`absolute right-0 top-[calc(100%+8px)] ${LAYER_CLASS.DROPDOWN_POPOVER} w-60 rounded-xl border border-white/[0.12] bg-[#111215] shadow-[0_16px_40px_rgba(0,0,0,0.65)] p-1.5 space-y-0.5`}
              >
                <button
                  type="button"
                  role="menuitem"
                  data-testid="desktop-pulse-menu-import-insights"
                  onClick={() => {
                    setImportOpen((v) => !v);
                    setOverflowMenuOpen(false);
                  }}
                  className="w-full h-9 px-3 rounded-lg text-left text-xs font-medium text-[#d0d6e0] hover:bg-[#191a1f] hover:text-[#f7f8f8] inline-flex items-center justify-between gap-2 cursor-pointer transition-colors"
                >
                  <span className="inline-flex items-center gap-2">
                    <Camera className="w-3.5 h-3.5 text-[#8a8f98] shrink-0" />
                    <span>{t('workspace:desktopPulseHub.importExactInsightsViews')}</span>
                  </span>
                  {importOpen && <Check className="w-3.5 h-3.5 text-[#22c55e] shrink-0" />}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={isSyncing}
                  data-testid="desktop-pulse-menu-reanalyze"
                  onClick={() => {
                    setOverflowMenuOpen(false);
                    submitHandleAndSync(cleanHandle || handleDraft, { forceRefresh: true });
                  }}
                  className="w-full h-9 px-3 rounded-lg text-left text-xs font-medium text-[#d0d6e0] hover:bg-[#191a1f] hover:text-[#f7f8f8] inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#7c3aed] shrink-0" />
                  <span>{t('workspace:desktopPulseHub.reAnalyzePatterns')}</span>
                </button>
                {snapshot.profileUrl && (
                  <a
                    role="menuitem"
                    href={snapshot.profileUrl}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => setOverflowMenuOpen(false)}
                    className="w-full h-9 px-3 rounded-lg text-left text-xs font-medium text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-[#191a1f] inline-flex items-center gap-2 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    <span>{t('workspace:desktopPulseHub.open')}{cleanHandle || snapshot.username}{' '}{t('workspace:desktopPulseHub.onIg')}</span>
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {handleValidationError && isEditingHandle && (
        <p role="alert" className="text-xs text-rose-300 font-medium -mt-3 px-1">
          {handleValidationError}
        </p>
      )}

      {error && dismissedErrorText !== error && (
        isStalePulseTimeoutWarning(error, dedupedAllPosts.length) ? (
          <div
            role="status"
            data-testid="desktop-pulse-stale-warning-banner"
            className="rounded-xl border border-white/[0.08] bg-[#111419] px-3.5 py-2.5 text-xs text-[#A1A1AA] flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5"
          >
            <span className="min-w-0 flex-1">{t('workspace:desktopPulseHub.backgroundViewRefreshTimedOut')}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={isSyncing}
                data-testid="desktop-pulse-retry-btn"
                onClick={() => submitHandleAndSync(cleanHandle || handleDraft)}
                className="min-h-[44px] min-w-[44px] sm:min-h-[32px] px-3 rounded-lg border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 text-xs font-semibold text-sky-200 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{t('workspace:desktopPulseHub.retry')}</span>
              </button>
              <button
                type="button"
                aria-label={t('workspace:desktopPulseHub.dismissSyncNotice')}
                data-testid="desktop-pulse-dismiss-error-btn"
                onClick={() => setDismissedErrorText(error)}
                className="min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-[32px] rounded-md text-[#71717A] hover:text-[#F8FAFC] hover:bg-white/[0.06] inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <div
            role="alert"
            data-testid="desktop-pulse-error-banner"
            className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5"
          >
            <span className="min-w-0 flex-1">{error}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={isSyncing}
                data-testid="desktop-pulse-retry-btn"
                onClick={() => submitHandleAndSync(cleanHandle || handleDraft)}
                className="min-h-[44px] min-w-[44px] sm:min-h-[32px] px-3 rounded-lg border border-rose-400/50 bg-rose-500/20 hover:bg-rose-500/30 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{t('workspace:desktopPulseHub.retry')}</span>
              </button>
              <button
                type="button"
                aria-label={t('workspace:desktopPulseHub.dismissSyncWarning')}
                data-testid="desktop-pulse-dismiss-error-btn"
                onClick={() => setDismissedErrorText(error)}
                className="min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-[32px] rounded-md text-rose-200/75 hover:text-white hover:bg-white/[0.08] inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )
      )}

      {/* Optional Import Exact Insights Views Drawer */}
      {importOpen && (
        <section
          data-testid="desktop-pulse-import-drawer"
          className="rounded-2xl border border-white/[0.1] bg-[#111215] p-5 space-y-4"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-[#f7f8f8] flex items-center gap-2">
                <Eye className="w-4 h-4 text-[#d0d6e0]" />
                <span>{t('workspace:desktopPulseHub.importExactInsightsViews')}</span>
              </h2>
              <p className="text-xs text-[#8a8f98] leading-relaxed">{t('workspace:desktopPulseHub.uploadAScreenshotOfYour')}</p>
            </div>
            <button
              type="button"
              aria-label={t('workspace:desktopPulseHub.closeImportDrawer')}
              onClick={() => setImportOpen(false)}
              className="p-1.5 rounded-lg text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-[#191a1f] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <input
            ref={screenshotInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleScanScreenshotFile(f);
              e.target.value = '';
            }}
          />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl border border-white/[0.09] bg-[#08090a] p-4 flex flex-col justify-between gap-3">
              <div className="space-y-1">
                <div className="text-xs font-semibold text-[#f7f8f8]">{t('workspace:desktopPulseHub.k1UploadReelsGridScreenshot')}</div>
                <p className="text-xs text-[#8a8f98] leading-relaxed">{t('workspace:desktopPulseHub.readsExactNumbers2185')}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isScanningViews}
                  onClick={() => screenshotInputRef.current?.click()}
                  className="h-9 px-3.5 rounded-lg bg-[#ffffff] hover:bg-[#e7e9ee] text-[#08090a] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isScanningViews ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>{isScanningViews ? t('workspace:auto.scanning') : t('workspace:auto.uploadScreenshot')}</span>
                </button>
                {igReelsGridUrl && (
                  <a
                    href={igReelsGridUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="h-9 px-3 rounded-lg border border-white/[0.1] bg-[#191a1f] hover:border-white/[0.22] text-xs font-medium text-[#d0d6e0] inline-flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#8a8f98]" />
                    <span>{t('workspace:desktopPulseHub.openIgReels')}</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={handleCopyBrowserSyncSnippet}
                  className="h-9 px-3 rounded-lg border border-white/[0.1] bg-[#191a1f] hover:border-white/[0.22] text-xs font-medium text-[#d0d6e0] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ClipboardCopy className="w-3.5 h-3.5 text-[#8a8f98]" />
                  <span>{copiedHelper ? t('workspace:auto.copiedHelper') : t('workspace:auto.copyBrowserSync')}</span>
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-white/[0.09] bg-[#08090a] p-4 space-y-2.5">
              <div className="text-xs font-semibold text-[#f7f8f8]">{t('workspace:desktopPulseHub.k2PasteReelViewsText')}</div>
              <AutoResizeTextarea
                rows={3}
                minHeight={72}
                maxHeight={200}
                value={importPasteText}
                onChange={(e) => setImportPasteText(e.target.value)}
                placeholder={'https://instagram.com/reel/ABC123/ 18.4K views\nDay 1/30 Coffee B-roll: 4,210'}
                className="w-full rounded-lg border border-white/[0.1] bg-[#191a1f] px-3 py-2 text-base sm:text-xs text-[#f7f8f8] placeholder:text-[#8a8f98] focus:outline-none focus:border-[#7c3aed]"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={isScanningViews || !importPasteText.trim()}
                  onClick={() => void handleImportTextOrJson()}
                  className="h-8 px-3.5 rounded-lg bg-[#ffffff] hover:bg-[#e7e9ee] text-[#08090a] text-xs font-semibold cursor-pointer disabled:opacity-45"
                >{t('workspace:desktopPulseHub.applyViews')}</button>
              </div>
            </div>
          </div>

          {importFeedback && (
            <div className="text-xs font-medium text-[#bbf7d0] bg-[#22c55e]/10 border border-[#22c55e]/30 rounded-lg px-3.5 py-2">
              {importFeedback}
            </div>
          )}
        </section>
      )}

      {/* 2. EXECUTIVE HERO STRIP: 4 CRISP KPI TILES + SINGLE OUTLIER WINNER SPOTLIGHT */}
      <section
        aria-label={t('workspace:desktopPulseHub.channelOverviewAndTopOutlier')}
        className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch"
      >
        {/* Left: 4 KPI Cards */}
        <div className="xl:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-3">
          {/* KPI 1: Followers */}
          <div className="rounded-2xl border border-white/[0.09] bg-[#111215] p-4 flex flex-col justify-between gap-3">
            <span className="text-xs font-medium text-[#8a8f98]">{t('workspace:desktopPulseHub.followers')}</span>
            <div>
              <div className="flex items-baseline gap-1.5">
                <span
                  data-testid="desktop-pulse-kpi-followers"
                  className="text-2xl font-semibold tracking-tight text-[#f7f8f8] tabular-nums"
                >
                  {typeof snapshot.followersCount === 'number' && snapshot.followersCount > 0
                    ? fmtNum(snapshot.followersCount)
                    : '—'}
                </span>
                {typeof snapshot.followersCount === 'number' &&
                  snapshot.followersCount > 0 &&
                  fmtDelta(snapshot.followersDelta) && (
                    <span className="text-xs font-mono text-[#22c55e] tabular-nums">
                      {fmtDelta(snapshot.followersDelta)}
                    </span>
                  )}
              </div>
              <div className="text-[11px] text-[#8a8f98] mt-1 tabular-nums">
                {typeof snapshot.followersCount === 'number' && snapshot.followersCount > 0
                  ? t('workspace:auto.totalPosts', { v1: snapshot.postsCount.toLocaleString() })
                  : t('workspace:auto.syncPending')}
              </div>
            </div>
          </div>

          {/* KPI 2: Verified Views */}
          <div className="rounded-2xl border border-white/[0.09] bg-[#111215] p-4 flex flex-col justify-between gap-3">
            <span className="text-xs font-medium text-[#8a8f98]">{t('workspace:desktopPulseHub.verifiedViews')}</span>
            <div>
              <div className="flex items-baseline gap-1.5">
                <span
                  data-testid="desktop-pulse-kpi-views"
                  className="text-2xl font-semibold tracking-tight text-[#f7f8f8] tabular-nums"
                >
                  {analytics.totalViews !== null ? fmtNum(analytics.totalViews) : '—'}
                </span>
              </div>
              <div className="text-[11px] text-[#8a8f98] mt-1 tabular-nums truncate">
                {activeRangeLabel} · {analytics.verifiedReelsCount}{t('workspace:desktopPulseHub.verified')}</div>
            </div>
          </div>

          {/* KPI 3: Median Views */}
          <div className="rounded-2xl border border-white/[0.09] bg-[#111215] p-4 flex flex-col justify-between gap-3">
            <span className="text-xs font-medium text-[#8a8f98]">{t('workspace:desktopPulseHub.medianViews')}</span>
            <div>
              <div className="flex items-baseline gap-1.5">
                <span
                  data-testid="desktop-pulse-kpi-median"
                  className="text-2xl font-semibold tracking-tight text-[#f7f8f8] tabular-nums"
                >
                  {analytics.medianViews !== null ? fmtNum(analytics.medianViews) : '—'}
                </span>
              </div>
              <div className="text-[11px] text-[#8a8f98] mt-1 truncate">
                {analytics.medianViews !== null ? t('workspace:auto.outlierBaseline') : t('workspace:auto.needs3Views')}
              </div>
            </div>
          </div>

          {/* KPI 4: Engagement Rate */}
          <div className="rounded-2xl border border-white/[0.09] bg-[#111215] p-4 flex flex-col justify-between gap-3">
            <span className="text-xs font-medium text-[#8a8f98]">{t('workspace:desktopPulseHub.engagementRate')}</span>
            <div>
              <div className="flex items-baseline gap-1.5">
                <span
                  data-testid="desktop-pulse-kpi-engagement"
                  className="text-2xl font-semibold tracking-tight text-[#f7f8f8] tabular-nums"
                >
                  {analytics.engagementRateDisplay ?? (analytics.engagementAnomalous ? '—' : `${analytics.engagementRate}%`)}
                </span>
              </div>
              <div className="text-[11px] text-[#8a8f98] mt-1 tabular-nums flex flex-wrap items-center gap-x-1 leading-snug">
                <span className="whitespace-nowrap">{fmtNum(analytics.totalLikes)}{' '}{t('workspace:desktopPulseHub.likes')}</span>
                <span aria-hidden="true">·</span>
                <span className="whitespace-nowrap">{fmtNum(analytics.totalComments)}{' '}{t('workspace:desktopPulseHub.comments')}</span>
              </div>
            </div>
          </div>
          <p
            data-testid="desktop-pulse-plays-note"
            className="col-span-2 sm:col-span-4 text-[11px] text-[#8a8f98] px-1"
          >
            {PUBLIC_IG_PLAYS_NOTE}
            {typeof analytics.avgViews === 'number' && analytics.avgViews > 0
              ? t('workspace:auto.avgReel', { v1: fmtNum(analytics.avgViews) })
              : ''}
          </p>
        </div>

        {/* Right: Single Outlier Winner Spotlight Card */}
        <div
          data-testid="desktop-pulse-winner-spotlight"
          className="xl:col-span-5 rounded-2xl border border-[#22c55e]/30 bg-[#111215] p-4 flex items-stretch gap-4"
        >
          {winnerReel ? (
            <>
              <button
                type="button"
                aria-label={t('workspace:auto.playTopPerformer', { v1: getPulsePostDisplayTitle(winnerReel) })}
                onClick={() =>
                  onPlayReel(
                    buildPulseReelGlobalItem(
                      winnerReel,
                      cleanHandle || snapshot.username,
                      winnerRatio
                    )
                  )
                }
                className="group relative w-[86px] shrink-0 aspect-[9/16] rounded-xl overflow-hidden bg-[#08090a] border border-white/[0.09] cursor-pointer"
              >
                {winnerThumbSrc && !brokenThumbSet[`winner-${winnerReel.shortcode}`] ? (
                  <img
                    src={winnerThumbSrc}
                    alt={getPulsePostDisplayTitle(winnerReel)}
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setBrokenThumbSet((prev) => ({
                        ...prev,
                        [`winner-${winnerReel.shortcode}`]: true,
                      }))
                    }
                    className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-[#191a1f] text-[#8a8f98]">
                    <Film className="w-5 h-5" />
                  </div>
                )}
                <div className="absolute inset-0 bg-black/30 group-hover:bg-black/45 transition-colors flex items-center justify-center">
                  <span className="w-9 h-9 rounded-full bg-black/75 backdrop-blur-md border border-white/20 text-white group-hover:border-white/45 inline-flex items-center justify-center transition-colors">
                    <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                  </span>
                </div>
              </button>

              <div className="flex-1 min-w-0 flex flex-col justify-between gap-2.5">
                <div className="space-y-1.5">
                  <div className="flex items-center flex-wrap gap-2 text-xs">
                    <span className="font-mono font-semibold text-[#22c55e] tabular-nums">
                      {winnerRatio !== null ? `${winnerRatio.toFixed(1)}x median` : t('workspace:auto.topPerformer')}
                    </span>
                    <span aria-hidden="true" className="text-[#8a8f98]">
                      ·
                    </span>
                    <span className="text-[#8a8f98]">{t('workspace:desktopPulseHub.outlierSpotlight')}</span>
                    {winnerHasLinkedScript && (
                      <>
                        <span aria-hidden="true" className="text-[#8a8f98]">
                          ·
                        </span>
                        <span className="text-[#d0d6e0] font-medium">{t('workspace:desktopPulseHub.scriptLinked')}</span>
                      </>
                    )}
                  </div>

                  <h2 className="text-[14px] font-semibold text-[#f7f8f8] leading-snug line-clamp-2">
                    {getPulsePostDisplayTitle(winnerReel)}
                  </h2>

                  <div className="flex items-center gap-2 text-xs text-[#8a8f98] tabular-nums">
                    <span>
                      {typeof winnerReel.viewCount === 'number' && winnerReel.viewCount > 0
                        ? `${fmtNum(winnerReel.viewCount)} views`
                        : `${fmtNum(winnerReel.likeCount)} likes`}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{winnerReel.publishedLabel || formatTakenAtLabel(winnerReel.takenAt)}</span>
                    {winnerReel.durationLabel && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{winnerReel.durationLabel}</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    data-testid="desktop-pulse-winner-replicate-btn"
                    onClick={() =>
                      onReplicateReel(
                        buildPulseReelGlobalItem(
                          winnerReel,
                          cleanHandle || snapshot.username,
                          winnerRatio
                        )
                      )
                    }
                    className="h-9 px-3.5 rounded-xl bg-[#ffffff] hover:bg-[#e7e9ee] text-[#08090a] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    <span>{t('workspace:desktopPulseHub.replicateInStudio')}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <a
                    href={winnerReel.permalink || winnerReel.url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={t('workspace:desktopPulseHub.openWinningReelOnInstagram')}
                    title={t('workspace:desktopPulseHub.openOnInstagram')}
                    className="h-9 w-9 rounded-xl border border-white/[0.1] bg-[#191a1f] hover:border-white/[0.22] text-[#8a8f98] hover:text-[#f7f8f8] inline-flex items-center justify-center transition-colors shrink-0"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col justify-center gap-1.5 px-2">
              <div className="text-xs font-medium text-[#8a8f98]">{t('workspace:desktopPulseHub.outlierSpotlight')}</div>
              <p className="text-sm text-[#d0d6e0]">{t('workspace:desktopPulseHub.noReelsFoundInThe')}{activeRangeLabel}{t('workspace:desktopPulseHub.window')}</p>
              <button
                type="button"
                onClick={() => handleSelectWindow('all')}
                className="self-start text-xs font-medium text-[#f7f8f8] hover:underline cursor-pointer mt-1"
              >{t('workspace:desktopPulseHub.viewAllSyncedReels')}</button>
            </div>
          )}
        </div>
      </section>

      {/* 2.5 PUBLISH-READY NEXT-VIDEO BLUEPRINT BRIDGE */}
      <ChannelPulseBlueprintCard
        analytics={analytics}
        handle={cleanHandle || snapshot.username}
        analysis={analysis}
        variant="desktop"
        onReplicateWinner={
          winnerReel
            ? () =>
                onReplicateReel(
                  buildPulseReelGlobalItem(
                    winnerReel,
                    cleanHandle || snapshot.username,
                    winnerRatio
                  )
                )
            : undefined
        }
        onOpenCreatorDna={onOpenProfileSettings}
        onOpenBoard={onOpenBoardTab}
      />

      {/* 3. ACTIONABLE PATTERN INTELLIGENCE ("Performance Signals" + Collapsible AI Breakdown) */}
      <section aria-label={t('workspace:desktopPulseHub.performanceSignals')} className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-baseline gap-2.5">
            <h2 className="text-sm font-semibold text-[#F8FAFC]">{t('workspace:desktopPulseHub.performanceSignals2')}</h2>
            <span className="text-xs text-[#71717A] tabular-nums">{t('workspace:desktopPulseHub.whatWorkedVsWhatFlopped')}{analytics.totalReels}{t('workspace:desktopPulseHub.uniqueReels')}</span>
          </div>

          <div className="flex items-center gap-2">
            {analysis && (
              <button
                type="button"
                aria-expanded={aiBreakdownOpen}
                data-testid="desktop-pulse-ai-breakdown-toggle"
                onClick={() => setAiBreakdownOpen((v) => !v)}
                className="h-8 px-3 rounded-lg border border-white/[0.08] bg-[#111419] hover:border-white/[0.16] text-xs font-medium text-[#D4D4D8] hover:text-[#F8FAFC] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <span>{t('workspace:desktopPulseHub.viewFullAiBreakdown')}</span>
                {aiBreakdownOpen ? (
                  <ChevronUp className="w-3.5 h-3.5 text-[#A1A1AA]" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-[#A1A1AA]" />
                )}
              </button>
            )}
            <button
              type="button"
              disabled={isSyncing}
              data-testid="desktop-pulse-reanalyze-inline-btn"
              onClick={() => submitHandleAndSync(cleanHandle || handleDraft, { forceRefresh: true })}
              className="min-h-[44px] sm:min-h-0 sm:h-8 px-3 rounded-lg border border-white/[0.09] bg-[#191a1f] hover:border-white/[0.2] text-xs font-medium text-[#d0d6e0] hover:text-[#f7f8f8] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
            >
              <RefreshCw className={`w-3 h-3 text-[#d0d6e0] ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{t('workspace:desktopPulseHub.reAnalyze')}</span>
            </button>
          </div>
        </div>

        <div
          data-testid="desktop-pulse-signals-strip"
          className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3"
        >
          {/* Signal 1: Duration Sweet Spot */}
          <div className="rounded-2xl border border-white/[0.09] bg-[#111215] p-4 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 text-[#8a8f98] font-medium">
                <Clock className="w-3.5 h-3.5 text-[#d0d6e0]" />
                <span>{t('workspace:desktopPulseHub.durationSweetSpot')}</span>
              </span>
              <span className="font-mono text-[11px] text-[#f7f8f8] tabular-nums">
                {analytics.signals.durationSweetSpot.badge}
              </span>
            </div>
            <div className="text-[14px] font-semibold text-[#f7f8f8] tabular-nums">
              {analytics.signals.durationSweetSpot.headline}
            </div>
            <p className="text-xs text-[#8a8f98] leading-relaxed">
              {analytics.signals.durationSweetSpot.detail}
            </p>
          </div>

          {/* Signal 2: Caption & Hook Clarity */}
          <div className="rounded-2xl border border-white/[0.09] bg-[#111215] p-4 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 text-[#8a8f98] font-medium">
                <AlignLeft className="w-3.5 h-3.5 text-[#22c55e]" />
                <span>{t('workspace:desktopPulseHub.captionAmpHookClarity')}</span>
              </span>
              <span className="font-mono text-[11px] text-[#22c55e] tabular-nums">
                {analytics.signals.captionClarity.badge}
              </span>
            </div>
            <div className="text-[14px] font-semibold text-[#f7f8f8]">
              {analytics.signals.captionClarity.headline}
            </div>
            <p className="text-xs text-[#8a8f98] leading-relaxed">
              {analytics.signals.captionClarity.detail}
            </p>
          </div>

          {/* Signal 3: Discussion Driver */}
          <div className="rounded-2xl border border-white/[0.09] bg-[#111215] p-4 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 text-[#8a8f98] font-medium">
                <MessageSquare className="w-3.5 h-3.5 text-[#7c3aed]" />
                <span>{t('workspace:desktopPulseHub.discussionDriver')}</span>
              </span>
              <span className="font-mono text-[11px] text-[#d0d6e0] tabular-nums">
                {analytics.signals.discussionDriver.badge}
              </span>
            </div>
            <div className="text-[14px] font-semibold text-[#f7f8f8] line-clamp-1">
              {analytics.signals.discussionDriver.headline}
            </div>
            <p className="text-xs text-[#8a8f98] leading-relaxed">
              {analytics.signals.discussionDriver.detail}
            </p>
          </div>

          {/* Signal 4: Momentum & Cadence */}
          <div className="rounded-2xl border border-white/[0.09] bg-[#111215] p-4 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 text-[#8a8f98] font-medium">
                <Activity
                  className={`w-3.5 h-3.5 ${
                    analytics.signals.momentumCadence.trend === 'up'
                      ? 'text-[#22c55e]'
                      : analytics.signals.momentumCadence.trend === 'down'
                        ? 'text-[#ef4444]'
                        : 'text-[#d0d6e0]'
                  }`}
                />
                <span>{t('workspace:desktopPulseHub.momentumAmpCadence')}</span>
              </span>
              <span
                className={`font-mono text-[11px] tabular-nums ${
                  analytics.signals.momentumCadence.trend === 'up'
                    ? 'text-[#22c55e]'
                    : analytics.signals.momentumCadence.trend === 'down'
                      ? 'text-[#ef4444]'
                      : 'text-[#8a8f98]'
                }`}
              >
                {analytics.signals.momentumCadence.badge}
              </span>
            </div>
            <div className="text-[14px] font-semibold text-[#f7f8f8] tabular-nums">
              {analytics.signals.momentumCadence.headline}
            </div>
            <p className="text-xs text-[#8a8f98] leading-relaxed">
              {analytics.signals.momentumCadence.detail}
            </p>
          </div>
        </div>

        {/* Collapsible Full AI Breakdown Accordion */}
        {analysis && aiBreakdownOpen && (
          <div
            data-testid="desktop-pulse-ai-breakdown-drawer"
            className="rounded-2xl border border-white/[0.09] bg-[#111215] p-5 space-y-3"
          >
            <div className="text-xs font-medium text-[#8a8f98]">{t('workspace:desktopPulseHub.weeklyAiBreakdownGroundedIn')}</div>
            <p className="text-[13px] text-[#d0d6e0] leading-relaxed max-w-4xl">
              {analysis.executiveSummary}
            </p>
            {(analysis.weeklyPatterns || []).length > 0 && (
              <ul className="space-y-1.5 pt-2 border-t border-white/[0.08]">
                {(analysis.weeklyPatterns || []).map((pattern, idx) => (
                  <li
                    key={idx}
                    className="text-xs text-[#8a8f98] leading-relaxed flex items-start gap-2"
                  >
                    <span className="text-[#22c55e] font-semibold mt-0.5">·</span>
                    <span>{pattern}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* 4. DEDUPLICATED, SORTABLE 4-COLUMN REEL PERFORMANCE GRID */}
      <section aria-label={t('workspace:desktopPulseHub.trackedReels')} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <h2
              data-testid="desktop-pulse-grid-heading"
              className="text-sm font-semibold text-[#F8FAFC] tabular-nums"
            >{t('workspace:desktopPulseHub.trackedReels2')}{analytics.totalReels}{t('workspace:desktopPulseHub.unique')}</h2>
            {analytics.reels.some(
              (p) => p.isVideo && p.enrichmentStatus === 'pending' && p.viewCount === null
            ) && (
              <span className="inline-flex items-center gap-1.5 text-xs text-[#38bdf8]">
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>{t('workspace:desktopPulseHub.enrichingViews')}</span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label={t('workspace:desktopPulseHub.sortReels')}
              className="inline-flex items-center gap-0.5 p-1 rounded-xl bg-[#111419] border border-white/[0.08]"
            >
              {SORT_OPTIONS.map((opt) => {
                const active = sortBy === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    data-testid={`desktop-pulse-sort-${opt.id}`}
                    onClick={() => setSortBy(opt.id)}
                    className={`h-7 px-2.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                      active
                        ? 'bg-white/[0.10] text-[#F8FAFC] font-semibold'
                        : 'text-[#A1A1AA] hover:text-[#F8FAFC]'
                    }`}
                  >
                    {t(`workspace:desktopPulseHub.sort.${opt.id}`)}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              aria-pressed={winnersOnly}
              data-testid="desktop-pulse-winners-only-btn"
              onClick={() => setWinnersOnly((v) => !v)}
              className={`h-9 px-3 rounded-xl border text-xs font-medium whitespace-nowrap cursor-pointer transition-colors tabular-nums ${
                winnersOnly
                  ? 'border-[#22c55e]/50 bg-[#22c55e]/15 text-[#22c55e] font-semibold'
                  : 'border-white/[0.09] bg-[#111215] text-[#8a8f98] hover:text-[#f7f8f8] hover:border-white/[0.16]'
              }`}
            >{t('workspace:desktopPulseHub.winnersOnly15x')}{winnerCount > 0 ? ` · ${winnerCount}` : ''}
            </button>
          </div>
        </div>

        {displayedGridPosts.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/[0.12] bg-[#111215] px-6 py-10 text-center space-y-2.5">
            <p className="text-sm font-medium text-[#d0d6e0]">
              {winnersOnly
                ? t('workspace:auto.noReelsHit15x')
                : t('workspace:auto.noSyncedReelsMatchThe', { v1: activeRangeLabel })}
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              {winnersOnly && (
                <button
                  type="button"
                  onClick={() => setWinnersOnly(false)}
                  className="h-8 px-3 rounded-lg border border-white/[0.12] text-xs font-medium text-[#f7f8f8] hover:border-white/[0.24] cursor-pointer"
                >{t('workspace:desktopPulseHub.showAllReels')}</button>
              )}
              {activeTimelineWindow !== 'all' && (
                <button
                  type="button"
                  onClick={() => handleSelectWindow('all')}
                  className="h-8 px-3 rounded-lg bg-[#ffffff] hover:bg-[#e7e9ee] text-[#08090a] text-xs font-semibold cursor-pointer"
                >{t('workspace:desktopPulseHub.switchToAll')}</button>
              )}
            </div>
          </div>
        ) : (
          <div
            data-testid="desktop-pulse-reels-grid"
            className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 ${
              isAiDrawerOpen ? 'xl:grid-cols-3' : 'xl:grid-cols-4'
            } gap-4`}
          >
            {displayedGridPosts.map((post) => {
              const ratio = analytics.outlierRatioByShortcode[post.shortcode] ?? null;
              const thumbUrl = getProxiedImageUrl(post.thumbnailUrl || post.thumbnail_url);
              const isEditingViews = editingViewsShortcode === post.shortcode;
              const globalReel = buildPulseReelGlobalItem(
                post,
                cleanHandle || snapshot.username,
                ratio
              );
              const displayTitle = getPulsePostDisplayTitle(post);
              const dateLabel = post.publishedLabel || formatTakenAtLabel(post.takenAt);

              return (
                <article
                  key={post.shortcode}
                  data-testid={`desktop-pulse-reel-card-${post.shortcode}`}
                  className="rounded-2xl border border-white/[0.09] bg-[#111215] hover:border-white/[0.16] transition-colors overflow-hidden flex flex-col"
                >
                  {/* 9:16 Media Thumbnail Stage */}
                  <div className="relative aspect-[9/16] w-full overflow-hidden bg-[#08090a] group">
                    {thumbUrl && !brokenThumbSet[post.shortcode] ? (
                      <img
                        src={thumbUrl}
                        alt={displayTitle}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setBrokenThumbSet((prev) => ({ ...prev, [post.shortcode]: true }))
                        }
                        className="absolute inset-0 w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#161B22] to-[#0B0D10] text-[#71717A] p-4 text-center">
                        <Film className="w-6 h-6" />
                        <span className="text-[11px] line-clamp-2">{displayTitle}</span>
                      </div>
                    )}

                    {/* Measured Contrast Scrim */}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-black/35 flex flex-col justify-between p-3">
                      {/* Top Row: Outlier Multiplier (left) + Date (right) */}
                      <div className="flex items-center justify-between gap-2">
                        {ratio !== null ? (
                          <span
                            data-testid={`desktop-pulse-outlier-${post.shortcode}`}
                            className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold tabular-nums backdrop-blur-md border ${
                              ratio >= 1.5
                                ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                                : ratio >= 1.0
                                  ? 'bg-black/65 border-white/15 text-[#E4E4E7]'
                                  : 'bg-black/60 border-white/10 text-[#A1A1AA]'
                            }`}
                          >
                            {ratio.toFixed(1)}x
                          </span>
                        ) : (
                          <span />
                        )}

                        <span className="text-[11px] font-mono text-white/85 bg-black/60 backdrop-blur-sm px-2 py-0.5 rounded-md tabular-nums">
                          {dateLabel}
                        </span>
                      </div>

                      {/* Center Play Button */}
                      <div className="flex items-center justify-center">
                        <button
                          type="button"
                          aria-label={t('workspace:auto.play', { v1: displayTitle })}
                          data-testid={`desktop-pulse-play-${post.shortcode}`}
                          onClick={() => onPlayReel(globalReel)}
                          className="w-11 h-11 rounded-full bg-black/75 backdrop-blur-md border border-white/20 text-white hover:border-white/45 transition-colors flex items-center justify-center cursor-pointer"
                        >
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        </button>
                      </div>

                      {/* Bottom Title & Duration */}
                      <div className="space-y-1">
                        <h3 className="text-[13px] font-medium text-white leading-snug line-clamp-2">
                          {displayTitle}
                        </h3>
                        {post.durationLabel && (
                          <div className="text-[11px] font-mono text-white/65 tabular-nums">
                            {post.durationLabel}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Card Footer: Verified Views Editor + Likes/Comments + Replicate CTA */}
                  <div className="p-3 border-t border-white/[0.06] space-y-2.5">
                    {isEditingViews ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          commitViewsEdit(post.shortcode);
                        }}
                        className="flex items-center gap-1.5"
                      >
                        <input
                          type="text"
                          autoFocus
                          data-testid={`desktop-pulse-views-input-${post.shortcode}`}
                          value={viewsDraftInput}
                          onChange={(e) => setViewsDraftInput(e.target.value)}
                          placeholder={t('workspace:desktopPulseHub.eG14200')}
                          className="w-full min-w-0 min-h-[44px] sm:min-h-0 sm:h-7 px-2 rounded-md bg-[#191a1f] border border-[#7c3aed] text-base sm:text-xs font-mono text-[#f7f8f8] focus:outline-none"
                        />
                        <button
                          type="submit"
                          aria-label={t('workspace:desktopPulseHub.saveVerifiedViews')}
                          className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 rounded-md bg-[#ffffff] text-[#08090a] inline-flex items-center justify-center cursor-pointer shrink-0"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={t('workspace:desktopPulseHub.cancelViewEdit')}
                          onClick={() => setEditingViewsShortcode(null)}
                          className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 rounded-md border border-white/[0.10] text-[#8a8f98] hover:text-[#f7f8f8] inline-flex items-center justify-center cursor-pointer shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </form>
                    ) : (
                      <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums">
                        <button
                          type="button"
                          data-testid={`desktop-pulse-views-${post.shortcode}`}
                          onClick={() => openViewsEditor(post)}
                          title={t('workspace:desktopPulseHub.clickToVerifyExactInsights')}
                          className="group/v inline-flex items-center gap-1 text-[#f7f8f8] hover:text-white transition-colors cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5 text-[#8a8f98] shrink-0" />
                          <span>
                            {typeof post.viewCount === 'number' && post.viewCount > 0
                              ? fmtNum(post.viewCount)
                              : t('workspace:auto.verify')}
                          </span>
                          {onUpdatePostVerifiedViews && (
                            <Edit3 className="w-3 h-3 text-[#8a8f98] group-hover/v:text-[#f7f8f8] transition-colors" />
                          )}
                        </button>

                        <div className="flex items-center gap-2.5 text-[#8a8f98]">
                          <span className="inline-flex items-center gap-1">
                            <Heart className="w-3 h-3 text-[#8a8f98]" />
                            {fmtNum(post.likeCount)}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <MessageCircle className="w-3 h-3 text-[#8a8f98]" />
                            {fmtNum(post.commentCount)}
                          </span>
                        </div>
                      </div>
                    )}

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        data-testid={`desktop-pulse-replicate-${post.shortcode}`}
                        onClick={() => onReplicateReel(globalReel)}
                        className="flex-1 h-8 px-2.5 rounded-lg border border-white/[0.10] bg-[#191a1f] hover:border-white/[0.22] text-xs font-medium text-[#f7f8f8] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <span>{t('workspace:desktopPulseHub.replicate')}</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                      <a
                        href={post.permalink || post.url}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={t('workspace:auto.openOnInstagram2', { v1: displayTitle })}
                        title={t('workspace:desktopPulseHub.openOnInstagram')}
                        className="h-8 w-8 rounded-lg border border-white/[0.09] bg-[#191a1f] hover:border-white/[0.2] text-[#8a8f98] hover:text-[#f7f8f8] inline-flex items-center justify-center transition-colors shrink-0"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 5. FOCUSED "NEXT 3 MOVES" ACTION RAIL */}
      {allNextMoves.length > 0 && (
        <section
          aria-label={t('workspace:desktopPulseHub.next3Moves')}
          data-testid="desktop-pulse-next-moves"
          className="space-y-3 pt-2 border-t border-white/[0.06]"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-baseline gap-2.5">
              <h2 className="text-sm font-semibold text-[#F8FAFC]">{t('workspace:desktopPulseHub.next3Moves2')}</h2>
              <span className="text-xs text-[#71717A]">{t('workspace:desktopPulseHub.groundedInYourSyncedReels')}</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {undroppedSuggestions.length > 0 && (
                <button
                  type="button"
                  data-testid="desktop-pulse-drop-all-btn"
                  onClick={() => onDropAllSuggestionsToBoard(undroppedSuggestions)}
                  className="h-8 px-3 rounded-lg bg-[#ffffff] hover:bg-[#e7e9ee] text-[#08090a] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Send className="w-3 h-3" />
                  <span>{t('workspace:desktopPulseHub.dropAllToBoard')}{undroppedSuggestions.length})</span>
                </button>
              )}
              {unscheduledReminders.length > 0 && (
                <button
                  type="button"
                  data-testid="desktop-pulse-schedule-all-btn"
                  onClick={() => onScheduleAllReminders(unscheduledReminders)}
                  className="h-8 px-3 rounded-lg border border-white/[0.10] bg-[#191a1f] hover:border-white/[0.22] text-xs font-medium text-[#f7f8f8] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <CalendarPlus className="w-3 h-3 text-[#d0d6e0]" />
                  <span>{t('workspace:desktopPulseHub.scheduleAll')}{unscheduledReminders.length})</span>
                </button>
              )}
              <button
                type="button"
                onClick={onOpenBoardTab}
                className="h-8 px-3 rounded-lg border border-white/[0.09] bg-[#111215] hover:border-white/[0.2] text-xs font-medium text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer transition-colors"
              >{t('workspace:desktopPulseHub.openBoard')}</button>
              {allNextMoves.length > 3 && (
                <button
                  type="button"
                  data-testid="desktop-pulse-toggle-all-moves-btn"
                  onClick={() => setShowAllMoves((v) => !v)}
                  className="h-8 px-2.5 rounded-lg text-xs font-medium text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer transition-colors"
                >
                  {showAllMoves ? t('workspace:auto.showTop3') : t('workspace:auto.showAll', { v1: allNextMoves.length })}
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {visibleNextMoves.map((move) => (
              <div
                key={`${move.kind}-${move.id}`}
                className="rounded-2xl border border-white/[0.09] bg-[#111215] p-4 flex flex-col justify-between gap-3.5"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-xs">
                    <span
                      className={`font-medium ${
                        move.kind === 'board' ? 'text-[#22c55e]' : 'text-[#d0d6e0]'
                      }`}
                    >
                      {move.categoryLabel}
                    </span>
                    <span aria-hidden="true" className="text-[#8a8f98]">
                      ·
                    </span>
                    <span className="text-[#8a8f98] truncate tabular-nums">{move.meta}</span>
                  </div>

                  <h3 className="text-[14px] font-semibold text-[#f7f8f8] leading-snug">
                    {move.title}
                  </h3>

                  <p className="text-xs text-[#8a8f98] leading-relaxed line-clamp-2">
                    {move.rationale}
                  </p>
                </div>

                {move.kind === 'board' ? (
                  <button
                    type="button"
                    disabled={move.done}
                    onClick={() => onDropSuggestionToBoard(move.suggestion)}
                    className={`w-full h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                      move.done
                        ? 'bg-[#22c55e]/15 border border-[#22c55e]/35 text-[#22c55e] cursor-default'
                        : 'bg-[#191a1f] hover:border-white/[0.22] border border-white/[0.10] text-[#f7f8f8] cursor-pointer'
                    }`}
                  >
                    {move.done ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>{t('workspace:desktopPulseHub.droppedToBoard')}</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-3.5 h-3.5 text-[#d0d6e0]" />
                        <span>{t('workspace:desktopPulseHub.dropAmpWireToBoard')}</span>
                      </>
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={move.done}
                    onClick={() => onScheduleReminder(move.reminder)}
                    className={`w-full h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                      move.done
                        ? 'bg-[#22c55e]/15 border border-[#22c55e]/35 text-[#22c55e] cursor-default'
                        : 'bg-[#191a1f] hover:border-white/[0.22] border border-white/[0.10] text-[#f7f8f8] cursor-pointer'
                    }`}
                  >
                    {move.done ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>{t('workspace:desktopPulseHub.scheduled')}</span>
                      </>
                    ) : (
                      <>
                        <CalendarPlus className="w-3.5 h-3.5 text-[#d0d6e0]" />
                        <span>{t('workspace:desktopPulseHub.schedule')}</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
