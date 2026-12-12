import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  INSTAGRAM_GRAPH_MEDIA_FIELDS,
  buildContextAwareDissectionPrompt,
  buildReelContextRecordFromPost,
  cleanCaptionHookLine,
  evaluateReelContextStatus,
  extractCaseSensitiveShortcodeFromUrl,
  getReelDisplayTitle,
  getReelFormattedPostedDate,
  getReelPermalink,
  isRawShortcodeTitle,
} from './reelOutlierUtils.ts';
import { parseInstagramGraphMediaItem } from './instagramEnrichmentPipeline.ts';
import {
  applyReelContextToPulseState,
  mergeCloudReelContextsIntoPulseState,
  mergeDailyPulseResult,
  type InstagramDailyPulseState,
  type InstagramDailySnapshot,
  type InstagramPulseAnalysis,
  type InstagramPulsePost,
} from './instagramPulseUtils.ts';
import { detectPulseOutlierInsight } from './copilotAgentUtils.ts';
import type { ScriptBlueprint, VideoAnalysisResult } from '../types/script.ts';

function makeScript(overrides: Partial<ScriptBlueprint> = {}): ScriptBlueprint {
  return {
    id: overrides.id || 'script-1',
    title: overrides.title || 'Why Your B-Roll Looks Flat (Fix in 3 Seconds)',
    subtitle: overrides.subtitle || 'Lighting contrast breakdown',
    targetLength: overrides.targetLength || '45s',
    targetDurationSeconds: overrides.targetDurationSeconds || 45,
    goal: overrides.goal || 'Teach high-contrast lighting',
    caption: overrides.caption || 'Stop lighting your scene evenly.',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-02T10:00:00.000Z',
    productionStage: overrides.productionStage || 'posted',
    timeline: overrides.timeline || [
      {
        id: 'b1',
        timeSegment: '0:00 - 0:03',
        section: 'Hook',
        spokenScript: 'Your B-roll looks flat because you lit the whole room.',
        onScreenText: 'Stop lighting the whole room',
        visualCue: 'Close-up of softbox turning off',
      },
    ],
    performanceLog: overrides.performanceLog,
    ...overrides,
  } as ScriptBlueprint;
}

function makePost(overrides: Partial<InstagramPulsePost> = {}): InstagramPulsePost {
  return {
    shortcode: 'DgdyVJwSta_',
    url: 'https://www.instagram.com/reel/DgdyVJwSta_/',
    permalink: 'https://www.instagram.com/reel/DgdyVJwSta_/',
    isVideo: true,
    title: '',
    caption: '',
    likeCount: 1200,
    commentCount: 45,
    viewCount: 18400,
    viewSource: 'brightdata_api',
    enrichmentStatus: 'enriched',
    viewDelta: 0,
    likeDelta: 0,
    commentDelta: 0,
    durationLabel: '0:42',
    takenAt: Math.floor(Date.parse('2026-12-04T15:00:00Z') / 1000),
    timestamp: '2026-12-04T15:00:00Z',
    publishedLabel: 'Dec 4, 2026',
    isPastWeek: true,
    thumbnailUrl: 'https://cdn.example.com/thumb.jpg',
    thumbnail_url: 'https://cdn.example.com/thumb.jpg',
    videoUrl: '',
    ...overrides,
  };
}

function makeSnapshot(
  recentPosts: InstagramPulsePost[],
  overrides: Partial<InstagramDailySnapshot> = {}
): InstagramDailySnapshot {
  return {
    dateKey: '2026-12-05',
    syncedAt: '2026-12-05T10:00:00Z',
    username: 'youtumaxapp',
    fullName: 'YouTuMax Creator',
    profileUrl: 'https://www.instagram.com/youtumaxapp/',
    profilePicUrl: '',
    followersCount: 12000,
    postsCount: 80,
    totalViews: recentPosts.reduce((sum, p) => sum + (p.viewCount || 0), 0),
    totalLikes: recentPosts.reduce((sum, p) => sum + p.likeCount, 0),
    totalComments: recentPosts.reduce((sum, p) => sum + p.commentCount, 0),
    avgEngagementRate: 4.5,
    followersDelta: 0,
    totalViewsDelta: 0,
    totalLikesDelta: 0,
    recentPosts,
    ...overrides,
  };
}

