import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import {
  extractNoteReminderIso,
  formatIsoForDateTimeLocal,
  mergeIdeaNotePatch,
  sanitizeIdeaNoteForStorage,
} from './notesUtils.ts';
import { reconcileLiveCloudSnapshot } from './syncMergeUtils.ts';
import {
  createStoryboardFromScript,
  syncScriptChangesToStoryboard,
  syncStoryboardChangesToScript,
} from './storyboardUtils.ts';
import {
  clearCachedTrackPeakWindowsForTests,
  getCachedTrackPeakWindow,
  getTrackPeakStartSec,
  resolveTrackSegmentHighlight,
  setCachedTrackPeakWindow,
} from './audioClipUtils.ts';
import {
  normalizeAndDedupeSounds,
  sanitizeAudioDownloadFilename,
  type GlobalAudioTrackRow,
} from './audioLibraryUtils.ts';
import {
  buildCreatorNervousSystemContext,
  formatNervousSystemPrompt,
} from './creatorNervousSystem.ts';
import { resolveCreatorHandleForPreview } from './captionUtils.ts';
import { buildScriptToCarouselPayload } from './workflowUtils.ts';
import {
  detectInstagramTokenPrefix,
  isMaskedPlaceholderValue,
  resetInstagramBotStoreForTests,
  resolveInstagramGraphApiTarget,
  sanitizeInstagramAccessToken,
  saveInstagramBotConfig,
} from '../db/index.ts';
import { createInstagramBotRouter } from '../routes/instagramBotRoutes.ts';
import type { CreatorPersonalization } from '../types/creatorPersonalization.ts';
import type { CreatorProfile } from './onboardingUtils.ts';
import type { IdeaNote, ScriptBlueprint } from '../types/script.ts';

function makeSampleScript(): ScriptBlueprint {
  const nowIso = '2026-08-01T10:00:00.000Z';
  return {
    id: 'script-p1-1',
    dayNumber: 1,
    seriesTotal: 30,
    title: 'Lighting Hook Breakdown',
    subtitle: 'Fix flat overhead lighting in 10 seconds',
    category: 'Filmmaking',
    targetLength: '30s',
    targetDurationSeconds: 30,
    goal: 'Show instant depth with a 45-degree key light.',
    productionFormat: 'talking_head',
    studioSetup: {
      framingAndLighting: 'Side key light, 35mm lens',
      bRollNeeded: 'Switch flip macro cut',
    },
    caption: 'Stop shooting flat overhead lighting.',
    createdAt: nowIso,
    updatedAt: nowIso,
    timeline: [
      {
        id: 'beat-1',
        timeSegment: '0-3s',
        section: 'Hook',
        visualCue: 'Tight frame on key light switch turning on',
        onScreenText: 'FIX FLAT LIGHTING',
        spokenScript: 'Stop shooting flat overhead lighting.',
      },
      {
        id: 'beat-2',
        timeSegment: '3-10s',
        section: 'Payoff',
        visualCue: '45-degree softbox reveal with dark background',
        onScreenText: '45° KEY LIGHT',
        spokenScript: 'Move your key light 45 degrees off camera for instant depth.',
      },
    ],
  };
}

