import type {
  CalendarPlanCategory,
  CalendarPlanItem,
  IdeaNote,
  IdeaNoteCategory,
  IdeaNotePriority,
} from '../types/script';
import { getNotePriority, normalizeNotePriority } from './notesUtils';

export interface CalendarCategoryMeta {
  id: CalendarPlanCategory;
  label: string;
  shortLabel: string;
  accentHex: string;
  textClass: string;
  bgClass: string;
  borderClass: string;
}

export const CALENDAR_PLAN_CATEGORIES: readonly CalendarPlanCategory[] = [
  'film',
  'edit',
  'script',
  'post',
  'task',
] as const;

export const CALENDAR_CATEGORY_META: Record<CalendarPlanCategory, CalendarCategoryMeta> = {
  film: {
    id: 'film',
    label: 'Film Shoot',
    shortLabel: 'Film',
    accentHex: '#F28C28',
    textClass: 'text-[#F28C28]',
    bgClass: 'bg-[#F28C28]/15',
    borderClass: 'border-[#F28C28]/40',
  },
  edit: {
    id: 'edit',
    label: 'Edit / Grade',
    shortLabel: 'Edit',
    accentHex: '#2BB3C0',
    textClass: 'text-[#2BB3C0]',
    bgClass: 'bg-[#2BB3C0]/15',
    borderClass: 'border-[#2BB3C0]/40',
  },
  script: {
    id: 'script',
    label: 'Script / Plan',
    shortLabel: 'Script',
    accentHex: '#A78BFA',
    textClass: 'text-[#A78BFA]',
    bgClass: 'bg-[#A78BFA]/15',
    borderClass: 'border-[#A78BFA]/40',
  },
  post: {
    id: 'post',
    label: 'Publish',
    shortLabel: 'Post',
    accentHex: '#34D399',
    textClass: 'text-[#34D399]',
    bgClass: 'bg-[#34D399]/15',
    borderClass: 'border-[#34D399]/40',
  },
  task: {
    id: 'task',
    label: 'Task',
    shortLabel: 'Task',
    accentHex: '#94A3B8',
    textClass: 'text-[#94A3B8]',
    bgClass: 'bg-[#94A3B8]/15',
    borderClass: 'border-[#94A3B8]/40',
  },
};

export function normalizeCalendarCategory(val: unknown): CalendarPlanCategory {
  if (
    typeof val === 'string' &&
    (CALENDAR_PLAN_CATEGORIES as readonly string[]).includes(val)
  ) {
    return val as CalendarPlanCategory;
  }
  return 'task';
}

export function isValidDateKey(dateKey: unknown): dateKey is string {
  return typeof dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateKey);
}

/**
 * Formats a local Date or timestamp into a deterministic YYYY-MM-DD key.
 */
export function toLocalDateKey(input: Date | number = new Date()): string {
  const d = input instanceof Date ? input : new Date(input);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Parses a YYYY-MM-DD key into a local Date anchored at 12:00 noon (avoids DST midnight shifts).
 */
export function parseLocalDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const date = parseLocalDateKey(dateKey);
  date.setDate(date.getDate() + deltaDays);
  return toLocalDateKey(date);
}

export function diffDateKeysInDays(fromKey: string, toKey: string): number {
  const a = parseLocalDateKey(fromKey);
  const b = parseLocalDateKey(toKey);
  const msPerDay = 24 * 60 * 60 * 1000;
  return Math.round((b.getTime() - a.getTime()) / msPerDay);
}

const MONTH_NAMES_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const MONTH_NAMES_FULL = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const CALENDAR_WEEKDAYS_MONDAY_FIRST = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export function formatMonthYear(year: number, monthIndex: number): string {
  const safeMonth = ((monthIndex % 12) + 12) % 12;
  return `${MONTH_NAMES_FULL[safeMonth]} ${year}`;
}