describe('Case-Sensitive Permalink & Graph API Metadata', () => {
  it('strictly preserves case-sensitive shortcodes and never uppercases URLs', () => {
    const permalink = getReelPermalink({
      shortcode: 'DgdyVJwSta_',
      permalink: 'https://www.instagram.com/reel/DgdyVJwSta_/',
    });
    assert.equal(permalink, 'https://www.instagram.com/reel/DgdyVJwSta_/');
    assert.equal(extractCaseSensitiveShortcodeFromUrl(permalink), 'DgdyVJwSta_');

    // Reconstructs from original-case shortcode even if an uppercased url crept in
    const repaired = getReelPermalink({
      shortcode: 'DgdyVJwSta_',
      url: 'https://www.instagram.com/reel/DGDYVJWSTA_/',
      isVideo: true,
    });
    assert.equal(repaired, 'https://www.instagram.com/reel/DgdyVJwSta_/');
  });

  it('requests and preserves id, caption, permalink, shortcode, thumbnail_url, media_url, timestamp from Graph API', () => {
    for (const field of ['id', 'caption', 'permalink', 'shortcode', 'thumbnail_url', 'media_url', 'timestamp']) {
      assert.ok(INSTAGRAM_GRAPH_MEDIA_FIELDS.includes(field), `Missing Graph field ${field}`);
    }

    const parsed = parseInstagramGraphMediaItem({
      id: '18023456789012345',
      caption: '🔥 Here is how I fixed flat indoor lighting. #filmmaking @youtumaxapp',
      permalink: 'https://www.instagram.com/reel/DgdyVJwSta_/',
      shortcode: 'DgdyVJwSta_',
      thumbnail_url: 'https://scontent.cdninstagram.com/thumb_9x16.jpg',
      media_url: 'https://scontent.cdninstagram.com/video.mp4',
      timestamp: '2026-12-04T18:30:00+0000',
      media_type: 'REELS',
      like_count: 980,
      comments_count: 42,
    });

    assert.ok(parsed);
    assert.equal(parsed.id, '18023456789012345');
    assert.equal(parsed.shortcode, 'DgdyVJwSta_');
    assert.equal(parsed.permalink, 'https://www.instagram.com/reel/DgdyVJwSta_/');
    assert.equal(parsed.thumbnail_url, 'https://scontent.cdninstagram.com/thumb_9x16.jpg');
    assert.equal(parsed.media_url, 'https://scontent.cdninstagram.com/video.mp4');
    assert.equal(parsed.timestamp, '2026-12-04T18:30:00+0000');
  });
});

