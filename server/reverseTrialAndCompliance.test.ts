import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import {
  detectInAppBrowser,
  getInAppBrowserAttributionValue,
} from '../src/utils/inAppBrowser.ts';
import {
  REVERSE_TRIAL_DURATION_MS,
  resolveEffectivePlanEntitlement,
} from './planCatalog.ts';
import { InMemoryCreditStore, getUserWallet } from './creditsService.ts';
import { createReelsFeedRouter } from '../src/routes/reelsFeedRoutes.ts';
import {
  createLegalWithdrawalRouter,
  resetWithdrawalRateLimiterForTests,
} from './legalWithdrawalRoute.ts';
import {
  clearSupabaseTokenCacheForTests,
  setSupabaseTokenVerifierForTests,
} from '../src/lib/supabaseAdmin.ts';

async function startTestServer(app: express.Express): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  const server = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function makeMockReel(index: number) {
  return {
    id: `reel_${index}`,
    shortcode: `SC${String(index).padStart(4, '0')}`,
    creatorHandle: `creator_${index}`,
    creatorName: `Creator ${index}`,
    caption: `Viral hook example #${index}`,
    views: 120_000 + index * 10_000,
    likes: 8_500,
    comments: 210,
    shares: 450,
    durationSec: 28,
    outlierScore: 6.4,
    postedAt: '2026-12-10T12:00:00.000Z',
    primaryCluster: 'storytelling',
    nicheClusters: ['storytelling'],
  };
}

test('detectInAppBrowser identifies Instagram, Facebook, and TikTok WebViews and returns false for native Safari/Chrome', () => {
  const igUa =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21E219 Instagram 324.0.0.29.99 (iPhone15,3; iOS 17_4)';
  const fbUa =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 [FBAN/FBIOS;FBAV/450.0.0.40.109]';
  const ttUa =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 BytedanceWebview/d8a21c6 TikTok';
  const safariUa =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
  const chromeUa =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

  assert.deepEqual(detectInAppBrowser(igUa), { isInApp: true, appName: 'Instagram' });
  assert.deepEqual(detectInAppBrowser(fbUa), { isInApp: true, appName: 'Facebook' });
  assert.deepEqual(detectInAppBrowser(ttUa), { isInApp: true, appName: 'TikTok' });
  assert.deepEqual(detectInAppBrowser(safariUa), { isInApp: false, appName: null });
  assert.deepEqual(detectInAppBrowser(chromeUa), { isInApp: false, appName: null });

  assert.equal(getInAppBrowserAttributionValue(igUa), 'instagram');
  assert.equal(getInAppBrowserAttributionValue(fbUa), 'facebook');
  assert.equal(getInAppBrowserAttributionValue(ttUa), 'tiktok');
  assert.equal(getInAppBrowserAttributionValue(safariUa), 'false');
  assert.equal(getInAppBrowserAttributionValue(chromeUa), 'false');
});

