import type { AudioBufferLike } from './offlineAudioMaster';

export type RoughCutSegmentKind = 'speech' | 'silence' | 'retake' | 'filler';

export interface RoughCutSegment {
  id: string;
  clipId?: string;
  startSec: number;
  endSec: number;
  kind: RoughCutSegmentKind;
  enabled: boolean;
  matchedBeatIndex?: number;
  transcriptSnippet?: string;
  reason?: string;
  manualOverride?: boolean;
}

export function hasMultiClipSegments(segments: RoughCutSegment[]): boolean {
  if (!Array.isArray(segments) || segments.length <= 1) return false;
  const clipIds = new Set<string>();
  for (const s of segments) {
    if (s.clipId) clipIds.add(s.clipId);
    if (clipIds.size > 1) return true;
  }
  return false;
}

export interface SilenceDetectionOptions {
  /** Threshold in dBFS below which audio counts as silence (-50 to -20 dB, default -34 dB) */
  silenceThresholdDb: number;
  /** Minimum continuous silence duration to slice out (0.20s to 1.20s, default 0.45s) */
  minSilenceSec: number;
  /** Breath & consonant safety margin kept around kept speech (40ms to 200ms, default 100ms) */
  paddingMs: number;
  /** Peak resolution for responsive waveform bars (~160-240, default 200) */
  bucketCount: number;
}

export const DEFAULT_SILENCE_OPTIONS: SilenceDetectionOptions = {
  silenceThresholdDb: -34,
  minSilenceSec: 0.45,
  paddingMs: 100,
  bucketCount: 200,
};

export interface EditedTimelineStats {
  originalSec: number;
  editedSec: number;
  savedSec: number;
  savedPct: number;
  cutCount: number;
  keptRanges: Array<{ id: string; startSec: number; endSec: number }>;
}

export interface SilenceAnalysisResult {
  durationSec: number;
  sampleRate: number;
  waveformPeaks: number[];
  segments: RoughCutSegment[];
  silenceRanges: Array<{ startSec: number; endSec: number }>;
}

export interface LocalVideoAudioAnalysis extends SilenceAnalysisResult {
  audioBuffer: AudioBufferLike;
  usedStreamingDemux?: boolean;
}

export const MAX_LOCAL_VIDEO_BYTES = 1.5 * 1024 * 1024 * 1024; // 1.5 GB browser safety guard

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function normalizeSilenceOptions(
  input?: Partial<SilenceDetectionOptions>
): SilenceDetectionOptions {
  return {
    silenceThresholdDb: clamp(
      Number.isFinite(input?.silenceThresholdDb)
        ? Number(input!.silenceThresholdDb)
        : DEFAULT_SILENCE_OPTIONS.silenceThresholdDb,
      -50,
      -20
    ),
    minSilenceSec: clamp(
      Number.isFinite(input?.minSilenceSec)
        ? Number(input!.minSilenceSec)
        : DEFAULT_SILENCE_OPTIONS.minSilenceSec,
      0.2,
      1.2
    ),
    paddingMs: clamp(
      Number.isFinite(input?.paddingMs)
        ? Number(input!.paddingMs)
        : DEFAULT_SILENCE_OPTIONS.paddingMs,
      40,
      200
    ),
    bucketCount: Math.round(
      clamp(
        Number.isFinite(input?.bucketCount)
          ? Number(input!.bucketCount)
          : DEFAULT_SILENCE_OPTIONS.bucketCount,
        80,
        320
      )
    ),
  };
}

function roundSec(sec: number): number {
  return Math.round(sec * 1000) / 1000;
}

/**
 * Downmixes multi-channel AudioBuffer / AudioBufferLike PCM to a single mono Float32Array cleanly.
 */
export function mixAudioBufferToMono(audioBuffer: AudioBufferLike): Float32Array {
  const numChannels = Math.max(1, audioBuffer.numberOfChannels || 1);
  const length = audioBuffer.length;
  if (numChannels === 1) {
    return new Float32Array(audioBuffer.getChannelData(0));
  }
  const mono = new Float32Array(length);
  for (let ch = 0; ch < numChannels; ch += 1) {
    const channelData = audioBuffer.getChannelData(ch);
    for (let i = 0; i < length; i += 1) {
      mono[i] += channelData[i] / numChannels;
    }
  }
  return mono;
}

