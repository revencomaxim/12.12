import { recordScrapeCreatorsCallInActiveContext } from './costTelemetry.ts';
import {
  deleteDopplerSecret,
  isAllowedScrapeCreatorsVarName,
  refreshDopplerSecrets,
  resolveDopplerToken,
  updateDopplerSecret,
} from './loadDoppler.ts';
import {
  resolveDefaultKeyMemoryFilePath,
  ScrapeCreatorsKeyMemoryStore,
} from './scrapeCreatorsKeyMemory.ts';

export const SCRAPECREATORS_BASE_URL = 'https://api.scrapecreators.com';
export const SCRAPECREATORS_CREDIT_BALANCE_PATH = '/v1/account/credit-balance';

export const SYNC_INTERVAL_MS = 5 * 60 * 1000; // 5-minute automatic background Doppler refresh
export const EXHAUSTED_DOPPLER_THROTTLE_MS = 45 * 1000; // Max 1 on-demand Doppler sync per 45s when pool runs dry
export const EXHAUSTED_COOLDOWN_MS = 6 * 60 * 60 * 1000; // 6h cooldown TTL for non-evicted exhausted keys (auto-recovers on TTL or CHECK/Sync Keys)
export const RATE_LIMIT_DEFAULT_COOLDOWN_MS = 15 * 60 * 1000; // 15m default HTTP 429 cooldown when Retry-After is absent
export const TRANSIENT_FAILURE_COOLDOWN_MS = 10 * 1000; // 10s short cooldown for transient timeouts/network/5xx failover
export const SINGLE_KEY_5XX_COOLDOWN_MS = 2 * 1000; // 2s micro-backoff when no backup key exists
export const RATE_LIMIT_MIN_COOLDOWN_MS = 1 * 1000;
export const RATE_LIMIT_MAX_COOLDOWN_MS = 15 * 60 * 1000;
export const DEFAULT_SCRAPECREATORS_TIMEOUT_MS = 35 * 1000; // >= 35s client timeout so ScrapeCreators requests are not cut off prematurely
export const DOPPLER_SYNC_TIMEOUT_MS = 5_000;
export const CREDIT_CHECK_TIMEOUT_MS = 10_000;
export const MAX_RECENTLY_PRUNED_KEYS = 20;
export const DOPPLER_READ_ONLY_WARNING =
  'Doppler token is read-only — enable Read/Write on DOPPLER_TOKEN to auto-delete dead keys';

export const SCRAPECREATORS_LIST_ENV_KEY = 'SCRAPECREATORS_API_KEYS';
export const SCRAPECREATORS_LIST_ENV_PATTERN = /(?:^|_)KEYS(?:_|$)/i;
export const SCRAPECREATORS_SINGLE_KEY_ENV_PATTERN = /SCRAPE.*(?:CREATOR|KEY)|(?:CREATOR|KEY).*SCRAPE/i;

const STRICT_NON_KEY_CONFIG_NAME_TOKENS = new Set([
  'ENABLED',
  'ENABLE',
  'DISABLED',
  'DISABLE',
  'TIMEOUT',
  'URL',
  'URI',
  'ENDPOINT',
  'HOST',
  'PORT',
  'DEBUG',
  'VERBOSE',
  'LOG',
  'LOGS',
  'RETRIES',
  'RETRY',
  'CONCURRENCY',
  'TTL',
  'INTERVAL',
  'COOLDOWN',
  'DELAY',
  'MS',
  'SEC',
  'SECONDS',
  'PROXY',
  'MOCK',
  'WEBHOOK',
  'ORIGIN',
  'DOMAIN',
  'REGION',
  'HEADER',
  'HEADERS',
  'SIGNATURE',
  'PATH',
  'DIR',
]);

const AMBIGUOUS_NON_KEY_CONFIG_NAME_TOKENS = new Set([
  'MODE',
  'DRY',
  'AGENT',
  'BUDGET',
  'COST',
  'STATUS',
  'HEALTH',
  'FLAG',
  'FEATURE',
  'VERSION',
  'LIMIT',
  'BATCH',
  'WINDOW',
  'EMAIL',
  'PROJECT',
  'CONFIG',
  'ENVIRONMENT',
  'ENV',
  'COUNT',
  'MAX',
  'MIN',
  'QUOTA',
  'RATE',
  'CACHE',
]);

const EXPLICIT_KEY_NAME_TOKENS = new Set(['KEY', 'KEYS', 'TOKEN', 'TOKENS']);

const CREDIT_EXHAUSTION_TEXT_PATTERN =
  /out of credits|no credits|zero credits|insufficient credits|credits?\s+exhausted|credit\s+limit|monthly\s+(?:credit|quota)\s+limit\s+exceeded|quota\s+(?:exceeded|exhausted|depleted)|balance\s+(?:exhausted|depleted|insufficient|empty)|zero\s+balance|insufficient\s+balance|payment\s+required|billing\s+required|invalid\s+(?:api\s*)?key|api\s*key.*(?:invalid|expired|revoked|missing|unauthorized)|unauthorized\s+api\s*key|account\s+suspended|subscription\s+expired|plan\s+expired/i;

export type ScrapeCreatorsKeyStatus = 'active' | 'rate_limited' | 'exhausted';

export interface DiscoveredScrapeCreatorsKey {
  label: string;
  varName: string;
  isListVar: boolean;
  key: string;
  maskedKey: string;
}

export interface MaskedScrapeCreatorsKeyMetrics {
  label: string;
  varName?: string;
  maskedKey: string;
  status: ScrapeCreatorsKeyStatus;
  verifiedWorking?: boolean;
  remainingCredits?: number | null;
  lastVerifiedWorkingAt?: string | null;
  successCount: number;
  failCount: number;
  lastUsedAt: string | null;
  exhaustedAt?: string | null;
  cooldownUntil: string | null;
  lastError: string | null;
}

export interface PrunedScrapeCreatorsKeyRecord {
  label: string;
  varName: string;
  maskedKey: string;
  reason: string;
  dopplerDeleted: boolean;
  dopplerNote: string | null;
  prunedAt: string;
}

export interface PruneDeadKeyResult {
  ok: boolean;
  blocked: boolean;
  readOnly: boolean;
  dopplerDeleted: boolean;
  dopplerNote: string | null;
  varName: string;
  maskedKey: string;
}

export interface ScrapeCreatorsDopplerSyncDiagnostics {
  attempted: boolean;
  ok: boolean;
  reason?: string | null;
  lastSyncedAt: string | null;
  project?: string | null;
  config?: string | null;
}

export interface ScrapeCreatorsPoolSummary {
  totalKeys: number;
  activeKeys: number;
  verifiedWorkingKeys: number;
  rateLimitedKeys: number;
  exhaustedKeys: number;
  coolingDownKeys: number;
  skippedExhaustedKeys: number;
  prunedDeadKeysCount: number;
  recentlyPrunedKeys: PrunedScrapeCreatorsKeyRecord[];
  dopplerWriteWarning: string | null;
  lastDopplerSyncAt: string | null;
  matchedEnvVarNames: string[];
  dopplerSync: ScrapeCreatorsDopplerSyncDiagnostics;
  keys: MaskedScrapeCreatorsKeyMetrics[];
}

interface InternalPoolKeyEntry {
  label: string;
  varName: string;
  isListVar: boolean;
  key: string;
  maskedKey: string;
  status: ScrapeCreatorsKeyStatus;
  verifiedWorking: boolean;
  remainingCredits: number | null;
  lastVerifiedWorkingAt: string | null;
  successCount: number;
  failCount: number;
  lastUsedAt: string | null;
  exhaustedAt: string | null;
  cooldownUntil: number | null;
  lastError: string | null;
}

interface CreditVerificationResult {
  checked: boolean;
  hasCredits: boolean;
  creditCount: number | null;
  reason: string | null;
  rateLimited?: boolean;
  cooldownMs?: number;
}

export class AllScrapeCreatorsKeysExhaustedError extends Error {
  readonly code: string = 'ALL_SCRAPECREATORS_KEYS_EXHAUSTED';
  readonly statusCode: number = 402;

  constructor(
    message = 'All ScrapeCreators API keys are currently exhausted. Add or top up a SCRAPECREATORS_API_KEY_* in Doppler.'
  ) {
    super(message);
    this.name = 'AllScrapeCreatorsKeysExhaustedError';
  }
}

export class AllScrapeCreatorsKeysRateLimitedError extends AllScrapeCreatorsKeysExhaustedError {
  override readonly code: string = 'ALL_SCRAPECREATORS_KEYS_RATE_LIMITED';
  override readonly statusCode: number = 429;

  constructor(
    message = 'All ScrapeCreators API keys are temporarily rate limited. Please wait a moment and try again.'
  ) {
    super(message);
    this.name = 'AllScrapeCreatorsKeysRateLimitedError';
  }
}

export class ScrapeCreatorsNotConfiguredError extends Error {
  readonly code = 'SCRAPECREATORS_NOT_CONFIGURED' as const;
  readonly statusCode = 503;

  constructor(
    message = 'SCRAPECREATORS_API_KEY is not configured on the server. Add it in Settings > Secrets or Doppler.'
  ) {
    super(message);
    this.name = 'ScrapeCreatorsNotConfiguredError';
  }
}

function stripWrappingQuotes(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function isPlaceholderSecretValue(raw: string | undefined): boolean {
  if (!raw) return true;
  const trimmed = stripWrappingQuotes(raw);
  if (!trimmed) return true;
  if (
    /^(YOUR_API_KEY|REPLACE_ME|CHANGE_ME|PLACEHOLDER|NONE|NULL|UNDEFINED|VALUE|SCRAPECREATORS_API_KEY|TRUE|FALSE)$/i.test(
      trimmed
    )
  ) {
    return true;
  }
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    return true;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return true;
  }
  if (/^VALUE\s+or\s+\$\{\{[^}]+\}\}$/i.test(trimmed)) {
    return true;
  }
  if (/^\$\{\{?[^}]+\}?\}$/.test(trimmed)) {
    return true;
  }
  return /^<[^>]+>$/.test(trimmed);
}

export function isScrapeCreatorsEnvKeyName(envName: string): boolean {
  const upper = String(envName || '').trim().toUpperCase();
  if (!upper) return false;
  if (/^(VITE_|NEXT_PUBLIC_|PUBLIC_)/.test(upper)) return false;
  if (upper.includes('HERASCRAPE') || upper.includes('SHORTVID')) return false;

  const isScPrefixAlias = /^SC_API_KEYS?(?:_[A-Z0-9_]+)?$/.test(upper);
  if (!isScPrefixAlias) {
    if (!upper.includes('SCRAPE')) return false;
    if (!upper.includes('CREATOR') && !upper.includes('KEY')) return false;
  }

  const tokens = upper.split(/[^A-Z0-9]+/).filter(Boolean);
  const hasExplicitKeyToken = tokens.some((token) => EXPLICIT_KEY_NAME_TOKENS.has(token));

  for (const token of tokens) {
    if (STRICT_NON_KEY_CONFIG_NAME_TOKENS.has(token)) {
      return false;
    }
    if (!hasExplicitKeyToken && AMBIGUOUS_NON_KEY_CONFIG_NAME_TOKENS.has(token)) {
      return false;
    }
  }
  return true;
}

/**
 * Strictly masks an API key to `****<last4>` so raw secrets are never logged or returned.
 */
export function maskScrapeCreatorsKey(rawKey: string): string {
  const trimmed = String(rawKey || '').trim();
  if (trimmed.length <= 4) return '****';
  return `****${trimmed.slice(-4)}`;
}

