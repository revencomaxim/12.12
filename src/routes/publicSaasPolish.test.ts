import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import {
  ONBOARDING_QUICK_START_PRESETS,
  buildQuickStartDnaPayload,
  findOnboardingQuickStartPreset,
} from '../utils/onboardingQuickStartPresets.ts';
import {
  computeWorkspaceUsageSnapshot,
} from '../utils/workspaceUsageMeter.ts';
import {
  buildVoiceDnaTakeawaySummary,
  createPerformanceCheckinRouter,
  normalizeCheckinOutcome,
} from './performanceCheckinRoutes.ts';
import {
  createSystemDiagnosticsRouter,
  getWorkspaceUsagePolicyForActor,
} from './systemDiagnosticsRoutes.ts';
import type { AuthRequest } from '../middleware/auth.ts';

async function withServer(
  router: express.Router,
  run: (baseUrl: string) => Promise<void>
): Promise<void> {
  const app = express();
  app.use(express.json());
  app.use(router);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('onboardingQuickStartPresets provides 8 universal niches with zero filmmaker bleed into non-film niches', () => {
  assert.equal(ONBOARDING_QUICK_START_PRESETS.length, 8);
  const nonFilmPresets = ONBOARDING_QUICK_START_PRESETS.filter((p) => p.id !== 'filmmaking');
  assert.equal(nonFilmPresets.length, 7);

  for (const preset of nonFilmPresets) {
    const payload = buildQuickStartDnaPayload(preset, 'English');
    const combined = JSON.stringify(payload).toLowerCase();
    assert.ok(!combined.includes('sony fx3'), `${preset.id} leaked Sony FX3`);
    assert.ok(!combined.includes('lut pack'), `${preset.id} leaked LUT pack`);
    assert.ok(!combined.includes('war room'), `${preset.id} leaked War Room`);
    assert.ok(payload.primaryNiche.length > 0, `${preset.id} must supply primaryNiche`);
    assert.ok(payload.secondaryNiches.length >= 1, `${preset.id} must supply secondaryNiches`);
    assert.equal(payload.gearFormat, '');
    assert.equal(payload.contentOutputLanguage, 'English');
  }

  const fitness = findOnboardingQuickStartPreset('fitness');
  assert.ok(fitness);
  assert.equal(fitness.label, 'Fitness & Nutrition');
});

test('computeWorkspaceUsageSnapshot computes honest Guest vs Free limits and near-limit thresholds', () => {
  const guestMinutes = computeWorkspaceUsageSnapshot({
    isGuest: true,
    aiRunsToday: 2,
    scriptsCount: 1,
    guestRemainingMs: 28 * 60 * 1000,
  });
  assert.ok(guestMinutes.upgradeSubtext.includes('~28m'));

  const guest = computeWorkspaceUsageSnapshot({
    isGuest: true,
    aiRunsToday: 12,
    scriptsCount: 4,
    guestRemainingMs: 11 * 60 * 60 * 1000,
  });
  assert.equal(guest.tier, 'guest');
  assert.equal(guest.shouldPromptAccountUpgrade, true);
  assert.ok(guest.upgradeSubtext.includes('~11h'));
  const aiMetric = guest.metrics.find((m) => m.id === 'ai_runs');
  assert.ok(aiMetric);
  assert.equal(aiMetric.limit, 15);
  assert.equal(aiMetric.percent, 80);
  assert.equal(aiMetric.nearLimit, true);

  const free = computeWorkspaceUsageSnapshot({
    isGuest: false,
    aiRunsToday: 10,
    scriptsCount: 15,
  });
  assert.equal(free.tier, 'free');
  assert.equal(free.shouldPromptAccountUpgrade, false);
  const freeAi = free.metrics.find((m) => m.id === 'ai_runs');
  assert.ok(freeAi);
  assert.equal(freeAi.limit, 100);
  assert.equal(freeAi.nearLimit, false);
});

test('performanceCheckinRoutes normalizes outcomes and builds deterministic Voice DNA takeaways', () => {
  assert.equal(normalizeCheckinOutcome('BANGER'), 'banger');
  assert.equal(normalizeCheckinOutcome('solid'), 'solid');
  assert.equal(normalizeCheckinOutcome('flop'), 'flop');
  assert.equal(normalizeCheckinOutcome('invalid'), null);

  const takeaway = buildVoiceDnaTakeawaySummary({
    outcome: 'banger',
    lesson: 'Open with the contrarian result in second 1',
    learnedRules: [],
  });
  assert.ok(takeaway.includes('Open with the contrarian result in second 1'));
});

test('POST /api/scripts/performance-checkin validates inputs and distills Voice DNA rules', async () => {
  let capturedUserId = '';
  let capturedOutcome = '';

  const router = createPerformanceCheckinRouter({
    authMiddleware: async (req, _res, next) => {
      const authReq = req as AuthRequest;
      authReq.verifiedActor = {
        kind: 'supabase',
        id: 'user-test-123',
        uid: 'user-test-123',
        email: 'creator@example.com',
        isAdmin: false,
      };
      authReq.user = {
        id: 'user-test-123',
        uid: 'user-test-123',
        email: 'creator@example.com',
        email_verified: true,
        is_anonymous: false,
      };
      next();
    },
    nowIso: () => '2026-12-18T12:00:00.000Z',
    distillRulesImpl: async (input) => {
      capturedUserId = String(input.userId || '');
      capturedOutcome = String(input.outcome || '');
      return {
        ok: true,
        learnedRules: [
          {
            kind: 'winning_pattern',
            factKey: 'hook_visual_payoff',
            ruleText: 'Hooks with a 2-second visual payoff outperform talking-head intros by 2.4x.',
            evidenceSummary: '48.5k views on 3 Squat Fixes',
            confidence: 0.9,
            tags: ['hook', 'visual-payoff'],
          },
        ],
      };
    },
  });

  await withServer(router, async (baseUrl) => {
    const badRes = await fetch(`${baseUrl}/api/scripts/performance-checkin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scriptId: 's-1', outcome: 'unknown' }),
    });
    assert.equal(badRes.status, 400);

    const okRes = await fetch(`${baseUrl}/api/scripts/performance-checkin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scriptId: 's-1',
        title: '3 Squat Fixes',
        hookText: 'Stop dropping your chest on rep one.',
        outcome: 'banger',
        views: 48500,
        followersGained: 320,
        lesson: 'Side-angle demo in second 1 doubled retention',
      }),
    });
    assert.equal(okRes.status, 200);
    const data = (await okRes.json()) as {
      ok: boolean;
      trainedBrain: boolean;
      voiceDnaTakeaway: string;
      performanceLog: { outcome: string; views?: number; loggedAt: string };
    };
    assert.equal(data.ok, true);
    assert.equal(data.trainedBrain, true);
    assert.equal(capturedUserId, 'user-test-123');
    assert.equal(capturedOutcome, 'banger');
    assert.equal(data.performanceLog.outcome, 'banger');
    assert.equal(data.performanceLog.views, 48500);
    assert.ok(data.voiceDnaTakeaway.includes('2-second visual payoff'));
  });
});

