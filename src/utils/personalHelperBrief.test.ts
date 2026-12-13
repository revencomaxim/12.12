import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PERSONAL_HELPER_NAME,
  PERSONAL_HELPER_NAME_STORAGE_KEY,
  buildPersonalHelperBrief,
  getLocalDateKey,
  loadPersonalHelperName,
  sanitizePersonalHelperName,
  savePersonalHelperName,
} from './personalHelperBrief.ts';
import { isPrivateUserStorageKey, purgeUserLocalDataKeys } from '../lib/googleAuthUtils.ts';
import type { CalendarPlanItem, IdeaNote, ScriptBlueprint } from '../types/script.ts';

test('helper name sanitizes cleanly, persists via localStorage, and is purged on Sign Out', () => {
  assert.equal(sanitizePersonalHelperName('  Poppy  '), 'Poppy');
  assert.equal(sanitizePersonalHelperName(''), DEFAULT_PERSONAL_HELPER_NAME);
  assert.equal(sanitizePersonalHelperName('   \t  '), DEFAULT_PERSONAL_HELPER_NAME);
  assert.equal(
    sanitizePersonalHelperName('A very long assistant name that exceeds limit').length,
    24
  );

  const store = new Map<string, string>();
  const mockStorage = {
    get length() {
      return store.size;
    },
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };

  assert.equal(loadPersonalHelperName(mockStorage), DEFAULT_PERSONAL_HELPER_NAME);
  savePersonalHelperName('Max', mockStorage);
  assert.equal(store.get(PERSONAL_HELPER_NAME_STORAGE_KEY), 'Max');
  assert.equal(loadPersonalHelperName(mockStorage), 'Max');

  // Must be classified as private user key and purged cleanly on Sign Out
  assert.equal(isPrivateUserStorageKey(PERSONAL_HELPER_NAME_STORAGE_KEY), true);
  purgeUserLocalDataKeys(mockStorage);
  assert.equal(store.has(PERSONAL_HELPER_NAME_STORAGE_KEY), false);
});

test('getLocalDateKey computes local today and tomorrow accurately across month/year boundaries', () => {
  const dec31 = new Date(2026, 11, 31, 0, 15, 0); // Dec 31, 2026 00:15 local
  assert.equal(getLocalDateKey(0, dec31), '2026-12-31');
  assert.equal(getLocalDateKey(1, dec31), '2027-01-01');
  assert.equal(getLocalDateKey(-1, dec31), '2026-12-30');
});

test('buildPersonalHelperBrief prioritizes due reminders, ready scripts, carried-over tasks, and tomorrow heads-up', () => {
  const now = new Date(2026, 11, 13, 10, 0, 0); // Dec 13, 2026 local
  const scripts = [
    {
      id: 'sc-1',
      title: 'S-Log3 Night Lighting Breakdown',
      productionStage: 'scripted',
      archived: false,
    },
    {
      id: 'sc-2',
      title: 'Already Posted Reel',
      productionStage: 'posted',
      archived: false,
    },
  ] as unknown as ScriptBlueprint[];

  const dueReminders = [
    {
      id: 'note-1',
      title: 'Film behind-the-scenes lens swap',
      content: 'Show 24mm vs 50mm side by side',
      category: 'film-idea',
      status: 'inbox',
      priority: 'important',
      pinned: false,
      remindAt: '2026-12-13T08:00:00.000Z',
      snoozeCount: 0,
      createdAt: '2026-12-12T10:00:00.000Z',
      updatedAt: '2026-12-12T10:00:00.000Z',
    },
  ] as IdeaNote[];

  const calendarItems: CalendarPlanItem[] = [
    {
      id: 'cal-old',
      dateKey: '2026-12-12',
      title: 'Export color LUT pack preview',
      category: 'edit',
      priority: 'normal',
      completed: false,
      createdAt: '2026-12-11T10:00:00.000Z',
      updatedAt: '2026-12-11T10:00:00.000Z',
    },
    {
      id: 'cal-today',
      dateKey: '2026-12-13',
      title: 'Shoot intro talking head',
      category: 'film',
      priority: 'important',
      completed: false,
      createdAt: '2026-12-13T08:00:00.000Z',
      updatedAt: '2026-12-13T08:00:00.000Z',
    },
    {
      id: 'cal-tomorrow',
      dateKey: '2026-12-14',
      title: 'Record coffee B-roll sequence',
      category: 'film',
      priority: 'normal',
      completed: false,
      createdAt: '2026-12-13T08:00:00.000Z',
      updatedAt: '2026-12-13T08:00:00.000Z',
    },
  ];

  const brief = buildPersonalHelperBrief({
    helperName: 'Poppy',
    dueReminders,
    scripts,
    carousels: [],
    calendarItems,
    pulseWinner: null,
    hasBrandDna: true,
    now,
  });

  assert.equal(brief.helperName, 'Poppy');
  assert.equal(brief.todayKey, '2026-12-13');
  assert.equal(brief.tomorrowKey, '2026-12-14');
  assert.equal(brief.headlineCue, '1 script ready to film · 1 reminder due');
  assert.equal(brief.badgeCount, 2); // 1 due reminder + 1 incomplete today task
  assert.equal(brief.todayTasks.length, 1);
  assert.equal(brief.carriedOverTasks.length, 1);
  assert.equal(brief.tomorrowTasks.length, 1);
  assert.equal(brief.nextBestMoves.length, 2);
  assert.equal(brief.nextBestMoves[0].action, 'open-teleprompter');
  assert.equal(brief.nextBestMoves[1].action, 'build-note');
  assert.ok(brief.chatBriefContext.includes('Personal Assistant Identity: Poppy'));
  assert.ok(brief.chatBriefContext.includes('Record coffee B-roll sequence'));
});

