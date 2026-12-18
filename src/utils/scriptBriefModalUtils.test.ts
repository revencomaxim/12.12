import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BRIEF_SPARKS_CLIENT_TIMEOUT_MS,
  SCRIPT_GENERATE_CLIENT_TIMEOUT_MS,
  SCRIPT_GENERATE_TIMEOUT_USER_MESSAGE,
  buildDefaultBriefQuestions,
  buildInitialBriefFromProvenBlueprint,
  classifyScriptGenerationError,
  computeBriefTabStatus,
  evaluateBriefGenerationReadiness,
  isCustomBriefOptionValue,
  mapGlobalReelToBriefInput,
  normalizeGeneratedScriptForStudio,
  readSlotAnswerFromState,
  resolveDefaultStoryAngleKey,
  resolveInitialBriefState,
  shouldShowLegacyReferenceBeatContext,
  sliceProgressiveOptions,
  snapBriefDurationSec,
  suggestDefaultEndingStyle,
  toggleChipAnswerValue,
} from './scriptBriefModalUtils.ts';
import {
  compileProvenBlueprintByIdContract,
  compileProvenBlueprintContract,
} from './provenStructureContract.ts';
import { PROVEN_SCRIPT_BLUEPRINTS } from '../data/provenScriptBlueprints.ts';
import type { GlobalReelItem } from '../types/reelsFeed.ts';
import type { ScriptBlueprint } from '../types/script.ts';

test('snapBriefDurationSec snaps arbitrary values to allowed durations', () => {
  assert.equal(snapBriefDurationSec(undefined), 35);
  assert.equal(snapBriefDurationSec(22), 20);
  assert.equal(snapBriefDurationSec(33), 35);
  assert.equal(snapBriefDurationSec(47), 45);
  assert.equal(snapBriefDurationSec(62), 60);
  assert.equal(snapBriefDurationSec(120), 90);
});

test('mapGlobalReelToBriefInput extracts clean metadata without copying handle prefix', () => {
  const reel: GlobalReelItem = {
    shortcode: 'REEL77',
    creator_handle: '@barista_pro',
    permalink: 'https://www.instagram.com/reel/REEL77/',
    title: 'Channeling Fix',
    caption: 'Look at the bottomless portafilter.',
    views: 250000,
    likes: 18000,
    comments: 420,
    outlier_score: 5.1,
    engagement_rate: 7.3,
    posted_at: '2026-12-01T00:00:00Z',
    transcript: null,
    thumb_r2_url: null,
    video_r2_url: null,
    video_cached: false,
    last_stats_refresh_at: null,
  };

  const mapped = mapGlobalReelToBriefInput(reel, { transcript: 'Watch the first drip.' });
  assert.equal(mapped.shortcode, 'REEL77');
  assert.equal(mapped.creatorHandle, 'barista_pro');
  assert.equal(mapped.views, 250000);
  assert.equal(mapped.outlierMultiplier, 5.1);
  assert.equal(mapped.transcript, 'Watch the first drip.');
});

test('resolveInitialBriefState resets cleanly when opening fresh vs pre-filling initialBrief', () => {
  const fresh = resolveInitialBriefState({
    mode: 'adapt_reference',
    referenceReel: { shortcode: 'X1', durationSec: 44 },
    initialBrief: null,
  });
  assert.deepEqual(fresh.answers, {});
  assert.equal(fresh.targetDurationSec, 45);
  assert.equal(fresh.shootStyle, 'Talking Head + B-Roll');
  assert.equal(fresh.referenceBlueprint, null);

  const editMode = resolveInitialBriefState({
    mode: 'from_scratch',
    initialBrief: {
      answers: {
        subject: 'Pre-wetting filter papers cleanly',
        video_goal: 'Position / Show Expertise',
      },
      targetDurationSec: 60,
      shootStyle: 'Voiceover + B-Roll',
    },
  });
  assert.equal(editMode.answers.subject, 'Pre-wetting filter papers cleanly');
  assert.equal(editMode.answers.video_goal, 'Position / Show Expertise');
  assert.equal(editMode.targetDurationSec, 60);
  assert.equal(editMode.shootStyle, 'Voiceover + B-Roll');
});

test('buildDefaultBriefQuestions always returns 5 valid fallback questions with required subject', () => {
  const qs = buildDefaultBriefQuestions('adapt_reference', { creatorHandle: 'coach_sam' });
  assert.equal(qs.length, 5);
  assert.equal(qs[0].id, 'subject');
  assert.equal(qs[0].required, true);
  assert.match(qs[0].prompt, /@coach_sam/);
});

