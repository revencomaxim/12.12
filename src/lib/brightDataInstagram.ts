/**
 * Official Bright Data Instagram Scraper API (Datasets v3) client.
 *
 * Security & Credit Rules:
 * - Uses ONE server-side environment secret: `BRIGHTDATA_API_KEY`.
 * - NEVER logs `BRIGHTDATA_API_KEY` or raw `Authorization` headers.
 * - Rejects non-Instagram hosts via `resolveBrightDataInstagramTarget` (SSRF-safe).
 * - Single URLs use `POST /datasets/v3/scrape?dataset_id=...&format=json` with 202 `snapshot_id` fallback.
 * - Batch URLs (2+) ALWAYS batch into `POST /datasets/v3/trigger?dataset_id=...&format=json` and poll
 *   `GET /datasets/v3/progress/{snapshot_id}` every 6s until `"ready"`, then download `/snapshot/{snapshot_id}?format=json`.
 */

import {
  BRIGHTDATA_API_BASE_URL,
  BRIGHTDATA_DATASET_POST,
  BRIGHTDATA_DATASET_PROFILE,
  BRIGHTDATA_DATASET_REEL,
  parseBrightDataInstagramPostItem,
  parseBrightDataInstagramProfileItem,
  parseBrightDataResponseItems,
  resolveBrightDataInstagramTarget,
  type BrightDataDatasetId,
  type ParsedBrightDataProfileData,
  type ParsedInstagramSinglePostMetadata,
} from '../utils/instagramEnrichmentPipeline.ts';

export const DEFAULT_SELF_TEST_SHORTCODE = 'DgmcXF4OAJC';

const SYNC_SCRAPE_TIMEOUT_MS = 75_000;
const PROGRESS_POLL_INTERVAL_MS = 6_000;
const MAX_POLL_WAIT_MS = 240_000;
const REQUEST_TIMEOUT_MS = 25_000;

export function getBrightDataApiKey(): string {
  return (process.env.BRIGHTDATA_API_KEY || '').trim();
}

export function isBrightDataConfigured(): boolean {
  return getBrightDataApiKey().length > 0;
}

