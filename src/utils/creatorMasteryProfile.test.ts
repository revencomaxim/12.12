import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CREATOR_ARCHETYPE_OPTIONS,
  DEFAULT_SKILL_MASTERY_PROFILE,
  MAX_ARCHETYPE_MASTERY_PROMPT_CHARS,
  SKILL_COMPETENCY_KEYS,
  buildArchetypeAndMasteryPromptLine,
  extractCreatorMasterySettings,
  normalizeCreatorArchetype,
  normalizeSkillMasteryProfile,
  resolveEffectiveVerbosity,
  resolveMasteryVerbosity,
  updateSkillMasteryFromPreFlight,
} from './creatorMasteryProfile.ts';

test('All 5 Creator Archetypes resolve cleanly with safe defaults on legacy DNA profiles', () => {
  assert.equal(CREATOR_ARCHETYPE_OPTIONS.length, 5);
  const expectedIds = [
    'complete_beginner',
    'part_time_builder',
    'plateaued_intermediate',
    'personal_brand_multipillar',
    'monetizing_coach_founder',
  ];
  assert.deepEqual(
    CREATOR_ARCHETYPE_OPTIONS.map((o) => o.id),
    expectedIds
  );

  for (const id of expectedIds) {
    assert.equal(normalizeCreatorArchetype(id), id);
  }

  // Legacy profile missing all new mastery fields falls back cleanly
  const legacy = extractCreatorMasterySettings({ brandName: 'Legacy Studio' });
  assert.equal(legacy.creatorArchetype, 'complete_beginner');
  assert.equal(legacy.dailyTimeWindowMin, 60);
  assert.equal(legacy.weeklyShootStyle, 'weekend_batch');
  assert.equal(legacy.coachingVerbosityOverride, 'auto');
  assert.deepEqual(legacy.skillMastery, DEFAULT_SKILL_MASTERY_PROFILE);
  assert.deepEqual(legacy.verifiedAudienceProofs, []);
});

test('resolveMasteryVerbosity maps 0-39 -> novice_full, 40-74 -> developing_fading, 75-100 -> mastered_shorthand', () => {
  assert.equal(resolveMasteryVerbosity(0), 'novice_full');
  assert.equal(resolveMasteryVerbosity(25), 'novice_full');
  assert.equal(resolveMasteryVerbosity(39), 'novice_full');
  assert.equal(resolveMasteryVerbosity(40), 'developing_fading');
  assert.equal(resolveMasteryVerbosity(58), 'developing_fading');
  assert.equal(resolveMasteryVerbosity(74), 'developing_fading');
  assert.equal(resolveMasteryVerbosity(75), 'mastered_shorthand');
  assert.equal(resolveMasteryVerbosity(100), 'mastered_shorthand');
  assert.equal(resolveMasteryVerbosity(-10), 'novice_full');
  assert.equal(resolveMasteryVerbosity(150), 'mastered_shorthand');

  // Explicit override supersedes auto mastery calculation
  const effOverride = resolveEffectiveVerbosity(DEFAULT_SKILL_MASTERY_PROFILE, 'mastered_shorthand');
  assert.equal(effOverride.mode, 'mastered_shorthand');
  assert.equal(effOverride.avgScore, 25);
});

test('updateSkillMasteryFromPreFlight promotes on clean passes, softens on regressions, and clamps 0-100', () => {
  assert.equal(SKILL_COMPETENCY_KEYS.length, 6);

  const promoted = updateSkillMasteryFromPreFlight(DEFAULT_SKILL_MASTERY_PROFILE, {
    scores: {
      hookScrollStop: 9,
      bridgeHandshake3to7s: 8,
      causalSpineAndPacing: 8,
      psychLeverageAndFunnelFit: 9,
      spokenCraftAndAntiSlop: 8,
      multimodalVisualSynergy: 8,
      payoffLoopAndCta: 8,
    },
    lintResult: { tier1Hits: [], pacingStatus: 'on_budget' },
  });
  for (const k of SKILL_COMPETENCY_KEYS) {
    assert.equal(promoted[k], 33, `${k} should increase from 25 -> 33 on >=8 clean pass`);
  }

  // Tier-1 slop blocks spoken_anti_slop promotion; hard_overflow blocks causal_storytelling promotion
  const penalized = updateSkillMasteryFromPreFlight(
    normalizeSkillMasteryProfile({
      hook_craft: 96,
      bridge_retention: 4,
      causal_storytelling: 50,
      funnel_persuasion: 50,
      spoken_anti_slop: 50,
      workflow_chaining: 50,
    }),
    {
      scores: {
        hookScrollStop: 9,
        bridgeHandshake3to7s: 3,
        causalSpineAndPacing: 8,
        psychLeverageAndFunnelFit: 4,
        spokenCraftAndAntiSlop: 8,
        multimodalVisualSynergy: 6,
        payoffLoopAndCta: 6,
      },
      lintResult: { tier1Hits: ['delve'], pacingStatus: 'hard_overflow' },
    }
  );
  assert.equal(penalized.hook_craft, 100, 'clamped at upper bound 100');
  assert.equal(penalized.bridge_retention, 0, 'clamped at lower bound 0');
  assert.equal(penalized.causal_storytelling, 46, 'hard_overflow applies -4 penalty');
  assert.equal(penalized.funnel_persuasion, 44, 'axis < 5 applies -6 penalty');
  assert.equal(penalized.spoken_anti_slop, 46, 'Tier-1 slop applies -4 penalty');
  assert.equal(penalized.workflow_chaining, 50, 'neutral 6 holds steady');
});

test('buildArchetypeAndMasteryPromptLine stays strictly <= 220 chars even with long verified proofs', () => {
  const line = buildArchetypeAndMasteryPromptLine({
    personalization: {
      aiWorkspace: {
        creatorArchetype: 'monetizing_coach_founder',
        dailyTimeWindowMin: 30,
        weeklyShootStyle: 'weekend_batch',
        coachingVerbosityOverride: 'mastered_shorthand',
        skillMastery: {
          hook_craft: 84,
          bridge_retention: 80,
          causal_storytelling: 78,
          funnel_persuasion: 82,
          spoken_anti_slop: 90,
          workflow_chaining: 76,
        },
        verifiedAudienceProofs: [
          'Last 4 Reels with direct side-by-side lighting swaps averaged 78% Stayed-to-Watch and 42 inbound coaching DMs',
          'Weekend 90-minute batch filming produced 4 Reels with 3.2x median Sends per Reach across 120K organic views',
          'Extra third proof that should be truncated cleanly',
        ],
      },
    },
  });
  assert.ok(line.startsWith('[COACH_FIT]'));
  assert.ok(line.includes('Coach / Founder'));
  assert.ok(line.includes('30m/d'));
  assert.ok(line.includes('mastered_shorthand'));
  assert.ok(
    line.length <= MAX_ARCHETYPE_MASTERY_PROMPT_CHARS,
    `Archetype/mastery line exceeded 220 chars: ${line.length} ("${line}")`
  );
});
