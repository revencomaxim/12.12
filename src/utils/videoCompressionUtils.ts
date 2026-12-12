export const FREE_TIER_MAX_RECOMMENDED_DURATION_SEC = 180; // 3 minutes
export const CLIENT_VIDEO_COMPRESSION_MAX_DIMENSION_PX = 720;
export const CLIENT_VIDEO_COMPRESSION_SIZE_THRESHOLD_BYTES = 12 * 1024 * 1024; // 12 MB raw (safe under Vertex AI 20 MB base64 ceiling)
export const CLIENT_VIDEO_COMPRESSION_TARGET_BYTES = Math.floor(11.5 * 1024 * 1024); // Target <= 11.5 MB compressed
export const CLIENT_VIDEO_COMPRESSION_PLAYBACK_RATE = 1.0; // Strictly 1:1 realtime to preserve exact scene timestamps & audio sync

export function computeTargetVideoBitrateBps(
  durationSec: number,
  targetBytes = CLIENT_VIDEO_COMPRESSION_TARGET_BYTES,
  audioBitsPerSecond = 96_000
): number {
  const safeDuration = Math.max(1, Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 30);
  // Reserve ~8% for container overhead + audio track
  const totalBudgetBps = Math.floor((targetBytes * 8 * 0.92) / safeDuration);
  const videoBudgetBps = totalBudgetBps - audioBitsPerSecond;
  return Math.max(250_000, Math.min(1_400_000, videoBudgetBps));
}

export interface VideoMetadataInspection {
  durationSec: number;
  width: number;
  height: number;
  sizeBytes: number;
  isOverDurationWarning: boolean;
  needsCompression: boolean;
  targetWidth: number;
  targetHeight: number;
}

export type VideoShieldMetadata = VideoMetadataInspection;

export function isVideoOverFreeTierDuration(durationSec: number): boolean {
  return Number.isFinite(durationSec) && durationSec > FREE_TIER_MAX_RECOMMENDED_DURATION_SEC;
}

export function computeDownscaledDimensions(
  width: number,
  height: number,
  maxDimension = CLIENT_VIDEO_COMPRESSION_MAX_DIMENSION_PX
): { width: number; height: number; downscaled: boolean } {
  const safeW = Math.max(2, Math.round(Number(width) || 720));
  const safeH = Math.max(2, Math.round(Number(height) || 1280));
  const largest = Math.max(safeW, safeH);
  if (largest <= maxDimension) {
    return {
      width: safeW % 2 === 0 ? safeW : safeW - 1,
      height: safeH % 2 === 0 ? safeH : safeH - 1,
      downscaled: false,
    };
  }
  const scale = maxDimension / largest;
  const rawTargetW = Math.max(2, Math.round(safeW * scale));
  const rawTargetH = Math.max(2, Math.round(safeH * scale));
  return {
    width: rawTargetW % 2 === 0 ? rawTargetW : rawTargetW - 1,
    height: rawTargetH % 2 === 0 ? rawTargetH : rawTargetH - 1,
    downscaled: true,
  };
}

export function evaluateVideoShieldRequirements(input: {
  durationSec: number;
  width: number;
  height: number;
  sizeBytes: number;
}): VideoMetadataInspection {
  const durationSec = Math.max(0, Number(input.durationSec) || 0);
  const width = Math.max(0, Math.round(Number(input.width) || 0));
  const height = Math.max(0, Math.round(Number(input.height) || 0));
  const sizeBytes = Math.max(0, Math.round(Number(input.sizeBytes) || 0));

  const isOverDurationWarning = isVideoOverFreeTierDuration(durationSec);
  const { width: targetWidth, height: targetHeight, downscaled } = computeDownscaledDimensions(
    width || 720,
    height || 1280,
    CLIENT_VIDEO_COMPRESSION_MAX_DIMENSION_PX
  );

  // Needs compression if resolution > 720p OR file size > 16 MB
  const isHighRes = Math.min(width, height) > CLIENT_VIDEO_COMPRESSION_MAX_DIMENSION_PX || downscaled;
  const isOversized = sizeBytes > CLIENT_VIDEO_COMPRESSION_SIZE_THRESHOLD_BYTES;
  const needsCompression = isHighRes || isOversized;

  return {
    durationSec,
    width,
    height,
    sizeBytes,
    isOverDurationWarning,
    needsCompression,
    targetWidth,
    targetHeight,
  };
}

