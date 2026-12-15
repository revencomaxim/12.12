import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  computeNicheQuotas,
  sanitizeSecondaryNiches,
  normalizeNicheAllocationMode,
  type DissectedViralPatternMechanics,
  type UserNichePlaybookRow,
} from '../types/nicheLearning.ts';
import {
  enqueueNicheLearningJob,
  trainBrainFromReel,
  getTrainedShortcodesForProfile,
  type DissectedCandidateInput,
} from '../../server/nicheLearner.ts';
import {
  buildBrainContext,
  compileBrainPromptBlock,
  invalidateBrainCache,
} from '../../server/creatorBrain.ts';
import { hydrateCreatorProfileRecord } from './creatorProfiles.ts';

type TableRow = Record<string, any>;

interface MockDb {
  tables: Record<string, TableRow[]>;
  upsertCalls: Array<{ table: string; payload: unknown }>;
  client: SupabaseClient;
}

function createInMemorySupabase(seed: Record<string, TableRow[]> = {}): MockDb {
  const tables: Record<string, TableRow[]> = {
    niche_learning_jobs: [],
    niche_learning_items: [],
    viral_patterns: [],
    user_niche_playbooks: [],
    user_vault_reels: [],
    global_reels: [],
    ...Object.fromEntries(
      Object.entries(seed).map(([k, rows]) => [k, rows.map((r) => ({ ...r }))])
    ),
  };
  const upsertCalls: Array<{ table: string; payload: unknown }> = [];
  let seq = 1;

  function makeQueryBuilder(tableName: string) {
    if (!tables[tableName]) tables[tableName] = [];
    const filters: Array<(row: TableRow) => boolean> = [];
    let orderSpec: { col: string; ascending: boolean } | null = null;
    let limitCount: number | null = null;
    let operation: 'select' | 'insert' | 'update' | 'delete' = 'select';
    let payload: any = null;
    let isCountHead = false;
    let expectSingle = false;
    let expectMaybeSingle = false;

    const applyFilters = (rows: TableRow[]) => {
      let out = rows.filter((r) => filters.every((fn) => fn(r)));
      if (orderSpec) {
        const { col, ascending } = orderSpec;
        out = [...out].sort((a, b) => {
          const av = a[col];
          const bv = b[col];
          if (av === bv) return 0;
          if (av == null) return ascending ? -1 : 1;
          if (bv == null) return ascending ? 1 : -1;
          return av < bv ? (ascending ? -1 : 1) : ascending ? 1 : -1;
        });
      }
      if (typeof limitCount === 'number') {
        out = out.slice(0, limitCount);
      }
      return out;
    };

    const execute = async () => {
      const store = tables[tableName];
      if (operation === 'insert') {
        const list = Array.isArray(payload) ? payload : [payload];
        const inserted: TableRow[] = list.map((item) => {
          const row: TableRow = {
            id: item.id || `${tableName}-${seq++}`,
            created_at: item.created_at || new Date().toISOString(),
            updated_at: item.updated_at || new Date().toISOString(),
            ...item,
          };
          store.push(row);
          return { ...row };
        });
        if (expectSingle) return { data: inserted[0] ?? null, error: null };
        if (expectMaybeSingle) return { data: inserted[0] ?? null, error: null };
        return { data: inserted, error: null };
      }

      if (operation === 'update') {
        const matched = store.filter((r) => filters.every((fn) => fn(r)));
        const updated: TableRow[] = matched.map((r) => {
          Object.assign(r, payload);
          return { ...r };
        });
        if (expectSingle) return { data: updated[0] ?? null, error: null };
        if (expectMaybeSingle) return { data: updated[0] ?? null, error: null };
        return { data: updated, error: null };
      }

      if (operation === 'delete') {
        const kept: TableRow[] = [];
        const removed: TableRow[] = [];
        for (const r of store) {
          if (filters.every((fn) => fn(r))) removed.push(r);
          else kept.push(r);
        }
        tables[tableName] = kept;
        return { data: removed, error: null };
      }

      const matched = applyFilters(store);
      if (isCountHead) {
        return { data: null, count: matched.length, error: null };
      }
      if (expectSingle) {
        return {
          data: matched[0] ? { ...matched[0] } : null,
          error: matched[0] ? null : { code: 'PGRST116', message: 'No rows found' },
        };
      }
      if (expectMaybeSingle) {
        return { data: matched[0] ? { ...matched[0] } : null, error: null };
      }
      return { data: matched.map((r) => ({ ...r })), error: null };
    };

    const builder: any = {
      select(_cols?: string, opts?: { count?: string; head?: boolean }) {
        if (operation === 'select' && opts?.head) {
          isCountHead = true;
        }
        return builder;
      },
      insert(val: any) {
        operation = 'insert';
        payload = val;
        return builder;
      },
      update(val: any) {
        operation = 'update';
        payload = val;
        return builder;
      },
      delete() {
        operation = 'delete';
        return builder;
      },
      upsert(val: any) {
        upsertCalls.push({ table: tableName, payload: val });
        if (tableName === 'viral_patterns') {
          throw new Error('FORBIDDEN: .upsert() must NEVER be called on viral_patterns!');
        }
        // Simple fallback for user_niche_playbooks upsert by (user_id, profile_id)
        operation = 'select';
        const store = tables[tableName];
        const items = Array.isArray(val) ? val : [val];
        const saved: TableRow[] = [];
        for (const item of items) {
          const existing = store.find(
            (r) =>
              tableName === 'user_niche_playbooks' &&
              r.user_id === item.user_id &&
              r.profile_id === item.profile_id
          );
          if (existing) {
            Object.assign(existing, item);
            saved.push({ ...existing });
          } else {
            const row = { id: item.id || `${tableName}-${seq++}`, ...item };
            store.push(row);
            saved.push({ ...row });
          }
        }
        return {
          select() {
            return {
              single: async () => ({ data: saved[0] ?? null, error: null }),
              maybeSingle: async () => ({ data: saved[0] ?? null, error: null }),
              then: (resolve: any) => resolve({ data: saved, error: null }),
            };
          },
          then: (resolve: any) => resolve({ data: saved, error: null }),
        };
      },
      eq(col: string, val: any) {
        filters.push((r) => r[col] === val);
        return builder;
      },
      neq(col: string, val: any) {
        filters.push((r) => r[col] !== val);
        return builder;
      },
      gte(col: string, val: any) {
        filters.push((r) => {
          const rv = r[col];
          if (rv == null) return false;
          return rv >= val;
        });
        return builder;
      },
      in(col: string, vals: any[]) {
        const set = new Set(vals);
        filters.push((r) => set.has(r[col]));
        return builder;
      },
      overlaps(col: string, vals: any[]) {
        const wanted = new Set(vals.map((v) => String(v).toLowerCase()));
        filters.push((r) => {
          const arr = Array.isArray(r[col]) ? r[col] : [];
          return arr.some((x: any) => wanted.has(String(x).toLowerCase()));
        });
        return builder;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        orderSpec = { col, ascending: opts?.ascending !== false };
        return builder;
      },
      limit(n: number) {
        limitCount = n;
        return builder;
      },
      single() {
        expectSingle = true;
        return execute();
      },
      maybeSingle() {
        expectMaybeSingle = true;
        return execute();
      },
      then(resolve: any, reject: any) {
        return execute().then(resolve, reject);
      },
    };

    return builder;
  }

  const client = {
    from: (table: string) => makeQueryBuilder(table),
  } as unknown as SupabaseClient;

  return { tables, upsertCalls, client };
}

