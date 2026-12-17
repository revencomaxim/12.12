import type { RoughCutSegment } from './audioSilenceAnalyzer';
import type { SupportedFcpxmlFps } from './fcpxmlExporter';
import { masterRoughCutAudio, toNativeAudioBuffer } from './offlineAudioMaster';
import type { VoicePolishPreset } from './voicePolishChain';
import {
  computeEvenExportDimensions,
  detectExportCapabilities,
  toEvenDimension,
  type AudioEncoderProbeLike,
  type DetectExportCapabilitiesOptions,
  type ExportCapabilities,
  type ExportContainerFormat,
  type ExportResolutionPreset,
  type VideoEncoderProbeLike,
} from './exportCapabilities';

export {
  computeEvenExportDimensions,
  detectExportCapabilities,
  toEvenDimension,
  type AudioEncoderProbeLike,
  type DetectExportCapabilitiesOptions,
  type ExportCapabilities,
  type ExportContainerFormat,
  type ExportResolutionPreset,
  type VideoEncoderProbeLike,
};

export interface RoughCutExportProgress {
  phase: 'audio' | 'video' | 'packaging';
  pct: number;
  label: string;
  frameIndex?: number;
  totalFrames?: number;
}

export interface ExportRoughCutVideoOptions {
  videoFile: File;
  decodedAudioBuffer?: AudioBuffer | null;
  keptSegments: RoughCutSegment[];
  fps: SupportedFcpxmlFps;
  resolution: ExportResolutionPreset;
  voicePreset: VoicePolishPreset;
  normalizeTo14Lufs: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: RoughCutExportProgress) => void;
}

export interface ExportRoughCutVideoStats {
  sizeBytes: number;
  durationSec: number;
  inputLufs: number;
  outputLufs: number;
  peakDbTp: number;
  width: number;
  height: number;
  fps: SupportedFcpxmlFps;
  videoCodec: string;
  audioCodec: string;
}

export interface ExportRoughCutVideoResult {
  blob: Blob;
  fileName: string;
  mimeType: string;
  container: ExportContainerFormat;
  stats: ExportRoughCutVideoStats;
}

export interface TimelineFrameEntry {
  frameIndex: number;
  srcTimestampSec: number;
  outTimestampSec: number;
  durationSec: number;
}

function createAbortError(message = 'Video export was canceled.'): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException(message, 'AbortError');
  }
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw createAbortError();
  }
}

/**
 * Maps every frame on the continuous CFR output timeline (`0 .. editedDurationSec`)
 * to its exact monotonically increasing source timestamp inside `keptSegments`.
 */
export function buildTimelineFrameSchedule(
  keptSegments: RoughCutSegment[],
  fps: SupportedFcpxmlFps,
  maxSourceSec?: number
): { frames: TimelineFrameEntry[]; totalEditedSec: number } {
  const ordered = [...(keptSegments || [])]
    .filter((s) => s.enabled && Number.isFinite(s.startSec) && Number.isFinite(s.endSec) && s.endSec > s.startSec)
    .sort((a, b) => a.startSec - b.startSec);

  if (ordered.length === 0) {
    return { frames: [], totalEditedSec: 0 };
  }

  const intervals: Array<{ startSec: number; endSec: number; outStart: number; outEnd: number }> = [];
  let cursor = 0;
  for (const seg of ordered) {
    const dur = seg.endSec - seg.startSec;
    intervals.push({
      startSec: seg.startSec,
      endSec: seg.endSec,
      outStart: cursor,
      outEnd: cursor + dur,
    });
    cursor += dur;
  }

  const totalEditedSec = cursor;
  const frameDur = 1 / Math.max(1, fps);
  const totalFrames = Math.max(1, Math.round(totalEditedSec * fps));
  const safeMaxSrc =
    typeof maxSourceSec === 'number' && Number.isFinite(maxSourceSec) && maxSourceSec > 0.01
      ? maxSourceSec - 0.002
      : Number.POSITIVE_INFINITY;

  const frames: TimelineFrameEntry[] = [];
  let intervalIdx = 0;
  let lastSrcTs = 0;

  for (let i = 0; i < totalFrames; i += 1) {
    const outTimestampSec = i / fps;
    while (
      intervalIdx < intervals.length - 1 &&
      outTimestampSec >= intervals[intervalIdx].outEnd - 1e-6
    ) {
      intervalIdx += 1;
    }
    const active = intervals[intervalIdx];
    const offsetInSeg = Math.max(0, outTimestampSec - active.outStart);
    const rawSrcTs = Math.min(active.endSec - 0.001, active.startSec + offsetInSeg);
    const clampedSrc = Math.min(safeMaxSrc, Math.max(lastSrcTs, rawSrcTs));
    lastSrcTs = clampedSrc;

    frames.push({
      frameIndex: i,
      srcTimestampSec: clampedSrc,
      outTimestampSec,
      durationSec: frameDur,
    });
  }

  return { frames, totalEditedSec };
}

