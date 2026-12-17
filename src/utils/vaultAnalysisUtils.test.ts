import test from 'node:test';
import assert from 'node:assert/strict';
import type { GlobalReelItem, ReelDeepAnalysisJson, VaultDnaAdaptPrepJson } from '../types/reelsFeed.ts';
import { mapGlobalReelToBriefInput } from './scriptBriefModalUtils.ts';
import {
  buildInstantHydratedBriefFromVaultPrep,
  computeCreatorDnaFingerprint,
  extractVaultCategories,
  filterVaultReels,
} from './vaultAnalysisUtils.ts';

function makeDeepAnalysis(): ReelDeepAnalysisJson {
  return {
    transcript: 'Stop shooting at 24fps for product reels. Here is why 60fps wins.',
    onScreenText: ['STOP 24FPS', 'USE 60FPS'],
    hookMechanic: {
      type: 'Contrarian Myth-Bust',
      openingLine: 'Stop shooting at 24fps for product reels.',
      whyItStopsScroll: 'Challenges a sacred filmmaking rule in the first 2 seconds.',
      first3SecVisual: 'Side-by-side motion blur comparison on macro lens.',
    },
    beats: [
      {
        index: 1,
        label: 'Contrarian Hook',
        startSec: 0,
        endSec: 4,
        summary: 'Challenge conventional frame-rate advice',
        visualAction: 'Snap zoom to macro shot',
        retentionRole: 'Scroll-stop',
      },
      {
        index: 2,
        label: 'Visual Proof',
        startSec: 4,
        endSec: 22,
        summary: 'Show crisp slow-motion comparison',
        visualAction: 'Split-screen timeline scrub',
        retentionRole: 'Proof',
      },
    ],
    category: 'Gear & Editing',
    tags: ['framerate', 'b-roll', 'editing'],
    productionSpecs: {
      pacing: 'Snappy 2s cuts',
      lighting: 'Hard studio rim light',
      framing: 'Macro 9:16 top-down',
      audioStyle: 'Voiceover + crisp shutter clicks',
      videoFormat: 'voiceover_broll',
    },
    viralFormula: 'Challenge an industry dogma -> prove it visually -> leave an actionable rule.',
    analysisDepth: 'full_multimodal',
  };
}

function makePrep(fp: string): VaultDnaAdaptPrepJson {
  return {
    whyItFitsYourDna: 'Directly leverages your Sony FX3 workflow and contrarian teaching voice.',
    vaultCategory: 'Gear & Editing',
    vaultTags: ['framerate', 'macro', 'fx3'],
    dnaFingerprint: fp,
    recommendedBrief: {
      targetLength: 35,
      deliveryFormat: 'Voiceover + B-Roll',
      videoGoal: 'Get Saves & Shares',
      storyAngleKey: 'visual_proof',
      endingStyle: 'loop_to_hook',
      deliveryTone: 'sharp_contrarian',
      footageReality: 'existing_broll',
      ideaSparks: [
        'Why 60fps beats 24fps on vertical product b-roll',
        'The one lens mistake making your reels look amateur',
        'My 3-second color grade check before exporting',
        'Why I stopped using LUTs on Sony S-Log3',
      ],
      hookSparks: [
        'Stop shooting vertical b-roll in 24fps.',
        'Your lens is not the problem — your frame rate is.',
        'Watch the difference in 3 seconds.',
        'Everyone teaches 24fps, and it ruins product motion.',
      ],
      angleSparks: [
        'Side-by-side footage from last week’s client shoot',
        'Before/after slow-mo timeline scrub',
        'The export mistake that cost me a client revision',
      ],
      beatQuestions: [
        {
          id: 'beat_proof_clip',
          label: 'Proof Clip',
          question: 'Which recent shoot clip best shows this visual contrast?',
          whyNeeded: 'Anchors Beat 2 in real footage you already have.',
          targetBeatIndex: 2,
          targetBeatLabel: 'Visual Proof',
          quickOptions: ['Last week coffee B-roll', 'Studio desk macro clip'],
        },
      ],
      blueprintSummary: 'Contrarian filmmaking myth-bust backed by instant split-screen proof.',
    },
  };
}

test('computeCreatorDnaFingerprint is deterministic across identical inputs and sensitive to changes', () => {
  const fp1 = computeCreatorDnaFingerprint({
    primaryNiche: 'Filmmaking',
    secondaryNiches: ['Color Grading', 'Gear'],
    toneOfVoice: 'Sharp & cinematic',
    contentOutputLanguage: 'English',
  });
  const fp2 = computeCreatorDnaFingerprint({
    primaryNiche: 'Filmmaking',
    secondaryNiches: ['Gear', 'Color Grading'],
    toneOfVoice: 'Sharp & cinematic',
    contentOutputLanguage: 'English',
  });
  const fp3 = computeCreatorDnaFingerprint({
    primaryNiche: 'Fitness Coaching',
    secondaryNiches: ['Gear', 'Color Grading'],
    toneOfVoice: 'Sharp & cinematic',
    contentOutputLanguage: 'English',
  });

  assert.equal(fp1, fp2);
  assert.notEqual(fp1, fp3);
  assert.ok(fp1.startsWith('dna_'));
});

