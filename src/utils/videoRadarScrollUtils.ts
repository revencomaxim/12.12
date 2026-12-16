export const VIDEO_RADAR_BACK_TO_TOP_THRESHOLD_PX = 400;
export const VIDEO_RADAR_DISCOVER_TAP_TOP_THRESHOLD_PX = 80;
export const VIDEO_RADAR_MOBILE_ROW_GAP_PX = 16;
export const VIDEO_RADAR_DESKTOP_ROW_GAP_PX = 20;

export type DiscoverNavTapAction = 'navigate_fresh' | 'scroll_top' | 'fresh_reset';

/**
 * Resolves what tapping `Discover` (mobile bottom nav or desktop dock) should do:
 * - If navigating from another tab/sub-tab -> open VideoRadar fresh at top.
 * - If already on VideoRadar and scrolled down (> 80px) -> smooth-scroll back to top filters.
 * - If already on VideoRadar and near the top (<= 80px) -> flush seen IDs and load fresh videos.
 */
export function resolveDiscoverNavTapAction(params: {
  isOnVideoRadar: boolean;
  scrollTop: number;
  topThresholdPx?: number;
}): DiscoverNavTapAction {
  if (!params.isOnVideoRadar) {
    return 'navigate_fresh';
  }
  const threshold = params.topThresholdPx ?? VIDEO_RADAR_DISCOVER_TAP_TOP_THRESHOLD_PX;
  const y = Number.isFinite(params.scrollTop) ? params.scrollTop : 0;
  return y > threshold ? 'scroll_top' : 'fresh_reset';
}

/**
 * Determines visibility of the compact floating `↑ Filters` / `↑ Top` pill.
 */
export function shouldShowBackToTopPill(params: {
  scrollTop: number;
  thresholdPx?: number;
  isLoadingInitial: boolean;
  visibleCount: number;
  isDetailsOpen: boolean;
  isFiltersOpen?: boolean;
}): boolean {
  if (
    params.isLoadingInitial ||
    params.visibleCount <= 0 ||
    params.isDetailsOpen ||
    params.isFiltersOpen
  ) {
    return false;
  }
  const threshold = params.thresholdPx ?? VIDEO_RADAR_BACK_TO_TOP_THRESHOLD_PX;
  const y = Number.isFinite(params.scrollTop) ? params.scrollTop : 0;
  return y > threshold;
}

/**
 * Collects unique, non-empty video shortcodes currently loaded or queued so a fresh reset
 * can record and flush them as seen before fetching the next unseen batch.
 */
export function collectSeenShortcodesForFreshReset(params: {
  currentReels: ReadonlyArray<{ shortcode?: string | null }>;
  pendingSeenIds?: Iterable<string>;
}): string[] {
  const unique = new Set<string>();
  for (const reel of params.currentReels) {
    const code = String(reel?.shortcode || '').trim();
    if (code) unique.add(code);
  }
  if (params.pendingSeenIds) {
    for (const raw of params.pendingSeenIds) {
      const code = String(raw || '').trim();
      if (code) unique.add(code);
    }
  }
  return Array.from(unique);
}

/**
 * Computes fallback card row height (card height + vertical grid gap) aligned with
 * `VIDEO_RADAR_CARD_SHELL_CLASS` responsive breakpoints so DOM sliding-window placeholders
 * never misalign snap positions before a live card measurement completes.
 */
export function computeVideoRadarFallbackRowHeightPx(params: {
  viewportWidth: number;
  viewportHeight: number;
  rowGapPx?: number;
}): number {
  const vw = Number.isFinite(params.viewportWidth) ? params.viewportWidth : 1280;
  const vh = Number.isFinite(params.viewportHeight) ? params.viewportHeight : 844;
  if (vw < 768) {
    const gap = params.rowGapPx ?? VIDEO_RADAR_MOBILE_ROW_GAP_PX;
    const cardH = Math.min(Math.max(460, vh - 160), 740);
    return Math.round(cardH + gap);
  }
  const gap = params.rowGapPx ?? VIDEO_RADAR_DESKTOP_ROW_GAP_PX;
  if (vw < 1024) {
    return Math.round(660 + gap);
  }
  return Math.round(640 + gap);
}
