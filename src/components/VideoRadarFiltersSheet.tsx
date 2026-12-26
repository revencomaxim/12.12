import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Film,
  Globe,
  History,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { ObsidianSelect } from './ObsidianSelect';
import { OverlayPortal } from './OverlayPortal';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { getUiLanguageMeta } from '../i18n/supportedLanguages';
import { getLocalizedNicheLabel } from '../i18n/nicheLabels';
import {
  normalizeNicheKey,
  type GlobalCreatorItem,
  type RadarTasteSummary,
  type ReelsFeedTabOption,
} from '../types/reelsFeed';
import {
  getVideoRadarFormatMeta,
  VIDEO_RADAR_FORMATS,
  getLocalizedVideoRadarFormats,
  type VideoRadarFormatFilter,
} from '../utils/videoRadarFormats';
import type { VideoRadarMode } from '../utils/videoRadarStateUtils';
import {
  computeSheetBackdropOpacity,
  evaluateSwipeMinimizeMove,
  lockWorkspaceBackgroundScroll,
  shouldCommitSwipeMinimize,
} from '../utils/videoDetailsSheetUtils';
import {
  areVideoRadarFiltersEqual,
  countActiveVideoRadarFilters,
  createDefaultVideoRadarFilterSnapshot,
  hasNonDefaultVideoRadarFilters,
  POSTED_WITHIN_OPTIONS,
  QUALITY_VIEW_PILL_OPTIONS,
  RADAR_SCOPE_OPTIONS,
  SORT_OPTIONS,
  UNIVERSAL_SEARCH_SCOPES,
  type VideoRadarFilterSnapshot,
} from '../utils/videoRadarFilterDraftUtils';

export interface SavedRadarTopicSummary {
  label: string;
  key: string;
  batches: number;
  usedQueries?: string[];
}

export type RadarLanguageModeOption = 'smart_mix' | 'strict' | 'all';

export interface VideoRadarFiltersSheetProps {
  isOpen: boolean;
  liveSnapshot: VideoRadarFilterSnapshot;
  canonicalProfileNiche: string;
  effectiveTargetLanguage?: string;
  languageMode?: RadarLanguageModeOption;
  localShareTarget?: number;
  nativeLanguageLabel?: string;
  onSelectLanguageMode?: (mode: RadarLanguageModeOption, targetLanguage: string) => void;
  activeDnaNicheSubtitle?: string;
  savedTopics: ReadonlyArray<SavedRadarTopicSummary>;
  primaryNicheLabel?: string;
  displayedCreators: ReadonlyArray<GlobalCreatorItem>;
  trackedHandlesSet?: Set<string>;
  tasteSignalCount: number;
  tasteSummary: RadarTasteSummary;
  isResettingTaste: boolean;
  isBatchingMore: boolean;
  activeMode: VideoRadarMode;
  activeTab: ReelsFeedTabOption;
  unseenRemaining: number | null;
  missingCoverCount: number;
  isRepairingCovers: boolean;
  onClose: () => void;
  onApplyFilters: (nextSnapshot: VideoRadarFilterSnapshot) => void;
  onResetTaste: () => Promise<void>;
  onShuffleFreshMix: () => void;
  onBatchNewVideos: () => Promise<void>;
  onOpenNewTopicModal: () => void;
  onSetPrimaryNiche: (label: string) => Promise<void>;
  onRemoveSavedTopic: (topicKey: string) => void;
  onUntrackChannel: (e: React.MouseEvent, handle: string) => Promise<void>;
  onOpenAddUrlModal: () => void;
  onRepairMissingCovers: () => Promise<void>;
}

const SHEET_EXIT_DURATION_MS = 180;

