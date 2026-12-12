import test from 'node:test';
import assert from 'node:assert/strict';
import type { CalendarPlanItem } from '../types/script';
import {
  addDaysToDateKey,
  buildMonthCalendarGrid,
  computeDayProgress,
  computeMonthProgress,
  createStarterCalendarItems,
  formatDisplayDate,
  formatMonthYear,
  formatRelativeDayBadge,
  getTasksForDate,
  getUpcomingPlanGroups,
  isValidDateKey,
  normalizeCalendarCategory,
} from './plannerUtils';

function makePlanItem(overrides: Partial<CalendarPlanItem> = {}): CalendarPlanItem {
  return {
    id: 'plan-1',
    dateKey: '2026-11-26',
    title: 'Film gym warm-up hook',
    category: 'film',
    priority: 'normal',
    completed: false,
    createdAt: '2026-11-26T08:00:00.000Z',
    updatedAt: '2026-11-26T08:00:00.000Z',
    ...overrides,
  };
}

test('date key arithmetic and labels work deterministically', () => {
  assert.equal(isValidDateKey('2026-11-26'), true);
  assert.equal(isValidDateKey('2026-1-5'), false);
  assert.equal(addDaysToDateKey('2026-11-26', 1), '2026-11-27');
  assert.equal(addDaysToDateKey('2026-11-30', 1), '2026-12-01');
  assert.equal(addDaysToDateKey('2026-11-01', -1), '2026-10-31');

  assert.equal(formatMonthYear(2026, 10), 'November 2026');
  assert.equal(formatRelativeDayBadge('2026-11-26', '2026-11-26'), 'Today');
  assert.equal(formatRelativeDayBadge('2026-11-27', '2026-11-26'), 'Tomorrow');
  assert.equal(formatRelativeDayBadge('2026-11-29', '2026-11-26'), 'In 3d');
  assert.equal(formatRelativeDayBadge('2026-11-25', '2026-11-26'), 'Yesterday');
  assert.ok(formatDisplayDate('2026-11-26', '2026-11-26').startsWith('Today · '));
  assert.equal(normalizeCalendarCategory('edit'), 'edit');
  assert.equal(normalizeCalendarCategory('invalid'), 'task');
});

test('getTasksForDate orders incomplete before completed and Important before Normal before Low', () => {
  const items: CalendarPlanItem[] = [
    makePlanItem({ id: 'done-imp', priority: 'important', completed: true }),
    makePlanItem({ id: 'low-open', priority: 'low', completed: false }),
    makePlanItem({ id: 'imp-open', priority: 'important', completed: false }),
    makePlanItem({ id: 'norm-open', priority: 'normal', completed: false }),
    makePlanItem({ id: 'other-day', dateKey: '2026-11-27', priority: 'important' }),
  ];

  const sorted = getTasksForDate(items, '2026-11-26');
  assert.deepEqual(
    sorted.map((i) => i.id),
    ['imp-open', 'norm-open', 'low-open', 'done-imp']
  );
});

test('buildMonthCalendarGrid creates Monday-first month cells with visual progress metadata', () => {
  const items: CalendarPlanItem[] = [
    makePlanItem({ id: 't1', dateKey: '2026-11-26', category: 'film', priority: 'important', completed: true }),
    makePlanItem({ id: 't2', dateKey: '2026-11-26', category: 'edit', priority: 'important', completed: false }),
    makePlanItem({ id: 't3', dateKey: '2026-11-28', category: 'post', completed: true }),
  ];

  // November 2026 starts on Sunday -> Monday-first grid has 6 leading days (Oct 26-31) + 30 days = 36 -> 42 cells
  const cells = buildMonthCalendarGrid(2026, 10, '2026-11-26', items);
  assert.equal(cells.length, 42);
  assert.equal(cells[0].dateKey, '2026-10-26');
  assert.equal(cells[0].isCurrentMonth, false);

  const todayCell = cells.find((c) => c.dateKey === '2026-11-26');
  assert.ok(todayCell);
  assert.equal(todayCell.isToday, true);
  assert.equal(todayCell.totalCount, 2);
  assert.equal(todayCell.completedCount, 1);
  assert.equal(todayCell.importantCount, 1);
  assert.equal(todayCell.completionPercent, 50);
  assert.deepEqual(todayCell.categories.sort(), ['edit', 'film']);
});

