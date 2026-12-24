import type {
  CalendarPlanCategory,
  CalendarPlanItem,
  IdeaNote,
  IdeaNoteCategory,
  IdeaNotePriority,
  ReminderPreset,
  ScriptBlueprint,
} from '../types/script';
import {
  addDaysToDateKey,
  diffDateKeysInDays,
  isValidDateKey,
  normalizeCalendarCategory,
  parseLocalDateKey,
  toLocalDateKey,
} from './plannerUtils.ts';
import { getNotePriority, sanitizeNoteHashtags } from './notesUtils.ts';
import { getIntlLocale } from '../i18n/formatters.ts';
import type { UiLanguage } from '../i18n/supportedLanguages.ts';

export interface QuickNoteTemplate {
  id: string;
  name: string;
  subtitle: string;
  category: IdeaNoteCategory;
  priority: IdeaNotePriority;
  defaultReminder: ReminderPreset;
  titlePrefix: string;
  bodyScaffold: string;
  hashtags: string[];
  isCustom?: boolean;
  createdAt?: string;
}

export interface CalendarPatternStep {
  dayOffset: number;
  title: string;
  notes?: string;
  category: CalendarPlanCategory;
  priority: IdeaNotePriority;
}

export interface CalendarCadencePattern {
  id: string;
  name: string;
  subtitle: string;
  cadenceLabel: string;
  steps: CalendarPatternStep[];
  isCustom?: boolean;
  createdAt?: string;
}

export interface InstantiatedCalendarTaskPayload {
  dateKey: string;
  title: string;
  notes?: string;
  category: CalendarPlanCategory;
  priority: IdeaNotePriority;
  linkedNoteId?: string;
  linkedScriptId?: string;
}

export const CUSTOM_NOTE_TEMPLATES_STORAGE_KEY = 'youtumax_custom_note_templates_v1';
export const CUSTOM_CALENDAR_PATTERNS_STORAGE_KEY = 'youtumax_custom_calendar_patterns_v1';

export const BUILT_IN_NOTE_TEMPLATES: readonly QuickNoteTemplate[] = [
  {
    id: 'tpl-viral-hook',
    name: 'Viral Hook Pattern',
    subtitle: '0–3s opener, visual proof & retention gap',
    category: 'hook',
    priority: 'important',
    defaultReminder: 'auto_24h',
    titlePrefix: 'Hook: ',
    bodyScaffold: [
      'Spoken Hook (0–3s): ',
      'On-Screen Text: ',
      'Visual Proof / Pattern Interrupt: ',
      'Payoff Promise: ',
    ].join('\n'),
    hashtags: ['#viralhook', '#retention'],
  },
  {
    id: 'tpl-3-beat-reel',
    name: '3-Beat Reel Concept',
    subtitle: 'Hook, core demonstration & save-worthy CTA',
    category: 'film-idea',
    priority: 'important',
    defaultReminder: 'tomorrow_9am',
    titlePrefix: 'Reel: ',
    bodyScaffold: [
      '1. Hook & Problem (0–4s): ',
      '2. Core Breakdown / Proof (5–28s): ',
      '3. Twist & Save CTA (29–38s): ',
      'Key Prop / Location: ',
    ].join('\n'),
    hashtags: ['#filmidea', '#reelsstrategy'],
  },
  {
    id: 'tpl-broll-shotlist',
    name: 'B-Roll Shot List',
    subtitle: 'Establishing, detail macro & action cutaways',
    category: 'b-roll',
    priority: 'normal',
    defaultReminder: '3h',
    titlePrefix: 'Shots: ',
    bodyScaffold: [
      'Wide Establishing Shot: ',
      'Tight Detail / Macro Cutaway: ',
      'Hands-in-Motion Action Clip: ',
      'Audio / Natural SFX to Capture: ',
    ].join('\n'),
    hashtags: ['#broll', '#visualstorytelling'],
  },
  {
    id: 'tpl-winner-postmortem',
    name: 'Winner Post-Mortem',
    subtitle: 'Extract what popped so you can repeat it',
    category: 'spark',
    priority: 'important',
    defaultReminder: '3d',
    titlePrefix: 'Winner Pattern: ',
    bodyScaffold: [
      'Winning Post / Hook Used: ',
      'Why Viewers Stayed / Saved: ',
      'Format & Length That Worked: ',
      'Next Spin-Off Angle to Film: ',
    ].join('\n'),
    hashtags: ['#winningpattern', '#repeatable'],
  },
  {
    id: 'tpl-gear-lighting',
    name: 'Lighting & Camera Setup',
    subtitle: 'Repeatable look, lens, FPS & mic notes',
    category: 'gear-edit',
    priority: 'normal',
    defaultReminder: 'none',
    titlePrefix: 'Setup: ',
    bodyScaffold: [
      'Camera / Lens / FPS: ',
      'Key & Practical Lighting: ',
      'Audio / Mic Placement: ',
      'Color Grade / LUT Note: ',
    ].join('\n'),
    hashtags: ['#lighting', '#camerasettings'],
  },
] as const;

