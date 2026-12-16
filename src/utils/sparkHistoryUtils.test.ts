import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_SPARK_HISTORY,
  buildAvoidRecentAngles,
  loadRecentSparkAngles,
  mergeRollingSparkHistory,
  recordShownSparkAngles,
} from './sparkHistoryUtils.ts';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

test('mergeRollingSparkHistory deduplicates case-insensitively and trims cleanly to cap', () => {
  const existing = Array.from({ length: 40 }, (_, i) => `Angle number ${i + 1}`);
  const newlyShown = [
    'Fresh contrarian angle on lighting',
    'ANGLE NUMBER 1', // duplicate (case-insensitive)
    'Behind-the-scenes lens swap',
  ];

  const merged = mergeRollingSparkHistory(existing, newlyShown, MAX_SPARK_HISTORY);
  assert.equal(merged.length, MAX_SPARK_HISTORY);
  assert.equal(merged[0], 'Fresh contrarian angle on lighting');
  assert.equal(merged[1], 'ANGLE NUMBER 1');
  assert.equal(merged[2], 'Behind-the-scenes lens swap');

  const lowerSet = new Set(merged.map((m) => m.toLowerCase()));
  assert.equal(lowerSet.size, merged.length, 'Merged spark history must contain zero case-insensitive duplicates');
});

test('recordShownSparkAngles persists per-profile rolling history and feeds buildAvoidRecentAngles', () => {
  const storage = createMemoryStorage();

  recordShownSparkAngles(
    'profile-alpha',
    ['Turning point shooting in natural light', 'Why I ditched ring lights'],
    storage
  );
  recordShownSparkAngles(
    'profile-beta',
    ['My minimalist coffee bar workflow'],
    storage
  );

  const alphaHistory = loadRecentSparkAngles('profile-alpha', storage);
  const betaHistory = loadRecentSparkAngles('profile-beta', storage);
  assert.deepEqual(alphaHistory, [
    'Turning point shooting in natural light',
    'Why I ditched ring lights',
  ]);
  assert.deepEqual(betaHistory, ['My minimalist coffee bar workflow']);

  const avoidPayload = buildAvoidRecentAngles(
    'profile-alpha',
    ['Visible spark currently on screen', 'why i ditched ring lights'],
    storage
  );
  assert.equal(avoidPayload[0], 'Visible spark currently on screen');
  assert.equal(avoidPayload.length, 3);
});
