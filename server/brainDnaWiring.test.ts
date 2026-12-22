import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BRIEF_COPILOT_GUEST_RATE_LIMIT_MAX,
  BRIEF_COPILOT_RATE_LIMIT_MAX,
  BRIEF_COPILOT_RATE_LIMIT_WINDOW_MS,
  BriefCopilotRateLimiter,
  handleBriefCopilotRequest,
} from './briefCopilotService.ts';
import {
  buildBrainContext,
  buildChannelPulsePromptSummaryFromSnapshot,
  compileBrainPromptBlock,
  invalidateBrainCache,
  type CreatorBrainContext,
} from './creatorBrain.ts';
import {
  fetchChannelPulseFast,
  type ChannelPulseProfileResult,
} from './channelPulseSyncService.ts';
import { analyzeBrandPresence } from './onboardingBrandAnalysis.ts';
import { buildDnaRadarPlan } from '../src/services/radar/dnaRadarPlanner.ts';

function createMockRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: unknown = null;
  return {
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
      return this;
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: unknown) {
      body = payload;
      return this;
    },
    getStatus: () => statusCode,
    getBody: () => body as Record<string, unknown>,
    getHeader: (name: string) => headers[name.toLowerCase()],
  };
}

function makeSamplePulseSnapshot(): ChannelPulseProfileResult {
  return {
    username: 'alexbuilds',
    fullName: 'Alex Builds',
    profileUrl: 'https://www.instagram.com/alexbuilds/',
    followersCount: 42_500,
    postsCount: 84,
    rawProfilePicUrl: '',
    isPrivate: false,
    fetchedAt: '2026-12-22T10:00:00.000Z',
    recentPosts: [
      {
        shortcode: 'REEL_LOW',
        url: 'https://www.instagram.com/reel/REEL_LOW/',
        isVideo: true,
        title: 'Day in the life',
        caption: 'Day in the life editing B-roll',
        viewCount: 12_000,
        viewSource: 'scrapecreators_api',
        likeCount: 450,
        commentCount: 18,
        durationLabel: '0:24',
        takenAt: 1700000000,
        publishedLabel: 'Dec 2026',
        rawThumbnailUrl: '',
        rawVideoUrl: '',
        sourceHits: ['reels'],
      },
      {
        shortcode: 'REEL_MEGA',
        url: 'https://www.instagram.com/reel/REEL_MEGA/',
        isVideo: true,
        title: '1 hook rule',
        caption: 'How I killed 3 hours of wasted editing using 1 hook rule',
        viewCount: 385_000,
        viewSource: 'scrapecreators_api',
        likeCount: 19_200,
        commentCount: 640,
        durationLabel: '0:35',
        takenAt: 1700000100,
        publishedLabel: 'Dec 2026',
        rawThumbnailUrl: '',
        rawVideoUrl: '',
        sourceHits: ['reels'],
      },
      {
        shortcode: 'REEL_MID',
        url: 'https://www.instagram.com/reel/REEL_MID/',
        isVideo: true,
        title: 'Stop saying Hey guys',
        caption: 'Stop opening your Reels with Hey guys',
        viewCount: 84_000,
        viewSource: 'scrapecreators_api',
        likeCount: 4_100,
        commentCount: 112,
        durationLabel: '0:29',
        takenAt: 1700000200,
        publishedLabel: 'Dec 2026',
        rawThumbnailUrl: '',
        rawVideoUrl: '',
        sourceHits: ['reels'],
      },
      {
        shortcode: 'REEL_SECOND',
        url: 'https://www.instagram.com/reel/REEL_SECOND/',
        isVideo: true,
        title: '2-second retention pattern',
        caption: 'The 2-second retention pattern that doubled watch time',
        viewCount: 142_000,
        viewSource: 'scrapecreators_api',
        likeCount: 7_800,
        commentCount: 220,
        durationLabel: '0:42',
        takenAt: 1700000300,
        publishedLabel: 'Dec 2026',
        rawThumbnailUrl: '',
        rawVideoUrl: '',
        sourceHits: ['reels'],
      },
    ],
    partialWarnings: [],
    sourcesSucceeded: ['profile', 'reels'],
  };
}

