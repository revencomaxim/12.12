import test from 'node:test';
import assert from 'node:assert/strict';
import { REFERENCE_SCRIPTS } from '../data/referenceScripts';
import { createBlankBlueprint } from './scriptUtils';
import {
  buildReferenceSummaryWithBangers,
  collectBangerVaultScripts,
  isBangerScript,
  mergeReferenceVaultScripts,
  pickSafeActiveScriptId,
} from './vaultUtils';

test('isBangerScript and collectBangerVaultScripts detect banger scripts sorted by recency', () => {
  const bangerOld = {
    ...createBlankBlueprint(31, 30),
    id: 'banger-old',
    title: 'Old Banger',
    performanceLog: {
      outcome: 'banger' as const,
      views: 42000,
      saves: 1800,
      lesson: 'Fast 2s visual proof held retention',
      loggedAt: '2026-11-20T10:00:00.000Z',
    },
  };
  const bangerNew = {
    ...createBlankBlueprint(32, 30),
    id: 'banger-new',
    title: 'New Banger',
    performanceLog: {
      outcome: 'banger' as const,
      views: 95000,
      saves: 4100,
      lesson: 'Split-screen hook crushed saves',
      loggedAt: '2026-11-25T10:00:00.000Z',
    },
  };
  const flopScript = {
    ...createBlankBlueprint(33, 30),
    id: 'flop-1',
    title: 'Flop Script',
    performanceLog: {
      outcome: 'flop' as const,
      views: 900,
      lesson: 'Hook dragged past 6 seconds',
      loggedAt: '2026-11-26T10:00:00.000Z',
    },
  };

  const unverifiedBanger = {
    ...createBlankBlueprint(34, 30),
    id: 'unverified-banger',
    title: 'Draft Marked Banger Without Metrics',
    performanceLog: {
      outcome: 'banger' as const,
      lesson: 'No views or saves entered yet',
      loggedAt: '2026-11-27T10:00:00.000Z',
    },
  };

  assert.equal(isBangerScript(bangerOld), true);
  assert.equal(isBangerScript(flopScript), false);
  assert.equal(isBangerScript(unverifiedBanger), false);

  const collected = collectBangerVaultScripts([bangerOld, flopScript, unverifiedBanger, bangerNew]);
  assert.deepEqual(
    collected.map((s) => s.id),
    ['banger-new', 'banger-old']
  );
});

test('mergeReferenceVaultScripts auto-includes Bangers at top, deduplicates by ID, and removes when outcome changes', () => {
  const banger = {
    ...createBlankBlueprint(35, 30),
    id: 'my-banger-35',
    title: 'My Proven Banger',
    performanceLog: {
      outcome: 'banger' as const,
      views: 120000,
      saves: 5400,
      lesson: 'Immediate audio drop in first 1.5s',
      loggedAt: '2026-11-26T12:00:00.000Z',
    },
  };
  const merged = mergeReferenceVaultScripts(REFERENCE_SCRIPTS, [banger]);
  assert.equal(merged[0].id, 'my-banger-35');
  assert.equal(merged.length, REFERENCE_SCRIPTS.length + 1);

  // Deduplication if base already contains same id
  const mergedDup = mergeReferenceVaultScripts([banger, ...REFERENCE_SCRIPTS], [banger]);
  assert.equal(mergedDup.filter((s) => s.id === 'my-banger-35').length, 1);

  // Changing verdict away from banger removes it automatically
  const downgraded = {
    ...banger,
    performanceLog: { ...banger.performanceLog, outcome: 'solid' as const },
  };
  const afterDowngrade = mergeReferenceVaultScripts(REFERENCE_SCRIPTS, [downgraded]);
  assert.equal(afterDowngrade.some((s) => s.id === 'my-banger-35'), false);
});

