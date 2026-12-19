import { hasMultiClipSegments, type RoughCutSegment } from './audioSilenceAnalyzer';
import {
  applyDuckingEnvelopeToBuffer,
  buildAutoDuckingEnvelope,
  extractSpeechWindowsFromEditedSegments,
  type DuckingEnvelopePoint,
} from './autoDuckingEngine';
import { VOICE_POLISH_PRESETS, type VoicePolishPreset } from './voicePolishChain';
import { mixSfxCuesIntoStereoChannels, type RoughCutSfxCue } from './sfxLayerEngine';

export const TARGET_INTEGRATED_LUFS = -14.0;
export const PEAK_CEILING_DBTP = -1.5;
/** 10^(-1.5 / 20) = 0.841395; cap slightly below 0.841 so peak dBTP stays strictly <= -1.50 */
export const PEAK_CEILING_LINEAR = 0.841;
export const DEFAULT_CROSSFADE_MS = 12;
export const MIN_GAIN_CLAMP_DB = -12;
export const MAX_GAIN_CLAMP_DB = 18;

export interface AudioBufferLike {
  readonly sampleRate: number;
  readonly length: number;
  readonly numberOfChannels: number;
  readonly duration: number;
  getChannelData(channel: number): Float32Array;
}

export interface MasterRoughCutMusicMixOptions {
  buffer: AudioBufferLike;
  enabled: boolean;
  duckingEnabled: boolean;
  baseVolumeDb: number;
  duckedVolumeDb: number;
  startOffsetSec?: number;
  envelopePoints?: DuckingEnvelopePoint[];
}

export interface MasterRoughCutAudioOptions {
  sourceBuffer: AudioBufferLike;
  sourceBuffersByClipId?: Record<string, AudioBufferLike>;
  segments: RoughCutSegment[];
  voicePreset: VoicePolishPreset;
  normalizeTo14Lufs?: boolean;
  crossfadeMs?: number;
  targetSampleRate?: number;
  musicMix?: MasterRoughCutMusicMixOptions | null;
  sfxCues?: RoughCutSfxCue[];
}

