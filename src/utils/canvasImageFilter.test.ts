import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyEdgeClampedGaussianBlurRgba,
  applyImageAdjustmentsToImageData,
  applyToneAdjustmentsToRgba,
  computeGaussianBoxRadii,
  computeScaledBlurRadiusPx,
  hasActiveImageAdjustments,
} from './canvasImageFilter';

test('hasActiveImageAdjustments detects defaults vs active tone or blur edits', () => {
  assert.equal(hasActiveImageAdjustments(undefined), false);
  assert.equal(
    hasActiveImageAdjustments({ brightness: 100, contrast: 100, saturation: 100, blur: 0 }),
    false
  );
  assert.equal(
    hasActiveImageAdjustments({ brightness: 100, contrast: 100, saturation: 100, blur: 2.5 }),
    true
  );
  assert.equal(
    hasActiveImageAdjustments({ brightness: 118, contrast: 100, saturation: 100, blur: 0 }),
    true
  );
  assert.equal(
    hasActiveImageAdjustments({ brightness: 100, contrast: 100, saturation: 0, blur: 0 }),
    true
  );
});

test('computeScaledBlurRadiusPx scales preview blur proportionally to export dimensions', () => {
  assert.equal(computeScaledBlurRadiusPx(0, 1080, '4:5'), 0);
  const scaled4x5 = computeScaledBlurRadiusPx(6, 1080, '4:5');
  assert.ok(scaled4x5 > 14 && scaled4x5 < 15.5, `Expected ~14.73px, got ${scaled4x5}`);

  const scaled16x9 = computeScaledBlurRadiusPx(6, 1920, '16:9');
  assert.ok(scaled16x9 > 16.5 && scaled16x9 < 17.5, `Expected ~16.94px, got ${scaled16x9}`);
});

test('applyToneAdjustmentsToRgba applies brightness, contrast, and desaturation cleanly', () => {
  // Brighten pure grey (100, 100, 100) by 150% -> 150
  const brightPixels = new Uint8ClampedArray([100, 100, 100, 255]);
  applyToneAdjustmentsToRgba(brightPixels, { brightness: 150, contrast: 100, saturation: 100 });
  assert.deepEqual(Array.from(brightPixels), [150, 150, 150, 255]);

  // Full desaturation turns pure red (200, 20, 20) into uniform luminance grey
  const satPixels = new Uint8ClampedArray([200, 20, 20, 255]);
  applyToneAdjustmentsToRgba(satPixels, { brightness: 100, contrast: 100, saturation: 0 });
  assert.equal(satPixels[0], satPixels[1]);
  assert.equal(satPixels[1], satPixels[2]);
  assert.ok(satPixels[0] > 40 && satPixels[0] < 80);
  assert.equal(satPixels[3], 255);
});

test('applyEdgeClampedGaussianBlurRgba blurs sharp high-contrast step without dark border halos', () => {
  assert.ok(computeGaussianBoxRadii(6, 3).length >= 1);

  // 20x10 split black (left half) / white (right half) opaque image
  const w = 20;
  const h = 10;
  const pixels = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const val = x < 10 ? 0 : 255;
      pixels[idx] = val;
      pixels[idx + 1] = val;
      pixels[idx + 2] = val;
      pixels[idx + 3] = 255;
    }
  }

  applyEdgeClampedGaussianBlurRgba(pixels, w, h, 3);

  // Pixels at the center boundary (x=9 and x=10) must be smoothly blended, no longer pure 0/255
  const midRow = 5 * w * 4;
  const leftOfSeam = pixels[midRow + 9 * 4];
  const rightOfSeam = pixels[midRow + 10 * 4];
  assert.ok(leftOfSeam > 30 && leftOfSeam < 130, `Expected blurred seam left, got ${leftOfSeam}`);
  assert.ok(rightOfSeam > 125 && rightOfSeam < 225, `Expected blurred seam right, got ${rightOfSeam}`);

  // Far right corner must stay pure white & opaque (edge clamping prevents dark/transparent border)
  const rightEdge = pixels[midRow + (w - 1) * 4];
  const rightEdgeAlpha = pixels[midRow + (w - 1) * 4 + 3];
  assert.ok(rightEdge >= 245, `Expected clamped right edge >=245, got ${rightEdge}`);
  assert.equal(rightEdgeAlpha, 255);
});

test('applyImageAdjustmentsToImageData combines tone + blur in one pass', () => {
  const w = 12;
  const h = 12;
  const pixels = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < pixels.length; i += 4) {
    const x = (i / 4) % w;
    pixels[i] = x < 6 ? 220 : 40;
    pixels[i + 1] = 40;
    pixels[i + 2] = 40;
    pixels[i + 3] = 255;
  }

  applyImageAdjustmentsToImageData(
    pixels,
    w,
    h,
    { brightness: 110, contrast: 110, saturation: 0, blur: 4 },
    4
  );

  // Desaturated + blurred -> all channels equal and middle seam smoothed
  const midLeft = (6 * w + 5) * 4;
  const midRight = (6 * w + 6) * 4;
  assert.equal(pixels[midLeft], pixels[midLeft + 1]);
  assert.equal(pixels[midLeft + 1], pixels[midLeft + 2]);
  assert.ok(Math.abs(pixels[midLeft] - pixels[midRight]) < 40);
});
