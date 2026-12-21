import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  BILLING_EVENT_NAME,
  formatAdminMarginDisplay,
  getRecommendedNextTier,
  resolveUpgradeSheetDefaultTab,
  subscribeBillingEvents,
  syncCreditsFromResponse,
  type BillingClientEvent,
} from './billingEvents.ts';

function installMinimalWindowBus() {
  const listeners = new Map<string, Set<(event: any) => void>>();
  const prevWindow = (globalThis as any).window;
  const prevCustomEvent = (globalThis as any).CustomEvent;

  class PolyfillCustomEvent<T = unknown> {
    type: string;
    detail: T;
    constructor(type: string, init?: { detail?: T }) {
      this.type = type;
      this.detail = init?.detail as T;
    }
  }

  (globalThis as any).CustomEvent = PolyfillCustomEvent;
  (globalThis as any).window = {
    addEventListener(type: string, listener: (event: any) => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    removeEventListener(type: string, listener: (event: any) => void) {
      listeners.get(type)?.delete(listener);
    },
    dispatchEvent(event: { type: string; detail?: unknown }) {
      for (const fn of listeners.get(event.type) ?? []) {
        fn(event);
      }
      return true;
    },
  };

  return () => {
    (globalThis as any).window = prevWindow;
    (globalThis as any).CustomEvent = prevCustomEvent;
  };
}

test('syncCreditsFromResponse emits 0ms headers_sync from X-Credits-Remaining without consuming body', async () => {
  const restore = installMinimalWindowBus();
  const received: BillingClientEvent[] = [];
  const unsub = subscribeBillingEvents((detail) => received.push(detail));

  try {
    const response = new Response(JSON.stringify({ ok: true, script: 'hello' }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'X-Credits-Remaining': '142',
        'X-Credits-Deducted': '5',
        'X-Plan-Tier': 'starter',
      },
    });

    await syncCreditsFromResponse(response);

    assert.equal(received.length, 1);
    assert.deepEqual(received[0], {
      type: 'headers_sync',
      remainingCredits: 142,
      deductedCredits: 5,
      planTier: 'starter',
    });

    // Body MUST remain unread for the calling component
    assert.equal(response.bodyUsed, false);
    const parsed = (await response.json()) as { ok: boolean; script: string };
    assert.equal(parsed.ok, true);
    assert.equal(parsed.script, 'hello');
  } finally {
    unsub();
    restore();
  }
});

test('syncCreditsFromResponse parses HTTP 402 INSUFFICIENT_CREDITS without consuming body', async () => {
  const restore = installMinimalWindowBus();
  const received: BillingClientEvent[] = [];
  const unsub = subscribeBillingEvents((detail) => received.push(detail));

  try {
    const response = new Response(
      JSON.stringify({
        code: 'INSUFFICIENT_CREDITS',
        actionKey: 'script_generate',
        requiredCredits: 5,
        remainingCredits: 2,
        planTier: 'pro',
        nextResetAt: '2026-12-31T00:00:00.000Z',
        error: 'Not enough credits.',
      }),
      {
        status: 402,
        headers: { 'Content-Type': 'application/json' },
      }
    );

    await syncCreditsFromResponse(response);

    assert.equal(received.length, 1);
    assert.equal(received[0].type, 'insufficient_credits');
    if (received[0].type === 'insufficient_credits') {
      assert.equal(received[0].actionKey, 'script_generate');
      assert.equal(received[0].requiredCredits, 5);
      assert.equal(received[0].remainingCredits, 2);
      assert.equal(received[0].planTier, 'pro');
      assert.equal(received[0].nextResetAt, '2026-12-31T00:00:00.000Z');
    }

    // Calling component can still read JSON error cleanly to clear spinners
    assert.equal(response.bodyUsed, false);
    const body = (await response.json()) as { code: string };
    assert.equal(body.code, 'INSUFFICIENT_CREDITS');
  } finally {
    unsub();
    restore();
  }
});

test('syncCreditsFromResponse parses HTTP 403 PLAN_UPGRADE_REQUIRED and emits plan_upgrade_required', async () => {
  const restore = installMinimalWindowBus();
  const received: BillingClientEvent[] = [];
  const unsub = subscribeBillingEvents((detail) => received.push(detail));

  try {
    const response = new Response(
      JSON.stringify({
        code: 'PLAN_UPGRADE_REQUIRED',
        feature: 'radar_manual_pull',
        requiredPlan: 'starter',
        message: 'Upgrade to Starter to pull live fresh niche waves.',
      }),
      {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      }
    );

    await syncCreditsFromResponse(response);

    assert.equal(received.length, 1);
    assert.equal(received[0].type, 'plan_upgrade_required');
    if (received[0].type === 'plan_upgrade_required') {
      assert.equal(received[0].feature, 'radar_manual_pull');
      assert.equal(received[0].requiredPlan, 'starter');
      assert.match(received[0].message, /Starter/i);
    }
    assert.equal(response.bodyUsed, false);
  } finally {
    unsub();
    restore();
  }
});

