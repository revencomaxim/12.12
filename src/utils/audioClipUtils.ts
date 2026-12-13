export interface AudioSegmentHighlight {
  startSec: number;
  endSec: number;
  source: 'most_downloaded' | 'instagram_highlight' | 'peak_drop';
  count?: number;
  label: string;
}

export interface ClipDownloadBucketRecord {
  bucketStartSec: number;
  bucketEndSec: number;
  count: number;
  updatedAt: number;
}

const CLIP_HOTSPOT_STORAGE_KEY = 'youtumax_sound_clip_hotspots_v1';
const BUCKET_STEP_SEC = 2;

export interface CachedTrackPeakWindow {
  startSec: number;
  endSec: number;
  durationSec?: number;
}

const resolvedPeakWindowCache = new Map<string, CachedTrackPeakWindow>();

export function setCachedTrackPeakWindow(
  audioId: string | null | undefined,
  window: CachedTrackPeakWindow
): void {
  const id = String(audioId || '').trim();
  if (!id) return;
  if (!Number.isFinite(window.startSec) || !Number.isFinite(window.endSec)) return;
  resolvedPeakWindowCache.set(id, {
    startSec: Math.max(0, Math.round(window.startSec * 10) / 10),
    endSec: Math.max(0, Math.round(window.endSec * 10) / 10),
    ...(typeof window.durationSec === 'number' && Number.isFinite(window.durationSec) && window.durationSec > 0
      ? { durationSec: window.durationSec }
      : {}),
  });
}

export function getCachedTrackPeakWindow(
  audioId: string | null | undefined
): CachedTrackPeakWindow | null {
  const id = String(audioId || '').trim();
  if (!id) return null;
  return resolvedPeakWindowCache.get(id) ?? null;
}

export function clearCachedTrackPeakWindowsForTests(): void {
  resolvedPeakWindowCache.clear();
}

