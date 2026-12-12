import type { CarouselAspectRatio, CarouselImageAdjustments } from './carouselPhotoUtils';

const PREVIEW_REFERENCE_WIDTH_BY_RATIO: Record<CarouselAspectRatio, number> = {
  '4:5': 440,
  '3:4': 440,
  '16:9': 680,
};

export function hasActiveImageAdjustments(adj?: CarouselImageAdjustments | null): boolean {
  if (!adj) return false;
  return (
    Math.abs((adj.brightness ?? 100) - 100) >= 1 ||
    Math.abs((adj.contrast ?? 100) - 100) >= 1 ||
    Math.abs((adj.saturation ?? 100) - 100) >= 1 ||
    (adj.blur ?? 0) > 0.05
  );
}

/**
 * Scales the preview CSS blur radius (authored against ~440px or ~680px canvas width)
 * up to the actual export canvas pixel width (e.g. 1080px or 1920px) so downloaded
 * images match the perceived softness seen in the studio preview.
 */
export function computeScaledBlurRadiusPx(
  blurPx: number,
  canvasWidth: number,
  aspectRatio: CarouselAspectRatio = '4:5'
): number {
  if (!Number.isFinite(blurPx) || blurPx <= 0.05) return 0;
  const refWidth = PREVIEW_REFERENCE_WIDTH_BY_RATIO[aspectRatio] ?? 440;
  const safeWidth = Math.max(60, canvasWidth);
  const scale = safeWidth / refWidth;
  return Math.max(0, Math.min(80, Math.round(blurPx * scale * 100) / 100));
}

function clampByte(val: number): number {
  if (val <= 0) return 0;
  if (val >= 255) return 255;
  return Math.round(val);
}

/**
 * Applies CSS-Filter-spec Brightness, Contrast, and Saturation directly to RGBA pixel data
 * without relying on Canvas2D `ctx.filter` (which is unsupported/no-op on iOS Safari WebKit).
 */
export function applyToneAdjustmentsToRgba(
  data: Uint8ClampedArray,
  adj: Pick<CarouselImageAdjustments, 'brightness' | 'contrast' | 'saturation'>
): void {
  const b = Math.max(0, (adj.brightness ?? 100) / 100);
  const c = Math.max(0, (adj.contrast ?? 100) / 100);
  const s = Math.max(0, (adj.saturation ?? 100) / 100);

  const hasB = Math.abs(b - 1) >= 0.005;
  const hasC = Math.abs(c - 1) >= 0.005;
  const hasS = Math.abs(s - 1) >= 0.005;

  if (!hasB && !hasC && !hasS) return;

  // W3C CSS Filter Effects feColorMatrix type="saturate" coefficients (Rec.709 luminance)
  const sr00 = 0.2126 + 0.7874 * s;
  const sr01 = 0.7152 - 0.7152 * s;
  const sr02 = 0.0722 - 0.0722 * s;
  const sr10 = 0.2126 - 0.2126 * s;
  const sr11 = 0.7152 + 0.2848 * s;
  const sr12 = 0.0722 - 0.0722 * s;
  const sr20 = 0.2126 - 0.2126 * s;
  const sr21 = 0.7152 - 0.7152 * s;
  const sr22 = 0.0722 + 0.9278 * s;

  for (let i = 0; i < data.length; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let bl = data[i + 2];

    if (hasB) {
      r = clampByte(r * b);
      g = clampByte(g * b);
      bl = clampByte(bl * b);
    }

    if (hasC) {
      r = clampByte((r - 127.5) * c + 127.5);
      g = clampByte((g - 127.5) * c + 127.5);
      bl = clampByte((bl - 127.5) * c + 127.5);
    }

    if (hasS) {
      const nr = r * sr00 + g * sr01 + bl * sr02;
      const ng = r * sr10 + g * sr11 + bl * sr12;
      const nb = r * sr20 + g * sr21 + bl * sr22;
      r = clampByte(nr);
      g = clampByte(ng);
      bl = clampByte(nb);
    }

    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = bl;
  }
}

/**
 * Computes 3 optimal box-blur radii whose repeated convolution matches a Gaussian
 * with standard deviation `sigma` (Kovesi 2010).
 */
export function computeGaussianBoxRadii(sigma: number, passes = 3): number[] {
  if (!Number.isFinite(sigma) || sigma <= 0.15) return [];
  const wIdeal = Math.sqrt((12 * sigma * sigma) / passes + 1);
  let wl = Math.floor(wIdeal);
  if (wl % 2 === 0) wl--;
  if (wl < 1) wl = 1;
  const wu = wl + 2;
  const mIdeal =
    (12 * sigma * sigma - passes * wl * wl - 4 * passes * wl - 3 * passes) / (-4 * wl - 4);
  const m = Math.round(mIdeal);

  const radii: number[] = [];
  for (let i = 0; i < passes; i++) {
    const size = i < m ? wl : wu;
    const radius = Math.max(0, (size - 1) >> 1);
    if (radius > 0) radii.push(radius);
  }
  if (radii.length === 0 && sigma >= 0.4) {
    radii.push(1);
  }
  return radii;
}

