import test from 'node:test';
import assert from 'node:assert/strict';
import { clampSwipeDragOffset, resolveSwipeDrawerSnap } from './swipeDrawerUtils.ts';

test('resolveSwipeDrawerSnap closes open drawer when dragged >= 25% of width/height', () => {
  const closedByThreshold = resolveSwipeDrawerSnap({
    deltaPx: 110,
    velocityPxPerMs: 0.1,
    dimensionPx: 440,
    isOpen: true,
  });
  assert.deepEqual(closedByThreshold, { nextOpen: false, reason: 'threshold' });

  const staysOpenUnderThreshold = resolveSwipeDrawerSnap({
    deltaPx: 100,
    velocityPxPerMs: 0.15,
    dimensionPx: 440,
    isOpen: true,
  });
  assert.deepEqual(staysOpenUnderThreshold, { nextOpen: true, reason: 'snap-back' });
});

test('resolveSwipeDrawerSnap closes on quick flick velocity even below 25%', () => {
  const flickClose = resolveSwipeDrawerSnap({
    deltaPx: 42,
    velocityPxPerMs: 0.62,
    dimensionPx: 440,
    isOpen: true,
  });
  assert.deepEqual(flickClose, { nextOpen: false, reason: 'velocity' });
});

test('resolveSwipeDrawerSnap opens closed drawer when swiped inward past 25% or quick inward flick', () => {
  const openThreshold = resolveSwipeDrawerSnap({
    deltaPx: -120,
    velocityPxPerMs: -0.1,
    dimensionPx: 440,
    isOpen: false,
  });
  assert.deepEqual(openThreshold, { nextOpen: true, reason: 'threshold' });

  const openFlick = resolveSwipeDrawerSnap({
    deltaPx: -36,
    velocityPxPerMs: -0.58,
    dimensionPx: 440,
    isOpen: false,
  });
  assert.deepEqual(openFlick, { nextOpen: true, reason: 'velocity' });

  const stayClosed = resolveSwipeDrawerSnap({
    deltaPx: -24,
    velocityPxPerMs: -0.1,
    dimensionPx: 440,
    isOpen: false,
  });
  assert.deepEqual(stayClosed, { nextOpen: false, reason: 'snap-back' });
});

test('clampSwipeDragOffset applies subtle rubber-band resistance on over-drag', () => {
  assert.equal(clampSwipeDragOffset(180, 440, true), 180);
  assert.equal(clampSwipeDragOffset(900, 440, true), 440);
  const rubber = clampSwipeDragOffset(-100, 440, true, 36);
  assert.equal(rubber, -22);
});