export interface MasterRoughCutAudioResult {
  masteredBuffer: AudioBufferLike;
  inputLufs: number;
  outputLufs: number;
  peakDbTp: number;
  peakLinear: number;
  appliedGainDb: number;
  durationSec: number;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function linearToDb(linear: number): number {
  if (!Number.isFinite(linear) || linear <= 1e-9) return -120;
  return 20 * Math.log10(linear);
}

export function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

/**
 * Lightweight AudioBuffer wrapper usable both in Node unit tests and browser environments.
 * When AudioContext/OfflineAudioContext is available in the browser, `toNativeAudioBuffer`
 * converts this into a real WebAudio `AudioBuffer` instance (required by mediabunny `AudioBufferSource`).
 */
export function createAudioBufferLike(
  channels: Float32Array[],
  sampleRate: number
): AudioBufferLike {
  const safeChannels =
    channels.length > 0 ? channels : [new Float32Array(0)];
  const safeRate = Math.max(8000, Math.round(sampleRate || 48_000));
  const length = safeChannels[0]?.length ?? 0;
  return {
    sampleRate: safeRate,
    length,
    numberOfChannels: safeChannels.length,
    duration: length / safeRate,
    getChannelData(ch: number): Float32Array {
      return safeChannels[Math.min(safeChannels.length - 1, Math.max(0, ch))];
    },
  };
}

export function toNativeAudioBuffer(bufferLike: AudioBufferLike): AudioBuffer {
  if (typeof AudioBuffer !== 'undefined' && bufferLike instanceof AudioBuffer) {
    return bufferLike;
  }
  const channels: Float32Array[] = [];
  for (let ch = 0; ch < Math.max(1, bufferLike.numberOfChannels); ch += 1) {
    channels.push(new Float32Array(bufferLike.getChannelData(ch)));
  }
  const length = Math.max(1, bufferLike.length);
  const sampleRate = Math.max(8000, Math.round(bufferLike.sampleRate || 48_000));

  if (typeof OfflineAudioContext !== 'undefined') {
    const ctx = new OfflineAudioContext(channels.length, length, sampleRate);
    const native = ctx.createBuffer(channels.length, length, sampleRate);
    for (let ch = 0; ch < channels.length; ch += 1) {
      const data = new Float32Array(length);
      data.set(channels[ch].subarray(0, length));
      native.copyToChannel(data, ch);
    }
    return native;
  }

  if (typeof AudioBuffer !== 'undefined') {
    const native = new AudioBuffer({
      length,
      numberOfChannels: channels.length,
      sampleRate,
    });
    for (let ch = 0; ch < channels.length; ch += 1) {
      const data = new Float32Array(length);
      data.set(channels[ch].subarray(0, length));
      native.copyToChannel(data, ch);
    }
    return native;
  }

  return bufferLike as unknown as AudioBuffer;
}

/**
 * Stitches ONLY enabled (`enabled === true`) segments into a continuous gapless timeline
 * buffer while preserving exact sample-locked duration (zero A/V drift) and applying smooth
 * raised-cosine `12ms` micro-crossfades at every splice boundary and clip start/end.
 */
export function stitchSegmentsWithMicroCrossfades(
  sourceBuffer: AudioBufferLike,
  segments: RoughCutSegment[],
  crossfadeMs = DEFAULT_CROSSFADE_MS,
  sourceBuffersByClipId?: Record<string, AudioBufferLike>
): {
  channels: Float32Array[];
  sampleRate: number;
  length: number;
  durationSec: number;
  spliceOffsetsSamples: number[];
} {
  const sampleRate = Math.max(8000, Math.round(sourceBuffer.sampleRate || 48_000));
  const numSrcChannels = Math.max(1, sourceBuffer.numberOfChannels || 1);
  const hasStereoAny =
    numSrcChannels >= 2 ||
    Object.values(sourceBuffersByClipId || {}).some((b) => (b?.numberOfChannels || 1) >= 2);
  const outChannelCount = hasStereoAny ? 2 : 1;
  const safeCrossfadeMs = clamp(Number.isFinite(crossfadeMs) ? crossfadeMs : 12, 5, 25);
  const maxFadeSamples = Math.max(16, Math.round((safeCrossfadeMs / 1000) * sampleRate));

  const isMultiClip = hasMultiClipSegments(segments);
  const kept = (isMultiClip
    ? [...(segments || [])]
    : [...(segments || [])].sort((a, b) => a.startSec - b.startSec)
  ).filter((s) => s.enabled && Number.isFinite(s.startSec) && Number.isFinite(s.endSec) && s.endSec > s.startSec);

  const ranges: Array<{ segBuffer: AudioBufferLike; startSec: number; endSec: number; outFrames: number }> = [];
  let totalSamples = 0;

  for (const seg of kept) {
    const segBuffer =
      (seg.clipId && sourceBuffersByClipId?.[seg.clipId]) || sourceBuffer;
    const clampedStart = clamp(seg.startSec, 0, segBuffer.duration);
    const clampedEnd = clamp(seg.endSec, clampedStart, segBuffer.duration);
    const durSec = clampedEnd - clampedStart;
    const outFrames = Math.round(durSec * sampleRate);
    if (outFrames > 0) {
      ranges.push({ segBuffer, startSec: clampedStart, endSec: clampedEnd, outFrames });
      totalSamples += outFrames;
    }
  }

  if (totalSamples === 0) {
    return {
      channels: Array.from({ length: outChannelCount }, () => new Float32Array(0)),
      sampleRate,
      length: 0,
      durationSec: 0,
      spliceOffsetsSamples: [],
    };
  }

  const outChannels = Array.from(
    { length: outChannelCount },
    () => new Float32Array(totalSamples)
  );
  const spliceOffsetsSamples: number[] = [];

  let writeCursor = 0;
  for (let r = 0; r < ranges.length; r += 1) {
    const { segBuffer, startSec, outFrames } = ranges[r];
    const segRate = Math.max(8000, Math.round(segBuffer.sampleRate || sampleRate));
    const segChCount = Math.max(1, segBuffer.numberOfChannels || 1);
    const fadeLen = Math.min(maxFadeSamples, Math.floor(outFrames / 2));

    if (r > 0) {
      spliceOffsetsSamples.push(writeCursor);
    }

    for (let ch = 0; ch < outChannelCount; ch += 1) {
      const srcData = segBuffer.getChannelData(Math.min(ch, segChCount - 1));
      const dstData = outChannels[ch];

      if (segRate === sampleRate) {
        const startIdx = clamp(Math.round(startSec * sampleRate), 0, Math.max(0, srcData.length - 1));
        for (let i = 0; i < outFrames; i += 1) {
          let sample = srcData[Math.min(srcData.length - 1, startIdx + i)] ?? 0;
          if (fadeLen > 0 && i < fadeLen) {
            const phase = (i + 0.5) / fadeLen;
            sample *= 0.5 * (1 - Math.cos(Math.PI * phase));
          }
          if (fadeLen > 0 && i >= outFrames - fadeLen) {
            const rem = outFrames - 1 - i;
            const phase = (rem + 0.5) / fadeLen;
            sample *= 0.5 * (1 - Math.cos(Math.PI * phase));
          }
          dstData[writeCursor + i] = sample;
        }
      } else {
        for (let i = 0; i < outFrames; i += 1) {
          const srcPos = (startSec + i / sampleRate) * segRate;
          const idx0 = clamp(Math.floor(srcPos), 0, Math.max(0, srcData.length - 1));
          const idx1 = clamp(idx0 + 1, 0, Math.max(0, srcData.length - 1));
          const frac = srcPos - Math.floor(srcPos);
          let sample = (srcData[idx0] ?? 0) * (1 - frac) + (srcData[idx1] ?? 0) * frac;
          if (fadeLen > 0 && i < fadeLen) {
            const phase = (i + 0.5) / fadeLen;
            sample *= 0.5 * (1 - Math.cos(Math.PI * phase));
          }
          if (fadeLen > 0 && i >= outFrames - fadeLen) {
            const rem = outFrames - 1 - i;
            const phase = (rem + 0.5) / fadeLen;
            sample *= 0.5 * (1 - Math.cos(Math.PI * phase));
          }
          dstData[writeCursor + i] = sample;
        }
      }
    }

    writeCursor += outFrames;
  }

  return {
    channels: outChannels,
    sampleRate,
    length: totalSamples,
    durationSec: totalSamples / sampleRate,
    spliceOffsetsSamples,
  };
}

/**
 * Subtle downward noise-floor expander gently attenuating room hiss between spoken phrases
 * without chopping soft consonant attacks.
 */
export function applyGentleNoiseExpander(
  channels: Float32Array[],
  sampleRate: number
): Float32Array[] {
  if (channels.length === 0 || channels[0].length === 0) return channels;
  const len = channels[0].length;
  const out = channels.map((ch) => new Float32Array(ch));

  const thresholdDb = -46;
  const kneeDb = 6;
  const ratio = 1.8;
  const maxAttenuationGain = dbToLinear(-6.5);

  const attackCoeff = Math.exp(-1 / Math.max(1, 0.004 * sampleRate));
  const releaseCoeff = Math.exp(-1 / Math.max(1, 0.095 * sampleRate));

  let env = 0;
  for (let i = 0; i < len; i += 1) {
    let peak = 0;
    for (let ch = 0; ch < out.length; ch += 1) {
      const a = Math.abs(out[ch][i]);
      if (a > peak) peak = a;
    }

    if (peak > env) {
      env = attackCoeff * env + (1 - attackCoeff) * peak;
    } else {
      env = releaseCoeff * env + (1 - releaseCoeff) * peak;
    }

    const levelDb = linearToDb(env);
    let gain = 1.0;
    if (levelDb < thresholdDb + kneeDb / 2) {
      if (levelDb <= thresholdDb - kneeDb / 2) {
        const belowDb = thresholdDb - levelDb;
        const dropDb = belowDb * (1 - 1 / ratio);
        gain = Math.max(maxAttenuationGain, dbToLinear(-dropDb));
      } else {
        // Soft-knee transition
        const x = thresholdDb + kneeDb / 2 - levelDb;
        const belowDb = (x * x) / (2 * kneeDb);
        const dropDb = belowDb * (1 - 1 / ratio);
        gain = Math.max(maxAttenuationGain, dbToLinear(-dropDb));
      }
    }

    for (let ch = 0; ch < out.length; ch += 1) {
      out[ch][i] *= gain;
    }
  }

  return out;
}

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function runBiquad(samples: Float32Array, c: BiquadCoeffs): Float32Array {
  const out = new Float32Array(samples.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const x0 = samples[i];
    const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    out[i] = y0;
  }
  return out;
}

function buildBs1770KWeightingStages(sampleRate: number): [BiquadCoeffs, BiquadCoeffs] {
  const fs = Math.max(8000, sampleRate);

  // Stage 1: Head-effect high shelf (+3.9998 dB above 1681.97 Hz)
  const f1 = 1681.974450955533;
  const g1 = 3.999843853973347;
  const q1 = 0.7071752369554196;
  const vh = Math.pow(10, g1 / 20);
  const vb = Math.pow(vh, 0.4996667741545416);
  const k1 = Math.tan((Math.PI * Math.min(f1, fs * 0.45)) / fs);
  const k1Sq = k1 * k1;
  const a0_1 = 1 + k1 / q1 + k1Sq;
  const stage1: BiquadCoeffs = {
    b0: (vh + (vb * k1) / q1 + k1Sq) / a0_1,
    b1: (2 * (k1Sq - vh)) / a0_1,
    b2: (vh - (vb * k1) / q1 + k1Sq) / a0_1,
    a1: (2 * (k1Sq - 1)) / a0_1,
    a2: (1 - k1 / q1 + k1Sq) / a0_1,
  };

  // Stage 2: Revised Low-frequency B-weighting (RLB) high-pass (~38.14 Hz)
  const f2 = 38.13547087602444;
  const q2 = 0.5003270373238773;
  const k2 = Math.tan((Math.PI * Math.min(f2, fs * 0.45)) / fs);
  const k2Sq = k2 * k2;
  const a0_2 = 1 + k2 / q2 + k2Sq;
  const stage2: BiquadCoeffs = {
    b0: 1 / a0_2,
    b1: -2 / a0_2,
    b2: 1 / a0_2,
    a1: (2 * (k2Sq - 1)) / a0_2,
    a2: (1 - k2 / q2 + k2Sq) / a0_2,
  };

  return [stage1, stage2];
}

/**
 * ITU-R BS.1770-4 K-weighted integrated loudness estimator with 400ms overlapping blocks
 * and -70 LUFS absolute / -10 LU relative gating.
 */
export function measureIntegratedLufs(buffer: AudioBufferLike): number {
  const sampleRate = Math.max(8000, Math.round(buffer.sampleRate || 48_000));
  const length = buffer.length;
  const numChannels = Math.max(1, buffer.numberOfChannels || 1);
  if (length <= 0) return -70;

  const [stage1, stage2] = buildBs1770KWeightingStages(sampleRate);
  const weightedChannels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch += 1) {
    const raw = buffer.getChannelData(ch);
    const s1 = runBiquad(raw, stage1);
    const s2 = runBiquad(s1, stage2);
    weightedChannels.push(s2);
  }

