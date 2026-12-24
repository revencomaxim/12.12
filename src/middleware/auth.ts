import type { Request, Response, NextFunction } from 'express';
import { verifySupabaseToken, type AuthenticatedUser } from '../lib/supabaseAdmin.ts';
import {
  extractGuestTokenFromHeaders,
  verifyGuestSessionFromRequest,
  verifyGuestTokenValue,
} from '../routes/guestAuthRoutes.ts';
import { isVerifiedAdminUser } from '../services/aiProviderConfig.ts';
import { getPersistentAiCache, setPersistentAiCache } from '../db/aiCacheRepo.ts';
import { setBoundedMapEntry } from '../utils/boundedMap.ts';
import { getRequestUiLanguage, localizeServerError } from '../../server/requestLanguage.ts';

export interface VerifiedActor {
  kind: 'supabase' | 'guest';
  id: string;
  uid?: string;
  email?: string;
  isAdmin: boolean;
}

export interface AuthRequest extends Request {
  user?: AuthenticatedUser;
  verifiedActor?: VerifiedActor;
}

const DEFAULT_DAILY_AI_QUOTA_USER = Number(process.env.DAILY_AI_QUOTA_USER) || 250;
const DEFAULT_DAILY_AI_QUOTA_GUEST = Number(process.env.DAILY_AI_QUOTA_GUEST) || 40;
const DEFAULT_DAILY_BRIGHTDATA_QUOTA_USER = Number(process.env.DAILY_BRIGHTDATA_QUOTA_USER) || 60;
const DEFAULT_DAILY_BRIGHTDATA_QUOTA_GUEST = Number(process.env.DAILY_BRIGHTDATA_QUOTA_GUEST) || 12;

const IN_MEMORY_DAILY_QUOTA_MAX_ENTRIES = 5_000;
const inMemoryDailyQuota = new Map<string, { count: number; expiresAt: number }>();

/**
 * Extracts a trusted client IP using Express's `trust proxy`-aware `req.ip`,
 * never reading the spoofable leftmost `X-Forwarded-For` header directly.
 */
export function getTrustedClientIp(req: Request): string {
  const ip = String(req.ip || req.socket?.remoteAddress || 'unknown').trim();
  return ip || 'unknown';
}

/**
 * Builds a tamper-resistant rate-limit key combining trusted client IP and
 * verified actor ID when present.
 */
export function buildRateLimitKey(req: AuthRequest): string {
  const ip = getTrustedClientIp(req);
  if (req.verifiedActor) {
    return `${req.verifiedActor.kind}:${req.verifiedActor.id}`;
  }
  if (req.user?.uid) {
    return `supabase:${req.user.uid}`;
  }
  return `ip:${ip}`;
}

export async function verifyActorFromTokenOrHeaders(params: {
  bearerToken?: string | null;
  cookieHeader?: string | string[];
}): Promise<{ actor: VerifiedActor | null; decodedToken?: AuthenticatedUser }> {
  const bearer = String(params.bearerToken || '').trim();

  // 1. Try verified Supabase JWT when Bearer looks like a JWT (3 dot-separated segments)
  if (bearer && bearer.split('.').length === 3) {
    try {
      const decoded = await verifySupabaseToken(bearer);
      if (decoded?.uid) {
        return {
          decodedToken: decoded,
          actor: {
            kind: 'supabase',
            id: decoded.uid,
            uid: decoded.uid,
            email: decoded.email,
            isAdmin: isVerifiedAdminUser(decoded),
          },
        };
      }
    } catch {
      // Fall through to guest token verification
    }
  }

  // 2. Try signed guest session token (either Bearer or HttpOnly cookie)
  if (bearer) {
    const guestCheck = verifyGuestTokenValue(bearer);
    if (guestCheck.valid && guestCheck.payload?.gid) {
      return {
        actor: {
          kind: 'guest',
          id: guestCheck.payload.gid,
          isAdmin: false,
        },
      };
    }
  }

  const cookieToken = extractGuestTokenFromHeaders({ cookie: params.cookieHeader });
  if (cookieToken) {
    const guestCheck = verifyGuestTokenValue(cookieToken);
    if (guestCheck.valid && guestCheck.payload?.gid) {
      return {
        actor: {
          kind: 'guest',
          id: guestCheck.payload.gid,
          isAdmin: false,
        },
      };
    }
  }

  return { actor: null };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Sign in required.' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({ error: 'Unauthorized: Missing token.' });
  }

  try {
    const decodedToken = await verifySupabaseToken(token);
    req.user = decodedToken;
    req.verifiedActor = {
      kind: 'supabase',
      id: decodedToken.uid,
      uid: decodedToken.uid,
      email: decodedToken.email,
      isAdmin: isVerifiedAdminUser(decodedToken),
    };
    next();
  } catch (error) {
    console.error('Error verifying Supabase access token:', error);
    return res.status(401).json({ error: 'Unauthorized: Invalid token.' });
  }
};

export const requireVerifiedAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Admin sign-in required.' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({ error: 'Unauthorized: Admin sign-in required.' });
  }

  try {
    const decoded = await verifySupabaseToken(token);
    if (!isVerifiedAdminUser(decoded)) {
      return res.status(403).json({ error: 'Forbidden: Admin access required.' });
    }
    req.user = decoded;
    req.verifiedActor = {
      kind: 'supabase',
      id: decoded.uid,
      uid: decoded.uid,
      email: decoded.email,
      isAdmin: true,
    };
    return next();
  } catch {
    return res.status(401).json({ error: 'Unauthorized: Invalid admin token.' });
  }
};

/**
 * Unified gate for AI and enrichment routes: accepts either a verified Supabase JWT
 * OR an active HMAC-signed guest sandbox session (via Bearer token or HttpOnly cookie).
 */
