import test from 'node:test';
import assert from 'node:assert/strict';
import type { CreatorBrainContext } from './creatorBrain.ts';
import {
  BRIEF_SPARKS_TIMEOUT_MS,
  SCRIPT_GENERATE_ATTEMPT_TIMEOUT_MS,
  SCRIPT_GENERATE_ROUTE_BUDGET_MS,
  buildScriptGenerationPrompt,
  generateBriefQuestions,
  generateDynamicSlotSuggestions,
  generateIdeaLockedBriefSparks,
  generateScriptFromBrief,
  normalizeBriefDurationSec,
  normalizeReferenceVideoBlueprint,
  resolveHookSelection,
  sanitizeDynamicQuestions,
  validateGeneratedScriptOutput,
} from './scriptBriefService.ts';
import {
  clearStructureContractCacheForTests,
  compileStructureContract,
} from './structureCompilerService.ts';
import {
  CRITIC_PASS_THRESHOLD_SCORE,
  computeRuntimeWordBudgetScore,
  gradeScriptAgainstContract,
  runCriticAndBoundedRevisionGate,
} from './scriptCriticService.ts';
import { compileProvenBlueprintByIdContract } from '../src/utils/provenStructureContract.ts';

function buildCleanScriptFixture() {
  return {
    title: 'Why Most Coffee Shops Burn Espresso Before 9 AM',
    episodeGoal: 'Show new cafe owners how water temperature ruins morning shots and how to calibrate quickly.',
    studioSetup: {
      framingLighting: 'Window key light at 45 degrees on Sony ZV-E10, chest-up framing at espresso bar.',
      bRollNeeded:
        'Close-up portafilter extraction, PID thermometer readout at 93C, barista dialing grind collar, golden crema pour.',
    },
    activeOnScreenHook: 'YOUR ESPRESSO TASTES BURNT FOR THIS REASON',
    hookAlternatives: [
      'CHECK THIS NUMBER BEFORE YOUR FIRST SHOT',
      'WHY CAFE SHOTS TURN BITTER BY 9 AM',
      'THE 2-DEGREE FIX FOR SOUR ESPRESSO',
    ],
    timeline: [
      {
        id: 'b1',
        timeSegment: '0:00 – 0:06',
        section: 'Visual Hook',
        spokenScript:
          'If your morning espresso tastes like ash, stop blaming your coffee beans.',
        deliveryNote: 'Direct eye contact, crisp pause after "coffee beans".',
        visualCue: 'Tight close-up pouring thin dark espresso next to crema shot.',
        audioOrCutCue: 'Soft whoosh + hard punch-in cut',
        onScreenText: 'YOUR ESPRESSO TASTES BURNT FOR THIS REASON',
      },
      {
        id: 'b2',
        timeSegment: '0:06 – 0:18',
        section: 'Core Mechanic',
        spokenScript:
          'Most boilers spike past ninety-five degrees Celsius after idling, scorching delicate roast oils instantly.',
        deliveryNote: 'Steady explanatory pace pointing toward machine PID display.',
        visualCue: 'Cut to PID display flashing 97C while purging group head.',
        audioOrCutCue: 'Subtle camera shutter tick on cut',
        onScreenText: 'BOILER TEMP SPIKE',
      },
      {
        id: 'b3',
        timeSegment: '0:18 – 0:29',
        section: 'Practical Fix',
        spokenScript:
          'Flush two seconds of water before locking your portafilter and lock your brew head at ninety-three.',
        deliveryNote: 'Measured rhythmic cadence aligned with two-step demonstration.',
        visualCue: 'Hands flushing group head and locking portafilter in real time.',
        audioOrCutCue: 'Clean bass hit on step lock',
        onScreenText: '93C RESET FLUSH',
      },
      {
        id: 'b4',
        timeSegment: '0:29 – 0:35',
        section: 'Payoff & CTA',
        spokenScript:
          'Pull one shot right after that flush and tell me how much sweeter the finish tastes.',
        deliveryNote: 'Warm direct close while lifting demitasse cup toward lens.',
        visualCue: 'Slow-motion golden tiger-striping espresso pull into ceramic cup.',
        audioOrCutCue: 'Warm chime swell into fade',
        onScreenText: 'TRY THE 2-SECOND FLUSH',
      },
    ],
    socialCaption:
      'Your beans probably are not stale — your group head is running too hot after idle time.\n\nTry a quick two-second purge before locking in at 93C and taste the sweetness return.\n\nComment "DIAL" if you want my morning bar calibration checklist. #specialtycoffee #baristaskills #espresso',
  };
}

function buildMockBrainContext(overrides: Partial<CreatorBrainContext['dna']> = {}): CreatorBrainContext {
  return {
    userId: 'user-verified-1',
    profileId: 'prof-cafe-1',
    taskType: 'script_studio',
    playbook: null,
    personalWinners: [],
    nichePatterns: [],
    playbookStatus: 'empty',
    dna: {
      brandName: 'Roast Craft Studio',
      handle: 'roastcraft',
      primaryNiche: 'Specialty Coffee',
      secondaryNiches: ['Home Barista Gear'],
      nicheAllocationMode: 'weighted',
      subNiches: ['Espresso Calibration'],
      targetAudience: 'Home espresso enthusiasts and cafe founders',
      coreOffers: 'Home Barista Calibration Guide',
      toneOfVoice: 'Calm, practical, tactile craft without hype',
      gearFormat: 'Sony ZV-E10 24mm + window key light',
      nle: 'DaVinci Resolve',
      visualVibe: 'Warm tactile kitchen daylight',
      contentOutputLanguage: 'English',
      wpm: 145,
      tabooWords: ['game-changer', 'secret sauce', 'smash that like button'],
      viralPatternMode: 'respect_and_debate',
      filmingSlots: [],
      publishingFrequency: '4 posts/week',
      creatorMemoryRules: ['Keep camera moves tripod-steady'],
      dislikedFormats: [],
      dislikedStyles: [],
      dislikedArchetypes: [],
      ...overrides,
    },
  };
}

test('validateGeneratedScriptOutput passes a clean, paced, DNA-adapted script', () => {
  const clean = buildCleanScriptFixture();
  const res = validateGeneratedScriptOutput({
    script: clean,
    mode: 'adapt_reference',
    referenceReel: {
      creatorHandle: 'gymbro_creator',
      caption: 'Stop lifting heavy on bench press until you fix elbow flare and shoulder tuck.',
    },
    answers: { subject: 'Fixing burnt morning espresso boiler temperature' },
    tabooWords: ['game-changer', 'secret sauce'],
  });

  assert.equal(res.valid, true, `Expected valid script, got violations: ${res.violations.join('; ')}`);
  assert.deepEqual(res.violations, []);
});

test('validateGeneratedScriptOutput catches every banned placeholder string and bracket stub', () => {
  const cases: Array<{ label: string; mutate: (s: ReturnType<typeof buildCleanScriptFixture>) => void }> = [
    {
      label: 'Rewrite your opening hook',
      mutate: (s) => {
        s.timeline[0].spokenScript = 'Rewrite your opening hook around espresso extraction.';
      },
    },
    {
      label: 'Core points from reference',
      mutate: (s) => {
        s.timeline[1].spokenScript = 'Core points from reference: dial your grind finer.';
      },
    },
    {
      label: 'Lead with the strongest visual/spoken contrast in the first 2 seconds',
      mutate: (s) => {
        s.episodeGoal = 'Lead with the strongest visual/spoken contrast in the first 2 seconds.';
      },
    },
    {
      label: 'Tight 2-second cuts with crisp visual proof',
      mutate: (s) => {
        s.studioSetup.framingLighting = 'Tight 2-second cuts with crisp visual proof';
      },
    },
    {
      label: 'Reference cut rhythm from @',
      mutate: (s) => {
        s.studioSetup.bRollNeeded = 'Reference cut rhythm from @someone_else';
      },
    },
    {
      label: 'Save this breakdown for your next shoot',
      mutate: (s) => {
        s.timeline[3].spokenScript = 'Save this breakdown for your next shoot and follow along.';
      },
    },
    {
      label: 'Inspired by @',
      mutate: (s) => {
        s.socialCaption = 'Inspired by @other_creator — rewrite in your own voice.';
      },
    },
    {
      label: 'Bracket placeholder [insert topic]',
      mutate: (s) => {
        s.title = 'How to master [insert topic] in 30 seconds';
      },
    },
    {
      label: 'Bracket placeholder [Your hook here]',
      mutate: (s) => {
        s.activeOnScreenHook = '[Your opening hook here]';
      },
    },
  ];

  for (const c of cases) {
    const fixture = buildCleanScriptFixture();
    c.mutate(fixture);
    const res = validateGeneratedScriptOutput({ script: fixture });
    assert.equal(res.valid, false, `Expected failure for "${c.label}"`);
    assert.ok(res.violations.length >= 1, `Expected at least 1 violation for "${c.label}"`);
  }
});

test('validateGeneratedScriptOutput catches leaked reference @handle and >40% verbatim caption copy', () => {
  // 1. Handle leak with @
  const leakedAt = buildCleanScriptFixture();
  leakedAt.socialCaption = 'Shot breakdown learned from @rivalcreator on how to flush.';
  const resAt = validateGeneratedScriptOutput({
    script: leakedAt,
    mode: 'adapt_reference',
    referenceReel: {
      creatorHandle: 'rivalcreator',
      caption: 'Five dumbbell mistakes ruining shoulder growth every workout.',
    },
    answers: { subject: 'Espresso water temperature calibration' },
  });
  assert.equal(resAt.valid, false);
  assert.ok(resAt.violations.some((v) => v.includes('@rivalcreator')));

  // 2. Handle leak without @ in spokenText
  const leakedBare = buildCleanScriptFixture();
  leakedBare.timeline[0].spokenScript = 'Today we borrow the exact opener rivalcreator always uses.';
  const resBare = validateGeneratedScriptOutput({
    script: leakedBare,
    mode: 'adapt_reference',
    referenceReel: {
      creatorHandle: '@rivalcreator',
      caption: 'Five dumbbell mistakes ruining shoulder growth every workout.',
    },
    answers: { subject: 'Espresso water temperature calibration' },
  });
  assert.equal(resBare.valid, false);
  assert.ok(resBare.violations.some((v) => v.includes('beat[0].spokenText')));

  // 3. >40% verbatim caption copy when subject is different
  const copiedCaption = buildCleanScriptFixture();
  copiedCaption.socialCaption =
    'Five dumbbell mistakes ruining shoulder growth every workout routine save now.';
  const resCopy = validateGeneratedScriptOutput({
    script: copiedCaption,
    mode: 'adapt_reference',
    referenceReel: {
      creatorHandle: 'fitcoach',
      caption: 'Five dumbbell mistakes ruining shoulder growth every workout routine.',
    },
    answers: { subject: 'Espresso boiler temperature flush calibration' },
  });
  assert.equal(resCopy.valid, false);
  assert.ok(resCopy.violations.some((v) => v.includes('copies') && v.includes('referenceReel.caption')));
});

