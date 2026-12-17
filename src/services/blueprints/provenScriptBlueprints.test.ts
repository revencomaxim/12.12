import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  PROVEN_SCRIPT_BLUEPRINTS,
  filterProvenScriptBlueprints,
  getProvenScriptBlueprintById,
  toPromptBlueprintStructure,
} from '../../data/provenScriptBlueprints.ts';
import {
  buildInitialBriefFromProvenBlueprint,
  resolveInitialBriefState,
} from '../../utils/scriptBriefModalUtils.ts';
import {
  buildScriptGenerationPrompt,
  resolveHookSelection,
} from '../../../server/scriptBriefService.ts';
import {
  clearBlueprintDnaPreviewCacheForTests,
  getBlueprintDnaPreviewCacheSize,
  previewBlueprintInCreatorDna,
} from '../../../server/blueprintPreviewService.ts';
import { querySafeBlueprintExampleClips } from '../../routes/reelsFeedRoutes.ts';
import type { CreatorBrainContext } from '../../../server/creatorBrain.ts';

function makeMockBrainContext(overrides: Partial<CreatorBrainContext['dna']> = {}): CreatorBrainContext {
  return {
    userId: 'user-test',
    profileId: 'test-profile',
    taskType: 'script_studio',
    dna: {
      brandName: 'CineFrame Studio',
      handle: 'cineframe',
      primaryNiche: 'Cinematic Filmmaking',
      secondaryNiches: ['Color Grading'],
      nicheAllocationMode: 'weighted',
      subNiches: ['Short-Form Lighting'],
      targetAudience: 'indie solo filmmakers',
      coreOffers: '1:1 Lighting Lab Cohort',
      toneOfVoice: 'Direct, visual, pragmatic',
      gearFormat: 'Sony FX3 + 35mm f/1.4 + single aperture key light',
      nle: 'DaVinci Resolve',
      visualVibe: 'Moody tungsten studio',
      contentOutputLanguage: 'English',
      wpm: 155,
      tabooWords: ['crushed-it', 'secret-sauce'],
      viralPatternMode: 'respect_and_debate',
      filmingSlots: ['Tuesday Morning'],
      publishingFrequency: '3x/week',
      creatorMemoryRules: ['Always open mid-frame without greetings'],
      dislikedFormats: [],
      dislikedStyles: [],
      dislikedArchetypes: [],
      ...overrides,
    },
    playbook: null,
    personalWinners: [],
    nichePatterns: [],
    playbookStatus: 'empty',
  };
}