export const requireVerifiedUserOrGuest = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  if (req.verifiedActor) {
    return next();
  }

  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : '';

  const { actor, decodedToken } = await verifyActorFromTokenOrHeaders({
    bearerToken: bearer || null,
    cookieHeader: req.headers.cookie,
  });

  if (actor) {
    if (decodedToken) {
      req.user = decodedToken;
    }
    req.verifiedActor = actor;
    return next();
  }

  // Fallback check via Request helper (handles any Express cookie parsing differences)
  const guestReqCheck = verifyGuestSessionFromRequest(req);
  if (guestReqCheck.valid && guestReqCheck.payload?.gid) {
    req.verifiedActor = {
      kind: 'guest',
      id: guestReqCheck.payload.gid,
      isAdmin: false,
    };
    return next();
  }

  return res.status(401).json({
    ...localizeServerError(
      'AUTH_REQUIRED',
      getRequestUiLanguage(req),
      'Sign in or start a 30-minute guest session to use YouTuMax AI tools.'
    ),
    code: 'AUTH_REQUIRED',
  });
};

function getUtcDayKey(nowMs = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

function getMsUntilNextUtcDay(nowMs = Date.now()): number {
  const d = new Date(nowMs);
  const nextMidnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  return Math.max(60_000, nextMidnight - nowMs);
}

export interface DailyQuotaCheckResult {
  allowed: boolean;
  used: number;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * Enforces a per-UID / per-guest-ID daily call ceiling persisted in PostgreSQL (`ai_cache`)
 * with an in-memory fallback when PostgreSQL is offline.
 */
export async function checkAndIncrementDailyQuota(params: {
  actor: VerifiedActor;
  scope: 'ai' | 'brightdata';
  bypassQuota?: boolean;
  nowMs?: number;
}): Promise<DailyQuotaCheckResult> {
  const nowMs = params.nowMs ?? Date.now();
  if (params.bypassQuota || params.actor.isAdmin) {
    return { allowed: true, used: 0, limit: 999_999, remaining: 999_999, retryAfterSeconds: 0 };
  }

  const limit =
    params.scope === 'brightdata'
      ? params.actor.kind === 'supabase'
        ? DEFAULT_DAILY_BRIGHTDATA_QUOTA_USER
        : DEFAULT_DAILY_BRIGHTDATA_QUOTA_GUEST
      : params.actor.kind === 'supabase'
        ? DEFAULT_DAILY_AI_QUOTA_USER
        : DEFAULT_DAILY_AI_QUOTA_GUEST;

  const dayKey = getUtcDayKey(nowMs);
  const ttlMs = getMsUntilNextUtcDay(nowMs);
  const cacheKey = `__quota_v1:${params.scope}:${dayKey}:${params.actor.kind}:${params.actor.id}`;

  // Prune stale local quota entries lazily
  if (inMemoryDailyQuota.size > 1000) {
    for (const [k, v] of inMemoryDailyQuota.entries()) {
      if (v.expiresAt <= nowMs) inMemoryDailyQuota.delete(k);
    }
  }

  let currentCount = 0;
  try {
    const persisted = await getPersistentAiCache<{ count?: number }>(cacheKey);
    if (typeof persisted?.value?.count === 'number' && Number.isFinite(persisted.value.count)) {
      currentCount = Math.max(0, Math.floor(persisted.value.count));
    }
  } catch {
    // fallback to memory
  }

  const memEntry = inMemoryDailyQuota.get(cacheKey);
  if (memEntry && memEntry.expiresAt > nowMs) {
    currentCount = Math.max(currentCount, memEntry.count);
  }

  if (currentCount >= limit) {
    return {
      allowed: false,
      used: currentCount,
      limit,
      remaining: 0,
      retryAfterSeconds: Math.ceil(ttlMs / 1000),
    };
  }

  const nextCount = currentCount + 1;
  setBoundedMapEntry(
    inMemoryDailyQuota,
    cacheKey,
    { count: nextCount, expiresAt: nowMs + ttlMs },
    IN_MEMORY_DAILY_QUOTA_MAX_ENTRIES,
    (v) => v.expiresAt <= nowMs
  );

  void setPersistentAiCache({
    cacheKey,
    taskType: `quota-${params.scope}`,
    modelUsed: 'system',
    promptVersion: 'v1',
    voiceDnaVersion: 'quota',
    value: { count: nextCount, dayKey, actorId: params.actor.id },
    ttlMs,
  }).catch(() => {});

  return {
    allowed: true,
    used: nextCount,
    limit,
    remaining: Math.max(0, limit - nextCount),
    retryAfterSeconds: 0,
  };
}

export function createDailyQuotaMiddleware(scope: 'ai' | 'brightdata') {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    const actor = req.verifiedActor;
    if (!actor) {
      return res.status(401).json({
        error: 'Sign in or start a guest session to continue.',
        code: 'AUTH_REQUIRED',
      });
    }

    const hasByokKey =
      scope === 'ai' && Boolean(String(req.header('x-user-gemini-key') || '').trim());

    const result = await checkAndIncrementDailyQuota({
      actor,
      scope,
      bypassQuota: hasByokKey,
    });

    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSeconds));
      return res.status(429).json({
        error:
          scope === 'brightdata'
            ? `Daily Instagram enrichment quota reached (${result.limit}/day). Try again tomorrow.`
            : actor.kind === 'guest'
              ? `Guest session daily AI limit reached (${result.limit} requests). Sign in or add your own Gemini API key in Settings.`
              : `Daily server AI quota reached (${result.limit}/day). Add your own Gemini API key in Settings to continue without limits.`,
        code: 'DAILY_QUOTA_EXCEEDED',
        retryAfterSeconds: result.retryAfterSeconds,
      });
    }

    return next();
  };
}
