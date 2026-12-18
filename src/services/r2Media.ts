import {
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import {
  isSafePublicUrl,
  readResponseBufferWithLimit,
  safeFetchPublicUrl,
  type DnsLookupFn,
} from '../utils/ssrfGuard.ts';
import { getDopplerSecret } from '../../server/loadDoppler.ts';

export const DEFAULT_R2_ACCOUNT_ID = 'f7ea1a1d1f90846ec8694cb774477560';
export const DEFAULT_R2_PUBLIC_BASE_URL =
  'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev';
export const DEFAULT_R2_BUCKET_NAME = 'youtumax-media';

export const MAX_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_VIDEO_BYTES = 100 * 1024 * 1024; // 100 MB safety cap
export const VIDEO_FETCH_TIMEOUT_MS = 30_000; // 30s timeout
export const IMAGE_FETCH_TIMEOUT_MS = 12_000;
const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';

const ALLOWED_IMAGE_CONTENT_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/png',
  'image/avif',
  'image/gif',
]);

export type R2UploadMode = 'worker' | 's3';

export interface R2Config {
  accountId: string;
  endpoint: string;
  publicBaseUrl: string;
  bucketName: string;
  accessKeyId: string;
  secretAccessKey: string;
  uploadWorkerUrl: string;
  uploadSecret: string;
  workerConfigured: boolean;
  s3Configured: boolean;
  mode: R2UploadMode;
  configured: boolean;
}

const R2_TLS_COOLDOWN_MS = 60_000;

interface R2TlsCircuitState {
  endpoint: string;
  trippedAt: number;
  lastError: string;
  loggedOnce: boolean;
}

let r2TlsCircuit: R2TlsCircuitState | null = null;

export function resetR2TlsCircuitBreaker(): void {
  r2TlsCircuit = null;
}

/**
 * Detects Cloudflare R2 TLS handshake failures (SSL alert number 40 / EPROTO) that happen
 * at the transport layer before any S3 auth or HTTP request can proceed.
 */
export function isR2TlsHandshakeError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const combined = `${code} ${msg}`.toLowerCase();
  return (
    combined.includes('ssl alert number 40') ||
    combined.includes('handshake failure') ||
    combined.includes('err_ssl_ssl/tls_alert_handshake_failure') ||
    (combined.includes('eproto') && combined.includes('ssl'))
  );
}

export function getR2TlsCircuitStatus(
  endpoint?: string,
  env: NodeJS.ProcessEnv = process.env
): {
  tripped: boolean;
  endpoint: string | null;
  diagnostic: string | null;
} {
  // Never let an S3 TLS circuit breaker block Cloudflare Worker R2 Bridge uploads
  const workerUrl = (env.R2_UPLOAD_WORKER_URL || '').trim();
  const workerSecret = (env.R2_UPLOAD_SECRET || '').trim();
  if (workerUrl && workerSecret) {
    return { tripped: false, endpoint: null, diagnostic: null };
  }
  if (!r2TlsCircuit) {
    return { tripped: false, endpoint: null, diagnostic: null };
  }
  if (endpoint && r2TlsCircuit.endpoint !== endpoint) {
    return { tripped: false, endpoint: null, diagnostic: null };
  }
  if (Date.now() - r2TlsCircuit.trippedAt > R2_TLS_COOLDOWN_MS) {
    r2TlsCircuit = null;
    return { tripped: false, endpoint: null, diagnostic: null };
  }
  return {
    tripped: true,
    endpoint: r2TlsCircuit.endpoint,
    diagnostic: r2TlsCircuit.lastError,
  };
}

function tripR2TlsCircuit(endpoint: string, err: unknown): void {
  const rawMessage = err instanceof Error ? err.message : String(err || 'TLS handshake failure');
  const alreadyActive =
    r2TlsCircuit &&
    r2TlsCircuit.endpoint === endpoint &&
    Date.now() - r2TlsCircuit.trippedAt <= R2_TLS_COOLDOWN_MS;

  if (!alreadyActive) {
    r2TlsCircuit = {
      endpoint,
      trippedAt: Date.now(),
      lastError: `Cloudflare R2 S3 endpoint (${endpoint}) rejected the TLS handshake (SSL alert 40). Verify R2_ACCOUNT_ID / R2_ENDPOINT against Cloudflare Dashboard → R2 → Bucket → Settings → S3 API, or wait for Cloudflare to finish provisioning the R2 S3 certificate.`,
      loggedOnce: true,
    };
    console.info(
      `[R2Mirror] R2 S3 TLS handshake unavailable for ${endpoint} (${rawMessage.slice(0, 80)}); using direct server stream fallback.`
    );
  }
}

/**
 * Normalizes R2_ACCOUNT_ID and optional R2_ENDPOINT into a clean origin URL (no trailing bucket path).
 * Handles accidental full URLs pasted into R2_ACCOUNT_ID as well as regional/jurisdiction endpoints
 * like https://<account_id>.eu.r2.cloudflarestorage.com/<bucket>.
 */