test('buildInstantHydratedBriefFromVaultPrep hydrates all 3 tabs in 0ms and flags DNA staleness accurately', () => {
  const activeFp = computeCreatorDnaFingerprint({ primaryNiche: 'Filmmaking' });
  const staleFp = computeCreatorDnaFingerprint({ primaryNiche: 'Cooking' });

  const reel: GlobalReelItem = {
    shortcode: 'INSTANT_1',
    permalink: 'https://www.instagram.com/reel/INSTANT_1/',
    creator_handle: 'colorlab',
    title: '60fps vs 24fps',
    caption: 'Test caption',
    thumb_r2_url: null,
    video_r2_url: null,
    video_cached: true,
    views: 250000,
    likes: 12000,
    comments: 310,
    outlier_score: 3.4,
    engagement_rate: 4.9,
    posted_at: null,
    last_stats_refresh_at: null,
    duration_sec: 34,
    vault_saved: true,
    analysis_status: 'ready',
    vault_category: 'Gear & Editing',
    vault_tags: ['framerate', 'macro'],
    dna_fingerprint: activeFp,
    dna_adapt_prep_json: makePrep(activeFp),
    deep_analysis_json: makeDeepAnalysis(),
  };

  const briefInput = mapGlobalReelToBriefInput(reel);
  assert.equal(briefInput.analysisStatus, 'ready');
  assert.ok(briefInput.dnaAdaptPrep);
  assert.ok(briefInput.deepAnalysis);

  const freshHydration = buildInstantHydratedBriefFromVaultPrep({
    referenceReel: briefInput,
    currentDnaFingerprint: activeFp,
  });
  assert.ok(freshHydration?.canHydrateInstantly);
  assert.equal(freshHydration?.isDnaStale, false);
  assert.equal(freshHydration?.targetDurationSec, 35);
  assert.equal(freshHydration?.shootStyle, 'Voiceover + B-Roll');
  assert.equal(freshHydration?.videoGoal, 'Nurture / Build Trust');
  assert.equal(freshHydration?.storyAngleKey, 'visual_proof');
  assert.equal(freshHydration?.endingStyle, 'loop_to_hook');
  assert.equal(freshHydration?.deliveryTone, 'sharp_contrarian');
  assert.equal(freshHydration?.footageReality, 'existing_broll');
  assert.equal(freshHydration?.hookSparks.length, 4);
  assert.equal(freshHydration?.angleSparks.length, 3);
  assert.equal(freshHydration?.dynamicQuestions.length, 1);
  assert.ok(freshHydration?.referenceBlueprint?.beatSkeleton.length === 2);

  const staleHydration = buildInstantHydratedBriefFromVaultPrep({
    referenceReel: { ...briefInput, dnaFingerprint: staleFp, dnaAdaptPrep: makePrep(staleFp) },
    currentDnaFingerprint: activeFp,
  });
  assert.equal(staleHydration?.isDnaStale, true);
});

test('extractVaultCategories and filterVaultReels match categories, ready state, tags, and hook mechanics', () => {
  const base = (overrides: Partial<GlobalReelItem>): GlobalReelItem => ({
    shortcode: 'R1',
    permalink: 'https://www.instagram.com/reel/R1/',
    creator_handle: 'creator1',
    title: 'Sample',
    caption: 'Sample caption',
    thumb_r2_url: null,
    video_r2_url: null,
    video_cached: true,
    views: 100000,
    likes: 4000,
    comments: 100,
    outlier_score: 2.5,
    engagement_rate: 4.1,
    posted_at: null,
    last_stats_refresh_at: null,
    ...overrides,
  });

  const reels: GlobalReelItem[] = [
    base({
      shortcode: 'R1',
      analysis_status: 'ready',
      vault_category: 'Gear & Editing',
      vault_tags: ['macro', 'fx3'],
      deep_analysis_json: makeDeepAnalysis(),
    }),
    base({
      shortcode: 'R2',
      analysis_status: 'analyzing',
      vault_category: null,
      caption: 'Storytelling arc about burnout',
    }),
    base({
      shortcode: 'R3',
      analysis_status: 'ready',
      vault_category: 'Storytelling',
      vault_tags: ['narrative'],
    }),
  ];

  const categories = extractVaultCategories(reels);
  assert.equal(categories.length, 2);

  const readyOnly = filterVaultReels(reels, { readyOnly: true });
  assert.deepEqual(
    readyOnly.map((r) => r.shortcode),
    ['R1', 'R3']
  );

  const byCategory = filterVaultReels(reels, { categoryFilter: 'Gear & Editing' });
  assert.deepEqual(
    byCategory.map((r) => r.shortcode),
    ['R1']
  );

  // Matches deep_analysis_json.hookMechanic.type!
  const byHookMechanic = filterVaultReels(reels, { query: 'myth-bust' });
  assert.deepEqual(
    byHookMechanic.map((r) => r.shortcode),
    ['R1']
  );
});
