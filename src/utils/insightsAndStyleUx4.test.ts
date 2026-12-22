import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMakeAnotherSeed,
  buildStyleSummaryCards,
  computeInsightsHeroTakeaway,
} from './insightsAndStyleUx4.ts';
import type { InstagramPulsePost } from './instagramPulseUtils.ts';

function makePulsePost(overrides: Partial<InstagramPulsePost> = {}): InstagramPulsePost {
  const code = overrides.shortcode || 'UX4_POST_1';
  return {
    shortcode: code,
    url: `https://www.instagram.com/reel/${code}/`,
    permalink: `https://www.instagram.com/reel/${code}/`,
    isVideo: true,
    title: 'Stop Editing Before Fixing Your Hook',
    caption: 'Stop editing before fixing your first 2 seconds.\nHere is the exact hook test I run.',
    viewCount: 12000,
    likeCount: 640,
    commentCount: 38,
    viewDelta: 0,
    likeDelta: 0,
    commentDelta: 0,
    durationLabel: '0:34',
    takenAt: Math.floor(Date.now() / 1000) - 86400,
    publishedLabel: '1d ago',
    isPastWeek: true,
    thumbnailUrl: 'https://example.com/thumb.jpg',
    videoUrl: '',
    ...overrides,
  };
}

test('computeInsightsHeroTakeaway returns honest Day-1 empty state when no Reels are synced', () => {
  const res = computeInsightsHeroTakeaway([]);
  assert.equal(res.hasData, false);
  assert.equal(res.topReel, null);
  assert.equal(res.baselineAvgViews, null);
  assert.equal(res.styleUpdatedCue, null);
  assert.equal(res.reelsWithBaseline.length, 0);
  assert.match(res.headline, /Connect Instagram/i);
});

test('computeInsightsHeroTakeaway computes baseline average, outlier multiplier, Above/Below Avg badges, and Style cue', () => {
  const posts: InstagramPulsePost[] = [
    makePulsePost({ shortcode: 'WIN_1', title: 'Lighting Fix That Tripled Retention', viewCount: 42000, likeCount: 2800 }),
    makePulsePost({ shortcode: 'AVG_2', title: 'Daily Workflow Breakdown', viewCount: 15000, likeCount: 700 }),
    makePulsePost({ shortcode: 'LOW_3', title: 'Quick Gear Update', viewCount: 9000, likeCount: 310 }),
  ];

  const res = computeInsightsHeroTakeaway(posts);
  assert.equal(res.hasData, true);
  assert.equal(res.baselineAvgViews, 22000);
  assert.equal(res.topReel?.shortcode, 'WIN_1');
  assert.equal(res.multiplier, 1.9);
  assert.equal(res.multiplierLabel, '1.9× baseline');
  assert.equal(res.styleUpdatedCue, 'Style updated from your top Reel ✓');
  assert.match(res.headline, /1\.9× your baseline views/);

  const winCmp = res.reelsWithBaseline.find((r) => r.post.shortcode === 'WIN_1');
  const lowCmp = res.reelsWithBaseline.find((r) => r.post.shortcode === 'LOW_3');
  assert.equal(winCmp?.status, 'above');
  assert.match(winCmp?.badgeLabel || '', /Above Avg/);
  assert.equal(lowCmp?.status, 'below');
  assert.match(lowCmp?.badgeLabel || '', /Below Avg/);
});

test('buildStyleSummaryCards outputs 3 plain-English cards grounded in real profile & synced Reels', () => {
  const syncedReels = [
    makePulsePost({ shortcode: 'TOP_A', title: 'Why 90% of Hooks Fail', viewCount: 54000 }),
    makePulsePost({ shortcode: 'BASE_B', title: 'Camera Angle Test', viewCount: 18000 }),
  ];

  const result = buildStyleSummaryCards({
    creatorProfile: {
      niche: 'Creator Filmmaking',
      instagramHandle: '@maxim_film',
      brandIdentity: {
        brandName: 'Maxim Film',
        positioning: 'Zero-fluff creator systems',
        visualVibe: 'Dark cinema',
        targetAudience: 'Solo YouTubers & Reel creators',
        coreOffers: 'Creator Studio',
        toneOfVoice: 'Direct, honest, anti-hype',
      },
    },
    profileRecord: {
      niche: 'Creator Filmmaking',
      instagramHandle: '@maxim_film',
      personalization: {
        identityVoice: {
          toneSummary: 'Direct, honest, anti-hype',
          contentOutputLanguage: 'English',
          tabooWords: ['game-changer', 'unlock'],
          savedCtas: [],
        } as never,
        gearFormat: {
          speakingPaceWpm: 150,
        } as never,
      } as never,
    },
    syncedReels,
    savedScriptsCount: 4,
  });

  assert.equal(result.cards.length, 3);
  assert.equal(result.cards[0].title, 'My Niche');
  assert.equal(result.cards[0].headline, 'Creator Filmmaking');
  assert.equal(result.cards[1].title, 'My Voice');
  assert.match(result.cards[1].headline, /Direct, honest/);
  assert.equal(result.cards[2].title, 'What Works For Me');
  assert.equal(result.styleUpdatedCue, 'Style updated from your top Reel ✓');
  assert.ok(result.cards[2].details.some((d) => d.includes('Why 90% of Hooks Fail')));
});

test('buildMakeAnotherSeed creates a pre-filled brief seed and GlobalReelItem for closed-loop adaptation', () => {
  const winner = makePulsePost({
    shortcode: 'WIN_99',
    title: '3 Lighting Mistakes Killing Your Reels',
    attachedHookSummary: 'Turn off your overhead light before you hit record.',
    viewCount: 68000,
  });

  const seed = buildMakeAnotherSeed(winner, '@revenco_qa', 2.8);
  assert.equal(seed.reel.shortcode, 'WIN_99');
  assert.equal(seed.reel.creator_handle, 'revenco_qa');
  assert.equal(seed.initialBrief.answers.subject, '3 Lighting Mistakes Killing Your Reels');
  assert.match(seed.initialBrief.answers.hook_angle, /2\.8× winning Reel/);
  assert.equal(
    seed.initialBrief.mustIncludeLine,
    'Turn off your overhead light before you hit record.'
  );
});
