import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildNicheSearchQueriesAndTags,
  normalizeViralPatternMode,
  selectDiverseCachedPatterns,
  validateDissectedPattern,
  type DissectedViralPatternMechanics,
  type NicheLearningItemRow,
  type NicheLearningJobRow,
} from '../types/nicheLearning.ts';
import {
  CANONICAL_DURATION_BUCKETS,
  createAdminNicheLearningRouter,
  enqueueNicheLearningJob,
  extractTranscriptTextFromScrapeCreatorsPayload,
  fetchReelTranscriptForLearning,
  healCompletedJobsMissingViralPatterns,
  healMissingViralPatternsForJob,
  MIN_VIEWS,
  normalizeDurationBucket,
  normalizeViralPatternPlatform,
  normalizeViralPatternRowFields,
  normalizeViralPatternScope,
  parseDissectionJson,
  recoverStuckAnalyzingItems,
  resetDurationBucketSchemeCacheForTests,
  runDiscoveryAndFirstTick,
  runLlmDissectionDetailedForItem,
  runSingleNicheLearnerTick,
  sanitizeViralPatternMediaUrl,
  syncPersonalWinnersToViralPatterns,
  synthesizeUserNichePlaybook,
  upsertGlobalViralPatternFromDissection,
} from '../../server/nicheLearner.ts';
import { getAiLearningItemSubtitle } from '../components/AdminAiLearningLab.tsx';
import { isTransientPgConnectionError, withTransientDbRetry } from '../db/index.ts';
import { buildViralPatternPromptSection } from '../../server/viralPatternRetriever.ts';
import { hydrateCreatorProfileRecord } from './creatorProfiles.ts';
import { setSupabaseTokenVerifierForTests } from '../lib/supabaseAdmin.ts';

function makeValidMechanics(overrides: Partial<DissectedViralPatternMechanics> = {}): DissectedViralPatternMechanics {
  return {
    format_category: 'short_form_video',
    format_subtype: 'talking_head',
    trend_or_style_tags: ['contrarian_hook', 'visual_proof'],
    goal: 'saves_and_shares',
    hook_type: 'contrarian_reversal',
    skeleton_title: '### **Why Standard Advice Breaks** at Step 2',
    hook_breakdown: {
      spoken_line_pattern: 'Challenge a common habit in <= 10 words',
      on_screen_text_pattern: 'STOP DOING THIS (3-WORD HEADER)',
      visual_interrupt: 'Immediate prop or timeline reveal on frame 1',
    },
    beats_json: [
      { beat: 1, time: '0:00–0:03', role: 'Hook', mechanic: 'State contrarian premise', visual_cue: 'Tight closeup' },
      { beat: 2, time: '0:03–0:15', role: 'Proof', mechanic: 'Demonstrate concrete before/after', visual_cue: 'Split-screen proof' },
      { beat: 3, time: '0:15–0:28', role: 'Payoff & CTA', mechanic: 'Give 1-step fix and loop', visual_cue: 'Clean payoff shot' },
    ],
    retention_loops: ['Open loop promised in beat 1 resolved at 0:22', 'Visual reset every 5s'],
    payoff_timestamp: '0:22',
    spoken_delivery: {
      has_speech: true,
      wpm: 152,
      avg_sentence_words: 11,
      tone: 'Calm direct authority',
      cadence_notes: 'Brief beat pause before the reveal',
    },
    audio_and_sfx: {
      music_vibe: 'unverified',
      sfx_cues: ['unverified'],
    },
    visual_packaging: {
      framing: 'Chest-up medium closeup',
      camera_movement: 'unverified',
      broll_ratio: '40% proof cutaways',
      color_and_lighting: 'unverified',
      text_and_font_style: 'Bold high-contrast top-third titles',
    },
    cta_mechanic: {
      type: 'save_for_later',
      timing: 'final 3s',
      loop_to_start: true,
      cta_pattern: 'Save this before your next shoot',
    },
    why_it_worked: 'Immediate curiosity gap paired with tangible visual proof inside 8 seconds.',
    how_to_adapt_to_any_niche: 'Swap the bad habit and visual proof for your audience’s #1 bottleneck.',
    quality_score: 9,
    ...overrides,
  };
}

test('buildNicheSearchQueriesAndTags strips legacy marketing suffix and produces 3-5 niche-native queries', () => {
  const res = buildNicheSearchQueriesAndTags('Solo Filmmaking & Growth Marketing');
  assert.equal(res.normalizedLabel, 'Solo Filmmaking');
  assert.equal(res.searchQueries.length >= 3 && res.searchQueries.length <= 5, true);
  assert.equal(
    res.searchQueries.some((q) => /growth marketing/i.test(q)),
    false
  );
  assert.ok(res.nicheTags.includes('solo filmmaking'));
});

test('selectDiverseCachedPatterns enforces max 15 total and max 4 per format_subtype', () => {
  const pool = [
    ...Array.from({ length: 10 }, (_, i) => ({
      id: `th-${i}`,
      source_shortcode: `TH${i}`,
      format_subtype: 'talking_head',
      quality_score: 9,
      outlier_score: 10 - i * 0.2,
    })),
    ...Array.from({ length: 8 }, (_, i) => ({
      id: `br-${i}`,
      source_shortcode: `BR${i}`,
      format_subtype: 'broll_voiceover',
      quality_score: 8,
      outlier_score: 9 - i * 0.2,
    })),
    ...Array.from({ length: 6 }, (_, i) => ({
      id: `dm-${i}`,
      source_shortcode: `DM${i}`,
      format_subtype: 'demo_tutorial',
      quality_score: 8,
      outlier_score: 7 - i * 0.2,
    })),
    ...Array.from({ length: 6 }, (_, i) => ({
      id: `sp-${i}`,
      source_shortcode: `SP${i}`,
      format_subtype: 'split_screen',
      quality_score: 7,
      outlier_score: 6 - i * 0.2,
    })),
  ];

  const picked = selectDiverseCachedPatterns(pool, 15, 4);
  assert.equal(picked.length, 15);
  const counts = new Map<string, number>();
  for (const p of picked) {
    counts.set(p.format_subtype, (counts.get(p.format_subtype) || 0) + 1);
  }
  assert.equal(counts.get('talking_head'), 4);
  assert.equal(counts.get('broll_voiceover'), 4);
  assert.equal(counts.get('demo_tutorial'), 4);
  assert.equal(counts.get('split_screen'), 3);
});

test('validateDissectedPattern enforces >= 3 beats, quality_score >= 6, required blocks, and strips Markdown', () => {
  const valid = validateDissectedPattern(makeValidMechanics());
  assert.equal(valid.valid, true);
  assert.ok(valid.mechanics);
  assert.equal(valid.mechanics.skeleton_title.includes('###'), false);
  assert.equal(valid.mechanics.skeleton_title.includes('**'), false);

  const lowQuality = validateDissectedPattern(makeValidMechanics({ quality_score: 5 }));
  assert.equal(lowQuality.valid, false);
  assert.equal(lowQuality.skipReason, 'low_quality_score_5');

  const tooFewBeats = validateDissectedPattern(
    makeValidMechanics({ beats_json: makeValidMechanics().beats_json.slice(0, 2) })
  );
  assert.equal(tooFewBeats.valid, false);
  assert.equal(tooFewBeats.skipReason, 'insufficient_beats_2');

  const noHook = validateDissectedPattern({ ...makeValidMechanics(), hook_breakdown: null });
  assert.equal(noHook.valid, false);
  assert.equal(noHook.skipReason, 'missing_hook_breakdown');
});