  const blockSamples = Math.max(1, Math.round(0.4 * sampleRate));
  const stepSamples = Math.max(1, Math.round(0.1 * sampleRate));

  // If shorter than 400ms, compute single-block K-weighted loudness cleanly
  if (length < blockSamples) {
    let sumEnergy = 0;
    for (let ch = 0; ch < numChannels; ch += 1) {
      const d = weightedChannels[ch];
      let chSq = 0;
      for (let i = 0; i < length; i += 1) {
        chSq += d[i] * d[i];
      }
      sumEnergy += chSq / length;
    }
    if (sumEnergy <= 1e-12) return -70;
    return -0.691 + 10 * Math.log10(sumEnergy);
  }

  const blockEnergies: number[] = [];
  const blockLoudnesses: number[] = [];

  for (let start = 0; start + blockSamples <= length; start += stepSamples) {
    let totalBlockEnergy = 0;
    for (let ch = 0; ch < numChannels; ch += 1) {
      const d = weightedChannels[ch];
      let chSq = 0;
      for (let i = start; i < start + blockSamples; i += 1) {
        chSq += d[i] * d[i];
      }
      totalBlockEnergy += chSq / blockSamples;
    }
    const lufs = totalBlockEnergy > 1e-12 ? -0.691 + 10 * Math.log10(totalBlockEnergy) : -120;
    if (lufs > -70) {
      blockEnergies.push(totalBlockEnergy);
      blockLoudnesses.push(lufs);
    }
  }

