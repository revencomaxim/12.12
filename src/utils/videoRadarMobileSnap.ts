export interface MobileSnapCardMetric {
  shortcode: string;
  top: number;
  height: number;
}

export interface ComputeMobileCenterSnapInput {
  scrollTop: number;
  viewportHeight: number;
  scrollHeight: number;
  headerHidden: boolean;
  headerHeightPx?: number;
  bottomDockHeightPx?: number;
  cards: ReadonlyArray<MobileSnapCardMetric>;
}

export interface MobileCenterSnapTarget {
  shortcode: string;
  deltaY: number;
  nextScrollTop: number;
}

export const MOBILE_SNAP_TOP_FREE_ZONE_PX = 72;
export const MOBILE_SNAP_BOTTOM_FREE_ZONE_PX = 96;
export const MOBILE_SNAP_SETTLE_DEADZONE_PX = 14;
export const MOBILE_SNAP_MAX_STEP_PX = 280;
export const MOBILE_SNAP_MIN_VISIBLE_RATIO = 0.35;

/**
 * Pure vertical center-snap calculator for mobile VideoRadar cards (< 768px).
 *
 * Keeps the top Stop-0 Search/Filters zone and bottom feed footer free of hijacking,
 * then gently settles the closest mostly-visible card so its vertical center matches
 * the usable viewport center above the mobile bottom navigation dock.
 */
export function computeMobileCenterSnapTarget(
  input: ComputeMobileCenterSnapInput
): MobileCenterSnapTarget | null {
  const scrollTop = Number.isFinite(input.scrollTop) ? input.scrollTop : 0;
  const viewportHeight = Number.isFinite(input.viewportHeight) ? input.viewportHeight : 0;
  const scrollHeight = Number.isFinite(input.scrollHeight) ? input.scrollHeight : 0;

  if (viewportHeight <= 320 || input.cards.length === 0) {
    return null;
  }

  // Never hijack Stop-0 top controls / search / filters area
  if (scrollTop <= MOBILE_SNAP_TOP_FREE_ZONE_PX) {
    return null;
  }

  // Never fight the user when resting on the bottom footer / endcap
  if (scrollHeight > 0 && scrollTop + viewportHeight >= scrollHeight - MOBILE_SNAP_BOTTOM_FREE_ZONE_PX) {
    return null;
  }

  const bottomDock = Math.max(0, Math.min(120, input.bottomDockHeightPx ?? 64));
  const usableTop = input.headerHidden
    ? 0
    : Math.max(0, Math.min(120, input.headerHeightPx ?? 0));
  const usableBottom = Math.max(usableTop + 200, viewportHeight - bottomDock);
  const usableCenterY = usableTop + (usableBottom - usableTop) / 2;

  let bestCard: { shortcode: string; deltaY: number; absDelta: number } | null = null;

  for (const card of input.cards) {
    if (!card.shortcode || card.height <= 0) continue;
    const cardTop = card.top;
    const cardBottom = card.top + card.height;
    const visibleTop = Math.max(usableTop, cardTop);
    const visibleBottom = Math.min(usableBottom, cardBottom);
    const visibleHeight = Math.max(0, visibleBottom - visibleTop);
    if (visibleHeight / card.height < MOBILE_SNAP_MIN_VISIBLE_RATIO) {
      continue;
    }

    const cardCenterY = cardTop + card.height / 2;
    const deltaY = cardCenterY - usableCenterY;
    const absDelta = Math.abs(deltaY);
    if (!bestCard || absDelta < bestCard.absDelta) {
      bestCard = { shortcode: card.shortcode, deltaY, absDelta };
    }
  }

  if (!bestCard) return null;
  if (
    bestCard.absDelta <= MOBILE_SNAP_SETTLE_DEADZONE_PX ||
    bestCard.absDelta > MOBILE_SNAP_MAX_STEP_PX
  ) {
    return null;
  }

  const maxScrollTop = Math.max(0, scrollHeight > 0 ? scrollHeight - viewportHeight : scrollTop + bestCard.deltaY);
  const rawNext = Math.round(scrollTop + bestCard.deltaY);
  const nextScrollTop = Math.max(0, Math.min(maxScrollTop, rawNext));

  if (Math.abs(nextScrollTop - scrollTop) <= 4) {
    return null;
  }

  return {
    shortcode: bestCard.shortcode,
    deltaY: Math.round(bestCard.deltaY),
    nextScrollTop,
  };
}