test('toggleChipAnswerValue selects and deselects cleanly', () => {
  assert.equal(toggleChipAnswerValue('', 'Attract / Reach', 'single'), 'Attract / Reach');
  assert.equal(toggleChipAnswerValue('Attract / Reach', 'Attract / Reach', 'single'), '');
  assert.equal(
    toggleChipAnswerValue('Custom topic', 'Quick chip', 'text_with_chips'),
    'Quick chip'
  );
});

test('normalizeGeneratedScriptForStudio preserves creativeBrief and existing script identity on Edit Brief', () => {
  const existing = {
    id: 'script-existing-42',
    dayNumber: 9,
    seriesTotal: 30,
    title: 'Old Title',
    subtitle: 'Old Sub',
    category: 'Coffee',
    targetLength: '35s',
    targetDurationSeconds: 35,
    goal: 'Old Goal',
    studioSetup: { framingAndLighting: 'Old Light', bRollNeeded: 'Old BRoll' },
    timeline: [],
    caption: 'Old Caption',
    isFavorite: true,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  } as ScriptBlueprint;

  const updated = normalizeGeneratedScriptForStudio(
    {
      id: 'new-server-id',
      title: 'Boiler Purge Sequence',
      episodeGoal: 'Fix sour morning espresso shots',
      targetDurationSeconds: 45,
      studioSetup: { framingLighting: 'Side key light', bRollNeeded: 'Close-up espresso shot' },
      timeline: [
        {
          section: 'Hook',
          timeSegment: '0:00–0:04',
          targetDurationSeconds: 4,
          spokenScript: 'Your morning shot tastes sour because the group head is cold.',
          visualCue: 'Steam wand purge',
          onScreenText: 'FIX SOUR ESPRESSO',
        },
      ],
      audioDirection: 'Crisp whoosh on steam burst',
      caption: 'Purge for three seconds before locking in.',
      creativeBrief: {
        mode: 'from_scratch',
        answers: { subject: 'Boiler purge sequence' },
        targetDurationSec: 45,
        generatedAt: '2026-12-15T10:00:00.000Z',
      },
    },
    { editingExistingScript: existing }
  );

  assert.equal(updated.id, 'script-existing-42');
  assert.equal(updated.dayNumber, 9);
  assert.equal(updated.isFavorite, true);
  assert.equal(updated.title, 'Boiler Purge Sequence');
  assert.equal(updated.targetDurationSeconds, 45);
  assert.equal(updated.creativeBrief?.targetDurationSec, 45);
  assert.equal(updated.audioDirection, 'Crisp whoosh on steam burst');
  assert.equal(updated.timeline.length, 1);
  assert.equal(updated.timeline[0].targetDurationSeconds, 4);
  assert.match(updated.timeline[0].spokenScript, /cold/);
});

test('normalizeGeneratedScriptForStudio falls back cleanly when only sections are present', () => {
  const normalized = normalizeGeneratedScriptForStudio({
    title: 'Sections Fallback Draft',
    sections: [
      {
        label: 'Hook',
        timecode: '0:00-0:04',
        spoken_line: 'Stop dialing espresso by taste alone.',
        visual_cue: 'Show scale on drip tray',
      },
    ],
  });

  assert.equal(normalized.timeline.length, 1);
  assert.equal(normalized.timeline[0].section, 'Hook');
  assert.equal(normalized.timeline[0].timeSegment, '0:00-0:04');
  assert.equal(normalized.timeline[0].spokenScript, 'Stop dialing espresso by taste alone.');
  assert.match(normalized.full_spoken_script || '', /dialing espresso/);
});

test('sliceProgressiveOptions caps at 3 by default and auto-expands if hidden option is selected', () => {
  const options = ['Idea 1', 'Idea 2', 'Idea 3', 'Idea 4', 'Idea 5'];

  const collapsed = sliceProgressiveOptions(options, false, '', 3);
  assert.deepEqual(collapsed.visibleOptions, ['Idea 1', 'Idea 2', 'Idea 3']);
  assert.equal(collapsed.hiddenCount, 2);
  assert.equal(collapsed.isExpanded, false);

  const selectedVisible = sliceProgressiveOptions(options, false, 'Idea 2', 3);
  assert.equal(selectedVisible.visibleOptions.length, 3);
  assert.equal(selectedVisible.isExpanded, false);

  const selectedHidden = sliceProgressiveOptions(options, false, 'Idea 4', 3);
  assert.deepEqual(selectedHidden.visibleOptions, options);
  assert.equal(selectedHidden.hiddenCount, 0);
  assert.equal(selectedHidden.isExpanded, true);

  const manuallyExpanded = sliceProgressiveOptions(options, true, '', 3);
  assert.deepEqual(manuallyExpanded.visibleOptions, options);
  assert.equal(manuallyExpanded.hiddenCount, 0);
  assert.equal(manuallyExpanded.isExpanded, true);
});

