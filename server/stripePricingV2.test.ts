import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import Stripe from 'stripe';
import { InMemoryCreditStore, getUserWallet } from './creditsService.ts';
import {
  PLAN_CATALOG,
  resolveSubscriptionPlanFromStripe,
  resolveSubscriptionSku,
} from './planCatalog.ts';
import {
  createStripeBillingRouter,
  createStripeWebhookHandler,
  sanitizeCheckoutAttribution,
  type StripeClientLike,
} from './stripeBillingService.ts';
import { setSupabaseTokenVerifierForTests } from '../src/lib/supabaseAdmin.ts';
import {
  PUBLIC_PLANS,
  PUBLIC_ROLLOVER_LABEL,
  getPublicPlanDisplayPrice,
  monthlyCredits,
  monthlyPriceEur,
  outputTranslation,
  rolloverLabel,
  yearlyMonthlyEquivalentEur,
  yearlySavingsEur,
  yearlyTotalEur,
} from '../src/utils/publicPricingCatalog.ts';

const V2_ENV: Record<string, string | undefined> = {
  STRIPE_SECRET_KEY: 'sk_test_mock_v2_key_for_unit_tests_only',
  STRIPE_WEBHOOK_SECRET: 'whsec_test_youtumax_v2_signing_secret_987654',
  STRIPE_PRICE_STARTER_MONTHLY: 'price_v2_starter_monthly',
  STRIPE_PRICE_STARTER_YEARLY: 'price_v2_starter_yearly',
  STRIPE_PRICE_PRO_MONTHLY: 'price_v2_pro_monthly',
  STRIPE_PRICE_PRO_YEARLY: 'price_v2_pro_yearly',
  STRIPE_PRICE_STUDIO_MONTHLY: 'price_v2_studio_monthly',
  STRIPE_PRICE_STUDIO_YEARLY: 'price_v2_studio_yearly',
  STRIPE_PRICE_TOPUP_250: 'price_v2_topup_250',
  STRIPE_PRICE_TOPUP_600: 'price_v2_topup_600',
  APP_URL: 'https://youtumax.com',
};

