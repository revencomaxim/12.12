import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  autoSuggestSfxCuesForTimeline,
  createSfxCue,
  mixSfxCuesIntoStereoChannels,
  sanitizeSfxCues,
  synthesizeSfxCueSamples,
  type SfxCueKind,
} from './sfxLayerEngine';
import { computeCaptionAnimationFrame, type CaptionCue } from './captionEngine';
import { computeSegmentPunchInMap } from './punchInPlanner';
import type { RoughCutSegment } from './audioSilenceAnalyzer';

function makeSegment(id: string, startSec: number, endSec: number, enabled = true): RoughCutSegment {
  return {
    id,
    startSec,
    endSec,
    enabled,
    kind: enabled ? 'speech' : 'silence',
  };
}

describe('Video Editor — SFX Layer Engine, Animated Captions & Zoom Cut Modes', () => {
  it('synthesizes bounded, non-silent deterministic PCM for all 5 SFX cue kinds', () => {
    const kinds: SfxCueKind[] = ['whoosh', 'riser', 'pop', 'hit', 'chime'];
    for (const kind of kinds) {
      const samples = synthesizeSfxCueSamples(kind, 48_000);
      assert.ok(samples.length > 1000, `expected PCM samples for ${kind}`);
      let maxAbs = 0;
      for (let i = 0; i < samples.length; i += 1) {
        const v = Math.abs(samples[i]);
        assert.ok(Number.isFinite(v), `expected finite sample for ${kind}`);
        if (v > maxAbs) maxAbs = v;
      }
      assert.ok(maxAbs > 0.05 && maxAbs <= 1.0, `expected bounded audible peak for ${kind}, got ${maxAbs}`);
    }
  });

  it('auto-suggests Hook Riser, jump-cut Whooshes, mid Pop, and Payoff Chime', () => {
    const segments: RoughCutSegment[] = [
      makeSegment('s1', 0, 3, true),
      makeSegment('g1', 3, 4, false),
      makeSegment('s2', 4, 8, true),
      makeSegment('g2', 8, 9, false),
      makeSegment('s3', 9, 13, true),
      makeSegment('g3', 13, 14, false),
      makeSegment('s4', 14, 18, true),
    ];
    const cues = autoSuggestSfxCuesForTimeline(segments, 15);
    assert.ok(cues.length >= 4);
    assert.equal(cues[0].kind, 'riser');
    assert.ok(cues.some((c) => c.kind === 'whoosh'));
    assert.ok(cues.some((c) => c.kind === 'chime'));
  });

  it('mixes active SFX cues cleanly into stereo buffers while skipping disabled cues', () => {
    const sampleRate = 24_000;
    const totalSamples = sampleRate * 3;
    const left = new Float32Array(totalSamples);
    const right = new Float32Array(totalSamples);

    const activeCue = createSfxCue('hit', 0.5, 1);
    const disabledCue = { ...createSfxCue('chime', 2.0, 2), enabled: false };
    const [outL, outR] = mixSfxCuesIntoStereoChannels(left, right, sampleRate, [
      activeCue,
      disabledCue,
    ]);

    let activeEnergy = 0;
    for (let i = Math.floor(0.5 * sampleRate); i < Math.floor(0.8 * sampleRate); i += 1) {
      activeEnergy += Math.abs(outL[i]) + Math.abs(outR[i]);
    }
    let mutedEnergy = 0;
    for (let i = Math.floor(2.0 * sampleRate); i < Math.floor(2.5 * sampleRate); i += 1) {
      mutedEnergy += Math.abs(outL[i]) + Math.abs(outR[i]);
    }

    assert.ok(activeEnergy > 10, 'expected mixed SFX energy at active cue timestamp');
    assert.equal(mutedEnergy, 0, 'expected disabled cue to contribute zero energy');
  });

  it('sanitizes persisted SFX cues defensively and clamps gain bounds', () => {
    const cleaned = sanitizeSfxCues([
      { id: 'ok', kind: 'pop', label: 'Pop', timeSec: 1.5, durationSec: 0.2, volumeDb: 12 },
      { id: 'fallback', kind: 'unknown_kind', timeSec: -4, volumeDb: -80 },
      null,
    ]);
    assert.equal(cleaned.length, 2);
    assert.equal(cleaned[0].kind, 'whoosh');
    assert.equal(cleaned[0].timeSec, 0);
    assert.equal(cleaned[0].volumeDb, -24);
    assert.equal(cleaned[1].kind, 'pop');
    assert.equal(cleaned[1].volumeDb, 0);
  });

  it('computes distinct motion frames for pop, slide_up, karaoke_glow, and none caption animations', () => {
    const cue: CaptionCue = {
      id: 'cue-1',
      startSec: 1.0,
      endSec: 2.5,
      text: 'STOP SCROLLING RIGHT NOW',
    };

    const popStart = computeCaptionAnimationFrame(cue, 1.04, 'pop');
    assert.ok(popStart.blockScale !== 1, 'expected pop animation scale overshoot near cue entry');

    const slideStart = computeCaptionAnimationFrame(cue, 1.03, 'slide_up');
    assert.ok(slideStart.translateYPx > 0, 'expected slide_up vertical offset near cue entry');

    const glowMid = computeCaptionAnimationFrame(cue, 1.5, 'karaoke_glow');
    assert.ok(glowMid.glowBlurPx >= 10, 'expected karaoke_glow halo');

    const noneMid = computeCaptionAnimationFrame(cue, 1.02, 'none');
    assert.equal(noneMid.blockScale, 1);
    assert.equal(noneMid.translateYPx, 0);
    assert.equal(noneMid.opacity, 1);
  });

  it('computes segment zoom cuts across alternating_cuts, hook_punch, and dynamic_beats modes', () => {
    const segments: RoughCutSegment[] = [
      makeSegment('s1', 0, 3, true),
      makeSegment('g1', 3, 3.5, false),
      makeSegment('s2', 3.5, 6.5, true),
      makeSegment('g2', 6.5, 7, false),
      makeSegment('s3', 7, 10, true),
      makeSegment('g3', 10, 10.5, false),
      makeSegment('s4', 10.5, 13.5, true),
    ];

    const alt = computeSegmentPunchInMap(segments, {
      enabled: true,
      scalePct: 116,
      mode: 'alternating_cuts',
    });
    assert.equal(alt['s1'], 1);
    assert.equal(alt['s2'], 1.16);

    const hook = computeSegmentPunchInMap(segments, {
      enabled: true,
      scalePct: 116,
      mode: 'hook_punch',
    });
    assert.equal(hook['s1'], 1.16);
    assert.equal(hook['s2'], 1);
    assert.equal(hook['s4'], 1.16);

    const dynamic = computeSegmentPunchInMap(segments, {
      enabled: true,
      scalePct: 112,
      mode: 'dynamic_beats',
    });
    assert.equal(dynamic['s1'], 1);
    assert.equal(dynamic['s2'], 1.12);
    assert.equal(dynamic['s3'], 1);
    assert.equal(dynamic['s4'], 1.12);
  });
});
