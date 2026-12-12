import test from 'node:test';
import assert from 'node:assert/strict';
import type { VisualBlueprintBoardData } from '../types/aiBoard.ts';
import type { VideoAnalysisResult, VisualBlueprintScene } from '../types/script.ts';
import { buildAiCacheHash } from '../db/aiCacheRepo.ts';
import { resolveVideoSamplingStrategy } from '../services/aiRouter.ts';
import {
  VISUAL_BLUEPRINT_PROMPT_VERSION,
  buildVisualBlueprintCacheKeyInput,
  clampKeyframeSec,
  cleanOnScreenText,
  computeFrameRgbDifference,
  detectCutSpikesFromDiffs,
  formatSceneRangeBadge,
  formatTimestampMMSS,
  formatVisualBlueprintForCopilotMention,
  groupBlueprintScenesBySetup,
  normalizeSetupGroup,
  normalizeVisualBlueprintResult,
  repairVisualBlueprintTimestamps,
  selectVideoSamplingFps,
  stripBase64FromBlueprintForPrompt,
  validateVisualBlueprintTimestamps,
} from './visualBlueprintUtils.ts';

test('normalizeVisualBlueprintResult preserves legacy string summary while populating chronological scenes and blueprintSummary', () => {
  const normalized = normalizeVisualBlueprintResult({
    id: 'vid-100',
    fileName: 'cinematic-broll.mp4',
    summary: 'Punchy 12-second lighting breakdown.',
    estimatedDuration: '12s',
    blueprintSummary: {
      totalDurationSec: 12,
      totalCuts: 4,
      averageShotLengthSec: 3.0,
      hookCutsFirst3Sec: 2,
      pacingStyle: 'Fast visual contrast hook',
      colorAndMoodOverview: 'Warm key light + cool teal shadows',
      audioStrategy: 'Whoosh hit on cut 2',
    },
    critique: {
      whatsWorking: ['Instant lighting transformation in first 1.5s'],
      whatsNotWorking: ['Text sits near bottom Reels UI bar'],
      top3FixActions: ['Raise captions above bottom 20% safe zone'],
    },
    scenes: [
      {
        sceneNumber: 2,
        startSec: 1.5,
        endSec: 4.5,
        durationSec: 3.0,
        keyframeSec: 2.4,
        shotSize: 'Extreme Close-Up',
        cameraAngle: 'Eye-Level',
        lensAndDepth: '85mm shallow DOF',
        cameraMovement: 'Slow Push-In',
        lightingAndFraming: 'Side key light only',
        actionAndSubject: 'Hand flips practical switch',
        onScreenText: 'KILL OVERHEAD LIGHTS',
        cutAndAudioTrigger: 'Cut on lamp click SFX',
        soloCreatorTip: 'Place light 45 degrees off camera',
        setupGroup: 'Detail / Macro B-Roll',
      },
      {
        sceneNumber: 1,
        startSec: 0,
        endSec: 1.5,
        durationSec: 1.5,
        keyframeSec: 0.7,
        shotSize: 'Medium',
        cameraAngle: 'Eye-Level',
        lensAndDepth: '24mm wide',
        cameraMovement: 'Static Tripod',
        lightingAndFraming: 'Harsh overhead fluorescent',
        actionAndSubject: 'Creator points at ceiling light',
        onScreenText: 'None',
        cutAndAudioTrigger: 'Hard cut at 1.5s bass hit',
        soloCreatorTip: 'Lock tripod exposure manually',
        setupGroup: 'Tripod / Locked',
      },
    ],
  });

  assert.equal(typeof normalized.summary, 'string');
  assert.equal(normalized.summary, 'Punchy 12-second lighting breakdown.');
  assert.equal(normalized.scenes?.length, 2);
  // Sorted chronologically with re-numbered sceneNumber 1 -> 2
  assert.equal(normalized.scenes?.[0].sceneNumber, 1);
  assert.equal(normalized.scenes?.[0].startSec, 0);
  assert.equal(normalized.scenes?.[0].onScreenText, null); // "None" normalized cleanly to null
  assert.ok(normalized.scenes?.[0].sceneTitle);
  assert.equal(normalized.scenes?.[0].whatHappens, 'Creator points at ceiling light');
  assert.equal(normalized.scenes?.[1].sceneNumber, 2);
  assert.equal(normalized.scenes?.[1].startSec, 1.5);
  assert.equal(normalized.scenes?.[1].onScreenText, 'KILL OVERHEAD LIGHTS');
  assert.equal(normalized.blueprintSummary?.totalCuts, 4);
  assert.equal(normalized.blueprintSummary?.visualStyle, 'Warm key light + cool teal shadows');
  assert.equal(normalized.blueprintSummary?.audioPace, 'Whoosh hit on cut 2');
  assert.equal(normalized.critique?.whatsWorking[0], 'Instant lighting transformation in first 1.5s');
  assert.equal(normalized.shotByShot.length, 2);
});