test('isCustomBriefOptionValue detects custom non-preset answers', () => {
  const presets = ['Talking Head + B-Roll', 'Voiceover + B-Roll'];
  assert.equal(isCustomBriefOptionValue('', presets), false);
  assert.equal(isCustomBriefOptionValue('Talking Head + B-Roll', presets), false);
  assert.equal(isCustomBriefOptionValue('Green screen teardown', presets), true);
});

test('computeBriefTabStatus summarizes strict Tab 1 + Tab 2 readiness and optional beat counts accurately', () => {
  const dynamicQuestions = [
    {
      id: 'dq1',
      label: 'Coffee brand',
      question: 'Which roast?',
      whyNeeded: 'Anchor beat 2',
      targetBeatIndex: 2,
      targetBeatLabel: 'Setup',
      quickOptions: [],
    },
    {
      id: 'dq2',
      label: 'Target metric',
      question: 'What yield?',
      whyNeeded: 'Anchor beat 3',
      targetBeatIndex: 3,
      targetBeatLabel: 'Payoff',
      quickOptions: [],
    },
  ];

  const initial = computeBriefTabStatus({
    answers: {},
    dynamicQuestions,
    dynamicAnswers: {},
    targetDurationSec: 35,
    shootStyle: 'Talking Head + B-Roll',
  });
  assert.equal(initial.ideaReady, false);
  assert.equal(initial.hookProofReady, false);
  assert.equal(initial.hookProofFilledCount, 0);
  assert.equal(initial.beatDetailsTotal, 2);
  assert.equal(initial.beatDetailsFilledCount, 0);

  // Subject without Video Goal must NOT mark Tab 1 complete
  const missingGoal = computeBriefTabStatus({
    answers: { subject: 'Channeling fix', hook_angle: 'Stop ruining shots' },
    dynamicQuestions,
    dynamicAnswers: { dq1: 'Light roast Ethiopian' },
    targetDurationSec: 35,
    shootStyle: 'Talking Head + B-Roll',
  });
  assert.equal(missingGoal.ideaReady, false);
  assert.equal(missingGoal.hookProofReady, false);
  assert.equal(missingGoal.hookProofFilledCount, 1);
  assert.equal(missingGoal.beatDetailsTotal, 2);
  assert.equal(missingGoal.beatDetailsFilledCount, 1);

  // Full Tab 1 + Tab 2 marks both tabs complete even when Beat Details are blank
  const ready = computeBriefTabStatus({
    answers: {
      subject: 'Channeling fix',
      video_goal: 'Spark Discussion',
      shoot_style: 'Voiceover + B-Roll',
      hook_angle: 'Stop ruining shots',
      personal_proof: 'Pulled 14 shots on our bottomless portafilter',
    },
    dynamicQuestions,
    dynamicAnswers: {},
    targetDurationSec: 90,
    shootStyle: 'Voiceover + B-Roll',
  });
  assert.equal(ready.ideaReady, true);
  assert.equal(ready.hookProofReady, true);
  assert.equal(ready.hookProofFilledCount, 2);
  assert.equal(ready.beatDetailsFilledCount, 0);
});

