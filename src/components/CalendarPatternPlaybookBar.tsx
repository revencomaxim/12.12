import React, { useMemo, useState } from 'react';
import {
  BookmarkPlus,
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Layers,
  Repeat,
  StickyNote,
  Trash2,
} from 'lucide-react';
import type { CalendarPlanItem, IdeaNote, ScriptBlueprint } from '../types/script';
import {
  addDaysToDateKey,
  CALENDAR_CATEGORY_META,
  formatDisplayDate,
} from '../utils/plannerUtils';
import { stripMarkdownPlainText } from '../utils/markdownDisplay';
import {
  BUILT_IN_CALENDAR_PATTERNS,
  buildNoteProductionSprintTasks,
  computeCalendarCadenceInsights,
  createCustomCalendarPatternFromTasks,
  instantiateCalendarPattern,
  type CalendarCadencePattern,
  type InstantiatedCalendarTaskPayload,
} from '../utils/notesCalendarTemplates';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface CalendarPatternPlaybookBarProps {
  selectedDateKey: string;
  todayKey: string;
  viewYear: number;
  viewMonth: number;
  calendarTasks: CalendarPlanItem[];
  notes: IdeaNote[];
  scripts: ScriptBlueprint[];
  customPatterns: CalendarCadencePattern[];
  onSaveCustomPattern: (pattern: CalendarCadencePattern) => void;
  onDeleteCustomPattern: (patternId: string) => void;
  onApplyTaskBatch: (payloads: InstantiatedCalendarTaskPayload[], summaryLabel: string) => void;
  onOpenNotesTab: () => void;
}

type PlaybookTab = 'patterns' | 'queue' | 'save';