function redactSecretsFromText(text: string, keysToScrub: readonly string[] = []): string {
  let out = String(text || '').trim();
  if (!out) return '';
  for (const secret of keysToScrub) {
    if (secret && secret.length >= 6) {
      out = out.split(secret).join('[REDACTED]');
    }
  }
  out = out.replace(/dp\.(?:st|pt|sa|ct)\.[A-Za-z0-9._-]+/g, '[REDACTED]');
  out = out.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');
  return out.slice(0, 220);
}

function compareEnvKeyNames(a: string, b: string): number {
  const ua = a.toUpperCase();
  const ub = b.toUpperCase();
  if (ua === 'SCRAPECREATORS_API_KEY' && ub !== 'SCRAPECREATORS_API_KEY') return -1;
  if (ub === 'SCRAPECREATORS_API_KEY' && ua !== 'SCRAPECREATORS_API_KEY') return 1;
  const aIsList = SCRAPECREATORS_LIST_ENV_PATTERN.test(ua);
  const bIsList = SCRAPECREATORS_LIST_ENV_PATTERN.test(ub);
  if (aIsList && !bIsList) return 1;
  if (bIsList && !aIsList) return -1;
  return ua.localeCompare(ub, undefined, { numeric: true });
}

function parseKeyListValues(rawVal: string, allowWhitespaceSplit: boolean): string[] {
  const trimmed = String(rawVal || '').trim();
  if (!trimmed) return [];

  // Support JSON array strings like `["key1", "key2"]`
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        return parsed
          .filter((item): item is string => typeof item === 'string')
          .map((part) => stripWrappingQuotes(part))
          .filter((part) => Boolean(part) && !isPlaceholderSecretValue(part));
      }
    } catch {
      // Fall through to delimiter split
    }
  }

  const splitter = allowWhitespaceSplit ? /[,;\r\n\s]+/ : /[,;\r\n]+/;
  return trimmed
    .split(splitter)
    .map((part) => stripWrappingQuotes(part))
    .filter((part) => Boolean(part) && !isPlaceholderSecretValue(part));
}

export function getMatchedScrapeCreatorsEnvVarNames(
  envObj: Record<string, string | undefined> = process.env
): string[] {
  if (!envObj || typeof envObj !== 'object') return [];
  return Object.keys(envObj)
    .filter((name) => {
      if (!isScrapeCreatorsEnvKeyName(name)) return false;
      const rawVal = envObj[name];
      if (typeof rawVal !== 'string' || !rawVal.trim()) return false;
      const isListName = SCRAPECREATORS_LIST_ENV_PATTERN.test(name);
      if (isListName || /[,;\r\n]/.test(rawVal) || rawVal.trim().startsWith('[')) {
        return parseKeyListValues(rawVal, isListName).length > 0;
      }
      return !isPlaceholderSecretValue(stripWrappingQuotes(rawVal));
    })
    .sort(compareEnvKeyNames);
}

/**
 * Automatically discovers and deduplicates EVERY ScrapeCreators key present in `envObj`:
 * - Single/numbered/named env vars matching ScrapeCreators key patterns (`SCRAPECREATORS_*`, `SCRAPE_API_KEY*`, `SC_API_KEY*`)
 * - Comma-, semicolon-, newline-, whitespace-, or JSON-array-separated lists in `*KEYS*` vars
 */
export function discoverKeysFromEnv(
  envObj: Record<string, string | undefined> = process.env,
  dopplerSecretsObj?: Record<string, string | undefined>
): DiscoveredScrapeCreatorsKey[] {
  const mergedEnv: Record<string, string | undefined> =
    envObj && typeof envObj === 'object'
      ? dopplerSecretsObj && typeof dopplerSecretsObj === 'object'
        ? { ...envObj, ...dopplerSecretsObj }
        : envObj
      : dopplerSecretsObj && typeof dopplerSecretsObj === 'object'
        ? dopplerSecretsObj
        : {};
  if (Object.keys(mergedEnv).length === 0) return [];

  const discovered: DiscoveredScrapeCreatorsKey[] = [];
  const seenKeyValues = new Set<string>();

  const envNames = Object.keys(mergedEnv).sort(compareEnvKeyNames);

  for (const name of envNames) {
    if (!isScrapeCreatorsEnvKeyName(name)) continue;
    const rawVal = mergedEnv[name];
    if (typeof rawVal !== 'string' || !rawVal.trim()) continue;

    const upperName = name.toUpperCase();
    const isPluralListName = SCRAPECREATORS_LIST_ENV_PATTERN.test(upperName);

    if (isPluralListName) {
      const parts = parseKeyListValues(rawVal, true);
      let idx = 0;
      for (const part of parts) {
        idx += 1;
        if (seenKeyValues.has(part)) continue;
        seenKeyValues.add(part);
        discovered.push({
          label: `${upperName}_${idx}`,
          varName: name,
          isListVar: true,
          key: part,
          maskedKey: maskScrapeCreatorsKey(part),
        });
      }
    } else if (/[,;\r\n]/.test(rawVal) || rawVal.trim().startsWith('[')) {
      const parts = parseKeyListValues(rawVal, false);
      let idx = 0;
      for (const part of parts) {
        idx += 1;
        if (seenKeyValues.has(part)) continue;
        seenKeyValues.add(part);
        discovered.push({
          label: parts.length === 1 ? upperName : `${upperName}_${idx}`,
          varName: name,
          isListVar: parts.length > 1,
          key: part,
          maskedKey: maskScrapeCreatorsKey(part),
        });
      }
    } else {
      const cleaned = stripWrappingQuotes(rawVal);
      if (!cleaned || isPlaceholderSecretValue(cleaned) || seenKeyValues.has(cleaned)) continue;
      seenKeyValues.add(cleaned);
      discovered.push({
        label: upperName,
        varName: name,
        isListVar: false,
        key: cleaned,
        maskedKey: maskScrapeCreatorsKey(cleaned),
      });
    }
  }

  return discovered;
}

export function parseRetryAfterMs(headerVal: string | null | undefined, nowMs = Date.now()): number {
  const raw = String(headerVal || '').trim();
  if (!raw) return RATE_LIMIT_DEFAULT_COOLDOWN_MS;

  const asSeconds = Number(raw);
  if (Number.isFinite(asSeconds) && asSeconds >= 0) {
    return Math.min(
      RATE_LIMIT_MAX_COOLDOWN_MS,
      Math.max(RATE_LIMIT_MIN_COOLDOWN_MS, Math.round(asSeconds * 1000))
    );
  }

  const parsedDate = Date.parse(raw);
  if (Number.isFinite(parsedDate)) {
    const deltaMs = parsedDate - nowMs;
    return Math.min(
      RATE_LIMIT_MAX_COOLDOWN_MS,
      Math.max(RATE_LIMIT_MIN_COOLDOWN_MS, Math.round(deltaMs))
    );
  }

  return RATE_LIMIT_DEFAULT_COOLDOWN_MS;
}

function isCreditOrAuthFailureBody(bodyText: string): boolean {
  if (!bodyText) return false;
  const trimmed = bodyText.trim();
  if (!trimmed) return false;

  // For JSON payloads, inspect ONLY explicit error text fields (never raw JSON field names
  // like `"credits_remaining": 799, "credits_charged": 0`, which appear on EVERY ScrapeCreators
  // error response including harmless HTTP 400/5xx errors!).
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const messageParts = [
          typeof parsed.message === 'string' ? parsed.message : '',
          typeof parsed.error === 'string' ? parsed.error : '',
          typeof parsed.detail === 'string' ? parsed.detail : '',
        ]
          .filter(Boolean)
          .join(' ');

        if (messageParts && CREDIT_EXHAUSTION_TEXT_PATTERN.test(messageParts)) {
          return true;
        }
        // Only treat credits_remaining === 0 as exhaustion if no non-credit validation error code is present
        if (
          typeof parsed.credits_remaining === 'number' &&
          parsed.credits_remaining <= 0 &&
          parsed.error !== 'bad_request'
        ) {
          return true;
        }
        return false;
      }
    } catch {
      // Fall through to plain-text check below
    }
  }

  return CREDIT_EXHAUSTION_TEXT_PATTERN.test(trimmed);
}

const TARGET_CONTENT_ACCESS_DENIED_PATTERN =
  /private\s+account|account\s+is\s+private|user\s+is\s+private|media\s+is\s+private|content\s+unavailable|login\s+required\s+to\s+view/i;

/**
 * Strictly classifies whether an upstream ScrapeCreators HTTP response confirms the API key
 * itself is permanently dead / exhausted / invalid (and should be evicted & pruned in Doppler).
 *
 * - HTTP 402 (Payment Required / Out of Credits) -> TRUE
 * - HTTP 401 / 403 (Invalid / Revoked / Unauthorized / Exhausted key; excluding target private-account errors) -> TRUE
 * - Any other 4xx (including 429) whose body explicitly states out/insufficient/exhausted credits,
 *   invalid API key, account suspended, or payment required -> TRUE
 * - Normal HTTP 429 rate-limit ("Too many requests", "Rate limit exceeded") -> FALSE
 * - HTTP 404 or 5xx (500/502/503/504) -> FALSE
 */
export function isPermanentDeadKeyResponse(status: number, bodyText: string): boolean {
  if (!Number.isFinite(status) || status < 400 || status >= 500 || status === 404) {
    return false;
  }
  if (status === 402) {
    return true;
  }
  if (status === 401 || status === 403) {
    if (bodyText && TARGET_CONTENT_ACCESS_DENIED_PATTERN.test(bodyText) && !isCreditOrAuthFailureBody(bodyText)) {
      return false;
    }
    return true;
  }
  return isCreditOrAuthFailureBody(bodyText);
}

/**
 * Removes a single dead key from `targetEnv[varName]`.
 * For multi-value list vars (e.g. `SCRAPECREATORS_API_KEYS="dead,good"`), strips ONLY `deadKeyValue`
 * and returns the remaining keys so Doppler can be updated instead of wiping healthy keys.
 */
function stripDeadKeyFromEnvVar(
  targetEnv: Record<string, string | undefined>,
  varName: string,
  deadKeyValue: string,
  isListVar: boolean
): { remainingKeys: string[]; remainingJoined: string | null } {
  const rawVal = targetEnv[varName];
  if (typeof rawVal !== 'string' || !rawVal.trim()) {
    delete targetEnv[varName];
    return { remainingKeys: [], remainingJoined: null };
  }

  const isListName = SCRAPECREATORS_LIST_ENV_PATTERN.test(varName.toUpperCase());
  const treatAsList =
    isListVar ||
    isListName ||
    /[,;\r\n]/.test(rawVal) ||
    rawVal.trim().startsWith('[');

  if (!treatAsList) {
    if (stripWrappingQuotes(rawVal) === deadKeyValue) {
      delete targetEnv[varName];
      return { remainingKeys: [], remainingJoined: null };
    }
    const kept = stripWrappingQuotes(rawVal);
    return {
      remainingKeys: kept ? [kept] : [],
      remainingJoined: kept || null,
    };
  }

  const remainingKeys = parseKeyListValues(rawVal, isListName).filter(
    (part) => part !== deadKeyValue
  );

  if (remainingKeys.length === 0) {
    delete targetEnv[varName];
    return { remainingKeys: [], remainingJoined: null };
  }

  const remainingJoined = remainingKeys.join(',');
  targetEnv[varName] = remainingJoined;
  return { remainingKeys, remainingJoined };
}

