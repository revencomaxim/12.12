import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  clearHeraScrapeUserIdCacheForTests,
  HERASCRAPE_IG_BASE_URL,
  resetProviderCircuitBreakers,
  SHORTVID_BASE_URL,
} from './services/igProviders/index.ts';
import {
  __clearChannelPulseCacheForTests,
  fetchChannelPulseFast,
} from './channelPulseSyncService.ts';
import {
  buildDnaRadarPlan,
} from '../src/services/radar/dnaRadarPlanner.ts';
import {
  bulkUpsertScoutedReels,
  executeHybridRadarScout,
  persistSimilarCreatorsFromHerascrape,
  upsertScoutedCreators,
  type RadarScoutReelRow,
} from '../src/services/radar/radarScoutWorker.ts';
import {
  clearReelsServiceCachesForTests,
  getGlobalVaultGrowthStats,
  ingestReelByUrl,
  safeMergeUpsertCreators,
  safeMergeUpsertReels,
  sanitizeGlobalReelRowForDb,
  type GlobalCreatorRow,
  type GlobalReelRow,
} from '../src/services/reelsDatabaseService.ts';

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

interface MockVaultDb {
  client: SupabaseClient;
  reels: Map<string, Record<string, unknown>>;
  creators: Map<string, Record<string, unknown>>;
  userVaultReels: Array<Record<string, unknown>>;
  countQueries: Array<{ table: string; head?: boolean; count?: string }>;
}

function createInMemoryVaultSupabase(seed?: {
  reels?: Array<Record<string, unknown>>;
  creators?: Array<Record<string, unknown>>;
}): MockVaultDb {
  const reels = new Map<string, Record<string, unknown>>();
  const creators = new Map<string, Record<string, unknown>>();
  const userVaultReels: Array<Record<string, unknown>> = [];
  const countQueries: Array<{ table: string; head?: boolean; count?: string }> = [];

  for (const r of seed?.reels || []) {
    if (typeof r.shortcode === 'string') {
      reels.set(r.shortcode, { ...r });
    }
  }
  for (const c of seed?.creators || []) {
    if (typeof c.handle === 'string') {
      creators.set(c.handle, { ...c });
    }
  }

  const getStore = (table: string): Map<string, Record<string, unknown>> | null => {
    if (table === 'global_reels') return reels;
    if (table === 'global_creators') return creators;
    return null;
  };

  const client = {
    from(table: string) {
      const store = getStore(table);
      const makeSelectQuery = (
        selectOpts?: { count?: string; head?: boolean }
      ) => {
        if (selectOpts?.head || selectOpts?.count) {
          countQueries.push({
            table,
            head: selectOpts?.head,
            count: selectOpts?.count,
          });
        }
        const filters: Array<(row: Record<string, unknown>) => boolean> = [];
        const evaluate = () => {
          const all = store ? Array.from(store.values()) : [];
          return all.filter((row) => filters.every((fn) => fn(row)));
        };
        const api = {
          eq(col: string, val: unknown) {
            filters.push((row) => row[col] === val);
            return api;
          },
          in(col: string, vals: unknown[]) {
            const set = new Set(vals);
            filters.push((row) => set.has(row[col]));
            return api;
          },
          not(col: string, op: string, val: unknown) {
            if (op === 'is' && val === null) {
              filters.push((row) => row[col] !== null && row[col] !== undefined);
            }
            return api;
          },
          gte(col: string, val: string) {
            filters.push((row) => typeof row[col] === 'string' && String(row[col]) >= val);
            return api;
          },
          async maybeSingle() {
            const rows = evaluate();
            return { data: rows[0] ? { ...rows[0] } : null, error: null };
          },
          async single() {
            const rows = evaluate();
            return { data: rows[0] ? { ...rows[0] } : null, error: null };
          },
          then(
            onFulfilled?: (val: {
              data: Array<Record<string, unknown>> | null;
              count?: number;
              error: null;
            }) => unknown,
            onRejected?: (err: unknown) => unknown
          ) {
            const rows = evaluate();
            const result = selectOpts?.head
              ? { data: null, count: rows.length, error: null }
              : { data: rows.map((r) => ({ ...r })), count: rows.length, error: null };
            return Promise.resolve(result).then(onFulfilled, onRejected);
          },
        };
        return api;
      };

      return {
        select(_cols?: string, opts?: { count?: string; head?: boolean }) {
          return makeSelectQuery(opts);
        },
        upsert(rowsInput: Record<string, unknown> | Array<Record<string, unknown>>, opts?: { onConflict?: string }) {
          const rows = Array.isArray(rowsInput) ? rowsInput : [rowsInput];
          if (table === 'user_vault_reels') {
            for (const row of rows) {
              userVaultReels.push({ ...row });
            }
            return Promise.resolve({ data: rows, error: null });
          }
          const pkCol =
            opts?.onConflict ||
            (table === 'global_creators' ? 'handle' : 'shortcode');
          const saved: Array<Record<string, unknown>> = [];
          for (const row of rows) {
            const key = String(row[pkCol] || '');
            if (!key || !store) continue;
            const prev = store.get(key) || {};
            const nowIso = new Date().toISOString();
            const next: Record<string, unknown> = {
              created_at: (prev.created_at as string | undefined) || (row.created_at as string | undefined) || nowIso,
              ...prev,
              ...row,
            };
            store.set(key, next);
            saved.push({ ...next });
          }
          return {
            select() {
              return Promise.resolve({ data: saved, error: null });
            },
            then(
              onFulfilled?: (val: { data: Array<Record<string, unknown>>; error: null }) => unknown,
              onRejected?: (err: unknown) => unknown
            ) {
              return Promise.resolve({ data: saved, error: null }).then(onFulfilled, onRejected);
            },
          };
        },
        update(vals: Record<string, unknown>) {
          return {
            async in(col: string, keys: unknown[]) {
              if (!store) return { error: null };
              const keySet = new Set(keys);
              for (const [k, row] of store.entries()) {
                if (keySet.has(row[col])) {
                  store.set(k, { ...row, ...vals });
                }
              }
              return { error: null };
            },
            async eq(col: string, key: unknown) {
              if (!store) return { error: null };
              for (const [k, row] of store.entries()) {
                if (row[col] === key) {
                  store.set(k, { ...row, ...vals });
                }
              }
              return { error: null };
            },
          };
        },
      };
    },
  } as unknown as SupabaseClient;

  return { client, reels, creators, userVaultReels, countQueries };
}

