import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGlobalCreatorContextBlock,
  buildNicheBrandProfile,
  buildNicheStarterScript,
  buildPersonalizedStyleDNA,
  buildPersonalizedVaultItems,
  buildPersonalizedVaultScripts,
  buildRecommendedFirstActions,
  compileCreatorAIContext,
  decodeCreatorContextHeader,
  encodeCreatorContextHeader,
  getNicheStarterSparks,
  isFilmmakingNiche,
  normalizeExternalUrl,
  normalizeInstagramIdentity,
  sanitizeCreatorProfilePayload,
  shouldShowOnboardingGate,
  type CreatorProfile,
} from './onboardingUtils';
import { createStarterOtterCrewBoard } from '../data/aiBoardTemplates';

test('normalizeInstagramIdentity handles @handles, bare handles, full URLs, and query params', () => {
  assert.deepEqual(normalizeInstagramIdentity('@MathStudio.HQ'), {
    handle: '@MathStudio.HQ',
    cleanUsername: 'MathStudio.HQ',
    url: 'https://www.instagram.com/MathStudio.HQ/',
  });

  assert.deepEqual(normalizeInstagramIdentity('  biology.lab_101  '), {
    handle: '@biology.lab_101',
    cleanUsername: 'biology.lab_101',
    url: 'https://www.instagram.com/biology.lab_101/',
  });

  assert.deepEqual(
    normalizeInstagramIdentity('https://instagram.com/growth.marketer/?igsh=abc123'),
    {
      handle: '@growth.marketer',
      cleanUsername: 'growth.marketer',
      url: 'https://www.instagram.com/growth.marketer/',
    }
  );

  assert.deepEqual(normalizeInstagramIdentity(''), { handle: '', cleanUsername: '', url: '' });
});

test('normalizeExternalUrl accepts valid https/http URLs and rejects javascript/private schemes', () => {
  assert.equal(normalizeExternalUrl('example.com/course'), 'https://example.com/course');
  assert.equal(normalizeExternalUrl('https://mathlab.io/calculus'), 'https://mathlab.io/calculus');
  assert.equal(normalizeExternalUrl('javascript:alert(1)'), '');
  assert.equal(normalizeExternalUrl('file:///etc/passwd'), '');
});

test('compileCreatorAIContext + buildGlobalCreatorContextBlock enforces STRICT DOMAIN LOCK for non-filmmaking niches', () => {
  const ctx = compileCreatorAIContext({
    instagramHandle: 'mathstudio.test',
    niche: 'Mathematics & STEM',
    nichePresetId: 'mathematics',
    businessType: 'educator-course',
    primaryGrowthObjective: 'followers-subscribers',
    targetFollowersMilestone: '10K → 50K Followers (6 mo)',
    weeklyCadence: '3–4 posts / week',
    brandVoiceStyle: {
      toneAttributes: ['Direct & Zero-Fluff', 'Analytical & Data-Backed'],
      speakingCadence: 'Clear Visual Explainer (12–16 words/line)',
      targetAudience: 'STEM students and analytical thinkers',
      coreOffer: 'Visual calculus intuition course',
      avoidRules: ['No textbook walls of equations'],
    },
    currentBottleneck: 'opening-hooks',
  });

  assert.equal(ctx.creatorHandle, '@mathstudio.test');
  assert.equal(ctx.nichePresetId, 'mathematics');
  assert.equal(isFilmmakingNiche(ctx.nicheLabel), false);
  assert.ok(ctx.viralHookAngles.length >= 3);

  const block = buildGlobalCreatorContextBlock(ctx);
  assert.match(block, /STRICT DOMAIN LOCK/);
  assert.match(block, /Mathematics & STEM/);
  assert.match(block, /@mathstudio\.test/);
  assert.match(block, /Do NOT mention @revenco\.film/i);
});

test('buildGlobalCreatorContextBlock does not lock out filmmaking vocabulary when niche is Filmmaking', () => {
  const ctx = compileCreatorAIContext({
    instagramHandle: 'cine.creator',
    niche: 'Filmmaking & Video Production',
    nichePresetId: 'filmmaking',
    businessType: 'solo-creator',
    primaryGrowthObjective: 'viral-views',
    targetFollowersMilestone: '10K → 50K Followers (6 mo)',
    weeklyCadence: '3–4 posts / week',
    brandVoiceStyle: {
      toneAttributes: ['Visual & Cinematic'],
      speakingCadence: 'Punchy & Rapid (8–12 words/line)',
      targetAudience: 'Solo filmmakers',
      coreOffer: 'Lighting & color LUT pack',
      avoidRules: [],
    },
    currentBottleneck: 'opening-hooks',
  });

  assert.equal(isFilmmakingNiche(ctx.nicheLabel), true);
  const block = buildGlobalCreatorContextBlock(ctx);
  assert.doesNotMatch(block, /STRICT DOMAIN LOCK/);
  assert.match(block, /Filmmaking/);
});

