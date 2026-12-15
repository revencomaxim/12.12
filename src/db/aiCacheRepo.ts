import crypto from 'node:crypto';
import { eq, gt, and, lt } from 'drizzle-orm';
import { db, isCloudSqlConfigured, withTransientDbRetry } from './index.ts';
import { aiCache } from './schema.ts';

export type CachedRoutingProfile = 'vertex_power' | 'lean';

export interface AiCacheKeyInput {
  taskType: string;
  normalizedInput: unknown;
  promptVersion?: string;
  voiceDnaVersion?: string;
  routingProfile?: CachedRoutingProfile;
}

export interface AiCacheRecord<T = unknown> {
  cacheKey: string;
  taskType: string;
  modelUsed: string;
  promptVersion: string;
  voiceDnaVersion: string;
  value: T;
  createdAtIso: string;
  expiresAtIso: string;
  source: 'memory' | 'postgres';
}

const DEFAULT_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_MEMORY_ENTRIES = 400;

interface MemoryCacheEntry {
  cacheKey: string;
  taskType: string;
  modelUsed: string;
  promptVersion: string;
  voiceDnaVersion: string;
  responseJson: Record<string, unknown>;
  createdAtMs: number;
  expiresAtMs: number;
}

const memoryStore = new Map<string, MemoryCacheEntry>();
const inFlightRequests = new Map<string, Promise<unknown>>();

function canonicalizeValue(value: unknown): unknown {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') {
    return value.trim().replace(/\s+/g, ' ');
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(canonicalizeValue);
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const sortedKeys = Object.keys(obj).sort();
    const out: Record<string, unknown> = {};
    for (const k of sortedKeys) {
      if (obj[k] !== undefined) {
        out[k] = canonicalizeValue(obj[k]);
      }
    }
    return out;
  }
  return String(value);
}

let activeRoutingProfileResolver: () => CachedRoutingProfile = () => 'lean';

export function registerAiCacheRoutingProfileResolver(
  resolver: () => CachedRoutingProfile
): void {
  activeRoutingProfileResolver = resolver;
}

export function resolveCurrentAiCacheRoutingProfile(
  explicit?: CachedRoutingProfile
): CachedRoutingProfile {
  if (explicit === 'vertex_power' || explicit === 'lean') {
    return explicit;
  }
  try {
    return activeRoutingProfileResolver();
  } catch {
    return 'lean';
  }
}

/**
 * Deterministic SHA-256 hash of `(taskType + routingProfile + normalizedInput + promptVersion + voiceDnaVersion)`.
 */
export function buildAiCacheHash(input: AiCacheKeyInput): string {
  const taskType = String(input.taskType || 'general').trim().toLowerCase();
  const promptVersion = String(input.promptVersion || 'v1').trim();
  const voiceDnaVersion = String(input.voiceDnaVersion || 'vdna:off').trim();
  const routingProfile = resolveCurrentAiCacheRoutingProfile(input.routingProfile);
  const canonicalPayload = JSON.stringify({
    taskType,
    routingProfile,
    promptVersion,
    voiceDnaVersion,
    input: canonicalizeValue(input.normalizedInput),
  });
  return crypto.createHash('sha256').update(canonicalPayload).digest('hex');
}

