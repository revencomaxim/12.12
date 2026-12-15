import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import {
  analyzeBrandPresence,
  confirmOnboardingProfile,
  createOnboardingBrandRouter,
  type FetchedCreatorSignals,
} from './onboardingBrandAnalysis.ts';
import { VIDEO_DELIVERY_FORMATS } from './videoTaxonomy.ts';

const VALID_FORMAT_SET = new Set<string>(VIDEO_DELIVERY_FORMATS.map((f) => f.id));

test('analyzeBrandPresence rejects empty handle/URL and empty context with 400', async () => {
  let fetchCalled = false;
  let aiCalled = false;

  const res = await analyzeBrandPresence(
    { profileId: 'profile-1', platform: 'instagram', handleOrUrl: '', optionalContext: '' },
    {
      fetchSignalsFn: async () => {
        fetchCalled = true;
        throw new Error('should not be called');
      },
      callGeminiAnalysisFn: async () => {
        aiCalled = true;
        return null;
      },
    }
  );

  assert.equal(res.status, 400);
  assert.equal(res.body.ok, false);
  assert.equal(fetchCalled, false);
  assert.equal(aiCalled, false);
});

test('analyzeBrandPresence returns insufficient_data cleanly when account is private or has 0 posts, with ZERO DB writes or automation calls', async () => {
  let persistCalls = 0;
  let learningCalls = 0;
  let radarCalls = 0;
  let aiCalls = 0;

  const privateSignals: FetchedCreatorSignals = {
    platform: 'instagram',
    resolvedHandle: 'private_creator',
    resolvedUrl: 'https://www.instagram.com/private_creator/',
    displayName: '',
    bio: '',
    followers: null,
    isPrivate: true,
    posts: [],
    websiteSnippets: [],
    hasSufficientPublicData: false,
  };

  const res = await analyzeBrandPresence(
    {
      profileId: 'profile-1',
      platform: 'instagram',
      handleOrUrl: '@private_creator',
      optionalContext: '',
    },
    {
      fetchSignalsFn: async () => privateSignals,
      callGeminiAnalysisFn: async () => {
        aiCalls += 1;
        return null;
      },
      persistProfileFn: async () => {
        persistCalls += 1;
      },
      enqueueNicheLearningFn: async () => {
        learningCalls += 1;
        return { jobId: 'should-not-run' };
      },
      bootstrapRadarFn: async () => {
        radarCalls += 1;
      },
    }
  );

  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.analysisStatus, 'insufficient_data');
  assert.equal(res.body.draftProfile, null);
  assert.ok(res.body.message && res.body.message.length > 10);
  assert.equal(aiCalls, 0);
  assert.equal(persistCalls, 0);
  assert.equal(learningCalls, 0);
  assert.equal(radarCalls, 0);
});

test('analyzeBrandPresence caps secondaryNiches at 3, maps detectedFormats strictly to canonical IDs, and grounds topWinnerHighlights to fetched posts only', async () => {
  let persistCalls = 0;
  let learningCalls = 0;

  const publicSignals: FetchedCreatorSignals = {
    platform: 'instagram',
    resolvedHandle: 'alexfilms',
    resolvedUrl: 'https://www.instagram.com/alexfilms/',
    displayName: 'Alex Films',
    bio: 'Solo filmmaker teaching moody lighting & DaVinci Resolve color grading for creators.',
    followers: 48200,
    isPrivate: false,
    posts: [
      {
        caption: 'Stop buying expensive lights — use this 1-light window setup instead',
        views: 312000,
        likes: 18400,
        comments: 420,
        shortcode: 'ABC123',
      },
      {
        caption: 'My 3-node DaVinci Resolve film emulation tree',
        views: 184500,
        likes: 9200,
        comments: 215,
        shortcode: 'DEF456',
      },
    ],
    websiteSnippets: [],
    hasSufficientPublicData: true,
  };

  const res = await analyzeBrandPresence(
    {
      profileId: 'profile-1',
      platform: 'instagram',
      handleOrUrl: '@alexfilms',
    },
    {
      fetchSignalsFn: async () => publicSignals,
      callGeminiAnalysisFn: async () => ({
        brandNameOrIdentity: 'Alex Films — Solo Filmmaking Educator',
        businessModelAndOffer: 'Color grading LUTs and online filmmaking courses',
        primaryNiche: 'Filmmaking & Videography',
        secondaryNiches: [
          'Filmmaking & Videography', // duplicate of primary — must be stripped
          'Color Grading',
          'Camera Gear',
          'Lighting Tutorials',
          'Editing Workflows', // 4th distinct secondary — must be dropped by 3-cap
        ],
        targetAudience: 'Solo YouTubers and freelance videographers',
        contentOutputLanguage: 'English',
        voiceAndTone: 'Direct, calm studio breakdown without hype',
        detectedFormats: ['talking_head', 'not_a_real_format', 'before_after', 'invalid_xyz'],
        topWinnerHighlights: [
          {
            titleOrHook: 'Stop buying expensive lights — 1-light window setup',
            views: 312000,
            whyItStoodOut: 'Contrarian gear hook with immediate visual payoff',
          },
          {
            titleOrHook: 'My 3-node DaVinci Resolve film emulation tree',
            views: 184500,
            whyItStoodOut: 'Actionable step-by-step grading workflow',
          },
        ],
        confidence: 'high',
        evidenceSummary: 'Based on bio and top Reels reaching 312K and 184K views.',
      }),
      persistProfileFn: async () => {
        persistCalls += 1;
      },
      enqueueNicheLearningFn: async () => {
        learningCalls += 1;
        return { jobId: 'never' };
      },
    }
  );

  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.analysisStatus, 'analyzed');
  assert.ok(res.body.draftProfile);

  const draft = res.body.draftProfile!;
  assert.equal(draft.primaryNiche, 'Filmmaking & Videography');
  assert.deepEqual(draft.secondaryNiches, ['Color Grading', 'Camera Gear', 'Lighting Tutorials']);
  assert.equal(draft.secondaryNiches.length, 3);
  assert.ok(draft.detectedFormats.length > 0);
  for (const fmt of draft.detectedFormats) {
    assert.ok(VALID_FORMAT_SET.has(fmt), `Expected canonical format id, got ${fmt}`);
  }
  assert.equal(draft.topWinnerHighlights.length, 2);
  assert.equal(draft.topWinnerHighlights[0].views, 312000);
  assert.equal(draft.contentOutputLanguage, 'English');
  assert.equal(persistCalls, 0, 'analyze-brand must never write to DB');
  assert.equal(learningCalls, 0, 'analyze-brand must never launch background learning');
});