test('getUpcomingPlanGroups separates carriedOver past unfinished tasks and chronological upcoming days', () => {
  const items: CalendarPlanItem[] = [
    makePlanItem({ id: 'past-done', dateKey: '2026-11-24', completed: true }),
    makePlanItem({ id: 'past-open', dateKey: '2026-11-25', completed: false, priority: 'important' }),
    makePlanItem({ id: 'today-open', dateKey: '2026-11-26', completed: false }),
    makePlanItem({ id: 'plus2-open', dateKey: '2026-11-28', completed: false }),
    makePlanItem({ id: 'far-future', dateKey: '2026-12-25', completed: false }),
  ];

  const summary = getUpcomingPlanGroups(items, '2026-11-26', 14);
  assert.deepEqual(
    summary.carriedOver.map((i) => i.id),
    ['past-open']
  );
  assert.deepEqual(
    summary.upcomingDays.map((g) => g.dateKey),
    ['2026-11-26', '2026-11-28']
  );
  assert.equal(summary.nextScheduledItem?.id, 'today-open');
});

test('computeDayProgress, computeMonthProgress, and createStarterCalendarItems calculate accurately', () => {
  const starters = createStarterCalendarItems('2026-11-26', 'starter-day-31');
  assert.equal(starters.length, 3);
  assert.equal(starters[0].dateKey, '2026-11-26');
  assert.equal(starters[0].linkedScriptId, 'starter-day-31');

  const items: CalendarPlanItem[] = [
    { ...starters[0], completed: true },
    starters[1],
    { ...starters[2], completed: true },
  ];

  const day = computeDayProgress(items, '2026-11-26');
  assert.equal(day.completed, 1);
  assert.equal(day.total, 1);
  assert.equal(day.percent, 100);

  const month = computeMonthProgress(items, 2026, 10);
  assert.equal(month.total, 3);
  assert.equal(month.completed, 2);
  assert.equal(month.activeDaysWithWork, 3);
  assert.equal(month.completedDays, 2);
  assert.equal(month.percent, 67);
});

test('buildCalendarTaskFromNote and getScheduledDatesForNote attach existing notes to chosen dates', async () => {
  const mod = await import('./plannerUtils');
  const note = {
    id: 'note-gym-1',
    title: 'Film morning gym sunlight B-roll',
    content: 'Shoot 24fps handheld close-ups of chalk and barbell by window.',
    category: 'b-roll' as const,
    status: 'inbox' as const,
    priority: 'important' as const,
    pinned: false,
    remindAt: null,
    snoozeCount: 0,
    createdAt: '2026-11-26T07:00:00.000Z',
    updatedAt: '2026-11-26T07:00:00.000Z',
  };

  assert.equal(mod.inferCalendarCategoryFromNoteCategory('b-roll'), 'film');
  assert.equal(mod.inferCalendarCategoryFromNoteCategory('gear-edit'), 'edit');
  assert.equal(mod.inferCalendarCategoryFromNoteCategory('hook'), 'script');

  const payload = mod.buildCalendarTaskFromNote(note, '2026-11-29');
  assert.equal(payload.dateKey, '2026-11-29');
  assert.equal(payload.title, 'Film morning gym sunlight B-roll');
  assert.equal(payload.category, 'film');
  assert.equal(payload.priority, 'important');
  assert.equal(payload.linkedNoteId, 'note-gym-1');
  assert.ok(payload.notes?.includes('24fps handheld'));

  const tasks: CalendarPlanItem[] = [
    makePlanItem({ id: 'p1', dateKey: '2026-11-29', linkedNoteId: 'note-gym-1', completed: false }),
    makePlanItem({ id: 'p2', dateKey: '2026-11-27', linkedNoteId: 'note-gym-1', completed: false }),
    makePlanItem({ id: 'p3', dateKey: '2026-11-25', linkedNoteId: 'note-gym-1', completed: true }),
  ];

  assert.deepEqual(mod.getScheduledDatesForNote(tasks, 'note-gym-1'), ['2026-11-27', '2026-11-29']);
  assert.deepEqual(mod.getScheduledDatesForNote(tasks, 'note-gym-1', true), [
    '2026-11-25',
    '2026-11-27',
    '2026-11-29',
  ]);
});