export function resolveR2EndpointAndAccountId(env: NodeJS.ProcessEnv = process.env): {
  accountId: string;
  endpoint: string;
} {
  const rawEndpoint = (env.R2_ENDPOINT || '').trim();
  const rawAccount = (env.R2_ACCOUNT_ID || DEFAULT_R2_ACCOUNT_ID).trim();

  const tryParseUrlOrigin = (candidate: string): { origin: string; host: string } | null => {
    if (!/^https?:\/\//i.test(candidate)) return null;
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== 'https:') return null;
      return { origin: parsed.origin, host: parsed.hostname.toLowerCase() };
    } catch {
      return null;
    }
  };

  const parsedEndpoint = tryParseUrlOrigin(rawEndpoint);
  if (parsedEndpoint) {
    const inferredAccount =
      parsedEndpoint.host.split('.')[0] ||
      rawAccount.replace(/[^A-Za-z0-9_-]/g, '') ||
      DEFAULT_R2_ACCOUNT_ID;
    return { accountId: inferredAccount, endpoint: parsedEndpoint.origin };
  }

  const parsedAccountUrl = tryParseUrlOrigin(rawAccount);
  if (parsedAccountUrl) {
    const inferredAccount = parsedAccountUrl.host.split('.')[0] || DEFAULT_R2_ACCOUNT_ID;
    return { accountId: inferredAccount, endpoint: parsedAccountUrl.origin };
  }

  const cleanedAccount = rawAccount
    .replace(/^https?:\/\//i, '')
    .replace(/\.r2\.cloudflarestorage\.com.*$/i, '')
    .replace(/\/+.*$/, '')
    .trim();

  const finalAccount = cleanedAccount || DEFAULT_R2_ACCOUNT_ID;
  return {
    accountId: finalAccount,
    endpoint: `https://${finalAccount}.r2.cloudflarestorage.com`,
  };
}

export function getR2Config(env: NodeJS.ProcessEnv = process.env): R2Config {
  const { accountId, endpoint } = resolveR2EndpointAndAccountId(env);
  const publicBaseUrl = (env.R2_PUBLIC_BASE_URL || DEFAULT_R2_PUBLIC_BASE_URL)
    .trim()
    .replace(/\/+$/, '');
  const bucketName = (env.R2_BUCKET_NAME || DEFAULT_R2_BUCKET_NAME).trim();
  const accessKeyId = (env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (env.R2_SECRET_ACCESS_KEY || '').trim();
  const uploadWorkerUrl = (env.R2_UPLOAD_WORKER_URL || '')
    .trim()
    .replace(/\/+$/, '');
  const uploadSecret = (env.R2_UPLOAD_SECRET || '').trim();
  const workerConfigured = Boolean(uploadWorkerUrl && uploadSecret);
  const s3Configured = Boolean(
    accountId && endpoint && bucketName && accessKeyId && secretAccessKey
  );
  const mode: R2UploadMode =
    workerConfigured || uploadWorkerUrl || !s3Configured ? 'worker' : 's3';
  return {
    accountId,
    endpoint,
    publicBaseUrl,
    bucketName,
    accessKeyId,
    secretAccessKey,
    uploadWorkerUrl,
    uploadSecret,
    workerConfigured,
    s3Configured,
    mode,
    configured: workerConfigured || s3Configured,
  };
}

let cachedClientSignature = '';
let cachedS3Client: S3Client | null = null;

export function formatR2ErrorDetails(err: unknown, bucketName: string): {
  name: string;
  message: string;
  httpStatus: number | null;
  bucket: string;
  formatted: string;
} {
  const errObj = (err && typeof err === 'object' ? err : {}) as {
    name?: unknown;
    message?: unknown;
    $metadata?: { httpStatusCode?: unknown };
  };
  const name = typeof errObj.name === 'string' && errObj.name ? errObj.name : 'Error';
  const message =
    typeof errObj.message === 'string' && errObj.message
      ? errObj.message
      : String(err || 'Unknown R2 error');
  const rawStatus = errObj.$metadata?.httpStatusCode;
  const httpStatus = typeof rawStatus === 'number' && Number.isFinite(rawStatus) ? rawStatus : null;
  const statusPart = httpStatus !== null ? ` (HTTP ${httpStatus})` : '';
  return {
    name,
    message,
    httpStatus,
    bucket: bucketName,
    formatted: `${name}: ${message}${statusPart} [bucket=${bucketName}]`,
  };
}

export function buildR2WorkerUploadUrl(workerBaseUrl: string, key: string): string {
  const safeKey = sanitizeR2Key(key);
  const base = workerBaseUrl.trim().replace(/\/+$/, '');
  return `${base}/${encodeURIComponent(safeKey).replace(/%2F/g, '/')}`;
}

async function uploadBufferViaR2Worker(params: {
  workerBaseUrl: string;
  uploadSecret: string;
  key: string;
  body: Buffer | Uint8Array;
  contentType: string;
  cacheControl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  allowDopplerFallback?: boolean;
  dopplerSecretOverride?: string;
  dopplerUrlOverride?: string;
}): Promise<{ ok: boolean; status: number; error: string | null }> {
  const fetchFn = params.fetchImpl ?? fetch;
  const timeoutMs = params.timeoutMs ?? 30_000;

  const sendPut = async (baseUrl: string, secret: string) => {
    const targetUrl = buildR2WorkerUploadUrl(baseUrl, params.key);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchFn(targetUrl, {
        method: 'PUT',
        headers: {
          'x-upload-secret': secret,
          'content-type': params.contentType,
          'cache-control': params.cacheControl || IMMUTABLE_CACHE_CONTROL,
        },
        body: new Uint8Array(params.body),
        signal: controller.signal,
      });
      if (response.status === 200 || response.ok) {
        return { ok: true as const, status: response.status, error: null };
      }
      const errText = (await response.text().catch(() => '')).trim().slice(0, 220);
      return {
        ok: false as const,
        status: response.status,
        error: `Worker R2 upload returned HTTP ${response.status}${errText ? `: ${errText}` : ''}`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || 'Worker upload failed');
      return {
        ok: false as const,
        status: 0,
        error: `Worker R2 upload failed: ${msg}`,
      };
    } finally {
      clearTimeout(timer);
    }
  };

  const firstAttempt = await sendPut(params.workerBaseUrl, params.uploadSecret);
  if (firstAttempt.ok || firstAttempt.status !== 401) {
    return firstAttempt;
  }

  if (params.allowDopplerFallback) {
    const dopplerSecret = (
      params.dopplerSecretOverride ?? getDopplerSecret('R2_UPLOAD_SECRET') ?? ''
    ).trim();
    const dopplerUrl = (
      params.dopplerUrlOverride ?? getDopplerSecret('R2_UPLOAD_WORKER_URL') ?? ''
    )
      .trim()
      .replace(/\/+$/, '');
    const currentUrl = params.workerBaseUrl.trim().replace(/\/+$/, '');
    const hasDifferentSecret = Boolean(dopplerSecret && dopplerSecret !== params.uploadSecret);
    const hasDifferentUrl = Boolean(dopplerUrl && dopplerUrl !== currentUrl);

    if (hasDifferentSecret || hasDifferentUrl) {
      const retryUrl = dopplerUrl || params.workerBaseUrl;
      const retrySecret = dopplerSecret || params.uploadSecret;
      const retryAttempt = await sendPut(retryUrl, retrySecret);
      if (retryAttempt.ok) {
        if (!params.dopplerSecretOverride && dopplerSecret) {
          process.env.R2_UPLOAD_SECRET = dopplerSecret;
        }
        if (!params.dopplerUrlOverride && dopplerUrl) {
          process.env.R2_UPLOAD_WORKER_URL = dopplerUrl;
        }
        console.info('[R2] Refreshed R2 Worker credentials from Doppler after HTTP 401.');
        return retryAttempt;
      }
      return retryAttempt;
    }
  }

  return firstAttempt;
}

