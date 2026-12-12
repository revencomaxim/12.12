import { Router, type Request } from 'express';
import { and, eq, inArray } from 'drizzle-orm';
import { verifySupabaseToken } from '../lib/supabaseAdmin.ts';
import { db, isCloudSqlConfigured } from '../db/index.ts';
import { studioRecords } from '../db/schema.ts';
import { getOrCreateUser } from '../db/users.ts';
import {
  DEFAULT_IG_METRICS_CACHE_TTL_MS,
  DEFAULT_IG_UNAVAILABLE_RETRY_TTL_MS,
  applyEnrichmentResultPreservingValidViews,
  computeNextRefreshIso,
  extractInstagramShortcode,
  isInstagramMetricCacheFresh,
  mergeIngestedVideoRecord,
  resolveAccurateInstagramPostTimestamp,
  type EnrichedInstagramViewSource,
  type InstagramEnrichedVideoRecord,
  type InstagramVideoIngestInput,
} from '../utils/instagramEnrichmentPipeline.ts';
import {
  DEFAULT_SELF_TEST_SHORTCODE,
  fetchBatchInstagramUrlsViaBrightData,
  fetchProfileReelsDiscoverViaBrightData,
  fetchSingleInstagramPostViaBrightData,
  isBrightDataConfigured,
  runBrightDataSelfTest,
} from '../lib/brightDataInstagram.ts';
import {
  createDailyQuotaMiddleware,
  requireVerifiedAdmin,
  requireVerifiedUserOrGuest,
} from '../middleware/auth.ts';

const IG_VIDEO_METRICS_COLLECTION = 'instagram_video_metrics';
const SHARED_PUBLIC_BUCKET_UID = '__public_ig_metrics__';
const SCHEDULER_INTERVAL_MS = 15 * 60 * 1000; // Check stale (>24h) cached records every 15m
export const MAX_IG_MEMORY_STORE_ENTRIES = 500;

// Bounded process-level LRU cache (also used when Cloud SQL is offline or user is unauthenticated)
const memoryStore = new Map<string, InstagramEnrichedVideoRecord>();

function setMemoryStoreLru(key: string, value: InstagramEnrichedVideoRecord): void {
  if (memoryStore.has(key)) {
    memoryStore.delete(key);
  }
  memoryStore.set(key, value);
  while (memoryStore.size > MAX_IG_MEMORY_STORE_ENTRIES) {
    const oldestKey = memoryStore.keys().next().value;
    if (oldestKey === undefined) break;
    memoryStore.delete(oldestKey);
  }
}

export function getInstagramMemoryStoreSizeForTests(): number {
  return memoryStore.size;
}

export function setInstagramMemoryStoreEntryForTests(
  key: string,
  value: InstagramEnrichedVideoRecord
): void {
  setMemoryStoreLru(key, value);
}

export function clearInstagramMemoryStoreForTests(): void {
  memoryStore.clear();
}

// Active in-flight shortcode locks (prevents duplicate Bright Data triggers/scrapes on double-clicks)
const inFlightKeys = new Set<string>();
const inFlightDiscoverUsers = new Set<string>();
const usernameDiscoverAttemptAt = new Map<string, number>();
const lastErrorByBucket = new Map<string, { message: string; at: number }>();
let schedulerStarted = false;
let startupSelfTestTriggered = false;

function makeStoreKey(bucketUid: string, shortcode: string): string {
  return `${bucketUid}::${shortcode}`;
}

function getConfiguredCacheTtlMs(): number {
  const raw = Number(process.env.INSTAGRAM_ENRICHMENT_TTL_MS);
  if (Number.isFinite(raw) && raw >= 60_000) return Math.round(raw);
  return DEFAULT_IG_METRICS_CACHE_TTL_MS;
}

async function resolveOptionalUserUid(req: Request): Promise<string | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice(7).trim();
  if (!idToken) return null;
  try {
    const decoded = await verifySupabaseToken(idToken);
    return decoded?.uid || null;
  } catch {
    return null;
  }
}

function preferValidViewsRecord(
  primary: InstagramEnrichedVideoRecord,
  shared?: InstagramEnrichedVideoRecord
): InstagramEnrichedVideoRecord {
  if (!shared) return primary;
  const primaryHasValidViews = typeof primary.views === 'number' && primary.views > 0;
  const sharedHasValidViews = typeof shared.views === 'number' && shared.views > 0;
  if (!primaryHasValidViews && sharedHasValidViews) {
    return {
      ...primary,
      views: shared.views,
      viewSource: shared.viewSource,
      views_updated_at: shared.views_updated_at ?? shared.viewsFetchedAt ?? primary.views_updated_at,
      viewsFetchedAt: shared.viewsFetchedAt ?? shared.views_updated_at ?? primary.viewsFetchedAt,
      enrichmentStatus: 'enriched',
    };
  }
  return primary;
}

async function readRecordFromStore(
  bucketUid: string,
  shortcode: string
): Promise<InstagramEnrichedVideoRecord | null> {
  const memKey = makeStoreKey(bucketUid, shortcode);
  const inMem = memoryStore.get(memKey);
  const sharedMem =
    bucketUid !== SHARED_PUBLIC_BUCKET_UID
      ? memoryStore.get(makeStoreKey(SHARED_PUBLIC_BUCKET_UID, shortcode))
      : undefined;

  if (inMem) {
    return preferValidViewsRecord(inMem, sharedMem);
  }

  if (isCloudSqlConfigured() && bucketUid !== SHARED_PUBLIC_BUCKET_UID) {
    try {
      const rows = await db
        .select()
        .from(studioRecords)
        .where(
          and(
            eq(studioRecords.userUid, bucketUid),
            eq(studioRecords.collection, IG_VIDEO_METRICS_COLLECTION),
            eq(studioRecords.recordId, shortcode)
          )
        )
        .limit(1);
      const payload = rows[0]?.payload as unknown as InstagramEnrichedVideoRecord | undefined;
      if (payload && typeof payload.shortcode === 'string') {
        const normalized: InstagramEnrichedVideoRecord = {
          ...payload,
          views_updated_at: payload.views_updated_at ?? payload.viewsFetchedAt ?? null,
          viewsFetchedAt: payload.viewsFetchedAt ?? payload.views_updated_at ?? null,
        };
        const resolved = preferValidViewsRecord(normalized, sharedMem);
        setMemoryStoreLru(memKey, resolved);
        return resolved;
      }
    } catch {
      // non-fatal: fall back to memory cache
    }
  }

  if (sharedMem) return sharedMem;
  return null;
}