test('groupBlueprintScenesBySetup batches shots by physical camera setup while preserving original scene numbers', () => {
  const sampleScenes: VisualBlueprintScene[] = [
    {
      sceneNumber: 1,
      startSec: 0,
      endSec: 1.4,
      durationSec: 1.4,
      keyframeSec: 0.7,
      shotSize: 'Medium',
      cameraAngle: 'Eye-Level',
      lensAndDepth: '24mm',
      cameraMovement: 'Static',
      lightingAndFraming: 'Key light',
      actionAndSubject: 'Hook line',
      onScreenText: 'STOP DOING THIS',
      cutAndAudioTrigger: 'Hard cut',
      soloCreatorTip: 'Lock focus',
      setupGroup: 'Tripod / Locked',
    },
    {
      sceneNumber: 2,
      startSec: 1.4,
      endSec: 2.9,
      durationSec: 1.5,
      keyframeSec: 2.1,
      shotSize: 'Extreme Close-Up',
      cameraAngle: 'High Angle',
      lensAndDepth: '50mm macro',
      cameraMovement: 'Static',
      lightingAndFraming: 'Rim highlight',
      actionAndSubject: 'Gear dial turn',
      onScreenText: 'STEP 1',
      cutAndAudioTrigger: 'Click SFX',
      soloCreatorTip: 'Use manual focus peaking',
      setupGroup: 'Detail / Macro B-Roll',
    },
    {
      sceneNumber: 3,
      startSec: 2.9,
      endSec: 5.0,
      durationSec: 2.1,
      keyframeSec: 3.8,
      shotSize: 'Medium',
      cameraAngle: 'Eye-Level',
      lensAndDepth: '24mm',
      cameraMovement: 'Static',
      lightingAndFraming: 'Key light',
      actionAndSubject: 'Payoff explanation',
      onScreenText: 'HERE IS WHY',
      cutAndAudioTrigger: 'Beat resolve',
      soloCreatorTip: 'Deliver line in one breath',
      setupGroup: 'Tripod / Locked',
    },
  ];

  const batches = groupBlueprintScenesBySetup(sampleScenes);
  assert.equal(batches.length, 2);
  assert.equal(batches[0].setupGroup, 'Tripod / Locked');
  assert.deepEqual(
    batches[0].scenes.map((s) => s.sceneNumber),
    [1, 3]
  );
  assert.equal(batches[1].setupGroup, 'Detail / Macro B-Roll');
  assert.deepEqual(
    batches[1].scenes.map((s) => s.sceneNumber),
    [2]
  );
});