test('resolveUpgradeSheetDefaultTab chooses Top-Up for paid 402 and Upgrade for free or 403', () => {
  assert.equal(
    resolveUpgradeSheetDefaultTab(
      {
        type: 'insufficient_credits',
        actionKey: 'script_generate',
        requiredCredits: 5,
        remainingCredits: 1,
        planTier: 'pro',
        nextResetAt: null,
      },
      'pro',
      'active'
    ),
    'topup'
  );
  assert.equal(
    resolveUpgradeSheetDefaultTab(
      {
        type: 'insufficient_credits',
        actionKey: 'brain_turn',
        requiredCredits: 3,
        remainingCredits: 0,
        planTier: 'starter',
        nextResetAt: null,
      },
      'starter',
      'active'
    ),
    'topup'
  );
  assert.equal(
    resolveUpgradeSheetDefaultTab(
      {
        type: 'insufficient_credits',
        actionKey: 'script_generate',
        requiredCredits: 5,
        remainingCredits: 0,
        planTier: 'free',
        nextResetAt: null,
      },
      'free',
      'none'
    ),
    'upgrade'
  );
  assert.equal(
    resolveUpgradeSheetDefaultTab(
      {
        type: 'plan_upgrade_required',
        feature: 'radar_manual_pull',
        requiredPlan: 'starter',
        message: 'Upgrade required',
      },
      'free',
      'none'
    ),
    'upgrade'
  );
  assert.equal(
    resolveUpgradeSheetDefaultTab(
      {
        type: 'plan_upgrade_required',
        feature: 'visual_image_2k',
        requiredPlan: 'starter',
        message: 'Upgrade required',
      },
      'starter',
      'active'
    ),
    'upgrade'
  );
  assert.equal(getRecommendedNextTier('free'), 'starter');
  assert.equal(getRecommendedNextTier('starter'), 'pro');
  assert.equal(getRecommendedNextTier('pro'), 'studio');
  assert.equal(getRecommendedNextTier('studio'), 'studio');
});

test('formatAdminMarginDisplay handles zero-revenue, zero-cost, and NaN/Infinity safely', () => {
  const zeroState = formatAdminMarginDisplay({
    estimatedActiveMrrEur: 0,
    totalEstimatedApiCostEur: 0,
    totalEstimatedApiCostUsd: 0,
    estimatedStripeFeesEur: 0,
    liveGrossMarginPct: 0,
  });
  assert.equal(zeroState.grossMarginLabel, '—');
  assert.equal(zeroState.grossMarginTone, 'neutral');
  assert.equal(zeroState.hasRevenue, false);
  assert.equal(zeroState.isEmptySpend, true);
  assert.equal(zeroState.mrrLabel, '€0.00');
  assert.equal(zeroState.apiCostEurLabel, '€0.00');

  const nanState = formatAdminMarginDisplay({
    estimatedActiveMrrEur: Number.NaN,
    totalEstimatedApiCostEur: Number.POSITIVE_INFINITY,
    totalEstimatedApiCostUsd: Number.NaN,
    estimatedStripeFeesEur: Number.NaN,
    liveGrossMarginPct: Number.NaN,
  });
  assert.equal(nanState.grossMarginLabel, '—');
  assert.equal(nanState.grossMarginTone, 'neutral');
  assert.ok(!nanState.grossMarginLabel.includes('NaN'));
  assert.ok(!nanState.mrrLabel.includes('NaN'));
  assert.ok(!nanState.apiCostEurLabel.includes('Infinity'));

  const healthy = formatAdminMarginDisplay({
    estimatedActiveMrrEur: 499.9,
    totalEstimatedApiCostEur: 85.2,
    totalEstimatedApiCostUsd: 90.9,
    estimatedStripeFeesEur: 16.5,
    liveGrossMarginPct: 79.4,
  });
  assert.equal(healthy.grossMarginLabel, '79.4%');
  assert.equal(healthy.grossMarginTone, 'emerald');
  assert.equal(healthy.hasRevenue, true);

  const caution = formatAdminMarginDisplay({
    estimatedActiveMrrEur: 100,
    totalEstimatedApiCostEur: 60,
    liveGrossMarginPct: 35.2,
  });
  assert.equal(caution.grossMarginLabel, '35.2%');
  assert.equal(caution.grossMarginTone, 'amber');

  const danger = formatAdminMarginDisplay({
    estimatedActiveMrrEur: 100,
    totalEstimatedApiCostEur: 80,
    liveGrossMarginPct: 16.5,
  });
  assert.equal(danger.grossMarginLabel, '16.5%');
  assert.equal(danger.grossMarginTone, 'rose');

  assert.equal(BILLING_EVENT_NAME, 'youtumax:billing-event');
});

test('AdminBillingTelemetryCard strictly refuses to render or fetch when isUnlimitedOwner is false', () => {
  const cardSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/AdminBillingTelemetryCard.tsx'),
    'utf8'
  );
  assert.match(cardSource, /if\s*\(\s*!wallet\.isUnlimitedOwner\s*\)\s*\{?\s*return\s+null/);
  assert.match(cardSource, /if\s*\(\s*!wallet\.isUnlimitedOwner\s*\)\s*return;/);
});

test('syncCreditsFromResponse syncs restored balance and refunded=true on 502 error responses', async () => {
  const restore = installMinimalWindowBus();
  const received: BillingClientEvent[] = [];
  const unsub = subscribeBillingEvents((detail) => received.push(detail));

  try {
    const response = new Response(
      JSON.stringify({
        ok: false,
        error: 'Could not generate 3 distinct script ideas.',
        refunded: true,
        refundNotice: 'No credits were charged.',
      }),
      {
        status: 502,
        headers: {
          'Content-Type': 'application/json',
          'X-Credits-Remaining': '30',
          'X-Credits-Deducted': '0',
          'X-Credits-Refunded': 'true',
          'X-Plan-Tier': 'free',
        },
      }
    );

    await syncCreditsFromResponse(response);

    assert.equal(received.length, 1);
    assert.deepEqual(received[0], {
      type: 'headers_sync',
      remainingCredits: 30,
      deductedCredits: 0,
      refunded: true,
      planTier: 'free',
    });
    assert.equal(response.bodyUsed, false);
  } finally {
    unsub();
    restore();
  }
});
