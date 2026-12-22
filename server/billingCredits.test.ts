import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import Stripe from 'stripe';
import {
  InMemoryCreditStore,
  InsufficientCreditsError,
  MeteredExecutionError,
  RefundAbuseLimitError,
  ResilientPostgresCreditStore,
  computeAdminBillingTelemetry,
  getUserWallet,
  isPgPoolConnectionOrTenantError,
  resetRefundAbuseGuardForTests,
  withCredits,
  type CreditStore,
} from './creditsService.ts';
import { recordGeminiCostInActiveContext } from './costTelemetry.ts';
import {
  BRAIN_MAX_TOOL_STEPS_BY_TIER,
  PLAN_CATALOG,
  TOOL_CREDIT_WEIGHTS,
  TOPUP_PACK_CATALOG,
  resolveSubscriptionSku,
  resolveTopupSku,
} from './planCatalog.ts';
import {
  createStripeBillingRouter,
  createStripeWebhookHandler,
  type StripeClientLike,
} from './stripeBillingService.ts';
import { setSupabaseTokenVerifierForTests } from '../src/lib/supabaseAdmin.ts';

const TEST_ENV: Record<string, string | undefined> = {
  STRIPE_SECRET_KEY: 'sk_test_mock_key_for_unit_tests_only',
  STRIPE_WEBHOOK_SECRET: 'whsec_test_youtumax_signing_secret_123456',
  STRIPE_PRICE_STARTER_MONTHLY: 'price_test_starter_m',
  STRIPE_PRICE_STARTER_YEARLY: 'price_test_starter_y',
  STRIPE_PRICE_PRO_MONTHLY: 'price_test_pro_m',
  STRIPE_PRICE_PRO_YEARLY: 'price_test_pro_y',
  STRIPE_PRICE_STUDIO_MONTHLY: 'price_test_studio_m',
  STRIPE_PRICE_STUDIO_YEARLY: 'price_test_studio_y',
  STRIPE_PRICE_TOPUP_250: 'price_test_topup_250',
  STRIPE_PRICE_TOPUP_600: 'price_test_topup_600',
  APP_URL: 'https://youtumax.com',
  OWNER_UNLIMITED_EMAILS: 'owner@youtumax.com',
};

const realStripeWebhooks = new Stripe('sk_test_dummy_for_webhook_crypto_only').webhooks;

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

function makeSignedStripeWebhook(event: Record<string, unknown>, secret: string): {
  payload: string;
  signature: string;
} {
  const payload = JSON.stringify(event);
  const signature = realStripeWebhooks.generateTestHeaderString({
    payload,
    secret,
  });
  return { payload, signature };
}

test('planCatalog resolves EUR SKUs strictly from env vars and enforces exact weights and Brain V2 step caps', () => {
  assert.deepEqual(TOOL_CREDIT_WEIGHTS, {
    voice_transcribe: 1,
    script_quick_rewrite: 1,
    rough_cut_ai: 2,
    reel_deep_analyze: 2,
    radar_manual_pull: 3,
    brain_turn: 3,
    script_generate: 5,
    visual_image_1k: 5,
    storyboard_frame: 5,
    visual_image_2k: 15,
  });

  assert.deepEqual(BRAIN_MAX_TOOL_STEPS_BY_TIER, {
    free: 1,
    starter: 4,
    pro: 6,
    studio: 8,
  });

  assert.equal(PLAN_CATALOG.starter.monthlyPriceCents, 1900);
  assert.equal(PLAN_CATALOG.starter.yearlyPriceCents, 18000);
  assert.equal(PLAN_CATALOG.pro.monthlyPriceCents, 3900);
  assert.equal(PLAN_CATALOG.pro.yearlyPriceCents, 38400);
  assert.equal(PLAN_CATALOG.studio.monthlyPriceCents, 8900);
  assert.equal(PLAN_CATALOG.studio.yearlyPriceCents, 88800);
  assert.equal(TOPUP_PACK_CATALOG.topup_250.unitAmountCents, 699);
  assert.equal(TOPUP_PACK_CATALOG.topup_600.unitAmountCents, 1499);

  const proYearly = resolveSubscriptionSku('pro_yearly', TEST_ENV);
  assert.ok(proYearly);
  assert.equal(proYearly.stripePriceId, 'price_test_pro_y');
  assert.equal(proYearly.monthlyCredits, 180);

  const topup600 = resolveTopupSku('topup_600', TEST_ENV);
  assert.ok(topup600);
  assert.equal(topup600.stripePriceId, 'price_test_topup_600');
  assert.equal(topup600.credits, 600);

  assert.equal(resolveSubscriptionSku('hacked_tier', TEST_ENV), null);
  assert.equal(resolveTopupSku('topup_99999', TEST_ENV), null);
});

