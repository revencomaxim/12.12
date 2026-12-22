import type { AuthUser } from '../types/auth';
import {
  getSupabaseClient,
  getSupabaseSession,
  mapSupabaseUserToAuthUser,
} from './supabaseClient';
import {
  GoogleAuthFlowError,
  type GoogleSignInOutcome,
  buildStandaloneGoogleSignInUrl,
  createGoogleFlowError,
  formatSupabaseAuthErrorMessage,
  hasOAuthCallbackParams,
  isRunningInsideIframe,
  purgeBrowserSupabaseAuthStorage,
  readPendingUrlGoogleSignInAction,
  stripGoogleSignInQueryParam,
} from './googleAuthUtils';

export {
  GoogleAuthFlowError,
  buildStandaloneGoogleSignInUrl,
  hasOAuthCallbackParams,
  isRunningInsideIframe,
  purgeBrowserSupabaseAuthStorage,
  readPendingUrlGoogleSignInAction,
  stripGoogleSignInQueryParam,
};
export type { AuthUser, GoogleSignInOutcome };

export const SCOPES = ['https://www.googleapis.com/auth/documents'];

let cachedAccessToken: string | null = null;
let cachedCurrentUser: AuthUser | null = null;

export function formatAuthError(
  error: unknown,
  context: 'google' | 'email' = 'email'
): string {
  return formatSupabaseAuthErrorMessage(error, context, {
    inIframe: isRunningInsideIframe(),
  });
}

export const formatFirebaseAuthError = formatAuthError;

function cleanAuthErrorParamsFromUrl(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    const hasErrorQuery =
      url.searchParams.has('error') ||
      url.searchParams.has('error_description') ||
      url.searchParams.has('error_code');
    if (hasErrorQuery) {
      url.searchParams.delete('error');
      url.searchParams.delete('error_description');
      url.searchParams.delete('error_code');
      window.history.replaceState({}, '', url.toString());
    }
  } catch {
    // ignore URL cleanup failures
  }
}

export interface AuthStateEventMeta {
  event: string;
}

/**
 * Watches Supabase Auth state across page reloads, OAuth redirects, and cross-tab logins.
 * Passes the raw Supabase event name so callers can treat silent token refreshes and
 * duplicate tab-focus SIGNED_IN events without flashing loaders or resetting workspace state.
 */
