export interface ScrapeCreatorsTelemetrySnapshot {
  api_calls_made: number;
  cache_hits_count: number;
  credits_saved_est: number;
}

export interface SystemHealthSnapshot {
  ok: boolean;
  supabaseOk: boolean;
  supabaseError?: string | null;
  r2Ok: boolean;
  r2Mode?: string | null;
  r2Bucket?: string | null;
  r2PublicBaseUrl?: string | null;
  r2Error?: string | null;
  scrapeCreatorsOk: boolean;
  scrapeCreatorsTelemetry?: ScrapeCreatorsTelemetrySnapshot | null;
  geminiOk?: boolean;
  checkedAt?: string | null;
}

export type OverallSystemStatus =
  | 'healthy'
  | 'degraded'
  | 'offline'
  | 'checking'
  | 'auth-required';

export function normalizeSystemHealthSnapshot(
  raw: Record<string, unknown> | null | undefined,
  nowIso: string = new Date().toISOString()
): SystemHealthSnapshot {
  const supabaseOk = Boolean(raw?.supabaseOk);
  const r2Ok = Boolean(raw?.r2Ok);
  // Server endpoint /api/reels/health returns `scrapeCreatorsConfigured`; accept either key.
  const scrapeCreatorsOk = Boolean(raw?.scrapeCreatorsOk ?? raw?.scrapeCreatorsConfigured);
  const geminiOk = raw?.geminiOk !== undefined ? Boolean(raw.geminiOk) : true;
  const ok =
    raw?.ok !== undefined
      ? Boolean(raw.ok)
      : supabaseOk && r2Ok && scrapeCreatorsOk && geminiOk;

  const rawTelemetry =
    raw?.scrapeCreatorsTelemetry && typeof raw.scrapeCreatorsTelemetry === 'object'
      ? (raw.scrapeCreatorsTelemetry as Record<string, unknown>)
      : null;

  return {
    ok,
    supabaseOk,
    supabaseError: typeof raw?.supabaseError === 'string' ? raw.supabaseError : null,
    r2Ok,
    r2Mode: typeof raw?.r2Mode === 'string' ? raw.r2Mode : null,
    r2Bucket: typeof raw?.r2Bucket === 'string' ? raw.r2Bucket : null,
    r2PublicBaseUrl: typeof raw?.r2PublicBaseUrl === 'string' ? raw.r2PublicBaseUrl : null,
    r2Error: typeof raw?.r2Error === 'string' ? raw.r2Error : null,
    scrapeCreatorsOk,
    ...(rawTelemetry
      ? {
          scrapeCreatorsTelemetry: {
            api_calls_made: Number(rawTelemetry.api_calls_made) || 0,
            cache_hits_count: Number(rawTelemetry.cache_hits_count) || 0,
            credits_saved_est: Number(rawTelemetry.credits_saved_est) || 0,
          },
        }
      : {}),
    geminiOk,
    checkedAt:
      typeof raw?.checkedAt === 'string' && raw.checkedAt.trim()
        ? raw.checkedAt
        : nowIso,
  };
}

export function deriveOverallHealthStatus(
  health: SystemHealthSnapshot | null,
  loading: boolean,
  authRequired = false
): OverallSystemStatus {
  if (!health && loading) return 'checking';
  if (authRequired && !health) return 'auth-required';
  if (!health) return 'offline';
  if (health.supabaseOk && health.r2Ok && health.scrapeCreatorsOk) return 'healthy';
  if (health.supabaseOk || health.r2Ok || health.scrapeCreatorsOk) return 'degraded';
  return 'offline';
}
