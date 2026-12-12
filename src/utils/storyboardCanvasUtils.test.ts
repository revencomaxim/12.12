import test from 'node:test';
import assert from 'node:assert/strict';
import type { CanvasBoardItem, CanvasStroke } from '../types/script';
import {
  LANE_CONTENT_Y,
  MAX_CARD_HEIGHT,
  MAX_CARD_WIDTH,
  MIN_CARD_HEIGHT,
  MIN_CARD_WIDTH,
  STORYBOARD_LANES,
  TOUCH_MENU_HOLD_MS,
  TOUCH_MOVE_CANCEL_PX,
  TOUCH_SELECT_HOLD_MS,
  alignCanvasItems,
  applyAiOrganizePlan,
  arrangeCanvasItemsInGrid,
  buildConnectorSvgPath,
  chooseOptimalConnectorPorts,
  clampCardSize,
  clampContextMenuPosition,
  computeFitViewTransform,
  computeGridMetricsForZoom,
  computePinchZoomPan,
  computeSmartDragPosition,
  computeTouchHoldProgress,
  computeZoomAtCursor,
  createDuplicatedCard,
  distributeCanvasItems,
  findMarqueeSelectedIds,
  findNextFreeGridSpot,
  findNextFreeLaneSpot,
  getCardPortPosition,
  getCardVisualHeight,
  resolveConnectorEndpoints,
  resolveTouchHoldStage,
  shouldCancelTouchHoldForMove,
  tidyCanvasItemsIntoLanes,
} from './storyboardCanvasUtils';
import {
  SHOT_DECK_REFERENCES,
  buildShotDeckPlateSvgDataUrl,
  filterShotDeckReferences,
} from './shotDeckReferences';
import { createBlankProductionBoard, sanitizeProductionBoardForSync } from './storyboardUtils';

function makeCard(overrides: Partial<CanvasBoardItem> = {}): CanvasBoardItem {
  return {
    id: overrides.id || 'card-1',
    kind: overrides.kind || 'memo',
    x: overrides.x ?? 40,
    y: overrides.y ?? 80,
    width: overrides.width ?? 250,
    height: overrides.height ?? 165,
    title: overrides.title || 'Sample Card',
    body: overrides.body || 'Notes',
    accentColor: overrides.accentColor || '#F28C28',
    zIndex: overrides.zIndex ?? 1,
    ...overrides,
  };
}

test('getCardPortPosition and resolveConnectorEndpoints track dragged cards magnetically', () => {
  const cardA = makeCard({ id: 'a', x: 100, y: 100, width: 200, height: 160 });
  const cardB = makeCard({ id: 'b', x: 500, y: 120, width: 200, height: 160 });

  assert.deepEqual(getCardPortPosition(cardA, 'right'), { x: 300, y: 180 });
  assert.deepEqual(getCardPortPosition(cardB, 'left'), { x: 500, y: 200 });

  const stroke: CanvasStroke = {
    id: 'conn-1',
    tool: 'arrow',
    color: '#2BB3C0',
    strokeWidth: 2,
    points: [
      { x: 0, y: 0 },
      { x: 10, y: 10 },
    ],
    fromItemId: 'a',
    toItemId: 'b',
    fromPort: 'auto',
    toPort: 'auto',
    arrowLabel: 'Match Cut',
    lineStyle: 'curved',
  };

  const map1 = new Map([
    ['a', cardA],
    ['b', cardB],
  ]);
  const geo1 = resolveConnectorEndpoints(stroke, map1);
  assert.equal(geo1.isMagnetic, true);
  assert.equal(geo1.fromPort, 'right');
  assert.equal(geo1.toPort, 'left');
  assert.deepEqual(geo1.start, { x: 300, y: 180 });
  assert.deepEqual(geo1.end, { x: 500, y: 200 });

  // Move cardB below cardA: auto ports flip to bottom -> top
  const cardBMoved = { ...cardB, x: 110, y: 420 };
  const map2 = new Map([
    ['a', cardA],
    ['b', cardBMoved],
  ]);
  const geo2 = resolveConnectorEndpoints(stroke, map2);
  assert.equal(geo2.fromPort, 'bottom');
  assert.equal(geo2.toPort, 'top');
  assert.deepEqual(geo2.start, { x: 200, y: 260 });
  assert.deepEqual(geo2.end, { x: 210, y: 420 });

  const curved = buildConnectorSvgPath(geo2.start, geo2.end, geo2.fromPort, geo2.toPort, 'curved');
  const elbow = buildConnectorSvgPath(geo2.start, geo2.end, geo2.fromPort, geo2.toPort, 'elbow');
  assert.ok(curved.pathD.startsWith('M 200 260 C'));
  assert.ok(elbow.pathD.includes('L '));
});

