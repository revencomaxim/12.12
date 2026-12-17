import React, { useEffect, useMemo, useRef } from 'react';
import type { IdeaNote } from '../types/script';
import {
  computeDueReminderSignature,
  countActiveScheduledReminders,
  createReminderClockScheduler,
} from '../utils/reminderClockUtils';

interface ActiveReminderClockProps {
  ideaNotes: IdeaNote[];
  /** Called ONLY when the set of due reminders actually changes, eliminating root 30s re-renders */
  onDueRemindersChanged: (nowMs: number) => void;
}

/**
 * Isolated reminder clock component that lives outside root App state churn.
 * - Starts ZERO intervals when there are 0 scheduled reminders.
 * - Pauses automatically when the document is hidden.
 * - Only notifies App.tsx when a reminder actually crosses its due timestamp.
 */
export const ActiveReminderClock: React.FC<ActiveReminderClockProps> = React.memo(
  ({ ideaNotes, onDueRemindersChanged }) => {
    const activeRemindersCount = useMemo(
      () => countActiveScheduledReminders(ideaNotes),
      [ideaNotes]
    );
    const notesRef = useRef(ideaNotes);
    notesRef.current = ideaNotes;

    const onDueChangedRef = useRef(onDueRemindersChanged);
    onDueChangedRef.current = onDueRemindersChanged;

    const lastDueSignatureRef = useRef<string>(
      computeDueReminderSignature(ideaNotes, Date.now())
    );

    useEffect(() => {
      // Keep baseline signature synced whenever notes mutate directly
      lastDueSignatureRef.current = computeDueReminderSignature(ideaNotes, Date.now());
    }, [ideaNotes]);

    useEffect(() => {
      if (activeRemindersCount === 0) return;

      const checkDue = (nowMs: number) => {
        const nextSignature = computeDueReminderSignature(notesRef.current, nowMs);
        if (nextSignature !== lastDueSignatureRef.current) {
          lastDueSignatureRef.current = nextSignature;
          onDueChangedRef.current(nowMs);
        }
      };

      const isDocVisible = () =>
        typeof document === 'undefined' ? true : document.visibilityState !== 'hidden';

      const scheduler = createReminderClockScheduler({
        activeRemindersCount,
        intervalMs: 30_000,
        isVisible: isDocVisible(),
        onTick: checkDue,
      });

      const handleVisibilityChange = () => {
        scheduler.update({ isVisible: isDocVisible() });
      };
      const handleFocus = () => {
        if (isDocVisible()) {
          checkDue(Date.now());
        }
      };

      document.addEventListener('visibilitychange', handleVisibilityChange);
      window.addEventListener('focus', handleFocus);

      return () => {
        scheduler.destroy();
        document.removeEventListener('visibilitychange', handleVisibilityChange);
        window.removeEventListener('focus', handleFocus);
      };
    }, [activeRemindersCount]);

    return null;
  }
);

ActiveReminderClock.displayName = 'ActiveReminderClock';
