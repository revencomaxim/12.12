import type { VisualKitSummary } from '../../components/visual-studio/types';
import { hasMultiClipSegments, type RoughCutSegment } from './audioSilenceAnalyzer';
import {
  remapCaptionCuesToEditedTimeline,
  resolveCreatorDnaCaptionTheme,
  type CaptionAnimationStyle,
  type CaptionCue,
  type CaptionPlacement,
  type CaptionStylePreset,
} from './captionEngine';
import type { RoughCutSfxCue } from './sfxLayerEngine';
import type { SupportedFcpxmlFps } from './fcpxmlExporter';
import {
  findActiveBrollOverlayAtTime,
  type BrollOverlayItem,
} from './multiClipPool';
import {
  masterRoughCutAudio,
  toNativeAudioBuffer,
  type AudioBufferLike,
  type MasterRoughCutMusicMixOptions,
} from './offlineAudioMaster';
import { computeSegmentPunchInMap, type AutoPunchInConfig } from './punchInPlanner';
import {
  renderCompositedExportFrame,
  type CompositorCaptionsConfig,
} from './roughCutFrameCompositor';
import {
  ARRAY_BUFFER_FALLBACK_MAX_BYTES,
  extractFullRateAudioViaStreaming,
} from './streamingAudioDemux';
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

export interface ExportRoughCutCaptionsOptions {
  enabled: boolean;
  stylePreset: CaptionStylePreset;
  animationStyle?: CaptionAnimationStyle;
  placement: CaptionPlacement;
  cues: CaptionCue[];
  visualKit?: VisualKitSummary | null;
}