export const initAuth = (
  onAuthState: (
    user: AuthUser | null,
    accessToken: string | null,
    meta?: AuthStateEventMeta
  ) => void,
  onAuthError?: (error: GoogleAuthFlowError) => void
) => {
  let cancelled = false;
  let unsubscribeSupabase: (() => void) | null = null;
  let hasBootstrapped = false;

  const emitAuthEvent = (
    event: string,
    nextUser: AuthUser | null,
    nextAccessToken: string | null
  ) => {
    const prevUser = cachedCurrentUser;
    const prevToken = cachedAccessToken;
    cachedCurrentUser = nextUser;
    cachedAccessToken = nextAccessToken;

    // Suppress completely identical no-op refreshes after bootstrap (e.g. tab-focus
    // TOKEN_REFRESHED / INITIAL_SESSION / duplicate SIGNED_IN for the exact same user)
    if (
      hasBootstrapped &&
      event !== 'SIGNED_OUT' &&
      prevUser?.uid === nextUser?.uid &&
      Boolean(prevUser?.emailVerified) === Boolean(nextUser?.emailVerified) &&
      prevToken === nextAccessToken
    ) {
      return;
    }

    hasBootstrapped = true;
    onAuthState(nextUser, nextAccessToken, { event });
  };

  const checkOAuthUrlError = (): string | null => {
    if (typeof window === 'undefined') return null;
    try {
      const searchParams = new URLSearchParams(window.location.search);
      const hashParams = new URLSearchParams(
        window.location.hash.startsWith('#') ? window.location.hash.slice(1) : ''
      );
      const errDesc =
        searchParams.get('error_description') ||
        hashParams.get('error_description') ||
        searchParams.get('error') ||
        hashParams.get('error');
      if (errDesc) {
        cleanAuthErrorParamsFromUrl();
        return errDesc;
      }
    } catch {
      // ignore
    }
    return null;
  };

  let callbackSettleTimer: ReturnType<typeof setTimeout> | null = null;
  const clearCallbackSettleTimer = () => {
    if (callbackSettleTimer !== null) {
      clearTimeout(callbackSettleTimer);
      callbackSettleTimer = null;
    }
  };

  void (async () => {
    try {
      const oauthUrlErr = checkOAuthUrlError();
      const pendingOAuthCallback = !oauthUrlErr && hasOAuthCallbackParams();
      const supabase = await getSupabaseClient();
      if (cancelled) return;

      let receivedAuthEvent = false;
      const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
        if (cancelled) return;
        receivedAuthEvent = true;
        if (event === 'SIGNED_IN' || event === 'PASSWORD_RECOVERY' || event === 'SIGNED_OUT') {
          clearCallbackSettleTimer();
        }
        const nextToken = session?.provider_token
          ? session.provider_token
          : event === 'SIGNED_OUT'
            ? null
            : cachedAccessToken;
        const nextUser = mapSupabaseUserToAuthUser(session?.user, Boolean(session));
        // Ignore late INITIAL_SESSION(null) when an OAuth callback is actively exchanging/saving
        if (
          pendingOAuthCallback &&
          !nextUser &&
          !hasBootstrapped &&
          event === 'INITIAL_SESSION' &&
          hasOAuthCallbackParams()
        ) {
          return;
        }
        emitAuthEvent(event, nextUser, nextToken);
      });
      unsubscribeSupabase = () => authListener.subscription.unsubscribe();

      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (cancelled) return;

      if (sessionError || oauthUrlErr) {
        clearCallbackSettleTimer();
        onAuthError?.(
          createGoogleFlowError(oauthUrlErr || sessionError, {
            inIframe: isRunningInsideIframe(),
          })
        );
      }

      const initialSession = sessionData?.session ?? null;
      const initialToken = initialSession?.provider_token ?? cachedAccessToken;
      const initialUser = mapSupabaseUserToAuthUser(
        initialSession?.user,
        Boolean(initialSession)
      );

      // If onAuthStateChange already resolved a signed-in user while getSession was awaiting,
      // never downgrade it with a stale null snapshot.
      if (!initialUser && cachedCurrentUser && receivedAuthEvent) {
        return;
      }

      // If the URL carries an active OAuth callback (#access_token=... / ?code=...) and
      // getSession returned null with no error, wait briefly for Supabase's async URL session
      // handler to emit SIGNED_IN instead of prematurely booting the landing page.
      if (!initialUser && !sessionError && !oauthUrlErr && pendingOAuthCallback) {
        if (!hasBootstrapped && callbackSettleTimer === null) {
          callbackSettleTimer = setTimeout(() => {
            callbackSettleTimer = null;
            if (!cancelled && !hasBootstrapped) {
              emitAuthEvent('INITIAL_SESSION', cachedCurrentUser, cachedAccessToken);
            }
          }, 6_000);
        }
        return;
      }

      clearCallbackSettleTimer();
      emitAuthEvent('INITIAL_SESSION', initialUser, initialToken);
    } catch (err) {
      if (cancelled) return;
      hasBootstrapped = true;
      cachedCurrentUser = null;
      cachedAccessToken = null;
      onAuthState(null, null, { event: 'INITIAL_SESSION' });
      const msg = err instanceof Error ? err.message : String(err ?? '');
      if (!/not configured|config is missing/i.test(msg)) {
        onAuthError?.(createGoogleFlowError(err, { inIframe: isRunningInsideIframe() }));
      }
    }
  })();

  const handleStorageSync = (e: StorageEvent) => {
    if (!e.key || !e.key.startsWith('sb-')) return;
    void getSupabaseSession().then((session) => {
      if (cancelled) return;
      const nextToken = session?.provider_token
        ? session.provider_token
        : session
          ? cachedAccessToken
          : null;
      const nextUser = mapSupabaseUserToAuthUser(session?.user, Boolean(session));
      emitAuthEvent('STORAGE_SYNC', nextUser, nextToken);
    });
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('storage', handleStorageSync);
  }

  return () => {
    cancelled = true;
    clearCallbackSettleTimer();
    unsubscribeSupabase?.();
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', handleStorageSync);
    }
  };
};

