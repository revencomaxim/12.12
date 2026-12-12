export const SCROLL_REVEAL_DEFAULTS = {
  topAlwaysVisiblePx: 24,
  hideAfterScrollTopPx: 64,
  hideDownwardDeltaPx: 20,
  revealUpwardDeltaPx: 12,
  microDeltaIgnorePx: 3,
  bottomBounceGuardPx: 8,
  minVerticalOverflowPx: 20,
} as const;

export interface ScrollRevealStepInput {
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
  prevScrollTop: number;
  accumulatedDelta: number;
  isHidden: boolean;
  headerHasFocusedControl: boolean;
}

export interface ScrollRevealStepOutput {
  isHidden: boolean;
  prevScrollTop: number;
  accumulatedDelta: number;
}

/**
 * Pure hysteresis-guarded scroll-direction state machine for the global
 * workspace scroll-reveal upper header.
 *
 * Guards against:
 * - iOS Safari top elastic rubber-band bounce (`scrollTop <= 24`, including `< 0`)
 * - iOS Safari bottom elastic bounce (`scrollTop + clientHeight >= scrollHeight - 8`)
 * - CSS scroll-snap settle tremors (`|delta| < 3px`)
 * - Hiding while a header form control has focus
 */
export function evaluateScrollRevealStep(
  input: ScrollRevealStepInput
): ScrollRevealStepOutput {
  const {
    scrollTop,
    clientHeight,
    scrollHeight,
    prevScrollTop,
    accumulatedDelta,
    isHidden,
    headerHasFocusedControl,
  } = input;

  // 1. Always reveal and reset near or above the top of the scroller
  if (scrollTop <= SCROLL_REVEAL_DEFAULTS.topAlwaysVisiblePx) {
    return {
      isHidden: false,
      prevScrollTop: Math.max(0, scrollTop),
      accumulatedDelta: 0,
    };
  }

  // 2. Ignore elastic bottom bounce so bouncing off the bottom never flickers the bar
  const maxScrollableBottom = scrollHeight - SCROLL_REVEAL_DEFAULTS.bottomBounceGuardPx;
  if (scrollHeight > 0 && scrollTop + clientHeight >= maxScrollableBottom) {
    return {
      isHidden: headerHasFocusedControl ? false : isHidden,
      prevScrollTop: scrollTop,
      accumulatedDelta: 0,
    };
  }

  // 3. Keep header visible if a header input/select/textarea currently holds focus
  if (headerHasFocusedControl) {
    return {
      isHidden: false,
      prevScrollTop: scrollTop,
      accumulatedDelta: 0,
    };
  }

  const delta = scrollTop - prevScrollTop;

  // 4. Ignore micro-deltas (scroll-snap settle tremors) without losing slow continuous drag
  if (Math.abs(delta) < SCROLL_REVEAL_DEFAULTS.microDeltaIgnorePx) {
    return {
      isHidden,
      prevScrollTop,
      accumulatedDelta,
    };
  }

  // 5. Scrolling downward: accumulate downward travel and hide past thresholds
  if (delta > 0) {
    const nextAccumulated = (accumulatedDelta > 0 ? accumulatedDelta : 0) + delta;
    if (
      !isHidden &&
      scrollTop > SCROLL_REVEAL_DEFAULTS.hideAfterScrollTopPx &&
      nextAccumulated >= SCROLL_REVEAL_DEFAULTS.hideDownwardDeltaPx
    ) {
      return {
        isHidden: true,
        prevScrollTop: scrollTop,
        accumulatedDelta: 0,
      };
    }
    return {
      isHidden,
      prevScrollTop: scrollTop,
      accumulatedDelta: nextAccumulated,
    };
  }

  // 6. Scrolling upward: accumulate upward travel and reveal quickly
  const nextAccumulated = (accumulatedDelta < 0 ? accumulatedDelta : 0) + delta;
  if (isHidden && Math.abs(nextAccumulated) >= SCROLL_REVEAL_DEFAULTS.revealUpwardDeltaPx) {
    return {
      isHidden: false,
      prevScrollTop: scrollTop,
      accumulatedDelta: 0,
    };
  }

  return {
    isHidden,
    prevScrollTop: scrollTop,
    accumulatedDelta: nextAccumulated,
  };
}

/**
 * Returns true if the target element is a vertically scrollable panel that should
 * drive the global header reveal state (ignoring horizontal strips, header internals,
 * and portaled dialogs/drawers).
 */
export function isEligibleVerticalScroller(
  el: HTMLElement,
  primaryContainer: HTMLElement,
  headerEl: HTMLElement | null
): boolean {
  if (headerEl && headerEl.contains(el)) {
    return false;
  }

  // Fast path: primary workspace scroll container (zero DOM ancestry traversal or getComputedStyle)
  if (el === primaryContainer) {
    return el.scrollHeight > el.clientHeight + SCROLL_REVEAL_DEFAULTS.minVerticalOverflowPx;
  }

  if (!primaryContainer.contains(el)) {
    return false;
  }

  // Ignore any nested dialog/modal/drawer or explicitly opted-out scroller
  if (
    el.closest(
      '[role="dialog"], [aria-modal="true"], [data-scroll-reveal-ignore="true"]'
    )
  ) {
    return false;
  }

  // Must actually have meaningful vertical overflow (filters out horizontal carousels & pill strips)
  if (el.scrollHeight <= el.clientHeight + SCROLL_REVEAL_DEFAULTS.minVerticalOverflowPx) {
    return false;
  }

  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const style = window.getComputedStyle(el);
    const oy = style.overflowY;
    if (oy !== 'auto' && oy !== 'scroll' && oy !== 'overlay') {
      return false;
    }
  }

  return true;
}

/**
 * Returns true when an interactive form control inside the upper header currently has focus.
 */
export function hasFocusedHeaderControl(headerEl: HTMLElement | null): boolean {
  if (!headerEl || typeof document === 'undefined') return false;
  const active = document.activeElement as HTMLElement | null;
  if (!active || !headerEl.contains(active)) return false;
  const tag = active.tagName.toUpperCase();
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    active.getAttribute('role') === 'combobox' ||
    Boolean(active.isContentEditable)
  );
}
