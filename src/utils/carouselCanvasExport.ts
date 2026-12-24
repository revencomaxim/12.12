import {
  CarouselAspectRatio,
  CarouselPanoramicSlice,
  CarouselSlideDesign,
  CarouselTextLayer,
  computeRelativeLuminance,
  getExportDimensions,
  getTypographyCanvasScale,
  hexToRgb,
  parseAccentTextSegments,
  resolveSmartTextEffectColor,
} from './carouselPhotoUtils';
import {
  computePanoramicDrawRect,
  formatBadgeDisplayLabel,
} from './carouselFeaturesUtils';
import {
  buildCssImageFilter,
  buildDisplacementOverlayPath,
  resolveOverlayEffects,
} from './carouselDisplacementUtils';
import {
  applyEdgeClampedGaussianBlurRgba,
  applyImageAdjustmentsToImageData,
  computeScaledBlurRadiusPx,
  hasActiveImageAdjustments,
} from './canvasImageFilter';
import {
  buildUnicodeSafeCanvasFont,
  splitOversizedTokenForCanvas,
} from './visualI18nUtils.ts';

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load photo for rendering.'));
    img.src = src;
  });
}

function drawCoverGeometry(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  canvasWidth: number,
  canvasHeight: number,
  panX = 0,
  panY = 0,
  zoom = 1,
  panoramic?: CarouselPanoramicSlice
): void {
  if (panoramic && (panoramic.spanCount === 2 || panoramic.spanCount === 3)) {
    const rect = computePanoramicDrawRect({
      imgWidth: img.naturalWidth || 1,
      imgHeight: img.naturalHeight || 1,
      canvasWidth,
      canvasHeight,
      sliceIndex: panoramic.sliceIndex,
      spanCount: panoramic.spanCount,
      panY,
      zoom,
    });
    ctx.drawImage(img, rect.offsetX, rect.offsetY, rect.drawW, rect.drawH);
    return;
  }

  const imgRatio = (img.naturalWidth || 1) / (img.naturalHeight || 1);
  const canvasRatio = canvasWidth / canvasHeight;

  let baseW = canvasWidth;
  let baseH = canvasHeight;
  if (imgRatio > canvasRatio) {
    baseH = canvasHeight;
    baseW = baseH * imgRatio;
  } else {
    baseW = canvasWidth;
    baseH = baseW / imgRatio;
  }

  const drawW = baseW * Math.max(1, Math.min(2, zoom));
  const drawH = baseH * Math.max(1, Math.min(2, zoom));
  const maxOffsetX = Math.max(0, (drawW - canvasWidth) / 2);
  const maxOffsetY = Math.max(0, (drawH - canvasHeight) / 2);

  const offsetX = (canvasWidth - drawW) / 2 + (panX / 50) * maxOffsetX;
  const offsetY = (canvasHeight - drawH) / 2 + (panY / 50) * maxOffsetY;

  ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
}

function drawCoverPhoto(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  canvasWidth: number,
  canvasHeight: number,
  panX = 0,
  panY = 0,
  zoom = 1,
  panoramic?: CarouselPanoramicSlice,
  imageAdjustments?: CarouselSlideDesign['imageAdjustments'],
  aspectRatio: CarouselAspectRatio = '4:5'
): void {
  if (!imageAdjustments || !hasActiveImageAdjustments(imageAdjustments)) {
    drawCoverGeometry(ctx, img, canvasWidth, canvasHeight, panX, panY, zoom, panoramic);
    return;
  }

  const scaledBlurPx = computeScaledBlurRadiusPx(
    imageAdjustments.blur,
    canvasWidth,
    aspectRatio
  );

  // Render onto an offscreen buffer and process pixels directly so blur, brightness,
  // contrast, and saturation apply identically on iOS Safari WebKit (where ctx.filter is ignored)
  // and scale accurately to 1080px / 1920px exports with clean edge clamping.
  const offscreen = document.createElement('canvas');
  offscreen.width = canvasWidth;
  offscreen.height = canvasHeight;
  const offCtx = offscreen.getContext('2d', { willReadFrequently: true });

  if (offCtx) {
    drawCoverGeometry(offCtx, img, canvasWidth, canvasHeight, panX, panY, zoom, panoramic);
    try {
      const imgData = offCtx.getImageData(0, 0, canvasWidth, canvasHeight);
      applyImageAdjustmentsToImageData(
        imgData.data,
        canvasWidth,
        canvasHeight,
        imageAdjustments,
        scaledBlurPx
      );
      offCtx.putImageData(imgData, 0, 0);
      ctx.drawImage(offscreen, 0, 0);
      return;
    } catch {
      // Tainted cross-origin fallback: scale blur in CSS filter string if supported
    }
  }

  const scaledCssFilter = buildCssImageFilter({
    ...imageAdjustments,
    blur: scaledBlurPx,
  });
  ctx.save();
  if (scaledCssFilter) {
    ctx.filter = scaledCssFilter;
  }
  drawCoverGeometry(ctx, img, canvasWidth, canvasHeight, panX, panY, zoom, panoramic);
  ctx.restore();
}