test('withCredits drains monthly_credits BEFORE topup_credits, settles telemetry, and auto-refunds exact bucket deltas on failure', async () => {
  const store = new InMemoryCreditStore();
  const userId = 'user_drain_test';

  // Seed user with 4 monthly credits and 35 top-up credits
  await store.applySubscriptionState({
    userId,
    planTier: 'starter',
    billingInterval: 'monthly',
    subscriptionStatus: 'active',
    monthlyCreditCap: 180,
    resetMonthlyCredits: true,
    nextCreditResetAt: new Date('2027-01-15T00:00:00Z'),
  });
  // Top up +5 (on top of 30 free starter = 35 topup)
  await store.grantTopupCredits({
    userId,
    credits: 5,
    idempotencyKey: 'seed_topup_5',
  });
  // Drain 176 monthly credits so exactly 4 monthly credits remain
  await store.reserveCredits({
    userId,
    actionKey: 'seed_drain',
    requiredCredits: 176,
  });

  const before = await store.getOrCreateWallet({ userId });
  assert.equal(before.monthlyCredits, 4);
  assert.equal(before.topupCredits, 35);

  // 1. Successful split drain: script_generate (5 cr) must take 4 from monthly and 1 from topup
  const { result, ledgerId } = await withCredits(
    { userId },
    'script_generate',
    async (ctx) => {
      ctx.setTelemetry({
        modelId: 'gemini-3.8-flash',
        inputTokens: 1200,
        outputTokens: 640,
        cachedTokens: 400,
        scrapecreatorsCalls: 1,
        estimatedUsdCost: 0.0042,
      });
      return { ok: true };
    },
    { store }
  );

  assert.deepEqual(result, { ok: true });
  const afterSuccess = await store.getOrCreateWallet({ userId });
  assert.equal(afterSuccess.monthlyCredits, 0);
  assert.equal(afterSuccess.topupCredits, 34);

  const ledgerRows = await store.listRecentLedgerEvents(userId, 10);
  const settledRow = ledgerRows.find((r) => r.id === ledgerId);
  assert.ok(settledRow);
  assert.equal(settledRow.status, 'settled');
  assert.equal(settledRow.monthlyDelta, -4);
  assert.equal(settledRow.topupDelta, -1);
  assert.equal(settledRow.creditsDelta, -5);
  assert.equal(settledRow.modelId, 'gemini-3.8-flash');
  assert.equal(settledRow.inputTokens, 1200);
  assert.equal(settledRow.scrapecreatorsCalls, 1);

  // 2. Failing split drain: give user 2 monthly + 34 topup, fail on visual_image_1k (5 cr) -> auto-refund exact -2 / -3!
  await store.applySubscriptionState({
    userId,
    planTier: 'starter',
    billingInterval: 'monthly',
    subscriptionStatus: 'active',
    monthlyCreditCap: 2,
    resetMonthlyCredits: true,
    nextCreditResetAt: new Date('2027-01-15T00:00:00Z'),
  });
  const preFail = await store.getOrCreateWallet({ userId });
  assert.equal(preFail.monthlyCredits, 2);
  assert.equal(preFail.topupCredits, 34);

  await assert.rejects(
    () =>
      withCredits(
        { userId },
        'visual_image_1k',
        async () => {
          throw new Error('Upstream Gemini timeout');
        },
        { store }
      ),
    /Upstream Gemini timeout/
  );

  const postFail = await store.getOrCreateWallet({ userId });
  assert.equal(postFail.monthlyCredits, 2, 'Exact monthly_delta must be refunded');
  assert.equal(postFail.topupCredits, 34, 'Exact topup_delta must be refunded');

  const postFailLedger = await store.listRecentLedgerEvents(userId, 5);
  assert.equal(postFailLedger[0].status, 'refunded');
  assert.equal(postFailLedger[0].monthlyDelta, -2);
  assert.equal(postFailLedger[0].topupDelta, -3);

  // 3. Insufficient credits produces uniform HTTP 402 payload
  await assert.rejects(
    () =>
      withCredits(
        { userId: 'low_balance_user' },
        'visual_image_2k',
        async () => 'should not run',
        { store, requiredCredits: 31 }
      ),
    (err: unknown) => {
      assert.ok(err instanceof InsufficientCreditsError);
      assert.equal(err.httpStatus, 402);
      assert.deepEqual(err.toResponseBody(), {
        code: 'INSUFFICIENT_CREDITS',
        actionKey: 'visual_image_2k',
        requiredCredits: 31,
        remainingCredits: 30,
        planTier: 'free',
        nextResetAt: null,
      });
      return true;
    }
  );
});

