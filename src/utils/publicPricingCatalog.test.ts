import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  PLAN_CATALOG,
  TOPUP_PACK_CATALOG,
  TOOL_CREDIT_WEIGHTS,
} from '../../server/planCatalog.ts';
import {
  PUBLIC_ANTI_ANXIETY_GUARANTEES,
  PUBLIC_CREDIT_RECEIPT,
  PUBLIC_FREE_STARTER_CREDITS,
  PUBLIC_PAID_PLAN_ORDER,
  PUBLIC_PLANS,
  PUBLIC_PLAN_ORDER,
  PUBLIC_ROLLOVER_LABEL,
  PUBLIC_TOOL_CREDIT_COSTS,
  PUBLIC_TOPUP_PACKS,
  formatEurCents,
  getPublicPlanDisplayPrice,
  monthlyCredits,
  monthlyPriceEur,
  outputTranslation,
  rolloverLabel,
  yearlyMonthlyEquivalentEur,
  yearlySavingsEur,
  yearlyTotalEur,
} from './publicPricingCatalog.ts';
import {
  hasLocalSupabaseSessionHint,
  resolveInitialPublicRoute,
  resolveLegalPath,
} from './publicRouteResolver.ts';

const ROOT_DIR = path.resolve(import.meta.dirname, '../..');

test('public pricing catalog matches server/planCatalog.ts EUR prices, credits, and Brain V2 step caps 1-to-1', () => {
  assert.deepEqual(PUBLIC_PLAN_ORDER, ['free', 'starter', 'pro', 'studio']);
  assert.equal(PUBLIC_FREE_STARTER_CREDITS, PLAN_CATALOG.free.starterLifetimeCredits);

  for (const tier of PUBLIC_PLAN_ORDER) {
    const pub = PUBLIC_PLANS[tier];
    const srv = PLAN_CATALOG[tier];

    assert.equal(pub.tier, srv.tier);
    assert.equal(pub.name, srv.name);
    assert.equal(pub.monthlyPriceCents, srv.monthlyPriceCents);
    assert.equal(pub.yearlyPriceCents, srv.yearlyPriceCents);
    assert.equal(pub.yearlyEffectiveMonthlyCents, srv.yearlyEffectiveMonthlyCents);
    assert.equal(pub.monthlyCredits, srv.monthlyCredits);
    assert.equal(pub.starterLifetimeCredits, srv.starterLifetimeCredits);
    assert.equal(pub.brainMaxToolSteps, srv.brainMaxToolSteps);
  }

  // Exact formatted EUR strings & V2 typed helpers
  assert.deepEqual(PUBLIC_PAID_PLAN_ORDER, ['starter', 'pro', 'studio']);
  assert.equal(PUBLIC_PLANS.pro.name, 'Creator Pro');
  assert.equal(PUBLIC_ROLLOVER_LABEL, '1-month credit rollover');

  assert.equal(getPublicPlanDisplayPrice('free', 'monthly').primaryPrice, '€0');
  assert.equal(getPublicPlanDisplayPrice('starter', 'monthly').primaryPrice, '€19');
  assert.equal(getPublicPlanDisplayPrice('starter', 'yearly').primaryPrice, '€15');
  assert.equal(getPublicPlanDisplayPrice('starter', 'yearly').savingsLabel, 'Save €48/yr');
  assert.equal(getPublicPlanDisplayPrice('pro', 'monthly').primaryPrice, '€39');
  assert.equal(getPublicPlanDisplayPrice('pro', 'yearly').primaryPrice, '€32');
  assert.equal(getPublicPlanDisplayPrice('pro', 'yearly').savingsLabel, 'Save €84/yr');
  assert.equal(getPublicPlanDisplayPrice('studio', 'monthly').primaryPrice, '€89');
  assert.equal(getPublicPlanDisplayPrice('studio', 'yearly').primaryPrice, '€74');
  assert.equal(getPublicPlanDisplayPrice('studio', 'yearly').savingsLabel, 'Save €180/yr');

  assert.equal(monthlyPriceEur('starter'), 19);
  assert.equal(yearlyTotalEur('starter'), 180);
  assert.equal(yearlyMonthlyEquivalentEur('starter'), 15);
  assert.equal(yearlySavingsEur('starter'), 48);
  assert.equal(monthlyCredits('starter'), 50);
  assert.equal(outputTranslation('starter'), '10 full scripts/mo');
  assert.equal(rolloverLabel('starter'), '1-month credit rollover');

  assert.equal(monthlyPriceEur('pro'), 39);
  assert.equal(yearlyTotalEur('pro'), 384);
  assert.equal(yearlyMonthlyEquivalentEur('pro'), 32);
  assert.equal(yearlySavingsEur('pro'), 84);
  assert.equal(monthlyCredits('pro'), 180);
  assert.equal(outputTranslation('pro'), '36 full scripts/mo');
  assert.equal(rolloverLabel('pro'), '1-month credit rollover');

  assert.equal(monthlyPriceEur('studio'), 89);
  assert.equal(yearlyTotalEur('studio'), 888);
  assert.equal(yearlyMonthlyEquivalentEur('studio'), 74);
  assert.equal(yearlySavingsEur('studio'), 180);
  assert.equal(monthlyCredits('studio'), 600);
  assert.equal(outputTranslation('studio'), '120 full scripts/mo');
  assert.equal(rolloverLabel('studio'), '1-month credit rollover');

  assert.equal(formatEurCents(18000, { trimWholeEuros: true }), '€180');
  assert.equal(formatEurCents(38400, { trimWholeEuros: true }), '€384');
  assert.equal(formatEurCents(88800, { trimWholeEuros: true }), '€888');
  assert.equal(formatEurCents(699), '€6.99');
  assert.equal(formatEurCents(1499), '€14.99');
});