export const VideoRadarFiltersSheet: React.FC<VideoRadarFiltersSheetProps> = ({
  isOpen,
  liveSnapshot,
  canonicalProfileNiche,
  effectiveTargetLanguage = 'English',
  languageMode = 'strict',
  localShareTarget = 0.35,
  nativeLanguageLabel,
  onSelectLanguageMode,
  activeDnaNicheSubtitle,
  savedTopics,
  primaryNicheLabel = '',
  displayedCreators,
  tasteSignalCount,
  tasteSummary,
  isResettingTaste,
  isBatchingMore,
  activeMode,
  activeTab,
  unseenRemaining,
  missingCoverCount,
  isRepairingCovers,
  onClose,
  onApplyFilters,
  onResetTaste,
  onShuffleFreshMix,
  onBatchNewVideos,
  onOpenNewTopicModal,
  onSetPrimaryNiche,
  onRemoveSavedTopic,
  onUntrackChannel,
  onOpenAddUrlModal,
  onRepairMissingCovers,
}) => {
  useRequireNamespace('explore');
  const { language: uiLanguage, t } = useLanguage();
  const uiLangMeta = getUiLanguageMeta(uiLanguage);
  const resolvedNativeLabel = nativeLanguageLabel || uiLangMeta.nativeName;
  const resolvedLocalRadarLabel =
    uiLanguage !== 'en'
      ? uiLangMeta.radarLanguageLabel
      : effectiveTargetLanguage && effectiveTargetLanguage !== 'English' && effectiveTargetLanguage !== 'All Languages'
        ? effectiveTargetLanguage
        : 'English';
  const hasNonEnglishOption = resolvedLocalRadarLabel !== 'English';
  const mixPercent = Math.round(localShareTarget * 100);
  const [draft, setDraft] = useState<VideoRadarFilterSnapshot>(liveSnapshot);
  const [expandedGroups, setExpandedGroups] = useState<{
    primary: boolean;
    formatNiche: boolean;
    metrics: boolean;
    tools: boolean;
  }>({
    primary: true,
    formatNiche: false,
    metrics: false,
    tools: false,
  });
  const [isEntered, setIsEntered] = useState<boolean>(false);
  const [dragOffsetY, setDragOffsetY] = useState<number>(0);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const toggleAccordionGroup = useCallback(
    (groupId: 'primary' | 'formatNiche' | 'metrics' | 'tools') => {
      setExpandedGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
    },
    []
  );

  const bodyRef = useRef<HTMLDivElement | null>(null);
  const headerSwipeRef = useRef<HTMLDivElement | null>(null);
  const touchStartRef = useRef<{
    y: number;
    x: number;
    atMs: number;
    fromHandle: boolean;
  } | null>(null);
  const dragStateRef = useRef<{ offsetY: number; dragging: boolean }>({
    offsetY: 0,
    dragging: false,
  });
  const closingTimerRef = useRef<number | null>(null);
  const isClosingRef = useRef<boolean>(false);

  const clearClosingTimer = useCallback(() => {
    if (closingTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(closingTimerRef.current);
      closingTimerRef.current = null;
    }
  }, []);

  // Snapshot live filter state on open and manage smooth slide-up entry
  useEffect(() => {
    clearClosingTimer();
    isClosingRef.current = false;
    if (!isOpen) {
      setIsEntered(false);
      setDragOffsetY(0);
      setIsDragging(false);
      dragStateRef.current = { offsetY: 0, dragging: false };
      return;
    }
    setDraft(liveSnapshot);
    setExpandedGroups({
      primary: true,
      formatNiche: false,
      metrics: false,
      tools: false,
    });
    setDragOffsetY(0);
    setIsDragging(false);
    dragStateRef.current = { offsetY: 0, dragging: false };
    if (typeof window === 'undefined') {
      setIsEntered(true);
      return;
    }
    const raf = window.requestAnimationFrame(() => {
      setIsEntered(true);
    });
    return () => {
      window.cancelAnimationFrame(raf);
      clearClosingTimer();
    };
  }, [isOpen, liveSnapshot, clearClosingTimer]);

  const dismissWithAnimation = useCallback(() => {
    if (isClosingRef.current) return;
    isClosingRef.current = true;
    setIsDragging(false);
    setDragOffsetY(0);
    dragStateRef.current = { offsetY: 0, dragging: false };
    setIsEntered(false);
    clearClosingTimer();
    if (typeof window === 'undefined') {
      onClose();
      return;
    }
    closingTimerRef.current = window.setTimeout(() => {
      closingTimerRef.current = null;
      isClosingRef.current = false;
      onClose();
    }, SHEET_EXIT_DURATION_MS);
  }, [clearClosingTimer, onClose]);

  // Strict background scroll lock (restores exact scrollTop BEFORE re-enabling scroll-snap) + Escape key
  useEffect(() => {
    if (!isOpen) return;
    const unlock = lockWorkspaceBackgroundScroll();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        dismissWithAnimation();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      unlock();
    };
  }, [isOpen, dismissWithAnimation]);

  // Non-passive touchmove while swiping down on drag handle / header so browser doesn't bounce
  useEffect(() => {
    const headerEl = headerSwipeRef.current;
    if (!isOpen || !headerEl) return;

    const handleTouchMoveNative = (e: TouchEvent) => {
      const start = touchStartRef.current;
      if (!start || e.touches.length === 0) return;
      const touch = e.touches[0];
      const res = evaluateSwipeMinimizeMove({
        startY: start.y,
        startX: start.x,
        currentY: touch.clientY,
        currentX: touch.clientX,
        startedFromHandle: start.fromHandle,
        bodyScrollTop: bodyRef.current?.scrollTop ?? 0,
        isDragging: dragStateRef.current.dragging,
      });
      if (res.shouldPreventDefault && e.cancelable) {
        e.preventDefault();
      }
      dragStateRef.current = { offsetY: res.offsetY, dragging: res.isDragging };
      if (res.isDragging) {
        setIsDragging(true);
        setDragOffsetY(res.offsetY);
      }
    };

    headerEl.addEventListener('touchmove', handleTouchMoveNative, { passive: false });
    return () => {
      headerEl.removeEventListener('touchmove', handleTouchMoveNative);
    };
  }, [isOpen]);

  const handleTouchStart = useCallback((e: React.TouchEvent, fromHandle: boolean) => {
    if (e.touches.length === 0 || isClosingRef.current) return;
    const touch = e.touches[0];
    touchStartRef.current = {
      y: touch.clientY,
      x: touch.clientX,
      atMs: Date.now(),
      fromHandle,
    };
    dragStateRef.current = { offsetY: 0, dragging: false };
  }, []);

  const handleTouchMoveBody = useCallback((e: React.TouchEvent) => {
    const start = touchStartRef.current;
    if (!start || e.touches.length === 0 || isClosingRef.current) return;
    const touch = e.touches[0];
    const res = evaluateSwipeMinimizeMove({
      startY: start.y,
      startX: start.x,
      currentY: touch.clientY,
      currentX: touch.clientX,
      startedFromHandle: false,
      bodyScrollTop: bodyRef.current?.scrollTop ?? 0,
      isDragging: dragStateRef.current.dragging,
    });
    dragStateRef.current = { offsetY: res.offsetY, dragging: res.isDragging };
    if (res.isDragging) {
      setIsDragging(true);
      setDragOffsetY(res.offsetY);
    }
  }, []);

  const handleTouchEnd = useCallback(() => {
    const start = touchStartRef.current;
    const { offsetY, dragging } = dragStateRef.current;
    touchStartRef.current = null;
    dragStateRef.current = { offsetY: 0, dragging: false };
    if (!dragging || !start) {
      setIsDragging(false);
      setDragOffsetY(0);
      return;
    }
    const elapsedMs = Date.now() - start.atMs;
    if (shouldCommitSwipeMinimize(offsetY, elapsedMs)) {
      dismissWithAnimation();
    } else {
      setIsDragging(false);
      setDragOffsetY(0);
    }
  }, [dismissWithAnimation]);

  const hasDraftChanges = useMemo(
    () => !areVideoRadarFiltersEqual(draft, liveSnapshot),
    [draft, liveSnapshot]
  );

  const draftActiveCount = useMemo(
    () =>
      countActiveVideoRadarFilters(draft, canonicalProfileNiche, {
        includeFormat: true,
      }),
    [draft, canonicalProfileNiche]
  );

  const draftHasNonDefault = useMemo(
    () => hasNonDefaultVideoRadarFilters(draft, canonicalProfileNiche),
    [draft, canonicalProfileNiche]
  );

  const primaryActiveCount = useMemo(() => {
    let count = 0;
    if (draft.sortBy !== 'fresh_mix') count += 1;
    if (draft.postedWithinDays !== '') count += 1;
    if (activeTab === 'all' && draft.radarScope !== 'my_niche') count += 1;
    return count;
  }, [draft.sortBy, draft.postedWithinDays, draft.radarScope, activeTab]);

  const formatNicheActiveCount = useMemo(() => {
    let count = 0;
    if (draft.selectedFormat !== 'all') count += 1;
    if (
      normalizeNicheKey(draft.activeNicheLabel) !== normalizeNicheKey(canonicalProfileNiche)
    ) {
      count += 1;
    }
    count += draft.selectedChannels.length;
    return count;
  }, [
    draft.selectedFormat,
    draft.activeNicheLabel,
    draft.selectedChannels.length,
    canonicalProfileNiche,
  ]);

  const metricsActiveCount = useMemo(() => {
    let count = 0;
    if (draft.minViews.trim()) count += 1;
    if (draft.universalScope !== 'auto') count += 1;
    if (draft.keywordInput.trim()) count += 1;
    if (draft.minOutlier.trim() || draft.maxOutlier.trim()) count += 1;
    if (draft.minEngagement.trim() || draft.maxEngagement.trim()) count += 1;
    return count;
  }, [
    draft.minViews,
    draft.universalScope,
    draft.keywordInput,
    draft.minOutlier,
    draft.maxOutlier,
    draft.minEngagement,
    draft.maxEngagement,
  ]);

  const toolsBadgeCount = tasteSignalCount > 0 ? tasteSignalCount : missingCoverCount > 0 ? missingCoverCount : 0;

  const handleResetDraftToDefaults = useCallback(() => {
    setDraft(createDefaultVideoRadarFilterSnapshot(canonicalProfileNiche));
  }, [canonicalProfileNiche]);

  const handleSelectFormat = useCallback((fmtId: VideoRadarFormatFilter) => {
    setDraft((prev) => ({
      ...prev,
      selectedFormat:
        fmtId === 'all' ? 'all' : prev.selectedFormat === fmtId ? 'all' : fmtId,
    }));
  }, []);

  const toggleDraftChannel = useCallback((handle: string) => {
    const lower = handle.trim().toLowerCase();
    if (!lower) return;
    setDraft((prev) => ({
      ...prev,
      selectedChannels: prev.selectedChannels.includes(lower)
        ? prev.selectedChannels.filter((item) => item !== lower)
        : [...prev.selectedChannels, lower],
    }));
  }, []);

  const handlePrimaryCtaClick = useCallback(() => {
    if (hasDraftChanges) {
      clearClosingTimer();
      isClosingRef.current = false;
      onApplyFilters(draft);
      return;
    }
    dismissWithAnimation();
  }, [hasDraftChanges, clearClosingTimer, onApplyFilters, draft, dismissWithAnimation]);

  if (!isOpen) return null;

  const backdropAlpha = dragOffsetY > 0 ? computeSheetBackdropOpacity(dragOffsetY) : isEntered ? 1 : 0;

  return (
    <OverlayPortal
      tier="MODAL_DIALOG"
      overlayId="videoradar-filters-sheet"
      onForceClose={dismissWithAnimation}
    >
      <div
        data-modal-portal="true"
        data-testid="videoradar-filters-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={t('explore:videoRadarFilters.radarFilters')}
        style={{
          backgroundColor: `rgba(8, 9, 10, ${(0.8 * backdropAlpha).toFixed(3)})`,
          transition: isDragging ? 'none' : 'background-color 180ms ease-out',
        }}
        className="fixed inset-0 flex items-end md:items-center justify-center backdrop-blur-sm pt-[max(env(safe-area-inset-top),16px)] md:p-4"
        onClick={dismissWithAnimation}
      >
        <div
          data-testid="videoradar-filters-sheet-surface"
          onClick={(e) => e.stopPropagation()}
          style={
            dragOffsetY > 0
              ? {
                  transform: `translateY(${Math.round(dragOffsetY)}px)`,
                  transition: 'none',
                }
              : undefined
          }
          className={`w-full md:max-w-2xl max-h-[82dvh] md:max-h-[86dvh] flex flex-col rounded-t-3xl md:rounded-2xl border border-white/[0.1] bg-[#111215] text-[#f7f8f8] shadow-[0_-16px_48px_rgba(0,0,0,0.72)] md:shadow-[0_24px_60px_rgba(0,0,0,0.65)] overflow-hidden transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            isEntered
              ? 'translate-y-0 opacity-100 md:scale-100'
              : 'translate-y-full md:translate-y-4 opacity-0 md:scale-[0.98]'
          }`}
        >
          {/* Swipeable Grab Handle + Compact Single-Row Header */}
          <div
            ref={headerSwipeRef}
            onTouchStart={(e) => handleTouchStart(e, true)}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={handleTouchEnd}
            className="shrink-0 border-b border-white/[0.09] touch-none select-none"
          >
            <div className="flex justify-center pt-2.5 pb-1 md:hidden" aria-hidden="true">
              <span className="w-10 h-1.5 rounded-full bg-white/20" />
            </div>

            <div className="flex items-center justify-between gap-2 px-5 py-2.5 md:py-3.5">
              <div className="flex items-center gap-2 min-w-0">
                <SlidersHorizontal className="w-4 h-4 text-[#d0d6e0] shrink-0" />
                <h3 className="font-title text-[15px] font-semibold tracking-[-0.02em] text-[#f7f8f8] whitespace-nowrap">{t('explore:videoRadarFilters.radarFilters')}{' '}</h3>
                {draftActiveCount > 0 && (
                  <span
                    data-testid="videoradar-sheet-active-count"
                    className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[#ffffff] text-[#08090a] tabular-nums leading-none"
                  >
                    {draftActiveCount}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {draftHasNonDefault && (
                  <button
                    type="button"
                    data-testid="videoradar-sheet-header-reset-btn"
                    onClick={handleResetDraftToDefaults}
                    className="inline-flex items-center gap-1 min-h-[44px] md:min-h-[36px] px-2.5 rounded-[8px] text-[11px] font-semibold text-[#d0d6e0] hover:bg-[#191a1f] hover:text-[#f7f8f8] cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>{t('explore:videoRadarFilters.resetFilters')}</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="videoradar-filters-close-btn"
                  onClick={dismissWithAnimation}
                  aria-label={t('explore:videoRadarFilters.closeFilters')}
                  className="flex items-center justify-center min-h-[44px] min-w-[44px] rounded-xl text-[#8a8f98] hover:bg-[#191a1f] hover:text-[#f7f8f8] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Scrollable Filter Controls Body — Progressive-Disclosure Accordions */}
          <div
            ref={bodyRef}
            onTouchStart={(e) => handleTouchStart(e, false)}
            onTouchMove={handleTouchMoveBody}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={handleTouchEnd}
            className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-5 pt-3.5 pb-24 sm:pb-6 space-y-2.5"
          >
            {/* Accordion Group 1 (Expanded by Default): Sort, Language & Timeframe */}
            <section
              data-testid="videoradar-accordion-group-primary"
              className="rounded-xl border border-[#191a1f] bg-[#08090a] overflow-hidden"
            >
              <button
                type="button"
                data-testid="videoradar-accordion-toggle-primary"
                aria-expanded={expandedGroups.primary}
                onClick={() => toggleAccordionGroup('primary')}
                className="w-full flex items-center justify-between gap-2 px-3.5 min-h-[44px] py-2.5 text-left hover:bg-[#111215] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Globe className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" />
                  <span className="font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#f7f8f8] truncate">
                    {t('explore:videoRadarFilters.groups.primary')}
                  </span>
                  {primaryActiveCount > 0 && (
                    <span
                      data-testid="videoradar-accordion-badge-primary"
                      className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[#ffffff] text-[#08090a] tabular-nums leading-none shrink-0"
                    >
                      {primaryActiveCount}
                    </span>
                  )}
                </div>
                <ChevronDown
                  className={`w-4 h-4 text-[#8a8f98] shrink-0 transition-transform duration-150 ${
                    expandedGroups.primary ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {expandedGroups.primary && (
                <div
                  data-testid="videoradar-accordion-panel-primary"
                  className="px-3.5 pb-3.5 pt-2 border-t border-[#191a1f] space-y-4"
                >
                  {/* Active Creator DNA Niche & Language Auto-Filter Status */}
                  <div
                    data-testid="videoradar-sheet-context-banner"
                    className="rounded-lg border border-[#191a1f] bg-[#111215] px-3 py-2.5 flex flex-col gap-2 min-w-0"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Sparkles className="w-3.5 h-3.5 text-[#8b5cf6] shrink-0" />
                      <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#8a8f98] shrink-0">
                        {t('explore:videoRadarFilters.dnaNiche')}{' '}
                      </span>
                      <span
                        data-testid="videoradar-sheet-dna-niche-badge"
                        className="font-body text-[12px] font-semibold text-[#f7f8f8] truncate min-w-0"
                      >
                        {getLocalizedNicheLabel(
                          activeDnaNicheSubtitle ||
                            draft.activeNicheLabel ||
                            canonicalProfileNiche ||
                            '',
                          t
                        ) || t('explore:videoRadarFilters.dnaTailoredFallback')}
                      </span>
                    </div>
                    <div className="flex flex-col gap-2 min-w-0 pt-2 border-t border-[#191a1f]">
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <Globe className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" />
                          <span
                            data-testid="videoradar-sheet-language-badge"
                            className="font-mono text-[11px] text-[#f7f8f8] truncate min-w-0"
                          >
                            {t('radar.language.selectorTitle') !== 'radar.language.selectorTitle'
                              ? t('radar.language.selectorTitle')
                              : t('explore:auto.feedLanguageMix')}
                          </span>
                        </div>
                        <span className="font-mono text-[10px] text-[#8a8f98] shrink-0">
                          {languageMode === 'smart_mix'
                            ? t('explore:auto.global', { v1: resolvedNativeLabel, v2: mixPercent })
                            : languageMode === 'all'
                              ? t('explore:videoRadarFilters.allLanguages')
                              : effectiveTargetLanguage}
                        </span>
                      </div>
                      {onSelectLanguageMode && (
                        <div
                          role="group"
                          aria-label={t('explore:videoRadarFilters.videoradarLanguageMode')}
                          data-testid="videoradar-sheet-language-selector"
                          className="flex flex-wrap items-center gap-1.5"
                        >
                          {hasNonEnglishOption && (
                            <button
                              type="button"
                              data-testid="videoradar-lang-mode-smart-mix"
                              onClick={() => onSelectLanguageMode('smart_mix', resolvedLocalRadarLabel)}
                              className={`min-h-[44px] md:min-h-[34px] px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                                languageMode === 'smart_mix'
                                  ? 'bg-[#ffffff] text-[#08090a] border-[#ffffff]'
                                  : 'bg-[#191a1f] text-[#d0d6e0] border-white/[0.09] hover:border-white/[0.2] hover:text-[#f7f8f8]'
                              }`}
                            >
                              {t('explore:videoRadarFilters.smartMix')}
                              {mixPercent}% {resolvedNativeLabel}{' '}
                              {t('explore:videoRadarFilters.global')}{' '}
                            </button>
                          )}
                          {hasNonEnglishOption && (
                            <button
                              type="button"
                              data-testid="videoradar-lang-mode-native-only"
                              onClick={() => onSelectLanguageMode('strict', resolvedLocalRadarLabel)}
                              className={`min-h-[44px] md:min-h-[34px] px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                                languageMode === 'strict' && effectiveTargetLanguage === resolvedLocalRadarLabel
                                  ? 'bg-[#ffffff] text-[#08090a] border-[#ffffff]'
                                  : 'bg-[#191a1f] text-[#d0d6e0] border-white/[0.09] hover:border-white/[0.2] hover:text-[#f7f8f8]'
                              }`}
                            >
                              {t('explore:videoRadarFilters.langOnly', { language: resolvedNativeLabel })}
                            </button>
                          )}
                          <button
                            type="button"
                            data-testid="videoradar-lang-mode-english-only"
                            onClick={() => onSelectLanguageMode('strict', 'English')}
                            className={`min-h-[44px] md:min-h-[34px] px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                              languageMode === 'strict' && effectiveTargetLanguage === 'English'
                                ? 'bg-[#ffffff] text-[#08090a] border-[#ffffff]'
                                : 'bg-[#191a1f] text-[#d0d6e0] border-white/[0.09] hover:border-white/[0.2] hover:text-[#f7f8f8]'
                            }`}
                          >
                            {t('explore:videoRadarFilters.englishOnly')}{' '}
                          </button>
                          <button
                            type="button"
                            data-testid="videoradar-lang-mode-all"
                            onClick={() => onSelectLanguageMode('all', 'All Languages')}
                            className={`min-h-[44px] md:min-h-[34px] px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                              languageMode === 'all'
                                ? 'bg-[#ffffff] text-[#08090a] border-[#ffffff]'
                                : 'bg-[#191a1f] text-[#d0d6e0] border-white/[0.09] hover:border-white/[0.2] hover:text-[#f7f8f8]'
                            }`}
                          >
                            {t('explore:videoRadarFilters.allLanguages')}{' '}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Sort Order + Immediate Mix / Fresh Batch Actions */}
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                      <span className="font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#8a8f98]">
                        {t('explore:videoRadarFilters.sortOrder')}{' '}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          data-testid="videoradar-shuffle-btn"
                          onClick={() => {
                            onClose();
                            onShuffleFreshMix();
                          }}
                          className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[32px] px-3 md:px-2.5 py-1 rounded-md bg-[#191a1f] border border-white/[0.1] hover:border-white/[0.22] text-[11px] font-medium text-[#f7f8f8] cursor-pointer"
                        >
                          <Shuffle className="w-3 h-3 text-[#d0d6e0]" />
                          <span>{t('explore:videoRadarFilters.shuffleMix')}</span>
                        </button>
                        {activeTab !== 'vault' && (
                          <button
                            type="button"
                            data-testid="videoradar-sheet-batch-new-btn"
                            disabled={isBatchingMore}
                            onClick={() => {
                              onClose();
                              void onBatchNewVideos();
                            }}
                            className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[32px] px-3 md:px-2.5 py-1 rounded-md bg-[#191a1f] border border-white/[0.14] hover:border-white/[0.26] text-[11px] font-semibold text-[#f7f8f8] disabled:opacity-50 cursor-pointer"
                          >
                            {isBatchingMore ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <RefreshCw className="w-3 h-3 text-[#d0d6e0]" />
                            )}
                            <span>{t('explore:videoRadarFilters.batchNew')}</span>
                          </button>
                        )}
                      </div>
                    </div>
                    <div
                      data-testid="videoradar-sort-pills"
                      className="flex flex-wrap gap-1.5"
                      role="group"
                      aria-label={t('explore:videoRadarFilters.feedSortOrder')}
                    >
                      {SORT_OPTIONS.map((opt) => {
                        const isSelected = draft.sortBy === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            data-testid={`videoradar-sort-pill-${opt.value}`}
                            aria-pressed={isSelected}
                            onClick={() => setDraft((prev) => ({ ...prev, sortBy: opt.value }))}
                            className={`inline-flex items-center gap-1 min-h-[44px] md:min-h-[36px] px-3 py-1.5 rounded-[7px] border text-[12px] font-medium transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-[#ffffff] border-[#ffffff] text-[#08090a] font-semibold'
                                : 'bg-[#191a1f] border-white/[0.09] text-[#8a8f98] hover:text-[#f7f8f8] hover:border-white/[0.18]'
                            }`}
                          >
                            {opt.value === 'fresh_mix' && (
                              <Sparkles
                                className={`w-3 h-3 ${isSelected ? 'text-[#08090a]' : 'text-[#8a8f98]'}`}
                              />
                            )}
                            <span>{t(`explore:videoRadarFilters.sort.${opt.value}`)}</span>
                          </button>
                        );
                      })}
                    </div>
                    {draft.sortBy === 'fresh_mix' &&
                      activeMode === 'feed' &&
                      typeof unseenRemaining === 'number' && (
                        <p
                          data-testid="videoradar-unseen-badge"
                          className="mt-1.5 font-mono text-[11px] text-[#22c55e] tabular-nums"
                        >
                          {unseenRemaining}{' '}
                          {t('explore:videoRadarFilters.unseenVideosReadyInYourLibrary')}{' '}
                        </p>
                      )}
                  </div>

                  {/* Posted Within + Radar Scope (compact 2-col row on desktop) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#191a1f]">
                    <div>
                      <label className="block font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#8a8f98] mb-1.5">
                        {t('explore:videoRadarFilters.postedWithin')}{' '}
                      </label>
                      <ObsidianSelect
                        ariaLabel={t('explore:ariaLabels.postedWithin')}
                        size="sm"
                        className="min-h-[44px] md:min-h-[36px]"
                        value={draft.postedWithinDays === '' ? '' : String(draft.postedWithinDays)}
                        onChange={(nextVal) =>
                          setDraft((prev) => ({
                            ...prev,
                            postedWithinDays: nextVal ? Number(nextVal) : '',
                          }))
                        }
                        options={POSTED_WITHIN_OPTIONS.map((opt) => ({
                          value: opt.days === '' ? '' : String(opt.days),
                          label: t(
                            `explore:videoRadarFilters.postedWithinOptions.${opt.days === '' ? 'all' : String(opt.days)}`
                          ),
                        }))}
                      />
                    </div>

                    {activeTab === 'all' && (
                      <div>
                        <span className="block font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#8a8f98] mb-1.5">
                          {t('explore:videoRadarFilters.radarScope')}{' '}
                        </span>
                        <div
                          role="tablist"
                          aria-label={t('explore:videoRadarFilters.radarScope2')}
                          className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[#111215] border border-[#191a1f]"
                        >
                          {RADAR_SCOPE_OPTIONS.map((opt) => {
                            const isSelected = draft.radarScope === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                role="tab"
                                aria-selected={isSelected}
                                data-testid={`videoradar-sheet-scope-${opt.id}`}
                                onClick={() => setDraft((prev) => ({ ...prev, radarScope: opt.id }))}
                                className={`min-h-[44px] md:min-h-[34px] px-2.5 py-1 rounded-md font-body text-[12px] font-semibold transition-colors cursor-pointer ${
                                  isSelected
                                    ? 'bg-[#ffffff] text-[#08090a]'
                                    : 'text-[#8a8f98] hover:text-[#f7f8f8]'
                                }`}
                              >
                                {opt.id === 'my_niche'
                                  ? t('explore:auto.myNicheScope')
                                  : t('explore:auto.creativeInspoScope')}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* Accordion Group 2 (Collapsed by Default): Format, Niche & Channels */}
            <section
              data-testid="videoradar-accordion-group-formatNiche"
              className="rounded-xl border border-[#191a1f] bg-[#08090a] overflow-hidden"
            >
              <button
                type="button"
                data-testid="videoradar-accordion-toggle-formatNiche"
                aria-expanded={expandedGroups.formatNiche}
                onClick={() => toggleAccordionGroup('formatNiche')}
                className="w-full flex items-center justify-between gap-2 px-3.5 min-h-[44px] py-2.5 text-left hover:bg-[#111215] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Film className="w-3.5 h-3.5 text-[#8b5cf6] shrink-0" />
                  <span className="font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#f7f8f8] truncate">
                    {t('explore:videoRadarFilters.groups.formatNiche')}
                  </span>
                  {formatNicheActiveCount > 0 && (
                    <span
                      data-testid="videoradar-accordion-badge-formatNiche"
                      className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[#ffffff] text-[#08090a] tabular-nums leading-none shrink-0"
                    >
                      {formatNicheActiveCount}
                    </span>
                  )}
                </div>
                <ChevronDown
                  className={`w-4 h-4 text-[#8a8f98] shrink-0 transition-transform duration-150 ${
                    expandedGroups.formatNiche ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {expandedGroups.formatNiche && (
                <div
                  data-testid="videoradar-accordion-panel-formatNiche"
                  className="px-3.5 pb-3.5 pt-2.5 border-t border-[#191a1f] space-y-4"
                >
                  {/* Video Format Chips (All Formats + All 11 Formats) */}
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="inline-flex items-center gap-1.5 font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#8a8f98]">
                        <Film className="w-3.5 h-3.5 text-[#8a8f98]" />
                        <span>{t('explore:videoRadarFilters.videoFormat')}</span>
                      </span>
                      {draft.selectedFormat !== 'all' && (
                        <button
                          type="button"
                          onClick={() => handleSelectFormat('all')}
                          className="inline-flex items-center min-h-[44px] md:min-h-0 px-2 text-[11px] font-medium text-[#d0d6e0] hover:text-[#f7f8f8] hover:underline cursor-pointer"
                        >
                          {t('explore:videoRadarFilters.clearFormat')}{' '}
                        </button>
                      )}
                    </div>
                    <div
                      data-testid="videoradar-sheet-format-grid"
                      role="group"
                      aria-label={t('explore:videoRadarFilters.filterByVideoFormat')}
                      className="flex flex-wrap gap-1.5"
                    >
                      <button
                        type="button"
                        data-testid="videoradar-sheet-format-all"
                        aria-pressed={draft.selectedFormat === 'all'}
                        onClick={() => handleSelectFormat('all')}
                        className={`min-h-[44px] md:min-h-[34px] px-3 py-1.5 rounded-[8px] border font-body text-[12px] font-medium transition-colors cursor-pointer ${
                          draft.selectedFormat === 'all'
                            ? 'bg-[#ffffff] border-[#ffffff] text-[#08090a] font-semibold'
                            : 'bg-[#191a1f] border-white/[0.09] text-[#8a8f98] hover:text-[#f7f8f8] hover:border-white/[0.18]'
                        }`}
                      >
                        {t('explore:videoRadarFilters.allFormats')}{' '}
                      </button>
                      {getLocalizedVideoRadarFormats(t).map((fmt) => {
                        const isSelected = draft.selectedFormat === fmt.id;
                        return (
                          <button
                            key={fmt.id}
                            type="button"
                            data-testid={`videoradar-sheet-format-${fmt.id}`}
                            aria-pressed={isSelected}
                            onClick={() => handleSelectFormat(fmt.id)}
                            className={`min-h-[44px] md:min-h-[34px] px-3 py-1.5 rounded-[8px] border font-body text-[12px] font-medium transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-[#ffffff] border-[#ffffff] text-[#08090a] font-semibold'
                                : 'bg-[#191a1f] border-white/[0.09] text-[#8a8f98] hover:text-[#f7f8f8] hover:border-white/[0.18]'
                            }`}
                          >
                            {fmt.shortLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Topic / Niche Selector */}
                  <div className="pt-2 border-t border-[#191a1f]">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#8a8f98]">
                        {t('explore:videoRadarFilters.topicNiche')}{' '}
                      </span>
                      <button
                        type="button"
                        data-testid="videoradar-new-topic-btn"
                        onClick={() => {
                          onClose();
                          onOpenNewTopicModal();
                        }}
                        className="inline-flex items-center gap-1 min-h-[44px] md:min-h-[32px] px-3 md:px-2.5 py-1 rounded-md bg-[#191a1f] border border-white/[0.1] hover:border-white/[0.22] text-[11px] font-medium text-[#f7f8f8] cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        <span>{t('explore:videoRadarFilters.newTopic')}</span>
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            activeNicheLabel: canonicalProfileNiche,
                            radarScope: 'my_niche',
                          }))
                        }
                        className={`inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[34px] px-2.5 py-1.5 rounded-[7px] border text-[12px] font-medium transition-colors cursor-pointer ${
                          !draft.activeNicheLabel.trim()
                            ? 'bg-[#191a1f] border-white/[0.2] text-[#f7f8f8]'
                            : 'bg-[#111215] border-white/[0.09] text-[#8a8f98] hover:text-[#f7f8f8]'
                        }`}
                      >
                        <History className="w-3 h-3" />
                        <span>{t('explore:videoRadarFilters.allLibraryNiches')}</span>
                        {!draft.activeNicheLabel.trim() && (
                          <Check className="w-3 h-3 text-[#22c55e]" />
                        )}
                      </button>

                      {savedTopics.map((topic) => {
                        const isSelected = normalizeNicheKey(draft.activeNicheLabel) === topic.key;
                        const isPrimary = normalizeNicheKey(primaryNicheLabel) === topic.key;
                        return (
                          <div
                            key={topic.key}
                            className={`inline-flex items-center gap-1 rounded-[7px] border px-2.5 py-1 text-[12px] ${
                              isSelected
                                ? 'bg-[#191a1f] border-white/[0.2] text-[#f7f8f8]'
                                : 'bg-[#111215] border-white/[0.09] text-[#8a8f98]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setDraft((prev) => ({ ...prev, activeNicheLabel: topic.label }))
                              }
                              className="inline-flex items-center min-h-[44px] md:min-h-0 hover:text-[#f7f8f8] cursor-pointer truncate max-w-[160px]"
                            >
                              {getLocalizedNicheLabel(topic.label, t)}
                            </button>
                            <span className="font-mono text-[10px] text-[#8a8f98]">{topic.batches}b</span>
                            {!isPrimary && (
                              <button
                                type="button"
                                onClick={() => void onSetPrimaryNiche(topic.label)}
                                title={t('explore:videoRadarFilters.setAsPrimaryNiche')}
                                className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 px-2 md:px-1 py-0.5 rounded bg-[#08090a] border border-white/[0.1] hover:border-white/[0.24] text-[10px] md:text-[9px] text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer"
                              >
                                {t('explore:videoRadarFilters.primary')}{' '}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                onRemoveSavedTopic(topic.key);
                                if (normalizeNicheKey(draft.activeNicheLabel) === topic.key) {
                                  setDraft((prev) => ({ ...prev, activeNicheLabel: '' }));
                                }
                              }}
                              aria-label={t('explore:videoRadarFilters.removeTopic', {
                                topic: getLocalizedNicheLabel(topic.label, t),
                              })}
                              className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 p-1 md:p-0.5 text-[#8a8f98] hover:text-[#fb7185] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5 md:w-3 md:h-3" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Channels Filter Chips */}
                  {displayedCreators.length > 0 && (
                    <div className="pt-2 border-t border-[#191a1f]">
                      <span className="block font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#8a8f98] mb-2">
                        {t('explore:videoRadarFilters.channels')}
                        {displayedCreators.length})
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {displayedCreators.slice(0, 18).map((c) => {
                          const handleLower = c.handle.toLowerCase();
                          const selected = draft.selectedChannels.includes(handleLower);
                          return (
                            <span
                              key={c.handle}
                              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] ${
                                selected
                                  ? 'bg-[#ffffff] border-[#ffffff] text-[#08090a] font-semibold'
                                  : 'bg-[#191a1f] border-white/[0.09] text-[#8a8f98]'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => toggleDraftChannel(c.handle)}
                                className={`inline-flex items-center min-h-[44px] md:min-h-0 px-1 cursor-pointer ${
                                  selected ? 'text-[#08090a]' : 'hover:text-[#f7f8f8]'
                                }`}
                              >
                                @{c.handle}
                              </button>
                              {c.is_tracked && (
                                <button
                                  type="button"
                                  onClick={(e) => void onUntrackChannel(e, c.handle)}
                                  aria-label={t('explore:auto.untrack', { v1: c.handle })}
                                  className={`inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 cursor-pointer ${
                                    selected
                                      ? 'text-[#08090a]/70 hover:text-[#fb7185]'
                                      : 'text-[#8a8f98] hover:text-[#fb7185]'
                                  }`}
                                >
                                  <X className="w-3.5 h-3.5 md:w-2.5 md:h-2.5" />
                                </button>
                              )}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Accordion Group 3 (Collapsed by Default): Metrics & Keyword Search */}
            <section
              data-testid="videoradar-accordion-group-metrics"
              className="rounded-xl border border-[#191a1f] bg-[#08090a] overflow-hidden"
            >
              <button
                type="button"
                data-testid="videoradar-accordion-toggle-metrics"
                aria-expanded={expandedGroups.metrics}
                onClick={() => toggleAccordionGroup('metrics')}
                className="w-full flex items-center justify-between gap-2 px-3.5 min-h-[44px] py-2.5 text-left hover:bg-[#111215] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Search className="w-3.5 h-3.5 text-[#22c55e] shrink-0" />
                  <span className="font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#f7f8f8] truncate">
                    {t('explore:videoRadarFilters.groups.metrics')}
                  </span>
                  {metricsActiveCount > 0 && (
                    <span
                      data-testid="videoradar-accordion-badge-metrics"
                      className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[#ffffff] text-[#08090a] tabular-nums leading-none shrink-0"
                    >
                      {metricsActiveCount}
                    </span>
                  )}
                </div>
                <ChevronDown
                  className={`w-4 h-4 text-[#8a8f98] shrink-0 transition-transform duration-150 ${
                    expandedGroups.metrics ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {expandedGroups.metrics && (
                <div
                  data-testid="videoradar-accordion-panel-metrics"
                  className="px-3.5 pb-3.5 pt-2.5 border-t border-[#191a1f] space-y-4"
                >
                  {/* Minimum Views Threshold */}
                  <div>
                    <span className="block font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#8a8f98] mb-2">
                      {t('explore:videoRadarFilters.minimumViews')}{' '}
                    </span>
                    <div
                      data-testid="videoradar-quality-pills"
                      className="grid grid-cols-5 gap-1.5"
                      role="group"
                      aria-label={t('explore:videoRadarFilters.minimumViewFloor')}
                    >
                      {QUALITY_VIEW_PILL_OPTIONS.map((pill) => {
                        const isSelected = draft.minViews.trim() === pill.value;
                        return (
                          <button
                            key={pill.label}
                            type="button"
                            data-testid={`videoradar-quality-pill-${pill.label}`}
                            aria-pressed={isSelected}
                            onClick={() => setDraft((prev) => ({ ...prev, minViews: pill.value }))}
                            className={`min-h-[44px] md:min-h-[36px] py-1.5 rounded-[7px] border font-mono text-[12px] font-medium tabular-nums transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-[#ffffff] border-[#ffffff] text-[#08090a] font-semibold'
                                : 'bg-[#191a1f] border-white/[0.09] text-[#8a8f98] hover:text-[#f7f8f8] hover:border-white/[0.18]'
                            }`}
                          >
                            {pill.value === '' ? t('explore:videoRadarFilters.all') : pill.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Search Scope */}
                  <div>
                    <span className="block font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#8a8f98] mb-2">
                      {t('explore:videoRadarFilters.searchScope')}{' '}
                    </span>
                    <div
                      className="flex flex-wrap items-center gap-1.5"
                      role="group"
                      aria-label={t('explore:videoRadarFilters.searchScope2')}
                    >
                      {UNIVERSAL_SEARCH_SCOPES.map((s) => {
                        const isSelected = draft.universalScope === s.id;
                        return (
                          <button
                            key={s.id}
                            type="button"
                            data-testid={`videoradar-scope-pill-${s.id}`}
                            aria-pressed={isSelected}
                            onClick={() => setDraft((prev) => ({ ...prev, universalScope: s.id }))}
                            className={`min-h-[44px] md:min-h-[34px] px-3 md:px-2.5 py-1.5 rounded-[7px] border font-body text-[12px] font-medium transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-[#ffffff] border-[#ffffff] text-[#08090a] font-semibold'
                                : 'bg-[#191a1f] border-white/[0.09] text-[#8a8f98] hover:text-[#f7f8f8] hover:border-white/[0.18]'
                            }`}
                          >
                            {t(`explore:videoRadarFilters.searchScopeOpt.${s.id}`)}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Keyword + Outlier Range + Engagement */}
                  <div className="space-y-3 pt-2 border-t border-[#191a1f]">
                    <div>
                      <label className="block font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#8a8f98] mb-1.5">
                        {t('explore:videoRadarFilters.captionTitleKeyword')}{' '}
                      </label>
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#8a8f98]" />
                        <input
                          type="text"
                          value={draft.keywordInput}
                          onChange={(e) =>
                            setDraft((prev) => ({ ...prev, keywordInput: e.target.value }))
                          }
                          placeholder={t('explore:videoRadarFilters.searchCaptionsTitles')}
                          className="w-full min-h-[44px] md:min-h-[38px] rounded-[7px] border border-white/[0.1] bg-[#191a1f] pl-8 pr-2.5 py-2 text-base sm:text-[12px] text-[#f7f8f8] placeholder:text-[#8a8f98] focus:border-[#8b5cf6] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#8a8f98] mb-1.5">
                          {t('explore:videoRadarFilters.outlierRangeX')}{' '}
                        </label>
                        <div className="grid grid-cols-2 gap-1.5">
                          <input
                            type="number"
                            min="0"
                            step="0.5"
                            value={draft.minOutlier}
                            onChange={(e) =>
                              setDraft((prev) => ({ ...prev, minOutlier: e.target.value }))
                            }
                            placeholder={t('explore:videoRadarFilters.min2')}
                            className="w-full min-h-[44px] md:min-h-[38px] rounded-[7px] border border-white/[0.1] bg-[#191a1f] px-2.5 py-2 text-base sm:text-[12px] font-mono text-[#f7f8f8] placeholder:text-[#8a8f98] focus:border-[#8b5cf6] focus:outline-none"
                          />
                          <input
                            type="number"
                            min="0"
                            step="0.5"
                            value={draft.maxOutlier}
                            onChange={(e) =>
                              setDraft((prev) => ({ ...prev, maxOutlier: e.target.value }))
                            }
                            placeholder={t('explore:auto.maxPlaceholder')}
                            className="w-full min-h-[44px] md:min-h-[38px] rounded-[7px] border border-white/[0.1] bg-[#191a1f] px-2.5 py-2 text-base sm:text-[12px] font-mono text-[#f7f8f8] placeholder:text-[#8a8f98] focus:border-[#8b5cf6] focus:outline-none"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#8a8f98] mb-1.5">
                          {t('explore:videoRadarFilters.engagement')}{' '}
                        </label>
                        <div className="grid grid-cols-2 gap-1.5">
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="0.5"
                            value={draft.minEngagement}
                            onChange={(e) =>
                              setDraft((prev) => ({ ...prev, minEngagement: e.target.value }))
                            }
                            placeholder={t('explore:videoRadarFilters.min')}
                            className="w-full min-h-[44px] md:min-h-[38px] rounded-[7px] border border-white/[0.1] bg-[#191a1f] px-2.5 py-2 text-base sm:text-[12px] font-mono text-[#f7f8f8] placeholder:text-[#8a8f98] focus:border-[#8b5cf6] focus:outline-none"
                          />
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="0.5"
                            value={draft.maxEngagement}
                            onChange={(e) =>
                              setDraft((prev) => ({ ...prev, maxEngagement: e.target.value }))
                            }
                            placeholder={t('explore:videoRadarFilters.max')}
                            className="w-full min-h-[44px] md:min-h-[38px] rounded-[7px] border border-white/[0.1] bg-[#191a1f] px-2.5 py-2 text-base sm:text-[12px] font-mono text-[#f7f8f8] placeholder:text-[#8a8f98] focus:border-[#8b5cf6] focus:outline-none"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* Accordion Group 4 (Collapsed by Default): Feed Memory & Import */}
            <section
              data-testid="videoradar-accordion-group-tools"
              className="rounded-xl border border-[#191a1f] bg-[#08090a] overflow-hidden"
            >
              <button
                type="button"
                data-testid="videoradar-accordion-toggle-tools"
                aria-expanded={expandedGroups.tools}
                onClick={() => toggleAccordionGroup('tools')}
                className="w-full flex items-center justify-between gap-2 px-3.5 min-h-[44px] py-2.5 text-left hover:bg-[#111215] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Link2 className="w-3.5 h-3.5 text-[#d0d6e0] shrink-0" />
                  <span className="font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#f7f8f8] truncate">
                    {t('explore:videoRadarFilters.groups.tools')}
                  </span>
                  {toolsBadgeCount > 0 && (
                    <span
                      data-testid="videoradar-accordion-badge-tools"
                      className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-[#191a1f] border border-white/[0.12] text-[#d0d6e0] tabular-nums leading-none shrink-0"
                    >
                      {toolsBadgeCount}
                    </span>
                  )}
                </div>
                <ChevronDown
                  className={`w-4 h-4 text-[#8a8f98] shrink-0 transition-transform duration-150 ${
                    expandedGroups.tools ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {expandedGroups.tools && (
                <div
                  data-testid="videoradar-accordion-panel-tools"
                  className="px-3.5 pb-3.5 pt-2.5 border-t border-[#191a1f] space-y-3"
                >
                  {/* Feed Memory Summary & Clear Memory */}
                  {tasteSignalCount > 0 && (
                    <div
                      data-testid="videoradar-sheet-taste-section"
                      className="rounded-xl border border-[#191a1f] bg-[#111215] p-3 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#08090a] border border-white/[0.12] font-mono text-[11px] font-medium text-[#f7f8f8] shrink-0">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#22c55e]" />
                            <span>
                              {t('explore:videoRadarFilters.feedMemory')} {tasteSignalCount}
                            </span>
                          </span>
                        </div>
                        <button
                          type="button"
                          data-testid="videoradar-sheet-reset-taste-btn"
                          disabled={isResettingTaste}
                          onClick={() => void onResetTaste()}
                          className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[34px] px-3 rounded-[8px] border border-white/[0.14] bg-[#08090a] hover:border-white/[0.26] text-[#d0d6e0] hover:text-[#f7f8f8] font-body text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-60 shrink-0"
                        >
                          {isResettingTaste ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <RotateCcw className="w-3 h-3" />
                          )}
                          <span>
                            {isResettingTaste
                              ? t('explore:videoRadarFilters.clearing')
                              : t('explore:auto.clearMemory')}
                          </span>
                        </button>
                      </div>

                      {tasteSummary.topFormats.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#8a8f98] mr-1">
                            {t('explore:videoRadarFilters.formats')}{' '}
                          </span>
                          {tasteSummary.topFormats.map((fmt) => (
                            <span
                              key={fmt}
                              className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#08090a] border border-white/[0.1] font-mono text-[10px] text-[#f7f8f8]"
                            >
                              {getVideoRadarFormatMeta(fmt)?.shortLabel || fmt}
                            </span>
                          ))}
                        </div>
                      )}

                      {(tasteSummary.topAngles.length > 0 || tasteSummary.topClusters.length > 0) && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#8a8f98] mr-1">
                            {t('explore:videoRadarFilters.angles')}{' '}
                          </span>
                          {[...tasteSummary.topAngles, ...tasteSummary.topClusters]
                            .filter((v, idx, arr) => arr.indexOf(v) === idx)
                            .slice(0, 5)
                            .map((item) => (
                              <span
                                key={item}
                                className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#08090a] border border-white/[0.1] font-mono text-[10px] text-[#d0d6e0]"
                              >
                                {item}
                              </span>
                            ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Quick Import & Maintenance Tools */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenAddUrlModal();
                      }}
                      className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[38px] px-3 py-2 rounded-[7px] bg-[#191a1f] border border-white/[0.1] hover:border-white/[0.22] text-[12px] font-medium text-[#f7f8f8] cursor-pointer"
                    >
                      <Link2 className="w-3.5 h-3.5 text-[#d0d6e0]" />
                      <span>{t('explore:videoRadarFilters.addReelUrl')}</span>
                    </button>

                    {missingCoverCount > 0 && (
                      <button
                        type="button"
                        onClick={() => void onRepairMissingCovers()}
                        disabled={isRepairingCovers}
                        className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[38px] px-3 py-2 rounded-[7px] bg-[#191a1f] border border-white/[0.1] hover:border-white/[0.22] text-[12px] font-medium text-[#8a8f98] hover:text-[#f7f8f8] disabled:opacity-50 cursor-pointer"
                      >
                        {isRepairingCovers ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#8b5cf6]" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {t('explore:videoRadarFilters.repair')} {missingCoverCount}{' '}
                          {t('explore:videoRadarFilters.covers')}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* Sticky Bottom Action Bar: Continue Watching (no changes) OR Reset + Apply Filters */}
          <div className="flex items-center justify-between gap-3 px-5 py-3.5 pb-[max(1.25rem,env(safe-area-inset-bottom))] border-t border-white/[0.09] bg-[#08090a]/95 shrink-0">
            {hasDraftChanges ? (
              <>
                <button
                  type="button"
                  data-testid="videoradar-filters-reset-btn"
                  onClick={handleResetDraftToDefaults}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl border border-white/[0.1] bg-[#191a1f] text-[12px] font-medium text-[#d0d6e0] hover:border-white/[0.2] hover:text-[#f7f8f8] cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{t('explore:videoRadarFilters.reset')}</span>
                </button>
                <button
                  type="button"
                  data-testid="videoradar-filters-apply-btn"
                  onClick={handlePrimaryCtaClick}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center min-h-[44px] px-6 py-2 rounded-xl bg-[#ffffff] text-[#08090a] text-[13px] font-semibold hover:bg-[#e7e9ee] transition-colors cursor-pointer whitespace-nowrap"
                >{t('explore:videoRadarFilters.applyFilters')}{' '}</button>
              </>
            ) : (
              <button
                type="button"
                data-testid="videoradar-filters-continue-btn"
                onClick={handlePrimaryCtaClick}
                className="w-full inline-flex items-center justify-center min-h-[44px] px-5 py-2 rounded-xl border border-white/[0.12] bg-[#191a1f] hover:border-white/[0.24] text-[#f7f8f8] text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >{t('explore:videoRadarFilters.continueWatching')}{' '}</button>
            )}
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
};