export async function readCachedInstagramMetric(
  bucketUid: string,
  shortcode: string
): Promise<InstagramEnrichedVideoRecord | null> {
  const clean = (shortcode || '').trim();
  if (!/^[A-Za-z0-9_-]{5,32}$/.test(clean)) return null;
  return readRecordFromStore(bucketUid, clean);
}

export async function readCachedInstagramPostsByUsername(
  bucketUid: string,
  username: string,
  limit = 30
): Promise<InstagramEnrichedVideoRecord[]> {
  const cleanUser = (username || '').trim().replace(/^@+/, '').toLowerCase();
  if (!cleanUser) return [];
  const byShortcode = new Map<string, InstagramEnrichedVideoRecord>();

  const consider = (rec: InstagramEnrichedVideoRecord, isShared: boolean) => {
    if (!rec || typeof rec.shortcode !== 'string') return;
    if ((rec.username || '').trim().replace(/^@+/, '').toLowerCase() !== cleanUser) return;
    const existing = byShortcode.get(rec.shortcode);
    if (!existing) {
      byShortcode.set(rec.shortcode, rec);
    } else if (!isShared) {
      byShortcode.set(rec.shortcode, preferValidViewsRecord(rec, existing));
    } else {
      byShortcode.set(rec.shortcode, preferValidViewsRecord(existing, rec));
    }
  };

  for (const [key, rec] of memoryStore.entries()) {
    const isShared = key.startsWith(`${SHARED_PUBLIC_BUCKET_UID}::`);
    const belongsToBucket = key.startsWith(`${bucketUid}::`) || isShared;
    if (belongsToBucket) consider(rec, isShared);
  }

  if (byShortcode.size < limit && isCloudSqlConfigured() && bucketUid !== SHARED_PUBLIC_BUCKET_UID) {
    try {
      const rows = await db
        .select()
        .from(studioRecords)
        .where(
          and(
            eq(studioRecords.userUid, bucketUid),
            eq(studioRecords.collection, IG_VIDEO_METRICS_COLLECTION)
          )
        )
        .limit(80);
      for (const row of rows) {
        const rec = row.payload as unknown as InstagramEnrichedVideoRecord;
        if (rec && typeof rec.shortcode === 'string') {
          const normalized: InstagramEnrichedVideoRecord = {
            ...rec,
            views_updated_at: rec.views_updated_at ?? rec.viewsFetchedAt ?? null,
            viewsFetchedAt: rec.viewsFetchedAt ?? rec.views_updated_at ?? null,
          };
          consider(normalized, false);
        }
      }
    } catch {
      // non-fatal
    }
  }

  return Array.from(byShortcode.values())
    .map((rec) => {
      const resolved = resolveAccurateInstagramPostTimestamp(rec.shortcode, rec.takenAt, rec.publishedLabel);
      if (resolved.takenAt !== rec.takenAt || resolved.publishedLabel !== rec.publishedLabel) {
        return { ...rec, takenAt: resolved.takenAt, publishedLabel: resolved.publishedLabel };
      }
      return rec;
    })
    .sort((a, b) => (b.takenAt || 0) - (a.takenAt || 0) || a.shortcode.localeCompare(b.shortcode))
    .slice(0, Math.max(1, limit));
}

export function scheduleUsernameReelsDiscoverIfStale(params: {
  bucketUid: string;
  username: string;
  numOfPosts?: number;
  forceRefresh?: boolean;
}): boolean {
  if (!isBrightDataConfigured()) return false;
  const cleanUser = (params.username || '').trim().replace(/^@+/, '').toLowerCase();
  if (!cleanUser || !/^[A-Za-z0-9._]{2,35}$/.test(cleanUser)) return false;

  const lockKey = `${params.bucketUid}::${cleanUser}`;
  if (inFlightDiscoverUsers.has(lockKey)) return true;

  const ttlMs = getConfiguredCacheTtlMs();
  const lastAt = usernameDiscoverAttemptAt.get(lockKey) || 0;
  if (!params.forceRefresh && lastAt > 0 && Date.now() - lastAt < ttlMs) {
    return false;
  }

  inFlightDiscoverUsers.add(lockKey);
  usernameDiscoverAttemptAt.set(lockKey, Date.now());

  void (async () => {
    try {
      const discovered = await fetchProfileReelsDiscoverViaBrightData(
        cleanUser,
        Math.max(25, Math.min(35, params.numOfPosts ?? 30))
      );
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      for (const bp of discovered.postsByShortcode.values()) {
        if (!bp.shortcode) continue;
        if ((typeof bp.views !== 'number' || bp.views <= 0) && !bp.takenAt) continue;
        const existing = await readRecordFromStore(params.bucketUid, bp.shortcode);
        if (existing?.viewSource === 'user_verified') continue;
        const merged = mergeIngestedVideoRecord(
          {
            shortcode: bp.shortcode,
            url: bp.canonicalUrl || `https://www.instagram.com/reel/${bp.shortcode}/`,
            kind: 'reel',
            username: bp.username || cleanUser,
            isVideo: true,
            title: bp.title,
            caption: bp.caption,
            likeCount: bp.likeCount ?? undefined,
            commentCount: bp.commentCount ?? undefined,
            takenAt: bp.takenAt ?? undefined,
            publishedLabel: bp.publishedLabel,
            thumbnailUrl: bp.thumbnailUrl,
            videoUrl: bp.videoUrl,
          },
          existing,
          nowIso
        );
        if (merged) {
          const updated = applyEnrichmentResultPreservingValidViews(merged, bp, nowMs, ttlMs);
          await persistRecordToStore(params.bucketUid, updated);
        }
      }
    } catch {
      // non-fatal background profile history expansion
    } finally {
      inFlightDiscoverUsers.delete(lockKey);
    }
  })();

  return true;
}

