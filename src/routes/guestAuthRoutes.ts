import crypto from 'crypto';
import { Router, type Request, type Response } from 'express';
import {
  GUEST_MAX_DURATION_MS,
  GUEST_SESSION_COOKIE_NAME,
  clampGuestExpiry,
  getGuestRemainingMs,
  isGuestSessionExpired,
  parseCookieValue,
} from '../utils/guestSessionUtils.ts';
import { SlidingWindowRateLimiter } from '../utils/aiCostOptimization.ts';
import { getRequestUiLanguage, localizeServerError } from '../../server/requestLanguage.ts';

interface GuestTokenPayload {
  gid: string;
  iat: number;
  exp: number;
}

export interface GuestTokenVerifyResult {
  valid: boolean;
  expired: boolean;
  revoked: boolean;
  payload?: GuestTokenPayload;
}

// Read explicit env secret or generate an ephemeral CSPRNG key per runtime (warn in production)
const EXPLICIT_GUEST_SECRET = process.env.GUEST_SESSION_SECRET?.trim() || '';
if (!EXPLICIT_GUEST_SECRET && process.env.NODE_ENV === 'production') {
  console.warn(
    '[guest-auth] WARNING: GUEST_SESSION_SECRET is not configured in production. Multi-instance Cloud Run scaling requires a shared GUEST_SESSION_SECRET.'
  );
}
const RUNTIME_GUEST_SECRET = EXPLICIT_GUEST_SECRET || crypto.randomBytes(32).toString('hex');

export function createGuestTokenStore(signingSecret = RUNTIME_GUEST_SECRET) {
  const revokedIds = new Map<string, number>();

  const pruneRevoked = (nowMs = Date.now()) => {
    for (const [gid, expMs] of revokedIds.entries()) {
      if (nowMs >= expMs) {
        revokedIds.delete(gid);
      }
    }
  };

  const signPayload = (payloadB64: string): string =>
    crypto.createHmac('sha256', signingSecret).update(payloadB64).digest('base64url');

  const issueToken = (nowMs = Date.now()): { token: string; payload: GuestTokenPayload } => {
    const iat = Math.floor(nowMs);
    const exp = clampGuestExpiry(iat, iat + GUEST_MAX_DURATION_MS);
    const payload: GuestTokenPayload = {
      gid: crypto.randomUUID(),
      iat,
      exp,
    };
    const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sigB64 = signPayload(payloadB64);
    return { token: `${payloadB64}.${sigB64}`, payload };
  };

  const verifyToken = (token: string | null | undefined, nowMs = Date.now()): GuestTokenVerifyResult => {
    if (!token || typeof token !== 'string') {
      return { valid: false, expired: false, revoked: false };
    }
    const dotIndex = token.indexOf('.');
    if (dotIndex <= 0 || dotIndex === token.length - 1) {
      return { valid: false, expired: false, revoked: false };
    }
    const payloadB64 = token.slice(0, dotIndex);
    const sigB64 = token.slice(dotIndex + 1);
    const expectedSig = signPayload(payloadB64);

    const actualBuf = Buffer.from(sigB64, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (
      actualBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(actualBuf, expectedBuf)
    ) {
      return { valid: false, expired: false, revoked: false };
    }

    try {
      const parsed = JSON.parse(
        Buffer.from(payloadB64, 'base64url').toString('utf8')
      ) as Partial<GuestTokenPayload>;
      if (
        typeof parsed.gid !== 'string' ||
        !parsed.gid ||
        typeof parsed.iat !== 'number' ||
        typeof parsed.exp !== 'number' ||
        !Number.isFinite(parsed.iat) ||
        !Number.isFinite(parsed.exp)
      ) {
        return { valid: false, expired: false, revoked: false };
      }

      const clampedExp = clampGuestExpiry(parsed.iat, parsed.exp);
      if (parsed.exp > clampedExp) {
        return { valid: false, expired: true, revoked: false };
      }

      if (revokedIds.has(parsed.gid)) {
        return { valid: false, expired: false, revoked: true };
      }

      if (isGuestSessionExpired(clampedExp, nowMs)) {
        return { valid: false, expired: true, revoked: false };
      }

      return {
        valid: true,
        expired: false,
        revoked: false,
        payload: { gid: parsed.gid, iat: parsed.iat, exp: clampedExp },
      };
    } catch {
      return { valid: false, expired: false, revoked: false };
    }
  };

  const revokeToken = (token: string | null | undefined, nowMs = Date.now()): void => {
    pruneRevoked(nowMs);
    if (!token) return;
    const check = verifyToken(token, nowMs);
    if (check.payload) {
      revokedIds.set(check.payload.gid, check.payload.exp);
      return;
    }
    // Also decode un-expired payload if signature was valid so future replay is blocked
    const dotIndex = token.indexOf('.');
    if (dotIndex > 0) {
      const payloadB64 = token.slice(0, dotIndex);
      const sigB64 = token.slice(dotIndex + 1);
      const expectedSig = signPayload(payloadB64);
      const a = Buffer.from(sigB64, 'utf8');
      const b = Buffer.from(expectedSig, 'utf8');
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        try {
          const parsed = JSON.parse(
            Buffer.from(payloadB64, 'base64url').toString('utf8')
          ) as Partial<GuestTokenPayload>;
          if (typeof parsed.gid === 'string' && typeof parsed.exp === 'number') {
            revokedIds.set(parsed.gid, clampGuestExpiry(parsed.iat ?? nowMs, parsed.exp));
          }
        } catch {
          // ignore
        }
      }
    }
  };

  return { issueToken, verifyToken, revokeToken };
}