describe('Smart Human-Readable Title Resolver (No Raw Shortcodes)', () => {
  it('detects raw shortcode strings so they never appear in UI', () => {
    assert.equal(isRawShortcodeTitle('REEL DGDYVJWSTA_', 'DgdyVJwSta_'), true);
    assert.equal(isRawShortcodeTitle('Reel DgdyVJwSta_', 'DgdyVJwSta_'), true);
    assert.equal(isRawShortcodeTitle('DgdyVJwSta_', 'DgdyVJwSta_'), true);
    assert.equal(isRawShortcodeTitle('Instagram Reel DgdyVJwSta_', 'DgdyVJwSta_'), true);
    assert.equal(isRawShortcodeTitle('Why Your B-Roll Looks Flat', 'DgdyVJwSta_'), false);
  });

  it('follows strict 4-tier priority: Vault script > Custom/AI title > Clean caption > Date fallback', () => {
    const script = makeScript({
      id: 'vault-script-99',
      title: 'The 3-Second Lens Mistake Killing Retention',
      productionStage: 'posted',
      performanceLog: {
        outcome: 'banger',
        lesson: 'Immediate visual contrast boosted retention.',
        loggedAt: '2026-12-05T10:00:00Z',
        publishedReelUrl: 'https://www.instagram.com/reel/DgdyVJwSta_/',
      },
    });

    // 1) Matched Vault script title by permalink/shortcode wins over customTitle & caption
    const t1 = getReelDisplayTitle(
      makePost({
        customTitle: 'Custom Manual Title',
        caption: '🔥 Some Instagram caption text #reels',
      }),
      [script]
    );
    assert.equal(t1, 'The 3-Second Lens Mistake Killing Retention');

    // 1b) Matched Vault script by closest caption + Posted stage
    const postedByCaption = makeScript({
      id: 'vault-script-caption',
      title: 'How I Edit Reels in 12 Minutes Flat',
      productionStage: 'posted',
      caption: 'My exact 12 minute DaVinci Resolve workflow for editing high retention Reels without burning out.',
    });
    const t1b = getReelDisplayTitle(
      makePost({
        shortcode: 'OtherCode99',
        permalink: 'https://www.instagram.com/reel/OtherCode99/',
        caption: 'My exact DaVinci Resolve workflow for editing high retention Reels fast!',
      }),
      [postedByCaption]
    );
    assert.equal(t1b, 'How I Edit Reels in 12 Minutes Flat');

    // 2) User custom title or AI topic title when no Vault script matches
    const t2a = getReelDisplayTitle(
      makePost({ customTitle: 'My Studio Lighting Setup Breakdown', caption: 'Fallback caption here' }),
      []
    );
    assert.equal(t2a, 'My Studio Lighting Setup Breakdown');

    const t2b = getReelDisplayTitle(
      makePost({ aiTopicTitle: 'AI Detected: Color Grading LUT Myth', caption: 'Fallback caption here' }),
      []
    );
    assert.equal(t2b, 'AI Detected: Color Grading LUT Myth');

    // 3) Clean first sentence/hook line of caption (strips leading emojis, #hashtags, @mentions, trims ~55 chars)
    const t3 = getReelDisplayTitle(
      makePost({
        caption:
          '🔥🎬 Stop doing this with @sonyalpha autofocus #filmmaking #reels — here is the one setting that locks focus every single time!',
      }),
      []
    );
    assert.ok(!t3.includes('🔥'));
    assert.ok(!t3.includes('#filmmaking'));
    assert.ok(!t3.includes('@sonyalpha'));
    assert.ok(t3.length <= 58, `Expected <= 58 chars, got ${t3.length}: "${t3}"`);
    assert.ok(t3.startsWith('Stop doing this with autofocus'));

    // 4) Clean date fallback when caption is empty & title is raw shortcode
    const t4 = getReelDisplayTitle(
      makePost({
        title: 'REEL DGDYVJWSTA_',
        caption: '',
        timestamp: '2026-12-04T15:00:00Z',
      }),
      []
    );
    assert.ok(t4.startsWith('Top Reel · Posted '), `Unexpected fallback: ${t4}`);
    assert.ok(!t4.toUpperCase().includes('DGDYVJWSTA_'));
    assert.equal(getReelFormattedPostedDate(makePost({ timestamp: '2026-12-04T15:00:00Z' })), 'Dec 4, 2026');
  });

  it('cleanCaptionHookLine strips emojis, hashtags, and mentions cleanly', () => {
    const cleaned = cleanCaptionHookLine('🚀✨ @creator Check out #viralhooks this one lighting trick.');
    assert.equal(cleaned, 'Check out this one lighting trick.');
  });
});

