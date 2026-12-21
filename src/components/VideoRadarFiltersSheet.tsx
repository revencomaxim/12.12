import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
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
import {
  normalizeNicheKey,
  type GlobalCreatorItem,
  type RadarTasteSummary,
  type ReelsFeedTabOption,
} from '../types/reelsFeed';
import {
  getVideoRadarFormatMeta,
  VIDEO_RADAR_FORMATS,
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

export interface VideoRadarFiltersSheetProps {
  isOpen: boolean;
  liveSnapshot: VideoRadarFilterSnapshot;
  canonicalProfileNiche: string;
  effectiveTargetLanguage?: string;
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
  const [draft, setDraft] = useState<VideoRadarFilterSnapshot>(liveSnapshot);
  const [isEntered, setIsEntered] = useState<boolean>(false);
  const [dragOffsetY, setDragOffsetY] = useState<number>(0);
  const [isDragging, setIsDragging] = useState<boolean>(false);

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
        aria-label="Radar Filters"
        style={{
          backgroundColor: `rgba(11, 14, 17, ${(0.78 * backdropAlpha).toFixed(3)})`,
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
          className={`w-full md:max-w-2xl max-h-[82dvh] md:max-h-[86dvh] flex flex-col rounded-t-3xl md:rounded-2xl border border-[#222B35] bg-[#13181E] text-[#F3F5F7] shadow-[0_-16px_48px_rgba(0,0,0,0.72)] md:shadow-[0_24px_60px_rgba(0,0,0,0.65)] overflow-hidden transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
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
            className="shrink-0 border-b border-[#222B35] touch-none select-none"
          >
            <div className="flex justify-center pt-2.5 pb-1 md:hidden" aria-hidden="true">
              <span className="w-10 h-1.5 rounded-full bg-white/25" />
            </div>

            <div className="flex items-center justify-between gap-2 px-5 py-2.5 md:py-3.5">
              <div className="flex items-center gap-2 min-w-0">
                <SlidersHorizontal className="w-4 h-4 text-[#E89D3C] shrink-0" />
                <h3 className="font-title text-[15px] font-semibold text-[#F3F5F7] whitespace-nowrap">
                  Radar Filters
                </h3>
                {draftActiveCount > 0 && (
                  <span
                    data-testid="videoradar-sheet-active-count"
                    className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[#E89D3C] text-[#0B0E11] tabular-nums leading-none"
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
                    className="inline-flex items-center gap-1 min-h-[44px] md:min-h-[36px] px-2.5 rounded-[8px] text-[11px] font-semibold text-[#E89D3C] hover:bg-[#E89D3C]/10 cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset Filters</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="videoradar-filters-close-btn"
                  onClick={dismissWithAnimation}
                  aria-label="Close filters"
                  className="flex items-center justify-center min-h-[44px] min-w-[44px] rounded-xl text-[#8D99A6] hover:bg-[#0B0E11] hover:text-[#F3F5F7] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Scrollable Filter Controls Body */}
          <div
            ref={bodyRef}
            onTouchStart={(e) => handleTouchStart(e, false)}
            onTouchMove={handleTouchMoveBody}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={handleTouchEnd}
            className="flex-1 overflow-y-auto overscroll-contain px-5 pt-4 pb-24 sm:pb-8 space-y-5"
          >
            {/* Active Creator DNA Niche & Language Auto-Filter Status */}
            <div
              data-testid="videoradar-sheet-context-banner"
              className="rounded-xl border border-[#222B35] bg-[#0B0E11] px-3.5 py-2.5 flex flex-col gap-2 min-w-0"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="w-3.5 h-3.5 text-[#E89D3C] shrink-0" />
                <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#8D99A6] shrink-0">
                  DNA Niche
                </span>
                <span
                  data-testid="videoradar-sheet-dna-niche-badge"
                  className="font-body text-[12px] font-semibold text-[#F3F5F7] truncate min-w-0"
                >
                  {activeDnaNicheSubtitle ||
                    draft.activeNicheLabel ||
                    canonicalProfileNiche ||
                    'DNA-tailored creators & fresh breakout videos'}
                </span>
              </div>
              <div className="flex items-center gap-2 min-w-0 pt-1.5 border-t border-white/[0.06]">
                <Globe className="w-3.5 h-3.5 text-[#E89D3C] shrink-0" />
                <span
                  data-testid="videoradar-sheet-language-badge"
                  className="font-mono text-[11px] text-[#CBE7EC] truncate min-w-0"
                >
                  Language: {effectiveTargetLanguage} (Auto-Filtered)
                </span>
              </div>
            </div>

            {/* 1. Radar Scope (My Niche | Adjacent Craft) */}
            {activeTab === 'all' && (
              <div>
                <span className="block font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#8D99A6] mb-2">
                  RADAR SCOPE
                </span>
                <div
                  role="tablist"
                  aria-label="Radar Scope"
                  className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0B0E11] border border-[#222B35]"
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
                        className={`min-h-[44px] md:min-h-[40px] px-3 py-1.5 rounded-[9px] font-body text-[12px] font-semibold transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#123138] border border-[#E89D3C]/60 text-[#F8FAFC]'
                            : 'border border-transparent text-[#8D99A6] hover:text-[#F3F5F7]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 2. Video Format Chips (All Formats + All 11 Formats) */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="inline-flex items-center gap-1.5 font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#8D99A6]">
                  <Film className="w-3.5 h-3.5 text-[#E89D3C]" />
                  <span>VIDEO FORMAT</span>
                </span>
                {draft.selectedFormat !== 'all' && (
                  <button
                    type="button"
                    onClick={() => handleSelectFormat('all')}
                    className="inline-flex items-center min-h-[44px] md:min-h-0 px-2 text-[11px] font-medium text-[#E89D3C] hover:underline cursor-pointer"
                  >
                    Clear format
                  </button>
                )}
              </div>
              <div
                data-testid="videoradar-sheet-format-grid"
                role="group"
                aria-label="Filter by video format"
                className="flex flex-wrap gap-1.5"
              >
                <button
                  type="button"
                  data-testid="videoradar-sheet-format-all"
                  aria-pressed={draft.selectedFormat === 'all'}
                  onClick={() => handleSelectFormat('all')}
                  className={`min-h-[44px] md:min-h-[36px] px-3 py-1.5 rounded-[8px] border font-body text-[12px] font-medium transition-colors cursor-pointer ${
                    draft.selectedFormat === 'all'
                      ? 'bg-[#E89D3C] border-[#E89D3C] text-[#0B0E11] font-semibold'
                      : 'bg-[#0B0E11] border-[#222B35] text-[#A1A1AA] hover:text-[#F3F5F7]'
                  }`}
                >
                  All Formats
                </button>
                {VIDEO_RADAR_FORMATS.map((fmt) => {
                  const isSelected = draft.selectedFormat === fmt.id;
                  return (
                    <button
                      key={fmt.id}
                      type="button"
                      data-testid={`videoradar-sheet-format-${fmt.id}`}
                      aria-pressed={isSelected}
                      onClick={() => handleSelectFormat(fmt.id)}
                      className={`min-h-[44px] md:min-h-[36px] px-3 py-1.5 rounded-[8px] border font-body text-[12px] font-medium transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#E89D3C] border-[#E89D3C] text-[#0B0E11] font-semibold'
                          : 'bg-[#0B0E11] border-[#222B35] text-[#A1A1AA] hover:text-[#F3F5F7]'
                      }`}
                    >
                      {fmt.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. Feed Memory Summary & Clear Memory */}
            {tasteSignalCount > 0 && (
              <div
                data-testid="videoradar-sheet-taste-section"
                className="rounded-xl border border-[#1D4D57]/80 bg-[#0F2429]/75 p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#123138] border border-[#1D4D57] font-mono text-[11px] font-medium text-[#F3F5F7] shrink-0">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#E89D3C]" />
                      <span>Feed Memory · {tasteSignalCount}</span>
                    </span>
                  </div>
                  <button
                    type="button"
                    data-testid="videoradar-sheet-reset-taste-btn"
                    disabled={isResettingTaste}
                    onClick={() => void onResetTaste()}
                    className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[34px] px-3 rounded-[8px] border border-[#E89D3C]/50 bg-[#E89D3C]/12 hover:bg-[#E89D3C] text-[#FDE3C2] hover:text-[#0B0E11] font-body text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-60 shrink-0"
                  >
                    {isResettingTaste ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <RotateCcw className="w-3 h-3" />
                    )}
                    <span>{isResettingTaste ? 'Clearing...' : 'Clear Memory'}</span>
                  </button>
                </div>

                {tasteSummary.topFormats.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#8D99A6] mr-1">
                      Formats:
                    </span>
                    {tasteSummary.topFormats.map((fmt) => (
                      <span
                        key={fmt}
                        className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#13181E] border border-[#2A3542] font-mono text-[10px] text-[#F3F5F7]"
                      >
                        {getVideoRadarFormatMeta(fmt)?.shortLabel || fmt}
                      </span>
                    ))}
                  </div>
                )}

                {(tasteSummary.topAngles.length > 0 || tasteSummary.topClusters.length > 0) && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#8D99A6] mr-1">
                      Angles:
                    </span>
                    {[...tasteSummary.topAngles, ...tasteSummary.topClusters]
                      .filter((v, idx, arr) => arr.indexOf(v) === idx)
                      .slice(0, 5)
                      .map((item) => (
                        <span
                          key={item}
                          className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#123138]/90 border border-[#1D4D57] font-mono text-[10px] text-[#CBE7EC]"
                        >
                          {item}
                        </span>
                      ))}
                  </div>
                )}
              </div>
            )}

            {/* 4. Minimum Views Threshold */}
            <div>
              <span className="block font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#8D99A6] mb-2">
                MINIMUM VIEWS
              </span>
              <div
                data-testid="videoradar-quality-pills"
                className="grid grid-cols-5 gap-1.5"
                role="group"
                aria-label="Minimum view floor"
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
                      className={`min-h-[44px] md:min-h-[38px] py-2 rounded-[7px] border font-mono text-[12px] font-medium tabular-nums transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#123138] border-[#E89D3C] text-[#F3F5F7]'
                          : 'bg-[#0B0E11] border-[#222B35] text-[#8D99A6] hover:text-[#F3F5F7]'
                      }`}
                    >
                      {pill.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 5. Sort Order + Immediate Mix / Fresh Batch Actions */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <span className="font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#8D99A6]">
                  SORT ORDER
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="videoradar-shuffle-btn"
                    onClick={() => {
                      onClose();
                      onShuffleFreshMix();
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[32px] px-3 md:px-2.5 py-1 rounded-md bg-[#0B0E11] border border-[#222B35] hover:border-[#E89D3C] text-[11px] font-medium text-[#F3F5F7] cursor-pointer"
                  >
                    <Shuffle className="w-3 h-3 text-[#E89D3C]" />
                    <span>Shuffle Mix</span>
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
                      className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[32px] px-3 md:px-2.5 py-1 rounded-md bg-[#0B0E11] border border-[#E89D3C]/45 hover:bg-[#E89D3C]/12 text-[11px] font-semibold text-[#FDE3C2] disabled:opacity-50 cursor-pointer"
                    >
                      {isBatchingMore ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3 h-3 text-[#E89D3C]" />
                      )}
                      <span>Batch New</span>
                    </button>
                  )}
                </div>
              </div>
              <div
                data-testid="videoradar-sort-pills"
                className="flex flex-wrap gap-1.5"
                role="group"
                aria-label="Feed sort order"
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
                          ? 'bg-[#123138] border-[#E89D3C] text-[#F3F5F7]'
                          : 'bg-[#0B0E11] border-[#222B35] text-[#8D99A6] hover:text-[#F3F5F7]'
                      }`}
                    >
                      {opt.value === 'fresh_mix' && (
                        <Sparkles className="w-3 h-3 text-[#E89D3C]" />
                      )}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
              {draft.sortBy === 'fresh_mix' &&
                activeMode === 'feed' &&
                typeof unseenRemaining === 'number' && (
                  <p
                    data-testid="videoradar-unseen-badge"
                    className="mt-1.5 font-mono text-[11px] text-[#38B27A] tabular-nums"
                  >
                    {unseenRemaining} unseen videos ready in your library
                  </p>
                )}
            </div>

            {/* 6. Topic / Niche Selector */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#8D99A6]">
                  TOPIC / NICHE
                </span>
                <button
                  type="button"
                  data-testid="videoradar-new-topic-btn"
                  onClick={() => {
                    onClose();
                    onOpenNewTopicModal();
                  }}
                  className="inline-flex items-center gap-1 min-h-[44px] md:min-h-[32px] px-3 md:px-2.5 py-1 rounded-md bg-[#0B0E11] border border-[#222B35] hover:border-[#E89D3C] text-[11px] font-medium text-[#E89D3C] cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>New Topic</span>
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
                      ? 'bg-[#123138] border-[#1D4D57] text-[#F3F5F7]'
                      : 'bg-[#0B0E11] border-[#222B35] text-[#8D99A6] hover:text-[#F3F5F7]'
                  }`}
                >
                  <History className="w-3 h-3" />
                  <span>All Library Niches</span>
                  {!draft.activeNicheLabel.trim() && (
                    <Check className="w-3 h-3 text-[#38B27A]" />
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
                          ? 'bg-[#123138] border-[#1D4D57] text-[#F3F5F7]'
                          : 'bg-[#0B0E11] border-[#222B35] text-[#8D99A6]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({ ...prev, activeNicheLabel: topic.label }))
                        }
                        className="inline-flex items-center min-h-[44px] md:min-h-0 hover:text-[#F3F5F7] cursor-pointer truncate max-w-[160px]"
                      >
                        {topic.label}
                      </button>
                      <span className="font-mono text-[10px] text-[#8D99A6]">{topic.batches}b</span>
                      {!isPrimary && (
                        <button
                          type="button"
                          onClick={() => void onSetPrimaryNiche(topic.label)}
                          title="Set as primary niche"
                          className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 px-2 md:px-1 py-0.5 rounded bg-[#13181E] border border-[#222B35] hover:border-[#E89D3C] text-[10px] md:text-[9px] text-[#8D99A6] hover:text-[#F3F5F7] cursor-pointer"
                        >
                          Primary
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
                        aria-label={`Remove ${topic.label}`}
                        className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 p-1 md:p-0.5 text-[#8D99A6] hover:text-[#E04F4F] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5 md:w-3 md:h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 7. Search Scope */}
            <div>
              <span className="block font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#8D99A6] mb-2">
                SEARCH SCOPE
              </span>
              <div
                className="flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label="Search scope"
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
                          ? 'bg-[#123138] border-[#E89D3C] text-[#F3F5F7]'
                          : 'bg-[#0B0E11] border-[#222B35] text-[#8D99A6] hover:text-[#F3F5F7]'
                      }`}
                    >
                      {s.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 8. Precision Numeric & Recency Filters */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2 border-t border-[#222B35]">
              <div>
                <label className="block font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#8D99A6] mb-1.5">
                  CAPTION / TITLE KEYWORD
                </label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#8D99A6]" />
                  <input
                    type="text"
                    value={draft.keywordInput}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, keywordInput: e.target.value }))
                    }
                    placeholder="Search captions & titles"
                    className="w-full min-h-[44px] md:min-h-[38px] rounded-[7px] border border-[#222B35] bg-[#0B0E11] pl-8 pr-2.5 py-2 text-base sm:text-[12px] text-[#F3F5F7] placeholder:text-[#8D99A6] focus:border-[#E89D3C] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#8D99A6] mb-1.5">
                  POSTED WITHIN
                </label>
                <ObsidianSelect
                  ariaLabel="Posted Within"
                  size="sm"
                  className="min-h-[44px] md:min-h-[34px]"
                  value={draft.postedWithinDays === '' ? '' : String(draft.postedWithinDays)}
                  onChange={(nextVal) =>
                    setDraft((prev) => ({
                      ...prev,
                      postedWithinDays: nextVal ? Number(nextVal) : '',
                    }))
                  }
                  options={POSTED_WITHIN_OPTIONS.map((opt) => ({
                    value: opt.days === '' ? '' : String(opt.days),
                    label: opt.label,
                  }))}
                />
              </div>

              <div>
                <label className="block font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#8D99A6] mb-1.5">
                  OUTLIER RANGE (X)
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
                    placeholder="Min (2)"
                    className="w-full min-h-[44px] md:min-h-[38px] rounded-[7px] border border-[#222B35] bg-[#0B0E11] px-2.5 py-2 text-base sm:text-[12px] font-mono text-[#F3F5F7] placeholder:text-[#8D99A6] focus:border-[#E89D3C] focus:outline-none"
                  />
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={draft.maxOutlier}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, maxOutlier: e.target.value }))
                    }
                    placeholder="Max"
                    className="w-full min-h-[44px] md:min-h-[38px] rounded-[7px] border border-[#222B35] bg-[#0B0E11] px-2.5 py-2 text-base sm:text-[12px] font-mono text-[#F3F5F7] placeholder:text-[#8D99A6] focus:border-[#E89D3C] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#8D99A6] mb-1.5">
                  ENGAGEMENT %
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
                    placeholder="Min %"
                    className="w-full min-h-[44px] md:min-h-[38px] rounded-[7px] border border-[#222B35] bg-[#0B0E11] px-2.5 py-2 text-base sm:text-[12px] font-mono text-[#F3F5F7] placeholder:text-[#8D99A6] focus:border-[#E89D3C] focus:outline-none"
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
                    placeholder="Max %"
                    className="w-full min-h-[44px] md:min-h-[38px] rounded-[7px] border border-[#222B35] bg-[#0B0E11] px-2.5 py-2 text-base sm:text-[12px] font-mono text-[#F3F5F7] placeholder:text-[#8D99A6] focus:border-[#E89D3C] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* 9. Channels Filter Chips */}
            {displayedCreators.length > 0 && (
              <div className="pt-2 border-t border-[#222B35]">
                <span className="block font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#8D99A6] mb-2">
                  CHANNELS ({displayedCreators.length})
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
                            ? 'bg-[#123138] border-[#E89D3C] text-[#F3F5F7]'
                            : 'bg-[#0B0E11] border-[#222B35] text-[#8D99A6]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleDraftChannel(c.handle)}
                          className="inline-flex items-center min-h-[44px] md:min-h-0 px-1 hover:text-[#F3F5F7] cursor-pointer"
                        >
                          @{c.handle}
                        </button>
                        {c.is_tracked && (
                          <button
                            type="button"
                            onClick={(e) => void onUntrackChannel(e, c.handle)}
                            aria-label={`Untrack @${c.handle}`}
                            className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 text-[#8D99A6] hover:text-[#E04F4F] cursor-pointer"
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

            {/* 10. Quick Import & Maintenance Tools */}
            <div className="pt-2 border-t border-[#222B35] flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAddUrlModal();
                }}
                className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[38px] px-3 py-2 rounded-[7px] bg-[#0B0E11] border border-[#222B35] hover:border-[#E89D3C] text-[12px] font-medium text-[#F3F5F7] cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5 text-[#E89D3C]" />
                <span>+ Add Reel URL</span>
              </button>

              {missingCoverCount > 0 && (
                <button
                  type="button"
                  onClick={() => void onRepairMissingCovers()}
                  disabled={isRepairingCovers}
                  className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[38px] px-3 py-2 rounded-[7px] bg-[#0B0E11] border border-[#222B35] hover:border-[#1D4D57] text-[12px] font-medium text-[#8D99A6] hover:text-[#F3F5F7] disabled:opacity-50 cursor-pointer"
                >
                  {isRepairingCovers ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E89D3C]" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>Repair {missingCoverCount} Covers</span>
                </button>
              )}
            </div>
          </div>

          {/* Sticky Bottom Action Bar: Continue Watching (no changes) OR Reset + Apply Filters */}
          <div className="flex items-center justify-between gap-3 px-5 py-3.5 pb-[max(1.25rem,env(safe-area-inset-bottom))] border-t border-[#222B35] bg-[#0B0E11]/95 shrink-0">
            {hasDraftChanges ? (
              <>
                <button
                  type="button"
                  data-testid="videoradar-filters-reset-btn"
                  onClick={handleResetDraftToDefaults}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl border border-[#222B35] bg-[#13181E] text-[12px] font-medium text-[#A1A1AA] hover:text-[#F3F5F7] cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
                <button
                  type="button"
                  data-testid="videoradar-filters-apply-btn"
                  onClick={handlePrimaryCtaClick}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center min-h-[44px] px-6 py-2 rounded-xl bg-[#E89D3C] text-[#0B0E11] text-[13px] font-semibold hover:opacity-90 active:scale-[0.99] transition-all cursor-pointer whitespace-nowrap"
                >
                  Apply Filters
                </button>
              </>
            ) : (
              <button
                type="button"
                data-testid="videoradar-filters-continue-btn"
                onClick={handlePrimaryCtaClick}
                className="w-full inline-flex items-center justify-center min-h-[44px] px-5 py-2 rounded-xl border border-[#222B35] bg-[#1A212B] hover:border-[#E89D3C]/50 text-[#F3F5F7] text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                Continue Watching
              </button>
            )}
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
};