export const BUILT_IN_CALENDAR_PATTERNS: readonly CalendarCadencePattern[] = [
  {
    id: 'pat-3day-reel-sprint',
    name: '3-Day Reel Sprint',
    subtitle: 'Focused single-video pipeline from hook to publish',
    cadenceLabel: '3 days · 3 steps',
    steps: [
      {
        dayOffset: 0,
        title: 'Write 3 hook variations + lock 6-beat script',
        notes: 'Draft in Script Studio using your Voice DNA and tighten under 40s.',
        category: 'script',
        priority: 'important',
      },
      {
        dayOffset: 1,
        title: 'Film A-roll takes + 3 B-roll cutaways',
        notes: 'Use Filming Mode teleprompter with consistent window or key lighting.',
        category: 'film',
        priority: 'important',
      },
      {
        dayOffset: 2,
        title: 'Cut dead air, add captions & publish Reel',
        notes: 'Export crisp vertical cut, publish, and log 24h retention lesson.',
        category: 'post',
        priority: 'normal',
      },
    ],
  },
  {
    id: 'pat-weekly-3x-cadence',
    name: 'Weekly 3× Growth Cadence',
    subtitle: 'Batch script & film once, publish 3 Reels across 7 days',
    cadenceLabel: '7 days · 5 steps',
    steps: [
      {
        dayOffset: 0,
        title: 'Batch script 3 short-form hooks & outlines',
        notes: 'Pull 1 outlier angle from Discover + 2 saved Quick Notes.',
        category: 'script',
        priority: 'important',
      },
      {
        dayOffset: 1,
        title: 'Batch shoot all 3 Reels in one lighting setup',
        notes: 'Swap shirts or angles between takes so each post feels distinct.',
        category: 'film',
        priority: 'important',
      },
      {
        dayOffset: 2,
        title: 'Edit & publish Reel #1 (Anchor Hook)',
        notes: 'Tighten first 2 seconds and reply to comments in the first 20 mins.',
        category: 'post',
        priority: 'normal',
      },
      {
        dayOffset: 4,
        title: 'Edit & publish Reel #2 (Proof / Tutorial)',
        notes: 'Lead with visual outcome first before explaining the steps.',
        category: 'post',
        priority: 'normal',
      },
      {
        dayOffset: 6,
        title: 'Publish Reel #3 + review weekly winners',
        notes: 'Log views & saves in Results so winning patterns compound next week.',
        category: 'post',
        priority: 'normal',
      },
    ],
  },
  {
    id: 'pat-batch-shoot-day',
    name: 'Batch Shoot Day Block',
    subtitle: 'Single-day structured filming checklist',
    cadenceLabel: '1 day · 4 steps',
    steps: [
      {
        dayOffset: 0,
        title: 'Dial key light, framing & test mic levels',
        notes: 'Record a 10-second test clip and check exposure + room echo.',
        category: 'film',
        priority: 'important',
      },
      {
        dayOffset: 0,
        title: 'Shoot A-roll talking hooks (2 takes each)',
        notes: 'Deliver first sentence with high energy and clean pause before beat 2.',
        category: 'film',
        priority: 'important',
      },
      {
        dayOffset: 0,
        title: 'Capture B-roll hands, screen & cutaway clips',
        notes: 'Shoot 5+ seconds per angle for flexible pacing in the edit.',
        category: 'film',
        priority: 'normal',
      },
      {
        dayOffset: 0,
        title: 'Offload footage & select best takes for edit',
        notes: 'Back up clips and mark top takes while the shoot is fresh.',
        category: 'edit',
        priority: 'low',
      },
    ],
  },
  {
    id: 'pat-carousel-reel-combo',
    name: 'Carousel + Reel Combo',
    subtitle: 'Pair one save-heavy Carousel with a reach-driving Reel',
    cadenceLabel: '4 days · 4 steps',
    steps: [
      {
        dayOffset: 0,
        title: 'Outline shared topic for Reel + Carousel deck',
        notes: 'Use the Reel for emotional hook and the Carousel for step-by-step reference.',
        category: 'script',
        priority: 'important',
      },
      {
        dayOffset: 1,
        title: 'Film Reel + assemble Carousel slides in Studio',
        notes: 'Reuse stills from your shoot as slide backgrounds for cohesive visual style.',
        category: 'film',
        priority: 'important',
      },
      {
        dayOffset: 2,
        title: 'Publish Reel (reach driver)',
        notes: 'Pin a comment teasing tomorrow’s step-by-step Carousel breakdown.',
        category: 'post',
        priority: 'normal',
      },
      {
        dayOffset: 3,
        title: 'Publish Carousel (save & share driver)',
        notes: 'Track saves-per-view against your recent baseline.',
        category: 'post',
        priority: 'normal',
      },
    ],
  },
] as const;

