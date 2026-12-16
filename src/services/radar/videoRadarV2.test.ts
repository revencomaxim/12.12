import assert from 'node:assert/strict';
import http from 'node:http';
import test, { afterEach, beforeEach } from 'node:test';
import express, { type Request } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildDnaRadarPlan,
  buildUserFeedLockKey,
  clearDnaRadarPlanCacheForTests,
  clearRadarFeedRankerCachesForTests,
  clearRadarScoutStateForTests,
  clearRadarSeenMemoryForTests,
  clearRadarTasteCachesForTests,
  computeTasteAffinityScore,
  executeHybridRadarScout,
  extractReelTasteFeatures,
  filterAndNormalizeScoutedReel,
  getRadarTasteProfile,
  loadUserSeenVideoIds,
  normalizeRadarVideoId,
  rankAndComposeHybridBatch,
  recordRadarFeedback,
  recordUserSeenVideoIds,
  resetRadarTasteProfile,
  serveVideoRadarV2Feed,
  type RadarScoutReelRow,
} from './index.ts';
import {
  AllScrapeCreatorsKeysExhaustedError,
  AllScrapeCreatorsKeysRateLimitedError,
} from '../../../server/scrapeCreatorsPool.ts';
import {
  clearSupabaseTokenCacheForTests,
  setSupabaseTokenVerifierForTests,
  verifySupabaseToken,
} from '../../lib/supabaseAdmin.ts';
import { resolveUserAIContext } from '../../db/userProfilesRepo.ts';
import { createReelsFeedRouter } from '../../routes/reelsFeedRoutes.ts';
import type { VideoRadarFormatId } from '../../utils/videoRadarFormats.ts';

const TEST_FORMATS: VideoRadarFormatId[] = [
  'talking_head',
  'tutorial_breakdown',
  'storytelling_minidoc',
  'voiceover_broll',
  'split_screen_comparison',
  'pov_day_in_life',
  'listicle_tips',
  'cinematic_broll',
];

function makeMockReelRow(params: {
  idx: number;
  channel: 'creator_match' | 'open_discovery' | 'adjacent_craft';
  handle?: string;
  clusters?: string[];
  format?: VideoRadarFormatId;
}): RadarScoutReelRow {
  const code = `VR2_${params.channel.slice(0, 3).toUpperCase()}_${params.idx}`;
  const fmt = params.format || TEST_FORMATS[params.idx % TEST_FORMATS.length];
  const handle = params.handle || `${params.channel}_creator_${params.idx}`;
  return {
    shortcode: code,
    permalink: `https://www.instagram.com/reel/${code}/`,
    creator_handle: handle,
    title: `High-craft filmmaking lighting tutorial #${params.idx}`,
    caption: `How we lit this documentary scene with one key light and crisp sound design (${params.idx}).`,
    thumb_r2_url: null,
    thumb_proxy_url: `/api/reels/${code}/thumb`,
    video_r2_url: null,
    video_cached: false,
    media_unavailable: false,
    views: 85_000 + params.idx * 2_500,
    likes: 4_200 + params.idx * 50,
    comments: 140 + params.idx,
    outlier_score: 3.4 + (params.idx % 5) * 0.4,
    outlier_basis: 'creator',
    source_type: params.channel === 'creator_match' ? 'channel_sync' : 'niche_trend',
    engagement_rate: 5.1,
    posted_at: new Date(Date.now() - params.idx * 3600_000).toISOString(),
    last_stats_refresh_at: new Date().toISOString(),
    niche_tags: params.clusters || ['solo-filmmaking', 'cinematic-storytelling'],
    niche_clusters: params.clusters || ['solo-filmmaking', 'cinematic-storytelling'],
    trend_keywords: ['filmmaking'],
    search_tags: [`ch:${params.channel}`, 'lang:en', `fmt:${fmt}`],
    video_format: fmt,
    video_format_secondary: null,
    language: 'en',
    scout_channel: params.channel,
    is_low_craft: false,
    serve_count: 0,
    last_served_at: null,
    updated_at: new Date().toISOString(),
  };
}

