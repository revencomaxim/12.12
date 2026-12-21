import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildExpressAdaptRequestPayload,
  buildExpressReferenceSummary,
  buildExpressTopicPlaceholderChips,
  evaluateBriefGenerationReadiness,
  normalizeGeneratedScriptForStudio,
  resolveDefaultAdaptViewMode,
  resolveExpressInheritedDurationSec,
  shouldAutoFetchBriefQuestionsOnOpen,
} from './scriptBriefModalUtils.ts';
import { compileProvenBlueprintByIdContract } from './provenStructureContract.ts';
import {
  GENERATION_FLOWS,
  computeGenerationProgressPct,
} from './generationStepsModel.ts';
import { normalizeReelAiBreakdown } from '../types/reelsFeed.ts';

function buildWords(count: number): string {
  const vocab = ['focus', 'pacing', 'proof', 'story', 'frame', 'clarity', 'hook', 'rhythm'];
  return Array.from({ length: count }, (_, i) => vocab[i % vocab.length]).join(' ');
}

test('Express Adapt defaults cleanly for reference reels and fires zero preflight calls on open', () => {
  assert.equal(
    resolveDefaultAdaptViewMode({
      mode: 'adapt_reference',
      referenceReel: { shortcode: 'REF1', creatorHandle: 'demo' },
    }),
    'express'
  );
  assert.equal(
    resolveDefaultAdaptViewMode({ mode: 'adapt_reference', referenceReel: null }),
    'advanced'
  );
  assert.equal(
    resolveDefaultAdaptViewMode({
      mode: 'from_scratch',
      referenceReel: { shortcode: 'REF1' },
    }),
    'advanced'
  );

  assert.equal(
    shouldAutoFetchBriefQuestionsOnOpen({ mode: 'adapt_reference', viewMode: 'express' }),
    false
  );
  assert.equal(
    shouldAutoFetchBriefQuestionsOnOpen({ mode: 'adapt_reference', viewMode: 'advanced' }),
    true
  );
  assert.equal(
    shouldAutoFetchBriefQuestionsOnOpen({ mode: 'from_scratch', viewMode: 'advanced' }),
    true
  );
});

test('Express Adapt inherits realistic transcript-derived ~75s duration instead of crushing to 35s', () => {
  const transcript196 = buildWords(196);
  const inherited = resolveExpressInheritedDurationSec({
    shortcode: 'LONG196',
    durationSec: undefined,
    transcript: transcript196,
  });

  assert.equal(inherited.source, 'transcript_estimate');
  assert.equal(inherited.durationSec, 75);

  const summary = buildExpressReferenceSummary({
    shortcode: 'LONG196',
    creatorHandle: '@reference_creator',
    durationSec: undefined,
    transcript: transcript196,
    aiBreakdown: null,
  });
  assert.equal(summary.depthBadgeKind, 'auto_extract');
  assert.equal(summary.depthBadgeLabel, 'Auto-Extract on Generate');
  assert.equal(summary.passiveStatusNote, 'Transcript & beat formula will be pulled automatically');
  assert.equal(summary.inheritedDurationSec, 75);
  assert.equal(summary.durationBadgeLabel, 'Matches Reel · ~75s');
  assert.equal(summary.isCachedBreakdown, false);

  const payload = buildExpressAdaptRequestPayload({
    profileId: 'prof_1',
    referenceReel: {
      shortcode: 'LONG196',
      creatorHandle: '@reference_creator',
      durationSec: undefined,
      transcript: transcript196,
    },
    topic: 'Why I stopped posting daily and grew faster',
    optionalProof: 'Went from 2 posts/day to 3x/week and doubled saves',
    durationSelection: 'match_reel',
    inheritedDurationSec: summary.inheritedDurationSec,
    durationSource: summary.durationSource,
    deliveryFormat: 'Talking Head + B-Roll',
    videoGoal: 'Grow Followers',
    creatorDna: { primaryNiche: 'Content Strategy' },
  });

  assert.equal(payload.mode, 'express');
  assert.equal(payload.targetDurationSec, 75);
  assert.equal(payload.shortcode, 'LONG196');
  assert.equal(payload.topic, 'Why I stopped posting daily and grew faster');
  assert.equal(payload.optionalProof, 'Went from 2 posts/day to 3x/week and doubled saves');
  assert.equal(payload.deliveryFormat, 'Talking Head + B-Roll');
  assert.equal(payload.videoGoal, 'Grow Followers');

  // normalizeGeneratedScriptForStudio keeps non-preset inherited duration (75s)
  const normalized = normalizeGeneratedScriptForStudio({
    title: 'Quality Over Daily Posting',
    targetDurationSeconds: 75,
    beats: [
      { label: 'Hook', startSec: 0, endSec: 6, spokenText: 'Posting daily burned out my reach.' },
    ],
  });
  assert.equal(normalized.targetDurationSeconds, 75);
});