test('validateGeneratedScriptOutput catches tabooWords, blank deliveryNote, and duplicated episodeGoal', () => {
  // 1. Taboo word violation
  const tabooScript = buildCleanScriptFixture();
  tabooScript.timeline[1].spokenScript = 'This flush trick is a total game-changer for morning shots.';
  const tabooRes = validateGeneratedScriptOutput({
    script: tabooScript,
    tabooWords: ['game-changer', 'secret sauce'],
  });
  assert.equal(tabooRes.valid, false);
  assert.ok(tabooRes.violations.some((v) => v.includes('Taboo phrase violation')));

  // 2. Blank deliveryNote
  const blankDelivery = buildCleanScriptFixture();
  blankDelivery.timeline[2].deliveryNote = '   ';
  const deliveryRes = validateGeneratedScriptOutput({ script: blankDelivery });
  assert.equal(deliveryRes.valid, false);
  assert.ok(deliveryRes.violations.some((v) => v.includes('empty deliveryNote')));

  // 3. episodeGoal duplicated verbatim as a beat spokenText
  const dupGoal = buildCleanScriptFixture();
  dupGoal.timeline[1].spokenScript = dupGoal.episodeGoal;
  const dupRes = validateGeneratedScriptOutput({ script: dupGoal });
  assert.equal(dupRes.valid, false);
  assert.ok(dupRes.violations.some((v) => v.includes('duplicates episodeGoal verbatim')));
});

test('generateBriefQuestions loads DNA strictly for (userId, profileId) and detects caption_and_metrics vs full_dissection', async () => {
  const capturedScopes: Array<{ userId: string; profileId: string }> = [];

  const captionOnlyRes = await generateBriefQuestions(
    {
      userId: 'user-verified-1',
      profileId: 'prof-cafe-1',
      mode: 'adapt_reference',
      referenceReel: {
        id: 'reel-abc',
        creatorHandle: 'barista_pro',
        caption: 'Stop tamping unevenly before locking your espresso handle.',
        views: 185000,
      },
    },
    {
      buildBrainContextFn: async ({ userId, profileId }) => {
        capturedScopes.push({ userId, profileId });
        return buildMockBrainContext();
      },
      lookupReferenceSignalsFn: async () => ({
        caption: 'Stop tamping unevenly before locking your espresso handle.',
        transcript: '',
        aiBreakdown: null,
        viralPatternMechanics: null,
        durationSec: 32,
        views: 185000,
        likes: null,
        comments: null,
        outlierMultiplier: 4.2,
        creatorHandle: 'barista_pro',
        title: 'Stop tamping unevenly',
        shortcode: 'ABC123',
        hasDissection: false,
      }),
      callStructuredAiFn: async () => ({
        referenceBlueprint: {
          whyItWorked: 'Opens on a direct equipment callout that triggers instant self-diagnosis.',
          hookMechanic: 'Direct mistake callout',
          beatRhythm: ['Visual Hook', 'Root Cause', 'Quick Fix', 'Result Close'],
          recommendedDurationSec: 32,
          analysisDepth: 'full_dissection', // service must clamp to caption_and_metrics when hasDissection is false
        },
        questions: [
          {
            id: 'subject',
            label: 'Topic Focus',
            prompt: 'Which espresso step are we diagnosing?',
            required: true,
            selectionMode: 'text_with_chips',
            quickOptions: ['Boiler temp flush', 'Grind retention waste', 'Channeling check'],
          },
        ],
      }),
    }
  );

  assert.deepEqual(capturedScopes, [{ userId: 'user-verified-1', profileId: 'prof-cafe-1' }]);
  assert.equal(captionOnlyRes.ok, true);
  assert.equal(captionOnlyRes.referenceBlueprint?.analysisDepth, 'metadata_only');
  assert.equal(captionOnlyRes.referenceBlueprint?.recommendedDurationSec, 35);
  assert.equal(captionOnlyRes.questions.length, 5);
  assert.equal(captionOnlyRes.questions[0].id, 'subject');
  assert.equal(captionOnlyRes.questions[0].required, true);
  assert.equal(captionOnlyRes.dnaSnapshot.primaryNiche, 'Specialty Coffee');

  const scratchRes = await generateBriefQuestions(
    {
      userId: 'user-verified-1',
      profileId: 'prof-cafe-1',
      mode: 'from_scratch',
      initialIdea: 'Morning boiler purge ritual',
    },
    {
      buildBrainContextFn: async () => buildMockBrainContext(),
      callStructuredAiFn: async () => ({
        questions: [],
      }),
    }
  );
  assert.equal(scratchRes.referenceBlueprint, null);
  assert.equal(scratchRes.questions.length, 5);
});

test('generateScriptFromBrief runs automatic corrective retry on validation failure and outputs clean ScriptBlueprint + creativeBrief', async () => {
  let aiCallCount = 0;
  let retryPromptSawViolations = false;
  const clean = buildCleanScriptFixture();

  const result = await generateScriptFromBrief(
    {
      userId: 'user-verified-1',
      profileId: 'prof-cafe-1',
      mode: 'adapt_reference',
      referenceReel: {
        id: 'reel-1',
        shortcode: 'XYZ999',
        creatorHandle: 'otherguy',
        caption: 'Stop skipping warmups on bench press.',
      },
      referenceBlueprint: normalizeReferenceVideoBlueprint({
        whyItWorked: 'Immediate contrast callout.',
        hookMechanic: 'Direct callout',
        beatRhythm: ['Hook', 'Cause', 'Fix', 'Close'],
        recommendedDurationSec: 35,
        analysisDepth: 'metadata_only',
      }),
      answers: {
        subject: 'Flushing espresso boiler temperature before pulling morning shots',
        video_goal: 'Position / Show Expertise',
      },
      targetDurationSec: 35,
      shootStyle: 'Talking Head + B-Roll',
    },
    {
      buildBrainContextFn: async () => buildMockBrainContext(),
      callStructuredAiFn: async ({ prompt }) => {
        aiCallCount += 1;
        if (aiCallCount === 1) {
          // Deliberately fail attempt 1 with banned placeholder + reference leak
          return {
            title: 'Adapted from @otherguy',
            episodeGoal: 'Fix espresso temperature',
            studioSetup: {
              framingLighting: 'Tight 2-second cuts with crisp visual proof',
              bRollNeeded: 'Reference cut rhythm from @otherguy',
            },
            activeOnScreenHook: 'Rewrite your opening hook',
            hookAlternatives: ['Alt 1', 'Alt 2', 'Alt 3'],
            beats: [
              {
                label: 'Hook',
                startSec: 0,
                endSec: 8,
                spokenText: 'Rewrite your opening hook around temperature.',
                deliveryNote: '',
                visualDirection: 'Close up',
                audioOrCutCue: 'Whoosh',
                onScreenText: 'HOOK',
              },
            ],
            socialCaption: 'Inspired by @otherguy — rewrite in your own voice.',
          };
        }

        if (prompt.includes('CRITICAL CORRECTIVE RETRY') && prompt.includes('@otherguy')) {
          retryPromptSawViolations = true;
        }
        return {
          title: clean.title,
          episodeGoal: clean.episodeGoal,
          studioSetup: clean.studioSetup,
          activeOnScreenHook: clean.activeOnScreenHook,
          hookAlternatives: clean.hookAlternatives,
          beats: clean.timeline.map((b, i) => ({
            label: b.section,
            startSec: i * 8,
            endSec: (i + 1) * 8,
            spokenText: b.spokenScript,
            deliveryNote: b.deliveryNote,
            visualDirection: b.visualCue,
            audioOrCutCue: b.audioOrCutCue,
            onScreenText: b.onScreenText,
          })),
          socialCaption: clean.socialCaption,
        };
      },
    }
  );

  assert.equal(aiCallCount, 2);
  assert.equal(retryPromptSawViolations, true);
  assert.equal(result.validationPassed, true);
  assert.equal(result.retriedForValidation, true);
  assert.equal(result.script.targetDurationSeconds, 35);
  assert.equal(result.script.creativeBrief.mode, 'adapt_reference');
  assert.equal(result.script.creativeBrief.targetDurationSec, 35);
  assert.equal(result.script.timeline.length, 4);
  const lastBeat = result.script.timeline[result.script.timeline.length - 1];
  assert.ok(lastBeat.timeSegment.endsWith('0:35'), `Expected final segment to end at 0:35, got ${lastBeat.timeSegment}`);
});

test('normalizeBriefDurationSec enforces allowed values and defaults cleanly', () => {
  assert.equal(normalizeBriefDurationSec(undefined), 35);
  assert.equal(normalizeBriefDurationSec(20), 20);
  assert.equal(normalizeBriefDurationSec('60'), 60);
  assert.equal(normalizeBriefDurationSec(90), 90);
  assert.equal(normalizeBriefDurationSec(42), null);
});