test('Path 1: VideoRadar scouting persists ShortVidAPI & Herascrape reels + creators, mirrors thumbnails ONLY (no MP4s), and strips raw blobs', async () => {
  clearReelsServiceCachesForTests();
  clearHeraScrapeUserIdCacheForTests();
  resetProviderCircuitBreakers();

  const db = createInMemoryVaultSupabase();
  const r2UploadKeys: string[] = [];

  const env: NodeJS.ProcessEnv = {
    SHORTVID_API_KEY: 'sv_vault_test_key',
    HERASCRAPE_API_KEY: 'hs_vault_test_key',
    R2_WORKER_URL: 'https://r2-worker.example.com',
    R2_WORKER_UPLOAD_SECRET: 'r2_test_secret',
    R2_PUBLIC_BASE_URL: 'https://cdn.example.com',
  };

  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);

    // R2 Worker thumbnail upload mock (fails test if any MP4 is bulk-mirrored!)
    if (url.startsWith('https://r2-worker.example.com')) {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      const key = String(body.key || '');
      r2UploadKeys.push(key);
      assert.ok(
        !key.endsWith('.mp4'),
        `Scouting pull MUST NOT bulk-mirror MP4s to R2, attempted key: ${key}`
      );
      return jsonRes({ ok: true, publicUrl: `https://cdn.example.com/${key}` });
    }

    // Instagram CDN image download mock for R2 thumbnail mirroring
    if (url.startsWith('https://igcdn.example.com/thumb/')) {
      return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), {
        status: 200,
        headers: { 'Content-Type': 'image/jpeg' },
      });
    }

    // ShortVidAPI user reels (for seeded tracked creator)
    if (url.startsWith(`${SHORTVID_BASE_URL}/v1/instagram/reels`)) {
      return jsonRes({
        items: [
          {
            code: 'SvScoutReel1',
            id: '9001001',
            play_count: 148_500,
            like_count: 6_200,
            comment_count: 185,
            taken_at: Math.floor(Date.now() / 1000) - 3600 * 6,
            video_duration: 31,
            caption: {
              text: 'Three key-light adjustments that turn a flat studio interview into cinematic depth.',
            },
            thumbnail_url: 'https://igcdn.example.com/thumb/sv1.jpg',
            video_url: 'https://igcdn.example.com/video/sv1.mp4',
            user: {
              pk: '55123456',
              username: 'studio_dp_alpha',
              full_name: 'Studio DP Alpha',
              follower_count: 92_000,
            },
            // Huge raw fields to confirm sanitization strips them
            xdt_shortcode_media: { huge: 'x'.repeat(20_000) },
          },
        ],
        has_more: false,
      });
    }

    // Herascrape search/users, search/top, hashtags/*/top, and similar creators
    if (url.startsWith(`${HERASCRAPE_IG_BASE_URL}/search/users`)) {
      return jsonRes({
        status: 'success',
        data: {
          users: [
            {
              pk: '66998877',
              username: 'lighting_craft_pro',
              full_name: 'Lighting Craft Pro',
              follower_count: 45_000,
              is_private: false,
            },
          ],
        },
      });
    }

    if (
      url.startsWith(`${HERASCRAPE_IG_BASE_URL}/hashtags/`) ||
      url.startsWith(`${HERASCRAPE_IG_BASE_URL}/search/top`)
    ) {
      return jsonRes({
        status: 'success',
        data: {
          items: [
            {
              code: 'HsHashReel1',
              pk: '8001002',
              play_count: 325_000,
              like_count: 14_100,
              comment_count: 420,
              taken_at: Math.floor(Date.now() / 1000) - 3600 * 4,
              video_duration: 28,
              product_type: 'clips',
              is_video: true,
              caption: {
                text: 'Sony FX3 negative fill breakdown for solo filmmaking setups on location.',
              },
              thumbnail_url: 'https://igcdn.example.com/thumb/hs1.jpg',
              video_url: 'https://igcdn.example.com/video/hs1.mp4',
              user: {
                pk: '77445566',
                username: 'cine_lighting_lab',
                full_name: 'Cine Lighting Lab',
              },
            },
          ],
          has_more: false,
        },
      });
    }

    if (url.startsWith(`${HERASCRAPE_IG_BASE_URL}/users/66998877/reels`)) {
      return jsonRes({
        status: 'success',
        data: { items: [], has_more: false },
      });
    }

    if (url.startsWith(`${HERASCRAPE_IG_BASE_URL}/users/55123456/similar`)) {
      return jsonRes({
        status: 'success',
        data: {
          users: [
            {
              pk: '88112233',
              username: 'color_grade_mentor',
              full_name: 'Color Grade Mentor',
              follower_count: 68_000,
              is_private: false,
            },
          ],
        },
      });
    }

    if (url.startsWith(`${SHORTVID_BASE_URL}/v1/instagram/profile`)) {
      return jsonRes({
        username: 'lighting_craft_pro',
        pk: '66998877',
        full_name: 'Lighting Craft Pro',
        follower_count: 45_000,
        is_private: false,
      });
    }

    throw new Error(`Unexpected fetch URL in vault persistence test: ${url}`);
  };

  const plan = buildDnaRadarPlan({
    primaryNiche: 'Solo Filmmaking & Studio Lighting',
    secondaryNiches: ['Color Grading'],
    targetLanguage: 'English',
  });

  const result = await executeHybridRadarScout({
    plan,
    scope: 'my_niche',
    mode: 'cold_wave',
    freshPull: true,
    manualTrigger: true,
    maxApiCalls: 4,
    trackedHandles: ['studio_dp_alpha'],
    deps: {
      supabase: db.client,
      env,
      fetchImpl,
      skipR2Mirror: false,
      skipVisionClassification: true,
      triageDeps: { deterministicOnly: true },
      nicheClassifierDeps: {
        modelImpl: async () => [
          {
            shortcode: 'SvScoutReel1',
            verified_niche: 'filmmaking',
            confidence: 0.92,
            is_shock_or_graphic: false,
            fits_clusters: ['solo-filmmaking'],
          },
          {
            shortcode: 'HsHashReel1',
            verified_niche: 'filmmaking',
            confidence: 0.92,
            is_shock_or_graphic: false,
            fits_clusters: ['solo-filmmaking'],
          },
        ],
      },
    },
  });

  assert.ok(result.savedReels.length >= 2, `Expected >=2 scouted reels saved, got ${result.savedReels.length}`);
  const svRow = db.reels.get('SvScoutReel1');
  const hsRow = db.reels.get('HsHashReel1');
  assert.ok(svRow, 'ShortVidAPI reel must persist into global_reels');
  assert.ok(hsRow, 'Herascrape reel must persist into global_reels');
  assert.equal(svRow?.views, 148_500);
  assert.equal(hsRow?.views, 325_000);
  assert.ok(String(svRow?.caption || '').includes('key-light'));
  assert.ok(String(hsRow?.caption || '').includes('Sony FX3'));
  assert.ok(Boolean(svRow?.posted_at));
  assert.ok(Array.isArray(svRow?.niche_clusters) && (svRow?.niche_clusters as string[]).length > 0);
  assert.ok(typeof svRow?.video_format === 'string' && svRow?.video_format !== '');

  // Creators persisted with numeric pk (`ig_pk:<digits>`)
  const creatorAlpha = db.creators.get('studio_dp_alpha');
  assert.ok(creatorAlpha, 'Creator studio_dp_alpha must persist into global_creators');
  assert.ok(
    (creatorAlpha?.niche_tags as string[] | undefined)?.includes('ig_pk:55123456'),
    'ShortVidAPI creator numeric pk must be cached inside niche_tags'
  );
  const creatorCine = db.creators.get('cine_lighting_lab');
  assert.ok(creatorCine, 'Herascrape hashtag creator must persist into global_creators');
  assert.ok(
    (creatorCine?.niche_tags as string[] | undefined)?.includes('ig_pk:77445566'),
    'Herascrape creator numeric pk must be cached inside niche_tags'
  );

  // Give thumbnail fire-and-forget microtasks a brief tick to run if queued
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(
    r2UploadKeys.every((k) => k.startsWith('thumbs/')),
    `Scouting R2 uploads must only mirror thumbnails, got: ${r2UploadKeys.join(', ')}`
  );
  assert.equal(svRow?.video_r2_url, null);
  assert.equal(svRow?.video_cached, false);
});

