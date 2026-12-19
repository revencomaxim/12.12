import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CREATOR_DNA_QUICK_PRESETS,
  applyCreatorDnaPreset,
  buildChannelPulseActionBlueprint,
  buildCreatorDnaBriefText,
  computeCreatorDnaReadiness,
} from './creatorDnaPulseModel';
import { DEFAULT_CREATOR_PERSONALIZATION, type CreatorProfileRecord } from '../types/creatorPersonalization';
import { computePulseSignals } from './pulseAnalytics';
import type { InstagramPulsePost } from './instagramPulseUtils';

function makeBlankProfile(overrides?: Partial<CreatorProfileRecord>): CreatorProfileRecord {
  return {
    id: 'profile-1',
    name: 'My Channel',
    instagramHandle: '',
    niche: '',
    brandIdentity: {
      brandName: 'My Channel',
      positioning: '',
      visualVibe: '',
      targetAudience: '',
      coreOffers: '',
      toneOfVoice: '',
    },
    personalHelperName: 'Director',
    voiceDna: null,
    creatorMemory: null,
    radarProfile: null,
    personalization: structuredClone(DEFAULT_CREATOR_PERSONALIZATION),
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

test('computeCreatorDnaReadiness scores blank profile low and identifies exact missing tabs', () => {
  const blank = makeBlankProfile();
  const report = computeCreatorDnaReadiness(blank);

  assert.equal(report.totalCount, 8);
  assert.equal(report.completedCount, 1); // channelsRhythm defaults have platforms + weekly goal + days
  assert.equal(report.score, 13);
  assert.equal(report.statusLabel, 'Needs Setup');
  assert.equal(report.missingChecks.length, 7);
  assert.equal(report.missingChecks[0].id, 'brand-niche');
  assert.equal(report.missingChecks[0].tab, 'identity-voice');
});

test('applyCreatorDnaPreset fill-missing preserves existing handle/brand/positioning and raises readiness', () => {
  const starter = makeBlankProfile({
    name: 'Studio Max',
    instagramHandle: '@studiomax',
    brandIdentity: {
      brandName: 'Studio Max',
      positioning: 'Custom positioning stays intact.',
      visualVibe: '',
      targetAudience: '',
      coreOffers: '',
      toneOfVoice: '',
    },
  });

  const before = computeCreatorDnaReadiness(starter);
  const applied = applyCreatorDnaPreset(starter, 'authority-educator', 'fill-missing', '2026-12-19T12:00:00.000Z');
  const after = computeCreatorDnaReadiness(applied);

  assert.equal(applied.name, 'Studio Max');
  assert.equal(applied.instagramHandle, '@studiomax');
  assert.equal(applied.brandIdentity.positioning, 'Custom positioning stays intact.');
  assert.ok(applied.niche.length > 0);
  assert.ok(applied.personalization.identityVoice.savedCtas.length >= 2);
  assert.ok(applied.personalization.identityVoice.tabooWords.length >= 3);
  assert.equal(after.score, 100);
  assert.equal(after.statusLabel, 'Studio-Ready');
  assert.ok(after.score > before.score);
});

test('applyCreatorDnaPreset replace mode switches archetype defaults while preserving handle and name', () => {
  const existing = applyCreatorDnaPreset(
    makeBlankProfile({ name: 'Cinema Lab', instagramHandle: '@cinemalab' }),
    'authority-educator',
    'fill-missing'
  );

  const switched = applyCreatorDnaPreset(existing, 'visual-storyteller', 'replace');
  assert.equal(switched.name, 'Cinema Lab');
  assert.equal(switched.instagramHandle, '@cinemalab');
  assert.equal(switched.personalization.gearFormat.primaryFormat, 'cinematic_visual');
  assert.equal(switched.personalization.gearFormat.defaultRuntimeSec, 30);
  assert.equal(switched.niche, 'Filmmaking & Visual Storytelling');
  assert.equal(CREATOR_DNA_QUICK_PRESETS.length, 4);
});

test('buildCreatorDnaBriefText formats a complete publish-ready voice brief', () => {
  const base = makeBlankProfile({
    name: 'Max Studio',
    instagramHandle: '@maxstudio',
    brandIdentity: {
      brandName: 'Max Studio',
      positioning: '',
      visualVibe: '',
      targetAudience: '',
      coreOffers: '',
      toneOfVoice: '',
    },
  });
  const ready = applyCreatorDnaPreset(base, 'founder-growth', 'replace');
  const brief = buildCreatorDnaBriefText(ready);

  assert.match(brief, /CREATOR DNA BRIEF — Max Studio/);
  assert.match(brief, /Handle: @maxstudio/);
  assert.match(brief, /Default CTA:/);
  assert.match(brief, /Avoid \/ Taboo Words:/);
  assert.match(brief, /Weekly Cadence: 5x\/wk/);
});

test('buildChannelPulseActionBlueprint handles empty snapshots cleanly', () => {
  const emptyAnalytics = computePulseSignals([]);
  const blueprint = buildChannelPulseActionBlueprint(emptyAnalytics, '@maxstudio', null);

  assert.equal(blueprint.isReady, false);
  assert.match(blueprint.headline, /@maxstudio/);
  assert.equal(blueprint.actionSteps.length, 3);
  assert.match(blueprint.copyableBriefText, /CHANNEL PULSE BRIEF — @maxstudio/);
});

test('buildChannelPulseActionBlueprint synthesizes winner outlier and signals into actionable brief', () => {
  const posts: InstagramPulsePost[] = [
    {
      shortcode: 'WIN1',
      url: 'https://instagram.com/reel/WIN1/',
      permalink: 'https://instagram.com/reel/WIN1/',
      title: 'Why 90% of desk setups kill your depth',
      caption: 'Why 90% of desk setups kill your depth — fix lighting in 10 seconds',
      likeCount: 2400,
      commentCount: 180,
      viewCount: 58000,
      viewDelta: 0,
      likeDelta: 0,
      commentDelta: 0,
      isVideo: true,
      durationLabel: '0:32',
      takenAt: 1765000000,
      publishedLabel: '2d ago',
      isPastWeek: true,
      thumbnailUrl: '',
      videoUrl: '',
    },
    {
      shortcode: 'MID2',
      url: 'https://instagram.com/reel/MID2/',
      permalink: 'https://instagram.com/reel/MID2/',
      title: 'Quick camera update',
      caption: 'Quick camera update',
      likeCount: 410,
      commentCount: 22,
      viewCount: 14000,
      viewDelta: 0,
      likeDelta: 0,
      commentDelta: 0,
      isVideo: true,
      durationLabel: '1:04',
      takenAt: 1764800000,
      publishedLabel: '4d ago',
      isPastWeek: true,
      thumbnailUrl: '',
      videoUrl: '',
    },
    {
      shortcode: 'MID3',
      url: 'https://instagram.com/reel/MID3/',
      permalink: 'https://instagram.com/reel/MID3/',
      title: 'Behind the scenes studio day',
      caption: 'Behind the scenes studio day',
      likeCount: 380,
      commentCount: 19,
      viewCount: 12000,
      viewDelta: 0,
      likeDelta: 0,
      commentDelta: 0,
      isVideo: true,
      durationLabel: '0:58',
      takenAt: 1764600000,
      publishedLabel: '6d ago',
      isPastWeek: true,
      thumbnailUrl: '',
      videoUrl: '',
    },
  ];

  const analytics = computePulseSignals(posts);
  const blueprint = buildChannelPulseActionBlueprint(analytics, 'maxstudio', {
    executiveSummary: 'Short lighting breakdowns outperform general vlogs.',
    weeklyPatterns: ['Open with a visual before/after frame in the first 2 seconds.'],
    boardSuggestions: [],
    reminders: [],
  });

  assert.equal(blueprint.isReady, true);
  assert.match(blueprint.headline, /median/);
  assert.match(blueprint.hookDirective, /first 2 seconds/i);
  assert.equal(blueprint.actionSteps.length, 3);
  assert.match(blueprint.copyableBriefText, /NEXT-VIDEO BLUEPRINT — @maxstudio/);
  assert.match(blueprint.copyableBriefText, /EXECUTION CHECKLIST:/);
});