export function loadCustomNoteTemplates(storage?: Storage): QuickNoteTemplate[] {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) return [];
  try {
    const raw = target.getItem(CUSTOM_NOTE_TEMPLATES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is QuickNoteTemplate =>
          Boolean(item) &&
          typeof item.id === 'string' &&
          typeof item.name === 'string' &&
          typeof item.bodyScaffold === 'string'
      )
      .slice(0, 20)
      .map((item) => ({
        ...item,
        hashtags: sanitizeNoteHashtags(item.hashtags),
        isCustom: true,
      }));
  } catch {
    return [];
  }
}

export function saveCustomNoteTemplates(templates: QuickNoteTemplate[], storage?: Storage): void {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) return;
  try {
    target.setItem(CUSTOM_NOTE_TEMPLATES_STORAGE_KEY, JSON.stringify(templates.slice(0, 20)));
  } catch {
    // ignore quota errors
  }
}

export function createCustomNoteTemplateFromNote(
  note: Pick<IdeaNote, 'title' | 'content' | 'category' | 'priority' | 'hashtags'>,
  nowMs: number = Date.now()
): QuickNoteTemplate {
  const cleanName = (note.title || note.content || 'Custom Pattern')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 42);
  const body = (note.content || note.title || '').trim().slice(0, 1200);
  const tags = sanitizeNoteHashtags(note.hashtags);
  return {
    id: `custom-note-tpl-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName || 'Saved Note Pattern',
    subtitle: 'Saved from your Quick Notes',
    category: note.category,
    priority: getNotePriority(note),
    defaultReminder: 'auto_24h',
    titlePrefix: '',
    bodyScaffold: body,
    hashtags: tags,
    isCustom: true,
    createdAt: new Date(nowMs).toISOString(),
  };
}

export function applyNoteTemplateToDraft(
  template: QuickNoteTemplate,
  currentDraft: { title: string; content: string; customTags: string[] }
): {
  title: string;
  content: string;
  category: IdeaNoteCategory;
  priority: IdeaNotePriority;
  reminder: ReminderPreset;
  customTags: string[];
} {
  const trimmedTitle = currentDraft.title.trim();
  const trimmedContent = currentDraft.content.trim();
  const nextTitle = trimmedTitle
    ? trimmedTitle
    : template.titlePrefix
      ? template.titlePrefix
      : '';
  const nextContent = trimmedContent
    ? `${trimmedContent}\n\n${template.bodyScaffold}`
    : template.bodyScaffold;
  const mergedTags = sanitizeNoteHashtags([...currentDraft.customTags, ...template.hashtags]);

  return {
    title: nextTitle,
    content: nextContent,
    category: template.category,
    priority: template.priority,
    reminder: template.defaultReminder,
    customTags: mergedTags,
  };
}

export function loadCustomCalendarPatterns(storage?: Storage): CalendarCadencePattern[] {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) return [];
  try {
    const raw = target.getItem(CUSTOM_CALENDAR_PATTERNS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is CalendarCadencePattern =>
          Boolean(item) &&
          typeof item.id === 'string' &&
          typeof item.name === 'string' &&
          Array.isArray(item.steps) &&
          item.steps.length > 0
      )
      .slice(0, 16)
      .map((item) => ({
        ...item,
        isCustom: true,
        steps: item.steps
          .filter((s) => s && typeof s.title === 'string' && s.title.trim().length > 0)
          .slice(0, 14)
          .map((s) => ({
            dayOffset: Math.max(0, Math.min(28, Math.round(Number(s.dayOffset) || 0))),
            title: s.title.trim().slice(0, 160),
            ...(typeof s.notes === 'string' && s.notes.trim()
              ? { notes: s.notes.trim().slice(0, 500) }
              : {}),
            category: normalizeCalendarCategory(s.category),
            priority: getNotePriority({ priority: s.priority }),
          })),
      }))
      .filter((item) => item.steps.length > 0);
  } catch {
    return [];
  }
}

export function saveCustomCalendarPatterns(
  patterns: CalendarCadencePattern[],
  storage?: Storage
): void {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) return;
  try {
    target.setItem(CUSTOM_CALENDAR_PATTERNS_STORAGE_KEY, JSON.stringify(patterns.slice(0, 16)));
  } catch {
    // ignore quota errors
  }
}

/**
 * Turns a set of real calendar tasks starting from `anchorDateKey` (1 day or 7-day window)
 * into a reusable custom CalendarCadencePattern with relative `dayOffset`s.
 */
export function createCustomCalendarPatternFromTasks(params: {
  name: string;
  anchorDateKey: string;
  tasks: CalendarPlanItem[];
  spanDays?: number;
  nowMs?: number;
}): CalendarCadencePattern | null {
  const spanDays = Math.max(1, Math.min(14, Math.round(params.spanDays ?? 7)));
  const anchor = isValidDateKey(params.anchorDateKey) ? params.anchorDateKey : toLocalDateKey();
  const endDateKey = addDaysToDateKey(anchor, spanDays - 1);

  const matching = params.tasks
    .filter(
      (task) =>
        isValidDateKey(task.dateKey) &&
        task.dateKey >= anchor &&
        task.dateKey <= endDateKey &&
        Boolean(task.title && task.title.trim())
    )
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey));

  if (matching.length === 0) return null;

  const steps: CalendarPatternStep[] = matching.slice(0, 14).map((task) => ({
    dayOffset: Math.max(0, diffDateKeysInDays(anchor, task.dateKey)),
    title: task.title.trim().slice(0, 160),
    ...(task.notes?.trim() ? { notes: task.notes.trim().slice(0, 500) } : {}),
    category: normalizeCalendarCategory(task.category),
    priority: getNotePriority({ priority: task.priority }),
  }));

  const maxOffset = steps.reduce((max, s) => Math.max(max, s.dayOffset), 0);
  const totalDays = maxOffset + 1;
  const nowMs = params.nowMs ?? Date.now();
  const cleanName = params.name.trim().slice(0, 48) || `My ${totalDays}-Day Pattern`;

  return {
    id: `custom-cal-pat-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    subtitle: 'Saved from your Content Calendar',
    cadenceLabel: `${totalDays} ${totalDays === 1 ? 'day' : 'days'} · ${steps.length} ${steps.length === 1 ? 'step' : 'steps'}`,
    steps,
    isCustom: true,
    createdAt: new Date(nowMs).toISOString(),
  };
}