test('Non-destructive merge preserves higher views, thumb_r2_url, video_r2_url, caption, search_tags (presenter:*), and classified video_format + strips oversized raw blobs', async () => {
  const richCreatedAt = '2026-04-01T10:00:00.000Z';
  const db = createInMemoryVaultSupabase({
    reels: [
      {
        shortcode: 'ProtectedReel9',
        permalink: 'https://www.instagram.com/reel/ProtectedReel9/',
        creator_handle: 'master_educator',
        title: 'Master studio framing breakdown',
        caption: 'Original high-signal breakdown caption with camera specs.',
        thumb_r2_url: 'https://cdn.example.com/thumbs/ProtectedReel9.jpg',
        video_r2_url: 'https://cdn.example.com/videos/ProtectedReel9.mp4',
        video_cached: true,
        media_unavailable: false,
        views: 500_000,
        likes: 24_000,
        comments: 620,
        outlier_score: 4.5,
        outlier_basis: 'creator',
        source_type: 'niche_trend',
        engagement_rate: 4.92,
        posted_at: '2026-03-28T12:00:00.000Z',
        last_stats_refresh_at: '2026-04-01T10:00:00.000Z',
        niche_tags: ['solo-filmmaking'],
        niche_clusters: ['solo-filmmaking'],
        trend_keywords: ['framing'],
        search_tags: ['presenter:face', 'lang:en', 'format:talking_head'],
        video_format: 'talking_head',
        format_source: 'ai_vision',
        format_confidence: 0.94,
        verified_niche: 'filmmaking',
        niche_confidence: 0.95,
        is_shock_or_graphic: false,
        created_at: richCreatedAt,
        updated_at: richCreatedAt,
      },
    ],
  });

  // 1. Degraded re-upsert via bulkUpsertScoutedReels (lower partial count + null caption + null thumb + unclassified format + raw blob!)
  const bloatedInput = {
    shortcode: 'ProtectedReel9',
    permalink: 'https://www.instagram.com/reel/ProtectedReel9/',
    creator_handle: 'master_educator',
    title: '',
    caption: null,
    thumb_r2_url: null,
    video_r2_url: null,
    video_cached: false,
    views: 12_000,
    likes: 100,
    comments: 5,
    outlier_score: null,
    engagement_rate: null,
    posted_at: null,
    last_stats_refresh_at: new Date().toISOString(),
    niche_tags: ['color-grading'],
    niche_clusters: ['color-grading'],
    search_tags: ['lang:en'],
    video_format: 'unclassified',
    format_source: 'heuristic',
    format_confidence: 0.2,
    verified_niche: null,
    // Oversized API blobs that must NEVER enter Postgres:
    raw: { huge: 'a'.repeat(50_000) },
    raw_json: { huge: 'b'.repeat(50_000) },
    xdt_shortcode_media: { huge: 'c'.repeat(50_000) },
    video_versions: [{ url: 'https://huge.cdn/1.mp4' }],
  } as unknown as RadarScoutReelRow;

  await bulkUpsertScoutedReels(db.client, [bloatedInput]);

  const afterDegraded = db.reels.get('ProtectedReel9')!;
  assert.equal(afterDegraded.views, 500_000, 'Must NEVER overwrite 500,000 views with lower 12,000');
  assert.equal(afterDegraded.likes, 24_000, 'Must NEVER overwrite higher likes with lower count');
  assert.equal(afterDegraded.caption, 'Original high-signal breakdown caption with camera specs.');
  assert.equal(afterDegraded.thumb_r2_url, 'https://cdn.example.com/thumbs/ProtectedReel9.jpg');
  assert.equal(afterDegraded.video_r2_url, 'https://cdn.example.com/videos/ProtectedReel9.mp4');
  assert.equal(afterDegraded.video_cached, true);
  assert.equal(afterDegraded.video_format, 'talking_head');
  assert.equal(afterDegraded.format_source, 'ai_vision');
  assert.equal(afterDegraded.verified_niche, 'filmmaking');
  assert.ok(
    (afterDegraded.search_tags as string[]).includes('presenter:face'),
    'Must preserve presenter:* tag'
  );
  assert.ok(
    (afterDegraded.niche_clusters as string[]).includes('solo-filmmaking') &&
      (afterDegraded.niche_clusters as string[]).includes('color-grading'),
    'Must union niche_clusters without wiping existing clusters'
  );

  // Confirm raw API blobs were stripped and serialized row stays compact (~<= 3 KB)
  assert.equal('raw' in afterDegraded, false);
  assert.equal('raw_json' in afterDegraded, false);
  assert.equal('xdt_shortcode_media' in afterDegraded, false);
  assert.equal('video_versions' in afterDegraded, false);
  const serializedBytes = Buffer.byteLength(JSON.stringify(afterDegraded), 'utf8');
  assert.ok(serializedBytes < 3500, `Expected compact DB row (<3.5KB), got ${serializedBytes} bytes`);

  // Direct sanitizer check as well
  const sanitized = sanitizeGlobalReelRowForDb(bloatedInput as unknown as Record<string, unknown>);
  assert.equal('raw_payload' in sanitized, false);
  assert.equal('video_versions' in sanitized, false);

  // 2. Re-upsert with 0 views must still preserve 500,000, whereas a REAL higher count (750,000) upgrades it
  await safeMergeUpsertReels(db.client, [{ shortcode: 'ProtectedReel9', views: 0 }]);
  assert.equal(db.reels.get('ProtectedReel9')?.views, 500_000);

  await safeMergeUpsertReels(db.client, [{ shortcode: 'ProtectedReel9', views: 750_000 }]);
  assert.equal(db.reels.get('ProtectedReel9')?.views, 750_000);

  // 3. Creator non-destructive merge: preserves ig_pk:<digits>, avatar_r2_url, followers_count, and last_reels_pulled_at
  const earlierPull = '2026-04-01T08:00:00.000Z';
  const latestPull = '2026-04-02T14:00:00.000Z';
  await safeMergeUpsertCreators(db.client, [
    {
      handle: 'merge_creator_1',
      creator_pk: '99887766',
      full_name: 'Merge Creator One',
      avatar_r2_url: 'https://cdn.example.com/avatars/merge_creator_1.jpg',
      followers_count: 140_000,
      median_views: 60_000,
      niche_tags: ['solo-filmmaking'],
      last_reels_pulled_at: latestPull,
      updated_at: latestPull,
    },
  ]);

  await upsertScoutedCreators(
    db.client,
    [
      {
        handle: 'merge_creator_1',
        creatorPk: null,
        fullName: null,
        followersCount: 0,
        medianViews: 0,
        nicheClusters: ['color-grading'],
        archetypes: ['technical-mentor'],
        language: 'en',
        pulledReelsNow: false,
      },
    ],
    earlierPull
  );

  const mergedCreator = db.creators.get('merge_creator_1') as unknown as GlobalCreatorRow;
  assert.equal(mergedCreator.avatar_r2_url, 'https://cdn.example.com/avatars/merge_creator_1.jpg');
  assert.equal(mergedCreator.followers_count, 140_000);
  assert.equal(mergedCreator.median_views, 60_000);
  assert.equal(mergedCreator.last_reels_pulled_at, latestPull);
  assert.ok(mergedCreator.niche_tags?.includes('ig_pk:99887766'));
  assert.ok(mergedCreator.niche_tags?.includes('solo-filmmaking'));
  assert.ok(mergedCreator.niche_tags?.includes('color-grading'));
});