test('normalizeReferenceVideoBlueprint handles full_multimodal, transcript_only, and metadata_only cleanly without dropping fields', () => {
  const multimodal = normalizeReferenceVideoBlueprint(
    {
      analysisDepth: 'full_multimodal',
      spokenTranscript: 'Stop pouring scalding water over light roast beans.',
      hook: {
        openingLine: 'Stop pouring scalding water over light roast beans.',
        visualHook: 'Macro steam shot over portafilter',
        mechanicType: 'Immediate Mistake Interrupt',
        firstThreeSecondsAction: 'Creator pulls cup away mid-pour and points to 98C readout',
        whyItStopsScroll: 'Visual interrupt plus immediate loss aversion',
      },
      beatSkeleton: [
        {
          index: 1,
          label: 'Visual Interrupt Hook',
          purpose: 'Stop scroll with physical gesture + mistake callout',
          durationRatio: 0.15,
          wordRatio: 0.15,
          emotionalShift: 'Scroll -> surprise',
        },
        {
          index: 2,
          label: 'Hidden Mechanism',
          purpose: 'Explain why 98C scorches aromatics',
          durationRatio: 0.3,
          wordRatio: 0.3,
          emotionalShift: 'Surprise -> recognition',
        },
        {
          index: 3,
          label: 'Live Fix Demo',
          purpose: 'Show 3-second purge lowering temp to 93C',
          durationRatio: 0.35,
          wordRatio: 0.35,
          emotionalShift: 'Recognition -> clarity',
          requiredCreatorSlot: 'Specific temperature or gear setting used by creator',
        },
        {
          index: 4,
          label: 'Taste Payoff & Save CTA',
          purpose: 'Reveal sweeter crema and prompt comment',
          durationRatio: 0.2,
          wordRatio: 0.2,
          emotionalShift: 'Clarity -> action',
        },
      ],
      storytellingAndRetention: {
        techniques: ['Loss-aversion opener', 'Live physical proof'],
        openLoops: ['What exact temperature unlocks sweetness?'],
        patternInterrupts: ['Cut to close-up digital thermometer'],
        pacingRhythm: 'Fast 2.5s visual cuts',
        tonalRegister: 'Direct barista-to-barista candor',
      },
      visualGrammar: {
        framingAndBalance: 'Chest-up A-cam alternating with overhead macro B-roll',
        cutRhythm: 'Cut on every clause shift',
        onScreenTextUsage: '3-word bold uppercase emphasis captions',
        lightingAndEnvironment: 'Warm morning window side-key',
        audioSfxMusicCues: 'Steam hiss foley + subtle pop on thermometer reveal',
      },
      cta: {
        type: 'Comment keyword / save prompt',
        wordingPattern: 'Drop your morning brew temp below and save this check.',
      },
      recommendedDurationSec: 34,
    },
    { hasAttachedVideoMedia: true }
  );

  assert.equal(multimodal.analysisDepth, 'full_multimodal');
  assert.equal(multimodal.beatSkeleton.length, 4);
  assert.equal(multimodal.hook.mechanicType, 'Immediate Mistake Interrupt');
  assert.equal(multimodal.visualGrammar.cutRhythm, 'Cut on every clause shift');
  assert.equal(multimodal.cta.type, 'Comment keyword / save prompt');
  assert.equal(multimodal.recommendedDurationSec, 35);

  const transcriptOnly = normalizeReferenceVideoBlueprint(
    {
      analysisDepth: 'full_multimodal', // must honestly downgrade to transcript_only when no video/dissection
      hook: { openingLine: 'Here is why your shots taste sour.' },
      beatRhythm: ['Hook', 'Diagnosis', 'Calibration', 'Close'],
    },
    {
      signals: {
        transcript: 'Here is why your morning espresso shots taste sour even with expensive beans.',
        caption: 'Espresso tip',
        aiBreakdown: null,
        viralPatternMechanics: null,
      },
      hasAttachedVideoMedia: false,
    }
  );
  assert.equal(transcriptOnly.analysisDepth, 'transcript_only');
  assert.ok(transcriptOnly.spokenTranscript.includes('expensive beans'));
  assert.equal(transcriptOnly.beatSkeleton.length, 4);
  assert.ok(transcriptOnly.visualGrammar.framingAndBalance.length > 10);
  assert.ok(transcriptOnly.cta.wordingPattern.length > 10);

  const metadataOnly = normalizeReferenceVideoBlueprint(
    {
      spokenTranscript: 'Fabricated quote that must never survive metadata_only',
    },
    {
      signals: {
        transcript: '',
        caption: '3 morning brew habits that changed my cafe workflow.',
        aiBreakdown: null,
        viralPatternMechanics: null,
      },
      hasAttachedVideoMedia: false,
    }
  );
  assert.equal(metadataOnly.analysisDepth, 'metadata_only');
  assert.ok(
    !metadataOnly.spokenTranscript.includes('Fabricated quote'),
    'metadata_only must never keep fabricated spoken quotes'
  );
  assert.ok(metadataOnly.beatSkeleton.length >= 3);
  assert.ok(metadataOnly.storytellingAndRetention.techniques.length >= 1);
  assert.ok(metadataOnly.visualGrammar.cutRhythm.length > 0);
  assert.ok(metadataOnly.cta.type.length > 0);
});

test('resolveHookSelection accurately distinguishes hook_bank, custom, and reference_default and enforces blueprint.hook on fallback', () => {
  const blueprint = normalizeReferenceVideoBlueprint({
    analysisDepth: 'full_multimodal',
    hook: {
      openingLine: 'Everyone gets this first 3 seconds wrong.',
      visualHook: 'Sudden hand freeze over grinder hopper',
      mechanicType: 'Contrarian Physical Interrupt',
      firstThreeSecondsAction: 'Stop mid-action and lock eye contact with lens',
      whyItStopsScroll: 'Breaks physical expectation immediately',
    },
  });

  const bankResolved = resolveHookSelection({
    mode: 'adapt_reference',
    referenceBlueprint: blueprint,
    hookSelectionMode: 'hook_bank',
    selectedHookBankItem: {
      id: 'hook-003',
      text: 'I compressed 5 years of barista calibration into these 3 exact steps.',
      category: 'Speed-Teach & Compressed Value',
    },
    answers: {
      hook_angle: 'I compressed 5 years of barista calibration into these 3 exact steps.',
    },
  });
  assert.equal(bankResolved.mode, 'hook_bank');
  assert.ok(bankResolved.promptInstruction.includes('HOOK BANK OVERRIDE'));
  assert.ok(bankResolved.promptInstruction.includes('compressed 5 years'));

  const customResolved = resolveHookSelection({
    mode: 'adapt_reference',
    referenceBlueprint: blueprint,
    hookSelectionMode: 'custom',
    answers: {
      hook_angle: 'Your cafe loses 40% of flavor before the cup hits the saucer.',
    },
  });
  assert.equal(customResolved.mode, 'custom');
  assert.ok(customResolved.promptInstruction.includes('CUSTOM CREATOR OVERRIDE'));

  const defaultResolved = resolveHookSelection({
    mode: 'adapt_reference',
    referenceBlueprint: blueprint,
    answers: {
      subject: 'Morning espresso calibration',
    },
  });
  assert.equal(defaultResolved.mode, 'reference_default');
  assert.ok(defaultResolved.promptInstruction.includes('REFERENCE_DEFAULT'));
  assert.ok(defaultResolved.promptInstruction.includes('Contrarian Physical Interrupt'));
  assert.ok(defaultResolved.promptInstruction.includes('Sudden hand freeze over grinder hopper'));
});

test('sanitizeDynamicQuestions caps at 0-3, preserves whyNeeded + targetBeatLabel, and buildScriptGenerationPrompt maps answered + skipped slots + full blueprint', () => {
  const blueprint = normalizeReferenceVideoBlueprint({
    analysisDepth: 'full_multimodal',
    hook: {
      openingLine: 'I wasted $400 before learning this one setting.',
      visualHook: 'Holding receipts next to espresso gauge',
      mechanicType: 'Costly Lesson Confessional',
      firstThreeSecondsAction: 'Drop receipts on counter and point to gauge',
      whyItStopsScroll: 'Specific dollar loss + tangible prop',
    },
    beatSkeleton: [
      {
        index: 1,
        label: 'Costly Hook',
        purpose: 'Establish real personal stakes',
        durationRatio: 0.2,
        wordRatio: 0.2,
        emotionalShift: 'Scroll -> intrigue',
      },
      {
        index: 2,
        label: 'Before vs After Moment',
        purpose: 'Contrast broken routine with fixed workflow',
        durationRatio: 0.35,
        wordRatio: 0.35,
        emotionalShift: 'Intrigue -> empathy',
        requiredCreatorSlot: 'Concrete before vs after comparison',
      },
      {
        index: 3,
        label: 'Exact Mechanism Demo',
        purpose: 'Show the real tool/setting used',
        durationRatio: 0.3,
        wordRatio: 0.3,
        emotionalShift: 'Empathy -> clarity',
        requiredCreatorSlot: 'Specific tool or setting name',
      },
      {
        index: 4,
        label: 'Direct Save CTA',
        purpose: 'Close with crisp takeaway',
        durationRatio: 0.15,
        wordRatio: 0.15,
        emotionalShift: 'Clarity -> save',
      },
    ],
    storytellingAndRetention: {
      techniques: ['Confessional stakes', 'Visual contrast pivot'],
      openLoops: ['Which single setting stopped the waste?'],
      patternInterrupts: ['Drop prop on beat 1'],
      pacingRhythm: 'Punchy 3-second visual rhythm',
      tonalRegister: 'Candid and practical',
    },
    visualGrammar: {
      framingAndBalance: 'Tight chest-up A-cam with tactile hand inserts',
      cutRhythm: 'Cut cleanly at every beat shift',
      onScreenTextUsage: 'Bold 2-4 word anchor labels',
      lightingAndEnvironment: 'Warm directional side light',
      audioSfxMusicCues: 'Soft pop SFX on key numbers',
    },
    cta: {
      type: 'Save + Comment',
      wordingPattern: 'Save this before tomorrow morning and comment your setup.',
    },
  });

  // 0 extra questions returns cleanly empty without padding
  assert.deepEqual(sanitizeDynamicQuestions([], blueprint, []), []);

  // >3 candidate questions must cap strictly to 3 and strip core ID collisions
  const sanitized = sanitizeDynamicQuestions(
    [
      {
        id: 'subject', // collides with core Q1 -> must be rejected
        label: 'Duplicate subject',
        question: 'What is your topic for this video?',
        whyNeeded: 'Duplicate',
        targetBeatIndex: 1,
        targetBeatLabel: 'Costly Hook',
        quickOptions: ['A', 'B'],
      },
      {
        id: 'before_after_pair',
        label: 'Your Before vs After Result',
        question: 'What concrete before-and-after change happened in your workflow?',
        whyNeeded: 'Beat 2 relies on a real before/after contrast to land the emotional shift.',
        targetBeatIndex: 2,
        targetBeatLabel: 'Before vs After Moment',
        quickOptions: ['Sour 18s pulls -> balanced 28s pulls', '45m prep -> 12m prep'],
      },
      {
        id: 'specific_tool',
        label: 'Exact Tool or Setting',
        question: 'Which exact tool, setting, or parameter fixed the issue?',
        whyNeeded: 'Beat 3 demonstrates a tangible fix rather than generic advice.',
        targetBeatIndex: 3,
        targetBeatLabel: 'Exact Mechanism Demo',
        quickOptions: ['93C PID flush', '18g precision basket'],
      },
      {
        id: 'extra_3',
        label: 'Biggest Audience Objection',
        question: 'What excuse do viewers usually give before trying this?',
        whyNeeded: 'Pre-handles skepticism before the CTA close.',
        targetBeatIndex: 4,
        targetBeatLabel: 'Direct Save CTA',
        quickOptions: ['Too slow during rush'],
      },
      {
        id: 'extra_4_must_be_capped',
        label: 'Fourth Question',
        question: 'This fourth question should be dropped by the 3-question cap.',
        whyNeeded: 'Should not appear',
        targetBeatIndex: 4,
        targetBeatLabel: 'Direct Save CTA',
        quickOptions: ['Dropped'],
      },
    ],
    blueprint,
    ['hustle']
  );

  assert.equal(sanitized.length, 3);
  assert.equal(sanitized[0].id, 'before_after_pair');
  assert.equal(sanitized[0].targetBeatLabel, 'Before vs After Moment');
  assert.ok(sanitized[0].whyNeeded.includes('before/after contrast'));

  const hookResolution = resolveHookSelection({
    mode: 'adapt_reference',
    referenceBlueprint: blueprint,
    answers: { subject: 'Dialing morning espresso water temperature' },
  });

  const prompt = buildScriptGenerationPrompt({
    brainCtx: buildMockBrainContext(),
    mode: 'adapt_reference',
    referenceReel: { creatorHandle: 'ref_creator' },
    referenceBlueprint: blueprint,
    answers: {
      subject: 'Dialing morning espresso water temperature',
      video_goal: 'Position / Show Expertise',
      personal_proof: 'Tested 24 morning shots on our La Marzocco line',
    },
    hookResolution,
    dynamicQuestions: sanitized,
    dynamicAnswers: {
      before_after_pair: 'Went from bitter 97C first pulls to sweet balanced 93C shots',
      // specific_tool intentionally skipped!
      // extra_3 intentionally skipped!
    },
    targetDurationSec: 35,
    shootStyle: 'Talking Head + B-Roll',
  });

  // Verify full blueprint, DNA, reference_default hook mandate, answered dynamic slot, and skipped no-fabrication guardrail
  assert.ok(prompt.includes('HOOK SELECTION MODE: REFERENCE_DEFAULT'));
  assert.ok(prompt.includes('Costly Lesson Confessional'));
  assert.ok(prompt.includes('ORDERED BEAT SKELETON'));
  assert.ok(prompt.includes('[Before vs After Moment]'));
  assert.ok(prompt.includes('STORYTELLING & RETENTION ARCHITECTURE'));
  assert.ok(prompt.includes('Which single setting stopped the waste?'));
  assert.ok(prompt.includes('VISUAL GRAMMAR & PRODUCTION CUES'));
  assert.ok(prompt.includes('Tight chest-up A-cam with tactile hand inserts'));
  assert.ok(prompt.includes('CTA ARCHITECTURE'));
  assert.ok(prompt.includes('Save this before tomorrow morning'));
  assert.ok(prompt.includes('Specialty Coffee')); // Creator DNA
  assert.ok(prompt.includes('Went from bitter 97C first pulls to sweet balanced 93C shots'));
  assert.ok(prompt.includes('SKIPPED BY CREATOR'));
  assert.ok(prompt.includes('DO NOT fabricate fake personal history'));
});

