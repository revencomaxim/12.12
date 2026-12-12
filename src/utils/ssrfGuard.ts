import dns from 'node:dns/promises';
import net from 'node:net';

export const DEFAULT_MAX_REDIRECTS = 3;
export const DEFAULT_MAX_HTML_BYTES = 2 * 1024 * 1024; // 2 MB
export const DEFAULT_MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB

export type DnsLookupFn = (
  hostname: string
) => Promise<Array<{ address: string; family?: number }>>;

const defaultDnsLookup: DnsLookupFn = async (hostname) => {
  return dns.lookup(hostname, { all: true });
};

/**
 * Checks whether an IPv4 or IPv6 address belongs to loopback, link-local,
 * cloud metadata, RFC1918 private space, CGNAT, multicast, or reserved ranges.
 */
export function isBlockedIpAddress(ip: string): boolean {
  const raw = String(ip || '').trim().replace(/^\[|\]$/g, '');
  if (!raw) return true;

  // Handle IPv4-mapped IPv6 addresses (e.g. ::ffff:169.254.169.254 or ::ffff:a9fe:a9fe)
  const v4MappedDotted = raw.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i);
  if (v4MappedDotted) {
    return isBlockedIpAddress(v4MappedDotted[1]);
  }
  const v4MappedHex = raw.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (v4MappedHex) {
    const hi = parseInt(v4MappedHex[1], 16);
    const lo = parseInt(v4MappedHex[2], 16);
    const dotted = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    return isBlockedIpAddress(dotted);
  }

  const version = net.isIP(raw);
  if (version === 4) {
    const parts = raw.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true; // unspecified, RFC1918, loopback
    if (a === 169 && b === 254) return true; // link-local / cloud metadata (169.254.169.254)
    if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
    if (a === 192 && b === 168) return true; // RFC1918
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT (RFC 6598)
    if (a === 192 && b === 0) return true; // IETF protocol assignments / TEST-NET-1
    if (a === 198 && (b === 18 || b === 19)) return true; // benchmark testing
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  if (version === 6) {
    const lower = raw.toLowerCase();
    // Strip zone index if present (e.g. fe80::1%eth0)
    const noZone = lower.split('%')[0];
    if (
      noZone === '::1' ||
      noZone === '::' ||
      noZone === '0:0:0:0:0:0:0:1' ||
      noZone === '0:0:0:0:0:0:0:0' ||
      noZone.startsWith('fe8') ||
      noZone.startsWith('fe9') ||
      noZone.startsWith('fea') ||
      noZone.startsWith('feb') || // fe80::/10 link-local
      noZone.startsWith('fc') ||
      noZone.startsWith('fd') || // fc00::/7 unique local
      noZone.startsWith('ff') // ff00::/8 multicast
    ) {
      return true;
    }
    return false;
  }

  return true;
}

export interface SafeUrlValidationOptions {
  allowedProtocols?: Array<'http:' | 'https:'>;
  allowedHostCheck?: (hostname: string) => boolean;
  dnsLookup?: DnsLookupFn;
}

/**
 * Validates that a URL uses an allowed HTTP(S) protocol, contains no embedded credentials,
 * is not a local/internal hostname, passes optional host allowlisting, and resolves via DNS
 * strictly to public, non-private IP addresses.
 */
export async function isSafePublicUrl(
  rawUrl: string,
  options: SafeUrlValidationOptions = {}
): Promise<URL | null> {
  try {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed || trimmed.length > 4096) return null;

    const parsed = new URL(trimmed);
    const allowedProtocols = options.allowedProtocols ?? ['http:', 'https:'];
    if (!allowedProtocols.includes(parsed.protocol as 'http:' | 'https:')) {
      return null;
    }
    if (parsed.username || parsed.password) {
      return null;
    }

    const hostname = parsed.hostname.toLowerCase().trim().replace(/^\[|\]$/g, '');
    if (
      !hostname ||
      hostname === 'localhost' ||
      hostname.endsWith('.localhost') ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal') ||
      hostname === 'metadata.google.internal' ||
      hostname === 'metadata' ||
      hostname === 'instance-data'
    ) {
      return null;
    }

    if (options.allowedHostCheck && !options.allowedHostCheck(hostname)) {
      return null;
    }

    if (net.isIP(hostname)) {
      return isBlockedIpAddress(hostname) ? null : parsed;
    }

    const lookup = options.dnsLookup ?? defaultDnsLookup;
    const records = await lookup(hostname).catch(() => []);
    if (!records || records.length === 0) {
      return null;
    }
    for (const rec of records) {
      if (isBlockedIpAddress(rec.address)) {
        return null;
      }
    }
    return parsed;
  } catch {
    return null;
  }
}

export class SsrfGuardError extends Error {
  readonly code: 'INVALID_URL' | 'BLOCKED_HOST' | 'TOO_MANY_REDIRECTS' | 'PAYLOAD_TOO_LARGE';
  readonly status: number;

