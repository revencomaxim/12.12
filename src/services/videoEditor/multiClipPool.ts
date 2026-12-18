import {
  analyzeLocalVideoSilence,
  hasMultiClipSegments,
  type RoughCutSegment,
  type SilenceDetectionOptions,
} from './audioSilenceAnalyzer';
import {
  MAX_COMPACT_WAV_BYTES,
  extractCompactMonoWavForAi,
} from './monoAudioExtractor';
import type { AudioBufferLike } from './offlineAudioMaster';

export type ClipRole = 'auto' | 'talking_head' | 'broll';

export interface RoughCutClip {
  clipId: string;
  file: File;
  objectUrl: string;
  fileName: string;
  sizeBytes: number;
  durationSec: number;
  width: number;
  height: number;
  role: ClipRole;
  hasSpeech: boolean;
  waveformPeaks: number[];
  speechRatio: number;
  audioBuffer?: AudioBufferLike | null;
  speechSegments?: Array<{ startSec: number; endSec: number }>;
  rawSegments?: RoughCutSegment[];
  silenceRanges?: Array<{ startSec: number; endSec: number }>;
}

export interface RoughCutClipFingerprint {
  clipId: string;
  fileName: string;
  sizeBytes: number;
  durationSec: number;
  role: ClipRole;
}

export interface BrollOverlayItem {
  id: string;
  clipId: string;
  sourceStartSec: number;
  sourceEndSec: number;
  timelineStartSec: number;
  timelineEndSec: number;
  targetBeatIndex?: number;
  reason: string;
  enabled: boolean;
}

export interface SequenceSegmentSlot {
  segment: RoughCutSegment;
  clipId: string;
  srcStartSec: number;
  srcEndSec: number;
  timelineStartSec: number;
  timelineEndSec: number;
}

export interface SequenceTimelineLayout {
  totalEditedSec: number;
  slots: SequenceSegmentSlot[];
}

export const BROLL_SPEECH_RATIO_THRESHOLD = 0.12;
export const MAX_LOCAL_POOL_CLIPS = 16;

function roundSec(val: number): number {
  return Math.round(val * 1000) / 1000;
}

