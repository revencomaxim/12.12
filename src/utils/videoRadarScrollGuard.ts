import type { GlobalReelItem } from '../types/reelsFeed';
import { mergeDeduplicatedReelsWithCreatorWindow } from './videoRadarStateUtils';

export const OBSERVER_LOAD_MORE_COOLDOWN_MS = 800;
export const SCOUTING_RECHECK_DELAYS_MS = [3_500, 7_000] as const;
export const MAX_SCOUTING_RECHECKS = SCOUTING_RECHECK_DELAYS_MS.length;
export const DEFAULT_CAUGHT_UP_MESSAGE =
  'All caught up for now — try widening filters or check back shortly';

export interface AutoScrollGuardState {
  consecutiveEmptyLoadMore: number;
  autoScrollPaused: boolean;
  scoutingRecheckCount: number;
  isScoutingMore: boolean;
  showPullFreshButton: boolean;
  caughtUpMessage: string | null;
  lastObserverTriggerAt: number;
}

export function createInitialAutoScrollGuardState(): AutoScrollGuardState {
  return {
    consecutiveEmptyLoadMore: 0,
    autoScrollPaused: false,
    scoutingRecheckCount: 0,
    isScoutingMore: false,
    showPullFreshButton: false,
    caughtUpMessage: null,
    lastObserverTriggerAt: 0,
  };
}

/**
 * Pure guard for the bottom IntersectionObserver:
 * - Never fires while initial load or a batch request is in flight.
 * - Immediately stops firing once `autoScrollPaused` or `isScoutingMore` is active.
 * - Enforces a minimum 800ms cooldown between observer-triggered calls.
 */
export function canObserverTriggerLoadMore(params: {
  state: AutoScrollGuardState;
  isLoadingInitial: boolean;
  isLoadingMore: boolean;
  hasMoreForMode: boolean;
  nowMs?: number;
}): boolean {
  if (params.isLoadingInitial || params.isLoadingMore || !params.hasMoreForMode) {
    return false;
  }
  if (params.state.autoScrollPaused || params.state.isScoutingMore) {
    return false;
  }
  const now = params.nowMs ?? Date.now();
  if (
    params.state.lastObserverTriggerAt > 0 &&
    now - params.state.lastObserverTriggerAt < OBSERVER_LOAD_MORE_COOLDOWN_MS
  ) {
    return false;
  }
  return true;
}

export interface LoadMoreOutcomeResolution {
  next: AutoScrollGuardState;
  scheduleRecheckAfterMs: number | null;
}

/**
 * Deterministic state transition after any feed `loadMore` response settles:
 * - If net-new cards > 0: resets empty counters, resumes auto-scroll, clears scouting/caught-up states.
 * - If net-new cards === 0:
 *   - Immediately pauses automatic IntersectionObserver firing (`autoScrollPaused = true`).
 *   - If backend reports `scoutingInProgress === true` and `hasMore === true` and we have performed
 *     fewer than 2 spaced re-checks, enters calm `"Finding more niche videos..."` state and schedules
 *     the next spaced check (`3.5s`, then `7s`).
 *   - If backend reports `hasMore === false` (e.g. manual fresh scout still returned 0), stops cleanly
 *     with the honest caught-up message.
 *   - Otherwise (e.g. after 2 spaced checks still returned 0), stops polling cleanly and surfaces
 *     a clickable `"Pull Fresh Videos"` button.
 */