function drawSlideScrim(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  design: CarouselSlideDesign
): void {
  const { type, opacity, color } = design.scrim;
  if (type === 'none' || opacity <= 0.01) return;

  const fx = resolveOverlayEffects(design);
  const { r, g, b } = hexToRgb(color);
  const rgba = (a: number) => `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, a))})`;

  const sx = Math.max(0.25, Math.min(2, fx.stretchX / 100));
  const sy = Math.max(0.25, Math.min(2, fx.stretchY / 100));
  const originX =
    fx.direction === 'left' ? 0 : fx.direction === 'right' ? width : width * 0.5;
  const originY =
    fx.direction === 'top' ? 0 : fx.direction === 'center' ? height * 0.5 : height;

  ctx.save();
  if (Math.abs(sx - 1) > 0.005 || Math.abs(sy - 1) > 0.005) {
    ctx.translate(originX, originY);
    ctx.scale(sx, sy);
    ctx.translate(-originX, -originY);
  }

  const disp = buildDisplacementOverlayPath(fx, type);
  if (disp && disp.points.length >= 3) {
    ctx.beginPath();
    disp.points.forEach(([px, py], idx) => {
      const cx = (px / 100) * width;
      const cy = (py / 100) * height;
      if (idx === 0) ctx.moveTo(cx, cy);
      else ctx.lineTo(cx, cy);
    });
    ctx.closePath();

    let grad: CanvasGradient;
    if (fx.direction === 'top') {
      grad = ctx.createLinearGradient(0, 0, 0, height * 0.85);
      grad.addColorStop(0, rgba(opacity));
      grad.addColorStop(0.55, rgba(opacity * 0.94));
      grad.addColorStop(1, rgba(opacity * 0.35));
    } else if (fx.direction === 'left') {
      grad = ctx.createLinearGradient(0, 0, width * 0.85, 0);
      grad.addColorStop(0, rgba(opacity));
      grad.addColorStop(0.58, rgba(opacity * 0.94));
      grad.addColorStop(1, rgba(opacity * 0.35));
    } else if (fx.direction === 'right') {
      grad = ctx.createLinearGradient(width, 0, width * 0.15, 0);
      grad.addColorStop(0, rgba(opacity));
      grad.addColorStop(0.58, rgba(opacity * 0.94));
      grad.addColorStop(1, rgba(opacity * 0.35));
    } else {
      grad = ctx.createLinearGradient(0, height * 0.15, 0, height);
      grad.addColorStop(0, rgba(opacity * 0.35));
      grad.addColorStop(0.42, rgba(opacity * 0.94));
      grad.addColorStop(1, rgba(opacity));
    }
    ctx.fillStyle = grad;
    ctx.fill();

    // Accentuate ripple concentric bands or glitch scanline edge for unmistakable visual fidelity
    if (fx.displacementPreset === 'ripple') {
      ctx.strokeStyle = rgba(opacity * 0.36);
      ctx.lineWidth = Math.max(2, width * 0.004);
      for (const offsetPct of [-5, -10]) {
        ctx.beginPath();
        const wavePts = disp.points.slice(1, -1);
        wavePts.forEach(([px, py], idx) => {
          const cx = (px / 100) * width;
          const cy =
            ((fx.direction === 'top' ? py - offsetPct : py + offsetPct) / 100) * height;
          if (idx === 0) ctx.moveTo(cx, cy);
          else ctx.lineTo(cx, cy);
        });
        ctx.stroke();
      }
    } else if (fx.displacementPreset === 'glitch') {
      const accentHex =
        design.textLayers.find((l) => l.role === 'headline')?.accentColor || '#2BB3C0';
      const acc = hexToRgb(accentHex);
      ctx.strokeStyle = `rgba(${acc.r}, ${acc.g}, ${acc.b}, ${Math.min(0.65, opacity * 0.6)})`;
      ctx.lineWidth = Math.max(2, width * 0.0045);
      ctx.beginPath();
      const wavePts = disp.points.slice(1, -1);
      wavePts.forEach(([px, py], idx) => {
        const cx = (px / 100) * width;
        const cy = (py / 100) * height;
        if (idx === 0) ctx.moveTo(cx, cy);
        else ctx.lineTo(cx, cy);
      });
      ctx.stroke();
    }

    ctx.restore();
    return;
  }

  if (type === 'full') {
    ctx.fillStyle = rgba(opacity * 0.72);
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
    return;
  }

  if (type === 'vignette' || fx.direction === 'center') {
    const grad = ctx.createRadialGradient(
      width * 0.5,
      height * 0.5,
      width * 0.16,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.72
    );
    grad.addColorStop(0, rgba(opacity * 0.18));
    grad.addColorStop(0.62, rgba(opacity * 0.45));
    grad.addColorStop(1, rgba(opacity));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
    return;
  }

  const createDirectedGradient = () => {
    if (fx.direction === 'top') return ctx.createLinearGradient(0, height, 0, 0);
    if (fx.direction === 'left') return ctx.createLinearGradient(width, 0, 0, 0);
    if (fx.direction === 'right') return ctx.createLinearGradient(0, 0, width, 0);
    return ctx.createLinearGradient(0, 0, 0, height);
  };

  if (type === 'bottom' || type === 'top') {
    const grad = createDirectedGradient();
    grad.addColorStop(0.18, rgba(0));
    grad.addColorStop(0.54, rgba(Math.min(1, opacity * 0.8)));
    grad.addColorStop(1, rgba(opacity));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
    return;
  }

  if (type === 'mid-fade-bottom' || type === 'mid-fade-top') {
    const grad = createDirectedGradient();
    grad.addColorStop(0.22, rgba(0));
    grad.addColorStop(0.38, rgba(opacity * 0.36));
    grad.addColorStop(0.52, rgba(opacity * 0.88));
    grad.addColorStop(0.64, rgba(opacity));
    grad.addColorStop(1, rgba(opacity));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
    return;
  }

  if (type === 'mid-split-bottom') {
    const grad = createDirectedGradient();
    grad.addColorStop(0.46, rgba(0));
    grad.addColorStop(0.49, rgba(opacity * 0.48));
    grad.addColorStop(0.53, rgba(opacity));
    grad.addColorStop(1, rgba(opacity));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.restore();
}

interface StyledWordToken {
  text: string;
  accent: boolean;
  font: string;
  color: string;
  width: number;
}

function applyTransformText(text: string, transform: CarouselTextLayer['textTransform']): string {
  if (transform === 'uppercase') return text.toUpperCase();
  if (transform === 'lowercase') return text.toLowerCase();
  return text;
}

function buildFontString(
  family: string,
  sizePx: number,
  weight: number,
  italic: boolean
): string {
  return buildUnicodeSafeCanvasFont(family, sizePx, weight, italic);
}

function measureWithTracking(
  ctx: CanvasRenderingContext2D,
  text: string,
  trackingPx: number
): number {
  if (!text) return 0;
  const base = ctx.measureText(text).width;
  if (Math.abs(trackingPx) < 0.1 || text.length <= 1) return base;
  return base + trackingPx * (text.length - 1);
}

function drawTextWithTracking(
  ctx: CanvasRenderingContext2D,
  text: string,
  startX: number,
  y: number,
  trackingPx: number,
  mode: 'fill' | 'stroke' = 'fill'
): void {
  const draw = (str: string, x: number) => {
    if (mode === 'stroke') {
      ctx.strokeText(str, x, y);
    } else {
      ctx.fillText(str, x, y);
    }
  };
  if (Math.abs(trackingPx) < 0.1 || text.length <= 1) {
    draw(text, startX);
    return;
  }
  let cursor = startX;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    draw(ch, cursor);
    cursor += ctx.measureText(ch).width + trackingPx;
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number
): void {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function buildBlurredBackdropCanvas(
  sourceCanvas: HTMLCanvasElement,
  aspectRatio: CarouselAspectRatio
): HTMLCanvasElement | null {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const frostCanvas = document.createElement('canvas');
  frostCanvas.width = w;
  frostCanvas.height = h;
  const fctx = frostCanvas.getContext('2d', { willReadFrequently: true });
  if (!fctx) return null;
  fctx.drawImage(sourceCanvas, 0, 0);
  try {
    const data = fctx.getImageData(0, 0, w, h);
    const sigma = computeScaledBlurRadiusPx(8, w, aspectRatio);
    applyEdgeClampedGaussianBlurRgba(data.data, w, h, sigma);
    fctx.putImageData(data, 0, 0);
    return frostCanvas;
  } catch {
    return null;
  }
}

function drawTextLayer(
  ctx: CanvasRenderingContext2D,
  layer: CarouselTextLayer,
  canvasWidth: number,
  canvasHeight: number,
  typeScale = 1,
  surfaceHex = '#070B0E',
  frostBgCanvas: HTMLCanvasElement | null = null
): void {
  if (!layer.text.trim()) return;

  const anchorX = (layer.x / 100) * canvasWidth;
  const anchorY = (layer.y / 100) * canvasHeight;
  const maxBoxWidth = (layer.maxWidth / 100) * canvasWidth;
  const fontSize = layer.fontSize * typeScale;
  const lineHeightPx = fontSize * layer.lineHeight;
  const trackingPx = layer.letterSpacing * fontSize;

  const accentIsScript =
    layer.accentFontFamily === 'Caveat' || layer.accentFontFamily === 'Dancing Script';
  const accentIsSerif =
    layer.accentFontFamily === 'Playfair Display' ||
    layer.accentFontFamily === 'Cormorant Garamond';

  const mainFont = buildFontString(layer.fontFamily, fontSize, layer.fontWeight, layer.italic);
  const accentSize = accentIsScript ? fontSize * 1.18 : fontSize * 1.04;
  const accentFont = buildFontString(
    layer.accentFontFamily,
    accentSize,
    accentIsScript ? 600 : Math.min(700, layer.fontWeight),
    accentIsSerif ? true : layer.italic
  );

  // Split by explicit newlines first, then wrap tokens per paragraph
  const paragraphs = layer.text.split('\n');
  const wrappedLines: StyledWordToken[][] = [];

  for (const para of paragraphs) {
    const segments = parseAccentTextSegments(para);
    const words: StyledWordToken[] = [];

    for (const seg of segments) {
      const transformed = seg.accent
        ? seg.text
        : applyTransformText(seg.text, layer.textTransform);
      const parts = transformed.split(/(\s+)/).filter((p) => p.length > 0);
      const font = seg.accent ? accentFont : mainFont;
      const color = seg.accent ? layer.accentColor : layer.color;
      ctx.font = font;

      for (const part of parts) {
        const tokenTrack = seg.accent ? 0 : trackingPx;
        const measuredW = measureWithTracking(ctx, part, tokenTrack);
        if (!/^\s+$/.test(part) && measuredW > maxBoxWidth && maxBoxWidth > 20) {
          const chunks = splitOversizedTokenForCanvas(part, maxBoxWidth, (s) =>
            measureWithTracking(ctx, s, tokenTrack)
          );
          for (const chunk of chunks) {
            words.push({
              text: chunk,
              accent: seg.accent,
              font,
              color,
              width: measureWithTracking(ctx, chunk, tokenTrack),
            });
          }
        } else {
          words.push({
            text: part,
            accent: seg.accent,
            font,
            color,
            width: measuredW,
          });
        }
      }
    }

    let currentLine: StyledWordToken[] = [];
    let currentWidth = 0;

    for (const token of words) {
      const isSpace = /^\s+$/.test(token.text);
      if (isSpace && currentLine.length === 0) continue;
      if (currentLine.length > 0 && currentWidth + token.width > maxBoxWidth && !isSpace) {
        // Trim trailing whitespace token
        if (currentLine.length > 0 && /^\s+$/.test(currentLine[currentLine.length - 1].text)) {
          currentLine.pop();
        }
        wrappedLines.push(currentLine);
        currentLine = [token];
        currentWidth = token.width;
      } else {
        currentLine.push(token);
        currentWidth += token.width;
      }
    }

    if (currentLine.length > 0) {
      if (/^\s+$/.test(currentLine[currentLine.length - 1].text)) {
        currentLine.pop();
      }
      if (currentLine.length > 0) wrappedLines.push(currentLine);
    } else {
      wrappedLines.push([]);
    }
  }

  const totalHeight = wrappedLines.length * lineHeightPx;
  const maxLineWidth = wrappedLines.reduce((max, line) => {
    const w = line.reduce((s, t) => s + t.width, 0);
    return Math.max(max, w);
  }, 0);

  ctx.save();
  ctx.translate(anchorX, anchorY);
  if (Math.abs(layer.rotation) > 0.05) {
    ctx.rotate((layer.rotation * Math.PI) / 180);
  }

  // Optional text backdrop plate (with true optical frost blur when backdrop === 'frost')
  if (layer.backdrop !== 'none' && maxLineWidth > 0) {
    const padX = Math.round(fontSize * 0.48);
    const padY = Math.round(fontSize * 0.34);
    const boxW = Math.min(maxBoxWidth + padX * 2, maxLineWidth + padX * 2);
    const boxH = totalHeight + padY * 2;
    const boxX =
      layer.align === 'left'
        ? -maxBoxWidth / 2 - padX
        : layer.align === 'right'
          ? maxBoxWidth / 2 - boxW + padX
          : -boxW / 2;
    const boxY = -totalHeight / 2 - padY;
    const cornerRadius = Math.round(fontSize * 0.24);

    if (layer.backdrop === 'frost' && frostBgCanvas) {
      ctx.save();
      drawRoundedRect(ctx, boxX, boxY, boxW, boxH, cornerRadius);
      ctx.clip();
      if (Math.abs(layer.rotation) > 0.05) {
        ctx.rotate((-layer.rotation * Math.PI) / 180);
      }
      ctx.translate(-anchorX, -anchorY);
      ctx.drawImage(frostBgCanvas, 0, 0);
      ctx.restore();
    }

    const { r, g, b } = hexToRgb(layer.backdropColor || '#0B1116');
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${layer.backdrop === 'solid' ? 0.86 : 0.56})`;
    drawRoundedRect(ctx, boxX, boxY, boxW, boxH, cornerRadius);
    ctx.fill();
  }

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  const effect = layer.textEffect || 'none';
  const effectStrength = Math.max(0.15, Math.min(1, layer.effectStrength ?? 0.75));
  const resolvedEffectHex = resolveSmartTextEffectColor(layer, effect, surfaceHex, false);
  const effectRgb = hexToRgb(resolvedEffectHex);

  // Per-line marker highlight pill drawn behind text
  if (effect === 'highlight-bar') {
    ctx.save();
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.fillStyle = `rgba(${effectRgb.r}, ${effectRgb.g}, ${effectRgb.b}, ${Math.min(0.98, 0.84 + effectStrength * 0.14)})`;
    for (let lineIdx = 0; lineIdx < wrappedLines.length; lineIdx++) {
      const line = wrappedLines[lineIdx];
      const lineWidth = line.reduce((sum, token) => sum + token.width, 0);
      if (lineWidth <= 2) continue;
      const y = -totalHeight / 2 + lineHeightPx * (lineIdx + 0.5);
      let x = -lineWidth / 2;
      if (layer.align === 'left') x = -maxBoxWidth / 2;
      else if (layer.align === 'right') x = maxBoxWidth / 2 - lineWidth;
      const padX = Math.round(fontSize * 0.25);
      const pillH = Math.round(lineHeightPx * 0.88);
      drawRoundedRect(ctx, x - padX, y - pillH / 2, lineWidth + padX * 2, pillH, Math.round(fontSize * 0.16));
      ctx.fill();
    }
    ctx.restore();
  }

  for (let lineIdx = 0; lineIdx < wrappedLines.length; lineIdx++) {
    const line = wrappedLines[lineIdx];
    const lineWidth = line.reduce((sum, token) => sum + token.width, 0);
    const y = -totalHeight / 2 + lineHeightPx * (lineIdx + 0.5);

    let x = -lineWidth / 2;
    if (layer.align === 'left') {
      x = -maxBoxWidth / 2;
    } else if (layer.align === 'right') {
      x = maxBoxWidth / 2 - lineWidth;
    }

    for (const token of line) {
      ctx.font = token.font;
      if (effect === 'hard-shadow') {
        const off = Math.max(2, Math.round(fontSize * (0.045 + effectStrength * 0.055)));
        const half = Math.max(1, Math.round(off * 0.5));
        ctx.save();
        ctx.fillStyle = `rgba(${effectRgb.r}, ${effectRgb.g}, ${effectRgb.b}, 0.98)`;
        drawTextWithTracking(ctx, token.text, x + off, y + off, token.accent ? 0 : trackingPx, 'fill');
        drawTextWithTracking(ctx, token.text, x + half, y + half, token.accent ? 0 : trackingPx, 'fill');
        ctx.restore();
      } else if (effect === 'soft-glow') {
        ctx.save();
        ctx.shadowColor = `rgba(${effectRgb.r}, ${effectRgb.g}, ${effectRgb.b}, ${Math.min(0.95, 0.45 + effectStrength * 0.45)})`;
        ctx.shadowBlur = Math.round((22 + effectStrength * 34) * typeScale);
        ctx.fillStyle = `rgba(${effectRgb.r}, ${effectRgb.g}, ${effectRgb.b}, 0.9)`;
        drawTextWithTracking(ctx, token.text, x, y, token.accent ? 0 : trackingPx, 'fill');
        ctx.shadowColor = `rgba(${effectRgb.r}, ${effectRgb.g}, ${effectRgb.b}, ${Math.min(0.98, 0.65 + effectStrength * 0.3)})`;
        ctx.shadowBlur = Math.round((8 + effectStrength * 14) * typeScale);
        drawTextWithTracking(ctx, token.text, x, y, token.accent ? 0 : trackingPx, 'fill');
        ctx.restore();
      } else if (effect === 'outline') {
        ctx.save();
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.miterLimit = 2;
        ctx.lineWidth = Math.max(3, Math.round(fontSize * (0.095 + effectStrength * 0.075)));
        ctx.strokeStyle = `rgba(${effectRgb.r}, ${effectRgb.g}, ${effectRgb.b}, 0.98)`;
        drawTextWithTracking(ctx, token.text, x, y, token.accent ? 0 : trackingPx, 'stroke');
        ctx.restore();
      } else if (effect === 'none' && layer.shadowStrength > 0.02) {
        ctx.save();
        ctx.shadowColor = `rgba(0, 0, 0, ${Math.min(0.92, layer.shadowStrength * 0.88)})`;
        ctx.shadowBlur = Math.round((12 + layer.shadowStrength * 24) * typeScale);
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = Math.round((2 + layer.shadowStrength * 6) * typeScale);
        ctx.fillStyle = token.color;
        drawTextWithTracking(ctx, token.text, x, y, token.accent ? 0 : trackingPx, 'fill');
        ctx.restore();
        x += token.width;
        continue;
      }

      ctx.fillStyle = token.color;
      drawTextWithTracking(ctx, token.text, x, y, token.accent ? 0 : trackingPx, 'fill');
      x += token.width;
    }
  }

  ctx.restore();
}

function drawFilmGrainOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  strength: number
): void {
  if (!strength || strength <= 0.005) return;
  const tileSize = 96;
  const tile = document.createElement('canvas');
  tile.width = tileSize;
  tile.height = tileSize;
  const tctx = tile.getContext('2d');
  if (!tctx) return;
  const img = tctx.createImageData(tileSize, tileSize);
  let seed = 1337;
  for (let i = 0; i < img.data.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const val = (seed >>> 24) & 255;
    img.data[i] = val;
    img.data[i + 1] = val;
    img.data[i + 2] = val;
    img.data[i + 3] = Math.round(strength * 145);
  }
  tctx.putImageData(img, 0, 0);
  const pattern = ctx.createPattern(tile, 'repeat');
  if (!pattern) return;
  ctx.save();
  try {
    ctx.globalCompositeOperation = 'overlay';
  } catch {
    ctx.globalCompositeOperation = 'source-over';
  }
  ctx.globalAlpha = Math.min(0.45, strength * 1.25);
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}

function drawSlideFrameOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  design: CarouselSlideDesign
): void {
  const frameStyle = design.frameStyle;
  if (!frameStyle || frameStyle === 'none') return;
  const headlineColor = design.textLayers.find((l) => l.role === 'headline')?.color || '#F4F4F0';
  const { r, g, b } = hexToRgb(headlineColor);
  ctx.save();
  if (frameStyle === 'hairline') {
    const inset = Math.round(width * 0.038);
    ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.45)`;
    ctx.lineWidth = Math.max(1.5, width * 0.0018);
    ctx.strokeRect(inset, inset, width - inset * 2, height - inset * 2);
  } else if (frameStyle === 'editorial-mat') {
    const border = Math.round(width * 0.028);
    ctx.strokeStyle = design.backgroundColor || '#F5F2EB';
    ctx.lineWidth = border * 2;
    ctx.strokeRect(0, 0, width, height);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.14)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(border, border, width - border * 2, height - border * 2);
  } else if (frameStyle === 'cinema-bars') {
    const barH = Math.round(height * 0.055);
    ctx.fillStyle = '#050709';
    ctx.fillRect(0, 0, width, barH);
    ctx.fillRect(0, height - barH, width, barH);
  }
  ctx.restore();
}

