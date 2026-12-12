import test from 'node:test';
import assert from 'node:assert/strict';
import type { AiBoard } from '../types/aiBoard.ts';
import {
  DEFAULT_COLLISION_GAP_PX,
  createCleanBoardWithImportedNode,
  doRectsOverlap,
  findCollisionFreePosition,
  placeImportedNodeIntoExistingBoard,
  suggestCleanBoardTitle,
} from './boardImportUtils';

function makeClutteredBoard(): AiBoard {
  const now = '2026-12-08T00:00:00.000Z';
  return {
    id: 'board-existing-1',
    title: 'Main Campaign Board',
    description: 'Main campaign planning board',
    brandId: 'brand-ottercrew',
    viewport: { x: 0, y: 0, zoom: 1 },
    groups: [],
    edges: [],
    createdAt: now,
    updatedAt: now,
    nodes: [
      {
        id: 'n1',
        kind: 'note',
        title: 'Hook Ideas',
        x: 80,
        y: 100,
        width: 340,
        height: 240,
        zIndex: 1,
        accentColor: '#D6A662',
        content: 'Existing hook notes',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'n2',
        kind: 'link',
        title: 'Reference Reel',
        x: 484,
        y: 100,
        width: 340,
        height: 240,
        zIndex: 2,
        accentColor: '#D6A662',
        content: 'Existing reference',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'chat-1',
        kind: 'chat',
        title: 'Agent Chat',
        x: 80,
        y: 404,
        width: 480,
        height: 520,
        zIndex: 3,
        accentColor: '#D6A662',
        content: '',
        createdAt: now,
        updatedAt: now,
      },
    ],
  };
}

test('findCollisionFreePosition guarantees >= 60px spacing and zero overlap on cluttered boards', () => {
  const board = makeClutteredBoard();
  const existingRects = board.nodes.map((n) => ({
    x: n.x,
    y: n.y,
    width: n.width,
    height: n.height,
  }));

  const newSize = { width: 360, height: 280 };
  const pos = findCollisionFreePosition(existingRects, newSize);

  const candidate = { x: pos.x, y: pos.y, ...newSize };
  for (const rect of existingRects) {
    assert.equal(
      doRectsOverlap(candidate, rect, 60),
      false,
      `Candidate (${candidate.x},${candidate.y}) overlaps existing rect (${rect.x},${rect.y}) within 60px gap`
    );
  }
  assert.ok(DEFAULT_COLLISION_GAP_PX >= 60);
});

test('placeImportedNodeIntoExistingBoard preserves existing nodes untouched and wires to chat', () => {
  const original = makeClutteredBoard();
  const snapshotBefore = original.nodes.map((n) => ({ id: n.id, x: n.x, y: n.y }));

  const { board: updated, importedNodeId } = placeImportedNodeIntoExistingBoard(original, {
    kind: 'visual-blueprint',
    title: 'Fragrance Macro Cuts',
    content: '14 cuts over 28s',
    width: 370,
    height: 285,
  });

  // Original board nodes keep exact coordinates
  assert.equal(updated.nodes.length, original.nodes.length + 1);
  for (const prev of snapshotBefore) {
    const after = updated.nodes.find((n) => n.id === prev.id);
    assert.ok(after);
    assert.equal(after.x, prev.x);
    assert.equal(after.y, prev.y);
  }

  // Newly imported node has zero overlap with any pre-existing card (>= 60px gap)
  const placed = updated.nodes.find((n) => n.id === importedNodeId)!;
  assert.ok(placed);
  for (const existing of original.nodes) {
    assert.equal(doRectsOverlap(placed, existing, 60), false);
  }

  // Edge connects newly imported node to existing chat node
  assert.equal(
    updated.edges.some((e) => e.sourceId === importedNodeId && e.targetId === 'chat-1'),
    true
  );
});

test('createCleanBoardWithImportedNode creates an isolated board without touching existing boards', () => {
  const existing = makeClutteredBoard();
  const existingJson = JSON.stringify(existing);

  const { board: freshBoard, importedNodeId, chatNodeId } = createCleanBoardWithImportedNode({
    title: 'Active Blueprint: YTSave.to_Cinematic_Espresso_9x16.mp4',
    nodeSpec: {
      kind: 'visual-blueprint',
      title: 'Cinematic Espresso',
      content: 'Blueprint summary',
    },
  });

  assert.equal(freshBoard.title, 'Cinematic Espresso 9x16');
  assert.equal(freshBoard.nodes.length, 2);
  const imported = freshBoard.nodes.find((n) => n.id === importedNodeId)!;
  const chat = freshBoard.nodes.find((n) => n.id === chatNodeId)!;
  assert.equal(doRectsOverlap(imported, chat, 60), false);
  assert.equal(freshBoard.edges.length, 1);
  assert.equal(freshBoard.edges[0].sourceId, importedNodeId);
  assert.equal(freshBoard.edges[0].targetId, chatNodeId);
  assert.equal(JSON.stringify(existing), existingJson);
});

test('suggestCleanBoardTitle strips messy prefixes and extensions', () => {
  assert.equal(
    suggestCleanBoardTitle('Active Blueprint: YTSave.to_Coffee_Hook_01.mp4'),
    'Coffee Hook 01'
  );
  assert.equal(suggestCleanBoardTitle('   '), 'New Strategy Board');
});
