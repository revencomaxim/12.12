import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMedianViews,
  normalizePersonalWinnersList,
  personalWinnerToViralSubmission,
  rankInstagramTopReels,
  sanitizePersonalWinner,
  synthesizeViralInsightsFromWinners,
  type PersonalWinnerRecord,
  type RawScannedReelInput,
} from './personalWinnersUtils.ts';
import {
  buildProxiedInstagramThumbnailUrl,
  classifyInstagramScanFailure,
  extractDurationMapFromScrapeCreatorsPayload,
  extractInstagramShortcodeFromUrl,
  isValidUploadedVideoMagicBytes,
  runWithConcurrency,
} from '../../server/onboardingWinners.ts';
import {
  evaluateLinkExtractionReadiness,
  hasGenuineSpokenTranscript,
} from './videoAnalyzerLinkUtils.ts';
import { sanitizeCreatorProfilePayload } from './onboardingUtils.ts';
import { hydrateCreatorDnaFromOnboarding } from './onboardingHydration.ts';
import { hydrateCreatorProfileRecord } from './creatorProfiles.ts';

test('rankInstagramTopReels computes creatorMedianViews, 1-decimal outlierScore, and ranks top 8', () => {
  const inputs: RawScannedReelInput[] = Array.from({ length: 12 }, (_, idx) => {
    const views = idx === 11 ? 450_000 : idx === 10 ? 120_000 : (idx + 1) * 10_000;
    return {
      shortcode: `SC${idx + 1}`,
      url: `https://www.instagram.com/reel/SC${idx + 1}/`,
      thumbnailUrl: buildProxiedInstagramThumbnailUrl(
        `https://scontent-iad3-1.cdninstagram.com/v/t51.2885-15/reel_${idx + 1}.jpg`
      ),
      caption: `### Reel **#${idx + 1}** caption about scaling views`,
      views,
      likes: Math.round(views * 0.05),
      comments: Math.round(views * 0.004),
      durationSec: 28 + idx,
      postedAt: '2026-03-01T12:00:00.000Z',
    };
  });

  // Sorted views (12 items): 10k, 20k, 30k, 40k, 50k, 60k, 70k, 80k, 90k, 100k, 120k, 450k
  // Median = (60k + 70k) / 2 = 65,000
  assert.equal(computeMedianViews(inputs.map((i) => i.views)), 65_000);

  const ranked = rankInstagramTopReels(inputs, 8);
  assert.equal(ranked.creatorMedianViews, 65_000);
  assert.equal(ranked.topReels.length, 8);
  assert.equal(ranked.topReels[0].shortcode, 'SC12');
  assert.equal(ranked.topReels[0].outlierScore, 6.9); // 450000 / 65000 = 6.923 -> 6.9
  assert.equal(ranked.topReels[1].shortcode, 'SC11');
  assert.equal(ranked.topReels[1].outlierScore, 1.8); // 120000 / 65000 = 1.846 -> 1.8
  // Markdown stripped from caption & thumbnail proxied through /api/board/image-proxy
  assert.equal(ranked.topReels[0].caption.includes('###'), false);
  assert.equal(ranked.topReels[0].caption.includes('**'), false);
  assert.ok(ranked.topReels[0].thumbnailUrl?.startsWith('/api/board/image-proxy?url='));
});

test('buildProxiedInstagramThumbnailUrl proxies IG/FB CDN URLs and rejects unsafe schemes', () => {
  const igUrl = 'https://instagram.fnyc1-1.fna.fbcdn.net/v/t51.2885-15/thumb.jpg?stp=dst-jpg';
  const proxied = buildProxiedInstagramThumbnailUrl(igUrl);
  assert.equal(proxied, `/api/board/image-proxy?url=${encodeURIComponent(igUrl)}`);

  // Already proxied passes through idempotently
  assert.equal(buildProxiedInstagramThumbnailUrl(proxied), proxied);
  // Non-HTTPS or javascript: schemes rejected
  assert.equal(buildProxiedInstagramThumbnailUrl('javascript:alert(1)'), null);
  assert.equal(buildProxiedInstagramThumbnailUrl('http://cdninstagram.com/x.jpg'), null);
});

