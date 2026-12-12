/**
 * Single Source of Truth for YouTuMax Site-Wide Overlay & Layer Hierarchy.
 *
 * Strict monotonic layer scale:
 *   CANVAS_NODES (10) < CANVAS_HUD (20) < APP_CHROME (30) < SIDE_DRAWER (40)
 *   < DROPDOWN_POPOVER (50) < MODAL_BACKDROP (60) < MODAL_DIALOG (70) < TOAST_TOOLTIP (80)
 *
 * Floating canvas HUDs (`CANVAS_HUD` = 20) MUST always sit below navigation chrome (30),
 * slide-over drawers (40), dropdown/popover menus (50), and modals (60/70).
 */
export const LAYER_SCALE = {
  CANVAS_NODES: 10,
  CANVAS_HUD: 20,
  APP_CHROME: 30,
  SIDE_DRAWER: 40,
  DROPDOWN_POPOVER: 50,
  MODAL_BACKDROP: 60,
  MODAL_DIALOG: 70,
  TOAST_TOOLTIP: 80,
} as const;

export type LayerKey = keyof typeof LAYER_SCALE;

export const LAYER_CLASS: Record<LayerKey, string> = {
  CANVAS_NODES: 'z-10',
  CANVAS_HUD: 'z-20',
  APP_CHROME: 'z-30',
  SIDE_DRAWER: 'z-40',
  DROPDOWN_POPOVER: 'z-50',
  MODAL_BACKDROP: 'z-[60]',
  MODAL_DIALOG: 'z-[70]',
  TOAST_TOOLTIP: 'z-[80]',
};

export const OVERLAY_ROOT_ID = 'youtumax-overlay-root';

export type OverlayTier = 'popover' | 'drawer' | 'modal';

export interface OverlayRegistryEntry {
  id: string;
  tier: OverlayTier;
  openedAt: number;
}

/**
 * Pure Overlay Coordinator reducer implementing strict mutual exclusion:
 * - Opening a `popover` closes all other open `popover` entries (only 1 dropdown/popover at a time).
 * - Opening a `drawer` closes open `popover` entries so stale menus never float over drawers.
 * - Opening a `modal` dismisses ALL open `popover` entries behind it (modal dominance).
 */
export function openOverlayEntry(
  registry: OverlayRegistryEntry[],
  entry: { id: string; tier: OverlayTier; openedAt?: number }
): OverlayRegistryEntry[] {
  let filtered = registry.filter((item) => item.id !== entry.id);

  if (entry.tier === 'popover') {
    filtered = filtered.filter((item) => item.tier !== 'popover');
  } else if (entry.tier === 'drawer') {
    filtered = filtered.filter((item) => item.tier !== 'popover');
  } else if (entry.tier === 'modal') {
    filtered = filtered.filter((item) => item.tier !== 'popover');
  }

  const last = registry[registry.length - 1];
  if (
    last &&
    last.id === entry.id &&
    last.tier === entry.tier &&
    filtered.length === registry.length - 1 &&
    (entry.openedAt === undefined || entry.openedAt === last.openedAt)
  ) {
    return registry;
  }

  const timestamp = entry.openedAt ?? Date.now();
  return [...filtered, { id: entry.id, tier: entry.tier, openedAt: timestamp }];
}

export function closeOverlayEntry(
  registry: OverlayRegistryEntry[],
  id: string
): OverlayRegistryEntry[] {
  const next = registry.filter((item) => item.id !== id);
  return next.length === registry.length ? registry : next;
}

export function closeOverlaysByTier(
  registry: OverlayRegistryEntry[],
  tier: OverlayTier
): OverlayRegistryEntry[] {
  const next = registry.filter((item) => item.tier !== tier);
  return next.length === registry.length ? registry : next;
}

export function hasActiveModalOverlay(registry: OverlayRegistryEntry[]): boolean {
  return registry.some((item) => item.tier === 'modal');
}

export interface AnchoredPopoverRect {
  top: number;
  left: number;
  bottom: number;
  right: number;
  width: number;
  height: number;
}

export interface ComputePopoverPositionParams {
  anchorRect: AnchoredPopoverRect;
  popoverWidth: number;
  popoverHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  preferredSide?: 'bottom' | 'top';
  preferredAlign?: 'start' | 'end';
  offset?: number;
  margin?: number;
}

export interface ComputedPopoverPosition {
  top: number;
  left: number;
  maxHeight: number;
  placementSide: 'bottom' | 'top';
  placementAlign: 'start' | 'end';
}

/**
 * Computes fixed viewport coordinates for `<AnchoredPopover>` with automatic
 * boundary clamping and upward/leftward flipping so menus never clip past
 * desktop or mobile viewport edges.
 */
export function computeAnchoredPopoverPosition(
  params: ComputePopoverPositionParams
): ComputedPopoverPosition {
  const {
    anchorRect,
    popoverWidth,
    popoverHeight,
    viewportWidth,
    viewportHeight,
    preferredSide = 'bottom',
    preferredAlign = 'start',
    offset = 8,
    margin = 12,
  } = params;

  const safeVw = Math.max(240, viewportWidth);
  const safeVh = Math.max(240, viewportHeight);
  const safeMaxH = Math.max(120, safeVh - margin * 2);

  const spaceBelow = Math.max(0, safeVh - anchorRect.bottom - offset - margin);
  const spaceAbove = Math.max(0, anchorRect.top - offset - margin);

  let placementSide: 'bottom' | 'top' = preferredSide;
  if (preferredSide === 'bottom') {
    if (spaceBelow < popoverHeight && spaceAbove > spaceBelow) {
      placementSide = 'top';
    }
  } else {
    if (spaceAbove < popoverHeight && spaceBelow > spaceAbove) {
      placementSide = 'bottom';
    }
  }

  const availableVertical = placementSide === 'bottom' ? spaceBelow : spaceAbove;
  const maxHeight = Math.min(safeMaxH, Math.max(120, Math.floor(availableVertical)));
  const effectiveHeight = Math.min(Math.max(40, popoverHeight), maxHeight);

  const rawTop =
    placementSide === 'bottom'
      ? anchorRect.bottom + offset
      : anchorRect.top - offset - effectiveHeight;
  const maxTop = Math.max(margin, safeVh - margin - effectiveHeight);
  const top = Math.round(Math.min(Math.max(rawTop, margin), maxTop));

  const effectiveWidth = Math.min(Math.max(140, popoverWidth), Math.max(140, safeVw - margin * 2));
  let placementAlign: 'start' | 'end' = preferredAlign;
  let rawLeft =
    preferredAlign === 'end' ? anchorRect.right - effectiveWidth : anchorRect.left;

  if (preferredAlign === 'start' && rawLeft + effectiveWidth > safeVw - margin) {
    const flippedLeft = anchorRect.right - effectiveWidth;
    if (flippedLeft >= margin) {
      placementAlign = 'end';
      rawLeft = flippedLeft;
    }
  } else if (preferredAlign === 'end' && rawLeft < margin) {
    const flippedLeft = anchorRect.left;
    if (flippedLeft + effectiveWidth <= safeVw - margin) {
      placementAlign = 'start';
      rawLeft = flippedLeft;
    }
  }

  const maxLeft = Math.max(margin, safeVw - margin - effectiveWidth);
  const left = Math.round(Math.min(Math.max(rawLeft, margin), maxLeft));

  return {
    top,
    left,
    maxHeight,
    placementSide,
    placementAlign,
  };
}
