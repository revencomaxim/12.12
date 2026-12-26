import { aiFetch } from './aiClientUtils';
import {
  subscribeEcosystemEvent,
  type EcosystemDomainEvent,
} from './ecosystemBus';

export interface ProactiveNudgeChip {
  id: string;
  kind: string;
  title?: string;
  label?: string;
  subtitle?: string;
  detail?: string;
  prompt: string;
  badge?: string;
  scriptId?: string;
  navigateTarget?: {
    targetView?: string;
    studioMode?: string;
    inspectorTab?: string;
    entityId?: string;
    [key: string]: unknown;
  };
  priority: number;
}

export const PROACTIVE_NUDGE_CACHE_TTL_MS = 5 * 60 * 1000;

const proactiveNudgeClientCache = new Map<
  string,
  { fetchedAt: number; nudges: ProactiveNudgeChip[] }
>();
const inFlightRequests = new Map<string, Promise<ProactiveNudgeChip[]>>();
const dismissedByScope = new Map<string, Set<string>>();
const nudgeStoreListeners = new Set<() => void>();

export function buildProactiveNudgeScopeKey(
  userId?: string | null,
  profileId?: string | null
): string {
  const uid = String(userId || '').trim() || 'guest';
  const pid = String(profileId || '').trim() || 'profile-primary';
  return `${uid}:${pid}`;
}

function emitNudgeStoreChanged(): void {
  for (const listener of nudgeStoreListeners) {
    try {
      listener();
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function subscribeProactiveNudgeUpdates(listener: () => void): () => void {
  nudgeStoreListeners.add(listener);
  return () => {
    nudgeStoreListeners.delete(listener);
  };
}

function buildProactiveNudgeCacheKey(
  userId?: string | null,
  profileId?: string | null,
  lang?: string | null
): string {
  const base = buildProactiveNudgeScopeKey(userId, profileId);
  const cleanLang = String(lang || '').trim().toLowerCase() || 'en';
  return `${base}:${cleanLang}`;
}

export function getCachedProactiveNudges(
  userId?: string | null,
  profileId?: string | null,
  langOrNowMs?: string | number | null,
  nowMsArg?: number
): ProactiveNudgeChip[] | null {
  const lang = typeof langOrNowMs === 'string' ? langOrNowMs : 'en';
  const nowMs =
    typeof langOrNowMs === 'number'
      ? langOrNowMs
      : typeof nowMsArg === 'number'
        ? nowMsArg
        : Date.now();
  const key = buildProactiveNudgeCacheKey(userId, profileId, lang);
  const cached = proactiveNudgeClientCache.get(key);
  if (!cached) return null;
  if (nowMs - cached.fetchedAt >= PROACTIVE_NUDGE_CACHE_TTL_MS) return null;
  return cached.nudges;
}

export function invalidateProactiveNudgeClientCache(
  userId?: string | null,
  profileId?: string | null
): void {
  if (!userId && !profileId) {
    proactiveNudgeClientCache.clear();
  } else {
    const prefix = `${buildProactiveNudgeScopeKey(userId, profileId)}:`;
    for (const k of proactiveNudgeClientCache.keys()) {
      if (k.startsWith(prefix)) {
        proactiveNudgeClientCache.delete(k);
      }
    }
  }
  emitNudgeStoreChanged();
}

export function getDismissedDirectorNudgeIds(
  userId?: string | null,
  profileId?: string | null
): Set<string> {
  const key = buildProactiveNudgeScopeKey(userId, profileId);
  const existing = dismissedByScope.get(key);
  if (existing) return new Set(existing);

  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      const raw = window.sessionStorage.getItem(`ytm_dismissed_nudges:${key}`);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) {
          const restored = new Set(arr.map((v) => String(v)).filter(Boolean));
          dismissedByScope.set(key, restored);
          return new Set(restored);
        }
      }
    } catch {
      // Ignore sessionStorage failures
    }
  }
  return new Set<string>();
}

