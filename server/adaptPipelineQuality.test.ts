import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  CURRENT_REEL_ANALYSIS_VERSION,
  estimateDurationSecFromTranscript,
  extractStructuredBreakdownBeats,
  normalizeReelAiBreakdown,
} from '../src/types/reelsFeed.ts';
import {
  analyzeReelWithAi,
  clearReelsServiceCachesForTests,
  getCachedReelAiBreakdown,
  type GlobalReelRow,
} from '../src/services/reelsDatabaseService.ts';
import {
  FAST_STRUCTURED_LITE_MODEL,
  resolveTaskTierAndCascade,
} from '../src/services/aiRouter.ts';
import {
  clearFairUseRateLimitForTests,
  recordGeminiCostInActiveContext,
} from './costTelemetry.ts';
import { createCreditMeterMiddleware } from './creditMeterMiddleware.ts';
import {
  InMemoryCreditStore,
  resetRefundAbuseGuardForTests,
  withCredits,
} from './creditsService.ts';
import { setSupabaseTokenVerifierForTests } from '../src/lib/supabaseAdmin.ts';
import { requireVerifiedUserOrGuest } from '../src/middleware/auth.ts';
import {
  STRUCTURE_COMPILE_TIMEOUT_MS,
  clearStructureContractCacheForTests,
  compileStructureContract,
} from './structureCompilerService.ts';
import {
  deduplicateAdjacentBeatJobs,
  normalizeStructureContract,
} from '../src/utils/provenStructureContract.ts';
import {
  CRITIC_PASS_THRESHOLD_SCORE,
  runCriticAndBoundedRevisionGate,
} from './scriptCriticService.ts';
import {
  allocateWordProportionalDurations,
  applySurgicalRevisionToScript,
  buildScriptGenerationPrompt,
  defaultLookupReferenceSignals,
  normalizeReferenceVideoBlueprint,
  reallocateProportionalBeatTimestamps,
  reconcileStaleCueQuotes,
  resolveHonestAnalysisDepth,
  sanitizeCaptionCoreOffers,
  type GeneratedBriefScript,
} from './scriptBriefService.ts';
import type { CreatorBrainContext } from './creatorBrain.ts';

function makeWords(count: number): string {
  return Array.from({ length: count }, (_, i) => `word${i + 1}`).join(' ');
}

function makeMockReelsSupabase(initialRows: Record<string, GlobalReelRow>): SupabaseClient {
  const table = new Map<string, GlobalReelRow>(Object.entries(initialRows));
  const emptyChain = () => {
    const chain: Record<string, unknown> = {
      eq: () => chain,
      or: () => chain,
      limit: () => chain,
      maybeSingle: async () => ({ data: null, error: null }),
    };
    return chain;
  };
  return {
    from: (tableName: string) => {
      if (tableName !== 'global_reels') {
        return { select: () => emptyChain() };
      }
      return {
        select: () => {
          let selectedShortcode: string | null = null;
          let selectedList: string[] | null = null;
          const chain: Record<string, unknown> = {
            eq: (col: string, val: string) => {
              if (col === 'shortcode') selectedShortcode = val;
              return chain;
            },
            in: (col: string, vals: string[]) => {
              if (col === 'shortcode') selectedList = vals;
              return chain;
            },
            limit: () => chain,
            maybeSingle: async () => ({
              data: selectedShortcode ? table.get(selectedShortcode) ?? null : null,
              error: null,
            }),
            then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => {
              const rows = selectedList
                ? selectedList.map((sc) => table.get(sc)).filter(Boolean)
                : Array.from(table.values());
              return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
            },
          };
          return chain;
        },
        upsert: (rows: GlobalReelRow | GlobalReelRow[]) => {
          const list = Array.isArray(rows) ? rows : [rows];
          const updated: GlobalReelRow[] = [];
          for (const row of list) {
            const prev = table.get(row.shortcode);
            const merged = { ...(prev || {}), ...row } as GlobalReelRow;
            table.set(row.shortcode, merged);
            updated.push(merged);
          }
          const res = Promise.resolve({ data: updated, error: null });
          return Object.assign(res, {
            select: () => res,
          });
        },
        update: (patch: Partial<GlobalReelRow>) => ({
          eq: async (col: string, val: string) => {
            if (col === 'shortcode' && table.has(val)) {
              table.set(val, { ...table.get(val)!, ...patch });
            }
            return { data: null, error: null };
          },
        }),
      };
    },
  } as unknown as SupabaseClient;
}