async function verifyKeyCreditsWithEndpoint(
  rawKey: string,
  fetchFn: typeof fetch,
  keysToScrub: readonly string[]
): Promise<CreditVerificationResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CREDIT_CHECK_TIMEOUT_MS);

  try {
    const resp = await fetchFn(`${SCRAPECREATORS_BASE_URL}${SCRAPECREATORS_CREDIT_BALANCE_PATH}`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'x-api-key': rawKey,
      },
      signal: controller.signal,
    });

    const bodyText = await resp.text().catch(() => '');
    const cleanReason = redactSecretsFromText(bodyText, keysToScrub);

    if (resp.status === 401 || resp.status === 402 || resp.status === 403) {
      return {
        checked: true,
        hasCredits: false,
        creditCount: 0,
        reason: cleanReason || `HTTP ${resp.status} (key exhausted or invalid)`,
      };
    }

    if (resp.status === 429) {
      const cooldownMs = parseRetryAfterMs(resp.headers.get('retry-after'));
      return {
        checked: true,
        hasCredits: true,
        creditCount: null,
        rateLimited: true,
        cooldownMs,
        reason: cleanReason || `HTTP 429 rate limited (${Math.round(cooldownMs / 1000)}s cooldown)`,
      };
    }

    if (resp.ok) {
      try {
        const parsed = bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : null;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const numericCandidates = [
            parsed.creditCount,
            parsed.credits_remaining,
            parsed.credits,
            parsed.remainingCredits,
            parsed.balance,
          ];
          for (const candidate of numericCandidates) {
            if (typeof candidate === 'number' && Number.isFinite(candidate)) {
              if (candidate <= 0) {
                return {
                  checked: true,
                  hasCredits: false,
                  creditCount: candidate,
                  reason: '0 remaining credits',
                };
              }
              return {
                checked: true,
                hasCredits: true,
                creditCount: candidate,
                reason: null,
              };
            }
          }

          if (parsed.success === false && isCreditOrAuthFailureBody(bodyText)) {
            return {
              checked: true,
              hasCredits: false,
              creditCount: 0,
              reason: cleanReason || 'Credits exhausted',
            };
          }
        }
      } catch {
        // Non-JSON 200: fail open
      }
      return { checked: false, hasCredits: true, creditCount: null, reason: null };
    }

    // Any 404/5xx: fail open so transient issues never falsely deactivate healthy keys
    return { checked: false, hasCredits: true, creditCount: null, reason: null };
  } catch {
    return { checked: false, hasCredits: true, creditCount: null, reason: null };
  } finally {
    clearTimeout(timer);
  }
}

export interface ScrapeCreatorsPoolSyncResult {
  syncedFromDoppler: boolean;
  addedCount: number;
  prunedCount: number;
  prunedDeadCount?: number;
  dopplerDeletedCount?: number;
  resetCount: number;
  unmatchedScrapeVarNames?: string[];
  summary: ScrapeCreatorsPoolSummary;
  error?: string | null;
}

export interface ScrapeCreatorsFetchInit extends RequestInit {
  timeoutMs?: number;
  /** When true, a client-side deadline timeout aborts the request without placing the key on cooldown. */
  skipKeyCooldownOnTimeout?: boolean;
  /** When true, a timeout fails fast without sequentially retrying across additional keys (ideal for parallel feed waves). */
  noRetryOnTimeout?: boolean;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  nowMs?: () => number;
}

export interface ScrapeCreatorsKeyPoolOptions {
  /**
   * Optional path for durable hash-only key memory JSON file.
   * Defaults to `null` (in-memory only) for isolated pools; `defaultPool` uses `.cache/scrapecreators-key-memory.json`.
   */
  memoryFilePath?: string | null;
}

export class ScrapeCreatorsKeyPool {
  private entries: InternalPoolKeyEntry[] = [];
  private roundRobinCursor = 0;
  private lastDopplerSyncAt: string | null = null;
  private lastDopplerSyncAttemptMs = 0;
  private lazyRefreshBaselineMs = 0;
  private boundEnv: Record<string, string | undefined> | null = null;
  private lastExhaustedDopplerCheckMs = 0;
  private lastFreshPullCheckMs = 0;
  private inFlightDopplerSync: Promise<ScrapeCreatorsPoolSyncResult> | null = null;
  private inFlightFreshPullPrep: Promise<ScrapeCreatorsPoolSummary> | null = null;
  private deadKeyValues = new Set<string>();
  private recentlyPrunedKeys: PrunedScrapeCreatorsKeyRecord[] = [];
  private dopplerWriteWarning: string | null = null;
  private inFlightDopplerPrunes = new Map<string, Promise<PruneDeadKeyResult>>();
  private keyMemory: ScrapeCreatorsKeyMemoryStore;
  private lastDopplerSyncDiagnostics: ScrapeCreatorsDopplerSyncDiagnostics = {
    attempted: false,
    ok: false,
    reason: null,
    lastSyncedAt: null,
    project: null,
    config: null,
  };

  constructor(
    initialEnv?: Record<string, string | undefined>,
    options?: ScrapeCreatorsKeyPoolOptions
  ) {
    this.keyMemory = new ScrapeCreatorsKeyMemoryStore(options?.memoryFilePath ?? null);
    if (initialEnv) {
      this.boundEnv = initialEnv;
      this.syncFromEnv(initialEnv);
    }
  }

  private resolveEnv(
    overrideEnv?: Record<string, string | undefined>
  ): Record<string, string | undefined> {
    return overrideEnv ?? this.boundEnv ?? (process.env as Record<string, string | undefined>);
  }

  /**
   * Waits for all background Doppler dead-key deletion/update tasks currently in flight.
   * Primarily useful for deterministic tests and graceful shutdown.
   */
  async waitForPendingPrunes(): Promise<void> {
    if (this.inFlightDopplerPrunes.size === 0) return;
    await Promise.allSettled([...this.inFlightDopplerPrunes.values()]);
  }

  private upsertPrunedKeyRecord(record: PrunedScrapeCreatorsKeyRecord): void {
    const existingIdx = this.recentlyPrunedKeys.findIndex(
      (item) => item.varName === record.varName && item.maskedKey === record.maskedKey
    );
    if (existingIdx >= 0) {
      this.recentlyPrunedKeys[existingIdx] = record;
    } else {
      this.recentlyPrunedKeys.unshift(record);
      if (this.recentlyPrunedKeys.length > MAX_RECENTLY_PRUNED_KEYS) {
        this.recentlyPrunedKeys.length = MAX_RECENTLY_PRUNED_KEYS;
      }
    }
  }

  /**
   * Automatically removes a confirmed dead ScrapeCreators API key from Doppler (single-key DELETE
   * or multi-value list UPDATE/DELETE). Strictly enforces `isAllowedScrapeCreatorsVarName`,
   * deduplicates in-flight prunes per key value, and NEVER throws on read-only tokens (401/403).
   */
  async pruneDeadKeyFromDoppler(
    target: {
      varName: string;
      key: string;
      label?: string;
      maskedKey?: string;
      isListVar?: boolean;
    },
    reason: string,
    options?: {
      env?: Record<string, string | undefined>;
      fetchImpl?: typeof fetch;
      nowMs?: number;
      remainingJoinedOverride?: string | null;
      alreadyStrippedEnv?: boolean;
    }
  ): Promise<PruneDeadKeyResult> {
    const varName = String(target.varName || '').trim();
    const rawKey = String(target.key || '').trim();
    const maskedKey = target.maskedKey || maskScrapeCreatorsKey(rawKey);
    const label = target.label || varName.toUpperCase() || 'KEY';
    const nowMs = options?.nowMs ?? Date.now();
    const prunedAt = new Date(nowMs).toISOString();
    const targetEnv = this.resolveEnv(options?.env);
    const dopplerToken = resolveDopplerToken(targetEnv);
    const safeReason =
      redactSecretsFromText(reason, [rawKey, dopplerToken]) || 'Confirmed dead/exhausted key';

    // HARD SECURITY ALLOWLIST: NEVER allow Doppler mutation on any non-ScrapeCreators var!
    if (!isAllowedScrapeCreatorsVarName(varName)) {
      const blockedNote = `Refused by security allowlist: "${varName || '(empty)'}" is not an allowed ScrapeCreators key var`;
      console.warn(
        `[ScrapeCreatorsPool] Blocked Doppler prune for non-allowlisted var "${varName || '(empty)'}"`
      );
      return {
        ok: false,
        blocked: true,
        readOnly: false,
        dopplerDeleted: false,
        dopplerNote: blockedNote,
        varName,
        maskedKey,
      };
    }

    const dedupeKey = `${varName}::${rawKey}`;
    const existingInFlight = this.inFlightDopplerPrunes.get(dedupeKey);
    if (existingInFlight) {
      return existingInFlight;
    }

    const run = (async (): Promise<PruneDeadKeyResult> => {
      if (!dopplerToken) {
        const note = 'Evicted locally (DOPPLER_TOKEN not configured)';
        this.upsertPrunedKeyRecord({
          label,
          varName,
          maskedKey,
          reason: safeReason,
          dopplerDeleted: false,
          dopplerNote: note,
          prunedAt,
        });
        return {
          ok: false,
          blocked: false,
          readOnly: false,
          dopplerDeleted: false,
          dopplerNote: note,
          varName,
          maskedKey,
        };
      }

      const fetchFn = options?.fetchImpl ?? globalThis.fetch;
      const isListVar =
        Boolean(target.isListVar) || SCRAPECREATORS_LIST_ENV_PATTERN.test(varName.toUpperCase());

      let remainingJoined: string | null = options?.remainingJoinedOverride ?? null;
      if (isListVar && !options?.alreadyStrippedEnv) {
        const stripped = stripDeadKeyFromEnvVar(targetEnv, varName, rawKey, true);
        remainingJoined = stripped.remainingJoined;
      }

      const mutationResult =
        isListVar && remainingJoined
          ? await updateDopplerSecret({
              name: varName,
              value: remainingJoined,
              env: targetEnv,
              fetchFn,
              timeoutMs: DOPPLER_SYNC_TIMEOUT_MS,
              silent: true,
            })
          : await deleteDopplerSecret({
              name: varName,
              env: targetEnv,
              fetchFn,
              timeoutMs: DOPPLER_SYNC_TIMEOUT_MS,
              silent: true,
            });

      if (mutationResult.ok) {
        this.dopplerWriteWarning = null;
        const note =
          isListVar && remainingJoined
            ? 'Stripped dead key from Doppler list'
            : mutationResult.alreadyMissing
              ? 'Already absent in Doppler'
              : 'Deleted from Doppler';
        this.upsertPrunedKeyRecord({
          label,
          varName,
          maskedKey,
          reason: safeReason,
          dopplerDeleted: true,
          dopplerNote: note,
          prunedAt,
        });
        this.keyMemory.rememberDead({
          rawKey,
          maskedKey,
          varName,
          reason: safeReason,
          dopplerDeleted: true,
          nowIso: prunedAt,
        });
        console.log(
          `[ScrapeCreatorsPool] Pruned dead key ${maskedKey} (${varName}) — ${note} (${safeReason}).`
        );
        return {
          ok: true,
          blocked: false,
          readOnly: false,
          dopplerDeleted: true,
          dopplerNote: note,
          varName,
          maskedKey,
        };
      }

      if (mutationResult.readOnly) {
        this.dopplerWriteWarning = DOPPLER_READ_ONLY_WARNING;
        this.upsertPrunedKeyRecord({
          label,
          varName,
          maskedKey,
          reason: safeReason,
          dopplerDeleted: false,
          dopplerNote: DOPPLER_READ_ONLY_WARNING,
          prunedAt,
        });
        this.keyMemory.rememberDead({
          rawKey,
          maskedKey,
          varName,
          reason: safeReason,
          dopplerDeleted: false,
          nowIso: prunedAt,
        });
        console.warn(
          `[ScrapeCreatorsPool] Evicted dead key ${maskedKey} (${varName}) from memory, but Doppler returned HTTP ${mutationResult.status}: ${DOPPLER_READ_ONLY_WARNING}.`
        );
        return {
          ok: false,
          blocked: false,
          readOnly: true,
          dopplerDeleted: false,
          dopplerNote: DOPPLER_READ_ONLY_WARNING,
          varName,
          maskedKey,
        };
      }

      const safeErr =
        redactSecretsFromText(mutationResult.error || 'Doppler prune failed', [
          rawKey,
          dopplerToken,
        ]) || 'Doppler prune failed';
      this.upsertPrunedKeyRecord({
        label,
        varName,
        maskedKey,
        reason: safeReason,
        dopplerDeleted: false,
        dopplerNote: safeErr,
        prunedAt,
      });
      this.keyMemory.rememberDead({
        rawKey,
        maskedKey,
        varName,
        reason: safeReason,
        dopplerDeleted: false,
        nowIso: prunedAt,
      });
      console.warn(
        `[ScrapeCreatorsPool] Evicted dead key ${maskedKey} (${varName}) from memory; Doppler prune failed: ${safeErr}`
      );
      return {
        ok: false,
        blocked: mutationResult.blocked,
        readOnly: false,
        dopplerDeleted: false,
        dopplerNote: safeErr,
        varName,
        maskedKey,
      };
    })();

    this.inFlightDopplerPrunes.set(dedupeKey, run);
    const cleanup = () => {
      if (this.inFlightDopplerPrunes.get(dedupeKey) === run) {
        this.inFlightDopplerPrunes.delete(dedupeKey);
      }
    };
    run.then(cleanup, cleanup);
    return run;
  }