test('Path 2: Channel Pulse live sync persists profile (+ ig_pk) and public video reels into global_creators & global_reels (and skips private profiles)', async () => {
  __clearChannelPulseCacheForTests();
  clearHeraScrapeUserIdCacheForTests();
  resetProviderCircuitBreakers();

  const db = createInMemoryVaultSupabase();
  const env: NodeJS.ProcessEnv = {
    SHORTVID_API_KEY: 'sv_pulse_test_key',
  };

  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input);
    if (url.startsWith(`${SHORTVID_BASE_URL}/v1/instagram/profile`)) {
      if (url.includes('private_person')) {
        return jsonRes({
          username: 'private_person',
          pk: '99990001',
          is_private: true,
        });
      }
      return jsonRes({
        username: 'pulse_creator',
        pk: '44556677',
        full_name: 'Pulse Creator',
        follower_count: 112_000,
        media_count: 95,
        is_private: false,
      });
    }
    if (url.startsWith(`${SHORTVID_BASE_URL}/v1/instagram/reels`)) {
      if (url.includes('private_person')) {
        return jsonRes({ items: [], has_more: false });
      }
      return jsonRes({
        items: [
          {
            code: 'PulseReel01',
            id: '3001001',
            play_count: 89_400,
            like_count: 3_400,
            comment_count: 95,
            taken_at: Math.floor(Date.now() / 1000) - 7200,
            video_duration: 24,
            caption: { text: 'Daily lighting breakdown from Channel Pulse sync.' },
            thumbnail_url: 'https://igcdn.example.com/thumb/pulse1.jpg',
            video_url: 'https://igcdn.example.com/video/pulse1.mp4',
            user: { pk: '44556677', username: 'pulse_creator' },
          },
        ],
        has_more: false,
      });
    }
    throw new Error(`Unexpected Channel Pulse fetch URL: ${url}`);
  };

  const pulseResult = await fetchChannelPulseFast(
    'pulse_creator',
    { forceRefresh: true },
    {
      env,
      fetchImpl,
      supabase: db.client,
      skipR2Mirror: true,
      awaitVaultPersist: true,
      disableInFlightLock: true,
    }
  );

  assert.equal(pulseResult.username, 'pulse_creator');
  assert.equal(pulseResult.recentPosts.length, 1);

  const creatorRow = db.creators.get('pulse_creator') as GlobalCreatorRow | undefined;
  assert.ok(creatorRow, 'Channel Pulse creator must persist into global_creators');
  assert.ok(
    creatorRow?.niche_tags?.includes('ig_pk:44556677'),
    'Channel Pulse must cache numeric pk in global_creators.niche_tags'
  );

  const reelRow = db.reels.get('PulseReel01') as GlobalReelRow | undefined;
  assert.ok(reelRow, 'Channel Pulse public reel must persist into global_reels');
  assert.equal(reelRow?.views, 89_400);
  assert.equal(reelRow?.source_type, 'channel_sync');
  assert.ok(String(reelRow?.caption || '').includes('Channel Pulse sync'));

  // Private profile must 404 and never write to global_creators/global_reels
  await assert.rejects(
    () =>
      fetchChannelPulseFast(
        'private_person',
        { forceRefresh: true },
        {
          env,
          fetchImpl,
          supabase: db.client,
          skipR2Mirror: true,
          awaitVaultPersist: true,
          disableInFlightLock: true,
        }
      ),
    /private Instagram account/i
  );
  assert.equal(db.creators.has('private_person'), false);
});