test('stripBase64FromBlueprintForPrompt and formatVisualBlueprintForCopilotMention never leak base64 image data', () => {
  const boardData: VisualBlueprintBoardData = {
    sourceAnalysisId: 'vid-99',
    videoTitle: 'Gym Color Grading Hook',
    blueprintSummary: {
      totalDurationSec: 18,
      totalCuts: 6,
      averageShotLengthSec: 3.0,
      hookCutsFirst3Sec: 2,
      pacingStyle: 'Contrast Reveal',
      colorAndMoodOverview: 'Moody S-Log3',
      audioStrategy: 'Sub-bass riser',
    },
    scenes: [
      {
        sceneNumber: 1,
        startSec: 0,
        endSec: 1.8,
        durationSec: 1.8,
        keyframeSec: 0.9,
        shotSize: 'Close-Up',
        cameraAngle: 'Low Angle',
        lensAndDepth: '24mm f/1.4',
        cameraMovement: 'Handheld Orbit',
        lightingAndFraming: 'Side key light',
        actionAndSubject: 'Barbell lift',
        onScreenText: 'WHY YOUR S-LOG3 LOOKS MUDDY',
        cutAndAudioTrigger: 'Whip cut + whoosh',
        soloCreatorTip: 'Keep shutter 1/48',
        setupGroup: 'Handheld / Gimbal',
        thumbnailDataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAAAAAAAD/HUGESECRETBASE64',
        customImageDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAUA',
        yourRecreation: 'Shoot squat rack walk-in at 45° angle',
      },
    ],
    remixedConcept: 'Fixing flat gym skin tones in 1 click',
    remixedVoiceover: [{ sceneNumber: 1, startSec: 0, endSec: 1.8, spokenLine: 'Stop slapping random LUTs on dark footage.' }],
    importedAtIso: '2026-12-07T00:00:00Z',
  };

  const stripped = JSON.stringify(stripBase64FromBlueprintForPrompt(boardData));
  assert.equal(stripped.includes('data:image/'), false);
  assert.equal(stripped.includes('HUGESECRETBASE64'), false);
  assert.ok(stripped.includes('Shoot squat rack walk-in'));

  const mentionText = formatVisualBlueprintForCopilotMention(boardData);
  assert.equal(mentionText.includes('data:image/'), false);
  assert.ok(mentionText.includes('Scene 1'));
  assert.ok(mentionText.includes('Fixing flat gym skin tones'));
  assert.ok(mentionText.includes('Stop slapping random LUTs'));

  const analysisObj: VideoAnalysisResult = normalizeVisualBlueprintResult({
    id: 'v2',
    fileName: 'reel.mp4',
    scenes: boardData.scenes,
  });
  const strippedAnalysis = JSON.stringify(stripBase64FromBlueprintForPrompt(analysisObj));
  assert.equal(strippedAnalysis.includes('data:image/'), false);
});