  /**
   * Immediately evicts a confirmed dead key from the active in-memory pool, adds it to the
   * `deadKeyValues` tombstone set and permanent hash-only key memory so stale `process.env` or
   * server restarts never resurrect it, strips/removes it from `targetEnv`, records it in
   * `recentlyPrunedKeys`, and triggers background Doppler deletion.
   */
  private evictDeadKey(
    entry: InternalPoolKeyEntry,
    reason: string,
    targetEnv: Record<string, string | undefined>,
    fetchFn: typeof fetch,
    nowMs: number,
    options?: { skipDopplerPrune?: boolean }
  ): Promise<PruneDeadKeyResult> | null {
    const removedIdx = this.entries.findIndex((item) => item.key === entry.key);
    if (removedIdx >= 0) {
      this.entries.splice(removedIdx, 1);
      if (removedIdx < this.roundRobinCursor) {
        this.roundRobinCursor = Math.max(0, this.roundRobinCursor - 1);
      }
      this.roundRobinCursor =
        this.entries.length > 0 ? this.roundRobinCursor % this.entries.length : 0;
    }

    this.deadKeyValues.add(entry.key);
    const stripped = stripDeadKeyFromEnvVar(targetEnv, entry.varName, entry.key, entry.isListVar);
    const dopplerToken = resolveDopplerToken(targetEnv);
    const safeReason =
      redactSecretsFromText(reason, [entry.key, dopplerToken]) || 'Confirmed dead/exhausted key';
    const nowIso = new Date(nowMs).toISOString();

    this.keyMemory.rememberDead({
      rawKey: entry.key,
      maskedKey: entry.maskedKey,
      varName: entry.varName,
      reason: safeReason,
      dopplerDeleted: false,
      failCount: entry.failCount + 1,
      nowIso,
    });

    this.upsertPrunedKeyRecord({
      label: entry.label,
      varName: entry.varName,
      maskedKey: entry.maskedKey,
      reason: safeReason,
      dopplerDeleted: false,
      dopplerNote: dopplerToken
        ? 'Pruning in Doppler...'
        : 'Evicted locally (DOPPLER_TOKEN not configured)',
      prunedAt: nowIso,
    });

    if (options?.skipDopplerPrune) {
      return null;
    }

    return this.pruneDeadKeyFromDoppler(
      {
        varName: entry.varName,
        key: entry.key,
        label: entry.label,
        maskedKey: entry.maskedKey,
        isListVar: entry.isListVar,
      },
      safeReason,
      {
        env: targetEnv,
        fetchImpl: fetchFn,
        nowMs,
        remainingJoinedOverride: stripped.remainingJoined,
        alreadyStrippedEnv: true,
      }
    );
  }

  private recordEntryWorking(
    entry: InternalPoolKeyEntry,
    nowMs: number,
    remainingCredits?: number | null
  ): void {
    const nowIso = new Date(nowMs).toISOString();
    entry.verifiedWorking = true;
    entry.lastVerifiedWorkingAt = nowIso;
    if (typeof remainingCredits === 'number' && Number.isFinite(remainingCredits)) {
      entry.remainingCredits = Math.max(0, Math.round(remainingCredits));
    }
    this.keyMemory.rememberWorking({
      rawKey: entry.key,
      maskedKey: entry.maskedKey,
      varName: entry.varName,
      remainingCredits: entry.remainingCredits,
      successCount: entry.successCount,
      failCount: entry.failCount,
      lastUsedAt: entry.lastUsedAt,
      nowIso,
    });
  }

  syncFromEnv(
    envObj?: Record<string, string | undefined>,
    options?: { resetExhausted?: boolean; nowMs?: number }
  ): { addedCount: number; prunedCount: number; resetCount: number } {
    const resolvedEnv = this.resolveEnv(envObj);
    if (options?.resetExhausted) {
      this.deadKeyValues.clear();
      this.keyMemory.clearAllDeadStatuses();
    }

    const discovered = discoverKeysFromEnv(resolvedEnv);
    const existingByKey = new Map<string, InternalPoolKeyEntry>();
    for (const entry of this.entries) {
      existingByKey.set(entry.key, entry);
    }

    let addedCount = 0;
    let resetCount = 0;
    const discoveredLiveByKey = new Map<string, DiscoveredScrapeCreatorsKey>();
    const newlyAddedWorking: InternalPoolKeyEntry[] = [];
    const newlyAddedUnverified: InternalPoolKeyEntry[] = [];

    for (const item of discovered) {
      const persisted = this.keyMemory.getByRawKey(item.key);

      // Never allow stale process.env, restarts, or in-flight Doppler downloads to resurrect a dead key
      if (
        !options?.resetExhausted &&
        (this.deadKeyValues.has(item.key) || persisted?.state === 'dead')
      ) {
        this.deadKeyValues.add(item.key);
        stripDeadKeyFromEnvVar(resolvedEnv, item.varName, item.key, item.isListVar);
        if (persisted?.state === 'dead') {
          this.upsertPrunedKeyRecord({
            label: item.label,
            varName: item.varName,
            maskedKey: item.maskedKey,
            reason: persisted.deadReason || 'Previously confirmed dead/exhausted',
            dopplerDeleted: persisted.dopplerDeleted,
            dopplerNote: persisted.dopplerDeleted
              ? 'Deleted from Doppler'
              : 'Remembered dead across restart',
            prunedAt: persisted.deadAt || persisted.updatedAt,
          });
        }
        continue;
      }

      discoveredLiveByKey.set(item.key, item);

      if (!existingByKey.has(item.key)) {
        addedCount += 1;
        const isRememberedWorking = persisted?.state === 'working';
        const newEntry: InternalPoolKeyEntry = {
          label: item.label,
          varName: item.varName,
          isListVar: item.isListVar,
          key: item.key,
          maskedKey: item.maskedKey,
          status: 'active',
          verifiedWorking: isRememberedWorking,
          remainingCredits: isRememberedWorking ? (persisted?.remainingCredits ?? null) : null,
          lastVerifiedWorkingAt: isRememberedWorking
            ? (persisted?.lastVerifiedWorkingAt ?? null)
            : null,
          successCount: isRememberedWorking ? (persisted?.successCount ?? 0) : 0,
          failCount: isRememberedWorking ? (persisted?.failCount ?? 0) : 0,
          lastUsedAt: isRememberedWorking ? (persisted?.lastUsedAt ?? null) : null,
          exhaustedAt: null,
          cooldownUntil: null,
          lastError: null,
        };
        if (isRememberedWorking) {
          newlyAddedWorking.push(newEntry);
        } else {
          newlyAddedUnverified.push(newEntry);
        }
      }
    }

    // Preserve existing entry order (keeping remembered-working prioritization & round-robin cursor stable)
    // and append newly discovered entries with remembered-working keys prioritized ahead of unverified keys.
    const nextEntries: InternalPoolKeyEntry[] = [];
    let prunedCount = 0;

    for (const existing of this.entries) {
      const item = discoveredLiveByKey.get(existing.key);
      if (!item) {
        prunedCount += 1;
        continue;
      }
      const persisted = this.keyMemory.getByRawKey(existing.key);
      existing.label = item.label;
      existing.varName = item.varName;
      existing.isListVar = item.isListVar;
      existing.maskedKey = item.maskedKey;
      if (persisted?.state === 'working') {
        existing.verifiedWorking = true;
        existing.lastVerifiedWorkingAt =
          existing.lastVerifiedWorkingAt ?? persisted.lastVerifiedWorkingAt;
        if (existing.remainingCredits === null && persisted.remainingCredits !== null) {
          existing.remainingCredits = persisted.remainingCredits;
        }
      }
      if (options?.resetExhausted && existing.status !== 'active') {
        existing.status = 'active';
        existing.cooldownUntil = null;
        existing.exhaustedAt = null;
        existing.lastError = null;
        resetCount += 1;
      }
      nextEntries.push(existing);
    }

    nextEntries.push(...newlyAddedWorking, ...newlyAddedUnverified);

    this.entries = nextEntries;
    if (this.entries.length > 0) {
      this.roundRobinCursor = this.roundRobinCursor % this.entries.length;
    } else {
      this.roundRobinCursor = 0;
    }

    return { addedCount, prunedCount, resetCount };
  }

  private refreshExpiredCooldowns(nowMs: number): void {
    for (const entry of this.entries) {
      if (
        (entry.status === 'rate_limited' || entry.status === 'exhausted') &&
        entry.cooldownUntil !== null &&
        entry.cooldownUntil <= nowMs
      ) {
        entry.status = 'active';
        entry.cooldownUntil = null;
        entry.exhaustedAt = null;
        entry.lastError = null;
      }
    }
  }

  getSummary(
    envObj?: Record<string, string | undefined>,
    nowMs = Date.now()
  ): ScrapeCreatorsPoolSummary {
    const resolvedEnv = this.resolveEnv(envObj);
    if (envObj) {
      this.syncFromEnv(envObj, { nowMs });
    }
    this.refreshExpiredCooldowns(nowMs);

    let activeKeys = 0;
    let verifiedWorkingKeys = 0;
    let rateLimitedKeys = 0;
    let exhaustedKeys = 0;

    const keys: MaskedScrapeCreatorsKeyMetrics[] = this.entries.map((entry) => {
      if (entry.status === 'active') {
        activeKeys += 1;
        if (entry.verifiedWorking) verifiedWorkingKeys += 1;
      } else if (entry.status === 'rate_limited') {
        rateLimitedKeys += 1;
      } else {
        exhaustedKeys += 1;
      }

      return {
        label: entry.label,
        varName: entry.varName,
        maskedKey: entry.maskedKey,
        status: entry.status,
        verifiedWorking: entry.verifiedWorking,
        remainingCredits: entry.remainingCredits,
        lastVerifiedWorkingAt: entry.lastVerifiedWorkingAt,
        successCount: entry.successCount,
        failCount: entry.failCount,
        lastUsedAt: entry.lastUsedAt,
        ...(entry.exhaustedAt ? { exhaustedAt: entry.exhaustedAt } : {}),
        cooldownUntil: entry.cooldownUntil ? new Date(entry.cooldownUntil).toISOString() : null,
        lastError: entry.lastError,
      };
    });

    return {
      totalKeys: this.entries.length,
      activeKeys,
      verifiedWorkingKeys,
      rateLimitedKeys,
      exhaustedKeys,
      coolingDownKeys: rateLimitedKeys,
      skippedExhaustedKeys: exhaustedKeys,
      prunedDeadKeysCount: this.recentlyPrunedKeys.length,
      recentlyPrunedKeys: this.recentlyPrunedKeys.map((item) => ({ ...item })),
      dopplerWriteWarning: this.dopplerWriteWarning,
      lastDopplerSyncAt: this.lastDopplerSyncAt,
      matchedEnvVarNames: getMatchedScrapeCreatorsEnvVarNames(resolvedEnv),
      dopplerSync: {
        ...this.lastDopplerSyncDiagnostics,
        lastSyncedAt: this.lastDopplerSyncAt,
      },
      keys,
    };
  }

