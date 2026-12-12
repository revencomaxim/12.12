import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateScrollRevealStep } from './scrollRevealUtils';

test('always keeps header visible near top of page including iOS negative overscroll', () => {
  const atTop = evaluateScrollRevealStep({
    scrollTop: 24,
    clientHeight: 700,
    scrollHeight: 2400,
    prevScrollTop: 10,
    accumulatedDelta: 40,
    isHidden: true,
    headerHasFocusedControl: false,
  });
  assert.equal(atTop.isHidden, false);
  assert.equal(atTop.accumulatedDelta, 0);

  const negativeBounce = evaluateScrollRevealStep({
    scrollTop: -18,
    clientHeight: 700,
    scrollHeight: 2400,
    prevScrollTop: 0,
    accumulatedDelta: 0,
    isHidden: true,
    headerHasFocusedControl: false,
  });
  assert.equal(negativeBounce.isHidden, false);
  assert.equal(negativeBounce.prevScrollTop, 0);
});

test('hides header only past scrollTop > 64 and >= 20px downward travel', () => {
  // Below 64px threshold: does not hide even with 25px delta
  const shallow = evaluateScrollRevealStep({
    scrollTop: 60,
    clientHeight: 700,
    scrollHeight: 2400,
    prevScrollTop: 35,
    accumulatedDelta: 0,
    isHidden: false,
    headerHasFocusedControl: false,
  });
  assert.equal(shallow.isHidden, false);

  // Past 64px, first 12px down: accumulates without hiding yet
  const step1 = evaluateScrollRevealStep({
    scrollTop: 82,
    clientHeight: 700,
    scrollHeight: 2400,
    prevScrollTop: 70,
    accumulatedDelta: 0,
    isHidden: false,
    headerHasFocusedControl: false,
  });
  assert.equal(step1.isHidden, false);
  assert.equal(step1.accumulatedDelta, 12);

  // Another 10px down (total 22px >= 20px): hides cleanly
  const step2 = evaluateScrollRevealStep({
    scrollTop: 92,
    clientHeight: 700,
    scrollHeight: 2400,
    prevScrollTop: step1.prevScrollTop,
    accumulatedDelta: step1.accumulatedDelta,
    isHidden: step1.isHidden,
    headerHasFocusedControl: false,
  });
  assert.equal(step2.isHidden, true);
  assert.equal(step2.accumulatedDelta, 0);
});

test('reveals immediately on >= 12px upward travel and ignores micro-delta snap tremors', () => {
  // Micro-delta (< 3px) does not flicker or change hidden state
  const tremor = evaluateScrollRevealStep({
    scrollTop: 302,
    clientHeight: 700,
    scrollHeight: 2400,
    prevScrollTop: 300,
    accumulatedDelta: 0,
    isHidden: true,
    headerHasFocusedControl: false,
  });
  assert.equal(tremor.isHidden, true);
  assert.equal(tremor.prevScrollTop, 300);

  // 6px up: still below 12px reveal threshold
  const up1 = evaluateScrollRevealStep({
    scrollTop: 294,
    clientHeight: 700,
    scrollHeight: 2400,
    prevScrollTop: 300,
    accumulatedDelta: 0,
    isHidden: true,
    headerHasFocusedControl: false,
  });
  assert.equal(up1.isHidden, true);
  assert.equal(up1.accumulatedDelta, -6);

  // Another 7px up (total 13px >= 12px): reveals immediately
  const up2 = evaluateScrollRevealStep({
    scrollTop: 287,
    clientHeight: 700,
    scrollHeight: 2400,
    prevScrollTop: up1.prevScrollTop,
    accumulatedDelta: up1.accumulatedDelta,
    isHidden: up1.isHidden,
    headerHasFocusedControl: false,
  });
  assert.equal(up2.isHidden, false);
  assert.equal(up2.accumulatedDelta, 0);
});

test('ignores bottom elastic bounce and respects focused header controls', () => {
  // Bottom bounce guard (scrollTop + clientHeight >= scrollHeight - 8)
  const bottomBounce = evaluateScrollRevealStep({
    scrollTop: 1696,
    clientHeight: 700,
    scrollHeight: 2400,
    prevScrollTop: 1710,
    accumulatedDelta: -10,
    isHidden: true,
    headerHasFocusedControl: false,
  });
  assert.equal(bottomBounce.isHidden, true);
  assert.equal(bottomBounce.accumulatedDelta, 0);

  // Focused input/select in header forces visible even on strong downward scroll
  const focused = evaluateScrollRevealStep({
    scrollTop: 400,
    clientHeight: 700,
    scrollHeight: 2400,
    prevScrollTop: 300,
    accumulatedDelta: 40,
    isHidden: false,
    headerHasFocusedControl: true,
  });
  assert.equal(focused.isHidden, false);
  assert.equal(focused.accumulatedDelta, 0);
});