function boxBlurHorizontalEdgeClamped(
  src: Uint8ClampedArray,
  dst: Uint8ClampedArray,
  width: number,
  height: number,
  radius: number,
  blurAlpha: boolean
): void {
  const windowSize = radius * 2 + 1;
  const halfWin = windowSize >> 1;
  const maxX = width - 1;

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width * 4;
    let accR = 0;
    let accG = 0;
    let accB = 0;
    let accA = 0;

    for (let k = -radius; k <= radius; k++) {
      const sx = k < 0 ? 0 : k > maxX ? maxX : k;
      const idx = rowOffset + sx * 4;
      accR += src[idx];
      accG += src[idx + 1];
      accB += src[idx + 2];
      if (blurAlpha) accA += src[idx + 3];
    }

    for (let x = 0; x < width; x++) {
      const outIdx = rowOffset + x * 4;
      dst[outIdx] = ((accR + halfWin) / windowSize) | 0;
      dst[outIdx + 1] = ((accG + halfWin) / windowSize) | 0;
      dst[outIdx + 2] = ((accB + halfWin) / windowSize) | 0;
      if (blurAlpha) {
        dst[outIdx + 3] = ((accA + halfWin) / windowSize) | 0;
      } else {
        dst[outIdx + 3] = src[outIdx + 3];
      }

      const addX = x + radius + 1;
      const remX = x - radius;
      const addIdx = rowOffset + (addX > maxX ? maxX : addX) * 4;
      const remIdx = rowOffset + (remX < 0 ? 0 : remX) * 4;

      accR += src[addIdx] - src[remIdx];
      accG += src[addIdx + 1] - src[remIdx + 1];
      accB += src[addIdx + 2] - src[remIdx + 2];
      if (blurAlpha) accA += src[addIdx + 3] - src[remIdx + 3];
    }
  }
}

function boxBlurVerticalEdgeClamped(
  src: Uint8ClampedArray,
  dst: Uint8ClampedArray,
  width: number,
  height: number,
  radius: number,
  blurAlpha: boolean
): void {
  const windowSize = radius * 2 + 1;
  const halfWin = windowSize >> 1;
  const stride = width * 4;
  const maxY = height - 1;

  for (let x = 0; x < width; x++) {
    const colOffset = x * 4;
    let accR = 0;
    let accG = 0;
    let accB = 0;
    let accA = 0;

    for (let k = -radius; k <= radius; k++) {
      const sy = k < 0 ? 0 : k > maxY ? maxY : k;
      const idx = sy * stride + colOffset;
      accR += src[idx];
      accG += src[idx + 1];
      accB += src[idx + 2];
      if (blurAlpha) accA += src[idx + 3];
    }

    for (let y = 0; y < height; y++) {
      const outIdx = y * stride + colOffset;
      dst[outIdx] = ((accR + halfWin) / windowSize) | 0;
      dst[outIdx + 1] = ((accG + halfWin) / windowSize) | 0;
      dst[outIdx + 2] = ((accB + halfWin) / windowSize) | 0;
      if (blurAlpha) {
        dst[outIdx + 3] = ((accA + halfWin) / windowSize) | 0;
      } else {
        dst[outIdx + 3] = src[outIdx + 3];
      }

      const addY = y + radius + 1;
      const remY = y - radius;
      const addIdx = (addY > maxY ? maxY : addY) * stride + colOffset;
      const remIdx = (remY < 0 ? 0 : remY) * stride + colOffset;

      accR += src[addIdx] - src[remIdx];
      accG += src[addIdx + 1] - src[remIdx + 1];
      accB += src[addIdx + 2] - src[remIdx + 2];
      if (blurAlpha) accA += src[addIdx + 3] - src[remIdx + 3];
    }
  }
}

/**
 * O(1)-per-pixel 3-pass separable edge-clamped Gaussian blur directly on RGBA pixels.
 * Avoids dark/transparent border halos and works identically across iOS Safari, Safari,
 * Firefox, and Chromium without relying on `ctx.filter`.
 */
export function applyEdgeClampedGaussianBlurRgba(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  sigmaPx: number
): void {
  if (width <= 1 || height <= 1 || !Number.isFinite(sigmaPx) || sigmaPx <= 0.15) return;
  const radii = computeGaussianBoxRadii(sigmaPx, 3);
  if (radii.length === 0) return;

  let hasTransparency = false;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] !== 255) {
      hasTransparency = true;
      break;
    }
  }

  const scratch = new Uint8ClampedArray(data.length);
  for (const r of radii) {
    boxBlurHorizontalEdgeClamped(data, scratch, width, height, r, hasTransparency);
    boxBlurVerticalEdgeClamped(scratch, data, width, height, r, hasTransparency);
  }
}

export function applyImageAdjustmentsToImageData(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  adj: CarouselImageAdjustments,
  scaledBlurPx: number
): void {
  applyToneAdjustmentsToRgba(data, adj);
  if (scaledBlurPx > 0.15) {
    applyEdgeClampedGaussianBlurRgba(data, width, height, scaledBlurPx);
  }
}