test('buildPersonalHelperBrief returns welcoming empty cue for brand-new workspace and all-clear cue when caught up', () => {
  const now = new Date(2026, 11, 13, 10, 0, 0);
  const emptyBrief = buildPersonalHelperBrief({
    helperName: DEFAULT_PERSONAL_HELPER_NAME,
    dueReminders: [],
    scripts: [],
    carousels: [],
    calendarItems: [],
    pulseWinner: null,
    hasBrandDna: false,
    now,
  });
  assert.equal(emptyBrief.headlineCue, 'Tap to set my name & plan your first move');
  assert.equal(emptyBrief.badgeCount, 0);
  assert.equal(emptyBrief.nextBestMoves[0].action, 'plan-today');
  assert.equal(emptyBrief.nextBestMoves[1].action, 'complete-dna');

  const caughtUp = buildPersonalHelperBrief({
    helperName: 'Tom',
    dueReminders: [],
    scripts: [],
    carousels: [],
    calendarItems: [
      {
        id: 't1',
        dateKey: '2026-12-14',
        title: 'Edit weekly vlog',
        category: 'edit',
        priority: 'normal',
        completed: false,
        createdAt: '2026-12-13T08:00:00.000Z',
        updatedAt: '2026-12-13T08:00:00.000Z',
      },
    ],
    pulseWinner: null,
    hasBrandDna: true,
    now,
  });
  assert.equal(caughtUp.headlineCue, 'All clear today · Tomorrow: 1 item planned');
});

test('buildPersonalHelperBrief computes Mon-Sun local weeklyGoalStatus for planned posts and includes preferredFilmingDays', () => {
  // Dec 13, 2026 is a Sunday (Mon Dec 7 -> Sun Dec 13)
  const sundayLocal = new Date(2026, 11, 13, 10, 0, 0);
  const calendarItems: CalendarPlanItem[] = [
    {
      id: 'p-mon',
      dateKey: '2026-12-07', // Monday in same Mon-Sun week
      title: 'Monday Reel',
      category: 'post',
      priority: 'normal',
      completed: true,
      createdAt: '2026-12-07T08:00:00.000Z',
      updatedAt: '2026-12-07T08:00:00.000Z',
    },
    {
      id: 'p-sun',
      dateKey: '2026-12-13', // Sunday in same Mon-Sun week
      title: 'Sunday Carousel',
      category: 'post',
      priority: 'normal',
      completed: false,
      createdAt: '2026-12-13T08:00:00.000Z',
      updatedAt: '2026-12-13T08:00:00.000Z',
    },
    {
      id: 'f-wed',
      dateKey: '2026-12-09', // film item should NOT count toward post goal
      title: 'Film B-Roll',
      category: 'film',
      priority: 'normal',
      completed: false,
      createdAt: '2026-12-09T08:00:00.000Z',
      updatedAt: '2026-12-09T08:00:00.000Z',
    },
    {
      id: 'p-next-mon',
      dateKey: '2026-12-14', // Next Monday -> outside Mon Dec 7 - Sun Dec 13 week
      title: 'Next Week Post',
      category: 'post',
      priority: 'normal',
      completed: false,
      createdAt: '2026-12-14T08:00:00.000Z',
      updatedAt: '2026-12-14T08:00:00.000Z',
    },
    {
      id: 'p-prev-sun',
      dateKey: '2026-12-06', // Prior Sunday -> outside Mon Dec 7 - Sun Dec 13 week
      title: 'Last Week Post',
      category: 'post',
      priority: 'normal',
      completed: true,
      createdAt: '2026-12-06T08:00:00.000Z',
      updatedAt: '2026-12-06T08:00:00.000Z',
    },
  ];

  const brief = buildPersonalHelperBrief({
    helperName: 'Nova',
    dueReminders: [],
    scripts: [],
    carousels: [],
    calendarItems,
    pulseWinner: null,
    hasBrandDna: true,
    weeklyPostingGoal: 4,
    preferredFilmingDays: ['Tue', 'Thu'],
    now: sundayLocal,
  });

  assert.equal(brief.weeklyGoalStatus?.label, '2 / 4 planned this week');
  assert.ok(brief.chatBriefContext.includes('Weekly Posting Goal: 2 / 4 planned this week'));
  assert.ok(brief.chatBriefContext.includes('Preferred Filming Days: Tue, Thu'));
});

