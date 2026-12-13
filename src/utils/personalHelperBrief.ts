import type { CalendarPlanItem, IdeaNote, ScriptBlueprint } from '../types/script.ts';
import type { WeekdayCode } from '../types/creatorPersonalization.ts';
import type { InstagramPulsePost } from './instagramPulseUtils.ts';

export const PERSONAL_HELPER_NAME_STORAGE_KEY = 'youtumax_personal_helper_name';
export const DEFAULT_PERSONAL_HELPER_NAME = 'AI Helper';
export const MAX_PERSONAL_HELPER_NAME_LENGTH = 24;

export interface PulseWinnerSummary {
  reel: InstagramPulsePost;
  outlierRatio: number | null;
  username?: string;
}

export type PersonalHelperMoveAction =
  | 'open-teleprompter'
  | 'open-pipeline'
  | 'replicate-winner'
  | 'build-note'
  | 'plan-today'
  | 'complete-dna';

export interface PersonalHelperMove {
  id: string;
  title: string;
  detail: string;
  ctaLabel: string;
  action: PersonalHelperMoveAction;
  scriptId?: string;
  noteId?: string;
  winnerShortcode?: string;
}

export interface PersonalHelperBriefInput {
  helperName: string;
  dueReminders: IdeaNote[];
  scripts: ScriptBlueprint[];
  carousels: ReadonlyArray<{ id: string }>;
  calendarItems: CalendarPlanItem[];
  pulseWinner?: PulseWinnerSummary | null;
  hasBrandDna: boolean;
  weeklyPostingGoal?: number;
  preferredFilmingDays?: WeekdayCode[];
  now?: Date;
}

export interface PersonalHelperWeeklyGoalStatus {
  plannedPostsThisWeek: number;
  weeklyPostingGoal: number;
  weekStartKey: string;
  weekEndKey: string;
  label: string;
}

export interface PersonalHelperBrief {
  helperName: string;
  todayKey: string;
  tomorrowKey: string;
  dateLabel: string;
  headlineCue: string;
  badgeCount: number;
  hasUrgentPulse: boolean;
  nextBestMoves: PersonalHelperMove[];
  todayTasks: CalendarPlanItem[];
  carriedOverTasks: CalendarPlanItem[];
  tomorrowTasks: CalendarPlanItem[];
  readyScriptsCount: number;
  weeklyGoalStatus?: PersonalHelperWeeklyGoalStatus;
  chatBriefContext: string;
}

export function sanitizePersonalHelperName(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_PERSONAL_HELPER_NAME;
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_PERSONAL_HELPER_NAME_LENGTH);
  return cleaned || DEFAULT_PERSONAL_HELPER_NAME;
}

export function hasCustomPersonalHelperName(name: string): boolean {
  return sanitizePersonalHelperName(name) !== DEFAULT_PERSONAL_HELPER_NAME;
}

/**
 * Strips raw Markdown syntax (headings, bold/italic markers, inline code, links,
 * bullets, blockquotes) into clean single-line plain text for compact preview UIs.
 */