function createInMemoryRadarSupabase(initialReels: RadarScoutReelRow[]) {
  const seenRows = new Set<string>(); // `${userId}::${videoId}`
  const feedbackRows = new Map<string, Record<string, unknown>>(); // `${userId}::${profileId}::${videoId}`
  const tasteRows = new Map<string, Record<string, unknown>>(); // `${userId}::${profileId}`
  const reels = [...initialReels];

  const makeQueryChain = (table: string) => {
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    let mode: 'select' | 'delete' = 'select';
    let rowLimit = 200;

    const executeQuery = () => {
      if (mode === 'delete' && table === 'user_radar_feedback') {
        for (const [k, row] of feedbackRows.entries()) {
          if (filters.every((fn) => fn(row))) {
            feedbackRows.delete(k);
          }
        }
        return { data: [], error: null };
      }
      if (table === 'user_seen_videos') {
        const userFilter = filters[0];
        const matched = Array.from(seenRows)
          .map((key) => {
            const [uid, video_id] = key.split('::');
            return { user_id: uid, video_id, seen_at: new Date().toISOString() };
          })
          .filter((row) => !userFilter || userFilter(row))
          .slice(0, rowLimit);
        return { data: matched, error: null };
      }
      if (table === 'global_reels') {
        const matched = reels
          .filter((r) => filters.every((fn) => fn(r as unknown as Record<string, unknown>)))
          .slice(0, rowLimit);
        return { data: matched, error: null };
      }
      if (table === 'user_radar_feedback') {
        const matched = Array.from(feedbackRows.values())
          .filter((r) => filters.every((fn) => fn(r)))
          .sort((a, b) => {
            const ta = Date.parse(String(a.updated_at || a.created_at || '')) || 0;
            const tb = Date.parse(String(b.updated_at || b.created_at || '')) || 0;
            return tb - ta;
          })
          .slice(0, rowLimit);
        return { data: matched, error: null };
      }
      if (table === 'user_radar_taste') {
        const matched = Array.from(tasteRows.values())
          .filter((r) => filters.every((fn) => fn(r)))
          .slice(0, rowLimit);
        return { data: matched, error: null };
      }
      return { data: [], error: null };
    };

    const chain = {
      select: () => {
        mode = 'select';
        return chain;
      },
      delete: () => {
        mode = 'delete';
        return chain;
      },
      eq: (col: string, val: unknown) => {
        if (table === 'user_seen_videos' && col === 'user_id') {
          filters.push((r) => r.user_id === val);
        } else {
          filters.push((r) => (r as Record<string, unknown>)[col] === val);
        }
        return chain;
      },
      gte: (col: string, val: unknown) => {
        filters.push((r) => {
          const v = (r as Record<string, unknown>)[col];
          if (typeof v === 'number' && typeof val === 'number') return v >= val;
          if (typeof v === 'string' && typeof val === 'string') return v >= val;
          return true;
        });
        return chain;
      },
      overlaps: (col: string, vals: string[]) => {
        const want = new Set(vals.map((v) => v.toLowerCase()));
        filters.push((r) => {
          const arr = (r as Record<string, unknown>)[col];
          if (!Array.isArray(arr)) return false;
          return arr.some((item) => want.has(String(item).toLowerCase()));
        });
        return chain;
      },
      or: () => chain,
      order: () => chain,
      limit: (n: number) => {
        rowLimit = n;
        return Promise.resolve(executeQuery());
      },
      maybeSingle: () => {
        rowLimit = 1;
        const result = executeQuery();
        return Promise.resolve({
          data: Array.isArray(result.data) && result.data.length > 0 ? result.data[0] : null,
          error: result.error,
        });
      },
      then: (
        onFulfilled?: (value: { data: unknown; error: null }) => unknown,
        onRejected?: (reason: unknown) => unknown
      ) => Promise.resolve(executeQuery()).then(onFulfilled, onRejected),
      upsert: (rowsOrRow: Array<Record<string, unknown>> | Record<string, unknown>) => {
        const rows = Array.isArray(rowsOrRow) ? rowsOrRow : [rowsOrRow];
        if (table === 'user_seen_videos') {
          for (const row of rows) {
            const uid = String(row.user_id || '').trim();
            const vid = String(row.video_id || '').trim();
            if (uid && vid) seenRows.add(`${uid}::${vid}`);
          }
        } else if (table === 'user_radar_feedback') {
          for (const row of rows) {
            const key = `${row.user_id}::${row.profile_id || 'default'}::${row.video_id}`;
            feedbackRows.set(key, { ...row });
          }
        } else if (table === 'user_radar_taste') {
          for (const row of rows) {
            const key = `${row.user_id}::${row.profile_id || 'default'}`;
            tasteRows.set(key, { ...row });
          }
        }
        return Promise.resolve({ error: null });
      },
    };
    return chain;
  };

  return {
    client: {
      from: (table: string) => makeQueryChain(table),
    } as unknown as SupabaseClient,
    seenRows,
    feedbackRows,
    tasteRows,
  };
}

function createFakeJwtWithFutureExp(): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({ sub: 'user-cache-test', exp: Math.floor(Date.now() / 1000) + 3600 })
  ).toString('base64url');
  return `${header}.${payload}.fakesig`;
}

beforeEach(() => {
  clearDnaRadarPlanCacheForTests();
  clearRadarFeedRankerCachesForTests();
  clearRadarScoutStateForTests();
  clearRadarSeenMemoryForTests();
  clearRadarTasteCachesForTests();
  clearSupabaseTokenCacheForTests();
  setSupabaseTokenVerifierForTests(null);
});

afterEach(() => {
  setSupabaseTokenVerifierForTests(null);
  clearSupabaseTokenCacheForTests();
});

test('1. Hybrid Sourcing Rule: never returns creators-only, caps creator_match <= 5 and enforces creator & format diversity', () => {
  const candidates: RadarScoutReelRow[] = [];
  for (let i = 0; i < 60; i += 1) {
    candidates.push(
      makeMockReelRow({
        idx: i,
        channel: 'creator_match',
        handle: `tracked_creator_${i % 20}`,
        format: i % 2 === 0 ? 'cinematic_broll' : TEST_FORMATS[i % TEST_FORMATS.length],
      })
    );
  }
  for (let i = 0; i < 60; i += 1) {
    candidates.push(
      makeMockReelRow({
        idx: 100 + i,
        channel: 'open_discovery',
        handle: `fresh_discovery_${i}`,
      })
    );
  }

  const ranked = rankAndComposeHybridBatch({
    candidates,
    targetClusters: ['filmmaking', 'cinematography'],
    scope: 'my_niche',
    formatFilter: 'all',
    batchSize: 10,
    sortBy: 'fresh_mix',
    sessionSeed: 'test-hybrid-seed',
  });

  assert.equal(ranked.selected.length, 10);
  assert.ok(
    ranked.creatorMatchCount <= 5,
    `Expected <= 5 creator_match reels, got ${ranked.creatorMatchCount}`
  );
  assert.ok(
    ranked.openDiscoveryCount >= 5,
    `Expected >= 5 open_discovery reels, got ${ranked.openDiscoveryCount}`
  );
  assert.equal(
    ranked.uniqueCreatorsCount,
    10,
    'Expected 0 duplicate @creator_handles in a single 10-video batch'
  );

  const formatCounts = new Map<string, number>();
  for (const r of ranked.selected) {
    const f = String(r.video_format || 'unknown');
    formatCounts.set(f, (formatCounts.get(f) ?? 0) + 1);
  }
  for (const [fmt, cnt] of formatCounts.entries()) {
    assert.ok(cnt <= 4, `Expected format "${fmt}" capped <= 4 on All Formats, got ${cnt}`);
  }
});