export function resolveAfterLoadMoreOutcome(params: {
  prev: AutoScrollGuardState;
  netNewAddedCount: number;
  scoutingInProgress: boolean;
  hasMore: boolean;
  manualTrigger?: boolean;
  caughtUpReason?: string | null;
}): LoadMoreOutcomeResolution {
  const { prev, netNewAddedCount, scoutingInProgress, hasMore, manualTrigger, caughtUpReason } =
    params;

  if (netNewAddedCount > 0) {
    if (!hasMore) {
      return {
        next: {
          ...prev,
          consecutiveEmptyLoadMore: 0,
          autoScrollPaused: true,
          scoutingRecheckCount: 0,
          isScoutingMore: false,
          showPullFreshButton: true,
          caughtUpMessage:
            (typeof caughtUpReason === 'string' && caughtUpReason.trim()) ||
            DEFAULT_CAUGHT_UP_MESSAGE,
        },
        scheduleRecheckAfterMs: null,
      };
    }
    return {
      next: {
        ...prev,
        consecutiveEmptyLoadMore: 0,
        autoScrollPaused: false,
        scoutingRecheckCount: 0,
        isScoutingMore: false,
        showPullFreshButton: false,
        caughtUpMessage: null,
      },
      scheduleRecheckAfterMs: null,
    };
  }

  const nextConsecutiveEmpty = prev.consecutiveEmptyLoadMore + 1;

  if (!hasMore) {
    return {
      next: {
        ...prev,
        consecutiveEmptyLoadMore: nextConsecutiveEmpty,
        autoScrollPaused: true,
        isScoutingMore: false,
        showPullFreshButton: false,
        caughtUpMessage:
          (typeof caughtUpReason === 'string' && caughtUpReason.trim()) ||
          DEFAULT_CAUGHT_UP_MESSAGE,
      },
      scheduleRecheckAfterMs: null,
    };
  }

  if (!manualTrigger && scoutingInProgress && prev.scoutingRecheckCount < MAX_SCOUTING_RECHECKS) {
    const delayMs = SCOUTING_RECHECK_DELAYS_MS[prev.scoutingRecheckCount] ?? null;
    if (delayMs !== null) {
      return {
        next: {
          ...prev,
          consecutiveEmptyLoadMore: nextConsecutiveEmpty,
          autoScrollPaused: true,
          scoutingRecheckCount: prev.scoutingRecheckCount + 1,
          isScoutingMore: true,
          showPullFreshButton: false,
          caughtUpMessage: null,
        },
        scheduleRecheckAfterMs: delayMs,
      };
    }
  }

  // Either 2 spaced scouting checks yielded 0, or manual trigger returned 0 with hasMore still true:
  // stop polling cleanly and show a calm clickable "Pull Fresh Videos" CTA.
  return {
    next: {
      ...prev,
      consecutiveEmptyLoadMore: nextConsecutiveEmpty,
      autoScrollPaused: true,
      isScoutingMore: false,
      showPullFreshButton: true,
      caughtUpMessage: null,
    },
    scheduleRecheckAfterMs: null,
  };
}

function normalizeCreatorHandleForSpacing(raw: string | null | undefined): string {
  return String(raw || '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase();
}

/**
 * Merges incoming reels with shortcode deduplication and rolling creator-window diversity,
 * while guaranteeing that valid unseen shortcodes from `incoming` are NEVER silently dropped
 * into stranded deck state when some reels in the batch collide with the creator window.
 * Creator-diverse items are placed first; any remaining unique shortcodes are appended after,
 * avoiding back-to-back identical creators whenever possible.
 */
export function mergeIncomingBatchWithRelaxFallback<
  T extends Pick<GlobalReelItem, 'shortcode'> & Partial<Pick<GlobalReelItem, 'creator_handle'>>,
>(
  existing: readonly T[],
  incoming: readonly T[],
  creatorWindow = 15
): {
  merged: T[];
  addedCount: number;
} {
  if (incoming.length === 0) {
    return { merged: [...existing], addedCount: 0 };
  }
  const windowed = mergeDeduplicatedReelsWithCreatorWindow(existing, incoming, creatorWindow) as T[];
  const includedCodes = new Set(windowed.map((r) => r.shortcode).filter(Boolean));
  const leftovers = incoming.filter((r) => r?.shortcode && !includedCodes.has(r.shortcode));
  if (leftovers.length === 0) {
    return { merged: windowed, addedCount: windowed.length - existing.length };
  }

  const merged = [...windowed];
  const remaining = [...leftovers];
  const seenAddedCodes = new Set(includedCodes);
  while (remaining.length > 0) {
    const lastCreator =
      merged.length > 0
        ? normalizeCreatorHandleForSpacing(merged[merged.length - 1]?.creator_handle)
        : '';
    let pickIdx = 0;
    if (lastCreator) {
      const altIdx = remaining.findIndex(
        (item) => normalizeCreatorHandleForSpacing(item?.creator_handle) !== lastCreator
      );
      if (altIdx >= 0) pickIdx = altIdx;
    }
    const [nextItem] = remaining.splice(pickIdx, 1);
    if (!nextItem?.shortcode || seenAddedCodes.has(nextItem.shortcode)) continue;
    seenAddedCodes.add(nextItem.shortcode);
    merged.push(nextItem);
  }
  return {
    merged,
    addedCount: merged.length - existing.length,
  };
}
