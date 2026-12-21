import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import {
  applySurgicalRevisionToScript,
  createGenerateFromBriefRouteHandler,
  generateExpressAdaptedScript,
  mapShootStyleToFormats,
  type GeneratedBriefScript,
} from './scriptBriefService.ts';
import {
  gradeScriptAgainstContract,
  runCriticAndBoundedRevisionGate,
} from './scriptCriticService.ts';
import {
  runDeterministicBeforeAfterCriticChecks,
  runDeterministicPovDayInLifeCriticChecks,
  runDeterministicVoiceoverBrollCriticChecks,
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
    shortcode: overrides.shortcode ?? 'C2_SC',
    reelId: 'reel-c2-1',
    creatorHandle: 'ref_director',
    caption: overrides.caption ?? '',
    transcript: overrides.transcript ?? '',
    viralPatternMechanics: {} as Record<string, unknown>,
    views: 92000,
    likes: 6800,
    comments: 210,
    outlierScore: 4.1,
    outlierMultiplier: 4.1,
    title: 'Reference Reel',
    hasDissection: false,
    durationSec: overrides.durationSec ?? 20,
    videoUrl: overrides.videoUrl ?? undefined,
    aiBreakdown: overrides.aiBreakdown ?? null,
    deepAnalysis: null,
    source: 'payload' as const,
  };
}

function makeTestBrainCtx(): CreatorBrainContext {
  return {
    userId: 'user-c2-test',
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
    contractId: 'contract-c2',
    sourceType: 'vault_reel' as const,
    structureArchetype: 'story_arc',
    structureName: 'Tension to Quiet Resolution',
    archetypeLabel: 'Tension to Quiet Resolution',
    premiseRule: 'Lead with tactile visual tension and resolve with grounded proof.',
    premisePromptQuestion: 'What is the core tension?',
    premisePlaceholder: 'Quiet 4AM discipline',
    beat1HookRule: 'Open mid-motion with immediate contrast.',
    transitionStyle: 'Cut cleanly on ambient audio cues.',
    beatPlan: [
      {
        index: 1,
        label: 'Opening',
        timeRange: '0:00–0:05',
        structuralJob: 'Immediate visual and emotional hook',
        transitionToNext: 'Cut into process',
        forbiddenDrift: 'No throat clearing',
        targetWordShare: 0.25,
      },
      {
        index: 2,
        label: 'Middle',
        timeRange: '0:05–0:14',
        structuralJob: 'Deepen tactile contrast',
        transitionToNext: 'Bridge to payoff',
        forbiddenDrift: 'No generic advice',
        targetWordShare: 0.5,
      },
      {
        index: 3,
        label: 'Landing',
        timeRange: '0:14–0:20',
        structuralJob: 'Grounded payoff',
        transitionToNext: 'Clean finish',
        forbiddenDrift: 'No cheesy sign-off',
        targetWordShare: 0.25,
      },
    ],
    requiredSlots: [],
  },
  cached: false,
  usedFallback: false,
  latencyMs: 4,
});

function makeVoiceoverBrollAiPayload(): Record<string, unknown> {
  return {
    title: 'Quiet 4 AM Reps Beat Loud Goals',
    episodeGoal: 'Show why building quietly in the dark outperforms announcing your ambitions.',
    activeOnScreenHook: 'STOP ANNOUNCING GOALS',
    hookAlternatives: [
      'Quiet 4 AM discipline compounds',
      'Nobody claps for the invisible month',
      'Why silence builds sharper work',
    ],
    studioSetup: {
      framingLighting: 'Sony A7S III + 35mm f/1.4 GM practical warm kitchen lamp + Shure SM7B close VO.',
      bRollNeeded: 'Kettle boil, lacing running shoes, dark sidewalk stride, desk lamp click.',
    },
    socialCaption: 'Quiet reps before sunrise. Shot on A7S III + 35mm f/1.4.',
    beats: [
      {
        label: '01 — Opening Counterpoint',
        startSec: 0,
        endSec: 5,
        spokenText: 'Every time I announced a goal out loud, my brain treated the applause like finished work.',
        cameraAndFraming: 'Close-up 35mm f/1.4 handheld slow push-in on dark ceramic mug',
        actionAndLighting: 'Steam curls off black coffee under a single warm 2700K range hood lamp',
        visualDirection: 'Close-up 35mm handheld push-in on steaming mug under warm hood lamp',
        audioOrCutCue: 'Low kettle hiss ducked -18dB under VO; J-cut into door latch click',
        onScreenText: 'STOP ANNOUNCING',
        notesOrDeliverable: 'Record VO close on Shure SM7B; film mug pour at 60fps 1/120',
        deliveryNote: 'Low, unhurried late-night register',
      },
      {
        label: '02 — The Friction',
        startSec: 5,
        endSec: 12,
        spokenText: 'Real progress feels boring on Tuesday mornings when nobody is watching and your legs still ache from yesterday.',
        cameraAndFraming: 'Low-angle 35mm handheld follow behind sneakers on wet dark sidewalk',
        actionAndLighting: 'Sodium streetlight flares across damp concrete with Black Mist 1/4 halation',
        visualDirection: 'Low-angle handheld stride behind sneakers under amber streetlight',
        audioOrCutCue: 'Steady footsteps on wet asphalt tucked softly under voiceover',
        onScreenText: '',
        notesOrDeliverable: 'ISO 12800 dual-base on A7S III; keep horizon low',
        deliveryNote: 'Slightly tighter cadence with subtle breath pause on watching',
      },
      {
        label: '03 — The Shift',
        startSec: 12,
        endSec: 17,
        spokenText: 'Keep the next thirty days private and let the finished footage speak when the month ends.',
        cameraAndFraming: 'Over-the-shoulder medium wide static tripod at edit desk',
        actionAndLighting: 'Timeline nodes glow softly on DaVinci monitor as desk lamp clicks on',
        visualDirection: 'Over-the-shoulder static wide of edit desk glowing before dawn',
        audioOrCutCue: 'Crisp desk lamp click + soft keyboard tap; let room tone breathe 0.5s',
        onScreenText: '30 DAYS PRIVATE',
        notesOrDeliverable: 'Expose -0.7 EV for monitor highlights; shoot 24fps natural blur',
        deliveryNote: 'Calm, grounded landing — drop inflection cleanly at the end',
      },
    ],
  };
}