test('evaluateBriefGenerationReadiness enforces every required Tab 1 & Tab 2 field while keeping Tab 3 optional', () => {
  const fullAnswers = {
    subject: '90-second cinematography lighting breakdown',
    video_goal: 'Spark Discussion',
    shoot_style: 'Voiceover + B-Roll',
    hook_angle: 'Your B-roll looks flat because you light the subject instead of the shadows.',
    personal_proof: 'Side-by-side comparison from my Sony FX3 studio shoot.',
  };

  // Ready when all 6 required fields (4 in Tab 1 + 2 in Tab 2) are filled, even with zero Tab 3 beat details
  const allReady = evaluateBriefGenerationReadiness({
    answers: fullAnswers,
    targetDurationSec: 90,
    shootStyle: 'Voiceover + B-Roll',
    isGenerating: false,
  });
  assert.equal(allReady.canGenerateScript, true);
  assert.equal(allReady.isIdeaStepComplete, true);
  assert.equal(allReady.isHookAndProofStepComplete, true);
  assert.equal(allReady.hookProofFilledCount, 2);
  assert.deepEqual(allReady.missingFields, []);
  assert.equal(allReady.missingHint, '');

  // Disabled when Idea is empty
  const noIdea = evaluateBriefGenerationReadiness({
    answers: { ...fullAnswers, subject: '   ' },
    targetDurationSec: 90,
    shootStyle: 'Voiceover + B-Roll',
  });
  assert.equal(noIdea.canGenerateScript, false);
  assert.equal(noIdea.isIdeaStepComplete, false);
  assert.ok(noIdea.missingFields.includes('Idea'));
  assert.match(noIdea.missingHint, /Idea/);

  // Disabled when Target Length is invalid/missing
  const noLength = evaluateBriefGenerationReadiness({
    answers: fullAnswers,
    targetDurationSec: 0,
    shootStyle: 'Voiceover + B-Roll',
  });
  assert.equal(noLength.canGenerateScript, false);
  assert.equal(noLength.isIdeaStepComplete, false);
  assert.ok(noLength.missingFields.includes('Target Length'));

  // Disabled when Delivery Format is deselected/empty
  const noDelivery = evaluateBriefGenerationReadiness({
    answers: { ...fullAnswers, shoot_style: '' },
    targetDurationSec: 90,
    shootStyle: '',
  });
  assert.equal(noDelivery.canGenerateScript, false);
  assert.equal(noDelivery.isIdeaStepComplete, false);
  assert.ok(noDelivery.missingFields.includes('Delivery Format'));

  // Disabled when Video Goal is missing
  const noGoal = evaluateBriefGenerationReadiness({
    answers: { ...fullAnswers, video_goal: '' },
    targetDurationSec: 90,
    shootStyle: 'Voiceover + B-Roll',
  });
  assert.equal(noGoal.canGenerateScript, false);
  assert.equal(noGoal.isIdeaStepComplete, false);
  assert.ok(noGoal.missingFields.includes('Video Goal'));

  // Disabled when Opening Hook is missing (Tab 1 complete, Tab 2 1/2)
  const noHook = evaluateBriefGenerationReadiness({
    answers: { ...fullAnswers, hook_angle: '' },
    targetDurationSec: 90,
    shootStyle: 'Voiceover + B-Roll',
  });
  assert.equal(noHook.canGenerateScript, false);
  assert.equal(noHook.isIdeaStepComplete, true);
  assert.equal(noHook.isHookAndProofStepComplete, false);
  assert.equal(noHook.hookProofFilledCount, 1);
  assert.deepEqual(noHook.missingFields, ['Opening Hook']);
  assert.equal(noHook.missingHint, 'Complete Opening Hook to generate');

  // Disabled when Visual Proof is missing (Tab 1 complete, Tab 2 1/2)
  const noProof = evaluateBriefGenerationReadiness({
    answers: { ...fullAnswers, personal_proof: '  ' },
    targetDurationSec: 90,
    shootStyle: 'Voiceover + B-Roll',
  });
  assert.equal(noProof.canGenerateScript, false);
  assert.equal(noProof.isIdeaStepComplete, true);
  assert.equal(noProof.isHookAndProofStepComplete, false);
  assert.equal(noProof.hookProofFilledCount, 1);
  assert.deepEqual(noProof.missingFields, ['Visual Proof']);
  assert.equal(noProof.missingHint, 'Complete Visual Proof to generate');

  // Disabled when BOTH Opening Hook and Visual Proof are missing
  const noHookOrProof = evaluateBriefGenerationReadiness({
    answers: { ...fullAnswers, hook_angle: '', personal_proof: '' },
    targetDurationSec: 90,
    shootStyle: 'Voiceover + B-Roll',
  });
  assert.equal(noHookOrProof.canGenerateScript, false);
  assert.equal(noHookOrProof.missingHint, 'Complete Opening Hook and Visual Proof to generate');

  // Disabled while generation is in-flight even when all fields are filled
  const generating = evaluateBriefGenerationReadiness({
    answers: fullAnswers,
    targetDurationSec: 90,
    shootStyle: 'Voiceover + B-Roll',
    isGenerating: true,
  });
  assert.equal(generating.canGenerateScript, false);
  assert.equal(generating.isIdeaStepComplete, true);
  assert.equal(generating.isHookAndProofStepComplete, true);

  // Pre-filled initialBrief values count toward completion immediately
  const prefilled = resolveInitialBriefState({
    mode: 'from_scratch',
    initialBrief: {
      answers: {
        subject: 'Pre-filled idea',
        video_goal: 'Attract / Reach',
        hook_angle: 'Pre-filled opening hook',
        personal_proof: 'Pre-filled visual proof clip',
      },
      targetDurationSec: 60,
      shootStyle: 'Voiceover + B-Roll',
    },
  });
  const prefilledReadiness = evaluateBriefGenerationReadiness({
    answers: prefilled.answers,
    targetDurationSec: prefilled.targetDurationSec,
    shootStyle: prefilled.shootStyle,
  });
  assert.equal(prefilledReadiness.canGenerateScript, true);
});

