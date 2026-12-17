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
import { analyzeRoughCutAudio } from '../../../server/roughCutAnalyzeService.ts';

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
