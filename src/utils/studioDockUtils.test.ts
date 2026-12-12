import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAROUSEL_DOCK_GROUPS,
  STORYBOARD_DOCK_GROUPS,
  SCENE_DOCK_GROUPS,
  ANALYZER_DOCK_GROUPS,
  toggleDockGroup,
  getAdjacentDockGroup,
  computePreviewViewportBudget,
  computeFittedCarouselCanvas,
  shouldStartLayerDrag,
  parseTimestampToSeconds,
} from './studioDockUtils';

test('toggleDockGroup opens a newly clicked group and collapses when re-clicked', () => {
  const opened = toggleDockGroup(null, 'fonts');
  assert.deepEqual(opened, { activeGroup: 'fonts', isOpen: true });

  const switched = toggleDockGroup(opened.activeGroup, 'colors');
  assert.deepEqual(switched, { activeGroup: 'colors', isOpen: true });

  const collapsed = toggleDockGroup(switched.activeGroup, 'colors');
  assert.deepEqual(collapsed, { activeGroup: null, isOpen: false });
});

test('getAdjacentDockGroup wraps cleanly in both directions', () => {
  assert.equal(getAdjacentDockGroup(CAROUSEL_DOCK_GROUPS, null, 'next'), 'slides');
  assert.equal(getAdjacentDockGroup(CAROUSEL_DOCK_GROUPS, null, 'prev'), 'export');
  assert.equal(getAdjacentDockGroup(CAROUSEL_DOCK_GROUPS, 'slides', 'prev'), 'export');
  assert.equal(getAdjacentDockGroup(CAROUSEL_DOCK_GROUPS, 'export', 'next'), 'slides');
  assert.equal(getAdjacentDockGroup(STORYBOARD_DOCK_GROUPS, 'add', 'next'), 'draw');
  assert.equal(getAdjacentDockGroup(STORYBOARD_DOCK_GROUPS, 'draw', 'prev'), 'add');
  assert.equal(getAdjacentDockGroup(SCENE_DOCK_GROUPS, 'shots', 'next'), 'inspector');
  assert.equal(getAdjacentDockGroup(ANALYZER_DOCK_GROUPS, 'setup', 'prev'), 'history');
});

test('All studio dock group catalogs have unique ids and compact single-line labels', () => {
  for (const catalog of [
    CAROUSEL_DOCK_GROUPS,
    STORYBOARD_DOCK_GROUPS,
    SCENE_DOCK_GROUPS,
    ANALYZER_DOCK_GROUPS,
  ]) {
    const ids = new Set(catalog.map((g) => g.id));
    assert.equal(ids.size, catalog.length);
    for (const g of catalog) {
      assert.ok(g.label.length >= 2 && g.label.length <= 18, `Unexpected label length: ${g.label}`);
    }
  }
});

test('computePreviewViewportBudget preserves live preview space on desktop and mobile', () => {
  const desktopOpen = computePreviewViewportBudget(900, 112, 62, 260, true);
  assert.equal(desktopOpen.trayMaxHeightPx, 260);
  assert.equal(desktopOpen.previewHeightPx, 900 - 112 - 62 - 260);
  assert.equal(desktopOpen.shouldAutoCompactTray, false);

  const mobileOpen = computePreviewViewportBudget(844, 150, 60, 260, true);
  assert.ok(mobileOpen.previewHeightPx >= 250);
  assert.ok(mobileOpen.trayMaxHeightPx <= 260);

  const landscapeOpen = computePreviewViewportBudget(390, 64, 54, 260, true);
  assert.ok(landscapeOpen.previewHeightPx >= 180);
  assert.equal(landscapeOpen.shouldAutoCompactTray, true);

  const collapsed = computePreviewViewportBudget(844, 150, 60, 260, false);
  assert.equal(collapsed.trayMaxHeightPx, 0);
  assert.equal(collapsed.previewHeightPx, 844 - 150 - 60);
});

test('computeFittedCarouselCanvas maximizes portrait slide size on mobile viewports', () => {
  // iPhone 390px wide, 520px tall stage (collapsed dock) -> 4:5 slide should be ~376x470 or width-constrained ~376
  const mobileCollapsed = computeFittedCarouselCanvas(390, 520, 4 / 5, true);
  assert.ok(mobileCollapsed.width >= 340, `Expected wide mobile preview, got ${mobileCollapsed.width}`);
  assert.ok(mobileCollapsed.height >= 420, `Expected tall mobile preview, got ${mobileCollapsed.height}`);

  // Mobile with tray open (390px wide, 300px tall stage) -> 4:5 slide should still be > 220px wide
  const mobileOpen = computeFittedCarouselCanvas(390, 300, 4 / 5, true);
  assert.ok(mobileOpen.width >= 225, `Expected readable preview with tray open, got ${mobileOpen.width}`);
  assert.ok(mobileOpen.height >= 285);
});

test('shouldStartLayerDrag enforces a 10px touch dead-zone to stop accidental tap compression', () => {
  assert.equal(shouldStartLayerDrag(4, 5, 'touch'), false);
  assert.equal(shouldStartLayerDrag(7, 6, 'touch'), false);
  assert.equal(shouldStartLayerDrag(10, 0, 'touch'), true);
  assert.equal(shouldStartLayerDrag(0, -11, 'touch'), true);

  // Mouse stays crisp at 3px
  assert.equal(shouldStartLayerDrag(2, 1, 'mouse'), false);
  assert.equal(shouldStartLayerDrag(3, 1, 'mouse'), true);
});

test('parseTimestampToSeconds parses range, mm:ss, and second formats accurately', () => {
  assert.equal(parseTimestampToSeconds('0:00 - 0:03'), 0);
  assert.equal(parseTimestampToSeconds('0:14 – 0:19'), 14);
  assert.equal(parseTimestampToSeconds('1:05'), 65);
  assert.equal(parseTimestampToSeconds('22s'), 22);
  assert.equal(parseTimestampToSeconds('intro'), null);
});
