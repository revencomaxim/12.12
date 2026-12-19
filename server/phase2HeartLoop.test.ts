import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {
  buildAutoSyncedPerformancePatch,
  classifyPostOutcomeRelativeToBaseline,
  computeChannelBaselineViews,
  matchPulsePostsToScripts,
} from '../src/utils/heartLoopAutoSync.ts';
import {
  buildBrainContext,
  compileBrainPromptBlock,
  invalidateBrainCache,
} from './creatorBrain.ts';
import { createPerformanceCheckinRouter } from '../src/routes/performanceCheckinRoutes.ts';
import { createHeartLoopRouter } from '../src/routes/heartLoopRoutes.ts';
import type { InstagramPulsePost } from '../src/utils/instagramPulseUtils.ts';
import type { ScriptBlueprint } from '../src/types/script.ts';

function makePost(overrides: Partial<InstagramPulsePost>): InstagramPulsePost {
  return {
    shortcode: 'ABC123',
    url: 'https://instagram.com/reel/ABC123/',
    permalink: 'https://instagram.com/reel/ABC123/',
    isVideo: true,
    title: 'Sample Reel',
    caption: 'Sample caption text',
    viewCount: 10_000,
    likeCount: 600,
    commentCount: 40,
    viewDelta: 0,
    likeDelta: 0,
    commentDelta: 0,
    durationLabel: '0:42',
    takenAt: Date.now(),
    publishedLabel: 'Today',
    isPastWeek: true,
    thumbnailUrl: '',
    videoUrl: '',
    ...overrides,
  };
}

function makeScript(overrides: Partial<ScriptBlueprint>): ScriptBlueprint {
  return {
    id: 'script-1',
    title: 'Default Script',
    format: 'talking_head',
    idealLength: '45s',
    productionStage: 'posted',
    timeline: [
      {
        id: 'b1',
        section: 'Hook',
        timeRange: '0-3s',
        spokenScript: 'Stop editing your reels backwards if you want retention.',
        visualCue: 'Tight close-up',
      },
    ],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  } as ScriptBlueprint;
}

test('Phase 2 Heart Loop: matches Instagram Reels to scripts (exact + semantic), classifies against median baseline, and preserves manual notes', () => {
  const posts: InstagramPulsePost[] = [
    makePost({
      shortcode: 'WIN_001',
      linkedScriptId: 'script-exact',
      caption: 'Completely custom caption',
      viewCount: 48_000,
      likeCount: 3_100,
    }),
    makePost({
      shortcode: 'FLOP_002',
      title: 'Why morning cold showers destroy editing focus',
      caption: 'Morning cold showers destroy editing focus for solo filmmakers',
      viewCount: 2_200,
      likeCount: 95,
    }),
    makePost({
      shortcode: 'SOLID_003',
      caption: 'Unrelated coffee vlog in Lisbon',
      viewCount: 12_000,
      likeCount: 520,
    }),
    makePost({
      shortcode: 'BASE_004',
      caption: 'Another baseline post',
      viewCount: 10_000,
      likeCount: 450,
    }),
  ];

  const scripts: ScriptBlueprint[] = [
    makeScript({
      id: 'script-exact',
      title: 'Three Lighting Mistakes Killing Your Talking Head',
      performanceLog: {
        outcome: 'solid',
        views: 1_000,
        lesson: 'Creator custom note to preserve',
        metricsSource: 'manual',
        loggedAt: '2026-12-10T00:00:00.000Z',
      },
    }),
    makeScript({
      id: 'script-semantic',
      title: 'Morning Cold Showers Destroy Editing Focus',
      productionStage: 'shot',
      timeline: [
        {
          id: 'b1',
          section: 'Hook',
          timeSegment: '0-3s',
          onScreenText: 'Cold showers ruin focus',
          spokenScript: 'Morning cold showers destroy editing focus for solo filmmakers.',
          visualCue: 'Desk shot',
        },
      ],
    }),
    makeScript({
      id: 'script-unrelated',
      title: 'Best Budget Microphones Under $100',
      timeline: [
        {
          id: 'b1',
          section: 'Hook',
          timeSegment: '0-3s',
          onScreenText: 'Budget mics under $100',
          spokenScript: 'Never spend five hundred dollars on a podcast mic.',
          visualCue: 'Mic closeup',
        },
      ],
    }),
  ];

  const baseline = computeChannelBaselineViews(posts);
  assert.equal(baseline.medianViews, 11_000);
  assert.equal(classifyPostOutcomeRelativeToBaseline(posts[0], baseline).outcome, 'banger');
  assert.equal(classifyPostOutcomeRelativeToBaseline(posts[1], baseline).outcome, 'flop');
  assert.equal(classifyPostOutcomeRelativeToBaseline(posts[2], baseline).outcome, 'solid');

  const matches = matchPulsePostsToScripts(posts, scripts);
  assert.equal(matches.length, 2, 'should match exact linked script + semantic match, ignoring unrelated script');

  const exactMatch = matches.find((m) => m.script.id === 'script-exact');
  assert.ok(exactMatch);
  assert.equal(exactMatch.matchReason, 'linked_script_id');
  assert.equal(exactMatch.classifiedOutcome, 'banger');

  const exactPatch = buildAutoSyncedPerformancePatch(exactMatch, '2026-12-19T12:00:00.000Z');
  assert.equal(exactPatch.changed, true);
  assert.equal(exactPatch.nextLog.views, 48_000);
  assert.equal(exactPatch.nextLog.lesson, 'Creator custom note to preserve');
  assert.equal(exactPatch.nextLog.outcome, 'solid', 'manual creator outcome must be respected');

  const semanticMatch = matches.find((m) => m.script.id === 'script-semantic');
  assert.ok(semanticMatch);
  assert.equal(semanticMatch.matchReason, 'semantic_overlap');
  assert.equal(semanticMatch.classifiedOutcome, 'flop');

  const semanticPatch = buildAutoSyncedPerformancePatch(semanticMatch, '2026-12-19T12:00:00.000Z');
  assert.equal(semanticPatch.changed, true);
  assert.equal(semanticPatch.shouldDistillBrain, true);
  assert.equal(semanticPatch.nextLog.outcome, 'flop');
  assert.equal(semanticPatch.nextLog.metricsSource, 'instagram_auto_sync');
});

