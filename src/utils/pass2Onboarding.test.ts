import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  formatHandle,
  isPlaceholderSocialHandle,
  normalizeHandle,
  stripLeadingAt,
} from './handleUtils.ts';
import {
  hydrateCreatorDnaFromOnboarding,
  inferSpeakingPaceFromCadence,
  mergeRadarAnalysisSafely,
  parseWeeklyPostingGoal,
} from './onboardingHydration.ts';
import {
  buildNicheBrandProfile,
  buildPersonalizedStyleDNA,
  compileCreatorAIContext,
  resolveCombinedNicheSelection,
  sanitizeCreatorProfilePayload,
} from './onboardingUtils.ts';
import { hydrateProfileCollection } from './creatorProfiles.ts';
import {
  formatSupabaseAuthErrorMessage,
  isAuthRateLimitError,
} from '../lib/googleAuthUtils.ts';

const LONG_CUSTOM_NICHE =
  'Home Sourdough Baking & Slow-Fermented Artisan Bread Making for Busy Apartment Kitchens Worldwide';

describe('Pass 2: Canonical Handle Normalization (zero @@handle duplication)', () => {
  it('strips single, double, or multiple leading @ symbols and URLs cleanly', () => {
    assert.equal(stripLeadingAt('@@paperfoldlab'), 'paperfoldlab');
    assert.equal(stripLeadingAt('@hearthandcrumb.clara'), 'hearthandcrumb.clara');
    assert.equal(stripLeadingAt('hearthandcrumb.clara'), 'hearthandcrumb.clara');
    assert.equal(
      stripLeadingAt('https://www.instagram.com/hearthandcrumb.clara/'),
      'hearthandcrumb.clara'
    );
    assert.equal(stripLeadingAt('   @@@origami_maker   '), 'origami_maker');
    assert.equal(stripLeadingAt(''), '');
  });

  it('normalizeHandle and formatHandle always emit at most one @ prefix', () => {
    assert.equal(normalizeHandle('@@paperfoldlab'), '@paperfoldlab');
    assert.equal(normalizeHandle('@hearthandcrumb.clara'), '@hearthandcrumb.clara');
    assert.equal(normalizeHandle('hearthandcrumb.clara'), '@hearthandcrumb.clara');
    assert.equal(normalizeHandle(''), '');
    assert.equal(formatHandle('@@paperfoldlab'), '@paperfoldlab');
    assert.equal(formatHandle('', 'Creator Studio'), 'Creator Studio');
    assert.equal(isPlaceholderSocialHandle('@yourhandle'), true);
    assert.equal(isPlaceholderSocialHandle('@alex.films'), true);
    assert.equal(isPlaceholderSocialHandle('@hearthandcrumb.clara'), false);
  });
});

describe('Pass 2: Zero Silent 53/60-Char Truncation', () => {
  it('preserves 95+ character custom niche intact across selection, sanitization, and StyleDNA blueprint', () => {
    assert.ok(LONG_CUSTOM_NICHE.length >= 95);

    const selection = resolveCombinedNicheSelection({
      selectedNichePresetIds: [],
      customNiches: [LONG_CUSTOM_NICHE],
    });
    assert.equal(selection.combinedLabel, LONG_CUSTOM_NICHE);
    assert.deepEqual(selection.customNiches, [LONG_CUSTOM_NICHE]);

    const compiled = compileCreatorAIContext({
      instagramHandle: '@@hearthandcrumb.clara',
      niche: LONG_CUSTOM_NICHE,
      customNiches: [LONG_CUSTOM_NICHE],
      selectedNichePresetIds: [],
      businessType: 'solo-creator',
      primaryGrowthObjective: 'followers-subscribers',
      targetFollowersMilestone: '0 → 10K Followers (6 mo)',
      weeklyCadence: '3–4 posts / week',
      brandVoiceStyle: {
        toneAttributes: ['Warm & Story-Driven'],
        speakingCadence: 'Clear Visual Explainer (12–16 words/line)',
        targetAudience: 'Home bakers learning slow-fermented sourdough in small kitchens',
        coreOffer: 'Weekend Sourdough Starter Guide & Recipe Club',
        avoidRules: [],
      },
      currentBottleneck: 'opening-hooks',
    });
    assert.equal(compiled.nicheLabel, LONG_CUSTOM_NICHE);

    const profile = sanitizeCreatorProfilePayload({
      instagramHandle: '@@hearthandcrumb.clara',
      niche: LONG_CUSTOM_NICHE,
      customNiches: [LONG_CUSTOM_NICHE],
      niches: [LONG_CUSTOM_NICHE],
      aiContext: compiled,
    });
    assert.equal(profile.niche, LONG_CUSTOM_NICHE);
    assert.equal(profile.niches?.[0], LONG_CUSTOM_NICHE);
    assert.equal(profile.instagramHandle, '@hearthandcrumb.clara');

    const dna = buildPersonalizedStyleDNA(profile);
    assert.ok(
      dna.name.includes(LONG_CUSTOM_NICHE),
      `Expected StyleDNA name to include full 97-char niche without 48/53-char truncation, got: ${dna.name}`
    );
  });
});