test('alignCanvasItems, distributeCanvasItems, and findMarqueeSelectedIds align multiple cards cleanly', () => {
  const c1 = makeCard({ id: 'c1', x: 50, y: 120, width: 220, height: 150 });
  const c2 = makeCard({ id: 'c2', x: 340, y: 180, width: 240, height: 150 });
  const c3 = makeCard({ id: 'c3', x: 750, y: 90, width: 200, height: 150 });

  const alignedTop = alignCanvasItems([c1, c2, c3], ['c1', 'c2', 'c3'], 'top');
  assert.deepEqual(
    alignedTop.map((c) => c.y),
    [90, 90, 90]
  );

  const alignedLeft = alignCanvasItems([c1, c2, c3], ['c1', 'c2'], 'left');
  assert.equal(alignedLeft[0].x, 50);
  assert.equal(alignedLeft[1].x, 50);
  assert.equal(alignedLeft[2].x, 750);

  const distributed = distributeCanvasItems([c1, c2, c3], ['c1', 'c2', 'c3'], 'horizontal');
  const gap1 = distributed[1].x - (distributed[0].x + distributed[0].width);
  const gap2 = distributed[2].x - (distributed[1].x + distributed[1].width);
  assert.ok(Math.abs(gap1 - gap2) <= 1);

  const picked = findMarqueeSelectedIds([c1, c2, c3], { x1: 0, y1: 100, x2: 360, y2: 260 });
  assert.deepEqual(picked, ['c1', 'c2']);
});

test('computeSmartDragPosition snaps to sibling card edges and exposes alignment guide coordinates', () => {
  const anchor = makeCard({ id: 'anchor', x: 320, y: 160, width: 240, height: 160 });
  const moving = makeCard({ id: 'moving', x: 100, y: 100, width: 240, height: 160 });

  const snapped = computeSmartDragPosition(moving, [anchor], 324, 165, {
    snapToGrid: true,
    gridSize: 16,
    threshold: 8,
  });

  assert.equal(snapped.x, 320);
  assert.equal(snapped.y, 160);
  assert.equal(snapped.guideX, 320);
  assert.equal(snapped.guideY, 160);
});