test('Phase 2 Brain Bridge: buildBrainContext & compileBrainPromptBlock propagate learned voice_style edit habits across non-Script studios', async () => {
  const userId = `u-p2-voice-${Date.now()}`;
  const profileId = 'profile-voice-1';
  invalidateBrainCache(userId, profileId);

  const ctx = await buildBrainContext({
    userId,
    profileId,
    taskType: 'carousels',
    creatorDna: { primaryNiche: 'Filmmaking & Editing', wpm: 155 },
    retrieveContextFn: async () => ({ playbook: null, personalWinners: [], nichePatterns: [] }),
    loadDbDnaFn: async () => null,
    loadDbWorkspaceFn: async () => null,
    loadRadarTasteFn: async () => null,
    loadPerformanceRulesFn: async () => [],
    loadEpisodicMemoriesFn: async () => [],
    loadVoicePlaybookRulesFn: async () => [
      {
        id: 'vr-1',
        userId,
        profileId,
        ruleText: 'Open every hook with a sharp visual tension under 9 words.',
        antiPattern: 'Hey guys welcome back intros',
        scope: 'voice_style',
        structureArchetype: 'all',
        source: 'edit_learned',
        confidence: 0.84,
        utilityScore: 0.9,
        evidenceCount: 3,
        timesRetrieved: 4,
        keptCount: 4,
        rewrittenCount: 0,
        pinned: true,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-18T00:00:00.000Z',
      },
    ],
  });

  const carouselPrompt = compileBrainPromptBlock(ctx);
  assert.match(carouselPrompt, /LEARNED VOICE & EDIT HABITS/i);
  assert.match(carouselPrompt, /sharp visual tension under 9 words/i);
  assert.match(carouselPrompt, /Avoid: Hey guys welcome back intros/i);

  const scriptPrompt = compileBrainPromptBlock(ctx, { skipVoicePlaybookRules: true });
  assert.doesNotMatch(scriptPrompt, /LEARNED VOICE & EDIT HABITS/i);
});

