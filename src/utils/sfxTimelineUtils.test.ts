import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSeekTimeSec,
  computeTimelineProgress,
  formatAuthoritativeSfxDuration,
  isValidAudioDuration,
  resolveAuthoritativeDurationSec,
  SfxTimelineSessionController,
  type RafDriver,
} from './sfxTimelineUtils.ts';
import { parseHttpByteRange } from '../../server/sfxService.ts';

function createManualRafDriver(): RafDriver & {
  pendingCount: () => number;
  cancelledIds: number[];
  stepFrame: () => boolean;
} {
  let nextId = 1;
  const callbacks = new Map<number, () => void>();
  const cancelledIds: number[] = [];

  return {
    requestFrame(cb) {
      const id = nextId++;
      callbacks.set(id, cb);
      return id;
    },
    cancelFrame(id) {
      if (callbacks.delete(id)) {
        cancelledIds.push(id);
      }
    },
    pendingCount() {
      return callbacks.size;
    },
    cancelledIds,
    stepFrame() {
      const first = callbacks.entries().next();
      if (first.done) return false;
      const [id, cb] = first.value;
      callbacks.delete(id);
      cb();
      return true;
    },
  };
}

describe('Sound Effects Timeline — Authoritative Duration & Progress Sync', () => {
  it('computes exact progress for short (0.85s) and long (12.4s) SFX, reaching 0.5 at midpoint and clamping to 1.0 on ended', () => {
    // 0.85s short SFX
    assert.equal(
      computeTimelineProgress({ currentTimeSec: 0, effectiveDurationSec: 0.85 }),
      0
    );
    assert.equal(
      computeTimelineProgress({ currentTimeSec: 0.425, effectiveDurationSec: 0.85 }),
      0.5
    );
    assert.equal(
      computeTimelineProgress({ currentTimeSec: 0.85, effectiveDurationSec: 0.85 }),
      1
    );
    assert.equal(
      computeTimelineProgress({ currentTimeSec: 0.84, effectiveDurationSec: 0.85, ended: true }),
      1
    );

    // 12.4s longer SFX
    assert.equal(
      computeTimelineProgress({ currentTimeSec: 6.2, effectiveDurationSec: 12.4 }),
      0.5
    );
    assert.equal(
      computeTimelineProgress({ currentTimeSec: 12.9, effectiveDurationSec: 12.4 }),
      1
    );
    assert.equal(
      computeTimelineProgress({ currentTimeSec: 12.2, effectiveDurationSec: 12.4, ended: true }),
      1
    );

    // Displayed duration uses authoritative duration over stale DB duration_ms
    assert.equal(formatAuthoritativeSfxDuration(0.85, 2400), '850ms');
    assert.equal(formatAuthoritativeSfxDuration(12.4, 3000), '12.4s');
    assert.equal(formatAuthoritativeSfxDuration(null, 1500), '1.50s');
    assert.equal(formatAuthoritativeSfxDuration(NaN, null), '—');
  });

  it('guards against NaN, Infinity, and 0 initial durations and smoothly recalibrates on durationchange / decoded AudioBuffer', () => {
    assert.equal(isValidAudioDuration(NaN), false);
    assert.equal(isValidAudioDuration(Infinity), false);
    assert.equal(isValidAudioDuration(-Infinity), false);
    assert.equal(isValidAudioDuration(0), false);
    assert.equal(isValidAudioDuration(-2), false);
    assert.equal(isValidAudioDuration(0.3), true);

    assert.equal(
      computeTimelineProgress({ currentTimeSec: 0.5, effectiveDurationSec: NaN }),
      0
    );
    assert.equal(
      computeTimelineProgress({ currentTimeSec: 0.5, effectiveDurationSec: Infinity }),
      0
    );
    assert.equal(
      computeTimelineProgress({ currentTimeSec: 0.5, effectiveDurationSec: 0 }),
      0
    );

    const raf = createManualRafDriver();
    const controller = new SfxTimelineSessionController({ raf });
    const seq = controller.beginTrack('sfx-vbr', null, 'loading');

    // Initial audio.duration is NaN / Infinity / 0 — must never corrupt progress
    assert.equal(controller.recordDuration(seq, NaN), false);
    assert.equal(controller.recordDuration(seq, Infinity), false);
    assert.equal(controller.recordDuration(seq, 0), false);

    let fakeTime = 0.4;
    let fakeMediaDuration = Number.POSITIVE_INFINITY;
    let fakeEnded = false;

    controller.startLoop(seq, () => ({
      currentTimeSec: fakeTime,
      mediaDurationSec: fakeMediaDuration,
      paused: false,
      ended: fakeEnded,
    }));

    assert.equal(controller.getState().progress, 0);
    assert.equal(Number.isNaN(controller.getState().progress), false);

    // Browser fires durationchange with finite 2.0s while currentTime is 0.5s
    fakeTime = 0.5;
    fakeMediaDuration = 2.0;
    assert.equal(
      controller.recordDuration(seq, fakeMediaDuration, {
        source: 'media',
        currentTimeSec: fakeTime,
      }),
      true
    );
    assert.equal(controller.getState().effectiveDurationSec, 2.0);
    assert.equal(controller.getState().hasAuthoritativeDuration, true);
    assert.equal(controller.getState().progress, 0.25);

    // Decoded AudioBuffer reports exact sample-accurate 1.6s (overrides VBR 2.0s estimate)
    fakeTime = 0.8;
    assert.equal(
      controller.recordDuration(seq, 1.6, {
        source: 'decoded',
        currentTimeSec: fakeTime,
      }),
      true
    );
    assert.equal(controller.getState().effectiveDurationSec, 1.6);
    assert.equal(controller.getState().progress, 0.5);

    // Next RAF tick uses decoded 1.6s and reaches 1.0 cleanly on ended
    fakeTime = 1.6;
    fakeEnded = true;
    raf.stepFrame();
    assert.equal(controller.getState().progress, 1);
    assert.equal(controller.getState().status, 'ended');
    assert.equal(raf.pendingCount(), 0);
  });

  it('switches rapidly from Track A (10s) to Track B (1.5s), cancelling Track A loop, resetting progress, and isolating durations', () => {
    const raf = createManualRafDriver();
    const controller = new SfxTimelineSessionController({ raf });

    // Start Track A (10s)
    const seqA = controller.beginTrack('track-a', 10_000, 'loading');
    controller.recordDuration(seqA, 10.0, { source: 'media', currentTimeSec: 0 });

    let timeA = 4.0;
    controller.startLoop(seqA, () => ({
      currentTimeSec: timeA,
      mediaDurationSec: 10.0,
      paused: false,
      ended: false,
    }));

    assert.equal(controller.getState().activeTrackId, 'track-a');
    assert.equal(controller.getState().progress, 0.4);
    assert.equal(raf.pendingCount(), 1);
    assert.equal(controller.isLoopActive(), true);

    // Rapidly switch to Track B (1.5s, DB metadata stale at 8000ms)
    const seqB = controller.beginTrack('track-b', 8_000, 'loading');
    assert.equal(raf.pendingCount(), 0, 'Track A RAF loop must be cancelled immediately');
    assert.equal(raf.cancelledIds.length, 1);
    assert.equal(controller.getState().activeTrackId, 'track-b');
    assert.equal(controller.getState().progress, 0);

    // Late stale events from Track A must be completely ignored
    assert.equal(controller.recordDuration(seqA, 10.0, { currentTimeSec: 9.0 }), false);
    assert.equal(controller.end(seqA, 10.0), false);
    assert.equal(controller.getState().activeTrackId, 'track-b');
    assert.equal(controller.getState().progress, 0);

    // Track B loads real 1.5s metadata (overriding stale 8000ms DB estimate)
    assert.equal(
      controller.recordDuration(seqB, 1.5, { source: 'media', currentTimeSec: 0 }),
      true
    );
    assert.equal(controller.getState().effectiveDurationSec, 1.5);

    let timeB = 0.75;
    controller.startLoop(seqB, () => ({
      currentTimeSec: timeB,
      mediaDurationSec: 1.5,
      paused: false,
      ended: false,
    }));
    assert.equal(controller.getState().progress, 0.5);

    // Advance to Track B end (1.5s)
    timeB = 1.5;
    raf.stepFrame();
    assert.equal(controller.getState().progress, 1);
    controller.end(seqB, 1.5);
    assert.equal(controller.getState().status, 'ended');
    assert.equal(raf.pendingCount(), 0);
  });

  it('handles pause/resume and clamped timeline seeking strictly against effectiveDuration', () => {
    const raf = createManualRafDriver();
    const controller = new SfxTimelineSessionController({ raf });
    const seq = controller.beginTrack('track-seek', 4_000, 'loading');
    controller.recordDuration(seq, 2.0, { source: 'media', currentTimeSec: 0 });

    let curTime = 0.5;
    controller.startLoop(seq, () => ({
      currentTimeSec: curTime,
      mediaDurationSec: 2.0,
      paused: false,
      ended: false,
    }));
    assert.equal(controller.getState().progress, 0.25);
    assert.equal(raf.pendingCount(), 1);

    // Pause cancels RAF loop and freezes progress
    assert.equal(controller.pause(seq, 0.5), true);
    assert.equal(controller.getState().status, 'paused');
    assert.equal(controller.getState().progress, 0.25);
    assert.equal(raf.pendingCount(), 0);

    // Seek to 75% -> 1.5s (clamped strictly to [0, 2.0])
    const seek = controller.seekToRatio(0.75);
    assert.deepEqual(seek, { targetSec: 1.5, progress: 0.75 });
    assert.equal(computeSeekTimeSec(-0.5, 2.0), 0);
    assert.equal(computeSeekTimeSec(1.8, 2.0), 2.0);
    assert.equal(computeSeekTimeSec(0.5, NaN), null);

    // Resume from 1.5s restarts RAF cleanly
    curTime = 1.5;
    controller.startLoop(seq, () => ({
      currentTimeSec: curTime,
      mediaDurationSec: 2.0,
      paused: false,
      ended: false,
    }));
    assert.equal(controller.getState().status, 'playing');
    assert.equal(controller.getState().progress, 0.75);
    assert.equal(raf.pendingCount(), 1);

    // Resolve priority order check
    assert.deepEqual(
      resolveAuthoritativeDurationSec({
        decodedDurationSec: 1.23,
        mediaDurationSec: 1.4,
        cachedRealDurationSec: 1.5,
        fallbackDurationMs: 5000,
      }),
      { durationSec: 1.23, isAuthoritative: true }
    );
  });
});