test('PROVEN_SCRIPT_BLUEPRINTS contains all 10 complete, non-placeholder blueprints summing to 100% durationPct', () => {
  assert.equal(PROVEN_SCRIPT_BLUEPRINTS.length, 10);

  const expectedIds = [
    'cold-open-tension-arc',
    'contrarian-myth-buster',
    'three-beat-visual-proof-breakdown',
    'i-tried-x-so-you-dont-have-to',
    'mistake-to-shift-confession',
    'thirty-second-micro-fix',
    'pov-walk-and-talk-monologue',
    'amateur-vs-pro-split-screen',
    'the-three-level-ladder',
    'open-loop-mystery-seamless-loop',
  ];
  assert.deepEqual(
    PROVEN_SCRIPT_BLUEPRINTS.map((bp) => bp.id),
    expectedIds
  );

  for (const bp of PROVEN_SCRIPT_BLUEPRINTS) {
    assert.ok(bp.beats.length >= 4 && bp.beats.length <= 5, `${bp.id} beat count`);
    const totalPct = bp.beats.reduce((sum, b) => sum + b.durationPct, 0);
    assert.equal(totalPct, 100, `${bp.id} durationPct must sum strictly to 100`);

    bp.beats.forEach((beat, idx) => {
      assert.equal(beat.index, idx + 1, `${bp.id} beat index sequential`);
      assert.ok(beat.timeRange.trim().length >= 3, `${bp.id} beat ${beat.index} timeRange non-empty`);
      for (const field of [
        beat.label,
        beat.spokenExample,
        beat.visualShot,
        beat.sfxCutCue,
        beat.retentionPsychology,
        beat.adaptQuestion,
        beat.adaptPlaceholder,
      ]) {
        assert.ok(field.trim().length >= 8, `${bp.id} beat ${beat.index} non-empty rich text`);
        assert.equal(
          /\bTODO\b|lorem\s+ipsum|\[insert\b/i.test(field),
          false,
          `${bp.id} must have zero placeholders`
        );
      }
    });
  }
});

test('filterProvenScriptBlueprints filters cleanly by goal, format, and keyword', () => {
  const debateOnly = filterProvenScriptBlueprints({ goalFilter: 'Debate' });
  assert.equal(debateOnly.length, 1);
  assert.equal(debateOnly[0].id, 'contrarian-myth-buster');

  const povRaw = filterProvenScriptBlueprints({ formatFilter: 'POV / Raw' });
  assert.equal(povRaw.length, 3);

  const searchLoop = filterProvenScriptBlueprints({ searchQuery: 'red sticky note' });
  assert.equal(searchLoop.length, 1);
  assert.equal(searchLoop[0].id, 'open-loop-mystery-seamless-loop');
});

test('buildInitialBriefFromProvenBlueprint + resolveInitialBriefState pre-hydrate brief tabs cleanly', () => {
  const bp = getProvenScriptBlueprintById('cold-open-tension-arc')!;
  const initialBrief = buildInitialBriefFromProvenBlueprint({
    blueprint: bp,
    dnaPreview: {
      ok: true,
      blueprintId: bp.id,
      topicExample: 'When my audio corrupted 10 minutes before shooting',
      whyItFitsYourDna: 'Fits your Sony FX3 + calm cinematic pacing.',
      ideaSparks: ['Audio backup save before client shoot', 'White balance trap on night location'],
      hookSparks: ['Twelve minutes before call time, my primary recorder flatlined.'],
      adaptedBeats: [],
    },
  });

  const resolved = resolveInitialBriefState({
    mode: 'from_scratch',
    initialBrief,
  });

  assert.equal(resolved.blueprintId, bp.id);
  assert.equal(resolved.targetDurationSec, bp.durationSec);
  assert.equal(resolved.shootStyle, bp.idealFormat);
  assert.equal(resolved.storyAngleKey, bp.storyAngleKey);
  assert.equal(resolved.endingStyle, bp.endingStyle);
  assert.equal(resolved.deliveryTone, bp.deliveryTone);
  assert.equal(resolved.dynamicQuestions.length, 3);
  assert.equal(resolved.preloadedIdeaSparks?.length, 2);
  assert.equal(resolved.preloadedHookSparks?.length, 1);
  assert.equal(resolved.blueprintStructure?.beats.length, 5);
});

test('buildScriptGenerationPrompt embeds Proven Blueprint beat count, timing ratios, and beat labels', () => {
  const bp = getProvenScriptBlueprintById('the-three-level-ladder')!;
  const structure = toPromptBlueprintStructure(bp);
  const brainCtx = makeMockBrainContext();
  const answers = {
    subject: 'Level 1 vs 2 vs 3 short-form hooks for indie directors',
    video_goal: 'Position / Show Expertise',
    personal_proof: 'Rewrote 40 hooks using conflict-first framing',
    hook_angle: 'Here is why 90% of creator hooks lose viewers before second four.',
    shoot_style: bp.idealFormat,
  };
  const hookResolution = resolveHookSelection({
    mode: 'from_scratch',
    answers,
  });

  const prompt = buildScriptGenerationPrompt({
    brainCtx,
    mode: 'from_scratch',
    blueprintId: bp.id,
    blueprintStructure: structure,
    answers,
    hookResolution,
    targetDurationSec: 45,
    shootStyle: bp.idealFormat,
  });

  assert.match(prompt, /PROVEN VIRAL SCRIPT BLUEPRINT ARCHITECTURE \(The 3-Level Ladder/);
  assert.match(prompt, /5 exact sequential beats in exact order/);
  assert.match(prompt, /"Tier Premise Hook"/);
  assert.match(prompt, /"Level 3: Mastery Execution"/);
});

test('previewBlueprintInCreatorDna caches per user+profile+blueprint+dna, sanitizes taboo words, and falls back on timeout/failure', async () => {
  clearBlueprintDnaPreviewCacheForTests();
  let aiCallCount = 0;

  const first = await previewBlueprintInCreatorDna(
    {
      userId: 'user-1',
      profileId: 'prof-1',
      blueprintId: 'thirty-second-micro-fix',
    },
    {
      buildBrainContextFn: async () => makeMockBrainContext(),
      callAiFn: async () => {
        aiCallCount += 1;
        return {
          ok: true,
          parsed: {
            topicExample: 'Fix washed Rec.709-A exports',
            whyItFitsYourDna: 'Matches Sony FX3 color workflows without secret-sauce fluff.',
            ideaSparks: ['Rec.709-A export toggle', 'Stop crushed shadows in IG upload'],
            hookSparks: ['If your FX3 footage looks gray on Instagram, flip this toggle.'],
            adaptedBeats: [
              {
                index: 1,
                label: 'Symptom Callout',
                spokenLine: 'Your color export has no secret-sauce issue—one checkbox is wrong.',
                visualShot: 'Close-up of Sony FX3 monitor waveform.',
              },
            ],
          },
        };
      },
    }
  );

  assert.equal(first.ok, true);
  assert.equal(first.usedFallback, false);
  assert.equal(first.cached, false);
  assert.equal(aiCallCount, 1);
  assert.equal(first.adaptedBeats.length, 4);
  assert.equal(
    first.adaptedBeats[0].spokenLine.toLowerCase().includes('secret-sauce'),
    false,
    'Taboo word must be stripped from DNA preview'
  );

  // Second call hits bounded in-memory cache (0 AI calls)
  const second = await previewBlueprintInCreatorDna(
    {
      userId: 'user-1',
      profileId: 'prof-1',
      blueprintId: 'thirty-second-micro-fix',
    },
    {
      buildBrainContextFn: async () => makeMockBrainContext(),
      callAiFn: async () => {
        aiCallCount += 1;
        return { ok: false };
      },
    }
  );
  assert.equal(second.cached, true);
  assert.equal(aiCallCount, 1);
  assert.equal(getBlueprintDnaPreviewCacheSize(), 1);

  // Failure / timeout returns deterministic DNA-grounded preview cleanly
  const fallback = await previewBlueprintInCreatorDna(
    {
      userId: 'user-2',
      profileId: 'prof-2',
      blueprintId: 'contrarian-myth-buster',
    },
    {
      buildBrainContextFn: async () => makeMockBrainContext(),
      callAiFn: async () => ({ ok: false, failureReason: 'aborted' }),
    }
  );
  assert.equal(fallback.ok, true);
  assert.equal(fallback.usedFallback, true);
  assert.equal(fallback.adaptedBeats.length, 5);
});

test('querySafeBlueprintExampleClips strictly excludes is_shock_or_graphic, is_low_craft, and media_unavailable reels', async () => {
  const bp = getProvenScriptBlueprintById('cold-open-tension-arc')!;
  const mockRows = [
    {
      shortcode: 'SHOCK001',
      creator_handle: 'gore_acc',
      title: 'Shock accident clip',
      caption: 'Crazy crash gore footage',
      views: 990_000,
      outlier_score: 42,
      video_format: 'voiceover_broll',
      is_shock_or_graphic: true,
      is_low_craft: false,
      media_unavailable: false,
    },
    {
      shortcode: 'LOWCR002',
      creator_handle: 'spam_acc',
      title: 'Low craft slideshow',
      caption: 'Generic meme repost',
      views: 500_000,
      outlier_score: 25,
      video_format: 'voiceover_broll',
      is_shock_or_graphic: false,
      is_low_craft: true,
      media_unavailable: false,
    },
    {
      shortcode: 'DEAD003',
      creator_handle: 'broken_acc',
      title: 'Missing media',
      caption: 'Removed clip',
      views: 250_000,
      outlier_score: 18,
      video_format: 'voiceover_broll',
      is_shock_or_graphic: false,
      is_low_craft: false,
      media_unavailable: true,
    },
    {
      shortcode: 'GOOD004',
      creator_handle: 'studio_dir',
      title: 'Filmmaking lighting turnaround',
      caption: 'How we rescued a dark scene 10 minutes before shooting',
      views: 310_000,
      outlier_score: 9.4,
      video_format: 'voiceover_broll',
      verified_niche: 'Cinematic Filmmaking',
      video_r2_url: 'https://pub-123.r2.dev/videos/GOOD004.mp4',
      thumb_r2_url: 'https://pub-123.r2.dev/thumbs/GOOD004.jpg',
      is_shock_or_graphic: false,
      is_low_craft: false,
      media_unavailable: false,
    },
  ];

  const fakeSupabase = {
    from() {
      const chain = {
        select() {
          return chain;
        },
        not() {
          return chain;
        },
        or() {
          return chain;
        },
        in() {
          return chain;
        },
        order() {
          return chain;
        },
        async limit() {
          return { data: mockRows, error: null };
        },
      };
      return chain;
    },
  } as unknown as SupabaseClient;

  const clips = await querySafeBlueprintExampleClips({
    supabase: fakeSupabase,
    blueprint: bp,
    niche: 'Cinematic Filmmaking',
    limit: 2,
  });

  assert.equal(clips.length, 1);
  assert.equal(clips[0].shortcode, 'GOOD004');
  assert.equal(clips[0].handle, 'studio_dir');
  assert.equal(clips[0].videoUrl, 'https://pub-123.r2.dev/videos/GOOD004.mp4');
});