test('Express Adapt summary stays honest on analysisDepth, strips v1 polluted takeaway, and previews v2 structured beats', () => {
  const v1Norm = normalizeReelAiBreakdown({
    hookMechanics: 'Pattern interrupt question',
    reusableTakeaway: 'Origami creators should pitch paper folding kits to founders pipeline.',
    whyItOutperformed: 'Clear tension',
    storyStructure: 'Hook -> Tension -> Payoff',
    visualLightingEditingStyle: 'Studio lighting',
    pacingAndRetentionBeats: ['0:00–0:05 Opening hook'],
  });
  assert.equal(v1Norm?.reusableTakeaway, '');

  const captionOnly = buildExpressReferenceSummary({
    shortcode: 'CAP_ONLY',
    creatorHandle: 'demo',
    durationSec: 40,
    transcript: '',
    aiBreakdown: {
      analysisVersion: 2,
      dnaAgnostic: true,
      analysisDepth: 'metadata_only',
      hookMechanics: 'Bold claim hook',
      pacingAndRetentionBeats: [
        {
          label: 'Hook',
          startSec: 0,
          endSec: 5,
          purpose: 'Call out the common myth',
          hookOrTransitionCue: 'Stop doing X',
          wordCountEst: 14,
        },
        {
          label: 'Proof',
          startSec: 5,
          endSec: 25,
          purpose: 'Show concrete comparison',
          hookOrTransitionCue: 'Here is what changed',
          wordCountEst: 50,
        },
      ],
    },
  });
  assert.equal(captionOnly.depthBadgeKind, 'caption_only');
  assert.equal(captionOnly.depthBadgeLabel, 'Caption Only');
  assert.equal(captionOnly.formulaBeats.length, 2);
  assert.equal(captionOnly.formulaBeats[0].timecode, '0:00–0:05');
  assert.equal(captionOnly.formulaBeats[0].label, 'Hook');
  assert.equal(captionOnly.formulaBeats[0].wordCountEst, 14);
  assert.equal(captionOnly.inheritedDurationSec, 40);
  assert.equal(captionOnly.durationBadgeLabel, 'Matches Reel · ~40s');

  const transcriptBp = buildExpressReferenceSummary({
    shortcode: 'TR_V2',
    creatorHandle: 'coach',
    durationSec: 52,
    transcript: buildWords(130),
    aiBreakdown: {
      analysisVersion: 2,
      dnaAgnostic: true,
      analysisDepth: 'transcript_only',
      hookMechanics: 'Time-boxed contrast hook',
      pacingAndRetentionBeats: ['0:00–0:04 Hook', '0:04–0:30 Proof', '0:30–0:52 Payoff'],
    },
  });
  assert.equal(transcriptBp.depthBadgeKind, 'transcript_blueprint');
  assert.equal(transcriptBp.depthBadgeLabel, 'Transcript Blueprint');
  assert.equal(transcriptBp.formulaBeats.length, 3);

  const chips = buildExpressTopicPlaceholderChips({ primaryNiche: 'Strength Training' });
  assert.equal(chips.length, 3);
  assert.ok(chips[0].includes('Strength Training'));
});