test('2. Background Replenishment Trigger: >= 25 skips cold & bg scout; < 25 serves from DB & triggers bg scout; < 6 runs Wave 1 cold scout', async () => {
  // 2a: 30 unseen reels (15 creator_match + 15 open_discovery) -> buffer after 10 served = 20 (< 25)
  // Wait: to keep buffer >= 25 AFTER 10 served AND >= 10 per channel left, provide 40 reels (18 creator_match + 22 open_discovery)
  const healthyPool: RadarScoutReelRow[] = [
    ...Array.from({ length: 18 }, (_, i) => makeMockReelRow({ idx: i, channel: 'creator_match' })),
    ...Array.from({ length: 22 }, (_, i) => makeMockReelRow({ idx: 200 + i, channel: 'open_discovery' })),
  ];
  const healthyDb = createInMemoryRadarSupabase(healthyPool);
  let bgTriggerCount = 0;
  let coldScoutCalls = 0;

  const healthyRes = await serveVideoRadarV2Feed(
    {
      userId: 'user-buffer-healthy',
      profileId: 'p1',
      scope: 'my_niche',
      primaryNiche: 'Filmmaking & Storytelling',
      targetLanguage: 'English',
      batchSize: 10,
    },
    {
      supabase: healthyDb.client,
      skipR2Mirror: true,
      awaitSeenWrite: true,
      runColdScoutImpl: async () => {
        coldScoutCalls += 1;
        return {
          savedReels: [],
          creatorMatchSavedCount: 0,
          openDiscoverySavedCount: 0,
          adjacentCraftSavedCount: 0,
          filteredOffLanguageCount: 0,
          filteredMemeSpamCount: 0,
          apiCallsMade: 0,
          queriesUsed: [],
          keysExhausted: false,
          rateLimited: false,
        };
      },
      triggerBackgroundScoutImpl: () => {
        bgTriggerCount += 1;
        return { triggered: true, promise: null };
      },
    }
  );

  assert.equal(healthyRes.reels.length, 10);
  assert.equal(healthyRes.timings.coldScoutMs, 0);
  assert.equal(healthyRes.timings.wavesRun, 0);
  assert.equal(healthyRes.composition.backgroundScoutTriggered, false);
  assert.equal(bgTriggerCount, 0);
  assert.equal(coldScoutCalls, 0);

  // 2b: Low unseen buffer (18 unseen -> 8 remaining < 25, >= 6) -> straight from DB + triggers non-blocking bg scout
  const lowPool: RadarScoutReelRow[] = [
    ...Array.from({ length: 8 }, (_, i) => makeMockReelRow({ idx: 300 + i, channel: 'creator_match' })),
    ...Array.from({ length: 10 }, (_, i) => makeMockReelRow({ idx: 400 + i, channel: 'open_discovery' })),
  ];
  const lowDb = createInMemoryRadarSupabase(lowPool);

  const lowRes = await serveVideoRadarV2Feed(
    {
      userId: 'user-buffer-low',
      profileId: 'p1',
      scope: 'my_niche',
      primaryNiche: 'Filmmaking & Storytelling',
      targetLanguage: 'English',
      batchSize: 10,
    },
    {
      supabase: lowDb.client,
      skipR2Mirror: true,
      awaitSeenWrite: true,
      runColdScoutImpl: async () => {
        coldScoutCalls += 1;
        throw new Error('Should not run cold scout when unseen buffer >= 6');
      },
      triggerBackgroundScoutImpl: () => {
        bgTriggerCount += 1;
        return { triggered: true, promise: null };
      },
    }
  );

  assert.equal(lowRes.reels.length, 10);
  assert.equal(lowRes.timings.coldScoutMs, 0);
  assert.equal(lowRes.timings.wavesRun, 0);
  assert.equal(lowRes.composition.backgroundScoutTriggered, true);
  assert.equal(bgTriggerCount, 1);

  // 2c: Cold start (< 6 unseen reels -> only 2 in DB) -> runs Wave 1 cold scout
  const coldPool: RadarScoutReelRow[] = [
    makeMockReelRow({ idx: 500, channel: 'open_discovery' }),
    makeMockReelRow({ idx: 501, channel: 'open_discovery' }),
  ];
  const coldDb = createInMemoryRadarSupabase(coldPool);

  const coldRes = await serveVideoRadarV2Feed(
    {
      userId: 'user-cold-start',
      profileId: 'p1',
      scope: 'my_niche',
      primaryNiche: 'Filmmaking & Storytelling',
      targetLanguage: 'English',
      batchSize: 10,
    },
    {
      supabase: coldDb.client,
      skipR2Mirror: true,
      awaitSeenWrite: true,
      runColdScoutImpl: async () => {
        coldScoutCalls += 1;
        return {
          savedReels: Array.from({ length: 8 }, (_, i) =>
            makeMockReelRow({ idx: 600 + i, channel: 'open_discovery' })
          ),
          creatorMatchSavedCount: 0,
          openDiscoverySavedCount: 8,
          adjacentCraftSavedCount: 0,
          filteredOffLanguageCount: 0,
          filteredMemeSpamCount: 0,
          apiCallsMade: 3,
          queriesUsed: ['filmmaking lighting'],
          keysExhausted: false,
          rateLimited: false,
        };
      },
      triggerBackgroundScoutImpl: () => ({ triggered: false, promise: null }),
    }
  );

  assert.equal(coldScoutCalls, 1);
  assert.equal(coldRes.timings.wavesRun, 1);
  assert.equal(coldRes.reels.length, 10);
});