test('classifyInstagramScanFailure maps private, not_found, timeout, and no_reels to structured non-500 codes', () => {
  const priv = classifyInstagramScanFailure({
    status: 403,
    bodyText: '{"is_private": true, "message": "Account is private"}',
    parsedJson: { is_private: true, message: 'Account is private' },
    handle: 'secretcreator',
  });
  assert.equal(priv.ok, false);
  assert.equal(priv.code, 'private_account');
  assert.match(priv.message, /private/i);

  const missing = classifyInstagramScanFailure({
    status: 404,
    bodyText: '{"error": "User not found"}',
    parsedJson: { error: 'User not found' },
    handle: 'ghost_handle_999',
  });
  assert.equal(missing.code, 'not_found');

  const timeout = classifyInstagramScanFailure({
    status: 504,
    bodyText: 'upstream request timed out',
    parsedJson: null,
    handle: 'slow_profile',
  });
  assert.equal(timeout.code, 'upstream_timeout');

  const empty = classifyInstagramScanFailure({
    status: 200,
    bodyText: '{}',
    parsedJson: {},
    handle: 'brandnewcreator',
  });
  assert.equal(empty.code, 'no_reels');
});

test('sanitizePersonalWinner preserves 160-char titles, strips Markdown, and scrubs creator taboo words', () => {
  const longTitle =
    '### **How I grew** my studio from zero to 100K without hustle or grind in 90 days using a 3-beat visual reveal framework that keeps viewers watching until the exact final frame';
  const winner = sanitizePersonalWinner(
    {
      sourceType: 'instagram_scan',
      platform: 'instagram',
      sourceShortcode: 'C9abc12345',
      sourceUrl: 'https://www.instagram.com/reel/C9abc12345/',
      thumbnailUrl: '/api/board/image-proxy?url=https%3A%2F%2Fcdninstagram.com%2Fa.jpg',
      title: longTitle,
      views: 215_000,
      likes: 12_400,
      comments: 620,
      outlierScore: 4.26,
      durationSec: 34,
      formatSubtype: 'B-Roll + Voiceover',
      hookBreakdown: {
        spokenLinePattern: '**Stop doing hustle** before fixing your lighting',
        onScreenTextPattern: '### 3-Second Proof Overlay',
        visualInterrupt: 'Immediate whip-pan into finished studio shot',
      },
      beatsJson: [
        {
          beat: 1,
          time: '0:00–0:03',
          role: 'Hook',
          mechanic: '### Contrarian callout without grind fluff',
          visualCue: 'Close-up hands placing lens on camera',
        },
      ],
      whyItWorked: '**High curiosity gap** without relying on hustle tactics.',
      howItWorked: 'Fast visual proof every 3 seconds with tight pacing.',
      repeatableFormula: 'Contrarian claim -> immediate proof -> 3-step breakdown',
      analysisSource: 'frames_and_transcript',
    },
    ['hustle', 'grind']
  );

  assert.ok(winner);
  assert.equal(winner.title.length <= 160, true);
  assert.equal(winner.title.length > 120, true);
  assert.equal(winner.title.includes('###'), false);
  assert.equal(winner.title.includes('**'), false);
  assert.equal(/\bhustle\b/i.test(winner.title), false);
  assert.equal(/\bgrind\b/i.test(winner.title), false);
  assert.equal(/\bhustle\b/i.test(winner.whyItWorked), false);
  assert.equal(/\bhustle\b/i.test(winner.hookBreakdown.spokenLinePattern), false);
  assert.equal(/\bgrind\b/i.test(winner.beatsJson[0].mechanic), false);
  assert.equal(winner.outlierScore, 4.3);
  assert.equal(winner.formatSubtype, 'broll_voiceover');
});

