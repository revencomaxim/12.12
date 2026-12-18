import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  VIDEO_CONTENT_ARCHETYPES as SERVER_ARCHETYPES,
  VIDEO_DELIVERY_FORMATS as SERVER_FORMATS,
  VIDEO_EDITING_STYLES as SERVER_STYLES,
  getTaxonomyPromptBlock,
  normalizeContentArchetype,
  normalizeEditingStyle,
  normalizeVideoFormat,
} from '../../server/videoTaxonomy.ts';
import {
  VIDEO_CONTENT_ARCHETYPES as CLIENT_ARCHETYPES,
  VIDEO_DELIVERY_FORMATS as CLIENT_FORMATS,
  VIDEO_EDITING_STYLES as CLIENT_STYLES,
} from '../constants/videoTaxonomy.ts';
import {
  buildBrainContext,
  compileBrainPromptBlock,
  invalidateBrainCache,
  normalizeBrainDnaSnapshot,
} from '../../server/creatorBrain.ts';
import {
  resetDurationBucketSchemeCacheForTests,
  upsertGlobalViralPatternFromDissection,
} from '../../server/nicheLearner.ts';
import { validateDissectedPattern, type DissectedViralPatternMechanics } from '../types/nicheLearning.ts';

test('server and client video taxonomy catalogs have 100% ID and label parity', () => {
  assert.equal(SERVER_FORMATS.length, 12);
  assert.equal(SERVER_STYLES.length, 7);
  assert.equal(SERVER_ARCHETYPES.length, 7);

  assert.deepEqual(
    CLIENT_FORMATS.map((f) => ({ id: f.id, label: f.label })),
    SERVER_FORMATS.map((f) => ({ id: f.id, label: f.label }))
  );
  assert.deepEqual(
    CLIENT_STYLES.map((s) => ({ id: s.id, label: s.label })),
    SERVER_STYLES.map((s) => ({ id: s.id, label: s.label }))
  );
  assert.deepEqual(
    CLIENT_ARCHETYPES.map((a) => ({ id: a.id, label: a.label })),
    SERVER_ARCHETYPES.map((a) => ({ id: a.id, label: a.label }))
  );
});

test('deterministic taxonomy normalizers resolve canonical IDs, synonyms, auto, and unknown strings', () => {
  assert.equal(normalizeVideoFormat('talking_head'), 'talking_head');
  assert.equal(normalizeVideoFormat('  Split Screen  '), 'split_screen');
  assert.equal(normalizeVideoFormat('broll_voiceover'), 'faceless_broll_text');
  assert.equal(normalizeVideoFormat('pov_process'), 'first_person_pov');
  assert.equal(normalizeVideoFormat('screen_share'), 'screen_recording');
  assert.equal(normalizeVideoFormat('auto'), null);
  assert.equal(normalizeVideoFormat('totally_unknown_format'), null);

  assert.equal(normalizeEditingStyle('mini_doc'), 'mini_doc');
  assert.equal(normalizeEditingStyle('Fast-Cut / Retention'), 'fast_cut_retention');
  assert.equal(normalizeEditingStyle('raw phone'), 'raw_native_phone');
  assert.equal(normalizeEditingStyle('auto'), null);
  assert.equal(normalizeEditingStyle('nope'), null);

  assert.equal(normalizeContentArchetype('myth_busting'), 'myth_busting');
  assert.equal(normalizeContentArchetype('listicle_comparison'), 'listicle_ranking');
  assert.equal(normalizeContentArchetype('bts'), 'behind_the_scenes');
  assert.equal(normalizeContentArchetype('auto'), null);
  assert.equal(normalizeContentArchetype(''), null);
});