export function createClipId(index = 0): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `clip-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `clip-${Date.now().toString(36)}-${index}`;
}

export function computeSpeechRatio(
  segments: RoughCutSegment[],
  durationSec: number
): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0.05 || !Array.isArray(segments)) {
    return 0;
  }
  const speechSec = segments
    .filter((s) => s.kind === 'speech' && s.enabled && s.endSec > s.startSec)
    .reduce((acc, s) => acc + (s.endSec - s.startSec), 0);
  const ratio = speechSec / Math.max(0.05, durationSec);
  return Math.max(0, Math.min(1, Number(ratio.toFixed(4))));
}

export function classifyClipRoleFromSpeechRatio(
  speechRatio: number,
  hasAudioTrack: boolean
): ClipRole {
  if (!hasAudioTrack || !Number.isFinite(speechRatio) || speechRatio < BROLL_SPEECH_RATIO_THRESHOLD) {
    return 'broll';
  }
  return 'talking_head';
}

export function toClipFingerprint(clip: RoughCutClip): RoughCutClipFingerprint {
  return {
    clipId: clip.clipId,
    fileName: clip.fileName,
    sizeBytes: clip.sizeBytes,
    durationSec: roundSec(clip.durationSec),
    role: clip.role,
  };
}

export function revokeClipObjectUrl(clip?: { objectUrl?: string | null } | null): void {
  if (clip?.objectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    try {
      URL.revokeObjectURL(clip.objectUrl);
    } catch {
      // ignore revoke errors
    }
  }
}

export async function probeVideoMetadataFromObjectUrl(
  objectUrl: string
): Promise<{ width: number; height: number; durationSec: number }> {
  if (typeof document === 'undefined' || !objectUrl) {
    return { width: 1080, height: 1920, durationSec: 0 };
  }
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    let settled = false;
    const finish = (res: { width: number; height: number; durationSec: number }) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeAttribute('src');
      video.load();
      resolve(res);
    };
    const timer = window.setTimeout(() => {
      finish({ width: 1080, height: 1920, durationSec: 0 });
    }, 3500);
    video.onloadedmetadata = () => {
      finish({
        width: video.videoWidth > 0 ? video.videoWidth : 1080,
        height: video.videoHeight > 0 ? video.videoHeight : 1920,
        durationSec:
          Number.isFinite(video.duration) && video.duration > 0 ? roundSec(video.duration) : 0,
      });
    };
    video.onerror = () => {
      finish({ width: 1080, height: 1920, durationSec: 0 });
    };
    video.src = objectUrl;
  });
}

export function isSupportedVideoFile(file: File): boolean {
  const isSupportedExt = /\.(mp4|mov|webm|m4v|quicktime)$/i.test(file.name);
  const isSupportedMime = !file.type || file.type.startsWith('video/');
  return isSupportedExt || isSupportedMime;
}

/**
 * Processes newly dropped local clips SEQUENTIALLY (one at a time) through
 * `streamingAudioDemux.ts` (`analyzeLocalVideoSilence`) so iPhone Safari never spikes RAM
 * with parallel `arrayBuffer()` bursts. Silent/no-audio clips are cleanly classified as B-Roll.
 */
export async function processClipsSequentially(
  files: File[],
  options?: {
    silenceOptions?: Partial<SilenceDetectionOptions>;
    existingCount?: number;
    onProgress?: (index: number, total: number, fileName: string) => void;
    analyzeFileFn?: typeof analyzeLocalVideoSilence;
    probeMetadataFn?: typeof probeVideoMetadataFromObjectUrl;
    createObjectUrlFn?: (file: File) => string;
  }
): Promise<{ clips: RoughCutClip[]; errors: string[] }> {
  const maxAllowed = Math.max(0, MAX_LOCAL_POOL_CLIPS - (options?.existingCount ?? 0));
  const selectedFiles = (files || []).slice(0, maxAllowed);
  const clips: RoughCutClip[] = [];
  const errors: string[] = [];

  const analyzeFn = options?.analyzeFileFn ?? analyzeLocalVideoSilence;
  const probeFn = options?.probeMetadataFn ?? probeVideoMetadataFromObjectUrl;
  const createUrlFn =
    options?.createObjectUrlFn ??
    ((f: File) => (typeof URL !== 'undefined' ? URL.createObjectURL(f) : ''));

  for (let i = 0; i < selectedFiles.length; i += 1) {
    const file = selectedFiles[i];
    if (!isSupportedVideoFile(file)) {
      errors.push(`${file.name}: unsupported format (use .mp4, .mov, or .webm).`);
      continue;
    }

    options?.onProgress?.(i + 1, selectedFiles.length, file.name);
    const clipId = createClipId(i + (options?.existingCount ?? 0));
    const objectUrl = createUrlFn(file);

    try {
      const [analysis, meta] = await Promise.all([
        analyzeFn(file, options?.silenceOptions),
        probeFn(objectUrl),
      ]);

      const durationSec = Math.max(analysis.durationSec || 0, meta.durationSec || 0);
      const speechRatio = computeSpeechRatio(analysis.segments, durationSec);
      const speechSegments = analysis.segments
        .filter((s) => s.kind === 'speech' && s.enabled && s.endSec > s.startSec)
        .map((s) => ({ startSec: s.startSec, endSec: s.endSec }));
      const hasSpeech = speechRatio >= BROLL_SPEECH_RATIO_THRESHOLD && speechSegments.length > 0;
      const role = classifyClipRoleFromSpeechRatio(speechRatio, true);

      const taggedSegments: RoughCutSegment[] = analysis.segments.map((s, segIdx) => ({
        ...s,
        id: `${clipId}-${s.id || `seg-${segIdx}`}`,
        clipId,
      }));

      clips.push({
        clipId,
        file,
        objectUrl,
        fileName: file.name,
        sizeBytes: file.size,
        durationSec: roundSec(durationSec),
        width: meta.width || 1080,
        height: meta.height || 1920,
        role,
        hasSpeech,
        waveformPeaks: analysis.waveformPeaks,
        speechRatio,
        audioBuffer: analysis.audioBuffer,
        speechSegments,
        rawSegments: taggedSegments,
        silenceRanges: analysis.silenceRanges,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || '');
      if (/No audio track|zero decodable samples/i.test(msg)) {
        const meta = await probeFn(objectUrl);
        if (meta.durationSec > 0.05) {
          clips.push({
            clipId,
            file,
            objectUrl,
            fileName: file.name,
            sizeBytes: file.size,
            durationSec: roundSec(meta.durationSec),
            width: meta.width || 1080,
            height: meta.height || 1920,
            role: 'broll',
            hasSpeech: false,
            waveformPeaks: new Array<number>(options?.silenceOptions?.bucketCount ?? 200).fill(0),
            speechRatio: 0,
            audioBuffer: null,
            speechSegments: [],
            rawSegments: [],
            silenceRanges: [],
          });
          continue;
        }
      }
      revokeClipObjectUrl({ objectUrl });
      errors.push(`${file.name}: ${msg || 'Unable to read video clip.'}`);
    }
  }

  return { clips, errors };
}

/**
 * Computes edited-timeline cumulative layout `[timelineStartSec, timelineEndSec]` across
 * all enabled segments (preserving multi-clip order when multi-clip segments exist).
 */
export function buildSequenceTimelineLayout(
  segments: RoughCutSegment[],
  fallbackClipId = 'clip-primary'
): SequenceTimelineLayout {
  const isMulti = hasMultiClipSegments(segments);
  const ordered = (isMulti
    ? [...(segments || [])]
    : [...(segments || [])].sort((a, b) => a.startSec - b.startSec)
  ).filter((s) => s.enabled && Number.isFinite(s.startSec) && Number.isFinite(s.endSec) && s.endSec > s.startSec);

  const slots: SequenceSegmentSlot[] = [];
  let cursor = 0;

  for (const seg of ordered) {
    const dur = seg.endSec - seg.startSec;
    if (dur <= 0.01) continue;
    slots.push({
      segment: seg,
      clipId: seg.clipId || fallbackClipId,
      srcStartSec: roundSec(seg.startSec),
      srcEndSec: roundSec(seg.endSec),
      timelineStartSec: roundSec(cursor),
      timelineEndSec: roundSec(cursor + dur),
    });
    cursor += dur;
  }

  return {
    totalEditedSec: roundSec(cursor),
    slots,
  };
}

export function mapEditedTimeToClipTarget(
  layout: SequenceTimelineLayout,
  editedTimeSec: number
): {
  clipId: string;
  srcTimeSec: number;
  segmentId: string;
  slotIndex: number;
} | null {
  if (!layout.slots.length) return null;
  const clamped = Math.max(0, Math.min(layout.totalEditedSec, editedTimeSec));
  let slotIdx = layout.slots.findIndex(
    (slot) => clamped >= slot.timelineStartSec - 0.005 && clamped < slot.timelineEndSec - 0.005
  );
  if (slotIdx < 0) {
    slotIdx = layout.slots.length - 1;
  }
  const slot = layout.slots[slotIdx];
  const offset = Math.max(0, Math.min(slot.srcEndSec - slot.srcStartSec, clamped - slot.timelineStartSec));
  return {
    clipId: slot.clipId,
    srcTimeSec: roundSec(slot.srcStartSec + offset),
    segmentId: slot.segment.id,
    slotIndex: slotIdx,
  };
}

export function mapSourceTimeToEditedTime(
  layout: SequenceTimelineLayout,
  clipId: string,
  srcTimeSec: number
): number {
  if (!layout.slots.length) return 0;
  const match = layout.slots.find(
    (s) =>
      s.clipId === clipId &&
      srcTimeSec >= s.srcStartSec - 0.02 &&
      srcTimeSec <= s.srcEndSec + 0.02
  );
  if (match) {
    return roundSec(
      match.timelineStartSec + Math.max(0, Math.min(match.srcEndSec - match.srcStartSec, srcTimeSec - match.srcStartSec))
    );
  }
  const nextInClip = layout.slots.find((s) => s.clipId === clipId && s.srcStartSec >= srcTimeSec);
  if (nextInClip) {
    return nextInClip.timelineStartSec;
  }
  return 0;
}

export function findActiveBrollOverlayAtTime(
  overlays: BrollOverlayItem[],
  editedTimeSec: number
): { overlay: BrollOverlayItem; brollSourceTimeSec: number } | null {
  if (!Array.isArray(overlays) || overlays.length === 0) return null;
  const active = overlays.find(
    (o) =>
      o.enabled &&
      editedTimeSec >= o.timelineStartSec - 0.015 &&
      editedTimeSec < o.timelineEndSec - 0.015
  );
  if (!active) return null;
  const offset = Math.max(0, editedTimeSec - active.timelineStartSec);
  const maxBrollSpan = Math.max(0.1, active.sourceEndSec - active.sourceStartSec);
  return {
    overlay: active,
    brollSourceTimeSec: roundSec(active.sourceStartSec + Math.min(maxBrollSpan - 0.01, offset)),
  };
}

/**
 * Deterministic client fallback assembly when Vertex AI is unavailable or offline.
 * Concatenates kept speech segments from talking-head clips in order and spaces B-roll cutaways
 * cleanly onto long talking-head stretches.
 */
export function assembleClipsLocallyFallback(params: {
  clips: RoughCutClip[];
  beats?: Array<{ index: number; label: string }>;
}): {
  assembledSegments: RoughCutSegment[];
  brollOverlays: BrollOverlayItem[];
  assemblySummary: string;
  missingBeats: number[];
} {
  const talkingClips = params.clips.filter(
    (c) => c.role === 'talking_head' || (c.role === 'auto' && c.hasSpeech)
  );
  const activeSpeechPool = talkingClips.length > 0 ? talkingClips : params.clips;
  const brollClips = params.clips.filter((c) => c.role === 'broll');

  const assembledSegments: RoughCutSegment[] = [];
  let segCounter = 0;

  for (const clip of activeSpeechPool) {
    const baseSegs =
      clip.rawSegments && clip.rawSegments.length > 0
        ? clip.rawSegments
        : [
            {
              id: `${clip.clipId}-seg-0`,
              clipId: clip.clipId,
              startSec: 0,
              endSec: Math.max(0.1, clip.durationSec),
              kind: 'speech' as const,
              enabled: true,
            },
          ];

    for (const seg of baseSegs) {
      if (!seg.enabled || seg.endSec - seg.startSec <= 0.04) continue;
      assembledSegments.push({
        ...seg,
        id: `asm-${segCounter++}`,
        clipId: clip.clipId,
        enabled: true,
      });
    }
  }

  // Assign rough sequential beat tags when beats exist
  const beats = params.beats || [];
  if (beats.length > 0 && assembledSegments.length > 0) {
    assembledSegments.forEach((seg, idx) => {
      if (!seg.matchedBeatIndex) {
        const mappedIdx = Math.min(
          beats.length - 1,
          Math.floor((idx / assembledSegments.length) * beats.length)
        );
        seg.matchedBeatIndex = beats[mappedIdx]?.index;
      }
    });
  }

  const layout = buildSequenceTimelineLayout(assembledSegments);
  const brollOverlays: BrollOverlayItem[] = [];
  if (brollClips.length > 0 && layout.totalEditedSec >= 3.0) {
    let brollCursor = 0;
    let overlayIdx = 0;
    // Place crisp 2.5s–3.5s B-roll cutaways every ~6s after the first 2s hook
    for (let t = 2.2; t + 2.0 < layout.totalEditedSec && overlayIdx < brollClips.length * 2; t += 6.2) {
      const bClip = brollClips[brollCursor % brollClips.length];
      brollCursor += 1;
      const overlayDur = Math.min(3.2, Math.max(2.0, bClip.durationSec * 0.75), layout.totalEditedSec - t);
      if (overlayDur < 1.2 || bClip.durationSec < 1.2) continue;
      const srcStart = Math.min(Math.max(0, bClip.durationSec - overlayDur), 0.3);
      brollOverlays.push({
        id: `broll-${overlayIdx++}`,
        clipId: bClip.clipId,
        sourceStartSec: roundSec(srcStart),
        sourceEndSec: roundSec(srcStart + overlayDur),
        timelineStartSec: roundSec(t),
        timelineEndSec: roundSec(t + overlayDur),
        reason: `Visual cutaway (${bClip.fileName})`,
        enabled: true,
      });
    }
  }

  const coveredBeats = new Set(
    assembledSegments
      .map((s) => s.matchedBeatIndex)
      .filter((n): n is number => typeof n === 'number')
  );
  const missingBeats = beats.map((b) => b.index).filter((idx) => !coveredBeats.has(idx));

  return {
    assembledSegments,
    brollOverlays,
    assemblySummary: `Locally stitched ${assembledSegments.length} spoken segments across ${activeSpeechPool.length} take(s)${
      brollOverlays.length > 0 ? ` with ${brollOverlays.length} B-roll cutaway(s)` : ''
    }.`,
    missingBeats,
  };
}

/**
 * Extracts compact 16 kHz/12 kHz mono WAV base64 slices ONLY for talking_head/auto clips
 * with speech, dividing the 10.5 MB binary budget evenly so combined JSON stays strictly <= 15 MB.
 */
export async function prepareClipsAudioSlicesForAi(
  clips: RoughCutClip[],
  maxTotalBytes = MAX_COMPACT_WAV_BYTES
): Promise<
  Array<{
    clipId: string;
    fileName: string;
    durationSec: number;
    role: ClipRole;
    speechSegments: Array<{ startSec: number; endSec: number }>;
    audioBase64?: string;
    mimeType?: string;
  }>
> {
  const speechClips = clips.filter(
    (c) => (c.role === 'talking_head' || c.role === 'auto') && c.hasSpeech && c.audioBuffer
  );
  const perClipMaxBytes =
    speechClips.length > 0 ? Math.floor(maxTotalBytes / speechClips.length) : maxTotalBytes;

  const out: Array<{
    clipId: string;
    fileName: string;
    durationSec: number;
    role: ClipRole;
    speechSegments: Array<{ startSec: number; endSec: number }>;
    audioBase64?: string;
    mimeType?: string;
  }> = [];

  for (const clip of clips) {
    const speechSegments = (clip.speechSegments || []).slice(0, 40);
    const shouldAttachAudio =
      (clip.role === 'talking_head' || clip.role === 'auto') &&
      clip.hasSpeech &&
      Boolean(clip.audioBuffer);

    let audioBase64: string | undefined;
    let mimeType: string | undefined;

    if (shouldAttachAudio && clip.audioBuffer) {
      try {
        const wav = await extractCompactMonoWavForAi(clip.audioBuffer, {
          maxBytes: Math.max(512 * 1024, perClipMaxBytes),
        });
        audioBase64 = wav.wavBase64;
        mimeType = wav.mimeType;
      } catch {
        // If single slice exceeds proportional budget, try lower byte budget cleanly or omit audio
        audioBase64 = undefined;
      }
    }

    out.push({
      clipId: clip.clipId,
      fileName: clip.fileName,
      durationSec: clip.durationSec,
      role: clip.role,
      speechSegments,
      ...(audioBase64 ? { audioBase64, mimeType } : {}),
    });
  }

  return out;
}