/**
 * Instantiates a CalendarCadencePattern anchored at `startDateKey`, skipping exact duplicate
 * `(dateKey, normalizedTitle)` entries that already exist on the calendar.
 */
export function instantiateCalendarPattern(
  pattern: CalendarCadencePattern,
  startDateKey: string,
  existingTasks: CalendarPlanItem[] = []
): InstantiatedCalendarTaskPayload[] {
  const safeStart = isValidDateKey(startDateKey) ? startDateKey : toLocalDateKey();
  const existingKeys = new Set(
    existingTasks.map((t) => `${t.dateKey}::${t.title.trim().toLowerCase()}`)
  );

  const payloads: InstantiatedCalendarTaskPayload[] = [];
  for (const step of pattern.steps) {
    const dateKey = addDaysToDateKey(safeStart, Math.max(0, step.dayOffset));
    const dedupeKey = `${dateKey}::${step.title.trim().toLowerCase()}`;
    if (existingKeys.has(dedupeKey)) continue;
    existingKeys.add(dedupeKey);
    payloads.push({
      dateKey,
      title: step.title.trim(),
      ...(step.notes ? { notes: step.notes.trim() } : {}),
      category: step.category,
      priority: step.priority,
    });
  }
  return payloads;
}

/**
 * Converts a single Quick Note into a reusable 3-day production sprint:
 * Day 0: Script & Hook Pass -> Day +1: Film A-Roll & B-Roll -> Day +2: Edit & Publish
 */