/**
 * Samples the actual pixel luminance behind a normalized bounding region of a
 * cover-cropped photo so the UI displays true, objective contrast checks.
 */
export async function samplePhotoRegionLuminance(
  imageSrc: string,
  aspectRatio: CarouselAspectRatio,
  design: Pick<CarouselSlideDesign, 'photoPanX' | 'photoPanY' | 'photoZoom' | 'panoramic'>,
  region: { x: number; y: number; maxWidth: number; heightPct?: number }
): Promise<number> {
  const img = await loadImageElement(imageSrc);
  const dims = getExportDimensions(aspectRatio);
  const sampleW = aspectRatio === '16:9' ? 240 : 180;
  const sampleH = Math.round((sampleW * dims.height) / dims.width);
  const canvas = document.createElement('canvas');
  canvas.width = sampleW;
  canvas.height = sampleH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return 0.25;

  drawCoverPhoto(
    ctx,
    img,
    sampleW,
    sampleH,
    design.photoPanX,
    design.photoPanY,
    design.photoZoom,
    design.panoramic
  );

  const boxW = Math.max(12, Math.round((region.maxWidth / 100) * sampleW));
  const boxH = Math.max(12, Math.round(((region.heightPct ?? 14) / 100) * sampleH));
  const startX = Math.max(0, Math.min(sampleW - boxW, Math.round((region.x / 100) * sampleW - boxW / 2)));
  const startY = Math.max(0, Math.min(sampleH - boxH, Math.round((region.y / 100) * sampleH - boxH / 2)));

  const pixels = ctx.getImageData(startX, startY, boxW, boxH).data;
  let lumSum = 0;
  const count = pixels.length / 4;
  for (let i = 0; i < pixels.length; i += 4) {
    lumSum += computeRelativeLuminance(pixels[i], pixels[i + 1], pixels[i + 2]);
  }
  return count > 0 ? lumSum / count : 0.25;
}