function buildAuthHeaders(apiKey: string): Record<string, string> {
  return {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface BrightDataPollResult {
  status: 'ready' | 'failed' | 'canceled' | 'timeout' | 'error';
  items: Record<string, any>[];
  detail?: string;
}

/**
 * Polls `GET /datasets/v3/progress/{snapshot_id}` every 6 seconds until `status === "ready"`,
 * aborting cleanly on `"failed"` or `"canceled"`, then downloads `/snapshot/{snapshot_id}?format=json`.
 */
export async function pollBrightDataSnapshot(
  snapshotId: string,
  apiKey: string = getBrightDataApiKey(),
  options?: {
    pollIntervalMs?: number;
    maxWaitMs?: number;
  }
): Promise<BrightDataPollResult> {
  const cleanId = (snapshotId || '').trim();
  if (!cleanId || !/^[A-Za-z0-9_-]{4,120}$/.test(cleanId)) {
    return { status: 'error', items: [], detail: 'Invalid Bright Data snapshot_id' };
  }
  if (!apiKey) {
    return { status: 'error', items: [], detail: 'BRIGHTDATA_API_KEY is not configured' };
  }

  const pollIntervalMs = Math.max(5_000, Math.min(10_000, options?.pollIntervalMs ?? PROGRESS_POLL_INTERVAL_MS));
  const maxWaitMs = options?.maxWaitMs ?? MAX_POLL_WAIT_MS;
  const startedAt = Date.now();
  const headers = buildAuthHeaders(apiKey);

  while (Date.now() - startedAt < maxWaitMs) {
    try {
      const progressResp = await fetch(
        `${BRIGHTDATA_API_BASE_URL}/progress/${encodeURIComponent(cleanId)}`,
        {
          method: 'GET',
          headers,
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        }
      );

      if (!progressResp.ok) {
        if (progressResp.status === 401 || progressResp.status === 403) {
          return {
            status: 'error',
            items: [],
            detail: `Bright Data rejected credentials (HTTP ${progressResp.status})`,
          };
        }
        await delay(pollIntervalMs);
        continue;
      }

      const progressData = (await progressResp.json().catch(() => null)) as
        | { status?: string; message?: string; error?: string }
        | null;
      const status = String(progressData?.status || '').toLowerCase();

      if (status === 'ready') {
        const snapshotResp = await fetch(
          `${BRIGHTDATA_API_BASE_URL}/snapshot/${encodeURIComponent(cleanId)}?format=json`,
          {
            method: 'GET',
            headers,
            signal: AbortSignal.timeout(45_000),
          }
        );
        if (!snapshotResp.ok) {
          return {
            status: 'error',
            items: [],
            detail: `Snapshot download failed (HTTP ${snapshotResp.status})`,
          };
        }
        const rawText = await snapshotResp.text();
        const items = parseBrightDataResponseItems(rawText);
        return { status: 'ready', items };
      }

      if (status === 'failed' || status === 'canceled') {
        return {
          status,
          items: [],
          detail: progressData?.message || progressData?.error || `Bright Data snapshot ${status}`,
        };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'poll error';
      console.warn(`[ig-brightdata] progress poll error snapshot=${cleanId}: ${msg}`);
    }

    await delay(pollIntervalMs);
  }

  return {
    status: 'timeout',
    items: [],
    detail: `Bright Data snapshot ${cleanId} did not finish within ${Math.round(maxWaitMs / 1000)}s`,
  };
}

export interface BrightDataSinglePostResult {
  configured: boolean;
  httpStatus: number | null;
  mode: 'sync_200' | 'async_202' | 'unconfigured' | 'invalid_url' | 'error';
  snapshotId: string | null;
  metadata: ParsedInstagramSinglePostMetadata | null;
  bonusPosts?: ParsedInstagramSinglePostMetadata[];
  detail?: string;
  rawDiagnostics?: {
    itemCount: number;
    keys: string[];
    numericAndViewFields: Record<string, unknown>;
  } | null;
}

function summarizeBrightDataItemFields(items: Record<string, any>[]): BrightDataSinglePostResult['rawDiagnostics'] {
  const first = items[0];
  if (!first || typeof first !== 'object') {
    return { itemCount: items.length, keys: [], numericAndViewFields: {} };
  }
  const keys = Object.keys(first).slice(0, 80);
  const numericAndViewFields: Record<string, unknown> = {};
  for (const k of keys) {
    const v = first[k];
    if (
      typeof v === 'number' ||
      typeof v === 'boolean' ||
      /view|play|count|type|error|warn|like|comment|reel|video/i.test(k)
    ) {
      numericAndViewFields[k] = typeof v === 'string' ? v.slice(0, 120) : v;
    }
  }
  return { itemCount: items.length, keys, numericAndViewFields };
}

/**
 * Single-Video / Single-Post Enrichment:
 * Calls `POST https://api.brightdata.com/datasets/v3/scrape?dataset_id={DATASET_ID}&format=json`
 * with body `[{"url": "<full_instagram_url>"}]`.
 * - HTTP 200: parses JSON array immediately.
 * - HTTP 202: hands `snapshot_id` to `pollBrightDataSnapshot`.
 */
export async function fetchSingleInstagramPostViaBrightData(
  urlOrShortcode: string,
  fallbackKind: 'reel' | 'p' = 'reel'
): Promise<BrightDataSinglePostResult> {
  const apiKey = getBrightDataApiKey();
  if (!apiKey) {
    return {
      configured: false,
      httpStatus: null,
      mode: 'unconfigured',
      snapshotId: null,
      metadata: null,
      detail: 'BRIGHTDATA_API_KEY is not configured.',
    };
  }

  const target = resolveBrightDataInstagramTarget(urlOrShortcode, fallbackKind);
  if (!target || target.kind === 'profile') {
    return {
      configured: true,
      httpStatus: null,
      mode: 'invalid_url',
      snapshotId: null,
      metadata: null,
      detail: 'Invalid Instagram Reel or Post URL.',
    };
  }

  try {
    const endpoint = `${BRIGHTDATA_API_BASE_URL}/scrape?dataset_id=${encodeURIComponent(target.datasetId)}&format=json`;
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: buildAuthHeaders(apiKey),
      body: JSON.stringify([{ url: target.canonicalUrl }]),
      signal: AbortSignal.timeout(SYNC_SCRAPE_TIMEOUT_MS),
    });

    const rawText = await resp.text();

    if (resp.status === 200) {
      const items = parseBrightDataResponseItems(rawText);
      let parsed =
        items
          .map((it) => parseBrightDataInstagramPostItem(it, target.shortcode))
          .find((p) => Boolean(p)) || null;
      let snapshotIdUsed: string | null = null;
      let bonusPosts: ParsedInstagramSinglePostMetadata[] | undefined;

      // Single-URL /reel/ endpoints often omit public views; fall back to creator's Reels grid via discover_by=url
      if (parsed && parsed.views === null && parsed.username && target.kind !== 'p') {
        const discovered = await fetchProfileReelsDiscoverViaBrightData(parsed.username, 20);
        if (discovered.snapshotId) snapshotIdUsed = discovered.snapshotId;
        const match = target.shortcode ? discovered.postsByShortcode.get(target.shortcode) : undefined;
        if (match) {
          parsed = {
            ...parsed,
            views: match.views ?? parsed.views,
            likeCount: match.likeCount ?? parsed.likeCount,
            commentCount: match.commentCount ?? parsed.commentCount,
            videoUrl: match.videoUrl || parsed.videoUrl,
            thumbnailUrl: match.thumbnailUrl || parsed.thumbnailUrl,
            caption: match.caption || parsed.caption,
            title: match.title || parsed.title,
            takenAt: match.takenAt ?? parsed.takenAt,
          };
        }
        if (discovered.postsByShortcode.size > 0) {
          bonusPosts = Array.from(discovered.postsByShortcode.values());
        }
      }

      return {
        configured: true,
        httpStatus: 200,
        mode: snapshotIdUsed ? 'async_202' : 'sync_200',
        snapshotId: snapshotIdUsed,
        metadata: parsed,
        bonusPosts,
        rawDiagnostics: summarizeBrightDataItemFields(items),
      };
    }

    if (resp.status === 202) {
      let snapshotId: string | null = null;
      try {
        const accepted = JSON.parse(rawText) as { snapshot_id?: string };
        snapshotId = typeof accepted?.snapshot_id === 'string' ? accepted.snapshot_id.trim() : null;
      } catch {
        snapshotId = null;
      }
      if (!snapshotId) {
        return {
          configured: true,
          httpStatus: 202,
          mode: 'error',
          snapshotId: null,
          metadata: null,
          detail: 'Bright Data returned 202 without snapshot_id.',
        };
      }

      const polled = await pollBrightDataSnapshot(snapshotId, apiKey);
      let parsed =
        polled.items
          .map((it) => parseBrightDataInstagramPostItem(it, target.shortcode))
          .find((p) => Boolean(p)) || null;
      let bonusPosts: ParsedInstagramSinglePostMetadata[] | undefined;

      if (parsed && parsed.views === null && parsed.username && target.kind !== 'p') {
        const discovered = await fetchProfileReelsDiscoverViaBrightData(parsed.username, 20);
        const match = target.shortcode ? discovered.postsByShortcode.get(target.shortcode) : undefined;
        if (match && match.views !== null) {
          parsed = { ...parsed, views: match.views };
        }
        if (discovered.postsByShortcode.size > 0) {
          bonusPosts = Array.from(discovered.postsByShortcode.values());
        }
      }

      return {
        configured: true,
        httpStatus: 202,
        mode: polled.status === 'ready' ? 'async_202' : 'error',
        snapshotId,
        metadata: parsed,
        bonusPosts,
        detail: polled.detail,
        rawDiagnostics: summarizeBrightDataItemFields(polled.items),
      };
    }

    const errorSnippet = rawText.replace(/\s+/g, ' ').trim().slice(0, 300);
    console.warn(
      `[ig-brightdata] /scrape (${target.datasetId}) HTTP ${resp.status}: ${errorSnippet || 'no body'}`
    );
    return {
      configured: true,
      httpStatus: resp.status,
      mode: 'error',
      snapshotId: null,
      metadata: null,
      detail: `Bright Data /scrape returned HTTP ${resp.status}${errorSnippet ? `: ${errorSnippet}` : ''}`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'request error';
    return {
      configured: true,
      httpStatus: null,
      mode: 'error',
      snapshotId: null,
      metadata: null,
      detail: msg,
    };
  }
}

export interface BrightDataProfileResult {
  configured: boolean;
  httpStatus: number | null;
  profile: ParsedBrightDataProfileData | null;
  detail?: string;
}

/**
 * Fetches an Instagram profile via Bright Data Profile Scraper (`gd_l1vikfch901nx3by4`)
 * using sync `/scrape` with 202 `snapshot_id` async polling fallback.
 */
export async function fetchInstagramProfileViaBrightData(
  profileUrlOrHandle: string
): Promise<BrightDataProfileResult> {
  const apiKey = getBrightDataApiKey();
  if (!apiKey) {
    return { configured: false, httpStatus: null, profile: null, detail: 'BRIGHTDATA_API_KEY is not configured.' };
  }

  const target = resolveBrightDataInstagramTarget(profileUrlOrHandle);
  if (!target || target.kind !== 'profile') {
    return { configured: true, httpStatus: null, profile: null, detail: 'Invalid Instagram profile handle or URL.' };
  }

  try {
    const endpoint = `${BRIGHTDATA_API_BASE_URL}/scrape?dataset_id=${encodeURIComponent(BRIGHTDATA_DATASET_PROFILE)}&format=json`;
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: buildAuthHeaders(apiKey),
      body: JSON.stringify([{ url: target.canonicalUrl }]),
      signal: AbortSignal.timeout(SYNC_SCRAPE_TIMEOUT_MS),
    });
    const rawText = await resp.text();

    let items: Record<string, any>[] = [];
    if (resp.status === 200) {
      items = parseBrightDataResponseItems(rawText);
    } else if (resp.status === 202) {
      let snapshotId = '';
      try {
        const accepted = JSON.parse(rawText) as { snapshot_id?: string };
        snapshotId = typeof accepted?.snapshot_id === 'string' ? accepted.snapshot_id.trim() : '';
      } catch {
        snapshotId = '';
      }
      if (snapshotId) {
        const polled = await pollBrightDataSnapshot(snapshotId, apiKey);
        items = polled.items;
      }
    } else {
      const errorSnippet = rawText.replace(/\s+/g, ' ').trim().slice(0, 300);
      console.warn(
        `[ig-brightdata] profile /scrape (${BRIGHTDATA_DATASET_PROFILE}) HTTP ${resp.status}: ${errorSnippet || 'no body'}`
      );
      return {
        configured: true,
        httpStatus: resp.status,
        profile: null,
        detail: `Bright Data profile /scrape returned HTTP ${resp.status}${errorSnippet ? `: ${errorSnippet}` : ''}`,
      };
    }

    const parsedProfile =
      items.map((it) => parseBrightDataInstagramProfileItem(it)).find((p) => Boolean(p)) || null;
    return {
      configured: true,
      httpStatus: resp.status,
      profile: parsedProfile,
    };
  } catch (err) {
    return {
      configured: true,
      httpStatus: null,
      profile: null,
      detail: err instanceof Error ? err.message : 'profile fetch failed',
    };
  }
}

