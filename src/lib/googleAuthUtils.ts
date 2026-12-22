export const GOOGLE_SIGNIN_QUERY_PARAM = 'ytm_google_auth';
export const PENDING_REDIRECT_STORAGE_KEY = 'ytm_google_redirect_pending_v1';
export const PENDING_REDIRECT_TTL_MS = 10 * 60 * 1000;

export interface GoogleAuthErrorMeta {
  code: string;
  isPopupBlocked: boolean;
  isPopupClosedByUser: boolean;
  inIframe: boolean;
  authUrl?: string;
}

export class GoogleAuthFlowError extends Error {
  readonly code: string;
  readonly isPopupBlocked: boolean;
  readonly isPopupClosedByUser: boolean;
  readonly inIframe: boolean;
  readonly authUrl?: string;

  constructor(message: string, meta: GoogleAuthErrorMeta) {
    super(message);
    this.name = 'GoogleAuthFlowError';
    this.code = meta.code;
    this.isPopupBlocked = meta.isPopupBlocked;
    this.isPopupClosedByUser = meta.isPopupClosedByUser;
    this.inIframe = meta.inIframe;
    this.authUrl = meta.authUrl;
  }
}

export interface PendingGoogleRedirectState {
  requireDocsScope: boolean;
  startedAt: number;
}

export type GoogleSignInOutcome<TUser> =
  | { status: 'signed_in'; user: TUser; accessToken: string | null }
  | { status: 'redirecting'; user: null; accessToken: null };

const SUPABASE_AUTH_STORAGE_KEY_PATTERN =
  /^sb-.*-auth-token|^supabase\.auth\.token$/i;

const PRIVATE_USER_STORAGE_KEY_PATTERN =
  /^(ytm:v3:|cutline_|youtumax_|mr_|ytm_|sb-|supabase\.auth\.token$|ytm_google_redirect_pending)/i;

export interface MinimalWebStorage {
  length: number;
  key: (index: number) => string | null;
  removeItem: (key: string) => void;
}

export function isPrivateUserStorageKey(key: string): boolean {
  if (!key) return false;
  return PRIVATE_USER_STORAGE_KEY_PATTERN.test(key);
}

export function purgeAuthStorageKeys(
  storage: MinimalWebStorage | null | undefined
): string[] {
  if (!storage) return [];
  const removed: string[] = [];
  try {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      if (k && SUPABASE_AUTH_STORAGE_KEY_PATTERN.test(k)) {
        keys.push(k);
      }
    }
    for (const k of keys) {
      storage.removeItem(k);
      removed.push(k);
    }
  } catch {
    // ignore storage access errors in restricted frames
  }
  return removed;
}

export function hasOAuthCallbackParams(href?: string): boolean {
  const rawHref =
    href !== undefined
      ? href
      : typeof window !== 'undefined'
        ? window.location.href
        : '';
  if (!rawHref) return false;
  try {
    const url = new URL(rawHref, 'http://localhost');
    const params = url.searchParams;
    if (params.has('error') || params.has('error_description') || params.has('error_code')) {
      return false;
    }
    if (params.has('code') || params.has('ytm_google_auth')) {
      return true;
    }
    const rawHash = (url.hash || '').toLowerCase();
    if (
      rawHash.includes('access_token=') ||
      rawHash.includes('refresh_token=') ||
      rawHash.includes('provider_token=') ||
      rawHash.includes('type=recovery')
    ) {
      return true;
    }
  } catch {
    const lower = rawHref.toLowerCase();
    if (lower.includes('error_description=') || lower.includes('error_code=')) {
      return false;
    }
    return (
      lower.includes('access_token=') ||
      lower.includes('refresh_token=') ||
      lower.includes('?code=') ||
      lower.includes('&code=')
    );
  }
  return false;
}