function drawSlideBadges(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  design: CarouselSlideDesign,
  slideIndex: number,
  totalSlides: number
): void {
  const badges = design.badges;
  if (!badges || badges.length === 0) return;

  const padX = Math.round(width * 0.055);
  const padY = Math.round(height * 0.048);
  const fontSize = Math.max(18, Math.round(width * 0.021));
  const pillH = Math.round(fontSize * 1.95);

  const cornerOffsets: Record<string, number> = {
    'top-left': 0,
    'top-right': 0,
    'bottom-left': 0,
    'bottom-right': 0,
  };

  for (const badge of badges.slice(0, 4)) {
    ctx.save();
    const accent = badge.accentColor || '#38bdf8';
    const stackShift = cornerOffsets[badge.corner] || 0;
    cornerOffsets[badge.corner] = stackShift + pillH + Math.round(fontSize * 0.45);

    if (badge.kind === 'progress-dots') {
      const count = Math.max(1, Math.min(15, totalSlides));
      const dotDiameter = Math.max(8, Math.round(width * 0.009));
      const activeWidth = dotDiameter * 2.4;
      const gap = Math.max(6, Math.round(dotDiameter * 0.8));
      const dotsContentW = (count - 1) * dotDiameter + activeWidth + (count - 1) * gap;
      const pillW = dotsContentW + dotDiameter * 2.6;

      const x = badge.corner.endsWith('right') ? width - padX - pillW : padX;
      const y = badge.corner.startsWith('bottom')
        ? height - padY - pillH - stackShift
        : padY + stackShift;

      ctx.fillStyle = 'rgba(7, 11, 14, 0.72)';
      drawRoundedRect(ctx, x, y, pillW, pillH, pillH / 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      let cx = x + dotDiameter * 1.3;
      const cy = y + (pillH - dotDiameter) / 2;
      for (let i = 0; i < count; i++) {
        const isActive = i === slideIndex;
        const w = isActive ? activeWidth : dotDiameter;
        ctx.fillStyle = isActive ? accent : 'rgba(255, 255, 255, 0.34)';
        drawRoundedRect(ctx, cx, cy, w, dotDiameter, dotDiameter / 2);
        ctx.fill();
        cx += w + gap;
      }
      ctx.restore();
      continue;
    }

    const label = formatBadgeDisplayLabel(badge, slideIndex, totalSlides);
    if (!label.trim()) {
      ctx.restore();
      continue;
    }

    ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;
    ctx.textBaseline = 'middle';
    const textW = ctx.measureText(label).width;
    const horizPad = Math.round(fontSize * 0.95);
    const pillW = textW + horizPad * 2;

    const x = badge.corner.endsWith('right') ? width - padX - pillW : padX;
    const y = badge.corner.startsWith('bottom')
      ? height - padY - pillH - stackShift
      : padY + stackShift;

    const { r: ar, g: ag, b: ab } = hexToRgb(accent);
    ctx.fillStyle = badge.kind === 'swipe-arrow'
      ? `rgba(${ar}, ${ag}, ${ab}, 0.92)`
      : 'rgba(7, 11, 14, 0.78)';
    drawRoundedRect(ctx, x, y, pillW, pillH, pillH / 2);
    ctx.fill();

    ctx.strokeStyle = badge.kind === 'swipe-arrow'
      ? `rgba(${ar}, ${ag}, ${ab}, 1)`
      : `rgba(${ar}, ${ag}, ${ab}, 0.55)`;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.fillStyle = badge.kind === 'swipe-arrow' ? '#070B0E' : '#F1F5F6';
    ctx.fillText(label, x + horizPad, y + pillH / 2 + 1);
    ctx.restore();
  }
}

/**
 * Composites a complete Instagram slide (cover-cropped photo + adaptive scrim +
 * mixed-font text layers + visual badges) at exact 1080×1350 (4:5), 1080×1440 (3:4), or 1920×1080 (16:9) PNG resolution.
 */
export async function renderCarouselSlideToPngBytes(
  imageSrc: string | null,
  design: CarouselSlideDesign,
  aspectRatio: CarouselAspectRatio,
  slideMeta: { slideIndex: number; totalSlides: number } = { slideIndex: 0, totalSlides: 7 }
): Promise<Uint8Array> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const { width, height } = getExportDimensions(aspectRatio);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not create export canvas context.');
  }

  // Deep obsidian editorial backdrop (or custom slide backgroundColor) fallback if no photo attached
  if (design.backgroundColor) {
    ctx.fillStyle = design.backgroundColor;
    ctx.fillRect(0, 0, width, height);
  } else {
    const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
    bgGrad.addColorStop(0, '#101820');
    bgGrad.addColorStop(1, '#070B0E');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);
  }

  if (imageSrc) {
    const img = await loadImageElement(imageSrc);
    drawCoverPhoto(
      ctx,
      img,
      width,
      height,
      design.photoPanX,
      design.photoPanY,
      design.photoZoom,
      design.panoramic,
      design.imageAdjustments,
      aspectRatio
    );
  }

  drawSlideScrim(ctx, width, height, design);
  if (design.filmGrain) {
    drawFilmGrainOverlay(ctx, width, height, design.filmGrain);
  }
  drawSlideFrameOverlay(ctx, width, height, design);

  const needsFrostBackdrop = design.textLayers.some(
    (l) => l.backdrop === 'frost' && l.text.trim().length > 0
  );
  const frostBgCanvas = needsFrostBackdrop
    ? buildBlurredBackdropCanvas(canvas, aspectRatio)
    : null;

  const typeScale = getTypographyCanvasScale(aspectRatio);
  const surfaceHex = design.scrim.color || design.backgroundColor || '#070B0E';
  for (const layer of design.textLayers) {
    drawTextLayer(ctx, layer, width, height, typeScale, surfaceHex, frostBgCanvas);
  }

  drawSlideBadges(ctx, width, height, design, slideMeta.slideIndex, slideMeta.totalSlides);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode slide PNG.'))),
      'image/png',
      1.0
    );
  });

  const buffer = await blob.arrayBuffer();
  return new Uint8Array(buffer);
}

