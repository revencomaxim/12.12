import test from 'node:test';
import assert from 'node:assert/strict';
import type { FocusSprintRecord, IdeaNote, ScriptBlueprint, ScriptLearningInsight } from '../types/script';
import { createBlankCarouselDeck } from './carouselUtils';
import {
  buildCarouselToScriptPayload,
  buildPerformanceInsightsForAI,
  buildScriptRevisionPayload,
  buildScriptToCarouselPayload,
  computeVideoGoalProgress,
  computeWeeklyConsistencyStats,
  DEFAULT_PRODUCTION_SETTINGS,
  extractBrollChecklist,
  formatScriptSeriesPrefix,
  getCarouselStage,
  getNextProductionStage,
  getScriptStage,
  parseBeatDurationSeconds,
  pickTodaysFocus,
  sanitizeProductionSettings,
} from './workflowUtils';

function makeScript(overrides: Partial<ScriptBlueprint> = {}): ScriptBlueprint {
  const now = '2026-11-26T10:00:00.000Z';
  return {
    id: 'sc-1',
    dayNumber: 31,
    seriesTotal: 30,
    title: 'Why 60fps Ruins Cinematic Footage',
    subtitle: 'Locking the 180-Degree Shutter Rule',
    category: 'Camera & Exposure',
    targetLength: '~40 seconds',
    goal: 'Teach 24fps + 1/50 shutter rule.',
    studioSetup: {
      framingAndLighting: 'Chest-up framing, warm practical bulb on back-left wall.',
      bRollNeeded: 'Split-screen 60fps vs 24fps gym lift. Close-up of shutter speed dial at 1/50.',
    },
    timeline: [
      {
        id: 'b1',
        timeSegment: '0:00 – 0:04',
        section: 'Visual Hook',
        visualCue: 'Split-screen 60fps vs 24fps gym lift',
        onScreenText: 'STOP SHOOTING 60FPS',
        spokenScript:
          'If your gym videos look like a TV broadcast instead of a movie, your frame rate is the problem. Day 31 of 30.',
      },
      {
        id: 'b2',
        timeSegment: '0:04 – 0:12',
        section: 'Step 1',
        visualCue: 'Close-up on camera dial setting 24fps and 1/50 shutter',
        onScreenText: '24FPS + 1/50 SHUTTER',
        spokenScript:
          'Lock your camera to 24fps and double it for your shutter so natural motion blur returns immediately.',
      },
    ],
    caption: 'Day 31/30 caption',
    source: 'generated',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeNote(overrides: Partial<IdeaNote> = {}): IdeaNote {
  const now = '2026-11-26T10:00:00.000Z';
  return {
    id: 'n-1',
    title: 'Single warm bulb trick',
    content: 'Film side-by-side overhead gym lights vs one tungsten lamp',
    category: 'film-idea',
    status: 'inbox',
    pinned: false,
    remindAt: null,
    snoozeCount: 0,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

test('getScriptStage and getNextProductionStage progress through all 5 pipeline stages', () => {
  const drafted = makeScript();
  assert.equal(getScriptStage(drafted), 'scripted');

  const blank = makeScript({
    timeline: [
      { id: 'b1', timeSegment: '0:00 – 0:04', section: 'Hook', visualCue: '', onScreenText: '', spokenScript: '' },
    ],
  });
  assert.equal(getScriptStage(blank), 'idea');

  assert.equal(getNextProductionStage('idea'), 'scripted');
  assert.equal(getNextProductionStage('scripted'), 'shot');
  assert.equal(getNextProductionStage('shot'), 'edited');
  assert.equal(getNextProductionStage('edited'), 'posted');
  assert.equal(getNextProductionStage('posted'), null);
});

test('getCarouselStage defaults blank template to idea and respects explicit productionStage', () => {
  const blankDeck = createBlankCarouselDeck(7);
  assert.equal(getCarouselStage(blankDeck), 'idea');
  assert.equal(getCarouselStage({ ...blankDeck, productionStage: 'edited' }), 'edited');
});

test('pickTodaysFocus prioritizes overdue notes and scripts ready to film', () => {
  const nowMs = Date.parse('2026-11-26T12:00:00.000Z');
  const dueNote = makeNote({
    id: 'n-due',
    title: 'Due gym lighting idea',
    remindAt: '2026-11-26T11:00:00.000Z',
  });
  const pinnedNote = makeNote({ id: 'n-pin', title: 'Pinned note', pinned: true });
  const ideaScript = makeScript({ id: 's-idea', productionStage: 'idea', updatedAt: '2026-11-26T11:50:00.000Z' });
  const readyScript = makeScript({ id: 's-ready', productionStage: 'scripted', updatedAt: '2026-11-26T10:00:00.000Z' });

  const focus = pickTodaysFocus({
    notes: [pinnedNote, dueNote],
    scripts: [ideaScript, readyScript],
    lastActivity: {
      tab: 'studio',
      itemId: 's-ready',
      itemTitle: readyScript.title,
      actionLabel: 'Continue Script',
      updatedAt: '2026-11-26T11:55:00.000Z',
    },
    nowMs,
  });

  assert.equal(focus.focusNote?.note.id, 'n-due');
  assert.equal(focus.focusNote?.isDue, true);
  assert.equal(focus.nextScriptToFilm?.script.id, 's-ready');
  assert.equal(focus.nextScriptToFilm?.stage, 'scripted');
  assert.equal(focus.resumeTarget?.itemId, 's-ready');
});

test('extractBrollChecklist deduplicates setup and beat cues cleanly', () => {
  const script = makeScript();
  const list = extractBrollChecklist(script);
  assert.ok(list.length >= 2);
  assert.ok(list.some((i) => i.label.includes('Split-screen 60fps vs 24fps')));
  assert.ok(list.some((i) => i.label.includes('camera dial')));
});

test('parseBeatDurationSeconds computes elapsed beat duration', () => {
  assert.equal(parseBeatDurationSeconds('0:00 – 0:04'), 4);
  assert.equal(parseBeatDurationSeconds('0:16 – 0:26'), 10);
  assert.equal(parseBeatDurationSeconds('1:00 - 1:15'), 15);
  assert.equal(parseBeatDurationSeconds('invalid'), 6);
});

test('Script <-> Carousel repurpose payload builders preserve hooks and core structure', () => {
  const script = makeScript();
  const carouselPayload = buildScriptToCarouselPayload(script);
  assert.equal(carouselPayload.coverHook, 'STOP SHOOTING 60FPS');
  assert.equal(carouselPayload.slideCount, 7);
  assert.ok(carouselPayload.storyToLessonArc.includes('Day 31'));

  const deck = createBlankCarouselDeck(7, 'Moody Lighting BTS');
  deck.title = 'One $15 Bulb Fixes Flat Rooms';
  deck.slides[0].headline = 'STOP USING OVERHEAD LIGHTS';
  const scriptPayload = buildCarouselToScriptPayload(deck);
  assert.equal(scriptPayload.topic, 'One $15 Bulb Fixes Flat Rooms');
  assert.equal(scriptPayload.contrarianAngle, 'STOP USING OVERHEAD LIGHTS');
  assert.ok(scriptPayload.personalNotes.includes('Slide 1'));
});

test('computeWeeklyConsistencyStats calculates consecutive weekly streaks and weekly counts', () => {
  const nowMs = Date.parse('2026-11-26T12:00:00.000Z'); // Thu Nov 26 2026
  const sprints: FocusSprintRecord[] = [
    { id: 'sp-1', goalLabel: 'Finish 1 script', durationMinutes: 25, completedAt: '2026-11-25T10:00:00.000Z' },
    { id: 'sp-2', goalLabel: 'Clear 3 notes', durationMinutes: 15, completedAt: '2026-11-18T10:00:00.000Z' },
  ];
  const scripts = [
    makeScript({
      id: 'sc-posted',
      productionStage: 'posted',
      updatedAt: '2026-11-26T09:00:00.000Z',
      performanceLog: {
        views: 52000,
        saves: 2100,
        outcome: 'banger',
        lesson: 'Split-screen hook crushed retention',
        loggedAt: '2026-11-26T09:30:00.000Z',
      },
    }),
  ];

  const stats = computeWeeklyConsistencyStats(scripts, sprints, nowMs);
  assert.equal(stats.weekStreak, 2);
  assert.equal(stats.sprintsThisWeek, 1);
  assert.equal(stats.totalSprints, 2);
  assert.equal(stats.postedScriptsCount, 1);
  assert.equal(stats.bangerCount, 1);
});

test('buildPerformanceInsightsForAI builds compact token-bounded digest from logged Bangers and Flops', () => {
  const scripts = [
    makeScript({
      id: 'win-1',
      performanceLog: {
        views: 48200,
        saves: 1950,
        outcome: 'banger',
        lesson: 'Before/after split in first 2s drove huge saves',
        loggedAt: '2026-11-25T12:00:00.000Z',
      },
    }),
    makeScript({
      id: 'flop-1',
      title: 'My Camera Bag',
      timeline: [
        {
          id: 'b-f1',
          timeSegment: '0:00 – 0:04',
          section: 'Visual Hook',
          visualCue: 'Bag on floor',
          onScreenText: 'WHATS IN MY BAG',
          spokenScript: 'Here is what I carry in my camera bag.',
        },
      ],
      performanceLog: {
        views: 1100,
        saves: 14,
        outcome: 'flop',
        lesson: 'Too slow opening, no tension',
        loggedAt: '2026-11-24T12:00:00.000Z',
      },
    }),
  ];

  const insights = buildPerformanceInsightsForAI(scripts);
  assert.equal(insights.bangerCount, 1);
  assert.equal(insights.flopCount, 1);
  assert.equal(insights.totalLogged, 2);
  assert.equal(insights.activeLearningsCount, 0);
  assert.ok(insights.promptDigest.includes('PROVEN WINNING HOOKS'));
  assert.ok(insights.promptDigest.includes('STOP SHOOTING 60FPS'));
  assert.ok(insights.promptDigest.includes('48.2K views'));
  assert.ok(insights.promptDigest.includes('AVOID (UNDERPERFORMED)'));
  assert.ok(insights.promptDigest.length <= 1100);
});

test('buildPerformanceInsightsForAI merges active AI script learnings and ignores paused ones', () => {
  const learnings: ScriptLearningInsight[] = [
    {
      id: 'learn-1',
      title: '60fps vs 24fps Gym Banger',
      outcome: 'banger',
      views: 120000,
      saves: 5400,
      verdictSummary: 'Immediate visual split-screen plus exact 1/50 setting drove massive saves.',
      whatWorked: ['Split-screen motion blur comparison at 0:00', 'Concrete 1/50 shutter rule in Beat 2'],
      whatDidNotWork: ['CTA felt slightly rushed in final 2 seconds'],
      hookFormulaLearned: 'Call out amateur look + show visual split in frame 1',
      pacingPatternLearned: 'Cut every 2.2s with tactile dial close-up',
      ctaAndSaveTrigger: 'Give 2 exact numbers viewers must bookmark',
      reusableRulesForAI: ['Open Beat 1 with visual contrast before explaining settings'],
      activeForAI: true,
      analyzedAt: '2026-11-26T15:00:00.000Z',
      updatedAt: '2026-11-26T15:00:00.000Z',
    },
    {
      id: 'learn-paused',
      title: 'Paused Experiment',
      outcome: 'flop',
      verdictSummary: 'Should not appear in digest.',
      whatWorked: [],
      whatDidNotWork: ['PAUSED_SHOULD_NOT_SHOW'],
      hookFormulaLearned: '',
      pacingPatternLearned: '',
      ctaAndSaveTrigger: '',
      reusableRulesForAI: ['PAUSED_RULE_HIDDEN'],
      activeForAI: false,
      analyzedAt: '2026-11-26T14:00:00.000Z',
      updatedAt: '2026-11-26T14:00:00.000Z',
    },
  ];

  const insights = buildPerformanceInsightsForAI([], learnings);
  assert.equal(insights.activeLearningsCount, 1);
  assert.equal(insights.bangerCount, 1);
  assert.ok(insights.promptDigest.includes('AI-LEARNED SCRIPT RULES (KEEP EXACT 6-BEAT STRUCTURE)'));
  assert.ok(insights.promptDigest.includes('Open Beat 1 with visual contrast'));
  assert.ok(insights.promptDigest.includes('PROVEN WHAT WORKED'));
  assert.ok(!insights.promptDigest.includes('PAUSED_RULE_HIDDEN'));
  assert.ok(!insights.promptDigest.includes('PAUSED_SHOULD_NOT_SHOW'));
  assert.ok(insights.promptDigest.length <= 1100);
});

test('buildPerformanceInsightsForAI prioritizes highest followersGained Bangers and learnings first', () => {
  const lowFollowerBanger = makeScript({
    id: 'low-follow',
    title: 'Broad Reach Reel',
    timeline: [
      {
        id: 'b-low',
        timeSegment: '0:00 – 0:04',
        section: 'Visual Hook',
        visualCue: 'Wide shot',
        onScreenText: 'BROAD REACH HOOK',
        spokenScript: 'Broad reach hook',
      },
    ],
    performanceLog: {
      views: 190000,
      saves: 4000,
      followersGained: 120,
      outcome: 'banger',
      lesson: 'Views only',
      loggedAt: '2026-11-29T12:00:00.000Z',
    },
  });

  const topFollowerBanger = makeScript({
    id: 'top-follow',
    title: 'Craft Authority Reel',
    timeline: [
      {
        id: 'b-top',
        timeSegment: '0:00 – 0:04',
        section: 'Visual Hook',
        visualCue: 'Close-up lens dial',
        onScreenText: 'CRAFT FOLLOWER MAGNET',
        spokenScript: 'Craft follower magnet',
      },
    ],
    performanceLog: {
      views: 55000,
      saves: 2600,
      followersGained: 1850,
      outcome: 'banger',
      lesson: 'Identity-led storytelling drove huge follows',
      loggedAt: '2026-11-20T12:00:00.000Z',
    },
  });

  const learnings: ScriptLearningInsight[] = [
    {
      id: 'learn-low-f',
      title: 'Low Follower Learning',
      outcome: 'banger',
      views: 150000,
      followersGained: 95,
      verdictSummary: 'Lots of views, few follows.',
      whatWorked: ['Fast cuts'],
      whatDidNotWork: [],
      hookFormulaLearned: 'Broad meme hook',
      pacingPatternLearned: 'Fast',
      ctaAndSaveTrigger: 'Save',
      reusableRulesForAI: ['LOW_FOLLOWER_RULE'],
      activeForAI: true,
      analyzedAt: '2026-11-29T15:00:00.000Z',
      updatedAt: '2026-11-29T15:00:00.000Z',
    },
    {
      id: 'learn-high-f',
      title: 'High Follower Learning',
      outcome: 'banger',
      views: 62000,
      followersGained: 2300,
      verdictSummary: 'Converted viewers into loyal followers.',
      whatWorked: ['Personal filmmaking philosophy'],
      whatDidNotWork: [],
      hookFormulaLearned: 'Contrarian craft confession',
      pacingPatternLearned: 'Deliberate',
      ctaAndSaveTrigger: 'Follow for series',
      reusableRulesForAI: ['TOP_FOLLOWER_MAGNET_RULE'],
      activeForAI: true,
      analyzedAt: '2026-11-21T15:00:00.000Z',
      updatedAt: '2026-11-21T15:00:00.000Z',
    },
  ];

  const insights = buildPerformanceInsightsForAI(
    [lowFollowerBanger, topFollowerBanger],
    learnings
  );
  assert.ok(insights.promptDigest.includes('FOLLOWER-GROWTH PRIORITY'));
  assert.ok(insights.promptDigest.includes('+1.9K followers'));
  assert.ok(insights.promptDigest.includes('[+2.3K followers] TOP_FOLLOWER_MAGNET_RULE'));
  assert.ok(
    insights.promptDigest.indexOf('CRAFT FOLLOWER MAGNET') <
      insights.promptDigest.indexOf('BROAD REACH HOOK')
  );
  assert.ok(
    insights.promptDigest.indexOf('TOP_FOLLOWER_MAGNET_RULE') <
      insights.promptDigest.indexOf('LOW_FOLLOWER_RULE')
  );
  assert.ok(insights.promptDigest.length <= 1100);
});

test('sanitizeProductionSettings defaults seriesModeEnabled to false and clamps manual counts', () => {
  const defaults = sanitizeProductionSettings(null);
  assert.equal(defaults.seriesModeEnabled, false);
  assert.equal(defaults.videosDone, 0);
  assert.equal(defaults.videoGoalTarget, DEFAULT_PRODUCTION_SETTINGS.videoGoalTarget);

  const clamped = sanitizeProductionSettings({
    videosDone: -5,
    videoGoalTarget: 0,
    seriesModeEnabled: true,
    seriesTotal: 500,
  });
  assert.equal(clamped.videosDone, 0);
  assert.equal(clamped.videoGoalTarget, 30);
  assert.equal(clamped.seriesModeEnabled, true);
  assert.equal(clamped.seriesTotal, 365);
});

test('computeVideoGoalProgress computes manual completion percentage and remaining count', () => {
  const scripts = [
    makeScript({ id: 's1', productionStage: 'posted' }),
    makeScript({ id: 's2', productionStage: 'scripted' }),
  ];
  const progress = computeVideoGoalProgress(
    { videosDone: 12, videoGoalTarget: 20, seriesModeEnabled: false, seriesTotal: 30 },
    scripts
  );
  assert.equal(progress.done, 12);
  assert.equal(progress.goal, 20);
  assert.equal(progress.remaining, 8);
  assert.equal(progress.percent, 60);
  assert.equal(progress.postedInAppCount, 1);
  assert.equal(progress.statusLabel, 'Past Halfway');
});

test('formatScriptSeriesPrefix hides Day X/Y when series mode is off and shows it when on', () => {
  const script = makeScript({ dayNumber: 14, seriesTotal: 30 });
  assert.equal(formatScriptSeriesPrefix(script, false, 'full'), '');
  assert.equal(formatScriptSeriesPrefix(script, false, 'short'), '');
  assert.equal(formatScriptSeriesPrefix(script, true, 'short'), 'Day 14');
  assert.equal(formatScriptSeriesPrefix(script, true, 'full'), 'Day 14/30');
});

test('buildScriptRevisionPayload packages existing script, adjustments, target duration, and series flag', () => {
  const script = makeScript({ title: 'Why 60fps Ruins Cinema' });
  const payload = buildScriptRevisionPayload({
    script,
    adjustmentInstructions: 'Make it 60 seconds and focus on iPhone Apple Log instead of Sony.',
    targetDurationSeconds: 60,
    seriesModeEnabled: false,
  });
  assert.equal(payload.targetDurationSeconds, 60);
  assert.equal(payload.seriesModeEnabled, false);
  assert.equal(payload.existingScript.title, 'Why 60fps Ruins Cinema');
  assert.ok(payload.adjustmentInstructions.includes('Apple Log'));
});

test('extractBrollChecklist preserves hyphenated numbers like "2-second" and merges orphan sentence fragments', () => {
  const script = makeScript({
    studioSetup: {
      framingAndLighting: 'Key light 60 cm from the face.',
      bRollNeeded:
        '1. Split-screen Before vs. After comparison. 2-second finished cinematic shot. 3) Close-up of lens iris ring.',
    },
    timeline: [],
  });
  const list = extractBrollChecklist(script);
  assert.ok(
    list.some((item) => item.label.includes('2-second finished cinematic shot')),
    `Expected "2-second finished cinematic shot" intact, got: ${JSON.stringify(list.map((i) => i.label))}`
  );
  assert.ok(
    !list.some((item) => item.label.startsWith('second finished')),
    'Must never strip leading "2-" from "2-second"'
  );
  assert.ok(
    !list.some((item) => /^After comparison\.?$/i.test(item.label)),
    'Must merge "After comparison." with "Before vs." instead of creating an orphan fragment'
  );
});

test('buildPerformanceInsightsForAI blocks untested and zero-metric banger claims from contaminating AI memory', () => {
  const unverifiedBangerScript = makeScript({
    id: 'fake-banger',
    performanceLog: {
      outcome: 'banger',
      lesson: 'UNVERIFIED_SCRIPT_SHOULD_NOT_LEAK',
      loggedAt: '2026-12-01T10:00:00.000Z',
    },
  });
  const untestedLearning: ScriptLearningInsight = {
    id: 'learn-untested',
    title: 'Untested Draft Hypothesis',
    outcome: 'untested',
    verdictSummary: 'Pre-publish hypothesis check',
    whatWorked: ['HYPOTHESIS_ONLY_DO_NOT_INJECT'],
    whatDidNotWork: [],
    hookFormulaLearned: '',
    pacingPatternLearned: '',
    ctaAndSaveTrigger: '',
    reusableRulesForAI: ['UNTESTED_RULE_MUST_BE_BLOCKED'],
    activeForAI: true,
    analyzedAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
  };
  const zeroMetricBangerLearning: ScriptLearningInsight = {
    id: 'learn-zero-metric-banger',
    title: 'Blank Metrics Banger Claim',
    outcome: 'banger',
    verdictSummary: 'Claimed banger without views or likes',
    whatWorked: ['ZERO_METRIC_BANGER_WORKED'],
    whatDidNotWork: [],
    hookFormulaLearned: '',
    pacingPatternLearned: '',
    ctaAndSaveTrigger: '',
    reusableRulesForAI: ['ZERO_METRIC_RULE_MUST_BE_BLOCKED'],
    activeForAI: true,
    analyzedAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
  };

  const insights = buildPerformanceInsightsForAI(
    [unverifiedBangerScript],
    [untestedLearning, zeroMetricBangerLearning]
  );
  assert.equal(insights.bangerCount, 0);
  assert.equal(insights.activeLearningsCount, 0);
  assert.equal(insights.promptDigest, '');
});

