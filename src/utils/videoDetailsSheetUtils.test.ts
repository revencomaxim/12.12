import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSheetBackdropOpacity,
  evaluateSwipeMinimizeMove,
  shouldCommitSwipeMinimize,
} from './videoDetailsSheetUtils';

test('handle drag engages immediately on downward finger movement', () => {
  const res = evaluateSwipeMinimizeMove({
    startY: 100,
    startX: 200,
    currentY: 104,
    currentX: 201,
    startedFromHandle: true,
    bodyScrollTop: 240,
    isDragging: false,
  });
  assert.equal(res.isDragging, true);
  assert.equal(res.offsetY, 4);
  assert.equal(res.shouldPreventDefault, true);
});

test('modal body drag does not engage when bodyScrollTop > 0 or scrolling upward', () => {
  const scrolledBody = evaluateSwipeMinimizeMove({
    startY: 200,
    startX: 180,
    currentY: 240,
    currentX: 180,
    startedFromHandle: false,
    bodyScrollTop: 12,
    isDragging: false,
  });
  assert.equal(scrolledBody.isDragging, false);
  assert.equal(scrolledBody.offsetY, 0);
  assert.equal(scrolledBody.shouldPreventDefault, false);

  const upwardScroll = evaluateSwipeMinimizeMove({
    startY: 200,
    startX: 180,
    currentY: 160,
    currentX: 180,
    startedFromHandle: false,
    bodyScrollTop: 0,
    isDragging: false,
  });
  assert.equal(upwardScroll.isDragging, false);
  assert.equal(upwardScroll.shouldPreventDefault, false);
});

test('modal body drag engages at scrollTop <= 0 only with clear downward vertical intent', () => {
  const diagonalHorizontal = evaluateSwipeMinimizeMove({
    startY: 200,
    startX: 180,
    currentY: 220,
    currentX: 210,
    startedFromHandle: false,
    bodyScrollTop: 0,
    isDragging: false,
  });
  assert.equal(diagonalHorizontal.isDragging, false);

  const clearDownward = evaluateSwipeMinimizeMove({
    startY: 200,
    startX: 180,
    currentY: 218,
    currentX: 184,
    startedFromHandle: false,
    bodyScrollTop: 0,
    isDragging: false,
  });
  assert.equal(clearDownward.isDragging, true);
  assert.equal(clearDownward.offsetY, 18);
  assert.equal(clearDownward.shouldPreventDefault, true);
});

test('commit threshold respects distance > 110px and fast flick velocity > 0.55 px/ms', () => {
  assert.equal(shouldCommitSwipeMinimize(115, 600), true);
  assert.equal(shouldCommitSwipeMinimize(90, 400), false);
  assert.equal(shouldCommitSwipeMinimize(60, 80), true); // 0.75 px/ms flick
  assert.equal(shouldCommitSwipeMinimize(8, 10), false); // too short to be a flick
});

test('backdrop opacity dims proportionally from 1 down to 0.25', () => {
  assert.equal(computeSheetBackdropOpacity(0), 1);
  assert.equal(computeSheetBackdropOpacity(-10), 1);
  const mid = computeSheetBackdropOpacity(160);
  assert.ok(mid > 0.6 && mid < 0.65);
  assert.equal(computeSheetBackdropOpacity(400), 0.25);
});