test('buildRecommendedFirstActions prioritizes actions based on user bottleneck and niche', () => {
  const hookProfile = sanitizeCreatorProfilePayload({
    instagramHandle: 'mathstudio.test',
    niche: 'Mathematics & STEM',
    nichePresetId: 'mathematics',
    currentBottleneck: 'opening-hooks',
  });
  const hookActions = buildRecommendedFirstActions(hookProfile);
  assert.equal(hookActions.length, 3);
  assert.equal(hookActions[0].targetTab, 'brainstorm');
  assert.ok(hookActions[0].prefillThought && hookActions[0].prefillThought.length > 10);

  const ctaProfile = sanitizeCreatorProfilePayload({
    instagramHandle: 'saas.founder',
    niche: 'SaaS & Business',
    nichePresetId: 'saas',
    currentBottleneck: 'weak-ctas',
  });
  const ctaActions = buildRecommendedFirstActions(ctaProfile);
  assert.equal(ctaActions.length, 3);
  assert.equal(ctaActions[0].targetTab, 'studio');
});

test('buildNicheStarterScript, buildNicheBrandProfile, and getNicheStarterSparks produce 100% domain-native seeds', () => {
  const profile = sanitizeCreatorProfilePayload({
    instagramHandle: 'bio.unlocked',
    niche: 'Biology & Science',
    nichePresetId: 'biology',
    businessType: 'educator-course',
    primaryGrowthObjective: 'followers-subscribers',
    currentBottleneck: 'mid-retention-drop',
  });

  const script = buildNicheStarterScript(profile);
  const brand = buildNicheBrandProfile(profile);
  const sparks = getNicheStarterSparks(profile);

  assert.doesNotMatch(script.title, /60fps|DaVinci|gym/i);
  assert.ok(script.timeline.length >= 4);
  assert.equal(brand.handle, '@bio.unlocked');
  assert.match(brand.niche, /Biology/i);
  assert.ok(sparks.length >= 4);
  for (const spark of sparks) {
    assert.doesNotMatch(spark, /60fps|DaVinci|revenco/i);
  }
});

test('encodeCreatorContextHeader and decodeCreatorContextHeader round-trip safely', () => {
  const ctx = compileCreatorAIContext({
    instagramHandle: 'growth.lab',
    niche: 'Marketing & Growth',
    nichePresetId: 'marketing',
    businessType: 'agency-studio',
    primaryGrowthObjective: 'high-ticket-clients',
    targetFollowersMilestone: 'Revenue & Inbound Leads First',
    weeklyCadence: '5 posts / week',
    brandVoiceStyle: {
      toneAttributes: ['Analytical & Data-Backed'],
      speakingCadence: 'Punchy & Rapid (8–12 words/line)',
      targetAudience: 'Founders & marketers',
      coreOffer: 'Retention growth retainer',
      avoidRules: [],
    },
    currentBottleneck: 'weak-ctas',
  });

  const encoded = encodeCreatorContextHeader(ctx);
  assert.ok(encoded.length > 20);
  const decoded = decodeCreatorContextHeader(encoded);
  assert.ok(decoded);
  assert.equal(decoded?.creatorHandle, '@growth.lab');
  assert.equal(decoded?.nichePresetId, 'marketing');
  assert.equal(decodeCreatorContextHeader('not-valid-base64!!!'), null);
});

