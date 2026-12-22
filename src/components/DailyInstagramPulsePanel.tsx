import React, { useState } from 'react';
import { LAYER_CLASS } from '../utils/layerScale';
import { getProxiedImageUrl } from '../utils/mediaProxy';
import {
  ArrowRight,
  AtSign,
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
  MoreVertical,
  Play,
  RefreshCw,
  Send,
  Sparkles,
  TrendingUp,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  computePulseWindowMetrics,
  formatPulseWindowDateRange,
  matchImportedViewEntriesToPosts,
  normalizePulseTimelineWindow,
  parseImportedViewsPayload,
  parseVerifiedViewsInput,
  type ImportedViewEntry,
  type InstagramBoardSuggestion,
  type InstagramDailyPulseState,
  type InstagramPulseReminder,
  type PulseTimelineWindow,
} from '../utils/instagramPulseUtils';
import { formatTakenAtLabel } from '../utils/instagramEnrichmentPipeline';
import { PUBLIC_IG_PLAYS_NOTE } from '../utils/channelPulseViewMath';
import { aiFetch } from '../utils/aiClientUtils';
import { useLanguage } from '../i18n/LanguageContext';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import {
  detectPulseOutlierInsight,
  type CopilotNextMoveChip,
  type PulseOutlierInsight,
} from '../utils/copilotAgentUtils';
import type { ScriptBlueprint, VideoAnalysisResult } from '../types/script';
import { OutlierWinnerBanner } from './OutlierWinnerBanner';
import {
  buildMakeAnotherSeed,
  computeInsightsHeroTakeaway,
  type MakeAnotherSeedResult,
} from '../utils/insightsAndStyleUx4';