export const sharedGuestTokenStore = createGuestTokenStore();

function isRequestHttps(req: Request): boolean {
  const forwardedProto = String(req.header('x-forwarded-proto') || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return Boolean(req.secure || forwardedProto === 'https');
}

function buildGuestCookieString(token: string, maxAgeSeconds: number, https: boolean): string {
  const parts = [
    `${GUEST_SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
  ];
  if (https) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

function setGuestCookie(res: Response, req: Request, token: string, maxAgeSeconds: number): void {
  res.setHeader('Set-Cookie', buildGuestCookieString(token, maxAgeSeconds, isRequestHttps(req)));
}

function clearGuestCookie(res: Response, req: Request): void {
  res.setHeader('Set-Cookie', buildGuestCookieString('', 0, isRequestHttps(req)));
}

export function extractGuestTokenFromHeaders(headers: {
  authorization?: string | string[];
  cookie?: string | string[];
}): string | null {
  const rawAuth = Array.isArray(headers.authorization)
    ? headers.authorization[0]
    : headers.authorization || '';
  if (rawAuth.startsWith('Bearer ')) {
    const bearer = rawAuth.slice('Bearer '.length).trim();
    if (bearer) return bearer;
  }
  const rawCookie = Array.isArray(headers.cookie) ? headers.cookie.join('; ') : headers.cookie;
  return parseCookieValue(rawCookie, GUEST_SESSION_COOKIE_NAME);
}

export function extractRequestGuestToken(req: Request): string | null {
  return extractGuestTokenFromHeaders({
    authorization: req.header('authorization'),
    cookie: req.header('cookie'),
  });
}

export function verifyGuestTokenValue(
  token: string | null | undefined,
  nowMs = Date.now()
): GuestTokenVerifyResult {
  return sharedGuestTokenStore.verifyToken(token, nowMs);
}

export function verifyGuestSessionFromRequest(
  req: Request,
  nowMs = Date.now()
): GuestTokenVerifyResult {
  const token = extractRequestGuestToken(req);
  if (!token) {
    return { valid: false, expired: false, revoked: false };
  }
  return sharedGuestTokenStore.verifyToken(token, nowMs);
}

function isAllowedSameOriginPost(req: Request): boolean {
  const origin = req.header('origin');
  const host = req.header('x-forwarded-host') || req.header('host');
  if (!origin) {
    // Non-browser clients or same-origin callers without Origin must pass explicit JSON/fetch intent header
    return req.header('x-requested-with') === 'fetch' || req.is('application/json') !== false;
  }
  if (!host) return false;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expectedHost = host.split(',')[0].trim().toLowerCase();
    return originHost === expectedHost;
  } catch {
    return false;
  }
}

export function createGuestAuthRouter() {
  const router = Router();
  const store = sharedGuestTokenStore;
  const startLimiter = new SlidingWindowRateLimiter({
    maxPerWindow: 25,
    windowMs: 15 * 60 * 1000,
    maxBurst: 8,
    burstWindowMs: 10 * 1000,
  });

  router.post('/guest', (req, res) => {
    const uiLang = getRequestUiLanguage(req);
    if (!isAllowedSameOriginPost(req)) {
      return res.status(403).json(
        localizeServerError(
          'GUEST_INVALID_ORIGIN',
          uiLang,
          'Invalid request origin for guest session.'
        )
      );
    }

    // Use Express proxy-aware req.ip (with `trust proxy = 1`), never spoofable leftmost X-Forwarded-For
    const clientKey = String(req.ip || req.socket?.remoteAddress || 'local-guest').trim();
    const limit = startLimiter.check(clientKey);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      return res.status(429).json(
        localizeServerError(
          'GUEST_RATE_LIMITED',
          uiLang,
          `Too many guest session starts. Try again in ${limit.retryAfterSeconds}s.`,
          { seconds: limit.retryAfterSeconds }
        )
      );
    }

    const nowMs = Date.now();
    // Revoke any prior guest token on clean restart
    const priorToken = extractRequestGuestToken(req);
    if (priorToken) {
      store.revokeToken(priorToken, nowMs);
    }

    const { token, payload } = store.issueToken(nowMs);
    setGuestCookie(res, req, token, Math.ceil(GUEST_MAX_DURATION_MS / 1000));

    return res.status(201).json({
      ok: true,
      active: true,
      token,
      issuedAtMs: payload.iat,
      expiresAtMs: payload.exp,
      serverNowMs: nowMs,
      remainingMs: getGuestRemainingMs(payload.exp, nowMs),
      maxDurationMs: GUEST_MAX_DURATION_MS,
    });
  });

  router.get('/guest/status', (req, res) => {
    const nowMs = Date.now();
    const token = extractRequestGuestToken(req);
    if (!token) {
      return res.json({
        active: false,
        expired: false,
        maxDurationMs: GUEST_MAX_DURATION_MS,
      });
    }

    const check = store.verifyToken(token, nowMs);
    if (!check.valid || !check.payload) {
      clearGuestCookie(res, req);
      return res.json({
        active: false,
        expired: check.expired,
        maxDurationMs: GUEST_MAX_DURATION_MS,
      });
    }

    return res.json({
      active: true,
      expired: false,
      issuedAtMs: check.payload.iat,
      expiresAtMs: check.payload.exp,
      serverNowMs: nowMs,
      remainingMs: getGuestRemainingMs(check.payload.exp, nowMs),
      maxDurationMs: GUEST_MAX_DURATION_MS,
    });
  });

  router.post('/guest/logout', (req, res) => {
    const uiLang = getRequestUiLanguage(req);
    if (!isAllowedSameOriginPost(req)) {
      return res.status(403).json(
        localizeServerError(
          'GUEST_INVALID_ORIGIN',
          uiLang,
          'Invalid request origin for guest logout.'
        )
      );
    }
    const token = extractRequestGuestToken(req);
    store.revokeToken(token, Date.now());
    clearGuestCookie(res, req);
    return res.json({ ok: true, active: false });
  });

  return router;
}
