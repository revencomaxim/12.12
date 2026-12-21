import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applySurgicalRevisionToScript,
  generateExpressAdaptedScript,
  mapShootStyleToFormats,
  type GeneratedBriefScript,
} from './scriptBriefService.ts';
import {
  gradeScriptAgainstContract,
  runCriticAndBoundedRevisionGate,
} from './scriptCriticService.ts';
import {
  buildDeepFormatStage1Prompt,
  extractDialogueSpeakerTags,
  extractExpressFormatInputs,
  runDeterministicSkitCharacterCriticChecks,
  runDeterministicSplitScreenComparisonCriticChecks,
  runDeterministicStreetInterviewCriticChecks,
  validateDeepFormatOutput,
} from './formatAdaptRegistry.ts';
import {
  getFormatAdaptProfile,
  isDeepVisualAdaptFormatId,
  resolveFormatDeliverableType,
} from '../src/utils/formatAdaptRegistry.ts';
import { resolveStudioCanvasMode } from '../src/utils/scriptStudioUtils.ts';
import {
  VIDEO_RADAR_FORMATS,
  type VideoRadarFormatId,
} from '../src/utils/videoRadarFormats.ts';
import {
  MULTIMODAL_REEL_ANALYSIS_VERSION,
  type ReelAiBreakdown,
} from '../src/types/reelsFeed.ts';
import type { CreatorBrainContext } from './creatorBrain.ts';

function makeSignals(overrides: {
  shortcode?: string;
  videoUrl?: string | null;
  durationSec?: number | null;
  caption?: string;
  transcript?: string;
  aiBreakdown?: ReelAiBreakdown | null;
} = {}) {
  return {
    shortcode: overrides.shortcode ?? 'C4_SC',
    reelId: 'reel-c4-1',
    creatorHandle: 'ref_creator_c4',
    caption: overrides.caption ?? '',
    transcript: overrides.transcript ?? '',
    viralPatternMechanics: {} as Record<string, unknown>,
    views: 215000,
    likes: 16400,
    comments: 540,
    outlierScore: 5.2,
    outlierMultiplier: 5.2,
    title: 'Reference Reel C4',
    hasDissection: false,
    durationSec: overrides.durationSec ?? 26,
    videoUrl: overrides.videoUrl ?? undefined,
    aiBreakdown: overrides.aiBreakdown ?? null,
    deepAnalysis: null,
    source: 'payload' as const,
  };
}

function makeTestBrainCtx(): CreatorBrainContext {
  return {
    userId: 'user-c4-test',
    profileId: 'default',
    taskType: 'script_studio',
    playbookStatus: 'none',
    dna: {
      brandName: 'Maya Chen Studio',
      handle: 'mayachen',
      creatorName: 'Maya Chen',
      primaryNiche: 'Filmmaking & Solo Creative Discipline',
      secondaryNiches: ['Color Grading'],
      nicheAllocationMode: 'primary_only',
      subNiches: ['Color Grading', 'Street Filmmaking', 'Solo Studio Craft'],
      contentPillars: ['Color Grading', 'Street Filmmaking', 'Solo Studio Craft'],
      toneOfVoice: 'Sharp, observant, dry humor, zero fluff',
      toneAndEnergy: 'Sharp, observant, dry humor, zero fluff',
      gearFormat:
        'Sony A7S III, 35mm f/1.4 GM, Rode Wireless PRO, Black Mist 1/4, DaVinci Resolve Studio',
      nle: 'DaVinci Resolve Studio',
      visualVibe: 'Crisp practical tungsten and moody urban contrast',
      contentOutputLanguage: 'English',
      wpm: 145,
      publishingFrequency: '3x/week',
      filmingSlots: [],
      creatorMemoryRules: [],
      dislikedFormats: [],
      dislikedStyles: [],
      dislikedArchetypes: [],
      favoriteFormats: [],
      favoriteStyles: [],
      favoriteArchetypes: [],
      targetAudience: 'Independent filmmakers and solo creators',
      uniqueEdge: 'Showing real practical comparisons and relatable solo studio struggles',
      tabooWords: ['game-changer', 'secret sauce'],
      coreOffers: '',
      signaturePhrases: [],
    },
    voiceSamples: [],
    learningInsights: [],
    playbookRules: [],
    recentScripts: [],
    episodicMemories: [],
    verifiedPerformanceRules: [],
    recentWinningPatterns: [],
    hookBankHighlights: [],
    referenceVaultHighlights: [],
    contentSeries: [],
    recentTopics: [],
  } as unknown as CreatorBrainContext;
}

const mockCompileContract = async () => ({
  structureContract: {
    contractId: 'contract-c4',
    sourceType: 'vault_reel' as const,
    structureArchetype: 'high_contrast_arc',
    structureName: 'Instant Tension Compact Arc',
    archetypeLabel: 'Instant Tension Compact Arc',
    premiseRule: 'Drop straight into instant contrast, debate, or conflict with zero warm-up.',
    premisePromptQuestion: 'What is the core tension?',
    premisePlaceholder: 'Instant contrast',
    beat1HookRule: 'Start mid-action or with immediate A-vs-B contrast on frame 1.',
    transitionStyle: 'Cut tightly on reaction or punchline.',
    beatPlan: [
      {
        index: 1,
        label: 'Opening',
        timeRange: '0:00–0:06',
        structuralJob: 'Instant tension hook',
        transitionToNext: 'Cut into escalation',
        forbiddenDrift: 'No throat clearing',
        targetWordShare: 0.25,
      },
      {
        index: 2,
        label: 'Escalation',
        timeRange: '0:06–0:18',
        structuralJob: 'Concrete proof or back-and-forth',
        transitionToNext: 'Snap to payoff',
        forbiddenDrift: 'No generic filler',
        targetWordShare: 0.5,
      },
      {
        index: 3,
        label: 'Payoff',
        timeRange: '0:18–0:26',
        structuralJob: 'Clear verdict or hard punchline cutoff',
        transitionToNext: 'Clean finish',
        forbiddenDrift: 'No cheesy outro',
        targetWordShare: 0.25,
      },
    ],
    requiredSlots: [],
  },
  cached: false,
  usedFallback: false,
  latencyMs: 3,
});

