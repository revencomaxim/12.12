import type { Request } from 'express';
import { setBoundedMapEntry } from '../src/utils/boundedMap.ts';
import type { AuthenticatedUser } from '../src/lib/supabaseAdmin.ts';

export const DEFAULT_FREE_STARTER_MAX_PER_IP_24H = 3;
export const FREE_STARTER_WINDOW_MS = 24 * 60 * 60 * 1000;
export const SIGNUP_GUARD_RATE_LIMIT_MAX_PER_15M = 20;
export const SIGNUP_GUARD_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;

export const STARTER_GRANT_THROTTLED_MESSAGE =
  'Free starter credit limit reached on this network today. Upgrade or contact support@youtumax.com if this is a shared studio.';

export const DISPOSABLE_EMAIL_ERROR_MESSAGE =
  'Please use a permanent personal or work email address — temporary or disposable email domains are not eligible for free starter credits.';

export const EMAIL_VERIFICATION_REQUIRED_MESSAGE =
  'Verify your email address to unlock your 30 free starter credits.';

const MAX_TRACKED_IPS = 10_000;
const MAX_TRACKED_THROTTLED_USERS = 10_000;

/**
 * Curated list of top throwaway / disposable / temp-mail domains (~75 domains).
 * Legitimate consumer providers (gmail.com, googlemail.com, icloud.com, outlook.com,
 * hotmail.com, live.com, yahoo.com, proton.me, protonmail.com, gmx.de, web.de, t-online.de)
 * and normal custom business domains are NEVER listed here.
 */
export const DISPOSABLE_EMAIL_DOMAINS: ReadonlySet<string> = new Set([
  '10minutemail.com',
  '10minutemail.net',
  '10minutemail.org',
  '10minmail.com',
  '20minutemail.com',
  '33mail.com',
  'anonbox.net',
  'binkmail.com',
  'bobmail.info',
  'burnermail.io',
  'burner.kiwi',
  'crazymailing.com',
  'deadaddress.com',
  'discard.email',
  'discardmail.com',
  'discardmail.de',
  'disposable-email.ml',
  'disposableaddress.com',
  'disposableemailaddresses.com',
  'disposableinbox.com',
  'dispostable.com',
  'dodgeit.com',
  'dodgit.com',
  'dropmail.me',
  'emailondeck.com',
  'emailtemporanea.com',
  'emailtemporanea.net',
  'emailtemporario.com.br',
  'emailthe.net',
  'fakemail.net',
  'fakemailgenerator.com',
  'fakeinbox.com',
  'fakeinbox.net',
  'filzmail.com',
  'getairmail.com',
  'getnada.com',
  'getonemail.com',
  'grr.la',
  'guerrillamail.biz',
  'guerrillamail.com',
  'guerrillamail.de',
  'guerrillamail.info',
  'guerrillamail.net',
  'guerrillamail.org',
  'guerrillamailblock.com',
  'harakirimail.com',
  'imgof.com',
  'inboxalias.com',
  'inboxkitten.com',
  'incognitomail.com',
  'incognitomail.net',
  'incognitomail.org',
  'jetable.org',
  'koszmail.pl',
  'kurzepost.de',
  'mail-temporaire.fr',
  'mailcatch.com',
  'maildrop.cc',
  'mailexpire.com',
  'mailforspam.com',
  'mailhazard.com',
  'mailinator.com',
  'mailinator.net',
  'mailinator.org',
  'mailinator2.com',
  'mailnesia.com',
  'mailnull.com',
  'mailsac.com',
  'meltmail.com',
  'mintemail.com',
  'moakt.com',
  'mohmal.com',
  'mt2014.com',
  'mytemp.email',
  'mytrashmail.com',
  'nada.email',
  'nada.ltd',
  'nowmymail.com',
  'objectmail.com',
  'oneoffemail.com',
  'ownmail.net',
  'pokemail.net',
  'proxymail.eu',
  'putthisinyourspamdatabase.com',
  'quickinbox.com',
  'rcpt.at',
  'sharklasers.com',
  'shieldedmail.com',
  'shitmail.me',
  'shortmail.net',
  'sneakemail.com',
  'sofimail.com',
  'spam4.me',
  'spamavert.com',
  'spambox.us',
  'spamcannon.com',
  'spamcannon.net',
  'spamcon.org',
  'spamcorptastic.com',
  'spamcowboy.com',
  'spamday.com',
  'spamex.com',
  'spamfree24.org',
  'spamgourmet.com',
  'spamherelots.com',
  'spamhereplease.com',
  'spamhole.com',
  'spaml.com',
  'spammotel.com',
  'spamobox.com',
  'spamspot.com',
  'spamthis.co.uk',
  'superrito.com',
  'teleworm.us',
  'temp-mail.io',
  'temp-mail.org',
  'temp-mail.ru',
  'tempail.com',
  'tempalias.com',
  'tempe-mail.com',
  'tempemail.co.za',
  'tempemail.com',
  'tempemail.net',
  'tempinbox.co.uk',
  'tempinbox.com',
  'tempmail.com',
  'tempmail.de',
  'tempmail.eu',
  'tempmail.it',
  'tempmail.net',
  'tempmail.plus',
  'tempmailaddress.com',
  'tempmailer.com',
  'tempmailo.com',
  'tempomail.fr',
  'temporaryemail.net',
  'temporaryinbox.com',
  'throwawayemailaddress.com',
  'throwawaymail.com',
  'tmail.ws',
  'tmpmail.net',
  'tmpmail.org',
  'trash-mail.at',
  'trash-mail.com',
  'trash-mail.de',
  'trash2009.com',
  'trashdevil.com',
  'trashemail.de',
  'trashmail.at',
  'trashmail.com',
  'trashmail.de',
  'trashmail.me',
  'trashmail.net',
  'trashmail.org',
  'trashymail.com',
  'wegwerfadresse.de',
  'wegwerfemail.com',
  'wegwerfemail.de',
  'wegwerfmail.de',
  'wegwerfmail.net',
  'wegwerfmail.org',
  'yopmail.com',
  'yopmail.fr',
  'yopmail.net',
  'zippymail.info',
]);