export function formatAudioSeconds(rawSeconds: number | null | undefined): string {
  if (rawSeconds === null || rawSeconds === undefined || !Number.isFinite(rawSeconds) || rawSeconds < 0) {
    return '0:00';
  }
  const rounded = Math.max(0, Math.floor(rawSeconds));
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatSegmentRangeLabel(startSec: number, endSec: number): string {
  return `${formatAudioSeconds(startSec)}–${formatAudioSeconds(endSec)}`;
}

export function clampClipRange(
  startSec: number,
  endSec: number,
  durationSec: number,
  minSpanSec = 2
): { startSec: number; endSec: number } {
  const safeDuration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 30;
  const effectiveMinSpan = Math.min(Math.max(0.5, minSpanSec), safeDuration);

  let s = Number.isFinite(startSec) ? Math.max(0, Math.min(startSec, safeDuration)) : 0;
  let e = Number.isFinite(endSec) ? Math.max(0, Math.min(endSec, safeDuration)) : safeDuration;

  if (e - s < effectiveMinSpan) {
    if (s + effectiveMinSpan <= safeDuration) {
      e = s + effectiveMinSpan;
    } else {
      e = safeDuration;
      s = Math.max(0, safeDuration - effectiveMinSpan);
    }
  }

  return {
    startSec: Math.round(s * 10) / 10,
    endSec: Math.round(e * 10) / 10,
  };
}

/**
 * Slides an existing `[initialStartSec, initialEndSec]` clip window by `deltaSec`
 * across `[0, durationSec]` while preserving its exact span (`out - in`).
 */
export function slideClipRangeWindow(
  initialStartSec: number,
  initialEndSec: number,
  deltaSec: number,
  durationSec: number
): { startSec: number; endSec: number } {
  const safeDuration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 30;
  const safeInitStart = Number.isFinite(initialStartSec)
    ? Math.max(0, Math.min(initialStartSec, safeDuration))
    : 0;
  const safeInitEnd = Number.isFinite(initialEndSec)
    ? Math.max(safeInitStart, Math.min(initialEndSec, safeDuration))
    : safeDuration;
  const span = Math.min(safeDuration, Math.max(0.5, safeInitEnd - safeInitStart));
  const safeDelta = Number.isFinite(deltaSec) ? deltaSec : 0;

  const maxStart = Math.max(0, safeDuration - span);
  const rawNextStart = Math.max(0, Math.min(maxStart, safeInitStart + safeDelta));
  const nextStart = Math.round(rawNextStart * 10) / 10;
  const nextEnd = Math.round(Math.min(safeDuration, nextStart + span) * 10) / 10;

  return {
    startSec: nextStart,
    endSec: nextEnd,
  };
}

export interface ClipWindowBoxGeometry {
  boxLeftPx: number;
  boxWidthPx: number;
  leftHandleLeftPx: number;
  leftHandleRightPx: number;
  rightHandleLeftPx: number;
  rightHandleRightPx: number;
  centerX: number;
}

/**
 * Computes non-overlapping pixel geometry for the center drag box (`move-window`)
 * and outer resize handles (`resize-start` / `resize-end`), guaranteeing an
 * unobstructed >= minBoxWidthPx center drag target even on 3:30+ songs.
 */
export function computeClipWindowBoxGeometry(params: {
  startSec: number;
  endSec: number;
  durationSec: number;
  trackWidthPx: number;
  minBoxWidthPx?: number;
  handleWidthPx?: number;
}): ClipWindowBoxGeometry {
  const safeDuration = Number.isFinite(params.durationSec) && params.durationSec > 0 ? params.durationSec : 30;
  const trackWidthPx = Math.max(40, params.trackWidthPx);
  const minBoxWidthPx = Math.min(trackWidthPx, Math.max(24, params.minBoxWidthPx ?? 36));
  const handleWidthPx = Math.max(8, params.handleWidthPx ?? 14);

  const clamped = clampClipRange(params.startSec, params.endSec, safeDuration, 0.5);
  const leftRatio = clamped.startSec / safeDuration;
  const rightRatio = clamped.endSec / safeDuration;
  const trueWidthPx = Math.max(0, (rightRatio - leftRatio) * trackWidthPx);
  const midPx = ((leftRatio + rightRatio) / 2) * trackWidthPx;

  const boxWidthPx = Math.max(trueWidthPx, minBoxWidthPx);
  const rawLeft = midPx - boxWidthPx / 2;
  const boxLeftPx = Math.max(0, Math.min(trackWidthPx - boxWidthPx, rawLeft));
  const boxRightPx = boxLeftPx + boxWidthPx;

  return {
    boxLeftPx: Math.round(boxLeftPx * 100) / 100,
    boxWidthPx: Math.round(boxWidthPx * 100) / 100,
    leftHandleLeftPx: Math.round((boxLeftPx - handleWidthPx) * 100) / 100,
    leftHandleRightPx: Math.round(boxLeftPx * 100) / 100,
    rightHandleLeftPx: Math.round(boxRightPx * 100) / 100,
    rightHandleRightPx: Math.round((boxRightPx + handleWidthPx) * 100) / 100,
    centerX: Math.round(((boxLeftPx + boxRightPx) / 2) * 100) / 100,
  };
}



/**
 * Generates deterministic subtle placeholder waveform bars before audio buffer decoding completes.
 */
export function buildSeededWaveformBars(audioId: string, barCount = 44): number[] {
  let seed = 2166136261;
  for (let i = 0; i < audioId.length; i++) {
    seed ^= audioId.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < barCount; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const rand = (seed % 1000) / 1000;
    const envelope = Math.sin((i / Math.max(1, barCount - 1)) * Math.PI);
    const val = 0.22 + envelope * 0.42 + rand * 0.34;
    bars.push(Math.min(1, Math.max(0.16, Math.round(val * 100) / 100)));
  }
  return bars;
}

/**
 * Computes normalized RMS waveform bar heights from decoded PCM channel samples.
 */
export function computeWaveformPeaks(channelData: Float32Array, barCount = 44): number[] {
  if (!channelData || channelData.length === 0 || barCount <= 0) {
    return Array.from({ length: Math.max(1, barCount) }, () => 0.3);
  }
  const blockSize = Math.max(1, Math.floor(channelData.length / barCount));
  const raw: number[] = [];
  let maxRms = 0.0001;

  for (let i = 0; i < barCount; i++) {
    const start = i * blockSize;
    const end = Math.min(channelData.length, start + blockSize);
    let sumSq = 0;
    const stride = Math.max(1, Math.floor((end - start) / 256));
    let samples = 0;
    for (let j = start; j < end; j += stride) {
      const v = channelData[j];
      sumSq += v * v;
      samples += 1;
    }
    const rms = samples > 0 ? Math.sqrt(sumSq / samples) : 0;
    raw.push(rms);
    if (rms > maxRms) maxRms = rms;
  }

  return raw.map((v) => Math.max(0.14, Math.min(1, Math.round((v / maxRms) * 100) / 100)));
}

/**
 * Detects the highest-energy sliding window (peak beat/drop) in a decoded PCM buffer.
 */
export function detectPeakDropWindow(
  channelData: Float32Array,
  sampleRate: number,
  durationSec: number,
  targetWindowSec = 12
): { startSec: number; endSec: number } {
  const safeDur = Math.max(2, Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 30);
  const winSec = Math.min(Math.max(4, targetWindowSec), Math.max(2, Math.floor(safeDur * 0.5)));
  if (!channelData || channelData.length === 0 || !sampleRate || sampleRate <= 0) {
    return clampClipRange(Math.floor(safeDur * 0.25), Math.floor(safeDur * 0.25) + winSec, safeDur);
  }

  const totalSecInt = Math.max(1, Math.floor(safeDur));
  const secEnergy: number[] = [];
  for (let sec = 0; sec < totalSecInt; sec++) {
    const startSample = Math.floor(sec * sampleRate);
    const endSample = Math.min(channelData.length, Math.floor((sec + 1) * sampleRate));
    let sumSq = 0;
    const stride = Math.max(1, Math.floor((endSample - startSample) / 300));
    let n = 0;
    for (let i = startSample; i < endSample; i += stride) {
      const v = channelData[i];
      sumSq += v * v;
      n += 1;
    }
    secEnergy.push(n > 0 ? sumSq / n : 0);
  }

  const winInt = Math.max(2, Math.min(Math.round(winSec), secEnergy.length));
  let bestStart = 0;
  let bestEnergy = -1;
  let running = 0;

  for (let i = 0; i < secEnergy.length; i++) {
    running += secEnergy[i];
    if (i >= winInt) {
      running -= secEnergy[i - winInt];
    }
    if (i >= winInt - 1) {
      const candidateStart = i - winInt + 1;
      if (running > bestEnergy) {
        bestEnergy = running;
        bestStart = candidateStart;
      }
    }
  }

  return clampClipRange(bestStart, bestStart + winInt, safeDur);
}

export interface TrackPeakCandidate {
  audio_id?: string | null;
  duration_ms?: number | null;
  highlight_start_ms?: number | null;
  peakStartSec?: number | null;
  dropStartSec?: number | null;
  highlightStartSec?: number | null;
  defaultClipInSec?: number | null;
  most_downloaded_segment?: { startSec: number; endSec: number; count: number } | null;
}

/**
 * Computes the safe 1-click "Peak Drop" jump target in seconds for any sound track.
 *
 * Priority:
 *  1) Stored positive peak/drop/highlight timestamp (`peakStartSec`, `dropStartSec`,
 *     `highlightStartSec`, `highlight_start_ms / 1000`, community `most_downloaded_segment.startSec`,
 *     or `defaultClipInSec`).
 *  2) Otherwise ~32% of the effective duration (~9.6s on a 30s preview, ~44.8s on a 2:20 track).
 *
 * Preview Duration Clamp (CRITICAL):
 *  If the resolved peak timestamp is within 3s of (or beyond) `effectiveDuration`,
 *  clamps cleanly to `Math.max(0, Math.min(effectiveDuration * 0.35, effectiveDuration - 6))`
 *  (or `effectiveDuration * 0.35` on ultra-short <=6s clips) so jumping never lands at the end
 *  of a 30s iTunes fallback preview.
 */
export function getTrackPeakStartSec(
  track: TrackPeakCandidate | null | undefined,
  loadedDuration?: number | null,
  storage?: Pick<Storage, 'getItem'> | null
): number {
  const cachedPeak = getCachedTrackPeakWindow(track?.audio_id);
  const effectiveDuration =
    typeof loadedDuration === 'number' && Number.isFinite(loadedDuration) && loadedDuration > 0.5
      ? loadedDuration
      : cachedPeak?.durationSec && Number.isFinite(cachedPeak.durationSec) && cachedPeak.durationSec > 0.5
        ? cachedPeak.durationSec
        : typeof track?.duration_ms === 'number' &&
            Number.isFinite(track.duration_ms) &&
            track.duration_ms > 500
          ? track.duration_ms / 1000
          : 30;

  const isPositiveFinite = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value > 0;

  const localTop = track?.audio_id ? readLocalMostDownloadedBucket(track.audio_id, storage) : null;

  let candidate: number | null = null;
  if (isPositiveFinite(track?.peakStartSec)) {
    candidate = track.peakStartSec;
  } else if (isPositiveFinite(track?.dropStartSec)) {
    candidate = track.dropStartSec;
  } else if (isPositiveFinite(track?.highlightStartSec)) {
    candidate = track.highlightStartSec;
  } else if (
    track?.most_downloaded_segment &&
    track.most_downloaded_segment.count > 0 &&
    isPositiveFinite(track.most_downloaded_segment.startSec)
  ) {
    candidate = track.most_downloaded_segment.startSec;
  } else if (localTop && localTop.count > 0 && isPositiveFinite(localTop.bucketStartSec)) {
    candidate = localTop.bucketStartSec;
  } else if (isPositiveFinite(track?.highlight_start_ms)) {
    candidate = track.highlight_start_ms / 1000;
  } else if (cachedPeak && isPositiveFinite(cachedPeak.startSec)) {
    candidate = cachedPeak.startSec;
  } else if (isPositiveFinite(track?.defaultClipInSec)) {
    candidate = track.defaultClipInSec;
  }

  if (candidate === null) {
    candidate = Math.round(effectiveDuration * 0.25);
  }

  // Preview Duration Clamp: only clamp when the actual duration is shorter than candidate + 3s
  if (candidate >= effectiveDuration - 3) {
    const safeFallback =
      effectiveDuration > 6
        ? Math.min(effectiveDuration * 0.35, effectiveDuration - 6)
        : effectiveDuration * 0.35;
    candidate = Math.max(0, safeFallback);
  }

  const bounded = Math.max(0, Math.min(candidate, Math.max(0, effectiveDuration - 0.5)));
  return Math.round(bounded * 10) / 10;
}

/**
 * Resolves the active highlighted band for a track:
 * 1) Community / user Most Downloaded hotspot if download history exists
 * 2) Instagram highlight_start_ms if present
 * 3) Decoded Peak Drop window (local or shared canonical cache; fallback before decode)
 */
export function resolveTrackSegmentHighlight(opts: {
  audioId: string;
  durationSec: number;
  highlightStartMs?: number | null;
  serverHotspot?: { startSec: number; endSec: number; count: number } | null;
  decodedPeakWindow?: { startSec: number; endSec: number } | null;
  storage?: Pick<Storage, 'getItem'> | null;
}): AudioSegmentHighlight {
  const safeDur = Math.max(2, Number.isFinite(opts.durationSec) && opts.durationSec > 0 ? opts.durationSec : 30);

  // 1) Server or local Most Downloaded clip history
  if (opts.serverHotspot && opts.serverHotspot.count > 0) {
    const clamped = clampClipRange(opts.serverHotspot.startSec, opts.serverHotspot.endSec, safeDur);
    return {
      startSec: clamped.startSec,
      endSec: clamped.endSec,
      source: 'most_downloaded',
      count: opts.serverHotspot.count,
      label: `Most Downloaded · ${formatSegmentRangeLabel(clamped.startSec, clamped.endSec)}`,
    };
  }

  const localTop = readLocalMostDownloadedBucket(opts.audioId, opts.storage);
  if (localTop && localTop.count > 0) {
    const clamped = clampClipRange(localTop.bucketStartSec, localTop.bucketEndSec, safeDur);
    return {
      startSec: clamped.startSec,
      endSec: clamped.endSec,
      source: 'most_downloaded',
      count: localTop.count,
      label: `Most Downloaded · ${formatSegmentRangeLabel(clamped.startSec, clamped.endSec)}`,
    };
  }

  // 2) Instagram highlight_start_times_in_ms
  if (
    typeof opts.highlightStartMs === 'number' &&
    Number.isFinite(opts.highlightStartMs) &&
    opts.highlightStartMs >= 0
  ) {
    const startSec = Math.min(Math.max(0, opts.highlightStartMs / 1000), Math.max(0, safeDur - 4));
    const span = Math.min(12, Math.max(4, safeDur - startSec));
    const clamped = clampClipRange(startSec, startSec + span, safeDur);
    return {
      startSec: clamped.startSec,
      endSec: clamped.endSec,
      source: 'instagram_highlight',
      label: `Peak Drop · ${formatSegmentRangeLabel(clamped.startSec, clamped.endSec)}`,
    };
  }

  // 3) Decoded peak RMS window (local state or shared canonical cache)
  const resolvedDecoded = opts.decodedPeakWindow ?? getCachedTrackPeakWindow(opts.audioId);
  if (resolvedDecoded) {
    const clamped = clampClipRange(resolvedDecoded.startSec, resolvedDecoded.endSec, safeDur);
    return {
      startSec: clamped.startSec,
      endSec: clamped.endSec,
      source: 'peak_drop',
      label: `Peak Drop · ${formatSegmentRangeLabel(clamped.startSec, clamped.endSec)}`,
    };
  }

  const defaultStart = Math.round(safeDur * 0.25);
  const defaultSpan = Math.min(12, Math.max(4, Math.round(safeDur * 0.4)));
  const clamped = clampClipRange(defaultStart, defaultStart + defaultSpan, safeDur);
  return {
    startSec: clamped.startSec,
    endSec: clamped.endSec,
    source: 'peak_drop',
    label: `Peak Drop · ${formatSegmentRangeLabel(clamped.startSec, clamped.endSec)}`,
  };
}

type StoredHotspotMap = Record<string, ClipDownloadBucketRecord[]>;

function readStoredHotspotMap(storage?: Pick<Storage, 'getItem'> | null): StoredHotspotMap {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!target) return {};
  try {
    const raw = target.getItem(CLIP_HOTSPOT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as StoredHotspotMap) : {};
  } catch {
    return {};
  }
}