async function startSupabaseGoogleOAuth(options?: {
  requireDocsScope?: boolean;
  forceTopLevelRedirect?: boolean;
}): Promise<GoogleSignInOutcome<AuthUser>> {
  const requireDocs = options?.requireDocsScope ?? false;
  const inIframe = isRunningInsideIframe();
  const redirectTo =
    typeof window !== 'undefined' ? window.location.origin : undefined;

  const supabase = await getSupabaseClient();

  // Inside an embedded preview iframe, Google OAuth blocks X-Frame-Options framing.
  // Generate the real PKCE Supabase OAuth URL without navigating the iframe so the modal
  // offers a clean direct new-tab link that returns to window.location.origin.
  const skipRedirect = inIframe && !options?.forceTopLevelRedirect;

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo,
      skipBrowserRedirect: skipRedirect,
      ...(requireDocs
        ? {
            scopes: SCOPES.join(' '),
            queryParams: {
              access_type: 'offline',
              prompt: 'consent select_account',
            },
          }
        : {
            queryParams: {
              prompt: 'select_account',
            },
          }),
    },
  });

  if (error) {
    throw createGoogleFlowError(error, { inIframe });
  }

  if (skipRedirect && data?.url) {
    throw new GoogleAuthFlowError(
      'Google Sign-In opens in a new browser tab from embedded previews. Click "Open Google Sign-In in New Tab" below.',
      {
        code: 'auth/popup-blocked',
        isPopupBlocked: true,
        isPopupClosedByUser: false,
        inIframe: true,
        authUrl: data.url,
      }
    );
  }

  return { status: 'redirecting', user: null, accessToken: null };
}

export const googleSignInWithRedirect = async (options?: {
  requireDocsScope?: boolean;
}): Promise<GoogleSignInOutcome<AuthUser>> => {
  return startSupabaseGoogleOAuth({
    requireDocsScope: options?.requireDocsScope ?? false,
    forceTopLevelRedirect: true,
  });
};

export const googleSignIn = async (options?: {
  requireDocsScope?: boolean;
}): Promise<GoogleSignInOutcome<AuthUser>> => {
  return startSupabaseGoogleOAuth({
    requireDocsScope: options?.requireDocsScope ?? false,
    forceTopLevelRedirect: false,
  });
};

/**
 * Registers a new creator account with email & password in Supabase Auth.
 */
export const registerWithEmail = async (
  displayName: string,
  email: string,
  password: string
): Promise<{
  user: AuthUser | null;
  verificationSent: boolean;
  needsEmailConfirmation: boolean;
}> => {
  try {
    const supabase = await getSupabaseClient();
    const cleanName = displayName.trim();
    const redirectTo =
      typeof window !== 'undefined' ? window.location.origin : undefined;

    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        emailRedirectTo: redirectTo,
        ...(cleanName
          ? {
              data: {
                full_name: cleanName,
                name: cleanName,
              },
            }
          : {}),
      },
    });

    if (error) {
      throw error;
    }

    const hasSession = Boolean(data.session);
    const mappedUser = mapSupabaseUserToAuthUser(data.user, hasSession);
    if (hasSession && mappedUser) {
      cachedCurrentUser = mappedUser;
    }

    return {
      user: hasSession ? mappedUser : null,
      verificationSent: !hasSession,
      needsEmailConfirmation: Boolean(data.user && !hasSession),
    };
  } catch (err) {
    throw new Error(formatAuthError(err, 'email'));
  }
};

/**
 * Signs in an existing creator account with email & password in Supabase Auth.
 */
export const signInWithEmail = async (email: string, password: string): Promise<AuthUser> => {
  try {
    const supabase = await getSupabaseClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) {
      throw error;
    }
    const mapped = mapSupabaseUserToAuthUser(data.user, Boolean(data.session));
    if (!mapped) {
      throw new Error('Sign-in succeeded, but no user record was returned.');
    }
    cachedCurrentUser = mapped;
    return mapped;
  } catch (err) {
    throw new Error(formatAuthError(err, 'email'));
  }
};

