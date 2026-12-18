import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeNextCardDropPosition,
  createStrategyBoardItem,
  deleteStrategyBoardItem,
  loadLocalStrategyBoardItems,
  saveLocalStrategyBoardItems,
  updateStrategyBoardItem,
} from './strategyBoardItemsClient';
import type { StrategyBoardItem } from '../types/strategyBoardItem';

function setupMockWindow() {
  const store = new Map<string, string>();
  const mockWindow = {
    localStorage: {
      getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
      setItem: (key: string, val: string) => {
        store.set(key, String(val));
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    },
  };
  (globalThis as unknown as { window: unknown }).window = mockWindow;
  return store;
}

test('computeNextCardDropPosition places cards in a clean collision-free 3-column grid', () => {
  assert.deepEqual(computeNextCardDropPosition([]), { pos_x: 24, pos_y: 24 });

  const one: StrategyBoardItem[] = [
    {
      id: '1',
      board_id: 'b1',
      item_type: 'note',
      ref_id: null,
      title: 'A',
      body: '',
      payload: {},
      pos_x: 24,
      pos_y: 24,
      is_selected: false,
    },
  ];
  assert.deepEqual(computeNextCardDropPosition(one), { pos_x: 388, pos_y: 24 });

  const three: StrategyBoardItem[] = [
    one[0],
    { ...one[0], id: '2', pos_x: 388, pos_y: 24 },
    { ...one[0], id: '3', pos_x: 752, pos_y: 24 },
  ];
  assert.deepEqual(computeNextCardDropPosition(three), { pos_x: 24, pos_y: 374 });
});

test('local strategy board items save, create, update, and delete cleanly when offline', async () => {
  setupMockWindow();

  saveLocalStrategyBoardItems('u-test', 'board-1', []);
  assert.equal(loadLocalStrategyBoardItems('u-test', 'board-1').length, 0);

  const localUuid = '11111111-1111-4111-8111-111111111111';
  const created = await createStrategyBoardItem('u-test', {
    id: localUuid,
    board_id: 'board-1',
    item_type: 'note',
    title: 'Test Hook Idea',
    body: 'Frame 1 practical glow',
    is_selected: true,
  });

  assert.equal(created.item.id, localUuid);
  assert.equal(created.item.is_selected, true);
  assert.equal(loadLocalStrategyBoardItems('u-test', 'board-1').length, 1);

  const updated = await updateStrategyBoardItem('u-test', 'board-1', localUuid, {
    is_selected: false,
    pos_x: 200,
  });
  assert.equal(updated.item?.is_selected, false);
  assert.equal(updated.item?.pos_x, 200);

  await deleteStrategyBoardItem('u-test', 'board-1', localUuid);
  assert.equal(loadLocalStrategyBoardItems('u-test', 'board-1').length, 0);
});