  hasAnyKey(envObj?: Record<string, string | undefined>): boolean {
    if (envObj) {
      this.syncFromEnv(envObj);
    }
    return this.entries.length > 0;
  }

  /**
   * Doppler refresh that strictly merges ONLY ScrapeCreators keys (`SCRAPECREATORS_*`, `SCRAPE_API_KEY*`, `SC_API_KEY*`)
   * into `targetEnv` and the live pool, verifies credit balance, remembers proven working keys permanently,
   * automatically evicts & deletes confirmed dead keys (0 credits / 401 / 402 / 403) from Doppler, and
   * NEVER modifies non-ScrapeCreators env vars.
   */
  async syncFromDoppler(options?: {
    force?: boolean;
    resetExhausted?: boolean;
    verifyCredits?: boolean;
    autoPruneDead?: boolean;
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
    nowMs?: number;
  }): Promise<ScrapeCreatorsPoolSyncResult> {
    const targetEnv = this.resolveEnv(options?.env);
    const nowMs = options?.nowMs ?? Date.now();
    const force = options?.force === true;
    const resetExhausted = options?.resetExhausted === true;
    const verifyCredits = options?.verifyCredits !== false;
    // NEVER auto-delete ScrapeCreators keys from Doppler by default — reserve deletion strictly
    // for explicit owner action (`pruneDeadKeys()` / explicit `autoPruneDead: true`).
    const autoPruneDead = options?.autoPruneDead === true;

    if (this.inFlightDopplerSync && !resetExhausted) {
      return this.inFlightDopplerSync;
    }

    const hasAttemptedSync = this.lastDopplerSyncAttemptMs > 0;
    if (!force && hasAttemptedSync && nowMs - this.lastDopplerSyncAttemptMs < SYNC_INTERVAL_MS) {
      const localDelta = this.syncFromEnv(targetEnv, { resetExhausted, nowMs });
      return {
        syncedFromDoppler: false,
        ...localDelta,
        summary: this.getSummary(undefined, nowMs),
      };
    }

    const runPromise = (async (): Promise<ScrapeCreatorsPoolSyncResult> => {
      this.lastDopplerSyncAttemptMs = nowMs;
      this.lazyRefreshBaselineMs = nowMs;
      if (resetExhausted) {
        this.lastExhaustedDopplerCheckMs = 0;
        this.lastFreshPullCheckMs = 0;
      }
      const dopplerToken = resolveDopplerToken(targetEnv);
      if (!dopplerToken) {
        this.lastDopplerSyncDiagnostics = {
          attempted: false,
          ok: false,
          reason: 'DOPPLER_TOKEN not configured',
          lastSyncedAt: this.lastDopplerSyncAt,
          project: this.lastDopplerSyncDiagnostics.project ?? null,
          config: this.lastDopplerSyncDiagnostics.config ?? null,
        };
        const localDelta = this.syncFromEnv(targetEnv, { resetExhausted, nowMs });
        return {
          syncedFromDoppler: false,
          ...localDelta,
          summary: this.getSummary(undefined, nowMs),
        };
      }

      const fetchFn = options?.fetchImpl ?? globalThis.fetch;

      try {
        const dopplerResult = await refreshDopplerSecrets({
          env: targetEnv,
          fetchFn,
          timeoutMs: DOPPLER_SYNC_TIMEOUT_MS,
          silent: true,
          keyFilter: isScrapeCreatorsEnvKeyName,
          overwriteExisting: true,
          pruneMissingMatchingFilter: true,
        });

        if (dopplerResult.status !== 'loaded') {
          this.lastDopplerSyncDiagnostics = {
            attempted: true,
            ok: false,
            reason: dopplerResult.error ?? 'Doppler refresh failed',
            lastSyncedAt: this.lastDopplerSyncAt,
            project: this.lastDopplerSyncDiagnostics.project ?? null,
            config: this.lastDopplerSyncDiagnostics.config ?? null,
          };
          const localDelta = this.syncFromEnv(targetEnv, { resetExhausted, nowMs });
          return {
            syncedFromDoppler: false,
            ...localDelta,
            summary: this.getSummary(undefined, nowMs),
            error: dopplerResult.error ?? null,
          };
        }

        const dopplerMatchedCount = Object.keys(dopplerResult.secrets).length;
        this.lastDopplerSyncAt = new Date(nowMs).toISOString();

        // On manual Sync Keys (resetExhausted: true), clear dead-key tombstones so keys still in
        // Doppler can be freshly re-verified via credit-balance (topped-up keys recover; 0-credit get pruned).
        if (resetExhausted) {
          this.deadKeyValues.clear();
          this.keyMemory.clearAllDeadStatuses();
        }
        // Discover added/pruned keys first WITHOUT blindly resurrecting previously exhausted keys
        const preDelta = this.syncFromEnv(targetEnv, { resetExhausted: false, nowMs });
        this.lastDopplerSyncDiagnostics = {
          attempted: true,
          ok: true,
          reason:
            dopplerMatchedCount === 0 && this.entries.length > 0
              ? '0 ScrapeCreators keys in Doppler; kept process.env keys'
              : null,
          lastSyncedAt: this.lastDopplerSyncAt,
          project: dopplerResult.dopplerProject ?? null,
          config: dopplerResult.dopplerConfig ?? null,
        };
        let resetCount = 0;
        let prunedDeadCount = 0;
        let dopplerDeletedCount = 0;

        if (this.entries.length > 0) {
          const allSecrets = [
            ...this.entries.map((e) => e.key),
            dopplerToken,
          ];

          if (verifyCredits) {
            const entriesToCheck = this.entries.filter(
              (entry) => entry.status !== 'exhausted' || resetExhausted
            );
            const results = await Promise.all(
              entriesToCheck.map(async (entry) => ({
                entry,
                creditRes: await verifyKeyCreditsWithEndpoint(entry.key, fetchFn, allSecrets),
              }))
            );

            for (const { entry, creditRes } of results) {
              if (!creditRes.hasCredits) {
                const deadReason = creditRes.reason || '0 remaining credits';
                if (autoPruneDead) {
                  prunedDeadCount += 1;
                  const prunePromise = this.evictDeadKey(
                    entry,
                    deadReason,
                    targetEnv,
                    fetchFn,
                    nowMs
                  );
                  if (prunePromise) {
                    const pruneRes = await prunePromise;
                    if (pruneRes.dopplerDeleted) {
                      dopplerDeletedCount += 1;
                    }
                  }
                } else {
                  entry.status = 'exhausted';
                  entry.exhaustedAt = entry.exhaustedAt ?? new Date(nowMs).toISOString();
                  entry.cooldownUntil = nowMs + EXHAUSTED_COOLDOWN_MS;
                  entry.lastError = deadReason;
                }
              } else if (creditRes.rateLimited) {
                entry.status = 'rate_limited';
                entry.cooldownUntil = nowMs + (creditRes.cooldownMs ?? RATE_LIMIT_DEFAULT_COOLDOWN_MS);
                entry.lastError = creditRes.reason || 'HTTP 429 rate limited';
              } else {
                if (creditRes.checked) {
                  this.recordEntryWorking(entry, nowMs, creditRes.creditCount);
                }
                if (resetExhausted && entry.status !== 'active') {
                  entry.status = 'active';
                  entry.cooldownUntil = null;
                  entry.exhaustedAt = null;
                  entry.lastError = null;
                  resetCount += 1;
                }
              }
            }
          } else if (resetExhausted) {
            for (const entry of this.entries) {
              if (entry.status !== 'active') {
                entry.status = 'active';
                entry.cooldownUntil = null;
                entry.exhaustedAt = null;
                entry.lastError = null;
                resetCount += 1;
              }
            }
          }
        }

        return {
          syncedFromDoppler: true,
          addedCount: preDelta.addedCount,
          prunedCount: preDelta.prunedCount + prunedDeadCount,
          prunedDeadCount,
          dopplerDeletedCount,
          resetCount,
          ...(dopplerResult.unmatchedScrapeVarNames?.length
            ? { unmatchedScrapeVarNames: dopplerResult.unmatchedScrapeVarNames }
            : {}),
          summary: this.getSummary(undefined, nowMs),
          error: null,
        };
      } catch (err) {
        const safeErr = redactSecretsFromText(
          err instanceof Error ? err.message : 'Doppler sync request failed.',
          [dopplerToken]
        );
        this.lastDopplerSyncDiagnostics = {
          attempted: true,
          ok: false,
          reason: safeErr,
          lastSyncedAt: this.lastDopplerSyncAt,
          project: this.lastDopplerSyncDiagnostics.project ?? null,
          config: this.lastDopplerSyncDiagnostics.config ?? null,
        };
        const localDelta = this.syncFromEnv(targetEnv, { resetExhausted, nowMs });
        return {
          syncedFromDoppler: false,
          ...localDelta,
          summary: this.getSummary(undefined, nowMs),
          error: safeErr,
        };
      }
    })();

    this.inFlightDopplerSync = runPromise;
    const cleanup = () => {
      if (this.inFlightDopplerSync === runPromise) {
        this.inFlightDopplerSync = null;
      }
    };
    runPromise.then(cleanup, cleanup);

    return runPromise;
  }