export const CalendarPatternPlaybookBar: React.FC<CalendarPatternPlaybookBarProps> = ({
  selectedDateKey,
  todayKey,
  viewYear,
  viewMonth,
  calendarTasks,
  notes,
  scripts,
  customPatterns,
  onSaveCustomPattern,
  onDeleteCustomPattern,
  onApplyTaskBatch,
  onOpenNotesTab,
}) => {
  useRequireNamespace('explore');
  const { t, language } = useLanguage();
  const [expanded, setExpanded] = useState(true);
  const [activeTab, setActiveTab] = useState<PlaybookTab>('patterns');
  const [selectedPatternId, setSelectedPatternId] = useState<string>(
    BUILT_IN_CALENDAR_PATTERNS[0].id
  );
  const [savePatternName, setSavePatternName] = useState('');
  const [saveSpanDays, setSaveSpanDays] = useState<1 | 7>(7);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);

  const allPatterns = useMemo(
    () => [...customPatterns, ...BUILT_IN_CALENDAR_PATTERNS],
    [customPatterns]
  );

  const activePattern = useMemo(
    () => allPatterns.find((p) => p.id === selectedPatternId) ?? allPatterns[0],
    [allPatterns, selectedPatternId]
  );

  const insights = useMemo(
    () =>
      computeCalendarCadenceInsights({
        calendarTasks,
        notes,
        scripts,
        viewYear,
        viewMonth,
        todayKey,
        uiLanguage: language,
      }),
    [calendarTasks, notes, scripts, viewYear, viewMonth, todayKey, language]
  );

  const previewTasks = useMemo(
    () =>
      activePattern
        ? instantiateCalendarPattern(activePattern, selectedDateKey, calendarTasks)
        : [],
    [activePattern, selectedDateKey, calendarTasks]
  );

  const handleApplyActivePattern = () => {
    if (!activePattern) return;
    const displayDate = formatDisplayDate(selectedDateKey, todayKey, language);
    if (previewTasks.length === 0) {
      setFeedbackMessage(
        t('explore:calendarPlaybook.alreadyScheduled', { name: activePattern.name, date: displayDate })
      );
      return;
    }
    onApplyTaskBatch(previewTasks, activePattern.name);
    setFeedbackMessage(
      t('explore:calendarPlaybook.appliedPattern', {
        name: activePattern.name,
        count: previewTasks.length,
        date: displayDate,
      })
    );
  };

  const handleSaveCurrentAsPattern = (e: React.FormEvent) => {
    e.preventDefault();
    const displayDate = formatDisplayDate(selectedDateKey, todayKey, language);
    const created = createCustomCalendarPatternFromTasks({
      name: savePatternName,
      anchorDateKey: selectedDateKey,
      tasks: calendarTasks,
      spanDays: saveSpanDays,
    });
    if (!created) {
      setFeedbackMessage(
        saveSpanDays === 1
          ? t('explore:calendarPlaybook.addTaskBeforeSave', { date: displayDate })
          : t('explore:calendarPlaybook.noTasksIn7Days', { date: displayDate })
      );
      return;
    }
    onSaveCustomPattern(created);
    setSelectedPatternId(created.id);
    setSavePatternName('');
    setActiveTab('patterns');
    setFeedbackMessage(
      t('explore:calendarPlaybook.savedPattern', { name: created.name, cadence: created.cadenceLabel })
    );
  };

  const handleSlotNoteSingle = (note: IdeaNote) => {
    const cleanTitle = stripMarkdownPlainText(note.title) || note.title || t('explore:calendarPlaybook.scheduledNote');
    onApplyTaskBatch(
      [
        {
          dateKey: selectedDateKey,
          title: cleanTitle.slice(0, 180),
          ...(note.content && note.content.trim() !== cleanTitle
            ? { notes: note.content.trim().slice(0, 600) }
            : {}),
          category: note.category === 'b-roll' ? 'film' : note.category === 'gear-edit' ? 'edit' : 'script',
          priority: note.priority || 'normal',
          linkedNoteId: note.id,
        },
      ],
      cleanTitle
    );
    setFeedbackMessage(
      t('explore:calendarPlaybook.slottedNote', {
        title: cleanTitle,
        date: formatDisplayDate(selectedDateKey, todayKey, language),
      })
    );
  };

  const handleSlotNoteSprint = (note: IdeaNote) => {
    const sprintPayloads = buildNoteProductionSprintTasks(note, selectedDateKey);
    const cleanTitle = stripMarkdownPlainText(note.title) || note.title || t('explore:calendarPlaybook.ideaSprint');
    onApplyTaskBatch(sprintPayloads, `3-Day Sprint · ${cleanTitle}`);
    setFeedbackMessage(
      t('explore:calendarPlaybook.scheduledSprint', {
        start: selectedDateKey,
        end: addDaysToDateKey(selectedDateKey, 2),
        title: cleanTitle,
      })
    );
  };

  const anchorDisplay = formatDisplayDate(selectedDateKey, todayKey, language);

  return (
    <section
      aria-label={t('explore:calendarPlaybook.reusableCadencePatternsAndQuickNotes')}
      data-testid="calendar-pattern-playbook"
      className="bg-[#111419] border border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-4 min-w-0"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <Repeat className="w-4 h-4 text-[#38bdf8] shrink-0" aria-hidden="true" />
            <h3 className="text-sm sm:text-base font-semibold text-[#F8FAFC]">{t('explore:calendarPlaybook.reusableCadencePatternsQuickNotesQueue')}{' '}</h3>
          </div>
          <p className="text-xs font-mono tabular-nums text-[#8C9AA6] truncate">{t('explore:calendarPlaybook.anchor')}{' '}{anchorDisplay}
            {' · '}{t('explore:calendarPlaybook.monthMix')}{' '}{insights.monthCategoryCounts.script}{' '}{t('explore:calendarPlaybook.script')}{' '}{insights.monthCategoryCounts.film}{' '}{t('explore:calendarPlaybook.film')}{' '}{insights.monthCategoryCounts.edit}{' '}{t('explore:calendarPlaybook.edit')}{' '}{insights.monthCategoryCounts.post}{' '}{t('explore:calendarPlaybook.post')}{' '}{insights.bestCompletionWeekday
              ? t('explore:auto.strongestDay', { v1: insights.bestCompletionWeekday })
              : ''}
          </p>
        </div>

        <button
          type="button"
          data-testid="calendar-playbook-toggle-btn"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex items-center gap-1.5 min-h-[38px] md:min-h-[32px] px-3 py-1.5 rounded-lg bg-[#0A0D12] border border-white/[0.08] hover:border-[#38bdf8]/45 text-xs font-medium text-[#CBD5E1] hover:text-[#F8FAFC] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <span>{expanded ? t('explore:productionCalendar.collapse') : t('explore:auto.openPlaybook')}</span>
          {expanded ? (
            <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
          )}
        </button>
      </div>

      {expanded && (
        <div className="space-y-4 pt-3 border-t border-white/[0.08]">
          {/* Mode Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="tablist"
              aria-label={t('explore:calendarPlaybook.calendarPlaybookMode')}
              className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#0A0D12] border border-white/[0.08] overflow-x-auto scrollbar-none max-w-full"
            >
              {(
                [
                  {
                    id: 'patterns' as const,
                    label: `Cadence Templates (${allPatterns.length})`,
                    icon: Repeat,
                  },
                  {
                    id: 'queue' as const,
                    label: `Unscheduled Notes (${insights.unscheduledPriorityNotes.length})`,
                    icon: StickyNote,
                  },
                  {
                    id: 'save' as const,
                    label: 'Save Current as Pattern',
                    icon: BookmarkPlus,
                  },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`calendar-playbook-tab-${tab.id}`}
                    onClick={() => {
                      setActiveTab(tab.id);
                      setFeedbackMessage(null);
                    }}
                    className={`inline-flex items-center gap-1.5 min-h-[40px] md:min-h-[32px] px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#38bdf8] text-[#0B0D10] font-semibold'
                        : 'text-[#8C9AA6] hover:text-[#F8FAFC]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {feedbackMessage && (
              <div
                role="status"
                data-testid="calendar-playbook-feedback"
                className="inline-flex items-center gap-1.5 text-xs text-[#6EE7B7] font-medium"
              >
                <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{feedbackMessage}</span>
              </div>
            )}
          </div>

          {/* TAB 1: REUSABLE CADENCE PATTERNS */}
          {activeTab === 'patterns' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Pattern Selector List */}
              <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
                {allPatterns.map((pat) => {
                  const isSelected = activePattern?.id === pat.id;
                  return (
                    <div
                      key={pat.id}
                      className={`flex items-stretch rounded-xl border transition-colors ${
                        isSelected
                          ? 'bg-[#38bdf8]/12 border-[#38bdf8]/55'
                          : 'bg-[#0A0D12] border-white/[0.07] hover:border-white/[0.16]'
                      }`}
                    >
                      <button
                        type="button"
                        data-testid={`calendar-pattern-select-${pat.id}`}
                        onClick={() => {
                          setSelectedPatternId(pat.id);
                          setFeedbackMessage(null);
                        }}
                        className="flex-1 min-w-0 px-3 py-2.5 text-left cursor-pointer space-y-0.5 rounded-xl focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#38bdf8]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs sm:text-sm font-semibold text-[#F8FAFC] truncate">
                            {pat.name}
                          </span>
                          <span className="text-[11px] font-mono tabular-nums text-[#38bdf8] shrink-0">
                            {pat.cadenceLabel}
                          </span>
                        </div>
                        <p className="text-xs text-[#8C9AA6] line-clamp-1">{pat.subtitle}</p>
                      </button>
                      {pat.isCustom && (
                        <button
                          type="button"
                          aria-label={t('explore:auto.deleteSavedPattern', { v1: pat.name })}
                          data-testid={`calendar-pattern-delete-${pat.id}`}
                          onClick={() => onDeleteCustomPattern(pat.id)}
                          className="self-center mr-2 w-8 h-8 inline-flex items-center justify-center rounded-lg text-[#71717A] hover:text-[#FCA5A5] hover:bg-white/[0.06] cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Active Pattern Preview + 1-Click Apply */}
              {activePattern && (
                <div className="lg:col-span-7 bg-[#0A0D12] border border-white/[0.08] rounded-xl p-4 space-y-3.5 min-w-0">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <h4 className="text-sm font-semibold text-[#F8FAFC]">
                        {activePattern.name}
                      </h4>
                      <p className="text-xs text-[#8C9AA6]">{activePattern.subtitle}</p>
                    </div>
                    <button
                      type="button"
                      data-testid="calendar-pattern-apply-btn"
                      onClick={handleApplyActivePattern}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[42px] md:min-h-[36px] px-4 py-2 rounded-lg bg-[#38bdf8] hover:bg-[#38bdf8] text-xs font-semibold text-[#0B0D10] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <CalendarPlus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t('explore:calendarPlaybook.apply')}{' '}{previewTasks.length > 0 ? t('explore:auto.steps', { v1: previewTasks.length }) : t('explore:auto.pattern')}{' '}{t('explore:calendarPlaybook.to')}{' '}{selectedDateKey === todayKey ? t('explore:calendar.today') : selectedDateKey}
                      </span>
                    </button>
                  </div>

                  <div className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                    {activePattern.steps.map((step, idx) => {
                      const targetKey = addDaysToDateKey(selectedDateKey, step.dayOffset);
                      const catMeta = CALENDAR_CATEGORY_META[step.category];
                      return (
                        <div
                          key={`${activePattern.id}-step-${idx}`}
                          className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-x-2 text-[11px] font-mono tabular-nums text-[#8C9AA6]">
                              <span className={catMeta.textClass}>{catMeta.label}</span>
                              <span aria-hidden="true">·</span>
                              <span>{t('explore:calendarPlaybook.day')}{step.dayOffset} ({formatDisplayDate(targetKey, todayKey, language)})
                              </span>
                            </div>
                            <p className="text-xs font-medium text-[#E2E8F0] mt-0.5">
                              {step.title}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: UNSCHEDULED QUICK NOTES QUEUE */}
          {activeTab === 'queue' && (
            <div data-testid="calendar-unscheduled-notes-queue" className="space-y-2.5">
              {insights.unscheduledPriorityNotes.length === 0 ? (
                <div className="p-4 rounded-xl border border-dashed border-white/[0.1] bg-[#0A0D12] flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium text-[#E2E8F0]">{t('explore:calendarPlaybook.allActiveQuickNotesAreScheduled')}{' '}</p>
                    <p className="text-xs text-[#8C9AA6]">{t('explore:calendarPlaybook.dropAFreshHookOr3')}{' '}</p>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenNotesTab}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg bg-[#38bdf8] hover:bg-[#38bdf8] text-xs font-semibold text-[#0B0D10] cursor-pointer whitespace-nowrap"
                  >
                    <StickyNote className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('explore:calendarPlaybook.openQuickNotes')}</span>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {insights.unscheduledPriorityNotes.map((note) => {
                    const cleanTitle = stripMarkdownPlainText(note.title) || note.title;
                    return (
                      <div
                        key={note.id}
                        data-testid={`calendar-queue-note-${note.id}`}
                        className="rounded-xl border border-white/[0.08] bg-[#0A0D12] p-3 flex flex-col justify-between gap-2.5 min-w-0"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="text-[11px] font-mono text-[#8C9AA6] truncate">
                            {note.priority === 'important' ? (
                              <span className="text-[#38bdf8] font-semibold">{t('explore:calendarPlaybook.important')}</span>
                            ) : (
                              <span>{t('explore:calendarPlaybook.quickNote')}</span>
                            )}
                            {' · '}
                            <span>{note.category}</span>
                          </div>
                          <p className="text-sm font-medium text-[#F8FAFC] line-clamp-1">
                            {cleanTitle}
                          </p>
                          {note.content && note.content.trim() !== cleanTitle && (
                            <p className="text-xs text-[#8C9AA6] line-clamp-2">
                              {stripMarkdownPlainText(note.content)}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/[0.06]">
                          <button
                            type="button"
                            data-testid={`calendar-queue-slot-day-${note.id}`}
                            onClick={() => handleSlotNoteSingle(note)}
                            className="inline-flex items-center justify-center gap-1.5 min-h-[38px] md:min-h-[30px] px-3 py-1 rounded-lg bg-[#151B22] hover:bg-[#1C242E] border border-white/[0.1] hover:border-[#38bdf8]/50 text-xs font-medium text-[#F1F5F6] cursor-pointer whitespace-nowrap"
                          >
                            <CalendarPlus className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
                            <span>{t('explore:calendarPlaybook.slotOn')}{' '}{selectedDateKey === todayKey ? t('explore:calendar.today') : selectedDateKey}</span>
                          </button>
                          <button
                            type="button"
                            data-testid={`calendar-queue-slot-sprint-${note.id}`}
                            onClick={() => handleSlotNoteSprint(note)}
                            className="inline-flex items-center justify-center gap-1.5 min-h-[38px] md:min-h-[30px] px-3 py-1 rounded-lg bg-[#38bdf8]/15 hover:bg-[#38bdf8]/25 border border-[#38bdf8]/45 text-xs font-semibold text-[#7dd3fc] cursor-pointer whitespace-nowrap"
                          >
                            <Layers className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
                            <span>{t('explore:calendarPlaybook.n3DaySprint')}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: SAVE CURRENT DAY OR 7-DAY WEEK AS CUSTOM PATTERN */}
          {activeTab === 'save' && (
            <form
              onSubmit={handleSaveCurrentAsPattern}
              data-testid="calendar-save-pattern-form"
              className="rounded-xl border border-white/[0.08] bg-[#0A0D12] p-4 space-y-3"
            >
              <div className="space-y-0.5">
                <h4 className="text-sm font-semibold text-[#F8FAFC]">{t('explore:calendarPlaybook.saveYourCalendarStructureAsA')}{' '}</h4>
                <p className="text-xs text-[#8C9AA6]">{t('explore:calendarPlaybook.capturesTasksStartingFrom')}{' '}<span className="font-mono text-[#E2E8F0]">{anchorDisplay}</span>{' '}{t('explore:calendarPlaybook.withRelativeDayOffsetsSoYou')}{' '}</p>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <label htmlFor="custom-calendar-pattern-name" className="sr-only">{t('explore:calendarPlaybook.patternName')}{' '}</label>
                <input
                  id="custom-calendar-pattern-name"
                  type="text"
                  data-testid="calendar-save-pattern-name-input"
                  value={savePatternName}
                  onChange={(e) => setSavePatternName(e.target.value)}
                  placeholder={t('explore:calendarPlaybook.eGMyTueThuSun')}
                  className="flex-1 min-h-[42px] px-3 py-2 rounded-lg bg-[#111419] border border-white/[0.12] focus:border-[#38bdf8] text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none"
                />

                <div
                  role="group"
                  aria-label={t('explore:calendarPlaybook.captureWindow')}
                  className="inline-flex items-center p-1 rounded-lg bg-[#111419] border border-white/[0.08] shrink-0"
                >
                  <button
                    type="button"
                    onClick={() => setSaveSpanDays(1)}
                    className={`min-h-[34px] px-3 py-1 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                      saveSpanDays === 1
                        ? 'bg-[#38bdf8] text-[#0B0D10] font-semibold'
                        : 'text-[#8C9AA6] hover:text-[#F8FAFC]'
                    }`}
                  >{t('explore:calendarPlaybook.selectedDay')}{' '}</button>
                  <button
                    type="button"
                    onClick={() => setSaveSpanDays(7)}
                    className={`min-h-[34px] px-3 py-1 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                      saveSpanDays === 7
                        ? 'bg-[#38bdf8] text-[#0B0D10] font-semibold'
                        : 'text-[#8C9AA6] hover:text-[#F8FAFC]'
                    }`}
                  >{t('explore:calendarPlaybook.n7DayWeek')}{' '}</button>
                </div>

                <button
                  type="submit"
                  data-testid="calendar-save-pattern-submit-btn"
                  className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 py-2 rounded-lg bg-[#38bdf8] hover:bg-[#38bdf8] text-xs font-semibold text-[#0B0D10] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <BookmarkPlus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('explore:calendarPlaybook.savePattern')}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </section>
  );
};
