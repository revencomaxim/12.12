import { computeCompressionRatioStats } from './instagramPulseUtils';
import { computeDownscaledDimensions } from './videoCompressionUtils';

export type VideoCompressionPreset = 'ultra' | 'balanced' | 'keyframes-only';

export interface ExtractedVideoFrame {
  timestampSec: number;
  dataUrl: string;
}

export interface CompressedVideoResult {
  localMediaId?: string;
  playbackObjectUrl?: string;
  posterDataUrl: string;
  frames: ExtractedVideoFrame[];
  durationSec: number;
  width: number;
  height: number;
  originalBytes: number;
  compressedBytes: number;
  savedPercent: number;
  badgeText: string;
  preset: VideoCompressionPreset;
  storedClipBytes: number;
}

const IDB_NAME = 'mr_board_compressed_media_v1';
const IDB_STORE = 'blobs';

function openMediaDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveCompressedMediaBlob(mediaId: string, blob: Blob): Promise<boolean> {
  const db = await openMediaDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(blob, mediaId);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function loadCompressedMediaBlobUrl(mediaId: string): Promise<string | null> {
  const db = await openMediaDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(mediaId);
      req.onsuccess = () => {
        const val = req.result;
        if (val instanceof Blob) {
          resolve(URL.createObjectURL(val));
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function compressImageFileForBoard(file: File, maxEdge = 1100, quality = 0.78): Promise<{
  dataUrl: string;
  originalBytes: number;
  compressedBytes: number;
  badgeText: string;
}> {
  const imgUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image'));
      el.src = imgUrl;
    });
    const { width: w, height: h } = computeDownscaledDimensions(
      img.naturalWidth || 640,
      img.naturalHeight || 640,
      maxEdge
    );
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(img, 0, 0, w, h);
    }
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const compressedBytes = Math.round((dataUrl.length * 3) / 4);
    const stats = computeCompressionRatioStats(file.size, compressedBytes);
    return {
      dataUrl,
      originalBytes: file.size,
      compressedBytes,
      badgeText: stats.badgeText,
    };
  } finally {
    URL.revokeObjectURL(imgUrl);
  }
}

function seekVideoTo(video: HTMLVideoElement, timeSec: number): Promise<void> {
  return new Promise((resolve) => {
    const target = Math.max(0, Math.min(Math.max(0.05, (video.duration || 1) - 0.05), timeSec));
    if (Math.abs(video.currentTime - target) < 0.02) {
      resolve();
      return;
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      video.removeEventListener('seeked', finish);
      video.removeEventListener('error', finish);
      resolve();
    };
    const timer = setTimeout(finish, 900);
    video.addEventListener('seeked', finish);
    video.addEventListener('error', finish);
    try {
      video.currentTime = target;
    } catch {
      finish();
    }
  });
}

/**
 * Compresses an uploaded video aggressively client-side so storage stays ultra-small
 * while preserving crisp visual clarity + chronological keyframes for full Gemini Vision analysis.
 */
