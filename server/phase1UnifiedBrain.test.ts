import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBrainContext,
  compileBrainPromptBlock,
  invalidateBrainCache,
} from './creatorBrain.ts';
import {
  buildDnaEnvelope,
  invalidateDnaEnvelopeCache,
} from '../src/services/dnaEnvelopeService.ts';
import {
  dismissDirectorNudge,
  fetchProactiveDirectorNudges,
  filterVisibleDirectorNudges,
  getCachedProactiveNudges,
  getDismissedDirectorNudgeIds,
  resetProactiveNudgeClientStateForTests,
} from '../src/utils/proactiveNudgesClient.ts';
import type { EpisodicMemoryRow } from '../src/services/brain/agentMemoryService.ts';

function makeRule(overrides: Partial<EpisodicMemoryRow>): EpisodicMemoryRow {
  const now = new Date().toISOString();
  return {
    id: 'mem-1',
    user_id: 'u-unified-1',
    profile_id: 'profile-a',
    category: 'winning_pattern',
    fact_key: 'rule_1',
    fact_text: 'Open with immediate physical contrast in the first 1.2 seconds.',
    confidence: 0.92,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

test('Phase 1 Unified Brain: buildBrainContext & compileBrainPromptBlock propagate performance rules & episodic memories across non-Script studios without duplicates', async () => {
  const userId = 'u-unified-test';
  const profileId = 'profile-cinematic';
  invalidateBrainCache(userId, profileId);

  const winRule = makeRule({
    id: 'perf-win-1',
    category: 'winning_pattern',
    fact_key: 'perf_win_1',
    fact_text: 'Cut ceiling light off inside 1.2s for 3x higher saves.',
  });
  const flopRule = makeRule({
    id: 'perf-flop-1',
    category: 'flop_guardrail',
    fact_key: 'perf_flop_1',
    fact_text: 'Avoid static desk intros over 4 seconds without B-roll movement.',
  });
  const styleNote = makeRule({
    id: 'epi-style-1',
    category: 'creative_rejection',
    fact_key: 'no_hype_intros',
    fact_text: 'Never start hooks with "Listen up creators" or hype shouting.',
  });

  let perfLoads = 0;
  let episodicLoads = 0;

  const ctx = await buildBrainContext({
    userId,
    profileId,
    taskType: 'brainstorm',
    supabaseClient: null,
    loadDbDnaFn: async () => ({
      niche: 'Indie Filmmaking',
      toneOfVoice: 'Calm director',
    }),
    loadDbWorkspaceFn: async () => null,
    loadRadarTasteFn: async () => null,
    loadPerformanceRulesFn: async () => {
      perfLoads += 1;
      return [winRule, flopRule];
    },
    loadEpisodicMemoriesFn: async () => {
      episodicLoads += 1;
      // Include a duplicate winning_pattern inside episodic list to verify deduplication
      return [winRule, styleNote];
    },
    retrieveContextFn: async () => ({
      playbook: null,
      personalWinners: [],
      nichePatterns: [],
    }),
  });

  assert.equal(perfLoads, 1);
  assert.equal(episodicLoads, 1);

  // Second call hits 45s cache with zero redundant DB reads
  const cachedCarouselCtx = await buildBrainContext({
    userId,
    profileId,
    taskType: 'carousels',
    supabaseClient: null,
  });
  assert.equal(perfLoads, 1);
  assert.equal(episodicLoads, 1);

  const brainstormPrompt = compileBrainPromptBlock(ctx);
  assert.match(brainstormPrompt, /VERIFIED PAST PERFORMANCE RULES/);
  assert.match(brainstormPrompt, /Cut ceiling light off inside 1\.2s/);
  assert.match(brainstormPrompt, /Avoid static desk intros/);
  assert.match(brainstormPrompt, /RECENT EPISODIC CREATOR NOTES/);
  assert.match(brainstormPrompt, /Never start hooks with "Listen up creators"/);

  // Ensure winning_pattern appears once, not duplicated inside Episodic block
  const occurrences = brainstormPrompt.split('Cut ceiling light off inside 1.2s').length - 1;
  assert.equal(occurrences, 1);

  const carouselPrompt = compileBrainPromptBlock(cachedCarouselCtx);
  assert.match(carouselPrompt, /Cut ceiling light off inside 1\.2s/);

  // Prefix-cache skip flags cleanly omit rules or episodic memories when requested
  const headOnlyPrompt = compileBrainPromptBlock(ctx, {
    skipPerformanceRules: true,
    skipEpisodicMemories: true,
  });
  assert.equal(headOnlyPrompt.includes('VERIFIED PAST PERFORMANCE RULES'), false);
  assert.equal(headOnlyPrompt.includes('RECENT EPISODIC CREATOR NOTES'), false);

  invalidateBrainCache(userId, profileId);
});

test('Phase 1 DNA Cache: buildDnaEnvelope isolates cached profiles per (userId, profileId) and invalidates selectively', async () => {
  const userId = 'u-multi-profile';
  invalidateDnaEnvelopeCache(userId);

  let loadCount = 0;
  const mockSupabaseForProfile = (nicheLabel: string) =>
    ({
      from: () => ({
        select: () => ({
          eq: () => ({
            limit: () => ({
              maybeSingle: async () => {
                loadCount += 1;
                return { data: { brand_name: `Brand ${nicheLabel}`, niche: nicheLabel }, error: null };
              },
            }),
          }),
        }),
      }),
    }) as any;

  const envA = await buildDnaEnvelope(userId, {
    profileId: 'profile-film',
    supabase: mockSupabaseForProfile('Filmmaking'),
    loadCloudSqlProfile: async () => null,
  });
  assert.equal(envA.niche, 'Filmmaking');
  const afterA = loadCount;

  const envB = await buildDnaEnvelope(userId, {
    profileId: 'profile-coffee',
    supabase: mockSupabaseForProfile('Specialty Coffee'),
    loadCloudSqlProfile: async () => null,
  });
  assert.equal(envB.niche, 'Specialty Coffee');
  assert.ok(loadCount > afterA, 'Different profileId must NOT hit profile A cache');

  // Re-reading profile-film must hit cache without switching to coffee
  const envACached = await buildDnaEnvelope(userId, {
    profileId: 'profile-film',
    supabase: mockSupabaseForProfile('ShouldNotRun'),
    loadCloudSqlProfile: async () => null,
  });
  assert.equal(envACached.niche, 'Filmmaking');

  // Selective invalidation clears only profile-film
  invalidateDnaEnvelopeCache(userId, 'profile-film');
  const envARefetched = await buildDnaEnvelope(userId, {
    profileId: 'profile-film',
    supabase: mockSupabaseForProfile('Cinema Gear'),
    loadCloudSqlProfile: async () => null,
  });
  assert.equal(envARefetched.niche, 'Cinema Gear');
  assert.equal(getCachedProactiveNudges(userId, 'profile-film'), null);

  invalidateDnaEnvelopeCache(userId);
});

test('Phase 1 Ambient Director Pulse client: deduplicates in-flight fetches, isolates profiles, and filters dismissed nudges', async () => {
  resetProactiveNudgeClientStateForTests();
  let fetchCalls = 0;

  const mockFetcher = async () => {
    fetchCalls += 1;
    return {
      ok: true,
      json: async () => ({
        ok: true,
        nudges: [
          {
            id: 'nudge-low',
            kind: 'taste_radar_match',
            label: 'Pull 5 taste matches',
            detail: 'Calibrated',
            prompt: 'Filter VideoRadar',
            priority: 75,
          },
          {
            id: 'nudge-high',
            kind: 'competitor_breakout',
            label: 'Dissect 4x outlier',
            detail: '4.1x views',
            prompt: 'Dissect reel',
            priority: 100,
          },
        ],
      }),
    } as any;
  };

  // Simultaneous mounts (Home + Drawer) deduplicate to 1 network request
  const [res1, res2] = await Promise.all([
    fetchProactiveDirectorNudges({ userId: 'u-1', profileId: 'p-1', fetcher: mockFetcher }),
    fetchProactiveDirectorNudges({ userId: 'u-1', profileId: 'p-1', fetcher: mockFetcher }),
  ]);
  assert.equal(fetchCalls, 1);
  assert.equal(res1.length, 2);
  assert.equal(res2.length, 2);

  // Dismissal filters out nudge-high across surfaces while preserving priority order
  dismissDirectorNudge('u-1', 'p-1', 'nudge-high');
  const dismissedP1 = getDismissedDirectorNudgeIds('u-1', 'p-1');
  const visibleP1 = filterVisibleDirectorNudges(res1, dismissedP1, 3);
  assert.deepEqual(
    visibleP1.map((n) => n.id),
    ['nudge-low']
  );

  // Different profile p-2 stays unaffected
  const dismissedP2 = getDismissedDirectorNudgeIds('u-1', 'p-2');
  assert.equal(dismissedP2.size, 0);

  resetProactiveNudgeClientStateForTests();
});
