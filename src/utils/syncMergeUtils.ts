export interface SyncableItem {
  id: string;
  updatedAt?: string;
  createdAt?: string;
}

export interface InitialMergeResult<T extends SyncableItem> {
  merged: T[];
  toUpload: T[];
}

function getItemSortKey(item: SyncableItem): string {
  return item.updatedAt || item.createdAt || '';
}

function parseComparableMs(isoOrEmpty: string): number {
  if (!isoOrEmpty) return Number.NaN;
  const ms = Date.parse(isoOrEmpty);
  return Number.isFinite(ms) ? ms : Number.NaN;
}

/**
 * Returns positive if `a` is strictly newer than `b`, negative if older, 0 if equal.
 * Adds a small 1.5s tolerance when comparing different timestamps if specified, so
 * serverTimestamp() write skew doesn't ping-pong identical docs back to cloud.
 */
export function compareSyncTimestamps(aKey: string, bKey: string, skewToleranceMs = 0): number {
  const aMs = parseComparableMs(aKey);
  const bMs = parseComparableMs(bKey);
  if (Number.isFinite(aMs) && Number.isFinite(bMs)) {
    const diff = aMs - bMs;
    if (Math.abs(diff) <= skewToleranceMs) return 0;
    return diff > 0 ? 1 : -1;
  }
  return aKey.localeCompare(bKey);
}

/**
 * Merges local-only items and newer offline-edited items with cloud items on the first
 * snapshot after sign-in or after a daily quota pause resets.
 * - Preserves every cloud item unless local has a strictly newer edit or an unsynced dirty flag.
 * - Keeps local-only items that pass `shouldUploadLocal` and marks them for backfill upload.
 * - Never overwrites newer local edits with older cloud snapshots.
 */
export function mergeInitialSyncCollection<T extends SyncableItem>(
  localItems: T[],
  cloudItems: T[],
  options?: {
    shouldUploadLocal?: (item: T) => boolean;
    preserveOrder?: boolean;
    unsyncedLocalIds?: ReadonlySet<string>;
  }
): InitialMergeResult<T> {
  const shouldUpload = options?.shouldUploadLocal ?? (() => true);
  const unsyncedIds = options?.unsyncedLocalIds;
  const cloudById = new Map<string, T>();
  for (const item of cloudItems) {
    cloudById.set(item.id, item);
  }

  const toUpload: T[] = [];
  const mergedMap = new Map<string, T>(cloudById);

  for (const local of localItems) {
    const cloudMatch = cloudById.get(local.id);
    if (!cloudMatch) {
      if (shouldUpload(local)) {
        toUpload.push(local);
        mergedMap.set(local.id, local);
      }
      continue;
    }

    const localKey = getItemSortKey(local);
    const cloudKey = getItemSortKey(cloudMatch);
    const isDirty = unsyncedIds ? unsyncedIds.has(local.id) : false;
    // Allow 2s tolerance against serverTimestamp skew unless explicitly marked dirty offline
    const cmp = compareSyncTimestamps(localKey, cloudKey, isDirty ? 0 : 2000);
    if ((isDirty && cmp >= 0) || (cmp > 0 && shouldUpload(local))) {
      toUpload.push(local);
      mergedMap.set(local.id, local);
    }
  }

  const merged = Array.from(mergedMap.values());
  if (!options?.preserveOrder) {
    merged.sort((a, b) => getItemSortKey(b).localeCompare(getItemSortKey(a)));
  }

  return { merged, toUpload };
}

/**
 * Applies a live cloud snapshot after initial backfill while preserving any items
 * whose uploads are still in flight OR failed to sync (prevents flicker or premature
 * disappearance during concurrent creates, offline edits, or transient cloud errors
 * while still honoring remote deletes of synced items).
 */
export function reconcileLiveCloudSnapshot<T extends SyncableItem>(
  localItems: T[],
  cloudItems: T[],
  pendingUploadIds: ReadonlySet<string>,
  options?: {
    preserveOrder?: boolean;
    unsyncedLocalIds?: ReadonlySet<string>;
  }
): T[] {
  const unsyncedIds = options?.unsyncedLocalIds;
  const mergedById = new Map<string, T>();
  for (const item of cloudItems) {
    mergedById.set(item.id, item);
  }

  for (const local of localItems) {
    const isPending = pendingUploadIds.has(local.id);
    const isUnsynced = unsyncedIds ? unsyncedIds.has(local.id) : false;
    if (!isPending && !isUnsynced) continue;

    const cloudMatch = mergedById.get(local.id);
    if (!cloudMatch) {
      mergedById.set(local.id, local);
    } else if (
      isPending ||
      (isUnsynced && compareSyncTimestamps(getItemSortKey(local), getItemSortKey(cloudMatch)) >= 0)
    ) {
      mergedById.set(local.id, local);
    }
  }

  const merged = Array.from(mergedById.values());

  if (!options?.preserveOrder) {
    merged.sort((a, b) => getItemSortKey(b).localeCompare(getItemSortKey(a)));
  }

  return merged;
}

export const PENDING_SYNC_QUEUE_STORAGE_KEY = 'mr_pending_cloud_sync_queue_v1';

export type SyncableCollectionMap = Record<string, string[]>;

export function loadPersistedPendingSyncIds(
  storage: Pick<Storage, 'getItem'> | undefined,
  collectionKeys: readonly string[]
): Record<string, Set<string>> {
  const result: Record<string, Set<string>> = {};
  for (const key of collectionKeys) {
    result[key] = new Set<string>();
  }
  if (!storage) return result;
  try {
    const raw = storage.getItem(PENDING_SYNC_QUEUE_STORAGE_KEY);
    if (!raw) return result;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return result;
    for (const key of collectionKeys) {
      const list = (parsed as Record<string, unknown>)[key];
      if (Array.isArray(list)) {
        for (const id of list) {
          if (typeof id === 'string' && id.trim()) {
            result[key].add(id);
          }
        }
      }
    }
  } catch {
    // ignore malformed persisted queue
  }
  return result;
}

export function savePersistedPendingSyncIds(
  storage: Pick<Storage, 'setItem'> | undefined,
  setsByCollection: Record<string, ReadonlySet<string>>
): number {
  let totalPending = 0;
  const serialized: SyncableCollectionMap = {};
  for (const [key, set] of Object.entries(setsByCollection)) {
    const arr = Array.from(set).filter((id) => typeof id === 'string' && id.trim().length > 0);
    if (arr.length > 0) {
      serialized[key] = arr.slice(0, 250);
      totalPending += serialized[key].length;
    }
  }
  if (storage) {
    try {
      storage.setItem(PENDING_SYNC_QUEUE_STORAGE_KEY, JSON.stringify(serialized));
    } catch {
      // ignore storage quota errors
    }
  }
  return totalPending;
}

export function countPendingSyncIds(setsByCollection: Record<string, ReadonlySet<string>>): number {
  let total = 0;
  for (const set of Object.values(setsByCollection)) {
    total += set.size;
  }
  return total;
}