  /**
   * Actively probes EVERY key in the pool (including previously exhausted/rate-limited keys)
   * after refreshing from Doppler/env so topped-up or replaced keys recover immediately.
   * When `pruneDead: true`, confirmed dead keys (401/402/403 or 0 credits) are evicted and deleted in Doppler.
   */
  async checkAllKeys(options?: {
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
    nowMs?: number;
    pruneDead?: boolean;
  }): Promise<ScrapeCreatorsPoolSyncResult> {
    const targetEnv = this.resolveEnv(options?.env);
    const fetchFn = options?.fetchImpl ?? globalThis.fetch;
    const nowMs = options?.nowMs ?? Date.now();
    const pruneDead = options?.pruneDead === true;

    let syncedFromDoppler = false;
    let addedCount = 0;
    let prunedCount = 0;
    let prunedDeadCount = 0;
    let dopplerDeletedCount = 0;
    let syncError: string | null = null;

    // Clear in-memory & persisted dead tombstones on explicit manual check/prune so keys still present
    // in Doppler are freshly re-verified (topped-up keys recover; still-dead keys get pruned/marked accurately).
    this.deadKeyValues.clear();
    this.keyMemory.clearAllDeadStatuses();

    const dopplerToken = resolveDopplerToken(targetEnv);
    if (dopplerToken) {
      const syncRes = await this.syncFromDoppler({
        force: true,
        resetExhausted: false,
        verifyCredits: false,
        env: targetEnv,
        fetchImpl: fetchFn,
        nowMs,
      });
      syncedFromDoppler = syncRes.syncedFromDoppler;
      addedCount = syncRes.addedCount;
      prunedCount = syncRes.prunedCount;
      syncError = syncRes.error ?? null;
    } else {
      const delta = this.syncFromEnv(targetEnv, { resetExhausted: false, nowMs });
      addedCount = delta.addedCount;
      prunedCount = delta.prunedCount;
    }

    let resetCount = 0;
    if (this.entries.length > 0) {
      const allSecrets = [
        ...this.entries.map((e) => e.key),
        dopplerToken,
      ];
      const snapshotEntries = [...this.entries];
      const probeResults = await Promise.all(
        snapshotEntries.map(async (entry) => ({
          entry,
          creditRes: await verifyKeyCreditsWithEndpoint(entry.key, fetchFn, allSecrets),
        }))
      );

      for (const { entry, creditRes } of probeResults) {
        if (!creditRes.hasCredits) {
          if (pruneDead) {
            prunedDeadCount += 1;
            const prunePromise = this.evictDeadKey(
              entry,
              creditRes.reason || '0 remaining credits',
              targetEnv,
              fetchFn,
              nowMs
            );
            if (prunePromise) {
              const pruneRes = await prunePromise;
              if (pruneRes.dopplerDeleted) {
                dopplerDeletedCount += 1;
              }
            }
          } else {
            entry.status = 'exhausted';
            entry.exhaustedAt = entry.exhaustedAt ?? new Date(nowMs).toISOString();
            entry.cooldownUntil = nowMs + EXHAUSTED_COOLDOWN_MS;
            entry.lastError = creditRes.reason || '0 remaining credits';
          }
        } else if (creditRes.rateLimited) {
          entry.status = 'rate_limited';
          entry.cooldownUntil = nowMs + (creditRes.cooldownMs ?? RATE_LIMIT_DEFAULT_COOLDOWN_MS);
          entry.lastError = creditRes.reason || 'HTTP 429 rate limited';
        } else {
          if (entry.status !== 'active') {
            resetCount += 1;
          }
          entry.status = 'active';
          entry.cooldownUntil = null;
          entry.exhaustedAt = null;
          entry.lastError = null;
          if (creditRes.checked) {
            this.recordEntryWorking(entry, nowMs, creditRes.creditCount);
          }
        }
      }
    }

    return {
      syncedFromDoppler,
      addedCount,
      prunedCount: prunedCount + prunedDeadCount,
      prunedDeadCount,
      dopplerDeletedCount,
      resetCount,
      summary: this.getSummary(undefined, nowMs),
      error: syncError,
    };
  }

  /**
   * Probes every ScrapeCreators key in Doppler/env and immediately evicts + deletes all confirmed
   * dead keys (0 credits, 401/402/403) from memory and Doppler.
   */
  async pruneDeadKeys(options?: {
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
    nowMs?: number;
  }): Promise<ScrapeCreatorsPoolSyncResult> {
    return this.checkAllKeys({
      ...options,
      pruneDead: true,
    });
  }

  /**
   * Ensures Doppler has been synced on boot or when stale (15-min TTL), joining any
   * in-flight sync so status endpoints and callers never see a stale `1 of 1` pool.
   */
  async ensureSynced(options?: {
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
    nowMs?: number;
    verifyCredits?: boolean;
  }): Promise<ScrapeCreatorsPoolSummary> {
    const targetEnv = this.resolveEnv(options?.env);
    const nowMs = options?.nowMs ?? Date.now();
    this.syncFromEnv(targetEnv, { nowMs });

    if (this.inFlightDopplerSync) {
      await this.inFlightDopplerSync;
      return this.getSummary(undefined, nowMs);
    }

    const dopplerToken = resolveDopplerToken(targetEnv);
    if (!dopplerToken) {
      return this.getSummary(undefined, nowMs);
    }

    const neverSynced = this.lastDopplerSyncAt === null;
    const retryWindowElapsed =
      this.lastDopplerSyncAttemptMs === 0 ||
      nowMs - this.lastDopplerSyncAttemptMs >= EXHAUSTED_DOPPLER_THROTTLE_MS;
    const ttlExpired =
      this.lastDopplerSyncAttemptMs > 0 &&
      nowMs - this.lastDopplerSyncAttemptMs >= SYNC_INTERVAL_MS;

    if ((neverSynced && retryWindowElapsed) || ttlExpired) {
      await this.syncFromDoppler({
        force: neverSynced,
        verifyCredits: options?.verifyCredits,
        env: targetEnv,
        fetchImpl: options?.fetchImpl,
        nowMs,
      });
    }

    return this.getSummary(undefined, nowMs);
  }

  /**
   * Used by VideoRadar "Try Fresh Pull" to re-sync Doppler (respecting debounce and single-flight
   * in-flight deduplication) and probe exhausted keys if 0 active keys remain, so newly added or
   * topped-up keys become usable immediately before retrying the pull.
   */
  async prepareForFreshPull(options?: {
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
    nowMs?: number;
  }): Promise<ScrapeCreatorsPoolSummary> {
    if (this.inFlightFreshPullPrep) {
      return this.inFlightFreshPullPrep;
    }

    const run = (async (): Promise<ScrapeCreatorsPoolSummary> => {
      const targetEnv = this.resolveEnv(options?.env);
      const fetchFn = options?.fetchImpl ?? globalThis.fetch;
      const nowMs = options?.nowMs ?? Date.now();

      this.syncFromEnv(targetEnv, { nowMs });
      this.refreshExpiredCooldowns(nowMs);

      // Manual "Try Fresh Pull" should immediately lift temporary rate-limit/timeout cooldowns
      // on non-exhausted keys so the user is never stuck waiting 60s after a transient blip.
      for (const entry of this.entries) {
        if (entry.status === 'rate_limited') {
          entry.status = 'active';
          entry.cooldownUntil = null;
          entry.lastError = null;
        }
      }

      const dopplerToken = resolveDopplerToken(targetEnv);
      const canRunFreshSync =
        this.lastFreshPullCheckMs === 0 ||
        nowMs - this.lastFreshPullCheckMs >= EXHAUSTED_DOPPLER_THROTTLE_MS;

      const summaryBeforeDoppler = this.getSummary(undefined, nowMs);
      if (dopplerToken) {
        if (summaryBeforeDoppler.activeKeys > 0) {
          // Healthy keys are already ready — refresh Doppler non-blockingly in the background
          // so Try Fresh Pull starts scraping immediately with 0ms Doppler stall.
          if (!this.inFlightDopplerSync && canRunFreshSync) {
            this.lastFreshPullCheckMs = nowMs;
            this.lastExhaustedDopplerCheckMs = nowMs;
            void this.syncFromDoppler({
              force: true,
              resetExhausted: false,
              verifyCredits: false,
              env: targetEnv,
              fetchImpl: fetchFn,
              nowMs,
            }).catch(() => undefined);
          }
        } else if (this.inFlightDopplerSync) {
          await this.inFlightDopplerSync;
        } else if (canRunFreshSync) {
          this.lastFreshPullCheckMs = nowMs;
          this.lastExhaustedDopplerCheckMs = nowMs;
          // When 0 active keys remain, clear dead tombstones ONLY for this verified probe pass
          // so a key topped-up in-place (on a read-only token) can recover if credit balance > 0,
          // while keys with 0 credits stay pruned/dead.
          this.deadKeyValues.clear();
          this.keyMemory.clearAllDeadStatuses();
          await this.syncFromDoppler({
            force: true,
            resetExhausted: false,
            verifyCredits: true,
            autoPruneDead: false,
            env: targetEnv,
            fetchImpl: fetchFn,
            nowMs,
          });
        }
      }

      // If 0 active keys remain and some keys were previously exhausted, probe exhausted keys (debounced)
      // so refilled keys recover on Try Fresh Pull without falsely reporting all keys exhausted.
      const summaryAfterSync = this.getSummary(undefined, nowMs);
      if (
        summaryAfterSync.activeKeys === 0 &&
        summaryAfterSync.exhaustedKeys > 0 &&
        canRunFreshSync
      ) {
        this.lastFreshPullCheckMs = nowMs;
        const allSecrets = [
          ...this.entries.map((e) => e.key),
          dopplerToken,
        ];
        const exhaustedEntries = this.entries.filter((e) => e.status === 'exhausted');
        const probeResults = await Promise.all(
          exhaustedEntries.map(async (entry) => ({
            entry,
            creditRes: await verifyKeyCreditsWithEndpoint(entry.key, fetchFn, allSecrets),
          }))
        );
        for (const { entry, creditRes } of probeResults) {
          if (!creditRes.hasCredits) {
            entry.status = 'exhausted';
            entry.exhaustedAt = entry.exhaustedAt ?? new Date(nowMs).toISOString();
            entry.cooldownUntil = nowMs + EXHAUSTED_COOLDOWN_MS;
            entry.lastError = creditRes.reason || '0 remaining credits';
          } else if (creditRes.rateLimited) {
            entry.status = 'rate_limited';
            entry.cooldownUntil = nowMs + (creditRes.cooldownMs ?? RATE_LIMIT_DEFAULT_COOLDOWN_MS);
            entry.lastError = creditRes.reason || 'HTTP 429 rate limited';
          } else {
            entry.status = 'active';
            entry.cooldownUntil = null;
            entry.exhaustedAt = null;
            entry.lastError = null;
            if (creditRes.checked) {
              this.recordEntryWorking(entry, nowMs, creditRes.creditCount);
            }
          }
        }
      }

      return this.getSummary(undefined, nowMs);
    })();

    this.inFlightFreshPullPrep = run;
    const clear = () => {
      if (this.inFlightFreshPullPrep === run) {
        this.inFlightFreshPullPrep = null;
      }
    };
    run.then(clear, clear);
    return run;
  }

  private pickNextHealthyKey(
    nowMs: number,
    excludedKeys: Set<string>
  ): InternalPoolKeyEntry | null {
    this.refreshExpiredCooldowns(nowMs);
    const total = this.entries.length;
    if (total === 0) return null;

    for (let offset = 0; offset < total; offset++) {
      const idx = (this.roundRobinCursor + offset) % total;
      const candidate = this.entries[idx];
      if (!candidate || excludedKeys.has(candidate.key)) continue;
      if (candidate.status === 'active') {
        this.roundRobinCursor = (idx + 1) % total;
        return candidate;
      }
    }
    return null;
  }

