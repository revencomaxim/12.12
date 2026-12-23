import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_RATE_LIMIT_BUCKETS,
  SlidingWindowAiRateLimiter,
} from './aiRateLimiter.ts';
import {
  isVisualMontageProject,
  lintSpokenScript,
} from './spokenCraftLinter.ts';
import {
  computePreFlightVerdict,
  evaluateScriptPreFlight,
} from './preFlightRubric.ts';
import {
  hydrateProfileCollection,
  updateProfileInCollection,
} from '../src/utils/creatorProfiles.ts';

test('SlidingWindowAiRateLimiter enforces 20/min burst cap, daily soft caps (60/120), accurate retryAfterSec, and prunes stale entries', () => {
  const limiter = new SlidingWindowAiRateLimiter();
  const baseMs = Date.parse('2026-12-23T12:00:00.000Z');

  assert.equal(AI_RATE_LIMIT_BUCKETS.brief_copilot.perMinuteLimit, 20);
  assert.equal(AI_RATE_LIMIT_BUCKETS.brief_copilot.perDayLimit, 120);
  assert.equal(AI_RATE_LIMIT_BUCKETS.preflight_audit.perMinuteLimit, 20);
  assert.equal(AI_RATE_LIMIT_BUCKETS.preflight_audit.perDayLimit, 60);

  // 20 requests inside 1 minute succeed
  for (let i = 0; i < 20; i += 1) {
    const res = limiter.checkAndConsume({
      userId: 'creator-1',
      bucket: 'preflight_audit',
      nowMs: baseMs + i * 1000,
    });
    assert.equal(res.allowed, true, `Request #${i + 1} should be allowed`);
  }

  // 21st request inside the same minute is blocked with accurate retryAfterSec
  const blockedMin = limiter.checkAndConsume({
    userId: 'creator-1',
    bucket: 'preflight_audit',
    nowMs: baseMs + 25_000,
  });
  assert.equal(blockedMin.allowed, false);
  assert.equal(blockedMin.limitScope, 'minute');
  assert.equal(blockedMin.retryAfterSec, 35); // oldest was baseMs, expires at baseMs + 60_000 -> 35s left

  // Another user is completely unaffected
  const otherUser = limiter.checkAndConsume({
    userId: 'creator-2',
    bucket: 'preflight_audit',
    nowMs: baseMs + 25_000,
  });
  assert.equal(otherUser.allowed, true);

  // Daily soft cap: 60 preflight_audit requests spread across 4 minutes (15/min) succeed, 61st blocks on day scope
  const dayLimiter = new SlidingWindowAiRateLimiter();
  for (let batch = 0; batch < 4; batch += 1) {
    for (let j = 0; j < 15; j += 1) {
      const ok = dayLimiter.checkAndConsume({
        userId: 'heavy-user',
        bucket: 'preflight_audit',
        nowMs: baseMs + batch * 120_000 + j * 1000,
      });
      assert.equal(ok.allowed, true);
    }
  }
  const blockedDay = dayLimiter.checkAndConsume({
    userId: 'heavy-user',
    bucket: 'preflight_audit',
    nowMs: baseMs + 10 * 60_000,
  });
  assert.equal(blockedDay.allowed, false);
  assert.equal(blockedDay.limitScope, 'day');
  assert.ok(blockedDay.retryAfterSec > 3600, `Expected >1h day retryAfterSec, got ${blockedDay.retryAfterSec}`);

  // Automatic stale entry pruning after 24h+
  const pruned = dayLimiter.pruneStaleEntries(baseMs + 25 * 60 * 60 * 1000);
  assert.equal(pruned, 1);
  assert.equal(dayLimiter.size(), 0);
});

