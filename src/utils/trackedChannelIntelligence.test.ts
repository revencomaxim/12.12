import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildTrackedHandleSet,
  computeCrossChannelSuggestions,
  computeTrackedChannelAudit,
  isCreatorTracked,
  normalizeInstagramHandle,
  type TrackedIntelligenceReel,
} from './trackedChannelIntelligence.ts';

test('normalizeInstagramHandle handles @prefix, uppercase, URLs, whitespace, and rejects invalid segments', () => {
  assert.equal(normalizeInstagramHandle('@Jun_Yuh'), 'jun_yuh');
  assert.equal(normalizeInstagramHandle('  jun_yuh  '), 'jun_yuh');
  assert.equal(normalizeInstagramHandle('https://www.instagram.com/Jun_Yuh/'), 'jun_yuh');
  assert.equal(normalizeInstagramHandle('instagram.com/Kallaway?igsh=abc'), 'kallaway');
  assert.equal(normalizeInstagramHandle('@@Revenco.Film'), 'revenco.film');
  assert.equal(normalizeInstagramHandle('unknown'), '');
  assert.equal(normalizeInstagramHandle('https://instagram.com/reel/ABC123/'), '');
  assert.equal(normalizeInstagramHandle(null), '');
});

test('buildTrackedHandleSet + isCreatorTracked reliably match mixed casing & @prefix on VideoRadar cards', () => {
  const trackedSet = buildTrackedHandleSet([
    '@Jun_Yuh',
    '  https://instagram.com/Kallaway/ ',
    { handle: 'Revenco.Film', is_tracked: true },
    { handle: 'untracked_guy', is_tracked: false },
  ]);

  assert.equal(isCreatorTracked('jun_yuh', trackedSet), true);
  assert.equal(isCreatorTracked('@JUN_YUH', trackedSet), true);
  assert.equal(isCreatorTracked('kallaway', trackedSet), true);
  assert.equal(isCreatorTracked('@revenco.film', trackedSet), true);
  assert.equal(isCreatorTracked('untracked_guy', trackedSet), false);
  assert.equal(isCreatorTracked('someone_else', trackedSet), false);
});

test('computeTrackedChannelAudit calculates median, breakout ratio, winning format, sweet-spot duration, and recurring hooks', () => {
  const reels: TrackedIntelligenceReel[] = [
    {
      shortcode: 'R1',
      creator_handle: '@Jun_Yuh',
      caption: 'Stop doing random drills — Day 1 vs Day 30 transformation proof',
      views: 420_000,
      outlier_score: 4.2,
      duration_seconds: 32,
      format_tag: 'Talking Head',
    },
    {
      shortcode: 'R2',
      creator_handle: 'jun_yuh',
      caption: '3 mistakes ruining your focus every morning',
      views: 280_000,
      outlier_score: 2.8,
      duration_seconds: 28,
      format_tag: 'Talking Head',
    },
    {
      shortcode: 'R3',
      creator_handle: 'jun_yuh',
      caption: 'Behind the scenes studio clip',
      views: 100_000,
      outlier_score: 1.0,
      duration_seconds: 55,
      format_tag: 'Visual Storytelling',
    },
    {
      shortcode: 'OTHER1',
      creator_handle: 'other_creator',
      caption: 'Unrelated creator reel should be ignored',
      views: 9_000_000,
      outlier_score: 9.9,
      duration_seconds: 12,
      format_tag: 'Dialogue Skit',
    },
  ];

  const audit = computeTrackedChannelAudit('@Jun_Yuh', reels);
  assert.equal(audit.handle, 'jun_yuh');
  assert.equal(audit.reelCount, 3);
  assert.equal(audit.medianViews, 280_000);
  assert.equal(audit.avgViews, Math.round((420_000 + 280_000 + 100_000) / 3));
  assert.equal(audit.outlierCount, 2);
  assert.equal(audit.breakoutRatioPct, 67);
  assert.equal(audit.maxOutlierMultiplier, 4.2);
  assert.equal(audit.winningFormat, 'Talking Head');
  assert.equal(audit.sweetSpotDuration, '25–40s');
  assert.ok(audit.recurringHooks.includes('Contrarian / Myth-Buster'));
  assert.equal(audit.topBreakoutReels[0].reel.shortcode, 'R1');
});

test('computeTrackedChannelAudit handles 0-reel channels cleanly without NaN', () => {
  const emptyAudit = computeTrackedChannelAudit('@brand_new_creator', []);
  assert.equal(emptyAudit.handle, 'brand_new_creator');
  assert.equal(emptyAudit.reelCount, 0);
  assert.equal(emptyAudit.medianViews, 0);
  assert.equal(emptyAudit.avgViews, 0);
  assert.equal(emptyAudit.maxOutlierMultiplier, 0);
  assert.equal(emptyAudit.breakoutRatioPct, 0);
  assert.equal(emptyAudit.winningFormat, null);
  assert.equal(emptyAudit.sweetSpotDuration, null);
  assert.deepEqual(emptyAudit.recurringHooks, []);
  assert.deepEqual(emptyAudit.topBreakoutReels, []);
});

test('computeCrossChannelSuggestions surfaces concrete plays and spots gaps vs user Channel Pulse', () => {
  const reels: TrackedIntelligenceReel[] = [
    {
      shortcode: 'A1',
      creator_handle: '@Jun_Yuh',
      caption: 'Stop wasting 4 hours editing — do this myth-buster fix instead',
      views: 500_000,
      outlier_score: 3.8,
      duration_seconds: 30,
      format_tag: 'Talking Head',
    },
    {
      shortcode: 'B1',
      creator_handle: 'kallaway',
      caption: 'Never post a video without checking this 1 framing rule',
      views: 640_000,
      outlier_score: 3.6,
      duration_seconds: 35,
      format_tag: 'Talking Head',
    },
    {
      shortcode: 'C1',
      creator_handle: 'kallaway',
      caption: 'Day 1 vs Day 100 camera lighting transformation',
      views: 310_000,
      outlier_score: 2.5,
      duration_seconds: 22,
      format_tag: 'Before & After',
    },
  ];

  // User's recent Pulse already has Before vs After, but has NOT tested Contrarian / Myth-Buster
  const userPulse = [
    { caption: 'Day 1 vs Day 30 studio lighting setup before and after', views: 25_000 },
  ];

  const suggestions = computeCrossChannelSuggestions(['@Jun_Yuh', 'Kallaway'], reels, userPulse);
  assert.ok(suggestions.length >= 2);
  assert.equal(suggestions[0].patternTag, 'Contrarian / Myth-Buster');
  assert.equal(suggestions[0].isPulseGap, true);
  assert.match(suggestions[0].reason, /haven't tested this angle/i);
  assert.equal(suggestions[0].exampleReel.shortcode, 'A1');
  assert.equal(suggestions[0].creatorHandles.length, 2);
});