  if (blockEnergies.length === 0) return -70;

  let ungatedMean = 0;
  for (let i = 0; i < blockEnergies.length; i += 1) {
    ungatedMean += blockEnergies[i];
  }
  ungatedMean /= blockEnergies.length;
  const ungatedLufs = -0.691 + 10 * Math.log10(Math.max(1e-12, ungatedMean));
  const relativeThreshold = ungatedLufs - 10;

  let gatedSum = 0;
  let gatedCount = 0;
  for (let i = 0; i < blockEnergies.length; i += 1) {
    if (blockLoudnesses[i] > relativeThreshold) {
      gatedSum += blockEnergies[i];
      gatedCount += 1;
    }
  }

  if (gatedCount === 0) return ungatedLufs;
  return -0.691 + 10 * Math.log10(Math.max(1e-12, gatedSum / gatedCount));
}

/**
 * Pure lookahead soft-knee brickwall peak limiter capped strictly at <= -1.5 dBTP (0.841).
 * Prevents AAC / Opus / TikTok / IG re-encoding inter-sample clipping while staying transparent.
 */
export function applyTruePeakLimiter(
  channels: Float32Array[],
  sampleRate: number,
  ceilingLinear = PEAK_CEILING_LINEAR
): { channels: Float32Array[]; peakLinear: number; peakDbTp: number } {
  const len = channels[0]?.length ?? 0;
  if (len === 0) {
    return {
      channels,
      peakLinear: 0,
      peakDbTp: -120,
    };
  }

  const out = channels.map((ch) => new Float32Array(ch));
  const lookaheadSamples = Math.max(1, Math.round(0.004 * sampleRate));
  const attackCoeff = Math.exp(-1 / Math.max(1, 0.0005 * sampleRate));
  const releaseCoeff = Math.exp(-1 / Math.max(1, 0.055 * sampleRate));

  // Compute local lookahead peak envelope (with 2x midpoint linear-interp oversample check)
  const desiredGain = new Float32Array(len);
  for (let i = 0; i < len; i += 1) {
    const winEnd = Math.min(len - 1, i + lookaheadSamples);
    let winPeak = 0;
    for (let j = i; j <= winEnd; j += 1) {
      for (let ch = 0; ch < out.length; ch += 1) {
        const s = Math.abs(out[ch][j]);
        if (s > winPeak) winPeak = s;
        if (j + 1 < len) {
          const mid = Math.abs(0.5 * (out[ch][j] + out[ch][j + 1]));
          if (mid > winPeak) winPeak = mid;
        }
      }
    }
    desiredGain[i] = winPeak > ceilingLinear ? ceilingLinear / winPeak : 1.0;
  }

  let envGain = 1.0;
  let measuredPeak = 0;
  for (let i = 0; i < len; i += 1) {
    const target = desiredGain[i];
    if (target < envGain) {
      envGain = attackCoeff * envGain + (1 - attackCoeff) * target;
    } else {
      envGain = releaseCoeff * envGain + (1 - releaseCoeff) * target;
    }
    const effectiveGain = Math.min(envGain, target);

    for (let ch = 0; ch < out.length; ch += 1) {
      let val = out[ch][i] * effectiveGain;
      if (val > ceilingLinear) val = ceilingLinear;
      else if (val < -ceilingLinear) val = -ceilingLinear;
      out[ch][i] = val;
      const absVal = Math.abs(val);
      if (absVal > measuredPeak) measuredPeak = absVal;
    }
  }

  return {
    channels: out,
    peakLinear: measuredPeak,
    peakDbTp: linearToDb(measuredPeak),
  };
}

