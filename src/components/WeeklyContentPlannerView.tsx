import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  FileText,
  Flame,
  Plus,
  Scissors,
  Send,
  Sparkles,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import type {
  CalendarPlanCategory,
  CalendarPlanItem,
  IdeaNote,
  IdeaNotePriority,
  ScriptBlueprint,
} from '../types/script';
import { CreativeDirectorCompass } from './CreativeDirectorCompass';
import type { AutonomousCalendarTaskDraft } from '../utils/creativeDirectorEngine';
import type {
  DirectorGuidanceMove,
  DirectorGuidancePlan,
  DirectorMetricMismatchInsight,
  DirectorTriggerId,
} from '../utils/directorGuidanceEngine';
import { getScriptStage } from '../utils/workflowUtils';
import {
  buildAutoWeeklyPlanProposals,
  computeWeeklyConsistencySummary,
  formatLocalDateKey,
  formatWeekRangeLabel,
  getShiftedDateKeyInWeek,
  getWeekDaysForOffset,
  pickTodayFocusItem,
  readWeeklyPostTarget,
  writeWeeklyPostTarget,
  type WeekDaySlot,
} from '../utils/weeklyPlanModel';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export interface WeeklyContentPlannerViewProps {
  calendarTasks: CalendarPlanItem[];
  scripts: ScriptBlueprint[];
  notes?: IdeaNote[];
  userId?: string | null;
  activeProfileId?: string | null;
  creatorNiche?: string | null;
  weekStreak: number;
  onCreateCalendarTask: (payload: {
    dateKey: string;
    title: string;
    notes?: string;
    category: CalendarPlanCategory;
    priority: IdeaNotePriority;
    linkedScriptId?: string;
  }) => void;
  onUpdateCalendarTask: (taskId: string, patch: Partial<CalendarPlanItem>) => void;
  onDeleteCalendarTask: (taskId: string) => void;
  onOpenScript: (scriptId: string) => void;
  onStartFilmingScript: (scriptId: string) => void;
  onOpenVideoEditor?: (scriptId?: string | null) => void;
  welcomeSevenDayBanner?: {
    niche: string;
    taskCount: number;
    starterScriptId?: string;
  } | null;
  onDismissWelcomeBanner?: () => void;
  onOpenQuickCreateScript?: () => void;
  onCommitProductionPack?: (pack: {
    script: ScriptBlueprint;
    calendarTasks: AutonomousCalendarTaskDraft[];
  }) => void;
  onOpenResultsTab?: () => void;
  directorGuidance?: DirectorGuidancePlan | null;
  onExecuteDirectorMove?: (move: DirectorGuidanceMove) => void;
  onDiscussDirectorMove?: (move: DirectorGuidanceMove) => void;
  onSnoozeDirectorMove?: (triggerId: DirectorTriggerId) => void;
  onDismissDirectorMove?: (triggerId: DirectorTriggerId) => void;
  onDiscussMetricMismatch?: (insight: DirectorMetricMismatchInsight) => void;
}

const CATEGORY_META: Record<
  CalendarPlanCategory,
  {
    label: string;
    badgeClass: string;
    dotClass: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  film: {
    label: 'Film',
    badgeClass: 'bg-[#7c3aed]/15 text-[#c4b5fd] border-[#7c3aed]/40',
    dotClass: 'bg-[#7c3aed]',
    icon: Video,
  },
  post: {
    label: 'Post',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
    dotClass: 'bg-emerald-400',
    icon: Send,
  },
  edit: {
    label: 'Edit',
    badgeClass: 'bg-violet-500/15 text-violet-300 border-violet-500/40',
    dotClass: 'bg-violet-400',
    icon: Scissors,
  },
  script: {
    label: 'Script',
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/40',
    dotClass: 'bg-sky-400',
    icon: FileText,
  },
  task: {
    label: 'Task',
    badgeClass: 'bg-white/[0.08] text-[#CBD5E1] border-white/[0.14]',
    dotClass: 'bg-[#94A3B8]',
    icon: Clapperboard,
  },
};

const TARGET_PRESETS = [3, 4, 5, 7];