test('tidyCanvasItemsIntoLanes and applyAiOrganizePlan organize cards without overlaps and wire flow connectors', () => {
  const messy: CanvasBoardItem[] = [
    makeCard({ id: 'm1', title: 'Pattern interrupt visual hook', x: 500, y: 400 }),
    makeCard({ id: 'm2', title: '3-min camera & key light setup', x: 510, y: 410 }),
    makeCard({ id: 'm3', title: 'Save preset CTA finale', x: 520, y: 420 }),
  ];

  const tidied = tidyCanvasItemsIntoLanes(messy, { assignMissingLanes: true });
  assert.equal(tidied[0].lane, 'hook');
  assert.equal(tidied[0].x, STORYBOARD_LANES[0].x + 8);
  assert.equal(tidied[0].y, LANE_CONTENT_Y);
  assert.equal(tidied[1].lane, 'setup');
  assert.equal(tidied[2].lane, 'payoff');

  const aiApplied = applyAiOrganizePlan(messy, [], {
    assignments: [
      { id: 'm1', lane: 'hook', suggestedTags: ['3s hook', 'contrast'] },
      { id: 'm2', lane: 'setup', suggestedTags: ['key light'] },
      { id: 'm3', lane: 'payoff', suggestedTags: ['cta'] },
    ],
    connectors: [
      { fromItemId: 'm1', toItemId: 'm2', label: 'Cut to' },
      { fromItemId: 'm2', toItemId: 'm3', label: 'Payoff' },
    ],
  });

  assert.equal(aiApplied.addedConnectors, 2);
  assert.equal(aiApplied.drawings.length, 2);
  assert.equal(aiApplied.drawings[0].fromItemId, 'm1');
  assert.equal(aiApplied.drawings[0].toItemId, 'm2');
  assert.equal(aiApplied.drawings[0].arrowLabel, 'Cut to');
  assert.deepEqual(aiApplied.items[0].referenceTags, ['3s hook', 'contrast']);

  // Applying duplicate connectors skips already-connected pairs
  const secondRun = applyAiOrganizePlan(aiApplied.items, aiApplied.drawings, {
    assignments: [{ id: 'm1', lane: 'hook' }],
    connectors: [{ fromItemId: 'm1', toItemId: 'm2', label: 'Cut to' }],
  });
  assert.equal(secondRun.addedConnectors, 0);
  assert.equal(secondRun.drawings.length, 2);
});

test('ShotDeck visual reference filter and procedural SVG plate generator work cleanly', () => {
  assert.ok(SHOT_DECK_REFERENCES.length >= 8);
  const filteredMood = filterShotDeckReferences(SHOT_DECK_REFERENCES, {
    lightingMood: 'Teal & Amber',
  });
  assert.ok(filteredMood.length >= 2);
  assert.ok(filteredMood.every((p) => p.lightingMood === 'Teal & Amber'));

  const filteredShot = filterShotDeckReferences(SHOT_DECK_REFERENCES, {
    shotSize: 'ECU',
    lensMm: '85mm',
  });
  assert.ok(filteredShot.length >= 1);
  assert.ok(filteredShot.every((p) => p.shotSize === 'ECU' && p.lensMm === '85mm'));

  const svgUrl = buildShotDeckPlateSvgDataUrl(SHOT_DECK_REFERENCES[0]);
  assert.ok(svgUrl.startsWith('data:image/svg+xml;base64,'));
});

test('sanitizeProductionBoardForSync preserves magnetic connectors, lanes, and checklist items', () => {
  const board = createBlankProductionBoard('Sync Test');
  board.canvasItems.push({
    id: 'chk-item',
    kind: 'checklist',
    x: 40,
    y: 260,
    width: 260,
    height: 180,
    title: 'Solo Rig Check',
    body: '',
    accentColor: '#34D399',
    zIndex: 5,
    lane: 'setup',
    shotSize: 'CU',
    lensMm: '50mm',
    cameraMove: 'Push-In',
    lightingMood: 'Teal & Amber',
    paletteHexes: ['#0A1419', '#2BB3C0', '#F28C28'],
    referenceTags: ['key light', 'desk'],
    checklistItems: [{ id: 't1', text: 'Set 1/50 shutter', done: true }],
  });
  const sanitized = sanitizeProductionBoardForSync(board);
  assert.equal(sanitized.drawings[0].fromItemId, board.drawings[0].fromItemId);
  assert.equal(sanitized.drawings[0].arrowLabel, 'Cut to');
  const syncedChk = sanitized.canvasItems.find((i) => i.id === 'chk-item');
  assert.equal(syncedChk?.lane, 'setup');
  assert.equal(syncedChk?.shotSize, 'CU');
  assert.equal(syncedChk?.checklistItems?.[0]?.done, true);
  assert.deepEqual(syncedChk?.paletteHexes, ['#0A1419', '#2BB3C0', '#F28C28']);
});