function makeSplitScreenAiPayload(options?: { silent?: boolean }): Record<string, unknown> {
  const silent = Boolean(options?.silent);
  return {
    title: '€0 Window Light vs €150 Studio Key Light',
    subtitle: silent ? 'Silent Split-Screen Shot List' : 'Split-Screen / Reaction Sheet',
    episodeGoal: 'Prove zero-budget daylight with negative fill rivals a €150 studio key light',
    activeOnScreenHook: '€0 WINDOW VS €150 KEY',
    hookAlternatives: ['€0 WINDOW VS €150 KEY', 'FREE LIGHT BEATS €150 RIG'],
    studioSetup: {
      framingLighting: 'Locked Sony A7S III 35mm f/1.8 matched ISO 640 and 5600K white balance',
      bRollNeeded: 'Side A window-light plate, Side B LED softbox plate, black foam-core negative fill insert',
    },
    caption: 'Same lens, same exposure — which half looks more cinematic to you?',
    beats: [
      {
        index: 1,
        label: '01 — Instant A vs B Hook',
        timeRange: '0:00–0:06',
        spokenText: silent
          ? ''
          : 'Left side costs zero euros next to a window. Right side is a hundred-fifty euro studio light.',
        cameraAndFraming: '50/50 left-right split screen, locked 35mm medium close-up at eye level',
        actionAndLighting:
          'Left half lit by overcast north window; right half lit by 60W COB softbox at 45 degrees',
        audioOrCutCue: 'Crisp horizontal split-wipe whoosh SFX on beat 1',
        onScreenText: 'LEFT: €0 WINDOW | RIGHT: €150 KEY',
        notesOrDeliverable: 'Match shutter 1/50 and WB 5600K across both plates; 2px white divider',
        deliveryNote: silent ? 'Hold clean 6s comparison frame' : 'Matter-of-fact, brisk cadence',
      },
      {
        index: 2,
        label: '02 — Shadow Roll-Off Proof',
        timeRange: '0:06–0:14',
        spokenText: silent
          ? ''
          : 'Zoom in on cheek shadow roll-off. The window wraps naturally until we drop a black board beside it.',
        cameraAndFraming: '50/50 top-bottom split screen punched in 120% on skin texture and shadow side',
        actionAndLighting:
          'Creator slides €4 black foam-core board off-camera left to deepen contrast on the window plate',
        audioOrCutCue: 'Subtle camera shutter click on 120% punch-in comparison',
        onScreenText: 'ADD €4 NEGATIVE FILL',
        notesOrDeliverable: 'Keep split line dead center so viewers compare skin falloff directly',
        deliveryNote: silent ? 'Hold 8s while negative fill enters frame' : 'Point directly to shadow contrast',
      },
      {
        index: 3,
        label: '03 — Surprising Verdict',
        timeRange: '0:14–0:22',
        spokenText: silent
          ? ''
          : 'The €150 light wins after sunset, but during daylight free window light plus negative fill beats it.',
        cameraAndFraming: 'Left-right split screen dissolves via wipe-cut into full-screen €0 window winner frame',
        actionAndLighting: 'Rich moody contrast on window plate with soft eye catchlight',
        audioOrCutCue: 'Clean ding SFX on WINNER badge -> hard cut on final syllable',
        onScreenText: 'DAYLIGHT WINNER: €0 WINDOW',
        notesOrDeliverable: 'Export 4K high-bitrate so subtle shadow gradations stay crisp',
        deliveryNote: silent ? 'Hold final verdict card 3s' : 'Decisive verdict tone',
      },
    ],
  };
}

function makeStreetInterviewAiPayload(): Record<string, unknown> {
  return {
    title: 'Biggest €2,000 Gear Regret on the Street',
    subtitle: 'Interview / Conversation Sheet',
    episodeGoal: 'Spark honest debate among working filmmakers over overrated gear purchases',
    activeOnScreenHook: 'BIGGEST CAMERA GEAR REGRET?',
    hookAlternatives: ['BIGGEST CAMERA GEAR REGRET?', '€2,400 LENS IN THE CLOSET'],
    studioSetup: {
      framingLighting: 'Handheld 35mm street two-shot with Rode Wireless PRO clip-on and foam windscreen',
      bRollNeeded: 'Quick close-up of guest camera strap and street backdrop establishing shot',
    },
    caption: 'What is the one piece of gear collecting dust in your bag right now?',
    beats: [
      {
        index: 1,
        label: '01 — Polarizing Cold-Open Question',
        timeRange: '0:00–0:07',
        spokenText:
          'HOST: What is the most expensive piece of camera gear you completely regret buying?\nGUEST: Easily my twenty-four-hundred euro cinema zoom. It has not left my closet in eight months.',
        cameraAndFraming: 'Tight handheld street two-shot, whip-pan onto guest mid-answer',
        actionAndLighting: 'Host extends handheld mic cleanly toward guest under open afternoon shade',
        audioOrCutCue: 'Live city street ambience under crisp wireless mic audio; punch-in on "eight months"',
        onScreenText: '€2,400 REGRET?',
        notesOrDeliverable: 'Start camera rolling before asking; keep mic steady 6 inches from guest chin',
        deliveryNote: 'Fast, curious opener; zero polite throat-clearing',
      },
      {
        index: 2,
        label: '02 — Follow-Up Probe',
        timeRange: '0:07–0:17',
        spokenText:
          'HOST: Wait, why? Everyone swears that zoom replaces three primes.\nGUEST: On paper sure, until you carry six pounds on a twelve-hour street shoot and miss half the moments.',
        cameraAndFraming: 'Over-the-shoulder close-up on guest reaction, quick cut back to host eyebrow raise',
        actionAndLighting: 'Guest gestures holding heavy imaginary rig; crisp natural side light',
        audioOrCutCue: 'J-cut guest response 0.2s early over host reaction',
        onScreenText: '6 LBS = MISSED SHOTS',
        notesOrDeliverable: 'Hold mic 2 seconds silently after "eight months" to let them unpack the real pain',
        deliveryNote: 'Playful skepticism from host; candid frustration from guest',
      },
      {
        index: 3,
        label: '03 — Punchy Cutoff Line',
        timeRange: '0:17–0:25',
        spokenText:
          'HOST: So if you started over with five hundred euros today?\nGUEST: Used thirty-five prime and good shoes. Everything else is ego.',
        cameraAndFraming: 'Tight single on guest delivering final punchline, subtle 110% digital zoom',
        actionAndLighting: 'Guest smirks and walks out of frame right',
        audioOrCutCue: 'Hard smash-cut right on the word "ego" — zero goodbye wrap-up',
        onScreenText: '"EVERYTHING ELSE IS EGO"',
        notesOrDeliverable: 'Cut immediately on the punchline before either speaker says thank you',
        deliveryNote: 'Dry, quotable finish',
      },
    ],
  };
}