export function dismissDirectorNudge(
  userId: string | null | undefined,
  profileId: string | null | undefined,
  nudgeId: string
): void {
  const cleanId = String(nudgeId || '').trim();
  if (!cleanId) return;
  const key = buildProactiveNudgeScopeKey(userId, profileId);
  const next = getDismissedDirectorNudgeIds(userId, profileId);
  next.add(cleanId);
  dismissedByScope.set(key, next);
  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      window.sessionStorage.setItem(
        `ytm_dismissed_nudges:${key}`,
        JSON.stringify(Array.from(next).slice(-40))
      );
    } catch {
      // Ignore storage quota issues
    }
  }
  emitNudgeStoreChanged();
}

export function filterVisibleDirectorNudges(
  nudges: ProactiveNudgeChip[],
  dismissedIds: ReadonlySet<string>,
  maxCount: number = 3
): ProactiveNudgeChip[] {
  if (!Array.isArray(nudges) || nudges.length === 0) return [];
  return nudges
    .filter((n) => n && n.id && !dismissedIds.has(n.id))
    .slice()
    .sort((a, b) => Number(b.priority || 0) - Number(a.priority || 0))
    .slice(0, Math.max(1, maxCount));
}

export function resetProactiveNudgeClientStateForTests(): void {
  proactiveNudgeClientCache.clear();
  inFlightRequests.clear();
  dismissedByScope.clear();
}

export async function fetchProactiveDirectorNudges(params: {
  userId?: string | null;
  profileId?: string | null;
  niche?: string | null;
  lang?: string | null;
  forceRefresh?: boolean;
  fetcher?: typeof aiFetch;
}): Promise<ProactiveNudgeChip[]> {
  const userId = String(params.userId || '').trim() || 'guest';
  const profileId = String(params.profileId || '').trim() || 'profile-primary';
  const lang = String(params.lang || '').trim().toLowerCase() || 'en';
  const key = buildProactiveNudgeCacheKey(userId, profileId, lang);

  if (!params.forceRefresh) {
    const cached = getCachedProactiveNudges(userId, profileId, lang);
    if (cached) return cached;
  }

  const existingFlight = inFlightRequests.get(key);
  if (existingFlight && !params.forceRefresh) {
    return existingFlight;
  }

  const qs = new URLSearchParams({
    profileId,
    ...(params.niche && params.niche.trim() ? { niche: params.niche.trim() } : {}),
    ...(lang !== 'en' ? { lang } : {}),
  });

  const doFetch = params.fetcher ?? aiFetch;
  const reqPromise = doFetch(`/api/copilot/proactive-nudges?${qs.toString()}`, {
    method: 'GET',
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      const nudges =
        data?.ok && Array.isArray(data.nudges)
          ? (data.nudges as ProactiveNudgeChip[])
          : [];
      if (data?.ok) {
        proactiveNudgeClientCache.set(key, {
          fetchedAt: Date.now(),
          nudges,
        });
      }
      return nudges;
    })
    .catch(() => [])
    .finally(() => {
      inFlightRequests.delete(key);
    });

  inFlightRequests.set(key, reqPromise);
  return reqPromise;
}

const INVALIDATING_EVENTS: EcosystemDomainEvent[] = [
  'board:updated',
  'timeline:updated',
  'scripts:updated',
  'vault:updated',
  'channels:updated',
  'radar:updated',
];

let busSubscribed = false;

export function ensureProactiveNudgeBusSubscription(): void {
  if (busSubscribed) return;
  busSubscribed = true;
  for (const ev of INVALIDATING_EVENTS) {
    subscribeEcosystemEvent(ev, (payload) => {
      if (payload?.profileId) {
        // Clear matching profile caches across active users
        for (const key of proactiveNudgeClientCache.keys()) {
          if (key.includes(`:${payload.profileId}:`) || key.endsWith(`:${payload.profileId}`)) {
            proactiveNudgeClientCache.delete(key);
          }
        }
      } else {
        proactiveNudgeClientCache.clear();
      }
      emitNudgeStoreChanged();
    });
  }
}
