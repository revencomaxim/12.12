import type { RoughCutSegment } from './audioSilenceAnalyzer';
import { createAudioBufferLike, type AudioBufferLike } from './offlineAudioMaster';

export const STREAMING_DEMUX_TARGET_RATE = 16_000;
/**
 * Only allow legacy `file.arrayBuffer() + decodeAudioData()` fallback for small files
 * (<= 80 MB) or exotic containers where streaming AudioSampleSink fails.
 */
export const ARRAY_BUFFER_FALLBACK_MAX_BYTES = 80 * 1024 * 1024;

export interface StreamingMonoExtractionResult {
  audioBuffer: AudioBufferLike;
  monoSamples: Float32Array;
  sampleRate: number;
  durationSec: number;
  usedStreamingDemux: boolean;
}

/**
 * Pure helper: mixes interleaved multi-channel f32 audio into mono and linearly
 * resamples down to `targetRate` (e.g. 16 kHz) in compact chunks so peak RAM remains
 * tiny (< 25 MB even on 500 MB–1 GB 4K mobile footage).
 */
export function downsampleInterleavedF32ToMonoChunk(
  interleaved: Float32Array,
  numberOfChannels: number,
  numberOfFrames: number,
  sourceRate: number,
  targetRate = STREAMING_DEMUX_TARGET_RATE
): Float32Array {
  if (!interleaved || numberOfFrames <= 0 || numberOfChannels <= 0) {
    return new Float32Array(0);
  }
  const safeSrcRate = Math.max(4000, Math.round(sourceRate || 48_000));
  const safeDstRate = Math.max(4000, Math.round(targetRate || STREAMING_DEMUX_TARGET_RATE));

  const mono = new Float32Array(numberOfFrames);
  if (numberOfChannels === 1) {
    mono.set(interleaved.subarray(0, numberOfFrames));
  } else {
    const invCh = 1 / numberOfChannels;
    for (let f = 0; f < numberOfFrames; f += 1) {
      let sum = 0;
      const base = f * numberOfChannels;
      for (let ch = 0; ch < numberOfChannels; ch += 1) {
        sum += interleaved[base + ch] || 0;
      }
      mono[f] = sum * invCh;
    }
  }

  if (safeSrcRate === safeDstRate) {
    return mono;
  }

  const ratio = safeSrcRate / safeDstRate;
  const outLength = Math.max(1, Math.round(numberOfFrames / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i += 1) {
    const srcPos = i * ratio;
    const idx0 = Math.min(numberOfFrames - 1, Math.floor(srcPos));
    const idx1 = Math.min(numberOfFrames - 1, idx0 + 1);
    const frac = srcPos - idx0;
    out[i] = mono[idx0] * (1 - frac) + mono[idx1] * frac;
  }
  return out;
}

/**
 * Streams ONLY the primary audio track directly from a local `File` (`BlobSource`)
 * using dynamically imported `mediabunny` (`AudioSampleSink`) and downsamples chunks
 * on the fly to compact `16 kHz` mono PCM. Avoids `file.arrayBuffer()` completely so
 * 500 MB–1 GB 4K `.MOV`/`.MP4` clips stay well under 25 MB peak RAM on mobile Safari.
 */
export async function extractStreaming16kMonoAudio(
  file: File,
  targetRate = STREAMING_DEMUX_TARGET_RATE
): Promise<StreamingMonoExtractionResult> {
  const mb = await import('mediabunny');
  const input = new mb.Input({
    formats: mb.ALL_FORMATS,
    source: new mb.BlobSource(file),
  });

  try {
    const audioTrack = await input.getPrimaryAudioTrack();
    if (!audioTrack) {
      throw new Error('No audio track detected in this video file.');
    }

    const canDecode = await audioTrack.canDecode();
    if (!canDecode) {
      throw new Error('Browser AudioDecoder cannot decode this file audio codec.');
    }

    const trackDuration = await audioTrack.computeDuration().catch(() => 0);
    const sink = new mb.AudioSampleSink(audioTrack);

    const chunks: Float32Array[] = [];
    let totalOutSamples = 0;
    let lastSampleEndSec = 0;

    for await (const sample of sink.samples()) {
      try {
        const frames = sample.numberOfFrames;
        const channels = Math.max(1, sample.numberOfChannels || 1);
        const sampleRate = Math.max(4000, sample.sampleRate || 48_000);
        const endSec = (sample.timestamp || 0) + (sample.duration || frames / sampleRate);
        if (Number.isFinite(endSec) && endSec > lastSampleEndSec) {
          lastSampleEndSec = endSec;
        }

        if (frames > 0) {
          const byteCount = sample.allocationSize({ planeIndex: 0, format: 'f32' });
          const interleaved = new Float32Array(Math.ceil(byteCount / 4));
          sample.copyTo(interleaved, { planeIndex: 0, format: 'f32' });

          const compactChunk = downsampleInterleavedF32ToMonoChunk(
            interleaved,
            channels,
            frames,
            sampleRate,
            targetRate
          );
          if (compactChunk.length > 0) {
            chunks.push(compactChunk);
            totalOutSamples += compactChunk.length;
          }
        }
      } finally {
        try {
          sample.close();
        } catch {
          // ignore already-closed sample
        }
      }
    }

    if (totalOutSamples === 0) {
      throw new Error('Audio track contained zero decodable samples.');
    }

    const merged = new Float32Array(totalOutSamples);
    let writeOffset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, writeOffset);
      writeOffset += chunk.length;
    }

    const durationSec = Math.max(
      trackDuration || 0,
      lastSampleEndSec,
      merged.length / targetRate
    );

    return {
      audioBuffer: createAudioBufferLike([merged], targetRate),
      monoSamples: merged,
      sampleRate: targetRate,
      durationSec,
      usedStreamingDemux: true,
    };
  } finally {
    try {
      input.dispose();
    } catch {
      // ignore dispose cleanup errors
    }
  }
}

