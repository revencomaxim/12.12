import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeEditedTimelineStats,
  detectSilenceAndSegmentsFromSamples,
  findSkipCutPlaybackAction,
  mergeAiAlignmentIntoSegments,
  mergeSilenceRecalcPreservingManualOverrides,
} from './audioSilenceAnalyzer.ts';
import {
  downsampleMonoSamples,
  encodeMonoPcmWav,
  uint8ArrayToBase64,
} from './monoAudioExtractor.ts';
import {
  escapeXml,
  formatCutSheetText,
  generateFcpxmlV110,
} from './fcpxmlExporter.ts';
import {
  PEAK_CEILING_DBTP,
  PEAK_CEILING_LINEAR,
  createAudioBufferLike,
  encodeStereoPcmWavBytes,
  masterRoughCutAudio,
  measureIntegratedLufs,
  stitchSegmentsWithMicroCrossfades,
} from './offlineAudioMaster.ts';
import {
  computeEvenExportDimensions,
  detectExportCapabilities,
} from './exportCapabilities.ts';
import {
  buildTimelineFrameSchedule,
  exportRoughCutVideo,
} from './webCodecsMp4Exporter.ts';
import {
  ARRAY_BUFFER_FALLBACK_MAX_BYTES,
  downsampleInterleavedF32ToMonoChunk,
} from './streamingAudioDemux.ts';
import {
  MAX_ROUGH_CUT_EDL_BYTES,
  doesFileMatchEdlFingerprint,
  sanitizeRoughCutEdl,
  type RoughCutEdl,
} from './roughCutEdlStorage.ts';
import {
  exportSrt,
  formatSrtTimestamp,
  generateFallbackCaptionCuesFromSegments,
  remapCaptionCuesToEditedTimeline,
  resolveCreatorDnaCaptionTheme,
} from './captionEngine.ts';
import { computeSegmentPunchInMap } from './punchInPlanner.ts';
import {
  computePunchInDrawRect,
  computeSafeZoneCaptionPosition,
} from './roughCutFrameCompositor.ts';
import { analyzeRoughCutAudio } from '../../../server/roughCutAnalyzeService.ts';
import { assembleRoughCutClips } from '../../../server/roughCutAssembleService.ts';
import {
  assembleClipsLocallyFallback,
  buildSequenceTimelineLayout,
  classifyClipRoleFromSpeechRatio,
  findActiveBrollOverlayAtTime,
  mapEditedTimeToClipTarget,
  prepareClipsAudioSlicesForAi,
  processClipsSequentially,
  type RoughCutClip,
} from './multiClipPool.ts';
import {
  applyDuckingEnvelopeToBuffer,
  buildAutoDuckingEnvelope,
  dbToGainLinear,
  evaluateDuckingGainAtTime,
  mergeCloseSpeechWindows,
} from './autoDuckingEngine.ts';
import {
  analyzeRetentionHeatmap,
  applyRetentionWarningFix,
  type RetentionFixState,
} from './retentionHeatmapEngine.ts';

function buildSyntheticSpeechWithSilences(sampleRate = 16_000): {
  samples: Float32Array;
  durationSec: number;
} {
  // 5.0 seconds total:
  // [0.00 - 0.80]: silence (0.80s)
  // [0.80 - 1.80]: speech burst A (amplitude 0.35, ~ -9 dB RMS)
  // [1.80 - 3.00]: dead air pause (1.20s)
  // [3.00 - 4.20]: speech burst B (amplitude 0.35)
  // [4.20 - 5.00]: trailing silence (0.80s)
  const durationSec = 5.0;
  const totalSamples = Math.floor(durationSec * sampleRate);
  const samples = new Float32Array(totalSamples);

  const fillSine = (startSec: number, endSec: number, amp: number) => {
    const startIdx = Math.floor(startSec * sampleRate);
    const endIdx = Math.min(totalSamples, Math.floor(endSec * sampleRate));
    for (let i = startIdx; i < endIdx; i += 1) {
      samples[i] = amp * Math.sin((2 * Math.PI * 240 * i) / sampleRate);
    }
  };

  fillSine(0.8, 1.8, 0.35);
  fillSine(3.0, 4.2, 0.35);

  return { samples, durationSec };
}

test('detectSilenceAndSegmentsFromSamples detects silence intervals, honors paddingMs, and computes exact stats', () => {
  const { samples, durationSec } = buildSyntheticSpeechWithSilences(16_000);
  const result = detectSilenceAndSegmentsFromSamples(samples, 16_000, durationSec, {
    silenceThresholdDb: -34,
    minSilenceSec: 0.45,
    paddingMs: 100,
    bucketCount: 200,
  });

  assert.equal(result.durationSec, 5);
  assert.equal(result.waveformPeaks.length, 200);

  const silenceSegments = result.segments.filter((s) => s.kind === 'silence');
  assert.equal(silenceSegments.length, 3, 'Should detect leading, middle, and trailing silence');
  assert.ok(silenceSegments.every((s) => s.enabled === false), 'Detected silences default disabled');

  const speechSegments = result.segments.filter((s) => s.kind === 'speech');
  assert.equal(speechSegments.length, 2, 'Should keep 2 clear speech bursts');

  // Ensure paddingMs preserves speech edges (Burst A [0.8..1.8], Burst B [3.0..4.2] never clipped)
  assert.ok(speechSegments[0].startSec <= 0.75, 'Leading breath padding keeps speech start intact');
  assert.ok(speechSegments[0].endSec >= 1.85, 'Trailing breath padding preserves consonant ending');
  assert.ok(speechSegments[1].startSec <= 2.95);
  assert.ok(speechSegments[1].endSec >= 4.25);

  const stats = computeEditedTimelineStats(result.segments);
  assert.equal(stats.originalSec, 5);
  assert.ok(stats.editedSec > 2.2 && stats.editedSec < 2.9);
  assert.equal(
    Math.round((stats.editedSec + stats.savedSec) * 1000) / 1000,
    stats.originalSec
  );
  assert.equal(stats.cutCount, 3);
  assert.equal(stats.keptRanges.length, 2);

  // Higher minSilenceSec (1.20s) skips the 0.80s intro/outro gaps and catches only the 1.20s middle pause
  const strictSilence = detectSilenceAndSegmentsFromSamples(samples, 16_000, durationSec, {
    silenceThresholdDb: -34,
    minSilenceSec: 1.2,
    paddingMs: 100,
  });
  const strictSilences = strictSilence.segments.filter((s) => s.kind === 'silence');
  assert.equal(strictSilences.length, 1, 'Gaps below minSilenceSec are skipped; 1.20s middle gap is caught');
});

test('mergeSilenceRecalcPreservingManualOverrides keeps user toggle overrides intact across slider adjustments', () => {
  const { samples, durationSec } = buildSyntheticSpeechWithSilences(16_000);
  const first = detectSilenceAndSegmentsFromSamples(samples, 16_000, durationSec);
  const midSilence = first.segments.find((s) => s.kind === 'silence' && s.startSec > 1.0 && s.endSec < 3.5)!;
  const userToggled = first.segments.map((s) =>
    s.id === midSilence.id ? { ...s, enabled: true, manualOverride: true } : s
  );

  const second = detectSilenceAndSegmentsFromSamples(samples, 16_000, durationSec, {
    silenceThresholdDb: -28,
    minSilenceSec: 0.4,
    paddingMs: 80,
  });
  const merged = mergeSilenceRecalcPreservingManualOverrides(userToggled, second);
  const preservedMid = merged.find((s) => s.startSec > 1.0 && s.endSec < 3.5 && s.kind === 'silence');
  assert.equal(preservedMid?.enabled, true);
  assert.equal(preservedMid?.manualOverride, true);
});