export function purgeUserLocalDataKeys(
  storage: MinimalWebStorage | null | undefined,
  options?: { preserveSupabaseAuth?: boolean }
): string[] {
  if (!storage) return [];
  const preserveSupabaseAuth = Boolean(options?.preserveSupabaseAuth);
  const removed: string[] = [];
  try {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      if (!k || !isPrivateUserStorageKey(k)) continue;
      if (
        preserveSupabaseAuth &&
        (/^sb-/i.test(k) ||
          /^supabase\.auth\.token$/i.test(k) ||
          /^ytm_google_redirect_pending/i.test(k) ||
          /^youtumax_pending_checkout_v1$/i.test(k) ||
          /^youtumax_attribution_v1$/i.test(k) ||
          /^youtumax_selected_plan$/i.test(k))
      ) {
        continue;
      }
      keys.push(k);
    }
    for (const k of keys) {
      storage.removeItem(k);
      removed.push(k);
    }
  } catch {
    // ignore storage access errors in restricted frames
  }
  return removed;
}

export function purgeBrowserSupabaseAuthStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    purgeAuthStorageKeys(window.localStorage);
  } catch {
    // ignore
  }
  try {
    purgeAuthStorageKeys(window.sessionStorage);
  } catch {
    // ignore
  }
}

export function clearAllUserLocalStorageKeys(options?: {
  preserveSupabaseAuth?: boolean;
}): {
  localRemoved: string[];
  sessionRemoved: string[];
} {
  if (typeof window === 'undefined') {
    return { localRemoved: [], sessionRemoved: [] };
  }
  let localRemoved: string[] = [];
  let sessionRemoved: string[] = [];
  try {
    localRemoved = purgeUserLocalDataKeys(window.localStorage, options);
  } catch {
    // ignore
  }
  try {
    sessionRemoved = purgeUserLocalDataKeys(window.sessionStorage, options);
  } catch {
    // ignore
  }
  return { localRemoved, sessionRemoved };
}

export function extractAuthErrorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const val = (error as { code?: unknown }).code;
    return typeof val === 'string' ? val : String(val ?? '');
  }
  return '';
}

export function extractAuthErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (typeof error === 'object' && error !== null) {
    const obj = error as Record<string, unknown>;
    if (typeof obj.message === 'string' && obj.message.trim()) return obj.message;
    if (typeof obj.msg === 'string' && obj.msg.trim()) return obj.msg;
    if (typeof obj.error_description === 'string' && obj.error_description.trim()) {
      return obj.error_description;
    }
    if (typeof obj.error === 'string' && obj.error.trim()) return obj.error;
    if (obj.message !== undefined && obj.message !== null) return String(obj.message);
  }
  return String(error ?? '');
}

export function isPopupBlockedError(error: unknown): boolean {
  if (error instanceof GoogleAuthFlowError && error.isPopupBlocked) {
    return true;
  }
  const code = extractAuthErrorCode(error).toLowerCase();
  const msg = extractAuthErrorMessage(error).toLowerCase();
  if (
    code === 'auth/popup-blocked' ||
    code === 'popup_failed_to_open' ||
    code === 'auth/operation-not-supported-in-this-environment'
  ) {
    return true;
  }
  return (
    (msg.includes('popup') && (msg.includes('blocked') || msg.includes('failed to open'))) ||
    msg.includes('popup_failed_to_open')
  );
}

export function isPopupClosedByUserError(error: unknown): boolean {
  if (error instanceof GoogleAuthFlowError && error.isPopupClosedByUser) {
    return true;
  }
  const code = extractAuthErrorCode(error).toLowerCase();
  const msg = extractAuthErrorMessage(error).toLowerCase();
  return (
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request' ||
    msg.includes('closed before completing') ||
    msg.includes('popup_closed')
  );
}

export function isStorageBlockedError(error: unknown): boolean {
  const code = extractAuthErrorCode(error).toLowerCase();
  const msg = extractAuthErrorMessage(error).toLowerCase();
  return (
    code === 'auth/missing-initial-state' ||
    code === 'auth/web-storage-unsupported' ||
    msg.includes('sessionstorage') ||
    msg.includes('initial state')
  );
}

export function isRunningInsideIframe(win?: { self?: unknown; top?: unknown } | null): boolean {
  const target = win ?? (typeof window !== 'undefined' ? window : null);
  if (!target) return false;
  try {
    return target.self !== target.top;
  } catch {
    // Cross-origin frame access throws SecurityError -> definitely inside a cross-origin iframe
    return true;
  }
}