test('findNextFreeLaneSpot picks non-overlapping lane spots for added cards', () => {
  const existing = [
    makeCard({ id: 'h1', lane: 'hook', x: STORYBOARD_LANES[0].x + 8, y: LANE_CONTENT_Y, height: 170 }),
    makeCard({ id: 's1', lane: 'setup', x: STORYBOARD_LANES[1].x + 8, y: LANE_CONTENT_Y, height: 170 }),
  ];
  const autoSpot = findNextFreeLaneSpot(existing);
  assert.equal(autoSpot.lane, 'escalation');
  assert.equal(autoSpot.y, LANE_CONTENT_Y);

  const hookStackedSpot = findNextFreeLaneSpot(existing, 'hook');
  assert.equal(hookStackedSpot.lane, 'hook');
  assert.ok(hookStackedSpot.y >= LANE_CONTENT_Y + 170);
});

test('clampCardSize and getCardVisualHeight support resizing all card types within bounds', () => {
  const tooSmall = clampCardSize(80, 50);
  assert.equal(tooSmall.width, MIN_CARD_WIDTH);
  assert.equal(tooSmall.height, MIN_CARD_HEIGHT);

  const tooLarge = clampCardSize(999, 999);
  assert.equal(tooLarge.width, MAX_CARD_WIDTH);
  assert.equal(tooLarge.height, MAX_CARD_HEIGHT);

  const snapped = clampCardSize(318, 211, { snapToGrid: true, gridSize: 16 });
  assert.equal(snapped.width, 320);
  assert.equal(snapped.height, 208);

  const imgResized = makeCard({ kind: 'image', imageDataUrl: 'data:image/png;base64,xx', height: 340 });
  assert.equal(getCardVisualHeight(imgResized), 340);

  const memoResized = makeCard({ kind: 'memo', height: 290 });
  assert.equal(getCardVisualHeight(memoResized), 290);
});

test('infinite grid zoom math keeps cursor anchor steady and scales adaptive grid spacing', () => {
  const zoomedOut = computeZoomAtCursor(1.0, { x: 0, y: 0 }, 0.5, 400, 300);
  assert.equal(zoomedOut.zoom, 0.5);
  // World point under (400, 300) was (400, 300); at 0.5x zoom it stays at screen (400, 300): 400*0.5 + 200 = 400
  assert.equal(zoomedOut.pan.x, 200);
  assert.equal(zoomedOut.pan.y, 150);

  const macroGrid = computeGridMetricsForZoom(0.25);
  const midGrid = computeGridMetricsForZoom(0.5);
  const fineGrid = computeGridMetricsForZoom(1.25);
  assert.ok(macroGrid.minorWorldStep > midGrid.minorWorldStep);
  assert.ok(midGrid.minorWorldStep > fineGrid.minorWorldStep);
  assert.equal(macroGrid.majorWorldStep, macroGrid.minorWorldStep * 4);
});

test('computeFitViewTransform, arrangeCanvasItemsInGrid, and findNextFreeGridSpot organize open grid', () => {
  const cards: CanvasBoardItem[] = [
    makeCard({ id: 'c1', x: 50, y: 50, linkedSecond: 10 }),
    makeCard({ id: 'c2', x: 55, y: 55, linkedSecond: 2 }),
    makeCard({ id: 'c3', x: 800, y: 700, linkedSecond: 20 }),
  ];

  const arranged = arrangeCanvasItemsInGrid(cards, 2);
  const c2 = arranged.find((c) => c.id === 'c2')!;
  const c1 = arranged.find((c) => c.id === 'c1')!;
  const c3 = arranged.find((c) => c.id === 'c3')!;
  // Ordered by linkedSecond (c2=2s, c1=10s, c3=20s) into 2 columns
  assert.equal(c2.x, 48);
  assert.ok(c1.x > c2.x);
  assert.equal(c3.x, 48);
  assert.ok(c3.y > c2.y);

  const fit = computeFitViewTransform(arranged, 960, 620);
  assert.ok(fit.zoom >= 0.2 && fit.zoom <= 1.15);

  const freeSpot = findNextFreeGridSpot(arranged, { x: 160, y: 120 }, 232, 180);
  const overlaps = arranged.some(
    (it) =>
      !(
        freeSpot.x + 232 <= it.x ||
        freeSpot.x >= it.x + it.width ||
        freeSpot.y + 180 <= it.y ||
        freeSpot.y >= it.y + getCardVisualHeight(it)
      )
  );
  assert.equal(overlaps, false);
});