test('shouldShowOnboardingGate enforces pre-dashboard gate rules cleanly', () => {
  // ?autostart=1 bypasses gate for automated previews
  assert.equal(
    shouldShowOnboardingGate(null, { isAutostartPreview: true, isGuest: true }),
    false
  );

  // New guest session without profile sees onboarding gate
  assert.equal(
    shouldShowOnboardingGate(null, { isAutostartPreview: false, isGuest: true }),
    true
  );

  // Signed-in user waits until cloud hydration completes before showing gate
  assert.equal(
    shouldShowOnboardingGate(null, {
      isAutostartPreview: false,
      isGuest: false,
      cloudHydrated: false,
    }),
    false
  );
  assert.equal(
    shouldShowOnboardingGate(null, {
      isAutostartPreview: false,
      isGuest: false,
      cloudHydrated: true,
    }),
    true
  );

  // Completed profile hides gate unless forceOpen (Recalibrate) is set
  const completed: CreatorProfile = sanitizeCreatorProfilePayload({
    niche: 'Fitness & Coaching',
    onboardingCompletedAt: '2026-12-05T00:00:00.000Z',
  });
  assert.equal(shouldShowOnboardingGate(completed, { isGuest: true }), false);
  assert.equal(shouldShowOnboardingGate(completed, { isGuest: true, forceOpen: true }), true);

  // Skipped profile remembers the user's decision and bypasses the gate unless forceOpen (Complete Calibration) is set
  const skippedOnly: CreatorProfile = sanitizeCreatorProfilePayload({
    niche: 'Marketing & Growth',
    onboardingCompletedAt: null,
    onboardingSkippedAt: '2026-12-05T00:00:00.000Z',
  });
  assert.equal(shouldShowOnboardingGate(skippedOnly, { isGuest: true }), false);
  assert.equal(shouldShowOnboardingGate(skippedOnly, { isGuest: true, forceOpen: true }), true);
});

test('multi-niche + custom industry fusion blends selected niches and preserves domain lock accuracy', () => {
  // Fitness + Filmmaking -> allows filmmaking visual craft blended with fitness
  const fitFilm = sanitizeCreatorProfilePayload({
    instagramHandle: '@hybrid.creator',
    selectedNichePresetIds: ['fitness', 'filmmaking'],
    customNiches: ['Calisthenics'],
  });
  assert.match(fitFilm.niche, /Fitness/i);
  assert.match(fitFilm.niche, /Filmmaking/i);
  assert.match(fitFilm.niche, /Calisthenics/i);
  assert.equal(isFilmmakingNiche(fitFilm.niche, fitFilm.selectedNichePresetIds), true);
  const fitFilmBlock = buildGlobalCreatorContextBlock(fitFilm.aiContext);
  assert.match(fitFilmBlock, /STRATEGIC SYNTHESIS RULE/);
  assert.doesNotMatch(fitFilmBlock, /STRICT DOMAIN LOCK/);

  // Fitness + Education + Specialty Nutrition -> enforces STRICT DOMAIN LOCK (zero filmmaking bias)
  const fitEdu = sanitizeCreatorProfilePayload({
    instagramHandle: '@coach.edu',
    selectedNichePresetIds: ['fitness', 'education'],
    customNiches: ['Sports Nutrition'],
  });
  assert.equal(isFilmmakingNiche(fitEdu.niche, fitEdu.selectedNichePresetIds), false);
  const fitEduBlock = buildGlobalCreatorContextBlock(fitEdu.aiContext);
  assert.match(fitEduBlock, /STRATEGIC SYNTHESIS RULE/);
  assert.match(fitEduBlock, /STRICT DOMAIN LOCK/);
  assert.match(fitEduBlock, /Sports Nutrition/);

  // Header round-trip preserves multi-niche metadata
  const encoded = encodeCreatorContextHeader(fitEdu.aiContext);
  const decoded = decodeCreatorContextHeader(encoded);
  assert.ok(decoded);
  assert.deepEqual(decoded?.selectedNichePresetIds, ['fitness', 'education']);
  assert.deepEqual(decoded?.customNiches, ['Sports Nutrition']);

  // Interleaved sparks include custom industry spark + non-filmmaking sparks
  const sparks = getNicheStarterSparks(fitEdu);
  assert.ok(sparks.some((s) => /Sports Nutrition/i.test(s)));
  for (const s of sparks) {
    assert.doesNotMatch(s, /DaVinci|60fps|revenco/i);
  }
});