describe('Needs Context Smart Gate & Grounded Dissection Prompt', () => {
  it('flags shortcode-only or short-caption Reels as Needs Context', () => {
    const barePost = makePost({ caption: 'New reel! #film', title: 'REEL DGDYVJWSTA_' });
    const evalBare = evaluateReelContextStatus(barePost, [], []);
    assert.equal(evalBare.hasRichContext, false);
    assert.equal(evalBare.status, 'needs_context');
    assert.equal(evalBare.badgeLabel, 'Needs Context');
  });

  it('passes rich context when caption > 80 meaningful chars, script linked, video analyzed, or summary attached', () => {
    const longCaptionPost = makePost({
      caption:
        'Most creators put their key light directly in front of their face and wonder why their footage looks like a webcam. Move it 45 degrees off-axis and cut the overhead ceiling lights.',
    });
    const evalCaption = evaluateReelContextStatus(longCaptionPost, [], []);
    assert.equal(evalCaption.hasRichContext, true);
    assert.equal(evalCaption.badgeLabel, 'Caption Ready');

    const summaryPost = makePost({
      attachedHookSummary: 'Opened by turning off my overhead light mid-sentence to show instant contrast.',
      contextSource: 'manual_summary',
    });
    const evalSummary = evaluateReelContextStatus(summaryPost, [], []);
    assert.equal(evalSummary.hasRichContext, true);
    assert.equal(evalSummary.badgeLabel, 'Summary Attached');

    const linkedScript = makeScript({ id: 'linked-1', title: '45-Degree Key Light Trick' });
    const linkedPost = makePost({ linkedScriptId: 'linked-1', contextSource: 'linked_script' });
    const evalScript = evaluateReelContextStatus(linkedPost, [linkedScript], []);
    assert.equal(evalScript.hasRichContext, true);
    assert.equal(evalScript.badgeLabel, 'Script Linked');

    const analysis: VideoAnalysisResult = {
      id: 'va-1',
      fileName: 'reel-DgdyVJwSta_.mp4',
      analyzedAt: '2026-12-05T12:00:00Z',
      summary: 'High-contrast studio lighting demo with rapid 1.4s cuts.',
      estimatedDuration: '0:42',
      overallScoreWhyItWorked: 'Visual transformation in first 1.8s hooks viewers immediately.',
      hookDeconstruction: {
        visualHook: 'Switches off ceiling lamp in frame 1',
        spokenHook: 'Your B-roll looks flat because of this light.',
        onScreenTextStyle: 'Bold uppercase white sans centered',
        audioAndSfxHook: 'Sharp switch click + sub drop',
      },
      pacingAndEditing: {
        averageCutCadence: '1.5s',
        bRollRatio: '40%',
        cameraAndLighting: 'Key light 45 deg, eye-level medium close-up',
        soundDesignAndMusic: 'Crisp room click into warm ambient bed',
        retentionTriggers: ['Instant visual proof', 'Light-switch loop'],
      },
      shotByShot: [],
      brandAdaptationChecklist: [],
      adaptedIdeas: [],
    };
    const analyzedPost = makePost({ attachedAnalysisId: 'va-1', contextSource: 'video_analysis' });
    const evalVideo = evaluateReelContextStatus(analyzedPost, [], [analysis]);
    assert.equal(evalVideo.hasRichContext, true);
    assert.equal(evalVideo.badgeLabel, 'Video Analyzed');

    const prompt = buildContextAwareDissectionPrompt({
      kind: 'winner',
      reel: linkedPost,
      displayTitle: '45-Degree Key Light Trick',
      permalink: 'https://www.instagram.com/reel/DgdyVJwSta_/',
      views: 18400,
      medianMultiplier: 3.1,
      metricLabel: '18.4K views (3.1x median)',
      postedDate: 'Dec 4, 2026',
      context: evalScript,
    });
    assert.ok(prompt.includes('45-Degree Key Light Trick'));
    assert.ok(prompt.includes('https://www.instagram.com/reel/DgdyVJwSta_/'));
    assert.ok(prompt.includes('18,400 (3.1x median)'));
    assert.ok(prompt.includes('Your B-roll looks flat because you lit the whole room.'));
  });

  it('detectPulseOutlierInsight returns human-readable title, case-sensitive permalink, and context state', () => {
    const snapshot = makeSnapshot([
      makePost({ shortcode: 'DgdyVJwSta_', viewCount: 24000, caption: '' }),
      makePost({ shortcode: 'AbCdEf12345', viewCount: 4000, caption: 'Baseline reel 1' }),
      makePost({ shortcode: 'XyZaBc67890', viewCount: 5000, caption: 'Baseline reel 2' }),
    ]);

    const insight = detectPulseOutlierInsight(snapshot, [], []);
    assert.ok(insight);
    assert.equal(insight.kind, 'winner');
    assert.equal(insight.permalink, 'https://www.instagram.com/reel/DgdyVJwSta_/');
    assert.ok(!insight.displayTitle.toUpperCase().includes('DGDYVJWSTA_'));
    assert.equal(insight.context.hasRichContext, false);
    assert.equal(insight.context.badgeLabel, 'Needs Context');
  });
});