test('3. Zero Repeats & Cross-User Isolation: normalized seen exclusion + isolated user/profile lock keys', async () => {
  // Normalization check (shortcode + full permalink + casing collapse identically)
  assert.equal(normalizeRadarVideoId('CyZ987AbC'), 'cyz987abc');
  assert.equal(
    normalizeRadarVideoId('https://www.instagram.com/reel/CyZ987AbC/?igsh=foo'),
    'cyz987abc'
  );

  const pool = Array.from({ length: 24 }, (_, i) =>
    makeMockReelRow({ idx: 700 + i, channel: 'open_discovery' })
  );
  const db = createInMemoryRadarSupabase(pool);

  // Batch 1 for userA
  const batch1 = await serveVideoRadarV2Feed(
    {
      userId: 'userA',
      profileId: 'dna_1',
      scope: 'my_niche',
      primaryNiche: 'Filmmaking',
      targetLanguage: 'English',
      batchSize: 10,
    },
    { supabase: db.client, skipR2Mirror: true, awaitSeenWrite: true }
  );

  // Also explicitly mark a code via full permalink URL
  const targetSkipUrl = pool[20].permalink;
  await recordUserSeenVideoIds({
    userId: 'userA',
    videoIds: [targetSkipUrl],
    supabase: db.client,
    awaitDb: true,
  });

  const seenSet = await loadUserSeenVideoIds({ userId: 'userA', supabase: db.client });
  assert.ok(seenSet.has(pool[20].shortcode.toLowerCase()));

  // Batch 2 for userA must NOT repeat any video from Batch 1 or the skipped permalink
  const batch2 = await serveVideoRadarV2Feed(
    {
      userId: 'userA',
      profileId: 'dna_1',
      scope: 'my_niche',
      primaryNiche: 'Filmmaking',
      targetLanguage: 'English',
      batchSize: 10,
    },
    { supabase: db.client, skipR2Mirror: true, awaitSeenWrite: true }
  );

  const b1Codes = new Set(batch1.reels.map((r) => r.shortcode));
  for (const r of batch2.reels) {
    assert.ok(!b1Codes.has(r.shortcode), `Batch 2 repeated ${r.shortcode}`);
    assert.notEqual(r.shortcode, pool[20].shortcode);
  }

  // Concurrent user lock keys stay completely isolated across users & profiles
  const lockA = buildUserFeedLockKey({
    userId: 'userA',
    profileId: 'p1',
    scope: 'my_niche',
    formatFilter: 'all',
  });
  const lockB = buildUserFeedLockKey({
    userId: 'userB',
    profileId: 'p1',
    scope: 'my_niche',
    formatFilter: 'all',
  });
  const lockAProfile2 = buildUserFeedLockKey({
    userId: 'userA',
    profileId: 'p2',
    scope: 'my_niche',
    formatFilter: 'all',
  });
  assert.notEqual(lockA, lockB);
  assert.notEqual(lockA, lockAProfile2);
});

test('4. Language & Anti-Meme Quality Gate rejects Devanagari/off-language and #indianreels / #bollywood / meme spam', () => {
  const plan = buildDnaRadarPlan({
    primaryNiche: 'Filmmaking & Storytelling',
    targetLanguage: 'English',
  });
  const nowIso = new Date().toISOString();

  const devanagari = filterAndNormalizeScoutedReel({
    parsed: {
      shortcode: 'DEVANAGARI_1',
      permalink: 'https://www.instagram.com/reel/DEVANAGARI_1/',
      creatorHandle: 'hindi_cinema_daily',
      creatorFullName: 'Hindi Cinema',
      creatorAvatarUrl: '',
      caption: 'आज की सबसे बड़ी फिल्म एडिटिंग टिप्स और कैमरा ट्रिक्स #cinema',
      title: 'Hindi tips',
      thumbSourceUrl: '',
      videoSourceUrl: '',
      views: 150_000,
      likes: 8_000,
      comments: 200,
      engagementRate: 5.4,
      postedAt: nowIso,
    },
    plan,
    clusters: ['filmmaking'],
    scoutChannel: 'open_discovery',
    nowIso,
  });
  assert.equal(devanagari.accepted, false);

  const regionalTag = filterAndNormalizeScoutedReel({
    parsed: {
      shortcode: 'INDIANREELS_1',
      permalink: 'https://www.instagram.com/reel/INDIANREELS_1/',
      creatorHandle: 'bolly_edits_club',
      creatorFullName: 'Bolly Edits',
      creatorAvatarUrl: '',
      caption: 'Best transition edit ever #indianreels #bollywood #reelsindia',
      title: 'Bolly edit',
      thumbSourceUrl: '',
      videoSourceUrl: '',
      views: 240_000,
      likes: 12_000,
      comments: 310,
      engagementRate: 5.1,
      postedAt: nowIso,
    },
    plan,
    clusters: ['filmmaking'],
    scoutChannel: 'open_discovery',
    nowIso,
  });
  assert.equal(regionalTag.accepted, false);

  const memeSpam = filterAndNormalizeScoutedReel({
    parsed: {
      shortcode: 'MEME_1',
      permalink: 'https://www.instagram.com/reel/MEME_1/',
      creatorHandle: 'daily_meme_page',
      creatorFullName: 'Funny Pranks & Memes',
      creatorAvatarUrl: '',
      caption: 'Tag a friend lol wait for the prank ending #memes #relatable #funny',
      title: 'Wait for it lol',
      thumbSourceUrl: '',
      videoSourceUrl: '',
      views: 420_000,
      likes: 21_000,
      comments: 400,
      engagementRate: 5.0,
      postedAt: nowIso,
    },
    plan,
    clusters: ['filmmaking'],
    scoutChannel: 'open_discovery',
    nowIso,
  });
  assert.equal(memeSpam.accepted, false);

  const goodCreatorReel = filterAndNormalizeScoutedReel({
    parsed: {
      shortcode: 'GOOD_CRAFT_1',
      permalink: 'https://www.instagram.com/reel/GOOD_CRAFT_1/',
      creatorHandle: 'studio_frame_craft',
      creatorFullName: 'Alex Mercer',
      creatorAvatarUrl: '',
      caption:
        '3 lighting shifts that instantly fix flat talking-head studio shots without buying expensive cinema lamps.',
      title: '3 lighting shifts',
      thumbSourceUrl: '',
      videoSourceUrl: '',
      views: 112_000,
      likes: 5_400,
      comments: 190,
      engagementRate: 4.9,
      postedAt: nowIso,
    },
    plan,
    clusters: ['filmmaking'],
    scoutChannel: 'open_discovery',
    nowIso,
  });
  assert.equal(goodCreatorReel.accepted, true);
  if (goodCreatorReel.accepted) {
    assert.equal(goodCreatorReel.row.language, 'en');
    assert.equal(goodCreatorReel.row.is_low_craft, false);
  }
});

