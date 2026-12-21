import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import type { GlobalReelItem } from '../types/reelsFeed.ts';
import {
  buildVideoRadarDeckKey,
  clearVideoRadarRamForTests,
  clearVideoRadarSessionDeckForTests,
  countMatchingUnseenInDeck,
  DECK_CAPTION_MAX_CHARS,
  loadDeckSnapshot,
  markReelSeen,
  MAX_PERSISTED_DECK_REELS,
  MAX_SEEN_SHORTCODES,
  NON_R2_REEL_TTL_MS,
  removeReelFromDeck,
  saveDeckSnapshot,
  shuffleUnseenDeck,
  toDeckReelSummary,
  updateDeckScrollTop,
  VIDEO_RADAR_DECK_STORAGE_PREFIX,
  type VideoRadarDeckStorageLike,
} from './videoRadarSessionDeck.ts';

function createMemoryStorage(opts?: {
  maxBytes?: number;
  failFirstWrites?: number;
}): VideoRadarDeckStorageLike & {
  map: Map<string, string>;
  setItemCalls: number;
} {
  const map = new Map<string, string>();
  let remainingFailures = opts?.failFirstWrites ?? 0;
  return {
    map,
    setItemCalls: 0,
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      this.setItemCalls += 1;
      if (remainingFailures > 0) {
        remainingFailures -= 1;
        const err = new Error('QuotaExceededError: simulated storage full');
        err.name = 'QuotaExceededError';
        throw err;
      }
      if (typeof opts?.maxBytes === 'number' && value.length > opts.maxBytes) {
        const err = new Error('QuotaExceededError: payload exceeds simulated quota');
        err.name = 'QuotaExceededError';
        throw err;
      }
      map.set(key, value);
    },
    removeItem(key: string) {
      map.delete(key);
    },
  };
}

function makeReel(idx: number, overrides: Partial<GlobalReelItem> & { raw_payload?: unknown } = {}): GlobalReelItem {
  const code = overrides.shortcode || `DECK_REEL_${idx}`;
  const base: GlobalReelItem & { raw_payload?: unknown } = {
    shortcode: code,
    permalink: `https://www.instagram.com/reel/${code}/`,
    creator_handle: overrides.creator_handle || `creator_${idx % 8}`,
    title: overrides.title || `High-craft filmmaking lighting tutorial #${idx}`,
    caption:
      overrides.caption ||
      `How we lit this documentary scene with one key light and crisp sound design (${idx}).`,
    thumb_r2_url: overrides.thumb_r2_url !== undefined ? overrides.thumb_r2_url : `https://cdn.example.com/thumbs/${code}.webp`,
    thumb_proxy_url: `/api/reels/${code}/thumb`,
    video_r2_url: overrides.video_r2_url !== undefined ? overrides.video_r2_url : null,
    video_cached: Boolean(overrides.video_r2_url),
    views: overrides.views ?? 120_000 + idx * 1_000,
    likes: overrides.likes ?? 5_200 + idx * 40,
    comments: overrides.comments ?? 180 + idx,
    outlier_score: overrides.outlier_score ?? 3.4,
    engagement_rate: overrides.engagement_rate ?? 4.8,
    posted_at: overrides.posted_at ?? '2026-12-01T10:00:00.000Z',
    last_stats_refresh_at: null,
    duration_sec: overrides.duration_sec ?? 38,
    video_format: overrides.video_format ?? (idx % 2 === 0 ? 'talking_head' : 'tutorial_breakdown'),
    niche_tags: overrides.niche_tags ?? ['filmmaking'],
    niche_clusters: overrides.niche_clusters ?? ['filmmaking'],
    trend_keywords: overrides.trend_keywords ?? ['lighting'],
    search_tags: overrides.search_tags ?? ['lang:en', 'presenter:male'],
    ai_breakdown:
      overrides.ai_breakdown !== undefined
        ? overrides.ai_breakdown
        : { hook: 'Huge nested AI breakdown blob that must be stripped in localStorage' },
    transcript:
      overrides.transcript !== undefined
        ? overrides.transcript
        : 'Long verbatim transcript text that should never bloat iOS Safari localStorage...',
    raw_payload: overrides.raw_payload ?? { hugeRawApiDump: 'x'.repeat(2000) },
  };
  return base;
}

