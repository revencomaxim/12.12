import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countPendingSyncIds,
  loadPersistedPendingSyncIds,
  mergeInitialSyncCollection,
  PENDING_SYNC_QUEUE_STORAGE_KEY,
  reconcileLiveCloudSnapshot,
  savePersistedPendingSyncIds,
} from './syncMergeUtils';

interface DemoItem {
  id: string;
  title: string;
  updatedAt: string;
}

test('mergeInitialSyncCollection backfills local-only items and preserves newer cloud items', () => {
  const local: DemoItem[] = [
    { id: 'starter-day-31', title: 'Starter', updatedAt: '2026-11-25T10:00:00.000Z' },
    { id: 'local-1', title: 'Local Idea', updatedAt: '2026-11-25T12:00:00.000Z' },
    { id: 'shared-1', title: 'Old Local Copy', updatedAt: '2026-11-25T09:00:00.000Z' },
  ];
  const cloud: DemoItem[] = [
    { id: 'shared-1', title: 'Fresh Cloud Copy', updatedAt: '2026-11-25T11:00:00.000Z' },
    { id: 'cloud-only', title: 'From iPhone', updatedAt: '2026-11-25T13:00:00.000Z' },
  ];

  const { merged, toUpload } = mergeInitialSyncCollection(local, cloud, {
    shouldUploadLocal: (item) => item.id !== 'starter-day-31',
  });

  assert.deepEqual(
    toUpload.map((i) => i.id),
    ['local-1']
  );
  assert.deepEqual(
    merged.map((i) => i.id),
    ['cloud-only', 'local-1', 'shared-1']
  );
  assert.equal(
    merged.find((i) => i.id === 'shared-1')?.title,
    'Fresh Cloud Copy'
  );
});

test('mergeInitialSyncCollection keeps and queues newer offline edits to existing cloud items', () => {
  const local: DemoItem[] = [
    { id: 'shared-1', title: 'Edited Offline Today', updatedAt: '2026-12-03T11:30:00.000Z' },
    { id: 'shared-2', title: 'Older Local Copy', updatedAt: '2026-12-01T10:00:00.000Z' },
  ];
  const cloud: DemoItem[] = [
    { id: 'shared-1', title: 'Yesterday Cloud Copy', updatedAt: '2026-12-02T18:00:00.000Z' },
    { id: 'shared-2', title: 'Newer Cloud Copy', updatedAt: '2026-12-02T19:00:00.000Z' },
  ];

  const { merged, toUpload } = mergeInitialSyncCollection(local, cloud, {
    unsyncedLocalIds: new Set(['shared-1']),
  });

  assert.deepEqual(
    toUpload.map((i) => i.id),
    ['shared-1']
  );
  assert.equal(merged.find((i) => i.id === 'shared-1')?.title, 'Edited Offline Today');
  assert.equal(merged.find((i) => i.id === 'shared-2')?.title, 'Newer Cloud Copy');
});

test('mergeInitialSyncCollection does not wipe local notes when cloud is initially empty', () => {
  const local: DemoItem[] = [
    { id: 'note-1', title: 'ADHD spark 1', updatedAt: '2026-11-25T14:00:00.000Z' },
    { id: 'note-2', title: 'ADHD spark 2', updatedAt: '2026-11-25T15:00:00.000Z' },
  ];
  const { merged, toUpload } = mergeInitialSyncCollection(local, []);

  assert.equal(toUpload.length, 2);
  assert.deepEqual(
    merged.map((i) => i.id),
    ['note-2', 'note-1']
  );
});

test('reconcileLiveCloudSnapshot keeps in-flight uploads while honoring remote deletes', () => {
  const local: DemoItem[] = [
    { id: 'pending-new', title: 'Uploading right now', updatedAt: '2026-11-25T16:00:00.000Z' },
    { id: 'deleted-remotely', title: 'Removed on laptop', updatedAt: '2026-11-25T11:00:00.000Z' },
    { id: 'kept', title: 'Synced item', updatedAt: '2026-11-25T12:00:00.000Z' },
  ];
  const cloud: DemoItem[] = [
    { id: 'kept', title: 'Synced item updated', updatedAt: '2026-11-25T15:00:00.000Z' },
  ];
  const pending = new Set<string>(['pending-new']);

  const reconciled = reconcileLiveCloudSnapshot(local, cloud, pending);
  assert.deepEqual(
    reconciled.map((i) => i.id),
    ['pending-new', 'kept']
  );
  assert.equal(
    reconciled.find((i) => i.id === 'kept')?.title,
    'Synced item updated'
  );
});

test('reconcileLiveCloudSnapshot preserves unsynced local scripts if a cloud write failed', () => {
  const local: DemoItem[] = [
    { id: 'failed-new-script', title: 'Fresh Script', updatedAt: '2026-11-26T03:00:00.000Z' },
    { id: 'synced-old', title: 'Older Script', updatedAt: '2026-11-25T12:00:00.000Z' },
  ];
  const cloud: DemoItem[] = [
    { id: 'synced-old', title: 'Older Script', updatedAt: '2026-11-25T12:00:00.000Z' },
  ];

  const reconciled = reconcileLiveCloudSnapshot(local, cloud, new Set<string>(), {
    unsyncedLocalIds: new Set<string>(['failed-new-script']),
  });
  assert.deepEqual(
    reconciled.map((i) => i.id),
    ['failed-new-script', 'synced-old']
  );
});

test('persisted pending sync queue round-trips cleanly through storage', () => {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };

  const count = savePersistedPendingSyncIds(mockStorage, {
    scripts: new Set(['s1', 's2']),
    notes: new Set(['n1']),
    aiBoards: new Set(),
  });
  assert.equal(count, 3);
  assert.ok(store.has(PENDING_SYNC_QUEUE_STORAGE_KEY));

  const loaded = loadPersistedPendingSyncIds(mockStorage, ['scripts', 'notes', 'aiBoards']);
  assert.deepEqual(Array.from(loaded.scripts), ['s1', 's2']);
  assert.deepEqual(Array.from(loaded.notes), ['n1']);
  assert.equal(countPendingSyncIds(loaded), 3);
});
