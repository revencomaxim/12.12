import type { RoughCutSegment } from './audioSilenceAnalyzer';

export type SfxCueKind = 'whoosh' | 'riser' | 'pop' | 'hit' | 'chime';

export interface RoughCutSfxCue {
  id: string;
  kind: SfxCueKind;
  label: string;
  /** Edited-timeline timestamp in seconds where the SFX triggers */
  timeSec: number;
  durationSec: number;
  /** Relative gain in dB (-24..0), default -8 */
  volumeDb: number;
  enabled: boolean;
}

export interface SfxCuePresetMeta {
  kind: SfxCueKind;
  label: string;
  shortLabel: string;
  defaultDurationSec: number;
  defaultVolumeDb: number;
  description: string;
}

export const SFX_CUE_PRESETS: readonly SfxCuePresetMeta[] = [
  {
    kind: 'whoosh',
    label: 'Cut Whoosh',
    shortLabel: 'Whoosh',
    defaultDurationSec: 0.34,
    defaultVolumeDb: -9,
    description: 'Airy swept transition for jump cuts and B-roll entries',
  },
  {
    kind: 'riser',
    label: 'Hook Riser',
    shortLabel: 'Riser',
    defaultDurationSec: 0.65,
    defaultVolumeDb: -10,
    description: 'Upward tension swell for opening hooks and key reveals',
  },
  {
    kind: 'pop',
    label: 'Caption Pop',
    shortLabel: 'Pop',
    defaultDurationSec: 0.14,
    defaultVolumeDb: -7,
    description: 'Crisp tactile pop for on-screen text and bullet callouts',
  },
  {
    kind: 'hit',
    label: 'Sub Impact Hit',
    shortLabel: 'Hit',
    defaultDurationSec: 0.42,
    defaultVolumeDb: -8,
    description: 'Deep cinematic punch for punch-in zooms and twists',
  },
  {
    kind: 'chime',
    label: 'Payoff Chime',
    shortLabel: 'Chime',
    defaultDurationSec: 0.55,
    defaultVolumeDb: -11,
    description: 'Warm tonal accent for final takeaways and CTA moments',
  },
];

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function dbToLinear(db: number): number {
  return Math.pow(10, clamp(db, -36, 0) / 20);
}

export function getSfxPresetMeta(kind: SfxCueKind): SfxCuePresetMeta {
  return SFX_CUE_PRESETS.find((p) => p.kind === kind) ?? SFX_CUE_PRESETS[0];
}

export function createSfxCue(
  kind: SfxCueKind,
  timeSec: number,
  indexSuffix?: number
): RoughCutSfxCue {
  const meta = getSfxPresetMeta(kind);
  const roundedTime = Math.max(0, Math.round((Number.isFinite(timeSec) ? timeSec : 0) * 100) / 100);
  return {
    id: `sfx-${kind}-${Math.round(roundedTime * 100)}-${indexSuffix ?? Math.floor(Math.random() * 900 + 100)}`,
    kind,
    label: meta.label,
    timeSec: roundedTime,
    durationSec: meta.defaultDurationSec,
    volumeDb: meta.defaultVolumeDb,
    enabled: true,
  };
}

/**
 * Automatically places clean, non-cluttered SFX cues on the edited timeline:
 * - Hook Riser at 0.08s
 * - Cut Whoosh on jump-cut boundaries (spaced at least 1.6s apart, max 6 whooshes)
 * - Payoff Chime near 82% of the edited duration
 */