describe('Pass 2: Zero Hardcoded Marketing / Contrarian Defaults', () => {
  it('does not inject Direct & Zero-Fluff, Contrarian & Sharp, Punchy & Rapid, or agency retainer defaults when omitted', () => {
    const profile = sanitizeCreatorProfilePayload({
      instagramHandle: '@paperfoldlab',
      niche: 'Modular Origami & Geometric Paper Art',
      customNiches: ['Modular Origami & Geometric Paper Art'],
      brandVoiceStyle: {
        toneAttributes: [],
        speakingCadence: '',
        targetAudience: '',
        coreOffer: '',
        avoidRules: [],
      },
    });

    assert.deepEqual(profile.brandVoices, []);
    assert.deepEqual(profile.brandVoiceStyle.toneAttributes, []);
    assert.equal(profile.brandVoiceStyle.speakingCadence, '');
    assert.equal(profile.brandVoiceStyle.coreOffer, '');
    assert.ok(
      !/growth strategy retainers/i.test(profile.aiContext.positioningStatement),
      'Must not inject marketing retainer default into positioningStatement'
    );
    assert.ok(
      !/contrarian/i.test(profile.aiContext.voiceDnaSummary),
      'Must not inject contrarian tone when user omitted tone'
    );

    const brand = buildNicheBrandProfile(profile);
    assert.equal(brand.coreOffer, '');
    assert.ok(!(brand.contentPillars || []).some((p: string) => /contrarian/i.test(p)));
  });
});

