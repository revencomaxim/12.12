import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveOverallHealthStatus,
  normalizeSystemHealthSnapshot,
} from './systemHealthUtils';

test('normalizeSystemHealthSnapshot maps backend scrapeCreatorsConfigured to scrapeCreatorsOk', () => {
  const snapshot = normalizeSystemHealthSnapshot(
    {
      supabaseOk: true,
      r2Ok: true,
      r2Mode: 'worker',
      r2Bucket: 'youtumax-media',
      r2Error: null,
      r2Configured: true,
      scrapeCreatorsConfigured: true,
    },
    '2026-12-10T18:00:00.000Z'
  );

  assert.equal(snapshot.supabaseOk, true);
  assert.equal(snapshot.r2Ok, true);
  assert.equal(snapshot.scrapeCreatorsOk, true);
  assert.equal(snapshot.geminiOk, true);
  assert.equal(snapshot.ok, true);
  assert.equal(deriveOverallHealthStatus(snapshot, false, false), 'healthy');
});

test('normalizeSystemHealthSnapshot reports degraded when SCRAPECREATORS_API_KEY is genuinely missing', () => {
  const snapshot = normalizeSystemHealthSnapshot({
    supabaseOk: true,
    r2Ok: true,
    scrapeCreatorsConfigured: false,
  });

  assert.equal(snapshot.scrapeCreatorsOk, false);
  assert.equal(snapshot.ok, false);
  assert.equal(deriveOverallHealthStatus(snapshot, false, false), 'degraded');
});

test('deriveOverallHealthStatus handles checking, auth-required, and offline states cleanly', () => {
  assert.equal(deriveOverallHealthStatus(null, true, false), 'checking');
  assert.equal(deriveOverallHealthStatus(null, false, true), 'auth-required');
  assert.equal(deriveOverallHealthStatus(null, false, false), 'offline');
});
