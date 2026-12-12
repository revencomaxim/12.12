import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_GUIDED_DOCK_LAYOUT,
  computeClampedDockPosition,
  sanitizeGuidedDockLayout,
} from './guidedDockUtils';

test('sanitizeGuidedDockLayout validates orientation and numeric coordinates safely', () => {
  assert.deepEqual(sanitizeGuidedDockLayout(null), DEFAULT_GUIDED_DOCK_LAYOUT);
  assert.deepEqual(sanitizeGuidedDockLayout({ orientation: 'diagonal', x: 'bad', y: NaN }), {
    orientation: 'horizontal',
    x: null,
    y: null,
  });
  assert.deepEqual(sanitizeGuidedDockLayout({ orientation: 'vertical', x: 140.4, y: 220.6 }), {
    orientation: 'vertical',
    x: 140,
    y: 221,
  });
});

test('computeClampedDockPosition clamps dragged dock cleanly inside viewport bounds for both orientations', () => {
  // Horizontal dock dragged past right/bottom edges
  const clampedRightBottom = computeClampedDockPosition({
    x: 2000,
    y: 1200,
    dockWidth: 520,
    dockHeight: 52,
    containerWidth: 1280,
    containerHeight: 720,
  });
  assert.equal(clampedRightBottom.x, 1280 - 520 - 12);
  assert.equal(clampedRightBottom.y, 720 - 52 - 12);

  // Vertical dock dragged past top/left edges
  const clampedTopLeft = computeClampedDockPosition({
    x: -100,
    y: -40,
    dockWidth: 196,
    dockHeight: 240,
    containerWidth: 1280,
    containerHeight: 720,
  });
  assert.equal(clampedTopLeft.x, 12);
  assert.equal(clampedTopLeft.y, 12);

  // Free placement inside canvas stays exact
  const free = computeClampedDockPosition({
    x: 320,
    y: 180,
    dockWidth: 196,
    dockHeight: 240,
    containerWidth: 1280,
    containerHeight: 720,
  });
  assert.deepEqual(free, { x: 320, y: 180 });
});
