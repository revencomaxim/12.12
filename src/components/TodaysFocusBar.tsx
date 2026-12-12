import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Flame,
  Layers,
  Pause,
  Play,
  RotateCcw,
  StickyNote,
  Timer,
  Video,
} from 'lucide-react';
import type {
  FocusSprintRecord,
  IdeaNote,
  ResumeActivityRecord,
  ScriptBlueprint,
} from '../types/script';
import {
  FOCUS_SPRINT_DURATIONS,
  FOCUS_SPRINT_GOALS,
  getStageMeta,
  pickTodaysFocus,
} from '../utils/workflowUtils';
import { useLanguage } from '../i18n/LanguageContext';

interface TodaysFocusBarProps {
  notes: IdeaNote[];
  scripts: ScriptBlueprint[];
  lastActivity: ResumeActivityRecord | null;
  nowMs: number;
  weekStreak: number;
  sprintsThisWeek: number;
  seriesModeEnabled?: boolean;
  embedded?: boolean;
  onOpenNote: (note: IdeaNote) => void;
  onSendNoteToBrainstorm: (note: IdeaNote) => void;
  onSendNoteToCarousel?: (note: IdeaNote) => void;
  onOpenScript: (scriptId: string) => void;
  onStartFilmingScript: (scriptId: string) => void;
  onResumeActivity: (activity: ResumeActivityRecord) => void;
  onCompleteSprint: (record: FocusSprintRecord) => void;
}

const COLLAPSE_STORAGE_KEY = 'cutline_todays_focus_collapsed_v1';

function playGentleChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(528, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(660, ctx.currentTime + 0.18);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.65);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.65);
  } catch {
    // Ignore audio context restrictions
  }
}

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const TodaysFocusBar: React.FC<TodaysFocusBarProps> = ({
  notes,
  scripts,
  lastActivity,
  nowMs,
  weekStreak,
  sprintsThisWeek,
  seriesModeEnabled = false,
  embedded = false,
  onOpenNote,
  onSendNoteToBrainstorm,
  onSendNoteToCarousel,
  onOpenScript,
  onStartFilmingScript,
  onResumeActivity,
  onCompleteSprint,
}) => {
  const { t } = useLanguage();
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(COLLAPSE_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  // Focus Sprint quiet session timer state
  const [sprintOpen, setSprintOpen] = useState(false);
  const [durationMinutes, setDurationMinutes] = useState<number>(25);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(25 * 60);
  const [isRunning, setIsRunning] = useState(false);
  const [goalLabel, setGoalLabel] = useState<string>(FOCUS_SPRINT_GOALS[0]);
  const [customGoal, setCustomGoal] = useState('');
  const [sprintCompletedToast, setSprintCompletedToast] = useState<string | null>(null);
  const completedRef = useRef(false);

  const focus = useMemo(
    () =>
      pickTodaysFocus({
        notes,
        scripts,
        lastActivity,
        nowMs,
      }),
    [notes, scripts, lastActivity, nowMs]
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(COLLAPSE_STORAGE_KEY, String(collapsed));
    } catch {
      // ignore storage errors
    }
  }, [collapsed]);

  const activeGoal = customGoal.trim() || goalLabel;

  const finalizeSprint = (completedEarly = false) => {
    setIsRunning(false);
    playGentleChime();
    const record: FocusSprintRecord = {
      id: `sprint-${Date.now()}`,
      goalLabel: activeGoal,
      durationMinutes,
      completedAt: new Date().toISOString(),
    };
    onCompleteSprint(record);
    setSprintCompletedToast(
      completedEarly
        ? `Sprint logged: "${activeGoal}"`
        : `${durationMinutes}m sprint finished: "${activeGoal}"`
    );
    setRemainingSeconds(durationMinutes * 60);
    window.setTimeout(() => setSprintCompletedToast(null), 4000);
  };

  useEffect(() => {
    if (!isRunning) return;
    completedRef.current = false;
    const interval = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(interval);
          if (!completedRef.current) {
            completedRef.current = true;
            window.setTimeout(() => finalizeSprint(false), 0);
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isRunning, durationMinutes, activeGoal]);

  const handleSelectDuration = (mins: number) => {
    setDurationMinutes(mins);
    setRemainingSeconds(mins * 60);
    setIsRunning(false);
  };

  const progressPercent = Math.min(
    100,
    Math.max(0, Math.round(((durationMinutes * 60 - remainingSeconds) / (durationMinutes * 60)) * 100))
  );

  return (
    <section
      aria-label="Today's Focus command bar"
      data-testid="todays-focus-bar"
      className={
        embedded
          ? 'bg-[#0A1014] border border-[#1C2A32] rounded-xl'
          : 'bg-[#0A1014] border-b border-[#1A2830]'
      }
    >
      <div
        className={
          embedded
            ? 'px-3.5 sm:px-4 py-3 space-y-3'
            : 'max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-2.5 space-y-2.5'
        }
      >
        {/* Compact Header Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setCollapsed((prev) => !prev)}
              aria-expanded={!collapsed}
              className="inline-flex items-center gap-1.5 text-left cursor-pointer group"
            >
              <span className="text-[11px] font-mono uppercase tracking-[0.12em] font-semibold text-[#F28C28]">
                {t('focusTitle')}
              </span>
              <span className="text-[#6D828D] group-hover:text-[#F1F5F6] transition-colors">
                {collapsed ? (
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </span>
            </button>
            <span className="hidden sm:inline text-xs font-mono tabular-nums text-[#7D939E]">
              {t('focusNextStep')} · {weekStreak > 0 ? `${weekStreak}${t('focusWeekStreakSuffix')}` : t('focusStartStreak')} ·{' '}
              {sprintsThisWeek} {sprintsThisWeek === 1 ? t('focusSprintSingular') : t('focusSprintPlural')} {t('focusThisWeek')}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {sprintCompletedToast && (
              <span
                role="status"
                className="inline-flex items-center gap-1 text-xs font-medium text-[#34D399]"
              >
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                {sprintCompletedToast}
              </span>
            )}

            {isRunning && !sprintOpen && (
              <button
                type="button"
                onClick={() => setSprintOpen(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono tabular-nums font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#3CC8D6] rounded-md cursor-pointer whitespace-nowrap"
              >
                <Timer className="w-3.5 h-3.5" aria-hidden="true" />
                {formatClock(remainingSeconds)} · {activeGoal}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setSprintOpen((prev) => !prev);
                if (collapsed) setCollapsed(false);
              }}
              aria-expanded={sprintOpen}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                sprintOpen || isRunning
                  ? 'bg-[#10242A] text-[#7DE3ED] border-[#2BB3C0]/55'
                  : 'bg-[#0D1418] text-[#C6D4DB] border-[#24353F] hover:border-[#2BB3C0]'
              }`}
            >
              <Timer className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
              <span>{isRunning ? `Sprint ${formatClock(remainingSeconds)}` : t('focus25mSprint')}</span>
            </button>
          </div>
        </div>

        {/* Expanded 3-Slot Anti-Overwhelm Strip */}
        {!collapsed && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {/* Slot 1: 1 Due / Top Note */}
            <div className="bg-[#0D1418] border border-[#1C2A32] rounded-md px-3 py-2.5 flex items-center justify-between gap-2.5 min-w-0">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#8CA0AB]">
                  <StickyNote
                    className={`w-3.5 h-3.5 shrink-0 ${
                      focus.focusNote?.isDue ? 'text-[#F28C28]' : 'text-[#2BB3C0]'
                    }`}
                    aria-hidden="true"
                  />
                  <span>{focus.focusNote?.isDue ? t('focusDueNote') : t('focusTopNote')}</span>
                </div>
                {focus.focusNote ? (
                  <p className="mt-0.5 text-xs font-medium text-[#F1F5F6] truncate">
                    {focus.focusNote.note.title}
                  </p>
                ) : (
                  <p className="mt-0.5 text-xs text-[#6D828D] truncate">
                    {t('focusInboxClear')}
                  </p>
                )}
              </div>
              {focus.focusNote && (
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onSendNoteToBrainstorm(focus.focusNote!.note)}
                    className="px-2 py-1.5 text-[11px] font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Brainstorm
                  </button>
                  {onSendNoteToCarousel && (
                    <button
                      type="button"
                      data-testid="focus-top-note-carousel-btn"
                      title={t('homeCarouselIdeasChip')}
                      onClick={() => onSendNoteToCarousel(focus.focusNote!.note)}
                      className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-semibold text-[#7DE3ED] bg-[#10242A] border border-[#2BB3C0]/55 hover:bg-[#153139] hover:border-[#2BB3C0] rounded transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Layers className="w-3 h-3 text-[#2BB3C0]" aria-hidden="true" />
                      <span>{t('homeCarouselChip')}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenNote(focus.focusNote!.note)}
                    aria-label={`Open note ${focus.focusNote.note.title}`}
                    className="px-2 py-1.5 text-[11px] font-medium text-[#C6D4DB] bg-[#111B21] border border-[#24353F] hover:border-[#2BB3C0] rounded transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {t('focusViewBtn')}
                  </button>
                </div>
              )}
            </div>

            {/* Slot 2: 1 Script Closest to Filming */}
            <div className="bg-[#0D1418] border border-[#1C2A32] rounded-md px-3 py-2.5 flex items-center justify-between gap-2.5 min-w-0">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#8CA0AB]">
                  <Clapperboard className="w-3.5 h-3.5 shrink-0 text-[#F28C28]" aria-hidden="true" />
                  <span>
                    {focus.nextScriptToFilm
                      ? `${focus.nextScriptToFilm.reason} · ${getStageMeta(focus.nextScriptToFilm.stage).shortLabel}`
                      : t('focusNextToFilm')}
                  </span>
                </div>
                {focus.nextScriptToFilm ? (
                  <p className="mt-0.5 text-xs font-medium text-[#F1F5F6] truncate">
                    {seriesModeEnabled
                      ? `Day ${focus.nextScriptToFilm.script.dayNumber}: ${focus.nextScriptToFilm.script.title}`
                      : focus.nextScriptToFilm.script.title}
                  </p>
                ) : (
                  <p className="mt-0.5 text-xs text-[#6D828D] truncate">
                    {t('focusDraftNextScript')}
                  </p>
                )}
              </div>
              {focus.nextScriptToFilm && (
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onStartFilmingScript(focus.nextScriptToFilm!.script.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#3CC8D6] rounded transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Video className="w-3 h-3" aria-hidden="true" />
                    {t('focusFilmBtn')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenScript(focus.nextScriptToFilm!.script.id)}
                    className="px-2 py-1.5 text-[11px] font-medium text-[#C6D4DB] bg-[#111B21] border border-[#24353F] hover:border-[#2BB3C0] rounded transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {t('focusEditBtn')}
                  </button>
                </div>
              )}
            </div>

            {/* Slot 3: Resume Where I Left Off */}
            <div className="bg-[#0D1418] border border-[#1C2A32] rounded-md px-3 py-2.5 flex items-center justify-between gap-2.5 min-w-0">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#8CA0AB]">
                  <Flame className="w-3.5 h-3.5 shrink-0 text-[#34D399]" aria-hidden="true" />
                  <span>{t('focusResumeSession')}</span>
                </div>
                {focus.resumeTarget ? (
                  <p className="mt-0.5 text-xs font-medium text-[#F1F5F6] truncate">
                    {focus.resumeTarget.actionLabel}: {focus.resumeTarget.itemTitle}
                  </p>
                ) : (
                  <p className="mt-0.5 text-xs text-[#6D828D] truncate">
                    {t('focusResumeFallback')}
                  </p>
                )}
              </div>
              {focus.resumeTarget ? (
                <button
                  type="button"
                  onClick={() => onResumeActivity(focus.resumeTarget!)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#E2EBEE] bg-[#111B21] hover:bg-[#17242C] border border-[#24353F] hover:border-[#34D399] rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span>{t('focusResumeBtn')}</span>
                  <ArrowRight className="w-3 h-3" aria-hidden="true" />
                </button>
              ) : focus.nextScriptToFilm ? (
                <button
                  type="button"
                  onClick={() => onOpenScript(focus.nextScriptToFilm!.script.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#E2EBEE] bg-[#111B21] hover:bg-[#17242C] border border-[#24353F] hover:border-[#2BB3C0] rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span>{t('focusOpenStudioBtn')}</span>
                  <ArrowRight className="w-3 h-3" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>
        )}

        {/* Quiet Optional 25-Minute ADHD Focus Sprint Panel */}
        {sprintOpen && !collapsed && (
          <div
            data-testid="focus-sprint-panel"
            className="bg-[#0D1418] border border-[#2BB3C0]/40 rounded-md p-3.5 space-y-3"
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              {/* Timer Readout + Duration Presets */}
              <div className="flex flex-wrap items-center gap-3">
                <div
                  data-testid="focus-sprint-clock"
                  className="font-mono text-2xl sm:text-3xl font-bold tabular-nums text-[#F1F5F6] tracking-tight"
                >
                  {formatClock(remainingSeconds)}
                </div>
                <div className="flex items-center gap-1" role="group" aria-label="Sprint duration">
                  {FOCUS_SPRINT_DURATIONS.map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => handleSelectDuration(mins)}
                      className={`px-2 py-1 text-xs font-mono tabular-nums rounded border transition-colors cursor-pointer ${
                        durationMinutes === mins
                          ? 'bg-[#2BB3C0] text-[#070B0E] border-[#2BB3C0] font-semibold'
                          : 'bg-[#090F13] text-[#8CA0AB] border-[#24353F] hover:text-[#F1F5F6]'
                      }`}
                    >
                      {mins}m
                    </button>
                  ))}
                </div>
              </div>

              {/* Single Micro-Goal Selector */}
              <div className="flex flex-wrap items-center gap-1.5 flex-1">
                {FOCUS_SPRINT_GOALS.map((g) => {
                  const selected = !customGoal.trim() && goalLabel === g;
                  return (
                    <button
                      key={g}
                      type="button"
                      onClick={() => {
                        setGoalLabel(g);
                        setCustomGoal('');
                      }}
                      className={`px-2.5 py-1 text-xs rounded border transition-colors cursor-pointer whitespace-nowrap ${
                        selected
                          ? 'bg-[#122028] text-[#F1F5F6] border-[#F28C28] font-medium'
                          : 'bg-[#090F13] text-[#8CA0AB] border-[#1E2E37] hover:border-[#2C404C]'
                      }`}
                    >
                      {g}
                    </button>
                  );
                })}
                <label htmlFor="focus-sprint-custom-goal" className="sr-only">
                  Custom sprint goal
                </label>
                <input
                  id="focus-sprint-custom-goal"
                  type="text"
                  value={customGoal}
                  onChange={(e) => setCustomGoal(e.target.value)}
                  placeholder={t('focusCustomGoalPlaceholder')}
                  className="min-w-[160px] flex-1 px-2.5 py-1 text-xs text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded focus:outline-none focus:border-[#2BB3C0]"
                />
              </div>

              {/* Sprint Controls */}
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsRunning((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  {isRunning ? (
                    <>
                      <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                      {t('focusPauseBtn')}
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" aria-hidden="true" />
                      {t('focusStartSprintBtn')}
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => finalizeSprint(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#34D399] bg-[#0B221B] hover:bg-[#103026] border border-[#34D399]/40 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  {t('focusCompleteSprintBtn')}
                </button>
                <button
                  type="button"
                  aria-label="Reset focus sprint timer"
                  onClick={() => {
                    setIsRunning(false);
                    setRemainingSeconds(durationMinutes * 60);
                  }}
                  className="p-1.5 text-[#8CA0AB] hover:text-[#F1F5F6] bg-[#090F13] border border-[#24353F] rounded-md cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Quiet Progress Line */}
            <div className="h-1 w-full bg-[#070B0E] rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#F28C28] to-[#2BB3C0] transition-all duration-500"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