test('findSkipCutPlaybackAction advances across disabled segments cleanly and halts at final kept end', () => {
  const segments = [
    { id: 's1', startSec: 0, endSec: 1.0, kind: 'silence' as const, enabled: false },
    { id: 's2', startSec: 1.0, endSec: 2.5, kind: 'speech' as const, enabled: true },
    { id: 's3', startSec: 2.5, endSec: 4.0, kind: 'retake' as const, enabled: false },
    { id: 's4', startSec: 4.0, endSec: 5.5, kind: 'silence' as const, enabled: false },
    { id: 's5', startSec: 5.5, endSec: 7.0, kind: 'speech' as const, enabled: true },
    { id: 's6', startSec: 7.0, endSec: 8.0, kind: 'silence' as const, enabled: false },
  ];

  const atIntroSilence = findSkipCutPlaybackAction(segments, 0.2, true);
  assert.equal(atIntroSilence.action, 'jump');
  assert.equal(atIntroSilence.targetTimeSec, 1.0);

  const insideKept1 = findSkipCutPlaybackAction(segments, 1.6, true);
  assert.equal(insideKept1.action, 'continue');
  assert.equal(insideKept1.activeSegmentId, 's2');

  const acrossConsecutiveDisabled = findSkipCutPlaybackAction(segments, 2.55, true);
  assert.equal(acrossConsecutiveDisabled.action, 'jump');
  assert.equal(acrossConsecutiveDisabled.targetTimeSec, 5.5);

  const pastFinalKept = findSkipCutPlaybackAction(segments, 7.05, true);
  assert.equal(pastFinalKept.action, 'end');
  assert.equal(pastFinalKept.targetTimeSec, 7.0);

  // When previewCutsEnabled is false (Raw), playback never jumps or prematurely ends
  const rawMode = findSkipCutPlaybackAction(segments, 2.55, false);
  assert.equal(rawMode.action, 'continue');
});

test('monoAudioExtractor produces valid 16 kHz mono 16-bit PCM WAV header & compact base64', () => {
  const src48k = new Float32Array(48_000); // 1.0 second @ 48 kHz
  for (let i = 0; i < src48k.length; i += 1) {
    src48k[i] = 0.25 * Math.sin((2 * Math.PI * 440 * i) / 48_000);
  }
  const down16k = downsampleMonoSamples(src48k, 48_000, 16_000);
  assert.equal(down16k.length, 16_000);

  const wavBytes = encodeMonoPcmWav(down16k, 16_000);
  assert.equal(wavBytes.byteLength, 44 + 16_000 * 2);

  const view = new DataView(wavBytes.buffer);
  const riff = String.fromCharCode(...wavBytes.slice(0, 4));
  const wave = String.fromCharCode(...wavBytes.slice(8, 12));
  assert.equal(riff, 'RIFF');
  assert.equal(wave, 'WAVE');
  assert.equal(view.getUint16(22, true), 1); // mono
  assert.equal(view.getUint32(24, true), 16_000); // sampleRate
  assert.equal(view.getUint16(34, true), 16); // bits per sample

  const b64 = uint8ArrayToBase64(wavBytes);
  assert.ok(b64.startsWith('UklGR')); // 'RIFF' base64 header
});

test('generateFcpxmlV110 builds gapless spine with exact rational fractions, enabled clips only, Beat markers & XML escaping', () => {
  const segments = [
    {
      id: 'k1',
      startSec: 0.5,
      endSec: 2.0,
      kind: 'speech' as const,
      enabled: true,
      matchedBeatIndex: 1,
      transcriptSnippet: 'Wait <until> you see "this & that"',
    },
    {
      id: 'cut1',
      startSec: 2.0,
      endSec: 4.0,
      kind: 'retake' as const,
      enabled: false,
      matchedBeatIndex: 2,
      transcriptSnippet: 'Should NEVER appear in spine',
    },
    {
      id: 'k2',
      startSec: 4.0,
      endSec: 5.5,
      kind: 'speech' as const,
      enabled: true,
      matchedBeatIndex: 2,
      transcriptSnippet: 'Final clean take',
    },
  ];

  const xml = generateFcpxmlV110({
    fileName: 'clip & studio <take>.mp4',
    durationSec: 6.0,
    fps: 30,
    keptSegments: segments,
    scriptTitle: 'Hook & Tension <"Test">',
    beats: [
      { index: 1, label: 'Hook & Pattern Interrupt' },
      { index: 2, label: 'Core Reveal <Pro>' },
    ],
  });

  assert.match(xml, /<fcpxml version="1\.10">/);
  assert.match(xml, /frameDuration="1001\/30000s"/);
  assert.match(xml, /event name="Hook &amp; Tension &lt;&quot;Test&quot;&gt;"/);
  assert.equal((xml.match(/<asset-clip\b/g) || []).length, 2, 'Disabled retake must be omitted');
  assert.equal(xml.includes('Should NEVER appear in spine'), false);
  assert.match(xml, /<marker [^>]*value="Beat 01 · Hook &amp; Pattern Interrupt"/);
  assert.match(xml, /<marker [^>]*value="Beat 02 · Core Reveal &lt;Pro&gt;"/);
  assert.equal(escapeXml(`a&b<c>"d"'e'`), 'a&amp;b&lt;c&gt;&quot;d&quot;&apos;e&apos;');

  const cutSheet = formatCutSheetText({
    scriptTitle: 'Test Script',
    fileName: 'demo.mp4',
    segments,
    stats: computeEditedTimelineStats(segments),
    beats: [
      { index: 1, label: 'Hook' },
      { index: 2, label: 'Core Reveal' },
    ],
  });
  assert.match(cutSheet, /\[Beat 01 · Hook\]/);
  assert.match(cutSheet, /\[Beat 02 · Core Reveal\]/);
});

