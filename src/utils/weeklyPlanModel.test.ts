import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAutoWeeklyPlanProposals,
  computeWeeklyConsistencySummary,
  formatWeekRangeLabel,
  getShiftedDateKeyInWeek,
  getWeekDaysForOffset,
  pickTodayFocusItem,
} from './weeklyPlanModel.ts';
import type { CalendarPlanItem, ScriptBlueprint } from '../types/script.ts';

function makeScript(overrides: Partial<ScriptBlueprint>): ScriptBlueprint {
  const now = '2026-12-18T10:00:00.000Z';
  return {
    id: overrides.id || 'script-1',
    dayNumber: 1,
    seriesTotal: 30,
    title: overrides.title || '3-Second Hook Formula',
    subtitle: 'Adapted',
    category: 'Creator Growth',
    targetLength: '~35s',
    goal: 'Retention',
    studioSetup: { framingAndLighting: 'Eye level', bRollNeeded: 'None' },
    timeline: [],
    caption: 'Caption',
    productionStage: overrides.productionStage || 'scripted',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeTask(overrides: Partial<CalendarPlanItem>): CalendarPlanItem {
  const now = '2026-12-18T10:00:00.000Z';
  return {
    id: overrides.id || 'task-1',
    dateKey: overrides.dateKey || '2026-12-18',
    title: overrides.title || 'Film Hook Test',
    category: overrides.category || 'film',
    priority: overrides.priority || 'important',
    completed: overrides.completed ?? false,
    linkedScriptId: overrides.linkedScriptId,
    createdAt: now,
    updatedAt: now,
  };
}

test('getWeekDaysForOffset returns Monday through Sunday with exact today marker', () => {
  // Dec 18, 2026 is a Friday
  const friday = new Date(2026, 11, 18);
  const week = getWeekDaysForOffset(friday, 0);
  assert.equal(week.length, 7);
  assert.equal(week[0].dayShort, 'Mon');
  assert.equal(week[0].dateKey, '2026-12-14');
  assert.equal(week[4].dayShort, 'Fri');
  assert.equal(week[4].dateKey, '2026-12-18');
  assert.equal(week[4].isToday, true);
  assert.equal(week[0].isPast, true);
  assert.equal(week[6].dayShort, 'Sun');
  assert.equal(week[6].dateKey, '2026-12-20');
  assert.equal(formatWeekRangeLabel(week), 'Dec 14 – 20');
});

test('computeWeeklyConsistencySummary accurately tracks posts, films, today queue, and score', () => {
  const friday = new Date(2026, 11, 18);
  const week = getWeekDaysForOffset(friday, 0);
  const tasks: CalendarPlanItem[] = [
    makeTask({ id: 't1', dateKey: '2026-12-14', category: 'post', completed: true }),
    makeTask({ id: 't2', dateKey: '2026-12-16', category: 'film', completed: true }),
    makeTask({ id: 't3', dateKey: '2026-12-18', category: 'post', completed: false }),
    makeTask({ id: 't4', dateKey: '2026-12-20', category: 'post', completed: false }),
  ];

  const summary = computeWeeklyConsistencySummary(tasks, week, 3);
  assert.equal(summary.postsScheduled, 3);
  assert.equal(summary.postsCompleted, 1);
  assert.equal(summary.filmsScheduled, 1);
  assert.equal(summary.todayPendingCount, 1);
  assert.equal(summary.activeDaysCount, 4);
  assert.equal(summary.consistencyPct, 60); // 40% scheduled (3/3) + 20% executed (1/3 * 60)
  assert.ok(summary.statusHeadline.includes('Post today'));
});

test('pickTodayFocusItem prioritizes today tasks before unscheduled scripts and empty state', () => {
  const scriptA = makeScript({ id: 's-a', title: 'Camera Angle Tip', productionStage: 'scripted' });
  const todayTask = makeTask({
    id: 't-film',
    dateKey: '2026-12-18',
    category: 'film',
    title: 'Film: Camera Angle Tip',
    linkedScriptId: 's-a',
  });

  const focusTask = pickTodayFocusItem([todayTask], [scriptA], '2026-12-18');
  assert.equal(focusTask.kind, 'task');
  assert.equal(focusTask.ctaLabel, 'Open Teleprompter');
  assert.equal(focusTask.script?.id, 's-a');

  const focusScript = pickTodayFocusItem([], [scriptA], '2026-12-18');
  assert.equal(focusScript.kind, 'unscheduled_script');
  assert.equal(focusScript.ctaLabel, 'Schedule Film Today');

  const focusEmpty = pickTodayFocusItem([], [], '2026-12-18');
  assert.equal(focusEmpty.kind, 'empty');
  assert.equal(focusEmpty.ctaLabel, 'Auto-Plan My Week');
});

test('buildAutoWeeklyPlanProposals pairs unscheduled scripts and fills up to weeklyPostTarget without duplicates', () => {
  const monday = new Date(2026, 11, 14);
  const week = getWeekDaysForOffset(monday, 0);
  const s1 = makeScript({ id: 's1', title: 'Hook Breakdown', productionStage: 'scripted' });
  const s2 = makeScript({ id: 's2', title: 'B-Roll Pacing', productionStage: 'edited' });

  const proposals = buildAutoWeeklyPlanProposals([s1, s2], [], week, 3);
  const postProposals = proposals.filter((p) => p.category === 'post');
  assert.equal(postProposals.length, 3);
  assert.equal(proposals.some((p) => p.linkedScriptId === 's1' && p.category === 'film'), true);
  assert.equal(proposals.some((p) => p.linkedScriptId === 's1' && p.category === 'post'), true);
  assert.equal(proposals.some((p) => p.linkedScriptId === 's2' && p.category === 'post'), true);
  // s2 is already edited, so it should NOT create a redundant film task
  assert.equal(proposals.some((p) => p.linkedScriptId === 's2' && p.category === 'film'), false);
});

test('getShiftedDateKeyInWeek safely moves tasks within Mon-Sun boundaries', () => {
  const week = getWeekDaysForOffset(new Date(2026, 11, 18), 0);
  assert.equal(getShiftedDateKeyInWeek('2026-12-14', -1, week), null);
  assert.equal(getShiftedDateKeyInWeek('2026-12-14', 1, week), '2026-12-15');
  assert.equal(getShiftedDateKeyInWeek('2026-12-20', 1, week), null);
  assert.equal(getShiftedDateKeyInWeek('2026-12-20', -1, week), '2026-12-19');
});