function makeSkitCharacterAiPayload(options?: { povOnly?: boolean }): Record<string, unknown> {
  const povOnly = Boolean(options?.povOnly);
  return {
    title: 'Client "Just One Tiny Revision" at 11:47 PM',
    subtitle: povOnly ? 'Character POV Storyboard' : 'Multi-Role Skit Script',
    episodeGoal: 'Nail the painfully relatable revision loop with tight solo-shootable timing',
    activeOnScreenHook: '11:47 PM — FINAL_FINAL_V7.MP4',
    hookAlternatives: ['11:47 PM — FINAL_FINAL_V7.MP4', 'JUST ONE TINY TWEAK'],
    studioSetup: {
      framingLighting: 'Locked Sony A7S III on tripod at desk; warm tungsten lamp + monitor glow',
      bRollNeeded: 'Quick insert of DaVinci export bar hitting 99% and Slack notification ping',
    },
    caption: 'Send this to the editor currently exporting FINAL_FINAL_V9.',
    beats: [
      {
        index: 1,
        label: '01 — Mid-Conflict Opening',
        timeRange: '0:00–0:07',
        spokenText: povOnly
          ? 'Hey quick question before you hit export at midnight — can we swap the entire song and make it pop thirty percent more?'
          : 'CLIENT: Hey quick favor before midnight — love version seven, just one tiny tweak.\nEDITOR: You said tiny on version three. My export bar is at ninety-nine percent.',
        cameraAndFraming: povOnly
          ? 'Direct-to-lens 35mm medium close-up, leaning over desk into camera'
          : 'Locked tripod shot/reverse-shot: CLIENT looking camera-right, EDITOR looking camera-left',
        actionAndLighting: povOnly
          ? 'Character sips iced matcha cheerfully under bright key light'
          : 'CLIENT wears sunglasses holding phone; EDITOR wears dark hoodie lit only by blue monitor glow',
        audioOrCutCue: 'Slack ping SFX -> 0.5s deadpan room-tone pause on EDITOR stare',
        onScreenText: '11:47 PM — FINAL_V7.MP4',
        notesOrDeliverable: povOnly
          ? 'Deliver with relentless cheerful tone while standing too close to lens'
          : 'Batch-film all CLIENT lines facing camera-right first, then swap hoodie and film EDITOR facing camera-left',
        deliveryNote: 'Deadpan exhausted editor vs breezy oblivious client',
      },
      {
        index: 2,
        label: '02 — Escalation to Absurd Peak',
        timeRange: '0:07–0:16',
        spokenText: povOnly
          ? 'Super easy fix: swap the pacing, drop the shadows, keep the moody vibe but make it bright and summery by seven AM.'
          : 'CLIENT: Super easy — keep it dark and moody, just make it bright, upbeat, and half the length.\nEDITOR: Those words literally cancel each other out.',
        cameraAndFraming: povOnly
          ? '115% punch-in on oblivious smile'
          : 'Rapid reverse-cuts: CLIENT tight camera-right, EDITOR tight camera-left with slight Dutch tilt',
        actionAndLighting:
          'CLIENT casually taps phone; EDITOR slowly lowers forehead onto DaVinci keyboard',
        audioOrCutCue: 'Keyboard thud SFX + 0.6s awkward silence before cutting back',
        onScreenText: 'DARK + MOODY + BRIGHT?',
        notesOrDeliverable: 'Keep tripod locked in identical spot so eyelines match cleanly in edit',
        deliveryNote: 'Tighter cut pacing on each back-and-forth',
      },
      {
        index: 3,
        label: '03 — Snap Punchline Cutoff',
        timeRange: '0:16–0:23',
        spokenText: povOnly
          ? 'Actually wait — I just rewatched version one from Monday. Let us just post version one.'
          : 'CLIENT: Actually wait — I just rewatched Monday\'s rough cut. Let\'s just post version one.\nEDITOR: I am going to become a carpenter.',
        cameraAndFraming:
          'Extreme close-up on EDITOR blinking once facing camera-left -> hard freeze cut',
        actionAndLighting: 'Monitor glow flickers across deadpan face',
        audioOrCutCue: '0.4s dead silence -> hard snap smash-cut right on "carpenter"',
        onScreenText: 'POSTING VERSION 1',
        notesOrDeliverable: 'Cut immediately on final syllable — zero trailing reaction',
        deliveryNote: 'Completely flat, whisper-quiet delivery on the last line',
      },
    ],
  };
}

// =============================================================================
// 1. split_screen_comparison END-TO-END + SILENT MODE + CRITIC TESTS
// =============================================================================

