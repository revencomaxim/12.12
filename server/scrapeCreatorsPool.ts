import { refreshDopplerSecrets } from './loadDoppler.ts';

export const SCRAPECREATORS_BASE_URL = 'https://api.scrapecreators.com';
export const SCRAPECREATORS_CREDIT_BALANCE_PATH = '/v1/account/credit-balance';

export const SYNC_INTERVAL_MS = 15 * 60 * 1000; // 15-minute lazy Doppler TTL refresh
export const EXHAUSTED_DOPPLER_THROTTLE_MS = 60 * 1000; // Max 1 on-demand Doppler check per 60s when all keys exhausted
export const EXHAUSTED_COOLDOWN_MS = 6 * 60 * 60 * 1000; // 6-hour cooldown on exhausted/invalid keys (resettable via Sync Keys)
export const RATE_LIMIT_DEFAULT_COOLDOWN_MS = 60 * 1000; // 60s default rate-limit cooldown
export const RATE_LIMIT_MIN_COOLDOWN_MS = 15 * 1000;
export const RATE_LIMIT_MAX_COOLDOWN_MS = 300 * 1000;
export const DOPPLER_SYNC_TIMEOUT_MS = 5_000;
export const CREDIT_CHECK_TIMEOUT_MS = 3_500;

export const SCRAPECREATORS_SINGLE_KEY_ENV_PATTERN =
  /^SCRAPECREATORS_(?:API_)?KEY([0-9]+|_[A-Z0-9_]+)?$/i;
export const SCRAPECREATORS_LIST_ENV_KEY = 'SCRAPECREATORS_API_KEYS';
export const SCRAPECREATORS_LIST_ENV_PATTERN = /^SCRAPECREATORS_(?:API_)?KEYS$/i;

const CREDIT_EXHAUSTION_TEXT_PATTERN =
  /out of credits|no credits|zero credits|insufficient credits|credits?\s+exhausted|credit\s+limit|quota\s+exceeded|rate\s+quota|monthly\s+.*limit\s+exceeded|limit\s+exceeded|payment\s+required|invalid\s+(api\s*)?key|api\s*key.*(invalid|expired|revoked|missing|unauthorized)|unauthorized\s+api\s*key|account\s+suspended|subscription\s+expired|plan\s+expired/i;

export type ScrapeCreatorsKeyStatus = 'active' | 'rate_limited' | 'exhausted';

export interface DiscoveredScrapeCreatorsKey {
  label: string;
  key: string;
  maskedKey: string;
}

export interface MaskedScrapeCreatorsKeyMetrics {
  label: string;
  maskedKey: string;
  status: ScrapeCreatorsKeyStatus;
  successCount: number;
  failCount: number;
  lastUsedAt: string | null;
  exhaustedAt?: string | null;
  cooldownUntil: string | null;
  lastError: string | null;
}

export interface ScrapeCreatorsPoolSummary {
  totalKeys: number;
  activeKeys: number;
  rateLimitedKeys: number;
  exhaustedKeys: number;
  lastDopplerSyncAt: string | null;
  keys: MaskedScrapeCreatorsKeyMetrics[];
}

interface InternalPoolKeyEntry {
  label: string;
  key: string;
  maskedKey: string;
  status: ScrapeCreatorsKeyStatus;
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
}

export class AllScrapeCreatorsKeysExhaustedError extends Error {
  readonly code = 'ALL_SCRAPECREATORS_KEYS_EXHAUSTED' as const;
  readonly statusCode = 402;

