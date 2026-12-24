import React, { useEffect, useRef, useState } from 'react';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { GripVertical } from 'lucide-react';
import type { TimelineBeat } from '../types/script';
import type { BeatPaceAnalysis } from '../utils/scriptUtils';
import {
  BEAT_DRAG_THRESHOLD_PX,
  MIN_BEAT_DURATION_SECONDS,
  computeDropTargetIndex,
  computeInsertionSlotIndex,
  computeResizeDurationFromDeltaPx,
} from '../utils/beatTimelineUtils';

export interface BeatTimelineBarProps {
  beats: BeatPaceAnalysis[];
  rawTimeline: TimelineBeat[];
  targetSeconds: number;
  totalEstimatedSeconds: number;
  focusedBeatId: string | null;
  onFocusBeat: (beatId: string) => void;
  onReorderBeats: (fromIndex: number, toIndex: number) => void;
  onResizeBeatDuration: (beatId: string, nextDurationSeconds: number) => void;
}

interface ActiveReorderState {
  beatId: string;
  startX: number;
  currentIndex: number;
  hasMoved: boolean;
}

interface ActiveResizeState {
  beatId: string;
  startX: number;
  startSeconds: number;
  pixelsPerSecond: number;
  lastEmittedSeconds: number;
}

export const BeatTimelineBar: React.FC<BeatTimelineBarProps> = ({
  beats,
  rawTimeline,
  targetSeconds,
  totalEstimatedSeconds,
  focusedBeatId,
  onFocusBeat,
  onReorderBeats,
  onResizeBeatDuration,
}) => {
  useRequireNamespace('studio');
  const { t } = useLanguage();
  const trackRef = useRef<HTMLDivElement | null>(null);
  const segmentRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const beatsRef = useRef(beats);
  beatsRef.current = beats;
  const onFocusBeatRef = useRef(onFocusBeat);
  onFocusBeatRef.current = onFocusBeat;
  const onReorderBeatsRef = useRef(onReorderBeats);
  onReorderBeatsRef.current = onReorderBeats;
  const onResizeBeatDurationRef = useRef(onResizeBeatDuration);
  onResizeBeatDurationRef.current = onResizeBeatDuration;

  const reorderRef = useRef<ActiveReorderState | null>(null);
  const resizeRef = useRef<ActiveResizeState | null>(null);

  const [draggingBeatId, setDraggingBeatId] = useState<string | null>(null);
  const [insertionSlot, setInsertionSlot] = useState<number | null>(null);
  const [resizingState, setResizingState] = useState<{
    beatId: string;
    seconds: number;
  } | null>(null);

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      // 1. Right-edge duration resize
      const activeResize = resizeRef.current;
      if (activeResize) {
        e.preventDefault();
        const deltaPx = e.clientX - activeResize.startX;
        const nextSeconds = computeResizeDurationFromDeltaPx(
          activeResize.startSeconds,
          deltaPx,
          activeResize.pixelsPerSecond
        );
        if (nextSeconds !== activeResize.lastEmittedSeconds) {
          activeResize.lastEmittedSeconds = nextSeconds;
          setResizingState({ beatId: activeResize.beatId, seconds: nextSeconds });
          onResizeBeatDurationRef.current(activeResize.beatId, nextSeconds);
        }
        return;
      }

      // 2. Horizontal segment drag-to-reorder
      const activeReorder = reorderRef.current;
      if (!activeReorder) return;

      const deltaX = Math.abs(e.clientX - activeReorder.startX);
      if (!activeReorder.hasMoved && deltaX < BEAT_DRAG_THRESHOLD_PX) {
        return;
      }

      e.preventDefault();
      if (!activeReorder.hasMoved) {
        activeReorder.hasMoved = true;
        setDraggingBeatId(activeReorder.beatId);
      }

      const currentBeats = beatsRef.current;
      const rects = currentBeats.map((b) => {
        const el = segmentRefs.current.get(b.beatId);
        if (!el) return { left: 0, width: 0 };
        const rect = el.getBoundingClientRect();
        return { left: rect.left, width: rect.width };
      });

      const liveIndex = currentBeats.findIndex((b) => b.beatId === activeReorder.beatId);
      const effectiveCurrentIndex = liveIndex >= 0 ? liveIndex : activeReorder.currentIndex;
      const slot = computeInsertionSlotIndex(e.clientX, rects);
      setInsertionSlot(slot);

      const targetIndex = computeDropTargetIndex(e.clientX, rects, effectiveCurrentIndex);
      if (targetIndex !== effectiveCurrentIndex) {
        activeReorder.currentIndex = targetIndex;
        onReorderBeatsRef.current(effectiveCurrentIndex, targetIndex);
      }
    };

    const handlePointerEnd = () => {
      if (resizeRef.current) {
        resizeRef.current = null;
        setResizingState(null);
      }
      const activeReorder = reorderRef.current;
      if (activeReorder) {
        const wasClick = !activeReorder.hasMoved;
        const clickedBeatId = activeReorder.beatId;
        reorderRef.current = null;
        setDraggingBeatId(null);
        setInsertionSlot(null);
        if (wasClick) {
          onFocusBeatRef.current(clickedBeatId);
        }
      }
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: false });
    window.addEventListener('pointerup', handlePointerEnd);
    window.addEventListener('pointercancel', handlePointerEnd);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerEnd);
      window.removeEventListener('pointercancel', handlePointerEnd);
    };
  }, []);

  const handleSegmentPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    beatId: string,
    index: number
  ) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (resizeRef.current) return;
    reorderRef.current = {
      beatId,
      startX: e.clientX,
      currentIndex: index,
      hasMoved: false,
    };
  };

  const handleResizePointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    beat: BeatPaceAnalysis
  ) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    e.preventDefault();

    const rawBeat = rawTimeline.find((b) => b.id === beat.beatId);
    const startSeconds =
      typeof rawBeat?.targetDurationSeconds === 'number' &&
      Number.isFinite(rawBeat.targetDurationSeconds) &&
      rawBeat.targetDurationSeconds >= MIN_BEAT_DURATION_SECONDS
        ? Math.round(rawBeat.targetDurationSeconds)
        : beat.estimatedSeconds;

    const trackWidth = trackRef.current?.getBoundingClientRect().width || 600;
    const referenceTotal = Math.max(totalEstimatedSeconds, targetSeconds, 15);
    const pixelsPerSecond = Math.max(10, Math.min(28, trackWidth / referenceTotal));

    const initialClamped = Math.max(MIN_BEAT_DURATION_SECONDS, Math.round(startSeconds || 1));
    resizeRef.current = {
      beatId: beat.beatId,
      startX: e.clientX,
      startSeconds,
      pixelsPerSecond,
      lastEmittedSeconds: startSeconds,
    };
    setResizingState({ beatId: beat.beatId, seconds: initialClamped });
  };

  const handleSegmentKeyDown = (
    e: React.KeyboardEvent<HTMLDivElement>,
    beatId: string,
    index: number
  ) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onFocusBeat(beatId);
      return;
    }
    if (e.altKey && e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault();
      onReorderBeats(index, index - 1);
      return;
    }
    if (e.altKey && e.key === 'ArrowRight' && index < beats.length - 1) {
      e.preventDefault();
      onReorderBeats(index, index + 1);
    }
  };

  const handleResizeKeyDown = (
    e: React.KeyboardEvent<HTMLDivElement>,
    beat: BeatPaceAnalysis
  ) => {
    const rawBeat = rawTimeline.find((b) => b.id === beat.beatId);
    const currentSec =
      typeof rawBeat?.targetDurationSeconds === 'number' &&
      Number.isFinite(rawBeat.targetDurationSeconds)
        ? Math.round(rawBeat.targetDurationSeconds)
        : Math.max(MIN_BEAT_DURATION_SECONDS, beat.estimatedSeconds || beat.allocatedSeconds || 1);

    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      onResizeBeatDuration(beat.beatId, currentSec + 1);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      onResizeBeatDuration(beat.beatId, Math.max(MIN_BEAT_DURATION_SECONDS, currentSec - 1));
    }
  };

  return (
    <div className="space-y-1.5">
      <div
        ref={trackRef}
        data-testid="beat-timeline-bar"
        className={`relative flex w-full min-h-[36px] h-9 rounded-md overflow-x-auto overflow-y-visible border border-[#1E2E37] bg-[#0D1418] gap-[3px] p-[3px] select-none ${
          resizingState ? 'cursor-col-resize' : draggingBeatId ? 'cursor-grabbing' : ''
        }`}
        role="group"
        aria-label={t('studio:beatTimeline.visualScriptPaceTimelineSegments')}
      >
        {beats.map((b, idx) => {
          const isSelected = focusedBeatId === b.beatId;
          const isBeingDragged = draggingBeatId === b.beatId;
          const isBeingResized = resizingState?.beatId === b.beatId;
          const showDropBefore = draggingBeatId !== null && insertionSlot === idx;
          const showDropAfter =
            draggingBeatId !== null && idx === beats.length - 1 && insertionSlot === beats.length;

          const segClasses =
            b.status === 'dragging'
              ? 'bg-[#EF4444]/80 hover:bg-[#EF4444] text-[#070B0E]'
              : b.status === 'tight'
                ? 'bg-[#2BB3C0]/75 hover:bg-[#2BB3C0] text-[#070B0E]'
                : b.status === 'empty'
                  ? 'bg-[#1C2A32] hover:bg-[#24353F] text-[#B8C7CF]'
                  : 'bg-[#10B981]/75 hover:bg-[#10B981] text-[#070B0E]';

          const flexWeight = Math.max(10, Math.round(b.sharePercent * 10));

          return (
            <div
              key={b.beatId}
              ref={(node) => {
                if (node) {
                  segmentRefs.current.set(b.beatId, node);
                } else {
                  segmentRefs.current.delete(b.beatId);
                }
              }}
              role="button"
              tabIndex={0}
              data-testid={`pace-segment-${b.beatId}`}
              data-pace-status={b.status}
              data-dragging={isBeingDragged ? 'true' : 'false'}
              data-resizing={isBeingResized ? 'true' : 'false'}
              onPointerDown={(e) => handleSegmentPointerDown(e, b.beatId, idx)}
              onKeyDown={(e) => handleSegmentKeyDown(e, b.beatId, idx)}
              style={{
                flexGrow: flexWeight,
                flexBasis: 0,
                minWidth: '58px',
              }}
              title={`${b.section} (${b.timeSegment}) · ~${b.estimatedSeconds}s (${b.wordCount}w) — ${b.reason}. ${b.suggestion}`}
              className={`group relative h-full rounded-[3px] pl-1.5 pr-3 flex items-center justify-center gap-1 text-[10px] font-mono font-bold tabular-nums touch-none transition-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${segClasses} ${
                isBeingDragged
                  ? 'ring-2 ring-white shadow-lg opacity-95 scale-[0.99] z-20 cursor-grabbing'
                  : isBeingResized
                    ? 'ring-2 ring-[#38bdf8] z-20'
                    : isSelected
                      ? 'ring-2 ring-white z-10 cursor-grab'
                      : 'cursor-grab'
              }`}
            >
              {/* Insertion drop indicator on left edge */}
              {showDropBefore && (
                <span
                  data-testid="beat-drop-indicator"
                  aria-hidden="true"
                  className="pointer-events-none absolute -left-[3px] -top-1 -bottom-1 w-[3px] rounded-full bg-white z-30"
                />
              )}

              {/* Insertion drop indicator on trailing right edge */}
              {showDropAfter && (
                <span
                  data-testid="beat-drop-indicator"
                  aria-hidden="true"
                  className="pointer-events-none absolute -right-[3px] -top-1 -bottom-1 w-[3px] rounded-full bg-white z-30"
                />
              )}

              <GripVertical
                className="w-2.5 h-2.5 opacity-45 group-hover:opacity-80 shrink-0 hidden sm:inline"
                aria-hidden="true"
              />
              <span className="truncate">{b.section}</span>
              <span
                data-testid={`pace-segment-duration-${b.beatId}`}
                className="opacity-90 shrink-0 tabular-nums"
              >
                {b.estimatedSeconds}s
              </span>

              {/* Right-Edge Resize Handle */}
              <div
                role="slider"
                tabIndex={0}
                aria-label={t('studio:auto.adjustTargetDurationFor', { v1: b.section })}
                aria-valuemin={MIN_BEAT_DURATION_SECONDS}
                aria-valuemax={180}
                aria-valuenow={b.estimatedSeconds}
                data-testid={`pace-resize-handle-${b.beatId}`}
                onPointerDown={(e) => handleResizePointerDown(e, b)}
                onKeyDown={(e) => handleResizeKeyDown(e, b)}
                onClick={(e) => e.stopPropagation()}
                title={t('studio:beatTimeline.dragRightEdgeToAdjustBeat')}
                className="absolute right-0 top-0 bottom-0 w-2.5 flex items-center justify-center cursor-col-resize touch-none group/handle z-20 rounded-r-[3px] hover:bg-black/25 focus-visible:outline-none focus-visible:bg-black/35"
              >
                <span
                  aria-hidden="true"
                  className={`w-[2px] h-3.5 rounded-full transition-opacity ${
                    isBeingResized
                      ? 'bg-white opacity-100'
                      : 'bg-current opacity-40 group-hover/handle:opacity-100'
                  }`}
                />
              </div>
            </div>
          );
        })}
      </div>

      {resizingState && (
        <div
          data-testid="beat-resize-live-readout"
          className="text-[11px] font-mono tabular-nums text-[#38bdf8] flex items-center justify-end"
        >
          {t('studio:beatTimeline.resizingTargetDuration')}{' '}{resizingState.seconds}{t('studio:beatTimeline.sTotal')}{totalEstimatedSeconds}s /{' '}
          {targetSeconds}s)
        </div>
      )}
    </div>
  );
};