test('5. Auth Speed & Security: token verification cache hits within TTL, skips re-verify when verifiedActor set, and admin-gates ScrapeCreators endpoints', async () => {
  let verifierCalls = 0;
  const fakeJwt = createFakeJwtWithFutureExp();

  setSupabaseTokenVerifierForTests(async (token) => {
    verifierCalls += 1;
    if (token === fakeJwt) {
      return {
        uid: 'non-admin-user-1',
        id: 'non-admin-user-1',
        email: 'creator@example.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    return null;
  });

  const first = await verifySupabaseToken(fakeJwt);
  const second = await verifySupabaseToken(fakeJwt);
  assert.equal(first.uid, 'non-admin-user-1');
  assert.equal(second.uid, 'non-admin-user-1');
  assert.equal(verifierCalls, 1, 'Expected 2nd token verify within TTL to hit in-memory cache');

  // resolveUserAIContext must NOT call verifySupabaseToken again when req.verifiedActor is pre-attached
  const reqWithPreVerified = {
    verifiedActor: {
      kind: 'supabase' as const,
      id: 'non-admin-user-1',
      uid: 'non-admin-user-1',
      email: 'creator@example.com',
      isAdmin: false,
    },
    header: (name: string) =>
      name.toLowerCase() === 'authorization' ? `Bearer ${fakeJwt}.${Math.random()}` : undefined,
    body: {
      aiContext: {
        nicheLabel: 'Filmmaking & Editing',
      },
    },
  } as unknown as Request;

  await resolveUserAIContext(reqWithPreVerified);
  assert.equal(verifierCalls, 1, 'Expected resolveUserAIContext to reuse req.verifiedActor');

  // Admin-gated routes on Express router: unauth -> 401, non-admin -> 403
  const app = express();
  app.use(express.json());
  app.use(createReelsFeedRouter());
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const unauthSync = await fetch(`${baseUrl}/api/system/scrapecreators/sync-keys`, {
      method: 'POST',
    });
    assert.equal(unauthSync.status, 401);

    const unauthCheck = await fetch(`${baseUrl}/api/system/scrapecreators/check-keys`, {
      method: 'POST',
    });
    assert.equal(unauthCheck.status, 401);

    const nonAdminSync = await fetch(`${baseUrl}/api/system/scrapecreators/sync-keys`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${fakeJwt}` },
    });
    assert.equal(nonAdminSync.status, 403);

    const nonAdminCheck = await fetch(`${baseUrl}/api/system/scrapecreators/check-keys`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${fakeJwt}` },
    });
    assert.equal(nonAdminCheck.status, 403);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
});

test('6. No Silent 0-Reel 429 / Exhausted Error: throws explicit error instead of returning empty success payload', async () => {
  const emptyDb = createInMemoryRadarSupabase([]);

  await assert.rejects(
    () =>
      serveVideoRadarV2Feed(
        {
          userId: 'user-429',
          profileId: 'p1',
          scope: 'my_niche',
          primaryNiche: 'Filmmaking',
          targetLanguage: 'English',
        },
        {
          supabase: emptyDb.client,
          skipR2Mirror: true,
          runColdScoutImpl: async () => ({
            savedReels: [],
            creatorMatchSavedCount: 0,
            openDiscoverySavedCount: 0,
            adjacentCraftSavedCount: 0,
            filteredOffLanguageCount: 0,
            filteredMemeSpamCount: 0,
            apiCallsMade: 1,
            queriesUsed: ['filmmaking'],
            keysExhausted: false,
            rateLimited: true,
            error: 'All ScrapeCreators API keys hit HTTP 429 rate limit.',
          }),
        }
      ),
    AllScrapeCreatorsKeysRateLimitedError
  );

  await assert.rejects(
    () =>
      serveVideoRadarV2Feed(
        {
          userId: 'user-402',
          profileId: 'p1',
          scope: 'my_niche',
          primaryNiche: 'Filmmaking',
          targetLanguage: 'English',
        },
        {
          supabase: emptyDb.client,
          skipR2Mirror: true,
          runColdScoutImpl: async () => ({
            savedReels: [],
            creatorMatchSavedCount: 0,
            openDiscoverySavedCount: 0,
            adjacentCraftSavedCount: 0,
            filteredOffLanguageCount: 0,
            filteredMemeSpamCount: 0,
            apiCallsMade: 1,
            queriesUsed: ['filmmaking'],
            keysExhausted: true,
            rateLimited: false,
            error: 'All ScrapeCreators API keys exhausted.',
          }),
        }
      ),
    AllScrapeCreatorsKeysExhaustedError
  );
});

test('7. Taste Extraction & Anti-Creator-Tunneling Cap: extracts deterministic 5-axis features in <10ms and caps creator handle <= 0.15', async () => {
  const startMs = performance.now();
  const feats = extractReelTasteFeatures({
    title: 'Solo filmmaking discipline breakdown on https://example.com',
    caption: 'Watch this video reel for lighting tips! Link in bio #solofilmmaking',
    creator_handle: '@Creator_Alpha',
    video_format: 'talking_head',
    niche_clusters: ['solo-filmmaking', 'ch:open_discovery', 'lang:en', 'fmt:talking_head', 'discipline'],
    trend_keywords: ['discipline', 'lighting tips'],
    duration_sec: 42,
  });
  const elapsedMs = performance.now() - startMs;

  assert.ok(elapsedMs < 10, `Expected <10ms feature extraction, took ${elapsedMs.toFixed(2)}ms`);
  assert.equal(feats.videoFormat, 'talking_head');
  assert.equal(feats.creatorHandle, 'creator_alpha');
  assert.equal(feats.durationBucket, 'mid');
  assert.deepEqual(feats.clusters, ['solo-filmmaking', 'discipline', 'lighting tips']);
  assert.ok(!feats.keywords.includes('https'));
  assert.ok(!feats.keywords.includes('video'));
  assert.ok(!feats.keywords.includes('reel'));
  assert.ok(!feats.keywords.includes('bio'));
  assert.ok(feats.keywords.includes('discipline') || feats.keywords.includes('lighting tips'));

  const db = createInMemoryRadarSupabase([]);
  for (let i = 0; i < 4; i += 1) {
    await recordRadarFeedback({
      userId: 'user-cap-1',
      profileId: 'p-cap',
      videoId: `ALPHA_${i}`,
      signal: 'more_like_this',
      reelMetadata: {
        title: 'Solo filmmaking discipline system',
        caption: 'How solo founders film disciplined storytelling essays daily',
        creator_handle: '@creator_alpha',
        video_format: 'talking_head',
        niche_clusters: ['solo-filmmaking', 'discipline'],
      },
      supabase: db.client,
    });
  }

  const profile = await getRadarTasteProfile({
    userId: 'user-cap-1',
    profileId: 'p-cap',
    supabase: db.client,
  });
  assert.equal(profile.signalCount, 4);
  const creatorWeight = profile.tasteVector.creators['creator_alpha'] ?? 0;
  assert.ok(
    creatorWeight > 0 && creatorWeight <= 0.15,
    `Expected creator weight capped <= 0.15, got ${creatorWeight}`
  );

  const affinitySameCreatorDiffStyle = computeTasteAffinityScore(
    {
      title: 'Random cooking vlog',
      caption: 'Making pancakes in the morning',
      creator_handle: '@creator_alpha',
      video_format: 'cinematic_broll',
      niche_clusters: ['cooking'],
    },
    profile
  );
  assert.ok(
    affinitySameCreatorDiffStyle.creatorComponent <= 28 * 0.15 + 0.01,
    `Expected creatorComponent <= 15% of max boost, got ${affinitySameCreatorDiffStyle.creatorComponent}`
  );
});

