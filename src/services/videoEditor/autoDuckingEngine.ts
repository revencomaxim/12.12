import type { RoughCutSegment } from './audioSilenceAnalyzer';
import { buildSequenceTimelineLayout } from './multiClipPool';

export interface SpeechWindow {
  startSec: number;
  endSec: number;
}

export interface DuckingEnvelopePoint {
  timeSec: number;
  gainLinear: number;
  gainDb: number;
}

export interface BuildAutoDuckingOptions {
  editedDurationSec: number;
  speechWindows: SpeechWindow[];
  baseVolumeDb?: number;
  duckedVolumeDb?: number;
  attackSec?: number;
  releaseSec?: number;
  minGapToSwellSec?: number;
  enabled: boolean;
}

export const DEFAULT_AUTO_DUCKING = {
  enabled: true,
  baseVolumeDb: -6,
  duckedVolumeDb: -18,
  attackSec: 0.12,
  releaseSec: 0.35,
  minGapToSwellSec: 0.45,
} as const;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function roundSec(val: number): number {
  return Math.round(val * 10000) / 10000;
}

export function dbToGainLinear(db: number): number {
  if (!Number.isFinite(db) || db <= -90) return 0;
  return clamp(Math.pow(10, db / 20), 0, 1);
}

export function gainLinearToDb(linear: number): number {
  if (!Number.isFinite(linear) || linear <= 1e-6) return -96;
  return Number((20 * Math.log10(Math.max(1e-6, linear))).toFixed(2));
}

/**
 * Extracts active dialogue speech windows in edited timeline coordinates `[0 .. editedDurationSec]`
 * from the kept Rough Cut segments. Intentionally leaves enabled `silence` gaps un-ducked so
 * music can swell during deliberate dramatic pauses.
 */
export function extractSpeechWindowsFromEditedSegments(
  segments: RoughCutSegment[],
  fallbackClipId = 'clip-primary'
): SpeechWindow[] {
  const layout = buildSequenceTimelineLayout(segments, fallbackClipId);
  const rawWindows: SpeechWindow[] = [];

  for (const slot of layout.slots) {
    if (slot.segment.kind === 'silence') continue;
    if (slot.timelineEndSec > slot.timelineStartSec + 0.02) {
      rawWindows.push({
        startSec: slot.timelineStartSec,
        endSec: slot.timelineEndSec,
      });
    }
  }

  return rawWindows;
}

/**
 * Merges consecutive speech windows separated by less than `minGapToSwellSec` (default `0.45s`)
 * so background music never pumps nervously between rapid words or micro-breaths.
 */
export function mergeCloseSpeechWindows(
  windows: SpeechWindow[],
  minGapToSwellSec: number = DEFAULT_AUTO_DUCKING.minGapToSwellSec,
  maxDurationSec = Number.POSITIVE_INFINITY
): SpeechWindow[] {
  if (!Array.isArray(windows) || windows.length === 0) return [];
  const safeGap = Math.max(0, Number.isFinite(minGapToSwellSec) ? minGapToSwellSec : 0.45);
  const sorted = windows
    .map((w) => ({
      startSec: clamp(Number(w.startSec) || 0, 0, maxDurationSec),
      endSec: clamp(Number(w.endSec) || 0, 0, maxDurationSec),
    }))
    .filter((w) => w.endSec > w.startSec + 0.01)
    .sort((a, b) => a.startSec - b.startSec);

  if (sorted.length === 0) return [];

  const merged: SpeechWindow[] = [{ ...sorted[0] }];
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = merged[merged.length - 1];
    const curr = sorted[i];
    if (curr.startSec - prev.endSec < safeGap) {
      prev.endSec = Math.max(prev.endSec, curr.endSec);
    } else {
      merged.push({ ...curr });
    }
  }

  return merged;
}

/**
 * Builds piecewise-linear auto-ducking automation points across `[0, editedDurationSec]`:
 * dips smoothly to `duckedVolumeDb` `attackSec` (120ms) BEFORE speech starts, holds throughout
 * speech, and swells smoothly back to `baseVolumeDb` over `releaseSec` (350ms) during gaps >= 0.45s.
 */
