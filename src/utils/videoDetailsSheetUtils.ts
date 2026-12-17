export const SWIPE_MINIMIZE_THRESHOLDS = {
  bodyEngageMinDeltaYPx: 6,
  bodyVerticalRatio: 1.2,
  commitDistancePx: 110,
  commitVelocityPxPerMs: 0.55,
  minFlickDistancePx: 20,
  backdropFadeDistancePx: 320,
  minBackdropOpacity: 0.25,
} as const;

export interface SwipeMinimizeMoveInput {
  startY: number;
  startX: number;
  currentY: number;
  currentX: number;
  startedFromHandle: boolean;
  bodyScrollTop: number;
  isDragging: boolean;
}

export interface SwipeMinimizeMoveResult {
  isDragging: boolean;
  offsetY: number;
  shouldPreventDefault: boolean;
}

/**
 * Pure 1:1 finger swipe-down evaluator for the Video Details bottom sheet.
 *
 * - Starting on the top drag handle/header engages downward drag immediately.
 * - Starting inside the scrollable modal body engages ONLY when `bodyScrollTop <= 0`,
 *   `deltaY > 6`, and downward vertical intent exceeds horizontal drift by 1.2x.
 * - Upward scrolling or `bodyScrollTop > 0` leaves native modal scrolling 100% untouched.
 */
export function evaluateSwipeMinimizeMove(
  input: SwipeMinimizeMoveInput
): SwipeMinimizeMoveResult {
  const {
    startY,
    startX,
    currentY,
    currentX,
    startedFromHandle,
    bodyScrollTop,
    isDragging,
  } = input;

  const deltaY = currentY - startY;
  const deltaX = currentX - startX;

  if (isDragging) {
    return {
      isDragging: true,
      offsetY: Math.max(0, deltaY),
      shouldPreventDefault: true,
    };
  }

  if (startedFromHandle) {
    if (deltaY > 0 && deltaY >= Math.abs(deltaX) * 0.75) {
      return {
        isDragging: true,
        offsetY: deltaY,
        shouldPreventDefault: true,
      };
    }
    return {
      isDragging: false,
      offsetY: 0,
      shouldPreventDefault: false,
    };
  }

  // Inside scrollable modal body: only engage at the very top with clear downward intent
  if (
    bodyScrollTop <= 0 &&
    deltaY > SWIPE_MINIMIZE_THRESHOLDS.bodyEngageMinDeltaYPx &&
    deltaY > Math.abs(deltaX) * SWIPE_MINIMIZE_THRESHOLDS.bodyVerticalRatio
  ) {
    return {
      isDragging: true,
      offsetY: deltaY,
      shouldPreventDefault: true,
    };
  }

  return {
    isDragging: false,
    offsetY: 0,
    shouldPreventDefault: false,
  };
}

/**
 * Returns true if releasing a swipe-down drag should commit minimization
 * (`dragOffsetY > 110` or quick downward flick `velocity > 0.55 px/ms`).
 */
export function shouldCommitSwipeMinimize(dragOffsetY: number, elapsedMs: number): boolean {
  if (dragOffsetY <= 0) return false;
  if (dragOffsetY > SWIPE_MINIMIZE_THRESHOLDS.commitDistancePx) {
    return true;
  }
  if (dragOffsetY < SWIPE_MINIMIZE_THRESHOLDS.minFlickDistancePx) {
    return false;
  }
  const safeElapsed = Math.max(1, elapsedMs);
  const velocity = dragOffsetY / safeElapsed;
  return velocity > SWIPE_MINIMIZE_THRESHOLDS.commitVelocityPxPerMs;
}

/**
 * Scales backdrop opacity proportionally from 1 toward 0.25 as the sheet drags downward.
 */
export function computeSheetBackdropOpacity(dragOffsetY: number): number {
  if (dragOffsetY <= 0) return 1;
  const progress = Math.min(1, dragOffsetY / SWIPE_MINIMIZE_THRESHOLDS.backdropFadeDistancePx);
  const next = 1 - progress * (1 - SWIPE_MINIMIZE_THRESHOLDS.minBackdropOpacity);
  return Math.max(SWIPE_MINIMIZE_THRESHOLDS.minBackdropOpacity, Math.min(1, next));
}

interface SavedScrollLockSnapshot {
  savedWindowScrollY: number;
  prevBodyStyles: {
    position: string;
    top: string;
    left: string;
    right: string;
    width: string;
    overflow: string;
  };
  workspaceScroller: HTMLElement | null;
  savedContainerScrollTop: number;
  prevContainerStyles: {
    overflowY: string;
    overscrollBehavior: string;
    scrollSnapType: string;
  } | null;
}