test('buildViralPatternPromptSection honors Respect & Debate, Strict Lock, Full Viral Remix, language & taboo words', () => {
  const mech = makeValidMechanics({
    why_it_worked: 'Avoid hustle tactics while proving concrete workflow speed.',
  });
  const baseContext = {
    playbook: {
      id: 'pb-1',
      user_id: 'u-1',
      profile_id: 'p-1',
      job_id: 'j-1',
      niche_label: 'Color Grading',
      videos_analyzed: 30,
      personal_winners_count: 1,
      top_formats: [
        {
          format_subtype: 'split_screen',
          share_label: '40%',
          why_it_wins: 'Instant before/after visual proof without hustle hype',
          best_when: 'Color breakdowns',
        },
      ],
      winning_hook_patterns: [
        {
          hook_type: 'visual_proof',
          spoken_template: 'Fix muddy shadows in 12 seconds',
          on_screen_text_template: 'BEFORE VS AFTER',
          visual_interrupt: 'Instant LUT wipe',
        },
      ],
      retention_rules: ['Trigger a visual reset every 6 seconds'],
      visual_and_text_rules: ['Keep titles under 4 words'],
      spoken_delivery_profile: {
        target_wpm_range: '140–160 WPM',
        sentence_rhythm: 'Short punchy lines',
        tone_alignment: 'Calm craft expert',
        cadence_rules: ['Zero filler intro'],
      },
      personalized_script_structure: [],
      cta_playbook: [],
      anti_patterns: ['Delayed payoff past 0:15'],
      synthesized_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
    personalWinners: [],
    nichePatterns: [
      {
        id: 'item-1',
        job_id: 'j-1',
        user_id: 'u-1',
        profile_id: 'p-1',
        pattern_id: 'pat-1',
        source_platform: 'instagram',
        source_shortcode: 'ABC123',
        source_url: 'https://www.instagram.com/reel/ABC123/',
        creator_handle: 'colorist',
        thumbnail_url: null,
        views: 150000,
        likes: 8000,
        comments: 300,
        creator_median_views: 15000,
        outlier_score: 10,
        duration_sec: 28,
        status: 'completed' as const,
        from_cache: false,
        analysis_source: 'transcript_and_caption',
        skip_reason: null,
        raw_transcript: null,
        raw_caption: null,
        mechanics_json: mech,
        quality_score: 9,
        format_subtype: 'talking_head',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ],
  };

  const debate = buildViralPatternPromptSection({
    context: baseContext,
    mode: 'respect_debate',
    contentOutputLanguage: 'German',
    tabooWords: ['hustle'],
    surface: 'global_agent',
  });
  assert.match(debate, /RESPECT FIRST, DEBATE SECOND/i);
  assert.match(debate, /Creative Director Check/i);
  assert.match(debate, /German/);
  assert.equal(/\bhustle\b/i.test(debate), false);
  assert.match(debate, /READ-ONLY/i);

  const strict = buildViralPatternPromptSection({
    context: baseContext,
    mode: 'strict_lock',
    contentOutputLanguage: 'English',
    tabooWords: [],
    surface: 'script_studio',
  });
  assert.match(strict, /STRICT LOCK/i);
  assert.match(strict, /ZERO structural pushback/i);

  const remix = buildViralPatternPromptSection({
    context: baseContext,
    mode: 'full_viral_remix',
    contentOutputLanguage: 'English',
    tabooWords: [],
    surface: 'board_chat',
  });
  assert.match(remix, /FULL VIRAL REMIX/i);
});

test('viralPatternMode persists strictly per CreatorProfileRecord and defaults to respect_debate', () => {
  assert.equal(normalizeViralPatternMode(undefined), 'respect_debate');
  const recA = hydrateCreatorProfileRecord({
    id: 'profile-a',
    name: 'Profile A',
    personalization: { aiWorkspace: { viralPatternMode: 'strict_lock' } },
  });
  const recB = hydrateCreatorProfileRecord({
    id: 'profile-b',
    name: 'Profile B',
    personalization: { aiWorkspace: { viralPatternMode: 'full_viral_remix' } },
  });
  const recDefault = hydrateCreatorProfileRecord({ id: 'profile-c', name: 'Profile C' });

  assert.equal(recA.personalization.aiWorkspace.viralPatternMode, 'strict_lock');
  assert.equal(recB.personalization.aiWorkspace.viralPatternMode, 'full_viral_remix');
  assert.equal(recDefault.personalization.aiWorkspace.viralPatternMode, 'respect_debate');
});

/**
 * Minimal in-memory Supabase table mock for testing startup recovery & single worker ticks deterministically.
 */
function createInMemorySupabaseMock(seed: {
  niche_learning_jobs?: NicheLearningJobRow[];
  niche_learning_items?: NicheLearningItemRow[];
  viral_patterns?: Record<string, unknown>[];
  user_niche_playbooks?: Record<string, unknown>[];
}): { client: SupabaseClient; tables: Record<string, Record<string, unknown>[]> } {
  const tables: Record<string, Record<string, unknown>[]> = {
    niche_learning_jobs: [...(seed.niche_learning_jobs || [])] as unknown as Record<string, unknown>[],
    niche_learning_items: [...(seed.niche_learning_items || [])] as unknown as Record<string, unknown>[],
    viral_patterns: [...(seed.viral_patterns || [])],
    user_niche_playbooks: [...(seed.user_niche_playbooks || [])],
  };

  const makeBuilder = (tableName: string) => {
    let op: 'select' | 'update' | 'insert' | 'upsert' = 'select';
    let payload: unknown = null;
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    let wantSingle = false;
    let wantMaybeSingle = false;
    let limitCount: number | null = null;

    const execute = async () => {
      const list = tables[tableName] || [];
      if (op === 'insert' || op === 'upsert') {
        const rows = Array.isArray(payload) ? payload : [payload];
        const inserted = rows.map((r, i) => ({
          id: (r as Record<string, unknown>).id || `${tableName}-${list.length + i + 1}`,
          ...(r as Record<string, unknown>),
        }));
        list.push(...inserted);
        tables[tableName] = list;
        return {
          data: wantSingle || wantMaybeSingle ? inserted[0] || null : inserted,
          error: null,
        };
      }
      const matched = list.filter((row) => filters.every((fn) => fn(row)));
      if (op === 'update') {
        for (const row of matched) {
          Object.assign(row, payload as Record<string, unknown>);
        }
        return {
          data: wantSingle || wantMaybeSingle ? matched[0] || null : matched,
          error: null,
        };
      }
      const sliced = limitCount !== null ? matched.slice(0, limitCount) : matched;
      return {
        data: wantSingle || wantMaybeSingle ? sliced[0] || null : sliced,
        count: matched.length,
        error: null,
      };
    };

    const builder: Record<string, unknown> = {
      select: () => builder,
      update: (val: unknown) => {
        op = 'update';
        payload = val;
        return builder;
      },
      insert: (val: unknown) => {
        op = 'insert';
        payload = val;
        return builder;
      },
      upsert: (val: unknown) => {
        op = 'upsert';
        payload = val;
        return builder;
      },
      eq: (col: string, val: unknown) => {
        filters.push((r) => r[col] === val);
        return builder;
      },
      in: (col: string, vals: unknown[]) => {
        filters.push((r) => vals.includes(r[col]));
        return builder;
      },
      gte: () => builder,
      overlaps: () => builder,
      order: () => builder,
      limit: (n: number) => {
        limitCount = n;
        return builder;
      },
      single: () => {
        wantSingle = true;
        return execute();
      },
      maybeSingle: () => {
        wantMaybeSingle = true;
        return execute();
      },
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
        execute().then(resolve, reject),
    };
    return builder;
  };

  return {
    client: { from: (name: string) => makeBuilder(name) } as unknown as SupabaseClient,
    tables,
  };
}

test('recoverStuckAnalyzingItems resets stuck analyzing rows back to queued and worker skips ungrounded items', async () => {
  const now = new Date().toISOString();
  const job: NicheLearningJobRow = {
    id: 'job-1',
    user_id: 'user-1',
    profile_id: 'profile-1',
    user_email: 'creator@example.com',
    niche_label: 'Color Grading',
    niche_tags: ['color grading'],
    search_queries: ['color grading'],
    status: 'running',
    target_videos: 30,
    completed_videos: 0,
    cached_hits: 0,
    skipped_videos: 0,
    current_step: 'Queued',
    error_message: null,
    creator_dna_snapshot: { niche: 'Color Grading' },
    started_at: now,
    finished_at: null,
    created_at: now,
    updated_at: now,
  };

  const stuckItem: NicheLearningItemRow = {
    id: 'item-stuck',
    job_id: 'job-1',
    user_id: 'user-1',
    profile_id: 'profile-1',
    pattern_id: null,
    source_platform: 'instagram',
    source_shortcode: 'STUCK01',
    source_url: 'https://www.instagram.com/reel/STUCK01/',
    creator_handle: 'silentcreator',
    thumbnail_url: null,
    views: 50_000,
    likes: 1200,
    comments: 40,
    creator_median_views: 0,
    outlier_score: null,
    duration_sec: 15,
    status: 'analyzing',
    from_cache: false,
    analysis_source: null,
    skip_reason: null,
    raw_transcript: null,
    raw_caption: 'short', // < 40 chars -> fails honest grounding gate
    mechanics_json: null,
    quality_score: null,
    format_subtype: null,
    created_at: now,
  };

  const mock = createInMemorySupabaseMock({
    niche_learning_jobs: [job],
    niche_learning_items: [stuckItem],
  });

  // 1. Server restart recovery resets `analyzing` -> `queued`
  const recovered = await recoverStuckAnalyzingItems(mock.client);
  assert.equal(recovered, 1);
  assert.equal(mock.tables.niche_learning_items[0].status, 'queued');
  assert.equal('updated_at' in mock.tables.niche_learning_items[0], false);

  // 2. Worker tick skips ungrounded item cleanly without invoking LLM
  let llmCalled = false;
  const tick1 = await runSingleNicheLearnerTick({
    supabaseClient: mock.client,
    fetchTranscriptFn: async () => '',
    dissectItemFn: async () => {
      llmCalled = true;
      return makeValidMechanics();
    },
  });
  assert.equal(tick1.processed, true);
  assert.equal(tick1.outcome, 'skipped_no_source');
  assert.equal(llmCalled, false);
  assert.equal(mock.tables.niche_learning_items[0].status, 'skipped');
  assert.equal(mock.tables.niche_learning_items[0].skip_reason, 'no_transcript_or_caption');

  // 3. Add a grounded item -> worker dissects, upserts global viral_patterns, increments completed_videos
  mock.tables.niche_learning_items.push({
    ...stuckItem,
    id: 'item-good',
    source_shortcode: 'GOOD99',
    creator_handle: 'procolorist',
    outlier_score: 8.4,
    status: 'queued',
    raw_caption:
      'Stop crushing your shadows on Sony S-Log3. Here is the exact 3-node CST curve workflow that keeps skin tones clean.',
  });

  const tick2 = await runSingleNicheLearnerTick({
    supabaseClient: mock.client,
    fetchTranscriptFn: async () =>
      'Stop crushing your shadows when grading log footage. Watch what happens when we move contrast before the conversion node.',
    dissectItemFn: async () => makeValidMechanics(),
  });
  assert.equal(tick2.processed, true);
  assert.equal(tick2.outcome, 'completed');
  assert.equal(mock.tables.viral_patterns.length, 1);
  assert.equal(mock.tables.niche_learning_jobs[0].completed_videos, 1);
  assert.match(String(mock.tables.niche_learning_jobs[0].current_step), /@procolorist/);
  assert.equal('updated_at' in mock.tables.niche_learning_items[0], false);
  assert.equal('updated_at' in mock.tables.niche_learning_items[1], false);
});

test('admin routes enforce strict verified JWT admin email checks (401 unauth, 403 non-admin, 200 admin)', async () => {
  const mock = createInMemorySupabaseMock({});
  const app = express();
  app.use(express.json());
  app.use('/api/admin/niche-learning', createAdminNicheLearningRouter(mock.client));

  setSupabaseTokenVerifierForTests(async (token) => {
    if (token === 'admin-jwt') {
      return {
        uid: 'uid-admin',
        id: 'uid-admin',
        email: 'aiorevenco@gmail.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    if (token === 'regular-jwt') {
      return {
        uid: 'uid-regular',
        id: 'uid-regular',
        email: 'regular.user@example.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    return null;
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;

  try {
    const unauthRes = await fetch(`http://127.0.0.1:${port}/api/admin/niche-learning/jobs`);
    assert.equal(unauthRes.status, 401);

    const nonAdminRes = await fetch(`http://127.0.0.1:${port}/api/admin/niche-learning/jobs`, {
      headers: { Authorization: 'Bearer regular-jwt' },
    });
    assert.equal(nonAdminRes.status, 403);

    const adminRes = await fetch(`http://127.0.0.1:${port}/api/admin/niche-learning/jobs`, {
      headers: { Authorization: 'Bearer admin-jwt' },
    });
    assert.equal(adminRes.status, 200);
    const body = (await adminRes.json()) as { ok: boolean; jobs: unknown[] };
    assert.equal(body.ok, true);
    assert.ok(Array.isArray(body.jobs));
  } finally {
    setSupabaseTokenVerifierForTests(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

const STRICT_SCHEMA_COLUMNS: Record<string, Set<string>> = {
  niche_learning_jobs: new Set([
    'id', 'user_id', 'profile_id', 'niche_label', 'search_queries', 'target_videos',
    'completed_videos', 'cached_hits', 'skipped_videos', 'status', 'current_step', 'last_error',
    'started_at', 'finished_at', 'created_at', 'updated_at', 'creator_dna_snapshot',
    'niche_tags', 'user_email', 'force_refresh', 'triggered_by',
  ]),
  niche_learning_items: new Set([
    'id', 'job_id', 'pattern_id', 'user_id', 'profile_id', 'platform', 'source_shortcode',
    'source_url', 'thumbnail_url', 'creator_handle', 'niche_tag', 'views', 'likes', 'comments',
    'creator_median_views', 'outlier_score', 'duration_sec', 'from_cache', 'status', 'skip_reason',
    'analysis_source', 'raw_transcript', 'raw_caption', 'format_category', 'format_subtype',
    'trend_or_style_tags', 'hook_breakdown', 'beats_json', 'retention_loops', 'payoff_timestamp',
    'spoken_delivery', 'audio_and_sfx', 'visual_packaging', 'cta_mechanic', 'why_it_worked',
    'how_to_adapt_to_any_niche', 'quality_score', 'analyzed_at', 'created_at',
  ]),
  viral_patterns: new Set([
    'id', 'scope', 'user_id', 'profile_id', 'platform', 'source_shortcode', 'source_url',
    'thumbnail_url', 'creator_handle', 'views', 'likes', 'comments', 'creator_median_views',
    'outlier_score', 'duration_sec', 'duration_bucket', 'format_category', 'format_subtype',
    'trend_or_style_tags', 'goal', 'hook_type', 'original_niche', 'niche_tags',
    'analysis_source', 'raw_transcript', 'raw_caption', 'skeleton_title', 'hook_breakdown',
    'beats_json', 'retention_loops', 'payoff_timestamp', 'spoken_delivery', 'audio_and_sfx',
    'visual_packaging', 'cta_mechanic', 'why_it_worked', 'how_to_adapt_to_any_niche',
    'quality_score', 'is_active', 'analyzed_at', 'created_at', 'updated_at',
  ]),
  user_niche_playbooks: new Set([
    'id', 'user_id', 'profile_id', 'job_id', 'niche_label', 'videos_analyzed',
    'personal_winners_count', 'top_formats', 'winning_hook_patterns', 'retention_rules',
    'visual_and_text_rules', 'spoken_delivery_profile', 'personalized_script_structure',
    'cta_playbook', 'anti_patterns', 'updated_at',
  ]),
};

function createStrictSchemaSupabaseMock(options: {
  seed?: Partial<Record<'niche_learning_jobs' | 'niche_learning_items' | 'viral_patterns' | 'user_niche_playbooks' | 'global_reels' | 'global_creators', Record<string, unknown>[]>>;
  failItemsInsertMessage?: string | null;
  enforceOneActiveJobPerProfile?: boolean;
  allowedDurationBuckets?: ReadonlySet<string | null>;
  durationBucketNotNull?: boolean;
  allowedAnalysisSources?: ReadonlySet<string>;
} = {}): { client: SupabaseClient; tables: Record<string, Record<string, unknown>[]> } {
  const tables: Record<string, Record<string, unknown>[]> = {
    niche_learning_jobs: [...(options.seed?.niche_learning_jobs || [])],
    niche_learning_items: [...(options.seed?.niche_learning_items || [])],
    viral_patterns: [...(options.seed?.viral_patterns || [])],
    user_niche_playbooks: [...(options.seed?.user_niche_playbooks || [])],
    global_reels: [...(options.seed?.global_reels || [])],
    global_creators: [...(options.seed?.global_creators || [])],
  };

  const makeBuilder = (tableName: string) => {
    let op: 'select' | 'update' | 'insert' | 'upsert' | 'delete' = 'select';
    let payload: unknown = null;
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    let wantSingle = false;
    let wantMaybeSingle = false;
    let limitCount: number | null = null;
    let schemaError: string | null = null;

    const validateColumns = (obj: unknown) => {
      const allowed = STRICT_SCHEMA_COLUMNS[tableName];
      if (!allowed || !obj || typeof obj !== 'object') return;
      for (const key of Object.keys(obj as Record<string, unknown>)) {
        if (!allowed.has(key)) {
          schemaError = `Could not find the '${key}' column of '${tableName}' in the schema cache`;
          return;
        }
      }
    };

    const execute = async () => {
      if (schemaError) {
        return { data: null, error: { message: schemaError } };
      }
      const list = tables[tableName] || [];
      if (op === 'insert' || op === 'upsert') {
        if (tableName === 'niche_learning_items' && options.failItemsInsertMessage) {
          return { data: null, error: { message: options.failItemsInsertMessage } };
        }
        const rows = Array.isArray(payload) ? payload : [payload];
        for (const r of rows) {
          validateColumns(r);
          if (schemaError) return { data: null, error: { message: schemaError } };
          if (tableName === 'viral_patterns') {
            const bucket = (r as Record<string, unknown>).duration_bucket as string | null | undefined;
            if (options.durationBucketNotNull && (bucket === null || bucket === undefined)) {
              return {
                data: null,
                error: {
                  code: '23502',
                  message:
                    'null value in column "duration_bucket" of relation "viral_patterns" violates not-null constraint',
                },
              };
            }
            if (options.allowedDurationBuckets && !options.allowedDurationBuckets.has(bucket ?? null)) {
              return {
                data: null,
                error: {
                  code: '23514',
                  message:
                    'new row for relation "viral_patterns" violates check constraint "viral_patterns_duration_bucket_check"',
                },
              };
            }
            if (options.allowedAnalysisSources) {
              const src = String((r as Record<string, unknown>).analysis_source ?? '');
              if (!options.allowedAnalysisSources.has(src)) {
                return {
                  data: null,
                  error: {
                    code: '23514',
                    message:
                      'new row for relation "viral_patterns" violates check constraint "viral_patterns_analysis_source_check"',
                  },
                };
              }
            }
          }
        }
        if (tableName === 'niche_learning_jobs' && options.enforceOneActiveJobPerProfile) {
          for (const r of rows as Array<Record<string, unknown>>) {
            if (r.status === 'running' || r.status === 'queued') {
              const conflict = list.some(
                (existing) =>
                  existing.user_id === r.user_id &&
                  existing.profile_id === r.profile_id &&
                  (existing.status === 'running' || existing.status === 'queued')
              );
              if (conflict) {
                return {
                  data: null,
                  error: {
                    code: '23505',
                    message: 'duplicate key value violates unique constraint "idx_niche_jobs_one_active_per_profile"',
                  },
                };
              }
            }
          }
        }
        const inserted = rows.map((r, i) => ({
          id: (r as Record<string, unknown>).id || `${tableName}-${list.length + i + 1}`,
          ...(r as Record<string, unknown>),
        }));
        list.push(...inserted);
        tables[tableName] = list;
        return {
          data: wantSingle || wantMaybeSingle ? inserted[0] || null : inserted,
          error: null,
        };
      }
      const matched = list.filter((row) => filters.every((fn) => fn(row)));
      if (op === 'delete') {
        tables[tableName] = list.filter((row) => !filters.every((fn) => fn(row)));
        return {
          data: wantSingle || wantMaybeSingle ? matched[0] || null : matched,
          error: null,
        };
      }
      if (op === 'update') {
        validateColumns(payload);
        if (schemaError) return { data: null, error: { message: schemaError } };
        for (const row of matched) {
          Object.assign(row, payload as Record<string, unknown>);
        }
        return {
          data: wantSingle || wantMaybeSingle ? matched[0] || null : matched,
          error: null,
        };
      }
      const sliced = limitCount !== null ? matched.slice(0, limitCount) : matched;
      return {
        data: wantSingle || wantMaybeSingle ? sliced[0] || null : sliced,
        count: matched.length,
        error: null,
      };
    };

    const builder: Record<string, unknown> = {
      select: () => builder,
      update: (val: unknown) => {
        op = 'update';
        payload = val;
        return builder;
      },
      insert: (val: unknown) => {
        op = 'insert';
        payload = val;
        return builder;
      },
      upsert: (val: unknown) => {
        op = 'upsert';
        payload = val;
        return builder;
      },
      delete: () => {
        op = 'delete';
        return builder;
      },
      eq: (col: string, val: unknown) => {
        const allowed = STRICT_SCHEMA_COLUMNS[tableName];
        if (allowed && !allowed.has(col)) {
          schemaError = `column ${tableName}.${col} does not exist`;
        }
        filters.push((r) => r[col] === val);
        return builder;
      },
      in: (col: string, vals: unknown[]) => {
        filters.push((r) => vals.includes(r[col]));
        return builder;
      },
      not: () => builder,
      gte: () => builder,
      overlaps: () => builder,
      or: () => builder,
      order: (col: string) => {
        const allowed = STRICT_SCHEMA_COLUMNS[tableName];
        if (allowed && !allowed.has(col)) {
          schemaError = `column ${tableName}.${col} does not exist`;
        }
        return builder;
      },
      limit: (n: number) => {
        limitCount = n;
        return builder;
      },
      single: () => {
        wantSingle = true;
        return execute();
      },
      maybeSingle: () => {
        wantMaybeSingle = true;
        return execute();
      },
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
        execute().then(resolve, reject),
    };
    return builder;
  };

  return {
    client: { from: (name: string) => makeBuilder(name) } as unknown as SupabaseClient,
    tables,
  };
}

test('enqueue, worker tick, personal winners sync, and playbook synthesis adhere strictly to Postgres schema columns', async () => {
  const now = new Date().toISOString();
  const mech = makeValidMechanics();
  const strictMock = createStrictSchemaSupabaseMock({
    seed: {
      viral_patterns: [
        {
          id: 'vp-cached-1',
          scope: 'global',
          user_id: null,
          profile_id: null,
          platform: 'instagram',
          source_shortcode: 'CACHED01',
          source_url: 'https://www.instagram.com/reel/CACHED01/',
          creator_handle: 'storypro',
          thumbnail_url: 'https://cdn.example.com/thumb.jpg',
          original_niche: 'Creator Storytelling',
          niche_tags: ['creator storytelling', 'storytelling'],
          views: 250000,
          likes: 12000,
          comments: 400,
          creator_median_views: 25000,
          outlier_score: 10,
          duration_sec: 32,
          duration_bucket: '15s_35s',
          ...mech,
          is_active: true,
          analyzed_at: now,
          raw_transcript: 'Opening hook transcript line.',
          raw_caption: 'How to structure creator storytelling hooks without fluff.',
        },
      ],
      global_reels: [
        {
          shortcode: 'POOL01',
          permalink: 'https://www.instagram.com/reel/POOL01/',
          creator_handle: 'storycraft',
          title: '3-Beat Creator Storytelling',
          caption: 'Creator storytelling starts in second one with a concrete visual stake and tight payoff.',
          views: 190000,
          likes: 9100,
          comments: 210,
          outlier_score: 7.6,
          transcript: 'Creator storytelling works when you cut the warm-up and open mid-conflict.',
          niche_tags: ['creator storytelling'],
          search_tags: ['storytelling'],
          media_unavailable: false,
        },
      ],
    },
  });

  const syncedPersonal = await syncPersonalWinnersToViralPatterns({
    userId: 'user-schema-1',
    profileId: 'profile-schema-1',
    nicheLabel: 'Creator Storytelling',
    nicheTags: ['creator storytelling'],
    provenWinners: [
      {
        id: 'pw-1',
        platform: 'instagram',
        sourceType: 'video_url',
        sourceUrl: 'https://www.instagram.com/reel/PW01/',
        sourceShortcode: 'PW01',
        title: 'My Best Story Hook',
        views: 180000,
        likes: 9000,
        comments: 300,
        outlierScore: 6.2,
        durationSec: 28,
        formatSubtype: 'talking_head',
        thumbnailUrl: null,
        whyItWorked: 'Direct stake in sentence one.',
        howItWorked: 'Cut directly to proof.',
        repeatableFormula: 'Hook + Proof + Payoff',
        hookBreakdown: {
          spokenLinePattern: 'Start inside the conflict',
          onScreenTextPattern: 'WAIT FOR SECOND 4',
          visualInterrupt: 'Immediate screen cut',
        },
        beatsJson: [
          { beat: 1, time: '0:00-0:03', role: 'Hook', mechanic: 'Stake', visualCue: 'Close up' },
          { beat: 2, time: '0:03-0:18', role: 'Build', mechanic: 'Proof', visualCue: 'Timeline' },
          { beat: 3, time: '0:18-0:28', role: 'Payoff', mechanic: 'Resolution', visualCue: 'Summary' },
        ],
        analysisSource: 'manual',
        analyzedAt: now,
      },
    ],
    supabaseClient: strictMock.client,
  });
  assert.equal(syncedPersonal, 1);

  const prevKey = process.env.SCRAPECREATORS_API_KEY;
  process.env.SCRAPECREATORS_API_KEY = '';
  try {
    const enq = await enqueueNicheLearningJob(
      'user-schema-1',
      'profile-schema-1',
      { niche: 'Creator Storytelling' },
      { triggeredBy: 'admin_manual', supabaseClient: strictMock.client, waitForDiscovery: true }
    );
    assert.equal(enq.ok, true);
    assert.equal(enq.cachedHits, 1);
    assert.equal(enq.queuedCandidates, 1);
    assert.equal(enq.job?.status, 'running');
    assert.equal('error_message' in (strictMock.tables.niche_learning_jobs[0] || {}), false);

    // Tick processes POOL01 cleanly without writing forbidden columns
    const tick = await runSingleNicheLearnerTick({
      supabaseClient: strictMock.client,
      dissectItemFn: async () => makeValidMechanics(),
    });
    assert.equal(tick.processed, true);
    assert.equal(tick.outcome, 'completed');
    assert.equal(strictMock.tables.niche_learning_jobs[0].completed_videos, 2);

    // Playbook synthesis succeeds cleanly without synthesized_at column error
    const playbook = await synthesizeUserNichePlaybook(enq.job!.id, {
      supabaseClient: strictMock.client,
    });
    assert.ok(playbook);
    assert.equal(strictMock.tables.niche_learning_jobs[0].status, 'completed');
    assert.equal('synthesized_at' in (strictMock.tables.user_niche_playbooks[0] || {}), false);
  } finally {
    process.env.SCRAPECREATORS_API_KEY = prevKey;
  }
});

test('non-swallowed insert errors and 0-candidate ticks mark job failed with exact last_error instead of sitting idle RUNNING', async () => {
  const prevKey = process.env.SCRAPECREATORS_API_KEY;
  process.env.SCRAPECREATORS_API_KEY = '';
  try {
    // Case A: niche_learning_items insert fails -> job fails immediately with real last_error
    const failInsertMock = createStrictSchemaSupabaseMock({
      failItemsInsertMessage: 'permission denied for table niche_learning_items',
      seed: {
        global_reels: [
          {
            shortcode: 'POOL02',
            permalink: 'https://www.instagram.com/reel/POOL02/',
            creator_handle: 'creator2',
            title: 'Story Hook',
            caption: 'A sufficiently detailed creator storytelling caption for testing pool discovery.',
            views: 90000,
            likes: 3000,
            comments: 90,
            outlier_score: 4.5,
            media_unavailable: false,
          },
        ],
      },
    });
    const enqErr = await enqueueNicheLearningJob(
      'user-fail',
      'profile-fail',
      { niche: 'Creator Storytelling' },
      { supabaseClient: failInsertMock.client, waitForDiscovery: true }
    );
    assert.equal(enqErr.queuedCandidates, 0);
    assert.equal(enqErr.job?.status, 'failed');
    assert.match(String(failInsertMock.tables.niche_learning_jobs[0].last_error), /permission denied/i);

    // Case B: Existing QUEUED job with 0 items recovers to RUNNING on boot recovery, runs discovery on tick, and fails cleanly with last_error if 0 candidates exist
    const now = new Date().toISOString();
    const idleJobMock = createStrictSchemaSupabaseMock({
      seed: {
        niche_learning_jobs: [
          {
            id: 'job-idle-0',
            user_id: 'user-idle',
            profile_id: 'profile-idle',
            niche_label: 'Creator Storytelling',
            niche_tags: ['creator storytelling'],
            search_queries: ['creator storytelling'],
            status: 'queued',
            target_videos: 30,
            completed_videos: 0,
            cached_hits: 0,
            skipped_videos: 0,
            current_step: 'Discovering fresh Creator Storytelling candidates...',
            last_error: null,
            created_at: now,
            updated_at: now,
          },
        ],
      },
    });
    const recoveredEmpty = await recoverStuckAnalyzingItems(idleJobMock.client);
    assert.equal(recoveredEmpty, 1);
    assert.equal(idleJobMock.tables.niche_learning_jobs[0].status, 'running');

    const tickRes = await runSingleNicheLearnerTick({ supabaseClient: idleJobMock.client });
    assert.equal(tickRes.processed, true);
    assert.equal(tickRes.outcome, 'failed_no_candidates');
    assert.equal(idleJobMock.tables.niche_learning_jobs[0].status, 'failed');
    assert.equal(idleJobMock.tables.niche_learning_jobs[0].current_step, 'Discovery failed');
    assert.ok(String(idleJobMock.tables.niche_learning_jobs[0].last_error || '').length > 10);
  } finally {
    process.env.SCRAPECREATORS_API_KEY = prevKey;
  }
});

test('POST /trigger returns HTTP 202 immediately, enforces one active job per profile, and control supports run_now & delete', async () => {
  const prevKey = process.env.SCRAPECREATORS_API_KEY;
  process.env.SCRAPECREATORS_API_KEY = '';
  const now = new Date().toISOString();
  const mock = createStrictSchemaSupabaseMock({
    enforceOneActiveJobPerProfile: true,
    seed: {
      niche_learning_jobs: [
        {
          id: 'job-old-active',
          user_id: 'uid-admin',
          profile_id: 'profile-primary',
          niche_label: 'Old Stuck Job',
          niche_tags: ['old'],
          search_queries: ['old'],
          status: 'queued',
          target_videos: 30,
          completed_videos: 0,
          cached_hits: 0,
          skipped_videos: 0,
          current_step: 'Discovering candidate videos...',
          last_error: null,
          created_at: now,
          updated_at: now,
        },
      ],
      niche_learning_items: [
        {
          id: 'item-old-1',
          job_id: 'job-old-active',
          user_id: 'uid-admin',
          profile_id: 'profile-primary',
          platform: 'instagram',
          source_shortcode: 'OLD1',
          status: 'queued',
          from_cache: false,
          created_at: now,
        },
      ],
    },
  });

  const app = express();
  app.use(express.json());
  app.use('/api/admin/niche-learning', createAdminNicheLearningRouter(mock.client));

  setSupabaseTokenVerifierForTests(async (token) => {
    if (token === 'admin-jwt') {
      return {
        uid: 'uid-admin',
        id: 'uid-admin',
        email: 'aiorevenco@gmail.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    return null;
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;

  try {
    const startMs = Date.now();
    const triggerRes = await fetch(`http://127.0.0.1:${port}/api/admin/niche-learning/trigger`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer admin-jwt',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        profileId: 'profile-primary',
        nicheLabel: 'Creator Storytelling',
        forceRefresh: false,
      }),
    });
    const elapsedMs = Date.now() - startMs;

    assert.equal(triggerRes.status, 202);
    assert.equal(elapsedMs < 1500, true, `Expected < 1500ms trigger response, got ${elapsedMs}ms`);
    const triggerJson = (await triggerRes.json()) as {
      ok: boolean;
      created: boolean;
      job: NicheLearningJobRow | null;
    };
    assert.equal(triggerJson.ok, true);
    assert.equal(triggerJson.created, true);
    assert.equal(triggerJson.job?.status, 'running');
    assert.equal(triggerJson.job?.current_step, 'Discovering candidate videos...');

    // Old conflicting active job must have been paused cleanly
    const oldJob = mock.tables.niche_learning_jobs.find((j) => j.id === 'job-old-active');
    assert.equal(oldJob?.status, 'paused');

    // run_now transitions paused job back to running immediately
    const runNowRes = await fetch(
      `http://127.0.0.1:${port}/api/admin/niche-learning/jobs/job-old-active/control`,
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer admin-jwt',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ action: 'run_now' }),
      }
    );
    assert.equal(runNowRes.status, 200);
    const runNowJson = (await runNowRes.json()) as { ok: boolean; job: NicheLearningJobRow };
    assert.equal(runNowJson.ok, true);
    assert.equal(runNowJson.job.status, 'running');

    // Allow immediate tick to settle cleanly before deleting
    await new Promise((r) => setTimeout(r, 40));

    // delete removes both the job row and its items
    const delRes = await fetch(
      `http://127.0.0.1:${port}/api/admin/niche-learning/jobs/job-old-active/control`,
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer admin-jwt',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ action: 'delete' }),
      }
    );
    assert.equal(delRes.status, 200);
    const delJson = (await delRes.json()) as { ok: boolean; deleted: boolean };
    assert.equal(delJson.ok, true);
    assert.equal(delJson.deleted, true);
    assert.equal(mock.tables.niche_learning_jobs.some((j) => j.id === 'job-old-active'), false);
    assert.equal(mock.tables.niche_learning_items.some((i) => i.job_id === 'job-old-active'), false);
  } finally {
    process.env.SCRAPECREATORS_API_KEY = prevKey;
    setSupabaseTokenVerifierForTests(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('parseDissectionJson recovers markdown fences, prose wrappers, trailing commas, and 1-element arrays', () => {
  const validObj = makeValidMechanics();
  const validJson = JSON.stringify(validObj);

  assert.deepEqual(parseDissectionJson(`  \n\`\`\`json\n${validJson}\n\`\`\`  `), validObj);
  assert.deepEqual(
    parseDissectionJson(
      `Here is the extracted dissection:\n{\n  "format_category": "short_form_video",\n  "tags": ["a", "b",],\n  "quality_score": 8,\n}\nEnd of response.`
    ),
    { format_category: 'short_form_video', tags: ['a', 'b'], quality_score: 8 }
  );
  assert.deepEqual(parseDissectionJson(`[${validJson}]`), validObj);
  assert.equal(parseDissectionJson('not json at all'), null);
  assert.equal(parseDissectionJson('[{"a":1},{"b":2}]'), null);
});

test('runLlmDissectionDetailedForItem enforces JSON config >=3072 tokens, retries once on parse failure, and surfaces preview diagnostics', async () => {
  const sampleItem: NicheLearningItemRow = {
    id: 'item-json-1',
    job_id: 'job-json-1',
    user_id: 'user-1',
    profile_id: 'profile-1',
    pattern_id: null,
    source_platform: 'instagram',
    source_shortcode: 'MiaOutlier1',
    source_url: 'https://www.instagram.com/reel/MiaOutlier1/',
    creator_handle: 'miaisthesocials',
    thumbnail_url: null,
    views: 948000,
    likes: 42000,
    comments: 1100,
    creator_median_views: 37000,
    outlier_score: 25.6,
    duration_sec: 32,
    status: 'analyzing',
    from_cache: false,
    analysis_source: 'caption_only',
    skip_reason: null,
    raw_transcript: null,
    raw_caption: 'Three mistakes keeping your storytelling flat in the first 3 seconds — save this breakdown.',
    mechanics_json: null,
    quality_score: null,
    format_subtype: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  // Case 1: Attempt 1 fails with truncated text -> Attempt 2 recovers valid JSON cleanly
  const recordedConfigs: Array<Record<string, unknown>> = [];
  let callCount = 0;
  const recoverResult = await runLlmDissectionDetailedForItem({
    item: sampleItem,
    nicheLabel: 'Creator Storytelling',
    transcript: '',
    caption: sampleItem.raw_caption || '',
    analysisSource: 'caption_only',
    executeFn: (async (opts: any) => {
      callCount += 1;
      recordedConfigs.push((opts.params?.config || {}) as Record<string, unknown>);
      const text =
        callCount === 1
          ? '{"format_category":"short_form_video","broken":'
          : `\`\`\`json\n${JSON.stringify(makeValidMechanics())}\n\`\`\``;
      return {
        response: {
          candidates: [{ finishReason: callCount === 1 ? 'MAX_TOKENS' : 'STOP', content: { parts: [{ text }] } }],
        },
        provider: 'ai_studio',
        routingProfile: 'lean',
        modelUsed: 'gemini-3.8-flash',
        thinkingLevelUsed: 'medium',
        tier: 'creative',
        task: opts.task || 'research-skill',
        attemptedModels: ['gemini-3.8-flash'],
        usedByok: false,
      };
    }) as any,
  });

  assert.equal(callCount, 2);
  assert.ok(recoverResult.mechanics);
  assert.equal(recordedConfigs[0].responseMimeType, 'application/json');
  assert.equal(Number(recordedConfigs[0].maxOutputTokens) >= 3072, true);
  assert.equal(
    Number(recordedConfigs[0].temperature) >= 0.2 && Number(recordedConfigs[0].temperature) <= 0.3,
    true
  );

  // Case 2: Both attempts fail -> skipReason includes diagnostic raw preview instead of blind invalid_json_object
  const failResult = await runLlmDissectionDetailedForItem({
    item: sampleItem,
    nicheLabel: 'Creator Storytelling',
    transcript: '',
    caption: sampleItem.raw_caption || '',
    analysisSource: 'caption_only',
    executeFn: (async () => ({
      response: {
        candidates: [
          {
            finishReason: 'STOP',
            content: { parts: [{ text: 'Sorry I cannot dissect without video bytes right now.' }] },
          },
        ],
      },
      provider: 'ai_studio',
      routingProfile: 'lean',
      modelUsed: 'gemini-3.8-flash',
      thinkingLevelUsed: 'medium',
      tier: 'creative',
      task: 'research-skill',
      attemptedModels: ['gemini-3.8-flash'],
      usedByok: false,
    })) as any,
  });

  assert.equal(failResult.mechanics, null);
  assert.match(String(failResult.skipReason), /^invalid_json_object: Sorry I cannot dissect/i);
});

test('extractTranscriptTextFromScrapeCreatorsPayload & fetchReelTranscriptForLearning reuse global_reels cache before ScrapeCreators', async () => {
  assert.equal(
    extractTranscriptTextFromScrapeCreatorsPayload({
      data: { transcripts: [{ text: 'First spoken line.' }, { text: 'Second spoken line.' }] },
    }),
    'First spoken line. Second spoken line.'
  );

  const mock = createStrictSchemaSupabaseMock({
    seed: {
      global_reels: [
        {
          shortcode: 'CachedReel99',
          transcript: 'This spoken transcript was already cached in global_reels for instant reuse.',
        },
      ],
    },
  });

  const fetched = await fetchReelTranscriptForLearning('https://www.instagram.com/p/CachedReel99/?igsh=xyz', {
    shortcode: 'CachedReel99',
    supabaseClient: mock.client,
  });
  assert.match(fetched, /already cached in global_reels/i);
});

test('viral_patterns insert recovers automatically from viral_patterns_duration_bucket_check and caches matched scheme', async () => {
  resetDurationBucketSchemeCacheForTests();
  try {
    const now = new Date().toISOString();
    const mock = createStrictSchemaSupabaseMock({
      allowedDurationBuckets: new Set(['short', 'medium', 'long']),
      seed: {
        niche_learning_jobs: [
          {
            id: 'job-dbucket-1',
            user_id: 'user-db-1',
            profile_id: 'profile-db-1',
            niche_label: 'Creator Storytelling',
            niche_tags: ['creator storytelling'],
            search_queries: ['creator storytelling'],
            status: 'running',
            target_videos: 5,
            completed_videos: 0,
            cached_hits: 0,
            skipped_videos: 0,
            current_step: 'Running...',
            last_error: null,
            created_at: now,
            updated_at: now,
          },
        ],
        niche_learning_items: [
          {
            id: 'item-db-1',
            job_id: 'job-dbucket-1',
            user_id: 'user-db-1',
            profile_id: 'profile-db-1',
            platform: 'instagram',
            source_shortcode: 'DBUCKET01',
            source_url: 'https://www.instagram.com/reel/DBUCKET01/',
            creator_handle: 'creatorone',
            views: 180000,
            likes: 9000,
            comments: 210,
            creator_median_views: 18000,
            outlier_score: 10,
            duration_sec: 28,
            status: 'queued',
            from_cache: false,
            raw_caption: 'Save this 3-part storytelling hook structure before filming your next Reel.',
            created_at: now,
          },
          {
            id: 'item-db-2',
            job_id: 'job-dbucket-1',
            user_id: 'user-db-1',
            profile_id: 'profile-db-1',
            platform: 'instagram',
            source_shortcode: 'DBUCKET02',
            source_url: 'https://www.instagram.com/reel/DBUCKET02/',
            creator_handle: 'creatortwo',
            views: 150000,
            likes: 7500,
            comments: 150,
            creator_median_views: 15000,
            outlier_score: 10,
            duration_sec: 55,
            status: 'queued',
            from_cache: false,
            raw_caption: 'How to pace a 55-second narrative breakdown with zero retention drop-off.',
            created_at: now,
          },
        ],
      },
    });

    const tick1 = await runSingleNicheLearnerTick({
      supabaseClient: mock.client,
      preferredJobId: 'job-dbucket-1',
      fetchTranscriptFn: async () => 'Spoken hook line with concrete proof and payoff at the end.',
      dissectItemFn: async () => makeValidMechanics(),
    });
    assert.equal(tick1.outcome, 'completed');
    assert.equal(mock.tables.viral_patterns.length, 1);
    assert.equal(mock.tables.viral_patterns[0].duration_bucket, 'medium');
    assert.ok(mock.tables.niche_learning_items[0].pattern_id);

    const tick2 = await runSingleNicheLearnerTick({
      supabaseClient: mock.client,
      preferredJobId: 'job-dbucket-1',
      fetchTranscriptFn: async () => 'Second video spoken transcript with clear three beat pacing structure.',
      dissectItemFn: async () => makeValidMechanics(),
    });
    assert.equal(tick2.outcome, 'completed');
    assert.equal(mock.tables.viral_patterns.length, 2);
    assert.equal(mock.tables.viral_patterns[1].duration_bucket, 'long');
    assert.ok(mock.tables.niche_learning_items[1].pattern_id);
  } finally {
    resetDurationBucketSchemeCacheForTests();
  }
});

test('viral_patterns insert handles duration_bucket NOT NULL when duration_sec is null and recovers analysis_source_check', async () => {
  resetDurationBucketSchemeCacheForTests();
  try {
    const now = new Date().toISOString();
    const mock = createStrictSchemaSupabaseMock({
      durationBucketNotNull: true,
      allowedDurationBuckets: new Set(['short', 'medium', 'long']),
      allowedAnalysisSources: new Set(['transcript_only', 'metrics_and_caption', 'manual']),
      seed: {
        niche_learning_jobs: [
          {
            id: 'job-schema-combo',
            user_id: 'user-combo-1',
            profile_id: 'profile-combo-1',
            niche_label: 'Creator Storytelling',
            niche_tags: ['creator storytelling'],
            search_queries: ['creator storytelling'],
            status: 'running',
            target_videos: 5,
            completed_videos: 0,
            cached_hits: 0,
            skipped_videos: 0,
            current_step: 'Running...',
            last_error: null,
            created_at: now,
            updated_at: now,
          },
        ],
        niche_learning_items: [
          {
            id: 'item-combo-1',
            job_id: 'job-schema-combo',
            user_id: 'user-combo-1',
            profile_id: 'profile-combo-1',
            platform: 'instagram',
            source_shortcode: 'COMBO01',
            source_url: 'https://www.instagram.com/reel/COMBO01/',
            creator_handle: 'creatorcombo1',
            views: 210000,
            likes: 11000,
            comments: 310,
            creator_median_views: 21000,
            outlier_score: 10,
            duration_sec: null,
            status: 'queued',
            from_cache: false,
            raw_caption: 'Storytelling hook breakdown with zero duration metadata.',
            created_at: now,
          },
          {
            id: 'item-combo-2',
            job_id: 'job-schema-combo',
            user_id: 'user-combo-1',
            profile_id: 'profile-combo-1',
            platform: 'instagram',
            source_shortcode: 'COMBO02',
            source_url: 'https://www.instagram.com/reel/COMBO02/',
            creator_handle: 'creatorcombo2',
            views: 190000,
            likes: 9200,
            comments: 205,
            creator_median_views: 19000,
            outlier_score: 10,
            duration_sec: 16,
            status: 'queued',
            from_cache: false,
            raw_caption: 'Fast 16s visual proof reel with strong retention loop.',
            created_at: now,
          },
        ],
      },
    });

    const tick1 = await runSingleNicheLearnerTick({
      supabaseClient: mock.client,
      preferredJobId: 'job-schema-combo',
      fetchTranscriptFn: async () => 'Genuine spoken transcript line with concrete proof and pacing.',
      dissectItemFn: async () => makeValidMechanics(),
    });
    assert.equal(tick1.outcome, 'completed');
    assert.equal(mock.tables.viral_patterns.length, 1);
    assert.equal(mock.tables.viral_patterns[0].duration_bucket, 'medium');
    assert.equal(mock.tables.viral_patterns[0].analysis_source, 'transcript_only');
    assert.ok(mock.tables.niche_learning_items[0].pattern_id);

    const tick2 = await runSingleNicheLearnerTick({
      supabaseClient: mock.client,
      preferredJobId: 'job-schema-combo',
      fetchTranscriptFn: async () => '',
      dissectItemFn: async () => makeValidMechanics(),
    });
    assert.equal(tick2.outcome, 'completed');
    assert.equal(mock.tables.viral_patterns.length, 2);
    assert.equal(mock.tables.viral_patterns[1].duration_bucket, 'short');
    assert.equal(mock.tables.viral_patterns[1].analysis_source, 'metrics_and_caption');
    assert.ok(mock.tables.niche_learning_items[1].pattern_id);
  } finally {
    resetDurationBucketSchemeCacheForTests();
  }
});

test('isTransientPgConnectionError & withTransientDbRetry recover from wrapped Connection terminated unexpectedly errors', async () => {
  const drizzleWrappedErr = new Error('Failed query: select ...', {
    cause: new Error('Connection terminated unexpectedly'),
  });
  assert.equal(isTransientPgConnectionError(drizzleWrappedErr), true);
  assert.equal(isTransientPgConnectionError(new Error('invalid input syntax for type uuid')), false);

  let attempts = 0;
  const result = await withTransientDbRetry(async () => {
    attempts += 1;
    if (attempts === 1) {
      throw drizzleWrappedErr;
    }
    return { ok: true };
  }, 'test_query');

  assert.equal(attempts, 2);
  assert.deepEqual(result, { ok: true });
});

test('MIN_VIEWS defaults to 25000 and worker pre-LLM guard skips < 25K items cleanly without calling LLM and advances', async () => {
  assert.equal(MIN_VIEWS, 25000);
  const now = new Date().toISOString();
  const mock = createStrictSchemaSupabaseMock({
    seed: {
      niche_learning_jobs: [
        {
          id: 'job-min-views',
          user_id: 'user-mv-1',
          profile_id: 'profile-mv-1',
          niche_label: 'Creator Storytelling',
          niche_tags: ['creator storytelling'],
          search_queries: ['creator storytelling'],
          status: 'running',
          target_videos: 30,
          completed_videos: 0,
          cached_hits: 0,
          skipped_videos: 0,
          current_step: 'Queued candidates...',
          last_error: null,
          created_at: now,
          updated_at: now,
        },
      ],
      niche_learning_items: [
        {
          id: 'item-low-1',
          job_id: 'job-min-views',
          user_id: 'user-mv-1',
          profile_id: 'profile-mv-1',
          platform: 'instagram',
          source_shortcode: 'LOW01',
          source_url: 'https://www.instagram.com/reel/LOW01/',
          creator_handle: 'smallacct',
          views: 12400,
          likes: 400,
          comments: 15,
          creator_median_views: 1000,
          outlier_score: 12.4,
          duration_sec: 22,
          status: 'queued',
          from_cache: false,
          raw_caption: 'This video has high outlier ratio but only 12.4K views so it must be skipped pre-LLM.',
          created_at: now,
        },
        {
          id: 'item-high-1',
          job_id: 'job-min-views',
          user_id: 'user-mv-1',
          profile_id: 'profile-mv-1',
          platform: 'instagram',
          source_shortcode: 'HIGH01',
          source_url: 'https://www.instagram.com/reel/HIGH01/',
          creator_handle: 'bigcreator',
          views: 42000,
          likes: 2100,
          comments: 80,
          creator_median_views: 6000,
          outlier_score: 7.0,
          duration_sec: 28,
          status: 'queued',
          from_cache: false,
          raw_caption: 'Strong storytelling breakdown with clear curiosity gap and 42K verified views.',
          created_at: now,
        },
      ],
    },
  });

  const llmShortcodesCalled: string[] = [];
  const tick = await runSingleNicheLearnerTick({
    supabaseClient: mock.client,
    preferredJobId: 'job-min-views',
    fetchTranscriptFn: async () => 'Spoken hook breakdown with clear pacing and structural payoff.',
    dissectItemFn: async ({ item }) => {
      llmShortcodesCalled.push(String(item.source_shortcode));
      return makeValidMechanics();
    },
  });

  assert.equal(tick.processed, true);
  assert.equal(tick.outcome, 'completed');
  assert.deepEqual(llmShortcodesCalled, ['HIGH01']);

  const lowRow = mock.tables.niche_learning_items.find((r) => r.id === 'item-low-1');
  const highRow = mock.tables.niche_learning_items.find((r) => r.id === 'item-high-1');
  assert.equal(lowRow?.status, 'skipped');
  assert.equal(lowRow?.skip_reason, 'below_min_views_25k');
  assert.equal(highRow?.status, 'completed');
  assert.equal(mock.tables.niche_learning_jobs[0].skipped_videos, 1);
  assert.equal(mock.tables.niche_learning_jobs[0].completed_videos, 1);
});

test('global cache lookup and playbook synthesis enforce MIN_VIEWS = 25000 while preserving personal winners', async () => {
  const now = new Date().toISOString();
  const mock = createStrictSchemaSupabaseMock({
    seed: {
      niche_learning_jobs: [
        {
          id: 'job-cache-floor',
          user_id: 'user-cf-1',
          profile_id: 'profile-cf-1',
          niche_label: 'Creator Storytelling',
          niche_tags: ['creator storytelling'],
          search_queries: ['creator storytelling'],
          status: 'running',
          target_videos: 10,
          completed_videos: 0,
          cached_hits: 0,
          skipped_videos: 0,
          current_step: 'Checking cache...',
          last_error: null,
          creator_dna_snapshot: {
            niche: 'Creator Storytelling',
            tabooWords: [],
            contentOutputLanguage: 'English',
          },
          created_at: now,
          updated_at: now,
        },
      ],
      viral_patterns: [
        {
          id: 'vp-low',
          scope: 'global',
          is_active: true,
          quality_score: 9,
          views: 18500,
          outlier_score: 9.2,
          niche_tags: ['creator storytelling'],
          source_shortcode: 'CA_LOW',
          source_url: 'https://www.instagram.com/reel/CA_LOW/',
          format_subtype: 'talking_head',
          skeleton_title: 'Under Floor Pattern',
          why_it_worked: 'Too few total views to enter cache hits.',
          how_to_adapt_to_any_niche: 'Adapt low-view reel.',
          hook_breakdown: { spoken_line_pattern: 'Low hook', on_screen_text_pattern: 'unverified', visual_interrupt: 'unverified' },
          beats_json: [{ beat: 1, time: '0-3s', role: 'Hook', mechanic: 'Hook', visual_cue: 'Cue' }],
          analyzed_at: now,
        },
        {
          id: 'vp-high',
          scope: 'global',
          is_active: true,
          quality_score: 9,
          views: 120000,
          outlier_score: 6.4,
          niche_tags: ['creator storytelling'],
          source_shortcode: 'CA_HIGH',
          source_url: 'https://www.instagram.com/reel/CA_HIGH/',
          format_subtype: 'storytelling_case_study',
          skeleton_title: 'Origin Pivot Case Study',
          why_it_worked: 'Opens with specific numbers and earns retention via contrast.',
          how_to_adapt_to_any_niche: 'Contrast early struggle with exact transformation metric.',
          hook_breakdown: { spoken_line_pattern: 'When I started with $0...', on_screen_text_pattern: 'unverified', visual_interrupt: 'unverified' },
          beats_json: [{ beat: 1, time: '0-3s', role: 'Hook', mechanic: 'Number contrast', visual_cue: 'Cut' }],
          analyzed_at: now,
        },
        {
          id: 'vp-personal',
          scope: 'personal',
          user_id: 'user-cf-1',
          profile_id: 'profile-cf-1',
          is_active: true,
          quality_score: 9,
          views: 11000,
          outlier_score: 4.1,
          niche_tags: ['creator storytelling'],
          source_shortcode: 'PERSONAL_LOW',
          format_subtype: 'talking_head',
          skeleton_title: 'Personal Winner Formula',
          why_it_worked: 'Creator personal winner below 25K must still be included.',
          how_to_adapt_to_any_niche: 'Reuse direct creator opener.',
          hook_breakdown: { spoken_line_pattern: 'Here is what worked for me', on_screen_text_pattern: 'unverified', visual_interrupt: 'unverified' },
          beats_json: [{ beat: 1, time: '0-3s', role: 'Hook', mechanic: 'Personal story', visual_cue: 'Selfie' }],
          analyzed_at: now,
        },
      ],
    },
  });

  // Trigger discovery/cache phase with forceRefresh=false; stop after 60-day cache check if target met or check inserted items
  await runDiscoveryAndFirstTick('job-cache-floor', {
    userId: 'user-cf-1',
    profileId: 'profile-cf-1',
    normalizedLabel: 'Creator Storytelling',
    nicheTags: ['creator storytelling'],
    searchQueries: [],
    targetVideos: 1,
    forceRefresh: false,
    creatorDna: { niche: 'Creator Storytelling' },
    supabaseClient: mock.client,
  });

  assert.equal(mock.tables.niche_learning_items.length, 1);
  assert.equal(mock.tables.niche_learning_items[0].source_shortcode, 'CA_HIGH');

  // Also test playbook synthesis filtering out any manually/previously seeded completed <25K item while keeping personal winner
  mock.tables.niche_learning_items.push({
    id: 'item-pb-low',
    job_id: 'job-cache-floor',
    user_id: 'user-cf-1',
    profile_id: 'profile-cf-1',
    platform: 'instagram',
    source_shortcode: 'PB_LOW',
    views: 9500,
    outlier_score: 5.0,
    quality_score: 9,
    status: 'completed',
    format_subtype: 'pov_process',
    why_it_worked: 'Should be excluded from playbook synthesis.',
    created_at: now,
  });

  const savedPlaybook = await synthesizeUserNichePlaybook('job-cache-floor', {
    supabaseClient: mock.client,
  });
  assert.ok(savedPlaybook);
  assert.equal(savedPlaybook.videos_analyzed, 1);
  assert.equal(savedPlaybook.personal_winners_count, 1);
});

test('skeleton_title saves cleanly when supported, unverified is never picked as subtitle, and Learning Lab row subtitle obeys exact fallback chain', async () => {
  const now = new Date().toISOString();
  // Create a mock DB that DOES include skeleton_title on niche_learning_items to verify direct persistence too
  const baseMock = createInMemorySupabaseMock({
    niche_learning_jobs: [
      {
        id: 'job-title-1',
        user_id: 'user-t1',
        profile_id: 'profile-t1',
        niche_label: 'Creator Education',
        niche_tags: ['creator education'],
        search_queries: ['creator education'],
        status: 'running',
        target_videos: 30,
        completed_videos: 0,
        cached_hits: 0,
        skipped_videos: 0,
        current_step: 'Analyzing...',
        error_message: null,
        creator_dna_snapshot: null,
        started_at: now,
        finished_at: null,
        created_at: now,
        updated_at: now,
      },
    ],
    niche_learning_items: [
      {
        id: 'item-title-1',
        job_id: 'job-title-1',
        user_id: 'user-t1',
        profile_id: 'profile-t1',
        pattern_id: null,
        source_platform: 'instagram',
        source_shortcode: 'TITLE01',
        source_url: 'https://www.instagram.com/reel/TITLE01/',
        creator_handle: 'educator',
        thumbnail_url: null,
        views: 95000,
        likes: 4200,
        comments: 140,
        creator_median_views: 15000,
        outlier_score: 6.3,
        duration_sec: 32,
        status: 'queued',
        from_cache: false,
        analysis_source: null,
        skip_reason: null,
        raw_transcript: null,
        raw_caption: 'Here is how to turn boring tutorials into binge-worthy micro stories.',
        mechanics_json: null,
        quality_score: null,
        format_subtype: null,
        created_at: now,
        updated_at: now,
      },
    ],
  });

  const unverifiedTitleMechanics = makeValidMechanics({
    skeleton_title: 'unverified',
    hook_breakdown: {
      spoken_line_pattern: 'Stop explaining features — show the transformation first',
      on_screen_text_pattern: 'unverified',
      visual_interrupt: 'unverified',
    },
  });

  const tickRes = await runSingleNicheLearnerTick({
    supabaseClient: baseMock.client,
    preferredJobId: 'job-title-1',
    fetchTranscriptFn: async () => 'Stop explaining features and start showing the outcome in frame one.',
    dissectItemFn: async () => unverifiedTitleMechanics,
  });

  assert.equal(tickRes.outcome, 'completed');
  const savedItem = baseMock.tables.niche_learning_items[0];
  assert.notEqual(String(savedItem.skeleton_title || '').toLowerCase(), 'unverified');
  assert.equal(
    savedItem.skeleton_title,
    'Stop explaining features — show the transformation first'
  );

  // Verify UI row subtitle helper priority & unverified filtering
  const baseItem: NicheLearningItemRow = {
    id: 'ui-1',
    job_id: 'job-1',
    user_id: 'u-1',
    profile_id: 'p-1',
    pattern_id: null,
    source_platform: 'instagram',
    source_shortcode: 'UI01',
    source_url: null,
    creator_handle: 'creator',
    thumbnail_url: null,
    views: 50000,
    likes: 1000,
    comments: 50,
    creator_median_views: 10000,
    outlier_score: 5,
    duration_sec: 25,
    status: 'completed',
    from_cache: false,
    analysis_source: 'caption_only',
    skip_reason: null,
    raw_transcript: null,
    raw_caption: null,
    mechanics_json: null,
    quality_score: 8,
    format_subtype: 'talking_head',
    created_at: now,
    updated_at: now,
  };

  // 1. Ignores "unverified" skeleton_title & on_screen_text_pattern and uses spoken_line_pattern
  assert.equal(
    getAiLearningItemSubtitle({
      ...baseItem,
      mechanics_json: makeValidMechanics({
        skeleton_title: 'unverified',
        hook_breakdown: {
          spoken_line_pattern: 'Contrarian opener against common advice',
          on_screen_text_pattern: 'unverified',
          visual_interrupt: 'unverified',
        },
      }),
    }),
    'Contrarian opener against common advice'
  );

  // 2. Ignores "NONE" spoken_line_pattern and "unverified" on_screen_text_pattern, falls back to why_it_worked
  assert.equal(
    getAiLearningItemSubtitle({
      ...baseItem,
      mechanics_json: makeValidMechanics({
        skeleton_title: 'unverified',
        hook_breakdown: {
          spoken_line_pattern: 'NONE',
          on_screen_text_pattern: 'unverified',
          visual_interrupt: 'unverified',
        },
        why_it_worked: 'Creates instant cognitive dissonance before revealing the checklist.',
      }),
    }),
    'Creates instant cognitive dissonance before revealing the checklist.'
  );

  // 3. If all 4 text fields are unverified/NONE, falls back cleanly via formatSubtypeLabel / format_subtype
  assert.equal(
    getAiLearningItemSubtitle({
      ...baseItem,
      format_subtype: 'storytelling_case_study',
      mechanics_json: makeValidMechanics({
        skeleton_title: 'unverified',
        hook_breakdown: {
          spoken_line_pattern: 'NONE',
          on_screen_text_pattern: 'unverified',
          visual_interrupt: 'unverified',
        },
        why_it_worked: 'unverified',
      }),
    }),
    'storytelling_case_study'
  );
  assert.equal(
    getAiLearningItemSubtitle({
      ...baseItem,
      format_subtype: 'talking_head',
      mechanics_json: makeValidMechanics({
        skeleton_title: 'unverified',
        hook_breakdown: {
          spoken_line_pattern: 'NONE',
          on_screen_text_pattern: 'unverified',
          visual_interrupt: 'unverified',
        },
        why_it_worked: 'unverified',
      }),
    }),
    'Talking Head'
  );
  assert.equal(
    getAiLearningItemSubtitle({
      ...baseItem,
      format_subtype: '',
      mechanics_json: makeValidMechanics({
        skeleton_title: 'unverified',
        format_subtype: '',
        hook_breakdown: {
          spoken_line_pattern: 'NONE',
          on_screen_text_pattern: 'unverified',
          visual_interrupt: 'unverified',
        },
        why_it_worked: 'unverified',
      }),
    }),
    'Analyzed Viral Pattern'
  );
});

test('discovery filters out < 25K view reels before queueing and sorts qualifying candidates by outlier_score desc, views desc', async () => {
  const now = new Date().toISOString();
  const mock = createStrictSchemaSupabaseMock({
    seed: {
      niche_learning_jobs: [
        {
          id: 'job-disc-floor',
          user_id: 'user-df-1',
          profile_id: 'profile-df-1',
          niche_label: 'Video Editing',
          niche_tags: ['video editing'],
          search_queries: [],
          status: 'running',
          target_videos: 10,
          completed_videos: 0,
          cached_hits: 0,
          skipped_videos: 0,
          current_step: 'Discovering...',
          last_error: null,
          created_at: now,
          updated_at: now,
        },
      ],
      global_reels: [
        {
          shortcode: 'DISC_LOW',
          creator_handle: 'tinycreator',
          caption: 'Video editing color grading trick that boosted retention massively in 2026.',
          views: 19500,
          outlier_score: 22.0,
          media_unavailable: false,
          niche_tags: ['video editing'],
        },
        {
          shortcode: 'DISC_HIGH_VIEWS',
          creator_handle: 'editorpro1',
          caption: 'Video editing sound design pacing breakdown that held 80% retention to the end.',
          views: 140000,
          outlier_score: 5.5,
          media_unavailable: false,
          niche_tags: ['video editing'],
        },
        {
          shortcode: 'DISC_TOP_OUTLIER',
          creator_handle: 'editorpro2',
          caption: 'Video editing 3-second visual interrupt workflow you can copy right now.',
          views: 45000,
          outlier_score: 14.2,
          media_unavailable: false,
          niche_tags: ['video editing'],
        },
      ],
    },
  });

  await runDiscoveryAndFirstTick('job-disc-floor', {
    userId: 'user-df-1',
    profileId: 'profile-df-1',
    normalizedLabel: 'Video Editing',
    nicheTags: ['video editing'],
    searchQueries: [],
    targetVideos: 10,
    forceRefresh: true,
    creatorDna: { niche: 'Video Editing' },
    supabaseClient: mock.client,
  });

  const queuedCodes = mock.tables.niche_learning_items.map((r) => r.source_shortcode);
  assert.equal(queuedCodes.includes('DISC_LOW'), false);
  assert.deepEqual(queuedCodes, ['DISC_TOP_OUTLIER', 'DISC_HIGH_VIEWS']);
});

test('normalizeDurationBucket handles null + 15_35s, numeric boundaries, legacy strings, and malformed inputs', () => {
  // Exact regression case from DRCM_BXDH5O (`duration_sec = null`, `duration_bucket = '15_35s'`)
  assert.equal(normalizeDurationBucket(null, '15_35s'), '20_to_45s');
  assert.equal(normalizeDurationBucket(null, undefined), '20_to_45s');
  assert.equal(normalizeDurationBucket(null, null), '20_to_45s');
  assert.equal(normalizeDurationBucket(undefined, 'unknown'), '20_to_45s');

  // Numeric boundary precision (<20, 20..45, 46..60, >60)
  assert.equal(normalizeDurationBucket(1), 'under_20s');
  assert.equal(normalizeDurationBucket(19), 'under_20s');
  assert.equal(normalizeDurationBucket(19.9), 'under_20s');
  assert.equal(normalizeDurationBucket(20), '20_to_45s');
  assert.equal(normalizeDurationBucket(30), '20_to_45s');
  assert.equal(normalizeDurationBucket(45), '20_to_45s');
  assert.equal(normalizeDurationBucket(46), '45_to_60s');
  assert.equal(normalizeDurationBucket(60), '45_to_60s');
  assert.equal(normalizeDurationBucket(61), 'over_60s');
  assert.equal(normalizeDurationBucket(180), 'over_60s');

  // Numeric duration overrides conflicting rawBucket
  assert.equal(normalizeDurationBucket(12, 'over_60s'), 'under_20s');
  assert.equal(normalizeDurationBucket(75, 'under_15s'), 'over_60s');

  // Malformed numeric duration values fall back cleanly to valid canonical buckets
  assert.equal(normalizeDurationBucket(0, null), '20_to_45s');
  assert.equal(normalizeDurationBucket(-15, null), '20_to_45s');
  assert.equal(normalizeDurationBucket(Number.NaN, null), '20_to_45s');
  assert.equal(normalizeDurationBucket(Number.POSITIVE_INFINITY, ''), '20_to_45s');
  assert.equal(normalizeDurationBucket(null, 'garbage_bucket_xyz'), '20_to_45s');
  assert.equal(normalizeDurationBucket(null, '-20s'), '20_to_45s');

  // Legacy aliases & duration-unit strings coerce deterministically
  assert.equal(normalizeDurationBucket(null, 'short'), 'under_20s');
  assert.equal(normalizeDurationBucket(null, 'under_15s'), 'under_20s');
  assert.equal(normalizeDurationBucket(null, '15-30s'), '20_to_45s');
  assert.equal(normalizeDurationBucket(null, 'medium'), '20_to_45s');
  assert.equal(normalizeDurationBucket(null, '35_60s'), '45_to_60s');
  assert.equal(normalizeDurationBucket(null, '60s_plus'), 'over_60s');
  assert.equal(normalizeDurationBucket(null, 'long'), 'over_60s');
  assert.equal(normalizeDurationBucket(null, '14s'), 'under_20s');
  assert.equal(normalizeDurationBucket(null, '32 seconds'), '20_to_45s');
  assert.equal(normalizeDurationBucket(null, '54sec'), '45_to_60s');
  assert.equal(normalizeDurationBucket(null, '95s'), 'over_60s');

  for (const val of [
    normalizeDurationBucket(null, '15_35s'),
    normalizeDurationBucket(10),
    normalizeDurationBucket(30),
    normalizeDurationBucket(50),
    normalizeDurationBucket(90),
    normalizeDurationBucket(Number.NaN, 'malformed'),
  ]) {
    assert.ok(
      (CANONICAL_DURATION_BUCKETS as readonly string[]).includes(val),
      `Expected canonical bucket, got ${val}`
    );
  }
});

test('normalizeViralPatternRowFields normalizes all CHECK-constrained columns and rejects binary/data URIs', () => {
  assert.equal(normalizeViralPatternScope('PERSONAL'), 'personal');
  assert.equal(normalizeViralPatternScope('something_else'), 'global');
  assert.equal(normalizeViralPatternPlatform('IG'), 'instagram');
  assert.equal(normalizeViralPatternPlatform('tiktok'), 'tiktok');
  assert.equal(normalizeViralPatternPlatform('YouTube Shorts'), 'youtube');
  assert.equal(normalizeViralPatternPlatform('unknown'), 'instagram');
  assert.equal(sanitizeViralPatternMediaUrl('data:image/png;base64,AAAA'), null);
  assert.equal(sanitizeViralPatternMediaUrl('https://cdn.example.com/thumb.jpg'), 'https://cdn.example.com/thumb.jpg');

  const normalized = normalizeViralPatternRowFields({
    scope: 'GLOBAL',
    user_id: 'should-clear-for-global',
    profile_id: 'should-clear-for-global',
    platform: 'instagram_reels',
    source_shortcode: 'DRCM_BXDH5O',
    source_url: 'https://www.instagram.com/reel/DRCM_BXDH5O/',
    thumbnail_url: 'data:image/jpeg;base64,/9j/4AAQ',
    duration_sec: null,
    duration_bucket: '15_35s',
    format_category: 'educational_gear_showcase',
    format_subtype: 'demo_tutorial',
    editing_style: 'unknown_style',
    content_archetype: 'step_by_step',
    quality_score: 0,
    views: 933819,
    likes: -1,
    comments: -5,
    creator_median_views: -20,
    outlier_score: -3,
    goal: '',
    hook_type: '',
    analysis_source: '',
  });

  assert.equal(normalized.scope, 'global');
  assert.equal(normalized.user_id, null);
  assert.equal(normalized.profile_id, null);
  assert.equal(normalized.platform, 'instagram');
  assert.equal(normalized.duration_sec, null);
  assert.equal(normalized.duration_bucket, '20_to_45s');
  assert.equal(normalized.format_category, 'screen_recording');
  assert.equal(normalized.format_subtype, 'demo_tutorial');
  assert.equal(normalized.editing_style, null);
  assert.equal(normalized.content_archetype, 'micro_tutorial');
  assert.equal(normalized.quality_score, 1);
  assert.equal(normalized.views, 933819);
  assert.equal(normalized.likes, 0);
  assert.equal(normalized.comments, 0);
  assert.equal(normalized.creator_median_views, 0);
  assert.equal(normalized.outlier_score, 0);
  assert.equal(normalized.thumbnail_url, null);
});

test('upsertGlobalViralPatternFromDissection + healCompletedJobsMissingViralPatterns persist DRCM_BXDH5O under strict DB CHECK constraints', async () => {
  resetDurationBucketSchemeCacheForTests();
  try {
    const now = new Date().toISOString();
    const mock = createStrictSchemaSupabaseMock({
      durationBucketNotNull: true,
      allowedDurationBuckets: new Set(['under_20s', '20_to_45s', '45_to_60s', 'over_60s']),
      seed: {
        niche_learning_jobs: [
          {
            id: 'job-heal-canon',
            user_id: 'user-heal-1',
            profile_id: 'profile-heal-1',
            niche_label: 'cinematic content',
            niche_tags: ['cinematic content'],
            search_queries: ['cinematic content'],
            status: 'completed',
            target_videos: 30,
            completed_videos: 29,
            cached_hits: 0,
            skipped_videos: 13,
            current_step: 'Completed 29/30 (cache warning): @a_guywitha_camera',
            last_error: 'viral_patterns cache warning (@a_guywitha_camera): code=23514',
            created_at: now,
            updated_at: now,
          },
        ],
        niche_learning_items: [
          {
            id: 'item-drcm-1',
            job_id: 'job-heal-canon',
            user_id: 'user-heal-1',
            profile_id: 'profile-heal-1',
            pattern_id: null,
            platform: 'instagram',
            source_shortcode: 'DRCM_BXDH5O',
            source_url: 'https://www.instagram.com/reel/DRCM_BXDH5O/',
            thumbnail_url: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/thumbs/DRCM_BXDH5O.jpg',
            creator_handle: 'a_guywitha_camera',
            views: 933819,
            likes: 0,
            comments: 0,
            creator_median_views: 0,
            outlier_score: 0,
            duration_sec: null,
            status: 'completed',
            from_cache: false,
            analysis_source: 'caption_only',
            raw_caption: 'Cinematic gear breakdown showing why lighting ratios change skin tones immediately.',
            format_category: 'educational_gear_showcase',
            format_subtype: 'demo_tutorial',
            skeleton_title: 'Lighting ratio gear demo',
            hook_breakdown: {
              spoken_line_pattern: 'Stop buying new lenses before fixing this key light angle',
              on_screen_text_pattern: 'FIX THIS LIGHT ANGLE',
              visual_interrupt: 'Side-by-side frame flip',
            },
            beats_json: [
              { beat: 1, time: '0:00-0:03', role: 'Hook', mechanic: 'Name lighting mistake', visual_cue: 'Split compare' },
              { beat: 2, time: '0:03-0:18', role: 'Proof', mechanic: 'Rotate key light 45 degrees', visual_cue: 'Live monitor' },
              { beat: 3, time: '0:18-0:25', role: 'Payoff', mechanic: 'Show cinematic shadow rolloff', visual_cue: 'Final grade' },
            ],
            retention_loops: ['Visual before/after contrast held until 0:20'],
            payoff_timestamp: '0:20',
            spoken_delivery: { has_speech: true, wpm: 145, avg_sentence_words: 9, tone: 'practical', cadence_notes: 'clear' },
            audio_and_sfx: { music_vibe: 'subtle ambient', sfx_cues: ['whoosh'] },
            visual_packaging: {
              framing: 'medium close-up',
              camera_movement: 'static',
              broll_ratio: '40%',
              color_and_lighting: 'cinematic key light',
              text_and_font_style: 'bold sans',
            },
            cta_mechanic: { type: 'save', timing: 'final 3s', loop_to_start: false, cta_pattern: 'Save for your next shoot' },
            why_it_worked: 'Immediate visual contrast demonstrates value without gear hype.',
            how_to_adapt_to_any_niche: 'Show the wrong setup vs the fixed setup in the first 3 seconds.',
            quality_score: 8,
            analyzed_at: now,
            created_at: now,
          },
        ],
      },
    });

    const healRes = await healCompletedJobsMissingViralPatterns({
      supabaseClient: mock.client,
      limitJobs: 5,
    });
    assert.equal(healRes.totalHealed, 1);
    assert.equal(healRes.totalFailed, 0);
    assert.equal(mock.tables.viral_patterns.length, 1);

    const savedPattern = mock.tables.viral_patterns[0];
    assert.equal(savedPattern.source_shortcode, 'DRCM_BXDH5O');
    assert.equal(savedPattern.duration_sec, null);
    assert.equal(savedPattern.duration_bucket, '20_to_45s');
    assert.equal(savedPattern.format_category, 'screen_recording');
    assert.equal(savedPattern.scope, 'global');
    assert.equal(savedPattern.platform, 'instagram');
    assert.equal(mock.tables.niche_learning_items[0].pattern_id, savedPattern.id);
    assert.equal(mock.tables.niche_learning_jobs[0].last_error, null);

    // Direct upsert call with duration_sec=null & unconventional fields also writes cleanly
    const directRes = await upsertGlobalViralPatternFromDissection({
      supabase: mock.client,
      item: {
        id: 'item-direct-2',
        platform: 'ig',
        source_shortcode: 'DIRECT99',
        source_url: 'https://www.instagram.com/reel/DIRECT99/',
        views: 120000,
        likes: -1,
        comments: -1,
        duration_sec: null,
      },
      nicheLabel: 'cinematic content',
      nicheTags: ['cinematic content'],
      mechanics: makeValidMechanics({ format_category: 'unlisted_custom_cat', quality_score: 12 }),
      transcript: 'Clear spoken breakdown of framing depth and practical lighting.',
      caption: 'Practical lighting framing breakdown for creators.',
      analysisSource: 'transcript_and_caption',
    });
    assert.equal(directRes.error, null);
    assert.ok(directRes.patternId);
    const directRow = mock.tables.viral_patterns.find((p) => p.source_shortcode === 'DIRECT99');
    assert.ok(directRow);
    assert.equal(directRow.duration_bucket, '20_to_45s');
    assert.equal(directRow.platform, 'instagram');
    assert.equal(directRow.quality_score, 10);
    assert.equal(directRow.likes, 0);
    assert.equal(directRow.comments, 0);
  } finally {
    resetDurationBucketSchemeCacheForTests();
  }
});

test('healMissingViralPatternsForJob skips items below MIN_VIEWS', async () => {
  const now = new Date().toISOString();
  const mock = createStrictSchemaSupabaseMock({
    seed: {
      niche_learning_jobs: [
        {
          id: 'job-heal-skip',
          user_id: 'u1',
          profile_id: 'p1',
          niche_label: 'Tech',
          niche_tags: ['tech'],
          search_queries: ['tech'],
          status: 'completed',
          target_videos: 30,
          completed_videos: 1,
          cached_hits: 0,
          skipped_videos: 0,
          current_step: 'Completed',
          last_error: null,
          created_at: now,
          updated_at: now,
        },
      ],
      niche_learning_items: [
        {
          id: 'item-low',
          job_id: 'job-heal-skip',
          user_id: 'u1',
          profile_id: 'p1',
          pattern_id: null,
          platform: 'instagram',
          source_shortcode: 'LOWVIEWS1',
          views: 12000,
          status: 'completed',
          mechanics_json: makeValidMechanics(),
          created_at: now,
        },
      ],
    },
  });
  const res = await healMissingViralPatternsForJob('job-heal-skip', { supabaseClient: mock.client });
  assert.equal(res.checkedCount, 0);
  assert.equal(res.healedCount, 0);
  assert.equal(mock.tables.viral_patterns.length, 0);
});



