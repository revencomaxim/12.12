import type {
  CalendarPlanCategory,
  CalendarPlanItem,
  IdeaNotePriority,
  ScriptBlueprint,
} from '../types/script';
import { getScriptStage } from './workflowUtils';

export const WEEKLY_POST_TARGET_STORAGE_KEY = 'youtumax_weekly_post_target_v1';
export const DEFAULT_WEEKLY_POST_TARGET = 3;

export interface WeekDaySlot {
  dateKey: string; // YYYY-MM-DD (local time)
  dayShort: string; // Mon, Tue, ...
  dayLong: string; // Monday, Tuesday, ...
  dayNum: number; // 1..31
  monthShort: string; // Jan..Dec
  isToday: boolean;
  isPast: boolean;
  dayIndex: number; // 0 (Mon) .. 6 (Sun)
}

export interface WeeklyConsistencySummary {
  weeklyPostTarget: number;
  postsScheduled: number;
  postsCompleted: number;
  filmsScheduled: number;
  filmsCompleted: number;
  totalScheduled: number;
  totalCompleted: number;
  consistencyPct: number;
  activeDaysCount: number;
  todayPendingCount: number;
  todayDoneCount: number;
  statusHeadline: string;
  statusSubline: string;
}

export interface AutoPlanTaskProposal {
  dateKey: string;
  title: string;
  notes?: string;
  category: CalendarPlanCategory;
  priority: IdeaNotePriority;
  linkedScriptId?: string;
}

export interface TodayFocusItem {
  kind: 'task' | 'unscheduled_script' | 'empty';
  headline: string;
  subline: string;
  ctaLabel: string;
  task?: CalendarPlanItem;
  script?: ScriptBlueprint;
}

const DAY_SHORTS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_LONGS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];
const MONTH_SHORTS = [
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

export function formatLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Returns the 7 local days (Monday -> Sunday) for `baseDate` shifted by `weekOffset` weeks.
 */
export function getWeekDaysForOffset(baseDate: Date = new Date(), weekOffset = 0): WeekDaySlot[] {
  const todayMidnight = new Date(
    baseDate.getFullYear(),
    baseDate.getMonth(),
    baseDate.getDate()
  );
  const todayKey = formatLocalDateKey(todayMidnight);

  // Convert JS Sun=0..Sat=6 to Mon=0..Sun=6
  const jsDay = todayMidnight.getDay();
  const mondayOffset = jsDay === 0 ? -6 : 1 - jsDay;

  const monday = new Date(todayMidnight);
  monday.setDate(todayMidnight.getDate() + mondayOffset + weekOffset * 7);

  const slots: WeekDaySlot[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const key = formatLocalDateKey(d);
    slots.push({
      dateKey: key,
      dayShort: DAY_SHORTS[i],
      dayLong: DAY_LONGS[i],
      dayNum: d.getDate(),
      monthShort: MONTH_SHORTS[d.getMonth()],
      isToday: key === todayKey,
      isPast: key < todayKey,
      dayIndex: i,
    });
  }
  return slots;
}

export function formatWeekRangeLabel(weekDays: WeekDaySlot[]): string {
  if (weekDays.length === 0) return '';
  const first = weekDays[0];
  const last = weekDays[weekDays.length - 1];
  if (first.monthShort === last.monthShort) {
    return `${first.monthShort} ${first.dayNum} – ${last.dayNum}`;
  }
  return `${first.monthShort} ${first.dayNum} – ${last.monthShort} ${last.dayNum}`;
}

export function readWeeklyPostTarget(): number {
  if (typeof window === 'undefined') return DEFAULT_WEEKLY_POST_TARGET;
  try {
    const raw = Number(window.localStorage.getItem(WEEKLY_POST_TARGET_STORAGE_KEY));
    if (Number.isFinite(raw) && raw >= 1 && raw <= 7) return Math.round(raw);
    return DEFAULT_WEEKLY_POST_TARGET;
  } catch {
    return DEFAULT_WEEKLY_POST_TARGET;
  }
}

export function writeWeeklyPostTarget(target: number): number {
  const clamped = Math.max(1, Math.min(7, Math.round(target || DEFAULT_WEEKLY_POST_TARGET)));
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(WEEKLY_POST_TARGET_STORAGE_KEY, String(clamped));
    } catch {
      // Ignore private-mode storage errors
    }
  }
  return clamped;
}

