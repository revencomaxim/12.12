import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

export const CHUNK_RELOAD_STORAGE_KEY = 'youtumax_chunk_reload_at';
export const CHUNK_RELOAD_COOLDOWN_MS = 15_000;

const CHUNK_LOAD_ERROR_PATTERNS = [
  'failed to fetch dynamically imported module',
  'importing a module script failed',
  'chunkloaderror',
  'error loading dynamically imported module',
  'unable to preload css',
];

let lastInMemoryReloadAt = 0;

function collectErrorStrings(error: unknown, seen = new Set<unknown>()): string[] {
  if (error === null || error === undefined) return [];
  if (typeof error === 'string') return [error];
  if (typeof error !== 'object') return [String(error)];
  if (seen.has(error)) return [];
  seen.add(error);

  const rec = error as Record<string, unknown>;
  const out: string[] = [];
  if (typeof rec.name === 'string') out.push(rec.name);
  if (typeof rec.message === 'string') out.push(rec.message);
  if (typeof rec.code === 'string') out.push(rec.code);
  if ('cause' in rec && rec.cause !== undefined) {
    out.push(...collectErrorStrings(rec.cause, seen));
  }
  if (out.length === 0 && typeof (error as { toString?: () => string }).toString === 'function') {
    const str = String(error);
    if (str && str !== '[object Object]') {
      out.push(str);
    }
  }
  return out;
}

export function isChunkLoadError(error: unknown): boolean {
  const parts = collectErrorStrings(error);
  if (parts.length === 0) return false;
  const combined = parts.join(' ').toLowerCase();
  return CHUNK_LOAD_ERROR_PATTERNS.some((pattern) => combined.includes(pattern));
}

export interface GuardedChunkReloadOptions {
  now?: number;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  reload?: () => void;
}

export function attemptGuardedChunkReload(
  reason?: string,
  options?: GuardedChunkReloadOptions
): boolean {
  const now = typeof options?.now === 'number' ? options.now : Date.now();
  const hasExplicitStorage = options !== undefined && 'storage' in options;
  const storage = hasExplicitStorage
    ? options.storage
    : typeof window !== 'undefined'
      ? (() => {
          try {
            return window.sessionStorage;
          } catch {
            return null;
          }
        })()
      : null;

  const reloadFn =
    options?.reload ??
    (typeof window !== 'undefined' && typeof window.location?.reload === 'function'
      ? () => window.location.reload()
      : null);

  if (!reloadFn) {
    return false;
  }

  let previousTimestamp = 0;
  if (storage) {
    try {
      const raw = storage.getItem(CHUNK_RELOAD_STORAGE_KEY);
      const parsed = raw ? Number(raw) : NaN;
      if (Number.isFinite(parsed) && parsed > 0) {
        previousTimestamp = parsed;
      }
    } catch {
      // Ignore storage access errors (e.g. private browsing restrictions)
    }
  }

  if (!hasExplicitStorage && lastInMemoryReloadAt > previousTimestamp) {
    previousTimestamp = lastInMemoryReloadAt;
  }

  if (
    previousTimestamp > 0 &&
    now - previousTimestamp >= 0 &&
    now - previousTimestamp < CHUNK_RELOAD_COOLDOWN_MS
  ) {
    return false;
  }

  if (storage) {
    try {
      storage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(now));
    } catch {
      // Ignore quota / storage write failures
    }
  }
  if (!hasExplicitStorage) {
    lastInMemoryReloadAt = now;
  }

  console.warn(
    `[chunkLoadRecovery] Recovering stale module chunk (${reason || 'dynamic-import'}); reloading page.`
  );
  reloadFn();
  return true;
}

export function resetChunkLoadRecoveryForTests(): void {
  lastInMemoryReloadAt = 0;
}

export async function executeLazyImportWithRetry<T>(
  importer: () => Promise<T>,
  options?: GuardedChunkReloadOptions & { reloadGraceWaitMs?: number }
): Promise<T> {
  try {
    return await importer();
  } catch (error) {
    if (isChunkLoadError(error)) {
      const reloaded = attemptGuardedChunkReload('lazyWithRetry', options);
      if (reloaded) {
        const waitMs =
          typeof options?.reloadGraceWaitMs === 'number' ? options.reloadGraceWaitMs : 1500;
        if (waitMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, waitMs));
        }
      }
    }
    throw error;
  }
}

export function lazyWithRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
  options?: GuardedChunkReloadOptions & { reloadGraceWaitMs?: number }
): LazyExoticComponent<T> {
  return lazy(() => executeLazyImportWithRetry(importer, options));
}