function buildExportSlug(rawFileName: string): string {
  const base = String(rawFileName || 'rough-cut')
    .replace(/\.[^/.]+$/, '')
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56);
  return base || 'rough-cut';
}

async function decodeFileAudioIfNeeded(
  videoFile: File,
  existing?: AudioBuffer | null
): Promise<AudioBuffer> {
  if (existing) return existing;
  const AudioCtxCtor =
    typeof window !== 'undefined'
      ? window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;
  if (!AudioCtxCtor) {
    throw new Error('WebAudio API is unavailable to decode source audio.');
  }
  const ctx = new AudioCtxCtor();
  try {
    const arr = await videoFile.arrayBuffer();
    return await ctx.decodeAudioData(arr);
  } finally {
    try {
      await ctx.close();
    } catch {
      // ignore
    }
  }
}

/**
 * Memory-safe, cancellable browser GPU video + mastered audio exporter powered by
 * WebCodecs + dynamically imported `mediabunny`.
 */
export async function exportRoughCutVideo(
  opts: ExportRoughCutVideoOptions
): Promise<ExportRoughCutVideoResult> {
  const {
    videoFile,
    decodedAudioBuffer,
    keptSegments,
    fps,
    resolution,
    voicePreset,
    normalizeTo14Lufs,
    signal,
    onProgress,
  } = opts;

  throwIfAborted(signal);

  const enabledCount = (keptSegments || []).filter((s) => s.enabled && s.endSec > s.startSec).length;
  if (enabledCount === 0) {
    throw new Error('Enable at least one timeline segment before exporting video.');
  }

  // Phase 1 (0-20%): Offline Studio Audio Mastering (-14 LUFS, -1.5 dBTP, 12ms micro-crossfades)
  onProgress?.({
    phase: 'audio',
    pct: 4,
    label: normalizeTo14Lufs
      ? '1/3 Mastering voice to -14 LUFS...'
      : '1/3 Stitching voice & polishing cuts...',
  });

  const srcAudioBuffer = await decodeFileAudioIfNeeded(videoFile, decodedAudioBuffer);
  throwIfAborted(signal);

  const mastered = await masterRoughCutAudio({
    sourceBuffer: srcAudioBuffer,
    segments: keptSegments,
    voicePreset,
    normalizeTo14Lufs,
  });
  throwIfAborted(signal);

  onProgress?.({
    phase: 'audio',
    pct: 20,
    label: `1/3 Mastered audio (${mastered.inputLufs.toFixed(1)} → ${mastered.outputLufs.toFixed(1)} LUFS)`,
  });

  // Dynamic import of mediabunny ONLY when user actually exports -> zero cold-boot bundle bloat
  const mb = await import('mediabunny');
  throwIfAborted(signal);

  const input = new mb.Input({
    formats: mb.ALL_FORMATS,
    source: new mb.BlobSource(videoFile),
  });

  let output: InstanceType<typeof mb.Output> | null = null;
  let exportFinalized = false;

  const abortHandler = () => {
    try {
      input.dispose();
    } catch {
      // ignore
    }
    if (output && !exportFinalized && output.state === 'started') {
      void output.cancel().catch(() => {});
    }
  };
  signal?.addEventListener('abort', abortHandler, { once: true });

  try {
    const videoTrack = await input.getPrimaryVideoTrack();
    if (!videoTrack) {
      throw new Error('No video track found in the selected local file.');
    }

    const [srcWidth, srcHeight, trackDuration] = await Promise.all([
      videoTrack.getDisplayWidth(),
      videoTrack.getDisplayHeight(),
      videoTrack.computeDuration(),
    ]);
    throwIfAborted(signal);

    const caps = await detectExportCapabilities({
      width: srcWidth,
      height: srcHeight,
      fps,
      resolution,
    });
    if (!caps.canExportVideo) {
      throw new Error(caps.reason || 'Browser does not support WebCodecs video export.');
    }

    const { frames } = buildTimelineFrameSchedule(keptSegments, fps, trackDuration);
    if (frames.length === 0) {
      throw new Error('No frames available in kept timeline segments.');
    }

    const target = new mb.BufferTarget();
    const format =
      caps.container === 'mp4'
        ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' })
        : new mb.WebMOutputFormat();
    output = new mb.Output({ format, target });

    const videoSource = new mb.VideoSampleSource({
      codec: caps.videoCodec,
      quality: new mb.Quality({
        bitrate: caps.videoBitrate,
        bitrateMode: 'variable',
      }),
      fullCodecString: caps.videoCodecString,
      keyFrameInterval: 2,
    });

    const audioSource = new mb.AudioSampleSource({
      codec: caps.audioCodec,
      quality: new mb.Quality({
        bitrate: caps.audioBitrate,
        bitrateMode: 'variable',
      }),
      fullCodecString: caps.audioCodecString,
    });

    output.addVideoTrack(videoSource, { frameRate: fps });
    output.addAudioTrack(audioSource);

    await output.start();
    throwIfAborted(signal);

    // Phase 2 (20-92%): Decode kept frames with rotation/scaling applied, remap gaplessly, encode & .close()
    const canvasSink = new mb.CanvasSink(videoTrack, {
      width: caps.width,
      height: caps.height,
      fit: 'contain',
      poolSize: 4,
    });

    let fallbackCanvas: HTMLCanvasElement | OffscreenCanvas | null = null;
    if (typeof OffscreenCanvas !== 'undefined') {
      fallbackCanvas = new OffscreenCanvas(caps.width, caps.height);
    } else if (typeof document !== 'undefined') {
      const el = document.createElement('canvas');
      el.width = caps.width;
      el.height = caps.height;
      fallbackCanvas = el;
    }

    const srcTimestamps = frames.map((f) => f.srcTimestampSec);
    let lastValidCanvas: HTMLCanvasElement | OffscreenCanvas | null = fallbackCanvas;
    let processedCount = 0;

    for await (const wrapped of canvasSink.canvasesAtTimestamps(srcTimestamps)) {
      throwIfAborted(signal);

      const frameMeta = frames[processedCount];
      if (!frameMeta) break;

      const drawSource = wrapped?.canvas ?? lastValidCanvas;
      if (wrapped?.canvas) {
        lastValidCanvas = wrapped.canvas;
      }

      if (drawSource) {
        if (typeof VideoFrame !== 'undefined') {
          const vf = new VideoFrame(drawSource, {
            timestamp: Math.round(frameMeta.outTimestampSec * 1_000_000),
            duration: Math.round(frameMeta.durationSec * 1_000_000),
          });
          const vs = new mb.VideoSample(vf);
          try {
            await videoSource.add(vs);
          } finally {
            vs.close();
            vf.close();
          }
        } else {
          const vs = new mb.VideoSample(drawSource, {
            timestamp: frameMeta.outTimestampSec,
            duration: frameMeta.durationSec,
          });
          try {
            await videoSource.add(vs);
          } finally {
            vs.close();
          }
        }
      }

      processedCount += 1;
      if (processedCount === frames.length || processedCount % 3 === 0) {
        const videoPct = 20 + Math.round((processedCount / frames.length) * 72);
        const relPct = Math.round((processedCount / frames.length) * 100);
        onProgress?.({
          phase: 'video',
          pct: Math.min(92, videoPct),
          label: `2/3 Encoding GPU video (${relPct}%)...`,
          frameIndex: processedCount,
          totalFrames: frames.length,
        });
      }
    }

    videoSource.close();
    throwIfAborted(signal);

    // Phase 3 (92-100%): Encode mastered AudioBuffer chunks & package container
    onProgress?.({
      phase: 'packaging',
      pct: 94,
      label: `3/3 Packaging ${caps.container.toUpperCase()}...`,
    });

    const nativeAudio = toNativeAudioBuffer(mastered.masteredBuffer);
    const audioSamples = mb.AudioSample.fromAudioBuffer(nativeAudio, 0);
    try {
      for (let i = 0; i < audioSamples.length; i += 1) {
        throwIfAborted(signal);
        await audioSource.add(audioSamples[i]);
        const audioPct = 94 + Math.round(((i + 1) / Math.max(1, audioSamples.length)) * 4);
        onProgress?.({
          phase: 'packaging',
          pct: Math.min(98, audioPct),
          label: `3/3 Packaging ${caps.container.toUpperCase()}...`,
        });
      }
    } finally {
      for (const sample of audioSamples) {
        try {
          sample.close();
        } catch {
          // ignore already closed
        }
      }
    }
    audioSource.close();
    throwIfAborted(signal);

    await output.finalize();
    exportFinalized = true;
    throwIfAborted(signal);

    const buffer = target.buffer;
    if (!buffer || buffer.byteLength === 0) {
      throw new Error('Export produced an empty media container.');
    }

    onProgress?.({
      phase: 'packaging',
      pct: 100,
      label: `${caps.container.toUpperCase()} ready!`,
    });

    const blob = new Blob([buffer], { type: caps.mimeType });
    const slug = buildExportSlug(videoFile.name);
    const fileName = `${slug}-roughcut-${resolution}.${caps.fileExtension}`;

    return {
      blob,
      fileName,
      mimeType: caps.mimeType,
      container: caps.container,
      stats: {
        sizeBytes: blob.size,
        durationSec: Number(mastered.durationSec.toFixed(2)),
        inputLufs: mastered.inputLufs,
        outputLufs: mastered.outputLufs,
        peakDbTp: mastered.peakDbTp,
        width: caps.width,
        height: caps.height,
        fps,
        videoCodec: caps.videoCodecString,
        audioCodec: caps.audioCodecString,
      },
    };
  } catch (err) {
    if (signal?.aborted) {
      throw createAbortError();
    }
    throw err;
  } finally {
    signal?.removeEventListener('abort', abortHandler);
    if (output && !exportFinalized && output.state === 'started') {
      try {
        await output.cancel();
      } catch {
        // ignore cancel cleanup errors
      }
    }
    try {
      input.dispose();
    } catch {
      // ignore dispose errors
    }
  }
}