test('resolveEffectivePlanEntitlement grants 7-day Creator Pro reverse trial for Day-1 free accounts, auto-downgrades on Day 8, blocks repeat trial for canceled customers, and preserves paid/owner tiers', () => {
  const createdMs = Date.parse('2026-12-01T12:00:00.000Z');
  const createdIso = new Date(createdMs).toISOString();

  // Day 1 (1 hour after signup) -> Pro reverse trial, 7 days remaining
  const day1 = resolveEffectivePlanEntitlement({
    storedPlanTier: 'free',
    subscriptionStatus: 'none',
    stripeCustomerId: null,
    accountCreatedAt: createdIso,
    isOwner: false,
    now: createdMs + 60 * 60 * 1000,
  });
  assert.equal(day1.effectivePlanTier, 'pro');
  assert.equal(day1.isReverseTrial, true);
  assert.equal(day1.trialDaysRemaining, 7);
  assert.equal(day1.trialEndsAt, new Date(createdMs + REVERSE_TRIAL_DURATION_MS).toISOString());

  // Day 6.5 -> still Pro reverse trial, 1 day remaining
  const day65 = resolveEffectivePlanEntitlement({
    storedPlanTier: 'free',
    subscriptionStatus: 'none',
    stripeCustomerId: null,
    accountCreatedAt: createdIso,
    isOwner: false,
    now: createdMs + REVERSE_TRIAL_DURATION_MS - 12 * 60 * 60 * 1000,
  });
  assert.equal(day65.effectivePlanTier, 'pro');
  assert.equal(day65.isReverseTrial, true);
  assert.equal(day65.trialDaysRemaining, 1);

  // Day 8 (created_at + 7d + 1s) -> auto-downgrade to Free
  const day8 = resolveEffectivePlanEntitlement({
    storedPlanTier: 'free',
    subscriptionStatus: 'none',
    stripeCustomerId: null,
    accountCreatedAt: createdIso,
    isOwner: false,
    now: createdMs + REVERSE_TRIAL_DURATION_MS + 1000,
  });
  assert.equal(day8.effectivePlanTier, 'free');
  assert.equal(day8.isReverseTrial, false);
  assert.equal(day8.trialEndsAt, null);
  assert.equal(day8.trialDaysRemaining, 0);

  // Canceled former subscriber (stripeCustomerId present) NEVER gets a repeat trial even on Day 2
  const canceledFormerPaid = resolveEffectivePlanEntitlement({
    storedPlanTier: 'free',
    subscriptionStatus: 'canceled',
    stripeCustomerId: 'cus_former_paid_123',
    accountCreatedAt: createdIso,
    isOwner: false,
    now: createdMs + 24 * 60 * 60 * 1000,
  });
  assert.equal(canceledFormerPaid.effectivePlanTier, 'free');
  assert.equal(canceledFormerPaid.isReverseTrial, false);

  // Active paid Starter stays Starter (not inflated to Pro)
  const activeStarter = resolveEffectivePlanEntitlement({
    storedPlanTier: 'starter',
    subscriptionStatus: 'active',
    stripeCustomerId: 'cus_starter_123',
    accountCreatedAt: createdIso,
    isOwner: false,
    now: createdMs + 2 * 24 * 60 * 60 * 1000,
  });
  assert.equal(activeStarter.effectivePlanTier, 'starter');
  assert.equal(activeStarter.isReverseTrial, false);

  // Owner always gets Studio
  const owner = resolveEffectivePlanEntitlement({
    storedPlanTier: 'free',
    subscriptionStatus: 'none',
    stripeCustomerId: null,
    accountCreatedAt: createdIso,
    isOwner: true,
    now: createdMs + 90 * 24 * 60 * 60 * 1000,
  });
  assert.equal(owner.effectivePlanTier, 'studio');
  assert.equal(owner.isReverseTrial, false);
});