test('classifyScriptGenerationError never exposes raw "This operation was aborted" and aligns client timeout > 120s', () => {
  assert.equal(SCRIPT_GENERATE_CLIENT_TIMEOUT_MS, 125_000);

  // Raw DOMException("This operation was aborted") -> friendly timeout message
  const rawAbort = new DOMException('This operation was aborted', 'AbortError');
  const classifiedRaw = classifyScriptGenerationError(rawAbort);
  assert.equal(classifiedRaw.suppressBanner, false);
  assert.equal(classifiedRaw.userMessage, SCRIPT_GENERATE_TIMEOUT_USER_MESSAGE);
  assert.equal(classifiedRaw.userMessage.includes('This operation was aborted'), false);

  // Client timeout signal
  const clientTimeout = classifyScriptGenerationError(rawAbort, {
    abortSource: 'client-timeout',
  });
  assert.equal(clientTimeout.abortSource, 'client-timeout');
  assert.equal(clientTimeout.suppressBanner, false);
  assert.equal(clientTimeout.userMessage, SCRIPT_GENERATE_TIMEOUT_USER_MESSAGE);

  // Server HTTP 504 Vertex timeout
  const serverTimeout = classifyScriptGenerationError(new Error('This operation was aborted'), {
    httpStatus: 504,
    serverAbortSource: 'server-vertex-timeout',
  });
  assert.equal(serverTimeout.abortSource, 'server-vertex-timeout');
  assert.equal(serverTimeout.suppressBanner, false);
  assert.equal(serverTimeout.userMessage, SCRIPT_GENERATE_TIMEOUT_USER_MESSAGE);
  assert.equal(serverTimeout.userMessage.includes('This operation was aborted'), false);

  // Explicit user cancel suppresses red error banner cleanly
  const userCancel = classifyScriptGenerationError(rawAbort, {
    abortSource: 'user-cancel',
  });
  assert.equal(userCancel.abortSource, 'user-cancel');
  assert.equal(userCancel.suppressBanner, true);
});

test('resolveDefaultStoryAngleKey maps Format + Goal to the right adaptive Story Engine angle', () => {
  assert.equal(
    resolveDefaultStoryAngleKey('Voiceover + B-Roll', 'Attract / Reach'),
    'turning_point'
  );
  assert.equal(
    resolveDefaultStoryAngleKey('Talking Head + B-Roll', 'Position / Show Expertise'),
    'visual_proof'
  );
  assert.equal(
    resolveDefaultStoryAngleKey('POV / Walk & Talk', 'Nurture / Build Trust'),
    'friction_mistake'
  );
  assert.equal(
    resolveDefaultStoryAngleKey('Raw 1-Take to Camera', 'Attract / Reach'),
    'friction_mistake'
  );
  assert.equal(
    resolveDefaultStoryAngleKey('Voiceover + B-Roll', 'Spark Discussion'),
    'debatable_take'
  );
  assert.equal(
    resolveDefaultStoryAngleKey('Talking Head + B-Roll', 'Spark Discussion'),
    'debatable_take'
  );
});

test('suggestDefaultEndingStyle offers soft goal/format defaults without forcing selection', () => {
  assert.equal(suggestDefaultEndingStyle('Spark Discussion', 'Talking Head + B-Roll'), 'comment_debate');
  assert.equal(suggestDefaultEndingStyle('Attract / Reach', 'Voiceover + B-Roll'), 'clean_cut');
  assert.equal(suggestDefaultEndingStyle('Attract / Reach', 'Talking Head + B-Roll'), 'loop_to_hook');
  assert.equal(suggestDefaultEndingStyle('Nurture / Build Trust', 'POV / Walk & Talk'), 'clean_cut');
  assert.equal(suggestDefaultEndingStyle('Position / Show Expertise', 'Talking Head + B-Roll'), 'dm_keyword');
});

