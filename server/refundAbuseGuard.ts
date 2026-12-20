/**
 * Sliding-window per-user circuit breaker for refunded metered failures.
 *
 * Prevents abusive loops that intentionally trigger upstream/validation failures
 * to burn Vertex AI / ScrapeCreators spend at 0 net credits.
 *
 * Limits (non-owner users):
 * - Max 4 refunded metered errors per 15 minutes
 * - Max 10 refunded metered errors per 24 hours
 */

export const REFUND_ABUSE_MAX_PER_15M = 4;
export const REFUND_ABUSE_WINDOW_15M_MS = 15 * 60 * 1000;
export const REFUND_ABUSE_MAX_PER_24H = 10;
export const REFUND_ABUSE_WINDOW_24H_MS = 24 * 60 * 60 * 1000;

export interface RefundAbuseLimitPayload {
  code: 'TOO_MANY_FAILED_ATTEMPTS';
  retryAfterSec: number;
  message: string;
}

export class RefundAbuseLimitError extends Error {
  public readonly httpStatus = 429 as const;
  public readonly payload: RefundAbuseLimitPayload;

  constructor(retryAfterSec: number) {
    const safeRetry = Math.max(1, Math.ceil(retryAfterSec));
    const message =
      'Too many failed generations in a short time. Please wait a few minutes and adjust your input.';
    super(message);
    this.name = 'RefundAbuseLimitError';
    this.payload = {
      code: 'TOO_MANY_FAILED_ATTEMPTS',
      retryAfterSec: safeRetry,
      message,
    };
  }

  toResponseBody(): RefundAbuseLimitPayload {
    return this.payload;
  }
}

export function isRefundAbuseLimitError(err: unknown): err is RefundAbuseLimitError {
  return err instanceof RefundAbuseLimitError;
}

const refundTimestampsByUser = new Map<string, number[]>();

function pruneUserWindow(userId: string, nowMs: number): number[] {
  const existing = refundTimestampsByUser.get(userId);
  if (!existing || existing.length === 0) return [];
  const cutoff24h = nowMs - REFUND_ABUSE_WINDOW_24H_MS;
  const pruned = existing.filter((ts) => ts > cutoff24h);
  if (pruned.length === 0) {
    refundTimestampsByUser.delete(userId);
  } else if (pruned.length !== existing.length) {
    refundTimestampsByUser.set(userId, pruned);
  }
  return pruned;
}

export function checkRefundAbuseLimit(params: {
  userId: string;
  isUnlimitedOwner?: boolean;
  nowMs?: number;
}): { allowed: true } | { allowed: false; retryAfterSec: number; window: '15m' | '24h' } {
  if (params.isUnlimitedOwner) {
    return { allowed: true };
  }
  const cleanUserId = String(params.userId || '').trim();
  if (!cleanUserId) {
    return { allowed: true };
  }

  const nowMs = params.nowMs ?? Date.now();
  const timestamps = pruneUserWindow(cleanUserId, nowMs);
  if (timestamps.length === 0) {
    return { allowed: true };
  }

  const cutoff15m = nowMs - REFUND_ABUSE_WINDOW_15M_MS;
  const recent15m = timestamps.filter((ts) => ts > cutoff15m);
  if (recent15m.length >= REFUND_ABUSE_MAX_PER_15M) {
    const oldest15m = recent15m[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest15m + REFUND_ABUSE_WINDOW_15M_MS - nowMs) / 1000));
    return { allowed: false, retryAfterSec, window: '15m' };
  }

  if (timestamps.length >= REFUND_ABUSE_MAX_PER_24H) {
    const oldest24h = timestamps[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest24h + REFUND_ABUSE_WINDOW_24H_MS - nowMs) / 1000));
    return { allowed: false, retryAfterSec, window: '24h' };
  }

  return { allowed: true };
}

export function assertWithinRefundAbuseLimit(params: {
  userId: string;
  isUnlimitedOwner?: boolean;
  nowMs?: number;
}): void {
  const verdict = checkRefundAbuseLimit(params);
  if (!verdict.allowed) {
    throw new RefundAbuseLimitError(verdict.retryAfterSec);
  }
}

export function recordRefundedFailure(params: {
  userId: string;
  isUnlimitedOwner?: boolean;
  nowMs?: number;
}): void {
  if (params.isUnlimitedOwner) return;
  const cleanUserId = String(params.userId || '').trim();
  if (!cleanUserId) return;

  const nowMs = params.nowMs ?? Date.now();
  const pruned = pruneUserWindow(cleanUserId, nowMs);
  pruned.push(nowMs);
  refundTimestampsByUser.set(cleanUserId, pruned);

  // Bounded memory hygiene for long-running server processes
  if (refundTimestampsByUser.size > 10_000) {
    const firstKey = refundTimestampsByUser.keys().next().value;
    if (firstKey) refundTimestampsByUser.delete(firstKey);
  }
}

export function resetRefundAbuseGuardForTests(): void {
  refundTimestampsByUser.clear();
}
