export interface TourViewportSize {
  w: number;
  h: number;
}

export interface TourTargetBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface TourCameraResult {
  scale: number;
  tx: number;
  ty: number;
  spotlight: TourTargetBox;
}

export interface ComputeTourGeometryParams {
  rect: TourTargetBox;
  viewport: TourViewportSize;
  zoomEnabled: boolean;
  prefersReducedMotion: boolean;
  cameraMode: 'wide' | 'zoom' | 'top-bar';
  zoomScale: number;
  /** True when the target lives in the fixed/sticky TopBar outside the zoomable content stage */
  isTopBarTarget?: boolean;
  /** Minimum top clearance below the floating top tour bar */
  topSafe?: number;
  /** Bottom reserve above the floating Director Dock */
  bottomReserve?: number;
  /** Minimum symmetric horizontal edge clearance inside viewport */
  edgePadX?: number;
}

/**
 * Computes balanced, non-clipping stage camera transform (scale/tx/ty) and
 * symmetrically padded spotlight coordinates for the interactive tour.
 * - Never transforms content for TopBar targets so sticky header buttons stay pinned.
 * - Keeps spotlight edges inside safe top/bottom/horizontal margins so orange borders
 *   never clip behind the header strip or bottom dock or hug asymmetrical gutters.
 */
export function computeTourSpotlightAndCamera(
  params: ComputeTourGeometryParams
): TourCameraResult {
  const {
    rect,
    viewport,
    zoomEnabled,
    prefersReducedMotion,
    cameraMode,
    zoomScale,
    isTopBarTarget = false,
    topSafe = 60,
    bottomReserve = 205,
    edgePadX = 18,
  } = params;

  const vw = Math.max(320, viewport.w);
  const vh = Math.max(420, viewport.h);
  const isDesktop = vw >= 860;
  const maxSafeBottom = Math.max(topSafe + 80, vh - bottomReserve);
  const usableHeight = Math.max(80, maxSafeBottom - topSafe);
  const usableWidth = Math.max(120, vw - edgePadX * 2);

  const shouldZoom =
    zoomEnabled &&
    !prefersReducedMotion &&
    isDesktop &&
    !isTopBarTarget &&
    cameraMode === 'zoom' &&
    zoomScale > 1;

  let scale = 1;
  let tx = 0;
  let ty = 0;

  if (shouldZoom) {
    const maxFitScaleW = (usableWidth * 0.92) / Math.max(rect.width, 1);
    const maxFitScaleH = (usableHeight * 0.88) / Math.max(rect.height, 1);
    const boundedMax = Math.min(zoomScale, maxFitScaleW, maxFitScaleH);
    if (boundedMax > 1.02) {
      scale = Number(Math.max(1.02, Math.min(1.16, boundedMax)).toFixed(3));
      const desiredCenterX = vw * 0.5;
      const desiredCenterY = topSafe + usableHeight * 0.48;
      const elCenterX = rect.left + rect.width / 2;
      const elCenterY = rect.top + rect.height / 2;

      const minTx = vw * (1 - scale);
      const minTy = vh * (1 - scale);
      tx = Math.max(minTx, Math.min(0, desiredCenterX - elCenterX * scale));
      ty = Math.max(minTy, Math.min(0, desiredCenterY - elCenterY * scale));
    }
  }

  const pad = isTopBarTarget ? 6 : 10;
  const rawLeft = rect.left * scale + tx - pad;
  const rawTop = rect.top * scale + ty - pad;
  const rawRight = (rect.left + rect.width) * scale + tx + pad;
  const rawBottom = (rect.top + rect.height) * scale + ty + pad;

  const minTop = isTopBarTarget ? 6 : topSafe;
  const minLeft = edgePadX;
  const maxRight = vw - edgePadX;

  const clampedLeft = Math.max(minLeft, Math.min(rawLeft, vw - edgePadX - 44));
  const clampedTop = Math.max(minTop, Math.min(rawTop, maxSafeBottom - 40));
  const clampedRight = Math.max(clampedLeft + 44, Math.min(rawRight, maxRight));
  const clampedBottom = Math.max(clampedTop + 40, Math.min(rawBottom, maxSafeBottom));

  return {
    scale,
    tx: Number(tx.toFixed(1)),
    ty: Number(ty.toFixed(1)),
    spotlight: {
      left: Math.round(clampedLeft),
      top: Math.round(clampedTop),
      width: Math.round(clampedRight - clampedLeft),
      height: Math.round(clampedBottom - clampedTop),
    },
  };
}
