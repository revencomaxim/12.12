import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import {
  IMAGE_PRICING_USD,
  MODEL_PRICING_USD_PER_1M,
  SCRAPECREATORS_USD_PER_LIVE_CALL,
  calculateEstimatedUsdCost,
  clearFairUseRateLimitForTests,
  extractGeminiUsage,
  recordGeminiCostInActiveContext,
  recordScrapeCreatorsCallInActiveContext,
  recordZeroCreditTelemetry,
} from './costTelemetry.ts';
import { createCreditMeterMiddleware } from './creditMeterMiddleware.ts';
import { InMemoryCreditStore, resetRefundAbuseGuardForTests } from './creditsService.ts';
import { getBrainMaxToolSteps } from './planCatalog.ts';
import { createAdminBillingTelemetryHandler } from './stripeBillingService.ts';
import { setSupabaseTokenVerifierForTests } from '../src/lib/supabaseAdmin.ts';
import { requireAuth, requireVerifiedUserOrGuest } from '../src/middleware/auth.ts';
import { createReelsFeedRouter } from '../src/routes/reelsFeedRoutes.ts';
import { createVisualStudioRouter } from '../src/routes/visualStudioRoutes.ts';

async function startTestServer(app: express.Express): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        close: () => new Promise((res) => server.close(() => res())),
      });
    });
  });
}

const FREE_JWT = 'hdr.free_user_jwt.sig';
const STARTER_JWT = 'hdr.starter_user_jwt.sig';
const OWNER_JWT = 'hdr.owner_jwt.sig';