export function buildAutoDuckingEnvelope(
  options: BuildAutoDuckingOptions
): DuckingEnvelopePoint[] {
  const durationSec = Math.max(
    0.05,
    Number.isFinite(options.editedDurationSec) ? options.editedDurationSec : 0.05
  );
  const baseDb = clamp(
    Number.isFinite(options.baseVolumeDb) ? Number(options.baseVolumeDb) : DEFAULT_AUTO_DUCKING.baseVolumeDb,
    -42,
    0
  );
  const duckedDb = clamp(
    Number.isFinite(options.duckedVolumeDb)
      ? Number(options.duckedVolumeDb)
      : DEFAULT_AUTO_DUCKING.duckedVolumeDb,
    -48,
    baseDb
  );
  const attackSec = clamp(
    Number.isFinite(options.attackSec) ? Number(options.attackSec) : DEFAULT_AUTO_DUCKING.attackSec,
    0.02,
    0.5
  );
  const releaseSec = clamp(
    Number.isFinite(options.releaseSec) ? Number(options.releaseSec) : DEFAULT_AUTO_DUCKING.releaseSec,
    0.05,
    1.5
  );
  const minGapSec = clamp(
    Number.isFinite(options.minGapToSwellSec)
      ? Number(options.minGapToSwellSec)
      : DEFAULT_AUTO_DUCKING.minGapToSwellSec,
    0.1,
    2.0
  );

  const baseGain = dbToGainLinear(baseDb);
  const duckedGain = dbToGainLinear(duckedDb);

  if (!options.enabled) {
    return [
      { timeSec: 0, gainLinear: baseGain, gainDb: baseDb },
      { timeSec: roundSec(durationSec), gainLinear: baseGain, gainDb: baseDb },
    ];
  }

  const merged = mergeCloseSpeechWindows(options.speechWindows || [], minGapSec, durationSec);
  if (merged.length === 0) {
    return [
      { timeSec: 0, gainLinear: baseGain, gainDb: baseDb },
      { timeSec: roundSec(durationSec), gainLinear: baseGain, gainDb: baseDb },
    ];
  }

  const rawPoints: Array<{ timeSec: number; gainLinear: number }> = [];
  const pushPt = (timeSec: number, gainLinear: number) => {
    const t = roundSec(clamp(timeSec, 0, durationSec));
    const g = clamp(gainLinear, 0, 1);
    const last = rawPoints[rawPoints.length - 1];
    if (last && Math.abs(last.timeSec - t) < 0.0005) {
      // Keep lower (more ducked) gain if identical timestamp collision occurs
      last.gainLinear = Math.min(last.gainLinear, g);
      return;
    }
    if (last && t < last.timeSec) {
      return;
    }
    rawPoints.push({ timeSec: t, gainLinear: g });
  };

  const first = merged[0];
  const firstDipStart = first.startSec - attackSec;

  if (firstDipStart > 0.005) {
    pushPt(0, baseGain);
    pushPt(firstDipStart, baseGain);
    pushPt(first.startSec, duckedGain);
  } else if (first.startSec <= 0.005) {
    pushPt(0, duckedGain);
  } else {
    // Speech begins before full 120ms pre-roll is available: start smoothly partway down
    const progress = 1 - first.startSec / attackSec;
    const startGain = baseGain + (duckedGain - baseGain) * clamp(progress, 0, 1);
    pushPt(0, startGain);
    pushPt(first.startSec, duckedGain);
  }

  for (let i = 0; i < merged.length; i += 1) {
    const curr = merged[i];
    const next = merged[i + 1];

    pushPt(curr.endSec, duckedGain);

    if (!next) {
      const swellEnd = curr.endSec + releaseSec;
      if (swellEnd < durationSec - 0.005) {
        pushPt(swellEnd, baseGain);
        pushPt(durationSec, baseGain);
      } else if (curr.endSec < durationSec - 0.005) {
        const frac = (durationSec - curr.endSec) / releaseSec;
        const endGain = duckedGain + (baseGain - duckedGain) * clamp(frac, 0, 1);
        pushPt(durationSec, endGain);
      } else {
        pushPt(durationSec, duckedGain);
      }
      break;
    }

    const swellEnd = curr.endSec + releaseSec;
    const nextDipStart = next.startSec - attackSec;

    if (swellEnd <= nextDipStart - 0.005) {
      pushPt(swellEnd, baseGain);
      pushPt(nextDipStart, baseGain);
      pushPt(next.startSec, duckedGain);
    } else if (next.startSec > curr.endSec) {
      // Partial swell peak between release & next attack without pumping to full baseGain
      const gap = next.startSec - curr.endSec;
      const peakTime = curr.endSec + (gap * releaseSec) / (releaseSec + attackSec);
      const peakFrac = clamp((peakTime - curr.endSec) / releaseSec, 0, 1);
      const peakGain = duckedGain + (baseGain - duckedGain) * peakFrac * 0.5;
      pushPt(peakTime, peakGain);
      pushPt(next.startSec, duckedGain);
    }
  }

  // Guarantee coverage of [0, durationSec]
  if (rawPoints.length === 0 || rawPoints[0].timeSec > 0.001) {
    rawPoints.unshift({ timeSec: 0, gainLinear: baseGain });
  }
  const lastPt = rawPoints[rawPoints.length - 1];
  if (lastPt.timeSec < durationSec - 0.001) {
    rawPoints.push({ timeSec: roundSec(durationSec), gainLinear: lastPt.gainLinear });
  }

  return rawPoints.map((pt) => ({
    timeSec: pt.timeSec,
    gainLinear: Number(pt.gainLinear.toFixed(6)),
    gainDb: gainLinearToDb(pt.gainLinear),
  }));
}

