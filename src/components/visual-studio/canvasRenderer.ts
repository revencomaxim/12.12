import { getCuratedFont } from './tastePacks';
import {
  getExportDimensions,
  type ColorGradeSettings,
  type GraphicOverlayLayer,
  type TextLayer,
  type VisualAspectRatio,
  type VisualLayoutMode,
  type VisualSlide,
} from './types';

export interface CanvasSlotRect {
  slotIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
}

export interface LayerHitBox {
  id: string;
  kind: 'text' | 'graphic';
  /** Bounding box in 0..1 normalized coordinates */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SnapGuidesState {
  verticalCenter: boolean;
  horizontalCenter: boolean;
}

export interface RenderSlideOptions {
  width: number;
  height: number;
  aspectRatio: VisualAspectRatio;
  /** Map of slotIndex -> loaded HTMLImageElement / ImageBitmap */
  loadedImages?: Record<number, CanvasImageSource | null | undefined>;
  showSafeZones?: boolean;
  activeLayerId?: string | null;
  snapGuides?: SnapGuidesState | null;
  compareOriginal?: boolean;
}

export function computeLayoutSlotRects(
  layoutMode: VisualLayoutMode,
  width: number,
  height: number
): CanvasSlotRect[] {
  const pad = Math.round(width * 0.045);
  const gap = Math.round(width * 0.018);

  if (layoutMode === 'split') {
    const seam = Math.max(6, Math.round(height * 0.0045));
    const halfH = Math.floor((height - seam) / 2);
    return [
      { slotIndex: 0, x: 0, y: 0, width, height: halfH, radius: 0 },
      {
        slotIndex: 1,
        x: 0,
        y: halfH + seam,
        width,
        height: height - halfH - seam,
        radius: 0,
      },
    ];
  }

  if (layoutMode === 'contact3') {
    const innerW = width - pad * 2;
    const innerH = height - pad * 2;
    const topH = Math.round(innerH * 0.56);
    const bottomY = pad + topH + gap;
    const bottomH = innerH - topH - gap;
    const halfW = Math.floor((innerW - gap) / 2);
    const radius = Math.round(width * 0.014);
    return [
      { slotIndex: 0, x: pad, y: pad, width: innerW, height: topH, radius },
      { slotIndex: 1, x: pad, y: bottomY, width: halfW, height: bottomH, radius },
      {
        slotIndex: 2,
        x: pad + halfW + gap,
        y: bottomY,
        width: innerW - halfW - gap,
        height: bottomH,
        radius,
      },
    ];
  }

  if (layoutMode === 'polaroid') {
    const sidePad = Math.round(width * 0.085);
    const topPad = Math.round(height * 0.09);
    const bottomPad = Math.round(height * 0.22);
    return [
      {
        slotIndex: 0,
        x: sidePad,
        y: topPad,
        width: width - sidePad * 2,
        height: height - topPad - bottomPad,
        radius: Math.round(width * 0.008),
      },
    ];
  }

  return [{ slotIndex: 0, x: 0, y: 0, width, height, radius: 0 }];
}

export function buildCanvasFilterString(grade: ColorGradeSettings): string {
  const brightness = Math.max(0.4, Math.min(1.8, 1 + grade.exposure * 0.012 + grade.highlightsShadows * 0.002));
  const contrast = Math.max(0.5, Math.min(1.9, 1 + grade.contrast * 0.011));
  const saturate = Math.max(0, Math.min(2.2, 1 + grade.saturation * 0.014));
  const sepia = grade.warmth > 0 ? Math.min(0.32, grade.warmth * 0.0045) : 0;
  const parts = [
    `brightness(${brightness.toFixed(3)})`,
    `contrast(${contrast.toFixed(3)})`,
    `saturate(${saturate.toFixed(3)})`,
  ];
  if (sepia > 0.005) {
    parts.push(`sepia(${sepia.toFixed(3)})`);
  }
  return parts.join(' ');
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.max(0, Math.min(r, Math.min(w, h) / 2));
  ctx.beginPath();
  if (radius <= 0) {
    ctx.rect(x, y, w, h);
    ctx.closePath();
    return;
  }
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function getImageNaturalSize(img: CanvasImageSource): { w: number; h: number } {
  const anyImg = img as {
    naturalWidth?: number;
    naturalHeight?: number;
    videoWidth?: number;
    videoHeight?: number;
    width?: number;
    height?: number;
  };
  const w = Number(anyImg.naturalWidth || anyImg.videoWidth || anyImg.width || 0);
  const h = Number(anyImg.naturalHeight || anyImg.videoHeight || anyImg.height || 0);
  return { w, h };
}

function drawCoverImageInSlot(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  slot: CanvasSlotRect,
  offsetX: number,
  offsetY: number,
  zoom: number,
  filterStr: string
): void {
  const { w: natW, h: natH } = getImageNaturalSize(img);
  if (!natW || !natH) return;

  const clampedZoom = Math.max(1, Math.min(2.6, zoom || 1));
  const scale = Math.max(slot.width / natW, slot.height / natH) * clampedZoom;
  const drawW = natW * scale;
  const drawH = natH * scale;
  const maxPanX = Math.max(0, (drawW - slot.width) / 2);
  const maxPanY = Math.max(0, (drawH - slot.height) / 2);
  const dx = slot.x + (slot.width - drawW) / 2 + offsetX * maxPanX;
  const dy = slot.y + (slot.height - drawH) / 2 + offsetY * maxPanY;

  ctx.save();
  drawRoundedRectPath(ctx, slot.x, slot.y, slot.width, slot.height, slot.radius);
  ctx.clip();
  if ('filter' in ctx) {
    ctx.filter = filterStr;
  }
  ctx.drawImage(img, dx, dy, drawW, drawH);
  if ('filter' in ctx) {
    ctx.filter = 'none';
  }
  ctx.restore();
}

function drawStudioEmptySlot(
  ctx: CanvasRenderingContext2D,
  slot: CanvasSlotRect,
  accentColor: string,
  width: number
): void {
  ctx.save();
  drawRoundedRectPath(ctx, slot.x, slot.y, slot.width, slot.height, slot.radius);
  ctx.clip();

  const grad = ctx.createLinearGradient(slot.x, slot.y, slot.x + slot.width, slot.y + slot.height);
  grad.addColorStop(0, '#121820');
  grad.addColorStop(0.55, '#0D1218');
  grad.addColorStop(1, '#161D26');
  ctx.fillStyle = grad;
  ctx.fillRect(slot.x, slot.y, slot.width, slot.height);

  // Subtle architectural grid lines
  const step = Math.max(48, Math.round(width * 0.08));
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
  ctx.lineWidth = Math.max(1, width / 1080);
  for (let gx = slot.x + step; gx < slot.x + slot.width; gx += step) {
    ctx.beginPath();
    ctx.moveTo(gx, slot.y);
    ctx.lineTo(gx, slot.y + slot.height);
    ctx.stroke();
  }
  for (let gy = slot.y + step; gy < slot.y + slot.height; gy += step) {
    ctx.beginPath();
    ctx.moveTo(slot.x, gy);
    ctx.lineTo(slot.x + slot.width, gy);
    ctx.stroke();
  }

  // Subtle ambient rim glow
  const glow = ctx.createRadialGradient(
    slot.x + slot.width * 0.5,
    slot.y + slot.height * 0.36,
    slot.width * 0.04,
    slot.x + slot.width * 0.5,
    slot.y + slot.height * 0.36,
    slot.width * 0.65
  );
  glow.addColorStop(0, hexToRgba(accentColor, 0.14));
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(slot.x, slot.y, slot.width, slot.height);

  ctx.restore();
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = (hex || '#E89D3C').replace('#', '').trim();
  const clampedAlpha = Math.max(0, Math.min(1, alpha));
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${clampedAlpha.toFixed(3)})`;
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return `rgba(${r}, ${g}, ${b}, ${clampedAlpha.toFixed(3)})`;
    }
  }
  return `rgba(232, 157, 60, ${clampedAlpha.toFixed(3)})`;
}

// Cached deterministic film grain tile so preview stays silky-smooth at 60fps
let cachedGrainCanvas: HTMLCanvasElement | null = null;

function getGrainTileCanvas(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (cachedGrainCanvas) return cachedGrainCanvas;
  const tile = document.createElement('canvas');
  tile.width = 160;
  tile.height = 160;
  const gctx = tile.getContext('2d');
  if (!gctx) return null;
  const imgData = gctx.createImageData(tile.width, tile.height);
  const data = imgData.data;
  let seed = 133791;
  for (let i = 0; i < data.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const v = (seed >>> 24) & 0xff;
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
    data[i + 3] = 255;
  }
  gctx.putImageData(imgData, 0, 0);
  cachedGrainCanvas = tile;
  return tile;
}

function applyPostGradePasses(
  ctx: CanvasRenderingContext2D,
  grade: ColorGradeSettings,
  width: number,
  height: number
): void {
  // 1. Warmth / Cool split toning
  if (Math.abs(grade.warmth) > 1) {
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle =
      grade.warmth > 0
        ? `rgba(255, 178, 96, ${Math.min(0.45, grade.warmth * 0.0085).toFixed(3)})`
        : `rgba(82, 162, 245, ${Math.min(0.45, Math.abs(grade.warmth) * 0.0085).toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // 2. Highlights / Shadows recovery pass
  if (Math.abs(grade.highlightsShadows) > 1) {
    ctx.save();
    if (grade.highlightsShadows > 0) {
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.22, grade.highlightsShadows * 0.0038).toFixed(3)})`;
    } else {
      ctx.globalCompositeOperation = 'multiply';
      const dark = Math.max(0.72, 1 + grade.highlightsShadows * 0.0045);
      const ch = Math.round(dark * 255);
      ctx.fillStyle = `rgb(${ch}, ${ch}, ${ch})`;
    }
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // 3. Matte Lift (lifted shadow floor)
  if (grade.matteLift > 0.5) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighten';
    const liftVal = Math.round(Math.min(54, grade.matteLift * 0.85));
    ctx.fillStyle = `rgb(${liftVal}, ${liftVal}, ${Math.min(60, liftVal + 2)})`;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // 4. Subtle Halation / Highlight Bloom
  if (grade.halation > 0.5) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const alpha = Math.min(0.32, grade.halation * 0.0045);
    const bloom = ctx.createRadialGradient(
      width * 0.5,
      height * 0.34,
      width * 0.04,
      width * 0.5,
      height * 0.34,
      Math.max(width, height) * 0.6
    );
    bloom.addColorStop(0, `rgba(255, 190, 120, ${alpha.toFixed(3)})`);
    bloom.addColorStop(0.55, `rgba(255, 128, 72, ${(alpha * 0.35).toFixed(3)})`);
    bloom.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = bloom;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // 5. Vignette
  if (grade.vignette > 0.5) {
    ctx.save();
    const alpha = Math.min(0.84, grade.vignette * 0.0092);
    const vig = ctx.createRadialGradient(
      width * 0.5,
      height * 0.5,
      width * 0.28,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.76
    );
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(0.62, `rgba(0, 0, 0, ${(alpha * 0.25).toFixed(3)})`);
    vig.addColorStop(1, `rgba(0, 0, 0, ${alpha.toFixed(3)})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // 6. 35mm Organic Film Grain
  if (grade.filmGrain > 0.5) {
    const grainTile = getGrainTileCanvas();
    if (grainTile) {
      ctx.save();
      ctx.globalCompositeOperation = 'overlay';
      ctx.globalAlpha = Math.min(0.34, grade.filmGrain * 0.0052);
      const pattern = ctx.createPattern(grainTile, 'repeat');
      if (pattern) {
        ctx.fillStyle = pattern;
        ctx.fillRect(0, 0, width, height);
      }
      ctx.restore();
    }
  }

  // 7. Top & Bottom Readability Gradient Scrim
  if (grade.readabilityScrim > 0.5) {
    const maxAlpha = Math.min(0.88, grade.readabilityScrim * 0.0098);
    ctx.save();
    const topGrad = ctx.createLinearGradient(0, 0, 0, height * 0.34);
    topGrad.addColorStop(0, `rgba(6, 9, 13, ${(maxAlpha * 0.72).toFixed(3)})`);
    topGrad.addColorStop(1, 'rgba(6, 9, 13, 0)');
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, 0, width, height * 0.34);

    const botGrad = ctx.createLinearGradient(0, height * 0.48, 0, height);
    botGrad.addColorStop(0, 'rgba(6, 9, 13, 0)');
    botGrad.addColorStop(0.55, `rgba(6, 9, 13, ${(maxAlpha * 0.58).toFixed(3)})`);
    botGrad.addColorStop(1, `rgba(6, 9, 13, ${maxAlpha.toFixed(3)})`);
    ctx.fillStyle = botGrad;
    ctx.fillRect(0, height * 0.48, width, height * 0.52);
    ctx.restore();
  }
}

function renderGraphicOverlay(
  ctx: CanvasRenderingContext2D,
  layer: GraphicOverlayLayer,
  width: number,
  height: number
): LayerHitBox | null {
  if (!layer.visible) return null;
  const s = width / 1080;
  const cx = layer.x * width;
  const cy = layer.y * height;
  const scale = Math.max(0.35, Math.min(2.6, layer.scale || 1));

  ctx.save();
  ctx.globalAlpha = Math.max(0.05, Math.min(1, layer.opacity));

  let hitBox: LayerHitBox | null = null;

  switch (layer.kind) {
    case 'viewfinder-hud': {
      const m = 58 * s;
      const bLen = 46 * s * scale;
      ctx.strokeStyle = layer.color;
      ctx.lineWidth = Math.max(1.5, layer.strokeWidth * s);
      // 4 viewfinder corner brackets
      const corners: Array<[number, number, number, number]> = [
        [m, m, 1, 1],
        [width - m, m, -1, 1],
        [m, height - m, 1, -1],
        [width - m, height - m, -1, -1],
      ];
      for (const [bx, by, dx, dy] of corners) {
        ctx.beginPath();
        ctx.moveTo(bx + dx * bLen, by);
        ctx.lineTo(bx, by);
        ctx.lineTo(bx, by + dy * bLen);
        ctx.stroke();
      }
      // Subtle center reticle
      const rSize = 18 * s * scale;
      ctx.beginPath();
      ctx.moveTo(width / 2 - rSize, height / 2);
      ctx.lineTo(width / 2 + rSize, height / 2);
      ctx.moveTo(width / 2, height / 2 - rSize);
      ctx.lineTo(width / 2, height / 2 + rSize);
      ctx.stroke();

      // Top-left REC dot + label
      const recX = m + 28 * s;
      const recY = m + 36 * s;
      ctx.fillStyle = layer.secondaryColor || '#EF4444';
      ctx.beginPath();
      ctx.arc(recX, recY, 9 * s * scale, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = layer.color;
      ctx.font = `600 ${Math.round(24 * s * scale)}px "JetBrains Mono", monospace`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillText(layer.label || 'REC', recX + 20 * s * scale, recY + 1 * s);

      ctx.textAlign = 'right';
      ctx.font = `500 ${Math.round(20 * s * scale)}px "JetBrains Mono", monospace`;
      ctx.fillText(layer.sublabel || '24FPS · 1/50 · ISO 800', width - m - 22 * s, recY + 1 * s);
      break;
    }

    case 'corner-accents': {
      const m = 48 * s;
      const bLen = 58 * s * scale;
      ctx.strokeStyle = layer.color;
      ctx.lineWidth = Math.max(1.5, layer.strokeWidth * s);
      const corners: Array<[number, number, number, number]> = [
        [m, m, 1, 1],
        [width - m, m, -1, 1],
        [m, height - m, 1, -1],
        [width - m, height - m, -1, -1],
      ];
      for (const [bx, by, dx, dy] of corners) {
        ctx.beginPath();
        ctx.moveTo(bx + dx * bLen, by);
        ctx.lineTo(bx, by);
        ctx.lineTo(bx, by + dy * bLen);
        ctx.stroke();
      }
      break;
    }

    case 'film-border-35mm': {
      const railW = 54 * s * scale;
      ctx.fillStyle = 'rgba(8, 9, 11, 0.92)';
      ctx.fillRect(0, 0, railW, height);
      ctx.fillRect(width - railW, 0, railW, height);
      // Sprocket holes
      const holeW = 24 * s * scale;
      const holeH = 34 * s * scale;
      const spacing = 74 * s * scale;
      ctx.fillStyle = 'rgba(245, 242, 232, 0.16)';
      for (let y = 36 * s; y < height - holeH; y += spacing) {
        drawRoundedRectPath(ctx, (railW - holeW) / 2, y, holeW, holeH, 5 * s);
        ctx.fill();
        drawRoundedRectPath(ctx, width - railW + (railW - holeW) / 2, y, holeW, holeH, 5 * s);
        ctx.fill();
      }
      // Edge film stock code
      ctx.save();
      ctx.translate(railW * 0.5, height * 0.5);
      ctx.rotate(-Math.PI / 2);
      ctx.fillStyle = layer.color;
      ctx.font = `600 ${Math.round(18 * s)}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(layer.label || 'KODAK 400TX · 24A', 0, 0);
      ctx.restore();
      break;
    }

    case 'polaroid-frame': {
      const side = Math.round(width * 0.068);
      const top = Math.round(height * 0.068);
      const bottom = Math.round(height * 0.195);
      ctx.fillStyle = layer.color || '#F4F1EA';
      // 4 border bars around center window
      ctx.fillRect(0, 0, width, top);
      ctx.fillRect(0, height - bottom, width, bottom);
      ctx.fillRect(0, top, side, height - top - bottom);
      ctx.fillRect(width - side, top, side, height - top - bottom);

      // Subtle inner hairline shadow
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.18)';
      ctx.lineWidth = Math.max(1.5, 2 * s);
      ctx.strokeRect(side, top, width - side * 2, height - top - bottom);

      if (layer.label) {
        ctx.fillStyle = '#1E2228';
        ctx.font = `600 ${Math.round(24 * s * scale)}px "JetBrains Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(layer.label, width / 2, height - bottom * 0.48);
      }
      break;
    }

    case 'timestamp': {
      ctx.translate(cx, cy);
      ctx.rotate((layer.rotation * Math.PI) / 180);
      const label = (layer.label || '05:14 AM · STUDIO LOG').toUpperCase();
      const fontSize = Math.round(24 * s * scale);
      ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;
      const tw = ctx.measureText(label).width;
      const padX = 22 * s * scale;
      const padY = 12 * s * scale;
      const boxW = tw + padX * 2;
      const boxH = fontSize + padY * 2;
      drawRoundedRectPath(ctx, -boxW / 2, -boxH / 2, boxW, boxH, 8 * s);
      ctx.fillStyle = 'rgba(10, 14, 19, 0.62)';
      ctx.fill();
      ctx.strokeStyle = hexToRgba(layer.color, 0.35);
      ctx.lineWidth = Math.max(1, 1.5 * s);
      ctx.stroke();

      ctx.fillStyle = layer.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 0, 1 * s);

      hitBox = {
        id: layer.id,
        kind: 'graphic',
        x: (cx - boxW / 2) / width,
        y: (cy - boxH / 2) / height,
        width: boxW / width,
        height: boxH / height,
      };
      break;
    }

    case 'hairline-divider': {
      ctx.translate(cx, cy);
      ctx.rotate((layer.rotation * Math.PI) / 180);
      const lineW = 720 * s * scale;
      ctx.strokeStyle = layer.color;
      ctx.lineWidth = Math.max(1.2, layer.strokeWidth * s);
      ctx.beginPath();
      ctx.moveTo(-lineW / 2, 0);
      ctx.lineTo(-18 * s, 0);
      ctx.moveTo(18 * s, 0);
      ctx.lineTo(lineW / 2, 0);
      ctx.stroke();

      // Center architectural diamond
      const d = 6 * s * scale;
      ctx.fillStyle = layer.color;
      ctx.beginPath();
      ctx.moveTo(0, -d);
      ctx.lineTo(d, 0);
      ctx.lineTo(0, d);
      ctx.lineTo(-d, 0);
      ctx.closePath();
      ctx.fill();

      hitBox = {
        id: layer.id,
        kind: 'graphic',
        x: (cx - lineW / 2) / width,
        y: (cy - 24 * s) / height,
        width: lineW / width,
        height: (48 * s) / height,
      };
      break;
    }

    case 'glass-callout': {
      ctx.translate(cx, cy);
      ctx.rotate((layer.rotation * Math.PI) / 180);
      const boxW = Math.min(width * 0.84, 720 * s * scale);
      const boxH = 128 * s * scale;
      drawRoundedRectPath(ctx, -boxW / 2, -boxH / 2, boxW, boxH, 24 * s * scale);
      ctx.fillStyle = 'rgba(13, 18, 25, 0.72)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = Math.max(1.5, 2 * s);
      ctx.stroke();

      // Accent dot + kicker
      const leftX = -boxW / 2 + 34 * s * scale;
      const topY = -boxH / 2 + 40 * s * scale;
      ctx.fillStyle = layer.secondaryColor || '#E89D3C';
      ctx.beginPath();
      ctx.arc(leftX, topY, 7 * s * scale, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = `600 ${Math.round(20 * s * scale)}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText((layer.label || 'KEY TAKEAWAY').toUpperCase(), leftX + 20 * s * scale, topY);

      ctx.fillStyle = layer.color;
      ctx.font = `600 ${Math.round(28 * s * scale)}px "Inter", sans-serif`;
      ctx.fillText(
        layer.sublabel || 'Save this framing for your next shoot',
        leftX - 4 * s * scale,
        topY + 46 * s * scale
      );

      hitBox = {
        id: layer.id,
        kind: 'graphic',
        x: (cx - boxW / 2) / width,
        y: (cy - boxH / 2) / height,
        width: boxW / width,
        height: boxH / height,
      };
      break;
    }

    case 'stat-bar': {
      ctx.translate(cx, cy);
      ctx.rotate((layer.rotation * Math.PI) / 180);
      const boxW = Math.min(width * 0.84, 760 * s * scale);
      const boxH = 104 * s * scale;
      drawRoundedRectPath(ctx, -boxW / 2, -boxH / 2, boxW, boxH, 16 * s * scale);
      ctx.fillStyle = 'rgba(11, 14, 17, 0.78)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = Math.max(1.2, 1.5 * s);
      ctx.stroke();

      const pad = 28 * s * scale;
      const labelY = -boxH / 2 + 34 * s * scale;
      ctx.fillStyle = layer.secondaryColor || '#F5F7FA';
      ctx.font = `600 ${Math.round(22 * s * scale)}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText((layer.label || 'RETENTION SIGNAL').toUpperCase(), -boxW / 2 + pad, labelY);

      ctx.fillStyle = layer.color;
      ctx.textAlign = 'right';
      const pct = Math.max(0, Math.min(100, Number(layer.metricValue ?? 84)));
      ctx.fillText(layer.sublabel || `${pct}%`, boxW / 2 - pad, labelY);

      const barW = boxW - pad * 2;
      const barH = 14 * s * scale;
      const barY = labelY + 30 * s * scale;
      drawRoundedRectPath(ctx, -boxW / 2 + pad, barY, barW, barH, barH / 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.fill();

      drawRoundedRectPath(ctx, -boxW / 2 + pad, barY, Math.max(barH, (barW * pct) / 100), barH, barH / 2);
      ctx.fillStyle = layer.color;
      ctx.fill();

      hitBox = {
        id: layer.id,
        kind: 'graphic',
        x: (cx - boxW / 2) / width,
        y: (cy - boxH / 2) / height,
        width: boxW / width,
        height: boxH / height,
      };
      break;
    }

    case 'hand-arrow': {
      ctx.translate(cx, cy);
      ctx.rotate((layer.rotation * Math.PI) / 180);
      ctx.scale(layer.flipX ? -scale : scale, scale);
      ctx.strokeStyle = layer.color;
      ctx.lineWidth = Math.max(2.5, layer.strokeWidth * s);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Expressive organic curved shaft
      ctx.beginPath();
      ctx.moveTo(-120 * s, 56 * s);
      ctx.bezierCurveTo(-40 * s, -48 * s, 45 * s, -44 * s, 118 * s, -6 * s);
      ctx.stroke();

      // Arrowhead
      ctx.beginPath();
      ctx.moveTo(76 * s, -36 * s);
      ctx.lineTo(122 * s, -5 * s);
      ctx.lineTo(82 * s, 32 * s);
      ctx.stroke();

      const bw = 270 * s * scale;
      const bh = 150 * s * scale;
      hitBox = {
        id: layer.id,
        kind: 'graphic',
        x: (cx - bw / 2) / width,
        y: (cy - bh / 2) / height,
        width: bw / width,
        height: bh / height,
      };
      break;
    }

    case 'underline-stroke': {
      ctx.translate(cx, cy);
      ctx.rotate((layer.rotation * Math.PI) / 180);
      ctx.scale(layer.flipX ? -scale : scale, scale);
      ctx.strokeStyle = layer.color;
      ctx.lineWidth = Math.max(3, layer.strokeWidth * s);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-220 * s, 10 * s);
      ctx.quadraticCurveTo(0, -14 * s, 220 * s, 6 * s);
      ctx.stroke();

      // Secondary subtle double-stroke echo
      ctx.lineWidth = Math.max(2, layer.strokeWidth * 0.45 * s);
      ctx.beginPath();
      ctx.moveTo(-165 * s, 22 * s);
      ctx.quadraticCurveTo(10 * s, 4 * s, 180 * s, 18 * s);
      ctx.stroke();

      const bw = 460 * s * scale;
      const bh = 60 * s * scale;
      hitBox = {
        id: layer.id,
        kind: 'graphic',
        x: (cx - bw / 2) / width,
        y: (cy - bh / 2) / height,
        width: bw / width,
        height: bh / height,
      };
      break;
    }

    case 'highlighter-swipe': {
      ctx.translate(cx, cy);
      ctx.rotate((layer.rotation * Math.PI) / 180);
      ctx.scale(scale, scale);
      const sw = 540 * s;
      const sh = 66 * s;
      ctx.fillStyle = layer.color;
      ctx.beginPath();
      ctx.moveTo(-sw / 2 + 12 * s, -sh / 2);
      ctx.lineTo(sw / 2, -sh / 2 + 4 * s);
      ctx.lineTo(sw / 2 - 14 * s, sh / 2);
      ctx.lineTo(-sw / 2, sh / 2 - 3 * s);
      ctx.closePath();
      ctx.fill();

      hitBox = {
        id: layer.id,
        kind: 'graphic',
        x: (cx - (sw * scale) / 2) / width,
        y: (cy - (sh * scale) / 2) / height,
        width: (sw * scale) / width,
        height: (sh * scale) / height,
      };
      break;
    }
  }

  ctx.restore();
  return hitBox;
}

function measureTrackedTextWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  letterSpacingPx: number
): number {
  const base = ctx.measureText(text).width;
  if (!letterSpacingPx || text.length <= 1) return base;
  return base + letterSpacingPx * (text.length - 1);
}

function drawTrackedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  align: 'left' | 'center' | 'right',
  letterSpacingPx: number,
  mode: 'fill' | 'stroke'
): void {
  if (!letterSpacingPx || Math.abs(letterSpacingPx) < 0.25) {
    ctx.textAlign = align;
    if (mode === 'stroke') {
      ctx.strokeText(text, x, y);
    } else {
      ctx.fillText(text, x, y);
    }
    return;
  }

  const totalW = measureTrackedTextWidth(ctx, text, letterSpacingPx);
  let cursorX = align === 'center' ? x - totalW / 2 : align === 'right' ? x - totalW : x;
  ctx.textAlign = 'left';
  for (const ch of text) {
    if (mode === 'stroke') {
      ctx.strokeText(ch, cursorX, y);
    } else {
      ctx.fillText(ch, cursorX, y);
    }
    cursorX += ctx.measureText(ch).width + letterSpacingPx;
  }
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  letterSpacingPx: number
): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];
  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (measureTrackedTextWidth(ctx, candidate, letterSpacingPx) <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }
  return lines;
}

function renderTextLayer(
  ctx: CanvasRenderingContext2D,
  layer: TextLayer,
  width: number,
  height: number
): LayerHitBox | null {
  if (!layer.visible || !layer.text.trim()) return null;

  const s = width / 1080;
  const fontOpt = getCuratedFont(layer.fontId);
  const fontSizePx = Math.max(12, Math.round(layer.fontSize * s));
  const letterSpacingPx = layer.letterSpacing * s;
  const maxWidth = Math.max(140 * s, layer.maxWidthRatio * width);
  const displayText = layer.uppercase ? layer.text.toUpperCase() : layer.text;

  ctx.save();
  ctx.globalAlpha = Math.max(0.05, Math.min(1, layer.opacity));
  ctx.font = `${layer.italic ? 'italic ' : ''}${layer.fontWeight} ${fontSizePx}px ${fontOpt.cssFamily}`;
  ctx.textBaseline = 'middle';

  const lines = wrapLines(ctx, displayText, maxWidth, letterSpacingPx);
  const lineStep = fontSizePx * Math.max(0.95, Math.min(2.0, layer.lineHeight || 1.15));
  const totalH = lines.length * lineStep;
  const widestLine = lines.reduce(
    (acc, line) => Math.max(acc, measureTrackedTextWidth(ctx, line, letterSpacingPx)),
    0
  );

  const cx = layer.x * width;
  const cy = layer.y * height;
  const boxW = Math.min(maxWidth, widestLine) + (layer.pillBackground ? 56 * s : 28 * s);
  const boxH = totalH + (layer.pillBackground ? 30 * s : 16 * s);

  let anchorX = cx;
  if (layer.align === 'left') {
    anchorX = cx - boxW / 2 + (layer.pillBackground ? 28 * s : 14 * s);
  } else if (layer.align === 'right') {
    anchorX = cx + boxW / 2 - (layer.pillBackground ? 28 * s : 14 * s);
  }

  if (layer.pillBackground) {
    drawRoundedRectPath(ctx, cx - boxW / 2, cy - boxH / 2, boxW, boxH, Math.min(boxH / 2, 18 * s));
    ctx.fillStyle = layer.pillColor || '#E89D3C';
    ctx.fill();
  }

  const startY = cy - totalH / 2 + lineStep / 2;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const ly = startY + i * lineStep;

    if (layer.outline) {
      ctx.lineWidth = Math.max(2, fontSizePx * 0.08);
      ctx.strokeStyle = 'rgba(7, 10, 14, 0.85)';
      ctx.lineJoin = 'round';
      drawTrackedText(ctx, line, anchorX, ly, layer.align, letterSpacingPx, 'stroke');
    }

    if (layer.shadow) {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
      ctx.shadowBlur = Math.round(14 * s);
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = Math.round(4 * s);
    } else {
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
    }

    ctx.fillStyle = layer.color;
    drawTrackedText(ctx, line, anchorX, ly, layer.align, letterSpacingPx, 'fill');
  }

  ctx.restore();

  return {
    id: layer.id,
    kind: 'text',
    x: (cx - boxW / 2) / width,
    y: (cy - boxH / 2) / height,
    width: boxW / width,
    height: boxH / height,
  };
}

