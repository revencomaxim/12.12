import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import type { CreatorBrainContext } from './creatorBrain.ts';
import {
  recordGeminiCostInActiveContext,
  recordScrapeCreatorsCallInActiveContext,
} from './costTelemetry.ts';
import { createCreditMeterMiddleware } from './creditMeterMiddleware.ts';
import {
  InMemoryCreditStore,
  reserveCredits,
  resetRefundAbuseGuardForTests,
  settleCredits,
} from './creditsService.ts';
import { createGenerateFromBriefRouteHandler } from './scriptBriefService.ts';
import { setSupabaseTokenVerifierForTests } from '../src/lib/supabaseAdmin.ts';
import { requireVerifiedUserOrGuest } from '../src/middleware/auth.ts';
import { compileProvenBlueprintByIdContract } from '../src/utils/provenStructureContract.ts';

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

function buildWords(count: number): string {
  const words = [
    'consistency', 'training', 'focus', 'recovery', 'bench', 'session', 'signal', 'story',
    'frame', 'pacing', 'clarity', 'proof', 'habit', 'volume', 'effort', 'method',
  ];
  return Array.from({ length: count }, (_, i) => words[i % words.length]).join(' ');
}

function buildMockBrainContext(): CreatorBrainContext {
  return {
    userId: 'user_express',
    profileId: 'prof_express',
    taskType: 'script_studio',
    playbook: null,
    personalWinners: [],
    nichePatterns: [],
    playbookStatus: 'empty',
    dna: {
      brandName: 'Iron Habits',
      handle: 'ironhabits',
      primaryNiche: 'Strength Training',
      secondaryNiches: ['Habit Building'],
      nicheAllocationMode: 'weighted',
      subNiches: ['Natural Hypertrophy'],
      targetAudience: 'Busy professionals lifting 3x per week',
      coreOffers: '3-Day Minimalist Bench Program',
      toneOfVoice: 'Direct, grounded, calm proof',
      gearFormat: 'Phone tripod + gym daylight',
      nle: 'CapCut',
      visualVibe: 'Crisp natural gym aesthetic',
      contentOutputLanguage: 'English',
      wpm: 150,
      tabooWords: ['game-changer', 'secret sauce'],
      viralPatternMode: 'respect_and_debate',
      filmingSlots: [],
      publishingFrequency: '3 posts/week',
      creatorMemoryRules: ['Lead with real workout numbers'],
      dislikedFormats: [],
      dislikedStyles: [],
      dislikedArchetypes: [],
    },
  };
}

