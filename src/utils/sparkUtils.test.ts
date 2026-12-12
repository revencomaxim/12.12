import test from 'node:test';
import assert from 'node:assert/strict';
import { LOCAL_SPARK_BANK } from '../data/localSparkBank';
import { REFERENCE_SCRIPTS } from '../data/referenceScripts';
import { createBlankBlueprint } from './scriptUtils';
import {
  DEFAULT_STARTER_SPARKS,
  LOCAL_SPARK_BANK_SIZE,
  NON_GYM_LOCAL_SPARK_BANK,
  SPARK_REFRESH_INTERVAL_MS,
  advanceLocalSparksCache,
  advanceVaultSparksCache,
  buildVaultSparksPool,
  formatNextSparkRefresh,
  getInitialLocalSparks,
  isSparksCacheStale,
  pickLocalSparksBatch,
  sanitizeSparksList,
} from './sparkUtils';

test('LOCAL_SPARK_BANK contains 1,000 raw sparks and NON_GYM_LOCAL_SPARK_BANK filters out gym defaults', () => {
  assert.equal(LOCAL_SPARK_BANK.length, 1000);
  const unique = new Set(LOCAL_SPARK_BANK.map((s) => s.trim().toLowerCase()));
  assert.equal(unique.size, 1000);
  assert.equal(LOCAL_SPARK_BANK_SIZE, NON_GYM_LOCAL_SPARK_BANK.length);
  assert.ok(NON_GYM_LOCAL_SPARK_BANK.length > 500);
});

test('pickLocalSparksBatch and advanceLocalSparksCache rotate cleanly across NON_GYM_LOCAL_SPARK_BANK without repeats', () => {
  const first = pickLocalSparksBatch(0);
  assert.equal(first.sparks.length, 4);
  assert.equal(first.nextCursor, 4);

  const bankLen = NON_GYM_LOCAL_SPARK_BANK.length;
  const wrapped = pickLocalSparksBatch(bankLen - 2);
  assert.equal(wrapped.sparks.length, 4);
  assert.equal(wrapped.sparks[0], NON_GYM_LOCAL_SPARK_BANK[bankLen - 2]);
  assert.equal(wrapped.sparks[2], NON_GYM_LOCAL_SPARK_BANK[0]);
  assert.equal(wrapped.nextCursor, 2);

  const now = Date.UTC(2026, 10, 26, 12, 0, 0);
  const initial = getInitialLocalSparks(now);
  assert.equal(initial.source, 'local');
  assert.equal(initial.sparks.length, 4);

  const next = advanceLocalSparksCache(initial.localCursor, now + SPARK_REFRESH_INTERVAL_MS);
  assert.equal(next.source, 'local');
  assert.notDeepEqual(next.sparks, initial.sparks);
});

test('isSparksCacheStale triggers refresh when missing, invalid, or >= 4 hours old', () => {
  const now = Date.UTC(2026, 10, 25, 18, 0, 0);
  assert.equal(isSparksCacheStale('', now), true);
  assert.equal(isSparksCacheStale('not-a-date', now), true);
  assert.equal(isSparksCacheStale(new Date(now - SPARK_REFRESH_INTERVAL_MS).toISOString(), now), true);
  assert.equal(
    isSparksCacheStale(new Date(now - SPARK_REFRESH_INTERVAL_MS + 60_000).toISOString(), now),
    false
  );
});

test('formatNextSparkRefresh produces clean countdown strings', () => {
  const now = Date.UTC(2026, 10, 25, 18, 0, 0);
  const twoHoursAgo = new Date(now - 2 * 60 * 60 * 1000).toISOString();
  assert.equal(formatNextSparkRefresh(twoHoursAgo, now), 'Next free rotate in 2h');

  const almostDone = new Date(now - SPARK_REFRESH_INTERVAL_MS + 30_000).toISOString();
  assert.equal(formatNextSparkRefresh(almostDone, now), 'Rotating soon');
});

test('sanitizeSparksList deduplicates, trims, and pads to exactly 4 valid sparks', () => {
  const result = sanitizeSparksList([
    '  Why 24fps beats 60fps in dark gym lighting  ',
    'Why 24fps beats 60fps in dark gym lighting',
    'short',
    'How a $15 practical tungsten bulb transforms flat talking-head backgrounds',
  ]);
  assert.equal(result.length, 4);
  assert.equal(result[0], 'Why 24fps beats 60fps in dark gym lighting');
  assert.equal(result[2], DEFAULT_STARTER_SPARKS[0]);
});

test('buildVaultSparksPool prioritizes auto-vaulted Bangers and advanceVaultSparksCache rotates with zero tokens', () => {
  const banger = {
    ...createBlankBlueprint(41, 30),
    id: 'banger-spark-1',
    title: 'Anamorphic Gym Depth Hack',
    performanceLog: {
      outcome: 'banger' as const,
      views: 74000,
      saves: 2900,
      lesson: 'Opened with foreground dumbbell silhouette wipe',
      loggedAt: '2026-11-26T15:00:00.000Z',
    },
  };
  const pool = buildVaultSparksPool([banger, ...REFERENCE_SCRIPTS]);
  assert.ok(pool.length >= 12);
  assert.match(pool[0], /Proven Banger/i);
  assert.match(pool[0], /Anamorphic Gym Depth Hack/);

  const now = Date.UTC(2026, 10, 27, 10, 0, 0);
  const first = advanceVaultSparksCache(undefined, pool, now, 0);
  assert.equal(first.source, 'vault');
  assert.equal(first.sparks.length, 4);
  assert.equal(first.vaultCursor, 4);

  const second = advanceVaultSparksCache(first.vaultCursor, pool, now + 1000, 0);
  assert.equal(second.source, 'vault');
  assert.notDeepEqual(second.sparks, first.sparks);
});