describe('Pulse Context Persistence & Cloud Hydration', () => {
  it('updates Reel title permanently via applyReelContextToPulseState and preserves context across re-syncs', () => {
    const baseSnapshot = makeSnapshot([makePost({ shortcode: 'DgdyVJwSta_', caption: '' })]);

    const initialState: InstagramDailyPulseState = {
      instagramUrlOrHandle: 'youtumaxapp',
      autoSyncDaily: true,
      timelineWindow: '30d',
      lastSyncedDateKey: '2026-12-05',
      latestSnapshot: baseSnapshot,
      latestAnalysis: null,
      history: [baseSnapshot],
      scheduledReminderIds: [],
      droppedSuggestionIds: [],
      manualVerifiedViews: {},
    };

    const record = buildReelContextRecordFromPost(baseSnapshot.recentPosts[0], {
      customTitle: 'Why Overhead Lights Ruin Reels',
      attachedHookSummary: 'I killed the overhead lamp at 0:01 and switched to a side softbox.',
      contextSource: 'manual_summary',
    });

    const withContext = applyReelContextToPulseState(initialState, record);
    const updatedPost = withContext.latestSnapshot!.recentPosts[0];
    assert.equal(getReelDisplayTitle(updatedPost, []), 'Why Overhead Lights Ruin Reels');
    assert.equal(evaluateReelContextStatus(updatedPost, [], []).hasRichContext, true);

    // Simulate a fresh sync returning raw shortcode post without context
    const freshSnapshot = makeSnapshot(
      [makePost({ shortcode: 'DgdyVJwSta_', viewCount: 21500, caption: '' })],
      { dateKey: '2026-12-06', syncedAt: '2026-12-06T10:00:00Z' }
    );
    const dummyAnalysis: InstagramPulseAnalysis = {
      executiveSummary: 'Views climbed strongly.',
      weeklyPatterns: ['Lighting contrast hooks outperform baseline'],
      reminders: [],
      boardSuggestions: [],
    };

    const afterResync = mergeDailyPulseResult(withContext, freshSnapshot, dummyAnalysis);
    const resyncedPost = afterResync.latestSnapshot!.recentPosts[0];
    assert.equal(resyncedPost.viewCount, 21500);
    assert.equal(resyncedPost.customTitle, 'Why Overhead Lights Ruin Reels');
    assert.equal(
      resyncedPost.attachedHookSummary,
      'I killed the overhead lamp at 0:01 and switched to a side softbox.'
    );
    assert.equal(resyncedPost.permalink, 'https://www.instagram.com/reel/DgdyVJwSta_/');

    // Also verify cloud hydration restores context onto a fresh unattached state
    const hydrated = mergeCloudReelContextsIntoPulseState(initialState, [record]);
    assert.equal(
      getReelDisplayTitle(hydrated.latestSnapshot!.recentPosts[0], []),
      'Why Overhead Lights Ruin Reels'
    );
  });
});