/**
 * Runs a real tiny R2 write (`health/ping.txt`) to verify end-to-end Worker Bridge or S3 fallback connectivity.
 */
export async function testR2WriteHealth(options?: {
  client?: S3Client | null;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
}): Promise<{
  r2Ok: boolean;
  r2Mode: R2UploadMode;
  r2Bucket: string;
  r2Error: string | null;
}> {
  const env = options?.env ?? process.env;
  const cfg = getR2Config(env);

  // 1. Primary: Cloudflare Worker R2 Bridge (`PUT ${R2_UPLOAD_WORKER_URL}/health/ping.txt`)
  if (cfg.workerConfigured) {
    const res = await uploadBufferViaR2Worker({
      workerBaseUrl: cfg.uploadWorkerUrl,
      uploadSecret: cfg.uploadSecret,
      key: 'health/ping.txt',
      body: Buffer.from(`ok ${new Date().toISOString()}`),
      contentType: 'text/plain; charset=utf-8',
      cacheControl: IMMUTABLE_CACHE_CONTROL,
      fetchImpl: options?.fetchImpl,
      timeoutMs: 12_000,
      allowDopplerFallback: !options?.env || options.env === process.env,
    });
    if (!res.ok) {
      console.warn('[R2Health] Worker PUT health/ping.txt failed:', {
        status: res.status,
        error: res.error,
      });
    }
    return {
      r2Ok: res.ok,
      r2Mode: 'worker',
      r2Bucket: cfg.bucketName,
      r2Error: res.ok ? null : res.error,
    };
  }

  // If R2_UPLOAD_WORKER_URL or R2_UPLOAD_SECRET was partially set, report worker mode configuration error
  if (cfg.uploadWorkerUrl || cfg.uploadSecret) {
    return {
      r2Ok: false,
      r2Mode: 'worker',
      r2Bucket: cfg.bucketName,
      r2Error:
        'R2 Worker Bridge is missing R2_UPLOAD_WORKER_URL or R2_UPLOAD_SECRET in environment secrets.',
    };
  }

  // 2. Fallback: S3Client (only when R2_UPLOAD_WORKER_URL is not set)
  if (!cfg.s3Configured) {
    return {
      r2Ok: false,
      r2Mode: 'worker',
      r2Bucket: cfg.bucketName,
      r2Error:
        'R2 is not configured (set R2_UPLOAD_WORKER_URL and R2_UPLOAD_SECRET in Settings → Secrets).',
    };
  }

  const client = options?.client !== undefined ? options.client : getR2S3Client(env);
  if (!client) {
    return {
      r2Ok: false,
      r2Mode: 's3',
      r2Bucket: cfg.bucketName,
      r2Error: 'Unable to initialize Cloudflare R2 S3Client.',
    };
  }
  try {
    await client.send(
      new PutObjectCommand({
        Bucket: cfg.bucketName,
        Key: 'health/ping.txt',
        Body: Buffer.from(`ok ${new Date().toISOString()}`),
        ContentType: 'text/plain; charset=utf-8',
        CacheControl: 'no-store',
      })
    );
    if (r2TlsCircuit && r2TlsCircuit.endpoint === cfg.endpoint) {
      r2TlsCircuit = null;
    }
    return {
      r2Ok: true,
      r2Mode: 's3',
      r2Bucket: cfg.bucketName,
      r2Error: null,
    };
  } catch (err) {
    const details = formatR2ErrorDetails(err, cfg.bucketName);
    if (isR2TlsHandshakeError(err)) {
      tripR2TlsCircuit(cfg.endpoint, err);
    } else {
      console.warn('[R2Health] PutObject health/ping.txt failed:', {
        name: details.name,
        message: details.message,
        bucket: details.bucket,
        httpStatus: details.httpStatus,
        endpoint: cfg.endpoint,
      });
    }
    return {
      r2Ok: false,
      r2Mode: 's3',
      r2Bucket: cfg.bucketName,
      r2Error: details.formatted,
    };
  }
}

export function getR2S3Client(env: NodeJS.ProcessEnv = process.env): S3Client | null {
  const cfg = getR2Config(env);
  if (!cfg.s3Configured) return null;
  const sig = `${cfg.endpoint}:${cfg.accessKeyId}:${cfg.secretAccessKey.length}`;
  if (cachedS3Client && cachedClientSignature === sig) {
    return cachedS3Client;
  }
  cachedClientSignature = sig;
  cachedS3Client = new S3Client({
    region: 'auto',
    endpoint: cfg.endpoint,
    forcePathStyle: true,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    credentials: {
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
    },
  });
  return cachedS3Client;
}