function buildExpressScriptFixture(durationSec = 75) {
  return {
    title: 'How 3 Short Bench Sessions Beat 6 Exhausting Days',
    episodeGoal: 'Show busy lifters why lowering junk volume builds more bench strength.',
    studioSetup: {
      framingLighting: 'Natural gym side light on phone tripod, chest-up beside bench rack.',
      bRollNeeded: 'Warm-up plate load, clean paused bench rep, training log showing +25 lb progress.',
    },
    activeOnScreenHook: 'I CUT MY GYM DAYS IN HALF',
    hookAlternatives: [
      '3X45 MIN BEAT 6X90 MIN',
      'STOP DOING JUNK BENCH VOLUME',
    ],
    timeline: [
      {
        id: 'b1',
        timeSegment: '0:00 – 0:08',
        section: 'Opening Callout',
        spokenScript:
          'I cut my gym schedule from six exhausting days down to three forty-five minute sessions.',
        deliveryNote: 'Direct eye contact, crisp pause after "three".',
        visualCue: 'Tight framing at rack racking 225 lb bar.',
        audioOrCutCue: 'Clean rack clank cut into talking head',
        onScreenText: 'I CUT MY GYM DAYS IN HALF',
      },
      {
        id: 'b2',
        timeSegment: '0:08 – 0:28',
        section: 'Myth Break',
        spokenScript:
          'Most lifters stay stuck on bench press because they add extra tired sets instead of tracking two sharp top sets with real rest times between rounds.',
        deliveryNote: 'Measured pacing while flipping open training logbook.',
        visualCue: 'Cut to notebook crossing out junk accessory sets.',
        audioOrCutCue: 'Subtle marker scratch sound effect',
        onScreenText: 'TRACK 2 SHARP TOP SETS',
      },
      {
        id: 'b3',
        timeSegment: '0:28 – 0:55',
        section: 'Proof Breakdown',
        spokenScript:
          'Over twelve weeks I pressed only twice weekly, kept three full minutes between working sets, recorded every rep speed, and added twenty-five pounds cleanly without shoulder pain.',
        deliveryNote: 'Show calm conviction on "twenty-five pounds".',
        visualCue: 'Side-by-side clip of week 1 vs week 12 paused press.',
        audioOrCutCue: 'Subtle low riser into rep lockout',
        onScreenText: '+25 LB IN 12 WEEKS',
      },
      {
        id: 'b4',
        timeSegment: `0:55 – ${Math.floor(durationSec / 60)}:${String(durationSec % 60).padStart(2, '0')}`,
        section: 'Payoff & Follow',
        spokenScript:
          'Drop two junk sets this week, push your top pair harder, and follow if you want simple programming built for busy schedules.',
        deliveryNote: 'Warm direct close leaning slightly toward lens.',
        visualCue: 'Racking bar and tapping phone camera cleanly.',
        audioOrCutCue: 'Clean cut out on last word',
        onScreenText: 'DROP 2 JUNK SETS',
      },
    ],
    socialCaption:
      'I cut my lifting week in half and added 25 lb to my bench with two crisp top sets and full rest.\n\nIf you want practical programming that fits a real work week, follow for the next breakdown. #strengthtraining #benchpress #liftinghabits',
  };
}

const EXPRESS_JWT = 'hdr.express_user_jwt.sig';
const REFUND_JWT = 'hdr.express_refund_jwt.sig';