test('8. Anti-Echo-Chamber Taste Ranking & Steered Query: boosts matching style across OTHER creators while keeping ~40% exploration & creator diversity', async () => {
  const candidates: RadarScoutReelRow[] = [];

  // 4 reels from liked @creator_alpha (same creator must be capped to <= 1 per 10-video batch!)
  for (let i = 0; i < 4; i += 1) {
    candidates.push({
      ...makeMockReelRow({
        idx: 600 + i,
        channel: 'open_discovery',
        handle: 'creator_alpha',
        format: 'talking_head',
        clusters: ['solo-filmmaking', 'discipline'],
      }),
      title: `Solo filmmaking discipline breakdown #${i}`,
      caption: 'Daily solo filmmaking discipline framework for retention',
    });
  }

  // 5 matching style reels from OTHER creators (@creator_beta_*)
  for (let i = 0; i < 5; i += 1) {
    candidates.push({
      ...makeMockReelRow({
        idx: 620 + i,
        channel: 'open_discovery',
        handle: `creator_beta_${i}`,
        format: 'talking_head',
        clusters: ['solo-filmmaking', 'discipline'],
      }),
      title: `Solo filmmaking discipline storytelling #${i}`,
      caption: 'Why solo filmmaking discipline beats gear upgrades',
      outlier_score: 2.2,
    });
  }

  // 10 diverse exploration reels with different formats/angles & slightly higher baseline outlier
  for (let i = 0; i < 10; i += 1) {
    candidates.push({
      ...makeMockReelRow({
        idx: 650 + i,
        channel: i % 3 === 0 ? 'creator_match' : 'open_discovery',
        handle: `explorer_creator_${i}`,
        format: i % 2 === 0 ? 'cinematic_broll' : 'listicle_tips',
        clusters: ['color-grading', 'lighting-craft'],
      }),
      title: `Lighting & camera blocking workshop #${i}`,
      caption: 'Color grading LUTs and atmospheric framing guide',
      outlier_score: 4.1,
    });
  }

  const db = createInMemoryRadarSupabase(candidates);
  for (let i = 0; i < 3; i += 1) {
    await recordRadarFeedback({
      userId: 'user-taste-rank',
      profileId: 'p-main',
      videoId: `ALPHA_SEED_${i}`,
      signal: 'more_like_this',
      reelMetadata: {
        title: 'Solo filmmaking discipline system',
        caption: 'Solo filmmaking discipline hooks',
        creator_handle: 'creator_alpha',
        video_format: 'talking_head',
        niche_clusters: ['solo-filmmaking', 'discipline'],
      },
      supabase: db.client,
    });
  }

  const profile = await getRadarTasteProfile({
    userId: 'user-taste-rank',
    profileId: 'p-main',
    supabase: db.client,
  });

  const ranked = rankAndComposeHybridBatch({
    candidates,
    targetClusters: ['solo-filmmaking', 'lighting-craft', 'color-grading'],
    scope: 'my_niche',
    formatFilter: 'all',
    batchSize: 10,
    sortBy: 'fresh_mix',
    sessionSeed: 'taste-echo-test',
    tasteProfile: profile,
  });

  assert.equal(ranked.selected.length, 10);
  assert.equal(ranked.uniqueCreatorsCount, 10, 'Expected zero duplicate handles in batch');
  const alphaCount = ranked.selected.filter((r) => r.creator_handle === 'creator_alpha').length;
  assert.ok(alphaCount <= 1, `Expected @creator_alpha capped <= 1, got ${alphaCount}`);

  const betaMatches = ranked.selected.filter((r) => r.creator_handle.startsWith('creator_beta_')).length;
  assert.ok(
    betaMatches >= 2,
    `Expected matching style from OTHER creators (@creator_beta_*) lifted into batch, got ${betaMatches}`
  );
  assert.ok(
    ranked.tasteGuidedCount >= 4 && ranked.explorationCount >= 4,
    `Expected balanced ~60/40 blend, got guided=${ranked.tasteGuidedCount} exploration=${ranked.explorationCount}`
  );
  assert.ok(
    ranked.openDiscoveryCount >= 5,
    `Expected V2 open_discovery >= 5 preserved, got ${ranked.openDiscoveryCount}`
  );

  // Also verify real scout steers AT MOST 1 open_discovery query toward learned format/angle
  const scoutPlan = buildDnaRadarPlan({
    primaryNiche: 'Filmmaking & Storytelling',
    targetLanguage: 'English',
  });
  const scoutedUrls: string[] = [];
  const scoutRes = await executeHybridRadarScout({
    plan: scoutPlan,
    scope: 'my_niche',
    mode: 'background_refill',
    tasteProfile: profile,
    freshPull: true,
    deps: {
      supabase: db.client,
      skipR2Mirror: true,
      scrapeJsonImpl: async (pathAndQuery: string) => {
        scoutedUrls.push(pathAndQuery);
        return { reels: [], items: [], profiles: [] };
      },
    },
  });
  const openTopicQueries = scoutRes.queriesUsed.filter((q) => !q.startsWith('@') && !q.startsWith('creator:'));
  assert.ok(openTopicQueries.length >= 2, `Expected >= 2 open topic queries, got ${openTopicQueries.join(', ')}`);
  const steeredMatches = openTopicQueries.filter((q) => q.includes('discipline') || q.includes('talking head'));
  assert.equal(
    steeredMatches.length,
    1,
    `Expected AT MOST 1 open_discovery query steered by taste, got ${steeredMatches.length} (${openTopicQueries.join(', ')})`
  );
});

