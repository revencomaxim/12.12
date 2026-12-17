export const VIDEO_RADAR_BACK_TO_TOP_THRESHOLD_PX = 400;
export const VIDEO_RADAR_MOBILE_ROW_GAP_PX = 16;
export const VIDEO_RADAR_DESKTOP_ROW_GAP_PX = 20;
export const VIDEO_RADAR_TOP_RESET_SCROLL_THRESHOLD_PX = 80;

export type DiscoverNavTapAction = 'navigate_fresh' | 'scroll_top' | 'fresh_reset';

export function resolveDiscoverNavTapAction(params: {
  isOnVideoRadar: boolean;
  scrollTop: number;
}): DiscoverNavTapAction {
  if (!params.isOnVideoRadar) {
    return 'navigate_fresh';
  }
  const scrollTop = Number.isFinite(params.scrollTop) ? params.scrollTop : 0;
  if (scrollTop > VIDEO_RADAR_TOP_RESET_SCROLL_THRESHOLD_PX) {
    return 'scroll_top';
  }
  return 'fresh_reset';
}

export function shouldShowBackToTopPill(params: {
  scrollTop: number;
  isLoadingInitial: boolean;
  visibleCount: number;
  isDetailsOpen: boolean;
  isFiltersOpen?: boolean;
}): boolean {
  if (params.isLoadingInitial || params.visibleCount <= 0) return false;
  if (params.isDetailsOpen || params.isFiltersOpen) return false;
  return params.scrollTop > VIDEO_RADAR_BACK_TO_TOP_THRESHOLD_PX;
}

export function collectSeenShortcodesForFreshReset(params: {
  currentReels: ReadonlyArray<{ shortcode?: string | null }>;
  pendingSeenIds: Iterable<string>;
}): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const reel of params.currentReels) {
    const code = String(reel?.shortcode || '').trim();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    out.push(code);
  }
  for (const raw of params.pendingSeenIds) {
    const code = String(raw || '').trim();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    out.push(code);
  }
  return out;
}

export function computeVideoRadarFallbackRowHeightPx(params: {
  viewportWidth: number;
  viewportHeight: number;
  rowGapPx?: number;
}): number {
  const width = Number.isFinite(params.viewportWidth) ? params.viewportWidth : 1280;
  const height = Number.isFinite(params.viewportHeight) ? params.viewportHeight : 900;
  const gap =
    typeof params.rowGapPx === 'number' && Number.isFinite(params.rowGapPx) && params.rowGapPx >= 0
      ? params.rowGapPx
      : width < 768
        ? VIDEO_RADAR_MOBILE_ROW_GAP_PX
        : VIDEO_RADAR_DESKTOP_ROW_GAP_PX;
  if (width < 768) {
    const clampedCardHeight = Math.min(Math.max(460, Math.round(height - 160)), 740);
    return clampedCardHeight + gap;
  }
  if (width < 1024) {
    return 660 + gap;
  }
  return 640 + gap;
}