export const WeeklyContentPlannerView: React.FC<WeeklyContentPlannerViewProps> = ({
  calendarTasks,
  scripts,
  notes = [],
  userId = null,
  activeProfileId = null,
  creatorNiche = null,
  weekStreak,
  onCreateCalendarTask,
  onUpdateCalendarTask,
  onDeleteCalendarTask,
  onOpenScript,
  onStartFilmingScript,
  onOpenVideoEditor,
  welcomeSevenDayBanner = null,
  onDismissWelcomeBanner,
  onOpenQuickCreateScript,
  onCommitProductionPack,
  onOpenResultsTab,
  directorGuidance,
  onExecuteDirectorMove,
  onDiscussDirectorMove,
  onSnoozeDirectorMove,
  onDismissDirectorMove,
  onDiscussMetricMismatch,
}) => {
  useRequireNamespace('explore');
  const { t: tUi, language: uiLanguage } = useLanguage();
  const [weekOffset, setWeekOffset] = useState(0);
  const [weeklyPostTarget, setWeeklyPostTarget] = useState<number>(() => readWeeklyPostTarget());
  const [selectedMobileDayIndex, setSelectedMobileDayIndex] = useState<number>(() => {
    const todayJs = new Date().getDay();
    return todayJs === 0 ? 6 : todayJs - 1;
  });

  // Inline quick-add composer state
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerDateKey, setComposerDateKey] = useState<string>(() =>
    formatLocalDateKey(new Date())
  );
  const [composerCategory, setComposerCategory] = useState<CalendarPlanCategory>('film');
  const [composerTitle, setComposerTitle] = useState('');
  const [composerNotes, setComposerNotes] = useState('');
  const [composerLinkedScriptId, setComposerLinkedScriptId] = useState('');
  const [autoPlanBanner, setAutoPlanBanner] = useState<string | null>(null);

  const todayDateKey = useMemo(() => formatLocalDateKey(new Date()), []);
  const weekDays = useMemo(
    () => getWeekDaysForOffset(new Date(), weekOffset, uiLanguage),
    [weekOffset, uiLanguage]
  );
  const weekRangeLabel = useMemo(() => formatWeekRangeLabel(weekDays), [weekDays]);

  const activeScripts = useMemo(
    () => scripts.filter((s) => !s.archived),
    [scripts]
  );

  const scriptById = useMemo(() => {
    const map = new Map<string, ScriptBlueprint>();
    for (const s of activeScripts) map.set(s.id, s);
    return map;
  }, [activeScripts]);

  const tasksByDate = useMemo(() => {
    const map = new Map<string, CalendarPlanItem[]>();
    for (const day of weekDays) map.set(day.dateKey, []);
    const categoryOrder: Record<CalendarPlanCategory, number> = {
      film: 0,
      edit: 1,
      script: 2,
      post: 3,
      task: 4,
    };
    for (const task of calendarTasks) {
      const bucket = map.get(task.dateKey);
      if (bucket) bucket.push(task);
    }
    for (const bucket of map.values()) {
      bucket.sort((a, b) => {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        return (categoryOrder[a.category] ?? 9) - (categoryOrder[b.category] ?? 9);
      });
    }
    return map;
  }, [calendarTasks, weekDays]);

  const consistency = useMemo(
    () =>
      computeWeeklyConsistencySummary(
        calendarTasks,
        weekDays,
        weeklyPostTarget,
        (key, params) => tUi(key, params)
      ),
    [calendarTasks, weekDays, weeklyPostTarget, tUi]
  );

  const todayFocus = useMemo(
    () =>
      pickTodayFocusItem(
        calendarTasks,
        activeScripts,
        todayDateKey,
        (key, params) => tUi(key, params)
      ),
    [calendarTasks, activeScripts, todayDateKey, tUi]
  );

  // Scripts not yet scheduled in this displayed week
  const unscheduledScripts = useMemo(() => {
    const weekKeys = new Set(weekDays.map((d) => d.dateKey));
    const scheduledScriptIds = new Set(
      calendarTasks
        .filter((t) => weekKeys.has(t.dateKey) && t.linkedScriptId)
        .map((t) => t.linkedScriptId)
    );
    return activeScripts
      .filter((s) => getScriptStage(s) !== 'posted' && !scheduledScriptIds.has(s.id))
      .slice(0, 6);
  }, [activeScripts, calendarTasks, weekDays]);

  const selectedMobileDay: WeekDaySlot =
    weekDays[selectedMobileDayIndex] || weekDays.find((d) => d.isToday) || weekDays[0];

  const handleChangeTarget = (nextTarget: number) => {
    setWeeklyPostTarget(writeWeeklyPostTarget(nextTarget));
  };

  const openComposerForDay = (dateKey: string, defaultCategory: CalendarPlanCategory = 'film') => {
    setComposerDateKey(dateKey);
    setComposerCategory(defaultCategory);
    setComposerTitle('');
    setComposerNotes('');
    setComposerLinkedScriptId('');
    setComposerOpen(true);
  };

  const handleSubmitComposer = (e: React.FormEvent) => {
    e.preventDefault();
    const linked = composerLinkedScriptId ? scriptById.get(composerLinkedScriptId) : undefined;
    const prefix = CATEGORY_META[composerCategory].label;
    const resolvedTitle =
      composerTitle.trim() ||
      (linked ? `${prefix}: ${linked.title}` : `${prefix} Session`);
    onCreateCalendarTask({
      dateKey: composerDateKey,
      title: resolvedTitle,
      notes: composerNotes.trim() || undefined,
      category: composerCategory,
      priority: composerCategory === 'post' || composerCategory === 'film' ? 'important' : 'normal',
      linkedScriptId: linked?.id,
    });
    setComposerOpen(false);
    setComposerTitle('');
    setComposerNotes('');
    setComposerLinkedScriptId('');
  };

  const handleAutoPlanWeek = () => {
    const proposals = buildAutoWeeklyPlanProposals(
      activeScripts,
      calendarTasks,
      weekDays,
      weeklyPostTarget
    );
    if (proposals.length === 0) {
      setAutoPlanBanner(
        `Your week already covers your ${weeklyPostTarget}-post goal. Adjust the target above to add more slots.`
      );
      window.setTimeout(() => setAutoPlanBanner(null), 4000);
      return;
    }
    for (const p of proposals) {
      onCreateCalendarTask(p);
    }
    setAutoPlanBanner(
      `Added ${proposals.length} Film & Post blocks across ${weekRangeLabel} to hit your ${weeklyPostTarget}/wk target.`
    );
    window.setTimeout(() => setAutoPlanBanner(null), 4500);
  };

  const handleQuickScheduleScript = (
    script: ScriptBlueprint,
    category: 'film' | 'post',
    targetDateKey: string
  ) => {
    const label = category === 'film' ? 'Film' : 'Post';
    onCreateCalendarTask({
      dateKey: targetDateKey,
      title: `${label}: ${script.title}`,
      notes:
        category === 'film'
          ? `Target ${script.targetLength || '~35s'} · Open Teleprompter when ready.`
          : 'Publish short and reply to early comments.',
      category,
      priority: 'important',
      linkedScriptId: script.id,
    });
  };

  const handleTodayFocusAction = () => {
    if (todayFocus.kind === 'task' && todayFocus.task) {
      if (todayFocus.task.category === 'film' && todayFocus.script) {
        onStartFilmingScript(todayFocus.script.id);
      } else if (todayFocus.script) {
        onOpenScript(todayFocus.script.id);
      } else {
        onUpdateCalendarTask(todayFocus.task.id, { completed: true });
      }
      return;
    }
    if (todayFocus.kind === 'unscheduled_script' && todayFocus.script) {
      const stage = getScriptStage(todayFocus.script);
      handleQuickScheduleScript(
        todayFocus.script,
        stage === 'edited' ? 'post' : 'film',
        todayDateKey
      );
      return;
    }
    handleAutoPlanWeek();
  };

  const renderTaskCard = (task: CalendarPlanItem, compact: boolean) => {
    const meta = CATEGORY_META[task.category] || CATEGORY_META.task;
    const Icon = meta.icon;
    const linkedScript = task.linkedScriptId ? scriptById.get(task.linkedScriptId) : undefined;
    const prevDateKey = getShiftedDateKeyInWeek(task.dateKey, -1, weekDays);
    const nextDateKey = getShiftedDateKeyInWeek(task.dateKey, 1, weekDays);

    return (
      <div
        key={task.id}
        data-testid={`weekly-task-card-${task.id}`}
        className={`rounded-xl border transition-colors ${
          compact ? 'p-2.5 space-y-2' : 'p-3.5 space-y-2.5'
        } ${
          task.completed
            ? 'bg-[#08090a]/70 border-[#22c55e]/25 opacity-75'
            : 'bg-[#08090a] border-white/[0.09] hover:border-white/[0.16]'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            data-testid={`weekly-task-toggle-${task.id}`}
            onClick={() => onUpdateCalendarTask(task.id, { completed: !task.completed })}
            aria-label={task.completed ? tUi('explore:auto.markIncomplete', { v1: task.title }) : tUi('explore:auto.markComplete', { v1: task.title })}
            className={`mt-0.5 flex items-center justify-center rounded-md border transition-colors cursor-pointer shrink-0 ${
              compact ? 'w-5 h-5' : 'w-6 h-6'
            } ${
              task.completed
                ? 'bg-[#22c55e] border-[#22c55e] text-[#08090a]'
                : 'border-white/[0.22] hover:border-[#7c3aed] text-transparent'
            }`}
          >
            <Check className="w-3.5 h-3.5 stroke-[3]" />
          </button>

          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border font-mono text-[9.5px] font-semibold uppercase tracking-[0.05em] ${meta.badgeClass}`}
              >
                <Icon className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                <span>{meta.label}</span>
              </span>
            </div>
            <div
              className={`font-medium leading-snug mt-1 ${
                compact ? 'text-[12px]' : 'text-[13.5px]'
              } ${task.completed ? 'line-through text-[#64748B]' : 'text-[#F8FAFC]'}`}
            >
              {task.title}
            </div>
            {!compact && task.notes && (
              <p className="text-[11.5px] text-[#94A3B8] leading-snug mt-1">{task.notes}</p>
            )}
          </div>

          <button
            type="button"
            onClick={() => onDeleteCalendarTask(task.id)}
            aria-label={tUi('explore:auto.delete2', { v1: task.title })}
            className="inline-flex items-center justify-center w-6 h-6 rounded-md text-[#64748B] hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Action Row: Script / Teleprompter Deep Links + Day Shift */}
        <div className="flex items-center justify-between gap-1.5 pt-1.5 border-t border-white/[0.06]">
          <div className="flex items-center gap-1 min-w-0">
            {linkedScript ? (
              <>
                <button
                  type="button"
                  onClick={() => onOpenScript(linkedScript.id)}
                  className={`inline-flex items-center gap-1 rounded-lg border border-white/[0.09] bg-[#191a1f] hover:border-white/[0.16] text-[#d0d6e0] hover:text-[#f7f8f8] font-medium transition-colors cursor-pointer ${
                    compact ? 'px-2 h-6 text-[10.5px]' : 'px-2.5 min-h-[34px] text-[11.5px]'
                  }`}
                >
                  <FileText className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>{tUi('explore:weeklyPlanner.script')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onStartFilmingScript(linkedScript.id)}
                  className={`inline-flex items-center gap-1 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] font-semibold transition-colors cursor-pointer ${
                    compact ? 'px-2 h-6 text-[10.5px]' : 'px-2.5 min-h-[34px] text-[11.5px]'
                  }`}
                >
                  <Video className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>{tUi('explore:weeklyPlanner.film')}</span>
                </button>
                {onOpenVideoEditor && (
                  <button
                    type="button"
                    data-testid={`weekly-task-edit-video-${task.id}`}
                    onClick={() => onOpenVideoEditor(linkedScript.id)}
                    className={`inline-flex items-center gap-1 rounded-lg border border-white/[0.09] bg-[#191a1f] hover:border-white/[0.16] text-[#d0d6e0] hover:text-[#f7f8f8] font-medium transition-colors cursor-pointer ${
                      compact ? 'px-2 h-6 text-[10.5px]' : 'px-2.5 min-h-[34px] text-[11.5px]'
                    }`}
                  >
                    <Scissors className="w-3 h-3 shrink-0 text-[#8a8f98]" aria-hidden="true" />
                    <span>{tUi('explore:weeklyPlanner.cut')}</span>
                  </button>
                )}
              </>
            ) : (
              <span className="text-[10.5px] text-[#64748B] whitespace-nowrap">
                {task.completed ? tUi('explore:auto.done') : compact ? tUi('explore:pipelineBoard.move') : tUi('explore:auto.checkWhenDone')}
              </span>
            )}
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              disabled={!prevDateKey}
              onClick={() => prevDateKey && onUpdateCalendarTask(task.id, { dateKey: prevDateKey })}
              aria-label={tUi('explore:weeklyPlanner.moveToPreviousDay')}
              title={tUi('explore:weeklyPlanner.moveToPreviousDay')}
              className={`inline-flex items-center justify-center rounded-md border border-white/[0.08] text-[#94A3B8] hover:text-[#F8FAFC] hover:border-white/[0.2] transition-colors cursor-pointer disabled:opacity-25 disabled:cursor-not-allowed ${
                compact ? 'w-6 h-6' : 'w-8 h-8'
              }`}
            >
              <ArrowLeft className="w-3 h-3" />
            </button>
            <button
              type="button"
              disabled={!nextDateKey}
              onClick={() => nextDateKey && onUpdateCalendarTask(task.id, { dateKey: nextDateKey })}
              aria-label={tUi('explore:weeklyPlanner.moveToNextDay')}
              title={tUi('explore:weeklyPlanner.moveToNextDay')}
              className={`inline-flex items-center justify-center rounded-md border border-white/[0.08] text-[#94A3B8] hover:text-[#F8FAFC] hover:border-white/[0.2] transition-colors cursor-pointer disabled:opacity-25 disabled:cursor-not-allowed ${
                compact ? 'w-6 h-6' : 'w-8 h-8'
              }`}
            >
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      data-testid="weekly-content-planner"
      className="max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 py-4 space-y-4 min-w-0"
    >
      {/* 0. Onboarding 7-Day Posting Plan Launch Welcome Banner */}
      {welcomeSevenDayBanner && (
        <section
          data-testid="weekly-7day-welcome-banner"
          aria-label={tUi('explore:weeklyPlanner.yourPersonalized7DayPostingPlan')}
          className="rounded-2xl border border-[#7c3aed]/40 bg-[#111215] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
        >
          <div className="space-y-1 min-w-0">
            <div className="text-xs font-medium text-[#c4b5fd]">{tUi('explore:weeklyPlanner.personalized7DayPlanReady')}{' '}{welcomeSevenDayBanner.niche}
            </div>
            <h2 className="text-base sm:text-lg font-semibold text-[#f7f8f8] leading-snug">{tUi('explore:weeklyPlanner.weScheduled')}{' '}{welcomeSevenDayBanner.taskCount}{' '}{tUi('explore:weeklyPlanner.filmingAndPostingBlocksForYour')}{' '}</h2>
            <p className="text-xs text-[#8a8f98]">{tUi('explore:weeklyPlanner.openDay1InScriptStudio')}{' '}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {welcomeSevenDayBanner.starterScriptId && (
              <button
                type="button"
                data-testid="weekly-welcome-open-script-btn"
                onClick={() => onOpenScript(welcomeSevenDayBanner.starterScriptId!)}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[40px] px-4 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold transition-colors cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{tUi('explore:weeklyPlanner.openDay1Script')}</span>
              </button>
            )}
            {onOpenVideoEditor && (
              <button
                type="button"
                data-testid="weekly-welcome-open-editor-btn"
                onClick={() => onOpenVideoEditor(welcomeSevenDayBanner.starterScriptId ?? null)}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[40px] px-4 rounded-xl border border-white/[0.09] bg-[#191a1f] hover:border-white/[0.16] text-[#f7f8f8] text-xs font-medium transition-colors cursor-pointer"
              >
                <Scissors className="w-3.5 h-3.5 text-[#8a8f98]" aria-hidden="true" />
                <span>{tUi('explore:weeklyPlanner.openInVideoEditor')}</span>
              </button>
            )}
            {onDismissWelcomeBanner && (
              <button
                type="button"
                onClick={onDismissWelcomeBanner}
                aria-label={tUi('explore:weeklyPlanner.dismissWelcomeBanner')}
                className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-xl text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-white/[0.06] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </section>
      )}

      {/* 1. Weekly Consistency Header + Controls */}
      <section
        aria-label={tUi('explore:weeklyPlanner.weeklyPostingConsistencyHeader')}
        className="rounded-2xl border border-white/[0.09] bg-[#111215] p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#8a8f98]">
                <Calendar className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{tUi('explore:weeklyPlanner.weeklyFilmPostSchedule')}</span>
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#22c55e]/10 border border-[#22c55e]/30 font-mono text-[10.5px] font-semibold text-[#22c55e]">
                <Flame className="w-3 h-3" aria-hidden="true" />
                <span>{weekStreak}{tUi('explore:weeklyPlanner.wStreak')}</span>
              </span>
            </div>
            <h1 className="text-[18px] sm:text-[21px] font-semibold tracking-tight text-[#f7f8f8] leading-snug">
              {consistency.statusHeadline}
            </h1>
            <p className="text-[12.5px] text-[#8a8f98] leading-snug">
              {consistency.statusSubline}
            </p>
          </div>

          {/* Week Switcher + Auto-Plan CTA */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex items-center rounded-xl border border-white/[0.09] bg-[#08090a] p-0.5">
              <button
                type="button"
                data-testid="weekly-prev-week-btn"
                onClick={() => setWeekOffset((v) => v - 1)}
                aria-label={tUi('explore:weeklyPlanner.previousWeek')}
                className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-[36px] md:min-h-[36px] rounded-lg text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-white/[0.05] cursor-pointer transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span
                data-testid="weekly-range-label"
                className="px-2.5 font-mono text-[11.5px] font-semibold text-[#f7f8f8] whitespace-nowrap"
              >
                {weekRangeLabel}
              </span>
              <button
                type="button"
                data-testid="weekly-next-week-btn"
                onClick={() => setWeekOffset((v) => v + 1)}
                aria-label={tUi('explore:weeklyPlanner.nextWeek')}
                className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-[36px] md:min-h-[36px] rounded-lg text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-white/[0.05] cursor-pointer transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {weekOffset !== 0 && (
              <button
                type="button"
                onClick={() => setWeekOffset(0)}
                className="min-h-[44px] md:min-h-[38px] px-3 rounded-xl border border-white/[0.09] bg-[#191a1f] text-xs font-medium text-[#d0d6e0] hover:text-[#f7f8f8] cursor-pointer"
              >{tUi('explore:weeklyPlanner.thisWeek')}{' '}</button>
            )}

            <button
              type="button"
              data-testid="weekly-auto-plan-btn"
              onClick={handleAutoPlanWeek}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3.5 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{tUi('explore:weeklyPlanner.autoPlanWeek')}</span>
            </button>

            <button
              type="button"
              data-testid="weekly-add-block-btn"
              onClick={() => openComposerForDay(selectedMobileDay.dateKey, 'film')}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3 rounded-xl border border-white/[0.09] bg-[#191a1f] hover:border-white/[0.16] text-xs font-medium text-[#f7f8f8] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5 text-[#8a8f98]" aria-hidden="true" />
              <span>{tUi('explore:weeklyPlanner.addBlock')}</span>
            </button>
          </div>
        </div>

        {/* Weekly Target & Progress Meter */}
        <div className="pt-3 border-t border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex-1 min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums">
                <span className="text-[#f7f8f8] font-semibold">{tUi('explore:weeklyPlanner.posts')}{' '}{consistency.postsCompleted}/{consistency.weeklyPostTarget}{' '}{tUi('explore:weeklyPlanner.done')}{' '}</span>
                <span className="text-[#8a8f98]">{tUi('explore:weeklyPlanner.scheduled')}{' '}{consistency.postsScheduled}/{consistency.weeklyPostTarget}
                </span>
                <span className="text-[#8a8f98]">{tUi('explore:weeklyPlanner.filmBlocks')}{' '}{consistency.filmsCompleted}/{consistency.filmsScheduled}
                </span>
              </div>
              <span className="font-mono text-[11px] font-semibold text-[#22c55e] tabular-nums">
                {consistency.consistencyPct}{tUi('explore:weeklyPlanner.onTrack')}{' '}</span>
            </div>
            <div className="h-2 w-full rounded-full bg-white/[0.07] overflow-hidden">
              <div
                className="h-full rounded-full bg-[#22c55e] transition-[width] duration-300"
                style={{ width: `${consistency.consistencyPct}%` }}
              />
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[11px] text-[#8a8f98] whitespace-nowrap">{tUi('explore:weeklyPlanner.weeklyGoal')}</span>
            <div className="inline-flex items-center rounded-lg bg-[#08090a] border border-white/[0.09] p-0.5">
              {TARGET_PRESETS.map((num) => (
                <button
                  key={num}
                  type="button"
                  data-testid={`weekly-target-${num}`}
                  onClick={() => handleChangeTarget(num)}
                  className={`min-h-[34px] md:min-h-[30px] px-2 rounded-md font-mono text-[11px] font-semibold transition-colors cursor-pointer ${
                    weeklyPostTarget === num
                      ? 'bg-[#ffffff] text-[#08090a]'
                      : 'text-[#8a8f98] hover:text-[#f7f8f8]'
                  }`}
                >
                  {num}{tUi('explore:weeklyPlanner.wk')}{' '}</button>
              ))}
            </div>
          </div>
        </div>

        {autoPlanBanner && (
          <div
            role="status"
            data-testid="weekly-auto-plan-banner"
            className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-emerald-200"
          >
            <span>{autoPlanBanner}</span>
            <button
              type="button"
              onClick={() => setAutoPlanBanner(null)}
              aria-label={tUi('explore:weeklyPlanner.dismissScheduleNotice')}
              className="text-emerald-200/80 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </section>

      {/* Phase 3: Creative Director Compass (Soul 3-Move Battle Plan + Legs 1-Click Production Pack) */}
      {onCommitProductionPack && (
        <CreativeDirectorCompass
          userId={userId}
          profileId={activeProfileId}
          creatorNiche={creatorNiche}
          scripts={activeScripts}
          notes={notes}
          calendarTasks={calendarTasks}
          weekDateKeys={weekDays.map((d) => d.dateKey)}
          todayDateKey={todayDateKey}
          weeklyPostTarget={weeklyPostTarget}
          directorGuidance={directorGuidance}
          onExecuteDirectorMove={onExecuteDirectorMove}
          onDiscussDirectorMove={onDiscussDirectorMove}
          onSnoozeDirectorMove={onSnoozeDirectorMove}
          onDismissDirectorMove={onDismissDirectorMove}
          onDiscussMetricMismatch={onDiscussMetricMismatch}
          onCommitProductionPack={onCommitProductionPack}
          onRunAutoScheduleWeek={handleAutoPlanWeek}
          onOpenScript={onOpenScript}
          onStartFilmingScript={onStartFilmingScript}
          onOpenResultsTab={onOpenResultsTab}
        />
      )}

      {/* 2. Today's Mission Spotlight Card */}
      <section
        data-testid="weekly-today-mission-card"
        aria-label={tUi('explore:weeklyPlanner.todaySFocus')}
        className="rounded-2xl border border-white/[0.12] bg-[#111215] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div className="min-w-0 space-y-1">
          <div className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#c4b5fd]">{tUi('explore:weeklyPlanner.todaySNextMove')}{' '}</div>
          <div className="text-[15px] font-semibold text-[#f7f8f8] leading-snug">
            {todayFocus.headline}
          </div>
          <p className="text-[12px] text-[#8a8f98] leading-snug">{todayFocus.subline}</p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {todayFocus.kind === 'empty' && onOpenQuickCreateScript && (
            <button
              type="button"
              onClick={onOpenQuickCreateScript}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3.5 rounded-xl border border-white/[0.09] bg-[#191a1f] hover:border-white/[0.16] text-xs font-medium text-[#f7f8f8] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#c4b5fd]" />
              <span>{tUi('explore:weeklyPlanner.n60sReelScript')}</span>
            </button>
          )}
          <button
            type="button"
            data-testid="weekly-today-mission-cta"
            onClick={handleTodayFocusAction}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-4 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <span>{todayFocus.ctaLabel}</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          </button>
        </div>
      </section>

      {/* 3. Inline Quick Add Block Composer */}
      {composerOpen && (
        <form
          data-testid="weekly-add-block-form"
          onSubmit={handleSubmitComposer}
          className="rounded-2xl border border-[#7c3aed]/40 bg-[#111215] p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.07em] text-[#c4b5fd]">{tUi('explore:weeklyPlanner.scheduleAFilmOrPostBlock')}{' '}</span>
            <button
              type="button"
              onClick={() => setComposerOpen(false)}
              aria-label={tUi('explore:weeklyPlanner.closeBlockForm')}
              className="p-1.5 rounded-lg text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-white/[0.06] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {/* Category Picker */}
            <div className="space-y-1.5">
              <span className="block text-[11px] text-[#8a8f98]">{tUi('explore:weeklyPlanner.actionType')}</span>
              <div className="flex flex-wrap gap-1.5">
                {(['film', 'post', 'script', 'edit'] as CalendarPlanCategory[]).map((cat) => {
                  const active = composerCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setComposerCategory(cat)}
                      className={`min-h-[44px] md:min-h-[36px] px-2.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#ffffff] border-[#ffffff] text-[#08090a] font-semibold'
                          : 'bg-[#191a1f] border-white/[0.09] text-[#8a8f98] hover:text-[#f7f8f8]'
                      }`}
                    >
                      {CATEGORY_META[cat].label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Day Selector */}
            <div className="space-y-1.5">
              <label htmlFor="weekly-composer-day" className="block text-[11px] text-[#8a8f98]">{tUi('explore:weeklyPlanner.dayOfWeek')}{' '}</label>
              <select
                id="weekly-composer-day"
                value={composerDateKey}
                onChange={(e) => setComposerDateKey(e.target.value)}
                className="w-full min-h-[44px] md:min-h-[42px] rounded-xl bg-[#191a1f] border border-white/[0.12] px-3 text-base md:text-xs text-[#f7f8f8] focus:border-[#7c3aed] focus:outline-none"
              >
                {weekDays.map((d) => (
                  <option key={d.dateKey} value={d.dateKey}>
                    {d.dayLong} · {d.monthShort} {d.dayNum}
                    {d.isToday ? tUi('explore:auto.today') : ''}
                  </option>
                ))}
              </select>
            </div>

            {/* Optional Linked Script */}
            <div className="space-y-1.5">
              <label htmlFor="weekly-composer-script" className="block text-[11px] text-[#94A3B8]">{tUi('explore:weeklyPlanner.linkScriptOptional')}{' '}</label>
              <select
                id="weekly-composer-script"
                value={composerLinkedScriptId}
                onChange={(e) => {
                  const id = e.target.value;
                  setComposerLinkedScriptId(id);
                  const found = scriptById.get(id);
                  if (found && !composerTitle.trim()) {
                    setComposerTitle(`${CATEGORY_META[composerCategory].label}: ${found.title}`);
                  }
                }}
                className="w-full min-h-[44px] md:min-h-[42px] rounded-xl bg-[#191a1f] border border-white/[0.12] px-3 text-base md:text-xs text-[#f7f8f8] focus:border-[#7c3aed] focus:outline-none"
              >
                <option value="">{tUi('explore:weeklyPlanner.noLinkedScript')}</option>
                {activeScripts.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              type="text"
              data-testid="weekly-composer-title-input"
              value={composerTitle}
              onChange={(e) => setComposerTitle(e.target.value)}
              placeholder={tUi('explore:weeklyPlanner.eGFilm3SecondHook')}
              className="w-full min-h-[44px] rounded-xl bg-[#191a1f] border border-white/[0.12] px-3.5 text-base md:text-xs text-[#f7f8f8] placeholder:text-[#8a8f98] focus:border-[#7c3aed] focus:outline-none"
            />
            <input
              type="text"
              value={composerNotes}
              onChange={(e) => setComposerNotes(e.target.value)}
              placeholder={tUi('explore:weeklyPlanner.optionalNoteEGShootNear')}
              className="w-full min-h-[44px] rounded-xl bg-[#191a1f] border border-white/[0.12] px-3.5 text-base md:text-xs text-[#f7f8f8] placeholder:text-[#8a8f98] focus:border-[#7c3aed] focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setComposerOpen(false)}
              className="min-h-[44px] md:min-h-[40px] px-3.5 rounded-xl border border-white/[0.09] bg-[#191a1f] text-xs font-medium text-[#d0d6e0] hover:text-[#f7f8f8] cursor-pointer"
            >{tUi('explore:weeklyPlanner.cancel')}{' '}</button>
            <button
              type="submit"
              data-testid="weekly-composer-submit-btn"
              className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[40px] px-4 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{tUi('explore:weeklyPlanner.saveToSchedule')}</span>
            </button>
          </div>
        </form>
      )}

      {/* 4A. DESKTOP (lg+): 7-Column Mon-Sun Weekly Schedule Grid */}
      <div
        data-testid="weekly-desktop-grid"
        className="hidden lg:grid lg:grid-cols-7 gap-2.5 min-w-0 py-1"
      >
        {weekDays.map((day, idx) => {
          const dayTasks = tasksByDate.get(day.dateKey) || [];
          return (
            <div
              key={`${weekOffset}-${day.dateKey}`}
              className="weekly-day-col-enter flex flex-col min-w-0"
              style={{ '--weekly-col-delay': `${idx * 45}ms` } as React.CSSProperties}
            >
              <div
                data-testid={`weekly-day-col-${day.dateKey}`}
                className={`weekly-day-col-card flex-1 rounded-2xl border flex flex-col min-h-[270px] min-w-0 overflow-hidden ${
                  day.isToday
                    ? 'weekly-day-col-card--today bg-[#111215] border-[#7c3aed]/55'
                    : 'bg-[#111215] border-white/[0.09]'
                }`}
              >
                {/* Day Column Header */}
                <div
                  className={`px-3 py-2.5 border-b flex items-center justify-between gap-1 ${
                    day.isToday
                      ? 'border-[#7c3aed]/30 bg-[#7c3aed]/[0.08]'
                      : 'border-white/[0.07] bg-[#08090a]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`font-mono text-[11px] font-semibold uppercase ${
                          day.isToday ? 'text-[#c4b5fd]' : 'text-[#8a8f98]'
                        }`}
                      >
                        {day.dayShort}
                      </span>
                      {day.isToday && (
                        <span className="px-1.5 py-0.5 rounded bg-[#ffffff] text-[#08090a] font-mono text-[9px] font-bold uppercase">{tUi('explore:weeklyPlanner.today')}{' '}</span>
                      )}
                    </div>
                    <div className="text-[13px] font-semibold text-[#f7f8f8] tabular-nums">
                      {day.monthShort} {day.dayNum}
                    </div>
                  </div>
                  <span className="font-mono text-[10.5px] text-[#8a8f98] tabular-nums">
                    {dayTasks.length}
                  </span>
                </div>

                {/* Tasks Stack */}
                <div className="flex-1 p-2 space-y-2">
                  {dayTasks.length === 0 ? (
                    <div className="h-full min-h-[120px] flex flex-col items-center justify-center text-center px-2 py-4">
                      <span className="text-[11px] text-[#8a8f98]">{tUi('explore:weeklyPlanner.openDay')}</span>
                    </div>
                  ) : (
                    dayTasks.map((task) => renderTaskCard(task, true))
                  )}
                </div>

                {/* Quick Add Day Footer */}
                <div className="p-2 pt-0">
                  <button
                    type="button"
                    onClick={() => openComposerForDay(day.dateKey, 'film')}
                    className="w-full inline-flex items-center justify-center gap-1 min-h-[30px] rounded-lg border border-dashed border-white/[0.1] hover:border-white/[0.24] text-[11px] text-[#8a8f98] hover:text-[#f7f8f8] transition-colors cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>{tUi('explore:weeklyPlanner.add')}</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* 4B. MOBILE & TABLET (< lg): 7-Day Selector Strip + Full-Width Day Agenda */}
      <div data-testid="weekly-mobile-agenda" className="lg:hidden space-y-3 min-w-0">
        {/* 7-Day Compact Selector Grid (zero horizontal overflow even at 360px!) */}
        <div className="grid grid-cols-7 gap-1 min-w-0">
          {weekDays.map((day, idx) => {
            const dayTasks = tasksByDate.get(day.dateKey) || [];
            const isSelected = day.dateKey === selectedMobileDay.dateKey;
            const hasFilm = dayTasks.some((t) => t.category === 'film');
            const hasPost = dayTasks.some((t) => t.category === 'post');
            const hasOther = dayTasks.some((t) => t.category !== 'film' && t.category !== 'post');
            return (
              <button
                key={day.dateKey}
                type="button"
                data-testid={`weekly-mobile-day-btn-${idx}`}
                onClick={() => setSelectedMobileDayIndex(idx)}
                className={`min-h-[58px] rounded-xl border flex flex-col items-center justify-center gap-0.5 px-0.5 py-1.5 transition-colors cursor-pointer min-w-0 ${
                  isSelected
                    ? 'bg-[#191a1f] border-[#7c3aed]/70 text-[#f7f8f8]'
                    : day.isToday
                      ? 'bg-[#111215] border-white/[0.2] text-[#f7f8f8]'
                      : 'bg-[#111215] border-white/[0.09] text-[#8a8f98]'
                }`}
              >
                <span className="font-mono text-[9.5px] uppercase leading-none">
                  {day.dayShort.slice(0, 3)}
                </span>
                <span className="text-[13px] font-semibold tabular-nums leading-tight">
                  {day.dayNum}
                </span>
                <span className="flex items-center gap-0.5 h-1.5">
                  {hasFilm && <span className="w-1.5 h-1.5 rounded-full bg-[#7c3aed]" />}
                  {hasPost && <span className="w-1.5 h-1.5 rounded-full bg-[#22c55e]" />}
                  {hasOther && <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />}
                </span>
              </button>
            );
          })}
        </div>

        {/* Selected Day Full-Width Agenda Card */}
        <div className="rounded-2xl border border-white/[0.09] bg-[#111215] p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5">
                <h2 className="text-[15px] font-semibold text-[#f7f8f8]">
                  {selectedMobileDay.dayLong}, {selectedMobileDay.monthShort} {selectedMobileDay.dayNum}
                </h2>
                {selectedMobileDay.isToday && (
                  <span className="px-1.5 py-0.5 rounded bg-[#ffffff] text-[#08090a] font-mono text-[9.5px] font-bold uppercase">{tUi('explore:weeklyPlanner.today')}{' '}</span>
                )}
              </div>
              <p className="text-[11.5px] text-[#8a8f98]">
                {(tasksByDate.get(selectedMobileDay.dateKey) || []).length}{' '}{tUi('explore:weeklyPlanner.scheduled2')}{' '}
                {tUi('explore:weeklyPlanner.blocksCount', {
                  count: (tasksByDate.get(selectedMobileDay.dateKey) || []).length,
                })}
              </p>
            </div>

            <button
              type="button"
              onClick={() => openComposerForDay(selectedMobileDay.dateKey, 'film')}
              className="inline-flex items-center gap-1 min-h-[44px] md:min-h-[38px] px-3 rounded-xl bg-[#191a1f] border border-white/[0.09] hover:border-white/[0.16] text-xs font-medium text-[#f7f8f8] cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5 text-[#8a8f98]" />
              <span>{tUi('explore:weeklyPlanner.add')}</span>
            </button>
          </div>

          <div className="space-y-2.5">
            {(tasksByDate.get(selectedMobileDay.dateKey) || []).length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/[0.09] bg-[#08090a]/60 p-5 text-center space-y-2.5">
                <p className="text-xs text-[#8a8f98]">{tUi('explore:weeklyPlanner.nothingScheduledFor')}{' '}{selectedMobileDay.dayLong}{' '}{tUi('explore:weeklyPlanner.yet')}{' '}</p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => openComposerForDay(selectedMobileDay.dateKey, 'film')}
                    className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[40px] px-3.5 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-xs font-semibold text-[#08090a] cursor-pointer"
                  >
                    <Video className="w-3.5 h-3.5" />
                    <span>{tUi('explore:weeklyPlanner.scheduleFilm')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openComposerForDay(selectedMobileDay.dateKey, 'post')}
                    className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[40px] px-3.5 rounded-xl bg-[#191a1f] border border-white/[0.09] hover:border-[#22c55e]/40 text-xs font-semibold text-[#22c55e] cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{tUi('explore:weeklyPlanner.schedulePost')}</span>
                  </button>
                </div>
              </div>
            ) : (
              (tasksByDate.get(selectedMobileDay.dateKey) || []).map((task) =>
                renderTaskCard(task, false)
              )
            )}
          </div>
        </div>
      </div>

      {/* 5. Unscheduled Scripts Dock ("Scripts Ready to Schedule") */}
      {unscheduledScripts.length > 0 && (
        <section
          data-testid="weekly-unscheduled-scripts-dock"
          aria-label={tUi('explore:weeklyPlanner.scriptsReadyToSchedule')}
          className="rounded-2xl border border-white/[0.09] bg-[#111215] p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[#8a8f98]">{tUi('explore:weeklyPlanner.readyToPutOnTheCalendar')}{unscheduledScripts.length})
              </div>
              <p className="text-xs text-[#8a8f98] mt-0.5">{tUi('explore:weeklyPlanner.dropAnyDraftedScriptStraightOnto')}{' '}{selectedMobileDay.dayShort} ({selectedMobileDay.monthShort}{' '}
                {selectedMobileDay.dayNum}{tUi('explore:weeklyPlanner.inOneTap')}{' '}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {unscheduledScripts.map((script) => (
              <div
                key={script.id}
                className="rounded-xl border border-white/[0.09] bg-[#08090a] p-3 flex flex-col justify-between gap-2.5"
              >
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => onOpenScript(script.id)}
                    className="text-left text-[13px] font-semibold text-[#f7f8f8] hover:text-[#d0d6e0] line-clamp-2 cursor-pointer transition-colors"
                  >
                    {script.title}
                  </button>
                  <div className="text-[11px] font-mono text-[#8a8f98] mt-1">
                    {script.targetLength || '~35s'} · {script.category || tUi('explore:weeklyPlanner.script')}
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid={`schedule-script-film-${script.id}`}
                    onClick={() =>
                      handleQuickScheduleScript(script, 'film', selectedMobileDay.dateKey)
                    }
                    className="flex-1 inline-flex items-center justify-center gap-1 min-h-[44px] md:min-h-[36px] px-2.5 rounded-lg bg-[#191a1f] hover:border-white/[0.16] border border-white/[0.09] text-[11px] font-semibold text-[#f7f8f8] cursor-pointer transition-colors"
                  >
                    <Video className="w-3 h-3 shrink-0" />
                    <span>{tUi('explore:weeklyPlanner.film')}{' '}{selectedMobileDay.dayShort}</span>
                  </button>
                  <button
                    type="button"
                    data-testid={`schedule-script-post-${script.id}`}
                    onClick={() =>
                      handleQuickScheduleScript(script, 'post', selectedMobileDay.dateKey)
                    }
                    className="flex-1 inline-flex items-center justify-center gap-1 min-h-[44px] md:min-h-[36px] px-2.5 rounded-lg bg-[#22c55e]/10 hover:bg-[#22c55e]/20 border border-[#22c55e]/30 text-[11px] font-semibold text-[#22c55e] cursor-pointer transition-colors"
                  >
                    <Send className="w-3 h-3 shrink-0" />
                    <span>{tUi('explore:weeklyPlanner.post')}{' '}{selectedMobileDay.dayShort}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};

export default WeeklyContentPlannerView;