/**
 * Computes normalized 0..1 peak bars for waveform visualization.
 */
export function computeWaveformPeaks(samples: Float32Array, bucketCount: number): number[] {
  const safeBuckets = Math.max(16, Math.round(bucketCount));
  if (samples.length === 0) {
    return new Array<number>(safeBuckets).fill(0);
  }
  const peaks: number[] = new Array(safeBuckets).fill(0);
  const step = Math.max(1, samples.length / safeBuckets);
  let maxPeak = 0;

  for (let b = 0; b < safeBuckets; b += 1) {
    const startIdx = Math.floor(b * step);
    const endIdx = Math.min(samples.length, Math.max(startIdx + 1, Math.floor((b + 1) * step)));
    let peak = 0;
    for (let i = startIdx; i < endIdx; i += 1) {
      const absVal = Math.abs(samples[i]);
      if (absVal > peak) peak = absVal;
    }
    peaks[b] = peak;
    if (peak > maxPeak) maxPeak = peak;
  }

  const normalizer = maxPeak > 0.01 ? maxPeak : 1;
  return peaks.map((p) => Number(clamp(p / normalizer, 0, 1).toFixed(4)));
}

/**
 * Pure deterministic RMS silence detector & segment builder.
 * Preserves natural breath & consonant padding on both sides of speech segments.
 */
