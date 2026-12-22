import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  FEATURE_ROTATION_INTERVAL_MS,
  LANDING_FEATURES,
  LANDING_HERO_HEADLINE,
  LANDING_HERO_SUBHEADLINE,
  countWords,
} from './landingMinimalModel.ts';
import {
  ATTRIBUTION_STORAGE_KEY,
  ATTRIBUTION_TTL_MS,
  LEGACY_SELECTED_PLAN_STORAGE_KEY,
  PENDING_CHECKOUT_TTL_MS,
  PENDING_CHECKOUT_V1_STORAGE_KEY,
  appendPlanToStandaloneAuthUrl,
  captureLandingAttribution,
  consumePendingCheckoutPlan,
  detectInAppBrowser,
  peekPendingCheckoutPlan,
  readStoredLandingAttribution,
  savePendingCheckoutPlanV1,
  type MinimalStorageLike,
} from './landingCheckoutHandoff.ts';
import {
  PUBLIC_PAID_PLAN_ORDER,
  PUBLIC_PLANS,
  formatEurCents,
} from './publicPricingCatalog.ts';
import { purgeUserLocalDataKeys } from '../lib/googleAuthUtils.ts';

const ROOT_DIR = path.resolve(import.meta.dirname, '../..');

function createMockStorage(): MinimalStorageLike & {
  length: number;
  key: (index: number) => string | null;
  dump: () => Record<string, string>;
} {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key: (idx) => Array.from(map.keys())[idx] ?? null,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
    dump: () => Object.fromEntries(map.entries()),
  };
}

test('Sprint LP-1 hero & 5-pill showcase copy meet strict word-count and cadence limits', () => {
  assert.equal(LANDING_HERO_HEADLINE, 'Stop guessing what goes viral on Reels.');
  assert.ok(countWords(LANDING_HERO_HEADLINE) <= 10);
  assert.ok(countWords(LANDING_HERO_SUBHEADLINE) <= 15);
  assert.equal(FEATURE_ROTATION_INTERVAL_MS, 6500);

  assert.deepEqual(
    LANDING_FEATURES.map((f) => f.pillLabel),
    ['1. Explore', '2. AI Coach', '3. Script', '4. Shot List', '5. Insights']
  );

  for (const feature of LANDING_FEATURES) {
    const words = countWords(feature.caption);
    assert.ok(
      words > 0 && words <= 5,
      `Caption "${feature.caption}" for ${feature.pillLabel} must be <= 5 words (got ${words})`
    );
  }
});