  async fetch(urlOrPath: string, init?: ScrapeCreatorsFetchInit): Promise<Response> {
    const targetEnv = this.resolveEnv(init?.env);
    const fetchFn = init?.fetchImpl ?? globalThis.fetch;
    const getNowMs = init?.nowMs ?? Date.now;
    const nowMs = getNowMs();

    this.syncFromEnv(targetEnv, { nowMs });

    const dopplerToken = resolveDopplerToken(targetEnv);

    // Background lazy 5-minute Doppler refresh when keys are already present (never blocks hot path).
    // Track lazyRefreshBaselineMs separately from lastDopplerSyncAttemptMs so ensureSynced() still runs
    // its first sync cleanly instead of thinking a Doppler sync was already attempted.
    if (this.entries.length > 0 && dopplerToken) {
      if (this.lazyRefreshBaselineMs === 0) {
        this.lazyRefreshBaselineMs = nowMs;
      } else if (nowMs - this.lazyRefreshBaselineMs >= SYNC_INTERVAL_MS) {
        this.lazyRefreshBaselineMs = nowMs;
        void this.syncFromDoppler({
          force: false,
          env: targetEnv,
          fetchImpl: fetchFn,
          nowMs,
        });
      }
    }

    let triggeredExhaustedDopplerCheck = false;

    if (this.entries.length === 0) {
      if (dopplerToken) {
        if (this.inFlightDopplerSync) {
          triggeredExhaustedDopplerCheck = true;
          await this.inFlightDopplerSync;
        } else if (
          this.lastExhaustedDopplerCheckMs === 0 ||
          nowMs - this.lastExhaustedDopplerCheckMs >= EXHAUSTED_DOPPLER_THROTTLE_MS
        ) {
          triggeredExhaustedDopplerCheck = true;
          this.lastExhaustedDopplerCheckMs = nowMs;
          await this.syncFromDoppler({
            force: true,
            resetExhausted: false,
            verifyCredits: false,
            env: targetEnv,
            fetchImpl: fetchFn,
            nowMs,
          });
        }
      }
      if (this.entries.length === 0) {
        if (this.deadKeyValues.size > 0) {
          throw new AllScrapeCreatorsKeysExhaustedError();
        }
        throw new ScrapeCreatorsNotConfiguredError();
      }
    }

    const fullUrl = /^https?:\/\//i.test(urlOrPath)
      ? urlOrPath
      : `${SCRAPECREATORS_BASE_URL}${urlOrPath.startsWith('/') ? '' : '/'}${urlOrPath}`;

    const triedKeys = new Set<string>();
    let lastTransientResponse: Response | null = null;
    let lastTransientError: unknown = null;

    const cancelStaleTransientResponse = async () => {
      if (lastTransientResponse) {
        await lastTransientResponse.body?.cancel().catch(() => undefined);
        lastTransientResponse = null;
      }
    };

    const allSecretsForRedaction = () => [
      ...this.entries.map((e) => e.key),
      dopplerToken,
    ];

    const TRANSIENT_BACKOFF_DELAYS_MS = [200, 500];
    let transientRetryCount = 0;
    const sleepBackoff = async (ms: number): Promise<void> => {
      // Skip real wall-clock sleep when caller injects a deterministic mock clock
      if (init?.nowMs) return;
      await new Promise<void>((resolve) => setTimeout(resolve, ms));
    };

    while (true) {
      const currentNow = getNowMs();
      let candidate = this.pickNextHealthyKey(currentNow, triedKeys);

      if (!candidate) {
        // Auto-sync when pool runs dry: join any active single-flight Doppler sync or trigger ONE
        // debounced sync (max once per 45s) so newly added keys work on the SAME caller request!
        if (!triggeredExhaustedDopplerCheck && dopplerToken) {
          if (this.inFlightDopplerSync) {
            triggeredExhaustedDopplerCheck = true;
            await this.inFlightDopplerSync;
            candidate = this.pickNextHealthyKey(getNowMs(), triedKeys);
          } else if (
            this.lastExhaustedDopplerCheckMs === 0 ||
            currentNow - this.lastExhaustedDopplerCheckMs >= EXHAUSTED_DOPPLER_THROTTLE_MS
          ) {
            triggeredExhaustedDopplerCheck = true;
            this.lastExhaustedDopplerCheckMs = currentNow;
            await this.syncFromDoppler({
              force: true,
              resetExhausted: false,
              verifyCredits: false,
              env: targetEnv,
              fetchImpl: fetchFn,
              nowMs: currentNow,
            });
            candidate = this.pickNextHealthyKey(getNowMs(), triedKeys);
          }
        }
      }

      if (!candidate) {
        // Retry transient 5xx / timeout / network errors with short backoff before giving up
        // (NEVER mark exhausted or delete keys on transient errors).
        const hasTransientFailure = Boolean(lastTransientResponse || lastTransientError);
        const canRetryTransient =
          hasTransientFailure &&
          !init?.nowMs &&
          transientRetryCount < TRANSIENT_BACKOFF_DELAYS_MS.length &&
          !init?.signal?.aborted &&
          !(lastTransientError && (lastTransientError as { name?: string }).name === 'TimeoutError' && init?.noRetryOnTimeout);
        if (canRetryTransient) {
          const retryableKey = this.entries.find((e) => e.status !== 'exhausted');
          if (retryableKey) {
            const delayMs = TRANSIENT_BACKOFF_DELAYS_MS[transientRetryCount] ?? 500;
            transientRetryCount += 1;
            await sleepBackoff(delayMs);
            if (!init?.signal?.aborted) {
              retryableKey.status = 'active';
              retryableKey.cooldownUntil = null;
              triedKeys.delete(retryableKey.key);
              continue;
            }
          }
        }
        if (lastTransientResponse) {
          return lastTransientResponse;
        }
        if (lastTransientError) {
          throw lastTransientError;
        }
        if (this.entries.length === 0 && triedKeys.size === 0 && this.deadKeyValues.size === 0) {
          throw new ScrapeCreatorsNotConfiguredError();
        }
        const rateLimitedCount = this.entries.filter((e) => e.status === 'rate_limited').length;
        if (rateLimitedCount > 0) {
          throw new AllScrapeCreatorsKeysRateLimitedError();
        }
        throw new AllScrapeCreatorsKeysExhaustedError();
      }

      triedKeys.add(candidate.key);
      candidate.lastUsedAt = new Date(getNowMs()).toISOString();

      const headers = new Headers(init?.headers);
      if (!headers.has('Accept')) {
        headers.set('Accept', 'application/json');
      }
      headers.set('x-api-key', candidate.key);

      // Combine caller AbortSignal with client timeout (>= 35s default so ScrapeCreators requests are not cut off early)
      const callerSignal = init?.signal ?? undefined;
      const timeoutMs =
        typeof init?.timeoutMs === 'number' && Number.isFinite(init.timeoutMs) && init.timeoutMs > 0
          ? Math.max(100, Math.round(init.timeoutMs))
          : DEFAULT_SCRAPECREATORS_TIMEOUT_MS;

      const attemptController = new AbortController();
      let attemptTimer: ReturnType<typeof setTimeout> | null = null;
      let timedOut = false;

      const onCallerAbort = () => attemptController.abort(callerSignal?.reason);
      if (callerSignal) {
        if (callerSignal.aborted) {
          attemptController.abort(callerSignal.reason);
        } else {
          callerSignal.addEventListener('abort', onCallerAbort, { once: true });
        }
      }
      if (timeoutMs > 0) {
        attemptTimer = setTimeout(() => {
          timedOut = true;
          attemptController.abort();
        }, timeoutMs);
      }

      let response: Response;
      try {
        const {
          timeoutMs: _omitTimeout,
          skipKeyCooldownOnTimeout: _omitSkipCooldown,
          noRetryOnTimeout: _omitNoRetryOnTimeout,
          env: _omitEnv,
          fetchImpl: _omitFetch,
          nowMs: _omitNow,
          headers: _omitHeaders,
          signal: _omitSignal,
          ...restInit
        } = init ?? {};

        response = await fetchFn(fullUrl, {
          ...restInit,
          method: restInit.method ?? 'GET',
          headers,
          signal: attemptController.signal,
        });
        recordScrapeCreatorsCallInActiveContext(1);
      } catch (networkErr) {
        if (attemptTimer) clearTimeout(attemptTimer);
        if (callerSignal) callerSignal.removeEventListener('abort', onCallerAbort);

        // If caller explicitly aborted, respect caller signal immediately without burning another key
        if (callerSignal?.aborted) {
          await cancelStaleTransientResponse();
          throw networkErr;
        }

        const safeErr = timedOut
          ? Object.assign(new Error(`ScrapeCreators request timed out after ${timeoutMs}ms`), {
              name: 'TimeoutError',
            })
          : networkErr;

        const failNow = getNowMs();
        const hasAnotherHealthyKey = this.entries.some(
          (entry) =>
            entry.key !== candidate.key &&
            !triedKeys.has(entry.key) &&
            entry.status === 'active'
        );
        const isTightCallerDeadline =
          timedOut &&
          (Boolean(init?.skipKeyCooldownOnTimeout) ||
            Boolean(init?.noRetryOnTimeout) ||
            timeoutMs < DEFAULT_SCRAPECREATORS_TIMEOUT_MS);

        // A tight caller-imposed deadline abort (e.g. feed wave or search soft deadline) is NOT a broken or
        // rate-limited API key. Fail fast without sequential multi-key timeout cascades so sibling wave queries
        // return immediately and healthy keys remain active.
        if (
          isTightCallerDeadline &&
          (Boolean(init?.skipKeyCooldownOnTimeout) ||
            Boolean(init?.noRetryOnTimeout) ||
            !hasAnotherHealthyKey)
        ) {
          await cancelStaleTransientResponse();
          throw safeErr;
        }

        // Transient network/timeout error: NEVER mark key exhausted; set a short cooldown
        // and immediately fail over to the next healthy key in the SAME request.
        candidate.failCount += 1;
        candidate.status = 'rate_limited';
        candidate.cooldownUntil =
          failNow + (hasAnotherHealthyKey ? TRANSIENT_FAILURE_COOLDOWN_MS : SINGLE_KEY_5XX_COOLDOWN_MS);
        candidate.lastError = redactSecretsFromText(
          safeErr instanceof Error ? safeErr.message : String(safeErr || 'Network error'),
          allSecretsForRedaction()
        );
        lastTransientError = safeErr;
        continue;
      } finally {
        if (attemptTimer) clearTimeout(attemptTimer);
        if (callerSignal) callerSignal.removeEventListener('abort', onCallerAbort);
      }

      // 1. Success! (Also guard against HTTP 200 JSON responses with explicit `{ success: false, error/message: "credit/quota..." }`)
      if (response.ok) {
        const contentType = (response.headers.get('content-type') || '').toLowerCase();
        const contentLengthHeader = Number(response.headers.get('content-length') || '0');
        const couldBeSmallErrorEnvelope =
          !Number.isFinite(contentLengthHeader) ||
          contentLengthHeader <= 0 ||
          contentLengthHeader <= 4_096;
        if (contentType.includes('json') && couldBeSmallErrorEnvelope) {
          const okBodyPreview = await response
            .clone()
            .text()
            .catch(() => '');
          let explicitCreditError: string | null = null;
          // Fast substring/regex guard: skip JSON.parse on 99.9% of healthy payloads
          if (
            okBodyPreview &&
            okBodyPreview.length <= 4_096 &&
            /(?:"success"\s*:\s*false|"error"\s*:)/i.test(okBodyPreview) &&
            isCreditOrAuthFailureBody(okBodyPreview)
          ) {
            try {
              const parsed = JSON.parse(okBodyPreview) as Record<string, unknown>;
              if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                const hasDataPayload = Boolean(
                  parsed.data || parsed.items || parsed.reels || parsed.posts || parsed.aweme_detail || parsed.shortcode_media
                );
                const errMsg =
                  typeof parsed.error === 'string'
                    ? parsed.error
                    : typeof parsed.message === 'string'
                      ? parsed.message
                      : '';
                if (
                  (parsed.success === false || (!hasDataPayload && Boolean(parsed.error))) &&
                  errMsg &&
                  isCreditOrAuthFailureBody(errMsg)
                ) {
                  explicitCreditError = redactSecretsFromText(errMsg, allSecretsForRedaction());
                }
              }
            } catch {
              // Non-JSON or malformed body; treat as normal response
            }
          }
          if (explicitCreditError) {
            const failNow = getNowMs();
            candidate.failCount += 1;
            candidate.status = 'exhausted';
            candidate.exhaustedAt = candidate.exhaustedAt ?? new Date(failNow).toISOString();
            candidate.cooldownUntil = failNow + EXHAUSTED_COOLDOWN_MS;
            candidate.remainingCredits = 0;
            candidate.lastError = explicitCreditError;
            await response.body?.cancel().catch(() => undefined);
            continue;
          }
        }
        await cancelStaleTransientResponse();
        candidate.successCount += 1;
        candidate.status = 'active';
        candidate.cooldownUntil = null;
        candidate.exhaustedAt = null;
        candidate.lastError = null;
        this.recordEntryWorking(candidate, getNowMs());
        return response;
      }

      const status = response.status;

      // 2. Real 404 (deleted Reel / unknown handle): return immediately without marking key dead or wasting another key!
      if (status === 404) {
        await cancelStaleTransientResponse();
        return response;
      }

      // Peek body safely via clone so unread response body stays intact if returned to caller
      const bodyPreview = await response
        .clone()
        .text()
        .catch(() => '');
      const cleanPreview = redactSecretsFromText(bodyPreview, allSecretsForRedaction());

      // 3. CONFIRMED DEAD / EXHAUSTED KEY (HTTP 402, 401/403 invalid/revoked/exhausted key, or ANY 4xx
      //    whose body explicitly states out/insufficient/exhausted credits, invalid key, or suspended account):
      //    Mark exhausted in memory and rotate immediately to the next untried key.
      //    NEVER auto-delete keys from Doppler during runtime requests (reserve Doppler deletion
      //    strictly for explicit owner action via `POST /api/system/scrapecreators/prune-dead-keys`).
      if (isPermanentDeadKeyResponse(status, bodyPreview)) {
        const failNow = getNowMs();
        candidate.failCount += 1;
        const deadReason = cleanPreview || `HTTP ${status} (key exhausted or invalid)`;
        candidate.status = 'exhausted';
        candidate.exhaustedAt = candidate.exhaustedAt ?? new Date(failNow).toISOString();
        candidate.cooldownUntil = failNow + EXHAUSTED_COOLDOWN_MS;
        candidate.remainingCredits = 0;
        candidate.lastError = deadReason;
        await response.body?.cancel().catch(() => undefined);
        continue;
      }

      // 4. Temporary Rate Limit (HTTP 429 WITHOUT permanent credit-exhaustion text):
      //    Put ONLY this key on cooldown (respect Retry-After or 15m default) and rotate immediately.
      //    NEVER mark dead and NEVER delete from Doppler!
      if (status === 429) {
        const failNow = getNowMs();
        const cooldownMs = parseRetryAfterMs(response.headers.get('retry-after'), failNow);
        candidate.failCount += 1;
        candidate.status = 'rate_limited';
        candidate.cooldownUntil = failNow + cooldownMs;
        candidate.lastError = cleanPreview || `HTTP 429 rate limited (${Math.round(cooldownMs / 1000)}s cooldown)`;
        await response.body?.cancel().catch(() => undefined);
        continue;
      }

      // 5. Real 400 Bad Request (non-key validation error): return immediately without marking key dead or wasting another key
      if (status === 400) {
        await cancelStaleTransientResponse();
        return response;
      }

      // 6. Transient Upstream 5xx (500/502/503/504): NEVER mark key exhausted; put key on short cooldown
      // (respecting Retry-After, or 10s multi-key failover / 2s single-key micro-backoff) and immediately
      // fail over to the next healthy key in the SAME request.
      if (status >= 500) {
        const failNow = getNowMs();
        const retryAfterHeader = response.headers.get('retry-after');
        const hasAnotherHealthyKey = this.entries.some(
          (entry) =>
            entry.key !== candidate.key &&
            !triedKeys.has(entry.key) &&
            entry.status === 'active'
        );
        const cooldownMs = retryAfterHeader
          ? parseRetryAfterMs(retryAfterHeader, failNow)
          : hasAnotherHealthyKey
            ? TRANSIENT_FAILURE_COOLDOWN_MS
            : SINGLE_KEY_5XX_COOLDOWN_MS;
        candidate.failCount += 1;
        candidate.status = 'rate_limited';
        candidate.cooldownUntil = failNow + cooldownMs;
        candidate.lastError = cleanPreview || `Upstream HTTP ${status} (${Math.round(cooldownMs / 1000)}s cooldown)`;
        await cancelStaleTransientResponse();
        lastTransientResponse = response;
        continue;
      }

      // Any other 4xx status: return as-is without burning another key
      await cancelStaleTransientResponse();
      return response;
    }
  }
}

