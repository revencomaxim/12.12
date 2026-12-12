import { MusicTrackRecord } from '../types/script';

export type SoundStemMode = 'full' | 'riser' | 'subdrop' | 'ambient';

export interface BeatGridAnalysis {
  bpm: number;
  durationSec: number;
  beatTimesSec: number[];
  dropTimeSec: number;
  energyBars: number[]; // 40 normalized bars 0..100
}

export function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Encodes stereo/mono Float32 PCM buffers into a standard 16-bit PCM RIFF WAV ArrayBuffer.
 */
export function encodeWavFromPcm(
  channels: Float32Array[],
  sampleRate: number
): ArrayBuffer {
  const numChannels = Math.max(1, channels.length);
  const length = channels[0]?.length || 0;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataByteLength = length * blockAlign;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // 16-bit
  writeString(36, 'data');
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (let i = 0; i < length; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i] || 0));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return buffer;
}

/**
 * Pure procedural multi-stem cinematic audio synthesizer (no DOM/WebAudio dependency required for WAV buffer creation).
 * Produces rich stereo audio: warm detuned pad chords, sub-bass pulse, 808 kick, snare/rimshot, hi-hat groove,
 * cinematic riser sweep, and sub-drop impact synchronized to the track's BPM and chord blueprint.
 */
