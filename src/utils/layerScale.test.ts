import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  LAYER_CLASS,
  LAYER_SCALE,
  closeOverlayEntry,
  computeAnchoredPopoverPosition,
  hasActiveModalOverlay,
  openOverlayEntry,
  type OverlayRegistryEntry,
} from './layerScale';

describe('LAYER_SCALE & Site-Wide Overlay Architecture', () => {
  it('enforces strict monotonic layer ordering with CANVAS_HUD below chrome, drawers, popovers, and modals', () => {
    assert.ok(LAYER_SCALE.CANVAS_NODES < LAYER_SCALE.CANVAS_HUD);
    assert.ok(LAYER_SCALE.CANVAS_HUD < LAYER_SCALE.APP_CHROME);
    assert.ok(LAYER_SCALE.APP_CHROME < LAYER_SCALE.SIDE_DRAWER);
    assert.ok(LAYER_SCALE.SIDE_DRAWER < LAYER_SCALE.DROPDOWN_POPOVER);
    assert.ok(LAYER_SCALE.DROPDOWN_POPOVER < LAYER_SCALE.MODAL_BACKDROP);
    assert.ok(LAYER_SCALE.MODAL_BACKDROP < LAYER_SCALE.MODAL_DIALOG);
    assert.ok(LAYER_SCALE.MODAL_DIALOG < LAYER_SCALE.TOAST_TOOLTIP);

    assert.equal(LAYER_CLASS.CANVAS_NODES, 'z-10');
    assert.equal(LAYER_CLASS.CANVAS_HUD, 'z-20');
    assert.equal(LAYER_CLASS.APP_CHROME, 'z-30');
    assert.equal(LAYER_CLASS.SIDE_DRAWER, 'z-40');
    assert.equal(LAYER_CLASS.DROPDOWN_POPOVER, 'z-50');
    assert.equal(LAYER_CLASS.MODAL_BACKDROP, 'z-[60]');
    assert.equal(LAYER_CLASS.MODAL_DIALOG, 'z-[70]');
    assert.equal(LAYER_CLASS.TOAST_TOOLTIP, 'z-[80]');
  });

  it('enforces OverlayProvider mutual exclusion across popovers and modal dominance', () => {
    let reg: OverlayRegistryEntry[] = [];

    // Open menu A ('top-nav-studio-tools')
    reg = openOverlayEntry(reg, { id: 'top-nav-studio-tools', tier: 'popover', openedAt: 100 });
    assert.deepEqual(
      reg.map((r) => r.id),
      ['top-nav-studio-tools']
    );

    // Opening menu B ('top-nav-ideate') immediately closes menu A
    reg = openOverlayEntry(reg, { id: 'top-nav-ideate', tier: 'popover', openedAt: 200 });
    assert.deepEqual(
      reg.map((r) => r.id),
      ['top-nav-ideate']
    );

    // Open side drawer alongside popover -> popover is dismissed cleanly
    reg = openOverlayEntry(reg, { id: 'copilot-drawer', tier: 'drawer', openedAt: 300 });
    assert.equal(reg.some((r) => r.id === 'top-nav-ideate'), false);
    assert.equal(reg.some((r) => r.id === 'copilot-drawer'), true);

    // Re-open a popover, then open a modal -> modal dismisses all active popovers
    reg = openOverlayEntry(reg, { id: 'card-context-menu', tier: 'popover', openedAt: 400 });
    reg = openOverlayEntry(reg, { id: 'board-import-modal', tier: 'modal', openedAt: 500 });
    assert.equal(reg.some((r) => r.id === 'card-context-menu'), false);
    assert.equal(hasActiveModalOverlay(reg), true);

    reg = closeOverlayEntry(reg, 'board-import-modal');
    assert.equal(hasActiveModalOverlay(reg), false);
  });

  it('is referentially idempotent when re-opening the already-active top overlay without evictions', () => {
    const initial = openOverlayEntry([], { id: 'ai-board-copilot-drawer', tier: 'drawer', openedAt: 1000 });
    const reopened = openOverlayEntry(initial, { id: 'ai-board-copilot-drawer', tier: 'drawer' });
    assert.strictEqual(reopened, initial);

    // If a popover was opened on top, re-opening the drawer must still evict the popover
    const withPopover = openOverlayEntry(initial, { id: 'top-nav-ideate', tier: 'popover', openedAt: 1100 });
    const evicted = openOverlayEntry(withPopover, { id: 'ai-board-copilot-drawer', tier: 'drawer' });
    assert.notStrictEqual(evicted, withPopover);
    assert.deepEqual(
      evicted.map((r) => r.id),
      ['ai-board-copilot-drawer']
    );
  });

  it('clamps and auto-flips AnchoredPopover coordinates cleanly inside desktop and mobile viewports', () => {
    // 1. Desktop right-edge / bottom-edge trigger -> flips left & up cleanly inside 1440x900
    const desktopFlipped = computeAnchoredPopoverPosition({
      anchorRect: { top: 820, left: 1320, bottom: 856, right: 1425, width: 105, height: 36 },
      popoverWidth: 288,
      popoverHeight: 340,
      viewportWidth: 1440,
      viewportHeight: 900,
      preferredSide: 'bottom',
      preferredAlign: 'start',
    });
    assert.equal(desktopFlipped.placementSide, 'top');
    assert.equal(desktopFlipped.placementAlign, 'end');
    assert.ok(desktopFlipped.left >= 12);
    assert.ok(desktopFlipped.left + 288 <= 1440 - 12);
    assert.ok(desktopFlipped.top >= 12);
    assert.ok(desktopFlipped.top + Math.min(340, desktopFlipped.maxHeight) <= 900 - 12);

    // 2. Mobile 390x844 near right edge -> clamps horizontally and caps maxHeight cleanly
    const mobileClamped = computeAnchoredPopoverPosition({
      anchorRect: { top: 44, left: 260, bottom: 80, right: 378, width: 118, height: 36 },
      popoverWidth: 320,
      popoverHeight: 420,
      viewportWidth: 390,
      viewportHeight: 844,
      preferredSide: 'bottom',
      preferredAlign: 'start',
    });
    assert.equal(mobileClamped.placementSide, 'bottom');
    assert.ok(mobileClamped.left >= 12);
    assert.ok(mobileClamped.left + 320 <= 390 - 12);
    assert.ok(mobileClamped.top >= 12);
    assert.ok(mobileClamped.maxHeight <= 844 - 24);
  });
});
