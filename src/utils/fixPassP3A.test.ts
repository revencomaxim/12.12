import test from 'node:test';
import assert from 'node:assert/strict';

import type { InstagramPulsePost } from './instagramPulseUtils.ts';
import {
  getPulsePostDisplayTitle,
  isStalePulseTimeoutWarning,
} from './pulseAnalytics.ts';
import {
  getCompactAdaptLabel,
  getVideoRadarGridClass,
} from './videoRadarStateUtils.ts';

function makePulsePost(overrides: Partial<InstagramPulsePost> = {}): InstagramPulsePost {
  return {
    id: 'post-1',
    shortcode: 'Dg2SmT_IdV4',
    url: 'https://www.instagram.com/reel/Dg2SmT_IdV4/',
    permalink: 'https://www.instagram.com/reel/Dg2SmT_IdV4/',
    title: '',
    caption: '',
    thumbnailUrl: 'https://cdn.example.com/thumb.jpg',
    isVideo: true,
    viewCount: 14200,
    likeCount: 696,
    commentCount: 17,
    viewDelta: 0,
    likeDelta: 0,
    commentDelta: 0,
    durationLabel: '0:20',
    takenAt: 1760227200, // Oct 12, 2025 UTC
    timestamp: '2025-10-12T00:00:00.000Z',
    publishedLabel: 'Oct 12, 2025',
    videoUrl: '',
    isPastWeek: false,
    ...overrides,
  };
}

test('P3-A §1: getPulsePostDisplayTitle rejects raw shortcode titles and falls back cleanly', () => {
  const withCaption = makePulsePost({
    title: 'Reel Dg2SmT_IdV4',
    caption: '#cinematography\nHow I shape key light in 20 seconds.\nMore behind the scenes below.',
  });
  assert.equal(getPulsePostDisplayTitle(withCaption), 'How I shape key light in 20 seconds.');

  const withHashtagStripped = makePulsePost({
    title: 'Dg2SmT_IdV4',
    caption: 'Day 4: Tungsten lamp test #filmmaking #reels',
  });
  assert.equal(getPulsePostDisplayTitle(withHashtagStripped), 'Day 4: Tungsten lamp test');

  const noCaptionDateFallback = makePulsePost({
    title: 'Reel Dg2SmT_IdV4',
    caption: '#fyp #reels',
    takenAt: 1760227200,
  });
  const dateHeading = getPulsePostDisplayTitle(noCaptionDateFallback);
  assert.ok(!dateHeading.includes('Dg2SmT_IdV4'));
  assert.match(dateHeading, /^Instagram Reel · /);

  const realTitlePreserved = makePulsePost({
    title: 'Reel editing pacing breakdown',
    caption: 'Something else',
  });
  assert.equal(getPulsePostDisplayTitle(realTitlePreserved), 'Reel editing pacing breakdown');
});

test('P3-A §1: isStalePulseTimeoutWarning identifies Bright Data timeouts only when cached Reels exist', () => {
  assert.equal(
    isStalePulseTimeoutWarning(
      'Bright Data snapshot s_abc123 did not finish within 240s',
      5
    ),
    true
  );
  assert.equal(
    isStalePulseTimeoutWarning(
      'Bright Data snapshot s_abc123 did not finish within 240s',
      0
    ),
    false
  );
  assert.equal(isStalePulseTimeoutWarning('Invalid handle', 5), false);
  assert.equal(isStalePulseTimeoutWarning(null, 5), false);
});

test('P3-A §2: VideoRadar grid collapses gracefully when AI Agent drawer is open and footer labels stay concise', () => {
  const closedGrid = getVideoRadarGridClass(false);
  const openGrid = getVideoRadarGridClass(true);

  assert.match(closedGrid, /lg:grid-cols-3/);
  assert.match(closedGrid, /min-\[1360px\]:grid-cols-4/);
  assert.match(openGrid, /lg:grid-cols-2/);
  assert.match(openGrid, /min-\[1360px\]:grid-cols-3/);

  assert.equal(getCompactAdaptLabel('Adapt in Studio'), 'Adapt');
  assert.equal(getCompactAdaptLabel('Build in Studio'), 'Build');
  assert.equal(getCompactAdaptLabel('Open'), 'Open');
});