export function resolveGoogleSignInStrategy(options: {
  inIframe: boolean;
  popupError: unknown;
}): 'redirect' | 'iframe_tab_fallback' | 'error' {
  if (isPopupBlockedError(options.popupError)) {
    return options.inIframe ? 'iframe_tab_fallback' : 'redirect';
  }
  return 'error';
}

export function buildStandaloneGoogleSignInUrl(
  currentHref: string,
  requireDocsScope = false
): string {
  try {
    const url = new URL(currentHref);
    url.searchParams.set(GOOGLE_SIGNIN_QUERY_PARAM, requireDocsScope ? 'docs' : 'signin');
    return url.toString();
  } catch {
    return `?${GOOGLE_SIGNIN_QUERY_PARAM}=${requireDocsScope ? 'docs' : 'signin'}`;
  }
}

export function readPendingUrlGoogleSignInAction(
  search: string
): { requireDocsScope: boolean } | null {
  try {
    const params = new URLSearchParams(search);
    const val = params.get(GOOGLE_SIGNIN_QUERY_PARAM);
    if (val === 'docs') return { requireDocsScope: true };
    if (val === 'signin') return { requireDocsScope: false };
    return null;
  } catch {
    return null;
  }
}

export function stripGoogleSignInQueryParam(currentHref: string): string {
  try {
    const url = new URL(currentHref);
    url.searchParams.delete(GOOGLE_SIGNIN_QUERY_PARAM);
    return url.toString();
  } catch {
    return currentHref;
  }
}

export function serializePendingRedirect(
  state: PendingGoogleRedirectState
): string {
  return JSON.stringify(state);
}

export function parsePendingRedirect(
  raw: string | null | undefined,
  nowMs = Date.now()
): PendingGoogleRedirectState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PendingGoogleRedirectState>;
    if (typeof parsed.startedAt !== 'number' || !Number.isFinite(parsed.startedAt)) {
      return null;
    }
    if (nowMs - parsed.startedAt > PENDING_REDIRECT_TTL_MS || nowMs < parsed.startedAt - 60_000) {
      return null;
    }
    return {
      requireDocsScope: Boolean(parsed.requireDocsScope),
      startedAt: parsed.startedAt,
    };
  } catch {
    return null;
  }
}

export function isAuthRateLimitError(error: unknown): boolean {
  const code = extractAuthErrorCode(error).toLowerCase();
  const rawMessage = extractAuthErrorMessage(error).toLowerCase();
  const status =
    error && typeof error === 'object' && 'status' in error
      ? Number((error as { status?: unknown }).status)
      : NaN;
  return (
    status === 429 ||
    code === 'over_email_send_rate_limit' ||
    code === 'over_request_rate_limit' ||
    code === 'auth/too-many-requests' ||
    rawMessage.includes('over_email_send_rate_limit') ||
    rawMessage.includes('email rate limit') ||
    rawMessage.includes('too many requests') ||
    rawMessage.includes('rate limit exceeded') ||
    rawMessage.includes('for security purposes, you can only request this after')
  );
}