test('evaluateBriefGenerationReadiness & computeBriefTabStatus enforce Tab 2 Story Angle required gating and keep Tab 3 Polish optional', () => {
  assert.ok(BRIEF_SPARKS_CLIENT_TIMEOUT_MS >= 12_000 && BRIEF_SPARKS_CLIENT_TIMEOUT_MS <= 16_000);

  const missingAngle = evaluateBriefGenerationReadiness({
    answers: {
      subject: 'Why solo travel feels calmer after day 4',
      video_goal: 'Spark Discussion',
      shoot_style: 'Voiceover + B-Roll',
      hook_angle: 'Nobody warns you how weird the first 48 hours of solo travel feel.',
    },
    targetDurationSec: 60,
    shootStyle: 'Voiceover + B-Roll',
    storyAngleKey: 'turning_point',
    storyAngleAnswer: '',
  });
  assert.equal(missingAngle.canGenerateScript, false);
  assert.equal(missingAngle.hookProofFilledCount, 1);
  assert.ok(missingAngle.missingFields.includes('Turning Point'));
  assert.ok(missingAngle.missingHint.includes('Turning Point'));

  const readyWithoutTab3 = evaluateBriefGenerationReadiness({
    answers: {
      subject: 'Why solo travel feels calmer after day 4',
      video_goal: 'Spark Discussion',
      shoot_style: 'Voiceover + B-Roll',
      hook_angle: 'Nobody warns you how weird the first 48 hours of solo travel feel.',
    },
    targetDurationSec: 60,
    shootStyle: 'Voiceover + B-Roll',
    storyAngleKey: 'turning_point',
    storyAngleAnswer: 'Day 4 is when you stop curating every hour and let the city surprise you.',
  });
  assert.equal(readyWithoutTab3.canGenerateScript, true);
  assert.equal(readyWithoutTab3.hookProofFilledCount, 2);

  const tabStatus = computeBriefTabStatus({
    answers: {
      subject: 'Why solo travel feels calmer after day 4',
      video_goal: 'Spark Discussion',
      shoot_style: 'Voiceover + B-Roll',
      hook_angle: 'Nobody warns you how weird the first 48 hours of solo travel feel.',
    },
    dynamicQuestions: [],
    dynamicAnswers: {},
    targetDurationSec: 60,
    shootStyle: 'Voiceover + B-Roll',
    storyAngleKey: 'turning_point',
    storyAngleAnswer: 'Day 4 is when you stop curating every hour and let the city surprise you.',
    endingStyle: 'clean_cut',
    deliveryTone: 'cinematic_calm',
    footageReality: 'existing_broll',
    mustIncludeLine: 'Mention the 6 AM train out of Kyoto',
  });
  assert.equal(tabStatus.ideaReady, true);
  assert.equal(tabStatus.hookProofReady, true);
  assert.equal(tabStatus.polishFilledCount, 4);
});

test('resolveInitialBriefState restores new storyAngle and Tab 3 Polish & Footage fields cleanly', () => {
  const restored = resolveInitialBriefState({
    mode: 'from_scratch',
    initialBrief: {
      answers: {
        subject: 'Slow solo travel in Lisbon',
        video_goal: 'Spark Discussion',
      },
      targetDurationSec: 60,
      shootStyle: 'Voiceover + B-Roll',
      storyAngleKey: 'debatable_take',
      storyAngleAnswer: 'Packing 5 cities into 7 days ruins the trip.',
      endingStyle: 'loop_to_hook',
      deliveryTone: 'sharp_contrarian',
      footageReality: 'existing_broll',
      mustIncludeLine: 'Include the tram 28 B-roll shot',
    },
  });
  assert.equal(restored.storyAngleKey, 'debatable_take');
  assert.equal(restored.storyAngleAnswer, 'Packing 5 cities into 7 days ruins the trip.');
  assert.equal(restored.answers.personal_proof, 'Packing 5 cities into 7 days ruins the trip.');
  assert.equal(restored.endingStyle, 'loop_to_hook');
  assert.equal(restored.deliveryTone, 'sharp_contrarian');
  assert.equal(restored.footageReality, 'existing_broll');
  assert.equal(restored.mustIncludeLine, 'Include the tram 28 B-roll shot');
});