function makeMockBrainContext(overrides: Partial<CreatorBrainContext['dna']> = {}): CreatorBrainContext {
  return {
    userId: 'user-adapt-1',
    profileId: 'profile-adapt-1',
    taskType: 'script_studio',
    playbook: null,
    personalWinners: [],
    nichePatterns: [],
    playbookStatus: 'empty',
    dna: {
      brandName: 'Clean Craft Lab',
      handle: 'cleancraft',
      primaryNiche: 'Filmmaking',
      secondaryNiches: ['Lighting'],
      nicheAllocationMode: 'weighted',
      subNiches: ['Solo Lighting'],
      targetAudience: 'Solo creators',
      coreOffers: 'Creator Lighting Lab (DM "LIGHT" / €99 cohort)',
      toneOfVoice: 'Direct, calm, grounded',
      gearFormat: 'Sony FX3 + single softbox',
      nle: 'DaVinci Resolve',
      visualVibe: 'Natural contrast',
      contentOutputLanguage: 'English',
      wpm: 150,
      tabooWords: ['game-changer', 'secret sauce'],
      viralPatternMode: 'respect_and_debate',
      filmingSlots: [],
      publishingFrequency: '3/week',
      creatorMemoryRules: [],
      dislikedFormats: [],
      dislikedStyles: [],
      dislikedArchetypes: [],
      ...overrides,
    },
  };
}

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