describe('Fix Pass P1 — Fix 1: Notes Custom Reminder Persistence', () => {
  it('preserves remindAt across text edits and clears only when explicitly set to null', () => {
    const reminderIso = '2026-08-15T14:30:00.000Z';
    const baseIso = '2026-08-01T10:00:00.000Z';
    const baseNote: IdeaNote = {
      id: 'note-1',
      title: 'Film B-roll reel',
      content: 'Capture golden hour shots',
      category: 'film-idea',
      status: 'inbox',
      priority: 'important',
      hashtags: ['#filming'],
      pinned: false,
      remindAt: reminderIso,
      snoozeCount: 0,
      createdAt: baseIso,
      updatedAt: baseIso,
    };

    const editedTextOnly = mergeIdeaNotePatch(baseNote, {
      title: 'Film B-roll reel (updated)',
      content: 'Capture golden hour + slow motion shots',
    });
    assert.equal(editedTextOnly.remindAt, reminderIso);

    const sanitized = sanitizeIdeaNoteForStorage(editedTextOnly);
    assert.equal(sanitized.remindAt, reminderIso);

    const cleared = mergeIdeaNotePatch(editedTextOnly, { remindAt: null });
    assert.equal(cleared.remindAt, null);

    assert.equal(extractNoteReminderIso({ dueAt: reminderIso }), reminderIso);
    assert.match(formatIsoForDateTimeLocal(reminderIso), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  });

  it('keeps in-flight isPending local note reminder instead of overwriting with stale cloud snapshot', () => {
    const reminderIso = '2026-09-01T09:00:00.000Z';
    const localNote: IdeaNote = {
      id: 'note-pending-1',
      title: 'Updated locally',
      content: 'Keep my custom reminder',
      category: 'hook',
      status: 'inbox',
      pinned: false,
      remindAt: reminderIso,
      snoozeCount: 0,
      createdAt: '2026-08-01T10:00:00.000Z',
      updatedAt: '2026-08-01T10:05:00.000Z',
    };
    const staleCloudNote: IdeaNote = {
      ...localNote,
      title: 'Stale cloud copy',
      remindAt: null,
      updatedAt: '2026-08-01T10:20:00.000Z',
    };

    const merged = reconcileLiveCloudSnapshot(
      [localNote],
      [staleCloudNote],
      new Set(['note-pending-1'])
    );

    assert.equal(merged.length, 1);
    assert.equal(merged[0].title, 'Updated locally');
    assert.equal(merged[0].remindAt, reminderIso);
  });
});

describe('Fix Pass P1 — Fix 2: Storyboard <-> Script Studio Bidirectional Sync', () => {
  it('syncs storyboard frame edits back into linked script and script edits back into storyboard idempotently', () => {
    const script = makeSampleScript();
    const board = createStoryboardFromScript(script);
    assert.equal(board.linkedScriptId, script.id);
    assert.equal(board.frames.length, 2);

    // Edit Storyboard frame 1 and sync back to Script
    const editedBoard = {
      ...board,
      title: 'Lighting Hook Breakdown v2',
      frames: board.frames.map((frame, idx) =>
        idx === 0
          ? {
              ...frame,
              visualCue: 'Handheld push-in to practical lamp turning on',
              spokenScript: 'Never light your face straight-on.',
              onScreenText: 'DITCH FLAT LIGHT',
            }
          : frame
      ),
    };

    const firstScriptSync = syncStoryboardChangesToScript(editedBoard, script);
    assert.equal(firstScriptSync.changed, true);
    assert.equal(firstScriptSync.script.title, 'Lighting Hook Breakdown v2');
    assert.match(firstScriptSync.script.timeline[0].visualCue, /Handheld push-in to practical lamp turning on/);
    assert.equal(firstScriptSync.script.timeline[0].spokenScript, 'Never light your face straight-on.');
    assert.equal(firstScriptSync.script.timeline[0].onScreenText, 'DITCH FLAT LIGHT');

    // Re-syncing identical state should be idempotent (`changed: false`)
    const redundantScriptSync = syncStoryboardChangesToScript(editedBoard, firstScriptSync.script);
    assert.equal(redundantScriptSync.changed, false);

    // Now edit Script beat 2 and sync back to Storyboard
    const scriptWithEdit: ScriptBlueprint = {
      ...firstScriptSync.script,
      timeline: firstScriptSync.script.timeline.map((beat, idx) =>
        idx === 1
          ? {
              ...beat,
              spokenScript: 'Angle your softbox 45 degrees and kill ceiling bulbs.',
              onScreenText: '45° SOFTBOX',
            }
          : beat
      ),
    };

    const syncedBoard = syncScriptChangesToStoryboard(scriptWithEdit, editedBoard);
    assert.equal(syncedBoard.changed, true);
    assert.equal(
      syncedBoard.board.frames[1].spokenScript,
      'Angle your softbox 45 degrees and kill ceiling bulbs.'
    );
    assert.equal(syncedBoard.board.frames[1].onScreenText, '45° SOFTBOX');

    // Idempotent second pass returns `changed: false`
    const redundantBoardSync = syncScriptChangesToStoryboard(scriptWithEdit, syncedBoard.board);
    assert.equal(redundantBoardSync.changed, false);
  });
});

describe('Fix Pass P1 — Fix 3: Sounds Peak Drop Canonical Cache, WAV Filename & Avg Views Parity', () => {
  beforeEach(() => {
    clearCachedTrackPeakWindowsForTests();
  });

  it('uses the same canonical peak window for both Peak Drop button and SoundScrubber highlight', () => {
    const track = {
      audio_id: 'ig_track_peak_test',
      duration_ms: 30_000,
      highlight_start_ms: null,
      most_downloaded_segment: null,
    };

    // Before decode, both default to the same 25% fallback (8s)
    const fallbackStart = getTrackPeakStartSec(track, 30);
    const fallbackSeg = resolveTrackSegmentHighlight({
      audioId: track.audio_id,
      durationSec: 30,
    });
    assert.equal(fallbackStart, 8);
    assert.equal(fallbackSeg.startSec, 8);

    // Once decoded and cached by either card or scrubber, both resolve to exact cached peak
    setCachedTrackPeakWindow(track.audio_id, {
      startSec: 13.4,
      endSec: 21.4,
      durationSec: 30,
    });
    const cached = getCachedTrackPeakWindow(track.audio_id);
    assert.deepEqual(cached, { startSec: 13.4, endSec: 21.4, durationSec: 30 });
    assert.equal(getTrackPeakStartSec(track, 30), 13.4);
    assert.equal(
      resolveTrackSegmentHighlight({
        audioId: track.audio_id,
        durationSec: 30,
      }).startSec,
      13.4
    );
  });

  it('generates sanitized .wav and .m4a NLE filenames cleanly', () => {
    const wavResult = sanitizeAudioDownloadFilename('Midnight Synth / Drop!', 'DJ Echo', 'wav');
    assert.equal(wavResult.asciiFilename, 'Midnight Synth Drop! - DJ Echo.wav');
    assert.equal(wavResult.utf8Filename, 'Midnight Synth Drop! - DJ Echo.wav');
    const m4aResult = sanitizeAudioDownloadFilename('Midnight Synth / Drop!', 'DJ Echo', 'm4a');
    assert.equal(m4aResult.asciiFilename, 'Midnight Synth Drop! - DJ Echo.m4a');
    assert.equal(m4aResult.utf8Filename, 'Midnight Synth Drop! - DJ Echo.m4a');
  });

  it('merges duplicate siblings with identical weighted avg_reel_views across Sounds Library & Vault Saved', () => {
    const baseRow = (overrides: Partial<GlobalAudioTrackRow>): GlobalAudioTrackRow => ({
      audio_id: 'a1',
      title: 'Neon Pulse',
      artist: 'Koda',
      is_original: false,
      duration_ms: 28_000,
      cover_url: null,
      audio_stream_url: 'https://cdn.example.com/a1.m4a',
      usage_count: 10,
      avg_reel_views: 50_000,
      search_tags: ['filmmaking'],
      is_saved: false,
      ...overrides,
    });

    const merged = normalizeAndDedupeSounds(
      [
        baseRow({
          audio_id: 'saved_id',
          is_saved: true,
          usage_count: 2,
          avg_reel_views: 100_000,
        }),
        baseRow({
          audio_id: 'sibling_id',
          is_saved: false,
          usage_count: 8,
          avg_reel_views: 225_000,
        }),
      ],
      { includeOriginalAudio: true, preserveSaved: true }
    );

    assert.equal(merged.length, 1);
    assert.equal(merged[0].is_saved, true);
    assert.equal(merged[0].usage_count, 10);
    assert.equal(merged[0].avg_reel_views, 200_000);
  });
});

describe('Fix Pass P1 — Fix 4: Creator DNA Personalization Wiring', () => {
  it('injects gear, editing software, audio format, speaking pace, and weekly cadence into AI Agent context', () => {
    const profile = {
      niche: 'Cinema & Storytelling',
      instagramHandle: '@revencofilms',
    } as CreatorProfile;
    const personalization: CreatorPersonalization = {
      identityVoice: {
        tabooWords: ['crushing it'],
        savedCtas: [],
        contentOutputLanguage: 'English',
      },
      gearFormat: {
        cameraBody: 'Sony FX3',
        primaryLens: '35mm f/1.4 GM',
        microphone: 'Shure SM7B',
        lightingStyle: 'Moody side key + practical tungsten',
        editingSoftware: 'DaVinci Resolve',
        defaultAudioFormat: 'wav',
        speakingPaceWpm: 175,
        primaryFormat: 'talking_head',
        defaultRuntimeSec: 45,
      },
      visualKit: {
        primaryAccentHex: '#E07A4B',
        secondaryAccentHex: '#38BDF8',
        fontPairingId: 'editorial',
        defaultAspectRatio: '4:5',
        defaultSlideCount: 7,
        scrimIntensity: 'balanced',
        watermarkHandle: '@revencofilms',
        showWatermark: true,
      },
      channelsRhythm: {
        activePlatforms: ['ig'],
        igListFormat: 'emoji',
        hashtagStrategy: 'niche_3_5',
        weeklyPostingGoal: 5,
        contentMix: { attract: 40, nurture: 40, positioning: 20 },
        defaultPostingTime: '18:00',
        preferredFilmingDays: ['Mon', 'Wed', 'Fri'],
      },
      aiWorkspace: {
        dmAutopilotMode: 'default',
        dmPreferredFormats: ['talking_head'],
        coachingStyle: 'direct_director',
        autoReferencePulseWinners: true,
        defaultStartPage: 'studio',
      },
    };

    const ctx = buildCreatorNervousSystemContext(
      profile,
      null,
      null,
      null,
      personalization
    );

    const prompt = formatNervousSystemPrompt(ctx);
    assert.match(prompt, /Sony FX3/);
    assert.match(prompt, /35mm f\/1\.4 GM/);
    assert.match(prompt, /Shure SM7B/);
    assert.match(prompt, /Primary Video Editor: DaVinci Resolve/);
    assert.match(prompt, /WAV/i);
    assert.match(prompt, /175 WPM/);
    assert.match(prompt, /5 posts\/week/);
  });

  it('resolves creator watermark handle cleanly and honors Creator DNA defaultSlideCount in Script -> Carousel', () => {
    assert.equal(
      resolveCreatorHandleForPreview({ watermarkHandle: 'revencofilms' }),
      '@revencofilms'
    );
    assert.equal(
      resolveCreatorHandleForPreview({
        watermarkHandle: '',
        instagramHandle: '@alexstudio',
      }),
      '@alexstudio'
    );
    assert.equal(resolveCreatorHandleForPreview({}), '@yourhandle');

    const payload = buildScriptToCarouselPayload(makeSampleScript(), { slideCount: 9 });
    assert.equal(payload.slideCount, 9);
    const clamped = buildScriptToCarouselPayload(makeSampleScript(), { slideCount: 40 });
    assert.equal(clamped.slideCount, 15);
  });
});

describe('Fix Pass P1 — Fix 5: Instagram API Token Sanitization, Auto-Detection & Doppler Fallback', () => {
  const prevIgToken = process.env.INSTAGRAM_ACCESS_TOKEN;

  beforeEach(() => {
    resetInstagramBotStoreForTests();
    delete process.env.INSTAGRAM_ACCESS_TOKEN;
  });

  afterEach(() => {
    if (prevIgToken !== undefined) {
      process.env.INSTAGRAM_ACCESS_TOKEN = prevIgToken;
    } else {
      delete process.env.INSTAGRAM_ACCESS_TOKEN;
    }
  });

  it('sanitizes quotes, Bearer prefixes, newlines, and rejects masked placeholders', () => {
    assert.equal(
      sanitizeInstagramAccessToken('  "Bearer EAA12345\n67890"  '),
      'EAA1234567890'
    );
    assert.equal(sanitizeInstagramAccessToken('••••8060'), '');
    assert.equal(sanitizeInstagramAccessToken('****8060'), '');
    assert.equal(sanitizeInstagramAccessToken('17841475114186248'), '');
    assert.equal(isMaskedPlaceholderValue('****8060'), true);
    assert.equal(isMaskedPlaceholderValue('••••8060'), true);

    assert.equal(detectInstagramTokenPrefix('EAA_abc123'), 'EAA');
    assert.equal(detectInstagramTokenPrefix('IGAA_abc123'), 'IGAA');
    assert.equal(detectInstagramTokenPrefix('IGQ_abc123'), 'IGQ');
    assert.equal(detectInstagramTokenPrefix('bad_token_123'), 'unknown');

    const eaaTarget = resolveInstagramGraphApiTarget({
      accessToken: '"Bearer EAA_live_token_9999"',
      igAccountId: '17841475114186248',
    });
    assert.equal(eaaTarget.apiMode, 'unified_login');
    assert.equal(eaaTarget.baseUrl, 'https://graph.facebook.com/v27.0');
    assert.equal(eaaTarget.tokenPrefixValid, true);
    assert.match(eaaTarget.profileTestEndpoint, /graph\.facebook\.com\/v27\.0\/17841475114186248/);

    const igqTarget = resolveInstagramGraphApiTarget({
      accessToken: 'IGQ_live_token_1111',
      igAccountId: 'me',
    });
    assert.equal(igqTarget.apiMode, 'instagram_login');
    assert.equal(igqTarget.baseUrl, 'https://graph.instagram.com/v21.0');
    assert.equal(igqTarget.tokenPrefixValid, true);
  });

  it('POST /api/admin/instagram/test rejects unknown prefixes cleanly and falls back to Doppler env token on stale DB OAuth parse failure without leaking raw tokens', async () => {
    const staleDbToken = 'EAA_stale_db_token_1111';
    const freshDopplerToken = 'EAA_fresh_doppler_token_9876';
    await saveInstagramBotConfig(
      {
        accessToken: staleDbToken,
        igAccountId: '17841475114186248',
      },
      'admin@test.local'
    );
    process.env.INSTAGRAM_ACCESS_TOKEN = freshDopplerToken;

    const seenUrls: string[] = [];
    const seenAuthHeaders: string[] = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const auth = new Headers(init?.headers).get('authorization') || '';
      seenUrls.push(url);
      seenAuthHeaders.push(auth);

      if (auth.includes(staleDbToken)) {
        return new Response(
          JSON.stringify({
            error: {
              message: 'Invalid OAuth access token - Cannot parse access token',
              type: 'OAuthException',
              code: 190,
            },
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(
        JSON.stringify({
          id: '17841475114186248',
          username: 'youtumaxapp',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const app = express();
    app.use(express.json());
    app.use(
      createInstagramBotRouter({
        fetchImpl: mockFetch,
        adminAuthMiddleware: (_req, _res, next) => next(),
      })
    );

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // 1) Masked placeholder in body ignores override, tries saved DB token, falls back to Doppler env token!
      const fallbackRes = await fetch(`${baseUrl}/api/admin/instagram/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accessToken: '****1111',
          igAccountId: '17841475114186248',
        }),
      });
      const fallbackText = await fallbackRes.text();
      assert.equal(fallbackRes.status, 200);
      assert.ok(!fallbackText.includes(staleDbToken), 'Must never leak raw DB token');
      assert.ok(!fallbackText.includes(freshDopplerToken), 'Must never leak raw Doppler token');

      const fallbackJson = JSON.parse(fallbackText) as Record<string, unknown>;
      assert.equal(fallbackJson.connected, true);
      assert.equal(fallbackJson.tokenSource, 'doppler_env_fallback');
      assert.equal(fallbackJson.apiMode, 'unified_login');
      assert.equal(fallbackJson.tokenMasked, '••••9876');
      assert.equal(seenUrls.length, 2);
      assert.match(seenUrls[0], /^https:\/\/graph\.facebook\.com\/v27\.0\/17841475114186248/);
      assert.match(seenAuthHeaders[1], new RegExp(freshDopplerToken));

      // 2) Unknown prefix in explicit override returns clear masked error without hitting Meta
      const badPrefixRes = await fetch(`${baseUrl}/api/admin/instagram/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accessToken: 'NOT_A_META_TOKEN_4321',
        }),
      });
      const badPrefixText = await badPrefixRes.text();
      assert.equal(badPrefixRes.status, 200);
      assert.ok(!badPrefixText.includes('NOT_A_META_TOKEN_4321'), 'Must never leak raw override token');
      const badPrefixJson = JSON.parse(badPrefixText) as Record<string, unknown>;
      assert.equal(badPrefixJson.connected, false);
      assert.equal(badPrefixJson.detectedPrefix, 'unknown');
      assert.equal(badPrefixJson.tokenMasked, '••••4321');
      assert.equal(seenUrls.length, 2, 'Should not call Meta when token prefix is unrecognized');
    } finally {
      server.close();
    }
  });
});