export function buildR2PublicUrl(key: string, env: NodeJS.ProcessEnv = process.env): string {
  const cfg = getR2Config(env);
  const cleanKey = sanitizeR2Key(key);
  return `${cfg.publicBaseUrl}/${cleanKey}`;
}

/**
 * Strictly sanitizes R2 object keys (thumbs/<shortcode>.jpg, avatars/<handle>.jpg, videos/<shortcode>.mp4)
 * to prevent path traversal or invalid characters.
 */
export function sanitizeR2Key(rawKey: string): string {
  const normalized = String(rawKey || '')
    .trim()
    .replace(/^\/+/, '')
    .replace(/\.\.+/g, '');
  const segments = normalized
    .split('/')
    .map((seg) => seg.replace(/[^A-Za-z0-9._-]/g, ''))
    .filter(Boolean);
  if (segments.length === 0) {
    throw new Error('Invalid R2 object key.');
  }
  return segments.join('/');
}

/**
 * Normalizes the real fetched image Content-Type header (e.g. image/webp, image/jpeg, image/png).
 */
export function resolveSafeImageContentType(rawHeader: string | null | undefined): string {
  const normalized = String(rawHeader || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (normalized === 'image/jpg') return 'image/jpeg';
  if (ALLOWED_IMAGE_CONTENT_TYPES.has(normalized)) {
    return normalized;
  }
  return 'image/jpeg';
}

/**
 * Allowlist for media CDNs returned by ScrapeCreators / Instagram / Cloudflare R2.
 */
export function isAllowedMediaSourceHost(hostname: string): boolean {
  const clean = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (!clean) return false;
  return (
    clean === 'cdninstagram.com' ||
    clean.endsWith('.cdninstagram.com') ||
    clean === 'fbcdn.net' ||
    clean.endsWith('.fbcdn.net') ||
    clean === 'instagram.com' ||
    clean.endsWith('.instagram.com') ||
    clean === 'r2.dev' ||
    clean.endsWith('.r2.dev') ||
    clean === 'scrapecreators.com' ||
    clean.endsWith('.scrapecreators.com') ||
    clean.endsWith('.cloudfront.net') ||
    clean.endsWith('.amazonaws.com') ||
    clean.endsWith('.akamaized.net')
  );
}

export interface R2MirrorOptions {
  client?: S3Client | null;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  dnsLookup?: DnsLookupFn;
  alreadyCached?: boolean;
  skipExistenceCheck?: boolean;
  /** Optional override for upstream download & upload timeout in ms */
  timeoutMs?: number;
  /** Optional minimum valid byte length (rejects tiny error stubs when > 0) */
  minBytes?: number;
  /** When true, rejects upstream responses whose Content-Type does not start with `image/` */
  strictImageContentType?: boolean;
}

export function isValidImageMagicBytes(buf: Buffer | Uint8Array | null | undefined): boolean {
  if (!buf || buf.byteLength < 12) return false;
  return (
    (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) || // JPEG
    (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) || // PNG
    (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46) || // RIFF/WEBP
    (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) || // GIF
    (buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70) // AVIF/HEIC
  );
}

/**
 * Directly uploads a pre-validated thumbnail image Buffer to Cloudflare R2 (via Worker bridge first,
 * falling back to S3Client PutObject) with 1-year immutable Cache-Control. Returns null instead of throwing.
 */
export async function uploadValidatedThumbBufferToR2(params: {
  key: string;
  buffer: Buffer;
  contentType: string;
  cacheControl?: string;
  timeoutMs?: number;
  client?: S3Client | null;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
}): Promise<string | null> {
  const env = params.env ?? process.env;
  const cfg = getR2Config(env);
  const safeKey = sanitizeR2Key(params.key);
  const publicUrl = buildR2PublicUrl(safeKey, env);
  const realContentType = resolveSafeImageContentType(params.contentType);
  const cacheControl = params.cacheControl || IMMUTABLE_CACHE_CONTROL;
  const timeoutMs = params.timeoutMs ?? IMAGE_FETCH_TIMEOUT_MS;

  if (!params.buffer || params.buffer.byteLength === 0) return null;

  if (cfg.workerConfigured) {
    const workerRes = await uploadBufferViaR2Worker({
      workerBaseUrl: cfg.uploadWorkerUrl,
      uploadSecret: cfg.uploadSecret,
      key: safeKey,
      body: params.buffer,
      contentType: realContentType,
      cacheControl,
      fetchImpl: params.fetchImpl,
      timeoutMs,
      allowDopplerFallback: !params.env || params.env === process.env,
    });
    if (!workerRes.ok) {
      console.warn(`[R2Mirror] Worker image buffer PUT failed for ${safeKey}:`, workerRes.error);
      return null;
    }
    return publicUrl;
  }

  const client = params.client !== undefined ? params.client : getR2S3Client(env);
  if (!client || !cfg.s3Configured) return null;
  if (getR2TlsCircuitStatus(cfg.endpoint, env).tripped) return null;

  try {
    await client.send(
      new PutObjectCommand({
        Bucket: cfg.bucketName,
        Key: safeKey,
        Body: params.buffer,
        ContentType: realContentType,
        CacheControl: cacheControl,
      })
    );
    return publicUrl;
  } catch (err) {
    const details = formatR2ErrorDetails(err, cfg.bucketName);
    if (isR2TlsHandshakeError(err)) {
      tripR2TlsCircuit(cfg.endpoint, err);
    } else {
      console.warn(`[R2Mirror] Image buffer PutObject failed for ${safeKey}:`, {
        name: details.name,
        message: details.message,
        bucket: details.bucket,
        httpStatus: details.httpStatus,
      });
    }
    return null;
  }
}

export async function objectExistsInR2(
  key: string,
  options?: { client?: S3Client | null; env?: NodeJS.ProcessEnv }
): Promise<boolean> {
  const env = options?.env ?? process.env;
  const cfg = getR2Config(env);
  if (getR2TlsCircuitStatus(cfg.endpoint).tripped) return false;
  const client = options?.client !== undefined ? options.client : getR2S3Client(env);
  if (!client || !cfg.bucketName) return false;
  const safeKey = sanitizeR2Key(key);
  try {
    await client.send(
      new HeadObjectCommand({
        Bucket: cfg.bucketName,
        Key: safeKey,
      })
    );
    return true;
  } catch (err) {
    if (isR2TlsHandshakeError(err)) {
      tripR2TlsCircuit(cfg.endpoint, err);
    }
    return false;
  }
}

async function fetchExternalMediaBuffer(params: {
  sourceUrl: string;
  accept: string;
  maxBytes: number;
  timeoutMs: number;
  fetchImpl?: typeof fetch;
  dnsLookup?: DnsLookupFn;
}): Promise<{ buffer: Buffer; contentType: string; error?: string }> {
  const trimmed = (params.sourceUrl || '').trim();
  if (!trimmed) return { buffer: Buffer.alloc(0), contentType: '', error: 'Empty media source URL.' };

  const safeUrl = await isSafePublicUrl(trimmed, {
    dnsLookup: params.dnsLookup,
    allowedHostCheck: isAllowedMediaSourceHost,
  });
  if (!safeUrl) {
    console.warn(`[R2Mirror] Blocked disallowed or unsafe source URL host: ${trimmed.slice(0, 80)}`);
    return {
      buffer: Buffer.alloc(0),
      contentType: '',
      error: 'Blocked media URL from an unrecognized host.',
    };
  }

  try {
    const { response } = await safeFetchPublicUrl(trimmed, {
      method: 'GET',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Referer: 'https://www.instagram.com/',
        Accept: params.accept || '*/*',
      },
      maxRedirects: 5,
      timeoutMs: params.timeoutMs,
      fetchImpl: params.fetchImpl,
      dnsLookup: params.dnsLookup,
      allowedHostCheck: isAllowedMediaSourceHost,
    });

    if (!response.ok) {
      console.warn(`[R2Mirror] Media fetch returned HTTP ${response.status} for ${trimmed.slice(0, 80)}`);
      return {
        buffer: Buffer.alloc(0),
        contentType: '',
        error: `Media download returned HTTP ${response.status}.`,
      };
    }

    const declaredLength = Number(response.headers.get('content-length') || '0');
    if (Number.isFinite(declaredLength) && declaredLength > params.maxBytes) {
      return {
        buffer: Buffer.alloc(0),
        contentType: '',
        error: `Media file exceeds the ${Math.round(params.maxBytes / (1024 * 1024))} MB safety limit.`,
      };
    }

    const buffer = await readResponseBufferWithLimit(response, params.maxBytes);
    if (!buffer || buffer.byteLength === 0) {
      return { buffer: Buffer.alloc(0), contentType: '', error: 'Downloaded media was empty.' };
    }
    const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    return { buffer, contentType };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[R2Mirror] Media fetch failed for ${trimmed.slice(0, 80)}:`, msg);
    return { buffer: Buffer.alloc(0), contentType: '', error: msg };
  }
}

/**
 * Fetches an Instagram thumbnail or avatar server-side (bypassing browser CORP/referer blocks),
 * preserves its real Content-Type (e.g. image/webp or image/jpeg), uploads it to Cloudflare R2
 * with immutable 1-year caching, and returns the permanent R2 URL.
 * Skips re-uploading if the object already exists in R2.
 */
export async function mirrorImageToR2(
  sourceUrl: string | null | undefined,
  key: string,
  options?: R2MirrorOptions
): Promise<string | null> {
  const env = options?.env ?? process.env;
  const cfg = getR2Config(env);
  const safeKey = sanitizeR2Key(key);
  const publicUrl = buildR2PublicUrl(safeKey, env);

  // If already mirrored to our own R2 public base, return directly
  if (typeof sourceUrl === 'string' && sourceUrl.trim().startsWith(`${cfg.publicBaseUrl}/`)) {
    return sourceUrl.trim();
  }

  if (options?.alreadyCached) {
    return publicUrl;
  }

  const cleanSource = typeof sourceUrl === 'string' ? sourceUrl.trim() : '';
  if (!cleanSource) return null;

  const fetchTimeoutMs = options?.timeoutMs ?? IMAGE_FETCH_TIMEOUT_MS;
  const minBytes = Math.max(0, options?.minBytes ?? 0);

  // Primary Path: Cloudflare Worker R2 Bridge (`R2_UPLOAD_WORKER_URL` + `R2_UPLOAD_SECRET`)
  // Bypasses S3Client and never touches the S3 TLS circuit breaker.
  if (cfg.workerConfigured) {
    const downloaded = await fetchExternalMediaBuffer({
      sourceUrl: cleanSource,
      accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
      maxBytes: MAX_IMAGE_BYTES,
      timeoutMs: fetchTimeoutMs,
      fetchImpl: options?.fetchImpl,
      dnsLookup: options?.dnsLookup,
    });
    if (downloaded.error || downloaded.buffer.byteLength === 0) {
      console.warn(`[R2Mirror] Image download skipped for ${safeKey}:`, downloaded.error || 'empty');
      return null;
    }
    if (minBytes > 0 && downloaded.buffer.byteLength <= minBytes) {
      console.warn(
        `[R2Mirror] Rejected tiny image payload (${downloaded.buffer.byteLength}B <= ${minBytes}B) for ${safeKey}`
      );
      return null;
    }
    if (
      options?.strictImageContentType &&
      (!downloaded.contentType.startsWith('image/') || !isValidImageMagicBytes(downloaded.buffer))
    ) {
      console.warn(
        `[R2Mirror] Rejected non-image payload (${downloaded.contentType || 'unknown'}) for ${safeKey}`
      );
      return null;
    }

    const realContentType = resolveSafeImageContentType(downloaded.contentType);
    const workerRes = await uploadBufferViaR2Worker({
      workerBaseUrl: cfg.uploadWorkerUrl,
      uploadSecret: cfg.uploadSecret,
      key: safeKey,
      body: downloaded.buffer,
      contentType: realContentType,
      cacheControl: IMMUTABLE_CACHE_CONTROL,
      fetchImpl: options?.fetchImpl,
      timeoutMs: fetchTimeoutMs,
      allowDopplerFallback: !options?.env || options.env === process.env,
    });
    if (!workerRes.ok) {
      console.warn(`[R2Mirror] Worker image PUT failed for ${safeKey}:`, workerRes.error);
      return null;
    }
    return publicUrl;
  }

  // Fallback Path: S3Client (only when R2_UPLOAD_WORKER_URL is not set)
  const client = options?.client !== undefined ? options.client : getR2S3Client(env);
  if (!client || !cfg.s3Configured) {
    return null;
  }

  if (getR2TlsCircuitStatus(cfg.endpoint, env).tripped) {
    return null;
  }

  if (!options?.skipExistenceCheck) {
    const exists = await objectExistsInR2(safeKey, { client, env });
    if (exists) {
      return publicUrl;
    }
    if (getR2TlsCircuitStatus(cfg.endpoint, env).tripped) {
      return null;
    }
  }

  const downloaded = await fetchExternalMediaBuffer({
    sourceUrl: cleanSource,
    accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
    maxBytes: MAX_IMAGE_BYTES,
    timeoutMs: fetchTimeoutMs,
    fetchImpl: options?.fetchImpl,
    dnsLookup: options?.dnsLookup,
  });
  if (downloaded.error || downloaded.buffer.byteLength === 0) {
    console.warn(`[R2Mirror] Image download skipped for ${safeKey}:`, downloaded.error || 'empty');
    return null;
  }
  if (minBytes > 0 && downloaded.buffer.byteLength <= minBytes) {
    console.warn(
      `[R2Mirror] Rejected tiny image payload (${downloaded.buffer.byteLength}B <= ${minBytes}B) for ${safeKey}`
    );
    return null;
  }
  if (
    options?.strictImageContentType &&
    (!downloaded.contentType.startsWith('image/') || !isValidImageMagicBytes(downloaded.buffer))
  ) {
    console.warn(
      `[R2Mirror] Rejected non-image payload (${downloaded.contentType || 'unknown'}) for ${safeKey}`
    );
    return null;
  }

  const realContentType = resolveSafeImageContentType(downloaded.contentType);

  try {
    await client.send(
      new PutObjectCommand({
        Bucket: cfg.bucketName,
        Key: safeKey,
        Body: downloaded.buffer,
        ContentType: realContentType,
        CacheControl: IMMUTABLE_CACHE_CONTROL,
      })
    );
    return publicUrl;
  } catch (err) {
    const details = formatR2ErrorDetails(err, cfg.bucketName);
    if (isR2TlsHandshakeError(err)) {
      tripR2TlsCircuit(cfg.endpoint, err);
    } else {
      console.warn(`[R2Mirror] Image PutObject failed for ${safeKey}:`, {
        name: details.name,
        message: details.message,
        bucket: details.bucket,
        httpStatus: details.httpStatus,
      });
    }
    return null;
  }
}

/**
 * Mirrors an array of image tasks in parallel batches of 5 using Promise.allSettled
 * so a single bad thumbnail never blocks the rest of a channel sync or niche scout.
 */
export async function mirrorImagesInBatches<T extends { id: string; sourceUrl?: string | null; key: string; existingUrl?: string | null }>(
  items: readonly T[],
  options?: R2MirrorOptions & {
    batchSize?: number;
    mirrorFn?: typeof mirrorImageToR2;
  }
): Promise<Map<string, string | null>> {
  const results = new Map<string, string | null>();
  const batchSize = Math.max(1, Math.min(10, options?.batchSize ?? 5));
  const mirrorFn = options?.mirrorFn ?? mirrorImageToR2;
  const env = options?.env ?? process.env;
  const cfg = getR2Config(env);

  for (let i = 0; i < items.length; i += batchSize) {
    if (!cfg.workerConfigured && getR2TlsCircuitStatus(cfg.endpoint, env).tripped) {
      for (let j = i; j < items.length; j++) {
        results.set(items[j].id, items[j].existingUrl ?? null);
      }
      break;
    }
    const batch = items.slice(i, i + batchSize);
    const settled = await Promise.allSettled(
      batch.map(async (item) => {
        if (item.existingUrl) {
          return { id: item.id, url: item.existingUrl };
        }
        if (!item.sourceUrl) {
          return { id: item.id, url: null };
        }
        const url = await mirrorFn(item.sourceUrl, item.key, options);
        return { id: item.id, url };
      })
    );
    for (let idx = 0; idx < settled.length; idx++) {
      const outcome = settled[idx];
      const item = batch[idx];
      if (outcome.status === 'fulfilled') {
        results.set(outcome.value.id, outcome.value.url);
      } else {
        console.warn(`[R2Mirror] Batch image mirror failed for ${item.id}:`, outcome.reason);
        results.set(item.id, item.existingUrl ?? null);
      }
    }
  }

  return results;
}

/**
 * Downloads an Instagram Reel MP4 server-side (30s timeout, 100 MB safety cap) and uploads it
 * to Cloudflare R2 at `videos/${shortcode}.mp4` with immutable caching.
 * Uses the Cloudflare Worker R2 Bridge whenever `R2_UPLOAD_WORKER_URL` and `R2_UPLOAD_SECRET` are set,
 * falling back to S3Client only when Worker Bridge is not configured.
 */
export async function mirrorVideoToR2(
  sourceUrl: string | null | undefined,
  shortcode: string,
  options?: R2MirrorOptions
): Promise<string | null> {
  const cleanCode = String(shortcode || '').trim();
  if (!/^[A-Za-z0-9_-]{4,40}$/.test(cleanCode)) {
    throw new Error('Invalid Instagram shortcode for R2 video mirroring.');
  }

  const env = options?.env ?? process.env;
  const cfg = getR2Config(env);
  const safeKey = sanitizeR2Key(`videos/${cleanCode}.mp4`);
  const publicUrl = buildR2PublicUrl(safeKey, env);

  if (typeof sourceUrl === 'string' && sourceUrl.trim().startsWith(`${cfg.publicBaseUrl}/`)) {
    return sourceUrl.trim();
  }

  if (options?.alreadyCached) {
    return publicUrl;
  }

  const cleanSource = typeof sourceUrl === 'string' ? sourceUrl.trim() : '';
  if (!cleanSource) return null;

  // Primary Path: Cloudflare Worker R2 Bridge (`R2_UPLOAD_WORKER_URL` + `R2_UPLOAD_SECRET`)
  if (cfg.workerConfigured) {
    const downloaded = await fetchExternalMediaBuffer({
      sourceUrl: cleanSource,
      accept: '*/*',
      maxBytes: MAX_VIDEO_BYTES,
      timeoutMs: VIDEO_FETCH_TIMEOUT_MS,
      fetchImpl: options?.fetchImpl,
      dnsLookup: options?.dnsLookup,
    });

    if (downloaded.error || downloaded.buffer.byteLength === 0) {
      throw new Error(
        `Could not download Instagram MP4 (${downloaded.error || 'empty stream'}).`
      );
    }

    const workerRes = await uploadBufferViaR2Worker({
      workerBaseUrl: cfg.uploadWorkerUrl,
      uploadSecret: cfg.uploadSecret,
      key: safeKey,
      body: downloaded.buffer,
      contentType: 'video/mp4',
      cacheControl: IMMUTABLE_CACHE_CONTROL,
      fetchImpl: options?.fetchImpl,
      timeoutMs: VIDEO_FETCH_TIMEOUT_MS,
      allowDopplerFallback: !options?.env || options.env === process.env,
    });

    if (!workerRes.ok) {
      console.warn(`[R2Mirror] Worker video PUT failed for ${safeKey}:`, workerRes.error);
      throw new Error(workerRes.error || `Cloudflare R2 Worker MP4 upload failed for ${safeKey}.`);
    }

    return publicUrl;
  }

  // Fallback Path: S3Client (only when R2_UPLOAD_WORKER_URL is not set)
  const client = options?.client !== undefined ? options.client : getR2S3Client(env);
  if (!client || !cfg.s3Configured) {
    return null;
  }

  const tlsCircuit = getR2TlsCircuitStatus(cfg.endpoint, env);
  if (tlsCircuit.tripped) {
    throw new Error(
      tlsCircuit.diagnostic ||
        `Cloudflare R2 S3 endpoint (${cfg.endpoint}) rejected the TLS handshake (SSL alert 40).`
    );
  }

  if (!options?.skipExistenceCheck) {
    const exists = await objectExistsInR2(safeKey, { client, env });
    if (exists) {
      return publicUrl;
    }
    const postHeadCircuit = getR2TlsCircuitStatus(cfg.endpoint, env);
    if (postHeadCircuit.tripped) {
      throw new Error(
        postHeadCircuit.diagnostic ||
          `Cloudflare R2 S3 endpoint (${cfg.endpoint}) rejected the TLS handshake (SSL alert 40).`
      );
    }
  }

  const downloaded = await fetchExternalMediaBuffer({
    sourceUrl: cleanSource,
    accept: '*/*',
    maxBytes: MAX_VIDEO_BYTES,
    timeoutMs: VIDEO_FETCH_TIMEOUT_MS,
    fetchImpl: options?.fetchImpl,
    dnsLookup: options?.dnsLookup,
  });

  if (downloaded.error || downloaded.buffer.byteLength === 0) {
    throw new Error(
      `Could not download Instagram MP4 (${downloaded.error || 'empty stream'}).`
    );
  }

  try {
    await client.send(
      new PutObjectCommand({
        Bucket: cfg.bucketName,
        Key: safeKey,
        Body: downloaded.buffer,
        ContentType: 'video/mp4',
        CacheControl: IMMUTABLE_CACHE_CONTROL,
      })
    );
  } catch (err) {
    if (isR2TlsHandshakeError(err)) {
      tripR2TlsCircuit(cfg.endpoint, err);
      const diag = getR2TlsCircuitStatus(cfg.endpoint, env).diagnostic;
      throw new Error(
        diag ||
          `Cloudflare R2 S3 endpoint (${cfg.endpoint}) rejected the TLS handshake (SSL alert 40).`
      );
    }
    const details = formatR2ErrorDetails(err, cfg.bucketName);
    console.warn(`[R2Mirror] Video PutObject failed for ${safeKey}:`, {
      name: details.name,
      message: details.message,
      bucket: details.bucket,
      httpStatus: details.httpStatus,
    });
    throw new Error(`Cloudflare R2 MP4 upload failed: ${details.formatted}`);
  }

  return publicUrl;
}

/**
 * Direct MP4 buffer upload helper for the background R2 video mirror queue.
 * Reuses the existing Cloudflare Worker R2 Bridge (with Doppler 401 retry) and S3Client fallback,
 * always writing to `videos/${shortcode}.mp4` with `video/mp4` and immutable 1-year caching.
 */
export async function uploadVideoBufferToR2(params: {
  buffer: Buffer;
  shortcode: string;
  env?: NodeJS.ProcessEnv;
  client?: S3Client | null;
  fetchImpl?: typeof fetch;
}): Promise<string | null> {
  const cleanCode = String(params.shortcode || '').trim();
  if (!/^[A-Za-z0-9_-]{4,40}$/.test(cleanCode)) {
    throw new Error('Invalid Instagram shortcode for R2 video upload.');
  }
  if (!Buffer.isBuffer(params.buffer) || params.buffer.byteLength === 0) {
    return null;
  }

  const env = params.env ?? process.env;
  const cfg = getR2Config(env);
  const safeKey = sanitizeR2Key(`videos/${cleanCode}.mp4`);
  const publicUrl = buildR2PublicUrl(safeKey, env);

  if (cfg.workerConfigured) {
    const workerRes = await uploadBufferViaR2Worker({
      workerBaseUrl: cfg.uploadWorkerUrl,
      uploadSecret: cfg.uploadSecret,
      key: safeKey,
      body: params.buffer,
      contentType: 'video/mp4',
      cacheControl: IMMUTABLE_CACHE_CONTROL,
      fetchImpl: params.fetchImpl,
      timeoutMs: VIDEO_FETCH_TIMEOUT_MS,
      allowDopplerFallback: !params.env || params.env === process.env,
    });
    if (!workerRes.ok) {
      throw new Error(workerRes.error || `Cloudflare R2 Worker MP4 upload failed for ${safeKey}.`);
    }
    return publicUrl;
  }

  const client = params.client !== undefined ? params.client : getR2S3Client(env);
  if (!client || !cfg.s3Configured) {
    return null;
  }
  const tlsCircuit = getR2TlsCircuitStatus(cfg.endpoint, env);
  if (tlsCircuit.tripped) {
    return null;
  }

  try {
    await client.send(
      new PutObjectCommand({
        Bucket: cfg.bucketName,
        Key: safeKey,
        Body: params.buffer,
        ContentType: 'video/mp4',
        CacheControl: IMMUTABLE_CACHE_CONTROL,
      })
    );
    return publicUrl;
  } catch (err) {
    if (isR2TlsHandshakeError(err)) {
      tripR2TlsCircuit(cfg.endpoint, err);
      return null;
    }
    const details = formatR2ErrorDetails(err, cfg.bucketName);
    throw new Error(`Cloudflare R2 MP4 upload failed: ${details.formatted}`);
  }
}

/**
 * Additive direct buffer upload helper for user-captured Quick Note images.
 * Strictly reuses the existing Cloudflare Worker R2 Bridge (`R2_UPLOAD_WORKER_URL` +
 * `R2_UPLOAD_SECRET`, with Doppler 401 retry) and S3Client fallback without modifying
 * any existing R2 route or signing contract.
 */
export async function uploadImageBufferToR2(params: {
  buffer: Buffer;
  key: string;
  contentType: string;
  env?: NodeJS.ProcessEnv;
  client?: S3Client | null;
  fetchImpl?: typeof fetch;
}): Promise<string> {
  const env = params.env ?? process.env;
  const cfg = getR2Config(env);
  const safeKey = sanitizeR2Key(params.key);
  const publicUrl = buildR2PublicUrl(safeKey, env);

  if (!Buffer.isBuffer(params.buffer) || params.buffer.byteLength === 0) {
    throw new Error('Image buffer is empty.');
  }
  if (params.buffer.byteLength > MAX_IMAGE_BYTES) {
    throw new Error('Image exceeds the 15 MB upload limit.');
  }

  const safeContentType = resolveSafeImageContentType(params.contentType);

  // Primary Path: Cloudflare Worker R2 Bridge (`R2_UPLOAD_WORKER_URL` + `R2_UPLOAD_SECRET`)
  if (cfg.workerConfigured) {
    const workerRes = await uploadBufferViaR2Worker({
      workerBaseUrl: cfg.uploadWorkerUrl,
      uploadSecret: cfg.uploadSecret,
      key: safeKey,
      body: params.buffer,
      contentType: safeContentType,
      cacheControl: IMMUTABLE_CACHE_CONTROL,
      fetchImpl: params.fetchImpl,
      timeoutMs: IMAGE_FETCH_TIMEOUT_MS,
      allowDopplerFallback: !params.env || params.env === process.env,
    });

    if (!workerRes.ok) {
      console.warn(`[R2NoteUpload] Worker PUT failed for ${safeKey}:`, workerRes.error);
      throw new Error(workerRes.error || `Cloudflare R2 Worker image upload failed for ${safeKey}.`);
    }

    return publicUrl;
  }

  // Fallback Path: S3Client (only when R2_UPLOAD_WORKER_URL is not set)
  const client = params.client !== undefined ? params.client : getR2S3Client(env);
  if (!client || !cfg.s3Configured) {
    throw new Error('Cloudflare R2 media storage is not configured.');
  }

  const tlsCircuit = getR2TlsCircuitStatus(cfg.endpoint, env);
  if (tlsCircuit.tripped) {
    throw new Error(
      tlsCircuit.diagnostic ||
        `Cloudflare R2 S3 endpoint (${cfg.endpoint}) rejected the TLS handshake (SSL alert 40).`
    );
  }

  try {
    await client.send(
      new PutObjectCommand({
        Bucket: cfg.bucketName,
        Key: safeKey,
        Body: params.buffer,
        ContentType: safeContentType,
        CacheControl: IMMUTABLE_CACHE_CONTROL,
      })
    );
  } catch (err) {
    if (isR2TlsHandshakeError(err)) {
      tripR2TlsCircuit(cfg.endpoint, err);
      const diag = getR2TlsCircuitStatus(cfg.endpoint, env).diagnostic;
      throw new Error(
        diag ||
          `Cloudflare R2 S3 endpoint (${cfg.endpoint}) rejected the TLS handshake (SSL alert 40).`
      );
    }
    const details = formatR2ErrorDetails(err, cfg.bucketName);
    console.warn(`[R2NoteUpload] PutObject failed for ${safeKey}:`, {
      name: details.name,
      message: details.message,
      bucket: details.bucket,
      httpStatus: details.httpStatus,
    });
    throw new Error(`Cloudflare R2 image upload failed: ${details.formatted}`);
  }

  return publicUrl;
}

