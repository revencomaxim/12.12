import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { CreatorBrainContext as BrainContext } from './creatorBrain.ts';
import type { GlobalReelRow } from '../src/services/reelsDatabaseService.ts';
import {
  awaitInFlightVaultAnalysisForShortcode,
  cancelVaultAutoAnalysis,
  enqueueVaultAutoAnalysis,
  getVaultAnalysisStatuses,
  reanalyzeVaultReel,
  resetVaultAutoAnalysisStateForTests,
} from './vaultAutoAnalysisService.ts';

type TableStore = {
  global_reels: Array<Record<string, unknown>>;
  user_vault_reels: Array<Record<string, unknown>>;
};

function createFakeSupabase(store: TableStore): SupabaseClient {
  const matchFilters = (
    row: Record<string, unknown>,
    filters: Array<{ op: 'eq' | 'in'; col: string; val: unknown }>
  ): boolean => {
    for (const f of filters) {
      if (f.op === 'eq' && row[f.col] !== f.val) return false;
      if (f.op === 'in' && (!Array.isArray(f.val) || !f.val.includes(row[f.col]))) return false;
    }
    return true;
  };

  const makeBuilder = (table: 'global_reels' | 'user_vault_reels') => {
    const filters: Array<{ op: 'eq' | 'in'; col: string; val: unknown }> = [];
    let mode: 'select' | 'update' = 'select';
    let updatePatch: Record<string, unknown> = {};

    const exec = async (single = false) => {
      const rows = store[table];
      const matched = rows.filter((r) => matchFilters(r, filters));
      if (mode === 'update') {
        for (const row of matched) {
          Object.assign(row, updatePatch);
        }
        return { data: single ? (matched[0] ?? null) : matched, error: null };
      }
      return { data: single ? (matched[0] ?? null) : matched.map((r) => ({ ...r })), error: null };
    };

    const builder: Record<string, unknown> = {
      select() {
        mode = 'select';
        return builder;
      },
      update(patch: Record<string, unknown>) {
        mode = 'update';
        updatePatch = patch;
        return builder;
      },
      eq(col: string, val: unknown) {
        filters.push({ op: 'eq', col, val });
        return builder;
      },
      in(col: string, val: unknown[]) {
        filters.push({ op: 'in', col, val });
        return builder;
      },
      maybeSingle() {
        return exec(true);
      },
      then(resolve: (v: unknown) => void, reject?: (e: unknown) => void) {
        return exec(false).then(resolve, reject);
      },
    };
    return builder;
  };

  return {
    from(table: string) {
      if (table !== 'global_reels' && table !== 'user_vault_reels') {
        throw new Error(`Unexpected table ${table}`);
      }
      return makeBuilder(table);
    },
  } as unknown as SupabaseClient;
}

function makeBrainCtx(niche: string): BrainContext {
  return {
    dna: {
      primaryNiche: niche,
      secondaryNiches: ['Short-Form Video'],
      targetAudience: 'Indie creators & filmmakers',
      toneOfVoice: 'Direct, cinematic, zero fluff',
      coreOffers: 'Creator Studio Coaching',
      gearFormat: 'Sony FX3 + 35mm f/1.4',
      contentOutputLanguage: 'English',
      tabooWords: ['synergy'],
      styleRules: [],
      learnedPatterns: [],
    },
  } as unknown as BrainContext;
}

function makeReel(shortcode: string, extra: Partial<GlobalReelRow> = {}): Record<string, unknown> {
  return {
    shortcode,
    permalink: `https://www.instagram.com/reel/${shortcode}/`,
    creator_handle: 'filmcraft',
    title: 'How to frame a hook in 3 seconds',
    caption: 'Most creators waste the first 3 seconds with static framing. Try this cut instead.',
    thumb_r2_url: 'https://media.youtumax.com/thumbs/test.jpg',
    video_r2_url: 'https://media.youtumax.com/videos/test.mp4',
    video_cached: true,
    views: 420000,
    likes: 18500,
    comments: 420,
    outlier_score: 4.2,
    engagement_rate: 4.5,
    posted_at: '2026-12-01T10:00:00.000Z',
    last_stats_refresh_at: '2026-12-01T12:00:00.000Z',
    duration_sec: 32,
    transcript: 'Stop wasting the first three seconds. Start mid-motion so viewers pause.',
    video_format: null,
    deep_analysis_json: null,
    deep_analysis_status: 'idle',
    deep_analysis_updated_at: null,
    ...extra,
  };
}