test('multi-select occupations/models/voices + viral winners synthesize deeply and stay backward-compatible with legacy single-string records', () => {
  // Legacy single-string DB row should safely normalize into typed string[] arrays without crashing
  const legacyProfile = sanitizeCreatorProfilePayload({
    instagramHandle: '@legacy.bio',
    niche: 'Biology & Science',
    businessType: 'educator-course',
    brandVoiceStyle: {
      toneAttributes: ['Direct & Zero-Fluff'],
      speakingCadence: 'Clear Visual Explainer (12–16 words/line)',
      targetAudience: 'Pre-med students',
      coreOffer: 'Cell biology crash course',
      avoidRules: [],
    },
  });
  assert.ok(Array.isArray(legacyProfile.niches) && legacyProfile.niches.length >= 1);
  assert.ok(Array.isArray(legacyProfile.businessModels) && legacyProfile.businessModels.length >= 1);
  assert.ok(Array.isArray(legacyProfile.brandVoices) && legacyProfile.brandVoices.length >= 1);
  assert.ok(Array.isArray(legacyProfile.occupationsSkills));
  assert.ok(Array.isArray(legacyProfile.viralVideos));

  // Rich multi-dimensional creator with viral video submissions
  const richProfile = sanitizeCreatorProfilePayload({
    instagramHandle: '@fit.biology',
    selectedNichePresetIds: ['fitness', 'biology'],
    customNiches: ['Metabolic Health'],
    occupationsSkills: ['Coach', 'Researcher', 'Copywriter'],
    businessModels: ['Coach / Consultant', 'Educator / Course Creator'],
    brandVoices: ['Direct & Zero-Fluff', 'Analytical & Data-Backed'],
    hasViralVideos: true,
    viralVideos: [
      {
        id: 'v-1',
        title: 'Why Zone 2 Cardio Beats HIIT for Mitochondrial Density',
        viewsOrPerformance: '410K views · 19K saves',
        format: 'Talking-head + whiteboard proof',
        notes: 'Opened on myth vs lab graph in first 2 seconds; viewers saved the weekly chart.',
      },
    ],
    primaryGrowthObjective: 'high-ticket-clients',
    currentBottleneck: 'weak-ctas',
    onboardingCompletedAt: '2026-12-05T00:00:00.000Z',
  });

  assert.equal(richProfile.occupationsSkills?.length, 3);
  assert.equal(richProfile.businessModels?.length, 2);
  assert.equal(richProfile.brandVoices?.length, 2);
  assert.ok(richProfile.viralVideoInsights);
  assert.ok(richProfile.viralVideoInsights!.provenHooks.length >= 1);

  const contextBlock = buildGlobalCreatorContextBlock(richProfile.aiContext, richProfile);
  assert.match(contextBlock, /Coach/);
  assert.match(contextBlock, /Researcher/);
  assert.match(contextBlock, /Proven Viral Video Learnings/);
  assert.match(contextBlock, /STRICT DOMAIN LOCK/);

  // Dynamic Workspace Builders (StyleDNA, Vault Scripts, Vault Items, Strategy Board)
  const styleDna = buildPersonalizedStyleDNA(richProfile);
  assert.doesNotMatch(styleDna.name, /DaVinci|60fps|revenco/i);
  assert.match(styleDna.name, /Fitness|Biology/i);

  const vaultScripts = buildPersonalizedVaultScripts(richProfile);
  assert.ok(vaultScripts.length >= 2);
  for (const sc of vaultScripts) {
    assert.doesNotMatch(sc.title, /DaVinci|60fps|revenco/i);
  }

  const vaultItems = buildPersonalizedVaultItems(richProfile, 'brand-test');
  assert.ok(vaultItems.length >= 2);

  const starterBoard = createStarterOtterCrewBoard('2026-12-05T00:00:00.000Z', richProfile);
  assert.match(starterBoard.title, /Fitness|Biology/i);
  assert.ok(starterBoard.nodes.some((n) => /Proven Viral DNA/i.test(n.title)));
  assert.doesNotMatch(JSON.stringify(starterBoard), /moody|DaVinci|revenco/i);
});

test('compileCreatorAIContext and buildNicheBrandProfile omit literal @creator placeholder when no IG handle is set', () => {
  const ctx = compileCreatorAIContext({
    instagramHandle: '',
    niche: 'SaaS & Business',
    nichePresetId: 'saas',
    businessType: 'educator-course',
    primaryGrowthObjective: 'followers-subscribers',
    targetFollowersMilestone: '10K → 50K Followers (6 mo)',
    weeklyCadence: '3–4 posts / week',
    brandVoiceStyle: {
      toneAttributes: ['Direct & Zero-Fluff'],
      speakingCadence: 'Clear Visual Explainer (12–16 words/line)',
      targetAudience: 'SaaS founders',
      coreOffer: 'Retention Playbook',
      avoidRules: [],
    },
    currentBottleneck: 'opening-hooks',
  });
  assert.equal(ctx.creatorHandle || '', '');
  assert.doesNotMatch(ctx.strategicBlendNarrative || '', /@creator/i);
  assert.doesNotMatch(ctx.positioningStatement || '', /@creator/i);
  assert.doesNotMatch(ctx.viralHookAngles.map((a) => `${a.title} ${a.hookLine}`).join(' '), /@creator/i);

  const profile = sanitizeCreatorProfilePayload({
    instagramHandle: '',
    niche: 'SaaS & Business',
    nichePresetId: 'saas',
  });
  const brand = buildNicheBrandProfile(profile);
  assert.equal(brand.handle, '');
  assert.doesNotMatch(brand.tagline || '', /@creator/i);
});


