import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  evaluateReelLanguageAndQuality,
  extractHashtagsFromReel,
  normalizeTargetLanguage,
} from './reelLanguageQualityFilter.ts';
import {
  purgeFilteredGlobalReels,
  queryReelsFeed,
  type GlobalReelRow,
} from '../src/services/reelsDatabaseService.ts';
import { createReelsFeedRouter } from '../src/routes/reelsFeedRoutes.ts';
import { runSingleNicheLearnerTick } from './nicheLearner.ts';
import { applyStrictRadarFilters } from '../src/services/radar/radarFeedRanker.ts';

function makeReelRow(overrides: Partial<GlobalReelRow> = {}): GlobalReelRow {
  return {
    shortcode: 'ENG001',
    permalink: 'https://www.instagram.com/reel/ENG001/',
    creator_handle: 'filmmaker_alex',
    title: 'Single light talking head setup',
    caption: 'How I light moody talking head videos with a single softbox and negative fill.',
    thumb_r2_url: 'https://r2.example.com/thumb.jpg',
    video_r2_url: 'https://r2.example.com/video.mp4',
    video_cached: true,
    media_unavailable: false,
    views: 85000,
    likes: 4200,
    comments: 145,
    outlier_score: 4.2,
    outlier_basis: 'creator',
    source_type: null,
    engagement_rate: 5.1,
    posted_at: '2026-12-01T12:00:00.000Z',
    last_stats_refresh_at: '2026-12-02T12:00:00.000Z',
    niche_tags: ['filmmaking', 'lighting'],
    search_tags: ['filmmaking'],
    trend_keywords: ['cinematic lighting'],
    transcript: null,
    updated_at: '2026-12-02T12:00:00.000Z',
    ...overrides,
  };
}

// ============================================================================
// 1. PURE FILTER UNIT TESTS
// ============================================================================

test('allows clean English filmmaker Reel', () => {
  const res = evaluateReelLanguageAndQuality(
    {
      caption: 'Three lighting mistakes that make your talking head shots look flat. Use negative fill on the shadow side.',
      creatorHandle: 'camera_craft',
      hashtags: ['filmmaking', 'lightingtips', 'videography'],
      views: 140000,
      likes: 6500,
      comments: 210,
      durationSec: 28,
    },
    'English'
  );
  assert.equal(res.allowed, true);
});

test('rejects Hindi Devanagari and Urdu/Arabic script Reels when target language is English', () => {
  const hindi = evaluateReelLanguageAndQuality(
    {
      caption: 'आज का बेस्ट कैमरा सेटअप और लाइटिंग ट्रिक #filmmaking',
      creatorHandle: 'creator_in',
      views: 120000,
      likes: 5000,
      durationSec: 20,
    },
    'English'
  );
  assert.equal(hindi.allowed, false);
  assert.equal(hindi.reason, 'non_latin_script');
  assert.equal(hindi.detectedScript, 'devanagari');

  const urdu = evaluateReelLanguageAndQuality(
    {
      caption: 'یہ کیمرہ سیٹنگ دیکھیں اور ویڈیو کو بہتر بنائیں',
      creatorHandle: 'pk_creator',
      views: 95000,
      likes: 4100,
      durationSec: 24,
    },
    'English'
  );
  assert.equal(urdu.allowed, false);
  assert.equal(urdu.reason, 'non_latin_script');
  assert.equal(urdu.detectedScript, 'arabic_urdu');

  const cjk = evaluateReelLanguageAndQuality(
    {
      caption: 'これは最高のカメラ設定です #camera',
      creatorHandle: 'tokyo_lens',
      views: 95000,
      likes: 4100,
      durationSec: 24,
    },
    'English'
  );
  assert.equal(cjk.allowed, false);
  assert.equal(cjk.reason, 'non_latin_script');
  assert.equal(cjk.detectedScript, 'cjk_kana_hangul');
});

