export const GUEST_MAX_DURATION_MS = 30 * 60 * 1000;
export const GUEST_WARNING_THRESHOLD_MS = 5 * 60 * 1000;
export const GUEST_SESSION_COOKIE_NAME = 'cutline_guest_session';

export interface GuestSessionState {
  expiresAtMs: number;
  issuedAtMs?: number;
  maxDurationMs: number;
  token?: string;
}

export function clampGuestExpiry(issuedAtMs: number, requestedExpiresAtMs?: number): number {
  const safeIssued = Number.isFinite(issuedAtMs) ? Math.floor(issuedAtMs) : Date.now();
  const hardCap = safeIssued + GUEST_MAX_DURATION_MS;
  if (typeof requestedExpiresAtMs !== 'number' || !Number.isFinite(requestedExpiresAtMs)) {
    return hardCap;
  }
  return Math.min(hardCap, Math.max(safeIssued, Math.floor(requestedExpiresAtMs)));
}

export function getGuestRemainingMs(expiresAtMs: number, nowMs = Date.now()): number {
  if (!Number.isFinite(expiresAtMs) || !Number.isFinite(nowMs)) {
    return 0;
  }
  const diff = Math.floor(expiresAtMs - nowMs);
  if (diff <= 0) return 0;
  return Math.min(GUEST_MAX_DURATION_MS, diff);
}

export function isGuestSessionExpired(expiresAtMs: number, nowMs = Date.now()): boolean {
  if (!Number.isFinite(expiresAtMs) || !Number.isFinite(nowMs)) {
    return true;
  }
  return nowMs >= expiresAtMs;
}

export function isGuestSessionWarning(remainingMs: number): boolean {
  if (!Number.isFinite(remainingMs)) return false;
  return remainingMs > 0 && remainingMs <= GUEST_WARNING_THRESHOLD_MS;
}

export function formatGuestCountdown(remainingMs: number): string {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    return '00:00';
  }
  const clampedMs = Math.min(GUEST_MAX_DURATION_MS, Math.max(0, remainingMs));
  const totalSeconds = Math.max(0, Math.ceil(clampedMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function parseCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader || !name) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      const rawVal = part.slice(idx + 1).trim();
      try {
        return decodeURIComponent(rawVal);
      } catch {
        return rawVal;
      }
    }
  }
  return null;
}
