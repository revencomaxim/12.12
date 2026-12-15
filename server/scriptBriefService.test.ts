import test from 'node:test';
import assert from 'node:assert/strict';
import type { CreatorBrainContext } from './creatorBrain.ts';
import {
  generateBriefQuestions,
  generateScriptFromBrief,
  normalizeBriefDurationSec,
  validateGeneratedScriptOutput,
} from './scriptBriefService.ts';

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
  assert.equal(captionOnlyRes.referenceBlueprint?.analysisDepth, 'caption_and_metrics');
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
      referenceBlueprint: {
        whyItWorked: 'Immediate contrast callout.',
        hookMechanic: 'Direct callout',
        beatRhythm: ['Hook', 'Cause', 'Fix', 'Close'],
        recommendedDurationSec: 35,
        analysisDepth: 'caption_and_metrics',
      },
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