test('clampKeyframeSec, timestamp formatters, and high-FPS video sampling strategy work accurately', () => {
  assert.equal(VISUAL_BLUEPRINT_PROMPT_VERSION, 'visual_blueprint_v2');
  assert.equal(formatTimestampMMSS(1.4), '00:01.4');
  assert.equal(formatTimestampMMSS(65.2), '01:05.2');
  assert.equal(formatSceneRangeBadge(1.4, 2.9, 1.5), '00:01.4 – 00:02.9 · 1.5s');

  // Clamped inside [0.05, totalDuration - 0.05]
  assert.equal(clampKeyframeSec(0, 0, 1.0, 10), 0.05);
  assert.equal(clampKeyframeSec(10.0, 9.0, 10.0, 10.0), 9.95);
  assert.equal(clampKeyframeSec(2.1, 1.4, 2.9, 12.0), 2.1);

  assert.equal(normalizeSetupGroup('', 'Gimbal Orbit', 'Medium'), 'Handheld / Gimbal');
  assert.equal(normalizeSetupGroup('', 'Static', 'Extreme Close-Up Macro'), 'Detail / Macro B-Roll');

  // High-FPS sampling: <=30s -> 3fps, 31-60s -> 2fps, >60s -> 1fps
  assert.equal(selectVideoSamplingFps({ durationSec: 25, routingProfile: 'vertex_power' }), 3);
  assert.equal(selectVideoSamplingFps({ durationSec: 30, routingProfile: 'vertex_power' }), 3);
  assert.equal(selectVideoSamplingFps({ durationSec: 45, routingProfile: 'vertex_power' }), 2);
  assert.equal(selectVideoSamplingFps({ durationSec: 60, routingProfile: 'vertex_power' }), 2);
  assert.equal(selectVideoSamplingFps({ durationSec: 75, routingProfile: 'vertex_power' }), 1);
  assert.equal(selectVideoSamplingFps({ durationSec: 20, routingProfile: 'lean' }), 1);
  assert.equal(selectVideoSamplingFps({ durationSec: 20, routingProfile: 'lean', highDetail: true }), 3);
  assert.equal(selectVideoSamplingFps({ durationSec: 42, routingProfile: 'lean', highDetail: true }), 2);

  // aiRouter sampling strategy combines FPS + mediaResolution
  assert.deepEqual(
    resolveVideoSamplingStrategy({ durationSec: 18, routingProfile: 'vertex_power' }),
    { fps: 3, mediaResolution: 'MEDIA_RESOLUTION_HIGH' }
  );
  assert.deepEqual(
    resolveVideoSamplingStrategy({ durationSec: 48, routingProfile: 'vertex_power' }),
    { fps: 2, mediaResolution: 'MEDIA_RESOLUTION_HIGH' }
  );
  assert.deepEqual(
    resolveVideoSamplingStrategy({ durationSec: 22, routingProfile: 'lean', highDetail: false }),
    { fps: 1, mediaResolution: 'MEDIA_RESOLUTION_LOW' }
  );
  assert.deepEqual(
    resolveVideoSamplingStrategy({ durationSec: 22, routingProfile: 'lean', highDetail: true }),
    { fps: 3, mediaResolution: 'MEDIA_RESOLUTION_HIGH' }
  );
});

test('buildVisualBlueprintCacheKeyInput is strictly content-bound (bytes + size + duration + routingProfile) and ignores filename', () => {
  const baseInput = buildVisualBlueprintCacheKeyInput({
    videoHash: 'a'.repeat(64),
    fileSizeBytes: 8_421_900,
    actualDurationSec: 14.26,
    routingProfile: 'vertex_power',
    highDetail: false,
    targetSeconds: 40,
    brandNotes: '',
    creatorKey: 'creator-1',
  });
  assert.equal(baseInput.actualDurationSec, 14.3); // rounded to 1 decimal
  assert.equal(baseInput.schemaVersion, 'visual_blueprint_v2');
  assert.equal('fileName' in baseInput, false);

  const hashA = buildAiCacheHash({
    taskType: 'video-analyze',
    routingProfile: 'vertex_power',
    normalizedInput: baseInput,
    promptVersion: VISUAL_BLUEPRINT_PROMPT_VERSION,
    voiceDnaVersion: 'vdna:off',
  });

  // Different byte size -> different cache key
  const hashDiffSize = buildAiCacheHash({
    taskType: 'video-analyze',
    routingProfile: 'vertex_power',
    normalizedInput: buildVisualBlueprintCacheKeyInput({
      videoHash: 'a'.repeat(64),
      fileSizeBytes: 8_421_901,
      actualDurationSec: 14.26,
      routingProfile: 'vertex_power',
      highDetail: false,
      targetSeconds: 40,
      brandNotes: '',
      creatorKey: 'creator-1',
    }),
    promptVersion: VISUAL_BLUEPRINT_PROMPT_VERSION,
    voiceDnaVersion: 'vdna:off',
  });
  assert.notEqual(hashA, hashDiffSize);

  // Different actualDurationSec -> different cache key
  const hashDiffDuration = buildAiCacheHash({
    taskType: 'video-analyze',
    routingProfile: 'vertex_power',
    normalizedInput: buildVisualBlueprintCacheKeyInput({
      videoHash: 'a'.repeat(64),
      fileSizeBytes: 8_421_900,
      actualDurationSec: 18.0,
      routingProfile: 'vertex_power',
      highDetail: false,
      targetSeconds: 40,
      brandNotes: '',
      creatorKey: 'creator-1',
    }),
    promptVersion: VISUAL_BLUEPRINT_PROMPT_VERSION,
    voiceDnaVersion: 'vdna:off',
  });
  assert.notEqual(hashA, hashDiffDuration);

  // Different routingProfile -> different cache key
  const hashDiffProfile = buildAiCacheHash({
    taskType: 'video-analyze',
    routingProfile: 'lean',
    normalizedInput: buildVisualBlueprintCacheKeyInput({
      videoHash: 'a'.repeat(64),
      fileSizeBytes: 8_421_900,
      actualDurationSec: 14.26,
      routingProfile: 'lean',
      highDetail: false,
      targetSeconds: 40,
      brandNotes: '',
      creatorKey: 'creator-1',
    }),
    promptVersion: VISUAL_BLUEPRINT_PROMPT_VERSION,
    voiceDnaVersion: 'vdna:off',
  });
  assert.notEqual(hashA, hashDiffProfile);
});

