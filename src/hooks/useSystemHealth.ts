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
  resetCount: number;
  summary: ScrapeCreatorsPoolSummary | null;
  error: string | null;
}

export function useSystemHealth(pollIntervalMs = 60_000, enabled = true) {
  const [health, setHealth] = useState<SystemHealthSnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(enabled);
  const [syncingKeys, setSyncingKeys] = useState<boolean>(false);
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
      const res = await aiFetch('/api/system/scrapecreators/sync-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resetExhausted: true }),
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
          error: 'Authentication required to sync keys.',
        };
      }
      const raw = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      const summary = normalizeScrapeCreatorsPoolSummary(raw.scrapeCreatorsPool);
      if (!res.ok) {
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
              : `Key sync failed (${res.status})`,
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
        resetCount: Number(raw.resetCount) || 0,
        summary,
        error: typeof raw.error === 'string' ? raw.error : null,
      };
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
  }, [enabled]);

  useEffect(() => {
    if (!enabled) {
      setAuthRequired(true);
      setLoading(false);
      return;
    }
    void refresh();
    if (pollIntervalMs <= 0) return;
    const timer = window.setInterval(() => {
      void refresh();
    }, pollIntervalMs);
    return () => window.clearInterval(timer);
  }, [refresh, pollIntervalMs, enabled]);

  return {
    health,
    loading,
    syncingKeys,
    error,
    status: deriveOverallHealthStatus(health, loading, authRequired),
    refresh,
    syncScrapeCreatorsKeys,
  };
}
