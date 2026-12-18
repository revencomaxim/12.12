export interface WorkspaceUsageMetric {
  id: 'ai_runs' | 'scripts' | 'vault';
  label: string;
  used: number;
  limit: number;
  percent: number;
  nearLimit: boolean;
}

export interface WorkspaceUsageSnapshot {
  tier: 'guest' | 'free';
  tierLabel: string;
  metrics: WorkspaceUsageMetric[];
  shouldPromptAccountUpgrade: boolean;
  upgradeHeadline: string;
  upgradeSubtext: string;
}

export const DAILY_USAGE_STORAGE_KEY = 'youtumax_daily_ai_usage_v1';

function getTodayDateKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function readDailyWorkspaceAiRuns(now = new Date()): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(DAILY_USAGE_STORAGE_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as { dateKey?: string; count?: number };
    if (parsed.dateKey !== getTodayDateKey(now)) return 0;
    return typeof parsed.count === 'number' && Number.isFinite(parsed.count) && parsed.count >= 0
      ? Math.round(parsed.count)
      : 0;
  } catch {
    return 0;
  }
}

export function recordWorkspaceAiRun(increment = 1, now = new Date()): number {
  const next = readDailyWorkspaceAiRuns(now) + Math.max(1, Math.round(increment));
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        DAILY_USAGE_STORAGE_KEY,
        JSON.stringify({ dateKey: getTodayDateKey(now), count: next })
      );
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}

export function computeWorkspaceUsageSnapshot(params: {
  isGuest: boolean;
  aiRunsToday: number;
  scriptsCount: number;
  vaultReelsCount?: number;
  guestRemainingMs?: number | null;
}): WorkspaceUsageSnapshot {
  const tier: 'guest' | 'free' = params.isGuest ? 'guest' : 'free';
  const aiLimit = params.isGuest ? 15 : 100;
  const scriptsLimit = params.isGuest ? 10 : 250;
  const vaultLimit = params.isGuest ? 25 : 500;

  const makeMetric = (
    id: WorkspaceUsageMetric['id'],
    label: string,
    usedRaw: number,
    limit: number
  ): WorkspaceUsageMetric => {
    const used = Math.max(0, Math.round(usedRaw));
    const percent = Math.min(100, Math.round((used / Math.max(1, limit)) * 100));
    return {
      id,
      label,
      used,
      limit,
      percent,
      nearLimit: percent >= 75,
    };
  };

  const metrics: WorkspaceUsageMetric[] = [
    makeMetric('ai_runs', 'Daily AI Studio Runs', params.aiRunsToday, aiLimit),
    makeMetric('scripts', 'Saved Scripts', params.scriptsCount, scriptsLimit),
  ];

  if (typeof params.vaultReelsCount === 'number' && params.vaultReelsCount >= 0) {
    metrics.push(makeMetric('vault', 'Vault Reels', params.vaultReelsCount, vaultLimit));
  }

  const remainingLabel = formatGuestRemainingDuration(params.guestRemainingMs);

  return {
    tier,
    tierLabel: params.isGuest ? 'Guest Sandbox' : 'Free Creator Account',
    metrics,
    shouldPromptAccountUpgrade: params.isGuest,
    upgradeHeadline: 'Save your scripts & Voice DNA permanently',
    upgradeSubtext: remainingLabel
      ? `Guest sandbox expires in ${remainingLabel}. Sign in free to sync across desktop & mobile and unlock 100 daily AI runs.`
      : 'Sign in free to sync across desktop & mobile and unlock 100 daily AI runs.',
  };
}

export function formatGuestRemainingDuration(guestRemainingMs?: number | null): string | null {
  if (typeof guestRemainingMs !== 'number' || !Number.isFinite(guestRemainingMs) || guestRemainingMs <= 0) {
    return null;
  }
  const totalMinutes = Math.max(1, Math.ceil(guestRemainingMs / 60_000));
  if (totalMinutes < 60) {
    return `~${totalMinutes}m`;
  }
  const hours = Math.max(1, Math.ceil(totalMinutes / 60));
  return `~${hours}h`;
}