test('Layer 1 runs once across 2 users saving the same Reel while each user gets personalized Layer 2 prep', async () => {
  resetVaultAutoAnalysisStateForTests();
  const store: TableStore = {
    global_reels: [makeReel('SHORT_DEDUP_1')],
    user_vault_reels: [
      { user_id: 'user-a', shortcode: 'SHORT_DEDUP_1', analysis_status: 'queued' },
      { user_id: 'user-b', shortcode: 'SHORT_DEDUP_1', analysis_status: 'queued' },
    ],
  };
  const supabase = createFakeSupabase(store);

  let layer1Calls = 0;
  let layer2Calls = 0;

  const deps = {
    supabase,
    ensureVideoCached: async () => ({ videoUrl: 'https://media.youtumax.com/videos/test.mp4' }),
    fetchMediaBuffer: async () => ({ buffer: Buffer.from('fake-mp4'), mimeType: 'video/mp4' }),
    buildBrainContextFn: async ({ userId }: { userId: string; profileId: string }) =>
      makeBrainCtx(userId === 'user-a' ? 'Filmmaking' : 'Solo SaaS'),
    runLayer1Ai: async () => {
      layer1Calls += 1;
      await new Promise((r) => setTimeout(r, 25));
      return {
        transcript: 'Stop wasting the first three seconds. Start mid-motion so viewers pause.',
        onScreenText: ['STOP STATIC OPENERS', 'START MID-MOTION'],
        hookMechanic: {
          type: 'Visual Motion Interrupt',
          openingLine: 'Stop wasting the first three seconds.',
          whyItStopsScroll: 'Immediate kinetic framing creates curiosity before speech lands.',
          first3SecVisual: 'Quick push-in on camera rig mid-adjustment.',
        },
        beats: [
          {
            index: 1,
            label: 'Hook',
            startSec: 0,
            endSec: 4,
            summary: 'Calls out static opening mistake',
            visualAction: 'Fast whip-pan onto lens',
            retentionRole: 'Scroll-stop',
          },
          {
            index: 2,
            label: 'Proof',
            startSec: 4,
            endSec: 20,
            summary: 'Side-by-side static vs mid-motion opening',
            visualAction: 'Split-screen comparison',
            retentionRole: 'Visual proof',
          },
        ],
        category: 'Visual Hooks',
        tags: ['framing', 'retention', 'hook'],
        productionSpecs: {
          pacing: 'Fast 2s cuts',
          lighting: 'Moody tungsten key',
          framing: 'Tight 9:16 handheld',
          audioStyle: 'Crisp lav + riser hit',
          videoFormat: 'talking_head',
        },
        viralFormula: 'Visual interrupt -> contrast proof -> crisp loopable close.',
      };
    },
    runLayer2Ai: async ({ brainCtx }: { brainCtx: BrainContext }) => {
      layer2Calls += 1;
      return {
        whyItFitsYourDna: `Fits ${brainCtx.dna.primaryNiche} creators perfectly.`,
        vaultCategory: 'Visual Hooks',
        vaultTags: ['visual-hook', brainCtx.dna.primaryNiche.toLowerCase()],
        recommendedBrief: {
          targetLength: 35,
          deliveryFormat: 'Talking Head',
          videoGoal: 'Get Saves & Shares',
          storyAngleKey: 'visual_proof',
          endingStyle: 'loop_to_hook',
          deliveryTone: 'raw_unfiltered',
          footageReality: 'shooting_fresh',
          ideaSparks: [
            `${brainCtx.dna.primaryNiche} idea 1`,
            `${brainCtx.dna.primaryNiche} idea 2`,
            `${brainCtx.dna.primaryNiche} idea 3`,
            `${brainCtx.dna.primaryNiche} idea 4`,
          ],
          hookSparks: ['Hook A', 'Hook B', 'Hook C', 'Hook D'],
          angleSparks: ['Angle 1', 'Angle 2', 'Angle 3'],
          beatQuestions: [],
          blueprintSummary: 'Visual motion hook with side-by-side proof.',
        },
      };
    },
  };

  const jobA = enqueueVaultAutoAnalysis({ userId: 'user-a', shortcode: 'SHORT_DEDUP_1' }, deps);
  const jobB = enqueueVaultAutoAnalysis({ userId: 'user-b', shortcode: 'SHORT_DEDUP_1' }, deps);

  const [resA, resB] = await Promise.all([jobA.promise, jobB.promise]);
  assert.equal(layer1Calls, 1, 'Layer 1 should run strictly once across concurrent users');
  assert.equal(layer2Calls, 2, 'Layer 2 should personalize for each user');
  assert.ok(resA?.whyItFitsYourDna.includes('Filmmaking'));
  assert.ok(resB?.whyItFitsYourDna.includes('Solo SaaS'));

  // Global reel backfilled video_format and deep_analysis_status
  assert.equal(store.global_reels[0].deep_analysis_status, 'ready');
  assert.equal(store.global_reels[0].video_format, 'talking_head');

  // Both user_vault_reels rows updated to ready with distinct DNA fingerprints
  const rowA = store.user_vault_reels.find((r) => r.user_id === 'user-a')!;
  const rowB = store.user_vault_reels.find((r) => r.user_id === 'user-b')!;
  assert.equal(rowA.analysis_status, 'ready');
  assert.equal(rowB.analysis_status, 'ready');
  assert.equal(rowA.vault_category, 'Visual Hooks');
  assert.notEqual(rowA.dna_fingerprint, rowB.dna_fingerprint);
});