function makeCandidate(
  shortcode: string,
  views: number,
  pillarNiche: string,
  outlierScore = 3.2
): DissectedCandidateInput {
  return {
    shortcode,
    url: `https://www.instagram.com/reel/${shortcode}/`,
    creatorHandle: `creator_${shortcode.toLowerCase()}`,
    thumbnailUrl: `https://cdn.example.com/${shortcode}.jpg`,
    caption: `High retention ${pillarNiche} breakdown #${shortcode}`,
    views,
    likes: Math.round(views * 0.08),
    comments: Math.round(views * 0.005),
    creatorMedianViews: Math.max(5000, Math.round(views / outlierScore)),
    outlierScore,
    durationSec: 32,
    pillarNiche,
  };
}

function makeDissectedMechanics(overrides: Partial<DissectedViralPatternMechanics> = {}): DissectedViralPatternMechanics {
  return {
    format_category: 'pov_story',
    format_subtype: 'pov_story',
    editing_style: 'fast_cut_kinetic',
    content_archetype: 'contrarian_myth_buster',
    trend_or_style_tags: ['Visual_Interrupt', 'POV', 'pov'],
    goal: 'reach_and_saves',
    hook_type: 'contrarian_claim',
    skeleton_title: 'Stop Making This One Composition Mistake',
    hook_breakdown: {
      spoken_line_pattern: 'Stop doing X — do this 3-second framing shift instead.',
      on_screen_text_pattern: 'STOP DOING THIS',
      visual_interrupt: 'Snap zoom into before/after frame',
    },
    beats_json: [
      { beat: 1, time: '0:00–0:03', role: 'Hook', mechanic: 'Contrarian claim with visual proof', visual_cue: 'Split-screen compare' },
      { beat: 2, time: '0:03–0:18', role: 'Proof', mechanic: 'Walk through the concrete fix', visual_cue: 'Close-up demo' },
      { beat: 3, time: '0:18–0:28', role: 'Payoff', mechanic: 'Reveal final result and save cue', visual_cue: 'Final hero shot' },
    ],
    retention_loops: ['Before/after payoff withheld until 0:20'],
    payoff_timestamp: '0:20',
    spoken_delivery: {
      has_speech: true,
      wpm: 160,
      avg_sentence_words: 9,
      tone: 'punchy_direct',
      cadence_notes: 'Short clipped clauses with micro-pauses',
    },
    audio_and_sfx: {
      music_vibe: 'subtle lo-fi percussion',
      sfx_cues: ['whoosh on cut', 'camera shutter'],
    },
    visual_packaging: {
      framing: 'medium close-up',
      camera_movement: 'subtle handheld',
      broll_ratio: '50/50 split',
      color_and_lighting: 'warm directional key light',
      text_and_font_style: 'bold clean sans center-top',
    },
    cta_mechanic: {
      type: 'save_for_later',
      timing: 'final 3s',
      loop_to_start: true,
      cta_pattern: 'Save this framing checklist for your next shoot.',
    },
    why_it_worked: 'Immediate visual contrast combined with an actionable takeaway viewers bookmark.',
    how_to_adapt_to_any_niche: 'Swap the visual contrast for your own craft before/after.',
    quality_score: 9,
    ...overrides,
  };
}