function buildHighPassBiquad(freqHz: number, q: number, fs: number): BiquadCoeffs {
  const w0 = (2 * Math.PI * Math.min(freqHz, fs * 0.45)) / fs;
  const cosw0 = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  return {
    b0: (1 + cosw0) / 2 / a0,
    b1: -(1 + cosw0) / a0,
    b2: (1 + cosw0) / 2 / a0,
    a1: (-2 * cosw0) / a0,
    a2: (1 - alpha) / a0,
  };
}

function buildPeakingEqBiquad(freqHz: number, q: number, gainDb: number, fs: number): BiquadCoeffs {
  const a = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * Math.min(freqHz, fs * 0.45)) / fs;
  const cosw0 = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha / a;
  return {
    b0: (1 + alpha * a) / a0,
    b1: (-2 * cosw0) / a0,
    b2: (1 - alpha * a) / a0,
    a1: (-2 * cosw0) / a0,
    a2: (1 - alpha / a) / a0,
  };
}

/**
 * Pure TypeScript fallback of the Voice Polish DSP chain when running in headless Node tests
 * without browser `OfflineAudioContext`.
 */
function applyVoicePolishPureFallback(
  channels: Float32Array[],
  sampleRate: number,
  preset: VoicePolishPreset
): Float32Array[] {
  const cfg = VOICE_POLISH_PRESETS.find((p) => p.id === preset) ?? VOICE_POLISH_PRESETS[0];
  if (preset === 'off') return channels;

  const hpf = buildHighPassBiquad(cfg.highPassHz, 0.7, sampleRate);
  const mud = buildPeakingEqBiquad(250, 1.1, cfg.lowMidCutDb, sampleRate);
  const pres = buildPeakingEqBiquad(3500, 1.0, cfg.presenceBoostDb, sampleRate);

  const eqChannels = channels.map((ch) => {
    const s1 = runBiquad(ch, hpf);
    const s2 = runBiquad(s1, mud);
    return runBiquad(s2, pres);
  });

  // Gentle soft-knee vocal compressor matching DynamicsCompressorNode settings
  const len = eqChannels[0]?.length ?? 0;
  const threshDb = cfg.compressorThresholdDb;
  const ratio = cfg.compressorRatio;
  const atk = Math.exp(-1 / Math.max(1, 0.004 * sampleRate));
  const rel = Math.exp(-1 / Math.max(1, 0.16 * sampleRate));
  let env = 0;

  for (let i = 0; i < len; i += 1) {
    let peak = 0;
    for (let ch = 0; ch < eqChannels.length; ch += 1) {
      const a = Math.abs(eqChannels[ch][i]);
      if (a > peak) peak = a;
    }
    env = peak > env ? atk * env + (1 - atk) * peak : rel * env + (1 - rel) * peak;
    const db = linearToDb(env);
    let compGain = 1.0;
    if (db > threshDb) {
      const overDb = db - threshDb;
      const targetDb = threshDb + overDb / ratio;
      compGain = dbToLinear(targetDb - db);
    }
    const finalGain = compGain * cfg.makeupGain;
    for (let ch = 0; ch < eqChannels.length; ch += 1) {
      eqChannels[ch][i] *= finalGain;
    }
  }

  return eqChannels;
}