test('Phase 2 Routes: performance-checkin promotes Golden Exemplars and /api/heart endpoints handle list, dismiss, and anti-pollution auto-sync', async () => {
  const app = express();
  app.use(express.json());

  const fakeAuth: any = (req: any, _res: any, next: any) => {
    req.verifiedActor = { id: 'user-heart-1', kind: 'user' };
    next();
  };

  let outcomeMemoryCalledWith: any = null;
  app.use(
    createPerformanceCheckinRouter({
      authMiddleware: fakeAuth,
      distillRulesImpl: async () => ({
        ok: true,
        skipped: false,
        learnedRules: [
          {
            kind: 'winning_pattern',
            factKey: 'wp_1',
            ruleText: 'Lead with a 3-second color-grade before/after reveal.',
            evidenceSummary: '85,000 views',
            confidence: 0.92,
            tags: ['hook'],
          },
        ],
      }),
      recordOutcomeMemoryImpl: async (params) => {
        outcomeMemoryCalledWith = params;
        return { skipped: false, rulesSaved: 1, exemplarSaved: true };
      },
    })
  );

  let dismissedId = '';
  let autoSyncDistillCount = 0;
  app.use(
    createHeartLoopRouter({
      authMiddleware: fakeAuth,
      listPerformanceRulesImpl: async () => [
        {
          id: 'ep-rule-1',
          user_id: 'user-heart-1',
          profile_id: 'profile-primary',
          category: 'winning_pattern',
          fact_key: 'wp_1',
          fact_text: 'Lead with a 3-second color-grade before/after reveal.',
          confidence: 0.92,
          source_thread_id: null,
          expires_at: null,
          dismissed_at: null,
          created_at: '2026-12-18T00:00:00.000Z',
          updated_at: '2026-12-18T00:00:00.000Z',
        },
      ],
      listPlaybookImpl: async () => ({
        ok: true,
        rules: [
          {
            id: 'pb-rule-1',
            userId: 'user-heart-1',
            profileId: 'profile-primary',
            ruleText: 'Keep Beat 1 spoken opener under 10 words.',
            antiPattern: 'Long throat-clearing setups',
            scope: 'voice_style',
            structureArchetype: 'all',
            source: 'edit_learned',
            confidence: 0.82,
            utilityScore: 0.88,
            evidenceCount: 2,
            timesRetrieved: 3,
            keptCount: 3,
            rewrittenCount: 0,
            pinned: false,
            createdAt: '2026-12-18T00:00:00.000Z',
            updatedAt: '2026-12-18T00:00:00.000Z',
          },
        ],
        exemplars: [
          {
            id: 'ex-1',
            userId: 'user-heart-1',
            profileId: 'profile-primary',
            scriptId: 'sc-win-1',
            title: 'Winner',
            structureArchetype: 'experiment_verdict',
            format: 'talking_head',
            idealLength: '45s',
            source: 'banger_result',
            beatCadence: [],
            whyItWorked: 'Fast visual reveal',
            utilityScore: 0.95,
            pinned: false,
            createdAt: '2026-12-18T00:00:00.000Z',
            updatedAt: '2026-12-18T00:00:00.000Z',
          },
        ],
        stats: { totalRules: 1, totalExemplars: 1, rulesAppliedCount: 3 },
      }),
      dismissEpisodicImpl: async ({ memoryId }) => {
        dismissedId = memoryId;
        return { ok: true };
      },
      distillRulesImpl: async (input) => {
        autoSyncDistillCount += 1;
        return {
          ok: true,
          skipped: false,
          learnedRules: [
            {
              kind: input.outcome === 'flop' ? 'flop_guardrail' : 'winning_pattern',
              factKey: `auto_${input.scriptId}`,
              ruleText: `Auto learned from ${input.scriptTitle}`,
              evidenceSummary: `${input.views || 0} views`,
              confidence: 0.9,
              tags: ['auto'],
            },
          ],
        };
      },
      recordOutcomeMemoryImpl: async (params) => ({
        skipped: false,
        rulesSaved: 1,
        exemplarSaved: params.outcome === 'banger',
      }),
    })
  );

  const server = app.listen(0);
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Check-in promotes Golden Exemplar & forwards appliedRuleIds
    const checkinRes = await fetch(`${baseUrl}/api/scripts/performance-checkin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scriptId: 'sc-win-1',
        scriptTitle: 'Color Grade Reveal',
        outcome: 'banger',
        views: 85_000,
        appliedRuleIds: ['pb-rule-1'],
        beats: [{ section: 'Hook', spokenScript: 'Watch this color shift in 3 seconds.' }],
      }),
    });
    assert.equal(checkinRes.status, 200);
    const checkinJson: any = await checkinRes.json();
    assert.equal(checkinJson.goldenExemplarPromoted, true);
    assert.equal(checkinJson.playbookRulesSaved, 1);
    assert.deepEqual(outcomeMemoryCalledWith?.appliedRuleIds, ['pb-rule-1']);

    // 2. GET /api/heart/rules merges performance rules + voice habits + golden exemplars count
    const rulesRes = await fetch(`${baseUrl}/api/heart/rules?profileId=profile-primary`);
    assert.equal(rulesRes.status, 200);
    const rulesJson: any = await rulesRes.json();
    assert.equal(rulesJson.counts.totalActiveRules, 2);
    assert.equal(rulesJson.counts.winningPatterns, 1);
    assert.equal(rulesJson.counts.voiceHabits, 1);
    assert.equal(rulesJson.counts.goldenExemplars, 1);

    // 3. DELETE /api/heart/rules/:id dismisses rule
    const delRes = await fetch(
      `${baseUrl}/api/heart/rules/ep-rule-1?profileId=profile-primary&storageTarget=episodic`,
      { method: 'DELETE' }
    );
    assert.equal(delRes.status, 200);
    assert.equal(dismissedId, 'ep-rule-1');

    // 4. POST /api/heart/auto-sync-results enforces anti-pollution gate (skips 0-metric item)
    const syncRes = await fetch(`${baseUrl}/api/heart/auto-sync-results`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: 'profile-primary',
        matches: [
          { scriptId: 'sc-zero', scriptTitle: 'Zero Metric', outcome: 'banger', views: 0 },
          { scriptId: 'sc-real', scriptTitle: 'Real Winner', outcome: 'banger', views: 44_000 },
        ],
      }),
    });
    assert.equal(syncRes.status, 200);
    const syncJson: any = await syncRes.json();
    assert.equal(autoSyncDistillCount, 1, 'must skip 0-metric item per Hand 4B anti-pollution gate');
    assert.equal(syncJson.trainedCount, 1);
    assert.equal(syncJson.goldenExemplarsPromoted, 1);
  } finally {
    server.close();
  }
});
