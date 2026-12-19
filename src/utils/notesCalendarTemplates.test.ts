import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyNoteTemplateToDraft,
  BUILT_IN_CALENDAR_PATTERNS,
  BUILT_IN_NOTE_TEMPLATES,
  buildNoteProductionSprintTasks,
  computeCalendarCadenceInsights,
  createCustomCalendarPatternFromTasks,
  createCustomNoteTemplateFromNote,
  instantiateCalendarPattern,
} from './notesCalendarTemplates';
import type { CalendarPlanItem, IdeaNote, ScriptBlueprint } from '../types/script';

const sampleNote: IdeaNote = {
  id: 'note-1',
  title: 'Stop over-lighting your desk',
  content: 'Turn off the ceiling bulb and move 45 degrees from the window.',
  category: 'hook',
  priority: 'important',
  status: 'inbox',
  pinned: true,
  hashtags: ['#lighting', '#hooks'],
  remindAt: null,
  snoozeCount: 0,
  createdAt: '2026-12-18T10:00:00.000Z',
  updatedAt: '2026-12-18T10:00:00.000Z',
};

test('applyNoteTemplateToDraft fills empty draft and preserves existing notes when appending', () => {
  const hookTpl = BUILT_IN_NOTE_TEMPLATES[0];
  const fresh = applyNoteTemplateToDraft(hookTpl, {
    title: '',
    content: '',
    customTags: [],
  });
  assert.equal(fresh.category, 'hook');
  assert.equal(fresh.priority, 'important');
  assert.equal(fresh.title, 'Hook: ');
  assert.ok(fresh.content.includes('Spoken Hook (0–3s):'));
  assert.deepEqual(fresh.customTags, ['#viralhook', '#retention']);

  const appended = applyNoteTemplateToDraft(hookTpl, {
    title: 'My Custom Title',
    content: 'Rough thought first',
    customTags: ['#creator'],
  });
  assert.equal(appended.title, 'My Custom Title');
  assert.ok(appended.content.startsWith('Rough thought first\n\nSpoken Hook'));
  assert.deepEqual(appended.customTags, ['#creator', '#viralhook', '#retention']);
});

test('createCustomNoteTemplateFromNote captures title, scaffold, category, and hashtags cleanly', () => {
  const custom = createCustomNoteTemplateFromNote(sampleNote, 1700000000000);
  assert.equal(custom.name, 'Stop over-lighting your desk');
  assert.equal(custom.category, 'hook');
  assert.equal(custom.priority, 'important');
  assert.equal(custom.isCustom, true);
  assert.deepEqual(custom.hashtags, ['#lighting', '#hooks']);
  assert.ok(custom.bodyScaffold.includes('ceiling bulb'));
});

test('instantiateCalendarPattern offsets dates cleanly and skips exact duplicates', () => {
  const sprint = BUILT_IN_CALENDAR_PATTERNS[0]; // 3-Day Reel Sprint
  const existing: CalendarPlanItem[] = [
    {
      id: 'existing-1',
      dateKey: '2026-12-20',
      title: sprint.steps[0].title,
      category: 'script',
      priority: 'important',
      completed: false,
      createdAt: '2026-12-19T00:00:00.000Z',
      updatedAt: '2026-12-19T00:00:00.000Z',
    },
  ];
  const created = instantiateCalendarPattern(sprint, '2026-12-20', existing);
  assert.equal(created.length, 2);
  assert.equal(created[0].dateKey, '2026-12-21');
  assert.equal(created[0].category, 'film');
  assert.equal(created[1].dateKey, '2026-12-22');
  assert.equal(created[1].category, 'post');
});

test('createCustomCalendarPatternFromTasks builds relative dayOffsets from a real week window', () => {
  const tasks: CalendarPlanItem[] = [
    {
      id: 't1',
      dateKey: '2026-12-21',
      title: 'Batch script hooks',
      category: 'script',
      priority: 'important',
      completed: false,
      createdAt: '2026-12-19T00:00:00.000Z',
      updatedAt: '2026-12-19T00:00:00.000Z',
    },
    {
      id: 't2',
      dateKey: '2026-12-23',
      title: 'Film outdoor B-roll',
      category: 'film',
      priority: 'normal',
      completed: false,
      createdAt: '2026-12-19T00:00:00.000Z',
      updatedAt: '2026-12-19T00:00:00.000Z',
    },
    {
      id: 't-outside',
      dateKey: '2027-01-05',
      title: 'Next month task',
      category: 'post',
      priority: 'low',
      completed: false,
      createdAt: '2026-12-19T00:00:00.000Z',
      updatedAt: '2026-12-19T00:00:00.000Z',
    },
  ];

  const pattern = createCustomCalendarPatternFromTasks({
    name: 'My Mon-Wed Flow',
    anchorDateKey: '2026-12-21',
    tasks,
    spanDays: 7,
    nowMs: 1700000000000,
  });

  assert.ok(pattern);
  assert.equal(pattern.name, 'My Mon-Wed Flow');
  assert.equal(pattern.steps.length, 2);
  assert.equal(pattern.steps[0].dayOffset, 0);
  assert.equal(pattern.steps[1].dayOffset, 2);
  assert.equal(pattern.cadenceLabel, '3 days · 2 steps');
});

test('buildNoteProductionSprintTasks turns a Quick Note into a 3-day linked Script->Film->Post sprint', () => {
  const sprintTasks = buildNoteProductionSprintTasks(sampleNote, '2026-12-19');
  assert.equal(sprintTasks.length, 3);
  assert.equal(sprintTasks[0].dateKey, '2026-12-19');
  assert.equal(sprintTasks[0].category, 'script');
  assert.equal(sprintTasks[0].linkedNoteId, 'note-1');
  assert.equal(sprintTasks[1].dateKey, '2026-12-20');
  assert.equal(sprintTasks[1].category, 'film');
  assert.equal(sprintTasks[2].dateKey, '2026-12-21');
  assert.equal(sprintTasks[2].category, 'post');
});

test('computeCalendarCadenceInsights surfaces real category balance, best weekday, and unscheduled notes', () => {
  const tasks: CalendarPlanItem[] = [
    {
      id: 'c1',
      dateKey: '2026-12-19', // Saturday
      title: 'Film hook A',
      category: 'film',
      priority: 'important',
      completed: true,
      createdAt: '2026-12-19T00:00:00.000Z',
      updatedAt: '2026-12-19T00:00:00.000Z',
    },
    {
      id: 'c2',
      dateKey: '2026-12-19', // Saturday
      title: 'Publish Reel',
      category: 'post',
      priority: 'normal',
      completed: true,
      createdAt: '2026-12-19T00:00:00.000Z',
      updatedAt: '2026-12-19T00:00:00.000Z',
    },
  ];
  const scripts: ScriptBlueprint[] = [];

  const insights = computeCalendarCadenceInsights({
    calendarTasks: tasks,
    notes: [sampleNote],
    scripts,
    viewYear: 2026,
    viewMonth: 11,
    todayKey: '2026-12-19',
  });

  assert.equal(insights.monthTotalTasks, 2);
  assert.equal(insights.monthCategoryCounts.film, 1);
  assert.equal(insights.monthCategoryCounts.post, 1);
  assert.equal(insights.bestCompletionWeekday, 'Sat');
  assert.equal(insights.bestCompletionCount, 2);
  assert.equal(insights.unscheduledPriorityNotes.length, 1);
  assert.equal(insights.unscheduledPriorityNotes[0].id, 'note-1');
});