export async function renderCarouselSlideToDataUrl(
  imageSrc: string | null,
  design: CarouselSlideDesign,
  aspectRatio: CarouselAspectRatio,
  maxDimension = 720,
  quality = 0.78,
  slideMeta: { slideIndex: number; totalSlides: number } = { slideIndex: 0, totalSlides: 7 }
): Promise<{ mimeType: string; data: string }> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const { width: fullW, height: fullH } = getExportDimensions(aspectRatio);
  const scale = Math.min(1, maxDimension / Math.max(fullW, fullH));
  const outW = Math.max(160, Math.round(fullW * scale));
  const outH = Math.max(160, Math.round(fullH * scale));

  const fullCanvas = document.createElement('canvas');
  fullCanvas.width = fullW;
  fullCanvas.height = fullH;
  const fullCtx = fullCanvas.getContext('2d');
  if (!fullCtx) {
    throw new Error('Could not create slide audit canvas.');
  }

  if (design.backgroundColor) {
    fullCtx.fillStyle = design.backgroundColor;
    fullCtx.fillRect(0, 0, fullW, fullH);
  } else {
    const bgGrad = fullCtx.createLinearGradient(0, 0, 0, fullH);
    bgGrad.addColorStop(0, '#101820');
    bgGrad.addColorStop(1, '#070B0E');
    fullCtx.fillStyle = bgGrad;
    fullCtx.fillRect(0, 0, fullW, fullH);
  }

  if (imageSrc) {
    const img = await loadImageElement(imageSrc);
    drawCoverPhoto(
      fullCtx,
      img,
      fullW,
      fullH,
      design.photoPanX,
      design.photoPanY,
      design.photoZoom,
      design.panoramic,
      design.imageAdjustments,
      aspectRatio
    );
  }

  drawSlideScrim(fullCtx, fullW, fullH, design);
  if (design.filmGrain) {
    drawFilmGrainOverlay(fullCtx, fullW, fullH, design.filmGrain);
  }
  drawSlideFrameOverlay(fullCtx, fullW, fullH, design);

  const needsFrostBackdrop = design.textLayers.some(
    (l) => l.backdrop === 'frost' && l.text.trim().length > 0
  );
  const frostBgCanvas = needsFrostBackdrop
    ? buildBlurredBackdropCanvas(fullCanvas, aspectRatio)
    : null;

  const typeScale = getTypographyCanvasScale(aspectRatio);
  const surfaceHex = design.scrim.color || design.backgroundColor || '#070B0E';
  for (const layer of design.textLayers) {
    drawTextLayer(fullCtx, layer, fullW, fullH, typeScale, surfaceHex, frostBgCanvas);
  }

  drawSlideBadges(fullCtx, fullW, fullH, design, slideMeta.slideIndex, slideMeta.totalSlides);

  const smallCanvas = document.createElement('canvas');
  smallCanvas.width = outW;
  smallCanvas.height = outH;
  const smallCtx = smallCanvas.getContext('2d');
  if (!smallCtx) {
    throw new Error('Could not scale slide audit image.');
  }
  smallCtx.drawImage(fullCanvas, 0, 0, outW, outH);
  const dataUrl = smallCanvas.toDataURL('image/jpeg', quality);
  const comma = dataUrl.indexOf(',');
  return {
    mimeType: 'image/jpeg',
    data: comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl,
  };
}

export function triggerBinaryDownload(bytes: Uint8Array, mimeType: string, filename: string): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
