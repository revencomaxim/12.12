import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { LinkToAgentButton } from './LinkToAgentButton';
import { ReelDownloadMenu } from './ReelDownloadMenu';
import { updateLiveWorkspaceState } from '../utils/ecosystemBus';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  Brain,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Film,
  Loader2,
  MoreHorizontal,
  Play,
  RefreshCw,
  Sparkles,
  ThumbsUp,
  UserPlus,
  Wand2,
  X,
} from 'lucide-react';
import { aiFetch } from '../utils/aiClientUtils';
import { releaseMediaElement } from '../utils/mediaCleanupUtils';
import { getProxiedImageUrl } from '../utils/mediaProxy';
import { releasePrewarmForReel } from '../utils/videoPrewarmer';
import { useReelVideoPlayback } from '../hooks/useReelVideoPlayback';
import {
  loadCustomVaultHooks,
  loadSavedVaultHookIds,
  saveCustomVaultHooks,
  saveSavedVaultHookIds,
  type VaultHookItem,
} from '../data/vaultHookBank';
import {
  formatCompactMetric,
  formatEngagementPercent,
  formatOutlierMultiplier,
  formatRelativeReelAge,
  getSafeInstagramPermalink,
  getSafeR2MediaUrl,
  getSafeStreamProxyUrl,
  isStructuredBreakdownBeat,
  isTrendOnlyOutlier,
  normalizeReelAiBreakdown,
  type DissectReelPayload,
  type GlobalCreatorItem,
  type GlobalReelItem,
  type ReelAiBreakdown,
  type ReelAiBreakdownBeatEntry,
  type ReelWorkspaceTransferPayload,
} from '../types/reelsFeed';
import {
  clearMinimizedVideoDetails,
  minimizeVideoDetails,
  type VideoDetailsModalTab,
} from '../utils/minimizedVideoDetailsStore';
import {
  computeSheetBackdropOpacity,
  evaluateSwipeMinimizeMove,
  lockWorkspaceBackgroundScroll,
  shouldCommitSwipeMinimize,
} from '../utils/videoDetailsSheetUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface ReelNativePlayerModalProps {
  reel: GlobalReelItem | null;
  creator?: GlobalCreatorItem | null;
  isCreatorTracked?: boolean;
  onToggleTrackCreator?: (handle: string) => void;
  onClose: () => void;
  onReelUpdated?: (updated: GlobalReelItem) => void;
  onDissectIntoScript?: (payload: DissectReelPayload) => void;
  onSendToVideoAnalyzer?: (payload: ReelWorkspaceTransferPayload) => void;
  onSendToBoardAgent?: (payload: ReelWorkspaceTransferPayload) => void;
  onAddReelToBoard?: (reel: GlobalReelItem) => Promise<void> | void;
  onNavigatePrev?: () => void;
  onNavigateNext?: () => void;
  userId?: string;
  /** Internal restore props populated when reopening from MinimizedVideoDetailsHost */
  isRestoredHost?: boolean;
  initialTab?: VideoDetailsModalTab;
  initialScrollTop?: number;
  initialCachedAnalysis?: ReelAiBreakdown | null;
  isTrainedInBrain?: boolean;
  isTrainingBrain?: boolean;
  onTrainBrain?: (reel: GlobalReelItem) => Promise<void> | void;
  isMoreLikeThis?: boolean;
  isUpdatingMoreLikeThis?: boolean;
  onToggleMoreLikeThis?: (reel: GlobalReelItem) => Promise<void> | void;
  onShowToast?: (message: string) => void;
}

type ModalRightTab = VideoDetailsModalTab;