test('getTaxonomyPromptBlock returns empty for auto/omitted and enforces Creator DNA gear ceiling when active', () => {
  assert.equal(getTaxonomyPromptBlock(undefined), '');
  assert.equal(getTaxonomyPromptBlock({ formatId: 'auto', styleId: 'auto', archetypeId: 'auto' }), '');

  const block = getTaxonomyPromptBlock({
    formatId: 'split_screen',
    styleId: 'quiet_minimalist',
    archetypeId: 'before_after' as unknown as string,
  });
  assert.match(block, /REQUESTED VIDEO FORMAT, STYLE & ARCHETYPE DIRECTIVE/i);
  assert.match(block, /\[split_screen — Split-Screen\]/);
  assert.match(block, /\[quiet_minimalist — Quiet \/ Minimalist Visual\]/);
  assert.match(block, /Creator DNA/i);
  assert.match(block, /hard ceiling/i);
});

test('creatorBrain builds and compiles taxonomy without leaking request selection across cached calls', async () => {
  const userId = 'user-taxonomy-test';
  const profileId = 'profile-taxonomy-test';
  invalidateBrainCache(userId, profileId);

  const retrieveStub = async () => ({
    playbook: null,
    personalWinners: [],
    nichePatterns: [],
  });
  const loadDnaStub = async () => ({
    brandName: 'Solo Desk Lab',
    gearFormat: 'iPhone 15 Pro + window light',
    nle: 'CapCut',
    dislikedFormats: ['skit_roleplay'],
    dislikedStyles: ['fast_cut_retention'],
  });
  const loadWsStub = async () => null;

  // Call 1: Explicit taxonomy selection (populates cache)
  const ctxExplicit = await buildBrainContext({
    userId,
    profileId,
    taskType: 'script_studio',
    taxonomySelection: {
      formatId: 'first_person_pov',
      styleId: 'raw_native_phone',
      archetypeId: 'quick_fix',
    },
    retrieveContextFn: retrieveStub,
    loadDbDnaFn: loadDnaStub,
    loadDbWorkspaceFn: loadWsStub,
  });

  assert.deepEqual(ctxExplicit.dna.dislikedFormats, ['skit_roleplay']);
  assert.deepEqual(ctxExplicit.dna.dislikedStyles, ['fast_cut_retention']);
  const explicitPrompt = compileBrainPromptBlock(ctxExplicit);
  assert.match(explicitPrompt, /\[first_person_pov — First-Person POV\]/);
  assert.match(explicitPrompt, /\[raw_native_phone — Native Phone \/ Raw Unpolished\]/);
  assert.match(explicitPrompt, /\[quick_fix — 30-Second Quick Fix\]/);
  assert.match(explicitPrompt, /Avoid these video formats: Comedy Skit \/ Roleplay\./);
  assert.match(explicitPrompt, /Avoid these editing styles: Fast-Cut Retention Edit\./);

  // Call 2: Cached profile hit with Auto/omitted taxonomy must NOT inherit Call 1's selection
  const ctxAuto = await buildBrainContext({
    userId,
    profileId,
    taskType: 'script_studio',
    taxonomySelection: { formatId: 'auto', styleId: 'auto', archetypeId: 'auto' },
    retrieveContextFn: retrieveStub,
    loadDbDnaFn: loadDnaStub,
    loadDbWorkspaceFn: loadWsStub,
  });
  assert.equal(ctxAuto.taxonomySelection, undefined);
  const autoPrompt = compileBrainPromptBlock(ctxAuto);
  assert.doesNotMatch(autoPrompt, /REQUESTED VIDEO FORMAT, STYLE & ARCHETYPE DIRECTIVE/);

  // Default DNA normalization defaults dislikedFormats and dislikedStyles to []
  const emptySnap = normalizeBrainDnaSnapshot({});
  assert.deepEqual(emptySnap.dislikedFormats, []);
  assert.deepEqual(emptySnap.dislikedStyles, []);

  invalidateBrainCache(userId, profileId);
});