test('Ask AI Co-Pilot hydrates server-side DNA + Brain V2 + Channel Pulse play_count winners even with empty client creatorDna', async () => {
  const pulseSummary = buildChannelPulsePromptSummaryFromSnapshot(makeSamplePulseSnapshot());
  assert.ok(pulseSummary);
  assert.equal(pulseSummary.handle, 'alexbuilds');
  assert.equal(pulseSummary.medianViews, 113_000);
  assert.equal(pulseSummary.topReels.length, 3);
  assert.equal(pulseSummary.topReels[0]?.shortcode, 'REEL_MEGA');
  assert.equal(pulseSummary.topReels[0]?.views, 385_000);

  const hydratedBrainCtx: CreatorBrainContext = await buildBrainContext({
    userId: 'creator-wire-1',
    profileId: 'prof-main',
    taskType: 'script_studio',
    bypassCache: true,
    loadDbDnaFn: async () => ({
      primaryNiche: 'Creator Economy & Short-Form Video',
      targetAudience: 'Solo founders filming on iPhone',
      toneOfVoice: 'Direct, punchy, anti-fluff',
      coreOffers: '1:1 Content Sprint',
      handle: 'alexbuilds',
    }),
    loadChannelPulseFn: async () => pulseSummary,
    loadEpisodicMemoriesFn: async () => [
      {
        id: 'mem-1',
        user_id: 'creator-wire-1',
        profile_id: 'prof-main',
        category: 'preference',
        fact_key: 'hook_opener_rule',
        fact_text: 'Never open with greetings; always start with a concrete failure number.',
        confidence: 0.95,
        created_at: '2026-12-20T00:00:00.000Z',
        updated_at: '2026-12-20T00:00:00.000Z',
      },
    ],
    loadPerformanceRulesFn: async () => [],
    loadVoicePlaybookRulesFn: async () => [],
    loadRadarTasteFn: async () => null,
    loadDbWorkspaceFn: async () => null,
    retrieveContextFn: async () => ({ playbook: null, personalWinners: [], nichePatterns: [] }),
  });

  let capturedPrompt = '';
  let brainLoaderCalledWith: { userId: string; profileId: string } | null = null;
  const req = {
    verifiedActor: { uid: 'creator-wire-1', kind: 'user' },
    body: {
      userMessage: 'Flip this angle to my channel',
      mode: 'express',
      profileId: 'prof-main',
      creatorDna: null, // Intentionally empty client DNA
      sourceReel: { creatorHandle: 'hormozi', caption: 'Why hooks die at 1.4s', views: 510000 },
    },
  } as any;
  const res = createMockRes();

  await handleBriefCopilotRequest(req, res as any, {
    rateLimiter: new BriefCopilotRateLimiter(20, BRIEF_COPILOT_RATE_LIMIT_WINDOW_MS),
    loadBrainContextFn: async (params) => {
      brainLoaderCalledWith = { userId: params.userId, profileId: params.profileId };
      return hydratedBrainCtx;
    },
    modelCaller: async (prompt) => {
      capturedPrompt = prompt;
      return JSON.stringify({
        reply: 'Lead with the 3 hours wasted editing hook from your 385k winner.',
        suggestedPatch: {
          expressTopic: 'How I killed 3 hours of editing waste with 1 hook rule',
          patchSummary: 'Aligns topic with 385k winner',
        },
        followUpChips: ['Make opener punchier'],
      });
    },
  });

  assert.equal(res.getStatus(), 200);
  assert.deepEqual(brainLoaderCalledWith, { userId: 'creator-wire-1', profileId: 'prof-main' });
  const body = res.getBody();
  assert.deepEqual(body.contextUsed, {
    hasDna: true,
    hasBrainMemory: true,
    hasChannelPulse: true,
  });
  assert.ok(capturedPrompt.includes('SERVER CREATOR BRAIN V2 & CHANNEL PULSE'));
  assert.ok(capturedPrompt.includes('Creator Economy & Short-Form Video'));
  assert.ok(capturedPrompt.includes('concrete failure number'));
  assert.ok(capturedPrompt.includes('385,000'));
  assert.ok(capturedPrompt.includes('113,000'));
});