/**
 * Computes a deterministic SHA-256 fingerprint of a video File in the browser.
 * For files <= 50 MB, hashes the entire ArrayBuffer; for larger files, hashes
 * head/mid/tail 8 MB slices plus exact byte size so hashing stays fast.
 */
export async function computeVideoFileSha256(file: File | Blob): Promise<string> {
  if (typeof globalThis.crypto?.subtle?.digest !== 'function') {
    return '';
  }
  try {
    const fullHashLimitBytes = 50 * 1024 * 1024;
    const sampleChunkBytes = 8 * 1024 * 1024;
    let bufferToHash: ArrayBuffer;
    if (file.size <= fullHashLimitBytes) {
      bufferToHash = await file.arrayBuffer();
    } else {
      const midStart = Math.floor(file.size / 2) - Math.floor(sampleChunkBytes / 2);
      const [head, mid, tail] = await Promise.all([
        file.slice(0, sampleChunkBytes).arrayBuffer(),
        file.slice(midStart, midStart + sampleChunkBytes).arrayBuffer(),
        file.slice(file.size - sampleChunkBytes, file.size).arrayBuffer(),
      ]);
      const combined = new Uint8Array(
        head.byteLength + mid.byteLength + tail.byteLength + 16
      );
      combined.set(new Uint8Array(head), 0);
      combined.set(new Uint8Array(mid), head.byteLength);
      combined.set(new Uint8Array(tail), head.byteLength + mid.byteLength);
      const sizeBytes = new TextEncoder().encode(String(file.size));
      combined.set(
        sizeBytes.slice(0, 16),
        head.byteLength + mid.byteLength + tail.byteLength
      );
      bufferToHash = combined.buffer;
    }

    const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', bufferToHash);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return '';
  }
}

/**
 * Reads duration, width, height, and size from a browser video File.
 */
export async function inspectBrowserVideoFile(file: File): Promise<VideoMetadataInspection> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return evaluateVideoShieldRequirements({
      durationSec: 0,
      width: 720,
      height: 1280,
      sizeBytes: file.size,
    });
  }

  return new Promise((resolve) => {
    const videoEl = document.createElement('video');
    videoEl.preload = 'metadata';
    videoEl.muted = true;
    videoEl.playsInline = true;
    const objectUrl = URL.createObjectURL(file);

    let settled = false;
    const finish = (durationSec: number, width: number, height: number) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(objectUrl);
      resolve(
        evaluateVideoShieldRequirements({
          durationSec,
          width,
          height,
          sizeBytes: file.size,
        })
      );
    };

    const timer = window.setTimeout(() => {
      finish(0, 720, 1280);
    }, 3500);

    videoEl.onloadedmetadata = () => {
      window.clearTimeout(timer);
      finish(
        Number.isFinite(videoEl.duration) ? videoEl.duration : 0,
        videoEl.videoWidth || 720,
        videoEl.videoHeight || 1280
      );
    };

    videoEl.onerror = () => {
      window.clearTimeout(timer);
      finish(0, 720, 1280);
    };

    videoEl.src = objectUrl;
  });
}

export interface ClientVideoCompressionResult {
  file: File;
  wasCompressed: boolean;
  originalBytes: number;
  finalBytes: number;
  targetWidth: number;
  targetHeight: number;
}

/**
 * Downscales / compresses an oversized (`> 16 MB`) or high-res (`> 720p`) video file client-side
 * (targeting ~480p-720p, moderate bitrate ~1.1 Mbps video + 96 kbps audio) with a live progress callback.
 * Gracefully falls back to the original file if the browser does not support canvas/MediaRecorder capture.
 */