test('validateDissectedPattern normalizes canonical format_category, editing_style, and content_archetype', () => {
  const res = validateDissectedPattern({
    format_category: 'Split Screen',
    format_subtype: 'split_screen',
    editing_style: 'Fast Cut',
    content_archetype: 'myth-busting',
    trend_or_style_tags: ['Split_Screen', 'HIGH_CONTRAST', 'split_screen'],
    goal: 'saves',
    hook_type: 'contrarian',
    skeleton_title: 'Side-by-side mistake versus clean fix',
    hook_breakdown: {
      spoken_line_pattern: 'Stop doing X when Y takes 10 seconds',
      on_screen_text_pattern: 'STOP DOING THIS',
      visual_interrupt: 'Split screen reveal',
    },
    beats_json: [
      { beat: 1, time: '0:00-0:03', role: 'Hook', mechanic: 'Show contrast', visual_cue: 'Split' },
      { beat: 2, time: '0:03-0:15', role: 'Proof', mechanic: 'Walk through fix', visual_cue: 'Demo' },
      { beat: 3, time: '0:15-0:25', role: 'Payoff', mechanic: 'Show final result', visual_cue: 'Result' },
    ],
    retention_loops: ['Visual comparison hold'],
    payoff_timestamp: '0:20',
    spoken_delivery: {
      has_speech: true,
      wpm: 155,
      avg_sentence_words: 9,
      tone: 'direct',
      cadence_notes: 'crisp pauses',
    },
    audio_and_sfx: { music_vibe: 'subtle pulse', sfx_cues: ['whoosh'] },
    visual_packaging: {
      framing: 'MCU',
      camera_movement: 'static',
      broll_ratio: '50%',
      color_and_lighting: 'clean daylight',
      text_and_font_style: 'bold sans',
    },
    cta_mechanic: {
      type: 'save',
      timing: 'final 3s',
      loop_to_start: false,
      cta_pattern: 'Save this for your next edit',
    },
    why_it_worked: 'Immediate side-by-side contrast makes the mistake obvious in 1 second.',
    how_to_adapt_to_any_niche: 'Put common beginner error on left and clean workflow on right.',
    quality_score: 9,
  });

  assert.equal(res.valid, true);
  assert.equal(res.mechanics?.format_category, 'split_screen');
  assert.equal(res.mechanics?.editing_style, 'fast_cut_retention');
  assert.equal(res.mechanics?.content_archetype, 'myth_busting');
  assert.deepEqual(res.mechanics?.trend_or_style_tags, ['split_screen', 'high_contrast']);
});

