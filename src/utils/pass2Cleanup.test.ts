import test from 'node:test';
import assert from 'node:assert/strict';
import { migrateLegacyBrandText } from './aiBoardUtils';
import { NON_GYM_LOCAL_SPARK_BANK, DEFAULT_STARTER_SPARKS } from './sparkUtils';
import {
  BUILT_IN_STUDIO_ROOM_PRESETS,
  DEFAULT_TWO_FLOOR_GYM_LOCATION,
  createStarterPushDayScenePlan,
  filterScenePlansForLocation,
  upgradeDefaultGymLocationIfStale,
  upgradeStarterScenePlanIfStale,
} from './sceneDirectorUtils';
import {
  extractCleanTopicCore,
  buildLocalFlopRescues,
  buildLocalHookBattleMatrix,
  buildStoryLocationPairs,
  clusterNotesIntoMiniSeries,
  diagnoseFlopScript,
  scoreHookAgainstWinners,
} from './brainstormToolkitUtils';
import { createBlankBlueprint } from './scriptUtils';

test('Pass 2 #1: migrateLegacyBrandText unifies all legacy names to YouTuMax', () => {
  assert.equal(migrateLegacyBrandText('Welcome to MR.Studio'), 'Welcome to YouTuMax');
  assert.equal(migrateLegacyBrandText('Cutline Studio + Revenco Films'), 'YouTuMax + YouTuMax');
  assert.equal(migrateLegacyBrandText('Open MR Agent now'), 'Open YouTuMax AI Agent now');
  assert.equal(migrateLegacyBrandText('MR AI Chat & YouTuMax Copilot'), 'YouTuMax AI Agent & YouTuMax AI Agent');
  assert.equal(migrateLegacyBrandText('Visit ottercrew.com or @ottercrew'), 'Visit youtumax.com or @youtumax');
  assert.equal(migrateLegacyBrandText('https://mr.studio/app'), 'https://youtumax.com/app');
});

test('Pass 2 #3: default spark bank and neutral room presets contain zero hardcoded gym defaults', () => {
  assert.ok(NON_GYM_LOCAL_SPARK_BANK.length > 0);
  const gymRegex = /\b(push day|bench press|deadlift|barbell|dumbbell|kettlebell|squat rack|treadmill|locker room)\b/i;
  for (const spark of DEFAULT_STARTER_SPARKS) {
    assert.equal(gymRegex.test(spark), false);
  }

  assert.equal(BUILT_IN_STUDIO_ROOM_PRESETS[0].id, 'preset-room-loft-window');
  const upgradedLocs = upgradeDefaultGymLocationIfStale([DEFAULT_TWO_FLOOR_GYM_LOCATION]);
  assert.equal(upgradedLocs[0]?.id, 'preset-room-loft-window');

  const legacyPushDay = createStarterPushDayScenePlan();
  const upgradedPlans = upgradeStarterScenePlanIfStale([legacyPushDay]);
  assert.deepEqual(upgradedPlans, []);
});

test('Pass 2 #4: filterScenePlansForLocation strictly binds plans to the active room', () => {
  const loft = BUILT_IN_STUDIO_ROOM_PRESETS[0];
  const kitchen = BUILT_IN_STUDIO_ROOM_PRESETS[1];
  const planA = { ...createStarterPushDayScenePlan(), id: 'plan-loft', locationId: loft.id };
  const planB = { ...createStarterPushDayScenePlan(), id: 'plan-kitchen', locationId: kitchen.id };

  const onlyLoft = filterScenePlansForLocation([planA, planB], loft.id);
  assert.equal(onlyLoft.length, 1);
  assert.equal(onlyLoft[0].id, 'plan-loft');

  const emptyRoom = filterScenePlansForLocation([planA, planB], 'room-unplanned');
  assert.equal(emptyRoom.length, 0);
});

test('Pass 2 #5 & #6: clean topic extraction avoids Mad-Libs and Hook Battle exposes 1-10 rubric', () => {
  const cleaned = extractCleanTopicCore('How to film sharper skincare tutorials at home');
  assert.ok(cleaned.length > 0);
  assert.equal(/^how to /i.test(cleaned), false);

  const pairs = buildStoryLocationPairs({
    storyIdea: 'How to structure a 30-second SaaS product demo',
    arcId: 'observer-confession',
    location: BUILT_IN_STUDIO_ROOM_PRESETS[0],
    gearSetup: 'iPhone 15 Pro + Tripod',
  });
  assert.ok(pairs.length > 0);
  assert.equal(pairs.some((p) => /you are doing how to/i.test(p.openingHook)), false);

  const sampleScript = {
    ...createBlankBlueprint(1),
    title: 'Why your morning espresso tastes sour',
    goal: 'Fix under-extraction in 30 seconds',
  };
  const diagnosis = diagnoseFlopScript(sampleScript);
  const rescues = buildLocalFlopRescues(sampleScript, diagnosis);
  assert.ok(rescues.length > 0);
  assert.equal(rescues.some((r) => /nobody talks about why your/i.test(r.rescuedHook)), false);

  const matrix = buildLocalHookBattleMatrix('Lighting a small desk setup with one window', []);
  assert.ok(matrix.length >= 3);
  for (const item of matrix) {
    assert.ok(item.rubric, 'Expected rubric breakdown on HookBattleCandidate');
    assert.ok(item.rubric.overall >= 1 && item.rubric.overall <= 10);
    assert.ok(item.rubric.curiosity >= 1 && item.rubric.curiosity <= 10);
    assert.ok(item.rubric.clarity >= 1 && item.rubric.clarity <= 10);
    assert.ok(item.rubric.specificity >= 1 && item.rubric.specificity <= 10);
    assert.ok(item.rubric.stopScroll >= 1 && item.rubric.stopScroll <= 10);
  }

  const scored = scoreHookAgainstWinners(
    {
      spokenHook: 'Cut overhead lamps and rotate 45 degrees to the window.',
      onScreenText: '1 WINDOW FIX',
      visualFirst3Seconds: 'Split-screen overhead vs 45-degree window key light.',
      archetypeId: 'side-by-side-proof',
    },
    []
  );
  assert.ok(scored.rubric.overall >= 1 && scored.rubric.overall <= 10);

  const clusters = clusterNotesIntoMiniSeries('Use one window key light at 45 degrees.\nPlace the mic 15 cm from your chin.', [
    {
      id: 'n1',
      title: 'How to frame desk lighting',
      content: 'Use one window key light at 45 degrees.',
      category: 'hook',
      priority: 'normal',
      remindAt: null,
      status: 'inbox',
      snoozeCount: 0,
      pinned: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ]);
  assert.ok(clusters.length >= 1);
});
