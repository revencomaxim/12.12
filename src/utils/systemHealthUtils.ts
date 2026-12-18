export interface ScrapeCreatorsTelemetrySnapshot {
  api_calls_made: number;
  cache_hits_count: number;
  credits_saved_est: number;
}

export type ScrapeCreatorsKeyStatus = 'active' | 'rate_limited' | 'exhausted';

export interface MaskedScrapeCreatorsKeyMetrics {
  label: string;
  maskedKey: string;
  status: ScrapeCreatorsKeyStatus;
  verifiedWorking?: boolean;
  remainingCredits?: number | null;
  lastVerifiedWorkingAt?: string | null;
  successCount: number;
  failCount: number;
  lastUsedAt: string | null;
  cooldownUntil: string | null;
  lastError: string | null;
}

export interface PrunedScrapeCreatorsKeyRecord {
  label: string;
  varName: string;
  maskedKey: string;
  reason: string;
  dopplerDeleted: boolean;
  dopplerNote: string | null;
  prunedAt: string;
}

export interface ScrapeCreatorsDopplerSyncDiagnostics {
  attempted: boolean;
  ok: boolean;
  reason?: string | null;
  lastSyncedAt?: string | null;
  project?: string | null;
  config?: string | null;
}

export interface ScrapeCreatorsPoolSummary {
  totalKeys: number;
  activeKeys: number;
  verifiedWorkingKeys?: number;
  rateLimitedKeys: number;
  coolingDownKeys?: number;
  exhaustedKeys: number;
  skippedExhaustedKeys?: number;
  prunedDeadKeysCount?: number;
  recentlyPrunedKeys?: PrunedScrapeCreatorsKeyRecord[];
  dopplerWriteWarning?: string | null;
  lastDopplerSyncAt: string | null;
  matchedEnvVarNames?: string[];
  dopplerSync?: ScrapeCreatorsDopplerSyncDiagnostics | null;
  keys: MaskedScrapeCreatorsKeyMetrics[];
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
  scrapeCreatorsPool?: ScrapeCreatorsPoolSummary | null;
  geminiOk?: boolean;
  checkedAt?: string | null;
}

export type OverallSystemStatus =
  | 'healthy'
  | 'degraded'
  | 'offline'
  | 'checking'
  | 'auth-required';

function normalizeKeyStatus(raw: unknown): ScrapeCreatorsKeyStatus {
  if (raw === 'rate_limited' || raw === 'exhausted') return raw;
  return 'active';
}

