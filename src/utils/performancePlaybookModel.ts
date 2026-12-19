import type { PerformanceOutcome, ScriptBlueprint, ScriptPerformanceLog } from '../types/script';

export type HookPatternLabel =
  | 'Contrarian Take'
  | 'Mistake / Warning'
  | 'How-To / Framework'
  | 'Story / Proof'
  | 'Direct Question'
  | 'Curiosity Gap'
  | 'General Opener';

export interface LoggedScriptPerformanceItem {
  script: ScriptBlueprint;
  log: ScriptPerformanceLog;
  hookPattern: HookPatternLabel;
  hookText: string;
  formatLabel: string;
  views: number;
  saves: number;
  shares: number;
  followersGained: number;
}

export interface HookLeaderboardEntry {
  pattern: HookPatternLabel;
  count: number;
  breakoutCount: number;
  breakoutRatePct: number;
  avgViews: number;
  totalViews: number;
  totalFollowers: number;
  totalSaves: number;
  liftVsBaselinePct: number;
  topHookExample: string;
}

export interface FormatLeaderboardEntry {
  formatLabel: string;
  count: number;
  breakoutCount: number;
  breakoutRatePct: number;
  avgViews: number;
  totalViews: number;
  totalFollowers: number;
  totalSaves: number;
}

export interface PerformancePlaybookAnalytics {
  loggedCount: number;
  breakoutCount: number;
  solidCount: number;
  flopCount: number;
  breakoutRatePct: number;
  totalViews: number;
  avgViews: number;
  totalFollowers: number;
  totalSaves: number;
  totalShares: number;
  hookLeaderboard: HookLeaderboardEntry[];
  formatLeaderboard: FormatLeaderboardEntry[];
  topBreakouts: LoggedScriptPerformanceItem[];
  recentGuardrails: LoggedScriptPerformanceItem[];
  pendingCheckinScripts: ScriptBlueprint[];
  synthesizedTakeaways: string[];
}

export const QUICK_CHECKIN_LESSON_CHIPS: Record<
  Exclude<PerformanceOutcome, 'untested'>,
  readonly string[]
> = {
  banger: [
    'Sharp contrarian hook held attention past 3s',
    'Visual pattern interrupt in the first frame drove replays',
    'Clear step-by-step payoff boosted saves',
    'Short punchy sentences improved watch-through rate',
  ],
  solid: [
    'Core topic resonated; hook could hit harder',
    'Good save rate, try tighter pacing in the middle',
    'Strong CTA conversion for niche audience',
    'Solid baseline — test a bolder opening frame next',
  ],
  flop: [
    'Opening felt too slow or generic',
    'Too much setup before showing the payoff',
    'Topic was too broad for core audience',
    'Visual framing lacked contrast in the first 2 seconds',
  ],
};