function makeBeforeAfterSilentPayload(): Record<string, unknown> {
  return {
    title: 'Flat S-Log3 to Moody Night Grade',
    episodeGoal: 'Demonstrate a 6-node DaVinci Resolve night grade transformation cleanly.',
    activeOnScreenHook: 'RAW S-LOG3 -> NIGHT GRADE',
    hookAlternatives: [
      'Why flat S-Log3 looks lifeless before 3 nodes',
      '1-minute moody night color grade',
      'Watch this grey street clip wake up',
    ],
    studioSetup: {
      framingLighting: 'Locked tripod 35mm f/1.4 GM + Black Mist 1/4, fixed manual exposure & 4300K WB.',
      bRollNeeded: 'Raw flat S-Log3 plate, node tree toggle close-up, final graded hero hold.',
    },
    socialCaption: '6 nodes in DaVinci Resolve Studio. Zero heavy LUTs.',
    beats: [
      {
        label: 'Shot 01 — Raw Before State',
        targetDurationSeconds: 3,
        cameraAndFraming: 'Locked-off tripod medium wide 35mm f/1.4 centered on rainy street cafe',
        actionAndLighting: 'Flat, low-contrast grey S-Log3 footage straight out of camera with washed shadows',
        visualDirection: 'Locked-off flat grey S-Log3 street cafe clip',
        audioOrCutCue: 'Muted ambient street hum + subtle low riser building',
        onScreenText: 'BEFORE · RAW S-LOG3',
        spokenText: '',
        notesOrDeliverable: 'Lock manual exposure & Kelvin WB so Before/After frames match pixel-for-pixel',
        deliveryNote: 'Hold 3s so viewer clearly registers washed-out baseline',
      },
      {
        label: 'Shot 02 — Process / Turning Point',
        targetDurationSeconds: 3,
        cameraAndFraming: 'Tight over-the-shoulder macro on DaVinci Resolve node graph & lift/gain wheels',
        actionAndLighting: 'Cursor toggles CST, S-curve contrast, teal shadow split, and warm halation node',
        visualDirection: 'DaVinci Resolve node tree toggling contrast and halation',
        audioOrCutCue: 'Crisp mouse click SFX synced to 3 rhythmic snare ticks',
        onScreenText: '6-NODE GRADE + HALATION',
        spokenText: '',
        notesOrDeliverable: 'Screen-record 4K timeline at 60fps for razor-sharp node toggle cuts',
        deliveryNote: 'Fast tactile build into the reveal',
      },
      {
        label: 'Shot 03 — Match-Cut Transition',
        targetDurationSeconds: 2,
        cameraAndFraming: 'Identical locked-off 35mm street cafe frame with horizontal wipe bar sweeping right',
        actionAndLighting: 'Split line peels away grey flat image revealing deep ink blacks and warm tungsten',
        visualDirection: 'Horizontal wipe peeling raw S-Log3 into final grade',
        audioOrCutCue: 'Whoosh riser peaking into crisp sub-bass impact hit on wipe completion',
        onScreenText: 'BEFORE / AFTER',
        spokenText: '',
        notesOrDeliverable: 'Align exact frame TC on V1 (Raw) and V2 (Graded) for zero jitter',
        deliveryNote: 'Clean 2s match-cut pivot',
      },
      {
        label: 'Shot 04 — Final After Reveal',
        targetDurationSeconds: 4,
        cameraAndFraming: 'Same locked-off 35mm street cafe hero plate with gentle 4% digital push-in',
        actionAndLighting: 'Rich moody night grade: deep shadows, glowing warm cafe windows, soft Black Mist bloom',
        visualDirection: 'Final graded moody night cafe frame holding cleanly',
        audioOrCutCue: 'Full moody synth chord blooms + wet street rain ambience trails cleanly',
        onScreenText: 'AFTER · FINAL GRADE',
        spokenText: '',
        notesOrDeliverable: 'Export ProRes 422 / H.265 10-bit to preserve shadow gradients',
        deliveryNote: 'Let final graded frame breathe for 4 full seconds',
      },
    ],
  };
}