export function autoSuggestSfxCuesForTimeline(
  segments: RoughCutSegment[],
  totalEditedSec: number
): RoughCutSfxCue[] {
  const safeTotal = Math.max(0, Number.isFinite(totalEditedSec) ? totalEditedSec : 0);
  const enabledSegs = (segments || []).filter((s) => s.enabled && s.endSec > s.startSec);
  if (safeTotal <= 0.3 && enabledSegs.length === 0) return [];

  const cues: RoughCutSfxCue[] = [];
  cues.push(createSfxCue('riser', 0.05, 1));

  let cursor = 0;
  let lastWhooshAt = -99;
  let whooshCount = 0;

  for (let i = 0; i < enabledSegs.length; i += 1) {
    const seg = enabledSegs[i];
    const dur = Math.max(0, seg.endSec - seg.startSec);
    if (i > 0 && whooshCount < 6 && cursor - lastWhooshAt >= 1.6) {
      cues.push(createSfxCue('whoosh', Math.max(0.2, cursor - 0.12), i + 10));
      lastWhooshAt = cursor;
      whooshCount += 1;
    }
    cursor += dur;
  }

  const effectiveEnd = safeTotal > 0 ? safeTotal : cursor;
  if (effectiveEnd >= 3.5) {
    const midPoint = Math.round(effectiveEnd * 0.45 * 100) / 100;
    if (Math.abs(midPoint - lastWhooshAt) >= 0.8) {
      cues.push(createSfxCue('pop', midPoint, 40));
    }
    cues.push(createSfxCue('chime', Math.max(1.2, Math.round((effectiveEnd - 1.1) * 100) / 100), 50));
  }

  return cues.sort((a, b) => a.timeSec - b.timeSec);
}

/**
 * Deterministic procedural PCM synthesizer for studio SFX cues.
 * Runs identically in both Node unit tests and Browser Web Audio API without external network dependencies.
 */
export function synthesizeSfxCueSamples(
  kind: SfxCueKind,
  sampleRate = 48_000,
  durationSec?: number
): Float32Array {
  const meta = getSfxPresetMeta(kind);
  const safeRate = Math.max(8000, Math.round(sampleRate || 48_000));
  const dur = clamp(durationSec ?? meta.defaultDurationSec, 0.06, 2.5);
  const length = Math.max(1, Math.round(dur * safeRate));
  const out = new Float32Array(length);

  // Deterministic pseudo-random generator (LCG) for repeatable noise sculpting
  let seed = 1337 + kind.charCodeAt(0) * 97;
  const nextNoise = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  let lpState = 0;
  let hpPrevIn = 0;
  let hpPrevOut = 0;
  let phase = 0;

  for (let i = 0; i < length; i += 1) {
    const t = i / safeRate;
    const progress = i / Math.max(1, length - 1);

    if (kind === 'whoosh') {
      // Band-swept airy noise envelope peaking at 45%
      const env = Math.sin(Math.PI * Math.pow(progress, 0.85));
      const n = nextNoise();
      const cutoff = 0.04 + 0.36 * Math.sin(Math.PI * progress);
      lpState += cutoff * (n - lpState);
      const hp = lpState - hpPrevIn + 0.92 * hpPrevOut;
      hpPrevIn = lpState;
      hpPrevOut = hp;
      out[i] = clamp(hp * env * 0.72, -0.95, 0.95);
    } else if (kind === 'riser') {
      // Smooth upward pitch sweep + filtered air swell
      const env = Math.pow(progress, 1.35) * (progress > 0.9 ? (1 - progress) / 0.1 : 1);
      const freq = 180 + Math.pow(progress, 2.1) * 980;
      phase += (2 * Math.PI * freq) / safeRate;
      const tone = 0.55 * Math.sin(phase) + 0.25 * Math.sin(phase * 2);
      const n = nextNoise();
      lpState += (0.05 + 0.3 * progress) * (n - lpState);
      out[i] = clamp((tone * 0.65 + lpState * 0.45) * env * 0.7, -0.95, 0.95);
    } else if (kind === 'pop') {
      // Tactile fast pitch-drop bubble pop
      const env = Math.exp(-t * 28) * Math.min(1, t / 0.004);
      const freq = 620 * Math.exp(-t * 24) + 160;
      phase += (2 * Math.PI * freq) / safeRate;
      out[i] = clamp(Math.sin(phase) * env * 0.82, -0.95, 0.95);
    } else if (kind === 'hit') {
      // Punchy sub-bass drop + brief transient snap
      const subEnv = Math.exp(-t * 7.5) * Math.min(1, t / 0.003);
      const freq = 130 * Math.exp(-t * 9.5) + 46;
      phase += (2 * Math.PI * freq) / safeRate;
      const snap = t < 0.018 ? nextNoise() * (1 - t / 0.018) * 0.45 : 0;
      out[i] = clamp((Math.sin(phase) * 0.85 * subEnv + snap) * 0.85, -0.95, 0.95);
    } else {
      // Warm harmonic chime triad (C6 + G6 + E7 shimmer)
      const env = Math.exp(-t * 5.2) * Math.min(1, t / 0.008);
      const s =
        0.52 * Math.sin(2 * Math.PI * 1046.5 * t) +
        0.28 * Math.sin(2 * Math.PI * 1567.98 * t) +
        0.16 * Math.sin(2 * Math.PI * 2093.0 * t);
      out[i] = clamp(s * env * 0.65, -0.95, 0.95);
    }
  }

  return out;
}

