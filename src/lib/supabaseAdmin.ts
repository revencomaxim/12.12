import { createClient, type SupabaseClient, type User as SupabaseUser } from '@supabase/supabase-js';

export interface SupabasePublicConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
}

export interface AuthenticatedUser {
  uid: string;
  id: string;
  email?: string;
  email_verified: boolean;
  name?: string;
  picture?: string;
  is_anonymous: boolean;
  provider?: string;
  app_metadata?: Record<string, unknown>;
  user_metadata?: Record<string, unknown>;
}

let cachedAdminClient: SupabaseClient | null = null;
let cachedAdminSig = '';
let customTokenVerifierForTests:
  | ((token: string) => Promise<AuthenticatedUser | null>)
  | null = null;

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
}

export async function verifySupabaseToken(
  token: string,
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>
): Promise<AuthenticatedUser> {
  const cleanToken = String(token || '').trim();
  if (!cleanToken) {
    throw new Error('Missing Supabase access token.');
  }

  if (customTokenVerifierForTests) {
    const mocked = await customTokenVerifierForTests(cleanToken);
    if (!mocked) {
      throw new Error('Invalid or expired Supabase session token.');
    }
    return mocked;
  }

  const client = getSupabaseAuthAdminClient(env);
  if (!client) {
    throw new Error(
      'Supabase server auth verifier is not configured. Ensure SUPABASE_URL and SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) are set.'
    );
  }

  const { data, error } = await client.auth.getUser(cleanToken);
  if (error || !data?.user?.id) {
    throw new Error(error?.message || 'Invalid or expired Supabase session token.');
  }

  return mapSupabaseUserToAuthenticatedUser(data.user);
}