test('analyzeRoughCutAudio routes strictly to Vertex gemini-3.8-flash (low), validates limits, merges beats, and falls back gracefully on timeout', async () => {
  const sampleAudioB64 = Buffer.alloc(1024, 1).toString('base64');
  let capturedModel = '';
  let capturedThinking = '';
  let hasInlineAudio = false;

  const success = await analyzeRoughCutAudio(
    {
      audioBase64: sampleAudioB64,
      mimeType: 'audio/wav',
      durationSec: 12,
      scriptTitle: 'Lighting Breakdown',
      beats: [
        { index: 1, label: 'Hook', spokenText: 'Turn off your overhead lights.' },
        { index: 2, label: 'Shift', spokenText: 'Use one soft key from 45 degrees.' },
        { index: 3, label: 'Closing', spokenText: 'Notice the shadow falloff.' },
      ],
      existingSilences: [{ startSec: 2.0, endSec: 2.7 }],
    },
    {
      provider: 'vertex_ai',
      invokeModelFn: async (args) => {
        capturedModel = args.model;
        capturedThinking = args.thinkingLevel;
        const parts = args.requestParams?.contents?.parts || [];
        hasInlineAudio = parts.some(
          (p: { inlineData?: { mimeType?: string } }) => p?.inlineData?.mimeType === 'audio/wav'
        );
        return {
          text: JSON.stringify({
            segments: [
              {
                startSec: 0.2,
                endSec: 1.9,
                text: 'Turn off your oh wait let me restart',
                kind: 'retake',
                matchedBeatIndex: 1,
                reason: 'Restarted opening line',
              },
              {
                startSec: 2.8,
                endSec: 5.4,
                text: 'Turn off your overhead lights right now.',
                kind: 'keep',
                matchedBeatIndex: 1,
              },
              {
                startSec: 5.6,
                endSec: 6.1,
                text: 'um',
                kind: 'filler',
                reason: 'Filler hesitation',
              },
              {
                startSec: 6.3,
                endSec: 10.2,
                text: 'Use one soft key at 45 degrees.',
                kind: 'keep',
                matchedBeatIndex: 2,
              },
            ],
            bestTakeSummary: 'Kept clean takes for Beats 1–2; Beat 3 missing.',
            missingBeats: [3],
          }),
        };
      },
    }
  );

  assert.equal(capturedModel, 'gemini-3.8-flash');
  assert.equal(capturedThinking, 'low');
  assert.equal(hasInlineAudio, true);
  assert.equal(success.ok, true);
  assert.equal(success.segments.length, 4);
  assert.deepEqual(success.missingBeats, [3]);

  const merged = mergeAiAlignmentIntoSegments(12, success.segments, [
    { startSec: 2.0, endSec: 2.7 },
  ]);
  assert.ok(merged.some((m) => m.kind === 'retake' && !m.enabled));
  assert.ok(merged.some((m) => m.kind === 'filler' && !m.enabled));
  assert.ok(merged.some((m) => m.kind === 'speech' && m.enabled && m.matchedBeatIndex === 1));

  // Payload limit guard (>15 MB base64)
  await assert.rejects(
    analyzeRoughCutAudio({
      audioBase64: 'A'.repeat(15 * 1024 * 1024 + 50),
      mimeType: 'audio/wav',
      durationSec: 20,
      scriptTitle: 'Too Large',
      beats: [],
    }),
    /PAYLOAD_TOO_LARGE/
  );

  // Timeout / error graceful fallback
  const timeoutFallback = await analyzeRoughCutAudio(
    {
      audioBase64: sampleAudioB64,
      mimeType: 'audio/wav',
      durationSec: 10,
      scriptTitle: 'Timeout Test',
      beats: [{ index: 1, label: 'Hook', spokenText: 'Hi' }],
    },
    {
      provider: 'vertex_ai',
      timeoutMs: 25,
      invokeModelFn: async () =>
        new Promise((_resolve, reject) => {
          setTimeout(() => reject(new Error('aborted timeout')), 5);
        }),
    }
  );
  assert.equal(timeoutFallback.ok, false);
  assert.equal(timeoutFallback.fallbackToLocalSilence, true);
  assert.match(timeoutFallback.error || '', /timed out|local silence cuts remain ready/i);
});

test('stitchSegmentsWithMicroCrossfades removes disabled segments gaplessly and applies smooth non-clipping boundary fades', () => {
  const sampleRate = 48_000;
  const durationSec = 3.0;
  const totalSamples = sampleRate * durationSec;
  const mono = new Float32Array(totalSamples);
  // Constant non-zero tone across entire timeline so any splice without fade would create a harsh step
  for (let i = 0; i < totalSamples; i += 1) {
    mono[i] = 0.4 * Math.sin((2 * Math.PI * 330 * i) / sampleRate);
  }
  const sourceBuffer = createAudioBufferLike([mono], sampleRate);

  const segments = [
    { id: 'seg-1', startSec: 0.2, endSec: 1.0, kind: 'speech' as const, enabled: true },
    { id: 'seg-cut', startSec: 1.0, endSec: 1.8, kind: 'silence' as const, enabled: false },
    { id: 'seg-2', startSec: 1.8, endSec: 2.6, kind: 'speech' as const, enabled: true },
  ];

  const stitched = stitchSegmentsWithMicroCrossfades(sourceBuffer, segments, 12);
  assert.equal(stitched.length, Math.round(1.6 * sampleRate));
  assert.ok(Math.abs(stitched.durationSec - 1.6) < 0.001);
  assert.equal(stitched.spliceOffsetsSamples.length, 1);

  const spliceIdx = stitched.spliceOffsetsSamples[0];
  const ch0 = stitched.channels[0];
  // Both sides of the splice boundary must be faded close to 0 so jump cuts never click
  assert.ok(Math.abs(ch0[spliceIdx - 1]) < 0.02, 'Pre-splice sample faded smoothly toward zero');
  assert.ok(Math.abs(ch0[spliceIdx]) < 0.02, 'Post-splice sample faded smoothly from zero');
  assert.ok(Math.abs(ch0[0]) < 0.02, 'Clip start fades in cleanly');
  assert.ok(Math.abs(ch0[ch0.length - 1]) < 0.02, 'Clip end fades out cleanly');

  // Verify mid-segment samples retain full energy without distortion
  let maxAbs = 0;
  for (let i = 0; i < ch0.length; i += 1) {
    const a = Math.abs(ch0[i]);
    if (a > maxAbs) maxAbs = a;
  }
  assert.ok(maxAbs > 0.35 && maxAbs <= 0.41);
});

test('masterRoughCutAudio normalizes quiet speech (~-24 LUFS) to -14 LUFS and enforces strict -1.5 dBTP ceiling on loud spikes', async () => {
  const sampleRate = 48_000;
  const durationSec = 2.4;
  const totalSamples = Math.round(durationSec * sampleRate);
  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);

  // Synthetic quiet voice (~ -24 LUFS) around 1 kHz + 280 Hz speech-like harmonics
  for (let i = 0; i < totalSamples; i += 1) {
    const t = i / sampleRate;
    const wave =
      0.068 * Math.sin(2 * Math.PI * 260 * t) +
      0.042 * Math.sin(2 * Math.PI * 1050 * t);
    left[i] = wave;
    right[i] = wave;
  }
  // Inject a sharp transient spike near 0.99 amplitude that must be capped at -1.5 dBTP (0.841)
  for (let k = 0; k < 24; k += 1) {
    left[Math.round(1.1 * sampleRate) + k] = 0.99;
    right[Math.round(1.1 * sampleRate) + k] = -0.99;
  }

  const sourceBuffer = createAudioBufferLike([left, right], sampleRate);
  const measuredRaw = measureIntegratedLufs(sourceBuffer);
  assert.ok(
    measuredRaw > -28 && measuredRaw < -19,
    `Expected quiet raw speech around -24 LUFS, got ${measuredRaw.toFixed(2)}`
  );

  const mastered = await masterRoughCutAudio({
    sourceBuffer,
    segments: [{ id: 's1', startSec: 0, endSec: durationSec, kind: 'speech', enabled: true }],
    voicePreset: 'clean_voice',
    normalizeTo14Lufs: true,
  });

  assert.ok(
    Math.abs(mastered.outputLufs - -14.0) <= 1.0,
    `Expected normalized output within +-1.0 LU of -14.0 LUFS, got ${mastered.outputLufs}`
  );
  assert.ok(
    mastered.peakLinear <= PEAK_CEILING_LINEAR + 1e-4,
    `Peak linear ${mastered.peakLinear} exceeded -1.5 dBTP ceiling ${PEAK_CEILING_LINEAR}`
  );
  assert.ok(
    mastered.peakDbTp <= PEAK_CEILING_DBTP + 0.02,
    `Peak dBTP ${mastered.peakDbTp} exceeded -1.50 dBTP`
  );

  const wavBytes = encodeStereoPcmWavBytes(mastered.masteredBuffer);
  assert.equal(wavBytes.byteLength, 44 + mastered.masteredBuffer.length * 4);
  const riff = String.fromCharCode(...wavBytes.slice(0, 4));
  const wave = String.fromCharCode(...wavBytes.slice(8, 12));
  const view = new DataView(wavBytes.buffer);
  assert.equal(riff, 'RIFF');
  assert.equal(wave, 'WAVE');
  assert.equal(view.getUint16(22, true), 2); // stereo
  assert.equal(view.getUint32(24, true), sampleRate);
  assert.equal(view.getUint16(34, true), 16);
});