function makePovAsmrPayload(): Record<string, unknown> {
  return {
    title: 'After a 10-Hour Shift — Still Editing',
    episodeGoal: 'Capture an unglamorous, tactile evening routine stacking quiet creative reps after work.',
    activeOnScreenHook: 'AFTER A 10-HOUR SHIFT',
    hookAlternatives: [
      'Tired, unglamorous, still showing up',
      'No motivation — just the desk lamp',
      'One hour after work changes the year',
    ],
    studioSetup: {
      framingLighting: 'Handheld first-person POV + placed shelf tripod on Sony A7S III 35mm; practical desk lamp only.',
      bRollNeeded: 'Keys dropping on counter, jacket hang, water glass pour, camera battery click.',
    },
    socialCaption: 'Unglamorous evening reps. Shot handheld in natural apartment light.',
    beats: [
      {
        label: 'Scene 01 — Doorway Drop',
        targetDurationSeconds: 3,
        cameraAndFraming: 'First-person POV eye-level handheld entering dim hallway, lens looking down at hands',
        actionAndLighting: 'Heavy backpack slips off shoulder onto floor under harsh overhead hallway bulb',
        visualDirection: 'First-person POV dropping heavy bag in dim hallway',
        audioOrCutCue: 'Loud door deadbolt click + canvas bag thud on hardwood floor',
        onScreenText: 'after a 10-hour shift',
        spokenText: '',
        notesOrDeliverable: 'Capture live on-camera mic foley; no background music yet',
        deliveryNote: 'Drop straight into heavy physical motion at 0:00',
      },
      {
        label: 'Scene 02 — Kitchen Reset',
        targetDurationSeconds: 3,
        cameraAndFraming: 'Placed static counter tripod medium close-up on 35mm f/1.4',
        actionAndLighting: 'Cold water pours into glass while evening blue hour fades outside sink window',
        visualDirection: 'Static counter shot pouring cold water in blue-hour kitchen',
        audioOrCutCue: 'Crisp tap hiss + glass clink on stone counter; L-cut into chair scrape',
        onScreenText: '',
        spokenText: '',
        notesOrDeliverable: 'Set camera on counter before entering frame; hold 3s room tone',
        deliveryNote: 'Quiet sensory exhale',
      },
      {
        label: 'Scene 03 — Post-Shift Desk Setup',
        targetDurationSeconds: 3,
        cameraAndFraming: 'First-person POV tight hands-in-frame inserting SD card and flipping camera switch',
        actionAndLighting: 'Warm tungsten desk lamp snaps on illuminating cluttered desk and timeline',
        visualDirection: 'First-person POV clicking desk lamp on and inserting SD card',
        audioOrCutCue: 'Mechanical desk lamp switch click + crisp SD card spring snap',
        onScreenText: 'one honest hour before sleep',
        spokenText: '',
        notesOrDeliverable: '24fps 1/50 shutter; expose for warm lamp pool',
        deliveryNote: 'Tactile momentum pivot',
      },
      {
        label: 'Scene 04 — Lights Out Finish',
        targetDurationSeconds: 3,
        cameraAndFraming: 'Wide locked corner tripod looking across dim room toward glowing monitor',
        actionAndLighting: 'Export bar hits 100%, laptop closes slowly, room settles into quiet darkness',
        visualDirection: 'Corner wide shot closing laptop after export completes',
        audioOrCutCue: 'Soft laptop lid thump + faint city traffic hum fading out clean',
        onScreenText: 'quiet reps stacked.',
        spokenText: '',
        notesOrDeliverable: 'Let final frame linger 1s after lid closes for calm loop',
        deliveryNote: 'Understated closing breath',
      },
    ],
  };
}

test('mapShootStyleToFormats maps all Sprint C2 formats & modes cleanly without regressing talking_head or cinematic_broll', () => {
  assert.deepEqual(
    mapShootStyleToFormats('Continuous Process B-Roll + VO', {
      adaptFormatId: 'voiceover_broll',
      formatInputs: { voTone: 'raw_reflection' },
    }),
    { format: 'voiceover_broll', productionFormat: 'voiceover_broll' }
  );

  assert.deepEqual(
    mapShootStyleToFormats('Locked-Off Match-Cut Reveal', {
      adaptFormatId: 'before_after',
      formatInputs: { revealMode: 'visual_reveal' },
    }),
    { format: 'cinematic_shot_list', productionFormat: 'text_over_broll' }
  );
  assert.deepEqual(
    mapShootStyleToFormats('Raw-to-Graded / Process Reveal', {
      adaptFormatId: 'before_after',
      formatInputs: { revealMode: 'split_comparison' },
    }),
    { format: 'cinematic_shot_list', productionFormat: 'cinematic_visual' }
  );
  assert.deepEqual(
    mapShootStyleToFormats('Multi-Day Progress Sequence', {
      adaptFormatId: 'before_after',
      formatInputs: { revealMode: 'narrated_vo' },
    }),
    { format: 'voiceover_broll', productionFormat: 'voiceover_broll' }
  );

  assert.deepEqual(
    mapShootStyleToFormats('ASMR Placed-Camera Angles', {
      adaptFormatId: 'pov_day_in_life',
      formatInputs: { povStyle: 'asmr_text' },
    }),
    { format: 'cinematic_shot_list', productionFormat: 'text_over_broll' }
  );
  assert.deepEqual(
    mapShootStyleToFormats('POV Glasses / Chest-Mount Action', {
      adaptFormatId: 'pov_day_in_life',
      formatInputs: { povStyle: 'pov_action' },
    }),
    { format: 'cinematic_shot_list', productionFormat: 'cinematic_visual' }
  );
  assert.deepEqual(
    mapShootStyleToFormats('Handheld Solo Vlog + VO', {
      adaptFormatId: 'pov_day_in_life',
      formatInputs: { povStyle: 'candid_vo' },
    }),
    { format: 'hybrid', productionFormat: 'voiceover_broll' }
  );

  // Regression locks: cinematic_broll & talking_head
  assert.deepEqual(
    mapShootStyleToFormats('Handheld / Gimbal Cinematic', {
      adaptFormatId: 'cinematic_broll',
      audioMode: 'music_sfx',
    }),
    { format: 'cinematic_shot_list', productionFormat: 'cinematic_visual' }
  );
  assert.deepEqual(mapShootStyleToFormats('Talking Head + B-Roll'), {
    format: 'talking_head',
    productionFormat: 'talking_head',
  });
});