test('validateVisualBlueprintTimestamps and repairVisualBlueprintTimestamps enforce Hard Duration Lock', () => {
  const actualDur = 10.4;

  // Rejects hallucinated scene past actualDurationSec + 0.3
  const invalidEnd = validateVisualBlueprintTimestamps(
    {
      blueprintSummary: { totalDurationSec: 10.4 },
      scenes: [
        { sceneNumber: 1, startSec: 0, endSec: 5.0 },
        { sceneNumber: 2, startSec: 5.0, endSec: 14.0 },
      ],
    },
    actualDur
  );
  assert.equal(invalidEnd.ok, false);

  // Rejects mismatched blueprintSummary.totalDurationSec (> ±0.5s drift)
  const invalidSummary = validateVisualBlueprintTimestamps(
    {
      blueprintSummary: { totalDurationSec: 22.0 },
      scenes: [
        { sceneNumber: 1, startSec: 0, endSec: 5.0 },
        { sceneNumber: 2, startSec: 5.0, endSec: 10.4 },
      ],
    },
    actualDur
  );
  assert.equal(invalidSummary.ok, false);

  // Accepts valid within-bounds blueprint
  const valid = validateVisualBlueprintTimestamps(
    {
      blueprintSummary: { totalDurationSec: 10.5 },
      scenes: [
        { sceneNumber: 1, startSec: 0, endSec: 4.8 },
        { sceneNumber: 2, startSec: 4.8, endSec: 10.4 },
      ],
    },
    actualDur
  );
  assert.equal(valid.ok, true);

  // Repair clamps overflowing scenes and drops scenes starting past actualDur
  const normalizedLocked = normalizeVisualBlueprintResult(
    {
      id: 'v-lock',
      fileName: 'short.mp4',
      blueprintSummary: {
        totalDurationSec: 24.0,
        totalCuts: 3,
        averageShotLengthSec: 8.0,
        hookCutsFirst3Sec: 1,
        pacingStyle: 'Fast',
        visualStyle: 'Crisp moody contrast',
        audioPace: 'Punchy beat cuts',
      },
      scenes: [
        {
          sceneNumber: 1,
          sceneTitle: 'Dark Window Silhouette',
          startSec: 0,
          endSec: 4.5,
          durationSec: 4.5,
          keyframeSec: 2.0,
          shotSize: 'Wide',
          cameraAngle: 'Eye-Level',
          lensAndDepth: '24mm',
          cameraMovement: 'Static',
          whatHappens: 'Subject steps into window light',
          lightingAndColor: 'Backlit cool shadows',
          cutAndAudio: 'Hard cut on snare',
          onScreenText: null,
          soloTip: 'Expose for highlights.',
          setupGroup: 'Tripod / Locked',
        },
        {
          sceneNumber: 2,
          sceneTitle: 'Whip-Pan to Desk',
          startSec: 4.5,
          endSec: 15.0,
          durationSec: 10.5,
          keyframeSec: 12.0,
          shotSize: 'Medium',
          cameraAngle: 'High',
          lensAndDepth: '35mm',
          cameraMovement: 'Whip-Pan',
          whatHappens: 'Camera whips down to camera rig',
          lightingAndColor: 'Warm tungsten desk lamp',
          cutAndAudio: 'Whoosh SFX into beat',
          onScreenText: 'STEP 2',
          soloTip: 'Practice whip speed twice.',
          setupGroup: 'Handheld / Gimbal',
        },
        {
          sceneNumber: 3,
          sceneTitle: 'Hallucinated Ending',
          startSec: 15.0,
          endSec: 24.0,
          durationSec: 9.0,
          keyframeSec: 18.0,
          shotSize: 'Close-Up',
          cameraAngle: 'Eye-Level',
          lensAndDepth: '50mm',
          cameraMovement: 'Static',
          whatHappens: 'Should be dropped',
          lightingAndColor: 'Soft key',
          cutAndAudio: 'Fade out',
          onScreenText: null,
          soloTip: 'N/A',
          setupGroup: 'Tripod / Locked',
        },
      ],
    },
    actualDur
  );

  assert.equal(normalizedLocked.scenes?.length, 2);
  assert.equal(normalizedLocked.scenes?.[1].endSec, actualDur);
  assert.ok((normalizedLocked.scenes?.[1].keyframeSec ?? 0) <= actualDur);
  assert.equal(normalizedLocked.blueprintSummary?.totalDurationSec, 10.4);
  assert.equal(normalizedLocked.blueprintSummary?.totalCuts, 2);
  assert.equal(normalizedLocked.scenes?.[0].actionAndSubject, 'Subject steps into window light');
  assert.equal(normalizedLocked.scenes?.[0].lightingAndFraming, 'Backlit cool shadows');
  assert.equal(normalizedLocked.scenes?.[0].onScreenText, null);
  assert.equal(normalizedLocked.scenes?.[1].onScreenText, 'STEP 2');

  // Direct repair check
  const repairedDirect = repairVisualBlueprintTimestamps(normalizedLocked.scenes || [], 5.0);
  assert.equal(repairedDirect.length, 2);
  assert.equal(repairedDirect[1].endSec, 5.0);
});

