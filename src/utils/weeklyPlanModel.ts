import type {
  CalendarPlanCategory,
  CalendarPlanItem,
  IdeaNotePriority,
  ScriptBlueprint,
} from '../types/script';
import { getScriptStage } from './workflowUtils.ts';
import { getIntlLocale } from '../i18n/formatters.ts';
import type { TranslationParams } from '../i18n/i18nEngine.ts';
import type { UiLanguage } from '../i18n/supportedLanguages.ts';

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

export type WeeklyPlanTranslator = (
  key: string,
  params?: TranslationParams,
  fallback?: string
) => string;

function trPlan(
  t: WeeklyPlanTranslator | undefined,
  key: string,
  fallback: string,
  params?: TranslationParams
): string {
  if (t) {
    const out = t(key, params, fallback);
    if (out && out !== key) return out;
  }
  if (!params) return fallback;
  return fallback.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (m, k: string) =>
    Object.prototype.hasOwnProperty.call(params, k) ? String(params[k]) : m
  );
}

export function formatLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Returns the 7 local days (Monday -> Sunday) for `baseDate` shifted by `weekOffset` weeks.
 */
export function getWeekDaysForOffset(
  baseDate: Date = new Date(),
  weekOffset = 0,
  uiLanguage: UiLanguage | string = 'en'
): WeekDaySlot[] {
  const todayMidnight = new Date(
    baseDate.getFullYear(),
    baseDate.getMonth(),
    baseDate.getDate()
  );
  const todayKey = formatLocalDateKey(todayMidnight);
  const bcp47 = getIntlLocale(uiLanguage);
  const shortDayFmt = new Intl.DateTimeFormat(bcp47, { weekday: 'short' });
  const longDayFmt = new Intl.DateTimeFormat(bcp47, { weekday: 'long' });
  const shortMonthFmt = new Intl.DateTimeFormat(bcp47, { month: 'short' });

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
      dayShort: shortDayFmt.format(d),
      dayLong: longDayFmt.format(d),
      dayNum: d.getDate(),
      monthShort: shortMonthFmt.format(d),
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
  weeklyPostTarget = DEFAULT_WEEKLY_POST_TARGET,
  t?: WeeklyPlanTranslator
): WeeklyConsistencySummary {
  const target = Math.max(1, Math.min(7, Math.round(weeklyPostTarget)));
  const weekKeySet = new Set(weekDays.map((d) => d.dateKey));
  const todaySlot = weekDays.find((d) => d.isToday);
  const todayKey = todaySlot?.dateKey ?? null;

  const weekTasks = tasks.filter((tItem) => weekKeySet.has(tItem.dateKey));
  const posts = weekTasks.filter((tItem) => tItem.category === 'post');
  const films = weekTasks.filter((tItem) => tItem.category === 'film');

  const postsScheduled = posts.length;
  const postsCompleted = posts.filter((tItem) => tItem.completed).length;
  const filmsScheduled = films.length;
  const filmsCompleted = films.filter((tItem) => tItem.completed).length;
  const totalScheduled = weekTasks.length;
  const totalCompleted = weekTasks.filter((tItem) => tItem.completed).length;

  const activeDaysCount = new Set(weekTasks.map((tItem) => tItem.dateKey)).size;
  const todayTasks = todayKey ? weekTasks.filter((tItem) => tItem.dateKey === todayKey) : [];
  const todayPendingCount = todayTasks.filter((tItem) => !tItem.completed).length;
  const todayDoneCount = todayTasks.filter((tItem) => tItem.completed).length;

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

  let statusHeadline = trPlan(t, 'explore:weeklyPlan.summary.openHeadline', 'Your weekly plan is open');
  let statusSubline = trPlan(
    t,
    'explore:weeklyPlan.summary.openSubline',
    'Schedule {{target}} posts this week so you always know what to film next.',
    { target }
  );

  if (postsCompleted >= target) {
    statusHeadline = trPlan(t, 'explore:weeklyPlan.summary.goalHitHeadline', 'Weekly posting goal hit');
    statusSubline = trPlan(
      t,
      'explore:weeklyPlan.summary.goalHitSubline',
      '{{completed}}/{{target}} posts completed — consistency streak locked in.',
      { completed: postsCompleted, target }
    );
  } else if (todayPendingCount > 0) {
    const firstPending = todayTasks.find((tItem) => !tItem.completed);
    const verbKey =
      firstPending?.category === 'film'
        ? 'explore:weeklyPlan.verbs.film'
        : firstPending?.category === 'post'
          ? 'explore:weeklyPlan.verbs.post'
          : firstPending?.category === 'edit'
            ? 'explore:weeklyPlan.verbs.edit'
            : 'explore:weeklyPlan.verbs.complete';
    const verbFallback =
      firstPending?.category === 'film'
        ? 'Film'
        : firstPending?.category === 'post'
          ? 'Post'
          : firstPending?.category === 'edit'
            ? 'Edit'
            : 'Complete';
    const verb = trPlan(t, verbKey, verbFallback);
    statusHeadline = trPlan(
      t,
      'explore:weeklyPlan.summary.pendingTodayHeadline',
      `${verb} today: ${todayPendingCount} ${todayPendingCount === 1 ? 'task' : 'tasks'} queued`,
      { verb, count: todayPendingCount }
    );
    statusSubline = trPlan(
      t,
      'explore:weeklyPlan.summary.pendingTodaySubline',
      `${postsCompleted}/${target} posts done · ${filmsScheduled} film ${filmsScheduled === 1 ? 'session' : 'sessions'} planned this week.`,
      { completed: postsCompleted, target, count: filmsScheduled }
    );
  } else if (todayDoneCount > 0) {
    statusHeadline = trPlan(t, 'explore:weeklyPlan.summary.todayDoneHeadline', 'Today is done');
    statusSubline = trPlan(
      t,
      'explore:weeklyPlan.summary.todayDoneSubline',
      '{{done}} completed today · {{remaining}} posts left to hit your weekly target.',
      { done: todayDoneCount, remaining: Math.max(0, target - postsCompleted) }
    );
  } else if (totalScheduled > 0) {
    statusHeadline = trPlan(
      t,
      'explore:weeklyPlan.summary.plannedBlocksHeadline',
      `${totalScheduled} studio ${totalScheduled === 1 ? 'block' : 'blocks'} planned this week`,
      { count: totalScheduled }
    );
    statusSubline = trPlan(
      t,
      'explore:weeklyPlan.summary.plannedBlocksSubline',
      `${postsScheduled}/${target} post slots filled across ${activeDaysCount} ${activeDaysCount === 1 ? 'day' : 'days'}.`,
      { scheduled: postsScheduled, target, count: activeDaysCount }
    );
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
  todayDateKey: string,
  t?: WeeklyPlanTranslator
): TodayFocusItem {
  const todayPending = tasks.filter((tItem) => tItem.dateKey === todayDateKey && !tItem.completed);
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
        ? trPlan(t, 'explore:weeklyPlan.focus.filmToday', 'Film Today')
        : top.category === 'post'
          ? trPlan(t, 'explore:weeklyPlan.focus.postToday', 'Post Today')
          : top.category === 'edit'
            ? trPlan(t, 'explore:weeklyPlan.focus.editToday', 'Edit Today')
            : top.category === 'script'
              ? trPlan(t, 'explore:weeklyPlan.focus.writeToday', 'Write Today')
              : trPlan(t, 'explore:weeklyPlan.focus.todaysTask', 'Today’s Task');
    return {
      kind: 'task',
      headline: `${actionVerb}: ${top.title}`,
      subline:
        top.notes ||
        (linked
          ? trPlan(
              t,
              'explore:weeklyPlan.focus.linkedScriptReady',
              'Linked script ready ({{length}}) — jump straight into Studio or Teleprompter.',
              { length: linked.targetLength || '~35s' }
            )
          : trPlan(
              t,
              'explore:weeklyPlan.focus.checkOffStreak',
              'Check this off once finished to keep your weekly posting streak alive.'
            )),
      ctaLabel:
        top.category === 'film' && linked
          ? trPlan(t, 'explore:weeklyPlan.focus.openTeleprompter', 'Open Teleprompter')
          : linked
            ? trPlan(t, 'explore:weeklyPlan.focus.openScript', 'Open Script')
            : trPlan(t, 'explore:weeklyPlan.focus.markDone', 'Mark Done'),
      task: top,
      script: linked,
    };
  }

  const activeScripts = scripts.filter((s) => !s.archived && getScriptStage(s) !== 'posted');
  const scheduledScriptIds = new Set(
    tasks.filter((tItem) => tItem.dateKey >= todayDateKey && tItem.linkedScriptId).map((tItem) => tItem.linkedScriptId)
  );
  const readyScript = activeScripts.find((s) => !scheduledScriptIds.has(s.id));

  if (readyScript) {
    const stage = getScriptStage(readyScript);
    const nextActionKey =
      stage === 'edited'
        ? 'explore:weeklyPlan.verbs.post'
        : stage === 'shot'
          ? 'explore:weeklyPlan.verbs.edit'
          : 'explore:weeklyPlan.verbs.film';
    const nextActionFallback = stage === 'edited' ? 'Post' : stage === 'shot' ? 'Edit' : 'Film';
    const nextAction = trPlan(t, nextActionKey, nextActionFallback);
    return {
      kind: 'unscheduled_script',
      headline: trPlan(
        t,
        'explore:weeklyPlan.focus.readyToAction',
        `Ready to ${nextAction.toLowerCase()}: ${readyScript.title}`,
        { action: nextAction.toLowerCase(), title: readyScript.title }
      ),
      subline: trPlan(
        t,
        'explore:weeklyPlan.focus.putOnSchedule',
        'Put this script on today’s schedule so it moves out of drafts and onto your channel.'
      ),
      ctaLabel: trPlan(
        t,
        'explore:weeklyPlan.focus.scheduleActionToday',
        `Schedule ${nextAction} Today`,
        { action: nextAction }
      ),
      script: readyScript,
    };
  }

  return {
    kind: 'empty',
    headline: trPlan(t, 'explore:weeklyPlan.focus.emptyHeadline', 'Nothing scheduled for today yet'),
    subline: trPlan(
      t,
      'explore:weeklyPlan.focus.emptySubline',
      'Use 1-Click Auto-Plan to map out your filming and posting days for the whole week.'
    ),
    ctaLabel: trPlan(t, 'explore:weeklyPlan.focus.autoPlanCta', 'Auto-Plan My Week'),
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
