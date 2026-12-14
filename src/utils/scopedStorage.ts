/**
 * Scoped client-side storage utility (`ytm:v3:*`) enforcing strict per-account
 * and per-profile isolation across localStorage and sessionStorage, plus
 * synchronous full-sweep purge on sign-out and account transitions.
 */

export const SCOPED_STORAGE_PREFIX = 'ytm:v3:';

export interface StorageLike {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface StorageScope {
  userId: string | null;
  profileId: string | null;
}

let activeScope: StorageScope = {
  userId: null,
  profileId: null,
};

export const LEGACY_PRIVATE_KEY_PATTERN =
  /^(ytm:v3:|cutline_|youtumax_|mr_|ytm_|sb-|supabase\.auth\.token$)/i;

export function normalizeScopeSegment(raw: string | null | undefined, fallback = 'anon'): string {
  const clean = String(raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 96);
  return clean || fallback;
}

export function setActiveStorageScope(
  userId: string | null | undefined,
  profileId?: string | null
): StorageScope {
  activeScope = {
    userId: userId && String(userId).trim() ? String(userId).trim() : null,
    profileId: profileId && String(profileId).trim() ? String(profileId).trim() : null,
  };
  return activeScope;
}

export function getActiveStorageScope(): StorageScope {
  return activeScope;
}

export function clearActiveStorageScope(): void {
  activeScope = { userId: null, profileId: null };
}

export function buildUserStorageKey(
  userId: string | null | undefined,
  key: string
): string {
  const uid = normalizeScopeSegment(userId, 'guest');
  const cleanKey = normalizeScopeSegment(key, 'data');
  return `${SCOPED_STORAGE_PREFIX}${uid}:${cleanKey}`;
}

export function buildProfileStorageKey(
  userId: string | null | undefined,
  profileId: string | null | undefined,
  key: string
): string {
  const uid = normalizeScopeSegment(userId, 'guest');
  const pid = normalizeScopeSegment(profileId, 'default');
  const cleanKey = normalizeScopeSegment(key, 'data');
  return `${SCOPED_STORAGE_PREFIX}${uid}:${pid}:${cleanKey}`;
}

export function resolveStorage(
  kind: 'local' | 'session' = 'local',
  override?: StorageLike | null
): StorageLike | null {
  if (override) return override;
  if (typeof window === 'undefined') return null;
  try {
    return kind === 'session' ? window.sessionStorage : window.localStorage;
  } catch {
    return null;
  }
}

export function getScopedItem(
  fullKey: string,
  storage?: StorageLike | null,
  kind: 'local' | 'session' = 'local'
): string | null {
  const store = resolveStorage(kind, storage);
  if (!store) return null;
  try {
    return store.getItem(fullKey);
  } catch {
    return null;
  }
}

export function setScopedItem(
  fullKey: string,
  value: string,
  storage?: StorageLike | null,
  kind: 'local' | 'session' = 'local'
): void {
  const store = resolveStorage(kind, storage);
  if (!store) return;
  try {
    store.setItem(fullKey, value);
  } catch {
    // ignore storage quota errors
  }
}

export function removeScopedItem(
  fullKey: string,
  storage?: StorageLike | null,
  kind: 'local' | 'session' = 'local'
): void {
  const store = resolveStorage(kind, storage);
  if (!store) return;
  try {
    store.removeItem(fullKey);
  } catch {
    // ignore storage removal errors
  }
}

export function getScopedJson<T>(
  fullKey: string,
  fallback: T,
  storage?: StorageLike | null,
  kind: 'local' | 'session' = 'local'
): T {
  const raw = getScopedItem(fullKey, storage, kind);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function setScopedJson(
  fullKey: string,
  value: unknown,
  storage?: StorageLike | null,
  kind: 'local' | 'session' = 'local'
): void {
  try {
    setScopedItem(fullKey, JSON.stringify(value), storage, kind);
  } catch {
    // ignore serialization/quota errors
  }
}

export function isPrivateWorkspaceStorageKey(key: string): boolean {
  return LEGACY_PRIVATE_KEY_PATTERN.test(key);
}

function collectMatchingKeys(
  store: StorageLike | null,
  predicate: (key: string) => boolean
): string[] {
  if (!store) return [];
  const matches: string[] = [];
  try {
    for (let i = 0; i < store.length; i += 1) {
      const k = store.key(i);
      if (k && predicate(k)) {
        matches.push(k);
      }
    }
  } catch {
    // ignore storage iteration errors
  }
  return matches;
}

/**
 * Synchronously removes every `ytm:v3:${userId}:*` entry for a specific user
 * across localStorage and sessionStorage.
 */
export function purgeUserScopedStorage(
  userId: string | null | undefined,
  options?: {
    localStorage?: StorageLike | null;
    sessionStorage?: StorageLike | null;
  }
): string[] {
  const uid = normalizeScopeSegment(userId, '');
  if (!uid) return [];
  const prefix = `${SCOPED_STORAGE_PREFIX}${uid}:`;
  const removed: string[] = [];
  const stores = [
    resolveStorage('local', options?.localStorage),
    resolveStorage('session', options?.sessionStorage),
  ];

  for (const store of stores) {
    const keys = collectMatchingKeys(store, (k) => k.startsWith(prefix));
    for (const k of keys) {
      try {
        store?.removeItem(k);
        removed.push(k);
      } catch {
        // ignore individual removal failures
      }
    }
  }
  return removed;
}

/**
 * Synchronously removes every `ytm:v3:${userId}:${profileId}:*` entry for a
 * specific profile across localStorage and sessionStorage.
 */
export function purgeProfileScopedStorage(
  userId: string | null | undefined,
  profileId: string | null | undefined,
  options?: {
    localStorage?: StorageLike | null;
    sessionStorage?: StorageLike | null;
  }
): string[] {
  const uid = normalizeScopeSegment(userId, '');
  const pid = normalizeScopeSegment(profileId, '');
  if (!uid || !pid) return [];
  const prefix = `${SCOPED_STORAGE_PREFIX}${uid}:${pid}:`;
  const removed: string[] = [];
  const stores = [
    resolveStorage('local', options?.localStorage),
    resolveStorage('session', options?.sessionStorage),
  ];

  for (const store of stores) {
    const keys = collectMatchingKeys(store, (k) => k.startsWith(prefix));
    for (const k of keys) {
      try {
        store?.removeItem(k);
        removed.push(k);
      } catch {
        // ignore individual removal failures
      }
    }
  }
  return removed;
}

/**
 * Synchronously sweeps ALL private workspace keys — both `ytm:v3:*` and any
 * legacy unscoped `cutline_*` / `youtumax_*` / `mr_*` / `ytm_*` / `sb-*` keys —
 * across localStorage and sessionStorage so sign-out or Account A -> Account B
 * transitions leave zero cross-account residue.
 */
export function purgeAllPrivateWorkspaceStorage(options?: {
  localStorage?: StorageLike | null;
  sessionStorage?: StorageLike | null;
  preserveSupabaseAuth?: boolean;
}): string[] {
  const removed: string[] = [];
  const stores = [
    resolveStorage('local', options?.localStorage),
    resolveStorage('session', options?.sessionStorage),
  ];

  for (const store of stores) {
    const keys = collectMatchingKeys(store, (k) => {
      if (options?.preserveSupabaseAuth && (/^sb-/i.test(k) || /^supabase\.auth\.token$/i.test(k))) {
        return false;
      }
      return isPrivateWorkspaceStorageKey(k);
    });
    for (const k of keys) {
      try {
        store?.removeItem(k);
        removed.push(k);
      } catch {
        // ignore individual removal failures
      }
    }
  }
  return removed;
}
