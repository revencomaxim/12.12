import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import {
  createGenerateFromBriefRouteHandler,
  generateExpressAdaptedScript,
  mapShootStyleToFormats,
  type GeneratedBriefScript,
} from './scriptBriefService.ts';
import { gradeScriptAgainstContract } from './scriptCriticService.ts';
import {
  allocateVisualCutTimestamps,
  runDeterministicShotListCriticChecks,
  validateCinematicShotListOutput,
} from './formatAdaptRegistry.ts';
import {
  MULTIMODAL_REEL_ANALYSIS_VERSION,
  type ReelAiBreakdown,
} from '../src/types/reelsFeed.ts';
import type { CreatorBrainContext } from './creatorBrain.ts';

function makeEmptySignals(overrides: {
  shortcode?: string;
  videoUrl?: string | null;
  durationSec?: number | null;
  caption?: string;
  transcript?: string;
  aiBreakdown?: ReelAiBreakdown | null;
} = {}) {
  return {
    shortcode: overrides.shortcode ?? 'TEST_SC',
    reelId: 'reel-test-1',
    creatorHandle: 'test_creator',
    caption: overrides.caption ?? '',
    transcript: overrides.transcript ?? '',
    viralPatternMechanics: {} as Record<string, unknown>,
    views: 50000,
    likes: 4000,
    comments: 120,
    outlierScore: 3.4,
    outlierMultiplier: 3.4,
    title: 'Test Reel',
    hasDissection: false,
    durationSec: overrides.durationSec ?? 16,
    videoUrl: overrides.videoUrl ?? undefined,
    aiBreakdown: overrides.aiBreakdown ?? null,
    deepAnalysis: null,
    source: 'payload' as const,
  };
}

