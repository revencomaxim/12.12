/**
 * Capability-aware Instagram Provider Router with Circuit Breaker & Instant 402 Failover.
 *
 * Default Priority Chain (`IG_PROVIDER_PRIORITY`):
 *   1. `shortvidapi`    — PRIMARY for `profile`, `userReels`, `post`
 *   2. `herascrape`     — SECONDARY / instant failover AND PRIMARY for `searchUsers`,
 *                         `hashtagTop`, `similarCreators`, `trendingAudio`, `audioReels`
 *   3. `scrapecreators` — OPTIONAL tertiary fallback when legacy keys exist
 *
 * Circuit Breaker Rules:
 *   - `CREDIT_EXHAUSTED` (HTTP 402 / invalid key / insufficient_balance):
 *     Trip 30-minute `exhausted` cooldown immediately and fail over on the VERY SAME request!
 *   - `RATE_LIMITED` (429) or `UPSTREAM_UNAVAILABLE` (5xx / timeout / network):
 *     Fail over cleanly (fast single retry with jitter when no backup exists); trip 2-minute
 *     `degraded` cooldown ONLY after >= 3 consecutive failures.
 *   - `NOT_FOUND_OR_PRIVATE` (404 / private account):
 *     Propagate immediately — NEVER trip circuit breaker, NEVER waste a duplicate call!
 *
 * Security invariant: ZERO API keys, tokens, or secrets are ever logged or returned.
 */

import { refreshDopplerSecrets } from '../../loadDoppler.ts';
import { heraScrapeAdapter } from './heraScrapeAdapter.ts';
import { scrapeCreatorsAdapter } from './scrapeCreatorsAdapter.ts';
import { shortVidApiAdapter } from './shortVidApiAdapter.ts';
import {
  AllIgProvidersExhaustedError,
  IgProviderError,
  type IgProviderAdapter,
  type IgProviderCallOptions,
  type IgProviderErrorCode,
  type IgProviderName,
  type IgProviderOperation,
  type NormalizedIgAudio,
  type NormalizedIgPage,
  type NormalizedIgProfile,
  type NormalizedIgReel,
  type NormalizedIgSearchUser,
} from './types.ts';

export const DEFAULT_IG_PROVIDER_PRIORITY: readonly IgProviderName[] = [
  'shortvidapi',
  'herascrape',
  'scrapecreators',
] as const;

export const EXHAUSTED_CIRCUIT_COOLDOWN_MS = 30 * 60_000; // 30 minutes
export const DEGRADED_CIRCUIT_COOLDOWN_MS = 2 * 60_000; // 2 minutes
export const DEGRADED_CONSECUTIVE_FAILURE_THRESHOLD = 3;
export const TRANSIENT_RETRY_BASE_MS = 500;

export type ProviderHealthState = 'healthy' | 'exhausted' | 'degraded' | 'unconfigured';

export interface ProviderHealthEntry {
  name: IgProviderName;
  configured: boolean;
  state: ProviderHealthState;
  cooldownEndsAt: string | null;
  callsSucceeded: number;
  callsFailed: number;
  failoverCount: number;
  lastErrorCode: IgProviderErrorCode | null;
  balanceUsd?: number | null;
}

export interface ProviderHealthSnapshot {
  priority: IgProviderName[];
  providers: ProviderHealthEntry[];
}

interface ProviderCircuitState {
  state: 'healthy' | 'exhausted' | 'degraded';
  cooldownUntilMs: number;
  consecutiveTransientFailures: number;
  callsSucceeded: number;
  callsFailed: number;
  failoverCount: number;
  lastErrorCode: IgProviderErrorCode | null;
  lastBalanceUsd?: number | null;
}

export interface InstagramProviderRouterOptions {
  adapters?: Partial<Record<IgProviderName, IgProviderAdapter>>;
  nowMs?: () => number;
  retryDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  logWarn?: (msg: string) => void;
}

const KNOWN_PROVIDERS = new Set<IgProviderName>(['shortvidapi', 'herascrape', 'scrapecreators']);