const LEGACY_ONLY_ENV: Record<string, string | undefined> = {
  STRIPE_SECRET_KEY: 'sk_test_mock_legacy_key_for_unit_tests_only',
  STRIPE_WEBHOOK_SECRET: 'whsec_test_youtumax_legacy_signing_secret',
  STRIPE_PRICE_STARTER: 'price_legacy_starter_m',
  STRIPE_PRICE_PRO: 'price_legacy_pro_m',
  STRIPE_PRICE_STUDIO: 'price_legacy_studio_m',
  APP_URL: 'https://youtumax.com',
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

test('Stripe Pricing V2 resolves all 6 new Price IDs and 3 legacy fallback IDs to exact tiers and 50 / 180 / 600 credits', () => {
  const expectedNew: Array<[string, 'starter' | 'pro' | 'studio', 'monthly' | 'yearly', number, string]> = [
    ['starter_monthly', 'starter', 'monthly', 50, 'price_v2_starter_monthly'],
    ['starter_yearly', 'starter', 'yearly', 50, 'price_v2_starter_yearly'],
    ['pro_monthly', 'pro', 'monthly', 180, 'price_v2_pro_monthly'],
    ['pro_yearly', 'pro', 'yearly', 180, 'price_v2_pro_yearly'],
    ['studio_monthly', 'studio', 'monthly', 600, 'price_v2_studio_monthly'],
    ['studio_yearly', 'studio', 'yearly', 600, 'price_v2_studio_yearly'],
  ];

  for (const [lookupKey, tier, interval, credits, priceId] of expectedNew) {
    const sku = resolveSubscriptionSku(lookupKey, V2_ENV);
    assert.ok(sku, `Expected SKU for ${lookupKey}`);
    assert.equal(sku.planTier, tier);
    assert.equal(sku.billingInterval, interval);
    assert.equal(sku.monthlyCredits, credits);
    assert.equal(sku.stripePriceId, priceId);

    const fromStripe = resolveSubscriptionPlanFromStripe({ priceId }, V2_ENV);
    assert.ok(fromStripe, `Expected webhook price resolution for ${priceId}`);
    assert.equal(fromStripe.planTier, tier);
    assert.equal(fromStripe.billingInterval, interval);
    assert.equal(fromStripe.monthlyCredits, credits);
  }

  // Legacy monthly env vars work for monthly checkout & webhooks, NEVER for yearly
  const legacyCases: Array<[string, 'starter' | 'pro' | 'studio', number, string]> = [
    ['starter_monthly', 'starter', 50, 'price_legacy_starter_m'],
    ['pro_monthly', 'pro', 180, 'price_legacy_pro_m'],
    ['studio_monthly', 'studio', 600, 'price_legacy_studio_m'],
  ];

  for (const [lookupKey, tier, credits, legacyPriceId] of legacyCases) {
    const sku = resolveSubscriptionSku(lookupKey, LEGACY_ONLY_ENV);
    assert.ok(sku, `Expected legacy fallback SKU for ${lookupKey}`);
    assert.equal(sku.planTier, tier);
    assert.equal(sku.billingInterval, 'monthly');
    assert.equal(sku.monthlyCredits, credits);
    assert.equal(sku.stripePriceId, legacyPriceId);

    const fromStripe = resolveSubscriptionPlanFromStripe({ priceId: legacyPriceId }, LEGACY_ONLY_ENV);
    assert.ok(fromStripe, `Expected legacy webhook price resolution for ${legacyPriceId}`);
    assert.equal(fromStripe.planTier, tier);
    assert.equal(fromStripe.billingInterval, 'monthly');
    assert.equal(fromStripe.monthlyCredits, credits);
  }

  assert.equal(resolveSubscriptionSku('starter_yearly', LEGACY_ONLY_ENV), null);
  assert.equal(resolveSubscriptionSku('pro_yearly', LEGACY_ONLY_ENV), null);
  assert.equal(resolveSubscriptionSku('studio_yearly', LEGACY_ONLY_ENV), null);
});

test('publicPricingCatalog V2 EUR math matches €19/€15/Save €48, €39/€32/Save €84, €89/€74/Save €180', () => {
  assert.equal(PLAN_CATALOG.starter.name, 'Starter');
  assert.equal(PLAN_CATALOG.pro.name, 'Creator Pro');
  assert.equal(PLAN_CATALOG.studio.name, 'Studio');

  // Starter
  assert.equal(monthlyPriceEur('starter'), 19);
  assert.equal(yearlyTotalEur('starter'), 180);
  assert.equal(yearlyMonthlyEquivalentEur('starter'), 15);
  assert.equal(yearlySavingsEur('starter'), 48);
  assert.equal(monthlyCredits('starter'), 50);
  assert.equal(outputTranslation('starter'), '~15 full Reels/mo');
  assert.equal(rolloverLabel('starter'), PUBLIC_ROLLOVER_LABEL);
  assert.equal(getPublicPlanDisplayPrice('starter', 'monthly').primaryPrice, '€19');
  assert.equal(getPublicPlanDisplayPrice('starter', 'yearly').primaryPrice, '€15');
  assert.equal(getPublicPlanDisplayPrice('starter', 'yearly').savingsLabel, 'Save €48/yr');

  // Creator Pro
  assert.equal(PUBLIC_PLANS.pro.name, 'Creator Pro');
  assert.equal(monthlyPriceEur('pro'), 39);
  assert.equal(yearlyTotalEur('pro'), 384);
  assert.equal(yearlyMonthlyEquivalentEur('pro'), 32);
  assert.equal(yearlySavingsEur('pro'), 84);
  assert.equal(monthlyCredits('pro'), 180);
  assert.equal(outputTranslation('pro'), '~50 full Reels/mo');
  assert.equal(rolloverLabel('pro'), PUBLIC_ROLLOVER_LABEL);
  assert.equal(getPublicPlanDisplayPrice('pro', 'monthly').primaryPrice, '€39');
  assert.equal(getPublicPlanDisplayPrice('pro', 'yearly').primaryPrice, '€32');
  assert.equal(getPublicPlanDisplayPrice('pro', 'yearly').savingsLabel, 'Save €84/yr');

  // Studio
  assert.equal(monthlyPriceEur('studio'), 89);
  assert.equal(yearlyTotalEur('studio'), 888);
  assert.equal(yearlyMonthlyEquivalentEur('studio'), 74);
  assert.equal(yearlySavingsEur('studio'), 180);
  assert.equal(monthlyCredits('studio'), 600);
  assert.equal(outputTranslation('studio'), '~160 full Reels/mo');
  assert.equal(rolloverLabel('studio'), PUBLIC_ROLLOVER_LABEL);
  assert.equal(getPublicPlanDisplayPrice('studio', 'monthly').primaryPrice, '€89');
  assert.equal(getPublicPlanDisplayPrice('studio', 'yearly').primaryPrice, '€74');
  assert.equal(getPublicPlanDisplayPrice('studio', 'yearly').savingsLabel, 'Save €180/yr');
});

test('POST /api/billing/checkout supports interval month|year, enables tax_id_collection + safe customer_update, sanitizes UTM metadata, rejects tampered prices, and returns 503 STRIPE_PRICE_NOT_CONFIGURED when unset', async () => {
  const store = new InMemoryCreditStore();
  const capturedParams: Stripe.Checkout.SessionCreateParams[] = [];

  const mockStripe: StripeClientLike = {
    checkout: {
      sessions: {
        create: async (params) => {
          capturedParams.push(params);
          return {
            id: `cs_v2_${capturedParams.length}`,
            url: `https://checkout.stripe.com/c/pay/cs_v2_${capturedParams.length}`,
          };
        },
      },
    },
    billingPortal: {
      sessions: {
        create: async () => ({ id: 'bps_v2', url: 'https://billing.stripe.com/session/v2' }),
      },
    },
    subscriptions: {
      retrieve: async () => {
        throw new Error('not used in checkout test');
      },
    },
    webhooks: {
      constructEvent: (payload, sig, secret) =>
        realStripeWebhooks.constructEvent(payload, sig, secret),
    },
  };

  setSupabaseTokenVerifierForTests(async (token) => {
    if (token === 'jwt_new_user') {
      return {
        uid: 'user_new_checkout',
        id: 'user_new_checkout',
        email: 'newcreator@youtumax.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    if (token === 'jwt_existing_cus') {
      return {
        uid: 'user_existing_cus',
        id: 'user_existing_cus',
        email: 'existing@youtumax.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    return null;
  });

  // Pre-link Stripe customer for existing customer test
  await store.linkStripeCustomer('user_existing_cus', 'cus_existing_eu_b2b');

  const app = express();
  app.use(express.json());
  app.use('/api/billing', createStripeBillingRouter({ stripeClient: mockStripe, store, env: V2_ENV }));
  app.use(
    '/api/billing-missing',
    createStripeBillingRouter({ stripeClient: mockStripe, store, env: LEGACY_ONLY_ENV })
  );

  const srv = await startTestServer(app);
  try {
    // 1. New customer with interval: 'year' + UTM attribution -> tax_id_collection enabled, NO customer_update
    const oversizedCampaign = `launch_${'x'.repeat(200)}\n\r\tinjected`;
    const res1 = await fetch(`${srv.baseUrl}/api/billing/checkout`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer jwt_new_user',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        planId: 'pro',
        interval: 'year',
        utm_source: 'instagram\nreel',
        utm_medium: 'paid_social',
        utm_campaign: oversizedCampaign,
        utm_content: 'hook_v2',
        in_app_browser: true,
        ignored_key: 'should_not_appear',
      }),
    });
    assert.equal(res1.status, 200);
    assert.equal(capturedParams.length, 1);
    const p1 = capturedParams[0];
    assert.equal(p1.line_items?.[0]?.price, 'price_v2_pro_yearly');
    assert.equal(p1.allow_promotion_codes, true);
    assert.deepEqual(p1.tax_id_collection, { enabled: true });
    assert.equal(p1.customer, undefined);
    assert.equal(p1.customer_email, 'newcreator@youtumax.com');
    assert.equal(p1.customer_update, undefined);
    assert.equal(p1.metadata?.planId, 'pro');
    assert.equal(p1.metadata?.billingInterval, 'yearly');
    assert.equal(p1.metadata?.utm_source, 'instagram reel');
    assert.equal(p1.metadata?.utm_medium, 'paid_social');
    assert.equal(String(p1.metadata?.utm_campaign || '').length, 120);
    assert.equal(p1.metadata?.utm_content, 'hook_v2');
    assert.equal(p1.metadata?.in_app_browser, 'true');
    assert.equal(p1.metadata?.ignored_key, undefined);
    assert.equal(p1.subscription_data?.metadata?.utm_source, 'instagram reel');
    assert.equal(p1.subscription_data?.metadata?.planId, 'pro');
    assert.equal(p1.subscription_data?.metadata?.billingInterval, 'yearly');

    // 2. Existing Stripe customer -> MUST pass customer_update: { name: 'auto', address: 'auto' } with tax_id_collection
    const res2 = await fetch(`${srv.baseUrl}/api/billing/checkout`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer jwt_existing_cus',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ planId: 'studio', interval: 'month' }),
    });
    assert.equal(res2.status, 200);
    assert.equal(capturedParams.length, 2);
    const p2 = capturedParams[1];
    assert.equal(p2.customer, 'cus_existing_eu_b2b');
    assert.equal(p2.allow_promotion_codes, true);
    assert.deepEqual(p2.tax_id_collection, { enabled: true });
    assert.deepEqual(p2.customer_update, { name: 'auto', address: 'auto' });
    assert.equal(p2.line_items?.[0]?.price, 'price_v2_studio_monthly');

    // 3. Reject tampered client prices (amount / priceCents / priceId / credits) with 400 BEFORE calling Stripe
    for (const tamperedBody of [
      { planId: 'pro', interval: 'month', amount: 1 },
      { planId: 'pro', interval: 'month', priceCents: 100 },
      { kind: 'subscription', lookupKey: 'starter_monthly', priceId: 'price_hacked_1eur' },
      { planId: 'starter', interval: 'year', credits: 99999 },
    ]) {
      const badRes = await fetch(`${srv.baseUrl}/api/billing/checkout`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer jwt_new_user',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(tamperedBody),
      });
      assert.equal(badRes.status, 400);
      const badJson = (await badRes.json()) as { code?: string };
      assert.equal(badJson.code, 'INVALID_CHECKOUT_PARAMETERS');
    }
    assert.equal(capturedParams.length, 2, 'Tampered requests must never invoke Stripe');

    // 4. Missing yearly Price ID returns typed 503 STRIPE_PRICE_NOT_CONFIGURED (never 500)
    const missingRes = await fetch(`${srv.baseUrl}/api/billing-missing/checkout`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer jwt_new_user',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ planId: 'pro', interval: 'year' }),
    });
    assert.equal(missingRes.status, 503);
    const missingJson = (await missingRes.json()) as {
      code?: string;
      lookupKey?: string;
      interval?: string;
    };
    assert.equal(missingJson.code, 'STRIPE_PRICE_NOT_CONFIGURED');
    assert.equal(missingJson.lookupKey, 'pro_yearly');
    assert.equal(missingJson.interval, 'year');

    // 5. Legacy monthly fallback succeeds cleanly on interval: 'month'
    const legacyMonthlyRes = await fetch(`${srv.baseUrl}/api/billing-missing/checkout`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer jwt_new_user',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ planId: 'starter', interval: 'month' }),
    });
    assert.equal(legacyMonthlyRes.status, 200);
    assert.equal(capturedParams[capturedParams.length - 1].line_items?.[0]?.price, 'price_legacy_starter_m');

    // Pure helper sanity check
    const sanitized = sanitizeCheckoutAttribution({
      attribution: { utm_source: '  tiktok\x00 ', in_app_browser: 'Instagram 320.0' },
    });
    assert.deepEqual(sanitized, {
      utm_source: 'tiktok',
      in_app_browser: 'Instagram 320.0',
    });
  } finally {
    setSupabaseTokenVerifierForTests(null);
    await srv.close();
  }
});