/**
 * Normalizes and validates basic email structure, returning the lowercase domain or null.
 */
export function extractEmailDomain(email: string): string | null {
  const cleaned = String(email || '').trim().toLowerCase();
  if (!cleaned || cleaned.length > 320) return null;
  const atIndex = cleaned.lastIndexOf('@');
  if (atIndex <= 0 || atIndex === cleaned.length - 1) return null;
  // Reject spaces or multiple @ signs
  if (cleaned.indexOf('@') !== atIndex || /\s/.test(cleaned)) return null;
  const domain = cleaned.slice(atIndex + 1).replace(/\.+$/, '');
  if (!domain || !domain.includes('.') || domain.startsWith('.') || domain.includes('..')) {
    return null;
  }
  return domain;
}

/**
 * Returns true if the email address belongs to a known throwaway / disposable domain
 * (including any subdomain such as `sub.yopmail.com`).
 */
export function isDisposableEmail(email: string): boolean {
  const domain = extractEmailDomain(email);
  if (!domain) return false;

  if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) {
    return true;
  }

  // Subdomain matching (e.g. "foo.bar.yopmail.com" -> "bar.yopmail.com" -> "yopmail.com")
  const parts = domain.split('.');
  for (let i = 1; i <= parts.length - 2; i += 1) {
    const parent = parts.slice(i).join('.');
    if (DISPOSABLE_EMAIL_DOMAINS.has(parent)) {
      return true;
    }
  }
  return false;
}

export function normalizeClientIp(rawIp: string | null | undefined): string {
  const raw = String(rawIp || '').trim();
  if (!raw) return 'unknown';
  const first = raw.split(',')[0]?.trim() || raw;
  if (first.startsWith('::ffff:')) {
    return first.slice('::ffff:'.length).trim() || 'unknown';
  }
  return first;
}

