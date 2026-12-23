import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearResolvedTriggers,
  computeDirectorGuidancePlan,
  computeDismissFactor,
  computeRecencyFactor,
  diagnoseMetricMismatches,
  DIRECTOR_DEFAULT_SNOOZE_MS,
  DIRECTOR_SILENCE_FLOOR,
  DIRECTOR_TRIGGER_SPECS,
  dismissDirectorMove,
  recordDirectorMoveShown,
  snoozeDirectorMove,
  type DirectorTriggerId,
  type DirectorWorkspaceSnapshot,
} from './directorGuidanceEngine.ts';

const NOW_MS = Date.parse('2026-12-23T12:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const TODAY_KEY = '2026-12-23';

function isoAgo(msAgo: number): string {
  return new Date(NOW_MS - msAgo).toISOString();
}

function makeBaseSnapshot(
  overrides: Partial<DirectorWorkspaceSnapshot> = {}
): DirectorWorkspaceSnapshot {
  return {
    nowMs: NOW_MS,
    todayDateKey: TODAY_KEY,
    hasCompletedDna: true,
    scripts: [
      {
        id: 's-posted-recent',
        title: 'Baseline Posted Reel',
        productionStage: 'posted',
        targetDurationSeconds: 35,
        updatedAt: isoAgo(12 * HOUR_MS),
        hasPerformanceLog: true,
      },
    ],
    calendarTasks: [
      { id: 'c1', dateKey: '2026-12-25', title: 'Film B', category: 'film', completed: false },
      { id: 'c2', dateKey: '2026-12-27', title: 'Post B', category: 'post', completed: false },
    ],
    loggedPosts: [],
    trackedOutliers: [],
    creatorDna: {
      aiWorkspace: {
        creatorArchetype: 'part_time_builder',
        dailyTimeWindowMin: 30,
        weeklyShootStyle: 'daily_sprint',
        coachingVerbosityOverride: 'auto',
      },
    },
    lastUserActivityAtMs: NOW_MS - 2 * HOUR_MS,
    history: {},
    ...overrides,
  };
}

test('All 10 telemetry triggers exist with exact base weights & urgency multipliers and fire under exact conditions', () => {
  const expectedWeights: Record<DirectorTriggerId, [number, number]> = {
    COLD_START_FIRST_WIN: [98, 1.1],
    ANTI_BUSYWORK_UNFILMED: [95, 1.25],
    SHOOT_OVERDUE_FIT: [90, 1.15],
    RESULTS_LOOP_BROKEN: [88, 1.15],
    MOMENTUM_FOLLOWUP: [86, 1.25],
    DRAFT_OVER_EDIT_LOOP: [84, 1.1],
    FRESH_TRACKED_OUTLIER: [82, 1.2],
    PIPELINE_LOW_BUFFER: [80, 1.15],
    FORMAT_FATIGUE_DRIFT: [76, 1.1],
    WEEKLY_PLAN_RITUAL: [72, 1.05],
  };

  assert.equal(Object.keys(DIRECTOR_TRIGGER_SPECS).length, 10);
  for (const [id, [w, u]] of Object.entries(expectedWeights)) {
    const spec = DIRECTOR_TRIGGER_SPECS[id as DirectorTriggerId];
    assert.equal(spec.baseWeight, w, `${id} baseWeight`);
    assert.equal(spec.urgencyMultiplier, u, `${id} urgencyMultiplier`);
  }

  // 1. COLD_START_FIRST_WIN
  const cold = computeDirectorGuidancePlan(makeBaseSnapshot({ hasCompletedDna: false, scripts: [] }));
  assert.ok(cold.rawActiveTriggerIds.includes('COLD_START_FIRST_WIN'));
  assert.equal(cold.primaryMove?.id, 'COLD_START_FIRST_WIN');
  assert.equal(cold.primaryMove?.destination.type, 'open_dna');

  // 2. ANTI_BUSYWORK_UNFILMED
  const busy = computeDirectorGuidancePlan(
    makeBaseSnapshot({
      scripts: [
        { id: 'r1', title: 'Long Script', productionStage: 'scripted', targetDurationSeconds: 60, updatedAt: isoAgo(7 * DAY_MS) },
        { id: 'r2', title: 'Shortest 20s Hook', productionStage: 'scripted', targetDurationSeconds: 20, updatedAt: isoAgo(6 * DAY_MS) },
        { id: 'r3', title: 'Medium Script', productionStage: 'scripted', targetDurationSeconds: 45, updatedAt: isoAgo(6 * DAY_MS) },
      ],
    })
  );
  assert.ok(busy.rawActiveTriggerIds.includes('ANTI_BUSYWORK_UNFILMED'));
  assert.equal(busy.primaryMove?.id, 'ANTI_BUSYWORK_UNFILMED');
  assert.deepEqual(busy.primaryMove?.destination, {
    type: 'open_teleprompter',
    scriptId: 'r2',
    scriptTitle: 'Shortest 20s Hook',
  });

  // 3. SHOOT_OVERDUE_FIT
  const overdue = computeDirectorGuidancePlan(
    makeBaseSnapshot({
      scripts: [{ id: 's-due', title: 'Due Film Script', productionStage: 'scripted', targetDurationSeconds: 30, updatedAt: isoAgo(1 * DAY_MS) }],
      calendarTasks: [
        { id: 't-due', dateKey: '2026-12-22', title: 'Shoot Hook A', category: 'film', completed: false, linkedScriptId: 's-due' },
        { id: 't2', dateKey: '2026-12-26', title: 'Post Hook A', category: 'post', completed: false },
      ],
    })
  );
  assert.ok(overdue.rawActiveTriggerIds.includes('SHOOT_OVERDUE_FIT'));
  assert.equal(overdue.primaryMove?.destination.type, 'open_teleprompter');

  // 4. RESULTS_LOOP_BROKEN
  const resultsBroken = computeDirectorGuidancePlan(
    makeBaseSnapshot({
      scripts: [
        { id: 's-old-post', title: 'Posted 3 Days Ago', productionStage: 'posted', updatedAt: isoAgo(72 * HOUR_MS), hasPerformanceLog: false },
      ],
    })
  );
  assert.ok(resultsBroken.rawActiveTriggerIds.includes('RESULTS_LOOP_BROKEN'));
  assert.equal(resultsBroken.primaryMove?.destination.type, 'open_results');

  // 5. MOMENTUM_FOLLOWUP
  const momentum = computeDirectorGuidancePlan(
    makeBaseSnapshot({
      loggedPosts: [
        { id: 'p1', title: 'Normal 1', views: 1000, shares: 10, loggedAtMs: NOW_MS - 10 * DAY_MS },
        { id: 'p2', title: 'Normal 2', views: 1200, shares: 12, loggedAtMs: NOW_MS - 6 * DAY_MS },
        { id: 'p3', title: 'Viral Hit', views: 4800, shares: 80, loggedAtMs: NOW_MS - 12 * HOUR_MS },
      ],
    })
  );
  assert.ok(momentum.rawActiveTriggerIds.includes('MOMENTUM_FOLLOWUP'));
  assert.equal(momentum.primaryMove?.id, 'MOMENTUM_FOLLOWUP');

  // 6. DRAFT_OVER_EDIT_LOOP
  const overEdit = computeDirectorGuidancePlan(
    makeBaseSnapshot({
      scripts: [
        {
          id: 's-loop',
          title: 'Over-Tweaked Gem',
          productionStage: 'scripted',
          editRevisionCount: 5,
          lastPreFlightScore: 8.6,
          updatedAt: isoAgo(3 * HOUR_MS),
        },
      ],
    })
  );
  assert.ok(overEdit.rawActiveTriggerIds.includes('DRAFT_OVER_EDIT_LOOP'));
  assert.equal(overEdit.primaryMove?.destination.type, 'open_teleprompter');

  // 7. FRESH_TRACKED_OUTLIER
  const tracked = computeDirectorGuidancePlan(
    makeBaseSnapshot({
      trackedOutliers: [
        {
          shortcode: 'ABC123',
          creatorHandle: 'kallaway',
          title: 'Stop Doing This Hook',
          outlierRatio: 5.4,
          postedAtMs: NOW_MS - 14 * HOUR_MS,
        },
      ],
    })
  );
  assert.ok(tracked.rawActiveTriggerIds.includes('FRESH_TRACKED_OUTLIER'));
  assert.equal(tracked.primaryMove?.destination.type, 'remix_tracked_outlier');

  // 8. PIPELINE_LOW_BUFFER
  const lowBuf = computeDirectorGuidancePlan(
    makeBaseSnapshot({
      scripts: [{ id: 's-done', title: 'Done', productionStage: 'posted', updatedAt: isoAgo(10 * HOUR_MS), hasPerformanceLog: true }],
      calendarTasks: [
        { id: 't-soon', dateKey: '2026-12-24', title: 'Publish Slot', category: 'post', completed: false },
        { id: 't-later', dateKey: '2026-12-27', title: 'Second Slot', category: 'post', completed: false },
      ],
    })
  );
  assert.ok(lowBuf.rawActiveTriggerIds.includes('PIPELINE_LOW_BUFFER'));
  assert.equal(lowBuf.primaryMove?.destination.type, 'open_explore');

  // 9. FORMAT_FATIGUE_DRIFT
  const fatigue = computeDirectorGuidancePlan(
    makeBaseSnapshot({
      loggedPosts: [
        { id: 'f1', title: 'TH 1', formatKey: 'talking_head', views: 500, loggedAtMs: NOW_MS - 3 * DAY_MS },
        { id: 'f2', title: 'TH 2', formatKey: 'talking_head', views: 550, loggedAtMs: NOW_MS - 4 * DAY_MS },
        { id: 'f3', title: 'TH 3', formatKey: 'talking_head', views: 600, loggedAtMs: NOW_MS - 5 * DAY_MS },
        { id: 'f4', title: 'TH 4', formatKey: 'talking_head', views: 1800, loggedAtMs: NOW_MS - 8 * DAY_MS },
        { id: 'f5', title: 'TH 5', formatKey: 'talking_head', views: 2000, loggedAtMs: NOW_MS - 10 * DAY_MS },
        { id: 'f6', title: 'Older 1', formatKey: 'voiceover_broll', views: 2400, loggedAtMs: NOW_MS - 15 * DAY_MS },
      ],
    })
  );
  assert.ok(fatigue.rawActiveTriggerIds.includes('FORMAT_FATIGUE_DRIFT'));

  // 10. WEEKLY_PLAN_RITUAL
  const weekly = computeDirectorGuidancePlan(makeBaseSnapshot({ calendarTasks: [] }));
  assert.ok(weekly.rawActiveTriggerIds.includes('WEEKLY_PLAN_RITUAL'));
  assert.equal(weekly.primaryMove?.destination.type, 'open_calendar');
});

test('Priority ordering: ANTI_BUSYWORK_UNFILMED outranks FRESH_TRACKED_OUTLIER and WEEKLY_PLAN_RITUAL and selects shortest script', () => {
  const plan = computeDirectorGuidancePlan(
    makeBaseSnapshot({
      scripts: [
        { id: 's-60', title: '60s Deep Dive', productionStage: 'scripted', targetDurationSeconds: 60, updatedAt: isoAgo(7 * DAY_MS) },
        { id: 's-18', title: '18s Quick Win', productionStage: 'scripted', targetDurationSeconds: 18, updatedAt: isoAgo(6 * DAY_MS) },
        { id: 's-40', title: '40s Walkthrough', productionStage: 'scripted', targetDurationSeconds: 40, updatedAt: isoAgo(6 * DAY_MS) },
      ],
      calendarTasks: [],
      trackedOutliers: [
        { shortcode: 'OUT1', creatorHandle: 'creatorx', title: '6x Hook', outlierRatio: 6.0, postedAtMs: NOW_MS - 8 * HOUR_MS },
      ],
    })
  );

  assert.equal(plan.primaryMove?.id, 'ANTI_BUSYWORK_UNFILMED');
  assert.equal(plan.primaryMove?.destination.type, 'open_teleprompter');
  if (plan.primaryMove?.destination.type === 'open_teleprompter') {
    assert.equal(plan.primaryMove.destination.scriptId, 's-18');
  }
  const secIds = plan.secondaryMoves.map((m) => m.id);
  assert.deepEqual(secIds, ['FRESH_TRACKED_OUTLIER', 'WEEKLY_PLAN_RITUAL']);
});

test('Recency-recovering bandit, dismiss decay, 30.0 Silence Floor, snooze suppression, inactivity pause & auto-resolution', () => {
  // Recency recovery curve: just shown -> low R (~0.15), after 7 days -> 0.50, after 28 days -> >0.93
  const rNever = computeRecencyFactor(null, NOW_MS);
  const rJustShown = computeRecencyFactor(NOW_MS - 10 * 60 * 1000, NOW_MS);
  const r7Days = computeRecencyFactor(NOW_MS - 7 * DAY_MS, NOW_MS);
  const r28Days = computeRecencyFactor(NOW_MS - 28 * DAY_MS, NOW_MS);
  assert.equal(rNever, 1.0);
  assert.ok(rJustShown < 0.25 && rJustShown >= 0.15, `rJustShown=${rJustShown}`);
  assert.equal(r7Days, 0.5);
  assert.ok(r28Days > 0.92, `r28Days=${r28Days}`);

  // Dismiss decay: 0.45^n -> 2 dismissals on WEEKLY_PLAN_RITUAL (72*1.05*0.2025 = 15.31 < 30.0) drops below Silence Floor!
  assert.equal(computeDismissFactor(0), 1);
  assert.equal(computeDismissFactor(1), 0.45);
  assert.equal(computeDismissFactor(2), 0.2);

  let hist = {};
  hist = dismissDirectorMove(hist, 'WEEKLY_PLAN_RITUAL', NOW_MS - 20 * DAY_MS);
  hist = dismissDirectorMove(hist, 'WEEKLY_PLAN_RITUAL', NOW_MS - 10 * DAY_MS);
  // Make recency high (lastShownAtMs 10d ago) so ONLY dismiss decay pushes below silence floor
  const after2Dismiss = computeDirectorGuidancePlan(
    makeBaseSnapshot({ calendarTasks: [], history: hist })
  );
  assert.equal(after2Dismiss.primaryMove, null);
  assert.equal(after2Dismiss.activeBadgeCount, 0);
  assert.ok(DIRECTOR_SILENCE_FLOOR === 30.0);

  // Snooze suppression until expiry
  const snoozedHist = snoozeDirectorMove({}, 'WEEKLY_PLAN_RITUAL', DIRECTOR_DEFAULT_SNOOZE_MS, NOW_MS);
  const duringSnooze = computeDirectorGuidancePlan(
    makeBaseSnapshot({ calendarTasks: [], history: snoozedHist })
  );
  assert.equal(duringSnooze.primaryMove, null);

  const afterSnooze = computeDirectorGuidancePlan(
    makeBaseSnapshot({
      nowMs: NOW_MS + DIRECTOR_DEFAULT_SNOOZE_MS + 60_000,
      calendarTasks: [],
      history: snoozedHist,
    })
  );
  assert.equal(afterSnooze.primaryMove?.id, 'WEEKLY_PLAN_RITUAL');

  // 7-day inactivity pause suppresses nagging triggers (e.g. ANTI_BUSYWORK_UNFILMED)
  const inactivePlan = computeDirectorGuidancePlan(
    makeBaseSnapshot({
      lastUserActivityAtMs: NOW_MS - 9 * DAY_MS,
      scripts: [
        { id: 'r1', title: 'S1', productionStage: 'scripted', targetDurationSeconds: 20, updatedAt: isoAgo(10 * DAY_MS) },
        { id: 'r2', title: 'S2', productionStage: 'scripted', targetDurationSeconds: 30, updatedAt: isoAgo(10 * DAY_MS) },
        { id: 'r3', title: 'S3', productionStage: 'scripted', targetDurationSeconds: 40, updatedAt: isoAgo(10 * DAY_MS) },
      ],
      calendarTasks: [],
    })
  );
  assert.equal(inactivePlan.inactivityPaused, true);
  assert.equal(inactivePlan.primaryMove, null);

  // clearResolvedTriggers clears history once trigger is resolved
  const shownHist = recordDirectorMoveShown(snoozedHist, 'ANTI_BUSYWORK_UNFILMED', NOW_MS);
  const { nextState, changed } = clearResolvedTriggers(shownHist, ['WEEKLY_PLAN_RITUAL']);
  assert.equal(changed, true);
  assert.equal(nextState.ANTI_BUSYWORK_UNFILMED, undefined);
  assert.ok(nextState.WEEKLY_PLAN_RITUAL);
});

test('Split-Inbox cap: 7+ simultaneous triggers strictly return 1 primaryMove + max 3 secondaryMoves (activeBadgeCount <= 4)', () => {
  const megaPlan = computeDirectorGuidancePlan(
    makeBaseSnapshot({
      hasCompletedDna: false,
      scripts: [
        { id: 'r1', title: 'Ready 1', productionStage: 'scripted', targetDurationSeconds: 20, updatedAt: isoAgo(7 * DAY_MS), editRevisionCount: 5, lastPreFlightScore: 8.5 },
        { id: 'r2', title: 'Ready 2', productionStage: 'scripted', targetDurationSeconds: 30, updatedAt: isoAgo(7 * DAY_MS) },
        { id: 'r3', title: 'Ready 3', productionStage: 'scripted', targetDurationSeconds: 40, updatedAt: isoAgo(7 * DAY_MS) },
        { id: 'p-old', title: 'Unlogged Post', productionStage: 'posted', updatedAt: isoAgo(72 * HOUR_MS), hasPerformanceLog: false },
      ],
      calendarTasks: [
        { id: 't-due', dateKey: '2026-12-22', title: 'Overdue Film', category: 'film', completed: false, linkedScriptId: 'r1' },
      ],
      loggedPosts: [
        { id: 'f1', title: 'Breakout Hit', formatKey: 'talking_head', views: 6000, shares: 100, loggedAtMs: NOW_MS - 12 * HOUR_MS },
        { id: 'f2', title: 'Norm 1', formatKey: 'talking_head', views: 1000, shares: 5, loggedAtMs: NOW_MS - 4 * DAY_MS },
        { id: 'f3', title: 'Norm 2', formatKey: 'talking_head', views: 1000, shares: 5, loggedAtMs: NOW_MS - 6 * DAY_MS },
      ],
      trackedOutliers: [
        { shortcode: 'OUT9', creatorHandle: 'rival', title: '5x Hit', outlierRatio: 5.2, postedAtMs: NOW_MS - 10 * HOUR_MS },
      ],
    })
  );

  assert.ok(megaPlan.rawActiveTriggerIds.length >= 7, `Expected >=7 raw triggers, got ${megaPlan.rawActiveTriggerIds.length}`);
  assert.ok(megaPlan.primaryMove !== null);
  assert.equal(megaPlan.secondaryMoves.length, 3);
  assert.equal(megaPlan.activeBadgeCount, 4);
});

test('Adaptive verbosity: novice_full (2-3 sentences) vs mastered_shorthand (<= 15 words across every trigger)', () => {
  const triggerScenario = makeBaseSnapshot({
    hasCompletedDna: false,
    scripts: [
      { id: 'r1', title: 'Ready 1', productionStage: 'scripted', targetDurationSeconds: 20, updatedAt: isoAgo(7 * DAY_MS), editRevisionCount: 5, lastPreFlightScore: 8.5 },
      { id: 'r2', title: 'Ready 2', productionStage: 'scripted', targetDurationSeconds: 30, updatedAt: isoAgo(7 * DAY_MS) },
      { id: 'r3', title: 'Ready 3', productionStage: 'scripted', targetDurationSeconds: 40, updatedAt: isoAgo(7 * DAY_MS) },
      { id: 'p-old', title: 'Unlogged Post', productionStage: 'posted', updatedAt: isoAgo(72 * HOUR_MS), hasPerformanceLog: false },
    ],
    calendarTasks: [
      { id: 't-due', dateKey: '2026-12-22', title: 'Overdue Film', category: 'film', completed: false, linkedScriptId: 'r1' },
    ],
    trackedOutliers: [
      { shortcode: 'OUT9', creatorHandle: 'rival', title: '5x Hit', outlierRatio: 5.2, postedAtMs: NOW_MS - 10 * HOUR_MS },
    ],
  });

  const novicePlan = computeDirectorGuidancePlan({
    ...triggerScenario,
    creatorDna: { aiWorkspace: { coachingVerbosityOverride: 'novice_full' } },
  });
  const masteredPlan = computeDirectorGuidancePlan({
    ...triggerScenario,
    creatorDna: { aiWorkspace: { coachingVerbosityOverride: 'mastered_shorthand' } },
  });

  assert.equal(novicePlan.verbosityMode, 'novice_full');
  assert.equal(masteredPlan.verbosityMode, 'mastered_shorthand');

  const noviceWords = (novicePlan.primaryMove?.whyThisWorks || '').split(/\s+/).length;
  const masteredWords = (masteredPlan.primaryMove?.whyThisWorks || '').split(/\s+/).length;
  assert.ok(noviceWords >= 18, `Expected full novice micro-lesson (>=18 words), got ${noviceWords}`);
  assert.ok(masteredWords <= 15, `Expected mastered shorthand <= 15 words, got ${masteredWords}`);

  for (const move of [masteredPlan.primaryMove, ...masteredPlan.secondaryMoves]) {
    if (!move) continue;
    const wc = move.whyThisWorks.trim().split(/\s+/).length;
    assert.ok(wc <= 15, `Move ${move.id} mastered_shorthand exceeded 15 words (${wc}): "${move.whyThisWorks}"`);
  }
});

test('Metric-Mismatch Diagnostics flag High Saves + Low Views, High Views + Near-Zero Follows, and 200-500 View Jail', () => {
  const ratioInsights = diagnoseMetricMismatches(
    [
      // High saves + low views (10% save rate, views well below 1400 median)
      { id: 'm1', title: 'Color Grade Cheat Sheet', views: 450, saves: 45, followersGained: 1, loggedAtMs: NOW_MS - 2 * DAY_MS },
      // High views + near-zero follows (14,000 views, 4 follows -> 0.028% < 0.2%)
      { id: 'm2', title: 'Random Street Transition', views: 14000, saves: 30, followersGained: 4, loggedAtMs: NOW_MS - 4 * DAY_MS },
      // Healthy median anchor (~1400 views)
      { id: 'm3', title: 'Normal Reel 1', views: 1300, saves: 15, followersGained: 12, loggedAtMs: NOW_MS - 6 * DAY_MS },
      { id: 'm4', title: 'Normal Reel 2', views: 1400, saves: 18, followersGained: 15, loggedAtMs: NOW_MS - 8 * DAY_MS },
      { id: 'm5', title: 'Normal Reel 3', views: 1500, saves: 20, followersGained: 16, loggedAtMs: NOW_MS - 10 * DAY_MS },
    ],
    NOW_MS
  );
  const ratioIds = ratioInsights.map((i) => i.id);
  assert.ok(ratioIds.includes('high_saves_low_views'), `Expected high_saves_low_views, got ${ratioIds}`);
  assert.ok(ratioIds.includes('high_views_low_follows'), `Expected high_views_low_follows, got ${ratioIds}`);

  const jailInsights = diagnoseMetricMismatches(
    [
      { id: 'j1', title: 'Clip 1', views: 260, saves: 2, followersGained: 0, loggedAtMs: NOW_MS - 2 * DAY_MS },
      { id: 'j2', title: 'Clip 2', views: 320, saves: 2, followersGained: 0, loggedAtMs: NOW_MS - 4 * DAY_MS },
      { id: 'j3', title: 'Clip 3', views: 280, saves: 1, followersGained: 0, loggedAtMs: NOW_MS - 5 * DAY_MS },
      { id: 'j4', title: 'Clip 4', views: 410, saves: 2, followersGained: 0, loggedAtMs: NOW_MS - 6 * DAY_MS },
      { id: 'j5', title: 'Clip 5', views: 390, saves: 1, followersGained: 0, loggedAtMs: NOW_MS - 7 * DAY_MS },
    ],
    NOW_MS
  );
  assert.ok(
    jailInsights.some((i) => i.id === 'view_jail_seed_pool'),
    `Expected view_jail_seed_pool, got ${jailInsights.map((i) => i.id)}`
  );
});