test('voiceover_broll Express Adapt hydrates R2 multimodal breakdown, generates Hybrid Storyboard, and scores 100-pt VO+B-Roll Critic rubric', async () => {
  let hydrateCalls = 0;
  let capturedStage1Prompt = '';
  let capturedCriticPrompt = '';

  const result = await generateExpressAdaptedScript(
    {
      userId: 'user-c2-vo',
      profileId: 'default',
      adaptFormatId: 'voiceover_broll',
      formatInputs: {
        primaryInput: 'Why building discipline quietly at 4 AM beats announcing your goals',
        secondaryInput: 'Brewing coffee, lacing up shoes, walking in the dark before work',
        voTone: 'raw_reflection',
      },
      referenceReel: {
        shortcode: 'VO_REEL_01',
        creatorHandle: 'quiet_craft',
        caption: '4am quiet work',
        transcript: 'Most people talk about their goals more than they work on them.',
        durationSec: 20,
        videoUrl: 'https://r2.example.com/vo_reel_01.mp4',
      },
      topic: 'Why building discipline quietly at 4 AM beats announcing your goals',
      optionalProof: 'Brewing coffee, lacing up shoes, walking in the dark before work',
      targetDurationSec: 20,
      deliveryFormat: 'Continuous Process B-Roll + VO',
    },
    {
      buildBrainContextFn: async () => makeTestBrainCtx(),
      compileStructureContractFn: mockCompileContract,
      lookupReferenceSignalsFn: async () =>
        makeSignals({
          shortcode: 'VO_REEL_01',
          videoUrl: 'https://r2.example.com/vo_reel_01.mp4',
          durationSec: 20,
        }),
      hydrateMultimodalBreakdownFn: async () => {
        hydrateCalls += 1;
        return {
          analysisVersion: MULTIMODAL_REEL_ANALYSIS_VERSION,
          hasVisualFrames: true,
          detectedFormat: 'voiceover_broll',
          whyItOutperformed: 'Quiet tactile B-roll counterpoint against reflective VO',
          hookMechanics: 'Starts on steaming coffee mug with tense opening confession',
          storyStructure: 'Counterpoint Opening -> Friction -> Private Shift',
          pacingAndRetentionBeats: ['0-5s mug pour', '5-12s night walk'],
          visualLightingEditingStyle: 'Warm tungsten indoor + amber street reflections',
          reusableTakeaway: 'Never show talking-head; pair tactile physical motion with reflective VO',
          visualBlueprint: {
            shotCountEst: 4,
            dominantFraming: 'Close-up hands + low-angle follow + OTS desk wide',
            cameraMotionStyle: 'Slow handheld micro-drift mixed with static tripod',
            lightingAndColorMood: 'Warm tungsten practicals in dim predawn apartment',
            cutCadenceSec: 4.5,
            onScreenTextStyle: 'Minimal 2-3 word anchors on key pivot lines',
            audioStyle: 'vo_with_broll',
          },
        };
      },
      callStructuredAiFn: async ({ prompt }) => {
        capturedStage1Prompt = prompt;
        return makeVoiceoverBrollAiPayload();
      },
      criticDeps: {
        callCriticAiFn: async ({ prompt }) => {
          capturedCriticPrompt = prompt;
          return {
            openingVoVisualHook: 23,
            visualVoCounterpoint: 23,
            voiceAndAntiCliche: 18,
            dnaGearShootability: 14,
            violations: [],
          };
        },
      },
    }
  );

  assert.equal(hydrateCalls, 1, 'Expected inline R2 hydration for voiceover_broll');
  assert.equal(result.analysisDepth, 'full_multimodal');
  assert.match(capturedStage1Prompt, /VISUAL-TO-VO COUNTERPOINT/);
  assert.match(capturedStage1Prompt, /Sony A7S III/);
  assert.match(capturedCriticPrompt, /Voiceover \+ B-Roll Storyboard/);

  assert.equal(result.script.format, 'voiceover_broll');
  assert.equal(result.script.productionFormat, 'voiceover_broll');
  assert.equal(result.script.structureArchetype, 'voiceover_broll_essay');
  assert.equal(result.script.timeline.length, 3);
  for (const beat of result.script.timeline) {
    assert.ok((beat.spokenScript || '').length > 15);
    assert.ok((beat.cameraAndFraming || '').length > 10);
    assert.ok((beat.actionAndLighting || '').length > 10);
    assert.ok((beat.audioOrCutCue || '').length > 5);
    assert.ok((beat.notesOrDeliverable || '').length > 5);
  }
  assert.equal(result.script.qualityAudit?.finalScore, 93);
  assert.deepEqual(result.script.qualityAudit?.formatRubricBreakdown, {
    openingVoVisualHook: 23,
    visualVoCounterpoint: 23,
    voiceAndAntiCliche: 18,
    dnaGearShootability: 14,
    runtimeWordBudget: 15,
  });
});