test('9. Toggle Off & Mild Less-Like-This Calibration: remove clears item and skip softly calibrates without wiping DNA', async () => {
  const db = createInMemoryRadarSupabase([]);
  await recordRadarFeedback({
    userId: 'user-toggle',
    profileId: 'default',
    videoId: 'VID_A',
    signal: 'more_like_this',
    reelMetadata: {
      title: 'Documentary storytelling pacing',
      creator_handle: 'creator_one',
      video_format: 'storytelling_minidoc',
      niche_clusters: ['storytelling'],
    },
    supabase: db.client,
  });

  await recordRadarFeedback({
    userId: 'user-toggle',
    profileId: 'default',
    videoId: 'VID_B',
    signal: 'less_like_this',
    reelMetadata: {
      title: 'Quick gear listicle',
      creator_handle: 'creator_two',
      video_format: 'listicle_tips',
      niche_clusters: ['gear-reviews'],
    },
    supabase: db.client,
  });

  const midProfile = await getRadarTasteProfile({
    userId: 'user-toggle',
    profileId: 'default',
    supabase: db.client,
  });
  assert.equal(midProfile.signalCount, 2);
  assert.ok((midProfile.tasteVector.formats['storytelling_minidoc'] ?? 0) > 0);
  assert.ok((midProfile.tasteVector.formats['listicle_tips'] ?? 0) < 0);

  // Toggle off VID_A (mixed-case input normalizes identically)
  const afterRemove = await recordRadarFeedback({
    userId: 'user-toggle',
    profileId: 'default',
    videoId: 'vid_a',
    signal: 'remove',
    supabase: db.client,
  });
  assert.equal(afterRemove.signalCount, 1);
  assert.equal(afterRemove.likedVideoIds.length, 0);
});

test('10. Instant Taste Reset: clears taste rows, resets signalCount=0, restores baseline ranking, and NEVER clears user_seen_videos', async () => {
  const pool: RadarScoutReelRow[] = [
    ...Array.from({ length: 12 }, (_, i) =>
      makeMockReelRow({
        idx: 800 + i,
        channel: i < 4 ? 'creator_match' : 'open_discovery',
        format: i < 4 ? 'talking_head' : 'cinematic_broll',
        clusters: i < 4 ? ['discipline', 'solo-filmmaking'] : ['cinematography'],
      })
    ),
    ...Array.from({ length: 8 }, (_, i) =>
      makeMockReelRow({
        idx: 840 + i,
        channel: 'open_discovery',
        format: 'tutorial_breakdown',
        clusters: ['lighting'],
      })
    ),
  ];
  const db = createInMemoryRadarSupabase(pool);

  // Pre-seed user_seen_videos
  await recordUserSeenVideoIds({
    userId: 'user-reset-1',
    videoIds: ['ALREADY_SEEN_1', 'ALREADY_SEEN_2'],
    supabase: db.client,
    awaitDb: true,
  });
  assert.equal(db.seenRows.size, 2);

  // Baseline rank before any feedback
  const baseline = rankAndComposeHybridBatch({
    candidates: pool,
    targetClusters: ['cinematography', 'lighting'],
    scope: 'my_niche',
    formatFilter: 'all',
    batchSize: 10,
    sortBy: 'fresh_mix',
    sessionSeed: 'reset-baseline-seed',
    tasteProfile: null,
  });

  // Record feedback to tilt taste
  for (let i = 0; i < 3; i += 1) {
    await recordRadarFeedback({
      userId: 'user-reset-1',
      profileId: 'p1',
      videoId: `LIKE_${i}`,
      signal: 'more_like_this',
      reelMetadata: {
        title: 'Discipline solo filmmaking',
        creator_handle: `h_${i}`,
        video_format: 'talking_head',
        niche_clusters: ['discipline'],
      },
      supabase: db.client,
    });
  }
  const tunedProfile = await getRadarTasteProfile({
    userId: 'user-reset-1',
    profileId: 'p1',
    supabase: db.client,
  });
  assert.equal(tunedProfile.signalCount, 3);
  assert.equal(db.feedbackRows.size, 3);

  // Reset taste
  const resetProfile = await resetRadarTasteProfile({
    userId: 'user-reset-1',
    profileId: 'p1',
    supabase: db.client,
  });
  assert.equal(resetProfile.signalCount, 0);
  assert.deepEqual(resetProfile.likedVideoIds, []);
  assert.equal(Object.keys(resetProfile.tasteVector.formats).length, 0);
  assert.ok(resetProfile.lastResetAt);
  assert.equal(db.feedbackRows.size, 0, 'Expected user_radar_feedback rows deleted on reset');

  // Verify user_seen_videos was NEVER touched
  assert.equal(db.seenRows.size, 2, 'Reset MUST NOT clear user_seen_videos');
  const seenAfter = await loadUserSeenVideoIds({ userId: 'user-reset-1', supabase: db.client });
  assert.ok(seenAfter.has('already_seen_1') && seenAfter.has('already_seen_2'));

  // Re-fetch taste & verify identical ranking to baseline
  const afterResetRank = rankAndComposeHybridBatch({
    candidates: pool,
    targetClusters: ['cinematography', 'lighting'],
    scope: 'my_niche',
    formatFilter: 'all',
    batchSize: 10,
    sortBy: 'fresh_mix',
    sessionSeed: 'reset-baseline-seed',
    tasteProfile: await getRadarTasteProfile({
      userId: 'user-reset-1',
      profileId: 'p1',
      supabase: db.client,
    }),
  });
  assert.deepEqual(
    afterResetRank.selected.map((r) => r.shortcode),
    baseline.selected.map((r) => r.shortcode),
    'Expected ranking order after reset to match clean DNA baseline'
  );
});