test('Owner bypass never fails with 402 while still recording settled ledger telemetry', async () => {
  const prevOwner = process.env.OWNER_UNLIMITED_EMAILS;
  process.env.OWNER_UNLIMITED_EMAILS = 'owner@youtumax.com';
  try {
    const store = new InMemoryCreditStore();
    const userId = 'owner_uid_1';

    // Drain normal credits or run a huge cost (999 cr) — owner bypasses 402
    const { ledgerId } = await withCredits(
      { userId, email: 'owner@youtumax.com' },
      'visual_image_2k',
      async (ctx) => {
        ctx.setTelemetry({
          modelId: 'gemini-image-2k',
          inputTokens: 500,
          outputTokens: 100,
          estimatedUsdCost: 0.08,
        });
        return 'ok';
      },
      { store, requiredCredits: 999 }
    );

    const wallet = await getUserWallet({ userId, email: 'owner@youtumax.com', store });
    assert.equal(wallet.isUnlimitedOwner, true);
    assert.equal(wallet.topupCredits, 30, 'Owner balance should not be drained');

    const rows = await store.listRecentLedgerEvents(userId, 5);
    const settled = rows.find((r) => r.id === ledgerId);
    assert.ok(settled);
    assert.equal(settled.status, 'settled');
    assert.equal(settled.creditsDelta, 0);
    assert.equal(settled.modelId, 'gemini-image-2k');
    assert.equal(settled.estimatedUsdCost, 0.08);
  } finally {
    if (prevOwner === undefined) delete process.env.OWNER_UNLIMITED_EMAILS;
    else process.env.OWNER_UNLIMITED_EMAILS = prevOwner;
  }
});

test('Lazy monthly reset refills yearly subscriber monthly_credits when next_credit_reset_at <= now and skips reset when past_due', async () => {
  const store = new InMemoryCreditStore();
  const userId = 'yearly_pro_user';
  const jan15 = new Date('2026-01-15T12:00:00.000Z');
  const feb15 = new Date('2026-02-15T12:00:00.000Z');
  const feb16 = new Date('2026-02-16T08:00:00.000Z');
  const jan15NextYear = new Date('2027-01-15T12:00:00.000Z');

  await store.applySubscriptionState({
    userId,
    planTier: 'pro',
    billingInterval: 'yearly',
    subscriptionStatus: 'active',
    monthlyCreditCap: 450,
    stripeCustomerId: 'cus_yearly_1',
    stripeSubscriptionId: 'sub_yearly_1',
    currentPeriodEnd: jan15NextYear,
    nextCreditResetAt: feb15,
    resetMonthlyCredits: true,
    now: jan15,
  });

  // Spend 440 monthly credits during month 1
  await store.reserveCredits({
    userId,
    actionKey: 'script_generate',
    requiredCredits: 440,
    now: new Date('2026-01-25T10:00:00.000Z'),
  });

  const midMonth = await store.getOrCreateWallet({
    userId,
    now: new Date('2026-02-10T10:00:00.000Z'),
  });
  assert.equal(midMonth.monthlyCredits, 10);
  assert.equal(midMonth.topupCredits, 30);

  // Cross Feb 15 -> lazy reset must refill to 450 and advance next reset to Mar 15
  const afterReset = await store.getOrCreateWallet({ userId, now: feb16 });
  assert.equal(afterReset.monthlyCredits, 450);
  assert.equal(afterReset.topupCredits, 30);
  assert.equal(afterReset.nextCreditResetAt, '2026-03-15T12:00:00.000Z');

  // If subscription becomes past_due, next_credit_reset_at is cleared and no refill occurs
  await store.reserveCredits({
    userId,
    actionKey: 'script_generate',
    requiredCredits: 400,
    now: feb16,
  });
  await store.applySubscriptionState({
    userId,
    planTier: 'pro',
    billingInterval: 'yearly',
    subscriptionStatus: 'past_due',
    monthlyCreditCap: 450,
    currentPeriodEnd: jan15NextYear,
    nextCreditResetAt: new Date('2026-03-15T12:00:00.000Z'),
    now: feb16,
  });
  const afterPastDue = await store.getOrCreateWallet({
    userId,
    now: new Date('2026-03-20T12:00:00.000Z'),
  });
  assert.equal(afterPastDue.monthlyCredits, 50, 'past_due subscription must not receive lazy refill');
  assert.equal(afterPastDue.topupCredits, 30);
});

