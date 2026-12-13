import test from 'node:test';
import assert from 'node:assert/strict';
import { getTrackPeakStartSec } from './audioClipUtils';
import { isAdminUser } from './adminAccess';

test('getTrackPeakStartSec prioritizes stored peak/highlight timestamps and clamps safely on 30s previews', () => {
  // Stored positive highlight_start_ms within full track duration
  assert.equal(
    getTrackPeakStartSec({ duration_ms: 140_000, highlight_start_ms: 52_000 }, 140),
    52
  );

  // Stored explicit peakStartSec takes priority
  assert.equal(
    getTrackPeakStartSec({ peakStartSec: 18.4, highlight_start_ms: 40_000 }, 60),
    18.4
  );

  // Critical 30s iTunes fallback preview clamp: IG highlight at 48s on a 30s loaded preview clamps to ~10.5s
  assert.equal(
    getTrackPeakStartSec({ duration_ms: 210_000, highlight_start_ms: 48_000 }, 30),
    10.5
  );

  // Peak within last 3 seconds of a 30s preview (e.g. 28s) clamps cleanly instead of jumping to the end
  assert.equal(
    getTrackPeakStartSec({ peakStartSec: 28 }, 30),
    10.5
  );

  // No stored peak falls back to ~32% of loaded duration
  assert.equal(getTrackPeakStartSec({ duration_ms: 30_000 }, 30), 9.6);
  assert.equal(getTrackPeakStartSec({ duration_ms: 140_000 }, 140), 44.8);

  // Very short clip safety (never negative or past duration)
  const shortPeak = getTrackPeakStartSec({ highlight_start_ms: 15_000 }, 5);
  assert.ok(shortPeak >= 0 && shortPeak < 5);
});

test('isAdminUser grants access only to aiorevenco@gmail.com and VITE_ADMIN_EMAILS allowlist', () => {
  assert.equal(isAdminUser('aiorevenco@gmail.com', ''), true);
  assert.equal(isAdminUser('  AIOREVENCO@GMAIL.COM  ', ''), true);
  assert.equal(isAdminUser('creator@example.com', ''), false);
  assert.equal(isAdminUser(null, ''), false);
  assert.equal(isAdminUser(undefined, ''), false);

  // Comma-separated VITE_ADMIN_EMAILS merge
  assert.equal(
    isAdminUser('ops@youtumax.com', 'admin@youtumax.com, ops@youtumax.com '),
    true
  );
  assert.equal(
    isAdminUser('guest@youtumax.com', 'admin@youtumax.com, ops@youtumax.com '),
    false
  );
});