export function synthesizeCinematicTrackPcm(
  track: Pick<MusicTrackRecord, 'mood' | 'blueprint'>,
  stemMode: SoundStemMode = 'full',
  sampleRate = 24000
): { left: Float32Array; right: Float32Array; beatGrid: BeatGridAnalysis } {
  const bpm = Math.max(70, Math.min(160, track.blueprint?.bpm || 108));
  const durationSec =
    stemMode === 'riser'
      ? 4
      : stemMode === 'subdrop'
        ? 3
        : Math.max(8, Math.min(32, track.blueprint?.durationSeconds || 16));
  const totalSamples = Math.floor(durationSec * sampleRate);
  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);

  const chords =
    track.blueprint?.synthChordMidi && track.blueprint.synthChordMidi.length > 0
      ? track.blueprint.synthChordMidi
      : [
          [50, 57, 62],
          [48, 55, 60],
          [46, 53, 58],
          [45, 52, 57],
        ];

  const beatSec = 60 / bpm;
  const barSec = beatSec * 4;
  const dropTimeSec =
    stemMode === 'subdrop'
      ? 0.05
      : Number(Math.min(durationSec - 2, barSec * 2).toFixed(2));

  // Deterministic noise generator for snare, hi-hat, and cinematic riser air
  let noiseSeed = 4242;
  const nextNoise = () => {
    noiseSeed = (noiseSeed * 16807) % 2147483647;
    return ((noiseSeed - 1) / 2147483646) * 2 - 1;
  };

  let lpStateL = 0;
  let lpStateR = 0;

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const beatPos = t / beatSec;
    const barIdx = Math.floor(t / barSec) % chords.length;
    const beatInBar = beatPos % 4;
    const fracBeat = beatPos % 1;
    const chord = chords[barIdx];

    let sigL = 0;
    let sigR = 0;

    // 1. Warm detuned analog pad + stereo width
    if (stemMode === 'full' || stemMode === 'ambient') {
      const barFrac = (t % barSec) / barSec;
      const padEnv = Math.min(1, barFrac * 5) * Math.min(1, (1 - barFrac) * 6 + 0.25);
      // Gentle sidechain pump on beat hits after drop
      const sidechain =
        stemMode === 'full' && t >= dropTimeSec
          ? 0.45 + 0.55 * Math.min(1, fracBeat * 2.4)
          : 1.0;

      for (let n = 0; n < chord.length; n++) {
        const f = midiToFrequency(chord[n]);
        const padL = Math.sin(2 * Math.PI * f * t) * 0.55 + Math.sin(2 * Math.PI * (f * 1.003) * t) * 0.45;
        const padR = Math.sin(2 * Math.PI * f * t + 0.4) * 0.55 + Math.sin(2 * Math.PI * (f * 0.997) * t) * 0.45;
        sigL += padL * 0.11 * padEnv * sidechain;
        sigR += padR * 0.11 * padEnv * sidechain;
      }

      // Subtle dark arpeggio pulse on eighth notes
      const arpNote = chord[Math.floor(beatPos * 2) % chord.length] + 12;
      const arpFrac = (beatPos * 2) % 1;
      const arpEnv = Math.exp(-arpFrac * 7.5);
      const arpFreq = midiToFrequency(arpNote);
      const arpSig = Math.sin(2 * Math.PI * arpFreq * t) * 0.08 * arpEnv;
      const pan = Math.sin(beatPos * 1.2) * 0.4;
      sigL += arpSig * (1 - pan);
      sigR += arpSig * (1 + pan);

      // Deep sub-bass foundation
      const rootFreq = midiToFrequency(chord[0] - 12);
      const subSig = Math.sin(2 * Math.PI * rootFreq * t) * 0.22 * sidechain;
      sigL += subSig;
      sigR += subSig;
    }

    // 2. Percussion (Kick on 0 & 2, Rimshot/Snare on 1 & 3, Crisp 16th Hats)
    if (stemMode === 'full') {
      const postDrop = t >= dropTimeSec;
      const kickActive = postDrop ? (beatInBar < 0.4 || (beatInBar >= 2 && beatInBar < 2.4)) : beatInBar < 0.4;
      if (kickActive) {
        const kT = beatInBar >= 2 ? (beatInBar - 2) * beatSec : beatInBar * beatSec;
        if (kT < 0.24) {
          const pitch = 46 + 115 * Math.exp(-kT * 26);
          const kick = Math.sin(2 * Math.PI * pitch * kT) * Math.exp(-kT * 11) * (postDrop ? 0.46 : 0.28);
          sigL += kick;
          sigR += kick;
        }
      }

      if (postDrop && ((beatInBar >= 1 && beatInBar < 1.25) || (beatInBar >= 3 && beatInBar < 3.25))) {
        const sT = beatInBar >= 3 ? (beatInBar - 3) * beatSec : (beatInBar - 1) * beatSec;
        const snare = (nextNoise() * 0.75 + Math.sin(2 * Math.PI * 195 * sT) * 0.45) * Math.exp(-sT * 24) * 0.28;
        sigL += snare * 0.96;
        sigR += snare * 1.04;
      }

      const hatFrac = (beatPos * 4) % 1;
      const hatT = hatFrac * (beatSec / 4);
      if (hatT < 0.035) {
        const hat = nextNoise() * Math.exp(-hatT * 95) * (postDrop ? 0.08 : 0.035);
        sigL += hat * 1.1;
        sigR += hat * 0.9;
      }
    }

    // 3. Cinematic Riser leading into the drop (or standalone riser stem)
    if (stemMode === 'riser' || (stemMode === 'full' && t >= dropTimeSec - 2.6 && t < dropTimeSec)) {
      const rDur = stemMode === 'riser' ? durationSec : 2.6;
      const rProg = Math.max(0, Math.min(1, (stemMode === 'riser' ? t : t - (dropTimeSec - 2.6)) / rDur));
      const riseTone = Math.sin(2 * Math.PI * (120 + rProg * rProg * 720) * t) * rProg * 0.18;
      const riseAir = nextNoise() * Math.pow(rProg, 2.2) * 0.24;
      sigL += riseTone + riseAir;
      sigR += riseTone + riseAir * 0.9;
    }

    // 4. Sub-Drop Impact at dropTimeSec (or standalone subdrop stem)
    if (stemMode === 'subdrop' || (stemMode === 'full' && t >= dropTimeSec && t < dropTimeSec + 1.8)) {
      const dT = Math.max(0, t - dropTimeSec);
      const dropPitch = 34 + 62 * Math.exp(-dT * 3.8);
      const dropSig = Math.sin(2 * Math.PI * dropPitch * dT) * Math.exp(-dT * 1.9) * 0.55;
      sigL += dropSig;
      sigR += dropSig;
    }

    // Gentle low-pass warmth smoothing + master fade-in / fade-out
    const alpha = stemMode === 'ambient' ? 0.22 : 0.42;
    lpStateL = lpStateL + alpha * (sigL - lpStateL);
    lpStateR = lpStateR + alpha * (sigR - lpStateR);
    const fadeIn = Math.min(1, t / 0.04);
    const fadeOut = Math.min(1, (durationSec - t) / 0.35);
    const env = Math.max(0, fadeIn * fadeOut);

    // Soft tanh limiter
    left[i] = Math.tanh((sigL * 0.65 + lpStateL * 0.35) * env * 1.15);
    right[i] = Math.tanh((sigR * 0.65 + lpStateR * 0.35) * env * 1.15);
  }

  const beatTimesSec: number[] = [];
  for (let b = 0; b * beatSec < durationSec - 0.1; b++) {
    beatTimesSec.push(Number((b * beatSec).toFixed(2)));
  }

  const energyBars = computeAudioEnergyBars(left, 40);

  return {
    left,
    right,
    beatGrid: {
      bpm,
      durationSec,
      beatTimesSec,
      dropTimeSec,
      energyBars,
    },
  };
}