test('VideoRadar allows active Day-1 Reverse Trial user (within 30 starter credits) and automatically enforces Sprint VR-Gate 403 PLAN_UPGRADE_REQUIRED on Day 8', async () => {
  const createdMs = Date.parse('2026-12-01T12:00:00.000Z');
  let mockNowMs = createdMs + 2 * 60 * 60 * 1000; // Day 1

  setSupabaseTokenVerifierForTests(async (token) => {
    if (token === 'jwt.reverse.trial') {
      return {
        uid: 'user_reverse_trial_1',
        id: 'user_reverse_trial_1',
        email: 'trial-creator@youtumax.com',
        email_verified: true,
        created_at: new Date(createdMs).toISOString(),
        is_anonymous: false,
      };
    }
    return null;
  });

  const store = new InMemoryCreditStore();

  // Confirm zero extra credit minting: Day-1 reverse trial still starts strictly with 30 starter credits
  const day1Wallet = await getUserWallet({
    userId: 'user_reverse_trial_1',
    email: 'trial-creator@youtumax.com',
    accountCreatedAt: new Date(createdMs).toISOString(),
    now: new Date(mockNowMs),
    store,
  });
  assert.equal(day1Wallet.planTier, 'free');
  assert.equal(day1Wallet.effectivePlanTier, 'pro');
  assert.equal(day1Wallet.isReverseTrial, true);
  assert.equal(day1Wallet.totalCredits, 30);
  assert.equal(day1Wallet.monthlyCredits, 0);
  assert.equal(day1Wallet.topupCredits, 30);
  assert.equal(day1Wallet.brainMaxToolSteps, 6);

  const router = createReelsFeedRouter({
    creditStore: store,
    now: () => new Date(mockNowMs),
    serveVideoRadarV2FeedImpl: async (params) => {
      const twenty = Array.from({ length: 20 }, (_, i) => makeMockReel(i + 1));
      const count = params.starterBatchCap
        ? Math.min(params.starterBatchCap, twenty.length)
        : Math.min(params.batchSize ?? 12, twenty.length);
      return {
        reels: twenty.slice(0, count) as any,
        total: params.starterBatchCap ? count : twenty.length,
        hasMore: !params.starterBatchCap,
        ...(params.starterBatchCap
          ? { starterBatchCap: params.starterBatchCap, liveScoutLocked: true }
          : {}),
        scoutingInProgress: false,
        nextPage: params.starterBatchCap ? 1 : (params.page ?? 1) + 1,
        unseenRemaining: params.starterBatchCap ? 0 : 8,
        feedTierBreakdown: { tier1Unseen: count, tier2Adjacent: 0, tier3Recycled: 0 },
        coldStartSeeding: false,
        keysExhausted: false,
        rateLimited: false,
        plan: {
          dnaSignature: 'sig',
          primaryNiche: 'Storytelling',
          nicheClusters: ['storytelling'],
          adjacentClusters: [],
          targetLanguage: 'English',
        },
        taste: {
          active: false,
          signalCount: 0,
          positiveSignalCount: 0,
          memoryEnabled: true,
          tunedEnabled: true,
          tunedMode: 'broad_100',
          personaTarget: 'any',
          personaMatchedCount: 0,
          tasteGuidedCount: 0,
          explorationCount: count,
          topFormats: [],
          topAngles: [],
          topClusters: [],
        },
        likedVideoIds: [],
        timings: {
          dbMs: 4,
          rankMs: 2,
          coldScoutMs: 0,
          totalMs: 6,
          cacheMs: 4,
          searchMs: 0,
          filterMs: 2,
          enrichMs: 0,
          scrapeMs: 0,
          classifyMs: 0,
          mode: 'cache_instant',
          wavesRun: 0,
          parallelCalls: 0,
        },
        composition: {
          topFormats: [],
          topAngles: [],
          topClusters: [],
          medianOutlierScore: 6.4,
        },
      } as any;
    },
  });

  const app = express();
  app.use(express.json());
  app.use(router);
  const srv = await startTestServer(app);

  try {
    // Day 1: POST /api/reels/load-more succeeds (200) under active Creator Pro reverse trial
    const day1Res = await fetch(`${srv.baseUrl}/api/reels/load-more`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer jwt.reverse.trial',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ page: 2, limit: 12 }),
    });
    assert.equal(day1Res.status, 200, 'Day-1 reverse trial user should be allowed to call /load-more');

    // Advance clock to Day 8 (created_at + 7d + 1s)
    mockNowMs = createdMs + REVERSE_TRIAL_DURATION_MS + 1000;

    // Day 8: POST /api/reels/load-more is automatically blocked with 403 PLAN_UPGRADE_REQUIRED
    const day8LoadMoreRes = await fetch(`${srv.baseUrl}/api/reels/load-more`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer jwt.reverse.trial',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ page: 2, limit: 12 }),
    });
    assert.equal(day8LoadMoreRes.status, 403);
    const day8Err = (await day8LoadMoreRes.json()) as { code?: string; requiredPlan?: string };
    assert.equal(day8Err.code, 'PLAN_UPGRADE_REQUIRED');
    assert.equal(day8Err.requiredPlan, 'starter');

    // Day 8: POST /api/reels/feed returns <= 12 cached reels with starterBatchLocked: true
    const day8FeedRes = await fetch(`${srv.baseUrl}/api/reels/feed`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer jwt.reverse.trial',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ page: 1, limit: 24 }),
    });
    assert.equal(day8FeedRes.status, 200);
    const day8Feed = (await day8FeedRes.json()) as {
      reels?: unknown[];
      starterBatchLocked?: boolean;
      planTier?: string;
    };
    assert.ok((day8Feed.reels?.length ?? 0) <= 12);
    assert.equal(day8Feed.starterBatchLocked, true);
    assert.equal(day8Feed.planTier, 'free');
  } finally {
    await srv.close();
    setSupabaseTokenVerifierForTests(null);
    clearSupabaseTokenCacheForTests();
  }
});