export function formatCompactMetric(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  const rounded = Math.round(value);
  if (rounded >= 1_000_000) {
    return `${(rounded / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (rounded >= 1_000) {
    const decimals = rounded >= 10_000 ? 0 : 1;
    return `${(rounded / 1_000).toFixed(decimals).replace(/\.0$/, '')}K`;
  }
  return String(rounded);
}

export function extractPrimaryHookText(script: ScriptBlueprint): string {
  const timeline = Array.isArray(script.timeline) ? script.timeline : [];
  const hookBeat =
    timeline.find((beat) => /hook|open|intro/i.test(beat.section || '')) || timeline[0];

  if (hookBeat) {
    const candidate =
      hookBeat.spokenScript ||
      hookBeat.voiceover ||
      hookBeat.onScreenText ||
      hookBeat.visualCue ||
      '';
    if (candidate.trim()) return candidate.trim();
  }

  const firstSectionLine = script.sections?.[0]?.spoken_line?.trim();
  if (firstSectionLine) return firstSectionLine;

  const firstFullLine = script.full_spoken_script
    ?.split(/[\n.!?]+/)
    .map((line) => line.trim())
    .find(Boolean);
  if (firstFullLine) return firstFullLine;

  const firstTextHook = script.textHooks?.[0]?.text?.trim();
  if (firstTextHook) return firstTextHook;

  return (script.title || '').trim();
}

export function getScriptFormatLabel(script: ScriptBlueprint): string {
  const rawFormat = script.productionFormat || script.format || '';
  switch (rawFormat) {
    case 'talking_head':
      return 'Talking Head';
    case 'voiceover_broll':
      return 'Voiceover + B-Roll';
    case 'hybrid':
      return 'Hybrid Format';
    case 'cinematic_visual':
    case 'cinematic_shot_list':
      return 'Cinematic Visual';
    case 'text_over_broll':
      return 'Text over B-Roll';
    case 'custom_plan':
      return 'Custom Plan';
    default:
      return 'Short-Form Video';
  }
}

export function classifyScriptHookPattern(script: ScriptBlueprint): HookPatternLabel {
  const text = extractPrimaryHookText(script);
  if (!text) return 'General Opener';

  if (
    /\b(unpopular opinion|everyone thinks|most (creators|people) (think|get)|truth about|actually wrong|lie you|myth|nobody talks about|contrarian)\b/i.test(
      text
    )
  ) {
    return 'Contrarian Take';
  }

  if (/\b(stop |mistake|warning|never |don['’]t |avoid |ruining|killing|biggest error|worst)\b/i.test(text)) {
    return 'Mistake / Warning';
  }

  if (
    /\b(\d+\s*(steps?|ways?|tips?|rules?|habits?|things?|secrets?|lessons?|hacks?|frameworks?)|how to|framework|blueprint|checklist|formula|guide)\b/i.test(
      text
    )
  ) {
    return 'How-To / Framework';
  }

  if (
    /\b(i (tested|tried|spent|built|grew|went|asked|filmed|posted|learned)|last (week|month|year)|after \d+|in \d+ days|case study|beat the rest|here['’]s what happened)\b/i.test(
      text
    )
  ) {
    return 'Story / Proof';
  }

  if (
    /\?\s*$|^(why|how|what|when|where|have you|do you|did you|are you|can you|would you|should you)\b/i.test(
      text
    )
  ) {
    return 'Direct Question';
  }

  if (
    /\b(watch what|secret|you won['’]t believe|wait until|before you|nobody knows|hidden|twist|here['’]s why|the real reason|look at)\b/i.test(
      text
    )
  ) {
    return 'Curiosity Gap';
  }

  return 'General Opener';
}

function toSafeMetric(val: number | undefined): number {
  return typeof val === 'number' && Number.isFinite(val) && val > 0 ? Math.round(val) : 0;
}

function isLoggedOutcome(outcome: PerformanceOutcome | undefined): outcome is 'banger' | 'solid' | 'flop' {
  return outcome === 'banger' || outcome === 'solid' || outcome === 'flop';
}

function getPendingStagePriority(stage: ScriptBlueprint['productionStage']): number {
  switch (stage) {
    case 'posted':
      return 3;
    case 'edited':
      return 2;
    case 'shot':
      return 1;
    default:
      return 0;
  }
}

export function computePerformancePlaybookAnalytics(
  scripts: ScriptBlueprint[]
): PerformancePlaybookAnalytics {
  const loggedItems: LoggedScriptPerformanceItem[] = [];
  const pendingCandidates: ScriptBlueprint[] = [];

  for (const script of scripts) {
    const log = script.performanceLog;
    if (log && isLoggedOutcome(log.outcome)) {
      loggedItems.push({
        script,
        log,
        hookPattern: classifyScriptHookPattern(script),
        hookText: extractPrimaryHookText(script),
        formatLabel: getScriptFormatLabel(script),
        views: toSafeMetric(log.views),
        saves: toSafeMetric(log.saves),
        shares: toSafeMetric(log.shares),
        followersGained: toSafeMetric(log.followersGained),
      });
    } else if (getPendingStagePriority(script.productionStage) > 0) {
      pendingCandidates.push(script);
    }
  }

  const loggedCount = loggedItems.length;
  let breakoutCount = 0;
  let solidCount = 0;
  let flopCount = 0;
  let totalViews = 0;
  let viewsSampleCount = 0;
  let totalFollowers = 0;
  let totalSaves = 0;
  let totalShares = 0;

  for (const item of loggedItems) {
    if (item.log.outcome === 'banger') breakoutCount += 1;
    else if (item.log.outcome === 'solid') solidCount += 1;
    else if (item.log.outcome === 'flop') flopCount += 1;

    if (item.views > 0) {
      totalViews += item.views;
      viewsSampleCount += 1;
    }
    totalFollowers += item.followersGained;
    totalSaves += item.saves;
    totalShares += item.shares;
  }

  const breakoutRatePct = loggedCount > 0 ? Math.round((breakoutCount / loggedCount) * 100) : 0;
  const avgViews = viewsSampleCount > 0 ? Math.round(totalViews / viewsSampleCount) : 0;

  const hookBuckets = new Map<
    HookPatternLabel,
    {
      count: number;
      breakoutCount: number;
      totalViews: number;
      viewsSampleCount: number;
      totalFollowers: number;
      totalSaves: number;
      bestViews: number;
      topHookExample: string;
    }
  >();

  const formatBuckets = new Map<
    string,
    {
      count: number;
      breakoutCount: number;
      totalViews: number;
      viewsSampleCount: number;
      totalFollowers: number;
      totalSaves: number;
    }
  >();

  for (const item of loggedItems) {
    const hBucket = hookBuckets.get(item.hookPattern) || {
      count: 0,
      breakoutCount: 0,
      totalViews: 0,
      viewsSampleCount: 0,
      totalFollowers: 0,
      totalSaves: 0,
      bestViews: -1,
      topHookExample: item.hookText,
    };
    hBucket.count += 1;
    if (item.log.outcome === 'banger') hBucket.breakoutCount += 1;
    if (item.views > 0) {
      hBucket.totalViews += item.views;
      hBucket.viewsSampleCount += 1;
    }
    hBucket.totalFollowers += item.followersGained;
    hBucket.totalSaves += item.saves;
    if (item.views > hBucket.bestViews && item.hookText) {
      hBucket.bestViews = item.views;
      hBucket.topHookExample = item.hookText;
    }
    hookBuckets.set(item.hookPattern, hBucket);

    const fBucket = formatBuckets.get(item.formatLabel) || {
      count: 0,
      breakoutCount: 0,
      totalViews: 0,
      viewsSampleCount: 0,
      totalFollowers: 0,
      totalSaves: 0,
    };
    fBucket.count += 1;
    if (item.log.outcome === 'banger') fBucket.breakoutCount += 1;
    if (item.views > 0) {
      fBucket.totalViews += item.views;
      fBucket.viewsSampleCount += 1;
    }
    fBucket.totalFollowers += item.followersGained;
    fBucket.totalSaves += item.saves;
    formatBuckets.set(item.formatLabel, fBucket);
  }

  const hookLeaderboard: HookLeaderboardEntry[] = Array.from(hookBuckets.entries())
    .map(([pattern, bucket]) => {
      const entryAvgViews =
        bucket.viewsSampleCount > 0 ? Math.round(bucket.totalViews / bucket.viewsSampleCount) : 0;
      const liftVsBaselinePct =
        avgViews > 0 && entryAvgViews > 0
          ? Math.round(((entryAvgViews - avgViews) / avgViews) * 100)
          : 0;
      return {
        pattern,
        count: bucket.count,
        breakoutCount: bucket.breakoutCount,
        breakoutRatePct: Math.round((bucket.breakoutCount / bucket.count) * 100),
        avgViews: entryAvgViews,
        totalViews: bucket.totalViews,
        totalFollowers: bucket.totalFollowers,
        totalSaves: bucket.totalSaves,
        liftVsBaselinePct,
        topHookExample: bucket.topHookExample,
      };
    })
    .sort((a, b) => {
      if (b.avgViews !== a.avgViews) return b.avgViews - a.avgViews;
      if (b.breakoutRatePct !== a.breakoutRatePct) return b.breakoutRatePct - a.breakoutRatePct;
      return b.count - a.count;
    });

  const formatLeaderboard: FormatLeaderboardEntry[] = Array.from(formatBuckets.entries())
    .map(([formatLabel, bucket]) => ({
      formatLabel,
      count: bucket.count,
      breakoutCount: bucket.breakoutCount,
      breakoutRatePct: Math.round((bucket.breakoutCount / bucket.count) * 100),
      avgViews:
        bucket.viewsSampleCount > 0 ? Math.round(bucket.totalViews / bucket.viewsSampleCount) : 0,
      totalViews: bucket.totalViews,
      totalFollowers: bucket.totalFollowers,
      totalSaves: bucket.totalSaves,
    }))
    .sort((a, b) => {
      if (b.avgViews !== a.avgViews) return b.avgViews - a.avgViews;
      if (b.breakoutRatePct !== a.breakoutRatePct) return b.breakoutRatePct - a.breakoutRatePct;
      return b.count - a.count;
    });

  const topBreakouts = loggedItems
    .filter((item) => item.log.outcome === 'banger')
    .sort((a, b) => {
      if (b.views !== a.views) return b.views - a.views;
      return (b.log.loggedAt || '').localeCompare(a.log.loggedAt || '');
    });

  const recentGuardrails = loggedItems
    .filter((item) => item.log.outcome === 'flop')
    .sort((a, b) => (b.log.loggedAt || '').localeCompare(a.log.loggedAt || ''));

  const pendingCheckinScripts = pendingCandidates.sort((a, b) => {
    const pDiff =
      getPendingStagePriority(b.productionStage) - getPendingStagePriority(a.productionStage);
    if (pDiff !== 0) return pDiff;
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });

  const synthesizedTakeaways: string[] = [];
  if (hookLeaderboard.length > 0) {
    const bestHook = hookLeaderboard[0];
    const viewsPart =
      bestHook.avgViews > 0 ? ` (${formatCompactMetric(bestHook.avgViews)} avg views` : ' (';
    const hitPart =
      bestHook.avgViews > 0
        ? `, ${bestHook.breakoutRatePct}% breakout)`
        : `${bestHook.breakoutRatePct}% breakout rate)`;
    synthesizedTakeaways.push(
      `Lead with ${bestHook.pattern} hooks${viewsPart}${hitPart} — your top opener pattern.`
    );
  }
  if (formatLeaderboard.length > 0) {
    const bestFormat = formatLeaderboard[0];
    synthesizedTakeaways.push(
      bestFormat.totalFollowers > 0
        ? `${bestFormat.formatLabel} leads growth with +${formatCompactMetric(bestFormat.totalFollowers)} followers across ${bestFormat.count} logged ${bestFormat.count === 1 ? 'post' : 'posts'}.`
        : `${bestFormat.formatLabel} is your strongest format (${bestFormat.breakoutRatePct}% breakout rate).`
    );
  }
  if (recentGuardrails.length > 0) {
    const latestFlop = recentGuardrails[0];
    const reason = latestFlop.log.lesson?.trim()
      ? `: "${latestFlop.log.lesson.trim()}"`
      : ` (${latestFlop.hookPattern} openers underperformed).`;
    synthesizedTakeaways.push(`Guardrail from underperformers${reason}`);
  }

  return {
    loggedCount,
    breakoutCount,
    solidCount,
    flopCount,
    breakoutRatePct,
    totalViews,
    avgViews,
    totalFollowers,
    totalSaves,
    totalShares,
    hookLeaderboard,
    formatLeaderboard,
    topBreakouts,
    recentGuardrails,
    pendingCheckinScripts,
    synthesizedTakeaways,
  };
}