export interface BrightDataDiscoverReelsResult {
  configured: boolean;
  snapshotId: string | null;
  postsByShortcode: Map<string, ParsedInstagramSinglePostMetadata>;
  error?: string;
}

/**
 * Discovers a creator's public Reels grid via Bright Data Reels Scraper:
 *   `POST /datasets/v3/trigger?dataset_id=gd_lyclm20il4r5helnj&type=discover_new&discover_by=url&format=json`
 * Unlike single-URL `/reel/` queries where Instagram hides logged-out view counts,
 * `discover_by=url` scrapes the profile `/reels/` grid and returns real `views` & `video_play_count`.
 */
export async function fetchProfileReelsDiscoverViaBrightData(
  usernameOrUrl: string,
  numOfPosts: number = 18
): Promise<BrightDataDiscoverReelsResult> {
  const postsByShortcode = new Map<string, ParsedInstagramSinglePostMetadata>();
  const apiKey = getBrightDataApiKey();
  if (!apiKey) {
    return { configured: false, snapshotId: null, postsByShortcode, error: 'BRIGHTDATA_API_KEY is not configured.' };
  }

  const target = resolveBrightDataInstagramTarget(usernameOrUrl);
  const cleanUsername =
    target?.kind === 'profile' && target.username
      ? target.username
      : usernameOrUrl.trim().replace(/^@+/, '').toLowerCase();
  if (!cleanUsername || !/^[A-Za-z0-9._]{2,35}$/.test(cleanUsername)) {
    return { configured: true, snapshotId: null, postsByShortcode, error: 'Invalid Instagram username for Reels discover.' };
  }

  const profileUrl = `https://www.instagram.com/${cleanUsername}/`;
  const triggerEndpoint = `${BRIGHTDATA_API_BASE_URL}/trigger?dataset_id=${encodeURIComponent(BRIGHTDATA_DATASET_REEL)}&type=discover_new&discover_by=url&format=json`;
  const headers = buildAuthHeaders(apiKey);
  const cappedPosts = Math.max(6, Math.min(40, Math.round(numOfPosts)));

  try {
    let triggerResp = await fetch(triggerEndpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify([{ url: profileUrl, num_of_posts: cappedPosts }]),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    // If Bright Data rejects num_of_posts schema on any account tier, retry cleanly with plain URL input
    if (triggerResp.status === 400) {
      triggerResp = await fetch(triggerEndpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify([{ url: profileUrl }]),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    }

    if (!triggerResp.ok) {
      const errSnippet = (await triggerResp.text().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 240);
      console.warn(`[ig-brightdata] Reels discover /trigger (${cleanUsername}) HTTP ${triggerResp.status}: ${errSnippet}`);
      return {
        configured: true,
        snapshotId: null,
        postsByShortcode,
        error: `Bright Data Reels discover returned HTTP ${triggerResp.status}${errSnippet ? `: ${errSnippet}` : ''}`,
      };
    }

    const triggerPayload = (await triggerResp.json().catch(() => null)) as { snapshot_id?: string } | null;
    const snapshotId = typeof triggerPayload?.snapshot_id === 'string' ? triggerPayload.snapshot_id.trim() : '';
    if (!snapshotId) {
      return {
        configured: true,
        snapshotId: null,
        postsByShortcode,
        error: 'Bright Data Reels discover did not return snapshot_id.',
      };
    }

    const polled = await pollBrightDataSnapshot(snapshotId, apiKey);
    if (polled.status !== 'ready') {
      return {
        configured: true,
        snapshotId,
        postsByShortcode,
        error: polled.detail || `Bright Data Reels discover snapshot ${snapshotId} ended with ${polled.status}`,
      };
    }

    for (const rawItem of polled.items) {
      const parsed = parseBrightDataInstagramPostItem(rawItem);
      if (parsed?.shortcode) {
        postsByShortcode.set(parsed.shortcode, {
          ...parsed,
          username: parsed.username || cleanUsername,
        });
      }
    }

    return { configured: true, snapshotId, postsByShortcode };
  } catch (err) {
    return {
      configured: true,
      snapshotId: null,
      postsByShortcode,
      error: err instanceof Error ? err.message : 'Bright Data Reels discover failed',
    };
  }
}

export interface BrightDataBatchRequestItem {
  url?: string;
  shortcode?: string;
  kind?: 'reel' | 'p';
  username?: string;
}

export interface BrightDataBatchResult {
  configured: boolean;
  resultsByShortcode: Map<string, ParsedInstagramSinglePostMetadata>;
  bonusPosts: ParsedInstagramSinglePostMetadata[];
  snapshotIds: string[];
  batchTriggerCount: number;
  syncScrapeCount: number;
  errors: string[];
}

/**
 * Batch Enrichment (Sync Live Now / Video Radar / Swipe Vault):
 * - Groups Reels with a known `username` into ONE `discover_by=url` async batch per creator
 *   (which populates real `views` / `video_play_count` from Instagram's `/reels/` grid).
 * - Batches any remaining URLs (2+) into ONE `POST /datasets/v3/trigger?dataset_id=...&format=json` call
 *   per dataset ID, or `/scrape` (with 202 fallback) if only 1 URL remains.
 * - If any returned Reel lacks `views` and reveals a `username`, runs `discover_by=url` once per creator.
 */
export async function fetchBatchInstagramUrlsViaBrightData(
  rawItems: BrightDataBatchRequestItem[],
  options?: { profileUsername?: string }
): Promise<BrightDataBatchResult> {
  const resultsByShortcode = new Map<string, ParsedInstagramSinglePostMetadata>();
  const bonusPostsMap = new Map<string, ParsedInstagramSinglePostMetadata>();
  const snapshotIds: string[] = [];
  const errors: string[] = [];
  let batchTriggerCount = 0;
  let syncScrapeCount = 0;

  const apiKey = getBrightDataApiKey();
  if (!apiKey) {
    return {
      configured: false,
      resultsByShortcode,
      bonusPosts: [],
      snapshotIds,
      batchTriggerCount,
      syncScrapeCount,
      errors: ['BRIGHTDATA_API_KEY is not configured.'],
    };
  }

  const defaultUsername = (options?.profileUsername || '').trim().replace(/^@+/, '').toLowerCase();

  // Deduplicate inputs and split between creator-grouped Reels vs standalone URLs
  const byCreatorReels = new Map<string, Map<string, { canonicalUrl: string; shortcode: string }>>();
  const standaloneItems: Array<{
    datasetId: BrightDataDatasetId;
    canonicalUrl: string;
    shortcode: string;
  }> = [];
  const seenShortcodes = new Set<string>();

  for (const item of rawItems) {
    const fallbackKind = item.kind === 'p' ? 'p' : 'reel';
    const target = resolveBrightDataInstagramTarget(item.url || item.shortcode || '', fallbackKind);
    if (!target || target.kind === 'profile' || !target.shortcode) continue;
    if (seenShortcodes.has(target.shortcode)) continue;
    seenShortcodes.add(target.shortcode);

    const itemUser = (item.username || defaultUsername || '').trim().replace(/^@+/, '').toLowerCase();
    const isValidUser = /^[A-Za-z0-9._]{2,35}$/.test(itemUser);

    if (target.kind !== 'p' && isValidUser) {
      let userBucket = byCreatorReels.get(itemUser);
      if (!userBucket) {
        userBucket = new Map();
        byCreatorReels.set(itemUser, userBucket);
      }
      userBucket.set(target.shortcode, {
        canonicalUrl: target.canonicalUrl,
        shortcode: target.shortcode,
      });
    } else {
      const datasetId =
        target.kind === 'p' ? BRIGHTDATA_DATASET_POST : BRIGHTDATA_DATASET_REEL;
      standaloneItems.push({
        datasetId,
        canonicalUrl: target.canonicalUrl,
        shortcode: target.shortcode,
      });
    }
  }

  // Only route creators with >=2 pending Reels (or matching profileUsername) to Reels Discover;
  // single-Reel unknown items can run standard /scrape first (which itself falls back to discover if views=null)
  const creatorsToDiscover = new Set<string>();
  for (const [uname, bucket] of byCreatorReels.entries()) {
    if (bucket.size >= 2 || (defaultUsername && uname === defaultUsername)) {
      creatorsToDiscover.add(uname);
    } else {
      for (const entry of bucket.values()) {
        standaloneItems.push({
          datasetId: BRIGHTDATA_DATASET_REEL,
          canonicalUrl: entry.canonicalUrl,
          shortcode: entry.shortcode,
        });
      }
    }
  }

  const grouped = new Map<
    BrightDataDatasetId,
    Map<string, { canonicalUrl: string; shortcode: string }>
  >();
  for (const st of standaloneItems) {
    let bucket = grouped.get(st.datasetId);
    if (!bucket) {
      bucket = new Map();
      grouped.set(st.datasetId, bucket);
    }
    bucket.set(st.shortcode, { canonicalUrl: st.canonicalUrl, shortcode: st.shortcode });
  }

  if (creatorsToDiscover.size === 0 && grouped.size === 0) {
    return {
      configured: true,
      resultsByShortcode,
      bonusPosts: [],
      snapshotIds,
      batchTriggerCount,
      syncScrapeCount,
      errors,
    };
  }

  const revealedUsernamesFallback = new Set<string>();

  await Promise.all([
    // 1. Profile Reels Discover batches (1 call per creator -> gets ALL real view counts!)
    ...Array.from(creatorsToDiscover).map(async (uname) => {
      batchTriggerCount += 1;
      const requested = byCreatorReels.get(uname)?.size || 6;
      const discovered = await fetchProfileReelsDiscoverViaBrightData(
        uname,
        Math.max(30, requested + 10)
      );
      if (discovered.snapshotId) snapshotIds.push(discovered.snapshotId);
      if (discovered.error) errors.push(discovered.error);
      for (const [sc, parsed] of discovered.postsByShortcode.entries()) {
        bonusPostsMap.set(sc, parsed);
        if (byCreatorReels.get(uname)?.has(sc)) {
          resultsByShortcode.set(sc, parsed);
        }
      }
    }),

    // 2. Standalone dataset batches (/scrape for 1 URL, /trigger for 2+ URLs)
    ...Array.from(grouped.entries()).map(async ([datasetId, entriesMap]) => {
      const entries = Array.from(entriesMap.values());
      if (entries.length === 1) {
        syncScrapeCount += 1;
        const single = entries[0];
        const res = await fetchSingleInstagramPostViaBrightData(
          single.canonicalUrl,
          datasetId === BRIGHTDATA_DATASET_POST ? 'p' : 'reel'
        );
        if (res.snapshotId) snapshotIds.push(res.snapshotId);
        if (res.metadata) {
          resultsByShortcode.set(res.metadata.shortcode || single.shortcode, res.metadata);
        } else if (res.detail) {
          errors.push(res.detail);
        }
        if (res.bonusPosts) {
          for (const bp of res.bonusPosts) {
            if (bp.shortcode) bonusPostsMap.set(bp.shortcode, bp);
          }
        }
        return;
      }

      // 2+ URLs: ALWAYS batch into a single `/trigger` async collection call
      batchTriggerCount += 1;
      try {
        const triggerEndpoint = `${BRIGHTDATA_API_BASE_URL}/trigger?dataset_id=${encodeURIComponent(datasetId)}&format=json`;
        const triggerResp = await fetch(triggerEndpoint, {
          method: 'POST',
          headers: buildAuthHeaders(apiKey),
          body: JSON.stringify(entries.map((e) => ({ url: e.canonicalUrl }))),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!triggerResp.ok) {
          const errorSnippet = (await triggerResp.text().catch(() => ''))
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 300);
          console.warn(
            `[ig-brightdata] batch /trigger (${datasetId}) HTTP ${triggerResp.status}: ${errorSnippet || 'no body'}`
          );
          errors.push(
            `Bright Data batch /trigger (${datasetId}) returned HTTP ${triggerResp.status}${errorSnippet ? `: ${errorSnippet}` : ''}`
          );
          return;
        }
        const triggerPayload = (await triggerResp.json().catch(() => null)) as
          | { snapshot_id?: string }
          | null;
        const snapshotId = typeof triggerPayload?.snapshot_id === 'string'
          ? triggerPayload.snapshot_id.trim()
          : '';
        if (!snapshotId) {
          errors.push(`Bright Data batch /trigger (${datasetId}) did not return snapshot_id`);
          return;
        }
        snapshotIds.push(snapshotId);

        const polled = await pollBrightDataSnapshot(snapshotId, apiKey);
        if (polled.status !== 'ready') {
          errors.push(polled.detail || `Bright Data snapshot ${snapshotId} ended with ${polled.status}`);
          return;
        }

        for (const rawItem of polled.items) {
          const parsed = parseBrightDataInstagramPostItem(rawItem);
          if (!parsed) continue;
          const sc = parsed.shortcode || entries.find((e) =>
            String(rawItem?.url || '').includes(e.shortcode)
          )?.shortcode;
          if (sc) {
            const normalized = { ...parsed, shortcode: sc };
            resultsByShortcode.set(sc, normalized);
            if (
              datasetId === BRIGHTDATA_DATASET_REEL &&
              normalized.views === null &&
              normalized.username &&
              !creatorsToDiscover.has(normalized.username.toLowerCase())
            ) {
              revealedUsernamesFallback.add(normalized.username.toLowerCase());
            }
          }
        }
      } catch (err) {
        errors.push(err instanceof Error ? err.message : 'Bright Data batch trigger failed');
      }
    }),
  ]);

  // 3. Fallback Reels Discover for any standalone Reels that lacked views in direct /trigger but revealed a creator username
  if (revealedUsernamesFallback.size > 0) {
    await Promise.all(
      Array.from(revealedUsernamesFallback).slice(0, 5).map(async (uname) => {
        const discovered = await fetchProfileReelsDiscoverViaBrightData(uname, 20);
        if (discovered.snapshotId) snapshotIds.push(discovered.snapshotId);
        for (const [sc, bp] of discovered.postsByShortcode.entries()) {
          bonusPostsMap.set(sc, bp);
          const existing = resultsByShortcode.get(sc);
          if (existing && existing.views === null && bp.views !== null) {
            resultsByShortcode.set(sc, { ...existing, views: bp.views });
          }
        }
      })
    );
  }

  return {
    configured: true,
    resultsByShortcode,
    bonusPosts: Array.from(bonusPostsMap.values()),
    snapshotIds,
    batchTriggerCount,
    syncScrapeCount,
    errors,
  };
}

export interface BrightDataSelfTestResult {
  brightDataConfigured: boolean;
  shortcode: string;
  datasetId: BrightDataDatasetId;
  mode: BrightDataSinglePostResult['mode'];
  httpStatus: number | null;
  snapshotId: string | null;
  metadataResolved: boolean;
  views: number | null;
  likeCount: number | null;
  commentCount: number | null;
  username: string | null;
  statusMessage: string;
  rawDiagnostics?: BrightDataSinglePostResult['rawDiagnostics'];
}

/**
 * Non-secret live verification test checking `BRIGHTDATA_API_KEY` and probing one public Reel.
 */
export async function runBrightDataSelfTest(
  shortcode: string = DEFAULT_SELF_TEST_SHORTCODE,
  kind: 'reel' | 'p' = 'reel',
  profileHandle?: string,
  inspectSnapshotId?: string
): Promise<BrightDataSelfTestResult> {
  if (inspectSnapshotId && inspectSnapshotId.trim()) {
    const cleanSnap = inspectSnapshotId.trim();
    const polled = await pollBrightDataSnapshot(cleanSnap, getBrightDataApiKey(), { maxWaitMs: 90_000 });
    return {
      brightDataConfigured: isBrightDataConfigured(),
      shortcode: cleanSnap,
      datasetId: BRIGHTDATA_DATASET_REEL,
      mode: polled.status === 'ready' ? 'async_202' : 'error',
      httpStatus: 200,
      snapshotId: cleanSnap,
      metadataResolved: polled.items.length > 0,
      views: polled.items.map((it) => parseBrightDataInstagramPostItem(it)?.views ?? null).find((v) => v !== null) ?? null,
      likeCount: null,
      commentCount: null,
      username: null,
      statusMessage: `Snapshot ${cleanSnap}: status=${polled.status}, items=${polled.items.length}`,
      rawDiagnostics: {
        itemCount: polled.items.length,
        keys: polled.items[0] ? Object.keys(polled.items[0]) : [],
        numericAndViewFields: {
          items: polled.items.slice(0, 8).map((it) => ({
            shortcode: it.shortcode,
            url: it.url,
            views: it.views,
            video_play_count: it.video_play_count,
            play_count: it.play_count,
            video_view_count: it.video_view_count,
            likes: it.likes,
            num_comments: it.num_comments,
          })),
        },
      },
    };
  }

  if (profileHandle && profileHandle.trim()) {
    const cleanHandle = profileHandle.trim().replace(/^@+/, '');
    if (!isBrightDataConfigured()) {
      return {
        brightDataConfigured: false,
        shortcode: cleanHandle,
        datasetId: BRIGHTDATA_DATASET_PROFILE,
        mode: 'unconfigured',
        httpStatus: null,
        snapshotId: null,
        metadataResolved: false,
        views: null,
        likeCount: null,
        commentCount: null,
        username: cleanHandle,
        statusMessage: 'BRIGHTDATA_API_KEY is not configured yet.',
      };
    }
    const prof = await fetchInstagramProfileViaBrightData(cleanHandle);
    const postsSummary = (prof.profile?.recentPosts || []).map((rp) => ({
      shortcode: rp.shortcode,
      isVideo: rp.isVideo,
      views: rp.views,
      likeCount: rp.likeCount,
      commentCount: rp.commentCount,
    }));

    return {
      brightDataConfigured: true,
      shortcode: cleanHandle,
      datasetId: BRIGHTDATA_DATASET_PROFILE,
      mode: prof.profile ? 'sync_200' : 'error',
      httpStatus: prof.httpStatus,
      snapshotId: null,
      metadataResolved: Boolean(prof.profile),
      views: postsSummary.find((p) => p.views && p.views > 0)?.views ?? null,
      likeCount: postsSummary[0]?.likeCount ?? null,
      commentCount: postsSummary[0]?.commentCount ?? null,
      username: prof.profile?.username || cleanHandle,
      statusMessage: prof.profile
        ? `Profile ${prof.profile.username}: ${prof.profile.recentPosts.length} posts, ${postsSummary.filter((p) => p.views !== null).length} with views.`
        : prof.detail || 'Profile fetch failed',
      rawDiagnostics: {
        itemCount: postsSummary.length,
        keys: ['recentPosts'],
        numericAndViewFields: {
          followersCount: prof.profile?.followersCount ?? null,
          posts: postsSummary,
        },
      },
    };
  }

  const cleanShortcode = (shortcode || DEFAULT_SELF_TEST_SHORTCODE).trim();
  const datasetId = kind === 'p' ? BRIGHTDATA_DATASET_POST : BRIGHTDATA_DATASET_REEL;
  const targetUrl = `https://www.instagram.com/${kind}/${cleanShortcode}/`;

  if (!isBrightDataConfigured()) {
    const statusMessage =
      'BRIGHTDATA_API_KEY is not configured yet. Add BRIGHTDATA_API_KEY in AI Studio Secrets to enable Bright Data Instagram views enrichment.';
    console.info(`[ig-brightdata] ${statusMessage}`);
    return {
      brightDataConfigured: false,
      shortcode: cleanShortcode,
      datasetId,
      mode: 'unconfigured',
      httpStatus: null,
      snapshotId: null,
      metadataResolved: false,
      views: null,
      likeCount: null,
      commentCount: null,
      username: null,
      statusMessage,
    };
  }

  const probe = await fetchSingleInstagramPostViaBrightData(targetUrl, kind);
  const views = probe.metadata?.views ?? null;
  const likeCount = probe.metadata?.likeCount ?? null;
  const commentCount = probe.metadata?.commentCount ?? null;
  const metadataResolved = Boolean(probe.metadata);

  const statusMessage =
    views !== null
      ? `Confirmed: Bright Data API resolved real views (${views.toLocaleString()}) for ${kind}/${cleanShortcode} via ${probe.mode}.`
      : metadataResolved
        ? `Bright Data connected for ${kind}/${cleanShortcode} (likes=${likeCount ?? 'n/a'}), but no public view count was returned for this post.`
        : `Bright Data test for ${kind}/${cleanShortcode} returned no metadata (${probe.detail || `HTTP ${probe.httpStatus ?? 'err'}`}).`;

  console.info(
    `[ig-brightdata] Self-test shortcode=${cleanShortcode} kind=${kind} mode=${probe.mode} httpStatus=${probe.httpStatus ?? 'n/a'} metadataResolved=${metadataResolved} views=${views ?? 'null'} likes=${likeCount ?? 'null'}`
  );

  return {
    brightDataConfigured: true,
    shortcode: cleanShortcode,
    datasetId,
    mode: probe.mode,
    httpStatus: probe.httpStatus,
    snapshotId: probe.snapshotId,
    metadataResolved,
    views,
    likeCount,
    commentCount,
    username: probe.metadata?.username || null,
    statusMessage,
    rawDiagnostics: probe.rawDiagnostics ?? null,
  };
}