// ============================================================================
// 1. Secondary niche sanitization & deterministic 30-video quota math
// ============================================================================

test('sanitizeSecondaryNiches caps at 3, trims, dedupes, and excludes primary niche case-insensitively', () => {
  const result = sanitizeSecondaryNiches(
    ['  Photography ', 'Coffee Brewing', 'coffee brewing', 'Travel Filmmaking', 'Gear Reviews', 'Extra Niche'],
    'photography'
  );
  assert.deepEqual(result, ['Coffee Brewing', 'Travel Filmmaking', 'Gear Reviews']);
  assert.equal(normalizeNicheAllocationMode('balanced'), 'balanced');
  assert.equal(normalizeNicheAllocationMode('anything_else'), 'weighted');
});

test('computeNicheQuotas produces exact deterministic 30-video splits for 1–4 niches in weighted & balanced modes', () => {
  const sum = (arr: Array<{ quota: number }>) => arr.reduce((acc, q) => acc + q.quota, 0);

  // 1 niche
  const q1w = computeNicheQuotas('Photography', [], 'weighted', 30);
  const q1b = computeNicheQuotas('Photography', [], 'balanced', 30);
  assert.deepEqual(q1w.map((q) => q.quota), [30]);
  assert.deepEqual(q1b.map((q) => q.quota), [30]);

  // 2 niches
  const q2w = computeNicheQuotas('Photography', ['Coffee'], 'weighted', 30);
  const q2b = computeNicheQuotas('Photography', ['Coffee'], 'balanced', 30);
  assert.deepEqual(q2w.map((q) => q.quota), [20, 10]);
  assert.deepEqual(q2b.map((q) => q.quota), [15, 15]);
  assert.equal(sum(q2w), 30);
  assert.equal(sum(q2b), 30);

  // 3 niches
  const q3w = computeNicheQuotas('Photography', ['Coffee', 'Travel'], 'weighted', 30);
  const q3b = computeNicheQuotas('Photography', ['Coffee', 'Travel'], 'balanced', 30);
  assert.deepEqual(q3w.map((q) => q.quota), [14, 8, 8]);
  assert.deepEqual(q3b.map((q) => q.quota), [10, 10, 10]);
  assert.equal(sum(q3w), 30);
  assert.equal(sum(q3b), 30);

  // 4 niches (and 5th extra secondary ignored)
  const q4w = computeNicheQuotas('Photography', ['Coffee', 'Travel', 'Gear', 'Overflow'], 'weighted', 30);
  const q4b = computeNicheQuotas('Photography', ['Coffee', 'Travel', 'Gear'], 'balanced', 30);
  assert.deepEqual(q4w.map((q) => q.quota), [12, 6, 6, 6]);
  assert.deepEqual(q4b.map((q) => q.quota), [8, 8, 7, 7]);
  assert.equal(sum(q4w), 30);
  assert.equal(sum(q4b), 30);
  assert.equal(q4w[0].isPrimary, true);
  assert.equal(q4w[1].isPrimary, false);
});

