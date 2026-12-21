import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  CURRENT_REEL_ANALYSIS_VERSION,
  MULTIMODAL_REEL_ANALYSIS_VERSION,
  estimateDurationSecFromTranscript,
  extractStructuredBreakdownBeats,
  isValidCachedReelAiBreakdown,
  normalizeReelAiBreakdown,
} from '../src/types/reelsFeed.ts';
import {
  R2_MULTIMODAL_MAX_BYTES,
  analyzeReelWithAi,
  clearReelsServiceCachesForTests,
  fetchR2VideoBytesForAnalysis,
  getCachedReelAiBreakdown,
  resolveReelDurationSeconds,
  type GlobalReelRow,
} from '../src/services/reelsDatabaseService.ts';
import {
  FAST_STRUCTURED_LITE_MODEL,
  TASK_MAX_OUTPUT_TOKENS,
  TIER_2_CREATIVE_MODEL,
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
  inferCanonicalStructureArchetype,
  scaleBeatPlanToDuration,
} from './structureCompilerService.ts';
import {
  deduplicateAdjacentBeatJobs,
  normalizeStructureContract,
} from '../src/utils/provenStructureContract.ts';
import {
  CRITIC_MAX_OUTPUT_TOKENS,
  CRITIC_PASS_MIN_BEAT1_SCORE,
  CRITIC_PASS_MIN_VOICE_SCORE,
  CRITIC_PASS_THRESHOLD_SCORE,
  detectDeadAiIdioms,
  detectIncompleteBeat1OpenClause,
  gradeScriptAgainstContract,
  normalizeClockTimestampsInText,
  normalizeScriptClockTimestamps,
  runCriticAndBoundedRevisionGate,
} from './scriptCriticService.ts';
import {
  MATCH_REFERENCE_CTA_GOAL,
  allocateWordProportionalDurations,
  applySurgicalRevisionToScript,
  buildColdStartSpokenVoiceGuard,
  buildScriptGenerationPrompt,
  defaultLookupReferenceSignals,
  generateExpressAdaptedScript,
  normalizeReferenceVideoBlueprint,
  reallocateProportionalBeatTimestamps,
  reconcileStaleCueQuotes,
  resolveExpressCtaAlignment,
  resolveHonestAnalysisDepth,
  sanitizeCaptionCoreOffers,
  sanitizeScriptSubtitle,
  type GeneratedBriefScript,
} from './scriptBriefService.ts';
import { compileBrainPromptBlock, type CreatorBrainContext } from './creatorBrain.ts';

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

  // Legacy v1 cache guard HARD-INVALIDATES legacy rows across cache lookup, reference lookup, AND analyzeReelWithAi
  const legacyDirect = normalizeReelAiBreakdown({
    hookMechanics: 'Hook',
    reusableTakeaway: 'Sell origami courses to SaaS founders pipeline',
    pacingAndRetentionBeats: 'Legacy 1-paragraph blob',
  });
  assert.equal(legacyDirect?.reusableTakeaway, '');
  assert.deepEqual(legacyDirect?.pacingAndRetentionBeats, ['Legacy 1-paragraph blob']);
  assert.equal(isValidCachedReelAiBreakdown(legacyDirect), null, 'Legacy v1 row must fail strict v2+ cache guard');

  const legacyCached = await getCachedReelAiBreakdown(legacyShortcode, { supabase, env: {} });
  assert.equal(legacyCached, null, 'getCachedReelAiBreakdown MUST treat legacy v1 DNA-polluted rows as cache misses');

  const legacySignals = await defaultLookupReferenceSignals({
    userId: 'other-user-2',
    profileId: 'prof-2',
    referenceReel: { shortcode: legacyShortcode },
    supabaseClient: supabase,
  });
  assert.equal(legacySignals.aiBreakdown, null, 'defaultLookupReferenceSignals MUST ignore legacy v1 poisoned rows');
  assert.equal(legacySignals.durationSec, 75);

  // Calling analyzeReelWithAi WITHOUT force on legacy v1 row MUST miss cache and overwrite poisoned DB row
  let legacyReanalyzeCalls = 0;
  const healedLegacyRes = await analyzeReelWithAi(
    legacyShortcode,
    {},
    {
      supabase,
      env: {},
      executeReelAnalysisAi: async () => {
        legacyReanalyzeCalls += 1;
        return {
          detectedFormat: 'talking_head_broll',
          hookMechanics: 'Direct opening contrast hook.',
          openLoopMechanic: 'Opens tension in Beat 1 and resolves in Beat 3.',
          extractedCtaMechanic: { type: 'hard_cut_none', description: 'Ends crisply on final takeaway.' },
          pacingAndRetentionBeats: [
            { label: 'Hook', startSec: 0, endSec: 3, purpose: 'Stop scroll', hookOrTransitionCue: 'Cut fast', wordCountEst: 8 },
            { label: 'Proof', startSec: 3, endSec: 55, purpose: 'Deliver proof', hookOrTransitionCue: 'Tighten cadence', wordCountEst: 130 },
            { label: 'Payoff', startSec: 55, endSec: 75, purpose: 'Close loop', hookOrTransitionCue: 'Hard cut', wordCountEst: 58 },
          ],
          visualLightingEditingStyle: 'Inferred from transcript only; visual framing not directly inspected.',
          storyStructure: 'Contrast -> Proof -> Payoff',
          whyItOutperformed: 'Clear tension and fast pacing.',
          reusableTakeaway: '[Contrast hook] -> [Concrete proof] -> [Clean payoff].',
        };
      },
    }
  );
  assert.equal(legacyReanalyzeCalls, 1, 'Legacy v1 cache row MUST trigger fresh re-analysis without force=true');
  assert.equal(healedLegacyRes.cached, false);
  assert.equal(healedLegacyRes.breakdown.analysisVersion, CURRENT_REEL_ANALYSIS_VERSION);
  assert.equal(healedLegacyRes.breakdown.dnaAgnostic, true);
  assert.equal(healedLegacyRes.breakdown.reusableTakeaway.toLowerCase().includes('origami'), false);
  const healedCacheHit = await getCachedReelAiBreakdown(legacyShortcode, { supabase, env: {} });
  assert.ok(healedCacheHit, 'Freshly overwritten v2 row MUST now be a valid cache hit');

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

  // A) Score 84 with Beat 1 >= 20, Voice >= 13, and zero high/hard violations -> SKIP Stage 3 (0 revise calls)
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
        beat1HookFidelity: 20,
        beatJobAlignment: 20,
        transitionContinuity: 16,
        voiceAndAntiCliche: 13,
        violations: [{ beatIndex: 1, code: 'minor_polish', severity: 'low', issue: 'Minor polish', concreteFix: 'Trim' }],
      }),
      callReviseAiFn: async () => {
        reviseCalls += 1;
        return { beats: [] };
      },
    }
  );
  // 20 + 20 + 16 + 13 + 15 = 84 >= 80
  assert.equal(skippedOutcome.qualityAudit.initialScore, 84);
  assert.equal(skippedOutcome.qualityAudit.revised, false);
  assert.equal(reviseCalls, 0, 'Stage 3 MUST be skipped when initialScore >= 80, Beat 1 >= 20, Voice >= 13, and no high/hard violations');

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