test('buildReferenceSummaryWithBangers prioritizes Banger winners in AI summary context', () => {
  const banger = {
    ...createBlankBlueprint(36, 30),
    id: 'banger-summary-test',
    title: 'Zero-Motion-Blur Mistake',
    performanceLog: {
      outcome: 'banger' as const,
      views: 88000,
      saves: 3200,
      lesson: 'Opened directly on 24fps vs 60fps side-by-side',
      loggedAt: '2026-11-27T09:00:00.000Z',
    },
  };
  const merged = mergeReferenceVaultScripts(REFERENCE_SCRIPTS, [banger]);
  const summary = buildReferenceSummaryWithBangers(merged);
  assert.match(summary, /\[PROVEN BANGER/);
  assert.match(summary, /Zero-Motion-Blur Mistake/);
  assert.match(summary, /88K views/);
});

test('collectBangerVaultScripts and buildReferenceSummaryWithBangers prioritize highest followersGained first', () => {
  const highViewsLowFollowers = {
    ...createBlankBlueprint(37, 30),
    id: 'banger-low-followers',
    title: 'Viral Views Few Follows',
    performanceLog: {
      outcome: 'banger' as const,
      views: 240000,
      saves: 8000,
      followersGained: 140,
      lesson: 'High reach broad meme',
      loggedAt: '2026-11-28T10:00:00.000Z',
    },
  };
  const topFollowerDriver = {
    ...createBlankBlueprint(38, 30),
    id: 'banger-top-followers',
    title: 'Darkroom Color Grade Breakdown',
    performanceLog: {
      outcome: 'banger' as const,
      views: 64000,
      saves: 3100,
      followersGained: 2450,
      lesson: 'Deep craft breakdown triggered massive profile visits + follows',
      loggedAt: '2026-11-20T10:00:00.000Z',
    },
  };
  const noFollowersLogged = {
    ...createBlankBlueprint(39, 30),
    id: 'banger-no-followers',
    title: 'Unlogged Follower Banger',
    performanceLog: {
      outcome: 'banger' as const,
      views: 150000,
      saves: 4500,
      lesson: 'Strong hook',
      loggedAt: '2026-11-29T10:00:00.000Z',
    },
  };

  const collected = collectBangerVaultScripts([
    highViewsLowFollowers,
    noFollowersLogged,
    topFollowerDriver,
  ]);
  assert.deepEqual(
    collected.map((s) => s.id),
    ['banger-top-followers', 'banger-low-followers', 'banger-no-followers']
  );

  const merged = mergeReferenceVaultScripts(REFERENCE_SCRIPTS, [
    highViewsLowFollowers,
    topFollowerDriver,
  ]);
  assert.equal(merged[0].id, 'banger-top-followers');

  const summary = buildReferenceSummaryWithBangers(merged);
  assert.match(summary, /PRIORITY DIRECTIVE/);
  assert.match(summary, /TOP FOLLOWER-DRIVER BANGER/);
  assert.match(summary, /\+2\.5K followers/);
  assert.ok(
    summary.indexOf('Darkroom Color Grade Breakdown') <
      summary.indexOf('Viral Views Few Follows')
  );
});

test('pickSafeActiveScriptId keeps valid active selection and falls back to non-archived script when archived or missing', () => {
  const s1 = { ...createBlankBlueprint(31, 30), id: 's1', archived: true };
  const s2 = { ...createBlankBlueprint(32, 30), id: 's2', archived: false };
  const s3 = { ...createBlankBlueprint(33, 30), id: 's3', archived: false };

  // Prefer non-archived on boot/cloud init when current is archived
  assert.equal(pickSafeActiveScriptId([s1, s2, s3], 's1', { preferNonArchived: true }), 's2');
  // Keep valid explicit selection when preferNonArchived is false (e.g. inspecting archived script)
  assert.equal(pickSafeActiveScriptId([s1, s2, s3], 's1', { preferNonArchived: false }), 's1');
  // Keep normal active selection
  assert.equal(pickSafeActiveScriptId([s1, s2, s3], 's3', { preferNonArchived: true }), 's3');
  // Missing ID falls back to first active script (not archived s1!)
  assert.equal(pickSafeActiveScriptId([s1, s2, s3], 'deleted-id', { preferNonArchived: true }), 's2');
  // If all scripts are archived, falls back to first script instead of empty string
  assert.equal(pickSafeActiveScriptId([s1], 'missing', { preferNonArchived: true }), 's1');
  assert.equal(pickSafeActiveScriptId([], 'missing', { preferNonArchived: true }), '');
});
