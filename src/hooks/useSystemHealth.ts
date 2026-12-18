import { useCallback, useEffect, useState } from 'react';
import { aiFetch } from '../utils/aiClientUtils';
import {
  deriveOverallHealthStatus,
  normalizeScrapeCreatorsPoolSummary,
  normalizeSystemHealthSnapshot,
  type MaskedScrapeCreatorsKeyMetrics,
  type OverallSystemStatus,
  type ScrapeCreatorsPoolSummary,
  type SystemHealthSnapshot,
} from '../utils/systemHealthUtils';

export { deriveOverallHealthStatus, normalizeSystemHealthSnapshot };
export type {
  MaskedScrapeCreatorsKeyMetrics,
  OverallSystemStatus,
  ScrapeCreatorsPoolSummary,
  SystemHealthSnapshot,
};

export interface ScrapeCreatorsSyncResult {
  ok: boolean;
  syncedFromDoppler: boolean;
  addedCount: number;
  prunedCount: number;
  prunedDeadCount?: number;
  dopplerDeletedCount?: number;
  resetCount: number;
  summary: ScrapeCreatorsPoolSummary | null;
  error: string | null;
}

export function useSystemHealth(pollIntervalMs = 60_000, enabled = true) {
  const [health, setHealth] = useState<SystemHealthSnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(enabled);
  const [syncingKeys, setSyncingKeys] = useState<boolean>(false);
  const [checkingKeys, setCheckingKeys] = useState<boolean>(false);
  const [pruningKeys, setPruningKeys] = useState<boolean>(false);
  const [authRequired, setAuthRequired] = useState<boolean>(!enabled);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!enabled) {
      setAuthRequired(true);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await aiFetch('/api/reels/health', { method: 'GET' });
      if (res.status === 401 || res.status === 403) {
        setAuthRequired(true);
        setHealth(null);
        setError(null);
        return;
      }
      if (!res.ok) {
        throw new Error(`Health check failed (${res.status})`);
      }
      const raw = (await res.json()) as Record<string, unknown>;
      setAuthRequired(false);
      setHealth(normalizeSystemHealthSnapshot(raw));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Health check failed');
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  const applyPoolKeyMutationResult = useCallback(
    async (
      endpoint: string,
      bodyPayload?: Record<string, unknown>
    ): Promise<ScrapeCreatorsSyncResult> => {
      const res = await aiFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: bodyPayload ? JSON.stringify(bodyPayload) : undefined,
      });
      if (res.status === 401 || res.status === 403) {
        setAuthRequired(true);
        return {
          ok: false,
          syncedFromDoppler: false,
          addedCount: 0,
          prunedCount: 0,
          resetCount: 0,
          summary: null,
          error: 'Authentication required to inspect or sync keys.',
        };
      }
      const raw = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      const summary = normalizeScrapeCreatorsPoolSummary(raw.scrapeCreatorsPool);
      if (!res.ok) {
        if (summary) {
          setHealth((prev) =>
            prev
              ? {
                  ...prev,
                  scrapeCreatorsPool: summary,
                  checkedAt: new Date().toISOString(),
                }
              : prev
          );
        }
        return {
          ok: false,
          syncedFromDoppler: false,
          addedCount: 0,
          prunedCount: 0,
          resetCount: 0,
          summary,
          error:
            typeof raw.error === 'string' && raw.error
              ? raw.error
              : `Request failed (${res.status})`,
        };
      }

      const nextScrapeCreatorsOk =
        raw.scrapeCreatorsOk !== undefined
          ? Boolean(raw.scrapeCreatorsOk)
          : Boolean(
              summary &&
                summary.totalKeys > 0 &&
                (summary.activeKeys > 0 || summary.rateLimitedKeys > 0)
            );

      setHealth((prev) => {
        if (!prev) return prev;
        const nextOk =
          prev.supabaseOk && prev.r2Ok && nextScrapeCreatorsOk && prev.geminiOk !== false;
        return {
          ...prev,
          ok: nextOk,
          scrapeCreatorsOk: nextScrapeCreatorsOk,
          scrapeCreatorsPool: summary ?? prev.scrapeCreatorsPool,
          checkedAt: new Date().toISOString(),
        };
      });

      return {
        ok: true,
        syncedFromDoppler: Boolean(raw.syncedFromDoppler),
        addedCount: Number(raw.addedCount) || 0,
        prunedCount: Number(raw.prunedCount) || 0,
        prunedDeadCount: Number(raw.prunedDeadCount) || 0,
        dopplerDeletedCount: Number(raw.dopplerDeletedCount) || 0,
        resetCount: Number(raw.resetCount) || 0,
        summary,
        error: typeof raw.error === 'string' ? raw.error : null,
      };
    },
    []
  );

  const syncScrapeCreatorsKeys = useCallback(async (): Promise<ScrapeCreatorsSyncResult> => {
    if (!enabled) {
      return {
        ok: false,
        syncedFromDoppler: false,
        addedCount: 0,
        prunedCount: 0,
        resetCount: 0,
        summary: null,
        error: 'Sign in or start a studio session first.',
      };
    }
    setSyncingKeys(true);
    try {
      return await applyPoolKeyMutationResult('/api/system/scrapecreators/sync-keys', {
        resetExhausted: true,
      });
    } catch (err) {
      return {
        ok: false,
        syncedFromDoppler: false,
        addedCount: 0,
        prunedCount: 0,
        resetCount: 0,
        summary: null,
        error: err instanceof Error ? err.message : 'Failed to sync ScrapeCreators keys.',
      };
    } finally {
      setSyncingKeys(false);
    }
  }, [enabled, applyPoolKeyMutationResult]);

  const checkScrapeCreatorsKeys = useCallback(async (): Promise<ScrapeCreatorsSyncResult> => {
    if (!enabled) {
      return {
        ok: false,
        syncedFromDoppler: false,
        addedCount: 0,
        prunedCount: 0,
        resetCount: 0,
        summary: null,
        error: 'Sign in or start a studio session first.',
      };
    }
    setCheckingKeys(true);
    try {
      return await applyPoolKeyMutationResult('/api/system/scrapecreators/check-keys');
    } catch (err) {
      return {
        ok: false,
        syncedFromDoppler: false,
        addedCount: 0,
        prunedCount: 0,
        resetCount: 0,
        summary: null,
        error: err instanceof Error ? err.message : 'Failed to verify ScrapeCreators keys.',
      };
    } finally {
      setCheckingKeys(false);
    }
  }, [enabled, applyPoolKeyMutationResult]);

  const pruneDeadScrapeCreatorsKeys = useCallback(async (): Promise<ScrapeCreatorsSyncResult> => {
    if (!enabled) {
      return {
        ok: false,
        syncedFromDoppler: false,
        addedCount: 0,
        prunedCount: 0,
        prunedDeadCount: 0,
        dopplerDeletedCount: 0,
        resetCount: 0,
        summary: null,
        error: 'Sign in or start a studio session first.',
      };
    }
    setPruningKeys(true);
    try {
      return await applyPoolKeyMutationResult('/api/system/scrapecreators/prune-dead-keys');
    } catch (err) {
      return {
        ok: false,
        syncedFromDoppler: false,
        addedCount: 0,
        prunedCount: 0,
        prunedDeadCount: 0,
        dopplerDeletedCount: 0,
        resetCount: 0,
        summary: null,
        error: err instanceof Error ? err.message : 'Failed to prune dead ScrapeCreators keys.',
      };
    } finally {
      setPruningKeys(false);
    }
  }, [enabled, applyPoolKeyMutationResult]);

  useEffect(() => {
    if (!enabled) {
      setAuthRequired(true);
      setLoading(false);
      return;
    }

    const isVisible = () =>
      typeof document === 'undefined' ? true : document.visibilityState === 'visible';

    let timer: number | null = null;

    const stopPolling = () => {
      if (timer !== null) {
        window.clearInterval(timer);
        timer = null;
      }
    };

    const startPolling = () => {
      if (pollIntervalMs <= 0 || timer !== null || !isVisible()) return;
      timer = window.setInterval(() => {
        if (!isVisible()) {
          stopPolling();
          return;
        }
        void refresh();
      }, pollIntervalMs);
    };

    if (isVisible()) {
      void refresh();
      startPolling();
    }

    const handleVisibilityChange = () => {
      if (isVisible()) {
        void refresh();
        startPolling();
      } else {
        stopPolling();
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    return () => {
      stopPolling();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [refresh, pollIntervalMs, enabled]);

  return {
    health,
    loading,
    syncingKeys,
    checkingKeys,
    pruningKeys,
    error,
    status: deriveOverallHealthStatus(health, loading, authRequired),
    refresh,
    syncScrapeCreatorsKeys,
    checkScrapeCreatorsKeys,
    pruneDeadScrapeCreatorsKeys,
  };
}