test('Webhooks grant exact V2 credits, deduplicate invoice.paid + invoice.payment_succeeded, and yearly subscribers receive idempotent monthly refreshes', async () => {
  const store = new InMemoryCreditStore();
  let currentNow = new Date('2026-01-15T12:00:00.000Z');
  const periodEnd2027 = new Date('2027-01-15T12:00:00.000Z');

  const mockSubs: Record<string, Stripe.Subscription> = {
    sub_yearly_pro_v2: {
      id: 'sub_yearly_pro_v2',
      object: 'subscription',
      status: 'active',
      customer: 'cus_yearly_v2',
      metadata: {
        userId: 'creator_yearly_v2',
        planId: 'pro',
        planTier: 'pro',
        lookupKey: 'pro_yearly',
      },
      items: {
        object: 'list',
        data: [
          {
            id: 'si_v2_1',
            current_period_end: Math.floor(periodEnd2027.getTime() / 1000),
            price: {
              id: 'price_v2_pro_yearly',
              lookup_key: 'pro_yearly',
              recurring: { interval: 'year' },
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
        create: async () => ({ id: 'cs_unused', url: 'https://checkout.stripe.com/unused' }),
      },
    },
    billingPortal: {
      sessions: {
        create: async () => ({ id: 'bps_unused', url: 'https://billing.stripe.com/unused' }),
      },
    },
    subscriptions: {
      retrieve: async (id) => {
        const sub = mockSubs[id];
        if (!sub) throw new Error(`Missing mock sub ${id}`);
        return sub;
      },
    },
    webhooks: {
      constructEvent: (payload, sig, secret) =>
        realStripeWebhooks.constructEvent(payload, sig, secret),
    },
  };

  const app = express();
  app.post(
    '/api/billing/webhook',
    express.raw({ type: 'application/json' }),
    createStripeWebhookHandler({
      stripeClient: mockStripe,
      store,
      env: V2_ENV,
      now: () => currentNow,
    })
  );

  const srv = await startTestServer(app);
  try {
    const postEvent = async (event: Record<string, unknown>) => {
      const signed = makeSignedStripeWebhook(event, V2_ENV.STRIPE_WEBHOOK_SECRET!);
      return fetch(`${srv.baseUrl}/api/billing/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Stripe-Signature': signed.signature,
        },
        body: signed.payload,
      });
    };

    // 1. checkout.session.completed links customer & initializes 180 monthly credits
    const checkoutRes = await postEvent({
      id: 'evt_v2_checkout_1',
      object: 'event',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_v2_yearly_1',
          object: 'checkout.session',
          mode: 'subscription',
          customer: 'cus_yearly_v2',
          subscription: 'sub_yearly_pro_v2',
          client_reference_id: 'creator_yearly_v2',
          metadata: { userId: 'creator_yearly_v2', kind: 'subscription', lookupKey: 'pro_yearly' },
        },
      },
    });
    assert.equal(checkoutRes.status, 200);

    // 2. invoice.paid grants 180 cr & sets nextCreditResetAt to Feb 15, 2026
    const paidRes = await postEvent({
      id: 'evt_v2_inv_paid_1',
      object: 'event',
      type: 'invoice.paid',
      data: {
        object: {
          id: 'in_v2_yearly_1',
          object: 'invoice',
          customer: 'cus_yearly_v2',
          amount_paid: 38400,
          currency: 'eur',
          parent: {
            subscription_details: {
              subscription: 'sub_yearly_pro_v2',
              metadata: { userId: 'creator_yearly_v2' },
            },
          },
        },
      },
    });
    assert.equal(paidRes.status, 200);

    let wallet = await getUserWallet({ userId: 'creator_yearly_v2', store, now: currentNow });
    assert.equal(wallet.planTier, 'pro');
    assert.equal(wallet.billingInterval, 'yearly');
    assert.equal(wallet.monthlyCredits, 180);
    assert.equal(wallet.monthlyCreditCap, 180);
    assert.equal(wallet.nextCreditResetAt, '2026-02-15T12:00:00.000Z');

    // Spend 140 monthly credits during Month 1 -> 40 left
    await store.reserveCredits({
      userId: 'creator_yearly_v2',
      actionKey: 'script_generate',
      requiredCredits: 140,
      now: new Date('2026-01-20T12:00:00.000Z'),
    });

    // 3. Stripe delivers invoice.payment_succeeded for the SAME invoice id (different event.id) -> MUST NOT double-grant or overwrite spent credits!
    const dupSucceededRes = await postEvent({
      id: 'evt_v2_inv_succeeded_dup_1',
      object: 'event',
      type: 'invoice.payment_succeeded',
      data: {
        object: {
          id: 'in_v2_yearly_1',
          object: 'invoice',
          customer: 'cus_yearly_v2',
          amount_paid: 38400,
          currency: 'eur',
          parent: {
            subscription_details: {
              subscription: 'sub_yearly_pro_v2',
              metadata: { userId: 'creator_yearly_v2' },
            },
          },
        },
      },
    });
    assert.equal(dupSucceededRes.status, 200);

    wallet = await getUserWallet({
      userId: 'creator_yearly_v2',
      store,
      now: new Date('2026-01-21T12:00:00.000Z'),
    });
    assert.equal(
      wallet.monthlyCredits,
      40,
      'Duplicate invoice.payment_succeeded for same invoice.id must NOT reset or double-grant credits'
    );

    // 4. Month 2 (Feb 16, 2026): No Stripe invoice fires for yearly plan -> lazy monthly refresh refills to 180 cr!
    const feb16 = new Date('2026-02-16T09:00:00.000Z');
    const month2Wallet = await getUserWallet({ userId: 'creator_yearly_v2', store, now: feb16 });
    assert.equal(month2Wallet.monthlyCredits, 180);
    assert.equal(month2Wallet.nextCreditResetAt, '2026-03-15T12:00:00.000Z');

    // Re-reading immediately after spending 25 cr in Month 2 does NOT double-refill
    await store.reserveCredits({
      userId: 'creator_yearly_v2',
      actionKey: 'script_generate',
      requiredCredits: 25,
      now: new Date('2026-02-16T10:00:00.000Z'),
    });
    const month2Recheck = await getUserWallet({
      userId: 'creator_yearly_v2',
      store,
      now: new Date('2026-02-17T10:00:00.000Z'),
    });
    assert.equal(month2Recheck.monthlyCredits, 155);

    const resetEventsAfterMonth2 = (await store.listRecentLedgerEvents('creator_yearly_v2', 20)).filter(
      (ev) => ev.actionKey === 'monthly_credit_reset'
    );
    assert.equal(resetEventsAfterMonth2.length, 1, 'Exactly one lazy reset event for Month 2');

    // 5. customer.subscription.updated switches Creator Pro -> Studio (600 cr/mo)
    mockSubs.sub_yearly_pro_v2 = {
      ...mockSubs.sub_yearly_pro_v2,
      metadata: { userId: 'creator_yearly_v2', planId: 'studio', lookupKey: 'studio_yearly' },
      items: {
        object: 'list',
        data: [
          {
            id: 'si_v2_1',
            current_period_end: Math.floor(periodEnd2027.getTime() / 1000),
            price: {
              id: 'price_v2_studio_yearly',
              lookup_key: 'studio_yearly',
              recurring: { interval: 'year' },
              product: { id: 'prod_studio', metadata: { plan_tier: 'studio' } },
            },
          },
        ],
      },
    } as unknown as Stripe.Subscription;

    currentNow = new Date('2026-02-18T10:00:00.000Z');
    const upgradeRes = await postEvent({
      id: 'evt_v2_sub_updated_studio',
      object: 'event',
      type: 'customer.subscription.updated',
      data: { object: mockSubs.sub_yearly_pro_v2 },
    });
    assert.equal(upgradeRes.status, 200);

    const afterUpgrade = await getUserWallet({ userId: 'creator_yearly_v2', store, now: currentNow });
    assert.equal(afterUpgrade.planTier, 'studio');
    assert.equal(afterUpgrade.billingInterval, 'yearly');
    assert.equal(afterUpgrade.monthlyCreditCap, 600);
    // 155 remaining + (600 - 180) upgrade delta = 575
    assert.equal(afterUpgrade.monthlyCredits, 575);
  } finally {
    await srv.close();
  }
});