test('voiceover_broll Critic deterministically flags talking-to-camera stage cues and fails the script', async () => {
  const dirtyTimeline = [
    {
      section: '01 — Opening',
      timeSegment: '0:00–0:06',
      spokenScript: 'Every time I announced a goal out loud, I stopped doing the actual work.',
      cameraAndFraming: 'Medium talking-head shot looking directly into the camera lens at desk',
      actionAndLighting: 'Creator makes steady eye contact into the lens under key light',
      audioOrCutCue: 'Soft room tone',
    },
    {
      section: '02 — Body',
      timeSegment: '0:06–0:14',
      spokenScript: 'Instead I kept my head down and filmed three edits before sunrise every week.',
      cameraAndFraming: 'Close-up 35mm hands pouring coffee',
      actionAndLighting: 'Warm practical lamp glow',
      audioOrCutCue: 'Kettle hum under VO',
    },
    {
      section: '03 — Closing',
      timeSegment: '0:14–0:20',
      spokenScript: 'Keep the next month private and let the finished footage prove it.',
      cameraAndFraming: 'OTS wide at edit desk',
      actionAndLighting: 'Monitor glow in dim room',
      audioOrCutCue: 'Desk lamp click',
    },
  ];

  const det = runDeterministicVoiceoverBrollCriticChecks({ timeline: dirtyTimeline });
  assert.ok(det.some((v) => v.code === 'TALKING_TO_CAMERA_FORBIDDEN_IN_VO_BROLL'));

  const graded = await gradeScriptAgainstContract(
    {
      script: { title: 'Dirty VO', timeline: dirtyTimeline },
      targetDurationSec: 20,
      adaptFormatId: 'voiceover_broll',
      formatInputs: { voTone: 'raw_reflection' },
    },
    {
      callCriticAiFn: async () => ({
        openingVoVisualHook: 23,
        visualVoCounterpoint: 23,
        voiceAndAntiCliche: 18,
        dnaGearShootability: 14,
        violations: [],
      }),
    }
  );
  assert.equal(graded.passed, false);
  assert.ok(graded.score < 80);
  assert.ok(graded.violations.some((v) => v.code === 'TALKING_TO_CAMERA_FORBIDDEN_IN_VO_BROLL'));
  assert.ok((graded.formatRubricBreakdown?.visualVoCounterpoint ?? 99) <= 8);
});

test('before_after supports silent visual_reveal (empty spokenScript) and narrated_vo, and Critic enforces silent mode + Before/After arc', async () => {
  // 1. Silent visual_reveal end-to-end
  const silentRes = await generateExpressAdaptedScript(
    {
      userId: 'user-c2-ba',
      profileId: 'default',
      adaptFormatId: 'before_after',
      formatInputs: {
        primaryInput: 'Flat grey S-Log clip -> warm moody night color grade in DaVinci',
        secondaryInput: '6-node contrast/lift/halation grade + Black Mist 1/4',
        revealMode: 'visual_reveal',
      },
      referenceReel: {
        shortcode: 'BA_REEL_01',
        creatorHandle: 'colorist_pro',
        caption: 'S-Log3 transformation',
        transcript: '',
        durationSec: 12,
      },
      topic: 'Flat grey S-Log clip -> warm moody night color grade in DaVinci',
      optionalProof: '6-node contrast/lift/halation grade + Black Mist 1/4',
      targetDurationSec: 12,
      deliveryFormat: 'Locked-Off Match-Cut Reveal',
    },
    {
      buildBrainContextFn: async () => makeTestBrainCtx(),
      compileStructureContractFn: mockCompileContract,
      lookupReferenceSignalsFn: async () => makeSignals({ shortcode: 'BA_REEL_01', durationSec: 12 }),
      callStructuredAiFn: async () => makeBeforeAfterSilentPayload(),
      criticDeps: {
        callCriticAiFn: async () => ({
          contrastOpeningHook: 23,
          transformationArcCompleteness: 24,
          matchCutVisualClarity: 18,
          dnaGearFeasibility: 14,
          revealTimingAndAudio: 13,
          violations: [],
        }),
      },
    }
  );

  assert.equal(silentRes.script.format, 'cinematic_shot_list');
  assert.equal(silentRes.script.productionFormat, 'text_over_broll');
  assert.equal(silentRes.script.structureArchetype, 'before_after_transformation');
  for (const shot of silentRes.script.timeline) {
    assert.equal(shot.spokenScript, '', 'Silent visual_reveal MUST have empty spokenScript');
  }
  assert.equal(silentRes.script.qualityAudit?.finalScore, 92);
  assert.equal(silentRes.script.qualityAudit?.formatRubricBreakdown?.contrastOpeningHook, 23);

  // 2. Narrated VO mode -> voiceover_broll hybrid storyboard with spoken lines preserved
  const narratedRes = await generateExpressAdaptedScript(
    {
      userId: 'user-c2-ba-vo',
      profileId: 'default',
      adaptFormatId: 'before_after',
      formatInputs: {
        primaryInput: 'Flat grey S-Log clip -> warm moody night color grade in DaVinci',
        revealMode: 'narrated_vo',
      },
      referenceReel: {
        shortcode: 'BA_REEL_VO',
        creatorHandle: 'colorist_pro',
        caption: 'How I grade night footage',
        transcript: 'Start by balancing shadows before touching saturation.',
        durationSec: 16,
      },
      topic: 'Flat grey S-Log clip -> warm moody night color grade in DaVinci',
      targetDurationSec: 16,
    },
    {
      buildBrainContextFn: async () => makeTestBrainCtx(),
      compileStructureContractFn: mockCompileContract,
      lookupReferenceSignalsFn: async () => makeSignals({ shortcode: 'BA_REEL_VO', durationSec: 16 }),
      callStructuredAiFn: async () => {
        const base = makeBeforeAfterSilentPayload();
        const beats = (base.beats as Array<Record<string, unknown>>).map((b, i) => ({
          ...b,
          spokenText:
            i === 0
              ? 'Straight out of camera, S-Log3 always looks muddy and lifeless.'
              : i === 1
                ? 'Three nodes fix eighty percent of it: clean CST, shadow lift, and subtle warm halation.'
                : i === 2
                  ? 'Watch the exact same frame snap into place the second contrast locks in.'
                  : 'Never slap a heavy LUT on raw footage before your exposure curve is right.',
        }));
        return { ...base, beats };
      },
      criticDeps: {
        callCriticAiFn: async () => ({
          contrastOpeningHook: 22,
          transformationArcCompleteness: 23,
          matchCutVisualClarity: 18,
          dnaGearFeasibility: 14,
          revealTimingAndAudio: 13,
          violations: [],
        }),
      },
    }
  );
  assert.equal(narratedRes.script.format, 'voiceover_broll');
  assert.equal(narratedRes.script.productionFormat, 'voiceover_broll');
  assert.ok((narratedRes.script.timeline[0].spokenScript || '').length > 15);

  // 3. Deterministic Critic checks catch spoken leakage in silent mode AND missing Before/After stages
  const dirtyChecks = runDeterministicBeforeAfterCriticChecks({
    revealMode: 'visual_reveal',
    timeline: [
      {
        section: 'Shot 01 — Random Vibe',
        cameraAndFraming: 'Medium shot of desk in studio',
        actionAndLighting: 'Sitting quietly by window',
        audioOrCutCue: 'Ambient music',
        spokenScript: 'Hey let me explain this shot!',
      },
    ],
  });
  assert.ok(dirtyChecks.some((v) => v.code === 'SPOKEN_SCRIPT_FORBIDDEN_IN_SILENT_MODE'));
  assert.ok(dirtyChecks.some((v) => v.code === 'INCOMPLETE_TRANSFORMATION_ARC'));
});