beforeEach(() => {
  clearVideoRadarSessionDeckForTests(null);
});

test('1. Partitioning & Quota-Safe Compact Mirror: strips heavy fields, truncates caption <= 240 chars, preserves full RAM objects', () => {
  const storage = createMemoryStorage();
  const keyA = buildVideoRadarDeckKey({
    userId: 'user-1',
    activeProfileId: 'prof-a',
    nicheKey: 'Solo Filmmaking',
    language: 'English',
  });
  const keyB = buildVideoRadarDeckKey({
    userId: 'user-1',
    activeProfileId: 'prof-b',
    nicheKey: 'Solo Filmmaking',
    language: 'English',
  });
  assert.notEqual(keyA, keyB);
  assert.equal(keyA, 'user-1:prof-a:solo-filmmaking:english');

  const longCaption = 'A'.repeat(500);
  const reel = makeReel(1, { caption: longCaption });

  saveDeckSnapshot(
    keyA,
    {
      loadedReels: [reel],
      scrollTop: 742,
      activeFilters: { formatFilter: 'all', language: 'English' },
    },
    { storage, nowMs: 1_000_000 }
  );

  // RAM returns full object including transcript & ai_breakdown
  const ramSnap = loadDeckSnapshot(keyA, { storage, nowMs: 1_000_100 });
  assert.ok(ramSnap);
  assert.equal(ramSnap.source, 'ram');
  assert.equal(ramSnap.scrollTop, 742);
  assert.equal(ramSnap.loadedReels[0].transcript, reel.transcript);
  assert.ok(ramSnap.loadedReels[0].ai_breakdown);

  // Isolated partition returns null
  assert.equal(loadDeckSnapshot(keyB, { storage, nowMs: 1_000_100 }), null);

  // localStorage payload strips heavy fields & truncates caption to <= 240 chars
  const rawStored = storage.getItem(`${VIDEO_RADAR_DECK_STORAGE_PREFIX}${keyA}`);
  assert.ok(rawStored);
  assert.ok(!rawStored.includes('ai_breakdown'), 'localStorage must strip ai_breakdown');
  assert.ok(!rawStored.includes('transcript'), 'localStorage must strip transcript');
  assert.ok(!rawStored.includes('raw_payload'), 'localStorage must strip raw_payload');
  assert.ok(!rawStored.includes('hugeRawApiDump'), 'localStorage must strip raw_payload contents');

  const summary = toDeckReelSummary(reel, 1_000_000);
  assert.ok(summary.caption.length <= DECK_CAPTION_MAX_CHARS);
});

test('2. QuotaExceededError Auto Half-Trim Recovery & Hard Caps (<= 200 reels, <= 600 FIFO seenShortcodes)', () => {
  const tightStorage = createMemoryStorage({ maxBytes: 18_000 });
  const deckKey = buildVideoRadarDeckKey({
    userId: 'u-cap',
    activeProfileId: 'p1',
    nicheKey: 'beauty',
    language: 'en',
  });

  const manyReels = Array.from({ length: 260 }, (_, i) => makeReel(i));
  const manySeen = Array.from({ length: 720 }, (_, i) => `SEEN_CODE_${i}`);

  // Must NOT throw even under tight storage quota
  assert.doesNotThrow(() => {
    saveDeckSnapshot(
      deckKey,
      {
        loadedReels: manyReels,
        seenShortcodes: manySeen,
      },
      { storage: tightStorage, nowMs: 2_000_000 }
    );
  });

  assert.ok(tightStorage.setItemCalls >= 2, 'Expected half-trim retry on QuotaExceededError');
  const storedRaw = tightStorage.getItem(`${VIDEO_RADAR_DECK_STORAGE_PREFIX}${deckKey}`);
  assert.ok(storedRaw, 'Expected trimmed payload to succeed in localStorage');
  assert.ok(storedRaw.length <= 18_000);

  // Verify FIFO cap of 600 seenShortcodes & 200 reels in normal storage
  const normalStorage = createMemoryStorage();
  clearVideoRadarRamForTests();
  saveDeckSnapshot(
    deckKey,
    {
      loadedReels: manyReels,
      seenShortcodes: manySeen,
    },
    { storage: normalStorage, nowMs: 2_000_000 }
  );
  const parsed = JSON.parse(
    normalStorage.getItem(`${VIDEO_RADAR_DECK_STORAGE_PREFIX}${deckKey}`)!
  ) as { loadedReels: unknown[]; seenShortcodes: string[] };
  assert.equal(parsed.loadedReels.length, MAX_PERSISTED_DECK_REELS);
  assert.equal(parsed.seenShortcodes.length, MAX_SEEN_SHORTCODES);
  assert.equal(parsed.seenShortcodes[0], 'seen_code_120', 'FIFO eviction must drop oldest seen codes');
  assert.equal(parsed.seenShortcodes[parsed.seenShortcodes.length - 1], 'seen_code_719');
});

