export type PublicLegalRoute = 'impressum' | 'privacy' | 'terms' | 'withdraw';
export type PublicEntryRoute = PublicLegalRoute | 'landing' | 'app';

export const PUBLIC_GUEST_SESSION_HINT_KEY = 'youtumax_guest_active';

const SUPABASE_AUTH_STORAGE_KEY_RE = /^sb-[a-z0-9_-]+-auth-token$/i;

export function normalizePublicPathname(pathname: string): string {
  const withoutQuery = (pathname || '/').split(/[?#]/)[0] || '/';
  const trimmed = withoutQuery.trim();
  if (!trimmed || trimmed === '/') return '/';
  const withoutTrailing = trimmed.replace(/\/+$/, '');
  return (withoutTrailing || '/').toLowerCase();
}

export function resolveLegalPath(pathname: string): PublicLegalRoute | null {
  const normalized = normalizePublicPathname(pathname);
  if (normalized === '/impressum') return 'impressum';
  if (normalized === '/privacy' || normalized === '/privacy-policy') return 'privacy';
  if (normalized === '/terms' || normalized === '/terms-of-service') return 'terms';
  if (normalized === '/withdraw' || normalized === '/withdrawal') return 'withdraw';
  return null;
}

export function hasLocalSupabaseSessionHint(
  keys: readonly string[],
  readValue: (key: string) => string | null
): boolean {
  for (const key of keys) {
    if (!SUPABASE_AUTH_STORAGE_KEY_RE.test(key) && key !== 'supabase.auth.token') {
      continue;
    }
    const raw = readValue(key);
    if (!raw) continue;
    const trimmed = raw.trim();
    if (!trimmed || trimmed === 'null' || trimmed === '{}') continue;
    if (trimmed.includes('access_token')) {
      return true;
    }
  }
  return false;
}

export function readBrowserSupabaseSessionHint(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k) keys.push(k);
    }
    return hasLocalSupabaseSessionHint(keys, (k) => window.localStorage.getItem(k));
  } catch {
    return false;
  }
}

export function readBrowserGuestSessionHint(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(PUBLIC_GUEST_SESSION_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

export function hasAppBootQueryOrHash(search: string, hash: string): boolean {
  try {
    const params = new URLSearchParams(search || '');
    if (
      params.has('review') ||
      params.has('code') ||
      params.has('error') ||
      params.has('error_description') ||
      params.has('ytm_google_auth') ||
      params.has('billing') ||
      params.has('autostart') ||
      params.has('sandbox') ||
      params.has('section') ||
      params.has('tab') ||
      params.has('workspace') ||
      params.has('project')
    ) {
      return true;
    }
  } catch {
    // ignore malformed query strings
  }

  const rawHash = (hash || '').toLowerCase();
  if (
    rawHash.includes('access_token=') ||
    rawHash.includes('refresh_token=') ||
    rawHash.includes('error_description=') ||
    rawHash.includes('type=recovery') ||
    rawHash.includes('type=signup')
  ) {
    return true;
  }

  return false;
}

export interface ResolveInitialPublicRouteInput {
  pathname: string;
  search?: string;
  hash?: string;
  hasSupabaseSession: boolean;
  hasGuestHint: boolean;
}

/**
 * Deterministically picks the initial route before downloading the full studio bundle (`App.tsx`).
 * - `/impressum`, `/privacy`, `/terms` ALWAYS render lightweight legal pages with zero auth spinner.
 * - Anonymous visitors on `/` render `LandingPage` immediately on first paint.
 * - Existing Supabase/guest sessions, OAuth callbacks, Stripe billing returns, and client review
 *   links mount `App.tsx` directly.
 */
export function resolveInitialPublicRoute(
  input: ResolveInitialPublicRouteInput
): PublicEntryRoute {
  const legalRoute = resolveLegalPath(input.pathname);
  if (legalRoute) {
    return legalRoute;
  }

  const normalizedPath = normalizePublicPathname(input.pathname);
  if (normalizedPath !== '/') {
    return 'app';
  }

  const search = input.search || '';
  const hash = input.hash || '';

  if (hasAppBootQueryOrHash(search, hash)) {
    return 'app';
  }

  try {
    const params = new URLSearchParams(search);
    if (params.get('landing') === '1') {
      return 'landing';
    }
  } catch {
    // ignore
  }

  if (input.hasSupabaseSession || input.hasGuestHint) {
    return 'app';
  }

  return 'landing';
}
