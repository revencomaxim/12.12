import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  Circle,
  Clock,
  Layers,
  Pencil,
  Plus,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  CalendarPlanCategory,
  CalendarPlanItem,
  IdeaNote,
  ReminderPreset,
} from '../../types/script';
import {
  MAX_PERSONAL_HELPER_NAME_LENGTH,
  sanitizePersonalHelperName,
  stripMarkdownForPreview,
  type PersonalHelperBrief,
  type PersonalHelperMove,
} from '../../utils/personalHelperBrief';
import type {
  DirectorGuidanceMove,
  DirectorGuidancePlan,
  DirectorMetricMismatchInsight,
  DirectorMoveTone,
  DirectorTriggerId,
} from '../../utils/directorGuidanceEngine';
import { MobileSheet } from './MobileSheet';
import { useLanguage, useRequireNamespace } from '../../i18n/LanguageContext';
import { getIntlLocale } from '../../i18n/formatters';
import type { UiLanguage } from '../../i18n/supportedLanguages';

export interface PersonalHelperPillProps {
  brief: PersonalHelperBrief;
  dueNotes: IdeaNote[];
  directorGuidance?: DirectorGuidancePlan | null;
  onExecuteDirectorMove?: (move: DirectorGuidanceMove) => void;
  onDiscussDirectorMove?: (move: DirectorGuidanceMove) => void;
  onSnoozeDirectorMove?: (triggerId: DirectorTriggerId) => void;
  onDismissDirectorMove?: (triggerId: DirectorTriggerId) => void;
  onDiscussMetricMismatch?: (insight: DirectorMetricMismatchInsight) => void;
  onDirectorMovesViewed?: (triggerIds: DirectorTriggerId[]) => void;
  onOpenExplore?: () => void;
  onOpenCreate?: () => void;
  onRenameHelper: (nextName: string) => void;
  onAskHelper: (brief: PersonalHelperBrief) => void;
  onTriggerMove: (move: PersonalHelperMove) => void;
  onToggleCalendarTask: (taskId: string, completed: boolean) => void;
  onMoveTaskToToday: (taskId: string, todayKey: string) => void;
  onMarkReminderDone: (noteId: string) => void;
  onSnoozeReminder: (noteId: string, preset: ReminderPreset) => void;
  onSendReminderToBrainstorm: (note: IdeaNote) => void;
  onSendReminderToCarousel: (note: IdeaNote) => void;
  onOpenNotes: () => void;
  onOpenQuickNote: () => void;
  onOpenCalendarDate: (dateKey: string) => void;
  /** When true, renders a compact top-bar chip labeled Today's Plan with a right-aligned popover. */
  compact?: boolean;
}

const CATEGORY_STYLES: Record<CalendarPlanCategory, string> = {
  film: 'bg-[#38bdf8]/12 text-[#38bdf8] border-[#38bdf8]/30',
  edit: 'bg-[#8b5cf6]/12 text-[#a78bfa] border-[#8b5cf6]/30',
  script: 'bg-white/[0.08] text-[#f7f8f8] border-white/[0.16]',
  post: 'bg-[#22c55e]/12 text-[#34d399] border-[#22c55e]/30',
  task: 'bg-white/[0.06] text-[#d0d6e0] border-white/[0.12]',
};

const DIRECTOR_TONE_CHIP_STYLES: Record<DirectorMoveTone, string> = {
  urgent: 'border-rose-400/30 bg-rose-500/10 text-rose-300',
  momentum: 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300',
  planning: 'border-sky-400/30 bg-sky-500/10 text-sky-300',
  strategist: 'border-violet-400/30 bg-violet-500/10 text-violet-300',
};

const DIRECTOR_BADGE_PILL_STYLES: Record<DirectorMoveTone, string> = {
  urgent: 'bg-rose-500/15 border-rose-400/35 text-rose-300',
  momentum: 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300',
  planning: 'bg-sky-500/15 border-sky-400/35 text-sky-300',
  strategist: 'bg-violet-500/15 border-violet-400/35 text-violet-300',
};

function formatReminderTime(
  iso: string | null | undefined,
  language: UiLanguage,
  dueNowLabel: string
): string {
  if (!iso) return dueNowLabel;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return dueNowLabel;
  const locale = getIntlLocale(language);
  const now = new Date();
  const isSameDay =
    dt.getFullYear() === now.getFullYear() &&
    dt.getMonth() === now.getMonth() &&
    dt.getDate() === now.getDate();
  if (isSameDay) {
    return dt.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  }
  return dt.toLocaleDateString(locale, { month: 'short', day: 'numeric' });
}

interface SharedBriefBodyProps extends PersonalHelperPillProps {
  onDismissSurface: () => void;
  isRenaming: boolean;
  setIsRenaming: React.Dispatch<React.SetStateAction<boolean>>;
  nameDraft: string;
  setNameDraft: React.Dispatch<React.SetStateAction<string>>;
  renameInputRef: React.RefObject<HTMLInputElement | null>;
  commitRename: () => void;
  cancelRename: () => void;
  /** When true, omits the sticky top header (used when MobileSheet renders the header in its own headerContent slot). */
  hideHeader?: boolean;
  /** When true, optimizes touch targets to >= 44px for mobile sheet ergonomics. */
  mobileLayout?: boolean;
}

