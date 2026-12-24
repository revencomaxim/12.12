/**
 * Pure Tracked Channels Competitor Intelligence Engine.
 * - Bulletproof Instagram handle normalization across VideoRadar cards, filters, and watchlist.
 * - 1-Screen Channel X-Ray Audit (median views, breakout ratio, winning format, sweet-spot duration, recurring hooks).
 * - Cross-Channel "Try This Next" suggestions with gap analysis vs the user's own Channel Pulse reels.
 */

import { formatVideoFormatBadgeLabel } from './videoRadarFormats.ts';
import type { TranslationParams } from '../i18n/i18nEngine.ts';
import type { UiLanguage } from '../i18n/supportedLanguages.ts';

export { formatVideoFormatBadgeLabel };

export interface TrackedIntelligenceI18nOpts {
  uiLanguage?: UiLanguage | string;
  t?: (key: string, params?: TranslationParams, fallback?: string) => string;
}

function trIntel(
  opts: TrackedIntelligenceI18nOpts | undefined,
  key: string,
  fallback: string,
  params?: TranslationParams
): string {
  if (opts?.t) {
    const out = opts.t(key, params, fallback);
    if (out && out !== key) return out;
  }
  if (!params) return fallback;
  return fallback.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (m, k: string) =>
    Object.prototype.hasOwnProperty.call(params, k) ? String(params[k]) : m
  );
}

export interface TrackedIntelligenceReel {
  shortcode: string;
  creator_handle?: string | null;
  creator_name?: string | null;
  caption?: string | null;
  title?: string | null;
  hook_text?: string | null;
  transcript?: string | null;
  views?: number | null;
  likes?: number | null;
  comments?: number | null;
  outlier_score?: number | null;
  engagement_rate?: number | null;
  duration_seconds?: number | null;
  video_duration?: number | null;
  format_tag?: string | null;
  video_format?: string | null;
  ai_format?: string | null;
  posted_at?: string | null;
  created_at?: string | null;
  instagram_url?: string | null;
  thumb_r2_url?: string | null;
  thumb_proxy_url?: string | null;
  thumb_url?: string | null;
  deep_analysis_json?: object | null;
}

export interface TrackedChannelLike {
  handle?: string | null;
  creator_handle?: string | null;
  username?: string | null;
  is_tracked?: boolean | null;
}

export interface TrackedChannelAudit<T extends TrackedIntelligenceReel = TrackedIntelligenceReel> {
  handle: string;
  reelCount: number;
  medianViews: number;
  avgViews: number;
  maxOutlierMultiplier: number;
  outlierCount: number;
  breakoutRatioPct: number;
  winningFormat: string | null;
  winningFormatAvgMultiplier: number | null;
  sweetSpotDuration: string | null;
  recurringHooks: string[];
  topBreakoutReels: Array<{
    reel: T;
    multiplier: number;
    views: number;
  }>;
}

export interface CrossChannelSuggestion<T extends TrackedIntelligenceReel = TrackedIntelligenceReel> {
  id: string;
  title: string;
  reason: string;
  patternTag: string;
  avgMultiplier: number;
  creatorHandles: string[];
  isPulseGap: boolean;
  exampleReel: T;
}

export interface UserPulseReelLike {
  caption?: string | null;
  title?: string | null;
  hook?: string | null;
  format?: string | null;
  views?: number | null;
}

const RESERVED_IG_SEGMENTS = new Set([
  'unknown',
  'reel',
  'reels',
  'p',
  'tv',
  'stories',
  'explore',
  'accounts',
  'direct',
  'about',
  'developer',
]);

/**
 * Canonicalizes any Instagram handle, @handle, or profile URL into a bare lowercase username.
 * Returns empty string for invalid/placeholder values.
 */
