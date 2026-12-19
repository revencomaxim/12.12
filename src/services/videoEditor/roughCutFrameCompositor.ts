import {
  computeCaptionAnimationFrame,
  findActiveCaptionCueAtTime,
  type CaptionAnimationStyle,
  type CaptionCue,
  type CaptionPlacement,
  type CaptionStylePreset,
  type CreatorDnaCaptionTheme,
} from './captionEngine';

export interface DrawRect {
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

/**
 * Computes destination drawing rectangle that smoothly zooms around anchor `(anchorX=0.5, anchorY=0.35)`
 * (upper-center head/eye line) while fitting `srcW x srcH` into `dstW x dstH` cleanly.
 */
export function computePunchInDrawRect(
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  zoomScale = 1.0,
  anchorX = 0.5,
  anchorY = 0.35
): DrawRect {
  const safeSrcW = Math.max(2, srcW || dstW);
  const safeSrcH = Math.max(2, srcH || dstH);
  const safeDstW = Math.max(2, dstW);
  const safeDstH = Math.max(2, dstH);
  const scaleFactor = Math.max(1.0, Math.min(1.5, Number.isFinite(zoomScale) ? zoomScale : 1.0));

  const fitScale = Math.min(safeDstW / safeSrcW, safeDstH / safeSrcH);
  const baseW = safeSrcW * fitScale;
  const baseH = safeSrcH * fitScale;
  const dw = baseW * scaleFactor;
  const dh = baseH * scaleFactor;

  const baseDx = (safeDstW - baseW) * 0.5;
  const baseDy = (safeDstH - baseH) * 0.5;
  const dx = baseDx - (dw - baseW) * anchorX;
  const dy = baseDy - (dh - baseH) * anchorY;

  return {
    dx: Math.round(dx * 100) / 100,
    dy: Math.round(dy * 100) / 100,
    dw: Math.round(dw * 100) / 100,
    dh: Math.round(dh * 100) / 100,
  };
}

/**
 * Returns Instagram/TikTok safe-zone caption box coordinates inside `dstW x dstH`.
 * Keeps clear of top ~14%, right ~18% icon stack, and bottom ~26% caption UI.
 */
export function computeSafeZoneCaptionPosition(
  dstW: number,
  dstH: number,
  placement: CaptionPlacement
): { centerX: number; centerY: number; maxTextWidth: number } {
  // Keep right ~18% safe from vertical IG Reels icon buttons while looking optically balanced
  const safeWidth = dstW * 0.78;
  const centerX = dstW * 0.48;
  const centerY = placement === 'center' ? dstH * 0.52 : dstH * 0.67;
  return {
    centerX: Math.round(centerX),
    centerY: Math.round(centerY),
    maxTextWidth: Math.round(safeWidth),
  };
}

export interface CompositorCaptionsConfig {
  enabled: boolean;
  stylePreset: CaptionStylePreset;
  animationStyle?: CaptionAnimationStyle;
  placement: CaptionPlacement;
  theme: CreatorDnaCaptionTheme;
  editedCues: CaptionCue[];
}

type Canvas2DRenderCtx =
  | CanvasRenderingContext2D
  | OffscreenCanvasRenderingContext2D;

function drawRoundedRectPath(
  ctx: Canvas2DRenderCtx,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/**
 * Composites a single exported frame onto `ctx` (`dstW x dstH`):
 * 1. Draws source video frame with Auto Jump-Cut Punch-In Zoom around `(50%, 35%)`
 * 2. Renders active Creator DNA caption cue at `outTimestampSec` (never draws preview safe-zone guides)
 */
export function renderCompositedExportFrame(params: {
  ctx: Canvas2DRenderCtx;
  sourceCanvas: HTMLCanvasElement | OffscreenCanvas;
  dstW: number;
  dstH: number;
  zoomScale: number;
  outTimestampSec: number;
  captions?: CompositorCaptionsConfig | null;
}): void {
  const { ctx, sourceCanvas, dstW, dstH, zoomScale, outTimestampSec, captions } = params;
  ctx.save();
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, dstW, dstH);

  const srcW = sourceCanvas.width || dstW;
  const srcH = sourceCanvas.height || dstH;
  const rect = computePunchInDrawRect(srcW, srcH, dstW, dstH, zoomScale, 0.5, 0.35);
  ctx.drawImage(sourceCanvas, rect.dx, rect.dy, rect.dw, rect.dh);

  if (captions && captions.enabled && captions.editedCues.length > 0) {
    const active = findActiveCaptionCueAtTime(captions.editedCues, outTimestampSec);
    if (active) {
      drawCaptionCueOnCanvas(
        ctx,
        dstW,
        dstH,
        active.cue,
        active.activeWordIndex,
        captions.stylePreset,
        captions.animationStyle ?? 'pop',
        captions.placement,
        captions.theme,
        outTimestampSec
      );
    }
  }
  ctx.restore();
}

function drawCaptionCueOnCanvas(
  ctx: Canvas2DRenderCtx,
  dstW: number,
  dstH: number,
  cue: CaptionCue,
  activeWordIndex: number,
  preset: CaptionStylePreset,
  animationStyle: CaptionAnimationStyle,
  placement: CaptionPlacement,
  theme: CreatorDnaCaptionTheme,
  outTimestampSec: number
): void {
  const words = cue.text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return;

  const { centerX, centerY: baseCenterY, maxTextWidth } = computeSafeZoneCaptionPosition(
    dstW,
    dstH,
    placement
  );
  const anim = computeCaptionAnimationFrame(cue, outTimestampSec, animationStyle);
  const centerY = baseCenterY + anim.translateYPx;
  const shortSide = Math.min(dstW, dstH);
  const baseFontPx =
    preset === 'minimal_cinema'
      ? Math.round(shortSide * 0.04)
      : Math.round(shortSide * 0.052);
  const fontWeight = preset === 'minimal_cinema' ? 600 : 800;

  ctx.save();
  ctx.globalAlpha = anim.opacity;
  if (anim.blockScale !== 1) {
    ctx.translate(centerX, centerY);
    ctx.scale(anim.blockScale, anim.blockScale);
    ctx.translate(-centerX, -centerY);
  }
  ctx.font = `${fontWeight} ${baseFontPx}px ${theme.fontFamily}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  // Wrap words into <= 2 lines cleanly within safe-zone width
  const lines: Array<Array<{ word: string; globalIdx: number }>> = [[]];
  let currentWidth = 0;
  const spaceWidth = ctx.measureText(' ').width * 1.15;

  words.forEach((word, globalIdx) => {
    const wWidth = ctx.measureText(word).width;
    const currentLine = lines[lines.length - 1];
    if (currentLine.length > 0 && currentWidth + spaceWidth + wWidth > maxTextWidth && lines.length < 2) {
      lines.push([{ word, globalIdx }]);
      currentWidth = wWidth;
    } else {
      currentLine.push({ word, globalIdx });
      currentWidth += (currentLine.length > 1 ? spaceWidth : 0) + wWidth;
    }
  });

  const lineHeight = Math.round(baseFontPx * 1.32);
  const blockHeight = lines.length * lineHeight;
  const padX = Math.round(baseFontPx * 0.45);
  const padY = Math.round(baseFontPx * 0.25);

  const lineWidths = lines.map((line) => {
    let w = 0;
    line.forEach((item, idx) => {
      w += ctx.measureText(item.word).width + (idx > 0 ? spaceWidth : 0);
    });
    return w;
  });
  const widestLine = Math.max(...lineWidths, baseFontPx * 2);

  if (preset === 'high_contrast_pill') {
    ctx.fillStyle = 'rgba(7, 11, 14, 0.88)';
    drawRoundedRectPath(
      ctx,
      centerX - widestLine / 2 - padX,
      centerY - blockHeight / 2 - padY,
      widestLine + padX * 2,
      blockHeight + padY * 2,
      Math.round(baseFontPx * 0.36)
    );
    ctx.fill();
  } else if (preset === 'minimal_cinema') {
    ctx.fillStyle = 'rgba(7, 11, 14, 0.62)';
    drawRoundedRectPath(
      ctx,
      centerX - widestLine / 2 - padX * 0.8,
      centerY - blockHeight / 2 - padY * 0.7,
      widestLine + padX * 1.6,
      blockHeight + padY * 1.4,
      Math.round(baseFontPx * 0.22)
    );
    ctx.fill();
  }

  lines.forEach((line, lineIdx) => {
    const lineW = lineWidths[lineIdx];
    let cursorX = centerX - lineW / 2;
    const lineY = centerY - blockHeight / 2 + lineHeight * (lineIdx + 0.5);

    line.forEach((item) => {
      const isHighlighted = item.globalIdx === activeWordIndex;
      const wordW = ctx.measureText(item.word).width;

      if (preset === 'high_contrast_pill' && isHighlighted) {
        ctx.fillStyle = theme.accentHex;
        drawRoundedRectPath(
          ctx,
          cursorX - 6,
          lineY - baseFontPx * 0.58,
          wordW + 12,
          baseFontPx * 1.16,
          Math.round(baseFontPx * 0.22)
        );
        ctx.fill();
        ctx.fillStyle = '#070B0E';
        ctx.shadowColor = 'transparent';
        ctx.fillText(item.word, cursorX, lineY);
      } else {
        const useGlow = isHighlighted && anim.glowBlurPx > 0;
        ctx.shadowColor = useGlow ? theme.accentHex : 'rgba(0, 0, 0, 0.9)';
        ctx.shadowBlur = useGlow ? anim.glowBlurPx : Math.round(baseFontPx * 0.22);
        ctx.shadowOffsetY = useGlow ? 0 : 2;
        if ((preset === 'dna_clean' || animationStyle === 'karaoke_glow') && isHighlighted) {
          ctx.fillStyle = theme.accentHex;
        } else {
          ctx.fillStyle = '#FFFFFF';
        }
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.72)';
        ctx.lineWidth = preset === 'minimal_cinema' ? 2 : 4;
        ctx.strokeText(item.word, cursorX, lineY);
        ctx.fillText(item.word, cursorX, lineY);
      }

      cursorX += wordW + spaceWidth;
    });
  });

  ctx.restore();
}