/**
 * Renders the stitched vocal track through `OfflineAudioContext` with the chosen
 * Voice Polish DSP chain (`80Hz` rumble cut, noise-floor downward expander, `250Hz` mud trim,
 * `3.5kHz` presence boost, and `DynamicsCompressorNode` leveling).
 */
async function renderVoicePolishOffline(
  channels: Float32Array[],
  srcSampleRate: number,
  targetSampleRate: number,
  voicePreset: VoicePolishPreset
): Promise<{ channels: Float32Array[]; sampleRate: number }> {
  const length = channels[0]?.length ?? 0;
  if (length === 0) {
    return {
      channels: [new Float32Array(0), new Float32Array(0)],
      sampleRate: targetSampleRate,
    };
  }

  // Always normalize to stereo for consistent AAC / Opus / WAV mastering
  const stereoChannels: [Float32Array, Float32Array] = [
    new Float32Array(channels[0]),
    new Float32Array(channels[1] ?? channels[0]),
  ];

  // Subtle noise-floor downward expander before EQ/compression when Voice Polish is active
  const preCleaned =
    voicePreset === 'off'
      ? stereoChannels
      : applyGentleNoiseExpander(stereoChannels, srcSampleRate);

  const cfg = VOICE_POLISH_PRESETS.find((p) => p.id === voicePreset) ?? VOICE_POLISH_PRESETS[0];

  if (typeof OfflineAudioContext !== 'undefined') {
    const durationSec = length / srcSampleRate;
    const targetFrames = Math.max(1, Math.round(durationSec * targetSampleRate));
    const offline = new OfflineAudioContext(2, targetFrames, targetSampleRate);

    const inputBuffer = offline.createBuffer(2, length, srcSampleRate);
    inputBuffer.copyToChannel(new Float32Array(preCleaned[0]), 0);
    inputBuffer.copyToChannel(new Float32Array(preCleaned[1] ?? preCleaned[0]), 1);

    const srcNode = offline.createBufferSource();
    srcNode.buffer = inputBuffer;

    if (voicePreset === 'off') {
      srcNode.connect(offline.destination);
    } else {
      const highPass = offline.createBiquadFilter();
      highPass.type = 'highpass';
      highPass.frequency.value = cfg.highPassHz;
      highPass.Q.value = 0.7;

      const lowMidCut = offline.createBiquadFilter();
      lowMidCut.type = 'peaking';
      lowMidCut.frequency.value = 250;
      lowMidCut.Q.value = 1.1;
      lowMidCut.gain.value = cfg.lowMidCutDb;

      const presenceBoost = offline.createBiquadFilter();
      presenceBoost.type = 'peaking';
      presenceBoost.frequency.value = 3500;
      presenceBoost.Q.value = 1.0;
      presenceBoost.gain.value = cfg.presenceBoostDb;

      const compressor = offline.createDynamicsCompressor();
      compressor.threshold.value = cfg.compressorThresholdDb;
      compressor.knee.value = voicePreset === 'broadcast' ? 10 : 12;
      compressor.ratio.value = cfg.compressorRatio;
      compressor.attack.value = voicePreset === 'broadcast' ? 0.003 : 0.004;
      compressor.release.value = voicePreset === 'broadcast' ? 0.14 : 0.16;

      const makeup = offline.createGain();
      makeup.gain.value = cfg.makeupGain;

      srcNode.connect(highPass);
      highPass.connect(lowMidCut);
      lowMidCut.connect(presenceBoost);
      presenceBoost.connect(compressor);
      compressor.connect(makeup);
      makeup.connect(offline.destination);
    }

    srcNode.start(0);
    const rendered = await offline.startRendering();
    return {
      channels: [
        new Float32Array(rendered.getChannelData(0)),
        new Float32Array(rendered.getChannelData(1)),
      ],
      sampleRate: rendered.sampleRate,
    };
  }

  // Headless Node fallback for deterministic unit tests
  const processed = applyVoicePolishPureFallback(preCleaned, srcSampleRate, voicePreset);
  return {
    channels: processed,
    sampleRate: srcSampleRate,
  };
}