test('exportCapabilities computes valid even dimensions and negotiates MP4, WebM fallback, or legacy notice cleanly', async () => {
  // Odd dimensions -> even preserving aspect ratio
  assert.deepEqual(computeEvenExportDimensions(1081, 1921, '1080p'), {
    width: 1080,
    height: 1920,
  });
  assert.deepEqual(computeEvenExportDimensions(1080, 1920, '720p'), {
    width: 720,
    height: 1280,
  });
  assert.deepEqual(computeEvenExportDimensions(1920, 1080, '1080p'), {
    width: 1920,
    height: 1080,
  });
  const landscape720 = computeEvenExportDimensions(1920, 1080, '720p');
  assert.equal(landscape720.width % 2, 0);
  assert.equal(landscape720.height % 2, 0);
  assert.deepEqual(landscape720, { width: 1280, height: 720 });

  // Chrome / Safari 26+: H.264 + AAC -> MP4
  const mp4Caps = await detectExportCapabilities({
    width: 1081,
    height: 1921,
    fps: 30,
    resolution: '1080p',
    videoEncoder: {
      isConfigSupported: async (cfg) => ({
        supported: cfg.codec.startsWith('avc1.') || cfg.codec.startsWith('vp09'),
      }),
    },
    audioEncoder: {
      isConfigSupported: async (cfg) => ({
        supported: cfg.codec === 'mp4a.40.2' || cfg.codec === 'opus',
      }),
    },
  });
  assert.equal(mp4Caps.canExportVideo, true);
  assert.equal(mp4Caps.container, 'mp4');
  assert.equal(mp4Caps.videoCodec, 'avc');
  assert.equal(mp4Caps.audioCodec, 'aac');
  assert.equal(mp4Caps.width, 1080);
  assert.equal(mp4Caps.height, 1920);

  // Firefox / Desktop Linux (no AAC): VP9 + Opus -> WebM fallback
  const webmCaps = await detectExportCapabilities({
    width: 1080,
    height: 1920,
    fps: 30,
    resolution: '720p',
    videoEncoder: {
      isConfigSupported: async (cfg) => ({
        supported: cfg.codec.startsWith('vp09'),
      }),
    },
    audioEncoder: {
      isConfigSupported: async (cfg) => ({
        supported: cfg.codec === 'opus',
      }),
    },
  });
  assert.equal(webmCaps.canExportVideo, true);
  assert.equal(webmCaps.container, 'webm');
  assert.equal(webmCaps.videoCodec, 'vp9');
  assert.equal(webmCaps.audioCodec, 'opus');
  assert.equal(webmCaps.width, 720);
  assert.equal(webmCaps.height, 1280);

  // Legacy Safari < 26 (no WebCodecs)
  const unsupportedCaps = await detectExportCapabilities({
    videoEncoder: null,
    audioEncoder: null,
  });
  assert.equal(unsupportedCaps.canExportVideo, false);
  assert.match(unsupportedCaps.reason || '', /Safari 26\+|FCPXML/i);
});

test('buildTimelineFrameSchedule maps kept intervals continuously and exportRoughCutVideo respects AbortSignal cleanly', async () => {
  const schedule = buildTimelineFrameSchedule(
    [
      { id: 'k1', startSec: 1.0, endSec: 2.0, kind: 'speech', enabled: true },
      { id: 'cut', startSec: 2.0, endSec: 4.0, kind: 'silence', enabled: false },
      { id: 'k2', startSec: 4.0, endSec: 5.0, kind: 'speech', enabled: true },
    ],
    30,
    6.0
  );
  assert.equal(schedule.totalEditedSec, 2.0);
  assert.equal(schedule.frames.length, 60);
  assert.equal(schedule.frames[0].srcTimestampSec, 1.0);
  assert.ok(schedule.frames[30].srcTimestampSec >= 4.0);
  for (let i = 1; i < schedule.frames.length; i += 1) {
    assert.ok(schedule.frames[i].srcTimestampSec >= schedule.frames[i - 1].srcTimestampSec);
    assert.ok(schedule.frames[i].outTimestampSec > schedule.frames[i - 1].outTimestampSec);
  }

  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    exportRoughCutVideo({
      videoFile: { name: 'take.mp4' } as File,
      keptSegments: [{ id: 'k1', startSec: 0, endSec: 1, kind: 'speech', enabled: true }],
      fps: 30,
      resolution: '1080p',
      voicePreset: 'clean_voice',
      normalizeTo14Lufs: true,
      signal: controller.signal,
    }),
    (err: unknown) => err instanceof Error && err.name === 'AbortError'
  );
});

test('streamingAudioDemux downsamples stereo 48kHz PCM chunks cleanly to 16kHz mono within compact budget', () => {
  assert.equal(ARRAY_BUFFER_FALLBACK_MAX_BYTES, 80 * 1024 * 1024);
  const srcFrames = 4800; // 0.1s stereo @ 48 kHz
  const interleaved = new Float32Array(srcFrames * 2);
  for (let i = 0; i < srcFrames; i += 1) {
    interleaved[i * 2] = 0.6;
    interleaved[i * 2 + 1] = 0.2;
  }
  const compact = downsampleInterleavedF32ToMonoChunk(interleaved, 2, srcFrames, 48_000, 16_000);
  assert.equal(compact.length, 1600);
  assert.ok(Math.abs(compact[100] - 0.4) < 0.01, 'Stereo average preserved cleanly');
});

test('roughCutEdlStorage enforces <= 24KB cap, strips unexpected data, and matches Smart Relink fingerprints', () => {
  const oversizedCues = Array.from({ length: 300 }, (_, i) => ({
    id: `c-${i}`,
    startSec: i * 0.5,
    endSec: i * 0.5 + 0.4,
    text: 'Creator hook caption line that repeats cleanly across long cuts',
  }));
  const rawEdl: RoughCutEdl & { rawVideoBlob?: string } = {
    version: 1,
    fileFingerprint: { name: 'IMG_4021.MOV', sizeBytes: 420_000_000, durationSec: 42.3 },
    silenceSettings: { silenceThresholdDb: -34, minSilenceSec: 0.45, paddingMs: 100 },
    voicePreset: 'clean_voice',
    normalizeTo14Lufs: true,
    autoPunchIn: { enabled: true, scalePct: 112 },
    safeZoneOverlay: true,
    segments: Array.from({ length: 120 }, (_, i) => ({
      id: `s-${i}`,
      startSec: i * 0.35,
      endSec: i * 0.35 + 0.3,
      kind: 'speech' as const,
      enabled: i % 2 === 0,
      transcriptSnippet: 'Sample spoken take snippet for persistence test '.repeat(3),
    })),
    captions: {
      enabled: true,
      stylePreset: 'dna_clean',
      placement: 'lower_third',
      cues: oversizedCues,
    },
    rawVideoBlob: 'SHOULD_NEVER_PERSIST',
    updatedAt: '2026-12-17T12:00:00.000Z',
  };

  const sanitized = sanitizeRoughCutEdl(rawEdl);
  assert.ok(sanitized);
  assert.equal('rawVideoBlob' in (sanitized as unknown as Record<string, unknown>), false);
  assert.ok(JSON.stringify(sanitized).length <= MAX_ROUGH_CUT_EDL_BYTES);

  // Exact name + size match
  assert.equal(
    doesFileMatchEdlFingerprint({ name: 'img_4021.mov', size: 420_000_000 }, sanitized.fileFingerprint),
    true
  );
  // Different name/size but matching duration within ±0.5s
  assert.equal(
    doesFileMatchEdlFingerprint(
      { name: 'renamed-export.mp4', size: 123_456, durationSec: 42.65 },
      sanitized.fileFingerprint
    ),
    true
  );
  // Mismatched duration outside tolerance
  assert.equal(
    doesFileMatchEdlFingerprint(
      { name: 'other-clip.mp4', size: 123_456, durationSec: 18.0 },
      sanitized.fileFingerprint
    ),
    false
  );
});