const defaultPool = new ScrapeCreatorsKeyPool(undefined, {
  memoryFilePath: resolveDefaultKeyMemoryFilePath(),
});

export function getScrapeCreatorsKeyPool(): ScrapeCreatorsKeyPool {
  defaultPool.syncFromEnv(process.env as Record<string, string | undefined>);
  return defaultPool;
}

export function resetScrapeCreatorsPoolForTests(): void {
  Object.assign(defaultPool, new ScrapeCreatorsKeyPool(undefined, { memoryFilePath: null }));
}

export function hasAnyScrapeCreatorsKey(
  envObj: Record<string, string | undefined> = process.env
): boolean {
  if (envObj === process.env) {
    return defaultPool.hasAnyKey(envObj);
  }
  return discoverKeysFromEnv(envObj).length > 0;
}

export function getScrapeCreatorsPoolSummary(
  envObj: Record<string, string | undefined> = process.env
): ScrapeCreatorsPoolSummary {
  if (envObj === process.env) {
    return defaultPool.getSummary(envObj);
  }
  const isolated = new ScrapeCreatorsKeyPool(envObj);
  return isolated.getSummary(undefined);
}

export async function syncScrapeCreatorsKeysFromDoppler(options?: {
  force?: boolean;
  resetExhausted?: boolean;
  verifyCredits?: boolean;
  autoPruneDead?: boolean;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  nowMs?: number;
}): Promise<ScrapeCreatorsPoolSyncResult> {
  if (options?.env && options.env !== process.env) {
    const isolated = new ScrapeCreatorsKeyPool(options.env);
    return isolated.syncFromDoppler(options);
  }
  return defaultPool.syncFromDoppler(options);
}

export async function checkAllScrapeCreatorsKeys(options?: {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  nowMs?: number;
  pruneDead?: boolean;
}): Promise<ScrapeCreatorsPoolSyncResult> {
  if (options?.env && options.env !== process.env) {
    const isolated = new ScrapeCreatorsKeyPool(options.env);
    return isolated.checkAllKeys(options);
  }
  return defaultPool.checkAllKeys(options);
}

export async function pruneDeadScrapeCreatorsKeys(options?: {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  nowMs?: number;
}): Promise<ScrapeCreatorsPoolSyncResult> {
  if (options?.env && options.env !== process.env) {
    const isolated = new ScrapeCreatorsKeyPool(options.env);
    return isolated.pruneDeadKeys(options);
  }
  return defaultPool.pruneDeadKeys(options);
}

export async function pruneDeadKeyFromDoppler(
  target: {
    varName: string;
    key: string;
    label?: string;
    maskedKey?: string;
    isListVar?: boolean;
  },
  reason: string,
  options?: {
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
    nowMs?: number;
  }
): Promise<PruneDeadKeyResult> {
  if (options?.env && options.env !== process.env) {
    const isolated = new ScrapeCreatorsKeyPool(options.env);
    return isolated.pruneDeadKeyFromDoppler(target, reason, options);
  }
  return defaultPool.pruneDeadKeyFromDoppler(target, reason, options);
}

export async function ensureScrapeCreatorsPoolSynced(options?: {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  nowMs?: number;
  verifyCredits?: boolean;
}): Promise<ScrapeCreatorsPoolSummary> {
  if (options?.env && options.env !== process.env) {
    const isolated = new ScrapeCreatorsKeyPool(options.env);
    return isolated.ensureSynced(options);
  }
  return defaultPool.ensureSynced(options);
}

export async function prepareScrapeCreatorsPoolForFreshPull(options?: {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  nowMs?: number;
}): Promise<ScrapeCreatorsPoolSummary> {
  if (options?.env && options.env !== process.env) {
    const isolated = new ScrapeCreatorsKeyPool(options.env);
    return isolated.prepareForFreshPull(options);
  }
  return defaultPool.prepareForFreshPull(options);
}

let backgroundDopplerSyncTimer: ReturnType<typeof setInterval> | null = null;

/**
 * Starts the hands-off 5-minute background read-only Doppler sync timer (`.unref()` so it
 * never blocks graceful process shutdown). Existing dead/exhausted keys stay auto-skipped
 * while brand-new keys added in Doppler activate automatically.
 */
export function startScrapeCreatorsBackgroundSync(intervalMs = SYNC_INTERVAL_MS): void {
  if (backgroundDopplerSyncTimer) return;
  const safeInterval = Math.max(10_000, Math.round(intervalMs));
  backgroundDopplerSyncTimer = setInterval(() => {
    if (!resolveDopplerToken(process.env as Record<string, string | undefined>)) {
      defaultPool.syncFromEnv(process.env as Record<string, string | undefined>);
      return;
    }
    void defaultPool
      .syncFromDoppler({
        force: true,
        resetExhausted: false,
        verifyCredits: true,
        autoPruneDead: false,
      })
      .catch(() => undefined);
  }, safeInterval);
  backgroundDopplerSyncTimer.unref?.();
}

export function stopScrapeCreatorsBackgroundSync(): void {
  if (backgroundDopplerSyncTimer) {
    clearInterval(backgroundDopplerSyncTimer);
    backgroundDopplerSyncTimer = null;
  }
}

export function initScrapeCreatorsPoolOnBoot(): Promise<ScrapeCreatorsPoolSyncResult> {
  defaultPool.syncFromEnv(process.env as Record<string, string | undefined>);
  startScrapeCreatorsBackgroundSync();
  return defaultPool
    .syncFromDoppler({
      force: true,
      resetExhausted: false,
      verifyCredits: true,
      autoPruneDead: false,
    })
    .then((res) => {
      const dopplerScope =
        res.summary.dopplerSync.project && res.summary.dopplerSync.config
          ? ` [Doppler ${res.summary.dopplerSync.project}/${res.summary.dopplerSync.config}]`
          : '';
      const prunedNote =
        (res.prunedDeadCount ?? 0) > 0
          ? `, auto-pruned ${res.prunedDeadCount} dead (${res.dopplerDeletedCount ?? 0} deleted in Doppler)`
          : '';
      console.log(
        `[ScrapeCreatorsPool] Boot sync complete${dopplerScope}: ${res.summary.activeKeys}/${res.summary.totalKeys} keys active` +
          ` (${res.summary.verifiedWorkingKeys} verified working${prunedNote}` +
          (res.summary.exhaustedKeys > 0 ? `, ${res.summary.exhaustedKeys} skipped/exhausted` : '') +
          ').'
      );
      if (res.unmatchedScrapeVarNames?.length) {
        console.log(
          `[ScrapeCreatorsPool] Non-key Doppler vars containing SCRAPE/CREATOR (skipped): ${res.unmatchedScrapeVarNames.join(', ')}`
        );
      }
      return res;
    })
    .catch((err) => {
      console.warn(
        `[ScrapeCreatorsPool] Boot Doppler sync fallback to process.env: ${
          err instanceof Error
            ? redactSecretsFromText(err.message, [
                resolveDopplerToken(process.env as Record<string, string | undefined>),
              ])
            : 'Sync error'
        }`
      );
      defaultPool.syncFromEnv(process.env as Record<string, string | undefined>);
      return {
        syncedFromDoppler: false,
        addedCount: 0,
        prunedCount: 0,
        resetCount: 0,
        summary: defaultPool.getSummary(),
        error: 'Fallback to process.env',
      };
    });
}

export async function scrapeCreatorsFetch(
  urlOrPath: string,
  init?: ScrapeCreatorsFetchInit
): Promise<Response> {
  if (init?.env && init.env !== process.env) {
    const isolated = new ScrapeCreatorsKeyPool(init.env);
    return isolated.fetch(urlOrPath, init);
  }
  return defaultPool.fetch(urlOrPath, init);
}