/**
 * Safely extracts the client IP respecting Express's `trust proxy` configuration
 * (so Railway / reverse-proxy headers are parsed without trusting spoofable leftmost hops).
 */
export function extractClientIpForAbuseGuard(
  req: Pick<Request, 'ip' | 'socket'> | { ip?: string | null; socket?: { remoteAddress?: string | null } } | null | undefined
): string {
  if (!req) return 'unknown';
  if (typeof req.ip === 'string' && req.ip.trim()) {
    return normalizeClientIp(req.ip);
  }
  const remoteAddr = req.socket?.remoteAddress;
  if (typeof remoteAddr === 'string' && remoteAddr.trim()) {
    return normalizeClientIp(remoteAddr);
  }
  return 'unknown';
}

export function resolveFreeStarterMaxPerIp24h(
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>
): number {
  const raw = Number(env.FREE_STARTER_MAX_PER_IP_24H);
  if (Number.isFinite(raw) && raw >= 1 && raw <= 100) {
    return Math.floor(raw);
  }
  return DEFAULT_FREE_STARTER_MAX_PER_IP_24H;
}

interface IpStarterGrantEntry {
  userId: string;
  grantedAtMs: number;
}

const ipStarterGrantHistory = new Map<string, IpStarterGrantEntry[]>();
const throttledStarterUsers = new Map<string, number>();
const signupGuardRateHistory = new Map<string, number[]>();

function pruneIpStarterEntries(entries: IpStarterGrantEntry[], cutoffMs: number): IpStarterGrantEntry[] {
  return entries.filter((e) => e.grantedAtMs > cutoffMs);
}

export interface FreeStarterIpEvaluation {
  allowed: boolean;
  grantedStarterCredits: number;
  starterGrantThrottled: boolean;
  notice: string | null;
  grantsInWindow: number;
  maxPer24h: number;
}

/**
 * Evaluates and records a brand-new Free starter wallet credit grant for an IP address.
 * - Up to `FREE_STARTER_MAX_PER_IP_24H` (default 3) distinct new Free wallets per IP in 24h receive `defaultStarterCredits` (30).
 * - The 4th+ distinct new Free wallet from the same IP in 24h still succeeds in creating the account/wallet,
 *   but receives `0` starter credits with `starterGrantThrottled: true`.
 * - Owners/admins are NEVER throttled.
 * - Re-evaluating for the same `userId` already counted in the window is idempotent.
 */
export function evaluateAndRecordFreeStarterGrantForIp(params: {
  ip?: string | null;
  userId: string;
  isUnlimitedOwner?: boolean;
  defaultStarterCredits?: number;
  nowMs?: number;
  env?: Record<string, string | undefined>;
}): FreeStarterIpEvaluation {
  const defaultCredits = params.defaultStarterCredits ?? 30;
  const maxPer24h = resolveFreeStarterMaxPerIp24h(params.env);
  const cleanUserId = String(params.userId || '').trim();
  const normalizedIp = normalizeClientIp(params.ip);
  const nowMs = params.nowMs ?? Date.now();

  if (params.isUnlimitedOwner || !cleanUserId || normalizedIp === 'unknown') {
    return {
      allowed: true,
      grantedStarterCredits: defaultCredits,
      starterGrantThrottled: false,
      notice: null,
      grantsInWindow: 0,
      maxPer24h,
    };
  }

  const cutoffMs = nowMs - FREE_STARTER_WINDOW_MS;
  const existing = pruneIpStarterEntries(ipStarterGrantHistory.get(normalizedIp) || [], cutoffMs);

  // Idempotent if this exact userId was already counted in the active window
  if (existing.some((entry) => entry.userId === cleanUserId)) {
    setBoundedMapEntry(ipStarterGrantHistory, normalizedIp, existing, MAX_TRACKED_IPS);
    return {
      allowed: true,
      grantedStarterCredits: defaultCredits,
      starterGrantThrottled: false,
      notice: null,
      grantsInWindow: existing.length,
      maxPer24h,
    };
  }

  if (existing.length >= maxPer24h) {
    setBoundedMapEntry(ipStarterGrantHistory, normalizedIp, existing, MAX_TRACKED_IPS);
    setBoundedMapEntry(throttledStarterUsers, cleanUserId, nowMs, MAX_TRACKED_THROTTLED_USERS);
    return {
      allowed: false,
      grantedStarterCredits: 0,
      starterGrantThrottled: true,
      notice: STARTER_GRANT_THROTTLED_MESSAGE,
      grantsInWindow: existing.length,
      maxPer24h,
    };
  }

  const updated = [...existing, { userId: cleanUserId, grantedAtMs: nowMs }];
  setBoundedMapEntry(ipStarterGrantHistory, normalizedIp, updated, MAX_TRACKED_IPS);
  throttledStarterUsers.delete(cleanUserId);

  return {
    allowed: true,
    grantedStarterCredits: defaultCredits,
    starterGrantThrottled: false,
    notice: null,
    grantsInWindow: updated.length,
    maxPer24h,
  };
}