test('generateBriefQuestions forwards avoidRecentAngles, filters repeated sparks, and reuses existingBlueprint on refreshSparksOnly', async () => {
  let capturedPrompt = '';
  const existingBlueprint = normalizeReferenceVideoBlueprint({
    analysisDepth: 'full_multimodal',
    hook: { mechanicType: 'Contrarian Opener' },
  });

  const res = await generateBriefQuestions(
    {
      userId: 'user-verified-1',
      profileId: 'prof-cafe-1',
      mode: 'adapt_reference',
      referenceReel: {
        shortcode: 'REUSE1',
        creatorHandle: 'other_barista',
        caption: 'Stop making cold brew wrong.',
      },
      avoidRecentAngles: ['Already shown espresso mistake angle'],
      existingBlueprint,
      refreshSparksOnly: true,
    },
    {
      buildBrainContextFn: async () => buildMockBrainContext(),
      callStructuredAiFn: async ({ prompt }) => {
        capturedPrompt = prompt;
        return {
          questions: [
            {
              id: 'subject',
              label: 'Subject',
              prompt: 'Pick a fresh angle',
              required: true,
              selectionMode: 'text_with_chips',
              quickOptions: [
                'Already shown espresso mistake angle', // must be filtered deterministically
                'Why our cafe switched to 92C bloom water',
                'Behind the scenes: 6 AM dial-in checklist',
                'Unpopular opinion: expensive grinders matter less than fresh burrs',
              ],
            },
          ],
          dynamicQuestions: [],
        };
      },
    }
  );

  assert.ok(capturedPrompt.includes('ANTI-REPETITION BLACKLIST'));
  assert.ok(capturedPrompt.includes('Already shown espresso mistake angle'));
  assert.equal(res.referenceBlueprint?.hook.mechanicType, 'Contrarian Opener');
  const subjectQ = res.questions.find((q) => q.id === 'subject');
  assert.ok(subjectQ);
  assert.ok(
    !subjectQ.quickOptions.includes('Already shown espresso mistake angle'),
    'Repeated spark from avoidRecentAngles must be filtered out'
  );
  assert.ok(subjectQ.quickOptions.includes('Why our cafe switched to 92C bloom water'));
});

test('generateBriefQuestions uses fast minimal thinking without nested responseSchema, injects Creator DNA, and returns additionalQuestions', async () => {
  const { resolveTaskTierAndCascade, TIER_2_CREATIVE_MODEL } = await import(
    '../src/services/aiRouter.ts'
  );
  const { BRIEF_QUESTIONS_TIMEOUT_MS, buildBriefCreatorDnaPayload } = await import(
    '../src/utils/scriptBriefModalUtils.ts'
  );

  // 1. Verify frontend timeout is >= 45s and buildBriefCreatorDnaPayload extracts live Creator DNA
  assert.ok(
    BRIEF_QUESTIONS_TIMEOUT_MS >= 45_000,
    `Expected >= 45000ms frontend timeout, got ${BRIEF_QUESTIONS_TIMEOUT_MS}`
  );
  const clientDna = buildBriefCreatorDnaPayload({
    propCreatorDna: {
      brandName: 'Roast Craft Studio',
      handle: '@roastcraft',
      primaryNiche: 'Specialty Coffee',
      secondaryNiches: ['Home Barista Gear'],
      toneOfVoice: 'Calm, tactile craft without hype',
      gearFormat: 'Sony ZV-E10 24mm + natural daylight',
      coreOffers: 'Home Barista Calibration Guide',
      tabooWords: ['game-changer', 'secret sauce'],
    },
    aiContext: {
      avoidList: ['hustle'],
      visualFramingGuidance: 'Warm moody espresso bar macro shots',
    },
    creatorMemory: {
      rules: [{ text: 'Always show the real espresso shot timer on screen', active: true }],
    },
  });
  assert.equal(clientDna.primaryNiche, 'Specialty Coffee');
  assert.equal(clientDna.toneOfVoice, 'Calm, tactile craft without hype');
  assert.equal(clientDna.gearFormat, 'Sony ZV-E10 24mm + natural daylight');
  assert.ok(Array.isArray(clientDna.tabooWords));
  assert.ok((clientDna.tabooWords as string[]).includes('game-changer'));
  assert.ok((clientDna.tabooWords as string[]).includes('hustle'));

  // 2. Verify AI router fast interactive path routes to Flash + low (lowest supported level on 3.8-flash) even on vertex_power
  const fastRoute = resolveTaskTierAndCascade('questions', {
    routingProfile: 'vertex_power',
    reasoningOverride: 'minimal',
  });
  assert.equal(fastRoute.primaryModel, TIER_2_CREATIVE_MODEL);
  assert.equal(fastRoute.primaryThinking, 'low');

  // 3. Verify generateBriefQuestions injects creatorDna, omits nested responseSchema, uses minimal thinking + 45s timeout, and returns additionalQuestions
  let capturedBrainCreatorDna: Record<string, unknown> | null | undefined;
  let capturedCallArgs: {
    task?: string;
    reasoningOverride?: string;
    responseSchema?: Record<string, unknown>;
    timeoutMs?: number;
    prompt?: string;
  } = {};

  const res = await generateBriefQuestions(
    {
      userId: 'user-verified-1',
      profileId: 'prof-cafe-1',
      mode: 'adapt_reference',
      creatorDna: clientDna,
      referenceReel: {
        shortcode: 'FAST01',
        creatorHandle: 'ref_storyteller',
        caption: 'I moved cities with one backpack and rebuilt my studio from scratch.',
        transcript:
          'Two years ago I quit my agency job, moved to Lisbon with one camera, and landed my first three clients in 30 days.',
        durationSec: 40,
        views: 420000,
      },
    },
    {
      buildBrainContextFn: async (args) => {
        capturedBrainCreatorDna = args.creatorDna;
        return buildMockBrainContext({
          primaryNiche: String(args.creatorDna?.primaryNiche || 'Specialty Coffee'),
          toneOfVoice: String(args.creatorDna?.toneOfVoice || 'Calm, tactile craft without hype'),
          gearFormat: String(args.creatorDna?.gearFormat || 'Sony ZV-E10 24mm'),
        });
      },
      lookupReferenceSignalsFn: async () => ({
        caption: 'I moved cities with one backpack and rebuilt my studio from scratch.',
        transcript:
          'Two years ago I quit my agency job, moved to Lisbon with one camera, and landed my first three clients in 30 days.',
        aiBreakdown: null,
        viralPatternMechanics: null,
        durationSec: 40,
        views: 420000,
        likes: null,
        comments: null,
        outlierMultiplier: 5.4,
        creatorHandle: 'ref_storyteller',
        title: 'Rebuilding from scratch',
        shortcode: 'FAST01',
        videoUrl: 'https://pub-example.r2.dev/videos/FAST01.mp4',
        hasDissection: true,
      }),
      callStructuredAiFn: async (args) => {
        capturedCallArgs = args;
        return {
          referenceBlueprint: {
            analysisDepth: 'transcript_only',
            whyItWorked: 'Opens with a high-stakes personal pivot and concrete 30-day payoff.',
            hookMechanic: 'Personal Turning-Point Confessional',
            beatRhythm: ['Turning Point Hook', 'Old Struggle', 'Single Constraint Shift', '30-Day Payoff'],
            recommendedDurationSec: 45,
            spokenTranscript:
              'Two years ago I quit my agency job, moved to Lisbon with one camera, and landed my first three clients in 30 days.',
            hook: {
              openingLine: 'Two years ago I quit my agency job...',
              visualHook: 'Single-bag desk setup reveal',
              mechanicType: 'Personal Turning-Point Confessional',
              firstThreeSecondsAction: 'States exact pivot + constraint within 3 seconds',
              whyItStopsScroll: 'Specific stakes and constraint curiosity',
            },
            beatSkeleton: [
              {
                index: 1,
                label: 'Turning Point Hook',
                purpose: 'Name the exact personal leap and constraint',
                durationRatio: 0.2,
                wordRatio: 0.2,
                emotionalShift: 'Scroll -> intrigue',
              },
              {
                index: 2,
                label: 'Old Struggle',
                purpose: 'Reveal what broke before the change',
                durationRatio: 0.25,
                wordRatio: 0.25,
                emotionalShift: 'Intrigue -> empathy',
                requiredCreatorSlot: 'Creator personal past mistake or pivot location',
              },
              {
                index: 3,
                label: 'Single Constraint Shift',
                purpose: 'Explain the focused rule that changed results',
                durationRatio: 0.35,
                wordRatio: 0.35,
                emotionalShift: 'Empathy -> clarity',
              },
              {
                index: 4,
                label: '30-Day Payoff',
                purpose: 'Land concrete outcome and save CTA',
                durationRatio: 0.2,
                wordRatio: 0.2,
                emotionalShift: 'Clarity -> inspiration',
              },
            ],
            storytellingAndRetention: {
              techniques: ['Time-anchored confessional', 'Constraint-driven turnaround'],
              openLoops: ['How did one simple setup turn around the business?'],
              patternInterrupts: ['Cut from chaotic old bar to calm 1-machine workflow'],
              pacingRhythm: 'Measured storytelling beats',
              tonalRegister: 'Grounded candid reflection',
            },
            visualGrammar: {
              framingAndBalance: 'Warm daylight chest-up A-cam + tactile espresso B-roll',
              cutRhythm: 'Cut cleanly on story milestones',
              onScreenTextUsage: 'Short timeline stamps (DAY 1, DAY 30)',
              lightingAndEnvironment: 'Natural morning window light',
              audioSfxMusicCues: 'Subtle café ambience bed',
            },
            cta: {
              type: 'Story reflection comment prompt',
              wordingPattern: 'Comment where you are rebuilding your morning workflow right now.',
            },
          },
          questions: [
            {
              id: 'subject',
              label: 'Exact Subject / Takeaway',
              prompt: 'Which real coffee craft turning point fits this story arc?',
              required: true,
              selectionMode: 'text_with_chips',
              quickOptions: [
                'How cutting our espresso menu to 3 drinks saved our morning rush',
                'The week I rebuilt my home espresso bar with just a ZV-E10 and one grinder',
                'Why ditching dark roasts doubled repeat local regulars in 30 days',
                'Behind the scenes: the 6 AM calibration mistake that cost us 20 ruined shots',
              ],
            },
            {
              id: 'hook_angle',
              label: 'Opening Hook Angle',
              prompt: 'Pick a hook tailored to your Roast Craft voice',
              required: false,
              selectionMode: 'text_with_chips',
              quickOptions: [
                'Two years ago I pulled the worst espresso shot of my career in front of a regular',
                'I stripped my entire morning bar down to one grinder and one recipe',
                'Most home baristas spend $2,000 on gear before fixing this one 5-second habit',
              ],
            },
          ],
          additionalQuestions: [
            {
              id: 'personal_turning_point_place',
              label: 'Where Did This Turning Point Happen?',
              question:
                'Which specific cafe bar, kitchen counter, or milestone moment sparked this shift in your coffee workflow?',
              whyNeeded:
                'Beat 2 ("Old Struggle") requires a real personal setting so the story feels lived-in instead of generic.',
              targetBeatIndex: 2,
              targetBeatLabel: 'Old Struggle',
              quickOptions: [
                'My tiny apartment counter with a single-boiler machine',
                'Opening week at our first specialty bar',
              ],
            },
          ],
        };
      },
    }
  );

  assert.equal(capturedBrainCreatorDna?.primaryNiche, 'Specialty Coffee');
  assert.equal(capturedCallArgs.task, 'questions');
  assert.equal(capturedCallArgs.reasoningOverride, 'low');
  assert.equal(
    capturedCallArgs.responseSchema,
    undefined,
    'Interactive brief-questions call must omit nested responseSchema to avoid constrained-decoding latency'
  );
  assert.ok((capturedCallArgs.timeoutMs || 0) >= 45_000);
  assert.ok(capturedCallArgs.prompt?.includes('Specialty Coffee'));
  assert.ok(capturedCallArgs.prompt?.includes('Sony ZV-E10 24mm'));
  assert.ok(capturedCallArgs.prompt?.includes('additionalQuestions'));

  assert.equal(res.ok, true);
  assert.equal(res.additionalQuestions?.length, 1);
  assert.equal(res.dynamicQuestions?.length, 1);
  assert.equal(res.additionalQuestions?.[0].id, 'personal_turning_point_place');
  assert.ok(res.additionalQuestions?.[0].whyNeeded.includes('Old Struggle'));
  const q1 = res.questions.find((q) => q.id === 'subject');
  assert.ok(q1?.quickOptions.some((o) => o.toLowerCase().includes('espresso')));
});