test('Guest / rotating-token flood against Ask AI Co-Pilot is blocked at 5 req / 10 min per IP and skips DB hydration', async () => {
  const guestIpLimiter = new BriefCopilotRateLimiter(
    BRIEF_COPILOT_GUEST_RATE_LIMIT_MAX,
    BRIEF_COPILOT_RATE_LIMIT_WINDOW_MS
  );
  const authLimiter = new BriefCopilotRateLimiter(
    BRIEF_COPILOT_RATE_LIMIT_MAX,
    BRIEF_COPILOT_RATE_LIMIT_WINDOW_MS
  );
  let dbHydrationCalls = 0;
  const mockModel = async () =>
    JSON.stringify({ reply: 'Short preview tip.', suggestedPatch: null, followUpChips: [] });

  for (let i = 0; i < BRIEF_COPILOT_GUEST_RATE_LIMIT_MAX; i += 1) {
    // Rotate guest UID on every request while keeping the same IP
    const req = {
      verifiedActor: { uid: `guest-rotated-${i}`, kind: 'guest' },
      headers: { 'x-forwarded-for': '203.0.113.77, 10.0.0.1' },
      body: { userMessage: `Guest try ${i + 1}`, mode: 'express' },
    } as any;
    const res = createMockRes();
    await handleBriefCopilotRequest(req, res as any, {
      guestIpRateLimiter: guestIpLimiter,
      rateLimiter: authLimiter,
      loadBrainContextFn: async () => {
        dbHydrationCalls += 1;
        return null;
      },
      modelCaller: mockModel,
    });
    assert.equal(res.getStatus(), 200);
    assert.deepEqual(res.getBody().contextUsed, {
      hasDna: false,
      hasBrainMemory: false,
      hasChannelPulse: false,
    });
  }

  assert.equal(dbHydrationCalls, 0, 'Guests must NEVER trigger DB Brain V2 hydration');

  // 6th request with a brand-new rotated guest token from the same IP -> 429
  const blockedReq = {
    verifiedActor: { uid: 'guest-rotated-999', kind: 'guest' },
    headers: { 'x-forwarded-for': '203.0.113.77' },
    body: { userMessage: 'Guest flood #6', mode: 'express' },
  } as any;
  const blockedRes = createMockRes();
  await handleBriefCopilotRequest(blockedReq, blockedRes as any, {
    guestIpRateLimiter: guestIpLimiter,
    rateLimiter: authLimiter,
    loadBrainContextFn: async () => {
      dbHydrationCalls += 1;
      return null;
    },
    modelCaller: mockModel,
  });

  assert.equal(blockedRes.getStatus(), 429);
  assert.equal(blockedRes.getBody().code, 'RATE_LIMITED');
  assert.ok(blockedRes.getHeader('retry-after'));
  assert.equal(dbHydrationCalls, 0);

  // Authenticated user on the same IP still gets full 20 req / 10 min quota
  const authReq = {
    verifiedActor: { uid: 'real-user-1', kind: 'user' },
    headers: { 'x-forwarded-for': '203.0.113.77' },
    body: { userMessage: 'Authed request', mode: 'express' },
  } as any;
  const authRes = createMockRes();
  await handleBriefCopilotRequest(authReq, authRes as any, {
    guestIpRateLimiter: guestIpLimiter,
    rateLimiter: authLimiter,
    loadBrainContextFn: async () => null,
    modelCaller: mockModel,
  });
  assert.equal(authRes.getStatus(), 200);
});