test('top-up packs and tool credit weights match server/planCatalog.ts exactly', () => {
  assert.equal(PUBLIC_TOPUP_PACKS.length, 2);
  for (const pack of PUBLIC_TOPUP_PACKS) {
    const srv = TOPUP_PACK_CATALOG[pack.lookupKey];
    assert.ok(srv, `missing server pack for ${pack.lookupKey}`);
    assert.equal(pack.credits, srv.credits);
    assert.equal(pack.unitAmountCents, srv.unitAmountCents);
  }

  assert.equal(PUBLIC_TOOL_CREDIT_COSTS.deepVisualBreakdown, TOOL_CREDIT_WEIGHTS.reel_deep_analyze);
  assert.equal(PUBLIC_TOOL_CREDIT_COSTS.expressAdapt, TOOL_CREDIT_WEIGHTS.script_generate);
  assert.equal(
    PUBLIC_TOOL_CREDIT_COSTS.expressAdaptWithBreakdownOffset,
    TOOL_CREDIT_WEIGHTS.script_generate - TOOL_CREDIT_WEIGHTS.reel_deep_analyze
  );
  assert.equal(PUBLIC_TOOL_CREDIT_COSTS.storyboardFrame, TOOL_CREDIT_WEIGHTS.storyboard_frame);
  assert.equal(PUBLIC_TOOL_CREDIT_COSTS.localVideoEditor, 0);
  assert.ok(PUBLIC_CREDIT_RECEIPT.some((row) => row.credits === TOOL_CREDIT_WEIGHTS.storyboard_frame));
  assert.equal(PUBLIC_ANTI_ANXIETY_GUARANTEES.length, 3);
});

test('public landing and auth copy contain zero USD prices, zero fake anchor prices, and zero 7-day trial promises', () => {
  const filesToAudit = [
    'src/utils/publicPricingCatalog.ts',
    'src/utils/landingProofData.ts',
    'src/components/landing/LandingPage.tsx',
    'src/components/landing/HeroFormatPreview.tsx',
    'src/components/landing/ChatGptVsDnaDiff.tsx',
    'src/components/landing/CreditOutputCalculator.tsx',
    'src/components/landing/AuthModal.tsx',
  ];

  const forbiddenPatterns: Array<[RegExp, string]> = [
    [/\$\d/, 'USD price'],
    [/7-day free trial/i, '7-day free trial promise'],
    [/14\.29|28\.59|71\.49/, 'fake crossed-out anchor price'],
    [/Zero feature gating/i, 'inaccurate zero feature gating claim'],
    [/#E89D3C/i, 'competing second gold accent #E89D3C'],
  ];

  for (const relPath of filesToAudit) {
    const content = fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
    for (const [pattern, label] of forbiddenPatterns) {
      assert.doesNotMatch(content, pattern, `${relPath} must not contain ${label}`);
    }
  }

  const authModalSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'src/components/landing/AuthModal.tsx'),
    'utf8'
  );
  assert.doesNotMatch(authModalSrc, /Continue as Guest/i);
  assert.match(authModalSrc, /public\.auth\.startFreeTitle[\s\S]{0,80}PUBLIC_FREE_STARTER_CREDITS/);
  const enPublicSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'src/i18n/locales/en/public.json'),
    'utf8'
  );
  assert.match(enPublicSrc, /"startFreeTitle":\s*"Start free with \{\{credits\}\} credits"/);
  assert.match(authModalSrc, /\/terms/);
  assert.match(authModalSrc, /\/privacy/);
});