test('Stripe webhook verifies raw signature (400 on invalid), deduplicates replays (grants strictly ONCE), handles subscription lifecycle, and gates automatic_tax', async () => {
  const store = new InMemoryCreditStore();
  const capturedCheckoutParams: Stripe.Checkout.SessionCreateParams[] = [];

  const mockSubscriptions: Record<string, Stripe.Subscription> = {
    sub_pro_123: {
      id: 'sub_pro_123',
      object: 'subscription',
      status: 'active',
      customer: 'cus_creator_1',
      metadata: { userId: 'creator_1', lookupKey: 'pro_monthly', planTier: 'pro' },
      items: {
        object: 'list',
        data: [
          {
            id: 'si_1',
            current_period_end: Math.floor(new Date('2027-01-20T00:00:00Z').getTime() / 1000),
            price: {
              id: 'price_test_pro_m',
              lookup_key: 'pro_monthly',
              recurring: { interval: 'month' },
              product: { id: 'prod_pro', metadata: { plan_tier: 'pro' } },
            },
          },
        ],
      },
    } as unknown as Stripe.Subscription,
  };

  const mockStripe: StripeClientLike = {
    checkout: {
      sessions: {
        create: async (params) => {
          capturedCheckoutParams.push(params);
          return { id: 'cs_test_123', url: 'https://checkout.stripe.com/c/pay/cs_test_123' };
        },
      },
    },
    billingPortal: {
      sessions: {
        create: async (params) => ({
          id: 'bps_test_123',
          url: `https://billing.stripe.com/session/${params.customer}`,
        }),
      },
    },
    subscriptions: {
      retrieve: async (id) => {
        const sub = mockSubscriptions[id];
        if (!sub) throw new Error(`Unknown subscription ${id}`);
        return sub;
      },
    },
    webhooks: {
      constructEvent: (payload, header, secret) =>
        realStripeWebhooks.constructEvent(payload, header, secret),
    },
  };

  setSupabaseTokenVerifierForTests(async (token) => {
    if (token === 'valid_creator_jwt') {
      return {
        uid: 'creator_1',
        id: 'creator_1',
        email: 'creator@youtumax.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    return null;
  });

  const app = express();
  app.post(
    '/api/billing/webhook',
    express.raw({ type: 'application/json' }),
    createStripeWebhookHandler({ stripeClient: mockStripe, store, env: TEST_ENV })
  );
  app.use(express.json());
  app.use('/api/billing', createStripeBillingRouter({ stripeClient: mockStripe, store, env: TEST_ENV }));

  const srv = await startTestServer(app);
  try {
    // 1. Checkout creates session WITHOUT automatic_tax by default
    const checkoutRes = await fetch(`${srv.baseUrl}/api/billing/checkout`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid_creator_jwt',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ kind: 'subscription', lookupKey: 'pro_monthly' }),
    });
    assert.equal(checkoutRes.status, 200);
    const checkoutJson = (await checkoutRes.json()) as { url: string };
    assert.equal(checkoutJson.url, 'https://checkout.stripe.com/c/pay/cs_test_123');
    assert.equal(capturedCheckoutParams.length, 1);
    assert.equal(capturedCheckoutParams[0].automatic_tax, undefined);
    assert.equal(capturedCheckoutParams[0].client_reference_id, 'creator_1');
    assert.equal(capturedCheckoutParams[0].line_items?.[0]?.price, 'price_test_pro_m');

    // 2. Invalid Stripe webhook signature returns 400
    const badSigRes = await fetch(`${srv.baseUrl}/api/billing/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Stripe-Signature': 't=123456,v1=invalid_signature_hex',
      },
      body: JSON.stringify({ id: 'evt_bad', type: 'checkout.session.completed', data: { object: {} } }),
    });
    assert.equal(badSigRes.status, 400);

    // 3. Top-up checkout.session.completed webhook + DUPLICATE REPLAY grants +250 strictly ONCE
    const topupEvent = {
      id: 'evt_topup_250_once',
      object: 'event',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_topup_250_1',
          object: 'checkout.session',
          mode: 'payment',
          payment_status: 'paid',
          customer: 'cus_creator_1',
          client_reference_id: 'creator_1',
          metadata: {
            userId: 'creator_1',
            kind: 'topup',
            lookupKey: 'topup_250',
          },
        },
      },
    };
    const signedTopup = makeSignedStripeWebhook(topupEvent, TEST_ENV.STRIPE_WEBHOOK_SECRET!);

    const firstDelivery = await fetch(`${srv.baseUrl}/api/billing/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Stripe-Signature': signedTopup.signature,
      },
      body: signedTopup.payload,
    });
    assert.equal(firstDelivery.status, 200);
    assert.equal(((await firstDelivery.json()) as { duplicate: boolean }).duplicate, false);

    // Replay exact same event
    const replayDelivery = await fetch(`${srv.baseUrl}/api/billing/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Stripe-Signature': signedTopup.signature,
      },
      body: signedTopup.payload,
    });
    assert.equal(replayDelivery.status, 200);
    assert.equal(((await replayDelivery.json()) as { duplicate: boolean }).duplicate, true);

    const walletAfterTopup = await store.getOrCreateWallet({ userId: 'creator_1' });
    assert.equal(
      walletAfterTopup.topupCredits,
      280,
      '30 starter + 250 topup = 280 strictly once (replay must NOT double-grant)'
    );

    // 4. invoice.paid activates Creator Pro subscription and sets monthly_credits = 180
    const invoicePaidEvent = {
      id: 'evt_invoice_paid_1',
      object: 'event',
      type: 'invoice.paid',
      data: {
        object: {
          id: 'in_pro_1',
          object: 'invoice',
          customer: 'cus_creator_1',
          amount_paid: 3900,
          currency: 'eur',
          parent: {
            subscription_details: {
              subscription: 'sub_pro_123',
              metadata: { userId: 'creator_1' },
            },
          },
        },
      },
    };
    const signedInvoicePaid = makeSignedStripeWebhook(
      invoicePaidEvent,
      TEST_ENV.STRIPE_WEBHOOK_SECRET!
    );
    const paidRes = await fetch(`${srv.baseUrl}/api/billing/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Stripe-Signature': signedInvoicePaid.signature,
      },
      body: signedInvoicePaid.payload,
    });
    assert.equal(paidRes.status, 200);

    const walletAfterSub = await store.getOrCreateWallet({ userId: 'creator_1' });
    assert.equal(walletAfterSub.planTier, 'pro');
    assert.equal(walletAfterSub.billingInterval, 'monthly');
    assert.equal(walletAfterSub.subscriptionStatus, 'active');
    assert.equal(walletAfterSub.monthlyCredits, 180);
    assert.equal(walletAfterSub.monthlyCreditCap, 180);
    assert.equal(walletAfterSub.topupCredits, 280);
    assert.ok(walletAfterSub.nextCreditResetAt);

    // 5. customer.subscription.updated upgrades Pro -> Studio cleanly from fresh retrieve
    mockSubscriptions.sub_pro_123 = {
      ...mockSubscriptions.sub_pro_123,
      metadata: { userId: 'creator_1', lookupKey: 'studio_yearly', planTier: 'studio' },
      items: {
        object: 'list',
        data: [
          {
            id: 'si_1',
            current_period_end: Math.floor(new Date('2028-01-20T00:00:00Z').getTime() / 1000),
            price: {
              id: 'price_test_studio_y',
              lookup_key: 'studio_yearly',
              recurring: { interval: 'year' },
              product: { id: 'prod_studio', metadata: { plan_tier: 'studio' } },
            },
          },
        ],
      },
    } as unknown as Stripe.Subscription;

    const subUpdatedEvent = {
      id: 'evt_sub_updated_upgrade',
      object: 'event',
      type: 'customer.subscription.updated',
      data: { object: mockSubscriptions.sub_pro_123 },
    };
    const signedUpgrade = makeSignedStripeWebhook(
      subUpdatedEvent,
      TEST_ENV.STRIPE_WEBHOOK_SECRET!
    );
    const upgradeRes = await fetch(`${srv.baseUrl}/api/billing/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Stripe-Signature': signedUpgrade.signature,
      },
      body: signedUpgrade.payload,
    });
    assert.equal(upgradeRes.status, 200);

    const walletAfterUpgrade = await store.getOrCreateWallet({ userId: 'creator_1' });
    assert.equal(walletAfterUpgrade.planTier, 'studio');
    assert.equal(walletAfterUpgrade.billingInterval, 'yearly');
    assert.equal(walletAfterUpgrade.monthlyCreditCap, 600);
    assert.equal(walletAfterUpgrade.topupCredits, 280);

    // 5b. invoice.payment_failed sets past_due, clears nextCreditResetAt, and preserves topup_credits
    const invoiceFailedEvent = {
      id: 'evt_invoice_failed_1',
      object: 'event',
      type: 'invoice.payment_failed',
      data: {
        object: {
          id: 'in_failed_1',
          object: 'invoice',
          customer: 'cus_creator_1',
          parent: {
            subscription_details: {
              subscription: 'sub_pro_123',
              metadata: { userId: 'creator_1' },
            },
          },
        },
      },
    };
    const signedFailed = makeSignedStripeWebhook(
      invoiceFailedEvent,
      TEST_ENV.STRIPE_WEBHOOK_SECRET!
    );
    const failedRes = await fetch(`${srv.baseUrl}/api/billing/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Stripe-Signature': signedFailed.signature,
      },
      body: signedFailed.payload,
    });
    assert.equal(failedRes.status, 200);

    const walletAfterFail = await store.getOrCreateWallet({ userId: 'creator_1' });
    assert.equal(walletAfterFail.subscriptionStatus, 'past_due');
    assert.equal(walletAfterFail.nextCreditResetAt, null);
    assert.equal(walletAfterFail.topupCredits, 280);

    // 5c. Portal works now that stripeCustomerId is linked
    const portalRes = await fetch(`${srv.baseUrl}/api/billing/portal`, {
      method: 'POST',
      headers: { Authorization: 'Bearer valid_creator_jwt' },
    });
    assert.equal(portalRes.status, 200);
    assert.equal(
      ((await portalRes.json()) as { url: string }).url,
      'https://billing.stripe.com/session/cus_creator_1'
    );

    // 6. customer.subscription.deleted downgrades to free, zeroes monthly_credits, PRESERVES topup_credits!
    mockSubscriptions.sub_pro_123 = {
      ...mockSubscriptions.sub_pro_123,
      status: 'canceled',
    } as Stripe.Subscription;

    const subDeletedEvent = {
      id: 'evt_sub_deleted_1',
      object: 'event',
      type: 'customer.subscription.deleted',
      data: {
        object: mockSubscriptions.sub_pro_123,
      },
    };
    const signedDeleted = makeSignedStripeWebhook(
      subDeletedEvent,
      TEST_ENV.STRIPE_WEBHOOK_SECRET!
    );
    const delRes = await fetch(`${srv.baseUrl}/api/billing/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Stripe-Signature': signedDeleted.signature,
      },
      body: signedDeleted.payload,
    });
    assert.equal(delRes.status, 200);

    const walletAfterDelete = await store.getOrCreateWallet({ userId: 'creator_1' });
    assert.equal(walletAfterDelete.planTier, 'free');
    assert.equal(walletAfterDelete.billingInterval, 'none');
    assert.equal(walletAfterDelete.subscriptionStatus, 'canceled');
    assert.equal(walletAfterDelete.monthlyCredits, 0, 'monthly_credits must be zeroed on deletion');
    assert.equal(walletAfterDelete.monthlyCreditCap, 0);
    assert.equal(
      walletAfterDelete.topupCredits,
      280,
      'topup_credits MUST be preserved when subscription is deleted'
    );

    // 7. GET /api/billing/status returns live wallet and EUR catalog
    const statusRes = await fetch(`${srv.baseUrl}/api/billing/status`, {
      headers: { Authorization: 'Bearer valid_creator_jwt' },
    });
    assert.equal(statusRes.status, 200);
    const statusJson = (await statusRes.json()) as {
      wallet: { planTier: string; monthlyCredits: number; topupCredits: number; totalCredits: number };
      catalog: { currency: string };
      automaticTaxEnabled: boolean;
    };
    assert.equal(statusJson.wallet.planTier, 'free');
    assert.equal(statusJson.wallet.monthlyCredits, 0);
    assert.equal(statusJson.wallet.topupCredits, 280);
    assert.equal(statusJson.wallet.totalCredits, 280);
    assert.equal(statusJson.catalog.currency, 'eur');
    assert.equal(statusJson.automaticTaxEnabled, false);
  } finally {
    setSupabaseTokenVerifierForTests(null);
    await srv.close();
  }
});

test('ResilientPostgresCreditStore falls back to Supabase RPC store on ENOTFOUND / Tenant or user not found and preserves non-connection errors', async () => {
  assert.equal(
    isPgPoolConnectionOrTenantError(Object.assign(new Error('getaddrinfo ENOTFOUND db.proj.supabase.co'), { code: 'ENOTFOUND' })),
    true
  );
  assert.equal(
    isPgPoolConnectionOrTenantError(Object.assign(new Error('Tenant or user not found'), { code: 'XX000' })),
    true
  );
  assert.equal(
    isPgPoolConnectionOrTenantError(
      new InsufficientCreditsError({
        code: 'INSUFFICIENT_CREDITS',
        actionKey: 'script_generate',
        requiredCredits: 5,
        remainingCredits: 0,
        planTier: 'free',
        nextResetAt: null,
      })
    ),
    false
  );

  // Case 1: Tenant or user not found -> automatically falls back and latches
  const fallbackStore = new InMemoryCreditStore();
  let primaryCalls = 0;
  let fallbackActivations = 0;

  const failingPrimary = new Proxy({} as CreditStore, {
    get(_target, prop) {
      return async () => {
        primaryCalls += 1;
        if (prop === 'getOrCreateWallet') {
          throw Object.assign(new Error('Tenant or user not found'), { code: 'XX000' });
        }
        throw Object.assign(new Error('getaddrinfo ENOTFOUND aws-0-eu-central-1.pooler.supabase.com'), {
          code: 'ENOTFOUND',
        });
      };
    },
  });

  const resilient = new ResilientPostgresCreditStore(
    failingPrimary,
    () => fallbackStore,
    () => {
      fallbackActivations += 1;
    }
  );

  const wallet1 = await resilient.getOrCreateWallet({ userId: 'resilient_user_1' });
  assert.equal(wallet1.userId, 'resilient_user_1');
  assert.equal(wallet1.topupCredits, 30);
  assert.equal(primaryCalls, 1);
  assert.equal(fallbackActivations, 1);

  // Second call goes straight to the latched fallback store without retrying the broken pool
  const reserve = await resilient.reserveCredits({
    userId: 'resilient_user_1',
    actionKey: 'brain_turn',
    requiredCredits: 3,
  });
  assert.equal(reserve.wallet.topupCredits, 27);
  assert.equal(primaryCalls, 1, 'Subsequent calls must stay on latched fallback store');

  // Case 2: ENOTFOUND also falls back cleanly
  const fallbackStore2 = new InMemoryCreditStore();
  const enotfoundPrimary = new Proxy({} as CreditStore, {
    get() {
      return async () => {
        throw Object.assign(new Error('getaddrinfo ENOTFOUND db.invalid.supabase.co'), {
          code: 'ENOTFOUND',
        });
      };
    },
  });
  const resilient2 = new ResilientPostgresCreditStore(enotfoundPrimary, () => fallbackStore2);
  const wallet2 = await resilient2.getOrCreateWallet({ userId: 'resilient_user_2' });
  assert.equal(wallet2.userId, 'resilient_user_2');
  assert.equal(wallet2.totalCredits, 30);

  // Case 3: InsufficientCreditsError is NEVER swallowed or rerouted
  const insufficientPrimary = new Proxy({} as CreditStore, {
    get() {
      return async () => {
        throw new InsufficientCreditsError({
          code: 'INSUFFICIENT_CREDITS',
          actionKey: 'script_generate',
          requiredCredits: 5,
          remainingCredits: 1,
          planTier: 'free',
          nextResetAt: null,
        });
      };
    },
  });
  const resilient3 = new ResilientPostgresCreditStore(insufficientPrimary, () => new InMemoryCreditStore());
  await assert.rejects(
    () =>
      resilient3.reserveCredits({
        userId: 'resilient_user_3',
        actionKey: 'script_generate',
        requiredCredits: 5,
      }),
    InsufficientCreditsError
  );
});

test('/api/billing/status, /api/billing/checkout, and /api/billing/portal never leak raw Postgres/pooler/tenant errors', async () => {
  const brokenStore = new Proxy({} as CreditStore, {
    get() {
      return async () => {
        throw Object.assign(
          new Error('FATAL: Tenant or user not found (aws-0-eu-central-1.pooler.supabase.com ENOTFOUND)'),
          { code: 'XX000' }
        );
      };
    },
  });

  const mockStripe: StripeClientLike = {
    checkout: {
      sessions: {
        create: async () => ({ id: 'cs_never', url: 'https://checkout.stripe.com/never' }),
      },
    },
    billingPortal: {
      sessions: {
        create: async () => ({ id: 'bps_never', url: 'https://billing.stripe.com/never' }),
      },
    },
    subscriptions: {
      retrieve: async () => {
        throw new Error('unused');
      },
    },
    webhooks: {
      constructEvent: (payload, header, secret) =>
        realStripeWebhooks.constructEvent(payload, header, secret),
    },
  };

  setSupabaseTokenVerifierForTests(async (token) => {
    if (token === 'hdr.broken_pool_jwt.sig') {
      return {
        uid: 'user_broken_pool',
        id: 'user_broken_pool',
        email: 'creator@youtumax.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    return null;
  });

  const app = express();
  app.use(express.json());
  app.use(
    '/api/billing',
    createStripeBillingRouter({
      env: TEST_ENV,
      store: brokenStore,
      stripeClient: mockStripe,
    })
  );

  const srv = await startTestServer(app);
  try {
    const authHeaders = {
      Authorization: 'Bearer hdr.broken_pool_jwt.sig',
      'Content-Type': 'application/json',
    };

    const statusRes = await fetch(`${srv.baseUrl}/api/billing/status`, {
      headers: authHeaders,
    });
    assert.equal(statusRes.status, 500);
    const statusBody = (await statusRes.json()) as { error: string };
    assert.equal(statusBody.error, 'Billing service temporarily unavailable. Please try again.');
    assert.ok(!/Tenant|ENOTFOUND|pooler|FATAL|postgres/i.test(statusBody.error));

    const checkoutRes = await fetch(`${srv.baseUrl}/api/billing/checkout`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ kind: 'subscription', lookupKey: 'starter_monthly' }),
    });
    assert.equal(checkoutRes.status, 500);
    const checkoutBody = (await checkoutRes.json()) as { error: string };
    assert.equal(checkoutBody.error, 'Billing service temporarily unavailable. Please try again.');
    assert.ok(!/Tenant|ENOTFOUND|pooler|FATAL|postgres/i.test(checkoutBody.error));

    const portalRes = await fetch(`${srv.baseUrl}/api/billing/portal`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({}),
    });
    assert.equal(portalRes.status, 500);
    const portalBody = (await portalRes.json()) as { error: string };
    assert.equal(portalBody.error, 'Billing service temporarily unavailable. Please try again.');
    assert.ok(!/Tenant|ENOTFOUND|pooler|FATAL|postgres/i.test(portalBody.error));
  } finally {
    setSupabaseTokenVerifierForTests(null);
    await srv.close();
  }
});

test('New free wallet starts at 30 cr; soft failure inside withCredits refunds credits while preserving USD cost telemetry; refund circuit breaker blocks 5th failure in 15m', async () => {
  resetRefundAbuseGuardForTests();
  const store = new InMemoryCreditStore();
  const userId = 'free_refund_shield_user';

  // 1. New free wallet starts with 30 lifetime starter credits
  const initialWallet = await getUserWallet({ userId, store });
  assert.equal(initialWallet.planTier, 'free');
  assert.equal(initialWallet.monthlyCredits, 0);
  assert.equal(initialWallet.topupCredits, 30);
  assert.equal(initialWallet.totalCredits, 30);

  // 2. Soft AI failure (< 3 ideas) throws MeteredExecutionError inside withCredits:
  //    refunds exact credits, sets X-Credits-Remaining + X-Credits-Refunded: true,
  //    and preserves incurred USD token cost on the refunded ledger row + admin telemetry!
  const capturedHeaders = new Map<string, string>();
  const mockRes = {
    headersSent: false,
    setHeader(k: string, v: string) {
      capturedHeaders.set(k.toLowerCase(), String(v));
    },
  } as unknown as express.Response;

  let executorRuns = 0;
  const runFailingGeneration = () =>
    withCredits(
      { userId },
      'script_quick_rewrite',
      async () => {
        executorRuns += 1;
        recordGeminiCostInActiveContext({
          modelId: 'gemini-3.8-flash',
          usage: { inputTokens: 10_000, cachedTokens: 0, outputTokens: 2_000 },
        });
        throw new MeteredExecutionError({
          message: 'Could not generate 3 distinct script ideas from this brief.',
          httpStatus: 502,
          code: 'INSUFFICIENT_CONCEPTS',
        });
      },
      { store, res: mockRes, now: new Date('2026-12-20T12:00:00.000Z') }
    );

  // First 4 failures execute, auto-refund to 30 cr, and preserve cost telemetry
  for (let i = 0; i < 4; i += 1) {
    capturedHeaders.clear();
    await assert.rejects(runFailingGeneration, MeteredExecutionError);
    assert.equal(capturedHeaders.get('x-credits-remaining'), '30');
    assert.equal(capturedHeaders.get('x-credits-deducted'), '0');
    assert.equal(capturedHeaders.get('x-credits-refunded'), 'true');
  }
  assert.equal(executorRuns, 4);

  const walletAfter4Fails = await getUserWallet({ userId, store });
  assert.equal(walletAfter4Fails.topupCredits, 30, 'All 4 failed calls must refund back to 30 cr');

  const recent = await store.listRecentLedgerEvents(userId, 10);
  const refundedRows = recent.filter((r) => r.status === 'refunded');
  assert.equal(refundedRows.length, 4);
  assert.equal(refundedRows[0].modelId, 'gemini-3.8-flash');
  assert.equal(refundedRows[0].inputTokens, 10_000);
  assert.equal(refundedRows[0].outputTokens, 2_000);
  assert.ok(refundedRows[0].estimatedUsdCost > 0, 'Refunded row must keep real estimated_usd_cost');

  const telemetry = await computeAdminBillingTelemetry({
    store,
    now: new Date('2026-12-20T12:05:00.000Z'),
  });
  assert.ok(
    telemetry.totalEstimatedApiCostUsd > 0,
    'Admin margin telemetry must include real API spend from refunded rows'
  );

  // 3. 5th failure within 15 minutes is blocked BEFORE reserving credits or invoking AI (HTTP 429)
  await assert.rejects(
    () =>
      withCredits(
        { userId },
        'script_quick_rewrite',
        async () => {
          executorRuns += 1;
          return 'should never run';
        },
        { store, now: new Date('2026-12-20T12:05:00.000Z') }
      ),
    (err: unknown) => {
      assert.ok(err instanceof RefundAbuseLimitError);
      assert.equal(err.httpStatus, 429);
      assert.equal(err.payload.code, 'TOO_MANY_FAILED_ATTEMPTS');
      assert.ok(err.payload.retryAfterSec > 0);
      return true;
    }
  );
  assert.equal(executorRuns, 4, '5th call within 15m MUST fail fast BEFORE invoking Vertex AI');
  resetRefundAbuseGuardForTests();
});
