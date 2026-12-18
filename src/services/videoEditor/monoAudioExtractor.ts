import { mixAudioBufferToMono } from './audioSilenceAnalyzer';
import type { AudioBufferLike } from './offlineAudioMaster';

export const DEFAULT_TARGET_SAMPLE_RATE = 16_000;
export const FALLBACK_LONG_CLIP_SAMPLE_RATE = 12_000;
/** Keep binary WAV <= 10.5 MB so base64 payload stays cleanly under server 15 MB ceiling */
export const MAX_COMPACT_WAV_BYTES = 10.5 * 1024 * 1024;

export interface ExtractedMonoWavResult {
  wavBase64: string;
  mimeType: 'audio/wav';
  sampleRate: number;
  durationSec: number;
  byteLength: number;
  wasDownsampledTo12k: boolean;
}

/**
 * Pure linear resampler mapping mono Float32 PCM samples from sourceRate to targetRate.
 */
export function downsampleMonoSamples(
  samples: Float32Array,
  sourceRate: number,
  targetRate: number
): Float32Array {
  if (!samples || samples.length === 0) return new Float32Array(0);
  const safeSrc = Math.max(1000, Math.round(sourceRate));
  const safeDst = Math.max(4000, Math.round(targetRate));
  if (safeSrc === safeDst) {
    return new Float32Array(samples);
  }
  const ratio = safeSrc / safeDst;
  const outLength = Math.max(1, Math.floor(samples.length / ratio));
  const out = new Float32Array(outLength);

  for (let i = 0; i < outLength; i += 1) {
    const srcPos = i * ratio;
    const idx0 = Math.min(samples.length - 1, Math.floor(srcPos));
    const idx1 = Math.min(samples.length - 1, idx0 + 1);
    const frac = srcPos - idx0;
    out[i] = samples[idx0] * (1 - frac) + samples[idx1] * frac;
  }
  return out;
}

/**
 * Encodes mono Float32 PCM (-1..1) into a valid standard 16-bit PCM RIFF WAV byte buffer.
 */
export function encodeMonoPcmWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const safeRate = Math.max(4000, Math.round(sampleRate));
  const numSamples = samples.length;
  const dataByteLength = numSamples * 2;
  const totalBytes = 44 + dataByteLength;
  const buffer = new ArrayBuffer(totalBytes);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM subchunk size
  view.setUint16(20, 1, true); // AudioFormat = PCM (1)
  view.setUint16(22, 1, true); // NumChannels = 1 (mono)
  view.setUint32(24, safeRate, true); // SampleRate
  view.setUint32(28, safeRate * 2, true); // ByteRate = SampleRate * NumChannels * BitsPerSample/8
  view.setUint16(32, 2, true); // BlockAlign
  view.setUint16(34, 16, true); // BitsPerSample
  writeAscii(36, 'data');
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Uint8Array(buffer);
}

/**
 * Chunked Uint8Array -> base64 encoder safe on large audio buffers in both browser and Node.
 */
export function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + chunkSize));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/**
 * Shrinks an already-decoded browser AudioBuffer into a compact 16 kHz (or 12 kHz for >5.5 min clips)
 * mono 16-bit PCM WAV payload ready for fast Vertex AI audio alignment.
 */
export async function extractCompactMonoWavForAi(
  audioBuffer: AudioBufferLike,
  options?: { maxBytes?: number }
): Promise<ExtractedMonoWavResult> {
  if (!audioBuffer || audioBuffer.length === 0) {
    throw new Error('Decoded audio buffer is empty.');
  }

  const maxBytes = options?.maxBytes ?? MAX_COMPACT_WAV_BYTES;
  const mono = mixAudioBufferToMono(audioBuffer);
  const srcRate = audioBuffer.sampleRate || 44_100;
  const durationSec = Math.round(audioBuffer.duration * 1000) / 1000;

  let targetRate = DEFAULT_TARGET_SAMPLE_RATE;
  let wasDownsampledTo12k = false;

  // Pick 16 kHz first; automatically switch to 12 kHz when raw WAV would exceed maxBytes (~5.5+ min)
  const estimated16kBytes = 44 + Math.floor(durationSec * DEFAULT_TARGET_SAMPLE_RATE) * 2;
  if (estimated16kBytes > maxBytes) {
    targetRate = FALLBACK_LONG_CLIP_SAMPLE_RATE;
    wasDownsampledTo12k = true;
  }

  let resampled = downsampleMonoSamples(mono, srcRate, targetRate);

  // If browser OfflineAudioContext is available, leverage anti-aliased resampling cleanly
  if (typeof OfflineAudioContext !== 'undefined' && srcRate !== targetRate) {
    try {
      const targetFrames = Math.max(1, Math.floor(audioBuffer.duration * targetRate));
      const offline = new OfflineAudioContext(1, targetFrames, targetRate);
      const srcBuffer = offline.createBuffer(1, mono.length, srcRate);
      srcBuffer.copyToChannel(new Float32Array(mono), 0);
      const srcNode = offline.createBufferSource();
      srcNode.buffer = srcBuffer;
      srcNode.connect(offline.destination);
      srcNode.start(0);
      const rendered = await offline.startRendering();
      resampled = new Float32Array(rendered.getChannelData(0));
    } catch {
      // Fallback transparently to deterministic linear resampler already computed
    }
  }

  const wavBytes = encodeMonoPcmWav(resampled, targetRate);
  if (wavBytes.byteLength > maxBytes) {
    throw new Error(
      `Extracted mono audio (${(wavBytes.byteLength / (1024 * 1024)).toFixed(1)} MB) exceeds the ${(
        maxBytes /
        (1024 * 1024)
      ).toFixed(0)} MB alignment limit. Trim footage under ~7 minutes and retry.`
    );
  }

  return {
    wavBase64: uint8ArrayToBase64(wavBytes),
    mimeType: 'audio/wav',
    sampleRate: targetRate,
    durationSec,
    byteLength: wavBytes.byteLength,
    wasDownsampledTo12k,
  };
}