test('rejects Romanized Hinglish captions both with and without regional hashtags', () => {
  const withRegionalTag = evaluateReelLanguageAndQuality(
    {
      caption: 'Bhai yeh camera setting dekho kaise cinematic lagta hai #reelsindia',
      creatorHandle: 'cinematic_edits',
      views: 250000,
      likes: 14000,
      durationSec: 18,
    },
    'English'
  );
  assert.equal(withRegionalTag.allowed, false);
  assert.ok(
    withRegionalTag.reason === 'romanized_non_english' ||
      withRegionalTag.reason === 'regional_non_english_tags',
    `Unexpected reason: ${withRegionalTag.reason}`
  );

  const withoutRegionalTag = evaluateReelLanguageAndQuality(
    {
      caption: 'Bhai yeh camera setting dekho kaise cinematic lagta hai',
      creatorHandle: 'cinematic_edits',
      views: 250000,
      likes: 14000,
      durationSec: 18,
    },
    'English'
  );
  assert.equal(withoutRegionalTag.allowed, false);
  assert.equal(withoutRegionalTag.reason, 'romanized_non_english');
});

test('allows minimal/visual English Reels without false positives', () => {
  const minimal1 = evaluateReelLanguageAndQuality(
    {
      caption: '3am lighting test.',
      creatorHandle: 'night_dp',
      views: 65000,
      likes: 3400,
      durationSec: 14,
    },
    'English'
  );
  assert.equal(minimal1.allowed, true);

  const minimal2 = evaluateReelLanguageAndQuality(
    {
      caption: '',
      creatorHandle: 'colorist_raw',
      views: 48000,
      likes: 2100,
      durationSec: 11,
    },
    'English'
  );
  assert.equal(minimal2.allowed, true);

  const minimal3 = evaluateReelLanguageAndQuality(
    {
      caption: 'Sony FX3 + 35mm f/1.4',
      creatorHandle: 'lens_notes',
      views: 72000,
      likes: 3100,
      durationSec: 16,
    },
    'English'
  );
  assert.equal(minimal3.allowed, true);
});

test('respects non-English target languages (Spanish / Hindi) while still enforcing quality gates', () => {
  const spanishOk = evaluateReelLanguageAndQuality(
    {
      caption: 'Cómo grabar videos cinematográficos con una sola luz en casa para tus redes sociales.',
      creatorHandle: 'cine_es',
      views: 110000,
      likes: 5200,
      durationSec: 25,
    },
    'Spanish'
  );
  assert.equal(spanishOk.allowed, true);

  const spanishRejectsUnrelatedScript = evaluateReelLanguageAndQuality(
    {
      caption: 'आज का बेस्ट कैमरा सेटअप',
      creatorHandle: 'creator_in',
      views: 110000,
      likes: 5200,
      durationSec: 25,
    },
    'Spanish'
  );
  assert.equal(spanishRejectsUnrelatedScript.allowed, false);
  assert.equal(spanishRejectsUnrelatedScript.reason, 'non_latin_script');

  const hindiTargetAllowsDevanagari = evaluateReelLanguageAndQuality(
    {
      caption: 'आज का बेस्ट कैमरा सेटअप और लाइटिंग ट्रिक',
      creatorHandle: 'creator_in',
      views: 110000,
      likes: 5200,
      durationSec: 25,
    },
    'Hindi'
  );
  assert.equal(hindiTargetAllowsDevanagari.allowed, true);

  // Quality/spam gates still fire for Spanish creators
  const spanishShortClip = evaluateReelLanguageAndQuality(
    {
      caption: 'Prueba rápida de cámara en estudio.',
      creatorHandle: 'cine_es',
      views: 80000,
      likes: 4000,
      durationSec: 2,
    },
    'Spanish'
  );
  assert.equal(spanishShortClip.allowed, false);
  assert.equal(spanishShortClip.reason, 'low_quality_spam');
});

