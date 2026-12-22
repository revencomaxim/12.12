import crypto from 'crypto';
import { createClient, type SupabaseClient, type User as SupabaseUser } from '@supabase/supabase-js';
import { setBoundedMapEntry, touchBoundedMapEntry } from '../utils/boundedMap.ts';

export interface SupabasePublicConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
}

export interface AuthenticatedUser {
  uid: string;
  id: string;
  email?: string;
  email_verified: boolean;
  created_at?: string;
  name?: string;
  picture?: string;
  is_anonymous: boolean;
  provider?: string;
  app_metadata?: Record<string, unknown>;
  user_metadata?: Record<string, unknown>;
}

interface VerifiedTokenCacheEntry {
  user: AuthenticatedUser;
  expiresAt: number;
}

const VERIFIED_TOKEN_CACHE_MAX_ENTRIES = 500;
const VERIFIED_TOKEN_CACHE_TTL_MS = 45_000;
const SUPABASE_AUTH_TIMEOUT_MS = 8_000;

const verifiedTokenCache = new Map<string, VerifiedTokenCacheEntry>();
let cachedAdminClient: SupabaseClient | null = null;
let cachedAdminSig = '';
let customTokenVerifierForTests:
  | ((token: string) => Promise<AuthenticatedUser | null>)
  | null = null;

function hashTokenForCacheKey(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/**
 * Safely reads the numeric `exp` claim (ms) from a JWT payload ONLY to clamp
 * the in-memory cache TTL strictly below token expiration AFTER server verification.
 * Never used to trust unverified claims.
 */
function readJwtExpirationMs(token: string): number | null {
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (normalized.length % 4)) % 4;
    const decoded = Buffer.from(normalized + '='.repeat(padLen), 'base64').toString('utf8');
    const payload = JSON.parse(decoded) as { exp?: unknown };
    if (typeof payload?.exp === 'number' && Number.isFinite(payload.exp) && payload.exp > 0) {
      return Math.floor(payload.exp * 1000);
    }
  } catch {
    // Non-JWT or malformed payload: fall back to default short TTL
  }
  return null;
}

function getCachedVerifiedToken(tokenHash: string, nowMs: number): AuthenticatedUser | null {
  const cached = touchBoundedMapEntry(verifiedTokenCache, tokenHash);
  if (!cached) return null;
  if (cached.expiresAt <= nowMs) {
    verifiedTokenCache.delete(tokenHash);
    return null;
  }
  return cached.user;
}

function setCachedVerifiedToken(
  tokenHash: string,
  cleanToken: string,
  user: AuthenticatedUser,
  nowMs: number
): void {
  const jwtExpMs = readJwtExpirationMs(cleanToken);
  const maxAllowedExp = jwtExpMs !== null ? jwtExpMs - 1_000 : nowMs + VERIFIED_TOKEN_CACHE_TTL_MS;
  const expiresAt = Math.min(nowMs + VERIFIED_TOKEN_CACHE_TTL_MS, maxAllowedExp);
  if (expiresAt <= nowMs) {
    return;
  }
  setBoundedMapEntry(
    verifiedTokenCache,
    tokenHash,
    { user, expiresAt },
    VERIFIED_TOKEN_CACHE_MAX_ENTRIES,
    (entry) => entry.expiresAt <= nowMs
  );
}

export function clearSupabaseTokenCacheForTests(): void {
  verifiedTokenCache.clear();
}