export function computeWeeklyConsistencySummary(
  tasks: CalendarPlanItem[],
  weekDays: WeekDaySlot[],
  weeklyPostTarget = DEFAULT_WEEKLY_POST_TARGET
): WeeklyConsistencySummary {
  const target = Math.max(1, Math.min(7, Math.round(weeklyPostTarget)));
  const weekKeySet = new Set(weekDays.map((d) => d.dateKey));
  const todaySlot = weekDays.find((d) => d.isToday);
  const todayKey = todaySlot?.dateKey ?? null;

  const weekTasks = tasks.filter((t) => weekKeySet.has(t.dateKey));
  const posts = weekTasks.filter((t) => t.category === 'post');
  const films = weekTasks.filter((t) => t.category === 'film');

  const postsScheduled = posts.length;
  const postsCompleted = posts.filter((t) => t.completed).length;
  const filmsScheduled = films.length;
  const filmsCompleted = films.filter((t) => t.completed).length;
  const totalScheduled = weekTasks.length;
  const totalCompleted = weekTasks.filter((t) => t.completed).length;

  const activeDaysCount = new Set(weekTasks.map((t) => t.dateKey)).size;
  const todayTasks = todayKey ? weekTasks.filter((t) => t.dateKey === todayKey) : [];
  const todayPendingCount = todayTasks.filter((t) => !t.completed).length;
  const todayDoneCount = todayTasks.filter((t) => t.completed).length;

  // Consistency score blends scheduled coverage (40%) + completed execution (60%)
  const scheduledCoverage = Math.min(1, postsScheduled / target);
  const executionRatio =
    postsScheduled > 0
      ? Math.min(1, postsCompleted / target)
      : totalScheduled > 0
        ? totalCompleted / totalScheduled
        : 0;
  const consistencyPct =
    totalScheduled === 0
      ? 0
      : Math.min(100, Math.round(scheduledCoverage * 40 + executionRatio * 60));

  let statusHeadline = 'Your weekly plan is open';
  let statusSubline = `Schedule ${target} posts this week so you always know what to film next.`;

  if (postsCompleted >= target) {
    statusHeadline = 'Weekly posting goal hit';
    statusSubline = `${postsCompleted}/${target} posts completed — consistency streak locked in.`;
  } else if (todayPendingCount > 0) {
    const firstPending = todayTasks.find((t) => !t.completed);
    const verb =
      firstPending?.category === 'film'
        ? 'Film'
        : firstPending?.category === 'post'
          ? 'Post'
          : firstPending?.category === 'edit'
            ? 'Edit'
            : 'Complete';
    statusHeadline = `${verb} today: ${todayPendingCount} ${todayPendingCount === 1 ? 'task' : 'tasks'} queued`;
    statusSubline = `${postsCompleted}/${target} posts done · ${filmsScheduled} film ${filmsScheduled === 1 ? 'session' : 'sessions'} planned this week.`;
  } else if (todayDoneCount > 0) {
    statusHeadline = 'Today is done';
    statusSubline = `${todayDoneCount} completed today · ${Math.max(0, target - postsCompleted)} posts left to hit your weekly target.`;
  } else if (totalScheduled > 0) {
    statusHeadline = `${totalScheduled} studio ${totalScheduled === 1 ? 'block' : 'blocks'} planned this week`;
    statusSubline = `${postsScheduled}/${target} post slots filled across ${activeDaysCount} ${activeDaysCount === 1 ? 'day' : 'days'}.`;
  }

  return {
    weeklyPostTarget: target,
    postsScheduled,
    postsCompleted,
    filmsScheduled,
    filmsCompleted,
    totalScheduled,
    totalCompleted,
    consistencyPct,
    activeDaysCount,
    todayPendingCount,
    todayDoneCount,
    statusHeadline,
    statusSubline,
  };
}

/**
 * Picks the single clearest action for "Today's Mission" card.
 */
