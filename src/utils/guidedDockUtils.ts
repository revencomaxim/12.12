export type GuidedDockOrientation = 'horizontal' | 'vertical';

export interface GuidedDockLayout {
  /** Pixel X offset from canvas left edge, or null to use default centered top position */
  x: number | null;
  /** Pixel Y offset from canvas top edge, or null to use default top offset */
  y: number | null;
  orientation: GuidedDockOrientation;
}

export const LS_GUIDED_DOCK_LAYOUT = 'mr_board_guided_dock_layout_v1';

export const DEFAULT_GUIDED_DOCK_LAYOUT: GuidedDockLayout = {
  x: null,
  y: null,
  orientation: 'horizontal',
};

export function sanitizeGuidedDockLayout(raw: unknown): GuidedDockLayout {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_GUIDED_DOCK_LAYOUT };
  const rec = raw as Record<string, unknown>;
  const orientation: GuidedDockOrientation =
    rec.orientation === 'vertical' ? 'vertical' : 'horizontal';
  const x = typeof rec.x === 'number' && Number.isFinite(rec.x) ? Math.round(rec.x) : null;
  const y = typeof rec.y === 'number' && Number.isFinite(rec.y) ? Math.round(rec.y) : null;
  return { x, y, orientation };
}

/**
 * Clamps a floating dock's (x, y) coordinates cleanly inside its container viewport
 * so it can never be dragged off-screen or lost when toggling horizontal <-> vertical.
 */
export function computeClampedDockPosition(params: {
  x: number;
  y: number;
  dockWidth: number;
  dockHeight: number;
  containerWidth: number;
  containerHeight: number;
  padding?: number;
}): { x: number; y: number } {
  const pad = Math.max(0, params.padding ?? 12);
  const safeContainerW = Math.max(params.containerWidth || 0, 120);
  const safeContainerH = Math.max(params.containerHeight || 0, 120);
  const safeDockW = Math.max(params.dockWidth || 0, 60);
  const safeDockH = Math.max(params.dockHeight || 0, 36);

  const maxX = Math.max(pad, safeContainerW - safeDockW - pad);
  const maxY = Math.max(pad, safeContainerH - safeDockH - pad);

  const clampedX = Math.min(maxX, Math.max(pad, Math.round(params.x)));
  const clampedY = Math.min(maxY, Math.max(pad, Math.round(params.y)));

  return { x: clampedX, y: clampedY };
}