test('1. Global analyzer is 100% DNA-agnostic, emits analysisVersion 2 structured beats, and strips legacy v1 reusableTakeaway on read', async () => {
  clearReelsServiceCachesForTests();
  const transcript196 = makeWords(196);
  const legacyShortcode = 'DBOeF2lCuFh';
  const freshShortcode = 'FrEsHv2ReEl';

  const supabase = makeMockReelsSupabase({
    [legacyShortcode]: {
      shortcode: legacyShortcode,
      permalink: `https://www.instagram.com/reel/${legacyShortcode}/`,
      creator_handle: 'original_creator',
      title: 'Legacy Cached Reel',
      caption: 'Old caption about storytelling #origami',
      thumb_r2_url: null,
      video_r2_url: null,
      video_cached: false,
      views: 150000,
      likes: 8500,
      comments: 310,
      outlier_score: 4.1,
      engagement_rate: 5.87,
      posted_at: '2026-10-01T00:00:00.000Z',
      last_stats_refresh_at: '2026-10-01T00:00:00.000Z',
      duration_sec: null,
      transcript: transcript196,
      ai_breakdown: {
        hookMechanics: 'Strong contrarian opener.',
        pacingAndRetentionBeats: 'One giant legacy paragraph blob of pacing notes.',
        visualLightingEditingStyle: 'Assumed studio tungsten setup.',
        storyStructure: 'Hook -> Tension -> Payoff.',
        whyItOutperformed: 'Sharp contrast early.',
        reusableTakeaway: 'Adapt this directly for origami paper folding founders building pipeline!',
      },
    },
    [freshShortcode]: {
      shortcode: freshShortcode,
      permalink: `https://www.instagram.com/reel/${freshShortcode}/`,
      creator_handle: 'speaker_creator',
      title: 'Manifesto Talking Head',
      caption: 'Read this if your reels lose attention #filmmaking #lighting',
      thumb_r2_url: null,
      video_r2_url: null,
      video_cached: false,
      views: 210000,
      likes: 12000,
      comments: 420,
      outlier_score: 5.2,
      engagement_rate: 5.91,
      posted_at: '2026-11-01T00:00:00.000Z',
      last_stats_refresh_at: '2026-11-01T00:00:00.000Z',
      duration_sec: null,
      transcript: transcript196,
      ai_breakdown: null,
    },
  });

  // Legacy v1 cache guard strips reusableTakeaway across normalize, cache read, and reference lookup
  const legacyDirect = normalizeReelAiBreakdown({
    hookMechanics: 'Hook',
    reusableTakeaway: 'Sell origami courses to SaaS founders pipeline',
    pacingAndRetentionBeats: 'Legacy 1-paragraph blob',
  });
  assert.equal(legacyDirect?.reusableTakeaway, '');
  assert.deepEqual(legacyDirect?.pacingAndRetentionBeats, ['Legacy 1-paragraph blob']);

  const legacyCached = await getCachedReelAiBreakdown(legacyShortcode, { supabase, env: {} });
  assert.ok(legacyCached);
  assert.equal(legacyCached.breakdown.reusableTakeaway, '');

  const legacySignals = await defaultLookupReferenceSignals({
    userId: 'other-user-2',
    profileId: 'prof-2',
    referenceReel: { shortcode: legacyShortcode },
    supabaseClient: supabase,
  });
  assert.equal(legacySignals.aiBreakdown?.reusableTakeaway, '');
  assert.equal(legacySignals.durationSec, 75);

  // Fresh analyzeReelWithAi MUST ignore dnaEnvelopeBlock, emit analysisVersion: 2 structured beats, and anti-hallucinate visuals
  let capturedPrompt = '';
  let capturedSys = '';
  let capturedSchema: Record<string, unknown> = {};

  const freshRes = await analyzeReelWithAi(
    freshShortcode,
    {
      dnaEnvelopeBlock:
        'ACTIVE BRAND DNA: origami paper folding studio targeting B2B SaaS founders/pipeline',
    },
    {
      supabase,
      env: {},
      executeReelAnalysisAi: async ({ systemInstruction, contents, responseSchema }) => {
        capturedSys = systemInstruction;
        capturedPrompt = contents;
        capturedSchema = responseSchema;
        return {
          hookMechanics: 'Opens with an abrupt contradiction that disrupts expectations.',
          pacingAndRetentionBeats: [
            {
              label: 'Opening Callout',
              startSec: 0,
              endSec: 8,
              purpose: 'Stop scroll with a direct contradiction.',
              hookOrTransitionCue: 'Pause half a second before the claim.',
              wordCountEst: 22,
            },
            {
              label: 'Stakes & Escalation',
              startSec: 8,
              endSec: 52,
              purpose: 'Expand why the common habit leaks attention.',
              hookOrTransitionCue: 'Short punch reset midpoint.',
              wordCountEst: 120,
            },
            {
              label: 'Closing Principle',
              startSec: 52,
              endSec: 75,
              purpose: 'Deliver the crisp memorable closing rule.',
              hookOrTransitionCue: 'Cut immediately on final word.',
              wordCountEst: 54,
            },
          ],
          visualLightingEditingStyle:
            'Inferred conversational spoken pacing from transcript; visual framing and lighting were not directly inspected.',
          storyStructure: 'Callout -> Escalation -> Closing Principle.',
          whyItOutperformed: 'Clear early friction plus steady alternating cadence.',
          reusableTakeaway:
            '[Direct contradiction callout] -> [Escalate hidden cost] -> [State crisp closing rule].',
        };
      },
    }
  );

  const fullSent = `${capturedSys}\n${capturedPrompt}`.toLowerCase();
  assert.equal(fullSent.includes('origami'), false, 'Prompt must NEVER leak user Brand DNA niche');
  assert.equal(fullSent.includes('founders'), false, 'Prompt must NEVER leak user target audience');
  assert.equal(fullSent.includes('pipeline'), false, 'Prompt must NEVER leak user offer/pipeline');
  assert.match(capturedSys, /not directly inspected/i);
  assert.match(capturedPrompt, /~75s/);
  assert.equal(
    ((capturedSchema.properties as Record<string, { type?: unknown }>).pacingAndRetentionBeats)?.type,
    'ARRAY'
  );

  assert.equal(freshRes.usedFallback, false);
  assert.equal(freshRes.breakdown.analysisVersion, CURRENT_REEL_ANALYSIS_VERSION);
  assert.equal(freshRes.breakdown.dnaAgnostic, true);
  assert.equal(freshRes.breakdown.analysisDepth, 'transcript_only');
  assert.equal(freshRes.breakdown.estimatedDurationSec, 75);
  assert.equal(freshRes.breakdown.reusableTakeaway.includes('contradiction'), true);
  assert.equal(extractStructuredBreakdownBeats(freshRes.breakdown).length, 3);

  // V2 cached row preserves universal reusableTakeaway on subsequent read
  const v2Cached = await getCachedReelAiBreakdown(freshShortcode, { supabase, env: {} });
  assert.equal(v2Cached?.breakdown.reusableTakeaway, freshRes.breakdown.reusableTakeaway);
});

