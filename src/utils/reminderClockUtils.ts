import type { IdeaNote } from '../types/script';
import { getDueReminderNotes } from './notesUtils';

/**
 * Counts unimplemented IdeaNotes that have a valid scheduled `remindAt` timestamp.
 * Used to skip starting the background reminder interval entirely when 0 reminders exist.
 */
export function countActiveScheduledReminders(notes: readonly IdeaNote[]): number {
  let count = 0;
  for (const note of notes) {
    if (!note || note.status === 'implemented') continue;
    if (!note.remindAt) continue;
    const parsed = Date.parse(note.remindAt);
    if (Number.isFinite(parsed)) {
      count += 1;
    }
  }
  return count;
}

/**
 * Produces a stable signature of currently due reminder IDs so parent workspace state
 * only re-renders when a reminder actually crosses its due threshold or changes.
 */
export function computeDueReminderSignature(
  notes: readonly IdeaNote[],
  nowMs: number = Date.now()
): string {
  const due = getDueReminderNotes(notes as IdeaNote[], nowMs);
  if (due.length === 0) return '';
  return due.map((n) => `${n.id}:${n.remindAt || ''}`).join('|');
}

export interface ReminderClockSchedulerOptions {
  activeRemindersCount: number;
  intervalMs?: number;
  isVisible: boolean;
  onTick: (nowMs: number) => void;
  nowFn?: () => number;
  setIntervalFn?: (cb: () => void, ms: number) => ReturnType<typeof setInterval>;
  clearIntervalFn?: (id: ReturnType<typeof setInterval>) => void;
}

export interface ReminderClockSchedulerController {
  update: (next: { activeRemindersCount?: number; isVisible?: boolean }) => void;
  isTimerRunning: () => boolean;
  destroy: () => void;
}

/**
 * Pure scheduler for the 30s reminder ticker.
 * Never starts a setInterval when `activeRemindersCount === 0` or while the page is hidden.
 */
export function createReminderClockScheduler(
  options: ReminderClockSchedulerOptions
): ReminderClockSchedulerController {
  const intervalMs = options.intervalMs ?? 30_000;
  const nowFn = options.nowFn ?? (() => Date.now());
  const setIntervalFn = options.setIntervalFn ?? ((cb, ms) => globalThis.setInterval(cb, ms));
  const clearIntervalFn = options.clearIntervalFn ?? ((id) => globalThis.clearInterval(id));

  let activeCount = Math.max(0, options.activeRemindersCount);
  let visible = options.isVisible;
  let timerId: ReturnType<typeof setInterval> | null = null;
  let destroyed = false;

  const stopTimer = () => {
    if (timerId !== null) {
      clearIntervalFn(timerId);
      timerId = null;
    }
  };

  const syncTimer = () => {
    if (destroyed) {
      stopTimer();
      return;
    }
    const shouldRun = activeCount > 0 && visible;
    if (shouldRun && timerId === null) {
      timerId = setIntervalFn(() => {
        if (!destroyed && activeCount > 0 && visible) {
          options.onTick(nowFn());
        }
      }, intervalMs);
    } else if (!shouldRun && timerId !== null) {
      stopTimer();
    }
  };

  syncTimer();

  return {
    update(next) {
      if (destroyed) return;
      const wasHidden = !visible;
      if (typeof next.activeRemindersCount === 'number') {
        activeCount = Math.max(0, next.activeRemindersCount);
      }
      if (typeof next.isVisible === 'boolean') {
        visible = next.isVisible;
      }
      syncTimer();
      if (wasHidden && visible && activeCount > 0) {
        options.onTick(nowFn());
      }
    },
    isTimerRunning() {
      return timerId !== null;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stopTimer();
    },
  };
}