test('Advanced Brief lets users advance to 3 script ideas when Tab 2 Hook/Proof or StructureContract slots are blank', () => {
  const contract = compileProvenBlueprintByIdContract('i-tried-x-so-you-dont-have-to')!;
  const readiness = evaluateBriefGenerationReadiness({
    answers: {
      subject: 'I trained 3x45min per week for 12 weeks',
      video_goal: 'Grow Followers',
      shoot_style: 'Talking Head + B-Roll',
      hook_angle: '',
      personal_proof: '',
    },
    targetDurationSec: 60,
    shootStyle: 'Talking Head + B-Roll',
    structureContract: contract,
    dynamicAnswers: {},
  });
  assert.equal(readiness.canGenerateScript, true);
  assert.equal(readiness.isIdeaStepComplete, true);
  assert.equal(readiness.hookProofFilledCount, 0);
  assert.deepEqual(readiness.missingFields, []);
});

test('GENERATION_FLOWS.express_adapt defines 4 latency-calibrated stages capped safely before completion', () => {
  const flow = GENERATION_FLOWS.express_adapt;
  assert.ok(flow);
  assert.equal(flow.steps.length, 4);
  assert.deepEqual(
    flow.steps.map((s) => s.label),
    [
      'Extracting blueprint',
      'Mapping Creator DNA',
      'Writing beats & hooks',
      'Quality & pacing check',
    ]
  );

  const pctAt3s = computeGenerationProgressPct(3000, flow.estimatedTotalMs);
  assert.ok(pctAt3s <= 50, `Expected <=50% at 3s, got ${pctAt3s}%`);
  const pctAt120s = computeGenerationProgressPct(120_000, flow.estimatedTotalMs);
  assert.ok(pctAt120s <= 93, `Expected <=93% in flight, got ${pctAt120s}%`);
  assert.equal(computeGenerationProgressPct(120_000, flow.estimatedTotalMs, { completed: true }), 100);
});

test('buildExpressTopicPlaceholderChips parses multi-pillar niches into 3 distinct concise chips with zero "+" leaks', () => {
  const chips = buildExpressTopicPlaceholderChips({
    primaryNiche:
      'Cinematic Filmmaking + Visual Storytelling + Travel Videography + Fitness Lifestyle',
  });

  assert.equal(chips.length, 3);
  for (const chip of chips) {
    assert.equal(chip.includes('+'), false, `Chip should not contain "+": "${chip}"`);
    assert.ok(chip.length <= 55, `Chip exceeded 55 chars (${chip.length}): "${chip}"`);
  }

  // Distinct pillars across all 3 chips (no duplicated niche block across all 3)
  assert.ok(chips[0].includes('Cinematic Filmmaking'), `Chip 1 missing Pillar 1: "${chips[0]}"`);
  assert.ok(chips[1].includes('Visual Storytelling'), `Chip 2 missing Pillar 2: "${chips[1]}"`);
  assert.ok(chips[2].includes('Travel Videography'), `Chip 3 missing Pillar 3: "${chips[2]}"`);
  assert.equal(chips[0].includes('Visual Storytelling'), false);
  assert.equal(chips[1].includes('Cinematic Filmmaking'), false);
  assert.equal(chips[2].includes('Cinematic Filmmaking'), false);
  assert.equal(new Set(chips).size, 3);
});