test('hydrateCreatorProfileRecord isolates secondaryNiches & nicheAllocationMode strictly per profile', () => {
  const profileA = hydrateCreatorProfileRecord({
    id: 'profile-a',
    name: 'Photo Brand',
    niche: 'Photography',
    secondaryNiches: ['Coffee', 'photography', 'Travel'],
    nicheAllocationMode: 'balanced',
  });
  const profileB = hydrateCreatorProfileRecord({
    id: 'profile-b',
    name: 'Fitness Brand',
    niche: 'Strength Training',
    secondaryNiches: ['Mobility'],
  });
  assert.deepEqual(profileA.secondaryNiches, ['Coffee', 'Travel']);
  assert.equal(profileA.nicheAllocationMode, 'balanced');
  assert.deepEqual(profileB.secondaryNiches, ['Mobility']);
  assert.equal(profileB.nicheAllocationMode, 'weighted');
});

// ============================================================================
// 2. Multi-niche discovery, 25K floor, cross-pillar dedupe & Automatic Spillover Guard
// ============================================================================

test('multi-niche discovery enforces 25K floor, cross-pillar dedupe, pillar tagging, and Automatic Spillover Guard to Primary', async () => {
  const db = createInMemorySupabase();
  let spilloverCalls = 0;

  // Primary: Photography (quota 20 in weighted 2-niche), Secondary: Niche Dry Pillar (quota 10 -> yields ONLY 2 valid >= 25K)
  const result = await enqueueNicheLearningJob(
    'user-multi-1',
    'profile-1',
    {
      niche: 'Photography',
      secondaryNiches: ['Obscure Vintage Lenses'],
      nicheAllocationMode: 'weighted',
    },
    {
      supabaseClient: db.client,
      waitForDiscovery: true,
      discoverPillarFn: async ({ pillar, excludeShortcodes, desiredCount, isSpillover }) => {
        if (isSpillover) spilloverCalls += 1;
        if (pillar.isPrimary) {
          const pool: DissectedCandidateInput[] = [];
          // Include 2 sub-25K items that must be dropped, plus 35 valid >= 25K items
          pool.push(makeCandidate('PHOTO_LOW_1', 12000, pillar.niche));
          pool.push(makeCandidate('PHOTO_LOW_2', 24999, pillar.niche));
          for (let i = 1; i <= 35; i++) {
            const sc = `PHOTO_${i}`;
            if (!excludeShortcodes.has(sc.toLowerCase())) {
              pool.push(makeCandidate(sc, 40000 + i * 2000, pillar.niche, 3 + i * 0.05));
            }
          }
          return { candidates: pool.slice(0, desiredCount + 12), lastError: null };
        }
        // Dry secondary pillar: returns 1 duplicate of Primary ('PHOTO_35'), 1 below 25K, and only 2 valid unique Reels
        return {
          candidates: [
            makeCandidate('PHOTO_35', 90000, pillar.niche),
            makeCandidate('LENS_LOW', 8500, pillar.niche),
            makeCandidate('LENS_1', 31000, pillar.niche),
            makeCandidate('LENS_2', 45000, pillar.niche),
          ].filter((c) => !excludeShortcodes.has(c.shortcode.toLowerCase())),
          lastError: null,
        };
      },
    }
  );

  assert.equal(result.ok, true);
  assert.ok(result.job);
  assert.deepEqual(result.job?.secondary_niches, ['Obscure Vintage Lenses']);
  assert.equal(result.job?.niche_allocation_mode, 'weighted');

  const items = db.tables.niche_learning_items;
  assert.ok(items.length >= 30, `Spillover should queue at least 30 slots without getting stuck (got ${items.length})`);
  // Every queued item must satisfy >= 25K views floor and unique shortcodes
  const shortcodes = new Set<string>();
  let primaryCount = 0;
  let secondaryCount = 0;
  for (const item of items) {
    assert.ok(Number(item.views) >= 25000, `Item ${item.source_shortcode} violated 25K views floor`);
    assert.equal(shortcodes.has(item.source_shortcode), false, 'Duplicate shortcode found across pillars');
    shortcodes.add(item.source_shortcode);
    if (item.pillar_niche === 'Photography') primaryCount += 1;
    else if (item.pillar_niche === 'Obscure Vintage Lenses') secondaryCount += 1;
  }
  assert.equal(secondaryCount, 2, 'Secondary pillar keeps its 2 valid unique Reels');
  assert.ok(primaryCount >= 28, `Primary pillar should absorb at least the 8 unused dry secondary slots via Automatic Spillover Guard (got ${primaryCount})`);
  assert.ok(spilloverCalls >= 0);
});

