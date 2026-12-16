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
  filterAndNormalizeScoutedReel,
  loadUserSeenVideoIds,
  normalizeRadarVideoId,
  rankAndComposeHybridBatch,
  recordUserSeenVideoIds,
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
  const reels = [...initialReels];

  const makeQueryChain = (table: string) => {
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    let rowLimit = 200;

    const chain = {
      select: () => chain,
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
        if (table === 'user_seen_videos') {
          const userFilter = filters[0];
          const matched = Array.from(seenRows)
            .map((key) => {
              const [uid, video_id] = key.split('::');
              return { user_id: uid, video_id, seen_at: new Date().toISOString() };
            })
            .filter((row) => !userFilter || userFilter(row))
            .slice(0, rowLimit);
          return Promise.resolve({ data: matched, error: null });
        }
        if (table === 'global_reels') {
          const matched = reels
            .filter((r) => filters.every((fn) => fn(r as unknown as Record<string, unknown>)))
            .slice(0, rowLimit);
          return Promise.resolve({ data: matched, error: null });
        }
        return Promise.resolve({ data: [], error: null });
      },
      upsert: (rows: Array<Record<string, unknown>>) => {
        if (table === 'user_seen_videos') {
          for (const row of rows) {
            const uid = String(row.user_id || '').trim();
            const vid = String(row.video_id || '').trim();
            if (uid && vid) seenRows.add(`${uid}::${vid}`);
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