export function readLocalMostDownloadedBucket(
  audioId: string,
  storage?: Pick<Storage, 'getItem'> | null
): ClipDownloadBucketRecord | null {
  const map = readStoredHotspotMap(storage);
  const list = map[audioId];
  if (!Array.isArray(list) || list.length === 0) return null;
  return [...list].sort((a, b) => b.count - a.count || b.updatedAt - a.updatedAt)[0] ?? null;
}

export function recordLocalClipDownload(
  audioId: string,
  startSec: number,
  endSec: number,
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null
): ClipDownloadBucketRecord | null {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!audioId || !target) return null;

  const bucketStartSec = Math.max(0, Math.round(startSec / BUCKET_STEP_SEC) * BUCKET_STEP_SEC);
  const bucketEndSec = Math.max(
    bucketStartSec + BUCKET_STEP_SEC,
    Math.round(endSec / BUCKET_STEP_SEC) * BUCKET_STEP_SEC
  );

  const map = readStoredHotspotMap(target);
  const existing = Array.isArray(map[audioId]) ? [...map[audioId]] : [];
  const matchIdx = existing.findIndex(
    (b) => b.bucketStartSec === bucketStartSec && b.bucketEndSec === bucketEndSec
  );

  let updatedRecord: ClipDownloadBucketRecord;
  if (matchIdx >= 0) {
    updatedRecord = {
      ...existing[matchIdx],
      count: existing[matchIdx].count + 1,
      updatedAt: Date.now(),
    };
    existing[matchIdx] = updatedRecord;
  } else {
    updatedRecord = {
      bucketStartSec,
      bucketEndSec,
      count: 1,
      updatedAt: Date.now(),
    };
    existing.push(updatedRecord);
  }

  existing.sort((a, b) => b.count - a.count || b.updatedAt - a.updatedAt);
  map[audioId] = existing.slice(0, 8);

  // Cap total tracked audio IDs in localStorage
  const keys = Object.keys(map);
  if (keys.length > 200) {
    for (const oldKey of keys.slice(0, keys.length - 200)) {
      delete map[oldKey];
    }
  }

  try {
    target.setItem(CLIP_HOTSPOT_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }

  return existing[0] ?? updatedRecord;
}