test('11. Multi-Profile Isolation: profile-a signals and resets never affect profile-b', async () => {
  const db = createInMemoryRadarSupabase([]);

  await recordRadarFeedback({
    userId: 'user-multi',
    profileId: 'profile-a',
    videoId: 'VID_PA_1',
    signal: 'more_like_this',
    reelMetadata: {
      title: 'SaaS founder growth teardown',
      creator_handle: 'saas_guru',
      video_format: 'talking_head',
      niche_clusters: ['saas-growth'],
    },
    supabase: db.client,
  });

  await recordRadarFeedback({
    userId: 'user-multi',
    profileId: 'profile-b',
    videoId: 'VID_PB_1',
    signal: 'more_like_this',
    reelMetadata: {
      title: 'Minimalist espresso slow pour',
      creator_handle: 'coffee_craft',
      video_format: 'cinematic_broll',
      niche_clusters: ['specialty-coffee'],
    },
    supabase: db.client,
  });

  const profA = await getRadarTasteProfile({
    userId: 'user-multi',
    profileId: 'profile-a',
    supabase: db.client,
  });
  const profB = await getRadarTasteProfile({
    userId: 'user-multi',
    profileId: 'profile-b',
    supabase: db.client,
  });

  assert.equal(profA.signalCount, 1);
  assert.deepEqual(profA.likedVideoIds, ['vid_pa_1']);
  assert.ok('talking_head' in profA.tasteVector.formats);
  assert.ok(!('cinematic_broll' in profA.tasteVector.formats));

  assert.equal(profB.signalCount, 1);
  assert.deepEqual(profB.likedVideoIds, ['vid_pb_1']);
  assert.ok('cinematic_broll' in profB.tasteVector.formats);
  assert.ok(!('talking_head' in profB.tasteVector.formats));

  // Reset only profile-a
  await resetRadarTasteProfile({
    userId: 'user-multi',
    profileId: 'profile-a',
    supabase: db.client,
  });

  const profAAfter = await getRadarTasteProfile({
    userId: 'user-multi',
    profileId: 'profile-a',
    supabase: db.client,
  });
  const profBAfter = await getRadarTasteProfile({
    userId: 'user-multi',
    profileId: 'profile-b',
    supabase: db.client,
  });
  assert.equal(profAAfter.signalCount, 0);
  assert.equal(profBAfter.signalCount, 1, 'Resetting profile-a must leave profile-b intact');
});

test('12. Taste HTTP Routes: validates input, derives userId from verified JWT (ignoring spoofed body.userId), persists & resets', async () => {
  const fakeJwt = createFakeJwtWithFutureExp();
  setSupabaseTokenVerifierForTests(async (token) => {
    if (token === fakeJwt) {
      return {
        uid: 'verified-taste-user',
        id: 'verified-taste-user',
        email: 'verified@example.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    return null;
  });

  const db = createInMemoryRadarSupabase([]);
  const app = express();
  app.use(express.json());
  app.use(createReelsFeedRouter({ getSupabaseClient: () => db.client }));
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // Reject invalid signal
    const badRes = await fetch(`${baseUrl}/api/reels/feedback`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fakeJwt}`,
      },
      body: JSON.stringify({
        profileId: 'p-http',
        videoId: 'HTTP_1',
        signal: 'invalid_signal',
      }),
    });
    assert.equal(badRes.status, 400);

    // Record more_like_this (even if spoofed userId is passed in body, verified JWT owns row)
    const likeRes = await fetch(`${baseUrl}/api/reels/feedback`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fakeJwt}`,
      },
      body: JSON.stringify({
        userId: 'spoofed-attacker-id',
        profileId: 'p-http',
        videoId: 'HTTP_REEL_1',
        signal: 'more_like_this',
        reelMetadata: {
          title: 'Documentary color grading tips',
          creator_handle: 'color_artist',
          video_format: 'tutorial_breakdown',
          niche_clusters: ['color-grading'],
        },
      }),
    });
    assert.equal(likeRes.status, 200);
    const likeBody = (await likeRes.json()) as {
      ok: boolean;
      signalCount: number;
      likedVideoIds: string[];
    };
    assert.equal(likeBody.ok, true);
    assert.equal(likeBody.signalCount, 1);
    assert.deepEqual(likeBody.likedVideoIds, ['http_reel_1']);
    assert.ok(db.tasteRows.has('verified-taste-user::p-http'));
    assert.ok(!db.tasteRows.has('spoofed-attacker-id::p-http'));

    // GET /api/reels/taste returns persisted profile
    const getRes = await fetch(`${baseUrl}/api/reels/taste?profileId=p-http`, {
      headers: { Authorization: `Bearer ${fakeJwt}` },
    });
    assert.equal(getRes.status, 200);
    const getBody = (await getRes.json()) as {
      signalCount: number;
      likedVideoIds: string[];
      tasteSummary: { topFormats: string[] };
    };
    assert.equal(getBody.signalCount, 1);
    assert.deepEqual(getBody.likedVideoIds, ['http_reel_1']);
    assert.ok(getBody.tasteSummary.topFormats.includes('tutorial_breakdown'));

    // POST /api/reels/taste/reset wipes taste cleanly
    const resetRes = await fetch(`${baseUrl}/api/reels/taste/reset`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fakeJwt}`,
      },
      body: JSON.stringify({ profileId: 'p-http', userId: 'spoofed-attacker-id' }),
    });
    assert.equal(resetRes.status, 200);
    const resetBody = (await resetRes.json()) as { ok: boolean; signalCount: number };
    assert.equal(resetBody.ok, true);
    assert.equal(resetBody.signalCount, 0);

    const getAfterRes = await fetch(`${baseUrl}/api/reels/taste?profileId=p-http`, {
      headers: { Authorization: `Bearer ${fakeJwt}` },
    });
    const getAfterBody = (await getAfterRes.json()) as { signalCount: number; likedVideoIds: string[] };
    assert.equal(getAfterBody.signalCount, 0);
    assert.deepEqual(getAfterBody.likedVideoIds, []);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
});