test('POST /api/scripts/generate-from-brief mode=express validates 400 before credits, charges 5 cr once with inline compile + USD telemetry, and refunds exact buckets on failure', async () => {
  resetRefundAbuseGuardForTests();
  setSupabaseTokenVerifierForTests(async (token) => {
    if (token === EXPRESS_JWT) {
      return {
        uid: 'user_express',
        id: 'user_express',
        email: 'express@youtumax.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    if (token === REFUND_JWT) {
      return {
        uid: 'user_refund',
        id: 'user_refund',
        email: 'refund@youtumax.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    return null;
  });

  const store = new InMemoryCreditStore();
  // Give user_refund 3 monthly + default 30 topup = 33 cr so cross-bucket (3 monthly + 2 topup) refund restoration is verified
  await store.applySubscriptionState({
    userId: 'user_refund',
    planTier: 'starter',
    billingInterval: 'monthly',
    subscriptionStatus: 'active',
    monthlyCreditCap: 3,
    resetMonthlyCredits: true,
    nextCreditResetAt: new Date('2027-01-15T00:00:00Z'),
  });

  let lookupCalls = 0;
  let compileCalls = 0;
  let aiCalls = 0;
  let failNextAi = false;

  const transcript196 = buildWords(196);
  const sampleContract = compileProvenBlueprintByIdContract('i-tried-x-so-you-dont-have-to')!;

  const app = express();
  app.use(express.json());
  app.use('/api', requireVerifiedUserOrGuest);
  app.use('/api', createCreditMeterMiddleware({ store }));
  app.post(
    '/api/scripts/generate-from-brief',
    createGenerateFromBriefRouteHandler({
      resolveBrainRequestIdentity: (req) => ({
        userId: req.verifiedActor?.uid || '',
        profileId: 'prof_express',
      }),
      buildBrainDnaInputFromRequest: () => ({ primaryNiche: 'Strength Training' }),
      formatErrorMessage: (err) => ({
        status: 500,
        message: err instanceof Error ? err.message : 'Server error',
      }),
      serviceDeps: {
        buildBrainContextFn: async () => buildMockBrainContext(),
        lookupReferenceSignalsFn: async () => {
          lookupCalls += 1;
          recordScrapeCreatorsCallInActiveContext(1);
          return {
            shortcode: 'UNCACHED_196',
            creatorHandle: 'benchcoach',
            title: 'Why fewer sets build bigger presses',
            caption: 'Full breakdown on junk volume and rest times.',
            transcript: transcript196,
            durationSec: null,
            aiBreakdown: null,
            viralPatternMechanics: null,
            hasDissection: false,
            views: 420_000,
            likes: 18_000,
            comments: 420,
            outlierMultiplier: 8.4,
            hasVideoBytes: false,
          };
        },
        compileStructureContractFn: async () => {
          compileCalls += 1;
          recordGeminiCostInActiveContext({
            modelId: 'gemini-3.1-flash-lite',
            usage: { inputTokens: 800, cachedTokens: 0, outputTokens: 250 },
          });
          return {
            structureContract: sampleContract,
            source: 'compiled',
            cached: false,
            latencyMs: 120,
            usedFallback: false,
          };
        },
        callStructuredAiFn: async () => {
          aiCalls += 1;
          if (failNextAi) {
            throw new Error('Synthetic upstream Gemini 500 during express generation');
          }
          recordGeminiCostInActiveContext({
            modelId: 'gemini-4-hydrogen',
            usage: { inputTokens: 2400, cachedTokens: 400, outputTokens: 900 },
          });
          return buildExpressScriptFixture(75);
        },
        criticDeps: {
          callCriticAiFn: async () => ({
            score: 88,
            verdict: 'pass',
            violations: [],
            strengths: ['Sharp opening proof'],
          }),
        },
      },
    })
  );

  const srv = await startTestServer(app);
  try {
    // 1. Empty/whitespace topic -> HTTP 400 BEFORE reserving credits or invoking compile/AI
    const res400 = await fetch(`${srv.baseUrl}/api/scripts/generate-from-brief`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${EXPRESS_JWT}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        mode: 'express',
        shortcode: 'UNCACHED_196',
        topic: '   ',
      }),
    });
    assert.equal(res400.status, 400);
    assert.equal(lookupCalls, 0);
    assert.equal(compileCalls, 0);
    assert.equal(aiCalls, 0);
    const walletAfter400 = await store.getOrCreateWallet({ userId: 'user_express' });
    assert.equal(walletAfter400.monthlyCredits + walletAfter400.topupCredits, 30);
    const ledgerAfter400 = await store.listRecentLedgerEvents('user_express', 10);
    assert.equal(ledgerAfter400.length, 0);

    // 2. Valid express request on uncached 196-word reel -> 1x 5 cr charge, inline compile at 0 cr extra, honest analysisDepth & 75s
    const res200 = await fetch(`${srv.baseUrl}/api/scripts/generate-from-brief`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${EXPRESS_JWT}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        mode: 'express',
        shortcode: 'UNCACHED_196',
        referenceReel: { shortcode: 'UNCACHED_196', creatorHandle: 'benchcoach' },
        topic: 'How cutting gym days in half improved my bench press',
        optionalProof: 'Added 25 lb to my bench training 3x45min/wk',
        deliveryFormat: 'Talking Head + B-Roll',
        videoGoal: 'Grow Followers',
      }),
    });
    assert.equal(res200.status, 200);
    assert.equal(lookupCalls, 1);
    assert.equal(compileCalls, 1);
    assert.equal(aiCalls, 1);
    assert.equal(res200.headers.get('x-credits-deducted'), '5');
    assert.equal(res200.headers.get('x-credits-remaining'), '25');

    const body200 = (await res200.json()) as {
      ok: boolean;
      analysisDepth?: string;
      effectiveDurationSec?: number;
      script?: { timeline?: Array<{ spokenScript?: string }> };
    };
    assert.equal(body200.ok, true);
    assert.equal(body200.analysisDepth, 'transcript_only');
    assert.equal(body200.effectiveDurationSec, 75);
    assert.ok((body200.script?.timeline?.length ?? 0) >= 4);

    await new Promise((r) => setTimeout(r, 30));
    const ledgerAfter200 = await store.listRecentLedgerEvents('user_express', 10);
    assert.equal(ledgerAfter200.length, 1);
    assert.equal(ledgerAfter200[0].status, 'settled');
    assert.equal(ledgerAfter200[0].creditsDelta, -5);
    assert.ok(ledgerAfter200[0].estimatedUsdCost > 0, 'Expected summed USD telemetry on settled express row');
    assert.equal(ledgerAfter200[0].scrapecreatorsCalls, 1);

    // 3. Upstream failure -> Zero-Data-on-Refund with exact bucket restoration (3 monthly + 27 topup)
    failNextAi = true;
    const res500 = await fetch(`${srv.baseUrl}/api/scripts/generate-from-brief`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REFUND_JWT}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        mode: 'express',
        shortcode: 'UNCACHED_196',
        topic: 'How cutting gym days in half improved my bench press',
      }),
    });
    assert.equal(res500.status, 500);
    assert.equal(res500.headers.get('x-credits-refunded'), 'true');
    assert.equal(res500.headers.get('x-credits-remaining'), '33');

    const body500 = (await res500.json()) as Record<string, unknown>;
    assert.equal(body500.refunded, true);
    assert.equal(body500.refundNotice, 'No credits were charged.');
    assert.equal(body500.script, undefined);
    assert.equal(body500.beats, undefined);
    assert.equal(body500.spokenText, undefined);

    await new Promise((r) => setTimeout(r, 30));
    const refundWallet = await store.getOrCreateWallet({ userId: 'user_refund' });
    assert.equal(refundWallet.monthlyCredits, 3);
    assert.equal(refundWallet.topupCredits, 30);
  } finally {
    await srv.close();
  }
});