test('pov_day_in_life supports silent asmr_text and candid_vo, and Critic hard-fails banned DITL Beat 1 clichés', async () => {
  // 1. Silent asmr_text end-to-end
  const asmrRes = await generateExpressAdaptedScript(
    {
      userId: 'user-c2-pov',
      profileId: 'default',
      adaptFormatId: 'pov_day_in_life',
      formatInputs: {
        primaryInput: 'Working a 10-hour shift then still filming and studying after work',
        secondaryInput: 'Tired, unglamorous, no excuses — stacking quiet reps anyway',
        povStyle: 'asmr_text',
      },
      referenceReel: {
        shortcode: 'POV_REEL_01',
        creatorHandle: 'quiet_vlog',
        caption: 'After work routine',
        transcript: '',
        durationSec: 12,
      },
      topic: 'Working a 10-hour shift then still filming and studying after work',
      optionalProof: 'Tired, unglamorous, no excuses — stacking quiet reps anyway',
      targetDurationSec: 12,
      deliveryFormat: 'ASMR Placed-Camera Angles',
    },
    {
      buildBrainContextFn: async () => makeTestBrainCtx(),
      compileStructureContractFn: mockCompileContract,
      lookupReferenceSignalsFn: async () => makeSignals({ shortcode: 'POV_REEL_01', durationSec: 12 }),
      callStructuredAiFn: async () => makePovAsmrPayload(),
      criticDeps: {
        callCriticAiFn: async () => ({
          midActionOpeningHook: 24,
          chronologicalFlowAndThread: 23,
          povAuthenticityAndGear: 18,
          diegeticAudioTexture: 14,
          sceneVarietyAndPacing: 13,
          violations: [],
        }),
      },
    }
  );

  assert.equal(asmrRes.script.format, 'cinematic_shot_list');
  assert.equal(asmrRes.script.productionFormat, 'text_over_broll');
  assert.equal(asmrRes.script.structureArchetype, 'pov_day_in_life_vlog');
  for (const scene of asmrRes.script.timeline) {
    assert.equal(scene.spokenScript, '', 'Silent asmr_text POV MUST have empty spokenScript');
  }
  assert.equal(asmrRes.script.qualityAudit?.finalScore, 92);
  assert.equal(asmrRes.script.qualityAudit?.formatRubricBreakdown?.midActionOpeningHook, 24);

  // 2. candid_vo mode -> hybrid + voiceover_broll
  const candidRes = await generateExpressAdaptedScript(
    {
      userId: 'user-c2-pov-vo',
      profileId: 'default',
      adaptFormatId: 'pov_day_in_life',
      formatInputs: {
        primaryInput: 'Working a 10-hour shift then still filming and studying after work',
        povStyle: 'candid_vo',
      },
      referenceReel: {
        shortcode: 'POV_REEL_VO',
        creatorHandle: 'quiet_vlog',
        caption: 'Evening reps',
        transcript: 'Nobody sees the hour after the shift.',
        durationSec: 16,
      },
      topic: 'Working a 10-hour shift then still filming and studying after work',
      targetDurationSec: 16,
    },
    {
      buildBrainContextFn: async () => makeTestBrainCtx(),
      compileStructureContractFn: mockCompileContract,
      lookupReferenceSignalsFn: async () => makeSignals({ shortcode: 'POV_REEL_VO', durationSec: 16 }),
      callStructuredAiFn: async () => {
        const base = makePovAsmrPayload();
        const beats = (base.beats as Array<Record<string, unknown>>).map((b, i) => ({
          ...b,
          spokenText:
            i === 0
              ? 'My feet hurt the second I drop my bag in the hallway.'
              : i === 1
                ? 'One cold glass of water resets the whole shift.'
                : i === 2
                  ? 'Sixty honest minutes on the timeline before bed.'
                  : 'Close the lid, go to sleep, repeat tomorrow.',
        }));
        return { ...base, beats };
      },
      criticDeps: {
        callCriticAiFn: async () => ({
          midActionOpeningHook: 23,
          chronologicalFlowAndThread: 22,
          povAuthenticityAndGear: 18,
          diegeticAudioTexture: 14,
          sceneVarietyAndPacing: 13,
          violations: [],
        }),
      },
    }
  );
  assert.equal(candidRes.script.format, 'hybrid');
  assert.equal(candidRes.script.productionFormat, 'voiceover_broll');
  assert.ok((candidRes.script.timeline[0].spokenScript || '').length > 15);

  // 3. Deterministic Critic bans "Hey guys", "Welcome to my day", "Spend the day with me", "Come with me"
  for (const bannedOpener of [
    'Hey guys, come along for my evening shift!',
    'Welcome to my day in the life after work',
    'Spend the day with me as a solo filmmaker',
    'Come with me to edit after a 10-hour shift',
  ]) {
    const checks = runDeterministicPovDayInLifeCriticChecks({
      povStyle: 'candid_vo',
      timeline: [
        {
          section: 'Scene 01',
          cameraAndFraming: 'First-person POV handheld entering apartment',
          actionAndLighting: 'Walking through dim doorway',
          audioOrCutCue: 'Door latch click + footsteps',
          spokenScript: bannedOpener,
        },
      ],
    });
    assert.ok(
      checks.some((v) => v.code === 'POV_CLICHE_OPENER_FORBIDDEN'),
      `Expected banned DITL opener to be flagged: "${bannedOpener}"`
    );
  }

  // Verify full Critic fails banned opener even if AI critic tries to rubber-stamp high scores
  const gradedBanned = await gradeScriptAgainstContract(
    {
      script: {
        title: 'Cliché POV',
        timeline: [
          {
            section: 'Scene 01',
            cameraAndFraming: 'First-person POV handheld walking in hallway',
            actionAndLighting: 'Hallway overhead bulb',
            audioOrCutCue: 'Door latch click',
            onScreenText: 'Spend the day with me',
            spokenScript: '',
          },
        ],
      },
      targetDurationSec: 12,
      adaptFormatId: 'pov_day_in_life',
      formatInputs: { povStyle: 'asmr_text' },
    },
    {
      callCriticAiFn: async () => ({
        midActionOpeningHook: 24,
        chronologicalFlowAndThread: 23,
        povAuthenticityAndGear: 19,
        diegeticAudioTexture: 14,
        sceneVarietyAndPacing: 14,
        violations: [],
      }),
    }
  );
  assert.equal(gradedBanned.passed, false);
  assert.ok((gradedBanned.formatRubricBreakdown?.midActionOpeningHook ?? 99) <= 10);
});