test('6. Sprint A Part 1 — R2 multimodal (<=14MB -> v3 visualBlueprint) vs >14MB fallback, duration_seconds, and deep_analysis_json hydration', async () => {
  clearReelsServiceCachesForTests();

  const mmShortcode = 'R2MMVIDEO01';
  const bigShortcode = 'R2BIGVIDEO2';
  const deepShortcode = 'DEEPJSON003';

  const supabase = makeMockReelsSupabase({
    [mmShortcode]: {
      shortcode: mmShortcode,
      creator_handle: 'visual_director',
      title: 'Stop over-lighting your bedroom shoots',
      caption: 'One key light and negative fill.',
      permalink: `https://www.instagram.com/reel/${mmShortcode}/`,
      thumb_r2_url: null,
      video_r2_url: 'https://cdn.example.r2.dev/reels/r2mmvideo01.mp4',
      video_cached: true,
      views: 420000,
      likes: 24000,
      comments: 610,
      outlier_score: 7.4,
      engagement_rate: 5.86,
      duration_seconds: 62,
      posted_at: '2026-11-01T00:00:00.000Z',
      last_stats_refresh_at: '2026-11-01T00:00:00.000Z',
      transcript: 'Stop blasting front light. Turn off overhead lamps and angle one softbox forty five degrees off axis so shadows sculpt depth across the face.',
      ai_breakdown: null,
    },
    [bigShortcode]: {
      shortcode: bigShortcode,
      creator_handle: 'long_filmmaker',
      title: 'Oversized 20MB reel',
      caption: 'Long form visual tutorial',
      permalink: `https://www.instagram.com/reel/${bigShortcode}/`,
      thumb_r2_url: null,
      video_r2_url: 'https://cdn.example.r2.dev/reels/oversized.mp4',
      video_cached: true,
      views: 150000,
      likes: 8000,
      comments: 210,
      outlier_score: 4.1,
      engagement_rate: 5.47,
      duration_seconds: 79,
      posted_at: '2026-11-01T00:00:00.000Z',
      last_stats_refresh_at: '2026-11-01T00:00:00.000Z',
      transcript: makeWords(180),
      ai_breakdown: null,
    },
    [deepShortcode]: {
      shortcode: deepShortcode,
      creator_handle: 'vault_saved_creator',
      title: 'Deep analyzed vault reel',
      caption: 'Saved with deep analysis JSON',
      permalink: `https://www.instagram.com/reel/${deepShortcode}/`,
      thumb_r2_url: null,
      video_r2_url: 'https://cdn.example.r2.dev/reels/deep.mp4',
      video_cached: true,
      views: 310000,
      likes: 15000,
      comments: 400,
      outlier_score: 6.2,
      engagement_rate: 4.97,
      duration_seconds: 79,
      posted_at: '2026-11-01T00:00:00.000Z',
      last_stats_refresh_at: '2026-11-01T00:00:00.000Z',
      transcript: null,
      ai_breakdown: null,
      deep_analysis_json: {
        transcript: 'Here is how a 79 second reel keeps viewers locked through the final beat.',
        onScreenText: ['79s RETENTION LOOP'],
        hookMechanic: {
          type: 'Curiosity Loop Opener',
          openingLine: 'Here is how a 79 second reel keeps viewers locked.',
          whyItStopsScroll: 'Promises a clear structural payoff.',
          first3SecVisual: 'Tight close-up with snap zoom.',
        },
        beats: [
          { index: 1, label: 'Hook', startSec: 0, endSec: 2, summary: 'Fast cold open', visualAction: 'Snap zoom', retentionRole: 'Scroll stop' },
          { index: 2, label: 'Escalation', startSec: 2, endSec: 65, summary: 'Layered examples', visualAction: 'B-roll cuts', retentionRole: 'Hold attention' },
          { index: 3, label: 'Payoff', startSec: 65, endSec: 79, summary: 'Close loop', visualAction: 'Return to A-cam', retentionRole: 'Reward viewer' },
        ],
        category: 'Storytelling',
        tags: ['retention', 'pacing'],
        productionSpecs: {
          pacing: 'Fast 2.5s cut rhythm',
          lighting: 'Moody side window key',
          framing: 'Tight chest-up medium close-up',
          audioStyle: 'Crisp close-mic voice with subtle riser SFX',
          videoFormat: 'talking_head_broll',
        },
        viralFormula: 'Fast 2s open loop -> escalating 3-step proof -> clean payoff close.',
        analysisDepth: 'full_multimodal',
      },
    },
  });

  // 1) R2 fetch byte guard aborts when Content-Length > 14MB
  const oversizedFetchResult = await fetchR2VideoBytesForAnalysis(
    'https://cdn.example.r2.dev/reels/oversized.mp4',
    {
      maxBytes: R2_MULTIMODAL_MAX_BYTES,
      fetchImpl: (async () =>
        new Response(new Uint8Array(64), {
          status: 200,
          headers: {
            'content-type': 'video/mp4',
            'content-length': String(R2_MULTIMODAL_MAX_BYTES + 1024),
          },
        })) as typeof fetch,
    }
  );
  assert.equal(oversizedFetchResult, null, 'fetchR2VideoBytesForAnalysis MUST reject Content-Length > 14MB');

  // 2) R2 fetch succeeds cleanly when <= 14MB
  const smallPayload = new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]);
  const okFetchResult = await fetchR2VideoBytesForAnalysis(
    'https://cdn.example.r2.dev/reels/r2mmvideo01.mp4',
    {
      maxBytes: R2_MULTIMODAL_MAX_BYTES,
      fetchImpl: (async () =>
        new Response(smallPayload, {
          status: 200,
          headers: { 'content-type': 'video/mp4', 'content-length': String(smallPayload.byteLength) },
        })) as typeof fetch,
    }
  );
  assert.ok(okFetchResult);
  assert.equal(okFetchResult.byteLength, smallPayload.byteLength);
  assert.equal(okFetchResult.mimeType, 'video/mp4');

  // 3) analyzeReelWithAi attaches video bytes -> analysisVersion=3, hasVisualFrames=true, full_multimodal, gemini-3.8-flash, real visualBlueprint
  let capturedMmModel: string | undefined;
  let capturedMmHasVisual = false;
  let capturedMmBytes = 0;
  const mmRes = await analyzeReelWithAi(
    mmShortcode,
    {},
    {
      supabase,
      env: {},
      fetchR2VideoFn: async () => okFetchResult,
      executeReelAnalysisAi: async ({ hasVisualFrames, inlineVideo, modelOverride }) => {
        capturedMmHasVisual = Boolean(hasVisualFrames);
        capturedMmBytes = inlineVideo?.byteLength ?? 0;
        capturedMmModel = modelOverride;
        return {
          detectedFormat: 'talking_head_broll',
          hookMechanics: 'Immediate negative-command opener paired with a high-contrast lighting before/after cut.',
          openLoopMechanic: 'Promises a single off-axis lighting fix in Beat 1 and reveals the shadow contrast in Beat 3.',
          extractedCtaMechanic: {
            type: 'self_dm_share',
            description: 'Tells viewers to send the reel to themselves before their next shoot.',
          },
          pacingAndRetentionBeats: [
            { label: 'Cold Open Hook', startSec: 0, endSec: 2, purpose: 'Deliver crisp 4-word negative command.', hookOrTransitionCue: 'Cut on motion', wordCountEst: 4 },
            { label: 'Setup & Proof', startSec: 2, endSec: 50, purpose: 'Walk through the lighting placement shift.', hookOrTransitionCue: 'Show side angle', wordCountEst: 110 },
            { label: 'Result & Self-DM Close', startSec: 50, endSec: 62, purpose: 'Reveal contrast and prompt self-DM.', hookOrTransitionCue: 'Hold final frame', wordCountEst: 26 },
          ],
          visualLightingEditingStyle: 'Tight medium close-up with 45-degree softbox key and warm/cool separation.',
          visualBlueprint: {
            shotCountEst: 9,
            dominantFraming: 'Medium close-up at eye level',
            cameraMotionStyle: 'Static A-cam with slow push-in B-roll inserts',
            lightingAndColorMood: 'High-contrast directional key with negative fill',
            cutCadenceSec: 2.8,
            onScreenTextStyle: 'Bold uppercase kinetic 3-word captions',
            audioStyle: 'Close-mic dialogue with crisp whoosh transitions',
          },
          storyStructure: 'Negative Command -> Mechanism Demo -> Self-DM Close',
          whyItOutperformed: 'Visual proof inside 2 seconds paired with a save/share trigger.',
          reusableTakeaway: '[2s negative command] -> [Show single physical tweak] -> [Self-DM closing trigger].',
        };
      },
    }
  );
  assert.equal(capturedMmHasVisual, true);
  assert.equal(capturedMmBytes, smallPayload.byteLength);
  assert.equal(capturedMmModel, TIER_2_CREATIVE_MODEL);
  assert.equal(mmRes.breakdown.analysisVersion, MULTIMODAL_REEL_ANALYSIS_VERSION);
  assert.equal(mmRes.breakdown.hasVisualFrames, true);
  assert.equal(mmRes.breakdown.analysisDepth, 'full_multimodal');
  assert.equal(mmRes.breakdown.estimatedDurationSec, 62, 'MUST read real global_reels.duration_seconds column');
  assert.equal(mmRes.breakdown.detectedFormat, 'talking_head');
  assert.equal(mmRes.breakdown.visualBlueprint?.shotCountEst, 9);
  assert.equal(mmRes.breakdown.extractedCtaMechanic?.type, 'self_dm_share');
  assert.ok(mmRes.breakdown.openLoopMechanic?.includes('Beat 1'));

  // 4) Oversized R2 video (>14MB) falls back gracefully to text-only v2 with visualBlueprint=null
  const bigRes = await analyzeReelWithAi(
    bigShortcode,
    {},
    {
      supabase,
      env: {},
      fetchR2VideoFn: async () => null,
      executeReelAnalysisAi: async ({ hasVisualFrames }) => {
        assert.equal(hasVisualFrames, false);
        return {
          detectedFormat: 'talking_head',
          hookMechanics: 'Curiosity opener.',
          openLoopMechanic: 'Opens question in Beat 1 and closes at the end.',
          extractedCtaMechanic: { type: 'hard_cut_none', description: 'Clean hard cut.' },
          pacingAndRetentionBeats: [
            { label: 'Hook', startSec: 0, endSec: 4, purpose: 'Stop scroll', hookOrTransitionCue: 'Move fast', wordCountEst: 10 },
            { label: 'Body', startSec: 4, endSec: 79, purpose: 'Deliver breakdown', hookOrTransitionCue: 'Close cleanly', wordCountEst: 170 },
          ],
          visualLightingEditingStyle: 'Inferred from transcript only; visual framing not directly inspected.',
          // Even if an AI tries to hallucinate a visualBlueprint during text-only mode, normalizer MUST strip it to null
          visualBlueprint: { shotCountEst: 99, dominantFraming: 'Hallucinated drone shot', cameraMotionStyle: 'fpv', lightingAndColorMood: 'neon', cutCadenceSec: 1, onScreenTextStyle: 'none', audioStyle: 'trap' },
          storyStructure: 'Hook -> Breakdown',
          whyItOutperformed: 'Clear pacing.',
          reusableTakeaway: '[Hook] -> [Breakdown].',
        };
      },
    }
  );
  assert.equal(bigRes.breakdown.analysisVersion, CURRENT_REEL_ANALYSIS_VERSION);
  assert.equal(bigRes.breakdown.hasVisualFrames, false);
  assert.equal(bigRes.breakdown.analysisDepth, 'transcript_only');
  assert.equal(bigRes.breakdown.visualBlueprint, null, 'Text-only analysis MUST never retain a fabricated visualBlueprint');
  assert.equal(bigRes.breakdown.estimatedDurationSec, 79);

  // 5) defaultLookupReferenceSignals reads real duration_seconds AND deep_analysis_json
  const deepSignals = await defaultLookupReferenceSignals({
    userId: 'u-deep',
    profileId: 'p-deep',
    referenceReel: { shortcode: deepShortcode },
    supabaseClient: supabase,
  });
  assert.equal(deepSignals.durationSec, 79);
  assert.ok(deepSignals.deepAnalysis, 'defaultLookupReferenceSignals MUST hydrate gr.deep_analysis_json');
  assert.equal(deepSignals.deepAnalysis?.analysisDepth, 'full_multimodal');
  assert.ok(deepSignals.transcript.includes('79 second reel'));
  assert.equal(
    resolveReelDurationSeconds({ duration_seconds: 79, duration_sec: 35, transcript: null }),
    79,
    'duration_seconds MUST take precedence over legacy duration_sec'
  );
});