test('captionEngine maps Creator DNA visualKit defaults, drops cues in cut ranges, remaps edited timeline, and exports valid .SRT', () => {
  const dna = resolveCreatorDnaCaptionTheme({
    primaryAccentHex: '#ff5500',
    fontPairingId: 'editorial-serif',
  });
  assert.equal(dna.accentHex, '#FF5500');
  assert.match(dna.fontFamily, /Georgia|serif/i);

  const fallbackTheme = resolveCreatorDnaCaptionTheme(null);
  assert.equal(fallbackTheme.accentHex, '#E89D3C');

  const segments = [
    { id: 'k1', startSec: 1.0, endSec: 3.0, kind: 'speech' as const, enabled: true, transcriptSnippet: 'Stop scrolling right now' },
    { id: 'cut', startSec: 3.0, endSec: 5.5, kind: 'silence' as const, enabled: false },
    { id: 'k2', startSec: 5.5, endSec: 7.5, kind: 'speech' as const, enabled: true, transcriptSnippet: 'Watch how fast this works' },
  ];

  const cues = [
    { id: 'c1', startSec: 1.2, endSec: 2.8, text: 'Stop scrolling right now' },
    { id: 'c-cut', startSec: 3.4, endSec: 4.8, text: 'Um false start inside cut' },
    { id: 'c2', startSec: 5.7, endSec: 7.2, text: 'Watch how fast' },
  ];

  const remapped = remapCaptionCuesToEditedTimeline(cues, segments);
  assert.equal(remapped.length, 2, 'Cue inside disabled segment must be dropped cleanly');
  assert.equal(remapped[0].startSec, 0.2);
  assert.equal(remapped[0].endSec, 1.8);
  // Segment k1 had duration 2.0s; cue c2 started 0.2s into k2 -> 2.2s on edited timeline
  assert.equal(remapped[1].startSec, 2.2);
  assert.equal(remapped[1].endSec, 3.7);

  const srt = exportSrt(remapped);
  assert.equal(formatSrtTimestamp(2.2), '00:00:02,200');
  assert.match(srt, /^1\n00:00:00,200 --> 00:00:01,800\nStop scrolling right now\n\n2\n00:00:02,200 --> 00:00:03,700\nWatch how fast/m);

  const fallbackGenerated = generateFallbackCaptionCuesFromSegments(segments);
  assert.ok(fallbackGenerated.length >= 2);

  const blankSpeechSegments = [
    { id: 'b1', startSec: 0, endSec: 1.4, kind: 'speech' as const, enabled: true },
    { id: 'b2', startSec: 2.0, endSec: 3.4, kind: 'speech' as const, enabled: true },
  ];
  assert.equal(generateFallbackCaptionCuesFromSegments(blankSpeechSegments).length, 0);
  const starterCues = generateFallbackCaptionCuesFromSegments(blankSpeechSegments, [], true);
  assert.equal(starterCues.length, 2);
  assert.match(starterCues[0].text, /Take 1/);
});

test('punchInPlanner alternates 1.00 <-> 1.12 strictly across cut boundaries and fcpxmlExporter emits adjust-transform', () => {
  const segments = [
    { id: 's1', startSec: 0, endSec: 2, kind: 'speech' as const, enabled: true },
    { id: 's2', startSec: 2, endSec: 4, kind: 'speech' as const, enabled: true }, // unbroken -> stays 1.00
    { id: 'cut1', startSec: 4, endSec: 5, kind: 'silence' as const, enabled: false },
    { id: 's3', startSec: 5, endSec: 7, kind: 'speech' as const, enabled: true }, // after cut -> 1.12
    { id: 'cut2', startSec: 7, endSec: 8, kind: 'retake' as const, enabled: false },
    { id: 's4', startSec: 8, endSec: 10, kind: 'speech' as const, enabled: true }, // after cut -> 1.00
    { id: 'cut3', startSec: 10, endSec: 11, kind: 'silence' as const, enabled: false },
    { id: 's5', startSec: 11, endSec: 13, kind: 'speech' as const, enabled: true }, // after cut -> 1.12
  ];

  const map = computeSegmentPunchInMap(segments, { enabled: true, scalePct: 112 });
  assert.equal(map.s1, 1.0);
  assert.equal(map.s2, 1.0, 'Continuous speech without cut must NOT zoom');
  assert.equal(map.s3, 1.12);
  assert.equal(map.s4, 1.0);
  assert.equal(map.s5, 1.12);

  const fcpxml = generateFcpxmlV110({
    fileName: 'take.mov',
    durationSec: 13,
    fps: 30,
    keptSegments: segments,
    scriptTitle: 'Punch Test',
    beats: [{ index: 1, label: 'Hook' }],
    autoPunchIn: { enabled: true, scalePct: 112 },
  });
  assert.match(fcpxml, /<adjust-transform scale="1\.12 1\.12" position="0 -4" \/>/);

  const drawRect = computePunchInDrawRect(1080, 1920, 1080, 1920, 1.12, 0.5, 0.35);
  assert.ok(drawRect.dw > 1080 && drawRect.dh > 1920);
  assert.ok(drawRect.dx < 0 && drawRect.dy < 0);

  const safeCaption = computeSafeZoneCaptionPosition(1080, 1920, 'lower_third');
  assert.ok(safeCaption.centerY < 1920 * 0.74, 'Lower-third caption sits strictly above bottom 26% safe bar');
  assert.ok(safeCaption.maxTextWidth <= 1080 * 0.82);
});

test('analyzeRoughCutAudio returns captionCues cleanly and synthesizes fallback cues when AI omits captionCues', async () => {
  const fakeWavBase64 = Buffer.alloc(1024, 1).toString('base64');
  const res = await analyzeRoughCutAudio(
    {
      audioBase64: fakeWavBase64,
      mimeType: 'audio/wav',
      durationSec: 8,
      scriptTitle: 'Caption Fallback Test',
      beats: [{ index: 1, label: 'Hook', spokenText: 'Never skip this framing rule when shooting vertical video' }],
    },
    {
      provider: 'vertex_ai',
      invokeModelFn: async () => ({
        text: JSON.stringify({
          segments: [
            {
              startSec: 0.4,
              endSec: 4.2,
              text: 'Never skip this framing rule when shooting vertical video',
              kind: 'keep',
              matchedBeatIndex: 1,
            },
            {
              startSec: 4.5,
              endSec: 5.5,
              text: 'um hold on',
              kind: 'filler',
            },
          ],
          bestTakeSummary: 'Kept Beat 1 and removed filler.',
          missingBeats: [],
        }),
      }),
    }
  );
  assert.equal(res.ok, true);
  assert.ok(Array.isArray(res.captionCues) && res.captionCues.length >= 2);
  assert.ok(res.captionCues[0].words && res.captionCues[0].words.length >= 2);
});