test('Stage 3 bounded surgical revision repairs a failing Sprint C2 storyboard and passes non-regression gate', async () => {
  const dirtyScript = {
    id: 'script-pov-dirty',
    title: 'After Shift POV',
    subtitle: 'POV Storyboard',
    category: 'Filmmaking',
    goal: 'Unglamorous evening reps',
    format: 'cinematic_shot_list',
    productionFormat: 'text_over_broll',
    targetLength: '~12s',
    targetDurationSeconds: 12,
    dayNumber: 1,
    seriesTotal: 1,
    caption: 'Quiet reps.',
    studioSetup: {
      framingAndLighting: 'Handheld POV 35mm practical lamp',
      bRollNeeded: 'Bag drop, desk lamp click',
    },
    createdAt: '2026-12-21T00:00:00.000Z',
    updatedAt: '2026-12-21T00:00:00.000Z',
    timeline: [
      {
        id: 'b1',
        timeSegment: '0:00–0:04',
        section: 'Scene 01 — Intro',
        cameraAndFraming: 'First-person POV handheld entering hallway',
        actionAndLighting: 'Bag drops in dim doorway',
        visualCue: 'First-person POV entering hallway',
        audioOrCutCue: 'Deadbolt click + bag thud',
        onScreenText: 'Spend the day with me',
        spokenScript: '',
        notesOrDeliverable: 'Live mic foley',
      },
      {
        id: 'b2',
        timeSegment: '0:04–0:12',
        section: 'Scene 02 — Desk Setup',
        cameraAndFraming: 'Placed shelf tripod wide at edit desk',
        actionAndLighting: 'Warm desk lamp snaps on over timeline',
        visualCue: 'Placed tripod wide at edit desk',
        audioOrCutCue: 'Desk lamp click + keyboard taps',
        onScreenText: 'one honest hour',
        spokenScript: '',
        notesOrDeliverable: '24fps natural blur',
      },
    ],
  } as unknown as GeneratedBriefScript;

  let criticCallNum = 0;
  let reviseCalls = 0;

  const outcome = await runCriticAndBoundedRevisionGate(
    {
      stage1Script: dirtyScript,
      targetDurationSec: 12,
      adaptFormatId: 'pov_day_in_life',
      formatInputs: { povStyle: 'asmr_text' },
      deliverableType: 'shot_list',
      applySurgicalRevisionToScript: (rawRev, base) =>
        applySurgicalRevisionToScript(rawRev, base, 12, {
          isShotList: true,
          isSilent: true,
          adaptFormatId: 'pov_day_in_life',
          formatInputs: { povStyle: 'asmr_text' },
        }),
      validateRevisedScript: (cand) =>
        validateDeepFormatOutput({
          adaptFormatId: 'pov_day_in_life',
          script: cand as unknown as Record<string, unknown>,
          formatInputs: { povStyle: 'asmr_text' },
        }).valid,
    },
    {
      callCriticAiFn: async () => {
        criticCallNum += 1;
        if (criticCallNum === 1) {
          return {
            midActionOpeningHook: 10,
            chronologicalFlowAndThread: 22,
            povAuthenticityAndGear: 18,
            diegeticAudioTexture: 13,
            sceneVarietyAndPacing: 13,
            violations: [
              {
                beatIndex: 1,
                code: 'POV_CLICHE_OPENER_FORBIDDEN',
                severity: 'high',
                issue: 'Cliché DITL text',
                concreteFix: 'Drop mid-action',
              },
            ],
          };
        }
        return {
          midActionOpeningHook: 24,
          chronologicalFlowAndThread: 23,
          povAuthenticityAndGear: 18,
          diegeticAudioTexture: 14,
          sceneVarietyAndPacing: 13,
          violations: [],
        };
      },
      callReviseAiFn: async () => {
        reviseCalls += 1;
        return {
          beats: [
            {
              index: 1,
              label: 'Scene 01 — Doorway Drop',
              cameraAndFraming: 'First-person POV handheld entering dim hallway',
              actionAndLighting: 'Heavy backpack slips off shoulder onto hardwood floor',
              audioOrCutCue: 'Deadbolt click + loud bag thud',
              onScreenText: 'after a 10-hour shift',
              spokenText: '',
              notesOrDeliverable: 'Live mic foley',
            },
            {
              index: 2,
              label: 'Scene 02 — Desk Setup',
              cameraAndFraming: 'Placed shelf tripod wide at edit desk',
              actionAndLighting: 'Warm desk lamp snaps on over timeline',
              audioOrCutCue: 'Desk lamp click + keyboard taps',
              onScreenText: 'one honest hour',
              spokenText: '',
              notesOrDeliverable: '24fps natural blur',
            },
          ],
        };
      },
    }
  );

  assert.equal(reviseCalls, 1);
  assert.equal(outcome.qualityAudit.revised, true);
  assert.equal(outcome.qualityAudit.finalScore, 92);
  assert.equal(outcome.finalScript.timeline[0].onScreenText, 'after a 10-hour shift');
  assert.equal(outcome.finalScript.timeline[0].spokenScript, '');
});