const PersonalHelperHeaderRow: React.FC<{
  brief: PersonalHelperBrief;
  isRenaming: boolean;
  setIsRenaming: React.Dispatch<React.SetStateAction<boolean>>;
  nameDraft: string;
  setNameDraft: React.Dispatch<React.SetStateAction<string>>;
  renameInputRef: React.RefObject<HTMLInputElement | null>;
  commitRename: () => void;
  cancelRename: () => void;
  onAsk: () => void;
  onCloseMobile?: () => void;
  mobileLayout?: boolean;
}> = ({
  brief,
  isRenaming,
  setIsRenaming,
  nameDraft,
  setNameDraft,
  renameInputRef,
  commitRename,
  cancelRename,
  onAsk,
  onCloseMobile,
  mobileLayout = false,
}) => {
  const { t } = useLanguage();
  return (
    <div className="flex items-center justify-between gap-2.5">
      <div className="min-w-0 flex-1">
        {isRenaming ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              commitRename();
            }}
            className="flex items-center gap-1.5"
          >
            <input
              ref={renameInputRef}
              type="text"
              value={nameDraft}
              maxLength={MAX_PERSONAL_HELPER_NAME_LENGTH}
              data-testid="helper-rename-input"
              aria-label={t('helper.renameInputAria')}
              placeholder={t('helper.renamePlaceholder')}
              onChange={(e) => setNameDraft(e.target.value)}
              className={`${
                mobileLayout ? 'min-h-[44px] w-36 text-base' : 'w-40 text-[13px]'
              } rounded-lg bg-[#191a1f] border border-[#38bdf8]/45 px-2.5 py-1 font-medium text-[#f7f8f8] placeholder:text-[#8a8f98] focus:outline-none focus:ring-1 focus:ring-[#38bdf8]`}
            />
            <button
              type="submit"
              data-testid="helper-rename-save-btn"
              className={`inline-flex items-center justify-center ${
                mobileLayout ? 'min-h-[44px] px-3 text-xs' : 'h-7 px-2.5 text-[11px]'
              } rounded-lg bg-[#ffffff] text-[#08090a] font-semibold hover:bg-[#e5e7eb] transition-colors cursor-pointer`}
            >
              {t('helper.save')}
            </button>
            <button
              type="button"
              onClick={cancelRename}
              aria-label={t('helper.cancelRenameAria')}
              className={`inline-flex items-center justify-center ${
                mobileLayout ? 'min-h-[44px] min-w-[44px]' : 'h-7 w-7'
              } rounded-lg bg-white/[0.05] text-[#94A3B8] hover:text-[#F8FAFC] transition-colors cursor-pointer`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </form>
        ) : (
          <div>
            <div className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#8b5cf6] shrink-0" />
              <h2 className="text-[14px] font-semibold text-[#f7f8f8] truncate">
                {brief.helperName}
              </h2>
              <button
                type="button"
                data-testid="helper-rename-btn"
                onClick={() => {
                  setNameDraft(brief.helperName);
                  setIsRenaming(true);
                }}
                title={t('helper.renameTitle')}
                aria-label={t('helper.renameAria')}
                className={`inline-flex items-center justify-center ${
                  mobileLayout ? 'min-h-[36px] min-w-[36px]' : 'h-6 w-6'
                } rounded-md text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.06] transition-colors cursor-pointer`}
              >
                <Pencil className="w-3 h-3" />
              </button>
            </div>
            <p className="text-[11px] text-[#94A3B8] mt-0.5 pl-3.5 flex flex-wrap items-center gap-2">
              <span>{t('helper.dailyBriefWithDate', { date: brief.dateLabel })}</span>
              {brief.weeklyGoalStatus && (
                <span
                  data-testid="helper-weekly-goal-status"
                  className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-[#22D3EE]/10 border border-[#22D3EE]/30 text-[10px] font-medium text-[#67E8F9]"
                >
                  {brief.weeklyGoalStatus.label}
                </span>
              )}
            </p>
          </div>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          data-testid={mobileLayout ? 'mobile-helper-ask-ai-btn' : 'helper-ask-ai-btn'}
          onClick={onAsk}
          className={`inline-flex items-center gap-1.5 shrink-0 ${
            mobileLayout ? 'min-h-[44px] px-3.5' : 'px-3 py-1.5'
          } rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-[12px] font-semibold transition-colors cursor-pointer`}
        >
          <Sparkles className="w-3.5 h-3.5 text-[#8b5cf6]" />
          <span>{t('helper.askHelper', { name: brief.helperName })}</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
        {mobileLayout && onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label={t('helper.closeAria')}
            data-testid="mobile-helper-sheet-close-btn"
            className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] -mr-1 rounded-xl text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>
    </div>
  );
};

const PersonalHelperBriefBody: React.FC<SharedBriefBodyProps> = ({
  brief,
  dueNotes,
  directorGuidance,
  onExecuteDirectorMove,
  onDiscussDirectorMove,
  onSnoozeDirectorMove,
  onDismissDirectorMove,
  onDiscussMetricMismatch,
  onOpenExplore,
  onOpenCreate,
  onAskHelper,
  onTriggerMove,
  onToggleCalendarTask,
  onMoveTaskToToday,
  onMarkReminderDone,
  onSnoozeReminder,
  onSendReminderToBrainstorm,
  onSendReminderToCarousel,
  onOpenNotes,
  onOpenQuickNote,
  onOpenCalendarDate,
  onDismissSurface,
  isRenaming,
  setIsRenaming,
  nameDraft,
  setNameDraft,
  renameInputRef,
  commitRename,
  cancelRename,
  hideHeader = false,
  mobileLayout = false,
}) => {
  const { t, language } = useLanguage();
  const visibleDueNotes = dueNotes.slice(0, 3);
  const extraDueCount = Math.max(0, dueNotes.length - visibleDueNotes.length);
  const hasTodayItems =
    brief.carriedOverTasks.length > 0 ||
    brief.todayTasks.length > 0 ||
    visibleDueNotes.length > 0;

  return (
    <>
      {!hideHeader && (
        <div className="sticky top-0 z-10 px-4 py-3.5 bg-[#111419]/95 backdrop-blur-xl border-b border-white/[0.08]">
          <PersonalHelperHeaderRow
            brief={brief}
            isRenaming={isRenaming}
            setIsRenaming={setIsRenaming}
            nameDraft={nameDraft}
            setNameDraft={setNameDraft}
            renameInputRef={renameInputRef}
            commitRename={commitRename}
            cancelRename={cancelRename}
            onAsk={() => {
              onDismissSurface();
              onAskHelper(brief);
            }}
            mobileLayout={mobileLayout}
          />
        </div>
      )}

      <div className={mobileLayout ? 'space-y-4' : 'p-4 space-y-4'}>
        {/* 2. Proactive Director Guidance & Notification Center */}
        {directorGuidance ? (
          <section
            aria-label={t('helper.directorCenterAria')}
            data-testid="director-guidance-center"
            className="space-y-3"
          >
            {directorGuidance.primaryMove ? (
              <div
                data-testid="director-primary-move-card"
                data-trigger-id={directorGuidance.primaryMove.id}
                className="rounded-xl border border-white/[0.12] bg-[#111215] p-3.5 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#8a8f98]">
                      {t('helper.primaryMoveKicker')}
                    </span>
                    <span
                      data-testid="director-primary-tone-badge"
                      className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-semibold ${
                        DIRECTOR_TONE_CHIP_STYLES[directorGuidance.primaryMove.tone]
                      }`}
                    >
                      {directorGuidance.primaryMove.categoryLabel}
                    </span>
                  </div>
                  <span className="font-mono text-[10.5px] text-[#8a8f98] tabular-nums shrink-0">
                    {t('helper.estMinutes', { min: directorGuidance.primaryMove.estimatedMinutes })}
                  </span>
                </div>

                <div
                  data-testid="director-primary-move-title"
                  className="text-[13.5px] font-semibold text-[#f7f8f8] leading-snug line-clamp-2"
                >
                  {directorGuidance.primaryMove.title}
                </div>

                <p
                  data-testid="director-primary-why"
                  className="text-[12px] text-[#d0d6e0] leading-relaxed"
                >
                  {directorGuidance.primaryMove.whyThisWorks}
                </p>

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    data-testid="director-primary-cta-btn"
                    onClick={() => {
                      const move = directorGuidance.primaryMove;
                      if (!move) return;
                      onDismissSurface();
                      onExecuteDirectorMove?.(move);
                    }}
                    className={`inline-flex items-center justify-center gap-1.5 ${
                      mobileLayout ? 'min-h-[44px] px-3.5' : 'min-h-[36px] px-3'
                    } rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap`}
                  >
                    <span>{directorGuidance.primaryMove.ctaLabel}</span>
                  </button>

                  {onDiscussDirectorMove && (
                    <button
                      type="button"
                      data-testid="director-primary-strategist-btn"
                      onClick={() => {
                        const move = directorGuidance.primaryMove;
                        if (!move) return;
                        onDismissSurface();
                        onDiscussDirectorMove(move);
                      }}
                      className={`inline-flex items-center justify-center gap-1.5 ${
                        mobileLayout ? 'min-h-[44px] px-3' : 'min-h-[36px] px-2.5'
                      } rounded-lg border border-violet-400/30 bg-violet-500/10 hover:bg-violet-500/20 text-violet-300 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap`}
                    >
                      <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{t('helper.discussWithStrategist')}</span>
                    </button>
                  )}
                </div>

                {(onSnoozeDirectorMove || onDismissDirectorMove) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.07]">
                    <span className="font-mono text-[10px] text-[#8a8f98]">
                      {directorGuidance.verbosityMode === 'mastered_shorthand'
                        ? t('helper.verbosityShorthand')
                        : directorGuidance.verbosityMode === 'developing_fading'
                          ? t('helper.verbosityFading')
                          : t('helper.verbosityFull')}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {onSnoozeDirectorMove && (
                        <button
                          type="button"
                          data-testid="director-primary-snooze-btn"
                          onClick={() => {
                            if (directorGuidance.primaryMove) {
                              onSnoozeDirectorMove(directorGuidance.primaryMove.id);
                            }
                          }}
                          className={`inline-flex items-center justify-center ${
                            mobileLayout ? 'min-h-[44px] px-3' : 'min-h-[28px] px-2'
                          } rounded-md border border-white/[0.09] bg-[#191a1f] hover:border-white/[0.18] text-[11px] font-medium text-[#d0d6e0] hover:text-[#f7f8f8] transition-colors cursor-pointer whitespace-nowrap`}
                        >
                          {t('helper.snooze24h')}
                        </button>
                      )}
                      {onDismissDirectorMove && (
                        <button
                          type="button"
                          data-testid="director-primary-dismiss-btn"
                          onClick={() => {
                            if (directorGuidance.primaryMove) {
                              onDismissDirectorMove(directorGuidance.primaryMove.id);
                            }
                          }}
                          className={`inline-flex items-center justify-center ${
                            mobileLayout ? 'min-h-[44px] px-3' : 'min-h-[28px] px-2'
                          } rounded-md border border-white/[0.09] bg-transparent hover:bg-white/[0.05] text-[11px] font-medium text-[#8a8f98] hover:text-[#f7f8f8] transition-colors cursor-pointer whitespace-nowrap`}
                        >
                          {t('helper.dismiss')}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div
                data-testid="director-caught-up-state"
                className="rounded-xl border border-white/[0.09] bg-[#111215] px-3.5 py-3 space-y-2"
              >
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-[#22c55e] shrink-0" aria-hidden="true" />
                  <span className="text-[12.5px] font-semibold text-[#f7f8f8]">
                    {t('helper.caughtUpTitle')}
                  </span>
                </div>
                <p className="text-[12px] text-[#8a8f98] leading-snug">
                  {t('helper.caughtUpDesc')}
                </p>
                {(onOpenExplore || onOpenCreate) && (
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {onOpenExplore && (
                      <button
                        type="button"
                        onClick={() => {
                          onDismissSurface();
                          onOpenExplore();
                        }}
                        className={`inline-flex items-center justify-center ${
                          mobileLayout ? 'min-h-[44px] px-3' : 'min-h-[32px] px-2.5'
                        } rounded-lg border border-white/[0.12] bg-[#191a1f] hover:border-white/[0.22] text-xs font-medium text-[#f7f8f8] transition-colors cursor-pointer`}
                      >
                        {t('helper.browseExplore')}
                      </button>
                    )}
                    {onOpenCreate && (
                      <button
                        type="button"
                        onClick={() => {
                          onDismissSurface();
                          onOpenCreate();
                        }}
                        className={`inline-flex items-center justify-center ${
                          mobileLayout ? 'min-h-[44px] px-3' : 'min-h-[32px] px-2.5'
                        } rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-xs font-semibold text-[#08090a] transition-colors cursor-pointer`}
                      >
                        {t('helper.startNewProject')}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Secondary Signals (Max 3) */}
            {directorGuidance.secondaryMoves.length > 0 && (
              <div className="space-y-1.5">
                <span className="block text-[10px] font-bold uppercase tracking-[0.12em] text-[#8a8f98]">
                  {t('helper.secondarySignals')}
                </span>
                <div className="space-y-1.5">
                  {directorGuidance.secondaryMoves.map((move) => (
                    <div
                      key={move.id}
                      data-testid="director-secondary-move-row"
                      data-trigger-id={move.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.09] bg-[#111215] px-3 py-2"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center px-1.5 py-0.2 rounded border text-[9.5px] font-semibold shrink-0 ${
                              DIRECTOR_TONE_CHIP_STYLES[move.tone]
                            }`}
                          >
                            {move.categoryLabel}
                          </span>
                          <span className="font-mono text-[10px] text-[#8a8f98] tabular-nums shrink-0">
                            {t('helper.estMinutesShort', { min: move.estimatedMinutes })}
                          </span>
                        </div>
                        <div className="text-[12px] font-medium text-[#f7f8f8] line-clamp-2">
                          {move.title}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          data-testid={`director-secondary-cta-${move.id}`}
                          onClick={() => {
                            onDismissSurface();
                            onExecuteDirectorMove?.(move);
                          }}
                          className={`inline-flex items-center justify-center ${
                            mobileLayout ? 'min-h-[44px] px-2.5' : 'min-h-[30px] px-2.5'
                          } rounded-lg bg-[#191a1f] hover:bg-white/[0.1] border border-white/[0.12] text-[11px] font-semibold text-[#f7f8f8] transition-colors cursor-pointer whitespace-nowrap`}
                        >
                          {move.ctaLabel}
                        </button>
                        {onDismissDirectorMove && (
                          <button
                            type="button"
                            aria-label={t('helper.dismissCategoryAria', { category: move.categoryLabel })}
                            data-testid={`director-secondary-dismiss-${move.id}`}
                            onClick={() => onDismissDirectorMove(move.id)}
                            className={`inline-flex items-center justify-center ${
                              mobileLayout ? 'min-h-[44px] min-w-[44px]' : 'h-7 w-7'
                            } rounded-lg text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-white/[0.06] transition-colors cursor-pointer`}
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Metric-Mismatch Diagnostic Pill */}
            {directorGuidance.metricMismatchInsights.length > 0 && (
              <div
                data-testid="director-metric-mismatch-pill"
                className="rounded-xl border border-sky-400/25 bg-[#191a1f] px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <span className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-sky-300 font-semibold">
                    {directorGuidance.metricMismatchInsights[0].categoryLabel}
                  </span>
                  <p className="text-[11.5px] text-[#d0d6e0] leading-snug">
                    {directorGuidance.metricMismatchInsights[0].shortDiagnosis}
                  </p>
                </div>
                {onDiscussMetricMismatch && (
                  <button
                    type="button"
                    data-testid="director-metric-mismatch-ask-btn"
                    onClick={() => {
                      onDismissSurface();
                      onDiscussMetricMismatch(directorGuidance.metricMismatchInsights[0]);
                    }}
                    className={`shrink-0 inline-flex items-center justify-center ${
                      mobileLayout ? 'min-h-[44px] px-3' : 'min-h-[30px] px-2.5'
                    } rounded-lg border border-violet-400/30 bg-violet-500/10 hover:bg-violet-500/20 text-[11px] font-semibold text-violet-300 transition-colors cursor-pointer whitespace-nowrap`}
                  >
                    {t('helper.askStrategistWhy')}
                  </button>
                )}
              </div>
            )}
          </section>
        ) : brief.nextBestMoves.length > 0 ? (
          <section aria-label={t('helper.nextBestMove')} className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#94A3B8]">
                {t('helper.nextBestMove')}
              </span>
              {brief.readyScriptsCount > 0 && (
                <span className="font-mono text-[10px] text-[#38bdf8]">
                  {t('helper.readyToFilmCount', { count: brief.readyScriptsCount })}
                </span>
              )}
            </div>
            <div className="space-y-2">
              {brief.nextBestMoves.map((move) => (
                <div
                  key={move.id}
                  className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.03] border border-white/[0.09] hover:border-white/[0.18] px-3.5 py-2.5 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] font-medium text-[#f7f8f8] line-clamp-2">
                      {stripMarkdownForPreview(move.title)}
                    </div>
                    <div className="text-[11px] text-[#8a8f98] line-clamp-2 mt-0.5">
                      {stripMarkdownForPreview(move.detail)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onDismissSurface();
                      onTriggerMove(move);
                    }}
                    className={`shrink-0 inline-flex items-center gap-1 ${
                      mobileLayout ? 'min-h-[44px] px-3' : 'px-2.5 py-1.5'
                    } rounded-lg bg-[#191a1f] hover:bg-white/[0.1] border border-white/[0.12] text-[11px] font-semibold text-[#f7f8f8] transition-colors cursor-pointer`}
                  >
                    <span>{move.ctaLabel}</span>
                  </button>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {/* 3. Today's Reminders & Schedule */}
        <section aria-label={t('helper.todaysRemindersAria')} className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#94A3B8]">
              {t('helper.todaysRemindersTitle')}
            </span>
            <button
              type="button"
              onClick={() => {
                onDismissSurface();
                onOpenQuickNote();
              }}
              className={`inline-flex items-center gap-1 ${
                mobileLayout ? 'min-h-[36px] px-2' : ''
              } text-[11px] font-medium text-[#94A3B8] hover:text-[#F8FAFC] transition-colors cursor-pointer`}
            >
              <Plus className="w-3 h-3 text-[#38bdf8]" />
              <span>{t('helper.quickNote')}</span>
            </button>
          </div>

          {!hasTodayItems ? (
            <div className="rounded-xl bg-white/[0.025] border border-white/[0.06] px-3.5 py-3 flex items-center justify-between gap-3">
              <p className="text-[12px] text-[#8a8f98]">
                {t('helper.allClearToday')}
              </p>
              <button
                type="button"
                onClick={() => {
                  onDismissSurface();
                  onOpenCalendarDate(brief.todayKey);
                }}
                className="shrink-0 text-[11px] font-medium text-[#38bdf8] hover:text-[#7dd3fc] transition-colors cursor-pointer"
              >
                {t('helper.planToday')}
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {brief.carriedOverTasks.map((task) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  carriedOver
                  onToggle={() => onToggleCalendarTask(task.id, !task.completed)}
                  onMoveToToday={() => onMoveTaskToToday(task.id, brief.todayKey)}
                />
              ))}

              {brief.todayTasks.map((task) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  onToggle={() => onToggleCalendarTask(task.id, !task.completed)}
                />
              ))}

              {visibleDueNotes.map((note) => {
                const cleanTitle = stripMarkdownForPreview(note.title);
                const cleanContent = stripMarkdownForPreview(note.content);
                return (
                  <div
                    key={note.id}
                    data-testid={`helper-due-reminder-${note.id}`}
                    className="rounded-xl bg-[#f43f5e]/[0.07] border border-[#f43f5e]/25 px-3 py-2.5 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <Clock className="w-3 h-3 text-[#fb7185] shrink-0" />
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#fb7185]">
                            {t('helper.reminderLabel', {
                              time: formatReminderTime(note.remindAt, language, t('helper.dueNow')),
                            })}
                          </span>
                        </div>
                        <div className="text-[12.5px] font-medium text-[#F8FAFC] line-clamp-2 mt-0.5">
                          {cleanTitle || cleanContent.slice(0, 64) || t('helper.quickNote')}
                        </div>
                        {cleanTitle && cleanContent && (
                          <p className="text-[11px] text-[#94A3B8] line-clamp-1 mt-0.5">
                            {cleanContent}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onMarkReminderDone(note.id)}
                        className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/25 text-[11px] font-medium text-emerald-300 transition-colors cursor-pointer"
                      >
                        <Check className="w-3 h-3" />
                        <span>{t('helper.markDoneBtn')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onSnoozeReminder(note.id, '1h')}
                        className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 rounded-md bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[11px] font-medium text-[#CBD5E1] transition-colors cursor-pointer"
                      >
                        <span>{t('helper.snooze1hBtn')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onSnoozeReminder(note.id, 'tomorrow_9am')}
                        className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 rounded-md bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[11px] font-medium text-[#CBD5E1] transition-colors cursor-pointer"
                      >
                        <span>{t('helper.tomorrowBtn')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onDismissSurface();
                          onSendReminderToBrainstorm(note);
                        }}
                        className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 rounded-md bg-[#8b5cf6]/12 hover:bg-[#8b5cf6]/20 border border-[#8b5cf6]/30 text-[11px] font-medium text-[#a78bfa] transition-colors cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>{t('helper.buildInBrainstorm')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onDismissSurface();
                          onSendReminderToCarousel(note);
                        }}
                        className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 rounded-md bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[11px] font-medium text-[#CBD5E1] transition-colors cursor-pointer"
                      >
                        <Layers className="w-3 h-3" />
                        <span>{t('helper.sendToCarousels')}</span>
                      </button>
                    </div>
                  </div>
                );
              })}

              {extraDueCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onDismissSurface();
                    onOpenNotes();
                  }}
                  className="w-full text-center min-h-[40px] py-1.5 rounded-lg bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.07] text-[11.5px] font-medium text-[#38bdf8] transition-colors cursor-pointer"
                >
                  {t('helper.moreDueInNotes', { count: extraDueCount })}
                </button>
              )}
            </div>
          )}
        </section>

        {/* 4. Tomorrow's Heads-Up */}
        <section
          aria-label={t('helper.tomorrowsHeadsUp')}
          className="space-y-2 pt-2 border-t border-white/[0.07]"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#94A3B8]">
              {t('helper.tomorrowsHeadsUp')}
            </span>
            <button
              type="button"
              onClick={() => {
                onDismissSurface();
                onOpenCalendarDate(brief.tomorrowKey);
              }}
              className="inline-flex items-center gap-1 min-h-[36px] text-[11px] font-medium text-[#94A3B8] hover:text-[#F8FAFC] transition-colors cursor-pointer"
            >
              <Calendar className="w-3 h-3 text-[#38bdf8]" />
              <span>{t('helper.openTimeline')}</span>
            </button>
          </div>

          {brief.tomorrowTasks.length === 0 ? (
            <div className="rounded-xl bg-white/[0.025] border border-white/[0.06] px-3.5 py-2.5 flex items-center justify-between gap-3">
              <span className="text-[12px] text-[#94A3B8]">
                {t('helper.nothingScheduledTomorrow')}
              </span>
              <button
                type="button"
                data-testid="helper-schedule-tomorrow-btn"
                onClick={() => {
                  onDismissSurface();
                  onOpenCalendarDate(brief.tomorrowKey);
                }}
                className="shrink-0 inline-flex items-center gap-1 min-h-[36px] px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.1] text-[11px] font-semibold text-[#F8FAFC] transition-colors cursor-pointer"
              >
                <span>{t('helper.scheduleTomorrow')}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-1.5">
              {brief.tomorrowTasks.slice(0, 4).map((task) => {
                const cat = task.category || 'task';
                return (
                  <div
                    key={task.id}
                    className="flex items-center justify-between gap-2.5 rounded-lg bg-white/[0.025] border border-white/[0.06] px-3 py-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`shrink-0 px-1.5 py-0.5 rounded border text-[10px] font-semibold ${CATEGORY_STYLES[cat]}`}
                      >
                        {t(`helper.categories.${cat}`)}
                      </span>
                      <span
                        className={`text-[12px] truncate ${
                          task.completed
                            ? 'line-through text-[#64748B] opacity-65'
                            : 'text-[#E2E8F0]'
                        }`}
                      >
                        {stripMarkdownForPreview(task.title)}
                      </span>
                    </div>
                  </div>
                );
              })}
              {brief.tomorrowTasks.length > 4 && (
                <button
                  type="button"
                  onClick={() => {
                    onDismissSurface();
                    onOpenCalendarDate(brief.tomorrowKey);
                  }}
                  className="text-[11px] font-medium text-[#8a8f98] hover:text-[#38bdf8] transition-colors cursor-pointer pl-1"
                >
                  {t('helper.moreOnTomorrowTimeline', { count: brief.tomorrowTasks.length - 4 })}
                </button>
              )}
            </div>
          )}
        </section>
      </div>
    </>
  );
};

export const PersonalHelperPill: React.FC<PersonalHelperPillProps> = (props) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();
  const { brief, directorGuidance, onDirectorMovesViewed, onRenameHelper, compact = false } = props;
  const [open, setOpen] = useState(false);
  const [isRenaming, setIsRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState(brief.helperName);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const viewedPrimaryIdWhileOpenRef = useRef<DirectorTriggerId | null>(null);
  const openedAtMsRef = useRef<number>(0);
  const actedWhileOpenRef = useRef<boolean>(false);

  useEffect(() => {
    if (open) {
      if (openedAtMsRef.current === 0) {
        openedAtMsRef.current = Date.now();
        actedWhileOpenRef.current = false;
      }
      if (directorGuidance?.primaryMove) {
        viewedPrimaryIdWhileOpenRef.current = directorGuidance.primaryMove.id;
      }
    } else if (!open && openedAtMsRef.current > 0) {
      const dwellMs = Date.now() - openedAtMsRef.current;
      const ignoredPrimaryId = viewedPrimaryIdWhileOpenRef.current;
      const didAct = actedWhileOpenRef.current;
      openedAtMsRef.current = 0;
      viewedPrimaryIdWhileOpenRef.current = null;
      actedWhileOpenRef.current = false;
      if (!didAct && dwellMs >= 1500 && ignoredPrimaryId) {
        onDirectorMovesViewed?.([ignoredPrimaryId]);
      }
    }
  }, [open, directorGuidance?.primaryMove?.id, onDirectorMovesViewed]);

  useEffect(() => {
    if (!isRenaming) {
      setNameDraft(brief.helperName);
    }
  }, [brief.helperName, isRenaming]);

  useEffect(() => {
    if (isRenaming) {
      window.requestAnimationFrame(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      });
    }
  }, [isRenaming]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (!containerRef.current) return;
      if (!containerRef.current.contains(event.target as Node)) {
        setOpen(false);
        setIsRenaming(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (isRenaming) {
        event.stopPropagation();
        setIsRenaming(false);
        setNameDraft(brief.helperName);
        return;
      }
      setOpen(false);
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, isRenaming, brief.helperName]);

  const commitRename = () => {
    const clean = sanitizePersonalHelperName(nameDraft);
    onRenameHelper(clean);
    setNameDraft(clean);
    setIsRenaming(false);
  };

  const cancelRename = () => {
    setNameDraft(brief.helperName);
    setIsRenaming(false);
  };

  const isDefaultHelperName = brief.helperName === 'AI Helper';
  const compactDisplayName = isDefaultHelperName
    ? t('helper.todaysPlan')
    : brief.helperName;
  const effectiveBadgeCount = directorGuidance
    ? directorGuidance.activeBadgeCount
    : brief.badgeCount;
  const badgeTone: DirectorMoveTone = directorGuidance?.primaryMove?.tone || 'planning';

  return (
    <div
      ref={containerRef}
      className="hidden md:flex relative items-center justify-center pointer-events-auto"
    >
      {/* Top-bar Trigger Pill (compact icon + count badge at lg 1024-1279px; full localized label at xl >=1280px) */}
      <button
        type="button"
        data-testid="desktop-personal-helper-pill"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={t('helper.dailyBriefCueAria', {
          name: compactDisplayName,
          cue: brief.headlineCue,
        })}
        title={compactDisplayName}
        onClick={() => {
          setOpen((prev) => !prev);
          if (open) setIsRenaming(false);
        }}
        className={`inline-flex items-center gap-1 xl:gap-1.5 rounded-full ${
          compact ? 'h-9 xl:h-10 px-2 xl:px-3' : 'px-3.5 py-1.5'
        } bg-[#111215]/90 backdrop-blur-xl border ${
          open ? 'border-white/[0.22]' : 'border-white/[0.10] hover:border-white/[0.20]'
        } transition-colors duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8b5cf6]/70`}
      >
        <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
          {brief.hasUrgentPulse && (
            <span className="absolute inline-flex h-full w-full rounded-full bg-[#8b5cf6]/60 animate-ping motion-reduce:hidden" />
          )}
          <span className="relative inline-flex h-2 w-2 rounded-full bg-[#8b5cf6]" />
        </span>

        {compact && (
          <Sparkles className="w-3.5 h-3.5 text-[#d0d6e0] shrink-0 xl:hidden" aria-hidden="true" />
        )}

        <span
          data-testid="desktop-personal-helper-name"
          className={`${
            compact ? 'hidden xl:inline' : 'inline'
          } text-[12px] font-semibold tracking-tight text-[#F8FAFC] whitespace-nowrap`}
        >
          {compact ? compactDisplayName : brief.helperName}
        </span>

        {!compact && (
          <>
            <span className="text-[11px] text-white/30" aria-hidden="true">
              ·
            </span>

            <span
              data-testid="desktop-personal-helper-cue"
              className="text-[12px] font-normal text-[#CBD5E1] max-w-[240px] lg:max-w-[340px] truncate"
            >
              {stripMarkdownForPreview(brief.headlineCue)}
            </span>
          </>
        )}

        {effectiveBadgeCount > 0 && (
          <span
            data-testid="director-guidance-badge"
            className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full border font-mono text-[10px] font-semibold tabular-nums shrink-0 ${
              DIRECTOR_BADGE_PILL_STYLES[badgeTone]
            }`}
          >
            {effectiveBadgeCount}
          </span>
        )}

        <ChevronDown
          className={`w-3.5 h-3.5 text-[#8a8f98] shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180 text-[#f7f8f8]' : ''
          }`}
        />
      </button>

      {/* Focused Daily Brief Popover */}
      {open && (
        <div
          role="dialog"
          aria-label={t('helper.dailyBriefAria', { name: brief.helperName })}
          data-testid="desktop-personal-helper-popover"
          className={`absolute ${
            compact ? 'right-0' : 'left-1/2 -translate-x-1/2'
          } top-[calc(100%+10px)] z-[65] w-[460px] max-w-[calc(100vw-32px)] max-h-[min(76vh,620px)] overflow-y-auto rounded-2xl bg-[#111419]/95 backdrop-blur-2xl border border-white/[0.12] shadow-[0_24px_64px_rgba(0,0,0,0.72)] text-left`}
        >
          <PersonalHelperBriefBody
            {...props}
            onExecuteDirectorMove={(move) => {
              actedWhileOpenRef.current = true;
              props.onExecuteDirectorMove?.(move);
            }}
            onDiscussDirectorMove={(move) => {
              actedWhileOpenRef.current = true;
              props.onDiscussDirectorMove?.(move);
            }}
            onSnoozeDirectorMove={(id) => {
              actedWhileOpenRef.current = true;
              props.onSnoozeDirectorMove?.(id);
            }}
            onDismissDirectorMove={(id) => {
              actedWhileOpenRef.current = true;
              props.onDismissDirectorMove?.(id);
            }}
            onDismissSurface={() => {
              setOpen(false);
              setIsRenaming(false);
            }}
            isRenaming={isRenaming}
            setIsRenaming={setIsRenaming}
            nameDraft={nameDraft}
            setNameDraft={setNameDraft}
            renameInputRef={renameInputRef}
            commitRename={commitRename}
            cancelRename={cancelRename}
          />
        </div>
      )}
    </div>
  );
};

export interface PersonalHelperMobileSheetProps extends PersonalHelperPillProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Full-parity Mobile OS Daily Brief slide-up sheet reusing the exact same
 * PersonalHelperBriefBody, actions, tasks, reminders, and rename flow as desktop.
 */
export const PersonalHelperMobileSheet: React.FC<PersonalHelperMobileSheetProps> = ({
  open,
  onClose,
  ...props
}) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();
  const { brief, directorGuidance, onDirectorMovesViewed, onRenameHelper, onAskHelper } = props;
  const [isRenaming, setIsRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState(brief.helperName);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const viewedPrimaryIdWhileOpenRef = useRef<DirectorTriggerId | null>(null);
  const openedAtMsRef = useRef<number>(0);
  const actedWhileOpenRef = useRef<boolean>(false);

  useEffect(() => {
    if (open) {
      if (openedAtMsRef.current === 0) {
        openedAtMsRef.current = Date.now();
        actedWhileOpenRef.current = false;
      }
      if (directorGuidance?.primaryMove) {
        viewedPrimaryIdWhileOpenRef.current = directorGuidance.primaryMove.id;
      }
    } else if (!open && openedAtMsRef.current > 0) {
      const dwellMs = Date.now() - openedAtMsRef.current;
      const ignoredPrimaryId = viewedPrimaryIdWhileOpenRef.current;
      const didAct = actedWhileOpenRef.current;
      openedAtMsRef.current = 0;
      viewedPrimaryIdWhileOpenRef.current = null;
      actedWhileOpenRef.current = false;
      if (!didAct && dwellMs >= 1500 && ignoredPrimaryId) {
        onDirectorMovesViewed?.([ignoredPrimaryId]);
      }
    }
  }, [open, directorGuidance?.primaryMove?.id, onDirectorMovesViewed]);

  useEffect(() => {
    if (!open) {
      setIsRenaming(false);
      setNameDraft(brief.helperName);
    }
  }, [open, brief.helperName]);

  useEffect(() => {
    if (isRenaming) {
      window.requestAnimationFrame(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      });
    }
  }, [isRenaming]);

  const commitRename = () => {
    const clean = sanitizePersonalHelperName(nameDraft);
    onRenameHelper(clean);
    setNameDraft(clean);
    setIsRenaming(false);
  };

  const cancelRename = () => {
    setNameDraft(brief.helperName);
    setIsRenaming(false);
  };

  const dismiss = () => {
    setIsRenaming(false);
    onClose();
  };

  return (
    <MobileSheet
      open={open}
      onClose={dismiss}
      overlayId="mobile-personal-helper-sheet"
      testId="mobile-personal-helper-sheet"
      ariaLabel={t('helper.dailyBriefAria', { name: brief.helperName })}
      heightMode="tall"
      headerContent={
        <PersonalHelperHeaderRow
          brief={brief}
          isRenaming={isRenaming}
          setIsRenaming={setIsRenaming}
          nameDraft={nameDraft}
          setNameDraft={setNameDraft}
          renameInputRef={renameInputRef}
          commitRename={commitRename}
          cancelRename={cancelRename}
          onAsk={() => {
            dismiss();
            onAskHelper(brief);
          }}
          onCloseMobile={dismiss}
          mobileLayout
        />
      }
    >
      <PersonalHelperBriefBody
        {...props}
        onExecuteDirectorMove={(move) => {
          actedWhileOpenRef.current = true;
          props.onExecuteDirectorMove?.(move);
        }}
        onDiscussDirectorMove={(move) => {
          actedWhileOpenRef.current = true;
          props.onDiscussDirectorMove?.(move);
        }}
        onSnoozeDirectorMove={(id) => {
          actedWhileOpenRef.current = true;
          props.onSnoozeDirectorMove?.(id);
        }}
        onDismissDirectorMove={(id) => {
          actedWhileOpenRef.current = true;
          props.onDismissDirectorMove?.(id);
        }}
        hideHeader
        mobileLayout
        onDismissSurface={dismiss}
        isRenaming={isRenaming}
        setIsRenaming={setIsRenaming}
        nameDraft={nameDraft}
        setNameDraft={setNameDraft}
        renameInputRef={renameInputRef}
        commitRename={commitRename}
        cancelRename={cancelRename}
      />
    </MobileSheet>
  );
};

interface TaskRowProps {
  task: CalendarPlanItem;
  carriedOver?: boolean;
  onToggle: () => void;
  onMoveToToday?: () => void;
}

const TaskRow: React.FC<TaskRowProps> = ({
  task,
  carriedOver = false,
  onToggle,
  onMoveToToday,
}) => {
  const { t } = useLanguage();
  const cat = task.category || 'task';
  const cleanTitle = stripMarkdownForPreview(task.title);
  return (
    <div
      className={`flex items-center justify-between gap-2.5 rounded-xl bg-white/[0.03] border border-white/[0.07] px-3 py-2 transition-opacity ${
        task.completed ? 'opacity-65' : ''
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <button
          type="button"
          onClick={onToggle}
          aria-label={
            task.completed
              ? t('helper.markIncompleteAria', { title: cleanTitle })
              : t('helper.completeTaskAria', { title: cleanTitle })
          }
          className="shrink-0 text-[#8a8f98] hover:text-[#22c55e] transition-colors cursor-pointer"
        >
          {task.completed ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          ) : (
            <Circle className="w-4 h-4" />
          )}
        </button>
        <div className="min-w-0 flex-1">
          <div
            className={`text-[12.5px] line-clamp-2 ${
              task.completed ? 'line-through text-[#64748B]' : 'text-[#F8FAFC]'
            }`}
          >
            {cleanTitle}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
            <span
              className={`px-1.5 py-0.2 rounded border text-[9.5px] font-semibold ${CATEGORY_STYLES[cat]}`}
            >
              {t(`helper.categories.${cat}`)}
            </span>
            {carriedOver && (
              <span className="px-1.5 py-0.2 rounded border border-[#f43f5e]/30 bg-[#f43f5e]/12 text-[9.5px] font-semibold text-[#fb7185]">
                {t('helper.carriedOver')}
              </span>
            )}
          </div>
        </div>
      </div>

      {carriedOver && onMoveToToday && (
        <button
          type="button"
          onClick={onMoveToToday}
          className="shrink-0 px-2 py-1 rounded-md bg-[#191a1f] hover:bg-white/[0.1] border border-white/[0.10] hover:border-white/[0.22] text-[10.5px] font-medium text-[#d0d6e0] hover:text-[#f7f8f8] transition-colors cursor-pointer"
        >
          {t('helper.moveToToday')}
        </button>
      )}
    </div>
  );
};