test('Queue enforces MAX_CONCURRENT_JOBS = 2 and cancels cleanly when unsaved', async () => {
  resetVaultAutoAnalysisStateForTests();
  const codes = ['SC_1', 'SC_2', 'SC_3', 'SC_4', 'SC_5'];
  const store: TableStore = {
    global_reels: codes.map((c) => makeReel(c)),
    user_vault_reels: codes.map((c) => ({
      user_id: 'user-q',
      shortcode: c,
      analysis_status: 'queued',
    })),
  };
  const supabase = createFakeSupabase(store);

  let activeNow = 0;
  let peakConcurrent = 0;

  const deps = {
    supabase,
    maxConcurrentJobs: 2,
    ensureVideoCached: async () => ({ videoUrl: 'https://media.youtumax.com/videos/test.mp4' }),
    fetchMediaBuffer: async () => null,
    buildBrainContextFn: async () => makeBrainCtx('Cinematography'),
    runLayer1Ai: async () => {
      activeNow += 1;
      peakConcurrent = Math.max(peakConcurrent, activeNow);
      await new Promise((r) => setTimeout(r, 30));
      activeNow -= 1;
      return {
        hookMechanic: {
          type: 'Contrast Hook',
          openingLine: 'Test opening',
          whyItStopsScroll: 'Contrast stops scroll',
          first3SecVisual: 'Tight shot',
        },
        beats: [{ index: 1, label: 'Hook', startSec: 0, endSec: 5, summary: 'S', visualAction: 'V', retentionRole: 'R' }],
        category: 'Storytelling',
        tags: ['cinematography'],
        productionSpecs: { pacing: 'Fast', lighting: 'Natural', framing: '9:16', audioStyle: 'Clean', videoFormat: 'talking_head' },
        viralFormula: 'Contrast -> proof.',
      };
    },
    runLayer2Ai: async () => ({
      whyItFitsYourDna: 'Fits your cinematography DNA.',
      vaultCategory: 'Storytelling',
      vaultTags: ['story', 'pacing'],
      recommendedBrief: {
        targetLength: 35,
        deliveryFormat: 'Talking Head',
        videoGoal: 'Grow Reach',
        storyAngleKey: 'turning_point',
        endingStyle: 'clean_cut',
        deliveryTone: 'cinematic_calm',
        footageReality: 'shooting_fresh',
        ideaSparks: ['Idea 1', 'Idea 2', 'Idea 3', 'Idea 4'],
        hookSparks: ['Hook 1', 'Hook 2', 'Hook 3', 'Hook 4'],
        angleSparks: ['Angle 1', 'Angle 2', 'Angle 3'],
        beatQuestions: [],
        blueprintSummary: 'Storytelling arc.',
      },
    }),
  };

  const jobs = codes.map((sc) =>
    enqueueVaultAutoAnalysis({ userId: 'user-q', shortcode: sc }, deps)
  );
  // Immediately unsave SC_5 while queued
  cancelVaultAutoAnalysis({ userId: 'user-q', shortcode: 'SC_5' });

  const results = await Promise.all(jobs.map((j) => j.promise));
  assert.ok(peakConcurrent <= 2, `Peak concurrent jobs was ${peakConcurrent}, expected <= 2`);
  assert.equal(results[4], null, 'Unsaved SC_5 should be cancelled and return null');
  const row5 = store.user_vault_reels.find((r) => r.shortcode === 'SC_5')!;
  assert.notEqual(row5.analysis_status, 'ready', 'Cancelled job must not mark row ready');
});