export function detectSilenceAndSegmentsFromSamples(
  samples: Float32Array,
  sampleRate: number,
  durationSecInput?: number,
  optionsInput?: Partial<SilenceDetectionOptions>
): SilenceAnalysisResult {
  const opts = normalizeSilenceOptions(optionsInput);
  const safeRate = Math.max(1000, Math.round(sampleRate || 16000));
  const totalDurationSec =
    typeof durationSecInput === 'number' && Number.isFinite(durationSecInput) && durationSecInput > 0
      ? roundSec(durationSecInput)
      : roundSec(samples.length / safeRate);

  const waveformPeaks = computeWaveformPeaks(samples, opts.bucketCount);

  if (samples.length === 0 || totalDurationSec <= 0.05) {
    return {
      durationSec: Math.max(0, totalDurationSec),
      sampleRate: safeRate,
      waveformPeaks,
      segments:
        totalDurationSec > 0
          ? [
              {
                id: 'seg-0',
                startSec: 0,
                endSec: totalDurationSec,
                kind: 'speech',
                enabled: true,
              },
            ]
          : [],
      silenceRanges: [],
    };
  }

  // Analyze in 20ms RMS windows for clean transient + pause detection
  const windowSec = 0.02;
  const windowSamples = Math.max(64, Math.floor(safeRate * windowSec));
  const totalWindows = Math.max(1, Math.ceil(samples.length / windowSamples));
  const thresholdLinear = Math.pow(10, opts.silenceThresholdDb / 20);
  const silentFlags = new Uint8Array(totalWindows);

  for (let w = 0; w < totalWindows; w += 1) {
    const start = w * windowSamples;
    const end = Math.min(samples.length, start + windowSamples);
    let sumSq = 0;
    const count = Math.max(1, end - start);
    for (let i = start; i < end; i += 1) {
      const s = samples[i];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / count);
    silentFlags[w] = rms < thresholdLinear ? 1 : 0;
  }

  // Group contiguous silent windows >= minSilenceSec, leaving paddingMs buffer on edges
  const padSec = opts.paddingMs / 1000;
  const rawSilenceRanges: Array<{ startSec: number; endSec: number }> = [];
  let silenceStartWin: number | null = null;

  const pushIfValidSilence = (startWin: number, endWinExclusive: number) => {
    const rawStart = (startWin * windowSamples) / safeRate;
    const rawEnd = Math.min(totalDurationSec, (endWinExclusive * windowSamples) / safeRate);
    const rawDur = rawEnd - rawStart;
    if (rawDur < opts.minSilenceSec) return;

    // Trim breath & consonant padding inside edges so speech is never clipped.
    // At very start (0s) or very end (totalDurationSec), don't leave tiny leading/trailing slivers (< 0.05s) on silence boundary.
    const trimStart = rawStart <= 0.02 ? 0 : rawStart + padSec;
    const trimEnd = rawEnd >= totalDurationSec - 0.02 ? totalDurationSec : rawEnd - padSec;

    if (trimEnd - trimStart >= Math.max(0.14, opts.minSilenceSec * 0.45)) {
      rawSilenceRanges.push({
        startSec: roundSec(clamp(trimStart, 0, totalDurationSec)),
        endSec: roundSec(clamp(trimEnd, 0, totalDurationSec)),
      });
    }
  };

  for (let w = 0; w < totalWindows; w += 1) {
    if (silentFlags[w] === 1 && silenceStartWin === null) {
      silenceStartWin = w;
    } else if (silentFlags[w] === 0 && silenceStartWin !== null) {
      pushIfValidSilence(silenceStartWin, w);
      silenceStartWin = null;
    }
  }
  if (silenceStartWin !== null) {
    pushIfValidSilence(silenceStartWin, totalWindows);
  }

  // Build ordered partition covering [0, totalDurationSec]
  const segments: RoughCutSegment[] = [];
  let cursor = 0;
  let seqIdx = 0;

  for (const sil of rawSilenceRanges) {
    if (sil.startSec - cursor > 0.03) {
      segments.push({
        id: `seg-${seqIdx++}`,
        startSec: roundSec(cursor),
        endSec: roundSec(sil.startSec),
        kind: 'speech',
        enabled: true,
      });
    }
    if (sil.endSec - sil.startSec > 0.03) {
      const alignedStart = segments.length > 0 ? segments[segments.length - 1].endSec : 0;
      if (sil.endSec - alignedStart > 0.03) {
        segments.push({
          id: `seg-${seqIdx++}`,
          startSec: roundSec(alignedStart),
          endSec: roundSec(sil.endSec),
          kind: 'silence',
          enabled: false,
          reason: 'Dead air / pause',
        });
        cursor = sil.endSec;
      }
    }
  }

  if (totalDurationSec - cursor > 0.03) {
    segments.push({
      id: `seg-${seqIdx++}`,
      startSec: roundSec(cursor),
      endSec: totalDurationSec,
      kind: 'speech',
      enabled: true,
    });
  } else if (segments.length > 0) {
    segments[segments.length - 1].endSec = totalDurationSec;
  }

  if (segments.length === 0) {
    segments.push({
      id: 'seg-0',
      startSec: 0,
      endSec: totalDurationSec,
      kind: 'speech',
      enabled: true,
    });
  }

  return {
    durationSec: totalDurationSec,
    sampleRate: safeRate,
    waveformPeaks,
    segments,
    silenceRanges: rawSilenceRanges,
  };
}

/**
 * Recalculates silence zones cleanly when user moves sliders while preserving
 * manual toggle overrides and AI-identified retake/filler annotations.
 */