export function parseIgProviderPriority(raw?: string | null): IgProviderName[] {
  const input = String(raw || '').trim();
  if (!input) return [...DEFAULT_IG_PROVIDER_PRIORITY];
  const seen = new Set<IgProviderName>();
  const out: IgProviderName[] = [];
  for (const part of input.split(',')) {
    const clean = part.trim().toLowerCase() as IgProviderName;
    if (KNOWN_PROVIDERS.has(clean) && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out.length > 0 ? out : [...DEFAULT_IG_PROVIDER_PRIORITY];
}

function defaultSleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

function createInitialCircuitState(): ProviderCircuitState {
  return {
    state: 'healthy',
    cooldownUntilMs: 0,
    consecutiveTransientFailures: 0,
    callsSucceeded: 0,
    callsFailed: 0,
    failoverCount: 0,
    lastErrorCode: null,
  };
}

export class InstagramProviderRouter {
  private readonly adapters: Record<IgProviderName, IgProviderAdapter>;
  private readonly circuits = new Map<IgProviderName, ProviderCircuitState>();
  private readonly nowMs: () => number;
  private readonly retryDelayMs: number | null;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly logWarn: (msg: string) => void;

  constructor(options?: InstagramProviderRouterOptions) {
    this.adapters = {
      shortvidapi: options?.adapters?.shortvidapi ?? shortVidApiAdapter,
      herascrape: options?.adapters?.herascrape ?? heraScrapeAdapter,
      scrapecreators: options?.adapters?.scrapecreators ?? scrapeCreatorsAdapter,
    };
    this.nowMs = options?.nowMs ?? (() => Date.now());
    this.retryDelayMs =
      typeof options?.retryDelayMs === 'number' && Number.isFinite(options.retryDelayMs)
        ? Math.max(0, options.retryDelayMs)
        : null;
    this.sleepFn = options?.sleep ?? defaultSleep;
    this.logWarn = options?.logWarn ?? ((msg) => console.warn(msg));

    for (const name of DEFAULT_IG_PROVIDER_PRIORITY) {
      this.circuits.set(name, createInitialCircuitState());
    }
  }

  private getCircuit(name: IgProviderName): ProviderCircuitState {
    let entry = this.circuits.get(name);
    if (!entry) {
      entry = createInitialCircuitState();
      this.circuits.set(name, entry);
    }
    return entry;
  }

  private refreshExpiredCooldown(name: IgProviderName, now: number): ProviderCircuitState {
    const entry = this.getCircuit(name);
    if (entry.state !== 'healthy' && entry.cooldownUntilMs > 0 && now >= entry.cooldownUntilMs) {
      entry.state = 'healthy';
      entry.cooldownUntilMs = 0;
      entry.consecutiveTransientFailures = 0;
    }
    return entry;
  }

  private getPriority(env?: Record<string, string | undefined>): IgProviderName[] {
    const targetEnv = env ?? (process.env as Record<string, string | undefined>);
    return parseIgProviderPriority(targetEnv.IG_PROVIDER_PRIORITY);
  }

  private getEligibleProviders(
    op: IgProviderOperation,
    env?: Record<string, string | undefined>
  ): {
    eligible: IgProviderAdapter[];
    skippedExhausted: IgProviderName[];
    skippedDegraded: IgProviderName[];
    capableConfigured: IgProviderName[];
  } {
    const now = this.nowMs();
    const priority = this.getPriority(env);
    const eligible: IgProviderAdapter[] = [];
    const skippedExhausted: IgProviderName[] = [];
    const skippedDegraded: IgProviderName[] = [];
    const capableConfigured: IgProviderName[] = [];

    for (const name of priority) {
      const adapter = this.adapters[name];
      if (!adapter) continue;
      if (!adapter.supports[op]) continue;
      if (!adapter.isConfigured(env)) continue;

      capableConfigured.push(name);
      const circuit = this.refreshExpiredCooldown(name, now);
      if (circuit.state === 'exhausted') {
        skippedExhausted.push(name);
        continue;
      }
      if (circuit.state === 'degraded') {
        skippedDegraded.push(name);
        continue;
      }
      eligible.push(adapter);
    }

    return { eligible, skippedExhausted, skippedDegraded, capableConfigured };
  }

  private recordSuccess(name: IgProviderName): void {
    const entry = this.getCircuit(name);
    entry.state = 'healthy';
    entry.cooldownUntilMs = 0;
    entry.consecutiveTransientFailures = 0;
    entry.callsSucceeded += 1;
  }

  private recordFailure(
    name: IgProviderName,
    err: IgProviderError,
    nextProvider: IgProviderName | null
  ): void {
    const now = this.nowMs();
    const entry = this.getCircuit(name);
    entry.callsFailed += 1;
    entry.lastErrorCode = err.code;

    if (err.code === 'CREDIT_EXHAUSTED') {
      entry.state = 'exhausted';
      entry.cooldownUntilMs = now + EXHAUSTED_CIRCUIT_COOLDOWN_MS;
      entry.consecutiveTransientFailures = 0;
      if (nextProvider) {
        entry.failoverCount += 1;
        this.logWarn(
          `[IG-Router] ${name} exhausted (HTTP ${err.statusCode}) — auto-switching to ${nextProvider}`
        );
      } else {
        this.logWarn(
          `[IG-Router] ${name} exhausted (HTTP ${err.statusCode}) — no fallback provider available`
        );
      }
      return;
    }

    if (err.code === 'RATE_LIMITED' || err.code === 'UPSTREAM_UNAVAILABLE') {
      entry.consecutiveTransientFailures += 1;
      if (entry.consecutiveTransientFailures >= DEGRADED_CONSECUTIVE_FAILURE_THRESHOLD) {
        entry.state = 'degraded';
        entry.cooldownUntilMs = now + DEGRADED_CIRCUIT_COOLDOWN_MS;
        this.logWarn(
          `[IG-Router] ${name} degraded after ${entry.consecutiveTransientFailures} consecutive failures — cooling down 2m`
        );
      }
      if (nextProvider) {
        entry.failoverCount += 1;
        this.logWarn(
          `[IG-Router] ${name} ${err.code} (HTTP ${err.statusCode}) — failing over to ${nextProvider}`
        );
      }
    }
  }

  private async execute<T>(
    op: IgProviderOperation,
    invoke: (adapter: IgProviderAdapter) => Promise<T>,
    opts?: IgProviderCallOptions
  ): Promise<T> {
    const { eligible, skippedExhausted, skippedDegraded, capableConfigured } =
      this.getEligibleProviders(op, opts?.env);

    if (capableConfigured.length === 0) {
      throw new AllIgProvidersExhaustedError({
        operation: op,
        attemptedProviders: [],
        errors: [],
        message: `No Instagram provider is configured with capability "${op}".`,
      });
    }

    if (eligible.length === 0) {
      const skippedErrors = [
        ...skippedExhausted.map((p) => ({
          provider: p,
          code: 'CREDIT_EXHAUSTED' as IgProviderErrorCode,
          statusCode: 402,
        })),
        ...skippedDegraded.map((p) => ({
          provider: p,
          code: 'UPSTREAM_UNAVAILABLE' as IgProviderErrorCode,
          statusCode: 503,
        })),
      ];
      throw new AllIgProvidersExhaustedError({
        operation: op,
        attemptedProviders: [...skippedExhausted, ...skippedDegraded],
        errors: skippedErrors,
        message: `All eligible Instagram providers for "${op}" are currently in cooldown.`,
      });
    }

    const attemptedProviders: IgProviderName[] = [...skippedExhausted, ...skippedDegraded];
    const errors: Array<{ provider: IgProviderName; code: IgProviderErrorCode; statusCode: number }> = [
      ...skippedExhausted.map((p) => ({
        provider: p,
        code: 'CREDIT_EXHAUSTED' as IgProviderErrorCode,
        statusCode: 402,
      })),
      ...skippedDegraded.map((p) => ({
        provider: p,
        code: 'UPSTREAM_UNAVAILABLE' as IgProviderErrorCode,
        statusCode: 503,
      })),
    ];

    let lastNonExhaustedError: IgProviderError | null = null;

    for (let idx = 0; idx < eligible.length; idx += 1) {
      const adapter = eligible[idx];
      const nextAdapter = eligible[idx + 1] ?? null;
      attemptedProviders.push(adapter.name);

      try {
        const result = await invoke(adapter);
        this.recordSuccess(adapter.name);
        return result;
      } catch (rawErr) {
        const err =
          rawErr instanceof IgProviderError
            ? rawErr
            : new IgProviderError({
                provider: adapter.name,
                code: 'UPSTREAM_UNAVAILABLE',
                statusCode: 502,
                message: rawErr instanceof Error ? rawErr.message : String(rawErr),
                cause: rawErr,
              });

        // Private / non-existent accounts or bad caller input MUST NOT trip breaker or fail over!
        if (err.code === 'NOT_FOUND_OR_PRIVATE' || err.code === 'INVALID_INPUT') {
          throw err;
        }

        // Single fast retry with jitter on transient errors ONLY when no backup adapter remains
        if (
          (err.code === 'RATE_LIMITED' || err.code === 'UPSTREAM_UNAVAILABLE') &&
          !nextAdapter
        ) {
          const delay =
            this.retryDelayMs !== null
              ? this.retryDelayMs
              : Math.round(TRANSIENT_RETRY_BASE_MS + Math.random() * 200);
          if (delay > 0) {
            await this.sleepFn(delay);
          }
          try {
            const retried = await invoke(adapter);
            this.recordSuccess(adapter.name);
            return retried;
          } catch (retryRawErr) {
            const retryErr =
              retryRawErr instanceof IgProviderError
                ? retryRawErr
                : new IgProviderError({
                    provider: adapter.name,
                    code: 'UPSTREAM_UNAVAILABLE',
                    statusCode: 502,
                    message:
                      retryRawErr instanceof Error ? retryRawErr.message : String(retryRawErr),
                    cause: retryRawErr,
                  });
            if (retryErr.code === 'NOT_FOUND_OR_PRIVATE' || retryErr.code === 'INVALID_INPUT') {
              throw retryErr;
            }
            this.recordFailure(adapter.name, retryErr, null);
            errors.push({
              provider: adapter.name,
              code: retryErr.code,
              statusCode: retryErr.statusCode,
            });
            lastNonExhaustedError = retryErr;
            continue;
          }
        }

        this.recordFailure(adapter.name, err, nextAdapter?.name ?? null);
        errors.push({
          provider: adapter.name,
          code: err.code,
          statusCode: err.statusCode,
        });
        if (err.code !== 'CREDIT_EXHAUSTED') {
          lastNonExhaustedError = err;
        }
      }
    }

    // If every failure was credit exhaustion (or cooldown), throw ALL_IG_PROVIDERS_EXHAUSTED (HTTP 402)
    const allExhausted =
      errors.length > 0 && errors.every((e) => e.code === 'CREDIT_EXHAUSTED');
    if (allExhausted || !lastNonExhaustedError) {
      throw new AllIgProvidersExhaustedError({
        operation: op,
        attemptedProviders,
        errors,
      });
    }

    throw lastNonExhaustedError;
  }

  getProfile(username: string, opts?: IgProviderCallOptions): Promise<NormalizedIgProfile> {
    return this.execute('profile', (a) => a.getProfile(username, opts), opts);
  }

  getUserReels(
    usernameOrId: string,
    cursor?: string | null,
    opts?: IgProviderCallOptions
  ): Promise<NormalizedIgPage<NormalizedIgReel>> {
    return this.execute('userReels', (a) => a.getUserReels(usernameOrId, cursor, opts), opts);
  }

  getUserPosts(
    usernameOrId: string,
    cursor?: string | null,
    opts?: IgProviderCallOptions
  ): Promise<NormalizedIgPage<NormalizedIgReel>> {
    return this.execute(
      'userPosts',
      (a) => {
        if (!a.getUserPosts) {
          throw new IgProviderError({
            provider: a.name,
            code: 'UNSUPPORTED_CAPABILITY',
            statusCode: 501,
            message: `${a.name} does not support userPosts.`,
          });
        }
        return a.getUserPosts(usernameOrId, cursor, opts);
      },
      opts
    );
  }

  getPost(shortcodeOrUrl: string, opts?: IgProviderCallOptions): Promise<NormalizedIgReel> {
    return this.execute('post', (a) => a.getPost(shortcodeOrUrl, opts), opts);
  }

  searchUsers(
    query: string,
    cursor?: string | null,
    opts?: IgProviderCallOptions
  ): Promise<NormalizedIgPage<NormalizedIgSearchUser>> {
    return this.execute(
      'searchUsers',
      (a) => {
        if (!a.searchUsers) {
          throw new IgProviderError({
            provider: a.name,
            code: 'UNSUPPORTED_CAPABILITY',
            statusCode: 501,
            message: `${a.name} does not support searchUsers.`,
          });
        }
        return a.searchUsers(query, cursor, opts);
      },
      opts
    );
  }

  searchHashtagTop(
    tag: string,
    cursor?: string | null,
    opts?: IgProviderCallOptions
  ): Promise<NormalizedIgPage<NormalizedIgReel>> {
    return this.execute(
      'hashtagTop',
      (a) => {
        if (!a.searchHashtagTop) {
          throw new IgProviderError({
            provider: a.name,
            code: 'UNSUPPORTED_CAPABILITY',
            statusCode: 501,
            message: `${a.name} does not support hashtagTop.`,
          });
        }
        return a.searchHashtagTop(tag, cursor, opts);
      },
      opts
    );
  }

  getSimilarCreators(
    userIdOrUsername: string,
    opts?: IgProviderCallOptions
  ): Promise<NormalizedIgPage<NormalizedIgSearchUser>> {
    return this.execute(
      'similarCreators',
      (a) => {
        if (!a.getSimilarCreators) {
          throw new IgProviderError({
            provider: a.name,
            code: 'UNSUPPORTED_CAPABILITY',
            statusCode: 501,
            message: `${a.name} does not support similarCreators.`,
          });
        }
        return a.getSimilarCreators(userIdOrUsername, opts);
      },
      opts
    );
  }

  getTrendingAudio(
    cursor?: string | null,
    opts?: IgProviderCallOptions
  ): Promise<NormalizedIgPage<NormalizedIgAudio>> {
    return this.execute(
      'trendingAudio',
      (a) => {
        if (!a.getTrendingAudio) {
          throw new IgProviderError({
            provider: a.name,
            code: 'UNSUPPORTED_CAPABILITY',
            statusCode: 501,
            message: `${a.name} does not support trendingAudio.`,
          });
        }
        return a.getTrendingAudio(cursor, opts);
      },
      opts
    );
  }

  getAudioReels(
    audioId: string,
    cursor?: string | null,
    opts?: IgProviderCallOptions
  ): Promise<NormalizedIgPage<NormalizedIgReel>> {
    return this.execute(
      'audioReels',
      (a) => {
        if (!a.getAudioReels) {
          throw new IgProviderError({
            provider: a.name,
            code: 'UNSUPPORTED_CAPABILITY',
            statusCode: 501,
            message: `${a.name} does not support audioReels.`,
          });
        }
        return a.getAudioReels(audioId, cursor, opts);
      },
      opts
    );
  }

  resetCircuitBreakers(): void {
    for (const name of DEFAULT_IG_PROVIDER_PRIORITY) {
      const entry = this.getCircuit(name);
      entry.state = 'healthy';
      entry.cooldownUntilMs = 0;
      entry.consecutiveTransientFailures = 0;
    }
  }

  getHealthSnapshot(opts?: {
    env?: Record<string, string | undefined>;
    balances?: Partial<Record<IgProviderName, number | null>>;
  }): ProviderHealthSnapshot {
    const now = this.nowMs();
    const priority = this.getPriority(opts?.env);
    const providers: ProviderHealthEntry[] = priority.map((name) => {
      const adapter = this.adapters[name];
      const configured = Boolean(adapter?.isConfigured(opts?.env));
      const circuit = this.refreshExpiredCooldown(name, now);
      const balanceUsd =
        opts?.balances && name in opts.balances
          ? opts.balances[name]
          : circuit.lastBalanceUsd;
      const entry: ProviderHealthEntry = {
        name,
        configured,
        state: configured ? circuit.state : 'unconfigured',
        cooldownEndsAt:
          configured && circuit.state !== 'healthy' && circuit.cooldownUntilMs > now
            ? new Date(circuit.cooldownUntilMs).toISOString()
            : null,
        callsSucceeded: circuit.callsSucceeded,
        callsFailed: circuit.callsFailed,
        failoverCount: circuit.failoverCount,
        lastErrorCode: circuit.lastErrorCode,
        ...(balanceUsd !== undefined ? { balanceUsd } : {}),
      };
      return entry;
    });

    return { priority, providers };
  }

  async fetchBalances(opts?: IgProviderCallOptions): Promise<Partial<Record<IgProviderName, number | null>>> {
    const out: Partial<Record<IgProviderName, number | null>> = {};
    for (const name of this.getPriority(opts?.env)) {
      const adapter = this.adapters[name];
      if (!adapter?.getBalance || !adapter.isConfigured(opts?.env)) continue;
      try {
        const res = await adapter.getBalance(opts);
        out[name] = res.balanceUsd;
        this.getCircuit(name).lastBalanceUsd = res.balanceUsd;
      } catch {
        // Non-fatal: balance readout is best-effort for admin health UI
      }
    }
    return out;
  }

  hasAnyConfiguredProvider(env?: Record<string, string | undefined>): boolean {
    return this.getPriority(env).some((name) => this.adapters[name]?.isConfigured(env));
  }
}

export function createInstagramProviderRouter(
  options?: InstagramProviderRouterOptions
): InstagramProviderRouter {
  return new InstagramProviderRouter(options);
}

const defaultRouter = new InstagramProviderRouter();

export function getInstagramProviderRouter(): InstagramProviderRouter {
  return defaultRouter;
}

export function getProviderHealthSnapshot(opts?: {
  env?: Record<string, string | undefined>;
  balances?: Partial<Record<IgProviderName, number | null>>;
}): ProviderHealthSnapshot {
  return defaultRouter.getHealthSnapshot(opts);
}

export async function getProviderHealthSnapshotWithBalances(
  opts?: IgProviderCallOptions
): Promise<ProviderHealthSnapshot> {
  const balances = await defaultRouter.fetchBalances(opts);
  return defaultRouter.getHealthSnapshot({ env: opts?.env, balances });
}

export function resetProviderCircuitBreakers(): void {
  defaultRouter.resetCircuitBreakers();
}

export function hasAnyIgProviderKey(env?: Record<string, string | undefined>): boolean {
  return defaultRouter.hasAnyConfiguredProvider(env);
}

const IG_PROVIDER_DOPPLER_KEY_RE =
  /^(?:SHORTVID_API_KEYS?(?:_\d+)?|HERASCRAPE_API_KEYS?(?:_\d+)?|IG_PROVIDER_PRIORITY)$/i;

/**
 * Live-reloads `SHORTVID_API_KEY*`, `HERASCRAPE_API_KEY*`, and `IG_PROVIDER_PRIORITY`
 * from Doppler into `process.env` (never deleting or echoing secrets) and resets circuit breakers.
 */
export async function refreshIgProviderKeysFromDoppler(opts?: {
  env?: Record<string, string | undefined>;
  fetchFn?: typeof fetch;
}): Promise<{ syncedFromDoppler: boolean; updatedCount: number; error: string | null }> {
  const res = await refreshDopplerSecrets({
    env: opts?.env,
    fetchFn: opts?.fetchFn,
    keyFilter: (key) => IG_PROVIDER_DOPPLER_KEY_RE.test(key),
    overwriteExisting: true,
    silent: true,
  });
  resetProviderCircuitBreakers();
  return {
    syncedFromDoppler: res.status === 'loaded',
    updatedCount: res.updatedCount,
    error: res.error ?? null,
  };
}

export const igGetProfile = (username: string, opts?: IgProviderCallOptions) =>
  defaultRouter.getProfile(username, opts);
export const igGetUserReels = (
  usernameOrId: string,
  cursor?: string | null,
  opts?: IgProviderCallOptions
) => defaultRouter.getUserReels(usernameOrId, cursor, opts);
export const igGetUserPosts = (
  usernameOrId: string,
  cursor?: string | null,
  opts?: IgProviderCallOptions
) => defaultRouter.getUserPosts(usernameOrId, cursor, opts);
export const igGetPost = (shortcodeOrUrl: string, opts?: IgProviderCallOptions) =>
  defaultRouter.getPost(shortcodeOrUrl, opts);
export const igSearchUsers = (
  query: string,
  cursor?: string | null,
  opts?: IgProviderCallOptions
) => defaultRouter.searchUsers(query, cursor, opts);
export const igSearchHashtagTop = (
  tag: string,
  cursor?: string | null,
  opts?: IgProviderCallOptions
) => defaultRouter.searchHashtagTop(tag, cursor, opts);
export const igGetSimilarCreators = (userIdOrUsername: string, opts?: IgProviderCallOptions) =>
  defaultRouter.getSimilarCreators(userIdOrUsername, opts);
export const igGetTrendingAudio = (cursor?: string | null, opts?: IgProviderCallOptions) =>
  defaultRouter.getTrendingAudio(cursor, opts);
export const igGetAudioReels = (
  audioId: string,
  cursor?: string | null,
  opts?: IgProviderCallOptions
) => defaultRouter.getAudioReels(audioId, cursor, opts);
