import React, { useEffect, useMemo, useState } from 'react';
import { LinkToAgentButton } from './LinkToAgentButton';
import { DynamicTimelineTabsPanel } from './DynamicTimelineTabsPanel';
import { ObsidianSelect } from './ObsidianSelect';
import { CalendarPatternPlaybookBar } from './CalendarPatternPlaybookBar';
import { DirectorPulseBar } from './DirectorPulseBar';
import type { ProactiveNudgeChip } from '../utils/proactiveNudgesClient';
import {
  loadCustomCalendarPatterns,
  saveCustomCalendarPatterns,
  type CalendarCadencePattern,
  type InstantiatedCalendarTaskPayload,
} from '../utils/notesCalendarTemplates';
import {
  stripMarkdownMultilineDisplay,
  stripMarkdownPlainText,
} from '../utils/markdownDisplay';
import {
  ArrowRight,
  CalendarDays,
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Flag,
  Instagram,
  Layers,
  Minus,
  Plus,
  Settings,
  Sparkles,
  StickyNote,
  Timer,
  Trash2,
  Video,
} from 'lucide-react';
import type {
  CalendarPlanCategory,
  CalendarPlanItem,
  FocusSprintRecord,
  IdeaNote,
  IdeaNoteCategory,
  IdeaNotePriority,
  ProductionSettings,
  ResumeActivityRecord,
  ScriptBlueprint,
  ScriptLearningInsight,
  VideoAnalysisResult,
} from '../types/script';
import {
  addDaysToDateKey,
  buildCalendarTaskFromNote,
  buildMonthCalendarGrid,
  CALENDAR_CATEGORY_META,
  CALENDAR_PLAN_CATEGORIES,
  CALENDAR_WEEKDAYS_MONDAY_FIRST,
  computeDayProgress,
  computeMonthProgress,
  formatDisplayDate,
  formatMonthYear,
  formatRelativeDayBadge,
  getScheduledDatesForNote,
  getTasksForDate,
  getUpcomingPlanGroups,
  inferCalendarCategoryFromNoteCategory,
  toLocalDateKey,
} from '../utils/plannerUtils';
import {
  computeReminderPreset,
  formatReminderStatus,
  getNotePriority,
  IDEA_NOTE_PRIORITY_LABELS,
  isNoteReminderDue,
  sortNotesForDisplay,
} from '../utils/notesUtils';
import { computeVideoGoalProgress, formatCompactMetric } from '../utils/workflowUtils';
import { computePersonalViralFormula } from '../utils/viralFormulaUtils';
import type {
  InstagramBoardSuggestion,
  InstagramDailyPulseState,
  InstagramPulseReminder,
  PulseTimelineWindow,
} from '../utils/instagramPulseUtils';
import { DailyInstagramPulsePanel } from './DailyInstagramPulsePanel';
import { TodaysFocusBar } from './TodaysFocusBar';
import type { CreatorProfile, RecommendedFirstAction } from '../utils/onboardingUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { formatShortDate } from '../i18n/formatters';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { resolveNextProductionAction } from '../utils/todayHqUtils';
import {
  detectPulseOutlierInsight,
  type CopilotNextMoveChip,
  type PulseOutlierInsight,
} from '../utils/copilotAgentUtils';
import { OutlierWinnerBanner } from './OutlierWinnerBanner';
import {
  ReelContextAttachModal,
  type ReelContextAttachResult,
} from './ReelContextAttachModal';
import { ReelNativePlayerModal } from './ReelNativePlayerModal';
import { aiFetch } from '../utils/aiClientUtils';
import {
  formatCompactMetric as formatCompactReelMetric,
  formatOutlierMultiplier,
  getSafeInstagramPermalink,
  getSafeR2MediaUrl,
  isTrendOnlyOutlier,
  type DissectReelPayload,
  type GlobalCreatorItem,
  type GlobalReelItem,
  type ReelWorkspaceTransferPayload,
} from '../types/reelsFeed';

function normalizeOwnInstagramHandle(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const urlMatch = trimmed.match(/instagram\.com\/([A-Za-z0-9._]{1,30})/i);
  const candidate = urlMatch ? urlMatch[1] : trimmed.replace(/^@+/, '');
  const clean = candidate.toLowerCase().replace(/[^a-z0-9._]/g, '');
  if (
    !clean ||
    ['reel', 'reels', 'p', 'tv', 'stories', 'explore', 'accounts'].includes(clean)
  ) {
    return '';
  }
  return clean;
}

interface HomeDashboardViewProps {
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
  onDeleteNote: (noteId: string) => void;
  onSendNoteToBrainstorm: (note: IdeaNote) => void;
  onSendNoteToCarousel: (note: IdeaNote) => void;
  onOpenNotesTab: () => void;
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
  onOpenAiBoardTab?: () => void;
  onUpdateIgPostVerifiedViews?: (shortcode: string, exactViews: number | null) => void;
  onApplyBulkVerifiedViews?: (viewsByShortcode: Record<string, number>) => void;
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
  ) => Promise<void> | void;
  onDissectReelIntoScript?: (payload: DissectReelPayload) => void;
  onSendReelToVideoAnalyzer?: (payload: ReelWorkspaceTransferPayload) => void;
  onSendReelToBoardAgent?: (payload: ReelWorkspaceTransferPayload) => void;
  focusedTimelineTab?: string | null;
  onConsumeFocusedTimelineTab?: () => void;
  onOpenReelByShortcode?: (shortcode: string) => void;
  userId?: string;
  activeProfileId?: string;
  onRunDirectorNudge?: (nudge: ProactiveNudgeChip) => void;
}

type NotePriorityFilter = 'all' | 'important' | 'normal' | 'low';