test('split_screen_comparison generates hybrid_storyboard (spoken) and silent shot_list (silent_visual_vs) with R2 hydration', async () => {
  let hydratedCalls = 0;
  let capturedPrompt = '';

  const hydratedBreakdown: ReelAiBreakdown = {
    analysisVersion: MULTIMODAL_REEL_ANALYSIS_VERSION,
    detectedFormat: 'split_screen_comparison',
    whyItOutperformed: 'Instant A-vs-B visual contrast on frame 1',
    hookMechanics: '50/50 split screen comparing free window light vs softbox',
    pacingAndRetentionBeats: ['0-4s split frame hook', '4-14s shadow proof', '14-24s winner wipe'],
    visualLightingEditingStyle: 'Cool daylight vs warm tungsten comparison',
    storyStructure: 'Instant Split -> Side-by-Side Proof -> Clear Winner',
    reusableTakeaway: 'Lead with side-by-side visual contrast on second 0',
    hasVisualFrames: true,
    visualBlueprint: {
      shotCountEst: 4,
      dominantFraming: '50/50 split screen comparing free window light vs softbox on locked tripod',
      cameraMotionStyle: 'Locked tripod match framing',
      lightingAndColorMood: 'Cool daylight vs warm tungsten comparison',
      cutCadenceSec: 2.5,
      onScreenTextStyle: 'Persistent LEFT vs RIGHT badges',
      audioStyle: 'vo_with_broll',
    },
  };

  // Spoken side_by_side_vs -> hybrid_storyboard
  const spokenResult = await generateExpressAdaptedScript(
    {
      userId: 'user-c4',
      profileId: 'default',
      topic: '€0 daylight window setup vs €150 studio key light at dusk',
      optionalProof: 'Window light wins with €4 negative fill',
      adaptFormatId: 'split_screen_comparison',
      formatInputs: {
        primaryInput: '€0 daylight window setup vs €150 studio key light at dusk',
        secondaryInput: 'Window light wins with €4 negative fill',
        comparisonMode: 'side_by_side_vs',
      },
      deliveryFormat: 'Left / Right A-vs-B Comparison',
      targetDurationSec: 22,
      referenceReel: {
        shortcode: 'SPLIT_R2',
        videoUrl: 'https://r2.example.com/split.mp4',
        durationSec: 22,
      },
    },
    {
      buildBrainContextFn: async () => makeTestBrainCtx(),
      lookupReferenceSignalsFn: async () =>
        makeSignals({ shortcode: 'SPLIT_R2', videoUrl: 'https://r2.example.com/split.mp4', durationSec: 22 }),
      hydrateMultimodalBreakdownFn: async () => {
        hydratedCalls += 1;
        return hydratedBreakdown;
      },
      compileStructureContractFn: mockCompileContract,
      callStructuredAiFn: async ({ prompt }) => {
        capturedPrompt = prompt;
        return makeSplitScreenAiPayload({ silent: false });
      },
      criticDeps: {
        callCriticAiFn: async () => ({
          instantContrastHook: 24,
          splitFrameVisualClarity: 24,
          comparativePayoffAndVerdict: 19,
          onScreenContrastLabels: 14,
          pacingAndModeCompliance: 14,
          violations: [],
        }),
      },
    }
  );

  assert.equal(hydratedCalls, 1, 'Expected inline R2 multimodal hydration for split_screen_comparison');
  assert.match(capturedPrompt, /SPLIT-SCREEN \/ COMPARISON/i);
  assert.equal(spokenResult.script.format, 'hybrid');
  assert.equal(spokenResult.script.productionFormat, 'hybrid');
  assert.equal(resolveStudioCanvasMode(spokenResult.script), 'hybrid_storyboard');
  assert.ok(spokenResult.script.qualityAudit && spokenResult.script.qualityAudit.finalScore >= 85);

  // Silent silent_visual_vs -> shot_list with empty spokenScript on EVERY beat
  const silentResult = await generateExpressAdaptedScript(
    {
      userId: 'user-c4',
      profileId: 'default',
      topic: '€0 daylight window setup vs €150 studio key light at dusk',
      adaptFormatId: 'split_screen_comparison',
      formatInputs: {
        primaryInput: '€0 daylight window setup vs €150 studio key light at dusk',
        comparisonMode: 'silent_visual_vs',
      },
      deliveryFormat: 'Silent Text-Labeled Side-by-Side',
      targetDurationSec: 22,
      referenceReel: {
        shortcode: 'SPLIT_SILENT',
        durationSec: 22,
        aiBreakdown: hydratedBreakdown,
      },
    },
    {
      buildBrainContextFn: async () => makeTestBrainCtx(),
      lookupReferenceSignalsFn: async () =>
        makeSignals({ shortcode: 'SPLIT_SILENT', durationSec: 22, aiBreakdown: hydratedBreakdown }),
      compileStructureContractFn: mockCompileContract,
      callStructuredAiFn: async () => makeSplitScreenAiPayload({ silent: true }),
      criticDeps: {
        callCriticAiFn: async () => ({
          instantContrastHook: 24,
          splitFrameVisualClarity: 23,
          comparativePayoffAndVerdict: 19,
          onScreenContrastLabels: 14,
          pacingAndModeCompliance: 14,
          violations: [],
        }),
      },
    }
  );

  assert.equal(silentResult.script.format, 'cinematic_shot_list');
  assert.equal(silentResult.script.productionFormat, 'text_over_broll');
  assert.equal(resolveStudioCanvasMode(silentResult.script), 'shot_list');
  for (const beat of silentResult.script.timeline) {
    assert.equal(beat.spokenScript, '', 'Silent split_screen_comparison must keep spokenScript empty');
  }
});

