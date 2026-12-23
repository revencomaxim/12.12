/**
 * Pure In-Memory Sliding-Window Rate Limiter for `0 cr` & Interactive AI Endpoints.
 *
 * Zero external dependencies, Node 22 native ESM compatible, automatic stale-entry pruning
 * so memory stays strictly bounded in long-lived Railway / Node processes.
 */

import type { Request, Response } from 'express';
import {
  getRequestUiLanguage,
  localizeRateLimitBucketLabel,
  localizeServerError,
} from './requestLanguage.ts';

export type AiRateLimitBucketId = 'brief_copilot' | 'preflight_audit' | 'global_agent';

export interface AiRateLimitBucketConfig {
  perMinuteLimit: number;
  perDayLimit: number;
  label: string;
}

export const AI_RATE_LIMIT_BUCKETS: Readonly<Record<AiRateLimitBucketId, AiRateLimitBucketConfig>> =
  Object.freeze({
    brief_copilot: {
      perMinuteLimit: 20,
      perDayLimit: 120,
      label: 'Ask AI Co-Pilot',
    },
    preflight_audit: {
      perMinuteLimit: 20,
      perDayLimit: 60,
      label: 'Pre-Flight Check',
    },
    global_agent: {
      perMinuteLimit: 20,
      perDayLimit: 240,
      label: 'Global AI Agent',
    },
  });

const ONE_MINUTE_MS = 60_000;
const ONE_DAY_MS = 86_400_000;
const PRUNE_INTERVAL_MS = 5 * 60_000;
const PRUNE_SIZE_THRESHOLD = 500;

interface BucketWindowEntry {
  timestamps: number[];
  lastSeenAtMs: number;
}

export interface AiRateLimitCheckInput {
  userId: string;
  bucket: AiRateLimitBucketId;
  perMinuteLimit?: number;
  perDayLimit?: number;
  nowMs?: number;
}

export interface AiRateLimitCheckResult {
  allowed: boolean;
  retryAfterSec: number;
  remainingMinute: number;
  remainingDay: number;
  limitScope?: 'minute' | 'day';
}

export class SlidingWindowAiRateLimiter {
  private readonly store = new Map<string, BucketWindowEntry>();
  private lastPrunedAtMs = 0;

  checkAndConsume(input: AiRateLimitCheckInput): AiRateLimitCheckResult {
    const nowMs = input.nowMs ?? Date.now();
    const cfg = AI_RATE_LIMIT_BUCKETS[input.bucket];
    const perMinuteLimit = Math.max(1, input.perMinuteLimit ?? cfg.perMinuteLimit);
    const perDayLimit = Math.max(perMinuteLimit, input.perDayLimit ?? cfg.perDayLimit);

    if (
      nowMs - this.lastPrunedAtMs >= PRUNE_INTERVAL_MS ||
      this.store.size > PRUNE_SIZE_THRESHOLD
    ) {
      this.pruneStaleEntries(nowMs);
    }

    const safeUser = String(input.userId || 'anonymous').trim().slice(0, 128) || 'anonymous';
    const key = `${input.bucket}:${safeUser}`;
    const existing = this.store.get(key);
    const dayCutoff = nowMs - ONE_DAY_MS;
    const minuteCutoff = nowMs - ONE_MINUTE_MS;

    const recentDay = existing
      ? existing.timestamps.filter((ts) => ts > dayCutoff)
      : [];
    const recentMinute = recentDay.filter((ts) => ts > minuteCutoff);

    if (recentMinute.length >= perMinuteLimit) {
      const oldestInMinute = recentMinute[0] ?? nowMs;
      const retryAfterSec = Math.max(
        1,
        Math.ceil((oldestInMinute + ONE_MINUTE_MS - nowMs) / 1000)
      );
      this.store.set(key, { timestamps: recentDay, lastSeenAtMs: nowMs });
      return {
        allowed: false,
        retryAfterSec,
        remainingMinute: 0,
        remainingDay: Math.max(0, perDayLimit - recentDay.length),
        limitScope: 'minute',
      };
    }

    if (recentDay.length >= perDayLimit) {
      const oldestInDay = recentDay[0] ?? nowMs;
      const retryAfterSec = Math.max(
        1,
        Math.ceil((oldestInDay + ONE_DAY_MS - nowMs) / 1000)
      );
      this.store.set(key, { timestamps: recentDay, lastSeenAtMs: nowMs });
      return {
        allowed: false,
        retryAfterSec,
        remainingMinute: Math.max(0, perMinuteLimit - recentMinute.length),
        remainingDay: 0,
        limitScope: 'day',
      };
    }

    recentDay.push(nowMs);
    this.store.set(key, { timestamps: recentDay, lastSeenAtMs: nowMs });

    return {
      allowed: true,
      retryAfterSec: 0,
      remainingMinute: Math.max(0, perMinuteLimit - (recentMinute.length + 1)),
      remainingDay: Math.max(0, perDayLimit - recentDay.length),
    };
  }