test('compileProvenBlueprintContract produces valid deduplicated contracts across all 10 Proven Blueprints', () => {
  assert.equal(PROVEN_SCRIPT_BLUEPRINTS.length, 10);

  for (const bp of PROVEN_SCRIPT_BLUEPRINTS) {
    const contract = compileProvenBlueprintContract(bp);
    assert.equal(contract.sourceType, 'blueprint');
    assert.ok(contract.structureArchetype.length > 0, `${bp.id} missing archetype`);
    assert.ok(contract.premiseRule.length >= 10, `${bp.id} missing premiseRule`);
    assert.ok(contract.premisePromptQuestion.length >= 10, `${bp.id} missing premisePromptQuestion`);
    assert.ok(contract.beat1HookRule.length >= 10, `${bp.id} missing beat1HookRule`);
    assert.ok(
      contract.requiredSlots.length >= 2 && contract.requiredSlots.length <= 4,
      `${bp.id} expected 2..4 slots, got ${contract.requiredSlots.length}`
    );
    const hookSlotCount = contract.requiredSlots.filter((s) => s.isHookSlot).length;
    assert.ok(hookSlotCount <= 1, `${bp.id} had ${hookSlotCount} hook slots`);
    const requiredCount = contract.requiredSlots.filter((s) => s.required).length;
    assert.ok(requiredCount >= 1 && requiredCount <= 3, `${bp.id} required slot count=${requiredCount}`);

    const beatCount = contract.beatPlan.length;
    assert.ok(beatCount >= 3, `${bp.id} beatPlan too short`);
    const shareSum = contract.beatPlan.reduce((acc, b) => acc + b.targetWordShare, 0);
    assert.ok(Math.abs(shareSum - 1) <= 0.05, `${bp.id} targetWordShare sum=${shareSum}`);

    for (const slot of contract.requiredSlots) {
      for (const beatIdx of slot.powersBeats) {
        assert.ok(
          beatIdx >= 1 && beatIdx <= beatCount,
          `${bp.id}.${slot.slotId} invalid powersBeats index ${beatIdx}`
        );
      }
    }
  }

  const triedContract = compileProvenBlueprintByIdContract('i-tried-x-so-you-dont-have-to');
  assert.ok(triedContract);
  assert.equal(triedContract.structureArchetype, 'experiment_verdict');
  const expSlot = triedContract.requiredSlots.find((s) => s.slotId === 'experiment_commitment');
  assert.ok(expSlot);
  assert.equal(expSlot.isHookSlot, true);
  assert.deepEqual(expSlot.powersBeats, [1, 2]);
  assert.ok(triedContract.requiredSlots.some((s) => s.slotId === 'ugly_middle_dip'));
  assert.ok(triedContract.requiredSlots.some((s) => s.slotId === 'honest_verdict'));

  const bpTried = PROVEN_SCRIPT_BLUEPRINTS.find((b) => b.id === 'i-tried-x-so-you-dont-have-to')!;
  const initialBrief = buildInitialBriefFromProvenBlueprint({ blueprint: bpTried });
  assert.equal(initialBrief.structureArchetype, 'experiment_verdict');
  assert.equal(initialBrief.structureContract?.structureArchetype, 'experiment_verdict');
});

test('shouldShowLegacyReferenceBeatContext enforces Zero-Duplicate-Questions Guard when StructureContract is active', () => {
  const triedContract = compileProvenBlueprintByIdContract('i-tried-x-so-you-dont-have-to');
  const sampleDynamicQs = [
    {
      id: 'q1',
      label: 'Beat 1: High-Cost Commitment',
      question: 'Duplicate question?',
      whyNeeded: 'Legacy context',
      targetBeatIndex: 1,
      targetBeatLabel: 'Commitment Hook',
      quickOptions: [],
    },
  ];
  assert.equal(shouldShowLegacyReferenceBeatContext(triedContract, sampleDynamicQs), false);
  assert.equal(shouldShowLegacyReferenceBeatContext(null, sampleDynamicQs), true);
  assert.equal(shouldShowLegacyReferenceBeatContext(null, []), false);
});