test('Guest guard avoids heavy Layer 1 multimodal AI burn and produces lightweight prep cleanly', async () => {
  resetVaultAutoAnalysisStateForTests();
  const store: TableStore = {
    global_reels: [makeReel('GUEST_SC_1')],
    user_vault_reels: [{ user_id: 'guest', shortcode: 'GUEST_SC_1', analysis_status: 'queued' }],
  };
  const supabase = createFakeSupabase(store);

  let layer1AiCalled = 0;
  let videoDownloadCalled = 0;

  const job = enqueueVaultAutoAnalysis(
    { userId: 'guest', shortcode: 'GUEST_SC_1', isGuest: true },
    {
      supabase,
      fetchMediaBuffer: async () => {
        videoDownloadCalled += 1;
        return null;
      },
      buildBrainContextFn: async () => makeBrainCtx('Travel'),
      runLayer1Ai: async () => {
        layer1AiCalled += 1;
        return null;
      },
    }
  );

  const prep = await job.promise;
  assert.equal(layer1AiCalled, 0, 'Guest session must never invoke heavy Layer 1 multimodal AI');
  assert.equal(videoDownloadCalled, 0, 'Guest session must never download MP4 bytes');
  assert.ok(prep?.isLightweightGuestPrep);
  assert.equal(store.global_reels[0].deep_analysis_status, 'idle', 'Guest fallback must not overwrite global_reels');
  assert.equal(store.user_vault_reels[0].analysis_status, 'ready');
});