test('autoDuckingEngine merges rapid <0.45s gaps, dips 120ms pre-speech, swells 350ms on pauses, and scales PCM cleanly', () => {
  // Gaps < 0.45s between rapid speech bursts must be merged so music never pumps nervously
  const merged = mergeCloseSpeechWindows(
    [
      { startSec: 1.0, endSec: 2.0 },
      { startSec: 2.25, endSec: 3.5 }, // 0.25s gap < 0.45s -> merged!
      { startSec: 5.0, endSec: 6.5 }, // 1.50s gap >= 0.45s -> stays distinct pause!
    ],
    0.45,
    8.0
  );
  assert.equal(merged.length, 2);
  assert.deepEqual(merged[0], { startSec: 1.0, endSec: 3.5 });
  assert.deepEqual(merged[1], { startSec: 5.0, endSec: 6.5 });

  const envelope = buildAutoDuckingEnvelope({
    editedDurationSec: 8.0,
    speechWindows: [
      { startSec: 1.0, endSec: 2.0 },
      { startSec: 2.25, endSec: 3.5 },
      { startSec: 5.0, endSec: 6.5 },
    ],
    baseVolumeDb: -6,
    duckedVolumeDb: -18,
    attackSec: 0.12,
    releaseSec: 0.35,
    minGapToSwellSec: 0.45,
    enabled: true,
  });

  const baseGain = dbToGainLinear(-6);
  const duckedGain = dbToGainLinear(-18);

  // Before 120ms attack pre-roll (e.g. t=0.5s), music sits at baseGain (-6 dB)
  assert.ok(Math.abs(evaluateDuckingGainAtTime(envelope, 0.5) - baseGain) < 0.005);
  // Mid-attack at t=0.94s (60ms before speech starts), gain is halfway between base and ducked
  const midAttack = evaluateDuckingGainAtTime(envelope, 0.94);
  assert.ok(midAttack < baseGain && midAttack > duckedGain);
  // Throughout merged rapid speech (t=2.25s, inside the 0.25s micro-gap), music stays steadily ducked (zero pumping!)
  assert.ok(Math.abs(evaluateDuckingGainAtTime(envelope, 2.25) - duckedGain) < 0.005);
  // After 350ms release inside long pause (t=4.2s), music swells cleanly back to baseGain
  assert.ok(Math.abs(evaluateDuckingGainAtTime(envelope, 4.2) - baseGain) < 0.005);

  // Pure PCM buffer application stays bounded in [-1, 1] and finite
  const sr = 48_000;
  const music = new Float32Array(sr * 8);
  music.fill(0.5);
  const duckedSamples = applyDuckingEnvelopeToBuffer(music, sr, envelope);
  assert.equal(duckedSamples.length, music.length);
  for (let i = 0; i < duckedSamples.length; i += 2400) {
    assert.ok(Number.isFinite(duckedSamples[i]));
    assert.ok(duckedSamples[i] >= -1 && duckedSamples[i] <= 1);
  }
  assert.ok(Math.abs(duckedSamples[Math.round(0.5 * sr)] - 0.5 * baseGain) < 0.01);
  assert.ok(Math.abs(duckedSamples[Math.round(2.25 * sr)] - 0.5 * duckedGain) < 0.01);
});

test('retentionHeatmapEngine detects all 5 swipe-risk rules and applyRetentionWarningFix raises retentionScore', () => {
  const clips: Array<Pick<RoughCutClip, 'clipId' | 'fileName' | 'durationSec' | 'role'>> = [
    { clipId: 'c-main', fileName: 'a-roll.mp4', durationSec: 18, role: 'talking_head' },
    { clipId: 'c-broll', fileName: 'product-broll.mov', durationSec: 4.5, role: 'broll' },
  ];

  const initialState: RetentionFixState = {
    segments: [
      { id: 'lead-gap', clipId: 'c-main', startSec: 0, endSec: 0.6, kind: 'silence' as const, enabled: true },
      { id: 'talk-long', clipId: 'c-main', startSec: 0.6, endSec: 13.6, kind: 'speech' as const, enabled: true, matchedBeatIndex: 1 },
      { id: 'mid-gap', clipId: 'c-main', startSec: 13.6, endSec: 14.5, kind: 'silence' as const, enabled: true },
      { id: 'talk-end', clipId: 'c-main', startSec: 14.5, endSec: 16.5, kind: 'speech' as const, enabled: true, matchedBeatIndex: 2 },
    ],
    brollOverlays: [],
    autoPunchIn: { enabled: false, scalePct: 112 as const },
    captionsEnabled: false,
    clips,
  };

  const beats = [
    { index: 1, label: 'Hook' },
    { index: 2, label: 'Payoff' },
    { index: 3, label: 'The Ugly Middle' },
  ];

  const analysis = analyzeRetentionHeatmap({
    ...initialState,
    beats,
  });

  assert.equal(analysis.heatmapBuckets.length, 24);
  const types = new Set(analysis.warnings.map((w) => w.type));
  assert.ok(types.has('slow_hook_entry'));
  assert.ok(types.has('static_visual_stretch'));
  assert.ok(types.has('lingering_dead_gap'));
  assert.ok(types.has('dense_no_captions'));
  assert.ok(types.has('missing_script_beat'));

  const missingBeatWarning = analysis.warnings.find((w) => w.type === 'missing_script_beat');
  assert.equal(missingBeatWarning?.title, 'Missing Beat 3: The Ugly Middle');

  const hookWarn = analysis.warnings.find((w) => w.type === 'slow_hook_entry')!;
  assert.equal(hookWarn.fixLabel, 'Tighten Hook Cut');
  const brollWarn = analysis.warnings.find((w) => w.type === 'static_visual_stretch')!;
  assert.equal(brollWarn.fixLabel, 'Drop B-Roll Here');
  const gapWarn = analysis.warnings.find((w) => w.type === 'lingering_dead_gap')!;
  assert.equal(gapWarn.fixLabel, 'Cut Gap');
  const capWarn = analysis.warnings.find((w) => w.type === 'dense_no_captions')!;
  assert.equal(capWarn.fixLabel, 'Enable DNA Captions');

  // Apply 1-tap fixes sequentially and confirm warnings clear & retentionScore rises
  let state = initialState;
  for (const w of [hookWarn, gapWarn, brollWarn, capWarn]) {
    state = applyRetentionWarningFix(state, w);
  }
  const improved = analyzeRetentionHeatmap({ ...state, beats });
  assert.ok(
    improved.retentionScore > analysis.retentionScore,
    `Expected score gain (${improved.retentionScore} > ${analysis.retentionScore})`
  );
  assert.equal(improved.warnings.some((w) => w.type === 'slow_hook_entry'), false);
  assert.equal(improved.warnings.some((w) => w.type === 'lingering_dead_gap'), false);
  assert.equal(improved.warnings.some((w) => w.type === 'dense_no_captions'), false);
  assert.ok(state.brollOverlays.length >= 1, 'Drop B-Roll Here inserts enabled B-roll overlay');
});