export function renderInstagramSafeZones(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  aspectRatio: VisualAspectRatio
): void {
  const s = width / 1080;
  ctx.save();

  if (aspectRatio === '9:16') {
    const topBarH = Math.round(height * 0.135);
    const botBarH = Math.round(height * 0.185);
    const rightRailW = Math.round(width * 0.095);

    ctx.fillStyle = 'rgba(239, 68, 68, 0.14)';
    ctx.fillRect(0, 0, width, topBarH);
    ctx.fillRect(0, height - botBarH, width, botBarH);
    ctx.fillRect(width - rightRailW, topBarH, rightRailW, height - topBarH - botBarH);

    ctx.strokeStyle = 'rgba(248, 113, 113, 0.75)';
    ctx.lineWidth = Math.max(1.5, 2 * s);
    ctx.setLineDash([12 * s, 8 * s]);
    ctx.strokeRect(
      Math.round(width * 0.055),
      topBarH,
      width - Math.round(width * 0.055) - rightRailW,
      height - topBarH - botBarH
    );
    ctx.setLineDash([]);

    ctx.fillStyle = 'rgba(254, 202, 202, 0.92)';
    ctx.font = `600 ${Math.round(20 * s)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('IG STORY TOP UI ZONE (AVOID TEXT)', width / 2, topBarH * 0.55);
    ctx.fillText('IG REPLY & CTA BAR ZONE', width / 2, height - botBarH * 0.5);
  } else {
    const marginX = Math.round(width * 0.06);
    const marginY = Math.round(height * 0.06);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.7)';
    ctx.lineWidth = Math.max(1.5, 2 * s);
    ctx.setLineDash([12 * s, 8 * s]);
    ctx.strokeRect(marginX, marginY, width - marginX * 2, height - marginY * 2);
    ctx.setLineDash([]);

    ctx.fillStyle = 'rgba(186, 230, 253, 0.9)';
    ctx.font = `600 ${Math.round(19 * s)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('4:5 FEED SAFE MARGIN', width / 2, marginY * 0.52);
  }

  ctx.restore();
}

export function renderSlideToCanvas(
  ctx: CanvasRenderingContext2D,
  slide: VisualSlide,
  options: RenderSlideOptions
): LayerHitBox[] {
  const { width, height, aspectRatio } = options;
  const hitBoxes: LayerHitBox[] = [];

  // Base studio background
  ctx.save();
  ctx.fillStyle = slide.backgroundColor || '#0B0E11';
  ctx.fillRect(0, 0, width, height);
  ctx.restore();

  // Compute multi-photo layout slots
  const slots = computeLayoutSlotRects(slide.layoutMode, width, height);
  const filterStr = options.compareOriginal ? 'none' : buildCanvasFilterString(slide.grade);
  const accentFallback =
    slide.texts.find((t) => t.role === 'tag')?.color || '#E89D3C';

  for (const slot of slots) {
    const photoMeta = slide.photos[slot.slotIndex];
    const loadedImg = options.loadedImages?.[slot.slotIndex];
    if (loadedImg) {
      drawCoverImageInSlot(
        ctx,
        loadedImg,
        slot,
        photoMeta?.offsetX ?? 0,
        photoMeta?.offsetY ?? 0,
        photoMeta?.zoom ?? 1,
        filterStr
      );
    } else {
      drawStudioEmptySlot(ctx, slot, accentFallback, width);
    }
  }

  // If holding "Compare Original", return early with raw photo only
  if (options.compareOriginal) {
    return hitBoxes;
  }

  // Post-process Color / Tone / Film engine
  applyPostGradePasses(ctx, slide.grade, width, height);

  // Vector Graphic Overlays
  for (const gfx of slide.graphics) {
    const box = renderGraphicOverlay(ctx, gfx, width, height);
    if (box) hitBoxes.push(box);
  }

  // Pro Typography Layers
  for (const txt of slide.texts) {
    const box = renderTextLayer(ctx, txt, width, height);
    if (box) hitBoxes.push(box);
  }

  // Interactive Selection Outline (preview only)
  if (options.activeLayerId) {
    const activeBox = hitBoxes.find((b) => b.id === options.activeLayerId);
    if (activeBox) {
      const s = width / 1080;
      ctx.save();
      ctx.strokeStyle = 'rgba(232, 157, 60, 0.9)';
      ctx.lineWidth = Math.max(1.5, 2.2 * s);
      ctx.setLineDash([8 * s, 6 * s]);
      ctx.strokeRect(
        activeBox.x * width - 6 * s,
        activeBox.y * height - 6 * s,
        activeBox.width * width + 12 * s,
        activeBox.height * height + 12 * s
      );
      ctx.restore();
    }
  }

  // Center Snap Alignment Guides (preview only)
  if (options.snapGuides?.verticalCenter || options.snapGuides?.horizontalCenter) {
    const s = width / 1080;
    ctx.save();
    ctx.strokeStyle = 'rgba(232, 157, 60, 0.85)';
    ctx.lineWidth = Math.max(1, 2 * s);
    if (options.snapGuides.verticalCenter) {
      ctx.beginPath();
      ctx.moveTo(width / 2, 0);
      ctx.lineTo(width / 2, height);
      ctx.stroke();
    }
    if (options.snapGuides.horizontalCenter) {
      ctx.beginPath();
      ctx.moveTo(0, height / 2);
      ctx.lineTo(width, height / 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Instagram UI Safe Zones (preview ONLY — strictly off during export)
  if (options.showSafeZones) {
    renderInstagramSafeZones(ctx, width, height, aspectRatio);
  }

  return hitBoxes;
}

export async function exportSlideToBlob(params: {
  slide: VisualSlide;
  aspectRatio: VisualAspectRatio;
  loadedImages?: Record<number, CanvasImageSource | null | undefined>;
  format?: 'png' | 'jpeg';
  quality?: number;
}): Promise<{ blob: Blob; width: number; height: number; mimeType: string }> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // proceed if fonts API rejects
    }
  }

  const { width, height } = getExportDimensions(params.aspectRatio);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas export context.');
  }

  renderSlideToCanvas(ctx, params.slide, {
    width,
    height,
    aspectRatio: params.aspectRatio,
    loadedImages: params.loadedImages,
    showSafeZones: false,
    activeLayerId: null,
    snapGuides: null,
    compareOriginal: false,
  });

  const mimeType = params.format === 'jpeg' ? 'image/jpeg' : 'image/png';
  const quality = params.format === 'jpeg' ? (params.quality ?? 0.94) : undefined;

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => {
        if (result) {
          resolve(result);
        } else {
          reject(new Error('Canvas export returned empty image data.'));
        }
      },
      mimeType,
      quality
    );
  });

  return { blob, width, height, mimeType };
}

export function createArtDirectorSnapshotDataUrl(params: {
  slide: VisualSlide;
  aspectRatio: VisualAspectRatio;
  loadedImages?: Record<number, CanvasImageSource | null | undefined>;
  maxDimension?: number;
}): string {
  const maxDim = Math.max(256, Math.min(768, params.maxDimension ?? 768));
  const exportDims = getExportDimensions(params.aspectRatio);
  const scale = maxDim / Math.max(exportDims.width, exportDims.height);
  const width = Math.max(128, Math.round(exportDims.width * scale));
  const height = Math.max(128, Math.round(exportDims.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not create canvas snapshot for AI Art Director.');
  }

  renderSlideToCanvas(ctx, params.slide, {
    width,
    height,
    aspectRatio: params.aspectRatio,
    loadedImages: params.loadedImages,
    showSafeZones: false,
    activeLayerId: null,
    snapGuides: null,
    compareOriginal: false,
  });

  return canvas.toDataURL('image/jpeg', 0.8);
}

export function triggerDelayedBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }, 30_000);
}