test('2. Honest analysisDepth & 196-word transcript duration recovery (~75s)', () => {
  const transcript196 = makeWords(196);
  const v2Breakdown = normalizeReelAiBreakdown({
    analysisVersion: 2,
    hookMechanics: 'Direct opener',
    pacingAndRetentionBeats: [
      { label: 'Hook', startSec: 0, endSec: 8, purpose: 'Open loop' },
    ],
    visualLightingEditingStyle: 'Not directly inspected',
    storyStructure: 'Arc',
    whyItOutperformed: 'Fast rhythm',
    reusableTakeaway: '[Hook] -> [Proof]',
  });

  // Never claim full_multimodal without attached video bytes/frames
  assert.equal(
    resolveHonestAnalysisDepth({ aiBreakdown: v2Breakdown, transcript: transcript196 }, false),
    'transcript_only'
  );
  assert.equal(
    resolveHonestAnalysisDepth({ aiBreakdown: v2Breakdown, transcript: '' }, false),
    'metadata_only'
  );
  assert.equal(
    resolveHonestAnalysisDepth({ transcript: transcript196 }, true),
    'full_multimodal'
  );

  // Transcript-derived duration recovery: 196 / 2.6 = 75.38 -> 75s
  assert.equal(estimateDurationSecFromTranscript(transcript196), 75);
  assert.equal(estimateDurationSecFromTranscript(''), null);

  // Blueprint normalizer refuses to crush a 75s transcript down to 35s
  const bp = normalizeReferenceVideoBlueprint(
    {
      analysisDepth: 'full_multimodal',
      recommendedDurationSec: 35,
      hook: { mechanicType: 'Direct Callout' },
    },
    {
      signals: {
        transcript: transcript196,
        durationSec: 75,
        aiBreakdown: v2Breakdown,
      },
      hasAttachedVideoMedia: false,
    }
  );
  assert.equal(bp.analysisDepth, 'transcript_only');
  assert.ok(bp.recommendedDurationSec >= 60, `Expected >= 60s, got ${bp.recommendedDurationSec}`);
});