export function mergeSilenceRecalcPreservingManualOverrides(
  previousSegments: RoughCutSegment[],
  newAnalysis: SilenceAnalysisResult
): RoughCutSegment[] {
  const aiAndManualNotes = previousSegments.filter(
    (s) => s.kind === 'retake' || s.kind === 'filler' || s.manualOverride || s.matchedBeatIndex || s.transcriptSnippet
  );

  if (aiAndManualNotes.length === 0) {
    return newAnalysis.segments;
  }

  // If AI alignment has already refined takes/retakes, preserve speech/retake/filler segments
  // while updating pure auto-silence segments cleanly around new silence ranges.
  const hasAiSegments = previousSegments.some(
    (s) => s.kind === 'retake' || s.kind === 'filler' || Boolean(s.transcriptSnippet)
  );

  if (!hasAiSegments) {
    return newAnalysis.segments.map((seg) => {
      const mid = (seg.startSec + seg.endSec) / 2;
      const priorOverride = previousSegments.find(
        (prev) => prev.manualOverride && mid >= prev.startSec && mid <= prev.endSec
      );
      if (priorOverride) {
        return {
          ...seg,
          enabled: priorOverride.enabled,
          manualOverride: true,
        };
      }
      return seg;
    });
  }

  // AI-aligned timeline exists: adjust un-overridden silence segments against new silence thresholds
  // and split long speech gaps that newly crossed silence threshold when they aren't AI-locked.
  const merged: RoughCutSegment[] = [];
  let idxCounter = 0;

  for (const seg of previousSegments) {
    if (seg.manualOverride || seg.kind === 'retake' || seg.kind === 'filler') {
      merged.push(seg);
      continue;
    }

    if (seg.kind === 'silence') {
      const mid = (seg.startSec + seg.endSec) / 2;
      const stillSilent = newAnalysis.silenceRanges.some(
        (sr) => mid >= sr.startSec - 0.04 && mid <= sr.endSec + 0.04
      );
      merged.push({
        ...seg,
        enabled: !stillSilent,
        reason: stillSilent ? 'Dead air / pause' : 'Restored by threshold adjustment',
      });
      continue;
    }

    // For speech segments, check if any newly detected silence falls strictly inside
    const subSilences = newAnalysis.silenceRanges.filter(
      (sr) => sr.startSec > seg.startSec + 0.06 && sr.endSec < seg.endSec - 0.06
    );
    if (subSilences.length === 0) {
      merged.push(seg);
      continue;
    }

    let cursor = seg.startSec;
    for (const sub of subSilences) {
      if (sub.startSec - cursor > 0.04) {
        merged.push({
          ...seg,
          id: `${seg.id}-sp-${idxCounter++}`,
          startSec: roundSec(cursor),
          endSec: roundSec(sub.startSec),
        });
      }
      merged.push({
        id: `${seg.id}-sil-${idxCounter++}`,
        startSec: roundSec(sub.startSec),
        endSec: roundSec(sub.endSec),
        kind: 'silence',
        enabled: false,
        reason: 'Dead air / pause',
      });
      cursor = sub.endSec;
    }
    if (seg.endSec - cursor > 0.04) {
      merged.push({
        ...seg,
        id: `${seg.id}-sp-${idxCounter++}`,
        startSec: roundSec(cursor),
        endSec: roundSec(seg.endSec),
      });
    }
  }

  return merged;
}

export interface MergeAiTakeInput {
  startSec: number;
  endSec: number;
  text: string;
  kind: 'keep' | 'retake' | 'filler';
  matchedBeatIndex?: number;
  reason?: string;
}

/**
 * Merges Vertex AI beat-aligned take classifications (keep / retake / filler) cleanly
 * with local dead-air silence ranges into an ordered timeline covering [0, durationSec].
 */
export function mergeAiAlignmentIntoSegments(
  durationSec: number,
  aiSegments: MergeAiTakeInput[],
  silenceRanges: Array<{ startSec: number; endSec: number }>
): RoughCutSegment[] {
  const safeDuration = Math.max(0.1, roundSec(durationSec));
  const sortedAi = [...(aiSegments || [])]
    .filter((s) => s.endSec > s.startSec)
    .sort((a, b) => a.startSec - b.startSec);

  if (sortedAi.length === 0) {
    return [
      {
        id: 'seg-0',
        startSec: 0,
        endSec: safeDuration,
        kind: 'speech',
        enabled: true,
      },
    ];
  }

  const out: RoughCutSegment[] = [];
  let cursor = 0;
  let seqIdx = 0;

  const pushGap = (gapStart: number, gapEnd: number) => {
    if (gapEnd - gapStart <= 0.04) return;
    const mid = (gapStart + gapEnd) / 2;
    const insideSilence = silenceRanges.some(
      (sr) => mid >= sr.startSec - 0.05 && mid <= sr.endSec + 0.05
    );
    const isSilentPause = insideSilence || gapEnd - gapStart >= 0.35;
    out.push({
      id: `ai-gap-${seqIdx++}`,
      startSec: roundSec(gapStart),
      endSec: roundSec(gapEnd),
      kind: isSilentPause ? 'silence' : 'speech',
      enabled: !isSilentPause,
      reason: isSilentPause ? 'Dead air / pause' : 'Unscripted room tone',
    });
  };

  for (const item of sortedAi) {
    const clippedStart = Math.max(cursor, clamp(item.startSec, 0, safeDuration));
    const clippedEnd = Math.max(clippedStart, clamp(item.endSec, 0, safeDuration));
    if (clippedEnd - clippedStart <= 0.03) continue;

    pushGap(cursor, clippedStart);

    const kind: RoughCutSegmentKind =
      item.kind === 'retake' ? 'retake' : item.kind === 'filler' ? 'filler' : 'speech';

    out.push({
      id: `ai-seg-${seqIdx++}`,
      startSec: roundSec(clippedStart),
      endSec: roundSec(clippedEnd),
      kind,
      enabled: kind === 'speech',
      ...(typeof item.matchedBeatIndex === 'number'
        ? { matchedBeatIndex: item.matchedBeatIndex }
        : {}),
      ...(item.text ? { transcriptSnippet: item.text } : {}),
      ...(item.reason ? { reason: item.reason } : {}),
    });

    cursor = clippedEnd;
  }

  pushGap(cursor, safeDuration);
  return out;
}