export function pickTodayFocusItem(
  tasks: CalendarPlanItem[],
  scripts: ScriptBlueprint[],
  todayDateKey: string
): TodayFocusItem {
  const todayPending = tasks.filter((t) => t.dateKey === todayDateKey && !t.completed);
  const categoryOrder: Record<CalendarPlanCategory, number> = {
    post: 0,
    film: 1,
    edit: 2,
    script: 3,
    task: 4,
  };
  const prioritized = [...todayPending].sort(
    (a, b) => (categoryOrder[a.category] ?? 9) - (categoryOrder[b.category] ?? 9)
  );

  if (prioritized.length > 0) {
    const top = prioritized[0];
    const linked = top.linkedScriptId
      ? scripts.find((s) => s.id === top.linkedScriptId && !s.archived)
      : undefined;
    const actionVerb =
      top.category === 'film'
        ? 'Film Today'
        : top.category === 'post'
          ? 'Post Today'
          : top.category === 'edit'
            ? 'Edit Today'
            : top.category === 'script'
              ? 'Write Today'
              : 'Today’s Task';
    return {
      kind: 'task',
      headline: `${actionVerb}: ${top.title}`,
      subline:
        top.notes ||
        (linked
          ? `Linked script ready (${linked.targetLength || '~35s'}) — jump straight into Studio or Teleprompter.`
          : 'Check this off once finished to keep your weekly posting streak alive.'),
      ctaLabel:
        top.category === 'film' && linked
          ? 'Open Teleprompter'
          : linked
            ? 'Open Script'
            : 'Mark Done',
      task: top,
      script: linked,
    };
  }

  const activeScripts = scripts.filter((s) => !s.archived && getScriptStage(s) !== 'posted');
  const scheduledScriptIds = new Set(
    tasks.filter((t) => t.dateKey >= todayDateKey && t.linkedScriptId).map((t) => t.linkedScriptId)
  );
  const readyScript = activeScripts.find((s) => !scheduledScriptIds.has(s.id));

  if (readyScript) {
    const stage = getScriptStage(readyScript);
    const nextAction =
      stage === 'edited' ? 'Post' : stage === 'shot' ? 'Edit' : 'Film';
    return {
      kind: 'unscheduled_script',
      headline: `Ready to ${nextAction.toLowerCase()}: ${readyScript.title}`,
      subline: 'Put this script on today’s schedule so it moves out of drafts and onto your channel.',
      ctaLabel: `Schedule ${nextAction} Today`,
      script: readyScript,
    };
  }

  return {
    kind: 'empty',
    headline: 'Nothing scheduled for today yet',
    subline: 'Use 1-Click Auto-Plan to map out your filming and posting days for the whole week.',
    ctaLabel: 'Auto-Plan My Week',
  };
}

/**
 * 1-Click "Auto-Plan My Week" generator:
 * Distributes unscheduled scripts into clean Film -> Post rhythms across upcoming days of the week,
 * and tops up remaining slots to hit `weeklyPostTarget` without duplicating existing tasks.
 */