test('Stale job (>4 min) auto-recovers up to 2 retries and settles to failed after max retries', async () => {
  resetVaultAutoAnalysisStateForTests();
  const now = Date.parse('2026-12-17T12:00:00.000Z');
  const tenMinAgo = new Date(now - 10 * 60 * 1000).toISOString();
  const store: TableStore = {
    global_reels: [makeReel('STALE_1')],
    user_vault_reels: [
      {
        user_id: 'user-stale',
        shortcode: 'STALE_1',
        analysis_status: 'analyzing',
        analysis_started_at: tenMinAgo,
      },
    ],
  };
  const supabase = createFakeSupabase(store);

  // First stale detection -> auto-requeues (retry #1)
  const statuses1 = await getVaultAnalysisStatuses(
    { userId: 'user-stale', shortcodes: ['STALE_1'] },
    {
      supabase,
      nowMs: () => now,
      fetchMediaBuffer: async () => null,
      buildBrainContextFn: async () => {
        throw new Error('simulated worker crash #1');
      },
    }
  );
  assert.equal(statuses1['STALE_1']?.status, 'queued');

  // Wait for queued attempt to settle, then simulate stale again for retry #2 and #3 (exceeds cap)
  await new Promise((r) => setTimeout(r, 30));
  store.user_vault_reels[0].analysis_status = 'analyzing';
  store.user_vault_reels[0].analysis_started_at = tenMinAgo;

  const statuses2 = await getVaultAnalysisStatuses(
    { userId: 'user-stale', shortcodes: ['STALE_1'] },
    {
      supabase,
      nowMs: () => now,
      fetchMediaBuffer: async () => null,
      buildBrainContextFn: async () => {
        throw new Error('simulated worker crash #2');
      },
    }
  );
  assert.equal(statuses2['STALE_1']?.status, 'queued');

  await new Promise((r) => setTimeout(r, 30));
  store.user_vault_reels[0].analysis_status = 'analyzing';
  store.user_vault_reels[0].analysis_started_at = tenMinAgo;

  const statuses3 = await getVaultAnalysisStatuses(
    { userId: 'user-stale', shortcodes: ['STALE_1'] },
    { supabase, nowMs: () => now }
  );
  assert.equal(statuses3['STALE_1']?.status, 'failed');
});

test('Single-flight coalescing awaits active Layer 1 promise and reanalyze enforces Vault ownership', async () => {
  resetVaultAutoAnalysisStateForTests();
  const store: TableStore = {
    global_reels: [makeReel('COALESCE_1')],
    user_vault_reels: [{ user_id: 'owner-1', shortcode: 'COALESCE_1', analysis_status: 'queued' }],
  };
  const supabase = createFakeSupabase(store);

  const job = enqueueVaultAutoAnalysis(
    { userId: 'owner-1', shortcode: 'COALESCE_1' },
    {
      supabase,
      fetchMediaBuffer: async () => null,
      buildBrainContextFn: async () => makeBrainCtx('Photography'),
      runLayer1Ai: async () => {
        await new Promise((r) => setTimeout(r, 40));
        return {
          transcript: 'Coalesced transcript line.',
          hookMechanic: {
            type: 'Curiosity Gap',
            openingLine: 'Coalesced hook',
            whyItStopsScroll: 'Holds attention',
            first3SecVisual: 'Lens close-up',
          },
          beats: [{ index: 1, label: 'Hook', startSec: 0, endSec: 5, summary: 'S', visualAction: 'V', retentionRole: 'R' }],
          category: 'Gear & Editing',
          tags: ['lens'],
          productionSpecs: { pacing: 'Crisp', lighting: 'Soft', framing: '9:16', audioStyle: 'Clean', videoFormat: 'talking_head' },
          viralFormula: 'Curiosity -> demo.',
        };
      },
      runLayer2Ai: async () => null,
    }
  );

  // Give microtask a tick to enter Layer 1
  await new Promise((r) => setTimeout(r, 10));
  const coalesced = await awaitInFlightVaultAnalysisForShortcode('COALESCE_1', { timeoutMs: 2000 });
  await job.promise;
  assert.ok(coalesced, 'Coalesced caller should receive active Layer 1 deep analysis');
  assert.equal(coalesced?.category, 'Gear & Editing');

  // Ownership check: other-user cannot reanalyze owner-1's Vault reel
  const forbidden = await reanalyzeVaultReel(
    { userId: 'other-user', shortcode: 'COALESCE_1' },
    { supabase }
  );
  assert.equal(forbidden.ok, false);
  assert.equal(forbidden.error, 'Reel not found in your Vault.');
});
