import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPlatformSiteSearchQuery,
  classifyAllowedPlatformFromUrl,
  detectCreatorSearchIntent,
  filterAndRankDiscoveredCreators,
  normalizeSocialUrlForDedup,
  scoreCreatorIdentityMatch,
} from './creatorDiscoveryUtils.ts';

describe('creatorDiscoveryUtils — strict 4-platform discovery & creator matching', () => {
  it('classifies ONLY YouTube, Instagram, TikTok, and LinkedIn URLs and rejects all other domains', () => {
    assert.equal(classifyAllowedPlatformFromUrl('https://www.instagram.com/hfxdrifter/'), 'instagram');
    assert.equal(classifyAllowedPlatformFromUrl('https://m.instagram.com/reel/Cx12345/'), 'instagram');
    assert.equal(classifyAllowedPlatformFromUrl('https://www.youtube.com/@hfxdrifter'), 'youtube');
    assert.equal(classifyAllowedPlatformFromUrl('https://youtu.be/dQw4w9WgXcQ'), 'youtube');
    assert.equal(classifyAllowedPlatformFromUrl('https://www.tiktok.com/@hfxdrifter/video/123'), 'tiktok');
    assert.equal(classifyAllowedPlatformFromUrl('https://www.linkedin.com/in/mattburton/'), 'linkedin');

    // Hard-rejected external/non-allowed sites
    assert.equal(classifyAllowedPlatformFromUrl('https://www.facebook.com/hfxdrifter'), null);
    assert.equal(classifyAllowedPlatformFromUrl('https://x.com/hfxdrifter'), null);
    assert.equal(classifyAllowedPlatformFromUrl('https://twitter.com/hfxdrifter'), null);
    assert.equal(classifyAllowedPlatformFromUrl('https://www.reddit.com/r/videography/comments/123'), null);
    assert.equal(classifyAllowedPlatformFromUrl('https://www.pinterest.com/hfxdrifter/'), null);
    assert.equal(classifyAllowedPlatformFromUrl('https://someblog.com/hfxdrifter-interview'), null);
    assert.equal(
      classifyAllowedPlatformFromUrl('https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQ123'),
      null
    );
    assert.equal(classifyAllowedPlatformFromUrl('not-a-url'), null);
    assert.equal(classifyAllowedPlatformFromUrl(''), null);
  });

  it('normalizes duplicate YouTube/Instagram URLs consistently', () => {
    assert.equal(
      normalizeSocialUrlForDedup('https://www.youtube.com/watch?v=abc123&feature=share'),
      normalizeSocialUrlForDedup('https://youtu.be/abc123')
    );
    assert.equal(
      normalizeSocialUrlForDedup('https://www.instagram.com/hfxdrifter/'),
      normalizeSocialUrlForDedup('https://m.instagram.com/hfxdrifter')
    );
  });

  it('detects specific creator handles/names vs general topic queries', () => {
    const handleIntent = detectCreatorSearchIntent('hfxdrifter');
    assert.equal(handleIntent.isHandleOrCreatorLookup, true);
    assert.equal(handleIntent.normalizedHandle, 'hfxdrifter');

    const atHandleIntent = detectCreatorSearchIntent('@hfxdrifter');
    assert.equal(atHandleIntent.isHandleOrCreatorLookup, true);
    assert.equal(atHandleIntent.normalizedHandle, 'hfxdrifter');

    const nameIntent = detectCreatorSearchIntent('Matt Burton');
    assert.equal(nameIntent.isHandleOrCreatorLookup, true);

    const topicIntent = detectCreatorSearchIntent('cinematic lighting tips');
    assert.equal(topicIntent.isHandleOrCreatorLookup, false);

    const singleTopicIntent = detectCreatorSearchIntent('filmmaking');
    assert.equal(singleTopicIntent.isHandleOrCreatorLookup, false);
  });

  it('builds strict site: queries restricted to the selected platform(s)', () => {
    assert.equal(buildPlatformSiteSearchQuery('hfxdrifter', 'instagram'), 'site:instagram.com hfxdrifter');
    assert.equal(buildPlatformSiteSearchQuery('hfxdrifter', 'youtube'), 'site:youtube.com hfxdrifter');
    assert.equal(buildPlatformSiteSearchQuery('hfxdrifter', 'tiktok'), 'site:tiktok.com hfxdrifter');
    assert.equal(buildPlatformSiteSearchQuery('Matt Burton', 'linkedin'), 'site:linkedin.com Matt Burton');
    const allQuery = buildPlatformSiteSearchQuery('hfxdrifter', 'all');
    assert.ok(allQuery.includes('site:youtube.com'));
    assert.ok(allQuery.includes('site:instagram.com'));
    assert.ok(allQuery.includes('site:tiktok.com'));
    assert.ok(allQuery.includes('site:linkedin.com'));
  });

  it('NEVER stamps INSTAGRAM on a YouTube URL and drops unrelated creators (Ryker Titus / Adobe Photoshop) when searching hfxdrifter on Instagram', () => {
    const filtered = filterAndRankDiscoveredCreators({
      query: 'hfxdrifter',
      requestedPlatform: 'instagram',
      rawItems: [
        // Mis-labeled YouTube link claiming to be Instagram -> MUST be dropped under Instagram filter
        {
          id: 'bad-yt-as-ig',
          handle: '@hfxdrifter',
          displayName: 'Matt Burton',
          platform: 'instagram',
          topPostTitle: 'SEASIDE SUNSET ADVENTURE!',
          sourceUrl: 'https://www.youtube.com/watch?v=abc123',
        },
        // Non-social external blog -> MUST be dropped
        {
          id: 'bad-blog',
          handle: '@hfxdrifter',
          displayName: 'Matt Burton',
          platform: 'instagram',
          topPostTitle: 'Interview with hfxdrifter',
          sourceUrl: 'https://petapixel.com/hfxdrifter',
        },
        // Unrelated creator on Instagram -> MUST be dropped on creator handle search
        {
          id: 'unrelated-ryker',
          handle: '@strykeforse',
          displayName: 'Ryker Titus',
          platform: 'instagram',
          topPostTitle: 'ROVE Productions & Halifax photography',
          sourceUrl: 'https://www.instagram.com/strykeforse/',
        },
        // Third-party channel only mentioning @hfxdrifter -> MUST be dropped when direct match exists
        {
          id: 'third-party-adobe',
          handle: '@photoshop',
          displayName: 'Adobe Photoshop',
          platform: 'instagram',
          topPostTitle: 'Thumbnail Glow Up with @hfxdrifter',
          sourceUrl: 'https://www.instagram.com/p/C999999/',
        },
        // Real verified Instagram profile for hfxdrifter -> MUST be kept and ranked #1
        {
          id: 'real-ig-hfx',
          handle: '@hfxdrifter',
          displayName: 'Matt Burton',
          platform: 'youtube', // intentionally wrong incoming platform to verify URL overrides it
          topPostTitle: 'Cinematic vignettes & horizontal storytelling',
          sourceUrl: 'https://www.instagram.com/hfxdrifter/',
        },
      ],
    });

    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].id, 'real-ig-hfx');
    assert.equal(filtered[0].platform, 'instagram');
    assert.equal(filtered[0].sourceUrl, 'https://www.instagram.com/hfxdrifter/');
  });

  it('under All platforms, derives true platform from URL and drops non-4-platform websites', () => {
    const filtered = filterAndRankDiscoveredCreators({
      query: 'hfxdrifter',
      requestedPlatform: 'all',
      rawItems: [
        {
          id: 'yt-1',
          handle: '@hfxdrifter',
          displayName: 'HFXDRIFTER',
          platform: 'instagram', // wrong incoming label
          topPostTitle: 'Traveling the multiverse',
          sourceUrl: 'https://www.youtube.com/watch?v=xyz789',
        },
        {
          id: 'ig-1',
          handle: '@hfxdrifter',
          displayName: 'Matt Burton',
          platform: 'instagram',
          topPostTitle: 'Cinematic vignettes',
          sourceUrl: 'https://www.instagram.com/hfxdrifter/',
        },
        {
          id: 'fb-1',
          handle: '@hfxdrifter',
          displayName: 'HFXDRIFTER',
          topPostTitle: 'Facebook page',
          sourceUrl: 'https://www.facebook.com/hfxdrifter',
        },
        {
          id: 'x-1',
          handle: '@hfxdrifter',
          displayName: 'HFXDRIFTER',
          topPostTitle: 'Tweet',
          sourceUrl: 'https://x.com/hfxdrifter',
        },
      ],
    });

    assert.equal(filtered.length, 2);
    const platforms = filtered.map((r) => r.platform).sort();
    assert.deepEqual(platforms, ['instagram', 'youtube']);
  });

  it('scores direct handle/URL matches above mentions and drops zero-match accounts', () => {
    const intent = detectCreatorSearchIntent('hfxdrifter');
    assert.equal(
      scoreCreatorIdentityMatch(
        {
          handle: '@hfxdrifter',
          displayName: 'Matt Burton',
          topPostTitle: 'Sunset',
          sourceUrl: 'https://www.instagram.com/hfxdrifter/',
        },
        intent
      ),
      100
    );
    assert.equal(
      scoreCreatorIdentityMatch(
        {
          handle: '@photoshop',
          displayName: 'Adobe Photoshop',
          topPostTitle: 'Collab with @hfxdrifter',
          sourceUrl: 'https://www.instagram.com/photoshop/',
        },
        intent
      ),
      20
    );
    assert.equal(
      scoreCreatorIdentityMatch(
        {
          handle: '@strykeforse',
          displayName: 'Ryker Titus',
          topPostTitle: 'Halifax photography',
          sourceUrl: 'https://www.instagram.com/strykeforse/',
        },
        intent
      ),
      0
    );
  });
});