test('split_screen_comparison deterministic Critic catches lazy reaction filler, missing split geometry, and spoken lines in silent mode', async () => {
  const badTimeline = [
    {
      section: '01 — Reaction',
      timeSegment: '0:00–0:08',
      cameraAndFraming: 'Plain talking head in bedroom',
      actionAndLighting: 'Sitting at desk',
      spokenScript: "Whoa that's crazy, look at this guys, let's react to this right now.",
      onScreenText: 'REACTING',
    },
  ];

  const violations = runDeterministicSplitScreenComparisonCriticChecks({
    timeline: badTimeline,
    comparisonMode: 'green_screen_reaction',
  });
  assert.ok(violations.some((v) => v.code === 'LAZY_REACTION_FILLER_FORBIDDEN'));
  assert.ok(violations.some((v) => v.code === 'SPLIT_FRAME_GEOMETRY_MISSING'));

  const silentViolations = runDeterministicSplitScreenComparisonCriticChecks({
    timeline: badTimeline,
    comparisonMode: 'silent_visual_vs',
  });
  assert.ok(silentViolations.some((v) => v.code === 'SPOKEN_SCRIPT_FORBIDDEN_IN_SILENT_MODE'));

  const grade = await gradeScriptAgainstContract(
    {
      script: { title: 'Bad Reaction', timeline: badTimeline },
      targetDurationSec: 12,
      adaptFormatId: 'split_screen_comparison',
      formatInputs: { comparisonMode: 'green_screen_reaction' },
    },
    {
      callCriticAiFn: async () => ({
        instantContrastHook: 22,
        splitFrameVisualClarity: 22,
        comparativePayoffAndVerdict: 18,
        onScreenContrastLabels: 14,
        pacingAndModeCompliance: 14,
        violations: [],
      }),
    }
  );
  assert.equal(grade.passed, false);
  assert.ok(grade.score <= 68, `Expected hard failure cap <= 68, got ${grade.score}`);
});

// =============================================================================
// 2. street_interview END-TO-END + MULTI-SPEAKER CRITIC & SURGICAL REVISION
// =============================================================================

test('street_interview generates dual_role_script with preserved HOST:/GUEST: lines and Critic catches single-speaker monologue + cliché intro', async () => {
  const result = await generateExpressAdaptedScript(
    {
      userId: 'user-c4',
      profileId: 'default',
      topic: 'Asking street photographers which expensive lens they regret buying most',
      optionalProof: 'Ask what kit they would pick with €500 today',
      adaptFormatId: 'street_interview',
      formatInputs: {
        primaryInput: 'Asking street photographers which expensive lens they regret buying most',
        secondaryInput: 'Ask what kit they would pick with €500 today',
        interviewMode: 'street_rapid_fire',
      },
      deliveryFormat: 'Public Street Mic Rapid-Fire',
      targetDurationSec: 25,
      referenceReel: { shortcode: 'INT_R2', durationSec: 25 },
    },
    {
      buildBrainContextFn: async () => makeTestBrainCtx(),
      lookupReferenceSignalsFn: async () => makeSignals({ shortcode: 'INT_R2', durationSec: 25 }),
      compileStructureContractFn: mockCompileContract,
      callStructuredAiFn: async () => makeStreetInterviewAiPayload(),
      criticDeps: {
        callCriticAiFn: async () => ({
          polarizingOpenerOrTeaser: 24,
          dialogueRealismAndFollowUps: 23,
          multiSpeakerFormatting: 19,
          micAndCameraFraming: 14,
          pacingAndPunchyCutoff: 14,
          violations: [],
        }),
      },
    }
  );

  assert.equal(resolveStudioCanvasMode(result.script), 'dual_role_script');
  assert.ok(result.script.timeline[0].spokenScript.includes('\n'), 'Expected multiline HOST/GUEST preserved');
  const detectedSpeakers = extractDialogueSpeakerTags(result.script.timeline);
  assert.deepEqual(detectedSpeakers, ['HOST', 'GUEST']);

  // Single-speaker monologue with cliché Beat 1 intro MUST fail deterministically
  const badInterviewScript: GeneratedBriefScript = {
    ...result.script,
    timeline: [
      {
        ...result.script.timeline[0],
        spokenScript:
          "Hey guys, today I'm out on the streets asking people about lenses. Excuse me sir, can I ask you a quick question about photography?",
      },
      {
        ...result.script.timeline[1],
        spokenScript: 'Most people tell me they bought too many lenses too early in their career.',
      },
    ],
  };

  const detChecks = runDeterministicStreetInterviewCriticChecks({
    timeline: badInterviewScript.timeline,
    interviewMode: 'street_rapid_fire',
  });
  assert.ok(detChecks.some((v) => v.code === 'INTERVIEW_SINGLE_SPEAKER_MONOLOGUE'));
  assert.ok(detChecks.some((v) => v.code === 'INTERVIEW_CLICHE_INTRO_FORBIDDEN'));

  // Bounded surgical revision repairs both violations and passes Critic
  let criticCalls = 0;
  const gate = await runCriticAndBoundedRevisionGate(
    {
      stage1Script: badInterviewScript,
      targetDurationSec: 25,
      adaptFormatId: 'street_interview',
      formatInputs: { interviewMode: 'street_rapid_fire' },
      deliverableType: 'dual_role_script',
      applySurgicalRevisionToScript: (revJson, current) =>
        applySurgicalRevisionToScript(revJson, current, 25, {
          adaptFormatId: 'street_interview',
          formatInputs: { interviewMode: 'street_rapid_fire' },
        }),
    },
    {
      callCriticAiFn: async () => {
        criticCalls += 1;
        return {
          polarizingOpenerOrTeaser: 24,
          dialogueRealismAndFollowUps: 23,
          multiSpeakerFormatting: 19,
          micAndCameraFraming: 14,
          pacingAndPunchyCutoff: 14,
          violations: [],
        };
      },
      callReviseAiFn: async () => ({
        beats: [
          {
            index: 1,
            spokenText:
              'HOST: Which expensive lens sits in your closet collecting dust?\nGUEST: My €2,400 cinema zoom. Too heavy to carry anywhere.',
          },
          {
            index: 2,
            spokenText:
              'HOST: Starting over with €500 today?\nGUEST: Used 35mm prime and good shoes. Everything else is ego.',
          },
        ],
      }),
    }
  );

  assert.equal(criticCalls, 2);
  assert.equal(gate.qualityAudit.revised, true);
  assert.ok(gate.qualityAudit.finalScore >= 80);
  assert.deepEqual(extractDialogueSpeakerTags(gate.finalScript.timeline), ['HOST', 'GUEST']);
});