test('upsertGlobalViralPatternFromDissection writes taxonomy columns and falls back cleanly on PGRST204 missing optional columns', async () => {
  resetDurationBucketSchemeCacheForTests();

  const sampleMechanics: DissectedViralPatternMechanics = {
    format_category: 'screen_recording',
    format_subtype: 'screen_recording',
    editing_style: 'whiteboard_explainer',
    content_archetype: 'micro_tutorial',
    trend_or_style_tags: ['Screen_Demo', 'Zoom_Ins', 'Clean_UI'],
    goal: 'saves',
    hook_type: 'direct_fix',
    skeleton_title: 'Screen walkthrough exposing hidden workflow toggle',
    hook_breakdown: {
      spoken_line_pattern: 'One setting cuts your export time in half',
      on_screen_text_pattern: 'CHANGE THIS SETTING',
      visual_interrupt: 'Cursor zooms directly into menu',
    },
    beats_json: [
      { beat: 1, time: '0:00-0:03', role: 'Hook', mechanic: 'Name problem', visual_cue: 'UI zoom' },
      { beat: 2, time: '0:03-0:18', role: 'Steps', mechanic: 'Click 3 toggles', visual_cue: 'Cursor path' },
      { beat: 3, time: '0:18-0:28', role: 'Payoff', mechanic: 'Show speedup', visual_cue: 'Result' },
    ],
    retention_loops: ['Step counter on screen'],
    payoff_timestamp: '0:22',
    spoken_delivery: {
      has_speech: true,
      wpm: 150,
      avg_sentence_words: 8,
      tone: 'helpful',
      cadence_notes: 'clear steps',
    },
    audio_and_sfx: { music_vibe: 'unverified', sfx_cues: ['click'] },
    visual_packaging: {
      framing: 'screen capture',
      camera_movement: 'digital zoom',
      broll_ratio: '0%',
      color_and_lighting: 'dark UI',
      text_and_font_style: 'minimal caption',
    },
    cta_mechanic: {
      type: 'save',
      timing: 'final 3s',
      loop_to_start: false,
      cta_pattern: 'Bookmark before your next project',
    },
    why_it_worked: 'Fast visual utility with zero fluff.',
    how_to_adapt_to_any_niche: 'Record your screen fixing one common bottleneck in under 30s.',
    quality_score: 9,
  };

  const makeMockSupabase = (allowOptionalCols: boolean) => {
    const insertedRows: Array<Record<string, unknown>> = [];
    const client = {
      from(table: string) {
        assert.equal(table, 'viral_patterns');
        return {
          select() {
            return {
              eq() { return this; },
              maybeSingle: async () => ({ data: null, error: null }),
            };
          },
          insert(payload: Record<string, unknown>) {
            return {
              select() {
                return {
                  single: async () => {
                    if (!allowOptionalCols && ('editing_style' in payload || 'content_archetype' in payload)) {
                      const missingCol = 'editing_style' in payload ? 'editing_style' : 'content_archetype';
                      return {
                        data: null,
                        error: {
                          code: 'PGRST204',
                          message: `Could not find the '${missingCol}' column of 'viral_patterns' in the schema cache`,
                        },
                      };
                    }
                    insertedRows.push({ ...payload });
                    return { data: { id: 'pat-tax-1' }, error: null };
                  },
                };
              },
            };
          },
        };
      },
    } as unknown as SupabaseClient;
    return { client, insertedRows };
  };

  // Case 1: Migrated schema WITH editing_style and content_archetype columns
  const migrated = makeMockSupabase(true);
  const res1 = await upsertGlobalViralPatternFromDissection({
    supabase: migrated.client,
    item: {
      id: 'item-1',
      platform: 'instagram',
      source_shortcode: 'TAXTEST001',
      source_url: 'https://www.instagram.com/reel/TAXTEST001/',
      views: 85_000,
      duration_sec: 28,
    },
    nicheLabel: 'Productivity',
    nicheTags: ['productivity'],
    mechanics: sampleMechanics,
    transcript: 'One setting cuts your export time in half.',
    caption: 'Save this screen walkthrough.',
    analysisSource: 'transcript_and_caption',
  });
  assert.equal(res1.error, null);
  assert.equal(res1.patternId, 'pat-tax-1');
  assert.equal(migrated.insertedRows.length, 1);
  assert.equal(migrated.insertedRows[0].format_category, 'screen_recording');
  assert.equal(migrated.insertedRows[0].editing_style, 'whiteboard_explainer');
  assert.equal(migrated.insertedRows[0].content_archetype, 'micro_tutorial');
  assert.deepEqual(migrated.insertedRows[0].trend_or_style_tags, ['screen_demo', 'zoom_ins', 'clean_ui']);

  // Case 2: Older/unmigrated schema WITHOUT editing_style / content_archetype columns (graceful PGRST204 fallback)
  resetDurationBucketSchemeCacheForTests();
  const legacy = makeMockSupabase(false);
  const res2 = await upsertGlobalViralPatternFromDissection({
    supabase: legacy.client,
    item: {
      id: 'item-2',
      platform: 'instagram',
      source_shortcode: 'TAXTEST002',
      source_url: 'https://www.instagram.com/reel/TAXTEST002/',
      views: 92_000,
      duration_sec: 28,
    },
    nicheLabel: 'Productivity',
    nicheTags: ['productivity'],
    mechanics: sampleMechanics,
    transcript: 'One setting cuts your export time in half.',
    caption: 'Save this screen walkthrough.',
    analysisSource: 'transcript_and_caption',
  });
  assert.equal(res2.error, null);
  assert.equal(res2.patternId, 'pat-tax-1');
  assert.equal(legacy.insertedRows.length, 1);
  assert.equal(legacy.insertedRows[0].format_category, 'screen_recording');
  assert.equal('editing_style' in legacy.insertedRows[0], false);
  assert.equal('content_archetype' in legacy.insertedRows[0], false);
  resetDurationBucketSchemeCacheForTests();
});
