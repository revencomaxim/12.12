import { createClient, type Session, type SupabaseClient, type User as SupabaseUser } from '@supabase/supabase-js';
import type { AuthUser } from '../types/auth';

export interface PublicSupabaseConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
}

let cachedClient: SupabaseClient | null = null;
let clientInitPromise: Promise<SupabaseClient> | null = null;
let cachedPublicConfig: PublicSupabaseConfig | null = null;

export const GOOGLE_PROVIDER_DISABLED_MESSAGE =
  'Google sign-in is not enabled yet — please sign in with Email & Password below.';

function getViteEnvSupabaseFallback(): PublicSupabaseConfig | null {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> })?.env;
    const viteUrl = (env?.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
    const viteAnon = (env?.VITE_SUPABASE_ANON_KEY || '').trim();
    if (viteUrl && viteAnon) {
      return { supabaseUrl: viteUrl, supabaseAnonKey: viteAnon };
    }
  } catch {
    // non-Vite test runtime
  }
  return null;
}

export async function getPublicSupabaseConfig(): Promise<PublicSupabaseConfig> {
  if (cachedPublicConfig) return cachedPublicConfig;

  // 1. Prefer server runtime config hydrated dynamically from Doppler
  try {
    const res = await fetch('/api/auth/public-config', {
      method: 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
    const payload = (await res.json().catch(() => ({}))) as Partial<PublicSupabaseConfig> & {
      error?: string;
    };
    if (res.ok && payload.supabaseUrl && payload.supabaseAnonKey) {
      cachedPublicConfig = {
        supabaseUrl: payload.supabaseUrl.trim().replace(/\/+$/, ''),
        supabaseAnonKey: payload.supabaseAnonKey.trim(),
      };
      return cachedPublicConfig;
    }
    if (!res.ok && payload.error) {
      const fallback = getViteEnvSupabaseFallback();
      if (fallback) {
        cachedPublicConfig = fallback;
        return fallback;
      }
      throw new Error(payload.error);
    }
  } catch (err) {
    const fallback = getViteEnvSupabaseFallback();
    if (fallback) {
      cachedPublicConfig = fallback;
      return fallback;
    }
    throw err instanceof Error
      ? err
      : new Error('Unable to load Supabase authentication configuration from server.');
  }

  const fallback = getViteEnvSupabaseFallback();
  if (fallback) {
    cachedPublicConfig = fallback;
    return fallback;
  }

  throw new Error(
    'Supabase public authentication config is missing. Ensure SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY (or SUPABASE_ANON_KEY) are set in Doppler.'
  );
}

/**
 * Checks `${SUPABASE_URL}/auth/v1/settings` (3s timeout) to verify whether the Google OAuth
 * provider is enabled in Supabase before redirecting the tab.
 * Returns `false` strictly when `settings?.external?.google === false`; otherwise returns `true`
 * so enabling Google in Supabase Dashboard works immediately with zero code changes.
 */
export async function checkSupabaseGoogleProviderEnabled(options?: {
  config?: PublicSupabaseConfig;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<boolean> {
  const fetchFn = options?.fetchImpl ?? (typeof fetch === 'function' ? fetch : null);
  if (!fetchFn) return true;

  let cfg: PublicSupabaseConfig;
  try {
    cfg = options?.config ?? (await getPublicSupabaseConfig());
  } catch {
    return true;
  }

  const timeoutMs = options?.timeoutMs ?? 3_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(`${cfg.supabaseUrl}/auth/v1/settings`, {
      method: 'GET',
      headers: {
        apikey: cfg.supabaseAnonKey,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (!res.ok) return true;
    const data = (await res.json().catch(() => null)) as {
      external?: { google?: boolean };
    } | null;
    if (data?.external?.google === false) {
      return false;
    }
    return true;
  } catch {
    return true;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Lazily initializes and caches the singleton browser Supabase Auth client using
 * `/api/auth/public-config` (or `VITE_SUPABASE_*` fallback in static builds).
 */
export async function getSupabaseClient(): Promise<SupabaseClient> {
  if (cachedClient) return cachedClient;
  if (!clientInitPromise) {
    clientInitPromise = getPublicSupabaseConfig()
      .then((cfg) => {
        const client = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: true,
          },
        });
        cachedClient = client;
        return client;
      })
      .catch((err) => {
        clientInitPromise = null;
        throw err;
      });
  }
  return clientInitPromise;
}

export async function getSupabaseSession(): Promise<Session | null> {
  try {
    const supabase = await getSupabaseClient();
    const { data, error } = await supabase.auth.getSession();
    if (error) return null;
    return data.session ?? null;
  } catch {
    return null;
  }
}

export async function getSupabaseAccessToken(forceRefresh = false): Promise<string | null> {
  try {
    const supabase = await getSupabaseClient();
    if (forceRefresh) {
      const { data, error } = await supabase.auth.refreshSession();
      if (!error && data.session?.access_token) {
        return data.session.access_token;
      }
    }
    const { data, error } = await supabase.auth.getSession();
    if (error || !data.session?.access_token) return null;
    return data.session.access_token;
  } catch {
    return null;
  }
}

export function mapSupabaseUserToAuthUser(
  user: SupabaseUser | null | undefined,
  hasActiveSession = true
): AuthUser | null {
  if (!user) return null;
  const userMeta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const appMeta = (user.app_metadata ?? {}) as Record<string, unknown>;
  const displayName =
    typeof userMeta.full_name === 'string' && userMeta.full_name.trim()
      ? userMeta.full_name.trim()
      : typeof userMeta.name === 'string' && userMeta.name.trim()
        ? userMeta.name.trim()
        : null;
  const photoURL =
    typeof userMeta.avatar_url === 'string' && userMeta.avatar_url.trim()
      ? userMeta.avatar_url.trim()
      : typeof userMeta.picture === 'string' && userMeta.picture.trim()
        ? userMeta.picture.trim()
        : null;
  const provider = typeof appMeta.provider === 'string' ? appMeta.provider : null;

  return {
    uid: user.id,
    id: user.id,
    email: user.email ?? null,
    displayName,
    photoURL,
    emailVerified: Boolean(user.email_confirmed_at || hasActiveSession),
    isAnonymous: Boolean(user.is_anonymous || provider === 'anonymous'),
    provider,
    getIdToken: async (forceRefresh = false) => {
      const token = await getSupabaseAccessToken(forceRefresh);
      if (!token) {
        throw new Error('No active Supabase session token.');
      }
      return token;
    },
  };
}