function renderTrimmedLoopedMusicChannels(
  musicBuffer: AudioBufferLike,
  targetFrames: number,
  targetSampleRate: number,
  startOffsetSec = 0
): [Float32Array, Float32Array] {
  const srcRate = Math.max(8000, Math.round(musicBuffer.sampleRate || targetSampleRate));
  const srcFrames = Math.max(1, musicBuffer.length);
  const srcChCount = Math.max(1, musicBuffer.numberOfChannels || 1);
  const leftSrc = musicBuffer.getChannelData(0);
  const rightSrc = musicBuffer.getChannelData(srcChCount > 1 ? 1 : 0);

  const safeOffsetSec = Math.max(0, Number.isFinite(startOffsetSec) ? startOffsetSec : 0);
  const startSrcSample = Math.floor(safeOffsetSec * srcRate) % srcFrames;
  const ratio = srcRate / targetSampleRate;
  const fadeOutSamples = Math.min(Math.round(0.25 * targetSampleRate), Math.floor(targetFrames / 4));

  const outL = new Float32Array(targetFrames);
  const outR = new Float32Array(targetFrames);

  for (let i = 0; i < targetFrames; i += 1) {
    const srcPos = (startSrcSample + i * ratio) % srcFrames;
    const idx0 = Math.floor(srcPos) % srcFrames;
    const idx1 = (idx0 + 1) % srcFrames;
    const frac = srcPos - Math.floor(srcPos);

    let sL = (leftSrc[idx0] ?? 0) * (1 - frac) + (leftSrc[idx1] ?? 0) * frac;
    let sR = (rightSrc[idx0] ?? 0) * (1 - frac) + (rightSrc[idx1] ?? 0) * frac;

    // Gentle 250ms tail fade so exported video/wav never cuts off music abruptly
    if (fadeOutSamples > 0 && i >= targetFrames - fadeOutSamples) {
      const rem = targetFrames - 1 - i;
      const ramp = rem / fadeOutSamples;
      sL *= ramp;
      sR *= ramp;
    }

    outL[i] = sL;
    outR[i] = sR;
  }

  return [outL, outR];
}

/**
 * Full offline Studio Audio Mastering pipeline:
 * 1. Gapless segment stitching with 12ms raised-cosine micro-crossfades (single or multi-clip)
 * 2. Offline Voice Polish DSP + gentle noise-floor downward expander
 * 3. Optional Auto-Ducked Music / SFX lane mixed cleanly underneath voice
 * 4. ITU-R BS.1770 K-weighted -14.0 LUFS loudness normalization (gain clamped [-12, +18 dB])
 * 5. -1.5 dBTP (0.841 linear) lookahead brickwall peak limiter
 */