function renderBracketTokenFormula(formula: string): React.ReactNode {
  const parts = formula.split(/(\[[^\]]+\])/g);
  return parts.map((part, idx) => {
    if (part.startsWith('[') && part.endsWith(']') && part.length > 2) {
      return (
        <span
          key={idx}
          className="inline-block px-1.5 py-0.5 mx-0.5 rounded-[6px] bg-[#123138] border border-[#1D4D57] font-mono text-[11px] text-[#F3F5F7]"
        >
          {part}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function formatBeatSeconds(sec: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(sec) ? sec : 0));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${mins}:${rem < 10 ? `0${rem}` : rem}`;
}

function parseVisualBeatItem(
  beat: ReelAiBreakdownBeatEntry,
  index: number
): { timecode: string; label: string; text: string; cue: string; wordCountEst?: number } {
  if (isStructuredBreakdownBeat(beat)) {
    const timecode = `${formatBeatSeconds(beat.startSec)}–${formatBeatSeconds(beat.endSec)}`;
    return {
      timecode,
      label: beat.label || `Beat ${index + 1}`,
      text: beat.purpose || '',
      cue: beat.hookOrTransitionCue || '',
      wordCountEst: beat.wordCountEst,
    };
  }
  const raw = typeof beat === 'string' ? beat.trim() : '';
  const match = raw.match(/^(\d{1,2}:\d{2}(?:\s*[–-]\s*\d{1,2}:\d{2})?)\s*[:–-]?\s*(.+)$/);
  if (match) {
    return {
      timecode: match[1].replace(/\s+/g, ''),
      label: '',
      text: match[2].trim(),
      cue: '',
    };
  }
  return { timecode: `BEAT ${index + 1}`, label: '', text: raw, cue: '' };
}

function splitBullets(text: string): string[] {
  const cleaned = text.trim();
  if (!cleaned) return [];
  const lines = cleaned
    .split(/\n+/)
    .map((line) => line.replace(/^[-•*]\s*/, '').trim())
    .filter(Boolean);
  if (lines.length > 1) return lines;
  const sentences = cleaned
    .split(/(?<=[.!?])\s+(?=[A-Z0-9])/)
    .map((s) => s.trim())
    .filter(Boolean);
  return sentences.length > 0 ? sentences : [cleaned];
}

export const ReelNativePlayerModal: React.FC<ReelNativePlayerModalProps> = ({
  reel,
  creator,
  isCreatorTracked,
  onToggleTrackCreator,
  onClose,
  onReelUpdated,
  onDissectIntoScript,
  onSendToVideoAnalyzer,
  onSendToBoardAgent,
  onAddReelToBoard,
  onNavigatePrev,
  onNavigateNext,
  userId = 'local-user',
  isRestoredHost = false,
  initialTab = 'breakdown',
  initialScrollTop = 0,
  initialCachedAnalysis = null,
  isTrainedInBrain = false,
  isTrainingBrain = false,
  onTrainBrain,
  isMoreLikeThis = false,
  isUpdatingMoreLikeThis = false,
  onToggleMoreLikeThis,
  onShowToast,
}) => {
  useRequireNamespace('explore');
  const { t } = useLanguage();
  const [activeReel, setActiveReel] = useState<GlobalReelItem | null>(reel);
  const [isBuffering, setIsBuffering] = useState<boolean>(false);
  const [thumbFailed, setThumbFailed] = useState<boolean>(false);
  const [isSavingVault, setIsSavingVault] = useState(false);
  const [isRefreshingStats, setIsRefreshingStats] = useState(false);
  const [isAnalyzingVideo, setIsAnalyzingVideo] = useState(false);
  const [isSendingToBoard, setIsSendingToBoard] = useState(false);
  const [isSendingToAnalyzer, setIsSendingToAnalyzer] = useState(false);
  const [isFetchingTranscript, setIsFetchingTranscript] = useState(false);
  const [localTrackedOverride, setLocalTrackedOverride] = useState<boolean | null>(null);
  const [isTogglingTrack, setIsTogglingTrack] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [hookSavedToBank, setHookSavedToBank] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [activeRightTab, setActiveRightTab] = useState<ModalRightTab>(initialTab);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [breakdownCreditEligible, setBreakdownCreditEligible] = useState<boolean>(
    Boolean(reel?.breakdownCreditEligible)
  );

  // DOM refs for scroll lock, swipe-down minimize, video playback pause, and scroll restore
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const mobileBodyRef = useRef<HTMLDivElement | null>(null);
  const desktopBodyRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const userRequestedPlayRef = useRef(false);

  const isMinimizingRef = useRef(false);
  const minimizeTimerRef = useRef<number | null>(null);
  const gestureRef = useRef<{
    active: boolean;
    source: 'touch' | 'pointer' | null;
    pointerId: number | null;
    startY: number;
    startX: number;
    startTime: number;
    startedFromHandle: boolean;
    isDragging: boolean;
    dragOffsetY: number;
  }>({
    active: false,
    source: null,
    pointerId: null,
    startY: 0,
    startX: 0,
    startTime: 0,
    startedFromHandle: false,
    isDragging: false,
    dragOffsetY: 0,
  });

  const getActiveScrollBody = useCallback((): HTMLDivElement | null => {
    if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
      return desktopBodyRef.current || mobileBodyRef.current;
    }
    return mobileBodyRef.current || desktopBodyRef.current;
  }, []);

  // Opening Details on a new Reel cleanly replaces any previously minimized Reel pill
  useEffect(() => {
    if (reel && !isRestoredHost) {
      clearMinimizedVideoDetails();
    }
  }, [reel, isRestoredHost]);

  useEffect(() => {
    const mergedReel =
      reel && initialCachedAnalysis && !reel.ai_breakdown
        ? { ...reel, ai_breakdown: initialCachedAnalysis }
        : reel;
    setActiveReel(mergedReel);
    if (mergedReel?.shortcode) {
      releasePrewarmForReel(mergedReel.shortcode);
    }
    userRequestedPlayRef.current = false;
    setThumbFailed(false);
    setIsBuffering(false);
    setLocalTrackedOverride(null);
    setActionNotice(null);
    setHookSavedToBank(false);
    setCopiedPrompt(false);
    setMoreMenuOpen(false);
    setBreakdownCreditEligible(Boolean(reel?.breakdownCreditEligible));
    setActiveRightTab(isRestoredHost ? initialTab : 'breakdown');
    isMinimizingRef.current = false;

    if (sheetRef.current) {
      sheetRef.current.style.transform = '';
      sheetRef.current.style.transition = '';
    }
    if (backdropRef.current) {
      backdropRef.current.style.opacity = '';
      backdropRef.current.style.transition = '';
    }

    updateLiveWorkspaceState({
      activeReelShortcode: reel?.shortcode || null,
    });
    return () => {
      updateLiveWorkspaceState({ activeReelShortcode: null });
    };
  }, [reel, isRestoredHost, initialTab, initialCachedAnalysis]);

  useEffect(() => {
    if (!moreMenuOpen) return;
    const handleOutsideClick = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (moreMenuRef.current && target && !moreMenuRef.current.contains(target)) {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
    };
  }, [moreMenuOpen]);

  // Restore saved scroll offset when reopening from the bottom floating restore pill
  useEffect(() => {
    if (!activeReel || !isRestoredHost || !initialScrollTop || initialScrollTop <= 0) return;
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        const bodyEl = getActiveScrollBody();
        if (bodyEl) {
          bodyEl.scrollTop = initialScrollTop;
        }
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [activeReel, isRestoredHost, initialScrollTop, getActiveScrollBody]);

  // Clean up any pending minimize animation timer on unmount
  useEffect(() => {
    return () => {
      if (minimizeTimerRef.current !== null) {
        window.clearTimeout(minimizeTimerRef.current);
        minimizeTimerRef.current = null;
      }
    };
  }, []);

  // True iOS Safari background scroll lock on body + [data-workspace-scroll-container="true"]
  const isModalOpen = Boolean(activeReel);
  useEffect(() => {
    if (!isModalOpen) return;
    return lockWorkspaceBackgroundScroll();
  }, [isModalOpen]);

  const attemptModalPlay = useCallback((vid: HTMLVideoElement | null) => {
    if (!vid || typeof vid.play !== 'function') return;
    if (!userRequestedPlayRef.current) return;
    setIsBuffering(true);
    const playPromise = vid.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        setIsBuffering(false);
      });
    }
  }, []);

  const {
    videoSrc: streamVideoSrc,
    videoReady: hasLoadedVideoFrame,
    isResolving: isResolvingStream,
    isRecovering: isRecoveringStream,
    videoError,
    errorReason,
    markVideoReady,
    handleVideoError,
    handleManualRetry,
  } = useReelVideoPlayback({
    reel: activeReel,
    active: Boolean(activeReel),
    autoPlay: false,
    errorMessage: 'Video stream could not be played in browser.',
    videoRef,
    onPlayAttempt: attemptModalPlay,
  });

  // Set webkit-playsinline attribute explicitly whenever the video element mounts (fast or cold path)
  useEffect(() => {
    const vid = videoRef.current;
    if (vid) {
      vid.setAttribute('webkit-playsinline', 'true');
      vid.setAttribute('playsinline', 'true');
    }
  }, [activeReel?.shortcode, streamVideoSrc]);

  // Cleanly release native video hardware decoder buffers when switching reels or unmounting.
  useEffect(() => {
    return () => {
      releaseMediaElement(videoRef.current);
    };
  }, [activeReel?.shortcode]);

  const savedBreakdown: ReelAiBreakdown | null = useMemo(
    () =>
      activeReel
        ? normalizeReelAiBreakdown(activeReel.ai_breakdown) || initialCachedAnalysis || null
        : null,
    [activeReel, initialCachedAnalysis]
  );

  const hasVisualFramesBreakdown =
    savedBreakdown?.analysisDepth === 'full_multimodal' &&
    savedBreakdown?.hasVisualFrames === true;

  // Lightweight 0-credit check to see if the user already paid for this reel's deep breakdown
  useEffect(() => {
    const sc = activeReel?.shortcode;
    if (!sc || !savedBreakdown) return;
    if (typeof activeReel?.breakdownCreditEligible === 'boolean') {
      setBreakdownCreditEligible(activeReel.breakdownCreditEligible);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const res = await aiFetch(`/api/reels/${encodeURIComponent(sc)}/adapt-cost`, {
          method: 'GET',
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { breakdownCreditEligible?: boolean };
        if (!cancelled && typeof data?.breakdownCreditEligible === 'boolean') {
          setBreakdownCreditEligible(data.breakdownCreditEligible);
        }
      } catch {
        // Non-fatal: default to standard 5 cr display.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeReel?.shortcode, activeReel?.breakdownCreditEligible, savedBreakdown]);

  const effectiveCreatorTracked = useMemo(() => {
    if (!activeReel) return false;
    return localTrackedOverride !== null
      ? localTrackedOverride
      : Boolean(isCreatorTracked ?? creator?.is_tracked);
  }, [activeReel, localTrackedOverride, isCreatorTracked, creator?.is_tracked]);

  const safeThumbUrl = activeReel
    ? getSafeR2MediaUrl(activeReel.thumb_r2_url) ||
      getSafeStreamProxyUrl(activeReel.thumb_proxy_url) ||
      getProxiedImageUrl(activeReel.thumb_r2_url) ||
      `/api/reels/${encodeURIComponent(activeReel.shortcode)}/thumb`
    : null;
  const safePermalink = activeReel
    ? getSafeInstagramPermalink(activeReel.permalink, activeReel.shortcode)
    : 'https://www.instagram.com/';

  const releaseModalVideo = useCallback(() => {
    releaseMediaElement(videoRef.current);
  }, []);

  const handleCloseCleanly = useCallback(() => {
    releaseModalVideo();
    onClose();
  }, [releaseModalVideo, onClose]);

  const triggerMinimize = useCallback(() => {
    if (!activeReel || isMinimizingRef.current) return;
    isMinimizingRef.current = true;
    releaseModalVideo();

    const activeBody = getActiveScrollBody();
    const savedScrollTop = activeBody ? activeBody.scrollTop : 0;
    const reelSnapshot: GlobalReelItem =
      savedBreakdown && !activeReel.ai_breakdown
        ? { ...activeReel, ai_breakdown: savedBreakdown }
        : activeReel;

    const commitMinimize = () => {
      minimizeTimerRef.current = null;
      minimizeVideoDetails({
        reel: reelSnapshot,
        creator: creator ?? null,
        isCreatorTracked: effectiveCreatorTracked,
        activeTab: activeRightTab,
        savedScrollTop,
        cachedAnalysis: savedBreakdown,
        userId,
        isTrainedInBrain,
        isMoreLikeThis,
        callbacks: {
          onToggleTrackCreator,
          onReelUpdated,
          onDissectIntoScript,
          onSendToVideoAnalyzer,
          onSendToBoardAgent,
          onAddReelToBoard,
          onNavigatePrev,
          onNavigateNext,
          onToggleMoreLikeThis,
        },
      });
      if (!isRestoredHost) {
        onClose();
      }
    };

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion || !sheetRef.current) {
      commitMinimize();
      return;
    }

    const sheetEl = sheetRef.current;
    sheetEl.style.transition = 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)';
    sheetEl.style.transform = 'translateY(100%)';

    if (backdropRef.current) {
      backdropRef.current.style.transition = 'opacity 200ms ease-out';
      backdropRef.current.style.opacity = '0';
    }

    minimizeTimerRef.current = window.setTimeout(commitMinimize, 200);
  }, [
    activeReel,
    releaseModalVideo,
    getActiveScrollBody,
    savedBreakdown,
    creator,
    effectiveCreatorTracked,
    activeRightTab,
    userId,
    onToggleTrackCreator,
    onReelUpdated,
    onDissectIntoScript,
    onSendToVideoAnalyzer,
    onSendToBoardAgent,
    onAddReelToBoard,
    onNavigatePrev,
    onNavigateNext,
    onToggleMoreLikeThis,
    isTrainedInBrain,
    isMoreLikeThis,
    isRestoredHost,
    onClose,
  ]);

  // Prevent background rubber-band touchmove on backdrop and handle 1:1 finger/pointer swipe-down gesture
  useEffect(() => {
    if (!isModalOpen) return;
    const backdropEl = backdropRef.current;
    const sheetEl = sheetRef.current;
    if (!backdropEl || !sheetEl) return;

    const applySwipeMove = (clientY: number, clientX: number, cancelableEvent?: Event) => {
      const g = gestureRef.current;
      const activeBody = getActiveScrollBody();
      const bodyScrollTop = activeBody ? activeBody.scrollTop : 0;

      const step = evaluateSwipeMinimizeMove({
        startY: g.startY,
        startX: g.startX,
        currentY: clientY,
        currentX: clientX,
        startedFromHandle: g.startedFromHandle,
        bodyScrollTop,
        isDragging: g.isDragging,
      });

      if (!step.isDragging) return;

      g.isDragging = true;
      g.dragOffsetY = step.offsetY;

      if (step.shouldPreventDefault && cancelableEvent && cancelableEvent.cancelable) {
        cancelableEvent.preventDefault();
      }

      sheetEl.style.transition = 'none';
      sheetEl.style.transform = `translateY(${step.offsetY}px)`;
      backdropEl.style.transition = 'none';
      backdropEl.style.opacity = String(computeSheetBackdropOpacity(step.offsetY));
    };

    const finishSwipeGesture = () => {
      const g = gestureRef.current;
      if (!g.active) return;
      const wasDragging = g.isDragging;
      const finalOffsetY = g.dragOffsetY;
      const elapsedMs = Date.now() - g.startTime;

      g.active = false;
      g.source = null;
      g.pointerId = null;
      g.isDragging = false;
      g.dragOffsetY = 0;

      if (!wasDragging) return;

      if (shouldCommitSwipeMinimize(finalOffsetY, elapsedMs)) {
        triggerMinimize();
        return;
      }

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      sheetEl.style.transition = prefersReducedMotion
        ? 'none'
        : 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)';
      sheetEl.style.transform = 'translateY(0px)';
      backdropEl.style.transition = prefersReducedMotion ? 'none' : 'opacity 200ms ease-out';
      backdropEl.style.opacity = '1';
    };

    const handleBackdropTouchMove = (e: TouchEvent) => {
      const activeBody = getActiveScrollBody();
      const target = e.target as Node | null;
      if (!activeBody || !target || !activeBody.contains(target)) {
        e.preventDefault();
      }
    };

    const handleSheetTouchMove = (e: TouchEvent) => {
      const g = gestureRef.current;
      if (!g.active || g.source !== 'touch' || isMinimizingRef.current || e.touches.length !== 1) {
        return;
      }
      const touch = e.touches[0];
      applySwipeMove(touch.clientY, touch.clientX, e);
    };

    const handleSheetTouchEnd = () => {
      if (gestureRef.current.source !== 'touch') return;
      finishSwipeGesture();
    };

    const handleWindowPointerMove = (e: PointerEvent) => {
      const g = gestureRef.current;
      if (!g.active || g.source !== 'pointer' || isMinimizingRef.current) return;
      if (g.pointerId !== null && e.pointerId !== g.pointerId) return;
      applySwipeMove(e.clientY, e.clientX, e);
    };

    const handleWindowPointerEnd = (e: PointerEvent) => {
      const g = gestureRef.current;
      if (!g.active || g.source !== 'pointer') return;
      if (g.pointerId !== null && e.pointerId !== g.pointerId) return;
      finishSwipeGesture();
    };

    backdropEl.addEventListener('touchmove', handleBackdropTouchMove, { passive: false });
    sheetEl.addEventListener('touchmove', handleSheetTouchMove, { passive: false });
    sheetEl.addEventListener('touchend', handleSheetTouchEnd, { passive: true });
    sheetEl.addEventListener('touchcancel', handleSheetTouchEnd, { passive: true });
    window.addEventListener('pointermove', handleWindowPointerMove);
    window.addEventListener('pointerup', handleWindowPointerEnd);
    window.addEventListener('pointercancel', handleWindowPointerEnd);

    return () => {
      backdropEl.removeEventListener('touchmove', handleBackdropTouchMove);
      sheetEl.removeEventListener('touchmove', handleSheetTouchMove);
      sheetEl.removeEventListener('touchend', handleSheetTouchEnd);
      sheetEl.removeEventListener('touchcancel', handleSheetTouchEnd);
      window.removeEventListener('pointermove', handleWindowPointerMove);
      window.removeEventListener('pointerup', handleWindowPointerEnd);
      window.removeEventListener('pointercancel', handleWindowPointerEnd);
    };
  }, [isModalOpen, getActiveScrollBody, triggerMinimize]);

  const handleGestureTouchStart = useCallback(
    (e: React.TouchEvent, startedFromHandle: boolean) => {
      if (isMinimizingRef.current || e.touches.length !== 1) return;
      const targetEl = e.target as HTMLElement | null;
      if (targetEl?.closest('button, a, input, textarea, select, video')) return;
      const touch = e.touches[0];
      gestureRef.current = {
        active: true,
        source: 'touch',
        pointerId: null,
        startY: touch.clientY,
        startX: touch.clientX,
        startTime: Date.now(),
        startedFromHandle,
        isDragging: false,
        dragOffsetY: 0,
      };
    },
    []
  );

  const handleGesturePointerDown = useCallback(
    (e: React.PointerEvent, startedFromHandle: boolean) => {
      if (isMinimizingRef.current) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      // On touch devices, handle non-handle body drags via native passive:false touch listeners
      if (e.pointerType === 'touch' && !startedFromHandle) return;
      const targetEl = e.target as HTMLElement | null;
      if (targetEl?.closest('button, a, input, textarea, select, video')) return;
      gestureRef.current = {
        active: true,
        source: 'pointer',
        pointerId: e.pointerId,
        startY: e.clientY,
        startX: e.clientX,
        startTime: Date.now(),
        startedFromHandle,
        isDragging: false,
        dragOffsetY: 0,
      };
    },
    []
  );

  const handlePosterPlayClick = useCallback(() => {
    userRequestedPlayRef.current = true;
    setIsBuffering(true);
    const vid = videoRef.current;
    if (!vid) return;
    const playPromise = vid.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        setIsBuffering(false);
      });
    }
  }, []);

  const handleToggleTrackCreatorClick = useCallback(async () => {
    if (!activeReel) return;
    const handle = (activeReel.creator_handle || '').trim().toLowerCase();
    if (!handle || handle === 'unknown' || isTogglingTrack) return;

    if (onToggleTrackCreator) {
      setLocalTrackedOverride(!effectiveCreatorTracked);
      onToggleTrackCreator(handle);
      setActionNotice(
        !effectiveCreatorTracked
          ? `Tracking @${handle} — syncing channel in background.`
          : `Untracked @${handle}.`
      );
      return;
    }

    const nextTracked = !effectiveCreatorTracked;
    setLocalTrackedOverride(nextTracked);
    setIsTogglingTrack(true);
    setActionNotice(null);
    try {
      const res = nextTracked
        ? await aiFetch('/api/reels/track-channel', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ handle, force: false }),
          })
        : await aiFetch(`/api/reels/track-channel/${encodeURIComponent(handle)}`, {
            method: 'DELETE',
          });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not update tracked creator.');
      setActionNotice(nextTracked ? `Now tracking @${handle}.` : `Untracked @${handle}.`);
    } catch (err) {
      setLocalTrackedOverride(!nextTracked);
      setActionNotice(err instanceof Error ? err.message : 'Failed to update creator tracking.');
    } finally {
      setIsTogglingTrack(false);
    }
  }, [activeReel, effectiveCreatorTracked, isTogglingTrack, onToggleTrackCreator]);

  const handleToggleVault = useCallback(async () => {
    if (!activeReel || isSavingVault) return;
    setIsSavingVault(true);
    setActionNotice(null);
    try {
      const nextSaved = !Boolean(activeReel.vault_saved);
      const res = nextSaved
        ? await aiFetch('/api/reels/vault', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ shortcode: activeReel.shortcode, savedFrom: 'manual' }),
          })
        : await aiFetch(`/api/reels/vault/${encodeURIComponent(activeReel.shortcode)}`, {
            method: 'DELETE',
          });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to update Vault status.');
      const updatedReel: GlobalReelItem = data.reel
        ? (data.reel as GlobalReelItem)
        : { ...activeReel, vault_saved: nextSaved };
      setActiveReel(updatedReel);
      onReelUpdated?.(updatedReel);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('youtumax:reel-vault-changed', {
            detail: {
              shortcode: updatedReel.shortcode,
              vault_saved: nextSaved,
              reel: updatedReel,
            },
          })
        );
      }
      setActionNotice(nextSaved ? 'Saved to Vault.' : 'Removed from Vault.');
    } catch (err) {
      setActionNotice(err instanceof Error ? err.message : 'Could not update Vault.');
    } finally {
      setIsSavingVault(false);
    }
  }, [activeReel, isSavingVault, onReelUpdated]);

  const handleRefreshStats = useCallback(async () => {
    if (!activeReel || isRefreshingStats) return;
    setIsRefreshingStats(true);
    setActionNotice(null);
    try {
      const res = await aiFetch(
        `/api/reels/${encodeURIComponent(activeReel.shortcode)}/refresh-stats`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ live: true }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to refresh stats.');
      if (data.reel) {
        const updated = data.reel as GlobalReelItem;
        setActiveReel(updated);
        onReelUpdated?.(updated);
        setActionNotice('Live stats refreshed from Instagram.');
      }
    } catch (err) {
      setActionNotice(err instanceof Error ? err.message : 'Could not refresh stats.');
    } finally {
      setIsRefreshingStats(false);
    }
  }, [activeReel, isRefreshingStats, onReelUpdated]);

  const runVideoAnalysis = useCallback(
    async (
      force = false
    ): Promise<{
      breakdown: ReelAiBreakdown | null;
      reel: GlobalReelItem;
    } | null> => {
      if (!activeReel) return null;
      if (!force && savedBreakdown) {
        return { breakdown: savedBreakdown, reel: activeReel };
      }
      setIsAnalyzingVideo(true);
      setActionNotice(null);
      try {
        const res = await aiFetch(
          `/api/reels/${encodeURIComponent(activeReel.shortcode)}/analyze`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ force }),
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Failed to analyze Reel.');
        }
        const normalized = normalizeReelAiBreakdown(data.breakdown ?? data.reel?.ai_breakdown);
        const eligibleFromResp =
          typeof data.breakdownCreditEligible === 'boolean'
            ? data.breakdownCreditEligible
            : !data.cached;
        setBreakdownCreditEligible(eligibleFromResp);
        const updatedReel: GlobalReelItem = data.reel
          ? { ...(data.reel as GlobalReelItem), breakdownCreditEligible: eligibleFromResp }
          : {
              ...activeReel,
              breakdownCreditEligible: eligibleFromResp,
              ...(normalized ? { ai_breakdown: normalized } : {}),
            };
        setActiveReel(updatedReel);
        onReelUpdated?.(updatedReel);
        setActionNotice(
          data.cached
            ? 'Loaded saved AI breakdown from database (0 tokens).'
            : eligibleFromResp
              ? 'AI breakdown saved. Adapting this reel now costs 3 cr (2 cr credited).'
              : 'AI breakdown generated and saved to library.'
        );
        return { breakdown: normalized, reel: updatedReel };
      } catch (err) {
        setActionNotice(err instanceof Error ? err.message : 'Could not analyze video.');
        return { breakdown: savedBreakdown, reel: activeReel };
      } finally {
        setIsAnalyzingVideo(false);
      }
    },
    [activeReel, savedBreakdown, onReelUpdated]
  );

  const handleAnalyzeVideoClick = useCallback(async () => {
    if (isAnalyzingVideo) return;
    await runVideoAnalysis(Boolean(savedBreakdown));
  }, [isAnalyzingVideo, runVideoAnalysis, savedBreakdown]);

  const handleSaveHookToVault = useCallback(() => {
    if (!activeReel) return;
    const hookText = (savedBreakdown?.hookMechanics || activeReel.title || '').trim();
    if (!hookText) return;
    const existing = loadCustomVaultHooks(userId);
    const savedIds = loadSavedVaultHookIds(userId);
    const newId = `reel-hook-${activeReel.shortcode}`;
    const alreadyExists = existing.find(
      (item) => item.id === newId || item.template.toLowerCase() === hookText.toLowerCase()
    );
    if (alreadyExists) {
      if (!savedIds.includes(alreadyExists.id)) {
        saveSavedVaultHookIds(userId, [alreadyExists.id, ...savedIds]);
      }
      setHookSavedToBank(true);
      setActionNotice('Hook saved to your Hook Vault.');
      return;
    }

    const created: VaultHookItem = {
      id: newId,
      category: 'Contrarian & Myth-Breaking',
      template: hookText,
      formats: ['talking_head', 'voiceover_broll', 'cinematic_visual'],
      psychologyTag: `@${activeReel.creator_handle} · ${formatOutlierMultiplier(activeReel.outlier_score)}`,
      isCustom: true,
      createdAt: new Date().toISOString(),
    };
    saveCustomVaultHooks(userId, [created, ...existing]);
    saveSavedVaultHookIds(userId, [newId, ...savedIds]);
    setHookSavedToBank(true);
    setActionNotice('Saved hook formula to Hook Vault.');
  }, [activeReel, savedBreakdown, userId]);

  const handleCopyPromptSummary = useCallback(async () => {
    if (!activeReel) return;
    const lines = [
      `Reel: ${activeReel.title} (@${activeReel.creator_handle})`,
      `Metrics: ${formatCompactMetric(activeReel.views)} views · ${formatEngagementPercent(activeReel.engagement_rate, activeReel.views, activeReel.likes, activeReel.comments)} eng · ${formatOutlierMultiplier(activeReel.outlier_score)}`,
      savedBreakdown?.hookMechanics ? `Hook Formula: ${savedBreakdown.hookMechanics}` : '',
      savedBreakdown?.whyItOutperformed ? `Why It Outperformed: ${savedBreakdown.whyItOutperformed}` : '',
      savedBreakdown?.reusableTakeaway ? `Reusable Takeaway: ${savedBreakdown.reusableTakeaway}` : '',
      `Link: ${safePermalink}`,
    ]
      .filter(Boolean)
      .join('\n');
    try {
      await navigator.clipboard?.writeText(lines);
      setCopiedPrompt(true);
      setActionNotice('Copied Reel breakdown prompt to clipboard.');
      window.setTimeout(() => setCopiedPrompt(false), 1800);
    } catch {
      setActionNotice('Clipboard unavailable in this browser.');
    }
  }, [activeReel, savedBreakdown, safePermalink]);

  const handleFetchTranscript = useCallback(async () => {
    if (!activeReel || isFetchingTranscript) return;
    setIsFetchingTranscript(true);
    setActionNotice(null);
    try {
      const res = await aiFetch(
        `/api/reels/${encodeURIComponent(activeReel.shortcode)}/transcript`,
        { method: 'POST' }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not extract transcript.');
      const updated: GlobalReelItem = data.reel
        ? (data.reel as GlobalReelItem)
        : {
            ...activeReel,
            transcript: typeof data.transcript === 'string' ? data.transcript : activeReel.transcript,
          };
      setActiveReel(updated);
      onReelUpdated?.(updated);
      setActionNotice('Spoken transcript loaded.');
    } catch (err) {
      setActionNotice(err instanceof Error ? err.message : 'Failed to extract transcript.');
    } finally {
      setIsFetchingTranscript(false);
    }
  }, [activeReel, isFetchingTranscript, onReelUpdated]);

  const handleSendToVideoAnalyzerClick = useCallback(async () => {
    if (!activeReel || !onSendToVideoAnalyzer || isSendingToAnalyzer) return;
    setIsSendingToAnalyzer(true);
    setActionNotice(null);
    try {
      let workingReel = activeReel;
      let workingBreakdown = savedBreakdown;
      if (!workingBreakdown) {
        const analyzed = await runVideoAnalysis(false);
        if (analyzed) {
          workingReel = analyzed.reel;
          workingBreakdown = analyzed.breakdown;
        }
      }
      const permanentVideoUrl =
        getSafeR2MediaUrl(workingReel.video_r2_url) ||
        streamVideoSrc ||
        `/api/reels/${encodeURIComponent(workingReel.shortcode)}/stream`;
      onSendToVideoAnalyzer({
        reel: workingReel,
        videoUrl: permanentVideoUrl,
        transcript: (workingReel.transcript || '').trim(),
        breakdown: workingBreakdown,
      });
      handleCloseCleanly();
    } finally {
      setIsSendingToAnalyzer(false);
    }
  }, [
    activeReel,
    onSendToVideoAnalyzer,
    isSendingToAnalyzer,
    savedBreakdown,
    runVideoAnalysis,
    streamVideoSrc,
    handleCloseCleanly,
  ]);

  const handleSendToBoardAgentClick = useCallback(async () => {
    if (!activeReel || !onSendToBoardAgent || isSendingToBoard) return;
    setIsSendingToBoard(true);
    setActionNotice(null);
    try {
      let workingReel = activeReel;
      let workingBreakdown = savedBreakdown;
      if (!workingBreakdown) {
        const analyzed = await runVideoAnalysis(false);
        if (analyzed) {
          workingReel = analyzed.reel;
          workingBreakdown = analyzed.breakdown;
        }
      }
      const permanentVideoUrl =
        getSafeR2MediaUrl(workingReel.video_r2_url) ||
        streamVideoSrc ||
        `/api/reels/${encodeURIComponent(workingReel.shortcode)}/stream`;
      onSendToBoardAgent({
        reel: workingReel,
        videoUrl: permanentVideoUrl,
        transcript: (workingReel.transcript || '').trim(),
        breakdown: workingBreakdown,
      });
      handleCloseCleanly();
    } finally {
      setIsSendingToBoard(false);
    }
  }, [
    activeReel,
    onSendToBoardAgent,
    isSendingToBoard,
    savedBreakdown,
    runVideoAnalysis,
    streamVideoSrc,
    handleCloseCleanly,
  ]);

  const handleBreakdownCtaClick = useCallback(() => {
    if (!activeReel || isAnalyzingVideo) return;
    setActiveRightTab('breakdown');
    if (savedBreakdown) {
      const activeBody = getActiveScrollBody();
      activeBody?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    void runVideoAnalysis(false);
  }, [activeReel, isAnalyzingVideo, savedBreakdown, getActiveScrollBody, runVideoAnalysis]);

  const handleDissectClick = useCallback(() => {
    if (!activeReel || !onDissectIntoScript) return;
    setActionNotice(null);
    setMoreMenuOpen(false);
    onDissectIntoScript({
      reel: {
        ...activeReel,
        breakdownCreditEligible,
      },
      videoUrl:
        getSafeR2MediaUrl(activeReel.video_r2_url) ||
        streamVideoSrc ||
        `/api/reels/${encodeURIComponent(activeReel.shortcode)}/stream`,
      transcript: (activeReel.transcript || '').trim(),
      breakdown: normalizeReelAiBreakdown(activeReel.ai_breakdown) || savedBreakdown,
    });
    handleCloseCleanly();
  }, [activeReel, breakdownCreditEligible, onDissectIntoScript, streamVideoSrc, savedBreakdown, handleCloseCleanly]);

  // Keyboard shortcuts when modal is open
  useEffect(() => {
    if (!activeReel) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          if (moreMenuOpen) {
            setMoreMenuOpen(false);
            return;
          }
          handleCloseCleanly();
        }
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (moreMenuOpen) {
          setMoreMenuOpen(false);
          return;
        }
        handleCloseCleanly();
      } else if (e.key === 'ArrowLeft' && onNavigatePrev) {
        e.preventDefault();
        onNavigatePrev();
      } else if (e.key === 'ArrowRight' && onNavigateNext) {
        e.preventDefault();
        onNavigateNext();
      } else if ((e.key === 'a' || e.key === 'A') && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        void handleAnalyzeVideoClick();
      } else if ((e.key === 'b' || e.key === 'B') && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        if (onAddReelToBoard) {
          void onAddReelToBoard(activeReel);
          setActionNotice('Dropped Reel card onto Strategy Board.');
        } else {
          void handleSendToBoardAgentClick();
        }
      } else if ((e.key === 'h' || e.key === 'H') && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        handleSaveHookToVault();
      } else if ((e.key === 't' || e.key === 'T') && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        void handleToggleTrackCreatorClick();
      } else if ((e.key === 'e' || e.key === 'E') && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        void handleCopyPromptSummary();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeReel,
    moreMenuOpen,
    handleCloseCleanly,
    onNavigatePrev,
    onNavigateNext,
    handleAnalyzeVideoClick,
    onAddReelToBoard,
    handleSendToBoardAgentClick,
    handleSaveHookToVault,
    handleToggleTrackCreatorClick,
    handleCopyPromptSummary,
  ]);

  if (!activeReel || typeof document === 'undefined') return null;

  const trendOnly = isTrendOnlyOutlier(activeReel.outlier_score);
  const outlierBadgeText = trendOnly
    ? t('explore:reelPlayerModal.trendSignal')
    : t('explore:reelPlayerModal.outlierBadge', {
        score: formatOutlierMultiplier(activeReel.outlier_score),
      });

  return createPortal(
    <motion.div
      ref={backdropRef}
      data-modal-portal="true"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.18 }}
      className="fixed inset-0 z-50 bg-[#0B0E11]/80 backdrop-blur-md flex items-end sm:items-center justify-center pt-[max(8px,env(safe-area-inset-top))] sm:p-4 lg:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="analyzer-modal-title"
      onClick={handleCloseCleanly}
    >
      <motion.div
        ref={sheetRef}
        initial={isRestoredHost ? { opacity: 0.9, y: '100%' } : { opacity: 0, scale: 0.98, y: 24 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 380, damping: 34 }}
        data-testid="reel-native-player-modal"
        className="w-full max-w-[1160px] h-full sm:h-[88dvh] lg:h-[86dvh] sm:max-h-[860px] bg-[#13181E]/95 backdrop-blur-md border-t sm:border border-[#222B35] rounded-t-2xl sm:rounded-[12px] shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Grab Handle Strip (swipe-down anywhere on handle or header engages immediately) */}
        <div
          data-testid="video-details-drag-handle"
          onTouchStart={(e) => handleGestureTouchStart(e, true)}
          onPointerDown={(e) => handleGesturePointerDown(e, true)}
          className="pt-2.5 pb-1.5 shrink-0 touch-none select-none cursor-grab active:cursor-grabbing flex items-center justify-center bg-[#0B0E11]/95 lg:bg-[#13181E]"
        >
          <div className="w-10 h-1 rounded-full bg-white/20 mx-auto" />
        </div>

        {/* Pinned Top Modal Bar (2 balanced rows on <sm so @handle never crushes; single row on sm+) */}
        <div
          onTouchStart={(e) => handleGestureTouchStart(e, true)}
          onPointerDown={(e) => handleGesturePointerDown(e, true)}
          className="relative z-30 px-3.5 sm:px-5 pb-2.5 pt-0.5 shrink-0 touch-none border-b border-[#222B35] bg-[#0B0E11]/95 lg:bg-[#13181E] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 min-w-0"
        >
          <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
            {/* Mobile Row 1: @creator_handle + Download + Minimize / Close */}
            <div className="flex items-center justify-between gap-2 min-w-0 sm:contents">
              <span
                data-testid="video-details-creator-handle"
                className="font-body text-[13px] sm:text-[12px] font-medium text-[#F3F5F7] truncate max-w-[200px] sm:max-w-[240px] sm:order-2"
              >
                @{activeReel.creator_handle}
              </span>

              <div className="flex items-center gap-1 shrink-0 sm:hidden">
                <ReelDownloadMenu
                  shortcode={activeReel.shortcode}
                  creatorHandle={activeReel.creator_handle}
                  variant="modal"
                  testIdPrefix="modal-reel-download-mobile"
                  onNotify={(msg) => {
                    setActionNotice(msg);
                    onShowToast?.(msg);
                  }}
                />
                <button
                  type="button"
                  data-testid="minimize-analyzer-modal"
                  onClick={triggerMinimize}
                  aria-label={t('explore:reelPlayerModal.minimizeVideoDetails')}
                  title={t('explore:reelPlayerModal.minimize')}
                  className="inline-flex items-center justify-center min-w-[36px] min-h-[36px] rounded-[6px] text-[#8D99A6] hover:text-[#F3F5F7] hover:bg-white/[0.06] transition-colors cursor-pointer"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>
                <button
                  id="close-analyzer-modal-mobile"
                  type="button"
                  onClick={handleCloseCleanly}
                  aria-label={t('explore:reelPlayerModal.closeReelAnalyzer')}
                  title={t('explore:reelPlayerModal.close')}
                  className="inline-flex items-center justify-center min-w-[36px] min-h-[36px] rounded-[6px] text-[#8D99A6] hover:text-[#F3F5F7] hover:bg-white/[0.06] transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Mobile Row 2: Outlier Badge + Age + Track + Instagram */}
            <div className="flex items-center justify-between gap-2 min-w-0 sm:contents">
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-wrap sm:order-1">
                <span className="px-2 py-0.5 rounded-full bg-[#38bdf8] text-[#0B0E11] font-mono text-[10px] sm:text-[11px] font-medium tabular-nums shrink-0">
                  {outlierBadgeText}
                </span>
                <span className="text-[11px] text-[#8D99A6] shrink-0">
                  {formatRelativeReelAge(activeReel.posted_at)}
                </span>
                {activeReel.creator_handle && activeReel.creator_handle !== 'unknown' && (
                  <button
                    type="button"
                    onClick={() => void handleToggleTrackCreatorClick()}
                    disabled={isTogglingTrack}
                    data-testid="modal-track-creator-button"
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-full border text-[11px] font-medium transition-colors duration-[120ms] shrink-0 cursor-pointer ${
                      effectiveCreatorTracked
                        ? 'bg-[#123138] border-[#38B27A]/60 text-[#38B27A]'
                        : 'bg-[#13181E] border-[#222B35] hover:border-[#1D4D57] text-[#F3F5F7]'
                    }`}
                  >
                    {effectiveCreatorTracked ? (
                      <>
                        <Check className="w-3 h-3" />
                        <span>{t('explore:reelPlayerModal.tracking')}</span>
                      </>
                    ) : (
                      <>
                        <UserPlus className="w-3 h-3" />
                        <span>{t('explore:reelPlayerModal.track')}</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              <a
                href={safePermalink}
                target="_blank"
                rel="noopener noreferrer"
                className="sm:hidden inline-flex items-center gap-1 px-2 py-1 rounded-[6px] font-body text-[11px] text-[#8D99A6] hover:text-[#F3F5F7] hover:bg-white/[0.05] transition-colors shrink-0"
              >
                <span>Instagram</span>
                <ExternalLink className="w-3 h-3 shrink-0" />
              </a>
            </div>
          </div>

          <div className="hidden sm:flex items-center gap-1.5 shrink-0">
            {onTrainBrain && activeReel && (
              <button
                type="button"
                data-testid="modal-train-brain-desktop-btn"
                disabled={isTrainingBrain}
                onClick={() => void onTrainBrain(activeReel)}
                title={
                  isTrainedInBrain
                    ? t('explore:auto.activeInYourPersonalCreator')
                    : t('explore:auto.dissectAndSaveThisReel')
                }
                className={`inline-flex items-center gap-1.5 px-2.5 min-h-[34px] rounded-[6px] border font-mono text-[11px] font-medium transition-colors duration-[120ms] cursor-pointer shrink-0 disabled:opacity-60 ${
                  isTrainedInBrain
                    ? 'bg-[#123138] border-[#38B27A]/60 text-[#38B27A] hover:border-[#38B27A]'
                    : 'bg-[#0B0E11] border-[#222B35] text-[#D4D9DF] hover:border-[#38bdf8] hover:text-[#F3F5F7]'
                }`}
              >
                {isTrainingBrain ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#38bdf8] shrink-0" />
                ) : (
                  <Brain className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>
                  {isTrainingBrain
                    ? 'Matching...'
                    : isTrainedInBrain
                      ? t('explore:auto.matched')
                      : t('explore:auto.matchStyle')}
                </span>
              </button>
            )}
            <a
              href={safePermalink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2 min-h-[36px] rounded-[6px] font-body text-[12px] text-[#8D99A6] hover:text-[#F3F5F7] hover:bg-white/[0.05] transition-colors duration-[120ms] shrink-0"
            >
              <span>Instagram</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </a>
            <ReelDownloadMenu
              shortcode={activeReel.shortcode}
              creatorHandle={activeReel.creator_handle}
              variant="modal"
              testIdPrefix="modal-reel-download"
              onNotify={(msg) => {
                setActionNotice(msg);
                onShowToast?.(msg);
              }}
            />
            <button
              type="button"
              data-testid="minimize-analyzer-modal-desktop"
              onClick={triggerMinimize}
              aria-label={t('explore:reelPlayerModal.minimizeVideoDetails')}
              title={t('explore:reelPlayerModal.minimize')}
              className="inline-flex items-center justify-center min-w-[36px] min-h-[36px] rounded-[6px] text-[#8D99A6] hover:text-[#F3F5F7] hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <ChevronDown className="w-4 h-4" />
            </button>
            <button
              id="close-analyzer-modal"
              type="button"
              onClick={handleCloseCleanly}
              aria-label={t('explore:reelPlayerModal.closeReelAnalyzer')}
              title={t('explore:reelPlayerModal.close')}
              className="inline-flex items-center justify-center min-w-[36px] min-h-[36px] rounded-[6px] text-[#8D99A6] hover:text-[#F3F5F7] hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Sheet Body (Unified iOS scroll on mobile; 12-col split on lg+ desktop) */}
        <div
          ref={mobileBodyRef}
          onTouchStart={(e) => handleGestureTouchStart(e, false)}
          onPointerDown={(e) => handleGesturePointerDown(e, false)}
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y pb-[calc(32px+env(safe-area-inset-bottom))] lg:pb-0 lg:overflow-hidden lg:grid lg:grid-cols-12"
          style={{ WebkitOverflowScrolling: 'touch' }}
        >
          {/* Left Column (~42% width on lg+): Dark Cinema Screening Pane */}
          <section
            aria-label={t('explore:reelPlayerModal.reelVideoPlayer')}
            className="lg:col-span-5 bg-[#0B0E11] border-b lg:border-b-0 lg:border-r border-[#222B35] p-3.5 sm:p-4 flex flex-col justify-between gap-3 shrink-0 lg:min-h-0 lg:overflow-hidden"
          >
            {/* Framed 9:16 Portrait Video Player (eliminates wide side black bars on Reels) */}
            <div className="w-full lg:flex-1 lg:min-h-0 flex items-center justify-center">
              <div className="aspect-[9/16] h-[46dvh] max-h-[50dvh] sm:h-[52dvh] sm:max-h-[68vh] lg:h-full lg:max-h-full w-auto max-w-full rounded-xl overflow-hidden relative bg-[#07090C] border border-white/[0.08] flex items-center justify-center">
              {/* Crisp Poster + Blurred Ambient Backdrop Layer (stays visible until video frame renders or on error) */}
              {(!hasLoadedVideoFrame || videoError) && (
                <div className="absolute inset-0 z-[1] flex items-center justify-center bg-[#07090C]">
                  {safeThumbUrl && !thumbFailed ? (
                    <>
                      <img
                        src={safeThumbUrl}
                        alt=""
                        aria-hidden="true"
                        className="absolute inset-0 w-full h-full object-cover scale-110 opacity-30 pointer-events-none"
                      />
                      <img
                        src={safeThumbUrl}
                        alt={activeReel.title}
                        onError={() => setThumbFailed(true)}
                        className="relative z-[1] w-full h-full object-contain"
                      />
                    </>
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-b from-[#13181E] via-[#0B0E11] to-[#07090C]">
                      <Film className="h-10 w-10 text-[#8D99A6]" />
                      <span className="font-mono text-[11px] text-[#8D99A6]">
                        @{activeReel.creator_handle}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Native HTML5 Video Element (revealed once loaded so browser never flashes an empty grey stub) */}
              {!videoError && streamVideoSrc && (
                <video
                  ref={videoRef}
                  key={activeReel.shortcode}
                  controls
                  playsInline
                  preload="auto"
                  poster={safeThumbUrl || undefined}
                  src={streamVideoSrc}
                  onLoadStart={() => setIsBuffering(true)}
                  onWaiting={() => setIsBuffering(true)}
                  onLoadedData={() => {
                    markVideoReady();
                    setIsBuffering(false);
                    if (userRequestedPlayRef.current && videoRef.current?.paused) {
                      attemptModalPlay(videoRef.current);
                    }
                  }}
                  onCanPlay={() => {
                    markVideoReady();
                    setIsBuffering(false);
                    if (userRequestedPlayRef.current && videoRef.current?.paused) {
                      attemptModalPlay(videoRef.current);
                    }
                  }}
                  onPlaying={() => {
                    markVideoReady();
                    setIsBuffering(false);
                  }}
                  onError={(e) => {
                    setIsBuffering(true);
                    handleVideoError(e.currentTarget);
                  }}
                  className={`relative z-[2] w-full h-full object-contain bg-[#07090C] transition-opacity duration-200 ${
                    hasLoadedVideoFrame ? 'opacity-100' : 'opacity-0 pointer-events-none'
                  }`}
                />
              )}

              {/* Tap-to-Play / Buffering Overlay on top of crisp poster prior to first decoded frame */}
              {!videoError && !hasLoadedVideoFrame && (
                <button
                  type="button"
                  onClick={handlePosterPlayClick}
                  aria-label={t('explore:reelPlayerModal.playReelVideo')}
                  className="absolute inset-0 z-[3] flex flex-col items-center justify-center gap-2 bg-[#07090C]/30 hover:bg-[#07090C]/20 transition-colors cursor-pointer"
                >
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#0B0E11]/85 border border-white/20 text-[#F8FAFC] shadow-xl backdrop-blur-md">
                    {isBuffering || isRecoveringStream || isResolvingStream ? (
                      <Loader2 className="h-5 w-5 animate-spin text-[#38bdf8]" />
                    ) : (
                      <Play className="h-5 w-5 fill-[#F8FAFC] ml-0.5" />
                    )}
                  </span>
                  {(isBuffering || isRecoveringStream || isResolvingStream) && (
                    <span className="px-2.5 py-0.5 rounded-full bg-[#0B0E11]/80 border border-white/10 font-mono text-[10px] uppercase tracking-[0.06em] text-[#D4D4D8]">{t('explore:reelPlayerModal.loadingVideo')}{' '}</span>
                  )}
                </button>
              )}

              {/* Graceful Stream Fallback Overlay */}
              {videoError && (
                <div className="absolute inset-0 z-[4] flex flex-col items-center justify-center gap-3 bg-[#07090C]/70 backdrop-blur-[2px] p-4 text-center">
                  <div className="flex flex-col items-center gap-1">
                    <p className="text-[12px] font-medium leading-relaxed text-[#F3F5F7] max-w-[260px]">
                      {videoError}
                    </p>
                    {errorReason && (
                      <p
                        data-testid="modal-video-error-reason"
                        className="text-[10px] font-mono text-zinc-500"
                      >
                        {errorReason}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {errorReason !== 'NOT_A_VIDEO_POST' && (
                      <button
                        type="button"
                        onClick={() => {
                          userRequestedPlayRef.current = true;
                          setIsBuffering(true);
                          handleManualRetry();
                        }}
                        className="inline-flex items-center gap-1.5 rounded-[6px] border border-[#222B35] bg-[#13181E] px-3 py-1.5 text-[12px] font-medium text-[#F3F5F7] hover:border-[#38bdf8] transition-colors cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />{t('explore:reelPlayerModal.retryStream')}{' '}</button>
                    )}
                    <a
                      href={safePermalink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-[6px] bg-[#38bdf8] px-3 py-1.5 text-[12px] font-medium text-[#0B0E11] hover:opacity-90 transition-opacity"
                    >{t('explore:reelPlayerModal.openOnInstagram')}{' '}<ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>
              )}
              </div>
            </div>

            {/* Bottom 4-Column Metric Bar */}
            <div className="pt-2.5 border-t border-[#222B35] grid grid-cols-4 gap-2 font-mono text-[11px] tabular-nums shrink-0">
              <div className="flex flex-col gap-0.5">
                <span className="text-[#8D99A6] flex items-center gap-1">
                  <span>{t('explore:reelPlayerModal.views')}</span>
                  <button
                    type="button"
                    onClick={() => void handleRefreshStats()}
                    disabled={isRefreshingStats}
                    data-testid="reel-player-refresh-stats-btn"
                    aria-label={t('explore:reelPlayerModal.refreshLiveStats')}
                    title={t('explore:reelPlayerModal.refreshLiveViewsLikesCommentsOutlier')}
                    className="text-[#8D99A6] hover:text-[#38bdf8] inline-flex items-center disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${isRefreshingStats ? 'animate-spin text-[#38bdf8]' : ''}`}
                    />
                  </button>
                </span>
                <span data-testid="reel-player-views-value" className="text-[#F3F5F7] font-medium">
                  {formatCompactMetric(activeReel.views)}
                </span>
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-[#8D99A6]">{t('explore:reelPlayerModal.likes')}</span>
                <span className="text-[#F3F5F7] font-medium">
                  {(activeReel.likes ?? 0) <= 0 && (activeReel.comments ?? 0) <= 0
                    ? '—'
                    : formatCompactMetric(activeReel.likes)}
                </span>
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-[#8D99A6]">{t('explore:reelPlayerModal.comments')}</span>
                <span className="text-[#F3F5F7] font-medium">
                  {(activeReel.likes ?? 0) <= 0 && (activeReel.comments ?? 0) <= 0
                    ? '—'
                    : formatCompactMetric(activeReel.comments)}
                </span>
              </div>
              <div className="flex flex-col gap-0.5 text-right">
                <span className="text-[#8D99A6]">{t('explore:reelPlayerModal.eng')}</span>
                <span className="text-[#38bdf8] font-medium">
                  {formatEngagementPercent(
                    activeReel.engagement_rate,
                    activeReel.views,
                    activeReel.likes,
                    activeReel.comments
                  )}
                </span>
              </div>
            </div>
          </section>

          {/* Right Column (~58% width on lg+): Structured Intelligence & Transfer Workspace */}
          <section
            aria-label={t('explore:reelPlayerModal.inPopupReelIntelligence')}
            className="lg:col-span-7 bg-[#13181E] flex flex-col lg:min-h-0 lg:overflow-hidden"
          >
            {/* Title + Link-to-Agent + Prev/Next + Desktop Keyboard Hints */}
            <div className="px-4 sm:px-6 pt-4 pb-3 shrink-0 flex flex-col gap-2">
              <div className="flex items-start justify-between gap-3">
                <h2
                  id="analyzer-modal-title"
                  className="font-title text-[16px] sm:text-[18px] leading-[22px] sm:leading-[24px] font-semibold text-[#F3F5F7] line-clamp-2"
                >
                  {activeReel.title}
                </h2>
                <div className="flex items-center gap-1.5 shrink-0">
                  <LinkToAgentButton
                    variant="compact"
                    testId="modal-link-agent-btn"
                    asset={{
                      id: activeReel.shortcode,
                      type: 'reel',
                      title: activeReel.title || `@${activeReel.creator_handle}`,
                      subtitle: `@${activeReel.creator_handle}${activeReel.views ? ` · ${formatCompactMetric(activeReel.views)} views` : ''}`,
                      shortcode: activeReel.shortcode,
                      thumbnail_url: `/api/reels/${encodeURIComponent(activeReel.shortcode)}/thumb`,
                      payload: {
                        creator_handle: activeReel.creator_handle,
                        caption: activeReel.caption,
                        views: activeReel.views,
                        outlier_score: activeReel.outlier_score,
                        transcript: activeReel.transcript,
                        ai_breakdown: activeReel.ai_breakdown || savedBreakdown,
                      },
                    }}
                  />
                  {onNavigatePrev && (
                    <button
                      type="button"
                      onClick={onNavigatePrev}
                      aria-label={t('explore:reelPlayerModal.previousReel')}
                      className="inline-flex items-center justify-center w-8 h-8 rounded-[6px] text-[#8D99A6] hover:text-[#F3F5F7] hover:bg-[#0B0E11] transition-colors cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                  )}
                  {onNavigateNext && (
                    <button
                      type="button"
                      onClick={onNavigateNext}
                      aria-label={t('explore:reelPlayerModal.nextReel')}
                      className="inline-flex items-center justify-center w-8 h-8 rounded-[6px] text-[#8D99A6] hover:text-[#F3F5F7] hover:bg-[#0B0E11] transition-colors cursor-pointer"
                    >
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
              <p className="hidden md:flex font-mono text-[11px] text-[#8D99A6]">{t('explore:reelPlayerModal.prevNextAAnalyzeBBoard')}{' '}</p>
            </div>

            {/* Clean Horizontal Tabs + Save/Analyze Controls */}
            <div className="px-4 sm:px-6 border-b border-[#222B35] flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div
                className="flex items-center gap-4 sm:gap-5 overflow-x-auto scrollbar-none"
                role="tablist"
                aria-label={t('explore:reelPlayerModal.reelIntelligenceTabs')}
              >
                {(
                  [
                    { id: 'breakdown', label: t('explore:reelPlayerModal.tabs.breakdown') },
                    {
                      id: 'beats',
                      label: hasVisualFramesBreakdown
                        ? t('explore:reelPlayerModal.tabs.visualBeatSheet')
                        : t('explore:reelPlayerModal.tabs.scriptBeatSheet'),
                    },
                    { id: 'transcript', label: t('explore:reelPlayerModal.tabs.transcriptCaption') },
                  ] as const
                ).map((tab) => {
                  const isSelected = activeRightTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      onClick={() => setActiveRightTab(tab.id)}
                      className={`relative pb-2.5 font-body text-[13px] font-medium transition-colors duration-[120ms] cursor-pointer whitespace-nowrap shrink-0 ${
                        isSelected ? 'text-[#F3F5F7]' : 'text-[#8D99A6] hover:text-[#F3F5F7]'
                      }`}
                    >
                      <span>{tab.label}</span>
                      {isSelected && (
                        <motion.span
                          layoutId="reel-modal-right-tab"
                          transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                          className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-[#38bdf8]"
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5 pb-2">
                {onToggleMoreLikeThis && (
                  <button
                    type="button"
                    data-testid={`details-more-like-this-btn-${activeReel.shortcode}`}
                    aria-pressed={isMoreLikeThis}
                    disabled={isUpdatingMoreLikeThis}
                    onClick={() => void onToggleMoreLikeThis(activeReel)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] border text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-60 ${
                      isMoreLikeThis
                        ? 'bg-[#38bdf8] border-[#38bdf8] text-[#0B0E11] font-semibold'
                        : 'bg-[#0B0E11] border-[#222B35] text-[#8D99A6] hover:text-[#F3F5F7] hover:border-[#38bdf8]/70'
                    }`}
                  >
                    <ThumbsUp className={`w-3 h-3 ${isMoreLikeThis ? 'fill-current' : ''}`} />
                    <span>{isMoreLikeThis ? t('explore:auto.moreLikeThis') : t('explore:feedMemoryDrawer.moreLikeThis')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleToggleVault()}
                  disabled={isSavingVault}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] border text-[11px] font-medium transition-colors cursor-pointer ${
                    activeReel.vault_saved
                      ? 'bg-[#123138] border-[#1D4D57] text-[#F3F5F7]'
                      : 'bg-[#0B0E11] border-[#222B35] text-[#8D99A6] hover:text-[#F3F5F7] hover:border-[#1D4D57]'
                  }`}
                >
                  {isSavingVault ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : activeReel.vault_saved ? (
                    <BookmarkCheck className="w-3 h-3 text-[#38bdf8]" />
                  ) : (
                    <Bookmark className="w-3 h-3" />
                  )}
                  <span>{activeReel.vault_saved ? t('explore:auto.savedInVault') : t('explore:vaultHookBank.saveToVault')}</span>
                </button>
              </div>
            </div>

            {actionNotice && (
              <div className="px-4 sm:px-6 py-2 bg-[#123138] border-b border-[#1D4D57] text-[12px] text-[#F3F5F7] flex items-center justify-between gap-2 shrink-0">
                <span>{actionNotice}</span>
                <button
                  type="button"
                  onClick={() => setActionNotice(null)}
                  className="text-[#8D99A6] hover:text-[#F3F5F7] cursor-pointer"
                  aria-label={t('explore:reelPlayerModal.dismissNotice')}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Tab Content Body (scrolls natively inside mobileBodyRef on <lg, and inside desktopBodyRef on lg+) */}
            <div
              ref={desktopBodyRef}
              className="p-4 sm:p-6 lg:flex-1 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain"
            >
              {activeRightTab === 'breakdown' && (
                <div className="flex flex-col gap-3" data-testid="reel-ai-breakdown-panel">
                  {savedBreakdown ? (
                    <>
                      {/* Block 1: HOOK FORMULA */}
                      <div className="bg-[#0B0E11] border border-[#222B35] rounded-[10px] p-3.5 flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-label text-[12px] font-bold uppercase tracking-[0.08em] text-[#8D99A6]">{t('explore:reelPlayerModal.hookFormula')}{' '}</span>
                          <button
                            type="button"
                            onClick={handleSaveHookToVault}
                            data-testid="save-hook-vault-button"
                            className={`px-2.5 py-1 rounded-[6px] border font-body text-[12px] font-medium transition-colors cursor-pointer ${
                              hookSavedToBank
                                ? 'bg-[#123138] border-[#38B27A]/60 text-[#38B27A]'
                                : 'bg-[#13181E] border-[#222B35] hover:border-[#38bdf8] text-[#F3F5F7]'
                            }`}
                          >
                            {hookSavedToBank ? t('explore:auto.savedToHookVault') : t('explore:auto.saveToHookVault')}
                          </button>
                        </div>
                        <p className="font-body text-[14px] leading-[21px] text-[#F3F5F7]">
                          {renderBracketTokenFormula(savedBreakdown.hookMechanics || activeReel.title)}
                        </p>
                      </div>

                      {/* Block 2: CONTRAST MECHANISM / VISUAL SYSTEM */}
                      <div className="bg-[#0B0E11] border border-[#222B35] rounded-[10px] p-3.5 flex flex-col gap-2">
                        <span className="font-label text-[12px] font-bold uppercase tracking-[0.08em] text-[#8D99A6]">{t('explore:reelPlayerModal.contrastMechanism')}{' '}</span>
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-baseline pt-2 border-t border-[#222B35]">
                          <span className="sm:col-span-4 font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#8D99A6]">{t('explore:reelPlayerModal.storyFraming')}{' '}</span>
                          <span className="sm:col-span-8 font-body text-[13px] leading-[19px] text-[#8D99A6]">
                            {savedBreakdown.storyStructure || t('explore:auto.contrastLedOpeningArc')}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-baseline pt-2 border-t border-[#222B35]">
                          <span className="sm:col-span-4 font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#38bdf8]">{t('explore:reelPlayerModal.visualEditingEdge')}{' '}</span>
                          <span className="sm:col-span-8 font-body text-[13px] leading-[19px] text-[#F3F5F7]">
                            {savedBreakdown.visualLightingEditingStyle ||
                              t('explore:auto.immediateVisualPatternInterruptIn')}
                          </span>
                        </div>
                      </div>

                      {/* Block 3: WHY IT OUTPERFORMED */}
                      <div className="bg-[#0B0E11] border border-[#222B35] rounded-[10px] p-3.5 flex flex-col gap-2">
                        <span className="font-label text-[12px] font-bold uppercase tracking-[0.08em] text-[#8D99A6]">{t('explore:reelPlayerModal.whyItOutperformed')}{' '}</span>
                        <ul className="flex flex-col gap-1.5 font-body text-[13px] leading-[19px] text-[#F3F5F7] list-disc pl-4">
                          {splitBullets(savedBreakdown.whyItOutperformed).map((bullet, idx) => (
                            <li key={idx}>{bullet}</li>
                          ))}
                        </ul>
                      </div>

                      {/* Block 4: REUSABLE TAKEAWAY */}
                      {savedBreakdown.reusableTakeaway ? (
                        <div className="bg-[#0B0E11] border border-[#222B35] rounded-[10px] p-3.5 flex flex-col gap-1.5">
                          <span className="font-label text-[12px] font-bold uppercase tracking-[0.08em] text-[#8D99A6]">{t('explore:reelPlayerModal.reusableTakeaway')}{' '}</span>
                          <p className="font-body text-[13px] leading-[19px] text-[#F3F5F7]">
                            {savedBreakdown.reusableTakeaway}
                          </p>
                        </div>
                      ) : null}
                    </>
                  ) : isAnalyzingVideo ? (
                    <div className="space-y-3" aria-busy="true" aria-label={t('explore:reelPlayerModal.analyzingReel')}>
                      {[1, 2, 3].map((block) => (
                        <div
                          key={block}
                          className="bg-[#0B0E11] border border-[#222B35] rounded-[10px] p-4 space-y-2.5"
                        >
                          <div className="h-3 w-28 shimmer-skeleton rounded" />
                          <div className="h-4 w-11/12 shimmer-skeleton rounded" />
                          <div className="h-3.5 w-3/4 shimmer-skeleton rounded" />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="bg-[#0B0E11] border border-dashed border-[#222B35] rounded-[10px] p-6 text-center flex flex-col items-center justify-center">
                      <Wand2 className="h-7 w-7 text-[#38bdf8] mb-2.5" />
                      <p className="text-[14px] font-semibold text-[#F3F5F7]">{t('explore:reelPlayerModal.readyToDissectThisReel')}{' '}</p>
                      <p className="mt-1 text-[13px] text-[#8D99A6] max-w-sm">{t('explore:reelPlayerModal.generateAndCacheTheStructuredHook')}{' '}</p>
                      <button
                        type="button"
                        data-testid="analyze-video-button"
                        onClick={() => void handleAnalyzeVideoClick()}
                        disabled={isAnalyzingVideo}
                        className="mt-4 inline-flex items-center gap-1.5 rounded-[6px] bg-[#38bdf8] px-4 py-2 text-[12px] font-semibold text-[#0B0E11] hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer"
                      >
                        <Wand2 className="h-3.5 w-3.5" />
                        <span>{t('explore:reelPlayerModal.deepBreakdown')}</span>
                        <span className="rounded px-1 py-0.5 font-mono text-[10px] font-semibold bg-black/15 text-[#0B0E11]/80 tabular-nums">
                          2 cr
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {activeRightTab === 'beats' && (
                <div className="flex flex-col gap-2.5" data-testid="reel-visual-beats-panel">
                  {savedBreakdown && savedBreakdown.pacingAndRetentionBeats.length > 0 ? (
                    savedBreakdown.pacingAndRetentionBeats.map((beat, idx) => {
                      const parsed = parseVisualBeatItem(beat, idx);
                      return (
                        <div
                          key={idx}
                          className="bg-[#0B0E11] border border-[#222B35] rounded-[10px] p-3.5 flex items-start justify-between gap-3"
                        >
                          <span className="font-mono text-[11px] font-medium text-[#38bdf8] tabular-nums shrink-0 pt-0.5">
                            {parsed.timecode}
                          </span>
                          <div className="min-w-0 flex-1 flex flex-col gap-1 break-words">
                            {(parsed.label || parsed.wordCountEst) && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                {parsed.label ? (
                                  <span className="font-label text-[12px] font-semibold text-[#F3F5F7]">
                                    {parsed.label}
                                  </span>
                                ) : null}
                                {parsed.wordCountEst ? (
                                  <span className="rounded px-1.5 py-0.5 bg-[#123138] border border-[#1D4D57] font-mono text-[10px] text-[#8D99A6] tabular-nums">
                                    ~{parsed.wordCountEst}w
                                  </span>
                                ) : null}
                              </div>
                            )}
                            <span className="font-body text-[13px] leading-[19px] text-[#F3F5F7] break-words">
                              {parsed.text}
                            </span>
                            {parsed.cue ? (
                              <span className="font-body text-[11px] leading-[16px] text-[#8D99A6] break-words">{t('explore:reelPlayerModal.cue')}{' '}{parsed.cue}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="bg-[#0B0E11] border border-dashed border-[#222B35] rounded-[10px] p-6 text-center flex flex-col items-center">
                      <p className="text-[13px] text-[#8D99A6]">
                        {hasVisualFramesBreakdown
                          ? t('explore:auto.noVisualBeatSheetExtracted')
                          : t('explore:auto.noBeatSheetExtractedYet')}
                      </p>
                      <button
                        type="button"
                        onClick={() => void runVideoAnalysis(true)}
                        disabled={isAnalyzingVideo}
                        className="mt-3 inline-flex items-center gap-1.5 rounded-[6px] bg-[#38bdf8] px-3.5 py-1.5 text-[12px] font-semibold text-[#0B0E11] cursor-pointer disabled:opacity-50"
                      >
                        <span>
                          {isAnalyzingVideo
                            ? t('explore:reelPlayerModal.analyzing')
                            : hasVisualFramesBreakdown
                              ? t('explore:auto.generateVisualBeatSheet')
                              : t('explore:auto.generateBeatSheet')}
                        </span>
                        {!isAnalyzingVideo && (
                          <span className="rounded px-1 py-0.5 font-mono text-[10px] font-semibold bg-black/15 text-[#0B0E11]/80 tabular-nums">
                            2 cr
                          </span>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {activeRightTab === 'transcript' && (
                <div className="flex flex-col gap-3" data-testid="reel-transcript-caption-panel">
                  <div className="bg-[#0B0E11] border border-[#222B35] rounded-[10px] p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-label text-[12px] font-bold uppercase tracking-[0.08em] text-[#8D99A6]">{t('explore:reelPlayerModal.spokenTranscript')}{' '}</span>
                      <div className="flex items-center gap-1.5">
                        {!activeReel.transcript?.trim() && (
                          <button
                            type="button"
                            onClick={() => void handleFetchTranscript()}
                            disabled={isFetchingTranscript}
                            className="px-2.5 py-1 rounded-[6px] bg-[#123138] border border-[#1D4D57] text-[11px] font-medium text-[#F3F5F7] hover:border-[#38bdf8] cursor-pointer disabled:opacity-50"
                          >
                            {isFetchingTranscript ? t('explore:auto.transcribing') : t('explore:auto.extractTranscript')}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleCopyPromptSummary()}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] bg-[#13181E] border border-[#222B35] hover:border-[#38bdf8] text-[11px] font-medium text-[#F3F5F7] cursor-pointer"
                        >
                          {copiedPrompt ? (
                            <Check className="w-3 h-3 text-[#38B27A]" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{copiedPrompt ? t('explore:referenceVault.copied') : t('explore:auto.copyPrompt')}</span>
                        </button>
                      </div>
                    </div>
                    <p className="font-body text-[13px] leading-[20px] text-[#F3F5F7] whitespace-pre-wrap">
                      {activeReel.transcript?.trim() ||
                        t('explore:auto.transcriptNotExtractedYetClick')}
                    </p>
                  </div>

                  <div className="bg-[#0B0E11] border border-[#222B35] rounded-[10px] p-4 space-y-2">
                    <span className="font-label text-[12px] font-bold uppercase tracking-[0.08em] text-[#8D99A6]">{t('explore:reelPlayerModal.instagramCaption')}{' '}</span>
                    <p className="font-body text-[13px] leading-[20px] text-[#8D99A6] whitespace-pre-wrap">
                      {activeReel.caption?.trim() || t('explore:auto.noCaptionProvidedOnThis')}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Clean 2-Button Primary Hierarchy + Compact Overflow Menu */}
            <footer className="px-4 sm:px-6 py-3.5 border-t border-[#222B35] bg-[#13181E] shrink-0 flex items-center justify-between gap-2">
              <div ref={moreMenuRef} className="relative shrink-0">
                <button
                  type="button"
                  data-testid="modal-more-actions-button"
                  aria-label={t('explore:reelPlayerModal.moreActions')}
                  aria-haspopup="menu"
                  aria-expanded={moreMenuOpen}
                  onClick={() => setMoreMenuOpen((prev) => !prev)}
                  className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] rounded-[8px] border border-[#222B35] bg-[#0B0E11] hover:border-[#38bdf8]/60 text-[#CBD5E1] hover:text-[#F3F5F7] transition-colors cursor-pointer"
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>

                {moreMenuOpen && (
                  <div
                    role="menu"
                    data-testid="modal-more-actions-menu"
                    className="absolute bottom-full left-0 mb-2 w-56 rounded-[10px] border border-[#222B35] bg-[#0E1318] shadow-2xl p-1.5 z-40 flex flex-col gap-0.5"
                  >
                    {onSendToBoardAgent && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          void handleSendToBoardAgentClick();
                        }}
                        disabled={isSendingToBoard}
                        data-testid="send-to-board-agent-button"
                        className="w-full flex items-center gap-2 min-h-[44px] sm:min-h-[36px] px-3 rounded-[7px] text-left text-[12px] font-medium text-[#F3F5F7] hover:bg-white/[0.06] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {isSendingToBoard && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
                        <span>{t('explore:reelPlayerModal.sendToAiAgentBoard')}</span>
                      </button>
                    )}

                    <a
                      role="menuitem"
                      href={safePermalink}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setMoreMenuOpen(false)}
                      className="w-full flex items-center justify-between gap-2 min-h-[44px] sm:min-h-[36px] px-3 rounded-[7px] text-[12px] font-medium text-[#CBD5E1] hover:text-[#F3F5F7] hover:bg-white/[0.06] transition-colors"
                    >
                      <span>{t('explore:reelPlayerModal.openOnInstagram')}</span>
                      <ExternalLink className="w-3.5 h-3.5 shrink-0 text-[#8D99A6]" />
                    </a>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        void handleCopyPromptSummary();
                      }}
                      className="w-full flex items-center justify-between gap-2 min-h-[44px] sm:min-h-[36px] px-3 rounded-[7px] text-left text-[12px] font-medium text-[#CBD5E1] hover:text-[#F3F5F7] hover:bg-white/[0.06] transition-colors cursor-pointer"
                    >
                      <span>{copiedPrompt ? t('explore:auto.copiedPrompt') : t('explore:auto.copyPromptSummary')}</span>
                      {copiedPrompt ? (
                        <Check className="w-3.5 h-3.5 shrink-0 text-[#38B27A]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 shrink-0 text-[#8D99A6]" />
                      )}
                    </button>
                  </div>
                )}
              </div>

              <div className="flex-1 sm:flex-none flex items-center justify-end gap-2 min-w-0">
                {!(
                  !savedBreakdown &&
                  !isAnalyzingVideo &&
                  (activeRightTab === 'breakdown' || activeRightTab === 'beats')
                ) && (
                  <button
                    type="button"
                    data-testid="modal-breakdown-cta-button"
                    disabled={isAnalyzingVideo}
                    onClick={handleBreakdownCtaClick}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3.5 rounded-[8px] border border-[#222B35] bg-[#0B0E11] hover:border-[#2BB3C0]/60 text-[#F3F5F7] font-body text-[12px] font-medium transition-colors duration-[120ms] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    {isAnalyzingVideo ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-[#38bdf8]" />
                        <span>{t('explore:reelPlayerModal.analyzing')}</span>
                      </>
                    ) : savedBreakdown ? (
                      <>
                        <span>{t('explore:reelPlayerModal.viewBreakdown')}</span>
                        <span className="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold bg-[#123138] text-[#7DE3ED] tabular-nums">
                          0 cr
                        </span>
                      </>
                    ) : (
                      <>
                        <Wand2 className="w-3.5 h-3.5 shrink-0 text-[#38bdf8]" />
                        <span>{t('explore:reelPlayerModal.deepBreakdown')}</span>
                        <span className="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold bg-white/[0.08] text-[#CBD5E1] tabular-nums">
                          2 cr
                        </span>
                      </>
                    )}
                  </button>
                )}

                {onDissectIntoScript && (
                  <div className="flex flex-col items-end gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={handleDissectClick}
                      data-testid="dissect-into-script-button"
                      className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-4 rounded-[8px] bg-[#38bdf8] hover:bg-[#38bdf8] text-[#0B0E11] font-body text-[12px] font-semibold transition-colors duration-[120ms] cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span>{t('explore:reelPlayerModal.adaptScript')}</span>
                      <span
                        data-testid="modal-adapt-credit-badge"
                        className="rounded px-1 py-0.5 font-mono text-[10px] font-bold bg-black/15 text-[#0B0E11]/85 tabular-nums"
                      >
                        {breakdownCreditEligible ? '3 cr' : '5 cr'}
                      </span>
                    </button>
                    {breakdownCreditEligible && (
                      <span
                        data-testid="modal-breakdown-credited-hint"
                        className="text-[10px] font-medium text-emerald-400 leading-none whitespace-nowrap"
                      >{t('explore:reelPlayerModal.n2CrBreakdownCredited')}{' '}</span>
                    )}
                  </div>
                )}
              </div>
            </footer>
          </section>
        </div>
      </motion.div>
    </motion.div>,
    document.body
  );
};