export async function getPersistentAiCache<T = unknown>(
  cacheKey: string,
  nowMs = Date.now()
): Promise<AiCacheRecord<T> | null> {
  if (!cacheKey) return null;

  // 1. Check L1 in-memory cache first
  const mem = memoryStore.get(cacheKey);
  if (mem) {
    if (mem.expiresAtMs > nowMs) {
      // Refresh LRU order
      memoryStore.delete(cacheKey);
      memoryStore.set(cacheKey, mem);
      const unwrapped = (
        mem.responseJson && typeof mem.responseJson === 'object' && '__cachedPayload' in mem.responseJson
          ? mem.responseJson.__cachedPayload
          : mem.responseJson
      ) as T;
      return {
        cacheKey: mem.cacheKey,
        taskType: mem.taskType,
        modelUsed: mem.modelUsed,
        promptVersion: mem.promptVersion,
        voiceDnaVersion: mem.voiceDnaVersion,
        value: unwrapped,
        createdAtIso: new Date(mem.createdAtMs).toISOString(),
        expiresAtIso: new Date(mem.expiresAtMs).toISOString(),
        source: 'memory',
      };
    }
    memoryStore.delete(cacheKey);
  }

  // 2. Check L2 PostgreSQL `ai_cache` table
  if (!isCloudSqlConfigured()) {
    return null;
  }

  try {
    const nowDate = new Date(nowMs);
    const rows = await withTransientDbRetry(
      () =>
        db
          .select()
          .from(aiCache)
          .where(and(eq(aiCache.cacheKey, cacheKey), gt(aiCache.expiresAt, nowDate)))
          .limit(1),
      'getPersistentAiCache'
    );

    const row = rows[0];
    if (!row) return null;

    const createdAtMs = row.createdAt ? new Date(row.createdAt).getTime() : nowMs;
    const expiresAtMs = row.expiresAt ? new Date(row.expiresAt).getTime() : nowMs + DEFAULT_CACHE_TTL_MS;

    // Populate L1 memory cache
    saveToMemoryStore({
      cacheKey: row.cacheKey,
      taskType: row.taskType,
      modelUsed: row.modelUsed,
      promptVersion: row.promptVersion,
      voiceDnaVersion: row.voiceDnaVersion,
      responseJson: row.responseJson,
      createdAtMs,
      expiresAtMs,
    });

    const unwrapped = (
      row.responseJson && typeof row.responseJson === 'object' && '__cachedPayload' in row.responseJson
        ? row.responseJson.__cachedPayload
        : row.responseJson
    ) as T;

    return {
      cacheKey: row.cacheKey,
      taskType: row.taskType,
      modelUsed: row.modelUsed,
      promptVersion: row.promptVersion,
      voiceDnaVersion: row.voiceDnaVersion,
      value: unwrapped,
      createdAtIso: new Date(createdAtMs).toISOString(),
      expiresAtIso: new Date(expiresAtMs).toISOString(),
      source: 'postgres',
    };
  } catch (err) {
    console.warn('[ai_cache] L2 postgres read skipped:', (err as Error)?.message || err);
    return null;
  }
}

function saveToMemoryStore(entry: MemoryCacheEntry): void {
  if (memoryStore.has(entry.cacheKey)) {
    memoryStore.delete(entry.cacheKey);
  }
  memoryStore.set(entry.cacheKey, entry);
  while (memoryStore.size > MAX_MEMORY_ENTRIES) {
    const oldestKey = memoryStore.keys().next().value;
    if (!oldestKey) break;
    memoryStore.delete(oldestKey);
  }
}

export interface SetPersistentAiCacheParams<T = unknown> {
  cacheKey: string;
  taskType: string;
  modelUsed: string;
  promptVersion?: string;
  voiceDnaVersion?: string;
  value: T;
  ttlMs?: number;
  nowMs?: number;
}

export async function setPersistentAiCache<T = unknown>(
  params: SetPersistentAiCacheParams<T>
): Promise<void> {
  const {
    cacheKey,
    taskType,
    modelUsed,
    promptVersion = 'v1',
    voiceDnaVersion = 'vdna:off',
    value,
    ttlMs = DEFAULT_CACHE_TTL_MS,
    nowMs = Date.now(),
  } = params;

  if (!cacheKey || ttlMs <= 0) return;

  const expiresAtMs = nowMs + ttlMs;
  const wrappedJson: Record<string, unknown> = {
    __cachedPayload: value as unknown,
  };

  saveToMemoryStore({
    cacheKey,
    taskType,
    modelUsed,
    promptVersion,
    voiceDnaVersion,
    responseJson: wrappedJson,
    createdAtMs: nowMs,
    expiresAtMs,
  });

  if (!isCloudSqlConfigured()) {
    return;
  }

  try {
    const createdAtDate = new Date(nowMs);
    const expiresAtDate = new Date(expiresAtMs);

    await withTransientDbRetry(
      () =>
        db
          .insert(aiCache)
          .values({
            cacheKey,
            taskType,
            modelUsed,
            promptVersion,
            voiceDnaVersion,
            responseJson: wrappedJson,
            createdAt: createdAtDate,
            expiresAt: expiresAtDate,
          })
          .onConflictDoUpdate({
            target: aiCache.cacheKey,
            set: {
              taskType,
              modelUsed,
              promptVersion,
              voiceDnaVersion,
              responseJson: wrappedJson,
              createdAt: createdAtDate,
              expiresAt: expiresAtDate,
            },
          }),
      'setPersistentAiCache:write'
    );

    // Opportunistically prune expired entries on 2% of writes
    if (Math.random() < 0.02) {
      await withTransientDbRetry(
        () => db.delete(aiCache).where(lt(aiCache.expiresAt, createdAtDate)),
        'setPersistentAiCache:prune'
      );
    }
  } catch (err) {
    console.warn('[ai_cache] L2 postgres write skipped:', (err as Error)?.message || err);
  }
}