/**
 * Evaluates piecewise-linear ducking gain at any `timeSec` cleanly.
 */
export function evaluateDuckingGainAtTime(
  envelopePoints: DuckingEnvelopePoint[],
  timeSec: number
): number {
  if (!Array.isArray(envelopePoints) || envelopePoints.length === 0) return 1;
  if (envelopePoints.length === 1 || timeSec <= envelopePoints[0].timeSec) {
    return clamp(envelopePoints[0].gainLinear, 0, 1);
  }
  const last = envelopePoints[envelopePoints.length - 1];
  if (timeSec >= last.timeSec) {
    return clamp(last.gainLinear, 0, 1);
  }

  // Binary search for bracketing segment
  let lo = 0;
  let hi = envelopePoints.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (envelopePoints[mid].timeSec <= timeSec) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const a = envelopePoints[lo];
  const b = envelopePoints[hi];
  const span = b.timeSec - a.timeSec;
  if (span <= 1e-6) return clamp(b.gainLinear, 0, 1);
  const t = clamp((timeSec - a.timeSec) / span, 0, 1);
  return clamp(a.gainLinear + (b.gainLinear - a.gainLinear) * t, 0, 1);
}

/**
 * Pure PCM offline envelope processor: applies smooth sample-accurate piecewise-linear
 * gain automation to a music channel buffer.
 */
export function applyDuckingEnvelopeToBuffer(
  musicChannelData: Float32Array,
  sampleRate: number,
  envelopePoints: DuckingEnvelopePoint[]
): Float32Array {
  const len = musicChannelData?.length ?? 0;
  if (len === 0) return new Float32Array(0);
  const safeRate = Math.max(4000, Math.round(sampleRate || 48_000));
  const out = new Float32Array(len);

  if (!Array.isArray(envelopePoints) || envelopePoints.length === 0) {
    out.set(musicChannelData);
    return out;
  }

  let envIdx = 0;
  const maxIdx = envelopePoints.length - 1;

  for (let i = 0; i < len; i += 1) {
    const t = i / safeRate;
    while (envIdx < maxIdx - 1 && t > envelopePoints[envIdx + 1].timeSec) {
      envIdx += 1;
    }
    let gain: number;
    if (t <= envelopePoints[0].timeSec) {
      gain = envelopePoints[0].gainLinear;
    } else if (t >= envelopePoints[maxIdx].timeSec) {
      gain = envelopePoints[maxIdx].gainLinear;
    } else {
      const a = envelopePoints[envIdx];
      const b = envelopePoints[envIdx + 1];
      const span = b.timeSec - a.timeSec;
      const alpha = span > 1e-6 ? clamp((t - a.timeSec) / span, 0, 1) : 1;
      gain = a.gainLinear + (b.gainLinear - a.gainLinear) * alpha;
    }
    const sample = musicChannelData[i];
    out[i] = Number.isFinite(sample) ? clamp(sample * clamp(gain, 0, 1), -1, 1) : 0;
  }

  return out;
}