function makeTestBrainCtx(): CreatorBrainContext {
  return {
    userId: 'user-c1-test',
    profileId: 'default',
    taskType: 'script_studio',
    playbookStatus: 'none',
    dna: {
      brandName: 'Alex Vance Films',
      handle: 'alexvance',
      creatorName: 'Alex Vance',
      primaryNiche: 'Urban Street Cinematography',
      secondaryNiches: [],
      nicheAllocationMode: 'primary_only',
      subNiches: ['Night Street Film', 'Color Grading', 'Lens Craft'],
      contentPillars: ['Night Street Film', 'Color Grading', 'Lens Craft'],
      toneOfVoice: 'Grounded, atmospheric, understated',
      toneAndEnergy: 'Grounded, atmospheric, understated',
      gearFormat:
        'Sony FX3, 24mm f/1.4 GM, DJI RS4 Mini gimbal, Black Pro-Mist 1/4, DaVinci Resolve',
      nle: 'DaVinci Resolve',
      visualVibe: 'Moody wet neon and warm tungsten',
      contentOutputLanguage: 'English',
      wpm: 150,
      publishingFrequency: '3x/week',
      filmingSlots: [],
      creatorMemoryRules: [],
      dislikedFormats: [],
      dislikedStyles: [],
      dislikedArchetypes: [],
      favoriteFormats: [],
      favoriteStyles: [],
      favoriteArchetypes: [],
      targetAudience: 'Filmmakers and visual storytellers',
      uniqueEdge: 'Natural practical lighting at night with zero artificial setups',
      tabooWords: ['game-changer', 'unlock your potential'],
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

const mockCompileStructureContract = async () => ({
  structureContract: {
    contractId: 'test-contract-c1',
    sourceType: 'vault_reel' as const,
    structureArchetype: 'story_arc',
    structureName: 'Atmospheric Sequence',
    archetypeLabel: 'Atmospheric Sequence',
    premiseRule: 'Lead with an arresting visual frame and maintain tight rhythm.',
    premisePromptQuestion: 'What scene are you filming?',
    premisePlaceholder: 'Rainy street walk',
    beat1HookRule: 'Open with immediate motion and lighting contrast.',
    transitionStyle: 'Cut on motion and beat drops.',
    beatPlan: [
      {
        index: 1,
        label: 'Hook',
        timeRange: '0:00–0:04',
        structuralJob: 'Immediate opening',
        transitionToNext: 'Cut directly into proof',
        forbiddenDrift: 'No throat clearing',
        targetWordShare: 0.25,
      },
      {
        index: 2,
        label: 'Proof',
        timeRange: '0:04–0:14',
        structuralJob: 'Core escalation',
        transitionToNext: 'Bridge cleanly into payoff',
        forbiddenDrift: 'No generic filler',
        targetWordShare: 0.5,
      },
      {
        index: 3,
        label: 'Payoff',
        timeRange: '0:14–0:20',
        structuralJob: 'Clean landing',
        transitionToNext: 'End clean',
        forbiddenDrift: 'No fake sign-off',
        targetWordShare: 0.25,
      },
    ],
    requiredSlots: [],
  },
  cached: false,
  usedFallback: false,
  latencyMs: 5,
});

function makeSilentCinematicAiPayload(): Record<string, unknown> {
  return {
    title: 'Midnight Ramen Alley in Shinjuku',
    episodeGoal: 'Capture a moody 16-second rainy alley sequence with tactile neon reflections.',
    activeOnScreenHook: 'Shinjuku Rain at 2AM',
    hookAlternatives: [
      'Low-angle puddle glide under lantern steam',
      'Macro raindrops on vinyl umbrella edge',
      'Crosswalk speed-ramp through taxi flares',
    ],
    studioSetup: {
      framingLighting: 'Sony FX3 + 24mm f/1.4 GM + Black Pro-Mist 1/4 + RS4 Mini gimbal, practical neon & tungsten.',
      bRollNeeded: 'Wet asphalt reflections, rising ramen steam, umbrella droplets, ambient rain room tone.',
    },
    socialCaption: 'Late rain in Shinjuku. FX3 + 24mm f/1.4 + BPM 1/4.',
    beats: [
      {
        label: 'Shot 01 — Neon Puddle Establisher',
        timeSegment: '0:00–0:02.5',
        targetDurationSeconds: 2.5,
        cameraAndFraming: 'Low-angle 24mm f/1.4 gimbal glide 15cm above wet alley pavement',
        actionAndLighting:
          'Steam rises from ramen curtain as warm amber lantern light reflects in puddles',
        visualDirection: 'Low-angle 24mm gimbal glide over neon puddle reflection',
        audioOrCutCue: 'Ambient rain hiss + distant train hum; hard cut on first bass pulse',
        onScreenText: '',
        spokenText: '',
        notesOrDeliverable:
          'Sony FX3 4K 60fps · 1/120 shutter · Black Pro-Mist 1/4 for lantern halation',
        deliveryNote: 'Fast 2.5s visual hook — open immediately in motion',
      },
      {
        label: 'Shot 02 — Macro Raindrop Texture',
        timeSegment: '0:02.5–0:04.5',
        targetDurationSeconds: 2.0,
        cameraAndFraming: 'Tight macro close-up handheld slight micro-drift at f/1.4 shallow DOF',
        actionAndLighting:
          'Raindrops hit a vinyl umbrella edge backlit by cyan vending machine glow',
        visualDirection: 'Tight macro raindrops on umbrella edge with cyan backlight',
        audioOrCutCue: 'Crisp raindrop foley swell + whip-pan sound cue into next beat',
        onScreenText: '',
        spokenText: '',
        notesOrDeliverable: 'ISO 12800 dual-base on FX3 · rack focus from droplets to neon bokeh',
        deliveryNote: 'Tight 2s texture contrast cut',
      },
      {
        label: 'Shot 03 — Alley Silhouette Push-In',
        timeSegment: '0:04.5–0:07.5',
        targetDurationSeconds: 3.0,
        cameraAndFraming: 'Medium-wide RS4 Mini gimbal slow push-in centered down narrow alley',
        actionAndLighting:
          'Single figure walks away under glowing red lanterns with wet-street rim light',
        visualDirection: 'Centered gimbal push-in following silhouette down lantern alley',
        audioOrCutCue: 'Lo-fi snare enters cleanly on step two; match cut on umbrella lift',
        onScreenText: '',
        spokenText: '',
        notesOrDeliverable: '24fps natural motion blur · keep horizon dead level in RS4 pan-follow',
        deliveryNote: '3s breathing hold to anchor spatial mood',
      },
      {
        label: 'Shot 04 — Ramen Steam Detail',
        timeSegment: '0:07.5–0:10.0',
        targetDurationSeconds: 2.5,
        cameraAndFraming: 'Close-up 24mm handheld slow arc left-to-right past counter glass',
        actionAndLighting:
          'Thick steam curls past fogged window with warm tungsten practical key',
        visualDirection: 'Close-up handheld arc across fogged ramen window steam',
        audioOrCutCue: 'Sizzle + ceramic clink layered softly under low-pass synth chord',
        onScreenText: '',
        spokenText: '',
        notesOrDeliverable: 'Expose for highlights (-0.7 EV) to protect steam texture in S-Log3',
        deliveryNote: 'Warm color temperature shift from cyan alley',
      },
      {
        label: 'Shot 05 — Speed-Ramp Crossing',
        timeSegment: '0:10.0–0:13.0',
        targetDurationSeconds: 3.0,
        cameraAndFraming: 'Wide dynamic gimbal orbit speeding up across crosswalk reflections',
        actionAndLighting:
          'Taxi headlights flare across wet asphalt in warm orange and cool teal',
        visualDirection: 'Wide gimbal orbit speed-ramp across wet crosswalk headlights',
        audioOrCutCue: 'Sub riser into beat drop + whoosh transition on taxi pass',
        onScreenText: '',
        spokenText: '',
        notesOrDeliverable: 'Shoot 60fps -> speed ramp 250% in DaVinci Resolve with optical flow',
        deliveryNote: 'Peak kinetic momentum cut',
      },
      {
        label: 'Shot 06 — Quiet Wide Loop Out',
        timeSegment: '0:13.0–0:16.0',
        targetDurationSeconds: 3.0,
        cameraAndFraming: 'Static tripod-steady wide frame tilted slightly down into puddle reflection',
        actionAndLighting: 'Neon signs shimmer softly in still rain puddle as alley empties out',
        visualDirection: 'Static wide puddle reflection matching opening composition for loop',
        audioOrCutCue: 'Music strips back to solo rain hiss for seamless loop to Shot 01',
        onScreenText: '',
        spokenText: '',
        notesOrDeliverable:
          'Match framing angle to Shot 01 for clean visual loop; warm teal/amber grade',
        deliveryNote: '3s calm exhale to complete loop',
      },
    ],
  };
}

test('mapShootStyleToFormats maps cinematic_broll across all 3 audio modes and leaves talking_head untouched', () => {
  assert.deepEqual(
    mapShootStyleToFormats('Handheld / Gimbal Cinematic', {
      adaptFormatId: 'cinematic_broll',
      audioMode: 'music_sfx',
    }),
    { format: 'cinematic_shot_list', productionFormat: 'cinematic_visual' }
  );

  assert.deepEqual(
    mapShootStyleToFormats('Tripod Static Moody', {
      adaptFormatId: 'cinematic_broll',
      audioMode: 'minimal_text',
    }),
    { format: 'cinematic_shot_list', productionFormat: 'text_over_broll' }
  );

  assert.deepEqual(
    mapShootStyleToFormats('Fast Cut / Speed-Ramp Montage', {
      adaptFormatId: 'cinematic_broll',
      audioMode: 'short_vo',
    }),
    { format: 'cinematic_shot_list', productionFormat: 'voiceover_broll' }
  );

  // Talking head untouched
  assert.deepEqual(mapShootStyleToFormats('Talking Head + B-Roll'), {
    format: 'talking_head',
    productionFormat: 'talking_head',
  });
  assert.deepEqual(mapShootStyleToFormats('Voiceover + B-Roll'), {
    format: 'voiceover_broll',
    productionFormat: 'voiceover_broll',
  });
  assert.deepEqual(mapShootStyleToFormats('POV / Walk-and-Talk'), {
    format: 'hybrid',
    productionFormat: 'hybrid',
  });
});

test('allocateVisualCutTimestamps assigns realistic visual cut durations without spoken-word formulas', () => {
  const allocated = allocateVisualCutTimestamps(
    [
      { targetDurationSeconds: 2.5 },
      { targetDurationSeconds: 2.0 },
      { targetDurationSeconds: 3.0 },
      { targetDurationSeconds: 2.5 },
    ],
    10
  );
  assert.equal(allocated.length, 4);
  assert.equal(allocated[0].timeSegment, '0:00–0:02.5');
  assert.equal(allocated[1].timeSegment, '0:02.5–0:04.5');
  assert.equal(allocated[2].timeSegment, '0:04.5–0:07.5');
  assert.equal(allocated[3].timeSegment, '0:07.5–0:10');
});

test('generateExpressAdaptedScript (cinematic_broll + music_sfx) hydrates R2 multimodal breakdown, generates Shot List with empty spokenScript, and uses Visual Critic', async () => {
  let hydrateCalls = 0;
  let capturedStage1Prompt = '';
  let capturedCriticPrompt = '';

  const result = await generateExpressAdaptedScript(
    {
      userId: 'user-c1-test',
      profileId: 'default',
      adaptFormatId: 'cinematic_broll',
      formatInputs: {
        sceneSubjectLocation: 'Midnight ramen alley in Shinjuku after rain',
        moodOrStoryBeat: 'Quiet urban warmth cutting through cold rain',
        audioMode: 'music_sfx',
      },
      referenceReel: {
        shortcode: 'SHINJUKU_01',
        creatorHandle: 'tokyo_frames',
        caption: 'Midnight rain aesthetics',
        transcript: '',
        durationSec: 16,
        videoUrl: 'https://r2.example.com/shinjuku_01.mp4',
      },
      topic: 'Midnight ramen alley in Shinjuku after rain',
      optionalProof: 'Quiet urban warmth cutting through cold rain',
      targetDurationSec: 16,
      deliveryFormat: 'Handheld / Gimbal Cinematic',
    },
    {
      buildBrainContextFn: async () => makeTestBrainCtx(),
      compileStructureContractFn: mockCompileStructureContract,
      lookupReferenceSignalsFn: async () =>
        makeEmptySignals({
          shortcode: 'SHINJUKU_01',
          videoUrl: 'https://r2.example.com/shinjuku_01.mp4',
          durationSec: 16,
        }),
      hydrateMultimodalBreakdownFn: async ({ shortcode }) => {
        hydrateCalls += 1;
        assert.equal(shortcode, 'SHINJUKU_01');
        return {
          analysisVersion: MULTIMODAL_REEL_ANALYSIS_VERSION,
          hasVisualFrames: true,
          detectedFormat: 'cinematic_broll',
          whyItOutperformed: 'Immediate visual texture hook and seamless opening-to-ending puddle loop',
          hookMechanics: 'Opens low on puddle reflection with instant camera glide',
          storyStructure: 'Establish -> Macro Texture -> Silhouette Push -> Detail -> Speed Ramp -> Loop',
          pacingAndRetentionBeats: ['0-2.5s neon puddle glide', '2.5-4.5s macro raindrops'],
          visualLightingEditingStyle: 'High-contrast wet-asphalt amber & cyan practical lighting',
          reusableTakeaway: 'Lead with wet reflective foreground movement and alternate wide/macro framing',
          visualBlueprint: {
            shotCountEst: 6,
            dominantFraming: 'Low-angle wide establishers alternating with tight macro detail shots',
            cameraMotionStyle: 'Slow gimbal push-ins mixed with handheld macro drift',
            lightingAndColorMood: 'High-contrast wet-asphalt amber & cyan practical lighting',
            cutCadenceSec: 2.5,
            onScreenTextStyle: 'No on-screen text; pure music + ambient SFX',
            audioStyle: 'music_sfx',
          },
        };
      },
      callStructuredAiFn: async ({ prompt }) => {
        capturedStage1Prompt = prompt;
        return makeSilentCinematicAiPayload();
      },
      criticDeps: {
        callCriticAiFn: async ({ prompt }) => {
          capturedCriticPrompt = prompt;
          return {
            openingVisualHook: 23,
            shotVarietyAndRhythm: 23,
            dnaGearAndShootability: 19,
            transitionAndAudioSync: 13,
            lightingAndMoodCoherence: 13,
            violations: [],
          };
        },
      },
    }
  );

  assert.equal(hydrateCalls, 1, 'Expected inline R2 multimodal hydration to run once');
  assert.equal(result.analysisDepth, 'full_multimodal');
  assert.match(capturedStage1Prompt, /CINEMATIC B-ROLL SHOT LIST/);
  assert.match(capturedStage1Prompt, /Sony FX3/);
  assert.match(capturedStage1Prompt, /wet-asphalt amber/i);
  assert.match(capturedCriticPrompt, /VISUAL SHOT LIST CRITIC|RUBRIC/i);

  assert.equal(result.script.format, 'cinematic_shot_list');
  assert.equal(result.script.productionFormat, 'cinematic_visual');
  assert.equal(result.script.timeline.length, 6);
  for (const shot of result.script.timeline) {
    assert.equal(shot.spokenScript, '', `Silent mode shot "${shot.section}" must have empty spokenScript`);
    assert.ok((shot.cameraAndFraming || '').length > 10);
    assert.ok((shot.actionAndLighting || '').length > 10);
    assert.ok((shot.audioOrCutCue || '').length > 5);
    assert.ok((shot.notesOrDeliverable || '').length > 5);
  }
  assert.equal(result.script.timeline[0].timeSegment, '0:00–0:02.5');
  assert.equal(result.script.qualityAudit?.finalScore, 91);
  assert.equal(result.script.qualityAudit?.visualBreakdown?.openingVisualHook, 23);
  assert.equal(result.script.qualityAudit?.visualBreakdown?.dnaGearAndShootability, 19);
});

test('cinematic_broll supports minimal_text and short_vo modes cleanly', async () => {
  // 1. minimal_text mode -> text_over_broll, empty spokenScript, populated onScreenText
  const minimalTextResult = await generateExpressAdaptedScript(
    {
      userId: 'user-c1-text',
      profileId: 'default',
      adaptFormatId: 'cinematic_broll',
      formatInputs: {
        sceneSubjectLocation: 'Morning espresso bar opening at 6am',
        moodOrStoryBeat: 'Calm before the morning rush',
        audioMode: 'minimal_text',
      },
      referenceReel: {
        shortcode: 'ESPRESSO_TEXT',
        creatorHandle: 'barista_cine',
        caption: '6am ritual',
        transcript: '',
        durationSec: 15,
      },
      topic: 'Morning espresso bar opening at 6am',
      targetDurationSec: 15,
    },
    {
      buildBrainContextFn: async () => makeTestBrainCtx(),
      compileStructureContractFn: mockCompileStructureContract,
      lookupReferenceSignalsFn: async () => makeEmptySignals({ shortcode: 'ESPRESSO_TEXT', durationSec: 15 }),
      callStructuredAiFn: async () => {
        const base = makeSilentCinematicAiPayload();
        const shots = (base.beats as Array<Record<string, unknown>>).slice(0, 4).map((s, idx) => ({
          ...s,
          onScreenText: idx === 0 ? '6:00 AM' : idx === 2 ? 'Before the doors open.' : '',
          spokenText: '',
        }));
        return { ...base, beats: shots };
      },
      criticDeps: {
        callCriticAiFn: async () => ({
          openingVisualHook: 22,
          shotVarietyAndRhythm: 22,
          dnaGearAndShootability: 18,
          transitionAndAudioSync: 13,
          lightingAndMoodCoherence: 13,
          violations: [],
        }),
      },
    }
  );
  assert.equal(minimalTextResult.script.format, 'cinematic_shot_list');
  assert.equal(minimalTextResult.script.productionFormat, 'text_over_broll');
  assert.equal(minimalTextResult.script.timeline[0].onScreenText, '6:00 AM');
  assert.equal(minimalTextResult.script.timeline[0].spokenScript, '');

  // 2. short_vo mode -> voiceover_broll, sparse voiceover lines preserved
  const shortVoResult = await generateExpressAdaptedScript(
    {
      userId: 'user-c1-vo',
      profileId: 'default',
      adaptFormatId: 'cinematic_broll',
      formatInputs: {
        sceneSubjectLocation: 'Golden hour coastal highway drive',
        moodOrStoryBeat: 'Leaving burnout behind',
        audioMode: 'short_vo',
      },
      referenceReel: {
        shortcode: 'COAST_VO',
        creatorHandle: 'road_films',
        caption: 'Drive until the noise stops',
        transcript: 'Sometimes the quietest miles fix the loudest week.',
        durationSec: 15,
      },
      topic: 'Golden hour coastal highway drive',
      targetDurationSec: 15,
    },
    {
      buildBrainContextFn: async () => makeTestBrainCtx(),
      compileStructureContractFn: mockCompileStructureContract,
      lookupReferenceSignalsFn: async () => makeEmptySignals({ shortcode: 'COAST_VO', durationSec: 15 }),
      callStructuredAiFn: async () => {
        const base = makeSilentCinematicAiPayload();
        const shots = (base.beats as Array<Record<string, unknown>>).slice(0, 4).map((s, idx) => ({
          ...s,
          spokenText:
            idx === 0
              ? 'Sometimes the quietest miles fix the loudest week.'
              : idx === 3
                ? 'Keep driving until your shoulders drop.'
                : '',
        }));
        return { ...base, beats: shots };
      },
      criticDeps: {
        callCriticAiFn: async () => ({
          openingVisualHook: 22,
          shotVarietyAndRhythm: 22,
          dnaGearAndShootability: 18,
          transitionAndAudioSync: 14,
          lightingAndMoodCoherence: 13,
          violations: [],
        }),
      },
    }
  );
  assert.equal(shortVoResult.script.format, 'cinematic_shot_list');
  assert.equal(shortVoResult.script.productionFormat, 'voiceover_broll');
  assert.equal(
    shortVoResult.script.timeline[0].spokenScript,
    'Sometimes the quietest miles fix the loudest week.'
  );
});

test('Visual Shot List Critic hard-fails non-empty spokenScript in music_sfx mode', async () => {
  const dirtyScript = {
    title: 'Night Alley Sequence',
    episodeGoal: 'Moody alley sequence',
    socialCaption: 'Late night walk.',
    studioSetup: {
      framingAndLighting: 'FX3 24mm practical neon',
      bRollNeeded: 'Wet pavement reflections',
    },
    timeline: [
      {
        id: 'beat-1',
        timeSegment: '0:00–0:03',
        targetDurationSeconds: 3,
        section: 'Shot 01 — Opening Wide',
        cameraAndFraming: 'Wide gimbal push-in at 24mm low angle',
        actionAndLighting: 'Wet neon street reflections under amber lantern glow',
        visualCue: 'Wide gimbal push-in over wet street',
        audioOrCutCue: 'Rain ambience + bass drop cut',
        onScreenText: '',
        spokenScript: 'Hey guys welcome back to another crazy cinematic vlog!',
        notesOrDeliverable: 'FX3 60fps slow-mo',
      },
      {
        id: 'beat-2',
        timeSegment: '0:03–0:06',
        targetDurationSeconds: 3,
        section: 'Shot 02 — Macro Detail',
        cameraAndFraming: 'Tight macro close-up handheld micro-drift',
        actionAndLighting: 'Raindrops hit umbrella backlit by cyan sign',
        visualCue: 'Tight macro raindrops',
        audioOrCutCue: 'Whip pan into next cut',
        onScreenText: '',
        spokenScript: '',
        notesOrDeliverable: 'Rack focus at f/1.4',
      },
      {
        id: 'beat-3',
        timeSegment: '0:06–0:10',
        targetDurationSeconds: 4,
        section: 'Shot 03 — Loop Out',
        cameraAndFraming: 'Static wide frame tilted down at neon puddle',
        actionAndLighting: 'Steam drifts softly across dark alley',
        visualCue: 'Static wide puddle loop',
        audioOrCutCue: 'Fade music to rain hiss',
        onScreenText: '',
        spokenScript: '',
        notesOrDeliverable: 'Match opening angle',
      },
    ],
  };

  // Validate deterministic helpers directly
  const valCheck = validateCinematicShotListOutput({
    script: dirtyScript as unknown as Record<string, unknown>,
    audioMode: 'music_sfx',
  });
  assert.equal(valCheck.valid, false);
  assert.ok(valCheck.violations.some((e) => e.includes('non-empty spokenScript')));

  const detViolations = runDeterministicShotListCriticChecks({
    timeline: dirtyScript.timeline,
    audioMode: 'music_sfx',
  });
  assert.ok(detViolations.some((v) => v.code === 'SPOKEN_SCRIPT_FORBIDDEN_IN_SILENT_MODE'));

  // Verify format-aware Critic router grades dirty shot list as failed with SPOKEN_SCRIPT_FORBIDDEN_IN_SILENT_MODE
  const graded = await gradeScriptAgainstContract(
    {
      script: dirtyScript,
      targetDurationSec: 10,
      deliverableType: 'shot_list',
      audioMode: 'music_sfx',
      creatorNiche: 'Urban Street Cinematography',
    },
    {
      callCriticAiFn: async () => ({
        openingVisualHook: 21,
        shotVarietyAndRhythm: 22,
        dnaGearAndShootability: 17,
        transitionAndAudioSync: 13,
        lightingAndMoodCoherence: 13,
        violations: [],
      }),
    }
  );
  assert.equal(graded.passed, false);
  assert.ok(
    graded.violations.some((v) => v.code === 'SPOKEN_SCRIPT_FORBIDDEN_IN_SILENT_MODE')
  );
});

test('talking_head Express Adapt path stays 100% untouched (skips R2 visual hydration and uses talking-head prompt + Critic)', async () => {
  let hydrateCalls = 0;
  let capturedStage1Prompt = '';
  let capturedCriticPrompt = '';

  const result = await generateExpressAdaptedScript(
    {
      userId: 'user-th-lock',
      profileId: 'default',
      adaptFormatId: 'talking_head',
      referenceReel: {
        shortcode: 'TH_REEL_01',
        creatorHandle: 'founder_talk',
        caption: 'Why I stopped posting daily',
        transcript:
          'I posted every single day for ninety days and my reach actually went down until I switched to three high-conviction videos a week and tripled my inbound leads.',
        durationSec: 20,
        videoUrl: 'https://r2.example.com/th_reel.mp4',
      },
      topic: 'Why filming 3 intentional reels a week beat daily uploads',
      optionalProof: 'My views tripled after dropping from 7 to 3 uploads',
      targetDurationSec: 20,
      deliveryFormat: 'Talking Head + B-Roll',
    },
    {
      buildBrainContextFn: async () => makeTestBrainCtx(),
      compileStructureContractFn: mockCompileStructureContract,
      lookupReferenceSignalsFn: async () =>
        makeEmptySignals({
          shortcode: 'TH_REEL_01',
          videoUrl: 'https://r2.example.com/th_reel.mp4',
          durationSec: 20,
        }),
      hydrateMultimodalBreakdownFn: async () => {
        hydrateCalls += 1;
        return null;
      },
      callStructuredAiFn: async ({ prompt }) => {
        capturedStage1Prompt = prompt;
        return {
          title: 'Why 3 Reels Beat Daily Posting',
          episodeGoal: 'Show why three intentional shoots outperform daily filler.',
          activeOnScreenHook: '3 Reels Beat Daily Posting',
          hookAlternatives: ['Alt hook 1', 'Alt hook 2'],
          studioSetup: {
            framingLighting: 'Tight chest-up talking head on 24mm',
            bRollNeeded: 'Analytics screen cutaway',
          },
          socialCaption: 'Posting less grew my channel faster.',
          beats: [
            {
              label: 'Hook',
              timeSegment: '0:00–0:04',
              spokenText:
                'Posting every day actually killed my reach until I cut my schedule in half.',
              visualDirection: 'Tight chest-up talking head on 24mm',
              deliveryNote: 'Direct eye contact, sharp pace',
              audioOrCutCue: 'Hard cut on half',
              onScreenText: '3 REELS > 7 REELS',
            },
            {
              label: 'Proof',
              timeSegment: '0:04–0:14',
              spokenText:
                'When I dropped from seven videos to three intentional shoots on my FX3, my views tripled in four weeks because every hook actually earned attention.',
              visualDirection: 'Cut to desk B-roll showing analytics',
              deliveryNote: 'Conversational, grounded',
              audioOrCutCue: 'Subtle room tone',
              onScreenText: '3x VIEWS IN 4 WEEKS',
            },
            {
              label: 'Payoff',
              timeSegment: '0:14–0:20',
              spokenText: 'Stop feeding the feed filler. Put all week into three sharper hooks.',
              visualDirection: 'Return to tight talking head',
              deliveryNote: 'Calm punchy landing',
              audioOrCutCue: 'Clean stop',
              onScreenText: '3 SHARPER HOOKS',
            },
          ],
        };
      },
      criticDeps: {
        callCriticAiFn: async ({ prompt }) => {
          capturedCriticPrompt = prompt;
          return {
            structuralFidelity: 27,
            beat1HookCraft: 23,
            voiceAuthenticity: 18,
            specificityAndProof: 14,
            pacingAndFormat: 8,
            violations: [],
          };
        },
      },
    }
  );

  assert.equal(hydrateCalls, 0, 'talking_head must NOT trigger non-talking-head inline R2 hydration');
  assert.equal(capturedStage1Prompt.includes('CINEMATIC B-ROLL SHOT LIST'), false);
  assert.equal(capturedCriticPrompt.includes('VISUAL SHOT LIST CRITIC'), false);
  assert.equal(result.script.format, 'talking_head');
  assert.equal(result.script.productionFormat, 'talking_head');
  assert.ok((result.script.timeline[0].spokenScript || '').length > 20);
  assert.equal(result.script.qualityAudit?.visualBreakdown, undefined);
});

test('POST /api/scripts/generate-from-brief route forwards adaptFormatId and formatInputs through serviceDeps', async () => {
  let capturedStage1Prompt = '';

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as unknown as { verifiedActor?: { uid: string } }).verifiedActor = {
      uid: 'route-test-user',
    };
    next();
  });
  app.post(
    '/api/scripts/generate-from-brief',
    createGenerateFromBriefRouteHandler({
      resolveBrainRequestIdentity: () => ({ userId: 'route-test-user', profileId: 'default' }),
      buildBrainDnaInputFromRequest: () => ({ primaryNiche: 'Urban Street Cinematography' }),
      formatErrorMessage: () => ({ status: 500, message: 'err' }),
      serviceDeps: {
        buildBrainContextFn: async () => makeTestBrainCtx(),
        compileStructureContractFn: mockCompileStructureContract,
        lookupReferenceSignalsFn: async () => makeEmptySignals({ shortcode: 'LAKE_01', durationSec: 15 }),
        callStructuredAiFn: async ({ prompt }) => {
          capturedStage1Prompt = prompt;
          return makeSilentCinematicAiPayload();
        },
        criticDeps: {
          callCriticAiFn: async () => ({
            openingVisualHook: 23,
            shotVarietyAndRhythm: 22,
            dnaGearAndShootability: 18,
            transitionAndAudioSync: 13,
            lightingAndMoodCoherence: 13,
            violations: [],
          }),
        },
      },
    })
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;

  try {
    const resp = await fetch(`http://127.0.0.1:${port}/api/scripts/generate-from-brief`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'express',
        profileId: 'default',
        adaptFormatId: 'cinematic_broll',
        formatInputs: {
          sceneSubjectLocation: 'Misty sunrise lake dock',
          moodOrStoryBeat: 'Stillness before dawn',
          audioMode: 'music_sfx',
        },
        referenceReel: {
          shortcode: 'LAKE_01',
          creatorHandle: 'nature_cine',
          caption: 'Morning calm',
          transcript: '',
          durationSec: 15,
        },
        topic: 'Misty sunrise lake dock',
        targetDurationSec: 15,
      }),
    });
    assert.equal(resp.status, 200);
    const json = (await resp.json()) as { ok: boolean; script: GeneratedBriefScript };
    assert.equal(json.ok, true);
    assert.equal(json.script.format, 'cinematic_shot_list');
    assert.equal(json.script.productionFormat, 'cinematic_visual');
    assert.match(capturedStage1Prompt, /Misty sunrise lake dock/);
    assert.match(capturedStage1Prompt, /Stillness before dawn/);
  } finally {
    server.close();
  }
});
