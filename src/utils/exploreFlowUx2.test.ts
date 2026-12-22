import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDay1IdeaExampleChips,
  computeFirstReelProgress,
  dismissFirstReelProgress,
  dismissFirstRemixBeacon,
  FIRST_REEL_PROGRESS_DISMISSED_KEY,
  FIRST_REMIX_BEACON_DISMISSED_KEY,
  FIRST_SHOTLIST_VIEWED_KEY,
  hasViewedFirstShotList,
  isFirstReelProgressDismissed,
  isFirstRemixBeaconDismissed,
  markFirstShotListViewed,
  type StorageLike,
} from './onboardingActivation.ts';
import {
  applyExplorePreset,
  matchIdeaToViralFormats,
} from './exploreFormatMatcher.ts';
import type { GlobalReelItem } from '../types/reelsFeed.ts';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    removeItem(key: string) {
      map.delete(key);
    },
  };
}

function makeReel(overrides: Partial<GlobalReelItem> & { shortcode: string }): GlobalReelItem {
  return {
    permalink: `https://www.instagram.com/reel/${overrides.shortcode}/`,
    creator_handle: overrides.creator_handle || 'creator_test',
    title: overrides.title || 'Default viral hook',
    caption: overrides.caption || 'Viral breakdown caption',
    views: overrides.views ?? 100_000,
    likes: overrides.likes ?? 5_000,
    comments: overrides.comments ?? 180,
    outlier_score: overrides.outlier_score ?? 3.0,
    engagement_rate: overrides.engagement_rate ?? 5.0,
    duration_sec: overrides.duration_sec ?? 34,
    video_format: overrides.video_format ?? 'talking_head',
    niche_tags: overrides.niche_tags ?? ['storytelling'],
    ...overrides,
  } as GlobalReelItem;
}

test('computeFirstReelProgress starts at 1 of 4 done post-DNA, increments cleanly through 4/4, and hides on complete or dismiss', () => {
  const step1 = computeFirstReelProgress({
    onboardingCompleted: true,
    savedScriptsCount: 0,
    hasShotList: false,
    hasTrackedReel: false,
    dismissed: false,
  });
  assert.equal(step1.visible, true);
  assert.equal(step1.completedCount, 1);
  assert.equal(step1.totalCount, 4);
  assert.equal(step1.summaryLabel, 'First Reel: 1 of 4 done');
  assert.equal(step1.steps[0].completed, true);
  assert.equal(step1.steps[1].completed, false);

  const step2 = computeFirstReelProgress({
    onboardingCompleted: true,
    savedScriptsCount: 1,
    hasShotList: false,
    hasTrackedReel: false,
    dismissed: false,
  });
  assert.equal(step2.visible, true);
  assert.equal(step2.completedCount, 2);
  assert.equal(step2.summaryLabel, 'First Reel: 2 of 4 done');

  const step3 = computeFirstReelProgress({
    onboardingCompleted: true,
    savedScriptsCount: 1,
    hasShotList: true,
    hasTrackedReel: false,
    dismissed: false,
  });
  assert.equal(step3.visible, true);
  assert.equal(step3.completedCount, 3);
  assert.equal(step3.summaryLabel, 'First Reel: 3 of 4 done');

  const step4 = computeFirstReelProgress({
    onboardingCompleted: true,
    savedScriptsCount: 2,
    hasShotList: true,
    hasTrackedReel: true,
    dismissed: false,
  });
  assert.equal(step4.completedCount, 4);
  assert.equal(step4.visible, false, 'Must auto-hide once all 4 steps are done');

  const dismissedState = computeFirstReelProgress({
    onboardingCompleted: true,
    savedScriptsCount: 0,
    hasShotList: false,
    hasTrackedReel: false,
    dismissed: true,
  });
  assert.equal(dismissedState.visible, false, 'Must hide permanently when dismissed');
});

test('UX-2 storage flags persist Shot List view, progress dismissal, and first remix beacon dismissal', () => {
  const storage = createMemoryStorage();
  assert.equal(hasViewedFirstShotList(storage), false);
  assert.equal(isFirstReelProgressDismissed(storage), false);
  assert.equal(isFirstRemixBeaconDismissed(storage), false);

  markFirstShotListViewed(storage);
  dismissFirstReelProgress(storage);
  dismissFirstRemixBeacon(storage);

  assert.equal(storage.getItem(FIRST_SHOTLIST_VIEWED_KEY), '1');
  assert.equal(storage.getItem(FIRST_REEL_PROGRESS_DISMISSED_KEY), '1');
  assert.equal(storage.getItem(FIRST_REMIX_BEACON_DISMISSED_KEY), '1');
  assert.equal(hasViewedFirstShotList(storage), true);
  assert.equal(isFirstReelProgressDismissed(storage), true);
  assert.equal(isFirstRemixBeaconDismissed(storage), true);

  const chips = buildDay1IdeaExampleChips('Creator Education');
  assert.equal(chips.length, 2);
  assert.ok(chips[0].includes('Creator Education'));
});

test('applyExplorePreset orders Best Outliers by outlier_score and Quick Wins by short high-engagement reels', () => {
  const reels = [
    makeReel({ shortcode: 'LONG_LOW', outlier_score: 2.1, duration_sec: 85, engagement_rate: 2.0 }),
    makeReel({ shortcode: 'MEGA_OUTLIER', outlier_score: 6.4, duration_sec: 58, engagement_rate: 4.5 }),
    makeReel({ shortcode: 'QUICK_GEM', outlier_score: 3.8, duration_sec: 24, engagement_rate: 9.2 }),
  ];

  const outliers = applyExplorePreset(reels, 'best_outliers');
  assert.equal(outliers[0].shortcode, 'MEGA_OUTLIER');

  const quickWins = applyExplorePreset(reels, 'quick_wins');
  assert.equal(quickWins[0].shortcode, 'QUICK_GEM');
});

test('matchIdeaToViralFormats returns 3 distinct structured options from loaded reels and falls back cleanly when empty', () => {
  const reels = [
    makeReel({
      shortcode: 'R1',
      creator_handle: 'alice',
      video_format: 'talking_head',
      title: 'Why hooks fail in 2 seconds',
      outlier_score: 5.2,
      views: 420_000,
    }),
    makeReel({
      shortcode: 'R2',
      creator_handle: 'bob',
      video_format: 'storytelling_minidoc',
      title: 'How I rebuilt my editing workflow',
      outlier_score: 4.1,
      views: 210_000,
    }),
    makeReel({
      shortcode: 'R3',
      creator_handle: 'carol',
      video_format: 'tutorial_breakdown',
      title: '3 lighting fixes for iPhone reels',
      outlier_score: 3.7,
      views: 180_000,
    }),
  ];

  const matched = matchIdeaToViralFormats('Why my editing hooks lose viewers', reels);
  assert.equal(matched.length, 3);
  assert.equal(new Set(matched.map((m) => m.id)).size, 3);
  assert.equal(new Set(matched.map((m) => m.title)).size, 3);
  assert.ok(matched.every((m) => m.sourceReel !== null));
  assert.ok(matched[0].outlierMultiplierLabel?.includes('x outlier'));

  // Empty feed fallback
  const fallback = matchIdeaToViralFormats('My solo founder launch mistake', []);
  assert.equal(fallback.length, 3);
  assert.deepEqual(
    fallback.map((m) => m.title),
    ['Contrarian Myth-Buster', '3-Beat Story Arc', 'POV Mistake Reveal']
  );
  assert.ok(fallback.every((m) => m.sourceReel === null));
});