test('7. Sprint A Part 2 — Compiler strips verbatim quotes, preserves real hookMechanics + canonical archetype, scales 79s beat plan, preserves Express blueprint signals & unifies prompt spec', async () => {
  clearStructureContractCacheForTests();

  const breakdownWithSourceQuotes = normalizeReelAiBreakdown({
    analysisVersion: 3,
    dnaAgnostic: true,
    hasVisualFrames: true,
    analysisDepth: 'full_multimodal',
    estimatedDurationSec: 25,
    detectedFormat: 'talking_head_broll',
    hookMechanics:
      'Opens with a rapid 5-step countdown contradiction ("Stop editing wedding highlight reels like 2018") that creates immediate curiosity tension.',
    openLoopMechanic: '5-step escalating countdown promised in Beat 1 and closed in Beat 3.',
    extractedCtaMechanic: {
      type: 'self_dm_share',
      description: 'Prompts viewers to send the reel to themselves for their next edit session.',
    },
    visualBlueprint: {
      shotCountEst: 10,
      dominantFraming: 'Medium close-up A-cam + timeline B-roll',
      cameraMotionStyle: 'Locked A-cam with punch-in cuts',
      lightingAndColorMood: 'Warm desk lamp practical + cool shadow fill',
      cutCadenceSec: 2.4,
      onScreenTextStyle: 'Clean white bold step numbers',
      audioStyle: 'Direct close-mic voiceover with crisp riser hits',
    },
    pacingAndRetentionBeats: [
      {
        label: 'Cold Open Countdown',
        startSec: 0,
        endSec: 3,
        purpose: 'Promise a 5-step sequence with zero preamble.',
        hookOrTransitionCue: 'Say "Stop editing wedding highlight reels like 2018" and snap to step 1.',
        wordCountEst: 10,
      },
      {
        label: 'Escalating 5-Step Breakdown',
        startSec: 3,
        endSec: 20,
        purpose: 'Deliver five tightening steps where each builds stakes on the previous one.',
        hookOrTransitionCue: 'Drop "Here is the LUT pack trick nobody talks about" right before step 4.',
        wordCountEst: 55,
      },
      {
        label: 'Final Payoff & Self-DM Trigger',
        startSec: 20,
        endSec: 25,
        purpose: 'Close the 5th step and trigger a self-DM bookmark.',
        hookOrTransitionCue: 'Say "DM this to yourself before Friday" and hard cut.',
        wordCountEst: 15,
      },
    ],
    visualLightingEditingStyle: 'Crisp desk lighting with 2.4s cut cadence.',
    storyStructure: '5-step escalating countdown loop with self-DM bookmark close.',
    whyItOutperformed: 'High completion rate driven by numbered open loop.',
    reusableTakeaway: '[5-step countdown opener] -> [Escalating numbered proof] -> [Self-DM close].',
  })!;

  const compiled = await compileStructureContract({
    sourceType: 'vault_reel',
    targetDurationSec: 79,
    referenceReel: {
      shortcode: 'CLEAN79',
      creatorHandle: 'wedding_editor_ref',
      durationSec: 79,
      aiBreakdown: breakdownWithSourceQuotes,
    },
  });

  const contract = compiled.structureContract;
  // 1) Zero hardcoded 'vault_adaptation'
  assert.notEqual(contract.structureArchetype, 'vault_adaptation');
  assert.equal(contract.structureArchetype, 'numbered_steps_loop');
  assert.equal(inferCanonicalStructureArchetype(breakdownWithSourceQuotes), 'numbered_steps_loop');

  // 2) Zero verbatim source transcript quotes leaked into transitionToNext
  for (const beat of contract.beatPlan) {
    assert.equal(
      beat.transitionToNext.includes('wedding highlight reels'),
      false,
      `transitionToNext must NEVER copy verbatim hookOrTransitionCue: ${beat.transitionToNext}`
    );
    assert.equal(beat.transitionToNext.includes('LUT pack trick'), false);
    assert.equal(beat.transitionToNext.includes('DM this to yourself before Friday'), false);
  }

  // 3) beat1HookRule preserves real abstract hookMechanics AND anti-overlap Beat 2 boundary
  assert.match(contract.beat1HookRule, /Deliver Beat 1 using this hook mechanic:/i);
  assert.match(contract.beat1HookRule, /5-step countdown contradiction/i);
  assert.equal(contract.beat1HookRule.includes('wedding highlight reels'), false);
  assert.match(contract.beat1HookRule, /Stop before entering Beat 2's job/i);

  // 4) 79s duration scaling — final beat ends at 1:19 (never 25s and never 0:79!)
  const lastTimeRange = contract.beatPlan[contract.beatPlan.length - 1].timeRange;
  assert.ok(lastTimeRange.endsWith('1:19'), `Expected 79s beatPlan to end at 1:19, got ${lastTimeRange}`);
  assert.equal(lastTimeRange.includes('0:79'), false);

  const scaledDirect = scaleBeatPlanToDuration(contract.beatPlan, 79);
  assert.ok(scaledDirect[scaledDirect.length - 1].timeRange.endsWith('1:19'));

  // 5) Express Adapt threads real openLoops, patternInterrupts, tonalRegister, cta AND unified VIRAL STRUCTURE TRANSFER SPEC prompt
  let capturedGeneratePrompt = '';
  const expressOutcome = await generateExpressAdaptedScript(
    {
      userId: 'u-express-1',
      profileId: 'p-express-1',
      topic: 'How I color-grade moody travel films in 5 fast steps',
      deliveryFormat: 'Talking Head + B-Roll',
      videoGoal: 'Save & Share',
      referenceReel: {
        shortcode: 'CLEAN79',
        creatorHandle: 'wedding_editor_ref',
        durationSec: 79,
        transcript: makeWords(190),
        aiBreakdown: breakdownWithSourceQuotes,
      },
    },
    {
      buildBrainContextFn: async () => makeMockBrainContext(),
      lookupReferenceSignalsFn: async () => ({
        caption: '5 step reel',
        transcript: makeWords(190),
        aiBreakdown: breakdownWithSourceQuotes,
        viralPatternMechanics: null,
        durationSec: 79,
        views: 300000,
        likes: 14000,
        comments: 300,
        outlierMultiplier: 6.1,
        creatorHandle: 'wedding_editor_ref',
        title: '5 step reel',
        shortcode: 'CLEAN79',
        hasDissection: true,
      }),
      callStructuredAiFn: async ({ prompt }) => {
        capturedGeneratePrompt = prompt;
        return {
          title: '5-Step Moody Travel Color Grade',
          subtitle: 'Creator · 79s Brief',
          episodeGoal: 'Teach a crisp 5-step color grading workflow.',
          audioDirection: 'Clean close-mic dialogue through 0:79.',
          studioSetup: { framingLighting: 'Side window light', bRollNeeded: 'Before/after clips' },
          activeOnScreenHook: '5-STEP MOODY COLOR GRADE',
          hookAlternatives: ['FIX FLAT TRAVEL LOG FOOTAGE'],
          beats: [
            {
              label: 'Cold Open Countdown',
              startSec: 0,
              endSec: 10,
              spokenText: 'Five steps turn flat travel log footage into rich cinema in under three minutes.',
              deliveryNote: 'Direct eye contact, crisp cadence.',
              visualDirection: 'Before/after split on Beat 1.',
              audioOrCutCue: 'Cut at 0:10 into Step 1.',
              onScreenText: '5-STEP COLOR GRADE',
            },
            {
              label: 'Escalating 5-Step Breakdown',
              startSec: 10,
              endSec: 64,
              spokenText:
                'Step one is balancing exposure before touching saturation so highlights never clip. Step two pulls your midtones slightly down for natural contrast. Step three warms skin tones while keeping shadows cool and clean. Step four adds subtle halation around window highlights so edges feel organic instead of sharp digital video. Step five matches every clip on the timeline with one shared adjustment node so the entire sequence breathes together without jarring color jumps between outdoor sunlight and dim café interiors.',
              deliveryNote: 'Steady pace across each numbered step.',
              visualDirection: 'Screen grabs of each color node.',
              audioOrCutCue: 'Subtle whoosh on each step number.',
              onScreenText: 'STEPS 1 TO 5',
            },
            {
              label: 'Final Payoff & Self-DM Trigger',
              startSec: 64,
              endSec: 79,
              spokenText:
                'Compare the raw log clip next to this five-node grade and send this to yourself so you have the exact order ready on your next travel edit.',
              deliveryNote: 'Warm confident close.',
              visualDirection: 'Full-screen graded travel clip.',
              audioOrCutCue: 'End cleanly at 0:79.',
              onScreenText: 'SEND TO YOURSELF',
            },
          ],
          socialCaption: 'Five repeatable color grading steps for moody travel footage.',
        };
      },
      criticDeps: {
        callCriticAiFn: async () => ({
          beat1HookFidelity: 23,
          beatJobAlignment: 23,
          transitionContinuity: 18,
          voiceAndAntiCliche: 14,
          violations: [],
        }),
      },
    }
  );

  // Verify unified VIRAL STRUCTURE TRANSFER SPEC block (zero duplicate ACTIVE STRUCTURE CONTRACT + FULL REFERENCE VIDEO BLUEPRINT)
  assert.ok(capturedGeneratePrompt.includes('VIRAL STRUCTURE TRANSFER SPEC'));
  assert.equal(capturedGeneratePrompt.includes('ACTIVE STRUCTURE CONTRACT'), false);
  assert.equal(capturedGeneratePrompt.includes('FULL REFERENCE VIDEO BLUEPRINT'), false);
  assert.ok(capturedGeneratePrompt.includes('5-step escalating countdown promised in Beat 1'));
  assert.ok(capturedGeneratePrompt.includes('self_dm_share'));
  assert.ok(capturedGeneratePrompt.includes('1:19'));
  assert.equal(capturedGeneratePrompt.includes('wedding highlight reels'), false);

  // Verify Express blueprint did NOT wipe openLoops / patternInterrupts / cta
  const savedBp = expressOutcome.script.creativeBrief?.referenceBlueprint;
  assert.ok(savedBp);
  assert.ok(savedBp.storytellingAndRetention.openLoops.length > 0);
  assert.ok(savedBp.storytellingAndRetention.patternInterrupts.length > 0);
  assert.equal(savedBp.cta.type, 'self_dm_share');

  // Verify impossible clock `0:79` in AI output was deterministically normalized to `1:19`!
  assert.equal(expressOutcome.script.audioDirection?.includes('0:79'), false);
  assert.ok(expressOutcome.script.audioDirection?.includes('1:19'));
  assert.equal(expressOutcome.script.timeline[2].audioOrCutCue?.includes('0:79'), false);
  assert.ok(expressOutcome.script.timeline[2].audioOrCutCue?.includes('1:19'));
});

test('8. Sprint A Part 3 — Critic Gate 3072 token cap, compact retry, Beat 1 >= 20 / Voice >= 13 / high-severity enforcement, and non-fake fail-open', async () => {
  assert.ok(CRITIC_MAX_OUTPUT_TOKENS >= 3072);
  assert.equal(TASK_MAX_OUTPUT_TOKENS['script-critic'], 3072);
  assert.equal(CRITIC_PASS_MIN_BEAT1_SCORE, 20);
  assert.equal(CRITIC_PASS_MIN_VOICE_SCORE, 13);

  const cleanScript = {
    title: 'Clean Lighting Breakdown',
    timeline: [
      {
        section: 'Hook',
        timeSegment: '0:00 – 0:04',
        spokenScript: 'Turn off your ceiling lamp right now if your skin looks muddy on camera.',
      },
      {
        section: 'Proof',
        timeSegment: '0:04 – 0:20',
        spokenScript:
          'Overhead bulbs cast dark shadows under your eyes and flatten depth. Stand forty five degrees beside a bright window instead and watch the far cheek fall into soft cinematic shadow immediately.',
      },
      {
        section: 'Close',
        timeSegment: '0:20 – 0:25',
        spokenScript: 'Test that angle on one clip before spending a dollar on new lights.',
      },
    ],
  };

  // 1) Beat 1 = 19 (< 20) MUST FAIL even when totalScore >= 80
  const lowBeat1 = await gradeScriptAgainstContract(
    { script: cleanScript, targetDurationSec: 25 },
    {
      callCriticAiFn: async ({ maxOutputTokens }) => {
        assert.ok((maxOutputTokens ?? 0) >= 3072);
        return {
          beat1HookFidelity: 19,
          beatJobAlignment: 24,
          transitionContinuity: 19,
          voiceAndAntiCliche: 14,
          violations: [],
        };
      },
    }
  );
  assert.ok(lowBeat1.score >= 80);
  assert.equal(lowBeat1.passed, false, 'beat1HookFidelity < 20 MUST fail Critic Gate even if totalScore >= 80');

  // 2) Voice = 12 (< 13) MUST FAIL even when totalScore >= 80
  const lowVoice = await gradeScriptAgainstContract(
    { script: cleanScript, targetDurationSec: 25 },
    {
      callCriticAiFn: async () => ({
        beat1HookFidelity: 23,
        beatJobAlignment: 24,
        transitionContinuity: 19,
        voiceAndAntiCliche: 12,
        violations: [],
      }),
    }
  );
  assert.ok(lowVoice.score >= 80);
  assert.equal(lowVoice.passed, false, 'voiceAndAntiCliche < 13 MUST fail Critic Gate even if totalScore >= 80');

  // 3) Any high-severity LLM violation MUST FAIL even when score >= 85
  const highSevFail = await gradeScriptAgainstContract(
    { script: cleanScript, targetDurationSec: 25 },
    {
      callCriticAiFn: async () => ({
        beat1HookFidelity: 23,
        beatJobAlignment: 23,
        transitionContinuity: 18,
        voiceAndAntiCliche: 14,
        violations: [
          {
            beatIndex: 2,
            code: 'beat_job_drift',
            severity: 'high',
            issue: 'Beat 2 skipped the core contrast.',
            concreteFix: 'Restore the contrast.',
          },
        ],
      }),
    }
  );
  assert.equal(highSevFail.passed, false, 'Any high-severity violation MUST fail Critic Gate');

  // 4) Malformed/truncated first Critic response triggers 1 compact retry before failing open
  let criticAttempts = 0;
  let sawCompactRetry = false;
  const retriedRes = await gradeScriptAgainstContract(
    { script: cleanScript, targetDurationSec: 25 },
    {
      callCriticAiFn: async ({ isCompactRetry }) => {
        criticAttempts += 1;
        if (criticAttempts === 1) {
          throw new Error('Unexpected end of JSON input');
        }
        sawCompactRetry = Boolean(isCompactRetry);
        return {
          beat1HookFidelity: 22,
          beatJobAlignment: 22,
          transitionContinuity: 18,
          voiceAndAntiCliche: 14,
          violations: [],
        };
      },
    }
  );
  assert.equal(criticAttempts, 2);
  assert.equal(sawCompactRetry, true);
  assert.equal(retriedRes.failedOpen, false);
  assert.equal(retriedRes.passed, true);

  // 5) When BOTH Critic attempts fail open on a script with deterministic violations (clichés),
  // Critic MUST NOT rubber-stamp fake 88/100 pass — it MUST return passed=false so Stage 3 triggers!
  const clicheScript = {
    title: 'Cliché Script',
    timeline: [
      {
        section: 'Hook',
        timeSegment: '0:00 – 0:05',
        spokenScript: 'Stop reinventing the wheel when you edit travel reels at home.',
      },
      {
        section: 'Body',
        timeSegment: '0:05 – 0:20',
        spokenScript:
          'Let your preset pack do the heavy lifting so you can run it on autopilot every single week without wasting hours color grading raw footage manually.',
      },
      {
        section: 'Close',
        timeSegment: '0:20 – 0:25',
        spokenScript: 'The math doesn\'t lie, and follow for more tips.',
      },
    ],
  };

  const failOpenWithCliches = await gradeScriptAgainstContract(
    {
      script: clicheScript,
      targetDurationSec: 25,
      targetCtaType: 'self_dm_share',
    },
    {
      callCriticAiFn: async () => {
        throw new Error('503 Critic unavailable');
      },
    }
  );
  assert.equal(failOpenWithCliches.failedOpen, true);
  assert.equal(failOpenWithCliches.passed, false, 'Fail-open MUST NOT pass when deterministic cliché violations exist');
  assert.ok(failOpenWithCliches.score < 80);
  assert.ok(failOpenWithCliches.violations.some((v) => v.code === 'voice_cliche'));
});

test('9. Sprint A Part 3 — Deterministic validators: clock 0:79->1:19 normalization, dead AI idiom detector, and incomplete Beat 1 open-clause detector', () => {
  // 1) Clock timestamp formatter fixes impossible 0:79 -> 1:19, 0:60 -> 1:00, 1:75 -> 2:15
  assert.equal(normalizeClockTimestampsInText('Cut smoothly from 0:64 to 0:79.'), 'Cut smoothly from 1:04 to 1:19.');
  assert.equal(normalizeClockTimestampsInText('Hold beat at 0:60 and fade by 1:75.'), 'Hold beat at 1:00 and fade by 2:15.');
  const normalizedScript = normalizeScriptClockTimestamps({
    audioDirection: 'Drop beat at 0:62 and end at 0:79',
    timeline: [
      {
        timeSegment: '0:60 – 0:79',
        audioOrCutCue: 'Hard cut at 0:79',
        visualCue: 'Zoom out by 0:72',
        deliveryNote: 'Finish cleanly before 0:79',
      },
    ],
    sections: [{ timecode: '0:60 – 0:79', visual_cue: 'End at 0:79', delivery_note: 'Pause 0:65' }],
  });
  assert.equal(normalizedScript.audioDirection, 'Drop beat at 1:02 and end at 1:19');
  assert.equal(normalizedScript.timeline?.[0].timeSegment, '1:00 – 1:19');
  assert.equal(normalizedScript.timeline?.[0].audioOrCutCue, 'Hard cut at 1:19');
  assert.equal(normalizedScript.timeline?.[0].visualCue, 'Zoom out by 1:12');
  assert.equal(normalizedScript.timeline?.[0].deliveryNote, 'Finish cleanly before 1:19');
  assert.equal(normalizedScript.sections?.[0].timecode, '1:00 – 1:19');

  // 2) Dead AI idiom detector catches all targeted clichés + unsolicited follow CTA
  const idiomHits = detectDeadAiIdioms(
    [
      'Stop reinventing the wheel every week.',
      'Let templates do the heavy lifting while you run it on autopilot.',
      "The proof doesn't lie, and follow for more.",
    ],
    'self_dm_share'
  );
  assert.ok(idiomHits.length >= 5, `Expected >= 5 cliché violations, got ${idiomHits.length}`);
  assert.ok(idiomHits.every((v) => v.code === 'voice_cliche' && v.severity === 'high'));

  // Clean human script triggers zero dead AI idioms
  const cleanHits = detectDeadAiIdioms(
    [
      'Shut off your overhead lamp before you hit record.',
      'Step beside one window at forty five degrees so the shadows sculpt your face naturally.',
      'Send this to yourself before your next shoot.',
    ],
    'self_dm_share'
  );
  assert.equal(cleanHits.length, 0);

  // 3) Incomplete Beat 1 open-clause detector flags unresolved referents that Beat 2 doesn't reveal
  const unresolvedHit = detectIncompleteBeat1OpenClause(
    'This one habit changed my entire workflow last year.',
    'Creators spend way too much money on lenses every summer.'
  );
  assert.ok(unresolvedHit);
  assert.equal(unresolvedHit.code, 'beat1_incomplete_open_clause');
  assert.equal(unresolvedHit.severity, 'high');

  // Named in Beat 1 -> passes cleanly
  const namedInBeat1 = detectIncompleteBeat1OpenClause(
    'The one mistake ruining your footage is leaving auto white balance turned on.',
    'Every time you pan past a window the skin tones shift from orange to green.'
  );
  assert.equal(namedInBeat1, null);

  // Revealed immediately at start of Beat 2 -> passes cleanly
  const revealedInBeat2 = detectIncompleteBeat1OpenClause(
    'The one habit that doubled my watch time.',
    "It's cutting every pause longer than half a second before adding music."
  );
  assert.equal(revealedInBeat2, null);
});

test('10) Sprint B Part 1 — structuredJsonMode suppresses Creative Director Check, sanitizes subtitle, adds cold-start voice guard, and aligns Express CTA', () => {
  const brainCtx = makeMockBrainContext({ viralPatternMode: 'respect_and_debate' });

  // 1) structuredJsonMode suppresses Creative Director Check instruction
  const chatPrompt = compileBrainPromptBlock(brainCtx, { structuredJsonMode: false });
  assert.match(chatPrompt, /Creative Director Check/i);

  const jsonPrompt = compileBrainPromptBlock(brainCtx, { structuredJsonMode: true });
  assert.match(jsonPrompt, /Do NOT append any "Creative Director Check"/i);

  // 2) Defensive subtitle sanitizer strips accidental Creative Director Check leaks
  assert.equal(
    sanitizeScriptSubtitle(
      'Creative Director Check: Tighten Beat 2 before filming.',
      'Filmmaking · 45s Brief'
    ),
    'Filmmaking · 45s Brief'
  );
  assert.equal(
    sanitizeScriptSubtitle(
      'Solo Window Light Setup | Creative Director Check: Add proof.',
      'Filmmaking · 45s Brief'
    ),
    'Solo Window Light Setup'
  );
  assert.equal(
    sanitizeScriptSubtitle('Clean natural light workflow', 'Filmmaking · 45s Brief'),
    'Clean natural light workflow'
  );

  // 3) Cold-start spoken voice guard injected ONLY when no saved voice memories exist
  assert.equal(buildColdStartSpokenVoiceGuard(true), '');
  const guard = buildColdStartSpokenVoiceGuard(false);
  assert.match(guard, /COLD-START SPOKEN VOICE GUARD/i);
  assert.match(guard, /contractions/i);

  // 4) Reference CTA alignment honors extracted CTA unless user explicitly overrides
  const matched = resolveExpressCtaAlignment({
    requestedVideoGoal: 'Match Reel CTA',
    extractedCtaType: 'self_dm_share',
    extractedCtaDescription: 'Send this to yourself before your next shoot.',
  });
  assert.equal(matched.videoGoal, MATCH_REFERENCE_CTA_GOAL);
  assert.equal(matched.matchedFromReference, true);
  assert.match(matched.referenceCtaDirective, /SELF-DM \/ SHARE/i);
  assert.match(matched.referenceCtaDirective, /DO NOT tack on generic "follow for more"/i);

  const overridden = resolveExpressCtaAlignment({
    requestedVideoGoal: 'Grow Followers',
    extractedCtaType: 'self_dm_share',
    extractedCtaDescription: 'Send this to yourself before your next shoot.',
  });
  assert.equal(overridden.videoGoal, 'Grow Followers');
  assert.equal(overridden.matchedFromReference, false);
  assert.equal(overridden.referenceCtaDirective, '');

  // 5) buildScriptGenerationPrompt integrates structuredJsonMode, cold-start guard, and CTA directive
  const promptColdStart = buildScriptGenerationPrompt({
    brainCtx,
    mode: 'adapt_reference',
    answers: { subject: 'Lighting a solo video beside one window' },
    hookResolution: {
      mode: 'reference_default',
      selectedHookText: '',
      promptInstruction: 'Open with a sharp visual hook.',
    },
    targetDurationSec: 45,
    shootStyle: 'Talking Head + B-Roll',
    hasSavedVoiceMemories: false,
    referenceCtaDirective: matched.referenceCtaDirective,
  });
  assert.match(promptColdStart, /COLD-START SPOKEN VOICE GUARD/i);
  assert.match(promptColdStart, /SELF-DM \/ SHARE/i);
  assert.match(promptColdStart, /Do NOT append any "Creative Director Check"/i);

  const promptWarm = buildScriptGenerationPrompt({
    brainCtx,
    mode: 'adapt_reference',
    answers: { subject: 'Lighting a solo video beside one window' },
    hookResolution: {
      mode: 'reference_default',
      selectedHookText: '',
      promptInstruction: 'Open with a sharp visual hook.',
    },
    targetDurationSec: 45,
    shootStyle: 'Talking Head + B-Roll',
    hasSavedVoiceMemories: true,
  });
  assert.doesNotMatch(promptWarm, /COLD-START SPOKEN VOICE GUARD/i);
});

