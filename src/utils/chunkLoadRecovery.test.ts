import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CHUNK_RELOAD_COOLDOWN_MS,
  CHUNK_RELOAD_STORAGE_KEY,
  attemptGuardedChunkReload,
  executeLazyImportWithRetry,
  isChunkLoadError,
  resetChunkLoadRecoveryForTests,
} from './chunkLoadRecovery';

function makeMockStorage() {
  const map = new Map<string, string>();
  return {
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
    dump() {
      return Object.fromEntries(map.entries());
    },
  };
}

test('isChunkLoadError detects Chrome, Safari, Firefox, and ChunkLoadError errors and ignores normal runtime errors', () => {
  assert.equal(
    isChunkLoadError(
      new TypeError(
        'Failed to fetch dynamically imported module: https://youtumax.com/assets/SfxVaultView-DG8Cdbjn.js'
      )
    ),
    true
  );
  assert.equal(
    isChunkLoadError(new TypeError('Importing a module script failed.')),
    true
  );
  assert.equal(
    isChunkLoadError(new Error('error loading dynamically imported module: /assets/Foo.js')),
    true
  );
  const webpackChunkErr = new Error('Loading chunk 42 failed.');
  webpackChunkErr.name = 'ChunkLoadError';
  assert.equal(isChunkLoadError(webpackChunkErr), true);

  // Nested cause
  assert.equal(
    isChunkLoadError(
      new Error('Lazy wrapper failed', {
        cause: new Error('Failed to fetch dynamically imported module: /assets/Bar.js'),
      })
    ),
    true
  );

  // Normal runtime errors must NOT be flagged
  assert.equal(isChunkLoadError(new Error('Cannot read properties of undefined (reading "id")')), false);
  assert.equal(isChunkLoadError(new Error('Request failed with status 500')), false);
  assert.equal(isChunkLoadError(null), false);
  assert.equal(isChunkLoadError(undefined), false);
  assert.equal(isChunkLoadError({}), false);
});

test('attemptGuardedChunkReload triggers reload once and suppresses repeated reloads inside the 15s cooldown window', () => {
  resetChunkLoadRecoveryForTests();
  const storage = makeMockStorage();
  let reloadCount = 0;
  const reload = () => {
    reloadCount += 1;
  };

  // First chunk error triggers reload and records timestamp
  const first = attemptGuardedChunkReload('vite:preloadError', {
    now: 100_000,
    storage,
    reload,
  });
  assert.equal(first, true);
  assert.equal(reloadCount, 1);
  assert.equal(storage.getItem(CHUNK_RELOAD_STORAGE_KEY), '100000');

  // Second error 2 seconds later is suppressed (no infinite loop!)
  const second = attemptGuardedChunkReload('error-boundary', {
    now: 102_000,
    storage,
    reload,
  });
  assert.equal(second, false);
  assert.equal(reloadCount, 1);

  // Still inside 15s window at 14.9s
  const third = attemptGuardedChunkReload('lazyWithRetry', {
    now: 100_000 + CHUNK_RELOAD_COOLDOWN_MS - 1,
    storage,
    reload,
  });
  assert.equal(third, false);
  assert.equal(reloadCount, 1);

  // After 15s cooldown expires, reload is allowed again
  const fourth = attemptGuardedChunkReload('error-boundary', {
    now: 100_000 + CHUNK_RELOAD_COOLDOWN_MS,
    storage,
    reload,
  });
  assert.equal(fourth, true);
  assert.equal(reloadCount, 2);
  assert.equal(storage.getItem(CHUNK_RELOAD_STORAGE_KEY), String(100_000 + CHUNK_RELOAD_COOLDOWN_MS));
});

test('attemptGuardedChunkReload stays safe when sessionStorage throws', () => {
  resetChunkLoadRecoveryForTests();
  let reloadCount = 0;
  const brokenStorage = {
    getItem() {
      throw new Error('SecurityError');
    },
    setItem() {
      throw new Error('QuotaExceededError');
    },
  };

  const allowed = attemptGuardedChunkReload('offline-private-mode', {
    now: 50_000,
    storage: brokenStorage,
    reload: () => {
      reloadCount += 1;
    },
  });
  assert.equal(allowed, true);
  assert.equal(reloadCount, 1);
});

test('executeLazyImportWithRetry triggers guarded reload once on chunk failure and rethrows without reloading on cooldown', async () => {
  resetChunkLoadRecoveryForTests();
  const storage = makeMockStorage();
  let reloadCount = 0;
  const chunkErr = new TypeError(
    'Failed to fetch dynamically imported module: https://youtumax.com/assets/SfxVaultView-DG8Cdbjn.js'
  );

  await assert.rejects(
    executeLazyImportWithRetry(async () => {
      throw chunkErr;
    }, {
      now: 200_000,
      storage,
      reload: () => {
        reloadCount += 1;
      },
      reloadGraceWaitMs: 0,
    }),
    chunkErr
  );
  assert.equal(reloadCount, 1);

  // Subsequent chunk error within cooldown rethrows cleanly without triggering a second reload
  await assert.rejects(
    executeLazyImportWithRetry(async () => {
      throw chunkErr;
    }, {
      now: 202_000,
      storage,
      reload: () => {
        reloadCount += 1;
      },
      reloadGraceWaitMs: 0,
    }),
    chunkErr
  );
  assert.equal(reloadCount, 1);
});
