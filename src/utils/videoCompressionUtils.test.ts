import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CLIENT_VIDEO_COMPRESSION_MAX_DIMENSION_PX,
  CLIENT_VIDEO_COMPRESSION_SIZE_THRESHOLD_BYTES,
  FREE_TIER_MAX_RECOMMENDED_DURATION_SEC,
  computeDownscaledDimensions,
  computeVideoFileSha256,
  evaluateVideoShieldRequirements,
  isVideoOverFreeTierDuration,
} from './videoCompressionUtils.ts';

test('isVideoOverFreeTierDuration flags videos longer than 3 minutes (180s)', () => {
  assert.equal(isVideoOverFreeTierDuration(45), false);
  assert.equal(isVideoOverFreeTierDuration(FREE_TIER_MAX_RECOMMENDED_DURATION_SEC), false);
  assert.equal(isVideoOverFreeTierDuration(181), true);
  assert.equal(isVideoOverFreeTierDuration(240), true);
});

test('computeDownscaledDimensions downscales >720p videos while preserving even aspect dimensions', () => {
  // 1080x1920 vertical Reel downscales to 404x720
  const vertical = computeDownscaledDimensions(1080, 1920, CLIENT_VIDEO_COMPRESSION_MAX_DIMENSION_PX);
  assert.equal(vertical.downscaled, true);
  assert.equal(vertical.height, 720);
  assert.equal(vertical.width % 2, 0);
  assert.ok(vertical.width <= 406);

  // 480x640 video is already <= 720p
  const small = computeDownscaledDimensions(480, 640, CLIENT_VIDEO_COMPRESSION_MAX_DIMENSION_PX);
  assert.equal(small.downscaled, false);
  assert.equal(small.width, 480);
  assert.equal(small.height, 640);
});

test('evaluateVideoShieldRequirements triggers compression on >720p or >16MB and duration warning on >180s', () => {
  const short720 = evaluateVideoShieldRequirements({
    durationSec: 38,
    width: 404,
    height: 720,
    sizeBytes: 6 * 1024 * 1024,
  });
  assert.equal(short720.isOverDurationWarning, false);
  assert.equal(short720.needsCompression, false);

  const highRes4k = evaluateVideoShieldRequirements({
    durationSec: 42,
    width: 2160,
    height: 3840,
    sizeBytes: 10 * 1024 * 1024,
  });
  assert.equal(highRes4k.needsCompression, true);
  assert.equal(highRes4k.targetHeight, 720);

  const oversizedLong = evaluateVideoShieldRequirements({
    durationSec: 215,
    width: 540,
    height: 720,
    sizeBytes: CLIENT_VIDEO_COMPRESSION_SIZE_THRESHOLD_BYTES + 1024,
  });
  assert.equal(oversizedLong.isOverDurationWarning, true);
  assert.equal(oversizedLong.needsCompression, true);
});

test('computeVideoFileSha256 produces deterministic 64-char hex digest for identical binary content', async () => {
  const b1 = new Blob(['sample video binary bytes 12345'], { type: 'video/mp4' });
  const b2 = new Blob(['sample video binary bytes 12345'], { type: 'video/mp4' });
  const b3 = new Blob(['different video binary bytes 99'], { type: 'video/mp4' });

  const h1 = await computeVideoFileSha256(b1);
  const h2 = await computeVideoFileSha256(b2);
  const h3 = await computeVideoFileSha256(b3);

  assert.equal(h1.length, 64);
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
});