describe('Pass 2: Canonical Onboarding -> Creator DNA Hydration & Safe Radar Merge', () => {
  it('hydrates Quick Start and 7-Step Calibration answers into active CreatorProfileRecord without losing manual values', () => {
    const baseProfile = sanitizeCreatorProfilePayload({
      instagramHandle: '@@hearthandcrumb.clara',
      niche: LONG_CUSTOM_NICHE,
      customNiches: [LONG_CUSTOM_NICHE],
      niches: [LONG_CUSTOM_NICHE],
      brandVoices: ['Warm & Story-Driven', 'Calm & Authoritative'],
      weeklyCadence: '5 posts / week',
      brandVoiceStyle: {
        toneAttributes: ['Warm & Story-Driven', 'Calm & Authoritative'],
        speakingCadence: 'Calm & Measured (10–14 words/line)',
        targetAudience: 'Home bakers with tiny ovens and busy weeknights',
        coreOffer: 'Sourdough Crumb Troubleshooting Field Guide',
        avoidRules: ['hustle'],
      },
      analyzedLinks: [
        { url: 'https://www.youtube.com/@hearthandcrumb', kind: 'youtube', status: 'pending' },
      ],
    });

    const initialCollection = hydrateProfileCollection(null);
    const hydrated = hydrateCreatorDnaFromOnboarding({
      onboardingProfile: baseProfile,
      existingCollection: initialCollection,
      nowIso: '2026-12-14T12:00:00.000Z',
    });

    // CreatorProfile hydrated cleanly
    assert.equal(hydrated.creatorProfile.instagramHandle, '@hearthandcrumb.clara');
    assert.equal(hydrated.creatorProfile.niche, LONG_CUSTOM_NICHE);
    assert.equal(hydrated.creatorProfile.brandIdentity?.brandName, 'hearthandcrumb.clara');
    assert.equal(
      hydrated.creatorProfile.brandIdentity?.targetAudience,
      'Home bakers with tiny ovens and busy weeknights'
    );
    assert.equal(
      hydrated.creatorProfile.brandIdentity?.coreOffers,
      'Sourdough Crumb Troubleshooting Field Guide'
    );

    // CreatorProfileRecord hydrated across ALL Creator DNA sections
    assert.equal(hydrated.profileRecord.instagramHandle, '@hearthandcrumb.clara');
    assert.equal(hydrated.profileRecord.niche, LONG_CUSTOM_NICHE);
    assert.equal(hydrated.profileRecord.name, 'hearthandcrumb.clara');
    assert.notEqual(hydrated.profileRecord.brandIdentity.brandName, 'Creator Studio');
    assert.equal(
      hydrated.profileRecord.personalization.visualKit.watermarkHandle,
      '@hearthandcrumb.clara'
    );
    assert.equal(hydrated.profileRecord.personalization.channelsRhythm.weeklyPostingGoal, 5);
    assert.ok(
      hydrated.profileRecord.personalization.channelsRhythm.activePlatforms.includes('yt_shorts')
    );
    assert.equal(hydrated.profileRecord.personalization.gearFormat.speakingPaceWpm, 125);
    assert.ok(
      hydrated.profileRecord.personalization.identityVoice.tabooWords.includes('hustle')
    );

    // Background Radar merge MUST NOT overwrite manual handle, brandName, or niche
    const merged = mergeRadarAnalysisSafely({
      currentProfile: hydrated.creatorProfile,
      currentCollection: hydrated.collection,
      analyzed: {
        niche_label: 'Generic Food Content',
        niche_key: 'artisan-sourdough',
        voice_summary: 'Warm culinary storytelling',
        interest_tags: ['sourdough', 'baking', 'fermentation'],
      },
      nowIso: '2026-12-14T12:00:05.000Z',
    });

    assert.equal(merged.creatorProfile.instagramHandle, '@hearthandcrumb.clara');
    assert.equal(merged.creatorProfile.niche, LONG_CUSTOM_NICHE);
    assert.equal(merged.creatorProfile.radarProfile?.nicheLabel, LONG_CUSTOM_NICHE);
    assert.equal(merged.creatorProfile.radarProfile?.nicheKey, 'artisan-sourdough');
    assert.deepEqual(merged.creatorProfile.radarProfile?.interestTags, [
      'sourdough',
      'baking',
      'fermentation',
    ]);
    const activeRec = merged.collection?.profiles.find(
      (p) => p.id === merged.collection?.activeProfileId
    );
    assert.equal(activeRec?.niche, LONG_CUSTOM_NICHE);
    assert.equal(activeRec?.instagramHandle, '@hearthandcrumb.clara');
    assert.equal(activeRec?.brandIdentity.brandName, 'hearthandcrumb.clara');
  });

  it('parses weekly cadence and speaking pace helpers accurately', () => {
    assert.equal(parseWeeklyPostingGoal('2–3 posts / week'), 3);
    assert.equal(parseWeeklyPostingGoal('5 posts / week'), 5);
    assert.equal(parseWeeklyPostingGoal('Daily (7 posts / week)'), 7);
    assert.equal(inferSpeakingPaceFromCadence('Punchy & Rapid (8–12 words/line)'), 175);
    assert.equal(inferSpeakingPaceFromCadence('Warm & Story-Driven'), 125);
    assert.equal(inferSpeakingPaceFromCadence('Clear Visual Explainer'), 150);
  });
});

describe('Pass 2: Signup / Auth Error UX (HTTP 429 & HTTP 400)', () => {
  it('maps over_email_send_rate_limit / 429 cleanly with rate-limit flag', () => {
    const rateLimitErr = {
      status: 429,
      code: 'over_email_send_rate_limit',
      message: 'email rate limit exceeded',
    };
    assert.equal(isAuthRateLimitError(rateLimitErr), true);
    const msg = formatSupabaseAuthErrorMessage(rateLimitErr, 'email');
    assert.match(msg, /wait a few minutes/i);
    assert.match(msg, /sign in/i);
  });

  it('maps email_address_invalid / 400 cleanly with real-email guidance', () => {
    const invalidEmailErr = {
      status: 400,
      code: 'email_address_invalid',
      message: 'Email address "test@example.com" is invalid',
    };
    assert.equal(isAuthRateLimitError(invalidEmailErr), false);
    const msg = formatSupabaseAuthErrorMessage(invalidEmailErr, 'email');
    assert.match(msg, /valid, real email address/i);
    assert.match(msg, /example\.com/i);
  });
});
