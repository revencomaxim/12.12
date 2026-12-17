export interface RadarFlushSchedulerOptions {
  intervalMs?: number;
  isActiveTab: boolean;
  isVisible: boolean;
  onFlush: () => void;
  onPauseOrDeactivate?: () => void;
  setIntervalFn?: (cb: () => void, ms: number) => ReturnType<typeof setInterval>;
  clearIntervalFn?: (id: ReturnType<typeof setInterval>) => void;
}

export interface RadarFlushSchedulerController {
  updateState: (next: { isActiveTab?: boolean; isVisible?: boolean }) => void;
  flushNow: () => void;
  isTimerRunning: () => boolean;
  destroy: () => void;
}

/**
 * Pure, framework-agnostic scheduler for VideoRadar impression & seen-ID flushing.
 * Guarantees ZERO background 4s interval ticks when VideoRadar is inactive or hidden,
 * while flushing once immediately on active -> inactive, visible -> hidden, or teardown.
 */
export function createRadarFlushScheduler(
  options: RadarFlushSchedulerOptions
): RadarFlushSchedulerController {
  const intervalMs = options.intervalMs ?? 4000;
  const setIntervalFn = options.setIntervalFn ?? ((cb, ms) => globalThis.setInterval(cb, ms));
  const clearIntervalFn = options.clearIntervalFn ?? ((id) => globalThis.clearInterval(id));

  let activeTab = options.isActiveTab;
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
    const shouldRun = activeTab && visible;
    if (shouldRun && timerId === null) {
      timerId = setIntervalFn(() => {
        if (!destroyed && activeTab && visible) {
          options.onFlush();
        }
      }, intervalMs);
    } else if (!shouldRun && timerId !== null) {
      stopTimer();
    }
  };

  syncTimer();

  return {
    updateState(next) {
      if (destroyed) return;
      const wasActive = activeTab;
      const wasVisible = visible;
      if (typeof next.isActiveTab === 'boolean') activeTab = next.isActiveTab;
      if (typeof next.isVisible === 'boolean') visible = next.isVisible;

      const deactivated = wasActive && !activeTab;
      const hiddenWhileActive = activeTab && wasVisible && !visible;
      syncTimer();

      if (deactivated || hiddenWhileActive) {
        options.onPauseOrDeactivate?.();
        options.onFlush();
      }
    },
    flushNow() {
      if (destroyed) return;
      options.onPauseOrDeactivate?.();
      options.onFlush();
    },
    isTimerRunning() {
      return timerId !== null;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stopTimer();
      options.onPauseOrDeactivate?.();
      options.onFlush();
    },
  };
}
