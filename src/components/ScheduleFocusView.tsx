import React, { useEffect, useState } from 'react';
import { CalendarDays, StickyNote } from 'lucide-react';
import { HomeDashboardView } from './HomeDashboardView';
import { IdeaNotesView } from './IdeaNotesView';
import type {
  CalendarPlanCategory,
  CalendarPlanItem,
  FocusSprintRecord,
  IdeaNote,
  IdeaNoteCategory,
  IdeaNotePriority,
  NoteCaptureDevice,
  ProductionSettings,
  ReminderPreset,
  ResumeActivityRecord,
  ScriptBlueprint,
  ScriptLearningInsight,
  VideoAnalysisResult,
} from '../types/script';
import type { CreatorProfile, RecommendedFirstAction } from '../utils/onboardingUtils';
import type {
  InstagramBoardSuggestion,
  InstagramDailyPulseState,
  InstagramPulseReminder,
  PulseTimelineWindow,
} from '../utils/instagramPulseUtils';
import type { CopilotNextMoveChip, PulseOutlierInsight } from '../utils/copilotAgentUtils';
import type { ReelContextAttachResult } from './ReelContextAttachModal';
import type { DissectReelPayload, ReelWorkspaceTransferPayload } from '../types/reelsFeed';
import type { DeviceOverrideOption } from '../utils/deviceUtils';

interface ScheduleFocusViewProps {
  initialSection?: 'calendar' | 'notes';
  notes: IdeaNote[];
  scripts: ScriptBlueprint[];
  learnings?: ScriptLearningInsight[];
  calendarTasks: CalendarPlanItem[];
  lastActivity: ResumeActivityRecord | null;
  nowMs: number;
  weekStreak: number;
  sprintsThisWeek: number;
  productionSettings: ProductionSettings;
  focusedDateKey?: string | null;
  onConsumeFocusedDateKey?: () => void;
  onUpdateProductionSettings: (next: ProductionSettings) => void;
  onOpenSettings: () => void;
  onCreateCalendarTask: (payload: {
    dateKey: string;
    title: string;
    notes?: string;
    category: CalendarPlanCategory;
    priority: IdeaNotePriority;
    linkedScriptId?: string;
    linkedNoteId?: string;
  }) => void;
  onUpdateCalendarTask: (taskId: string, patch: Partial<CalendarPlanItem>) => void;
  onDeleteCalendarTask: (taskId: string) => void;
  onCreateNote: (payload: {
    title?: string;
    content: string;
    category: IdeaNoteCategory;
    priority?: IdeaNotePriority;
    remindAt: string | null;
    pinned?: boolean;
  }) => void;
  onUpdateNote: (noteId: string, patch: Partial<IdeaNote>) => void;
  onSnoozeNote: (noteId: string, preset: ReminderPreset, customIso?: string | null) => void;
  onDeleteNote: (noteId: string) => void;
  onSendNoteToBrainstorm: (note: IdeaNote) => void;
  onSendNoteToCarousel: (note: IdeaNote) => void;
  onAttachNoteToCalendar: (note: IdeaNote, dateKey: string) => void;
  onOpenCalendarDate: (dateKey: string) => void;
  onOpenBrainstorm?: () => void;
  onOpenScript: (scriptId: string) => void;
  onStartFilmingScript: (scriptId: string) => void;
  onResumeActivity: (activity: ResumeActivityRecord) => void;
  onCompleteSprint: (record: FocusSprintRecord) => void;
  onOpenViralFormulaLab?: () => void;
  igPulseState?: InstagramDailyPulseState;
  isSyncingIgPulse?: boolean;
  igPulseError?: string | null;
  onChangeIgPulseUrl?: (nextUrl: string) => void;
  onToggleIgPulseAutoSync?: (enabled: boolean) => void;
  onChangeIgPulseTimelineWindow?: (timelineWindow: PulseTimelineWindow) => void;
  onSyncIgPulseNow?: (overrideUrl?: string, options?: { forceRefresh?: boolean }) => Promise<void>;
  onScheduleIgPulseReminder?: (reminder: InstagramPulseReminder) => void;
  onScheduleAllIgPulseReminders?: (reminders: InstagramPulseReminder[]) => void;
  onDropIgPulseSuggestion?: (suggestion: InstagramBoardSuggestion) => void;
  onDropAllIgPulseSuggestions?: (suggestions: InstagramBoardSuggestion[]) => void;
  onUpdateIgPostVerifiedViews?: (shortcode: string, exactViews: number | null) => void;
  onApplyBulkVerifiedViews?: (viewsMap: Record<string, number>) => void;
  onOpenAiBoardTab?: () => void;
  creatorProfile?: CreatorProfile | null;
  onStartQuickAction?: (action: RecommendedFirstAction) => void;
  onNavigatePipelineStage?: (stageTab: 'brainstorm' | 'studio' | 'aiboard' | 'home') => void;
  onStartProductTour?: () => void;
  onRecalibrateProfile?: () => void;
  onTriggerPulseOutlierAction?: (chip: CopilotNextMoveChip) => void;
  savedAnalyses?: VideoAnalysisResult[];
  ultraEcoMode?: boolean;
  onAttachReelContextAndDissect?: (
    insight: PulseOutlierInsight,
    result: ReelContextAttachResult
  ) => Promise<void>;
  onDissectReelIntoScript?: (payload: DissectReelPayload) => void;
  onSendReelToVideoAnalyzer?: (payload: ReelWorkspaceTransferPayload) => void;
  onSendReelToBoardAgent?: (payload: ReelWorkspaceTransferPayload) => void;
  activeCaptureDevice: NoteCaptureDevice;
  deviceOverride: DeviceOverrideOption;
  onChangeDeviceOverride: (next: DeviceOverrideOption) => void;
  browserAlertsEnabled: boolean;
  notificationPermission: NotificationPermission | 'unsupported';
  onToggleBrowserAlerts: () => Promise<void>;
  focusedTimelineTab?: string | null;
  onConsumeFocusedTimelineTab?: () => void;
  onOpenReelByShortcode?: (shortcode: string) => void;
}