export function stripMarkdownForPreview(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw
    .replace(/\r\n?/g, '\n')
    .replace(/```[^\n]*\n?([\s\S]*?)```/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*+•]\s+/gm, '')
    .replace(/^\s*\d+[.)]\s+/gm, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*\*([\s\S]*?)\*\*\*/g, '$1')
    .replace(/___([\s\S]*?)___/g, '$1')
    .replace(/\*\*([\s\S]*?)\*\*/g, '$1')
    .replace(/__([\s\S]*?)__/g, '$1')
    .replace(/~~([\s\S]*?)~~/g, '$1')
    .replace(/(^|[^\w])\*([^*\n]+)\*(?!\w)/g, '$1$2')
    .replace(/(^|[^\w])_([^_\n]+)_(?!\w)/g, '$1$2')
    .replace(/(?:^|\s)#{1,6}(?=\s|$)/g, ' ')
    .replace(/[`*_~]+/g, (token) => (token.length >= 2 || token === '`' ? '' : token))
    .replace(/\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned;
}

function resolveStorage<T extends Pick<Storage, 'getItem'> | Pick<Storage, 'setItem'>>(
  storage: T | null | undefined
): T | Storage | null {
  if (storage !== undefined) return storage;
  return typeof window !== 'undefined' ? window.localStorage : null;
}

export function loadPersonalHelperName(storage?: Pick<Storage, 'getItem'> | null): string {
  const target = resolveStorage(storage);
  if (!target) return DEFAULT_PERSONAL_HELPER_NAME;
  try {
    const raw = target.getItem(PERSONAL_HELPER_NAME_STORAGE_KEY);
    return sanitizePersonalHelperName(raw);
  } catch {
    return DEFAULT_PERSONAL_HELPER_NAME;
  }
}

export function savePersonalHelperName(
  name: string,
  storage?: Pick<Storage, 'setItem'> | null
): string {
  const sanitized = sanitizePersonalHelperName(name);
  const target = resolveStorage(storage);
  if (target) {
    try {
      target.setItem(PERSONAL_HELPER_NAME_STORAGE_KEY, sanitized);
    } catch {
      // ignore private-mode or quota storage errors
    }
  }
  return sanitized;
}

/**
 * Returns YYYY-MM-DD strictly in the user's LOCAL timezone (never UTC toISOString()),
 * preventing midnight drift across European/US timezones.
 */
export function getLocalDateKey(offsetDays = 0, baseDate: Date = new Date()): string {
  const local = new Date(
    baseDate.getFullYear(),
    baseDate.getMonth(),
    baseDate.getDate() + offsetDays
  );
  const yyyy = local.getFullYear();
  const mm = String(local.getMonth() + 1).padStart(2, '0');
  const dd = String(local.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function formatBriefDateLabel(baseDate: Date = new Date()): string {
  return baseDate.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });
}

function plural(count: number, singular: string, pluralWord?: string): string {
  return `${count} ${count === 1 ? singular : pluralWord || `${singular}s`}`;
}

export function buildPersonalHelperBrief(input: PersonalHelperBriefInput): PersonalHelperBrief {
  const now = input.now ?? new Date();
  const helperName = sanitizePersonalHelperName(input.helperName);
  const todayKey = getLocalDateKey(0, now);
  const tomorrowKey = getLocalDateKey(1, now);
  const dateLabel = formatBriefDateLabel(now);

  const dueReminders = Array.isArray(input.dueReminders) ? input.dueReminders : [];
  const activeScripts = (Array.isArray(input.scripts) ? input.scripts : []).filter(
    (s) => !s.archived
  );
  const carousels = Array.isArray(input.carousels) ? input.carousels : [];
  const calendarItems = Array.isArray(input.calendarItems) ? input.calendarItems : [];

  const readyScripts = activeScripts.filter((s) => s.productionStage === 'scripted');

  const todayTasks = calendarItems
    .filter((item) => item.dateKey === todayKey)
    .sort((a, b) => Number(a.completed) - Number(b.completed));

  const incompleteTodayTasks = todayTasks.filter((t) => !t.completed);

  const carriedOverTasks = calendarItems
    .filter((item) => Boolean(item.dateKey) && item.dateKey < todayKey && !item.completed)
    .sort((a, b) => b.dateKey.localeCompare(a.dateKey));

  const tomorrowTasks = calendarItems
    .filter((item) => item.dateKey === tomorrowKey)
    .sort((a, b) => Number(a.completed) - Number(b.completed));

  // Local-timezone Monday–Sunday window for weekly posting goal readout
  const jsDay = now.getDay(); // 0 (Sun) .. 6 (Sat)
  const daysSinceMonday = (jsDay + 6) % 7;
  const weekStartKey = getLocalDateKey(-daysSinceMonday, now);
  const weekEndKey = getLocalDateKey(6 - daysSinceMonday, now);
  const rawGoal = input.weeklyPostingGoal;
  const weeklyGoalCount =
    typeof rawGoal === 'number' && Number.isFinite(rawGoal) && rawGoal >= 1
      ? Math.min(14, Math.round(rawGoal))
      : null;
  let weeklyGoalStatus: PersonalHelperWeeklyGoalStatus | undefined;
  if (weeklyGoalCount !== null) {
    const plannedPostsThisWeek = calendarItems.filter(
      (item) =>
        Boolean(item.dateKey) &&
        item.dateKey >= weekStartKey &&
        item.dateKey <= weekEndKey &&
        item.category === 'post'
    ).length;
    weeklyGoalStatus = {
      plannedPostsThisWeek,
      weeklyPostingGoal: weeklyGoalCount,
      weekStartKey,
      weekEndKey,
      label: `${plannedPostsThisWeek} / ${weeklyGoalCount} planned this week`,
    };
  }

  const hasQualifiedWinner = Boolean(
    input.pulseWinner?.reel &&
      (input.pulseWinner.outlierRatio === null || input.pulseWinner.outlierRatio >= 1.5)
  );
  const winnerReel = hasQualifiedWinner ? input.pulseWinner!.reel : null;
  const winnerRatio = hasQualifiedWinner ? input.pulseWinner!.outlierRatio : null;

  // Build top 1-2 prioritized Next Best Moves
  const nextBestMoves: PersonalHelperMove[] = [];

  if (readyScripts.length > 0) {
    const topScript = readyScripts[0];
    const cleanScriptTitle = stripMarkdownForPreview(topScript.title) || 'Untitled script';
    nextBestMoves.push({
      id: `move-film-${topScript.id}`,
      title: `Film "${cleanScriptTitle}"`,
      detail: `${plural(readyScripts.length, 'script')} ready to film in Pipeline.`,
      ctaLabel: 'Open Teleprompter',
      action: 'open-teleprompter',
      scriptId: topScript.id,
    });
  }

  if (winnerReel && nextBestMoves.length < 2) {
    const winnerTitle =
      stripMarkdownForPreview(
        winnerReel.customTitle ||
          winnerReel.aiTopicTitle ||
          winnerReel.title ||
          `Reel ${winnerReel.shortcode}`
      ) || `Reel ${winnerReel.shortcode}`;
    const ratioStr =
      typeof winnerRatio === 'number' && winnerRatio >= 1.5
        ? `${winnerRatio.toFixed(1)}x median outlier`
        : 'top performing Reel';
    nextBestMoves.push({
      id: `move-winner-${winnerReel.shortcode}`,
      title: `Replicate "${winnerTitle}"`,
      detail: `Your ${ratioStr} on My Channel Pulse is ready for a fresh Studio sequel.`,
      ctaLabel: 'Replicate in Studio',
      action: 'replicate-winner',
      winnerShortcode: winnerReel.shortcode,
    });
  }

  if (dueReminders.length > 0 && nextBestMoves.length < 2) {
    const topNote = dueReminders[0];
    const cleanNoteTitle =
      stripMarkdownForPreview(topNote.title) ||
      stripMarkdownForPreview(topNote.content).slice(0, 64) ||
      'Quick Note';
    nextBestMoves.push({
      id: `move-note-${topNote.id}`,
      title: `Turn "${cleanNoteTitle}" into content`,
      detail: `${plural(dueReminders.length, 'reminder')} due now in Quick Notes.`,
      ctaLabel: 'Build in Studio',
      action: 'build-note',
      noteId: topNote.id,
    });
  }

  if (todayTasks.length === 0 && nextBestMoves.length < 2) {
    nextBestMoves.push({
      id: 'move-plan-today',
      title: 'Map 1–3 realistic blocks for today',
      detail:
        tomorrowTasks.length > 0
          ? `Today's schedule is open · ${plural(tomorrowTasks.length, 'item')} planned tomorrow.`
          : 'Lock in one filming, scripting, or editing block so momentum stays automatic.',
      ctaLabel: 'Plan Today',
      action: 'plan-today',
    });
  }

  if (!input.hasBrandDna && nextBestMoves.length < 2) {
    nextBestMoves.push({
      id: 'move-complete-dna',
      title: 'Complete your Creator DNA',
      detail: 'Add your positioning, offer, and voice so every script & brief matches your channel.',
      ctaLabel: 'Complete DNA',
      action: 'complete-dna',
    });
  }

  // Compute live 1-line dynamic headline cue (zero AI latency)
  const isBrandNewWorkspace =
    dueReminders.length === 0 &&
    activeScripts.length === 0 &&
    carousels.length === 0 &&
    calendarItems.length === 0 &&
    !winnerReel &&
    !hasCustomPersonalHelperName(helperName);

  const tomorrowShootCount = tomorrowTasks.filter((t) => t.category === 'film').length;
  const tomorrowPreview =
    tomorrowTasks.length > 0
      ? tomorrowShootCount > 0
        ? `Tomorrow: ${plural(tomorrowShootCount, 'shoot')} planned`
        : `Tomorrow: ${plural(tomorrowTasks.length, 'item')} planned`
      : '';

  let headlineCue: string;
  if (isBrandNewWorkspace) {
    headlineCue = 'Tap to set my name & plan your first move';
  } else if (readyScripts.length > 0 && dueReminders.length > 0) {
    headlineCue = `${plural(readyScripts.length, 'script')} ready to film · ${plural(dueReminders.length, 'reminder')} due`;
  } else if (carriedOverTasks.length > 0 && winnerReel) {
    headlineCue = `${plural(carriedOverTasks.length, 'carried-over task')} · Winner ready to replicate`;
  } else if (incompleteTodayTasks.length > 0 && tomorrowPreview) {
    headlineCue = `${plural(incompleteTodayTasks.length, 'task')} today · ${tomorrowPreview}`;
  } else if (dueReminders.length > 0) {
    headlineCue = `${plural(dueReminders.length, 'reminder')} due${
      incompleteTodayTasks.length > 0 ? ` · ${plural(incompleteTodayTasks.length, 'task')} today` : ''
    }`;
  } else if (readyScripts.length > 0) {
    headlineCue = `${plural(readyScripts.length, 'script')} ready to film${
      tomorrowPreview ? ` · ${tomorrowPreview}` : ''
    }`;
  } else if (carriedOverTasks.length > 0) {
    headlineCue = `${plural(carriedOverTasks.length, 'carried-over task')} to review`;
  } else if (incompleteTodayTasks.length > 0) {
    headlineCue = `${plural(incompleteTodayTasks.length, 'task')} scheduled today`;
  } else if (winnerReel) {
    headlineCue = `Pulse winner ready to replicate${tomorrowPreview ? ` · ${tomorrowPreview}` : ''}`;
  } else if (tomorrowPreview) {
    headlineCue = `All clear today · ${tomorrowPreview}`;
  } else {
    headlineCue = 'All clear — tap for your next move';
  }

  const badgeCount = dueReminders.length + incompleteTodayTasks.length;
  const hasUrgentPulse = dueReminders.length > 0 || readyScripts.length > 0;

  // Structured plain-text brief for `Ask [Name] ->` unified AI Agent handoff
  const cleanHeadlineCue = stripMarkdownForPreview(headlineCue);
  const briefLines: string[] = [
    `Personal Assistant Identity: ${helperName}`,
    `Date: ${dateLabel} (${todayKey})`,
    `Status Summary: ${cleanHeadlineCue}`,
  ];
  if (nextBestMoves.length > 0) {
    briefLines.push(
      `Next Best Moves:\n${nextBestMoves.map((m, idx) => `${idx + 1}. ${m.title} — ${m.detail}`).join('\n')}`
    );
  }
  if (incompleteTodayTasks.length > 0) {
    briefLines.push(
      `Today's Tasks (${incompleteTodayTasks.length}): ${incompleteTodayTasks
        .slice(0, 5)
        .map((t) => `[${t.category}] ${stripMarkdownForPreview(t.title)}`)
        .join('; ')}`
    );
  }
  if (carriedOverTasks.length > 0) {
    briefLines.push(
      `Carried-Over Tasks (${carriedOverTasks.length}): ${carriedOverTasks
        .slice(0, 4)
        .map((t) => `${t.dateKey}: ${stripMarkdownForPreview(t.title)}`)
        .join('; ')}`
    );
  }
  if (dueReminders.length > 0) {
    briefLines.push(
      `Due Quick Note Reminders (${dueReminders.length}): ${dueReminders
        .slice(0, 4)
        .map((n) => stripMarkdownForPreview(n.title || n.content))
        .join('; ')}`
    );
  }
  if (readyScripts.length > 0) {
    briefLines.push(
      `Scripts Ready to Film (${readyScripts.length}): ${readyScripts
        .slice(0, 4)
        .map((s) => stripMarkdownForPreview(s.title))
        .join('; ')}`
    );
  }
  if (weeklyGoalStatus) {
    briefLines.push(`Weekly Posting Goal: ${stripMarkdownForPreview(weeklyGoalStatus.label)}`);
  }
  if (Array.isArray(input.preferredFilmingDays) && input.preferredFilmingDays.length > 0) {
    briefLines.push(`Preferred Filming Days: ${input.preferredFilmingDays.join(', ')}`);
  }
  if (tomorrowTasks.length > 0) {
    briefLines.push(
      `Tomorrow (${tomorrowKey}) Heads-Up (${tomorrowTasks.length}): ${tomorrowTasks
        .slice(0, 5)
        .map((t) => `[${t.category}] ${stripMarkdownForPreview(t.title)}`)
        .join('; ')}`
    );
  }

  return {
    helperName,
    todayKey,
    tomorrowKey,
    dateLabel,
    headlineCue: cleanHeadlineCue,
    badgeCount,
    hasUrgentPulse,
    nextBestMoves,
    todayTasks,
    carriedOverTasks,
    tomorrowTasks,
    readyScriptsCount: readyScripts.length,
    ...(weeklyGoalStatus ? { weeklyGoalStatus } : {}),
    chatBriefContext: briefLines.join('\n'),
  };
}