  constructor(
    message = 'All ScrapeCreators API keys are currently exhausted. Add a new SCRAPECREATORS_API_KEY_* in Doppler.'
  ) {
    super(message);
    this.name = 'AllScrapeCreatorsKeysExhaustedError';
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

function isPlaceholderSecretValue(raw: string | undefined): boolean {
  if (!raw) return true;
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (
    /^(YOUR_API_KEY|REPLACE_ME|CHANGE_ME|PLACEHOLDER|NONE|NULL|UNDEFINED|SCRAPECREATORS_API_KEY)$/i.test(
      trimmed
    )
  ) {
    return true;
  }
  return /^<[^>]+>$/.test(trimmed);
}

export function isScrapeCreatorsEnvKeyName(envName: string): boolean {
  return (
    SCRAPECREATORS_SINGLE_KEY_ENV_PATTERN.test(envName) ||
    SCRAPECREATORS_LIST_ENV_PATTERN.test(envName)
  );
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
  out = out.replace(/dp\.st\.[A-Za-z0-9._-]+/g, '[REDACTED]');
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

/**
 * Automatically discovers and deduplicates EVERY ScrapeCreators key present in `envObj`:
 * - Single/numbered/named env vars matching `/^SCRAPECREATORS_(?:API_)?KEY([0-9]+|_[A-Z0-9_]+)?$/i`
 * - Comma-, semicolon-, or newline-separated lists in `SCRAPECREATORS_API_KEYS` (or any single key containing separators)
 */
export function discoverKeysFromEnv(
  envObj: Record<string, string | undefined> = process.env
): DiscoveredScrapeCreatorsKey[] {
  if (!envObj || typeof envObj !== 'object') return [];

  const discovered: DiscoveredScrapeCreatorsKey[] = [];
  const seenKeyValues = new Set<string>();

  const envNames = Object.keys(envObj).sort(compareEnvKeyNames);

  for (const name of envNames) {
    const rawVal = envObj[name];
    if (typeof rawVal !== 'string' || !rawVal.trim()) continue;

    if (SCRAPECREATORS_SINGLE_KEY_ENV_PATTERN.test(name)) {
      const upperName = name.toUpperCase();
      if (/[,;\r\n]/.test(rawVal)) {
        const parts = rawVal
          .split(/[,;\r\n]+/)
          .map((part) => part.trim())
          .filter((part) => Boolean(part) && !isPlaceholderSecretValue(part));
        let idx = 0;
        for (const part of parts) {
          idx += 1;
          if (seenKeyValues.has(part)) continue;
          seenKeyValues.add(part);
          discovered.push({
            label: parts.length === 1 ? upperName : `${upperName}_${idx}`,
            key: part,
            maskedKey: maskScrapeCreatorsKey(part),
          });
        }
      } else {
        const cleaned = rawVal.trim();
        if (isPlaceholderSecretValue(cleaned) || seenKeyValues.has(cleaned)) continue;
        seenKeyValues.add(cleaned);
        discovered.push({
          label: upperName,
          key: cleaned,
          maskedKey: maskScrapeCreatorsKey(cleaned),
        });
      }
    } else if (SCRAPECREATORS_LIST_ENV_PATTERN.test(name)) {
      const upperName = name.toUpperCase();
      const parts = rawVal
        .split(/[,;\r\n]+/)
        .map((part) => part.trim())
        .filter((part) => Boolean(part) && !isPlaceholderSecretValue(part));
      let idx = 0;
      for (const part of parts) {
        idx += 1;
        if (seenKeyValues.has(part)) continue;
        seenKeyValues.add(part);
        discovered.push({
          label: `${upperName}_${idx}`,
          key: part,
          maskedKey: maskScrapeCreatorsKey(part),
        });
      }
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

    // Any 404/429/5xx: fail open so transient issues never falsely deactivate healthy keys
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
  resetCount: number;
  summary: ScrapeCreatorsPoolSummary;
  error?: string | null;
}

export interface ScrapeCreatorsFetchInit extends RequestInit {
  timeoutMs?: number;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  nowMs?: () => number;
}

export class ScrapeCreatorsKeyPool {
  private entries: InternalPoolKeyEntry[] = [];
  private roundRobinCursor = 0;
  private lastDopplerSyncAt: string | null = null;
  private lastDopplerSyncAttemptMs = 0;
  private boundEnv: Record<string, string | undefined> | null = null;
  private lastExhaustedDopplerCheckMs = 0;
  private inFlightDopplerSync: Promise<ScrapeCreatorsPoolSyncResult> | null = null;

  constructor(initialEnv?: Record<string, string | undefined>) {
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

  syncFromEnv(
    envObj?: Record<string, string | undefined>,
    options?: { resetExhausted?: boolean; nowMs?: number }
  ): { addedCount: number; prunedCount: number; resetCount: number } {
    const discovered = discoverKeysFromEnv(this.resolveEnv(envObj));
    const existingByKey = new Map<string, InternalPoolKeyEntry>();
    for (const entry of this.entries) {
      existingByKey.set(entry.key, entry);
    }

    let addedCount = 0;
    let resetCount = 0;
    const nextEntries: InternalPoolKeyEntry[] = [];

    for (const item of discovered) {
      const existing = existingByKey.get(item.key);
      if (existing) {
        existing.label = item.label;
        existing.maskedKey = item.maskedKey;
        if (options?.resetExhausted && existing.status !== 'active') {
          existing.status = 'active';
          existing.cooldownUntil = null;
          existing.exhaustedAt = null;
          existing.lastError = null;
          resetCount += 1;
        }
        nextEntries.push(existing);
      } else {
        addedCount += 1;
        nextEntries.push({
          label: item.label,
          key: item.key,
          maskedKey: item.maskedKey,
          status: 'active',
          successCount: 0,
          failCount: 0,
          lastUsedAt: null,
          exhaustedAt: null,
          cooldownUntil: null,
          lastError: null,
        });
      }
    }

    const nextKeySet = new Set(nextEntries.map((e) => e.key));
    let prunedCount = 0;
    for (const oldEntry of this.entries) {
      if (!nextKeySet.has(oldEntry.key)) {
        prunedCount += 1;
      }
    }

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
        entry.status !== 'active' &&
        entry.cooldownUntil !== null &&
        entry.cooldownUntil <= nowMs
      ) {
        entry.status = 'active';
        entry.cooldownUntil = null;
      }
    }
  }

  getSummary(
    envObj?: Record<string, string | undefined>,
    nowMs = Date.now()
  ): ScrapeCreatorsPoolSummary {
    if (envObj) {
      this.syncFromEnv(envObj, { nowMs });
    }
    this.refreshExpiredCooldowns(nowMs);

    let activeKeys = 0;
    let rateLimitedKeys = 0;
    let exhaustedKeys = 0;

    const keys: MaskedScrapeCreatorsKeyMetrics[] = this.entries.map((entry) => {
      if (entry.status === 'active') activeKeys += 1;
      else if (entry.status === 'rate_limited') rateLimitedKeys += 1;
      else exhaustedKeys += 1;

      return {
        label: entry.label,
        maskedKey: entry.maskedKey,
        status: entry.status,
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
      rateLimitedKeys,
      exhaustedKeys,
      lastDopplerSyncAt: this.lastDopplerSyncAt,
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
   * Read-only Doppler refresh that strictly merges ONLY ScrapeCreators keys (`SCRAPECREATORS_*KEY*`)
   * into `targetEnv` and the live pool, pruning keys removed from Doppler, verifying credit balance
   * so 0-credit keys stay marked `exhausted`, and NEVER modifying non-ScrapeCreators env vars.
   */
  async syncFromDoppler(options?: {
    force?: boolean;
    resetExhausted?: boolean;
    verifyCredits?: boolean;
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
    nowMs?: number;
  }): Promise<ScrapeCreatorsPoolSyncResult> {
    const targetEnv = this.resolveEnv(options?.env);
    const nowMs = options?.nowMs ?? Date.now();
    const force = options?.force === true;
    const resetExhausted = options?.resetExhausted === true;
    const verifyCredits = options?.verifyCredits !== false;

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
      const dopplerToken = String(targetEnv.DOPPLER_TOKEN || '').trim();
      if (!dopplerToken) {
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
          const localDelta = this.syncFromEnv(targetEnv, { resetExhausted, nowMs });
          return {
            syncedFromDoppler: false,
            ...localDelta,
            summary: this.getSummary(undefined, nowMs),
            error: dopplerResult.error ?? null,
          };
        }

        this.lastDopplerSyncAt = new Date(nowMs).toISOString();

        // Discover added/pruned keys first WITHOUT blindly resurrecting previously exhausted keys
        const preDelta = this.syncFromEnv(targetEnv, { resetExhausted: false, nowMs });
        let resetCount = 0;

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
                entry.status = 'exhausted';
                entry.exhaustedAt = entry.exhaustedAt ?? new Date(nowMs).toISOString();
                entry.cooldownUntil = nowMs + EXHAUSTED_COOLDOWN_MS;
                entry.lastError = creditRes.reason || '0 remaining credits';
              } else if (resetExhausted && entry.status !== 'active') {
                entry.status = 'active';
                entry.cooldownUntil = null;
                entry.exhaustedAt = null;
                entry.lastError = null;
                resetCount += 1;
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
          prunedCount: preDelta.prunedCount,
          resetCount,
          summary: this.getSummary(undefined, nowMs),
          error: null,
        };
      } catch (err) {
        const localDelta = this.syncFromEnv(targetEnv, { resetExhausted, nowMs });
        const rawMsg = err instanceof Error ? err.message : 'Doppler sync request failed.';
        return {
          syncedFromDoppler: false,
          ...localDelta,
          summary: this.getSummary(undefined, nowMs),
          error: redactSecretsFromText(rawMsg, [dopplerToken]),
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

    const dopplerToken = String(targetEnv.DOPPLER_TOKEN || '').trim();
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

    // Background lazy 15-minute Doppler refresh when keys are already present (never blocks hot path).
    // Seed the lazy TTL baseline on the first active request so unit-test pools don't trigger a redundant poll on call #1.
    if (this.entries.length > 0 && targetEnv.DOPPLER_TOKEN) {
      if (this.lastDopplerSyncAttemptMs === 0) {
        this.lastDopplerSyncAttemptMs = nowMs;
      } else if (nowMs - this.lastDopplerSyncAttemptMs >= SYNC_INTERVAL_MS) {
        void this.syncFromDoppler({
          force: false,
          env: targetEnv,
          fetchImpl: fetchFn,
          nowMs,
        });
      }
    }

    if (this.entries.length === 0) {
      if (targetEnv.DOPPLER_TOKEN) {
        if (this.inFlightDopplerSync) {
          await this.inFlightDopplerSync;
        } else if (
          this.lastExhaustedDopplerCheckMs === 0 ||
          nowMs - this.lastExhaustedDopplerCheckMs >= EXHAUSTED_DOPPLER_THROTTLE_MS
        ) {
          this.lastExhaustedDopplerCheckMs = nowMs;
          await this.syncFromDoppler({
            force: true,
            env: targetEnv,
            fetchImpl: fetchFn,
            nowMs,
          });
        }
      }
      if (this.entries.length === 0) {
        throw new ScrapeCreatorsNotConfiguredError();
      }
    }

    const fullUrl = /^https?:\/\//i.test(urlOrPath)
      ? urlOrPath
      : `${SCRAPECREATORS_BASE_URL}${urlOrPath.startsWith('/') ? '' : '/'}${urlOrPath}`;

    const triedKeys = new Set<string>();
    let transientRetriesUsed = 0;
    let triggeredExhaustedDopplerCheck = false;
    let lastTransientResponse: Response | null = null;
    let lastTransientError: unknown = null;

    const allSecretsForRedaction = () => [
      ...this.entries.map((e) => e.key),
      String(targetEnv.DOPPLER_TOKEN || ''),
    ];

    while (true) {
      const currentNow = getNowMs();
      let candidate = this.pickNextHealthyKey(currentNow, triedKeys);

      if (!candidate) {
        // Before giving up when 0 healthy keys remain, join any active single-flight Doppler sync
        // or trigger a throttled (once per 60s) sync so concurrent 402s share ONE Doppler request.
        if (!triggeredExhaustedDopplerCheck && targetEnv.DOPPLER_TOKEN) {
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
              env: targetEnv,
              fetchImpl: fetchFn,
              nowMs: currentNow,
            });
            candidate = this.pickNextHealthyKey(getNowMs(), triedKeys);
          }
        }
      }

      if (!candidate) {
        if (lastTransientResponse) {
          return lastTransientResponse;
        }
        if (lastTransientError) {
          throw lastTransientError;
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

      // Combine caller AbortSignal with optional per-attempt timeout cleanly
      const callerSignal = init?.signal ?? undefined;
      const timeoutMs =
        typeof init?.timeoutMs === 'number' && Number.isFinite(init.timeoutMs) && init.timeoutMs > 0
          ? Math.max(100, Math.round(init.timeoutMs))
          : 0;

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
      } catch (networkErr) {
        if (attemptTimer) clearTimeout(attemptTimer);
        if (callerSignal) callerSignal.removeEventListener('abort', onCallerAbort);

        // If caller explicitly aborted, respect caller signal immediately without burning another key
        if (callerSignal?.aborted) {
          throw networkErr;
        }

        const safeErr = timedOut
          ? Object.assign(new Error(`ScrapeCreators request timed out after ${timeoutMs}ms`), {
              name: 'TimeoutError',
            })
          : networkErr;

        candidate.failCount += 1;
        candidate.lastError = redactSecretsFromText(
          safeErr instanceof Error ? safeErr.message : String(safeErr || 'Network error'),
          allSecretsForRedaction()
        );
        lastTransientError = safeErr;

        // Transient network/timeout error: do NOT mark key exhausted; retry at most 1 time on another active key
        if (transientRetriesUsed < 1) {
          transientRetriesUsed += 1;
          const nextAlt = this.pickNextHealthyKey(getNowMs(), triedKeys);
          if (nextAlt) {
            this.roundRobinCursor =
              (this.entries.indexOf(nextAlt) + this.entries.length) % this.entries.length;
            continue;
          }
        }
        throw safeErr;
      } finally {
        if (attemptTimer) clearTimeout(attemptTimer);
        if (callerSignal) callerSignal.removeEventListener('abort', onCallerAbort);
      }

      // 1. Success! (Also guard against HTTP 200 JSON responses with explicit `{ success: false, error/message: "credit/quota..." }`)
      if (response.ok) {
        const contentType = (response.headers.get('content-type') || '').toLowerCase();
        if (contentType.includes('json')) {
          const okBodyPreview = await response
            .clone()
            .text()
            .catch(() => '');
          let explicitCreditError: string | null = null;
          try {
            const parsed = okBodyPreview ? (JSON.parse(okBodyPreview) as Record<string, unknown>) : null;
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
          if (explicitCreditError) {
            const failNow = getNowMs();
            candidate.failCount += 1;
            candidate.status = 'exhausted';
            candidate.exhaustedAt = new Date(failNow).toISOString();
            candidate.cooldownUntil = failNow + EXHAUSTED_COOLDOWN_MS;
            candidate.lastError = explicitCreditError;
            await response.body?.cancel().catch(() => undefined);
            continue;
          }
        }
        candidate.successCount += 1;
        candidate.status = 'active';
        candidate.cooldownUntil = null;
        candidate.exhaustedAt = null;
        candidate.lastError = null;
        return response;
      }

      const status = response.status;

      // 2. Real 404 (deleted Reel / unknown handle): return immediately without marking key dead or wasting another key!
      if (status === 404) {
        return response;
      }

      // Peek body safely via clone so unread response body stays intact if returned to caller
      const bodyPreview = await response
        .clone()
        .text()
        .catch(() => '');
      const cleanPreview = redactSecretsFromText(bodyPreview, allSecretsForRedaction());

      // 3. Credit Exhausted / Expired / Invalid key (401, 402, 403, or explicit credit/quota/invalid-key message)
      // Note: NEVER treat 400 validation errors or 5xx upstream errors as exhausted just because the
      // JSON envelope contains `credits_remaining: 799`.
      if (
        status === 401 ||
        status === 402 ||
        status === 403 ||
        (status < 500 && isCreditOrAuthFailureBody(bodyPreview))
      ) {
        const failNow = getNowMs();
        candidate.failCount += 1;
        candidate.status = 'exhausted';
        candidate.exhaustedAt = new Date(failNow).toISOString();
        candidate.cooldownUntil = failNow + EXHAUSTED_COOLDOWN_MS;
        candidate.lastError = cleanPreview || `HTTP ${status} (key exhausted or invalid)`;
        await response.body?.cancel().catch(() => undefined);
        continue;
      }

      // 4. Real 400 Bad Request (non-key validation error): return immediately without marking key dead or wasting another key
      if (status === 400) {
        return response;
      }

      // 5. Temporary Rate Limit (HTTP 429): cool down this key and immediately retry on next active key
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

      // 6. Transient Upstream 5xx: do NOT mark key exhausted; retry at most 1 time on another active key if available
      if (status >= 500) {
        candidate.failCount += 1;
        candidate.lastError = cleanPreview || `Upstream HTTP ${status}`;
        lastTransientResponse = response;
        if (transientRetriesUsed < 1) {
          const nextAlt = this.pickNextHealthyKey(getNowMs(), triedKeys);
          if (nextAlt) {
            transientRetriesUsed += 1;
            await response.body?.cancel().catch(() => undefined);
            lastTransientResponse = null;
            this.roundRobinCursor =
              (this.entries.indexOf(nextAlt) + this.entries.length) % this.entries.length;
            continue;
          }
        }
        return response;
      }

      // Any other 4xx status: return as-is without burning another key
      return response;
    }
  }
}

const defaultPool = new ScrapeCreatorsKeyPool();

export function getScrapeCreatorsKeyPool(): ScrapeCreatorsKeyPool {
  defaultPool.syncFromEnv(process.env as Record<string, string | undefined>);
  return defaultPool;
}

export function resetScrapeCreatorsPoolForTests(): void {
  Object.assign(defaultPool, new ScrapeCreatorsKeyPool());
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

export function initScrapeCreatorsPoolOnBoot(): Promise<ScrapeCreatorsPoolSyncResult> {
  defaultPool.syncFromEnv(process.env as Record<string, string | undefined>);
  return defaultPool
    .syncFromDoppler({ force: true, resetExhausted: false })
    .then((res) => {
      if (res.summary.totalKeys > 0) {
        console.log(
          `[ScrapeCreatorsPool] Boot sync complete: ${res.summary.activeKeys}/${res.summary.totalKeys} keys active` +
            (res.summary.exhaustedKeys > 0 ? ` (${res.summary.exhaustedKeys} exhausted)` : '') +
            '.'
        );
      }
      return res;
    })
    .catch((err) => {
      console.warn(
        `[ScrapeCreatorsPool] Boot Doppler sync fallback to process.env: ${
          err instanceof Error ? redactSecretsFromText(err.message, [String(process.env.DOPPLER_TOKEN || '')]) : 'Sync error'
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
