import { ScriptBlueprint } from '../types/script';
import {
  countSpokenWords,
  estimateDurationSeconds,
  evaluatePacing,
  getWordBudgetForSeconds,
  parseTargetSeconds,
} from './scriptUtils';

export const DEFAULT_CALENDAR_DAYS = 30;
export const DEFAULT_TARGET_SECONDS_PER_DAY = 40;

export interface ScriptDurationBreakdownItem {
  id: string;
  dayNumber: number;
  title: string;
  spokenWords: number;
  estimatedSeconds: number;
  targetSeconds: number;
  pacingStatus: 'tight' | 'on-target' | 'long';
}

export interface CalendarVolumeSummary {
  activeScriptCount: number;
  calendarDays: number;
  remainingSlots: number;
  calendarCoveragePercent: number;
  totalEstimatedSeconds: number;
  totalTargetSeconds: number;
  monthlyTargetSeconds: number;
  remainingTargetSeconds: number;
  volumeProgressPercent: number;
  averageScriptSeconds: number;
  averageTargetSeconds: number;
  totalSpokenWords: number;
  onTargetCount: number;
  shortCount: number;
  longCount: number;
  statusLabel: string;
  breakdown: ScriptDurationBreakdownItem[];
}

export function formatDurationCompact(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  if (safe < 60) {
    return `${safe}s`;
  }
  if (safe < 3600) {
    const mins = Math.floor(safe / 60);
    const secs = safe % 60;
    return `${mins}m ${String(secs).padStart(2, '0')}s`;
  }
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  return `${hrs}h ${String(mins).padStart(2, '0')}m`;
}

export function calculateCalendarVolumeSummary(
  scripts: ScriptBlueprint[],
  options?: {
    calendarDays?: number;
    defaultSecondsPerDay?: number;
  }
): CalendarVolumeSummary {
  const calendarDays = Math.max(1, Math.round(options?.calendarDays ?? DEFAULT_CALENDAR_DAYS));
  const defaultSecondsPerDay = Math.max(
    10,
    Math.round(options?.defaultSecondsPerDay ?? DEFAULT_TARGET_SECONDS_PER_DAY)
  );
  const monthlyTargetSeconds = calendarDays * defaultSecondsPerDay;

  let totalEstimatedSeconds = 0;
  let totalTargetSeconds = 0;
  let totalSpokenWords = 0;
  let onTargetCount = 0;
  let shortCount = 0;
  let longCount = 0;

  const breakdown: ScriptDurationBreakdownItem[] = scripts.map((script) => {
    const spokenWords = countSpokenWords(script.timeline ?? []);
    const estimatedSeconds = estimateDurationSeconds(spokenWords);
    const targetSeconds = parseTargetSeconds(script.targetLength);
    const [minWords, maxWords] = getWordBudgetForSeconds(targetSeconds);
    const pacing = evaluatePacing(spokenWords, minWords, maxWords);

    totalEstimatedSeconds += estimatedSeconds;
    totalTargetSeconds += targetSeconds;
    totalSpokenWords += spokenWords;

    if (pacing.status === 'on-target') onTargetCount += 1;
    else if (pacing.status === 'tight') shortCount += 1;
    else longCount += 1;

    return {
      id: script.id,
      dayNumber: script.dayNumber,
      title: script.title || 'Untitled Script',
      spokenWords,
      estimatedSeconds,
      targetSeconds,
      pacingStatus: pacing.status,
    };
  });

  breakdown.sort((a, b) => a.dayNumber - b.dayNumber);

  const activeScriptCount = scripts.length;
  const remainingSlots = Math.max(0, calendarDays - activeScriptCount);
  const calendarCoveragePercent = Math.min(
    100,
    Math.round((activeScriptCount / calendarDays) * 100)
  );
  const remainingTargetSeconds = Math.max(0, monthlyTargetSeconds - totalEstimatedSeconds);
  const volumeProgressPercent = Math.min(
    100,
    Math.round((totalEstimatedSeconds / monthlyTargetSeconds) * 100)
  );
  const averageScriptSeconds =
    activeScriptCount > 0 ? Math.round(totalEstimatedSeconds / activeScriptCount) : 0;
  const averageTargetSeconds =
    activeScriptCount > 0 ? Math.round(totalTargetSeconds / activeScriptCount) : defaultSecondsPerDay;

  let statusLabel = 'Building Calendar';
  if (activeScriptCount === 0) {
    statusLabel = 'No Active Scripts';
  } else if (activeScriptCount >= calendarDays) {
    statusLabel = '30-Day Slate Full';
  } else if (activeScriptCount >= Math.ceil(calendarDays / 2)) {
    statusLabel = 'Halfway Scheduled';
  }

  return {
    activeScriptCount,
    calendarDays,
    remainingSlots,
    calendarCoveragePercent,
    totalEstimatedSeconds,
    totalTargetSeconds,
    monthlyTargetSeconds,
    remainingTargetSeconds,
    volumeProgressPercent,
    averageScriptSeconds,
    averageTargetSeconds,
    totalSpokenWords,
    onTargetCount,
    shortCount,
    longCount,
    statusLabel,
    breakdown,
  };
}