  pruneStaleEntries(nowMs = Date.now()): number {
    this.lastPrunedAtMs = nowMs;
    const dayCutoff = nowMs - ONE_DAY_MS;
    let removed = 0;
    for (const [key, entry] of this.store.entries()) {
      const active = entry.timestamps.filter((ts) => ts > dayCutoff);
      if (active.length === 0 || entry.lastSeenAtMs <= dayCutoff) {
        this.store.delete(key);
        removed += 1;
      } else if (active.length !== entry.timestamps.length) {
        this.store.set(key, { timestamps: active, lastSeenAtMs: entry.lastSeenAtMs });
      }
    }
    return removed;
  }

  size(): number {
    return this.store.size;
  }

  reset(): void {
    this.store.clear();
    this.lastPrunedAtMs = 0;
  }
}

export const sharedAiRateLimiter = new SlidingWindowAiRateLimiter();

interface RateLimitExpressReq extends Request {
  verifiedActor?: { uid?: string; id?: string; kind?: string };
  user?: { uid?: string };
}

function resolveRateLimitActorKey(req: RateLimitExpressReq): string {
  const actorId = String(
    req.verifiedActor?.uid || req.verifiedActor?.id || req.user?.uid || ''
  ).trim();
  if (actorId) return actorId;
  const forwarded = req.headers?.['x-forwarded-for'];
  const rawIp = Array.isArray(forwarded)
    ? forwarded[0]
    : typeof forwarded === 'string'
      ? forwarded.split(',')[0]
      : req.ip || 'unknown';
  return `ip:${String(rawIp || 'unknown').trim().slice(0, 64)}`;
}

/**
 * Express guard for `0 cr` and interactive AI endpoints.
 * Returns `true` if allowed, or writes HTTP 429 + `Retry-After` and returns `false`.
 */
export function enforceExpressAiRateLimit(
  req: RateLimitExpressReq,
  res: Response,
  bucket: AiRateLimitBucketId,
  limiter: SlidingWindowAiRateLimiter = sharedAiRateLimiter
): boolean {
  if (process.env.AI_RATE_LIMITER_DISABLED === '1') {
    return true;
  }

  const userId = resolveRateLimitActorKey(req);
  const verdict = limiter.checkAndConsume({ userId, bucket });
  if (verdict.allowed) {
    return true;
  }

  const cfg = AI_RATE_LIMIT_BUCKETS[bucket];
  const waitLabel =
    verdict.retryAfterSec >= 3600
      ? `${Math.ceil(verdict.retryAfterSec / 3600)}h`
      : verdict.retryAfterSec >= 60
        ? `${Math.ceil(verdict.retryAfterSec / 60)}m`
        : `${verdict.retryAfterSec}s`;

  const uiLang = getRequestUiLanguage(req);
  const localizedLabel = localizeRateLimitBucketLabel(bucket, uiLang, cfg.label);
  const errorCode = verdict.limitScope === 'day' ? 'RATE_LIMITED_DAY' : 'RATE_LIMITED';
  const fallbackMsg =
    verdict.limitScope === 'day'
      ? `You've reached today's ${localizedLabel} limit (${cfg.perDayLimit}/day). Try again in ${waitLabel}.`
      : `Too many ${localizedLabel} requests right now — please wait ${waitLabel} and try again.`;
  const localized = localizeServerError(errorCode, uiLang, fallbackMsg, {
    label: localizedLabel,
    limit: cfg.perDayLimit,
    wait: waitLabel,
  });

  res.setHeader('Retry-After', String(verdict.retryAfterSec));
  res.status(429).json({
    ...localized,
    code: 'RATE_LIMITED',
    retryAfterSec: verdict.retryAfterSec,
    retryAfterSeconds: verdict.retryAfterSec,
    limitScope: verdict.limitScope,
  });
  return false;
}