test('analyzeBrandPresence strips fabricated winner highlights when 0 public posts were fetched', async () => {
  const res = await analyzeBrandPresence(
    {
      profileId: 'profile-1',
      platform: 'website',
      handleOrUrl: 'https://example-studio.com',
      optionalContext: 'I run a solo branding studio helping SaaS founders launch clear messaging.',
    },
    {
      fetchSignalsFn: async () => ({
        platform: 'website',
        resolvedHandle: 'example-studio.com',
        resolvedUrl: 'https://example-studio.com',
        displayName: 'Example Studio',
        bio: 'Messaging and brand strategy for B2B SaaS founders.',
        followers: null,
        isPrivate: false,
        posts: [],
        websiteSnippets: ['Brand Messaging for SaaS Founders', 'Book a Strategy Sprint'],
        hasSufficientPublicData: true,
      }),
      callGeminiAnalysisFn: async () => ({
        brandNameOrIdentity: 'Example Studio',
        businessModelAndOffer: 'B2B SaaS messaging sprints',
        primaryNiche: 'Brand Strategy',
        secondaryNiches: ['B2B Marketing'],
        targetAudience: 'Early-stage SaaS founders',
        contentOutputLanguage: 'English',
        voiceAndTone: 'Sharp and consultative',
        detectedFormats: ['talking_head'],
        topWinnerHighlights: [
          {
            titleOrHook: 'Fabricated viral reel that never existed',
            views: 999999,
            whyItStoodOut: 'Hallucinated',
          },
        ],
        confidence: 'medium',
        evidenceSummary: 'Derived from public website copy and creator note.',
      }),
    }
  );

  assert.equal(res.status, 200);
  assert.equal(res.body.analysisStatus, 'analyzed');
  assert.deepEqual(
    res.body.draftProfile?.topWinnerHighlights,
    [],
    'Must never fabricate top winners when zero posts were fetched'
  );
});