test('Channel Pulse sync invalidates Brain cache and feeds both Brain V2 prompt & Creator DNA calibration with medianViews', async () => {
  const uid = 'pulse-sync-user-1';
  const pid = 'default';
  invalidateBrainCache(uid);

  let pulseSnapshot: ChannelPulseProfileResult | null = null;
  let pulseLoadCount = 0;

  // Prime Brain cache before sync (empty pulse)
  const beforeCtx = await buildBrainContext({
    userId: uid,
    profileId: pid,
    taskType: 'script_studio',
    loadDbDnaFn: async () => ({ primaryNiche: 'Filmmaking', handle: 'alexbuilds' }),
    loadChannelPulseFn: async () => {
      pulseLoadCount += 1;
      return pulseSnapshot ? buildChannelPulsePromptSummaryFromSnapshot(pulseSnapshot) : null;
    },
    loadEpisodicMemoriesFn: async () => [],
    loadPerformanceRulesFn: async () => [],
    loadVoicePlaybookRulesFn: async () => [],
    loadRadarTasteFn: async () => null,
    loadDbWorkspaceFn: async () => null,
    retrieveContextFn: async () => ({ playbook: null, personalWinners: [], nichePatterns: [] }),
  });
  assert.equal(beforeCtx.channelPulseSummary ?? null, null);
  assert.equal(pulseLoadCount, 1);

  // Simulate fresh Channel Pulse sync (calls invalidateBrainCache(uid) after writing snapshot)
  const freshSnap = makeSamplePulseSnapshot();
  await fetchChannelPulseFast(
    'alexbuilds',
    { forceRefresh: true },
    {
      cacheBucketUid: uid,
      disableInFlightLock: true,
      skipVaultPersist: true,
      skipR2Mirror: true,
      retryDelayMs: 0,
      fetchScPath: async (path) => {
        if (path.includes('/profile')) {
          return new Response(
            JSON.stringify({
              data: {
                user: {
                  username: 'alexbuilds',
                  full_name: 'Alex Builds',
                  edge_followed_by: { count: 42_500 },
                  edge_owner_to_timeline_media: { count: 84 },
                  is_private: false,
                },
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        if (path.includes('/user/reels')) {
          return new Response(
            JSON.stringify({
              items: freshSnap.recentPosts.map((p) => ({
                media: {
                  code: p.shortcode,
                  play_count: p.viewCount,
                  like_count: p.likeCount,
                  comment_count: p.commentCount,
                  caption: { text: p.caption },
                  taken_at: p.takenAt,
                  media_type: 2,
                },
              })),
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ items: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      },
      writeCache: async (_bucket, _handle, result) => {
        pulseSnapshot = result;
      },
    }
  );

  // Subsequent buildBrainContext sees fresh Channel Pulse winners immediately (cache was invalidated!)
  const afterCtx = await buildBrainContext({
    userId: uid,
    profileId: pid,
    taskType: 'script_studio',
    loadDbDnaFn: async () => ({ primaryNiche: 'Filmmaking', handle: 'alexbuilds' }),
    loadChannelPulseFn: async () => {
      pulseLoadCount += 1;
      return pulseSnapshot ? buildChannelPulsePromptSummaryFromSnapshot(pulseSnapshot) : null;
    },
    loadEpisodicMemoriesFn: async () => [],
    loadPerformanceRulesFn: async () => [],
    loadVoicePlaybookRulesFn: async () => [],
    loadRadarTasteFn: async () => null,
    loadDbWorkspaceFn: async () => null,
    retrieveContextFn: async () => ({ playbook: null, personalWinners: [], nichePatterns: [] }),
  });

  assert.equal(pulseLoadCount, 2, 'Brain cache must be invalidated by Channel Pulse sync');
  assert.ok(afterCtx.channelPulseSummary);
  assert.equal(afterCtx.channelPulseSummary.topReels[0]?.shortcode, 'REEL_MEGA');
  assert.equal(afterCtx.channelPulseSummary.topReels[0]?.views, 385_000);
  const compiled = compileBrainPromptBlock(afterCtx, { structuredJsonMode: true });
  assert.ok(compiled.includes('LATEST CHANNEL PULSE WINNERS'));
  assert.ok(compiled.includes('385,000'));
  assert.ok(compiled.includes('113,000'));

  // Creator DNA calibration reuses the fresh pulse snapshot (0 redundant scrapes) + captures medianViews
  let capturedSignals: { medianViews?: number | null; usedPulseCache?: boolean; topViews?: number | null } | null = null;
  const brandRes = await analyzeBrandPresence(
    { profileId: 'prof-main', platform: 'instagram', handleOrUrl: '@alexbuilds' },
    {
      bucketUid: uid,
      readPulseCacheFn: async () => freshSnap,
      callGeminiAnalysisFn: async ({ signals }) => {
        capturedSignals = {
          medianViews: signals.medianViews,
          usedPulseCache: signals.usedPulseCache,
          topViews: signals.posts[0]?.views ?? null,
        };
        return {
          brandNameOrIdentity: 'Alex Builds',
          businessModelAndOffer: 'Short-form coaching',
          primaryNiche: 'Filmmaking & Editing',
          secondaryNiches: ['Creator Economy'],
          targetAudience: 'Solo creators',
          contentOutputLanguage: 'English',
          voiceAndTone: 'Direct and tactical',
          detectedFormats: ['talking_head'],
          topWinnerHighlights: [
            { titleOrHook: 'Hook rule', views: 385000, whyItStoodOut: 'High outlier' },
          ],
          confidence: 'high',
          evidenceSummary: 'Grounded in cached Channel Pulse winners.',
        };
      },
    }
  );
  assert.equal(brandRes.status, 200);
  assert.deepEqual(capturedSignals, {
    medianViews: 113_000,
    usedPulseCache: true,
    topViews: 385_000,
  });
});

test('Switching Creator DNA profile updates VideoRadar dnaSignature and avoids custom-niche dead ends', () => {
  const planA = buildDnaRadarPlan({
    creatorDna: {
      primaryNiche: 'custom-niche',
      bio: 'I help solo SaaS founders film talking head reels about retention and B2B growth.',
      targetAudience: 'SaaS founders',
      contentOutputLanguage: 'English',
    },
  });

  const planB = buildDnaRadarPlan({
    creatorDna: {
      primaryNiche: 'Luxury Real Estate & Architecture',
      targetAudience: 'High-net-worth buyers',
      contentOutputLanguage: 'English',
    },
  });

  assert.ok(planA.dnaSignature);
  assert.ok(planB.dnaSignature);
  assert.notEqual(planA.dnaSignature, planB.dnaSignature);
  assert.equal(planA.nicheKey.includes('custom-niche'), false);
  assert.ok(planA.openDiscoveryQueries.length > 0);
  assert.ok(planB.openDiscoveryQueries.length > 0);
  assert.ok(planB.nichePillars.length > 0);
});