/**
 * Pure summary metrics for kept vs cut timeline.
 */
export function computeEditedTimelineStats(segments: RoughCutSegment[]): EditedTimelineStats {
  if (!Array.isArray(segments) || segments.length === 0) {
    return {
      originalSec: 0,
      editedSec: 0,
      savedSec: 0,
      savedPct: 0,
      cutCount: 0,
      keptRanges: [],
    };
  }

  const isMultiClip = hasMultiClipSegments(segments);
  const ordered = isMultiClip ? [...segments] : [...segments].sort((a, b) => a.startSec - b.startSec);
  let maxEnd = 0;
  let totalSpanSec = 0;
  let editedSec = 0;
  let cutCount = 0;
  const keptRanges: Array<{ id: string; startSec: number; endSec: number }> = [];

  for (const seg of ordered) {
    const start = Math.max(0, Number(seg.startSec) || 0);
    const end = Math.max(start, Number(seg.endSec) || 0);
    if (end > maxEnd) maxEnd = end;
    const dur = end - start;
    totalSpanSec += dur;
    if (seg.enabled && dur > 0.01) {
      editedSec += dur;
      keptRanges.push({ id: seg.id, startSec: roundSec(start), endSec: roundSec(end) });
    } else if (!seg.enabled && dur > 0.01) {
      cutCount += 1;
    }
  }

  const originalSec = roundSec(isMultiClip ? Math.max(totalSpanSec, editedSec) : maxEnd);
  const roundedEdited = roundSec(Math.min(originalSec, editedSec));
  const savedSec = roundSec(Math.max(0, originalSec - roundedEdited));
  const savedPct = originalSec > 0 ? Math.round((savedSec / originalSec) * 100) : 0;

  return {
    originalSec,
    editedSec: roundedEdited,
    savedSec,
    savedPct,
    cutCount,
    keptRanges,
  };
}

export interface SkipCutPlaybackDecision {
  action: 'continue' | 'jump' | 'end';
  targetTimeSec?: number;
  activeSegmentId?: string;
}

/**
 * Pure skip-cut playback helper evaluated inside requestAnimationFrame.
 * Cleanly skips across consecutive disabled segments and pauses/ends cleanly after the last kept range.
 */
export function findSkipCutPlaybackAction(
  segments: RoughCutSegment[],
  currentTimeSec: number,
  previewCutsEnabled: boolean
): SkipCutPlaybackDecision {
  if (!Array.isArray(segments) || segments.length === 0) {
    return { action: 'continue' };
  }

  const ordered = [...segments].sort((a, b) => a.startSec - b.startSec);
  const t = Math.max(0, Number.isFinite(currentTimeSec) ? currentTimeSec : 0);

  if (!previewCutsEnabled) {
    const active = ordered.find((s) => t >= s.startSec && t < s.endSec) ?? ordered[ordered.length - 1];
    return { action: 'continue', activeSegmentId: active?.id };
  }

  const kept = ordered.filter((s) => s.enabled && s.endSec - s.startSec > 0.015);
  if (kept.length === 0) {
    return { action: 'end', targetTimeSec: 0 };
  }

  const insideKept = kept.find((s) => t >= s.startSec - 0.015 && t < s.endSec - 0.02);
  if (insideKept) {
    return { action: 'continue', activeSegmentId: insideKept.id };
  }

  // Advance cleanly to the start of the next kept segment after currentTimeSec
  const nextKept = kept.find((s) => s.startSec >= t - 0.015);
  if (nextKept) {
    return {
      action: 'jump',
      targetTimeSec: roundSec(nextKept.startSec),
      activeSegmentId: nextKept.id,
    };
  }

  // Past the final kept segment -> stop cleanly without looping forever
  const lastKept = kept[kept.length - 1];
  return {
    action: 'end',
    targetTimeSec: roundSec(lastKept.endSec),
    activeSegmentId: lastKept.id,
  };
}