test('computeFrameRgbDifference, detectCutSpikesFromDiffs, and cleanOnScreenText behave deterministically', () => {
  const black = new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 255]);
  const white = new Uint8ClampedArray([255, 255, 255, 255, 255, 255, 255, 255]);
  assert.equal(computeFrameRgbDifference(black, black), 0);
  assert.equal(computeFrameRgbDifference(black, white), 1);

  // Smooth pan baseline (~0.04) with 3 real hard cuts at 1.25s, 3.0s, and 5.5s
  const samples = [
    { timeSec: 0.25, diff: 0.03 },
    { timeSec: 0.5, diff: 0.04 },
    { timeSec: 0.75, diff: 0.05 },
    { timeSec: 1.0, diff: 0.04 },
    { timeSec: 1.25, diff: 0.34 }, // Cut #1
    { timeSec: 1.5, diff: 0.19 },  // Trailing blend inside cooldown -> deduplicated
    { timeSec: 1.75, diff: 0.03 },
    { timeSec: 2.0, diff: 0.04 },
    { timeSec: 2.5, diff: 0.05 },
    { timeSec: 3.0, diff: 0.42 },  // Cut #2
    { timeSec: 3.5, diff: 0.04 },
    { timeSec: 4.5, diff: 0.03 },
    { timeSec: 5.5, diff: 0.29 },  // Cut #3
    { timeSec: 6.0, diff: 0.04 },
  ];
  const cuts = detectCutSpikesFromDiffs(samples);
  assert.deepEqual(cuts, [1.25, 3, 5.5]);

  assert.equal(cleanOnScreenText(null), null);
  assert.equal(cleanOnScreenText('None'), null);
  assert.equal(cleanOnScreenText('No on-screen text'), null);
  assert.equal(cleanOnScreenText('"WAIT FOR IT"'), 'WAIT FOR IT');
});