async function readManyRecordsFromStore(
  bucketUid: string,
  shortcodes: string[]
): Promise<Map<string, InstagramEnrichedVideoRecord>> {
  const result = new Map<string, InstagramEnrichedVideoRecord>();
  const cleanCodes = Array.from(
    new Set(shortcodes.map((s) => s.trim()).filter((s) => /^[A-Za-z0-9_-]{5,32}$/.test(s)))
  );
  if (cleanCodes.length === 0) return result;

  const missing: string[] = [];
  for (const sc of cleanCodes) {
    const userMem = memoryStore.get(makeStoreKey(bucketUid, sc));
    const sharedMem =
      bucketUid !== SHARED_PUBLIC_BUCKET_UID
        ? memoryStore.get(makeStoreKey(SHARED_PUBLIC_BUCKET_UID, sc))
        : undefined;
    if (userMem) {
      result.set(sc, preferValidViewsRecord(userMem, sharedMem));
    } else if (sharedMem) {
      result.set(sc, sharedMem);
    } else {
      missing.push(sc);
    }
  }

  if (missing.length > 0 && isCloudSqlConfigured() && bucketUid !== SHARED_PUBLIC_BUCKET_UID) {
    try {
      const rows = await db
        .select()
        .from(studioRecords)
        .where(
          and(
            eq(studioRecords.userUid, bucketUid),
            eq(studioRecords.collection, IG_VIDEO_METRICS_COLLECTION),
            inArray(studioRecords.recordId, missing)
          )
        );
      for (const row of rows) {
        const rec = row.payload as unknown as InstagramEnrichedVideoRecord;
        if (rec && typeof rec.shortcode === 'string') {
          const normalized: InstagramEnrichedVideoRecord = {
            ...rec,
            views_updated_at: rec.views_updated_at ?? rec.viewsFetchedAt ?? null,
            viewsFetchedAt: rec.viewsFetchedAt ?? rec.views_updated_at ?? null,
          };
          const sharedMem = memoryStore.get(
            makeStoreKey(SHARED_PUBLIC_BUCKET_UID, normalized.shortcode)
          );
          const resolved = preferValidViewsRecord(normalized, sharedMem);
          setMemoryStoreLru(makeStoreKey(bucketUid, normalized.shortcode), resolved);
          result.set(normalized.shortcode, resolved);
        }
      }
    } catch {
      // non-fatal
    }
  }

  return result;
}

async function persistRecordToStore(
  bucketUid: string,
  record: InstagramEnrichedVideoRecord
): Promise<void> {
  const synced: InstagramEnrichedVideoRecord = {
    ...record,
    views_updated_at: record.views_updated_at ?? record.viewsFetchedAt ?? null,
    viewsFetchedAt: record.viewsFetchedAt ?? record.views_updated_at ?? null,
  };
  setMemoryStoreLru(makeStoreKey(bucketUid, synced.shortcode), synced);
  // Mirror enriched records in shared public cache so Daily Pulse, Video Radar, Swipe Vault, and Video Analyzer reuse them without extra Bright Data calls
  if (synced.lastBrightDataAttemptAt || (synced.views !== null && synced.views > 0)) {
    setMemoryStoreLru(makeStoreKey(SHARED_PUBLIC_BUCKET_UID, synced.shortcode), synced);
  }

  if (!isCloudSqlConfigured() || bucketUid === SHARED_PUBLIC_BUCKET_UID) {
    return;
  }

  try {
    await getOrCreateUser(bucketUid, `${bucketUid}@users.local`);
    const nowIso = synced.updatedAt || new Date().toISOString();
    await db
      .insert(studioRecords)
      .values({
        userUid: bucketUid,
        collection: IG_VIDEO_METRICS_COLLECTION,
        recordId: synced.shortcode,
        payload: synced as unknown as Record<string, unknown>,
        clientUpdatedAt: nowIso,
      })
      .onConflictDoUpdate({
        target: [studioRecords.userUid, studioRecords.collection, studioRecords.recordId],
        set: {
          payload: synced as unknown as Record<string, unknown>,
          clientUpdatedAt: nowIso,
          updatedAt: new Date(),
        },
      });
  } catch {
    // non-fatal: memory cache remains updated
  }
}

/**
 * Step 2 batch worker: enriches one or more shortcodes in a single Bright Data batch call
 * (`POST /datasets/v3/trigger` when 2+ URLs, or `POST /datasets/v3/scrape` for 1 URL).
 * Never overwrites a previously valid view count with 0 or null if a job fails.
 */