export function formatDisplayDate(dateKey: string, todayKey: string): string {
  const diff = diffDateKeysInDays(todayKey, dateKey);
  const d = parseLocalDateKey(dateKey);
  const shortDate = `${WEEKDAY_SHORT[d.getDay()]}, ${MONTH_NAMES_SHORT[d.getMonth()]} ${d.getDate()}`;
  if (diff === 0) return `Today · ${shortDate}`;
  if (diff === 1) return `Tomorrow · ${shortDate}`;
  if (diff === -1) return `Yesterday · ${shortDate}`;
  return shortDate;
}

export function formatRelativeDayBadge(dateKey: string, todayKey: string): string {
  const diff = diffDateKeysInDays(todayKey, dateKey);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff > 1) return `In ${diff}d`;
  if (diff === -1) return 'Yesterday';
  return `${Math.abs(diff)}d ago`;
}

const PRIORITY_SORT_RANK: Record<IdeaNotePriority, number> = {
  important: 0,
  normal: 1,
  low: 2,
};

/**
 * Returns tasks for a specific YYYY-MM-DD day sorted with unfinished first,
 * then priority (Important -> Normal -> Less Important), then newest first.
 */
export function getTasksForDate(
  items: CalendarPlanItem[],
  dateKey: string
): CalendarPlanItem[] {
  return items
    .filter((item) => item.dateKey === dateKey)
    .sort((a, b) => {
      if (a.completed !== b.completed) return a.completed ? 1 : -1;
      const pDiff =
        PRIORITY_SORT_RANK[normalizeNotePriority(a.priority)] -
        PRIORITY_SORT_RANK[normalizeNotePriority(b.priority)];
      if (pDiff !== 0) return pDiff;
      return (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt);
    });
}

export interface CalendarDayCell {
  dateKey: string;
  dayOfMonth: number;
  isCurrentMonth: boolean;
  isToday: boolean;
  items: CalendarPlanItem[];
  totalCount: number;
  completedCount: number;
  importantCount: number;
  categories: CalendarPlanCategory[];
  completionPercent: number;
}

/**
 * Builds a Monday-first 35- or 42-day grid for the given month with per-day
 * progress counts, category indicators, and important item counts.
 */
export function buildMonthCalendarGrid(
  year: number,
  monthIndex: number,
  todayKey: string,
  items: CalendarPlanItem[]
): CalendarDayCell[] {
  const byDate = new Map<string, CalendarPlanItem[]>();
  for (const item of items) {
    if (!isValidDateKey(item.dateKey)) continue;
    const list = byDate.get(item.dateKey) || [];
    list.push(item);
    byDate.set(item.dateKey, list);
  }

  const firstOfMonth = new Date(year, monthIndex, 1, 12, 0, 0, 0);
  const daysInMonth = new Date(year, monthIndex + 1, 0, 12, 0, 0, 0).getDate();
  const jsWeekday = firstOfMonth.getDay(); // 0=Sun..6=Sat
  const leadingEmptyDays = jsWeekday === 0 ? 6 : jsWeekday - 1; // Monday=0

  const totalSlots = leadingEmptyDays + daysInMonth <= 35 ? 35 : 42;
  const startDate = new Date(year, monthIndex, 1 - leadingEmptyDays, 12, 0, 0, 0);

  const cells: CalendarDayCell[] = [];
  for (let i = 0; i < totalSlots; i++) {
    const cellDate = new Date(startDate.getTime());
    cellDate.setDate(startDate.getDate() + i);
    const dateKey = toLocalDateKey(cellDate);
    const dayItems = getTasksForDate(byDate.get(dateKey) || [], dateKey);
    const completedCount = dayItems.filter((item) => item.completed).length;
    const importantCount = dayItems.filter(
      (item) => !item.completed && normalizeNotePriority(item.priority) === 'important'
    ).length;

    const categorySet = new Set<CalendarPlanCategory>();
    for (const item of dayItems) {
      categorySet.add(normalizeCalendarCategory(item.category));
    }

    cells.push({
      dateKey,
      dayOfMonth: cellDate.getDate(),
      isCurrentMonth: cellDate.getMonth() === monthIndex && cellDate.getFullYear() === year,
      isToday: dateKey === todayKey,
      items: dayItems,
      totalCount: dayItems.length,
      completedCount,
      importantCount,
      categories: Array.from(categorySet),
      completionPercent:
        dayItems.length > 0 ? Math.round((completedCount / dayItems.length) * 100) : 0,
    });
  }

  return cells;
}

