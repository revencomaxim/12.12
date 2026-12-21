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
  countDeliveredListicleItems,
  extractPromisedListicleCount,
  runDeterministicListicleTipsCriticChecks,
  runDeterministicStorytellingMinidocCriticChecks,
  runDeterministicTutorialBreakdownCriticChecks,
  validateDeepFormatOutput,
} from './formatAdaptRegistry.ts';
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
    shortcode: overrides.shortcode ?? 'C3_SC',
    reelId: 'reel-c3-1',
    creatorHandle: 'ref_educator',
    caption: overrides.caption ?? '',
    transcript: overrides.transcript ?? '',
    viralPatternMechanics: {} as Record<string, unknown>,
    views: 118000,
    likes: 8900,
    comments: 310,
    outlierScore: 4.6,
    outlierMultiplier: 4.6,
    title: 'Reference Reel',
    hasDissection: false,
    durationSec: overrides.durationSec ?? 28,
    videoUrl: overrides.videoUrl ?? undefined,
    aiBreakdown: overrides.aiBreakdown ?? null,
    deepAnalysis: null,
    source: 'payload' as const,
  };
}

function makeTestBrainCtx(): CreatorBrainContext {
  return {
    userId: 'user-c3-test',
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
      subNiches: ['Color Grading', 'Late Night Shoots', 'Solo Studio Craft'],
      contentPillars: ['Color Grading', 'Late Night Shoots', 'Solo Studio Craft'],
      toneOfVoice: 'Grounded, direct, unpretentious',
      toneAndEnergy: 'Grounded, direct, unpretentious',
      gearFormat:
        'Sony A7S III, 35mm f/1.4 GM, Black Mist 1/4, Shure SM7B, DaVinci Resolve Studio',
      nle: 'DaVinci Resolve Studio',
      visualVibe: 'Warm tungsten practicals and soft film halation',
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
      uniqueEdge: 'Showing real unglamorous workflow with crisp color & sound craft',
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
    contractId: 'contract-c3',
    sourceType: 'vault_reel' as const,
    structureArchetype: 'structured_value',
    structureName: 'Result-First Compact Arc',
    archetypeLabel: 'Result-First Compact Arc',
    premiseRule: 'Open with immediate proof or result and deliver every promised beat cleanly.',
    premisePromptQuestion: 'What is the core takeaway?',
    premisePlaceholder: 'Workflow breakthrough',
    beat1HookRule: 'Start in medias res or show the finished result in frame one.',
    transitionStyle: 'Cut on concrete visual proof.',
    beatPlan: [
      {
        index: 1,
        label: 'Opening',
        timeRange: '0:00–0:06',
        structuralJob: 'Immediate hook with proof',
        transitionToNext: 'Cut into body',
        forbiddenDrift: 'No throat clearing',
        targetWordShare: 0.2,
      },
      {
        index: 2,
        label: 'Middle',
        timeRange: '0:06–0:20',
        structuralJob: 'Concrete steps or turning point',
        transitionToNext: 'Bridge to payoff',
        forbiddenDrift: 'No generic filler',
        targetWordShare: 0.55,
      },
      {
        index: 3,
        label: 'Payoff',
        timeRange: '0:20–0:28',
        structuralJob: 'Concrete resolution',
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

function makeStorytellingMinidocAiPayload(): Record<string, unknown> {
  return {
    title: 'How 10-Hour Shifts Forced My Content System',
    subtitle: 'Mini-Doc Storyboard',
    episodeGoal: 'Show the turning point from burnout to a sustainable 90K-view system',
    activeOnScreenHook: 'MONTH 2: 412 VIEWS',
    hookAlternatives: ['MONTH 2: 412 VIEWS', 'WHY I ALMOST QUIT'],
    studioSetup: {
      framingLighting: 'Sony A7S III 35mm handheld under desk lamp + Shure SM7B narration',
      bRollNeeded: 'Old analytics screenshot, late-night subway clip, studio desk batch session',
    },
    caption: 'Ten-hour shifts taught me to strip out everything except one honest take.',
    beats: [
      {
        index: 1,
        label: '01 — In Medias Res Crisis',
        timeRange: '0:00–0:06',
        spokenText:
          'Eleven forty at night, forty-two videos posted, and my best clip sat at four hundred views.',
        cameraAndFraming: 'Tight 35mm push-in on phone screen showing 412 views analytics receipt',
        actionAndLighting: 'Dim blue phone glow on tired hands at kitchen table after ten-hour shift',
        audioOrCutCue: 'Low subway drone fades into crisp room tone; hard cut on "four hundred"',
        onScreenText: 'VIDEO #42 · 412 VIEWS',
        notesOrDeliverable: 'Keep phone screen readable in frame; record VO close to SM7B',
      },
      {
        index: 2,
        label: '02 — The Constraint',
        timeRange: '0:06–0:13',
        spokenText:
          'I only had forty minutes before work, so I stopped chasing slick edits and filmed one real problem.',
        cameraAndFraming: 'Medium handheld tracking shot setting Sony A7S III on kitchen counter tripod',
        actionAndLighting: 'Early 5 AM tungsten kitchen practical over coffee mug and notebook',
        audioOrCutCue: 'Tripod leg click + notebook flip SFX; music pulse enters subtly',
        onScreenText: '40 MIN WINDOW',
        notesOrDeliverable: 'Hold natural handheld tremor for documentary feel',
      },
      {
        index: 3,
        label: '03 — Turning Point & Proof',
        timeRange: '0:13–0:22',
        spokenText:
          'That unpolished forty-minute take hit ninety thousand views overnight because people felt the real stakes.',
        cameraAndFraming: 'Macro screen capture zoom on 90K view spike chart cutting to Resolve timeline',
        actionAndLighting: 'Warm tungsten desk glow illuminating single clean A-roll track in DaVinci Resolve',
        audioOrCutCue: 'Subtle bass drop on "ninety thousand" then brief beat of silence',
        onScreenText: '90,400 VIEWS · 1 TAKE',
        notesOrDeliverable: 'Overlay real analytics card cleanly over B-roll',
      },
      {
        index: 4,
        label: '04 — Takeaway Landing',
        timeRange: '0:22–0:28',
        spokenText:
          'Constraints never killed my consistency; trying to look like a studio when I was exhausted almost did.',
        cameraAndFraming: 'Wide locked-off shot stepping out front door into cool morning light',
        actionAndLighting: 'Soft morning haze backlight silhouetting camera strap over shoulder',
        audioOrCutCue: 'Door latch close SFX; warm synth tail resolves cleanly',
        onScreenText: 'BUILD FOR REAL HOURS',
        notesOrDeliverable: 'End on clean 1-second hold before loop',
      },
    ],
  };
}

function makeTutorialSilentAiPayload(): Record<string, unknown> {
  return {
    title: 'Warm Film Halation in DaVinci Resolve',
    subtitle: 'Silent Visual Demo',
    episodeGoal: 'Teach 3-node film halation recipe visually with zero narration',
    activeOnScreenHook: 'FLAT LOG -> FILM GLOW',
    hookAlternatives: ['FLAT LOG -> FILM GLOW', '3-NODE RESOLVE GLOW'],
    studioSetup: {
      framingLighting: 'Clean 4K screen capture + overhead keyboard macro on Sony A7S III',
      bRollNeeded: 'Before/after Resolve viewer toggle, 3-node tree, Halation sliders',
    },
    caption: 'Save this 3-node DaVinci Resolve halation setup for your next night edit.',
    beats: [
      {
        index: 1,
        label: '01 — Finished Result First',
        timeRange: '0:00–0:03',
        spokenText: '',
        cameraAndFraming: 'Full-frame DaVinci Resolve viewer split-wipe showing finished warm film glow',
        actionAndLighting: 'Before flat Rec.709 frame wipes cleanly into glowing practical tungsten highlights',
        audioOrCutCue: 'Crisp whoosh on split wipe; upbeat lo-fi percussive loop starts',
        onScreenText: '3-NODE FILM GLOW',
        notesOrDeliverable: 'Show final result inside first 2 seconds',
      },
      {
        index: 2,
        label: '02 — Step 1: CST Base',
        timeRange: '0:03–0:08',
        spokenText: '',
        cameraAndFraming: 'Macro screen zoom onto Node 1 Color Space Transform panel',
        actionAndLighting: 'Cursor selects Sony S-Gamut3.Cine / S-Log3 to DaVinci Wide Gamut cleanly',
        audioOrCutCue: 'Mouse click synced to snare hit',
        onScreenText: 'STEP 1: CST TO DWG',
        notesOrDeliverable: 'Crop screen 140% so dropdown text stays legible on mobile',
      },
      {
        index: 3,
        label: '03 — Step 2: Halation Node',
        timeRange: '0:08–0:15',
        spokenText: '',
        cameraAndFraming: 'Tight screen recording of Node 2 Halation effect parameters',
        actionAndLighting: 'Drag Strength to 0.35 and Spread to 0.22 as lamp highlights bloom warm amber',
        audioOrCutCue: 'Subtle riser sweep matching slider drag',
        onScreenText: 'STEP 2: STRENGTH 0.35',
        notesOrDeliverable: 'Highlight exact numeric values in bold badge',
      },
      {
        index: 4,
        label: '04 — Step 3: Warm Grain & Final Compare',
        timeRange: '0:15–0:22',
        spokenText: '',
        cameraAndFraming: 'Full viewer A/B bypass toggle from raw footage to graded final',
        actionAndLighting: 'Subtle 35mm fine grain locks in texture across shadow roll-off',
        audioOrCutCue: 'Clean bass hit on final reveal; smooth music fade',
        onScreenText: 'STEP 3: 35MM GRAIN -> SAVE',
        notesOrDeliverable: 'Hold final before/after toggle for 2 full seconds',
      },
    ],
  };
}

function makeListicleSpokenAiPayload(): Record<string, unknown> {
  return {
    title: '3 Lighting Mistakes Ruining Desk Videos',
    subtitle: 'Rapid Listicle Sheet',
    episodeGoal: 'Fix 3 fast lighting errors in under 25 seconds',
    activeOnScreenHook: '3 DESK LIGHTING TRAPS',
    hookAlternatives: ['3 DESK LIGHTING TRAPS', 'FIX YOUR DESK LIGHT'],
    studioSetup: {
      framingLighting: 'Sony A7S III 35mm locked tripod + practical desk lamp demo toggles',
      bRollNeeded: 'Ceiling light toggle, mixed Kelvin shot, 45-degree soft key setup',
    },
    caption: 'Number 3 takes ten seconds to fix and changes your whole frame.',
    beats: [
      {
        index: 1,
        label: '01 — Hook: 3 Lighting Mistakes',
        timeRange: '0:00–0:04',
        spokenText: 'Three desk lighting mistakes making your sharp camera look like a webcam.',
        cameraAndFraming: 'Tight 35mm desk shot snapping from harsh ceiling light to moody key light',
        actionAndLighting: 'Instant contrast jump from flat overhead fluorescent to warm side key',
        audioOrCutCue: 'Light switch click SFX on beat 1',
        onScreenText: '3 DESK LIGHTING MISTAKES',
        notesOrDeliverable: 'Deliver promise cleanly in under 3.5 seconds',
      },
      {
        index: 2,
        label: '02 — #1 Overhead Ceiling Glare',
        timeRange: '0:04–0:10',
        spokenText: 'Number one: leaving the ceiling light on kills eye shadows. Flip it off completely.',
        cameraAndFraming: 'Medium shot reaching up to flick wall switch off as frame cleans up',
        actionAndLighting: 'Overhead green cast disappears leaving clean motivated desk lamp light',
        audioOrCutCue: 'Pop SFX on #1 badge; crisp switch click',
        onScreenText: '#1 KILL CEILING LIGHT',
        notesOrDeliverable: 'Show instant visual proof the second the switch flips',
      },
      {
        index: 3,
        label: '03 — #2 Mixed Color Temperatures',
        timeRange: '0:10–0:17',
        spokenText: 'Number two: mixing blue window daylight with a warm lamp turns skin muddy. Match Kelvin.',
        cameraAndFraming: 'Close-up color meter toggle shifting key light from 5600K down to 3200K',
        actionAndLighting: 'Skin tones snap from sickly split tint to cohesive warm tungsten balance',
        audioOrCutCue: 'Whoosh cut on #2 badge',
        onScreenText: '#2 MATCH KELVIN (3200K)',
        notesOrDeliverable: 'Display exact Kelvin readout on light dial',
      },
      {
        index: 4,
        label: '04 — #3 Flat Front-On Key',
        timeRange: '0:17–0:24',
        spokenText: 'Number three: putting your key dead center flattens depth. Move it forty-five degrees right.',
        cameraAndFraming: 'Overhead pull-back rolling softbox forty-five degrees off camera axis',
        actionAndLighting: 'Cheek shadow sculpts clean cinematic depth across frame',
        audioOrCutCue: 'Final punch hit on #3 reveal',
        onScreenText: '#3 45-DEGREE KEY ANGLE',
        notesOrDeliverable: 'Hold final sculpted frame for clean loop',
      },
    ],
  };
}

// -----------------------------------------------------------------------------
// 1. mapShootStyleToFormats routing across all 9 Sprint C3 format + mode pairs
// -----------------------------------------------------------------------------

test('mapShootStyleToFormats routes all 9 Sprint C3 format+mode combinations accurately', () => {
  assert.deepEqual(
    mapShootStyleToFormats('', {
      adaptFormatId: 'storytelling_minidoc',
      formatInputs: { storyMode: 'narrated_minidoc' },
    }),
    { format: 'voiceover_broll', productionFormat: 'voiceover_broll' }
  );
  assert.deepEqual(
    mapShootStyleToFormats('', {
      adaptFormatId: 'storytelling_minidoc',
      formatInputs: { storyMode: 'case_study' },
    }),
    { format: 'voiceover_broll', productionFormat: 'voiceover_broll' }
  );
  assert.deepEqual(
    mapShootStyleToFormats('', {
      adaptFormatId: 'storytelling_minidoc',
      formatInputs: { storyMode: 'direct_storytime' },
    }),
    { format: 'hybrid', productionFormat: 'hybrid' }
  );

  assert.deepEqual(
    mapShootStyleToFormats('', {
      adaptFormatId: 'tutorial_breakdown',
      formatInputs: { tutorialMode: 'step_by_step_vo' },
    }),
    { format: 'voiceover_broll', productionFormat: 'voiceover_broll' }
  );
  assert.deepEqual(
    mapShootStyleToFormats('', {
      adaptFormatId: 'tutorial_breakdown',
      formatInputs: { tutorialMode: 'camera_demo' },
    }),
    { format: 'hybrid', productionFormat: 'hybrid' }
  );
  assert.deepEqual(
    mapShootStyleToFormats('', {
      adaptFormatId: 'tutorial_breakdown',
      formatInputs: { tutorialMode: 'silent_text_demo' },
    }),
    { format: 'cinematic_shot_list', productionFormat: 'text_over_broll' }
  );

  assert.deepEqual(
    mapShootStyleToFormats('', {
      adaptFormatId: 'listicle_tips',
      formatInputs: { listMode: 'rapid_spoken_broll' },
    }),
    { format: 'voiceover_broll', productionFormat: 'voiceover_broll' }
  );
  assert.deepEqual(
    mapShootStyleToFormats('', {
      adaptFormatId: 'listicle_tips',
      formatInputs: { listMode: 'punchy_camera_list' },
    }),
    { format: 'hybrid', productionFormat: 'hybrid' }
  );
  assert.deepEqual(
    mapShootStyleToFormats('', {
      adaptFormatId: 'listicle_tips',
      formatInputs: { listMode: 'text_over_visuals' },
    }),
    { format: 'cinematic_shot_list', productionFormat: 'text_over_broll' }
  );
});

// -----------------------------------------------------------------------------
// 2. storytelling_minidoc end-to-end + deterministic cliché opener guard + R2 hydration
// -----------------------------------------------------------------------------

test('storytelling_minidoc Express Adapt hydrates R2 multimodal visualBlueprint (0 cr extra) and generates Hybrid Storyboard', async () => {
  let hydratedCalled = 0;
  let capturedStage1Prompt = '';

  const result = await generateExpressAdaptedScript(
    {
      userId: 'user-c3',
      profileId: 'default',
      topic: 'How working 10-hour shifts forced me to build a real content system',
      optionalProof: 'Almost quit in month 2 until one raw video hit 90K views',
      targetDurationSec: 28,
      deliveryFormat: 'Narrated Mini-Doc + B-Roll',
      adaptFormatId: 'storytelling_minidoc',
      formatInputs: {
        primaryInput: 'How working 10-hour shifts forced me to build a real content system',
        secondaryInput: 'Almost quit in month 2 until one raw video hit 90K views',
        storyMode: 'narrated_minidoc',
      },
      referenceReel: {
        shortcode: 'STORY_R2',
        creatorHandle: 'doc_maker',
        caption: 'Month 2 turning point',
        transcript: '',
        durationSec: 28,
      },
    },
    {
      buildBrainContextFn: async () => makeTestBrainCtx(),
      lookupReferenceSignalsFn: async () =>
        makeSignals({
          shortcode: 'STORY_R2',
          videoUrl: 'https://r2.example.com/story_r2.mp4',
          durationSec: 28,
          aiBreakdown: null,
        }),
      hydrateMultimodalBreakdownFn: async () => {
        hydratedCalled += 1;
        return {
          analysisVersion: MULTIMODAL_REEL_ANALYSIS_VERSION,
          hasVisualFrames: true,
          detectedFormat: 'storytelling_minidoc',
          whyItOutperformed: 'Opened on raw analytics receipt before telling the backstory.',
          hookMechanics: 'Starts on 412 views analytics screen at midnight',
          storyStructure: 'Crisis -> Constraint -> Breakthrough -> Takeaway',
          pacingAndRetentionBeats: ['0-6s phone receipt', '6-14s 5 AM kitchen', '14-28s 90K chart'],
          visualLightingEditingStyle: 'Warm tungsten practical with cool screen glow',
          reusableTakeaway: 'Lead in medias res with concrete visual receipts',
          visualBlueprint: {
            shotCountEst: 4,
            dominantFraming: 'Tight screen receipt push-in + handheld kitchen tripod + Resolve macro',
            cameraMotionStyle: 'Subtle handheld documentary drift',
            lightingAndColorMood: 'Warm tungsten practical with cool screen glow',
            cutCadenceSec: 2.8,
            onScreenTextStyle: 'Minimal mono timestamp chips',
            audioStyle: 'vo_with_broll',
          },
        };
      },
      compileStructureContractFn: mockCompileContract,
      callStructuredAiFn: async ({ prompt }) => {
        capturedStage1Prompt = prompt;
        return makeStorytellingMinidocAiPayload();
      },
      criticDeps: {
        callCriticAiFn: async () => ({
          inMediasResHook: 24,
          narrativeArcAndTwist: 23,
          visualProofAndSceneSync: 19,
          humanVoiceAndAntiCliche: 14,
          violations: [],
        }),
      },
    }
  );

  assert.equal(hydratedCalled, 1, 'Expected inline R2 multimodal hydration for storytelling_minidoc');
  assert.match(capturedStage1Prompt, /IN MEDIAS RES/i);
  assert.match(capturedStage1Prompt, /Tight screen receipt push-in/);
  assert.equal(result.script.format, 'voiceover_broll');
  assert.equal(result.script.productionFormat, 'voiceover_broll');
  assert.equal(result.script.creativeBrief?.adaptFormatId, 'storytelling_minidoc');
  assert.equal(result.script.creativeBrief?.formatInputs?.storyMode, 'narrated_minidoc');
  assert.equal(result.script.timeline.length, 4);
  assert.ok(result.script.qualityAudit && result.script.qualityAudit.finalScore >= 80);
  assert.ok(result.script.qualityAudit?.formatRubricBreakdown?.inMediasResHook === 24);
});

test('storytelling_minidoc Critic deterministically flags cliché openers ("Let me tell you a story") and surgical revision fixes it', async () => {
  const badScript: GeneratedBriefScript = {
    id: 'story-bad',
    title: 'How I Almost Quit',
    subtitle: 'Mini-Doc Storyboard',
    episodeGoal: 'Turning point',
    activeOnScreenHook: 'MONTH 2',
    hookAlternatives: ['MONTH 2'],
    category: 'Filmmaking',
    goal: 'Turning point',
    format: 'voiceover_broll',
    productionFormat: 'voiceover_broll',
    targetLength: '~28s',
    targetLengthSec: 28,
    targetDurationSeconds: 28,
    dayNumber: 1,
    seriesTotal: 1,
    caption: 'Test',
    socialCaption: 'Test',
    full_spoken_script: '',
    studioSetup: { framingAndLighting: '35mm', bRollNeeded: 'Desk' },
    creativeBrief: {
      mode: 'adapt_reference',
      adaptFormatId: 'storytelling_minidoc',
      formatInputs: { storyMode: 'narrated_minidoc' },
      answers: {},
      targetDurationSec: 35,
      shootStyle: 'Narrated Mini-Doc + B-Roll',
      generatedAt: '2026-12-21T00:00:00.000Z',
    },
    createdAt: '2026-12-21T00:00:00.000Z',
    updatedAt: '2026-12-21T00:00:00.000Z',
    timeline: [
      {
        id: 'b1',
        timeSegment: '0:00–0:07',
        section: '01 — Opening',
        spokenScript:
          'Let me tell you a story about how working ten-hour shifts forced me to simplify my video workflow.',
        visualCue: 'Tight desk shot',
        cameraAndFraming: 'Tight 35mm push-in on notebook',
        actionAndLighting: 'Warm tungsten desk lamp',
        audioOrCutCue: 'Soft room tone',
        onScreenText: 'MONTH 2',
      },
      {
        id: 'b2',
        timeSegment: '0:07–0:18',
        section: '02 — Turning Point',
        spokenScript:
          'I stripped the edit to one real take before work and showed the raw analytics screen right on camera.',
        visualCue: 'Phone analytics proof',
        cameraAndFraming: 'Macro shot of 90K views chart',
        actionAndLighting: 'Crisp monitor glow',
        audioOrCutCue: 'Subtle riser into pause',
        onScreenText: '90K VIEWS',
      },
      {
        id: 'b3',
        timeSegment: '0:18–0:28',
        section: '03 — Takeaway',
        spokenScript:
          'Constraints forced honesty, and honesty beat every polished template I tried to copy that year.',
        visualCue: 'Wide studio walk-out',
        cameraAndFraming: 'Wide 35mm doorway frame',
        actionAndLighting: 'Cool morning daylight',
        audioOrCutCue: 'Door latch click',
        onScreenText: 'HONEST SYSTEMS',
      },
    ],
  };

  const det = runDeterministicStorytellingMinidocCriticChecks({ timeline: badScript.timeline });
  assert.ok(
    det.some((v) => v.code === 'STORY_CLICHE_OPENER_FORBIDDEN' && v.severity === 'high'),
    'Expected STORY_CLICHE_OPENER_FORBIDDEN on Beat 1 cliché opener'
  );

  let criticCallCount = 0;
  const gate = await runCriticAndBoundedRevisionGate(
    {
      stage1Script: badScript,
      targetDurationSec: 28,
      adaptFormatId: 'storytelling_minidoc',
      formatInputs: { storyMode: 'narrated_minidoc' },
      deliverableType: 'hybrid_storyboard',
      applySurgicalRevisionToScript: (raw, base) =>
        applySurgicalRevisionToScript(raw, base, 28, {
          adaptFormatId: 'storytelling_minidoc',
          formatInputs: { storyMode: 'narrated_minidoc' },
        }),
    },
    {
      callCriticAiFn: async () => {
        criticCallCount += 1;
        return {
          inMediasResHook: criticCallCount === 1 ? 22 : 24,
          narrativeArcAndTwist: 23,
          visualProofAndSceneSync: 18,
          humanVoiceAndAntiCliche: 14,
          violations: [],
        };
      },
      callReviseAiFn: async () => ({
        beats: [
          {
            index: 1,
            label: '01 — In Medias Res',
            spokenText:
              'Eleven forty at night, video forty-two sat at four hundred views, and I had a ten-hour shift at six.',
            cameraAndFraming: 'Tight 35mm push-in on phone analytics receipt',
            actionAndLighting: 'Dim blue screen light across kitchen table',
            audioOrCutCue: 'Subway hum drops into room tone',
            onScreenText: 'VIDEO #42 · 412 VIEWS',
          },
          {
            index: 2,
            label: '02 — Turning Point',
            spokenText:
              'I stripped the edit to one real take before work and showed the raw analytics screen right on camera.',
            cameraAndFraming: 'Macro shot of 90K views chart',
            actionAndLighting: 'Crisp monitor glow',
            audioOrCutCue: 'Subtle riser into pause',
            onScreenText: '90K VIEWS',
          },
          {
            index: 3,
            label: '03 — Takeaway',
            spokenText:
              'Constraints forced honesty, and honesty beat every polished template I tried to copy that year.',
            cameraAndFraming: 'Wide 35mm doorway frame',
            actionAndLighting: 'Cool morning daylight',
            audioOrCutCue: 'Door latch click',
            onScreenText: 'HONEST SYSTEMS',
          },
        ],
      }),
    }
  );

  assert.equal(gate.qualityAudit.revised, true);
  assert.ok(gate.qualityAudit.initialScore <= 68);
  assert.ok(gate.qualityAudit.finalScore >= 85);
  assert.match(gate.finalScript.timeline[0].spokenScript || '', /Eleven forty at night/i);
});

// -----------------------------------------------------------------------------
// 3. tutorial_breakdown silent_text_demo vs step_by_step_vo + generic intro guard
// -----------------------------------------------------------------------------

test('tutorial_breakdown silent_text_demo routes to silent Shot List with empty spokenScript and preserves visual timings', async () => {
  const result = await generateExpressAdaptedScript(
    {
      userId: 'user-c3',
      profileId: 'default',
      topic: 'How to color grade warm film halation in DaVinci Resolve',
      optionalProof: 'CST -> Halation 0.35 -> 35mm Grain',
      targetDurationSec: 22,
      deliveryFormat: 'Silent Visual Demo + Callout Labels',
      adaptFormatId: 'tutorial_breakdown',
      formatInputs: {
        primaryInput: 'How to color grade warm film halation in DaVinci Resolve',
        secondaryInput: 'CST -> Halation 0.35 -> 35mm Grain',
        tutorialMode: 'silent_text_demo',
      },
      referenceReel: {
        shortcode: 'TUT_SILENT',
        creatorHandle: 'resolve_pro',
        caption: '3-node glow',
        transcript: '',
        durationSec: 22,
      },
    },
    {
      buildBrainContextFn: async () => makeTestBrainCtx(),
      lookupReferenceSignalsFn: async () => makeSignals({ shortcode: 'TUT_SILENT', durationSec: 22 }),
      compileStructureContractFn: mockCompileContract,
      callStructuredAiFn: async () => makeTutorialSilentAiPayload(),
      criticDeps: {
        callCriticAiFn: async () => ({
          resultFirstHook: 24,
          stepClarityAndSequencing: 23,
          visualDemonstrationSync: 19,
          onScreenCalloutUtility: 14,
          pacingAndModeCompliance: 14,
          violations: [],
        }),
      },
    }
  );

  assert.equal(result.script.format, 'cinematic_shot_list');
  assert.equal(result.script.productionFormat, 'text_over_broll');
  assert.equal(result.script.timeline.length, 4);
  for (const beat of result.script.timeline) {
    assert.equal(beat.spokenScript, '', 'Silent tutorial mode must keep spokenScript empty');
    assert.ok((beat.onScreenText || '').trim().length > 0, 'Silent tutorial must have callout badges');
    assert.ok((beat.timeSegment || '').includes('–'), 'Visual cut timings must be allocated');
  }
  assert.ok(result.script.qualityAudit && result.script.qualityAudit.finalScore >= 90);
});

test('tutorial_breakdown Critic deterministically catches generic intros ("Hey guys, today...") and silent-mode spokenScript leakage', async () => {
  const genericIntroTimeline = [
    {
      section: '01 — Intro',
      spokenScript: "Hey guys, today I'm going to show you how to color grade film glow in Resolve.",
      cameraAndFraming: 'Screen recording of Resolve',
      actionAndLighting: 'Bright monitor view',
      onScreenText: 'RESOLVE TUTORIAL',
    },
    {
      section: '02 — Step 1',
      spokenScript: 'Drop CST on node one and select DaVinci Wide Gamut.',
      cameraAndFraming: 'Zoom on node panel',
      actionAndLighting: 'Clean screen cursor',
      onScreenText: 'STEP 1: CST',
    },
  ];
  const detIntro = runDeterministicTutorialBreakdownCriticChecks({
    timeline: genericIntroTimeline,
    tutorialMode: 'step_by_step_vo',
  });
  assert.ok(
    detIntro.some((v) => v.code === 'TUTORIAL_GENERIC_INTRO_FORBIDDEN' && v.severity === 'high')
  );

  const gradedIntro = await gradeScriptAgainstContract(
    {
      script: { title: 'Resolve Glow', timeline: genericIntroTimeline },
      targetDurationSec: 15,
      adaptFormatId: 'tutorial_breakdown',
      formatInputs: { tutorialMode: 'step_by_step_vo' },
      deliverableType: 'hybrid_storyboard',
    },
    {
      callCriticAiFn: async () => ({
        resultFirstHook: 24,
        stepClarityAndSequencing: 23,
        visualDemonstrationSync: 18,
        onScreenCalloutUtility: 14,
        pacingAndModeCompliance: 14,
        violations: [],
      }),
    }
  );
  assert.equal(gradedIntro.passed, false);
  assert.ok((gradedIntro.formatRubricBreakdown?.resultFirstHook ?? 99) <= 10);
  assert.ok(gradedIntro.score <= 68);

  const leakySilentChecks = runDeterministicTutorialBreakdownCriticChecks({
    timeline: [
      {
        section: '01 — Result',
        spokenScript: 'This should not be spoken in silent demo mode.',
        cameraAndFraming: 'Split wipe',
        actionAndLighting: 'Before/after glow',
        onScreenText: 'RESULT',
      },
    ],
    tutorialMode: 'silent_text_demo',
  });
  assert.ok(
    leakySilentChecks.some(
      (v) => v.code === 'SPOKEN_SCRIPT_FORBIDDEN_IN_SILENT_MODE' && v.severity === 'high'
    )
  );
});

// -----------------------------------------------------------------------------
// 4. listicle_tips Promised-vs-Delivered Count Validator + Dead Filler Guard + Modes
// -----------------------------------------------------------------------------

test('listicle_tips Promised-vs-Delivered Count Validator catches count mismatches AND passes exact counts', async () => {
  const mismatchTimeline = [
    {
      section: '01 — Hook',
      spokenScript: '3 lighting mistakes ruining your desk videos right now.',
      cameraAndFraming: 'Desk wide shot',
      actionAndLighting: 'Overhead glare on',
      onScreenText: '3 LIGHTING MISTAKES',
    },
    {
      section: '02 — #1 Overhead Glare',
      spokenScript: 'Number one: turn off the overhead ceiling light.',
      cameraAndFraming: 'Hand flips wall switch',
      actionAndLighting: 'Frame cleans up immediately',
      onScreenText: '#1 CEILING LIGHT OFF',
    },
    {
      section: '03 — #2 Mixed Kelvin',
      spokenScript: 'Number two: match your desk lamp to daylight.',
      cameraAndFraming: 'Close-up dial twist',
      actionAndLighting: 'Skin tones snap warm',
      onScreenText: '#2 MATCH KELVIN',
    },
  ];

  assert.equal(extractPromisedListicleCount(mismatchTimeline[0]), 3);
  assert.equal(countDeliveredListicleItems(mismatchTimeline), 2);

  const detMismatch = runDeterministicListicleTipsCriticChecks({
    timeline: mismatchTimeline,
    listMode: 'rapid_spoken_broll',
  });
  assert.ok(
    detMismatch.some((v) => v.code === 'LISTICLE_COUNT_MISMATCH' && v.severity === 'high'),
    'Expected LISTICLE_COUNT_MISMATCH when Beat 1 promises 3 items and only 2 are delivered'
  );

  const gradedMismatch = await gradeScriptAgainstContract(
    {
      script: { title: '3 Lighting Mistakes', timeline: mismatchTimeline },
      targetDurationSec: 18,
      adaptFormatId: 'listicle_tips',
      formatInputs: { listMode: 'rapid_spoken_broll' },
      deliverableType: 'hybrid_storyboard',
    },
    {
      callCriticAiFn: async () => ({
        quantifiedHookPromise: 24,
        itemCountAndEscalation: 24,
        patternInterruptAndOnScreenBadges: 19,
        concisenessAndAntiFluff: 14,
        pacingAndModeCompliance: 14,
        violations: [],
      }),
    }
  );
  assert.equal(gradedMismatch.passed, false);
  assert.ok((gradedMismatch.formatRubricBreakdown?.itemCountAndEscalation ?? 99) <= 8);
  assert.ok(gradedMismatch.score <= 68);

  // Dead filler phrase check ("without further ado" / "moving on to number")
  const fillerTimeline = [
    ...mismatchTimeline,
    {
      section: '04 — #3 Flat Key',
      spokenScript:
        'Without further ado, moving on to number three: pull your key light forty-five degrees right.',
      cameraAndFraming: 'Softbox roll',
      actionAndLighting: 'Sculpted cheek shadow',
      onScreenText: '#3 45-DEGREE KEY',
    },
  ];
  assert.equal(countDeliveredListicleItems(fillerTimeline), 3);
  const detFiller = runDeterministicListicleTipsCriticChecks({
    timeline: fillerTimeline,
    listMode: 'rapid_spoken_broll',
  });
  assert.equal(
    detFiller.some((v) => v.code === 'LISTICLE_COUNT_MISMATCH'),
    false,
    'Exact 3-of-3 count should not flag LISTICLE_COUNT_MISMATCH'
  );
  assert.ok(
    detFiller.some((v) => v.code === 'LISTICLE_FILLER_PHRASE_FORBIDDEN' && v.severity === 'high'),
    'Expected LISTICLE_FILLER_PHRASE_FORBIDDEN on dead listicle filler'
  );
});

test('listicle_tips Express Adapt runs end-to-end for rapid_spoken_broll AND text_over_visuals silent shot_list', async () => {
  const spokenResult = await generateExpressAdaptedScript(
    {
      userId: 'user-c3',
      profileId: 'default',
      topic: '3 lighting mistakes ruining desk videos',
      optionalProof: 'Overhead glare, mixed Kelvin, flat angle',
      targetDurationSec: 24,
      deliveryFormat: 'Rapid-Fire VO + Visual Proof Cuts',
      adaptFormatId: 'listicle_tips',
      formatInputs: {
        primaryInput: '3 lighting mistakes ruining desk videos',
        secondaryInput: 'Overhead glare, mixed Kelvin, flat angle',
        listMode: 'rapid_spoken_broll',
      },
      referenceReel: {
        shortcode: 'LIST_VO',
        creatorHandle: 'lighting_fast',
        caption: '3 lighting traps',
        transcript: '',
        durationSec: 24,
      },
    },
    {
      buildBrainContextFn: async () => makeTestBrainCtx(),
      lookupReferenceSignalsFn: async () => makeSignals({ shortcode: 'LIST_VO', durationSec: 24 }),
      compileStructureContractFn: mockCompileContract,
      callStructuredAiFn: async () => makeListicleSpokenAiPayload(),
      criticDeps: {
        callCriticAiFn: async () => ({
          quantifiedHookPromise: 24,
          itemCountAndEscalation: 24,
          patternInterruptAndOnScreenBadges: 19,
          concisenessAndAntiFluff: 14,
          pacingAndModeCompliance: 14,
          violations: [],
        }),
      },
    }
  );

  assert.equal(spokenResult.script.format, 'voiceover_broll');
  assert.equal(spokenResult.script.productionFormat, 'voiceover_broll');
  assert.equal(spokenResult.script.creativeBrief?.adaptFormatId, 'listicle_tips');
  assert.ok(spokenResult.script.qualityAudit && spokenResult.script.qualityAudit.finalScore >= 85);

  const silentPayload = {
    ...makeListicleSpokenAiPayload(),
    beats: (makeListicleSpokenAiPayload().beats as Array<Record<string, unknown>>).map((b) => ({
      ...b,
      spokenText: '',
    })),
  };
  const silentValidation = validateDeepFormatOutput({
    adaptFormatId: 'listicle_tips',
    formatInputs: { listMode: 'text_over_visuals' },
    script: silentPayload,
  });
  assert.equal(silentValidation.valid, true);

  const silentResult = await generateExpressAdaptedScript(
    {
      userId: 'user-c3',
      profileId: 'default',
      topic: '3 lighting mistakes ruining desk videos',
      targetDurationSec: 20,
      deliveryFormat: 'Text-Only Visual Showcase',
      adaptFormatId: 'listicle_tips',
      formatInputs: {
        primaryInput: '3 lighting mistakes ruining desk videos',
        listMode: 'text_over_visuals',
      },
      referenceReel: {
        shortcode: 'LIST_SILENT',
        creatorHandle: 'lighting_fast',
        caption: '3 visual lighting traps',
        transcript: '',
        durationSec: 20,
      },
    },
    {
      buildBrainContextFn: async () => makeTestBrainCtx(),
      lookupReferenceSignalsFn: async () =>
        makeSignals({ shortcode: 'LIST_SILENT', durationSec: 20 }),
      compileStructureContractFn: mockCompileContract,
      callStructuredAiFn: async () => silentPayload,
      criticDeps: {
        callCriticAiFn: async () => ({
          quantifiedHookPromise: 23,
          itemCountAndEscalation: 23,
          patternInterruptAndOnScreenBadges: 19,
          concisenessAndAntiFluff: 14,
          pacingAndModeCompliance: 14,
          violations: [],
        }),
      },
    }
  );

  assert.equal(silentResult.script.format, 'cinematic_shot_list');
  assert.equal(silentResult.script.productionFormat, 'text_over_broll');
  for (const beat of silentResult.script.timeline) {
    assert.equal(beat.spokenScript, '', 'text_over_visuals listicle must keep spokenScript empty');
  }
});

// -----------------------------------------------------------------------------
// 5. Locked format regression guard (Sprint B, C1, C2 untouched)
// -----------------------------------------------------------------------------

test('Locked formats (talking_head, cinematic_broll, voiceover_broll, before_after, pov_day_in_life) preserve exact mapShootStyleToFormats routing', () => {
  assert.deepEqual(mapShootStyleToFormats('Talking Head + B-Roll', { adaptFormatId: 'talking_head' }), {
    format: 'talking_head',
    productionFormat: 'talking_head',
  });
  assert.deepEqual(
    mapShootStyleToFormats('', { adaptFormatId: 'cinematic_broll', audioMode: 'music_sfx' }),
    { format: 'cinematic_shot_list', productionFormat: 'cinematic_visual' }
  );
  assert.deepEqual(
    mapShootStyleToFormats('', { adaptFormatId: 'voiceover_broll' }),
    { format: 'voiceover_broll', productionFormat: 'voiceover_broll' }
  );
  assert.deepEqual(
    mapShootStyleToFormats('', {
      adaptFormatId: 'before_after',
      formatInputs: { revealMode: 'visual_reveal' },
    }),
    { format: 'cinematic_shot_list', productionFormat: 'text_over_broll' }
  );
  assert.deepEqual(
    mapShootStyleToFormats('', {
      adaptFormatId: 'pov_day_in_life',
      formatInputs: { povStyle: 'candid_vo' },
    }),
    { format: 'hybrid', productionFormat: 'voiceover_broll' }
  );
});