export function normalizeInstagramHandle(raw?: string | null): string {
  if (typeof raw !== 'string') return '';
  let value = raw.trim();
  if (!value) return '';

  // Extract handle from full Instagram URL if present
  const urlMatch = value.match(
    /(?:https?:\/\/)?(?:www\.)?instagram\.com\/([^/?#\s]+)/i
  );
  if (urlMatch && urlMatch[1]) {
    value = urlMatch[1];
  }

  // Strip query/hash/trailing path segments and leading @ symbols
  value = value.split(/[/?#\s]/)[0] || '';
  value = value.replace(/^@+/, '').trim().toLowerCase();

  if (!value || RESERVED_IG_SEGMENTS.has(value)) return '';
  // Instagram usernames allow letters, digits, periods, underscores (1..30 chars)
  const cleaned = value.replace(/[^a-z0-9._]/g, '');
  if (!cleaned || RESERVED_IG_SEGMENTS.has(cleaned)) return '';
  return cleaned;
}

/**
 * Builds a normalized Set<string> from mixed handle strings or creator objects.
 */
export function buildTrackedHandleSet(
  trackedChannels: ReadonlyArray<string | TrackedChannelLike | null | undefined>
): Set<string> {
  const set = new Set<string>();
  for (const item of trackedChannels) {
    if (!item) continue;
    if (typeof item === 'string') {
      const norm = normalizeInstagramHandle(item);
      if (norm) set.add(norm);
      continue;
    }
    if (item.is_tracked === false) continue;
    const rawHandle = item.handle ?? item.creator_handle ?? item.username ?? '';
    const norm = normalizeInstagramHandle(rawHandle);
    if (norm) set.add(norm);
  }
  return set;
}

/**
 * Checks whether a creator handle is tracked against a normalized tracked Set.
 */
export function isCreatorTracked(
  handle: string | null | undefined,
  trackedSet: ReadonlySet<string>
): boolean {
  const norm = normalizeInstagramHandle(handle);
  if (!norm || trackedSet.size === 0) return false;
  return trackedSet.has(norm);
}

function getSafeNumber(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

function resolveReelFormatLabel(reel: TrackedIntelligenceReel): string | null {
  const deep = (reel.deep_analysis_json ?? null) as Record<string, unknown> | null;
  const raw =
    reel.format_tag ||
    reel.video_format ||
    reel.ai_format ||
    (typeof deep?.format === 'string' ? deep.format : '') ||
    '';
  return formatVideoFormatBadgeLabel(raw);
}

function resolveReelDurationSec(reel: TrackedIntelligenceReel): number {
  return getSafeNumber(reel.duration_seconds ?? reel.video_duration);
}

function formatDurationBucket(durationSec: number, opts?: TrackedIntelligenceI18nOpts): string {
  if (durationSec <= 0) return '';
  if (durationSec < 15) return trIntel(opts, 'explore:trackedIntel.durationUnder15', 'Under 15s');
  if (durationSec < 25) return trIntel(opts, 'explore:trackedIntel.duration15To25', '15–25s');
  if (durationSec < 40) return trIntel(opts, 'explore:trackedIntel.duration25To40', '25–40s');
  if (durationSec < 60) return trIntel(opts, 'explore:trackedIntel.duration40To60', '40–60s');
  return trIntel(opts, 'explore:trackedIntel.duration60Plus', '60s+');
}

interface HookPatternRule {
  id: string;
  labelKey: string;
  label: string;
  regex: RegExp;
}

const HOOK_PATTERN_RULES: HookPatternRule[] = [
  {
    id: 'myth_buster',
    labelKey: 'explore:trackedIntel.hookPatterns.mythBuster',
    label: 'Contrarian / Myth-Buster',
    regex:
      /(?:^|[^\p{L}\p{N}])(stop|don'?t|never|wrong|mistake|truth|nobody tells|myth|lie|quit|unpopular|ошибка|миф|перестань|хватит|неправильно|правда|fehler|hör auf|greșeală|nu mai|mit)(?=$|[^\p{L}\p{N}])/iu,
  },
  {
    id: 'before_after',
    labelKey: 'explore:trackedIntel.hookPatterns.beforeAfter',
    label: 'Before vs After Proof',
    regex:
      /(?:^|[^\p{L}\p{N}])(before|after|day\s*1|day\s*\d+|transform|vs\.?|versus|from\s+\$?\d+\s+to|до\s+и\s+после|день\s*\d+|vorher|nachher|înainte|după)(?=$|[^\p{L}\p{N}])/iu,
  },
  {
    id: 'numbered_framework',
    labelKey: 'explore:trackedIntel.hookPatterns.numberedFramework',
    label: 'Numbered Framework',
    regex:
      /(?:^|[^\p{L}\p{N}])(\d+\s+(ways|rules|steps|tips|mistakes|secrets|habits|tools|lessons|things|ошибок|шагов|правил|советов|способов|tipps|regeln|schritte|pași|greșeli)|top\s+\d+|топ\s*\d+|3\s+things)(?=$|[^\p{L}\p{N}])/iu,
  },
  {
    id: 'direct_question',
    labelKey: 'explore:trackedIntel.hookPatterns.directQuestion',
    label: 'Curiosity Question',
    regex:
      /(\?|^(why|how|what if|ever wondered|did you know|почему|как|что если|знали ли|warum|wie|de ce|cum)(?=$|[^\p{L}\p{N}]))/iu,
  },
  {
    id: 'story_pov',
    labelKey: 'explore:trackedIntel.hookPatterns.storyPov',
    label: 'POV / Personal Story',
    regex:
      /(?:^|[^\p{L}\p{N}])(pov:|i tried|i spent|i tested|i quit|my\s+\d+|here'?s how i|storytime|я\s+попробовал|я\s+проверил|моя\s+история|ich habe getestet|am testat)(?=$|[^\p{L}\p{N}])/iu,
  },
  {
    id: 'tactical_tutorial',
    labelKey: 'explore:trackedIntel.hookPatterns.tacticalTutorial',
    label: 'Tactical Breakdown',
    regex:
      /(?:^|[^\p{L}\p{N}])(how to|step[- ]by[- ]step|tutorial|blueprint|workflow|setup|pipeline|exact|разбор|пошагов|туториал|схема|anleitung|ghid|pas cu pas)(?=$|[^\p{L}\p{N}])/iu,
  },
];

export function detectHookPatternsFromText(
  text: string,
  opts?: TrackedIntelligenceI18nOpts
): string[] {
  const sample = String(text || '').trim().slice(0, 320);
  if (!sample) return [];
  const matched: string[] = [];
  for (const rule of HOOK_PATTERN_RULES) {
    if (rule.regex.test(sample)) {
      matched.push(trIntel(opts, rule.labelKey, rule.label));
    }
  }
  return matched;
}

function getReelHookText(reel: TrackedIntelligenceReel): string {
  const deep = (reel.deep_analysis_json ?? null) as Record<string, unknown> | null;
  const deepHook = typeof deep?.hook === 'string' ? deep.hook : '';
  const deepHookType = typeof deep?.hook_type === 'string' ? deep.hook_type : '';
  return [reel.hook_text, deepHook, deepHookType, reel.title, reel.caption, reel.transcript]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join(' · ')
    .slice(0, 400);
}

export function computeReelBreakoutMultiplier(
  reel: TrackedIntelligenceReel,
  channelMedianViews: number
): number {
  const explicit = Number(reel.outlier_score);
  if (Number.isFinite(explicit) && explicit > 0) {
    return Math.round(explicit * 10) / 10;
  }
  const views = getSafeNumber(reel.views);
  if (views > 0 && channelMedianViews > 0) {
    return Math.round((views / channelMedianViews) * 10) / 10;
  }
  return 1;
}

/**
 * Computes a complete 1-Screen Channel X-Ray Audit from cached Reels for a single creator.
 * Safe against empty arrays, null views, or missing durations (never emits NaN).
 */
export function computeTrackedChannelAudit<T extends TrackedIntelligenceReel>(
  channelHandle: string,
  reels: ReadonlyArray<T>,
  opts?: TrackedIntelligenceI18nOpts
): TrackedChannelAudit<T> {
  const handle = normalizeInstagramHandle(channelHandle);
  const channelReels = handle
    ? reels.filter((r) => normalizeInstagramHandle(r.creator_handle) === handle)
    : [...reels];

  if (channelReels.length === 0) {
    return {
      handle: handle || String(channelHandle || '').trim(),
      reelCount: 0,
      medianViews: 0,
      avgViews: 0,
      maxOutlierMultiplier: 0,
      outlierCount: 0,
      breakoutRatioPct: 0,
      winningFormat: null,
      winningFormatAvgMultiplier: null,
      sweetSpotDuration: null,
      recurringHooks: [],
      topBreakoutReels: [],
    };
  }

  const viewNumbers = channelReels.map((r) => getSafeNumber(r.views)).filter((v) => v > 0);
  const medianViews = Math.round(computeMedian(viewNumbers));
  const avgViews =
    viewNumbers.length > 0
      ? Math.round(viewNumbers.reduce((acc, v) => acc + v, 0) / viewNumbers.length)
      : 0;

  const scored = channelReels.map((reel) => ({
    reel,
    views: getSafeNumber(reel.views),
    multiplier: computeReelBreakoutMultiplier(reel, medianViews),
  }));

  scored.sort((a, b) => {
    if (b.multiplier !== a.multiplier) return b.multiplier - a.multiplier;
    return b.views - a.views;
  });

  const outlierItems = scored.filter((item) => item.multiplier >= 2);
  const maxOutlierMultiplier = scored[0]?.multiplier ?? 0;
  const breakoutRatioPct = Math.round((outlierItems.length / channelReels.length) * 100);

  // Winning format weighted by average multiplier (tie-break by count)
  const formatStats = new Map<string, { sumMult: number; count: number }>();
  for (const item of scored) {
    const fmt = resolveReelFormatLabel(item.reel);
    if (!fmt) continue;
    const prev = formatStats.get(fmt) || { sumMult: 0, count: 0 };
    prev.sumMult += item.multiplier;
    prev.count += 1;
    formatStats.set(fmt, prev);
  }
  let winningFormat: string | null = null;
  let winningFormatAvgMultiplier: number | null = null;
  let bestFormatScore = -1;
  for (const [fmt, st] of formatStats.entries()) {
    const avgMult = st.sumMult / st.count;
    const weighted = avgMult * (1 + Math.min(st.count, 5) * 0.12);
    if (weighted > bestFormatScore) {
      bestFormatScore = weighted;
      winningFormat = fmt;
      winningFormatAvgMultiplier = Math.round(avgMult * 10) / 10;
    }
  }

  // Sweet-spot duration from top-half / outlier reels
  const durationPool = outlierItems.length > 0 ? outlierItems : scored.slice(0, Math.max(1, Math.ceil(scored.length / 2)));
  const bucketCounts = new Map<string, { count: number; sumMult: number }>();
  for (const item of durationPool) {
    const sec = resolveReelDurationSec(item.reel);
    const bucket = formatDurationBucket(sec, opts);
    if (!bucket) continue;
    const prev = bucketCounts.get(bucket) || { count: 0, sumMult: 0 };
    prev.count += 1;
    prev.sumMult += item.multiplier;
    bucketCounts.set(bucket, prev);
  }
  let sweetSpotDuration: string | null = null;
  let bestBucketScore = -1;
  for (const [bucket, st] of bucketCounts.entries()) {
    const score = st.sumMult;
    if (score > bestBucketScore) {
      bestBucketScore = score;
      sweetSpotDuration = bucket;
    }
  }

  // Recurring hook patterns across channel reels (outliers weighted 2x)
  const hookCounts = new Map<string, number>();
  for (const item of scored) {
    const patterns = detectHookPatternsFromText(getReelHookText(item.reel), opts);
    const weight = item.multiplier >= 2 ? 2 : 1;
    for (const p of patterns) {
      hookCounts.set(p, (hookCounts.get(p) || 0) + weight);
    }
  }
  const recurringHooks = [...hookCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([label]) => label);

  return {
    handle,
    reelCount: channelReels.length,
    medianViews,
    avgViews,
    maxOutlierMultiplier,
    outlierCount: outlierItems.length,
    breakoutRatioPct,
    winningFormat,
    winningFormatAvgMultiplier,
    sweetSpotDuration,
    recurringHooks,
    topBreakoutReels: scored.slice(0, 4),
  };
}

/**
 * Scans across ALL tracked creators' cached Reels and optionally compares against
 * the user's own Channel Pulse reels to surface 2-3 concrete "Try This Next" plays.
 */
export function computeCrossChannelSuggestions<T extends TrackedIntelligenceReel>(
  trackedHandles: ReadonlyArray<string>,
  allReels: ReadonlyArray<T>,
  userPulseReels?: ReadonlyArray<UserPulseReelLike> | null,
  opts?: TrackedIntelligenceI18nOpts
): CrossChannelSuggestion<T>[] {
  const trackedSet = buildTrackedHandleSet(trackedHandles);
  if (trackedSet.size === 0 || allReels.length === 0) return [];

  const trackedReels = allReels.filter((r) => isCreatorTracked(r.creator_handle, trackedSet));
  if (trackedReels.length === 0) return [];

  // Compute per-creator median so multiplier is accurate even when outlier_score is missing
  const viewsByCreator = new Map<string, number[]>();
  for (const r of trackedReels) {
    const h = normalizeInstagramHandle(r.creator_handle);
    if (!h) continue;
    const v = getSafeNumber(r.views);
    if (v > 0) {
      const arr = viewsByCreator.get(h) || [];
      arr.push(v);
      viewsByCreator.set(h, arr);
    }
  }
  const medianByCreator = new Map<string, number>();
  for (const [h, arr] of viewsByCreator.entries()) {
    medianByCreator.set(h, computeMedian(arr));
  }

  // Detect hook patterns already used in the user's own recent Channel Pulse reels
  const userPulsePatterns = new Set<string>();
  const hasUserPulse = Array.isArray(userPulseReels) && userPulseReels.length > 0;
  if (hasUserPulse) {
    for (const pr of userPulseReels) {
      const txt = [pr.hook, pr.title, pr.caption, pr.format].filter(Boolean).join(' ');
      for (const p of detectHookPatternsFromText(txt, opts)) {
        userPulsePatterns.add(p);
      }
    }
  }

  // Cluster tracked reels by hook pattern (or format fallback)
  interface ClusterAcc {
    patternTag: string;
    items: Array<{ reel: T; handle: string; multiplier: number; views: number }>;
    handles: Set<string>;
  }
  const clusters = new Map<string, ClusterAcc>();

  for (const reel of trackedReels) {
    const handle = normalizeInstagramHandle(reel.creator_handle);
    if (!handle) continue;
    const median = medianByCreator.get(handle) || 0;
    const multiplier = computeReelBreakoutMultiplier(reel, median);
    const views = getSafeNumber(reel.views);
    const patterns = detectHookPatternsFromText(getReelHookText(reel), opts);
    const fallbackFormat = resolveReelFormatLabel(reel);
    const tags = patterns.length > 0 ? [patterns[0]] : fallbackFormat ? [fallbackFormat] : [];

    for (const tag of tags) {
      const existing = clusters.get(tag) || {
        patternTag: tag,
        items: [],
        handles: new Set<string>(),
      };
      existing.items.push({ reel, handle, multiplier, views });
      existing.handles.add(handle);
      clusters.set(tag, existing);
    }
  }

  const rankedClusters = [...clusters.values()]
    .map((cluster) => {
      cluster.items.sort((a, b) =>
        b.multiplier !== a.multiplier ? b.multiplier - a.multiplier : b.views - a.views
      );
      const topItems = cluster.items.slice(0, 5);
      const avgMultiplier =
        Math.round(
          (topItems.reduce((sum, i) => sum + i.multiplier, 0) / Math.max(1, topItems.length)) * 10
        ) / 10;
      const isPulseGap = hasUserPulse && !userPulsePatterns.has(cluster.patternTag);
      const score =
        avgMultiplier * (1 + Math.min(cluster.handles.size, 4) * 0.35) +
        (isPulseGap ? 1.2 : 0);
      return {
        cluster,
        avgMultiplier,
        isPulseGap,
        score,
        bestItem: cluster.items[0],
      };
    })
    .filter((entry) => Boolean(entry.bestItem))
    .sort((a, b) => b.score - a.score);

  const suggestions: CrossChannelSuggestion<T>[] = [];
  const usedShortcodes = new Set<string>();

  for (const entry of rankedClusters) {
    if (suggestions.length >= 3) break;
    const { cluster, avgMultiplier, isPulseGap, bestItem } = entry;
    if (usedShortcodes.has(bestItem.reel.shortcode)) continue;
    usedShortcodes.add(bestItem.reel.shortcode);

    const creatorHandles = [...cluster.handles].slice(0, 3);
    const creatorCount = cluster.handles.size;
    const formatLabel = resolveReelFormatLabel(bestItem.reel);
    const durationBucket = formatDurationBucket(resolveReelDurationSec(bestItem.reel), opts);

    const creatorPhrase =
      creatorCount > 1
        ? trIntel(
            opts,
            'explore:trackedIntel.creatorPhraseMulti',
            '{{count}} tracked creators ({{handles}})',
            {
              count: creatorCount,
              handles: `@${creatorHandles.slice(0, 2).join(', @')}`,
            }
          )
        : `@${bestItem.handle}`;

    const formatWithDuration = durationBucket
      ? `${formatLabel} · ${durationBucket}`
      : formatLabel || '';

    const reason = isPulseGap
      ? trIntel(
          opts,
          'explore:trackedIntel.reasonPulseGap',
          "{{creators}} spiked {{multiplier}}x avg with {{pattern}} ({{format}}) — you haven't tested this angle in your recent Pulse.",
          {
            creators: creatorPhrase,
            multiplier: avgMultiplier.toFixed(1),
            pattern: cluster.patternTag,
            format: formatWithDuration,
          }
        )
      : trIntel(
          opts,
          'explore:trackedIntel.reasonHitAvg',
          '{{creators}} hit {{multiplier}}x avg using {{pattern}} in {{format}}{{duration}}.',
          {
            creators: creatorPhrase,
            multiplier: avgMultiplier.toFixed(1),
            pattern: cluster.patternTag,
            format: formatLabel || '',
            duration: durationBucket ? ` (${durationBucket})` : '',
          }
        );

    const safePatternSlug =
      cluster.patternTag
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, '-')
        .replace(/^-+|-+$/g, '') || 'pattern';

    suggestions.push({
      id: `suggest-${safePatternSlug}-${bestItem.reel.shortcode}`,
      title: trIntel(opts, 'explore:trackedIntel.suggestionTitle', 'Remix {{pattern}} ({{format}})', {
        pattern: cluster.patternTag,
        format: formatLabel || '',
      }),
      reason,
      patternTag: cluster.patternTag,
      avgMultiplier,
      creatorHandles,
      isPulseGap,
      exampleReel: bestItem.reel,
    });
  }

  return suggestions;
}