export function getSupabasePublicConfig(
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>
):
  | { configured: true; config: SupabasePublicConfig }
  | { configured: false; error: string } {
  const supabaseUrl = (env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const supabaseAnonKey = (
    env.SUPABASE_PUBLISHABLE_KEY ||
    env.SUPABASE_ANON_KEY ||
    ''
  ).trim();

  if (!supabaseUrl || !supabaseAnonKey) {
    return {
      configured: false,
      error:
        'Supabase public authentication is not configured. Ensure SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY (or SUPABASE_ANON_KEY) are set via Doppler or server environment variables.',
    };
  }

  return {
    configured: true,
    config: {
      supabaseUrl,
      supabaseAnonKey,
    },
  };
}

export function getSupabaseAuthAdminClient(
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>
): SupabaseClient | null {
  const url = (env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const secretKey = (
    env.SUPABASE_SECRET_KEY ||
    env.SUPABASE_SERVICE_ROLE_KEY ||
    ''
  ).trim();

  if (!url || !secretKey) {
    return null;
  }

  const sig = `${url}:${secretKey.length}`;
  if (cachedAdminClient && cachedAdminSig === sig) {
    return cachedAdminClient;
  }

  cachedAdminSig = sig;
  cachedAdminClient = createClient(url, secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  return cachedAdminClient;
}

export function mapSupabaseUserToAuthenticatedUser(user: SupabaseUser): AuthenticatedUser {
  const userMeta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const appMeta = (user.app_metadata ?? {}) as Record<string, unknown>;
  const name =
    typeof userMeta.full_name === 'string' && userMeta.full_name.trim()
      ? userMeta.full_name.trim()
      : typeof userMeta.name === 'string' && userMeta.name.trim()
        ? userMeta.name.trim()
        : undefined;
  const picture =
    typeof userMeta.avatar_url === 'string' && userMeta.avatar_url.trim()
      ? userMeta.avatar_url.trim()
      : typeof userMeta.picture === 'string' && userMeta.picture.trim()
        ? userMeta.picture.trim()
        : undefined;
  const provider = typeof appMeta.provider === 'string' ? appMeta.provider : undefined;

  return {
    uid: user.id,
    id: user.id,
    email: user.email ?? undefined,
    email_verified: Boolean(user.email_confirmed_at),
    ...(user.created_at ? { created_at: user.created_at } : {}),
    ...(name ? { name } : {}),
    ...(picture ? { picture } : {}),
    is_anonymous: Boolean(user.is_anonymous || provider === 'anonymous'),
    ...(provider ? { provider } : {}),
    app_metadata: appMeta,
    user_metadata: userMeta,
  };
}

export function setSupabaseTokenVerifierForTests(
  fn: ((token: string) => Promise<AuthenticatedUser | null>) | null
): void {
  customTokenVerifierForTests = fn;
  verifiedTokenCache.clear();
}

export async function verifySupabaseToken(
  token: string,
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>
): Promise<AuthenticatedUser> {
  const cleanToken = String(token || '').trim();
  if (!cleanToken) {
    throw new Error('Missing Supabase access token.');
  }

  const nowMs = Date.now();
  const tokenHash = hashTokenForCacheKey(cleanToken);
  const cachedUser = getCachedVerifiedToken(tokenHash, nowMs);
  if (cachedUser) {
    return cachedUser;
  }

  if (customTokenVerifierForTests) {
    const mocked = await customTokenVerifierForTests(cleanToken);
    if (!mocked) {
      throw new Error('Invalid or expired Supabase session token.');
    }
    setCachedVerifiedToken(tokenHash, cleanToken, mocked, Date.now());
    return mocked;
  }

  const client = getSupabaseAuthAdminClient(env);
  if (!client) {
    throw new Error(
      'Supabase server auth verifier is not configured. Ensure SUPABASE_URL and SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) are set.'
    );
  }

  let timerId: ReturnType<typeof setTimeout> | null = null;
  let authResult: Awaited<ReturnType<typeof client.auth.getUser>>;
  try {
    authResult = await Promise.race([
      client.auth.getUser(cleanToken),
      new Promise<never>((_, reject) => {
        timerId = setTimeout(() => {
          reject(new Error(`Supabase token verification timed out after ${SUPABASE_AUTH_TIMEOUT_MS}ms.`));
        }, SUPABASE_AUTH_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timerId !== null) clearTimeout(timerId);
  }

  const { data, error } = authResult;
  if (error || !data?.user?.id) {
    throw new Error(error?.message || 'Invalid or expired Supabase session token.');
  }

  const verifiedUser = mapSupabaseUserToAuthenticatedUser(data.user);
  setCachedVerifiedToken(tokenHash, cleanToken, verifiedUser, Date.now());
  return verifiedUser;
}