test('buildExpressTopicPlaceholderChips handles delimiters, deduping, long pillars, secondary niches, and blank fallback', () => {
  // Delimiters: |, /, ,, & + case-insensitive deduping + secondaryNiches
  const mixed = buildExpressTopicPlaceholderChips({
    primaryNiche: 'Coffee Brewing | coffee brewing / Espresso Dial-In',
    secondaryNiches: ['Latte Art & Milk Texture', '   '],
  });
  assert.equal(mixed.length, 3);
  assert.ok(mixed[0].includes('Coffee Brewing'));
  assert.ok(mixed[1].includes('Espresso Dial-In'));
  assert.ok(mixed[2].includes('Latte Art'));
  for (const chip of mixed) {
    assert.equal(/[+|/,&]/.test(chip), false, `Unexpected delimiter in chip: "${chip}"`);
    assert.ok(chip.length <= 55, `Chip exceeded 55 chars (${chip.length}): "${chip}"`);
  }

  // Long multi-word pillars stay capped cleanly (<= 55 chars total)
  const longPillarChips = buildExpressTopicPlaceholderChips({
    primaryNiche:
      'Ultra High-End Commercial Documentary Filmmaking + Independent Travel Adventure Cinematography + Minimalist Productivity Systems',
  });
  assert.equal(longPillarChips.length, 3);
  for (const chip of longPillarChips) {
    assert.equal(chip.includes('+'), false);
    assert.ok(chip.length <= 55, `Long pillar chip exceeded 55 chars (${chip.length}): "${chip}"`);
  }

  // Single pillar rotates cleanly across all 3 chips
  const single = buildExpressTopicPlaceholderChips({ primaryNiche: 'Strength Training' });
  assert.equal(single.length, 3);
  for (const chip of single) {
    assert.ok(chip.includes('Strength Training'));
    assert.ok(chip.length <= 55);
  }

  // Blank, null, or placeholder primaryNiche falls back to clean creator-generic starters
  const blank = buildExpressTopicPlaceholderChips({ primaryNiche: '   ' });
  const empty = buildExpressTopicPlaceholderChips(null);
  const placeholder = buildExpressTopicPlaceholderChips({ primaryNiche: 'Custom Niche' });
  assert.deepEqual(blank, empty);
  assert.deepEqual(placeholder, empty);
  assert.equal(blank.length, 3);
  for (const chip of blank) {
    assert.equal(chip.includes('+'), false);
    assert.ok(chip.length <= 55);
  }
});

test('Sprint B — structure-aware topic chips adapt to reference archetype without leaking + delimiters', () => {
  const dna = {
    primaryNiche: 'Cinematic Filmmaking + Visual Storytelling + Travel Videography',
  };
  const stepsChips = buildExpressTopicPlaceholderChips(dna, {
    title: '5 rules for shooting better B-roll',
    aiBreakdown: { storyStructure: 'numbered steps listicle' },
  });
  const paradoxChips = buildExpressTopicPlaceholderChips(dna, {
    title: 'The quiet paradox of trying less on camera',
    aiBreakdown: { hookFormula: 'counterintuitive manifesto' },
  });
  const confessionChips = buildExpressTopicPlaceholderChips(dna, {
    title: 'What I got wrong on my first client shoot',
    aiBreakdown: { storyStructure: 'honest confession story' },
  });

  assert.equal(stepsChips.length, 3);
  assert.equal(paradoxChips.length, 3);
  assert.equal(confessionChips.length, 3);
  assert.notDeepEqual(stepsChips, paradoxChips);
  assert.notDeepEqual(paradoxChips, confessionChips);

  for (const chip of [...stepsChips, ...paradoxChips, ...confessionChips]) {
    assert.equal(chip.includes('+'), false, `Unexpected + delimiter in chip: "${chip}"`);
    assert.ok(chip.length <= 55, `Chip exceeded 55 chars (${chip.length}): "${chip}"`);
  }
});

test('Sprint B — EXPRESS_GOAL_PRESETS defaults to Match Reel CTA and maps cleanly to match_reference_cta', () => {
  const payloadDefault = buildExpressAdaptRequestPayload({
    referenceReel: { shortcode: 'REF_CTA_1', breakdownCreditEligible: true },
    topic: 'How I light solo talking-head shoots by one window',
    durationSelection: 'match_reel',
    inheritedDurationSec: 45,
    durationSource: 'explicit_duration',
    deliveryFormat: 'Talking Head + B-Roll',
    videoGoal: 'Match Reel CTA',
  });
  assert.equal(payloadDefault.videoGoal, 'match_reference_cta');

  const payloadOverride = buildExpressAdaptRequestPayload({
    referenceReel: { shortcode: 'REF_CTA_1' },
    topic: 'How I light solo talking-head shoots by one window',
    durationSelection: 'match_reel',
    inheritedDurationSec: 45,
    durationSource: 'explicit_duration',
    deliveryFormat: 'Talking Head + B-Roll',
    videoGoal: 'Spark Discussion',
  });
  assert.equal(payloadOverride.videoGoal, 'Spark Discussion');
});