test('enforces spam hashtag stuffing, follow-bait, low engagement ratio, and <3s duration gates', () => {
  const manyTags = Array.from({ length: 24 }, (_, idx) => `#tag${idx}`).join(' ');
  const stuffed = evaluateReelLanguageAndQuality(
    {
      caption: `Camera test ${manyTags}`,
      views: 60000,
      likes: 2000,
      durationSec: 15,
    },
    'English'
  );
  assert.equal(stuffed.allowed, false);
  assert.equal(stuffed.reason, 'spam_hashtag_stuffing');

  const followBait = evaluateReelLanguageAndQuality(
    {
      caption: 'Watch this #f4f #followforfollow #like4like #viralreels',
      views: 60000,
      likes: 2000,
      durationSec: 15,
    },
    'English'
  );
  assert.equal(followBait.allowed, false);
  assert.equal(followBait.reason, 'spam_hashtag_stuffing');

  const viewFarm = evaluateReelLanguageAndQuality(
    {
      caption: 'Clean English cinematography breakdown for creators.',
      views: 100000,
      likes: 50,
      durationSec: 22,
    },
    'English'
  );
  assert.equal(viewFarm.allowed, false);
  assert.equal(viewFarm.reason, 'low_engagement_spam');

  const glitchClip = evaluateReelLanguageAndQuality(
    {
      caption: 'Quick lighting setup',
      views: 60000,
      likes: 2400,
      durationSec: 2.2,
    },
    'English'
  );
  assert.equal(glitchClip.allowed, false);
  assert.equal(glitchClip.reason, 'low_quality_spam');

  assert.equal(normalizeTargetLanguage(''), 'English');
  const extractedTags = extractHashtagsFromReel({
    caption: 'Hello #FilmMaking #ReelsIndia',
    hashtags: ['lighting'],
  });
  assert.deepEqual([...extractedTags].sort(), ['filmmaking', 'lighting', 'reelsindia']);
});

// ============================================================================
// 2. VIDEORADAR READ-TIME FILTER & ADMIN PURGE INTEGRATION TESTS
// ============================================================================

function createMockGlobalReelsSupabase(initialRows: GlobalReelRow[]) {
  let rows = [...initialRows];
  const deletedShortcodes: string[] = [];

  const createQueryBuilder = (table: string) => {
    let filtered = table === 'global_reels' ? [...rows] : [];
    let isDelete = false;
    let rangeBounds: [number, number] | null = null;
    let limitCount: number | null = null;

    const builder: Record<string, unknown> = {
      select() {
        return builder;
      },
      delete() {
        isDelete = true;
        return builder;
      },
      eq(col: string, val: unknown) {
        filtered = filtered.filter((r) => (r as unknown as Record<string, unknown>)[col] === val);
        return builder;
      },
      neq(col: string, val: unknown) {
        filtered = filtered.filter((r) => (r as unknown as Record<string, unknown>)[col] !== val);
        return builder;
      },
      in(col: string, vals: unknown[]) {
        const set = new Set(vals);
        if (isDelete && table === 'global_reels' && col === 'shortcode') {
          for (const v of vals) deletedShortcodes.push(String(v));
          rows = rows.filter((r) => !set.has(r.shortcode));
        } else {
          filtered = filtered.filter((r) => set.has((r as unknown as Record<string, unknown>)[col]));
        }
        return builder;
      },
      gte(col: string, val: number) {
        filtered = filtered.filter((r) => Number((r as unknown as Record<string, unknown>)[col] ?? 0) >= val);
        return builder;
      },
      gt(col: string, val: number) {
        filtered = filtered.filter((r) => Number((r as unknown as Record<string, unknown>)[col] ?? 0) > val);
        return builder;
      },
      lte(col: string, val: number) {
        filtered = filtered.filter((r) => Number((r as unknown as Record<string, unknown>)[col] ?? 0) <= val);
        return builder;
      },
      not() {
        return builder;
      },
      order() {
        return builder;
      },
      range(from: number, to: number) {
        rangeBounds = [from, to];
        return builder;
      },
      limit(n: number) {
        limitCount = n;
        return builder;
      },
      maybeSingle() {
        return Promise.resolve({ data: filtered[0] ?? null, error: null });
      },
      then(resolve: (val: unknown) => void) {
        if (isDelete) {
          resolve({ data: null, error: null });
          return;
        }
        let out = [...filtered];
        if (rangeBounds) {
          out = out.slice(rangeBounds[0], rangeBounds[1] + 1);
        } else if (limitCount !== null) {
          out = out.slice(0, limitCount);
        }
        resolve({ data: out, error: null, count: filtered.length });
      },
    };
    return builder;
  };

  return {
    supabase: {
      from: (table: string) => createQueryBuilder(table),
    } as unknown as SupabaseClient,
    getRows: () => rows,
    deletedShortcodes,
  };
}