test('generateScriptFromBrief allocates 75s Vertex timeout on Attempt 1 (90s Voiceover + B-Roll) and uses fast minimal/Flash retry within 110s route budget', async () => {
  assert.equal(SCRIPT_GENERATE_ATTEMPT_TIMEOUT_MS, 75_000);
  assert.equal(SCRIPT_GENERATE_ROUTE_BUDGET_MS, 110_000);

  const capturedCalls: Array<{
    task: string;
    timeoutMs?: number;
    reasoningOverride?: string;
  }> = [];

  const clean = buildCleanScriptFixture();
  const res = await generateScriptFromBrief(
    {
      userId: 'user-verified-1',
      profileId: 'prof-cafe-1',
      mode: 'from_scratch',
      answers: {
        subject: '90-second espresso roast calibration walkthrough',
        video_goal: 'Spark Discussion',
        shoot_style: 'Voiceover + B-Roll',
        hook_angle: 'Your light roast espresso tastes sour because you stopped blooming too early.',
        personal_proof: 'Split-screen extraction shot comparing 2s vs 8s pre-infusion on our bar.',
      },
      targetDurationSec: 90,
      shootStyle: 'Voiceover + B-Roll',
    },
    {
      buildBrainContextFn: async () => buildMockBrainContext(),
      callStructuredAiFn: async ({ task, timeoutMs, reasoningOverride }) => {
        capturedCalls.push({ task, timeoutMs, reasoningOverride });
        if (capturedCalls.length === 1) {
          // Force a deterministic validation retry on Attempt 2
          return {
            title: 'Bad [insert topic] draft',
            episodeGoal: 'Fix sour espresso',
            studioSetup: { framingLighting: 'Key light', bRollNeeded: 'Macro shot' },
            activeOnScreenHook: 'Rewrite your opening hook',
            hookAlternatives: ['Alt 1', 'Alt 2', 'Alt 3'],
            beats: [
              {
                label: 'Hook',
                startSec: 0,
                endSec: 15,
                spokenText: 'Rewrite your opening hook right now.',
                deliveryNote: '',
                visualDirection: 'Close-up',
                audioOrCutCue: 'Whoosh',
                onScreenText: 'HOOK',
              },
            ],
            socialCaption: 'Save this breakdown for your next shoot.',
          };
        }
        return {
          title: clean.title,
          episodeGoal: clean.episodeGoal,
          studioSetup: clean.studioSetup,
          activeOnScreenHook: clean.activeOnScreenHook,
          hookAlternatives: clean.hookAlternatives,
          beats: clean.timeline.map((b, i) => ({
            label: b.section,
            startSec: i * 22,
            endSec: (i + 1) * 22,
            spokenText: b.spokenScript,
            deliveryNote: b.deliveryNote,
            visualDirection: b.visualCue,
            audioOrCutCue: b.audioOrCutCue,
            onScreenText: b.onScreenText,
          })),
          socialCaption: clean.socialCaption,
        };
      },
    }
  );

  assert.equal(capturedCalls.length, 2);
  assert.equal(capturedCalls[0].task, 'script-generate');
  assert.equal(capturedCalls[0].timeoutMs, 75_000);
  assert.equal(capturedCalls[0].reasoningOverride, undefined);

  // Corrective retry MUST run on fast Vertex Flash (reasoningOverride: 'minimal') within bounded route budget
  assert.equal(capturedCalls[1].task, 'script-generate');
  assert.equal(capturedCalls[1].reasoningOverride, 'minimal');
  assert.ok((capturedCalls[1].timeoutMs || 0) >= 20_000 && (capturedCalls[1].timeoutMs || 0) <= 45_000);
  assert.equal(res.validationPassed, true);
  assert.equal(res.retriedForValidation, true);
  assert.equal(res.script.targetDurationSeconds, 90);
});

test('buildScriptGenerationPrompt injects storyAngle, endingStyle (clean_cut forbids generic follow CTA), deliveryTone, footageReality, and mustIncludeLine', () => {
  const answers = {
    subject: 'Why I stopped rushing 5 cities in 7 days when traveling solo',
    video_goal: 'Spark Discussion',
    shoot_style: 'Voiceover + B-Roll',
    hook_angle: 'Everyone treats solo travel like a checklist and misses the whole point.',
  };
  const prompt = buildScriptGenerationPrompt({
    brainCtx: buildMockBrainContext({
      primaryNiche: 'Slow Solo Travel & Visual Storytelling',
      toneOfVoice: 'Calm, reflective, cinematic',
    }),
    mode: 'from_scratch',
    answers,
    hookResolution: resolveHookSelection({ mode: 'from_scratch', answers }),
    targetDurationSec: 60,
    shootStyle: 'Voiceover + B-Roll',
    storyAngleKey: 'turning_point',
    storyAngleLabel: 'The Turning Point / Payoff',
    storyAngleAnswer: 'Staying 4 nights in one neighborhood made every frame feel lived-in.',
    endingStyle: 'clean_cut',
    deliveryTone: 'cinematic_calm',
    footageReality: 'existing_broll',
    mustIncludeLine: 'Mention the rainy 6 AM Kyoto train window',
  });

  assert.ok(prompt.includes('THE TURNING POINT / PAYOFF') || prompt.includes('The Turning Point / Payoff'));
  assert.ok(prompt.includes('Staying 4 nights in one neighborhood'));
  assert.ok(prompt.includes('NO CTA (CLEAN CUT)'));
  assert.ok(prompt.includes('FORBID generic "follow for more"'));
  assert.ok(prompt.includes('CINEMATIC & CALM'));
  assert.ok(prompt.includes('ALREADY HAVE B-ROLL'));
  assert.ok(prompt.includes('Mention the rainy 6 AM Kyoto train window'));

  // Backwards-compatible when all new optional fields are omitted
  const legacyAnswers = {
    subject: 'Dialing in a 93C morning espresso shot',
    video_goal: 'Position / Show Expertise',
    shoot_style: 'Talking Head + B-Roll',
    hook_angle: 'Your morning espresso tastes sour for one fixable reason.',
    personal_proof: 'Split-screen extraction comparison.',
  };
  const legacyPrompt = buildScriptGenerationPrompt({
    brainCtx: buildMockBrainContext(),
    mode: 'from_scratch',
    answers: legacyAnswers,
    hookResolution: resolveHookSelection({ mode: 'from_scratch', answers: legacyAnswers }),
    targetDurationSec: 35,
    shootStyle: 'Talking Head + B-Roll',
  });
  assert.ok(legacyPrompt.includes('Dialing in a 93C morning espresso shot'));
  assert.equal(legacyPrompt.includes('POLISH & FOOTAGE PRODUCTION CONSTRAINTS'), false);
});