test('evaluateBriefGenerationReadiness & computeBriefTabStatus gate on StructureContract requiredSlots dynamically', () => {
  const triedContract = compileProvenBlueprintByIdContract('i-tried-x-so-you-dont-have-to')!;

  // Hook filled in Tab 2, but missing ugly_middle_dip and honest_verdict required slots
  const partialReadiness = evaluateBriefGenerationReadiness({
    answers: {
      subject: 'I only filmed with a 35mm manual lens for 14 days',
      video_goal: 'Attract / Reach',
      shoot_style: 'Talking Head + B-Roll',
      hook_angle: 'I threw away my zoom lenses for 14 straight days.',
    },
    targetDurationSec: 35,
    shootStyle: 'Talking Head + B-Roll',
    structureContract: triedContract,
    dynamicAnswers: {
      slot_experiment_commitment: 'I threw away my zoom lenses for 14 straight days.',
    },
  });
  assert.equal(partialReadiness.canGenerateScript, false);
  assert.equal(partialReadiness.hasOpeningHook, true);
  assert.equal(partialReadiness.hookProofFilledCount, 1);
  assert.ok(partialReadiness.missingFields.some((f) => /dip|breakdown|middle/i.test(f)));

  const completeDynamicAnswers = {
    slot_experiment_commitment: 'I filmed every client reel with a $90 manual 35mm lens for 14 days.',
    slot_ugly_middle_dip: 'Missed focus on 3 outdoor shots on day 5.',
    slot_honest_verdict: 'Worth keeping for talking-head control; skip for run-and-gun.',
  };

  assert.equal(
    readSlotAnswerFromState(triedContract.requiredSlots[0], {}, completeDynamicAnswers),
    completeDynamicAnswers.slot_experiment_commitment
  );

  const fullReadiness = evaluateBriefGenerationReadiness({
    answers: {
      subject: 'I only filmed with a 35mm manual lens for 14 days',
      video_goal: 'Attract / Reach',
      shoot_style: 'Talking Head + B-Roll',
      hook_angle: completeDynamicAnswers.slot_experiment_commitment,
    },
    targetDurationSec: 35,
    shootStyle: 'Talking Head + B-Roll',
    structureContract: triedContract,
    dynamicAnswers: completeDynamicAnswers,
  });
  assert.equal(fullReadiness.canGenerateScript, true);
  assert.equal(fullReadiness.hookProofFilledCount, 3);

  const tabStatus = computeBriefTabStatus({
    answers: {
      subject: 'I only filmed with a 35mm manual lens for 14 days',
      video_goal: 'Attract / Reach',
      shoot_style: 'Talking Head + B-Roll',
      hook_angle: completeDynamicAnswers.slot_experiment_commitment,
    },
    dynamicQuestions: [
      {
        id: 'legacy_dup',
        label: 'Beat 1',
        question: 'Dup?',
        whyNeeded: 'Dup',
        targetBeatIndex: 1,
        targetBeatLabel: 'Commitment Hook',
        quickOptions: [],
      },
    ],
    dynamicAnswers: completeDynamicAnswers,
    structureContract: triedContract,
    targetDurationSec: 35,
    shootStyle: 'Talking Head + B-Roll',
  });
  assert.equal(tabStatus.hookProofTotalCount, 3);
  assert.equal(tabStatus.hookProofFilledCount, 3);
  assert.equal(tabStatus.beatDetailsTotal, 0);
});

test('normalizeGeneratedScriptForStudio preserves structureArchetype, structureContract, qualityAudit, and initialAiBeatsSnapshot', () => {
  const triedContract = compileProvenBlueprintByIdContract('i-tried-x-so-you-dont-have-to')!;
  const normalized = normalizeGeneratedScriptForStudio({
    title: 'Manual 35mm 14-Day Test',
    structureArchetype: 'experiment_verdict',
    structureContract: triedContract,
    qualityAudit: {
      initialScore: 74,
      finalScore: 91,
      revised: true,
      fixedViolations: ['Beat 1 reframed into explicit experiment commitment'],
      checkedAt: '2026-12-17T00:00:00.000Z',
    },
    initialAiBeatsSnapshot: [
      { index: 1, label: 'Commitment Hook', spokenScript: 'I shot every client reel on manual focus.' },
    ],
    beats: [
      {
        label: 'Commitment Hook',
        startSec: 0,
        endSec: 5,
        spokenText: 'I shot every client reel on manual focus.',
      },
    ],
  });

  assert.equal(normalized.structureArchetype, 'experiment_verdict');
  assert.equal(normalized.structureContract?.contractId, triedContract.contractId);
  assert.equal(normalized.qualityAudit?.revised, true);
  assert.equal(normalized.qualityAudit?.finalScore, 91);
  assert.equal(normalized.initialAiBeatsSnapshot?.length, 1);
  assert.equal(normalized.initialAiBeatsSnapshot?.[0].label, 'Commitment Hook');
});