// =============================================================================
// 3. skit_character END-TO-END (solo_two_roles + pov_character_rant) + CRITIC
// =============================================================================

test('skit_character routes solo_two_roles to dual_role_script, pov_character_rant to hybrid_storyboard, and Critic catches missing role tags + meta cliché', async () => {
  const soloRes = await generateExpressAdaptedScript(
    {
      userId: 'user-c4',
      profileId: 'default',
      topic: 'Client asking for one tiny revision vs exhausted editor at 11pm',
      optionalProof: 'CLIENT vs EDITOR — picks Version 1',
      adaptFormatId: 'skit_character',
      formatInputs: {
        primaryInput: 'Client asking for one tiny revision vs exhausted editor at 11pm',
        secondaryInput: 'CLIENT vs EDITOR — picks Version 1',
        skitMode: 'solo_two_roles',
      },
      deliveryFormat: 'Solo 2-Role Opposite Eyelines',
      targetDurationSec: 23,
      referenceReel: { shortcode: 'SKIT_SOLO', durationSec: 23 },
    },
    {
      buildBrainContextFn: async () => makeTestBrainCtx(),
      lookupReferenceSignalsFn: async () => makeSignals({ shortcode: 'SKIT_SOLO', durationSec: 23 }),
      compileStructureContractFn: mockCompileContract,
      callStructuredAiFn: async () => makeSkitCharacterAiPayload({ povOnly: false }),
      criticDeps: {
        callCriticAiFn: async () => ({
          midConflictOpening: 24,
          comedicEscalationAndPunchline: 24,
          characterVoiceSeparation: 19,
          eyelineAndSoloShootability: 14,
          snapTimingAndAudioBeats: 14,
          violations: [],
        }),
      },
    }
  );

  assert.equal(resolveStudioCanvasMode(soloRes.script), 'dual_role_script');
  assert.deepEqual(extractDialogueSpeakerTags(soloRes.script.timeline), ['CLIENT', 'EDITOR']);
  assert.match(soloRes.script.timeline[0].cameraAndFraming || '', /camera-right.*camera-left/i);

  const povRes = await generateExpressAdaptedScript(
    {
      userId: 'user-c4',
      profileId: 'default',
      topic: 'Client asking for one tiny revision at midnight',
      adaptFormatId: 'skit_character',
      formatInputs: {
        primaryInput: 'Client asking for one tiny revision at midnight',
        skitMode: 'pov_character_rant',
      },
      deliveryFormat: 'Single-Character Direct POV',
      targetDurationSec: 23,
      referenceReel: { shortcode: 'SKIT_POV', durationSec: 23 },
    },
    {
      buildBrainContextFn: async () => makeTestBrainCtx(),
      lookupReferenceSignalsFn: async () => makeSignals({ shortcode: 'SKIT_POV', durationSec: 23 }),
      compileStructureContractFn: mockCompileContract,
      callStructuredAiFn: async () => makeSkitCharacterAiPayload({ povOnly: true }),
      criticDeps: {
        callCriticAiFn: async () => ({
          midConflictOpening: 23,
          comedicEscalationAndPunchline: 23,
          characterVoiceSeparation: 18,
          eyelineAndSoloShootability: 14,
          snapTimingAndAudioBeats: 14,
          violations: [],
        }),
      },
    }
  );

  assert.equal(resolveStudioCanvasMode(povRes.script), 'hybrid_storyboard');

  // Unlabeled monologue + meta setup cliché MUST fail deterministically in solo_two_roles
  const badSkitChecks = runDeterministicSkitCharacterCriticChecks({
    timeline: [
      {
        section: '01 — Intro',
        spokenScript: 'Have you ever noticed how clients always ask for one tiny edit? Here is a skit about that.',
      },
    ],
    skitMode: 'solo_two_roles',
  });
  assert.ok(badSkitChecks.some((v) => v.code === 'SKIT_MISSING_TWO_ROLE_TAGS'));
  assert.ok(badSkitChecks.some((v) => v.code === 'SKIT_CLICHE_SETUP_FORBIDDEN'));

  // extractExpressFormatInputs parses all Sprint C4 modes cleanly
  const extracted = extractExpressFormatInputs({
    comparisonMode: 'green_screen_reaction',
    interviewMode: 'podcast_clip',
    skitMode: 'duo_dialogue',
  });
  assert.deepEqual(extracted, {
    comparisonMode: 'green_screen_reaction',
    interviewMode: 'podcast_clip',
    skitMode: 'duo_dialogue',
  });
});

// =============================================================================
// 4. FULL 11-OF-11 SERVER FORMAT REGISTRY META-TEST + LOCKED REGRESSION CHECK
// =============================================================================