test('queryReelsFeed hides cached non-English and spam Reels at read time for English profile', async () => {
  const mockDb = createMockGlobalReelsSupabase([
    makeReelRow({
      shortcode: 'CLEAN_EN_1',
      caption: 'Three camera angles that hold retention past the 3-second hook.',
      views: 150000,
      likes: 7800,
    }),
    makeReelRow({
      shortcode: 'HINDI_DEV_1',
      caption: 'आज का बेस्ट कैमरा सेटअप और लाइटिंग ट्रिक',
      views: 210000,
      likes: 9200,
    }),
    makeReelRow({
      shortcode: 'HINGLISH_1',
      caption: 'Bhai yeh camera setting dekho kaise cinematic lagta hai #reelsindia',
      views: 185000,
      likes: 8500,
    }),
    makeReelRow({
      shortcode: 'VIEW_FARM_1',
      caption: 'Standard English caption with suspicious bot engagement',
      views: 200000,
      likes: 40,
    }),
  ]);

  const feed = await queryReelsFeed(
    {
      userId: 'user-1',
      tab: 'all',
      includeAllNiches: true,
      minViews: 25000,
      targetLanguage: 'English',
      limit: 20,
      offset: 0,
    },
    { supabase: mockDb.supabase }
  );

  assert.deepEqual(
    feed.reels.map((r) => r.shortcode),
    ['CLEAN_EN_1']
  );
});

test('purgeFilteredGlobalReels scans and deletes rejected cached rows with reason counts', async () => {
  const mockDb = createMockGlobalReelsSupabase([
    makeReelRow({ shortcode: 'KEEP_1', caption: '3am lighting test.', views: 90000, likes: 4500 }),
    makeReelRow({ shortcode: 'BAD_DEV', caption: 'आज का बेस्ट कैमरा सेटअप', views: 90000, likes: 4500 }),
    makeReelRow({
      shortcode: 'BAD_HINGLISH',
      caption: 'Bhai yeh camera setting dekho kaise cinematic lagta hai #reelsindia',
      views: 90000,
      likes: 4500,
    }),
    makeReelRow({
      shortcode: 'BAD_FARM',
      caption: 'English title with bot views',
      views: 120000,
      likes: 30,
    }),
  ]);

  const dry = await purgeFilteredGlobalReels(
    { targetLanguage: 'English', dryRun: true },
    { supabase: mockDb.supabase }
  );
  assert.equal(dry.scanned, 4);
  assert.equal(dry.removed, 3);
  assert.equal(mockDb.getRows().length, 4, 'dryRun must not delete rows');

  const live = await purgeFilteredGlobalReels(
    { targetLanguage: 'English', dryRun: false },
    { supabase: mockDb.supabase }
  );
  assert.equal(live.scanned, 4);
  assert.equal(live.removed, 3);
  assert.equal(live.reasons.non_latin_script, 1);
  assert.equal(live.reasons.low_engagement_spam, 1);
  assert.deepEqual(
    mockDb.getRows().map((r) => r.shortcode),
    ['KEEP_1']
  );
});