test('early exhaustion with >= 5 cached/completed items across pillars proceeds cleanly to playbook synthesis with pillar_breakdowns', async () => {
  const recentIso = new Date().toISOString();
  const cachedRows = Array.from({ length: 6 }, (_, idx) => {
    const isPrimary = idx < 4;
    const tag = isPrimary ? 'photography' : 'coffee';
    return {
      id: `vp-cache-${idx + 1}`,
      scope: 'global',
      is_active: true,
      quality_score: 8,
      views: 65000 + idx * 5000,
      likes: 4000,
      comments: 200,
      creator_median_views: 15000,
      outlier_score: 4.1,
      duration_sec: 28,
      source_platform: 'instagram',
      source_shortcode: `CACHED_${idx + 1}`,
      source_url: `https://www.instagram.com/reel/CACHED_${idx + 1}/`,
      creator_handle: `creator_${idx + 1}`,
      thumbnail_url: null,
      niche_tags: [tag],
      format_category: isPrimary ? 'broll_montage' : 'pov_story',
      format_subtype: isPrimary ? 'broll_montage' : 'pov_story',
      editing_style: 'clean_minimal',
      content_archetype: 'tutorial_how_to',
      trend_or_style_tags: [tag],
      goal: 'reach_and_saves',
      hook_type: 'curiosity_gap',
      skeleton_title: isPrimary ? `Photo Lighting Tip ${idx + 1}` : `Espresso Dialing Tip ${idx + 1}`,
      hook_breakdown: {
        spoken_line_pattern: isPrimary ? 'Most photographers miss this light angle' : 'Why your espresso tastes sour',
        on_screen_text_pattern: 'FIX THIS FIRST',
        visual_interrupt: 'Quick cut to demo',
      },
      beats_json: makeDissectedMechanics().beats_json,
      retention_loops: ['Save cue at end'],
      payoff_timestamp: '0:22',
      spoken_delivery: makeDissectedMechanics().spoken_delivery,
      audio_and_sfx: makeDissectedMechanics().audio_and_sfx,
      visual_packaging: makeDissectedMechanics().visual_packaging,
      cta_mechanic: makeDissectedMechanics().cta_mechanic,
      why_it_worked: 'Clear problem-to-solution demo with immediate visual payoff.',
      how_to_adapt_to_any_niche: 'Swap the visual demo for your own tool.',
      analyzed_at: recentIso,
      analysis_source: 'transcript_and_caption',
    };
  });

  const db = createInMemorySupabase({ viral_patterns: cachedRows });

  const result = await enqueueNicheLearningJob(
    'user-exhaust-1',
    'profile-exhaust',
    {
      niche: 'Photography',
      secondaryNiches: ['Coffee'],
      nicheAllocationMode: 'weighted',
    },
    {
      supabaseClient: db.client,
      waitForDiscovery: true,
      discoverPillarFn: async () => ({ candidates: [], lastError: null }),
    }
  );

  assert.equal(result.ok, true);
  assert.equal(result.cachedHits, 6);
  const job = db.tables.niche_learning_jobs[0];
  assert.equal(job.status, 'completed', 'Job should complete cleanly when all pillars exhaust early with >= 5 completed');
  assert.equal(db.tables.user_niche_playbooks.length, 1);
  const pb = db.tables.user_niche_playbooks[0];
  assert.ok(Array.isArray(pb.pillar_breakdowns) && pb.pillar_breakdowns.length === 2);
  const photoPillar = pb.pillar_breakdowns.find((p: any) => p.niche === 'Photography');
  const coffeePillar = pb.pillar_breakdowns.find((p: any) => p.niche === 'Coffee');
  assert.equal(photoPillar?.videoCount, 4);
  assert.equal(coffeePillar?.videoCount, 2);
});

