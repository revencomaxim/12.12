import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DOCUMENTARY_STYLE_PLAYBOOK,
  buildLocalBangerRemixes,
  buildLocalFlopRescues,
  buildLocalHookBattleMatrix,
  buildStoryLocationPairs,
  clusterNotesIntoMiniSeries,
  diagnoseFlopScript,
  scoreHookAgainstWinners,
  toDraftableBrainstormIdea,
} from './brainstormToolkitUtils';
import { REFERENCE_SCRIPTS } from '../data/referenceScripts';
import { createBlankBlueprint } from './scriptUtils';
import { DEFAULT_TWO_FLOOR_GYM_LOCATION } from './sceneDirectorUtils';
import type { IdeaNote } from '../types/script';

test('buildLocalBangerRemixes generates 3 distinct proven follow-up angles including a 25s hook-first cut', () => {
  const banger = {
    ...REFERENCE_SCRIPTS[0],
    id: 'banger-1',
    performanceLog: {
      outcome: 'banger' as const,
      views: 94000,
      saves: 3800,
      lesson: 'Split-screen shutter speed proof in first 2 seconds',
      loggedAt: '2026-11-27T08:00:00.000Z',
    },
  };

  const remixes = buildLocalBangerRemixes(banger);
  assert.equal(remixes.length, 3);
  assert.deepEqual(
    remixes.map((r) => r.angleType),
    ['part-2', 'contrarian', 'fast-25s']
  );
  assert.equal(remixes[2].targetSeconds, 25);
  assert.match(remixes[0].whyItWorks, /Split-screen shutter speed proof/);
});

test('buildStoryLocationPairs applies the candid self-documentary playbook to mapped gym rooms without brand names', () => {
  assert.equal(DOCUMENTARY_STYLE_PLAYBOOK.length, 10);

  const floor2Zone = DEFAULT_TWO_FLOOR_GYM_LOCATION.zones.find((z) => z.floor === 2);
  assert.ok(floor2Zone, 'Expected at least one Floor 2 zone in default gym');
  const pairs = buildStoryLocationPairs({
    storyIdea: 'Feeling awkward filming yourself in a public gym and why doing it anyway changes everything',
    arcId: 'active-distraction',
    location: DEFAULT_TWO_FLOOR_GYM_LOCATION,
    preferredZoneId: floor2Zone.id,
    gearSetup: '24mm Locked-Off Wide Observer (Floor / Bench · 24fps 1/48)',
  });

  assert.equal(pairs.length, 3);
  assert.equal(pairs[0].zoneId, floor2Zone.id);
  assert.equal(pairs[0].floor, 2);
  for (const pair of pairs) {
    assert.ok(pair.filmingSpot.length > 5);
    assert.ok(pair.hookShapeLabel.length > 5);
    assert.ok(pair.activeDistractionTask.length > 15);
    assert.ok(pair.lightingCue.length > 15);
    assert.ok(pair.impossibleCameraShot.length > 15);
    assert.ok(pair.wardrobeAndBehavior.length > 15);
    assert.ok(pair.audioAndMood.length > 15);
    assert.equal(/basic[\s-]?fit|mcfit/i.test(JSON.stringify(pair)), false);
  }
});

test('diagnoseFlopScript and buildLocalFlopRescues catch bloated hooks and pitch 3 stronger re-angles', () => {
  const flop = createBlankBlueprint(35, 30);
  flop.id = 'flop-35';
  flop.title = 'Flat Gym Lighting Fix';
  flop.timeline[0].spokenScript =
    'Hey guys welcome back to my channel today I really want to sit down and explain every single reason why your overhead fluorescent gym lighting looks flat and boring whenever you pull out your mirrorless camera.';
  flop.performanceLog = {
    outcome: 'flop',
    views: 620,
    lesson: 'Too slow in the opening 4 seconds',
    loggedAt: '2026-11-26T10:00:00.000Z',
  };

  const diagnosis = diagnoseFlopScript(flop);
  assert.equal(diagnosis.outcomeLabel, 'Logged Flop');
  assert.equal(diagnosis.severity, 'high');
  assert.ok(diagnosis.issues.some((i) => i.category === 'Weak Hook'));

  const rescues = buildLocalFlopRescues(flop, diagnosis);
  assert.equal(rescues.length, 3);
  assert.ok(rescues.some((r) => r.targetSeconds <= 30));
  assert.ok(rescues.every((r) => r.rescuedHook.length > 15 && r.visualFix.length > 15));
});