export function buildAutoWeeklyPlanProposals(
  scripts: ScriptBlueprint[],
  existingTasks: CalendarPlanItem[],
  weekDays: WeekDaySlot[],
  weeklyPostTarget = DEFAULT_WEEKLY_POST_TARGET
): AutoPlanTaskProposal[] {
  const target = Math.max(1, Math.min(7, Math.round(weeklyPostTarget)));
  if (weekDays.length === 0) return [];

  const weekKeySet = new Set(weekDays.map((d) => d.dateKey));
  const weekTasks = existingTasks.filter((t) => weekKeySet.has(t.dateKey));

  const existingPostsCount = weekTasks.filter((t) => t.category === 'post').length;
  const existingLinkedPairs = new Set(
    weekTasks
      .filter((t) => t.linkedScriptId)
      .map((t) => `${t.linkedScriptId}:${t.category}`)
  );

  // Prefer today and upcoming days; if viewing a past week, use all 7 days
  const candidateDays = weekDays.filter((d) => !d.isPast);
  const usableDays = candidateDays.length > 0 ? candidateDays : weekDays;

  // Pick evenly spaced target post days across usableDays
  const pickSpreadDays = (count: number): WeekDaySlot[] => {
    if (count <= 0) return [];
    if (count >= usableDays.length) return usableDays.slice(0, count);
    const picked: WeekDaySlot[] = [];
    for (let i = 0; i < count; i++) {
      const idx = Math.min(
        usableDays.length - 1,
        Math.round((i * (usableDays.length - 1)) / Math.max(1, count - 1))
      );
      if (!picked.some((p) => p.dateKey === usableDays[idx].dateKey)) {
        picked.push(usableDays[idx]);
      }
    }
    for (const d of usableDays) {
      if (picked.length >= count) break;
      if (!picked.some((p) => p.dateKey === d.dateKey)) picked.push(d);
    }
    return picked.sort((a, b) => a.dayIndex - b.dayIndex);
  };

  const postsNeeded = Math.max(0, target - existingPostsCount);
  if (postsNeeded === 0) return [];

  const postDays = pickSpreadDays(postsNeeded);
  const activeScripts = scripts.filter((s) => !s.archived && getScriptStage(s) !== 'posted');
  const proposals: AutoPlanTaskProposal[] = [];
  let scriptCursor = 0;

  for (let i = 0; i < postDays.length; i++) {
    const postDay = postDays[i];
    const filmDayIdx = Math.max(
      usableDays[0].dayIndex,
      postDay.dayIndex > usableDays[0].dayIndex ? postDay.dayIndex - 1 : postDay.dayIndex
    );
    const filmDay = weekDays[filmDayIdx] || postDay;

    // Try pairing an unscheduled active script first
    let matchedScript: ScriptBlueprint | undefined;
    while (scriptCursor < activeScripts.length) {
      const candidate = activeScripts[scriptCursor++];
      if (!existingLinkedPairs.has(`${candidate.id}:post`)) {
        matchedScript = candidate;
        break;
      }
    }

    if (matchedScript) {
      const stage = getScriptStage(matchedScript);
      if (
        (stage === 'idea' || stage === 'scripted') &&
        !existingLinkedPairs.has(`${matchedScript.id}:film`)
      ) {
        proposals.push({
          dateKey: filmDay.dateKey,
          title: `Film: ${matchedScript.title}`,
          notes: `Target ${matchedScript.targetLength || '~35s'} · Open Teleprompter when ready.`,
          category: 'film',
          priority: 'important',
          linkedScriptId: matchedScript.id,
        });
      } else if (stage === 'shot' && !existingLinkedPairs.has(`${matchedScript.id}:edit`)) {
        proposals.push({
          dateKey: filmDay.dateKey,
          title: `Edit: ${matchedScript.title}`,
          notes: 'Trim dead air, lock hook captions, and export 9:16.',
          category: 'edit',
          priority: 'important',
          linkedScriptId: matchedScript.id,
        });
      }

      proposals.push({
        dateKey: postDay.dateKey,
        title: `Post: ${matchedScript.title}`,
        notes: 'Publish at peak window and reply to early comments in the first 15 minutes.',
        category: 'post',
        priority: 'important',
        linkedScriptId: matchedScript.id,
      });
    } else {
      const slotNum = existingPostsCount + i + 1;
      proposals.push({
        dateKey: filmDay.dateKey,
        title: `Batch Film · Video #${slotNum}`,
        notes: 'Pick 1 standout Reel from Discover, run 60s Reel → Script, and record 2 clean takes.',
        category: 'film',
        priority: 'normal',
      });
      proposals.push({
        dateKey: postDay.dateKey,
        title: `Publish · Weekly Video #${slotNum}`,
        notes: 'Post your finished short and log performance after 24 hours.',
        category: 'post',
        priority: 'important',
      });
    }
  }

  return proposals;
}

export function getShiftedDateKeyInWeek(
  currentDateKey: string,
  deltaDays: -1 | 1,
  weekDays: WeekDaySlot[]
): string | null {
  const idx = weekDays.findIndex((d) => d.dateKey === currentDateKey);
  if (idx === -1) return null;
  const nextIdx = idx + deltaDays;
  if (nextIdx < 0 || nextIdx >= weekDays.length) return null;
  return weekDays[nextIdx].dateKey;
}