let activeWorkspaceScrollLockCount = 0;
let activeWorkspaceScrollLockSnapshot: SavedScrollLockSnapshot | null = null;

/**
 * Returns the active reference count for workspace background scroll locks.
 * Useful for diagnostics and deterministic unit testing of nested modals/sheets.
 */
export function getWorkspaceScrollLockCount(): number {
  return activeWorkspaceScrollLockCount;
}

/**
 * Applies a reference-counted iOS Safari background scroll lock to both `document.body`
 * and the unified `[data-workspace-scroll-container="true"]` scroller without triggering
 * scroll-snap jumps on lock or unlock.
 *
 * Nested callers (e.g., Modal B opened over Sheet A) increment the lock counter;
 * original styles and scroll offsets are restored ONLY when the final active lock releases.
 */
export function lockWorkspaceBackgroundScroll(): () => void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return () => {};
  }

  activeWorkspaceScrollLockCount += 1;

  if (activeWorkspaceScrollLockCount === 1) {
    const body = document.body;
    const savedWindowScrollY = window.scrollY || 0;
    const prevBodyStyles = {
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
      overflow: body.style.overflow,
    };

    body.style.position = 'fixed';
    body.style.top = `-${savedWindowScrollY}px`;
    body.style.left = '0';
    body.style.right = '0';
    body.style.width = '100%';
    body.style.overflow = 'hidden';

    const workspaceScroller = document.querySelector<HTMLElement>(
      '[data-workspace-scroll-container="true"]'
    );
    const savedContainerScrollTop = workspaceScroller ? workspaceScroller.scrollTop : 0;
    const prevContainerStyles = workspaceScroller
      ? {
          overflowY: workspaceScroller.style.overflowY,
          overscrollBehavior: workspaceScroller.style.overscrollBehavior,
          scrollSnapType: workspaceScroller.style.scrollSnapType,
        }
      : null;

    if (workspaceScroller) {
      // Disable scroll-snap BEFORE locking overflow so browsers never snap-jump on lock
      workspaceScroller.style.scrollSnapType = 'none';
      workspaceScroller.style.overflowY = 'hidden';
      workspaceScroller.style.overscrollBehavior = 'none';
    }

    activeWorkspaceScrollLockSnapshot = {
      savedWindowScrollY,
      prevBodyStyles,
      workspaceScroller,
      savedContainerScrollTop,
      prevContainerStyles,
    };
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;

    if (activeWorkspaceScrollLockCount > 0) {
      activeWorkspaceScrollLockCount -= 1;
    }

    if (activeWorkspaceScrollLockCount === 0 && activeWorkspaceScrollLockSnapshot) {
      const snap = activeWorkspaceScrollLockSnapshot;
      activeWorkspaceScrollLockSnapshot = null;

      const body = document.body;
      body.style.position = snap.prevBodyStyles.position;
      body.style.top = snap.prevBodyStyles.top;
      body.style.left = snap.prevBodyStyles.left;
      body.style.right = snap.prevBodyStyles.right;
      body.style.width = snap.prevBodyStyles.width;
      body.style.overflow = snap.prevBodyStyles.overflow;
      if (snap.savedWindowScrollY > 0 && typeof window.scrollTo === 'function') {
        window.scrollTo(0, snap.savedWindowScrollY);
      }

      if (snap.workspaceScroller && snap.prevContainerStyles) {
        // Restore overflow & overscroll while scroll-snap is still disabled
        snap.workspaceScroller.style.overflowY = snap.prevContainerStyles.overflowY;
        snap.workspaceScroller.style.overscrollBehavior =
          snap.prevContainerStyles.overscrollBehavior;
        // Restore exact scrollTop FIRST, then re-enable scroll-snap cleanly
        snap.workspaceScroller.scrollTop = snap.savedContainerScrollTop;
        snap.workspaceScroller.style.scrollSnapType = snap.prevContainerStyles.scrollSnapType;
      }
    }
  };
}

/**
 * Pauses any playing HTML5 `<video>` element on the page (except an optional excluded element),
 * ensuring inline VideoRadar previews pause immediately when restoring Video Details.
 */
export function pauseAllInlinePageVideos(excludeEl?: HTMLVideoElement | null): void {
  if (typeof document === 'undefined') return;
  const videos = document.querySelectorAll<HTMLVideoElement>('video');
  videos.forEach((video) => {
    if (excludeEl && video === excludeEl) return;
    if (!video.paused) {
      try {
        video.pause();
      } catch {
        // Ignore playback pause errors on detached or unloaded elements
      }
    }
  });
}