test('POST /api/legal/withdrawal validates fields, generates timestamped Reference ID receipt, sends optional Resend email, and enforces per-IP 429 rate limit', async () => {
  resetWithdrawalRateLimiterForTests();
  const fixedNow = new Date('2026-12-22T15:30:00.000Z');
  const resendCalls: Array<{ url: string; body: string }> = [];

  const app = express();
  app.use(express.json());
  app.use(
    '/api/legal',
    createLegalWithdrawalRouter({
      now: () => fixedNow,
      env: {}, // no RESEND_API_KEY -> fails open cleanly with emailReceiptSent: false
    })
  );
  app.use(
    '/api/legal-mail',
    createLegalWithdrawalRouter({
      now: () => fixedNow,
      env: { RESEND_API_KEY: 're_test_mock_key' },
      fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
        resendCalls.push({ url: String(url), body: String(init?.body || '') });
        return new Response(JSON.stringify({ id: 'email_123' }), { status: 200 });
      }) as typeof fetch,
    })
  );

  const srv = await startTestServer(app);
  try {
    // 1. Validation failures return 400
    const badRes = await fetch(`${srv.baseUrl}/api/legal/withdrawal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fullName: 'A', email: 'not-an-email', contractReference: '' }),
    });
    assert.equal(badRes.status, 400);
    const badJson = (await badRes.json()) as { ok?: boolean; code?: string };
    assert.equal(badJson.ok, false);
    assert.equal(badJson.code, 'INVALID_WITHDRAWAL_REQUEST');

    // 2. Valid request without Resend configured -> 200 with Reference ID, UTC timestamp, emailReceiptSent: false
    const okRes = await fetch(`${srv.baseUrl}/api/legal/withdrawal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Elena Fischer',
        email: 'elena@example.de',
        contractReference: 'sub_123456789',
        note: 'Purchased yesterday',
      }),
    });
    assert.equal(okRes.status, 200);
    const okJson = (await okRes.json()) as {
      ok?: boolean;
      referenceId?: string;
      submittedAtUtc?: string;
      emailReceiptSent?: boolean;
      fullName?: string;
      email?: string;
    };
    assert.equal(okJson.ok, true);
    assert.match(okJson.referenceId || '', /^WD-20261222-[A-F0-9]{6}$/);
    assert.equal(okJson.submittedAtUtc, '2026-12-22T15:30:00.000Z');
    assert.equal(okJson.emailReceiptSent, false);
    assert.equal(okJson.fullName, 'Elena Fischer');
    assert.equal(okJson.email, 'elena@example.de');

    // 3. Valid request with Resend configured -> emailReceiptSent: true (customer receipt + support copy)
    const mailRes = await fetch(`${srv.baseUrl}/api/legal-mail/withdrawal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Lukas Weber',
        email: 'lukas@example.de',
        contractReference: 'inv_999',
      }),
    });
    assert.equal(mailRes.status, 200);
    const mailJson = (await mailRes.json()) as { emailReceiptSent?: boolean };
    assert.equal(mailJson.emailReceiptSent, true);
    assert.equal(resendCalls.length, 2);

    // 4. Exhaust remaining per-IP limit (we already consumed 3 of 5 from 127.0.0.1: badRes + okRes + mailRes)
    for (let i = 0; i < 2; i += 1) {
      const r = await fetch(`${srv.baseUrl}/api/legal/withdrawal`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Max Mustermann',
          email: 'max@example.de',
          contractReference: `sub_ok_${i}`,
        }),
      });
      assert.equal(r.status, 200);
    }

    // 6th request within 15 minutes MUST return 429 with Retry-After
    const throttledRes = await fetch(`${srv.baseUrl}/api/legal/withdrawal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Max Mustermann',
        email: 'max@example.de',
        contractReference: 'sub_throttled',
      }),
    });
    assert.equal(throttledRes.status, 429);
    assert.ok(Number(throttledRes.headers.get('retry-after')) >= 1);
    const throttledJson = (await throttledRes.json()) as { code?: string };
    assert.equal(throttledJson.code, 'WITHDRAWAL_RATE_LIMITED');
  } finally {
    await srv.close();
    resetWithdrawalRateLimiterForTests();
  }
});
