import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRadarCacheKey,
  classifyCopilotIntent,
  extractCanonicalVideoKey,
  formatMonochromeVideoMetrics,
  getRotatedDiscoveryAngle,
  mapCopilotToolToMinimalPhase,
  mergeSeenVideoKeys,
  normalizeCanonicalVideoUrl,
  parseCompactViewCount,
  rankAndFilterViralVideos,
  resolveYouTubeSpParam,
  runTwoStageVideoDiscovery,
  sanitizeAndDecomposeVideoSearchQueries,
  shouldShowCopilotReplyActions,
  MAX_RADAR_SEEN_VIDEOS,
} from './copilotDiscoveryUtils';

test('Intent-Gated Context Routing: isolates open-ended discovery from workspace bias', () => {
  const discovery1 = classifyCopilotIntent({
    message: 'Find trending Instagram Reels editing styles for luxury fragrance commercials',
    scopeOverride: 'auto',
  });
  assert.equal(discovery1.mode, 'discovery');

  const discovery2 = classifyCopilotIntent({
    message: 'What motion graphics hooks are going viral on TikTok right now?',
    scopeOverride: 'auto',
  });
  assert.equal(discovery2.mode, 'discovery');

  const explicitDiscovery = classifyCopilotIntent({
    message: 'Audit my script pacing',
    scopeOverride: 'discovery',
    hasMention: true,
    hasSelectedContextExplicit: true,
  });
  assert.equal(explicitDiscovery.mode, 'discovery');
});

test('Intent-Gated Context Routing: activates workspace mode on explicit workspace references', () => {
  const wsScript = classifyCopilotIntent({
    message: 'Tighten the hook in my script for Filming Mode',
    scopeOverride: 'auto',
  });
  assert.equal(wsScript.mode, 'workspace');

  const wsBlueprint = classifyCopilotIntent({
    message: 'Match these cuts in the open blueprint to my gear',
    scopeOverride: 'auto',
  });
  assert.equal(wsBlueprint.mode, 'workspace');

  const wsMention = classifyCopilotIntent({
    message: 'Give me 3 ideas from @Blueprint: Cafe B-Roll',
    scopeOverride: 'auto',
    hasMention: true,
  });
  assert.equal(wsMention.mode, 'workspace');

  const explicitWorkspace = classifyCopilotIntent({
    message: 'Show viral coffee videos',
    scopeOverride: 'workspace',
  });
  assert.equal(explicitWorkspace.mode, 'workspace');
});

test('Minimal loading phase mapping strips debug labels and filenames cleanly', () => {
  const cases = [
    ['scout_live_videos', 'Searching...'],
    ['googleSearch grounding', 'Searching...'],
    ['get_visual_blueprint_details', 'Analyzing...'],
    ['upsert_script_draft', 'Drafting...'],
    ['pin_card_to_agent_board', 'Updating...'],
    ['unknown_step', 'Thinking...'],
  ];
  for (const [input, expected] of cases) {
    const out = mapCopilotToolToMinimalPhase(input);
    assert.equal(out, expected);
    assert.equal(/self-correcting|blueprint|mp4|ytsave/i.test(out), false);
  }
});

test('Canonical URL normalization deduplicates YouTube, Instagram, and TikTok URLs across variants', () => {
  assert.equal(
    normalizeCanonicalVideoUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=12s'),
    'yt:dQw4w9WgXcQ'
  );
  assert.equal(
    normalizeCanonicalVideoUrl('https://youtu.be/dQw4w9WgXcQ?si=xyz'),
    'yt:dQw4w9WgXcQ'
  );
  assert.equal(
    normalizeCanonicalVideoUrl('https://www.youtube.com/shorts/dQw4w9WgXcQ'),
    'yt:dQw4w9WgXcQ'
  );
  assert.equal(
    normalizeCanonicalVideoUrl('https://www.instagram.com/reel/C8xYz123AbC/?igsh=123'),
    'ig:C8xYz123AbC'
  );
  assert.equal(
    normalizeCanonicalVideoUrl('https://www.tiktok.com/@creator/video/7392019283746501234?lang=en'),
    'tt:7392019283746501234'
  );
  assert.equal(
    extractCanonicalVideoKey({ videoId: 'dQw4w9WgXcQ', platform: 'youtube' }),
    'yt:dQw4w9WgXcQ'
  );
});