async function runBatchEnrichmentForBucket(
  bucketUid: string,
  targetRecords: InstagramEnrichedVideoRecord[],
  profileUsername?: string
): Promise<void> {
  if (targetRecords.length === 0) return;

  const ttlMs = getConfiguredCacheTtlMs();
  const keysToRelease = targetRecords.map((r) => makeStoreKey(bucketUid, r.shortcode));

  try {
    const batchResult = await fetchBatchInstagramUrlsViaBrightData(
      targetRecords.map((r) => ({
        url: r.url,
        shortcode: r.shortcode,
        kind: r.kind,
        username: r.username || profileUsername || undefined,
      })),
      { profileUsername }
    );

    if (batchResult.errors.length > 0 && batchResult.resultsByShortcode.size === 0) {
      lastErrorByBucket.set(bucketUid, {
        message: batchResult.errors[0],
        at: Date.now(),
      });
    } else if (batchResult.resultsByShortcode.size > 0) {
      lastErrorByBucket.delete(bucketUid);
    }

    const nowMs = Date.now();
    for (const rec of targetRecords) {
      const latest = (await readRecordFromStore(bucketUid, rec.shortcode)) || rec;
      if (latest.viewSource === 'user_verified' && typeof latest.views === 'number' && latest.views > 0) {
        continue;
      }
      const parsed = batchResult.resultsByShortcode.get(rec.shortcode) || null;
      const updated = applyEnrichmentResultPreservingValidViews(latest, parsed, nowMs, ttlMs);
      await persistRecordToStore(bucketUid, updated);
    }

    // Cache any bonus sibling Reels returned by Reels Discover (saves future Bright Data credits for 24h)
    const targetShortcodes = new Set(targetRecords.map((r) => r.shortcode));
    for (const bp of batchResult.bonusPosts) {
      if (!bp.shortcode || targetShortcodes.has(bp.shortcode)) continue;
      if ((typeof bp.views !== 'number' || bp.views <= 0) && !bp.takenAt) continue;
      const existing = await readRecordFromStore(bucketUid, bp.shortcode);
      if (existing?.viewSource === 'user_verified') continue;
      const merged = mergeIngestedVideoRecord(
        {
          shortcode: bp.shortcode,
          url: bp.canonicalUrl || `https://www.instagram.com/reel/${bp.shortcode}/`,
          kind: 'reel',
          username: bp.username,
          isVideo: true,
          title: bp.title,
          caption: bp.caption,
          likeCount: bp.likeCount ?? undefined,
          commentCount: bp.commentCount ?? undefined,
          takenAt: bp.takenAt ?? undefined,
          publishedLabel: bp.publishedLabel,
          thumbnailUrl: bp.thumbnailUrl,
          videoUrl: bp.videoUrl,
        },
        existing,
        new Date(nowMs).toISOString()
      );
      if (merged) {
        const updated = applyEnrichmentResultPreservingValidViews(merged, bp, nowMs, ttlMs);
        await persistRecordToStore(bucketUid, updated);
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'batch error';
    console.warn(`[ig-brightdata] Batch enrichment failed (${targetRecords.length} items): ${msg}`);
    lastErrorByBucket.set(bucketUid, { message: msg, at: Date.now() });
    const nowMs = Date.now();
    for (const rec of targetRecords) {
      const latest = (await readRecordFromStore(bucketUid, rec.shortcode)) || rec;
      const updated = applyEnrichmentResultPreservingValidViews(latest, null, nowMs, ttlMs);
      await persistRecordToStore(bucketUid, updated);
    }
  } finally {
    for (const key of keysToRelease) {
      inFlightKeys.delete(key);
    }
  }
}

/**
 * Step 1 + Step 2 orchestration:
 * - Stores each video's shortcode in the database immediately.
 * - Reads fresh (<24h) cached view counts (respecting `views_updated_at` and `lastBrightDataAttemptAt`).
 * - Batches ALL stale/missing URLs into ONE asynchronous Bright Data call.
 */
export async function ingestAndScheduleInstagramVideos(params: {
  bucketUid: string;
  items: InstagramVideoIngestInput[];
  forceRefresh?: boolean;
  retryMissingViews?: boolean;
  profileUsername?: string;
  triggerEnrichment?: boolean;
}): Promise<{
  records: InstagramEnrichedVideoRecord[];
  queuedCount: number;
}> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const ttlMs = getConfiguredCacheTtlMs();
  const brightDataReady = isBrightDataConfigured();
  const shouldSchedule = params.triggerEnrichment !== false && brightDataReady;

  const dedupedInputs = new Map<string, { input: InstagramVideoIngestInput; shortcode: string }>();
  for (const item of params.items || []) {
    const ext =
      extractInstagramShortcode(item.url, item.kind || (item.isVideo === false ? 'p' : 'reel')) ||
      extractInstagramShortcode(item.shortcode, item.kind || (item.isVideo === false ? 'p' : 'reel'));
    if (ext && !dedupedInputs.has(ext.shortcode)) {
      dedupedInputs.set(ext.shortcode, { input: item, shortcode: ext.shortcode });
    }
  }

  const extractedList = Array.from(dedupedInputs.values());
  const existingMap = await readManyRecordsFromStore(
    params.bucketUid,
    extractedList.map((e) => e.shortcode)
  );

  const records: InstagramEnrichedVideoRecord[] = [];
  const toEnrich: InstagramEnrichedVideoRecord[] = [];

  for (const { input, shortcode } of extractedList) {
    const existing = existingMap.get(shortcode) || null;
    const merged = mergeIngestedVideoRecord(input, existing, nowIso);
    if (!merged) continue;

    const storeKey = makeStoreKey(params.bucketUid, merged.shortcode);
    const alreadyInFlight = inFlightKeys.has(storeKey);
    const isFresh =
      !params.forceRefresh &&
      isInstagramMetricCacheFresh(merged, nowMs, ttlMs, {
        allowRetryIfViewsNull: Boolean(params.retryMissingViews),
      });

    const eligibleForBrightData =
      shouldSchedule &&
      !alreadyInFlight &&
      !isFresh &&
      merged.viewSource !== 'user_verified' &&
      (merged.isVideo || merged.kind === 'reel' || input.isVideo !== false);

    if (eligibleForBrightData) {
      merged.enrichmentStatus = 'pending';
      inFlightKeys.add(storeKey);
      toEnrich.push(merged);
    } else if (!brightDataReady && merged.enrichmentStatus === 'pending') {
      merged.enrichmentStatus = merged.views !== null && merged.views > 0 ? 'enriched' : 'unavailable';
    }

    await persistRecordToStore(params.bucketUid, merged);
    records.push(merged);
  }

  if (toEnrich.length > 0) {
    lastErrorByBucket.delete(params.bucketUid);
    void runBatchEnrichmentForBucket(params.bucketUid, toEnrich, params.profileUsername);
  }

  return { records, queuedCount: toEnrich.length };
}

/**
 * Direct single-link ingestion + enrichment helper for Video Analyzer, Video Radar, and Swipe Vault:
 * 1. Stores shortcode immediately (Step 1).
 * 2. If cache is fresh (<24h) or already attempted via Bright Data within 24h, returns cached result (0 credits spent!).
 * 3. Otherwise calls Bright Data `/scrape` (with 202 async fallback) once and caches with `views_updated_at`.
 */
export async function enrichInstagramLinkImmediately(params: {
  bucketUid: string;
  urlOrShortcode: string;
  forceRefresh?: boolean;
}): Promise<InstagramEnrichedVideoRecord | null> {
  const extracted = extractInstagramShortcode(params.urlOrShortcode);
  if (!extracted) return null;

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const ttlMs = getConfiguredCacheTtlMs();
  const existing = await readRecordFromStore(params.bucketUid, extracted.shortcode);
  const merged = mergeIngestedVideoRecord(
    {
      url: extracted.canonicalUrl,
      shortcode: extracted.shortcode,
      kind: extracted.kind,
      isVideo: extracted.kind === 'reel' ? true : existing?.isVideo,
    },
    existing,
    nowIso
  );
  if (!merged) return null;

  if (!isBrightDataConfigured() && merged.enrichmentStatus === 'pending') {
    merged.enrichmentStatus = merged.views !== null && merged.views > 0 ? 'enriched' : 'unavailable';
  }
  await persistRecordToStore(params.bucketUid, merged);

  if (merged.viewSource === 'user_verified' && typeof merged.views === 'number' && merged.views > 0) {
    return merged;
  }

  const isFresh =
    !params.forceRefresh &&
    isInstagramMetricCacheFresh(merged, nowMs, ttlMs, { allowRetryIfViewsNull: true });
  if (isFresh || !isBrightDataConfigured()) {
    return merged;
  }

  const storeKey = makeStoreKey(params.bucketUid, merged.shortcode);
  if (inFlightKeys.has(storeKey)) {
    return merged;
  }

  inFlightKeys.add(storeKey);
  try {
    const fetched = await fetchSingleInstagramPostViaBrightData(
      merged.url || extracted.canonicalUrl,
      extracted.kind
    );
    const enrichNowMs = Date.now();
    const updated = applyEnrichmentResultPreservingValidViews(
      merged,
      fetched.metadata,
      enrichNowMs,
      ttlMs
    );
    await persistRecordToStore(params.bucketUid, updated);
    if (fetched.bonusPosts) {
      for (const bp of fetched.bonusPosts) {
        if (!bp.shortcode || bp.shortcode === updated.shortcode) continue;
        if (typeof bp.views !== 'number' || bp.views <= 0) continue;
        const ex = await readRecordFromStore(params.bucketUid, bp.shortcode);
        if (ex?.viewSource === 'user_verified') continue;
        const m = mergeIngestedVideoRecord(
          {
            shortcode: bp.shortcode,
            url: bp.canonicalUrl || `https://www.instagram.com/reel/${bp.shortcode}/`,
            kind: 'reel',
            username: bp.username,
            isVideo: true,
            title: bp.title,
            caption: bp.caption,
            likeCount: bp.likeCount ?? undefined,
            commentCount: bp.commentCount ?? undefined,
            takenAt: bp.takenAt ?? undefined,
            publishedLabel: bp.publishedLabel,
            thumbnailUrl: bp.thumbnailUrl,
            videoUrl: bp.videoUrl,
          },
          ex,
          new Date(enrichNowMs).toISOString()
        );
        if (m) {
          await persistRecordToStore(
            params.bucketUid,
            applyEnrichmentResultPreservingValidViews(m, bp, enrichNowMs, ttlMs)
          );
        }
      }
    }
    return updated;
  } finally {
    inFlightKeys.delete(storeKey);
  }
}

/**
 * Persists an authoritative view count (e.g. manual creator entry) into the shortcode metrics cache.
 * Never overwrites a valid view count with 0 or null.
 */
export async function cacheAuthoritativeInstagramViews(params: {
  bucketUid: string;
  shortcode: string;
  views: number | null;
  viewSource: EnrichedInstagramViewSource;
  baseInput?: InstagramVideoIngestInput;
}): Promise<InstagramEnrichedVideoRecord | null> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const ttlMs = getConfiguredCacheTtlMs();
  const existing = await readRecordFromStore(params.bucketUid, params.shortcode);
  const merged = mergeIngestedVideoRecord(
    params.baseInput || { shortcode: params.shortcode },
    existing,
    nowIso
  );
  if (!merged) return null;

  const incomingValid = typeof params.views === 'number' && params.views > 0 ? Math.round(params.views) : null;
  const existingValid = typeof merged.views === 'number' && merged.views > 0 ? merged.views : null;
  const finalViews = incomingValid ?? existingValid;

  const updated: InstagramEnrichedVideoRecord = {
    ...merged,
    views: finalViews,
    viewSource: incomingValid ? params.viewSource : existingValid ? merged.viewSource : null,
    views_updated_at: nowIso,
    viewsFetchedAt: nowIso,
    nextRefreshAt: computeNextRefreshIso(
      nowMs,
      finalViews !== null ? ttlMs : DEFAULT_IG_UNAVAILABLE_RETRY_TTL_MS
    ),
    enrichmentStatus: finalViews !== null ? 'enriched' : 'unavailable',
    updatedAt: nowIso,
  };
  await persistRecordToStore(params.bucketUid, updated);
  return updated;
}