export function formatSupabaseAuthErrorMessage(
  error: unknown,
  context: 'google' | 'email' = 'email',
  options?: { inIframe?: boolean }
): string {
  const code = extractAuthErrorCode(error).toLowerCase();
  const rawMessage = extractAuthErrorMessage(error);
  const lowerRaw = rawMessage.toLowerCase();

  if (isStorageBlockedError(error)) {
    return 'Browser storage was blocked during sign-in. Disable Private Browsing or open YouTuMax in a normal browser tab and try again.';
  }

  if (isPopupBlockedError(error)) {
    if (options?.inIframe) {
      return 'Google Sign-In requires a top-level browser tab in this preview. Click "Open Google Sign-In in New Tab" below to finish signing in.';
    }
    return 'Your browser blocked the sign-in window. Click "Sign in in this tab" below to continue.';
  }

  if (isPopupClosedByUserError(error)) {
    return 'Google sign-in window was closed before completing.';
  }

  if (isAuthRateLimitError(error)) {
    return 'Too many confirmation emails were sent recently. Wait a few minutes before trying again, or switch to Sign In if you already created an account.';
  }

  if (
    lowerRaw.includes('invalid login credentials') ||
    lowerRaw.includes('invalid_credentials')
  ) {
    return 'Incorrect email or password. Double-check your credentials or use Forgot Password.';
  }
  if (lowerRaw.includes('email not confirmed')) {
    return 'Please confirm your email address first using the link sent to your inbox, then sign in.';
  }
  if (
    lowerRaw.includes('user already registered') ||
    lowerRaw.includes('already been registered')
  ) {
    return 'An account with this email already exists. Switch to Sign In or reset your password.';
  }
  if (lowerRaw.includes('password should be at least') || lowerRaw.includes('weak_password')) {
    return 'Password must be at least 6 characters long.';
  }
  if (
    code === 'email_address_invalid' ||
    code === 'auth/invalid-email' ||
    lowerRaw.includes('email_address_invalid') ||
    lowerRaw.includes('unable to validate email address') ||
    lowerRaw.includes('invalid email') ||
    (lowerRaw.includes('email address') && lowerRaw.includes('is invalid'))
  ) {
    return 'That email address could not be accepted. Please use a valid, real email address (avoid reserved test domains like @example.com).';
  }
  if (lowerRaw.includes('provider is not enabled') || lowerRaw.includes('unsupported provider')) {
    return context === 'google'
      ? 'Google OAuth provider is not enabled yet in Supabase Authentication settings.'
      : 'Email sign-in is not enabled yet in Supabase Authentication settings.';
  }

  switch (code) {
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Switch to Sign In or reset your password.';
    case 'auth/invalid-email':
    case 'email_address_invalid':
      return 'That email address could not be accepted. Please use a valid, real email address (avoid reserved test domains like @example.com).';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return context === 'google'
        ? 'Google sign-in credential could not be verified. Tap "Continue with Google" again.'
        : 'Incorrect email or password. Double-check your credentials or use Forgot Password.';
    case 'auth/too-many-requests':
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      return 'Too many confirmation emails were sent recently. Wait a few minutes before trying again, or switch to Sign In if you already created an account.';
    case 'auth/network-request-failed':
      return 'Network error while connecting to authentication service. Check your connection and try again.';
    default:
      if (rawMessage && rawMessage !== '[object Object]') {
        return rawMessage;
      }
      return 'Authentication could not be completed. Please try again.';
  }
}

export const formatFirebaseAuthErrorMessage = formatSupabaseAuthErrorMessage;

export function createGoogleFlowError(
  error: unknown,
  options?: { inIframe?: boolean }
): GoogleAuthFlowError {
  if (error instanceof GoogleAuthFlowError) {
    return error;
  }
  const inIframe = options?.inIframe ?? false;
  const code = extractAuthErrorCode(error) || (isPopupBlockedError(error) ? 'auth/popup-blocked' : '');
  return new GoogleAuthFlowError(
    formatFirebaseAuthErrorMessage(error, 'google', { inIframe }),
    {
      code,
      isPopupBlocked: isPopupBlockedError(error),
      isPopupClosedByUser: isPopupClosedByUserError(error),
      inIframe,
    }
  );
}

export async function executeGoogleSignInWithFallback<TUser>(deps: {
  requireDocsScope: boolean;
  inIframe: boolean;
  signInPopup: () => Promise<{ user: TUser; accessToken: string | null }>;
  signInRedirect: () => Promise<void>;
  savePendingRedirect: (state: PendingGoogleRedirectState) => void;
  clearPendingRedirect: () => void;
  nowMs?: () => number;
}): Promise<GoogleSignInOutcome<TUser>> {
  try {
    const signedIn = await deps.signInPopup();
    return {
      status: 'signed_in',
      user: signedIn.user,
      accessToken: signedIn.accessToken,
    };
  } catch (popupErr) {
    const strategy = resolveGoogleSignInStrategy({
      inIframe: deps.inIframe,
      popupError: popupErr,
    });

    if (strategy === 'redirect') {
      deps.savePendingRedirect({
        requireDocsScope: deps.requireDocsScope,
        startedAt: (deps.nowMs ?? Date.now)(),
      });
      try {
        await deps.signInRedirect();
        return { status: 'redirecting', user: null, accessToken: null };
      } catch (redirectErr) {
        deps.clearPendingRedirect();
        throw createGoogleFlowError(redirectErr, { inIframe: false });
      }
    }

    throw createGoogleFlowError(popupErr, { inIframe: deps.inIframe });
  }
}