export async function compressVideoFileClientSide(
  file: File,
  metadata: VideoMetadataInspection,
  onProgress?: (percent: number, stage: string) => void
): Promise<ClientVideoCompressionResult> {
  if (
    !metadata.needsCompression ||
    typeof document === 'undefined' ||
    typeof MediaRecorder === 'undefined'
  ) {
    return {
      file,
      wasCompressed: false,
      originalBytes: file.size,
      finalBytes: file.size,
      targetWidth: metadata.targetWidth,
      targetHeight: metadata.targetHeight,
    };
  }

  const preferredMimes = [
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4',
  ];
  const supportedMime =
    preferredMimes.find((m) => {
      try {
        return MediaRecorder.isTypeSupported(m);
      } catch {
        return false;
      }
    }) || '';

  if (!supportedMime) {
    return {
      file,
      wasCompressed: false,
      originalBytes: file.size,
      finalBytes: file.size,
      targetWidth: metadata.targetWidth,
      targetHeight: metadata.targetHeight,
    };
  }

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const videoEl = document.createElement('video');
    videoEl.src = objectUrl;
    videoEl.playsInline = true;
    videoEl.crossOrigin = 'anonymous';
    // Strictly 1.0x realtime so compressed output preserves exact 1:1 scene timestamps & audio pitch
    videoEl.playbackRate = CLIENT_VIDEO_COMPRESSION_PLAYBACK_RATE;

    const canvas = document.createElement('canvas');
    canvas.width = metadata.targetWidth || 540;
    canvas.height = metadata.targetHeight || 960;
    const ctx = canvas.getContext('2d');

    if (!ctx || typeof (canvas as any).captureStream !== 'function') {
      URL.revokeObjectURL(objectUrl);
      resolve({
        file,
        wasCompressed: false,
        originalBytes: file.size,
        finalBytes: file.size,
        targetWidth: metadata.targetWidth,
        targetHeight: metadata.targetHeight,
      });
      return;
    }

    let settled = false;
    let animFrameId = 0;
    let transcodeTimeoutId: number | null = null;
    let audioCtx: AudioContext | null = null;
    let activeRecorder: MediaRecorder | null = null;

    const cleanupResources = () => {
      if (animFrameId) {
        cancelAnimationFrame(animFrameId);
        animFrameId = 0;
      }
      if (transcodeTimeoutId !== null) {
        window.clearTimeout(transcodeTimeoutId);
        transcodeTimeoutId = null;
      }
      try {
        videoEl.pause();
        videoEl.removeAttribute('src');
        videoEl.load();
      } catch {
        // ignore video cleanup errors
      }
      if (audioCtx) {
        void audioCtx.close().catch(() => {});
        audioCtx = null;
      }
      URL.revokeObjectURL(objectUrl);
    };

    const fallbackWithOriginal = () => {
      if (settled) return;
      settled = true;
      try {
        if (activeRecorder && activeRecorder.state === 'recording') {
          activeRecorder.ondataavailable = null;
          activeRecorder.onstop = null;
          activeRecorder.stop();
        }
      } catch {
        // ignore
      }
      cleanupResources();
      resolve({
        file,
        wasCompressed: false,
        originalBytes: file.size,
        finalBytes: file.size,
        targetWidth: metadata.targetWidth,
        targetHeight: metadata.targetHeight,
      });
    };

    videoEl.onloadedmetadata = async () => {
      try {
        const totalDur = Math.max(1, metadata.durationSec || videoEl.duration || 30);
        const videoBitsPerSecond = computeTargetVideoBitrateBps(totalDur);
        onProgress?.(5, `Optimizing video to ${canvas.width}×${canvas.height} (1:1 timing)...`);
        const canvasStream: MediaStream = (canvas as any).captureStream(24);

        // Capture audio silently through a muted AudioContext -> MediaStreamAudioDestinationNode
        // (never connected to audioCtx.destination so speakers stay completely silent during compression)
        let audioCapturedSilently = false;
        const AudioCtxCtor =
          typeof window !== 'undefined'
            ? window.AudioContext ||
              (window as unknown as { webkitAudioContext?: typeof AudioContext })
                .webkitAudioContext
            : undefined;
        if (AudioCtxCtor) {
          try {
            audioCtx = new AudioCtxCtor();
            const sourceNode = audioCtx.createMediaElementSource(videoEl);
            const destNode = audioCtx.createMediaStreamDestination();
            sourceNode.connect(destNode);
            for (const audioTrack of destNode.stream.getAudioTracks()) {
              canvasStream.addTrack(audioTrack);
            }
            // Note: because sourceNode is routed ONLY to destNode (not audioCtx.destination),
            // playback is 100% silent while full audio is still captured into the WebM/MP4 stream.
            videoEl.muted = false;
            audioCapturedSilently = true;
          } catch {
            if (audioCtx) {
              void audioCtx.close().catch(() => {});
              audioCtx = null;
            }
          }
        }

        if (!audioCapturedSilently) {
          // Safe silent fallback so audio never blasts aloud through speakers
          videoEl.muted = true;
        }

        const chunks: BlobPart[] = [];
        const recorder = new MediaRecorder(canvasStream, {
          mimeType: supportedMime,
          videoBitsPerSecond,
          audioBitsPerSecond: 96_000,
        });
        activeRecorder = recorder;

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            chunks.push(ev.data);
          }
        };

        recorder.onerror = () => fallbackWithOriginal();

        recorder.onstop = () => {
          if (settled) return;
          settled = true;
          cleanupResources();

          const outType = supportedMime.startsWith('video/mp4') ? 'video/mp4' : 'video/webm';
          const ext = outType === 'video/mp4' ? 'mp4' : 'webm';
          const blob = new Blob(chunks, { type: outType });

          // Use compressed blob only if it is valid and smaller than the original
          if (blob.size > 4096 && blob.size < file.size) {
            const baseName = file.name.replace(/\.[^.]+$/, '');
            const compressedFile = new File([blob], `${baseName}-720p.${ext}`, {
              type: outType,
              lastModified: Date.now(),
            });
            onProgress?.(100, 'Client-side 720p optimization complete');
            resolve({
              file: compressedFile,
              wasCompressed: true,
              originalBytes: file.size,
              finalBytes: compressedFile.size,
              targetWidth: canvas.width,
              targetHeight: canvas.height,
            });
          } else {
            resolve({
              file,
              wasCompressed: false,
              originalBytes: file.size,
              finalBytes: file.size,
              targetWidth: metadata.targetWidth,
              targetHeight: metadata.targetHeight,
            });
          }
        };

        // Hard transcode timeout to prevent hangs if play() or onended stalls
        const hardTimeoutMs = Math.max(45_000, Math.ceil(totalDur * 2200) + 15_000);
        transcodeTimeoutId = window.setTimeout(() => {
          fallbackWithOriginal();
        }, hardTimeoutMs);

        const renderLoop = () => {
          if (settled) return;
          if (!videoEl.paused && !videoEl.ended) {
            ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
            const pct = Math.min(98, Math.max(6, Math.round((videoEl.currentTime / totalDur) * 95)));
            onProgress?.(
              pct,
              `Optimizing video to ${canvas.width}×${canvas.height} (${pct}%)...`
            );
            animFrameId = requestAnimationFrame(renderLoop);
          }
        };

        videoEl.onended = () => {
          if (recorder.state === 'recording') {
            recorder.stop();
          }
        };

        recorder.start(250);
        if (audioCtx && audioCtx.state === 'suspended') {
          await audioCtx.resume().catch(() => {});
        }
        await videoEl.play();
        renderLoop();
      } catch {
        fallbackWithOriginal();
      }
    };

    videoEl.onerror = () => fallbackWithOriginal();
  });
}