export interface UpcomingDayGroup {
  dateKey: string;
  label: string;
  relativeBadge: string;
  items: CalendarPlanItem[];
  pendingCount: number;
  completedCount: number;
}

export interface UpcomingPlanSummary {
  carriedOver: CalendarPlanItem[];
  upcomingDays: UpcomingDayGroup[];
  nextScheduledItem: CalendarPlanItem | null;
}

/**
 * Collects unfinished tasks from past days (carriedOver) and groups upcoming scheduled
 * days chronologically from today through `maxDaysAhead` (default 14 days).
 */
export function getUpcomingPlanGroups(
  items: CalendarPlanItem[],
  todayKey: string,
  maxDaysAhead: number = 14
): UpcomingPlanSummary {
  const maxKey = addDaysToDateKey(todayKey, maxDaysAhead);

  const carriedOver = items
    .filter((item) => isValidDateKey(item.dateKey) && item.dateKey < todayKey && !item.completed)
    .sort((a, b) => {
      if (a.dateKey !== b.dateKey) return a.dateKey.localeCompare(b.dateKey);
      return (
        PRIORITY_SORT_RANK[normalizeNotePriority(a.priority)] -
        PRIORITY_SORT_RANK[normalizeNotePriority(b.priority)]
      );
    });

  const upcomingMap = new Map<string, CalendarPlanItem[]>();
  for (const item of items) {
    if (!isValidDateKey(item.dateKey)) continue;
    if (item.dateKey >= todayKey && item.dateKey <= maxKey) {
      const list = upcomingMap.get(item.dateKey) || [];
      list.push(item);
      upcomingMap.set(item.dateKey, list);
    }
  }

  const sortedDateKeys = Array.from(upcomingMap.keys()).sort();
  const upcomingDays: UpcomingDayGroup[] = sortedDateKeys.map((dateKey) => {
    const dayItems = getTasksForDate(upcomingMap.get(dateKey) || [], dateKey);
    const completedCount = dayItems.filter((i) => i.completed).length;
    return {
      dateKey,
      label: formatDisplayDate(dateKey, todayKey),
      relativeBadge: formatRelativeDayBadge(dateKey, todayKey),
      items: dayItems,
      pendingCount: dayItems.length - completedCount,
      completedCount,
    };
  });

  // Find the single most imminent incomplete task starting from today onward
  let nextScheduledItem: CalendarPlanItem | null = null;
  for (const group of upcomingDays) {
    const firstPending = group.items.find((i) => !i.completed);
    if (firstPending) {
      nextScheduledItem = firstPending;
      break;
    }
  }
  if (!nextScheduledItem && carriedOver.length > 0) {
    nextScheduledItem = carriedOver[0];
  }

  return {
    carriedOver,
    upcomingDays,
    nextScheduledItem,
  };
}

export interface ProgressStats {
  total: number;
  completed: number;
  remaining: number;
  percent: number;
}

export function computeDayProgress(items: CalendarPlanItem[], dateKey: string): ProgressStats {
  const dayItems = items.filter((i) => i.dateKey === dateKey);
  const completed = dayItems.filter((i) => i.completed).length;
  const total = dayItems.length;
  return {
    total,
    completed,
    remaining: Math.max(0, total - completed),
    percent: total > 0 ? Math.round((completed / total) * 100) : 0,
  };
}

export function computeMonthProgress(
  items: CalendarPlanItem[],
  year: number,
  monthIndex: number
): ProgressStats & { activeDaysWithWork: number; completedDays: number } {
  const prefix = `${year}-${String(monthIndex + 1).padStart(2, '0')}-`;
  const monthItems = items.filter((i) => i.dateKey.startsWith(prefix));
  const completed = monthItems.filter((i) => i.completed).length;
  const total = monthItems.length;

  const byDay = new Map<string, { total: number; done: number }>();
  for (const item of monthItems) {
    const cur = byDay.get(item.dateKey) || { total: 0, done: 0 };
    cur.total += 1;
    if (item.completed) cur.done += 1;
    byDay.set(item.dateKey, cur);
  }

  let completedDays = 0;
  for (const stats of byDay.values()) {
    if (stats.total > 0 && stats.done === stats.total) {
      completedDays += 1;
    }
  }

  return {
    total,
    completed,
    remaining: Math.max(0, total - completed),
    percent: total > 0 ? Math.round((completed / total) * 100) : 0,
    activeDaysWithWork: byDay.size,
    completedDays,
  };
}