interface DailyInstagramPulsePanelProps {
  pulseState: InstagramDailyPulseState;
  isSyncing: boolean;
  error: string | null;
  compact?: boolean;
  onChangeInstagramUrl: (nextUrl: string) => void;
  onToggleAutoSyncDaily: (enabled: boolean) => void;
  onChangeTimelineWindow?: (timelineWindow: PulseTimelineWindow) => void;
  onSyncNow: (overrideUrl?: string, options?: { forceRefresh?: boolean }) => Promise<void>;
  onScheduleReminder: (reminder: InstagramPulseReminder) => void;
  onScheduleAllReminders: (reminders: InstagramPulseReminder[]) => void;
  onDropSuggestionToBoard: (suggestion: InstagramBoardSuggestion) => void;
  onDropAllSuggestionsToBoard: (suggestions: InstagramBoardSuggestion[]) => void;
  onOpenBoardTab?: () => void;
  onUpdatePostVerifiedViews?: (shortcode: string, exactViews: number | null) => void;
  onApplyBulkVerifiedViews?: (viewsMap: Record<string, number>) => void;
  onTriggerOutlierNextMove?: (chip: CopilotNextMoveChip) => void;
  vaultScripts?: ScriptBlueprint[];
  savedAnalyses?: VideoAnalysisResult[];
  onDissectOutlierInsight?: (insight: PulseOutlierInsight) => void;
  onMakeAnotherFromInsight?: (seed: MakeAnotherSeedResult) => void;
  onExploreViralReels?: () => void;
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

export const DailyInstagramPulsePanel: React.FC<DailyInstagramPulsePanelProps> = ({
  pulseState,
  isSyncing,
  error,
  compact = false,
  onChangeInstagramUrl,
  onToggleAutoSyncDaily,
  onChangeTimelineWindow,
  onSyncNow,
  onScheduleReminder,
  onScheduleAllReminders,
  onDropSuggestionToBoard,
  onDropAllSuggestionsToBoard,
  onOpenBoardTab,
  onUpdatePostVerifiedViews,
  onApplyBulkVerifiedViews,
  onTriggerOutlierNextMove,
  vaultScripts = [],
  savedAnalyses = [],
  onDissectOutlierInsight,
  onMakeAnotherFromInsight,
  onExploreViralReels,
}) => {
  const { t } = useLanguage();
  const [urlInput, setUrlInput] = useState(pulseState.instagramUrlOrHandle || '');
  const [deepMetricsOpen, setDeepMetricsOpen] = useState(false);
  const [playingShortcode, setPlayingShortcode] = useState<string | null>(null);
  const [editingViewsShortcode, setEditingViewsShortcode] = useState<string | null>(null);
  const [viewsDraftInput, setViewsDraftInput] = useState<string>('');
  const [importOpen, setImportOpen] = useState(false);
  const [syncMenuOpen, setSyncMenuOpen] = useState(false);
  const [localTimelineWindow, setLocalTimelineWindow] = useState<PulseTimelineWindow>(() =>
    normalizePulseTimelineWindow(pulseState.timelineWindow)
  );
  const [importPasteText, setImportPasteText] = useState('');
  const [isScanningViews, setIsScanningViews] = useState(false);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const [copiedHelper, setCopiedHelper] = useState(false);
  const [emptyHandleError, setEmptyHandleError] = useState<string | null>(null);
  const screenshotInputRef = React.useRef<HTMLInputElement | null>(null);
  const syncMenuRef = React.useRef<HTMLDivElement | null>(null);
  const handleInputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (pulseState.instagramUrlOrHandle && pulseState.instagramUrlOrHandle !== urlInput) {
      setUrlInput(pulseState.instagramUrlOrHandle);
      setEmptyHandleError(null);
    }
  }, [pulseState.instagramUrlOrHandle]);

  React.useEffect(() => {
    if (pulseState.timelineWindow) {
      setLocalTimelineWindow(normalizePulseTimelineWindow(pulseState.timelineWindow));
    }
  }, [pulseState.timelineWindow]);

  React.useEffect(() => {
    if (!syncMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (syncMenuRef.current && !syncMenuRef.current.contains(e.target as Node)) {
        setSyncMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSyncMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [syncMenuOpen]);

  const activeTimelineWindow = normalizePulseTimelineWindow(
    onChangeTimelineWindow ? pulseState.timelineWindow : localTimelineWindow
  );

  const handleSelectTimelineWindow = (nextWindow: PulseTimelineWindow) => {
    setLocalTimelineWindow(nextWindow);
    onChangeTimelineWindow?.(nextWindow);
  };

  const snapshot = pulseState.latestSnapshot;
  const analysis = pulseState.latestAnalysis;
  const outlierInsight = React.useMemo(
    () => detectPulseOutlierInsight(snapshot, vaultScripts, savedAnalyses),
    [snapshot, vaultScripts, savedAnalyses]
  );
  const scheduledSet = new Set(pulseState.scheduledReminderIds || []);
  const droppedSet = new Set(pulseState.droppedSuggestionIds || []);

  const handleSubmitSync = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = urlInput.trim();
    if (!cleaned) {
      setEmptyHandleError('Enter an Instagram @handle or profile URL before syncing.');
      handleInputRef.current?.focus();
      return;
    }
    setEmptyHandleError(null);
    onChangeInstagramUrl(cleaned);
    void onSyncNow(cleaned);
  };

  const openViewsEditor = (shortcode: string, currentViews: number | null) => {
    setEditingViewsShortcode(shortcode);
    setViewsDraftInput(typeof currentViews === 'number' && currentViews > 0 ? String(currentViews) : '');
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

  const parsedReelsHandle = (
    snapshot?.username ||
    urlInput
      .trim()
      .replace(/^https?:\/\/(?:www\.)?instagram\.com\//i, '')
      .replace(/^@/, '')
      .split(/[/?#]/)[0] ||
    ''
  ).trim();
  const igReelsGridUrl =
    parsedReelsHandle && /^[A-Za-z0-9._]{2,35}$/.test(parsedReelsHandle)
      ? `https://www.instagram.com/${encodeURIComponent(parsedReelsHandle)}/reels/`
      : '';

  const applyImportedEntries = (entries: ImportedViewEntry[]) => {
    const posts = snapshot?.recentPosts || [];
    const nextMap = matchImportedViewEntriesToPosts(entries, posts);

    const matchedCount = Object.keys(nextMap).length;
    if (matchedCount === 0) {
      setImportFeedback('Found view numbers, but could not match them to tracked Reels. Enter a number on any Reel card below or paste Reel URLs.');
      return;
    }

    if (onApplyBulkVerifiedViews) {
      onApplyBulkVerifiedViews(nextMap);
    } else if (onUpdatePostVerifiedViews) {
      for (const [sc, views] of Object.entries(nextMap)) {
        onUpdatePostVerifiedViews(sc, views);
      }
    }
    setImportFeedback(`Applied verified real views to ${matchedCount} Reel${matchedCount === 1 ? '' : 's'}!`);
    setImportPasteText('');
  };

  const handleImportTextOrJson = async () => {
    const raw = importPasteText.trim();
    if (!raw) return;
    if (!snapshot || (snapshot.recentPosts || []).length === 0) {
      setImportFeedback('Sync your Instagram page first (wait for "Syncing IG..." to finish) so we can match these Reels.');
      return;
    }
    setImportFeedback(null);
    const localMap = parseImportedViewsPayload(raw, snapshot?.recentPosts || []);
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
          knownPosts: (snapshot?.recentPosts || []).map((p) => ({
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
          knownPosts: (snapshot?.recentPosts || []).map((p) => ({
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
        setImportFeedback('No Reel views detected in that screenshot. Try uploading your /reels/ grid tab or Likes→Views screen.');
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
    const snippet = `(() => { const seen = new Set(); const out = []; for (const a of document.querySelectorAll('a[href*="/reel/"],a[href*="/reels/"]')) { const m = (a.href || '').match(/\\/reels?\\/([A-Za-z0-9_-]{5,32})/); if (!m || seen.has(m[1])) continue; seen.add(m[1]); const raw = (a.innerText || a.parentElement?.innerText || '').trim().replace(/\\s+/g, ' '); const cnt = raw.match(/\\b([0-9][0-9.,]*\\s*[kKmM]?)\\b/); if (cnt) out.push(m[1] + ' ' + cnt[1]); } const payload = out.join('\\n'); if (!payload) { alert('No Reel views found on this page. Open instagram.com/YOURHANDLE/reels/ first.'); return; } if (navigator.clipboard?.writeText) { navigator.clipboard.writeText(payload).then(() => alert('Copied ' + out.length + ' Reel view rows! Paste them back into Daily IG Pulse.')).catch(() => prompt('Copy these ' + out.length + ' Reel view rows:', payload)); } else if (typeof copy === 'function') { copy(payload); alert('Copied ' + out.length + ' Reel view rows! Paste them back into Daily IG Pulse.'); } else { prompt('Copy these ' + out.length + ' Reel view rows:', payload); } })();`;
    navigator.clipboard?.writeText(snippet).then(() => {
      setCopiedHelper(true);
      setTimeout(() => setCopiedHelper(false), 2600);
    }).catch(() => {});
  };

  const unscheduledReminders = (analysis?.reminders || []).filter((r) => !scheduledSet.has(r.id));
  const undroppedSuggestions = (analysis?.boardSuggestions || []).filter((s) => !droppedSet.has(s.id));
  const windowMetrics = snapshot
    ? computePulseWindowMetrics(snapshot, activeTimelineWindow)
    : null;
  const displayedPosts = windowMetrics?.filteredPosts || [];
  const verifiedReelsCount = windowMetrics?.verifiedReelsCount || 0;
  const windowTotalViews = windowMetrics?.totalViews ?? null;
  const hasAggregateViews = typeof windowTotalViews === 'number' && windowTotalViews > 0;
  const windowDateRange = formatPulseWindowDateRange(displayedPosts);
  const deltaMatchesActiveWindow =
    !snapshot?.syncedTimelineWindow || snapshot.syncedTimelineWindow === activeTimelineWindow;
  const timelineLabelMap: Record<PulseTimelineWindow, string> = {
    '7d': t('igPulseTimeline7d'),
    '30d': t('igPulseTimeline30d'),
    last5: t('igPulseTimelineLast5'),
    last10: t('igPulseTimelineLast10'),
    last25: t('igPulseTimelineLast25'),
    all: t('igPulseTimelineAll'),
  };
  const timelineOptions: Array<{
    id: PulseTimelineWindow;
    label: string;
    fullLabel: string;
  }> = [
    { id: '7d', label: t('igPulseTimeline7d'), fullLabel: t('igPulseTimeline7d') },
    { id: '30d', label: t('igPulseTimeline30d'), fullLabel: t('igPulseTimeline30d') },
    { id: 'last5', label: t('igPulseTimelineShortLast5'), fullLabel: t('igPulseTimelineLast5') },
    { id: 'last10', label: t('igPulseTimelineShortLast10'), fullLabel: t('igPulseTimelineLast10') },
    { id: 'last25', label: t('igPulseTimelineShortLast25'), fullLabel: t('igPulseTimelineLast25') },
    { id: 'all', label: t('igPulseTimelineAll'), fullLabel: t('igPulseTimelineAll') },
  ];
  const sevenDaysAgoSec = Math.floor(Date.now() / 1000) - 7 * 86400;

  return (
    <section
      data-testid="daily-instagram-pulse-panel"
      data-tour="ig-pulse-panel"
      className={`rounded-2xl border border-white/[0.09] bg-[#111215] text-[#f7f8f8] overflow-visible ${
        compact ? 'p-4 space-y-4' : 'p-5 sm:p-6 space-y-5'
      }`}
    >
      {/* Top Bar + Dedicated Account Tag & Timeline Filter Strip */}
      <form onSubmit={handleSubmitSync} className="space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#191a1f] border border-white/[0.12] flex items-center justify-center shrink-0">
              <Instagram className="w-5 h-5 text-[#f7f8f8]" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-display font-bold tracking-[-0.02em] text-[#f7f8f8]">
                  {t('igPulseTitle')}
                </h2>
                {snapshot && (
                  <span className="text-[11px] font-mono font-semibold text-[#22c55e] whitespace-nowrap">
                    · @{snapshot.username}
                  </span>
                )}
              </div>
              <p className="text-xs text-[#8a8f98] mt-0.5 max-w-2xl">{t('igPulseDesc')}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 self-start md:self-center">
            <button
              type="button"
              role="switch"
              aria-checked={pulseState.autoSyncDaily}
              data-testid="ig-pulse-auto-sync-toggle"
              onClick={() => onToggleAutoSyncDaily(!pulseState.autoSyncDaily)}
              className={`min-h-[44px] sm:min-h-[38px] px-3 py-1.5 rounded-xl border inline-flex items-center gap-2.5 text-xs font-medium cursor-pointer select-none transition-colors shrink-0 ${
                pulseState.autoSyncDaily
                  ? 'border-[#22c55e]/35 bg-[#22c55e]/[0.08] text-[#f7f8f8]'
                  : 'border-white/[0.09] bg-[#191a1f] text-[#8a8f98] hover:border-white/[0.18]'
              }`}
            >
              <span
                aria-hidden="true"
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                  pulseState.autoSyncDaily
                    ? 'bg-[#22c55e]/25 border-[#22c55e]/55'
                    : 'bg-[#08090a] border-white/[0.12]'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full transition-transform duration-150 ${
                    pulseState.autoSyncDaily
                      ? 'translate-x-[18px] bg-[#22c55e]'
                      : 'translate-x-[2px] bg-[#8a8f98]'
                  }`}
                />
              </span>
              <span className="whitespace-nowrap">{t('igPulseAutoSync')}</span>
            </button>

            <div ref={syncMenuRef} className="relative inline-flex items-stretch shrink-0">
              <button
                type="submit"
                data-testid="ig-pulse-sync-btn"
                disabled={isSyncing}
                className="min-h-[44px] sm:min-h-[38px] pl-3.5 pr-3 py-1.5 rounded-l-xl bg-[#ffffff] hover:bg-[#e7e9ee] text-[#08090a] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-55 whitespace-nowrap transition-colors"
              >
                {isSyncing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>{isSyncing ? t('igPulseSyncing') : t('igPulseSyncNow')}</span>
              </button>
              <span className="w-px bg-[#08090a]/20" aria-hidden="true" />
              <button
                type="button"
                data-testid="ig-pulse-sync-menu-btn"
                aria-haspopup="menu"
                aria-expanded={syncMenuOpen}
                aria-label="More sync options"
                onClick={() => setSyncMenuOpen((prev) => !prev)}
                className="min-h-[44px] min-w-[44px] sm:min-h-[38px] sm:min-w-[38px] px-2.5 py-1.5 rounded-r-xl bg-[#ffffff] hover:bg-[#e7e9ee] text-[#08090a] inline-flex items-center justify-center cursor-pointer transition-colors"
              >
                <MoreVertical className="w-4 h-4" />
              </button>

              {syncMenuOpen && (
                <div
                  role="menu"
                  data-testid="ig-pulse-sync-dropdown"
                  className={`absolute right-0 top-[calc(100%+6px)] ${LAYER_CLASS.DROPDOWN_POPOVER} min-w-[235px] rounded-xl border border-white/[0.12] bg-[#111215] shadow-2xl p-1.5`}
                >
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="ig-pulse-menu-import-manual"
                    onClick={() => {
                      setImportOpen((v) => !v);
                      setSyncMenuOpen(false);
                    }}
                    className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-lg text-left text-xs font-semibold text-[#d0d6e0] hover:bg-[#191a1f] hover:text-[#f7f8f8] inline-flex items-center justify-between gap-2 cursor-pointer transition-colors"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Camera className="w-3.5 h-3.5 text-[#8a8f98] shrink-0" />
                      <span>{t('igPulseImportManual')}</span>
                    </span>
                    {importOpen && <Check className="w-3.5 h-3.5 text-[#22c55e] shrink-0" />}
                  </button>
                </div>
              )}
            </div>

            {snapshot && analysis && (
              <button
                type="button"
                data-testid="ig-pulse-rerun-fresh-btn"
                disabled={isSyncing}
                title="Re-run fresh AI Pulse analysis (bypass cached briefing)"
                aria-label="Re-run fresh Daily Pulse analysis"
                onClick={() => {
                  const cleaned = urlInput.trim();
                  if (!cleaned) {
                    setEmptyHandleError('Enter an Instagram @handle or profile URL before syncing.');
                    handleInputRef.current?.focus();
                    return;
                  }
                  setEmptyHandleError(null);
                  onChangeInstagramUrl(cleaned);
                  void onSyncNow(cleaned, { forceRefresh: true });
                }}
                className="min-h-[44px] sm:min-h-[38px] px-3 py-1.5 rounded-xl border border-white/[0.1] hover:border-white/[0.22] bg-[#191a1f] text-xs font-medium text-[#d0d6e0] hover:text-[#f7f8f8] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-55 whitespace-nowrap shrink-0 transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#d0d6e0] ${isSyncing ? 'animate-spin' : ''}`} />
                <span>Re-run fresh</span>
              </button>
            )}
          </div>
        </div>

        {/* Dedicated Control Bar: Spacious Instagram Handle / URL Input + Segmented Timeline Filter */}
        <div className="pt-3 border-t border-white/[0.09] flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex-1 min-w-0 xl:max-w-lg">
            <label htmlFor="ig-pulse-handle-input" className="sr-only">
              Shared Instagram page URL or handle
            </label>
            <div
              className={`flex items-center gap-2.5 min-h-[44px] px-3.5 rounded-xl border bg-[#191a1f] transition-colors ${
                emptyHandleError
                  ? 'border-[#ef4444] focus-within:border-[#ef4444]'
                  : 'border-white/[0.1] hover:border-white/[0.18] focus-within:border-[#7c3aed]'
              }`}
            >
              <AtSign className="w-4 h-4 text-[#8a8f98] shrink-0" aria-hidden="true" />
              <span className="h-4 w-px bg-white/[0.1] shrink-0" aria-hidden="true" />
              <input
                ref={handleInputRef}
                id="ig-pulse-handle-input"
                aria-label="Shared Instagram page URL or handle"
                aria-invalid={Boolean(emptyHandleError)}
                aria-describedby={emptyHandleError ? 'ig-pulse-empty-handle-error' : undefined}
                data-testid="ig-pulse-url-input"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  if (emptyHandleError && e.target.value.trim()) {
                    setEmptyHandleError(null);
                  }
                }}
                placeholder="e.g. @yourhandle or https://www.instagram.com/yourhandle/"
                className="w-full min-w-0 bg-transparent py-2 text-base sm:text-[13px] font-medium text-[#f7f8f8] placeholder:text-[#8a8f98] focus:outline-none"
              />
              {igReelsGridUrl && (
                <a
                  href={snapshot?.profileUrl || `https://www.instagram.com/${encodeURIComponent(parsedReelsHandle)}/`}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Open @${parsedReelsHandle} on Instagram`}
                  title={`Open @${parsedReelsHandle}`}
                  className="p-1.5 -mr-1 rounded-lg text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-white/[0.06] transition-colors shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
            {emptyHandleError && (
              <p
                id="ig-pulse-empty-handle-error"
                role="alert"
                data-testid="ig-pulse-empty-handle-error"
                className="mt-1.5 text-xs text-[#fecaca] font-medium"
              >
                {emptyHandleError}
              </p>
            )}
          </div>

          <div
            role="group"
            aria-label="Analysis timeline"
            data-testid="ig-pulse-timeline-select"
            className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl border border-white/[0.09] bg-[#08090a] self-start xl:self-auto"
          >
            <Clock className="w-3.5 h-3.5 text-[#8a8f98] ml-2 mr-1 hidden sm:block shrink-0" aria-hidden="true" />
            {timelineOptions.map((opt) => {
              const isActive = activeTimelineWindow === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`ig-pulse-timeline-opt-${opt.id}`}
                  aria-pressed={isActive}
                  title={opt.fullLabel}
                  onClick={() => handleSelectTimelineWindow(opt.id)}
                  className={`min-h-[44px] min-w-[44px] sm:min-h-[34px] sm:min-w-0 px-2.5 sm:px-3 py-1 rounded-lg border text-xs whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    isActive
                      ? 'bg-[#191a1f] text-[#f7f8f8] border-white/[0.16] font-semibold'
                      : 'bg-transparent text-[#8a8f98] border-transparent hover:text-[#f7f8f8] hover:bg-white/[0.04] font-medium'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </form>

      {importOpen && (
        <div
          data-testid="ig-pulse-import-views-drawer"
          className="rounded-xl border border-white/[0.1] bg-[#08090a] p-4 space-y-3"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold text-[#f7f8f8] uppercase tracking-wider flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5 text-[#d0d6e0]" />
                Import Real Reel Views (No App ID or Secret Needed)
              </h3>
              <p className="text-[11px] text-[#8a8f98] mt-0.5 leading-relaxed">
                Open your profile /reels/ tab (every Reel view count appears in one grid) or tap Likes on a Reel for its Likes→Views screen, then upload a screenshot or sync directly.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setImportOpen(false)}
              className="text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer"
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

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-lg border border-white/[0.09] bg-[#111215] p-3 flex flex-col justify-between gap-2.5">
              <div className="text-xs font-semibold text-[#f7f8f8]">1. Upload /reels/ Grid or Likes→Views Screenshot</div>
              <p className="text-[11px] text-[#8a8f98] leading-snug">
                Gemini Vision reads exact numbers (2,185, 12.4K, 58.2K) and matches cover titles or likes automatically.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="ig-import-screenshot-btn"
                  disabled={isScanningViews}
                  onClick={() => screenshotInputRef.current?.click()}
                  className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-lg bg-[#ffffff] hover:bg-[#e7e9ee] text-[#08090a] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isScanningViews ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                  {isScanningViews ? 'Scanning Views...' : 'Upload Screenshot'}
                </button>
                {igReelsGridUrl && (
                  <a
                    href={igReelsGridUrl}
                    target="_blank"
                    rel="noreferrer"
                    data-testid="ig-open-reels-page-link"
                    className="min-h-[44px] sm:min-h-[36px] px-2.5 py-1.5 rounded-lg border border-white/[0.1] bg-[#191a1f] hover:border-white/[0.22] text-[11px] font-semibold text-[#d0d6e0] inline-flex items-center gap-1"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Open IG /reels/ Page
                  </a>
                )}
                <button
                  type="button"
                  onClick={handleCopyBrowserSyncSnippet}
                  className="min-h-[44px] sm:min-h-[36px] px-2.5 py-1.5 rounded-lg border border-white/[0.1] bg-[#191a1f] hover:border-white/[0.22] text-[11px] text-[#d0d6e0] inline-flex items-center gap-1 cursor-pointer"
                  title="Copy helper script to run on instagram.com in your own browser DevTools Console"
                >
                  <ClipboardCopy className="w-3.5 h-3.5" />
                  {copiedHelper ? 'Copied Browser Sync!' : 'Copy Browser Sync Helper'}
                </button>
              </div>
            </div>

            <div className="rounded-lg border border-white/[0.09] bg-[#111215] p-3 space-y-2">
              <div className="text-xs font-semibold text-[#f7f8f8]">2. Or Paste Reel Views Text / JSON</div>
              <AutoResizeTextarea
                rows={3}
                minHeight={72}
                maxHeight={240}
                data-testid="ig-import-paste-input"
                value={importPasteText}
                onChange={(e) => setImportPasteText(e.target.value)}
                placeholder={'Paste /reels/ rows, cover titles, or pure grid view counts:\nUnlock all your S-Log3 dynamic range: 2,185\nhttps://instagram.com/reel/ABC123/ 18.4K views'}
                className="w-full rounded-lg border border-white/[0.1] bg-[#191a1f] px-2.5 py-1.5 text-base sm:text-xs text-[#f7f8f8] focus:outline-none focus:border-[#7c3aed]"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  data-testid="ig-import-apply-paste-btn"
                  disabled={isScanningViews || !importPasteText.trim()}
                  onClick={() => void handleImportTextOrJson()}
                  className="min-h-[44px] sm:min-h-[32px] px-3 py-1 rounded-lg bg-[#ffffff] hover:bg-[#e7e9ee] text-[#08090a] text-xs font-semibold cursor-pointer disabled:opacity-45"
                >
                  Apply Views
                </button>
              </div>
            </div>
          </div>

          {importFeedback && (
            <div className="text-xs font-medium text-[#bbf7d0] bg-[#22c55e]/10 border border-[#22c55e]/30 rounded-lg px-3 py-2">
              {importFeedback}
            </div>
          )}
        </div>
      )}

      {error && (
        <div
          role="alert"
          data-testid="ig-pulse-error-banner"
          className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5"
        >
          <span className="min-w-0 flex-1">{error}</span>
          <button
            type="button"
            disabled={isSyncing}
            data-testid="ig-pulse-retry-btn"
            onClick={() => void onSyncNow(urlInput.trim() || undefined)}
            className="min-h-[44px] min-w-[44px] sm:min-h-[34px] px-3 rounded-lg border border-rose-400/50 bg-rose-500/20 hover:bg-rose-500/30 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Empty / First Sync State */}
      {!snapshot && !isSyncing && (
        <div
          data-testid="insights-empty-preview"
          className="rounded-xl border border-white/[0.09] bg-[#08090a] p-4 space-y-3.5"
        >
          <div className="space-y-1">
            <p className="text-sm font-semibold text-[#f7f8f8]">{t('igPulseEmptyTitle')}</p>
            <p className="text-xs text-[#8a8f98] leading-relaxed">{t('igPulseEmptyDesc')}</p>
          </div>
          <div
            aria-hidden="true"
            className="rounded-lg border border-white/[0.08] bg-[#111215] p-3 space-y-2 opacity-65 select-none pointer-events-none"
          >
            <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
              <span className="text-[#8a8f98] uppercase tracking-wider">Preview</span>
              <span className="text-[#22c55e]">Style auto-updates ✓</span>
            </div>
            <div className="text-xs font-semibold text-[#f7f8f8]">
              Your top format averages 2.8× your baseline views
            </div>
          </div>
          {onExploreViralReels && (
            <button
              type="button"
              data-testid="insights-empty-explore-btn"
              onClick={onExploreViralReels}
              className="w-full min-h-[44px] px-4 rounded-xl bg-[#191a1f] border border-white/[0.12] text-xs font-semibold text-[#f7f8f8] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <span>Explore Viral Reels</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Level 1 Hero Takeaway + Collapsible Level 2 Deep Metrics */}
      {snapshot && (() => {
        const heroTakeaway = computeInsightsHeroTakeaway(
          displayedPosts.length > 0 ? displayedPosts : snapshot.recentPosts || []
        );
        const baselineByShortcode = new Map(
          heroTakeaway.reelsWithBaseline.map((item) => [item.post.shortcode, item])
        );
        const handleMakeAnother = (
          post: (typeof snapshot.recentPosts)[number],
          multiplier: number | null
        ) => {
          const seed = buildMakeAnotherSeed(post, snapshot.username || parsedReelsHandle, multiplier);
          if (onMakeAnotherFromInsight) {
            onMakeAnotherFromInsight(seed);
          } else if (outlierInsight && onDissectOutlierInsight) {
            onDissectOutlierInsight(outlierInsight);
          }
        };
        return (
        <>
          <section
            data-testid="insights-hero-takeaway"
            aria-label="Top Insights takeaway"
            className="rounded-xl border border-white/[0.1] bg-[#08090a] p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10.5px] font-mono uppercase tracking-[0.14em] text-[#8a8f98]">
                Hero Takeaway
              </span>
              {heroTakeaway.styleUpdatedCue && (
                <span
                  data-testid="insights-style-updated-cue"
                  className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#22c55e]/12 border border-[#22c55e]/35 text-[10.5px] font-medium text-[#22c55e]"
                >
                  {heroTakeaway.styleUpdatedCue}
                </span>
              )}
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-semibold tracking-tight text-[#f7f8f8] leading-snug">
                {heroTakeaway.headline}
              </h2>
              <p className="text-xs text-[#8a8f98] leading-relaxed">{heroTakeaway.subline}</p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2 pt-0.5">
              {heroTakeaway.topReel && (
                <button
                  type="button"
                  data-testid="insights-make-another-btn"
                  onClick={() => handleMakeAnother(heroTakeaway.topReel!, heroTakeaway.multiplier)}
                  className="w-full sm:w-auto min-h-[44px] px-4 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <span>Make Another Like This</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                data-testid="insights-deep-metrics-toggle"
                aria-expanded={deepMetricsOpen}
                onClick={() => setDeepMetricsOpen((v) => !v)}
                className="w-full sm:w-auto min-h-[44px] px-3.5 rounded-xl bg-[#191a1f] border border-white/[0.1] text-xs font-semibold text-[#d0d6e0] inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <span>{deepMetricsOpen ? 'Hide Deep Metrics' : 'Show Deep Metrics'}</span>
                {deepMetricsOpen ? (
                  <ChevronUp className="w-3.5 h-3.5 text-[#8a8f98]" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-[#8a8f98]" />
                )}
              </button>
            </div>
            <p className="text-[10.5px] text-[#8a8f98] pt-1.5 border-t border-white/[0.06]">
              {PUBLIC_IG_PLAYS_NOTE}
            </p>
          </section>

          {deepMetricsOpen && (
          <div data-testid="insights-deep-metrics-panel" className="space-y-3">
          {outlierInsight && (
            <OutlierWinnerBanner
              compact
              insight={outlierInsight}
              testId="pulse-panel-outlier-banner"
              actionButtonTestId="pulse-panel-outlier-action-btn"
              onDissect={
                onDissectOutlierInsight
                  ? onDissectOutlierInsight
                  : onTriggerOutlierNextMove
                    ? (ins) => onTriggerOutlierNextMove(ins.chip)
                    : undefined
              }
            />
          )}
          <div
            data-testid="ig-pulse-observed-metrics-section"
            className="space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2">
                <span
                  data-testid="ig-pulse-observed-metrics-badge"
                  className="px-2 py-0.5 rounded bg-[#22c55e]/15 border border-[#22c55e]/35 text-[10px] font-mono font-semibold uppercase tracking-wider text-[#22c55e]"
                >
                  Observed Metrics
                </span>
                <span className="text-[11px] text-[#8a8f98]">
                  Live pulled account &amp; post counts · {PUBLIC_IG_PLAYS_NOTE}
                </span>
              </div>
            </div>
            <div
              className={`grid grid-cols-2 ${
                hasAggregateViews ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
              } gap-2.5`}
            >
            <div className="rounded-xl border border-white/[0.09] bg-[#08090a] p-3">
              <div className="flex items-center justify-between text-[11px] font-mono text-[#8a8f98]">
                <span>{t('igPulseFollowers')}</span>
                <Users className="w-3.5 h-3.5 text-[#8a8f98]" />
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span data-testid="ig-pulse-followers" className="text-xl font-bold text-[#f7f8f8] tabular-nums">
                  {fmtNum(snapshot.followersCount)}
                </span>
                {fmtDelta(snapshot.followersDelta) && (
                  <span className="text-[11px] font-mono text-[#22c55e]">
                    {fmtDelta(snapshot.followersDelta)}
                  </span>
                )}
              </div>
              <div className="text-[10px] text-[#8a8f98] mt-0.5 truncate">
                {snapshot.postsCount} {t('igPulseTotalPosts')} · {t('igPulseSynced')} {snapshot.dateKey}
              </div>
            </div>

            {hasAggregateViews && windowTotalViews !== null && (
              <div className="rounded-xl border border-white/[0.09] bg-[#08090a] p-3">
                <div className="flex items-center justify-between text-[11px] font-mono text-[#8a8f98]">
                  <span>{t('igPulseVerifiedViews')}</span>
                  <Eye className="w-3.5 h-3.5 text-[#8a8f98]" />
                </div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span data-testid="ig-pulse-views" className="text-xl font-bold text-[#f7f8f8] tabular-nums">
                    {fmtNum(windowTotalViews)}
                  </span>
                  {deltaMatchesActiveWindow && fmtDelta(snapshot.totalViewsDelta) && (
                    <span className="text-[11px] font-mono text-[#22c55e]">
                      {fmtDelta(snapshot.totalViewsDelta)} {t('igPulseToday')}
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-[#8a8f98] mt-0.5 leading-snug tabular-nums">
                  {`${verifiedReelsCount} ${t('igPulseVerifiedAcrossReels')} · ${timelineLabelMap[activeTimelineWindow]}${windowDateRange ? ` · ${windowDateRange}` : ''}`}
                </div>
              </div>
            )}

            <div className="rounded-xl border border-white/[0.09] bg-[#08090a] p-3">
              <div className="flex items-center justify-between text-[11px] font-mono text-[#8a8f98]">
                <span>{t('igPulseTotalLikes')}</span>
                <Heart className="w-3.5 h-3.5 text-[#8a8f98]" />
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span data-testid="ig-pulse-likes" className="text-xl font-bold text-[#f7f8f8] tabular-nums">
                  {fmtNum(windowMetrics?.totalLikes ?? snapshot.totalLikes)}
                </span>
                {deltaMatchesActiveWindow && fmtDelta(snapshot.totalLikesDelta) && (
                  <span className="text-[11px] font-mono text-[#22c55e]">
                    {fmtDelta(snapshot.totalLikesDelta)}
                  </span>
                )}
              </div>
              <div className="text-[10px] text-[#8a8f98] mt-0.5 tabular-nums">
                {fmtNum(windowMetrics?.totalComments ?? snapshot.totalComments)}{' '}
                {t('igPulseCommentsTracked')}
              </div>
            </div>

            <div className="rounded-xl border border-white/[0.09] bg-[#08090a] p-3">
              <div className="flex items-center justify-between text-[11px] font-mono text-[#8a8f98]">
                <span>{t('igPulseEngagement')}</span>
                <TrendingUp className="w-3.5 h-3.5 text-[#22c55e]" />
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span data-testid="ig-pulse-engagement" className="text-xl font-bold text-[#f7f8f8] tabular-nums">
                  {windowMetrics?.engagementRateDisplay ??
                    (snapshot.engagementAnomalous ? '—' : `${snapshot.avgEngagementRate}%`)}
                </span>
              </div>
              <div className="text-[10px] text-[#8a8f98] mt-0.5">
                <a
                  href={snapshot.profileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[#d0d6e0] hover:text-[#f7f8f8] hover:underline"
                >
                  {t('igPulseOpenProfile')} @{snapshot.username}{' '}
                  <ExternalLink className="w-2.5 h-2.5" />
                </a>
              </div>
            </div>
            </div>
          </div>
          </div>
          )}

          {/* Windowed Reels Strip with Inline Real MP4 Playback + Baseline Multipliers */}
          {snapshot.recentPosts.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3
                  data-testid="ig-pulse-tracked-heading"
                  className="text-xs font-mono uppercase tracking-wider text-[#8FA5B2] flex flex-wrap items-center gap-1.5"
                >
                  <Film className="w-3.5 h-3.5 text-pink-400" />
                  <span className="tabular-nums">
                    {t('igPulseTrackedReels')} ({displayedPosts.length})
                  </span>
                  <span className="text-[11px] font-sans font-medium normal-case text-[#2BB3C0] tabular-nums">
                    · {timelineLabelMap[activeTimelineWindow]}
                    {windowDateRange ? ` · ${windowDateRange}` : ''}
                  </span>
                  {displayedPosts.some(
                    (p) => p.isVideo && p.enrichmentStatus === 'pending' && p.viewCount === null
                  ) && (
                    <span className="inline-flex items-center gap-1.5 text-[11px] normal-case text-[#2BB3C0] ml-1.5">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      Pulling real Reel views via Bright Data (~45–90s)...
                    </span>
                  )}
                </h3>
                <span className="text-[11px] text-[#6E8693]">{t('igPulseClickPlay')}</span>
              </div>

              {displayedPosts.length === 0 ? (
                <div
                  data-testid="ig-pulse-empty-window"
                  className="rounded-xl border border-dashed border-[#24353F] bg-[#080E13] px-4 py-5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#9BB0BC]"
                >
                  <span>
                    No synced posts match{' '}
                    <strong className="text-white">{timelineLabelMap[activeTimelineWindow]}</strong>{' '}
                    ({snapshot.recentPosts.length} synced total).
                  </span>
                  <button
                    type="button"
                    onClick={() => handleSelectTimelineWindow('30d')}
                    className="min-h-[34px] px-3 py-1.5 rounded-lg border border-[#2BB3C0]/45 bg-[#2BB3C0]/15 text-[#9CF2FA] font-semibold hover:bg-[#2BB3C0]/25 cursor-pointer"
                  >
                    Switch to {t('igPulseTimeline30d')}
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                  {displayedPosts.map((post) => {
                  const isPlaying = playingShortcode === post.shortcode && Boolean(post.videoUrl);
                  const isEditingViews = editingViewsShortcode === post.shortcode;
                  const vDelta = fmtDelta(post.viewDelta);
                  const baseline = baselineByShortcode.get(post.shortcode) || null;
                  return (
                    <div
                      key={post.shortcode}
                      className="rounded-xl border border-white/[0.09] bg-[#08090a] overflow-hidden flex flex-col"
                    >
                      <div className="relative aspect-[9/16] bg-black overflow-hidden">
                        {isPlaying ? (
                          <video
                            src={post.videoUrl}
                            poster={getProxiedImageUrl(post.thumbnailUrl) || post.thumbnailUrl || undefined}
                            controls
                            autoPlay
                            playsInline
                            loop
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <>
                            {post.thumbnailUrl ? (
                              <img
                                src={getProxiedImageUrl(post.thumbnailUrl) || post.thumbnailUrl}
                                alt={post.title}
                                loading="lazy"
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-[#556B77]">
                                <Film className="w-6 h-6" />
                              </div>
                            )}
                            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent flex flex-col justify-between p-2">
                              <div className="flex items-center justify-between gap-1">
                                {baseline && baseline.multiplier !== null ? (
                                  <span
                                    data-testid={`mobile-pulse-baseline-${post.shortcode}`}
                                    className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold tabular-nums border ${
                                      baseline.status === 'above'
                                        ? 'bg-[#22c55e]/20 border-[#22c55e]/45 text-[#86efac]'
                                        : 'bg-black/75 border-white/15 text-[#d0d6e0]'
                                    }`}
                                  >
                                    {baseline.badgeLabel}
                                  </span>
                                ) : (post.takenAt > 0 ? post.takenAt >= sevenDaysAgoSec : post.isPastWeek) ? (
                                  <span className="px-1.5 py-0.5 rounded bg-[#22c55e]/20 border border-[#22c55e]/40 text-[9px] font-mono text-[#86efac] tabular-nums">
                                    7D
                                  </span>
                                ) : null}
                                <span className="ml-auto px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-mono text-white/90 whitespace-nowrap tabular-nums">
                                  {post.publishedLabel || formatTakenAtLabel(post.takenAt)}
                                </span>
                              </div>
                              <div className="flex items-center justify-center">
                                {post.videoUrl ? (
                                  <button
                                    type="button"
                                    aria-label={`Play ${post.title} inline`}
                                    onClick={() => setPlayingShortcode(post.shortcode)}
                                    className="w-11 h-11 rounded-full bg-black/75 border border-white/25 hover:border-white/50 text-white flex items-center justify-center cursor-pointer hover:scale-105 transition-transform"
                                  >
                                    <Play className="w-4 h-4 fill-current ml-0.5" />
                                  </button>
                                ) : (
                                  <a
                                    href={post.url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="w-11 h-11 rounded-full bg-black/75 border border-white/30 text-white flex items-center justify-center"
                                  >
                                    <ExternalLink className="w-4 h-4" />
                                  </a>
                                )}
                              </div>
                              <div className="space-y-0.5">
                                <div className="text-[10px] font-semibold text-white line-clamp-2 leading-tight">
                                  {post.title}
                                </div>
                              </div>
                            </div>
                          </>
                        )}
                      </div>

                      {isEditingViews ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            commitViewsEdit(post.shortcode);
                          }}
                          className="p-1.5 border-t border-[#24353F] bg-[#0C141A] flex items-center gap-1"
                        >
                          <input
                            type="text"
                            autoFocus
                            data-testid={`ig-post-views-input-${post.shortcode}`}
                            value={viewsDraftInput}
                            onChange={(e) => setViewsDraftInput(e.target.value)}
                            placeholder={t('igPulseRealViewsPlaceholder')}
                            className="w-full min-w-0 min-h-[44px] sm:min-h-0 sm:h-7 px-2 py-1 text-base sm:text-[11px] font-mono text-white bg-[#070B0E] border border-[#2BB3C0] rounded focus:outline-none"
                          />
                          <button
                            type="submit"
                            aria-label={t('igPulseSaveViews')}
                            className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-6 sm:w-6 inline-flex items-center justify-center rounded bg-[#ffffff] text-[#08090a] cursor-pointer shrink-0"
                          >
                            <Check className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                          </button>
                          <button
                            type="button"
                            aria-label={t('igPulseCancelViews')}
                            onClick={() => setEditingViewsShortcode(null)}
                            className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-6 sm:w-6 inline-flex items-center justify-center rounded bg-[#15222A] text-[#9BB0BC] cursor-pointer shrink-0"
                          >
                            <X className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                          </button>
                        </form>
                      ) : (
                        <div
                          data-testid={`ig-post-footer-${post.shortcode}`}
                          className="px-2 py-1.5 text-[10px] font-mono text-[#9CB0BC] flex items-center justify-between gap-1 border-t border-[#18252E]"
                        >
                          {typeof post.viewCount === 'number' && post.viewCount > 0 ? (
                            <button
                              type="button"
                              data-testid={`ig-post-views-${post.shortcode}`}
                              onClick={() =>
                                onUpdatePostVerifiedViews
                                  ? openViewsEditor(post.shortcode, post.viewCount)
                                  : undefined
                              }
                              className="inline-flex items-center gap-0.5 text-white font-semibold hover:text-[#F28C28] transition-colors cursor-pointer"
                              title={
                                post.viewSource === 'scrapecreators_api'
                                  ? `${post.viewCount.toLocaleString()} — ${PUBLIC_IG_PLAYS_NOTE}`
                                  : post.viewSource === 'brightdata_api' || post.viewSource === 'apify_residential_proxy'
                                    ? `${post.viewCount.toLocaleString()} — Enriched via Bright Data Instagram Scraper${post.views_updated_at || post.viewsFetchedAt ? ` · updated ${new Date((post.views_updated_at || post.viewsFetchedAt)!).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}`
                                    : post.viewSource === 'user_verified'
                                      ? `${post.viewCount.toLocaleString()} — ${t('igPulseUserVerifiedTip')}`
                                      : `${post.viewCount.toLocaleString()} — ${t('igPulseIgPlayVerifiedTip')}`
                              }
                            >
                              <Eye className="w-3 h-3 text-[#F28C28]" />
                              {fmtNum(post.viewCount)}
                              {vDelta && <span className="text-emerald-400 text-[9px]">({vDelta})</span>}
                              {onUpdatePostVerifiedViews && (
                                <Edit3 className="w-2.5 h-2.5 text-[#6E8693] ml-0.5" />
                              )}
                            </button>
                          ) : (
                            <span className="text-[10px] font-mono text-[#6E8693]">
                              {post.isVideo ? 'Reel' : t('igPulsePhotoLabel')}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1.5 shrink-0">
                            <span className="inline-flex items-center gap-0.5">
                              <Heart className="w-2.5 h-2.5 text-pink-400" />
                              {fmtNum(post.likeCount)}
                            </span>
                            <span className="inline-flex items-center gap-0.5">
                              <MessageCircle className="w-2.5 h-2.5 text-[#2BB3C0]" />
                              {fmtNum(post.commentCount)}
                            </span>
                          </span>
                        </div>
                      )}
                      <div className="px-2 pb-2 pt-1 border-t border-white/[0.06]">
                        <button
                          type="button"
                          data-testid={`mobile-pulse-make-another-${post.shortcode}`}
                          onClick={() => handleMakeAnother(post, baseline?.multiplier ?? null)}
                          className="w-full min-h-[44px] px-2 rounded-lg bg-[#191a1f] hover:bg-[#ffffff] text-[#f7f8f8] hover:text-[#08090a] border border-white/[0.1] text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                        >
                          <span>Make Another</span>
                          <ArrowRight className="w-3 h-3 shrink-0" />
                        </button>
                      </div>
                    </div>
                  );
                })}
                </div>
              )}
            </div>
          )}

          {/* AI Hypotheses: Weekly Synthesis + Actionable Reminders & Strategy Board Suggestions */}
          {analysis && (
            <div
              data-testid="ig-pulse-ai-hypotheses-section"
              className="space-y-2.5 pt-2 border-t border-[#18252E]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2">
                  <span
                    data-testid="ig-pulse-ai-hypotheses-badge"
                    className="px-2 py-0.5 rounded bg-[#2BB3C0]/15 border border-[#2BB3C0]/45 text-[10px] font-mono font-semibold uppercase tracking-wider text-[#7DE3ED]"
                  >
                    AI Hypotheses
                  </span>
                  <span className="text-[11px] text-[#7E96A3]">
                    Data-backed hypotheses inferred from observed metrics above (no unmeasured reach or retention claims)
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Left: Weekly Executive Summary + Calendar Reminders */}
              <div className="lg:col-span-5 rounded-xl border border-[#1E2E37] bg-[#080E13] p-3.5 space-y-3">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] font-mono uppercase tracking-wider text-[#2BB3C0] flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span>{t('igPulseWeeklyBrief')}</span>
                    </div>
                    {analysis.analyzedTimelineWindow &&
                      analysis.analyzedTimelineWindow !== activeTimelineWindow && (
                        <button
                          type="button"
                          data-testid="ig-pulse-reanalyze-btn"
                          disabled={isSyncing}
                          onClick={() => void onSyncNow()}
                          className="min-h-[28px] px-2.5 py-1 rounded-lg border border-[#2BB3C0]/45 bg-[#2BB3C0]/10 hover:bg-[#2BB3C0]/20 text-[11px] font-semibold text-[#9CF2FA] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          {t('igPulseReanalyzeWindow')} {timelineLabelMap[activeTimelineWindow]}
                        </button>
                      )}
                  </div>
                  <p className="text-xs text-[#E3EDF1] leading-relaxed">
                    {analysis.executiveSummary}
                  </p>
                  {(analysis.weeklyPatterns || []).length > 0 && (
                    <ul className="space-y-1 pt-1">
                      {(analysis.weeklyPatterns || []).map((pat, i) => (
                        <li key={i} className="text-[11px] text-[#9EB2BE] flex items-start gap-1.5">
                          <span className="text-[#F28C28] font-bold">•</span>
                          <span>{pat}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="pt-2.5 border-t border-[#18252E] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-[#F28C28]">
                      {t('igPulseReminders')} ({(analysis.reminders || []).length})
                    </span>
                    {unscheduledReminders.length > 0 && (
                      <button
                        type="button"
                        data-testid="ig-pulse-schedule-all-btn"
                        onClick={() => onScheduleAllReminders(unscheduledReminders)}
                        className="px-2 py-1 rounded-lg bg-[#F28C28]/15 border border-[#F28C28]/40 text-[#F28C28] hover:bg-[#F28C28]/25 text-[10px] font-semibold cursor-pointer"
                      >
                        {t('igPulseScheduleAll')} ({unscheduledReminders.length})
                      </button>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    {(analysis.reminders || []).map((rem) => {
                      const done = scheduledSet.has(rem.id);
                      return (
                        <div
                          key={rem.id}
                          className="rounded-lg border border-[#1B2A33] bg-[#0C141A] p-2.5 flex items-start justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-[10px] font-mono text-[#7EA0B0]">
                              <span>{rem.dateKey}</span>
                              <span>·</span>
                              <span className="uppercase text-[#2BB3C0]">{rem.category}</span>
                            </div>
                            <div className="text-xs font-semibold text-[#F1F5F6] mt-0.5">
                              {rem.title}
                            </div>
                            <p className="text-[11px] text-[#8FA5B2] mt-0.5 line-clamp-2">
                              {rem.notes}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={done}
                            onClick={() => onScheduleReminder(rem)}
                            className={`shrink-0 min-h-[44px] sm:min-h-[38px] px-3 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                              done
                                ? 'bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 cursor-default'
                                : 'bg-[#12222B] hover:bg-[#19303D] border border-[#2A4250] text-[#E6F1F5]'
                            }`}
                          >
                            {done ? (
                              <Check className="w-3 h-3" />
                            ) : (
                              <CalendarPlus className="w-3 h-3 text-[#F28C28]" />
                            )}
                            {done ? t('igPulseScheduled') : t('igPulseSchedule')}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Right: Strategy Board Creative Suggestions */}
              <div className="lg:col-span-7 rounded-xl border border-[#1E2E37] bg-[#080E13] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-mono uppercase tracking-wider text-[#F28C28]">
                      {t('igPulseBoardSuggestions')} ({(analysis.boardSuggestions || []).length})
                    </div>
                    <p className="text-[11px] text-[#7E96A3]">
                      {t('igPulseBoardSuggestionsDesc')}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {undroppedSuggestions.length > 0 && (
                      <button
                        type="button"
                        data-testid="ig-pulse-drop-all-btn"
                        onClick={() => onDropAllSuggestionsToBoard(undroppedSuggestions)}
                        className="min-h-[44px] sm:min-h-[38px] px-3 py-1.5 rounded-lg bg-[#ffffff] hover:bg-[#e7e9ee] text-[#08090a] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Send className="w-3 h-3" />
                        {t('igPulseDropAll')} ({undroppedSuggestions.length})
                      </button>
                    )}
                    {onOpenBoardTab && (
                      <button
                        type="button"
                        onClick={onOpenBoardTab}
                        className="min-h-[44px] sm:min-h-[38px] px-2.5 py-1.5 rounded-lg border border-[#24353F] text-[11px] font-medium text-[#D6E3E8] hover:border-[#2BB3C0] cursor-pointer"
                      >
                        {t('igPulseOpenBoard')}
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {(analysis.boardSuggestions || []).map((sug) => {
                    const dropped = droppedSet.has(sug.id);
                    return (
                      <div
                        key={sug.id}
                        className="rounded-xl border border-[#1C2C35] bg-[#0C141A] p-3 flex flex-col justify-between gap-2"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-1 text-[10px] font-mono text-[#2BB3C0]">
                            <span className="truncate">{sug.targetGroup}</span>
                          </div>
                          <h4 className="text-xs font-bold text-[#F1F5F6] leading-snug">
                            {sug.title}
                          </h4>
                          {sug.hook && (
                            <p className="text-[11px] text-[#F2C98A] italic leading-snug">
                              &ldquo;{sug.hook}&rdquo;
                            </p>
                          )}
                          <p className="text-[11px] text-[#9BB0BC] leading-relaxed line-clamp-3">
                            {sug.content}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={dropped}
                          onClick={() => onDropSuggestionToBoard(sug)}
                          className={`w-full min-h-[38px] px-2.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                            dropped
                              ? 'bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 cursor-default'
                              : 'bg-[#12222B] hover:bg-[#1A313E] border border-[#2A4250] text-[#F1F5F6]'
                          }`}
                        >
                          {dropped ? (
                            <>
                              <Check className="w-3.5 h-3.5" /> {t('igPulseDropped')}
                            </>
                          ) : (
                            <>
                              <Send className="w-3 h-3 text-[#F28C28]" /> {t('igPulseDropAndWire')}
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
              </div>
            </div>
          )}
        </>
        );
      })()}
    </section>
  );
};