export const ScheduleFocusView: React.FC<ScheduleFocusViewProps> = ({
  initialSection = 'calendar',
  notes,
  scripts,
  learnings,
  calendarTasks,
  lastActivity,
  nowMs,
  weekStreak,
  sprintsThisWeek,
  productionSettings,
  focusedDateKey,
  onConsumeFocusedDateKey,
  onUpdateProductionSettings,
  onOpenSettings,
  onCreateCalendarTask,
  onUpdateCalendarTask,
  onDeleteCalendarTask,
  onCreateNote,
  onUpdateNote,
  onSnoozeNote,
  onDeleteNote,
  onSendNoteToBrainstorm,
  onSendNoteToCarousel,
  onAttachNoteToCalendar,
  onOpenCalendarDate,
  onOpenBrainstorm,
  onOpenScript,
  onStartFilmingScript,
  onResumeActivity,
  onCompleteSprint,
  onOpenViralFormulaLab,
  igPulseState,
  isSyncingIgPulse,
  igPulseError,
  onChangeIgPulseUrl,
  onToggleIgPulseAutoSync,
  onChangeIgPulseTimelineWindow,
  onSyncIgPulseNow,
  onScheduleIgPulseReminder,
  onScheduleAllIgPulseReminders,
  onDropIgPulseSuggestion,
  onDropAllIgPulseSuggestions,
  onUpdateIgPostVerifiedViews,
  onApplyBulkVerifiedViews,
  onOpenAiBoardTab,
  creatorProfile,
  onStartQuickAction,
  onNavigatePipelineStage,
  onStartProductTour,
  onRecalibrateProfile,
  onTriggerPulseOutlierAction,
  savedAnalyses,
  ultraEcoMode,
  onAttachReelContextAndDissect,
  onDissectReelIntoScript,
  onSendReelToVideoAnalyzer,
  onSendReelToBoardAgent,
  activeCaptureDevice,
  deviceOverride,
  onChangeDeviceOverride,
  browserAlertsEnabled,
  notificationPermission,
  onToggleBrowserAlerts,
  focusedTimelineTab,
  onConsumeFocusedTimelineTab,
  onOpenReelByShortcode,
}) => {
  const [section, setSection] = useState<'calendar' | 'notes'>(initialSection);

  useEffect(() => {
    if (focusedTimelineTab) {
      setSection('calendar');
    }
  }, [focusedTimelineTab]);

  return (
    <div data-testid="schedule-focus-view" className="min-h-0 w-full min-w-0 max-w-full overflow-x-hidden flex flex-col">
      <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 pt-5">
        <div className="inline-flex items-center gap-1 bg-[#13181E] border border-[#222B35] rounded-[10px] p-1">
          <button
            type="button"
            data-testid="schedule-tab-calendar"
            onClick={() => setSection('calendar')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-[6px] text-[12px] font-medium transition-colors cursor-pointer ${
              section === 'calendar'
                ? 'bg-[#E89D3C] text-[#0B0E11] font-semibold'
                : 'text-[#8D99A6] hover:text-[#F3F5F7]'
            }`}
          >
            <CalendarDays className="w-3.5 h-3.5" />
            <span>Calendar &amp; Focus</span>
          </button>
          <button
            type="button"
            data-testid="schedule-tab-notes"
            onClick={() => setSection('notes')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-[6px] text-[12px] font-medium transition-colors cursor-pointer ${
              section === 'notes'
                ? 'bg-[#E89D3C] text-[#0B0E11] font-semibold'
                : 'text-[#8D99A6] hover:text-[#F3F5F7]'
            }`}
          >
            <StickyNote className="w-3.5 h-3.5" />
            <span>Priority Notes ({notes.length})</span>
          </button>
        </div>
      </div>

      {section === 'calendar' ? (
        <HomeDashboardView
          notes={notes}
          scripts={scripts}
          learnings={learnings}
          calendarTasks={calendarTasks}
          lastActivity={lastActivity}
          nowMs={nowMs}
          weekStreak={weekStreak}
          sprintsThisWeek={sprintsThisWeek}
          productionSettings={productionSettings}
          focusedDateKey={focusedDateKey}
          onConsumeFocusedDateKey={onConsumeFocusedDateKey}
          onUpdateProductionSettings={onUpdateProductionSettings}
          onOpenSettings={onOpenSettings}
          onCreateCalendarTask={onCreateCalendarTask}
          onUpdateCalendarTask={onUpdateCalendarTask}
          onDeleteCalendarTask={onDeleteCalendarTask}
          onCreateNote={onCreateNote}
          onUpdateNote={onUpdateNote}
          onDeleteNote={onDeleteNote}
          onSendNoteToBrainstorm={onSendNoteToBrainstorm}
          onSendNoteToCarousel={onSendNoteToCarousel}
          onOpenNotesTab={() => setSection('notes')}
          onOpenBrainstorm={onOpenBrainstorm}
          onOpenScript={onOpenScript}
          onStartFilmingScript={onStartFilmingScript}
          onResumeActivity={onResumeActivity}
          onCompleteSprint={onCompleteSprint}
          onOpenViralFormulaLab={onOpenViralFormulaLab}
          igPulseState={igPulseState}
          isSyncingIgPulse={isSyncingIgPulse}
          igPulseError={igPulseError}
          onChangeIgPulseUrl={onChangeIgPulseUrl}
          onToggleIgPulseAutoSync={onToggleIgPulseAutoSync}
          onChangeIgPulseTimelineWindow={onChangeIgPulseTimelineWindow}
          onSyncIgPulseNow={onSyncIgPulseNow}
          onScheduleIgPulseReminder={onScheduleIgPulseReminder}
          onScheduleAllIgPulseReminders={onScheduleAllIgPulseReminders}
          onDropIgPulseSuggestion={onDropIgPulseSuggestion}
          onDropAllIgPulseSuggestions={onDropAllIgPulseSuggestions}
          onUpdateIgPostVerifiedViews={onUpdateIgPostVerifiedViews}
          onApplyBulkVerifiedViews={onApplyBulkVerifiedViews}
          onOpenAiBoardTab={onOpenAiBoardTab}
          creatorProfile={creatorProfile}
          onStartQuickAction={onStartQuickAction}
          onNavigatePipelineStage={onNavigatePipelineStage}
          onStartProductTour={onStartProductTour}
          onRecalibrateProfile={onRecalibrateProfile}
          onTriggerPulseOutlierAction={onTriggerPulseOutlierAction}
          savedAnalyses={savedAnalyses}
          ultraEcoMode={ultraEcoMode}
          onAttachReelContextAndDissect={onAttachReelContextAndDissect}
          onDissectReelIntoScript={onDissectReelIntoScript}
          onSendReelToVideoAnalyzer={onSendReelToVideoAnalyzer}
          onSendReelToBoardAgent={onSendReelToBoardAgent}
          focusedTimelineTab={focusedTimelineTab}
          onConsumeFocusedTimelineTab={onConsumeFocusedTimelineTab}
          onOpenReelByShortcode={onOpenReelByShortcode}
        />
      ) : (
        <IdeaNotesView
          notes={notes}
          calendarTasks={calendarTasks}
          nowMs={nowMs}
          activeCaptureDevice={activeCaptureDevice}
          deviceOverride={deviceOverride}
          onChangeDeviceOverride={onChangeDeviceOverride}
          browserAlertsEnabled={browserAlertsEnabled}
          notificationPermission={notificationPermission}
          onToggleBrowserAlerts={onToggleBrowserAlerts}
          onCreateNote={onCreateNote}
          onUpdateNote={onUpdateNote}
          onSnoozeNote={onSnoozeNote}
          onDeleteNote={onDeleteNote}
          onSendToBrainstorm={onSendNoteToBrainstorm}
          onSendToCarousel={onSendNoteToCarousel}
          onAttachNoteToCalendar={onAttachNoteToCalendar}
          onOpenCalendarDate={(dateKey) => {
            onOpenCalendarDate(dateKey);
            setSection('calendar');
          }}
        />
      )}
    </div>
  );
};