export interface RunWithAiCacheOptions<T> {
  taskType: string;
  normalizedInput: unknown;
  promptVersion?: string;
  voiceDnaVersion?: string;
  routingProfile?: CachedRoutingProfile;
  ttlMs?: number;
  forceRefresh?: boolean;
  modelUsedHint?: string;
  execute: () => Promise<{ data: T; modelUsed?: string }>;
}

export interface RunWithAiCacheResult<T> {
  data: T;
  cacheKey: string;
  cached: boolean;
  cacheSource?: 'memory' | 'postgres' | 'inflight' | 'fresh';
  modelUsed: string;
  createdAtIso: string;
}

/**
 * Checks persistent `ai_cache` (unless `forceRefresh` is true), deduplicates concurrent
 * identical in-flight calls, runs `execute()` on cache miss, and persists the result.
 */
export async function runWithPersistentAiCache<T>(
  options: RunWithAiCacheOptions<T>
): Promise<RunWithAiCacheResult<T>> {
  const promptVersion = options.promptVersion || 'v1';
  const voiceDnaVersion = options.voiceDnaVersion || 'vdna:off';
  const routingProfile = resolveCurrentAiCacheRoutingProfile(options.routingProfile);
  const cacheKey = buildAiCacheHash({
    taskType: options.taskType,
    normalizedInput: options.normalizedInput,
    promptVersion,
    voiceDnaVersion,
    routingProfile,
  });

  if (!options.forceRefresh) {
    const hit = await getPersistentAiCache<T>(cacheKey);
    if (hit) {
      return {
        data: hit.value,
        cacheKey,
        cached: true,
        cacheSource: hit.source,
        modelUsed: hit.modelUsed,
        createdAtIso: hit.createdAtIso,
      };
    }

    const existingInFlight = inFlightRequests.get(cacheKey) as
      | Promise<RunWithAiCacheResult<T>>
      | undefined;
    if (existingInFlight) {
      const sharedResult = await existingInFlight;
      return {
        ...sharedResult,
        cached: true,
        cacheSource: 'inflight',
      };
    }
  }

  const executionPromise = (async (): Promise<RunWithAiCacheResult<T>> => {
    const result = await options.execute();
    const modelUsed = result.modelUsed || options.modelUsedHint || 'gemini-3.8-flash';
    const nowMs = Date.now();
    await setPersistentAiCache({
      cacheKey,
      taskType: options.taskType,
      modelUsed,
      promptVersion,
      voiceDnaVersion,
      value: result.data,
      ttlMs: options.ttlMs ?? DEFAULT_CACHE_TTL_MS,
      nowMs,
    });
    return {
      data: result.data,
      cacheKey,
      cached: false,
      cacheSource: 'fresh',
      modelUsed,
      createdAtIso: new Date(nowMs).toISOString(),
    };
  })();

  inFlightRequests.set(cacheKey, executionPromise);
  try {
    return await executionPromise;
  } finally {
    inFlightRequests.delete(cacheKey);
  }
}

export function clearMemoryAiCacheForTests(): void {
  memoryStore.clear();
  inFlightRequests.clear();
}