test('Viral Relevance Gate: drops < 7 relevance, excludes seen keys, sorts by viral traction, and enforces Empty-Over-Garbage', () => {
  const candidates = [
    {
      videoId: 'seen1',
      url: 'https://youtube.com/shorts/seen1',
      platform: 'youtube',
      title: 'Already Seen Hit',
      viewsLabel: '2.4M views',
      relevanceScore: 10,
    },
    {
      videoId: 'offtopic',
      url: 'https://youtube.com/shorts/offtopic',
      platform: 'youtube',
      title: 'Political News Debate',
      viewsLabel: '5.1M views',
      relevanceScore: 2, // Must be dropped despite huge views
    },
    {
      videoId: 'weak6',
      url: 'https://youtube.com/shorts/weak6',
      platform: 'youtube',
      title: 'Borderline Clip',
      viewsLabel: '300K views',
      relevanceScore: 6, // Must be dropped (< 7)
    },
    {
      videoId: 'small7',
      url: 'https://youtube.com/shorts/small7',
      platform: 'youtube',
      title: 'Good Micro Niche Edit',
      viewsLabel: '42K views',
      relevanceScore: 8,
    },
    {
      videoId: 'viral1',
      url: 'https://youtube.com/shorts/viral1',
      platform: 'youtube',
      title: 'Luxury Scent Match Cut Commercial',
      viewsLabel: '640K views',
      relevanceScore: 9,
    },
    {
      videoId: 'viral1_dup',
      url: 'https://youtu.be/viral1?feature=share',
      platform: 'youtube',
      title: 'Duplicate Link Variant',
      viewsLabel: '640K views',
      relevanceScore: 9,
    },
  ];

  const filtered = rankAndFilterViralVideos(candidates, {
    seenKeys: ['https://youtu.be/seen1'],
    minRelevanceScore: 7,
    minPassingCount: 2,
  });

  assert.equal(filtered.omittedForLowQuality, false);
  assert.equal(filtered.droppedSeenCount, 1);
  assert.equal(filtered.droppedDuplicateCount, 1);
  assert.equal(filtered.droppedRelevanceCount, 2);
  assert.equal(filtered.videos.length, 2);
  assert.equal(filtered.videos[0].videoId, 'viral1');
  assert.equal(filtered.videos[1].videoId, 'small7');

  // Empty-Over-Garbage Rule: if only 1 passes when minPassingCount=2, return empty list
  const sparse = rankAndFilterViralVideos(
    [candidates[1], candidates[2], candidates[4]],
    { minRelevanceScore: 7, minPassingCount: 2 }
  );
  assert.equal(sparse.omittedForLowQuality, true);
  assert.equal(sparse.videos.length, 0);
});

test('Video Radar anti-repeat cache keys, YouTube sp rotation, seen cap, and metric formatting', () => {
  const k0 = buildRadarCacheKey({
    query: 'espresso b-roll',
    platform: 'youtube',
    sortMode: 'breakout-outliers',
    timeWindow: '30d',
    refreshSeed: 0,
  });
  const k1 = buildRadarCacheKey({
    query: 'espresso b-roll',
    platform: 'youtube',
    sortMode: 'most-viewed-30d',
    timeWindow: '30d',
    refreshSeed: 1,
  });
  const k2 = buildRadarCacheKey({
    query: 'espresso b-roll',
    platform: 'youtube',
    sortMode: 'most-viewed-30d',
    timeWindow: '7d',
    refreshSeed: 1,
  });
  assert.notEqual(k0, k1);
  assert.notEqual(k1, k2);

  assert.notEqual(
    getRotatedDiscoveryAngle(0).sortMode,
    getRotatedDiscoveryAngle(1).sortMode
  );
  assert.notEqual(
    resolveYouTubeSpParam('breakout-outliers', '30d', 'shorts'),
    resolveYouTubeSpParam('trending-7d', '7d', 'shorts')
  );

  // Cap at 500 seen keys preserving most recent
  const existing = Array.from({ length: 495 }, (_, i) => `yt:old_${i}`);
  const merged = mergeSeenVideoKeys(
    existing,
    Array.from({ length: 20 }, (_, i) => `yt:new_${i}`)
  );
  assert.equal(merged.length, MAX_RADAR_SEEN_VIDEOS);
  assert.equal(merged[merged.length - 1], 'yt:new_19');
  assert.equal(merged.includes('yt:old_0'), false);

  assert.equal(parseCompactViewCount('480K views'), 480000);
  assert.equal(parseCompactViewCount('1.2M views'), 1200000);
  assert.equal(
    formatMonochromeVideoMetrics({ viewsLabel: '480K views', durationLabel: '0:34' }),
    '480K views · 34s'
  );
});

