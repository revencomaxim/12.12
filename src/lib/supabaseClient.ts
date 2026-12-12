import { createClient, type Session, type SupabaseClient, type User as SupabaseUser } from '@supabase/supabase-js';
import type { AuthUser } from '../types/auth';

export interface PublicSupabaseConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
}

let cachedClient: SupabaseClient | null = null;
let clientInitPromise: Promise<SupabaseClient> | null = null;

async function resolvePublicSupabaseConfig(): Promise<PublicSupabaseConfig> {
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
      return {
        supabaseUrl: payload.supabaseUrl.trim().replace(/\/+$/, ''),
        supabaseAnonKey: payload.supabaseAnonKey.trim(),
      };
    }
    if (!res.ok && payload.error) {
      // Only throw immediately if Vite env fallback is not present
      const viteUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
      const viteAnon = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
      if (viteUrl && viteAnon) {
        return { supabaseUrl: viteUrl, supabaseAnonKey: viteAnon };
      }
      throw new Error(payload.error);
    }
  } catch (err) {
    const viteUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
    const viteAnon = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
    if (viteUrl && viteAnon) {
      return { supabaseUrl: viteUrl, supabaseAnonKey: viteAnon };
    }
    throw err instanceof Error
      ? err
      : new Error('Unable to load Supabase authentication configuration from server.');
  }

  const viteUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const viteAnon = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
  if (viteUrl && viteAnon) {
    return { supabaseUrl: viteUrl, supabaseAnonKey: viteAnon };
  }

  throw new Error(
    'Supabase public authentication config is missing. Ensure SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY (or SUPABASE_ANON_KEY) are set in Doppler.'
  );
}

/**
 * Lazily initializes and caches the singleton browser Supabase Auth client using
 * `/api/auth/public-config` (or `VITE_SUPABASE_*` fallback in static builds).
 */
export async function getSupabaseClient(): Promise<SupabaseClient> {
  if (cachedClient) return cachedClient;
  if (!clientInitPromise) {
    clientInitPromise = resolvePublicSupabaseConfig()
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