test('index.html has valid SEO/OG/Twitter tags, canonical URL, favicon, and real 1200x630 OG PNG asset', () => {
  const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  assert.match(html, /<title>YouTuMax — Turn Viral Reels Into Shoot-Ready Scripts/);
  assert.doesNotMatch(html, /Daily Instagram Pulse|AI Growth & Content Operating System/);
  assert.match(html, /<link rel="canonical" href="https:\/\/youtumax\.com\/"\s*\/?>/);
  assert.match(html, /<link rel="icon" type="image\/svg\+xml" href="\/favicon\.svg"\s*\/?>/);
  assert.match(html, /property="og:image" content="https:\/\/youtumax\.com\/og-youtumax\.png"/);
  assert.match(html, /property="og:image:width" content="1200"/);
  assert.match(html, /property="og:image:height" content="630"/);
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
  assert.match(html, /name="twitter:image" content="https:\/\/youtumax\.com\/og-youtumax\.png"/);
  assert.doesNotMatch(html, /r2\.dev/);

  assert.equal(fs.existsSync(path.join(ROOT_DIR, 'public/favicon.svg')), true);

  const ogPath = path.join(ROOT_DIR, 'public/og-youtumax.png');
  assert.equal(fs.existsSync(ogPath), true, 'public/og-youtumax.png must exist');
  const buf = fs.readFileSync(ogPath);
  // PNG magic header + IHDR width (bytes 16..19) and height (bytes 20..23)
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  assert.equal(width, 1200);
  assert.equal(height, 630);
});

test('resolveInitialPublicRoute decouples anonymous landing and legal routes while preserving authenticated/OAuth/Stripe handoff', () => {
  assert.equal(resolveLegalPath('/impressum'), 'impressum');
  assert.equal(resolveLegalPath('/privacy/'), 'privacy');
  assert.equal(resolveLegalPath('/terms'), 'terms');
  assert.equal(resolveLegalPath('/withdraw'), 'withdraw');
  assert.equal(resolveLegalPath('/withdrawal/'), 'withdraw');
  assert.equal(resolveLegalPath('/'), null);

  // Anonymous visitor on / -> instant landing page (no App.tsx download)
  assert.equal(
    resolveInitialPublicRoute({
      pathname: '/',
      search: '',
      hash: '',
      hasSupabaseSession: false,
      hasGuestHint: false,
    }),
    'landing'
  );

  // Legal pages ALWAYS render legal route immediately even if logged in
  for (const legalPath of ['/impressum', '/privacy', '/terms'] as const) {
    assert.equal(
      resolveInitialPublicRoute({
        pathname: legalPath,
        search: '',
        hash: '',
        hasSupabaseSession: true,
        hasGuestHint: false,
      }),
      legalPath.slice(1)
    );
  }

  // Existing Supabase session -> boot straight into App.tsx
  assert.equal(
    resolveInitialPublicRoute({
      pathname: '/',
      search: '',
      hash: '',
      hasSupabaseSession: true,
      hasGuestHint: false,
    }),
    'app'
  );

  // OAuth callbacks, Stripe billing return, client review link -> boot App.tsx
  assert.equal(
    resolveInitialPublicRoute({
      pathname: '/',
      search: '?code=oauth_pkce_code',
      hash: '',
      hasSupabaseSession: false,
      hasGuestHint: false,
    }),
    'app'
  );
  assert.equal(
    resolveInitialPublicRoute({
      pathname: '/',
      search: '',
      hash: '#access_token=eyJ...&token_type=bearer',
      hasSupabaseSession: false,
      hasGuestHint: false,
    }),
    'app'
  );
  assert.equal(
    resolveInitialPublicRoute({
      pathname: '/',
      search: '?billing=success',
      hash: '',
      hasSupabaseSession: false,
      hasGuestHint: false,
    }),
    'app'
  );
  assert.equal(
    resolveInitialPublicRoute({
      pathname: '/',
      search: '?review=abc123',
      hash: '',
      hasSupabaseSession: false,
      hasGuestHint: false,
    }),
    'app'
  );

  // Supabase storage hint detection
  const store = new Map<string, string>([
    ['sb-projectref-auth-token', JSON.stringify({ access_token: 'jwt-123' })],
  ]);
  assert.equal(
    hasLocalSupabaseSessionHint(Array.from(store.keys()), (k) => store.get(k) ?? null),
    true
  );
  assert.equal(
    hasLocalSupabaseSessionHint(['sb-projectref-auth-token'], () => '{}'),
    false
  );
});