test('sanitizeAndDecomposeVideoSearchQueries strips personal handles and NL filler into crisp 2-4 word queries', () => {
  const res = sanitizeAndDecomposeVideoSearchQueries({
    message:
      'Find 4 live playable Instagram Reels for @revenco.films about cinematic fitness gym edits that fit this exact idea right now',
    extractedQuery: 'revenco.films cinematic fitness gym edits instagram reels',
    personalHandles: ['@revenco.films', 'revenco.films'],
    brandNames: ['Revenco Films'],
    isDiscoveryMode: true,
  });

  assert.equal(res.platformLabel, 'Instagram Reels');
  assert.ok(res.primaryQueries.length >= 2 && res.primaryQueries.length <= 3);
  assert.ok(res.fallbackQueries.length >= 1);
  assert.ok(res.suggestedRetryChips.length >= 2);

  for (const q of [...res.primaryQueries, ...res.fallbackQueries]) {
    const wc = q.trim().split(/\s+/).length;
    assert.ok(wc >= 2 && wc <= 4, `Expected 2-4 words in "${q}"`);
    assert.equal(/revenco/i.test(q), false, `Must strip personal handle from "${q}"`);
    assert.equal(/find 4|playable|fit this exact/i.test(q), false, `Must strip NL filler from "${q}"`);
  }
});

test('runTwoStageVideoDiscovery auto-broadens into Pass 2 (score >= 6, 10K+ views) when Pass 1 yields < 2 matches', async () => {
  const searchedPasses: Array<{ query: string; pass: 1 | 2 }> = [];
  const result = await runTwoStageVideoDiscovery({
    primaryQueries: ['cinematic gym b-roll', 'solo fitness edits'],
    fallbackQueries: ['fitness reels', 'gym hooks'],
    searchFn: async (query, pass) => {
      searchedPasses.push({ query, pass });
      if (pass === 1) {
        return [
          {
            videoId: 'p1_only_one',
            url: 'https://instagram.com/reel/P1ONLY1/',
            platform: 'instagram',
            title: 'Moody Gym B-Roll',
            viewsLabel: '120K views',
          },
        ];
      }
      return [
        {
          videoId: 'p2_rescue_1',
          url: 'https://instagram.com/reel/P2RESCUE1/',
          platform: 'instagram',
          title: 'Clean Solo Fitness Hooks',
          viewsLabel: '14K views',
        },
        {
          videoId: 'p2_low_spam',
          url: 'https://instagram.com/reel/P2SPAM/',
          platform: 'instagram',
          title: 'Off-topic cooking vlog',
          viewsLabel: '2M views',
        },
      ];
    },
    scoreFn: async (candidates) =>
      candidates.map((c) => ({
        ...c,
        relevanceScore:
          c.videoId === 'p1_only_one' ? 8 : c.videoId === 'p2_rescue_1' ? 6 : 2,
      })),
  });

  assert.equal(result.pass2Triggered, true);
  assert.equal(result.passUsed, 2);
  assert.equal(result.videos.length, 2);
  assert.ok(searchedPasses.some((s) => s.pass === 2));
  assert.equal(result.videos.some((v) => v.videoId === 'p2_low_spam'), false);
});

test('shouldShowCopilotReplyActions hides Save to Vault and Adapt NEXT MOVES on errors, empty, and zero-result fallbacks', () => {
  const emptyCheck = shouldShowCopilotReplyActions({ replyText: '' });
  assert.equal(emptyCheck.showFooterActions, false);
  assert.equal(emptyCheck.showNextMoves, false);
  assert.equal(emptyCheck.allowAdaptToWorkflow, false);

  const errorCheck = shouldShowCopilotReplyActions({
    replyText: 'Something went wrong reaching the model.',
    hasError: true,
  });
  assert.equal(errorCheck.showFooterActions, false);
  assert.equal(errorCheck.showNextMoves, false);

  const ghostCheck = shouldShowCopilotReplyActions({
    replyText: 'Ready whenever you want to iterate on this.',
  });
  assert.equal(ghostCheck.showFooterActions, false);
  assert.equal(ghostCheck.showNextMoves, false);
  assert.equal(ghostCheck.allowAdaptToWorkflow, false);

  const zeroResultPlain = shouldShowCopilotReplyActions({
    replyText: 'No verified high-relevance Instagram Reels matched this exact filter right now.',
    videoSearchZeroResults: true,
    isErrorOrFallback: true,
    discoveredVideosCount: 0,
  });
  assert.equal(zeroResultPlain.showFooterActions, false);
  assert.equal(zeroResultPlain.showNextMoves, false);
  assert.equal(zeroResultPlain.allowAdaptToWorkflow, false);

  const zeroResultRich = shouldShowCopilotReplyActions({
    replyText:
      'No verified high-relevance Instagram Reels matched this exact filter right now.\n\n### Format & Hook Breakdown\n* **Visual Opener:** Open on a 0.4s whip-pan into tactile barbell plates before cutting wide.\n* **Audio Rhythm:** Drop ambient gym floor noise into crisp voiceover.',
    videoSearchZeroResults: true,
    discoveredVideosCount: 0,
  });
  assert.equal(zeroResultRich.showNextMoves, false);
  assert.equal(zeroResultRich.allowAdaptToWorkflow, false);
  assert.equal(zeroResultRich.showFooterActions, true);
});