function setupMockJwtVerifier() {
  setSupabaseTokenVerifierForTests(async (token) => {
    if (token === FREE_JWT) {
      return {
        uid: 'user_free',
        id: 'user_free',
        email: 'free@youtumax.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    if (token === STARTER_JWT) {
      return {
        uid: 'user_starter',
        id: 'user_starter',
        email: 'starter@youtumax.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    if (token === OWNER_JWT) {
      return {
        uid: 'user_owner',
        id: 'user_owner',
        email: 'owner@youtumax.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    return null;
  });
}

test('costTelemetry computes exact post-Jan-1 2027 USD costs for Hydrogen, 3.8 Flash, 3.1 Flash-Lite, 1K/2K images, ScrapeCreators, and stream chunks', () => {
  assert.deepEqual(MODEL_PRICING_USD_PER_1M['gemini-4-hydrogen'], {
    input: 1.5,
    cachedInput: 0.075,
    output: 7.5,
  });
  assert.deepEqual(MODEL_PRICING_USD_PER_1M['gemini-3.8-flash'], {
    input: 1.5,
    cachedInput: 0.075,
    output: 7.5,
  });
  assert.deepEqual(MODEL_PRICING_USD_PER_1M['gemini-3.1-flash-lite'], {
    input: 0.25,
    cachedInput: 0.025,
    output: 1.5,
  });
  assert.equal(IMAGE_PRICING_USD.standard1k, 0.045);
  assert.equal(IMAGE_PRICING_USD.pro2k, 0.13);
  assert.equal(SCRAPECREATORS_USD_PER_LIVE_CALL, 0.00188);

  // Hydrogen: 1M uncached input ($1.50) + 1M output ($7.50) = $9.00
  assert.equal(
    calculateEstimatedUsdCost({
      modelId: 'gemini-4-hydrogen',
      inputTokens: 1_000_000,
      cachedTokens: 0,
      outputTokens: 1_000_000,
    }),
    9
  );

  // 3.8 Flash with 500k cached out of 1M prompt: 500k * 1.50 + 500k * 0.075 = 0.7875
  assert.equal(
    calculateEstimatedUsdCost({
      modelId: 'gemini-3.8-flash',
      inputTokens: 1_000_000,
      cachedTokens: 500_000,
      outputTokens: 0,
    }),
    0.7875
  );

  // 3.1 Flash-Lite: 1M input ($0.25) + 1M output ($1.50) = $1.75
  assert.equal(
    calculateEstimatedUsdCost({
      modelId: 'gemini-3.1-flash-lite',
      inputTokens: 1_000_000,
      cachedTokens: 0,
      outputTokens: 1_000_000,
    }),
    1.75
  );

  // Unknown Gemini model safely falls back to conservative Hydrogen/Flash rate
  assert.equal(
    calculateEstimatedUsdCost({
      modelId: 'gemini-future-unknown',
      inputTokens: 1_000_000,
      outputTokens: 0,
    }),
    1.5
  );

  // 1K image = $0.045; Pro 2K image = $0.130; 10 live ScrapeCreators calls = $0.0188
  assert.equal(calculateEstimatedUsdCost({ imageCount: 1, imageTier: '1k' }), 0.045);
  assert.equal(calculateEstimatedUsdCost({ imageCount: 1, imageTier: '2k' }), 0.13);
  assert.equal(calculateEstimatedUsdCost({ scrapecreatorsCalls: 10 }), 0.0188);

  // extractGeminiUsage uses final chunk on streams so tokens are never double-counted
  const streamUsage = extractGeminiUsage([
    { usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20, cachedContentTokenCount: 50 } },
    { usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 85, cachedContentTokenCount: 50 } },
  ]);
  assert.deepEqual(streamUsage, {
    inputTokens: 100,
    outputTokens: 85,
    cachedTokens: 50,
  });
  assert.deepEqual(extractGeminiUsage({}), { inputTokens: 0, outputTokens: 0, cachedTokens: 0 });
});

test('Metered routes reject 402 BEFORE invoking AI, attach credit headers + USD telemetry on success, bundle multi-pass scripts into 1 charge, and auto-refund exact buckets on 500', async () => {
  setupMockJwtVerifier();
  const store = new InMemoryCreditStore();
  let aiInvocations = 0;

  // Give starter user 4 monthly + 30 topup = 34 total credits
  await store.applySubscriptionState({
    userId: 'user_starter',
    planTier: 'starter',
    billingInterval: 'monthly',
    subscriptionStatus: 'active',
    monthlyCreditCap: 4,
    resetMonthlyCredits: true,
    nextCreditResetAt: new Date('2027-01-15T00:00:00Z'),
  });

  // Drain free user down to 1 credit (below 5 required for script_generate)
  await store.reserveCredits({
    userId: 'user_free',
    actionKey: 'seed_drain',
    requiredCredits: 29,
  });

  const app = express();
  app.use(express.json());
  app.use('/api', requireVerifiedUserOrGuest);
  app.use('/api', createCreditMeterMiddleware({ store }));

  app.post('/api/scripts/generate', async (_req, res) => {
    aiInvocations += 1;
    // Simulate Stage 1 + Rubric Critic + Revision inside ONE 5-cr atomic reservation
    recordGeminiCostInActiveContext({
      modelId: 'gemini-4-hydrogen',
      usage: { inputTokens: 2000, cachedTokens: 500, outputTokens: 800 },
    });
    recordGeminiCostInActiveContext({
      modelId: 'gemini-3.8-flash',
      usage: { inputTokens: 1000, cachedTokens: 0, outputTokens: 200 },
    });
    return res.json({ ok: true, script: 'Bundled script' });
  });

  app.post('/api/audio/transcribe', async (_req, res) => {
    aiInvocations += 1;
    return res.status(500).json({ error: 'Upstream Gemini 500' });
  });

  const srv = await startTestServer(app);
  try {
    // 1. Free user with 1 credit gets uniform HTTP 402 BEFORE AI executes
    const res402 = await fetch(`${srv.baseUrl}/api/scripts/generate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${FREE_JWT}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ topic: 'Camera setup' }),
    });
    assert.equal(res402.status, 402);
    assert.equal(aiInvocations, 0, 'AI must NEVER be invoked when balance is insufficient');
    const body402 = (await res402.json()) as Record<string, unknown>;
    assert.deepEqual(body402, {
      ok: false,
      code: 'INSUFFICIENT_CREDITS',
      actionKey: 'script_generate',
      requiredCredits: 5,
      remainingCredits: 1,
      planTier: 'free',
      nextResetAt: null,
      params: {
        required: 5,
        remaining: 1,
        actionKey: 'script_generate',
      },
      error: 'Insufficient credits (1 remaining, 5 required). Upgrade or add a credit pack to continue.',
    });

    // 2. Starter user succeeds: drains 4 monthly + 1 topup = 5 cr, sets response headers, persists summed tokens + USD cost
    const res200 = await fetch(`${srv.baseUrl}/api/scripts/generate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${STARTER_JWT}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ topic: 'Creator lighting' }),
    });
    assert.equal(res200.status, 200);
    assert.equal(aiInvocations, 1);
    assert.equal(res200.headers.get('x-credits-deducted'), '5');
    assert.equal(res200.headers.get('x-credits-remaining'), '29');
    assert.equal(res200.headers.get('x-plan-tier'), 'starter');

    // Allow async finish hook to settle ledger
    await new Promise((r) => setTimeout(r, 25));

    const walletAfterGen = await store.getOrCreateWallet({ userId: 'user_starter' });
    assert.equal(walletAfterGen.monthlyCredits, 0);
    assert.equal(walletAfterGen.topupCredits, 29);

    const ledger = await store.listRecentLedgerEvents('user_starter', 5);
    const settled = ledger.find((e) => e.actionKey === 'script_generate');
    assert.ok(settled);
    assert.equal(settled.status, 'settled');
    assert.equal(settled.monthlyDelta, -4);
    assert.equal(settled.topupDelta, -1);
    assert.equal(settled.inputTokens, 3000);
    assert.equal(settled.cachedTokens, 500);
    assert.equal(settled.outputTokens, 1000);
    assert.ok(settled.estimatedUsdCost > 0, 'real estimated_usd_cost must be recorded');

    // 3. Upstream 500 automatically refunds exact bucket deltas & attaches X-Credits-Refunded: true BEFORE flush
    const res500 = await fetch(`${srv.baseUrl}/api/audio/transcribe`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${STARTER_JWT}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ audioBase64: 'abc' }),
    });
    assert.equal(res500.status, 500);
    assert.equal(res500.headers.get('x-credits-remaining'), '29');
    assert.equal(res500.headers.get('x-credits-deducted'), '0');
    assert.equal(res500.headers.get('x-credits-refunded'), 'true');
    const body500 = (await res500.json()) as { refunded?: boolean; refundNotice?: string };
    assert.equal(body500.refunded, true);
    assert.equal(body500.refundNotice, 'No credits were charged.');

    const walletAfterRefund = await store.getOrCreateWallet({ userId: 'user_starter' });
    assert.equal(walletAfterRefund.monthlyCredits, 0);
    assert.equal(walletAfterRefund.topupCredits, 29, '1 credit drained on 500 must be refunded');
    const refundLedger = (await store.listRecentLedgerEvents('user_starter', 5)).find(
      (e) => e.actionKey === 'voice_transcribe'
    );
    assert.ok(refundLedger);
    assert.equal(refundLedger.status, 'refunded');
  } finally {
    setSupabaseTokenVerifierForTests(null);
    await srv.close();
  }
});