test('all 8 locales keep public.json and workspace.json pricing math in exact 5 cr/script (10/36/120) parity and localize visual timecodes', () => {
  const locales = ['en', 'de', 'ro', 'es', 'fr', 'it', 'pt', 'ru'] as const;
  const expectedStarter = Math.floor(PLAN_CATALOG.starter.monthlyCredits / TOOL_CREDIT_WEIGHTS.script_generate);
  const expectedPro = Math.floor(PLAN_CATALOG.pro.monthlyCredits / TOOL_CREDIT_WEIGHTS.script_generate);
  const expectedStudio = Math.floor(PLAN_CATALOG.studio.monthlyCredits / TOOL_CREDIT_WEIGHTS.script_generate);
  assert.equal(expectedStarter, 10);
  assert.equal(expectedPro, 36);
  assert.equal(expectedStudio, 120);

  for (const locale of locales) {
    const publicJson = JSON.parse(
      fs.readFileSync(path.join(ROOT_DIR, `src/i18n/locales/${locale}/public.json`), 'utf8')
    );
    const workspaceJson = JSON.parse(
      fs.readFileSync(path.join(ROOT_DIR, `src/i18n/locales/${locale}/workspace.json`), 'utf8')
    );

    const creditTranslation = String(publicJson?.public?.landing?.pricing?.creditTranslation ?? '');
    assert.match(creditTranslation, /\b5\b/, `${locale}/public.json creditTranslation must state 5 credits per full script`);
    assert.doesNotMatch(creditTranslation, /\b1\s+(credit|crédit|crédito|credito|Kredit|кредит)/i, `${locale}/public.json must not claim 1 credit = 1 full script`);

    const starterHint = String(publicJson?.public?.landing?.pricing?.plans?.starter?.outputHint ?? '');
    const proHint = String(publicJson?.public?.landing?.pricing?.plans?.pro?.outputHint ?? '');
    const studioHint = String(publicJson?.public?.landing?.pricing?.plans?.studio?.outputHint ?? '');
    assert.match(starterHint, /\b10\b/, `${locale}/public.json starter outputHint must be 10`);
    assert.match(proHint, /\b36\b/, `${locale}/public.json pro outputHint must be 36`);
    assert.match(studioHint, /\b120\b/, `${locale}/public.json studio outputHint must be 120`);
    assert.doesNotMatch(`${starterHint} ${proHint} ${studioHint}`, /~?(15|30|50|70|160|180)\b/);

    const visualPreview = publicJson?.public?.landing?.carousel?.previews?.visual ?? {};
    assert.ok(visualPreview.frame1Time, `${locale}/public.json missing visual.frame1Time`);
    assert.ok(visualPreview.frame2Time, `${locale}/public.json missing visual.frame2Time`);
    assert.ok(visualPreview.frame3Time, `${locale}/public.json missing visual.frame3Time`);

    const wsStarterH0 = String(workspaceJson?.planCatalog?.starter?.h0 ?? '');
    const wsProH0 = String(workspaceJson?.planCatalog?.pro?.h0 ?? '');
    const wsStudioH0 = String(workspaceJson?.planCatalog?.studio?.h0 ?? '');
    assert.match(wsStarterH0, /\b10\b/, `${locale}/workspace.json starter h0 must match 10 scripts`);
    assert.match(wsProH0, /\b36\b/, `${locale}/workspace.json pro h0 must match 36 scripts`);
    assert.match(wsStudioH0, /\b120\b/, `${locale}/workspace.json studio h0 must match 120 scripts`);
    assert.doesNotMatch(`${wsStarterH0} ${wsProH0} ${wsStudioH0}`, /~?(15|50|160)\s+(full|volle|Reels|полных)/i);

    if (locale === 'ru') {
      assert.equal(visualPreview.frame1Time, '0–3с');
      assert.equal(visualPreview.frame2Time, '3–12с');
      assert.equal(visualPreview.frame3Time, '12–28с');
      const proLeadIn = String(publicJson?.public?.landing?.pricing?.plans?.pro?.leadIn ?? '');
      const studioLeadIn = String(publicJson?.public?.landing?.pricing?.plans?.studio?.leadIn ?? '');
      assert.match(proLeadIn, /«Старт»/);
      assert.match(studioLeadIn, /Creator Pro/);
    }
  }
});