test('generateIdeaLockedBriefSparks routes strictly to Vertex fast sparks (minimal/Flash, 12s timeout), filters excludeSuggestions, and falls back deterministically on timeout', async () => {
  const { resolveTaskTierAndCascade, TIER_2_CREATIVE_MODEL } = await import(
    '../src/services/aiRouter.ts'
  );
  const route = resolveTaskTierAndCascade('sparks', {
    routingProfile: 'vertex_power',
    reasoningOverride: 'minimal',
  });
  assert.equal(route.primaryModel, TIER_2_CREATIVE_MODEL);
  assert.equal(route.primaryThinking, 'low');
  assert.equal(BRIEF_SPARKS_TIMEOUT_MS, 12_000);

  let capturedCall: {
    task?: string;
    reasoningOverride?: string;
    timeoutMs?: number;
    prompt?: string;
  } = {};

  const okRes = await generateIdeaLockedBriefSparks(
    {
      userId: 'user-1',
      profileId: 'prof-travel',
      idea: 'Why slowing down to one city per week ruined fast-paced travel for me',
      targetLength: 60,
      deliveryFormat: 'Voiceover + B-Roll',
      videoGoal: 'Spark Discussion',
      angleKey: 'debatable_take',
      excludeSuggestions: ['Already shown hook line that should be filtered'],
    },
    {
      buildBrainContextFn: async () =>
        buildMockBrainContext({
          primaryNiche: 'Cinematic Solo Travel',
          toneOfVoice: 'Reflective, direct',
        }),
      callStructuredAiFn: async (args) => {
        capturedCall = args;
        return {
          hooks: [
            'Already shown hook line that should be filtered',
            'Visiting 5 cities in 7 days is not travel, it is airport cardio.',
            'I cut my itinerary in half and finally remembered a trip.',
            'Nobody admits how exhausting fast-paced solo itineraries actually feel.',
          ],
          angleSuggestions: [
            'Staying one full week in one neighborhood beats checking off six capitals.',
            'Half of travelers hate slow days because silence forces them to actually be present.',
            'Most bucket-list trips look better on Instagram than they feel in real life.',
          ],
        };
      },
    }
  );

  assert.equal(capturedCall.task, 'sparks');
  assert.equal(capturedCall.reasoningOverride, 'minimal');
  assert.equal(capturedCall.timeoutMs, 12_000);
  assert.ok(capturedCall.prompt?.includes('one city per week'));
  assert.equal(okRes.ok, true);
  assert.equal(okRes.usedFallback, false);
  assert.equal(okRes.angleKey, 'debatable_take');
  assert.equal(okRes.hooks.includes('Already shown hook line that should be filtered'), false);
  assert.equal(okRes.hooks.length, 3);
  assert.equal(okRes.angleSuggestions.length, 3);

  // Timeout fallback returns idea-locked deterministic suggestions without throwing
  const fallbackRes = await generateIdeaLockedBriefSparks(
    {
      userId: 'user-1',
      profileId: 'prof-travel',
      idea: 'Why slowing down to one city per week ruined fast-paced travel for me',
      targetLength: 60,
      deliveryFormat: 'Voiceover + B-Roll',
      videoGoal: 'Spark Discussion',
      angleKey: 'turning_point',
    },
    {
      buildBrainContextFn: async () => buildMockBrainContext({ primaryNiche: 'Solo Travel' }),
      callStructuredAiFn: async () => {
        throw new Error('Vertex request timed out after 12000ms');
      },
    }
  );

  assert.equal(fallbackRes.ok, true);
  assert.equal(fallbackRes.usedFallback, true);
  assert.equal(fallbackRes.angleKey, 'turning_point');
  assert.ok(fallbackRes.hooks.length >= 3);
  assert.ok(fallbackRes.angleSuggestions.length >= 3);
  assert.ok(
    fallbackRes.hooks.some((h) => h.toLowerCase().includes('slowing down')),
    'Deterministic fallback hooks must stay locked to the user idea'
  );
});

test('compileStructureContract compiles blueprints in ~0ms, caches custom/vault compilations, clamps invariants, and falls back on timeout', async () => {
  clearStructureContractCacheForTests();

  // 1. Instant 0ms blueprint compilation
  const bpRes = await compileStructureContract({
    sourceType: 'blueprint',
    blueprintId: 'i-tried-x-so-you-dont-have-to',
  });
  assert.equal(bpRes.usedFallback, false);
  assert.equal(bpRes.structureContract.structureArchetype, 'experiment_verdict');
  assert.ok(bpRes.structureContract.requiredSlots.filter((s) => s.isHookSlot).length === 1);

  // 2. AI compilation with deliberately noisy/over-flagged hook slots -> invariants clamp <=1 hook slot & deduplicate
  let aiCallCount = 0;
  const customInput = {
    userId: 'u1',
    profileId: 'p1',
    sourceType: 'custom_reference' as const,
    customStructureText: 'Hook: Why I threw away my gimbal. Test: 7 days handheld. Result: 3x cleaner pacing.',
  };

  const firstCustom = await compileStructureContract(customInput, {
    buildBrainContextFn: async () => buildMockBrainContext({ primaryNiche: 'Filmmaking' }),
    callStructuredAiFn: async () => {
      aiCallCount += 1;
      return {
        structureName: 'Handheld 7-Day Test',
        structureArchetype: 'experiment_verdict',
        premiseRule: 'Must test a concrete gear constraint with measurable output.',
        premisePromptQuestion: 'What exact filming constraint did you test?',
        premisePlaceholder: 'Shooting handheld-only for 7 days',
        beat1HookRule: 'Open on the bold gear rejection + timeframe.',
        requiredSlots: [
          {
            slotId: 'opening_constraint',
            label: 'The Gear Constraint',
            question: 'What exact gear did you drop and for how long?',
            placeholder: 'Dropped my gimbal for 7 days',
            powersBeats: [1, 2],
            isHookSlot: true,
            required: true,
            structuralRule: 'Must state object + duration',
          },
          {
            slotId: 'opening_constraint', // duplicate slotId must be deduplicated
            label: 'Duplicate Slot',
            question: 'Duplicate?',
            placeholder: 'Dup',
            powersBeats: [1],
            isHookSlot: true,
            required: true,
            structuralRule: 'Dup',
          },
          {
            slotId: 'real_verdict',
            label: 'Honest Result',
            question: 'Did handheld win or hurt retention?',
            placeholder: 'Faster setup, 2 shaky takes cut',
            powersBeats: [3, 99], // out-of-range beat clamped cleanly
            isHookSlot: true, // second isHookSlot must be clamped false
            required: true,
            structuralRule: 'Honest trade-off',
          },
        ],
        beatPlan: [
          {
            index: 1,
            label: 'Constraint Hook',
            timeRange: '0–4s',
            structuralJob: 'Name discarded gear + timeframe',
            transitionToNext: 'Explain test rules',
            targetWordShare: 0.25,
            forbiddenDrift: 'No generic intro',
          },
          {
            index: 2,
            label: 'Mid-Test Friction',
            timeRange: '4–18s',
            structuralJob: 'Show one shot that struggled',
            transitionToNext: 'Lead to final numbers',
            targetWordShare: 0.45,
            forbiddenDrift: 'No gear specs list',
          },
          {
            index: 3,
            label: 'Final Verdict',
            timeRange: '18–35s',
            structuralJob: 'Deliver honest recommendation',
            transitionToNext: 'End cleanly',
            targetWordShare: 0.3,
            forbiddenDrift: 'No empty hype',
          },
        ],
      };
    },
  });

  assert.equal(aiCallCount, 1);
  assert.equal(firstCustom.cached, false);
  assert.equal(firstCustom.usedFallback, false);
  assert.equal(firstCustom.structureContract.requiredSlots.length, 2);
  assert.equal(
    firstCustom.structureContract.requiredSlots.filter((s) => s.isHookSlot).length,
    1
  );
  assert.ok(
    firstCustom.structureContract.requiredSlots
      .flatMap((s) => s.powersBeats)
      .every((b) => b >= 1 && b <= 3)
  );

  // 3. Repeat call hits LRU cache (0 AI calls)
  const cachedRes = await compileStructureContract(customInput, {
    callStructuredAiFn: async () => {
      aiCallCount += 1;
      return {};
    },
  });
  assert.equal(cachedRes.cached, true);
  assert.equal(aiCallCount, 1);

  // 4. Timeout falls back deterministically without throwing
  const vaultFallback = await compileStructureContract(
    {
      sourceType: 'vault_reel',
      referenceReel: {
        shortcode: 'VAULT99',
        title: 'Cold Open Mistake Breakdown',
        caption: 'Stop ruining pour-over extraction before bloom.',
      },
    },
    {
      buildBrainContextFn: async () => buildMockBrainContext({ primaryNiche: 'Coffee' }),
      callStructuredAiFn: async () => {
        throw new Error('Compile timeout');
      },
    }
  );
  assert.equal(vaultFallback.usedFallback, true);
  assert.ok(vaultFallback.structureContract.requiredSlots.length >= 2);
  assert.ok(vaultFallback.structureContract.beatPlan.length >= 3);
});

