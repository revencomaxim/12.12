export const SWIPE_DRAWER_CLOSE_RATIO = 0.25;
export const SWIPE_DRAWER_FLICK_VELOCITY_PX_PER_MS = 0.45;

export interface SwipeDrawerSnapInput {
  deltaPx: number;
  velocityPxPerMs: number;
  dimensionPx: number;
  isOpen: boolean;
}

export interface SwipeDrawerSnapResult {
  nextOpen: boolean;
  reason: 'threshold' | 'velocity' | 'snap-back';
}

/**
 * Clamps live pointer drag translation for the AI Agent panel.
 * Positive `deltaPx` moves along the close direction (right on desktop, down on mobile).
 * Negative `deltaPx` moves along the open direction (left on desktop, up on mobile).
 */
export function clampSwipeDragOffset(
  rawDeltaPx: number,
  dimensionPx: number,
  isOpen: boolean,
  maxRubberPx = 36
): number {
  const safeDim = Math.max(200, dimensionPx || 400);
  if (isOpen) {
    if (rawDeltaPx >= 0) {
      return Math.min(safeDim, rawDeltaPx);
    }
    return Math.max(-maxRubberPx, rawDeltaPx * 0.22);
  }
  if (rawDeltaPx <= 0) {
    return Math.max(-safeDim, rawDeltaPx);
  }
  return Math.min(maxRubberPx, rawDeltaPx * 0.2);
}

/**
 * Resolves whether releasing a drag snaps the AI Agent panel open or closed.
 * Closing requires dragging >= 25% of drawer width/height OR a fast closing flick.
 * Opening requires dragging inward >= 25% (or a fast opening flick).
 */
export function resolveSwipeDrawerSnap(input: SwipeDrawerSnapInput): SwipeDrawerSnapResult {
  const safeDim = Math.max(200, input.dimensionPx || 400);
  const thresholdPx = safeDim * SWIPE_DRAWER_CLOSE_RATIO;

  if (input.isOpen) {
    if (input.deltaPx >= thresholdPx) {
      return { nextOpen: false, reason: 'threshold' };
    }
    if (input.velocityPxPerMs >= SWIPE_DRAWER_FLICK_VELOCITY_PX_PER_MS && input.deltaPx > 12) {
      return { nextOpen: false, reason: 'velocity' };
    }
    return { nextOpen: true, reason: 'snap-back' };
  }

  if (input.deltaPx <= -thresholdPx) {
    return { nextOpen: true, reason: 'threshold' };
  }
  if (input.velocityPxPerMs <= -SWIPE_DRAWER_FLICK_VELOCITY_PX_PER_MS && input.deltaPx < -12) {
    return { nextOpen: true, reason: 'velocity' };
  }
  return { nextOpen: false, reason: 'snap-back' };
}