test('Path 3: + Add URL (ingestReelByUrl) saves reel + updates existing creator ig_pk without wiping creator metadata', async () => {
  clearReelsServiceCachesForTests();
  resetProviderCircuitBreakers();

  const db = createInMemoryVaultSupabase({
    creators: [
      {
        handle: 'existing_director',
        full_name: 'Existing Director',
        followers_count: 85_000,
        median_views: 42_000,
        niche_tags: ['solo-filmmaking'],
        avatar_r2_url: 'https://cdn.example.com/avatars/existing_director.jpg',
        created_at: '2026-04-01T00:00:00.000Z',
        updated_at: '2026-04-01T00:00:00.000Z',
      },
    ],
  });

  const env: NodeJS.ProcessEnv = {
    SHORTVID_API_KEY: 'sv_ingest_test_key',
  };

  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input);
    if (url.startsWith(`${SHORTVID_BASE_URL}/v1/instagram/post`)) {
      return jsonRes({
        code: 'IngestUrl77',
        id: '77001122',
        play_count: 215_000,
        like_count: 9_100,
        comment_count: 240,
        taken_at: Math.floor(Date.now() / 1000) - 3600,
        video_duration: 29,
        caption: { text: 'Ingested via + Add URL with original sound.' },
        thumbnail_url: 'https://igcdn.example.com/thumb/ingest77.jpg',
        video_url: 'https://igcdn.example.com/video/ingest77.mp4',
        clips_metadata: {
          audio_type: 'original_sounds',
          original_sound_info: {
            audio_asset_id: '55443322',
            original_audio_title: 'Director Voiceover Track',
          },
        },
        user: {
          pk: '33445566',
          username: 'existing_director',
          full_name: 'Existing Director',
        },
      });
    }
    throw new Error(`Unexpected ingest URL fetch: ${url}`);
  };

  const ingested = await ingestReelByUrl(
    {
      url: 'https://www.instagram.com/reel/IngestUrl77/',
      userId: 'user-vault-owner-1',
      markVaultSaved: true,
    },
    {
      supabase: db.client,
      env,
      fetchImpl,
      mirrorImage: async (_src, key) => `https://cdn.example.com/${key}`,
      mirrorVideo: async (_src, code) => `https://cdn.example.com/videos/${code}.mp4`,
    }
  );

  assert.equal(ingested.fromCache, false);
  const savedReel = db.reels.get('IngestUrl77') as GlobalReelRow | undefined;
  assert.ok(savedReel, '+ Add URL must persist reel into global_reels');
  assert.equal(savedReel?.views, 215_000);
  assert.equal(savedReel?.thumb_r2_url, 'https://cdn.example.com/thumbs/IngestUrl77.jpg');
  assert.equal(savedReel?.video_r2_url, 'https://cdn.example.com/videos/IngestUrl77.mp4');
  assert.equal(savedReel?.audio_title, 'Director Voiceover Track');
  assert.equal(db.userVaultReels.length, 1);

  const updatedCreator = db.creators.get('existing_director') as GlobalCreatorRow | undefined;
  assert.ok(
    updatedCreator?.niche_tags?.includes('ig_pk:33445566'),
    'Pre-existing creator must gain ig_pk:<digits> from + Add URL ingest'
  );
  assert.ok(
    updatedCreator?.niche_tags?.includes('solo-filmmaking'),
    'Pre-existing creator niche_tags must be preserved'
  );
});