test('3. 4-Hour Non-R2 Expiry: expires reels lacking thumbnail_r2_url & video_r2_url after 4h while preserving R2-backed reels', () => {
  const storage = createMemoryStorage();
  const deckKey = buildVideoRadarDeckKey({
    userId: 'u-ttl',
    activeProfileId: 'p1',
    nicheKey: 'fitness',
    language: 'en',
  });
  const t0 = 10_000_000;

  const nonR2Reel = makeReel(1, {
    shortcode: 'NO_R2_OLD',
    thumb_r2_url: null,
    video_r2_url: null,
  });
  const thumbR2Reel = makeReel(2, {
    shortcode: 'HAS_THUMB_R2',
    thumb_r2_url: 'https://r2.example.com/thumbs/HAS_THUMB_R2.webp',
    video_r2_url: null,
  });
  const videoR2Reel = makeReel(3, {
    shortcode: 'HAS_VIDEO_R2',
    thumb_r2_url: null,
    video_r2_url: 'https://r2.example.com/videos/HAS_VIDEO_R2.mp4',
  });

  saveDeckSnapshot(
    deckKey,
    { loadedReels: [nonR2Reel, thumbR2Reel, videoR2Reel] },
    { storage, nowMs: t0 }
  );

  // Simulate full browser reload after 4h + 1 minute
  clearVideoRadarRamForTests();
  const reloaded = loadDeckSnapshot(deckKey, {
    storage,
    nowMs: t0 + NON_R2_REEL_TTL_MS + 60_000,
  });
  assert.ok(reloaded);
  assert.equal(reloaded.source, 'localStorage');
  const codes = reloaded.loadedReels.map((r) => r.shortcode);
  assert.ok(!codes.includes('NO_R2_OLD'), 'Non-R2 reel must expire after 4 hours');
  assert.ok(codes.includes('HAS_THUMB_R2'), 'R2-thumbnail reel must remain valid after 4 hours');
  assert.ok(codes.includes('HAS_VIDEO_R2'), 'R2-video reel must remain valid after 4 hours');
});

test('4. markReelSeen, removeReelFromDeck & updateDeckScrollTop: hidden cards never resurrect across reload/tab-switch', () => {
  const storage = createMemoryStorage();
  const deckKey = buildVideoRadarDeckKey({
    userId: 'u-hide',
    activeProfileId: 'p1',
    nicheKey: 'coaching',
    language: 'en',
  });
  const reels = Array.from({ length: 6 }, (_, i) => makeReel(i + 1));
  saveDeckSnapshot(deckKey, { loadedReels: reels, scrollTop: 320 }, { storage, nowMs: 5_000_000 });

  // Mark card 1 as seen -> stays in loadedReels (no scroll jump!), removed from unseenDeck
  const seenRes = markReelSeen(deckKey, 'DECK_REEL_1', { storage });
  assert.equal(seenRes.seenCount, 1);
  assert.equal(seenRes.remainingUnseenCount, 5);
  const afterSeen = loadDeckSnapshot(deckKey, { storage })!;
  assert.equal(afterSeen.loadedReels.length, 6);
  assert.equal(afterSeen.unseenDeck.length, 5);

  // Hide card 2 -> purged from BOTH loadedReels & unseenDeck
  removeReelFromDeck(deckKey, 'DECK_REEL_2', { storage });
  updateDeckScrollTop(deckKey, 715, { storage });

  const ramAfterHide = loadDeckSnapshot(deckKey, { storage })!;
  assert.equal(ramAfterHide.scrollTop, 715);
  assert.ok(!ramAfterHide.loadedReels.some((r) => r.shortcode === 'DECK_REEL_2'));
  assert.ok(!ramAfterHide.unseenDeck.some((r) => r.shortcode === 'DECK_REEL_2'));

  // Reload from localStorage -> card 2 stays permanently gone & scrollTop preserved
  clearVideoRadarRamForTests();
  const lsAfterHide = loadDeckSnapshot(deckKey, { storage })!;
  assert.equal(lsAfterHide.source, 'localStorage');
  assert.equal(lsAfterHide.scrollTop, 715);
  assert.ok(!lsAfterHide.loadedReels.some((r) => r.shortcode === 'DECK_REEL_2'));
  assert.ok(!lsAfterHide.unseenDeck.some((r) => r.shortcode === 'DECK_REEL_2'));
});