test('Sprint B Part 2 — Express Adapt credits 2 cr recent breakdown (charges 3 cr, 5 cr total) and refunds exact 3 cr on failure', async () => {
  resetRefundAbuseGuardForTests();
  const OFFSET_JWT = 'hdr.offset_user_jwt.sig';
  const NO_OFFSET_JWT = 'hdr.no_offset_user_jwt.sig';
  setSupabaseTokenVerifierForTests(async (token) => {
    if (token === OFFSET_JWT) {
      return {
        uid: 'user_offset',
        id: 'user_offset',
        email: 'offset@youtumax.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    if (token === NO_OFFSET_JWT) {
      return {
        uid: 'user_no_offset',
        id: 'user_no_offset',
        email: 'nooffset@youtumax.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    return null;
  });

  const store = new InMemoryCreditStore();
  // User already paid 2 cr for deep breakdown of REEL_B_01
  const breakdownRes = await reserveCredits({
    userId: 'user_offset',
    actionKey: 'reel_deep_analyze',
    metadata: { route: 'POST /api/reels/:shortcode/analyze', shortcode: 'REEL_B_01' },
    store,
  });
  await settleCredits({ ledgerId: breakdownRes.ledgerId, store });

  const sampleContract = compileProvenBlueprintByIdContract('i-tried-x-so-you-dont-have-to')!;
  let failNextAi = false;

  const app = express();
  app.use(express.json());
  app.use('/api', requireVerifiedUserOrGuest);
  app.use('/api', createCreditMeterMiddleware({ store }));
  app.post(
    '/api/scripts/generate-from-brief',
    createGenerateFromBriefRouteHandler({
      resolveBrainRequestIdentity: (req) => ({
        userId: req.verifiedActor?.uid || '',
        profileId: 'prof_express',
      }),
      buildBrainDnaInputFromRequest: () => ({ primaryNiche: 'Strength Training' }),
      formatErrorMessage: (err) => ({
        status: 500,
        message: err instanceof Error ? err.message : 'Server error',
      }),
      serviceDeps: {
        buildBrainContextFn: async () => buildMockBrainContext(),
        lookupReferenceSignalsFn: async (lookupParams) => ({
          shortcode: lookupParams.referenceReel.shortcode || 'REEL_B_01',
          creatorHandle: 'benchcoach',
          title: 'Why fewer sets build bigger presses',
          caption: 'Full breakdown.',
          transcript: buildWords(120),
          durationSec: 45,
          aiBreakdown: null,
          viralPatternMechanics: null,
          hasDissection: false,
          views: 150_000,
          likes: 7_000,
          comments: 140,
          outlierMultiplier: 5.2,
          hasVideoBytes: false,
        }),
        compileStructureContractFn: async () => ({
          structureContract: sampleContract,
          source: 'compiled' as const,
          cached: false,
          latencyMs: 10,
          usedFallback: false,
        }),
        callStructuredAiFn: async () => {
          if (failNextAi) {
            throw new Error('Upstream Gemini timeout');
          }
          return buildExpressScriptFixture(45);
        },
        criticDeps: {
          callCriticAiFn: async () => ({
            score: 88,
            verdict: 'pass',
            violations: [],
            strengths: ['Clean pacing and matched CTA'],
          }),
        },
      },
    })
  );

  const srv = await startTestServer(app);
  try {
    // 1. Eligible user adapts SAME reel -> charges 3 cr (total spend = 2 + 3 = 5 cr, never 7 cr)
    const resOffset = await fetch(`${srv.baseUrl}/api/scripts/generate-from-brief`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${OFFSET_JWT}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        mode: 'express',
        shortcode: 'reel_b_01', // case-insensitive match
        topic: 'Why I cut my bench sessions down to 3 hard sets',
      }),
    });
    assert.equal(resOffset.status, 200);
    assert.equal(resOffset.headers.get('x-breakdown-credit-applied'), 'true');
    assert.equal(resOffset.headers.get('x-breakdown-credit-offset'), '2');
    assert.equal(resOffset.headers.get('x-credits-deducted'), '3');

    await new Promise((r) => setTimeout(r, 30));
    const offsetLedger = await store.listRecentLedgerEvents('user_offset', 10);
    const settledSpend = offsetLedger
      .filter((e) => e.status === 'settled' && e.creditsDelta < 0)
      .reduce((sum, e) => sum + Math.abs(e.creditsDelta), 0);
    assert.equal(settledSpend, 5, 'Expected total spend of 2 cr breakdown + 3 cr adapt = 5 cr');

    // 2. Different reel for same user -> NO offset, charges full 5 cr
    const resOther = await fetch(`${srv.baseUrl}/api/scripts/generate-from-brief`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${OFFSET_JWT}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        mode: 'express',
        shortcode: 'DIFFERENT_REEL_99',
        topic: 'My 3-step deadlift setup checklist',
      }),
    });
    assert.equal(resOther.status, 200);
    assert.equal(resOther.headers.get('x-breakdown-credit-applied'), null);
    assert.equal(resOther.headers.get('x-credits-deducted'), '5');

    // 3. Failure on discounted same-reel request refunds exact 3 cr (no phantom 5 cr refund)
    const walletBeforeFail = await store.getOrCreateWallet({ userId: 'user_offset' });
    failNextAi = true;
    const resFail = await fetch(`${srv.baseUrl}/api/scripts/generate-from-brief`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${OFFSET_JWT}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        mode: 'express',
        shortcode: 'REEL_B_01',
        topic: 'Another angle on fewer bench sets',
      }),
    });
    assert.equal(resFail.status, 500);
    assert.equal(resFail.headers.get('x-credits-refunded'), 'true');
    assert.equal(Number(resFail.headers.get('x-credits-remaining')), walletBeforeFail.totalCredits);

    await new Promise((r) => setTimeout(r, 30));
    const walletAfterFail = await store.getOrCreateWallet({ userId: 'user_offset' });
    assert.equal(walletAfterFail.totalCredits, walletBeforeFail.totalCredits);

    // 4. User without prior breakdown pays standard 5 cr
    failNextAi = false;
    const resNoOffset = await fetch(`${srv.baseUrl}/api/scripts/generate-from-brief`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${NO_OFFSET_JWT}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        mode: 'express',
        shortcode: 'REEL_B_01',
        topic: 'How rest timers boosted my bench press',
      }),
    });
    assert.equal(resNoOffset.status, 200);
    assert.equal(resNoOffset.headers.get('x-credits-deducted'), '5');
  } finally {
    await srv.close();
  }
});