/**
 * Seeds a crisp, lightweight starter plan on first visit when local storage is empty
 * so the calendar immediately demonstrates visual scheduling and upcoming progress.
 */
export function createStarterCalendarItems(
  todayKey: string,
  firstScriptId?: string
): CalendarPlanItem[] {
  const nowIso = new Date().toISOString();
  const tomorrowKey = addDaysToDateKey(todayKey, 1);
  const plus3Key = addDaysToDateKey(todayKey, 3);

  return [
    {
      id: 'starter-plan-today-shoot',
      dateKey: todayKey,
      title: 'Film A-roll + 2 B-roll angles for next Reel',
      notes: 'Open Filming Mode on iPhone and shoot near a single window key light.',
      category: 'film',
      priority: 'important',
      completed: false,
      ...(firstScriptId ? { linkedScriptId: firstScriptId } : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'starter-plan-tomorrow-edit',
      dateKey: tomorrowKey,
      title: 'Edit cut + add high-retention captions & visual overlays',
      notes: 'Trim dead air under 0.3s and add punchy hook captions.',
      category: 'edit',
      priority: 'normal',
      completed: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'starter-plan-upcoming-post',
      dateKey: plus3Key,
      title: 'Publish Reel + log performance lesson',
      notes: 'Record saves & hook takeaway after 24h so AI learns your winners.',
      category: 'post',
      priority: 'normal',
      completed: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
}

/**
 * Maps a note's category into the most natural calendar production category.
 */
export function inferCalendarCategoryFromNoteCategory(
  category: IdeaNoteCategory
): CalendarPlanCategory {
  switch (category) {
    case 'b-roll':
      return 'film';
    case 'gear-edit':
      return 'edit';
    case 'film-idea':
    case 'hook':
      return 'script';
    case 'spark':
    default:
      return 'task';
  }
}

/**
 * Builds a structured CalendarPlanItem payload from an existing IdeaNote
 * so the user can attach any saved note directly to any calendar day.
 */
export function buildCalendarTaskFromNote(
  note: IdeaNote,
  dateKey: string,
  overrides?: {
    category?: CalendarPlanCategory;
    notes?: string;
  }
): {
  dateKey: string;
  title: string;
  notes?: string;
  category: CalendarPlanCategory;
  priority: IdeaNotePriority;
  linkedNoteId: string;
} {
  const safeDateKey = isValidDateKey(dateKey) ? dateKey : toLocalDateKey();
  const cleanTitle = (note.title || note.content || 'Scheduled Note').trim().slice(0, 180);
  const rawBody =
    typeof overrides?.notes === 'string'
      ? overrides.notes.trim()
      : note.content && note.content.trim() !== cleanTitle
        ? note.content.trim()
        : '';

  return {
    dateKey: safeDateKey,
    title: cleanTitle || 'Scheduled Note',
    ...(rawBody ? { notes: rawBody.slice(0, 1000) } : {}),
    category: overrides?.category ?? inferCalendarCategoryFromNoteCategory(note.category),
    priority: getNotePriority(note),
    linkedNoteId: note.id,
  };
}

/**
 * Returns sorted unique YYYY-MM-DD dates where a given note is currently attached
 * (excluding completed tasks unless includeCompleted is true).
 */
export function getScheduledDatesForNote(
  tasks: CalendarPlanItem[],
  noteId: string,
  includeCompleted = false
): string[] {
  const dates = new Set<string>();
  for (const task of tasks) {
    if (task.linkedNoteId !== noteId) continue;
    if (!includeCompleted && task.completed) continue;
    if (isValidDateKey(task.dateKey)) {
      dates.add(task.dateKey);
    }
  }
  return Array.from(dates).sort();
}