test('Path 4: Herascrape getSimilarCreators persists public on-niche creators + numeric pk into global_creators and filters private/off-niche accounts', async () => {
  clearHeraScrapeUserIdCacheForTests();
  const db = createInMemoryVaultSupabase();

  const res = await persistSimilarCreatorsFromHerascrape({
    seedHandleOrPk: '55123456',
    targetClusters: ['solo-filmmaking'],
    targetLanguageLabel: 'English',
    targetLanguageCode: 'en',
    archetypes: ['technical-mentor'],
    supabase: db.client,
    getSimilarCreatorsImpl: async () => ({
      provider: 'herascrape',
      hasMore: false,
      nextCursor: null,
      items: [
        {
          username: 'cinema_rig_builder',
          userId: '11223344',
          fullName: 'Cinema Rig Builder',
          followersCount: 54_000,
          isPrivate: false,
          isVerified: true,
          avatarUrl: '',
          provider: 'herascrape',
        },
        {
          username: 'secret_private_acc',
          userId: '22334455',
          fullName: 'Secret Private',
          followersCount: 12_000,
          isPrivate: true,
          isVerified: false,
          avatarUrl: '',
          provider: 'herascrape',
        },
        {
          username: 'vip_forex_signals',
          userId: '33445566',
          fullName: 'Forex Signals & Crypto Signals',
          followersCount: 90_000,
          isPrivate: false,
          isVerified: false,
          avatarUrl: '',
          provider: 'herascrape',
        },
      ],
    }),
  });

  assert.deepEqual(res.persistedHandles, ['cinema_rig_builder']);
  assert.equal(db.creators.has('secret_private_acc'), false);
  assert.equal(db.creators.has('vip_forex_signals'), false);

  const saved = db.creators.get('cinema_rig_builder') as GlobalCreatorRow | undefined;
  assert.ok(saved);
  assert.ok(saved?.niche_tags?.includes('ig_pk:11223344'));
  assert.ok((saved?.niche_clusters || []).includes('solo-filmmaking'));
  assert.ok((saved?.dna_archetypes || []).includes('technical-mentor'));
});