export function getUserStarterGrantThrottleState(
  userId: string,
  nowMs: number = Date.now()
): { starterGrantThrottled: boolean; starterGrantNotice: string | null } {
  const cleanUserId = String(userId || '').trim();
  if (!cleanUserId) {
    return { starterGrantThrottled: false, starterGrantNotice: null };
  }
  const recordedAt = throttledStarterUsers.get(cleanUserId);
  if (!recordedAt || nowMs - recordedAt > FREE_STARTER_WINDOW_MS) {
    if (recordedAt) throttledStarterUsers.delete(cleanUserId);
    return { starterGrantThrottled: false, starterGrantNotice: null };
  }
  return {
    starterGrantThrottled: true,
    starterGrantNotice: STARTER_GRANT_THROTTLED_MESSAGE,
  };
}

export function checkSignupGuardRateLimit(params: {
  ip?: string | null;
  nowMs?: number;
  maxRequests?: number;
}): { allowed: boolean; retryAfterSeconds: number; remaining: number } {
  const normalizedIp = normalizeClientIp(params.ip);
  const nowMs = params.nowMs ?? Date.now();
  const limit = params.maxRequests ?? SIGNUP_GUARD_RATE_LIMIT_MAX_PER_15M;
  const cutoff = nowMs - SIGNUP_GUARD_RATE_LIMIT_WINDOW_MS;

  const recent = (signupGuardRateHistory.get(normalizedIp) || []).filter((ts) => ts > cutoff);
  if (recent.length >= limit) {
    const oldest = recent[0] ?? nowMs;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldest + SIGNUP_GUARD_RATE_LIMIT_WINDOW_MS - nowMs) / 1000)
    );
    setBoundedMapEntry(signupGuardRateHistory, normalizedIp, recent, MAX_TRACKED_IPS);
    return { allowed: false, retryAfterSeconds, remaining: 0 };
  }

  recent.push(nowMs);
  setBoundedMapEntry(signupGuardRateHistory, normalizedIp, recent, MAX_TRACKED_IPS);
  return {
    allowed: true,
    retryAfterSeconds: 0,
    remaining: Math.max(0, limit - recent.length),
  };
}

export function resetSignupAbuseGuardForTests(): void {
  ipStarterGrantHistory.clear();
  throttledStarterUsers.clear();
  signupGuardRateHistory.clear();
}

export interface TurnstileVerificationResult {
  verified: boolean;
  bypassed: boolean;
  error?: string;
}

/**
 * Verifies a Cloudflare Turnstile response token when `TURNSTILE_SECRET_KEY` is configured.
 * When `TURNSTILE_SECRET_KEY` is unset, cleanly no-ops and returns `{ verified: true, bypassed: true }`.
 */