export async function masterRoughCutAudio(
  opts: MasterRoughCutAudioOptions
): Promise<MasterRoughCutAudioResult> {
  const {
    sourceBuffer,
    sourceBuffersByClipId,
    segments,
    voicePreset,
    normalizeTo14Lufs = true,
    crossfadeMs = DEFAULT_CROSSFADE_MS,
    targetSampleRate = 48_000,
    musicMix,
    sfxCues,
  } = opts;

  const stitched = stitchSegmentsWithMicroCrossfades(
    sourceBuffer,
    segments,
    crossfadeMs,
    sourceBuffersByClipId
  );
  if (stitched.length === 0) {
    throw new Error('Enable at least one timeline segment before mastering audio.');
  }

  const stitchedBuffer = createAudioBufferLike(stitched.channels, stitched.sampleRate);
  const inputLufs = measureIntegratedLufs(stitchedBuffer);

  const polished = await renderVoicePolishOffline(
    stitched.channels,
    stitched.sampleRate,
    targetSampleRate,
    voicePreset
  );

  // Mix optional auto-ducked music / SFX bed cleanly under polished dialogue before final -14 LUFS & -1.5 dBTP
  let preNormChannels = polished.channels;
  if (musicMix && musicMix.enabled && musicMix.buffer && musicMix.buffer.length > 0) {
    const outFrames = polished.channels[0]?.length ?? 0;
    const outDurSec = outFrames / polished.sampleRate;
    const envelope =
      musicMix.envelopePoints && musicMix.envelopePoints.length > 0
        ? musicMix.envelopePoints
        : buildAutoDuckingEnvelope({
            editedDurationSec: outDurSec,
            speechWindows: extractSpeechWindowsFromEditedSegments(segments),
            baseVolumeDb: musicMix.baseVolumeDb,
            duckedVolumeDb: musicMix.duckedVolumeDb,
            enabled: musicMix.duckingEnabled,
          });

    const [musicL, musicR] = renderTrimmedLoopedMusicChannels(
      musicMix.buffer,
      outFrames,
      polished.sampleRate,
      musicMix.startOffsetSec ?? 0
    );
    const duckedL = applyDuckingEnvelopeToBuffer(musicL, polished.sampleRate, envelope);
    const duckedR = applyDuckingEnvelopeToBuffer(musicR, polished.sampleRate, envelope);

    const mixedL = new Float32Array(outFrames);
    const mixedR = new Float32Array(outFrames);
    const voiceL = polished.channels[0];
    const voiceR = polished.channels[1] ?? polished.channels[0];
    for (let i = 0; i < outFrames; i += 1) {
      mixedL[i] = (voiceL[i] ?? 0) + (duckedL[i] ?? 0);
      mixedR[i] = (voiceR[i] ?? 0) + (duckedR[i] ?? 0);
    }
    preNormChannels = [mixedL, mixedR];
  }

  // Layer independent SFX cues cleanly on top of voice + music bed before final loudness & peak limiter
  if (Array.isArray(sfxCues) && sfxCues.some((c) => c && c.enabled)) {
    const chL = preNormChannels[0];
    const chR = preNormChannels[1] ?? preNormChannels[0];
    preNormChannels = mixSfxCuesIntoStereoChannels(chL, chR, polished.sampleRate, sfxCues);
  }

  const polishedBuffer = createAudioBufferLike(preNormChannels, polished.sampleRate);
  const preNormLufs = measureIntegratedLufs(polishedBuffer);

  let appliedGainDb = 0;
  let workingChannels = preNormChannels;

  if (normalizeTo14Lufs && preNormLufs > -65) {
    appliedGainDb = clamp(
      TARGET_INTEGRATED_LUFS - preNormLufs,
      MIN_GAIN_CLAMP_DB,
      MAX_GAIN_CLAMP_DB
    );
    const gainLin = dbToLinear(appliedGainDb);
    workingChannels = workingChannels.map((ch) => {
      const scaled = new Float32Array(ch.length);
      for (let i = 0; i < ch.length; i += 1) {
        scaled[i] = ch[i] * gainLin;
      }
      return scaled;
    });
  }

  // Always apply the -1.5 dBTP protective peak limiter when normalizing OR when Voice Polish is ON
  // so loud speech spikes never clip social platform AAC re-encoders
  let peakLinear = 0;
  let peakDbTp = -120;
  if (normalizeTo14Lufs || voicePreset !== 'off') {
    const limited = applyTruePeakLimiter(workingChannels, polished.sampleRate, PEAK_CEILING_LINEAR);
    workingChannels = limited.channels;
    peakLinear = limited.peakLinear;
    peakDbTp = limited.peakDbTp;
  } else {
    for (const ch of workingChannels) {
      for (let i = 0; i < ch.length; i += 1) {
        const a = Math.abs(ch[i]);
        if (a > peakLinear) peakLinear = a;
      }
    }
    peakDbTp = linearToDb(peakLinear);
  }

  const masteredLike = createAudioBufferLike(workingChannels, polished.sampleRate);
  const outputLufs = measureIntegratedLufs(masteredLike);

  // Materialize a genuine WebAudio AudioBuffer in browsers so Mediabunny AudioBufferSource accepts it cleanly
  const masteredBuffer =
    typeof OfflineAudioContext !== 'undefined' || typeof AudioBuffer !== 'undefined'
      ? (toNativeAudioBuffer(masteredLike) as unknown as AudioBufferLike)
      : masteredLike;

  return {
    masteredBuffer,
    inputLufs: Number(inputLufs.toFixed(1)),
    outputLufs: Number(outputLufs.toFixed(1)),
    peakDbTp: Number(peakDbTp.toFixed(2)),
    peakLinear,
    appliedGainDb: Number(appliedGainDb.toFixed(2)),
    durationSec: masteredBuffer.duration,
  };
}

/**
 * Pure 16-bit Stereo RIFF WAVE encoder testable in both Node and browser environments.
 */
export function encodeStereoPcmWavBytes(buffer: AudioBufferLike): Uint8Array {
  const sampleRate = Math.max(8000, Math.round(buffer.sampleRate || 48_000));
  const numFrames = buffer.length;
  const numChannels = 2;
  const left = buffer.getChannelData(0);
  const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;

  const dataByteLength = numFrames * numChannels * 2;
  const totalBytes = 44 + dataByteLength;
  const arrayBuf = new ArrayBuffer(totalBytes);
  const view = new DataView(arrayBuf);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (let i = 0; i < numFrames; i += 1) {
    const l = clamp(left[i] ?? 0, -1, 1);
    const r = clamp(right[i] ?? 0, -1, 1);
    view.setInt16(offset, l < 0 ? l * 0x8000 : l * 0x7fff, true);
    view.setInt16(offset + 2, r < 0 ? r * 0x8000 : r * 0x7fff, true);
    offset += 4;
  }

  return new Uint8Array(arrayBuf);
}

/**
 * Encodes a mastered AudioBuffer into a ready-to-download stereo 16-bit WAV Blob.
 */
export function encodeStereoWavBlob(masteredBuffer: AudioBufferLike): Blob {
  const bytes = encodeStereoPcmWavBytes(masteredBuffer);
  return new Blob([bytes.buffer as ArrayBuffer], { type: 'audio/wav' });
}
