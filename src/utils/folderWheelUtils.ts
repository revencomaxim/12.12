/**
 * Pure utility functions for the Bottom-Left Folders Mouse-Wheel Rotational Carousel.
 * Keeps wheel delta conversion, scroll clamping, active index computation, and
 * subtle 3D perspective arc transforms deterministic and unit-testable.
 */

export interface WheelDeltaInput {
  deltaX: number;
  deltaY: number;
  /** 0 = pixel, 1 = line, 2 = page (DOM WheelEvent.deltaMode) */
  deltaMode?: number;
}

export interface RotationalCardTransform {
  rotateYDeg: number;
  translateYPx: number;
  scale: number;
  opacity: number;
}

const LINE_HEIGHT_PX = 36;
const PAGE_STEP_PX = 280;

/**
 * Converts a mouse-wheel or trackpad event's deltas into horizontal scroll pixels.
 * - Scrolling down (`deltaY > 0`) or right (`deltaX > 0`) produces a POSITIVE value,
 *   advancing `scrollLeft` rightward so incoming folders glide smoothly from right to left.
 * - Scrolling up (`deltaY < 0`) or left (`deltaX < 0`) produces a NEGATIVE value,
 *   reversing `scrollLeft` leftward so previous folders glide smoothly from left to right.
 */
export function normalizeWheelDeltaToHorizontalPx(input: WheelDeltaInput): number {
  const scaleFactor =
    input.deltaMode === 1
      ? LINE_HEIGHT_PX
      : input.deltaMode === 2
        ? PAGE_STEP_PX
        : 1;

  const dx = Number.isFinite(input.deltaX) ? input.deltaX * scaleFactor : 0;
  const dy = Number.isFinite(input.deltaY) ? input.deltaY * scaleFactor : 0;

  // Prefer the dominant axis if both are non-zero (trackpad diagonal swipe),
  // otherwise sum them cleanly with slightly boosted mouse-wheel responsiveness.
  if (Math.abs(dy) >= Math.abs(dx)) {
    return dy * 1.15;
  }
  return dx * 1.15;
}

/**
 * Clamps a horizontal scroll offset within `[0, maxScrollLeft]`.
 */
export function clampFolderWheelScroll(target: number, maxScrollLeft: number): number {
  const safeMax = Math.max(0, Number.isFinite(maxScrollLeft) ? maxScrollLeft : 0);
  if (!Number.isFinite(target) || target <= 0) return 0;
  if (target >= safeMax) return safeMax;
  return target;
}

/**
 * Computes the 1-based focused folder card index (for "Scroll wheel to browse · 4 / 12").
 */
export function computeFocusedFolderIndex(params: {
  scrollLeft: number;
  maxScrollLeft: number;
  totalItems: number;
}): number {
  const total = Math.max(1, Math.floor(params.totalItems));
  if (total === 1 || params.maxScrollLeft <= 1) return 1;
  const ratio = clampFolderWheelScroll(params.scrollLeft, params.maxScrollLeft) / params.maxScrollLeft;
  const zeroBased = Math.round(ratio * (total - 1));
  return Math.max(1, Math.min(total, zeroBased + 1));
}

/**
 * Computes subtle rotational perspective arc transforms for a folder card based on
 * its normalized horizontal offset (`-1` far left .. `0` center .. `+1` far right).
 */
export function computeRotationalCardStyle(normalizedOffset: number): RotationalCardTransform {
  const clamped = Math.max(-1.25, Math.min(1.25, Number.isFinite(normalizedOffset) ? normalizedOffset : 0));
  const abs = Math.abs(clamped);
  const rotateYDeg = Number((-clamped * 11).toFixed(2));
  const translateYPx = Number((Math.min(1, abs) * Math.min(1, abs) * 7).toFixed(2));
  const scale = Number((1 - Math.min(1, abs) * 0.045).toFixed(3));
  const opacity = Number((1 - Math.min(1, abs) * 0.22).toFixed(3));

  return {
    rotateYDeg,
    translateYPx,
    scale,
    opacity,
  };
}