test('clusterNotesIntoMiniSeries groups raw voice rants and Idea Notes into 3-part Day 1-3 mini-series', () => {
  const rawDump = [
    'Stop shooting overhead fluorescent gym lights — expose -0.7 EV and hug window shadows.',
    'Drop a 24mm lens on the floor behind the dumbbell rack for impossible foreground depth.',
    'Why showing up alone at 10 PM builds a story worth filming even when nobody watches.',
    'Stack subtle 35mm halation in DaVinci Resolve instead of slamming one heavy LUT.',
  ].join('\n');

  const notes: IdeaNote[] = [
    {
      id: 'n1',
      title: 'Gym mirror rim light hack',
      content: 'Use the clerestory light behind the mirrors for dramatic shoulder rim contrast',
      category: 'b-roll',
      priority: 'important',
      status: 'inbox',
      pinned: false,
      remindAt: null,
      snoozeCount: 0,
      createdAt: '2026-11-27T08:00:00.000Z',
      updatedAt: '2026-11-27T08:00:00.000Z',
    },
  ];

  const seriesList = clusterNotesIntoMiniSeries(rawDump, notes);
  assert.ok(seriesList.length >= 2);
  for (const series of seriesList) {
    assert.equal(series.episodes.length, 3);
    assert.deepEqual(
      series.episodes.map((e) => e.dayIndex),
      [1, 2, 3]
    );
    assert.ok(series.sourceSnippets.length >= 1);
  }
});

test('buildLocalHookBattleMatrix generates 5 competing hook archetypes ranked transparently against winners', () => {
  const banger = {
    ...REFERENCE_SCRIPTS[0],
    id: 'banger-hook-ref',
    performanceLog: {
      outcome: 'banger' as const,
      views: 112000,
      saves: 4900,
      lesson: 'Split-screen sharpness comparison drove massive saves',
      loggedAt: '2026-11-27T09:00:00.000Z',
    },
  };

  const candidates = buildLocalHookBattleMatrix('kill digital sharpness with mist filter + 1/48 shutter', [
    banger,
    ...REFERENCE_SCRIPTS,
  ]);
  assert.equal(candidates.length, 5);
  const archetypes = new Set(candidates.map((c) => c.archetypeId));
  assert.equal(archetypes.size, 5);
  assert.equal(candidates[0].rank, 1);
  assert.equal(candidates[4].rank, 5);
  assert.ok(candidates[0].scores.overall >= candidates[1].scores.overall);
  assert.ok(candidates[0].closestWinnerTitle.length > 0);

  // Verify shorter punchy hook scores faster than a bloated 35-word hook
  const fastEval = scoreHookAgainstWinners(
    {
      spokenHook: 'Stop shooting 60fps in dark gyms—watch this 24fps switch.',
      onScreenText: 'STOP 60FPS',
      visualFirst3Seconds: 'Split-screen 60fps vs 24fps gym lift macro close-up',
      archetypeId: 'side-by-side-proof',
    },
    [banger]
  );
  const slowEval = scoreHookAgainstWinners(
    {
      spokenHook:
        'Hey everybody today I want to spend a little bit of time talking to you about all the complicated technical reasons why shooting at sixty frames per second inside a dimly lit gym might not always look great.',
      onScreenText: 'CAMERA TIPS FOR BEGINNERS TODAY',
      visualFirst3Seconds: 'Talking at desk',
      archetypeId: 'story-open',
    },
    [banger]
  );
  assert.ok(fastEval.scores.overall > slowEval.scores.overall);
  assert.ok(fastEval.scores.speedScore > slowEval.scores.speedScore);

  const idea = toDraftableBrainstormIdea({
    id: 'draft-1',
    title: 'Test Idea',
    subtitle: 'Sub',
    contrarianAngle: 'Angle',
    visualHookConcept: 'Hook',
    secretSauceTwist: 'Twist',
    whyOriginal: 'Original',
    nextDayBridge: 'Next',
    targetSeconds: 25,
  });
  assert.equal(idea.targetLength, '~25 seconds');
});