test('FULL 11-OF-11 SERVER FORMAT REGISTRY META-TEST: all 11 canonical formats map formats, build Stage 1 prompts, grade via dedicated Critic rubrics, and resolve Studio mode', async () => {
  const brainCtx = makeTestBrainCtx();
  assert.equal(VIDEO_RADAR_FORMATS.length, 11);

  const validRubricResponseByFormat: Record<VideoRadarFormatId, Record<string, unknown>> = {
    talking_head: {
      beat1HookFidelity: 24,
      beatJobAlignment: 24,
      transitionContinuity: 14,
      voiceAndAntiCliche: 18,
      runtimeWordBudget: 14,
      violations: [],
    },
    cinematic_broll: {
      openingVisualHook: 24,
      shotVarietyAndRhythm: 24,
      lightingAndCraftSpecificity: 19,
      audioCutSync: 14,
      shootabilityAndGearFit: 14,
      violations: [],
    },
    voiceover_broll: {
      openingVoVisualHook: 24,
      voToVisualCounterpoint: 24,
      writtenForTheEarFlow: 19,
      soundAndPacingSync: 14,
      shootabilityAndVoiceFit: 14,
      violations: [],
    },
    before_after: {
      contrastOpeningHook: 24,
      continuityAndMatchFraming: 24,
      processBridgePacing: 19,
      payoffRevealImpact: 14,
      modeComplianceAndShootability: 14,
      violations: [],
    },
    pov_day_in_life: {
      midActionOpeningHook: 24,
      sensoryImmersionAndSfx: 24,
      authenticUnscriptedVoice: 19,
      firstPersonFramingVariety: 14,
      modeComplianceAndPacing: 14,
      violations: [],
    },
    storytelling_minidoc: {
      inMediasResHook: 24,
      narrativeArcAndTurningPoint: 24,
      visualReceiptsAndEvidence: 19,
      audioAndEmotionalPacing: 14,
      voiceAndAntiCliche: 14,
      violations: [],
    },
    tutorial_breakdown: {
      resultFirstHook: 24,
      stepClarityAndZeroGapLogic: 24,
      visualDemoPrecision: 19,
      onScreenCalloutsAndPacing: 14,
      modeComplianceAndActionability: 14,
      violations: [],
    },
    listicle_tips: {
      quantifiedHookPromise: 24,
      itemCountAndEscalation: 24,
      patternInterruptAndOnScreenBadges: 19,
      concisenessAndAntiFluff: 14,
      pacingAndModeCompliance: 14,
      violations: [],
    },
    split_screen_comparison: {
      instantContrastHook: 24,
      splitFrameVisualClarity: 24,
      comparativePayoffAndVerdict: 19,
      onScreenContrastLabels: 14,
      pacingAndModeCompliance: 14,
      violations: [],
    },
    street_interview: {
      polarizingOpenerOrTeaser: 24,
      dialogueRealismAndFollowUps: 24,
      multiSpeakerFormatting: 19,
      micAndCameraFraming: 14,
      pacingAndPunchyCutoff: 14,
      violations: [],
    },
    skit_character: {
      midConflictOpening: 24,
      comedicEscalationAndPunchline: 24,
      characterVoiceSeparation: 19,
      eyelineAndSoloShootability: 14,
      snapTimingAndAudioBeats: 14,
      violations: [],
    },
  };

  for (const fmt of VIDEO_RADAR_FORMATS) {
    const profile = getFormatAdaptProfile(fmt.id);
    const mapped = mapShootStyleToFormats(profile.deliveryPresets[0], {
      adaptFormatId: fmt.id,
    });
    assert.ok(mapped.format, `Missing AgentScriptFormat for ${fmt.id}`);
    assert.ok(mapped.productionFormat, `Missing ProductionFormat for ${fmt.id}`);

    const deliverableType = resolveFormatDeliverableType(fmt.id);
    const isSilent = deliverableType === 'shot_list';

    if (fmt.id === 'talking_head') {
      assert.equal(isDeepVisualAdaptFormatId(fmt.id), false);
      assert.equal(mapped.format, 'talking_head');
      assert.equal(mapped.productionFormat, 'talking_head');
    } else {
      assert.equal(isDeepVisualAdaptFormatId(fmt.id), true);
      const stage1Prompt = buildDeepFormatStage1Prompt({
        adaptFormatId: fmt.id,
        brainCtx,
        primaryInput: `3 concrete filmmaking examples for ${fmt.label}`,
        secondaryInput: 'Real practical lighting and pacing proof',
        shootStyle: profile.deliveryPresets[0],
        targetDurationSec: 25,
      });
      assert.ok(
        stage1Prompt.length > 400,
        `Stage 1 prompt for ${fmt.id} should be rich and format-specific`
      );
    }

    // Build a format-compliant sample timeline and verify Critic grades it cleanly
    const sampleTimeline =
      fmt.id === 'street_interview'
        ? [
            {
              section: '01 — Opener',
              timeSegment: '0:00–0:08',
              cameraAndFraming: 'Tight street two-shot with handheld mic pass',
              actionAndLighting: 'Afternoon street shade',
              audioOrCutCue: 'Live street ambience',
              onScreenText: 'BIGGEST REGRET?',
              spokenScript:
                'HOST: What expensive camera lens do you regret buying?\nGUEST: My €2,400 zoom sits in the closet every week.',
            },
            {
              section: '02 — Cutoff',
              timeSegment: '0:08–0:16',
              cameraAndFraming: 'Close-up guest reaction',
              actionAndLighting: 'Guest laughs',
              audioOrCutCue: 'Hard cut on punchline',
              onScreenText: 'USED 35MM WINS',
              spokenScript:
                'HOST: Starting over with €500?\nGUEST: Used 35mm prime and good shoes. Everything else is ego.',
            },
          ]
        : fmt.id === 'skit_character'
          ? [
              {
                section: '01 — Conflict',
                timeSegment: '0:00–0:08',
                cameraAndFraming: 'Locked tripod — CLIENT camera-right, EDITOR camera-left',
                actionAndLighting: 'Sunglasses vs hoodie desk lamp',
                audioOrCutCue: '0.5s deadpan pause -> hard cut',
                onScreenText: '11:47 PM — FINAL_V7',
                spokenScript:
                  'CLIENT: Just one tiny revision before midnight.\nEDITOR: My export bar is literally at ninety-nine percent.',
              },
              {
                section: '02 — Punchline',
                timeSegment: '0:08–0:16',
                cameraAndFraming: 'Close-up EDITOR camera-left',
                actionAndLighting: 'Monitor glow',
                audioOrCutCue: 'Hard smash cut on final word',
                onScreenText: 'VERSION 1 WINS',
                spokenScript:
                  'CLIENT: Actually let us just post version one from Monday.\nEDITOR: I am becoming a carpenter.',
              },
            ]
          : fmt.id === 'listicle_tips'
            ? [
                {
                  section: '01 — Hook',
                  timeSegment: '0:00–0:04',
                  cameraAndFraming: 'Overhead 35mm medium shot',
                  actionAndLighting: 'Desk setup tungsten key',
                  audioOrCutCue: 'Pop SFX',
                  onScreenText: '2 LIGHTING MISTAKES',
                  spokenScript: 'Two quick desk lighting mistakes making your video look flat.',
                },
                {
                  section: '02 — Item 1',
                  timeSegment: '0:04–0:10',
                  cameraAndFraming: 'Side-angle close-up',
                  actionAndLighting: 'Kill overhead ceiling bulb',
                  audioOrCutCue: 'Switch click SFX',
                  onScreenText: '1. KILL OVERHEAD LIGHT',
                  spokenScript: 'First, turn off the overhead ceiling bulb so shadows stop muddying your eyes.',
                },
                {
                  section: '03 — Item 2',
                  timeSegment: '0:10–0:16',
                  cameraAndFraming: '45-degree key light reveal',
                  actionAndLighting: 'Add black board negative fill',
                  audioOrCutCue: 'Whoosh cut',
                  onScreenText: '2. ADD NEGATIVE FILL',
                  spokenScript: 'Second, drop a black board on the shadow side for instant cinematic depth.',
                },
              ]
            : fmt.id === 'before_after'
              ? [
                  {
                    section: '01 — Before Flat S-Log',
                    timeSegment: '0:00–0:05',
                    cameraAndFraming: 'Locked tripod 35mm medium shot',
                    actionAndLighting: 'Raw flat S-Log gray footage',
                    audioOrCutCue: 'Ambient hum',
                    onScreenText: 'BEFORE: RAW S-LOG',
                    spokenScript: '',
                  },
                  {
                    section: '02 — Process Node Grade',
                    timeSegment: '0:05–0:10',
                    cameraAndFraming: 'Screen macro of DaVinci color wheels',
                    actionAndLighting: 'Adjusting contrast pivot and halation',
                    audioOrCutCue: 'Click SFX -> riser',
                    onScreenText: '6-NODE GRADE',
                    spokenScript: '',
                  },
                  {
                    section: '03 — After Moody Reveal',
                    timeSegment: '0:10–0:16',
                    cameraAndFraming: 'Identical locked tripod 35mm medium shot',
                    actionAndLighting: 'Rich warm tungsten highlights and deep shadows',
                    audioOrCutCue: 'Beat drop impact',
                    onScreenText: 'AFTER: GRADED FILM LOOK',
                    spokenScript: '',
                  },
                ]
              : [
                  {
                    section: '01 — Opening Beat',
                    timeSegment: '0:00–0:08',
                    cameraAndFraming:
                      fmt.id === 'split_screen_comparison'
                        ? '50/50 left-right split screen, locked 35mm lens'
                        : '35mm medium close-up handheld drift',
                    actionAndLighting: 'Warm tungsten desk lamp key light with natural shadows',
                    audioOrCutCue: 'Subtle room tone + crisp cut cue',
                    onScreenText:
                      fmt.id === 'split_screen_comparison'
                        ? 'LEFT: €0 | RIGHT: €150'
                        : 'STEP 1: LOCK EXPOSURE',
                    spokenScript: isSilent
                      ? ''
                      : 'Lock your shutter speed and match white balance before touching any color slider.',
                  },
                  {
                    section: '02 — Payoff Beat',
                    timeSegment: '0:08–0:16',
                    cameraAndFraming:
                      fmt.id === 'split_screen_comparison'
                        ? 'Top-bottom split wipe reveal into full-screen winner'
                        : 'Tight 50mm detail push-in on finished frame',
                    actionAndLighting: 'Clean contrast roll-off with practical rim light',
                    audioOrCutCue: 'Crisp match cut on beat',
                    onScreenText: 'STEP 2: CLEAN RESULT',
                    spokenScript: isSilent
                      ? ''
                      : 'Once exposure stays consistent across every clip, your grade locks together in sixty seconds.',
                  },
                ];

    const criticResult = await gradeScriptAgainstContract(
      {
        script: { title: `Meta Test ${fmt.id}`, timeline: sampleTimeline },
        targetDurationSec: 16,
        adaptFormatId: fmt.id,
        deliverableType,
      },
      {
        callCriticAiFn: async () => validRubricResponseByFormat[fmt.id],
      }
    );

    assert.equal(
      criticResult.passed,
      true,
      `Expected Critic pass for ${fmt.id}, got score=${criticResult.score} violations=${JSON.stringify(criticResult.violations)}`
    );
    assert.ok(criticResult.score >= 80, `Expected Critic score >= 80 for ${fmt.id}`);

    // Validate output structural checker for all 10 non-talking-head formats
    if (fmt.id !== 'talking_head') {
      const structural = validateDeepFormatOutput({
        adaptFormatId: fmt.id,
        script: {
          title: `Meta ${fmt.id}`,
          episodeGoal: 'Deliver format-native production plan',
          studioSetup: { framingLighting: '35mm tungsten', bRollNeeded: 'Detail clips' },
          socialCaption: 'Clean caption.',
          timeline: sampleTimeline,
        },
      });
      assert.equal(
        structural.valid,
        true,
        `Structural validation failed for ${fmt.id}: ${structural.violations.join('; ')}`
      );
    }
  }
});