export interface ExportRoughCutVideoOptions {
  videoFile: File;
  decodedAudioBuffer?: AudioBufferLike | null;
  clipFilesById?: Record<string, File>;
  clipAudioBuffersById?: Record<string, AudioBufferLike | null>;
  primaryClipId?: string;
  brollOverlays?: BrollOverlayItem[];
  musicMix?: MasterRoughCutMusicMixOptions | null;
  sfxCues?: RoughCutSfxCue[];
  keptSegments: RoughCutSegment[];
  fps: SupportedFcpxmlFps;
  resolution: ExportResolutionPreset;
  voicePreset: VoicePolishPreset;
  normalizeTo14Lufs: boolean;
  autoPunchIn?: AutoPunchInConfig;
  captions?: ExportRoughCutCaptionsOptions;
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
  clipId?: string;
  segmentId?: string;
  srcTimestampSec: number;
  outTimestampSec: number;
  durationSec: number;
  zoomScale?: number;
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
 * to its exact source timestamp and `clipId` inside `keptSegments`.
 */
export function buildTimelineFrameSchedule(
  keptSegments: RoughCutSegment[],
  fps: SupportedFcpxmlFps,
  maxSourceSec?: number,
  maxSourceByClipId?: Record<string, number>,
  fallbackClipId?: string
): { frames: TimelineFrameEntry[]; totalEditedSec: number } {
  const isMultiClip = hasMultiClipSegments(keptSegments);
  const ordered = (isMultiClip
    ? [...(keptSegments || [])]
    : [...(keptSegments || [])].sort((a, b) => a.startSec - b.startSec)
  ).filter((s) => s.enabled && Number.isFinite(s.startSec) && Number.isFinite(s.endSec) && s.endSec > s.startSec);

  if (ordered.length === 0) {
    return { frames: [], totalEditedSec: 0 };
  }

  const intervals: Array<{
    segmentId: string;
    clipId: string;
    startSec: number;
    endSec: number;
    outStart: number;
    outEnd: number;
  }> = [];
  let cursor = 0;
  for (const seg of ordered) {
    const dur = seg.endSec - seg.startSec;
    intervals.push({
      segmentId: seg.id,
      clipId: seg.clipId || fallbackClipId || '__primary__',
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

  const frames: TimelineFrameEntry[] = [];
  let intervalIdx = 0;
  const lastSrcTsByClip: Record<string, number> = {};

  for (let i = 0; i < totalFrames; i += 1) {
    const outTimestampSec = i / fps;
    while (
      intervalIdx < intervals.length - 1 &&
      outTimestampSec >= intervals[intervalIdx].outEnd - 1e-6
    ) {
      intervalIdx += 1;
    }
    const active = intervals[intervalIdx];
    const clipMax =
      maxSourceByClipId?.[active.clipId] ??
      maxSourceSec;
    const safeMaxSrc =
      typeof clipMax === 'number' && Number.isFinite(clipMax) && clipMax > 0.01
        ? clipMax - 0.002
        : Number.POSITIVE_INFINITY;

    const offsetInSeg = Math.max(0, outTimestampSec - active.outStart);
    const rawSrcTs = Math.min(active.endSec - 0.001, active.startSec + offsetInSeg);
    const prevForClip = lastSrcTsByClip[active.clipId] ?? 0;
    const clampedSrc = Math.min(
      safeMaxSrc,
      isMultiClip ? Math.max(active.startSec, rawSrcTs) : Math.max(prevForClip, rawSrcTs)
    );
    lastSrcTsByClip[active.clipId] = clampedSrc;

    frames.push({
      frameIndex: i,
      clipId: active.clipId,
      segmentId: active.segmentId,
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
  keptSegments: RoughCutSegment[],
  existing?: AudioBufferLike | null
): Promise<AudioBufferLike> {
  if (existing && existing.sampleRate >= 44_100) {
    return existing;
  }

  try {
    return await extractFullRateAudioViaStreaming(videoFile, keptSegments);
  } catch {
    if (existing) {
      return existing;
    }
  }

  if (videoFile.size > ARRAY_BUFFER_FALLBACK_MAX_BYTES) {
    throw new Error('Could not stream full-rate audio track from this 4K file.');
  }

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
 * WebCodecs + dynamically imported `mediabunny`. Supports multi-clip timelines,
 * muted B-roll cutaway overlays, auto-ducked music beds, punch-ins, and Creator DNA captions.
 */
export async function exportRoughCutVideo(
  opts: ExportRoughCutVideoOptions
): Promise<ExportRoughCutVideoResult> {
  const {
    videoFile,
    decodedAudioBuffer,
    clipFilesById,
    clipAudioBuffersById,
    primaryClipId = '__primary__',
    brollOverlays,
    musicMix,
    keptSegments,
    fps,
    resolution,
    voicePreset,
    normalizeTo14Lufs,
    signal,
    onProgress,
  } = opts;

  throwIfAborted(signal);

  const enabledSegs = (keptSegments || []).filter((s) => s.enabled && s.endSec > s.startSec);
  if (enabledSegs.length === 0) {
    throw new Error('Enable at least one timeline segment before exporting video.');
  }

  // Phase 1 (0-20%): Offline Studio Audio Mastering (-14 LUFS, -1.5 dBTP, 12ms micro-crossfades + Auto-Ducked Music)
  onProgress?.({
    phase: 'audio',
    pct: 4,
    label: normalizeTo14Lufs
      ? musicMix?.enabled
        ? '1/3 Mixing music & mastering to -14 LUFS...'
        : '1/3 Mastering voice to -14 LUFS...'
      : '1/3 Stitching voice & polishing cuts...',
  });

  const srcAudioBuffer = await decodeFileAudioIfNeeded(
    videoFile,
    keptSegments,
    decodedAudioBuffer
  );
  throwIfAborted(signal);

  const sourceBuffersByClipId: Record<string, AudioBufferLike> = {
    [primaryClipId]: srcAudioBuffer,
  };
  const referencedSpeechClipIds = Array.from(
    new Set(
      enabledSegs
        .map((s) => s.clipId || primaryClipId)
        .filter((id) => Boolean(id))
    )
  );
  for (const cid of referencedSpeechClipIds) {
    if (sourceBuffersByClipId[cid]) continue;
    const cFile = clipFilesById?.[cid];
    const cExisting = clipAudioBuffersById?.[cid];
    if (cFile) {
      const clipSegs = enabledSegs.filter((s) => s.clipId === cid);
      sourceBuffersByClipId[cid] = await decodeFileAudioIfNeeded(cFile, clipSegs, cExisting);
    } else if (cExisting) {
      sourceBuffersByClipId[cid] = cExisting;
    }
  }
  throwIfAborted(signal);

  const mastered = await masterRoughCutAudio({
    sourceBuffer: srcAudioBuffer,
    sourceBuffersByClipId,
    segments: keptSegments,
    voicePreset,
    normalizeTo14Lufs,
    musicMix,
    sfxCues: opts.sfxCues,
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

  const filesByClipId: Record<string, File> = {
    [primaryClipId]: videoFile,
    ...(clipFilesById || {}),
  };

  const enabledBroll = (brollOverlays || []).filter(
    (b) => b.enabled && b.timelineEndSec > b.timelineStartSec && b.sourceEndSec > b.sourceStartSec
  );

  const neededVideoClipIds = Array.from(
    new Set([
      primaryClipId,
      ...referencedSpeechClipIds,
      ...enabledBroll.map((b) => b.clipId),
    ])
  ).filter((cid) => Boolean(filesByClipId[cid]));

  const clipInputs = new Map<
    string,
    {
      input: InstanceType<typeof mb.Input>;
      width: number;
      height: number;
      duration: number;
      videoTrack: NonNullable<Awaited<ReturnType<InstanceType<typeof mb.Input>['getPrimaryVideoTrack']>>>;
    }
  >();

  let output: InstanceType<typeof mb.Output> | null = null;
  let exportFinalized = false;

  const disposeAllInputs = () => {
    for (const entry of clipInputs.values()) {
      try {
        entry.input.dispose();
      } catch {
        // ignore dispose errors
      }
    }
    clipInputs.clear();
  };

  const abortHandler = () => {
    disposeAllInputs();
    if (output && !exportFinalized && output.state === 'started') {
      void output.cancel().catch(() => {});
    }
  };
  signal?.addEventListener('abort', abortHandler, { once: true });

  try {
    for (const cid of neededVideoClipIds) {
      throwIfAborted(signal);
      const file = filesByClipId[cid];
      const input = new mb.Input({
        formats: mb.ALL_FORMATS,
        source: new mb.BlobSource(file),
      });
      const videoTrack = await input.getPrimaryVideoTrack();
      if (!videoTrack) {
        input.dispose();
        if (cid === primaryClipId) {
          throw new Error('No video track found in the selected local file.');
        }
        continue;
      }
      const [width, height, duration] = await Promise.all([
        videoTrack.getDisplayWidth(),
        videoTrack.getDisplayHeight(),
        videoTrack.computeDuration(),
      ]);
      clipInputs.set(cid, { input, width, height, duration, videoTrack });
    }

    const primaryMeta = clipInputs.get(primaryClipId) ?? clipInputs.values().next().value;
    if (!primaryMeta) {
      throw new Error('No video track found in the selected local files.');
    }

    const caps = await detectExportCapabilities({
      width: primaryMeta.width,
      height: primaryMeta.height,
      fps,
      resolution,
    });
    if (!caps.canExportVideo) {
      throw new Error(caps.reason || 'Browser does not support WebCodecs video export.');
    }

    const maxSourceByClipId: Record<string, number> = {};
    for (const [cid, meta] of clipInputs.entries()) {
      maxSourceByClipId[cid] = meta.duration;
    }

    const { frames } = buildTimelineFrameSchedule(
      keptSegments,
      fps,
      primaryMeta.duration,
      maxSourceByClipId,
      primaryClipId
    );
    if (frames.length === 0) {
      throw new Error('No frames available in kept timeline segments.');
    }

    const isMultiClip = hasMultiClipSegments(keptSegments);
    const orderedAllSegments = isMultiClip
      ? [...(keptSegments || [])]
      : [...(keptSegments || [])].sort((a, b) => a.startSec - b.startSec);

    const punchInEnabled = Boolean(opts.autoPunchIn?.enabled);
    const punchMap = punchInEnabled
      ? computeSegmentPunchInMap(orderedAllSegments, opts.autoPunchIn!)
      : {};

    const compositorCaptions: CompositorCaptionsConfig | null =
      opts.captions && opts.captions.enabled && opts.captions.cues.length > 0
        ? {
            enabled: true,
            stylePreset: opts.captions.stylePreset,
            animationStyle: opts.captions.animationStyle ?? 'pop',
            placement: opts.captions.placement,
            theme: resolveCreatorDnaCaptionTheme(opts.captions.visualKit),
            editedCues: remapCaptionCuesToEditedTimeline(opts.captions.cues, keptSegments),
          }
        : null;

    const needsCanvasCompositing = Boolean(
      punchInEnabled ||
        enabledBroll.length > 0 ||
        clipInputs.size > 1 ||
        (compositorCaptions && compositorCaptions.editedCues.length > 0)
    );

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

    // Create CanvasSink per active clip cleanly
    const canvasSinks = new Map<string, InstanceType<typeof mb.CanvasSink>>();
    for (const [cid, meta] of clipInputs.entries()) {
      canvasSinks.set(
        cid,
        new mb.CanvasSink(meta.videoTrack, {
          width: caps.width,
          height: caps.height,
          fit: 'contain',
          poolSize: 3,
        })
      );
    }

    const createRenderCanvas = (): HTMLCanvasElement | OffscreenCanvas | null => {
      if (typeof OffscreenCanvas !== 'undefined') {
        return new OffscreenCanvas(caps.width, caps.height);
      }
      if (typeof document !== 'undefined') {
        const el = document.createElement('canvas');
        el.width = caps.width;
        el.height = caps.height;
        return el;
      }
      return null;
    };

    const fallbackCanvas = createRenderCanvas();
    const compositorCanvas = needsCanvasCompositing ? createRenderCanvas() : null;
    const compositorCtx = compositorCanvas
      ? (compositorCanvas.getContext('2d') as
          | CanvasRenderingContext2D
          | OffscreenCanvasRenderingContext2D
          | null)
      : null;

    // Resolve per-frame effective (clipId, srcTs, zoomScale) factoring in B-roll cutaways
    interface ResolvedRenderTask {
      frameMeta: TimelineFrameEntry;
      effectiveClipId: string;
      effectiveSrcTs: number;
      zoomScale: number;
    }

    const renderTasks: ResolvedRenderTask[] = frames.map((frameMeta) => {
      const brollMatch = findActiveBrollOverlayAtTime(enabledBroll, frameMeta.outTimestampSec);
      if (brollMatch && canvasSinks.has(brollMatch.overlay.clipId)) {
        const bMeta = clipInputs.get(brollMatch.overlay.clipId);
        const safeBrollTs = Math.min(
          Math.max(0, (bMeta?.duration ?? brollMatch.brollSourceTimeSec + 1) - 0.005),
          brollMatch.brollSourceTimeSec
        );
        return {
          frameMeta,
          effectiveClipId: brollMatch.overlay.clipId,
          effectiveSrcTs: safeBrollTs,
          zoomScale: 1.0,
        };
      }

      const clipId =
        frameMeta.clipId && canvasSinks.has(frameMeta.clipId) ? frameMeta.clipId : primaryClipId;
      const zoomScale =
        punchInEnabled && frameMeta.segmentId ? punchMap[frameMeta.segmentId] ?? 1.0 : 1.0;

      return {
        frameMeta,
        effectiveClipId: clipId,
        effectiveSrcTs: frameMeta.srcTimestampSec,
        zoomScale,
      };
    });

    // Batch consecutive monotonically non-decreasing frames from the same clip into keyframe-efficient runs
    const runs: Array<{ clipId: string; tasks: ResolvedRenderTask[] }> = [];
    for (const task of renderTasks) {
      const prevRun = runs[runs.length - 1];
      const prevTask = prevRun?.tasks[prevRun.tasks.length - 1];
      if (
        prevRun &&
        prevRun.clipId === task.effectiveClipId &&
        (!prevTask || task.effectiveSrcTs >= prevTask.effectiveSrcTs - 0.001)
      ) {
        // Ensure strict non-decreasing timestamps for mediabunny canvasesAtTimestamps
        if (prevTask && task.effectiveSrcTs < prevTask.effectiveSrcTs) {
          task.effectiveSrcTs = prevTask.effectiveSrcTs;
        }
        prevRun.tasks.push(task);
      } else {
        runs.push({ clipId: task.effectiveClipId, tasks: [task] });
      }
    }

    let lastValidCanvas: HTMLCanvasElement | OffscreenCanvas | null = fallbackCanvas;
    let processedCount = 0;

    for (const run of runs) {
      throwIfAborted(signal);
      const sink = canvasSinks.get(run.clipId) ?? canvasSinks.values().next().value;
      if (!sink) continue;
      const tsList = run.tasks.map((t) => t.effectiveSrcTs);
      let runIdx = 0;

      for await (const wrapped of sink.canvasesAtTimestamps(tsList)) {
        throwIfAborted(signal);
        const task = run.tasks[runIdx];
        runIdx += 1;
        if (!task) break;

        const rawCanvas = wrapped?.canvas ?? lastValidCanvas;
        if (wrapped?.canvas) {
          lastValidCanvas = wrapped.canvas;
        }

        let drawSource: HTMLCanvasElement | OffscreenCanvas | null = rawCanvas;
        if (rawCanvas && compositorCanvas && compositorCtx) {
          renderCompositedExportFrame({
            ctx: compositorCtx,
            sourceCanvas: rawCanvas,
            dstW: caps.width,
            dstH: caps.height,
            zoomScale: task.zoomScale,
            outTimestampSec: task.frameMeta.outTimestampSec,
            captions: compositorCaptions,
          });
          drawSource = compositorCanvas;
        }

        if (drawSource) {
          if (typeof VideoFrame !== 'undefined') {
            const vf = new VideoFrame(drawSource, {
              timestamp: Math.round(task.frameMeta.outTimestampSec * 1_000_000),
              duration: Math.round(task.frameMeta.durationSec * 1_000_000),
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
              timestamp: task.frameMeta.outTimestampSec,
              duration: task.frameMeta.durationSec,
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
    disposeAllInputs();
  }
}