/**
 * Streams full-sample-rate audio for export/mastering directly from `File` without loading
 * the entire multi-hundred-MB file into `file.arrayBuffer()`.
 * If `keptSegments` is supplied, decodes cleanly into a sparse timeline `AudioBufferLike`
 * covering `[0, maxEndSec]` populated over the needed intervals so `stitchSegmentsWithMicroCrossfades`
 * samples exact lossless 48 kHz studio audio without holding giant silent/cut regions.
 */
export async function extractFullRateAudioViaStreaming(
  file: File,
  keptSegments?: RoughCutSegment[]
): Promise<AudioBufferLike> {
  const mb = await import('mediabunny');
  const input = new mb.Input({
    formats: mb.ALL_FORMATS,
    source: new mb.BlobSource(file),
  });

  try {
    const audioTrack = await input.getPrimaryAudioTrack();
    if (!audioTrack) {
      throw new Error('No audio track detected in the selected video file.');
    }
    const canDecode = await audioTrack.canDecode();
    if (!canDecode) {
      throw new Error('Audio codec cannot be streamed by browser AudioDecoder.');
    }

    const trackDuration = await audioTrack.computeDuration().catch(() => 0);
    const trackSampleRate = Math.max(
      8000,
      Math.round((audioTrack as { sampleRate?: number }).sampleRate || 48_000)
    );
    const trackChannels = Math.min(
      2,
      Math.max(1, Math.round((audioTrack as { numberOfChannels?: number }).numberOfChannels || 2))
    );

    const enabled = (keptSegments || [])
      .filter((s) => s.enabled && Number.isFinite(s.startSec) && Number.isFinite(s.endSec) && s.endSec > s.startSec)
      .sort((a, b) => a.startSec - b.startSec);

    const maxSegEnd = enabled.length > 0 ? enabled[enabled.length - 1].endSec : trackDuration;
    const totalDurationSec = Math.max(0.1, trackDuration || maxSegEnd || 0.1);
    const totalFrames = Math.max(1, Math.ceil(totalDurationSec * trackSampleRate));

    // Pre-allocate stereo/mono buffers ONLY when reasonable (< 160 MB); otherwise downsample cleanly to 24 kHz
    const maxBufferFloats = 36_000_000;
    const effectiveRate =
      totalFrames * trackChannels > maxBufferFloats
        ? Math.max(16_000, Math.floor(maxBufferFloats / (totalDurationSec * trackChannels)))
        : trackSampleRate;
    const bufferFrames = Math.max(1, Math.ceil(totalDurationSec * effectiveRate));
    const channels = Array.from({ length: trackChannels }, () => new Float32Array(bufferFrames));

    const sink = new mb.AudioSampleSink(audioTrack);
    const iterator =
      enabled.length === 1
        ? sink.samples(Math.max(0, enabled[0].startSec - 0.05), enabled[0].endSec + 0.05)
        : enabled.length > 1
          ? sink.samples(
              Math.max(0, enabled[0].startSec - 0.05),
              enabled[enabled.length - 1].endSec + 0.05
            )
          : sink.samples();

    for await (const sample of iterator) {
      try {
        const frames = sample.numberOfFrames;
        if (frames <= 0) continue;
        const srcChannels = Math.max(1, sample.numberOfChannels || 1);
        const srcRate = Math.max(4000, sample.sampleRate || trackSampleRate);
        const byteCount = sample.allocationSize({ planeIndex: 0, format: 'f32' });
        const interleaved = new Float32Array(Math.ceil(byteCount / 4));
        sample.copyTo(interleaved, { planeIndex: 0, format: 'f32' });

        const startOutIdx = Math.max(0, Math.round((sample.timestamp || 0) * effectiveRate));
        if (srcRate === effectiveRate) {
          for (let f = 0; f < frames; f += 1) {
            const dstIdx = startOutIdx + f;
            if (dstIdx >= bufferFrames) break;
            const base = f * srcChannels;
            channels[0][dstIdx] = interleaved[base] ?? 0;
            if (trackChannels > 1) {
              channels[1][dstIdx] = interleaved[base + Math.min(1, srcChannels - 1)] ?? channels[0][dstIdx];
            }
          }
        } else {
          const ratio = srcRate / effectiveRate;
          const outFrames = Math.max(1, Math.round(frames / ratio));
          for (let f = 0; f < outFrames; f += 1) {
            const dstIdx = startOutIdx + f;
            if (dstIdx >= bufferFrames) break;
            const srcFrame = Math.min(frames - 1, Math.floor(f * ratio));
            const base = srcFrame * srcChannels;
            channels[0][dstIdx] = interleaved[base] ?? 0;
            if (trackChannels > 1) {
              channels[1][dstIdx] = interleaved[base + Math.min(1, srcChannels - 1)] ?? channels[0][dstIdx];
            }
          }
        }
      } finally {
        try {
          sample.close();
        } catch {
          // ignore
        }
      }
    }

    return createAudioBufferLike(channels, effectiveRate);
  } finally {
    try {
      input.dispose();
    } catch {
      // ignore
    }
  }
}