test('POST /api/admin/video-radar/purge-filtered enforces admin auth guard', async () => {
  const app = express();
  app.use(express.json());
  app.use(createReelsFeedRouter());

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const res = await fetch(`http://127.0.0.1:${addr.port}/api/admin/video-radar/purge-filtered`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dryRun: true }),
    });
    assert.ok(res.status === 401 || res.status === 403, `Expected 401 or 403, got ${res.status}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

// ============================================================================
// 3. NICHE LEARNER WORKER PRE-LLM GUARD TEST
// ============================================================================

test('runSingleNicheLearnerTick skips queued Hinglish Reel before any LLM call and logs filter reason', async () => {
  const jobs = [
    {
      id: 'job-lang-1',
      user_id: 'user-1',
      profile_id: 'prof-1',
      niche_label: 'Filmmaking',
      niche_tags: ['filmmaking'],
      search_queries: ['filmmaking lighting'],
      status: 'running',
      target_videos: 30,
      completed_videos: 0,
      cached_hits: 0,
      skipped_videos: 0,
      current_step: 'Queued',
      creator_dna_snapshot: { contentOutputLanguage: 'English' },
      created_at: '2026-12-10T00:00:00.000Z',
      updated_at: '2026-12-10T00:00:00.000Z',
    },
  ];
  const items = [
    {
      id: 'item-hinglish',
      job_id: 'job-lang-1',
      user_id: 'user-1',
      profile_id: 'prof-1',
      source_shortcode: 'HINGLISH_Q1',
      source_url: 'https://www.instagram.com/reel/HINGLISH_Q1/',
      creator_handle: 'desicreator',
      niche_tag: 'Filmmaking',
      views: 150000,
      likes: 8000,
      comments: 200,
      outlier_score: 5.5,
      duration_sec: 19,
      status: 'queued',
      from_cache: false,
      skip_reason: null as string | null,
      raw_caption: 'Bhai yeh camera setting dekho kaise cinematic lagta hai #reelsindia',
      raw_transcript: null,
      analyzed_at: null as string | null,
      created_at: '2026-12-10T00:00:01.000Z',
    },
  ];

  const tables: Record<string, Array<Record<string, unknown>>> = {
    niche_learning_jobs: jobs,
    niche_learning_items: items,
  };

  const mockSupabase = {
    from(table: string) {
      let working = [...(tables[table] || [])];
      let updatePatch: Record<string, unknown> | null = null;
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];

      const applyFilters = (list: Array<Record<string, unknown>>) =>
        list.filter((row) => filters.every((fn) => fn(row)));

      const q: Record<string, unknown> = {
        select() {
          return q;
        },
        update(patch: Record<string, unknown>) {
          updatePatch = patch;
          return q;
        },
        eq(col: string, val: unknown) {
          filters.push((row) => row[col] === val);
          return q;
        },
        in(col: string, vals: unknown[]) {
          const set = new Set(vals);
          filters.push((row) => set.has(row[col]));
          return q;
        },
        order() {
          return q;
        },
        limit(n: number) {
          working = applyFilters(tables[table] || []).slice(0, n);
          return q;
        },
        single() {
          const matched = applyFilters(tables[table] || []);
          return Promise.resolve({ data: matched[0] ?? null, error: null });
        },
        then(resolve: (val: unknown) => void) {
          const matched = applyFilters(tables[table] || []);
          if (updatePatch) {
            for (const row of matched) {
              Object.assign(row, updatePatch);
            }
            resolve({ data: matched, error: null });
            return;
          }
          resolve({ data: working.length ? applyFilters(working) : matched, error: null, count: matched.length });
        },
      };
      return q;
    },
  } as unknown as SupabaseClient;

  let llmCalled = false;
  const result = await runSingleNicheLearnerTick({
    supabaseClient: mockSupabase,
    preferredJobId: 'job-lang-1',
    dissectItemFn: async () => {
      llmCalled = true;
      return null;
    },
  });

  assert.equal(llmCalled, false, 'Pre-LLM guard must skip filtered Reel without invoking LLM');
  assert.equal(result.processed, true);
  assert.equal(items[0].status, 'skipped');
  assert.ok(
    String(items[0].skip_reason || '').startsWith('filter:'),
    `Expected skip_reason to start with "filter:", got "${items[0].skip_reason}"`
  );
  assert.equal(jobs[0].skipped_videos, 1);
});

// ============================================================================
// 4. STRICT ENGLISH-ONLY AUDIO, HANDLE, MULTI-SCRIPT & CACHED-ROW REGRESSION TESTS
// ============================================================================

test('rejects English-captioned Reels with non-Latin or regional non-English audio metadata', () => {
  const devanagariAudio = evaluateReelLanguageAndQuality(
    {
      caption: 'Golden hour street shots.',
      creatorHandle: 'urban_frames',
      audioTitle: 'तेरा यार हूँ मैं - Original Audio',
      views: 110000,
      likes: 6200,
      durationSec: 18,
    },
    'English'
  );
  assert.equal(devanagariAudio.allowed, false);
  assert.equal(devanagariAudio.category, 'off_language');
  assert.equal(devanagariAudio.reason, 'non_latin_script');

  const regionalAudioCue = evaluateReelLanguageAndQuality(
    {
      caption: 'Night b-roll test on 35mm.',
      creatorHandle: 'night_cinematography',
      audioTitle: 'Slowed Bollywood Lofi Remix',
      views: 95000,
      likes: 4100,
      durationSec: 16,
    },
    'English'
  );
  assert.equal(regionalAudioCue.allowed, false);
  assert.equal(regionalAudioCue.category, 'off_language');
  assert.equal(regionalAudioCue.reason, 'regional_non_english_audio');

  const hinglishAudioTitle = evaluateReelLanguageAndQuality(
    {
      caption: 'Behind the scenes.',
      creatorHandle: 'lens_studio',
      audioTitle: 'Mera Pyar Tera Saath',
      views: 88000,
      likes: 3900,
      durationSec: 19,
    },
    'English'
  );
  assert.equal(hinglishAudioTitle.allowed, false);
  assert.equal(hinglishAudioTitle.category, 'off_language');
  assert.equal(hinglishAudioTitle.reason, 'regional_non_english_audio');
});

test('blocks segmented regional non-English handles while keeping indie/indiana English handles allowed', () => {
  const blockedHandles = [
    'filmmaker_india',
    'karachi.edits',
    'pakistan_cinema',
    'lahore_vlogs',
    'dhaka_frames',
  ];
  for (const handle of blockedHandles) {
    const res = evaluateReelLanguageAndQuality(
      {
        caption: 'Behind the scenes lighting breakdown for creators.',
        creatorHandle: handle,
        views: 90000,
        likes: 4200,
        durationSec: 20,
      },
      'English'
    );
    assert.equal(res.allowed, false, `Expected handle "${handle}" to be rejected`);
    assert.equal(res.category, 'off_language');
  }

  const safeEnglishHandles = ['indie_filmmaker', 'indiana_dp', 'cine_director', 'film_studio_la'];
  for (const handle of safeEnglishHandles) {
    const res = evaluateReelLanguageAndQuality(
      {
        caption: 'Behind the scenes lighting breakdown for creators.',
        creatorHandle: handle,
        views: 90000,
        likes: 4200,
        durationSec: 20,
      },
      'English'
    );
    assert.equal(res.allowed, true, `Expected English handle "${handle}" to remain allowed`);
  }
});

test('blocks additional non-English scripts (Vietnamese, Greek, Hebrew, Sinhala) and Latin clusters (Tagalog, Romanian, Polish)', () => {
  const samples = [
    'Hướng dẫn quay phim điện ảnh đẹp bằng điện thoại tại nhà',
    'Πώς να φτιάξεις κινηματογραφικό φωτισμό στο σπίτι',
    'איך לצלם וידאו קולנועי עם תאורה אחת בבית',
    'Ang ganda talaga nito kasi pwede natin gawin ito dito lang sa bahay pero sobrang linaw',
    'Acesta este cel mai bun mod pentru care poti face lumina foarte buna mereu aici',
    'To jest bardzo proste bo tutaj zawsze mozna zrobic wszystko tylko przed kamera',
  ];
  for (const caption of samples) {
    const res = evaluateReelLanguageAndQuality(
      {
        caption,
        creatorHandle: 'creator_frames',
        views: 120000,
        likes: 5400,
        durationSec: 22,
      },
      'English'
    );
    assert.equal(res.allowed, false, `Expected non-English caption to be rejected: ${caption}`);
    assert.equal(res.category, 'off_language');
  }
});

test('applyStrictRadarFilters enforces English-only gate even when cached DB rows are pre-stamped language="en"', () => {
  const nowIso = new Date().toISOString();
  const base = {
    posted_at: nowIso,
    views: 140000,
    likes: 7000,
    comments: 180,
    outlier_score: 4.5,
    niche_clusters: ['cinematic-filmmaking'],
    verified_niche: 'cinematic-filmmaking',
    niche_confidence: 0.92,
    language: 'en',
  };

  const kept = makeReelRow({
    ...base,
    shortcode: 'STRICT_EN_OK',
    creator_handle: 'indie_filmmaker',
    title: 'Moody one-light setup',
    caption: 'How I light talking-head interviews with a single softbox and negative fill.',
    audio_title: 'Original audio',
  });
  const leakedAudio = makeReelRow({
    ...base,
    shortcode: 'LEAKED_AUDIO_EN_STAMP',
    creator_handle: 'street_frames',
    title: 'Moody one-light setup',
    caption: 'Quick lighting test on camera.',
    audio_title: 'Bollywood Lofi Slowed Remix',
  });
  const leakedHandle = makeReelRow({
    ...base,
    shortcode: 'LEAKED_HANDLE_EN_STAMP',
    creator_handle: 'karachi_cinematographer',
    title: 'Moody one-light setup',
    caption: 'How I light talking-head interviews with a single softbox.',
  });
  const leakedTag = makeReelRow({
    ...base,
    shortcode: 'LEAKED_TAG_EN_STAMP',
    creator_handle: 'lens_craft',
    title: 'Moody one-light setup',
    caption: 'How I light talking-head interviews with a single softbox.',
    search_tags: ['filmmaking', 'reelsindia'],
  });

  const filtered = applyStrictRadarFilters(
    [kept, leakedAudio, leakedHandle, leakedTag],
    {
      minViews: 25000,
      languageCode: 'en',
      targetLanguageLabel: 'English',
      targetClusters: ['cinematic-filmmaking'],
      scope: 'my_niche',
    }
  );

  assert.deepEqual(
    filtered.map((r) => r.shortcode),
    ['STRICT_EN_OK']
  );
});

test('purgeFilteredGlobalReels deletes cached rows whose off-language signal is in audio_title or search_tags', async () => {
  const mockDb = createMockGlobalReelsSupabase([
    makeReelRow({
      shortcode: 'PURGE_KEEP',
      caption: 'Three lighting rules for talking head videos.',
      audio_title: 'Original audio',
      views: 95000,
      likes: 4800,
    }),
    makeReelRow({
      shortcode: 'PURGE_AUDIO_NON_LATIN',
      caption: 'Night street b-roll test.',
      audio_title: 'तेरा यार हूँ मैं',
      views: 95000,
      likes: 4800,
    }),
    makeReelRow({
      shortcode: 'PURGE_TAG_REGIONAL',
      caption: 'Cinematic camera rig breakdown.',
      search_tags: ['filmmaking', 'pakistanireels'],
      views: 95000,
      likes: 4800,
    }),
  ]);

  const res = await purgeFilteredGlobalReels(
    { targetLanguage: 'English', dryRun: false },
    { supabase: mockDb.supabase }
  );

  assert.equal(res.scanned, 3);
  assert.equal(res.removed, 2);
  assert.deepEqual(
    mockDb.getRows().map((r) => r.shortcode),
    ['PURGE_KEEP']
  );
});