test('Visual-only Music + SFX Only shot list detection and Pre-Flight verdict never emit false 0-word spoken veto', async () => {
  assert.equal(
    isVisualMontageProject({
      audioStyle: 'music_sfx_only',
      spokenText: '',
      shotCount: 6,
    }),
    true
  );
  assert.equal(
    isVisualMontageProject({
      format: 'cinematic_shot_list',
      productionFormat: 'cinematic_visual',
      spokenText: '',
      shotCount: 5,
    }),
    true
  );
  assert.equal(
    isVisualMontageProject({
      format: 'talking_head',
      spokenText: 'Here is why your opening frame loses half your viewers in two seconds.',
      shotCount: 4,
    }),
    false
  );

  // Even if lintResult had empty spoken text or weird overflow, visual_montage verdict never applies spoken overflow veto
  const emptyLint = lintSpokenScript({ text: '', targetDurationSec: 60 });
  const verdict = computePreFlightVerdict(
    {
      hookScrollStop: 8,
      bridgeHandshake3to7s: 8,
      causalSpineAndPacing: 8,
      psychLeverageAndFunnelFit: 8,
      spokenCraftAndAntiSlop: 8,
      multimodalVisualSynergy: 9,
      payoffLoopAndCta: 8,
    },
    emptyLint,
    undefined,
    { mode: 'visual_montage' }
  );
  assert.equal(verdict.vetoes.length, 0);
  assert.equal(verdict.stance, 'STRONG_AGREE_STOP_EDITING');

  // evaluateScriptPreFlight accepts empty scriptText when mode='visual_montage' + visualNotes present
  let capturedSystemPrompt = '';
  const evalResult = await evaluateScriptPreFlight(
    {
      scriptText: '',
      mode: 'visual_montage',
      shotCount: 5,
      audioStyle: 'music_sfx_only',
      targetDurationSec: 60,
      visualNotes: 'Shot 1 (0:00-0:03): ECU coffee drop in 120fps. Shot 2: whip-pan to window steam.',
    },
    {
      modelCaller: async (_prompt, sys) => {
        capturedSystemPrompt = sys;
        return JSON.stringify({
          axes: {
            hookScrollStop: { rationale: 'Strong macro motion hook.', score: 8 },
            bridgeHandshake3to7s: { rationale: 'Clean whip-pan escalation.', score: 8 },
            causalSpineAndPacing: { rationale: 'Tight rhythmic cuts.', score: 8 },
            psychLeverageAndFunnelFit: { rationale: 'High aesthetic pull.', score: 8 },
            spokenCraftAndAntiSlop: { rationale: 'Minimal tasteful text restraint.', score: 8 },
            multimodalVisualSynergy: { rationale: 'Music drop matches steam cut.', score: 9 },
            payoffLoopAndCta: { rationale: 'Clean loopable ending.', score: 8 },
          },
          failureRiskMap: [],
          viralUpsideDrivers: ['Frame-1 120fps macro hook', 'Tight whip-pan audio sync'],
          minimumViableFix: 'None — shoot as planned.',
        });
      },
    }
  );
  assert.equal(evalResult.mode, 'visual_montage');
  assert.equal(evalResult.shotCount, 5);
  assert.equal(evalResult.stance, 'STRONG_AGREE_STOP_EDITING');
  assert.match(capturedSystemPrompt, /Music \+ SFX Only|NO voiceover required/i);
});

test('Cloud profile serialization round-trip preserves creatorArchetype, dailyTimeWindowMin, weeklyShootStyle, coachingVerbosityOverride, skillMastery, and verifiedAudienceProofs', () => {
  const base = hydrateProfileCollection(null, {
    creatorProfile: {
      niche: 'Short-form Filmmaking',
      instagramHandle: 'revencofilm',
    },
  });
  const activeId = base.activeProfileId;

  const updated = updateProfileInCollection(base, activeId, (rec) => ({
    ...rec,
    personalization: {
      ...rec.personalization,
      aiWorkspace: {
        ...rec.personalization.aiWorkspace,
        creatorArchetype: 'part_time_builder',
        dailyTimeWindowMin: 30,
        weeklyShootStyle: 'daily_sprint',
        coachingVerbosityOverride: 'mastered_shorthand',
        skillMastery: {
          hook_craft: 78,
          bridge_retention: 64,
          causal_storytelling: 71,
          funnel_persuasion: 55,
          spoken_anti_slop: 88,
          workflow_chaining: 69,
        },
        verifiedAudienceProofs: ['42K Reel views on 1-light setup', '18% save rate on LUT breakdown'],
      },
    },
  }));

  // Simulate cloud JSON save -> cross-device hydration
  const wirePayload = JSON.parse(JSON.stringify(updated));
  const hydrated = hydrateProfileCollection(wirePayload);
  const restored = hydrated.profiles.find((p) => p.id === activeId);
  assert.ok(restored, 'Active profile must survive cloud hydration');

  const aiWs = restored.personalization.aiWorkspace;
  assert.equal(aiWs.creatorArchetype, 'part_time_builder');
  assert.equal(aiWs.dailyTimeWindowMin, 30);
  assert.equal(aiWs.weeklyShootStyle, 'daily_sprint');
  assert.equal(aiWs.coachingVerbosityOverride, 'mastered_shorthand');
  assert.deepEqual(aiWs.skillMastery, {
    hook_craft: 78,
    bridge_retention: 64,
    causal_storytelling: 71,
    funnel_persuasion: 55,
    spoken_anti_slop: 88,
    workflow_chaining: 69,
  });
  assert.deepEqual(aiWs.verifiedAudienceProofs, [
    '42K Reel views on 1-light setup',
    '18% save rate on LUT breakdown',
  ]);
});