test('systemDiagnosticsRoutes serves /api/health and actor-scoped /api/workspace/usage-summary', async () => {
  const guestPolicy = getWorkspaceUsagePolicyForActor(true);
  const freePolicy = getWorkspaceUsagePolicyForActor(false);
  assert.equal(guestPolicy.tier, 'guest');
  assert.equal(freePolicy.tier, 'free');
  assert.ok(freePolicy.dailyAiRunsLimit > guestPolicy.dailyAiRunsLimit);

  const router = createSystemDiagnosticsRouter({
    ensureScrapeCreatorsPoolSynced: () => undefined,
    getActiveGeminiKeyPoolSize: () => 2,
    inspectAiProviderReadiness: () => ({
      aiStudio: { ready: false },
      vertexAi: { ready: true },
    }),
    getActiveServerAiProvider: () => 'vertex',
    getScrapeCreatorsPoolSummary: () => ({ totalKeys: 1 }),
    primaryModel: 'gemini-3.8-flash',
    tier1HeavyModel: 'gemini-4-hydrogen',
    tier2CreativeModel: 'gemini-3.8-flash',
    tier3UtilityModel: 'gemini-3.8-flash',
    authMiddleware: async (req, _res, next) => {
      const authReq = req as AuthRequest;
      authReq.verifiedActor = { kind: 'guest', id: 'guest-abc', isAdmin: false };
      next();
    },
  });

  await withServer(router, async (baseUrl) => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as { ok: boolean; model: string; vertexConfigured: boolean };
    assert.equal(health.ok, true);
    assert.equal(health.model, 'gemini-3.8-flash');
    assert.equal(health.vertexConfigured, true);

    const usageRes = await fetch(`${baseUrl}/api/workspace/usage-summary`);
    assert.equal(usageRes.status, 200);
    const usage = (await usageRes.json()) as {
      ok: boolean;
      actorKind: string;
      policy: { tier: string; dailyAiRunsLimit: number };
    };
    assert.equal(usage.ok, true);
    assert.equal(usage.actorKind, 'guest');
    assert.equal(usage.policy.tier, 'guest');
    assert.equal(usage.policy.dailyAiRunsLimit, 15);
  });
});