test('clampContextMenuPosition keeps right-click menu inside board bounds and createDuplicatedCard clones cleanly', () => {
  const clamped = clampContextMenuPosition(910, 580, 248, 360, 960, 620, 12);
  assert.equal(clamped.x, 700);
  assert.equal(clamped.y, 248);

  const clampedTopLeft = clampContextMenuPosition(-20, 2, 248, 360, 960, 620, 12);
  assert.equal(clampedTopLeft.x, 12);
  assert.equal(clampedTopLeft.y, 12);

  const original = makeCard({
    id: 'orig-1',
    kind: 'checklist',
    title: 'Key Light Rig',
    x: 100,
    y: 120,
    width: 280,
    height: 200,
    zIndex: 4,
    checklistItems: [{ id: 't-1', text: 'Check bounce', done: true }],
  });
  const dup = createDuplicatedCard(original, [original]);
  assert.notEqual(dup.id, original.id);
  assert.equal(dup.x, 128);
  assert.equal(dup.y, 148);
  assert.equal(dup.width, 280);
  assert.equal(dup.zIndex, 5);
  assert.equal(dup.title, 'Key Light Rig (Copy)');
  assert.equal(dup.checklistItems?.[0].text, 'Check bounce');
  assert.notEqual(dup.checklistItems?.[0].id, 't-1');
});

test('touch hold stages distinguish swipe (<1s), select/drag (>=1s), and tools menu (>=3s)', () => {
  assert.equal(TOUCH_SELECT_HOLD_MS, 1000);
  assert.equal(TOUCH_MENU_HOLD_MS, 3000);
  assert.equal(resolveTouchHoldStage(0), 'pending');
  assert.equal(resolveTouchHoldStage(999), 'pending');
  assert.equal(resolveTouchHoldStage(1000), 'select-ready');
  assert.equal(resolveTouchHoldStage(2999), 'select-ready');
  assert.equal(resolveTouchHoldStage(3000), 'menu-ready');
  assert.equal(resolveTouchHoldStage(4500), 'menu-ready');

  const midSelect = computeTouchHoldProgress(500);
  assert.equal(midSelect.stage, 'pending');
  assert.equal(midSelect.selectProgress, 0.5);
  assert.equal(midSelect.menuProgress, 0);

  const midMenu = computeTouchHoldProgress(2000);
  assert.equal(midMenu.stage, 'select-ready');
  assert.equal(midMenu.selectProgress, 1);
  assert.equal(midMenu.menuProgress, 0.5);

  const fullMenu = computeTouchHoldProgress(3200);
  assert.equal(fullMenu.stage, 'menu-ready');
  assert.equal(fullMenu.selectProgress, 1);
  assert.equal(fullMenu.menuProgress, 1);

  assert.equal(shouldCancelTouchHoldForMove(3, 4), false);
  assert.equal(shouldCancelTouchHoldForMove(TOUCH_MOVE_CANCEL_PX + 1, 0), true);
  assert.equal(shouldCancelTouchHoldForMove(0, -(TOUCH_MOVE_CANCEL_PX + 2)), true);
});

test('computePinchZoomPan zooms smoothly around midpoint while supporting two-finger pan', () => {
  const res = computePinchZoomPan({
    startZoom: 1,
    startPan: { x: 0, y: 0 },
    startDist: 100,
    currentDist: 150,
    startMidLocal: { x: 200, y: 300 },
    currentMidLocal: { x: 220, y: 310 },
  });
  assert.equal(res.zoom, 1.5);
  // World midpoint was (200, 300). At 1.5x zoom it maps to (300, 450).
  // To align with currentMidLocal (220, 310), pan = (220 - 300, 310 - 450) = (-80, -140).
  assert.deepEqual(res.pan, { x: -80, y: -140 });
});



