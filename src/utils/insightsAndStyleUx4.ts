import type { CreatorProfileRecord } from '../types/creatorPersonalization.ts';
import type { GlobalReelItem } from '../types/reelsFeed.ts';
import type { CreatorProfile } from './onboardingUtils.ts';
import type { InstagramPulsePost } from './instagramPulseUtils.ts';
import { buildPulseReelGlobalItem, getPulsePostDisplayTitle } from './pulseAnalytics.ts';

export interface ReelBaselineComparison {
  post: InstagramPulsePost;
  views: number | null;
  multiplier: number | null;
  status: 'above' | 'below' | 'baseline' | 'unverified';
  badgeLabel: string;
}

export interface InsightsHeroTakeaway {
  hasData: boolean;
  baselineAvgViews: number | null;
  totalReels: number;
  topReel: InstagramPulsePost | null;
  multiplier: number | null;
  multiplierLabel: string | null;
  headline: string;
  subline: string;
  styleUpdatedCue: string | null;
  reelsWithBaseline: ReelBaselineComparison[];
}

export interface StyleSummaryCardItem {
  id: 'niche' | 'voice' | 'works';
  title: 'My Niche' | 'My Voice' | 'What Works For Me';
  headline: string;
  details: string[];
  badge?: string | null;
}

export interface StyleSummaryResult {
  cards: [StyleSummaryCardItem, StyleSummaryCardItem, StyleSummaryCardItem];
  styleUpdatedCue: string | null;
}

export interface MakeAnotherSeedResult {
  reel: GlobalReelItem;
  initialBrief: {
    answers: Record<string, string>;
    mustIncludeLine?: string;
  };
}