test('multiClipPool classifies B-Roll <0.12 speechRatio, processes files strictly sequentially (concurrency=1), maps timeline & builds AI slices', async () => {
  assert.equal(classifyClipRoleFromSpeechRatio(0.05, true), 'broll');
  assert.equal(classifyClipRoleFromSpeechRatio(0.45, false), 'broll');
  assert.equal(classifyClipRoleFromSpeechRatio(0.24, true), 'talking_head');

  let activeConcurrency = 0;
  let maxConcurrency = 0;
  const mockFiles = [
    { name: 'take-1.mp4', size: 1200, type: 'video/mp4' } as File,
    { name: 'desk-broll.mov', size: 900, type: 'video/quicktime' } as File,
  ];

  const poolResult = await processClipsSequentially(mockFiles, {
    createObjectUrlFn: (f) => `blob:mock/${f.name}`,
    probeMetadataFn: async (url) => ({
      width: 1080,
      height: 1920,
      durationSec: url.includes('broll') ? 4.0 : 6.0,
    }),
    analyzeFileFn: async (file) => {
      activeConcurrency += 1;
      maxConcurrency = Math.max(maxConcurrency, activeConcurrency);
      await new Promise((r) => setTimeout(r, 8));
      activeConcurrency -= 1;

      if (file.name.includes('broll')) {
        throw new Error('No audio track found in video.');
      }
      const mono = new Float32Array(16_000 * 6);
      mono.fill(0.2, 8_000, 16_000 * 5);
      return {
        durationSec: 6.0,
        sampleRate: 16_000,
        waveformPeaks: new Array(200).fill(0.5),
        silenceRanges: [{ startSec: 0, endSec: 0.5 }],
        segments: [
          { id: 's0', startSec: 0, endSec: 0.5, kind: 'silence', enabled: false },
          { id: 's1', startSec: 0.5, endSec: 5.5, kind: 'speech', enabled: true },
        ],
        audioBuffer: createAudioBufferLike([mono], 16_000),
        usedStreamingDemux: true,
      };
    },
  });

  assert.equal(maxConcurrency, 1, 'Clips MUST process strictly one at a time for mobile RAM safety');
  assert.equal(poolResult.errors.length, 0);
  assert.equal(poolResult.clips.length, 2);
  assert.equal(poolResult.clips[0].role, 'talking_head');
  assert.equal(poolResult.clips[0].hasSpeech, true);
  assert.equal(poolResult.clips[1].role, 'broll');
  assert.equal(poolResult.clips[1].hasSpeech, false);

  const fallback = assembleClipsLocallyFallback({
    clips: poolResult.clips,
    beats: [{ index: 1, label: 'Hook' }],
  });
  assert.equal(fallback.assembledSegments.length, 1);
  assert.equal(fallback.brollOverlays.length, 1);

  const layout = buildSequenceTimelineLayout([
    { id: 'a1', clipId: 'clip-a', startSec: 1.0, endSec: 3.0, kind: 'speech', enabled: true },
    { id: 'b1', clipId: 'clip-b', startSec: 0.5, endSec: 2.5, kind: 'speech', enabled: true },
  ]);
  assert.equal(layout.totalEditedSec, 4.0);
  const hitB = mapEditedTimeToClipTarget(layout, 2.5);
  assert.equal(hitB?.clipId, 'clip-b');
  assert.equal(hitB?.srcTimeSec, 1.0);

  const activeBroll = findActiveBrollOverlayAtTime(
    [
      {
        id: 'ov-1',
        clipId: 'broll-1',
        sourceStartSec: 0.2,
        sourceEndSec: 2.2,
        timelineStartSec: 1.0,
        timelineEndSec: 3.0,
        reason: 'Visual cutaway',
        enabled: true,
      },
    ],
    1.75
  );
  assert.equal(activeBroll?.overlay.id, 'ov-1');
  assert.equal(activeBroll?.brollSourceTimeSec, 0.95);

  const aiSlices = await prepareClipsAudioSlicesForAi(poolResult.clips);
  assert.equal(aiSlices.length, 2);
  assert.ok(aiSlices[0].audioBase64 && aiSlices[0].audioBase64.startsWith('UklGR'));
  assert.equal(aiSlices[1].audioBase64, undefined, 'B-roll silent clips must NOT attach audio payloads');
});

test('generateFcpxmlV110 emits multi-clip assets, spine refs, lane=1 muted B-roll, and lane=-1 ducked music keyframes', () => {
  const envelope = buildAutoDuckingEnvelope({
    editedDurationSec: 5.0,
    speechWindows: [{ startSec: 0.5, endSec: 3.0 }],
    baseVolumeDb: -6,
    duckedVolumeDb: -18,
    enabled: true,
  });

  const xml = generateFcpxmlV110({
    fileName: 'take-a.mp4',
    durationSec: 6.0,
    fps: 30,
    scriptTitle: 'Multi-Clip Studio Cut',
    beats: [
      { index: 1, label: 'Hook' },
      { index: 2, label: 'Proof' },
    ],
    clips: [
      { clipId: 'clip-a', fileName: 'take-a.mp4', durationSec: 6.0 },
      { clipId: 'clip-b', fileName: 'take-b.mp4', durationSec: 5.0 },
      { clipId: 'clip-broll', fileName: 'broll-cutaway.mov', durationSec: 4.0 },
    ],
    keptSegments: [
      { id: 'seg-1', clipId: 'clip-a', startSec: 0.5, endSec: 3.0, kind: 'speech', enabled: true, matchedBeatIndex: 1 },
      { id: 'seg-2', clipId: 'clip-b', startSec: 1.0, endSec: 3.5, kind: 'speech', enabled: true, matchedBeatIndex: 2 },
    ],
    brollOverlays: [
      {
        id: 'ov-1',
        clipId: 'clip-broll',
        sourceStartSec: 0.2,
        sourceEndSec: 2.2,
        timelineStartSec: 0.8,
        timelineEndSec: 2.8,
        reason: 'B-roll punch',
        enabled: true,
      },
    ],
    musicTrack: {
      title: 'Midnight Pulse',
      fileName: 'midnight-pulse.mp3',
      durationSec: 30,
      startOffsetSec: 1.5,
      envelopePoints: envelope,
    },
  });

  assert.match(xml, /id="r2" name="take-a\.mp4"/);
  assert.match(xml, /id="r3" name="take-b\.mp4"/);
  assert.match(xml, /id="r4" name="broll-cutaway\.mov"/);
  assert.match(xml, /id="r5" name="midnight-pulse\.mp3"/);
  assert.match(xml, /<asset-clip ref="r3" offset=/);
  assert.match(xml, /<asset-clip ref="r4" lane="1"[^>]*audioRole="none">/);
  assert.match(xml, /<adjust-volume amount="-96dB"\/>/);
  assert.match(xml, /<asset-clip ref="r5" lane="-1"[^>]*audioRole="music">/);
  assert.match(xml, /<keyframeAnimation>/);
  assert.match(xml, /value="-18\.0dB"/);
});