test('LandingPage.tsx and FeatureSplitCarousel.tsx have zero banned buzzwords, fake ratings, amber hex, rollover claims, or heavy imports', () => {
  const files = [
    'src/components/landing/LandingPage.tsx',
    'src/components/landing/FeatureSplitCarousel.tsx',
    'src/utils/landingMinimalModel.ts',
    'src/utils/landingCheckoutHandoff.ts',
  ];

  const banned: Array<[RegExp, string]> = [
    [/\bunlock(?:s|ed|ing)?\b/i, 'banned word unlock'],
    [/\bseamless\b/i, 'banned word seamless'],
    [/\bsupercharge\b/i, 'banned word supercharge'],
    [/\belevate\b/i, 'banned word elevate'],
    [/\bunleash\b/i, 'banned word unleash'],
    [/\b10x\b/i, 'banned word 10x'],
    [/\bgame-?changer\b/i, 'banned word game-changer'],
    [/7-day free trial/i, 'banned 7-day free trial'],
    [/\$\d/, 'USD price symbol'],
    [/#E89D3C/i, 'legacy amber hex #E89D3C'],
    [/<canvas\b/i, 'heavy canvas element'],
    [/framer-motion|from ['"]motion/i, 'motion/framer-motion import'],
    [/credit rollover/i, 'unshipped credit rollover claim'],
    [/★|4\.\d\s*\/\s*5|5\.0\s*\/\s*5|trusted by \d/i, 'fabricated star rating or user count'],
    [/overflow-x-hidden/, 'overflow-x-hidden breaks sticky positioning'],
  ];

  for (const relPath of files) {
    const src = fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
    for (const [pattern, label] of banned) {
      assert.doesNotMatch(src, pattern, `${relPath} must not contain ${label}`);
    }
  }

  const landingSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'src/components/landing/LandingPage.tsx'),
    'utf8'
  );
  assert.match(landingSrc, /overflow-x-clip/, 'LandingPage root must use overflow-x-clip');
  assert.match(landingSrc, /min-h-\[100dvh\]/, 'LandingPage root must use min-h-[100dvh]');
  assert.match(
    landingSrc,
    /order-first md:order-none/,
    'Creator Pro card must render first on mobile via order-first md:order-none'
  );
  assert.match(landingSrc, /\/impressum/, 'Impressum route link must exist');
  assert.match(landingSrc, /\/privacy/, 'Privacy route link must exist');
  assert.match(landingSrc, /\/terms/, 'Terms route link must exist');
  assert.doesNotMatch(
    landingSrc,
    /from ['"]\.\.\/\.\.\/App['"]|from ['"]\.\.\/layout\/WorkspaceShell['"]/,
    'LandingPage must never statically import App or WorkspaceShell'
  );
});

test('landingCheckoutHandoff persists, consumes once (no Back-button loop), enforces TTL, captures first-touch UTM, and survives signed-out cleanup', () => {
  const local = createMockStorage();
  const session = createMockStorage();
  const t0 = 1_750_000_000_000;

  // 1. In-app browser detection
  assert.equal(detectInAppBrowser('Mozilla/5.0 Instagram 320.0.0.0'), true);
  assert.equal(detectInAppBrowser('Mozilla/5.0 BytedanceWebview TikTok'), true);
  assert.equal(detectInAppBrowser('Mozilla/5.0 FBAN/FBIOS'), true);
  assert.equal(detectInAppBrowser('Mozilla/5.0 Chrome/131.0.0.0 Safari/537.36'), false);

  // 2. First-touch UTM capture + immutability + 30d expiry
  const first = captureLandingAttribution({
    search: '?utm_source=instagram&utm_medium=reel&utm_campaign=lp1&utm_content=hook_a',
    userAgent: 'Mozilla/5.0 Instagram 320.0',
    storage: local,
    nowMs: t0,
  });
  assert.equal(first?.utm_source, 'instagram');
  assert.equal(first?.in_app_browser, 'instagram');
  assert.ok(local.getItem(ATTRIBUTION_STORAGE_KEY));

  // Second visit with different UTM must NOT overwrite non-expired first touch
  const second = captureLandingAttribution({
    search: '?utm_source=google&utm_medium=cpc',
    userAgent: 'Chrome/131',
    storage: local,
    nowMs: t0 + 1000,
  });
  assert.equal(second?.utm_source, 'instagram');
  assert.deepEqual(readStoredLandingAttribution({ storage: local, nowMs: t0 + 5000 }), {
    utm_source: 'instagram',
    utm_medium: 'reel',
    utm_campaign: 'lp1',
    utm_content: 'hook_a',
    in_app_browser: 'instagram',
  });

  // Native browser with UTM records in_app_browser: 'false'
  const nativeStore = createMockStorage();
  const nativeRec = captureLandingAttribution({
    search: '?utm_source=youtube&utm_medium=desc',
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X) AppleWebKit/605.1.15 Safari/605.1.15',
    storage: nativeStore,
    nowMs: t0,
  });
  assert.equal(nativeRec?.in_app_browser, 'false');

  // Expired after 30 days
  assert.deepEqual(
    readStoredLandingAttribution({ storage: local, nowMs: t0 + ATTRIBUTION_TTL_MS + 1000 }),
    {}
  );

  // 3. Pending checkout plan save + mirror + single-shot consume
  savePendingCheckoutPlanV1(
    { planId: 'pro', interval: 'year' },
    { localStorage: local, sessionStorage: session, nowMs: t0 }
  );
  assert.ok(local.getItem(PENDING_CHECKOUT_V1_STORAGE_KEY));
  assert.ok(session.getItem(LEGACY_SELECTED_PLAN_STORAGE_KEY));

  // Signed-out localStorage purge with preserveSupabaseAuth: true MUST preserve checkout & attribution keys
  local.setItem('youtumax_workspace_draft', 'should_purge');
  local.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify({ utm_source: 'ig', capturedAt: t0 }));
  const removed = purgeUserLocalDataKeys(local, { preserveSupabaseAuth: true });
  assert.equal(removed.includes('youtumax_workspace_draft'), true);
  assert.equal(removed.includes(PENDING_CHECKOUT_V1_STORAGE_KEY), false);
  assert.equal(removed.includes(ATTRIBUTION_STORAGE_KEY), false);
  assert.ok(local.getItem(PENDING_CHECKOUT_V1_STORAGE_KEY));

  // Peek does not clear
  const peeked = peekPendingCheckoutPlan({ localStorage: local, sessionStorage: session, nowMs: t0 + 5000 });
  assert.equal(peeked?.planId, 'pro');
  assert.equal(peeked?.interval, 'year');

  // Consume returns once and clears immediately so Back button never loops
  const consumed = consumePendingCheckoutPlan({
    localStorage: local,
    sessionStorage: session,
    nowMs: t0 + 10_000,
  });
  assert.equal(consumed?.planId, 'pro');
  assert.equal(consumed?.interval, 'year');
  assert.equal(local.getItem(PENDING_CHECKOUT_V1_STORAGE_KEY), null);
  assert.equal(
    consumePendingCheckoutPlan({ localStorage: local, sessionStorage: session, nowMs: t0 + 11_000 }),
    null
  );

  // 4. TTL expiration (30 minutes)
  savePendingCheckoutPlanV1(
    { planId: 'studio', interval: 'month' },
    { localStorage: local, sessionStorage: session, nowMs: t0 }
  );
  assert.equal(
    consumePendingCheckoutPlan({
      localStorage: local,
      sessionStorage: session,
      nowMs: t0 + PENDING_CHECKOUT_TTL_MS + 1,
    }),
    null
  );
  assert.equal(local.getItem(PENDING_CHECKOUT_V1_STORAGE_KEY), null);

  // 5. Standalone Google OAuth URL preserves plan & interval across tabs
  const standalone = appendPlanToStandaloneAuthUrl(
    'https://youtumax.com/?ytm_google_auth=signin',
    { planId: 'pro', interval: 'year' }
  );
  const parsedUrl = new URL(standalone);
  assert.equal(parsedUrl.searchParams.get('ytm_google_auth'), 'signin');
  assert.equal(parsedUrl.searchParams.get('plan'), 'pro');
  assert.equal(parsedUrl.searchParams.get('interval'), 'year');
});