/**
 * Extracts local video audio strictly in browser memory (zero uploads) using
 * dynamically imported `mediabunny` streaming demux (`AudioSampleSink`) downsampled
 * on the fly to compact `16 kHz` mono PCM so 4K mobile footage uses `< 25 MB` peak RAM.
 * Falls back to `file.arrayBuffer() + decodeAudioData()` strictly for small clips (`<= 80 MB`)
 * or exotic containers when streaming demux reports an unsupported codec/container.
 */
export async function analyzeLocalVideoSilence(
  file: File,
  options?: Partial<SilenceDetectionOptions>
): Promise<LocalVideoAudioAnalysis> {
  if (!file) {
    throw new Error('Select a local video file first.');
  }
  if (file.size <= 0) {
    throw new Error('Selected video file is empty.');
  }
  if (file.size > MAX_LOCAL_VIDEO_BYTES) {
    throw new Error('Video exceeds 1.5 GB browser memory guard. Trim or use a smaller clip.');
  }

  let streamingError: unknown = null;
  try {
    const { extractStreaming16kMonoAudio } = await import('./streamingAudioDemux');
    const streamed = await extractStreaming16kMonoAudio(file);
    const analysis = detectSilenceAndSegmentsFromSamples(
      streamed.monoSamples,
      streamed.sampleRate,
      streamed.durationSec,
      options
    );
    return {
      ...analysis,
      audioBuffer: streamed.audioBuffer,
      usedStreamingDemux: true,
    };
  } catch (err) {
    streamingError = err;
    const msg = err instanceof Error ? err.message : String(err || '');
    if (/No audio track/i.test(msg)) {
      throw new Error('No audio track found in this video. Choose a talking-head clip with audio.');
    }
  }

  // Only allow full-file arrayBuffer fallback on smaller clips (<= 80 MB) so mobile Safari never OOMs on 4K video
  const { ARRAY_BUFFER_FALLBACK_MAX_BYTES } = await import('./streamingAudioDemux');
  if (file.size > ARRAY_BUFFER_FALLBACK_MAX_BYTES) {
    const detail = streamingError instanceof Error ? streamingError.message : '';
    throw new Error(
      detail ||
        'Could not stream-decode audio from this large 4K container in this browser. Try .MP4 or .MOV (AAC/H.264).'
    );
  }

  const AudioCtxCtor =
    typeof window !== 'undefined'
      ? window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;

  if (!AudioCtxCtor) {
    const detail = streamingError instanceof Error ? streamingError.message : '';
    throw new Error(detail || 'WebAudio API is not supported in this browser.');
  }

  const audioCtx = new AudioCtxCtor();
  try {
    const arrayBuffer = await file.arrayBuffer();
    const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
    const monoSamples = mixAudioBufferToMono(audioBuffer);
    const analysis = detectSilenceAndSegmentsFromSamples(
      monoSamples,
      audioBuffer.sampleRate,
      audioBuffer.duration,
      options
    );
    return {
      ...analysis,
      audioBuffer,
      usedStreamingDemux: false,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err || '');
    if (/decodeAudioData|Unable to decode|EncodingError/i.test(msg)) {
      throw new Error(
        'Could not decode audio track from this video. Make sure the file contains a supported audio stream (.mp4, .mov, or .webm).'
      );
    }
    throw err instanceof Error ? err : new Error(msg || 'Failed to decode local video audio.');
  } finally {
    try {
      await audioCtx.close();
    } catch {
      // Ignore already-closed AudioContext
    }
  }
}