/**
 * Pure 16-bit PCM WAV encoder (works identically in browser & Node unit tests).
 */
export function encodePcm16Wav(
  channels: readonly Float32Array[],
  sampleRate: number
): Uint8Array {
  const numChannels = Math.max(1, Math.min(2, channels.length));
  const length = channels[0]?.length ?? 0;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataByteLength = length * blockAlign;

  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // 16-bit samples
  writeStr(36, 'data');
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (let i = 0; i < length; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i] ?? 0));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Uint8Array(buffer);
}

/**
 * Slices an AudioBuffer between `[startSec, endSec]` and encodes a downloadable 16-bit PCM `.wav` Blob.
 */
export function sliceAudioBufferToWavBlob(
  audioBuffer: AudioBuffer,
  startSec: number,
  endSec: number
): Blob {
  const sampleRate = audioBuffer.sampleRate;
  const clamped = clampClipRange(startSec, endSec, audioBuffer.duration, 1);
  const startSample = Math.max(0, Math.floor(clamped.startSec * sampleRate));
  const endSample = Math.min(audioBuffer.length, Math.ceil(clamped.endSec * sampleRate));
  const sliceLen = Math.max(1, endSample - startSample);

  const numChannels = Math.min(2, Math.max(1, audioBuffer.numberOfChannels));
  const slicedChannels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    const full = audioBuffer.getChannelData(ch);
    const out = new Float32Array(sliceLen);
    out.set(full.subarray(startSample, startSample + sliceLen));
    slicedChannels.push(out);
  }

  const wavBytes = encodePcm16Wav(slicedChannels, sampleRate);
  return new Blob([wavBytes.buffer as ArrayBuffer], { type: 'audio/wav' });
}

/**
 * Encodes an entire AudioBuffer into a full-track 16-bit PCM `.wav` Blob (for NLE downloads).
 */
export function encodeAudioBufferToWavBlob(audioBuffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, Math.max(1, audioBuffer.numberOfChannels));
  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(audioBuffer.getChannelData(ch));
  }
  const wavBytes = encodePcm16Wav(channels, audioBuffer.sampleRate);
  return new Blob([wavBytes.buffer as ArrayBuffer], { type: 'audio/wav' });
}

export function buildClipDownloadFilename(
  title: string,
  startSec: number,
  endSec: number
): string {
  const safeTitle = String(title || 'Audio Track')
    .replace(/[/\\:*?"<>|\r\n\t]/g, '')
    .replace(/\s+/g, '_')
    .trim()
    .slice(0, 48) || 'audio_clip';
  const s = Math.max(0, Math.round(startSec));
  const e = Math.max(s + 1, Math.round(endSec));
  return `${safeTitle}_${s}s-${e}s.wav`;
}
