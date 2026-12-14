import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BOARD_LEFT_DOCK_CLEARANCE_PX,
  BOARD_TOP_CHROME_CLEARANCE_PX,
  DEFAULT_BOARD_VIEWPORT,
  computeBoardFitViewport,
  ensureBoardDesktopSafeViewport,
  ensureBoardTopClearanceViewport,
  hasExceededDragThreshold,
  instantiateBoardFromTemplate,
} from './aiBoardUtils';
import { BOARD_TEMPLATES } from '../data/aiBoardTemplates';

describe('Fix Pass P3-B — AI Agent Board top framing & drag threshold helpers', () => {
  it('computes board fit viewport with >= 124px top clearance and >= 148px desktop left clearance', () => {
    const board = instantiateBoardFromTemplate({
      template: BOARD_TEMPLATES[0],
      brandId: 'brand-test',
    });

    assert.ok(BOARD_TOP_CHROME_CLEARANCE_PX >= 124);
    assert.ok(BOARD_LEFT_DOCK_CLEARANCE_PX >= 148);
    assert.ok(board.viewport.y >= 96);

    for (const [w, h] of [
      [1440, 900],
      [1280, 800],
      [961, 800],
    ]) {
      const fit = computeBoardFitViewport(board, w, h);
      const minWorldX = Math.min(
        ...board.groups.map((g) => g.x),
        ...board.nodes.map((n) => n.x)
      );
      const minWorldY = Math.min(
        ...board.groups.map((g) => g.y),
        ...board.nodes.map((n) => n.y)
      );
      const leftScreenX = fit.x + minWorldX * fit.zoom;
      const topScreenY = fit.y + minWorldY * fit.zoom;
      assert.ok(
        topScreenY >= BOARD_TOP_CHROME_CLEARANCE_PX - 1,
        `Expected top screen y (${topScreenY}) at ${w}px to clear ${BOARD_TOP_CHROME_CLEARANCE_PX}px`
      );
      assert.ok(
        leftScreenX >= BOARD_LEFT_DOCK_CLEARANCE_PX - 1,
        `Expected left screen x (${leftScreenX}) at ${w}px to clear ${BOARD_LEFT_DOCK_CLEARANCE_PX}px`
      );
    }
  });

  it('migrates untouched legacy default viewports (y <= 36 with x = 40|56) without altering user-panned viewports', () => {
    const legacy1 = ensureBoardTopClearanceViewport({ x: 40, y: 36, zoom: 0.86 });
    assert.deepEqual(legacy1, { x: 40, y: 104, zoom: 0.86 });

    const legacy2 = ensureBoardTopClearanceViewport({ x: 56, y: 18, zoom: 0.84 });
    assert.deepEqual(legacy2, { x: 56, y: 104, zoom: 0.84 });

    const desktopSafe = ensureBoardDesktopSafeViewport({ x: 40, y: 104, zoom: 0.84 }, { isDesktop: true });
    assert.deepEqual(desktopSafe, { x: 128, y: 104, zoom: 0.84 });

    const mobileUnchanged = ensureBoardDesktopSafeViewport({ x: 40, y: 104, zoom: 0.84 }, { isDesktop: false });
    assert.deepEqual(mobileUnchanged, { x: 40, y: 104, zoom: 0.84 });

    const customPan = ensureBoardTopClearanceViewport({ x: -120, y: -45, zoom: 1.1 });
    assert.deepEqual(customPan, { x: -120, y: -45, zoom: 1.1 });

    const fallback = ensureBoardTopClearanceViewport(null);
    assert.deepEqual(fallback, DEFAULT_BOARD_VIEWPORT);
  });

  it('distinguishes click-to-edit (<= 4px) from pointer drag (> 4px) on node titles', () => {
    assert.equal(hasExceededDragThreshold(100, 100, 100, 100), false);
    assert.equal(hasExceededDragThreshold(100, 100, 103, 102), false); // hypot ~3.6px
    assert.equal(hasExceededDragThreshold(100, 100, 104, 103), true); // hypot 5px > 4px
    assert.equal(hasExceededDragThreshold(200, 150, 208, 150), true);
  });
});