test('5. shuffleUnseenDeck: filters by format/search/language, excludes seenShortcodes, and prevents back-to-back identical creators', () => {
  const storage = createMemoryStorage();
  const deckKey = buildVideoRadarDeckKey({
    userId: 'u-shuffle',
    activeProfileId: 'p1',
    nicheKey: 'filmmaking',
    language: 'en',
  });

  // Deliberately bunch identical creators together to verify diversity enforcement
  const pool: GlobalReelItem[] = [
    makeReel(1, { creator_handle: 'alpha_creator', video_format: 'talking_head', search_tags: ['lang:en'] }),
    makeReel(2, { creator_handle: 'alpha_creator', video_format: 'talking_head', search_tags: ['lang:en'] }),
    makeReel(3, { creator_handle: 'alpha_creator', video_format: 'talking_head', search_tags: ['lang:en'] }),
    makeReel(4, { creator_handle: 'beta_creator', video_format: 'talking_head', search_tags: ['lang:en'] }),
    makeReel(5, { creator_handle: 'gamma_creator', video_format: 'talking_head', search_tags: ['lang:en'] }),
    makeReel(6, { creator_handle: 'delta_creator', video_format: 'talking_head', search_tags: ['lang:en'] }),
    makeReel(7, { creator_handle: 'epsilon_creator', video_format: 'tutorial_breakdown', search_tags: ['lang:en'] }),
    makeReel(8, { creator_handle: 'spanish_creator', video_format: 'talking_head', search_tags: ['lang:es'] }),
  ];

  saveDeckSnapshot(deckKey, { loadedReels: pool }, { storage, nowMs: 6_000_000 });
  markReelSeen(deckKey, 'DECK_REEL_1', { storage });

  const countBefore = countMatchingUnseenInDeck(
    deckKey,
    { formatFilter: 'talking_head', language: 'English' },
    { storage }
  );
  // 6 talking_head en reels minus DECK_REEL_1 (seen) = 5 (excludes tutorial_breakdown & lang:es)
  assert.equal(countBefore, 5);

  let seed = 0.25;
  const deterministicRng = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };

  const result = shuffleUnseenDeck(
    deckKey,
    { formatFilter: 'talking_head', language: 'English' },
    4,
    { storage, rng: deterministicRng }
  );

  assert.equal(result.batch.length, 4);
  assert.equal(result.totalMatchingUnseen, 5);
  assert.equal(result.remainingUnseenCount, 1);

  for (const r of result.batch) {
    assert.notEqual(r.shortcode, 'DECK_REEL_1', 'Seen reel must be excluded');
    assert.equal(r.video_format, 'talking_head', 'Format filter must be respected');
    assert.notEqual(r.creator_handle, 'spanish_creator', 'Language filter must be respected');
  }

  for (let i = 1; i < result.batch.length; i += 1) {
    assert.notEqual(
      result.batch[i].creator_handle,
      result.batch[i - 1].creator_handle,
      'Creator diversity must avoid back-to-back identical creators when alternatives exist'
    );
  }
});
