import type { TimelineBeat } from '../types/script.ts';
import { formatTimecode, parseBeatTimeRangeSeconds } from './scriptUtils.ts';

export const BEAT_DRAG_THRESHOLD_PX = 5;
export const MIN_BEAT_DURATION_SECONDS = 1;
export const MAX_BEAT_DURATION_SECONDS = 180;

/**
 * Resolves a beat's allocated duration in whole seconds, prioritizing an explicit
 * user-resized `targetDurationSeconds`, then parsing `timeSegment`, then fallback.
 */
export function getBeatAllocatedSeconds(
  beat: Pick<TimelineBeat, 'timeSegment' | 'targetDurationSeconds'>,
  fallbackSeconds = 6
): number {
  if (
    typeof beat.targetDurationSeconds === 'number' &&
    Number.isFinite(beat.targetDurationSeconds) &&
    beat.targetDurationSeconds >= MIN_BEAT_DURATION_SECONDS
  ) {
    return Math.max(
      MIN_BEAT_DURATION_SECONDS,
      Math.min(MAX_BEAT_DURATION_SECONDS, Math.round(beat.targetDurationSeconds))
    );
  }
  return Math.max(
    MIN_BEAT_DURATION_SECONDS,
    Math.min(MAX_BEAT_DURATION_SECONDS, parseBeatTimeRangeSeconds(beat.timeSegment, fallbackSeconds))
  );
}

/**
 * Recomputes cumulative `M:SS – M:SS` time segments across all beats in order.
 */
export function recalculateTimelineTimeSegments(
  beats: TimelineBeat[],
  fallbackSeconds = 6
): TimelineBeat[] {
  let cursor = 0;
  return beats.map((beat) => {
    const duration = getBeatAllocatedSeconds(beat, fallbackSeconds);
    const start = cursor;
    const end = start + duration;
    cursor = end;
    const nextSegment = `${formatTimecode(start)} – ${formatTimecode(end)}`;
    if (beat.timeSegment === nextSegment) {
      return beat;
    }
    return {
      ...beat,
      timeSegment: nextSegment,
    };
  });
}

/**
 * Immutably reorders a beat from `fromIndex` to `toIndex` and recalculates all
 * cumulative start/end timestamps in the new order.
 */
export function reorderTimelineBeats(
  beats: TimelineBeat[],
  fromIndex: number,
  toIndex: number
): TimelineBeat[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= beats.length ||
    toIndex >= beats.length
  ) {
    return beats;
  }
  const next = [...beats];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return recalculateTimelineTimeSegments(next);
}

/**
 * Resizes a beat's target duration in whole seconds (minimum 1s) and recalculates
 * cumulative start/end timestamps across the full timeline.
 */
export function resizeTimelineBeatDuration(
  beats: TimelineBeat[],
  beatId: string,
  nextDurationSeconds: number
): TimelineBeat[] {
  const clamped = Math.max(
    MIN_BEAT_DURATION_SECONDS,
    Math.min(MAX_BEAT_DURATION_SECONDS, Math.round(nextDurationSeconds))
  );
  let found = false;
  const updated = beats.map((beat) => {
    if (beat.id !== beatId) return beat;
    found = true;
    return {
      ...beat,
      targetDurationSeconds: clamped,
    };
  });
  if (!found) return beats;
  return recalculateTimelineTimeSegments(updated);
}

/**
 * Converts a horizontal resize pointer delta into a clamped whole-second duration (>= 1s).
 */
export function computeResizeDurationFromDeltaPx(
  startSeconds: number,
  deltaPx: number,
  pixelsPerSecond: number
): number {
  const safePps = Number.isFinite(pixelsPerSecond) && pixelsPerSecond > 0 ? pixelsPerSecond : 14;
  const safeStart = Number.isFinite(startSeconds) ? Math.max(0, startSeconds) : 1;
  const rawNext = Math.round(safeStart + deltaPx / safePps);
  return Math.max(MIN_BEAT_DURATION_SECONDS, Math.min(MAX_BEAT_DURATION_SECONDS, rawNext));
}

export interface SegmentBounds {
  left: number;
  width: number;
}

/**
 * Given the current pointer X coordinate and rendered segment bounds, computes the
 * target beat index for live drag reordering (returns 0..segmentRects.length - 1).
 */
export function computeDropTargetIndex(
  pointerX: number,
  segmentRects: SegmentBounds[],
  activeIndex: number
): number {
  if (segmentRects.length <= 1) return 0;
  for (let i = 0; i < segmentRects.length; i += 1) {
    const rect = segmentRects[i];
    const midpoint = rect.left + rect.width / 2;
    if (pointerX < midpoint) {
      return i;
    }
  }
  return Math.max(0, Math.min(segmentRects.length - 1, activeIndex >= 0 ? segmentRects.length - 1 : 0));
}

/**
 * Computes the visual insertion slot index (0..length) for drawing the drop indicator bar
 * between segments while dragging.
 */
export function computeInsertionSlotIndex(
  pointerX: number,
  segmentRects: SegmentBounds[]
): number {
  for (let i = 0; i < segmentRects.length; i += 1) {
    const rect = segmentRects[i];
    const midpoint = rect.left + rect.width / 2;
    if (pointerX < midpoint) {
      return i;
    }
  }
  return segmentRects.length;
}