test('runWithConcurrency strictly caps in-flight parallel workers at 2', async () => {
  let active = 0;
  let peak = 0;
  const results = await runWithConcurrency([1, 2, 3, 4], 2, async (item) => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 15));
    active -= 1;
    return item * 10;
  });

  assert.equal(peak <= 2, true, `expected peak concurrency <= 2, got ${peak}`);
  assert.deepEqual(results, [10, 20, 30, 40]);
});

test('isValidUploadedVideoMagicBytes validates MP4/MOV/WebM headers and rejects spoofed files', () => {
  // Valid ISO BMFF MP4 header: [size][ftyp][isom]
  const mp4 = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
  assert.equal(isValidUploadedVideoMagicBytes(mp4, '.mp4'), true);
  assert.equal(isValidUploadedVideoMagicBytes(mp4, '.mov'), true);

  // Valid EBML WebM header: 1A 45 DF A3
  const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81]);
  assert.equal(isValidUploadedVideoMagicBytes(webm, '.webm'), true);

  // Spoofed HTML/text file renamed to .mp4 or .webm
  const spoofed = Buffer.from('<!DOCTYPE html><html>not a video</html>', 'utf8');
  assert.equal(isValidUploadedVideoMagicBytes(spoofed, '.mp4'), false);
  assert.equal(isValidUploadedVideoMagicBytes(spoofed, '.webm'), false);
  assert.equal(isValidUploadedVideoMagicBytes(mp4, '.exe'), false);
});

test('extractInstagramShortcodeFromUrl and extractDurationMapFromScrapeCreatorsPayload parse reliably', () => {
  assert.equal(
    extractInstagramShortcodeFromUrl('https://www.instagram.com/reel/DMx9AbC123_/?igsh=abc'),
    'DMx9AbC123_'
  );
  assert.equal(
    extractInstagramShortcodeFromUrl('https://www.tiktok.com/@creator/video/12345'),
    null
  );

  const durations = extractDurationMapFromScrapeCreatorsPayload({
    items: [
      { media: { code: 'AAA111', video_duration: 27.6 } },
      { shortcode: 'BBB222', duration: 42 },
    ],
  });
  assert.equal(durations.get('AAA111'), 28);
  assert.equal(durations.get('BBB222'), 42);
});

test('Pass 5 anti-fabrication gate rejects zero-frame, zero-transcript URL extraction', () => {
  const emptyTranscript = hasGenuineSpokenTranscript({ transcript: '', caption: '' });
  assert.equal(emptyTranscript, false);
  const verdict = evaluateLinkExtractionReadiness({
    platform: 'tiktok',
    extractedFrameCount: 0,
    hasTranscript: emptyTranscript,
  });
  assert.equal(verdict.ok, false);
  assert.equal(verdict.status, 422);
  assert.equal(verdict.code, 'NO_MEDIA_EXTRACTED');

  const genuineTranscript = hasGenuineSpokenTranscript({
    transcript:
      'Most creators spend two hours editing the wrong part of the video. Watch what happens when we move the result to second one and cut the intro completely.',
  });
  assert.equal(genuineTranscript, true);
  const validVerdict = evaluateLinkExtractionReadiness({
    platform: 'youtube',
    extractedFrameCount: 0,
    hasTranscript: genuineTranscript,
  });
  assert.equal(validVerdict.ok, true);
  assert.equal(validVerdict.analysisMode, 'transcript-only');
});