/**
 * Sends a 6-digit passwordless email OTP code via Supabase Auth (creates account if new).
 * Ideal inside Instagram/TikTok/Facebook in-app WebViews where Google OAuth is restricted.
 */
export const sendEmailOtpCode = async (email: string): Promise<void> => {
  const cleanEmail = email.trim();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Please enter a valid email address.');
  }
  try {
    const supabase = await getSupabaseClient();
    const { error } = await supabase.auth.signInWithOtp({
      email: cleanEmail,
      options: {
        shouldCreateUser: true,
      },
    });
    if (error) {
      throw error;
    }
  } catch (err) {
    throw new Error(formatAuthError(err, 'email'));
  }
};

/**
 * Verifies a 6-digit email OTP code via Supabase Auth and returns the authenticated user
 * while keeping pending checkout handoff intact in localStorage.
 */
export const verifyEmailOtpCode = async (email: string, token: string): Promise<AuthUser> => {
  const cleanEmail = email.trim();
  const cleanToken = token.trim();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Please enter a valid email address.');
  }
  if (!/^\d{6}$/.test(cleanToken)) {
    throw new Error('Enter the 6-digit code from your email.');
  }
  try {
    const supabase = await getSupabaseClient();
    const { data, error } = await supabase.auth.verifyOtp({
      email: cleanEmail,
      token: cleanToken,
      type: 'email',
    });
    if (error) {
      throw error;
    }
    const mapped = mapSupabaseUserToAuthUser(data.user, Boolean(data.session));
    if (!mapped) {
      throw new Error('Verification succeeded, but no active session was returned.');
    }
    cachedCurrentUser = mapped;
    return mapped;
  } catch (err) {
    throw new Error(formatAuthError(err, 'email'));
  }
};

/**
 * Sends a password reset email via Supabase Auth.
 */
export const resetPassword = async (email: string): Promise<void> => {
  try {
    const supabase = await getSupabaseClient();
    const redirectTo =
      typeof window !== 'undefined' ? window.location.origin : undefined;
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo,
    });
    if (error) {
      throw error;
    }
  } catch (err) {
    throw new Error(formatAuthError(err, 'email'));
  }
};

/**
 * Resends the email verification link for the signed-in user.
 */
export const resendVerificationEmail = async (emailOverride?: string): Promise<void> => {
  const targetEmail = emailOverride?.trim() || cachedCurrentUser?.email || '';
  if (!targetEmail) {
    throw new Error('Sign in first to resend the verification email.');
  }
  try {
    const supabase = await getSupabaseClient();
    const redirectTo =
      typeof window !== 'undefined' ? window.location.origin : undefined;
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: targetEmail,
      options: { emailRedirectTo: redirectTo },
    });
    if (error) {
      throw error;
    }
  } catch (err) {
    throw new Error(formatAuthError(err, 'email'));
  }
};

/**
 * Refreshes the active Supabase session and fetches updated user metadata.
 */
export const reloadCurrentUser = async (): Promise<AuthUser | null> => {
  const supabase = await getSupabaseClient();
  await supabase.auth.refreshSession();
  const { data } = await supabase.auth.getUser();
  const session = await getSupabaseSession();
  const mapped = mapSupabaseUserToAuthUser(data.user, Boolean(session));
  cachedCurrentUser = mapped;
  return mapped;
};

export const getAccessToken = (): string | null => {
  return cachedAccessToken;
};

export const getCurrentUser = (): AuthUser | null => {
  return cachedCurrentUser;
};

export const logout = async (options?: { skipRemoteRevoke?: boolean }): Promise<void> => {
  cachedAccessToken = null;
  cachedCurrentUser = null;
  purgeBrowserSupabaseAuthStorage();
  if (options?.skipRemoteRevoke) {
    // Wait a microtask so any pending Supabase internal listener sees storage cleared,
    // still run local signOut defensively without network requests.
    try {
      const supabase = await getSupabaseClient();
      await supabase.auth.signOut({ scope: 'local' });
    } catch {
      // Ignore sign-out errors if client wasn't initialized yet
    }
    return;
  }
  try {
    const supabase = await getSupabaseClient();
    await supabase.auth.signOut({ scope: 'local' });
  } catch {
    // Ignore sign-out errors if client wasn't initialized yet
  }
};