test('POST /api/scripts/generate-from-brief forwards Sprint C2 adaptFormatId and voTone/revealMode/povStyle cleanly', async () => {
  let capturedPrompt = '';

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as unknown as { verifiedActor?: { uid: string } }).verifiedActor = {
      uid: 'route-c2-user',
    };
    next();
  });
  app.post(
    '/api/scripts/generate-from-brief',
    createGenerateFromBriefRouteHandler({
      resolveBrainRequestIdentity: () => ({ userId: 'route-c2-user', profileId: 'default' }),
      buildBrainDnaInputFromRequest: () => ({ primaryNiche: 'Filmmaking' }),
      formatErrorMessage: () => ({ status: 500, message: 'err' }),
      serviceDeps: {
        buildBrainContextFn: async () => makeTestBrainCtx(),
        compileStructureContractFn: mockCompileContract,
        lookupReferenceSignalsFn: async () => makeSignals({ shortcode: 'ROUTE_VO', durationSec: 20 }),
        callStructuredAiFn: async ({ prompt }) => {
          capturedPrompt = prompt;
          return makeVoiceoverBrollAiPayload();
        },
        criticDeps: {
          callCriticAiFn: async () => ({
            openingVoVisualHook: 23,
            visualVoCounterpoint: 22,
            voiceAndAntiCliche: 18,
            dnaGearShootability: 14,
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
        adaptFormatId: 'voiceover_broll',
        formatInputs: {
          primaryInput: 'Why building discipline quietly at 4 AM beats announcing your goals',
          secondaryInput: 'Brewing coffee and walking in the dark before work',
          voTone: 'tactical_essay',
        },
        referenceReel: {
          shortcode: 'ROUTE_VO',
          creatorHandle: 'quiet_craft',
          caption: 'Quiet work',
          transcript: 'Quiet reps win.',
          durationSec: 20,
        },
        topic: 'Why building discipline quietly at 4 AM beats announcing your goals',
        targetDurationSec: 20,
      }),
    });
    assert.equal(resp.status, 200);
    const json = (await resp.json()) as { ok: boolean; script: GeneratedBriefScript };
    assert.equal(json.ok, true);
    assert.equal(json.script.format, 'voiceover_broll');
    assert.equal(json.script.productionFormat, 'voiceover_broll');
    assert.match(capturedPrompt, /TACTICAL ESSAY/);
  } finally {
    server.close();
  }
});