function formatCompactViews(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return '0';
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(1)}K`;
  return String(Math.round(val));
}

function cleanHandle(raw?: string | null): string {
  if (!raw) return '';
  return raw
    .trim()
    .replace(/^https?:\/\/(?:www\.)?instagram\.com\//i, '')
    .replace(/^@+/, '')
    .split(/[/?#]/)[0]
    .trim();
}

/**
 * Computes the single plain-English Level-1 Hero Takeaway and per-Reel baseline
 * comparisons from synced Instagram Reels without fabricating metrics.
 */
export function computeInsightsHeroTakeaway(
  reels: readonly InstagramPulsePost[]
): InsightsHeroTakeaway {
  const safeReels = Array.isArray(reels) ? reels : [];
  if (safeReels.length === 0) {
    return {
      hasData: false,
      baselineAvgViews: null,
      totalReels: 0,
      topReel: null,
      multiplier: null,
      multiplierLabel: null,
      headline: 'Connect Instagram to see which Reels outperform your baseline',
      subline:
        'Sync your public Reels to surface your #1 winning pattern, compare every Reel against your average, and auto-update Your Style.',
      styleUpdatedCue: null,
      reelsWithBaseline: [],
    };
  }

  const withViews = safeReels.filter(
    (r) => typeof r.viewCount === 'number' && Number.isFinite(r.viewCount) && r.viewCount > 0
  );

  const baselineAvgViews =
    withViews.length > 0
      ? Math.round(withViews.reduce((acc, r) => acc + (r.viewCount || 0), 0) / withViews.length)
      : null;

  const sortedByPerf = [...safeReels].sort((a, b) => {
    const av = typeof a.viewCount === 'number' && a.viewCount > 0 ? a.viewCount : -1;
    const bv = typeof b.viewCount === 'number' && b.viewCount > 0 ? b.viewCount : -1;
    if (bv !== av) return bv - av;
    return (b.likeCount || 0) - (a.likeCount || 0);
  });

  const topReel = sortedByPerf[0] || null;
  const topViews =
    topReel && typeof topReel.viewCount === 'number' && topReel.viewCount > 0
      ? topReel.viewCount
      : null;

  const multiplier =
    topViews !== null && baselineAvgViews !== null && baselineAvgViews > 0
      ? Number((topViews / baselineAvgViews).toFixed(1))
      : null;

  const multiplierLabel = multiplier !== null ? `${multiplier.toFixed(1)}× baseline` : null;

  const topTitle = topReel ? getPulsePostDisplayTitle(topReel) : 'Your top Reel';

  let headline = '';
  let subline = '';

  if (multiplier !== null && multiplier >= 1.2 && topViews !== null && baselineAvgViews !== null) {
    headline = `Your top Reel hit ${multiplier.toFixed(1)}× your baseline views`;
    subline = `"${topTitle.slice(0, 88)}" reached ${formatCompactViews(topViews)} views vs. your ${formatCompactViews(baselineAvgViews)} channel average across ${safeReels.length} synced Reels.`;
  } else if (topViews !== null && baselineAvgViews !== null) {
    headline = `Your top Reel led at ${formatCompactViews(topViews)} views`;
    subline = `Averaging ${formatCompactViews(baselineAvgViews)} views across ${safeReels.length} synced Reels — remix your strongest angle next.`;
  } else if (topReel) {
    headline = `Your top Reel led with ${formatCompactViews(topReel.likeCount || 0)} likes`;
    subline = `"${topTitle.slice(0, 88)}" stood out across ${safeReels.length} synced Reels. Sync or verify views to unlock exact baseline multipliers.`;
  }

  const reelsWithBaseline: ReelBaselineComparison[] = safeReels.map((post) => {
    const views =
      typeof post.viewCount === 'number' && Number.isFinite(post.viewCount) && post.viewCount > 0
        ? post.viewCount
        : null;
    if (views === null || baselineAvgViews === null || baselineAvgViews <= 0) {
      return {
        post,
        views,
        multiplier: null,
        status: 'unverified',
        badgeLabel: views !== null ? `${formatCompactViews(views)} views` : 'Unverified views',
      };
    }
    const ratio = Number((views / baselineAvgViews).toFixed(1));
    if (ratio >= 1.15) {
      return {
        post,
        views,
        multiplier: ratio,
        status: 'above',
        badgeLabel: `${ratio.toFixed(1)}× Above Avg`,
      };
    }
    if (ratio <= 0.85) {
      return {
        post,
        views,
        multiplier: ratio,
        status: 'below',
        badgeLabel: `${ratio.toFixed(1)}× Below Avg`,
      };
    }
    return {
      post,
      views,
      multiplier: ratio,
      status: 'baseline',
      badgeLabel: `${ratio.toFixed(1)}× On Avg`,
    };
  });

  return {
    hasData: true,
    baselineAvgViews,
    totalReels: safeReels.length,
    topReel,
    multiplier,
    multiplierLabel,
    headline,
    subline,
    styleUpdatedCue: 'Style updated from your top Reel ✓',
    reelsWithBaseline,
  };
}

export interface BuildStyleSummaryCardsInput {
  creatorProfile?: Partial<CreatorProfile> | null;
  profileRecord?: Partial<CreatorProfileRecord> | null;
  voiceToneSummary?: string | null;
  syncedReels?: readonly InstagramPulsePost[];
  savedScriptsCount?: number;
}

/**
 * Extracts 3 plain-English summary cards for the Level-1 "Your Style" screen
 * from real Creator Profile / DNA + synced Reels without inventing fake stats.
 */
export function buildStyleSummaryCards(
  input: BuildStyleSummaryCardsInput
): StyleSummaryResult {
  const { creatorProfile, profileRecord, voiceToneSummary, syncedReels = [], savedScriptsCount = 0 } =
    input;

  const personalization = profileRecord?.personalization;
  const identity = personalization?.identityVoice;
  const gear = personalization?.gearFormat;

  const nicheLabel =
    profileRecord?.niche?.trim() ||
    creatorProfile?.radarProfile?.nicheLabel?.trim() ||
    creatorProfile?.aiContext?.nicheLabel?.trim() ||
    creatorProfile?.niche?.trim() ||
    '';

  const audience =
    creatorProfile?.brandIdentity?.targetAudience?.trim() ||
    creatorProfile?.brandVoiceStyle?.targetAudience?.trim() ||
    '';

  const handle = cleanHandle(
    profileRecord?.instagramHandle || creatorProfile?.instagramHandle || ''
  );

  const topicTags = (creatorProfile?.radarProfile?.interestTags || [])
    .map((t: string) => String(t || '').trim())
    .filter(Boolean)
    .slice(0, 3);

  const nicheCard: StyleSummaryCardItem = {
    id: 'niche',
    title: 'My Niche',
    headline: nicheLabel || 'Add your niche in Tune AI Memory',
    details: [
      audience ? `Audience: ${audience}` : null,
      handle ? `Instagram: @${handle}` : null,
      topicTags.length > 0 ? `Core topics: ${topicTags.join(' · ')}` : null,
    ].filter((x): x is string => Boolean(x)),
    badge: nicheLabel ? 'Active' : 'Needs setup',
  };
  if (nicheCard.details.length === 0) {
    nicheCard.details.push('Used to rank Explore outliers and tailor script angles.');
  }

  const tone =
    voiceToneSummary?.trim() ||
    creatorProfile?.brandIdentity?.toneOfVoice?.trim() ||
    creatorProfile?.aiContext?.voiceDnaSummary?.trim() ||
    '';

  const wpm = gear?.speakingPaceWpm;
  const paceLabel =
    wpm === 175
      ? 'Fast cadence (175 wpm)'
      : wpm === 125
        ? 'Measured cadence (125 wpm)'
        : wpm === 150
          ? 'Balanced cadence (150 wpm)'
          : null;

  const tabooWords = (identity?.tabooWords || [])
    .map((w) => String(w || '').trim())
    .filter(Boolean);

  const voiceCard: StyleSummaryCardItem = {
    id: 'voice',
    title: 'My Voice',
    headline: tone ? tone.slice(0, 90) : 'Natural, direct creator voice',
    details: [
      paceLabel,
      identity?.contentOutputLanguage
        ? `Language: ${identity.contentOutputLanguage}`
        : null,
      tabooWords.length > 0
        ? `Avoiding ${tabooWords.length} clichés (${tabooWords.slice(0, 3).join(', ')})`
        : 'No banned clichés configured yet',
    ].filter((x): x is string => Boolean(x)),
    badge: tone ? 'Matched' : 'Default',
  };

  const insights = computeInsightsHeroTakeaway(syncedReels);
  const worksDetails: string[] = [];
  if (insights.hasData && insights.topReel) {
    const topTitle = getPulsePostDisplayTitle(insights.topReel);
    worksDetails.push(
      `Top Reel: "${topTitle.slice(0, 72)}"${
        insights.multiplierLabel ? ` (${insights.multiplierLabel})` : ''
      }`
    );
    if (insights.baselineAvgViews !== null) {
      worksDetails.push(
        `Channel baseline: ${formatCompactViews(insights.baselineAvgViews)} avg views across ${insights.totalReels} Reels`
      );
    }
  } else {
    worksDetails.push(
      'Sync your Instagram channel in Insights to auto-learn your best performing hooks & formats.'
    );
  }
  if (savedScriptsCount > 0) {
    worksDetails.push(
      `${savedScriptsCount} ${savedScriptsCount === 1 ? 'draft' : 'drafts'} informing your structure memory`
    );
  }

  const worksCard: StyleSummaryCardItem = {
    id: 'works',
    title: 'What Works For Me',
    headline:
      insights.hasData && insights.multiplierLabel
        ? `Winners peak at ${insights.multiplierLabel}`
        : insights.hasData
          ? `${insights.totalReels} synced Reels guiding your style`
          : 'Auto-learns from your top Reels',
    details: worksDetails,
    badge: insights.styleUpdatedCue ? 'Synced' : null,
  };

  return {
    cards: [nicheCard, voiceCard, worksCard],
    styleUpdatedCue: insights.styleUpdatedCue,
  };
}

/**
 * Builds the closed-loop pre-seed payload for "Make Another Like This ->"
 * so clicking a winning Reel in Insights opens ScriptBriefInterviewModal pre-filled
 * with that winning Reel's topic, hook, and structure.
 */
export function buildMakeAnotherSeed(
  post: InstagramPulsePost,
  handle?: string | null,
  baselineMultiplier?: number | null
): MakeAnotherSeedResult {
  const safeHandle = cleanHandle(handle) || 'my_channel';
  const reel = buildPulseReelGlobalItem(post, safeHandle, baselineMultiplier ?? null);
  const displayTitle = getPulsePostDisplayTitle(post);
  const rawHook =
    (post.attachedHookSummary || '').trim() ||
    (post.caption || '')
      .split(/\n+/)[0]
      ?.trim()
      .slice(0, 140) ||
    displayTitle;

  const angleLine =
    typeof baselineMultiplier === 'number' && baselineMultiplier >= 1.2
      ? `Follow-up sequel to my ${baselineMultiplier.toFixed(1)}× winning Reel: "${displayTitle}"`
      : `Fresh sequel built on my winning Reel: "${displayTitle}"`;

  return {
    reel,
    initialBrief: {
      answers: {
        subject: displayTitle,
        hook_angle: angleLine,
      },
      mustIncludeLine: rawHook.slice(0, 180),
    },
  };
}
