import type { AuthenticatedUser } from '../lib/supabaseAdmin.ts';
import { getPersistentAiCache, setPersistentAiCache } from '../db/aiCacheRepo.ts';
import {
  getActiveServerAiProvider,
  getAiProviderDefaultFromEnv,
  getVertexPowerMode,
  inspectAiProviderReadiness,
  normalizeAiProviderMode,
  setServerAiProvider,
  setServerVertexPowerMode,
  type AiProviderMode,
} from './aiRouter.ts';

const SERVER_AI_PROVIDER_CONFIG_KEY = '__server_config__ai_provider_mode';
const TEN_YEARS_MS = 10 * 365 * 24 * 60 * 60 * 1000;
export const PROVIDER_CONFIG_REFRESH_TTL_MS = 30_000; // 30s TTL for multi-instance Cloud Run sync
const DEFAULT_ADMIN_EMAILS = ['aiorevenco@gmail.com', 'maximrevencode@gmail.com'];

let lastProviderSyncAtMs = 0;
let inFlightProviderSync: Promise<AiProviderMode> | null = null;

export function parseAdminEmailAllowlist(
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>
): string[] {
  const raw = [env.ADMIN_EMAILS, env.OWNER_EMAIL].filter(Boolean).join(',');
  const parsed = raw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return Array.from(new Set([...DEFAULT_ADMIN_EMAILS, ...parsed]));
}

export interface AdminUserCandidate extends Partial<AuthenticatedUser> {
  email_confirmed_at?: string | null;
}

export function isVerifiedAdminUser(
  user: AdminUserCandidate | null | undefined,
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>
): boolean {
  if (!user || typeof user !== 'object') return false;
  const appProvider =
    typeof user.app_metadata?.provider === 'string' ? user.app_metadata.provider : undefined;
  const provider = user.provider || appProvider;
  if (user.is_anonymous === true || provider === 'anonymous') return false;
  const email = typeof user.email === 'string' ? user.email.trim().toLowerCase() : '';
  if (!email) return false;
  if (user.email_verified === false) return false;
  if ('email_confirmed_at' in user && !user.email_confirmed_at && user.email_verified !== true) {
    return false;
  }
  const allowlist = parseAdminEmailAllowlist(env);
  return allowlist.includes(email);
}

export async function loadPersistedServerAiProvider(): Promise<AiProviderMode> {
  lastProviderSyncAtMs = Date.now();
  try {
    const stored = await getPersistentAiCache<{
      provider?: string;
      vertexPowerMode?: boolean;
    }>(SERVER_AI_PROVIDER_CONFIG_KEY);
    if (typeof stored?.value?.vertexPowerMode === 'boolean') {
      setServerVertexPowerMode(stored.value.vertexPowerMode);
    } else {
      setServerVertexPowerMode(true);
    }
    const candidate = normalizeAiProviderMode(stored?.value?.provider);
    if (candidate) {
      if (candidate === 'vertex_ai') {
        const readiness = inspectAiProviderReadiness();
        if (!readiness.vertexAi.ready) {
          // Safely stay on AI Studio if Vertex env vars are no longer present
          return setServerAiProvider('ai_studio');
        }
      }
      return setServerAiProvider(candidate);
    }
  } catch {
    // Fall back safely to default env provider
  }

  const defaultProvider = getAiProviderDefaultFromEnv();
  if (defaultProvider === 'vertex_ai') {
    const readiness = inspectAiProviderReadiness();
    if (!readiness.vertexAi.ready) {
      return setServerAiProvider('ai_studio');
    }
  }
  return setServerAiProvider(defaultProvider);
}

/**
 * Refreshes activeServerAiProvider and vertexPowerMode from PostgreSQL at most once
 * every 30 seconds so Admin provider switches propagate across all Cloud Run instances.
 */
export async function refreshServerAiProviderIfStale(
  nowMs = Date.now(),
  ttlMs = PROVIDER_CONFIG_REFRESH_TTL_MS
): Promise<AiProviderMode> {
  if (nowMs - lastProviderSyncAtMs < ttlMs) {
    return getActiveServerAiProvider();
  }
  if (!inFlightProviderSync) {
    inFlightProviderSync = loadPersistedServerAiProvider().finally(() => {
      inFlightProviderSync = null;
    });
  }
  return inFlightProviderSync;
}

export function resetProviderSyncClockForTests(): void {
  lastProviderSyncAtMs = 0;
  inFlightProviderSync = null;
}

export async function savePersistedServerAiProvider(
  provider: AiProviderMode,
  updatedByEmail?: string,
  vertexPowerMode?: boolean
): Promise<AiProviderMode> {
  const applied = setServerAiProvider(provider);
  const appliedPowerMode =
    typeof vertexPowerMode === 'boolean'
      ? setServerVertexPowerMode(vertexPowerMode)
      : getVertexPowerMode();
  lastProviderSyncAtMs = Date.now();
  try {
    await setPersistentAiCache({
      cacheKey: SERVER_AI_PROVIDER_CONFIG_KEY,
      taskType: 'server-config',
      modelUsed: 'system',
      promptVersion: 'v1',
      voiceDnaVersion: 'config',
      value: {
        provider: applied,
        vertexPowerMode: appliedPowerMode,
        updatedBy: updatedByEmail || 'admin',
        updatedAtIso: new Date().toISOString(),
      },
      ttlMs: TEN_YEARS_MS,
    });
  } catch {
    // In-memory state is already updated
  }
  return applied;
}

export async function savePersistedServerVertexPowerMode(
  enabled: boolean,
  updatedByEmail?: string
): Promise<boolean> {
  const appliedPowerMode = setServerVertexPowerMode(enabled);
  const currentProvider = getActiveServerAiProvider();
  await savePersistedServerAiProvider(currentProvider, updatedByEmail, appliedPowerMode);
  return appliedPowerMode;
}