/**
 * Computes normalized RMS waveform energy bars (0..100) from mono PCM samples.
 */
export function computeAudioEnergyBars(samples: Float32Array, barCount = 40): number[] {
  if (samples.length === 0 || barCount <= 0) return [];
  const step = Math.max(1, Math.floor(samples.length / barCount));
  const raw: number[] = [];
  for (let i = 0; i < barCount; i++) {
    const start = i * step;
    const end = Math.min(samples.length, start + step);
    let sumSq = 0;
    for (let j = start; j < end; j++) {
      sumSq += samples[j] * samples[j];
    }
    raw.push(Math.sqrt(sumSq / Math.max(1, end - start)));
  }
  const peak = Math.max(0.001, ...raw);
  return raw.map((v) => Math.max(6, Math.min(100, Math.round((v / peak) * 100))));
}

/**
 * Detects real onset beats, estimated BPM, and peak drop timestamp from arbitrary decoded PCM samples.
 */
export function analyzeUploadedAudioBeats(
  samples: Float32Array,
  sampleRate: number
): BeatGridAnalysis {
  const durationSec = Number((samples.length / Math.max(1, sampleRate)).toFixed(2));
  const windowSize = Math.max(256, Math.floor(sampleRate * 0.05)); // 50ms energy frames
  const energies: number[] = [];
  for (let i = 0; i < samples.length; i += windowSize) {
    let sum = 0;
    const end = Math.min(samples.length, i + windowSize);
    for (let j = i; j < end; j++) {
      sum += samples[j] * samples[j];
    }
    energies.push(Math.sqrt(sum / Math.max(1, end - i)));
  }

  const avgEnergy = energies.reduce((s, e) => s + e, 0) / Math.max(1, energies.length);
  const threshold = avgEnergy * 1.38;
  const beatTimesSec: number[] = [];
  let lastBeat = -0.35;
  let maxEnergy = 0;
  let dropTimeSec = Math.min(durationSec * 0.35, 8);

  for (let i = 1; i < energies.length - 1; i++) {
    const e = energies[i];
    const t = (i * windowSize) / sampleRate;
    if (e > maxEnergy && t > 1.0) {
      maxEnergy = e;
      dropTimeSec = Number(t.toFixed(2));
    }
    if (e > threshold && e >= energies[i - 1] && e >= energies[i + 1] && t - lastBeat >= 0.32) {
      beatTimesSec.push(Number(t.toFixed(2)));
      lastBeat = t;
    }
  }

  // Estimate BPM from median inter-onset interval
  let bpm = 110;
  if (beatTimesSec.length >= 3) {
    const diffs: number[] = [];
    for (let i = 1; i < beatTimesSec.length; i++) {
      const d = beatTimesSec[i] - beatTimesSec[i - 1];
      if (d >= 0.32 && d <= 1.2) diffs.push(d);
    }
    if (diffs.length > 0) {
      diffs.sort((a, b) => a - b);
      const median = diffs[Math.floor(diffs.length / 2)];
      bpm = Math.max(70, Math.min(165, Math.round(60 / median)));
    }
  }

  return {
    bpm,
    durationSec,
    beatTimesSec: beatTimesSec.slice(0, 64),
    dropTimeSec,
    energyBars: computeAudioEnergyBars(samples, 40),
  };
}
