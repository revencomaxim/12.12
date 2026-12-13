import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  INLINE_PLAY_AUTOPAUSE_GRACE_MS,
  shouldAutoPausePlayingCard,
} from './videoRadarStateUtils.ts';
import {
  buildPersonalHelperBrief,
  stripMarkdownForPreview,
} from './personalHelperBrief.ts';
import {
  normalizeBrandIdentity,
  sanitizeCreatorPositioning,
} from './brandDnaUtils.ts';
import { buildCreatorNervousSystemContext } from './creatorNervousSystem.ts';
import {
  buildHydratedPulseSnapshotFromCachedPosts,
  createDefaultInstagramPulseState,
  extractInstagramUsername,
  mergeCachedEnrichedMetrics,
  sanitizeInstagramPulseForCloud,
  type InstagramPulsePost,
} from './instagramPulseUtils.ts';
import {
  BUILT_IN_CAROUSEL_STYLE_REFS,
  buildDefaultSlideDesign,
  ensureSlideTextReadability,
  estimateScrimAlphaAtY,
  evaluateLayerReadability,
} from './carouselPhotoUtils.ts';

describe('BUG-C4: Desktop scroll-away auto-pause guard', () => {
  it('respects the 450ms post-play grace period', () => {
    assert.equal(INLINE_PLAY_AUTOPAUSE_GRACE_MS, 450);
    assert.equal(
      shouldAutoPausePlayingCard({
        elapsedSincePlayMs: 300,
        isIntersecting: false,
        intersectionRatio: 0,
        rectHeight: 420,
      }),
      false
    );
  });

  it('ignores zero-height unmeasured rects', () => {
    assert.equal(
      shouldAutoPausePlayingCard({
        elapsedSincePlayMs: 4000,
        isIntersecting: false,
        intersectionRatio: 0,
        rectHeight: 0,
      }),
      false
    );
  });

  it('pauses once card scrolls below 0.15 visibility after grace period', () => {
    assert.equal(
      shouldAutoPausePlayingCard({
        elapsedSincePlayMs: 1000,
        isIntersecting: true,
        intersectionRatio: 0.1,
        rectHeight: 420,
      }),
      true
    );
    assert.equal(
      shouldAutoPausePlayingCard({
        elapsedSincePlayMs: 1000,
        isIntersecting: true,
        intersectionRatio: 0.45,
        rectHeight: 420,
      }),
      false
    );
  });
});