export async function verifyTurnstileToken(params: {
  token?: string | null;
  remoteIp?: string | null;
  secretKey?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<TurnstileVerificationResult> {
  const secret = String(
    params.secretKey !== undefined ? params.secretKey ?? '' : process.env.TURNSTILE_SECRET_KEY || ''
  ).trim();

  if (!secret) {
    return { verified: true, bypassed: true };
  }

  const cleanToken = String(params.token || '').trim();
  if (!cleanToken) {
    return {
      verified: false,
      bypassed: false,
      error: 'Please complete the human verification check before creating an account.',
    };
  }

  const fetchFn = params.fetchImpl ?? globalThis.fetch;
  const form = new URLSearchParams();
  form.set('secret', secret);
  form.set('response', cleanToken);
  const ip = normalizeClientIp(params.remoteIp);
  if (ip && ip !== 'unknown') {
    form.set('remoteip', ip);
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5_000);
  try {
    const res = await fetchFn('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        verified: false,
        bypassed: false,
        error: 'Human verification service returned an error. Please retry.',
      };
    }
    const payload = (await res.json()) as { success?: boolean; 'error-codes'?: string[] };
    if (payload?.success === true) {
      return { verified: true, bypassed: false };
    }
    return {
      verified: false,
      bypassed: false,
      error: 'Human verification check failed or expired. Please try again.',
    };
  } catch {
    return {
      verified: false,
      bypassed: false,
      error: 'Could not complete human verification right now. Please try again.',
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

const TRUSTED_OAUTH_PROVIDERS = new Set([
  'google',
  'apple',
  'github',
  'facebook',
  'azure',
  'discord',
  'twitter',
  'x',
  'linkedin',
  'linkedin_oidc',
  'spotify',
  'twitch',
]);

export interface EmailVerificationCheckUser {
  email_verified?: boolean;
  emailVerified?: boolean;
  provider?: string | null;
  app_metadata?: Record<string, unknown> | null;
}

/**
 * Determines whether an authenticated user has a verified email (either confirmed email
 * via `email_confirmed_at` or authenticated via a trusted OAuth provider like Google).
 */
export function isUserEmailVerifiedForCredits(
  user: AuthenticatedUser | EmailVerificationCheckUser | null | undefined
): boolean {
  if (!user) return true;
  if (user.email_verified === true) return true;
  if ('emailVerified' in user && user.emailVerified === true) return true;

  const provider = String(user.provider || user.app_metadata?.provider || '')
    .trim()
    .toLowerCase();
  if (provider && TRUSTED_OAUTH_PROVIDERS.has(provider)) {
    return true;
  }

  const providers = Array.isArray(user.app_metadata?.providers)
    ? (user.app_metadata?.providers as unknown[])
    : [];
  for (const p of providers) {
    const normalized = String(p || '').trim().toLowerCase();
    if (normalized && TRUSTED_OAUTH_PROVIDERS.has(normalized)) {
      return true;
    }
  }

  // If explicitly marked false, fail closed; if omitted (e.g. legacy internal unit-test actor), allow.
  if (user.email_verified === false) return false;
  if ('emailVerified' in user && user.emailVerified === false) return false;
  return true;
}

export class EmailVerificationRequiredError extends Error {
  public readonly httpStatus = 403;
  public readonly code = 'EMAIL_VERIFICATION_REQUIRED' as const;

  constructor(message: string = EMAIL_VERIFICATION_REQUIRED_MESSAGE) {
    super(message);
    this.name = 'EmailVerificationRequiredError';
  }

  toResponseBody() {
    return {
      error: this.code,
      code: this.code,
      message: this.message,
    };
  }
}

export function isEmailVerificationRequiredError(
  err: unknown
): err is EmailVerificationRequiredError {
  return err instanceof EmailVerificationRequiredError;
}