export function normalizeScrapeCreatorsPoolSummary(
  raw: unknown
): ScrapeCreatorsPoolSummary | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const rawKeys = Array.isArray(obj.keys) ? obj.keys : [];
  const keys: MaskedScrapeCreatorsKeyMetrics[] = rawKeys
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .map((entry) => ({
      label: typeof entry.label === 'string' && entry.label.trim() ? entry.label.trim() : 'KEY',
      maskedKey:
        typeof entry.maskedKey === 'string' && entry.maskedKey.trim()
          ? entry.maskedKey.trim()
          : '****',
      status: normalizeKeyStatus(entry.status),
      ...(typeof entry.verifiedWorking === 'boolean'
        ? { verifiedWorking: entry.verifiedWorking }
        : {}),
      ...(typeof entry.remainingCredits === 'number' && Number.isFinite(entry.remainingCredits)
        ? { remainingCredits: Math.max(0, Math.round(entry.remainingCredits)) }
        : {}),
      ...(typeof entry.lastVerifiedWorkingAt === 'string' && entry.lastVerifiedWorkingAt.trim()
        ? { lastVerifiedWorkingAt: entry.lastVerifiedWorkingAt.trim() }
        : {}),
      successCount: Math.max(0, Number(entry.successCount) || 0),
      failCount: Math.max(0, Number(entry.failCount) || 0),
      lastUsedAt: typeof entry.lastUsedAt === 'string' ? entry.lastUsedAt : null,
      cooldownUntil: typeof entry.cooldownUntil === 'string' ? entry.cooldownUntil : null,
      lastError: typeof entry.lastError === 'string' ? entry.lastError : null,
    }));

  const activeKeys =
    typeof obj.activeKeys === 'number' && Number.isFinite(obj.activeKeys)
      ? Math.max(0, Math.round(obj.activeKeys))
      : keys.filter((k) => k.status === 'active').length;
  const verifiedWorkingKeys =
    typeof obj.verifiedWorkingKeys === 'number' && Number.isFinite(obj.verifiedWorkingKeys)
      ? Math.max(0, Math.round(obj.verifiedWorkingKeys))
      : keys.filter((k) => k.status === 'active' && k.verifiedWorking).length;
  const rateLimitedKeys =
    typeof obj.rateLimitedKeys === 'number' && Number.isFinite(obj.rateLimitedKeys)
      ? Math.max(0, Math.round(obj.rateLimitedKeys))
      : typeof obj.coolingDownKeys === 'number' && Number.isFinite(obj.coolingDownKeys)
        ? Math.max(0, Math.round(obj.coolingDownKeys))
        : keys.filter((k) => k.status === 'rate_limited').length;
  const coolingDownKeys =
    typeof obj.coolingDownKeys === 'number' && Number.isFinite(obj.coolingDownKeys)
      ? Math.max(0, Math.round(obj.coolingDownKeys))
      : rateLimitedKeys;
  const exhaustedKeys =
    typeof obj.exhaustedKeys === 'number' && Number.isFinite(obj.exhaustedKeys)
      ? Math.max(0, Math.round(obj.exhaustedKeys))
      : typeof obj.skippedExhaustedKeys === 'number' && Number.isFinite(obj.skippedExhaustedKeys)
        ? Math.max(0, Math.round(obj.skippedExhaustedKeys))
        : keys.filter((k) => k.status === 'exhausted').length;
  const skippedExhaustedKeys =
    typeof obj.skippedExhaustedKeys === 'number' && Number.isFinite(obj.skippedExhaustedKeys)
      ? Math.max(0, Math.round(obj.skippedExhaustedKeys))
      : exhaustedKeys;
  const totalKeys =
    typeof obj.totalKeys === 'number' && Number.isFinite(obj.totalKeys)
      ? Math.max(0, Math.round(obj.totalKeys))
      : keys.length;

  const matchedEnvVarNames = Array.isArray(obj.matchedEnvVarNames)
    ? obj.matchedEnvVarNames
        .filter((name): name is string => typeof name === 'string' && name.trim().length > 0)
        .map((name) => name.trim())
    : undefined;

  const rawDopplerSync =
    obj.dopplerSync && typeof obj.dopplerSync === 'object' && !Array.isArray(obj.dopplerSync)
      ? (obj.dopplerSync as Record<string, unknown>)
      : null;

  const lastDopplerSyncAt =
    typeof obj.lastDopplerSyncAt === 'string' && obj.lastDopplerSyncAt.trim()
      ? obj.lastDopplerSyncAt
      : null;

  const dopplerSync: ScrapeCreatorsDopplerSyncDiagnostics | null | undefined = rawDopplerSync
    ? {
        attempted: Boolean(rawDopplerSync.attempted),
        ok: Boolean(rawDopplerSync.ok),
        reason:
          typeof rawDopplerSync.reason === 'string' && rawDopplerSync.reason.trim()
            ? rawDopplerSync.reason.trim()
            : null,
        lastSyncedAt:
          typeof rawDopplerSync.lastSyncedAt === 'string' && rawDopplerSync.lastSyncedAt.trim()
            ? rawDopplerSync.lastSyncedAt.trim()
            : lastDopplerSyncAt,
        ...(typeof rawDopplerSync.project === 'string' && rawDopplerSync.project.trim()
          ? { project: rawDopplerSync.project.trim() }
          : {}),
        ...(typeof rawDopplerSync.config === 'string' && rawDopplerSync.config.trim()
          ? { config: rawDopplerSync.config.trim() }
          : {}),
      }
    : undefined;

  const rawPrunedKeys = Array.isArray(obj.recentlyPrunedKeys) ? obj.recentlyPrunedKeys : [];
  const recentlyPrunedKeys: PrunedScrapeCreatorsKeyRecord[] = rawPrunedKeys
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .slice(0, 20)
    .map((entry) => ({
      label: typeof entry.label === 'string' && entry.label.trim() ? entry.label.trim() : 'KEY',
      varName:
        typeof entry.varName === 'string' && entry.varName.trim()
          ? entry.varName.trim()
          : typeof entry.label === 'string' && entry.label.trim()
            ? entry.label.trim()
            : 'SCRAPECREATORS_API_KEY',
      maskedKey:
        typeof entry.maskedKey === 'string' && entry.maskedKey.trim()
          ? entry.maskedKey.trim()
          : '****',
      reason:
        typeof entry.reason === 'string' && entry.reason.trim()
          ? entry.reason.trim()
          : 'Dead/exhausted key',
      dopplerDeleted: Boolean(entry.dopplerDeleted),
      dopplerNote:
        typeof entry.dopplerNote === 'string' && entry.dopplerNote.trim()
          ? entry.dopplerNote.trim()
          : null,
      prunedAt:
        typeof entry.prunedAt === 'string' && entry.prunedAt.trim()
          ? entry.prunedAt.trim()
          : new Date().toISOString(),
    }));

  const prunedDeadKeysCount =
    typeof obj.prunedDeadKeysCount === 'number' && Number.isFinite(obj.prunedDeadKeysCount)
      ? Math.max(0, Math.round(obj.prunedDeadKeysCount))
      : recentlyPrunedKeys.length;

  const dopplerWriteWarning =
    typeof obj.dopplerWriteWarning === 'string' && obj.dopplerWriteWarning.trim()
      ? obj.dopplerWriteWarning.trim()
      : null;

  return {
    totalKeys,
    activeKeys,
    verifiedWorkingKeys,
    rateLimitedKeys,
    coolingDownKeys,
    exhaustedKeys,
    skippedExhaustedKeys,
    prunedDeadKeysCount,
    recentlyPrunedKeys,
    dopplerWriteWarning,
    lastDopplerSyncAt,
    ...(matchedEnvVarNames ? { matchedEnvVarNames } : {}),
    ...(dopplerSync ? { dopplerSync } : {}),
    keys,
  };
}

export function normalizeSystemHealthSnapshot(
  raw: Record<string, unknown> | null | undefined,
  nowIso: string = new Date().toISOString()
): SystemHealthSnapshot {
  const supabaseOk = Boolean(raw?.supabaseOk);
  const r2Ok = Boolean(raw?.r2Ok);
  const scrapeCreatorsPool = normalizeScrapeCreatorsPoolSummary(raw?.scrapeCreatorsPool);
  // Server endpoint /api/reels/health returns `scrapeCreatorsOk` & `scrapeCreatorsConfigured`.
  const scrapeCreatorsOk =
    raw?.scrapeCreatorsOk !== undefined
      ? Boolean(raw.scrapeCreatorsOk)
      : scrapeCreatorsPool
        ? scrapeCreatorsPool.totalKeys > 0 &&
          (scrapeCreatorsPool.activeKeys > 0 || scrapeCreatorsPool.rateLimitedKeys > 0)
        : Boolean(raw?.scrapeCreatorsConfigured);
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
    ...(scrapeCreatorsPool ? { scrapeCreatorsPool } : {}),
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