test('VideoRadar Free-tier anti-bleed blocks auto-scout & manual pulls (403), cached Reel analysis costs 0 cr while uncached costs 2 cr, and Visual Studio blocks Free 2K (403)', async () => {
  setupMockJwtVerifier();
  const store = new InMemoryCreditStore();

  // Paid starter user with 180 monthly credits
  await store.applySubscriptionState({
    userId: 'user_starter',
    planTier: 'starter',
    billingInterval: 'monthly',
    subscriptionStatus: 'active',
    monthlyCreditCap: 180,
    resetMonthlyCredits: true,
    nextCreditResetAt: new Date('2027-01-15T00:00:00Z'),
  });

  // Drain free user to 0 credits to prove cached Reel analysis STILL works at 0 credits!
  await store.reserveCredits({
    userId: 'user_free',
    actionKey: 'drain_all',
    requiredCredits: 30,
  });

  const capturedAllowLiveScout: boolean[] = [];
  let liveAnalyzeCalls = 0;

  const reelsRouter = createReelsFeedRouter({
    creditStore: store,
    serveVideoRadarV2FeedImpl: async (params) => {
      capturedAllowLiveScout.push(Boolean(params.allowLiveScout));
      if (params.manualTrigger) {
        recordScrapeCreatorsCallInActiveContext(2);
      }
      return {
        reels: [],
        hasMore: false,
        source: 'cache',
        timings: { mode: 'cache_instant', dbMs: 2, scrapeMs: 0, totalMs: 2 },
        composition: { totalReturned: 0, liveFreshCount: 0, dbFallbackCount: 0, creatorMatchCount: 0, openDiscoveryCount: 0, adjacentCraftCount: 0 },
      } as any;
    },
    getCachedReelAiBreakdownImpl: async (shortcode) => {
      if (shortcode === 'CACHED_REEL_1') {
        return {
          cached: true,
          breakdown: { hook: 'Cached hook' } as any,
          reel: { shortcode: 'CACHED_REEL_1' } as any,
        };
      }
      return null;
    },
    analyzeReelWithAiImpl: async (shortcode) => {
      liveAnalyzeCalls += 1;
      recordGeminiCostInActiveContext({
        modelId: 'gemini-4-hydrogen',
        usage: { inputTokens: 1500, cachedTokens: 0, outputTokens: 500 },
      });
      return {
        cached: false,
        breakdown: { hook: 'Fresh analysis' } as any,
        reel: { shortcode } as any,
      };
    },
  });

  const visualRouter = createVisualStudioRouter({
    creditStore: store,
    generateImageImpl: async ({ model }) => ({
      imageDataUrl: 'data:image/png;base64,AAAA',
      modelUsed: model,
    }),
  });

  const app = express();
  app.use(express.json());
  app.use(reelsRouter);
  app.use('/api/visual-studio', visualRouter);

  const srv = await startTestServer(app);
  try {
    // 1. Free user normal VideoRadar read serves warm cache ONLY (allowLiveScout === false, 0 cr)
    const freeFeedRes = await fetch(`${srv.baseUrl}/api/reels/feed`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${FREE_JWT}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'for_you' }),
    });
    assert.equal(freeFeedRes.status, 200);
    assert.equal(freeFeedRes.headers.get('x-credits-deducted'), '0');
    assert.equal(capturedAllowLiveScout[0], false, 'Free tier MUST disable live auto-scouting');

    // 2. Free user manual fresh pull rejected with 403 PLAN_UPGRADE_REQUIRED
    const freeManualRes = await fetch(`${srv.baseUrl}/api/reels/feed`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${FREE_JWT}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'for_you', trigger: 'manual' }),
    });
    assert.equal(freeManualRes.status, 403);
    assert.deepEqual(await freeManualRes.json(), {
      ok: false,
      code: 'PLAN_UPGRADE_REQUIRED',
      feature: 'radar_manual_pull',
      requiredPlan: 'starter',
      message: 'Upgrade to Starter to pull live fresh niche waves.',
      params: {
        requiredPlan: 'Starter',
        feature: 'radar_manual_pull',
      },
      error: 'Upgrade to Starter to pull live fresh niche waves.',
    });

    // 3. Paid Starter user manual fresh pull deducts 3 cr + records ScrapeCreators call telemetry
    const starterManualRes = await fetch(`${srv.baseUrl}/api/reels/feed`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${STARTER_JWT}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'for_you', trigger: 'manual' }),
    });
    assert.equal(starterManualRes.status, 200);
    assert.equal(starterManualRes.headers.get('x-credits-deducted'), '3');
    assert.equal(starterManualRes.headers.get('x-plan-tier'), 'starter');
    assert.equal(capturedAllowLiveScout[1], true);

    // 4. Cached Reel deep analysis returns 0 cr (even when free user has 0 credits!)
    const cachedAnalyzeRes = await fetch(`${srv.baseUrl}/api/reels/CACHED_REEL_1/analyze`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${FREE_JWT}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(cachedAnalyzeRes.status, 200);
    assert.equal(cachedAnalyzeRes.headers.get('x-credits-deducted'), '0');
    assert.equal(liveAnalyzeCalls, 0);

    // 5. Uncached Reel deep analysis deducts 2 cr for paid user
    const freshAnalyzeRes = await fetch(`${srv.baseUrl}/api/reels/UNCACHED_REEL_2/analyze`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${STARTER_JWT}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(freshAnalyzeRes.status, 200);
    assert.equal(freshAnalyzeRes.headers.get('x-credits-deducted'), '2');
    assert.equal(liveAnalyzeCalls, 1);

    // 6. Free user requesting Pro 2K image returns 403 PLAN_UPGRADE_REQUIRED
    const free2kRes = await fetch(`${srv.baseUrl}/api/visual-studio/generate-image`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${FREE_JWT}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'Cinematic thumbnail', resolution: '2K', model: 'gemini-3-pro-image' }),
    });
    assert.equal(free2kRes.status, 403);
    assert.deepEqual(await free2kRes.json(), {
      code: 'PLAN_UPGRADE_REQUIRED',
      feature: 'visual_image_2k',
      requiredPlan: 'starter',
      message: 'Pro 2K image generation requires a paid plan.',
    });

    // 7. Paid Starter user requesting Pro 2K image deducts 15 cr and records $0.130 image cost
    const starter2kRes = await fetch(`${srv.baseUrl}/api/visual-studio/generate-image`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${STARTER_JWT}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'Cinematic thumbnail', resolution: '2K' }),
    });
    assert.equal(starter2kRes.status, 200);
    assert.equal(starter2kRes.headers.get('x-credits-deducted'), '15');

    const starterLedger = await store.listRecentLedgerEvents('user_starter', 10);
    const img2kRow = starterLedger.find((r) => r.actionKey === 'visual_image_2k');
    assert.ok(img2kRow);
    assert.equal(img2kRow.status, 'settled');
    assert.equal(img2kRow.estimatedUsdCost, 0.13);

    // 8. Brain V2 tier step caps match specification exactly
    assert.equal(getBrainMaxToolSteps('free'), 1);
    assert.equal(getBrainMaxToolSteps('starter'), 4);
    assert.equal(getBrainMaxToolSteps('pro'), 6);
    assert.equal(getBrainMaxToolSteps('studio'), 8);
  } finally {
    setSupabaseTokenVerifierForTests(null);
    await srv.close();
  }
});