test('Yearly and Monthly EUR pricing cards align 1-to-1 with publicPricingCatalog.ts', () => {
  assert.deepEqual(PUBLIC_PAID_PLAN_ORDER, ['starter', 'pro', 'studio']);

  assert.equal(formatEurCents(PUBLIC_PLANS.starter.monthlyPriceCents, { trimWholeEuros: true }), '€19');
  assert.equal(
    formatEurCents(PUBLIC_PLANS.starter.yearlyEffectiveMonthlyCents, { trimWholeEuros: true }),
    '€15'
  );
  assert.equal(PUBLIC_PLANS.starter.yearlySavingsEur, 48);
  assert.equal(PUBLIC_PLANS.starter.monthlyCredits, 50);

  assert.equal(formatEurCents(PUBLIC_PLANS.pro.monthlyPriceCents, { trimWholeEuros: true }), '€39');
  assert.equal(
    formatEurCents(PUBLIC_PLANS.pro.yearlyEffectiveMonthlyCents, { trimWholeEuros: true }),
    '€32'
  );
  assert.equal(PUBLIC_PLANS.pro.yearlySavingsEur, 84);
  assert.equal(PUBLIC_PLANS.pro.monthlyCredits, 180);

  assert.equal(formatEurCents(PUBLIC_PLANS.studio.monthlyPriceCents, { trimWholeEuros: true }), '€89');
  assert.equal(
    formatEurCents(PUBLIC_PLANS.studio.yearlyEffectiveMonthlyCents, { trimWholeEuros: true }),
    '€74'
  );
  assert.equal(PUBLIC_PLANS.studio.yearlySavingsEur, 180);
  assert.equal(PUBLIC_PLANS.studio.monthlyCredits, 600);
});
