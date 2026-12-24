import type { ProductionBoard, StoryboardFrame } from '../types/script';
import {
  formatSecondsCompact,
  generateThreeMinuteSetupChecklist,
  kelvinToColorHex,
} from './storyboardUtils';
import {
  buildUnicodeSafeCanvasFont,
  sanitizeDownloadFilename,
  wrapUnicodeCanvasLines,
} from './visualI18nUtils.ts';

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image.'));
    img.src = src;
  });
}

/**
 * Compresses an image data URL or File so board images stay sharp on mobile/desktop
 * while remaining lightweight for Firestore cross-device sync (typically 35–75 KB).
 */
export async function compressDataUrlForBoard(
  dataUrl: string,
  options: { maxEdgePx?: number; quality?: number } = {}
): Promise<string> {
  const maxEdgePx = options.maxEdgePx ?? 560;
  const quality = options.quality ?? 0.72;
  const img = await loadImageElement(dataUrl);
  const scale = Math.min(1, maxEdgePx / Math.max(img.width || 1, img.height || 1));
  const targetW = Math.max(1, Math.round((img.width || maxEdgePx) * scale));
  const targetH = Math.max(1, Math.round((img.height || maxEdgePx) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl.slice(0, 175_000);

  ctx.fillStyle = '#070B0E';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  const webpUrl = canvas.toDataURL('image/webp', quality);
  if (webpUrl.startsWith('data:image/webp') && webpUrl.length <= 175_000) {
    return webpUrl;
  }
  let jpegQuality = quality;
  let jpegUrl = canvas.toDataURL('image/jpeg', jpegQuality);
  while (jpegUrl.length > 175_000 && jpegQuality > 0.4) {
    jpegQuality -= 0.1;
    jpegUrl = canvas.toDataURL('image/jpeg', jpegQuality);
  }
  return jpegUrl.slice(0, 179_000);
}

export async function compressImageFileToDataUrl(
  file: File,
  options?: { maxEdgePx?: number; quality?: number }
): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read file.'));
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
  return compressDataUrlForBoard(rawDataUrl, options);
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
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

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const lines = wrapUnicodeCanvasLines(
    text,
    maxWidth,
    (candidate) => ctx.measureText(candidate).width,
    maxLines
  );
  if (lines.length === maxLines && lines.length > 0) {
    const lastIdx = lines.length - 1;
    if (ctx.measureText(lines[lastIdx]).width > maxWidth) {
      const chars = Array.from(lines[lastIdx]);
      lines[lastIdx] = `${chars.slice(0, 26).join('')}…`;
    }
  }
  return lines;
}

function drawFrameSilhouette(
  ctx: CanvasRenderingContext2D,
  frame: StoryboardFrame,
  x: number,
  y: number,
  w: number,
  h: number
) {
  // Backdrop gradient
  const grad = ctx.createLinearGradient(x, y, x + w, y + h);
  if (frame.framingMood === 'clean-daylight') {
    grad.addColorStop(0, '#13242E');
    grad.addColorStop(1, '#091117');
  } else if (frame.framingMood === 'darkroom-warm') {
    grad.addColorStop(0, '#1C1410');
    grad.addColorStop(1, '#080B0E');
  } else {
    grad.addColorStop(0, '#101C22');
    grad.addColorStop(1, '#070B0E');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);

  // Subtle key/practical glow simulation
  const keyGlow = ctx.createRadialGradient(x + w * 0.2, y + h * 0.3, 4, x + w * 0.2, y + h * 0.3, w * 0.7);
  keyGlow.addColorStop(0, 'rgba(43, 179, 192, 0.22)');
  keyGlow.addColorStop(1, 'rgba(43, 179, 192, 0)');
  ctx.fillStyle = keyGlow;
  ctx.fillRect(x, y, w, h);

  const warmGlow = ctx.createRadialGradient(x + w * 0.78, y + h * 0.24, 4, x + w * 0.78, y + h * 0.24, w * 0.45);
  warmGlow.addColorStop(0, 'rgba(56, 189, 248, 0.28)');
  warmGlow.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = warmGlow;
  ctx.fillRect(x, y, w, h);

  // Subject framing silhouette
  ctx.fillStyle = 'rgba(226, 235, 238, 0.22)';
  if (frame.shotType === 'ECU' || frame.shotType === 'CU') {
    ctx.beginPath();
    ctx.arc(x + w * 0.5, y + h * 0.42, w * 0.22, 0, Math.PI * 2);
    ctx.fill();
  } else if (frame.shotType === 'TOP_DOWN') {
    ctx.strokeStyle = 'rgba(43, 179, 192, 0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(x + w * 0.22, y + h * 0.3, w * 0.56, h * 0.38);
  } else {
    const headR = frame.shotType === 'WS' ? w * 0.08 : w * 0.13;
    const headY = frame.shotType === 'WS' ? y + h * 0.36 : y + h * 0.39;
    ctx.beginPath();
    ctx.arc(x + w * 0.5, headY, headR, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(x + w * 0.5, headY + headR * 2.2, headR * 1.9, headR * 1.5, 0, Math.PI, Math.PI * 2);
    ctx.fill();
  }

  // Split-screen hook divider
  if (frame.splitScreenMode !== 'none') {
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (frame.splitScreenMode === 'top-bottom') {
      ctx.moveTo(x, y + h * 0.5);
      ctx.lineTo(x + w, y + h * 0.5);
    } else {
      ctx.moveTo(x + w * 0.5, y);
      ctx.lineTo(x + w * 0.5, y + h);
    }
    ctx.stroke();

    ctx.fillStyle = 'rgba(7, 11, 14, 0.8)';
    ctx.fillRect(x + 8, y + 8, 66, 18);
    ctx.fillRect(x + w - 74, y + 8, 66, 18);
    ctx.fillStyle = '#E2EBEE';
    ctx.font = buildUnicodeSafeCanvasFont('JetBrains Mono', 10, 700, false, 'mono');
    ctx.fillText((frame.splitLeftLabel || 'BEFORE').slice(0, 10), x + 12, y + 20);
    ctx.fillStyle = '#38bdf8';
    ctx.fillText((frame.splitRightLabel || 'AFTER').slice(0, 10), x + w - 70, y + 20);
  }

  // On-screen text overlay bar
  if (frame.onScreenText.trim()) {
    ctx.fillStyle = 'rgba(7, 11, 14, 0.78)';
    ctx.fillRect(x + 10, y + h - 54, w - 20, 42);
    ctx.fillStyle = '#38bdf8';
    ctx.font = buildUnicodeSafeCanvasFont('Inter', 11, 700, false, 'sans');
    const textLines = wrapLines(ctx, frame.onScreenText.toUpperCase(), w - 30, 2);
    textLines.forEach((line, i) => {
      ctx.fillText(line, x + 15, y + h - 36 + i * 14);
    });
  }
}

/**
 * Renders a high-resolution darkroom Shoot Sheet PNG combining:
 * 1) Project Header & Timing
 * 2) 6-Frame Visual Storyboard Grid
 * 3) Top-Down Lighting & Camera Floorplan
 * 4) 3-Minute Solo Setup Checklist + Second-by-Second Cue Sheet
 */
export async function exportProductionBoardPng(board: ProductionBoard): Promise<void> {
  const width = 1600;
  const height = 1360;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  // Background
  ctx.fillStyle = '#070B0E';
  ctx.fillRect(0, 0, width, height);

  // Subtle top bar
  ctx.fillStyle = '#0D1418';
  drawRoundedRectPath(ctx, 32, 28, width - 64, 96, 12);
  ctx.fill();
  ctx.strokeStyle = '#1C2A32';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#2BB3C0';
  ctx.font = buildUnicodeSafeCanvasFont('JetBrains Mono', 13, 700, false, 'mono');
  ctx.fillText('YOUTUMAX · SHOOT SHEET & VISUAL PLAN', 56, 56);

  ctx.fillStyle = '#F1F5F6';
  ctx.font = buildUnicodeSafeCanvasFont('Inter', 30, 700, false, 'sans');
  ctx.fillText((board.title || 'Untitled Project').slice(0, 56), 56, 94);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#38bdf8';
  ctx.font = buildUnicodeSafeCanvasFont('JetBrains Mono', 16, 700, false, 'mono');
  ctx.fillText(
    `${board.aspectRatio} · ~${board.totalDurationSeconds}s · ${board.lightingPresetName}`,
    width - 56,
    84
  );
  ctx.textAlign = 'left';

  // Section 1: 6-Frame Storyboard (Left 1010px)
  const framesToRender = board.frames.slice(0, 6);
  const frameCols = 3;
  const cardW = 312;
  const cardH = 340;
  const startX = 32;
  const startY = 148;
  const gap = 20;

  ctx.fillStyle = '#8CA0AB';
  ctx.font = buildUnicodeSafeCanvasFont('JetBrains Mono', 13, 700, false, 'mono');
  ctx.fillText('1. LIVE 9:16 STORYBOARD FRAMES', startX, startY - 8);

  for (let i = 0; i < framesToRender.length; i++) {
    const f = framesToRender[i];
    const col = i % frameCols;
    const row = Math.floor(i / frameCols);
    const cx = startX + col * (cardW + gap);
    const cy = startY + 8 + row * (cardH + gap);

    ctx.fillStyle = '#0D1418';
    drawRoundedRectPath(ctx, cx, cy, cardW, cardH, 10);
    ctx.fill();
    ctx.strokeStyle = '#1E2E37';
    ctx.stroke();

    // Visual preview box (top 190px)
    const previewX = cx + 12;
    const previewY = cy + 36;
    const previewW = cardW - 24;
    const previewH = 186;

    ctx.fillStyle = '#38bdf8';
    ctx.font = buildUnicodeSafeCanvasFont('JetBrains Mono', 12, 700, false, 'mono');
    ctx.fillText(`#${i + 1} ${f.timeSegment}`, cx + 12, cy + 24);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#2BB3C0';
    ctx.fillText(`${f.shotType} · ${f.cameraMove}`, cx + cardW - 12, cy + 24);
    ctx.textAlign = 'left';

    if (f.aiImageDataUrl) {
      try {
        const img = await loadImageElement(f.aiImageDataUrl);
        ctx.save();
        drawRoundedRectPath(ctx, previewX, previewY, previewW, previewH, 6);
        ctx.clip();
        const scale = Math.max(previewW / (img.width || 1), previewH / (img.height || 1));
        const dw = img.width * scale;
        const dh = img.height * scale;
        ctx.drawImage(
          img,
          previewX + (previewW - dw) / 2,
          previewY + (previewH - dh) / 2,
          dw,
          dh
        );
        ctx.restore();
      } catch {
        drawFrameSilhouette(ctx, f, previewX, previewY, previewW, previewH);
      }
    } else {
      drawFrameSilhouette(ctx, f, previewX, previewY, previewW, previewH);
    }

    ctx.fillStyle = '#F1F5F6';
    ctx.font = buildUnicodeSafeCanvasFont('Inter', 13, 700, false, 'sans');
    ctx.fillText((f.section || `Beat ${i + 1}`).slice(0, 32), cx + 12, previewY + previewH + 22);

    ctx.fillStyle = '#A2B3BC';
    ctx.font = buildUnicodeSafeCanvasFont('Inter', 12, 400, false, 'sans');
    const cueLines = wrapLines(ctx, f.visualCue, cardW - 24, 2);
    cueLines.forEach((line, lIdx) => {
      ctx.fillText(line, cx + 12, previewY + previewH + 42 + lIdx * 16);
    });

    ctx.fillStyle = '#7D939E';
    ctx.font = buildUnicodeSafeCanvasFont('Inter', 11, 400, false, 'sans');
    const spokenLines = wrapLines(ctx, f.spokenScript ? `"${f.spokenScript}"` : '', cardW - 24, 2);
    spokenLines.forEach((line, lIdx) => {
      ctx.fillText(line, cx + 12, previewY + previewH + 78 + lIdx * 14);
    });
  }

  // Section 2: Top-Down Lighting Floorplan (Right column: x=1032, w=536)
  const mapX = 1032;
  const mapY = 156;
  const mapW = 536;
  const mapH = 400;

  ctx.fillStyle = '#8CA0AB';
  ctx.font = buildUnicodeSafeCanvasFont('JetBrains Mono', 13, 700, false, 'mono');
  ctx.fillText('2. TOP-DOWN DARKROOM LIGHTING & CAMERA MAP', mapX, startY - 8);

  ctx.fillStyle = '#090F13';
  drawRoundedRectPath(ctx, mapX, mapY, mapW, mapH, 10);
  ctx.fill();
  ctx.strokeStyle = '#1E2E37';
  ctx.stroke();

  // Room grid lines
  ctx.strokeStyle = 'rgba(36, 53, 63, 0.55)';
  ctx.lineWidth = 1;
  for (let gx = 1; gx < 5; gx++) {
    const px = mapX + (mapW * gx) / 5;
    ctx.beginPath();
    ctx.moveTo(px, mapY + 12);
    ctx.lineTo(px, mapY + mapH - 12);
    ctx.stroke();
  }
  for (let gy = 1; gy < 4; gy++) {
    const py = mapY + (mapH * gy) / 4;
    ctx.beginPath();
    ctx.moveTo(mapX + 12, py);
    ctx.lineTo(mapX + mapW - 12, py);
    ctx.stroke();
  }

  // Draw lighting cones and nodes
  for (const node of board.lightingNodes) {
    if (node.enabled === false) continue;
    const nx = mapX + (node.x / 100) * mapW;
    const ny = mapY + (node.y / 100) * mapH;
    const hex = node.kind === 'camera' ? '#2BB3C0' : kelvinToColorHex(node.kelvin);

    if (node.kind !== 'subject' && node.kind !== 'backdrop' && node.kind !== 'prop') {
      const rad = ((node.rotationDeg - 90) * Math.PI) / 180;
      const halfSpread = ((node.beamAngleDeg || 45) * Math.PI) / 360;
      const coneLen = node.kind === 'camera' ? 118 : 96;
      ctx.fillStyle = node.kind === 'camera' ? 'rgba(43, 179, 192, 0.16)' : `${hex}28`;
      ctx.beginPath();
      ctx.moveTo(nx, ny);
      ctx.lineTo(nx + Math.cos(rad - halfSpread) * coneLen, ny + Math.sin(rad - halfSpread) * coneLen);
      ctx.lineTo(nx + Math.cos(rad + halfSpread) * coneLen, ny + Math.sin(rad + halfSpread) * coneLen);
      ctx.closePath();
      ctx.fill();
    }

    ctx.fillStyle = node.kind === 'subject' ? '#F1F5F6' : hex;
    ctx.beginPath();
    ctx.arc(nx, ny, node.kind === 'subject' ? 13 : 10, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#E2EBEE';
    ctx.font = buildUnicodeSafeCanvasFont('Inter', 11, 700, false, 'sans');
    ctx.textAlign = 'center';
    ctx.fillText(node.label.slice(0, 22), nx, ny + 22);
    ctx.fillStyle = '#7D939E';
    ctx.font = buildUnicodeSafeCanvasFont('JetBrains Mono', 10, 400, false, 'mono');
    ctx.fillText(
      node.kind === 'camera' ? `${node.lensMm || 28}mm` : `${node.kelvin}K · ${node.intensity}%`,
      nx,
      ny + 34
    );
    ctx.textAlign = 'left';
  }

  // Section 3: 3-Minute Solo Setup Checklist (Right bottom)
  const chkX = 1032;
  const chkY = 576;
  const chkW = 536;
  const chkH = 290;

  ctx.fillStyle = '#0D1418';
  drawRoundedRectPath(ctx, chkX, chkY, chkW, chkH, 10);
  ctx.fill();
  ctx.strokeStyle = '#1E2E37';
  ctx.stroke();

  ctx.fillStyle = '#38bdf8';
  ctx.font = buildUnicodeSafeCanvasFont('JetBrains Mono', 13, 700, false, 'mono');
  ctx.fillText('3. 3-MINUTE SOLO SETUP CHECKLIST', chkX + 16, chkY + 26);

  const checklist = generateThreeMinuteSetupChecklist(board.lightingNodes).slice(0, 6);
  checklist.forEach((item, idx) => {
    const iy = chkY + 54 + idx * 38;
    ctx.fillStyle = '#111B21';
    drawRoundedRectPath(ctx, chkX + 14, iy - 14, chkW - 28, 30, 6);
    ctx.fill();

    ctx.fillStyle = '#2BB3C0';
    ctx.font = buildUnicodeSafeCanvasFont('JetBrains Mono', 11, 700, false, 'mono');
    ctx.fillText(`0${item.stepNumber}`, chkX + 24, iy + 5);

    ctx.fillStyle = '#F1F5F6';
    ctx.font = buildUnicodeSafeCanvasFont('Inter', 12, 700, false, 'sans');
    ctx.fillText(item.label.slice(0, 38), chkX + 54, iy + 5);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#8CA0AB';
    ctx.font = buildUnicodeSafeCanvasFont('JetBrains Mono', 10, 400, false, 'mono');
    ctx.fillText(item.spec.slice(0, 30), chkX + chkW - 24, iy + 5);
    ctx.textAlign = 'left';
  });

  // Section 4: Second-by-Second Timeline Cue Sheet (Bottom full width)
  const tlX = 32;
  const tlY = 892;
  const tlW = width - 64;
  const tlH = 436;

  ctx.fillStyle = '#0D1418';
  drawRoundedRectPath(ctx, tlX, tlY, tlW, tlH, 10);
  ctx.fill();
  ctx.strokeStyle = '#1E2E37';
  ctx.stroke();

  ctx.fillStyle = '#2BB3C0';
  ctx.font = buildUnicodeSafeCanvasFont('JetBrains Mono', 13, 700, false, 'mono');
  ctx.fillText('4. SECOND-BY-SECOND REFERENCE CUES & ON-SCREEN TEXT SCHEDULE', tlX + 20, tlY + 28);

  const cues = board.timelineCues.slice(0, 9);
  cues.forEach((cue, idx) => {
    const cy = tlY + 56 + idx * 40;
    ctx.fillStyle = idx % 2 === 0 ? '#090F13' : '#0B1217';
    drawRoundedRectPath(ctx, tlX + 16, cy - 16, tlW - 32, 32, 6);
    ctx.fill();

    ctx.fillStyle = cue.color || '#38bdf8';
    ctx.fillRect(tlX + 16, cy - 16, 4, 32);

    ctx.fillStyle = '#38bdf8';
    ctx.font = buildUnicodeSafeCanvasFont('JetBrains Mono', 12, 700, false, 'mono');
    ctx.fillText(
      `${formatSecondsCompact(cue.startSec)}–${formatSecondsCompact(cue.endSec)}`,
      tlX + 30,
      cy + 4
    );

    ctx.fillStyle = '#2BB3C0';
    ctx.font = buildUnicodeSafeCanvasFont('JetBrains Mono', 11, 700, false, 'mono');
    ctx.fillText(`[${cue.cueType.toUpperCase()}]`, tlX + 150, cy + 4);

    ctx.fillStyle = '#F1F5F6';
    ctx.font = buildUnicodeSafeCanvasFont('Inter', 13, 700, false, 'sans');
    ctx.fillText((cue.title || '').slice(0, 26), tlX + 240, cy + 4);

    ctx.fillStyle = '#A2B3BC';
    ctx.font = buildUnicodeSafeCanvasFont('Inter', 12, 400, false, 'sans');
    ctx.fillText((cue.actionNote || '').slice(0, 68), tlX + 470, cy + 4);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#38bdf8';
    ctx.font = buildUnicodeSafeCanvasFont('JetBrains Mono', 12, 700, false, 'mono');
    ctx.fillText((cue.onScreenText || '').slice(0, 34), tlX + tlW - 30, cy + 4);
    ctx.textAlign = 'left';
  });

  const safeSlug = sanitizeDownloadFilename(board.title, 'youtumax-shoot-sheet', 48);

  const url = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeSlug}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