export function buildNoteProductionSprintTasks(
  note: IdeaNote,
  startDateKey: string
): InstantiatedCalendarTaskPayload[] {
  const safeStart = isValidDateKey(startDateKey) ? startDateKey : toLocalDateKey();
  const shortTitle = (note.title || note.content || 'Untitled Idea')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 72);
  const bodySnippet =
    note.content && note.content.trim() !== shortTitle
      ? note.content.trim().slice(0, 420)
      : undefined;
  const basePriority = getNotePriority(note);

  return [
    {
      dateKey: safeStart,
      title: `Script & Hook: ${shortTitle}`,
      ...(bodySnippet ? { notes: bodySnippet } : {}),
      category: 'script',
      priority: basePriority,
      linkedNoteId: note.id,
    },
    {
      dateKey: addDaysToDateKey(safeStart, 1),
      title: `Film A/B-Roll: ${shortTitle}`,
      notes: 'Open Filming Mode and capture 2 clean hook takes + supporting cutaway clips.',
      category: 'film',
      priority: basePriority === 'low' ? 'normal' : basePriority,
      linkedNoteId: note.id,
    },
    {
      dateKey: addDaysToDateKey(safeStart, 2),
      title: `Edit & Publish: ${shortTitle}`,
      notes: 'Cut pauses, add captions, publish, and log 24h results to track what wins.',
      category: 'post',
      priority: 'normal',
      linkedNoteId: note.id,
    },
  ];
}

