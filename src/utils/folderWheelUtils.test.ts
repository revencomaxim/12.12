import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clampFolderWheelScroll,
  computeFocusedFolderIndex,
  computeRotationalCardStyle,
  normalizeWheelDeltaToHorizontalPx,
} from './folderWheelUtils.ts';

test('normalizeWheelDeltaToHorizontalPx maps scroll down/right to positive (right-to-left glide) and up/left to negative', () => {
  assert.ok(normalizeWheelDeltaToHorizontalPx({ deltaX: 0, deltaY: 100 }) > 0);
  assert.ok(normalizeWheelDeltaToHorizontalPx({ deltaX: 80, deltaY: 0 }) > 0);
  assert.ok(normalizeWheelDeltaToHorizontalPx({ deltaX: 0, deltaY: -100 }) < 0);
  assert.ok(normalizeWheelDeltaToHorizontalPx({ deltaX: -80, deltaY: 0 }) < 0);
  // Line-mode scaling (Firefox mouse wheel) amplifies line ticks cleanly
  const linePx = normalizeWheelDeltaToHorizontalPx({ deltaX: 0, deltaY: 3, deltaMode: 1 });
  assert.ok(linePx > 100, `Expected line-mode scroll > 100px, got ${linePx}`);
});

test('clampFolderWheelScroll keeps scroll offset strictly inside [0, maxScrollLeft]', () => {
  assert.equal(clampFolderWheelScroll(-50, 400), 0);
  assert.equal(clampFolderWheelScroll(220, 400), 220);
  assert.equal(clampFolderWheelScroll(900, 400), 400);
  assert.equal(clampFolderWheelScroll(100, 0), 0);
});

test('computeFocusedFolderIndex tracks 1-based position across unlimited folders', () => {
  assert.equal(computeFocusedFolderIndex({ scrollLeft: 0, maxScrollLeft: 1000, totalItems: 12 }), 1);
  assert.equal(computeFocusedFolderIndex({ scrollLeft: 500, maxScrollLeft: 1000, totalItems: 12 }), 7);
  assert.equal(computeFocusedFolderIndex({ scrollLeft: 1000, maxScrollLeft: 1000, totalItems: 12 }), 12);
  assert.equal(computeFocusedFolderIndex({ scrollLeft: 0, maxScrollLeft: 0, totalItems: 3 }), 1);
});

test('computeRotationalCardStyle produces symmetric subtle arc perspective', () => {
  const center = computeRotationalCardStyle(0);
  assert.equal(center.rotateYDeg, 0);
  assert.equal(center.translateYPx, 0);
  assert.equal(center.scale, 1);
  assert.equal(center.opacity, 1);

  const left = computeRotationalCardStyle(-1);
  const right = computeRotationalCardStyle(1);
  assert.equal(left.rotateYDeg, -right.rotateYDeg);
  assert.equal(left.translateYPx, right.translateYPx);
  assert.equal(left.scale, right.scale);
  assert.ok(left.translateYPx > 0);
  assert.ok(left.scale < 1);
});