test('confirmOnboardingProfile persists strictly to (userId, profileId), invalidates brain cache, and triggers learning + language-filtered VideoRadar', async () => {
  const persisted: Array<{ userId: string; profileId: string; secondaryNiches: string[]; language: string }> = [];
  const invalidated: Array<{ userId: string; profileId?: string }> = [];
  const learningTriggered: Array<{
    userId: string;
    profileId: string;
    niche: string;
    secondaryNiches?: string[];
    contentOutputLanguage?: string;
    nicheAllocationMode?: string;
  }> = [];
  const radarTriggered: Array<{
    userId: string;
    nicheLabel: string;
    targetLanguage: string;
    interestTags: string[];
  }> = [];

  const res = await confirmOnboardingProfile(
    'user-abc-123',
    {
      profileId: 'profile-studio-2',
      confirmedDna: {
        primaryNiche: 'Strength Training',
        secondaryNiches: ['Nutrition', 'Mobility', 'Home Workouts', 'Extra Ignored Niche'],
        nicheAllocationMode: 'balanced',
        brandSummary: 'Coach Maya — Practical Strength for Busy Parents',
        businessModelAndOffer: '12-week online coaching program',
        targetAudience: 'Working parents ages 30–45',
        contentOutputLanguage: 'German',
        voiceAndTone: 'Encouraging, concise, zero gym-bro hype',
        gearFormat: 'iPhone 15 Pro + Rode Wireless Go II',
        tabooWords: ['shredded', 'hack'],
        extraNotes: 'Always highlight time-efficient 20-minute routines.',
        instagramHandle: '@coachmaya',
        detectedFormats: ['talking_head', 'before_after'],
      },
      startAutomation: true,
    },
    {
      persistProfileFn: async ({ userId, profileId, dna }) => {
        persisted.push({
          userId,
          profileId,
          secondaryNiches: dna.secondaryNiches,
          language: dna.contentOutputLanguage,
        });
      },
      invalidateBrainCacheFn: (userId, profileId) => {
        invalidated.push({ userId, profileId });
      },
      enqueueNicheLearningFn: async ({ userId, profileId, dna }) => {
        learningTriggered.push({
          userId,
          profileId,
          niche: dna.niche,
          secondaryNiches: dna.secondaryNiches,
          contentOutputLanguage: dna.contentOutputLanguage,
          nicheAllocationMode: dna.nicheAllocationMode,
        });
        return { jobId: 'job-999' };
      },
      bootstrapRadarFn: async ({ userId, nicheLabel, targetLanguage, interestTags }) => {
        radarTriggered.push({ userId, nicheLabel, targetLanguage, interestTags });
      },
    }
  );

  // Allow microtask queue to flush background radar promise
  await new Promise((resolve) => setTimeout(resolve, 10));

  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.dnaSaved, true);
  assert.equal(res.body.profileId, 'profile-studio-2');
  assert.equal(res.body.learningJobId, 'job-999');
  assert.equal(res.body.radarSeeded, true);

  assert.equal(persisted.length, 1);
  assert.equal(persisted[0].userId, 'user-abc-123');
  assert.equal(persisted[0].profileId, 'profile-studio-2');
  assert.deepEqual(persisted[0].secondaryNiches, ['Nutrition', 'Mobility', 'Home Workouts']);
  assert.equal(persisted[0].language, 'German');

  assert.deepEqual(invalidated, [{ userId: 'user-abc-123', profileId: 'profile-studio-2' }]);

  assert.equal(learningTriggered.length, 1);
  assert.equal(learningTriggered[0].userId, 'user-abc-123');
  assert.equal(learningTriggered[0].profileId, 'profile-studio-2');
  assert.equal(learningTriggered[0].niche, 'Strength Training');
  assert.deepEqual(learningTriggered[0].secondaryNiches, ['Nutrition', 'Mobility', 'Home Workouts']);
  assert.equal(learningTriggered[0].contentOutputLanguage, 'German');
  assert.equal(learningTriggered[0].nicheAllocationMode, 'balanced');

  assert.equal(radarTriggered.length, 1);
  assert.equal(radarTriggered[0].userId, 'user-abc-123');
  assert.equal(radarTriggered[0].nicheLabel, 'Strength Training');
  assert.equal(radarTriggered[0].targetLanguage, 'German');
  assert.deepEqual(radarTriggered[0].interestTags, [
    'Strength Training',
    'Nutrition',
    'Mobility',
    'Home Workouts',
  ]);
});

test('confirmOnboardingProfile respects startAutomation: false and enforces required primaryNiche & auth', async () => {
  const unauthRes = await confirmOnboardingProfile('', {
    profileId: 'p1',
    confirmedDna: { primaryNiche: 'Cooking' },
  });
  assert.equal(unauthRes.status, 401);

  const missingNicheRes = await confirmOnboardingProfile('user-1', {
    profileId: 'p1',
    confirmedDna: { primaryNiche: '' },
  });
  assert.equal(missingNicheRes.status, 400);

  let learningCalls = 0;
  let radarCalls = 0;
  let invalidated = false;

  const noAutoRes = await confirmOnboardingProfile(
    'user-1',
    {
      profileId: 'p1',
      confirmedDna: { primaryNiche: 'Cooking' },
      startAutomation: false,
    },
    {
      persistProfileFn: async () => {},
      invalidateBrainCacheFn: () => {
        invalidated = true;
      },
      enqueueNicheLearningFn: async () => {
        learningCalls += 1;
        return { jobId: 'nope' };
      },
      bootstrapRadarFn: async () => {
        radarCalls += 1;
      },
    }
  );

  assert.equal(noAutoRes.status, 200);
  assert.equal(noAutoRes.body.dnaSaved, true);
  assert.equal(noAutoRes.body.learningJobId, null);
  assert.equal(noAutoRes.body.radarSeeded, false);
  assert.equal(invalidated, true);
  assert.equal(learningCalls, 0);
  assert.equal(radarCalls, 0);
});

test('Express router protects POST /api/onboarding/analyze-brand and /confirm-profile with auth guard (401 when unauthenticated)', async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/onboarding', createOnboardingBrandRouter());

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const r1 = await fetch(`${baseUrl}/api/onboarding/analyze-brand`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profileId: 'p1', platform: 'instagram', handleOrUrl: '@test' }),
    });
    assert.equal(r1.status, 401);

    const r2 = await fetch(`${baseUrl}/api/onboarding/confirm-profile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profileId: 'p1', confirmedDna: { primaryNiche: 'Design' } }),
    });
    assert.equal(r2.status, 401);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