test('3. Zero silent modal credits, fair-use 429, zero-credit telemetry, gemini-3.1-flash-lite compiler, <5ms v2 fast path, beat dedup & no fallback billing', async () => {
  clearFairUseRateLimitForTests();
  resetRefundAbuseGuardForTests();
  clearStructureContractCacheForTests();

  const FREE_JWT = 'hdr.adapt_free.sig';
  setSupabaseTokenVerifierForTests(async (token) =>
    token === FREE_JWT
      ? { uid: 'adapt_free_u', id: 'adapt_free_u', email: 'adaptfree@test.local', email_verified: true, is_anonymous: false }
      : null
  );

  const store = new InMemoryCreditStore();
  await store.getOrCreateWallet({ userId: 'adapt_free_u' });

  const app = express();
  app.use(express.json());
  app.use('/api', requireVerifiedUserOrGuest);
  app.use('/api', createCreditMeterMiddleware({ store }));

  app.post('/api/scripts/brief-questions', (_req, res) => {
    recordGeminiCostInActiveContext({
      modelId: 'gemini-3.1-flash-lite',
      usage: { inputTokens: 1200, cachedTokens: 0, outputTokens: 400 },
    });
    return res.json({ ok: true, questions: [] });
  });
  app.post('/api/scripts/compile-structure', (_req, res) => {
    recordGeminiCostInActiveContext({
      modelId: 'gemini-3.1-flash-lite',
      usage: { inputTokens: 900, cachedTokens: 0, outputTokens: 300 },
    });
    return res.json({ ok: true, structureContract: {} });
  });
  app.post('/api/scripts/rank-hook-bank', (_req, res) => {
    recordGeminiCostInActiveContext({
      modelId: 'gemini-3.8-flash',
      usage: { inputTokens: 800, cachedTokens: 0, outputTokens: 150 },
    });
    return res.json({ ok: true, usedFallback: true, matches: [] });
  });

  const srv = await startTestServer(app);
  try {
    const qRes = await fetch(`${srv.baseUrl}/api/scripts/brief-questions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${FREE_JWT}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(qRes.status, 200);
    assert.equal(qRes.headers.get('x-credits-deducted'), '0');

    const cRes = await fetch(`${srv.baseUrl}/api/scripts/compile-structure`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${FREE_JWT}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(cRes.status, 200);
    assert.equal(cRes.headers.get('x-credits-deducted'), '0');

    // Metered route returning usedFallback: true MUST NOT deduct credits
    const fbRes = await fetch(`${srv.baseUrl}/api/scripts/rank-hook-bank`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${FREE_JWT}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ hooks: [] }),
    });
    assert.equal(fbRes.status, 200);
    assert.equal(fbRes.headers.get('x-credits-deducted'), '0');
    assert.equal(fbRes.headers.get('x-credits-refunded'), 'true');
    assert.equal(fbRes.headers.get('x-credits-remaining'), '30');

    await new Promise((r) => setTimeout(r, 25));

    const wallet = await store.getOrCreateWallet({ userId: 'adapt_free_u' });
    assert.equal(wallet.totalCredits, 30, 'Wallet balance must stay untouched at 30 cr');

    const ledger = await store.listRecentLedgerEvents('adapt_free_u', 10);
    const qRow = ledger.find((e) => e.actionKey === 'ux_brief_questions');
    const cRow = ledger.find((e) => e.actionKey === 'ux_compile_structure');
    const fbRow = ledger.find((e) => e.actionKey === 'script_quick_rewrite');
    assert.ok(qRow && qRow.creditsDelta === 0 && qRow.estimatedUsdCost > 0);
    assert.ok(cRow && cRow.creditsDelta === 0 && cRow.estimatedUsdCost > 0);
    assert.ok(fbRow && fbRow.status === 'refunded');

    // Enforce Free-tier 20/hr sliding-window limit on brief-questions (1 already spent -> 19 more OK, 21st => 429)
    for (let i = 0; i < 19; i += 1) {
      const ok = await fetch(`${srv.baseUrl}/api/scripts/brief-questions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${FREE_JWT}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(ok.status, 200);
    }
    const blocked429 = await fetch(`${srv.baseUrl}/api/scripts/brief-questions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${FREE_JWT}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(blocked429.status, 429);
    const blockedBody = (await blocked429.json()) as { code: string };
    assert.equal(blockedBody.code, 'FAIR_USE_RATE_LIMITED');

    // Also verify direct withCredits refunds when executor resolves with usedFallback: true
    await withCredits(
      { userId: 'adapt_free_u' },
      'reel_deep_analyze',
      async () => ({ ok: true, usedFallback: true }),
      { store }
    );
    const walletAfterDirect = await store.getOrCreateWallet({ userId: 'adapt_free_u' });
    assert.equal(walletAfterDirect.totalCredits, 30);
  } finally {
    setSupabaseTokenVerifierForTests(null);
    clearFairUseRateLimitForTests();
    await srv.close();
  }

  // Compiler model routing & 20s timeout
  assert.equal(
    resolveTaskTierAndCascade('structure-compile').primaryModel,
    FAST_STRUCTURED_LITE_MODEL
  );
  assert.equal(
    resolveTaskTierAndCascade('questions', { modelOverride: FAST_STRUCTURED_LITE_MODEL }).primaryModel,
    FAST_STRUCTURED_LITE_MODEL
  );
  assert.equal(STRUCTURE_COMPILE_TIMEOUT_MS, 20_000);

  // <5ms deterministic compile for analysisVersion: 2 structured beats (0 AI calls)
  let compilerAiCalls = 0;
  const v2Compiled = await compileStructureContract(
    {
      sourceType: 'vault_reel',
      referenceReel: {
        shortcode: 'FAST_V2_REEL',
        creatorHandle: 'fast_creator',
        aiBreakdown: {
          analysisVersion: 2,
          dnaAgnostic: true,
          hookMechanics: 'Direct callout hook',
          pacingAndRetentionBeats: [
            { label: 'Opening Callout', startSec: 0, endSec: 5, purpose: 'Stop scroll with sharp claim', wordCountEst: 12 },
            { label: 'Time-Boxed Promise', startSec: 5, endSec: 12, purpose: 'Promise the payoff inside 30 seconds', wordCountEst: 18 },
            { label: 'Core Proof', startSec: 12, endSec: 30, purpose: 'Deliver concrete example', wordCountEst: 44 },
          ],
          visualLightingEditingStyle: 'Not directly inspected',
          storyStructure: 'Callout -> Promise -> Proof',
          whyItOutperformed: 'Fast momentum',
          reusableTakeaway: '[Callout] -> [Promise] -> [Proof]',
        },
      },
    },
    {
      callStructuredAiFn: async () => {
        compilerAiCalls += 1;
        return {};
      },
    }
  );
  assert.equal(compilerAiCalls, 0);
  assert.equal(v2Compiled.usedFallback, false);
  assert.ok(v2Compiled.latencyMs < 50, `Expected instant fast path, got ${v2Compiled.latencyMs}ms`);
  assert.equal(v2Compiled.structureContract.beatPlan.length, 3);

  // Beat 1 vs Beat 2 collision dedup (both helper and normalizeStructureContract)
  const collided = deduplicateAdjacentBeatJobs(
    [
      {
        index: 1,
        label: 'Opening Hook',
        timeRange: '0–4s',
        structuralJob: 'Deliver the opening callout AND the Time-Boxed Promise right away.',
        transitionToNext: 'Next',
        targetWordShare: 0.2,
        forbiddenDrift: 'None',
      },
      {
        index: 2,
        label: 'Time-Boxed Promise',
        timeRange: '4–10s',
        structuralJob: 'Give the Time-Boxed Promise explaining what the viewer gets in 30 seconds.',
        transitionToNext: 'Next',
        targetWordShare: 0.3,
        forbiddenDrift: 'None',
      },
      {
        index: 3,
        label: 'Proof',
        timeRange: '10–30s',
        structuralJob: 'Show concrete proof.',
        transitionToNext: 'End',
        targetWordShare: 0.5,
        forbiddenDrift: 'None',
      },
    ],
    'Beat 1 MUST deliver the opening callout AND state the Time-Boxed Promise.'
  );
  assert.equal(
    /time-boxed promise/i.test(collided.beatPlan[0].structuralJob),
    false,
    'Beat 1 structuralJob must not absorb Beat 2 Time-Boxed Promise'
  );
  assert.match(collided.beat1HookRule, /save "Time-Boxed Promise" strictly for Beat 2/i);

  const normalizedCollided = normalizeStructureContract(
    {
      ...v2Compiled.structureContract,
      beat1HookRule: 'Open with the Time-Boxed Promise right inside Beat 1.',
      beatPlan: [
        {
          index: 1,
          label: 'Opening Callout',
          timeRange: '0–4s',
          structuralJob: 'State the Time-Boxed Promise for the viewer.',
          transitionToNext: 'Next',
          targetWordShare: 0.3,
          forbiddenDrift: 'None',
        },
        {
          index: 2,
          label: 'Time-Boxed Promise',
          timeRange: '4–12s',
          structuralJob: 'State the Time-Boxed Promise for the viewer.',
          transitionToNext: 'End',
          targetWordShare: 0.7,
          forbiddenDrift: 'None',
        },
      ],
    },
    v2Compiled.structureContract
  );
  assert.match(normalizedCollided.beat1HookRule, /ONLY the immediate opening hook\/callout/i);
  assert.notEqual(
    normalizedCollided.beatPlan[0].structuralJob,
    normalizedCollided.beatPlan[1].structuralJob
  );
});

test('4. Non-destructive Critic Gate skips 80+ scripts, rejects regressions/new taboo/repeats, and syncs stage directions without ghost quotes', async () => {
  assert.equal(CRITIC_PASS_THRESHOLD_SCORE, 80);

  const baseScript = {
    title: 'Sharp Lighting Fix',
    subtitle: 'Test',
    goal: 'Teach lighting fix',
    category: 'Filmmaking',
    targetLength: '~35 seconds',
    targetDurationSeconds: 35,
    targetLengthSec: 35,
    episodeGoal: 'Teach lighting fix',
    format: 'talking_head',
    productionFormat: 'talking_head',
    full_spoken_script: '',
    audioDirection: '',
    studioSetup: { framingAndLighting: 'Window key light', bRollNeeded: 'Meter shot' },
    textHooks: [],
    activeOnScreenHook: 'FIX WINDOW LIGHT',
    hookAlternatives: [],
    caption: 'Natural caption',
    socialCaption: 'Natural caption',
    source: 'generated',
    productionStage: 'scripted',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    creativeBrief: { mode: 'from_scratch', answers: {}, targetDurationSec: 35, generatedAt: new Date().toISOString() },
    sections: [],
    timeline: [
      {
        id: 'b1',
        timeSegment: '0:00 – 0:07',
        section: 'Hook',
        spokenScript: 'Your broken lens is not why your skin tones look muddy on camera.',
        visualCue: 'Close-up face shot',
        deliveryNote: "Hit a crisp pause right after 'broken lens' before leaning in.",
        audioOrCutCue: "Pop SFX on 'broken lens'",
        onScreenText: 'BROKEN LENS MYTH',
        targetDurationSeconds: 7,
      },
      {
        id: 'b2',
        timeSegment: '0:07 – 0:21',
        section: 'Core Proof',
        spokenScript:
          'Overhead ceiling bulbs cast harsh green shadows under your eyes and flatten depth immediately before any color grade even touches the timeline.',
        visualCue: 'Overhead bulb comparison',
        deliveryNote: 'Conversational pace',
        audioOrCutCue: 'Whoosh transition',
        onScreenText: 'OVERHEAD SHADOWS',
        targetDurationSeconds: 14,
      },
      {
        id: 'b3',
        timeSegment: '0:21 – 0:35',
        section: 'Payoff',
        spokenScript:
          'Turn off the ceiling lights, sit forty-five degrees beside one bright window, and watch natural skin contrast snap right back without buying gear.',
        visualCue: 'Side-lit frame',
        deliveryNote: 'Calm confident close',
        audioOrCutCue: 'Clean stop',
        onScreenText: '45 DEGREE WINDOW',
        targetDurationSeconds: 14,
      },
    ],
  } as unknown as GeneratedBriefScript;

  // A) Score 81 with zero hard violations -> SKIP Stage 3 (0 revise calls)
  let reviseCalls = 0;
  const skippedOutcome = await runCriticAndBoundedRevisionGate(
    {
      stage1Script: baseScript,
      targetDurationSec: 25, // ~60w fits fixture cleanly
      tabooWords: ['game-changer'],
      applySurgicalRevisionToScript: (raw, prev) => applySurgicalRevisionToScript(raw, prev, 25),
    },
    {
      callCriticAiFn: async () => ({
        beat1HookFidelity: 18,
        beatJobAlignment: 20,
        transitionContinuity: 16,
        voiceAndAntiCliche: 12,
        violations: [{ beatIndex: 1, code: 'minor_polish', issue: 'Minor polish', concreteFix: 'Trim' }],
      }),
      callReviseAiFn: async () => {
        reviseCalls += 1;
        return { beats: [] };
      },
    }
  );
  // 18 + 20 + 16 + 12 + 15 = 81 >= 80
  assert.equal(skippedOutcome.qualityAudit.initialScore, 81);
  assert.equal(skippedOutcome.qualityAudit.revised, false);
  assert.equal(reviseCalls, 0, 'Stage 3 MUST be skipped when initialScore >= 80 with no hard violations');

  // B) Score 81 WITH taboo word leak -> MUST trigger Stage 3
  const tabooScript = {
    ...baseScript,
    timeline: baseScript.timeline.map((b, i) =>
      i === 0 ? { ...b, spokenScript: 'This camera trick is a total game-changer for muddy footage.' } : b
    ),
  };
  let tabooReviseCalls = 0;
  await runCriticAndBoundedRevisionGate(
    {
      stage1Script: tabooScript,
      targetDurationSec: 25,
      tabooWords: ['game-changer'],
      applySurgicalRevisionToScript: (raw, prev) => applySurgicalRevisionToScript(raw, prev, 25),
    },
    {
      callCriticAiFn: async () => ({
        beat1HookFidelity: 18,
        beatJobAlignment: 20,
        transitionContinuity: 16,
        voiceAndAntiCliche: 12,
        violations: [],
      }),
      callReviseAiFn: async () => {
        tabooReviseCalls += 1;
        return { beats: [] };
      },
    }
  );
  assert.equal(tabooReviseCalls, 1, 'Hard taboo violation must trigger Stage 3 even if score >= 80');

  // C) Reject revision when violations count does NOT strictly decrease
  let cCalls = 0;
  const rejectedSameViolations = await runCriticAndBoundedRevisionGate(
    {
      stage1Script: baseScript,
      targetDurationSec: 25,
      applySurgicalRevisionToScript: (raw, prev) => applySurgicalRevisionToScript(raw, prev, 25),
    },
    {
      callCriticAiFn: async () => {
        cCalls += 1;
        return cCalls === 1
          ? {
              beat1HookFidelity: 15,
              beatJobAlignment: 17,
              transitionContinuity: 15,
              voiceAndAntiCliche: 12,
              violations: [{ beatIndex: 1, code: 'drift', issue: 'Issue 1', concreteFix: 'Fix 1' }],
            }
          : {
              beat1HookFidelity: 22,
              beatJobAlignment: 22,
              transitionContinuity: 18,
              voiceAndAntiCliche: 14,
              violations: [{ beatIndex: 2, code: 'new_drift', issue: 'Issue 2', concreteFix: 'Fix 2' }],
            };
      },
      callReviseAiFn: async () => ({ beats: [] }),
    }
  );
  assert.equal(rejectedSameViolations.qualityAudit.revised, false);

  // D) Reject revision that introduces adjacent-beat phrase repetition
  let dCalls = 0;
  const rejectedRepeat = await runCriticAndBoundedRevisionGate(
    {
      stage1Script: baseScript,
      targetDurationSec: 25,
      applySurgicalRevisionToScript: (raw, prev) => applySurgicalRevisionToScript(raw, prev, 25),
    },
    {
      callCriticAiFn: async () => {
        dCalls += 1;
        return dCalls === 1
          ? {
              beat1HookFidelity: 14,
              beatJobAlignment: 17,
              transitionContinuity: 14,
              voiceAndAntiCliche: 12,
              violations: [{ beatIndex: 1, code: 'drift', issue: 'Issue 1', concreteFix: 'Fix' }],
            }
          : {
              beat1HookFidelity: 23,
              beatJobAlignment: 22,
              transitionContinuity: 18,
              voiceAndAntiCliche: 14,
              violations: [],
            };
      },
      callReviseAiFn: async () => ({
        beats: [
          {
            index: 1,
            spokenText: 'Stop blaming your camera because overhead ceiling bulbs cast harsh shadows.',
          },
          {
            index: 2,
            spokenText: 'Overhead ceiling bulbs cast harsh shadows under your eyes and ruin depth instantly.',
          },
          { index: 3, spokenText: baseScript.timeline[2].spokenScript },
        ],
      }),
    }
  );
  assert.equal(rejectedRepeat.qualityAudit.revised, false);

  // E) applySurgicalRevisionToScript updates all stage directions & scrubs stale ghost quotes
  const synced = applySurgicalRevisionToScript(
    {
      beats: [
        {
          index: 1,
          spokenText: 'Stop blaming your cheap lens for flat grey skin tones.',
          visualDirection: 'Close-up window side frame',
          // deliberately omit deliveryNote / audioOrCutCue / onScreenText to verify defensive reconciliation!
        },
      ],
    },
    baseScript,
    35
  );
  assert.equal(synced.timeline[0].deliveryNote?.includes("'broken lens'"), false);
  assert.equal(synced.timeline[0].audioOrCutCue?.includes("'broken lens'"), false);
  assert.equal(synced.timeline[0].onScreenText?.includes('BROKEN LENS'), false);
  assert.ok(synced.timeline[0].onScreenText && synced.timeline[0].onScreenText.length > 0);
  assert.equal(
    reconcileStaleCueQuotes("Pause right after 'deleted phrase' and don't rush.", 'Keep camera moving steadily.'),
    "Pause right after 'Keep camera' and don't rush."
  );
});

test('5. Word-proportional beat timestamps (~2.0-3.2 w/s) & natural coreOffers caption paraphrasing', () => {
  const counts = [10, 22, 33, 22]; // total = 87 words over 35s (~2.49 w/s)
  const alloc = allocateWordProportionalDurations(counts, 35);
  assert.equal(alloc.length, 4);
  assert.equal(alloc[0].startSec, 0);
  assert.equal(alloc[3].endSec, 35);
  const sumDur = alloc.reduce((acc, a) => acc + a.durationSec, 0);
  assert.equal(sumDur, 35);
  assert.deepEqual(
    alloc.map((a) => a.durationSec),
    [4, 9, 13, 9]
  );
  for (let i = 0; i < counts.length; i += 1) {
    const wps = counts[i] / alloc[i].durationSec;
    assert.ok(wps >= 2.0 && wps <= 3.2, `Beat ${i + 1} speaking pace out of range: ${wps.toFixed(2)} w/s`);
  }

  const reallocated = reallocateProportionalBeatTimestamps(
    counts.map((c, idx) => ({
      id: `b${idx}`,
      timeSegment: '0:00 – 0:07',
      section: `Beat ${idx + 1}`,
      visualCue: 'Cue',
      onScreenText: 'TXT',
      spokenScript: makeWords(c),
      targetDurationSeconds: 7,
    })),
    35
  );
  assert.equal(reallocated[0].targetDurationSeconds, 4);
  assert.equal(reallocated[2].targetDurationSeconds, 13);
  assert.equal(reallocated[2].timeSegment, '0:13 – 0:26');

  const prompt = buildScriptGenerationPrompt({
    brainCtx: makeMockBrainContext(),
    mode: 'from_scratch',
    answers: { subject: 'Simple side-window lighting trick' },
    hookResolution: {
      mode: 'reference_default',
      selectedHookText: '',
      promptInstruction: 'Natural opener.',
    },
    targetDurationSec: 35,
    shootStyle: 'Talking Head + B-Roll',
    endingStyle: 'comment_debate',
  });
  assert.match(prompt, /NEVER copy-paste raw coreOffers strings verbatim/i);
  assert.match(prompt, /Do NOT force a sales offer plug/i);

  const scrubbedCaption = sanitizeCaptionCoreOffers(
    'Join my Creator Lighting Lab (DM "LIGHT" / €99 cohort) to learn more!',
    'Creator Lighting Lab (DM "LIGHT" / €99 cohort)'
  );
  assert.equal(scrubbedCaption, 'Join my Creator Lighting Lab to learn more!');
});