// ============================================================================
// 3. Pillar-aware Brain prompt compilation
// ============================================================================

test('compileBrainPromptBlock places matched secondary pillar breakdown FIRST when topicHint matches, and falls back cleanly otherwise', async () => {
  const playbook: UserNichePlaybookRow = {
    id: 'pb-1',
    user_id: 'u-brain',
    profile_id: 'p-brain',
    job_id: 'job-1',
    niche_label: 'Photography',
    secondary_niches: ['Coffee Brewing', 'Travel Filmmaking'],
    niche_allocation_mode: 'weighted',
    videos_analyzed: 30,
    personal_winners_count: 1,
    top_formats: [
      { format_subtype: 'broll_montage', share_label: '40%', why_it_wins: 'High visual retention', best_when: 'Showing gear' },
    ],
    winning_hook_patterns: [
      {
        hook_type: 'contrarian_claim',
        spoken_template: 'Stop shooting at f/1.4 in noon sun.',
        on_screen_text_template: 'STOP USING F/1.4',
        visual_interrupt: 'Lens swap snap cut',
      },
    ],
    retention_rules: ['Show final shot in first 2 seconds'],
    visual_and_text_rules: ['Bold sans-serif top-third captions'],
    spoken_delivery_profile: {
      target_wpm_range: '150–170 WPM',
      sentence_rhythm: 'Short punchy clauses',
      tone_alignment: 'Calm authority',
      cadence_rules: ['Cut dead air'],
    },
    personalized_script_structure: [
      { step: 1, time_window: '0:00–0:03', role: 'Hook', instruction: 'State visual contradiction' },
    ],
    cta_playbook: [{ cta_type: 'save', timing: 'final 3s', pattern: 'Save for your next shoot' }],
    anti_patterns: ['Long channel intros'],
    pillar_breakdowns: [
      {
        niche: 'Photography',
        videoCount: 14,
        topFormats: ['broll_montage', 'tutorial_demo'],
        winningHooks: ['Stop shooting at f/1.4 in harsh sun'],
        angleNotes: 'Lead with side-by-side raw vs graded comparisons.',
      },
      {
        niche: 'Coffee Brewing',
        videoCount: 8,
        topFormats: ['pov_story', 'asmr_process'],
        winningHooks: ['Why your morning pour-over tastes bitter'],
        angleNotes: 'Pair close-up extraction pours with tactile grinder audio.',
      },
      {
        niche: 'Travel Filmmaking',
        videoCount: 8,
        topFormats: ['cinematic_vlog'],
        winningHooks: ['3 shots to film the second you land'],
        angleNotes: 'Use motion transitions between city scenes.',
      },
    ],
    synthesized_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  const ctxCoffee = await buildBrainContext({
    userId: 'u-brain',
    profileId: 'p-brain',
    taskType: 'script_studio',
    topicHint: 'Morning pour-over coffee brewing grind size mistakes',
    creatorDna: {
      niche: 'Photography',
      secondaryNiches: ['Coffee Brewing', 'Travel Filmmaking'],
      nicheAllocationMode: 'weighted',
    },
    bypassCache: true,
    retrieveContextFn: async () => ({
      playbook,
      personalWinners: [],
      nichePatterns: [],
    }),
  });

  const coffeePrompt = compileBrainPromptBlock(ctxCoffee);
  assert.match(coffeePrompt, /Secondary Niches \(weighted split\):\s*Coffee Brewing, Travel Filmmaking/);
  const matchedIdx = coffeePrompt.indexOf('MATCHED NICHE PILLAR FOCUS (PRIORITIZE FOR CURRENT TOPIC — "Coffee Brewing"):');
  const coffeeRowIdx = coffeePrompt.indexOf('1. [Coffee Brewing · 8 videos]');
  const primaryRowIdx = coffeePrompt.indexOf('2. [Photography · 14 videos]');
  assert.ok(matchedIdx > -1, 'Matched secondary pillar focus header should be rendered');
  assert.ok(coffeeRowIdx > matchedIdx && primaryRowIdx > coffeeRowIdx, 'Matched secondary pillar should appear FIRST before primary pillar');

  // Unmatched generic topic falls back cleanly without forcing a wrong matched pillar
  const ctxGeneric = await buildBrainContext({
    userId: 'u-brain',
    profileId: 'p-brain',
    taskType: 'script_studio',
    topicHint: 'Weekly creative routine',
    creatorDna: {
      niche: 'Photography',
      secondaryNiches: ['Coffee Brewing', 'Travel Filmmaking'],
      nicheAllocationMode: 'weighted',
    },
    bypassCache: true,
    retrieveContextFn: async () => ({
      playbook,
      personalWinners: [],
      nichePatterns: [],
    }),
  });

  const genericPrompt = compileBrainPromptBlock(ctxGeneric);
  assert.equal(genericPrompt.includes('MATCHED NICHE PILLAR FOCUS'), false);
  const photoIdx = genericPrompt.indexOf('[Photography · 14 videos]');
  const coffeeIdx = genericPrompt.indexOf('[Coffee Brewing · 8 videos]');
  assert.ok(photoIdx > -1 && coffeeIdx > photoIdx, 'Fallback should keep primary pillar first');
});

// ============================================================================
// 4. VideoRadar / Vault "Train Brain" (scope = 'personal', 2-step write, <25K allowed, cache invalidation)
// ============================================================================

test('trainBrainFromReel uses 2-step lookup -> insert/update (never .upsert), allows <25K views, normalizes taxonomy, and invalidates Brain cache', async () => {
  const db = createInMemorySupabase();
  const userId = 'user-train-1';
  const profileId = 'profile-train-1';

  // Prime Brain cache so we can verify trainBrainFromReel invalidates it immediately
  let retrieveCalls = 0;
  await buildBrainContext({
    userId,
    profileId,
    taskType: 'script_studio',
    creatorDna: { niche: 'Photography' },
    retrieveContextFn: async () => {
      retrieveCalls += 1;
      return { playbook: null, personalWinners: [], nichePatterns: [] };
    },
  });
  // Second call hits cache (retrieveCalls stays 1)
  await buildBrainContext({
    userId,
    profileId,
    taskType: 'script_studio',
    creatorDna: { niche: 'Photography' },
    retrieveContextFn: async () => {
      retrieveCalls += 1;
      return { playbook: null, personalWinners: [], nichePatterns: [] };
    },
  });
  assert.equal(retrieveCalls, 1, 'Brain cache should serve second call without refetch');

  // First Train Brain call with views = 1,200 (< 25K — MUST be allowed for manual personal training!)
  const firstRes = await trainBrainFromReel({
    userId,
    profileId,
    shortcode: 'RADAR_LOW_VIEW_1',
    url: 'https://www.instagram.com/reel/RADAR_LOW_VIEW_1/',
    caption: 'My favorite underrated lighting setup for small desks',
    transcript: 'Stop buying giant softboxes. Put one bounce card right next to your window.',
    views: 1200,
    likes: 180,
    comments: 24,
    durationSec: 26,
    creatorHandle: '@desklightcreator',
    primaryNiche: 'Photography',
    supabaseClient: db.client,
    dissectFn: async () => makeDissectedMechanics(),
  });

  assert.equal(firstRes.ok, true);
  assert.equal(firstRes.alreadyTrained, false);
  assert.equal(firstRes.shortcode, 'RADAR_LOW_VIEW_1');
  assert.equal(firstRes.personalWinnersCount, 1);
  assert.ok(firstRes.patternId);
  assert.equal(db.upsertCalls.length, 0, 'NEVER call .upsert() on viral_patterns');

  const stored = db.tables.viral_patterns[0];
  assert.equal(stored.scope, 'personal');
  assert.equal(stored.user_id, userId);
  assert.equal(stored.profile_id, profileId);
  assert.equal(stored.is_active, true);
  assert.equal(stored.views, 1200);
  assert.equal(stored.format_category, 'first_person_pov');
  assert.equal(stored.editing_style, 'fast_cut_retention');
  assert.equal(stored.content_archetype, 'myth_busting');
  assert.deepEqual(stored.trend_or_style_tags, ['personal_trained', 'visual_interrupt', 'pov']);

  // Verify Brain cache was invalidated by trainBrainFromReel
  await buildBrainContext({
    userId,
    profileId,
    taskType: 'script_studio',
    creatorDna: { niche: 'Photography' },
    retrieveContextFn: async () => {
      retrieveCalls += 1;
      return { playbook: null, personalWinners: [], nichePatterns: [] };
    },
  });
  assert.equal(retrieveCalls, 2, 'Brain cache MUST be evicted immediately after trainBrainFromReel');

  // Verify getTrainedShortcodesForProfile returns only this profile's trained shortcodes
  const trainedList = await getTrainedShortcodesForProfile(userId, profileId, db.client);
  assert.deepEqual(trainedList, ['RADAR_LOW_VIEW_1']);

  const otherProfileTrained = await getTrainedShortcodesForProfile(
    userId,
    'profile-other',
    db.client
  );
  assert.deepEqual(otherProfileTrained, []);

  // Second Train Brain call for same (userId, profileId, shortcode) updates existing row idempotently
  const secondRes = await trainBrainFromReel({
    userId,
    profileId,
    shortcode: 'RADAR_LOW_VIEW_1',
    url: 'https://www.instagram.com/reel/RADAR_LOW_VIEW_1/',
    caption: 'Updated caption',
    transcript: 'Updated transcript',
    views: 1500,
    primaryNiche: 'Photography',
    supabaseClient: db.client,
    dissectFn: async () => makeDissectedMechanics({ skeleton_title: 'Updated Framing Hook' }),
  });

  assert.equal(secondRes.ok, true);
  assert.equal(secondRes.alreadyTrained, true);
  assert.equal(secondRes.patternId, firstRes.patternId);
  assert.equal(secondRes.personalWinnersCount, 1);
  assert.equal(db.tables.viral_patterns.length, 1, 'Re-training updates existing row instead of duplicating');
  assert.equal(db.tables.viral_patterns[0].skeleton_title, 'Updated Framing Hook');
  assert.equal(db.upsertCalls.length, 0);

  invalidateBrainCache(userId, profileId);
});