describe('Audio Proxy RFC 7233 Byte-Range Parsing', () => {
  it('parses standard, open-ended, clamped, and suffix byte ranges cleanly and rejects invalid ranges', () => {
    assert.deepEqual(parseHttpByteRange('bytes=0-99', 1000), {
      satisfiable: true,
      start: 0,
      end: 99,
    });
    assert.deepEqual(parseHttpByteRange('bytes=200-', 1000), {
      satisfiable: true,
      start: 200,
      end: 999,
    });
    assert.deepEqual(parseHttpByteRange('bytes=0-99999', 1000), {
      satisfiable: true,
      start: 0,
      end: 999,
    });
    // Suffix range (last 256 bytes, used by browsers probing audio trailers)
    assert.deepEqual(parseHttpByteRange('bytes=-256', 1000), {
      satisfiable: true,
      start: 744,
      end: 999,
    });
    assert.deepEqual(parseHttpByteRange('bytes=-5000', 1000), {
      satisfiable: true,
      start: 0,
      end: 999,
    });

    // Unsatisfiable / malformed ranges -> 416
    assert.deepEqual(parseHttpByteRange('bytes=1000-', 1000), { satisfiable: false });
    assert.deepEqual(parseHttpByteRange('bytes=500-200', 1000), { satisfiable: false });
    assert.deepEqual(parseHttpByteRange('bytes=-0', 1000), { satisfiable: false });
    assert.deepEqual(parseHttpByteRange('items=0-10', 1000), { satisfiable: false });
  });
});