  constructor(
    code: 'INVALID_URL' | 'BLOCKED_HOST' | 'TOO_MANY_REDIRECTS' | 'PAYLOAD_TOO_LARGE',
    message: string,
    status = 400
  ) {
    super(message);
    this.name = 'SsrfGuardError';
    this.code = code;
    this.status = status;
  }
}

export interface SafeFetchPublicOptions extends SafeUrlValidationOptions {
  method?: 'GET' | 'HEAD';
  headers?: Record<string, string>;
  timeoutMs?: number;
  maxRedirects?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Fetches a public URL using `redirect: 'manual'` and re-validates every redirect hop
 * (max 3 hops) through `isSafePublicUrl` (including DNS resolution and optional host allowlist)
 * BEFORE the server issues the next outbound request.
 */
export async function safeFetchPublicUrl(
  rawUrl: string,
  options: SafeFetchPublicOptions = {}
): Promise<{ response: Response; finalUrl: URL }> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const maxRedirects = Math.max(0, Math.min(5, options.maxRedirects ?? DEFAULT_MAX_REDIRECTS));
  const timeoutMs = Math.max(1000, options.timeoutMs ?? 9000);

  let currentUrl = await isSafePublicUrl(rawUrl, options);
  if (!currentUrl) {
    throw new SsrfGuardError(
      'BLOCKED_HOST',
      'URL is invalid, blocked, or resolves to a private network address.',
      403
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    for (let hop = 0; hop <= maxRedirects; hop++) {
      const response = await fetchImpl(currentUrl.toString(), {
        method: options.method ?? 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: options.headers,
      });

      const isRedirect =
        response.status === 301 ||
        response.status === 302 ||
        response.status === 303 ||
        response.status === 307 ||
        response.status === 308;

      if (!isRedirect) {
        return { response, finalUrl: currentUrl };
      }

      // Drain/cancel redirect body so underlying socket doesn't leak
      try {
        await response.body?.cancel();
      } catch {
        // ignore cancel errors
      }

      if (hop === maxRedirects) {
        throw new SsrfGuardError(
          'TOO_MANY_REDIRECTS',
          `Exceeded maximum redirect limit (${maxRedirects}).`,
          502
        );
      }

      const location = response.headers.get('location');
      if (!location) {
        throw new SsrfGuardError('INVALID_URL', 'Redirect missing Location header.', 502);
      }

      let resolvedNext: string;
      try {
        resolvedNext = new URL(location, currentUrl.toString()).toString();
      } catch {
        throw new SsrfGuardError('INVALID_URL', 'Invalid redirect target URL.', 400);
      }

      const validatedNext = await isSafePublicUrl(resolvedNext, options);
      if (!validatedNext) {
        throw new SsrfGuardError(
          'BLOCKED_HOST',
          'Redirect target is not a permitted public address.',
          403
        );
      }
      currentUrl = validatedNext;
    }

    throw new SsrfGuardError('TOO_MANY_REDIRECTS', 'Exceeded maximum redirect limit.', 502);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Streams a fetch Response into a Buffer while strictly aborting if the payload exceeds `maxBytes`.
 * Prevents unbounded memory buffering DoS attacks on Cloud Run.
 */
export async function readResponseBufferWithLimit(
  response: Response,
  maxBytes: number,
  options?: { truncateOnLimit?: boolean }
): Promise<Buffer> {
  const declaredLen = Number(response.headers.get('content-length'));
  if (!options?.truncateOnLimit && Number.isFinite(declaredLen) && declaredLen > maxBytes) {
    try {
      await response.body?.cancel();
    } catch {
      // ignore
    }
    throw new SsrfGuardError(
      'PAYLOAD_TOO_LARGE',
      `Remote response exceeded maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`,
      413
    );
  }

  if (!response.body) {
    const fallback = Buffer.from(await response.arrayBuffer());
    if (fallback.byteLength > maxBytes) {
      if (options?.truncateOnLimit) {
        return fallback.subarray(0, maxBytes);
      }
      throw new SsrfGuardError(
        'PAYLOAD_TOO_LARGE',
        `Remote response exceeded maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`,
        413
      );
    }
    return fallback;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      if (total + value.byteLength > maxBytes) {
        if (options?.truncateOnLimit) {
          const remaining = maxBytes - total;
          if (remaining > 0) {
            chunks.push(value.subarray(0, remaining));
            total += remaining;
          }
          await reader.cancel().catch(() => {});
          break;
        }
        await reader.cancel().catch(() => {});
        throw new SsrfGuardError(
          'PAYLOAD_TOO_LARGE',
          `Remote response exceeded maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`,
          413
        );
      }

      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
  }

  return Buffer.concat(chunks, total);
}

export async function readResponseTextWithLimit(
  response: Response,
  maxBytes = DEFAULT_MAX_HTML_BYTES
): Promise<string> {
  const buf = await readResponseBufferWithLimit(response, maxBytes, { truncateOnLimit: true });
  return buf.toString('utf8');
}