/**
 * Scheduled background refresh loop: checks cached shortcodes older than 24 hours on a schedule
 * and batches them cleanly into a single Bright Data `/trigger` job per bucket.
 */
export function startInstagramEnrichmentScheduler(): void {
  if (schedulerStarted) return;
  schedulerStarted = true;

  const timer = setInterval(() => {
    if (!isBrightDataConfigured()) return;
    const nowMs = Date.now();
    const ttlMs = getConfiguredCacheTtlMs();
    const byBucket = new Map<string, InstagramEnrichedVideoRecord[]>();

    for (const [key, record] of memoryStore.entries()) {
      if (!record.isVideo || record.viewSource === 'user_verified') continue;
      if (inFlightKeys.has(key)) continue;
      if (!isInstagramMetricCacheFresh(record, nowMs, ttlMs)) {
        const sepIdx = key.indexOf('::');
        const bucketUid = sepIdx > 0 ? key.slice(0, sepIdx) : SHARED_PUBLIC_BUCKET_UID;
        if (bucketUid === SHARED_PUBLIC_BUCKET_UID) continue;
        inFlightKeys.add(key);
        const list = byBucket.get(bucketUid) || [];
        list.push(record);
        byBucket.set(bucketUid, list);
      }
    }

    for (const [bucketUid, records] of byBucket.entries()) {
      if (records.length > 0) {
        void runBatchEnrichmentForBucket(bucketUid, records.slice(0, 30));
      }
    }
  }, SCHEDULER_INTERVAL_MS);

  if (typeof timer.unref === 'function') {
    timer.unref();
  }
}