test('assembleRoughCutClips routes strictly to Vertex gemini-3.8-flash (low), enforces 15 MB cap, and falls back on timeout', async () => {
  const sampleWavB64 = Buffer.alloc(1024, 1).toString('base64');
  let capturedModel = '';
  let capturedThinking = '';

  const res = await assembleRoughCutClips(
    {
      scriptTitle: 'Multi-Clip Hook Test',
      beats: [
        { index: 1, label: 'Hook', spokenText: 'Watch what happens next.' },
        { index: 2, label: 'Shift', spokenText: 'Here is why it works.' },
      ],
      clips: [
        {
          clipId: 'c1',
          fileName: 'hook-take.mp4',
          durationSec: 5,
          role: 'talking_head',
          speechSegments: [{ startSec: 0.4, endSec: 2.8 }],
          audioBase64: sampleWavB64,
          mimeType: 'audio/wav',
        },
        {
          clipId: 'c2',
          fileName: 'broll.mov',
          durationSec: 4,
          role: 'broll',
          speechSegments: [],
        },
      ],
    },
    {
      provider: 'vertex_ai',
      invokeModelFn: async (args) => {
        capturedModel = args.model;
        capturedThinking = args.thinkingLevel;
        return {
          text: JSON.stringify({
            assembledSegments: [
              {
                clipId: 'c1',
                startSec: 0.4,
                endSec: 2.8,
                kind: 'keep',
                matchedBeatIndex: 1,
                text: 'Watch what happens next.',
              },
            ],
            brollOverlays: [
              {
                id: 'b1',
                clipId: 'c2',
                sourceStartSec: 0,
                sourceEndSec: 2.0,
                timelineStartSec: 0.4,
                timelineEndSec: 2.4,
                reason: 'Cutaway over demo line',
              },
            ],
            assemblySummary: 'Kept Beat 1 take and overlaid 2.0s B-roll; Beat 2 missing.',
            missingBeats: [2],
          }),
        };
      },
    }
  );

  assert.equal(capturedModel, 'gemini-3.8-flash');
  assert.equal(capturedThinking, 'low');
  assert.equal(res.ok, true);
  assert.equal(res.assembledSegments.length, 1);
  assert.equal(res.brollOverlays.length, 1);
  assert.deepEqual(res.missingBeats, [2]);

  await assert.rejects(
    assembleRoughCutClips({
      scriptTitle: 'Oversized',
      beats: [],
      clips: [
        {
          clipId: 'c1',
          fileName: 'huge.mp4',
          durationSec: 10,
          role: 'talking_head',
          speechSegments: [],
          audioBase64: 'A'.repeat(15 * 1024 * 1024 + 32),
        },
      ],
    }),
    /PAYLOAD_TOO_LARGE/
  );

  const timeoutRes = await assembleRoughCutClips(
    {
      scriptTitle: 'Timeout Check',
      beats: [{ index: 1, label: 'Hook', spokenText: 'Hi' }],
      clips: [
        {
          clipId: 'c1',
          fileName: 'take.mp4',
          durationSec: 5,
          role: 'talking_head',
          speechSegments: [{ startSec: 0.2, endSec: 2.0 }],
          audioBase64: sampleWavB64,
        },
      ],
    },
    {
      provider: 'vertex_ai',
      timeoutMs: 25,
      invokeModelFn: async () =>
        new Promise((_resolve, reject) => {
          setTimeout(() => reject(new Error('aborted timeout')), 5);
        }),
    }
  );
  assert.equal(timeoutRes.ok, false);
  assert.equal(timeoutRes.fallbackToLocal, true);
});

test('masterRoughCutAudio mixes multi-clip voice with auto-ducked music bed at -14 LUFS and <= -1.5 dBTP', async () => {
  const sr = 48_000;
  const clipA = new Float32Array(sr * 2);
  const clipB = new Float32Array(sr * 2);
  const music = new Float32Array(sr * 4);
  for (let i = 0; i < sr * 2; i += 1) {
    const t = i / sr;
    clipA[i] = 0.09 * Math.sin(2 * Math.PI * 260 * t);
    clipB[i] = 0.09 * Math.sin(2 * Math.PI * 310 * t);
  }
  for (let i = 0; i < music.length; i += 1) {
    music[i] = 0.22 * Math.sin(2 * Math.PI * 110 * (i / sr));
  }

  const bufA = createAudioBufferLike([clipA], sr);
  const bufB = createAudioBufferLike([clipB], sr);
  const musicBuf = createAudioBufferLike([music, music], sr);

  const res = await masterRoughCutAudio({
    sourceBuffer: bufA,
    sourceBuffersByClipId: { 'clip-a': bufA, 'clip-b': bufB },
    segments: [
      { id: 'sa', clipId: 'clip-a', startSec: 0.2, endSec: 1.4, kind: 'speech', enabled: true },
      { id: 'sb', clipId: 'clip-b', startSec: 0.2, endSec: 1.4, kind: 'speech', enabled: true },
    ],
    voicePreset: 'clean_voice',
    normalizeTo14Lufs: true,
    musicMix: {
      buffer: musicBuf,
      enabled: true,
      duckingEnabled: true,
      baseVolumeDb: -6,
      duckedVolumeDb: -18,
      startOffsetSec: 0.5,
    },
  });

  assert.ok(Math.abs(res.durationSec - 2.4) < 0.02);
  assert.ok(Math.abs(res.outputLufs - -14.0) <= 1.0, `Got ${res.outputLufs} LUFS`);
  assert.ok(res.peakLinear <= PEAK_CEILING_LINEAR + 1e-4);
  assert.ok(res.peakDbTp <= PEAK_CEILING_DBTP + 0.02);
});

test('roughCutEdlStorage round-trips multi-clip fingerprints, brollOverlays, and musicLane cleanly within <= 24 KB', () => {
  const edl: RoughCutEdl = {
    version: 1,
    fileFingerprint: { name: 'clip-1.mp4', sizeBytes: 12_000_000, durationSec: 14.5 },
    clips: [
      { clipId: 'clip-1', fileName: 'clip-1.mp4', sizeBytes: 12_000_000, durationSec: 14.5, role: 'talking_head' },
      { clipId: 'clip-broll', fileName: 'desk.mov', sizeBytes: 8_000_000, durationSec: 4.2, role: 'broll' },
    ],
    brollOverlays: [
      {
        id: 'ov-1',
        clipId: 'clip-broll',
        sourceStartSec: 0.2,
        sourceEndSec: 2.6,
        timelineStartSec: 2.0,
        timelineEndSec: 4.4,
        reason: 'Cutaway',
        enabled: true,
      },
    ],
    musicLane: {
      trackId: 'trk-1',
      sourceType: 'library',
      title: 'Midnight Groove',
      artist: 'Studio',
      streamUrl: '/api/sounds/audio-proxy?url=abc',
      enabled: true,
      duckingEnabled: true,
      baseVolumeDb: -6,
      duckedVolumeDb: -18,
      startOffsetSec: 2.5,
    },
    silenceSettings: { silenceThresholdDb: -34, minSilenceSec: 0.45, paddingMs: 100 },
    voicePreset: 'clean_voice',
    normalizeTo14Lufs: true,
    autoPunchIn: { enabled: true, scalePct: 112 },
    safeZoneOverlay: true,
    segments: [
      { id: 's1', clipId: 'clip-1', startSec: 0.5, endSec: 5.5, kind: 'speech', enabled: true },
    ],
    captions: { enabled: true, stylePreset: 'dna_clean', placement: 'lower_third', cues: [] },
    updatedAt: '2026-12-17T12:00:00.000Z',
  };

  const sanitized = sanitizeRoughCutEdl(edl);
  assert.ok(sanitized);
  assert.equal(sanitized.clips?.length, 2);
  assert.equal(sanitized.brollOverlays?.length, 1);
  assert.equal(sanitized.musicLane?.title, 'Midnight Groove');
  assert.equal(sanitized.musicLane?.duckedVolumeDb, -18);
  assert.equal(sanitized.segments[0].clipId, 'clip-1');
  assert.ok(JSON.stringify(sanitized).length <= MAX_ROUGH_CUT_EDL_BYTES);

  // Blob URLs must NEVER persist in streamUrl
  const withBlob = sanitizeRoughCutEdl({
    ...edl,
    musicLane: { ...edl.musicLane!, sourceType: 'local', streamUrl: 'blob:http://localhost:3000/123' },
  });
  assert.equal(withBlob?.musicLane?.streamUrl, undefined);
});