test('Zero-credit fair-use rate limit enforces 20/hr for Free tier and GET /api/admin/billing-telemetry gates 403 for non-owners while reporting live MRR & margin for owner', async () => {
  setupMockJwtVerifier();
  clearFairUseRateLimitForTests();
  const store = new InMemoryCreditStore();
  const env: Record<string, string | undefined> = {
    OWNER_UNLIMITED_EMAILS: 'owner@youtumax.com',
    USD_TO_EUR_RATE: '0.9369',
  };

  // Seed wallets: 1 active starter monthly (€19), 1 active Creator Pro yearly (€32/mo), 1 free user
  await store.applySubscriptionState({
    userId: 'user_starter',
    planTier: 'starter',
    billingInterval: 'monthly',
    subscriptionStatus: 'active',
    monthlyCreditCap: 50,
    resetMonthlyCredits: true,
  });
  await store.applySubscriptionState({
    userId: 'user_pro_yearly',
    planTier: 'pro',
    billingInterval: 'yearly',
    subscriptionStatus: 'active',
    monthlyCreditCap: 180,
    resetMonthlyCredits: true,
  });
  await store.getOrCreateWallet({ userId: 'user_free' });

  // Seed settled metered spend + zero-credit telemetry spend
  const res = await store.reserveCredits({
    userId: 'user_pro_yearly',
    actionKey: 'script_generate',
    requiredCredits: 5,
  });
  await store.settleCredits({
    ledgerId: res.ledgerId,
    telemetry: {
      modelId: 'gemini-4-hydrogen',
      inputTokens: 100_000,
      outputTokens: 20_000,
      cachedTokens: 0,
      estimatedUsdCost: 0.3,
    },
  });
  recordZeroCreditTelemetry(
    {
      userId: 'user_free',
      actionKey: 'ux_brief_sparks',
      modelId: 'gemini-3.1-flash-lite',
      inputTokens: 50_000,
      outputTokens: 10_000,
      estimatedUsdCost: 0.0275,
      store,
    },
    () => store
  );
  await new Promise((r) => setTimeout(r, 15));

  const app = express();
  app.use(express.json());
  app.get(
    '/api/admin/billing-telemetry',
    requireAuth,
    createAdminBillingTelemetryHandler({ store, env })
  );
  app.use('/api', requireVerifiedUserOrGuest);
  app.use('/api', createCreditMeterMiddleware({ store }));
  app.post('/api/scripts/brief-sparks', (_req, resRoute) => resRoute.json({ ok: true }));

  const srv = await startTestServer(app);
  try {
    // 1. Fair-use rate limit: Free user allowed 20/hr, 21st returns 429
    for (let i = 0; i < 20; i++) {
      const okRes = await fetch(`${srv.baseUrl}/api/scripts/brief-sparks`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${FREE_JWT}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(okRes.status, 200);
      assert.equal(okRes.headers.get('x-credits-deducted'), '0');
    }
    const res429 = await fetch(`${srv.baseUrl}/api/scripts/brief-sparks`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${FREE_JWT}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(res429.status, 429);

    // 2. Regular authenticated user receives 403 on /api/admin/billing-telemetry
    const nonOwnerRes = await fetch(`${srv.baseUrl}/api/admin/billing-telemetry?days=30`, {
      headers: { Authorization: `Bearer ${STARTER_JWT}` },
    });
    assert.equal(nonOwnerRes.status, 403);

    // 3. Owner receives exact MRR, API cost, Stripe fees, margin %, spendByAction, spendByModel, topCostUsers
    const ownerRes = await fetch(`${srv.baseUrl}/api/admin/billing-telemetry?days=30`, {
      headers: { Authorization: `Bearer ${OWNER_JWT}` },
    });
    assert.equal(ownerRes.status, 200);
    const report = (await ownerRes.json()) as {
      periodDays: number;
      activeSubscriptions: Record<string, number>;
      estimatedActiveMrrEur: number;
      totalEstimatedApiCostUsd: number;
      totalEstimatedApiCostEur: number;
      estimatedStripeFeesEur: number;
      liveGrossMarginPct: number;
      spendByAction: Array<{ actionKey: string; estimatedUsdCost: number; creditsBurned: number }>;
      spendByModel: Array<{ modelId: string; estimatedUsdCost: number }>;
      topCostUsers: Array<{ userId: string; estimatedUsdCost: number }>;
    };

    assert.equal(report.periodDays, 30);
    assert.equal(report.activeSubscriptions.starterMonthly, 1);
    assert.equal(report.activeSubscriptions.proYearly, 1);
    // €19 + €32 = €51
    assert.equal(report.estimatedActiveMrrEur, 51);
    // $0.30 + $0.0275 = $0.3275
    assert.equal(report.totalEstimatedApiCostUsd, 0.3275);
    assert.equal(report.totalEstimatedApiCostEur, Number((0.3275 * 0.9369).toFixed(4)));
    assert.ok(report.estimatedStripeFeesEur > 0);
    assert.ok(report.liveGrossMarginPct > 90 && report.liveGrossMarginPct < 100);
    assert.equal(report.spendByAction[0].actionKey, 'script_generate');
    assert.equal(report.spendByAction[0].creditsBurned, 5);
    assert.equal(report.spendByModel[0].modelId, 'gemini-4-hydrogen');
    assert.equal(report.topCostUsers[0].userId, 'user_pro_yearly');
  } finally {
    setSupabaseTokenVerifierForTests(null);
    clearFairUseRateLimitForTests();
    await srv.close();
  }
});

test('Credit middleware strips partial generated content on refunded 502, preserves USD telemetry, and trips 429 circuit breaker on 5th failure in 15m', async () => {
  resetRefundAbuseGuardForTests();
  setupMockJwtVerifier();
  const store = new InMemoryCreditStore();
  let handlerCalls = 0;

  const app = express();
  app.use(express.json());
  app.use('/api', requireVerifiedUserOrGuest);
  app.use('/api', createCreditMeterMiddleware({ store }));

  app.post('/api/scripts/generate-concepts-from-brief', async (_req, res) => {
    handlerCalls += 1;
    recordGeminiCostInActiveContext({
      modelId: 'gemini-4-hydrogen',
      usage: { inputTokens: 4000, cachedTokens: 0, outputTokens: 1200 },
    });
    return res.status(502).json({
      ok: false,
      error: 'Could not generate 3 distinct script ideas from this brief.',
      concepts: [{ title: 'Partial Leaked Concept That Must Be Stripped' }],
    });
  });

  const srv = await startTestServer(app);
  try {
    const validBriefBody = JSON.stringify({
      profileId: 'default',
      mode: 'from_scratch',
      answers: { subject: 'How I color grade Sony FX3 footage in 5 minutes' },
    });

    // Cheap 400 validation BEFORE reserving credits or hitting handler
    const badRes = await fetch(`${srv.baseUrl}/api/scripts/generate-concepts-from-brief`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${FREE_JWT}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ profileId: 'default', mode: 'from_scratch', answers: {} }),
    });
    assert.equal(badRes.status, 400);
    assert.equal(handlerCalls, 0);

    // 4 failed attempts refund to 30 cr, strip partial concepts, and log USD spend
    for (let i = 0; i < 4; i += 1) {
      const failRes = await fetch(`${srv.baseUrl}/api/scripts/generate-concepts-from-brief`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${FREE_JWT}`, 'Content-Type': 'application/json' },
        body: validBriefBody,
      });
      assert.equal(failRes.status, 502);
      assert.equal(failRes.headers.get('x-credits-remaining'), '30');
      assert.equal(failRes.headers.get('x-credits-deducted'), '0');
      assert.equal(failRes.headers.get('x-credits-refunded'), 'true');
      const failJson = (await failRes.json()) as Record<string, unknown>;
      assert.equal(failJson.refunded, true);
      assert.equal(failJson.refundNotice, 'No credits were charged.');
      assert.equal(failJson.concepts, undefined, 'Zero-Data-on-Refund must strip generated concepts');
    }

    assert.equal(handlerCalls, 4);
    const walletAfter4 = await store.getOrCreateWallet({ userId: 'user_free' });
    assert.equal(walletAfter4.topupCredits, 30);

    const ledgerRows = await store.listRecentLedgerEvents('user_free', 5);
    assert.equal(ledgerRows[0].status, 'refunded');
    assert.ok(ledgerRows[0].estimatedUsdCost > 0);

    // 5th attempt within 15m fails FAST with HTTP 429 BEFORE invoking route handler
    const blockedRes = await fetch(`${srv.baseUrl}/api/scripts/generate-concepts-from-brief`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${FREE_JWT}`, 'Content-Type': 'application/json' },
      body: validBriefBody,
    });
    assert.equal(blockedRes.status, 429);
    assert.equal(handlerCalls, 4, 'Circuit breaker must stop 5th attempt before handler runs');
    const blockedJson = (await blockedRes.json()) as { code: string; retryAfterSec: number };
    assert.equal(blockedJson.code, 'TOO_MANY_FAILED_ATTEMPTS');
    assert.ok(blockedJson.retryAfterSec > 0);
  } finally {
    resetRefundAbuseGuardForTests();
    setSupabaseTokenVerifierForTests(null);
    await srv.close();
  }
});