export interface CalendarCadenceInsights {
  monthCategoryCounts: Record<CalendarPlanCategory, number>;
  monthTotalTasks: number;
  bestCompletionWeekday: string | null;
  bestCompletionCount: number;
  bangerScriptsCount: number;
  unscheduledPriorityNotes: IdeaNote[];
  unscheduledReadyScripts: ScriptBlueprint[];
}

function formatLocalizedWeekdayShort(jsWeekday: number, uiLanguage: UiLanguage | string = 'en'): string {
  // 2024-01-07 was a Sunday (jsWeekday 0)
  const d = new Date(Date.UTC(2024, 0, 7 + (((jsWeekday % 7) + 7) % 7)));
  return new Intl.DateTimeFormat(getIntlLocale(uiLanguage), {
    weekday: 'short',
    timeZone: 'UTC',
  }).format(d);
}

/**
 * Computes real, non-fabricated cadence insights from the user's actual calendar tasks,
 * Quick Notes, and scripts so the Content Calendar surfaces actionable scheduling moves.
 */
export function computeCalendarCadenceInsights(params: {
  calendarTasks: CalendarPlanItem[];
  notes: IdeaNote[];
  scripts: ScriptBlueprint[];
  viewYear: number;
  viewMonth: number;
  todayKey: string;
  uiLanguage?: UiLanguage | string;
}): CalendarCadenceInsights {
  const prefix = `${params.viewYear}-${String(params.viewMonth + 1).padStart(2, '0')}-`;
  const monthCategoryCounts: Record<CalendarPlanCategory, number> = {
    film: 0,
    edit: 0,
    script: 0,
    post: 0,
    task: 0,
  };

  let monthTotalTasks = 0;
  const weekdayDone = new Map<number, number>();
  const scheduledNoteIds = new Set<string>();
  const scheduledScriptIds = new Set<string>();

  for (const task of params.calendarTasks) {
    if (!isValidDateKey(task.dateKey)) continue;
    if (task.dateKey.startsWith(prefix)) {
      const cat = normalizeCalendarCategory(task.category);
      monthCategoryCounts[cat] += 1;
      monthTotalTasks += 1;
    }
    if (task.completed) {
      const weekday = parseLocalDateKey(task.dateKey).getDay();
      weekdayDone.set(weekday, (weekdayDone.get(weekday) || 0) + 1);
    } else {
      if (task.linkedNoteId && task.dateKey >= params.todayKey) {
        scheduledNoteIds.add(task.linkedNoteId);
      }
      if (task.linkedScriptId && task.dateKey >= params.todayKey) {
        scheduledScriptIds.add(task.linkedScriptId);
      }
    }
  }

  let bestCompletionWeekday: string | null = null;
  let bestCompletionCount = 0;
  for (const [dayIdx, count] of weekdayDone.entries()) {
    if (count > bestCompletionCount) {
      bestCompletionCount = count;
      bestCompletionWeekday = formatLocalizedWeekdayShort(dayIdx, params.uiLanguage);
    }
  }

  const unscheduledPriorityNotes = params.notes
    .filter((note) => note.status !== 'implemented' && !scheduledNoteIds.has(note.id))
    .sort((a, b) => {
      const aImp = getNotePriority(a) === 'important' ? 0 : 1;
      const bImp = getNotePriority(b) === 'important' ? 0 : 1;
      if (aImp !== bImp) return aImp - bImp;
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      return (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt);
    })
    .slice(0, 6);

  const unscheduledReadyScripts = params.scripts
    .filter(
      (s) =>
        !s.archived &&
        s.productionStage !== 'posted' &&
        !scheduledScriptIds.has(s.id)
    )
    .slice(0, 5);

  const bangerScriptsCount = params.scripts.filter(
    (s) => s.performanceLog?.outcome === 'banger'
  ).length;

  return {
    monthCategoryCounts,
    monthTotalTasks,
    bestCompletionWeekday,
    bestCompletionCount,
    bangerScriptsCount,
    unscheduledPriorityNotes,
    unscheduledReadyScripts,
  };
}