test('generateBriefQuestions & generateDynamicSlotSuggestions enforce StructureContract premiseRule, omit duplicate additionalQuestions, and inject Hand 4B rules', async () => {
  const contract = compileProvenBlueprintByIdContract('i-tried-x-so-you-dont-have-to')!;
  let questionsPrompt = '';

  const qRes = await generateBriefQuestions(
    {
      userId: 'u1',
      profileId: 'p1',
      mode: 'adapt_reference',
      referenceReel: { shortcode: 'REF1', caption: '7-day lens challenge' },
      structureContract: contract,
    },
    {
      buildBrainContextFn: async () => buildMockBrainContext({ primaryNiche: 'Filmmaking' }),
      callStructuredAiFn: async (args) => {
        questionsPrompt = args.prompt;
        return {
          questions: [
            {
              id: 'subject',
              label: 'Video Idea',
              prompt: contract.premisePromptQuestion,
              required: true,
              selectionMode: 'text_with_chips',
              quickOptions: [
                'I filmed 7 days only on an iPhone Ultra-Wide lens',
                'Editing every reel with zero background music for 10 days',
              ],
            },
          ],
          additionalQuestions: [
            {
              id: 'dup_beat_1',
              label: 'Beat 1 Duplicate',
              question: 'Should be suppressed!',
              whyNeeded: 'Suppressed when StructureContract active',
              targetBeatIndex: 1,
              targetBeatLabel: 'Commitment Hook',
              quickOptions: [],
            },
          ],
        };
      },
    }
  );

  assert.ok(questionsPrompt.includes(contract.premiseRule));
  assert.equal(qRes.additionalQuestions?.length ?? 0, 0);
  assert.equal(qRes.dynamicQuestions?.length ?? 0, 0);
  assert.equal(qRes.structureContract?.structureArchetype, 'experiment_verdict');

  let slotPrompt = '';
  const slotRes = await generateDynamicSlotSuggestions(
    {
      userId: 'u1',
      profileId: 'p1',
      idea: 'Shooting 14 client reels using a $90 vintage 35mm lens',
      targetLength: 35,
      deliveryFormat: 'Talking Head + B-Roll',
      videoGoal: 'Attract / Reach',
      structureContract: contract,
      excludeBySlot: {
        experiment_commitment: ['Old excluded suggestion'],
      },
    },
    {
      buildBrainContextFn: async () => buildMockBrainContext({ primaryNiche: 'Filmmaking' }),
      listVerifiedPerformanceRulesFn: async () => [
        {
          id: 'rule-1',
          user_id: 'u1',
          profile_id: 'p1',
          category: 'winning_pattern',
          fact_key: 'beat1_cost_timeframe',
          fact_text: 'Lead Beat 1 with the dollar cost or timeframe inside the first 8 words.',
          confidence: 0.92,
          source_thread_id: null,
          expires_at: null,
          dismissed_at: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ],
      callStructuredAiFn: async (args) => {
        slotPrompt = args.prompt;
        return {
          slotSuggestions: {
            experiment_commitment: [
              'Old excluded suggestion',
              'I shot 14 paid client reels on a $90 manual lens.',
              'Two weeks, one $90 vintage lens, zero autofocus backups.',
            ],
            ugly_middle_dip: [
              'Missed focus on three walking shots on day four.',
              'Client thought the manual rig looked too slow on set.',
            ],
            honest_verdict: [
              'Keep the $90 lens for studio interviews; skip it for weddings.',
              'Clients loved the organic softness once exposure was locked.',
            ],
          },
        };
      },
    }
  );

  assert.ok(slotPrompt.includes('Lead Beat 1 with the dollar cost or timeframe'));
  assert.equal(slotRes.usedFallback, false);
  assert.equal(
    slotRes.slotSuggestions.experiment_commitment.includes('Old excluded suggestion'),
    false
  );
  assert.equal(slotRes.slotSuggestions.experiment_commitment.length, 2);
  assert.equal(slotRes.slotSuggestions.ugly_middle_dip.length, 2);

  // Timeout fallback stays deterministic and populated for every slot
  const timeoutSlotRes = await generateDynamicSlotSuggestions(
    {
      userId: 'u1',
      profileId: 'p1',
      idea: 'Dialing espresso at 93C for 7 mornings',
      targetLength: 35,
      deliveryFormat: 'Talking Head + B-Roll',
      videoGoal: 'Attract / Reach',
      structureContract: contract,
    },
    {
      buildBrainContextFn: async () => buildMockBrainContext({ primaryNiche: 'Coffee' }),
      listVerifiedPerformanceRulesFn: async () => [],
      callStructuredAiFn: async () => {
        throw new Error('Slot suggestions timeout');
      },
    }
  );
  assert.equal(timeoutSlotRes.usedFallback, true);
  assert.ok(timeoutSlotRes.slotSuggestions.experiment_commitment.length >= 3);
  assert.ok(timeoutSlotRes.slotSuggestions.honest_verdict.length >= 3);
});

test('computeRuntimeWordBudgetScore & runCriticAndBoundedRevisionGate repair Beat 1 drift and roll back regressions', async () => {
  const contract = compileProvenBlueprintByIdContract('i-tried-x-so-you-dont-have-to')!;

  // 1. ~2.4 words/sec budget check (35s -> target 84, tolerance 63..105 words -> score 15)
  const inBudgetWords = Array.from({ length: 80 }, (_, i) => `word${i}`).join(' ');
  const okBudget = computeRuntimeWordBudgetScore([inBudgetWords], 35);
  assert.equal(okBudget.score, 15);
  assert.equal(okBudget.violation, null);

  const tooShortBudget = computeRuntimeWordBudgetScore(['Too short script.'], 45);
  assert.ok(tooShortBudget.score < 15);
  assert.equal(tooShortBudget.violation?.code, 'runtime_word_budget');

  // 2. Beat 1 mismatch (< threshold) -> triggers surgical revision and keeps improved script
  const baseScript = {
    title: 'Manual Lens Test',
    timeline: [
      {
        section: 'Commitment Hook',
        spokenScript: 'I looked awkward on camera.',
        visualCue: 'Creator standing still',
      },
      {
        section: 'Simple Test Rules',
        spokenScript:
          'Rule one: shoot every scene at f/2.8 for fourteen days straight without swapping camera glass once.',
        visualCue: 'Close-up lens aperture ring',
      },
      {
        section: 'Honest Verdict',
        spokenScript: 'Keep it for studio portraits, skip it for fast street weddings where autofocus saves the take.',
        visualCue: 'Side by side sharpest frame',
      },
    ],
  };

  let criticCalls = 0;
  let reviseCalls = 0;
  const repairedOutcome = await runCriticAndBoundedRevisionGate(
    {
      stage1Script: baseScript,
      structureContract: contract,
      targetDurationSec: 20, // target ~48w
      applySurgicalRevisionToScript: (rawAi, prev) => {
        const revBeats = Array.isArray(rawAi.beats) ? rawAi.beats : [];
        return {
          ...prev,
          timeline: prev.timeline.map((b, idx) => ({
            ...b,
            spokenScript:
              typeof (revBeats[idx] as { spokenText?: string } | undefined)?.spokenText === 'string'
                ? (revBeats[idx] as { spokenText: string }).spokenText
                : b.spokenScript,
          })),
        };
      },
    },
    {
      callCriticAiFn: async () => {
        criticCalls += 1;
        if (criticCalls === 1) {
          return {
            beat1HookFidelity: 10,
            beatJobAlignment: 18,
            transitionContinuity: 14,
            voiceAndAntiCliche: 13,
            violations: [
              {
                beatIndex: 1,
                code: 'beat1_hook_mismatch',
                issue: 'Beat 1 complains about looking awkward instead of stating the experiment commitment.',
                concreteFix: 'Reframe Beat 1 around the 14-day $90 manual lens test.',
              },
            ],
          };
        }
        return {
          beat1HookFidelity: 23,
          beatJobAlignment: 23,
          transitionContinuity: 18,
          voiceAndAntiCliche: 14,
          violations: [],
        };
      },
      callReviseAiFn: async () => {
        reviseCalls += 1;
        return {
          beats: [
            {
              index: 1,
              spokenText: 'I forced myself to shoot every client reel on a $90 manual 35mm lens for 14 days.',
            },
            { index: 2, spokenText: baseScript.timeline[1].spokenScript },
            { index: 3, spokenText: baseScript.timeline[2].spokenScript },
          ],
        };
      },
    }
  );

  assert.equal(criticCalls, 2);
  assert.equal(reviseCalls, 1);
  assert.equal(repairedOutcome.qualityAudit.revised, true);
  assert.ok(repairedOutcome.qualityAudit.initialScore < CRITIC_PASS_THRESHOLD_SCORE);
  assert.ok(repairedOutcome.qualityAudit.finalScore > repairedOutcome.qualityAudit.initialScore);
  assert.match(repairedOutcome.finalScript.timeline[0].spokenScript || '', /\$90 manual 35mm/);
  assert.equal(repairedOutcome.qualityAudit.fixedViolations.length, 1);

  // 3. Regression in Beat 1 / overall score -> strict score-gate rollback preserves Stage 1 script
  let rbCriticCalls = 0;
  const rollbackOutcome = await runCriticAndBoundedRevisionGate(
    {
      stage1Script: baseScript,
      structureContract: contract,
      targetDurationSec: 20,
      applySurgicalRevisionToScript: () => ({
        ...baseScript,
        timeline: baseScript.timeline.map((b, i) =>
          i === 0 ? { ...b, spokenScript: 'Regressed generic opener.' } : b
        ),
      }),
    },
    {
      callCriticAiFn: async () => {
        rbCriticCalls += 1;
        if (rbCriticCalls === 1) {
          return {
            beat1HookFidelity: 15,
            beatJobAlignment: 19,
            transitionContinuity: 15,
            voiceAndAntiCliche: 12,
            violations: [
              {
                beatIndex: 1,
                code: 'beat1_hook_mismatch',
                issue: 'Beat 1 weak commitment.',
                concreteFix: 'State constraint clearly.',
              },
            ],
          };
        }
        return {
          beat1HookFidelity: 12,
          beatJobAlignment: 17,
          transitionContinuity: 14,
          voiceAndAntiCliche: 10,
          violations: [],
        };
      },
      callReviseAiFn: async () => ({ beats: [] }),
    }
  );

  assert.equal(rollbackOutcome.qualityAudit.revised, false);
  assert.equal(
    rollbackOutcome.finalScript.timeline[0].spokenScript,
    'I looked awkward on camera.'
  );

  // 4. Critic failure fails open cleanly without throwing when script passes deterministic validators
  const cleanFailOpenScript = {
    title: 'Manual Lens Test',
    timeline: contract.beatPlan.map((beat, idx) => ({
      section: beat.label,
      spokenScript:
        idx === 0
          ? 'I forced myself to shoot every client reel on a manual lens for 14 days.'
          : `Beat ${idx + 1} delivers a concrete camera test observation with zero filler words.`,
      visualCue: `Shot ${idx + 1}`,
    })),
  };
  const failOpen = await gradeScriptAgainstContract(
    { script: cleanFailOpenScript, structureContract: contract, targetDurationSec: 25 },
    {
      callCriticAiFn: async () => {
        throw new Error('Critic service unavailable');
      },
    }
  );
  assert.equal(failOpen.failedOpen, true);
  assert.equal(failOpen.passed, true);
});

test('compileStructureContract compiles an arbitrary Vault reel with transcript & deepAnalysis into a valid contract with word shares summing to ~1.0', async () => {
  const arbitraryVaultReel = {
    shortcode: 'VAULT_VIRAL_88',
    title: 'Why 90% of Creators Mix Dialogue Too Loud',
    creatorHandle: 'audio_master_pro',
    durationSec: 42,
    transcript: 'If your dialogue is clipping above minus six, your vocal clarity is already dead. Here is the two-step sidechain compression fix.',
    deepAnalysis: {
      transcript: 'Full transcript here',
      onScreenText: ['AUDIO CLIPPING ERROR'],
      hookMechanic: {
        type: 'Audio Clipping Callout',
        openingLine: 'If your dialogue is clipping above minus six, your vocal clarity is already dead.',
        whyItStopsScroll: 'Sudden audio technical callout that triggers immediate review of personal workflow.',
        first3SecVisual: 'Red clipped audio waveform peaking past zero.',
      },
      beats: [
        {
          index: 1,
          label: 'Clipping Hook',
          startSec: 0,
          endSec: 5,
          summary: 'Highlight the fatal -6dB clipping mistake.',
          visualAction: 'Red audio meters',
          retentionRole: 'Instant scroll stop',
        },
        {
          index: 2,
          label: 'The Masking Problem',
          startSec: 5,
          endSec: 20,
          summary: 'Why loud dialogue fights background music.',
          visualAction: 'Frequency spectrum clash',
          retentionRole: 'Deepen the mechanical problem',
        },
        {
          index: 3,
          label: 'Sidechain Compression Fix',
          startSec: 20,
          endSec: 36,
          summary: 'Walk through the 2dB multiband ducking trick.',
          visualAction: 'Timeline compressor settings',
          retentionRole: 'The actionable solution',
        },
        {
          index: 4,
          label: 'Before vs After Result',
          startSec: 36,
          endSec: 42,
          summary: 'Side-by-side audio toggle and clean sign-off.',
          visualAction: 'A/B listening test',
          retentionRole: 'Decisive proof and close',
        },
      ],
      category: 'Audio Production',
      tags: ['audio', 'dialogue', 'mixing'],
      productionSpecs: {
        pacing: 'Fast 145 wpm',
        lighting: 'Studio moody',
        framing: 'Tight chest-up',
        audioStyle: 'Crisp broadcast',
        videoFormat: 'talking_head',
      },
      viralFormula: 'Technical Mistake -> Spectral Clash -> Surgical Fix -> Clean A/B',
    },
  };

  const compiled = await compileStructureContract(
    {
      userId: 'u-arbitrary',
      profileId: 'p-arbitrary',
      sourceType: 'vault_reel',
      referenceReel: arbitraryVaultReel,
    },
    {
      buildBrainContextFn: async () => buildMockBrainContext({ primaryNiche: 'Music Production' }),
      callStructuredAiFn: async () => {
        return {
          structureName: 'Audio Mistake & Sidechain Fix',
          structureArchetype: 'technical_mistake_fix',
          premiseRule: 'Must expose a common audio mixing error with measurable A/B proof.',
          premisePromptQuestion: 'What specific audio setting or mixing mistake are you diagnosing?',
          premisePlaceholder: 'Fixing vocal mud by carving 300Hz from background guitar.',
          beat1HookRule: 'Beat 1 MUST name the clipping/dB threshold immediately in <= 16 words.',
          requiredSlots: [
            {
              slotId: 'fatal_audio_mistake',
              label: 'The Audio Mistake',
              question: 'What specific mistake or clipping error opens the reel?',
              placeholder: 'Setting dialogue volume above -6dB',
              powersBeats: [1],
              isHookSlot: true,
              required: true,
              structuralRule: 'Must name threshold',
            },
            {
              slotId: 'sidechain_mechanism',
              label: 'Surgical Correction',
              question: 'What exact ducking or compression fix resolves it?',
              placeholder: '2dB multiband ducking at 2.5kHz',
              powersBeats: [2, 3],
              isHookSlot: false,
              required: true,
              structuralRule: 'Must state parameter swap',
            },
            {
              slotId: 'ab_proof_verdict',
              label: 'A/B Proof Verdict',
              question: 'How do you demonstrate the before/after difference?',
              placeholder: 'Instant toggle comparison showing clear separation',
              powersBeats: [4],
              isHookSlot: false,
              required: false,
              structuralRule: 'Closes on tangible proof',
            },
          ],
          beatPlan: [
            {
              index: 1,
              label: 'Clipping Hook',
              timeRange: '0–5s',
              structuralJob: 'Stop scroll with fatal volume threshold',
              transitionToNext: 'Show why it happens',
              targetWordShare: 0.18,
              forbiddenDrift: 'No intro greeting',
            },
            {
              index: 2,
              label: 'Spectral Clash',
              timeRange: '5–20s',
              structuralJob: 'Demonstrate frequency masking',
              transitionToNext: 'Introduce fix',
              targetWordShare: 0.35,
              forbiddenDrift: 'No DAW history',
            },
            {
              index: 3,
              label: 'Multiband Ducking',
              timeRange: '20–36s',
              structuralJob: 'Show exact knob turns',
              transitionToNext: 'Play result',
              targetWordShare: 0.35,
              forbiddenDrift: 'No brand endorsements',
            },
            {
              index: 4,
              label: 'A/B Verdict',
              timeRange: '36–42s',
              structuralJob: 'Play toggled audio comparison',
              transitionToNext: 'Sign off',
              targetWordShare: 0.12,
              forbiddenDrift: 'No generic CTA',
            },
          ],
        };
      },
    }
  );

  assert.equal(compiled.structureContract.sourceType, 'vault_reel');
  assert.equal(compiled.structureContract.structureArchetype, 'technical_mistake_fix');
  assert.ok(compiled.structureContract.premiseRule.length >= 10);
  assert.ok(compiled.structureContract.beat1HookRule.length >= 10);
  assert.ok(
    compiled.structureContract.requiredSlots.length >= 2 &&
      compiled.structureContract.requiredSlots.length <= 4
  );
  assert.equal(
    compiled.structureContract.requiredSlots.filter((s) => s.isHookSlot).length,
    1
  );
  const shareSum = compiled.structureContract.beatPlan.reduce(
    (acc, b) => acc + b.targetWordShare,
    0
  );
  assert.ok(Math.abs(shareSum - 1) <= 0.05);
});

test('generateScriptFromBrief wires structureContract, qualityAudit, initialAiBeatsSnapshot, and structureArchetype (Prompt B runway)', async () => {
  const contract = compileProvenBlueprintByIdContract('i-tried-x-so-you-dont-have-to')!;
  const clean = buildCleanScriptFixture();

  const result = await generateScriptFromBrief(
    {
      userId: 'user-verified-1',
      profileId: 'prof-cafe-1',
      mode: 'from_scratch',
      structureContract: contract,
      answers: {
        subject: 'I only filmed on a 35mm manual lens for 14 straight days',
        video_goal: 'Attract / Reach',
        shoot_style: 'Talking Head + B-Roll',
        slot_experiment_commitment: 'I threw away autofocus for 14 straight days to see if framing improved.',
        slot_ugly_middle_dip: 'Day 5 outdoor sun made focus peaking unreadable.',
        slot_honest_verdict: 'Keep it for sit-down interviews, skip for wedding run-and-gun.',
      },
      targetDurationSec: 35,
      shootStyle: 'Talking Head + B-Roll',
    },
    {
      buildBrainContextFn: async () => buildMockBrainContext(),
      callStructuredAiFn: async () => ({
        title: 'The 14-Day Manual Lens Test',
        episodeGoal: 'Test whether manual focus improves short-form retention.',
        studioSetup: clean.studioSetup,
        activeOnScreenHook: 'I THREW AWAY AUTOFOCUS FOR 14 DAYS',
        hookAlternatives: clean.hookAlternatives,
        beats: [
          {
            label: 'Commitment Hook',
            startSec: 0,
            endSec: 7,
            spokenText: 'I forced myself to shoot every client reel on a $90 manual lens for 14 days straight.',
            deliveryNote: 'Direct, crisp pause after $90.',
            visualDirection: 'Tight close-up manual focus ring turn.',
            audioOrCutCue: 'Clean click cut',
            onScreenText: 'NO AUTOFOCUS FOR 14 DAYS',
          },
          {
            label: 'Simple Test Rules',
            startSec: 7,
            endSec: 16,
            spokenText: 'Rule one: no autofocus backups, even when clients were watching the monitor live.',
            deliveryNote: 'Steady, pointing to camera rig.',
            visualDirection: 'Cut to live monitor peaking.',
            audioOrCutCue: 'Subtle snap cut',
            onScreenText: 'ZERO AUTOFOCUS BACKUPS',
          },
          {
            label: 'The Ugly Middle Dip',
            startSec: 16,
            endSec: 25,
            spokenText: 'Day five hit: direct sunlight washed out my focus peaking and I ruined three outdoor takes.',
            deliveryNote: 'Slight grimace, conversational.',
            visualDirection: 'B-roll out of focus washed sunlight.',
            audioOrCutCue: 'Low bass hit',
            onScreenText: 'DAY 5 BREAKDOWN',
          },
          {
            label: 'Breakout Shift',
            startSec: 23,
            endSec: 29,
            spokenText: 'By day ten I stopped rushing takes and started pre-marking my focal distance before rolling.',
            deliveryNote: 'Upbeat shift in posture.',
            visualDirection: 'Tape mark on floor + crisp focus rack.',
            audioOrCutCue: 'Clean snap cut',
            onScreenText: 'DAY 10 BREAKTHROUGH',
          },
          {
            label: 'Honest Verdict',
            startSec: 29,
            endSec: 35,
            spokenText: 'Keep a vintage manual thirty-five for talking heads—skip it when you have to run and gun.',
            deliveryNote: 'Warm direct wrap-up.',
            visualDirection: 'Final sharp frame comparison.',
            audioOrCutCue: 'Warm chime fade',
            onScreenText: 'HONEST VERDICT',
          },
        ],
        socialCaption: clean.socialCaption,
      }),
      criticDeps: {
        callCriticAiFn: async () => ({
          beat1HookFidelity: 24,
          beatJobAlignment: 23,
          transitionContinuity: 19,
          voiceAndAntiCliche: 14,
          violations: [],
        }),
      },
    }
  );

  assert.equal(result.validationPassed, true);
  assert.equal(result.script.structureArchetype, 'experiment_verdict');
  assert.equal(result.script.structureContract?.contractId, contract.contractId);
  assert.ok(result.script.qualityAudit);
  assert.equal(result.script.qualityAudit.finalScore >= 82, true);
  assert.equal(result.script.qualityAudit.revised, false);
  assert.ok(Array.isArray(result.script.initialAiBeatsSnapshot));
  assert.equal(result.script.initialAiBeatsSnapshot?.length, 5);
  assert.equal(result.script.initialAiBeatsSnapshot?.[0].label, 'Commitment Hook');
});