test('provenWinners persists through CreatorProfile sanitization, Step 07 hydration, and CreatorProfileRecord reload', () => {
  const sampleWinner: PersonalWinnerRecord = {
    id: 'winner-ig-C9abc12345',
    sourceType: 'instagram_scan',
    platform: 'instagram',
    sourceShortcode: 'C9abc12345',
    sourceUrl: 'https://www.instagram.com/reel/C9abc12345/',
    thumbnailUrl: '/api/board/image-proxy?url=https%3A%2F%2Fcdninstagram.com%2Fa.jpg',
    title: 'Why 90% of B-Roll Kills Retention',
    views: 180_000,
    likes: 9_200,
    comments: 410,
    outlierScore: 3.6,
    durationSec: 31,
    formatSubtype: 'talking_head',
    hookBreakdown: {
      spokenLinePattern: 'Contrarian claim paired with direct eye contact',
      onScreenTextPattern: 'Bold 4-word red/white title card',
      visualInterrupt: 'Snaps fingers into before/after timeline cut',
    },
    beatsJson: [
      {
        beat: 1,
        time: '0:00–0:03',
        role: 'Hook',
        mechanic: 'Pattern interrupt + bold claim',
        visualCue: 'Tight medium close-up with timeline overlay',
      },
    ],
    whyItWorked: 'Diagnosed a concrete editing mistake viewers immediately recognize.',
    howItWorked: 'Alternated talking head with 2-second timeline proof cuts.',
    repeatableFormula: 'Specific mistake hook -> visual timeline proof -> 1-step fix',
    analysisSource: 'frames_and_transcript',
  };

  const normalized = normalizePersonalWinnersList([sampleWinner, sampleWinner]);
  assert.equal(normalized.length, 1);

  const sanitizedProfile = sanitizeCreatorProfilePayload({
    niche: 'Video Editing',
    hasViralVideos: true,
    provenWinners: normalized,
  });
  assert.equal(sanitizedProfile.provenWinners?.length, 1);
  assert.equal(sanitizedProfile.viralVideos?.length, 1);
  assert.ok(sanitizedProfile.viralVideoInsights?.repeatableFormula.includes('Specific mistake hook'));

  const baseRecord = hydrateCreatorProfileRecord({ id: 'profile-creator-a', name: 'Creator A' });
  const hydrated = hydrateCreatorDnaFromOnboarding({
    onboardingProfile: sanitizeCreatorProfilePayload({
      ...sanitizedProfile,
      audiencePersona: 'Solo YouTubers',
      primaryOffer: 'Editing Accelerator',
    }),
    existingCreatorProfile: sanitizeCreatorProfilePayload({ niche: '' }),
    existingCollection: {
      activeProfileId: baseRecord.id,
      profiles: [baseRecord],
      updatedAt: new Date().toISOString(),
    },
  });

  assert.equal(hydrated.creatorProfile.provenWinners?.length, 1);
  assert.equal(hydrated.creatorProfile.viralVideos?.length, 1);
  assert.equal(hydrated.profileRecord.provenWinners?.length, 1);
  assert.equal(hydrated.profileRecord.provenWinners?.[0].outlierScore, 3.6);

  // Simulate F5 reload through hydrateCreatorProfileRecord
  const reloaded = hydrateCreatorProfileRecord(JSON.parse(JSON.stringify(hydrated.profileRecord)));
  assert.equal(reloaded.provenWinners?.length, 1);
  assert.equal(reloaded.provenWinners?.[0].sourceShortcode, 'C9abc12345');
  assert.equal(reloaded.provenWinners?.[0].analysisSource, 'frames_and_transcript');

  // Explicit opt-out clears winners cleanly
  const optedOut = hydrateCreatorDnaFromOnboarding({
    onboardingProfile: sanitizeCreatorProfilePayload({
      niche: 'Video Editing',
      hasViralVideos: false,
      provenWinners: [],
      viralVideos: [],
      viralVideoInsights: null,
    }),
    existingCreatorProfile: hydrated.creatorProfile,
    existingCollection: {
      activeProfileId: reloaded.id,
      profiles: [reloaded],
      updatedAt: new Date().toISOString(),
    },
  });
  assert.deepEqual(optedOut.creatorProfile.provenWinners, []);
  assert.deepEqual(optedOut.profileRecord.provenWinners, []);

  // Conversion helpers stay lossless for legacy viralVideos consumers
  const legacySub = personalWinnerToViralSubmission(sampleWinner);
  assert.equal(legacySub.url, sampleWinner.sourceUrl);
  assert.ok(legacySub.viewsLabel?.includes('180K views'));
  assert.ok(legacySub.viewsLabel?.includes('3.6x outlier'));

  const insights = synthesizeViralInsightsFromWinners([sampleWinner], 'Video Editing');
  assert.ok(insights?.provenHooks.length);
});
