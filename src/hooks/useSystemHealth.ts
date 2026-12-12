import { useCallback, useEffect, useState } from 'react';
import { aiFetch } from '../utils/aiClientUtils';
import {
  deriveOverallHealthStatus,
  normalizeSystemHealthSnapshot,
  type OverallSystemStatus,
  type SystemHealthSnapshot,
} from '../utils/systemHealthUtils';

export { deriveOverallHealthStatus, normalizeSystemHealthSnapshot };
export type { OverallSystemStatus, SystemHealthSnapshot };

export function useSystemHealth(pollIntervalMs = 60_000, enabled = true) {
  const [health, setHealth] = useState<SystemHealthSnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(enabled);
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
    error,
    status: deriveOverallHealthStatus(health, loading, authRequired),
    refresh,
  };
}