export const HomeDashboardView: React.FC<HomeDashboardViewProps> = ({
  notes,
  scripts,
  learnings = [],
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
  onDeleteNote,
  onSendNoteToBrainstorm,
  onSendNoteToCarousel,
  onOpenNotesTab,
  onOpenBrainstorm,
  onOpenScript,
  onStartFilmingScript,
  onResumeActivity,
  onCompleteSprint,
  onOpenViralFormulaLab,
  igPulseState,
  isSyncingIgPulse = false,
  igPulseError = null,
  onChangeIgPulseUrl,
  onToggleIgPulseAutoSync,
  onChangeIgPulseTimelineWindow,
  onSyncIgPulseNow,
  onScheduleIgPulseReminder,
  onScheduleAllIgPulseReminders,
  onDropIgPulseSuggestion,
  onDropAllIgPulseSuggestions,
  onOpenAiBoardTab,
  onUpdateIgPostVerifiedViews,
  onApplyBulkVerifiedViews,
  creatorProfile,
  onRecalibrateProfile,
  onTriggerPulseOutlierAction,
  savedAnalyses = [],
  ultraEcoMode = true,
  onAttachReelContextAndDissect,
  onDissectReelIntoScript,
  onSendReelToVideoAnalyzer,
  onSendReelToBoardAgent,
  focusedTimelineTab,
  onConsumeFocusedTimelineTab,
  onOpenReelByShortcode,
  userId,
  activeProfileId,
  onRunDirectorNudge,
}) => {
  useRequireNamespace('workspace');
  const { language, locale, t, weekdays } = useLanguage();
  const priorityOptions = useMemo(
    () =>
      [
        { id: 'important' as const, label: t('home.filterImportant'), shortLabel: t('home.filterImportant') },
        { id: 'normal' as const, label: t('home.filterNormal'), shortLabel: t('home.filterNormal') },
        { id: 'low' as const, label: t('home.filterLess'), shortLabel: t('home.filterLess') },
      ],
    [t]
  );
  const priorityLabel = (priority: IdeaNotePriority): string => {
    switch (priority) {
      case 'important':
        return t('home.priorityImportant');
      case 'low':
        return t('home.priorityLow');
      default:
        return t('home.priorityNormal');
    }
  };
  const categoryLabel = (cat: CalendarPlanCategory): string => {
    switch (cat) {
      case 'film':
        return t('home.categories.film');
      case 'edit':
        return t('home.categories.edit');
      case 'script':
        return t('home.categories.script');
      case 'post':
        return t('home.categories.post');
      default:
        return t('home.categories.task');
    }
  };
  const todayKey = useMemo(() => toLocalDateKey(nowMs), [nowMs]);
  const todayDate = useMemo(() => new Date(nowMs), [nowMs]);

  const [viewYear, setViewYear] = useState<number>(() => todayDate.getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(() => todayDate.getMonth());
  const [selectedDateKey, setSelectedDateKey] = useState<string>(() => todayKey);

  // Selected day inline task composer
  const [taskTitle, setTaskTitle] = useState('');
  const [taskCategory, setTaskCategory] = useState<CalendarPlanCategory>('film');
  const [taskPriority, setTaskPriority] = useState<IdeaNotePriority>('normal');
  const [taskLinkedScriptId, setTaskLinkedScriptId] = useState<string>('');
  const [taskLinkedNoteId, setTaskLinkedNoteId] = useState<string>('');
  const [taskError, setTaskError] = useState<string | null>(null);

  // Priority Notes panel state + inline calendar attach picker
  const [noteFilter, setNoteFilter] = useState<NotePriorityFilter>('all');
  const [quickNoteText, setQuickNoteText] = useState('');
  const [quickNotePriority, setQuickNotePriority] = useState<IdeaNotePriority>('important');
  const [quickNoteError, setQuickNoteError] = useState<string | null>(null);
  const [attachingNoteId, setAttachingNoteId] = useState<string | null>(null);
  const [attachDateKey, setAttachDateKey] = useState<string>(() => todayKey);
  const [attachCategory, setAttachCategory] = useState<CalendarPlanCategory>('film');

  // Simplified HQ tabbed secondary utilities + collapsible panels
  const [activeHqTab, setActiveHqTab] = useState<'calendar' | 'notes' | 'sprint'>('calendar');
  const [igPulseExpanded, setIgPulseExpanded] = useState<boolean>(false);
  const [upcomingExpanded, setUpcomingExpanded] = useState<boolean>(false);
  const [customCalendarPatterns, setCustomCalendarPatterns] = useState<CalendarCadencePattern[]>(
    () => loadCustomCalendarPatterns()
  );
  const [pendingAttachInsight, setPendingAttachInsight] = useState<PulseOutlierInsight | null>(
    null
  );

  const handleSaveCustomCalendarPattern = (pattern: CalendarCadencePattern) => {
    setCustomCalendarPatterns((prev) => {
      const updated = [pattern, ...prev].slice(0, 16);
      saveCustomCalendarPatterns(updated);
      return updated;
    });
  };

  const handleDeleteCustomCalendarPattern = (patternId: string) => {
    setCustomCalendarPatterns((prev) => {
      const updated = prev.filter((p) => p.id !== patternId);
      saveCustomCalendarPatterns(updated);
      return updated;
    });
  };

  const handleApplyCalendarTaskBatch = (payloads: InstantiatedCalendarTaskPayload[]) => {
    for (const payload of payloads) {
      onCreateCalendarTask(payload);
    }
  };

  const nextAction = useMemo(
    () =>
      resolveNextProductionAction({
        scripts,
        notes,
        calendarTasks,
        todayKey,
        t,
      }),
    [scripts, notes, calendarTasks, todayKey, t]
  );

  const handleTriggerNextAction = () => {
    if (nextAction.kind === 'film-ready-script' && nextAction.scriptId) {
      onStartFilmingScript(nextAction.scriptId);
      return;
    }
    if (
      (nextAction.kind === 'continue-script' || nextAction.kind === 'log-published-results') &&
      nextAction.scriptId
    ) {
      onOpenScript(nextAction.scriptId);
      return;
    }
    if (nextAction.kind === 'develop-note' && nextAction.noteId) {
      const targetNote = notes.find((n) => n.id === nextAction.noteId);
      if (targetNote) {
        onSendNoteToBrainstorm(targetNote);
        return;
      }
    }
    if (onOpenBrainstorm) {
      onOpenBrainstorm();
    } else {
      onOpenNotesTab();
    }
  };

  const calendarCells = useMemo(
    () => buildMonthCalendarGrid(viewYear, viewMonth, todayKey, calendarTasks),
    [viewYear, viewMonth, todayKey, calendarTasks]
  );

  const monthProgress = useMemo(
    () => computeMonthProgress(calendarTasks, viewYear, viewMonth),
    [calendarTasks, viewYear, viewMonth]
  );

  const selectedDayTasks = useMemo(
    () => getTasksForDate(calendarTasks, selectedDateKey),
    [calendarTasks, selectedDateKey]
  );

  const selectedDayProgress = useMemo(
    () => computeDayProgress(calendarTasks, selectedDateKey),
    [calendarTasks, selectedDateKey]
  );

  const todayProgress = useMemo(
    () => computeDayProgress(calendarTasks, todayKey),
    [calendarTasks, todayKey]
  );

  const upcomingPlan = useMemo(
    () => getUpcomingPlanGroups(calendarTasks, todayKey, 14),
    [calendarTasks, todayKey]
  );

  const videoGoal = useMemo(
    () => computeVideoGoalProgress(productionSettings, scripts),
    [productionSettings, scripts]
  );

  const viralFormula = useMemo(
    () => computePersonalViralFormula(scripts, learnings),
    [scripts, learnings]
  );

  const [supabaseWinner, setSupabaseWinner] = useState<{
    reel: GlobalReelItem;
    creator: GlobalCreatorItem | null;
  } | null>(null);
  const [playingWinnerReel, setPlayingWinnerReel] = useState<GlobalReelItem | null>(null);

  const myNormalizedInstagramHandle = useMemo(() => {
    return (
      normalizeOwnInstagramHandle(creatorProfile?.instagramHandle) ||
      normalizeOwnInstagramHandle(igPulseState?.instagramUrlOrHandle) ||
      normalizeOwnInstagramHandle(igPulseState?.latestSnapshot?.username) ||
      ''
    );
  }, [
    creatorProfile?.instagramHandle,
    igPulseState?.instagramUrlOrHandle,
    igPulseState?.latestSnapshot?.username,
  ]);

  useEffect(() => {
    let cancelled = false;
    if (!myNormalizedInstagramHandle) {
      setSupabaseWinner(null);
      return () => {
        cancelled = true;
      };
    }
    const qs = new URLSearchParams({ ownHandle: myNormalizedInstagramHandle });

    void (async () => {
      try {
        const res = await aiFetch(`/api/reels/outlier-winner?${qs.toString()}`);
        if (!res.ok || cancelled) return;
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (
          data?.reel &&
          typeof data.reel.shortcode === 'string' &&
          normalizeOwnInstagramHandle(data.reel.creator_handle) === myNormalizedInstagramHandle
        ) {
          setSupabaseWinner({
            reel: data.reel as GlobalReelItem,
            creator: (data.creator as GlobalCreatorItem | null) || null,
          });
        } else {
          setSupabaseWinner(null);
        }
      } catch {
        // Non-fatal: fall back seamlessly to local personal IG Pulse outlier banner
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [myNormalizedInstagramHandle]);

  const pulseOutlierInsight = useMemo(() => {
    if (!myNormalizedInstagramHandle) return null;
    const snapHandle = normalizeOwnInstagramHandle(igPulseState?.latestSnapshot?.username);
    if (!snapHandle || snapHandle !== myNormalizedInstagramHandle) return null;
    return detectPulseOutlierInsight(igPulseState?.latestSnapshot, scripts, savedAnalyses);
  }, [
    myNormalizedInstagramHandle,
    igPulseState?.latestSnapshot,
    scripts,
    savedAnalyses,
  ]);

  const supabaseOutlierInsight = useMemo<PulseOutlierInsight | null>(() => {
    if (!supabaseWinner?.reel) return null;
    const reel = supabaseWinner.reel;
    const safeThumb = getSafeR2MediaUrl(reel.thumb_r2_url) || '';
    const safeVideo = getSafeR2MediaUrl(reel.video_r2_url) || '';
    const safePermalink = getSafeInstagramPermalink(reel.permalink, reel.shortcode);
    const postedTimestampMs = reel.posted_at ? Date.parse(reel.posted_at) : NaN;
    const takenAt = Number.isFinite(postedTimestampMs)
      ? Math.floor(postedTimestampMs / 1000)
      : 0;
    const postedDate = Number.isFinite(postedTimestampMs)
      ? formatShortDate(postedTimestampMs, language)
      : '';
    const isPastWeek = Number.isFinite(postedTimestampMs)
      ? Date.now() - postedTimestampMs <= 7 * 24 * 60 * 60 * 1000
      : false;
    const trendOnly = isTrendOnlyOutlier(reel.outlier_score);
    const mult = trendOnly ? 1 : Number(reel.outlier_score ?? 1);
    const metricLabel = trendOnly
      ? t('home.viewsTrendMetric', {
          views: formatCompactReelMetric(reel.views),
          handle: reel.creator_handle,
        })
      : t('home.viewsMedianMetric', {
          views: formatCompactReelMetric(reel.views),
          mult: formatOutlierMultiplier(reel.outlier_score),
          handle: reel.creator_handle,
        });
    const hasCaptionOrTranscript = Boolean(
      (reel.caption && reel.caption.trim().length > 10) ||
        (reel.transcript && reel.transcript.trim().length > 10) ||
        reel.video_r2_url
    );

    return {
      kind: 'winner',
      post: {
        id: reel.shortcode,
        shortcode: reel.shortcode,
        url: safePermalink,
        permalink: safePermalink,
        isVideo: true,
        title: reel.title,
        caption: reel.caption || '',
        viewCount: reel.views,
        likeCount: reel.likes,
        commentCount: reel.comments,
        viewDelta: 0,
        likeDelta: 0,
        commentDelta: 0,
        durationLabel: '',
        takenAt,
        timestamp: reel.posted_at || undefined,
        publishedLabel: postedDate,
        isPastWeek,
        thumbnailUrl: safeThumb,
        thumbnail_url: safeThumb || undefined,
        videoUrl: safeVideo,
        media_url: safeVideo || undefined,
        attachedTranscript: reel.transcript || undefined,
      },
      displayTitle: reel.title,
      permalink: safePermalink,
      thumbnailUrl: safeThumb,
      postedDate,
      views: reel.views,
      multiplier: mult,
      metricLabel,
      headline: reel.title,
      subline: metricLabel,
      detail: reel.caption || '',
      context: {
        hasRichContext: hasCaptionOrTranscript,
        status: reel.transcript
          ? 'video_analyzed'
          : reel.caption
            ? 'caption_ready'
            : reel.video_r2_url
              ? 'video_analyzed'
              : 'needs_context',
        badgeLabel:
          reel.transcript || reel.video_r2_url
            ? t('home.badgeVideoAnalyzed')
            : reel.caption
              ? t('home.badgeCaptionReady')
              : t('home.badgeNeedsContext'),
        matchedScript: null,
        matchedAnalysis: null,
        cleanCaption: reel.caption || '',
        transcriptOrBeats: reel.transcript || '',
      },
      chip: {
        id: `supabase-winner-${reel.shortcode}`,
        label: t('home.dissectWinnerCta'),
        prompt: `Dissect "${reel.title}" (@${reel.creator_handle}, ${metricLabel}, ${safePermalink}) into a fresh short-form script.`,
        actionKind: 'dissect-winner-script',
      },
    };
  }, [supabaseWinner, language, t]);

  const activeOutlierInsight = supabaseOutlierInsight || pulseOutlierInsight;

  const handleDissectOutlierInsight = (insight: PulseOutlierInsight) => {
    // If backed by Supabase + R2 winner and parent provided transcript-aware dissector, use it directly
    if (
      supabaseWinner?.reel &&
      insight.post.shortcode === supabaseWinner.reel.shortcode &&
      onDissectReelIntoScript
    ) {
      const targetReel = supabaseWinner.reel;
      void (async () => {
        let transcript = (targetReel.transcript || '').trim();
        let videoUrl = getSafeR2MediaUrl(targetReel.video_r2_url);
        if (!transcript) {
          try {
            const res = await aiFetch(
              `/api/reels/${encodeURIComponent(targetReel.shortcode)}/transcript`,
              { method: 'POST' }
            );
            const data = await res.json().catch(() => ({}));
            if (res.ok && typeof data.transcript === 'string') {
              transcript = data.transcript.trim();
            }
          } catch {
            // Proceed with caption + R2 video context
          }
        }
        onDissectReelIntoScript({
          reel: targetReel,
          videoUrl,
          transcript,
        });
      })();
      return;
    }

    if (!insight.context.hasRichContext) {
      setPendingAttachInsight(insight);
      return;
    }
    onTriggerPulseOutlierAction?.(insight.chip);
  };

  const scriptsById = useMemo(() => {
    const map = new Map<string, ScriptBlueprint>();
    for (const s of scripts) map.set(s.id, s);
    return map;
  }, [scripts]);

  const notesById = useMemo(() => {
    const map = new Map<string, IdeaNote>();
    for (const n of notes) map.set(n.id, n);
    return map;
  }, [notes]);

  // Active notes grouped & counted by priority
  const activeNotes = useMemo(
    () => sortNotesForDisplay(notes.filter((n) => n.status !== 'implemented'), nowMs),
    [notes, nowMs]
  );

  const noteCounts = useMemo(() => {
    let important = 0;
    let normal = 0;
    let low = 0;
    for (const n of activeNotes) {
      const p = getNotePriority(n);
      if (p === 'important') important += 1;
      else if (p === 'low') low += 1;
      else normal += 1;
    }
    return { all: activeNotes.length, important, normal, low };
  }, [activeNotes]);

  const filteredNotes = useMemo(() => {
    if (noteFilter === 'all') return activeNotes;
    return activeNotes.filter((n) => getNotePriority(n) === noteFilter);
  }, [activeNotes, noteFilter]);

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleJumpToDate = (dateKey: string) => {
    setSelectedDateKey(dateKey);
    const [y, m] = dateKey.split('-').map(Number);
    if (Number.isFinite(y) && Number.isFinite(m)) {
      setViewYear(y);
      setViewMonth(m - 1);
    }
  };

  useEffect(() => {
    if (focusedDateKey && /^\d{4}-\d{2}-\d{2}$/.test(focusedDateKey)) {
      handleJumpToDate(focusedDateKey);
      onConsumeFocusedDateKey?.();
    }
  }, [focusedDateKey, onConsumeFocusedDateKey]);

  const handleSelectNoteForDayPlan = (noteId: string) => {
    const prevNote = taskLinkedNoteId ? notesById.get(taskLinkedNoteId) : undefined;
    setTaskLinkedNoteId(noteId);
    if (!noteId) return;
    const chosen = notesById.get(noteId);
    if (!chosen) return;
    if (
      !taskTitle.trim() ||
      (prevNote && taskTitle.trim() === stripMarkdownPlainText(prevNote.title))
    ) {
      setTaskTitle(stripMarkdownPlainText(chosen.title) || chosen.title);
    }
    setTaskCategory(inferCalendarCategoryFromNoteCategory(chosen.category));
    setTaskPriority(getNotePriority(chosen));
    setTaskError(null);
  };

  const handleAddCalendarTask = (e: React.FormEvent) => {
    e.preventDefault();
    const linkedNote = taskLinkedNoteId ? notesById.get(taskLinkedNoteId) : undefined;
    const cleaned =
      taskTitle.trim() || stripMarkdownPlainText(linkedNote?.title) || linkedNote?.title.trim() || '';
    if (!cleaned) {
      setTaskError(t('home.taskErrorEmpty'));
      return;
    }
    const extraNotes =
      linkedNote && linkedNote.content.trim() && linkedNote.content.trim() !== cleaned
        ? linkedNote.content.trim()
        : undefined;
    onCreateCalendarTask({
      dateKey: selectedDateKey,
      title: cleaned,
      ...(extraNotes ? { notes: extraNotes } : {}),
      category: taskCategory,
      priority: taskPriority,
      ...(taskLinkedScriptId ? { linkedScriptId: taskLinkedScriptId } : {}),
      ...(linkedNote ? { linkedNoteId: linkedNote.id } : {}),
    });
    setTaskTitle('');
    setTaskLinkedScriptId('');
    setTaskLinkedNoteId('');
    setTaskError(null);
  };

  const openInlineAttachForNote = (note: IdeaNote) => {
    if (attachingNoteId === note.id) {
      setAttachingNoteId(null);
      return;
    }
    setAttachingNoteId(note.id);
    setAttachDateKey(selectedDateKey);
    setAttachCategory(inferCalendarCategoryFromNoteCategory(note.category));
  };

  const confirmInlineAttachForNote = (note: IdeaNote) => {
    const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(attachDateKey) ? attachDateKey : selectedDateKey;
    onCreateCalendarTask(
      buildCalendarTaskFromNote(note, targetDate, { category: attachCategory })
    );
    handleJumpToDate(targetDate);
    setAttachingNoteId(null);
  };

  const handleQuickAddPriorityNote = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = quickNoteText.trim();
    if (!cleaned) {
      setQuickNoteError(t('home.quickNoteErrorEmpty'));
      return;
    }
    onCreateNote({
      content: cleaned,
      category: 'film-idea',
      priority: quickNotePriority,
      remindAt: computeReminderPreset('auto_24h', nowMs),
    });
    setQuickNoteText('');
    setQuickNoteError(null);
  };

  const handleAdjustVideosDone = (delta: number) => {
    const nextDone = Math.max(0, productionSettings.videosDone + delta);
    onUpdateProductionSettings({
      ...productionSettings,
      videosDone: nextDone,
    });
  };

  const todayDisplayHeading = useMemo(
    () =>
      todayDate.toLocaleDateString(locale, {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
      }),
    [todayDate, locale]
  );

  const cleanIgHandle = (igPulseState?.instagramUrlOrHandle || '')
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, '')
    .replace(/\/.*$/, '')
    .replace(/^@/, '')
    .trim();
  const latestIgPostsCount = igPulseState?.latestSnapshot?.recentPosts?.length || 0;
  const showExpandedIgPulse = igPulseExpanded || isSyncingIgPulse || Boolean(igPulseError);

  return (
    <main
      data-testid="home-dashboard-view"
      className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-7 space-y-5"
    >
      {/* Compact Header */}
      <header
        data-tour="today-hq-roadmap"
        className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-[#1A2830] pb-4"
      >
        <div className="space-y-1">
          <p className="text-xs font-mono uppercase tracking-[0.12em] text-[#2BB3C0] tabular-nums">
            {todayDisplayHeading} · {todayProgress.completed}/{todayProgress.total} {t('home.todayDone')}
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#F1F5F6] leading-[1.04]">
            {t('home.title')}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {onRecalibrateProfile && (
            <button
              type="button"
              data-testid="deepen-creator-profile-btn"
              onClick={onRecalibrateProfile}
              className="px-3 py-1.5 rounded-md border border-[#24353F] bg-[#0D1418] hover:border-[#2BB3C0] text-xs font-medium text-[#C6D4DB] hover:text-[#F1F5F6] transition-colors cursor-pointer whitespace-nowrap"
            >
              {t('home.deepenProfile')}{creatorProfile?.niche ? ` · ${creatorProfile.niche}` : ''}
            </button>
          )}
          <button
            type="button"
            aria-label={t('home.editSettingsAria')}
            onClick={onOpenSettings}
            className="w-8 h-8 inline-flex items-center justify-center rounded-md bg-[#0D1418] border border-[#24353F] text-[#8CA0AB] hover:border-[#2BB3C0] hover:text-[#F1F5F6] transition-colors cursor-pointer"
          >
            <Settings className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {onRunDirectorNudge && (
        <DirectorPulseBar
          userId={userId}
          profileId={activeProfileId}
          nicheHint={
            creatorProfile?.radarProfile?.nicheLabel ||
            creatorProfile?.aiContext?.nicheLabel ||
            creatorProfile?.niche ||
            null
          }
          surface="home"
          onRunNudge={onRunDirectorNudge}
        />
      )}

      {/* 1. PRIMARY ANCHOR: Single Next Production Action Hero Card */}
      <section
        data-testid="hq-next-action-hero"
        aria-label={t('home.nextActionAria')}
        className="bg-gradient-to-br from-[#0F1A20] via-[#0C1419] to-[#0A1014] border border-[#243944] rounded-xl p-5 sm:p-7 space-y-5"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-2 max-w-2xl">
            <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#38bdf8]">
              {nextAction.eyebrow}
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#F1F5F6] leading-tight">
              {nextAction.headline}
            </h2>
            <p className="text-sm text-[#A2B3BC] leading-relaxed">
              {nextAction.subline}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              data-testid="hq-primary-action-cta"
              onClick={handleTriggerNextAction}
              className="min-h-[44px] px-5 py-2.5 inline-flex items-center justify-center gap-2 rounded-lg bg-[#38bdf8] hover:bg-[#7dd3fc] text-sm font-semibold text-[#070B0E] transition-colors cursor-pointer whitespace-nowrap"
            >
              {nextAction.kind === 'film-ready-script' ? (
                <Video className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Sparkles className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{nextAction.ctaLabel}</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>

            {nextAction.secondaryCtaLabel && nextAction.scriptId && (
              <button
                type="button"
                onClick={() => onOpenScript(nextAction.scriptId!)}
                className="min-h-[44px] px-4 py-2.5 text-xs font-semibold text-[#C6D4DB] hover:text-[#F1F5F6] bg-[#0D1418] border border-[#24353F] hover:border-[#2BB3C0] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                {nextAction.secondaryCtaLabel}
              </button>
            )}
          </div>
        </div>

        {/* Clean 5-Stage Lifecycle Progression */}
        <div
          data-testid="hq-lifecycle-strip"
          className="pt-4 border-t border-[#1A2B34] flex flex-wrap items-center gap-x-3 gap-y-2 text-xs font-mono"
        >
          {nextAction.lifecycleSteps.map((step, idx) => (
            <React.Fragment key={step.id}>
              <span
                className={`inline-flex items-center gap-1.5 ${
                  step.state === 'current'
                    ? 'text-[#38bdf8] font-semibold'
                    : step.state === 'done'
                      ? 'text-[#34D399]'
                      : 'text-[#6D828D]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`w-1.5 h-1.5 rounded-full ${
                    step.state === 'current'
                      ? 'bg-[#38bdf8]'
                      : step.state === 'done'
                        ? 'bg-[#34D399]'
                        : 'bg-[#2C404C]'
                  }`}
                />
                {step.label}
              </span>
              {idx < nextAction.lifecycleSteps.length - 1 && (
                <span aria-hidden="true" className="text-[#2C404C]">
                  →
                </span>
              )}
            </React.Fragment>
          ))}
        </div>
      </section>

      {/* 2. COMPACT SECONDARY STRIP: Video Goal Counter + Daily Instagram Pulse Summary */}
      <section
        data-testid="hq-secondary-strip"
        className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch"
      >
        {/* Compact Video Goal Counter */}
        <div
          data-testid="home-video-goal-card"
          className="lg:col-span-5 bg-[#111419]/90 border border-white/[0.08] rounded-2xl px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#8CA0AB]">
                {t('home.videosGoal')}
              </span>
              <span className="font-mono text-xs font-semibold tabular-nums text-[#F1F5F6]">
                {videoGoal.done} / {videoGoal.goal}
                <span className="text-[#2BB3C0] ml-1.5">{videoGoal.percent}%</span>
              </span>
            </div>
            <div className="h-1.5 w-full bg-[#070B0E] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#38bdf8] transition-all duration-300"
                style={{ width: `${videoGoal.percent}%` }}
              />
            </div>
            <p className="text-[11px] text-[#7D939E] tabular-nums">
              {videoGoal.remaining === 0
                ? t('home.targetReached')
                : t('home.moreToGoal', { count: videoGoal.remaining })}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              aria-label={t('home.decreaseVideosAria')}
              onClick={() => handleAdjustVideosDone(-1)}
              className="w-8 h-8 inline-flex items-center justify-center rounded-md bg-[#090F13] border border-[#24353F] text-[#C6D4DB] hover:border-[#2BB3C0] hover:text-[#F1F5F6] transition-colors cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={t('home.increaseVideosAria')}
              onClick={() => handleAdjustVideosDone(1)}
              className="h-8 px-2.5 inline-flex items-center gap-1 rounded-md bg-[#38bdf8] hover:bg-[#7dd3fc] text-xs font-semibold text-[#070B0E] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('home.plusOneVideo')}</span>
            </button>
          </div>
        </div>

        {/* Compact Daily Instagram Pulse Strip */}
        <div
          data-testid="hq-ig-pulse-summary"
          data-tour="ig-pulse-panel"
          className="lg:col-span-7 bg-[#111419]/90 border border-white/[0.08] rounded-2xl px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-[#2BB3C0]">
              <Instagram className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t('home.dailyIgPulse')}</span>
              {cleanIgHandle && (
                <span className="text-[#E2EBEE] normal-case tracking-normal">@{cleanIgHandle}</span>
              )}
            </div>
            <p className="text-xs text-[#A2B3BC] line-clamp-2">
              {latestIgPostsCount > 0
                ? t('home.igPostsSynced', { count: latestIgPostsCount })
                : cleanIgHandle
                  ? t('home.igReadyToPull')
                  : t('home.igConnectPrompt')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {latestIgPostsCount > 0 ? (
              (() => {
                const syncedReels = igPulseState?.latestSnapshot?.recentPosts || [];
                const manualMap = igPulseState?.manualVerifiedViews || {};
                const totalIgViews = syncedReels.reduce(
                  (sum, p) => sum + (manualMap[p.shortcode] ?? p.viewCount ?? 0),
                  0
                );
                const avgIgViews =
                  syncedReels.length > 0 ? Math.round(totalIgViews / syncedReels.length) : 0;
                const countLabel = t('home.reelCount', { count: syncedReels.length });
                const metricsText =
                  avgIgViews > 0
                    ? t('home.reelAvgMetrics', { countLabel, avg: formatCompactMetric(avgIgViews) })
                    : t('home.reelCountSynced', { countLabel });
                return onOpenViralFormulaLab ? (
                  <button
                    type="button"
                    onClick={onOpenViralFormulaLab}
                    className="h-8 px-2.5 text-xs font-medium text-[#34D399] bg-[#090F13] border border-[#1F3A45] hover:border-[#34D399] rounded-md transition-colors cursor-pointer whitespace-nowrap tabular-nums"
                  >
                    {metricsText}
                  </button>
                ) : (
                  <span className="h-8 px-2.5 inline-flex items-center text-xs font-medium text-[#34D399] bg-[#090F13] border border-[#1F3A45] rounded-md whitespace-nowrap tabular-nums">
                    {metricsText}
                  </span>
                );
              })()
            ) : !cleanIgHandle ? (
              <span className="h-8 px-2.5 inline-flex items-center text-[11px] font-medium text-[#7D939E] bg-[#090F13] border border-[#1C2A32] rounded-md whitespace-nowrap">
                {t('home.notConnected')}
              </span>
            ) : null}
            {igPulseState && (
              <button
                type="button"
                data-testid="hq-toggle-ig-pulse-btn"
                aria-expanded={showExpandedIgPulse}
                onClick={() => setIgPulseExpanded((prev) => !prev)}
                className="h-8 px-3 inline-flex items-center gap-1.5 rounded-md bg-[#0E1E25] border border-[#2BB3C0]/55 hover:bg-[#142B35] text-xs font-semibold text-[#7DE3ED] transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>{showExpandedIgPulse ? t('home.hidePulse') : t('home.openPulse')}</span>
                {showExpandedIgPulse ? (
                  <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Expandable Full Daily Instagram Pulse Panel */}
      {showExpandedIgPulse &&
        igPulseState &&
        onChangeIgPulseUrl &&
        onToggleIgPulseAutoSync &&
        onSyncIgPulseNow &&
        onScheduleIgPulseReminder &&
        onScheduleAllIgPulseReminders &&
        onDropIgPulseSuggestion &&
        onDropAllIgPulseSuggestions && (
          <DailyInstagramPulsePanel
            compact
            pulseState={igPulseState}
            isSyncing={isSyncingIgPulse}
            error={igPulseError}
            onChangeInstagramUrl={onChangeIgPulseUrl}
            onToggleAutoSyncDaily={onToggleIgPulseAutoSync}
            onChangeTimelineWindow={onChangeIgPulseTimelineWindow}
            onSyncNow={onSyncIgPulseNow}
            onScheduleReminder={onScheduleIgPulseReminder}
            onScheduleAllReminders={onScheduleAllIgPulseReminders}
            onDropSuggestionToBoard={onDropIgPulseSuggestion}
            onDropAllSuggestionsToBoard={onDropAllIgPulseSuggestions}
            onOpenBoardTab={onOpenAiBoardTab}
            onUpdatePostVerifiedViews={onUpdateIgPostVerifiedViews}
            onApplyBulkVerifiedViews={onApplyBulkVerifiedViews}
            onTriggerOutlierNextMove={onTriggerPulseOutlierAction}
            vaultScripts={scripts}
            savedAnalyses={savedAnalyses}
            onDissectOutlierInsight={handleDissectOutlierInsight}
          />
        )}

      {/* Proactive Personal Outlier Winner Banner (Strictly User's Own Instagram Reels) */}
      {activeOutlierInsight ? (
        <OutlierWinnerBanner
          insight={activeOutlierInsight}
          testId="pulse-outlier-next-move-banner"
          actionButtonTestId="pulse-outlier-action-btn"
          onPlayVideo={
            supabaseWinner?.reel &&
            activeOutlierInsight.post.shortcode === supabaseWinner.reel.shortcode
              ? () => setPlayingWinnerReel(supabaseWinner.reel)
              : undefined
          }
          onDissect={
            onDissectReelIntoScript ||
            onTriggerPulseOutlierAction ||
            onAttachReelContextAndDissect
              ? handleDissectOutlierInsight
              : undefined
          }
        />
      ) : myNormalizedInstagramHandle ? (
        <div
          data-testid="personal-outlier-empty-cta"
          className="rounded-xl border border-[#1E2E38] bg-[#10181E]/90 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#38bdf8]/15 border border-[#38bdf8]/30 flex items-center justify-center shrink-0">
              <Instagram className="w-4 h-4 text-[#38bdf8]" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#38bdf8]">
                {t('home.outlierDetectorTitle')}
              </p>
              <p className="text-xs sm:text-sm text-[#D9E4EA] font-medium">
                {t('home.outlierDetectorDesc')}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {myNormalizedInstagramHandle && onSyncIgPulseNow ? (
              <button
                type="button"
                data-testid="personal-outlier-sync-btn"
                onClick={() => {
                  setIgPulseExpanded(true);
                  void onSyncIgPulseNow(myNormalizedInstagramHandle, { forceRefresh: true });
                }}
                disabled={isSyncingIgPulse}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#38bdf8] text-[#0B0C0E] hover:bg-[#38bdf8] disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Instagram className="w-3.5 h-3.5" />
                {isSyncingIgPulse
                  ? t('home.syncingHandle', { handle: myNormalizedInstagramHandle })
                  : t('home.syncHandle', { handle: myNormalizedInstagramHandle })}
              </button>
            ) : (
              <button
                type="button"
                data-testid="personal-outlier-connect-btn"
                onClick={() => {
                  if (igPulseState && onChangeIgPulseUrl) {
                    setIgPulseExpanded(true);
                  } else {
                    onOpenSettings();
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#38bdf8] text-[#0B0C0E] hover:bg-[#38bdf8] transition-colors cursor-pointer"
              >
                <Instagram className="w-3.5 h-3.5" />
                {t('home.connectSyncIg')}
              </button>
            )}
          </div>
        </div>
      ) : null}

      {/* Native HTML5 R2 Player Modal for Dashboard Outlier Winner */}
      {playingWinnerReel && (
        <ReelNativePlayerModal
          reel={playingWinnerReel}
          creator={supabaseWinner?.creator || null}
          onClose={() => setPlayingWinnerReel(null)}
          onReelUpdated={(updated) => {
            setPlayingWinnerReel(updated);
            setSupabaseWinner((prev) => (prev ? { ...prev, reel: updated } : prev));
          }}
          onDissectIntoScript={onDissectReelIntoScript}
          onSendToVideoAnalyzer={onSendReelToVideoAnalyzer}
          onSendToBoardAgent={onSendReelToBoardAgent}
        />
      )}

      {/* Quick-Attach Context Modal when Outlier Reel has only shortcode/views */}
      <ReelContextAttachModal
        open={Boolean(pendingAttachInsight)}
        insight={pendingAttachInsight}
        vaultScripts={scripts}
        ultraEcoMode={ultraEcoMode}
        onClose={() => setPendingAttachInsight(null)}
        onAttachAndDissect={async (result) => {
          const target = pendingAttachInsight;
          setPendingAttachInsight(null);
          if (target && onAttachReelContextAndDissect) {
            await onAttachReelContextAndDissect(target, result);
          }
        }}
      />

      {/* 3. TABBED SECONDARY UTILITIES: Calendar & Schedule | Priority Notes | Focus Sprint */}
      <section className="space-y-4">
        <div
          data-testid="hq-utilities-tabs"
          role="tablist"
          aria-label={t('home.utilitiesAria')}
          className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1A2830] pb-2"
        >
          <div className="inline-flex flex-wrap items-center gap-1">
            {(
              [
                {
                  id: 'calendar' as const,
                  label: t('home.tabCalendar'),
                  count: todayProgress.total,
                  icon: CalendarDays,
                },
                {
                  id: 'notes' as const,
                  label: t('home.tabNotes'),
                  count: noteCounts.all,
                  icon: StickyNote,
                },
                {
                  id: 'sprint' as const,
                  label: t('home.tabSprint'),
                  count: sprintsThisWeek,
                  icon: Timer,
                },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const isActive = activeHqTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  data-testid={`hq-tab-${tab.id}`}
                  aria-selected={isActive}
                  onClick={() => setActiveHqTab(tab.id)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-[#122028] text-[#F1F5F6] border border-[#2BB3C0]/55'
                      : 'text-[#8CA0AB] hover:text-[#F1F5F6] border border-transparent hover:bg-[#0D1418]'
                  }`}
                >
                  <Icon
                    className={`w-3.5 h-3.5 ${isActive ? 'text-[#2BB3C0]' : 'text-[#6D828D]'}`}
                    aria-hidden="true"
                  />
                  <span>{tab.label}</span>
                  <span className="font-mono text-[11px] tabular-nums text-[#7D939E]">
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {activeHqTab === 'calendar' && (
            <button
              type="button"
              data-testid="hq-toggle-upcoming-btn"
              onClick={() => setUpcomingExpanded((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8CA0AB] hover:text-[#F1F5F6] cursor-pointer"
            >
              <Clock className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
              <span>
                {t('home.upcomingTimelineToggle', {
                  action: upcomingExpanded ? t('home.hideUpcoming') : t('home.showUpcoming'),
                  days: upcomingPlan.upcomingDays.length,
                  carried:
                    upcomingPlan.carriedOver.length > 0
                      ? t('home.upcomingCarriedSuffix', { count: upcomingPlan.carriedOver.length })
                      : '',
                })}
              </span>
            </button>
          )}
        </div>

        {/* TAB 1: SCHEDULE & CALENDAR */}
        {activeHqTab === 'calendar' && (
          <div className="space-y-5 min-w-0 max-w-full">
            <CalendarPatternPlaybookBar
              selectedDateKey={selectedDateKey}
              todayKey={todayKey}
              viewYear={viewYear}
              viewMonth={viewMonth}
              calendarTasks={calendarTasks}
              notes={notes}
              scripts={scripts}
              customPatterns={customCalendarPatterns}
              onSaveCustomPattern={handleSaveCustomCalendarPattern}
              onDeleteCustomPattern={handleDeleteCustomCalendarPattern}
              onApplyTaskBatch={handleApplyCalendarTaskBatch}
              onOpenNotesTab={onOpenNotesTab}
            />

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start min-w-0">
              <div className="lg:col-span-7 min-w-0">
          {/* 1. Interactive Visual Production Calendar */}
          <section
            aria-label={t('home.calendarSectionAria')}
            data-testid="home-calendar-section"
            className="bg-[#111419]/90 border border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-4"
          >
            {/* Month Controls & Progress Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <CalendarDays className="w-5 h-5 text-[#38bdf8] shrink-0" aria-hidden="true" />
                <div>
                  <h2
                    data-testid="calendar-month-heading"
                    className="font-display text-2xl font-bold text-[#F1F5F6] leading-none"
                  >
                    {formatMonthYear(viewYear, viewMonth)}
                  </h2>
                  <p className="text-xs font-mono tabular-nums text-[#8CA0AB] mt-1">
                    {monthProgress.completed}/{monthProgress.total} {t('home.plannedDone')} ({monthProgress.percent}%) ·{' '}
                    {t('home.fullDaysCompleted', { count: monthProgress.completedDays })}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 self-start sm:self-auto">
                <button
                  type="button"
                  aria-label={t('home.prevMonthAria')}
                  onClick={handlePrevMonth}
                  className="w-9 h-9 inline-flex items-center justify-center rounded-md bg-[#090F13] border border-[#24353F] text-[#A2B3BC] hover:text-[#F1F5F6] hover:border-[#2BB3C0] transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => handleJumpToDate(todayKey)}
                  className="h-9 px-3 text-xs font-medium text-[#E2EBEE] bg-[#090F13] border border-[#24353F] hover:border-[#38bdf8] hover:text-[#38bdf8] rounded-md transition-colors cursor-pointer"
                >
                  {t('home.todayBtn')}
                </button>
                <button
                  type="button"
                  aria-label={t('home.nextMonthAria')}
                  onClick={handleNextMonth}
                  className="w-9 h-9 inline-flex items-center justify-center rounded-md bg-[#090F13] border border-[#24353F] text-[#A2B3BC] hover:text-[#F1F5F6] hover:border-[#2BB3C0] transition-colors cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Quiet Monthly Progress Line + Category Legend */}
            <div className="space-y-2">
              <div className="h-1.5 w-full bg-[#070B0E] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#22c55e] transition-all duration-300"
                  style={{ width: `${monthProgress.percent}%` }}
                />
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#8CA0AB]">
                {CALENDAR_PLAN_CATEGORIES.map((cat) => {
                  const meta = CALENDAR_CATEGORY_META[cat];
                  return (
                    <span key={cat} className="inline-flex items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: meta.accentHex }}
                      />
                      <span>{categoryLabel(cat)}</span>
                    </span>
                  );
                })}
                <span className="inline-flex items-center gap-1.5 ml-auto text-[#34D399]">
                  <span aria-hidden="true" className="w-3 h-1 rounded-full bg-[#34D399]" />
                  <span>{t('home.dayDone')}</span>
                </span>
              </div>
            </div>

            {/* Weekday Header */}
            <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
              {weekdays.map((dayName) => (
                <div
                  key={dayName}
                  className="text-center text-[11px] font-mono uppercase tracking-wider text-[#6D828D] py-1"
                >
                  {dayName}
                </div>
              ))}
            </div>

            {/* Monthly Grid */}
            <div className="grid grid-cols-7 gap-1 sm:gap-1.5" role="grid" aria-label={t('home.monthlyScheduleAria')}>
              {calendarCells.map((cell) => {
                const isSelected = cell.dateKey === selectedDateKey;
                const allDone = cell.totalCount > 0 && cell.completedCount === cell.totalCount;
                return (
                  <button
                    key={cell.dateKey}
                    type="button"
                    data-testid={`calendar-day-${cell.dateKey}`}
                    aria-label={t('home.calendarDayAria', {
                      date: cell.dateKey,
                      completed: cell.completedCount,
                      total: cell.totalCount,
                    })}
                    aria-pressed={isSelected}
                    onClick={() => handleJumpToDate(cell.dateKey)}
                    className={`relative min-h-[54px] sm:min-h-[68px] p-1.5 sm:p-2 rounded-lg border text-left flex flex-col justify-between transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#12242C] border-[#2BB3C0]'
                        : cell.isToday
                          ? 'bg-[#141E24] border-[#38bdf8]/70 hover:border-[#38bdf8]'
                          : cell.isCurrentMonth
                            ? 'bg-[#090F13] border-[#18252D] hover:border-[#2C404C]'
                            : 'bg-[#070B0E]/60 border-[#121C22] text-[#4E626D] hover:border-[#1E2E37]'
                    }`}
                  >
                    {/* Top row: Day number + important / done mark */}
                    <div className="flex items-center justify-between gap-1 w-full">
                      <span
                        className={`font-mono text-xs sm:text-sm tabular-nums leading-none ${
                          cell.isToday
                            ? 'font-bold text-[#38bdf8]'
                            : isSelected
                              ? 'font-semibold text-[#F1F5F6]'
                              : cell.isCurrentMonth
                                ? 'text-[#D7E2E7]'
                                : 'text-[#526570]'
                        }`}
                      >
                        {cell.dayOfMonth}
                      </span>

                      {allDone ? (
                        <Check
                          className="w-3 h-3 text-[#34D399] shrink-0"
                          aria-hidden="true"
                        />
                      ) : cell.importantCount > 0 ? (
                        <span
                          title={t('home.importantCountTitle', { count: cell.importantCount })}
                          className="font-mono text-[10px] font-bold text-[#fb7185] leading-none"
                        >
                          !
                        </span>
                      ) : null}
                    </div>

                    {/* Visual Category Dots + Count + Progress Bar */}
                    {cell.totalCount > 0 ? (
                      <div className="space-y-1 w-full">
                        <div className="flex items-center justify-between gap-1">
                          <div className="flex items-center gap-1 flex-wrap">
                            {cell.categories.slice(0, 3).map((cat) => (
                              <span
                                key={cat}
                                className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full shrink-0"
                                style={{ backgroundColor: CALENDAR_CATEGORY_META[cat].accentHex }}
                              />
                            ))}
                          </div>
                          <span className="hidden sm:inline font-mono text-[10px] tabular-nums text-[#8CA0AB]">
                            {cell.completedCount}/{cell.totalCount}
                          </span>
                        </div>
                        <div className="h-[3px] w-full bg-[#152229] rounded-full overflow-hidden">
                          <div
                            className="h-full transition-all duration-200"
                            style={{
                              width: `${Math.max(cell.completedCount > 0 ? 15 : 0, cell.completionPercent)}%`,
                              backgroundColor: allDone ? '#22c55e' : '#38bdf8',
                            }}
                          />
                        </div>
                      </div>
                    ) : (
                      <span className="h-[3px]" aria-hidden="true" />
                    )}
                  </button>
                );
              })}
            </div>
          </section>
              </div>

              {/* Selected Day Action Plan */}
              <div className="lg:col-span-5">
                <section
                  aria-label={t('home.selectedDayAria')}
                  data-testid="selected-day-plan"
                  className="bg-[#111419]/90 border border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-4"
                >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-mono uppercase tracking-[0.12em] text-[#38bdf8]">
                  {selectedDateKey === todayKey ? t('home.whatToDoToday') : t('home.plannedDay')}
                </p>
                <h2 className="font-display text-2xl font-bold text-[#F1F5F6] leading-tight">
                  {formatDisplayDate(selectedDateKey, todayKey)}
                </h2>
              </div>

              <div className="flex items-center gap-2">
                <span className="font-mono text-xs tabular-nums text-[#8CA0AB]">
                  {selectedDayProgress.completed}/{selectedDayProgress.total} {t('home.doneShort')}
                </span>
                {selectedDateKey !== todayKey && (
                  <button
                    type="button"
                    onClick={() => handleJumpToDate(todayKey)}
                    className="px-2.5 py-1.5 text-xs font-medium text-[#2BB3C0] bg-[#0C1D22] border border-[#2BB3C0]/45 rounded-md cursor-pointer"
                  >
                    {t('home.backToToday')}
                  </button>
                )}
              </div>
            </div>

            {/* Inline Quick-Add Task Form */}
            <form onSubmit={handleAddCalendarTask} className="space-y-3 bg-[#090F13] border border-[#1A2830] rounded-lg p-3">
              <div className="flex flex-col sm:flex-row gap-2">
                <label htmlFor="day-plan-task-input" className="sr-only">
                  {t('home.planTaskForLabel', { date: selectedDateKey })}
                </label>
                <AutoResizeTextarea
                  id="day-plan-task-input"
                  data-testid="day-plan-input"
                  rows={1}
                  minHeight={42}
                  maxHeight={180}
                  submitOnEnter
                  onEnterSubmit={() => {
                    const fakeEvent = { preventDefault: () => {} } as React.FormEvent;
                    handleAddCalendarTask(fakeEvent);
                  }}
                  value={taskTitle}
                  onChange={(e) => {
                    setTaskTitle(e.target.value);
                    if (taskError) setTaskError(null);
                  }}
                  placeholder={
                    selectedDateKey === todayKey
                      ? t('home.addTodayPlaceholder')
                      : t('home.planDayPlaceholder', { date: formatDisplayDate(selectedDateKey, todayKey) })
                  }
                  className="flex-1 px-3 py-2 text-base sm:text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#0D1418] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                />
                <button
                  type="submit"
                  data-testid="day-plan-add-btn"
                  className="min-h-[42px] px-4 py-2 inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>{t('home.addToDayBtn')}</span>
                </button>
              </div>

              {/* Category + Priority + Optional Script Link */}
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t('home.taskCategoryAria')}>
                  {CALENDAR_PLAN_CATEGORIES.map((cat) => {
                    const meta = CALENDAR_CATEGORY_META[cat];
                    const active = taskCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setTaskCategory(cat)}
                        className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                          active
                            ? `${meta.bgClass} ${meta.borderClass} text-[#F1F5F6]`
                            : 'bg-[#0D1418] border-[#1E2E37] text-[#8CA0AB] hover:text-[#F1F5F6]'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ backgroundColor: meta.accentHex }}
                        />
                        {categoryLabel(cat)}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center gap-1" role="group" aria-label={t('home.taskPriorityAria')}>
                    {priorityOptions.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setTaskPriority(opt.id)}
                        className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors cursor-pointer ${
                          taskPriority === opt.id
                            ? opt.id === 'important'
                              ? 'bg-[#38bdf8]/20 border-[#38bdf8] text-[#38bdf8]'
                              : opt.id === 'low'
                                ? 'bg-[#17232A] border-[#4E6572] text-[#C6D4DB]'
                                : 'bg-[#12242C] border-[#2BB3C0] text-[#7DE3ED]'
                            : 'bg-[#0D1418] border-[#1E2E37] text-[#7D939E] hover:text-[#F1F5F6]'
                        }`}
                      >
                        {opt.shortLabel}
                      </button>
                    ))}
                  </div>

                  {activeNotes.length > 0 && (
                    <div className="w-full sm:w-44 min-w-0">
                      <ObsidianSelect
                        size="sm"
                        ariaLabel={t('home.attachExistingNoteAria')}
                        data-testid="day-plan-attach-note-select"
                        value={taskLinkedNoteId}
                        onChange={handleSelectNoteForDayPlan}
                        placeholder={t('home.attachExistingNote')}
                        options={[
                          { value: '', label: t('home.attachExistingNote') },
                          ...activeNotes.slice(0, 20).map((note) => ({
                            value: note.id,
                            label: stripMarkdownPlainText(note.title) || t('home.untitledNote'),
                          })),
                        ]}
                      />
                    </div>
                  )}

                  {scripts.length > 0 && (
                    <div className="w-full sm:w-44 min-w-0">
                      <ObsidianSelect
                        size="sm"
                        ariaLabel={t('home.linkScriptAria')}
                        value={taskLinkedScriptId}
                        onChange={setTaskLinkedScriptId}
                        placeholder={t('home.noLinkedScript')}
                        options={[
                          { value: '', label: t('home.noLinkedScript') },
                          ...scripts.slice(0, 15).map((sc) => ({
                            value: sc.id,
                            label: sc.title,
                          })),
                        ]}
                      />
                    </div>
                  )}
                </div>
              </div>

              {taskError && (
                <p role="alert" className="text-xs text-[#FCA5A5]">
                  {taskError}
                </p>
              )}
            </form>

            {/* Selected Day Checklist */}
            {selectedDayTasks.length === 0 ? (
              <div className="py-6 text-center border border-dashed border-[#1E2E37] rounded-lg space-y-1">
                <p className="text-sm font-medium text-[#D7E2E7]">
                  {t('home.taskEmptyTitle')} ({formatDisplayDate(selectedDateKey, todayKey)})
                </p>
                <p className="text-xs text-[#7D939E]">
                  {t('home.taskEmptyDesc')}
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {selectedDayTasks.map((task) => {
                  const catMeta = CALENDAR_CATEGORY_META[task.category];
                  const linkedScript = task.linkedScriptId
                    ? scriptsById.get(task.linkedScriptId)
                    : undefined;
                  const linkedNote = task.linkedNoteId
                    ? notesById.get(task.linkedNoteId)
                    : undefined;
                  const nextDateTarget =
                    task.dateKey === todayKey ? addDaysToDateKey(todayKey, 1) : todayKey;
                  const nextDateLabel =
                    task.dateKey === todayKey ? t('home.tomorrow') : t('home.today');
                  const taskName = stripMarkdownPlainText(task.title) || t('home.defaultTaskName');

                  return (
                    <div
                      key={task.id}
                      data-testid={`plan-task-row-${task.id}`}
                      className={`min-h-[52px] px-3 py-2.5 rounded-lg border flex items-start justify-between gap-3 transition-colors ${
                        task.completed
                          ? 'bg-[#090F13]/65 border-[#16232A]'
                          : task.priority === 'important'
                            ? 'bg-[#0F171D] border-[#38bdf8]/45'
                            : 'bg-[#090F13] border-[#1E2E37]'
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <button
                          type="button"
                          aria-label={
                            task.completed
                              ? t('home.markTaskNotDoneAria', { title: taskName })
                              : t('home.markTaskDoneAria', { title: taskName })
                          }
                          onClick={() =>
                            onUpdateCalendarTask(task.id, { completed: !task.completed })
                          }
                          className={`mt-0.5 w-6 h-6 rounded-full border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                            task.completed
                              ? 'bg-[#34D399] border-[#34D399] text-[#070B0E]'
                              : 'bg-[#0D1418] border-[#344A56] hover:border-[#34D399]'
                          }`}
                        >
                          {task.completed && <Check className="w-3.5 h-3.5 stroke-[2.75]" />}
                        </button>

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono">
                            <span className={`font-semibold ${catMeta.textClass}`}>
                              {categoryLabel(task.category)}
                            </span>
                            {task.priority === 'important' && !task.completed && (
                              <>
                                <span aria-hidden="true" className="text-[#4E6572]">
                                  ·
                                </span>
                                <span className="text-[#38bdf8] font-semibold">{t('home.priorityImportant')}</span>
                              </>
                            )}
                            {task.priority === 'low' && !task.completed && (
                              <>
                                <span aria-hidden="true" className="text-[#4E6572]">
                                  ·
                                </span>
                                <span className="text-[#6D828D]">{t('home.priorityLow')}</span>
                              </>
                            )}
                            {linkedNote && (
                              <>
                                <span aria-hidden="true" className="text-[#4E6572]">
                                  ·
                                </span>
                                <span
                                  data-testid={`plan-task-linked-note-${task.id}`}
                                  className="inline-flex items-center gap-1 text-[#2BB3C0]"
                                >
                                  <StickyNote className="w-3 h-3" aria-hidden="true" />
                                  <span>{t('home.linkedNote')}</span>
                                </span>
                              </>
                            )}
                          </div>

                          <p
                            className={`text-sm leading-snug ${
                              task.completed
                                ? 'line-through text-[#6D828D]'
                                : 'text-[#F1F5F6] font-medium'
                            }`}
                          >
                            {stripMarkdownPlainText(task.title) || task.title}
                          </p>

                          {task.notes && (
                            <p className="text-xs text-[#8CA0AB] whitespace-pre-wrap leading-relaxed">
                              {stripMarkdownMultilineDisplay(task.notes)}
                            </p>
                          )}

                          {linkedScript && !task.completed && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                              <button
                                type="button"
                                onClick={() => onStartFilmingScript(linkedScript.id)}
                                className="inline-flex items-center gap-1 max-w-full min-w-0 px-2 py-1 text-[11px] font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#3CC8D6] rounded cursor-pointer"
                              >
                                <Video className="w-3 h-3 shrink-0" aria-hidden="true" />
                                <span className="truncate">{t('home.filmPrefix', { title: linkedScript.title })}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenScript(linkedScript.id)}
                                className="px-2 py-1 text-[11px] font-medium text-[#C6D4DB] bg-[#111B21] border border-[#24353F] hover:border-[#2BB3C0] rounded cursor-pointer"
                              >
                                {t('home.openScript')}
                              </button>
                            </div>
                          )}

                          {linkedNote && !task.completed && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                              <button
                                type="button"
                                onClick={() => onSendNoteToBrainstorm(linkedNote)}
                                className="px-2 py-1 text-[11px] font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded cursor-pointer whitespace-nowrap"
                              >
                                {t('home.brainstormNote')}
                              </button>
                              <button
                                type="button"
                                data-testid={`plan-task-carousel-note-${task.id}`}
                                title={t('home.carouselIdeasTitle')}
                                onClick={() => onSendNoteToCarousel(linkedNote)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#7DE3ED] bg-[#10242A] border border-[#2BB3C0]/55 hover:bg-[#153139] hover:border-[#2BB3C0] rounded transition-colors cursor-pointer whitespace-nowrap"
                              >
                                <Layers className="w-3 h-3 text-[#2BB3C0]" aria-hidden="true" />
                                <span>{t('home.carouselIdeas')}</span>
                              </button>
                              <button
                                type="button"
                                onClick={onOpenNotesTab}
                                className="px-2 py-1 text-[11px] font-medium text-[#C6D4DB] bg-[#111B21] border border-[#24353F] hover:border-[#2BB3C0] rounded cursor-pointer whitespace-nowrap"
                              >
                                {t('home.openNotes')}
                              </button>
                            </div>
                          )}

                          {!linkedNote && !linkedScript && !task.completed && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                              <button
                                type="button"
                                data-testid={`plan-task-brainstorm-${task.id}`}
                                onClick={() =>
                                  onSendNoteToBrainstorm({
                                    id: `cal-note-${task.id}`,
                                    title: task.title,
                                    content: task.notes || task.title,
                                    category: 'spark',
                                    priority: task.priority ?? 'normal',
                                    status: 'inbox',
                                    pinned: false,
                                    remindAt: null,
                                    snoozeCount: 0,
                                    createdAt: task.createdAt,
                                    updatedAt: task.updatedAt,
                                  })
                                }
                                className="px-2 py-1 text-[11px] font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded cursor-pointer whitespace-nowrap"
                              >
                                {t('home.brainstorm')}
                              </button>
                              <button
                                type="button"
                                data-testid={`plan-task-carousel-${task.id}`}
                                title={t('home.carouselCalendarTitle')}
                                onClick={() =>
                                  onSendNoteToCarousel({
                                    id: `cal-note-${task.id}`,
                                    title: task.title,
                                    content: task.notes || task.title,
                                    category: 'spark',
                                    priority: task.priority ?? 'normal',
                                    status: 'inbox',
                                    pinned: false,
                                    remindAt: null,
                                    snoozeCount: 0,
                                    createdAt: task.createdAt,
                                    updatedAt: task.updatedAt,
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#7DE3ED] bg-[#10242A] border border-[#2BB3C0]/55 hover:bg-[#153139] hover:border-[#2BB3C0] rounded transition-colors cursor-pointer whitespace-nowrap"
                              >
                                <Layers className="w-3 h-3 text-[#2BB3C0]" aria-hidden="true" />
                                <span>{t('home.carouselIdeas')}</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <LinkToAgentButton
                          variant="compact"
                          testId={`timeline-link-agent-${task.id}`}
                          asset={{
                            id: task.id,
                            type: 'timeline',
                            title: stripMarkdownPlainText(task.title) || task.title,
                            subtitle: `${categoryLabel(task.category)} · ${task.dateKey}${task.completed ? ` · ${t('home.doneShort')}` : ''}`,
                            payload: {
                              date: task.dateKey,
                              category: task.category,
                              status: task.completed ? 'completed' : 'scheduled',
                              notes: task.notes || '',
                            },
                          }}
                        />
                        {!task.completed && (
                          <button
                            type="button"
                            title={t('home.moveToTitle', { target: nextDateLabel })}
                            onClick={() =>
                              onUpdateCalendarTask(task.id, { dateKey: nextDateTarget })
                            }
                            className="px-2 py-1.5 text-[11px] font-medium text-[#8CA0AB] hover:text-[#F1F5F6] bg-[#0D1418] border border-[#1E2E37] hover:border-[#2BB3C0] rounded transition-colors cursor-pointer whitespace-nowrap"
                          >
                            {t('home.moveToArrow', { target: nextDateLabel })}
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label={t('home.deleteTaskAria', { title: taskName })}
                          onClick={() => onDeleteCalendarTask(task.id)}
                          className="p-2 text-[#6D828D] hover:text-[#FCA5A5] hover:bg-[#EF4444]/10 rounded transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
                </section>
              </div>
            </div>

            {/* Collapsible Upcoming Timeline + Carried-Over Rescue */}
            {(upcomingExpanded || upcomingPlan.carriedOver.length > 0) && (
              <section
                aria-label={t('home.upcomingSectionAria')}
                data-testid="upcoming-timeline-section"
                className="bg-[#111419]/90 border border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-4"
              >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#2BB3C0] shrink-0" aria-hidden="true" />
                <h2 className="font-display text-xl font-bold text-[#F1F5F6]">
                  {t('home.upcomingTitle')}
                </h2>
              </div>
              <span className="font-mono text-xs text-[#7D939E] tabular-nums">
                {t('home.daysScheduled', { count: upcomingPlan.upcomingDays.length })}
              </span>
            </div>

            {/* Carried-Over Unfinished Tasks (Zero-Guilt 1-Tap Rescue) */}
            {upcomingPlan.carriedOver.length > 0 && (
              <div className="bg-[#16120C] border border-[#38bdf8]/45 rounded-lg p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-mono font-semibold text-[#38bdf8]">
                    {t('home.carriedOver')} ({upcomingPlan.carriedOver.length})
                  </span>
                  <span className="text-[11px] text-[#A2B3BC]">
                    {t('home.carriedOverHint')}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {upcomingPlan.carriedOver.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 text-xs bg-[#090F13] border border-[#24353F] rounded-md px-2.5 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="font-mono text-[10px] text-[#38bdf8] mr-2">
                          {formatRelativeDayBadge(item.dateKey, todayKey)}
                        </span>
                        <span className="text-[#F1F5F6] font-medium">
                          {stripMarkdownPlainText(item.title) || item.title}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onUpdateCalendarTask(item.id, { dateKey: todayKey })}
                        className="px-2.5 py-1 text-[11px] font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {t('home.moveToToday')}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Chronological Upcoming Visual Timeline */}
            {upcomingPlan.upcomingDays.length === 0 ? (
              <p className="text-sm text-[#7D939E]">
                {t('home.upcomingEmpty')}
              </p>
            ) : (
              <div className="space-y-2.5">
                {upcomingPlan.upcomingDays.map((group) => {
                  const isGroupSelected = group.dateKey === selectedDateKey;
                  const allDone = group.items.length > 0 && group.pendingCount === 0;
                  return (
                    <div
                      key={group.dateKey}
                      className={`rounded-lg border p-3 transition-colors ${
                        isGroupSelected
                          ? 'bg-[#101E25] border-[#2BB3C0]/55'
                          : 'bg-[#090F13] border-[#1A2830]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <button
                          type="button"
                          onClick={() => handleJumpToDate(group.dateKey)}
                          className="inline-flex items-center gap-2 text-left cursor-pointer group"
                        >
                          <span
                            className={`font-mono text-[11px] font-semibold uppercase tracking-wider ${
                              group.dateKey === todayKey
                                ? 'text-[#38bdf8]'
                                : allDone
                                  ? 'text-[#34D399]'
                                  : 'text-[#2BB3C0]'
                            }`}
                          >
                            {group.relativeBadge}
                          </span>
                          <span className="text-xs font-medium text-[#E2EBEE] group-hover:text-white">
                            {group.label.replace(/^(Today|Tomorrow|Yesterday)\s·\s/, '')}
                          </span>
                        </button>
                        <span className="font-mono text-[11px] tabular-nums text-[#7D939E]">
                          {t('home.groupDoneCount', {
                            completed: group.completedCount,
                            total: group.items.length,
                          })}
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        {group.items.map((item) => {
                          const catMeta = CALENDAR_CATEGORY_META[item.category];
                          return (
                            <div
                              key={item.id}
                              className="flex items-center justify-between gap-2 text-xs"
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateCalendarTask(item.id, { completed: !item.completed })
                                }
                                className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer group"
                              >
                                <span
                                  aria-hidden="true"
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{
                                    backgroundColor: item.completed
                                      ? '#34D399'
                                      : catMeta.accentHex,
                                  }}
                                />
                                <span
                                  className={`truncate ${
                                    item.completed
                                      ? 'line-through text-[#6D828D]'
                                      : 'text-[#E2EBEE] group-hover:text-white'
                                  }`}
                                >
                                  {stripMarkdownPlainText(item.title) || item.title}
                                </span>
                              </button>
                              <span className={`font-mono text-[10px] shrink-0 ${catMeta.textClass}`}>
                                {categoryLabel(item.category)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
              </section>
            )}

            {/* Dynamic Timeline Tabs (Supabase public.timeline_items + Live Event Bus + Inline Preview) */}
            <DynamicTimelineTabsPanel
              focusedTabName={focusedTimelineTab}
              onConsumeFocusedTabName={onConsumeFocusedTimelineTab}
              onOpenReelByShortcode={onOpenReelByShortcode}
            />
          </div>
        )}

        {/* TAB 2: PRIORITY NOTES */}
        {activeHqTab === 'notes' && (
          <aside
            aria-label={t('home.priorityNotesAria')}
            data-testid="home-priority-notes"
            className="bg-[#111419]/90 border border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-4"
          >
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <StickyNote className="w-4 h-4 text-[#38bdf8]" aria-hidden="true" />
                <h2 className="font-display text-2xl font-bold text-[#F1F5F6] leading-none">
                  {t('home.priorityNotesTitle')}
                </h2>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenNotesTab}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#2BB3C0] bg-[#090F13] border border-[#1E2E37] hover:border-[#2BB3C0] rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>{t('home.fullVaultBtn')}</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          {/* Priority Filter Tabs */}
          <div
            role="tablist"
            aria-label={t('home.filterNotesAria')}
            className="grid grid-cols-4 gap-1 p-1 bg-[#090F13] border border-[#1A2830] rounded-lg"
          >
            {(
              [
                { id: 'all', label: `${t('home.filterAll')} (${noteCounts.all})` },
                { id: 'important', label: `${t('home.filterImportant')} (${noteCounts.important})` },
                { id: 'normal', label: `${t('home.filterNormal')} (${noteCounts.normal})` },
                { id: 'low', label: `${t('home.filterLess')} (${noteCounts.low})` },
              ] as Array<{ id: NotePriorityFilter; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                data-testid={`priority-filter-${tab.id}`}
                aria-selected={noteFilter === tab.id}
                onClick={() => setNoteFilter(tab.id)}
                className={`py-1.5 px-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap tabular-nums text-center ${
                  noteFilter === tab.id
                    ? tab.id === 'important'
                      ? 'bg-[#38bdf8]/20 text-[#38bdf8] font-semibold'
                      : 'bg-[#172832] text-[#F1F5F6]'
                    : 'text-[#8CA0AB] hover:text-[#F1F5F6]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Fast Inline Priority Note Composer */}
          <form
            onSubmit={handleQuickAddPriorityNote}
            className="bg-[#090F13] border border-[#1A2830] rounded-lg p-3 space-y-2.5"
          >
            <label htmlFor="home-quick-note-input" className="sr-only">
              {t('home.quickCaptureLabel')}
            </label>
            <AutoResizeTextarea
              id="home-quick-note-input"
              data-testid="home-quick-note-input"
              rows={2}
              minHeight={64}
              maxHeight={300}
              value={quickNoteText}
              onChange={(e) => {
                setQuickNoteText(e.target.value);
                if (quickNoteError) setQuickNoteError(null);
              }}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleQuickAddPriorityNote(e);
                }
              }}
              placeholder={t('home.quickNotePlaceholder')}
              className="w-full px-3 py-2 text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#0D1418] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0] leading-snug"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1" role="group" aria-label={t('home.newNoteImportanceAria')}>
                {priorityOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`home-note-priority-${opt.id}`}
                    onClick={() => setQuickNotePriority(opt.id)}
                    className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors cursor-pointer ${
                      quickNotePriority === opt.id
                        ? opt.id === 'important'
                          ? 'bg-[#38bdf8]/20 border-[#38bdf8] text-[#38bdf8] font-semibold'
                          : opt.id === 'low'
                            ? 'bg-[#17232A] border-[#4E6572] text-[#C6D4DB]'
                            : 'bg-[#12242C] border-[#2BB3C0] text-[#7DE3ED]'
                        : 'bg-[#0D1418] border-[#1E2E37] text-[#7D939E] hover:text-[#F1F5F6]'
                    }`}
                  >
                    {opt.shortLabel}
                  </button>
                ))}
              </div>

              <button
                type="submit"
                data-testid="home-quick-note-save"
                className="px-3.5 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                {t('home.saveNoteBtn')}
              </button>
            </div>

            {quickNoteError && (
              <p role="alert" className="text-xs text-[#FCA5A5]">
                {quickNoteError}
              </p>
            )}
          </form>

          {/* Prioritized Active Notes List */}
          {filteredNotes.length === 0 ? (
            <div className="py-8 px-4 text-center border border-dashed border-[#1E2E37] rounded-lg space-y-1.5">
              <p className="text-sm font-medium text-[#D7E2E7]">
                {noteFilter === 'important'
                  ? t('home.noImportantNotes')
                  : noteFilter === 'low'
                    ? t('home.noLessNotes')
                    : t('home.notesBoardClear')}
              </p>
              <p className="text-xs text-[#7D939E]">
                {t('home.notesBoardHint')}
              </p>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[620px] overflow-y-auto pr-0.5">
              {filteredNotes.slice(0, 14).map((note) => {
                const priority = getNotePriority(note);
                const isDue = isNoteReminderDue(note, nowMs);
                const scheduledDates = getScheduledDatesForNote(calendarTasks, note.id);
                const isAttaching = attachingNoteId === note.id;
                const tomorrowKey = addDaysToDateKey(todayKey, 1);
                const noteName = stripMarkdownPlainText(note.title) || t('home.defaultNoteName');

                return (
                  <article
                    key={note.id}
                    data-testid={`home-note-card-${note.id}`}
                    className={`rounded-lg border p-3 space-y-2.5 transition-colors ${
                      priority === 'important'
                        ? 'bg-[#12191E] border-[#38bdf8]/50'
                        : priority === 'low'
                          ? 'bg-[#090F13]/75 border-[#17232A]'
                          : 'bg-[#090F13] border-[#1E2E37]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono">
                          <span
                            className={`inline-flex items-center gap-1 font-semibold ${
                              priority === 'important'
                                ? 'text-[#38bdf8]'
                                : priority === 'low'
                                  ? 'text-[#6D828D]'
                                  : 'text-[#2BB3C0]'
                            }`}
                          >
                            <Flag className="w-3 h-3" aria-hidden="true" />
                            {priorityLabel(priority)}
                          </span>
                          {isDue && (
                            <>
                              <span aria-hidden="true" className="text-[#4E6572]">
                                ·
                              </span>
                              <span className="text-[#38bdf8]">
                                {formatReminderStatus(note, nowMs)}
                              </span>
                            </>
                          )}
                          {scheduledDates.length > 0 && (
                            <>
                              <span aria-hidden="true" className="text-[#4E6572]">
                                ·
                              </span>
                              <button
                                type="button"
                                data-testid={`home-note-scheduled-${note.id}`}
                                onClick={() => handleJumpToDate(scheduledDates[0])}
                                className="inline-flex items-center gap-1 text-[#34D399] hover:text-[#6EE7B7] cursor-pointer"
                              >
                                <CalendarDays className="w-3 h-3" aria-hidden="true" />
                                <span>
                                  {t('home.onCalendar')} · {formatRelativeDayBadge(scheduledDates[0], todayKey)}
                                  {scheduledDates.length > 1 ? ` +${scheduledDates.length - 1}` : ''}
                                </span>
                              </button>
                            </>
                          )}
                        </div>

                        <h3
                          className={`text-sm font-semibold leading-snug ${
                            priority === 'low' ? 'text-[#A2B3BC]' : 'text-[#F1F5F6]'
                          }`}
                        >
                          {stripMarkdownPlainText(note.title) || note.title}
                        </h3>

                        {note.content &&
                          stripMarkdownPlainText(note.content) !==
                            stripMarkdownPlainText(note.title) && (
                            <p className="text-xs text-[#8CA0AB] line-clamp-2 leading-relaxed">
                              {stripMarkdownPlainText(note.content)}
                            </p>
                          )}
                      </div>

                      <button
                        type="button"
                        aria-label={t('home.deleteNoteAria', { title: noteName })}
                        onClick={() => onDeleteNote(note.id)}
                        className="p-1.5 text-[#5B707B] hover:text-[#FCA5A5] rounded transition-colors cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>

                    {/* 1-Tap Importance Switcher + Actions */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#18252D]">
                      <div
                        className="inline-flex items-center gap-1"
                        role="group"
                        aria-label={t('home.setImportanceAria', { title: noteName })}
                      >
                        {priorityOptions.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => onUpdateNote(note.id, { priority: opt.id })}
                            className={`px-2 py-1 text-[10px] font-medium rounded border transition-colors cursor-pointer ${
                              priority === opt.id
                                ? opt.id === 'important'
                                  ? 'bg-[#38bdf8]/20 border-[#38bdf8] text-[#38bdf8] font-semibold'
                                  : opt.id === 'low'
                                    ? 'bg-[#17232A] border-[#4E6572] text-[#C6D4DB]'
                                    : 'bg-[#12242C] border-[#2BB3C0] text-[#7DE3ED]'
                                : 'bg-[#0D1418] border-[#1A2830] text-[#6D828D] hover:text-[#D7E2E7]'
                            }`}
                          >
                            {opt.shortLabel}
                          </button>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          data-testid={`home-note-attach-btn-${note.id}`}
                          aria-expanded={isAttaching}
                          title={t('home.attachNoteTitle')}
                          onClick={() => openInlineAttachForNote(note)}
                          className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
                            isAttaching
                              ? 'bg-[#13252D] border-[#2BB3C0] text-[#7DE3ED]'
                              : 'bg-[#0D1418] border-[#24353F] text-[#D7E2E7] hover:border-[#2BB3C0] hover:text-[#7DE3ED]'
                          }`}
                        >
                          <CalendarPlus className="w-3 h-3 text-[#2BB3C0]" aria-hidden="true" />
                          <span>{t('home.addToDayChip')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onSendNoteToBrainstorm(note)}
                          className="px-2 py-1 text-[11px] font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded cursor-pointer whitespace-nowrap"
                        >
                          {t('home.brainstorm')}
                        </button>
                        <button
                          type="button"
                          data-testid={`home-note-carousel-btn-${note.id}`}
                          title={t('home.carouselIdeasTitle')}
                          onClick={() => onSendNoteToCarousel(note)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#7DE3ED] bg-[#10242A] border border-[#2BB3C0]/55 hover:bg-[#153139] hover:border-[#2BB3C0] rounded transition-colors cursor-pointer whitespace-nowrap"
                          aria-label={t('home.sendToCarouselAria', { title: noteName })}
                        >
                          <Layers className="w-3 h-3 text-[#2BB3C0]" aria-hidden="true" />
                          <span>{t('home.carousel')}</span>
                        </button>
                        <button
                          type="button"
                          title={t('home.markNoteDoneTitle')}
                          aria-label={t('home.markNoteImplementedAria', { title: noteName })}
                          onClick={() =>
                            onUpdateNote(note.id, { status: 'implemented', remindAt: null })
                          }
                          className="p-1.5 text-[#34D399] bg-[#0B221B] border border-[#34D399]/40 hover:border-[#34D399] rounded cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {/* Inline Attach-to-Calendar Day Picker */}
                    {isAttaching && (
                      <div
                        data-testid={`home-note-attach-panel-${note.id}`}
                        className="pt-2.5 border-t border-[#1C2A32] space-y-2"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] text-[#8CA0AB] mr-0.5">{t('home.attachToLabel')}</span>
                          {selectedDateKey !== todayKey && selectedDateKey !== tomorrowKey && (
                            <button
                              type="button"
                              onClick={() => setAttachDateKey(selectedDateKey)}
                              className={`px-2 py-1 text-[11px] font-medium rounded border cursor-pointer ${
                                attachDateKey === selectedDateKey
                                  ? 'bg-[#12242C] border-[#2BB3C0] text-[#7DE3ED]'
                                  : 'bg-[#0D1418] border-[#1E2E37] text-[#A2B3BC]'
                              }`}
                            >
                              {formatRelativeDayBadge(selectedDateKey, todayKey)}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setAttachDateKey(todayKey)}
                            className={`px-2 py-1 text-[11px] font-medium rounded border cursor-pointer ${
                              attachDateKey === todayKey
                                ? 'bg-[#12242C] border-[#2BB3C0] text-[#7DE3ED]'
                                : 'bg-[#0D1418] border-[#1E2E37] text-[#A2B3BC]'
                            }`}
                          >
                            {t('home.today')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setAttachDateKey(tomorrowKey)}
                            className={`px-2 py-1 text-[11px] font-medium rounded border cursor-pointer ${
                              attachDateKey === tomorrowKey
                                ? 'bg-[#12242C] border-[#2BB3C0] text-[#7DE3ED]'
                                : 'bg-[#0D1418] border-[#1E2E37] text-[#A2B3BC]'
                            }`}
                          >
                            {t('home.tomorrow')}
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <input
                            type="date"
                            aria-label={t('home.pickCalendarDayAria')}
                            data-testid={`home-note-attach-date-${note.id}`}
                            value={attachDateKey}
                            onChange={(e) => setAttachDateKey(e.target.value)}
                            className="flex-1 min-w-[130px] min-h-[38px] sm:min-h-0 px-2 py-1 text-base sm:text-xs font-mono text-[#F1F5F6] bg-[#0D1418] border border-[#24353F] rounded focus:outline-none focus:border-[#2BB3C0]"
                          />
                          <div className="w-32 shrink-0">
                            <ObsidianSelect
                              size="sm"
                              ariaLabel={t('home.calendarCategoryAria')}
                              value={attachCategory}
                              onChange={(val) =>
                                setAttachCategory(val as CalendarPlanCategory)
                              }
                              options={CALENDAR_PLAN_CATEGORIES.map((cat) => ({
                                value: cat,
                                label: categoryLabel(cat),
                              }))}
                            />
                          </div>
                          <button
                            type="button"
                            data-testid={`home-note-attach-confirm-${note.id}`}
                            onClick={() => confirmInlineAttachForNote(note)}
                            className="min-h-[38px] sm:min-h-0 px-3 py-1.5 sm:py-1 text-xs font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#3CC8D6] rounded cursor-pointer whitespace-nowrap"
                          >
                            {t('home.attachBtn')}
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}

              {filteredNotes.length > 14 && (
                <button
                  type="button"
                  onClick={onOpenNotesTab}
                  className="w-full py-2 text-xs font-medium text-[#2BB3C0] bg-[#090F13] border border-[#1E2E37] hover:border-[#2BB3C0] rounded-lg cursor-pointer"
                >
                  {t('home.viewAllNotes', { count: filteredNotes.length })}
                </button>
              )}
            </div>
          )}
        </aside>
        )}

        {/* TAB 3: FOCUS SPRINT */}
        {activeHqTab === 'sprint' && (
          <div data-testid="hq-focus-sprint-panel">
            <TodaysFocusBar
              embedded
              notes={notes}
              scripts={scripts}
              lastActivity={lastActivity}
              nowMs={nowMs}
              weekStreak={weekStreak}
              sprintsThisWeek={sprintsThisWeek}
              seriesModeEnabled={productionSettings.seriesModeEnabled}
              onOpenNote={onOpenNotesTab}
              onSendNoteToBrainstorm={onSendNoteToBrainstorm}
              onSendNoteToCarousel={onSendNoteToCarousel}
              onOpenScript={onOpenScript}
              onStartFilmingScript={onStartFilmingScript}
              onResumeActivity={onResumeActivity}
              onCompleteSprint={onCompleteSprint}
            />
          </div>
        )}
      </section>
    </main>
  );
};