export async function resolveEnrichmentBucket(
  req: Request
): Promise<{ bucketUid: string }> {
  const uid = await resolveOptionalUserUid(req);
  return {
    bucketUid: uid || SHARED_PUBLIC_BUCKET_UID,
  };
}

export function createInstagramEnrichmentRouter(): Router {
  const router = Router();
  startInstagramEnrichmentScheduler();

  // Log Bright Data configuration readiness at startup (never runs unrequested paid probes without trigger, or runs safe check)
  if (!startupSelfTestTriggered) {
    startupSelfTestTriggered = true;
    const startupTimer = setTimeout(() => {
      if (!isBrightDataConfigured()) {
        console.info(
          '[ig-brightdata] BRIGHTDATA_API_KEY is not configured yet. Add BRIGHTDATA_API_KEY in AI Studio Secrets to enable Bright Data Instagram Scraper API enrichment.'
        );
      } else {
        console.info('[ig-brightdata] Bright Data Instagram Scraper API configured (BRIGHTDATA_API_KEY detected).');
      }
    }, 1200);
    if (typeof startupTimer.unref === 'function') {
      startupTimer.unref();
    }
  }

  const brightDataQuotaGuard = createDailyQuotaMiddleware('brightdata');

  // Step 1 + Step 2 batch endpoint: ingests 1 or more Instagram URLs/shortcodes and runs batched Bright Data enrichment
  router.post(
    '/api/instagram/videos/ingest',
    requireVerifiedUserOrGuest,
    brightDataQuotaGuard,
    async (req, res) => {
    try {
      const body = req.body ?? {};
      const rawItems = Array.isArray(body.videos)
        ? body.videos
        : Array.isArray(body.items)
          ? body.items
          : body.url || body.shortcode
            ? [body]
            : [];
      if (rawItems.length === 0) {
        return res.status(400).json({
          error: 'Provide at least one Instagram /reel/{shortcode}/, /reels/{shortcode}/, or /p/{shortcode}/ URL or shortcode.',
        });
      }
      const { bucketUid } = await resolveEnrichmentBucket(req);
      const { records, queuedCount } = await ingestAndScheduleInstagramVideos({
        bucketUid,
        items: rawItems.slice(0, 30) as InstagramVideoIngestInput[],
        forceRefresh: Boolean(body.forceRefresh),
        retryMissingViews: body.retryMissingViews !== false,
        profileUsername: typeof body.profileUsername === 'string' ? body.profileUsername : undefined,
        triggerEnrichment: body.triggerEnrichment !== false,
      });
      return res.json({
        records,
        queuedCount,
        brightDataConfigured: isBrightDataConfigured(),
      });
    } catch {
      return res.status(500).json({ error: 'Could not ingest Instagram video shortcodes.' });
    }
  });

  // Cache-only read endpoint (used on page load & UI hydration — NEVER triggers Bright Data scrapes!)
  router.get('/api/instagram/videos/metrics', async (req, res) => {
    try {
      const rawShortcodes = typeof req.query.shortcodes === 'string' ? req.query.shortcodes : '';
      const shortcodes = rawShortcodes
        .split(',')
        .map((s) => s.trim())
        .filter((s) => /^[A-Za-z0-9_-]{5,32}$/.test(s))
        .slice(0, 40);

      const { bucketUid } = await resolveEnrichmentBucket(req);
      const recordsMap = await readManyRecordsFromStore(bucketUid, shortcodes);
      const metrics: Record<
        string,
        {
          shortcode: string;
          views: number | null;
          viewSource: EnrichedInstagramViewSource;
          views_updated_at: string | null;
          viewsFetchedAt: string | null;
          nextRefreshAt: string | null;
          enrichmentStatus: InstagramEnrichedVideoRecord['enrichmentStatus'];
        }
      > = {};

      let pendingCount = 0;
      for (const sc of shortcodes) {
        const rec = recordsMap.get(sc);
        const isInFlight =
          inFlightKeys.has(makeStoreKey(bucketUid, sc)) ||
          (bucketUid !== SHARED_PUBLIC_BUCKET_UID &&
            inFlightKeys.has(makeStoreKey(SHARED_PUBLIC_BUCKET_UID, sc)));
        if (rec) {
          const effectiveStatus = isInFlight
            ? 'pending'
            : rec.enrichmentStatus === 'pending'
              ? typeof rec.views === 'number' && rec.views > 0
                ? 'enriched'
                : 'unavailable'
              : rec.enrichmentStatus;
          if (effectiveStatus === 'pending') pendingCount += 1;
          metrics[sc] = {
            shortcode: rec.shortcode,
            views: rec.views,
            viewSource: rec.viewSource,
            views_updated_at: rec.views_updated_at ?? rec.viewsFetchedAt ?? null,
            viewsFetchedAt: rec.viewsFetchedAt ?? rec.views_updated_at ?? null,
            nextRefreshAt: rec.nextRefreshAt,
            enrichmentStatus: effectiveStatus,
          };
        } else if (isInFlight) {
          pendingCount += 1;
        }
      }

      const requestedUsername =
        typeof req.query.username === 'string'
          ? req.query.username.trim().replace(/^@+/, '').toLowerCase()
          : '';
      const discoverPending = requestedUsername
        ? inFlightDiscoverUsers.has(`${bucketUid}::${requestedUsername}`)
        : false;
      if (discoverPending && pendingCount === 0) {
        pendingCount = 1;
      }

      const toProxyUrl = (raw: string, kind: 'image' | 'video'): string => {
        if (!raw) return '';
        if (raw.startsWith('/api/')) return raw;
        if (/^https:\/\/[^/]*(?:cdninstagram\.com|fbcdn\.net)\//i.test(raw)) {
          return `/api/board/${kind}-proxy?url=${encodeURIComponent(raw)}`;
        }
        return raw;
      };

      let profilePosts:
        | Array<{
            shortcode: string;
            url: string;
            isVideo: boolean;
            title: string;
            caption: string;
            viewCount: number | null;
            viewSource: EnrichedInstagramViewSource | 'unavailable';
            views_updated_at: string | null;
            viewsFetchedAt: string | null;
            enrichmentStatus: 'pending' | 'enriched' | 'unavailable';
            likeCount: number;
            commentCount: number;
            viewDelta: number;
            likeDelta: number;
            commentDelta: number;
            durationLabel: string;
            takenAt: number;
            publishedLabel: string;
            isPastWeek: boolean;
            thumbnailUrl: string;
            videoUrl: string;
          }>
        | undefined;

      if (requestedUsername) {
        const nowSec = Math.floor(Date.now() / 1000);
        const sevenDaysAgoSec = nowSec - 7 * 86400;
        const cachedUserRecs = await readCachedInstagramPostsByUsername(bucketUid, requestedUsername, 30);
        profilePosts = cachedUserRecs.map((rec) => {
          const validViews = typeof rec.views === 'number' && rec.views > 0 ? rec.views : null;
          const resolvedTime = resolveAccurateInstagramPostTimestamp(
            rec.shortcode,
            rec.takenAt,
            rec.publishedLabel
          );
          return {
            shortcode: rec.shortcode,
            url: rec.url || `https://www.instagram.com/reel/${rec.shortcode}/`,
            isVideo: rec.isVideo !== false,
            title: rec.title || `Reel ${rec.shortcode}`,
            caption: rec.caption || '',
            viewCount: validViews,
            viewSource: validViews !== null && rec.viewSource ? rec.viewSource : 'unavailable',
            views_updated_at: rec.views_updated_at ?? rec.viewsFetchedAt ?? null,
            viewsFetchedAt: rec.viewsFetchedAt ?? rec.views_updated_at ?? null,
            enrichmentStatus: validViews !== null ? 'enriched' : rec.enrichmentStatus || 'unavailable',
            likeCount: rec.likeCount || 0,
            commentCount: rec.commentCount || 0,
            viewDelta: 0,
            likeDelta: 0,
            commentDelta: 0,
            durationLabel: rec.durationLabel || '0:30',
            takenAt: resolvedTime.takenAt,
            publishedLabel: resolvedTime.publishedLabel,
            isPastWeek: resolvedTime.takenAt > 0 && resolvedTime.takenAt >= sevenDaysAgoSec,
            thumbnailUrl: toProxyUrl(rec.thumbnailUrl || '', 'image'),
            videoUrl: toProxyUrl(rec.videoUrl || '', 'video'),
          };
        });
      }

      const recentErr = lastErrorByBucket.get(bucketUid);
      const lastError =
        recentErr && Date.now() - recentErr.at < 10 * 60_000 ? recentErr.message : null;

      return res.json({
        metrics,
        ...(profilePosts ? { profilePosts } : {}),
        pendingCount,
        brightDataConfigured: isBrightDataConfigured(),
        lastError,
      });
    } catch {
      return res.status(500).json({ error: 'Could not load cached Instagram video metrics.' });
    }
  });

  // Explicit batched background refresh for stored shortcodes (respects 24h credit-protection cooldown unless forceRefresh=true)
  router.post(
    '/api/instagram/videos/refresh',
    requireVerifiedUserOrGuest,
    brightDataQuotaGuard,
    async (req, res) => {
    try {
      const rawCodes = Array.isArray(req.body?.shortcodes) ? req.body.shortcodes : [];
      const shortcodes = rawCodes
        .map((s: unknown) => String(s || '').trim())
        .filter((s: string) => /^[A-Za-z0-9_-]{5,32}$/.test(s))
        .slice(0, 30);
      if (shortcodes.length === 0) {
        return res.status(400).json({ error: 'Provide at least one shortcode to refresh.' });
      }
      if (!isBrightDataConfigured()) {
        return res.json({ queuedCount: 0, brightDataConfigured: false });
      }

      const forceRefresh = Boolean(req.body?.forceRefresh);
      const nowMs = Date.now();
      const ttlMs = getConfiguredCacheTtlMs();
      const { bucketUid } = await resolveEnrichmentBucket(req);
      const existingMap = await readManyRecordsFromStore(bucketUid, shortcodes);
      const toEnrich: InstagramEnrichedVideoRecord[] = [];

      for (const sc of shortcodes) {
        const rec = existingMap.get(sc);
        if (!rec || !rec.isVideo || rec.viewSource === 'user_verified') continue;
        const storeKey = makeStoreKey(bucketUid, sc);
        if (inFlightKeys.has(storeKey)) continue;
        if (!forceRefresh && isInstagramMetricCacheFresh(rec, nowMs, ttlMs)) continue;
        rec.enrichmentStatus = 'pending';
        inFlightKeys.add(storeKey);
        await persistRecordToStore(bucketUid, rec);
        toEnrich.push(rec);
      }

      if (toEnrich.length > 0) {
        void runBatchEnrichmentForBucket(bucketUid, toEnrich);
      }

      return res.json({
        queuedCount: toEnrich.length,
        brightDataConfigured: true,
      });
    } catch {
      return res.status(500).json({ error: 'Could not schedule background refresh.' });
    }
  });

  // Live single-Reel verification endpoint for Bright Data API (never logs or exposes BRIGHTDATA_API_KEY)
  const handleBrightDataTest = async (req: Request, res: any) => {
    try {
      const profileParam = typeof req.query.profile === 'string' ? req.query.profile.trim() : '';
      const snapshotParam = typeof req.query.snapshot === 'string' ? req.query.snapshot.trim() : '';
      const rawInput =
        typeof req.query.shortcode === 'string'
          ? req.query.shortcode
          : typeof req.query.url === 'string'
            ? req.query.url
            : DEFAULT_SELF_TEST_SHORTCODE;
      const extracted = extractInstagramShortcode(rawInput);
      const shortcode = extracted?.shortcode || DEFAULT_SELF_TEST_SHORTCODE;
      const kind: 'reel' | 'p' = req.query.kind === 'p' ? 'p' : 'reel';
      const result = await runBrightDataSelfTest(
        shortcode,
        kind,
        profileParam || undefined,
        snapshotParam || undefined
      );
      return res.json(result);
    } catch {
      return res.status(500).json({
        brightDataConfigured: isBrightDataConfigured(),
        metadataResolved: false,
        error: 'Bright Data Instagram test failed.',
      });
    }
  };

  // Fetch live public Reel/Post results (views, likes, comments) for a single linked published Reel URL
  // Reuses Bright Data single-post enrichment and respects the 24-hour cache cooldown unless forceRefresh=true.
  router.post(
    '/api/instagram/videos/fetch-single',
    requireVerifiedUserOrGuest,
    brightDataQuotaGuard,
    async (req, res) => {
    try {
      const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
      const forceRefresh = Boolean(req.body?.forceRefresh);
      const extracted = extractInstagramShortcode(rawUrl);
      if (!extracted) {
        return res.status(400).json({
          ok: false,
          error:
            'Enter a valid public Instagram Reel or Post URL (e.g. https://www.instagram.com/reel/SHORTCODE/).',
        });
      }

      const { bucketUid } = await resolveEnrichmentBucket(req);
      const nowMs = Date.now();
      const ttlMs = getConfiguredCacheTtlMs();
      const existingBefore = await readRecordFromStore(bucketUid, extracted.shortcode);
      const wasCachedFresh =
        Boolean(existingBefore) &&
        !forceRefresh &&
        isInstagramMetricCacheFresh(existingBefore!, nowMs, ttlMs, { allowRetryIfViewsNull: true });

      const record = await enrichInstagramLinkImmediately({
        bucketUid,
        urlOrShortcode: extracted.canonicalUrl,
        forceRefresh,
      });

      if (!record) {
        return res.status(404).json({
          ok: false,
          error: 'Could not resolve that Instagram URL. Confirm the Reel is public and try again.',
        });
      }

      const views = typeof record.views === 'number' && record.views > 0 ? record.views : null;
      const likes = typeof record.likeCount === 'number' && record.likeCount > 0 ? record.likeCount : null;
      const comments =
        typeof record.commentCount === 'number' && record.commentCount > 0
          ? record.commentCount
          : null;
      const hasAnyMetric = views !== null || likes !== null || comments !== null;

      return res.json({
        ok: hasAnyMetric,
        shortcode: record.shortcode,
        url: record.url || extracted.canonicalUrl,
        views,
        likes,
        comments,
        viewSource: record.viewSource,
        viewsUpdatedAt: record.views_updated_at ?? record.viewsFetchedAt ?? new Date().toISOString(),
        fromCache: wasCachedFresh,
        enrichmentStatus: record.enrichmentStatus,
        brightDataConfigured: isBrightDataConfigured(),
        message: hasAnyMetric
          ? wasCachedFresh
            ? 'Loaded verified Reel metrics from 24h cache.'
            : 'Live Reel metrics pulled via Bright Data.'
          : isBrightDataConfigured()
            ? 'No public metrics returned yet—make sure this Reel is public or enter metrics manually.'
            : 'Live Reel fetcher is not configured on this server—enter your views, likes, or saves manually.',
      });
    } catch {
      return res.status(500).json({
        ok: false,
        error: 'Could not fetch live results for this Instagram Reel right now.',
      });
    }
  });

  router.get('/api/instagram/brightdata/test', requireVerifiedAdmin, handleBrightDataTest);
  router.get('/api/instagram/proxy/test', requireVerifiedAdmin, handleBrightDataTest);

  return router;
}