/**
 * Mixes all enabled SFX cues onto stereo timeline buffers at their exact timestamps
 * without disturbing or replacing the background music lane.
 */
export function mixSfxCuesIntoStereoChannels(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  sfxCues: RoughCutSfxCue[]
): [Float32Array, Float32Array] {
  const outL = new Float32Array(left);
  const outR = new Float32Array(right);
  const activeCues = (sfxCues || []).filter(
    (c) => c && c.enabled && Number.isFinite(c.timeSec) && c.timeSec >= 0
  );
  if (activeCues.length === 0 || outL.length === 0) {
    return [outL, outR];
  }

  for (const cue of activeCues) {
    const startSample = Math.round(cue.timeSec * sampleRate);
    if (startSample >= outL.length) continue;
    const samples = synthesizeSfxCueSamples(cue.kind, sampleRate, cue.durationSec);
    const gain = dbToLinear(cue.volumeDb);

    for (let i = 0; i < samples.length; i += 1) {
      const idx = startSample + i;
      if (idx >= outL.length) break;
      const val = samples[i] * gain;
      outL[idx] += val;
      outR[idx] += val;
    }
  }

  return [outL, outR];
}

/**
 * Plays an immediate one-shot Web Audio audition of an SFX cue in the browser.
 */
export function playSfxCueAudition(kind: SfxCueKind, volumeDb = -8): void {
  if (typeof window === 'undefined') return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;

  try {
    const ctx = new AudioCtx();
    const samples = synthesizeSfxCueSamples(kind, ctx.sampleRate);
    const buf = ctx.createBuffer(1, samples.length, ctx.sampleRate);
    buf.copyToChannel(new Float32Array(samples), 0);

    const src = ctx.createBufferSource();
    src.buffer = buf;

    const gainNode = ctx.createGain();
    gainNode.gain.value = dbToLinear(volumeDb);

    src.connect(gainNode);
    gainNode.connect(ctx.destination);
    src.onended = () => {
      void ctx.close().catch(() => {});
    };
    src.start(0);
  } catch {
    // Ignore autoplay-blocked audio context cleanly
  }
}

export function sanitizeSfxCues(raw: unknown): RoughCutSfxCue[] {
  if (!Array.isArray(raw)) return [];
  const validKinds = new Set<SfxCueKind>(['whoosh', 'riser', 'pop', 'hit', 'chime']);
  return raw
    .slice(0, 24)
    .map((item, idx): RoughCutSfxCue | null => {
      if (!item || typeof item !== 'object') return null;
      const rec = item as Record<string, unknown>;
      const kind: SfxCueKind = validKinds.has(rec.kind as SfxCueKind)
        ? (rec.kind as SfxCueKind)
        : 'whoosh';
      const meta = getSfxPresetMeta(kind);
      const timeSec = Math.max(0, Math.round((Number(rec.timeSec) || 0) * 100) / 100);
      const durationSec = clamp(
        Number(rec.durationSec) || meta.defaultDurationSec,
        0.08,
        2.5
      );
      const volumeDb = clamp(
        Number.isFinite(Number(rec.volumeDb)) ? Number(rec.volumeDb) : meta.defaultVolumeDb,
        -24,
        0
      );
      return {
        id:
          typeof rec.id === 'string' && rec.id.trim()
            ? rec.id.trim().slice(0, 48)
            : `sfx-${kind}-${idx}`,
        kind,
        label:
          typeof rec.label === 'string' && rec.label.trim()
            ? rec.label.trim().slice(0, 40)
            : meta.label,
        timeSec,
        durationSec,
        volumeDb,
        enabled: rec.enabled !== false,
      };
    })
    .filter((c): c is RoughCutSfxCue => Boolean(c))
    .sort((a, b) => a.timeSec - b.timeSec);
}