describe('BUG-B1: Strip raw markdown in Personal AI Helper Daily Brief', () => {
  it('strips headings, bold/italic markers, bullets, links, and inline code', () => {
    const raw = '### **Hook Formula**\n* Record `5-min` [Reel](https://example.com) with __clarity__';
    const cleaned = stripMarkdownForPreview(raw);
    assert.equal(cleaned, 'Hook Formula Record 5-min Reel with clarity');
    assert.ok(!/###|\*\*|`/.test(cleaned));
  });

  it('strips markdown in buildPersonalHelperBrief moves and chatBriefContext', () => {
    const brief = buildPersonalHelperBrief({
      helperName: 'Poppy',
      dueReminders: [
        {
          id: 'note-1',
          title: '### **Film 5-Minute Rule**',
          content: '* Use `natural` window light',
          category: 'film-idea',
          status: 'inbox',
          pinned: false,
          remindAt: '2026-05-15T09:00:00.000Z',
          snoozeCount: 0,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      scripts: [],
      carousels: [],
      calendarItems: [],
      hasBrandDna: true,
      now: new Date(2026, 4, 15, 10, 0, 0),
    });
    assert.equal(brief.nextBestMoves[0]?.title, 'Turn "Film 5-Minute Rule" into content');
    assert.ok(!brief.chatBriefContext.includes('###'));
    assert.ok(!brief.chatBriefContext.includes('**'));
  });
});

describe('BUG-I1: Auto-clean legacy @creator placeholder in Creator DNA Positioning', () => {
  it('replaces @creator with real handle and fixes ". get clear results"', () => {
    const cleaned = sanitizeCreatorPositioning(
      '@creator blends Filmmaking (Creator), helping solo creators shoot faster. get clear results through 1-on-1 coaching.',
      { handle: 'revenco.film', brandName: 'Revenco' }
    );
    assert.equal(
      cleaned,
      '@revenco.film blends Filmmaking (Creator), helping solo creators shoot faster get clear results through 1-on-1 coaching.'
    );
    assert.ok(!/@creator/i.test(cleaned));
  });

  it('falls back to "This brand" when no real handle or brand exists', () => {
    const cleaned = sanitizeCreatorPositioning('@creator helps founders grow fast.', {
      handle: '@creator',
      brandName: 'Creator Studio',
    });
    assert.equal(cleaned, 'This brand helps founders grow fast.');
  });

  it('sanitizes explicit obj.positioning in normalizeBrandIdentity and creatorNervousSystem', () => {
    const id = normalizeBrandIdentity(
      { positioning: '@creator teaches solo lighting. get clear results fast.' },
      { instagramHandle: '@revenco.film' }
    );
    assert.ok(!/@creator/i.test(id.positioning));
    assert.ok(id.positioning.startsWith('@revenco.film'));

    const ns = buildCreatorNervousSystemContext(
      {
        instagramHandle: '@revenco.film',
        brandIdentity: {
          brandName: 'Revenco',
          positioning: '@creator builds cinematic reels. get clear results.',
          visualVibe: '',
          targetAudience: '',
          coreOffers: '',
          toneOfVoice: '',
        },
      } as Parameters<typeof buildCreatorNervousSystemContext>[0],
      null,
      null
    );
    assert.ok(!/@creator/i.test(ns.businessSummary));
    assert.ok(!/\.\s+get\s+clear\s+results/i.test(ns.businessSummary));
  });
});

describe('BUG-E2: Auto-hydrate cached Channel Pulse snapshot without live scrapes', () => {
  const samplePosts: InstagramPulsePost[] = [
    {
      shortcode: 'DHvC_k6oX7V',
      url: 'https://www.instagram.com/reel/DHvC_k6oX7V/',
      isVideo: true,
      title: 'Day 23 S-Log3 dynamic range',
      caption: 'Unlock S-Log3 dynamic range',
      viewCount: 14200,
      viewSource: 'brightdata_api',
      enrichmentStatus: 'enriched',
      likeCount: 640,
      commentCount: 42,
      viewDelta: 0,
      likeDelta: 0,
      commentDelta: 0,
      durationLabel: '0:28',
      takenAt: Math.floor(Date.now() / 1000) - 86400,
      publishedLabel: '1d ago',
      isPastWeek: true,
      thumbnailUrl: '/api/board/image-proxy?url=test',
      videoUrl: '',
    },
  ];

  it('extracts valid usernames and rejects placeholder handles', () => {
    assert.equal(extractInstagramUsername('https://www.instagram.com/revenco.film/'), 'revenco.film');
    assert.equal(extractInstagramUsername('@revenco.film'), 'revenco.film');
    assert.equal(extractInstagramUsername('@creator'), '');
    assert.equal(extractInstagramUsername('yourhandle'), '');
  });

  it('hydrates a full snapshot when prev.latestSnapshot is null via mergeCachedEnrichedMetrics', () => {
    const emptyState = createDefaultInstagramPulseState('');
    const hydrated = mergeCachedEnrichedMetrics(emptyState, {}, {
      extraProfilePosts: samplePosts,
      fallbackUsername: 'revenco.film',
    });
    assert.ok(hydrated.latestSnapshot);
    assert.equal(hydrated.latestSnapshot?.username, 'revenco.film');
    assert.equal(hydrated.latestSnapshot?.totalViews, 14200);
    assert.equal(hydrated.latestSnapshot?.recentPosts.length, 1);
  });

  it('sanitizes Pulse state compactly for cloud workspace settings', () => {
    const snap = buildHydratedPulseSnapshotFromCachedPosts('revenco.film', samplePosts);
    assert.ok(snap);
    const cloud = sanitizeInstagramPulseForCloud({
      ...createDefaultInstagramPulseState('https://www.instagram.com/revenco.film/'),
      latestSnapshot: snap,
      history: [snap],
    });
    assert.ok(cloud?.latestSnapshot);
    assert.equal(cloud?.latestSnapshot?.totalViews, 14200);
  });
});

describe('BUG-G1: High-contrast readability on Carousel photo slides', () => {
  it('upgrades dark #334155 subtitle over dark/photo canvas to high-contrast light text + dark scrim', () => {
    const base = buildDefaultSlideDesign(
      {
        headline: 'The 5-Minute Solo Filming Rule',
        bodyCopy: 'One camera, one key light, zero setup friction.',
        role: 'Cover',
        slideNumber: 1,
      },
      BUILT_IN_CAROUSEL_STYLE_REFS[0],
      0,
      5,
      '4:5'
    );
    const brokenSlide = {
      ...base,
      photoId: 'photo-1',
      scrim: { type: 'none' as const, opacity: 0, color: '#070B0E' },
      textLayers: base.textLayers.map((l) =>
        l.role === 'body' ? { ...l, color: '#334155', shadowStrength: 0 } : l
      ),
    };

    const fixed = ensureSlideTextReadability(brokenSlide, { hasPhoto: true });
    const fixedBody = fixed.textLayers.find((l) => l.role === 'body')!;
    assert.equal(fixedBody.color, '#F1F5F9');
    assert.notEqual(fixed.scrim.type, 'none');
    assert.ok(fixed.scrim.opacity >= 0.78);
    const alpha = estimateScrimAlphaAtY(fixed.scrim, fixedBody.y);
    const readability = evaluateLayerReadability(
      0.12,
      fixedBody.color,
      alpha,
      fixed.scrim.color,
      fixedBody.backdrop,
      fixedBody.backdropColor
    );
    assert.ok(
      readability.contrastRatio >= 4.5,
      `Expected contrast >= 4.5, got ${readability.contrastRatio}`
    );
  });

  it('preserves dark ink text when legitimately resting on an opaque white mid-fade scrim', () => {
    const base = buildDefaultSlideDesign(
      {
        headline: 'Gallery Paper Title',
        bodyCopy: 'Crisp ink subtitle on opaque white half.',
        role: 'Cover',
        slideNumber: 1,
      },
      BUILT_IN_CAROUSEL_STYLE_REFS[2], // Gallery Paper White
      0,
      5,
      '4:5'
    );
    const paperSlide = {
      ...base,
      photoId: 'photo-2',
      scrim: { type: 'mid-fade-bottom' as const, opacity: 0.96, color: '#FFFFFF' },
      textLayers: base.textLayers.map((l) => ({
        ...l,
        y: l.role === 'headline' ? 74 : 86,
        color: l.role === 'headline' ? '#0F172A' : '#334155',
      })),
    };

    const result = ensureSlideTextReadability(paperSlide, { hasPhoto: true });
    const body = result.textLayers.find((l) => l.role === 'body')!;
    assert.equal(body.color, '#334155');
    assert.equal(result.scrim.color, '#FFFFFF');
  });
});