test('getGlobalVaultGrowthStats queries Supabase with { head: true, count: "exact" } and computes coverage & 24h growth', async () => {
  const now = new Date('2026-12-21T12:00:00.000Z');
  const recentIso = '2026-12-21T06:00:00.000Z';
  const oldIso = '2026-12-10T06:00:00.000Z';

  const db = createInMemoryVaultSupabase({
    reels: [
      { shortcode: 'R1', thumb_r2_url: 'https://cdn/1.jpg', created_at: recentIso },
      { shortcode: 'R2', thumb_r2_url: 'https://cdn/2.jpg', created_at: recentIso },
      { shortcode: 'R3', thumb_r2_url: null, created_at: oldIso },
      { shortcode: 'R4', thumb_r2_url: 'https://cdn/4.jpg', created_at: oldIso },
    ],
    creators: [
      { handle: 'creator_1' },
      { handle: 'creator_2' },
    ],
  });

  const stats = await getGlobalVaultGrowthStats({
    supabase: db.client,
    nowMs: () => now.getTime(),
  });

  assert.equal(stats.totalCachedReels, 4);
  assert.equal(stats.totalTrackedCreators, 2);
  assert.equal(stats.thumbCachedReels, 3);
  assert.equal(stats.r2ThumbnailCoveragePct, 75);
  assert.equal(stats.newReelsLast24h, 2);
  assert.equal(stats.checkedAt, now.toISOString());

  assert.equal(db.countQueries.length, 4);
  assert.ok(
    db.countQueries.every((q) => q.head === true && q.count === 'exact'),
    'All Vault growth stat queries must use { head: true, count: "exact" }'
  );
});