export async function compressVideoFileForBoard(
  file: File,
  preset: VideoCompressionPreset = 'ultra',
  onProgress?: (pct: number, stage: string) => void
): Promise<CompressedVideoResult> {
  const rawObjectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = rawObjectUrl;

  try {
    onProgress?.(8, 'Reading video metadata...');
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out reading video metadata')), 10000);
      video.onloadedmetadata = () => {
        clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        clearTimeout(timer);
        reject(new Error('Unsupported video codec in browser'));
      };
    });

    const durationSec = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 10;
    const natW = video.videoWidth || 720;
    const natH = video.videoHeight || 1280;
    const maxEdge = preset === 'balanced' ? 640 : 480;
    const { width: scaledW, height: scaledH } = computeDownscaledDimensions(natW, natH, maxEdge);
    const targetW = Math.max(160, scaledW);
    const targetH = Math.max(160, scaledH);

    // 1. Extract 6-8 sharp evenly-spaced chronological keyframes for Gemini Vision
    const frameCount = preset === 'keyframes-only' ? 8 : preset === 'balanced' ? 8 : 6;
    const frameCanvas = document.createElement('canvas');
    frameCanvas.width = targetW;
    frameCanvas.height = targetH;
    const frameCtx = frameCanvas.getContext('2d');

    const frames: ExtractedVideoFrame[] = [];
    for (let i = 0; i < frameCount; i++) {
      const frac = i / Math.max(1, frameCount - 1);
      const ts = Math.min(durationSec * 0.96, Math.max(0.05, durationSec * frac));
      await seekVideoTo(video, ts);
      if (frameCtx) {
        frameCtx.drawImage(video, 0, 0, targetW, targetH);
        const jpegQuality = preset === 'balanced' ? 0.72 : 0.62;
        const dataUrl = frameCanvas.toDataURL('image/jpeg', jpegQuality);
        frames.push({ timestampSec: Number(ts.toFixed(1)), dataUrl });
      }
      onProgress?.(12 + Math.round(((i + 1) / frameCount) * 35), `Extracting AI vision frame ${i + 1}/${frameCount}...`);
    }

    const posterDataUrl = frames[0]?.dataUrl || '';
    const framesApproxBytes = frames.reduce((sum, f) => sum + Math.round((f.dataUrl.length * 3) / 4), 0);

    // 2. If preset is keyframes-only, skip re-encoding video blob (99%+ savings, instant!)
    if (preset === 'keyframes-only') {
      onProgress?.(100, 'Extreme AI keyframes ready');
      const stats = computeCompressionRatioStats(file.size, framesApproxBytes);
      return {
        posterDataUrl,
        frames,
        durationSec,
        width: targetW,
        height: targetH,
        originalBytes: file.size,
        compressedBytes: framesApproxBytes,
        savedPercent: stats.savedPercent,
        badgeText: stats.badgeText,
        preset,
        storedClipBytes: 0,
      };
    }

    // 3. Re-encode a lightweight playable WebM clip via MediaRecorder + canvas downscale
    // Cap real-time transcode at max 16s of clip (at 2x playback speed = <=8s wall clock!) for snappy UX
    let compressedBlob: Blob | null = null;
    const canRecord =
      typeof MediaRecorder !== 'undefined' &&
      typeof frameCanvas.captureStream === 'function' &&
      (MediaRecorder.isTypeSupported('video/webm;codecs=vp8') || MediaRecorder.isTypeSupported('video/webm'));

    if (canRecord && file.size > 600_000) {
      onProgress?.(52, 'Compressing video for ultra-light playback...');
      try {
        const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
          ? 'video/webm;codecs=vp9'
          : MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
            ? 'video/webm;codecs=vp8'
            : 'video/webm';
        const videoBitsPerSecond = preset === 'balanced' ? 620_000 : 320_000;
        const stream = frameCanvas.captureStream(18);
        const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond });
        const chunks: BlobPart[] = [];
        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) chunks.push(ev.data);
        };

        const stopped = new Promise<Blob>((resolve) => {
          recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
        });

        await seekVideoTo(video, 0);
        video.playbackRate = durationSec > 12 ? 2.0 : 1.5;
        recorder.start(250);

        const maxRecordMs = Math.min(9500, Math.max(2000, (durationSec / video.playbackRate) * 1000 + 350));
        let rafId = 0;
        const drawLoop = () => {
          if (frameCtx && !video.paused && !video.ended) {
            frameCtx.drawImage(video, 0, 0, targetW, targetH);
          }
          const pct = Math.min(94, 52 + Math.round((video.currentTime / Math.max(1, durationSec)) * 42));
          onProgress?.(pct, 'Hard-compressing video stream...');
          rafId = requestAnimationFrame(drawLoop);
        };

        await video.play().catch(() => {});
        drawLoop();

        await new Promise<void>((resolve) => {
          const doneTimer = setTimeout(resolve, maxRecordMs);
          video.onended = () => {
            clearTimeout(doneTimer);
            resolve();
          };
        });

        cancelAnimationFrame(rafId);
        video.pause();
        if (recorder.state !== 'inactive') recorder.stop();
        const candidate = await stopped;
        if (candidate.size > 4000 && candidate.size < file.size) {
          compressedBlob = candidate;
        }
      } catch {
        compressedBlob = null;
      }
    }

    // If original file was already tiny (<= 3.5MB) and transcode didn't shrink it, store original blob in IndexedDB
    const blobToStore = compressedBlob || (file.size <= 4_500_000 ? file : null);
    let localMediaId: string | undefined;
    let playbackObjectUrl: string | undefined;
    let storedClipBytes = 0;

    if (blobToStore) {
      localMediaId = `vid-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const saved = await saveCompressedMediaBlob(localMediaId, blobToStore);
      if (saved) {
        playbackObjectUrl = URL.createObjectURL(blobToStore);
        storedClipBytes = blobToStore.size;
      } else {
        localMediaId = undefined;
      }
    }

    const totalStoredBytes = storedClipBytes > 0 ? storedClipBytes : framesApproxBytes;
    const stats = computeCompressionRatioStats(file.size, totalStoredBytes);
    onProgress?.(100, `Compressed: ${stats.badgeText}`);

    return {
      localMediaId,
      playbackObjectUrl,
      posterDataUrl,
      frames,
      durationSec,
      width: targetW,
      height: targetH,
      originalBytes: file.size,
      compressedBytes: totalStoredBytes,
      savedPercent: stats.savedPercent,
      badgeText: stats.badgeText,
      preset,
      storedClipBytes,
    };
  } finally {
    URL.revokeObjectURL(rawObjectUrl);
  }
}
