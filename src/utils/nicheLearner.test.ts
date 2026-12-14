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
  createAdminNicheLearningRouter,
  recoverStuckAnalyzingItems,
  runSingleNicheLearnerTick,
} from '../../server/nicheLearner.ts';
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
    updated_at: now,
  };

  const mock = createInMemorySupabaseMock({
    niche_learning_jobs: [job],
    niche_learning_items: [stuckItem],
  });

  // 1. Server restart recovery resets `analyzing` -> `queued`
  const recovered = await recoverStuckAnalyzingItems(mock.client);
  assert.equal(recovered, 1);
  assert.equal(mock.tables.niche_learning_items[0].status, 'queued');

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
