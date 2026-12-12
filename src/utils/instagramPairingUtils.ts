import QRCode from 'qrcode';

export const DEFAULT_INSTAGRAM_BOT_HANDLE = 'youtumaxapp';
export const PAIRING_STATUS_POLL_INTERVAL_MS = 2000;
export const QR_QUIET_ZONE_MODULES = 4;

const VALID_IG_DM_URL_REGEX = /^https:\/\/ig\.me\/m\/[A-Za-z0-9._%-]+$/;
const VALID_FOUR_DIGIT_CODE_REGEX = /^\d{4}$/;

/**
 * Strips any leading `@` prefixes and extraneous whitespace from an Instagram handle.
 */
export function normalizeInstagramBotHandle(handle: string | null | undefined): string {
  const cleaned = String(handle ?? '')
    .trim()
    .replace(/^@+/, '')
    .replace(/\s+/g, '')
    .trim();
  return cleaned || DEFAULT_INSTAGRAM_BOT_HANDLE;
}

/**
 * Validates that a pairing target URL is strictly a clean `https://ig.me/m/<handle>` link
 * (never empty, undefined, or a placeholder URL).
 */
export function isValidInstagramDmUrl(url: string | null | undefined): boolean {
  if (typeof url !== 'string') return false;
  return VALID_IG_DM_URL_REGEX.test(url.trim());
}

/**
 * Validates a 4-digit numeric pairing code (`1000`–`9999`).
 */
export function isValidFourDigitPairingCode(code: string | null | undefined): boolean {
  if (typeof code !== 'string') return false;
  return VALID_FOUR_DIGIT_CODE_REGEX.test(code.trim());
}

/**
 * Builds the clean base Instagram DM deep link (`https://ig.me/m/<handle>`)
 * with any `@` prefix stripped.
 */
export function buildInstagramDmBaseUrl(botHandle: string | null | undefined): string {
  const cleanHandle = normalizeInstagramBotHandle(botHandle);
  return `https://ig.me/m/${encodeURIComponent(cleanHandle)}`;
}

/**
 * Builds the strict Instagram DM deep link for QR scanning:
 * `https://ig.me/m/<handle>` (using the active handle, default `youtumaxapp`).
 */
export function buildInstagramPairingQrUrl(
  botHandle: string | null | undefined,
  _code?: string
): string {
  return buildInstagramDmBaseUrl(botHandle);
}

export interface LocalQrSvgModel {
  size: number;
  quietZone: number;
  totalSize: number;
  viewBox: string;
  svgPath: string;
  encodedText: string;
}

/**
 * Generates a deterministic, crisp SVG path for a QR code 100% locally via `qrcode`.
 * NEVER makes any external network request or calls a third-party QR image API.
 */
export function generateLocalQrSvgModel(
  value: string,
  quietZone: number = QR_QUIET_ZONE_MODULES
): LocalQrSvgModel {
  const qr = QRCode.create(value, { errorCorrectionLevel: 'M' });
  const size = qr.modules.size;
  const safeQuietZone = Math.max(2, Math.floor(quietZone));
  const totalSize = size + safeQuietZone * 2;

  // Build compact horizontal run-length SVG path segments for sharp pixel-aligned rendering
  const pathParts: string[] = [];
  for (let row = 0; row < size; row += 1) {
    let col = 0;
    while (col < size) {
      if (!qr.modules.get(row, col)) {
        col += 1;
        continue;
      }
      const startCol = col;
      while (col < size && qr.modules.get(row, col)) {
        col += 1;
      }
      const runWidth = col - startCol;
      const x = startCol + safeQuietZone;
      const y = row + safeQuietZone;
      pathParts.push(`M${x} ${y}h${runWidth}v1h-${runWidth}z`);
    }
  }

  return {
    size,
    quietZone: safeQuietZone,
    totalSize,
    viewBox: `0 0 ${totalSize} ${totalSize}`,
    svgPath: pathParts.join(''),
    encodedText: value,
  };
}

export interface PairingPollStatusResult {
  paired: boolean;
  botHandle?: string;
  igUsernameHint?: string | null;
}

export interface PairingPollerOptions<T extends PairingPollStatusResult> {
  expiresAtMs: number;
  intervalMs?: number;
  fetchStatus: () => Promise<T | null>;
  onStatus?: (status: T) => void;
  onPaired: (status: T) => void;
  onExpired?: () => void;
  now?: () => number;
  setIntervalFn?: (cb: () => void, ms: number) => ReturnType<typeof setInterval>;
  clearIntervalFn?: (id: ReturnType<typeof setInterval>) => void;
}

export interface PairingPollerHandle {
  stop: () => void;
  isActive: () => boolean;
  tick: () => Promise<void>;
}

/**
 * Automatic live pairing status poller.
 * Polls `fetchStatus` every `intervalMs` (default 3000ms) while the pairing code is active,
 * stopping immediately the instant `status.paired === true`, when the code expires, or on `stop()`.
 */
export function createInstagramPairingPoller<T extends PairingPollStatusResult>(
  options: PairingPollerOptions<T>
): PairingPollerHandle {
  const intervalMs = options.intervalMs ?? PAIRING_STATUS_POLL_INTERVAL_MS;
  const now = options.now ?? (() => Date.now());
  const setIntervalFn = options.setIntervalFn ?? setInterval;
  const clearIntervalFn = options.clearIntervalFn ?? clearInterval;

  let active = true;
  let inFlight = false;
  let timerId: ReturnType<typeof setInterval> | null = null;

  const stop = () => {
    if (!active) return;
    active = false;
    if (timerId !== null) {
      clearIntervalFn(timerId);
      timerId = null;
    }
  };

  const tick = async () => {
    if (!active || inFlight) return;

    if (now() >= options.expiresAtMs) {
      stop();
      options.onExpired?.();
      return;
    }

    inFlight = true;
    try {
      const status = await options.fetchStatus();
      if (!active) return;

      if (status) {
        options.onStatus?.(status);
        if (status.paired) {
          stop();
          options.onPaired(status);
          return;
        }
      }

      if (now() >= options.expiresAtMs) {
        stop();
        options.onExpired?.();
      }
    } catch {
      // Ignore transient network errors and retry on next interval until expiry or stop
    } finally {
      inFlight = false;
    }
  };

  if (now() >= options.expiresAtMs) {
    active = false;
    options.onExpired?.();
  } else {
    timerId = setIntervalFn(() => {
      void tick();
    }, intervalMs);
  }

  return {
    stop,
    isActive: () => active,
    tick,
  };
}

/**
 * Strict UI guard for admin-only Instagram Bot credentials (Access Token, App Secret,
 * Webhook Verify Token, Webhook Callback URL).
 * Non-admin and guest sessions NEVER render or fetch admin credential forms.
 */
export function canViewAdminInstagramCredentials(params: {
  isAdmin: boolean;
  isGuestSession?: boolean;
}): boolean {
  return Boolean(params.isAdmin && !params.isGuestSession);
}
