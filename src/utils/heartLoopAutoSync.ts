import type {
  PerformanceOutcome,
  ScriptBlueprint,
  ScriptPerformanceLog,
} from '../types/script';
import type { InstagramPulsePost } from './instagramPulseUtils';
import { extractPrimaryHookText } from './performancePlaybookModel';

export interface ChannelViewBaseline {
  medianViews: number;
  sampleSize: number;
  bangerThreshold: number;
  flopThreshold: number;
}

export interface AutoSyncScriptMatch {
  script: ScriptBlueprint;
  post: InstagramPulsePost;
  matchReason: 'linked_script_id' | 'semantic_overlap';
  matchConfidence: number;
  classifiedOutcome: Exclude<PerformanceOutcome, 'untested'>;
  evidenceSummary: string;
}

const MATCH_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'your', 'you', 'are',
  'not', 'but', 'have', 'has', 'was', 'were', 'will', 'can', 'use', 'using', 'when',
  'where', 'what', 'why', 'how', 'all', 'any', 'more', 'most', 'less', 'very', 'just',
  'like', 'than', 'then', 'them', 'they', 'their', 'about', 'after', 'before', 'make',
  'here', 'there', 'reel', 'reels', 'video', 'videos', 'script', 'post', 'instagram',
  'follow', 'comment', 'save', 'share', 'link', 'bio', 'part', 'new', 'day', 'today',
]);

function normalizeContentTokens(raw: string): Set<string> {
  const tokens = String(raw || '')
    .toLowerCase()
    .replace(/#[a-z0-9_]+/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[^a-z0-9']+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((tok) => tok.length >= 3 && !MATCH_STOPWORDS.has(tok));
  return new Set(tokens);
}

function computeContainmentOverlap(a: Set<string>, b: Set<string>): {
  shared: number;
  ratio: number;
} {
  if (a.size === 0 || b.size === 0) return { shared: 0, ratio: 0 };
  let shared = 0;
  for (const tok of a) {
    if (b.has(tok)) shared += 1;
  }
  const denom = Math.min(a.size, b.size);
  return {
    shared,
    ratio: denom > 0 ? Math.round((shared / denom) * 1000) / 1000 : 0,
  };
}

export function computeChannelBaselineViews(
  posts: InstagramPulsePost[]
): ChannelViewBaseline {
  const validViews = (Array.isArray(posts) ? posts : [])
    .map((p) => (typeof p?.viewCount === 'number' && Number.isFinite(p.viewCount) ? p.viewCount : 0))
    .filter((v) => v > 0)
    .sort((a, b) => a - b);

  if (validViews.length === 0) {
    return {
      medianViews: 0,
      sampleSize: 0,
      bangerThreshold: 25_000,
      flopThreshold: 0,
    };
  }

  const mid = Math.floor(validViews.length / 2);
  const medianViews =
    validViews.length % 2 === 1
      ? validViews[mid]
      : Math.round((validViews[mid - 1] + validViews[mid]) / 2);

  const bangerThreshold =
    validViews.length >= 3
      ? Math.max(1_000, Math.round(medianViews * 1.6))
      : Math.max(10_000, Math.round(medianViews * 1.8));
  const flopThreshold =
    validViews.length >= 3 && medianViews >= 500
      ? Math.round(medianViews * 0.55)
      : 0;

  return {
    medianViews,
    sampleSize: validViews.length,
    bangerThreshold,
    flopThreshold,
  };
}

export function classifyPostOutcomeRelativeToBaseline(
  post: InstagramPulsePost,
  baseline: ChannelViewBaseline
): {
  outcome: Exclude<PerformanceOutcome, 'untested'>;
  evidenceSummary: string;
} {
  const views =
    typeof post.viewCount === 'number' && Number.isFinite(post.viewCount) && post.viewCount > 0
      ? Math.round(post.viewCount)
      : 0;
  const likes =
    typeof post.likeCount === 'number' && Number.isFinite(post.likeCount) && post.likeCount > 0
      ? Math.round(post.likeCount)
      : 0;
  const comments =
    typeof post.commentCount === 'number' &&
    Number.isFinite(post.commentCount) &&
    post.commentCount > 0
      ? Math.round(post.commentCount)
      : 0;

  const ratio = baseline.medianViews > 0 && views > 0 ? views / baseline.medianViews : 0;
  const ratioLabel = ratio > 0 ? `${ratio.toFixed(1)}x channel median` : '';

  if (views > 0 && views >= baseline.bangerThreshold) {
    return {
      outcome: 'banger',
      evidenceSummary: [
        `${views.toLocaleString()} views`,
        ratioLabel ? `(${ratioLabel})` : '',
        likes > 0 ? `${likes.toLocaleString()} likes` : '',
      ]
        .filter(Boolean)
        .join(' · '),
    };
  }

  if (views > 0 && baseline.flopThreshold > 0 && views <= baseline.flopThreshold) {
    return {
      outcome: 'flop',
      evidenceSummary: [
        `${views.toLocaleString()} views`,
        ratioLabel ? `(${ratioLabel})` : '',
        likes > 0 ? `${likes.toLocaleString()} likes` : '',
      ]
        .filter(Boolean)
        .join(' · '),
    };
  }

  return {
    outcome: 'solid',
    evidenceSummary: [
      views > 0 ? `${views.toLocaleString()} views` : '',
      likes > 0 ? `${likes.toLocaleString()} likes` : '',
      comments > 0 ? `${comments.toLocaleString()} comments` : '',
    ]
      .filter(Boolean)
      .join(' · '),
  };
}

function hasUsablePostMetrics(post: InstagramPulsePost): boolean {
  const views = typeof post.viewCount === 'number' && Number.isFinite(post.viewCount) ? post.viewCount : 0;
  const likes = typeof post.likeCount === 'number' && Number.isFinite(post.likeCount) ? post.likeCount : 0;
  return views > 0 || likes > 0;
}

function stagePriorityBonus(stage?: ScriptBlueprint['productionStage']): number {
  switch (stage) {
    case 'posted':
      return 0.12;
    case 'edited':
      return 0.08;
    case 'shot':
      return 0.05;
    default:
      return 0;
  }
}

/**
 * Matches synced Instagram Reels back to saved ScriptBlueprints (1-to-1) so real post-publish
 * performance flows automatically into Script Performance Logs and the unified Creator Brain.
 */
export function matchPulsePostsToScripts(
  posts: InstagramPulsePost[],
  scripts: ScriptBlueprint[]
): AutoSyncScriptMatch[] {
  const eligiblePosts = (Array.isArray(posts) ? posts : []).filter(hasUsablePostMetrics);
  const eligibleScripts = (Array.isArray(scripts) ? scripts : []).filter((s) => !s.archived);
  if (eligiblePosts.length === 0 || eligibleScripts.length === 0) return [];

  const baseline = computeChannelBaselineViews(eligiblePosts);
  const usedScriptIds = new Set<string>();
  const usedShortcodes = new Set<string>();
  const matches: AutoSyncScriptMatch[] = [];

  const scriptById = new Map<string, ScriptBlueprint>();
  for (const s of eligibleScripts) {
    scriptById.set(s.id, s);
  }

  // Tier 1: Exact linkedScriptId match
  for (const post of eligiblePosts) {
    const linkedId = String(post.linkedScriptId || '').trim();
    if (!linkedId || usedScriptIds.has(linkedId) || usedShortcodes.has(post.shortcode)) continue;
    const script = scriptById.get(linkedId);
    if (!script) continue;
    const { outcome, evidenceSummary } = classifyPostOutcomeRelativeToBaseline(post, baseline);
    usedScriptIds.add(script.id);
    usedShortcodes.add(post.shortcode);
    matches.push({
      script,
      post,
      matchReason: 'linked_script_id',
      matchConfidence: 1.0,
      classifiedOutcome: outcome,
      evidenceSummary,
    });
  }

  // Tier 2: Semantic token overlap (title + hook vs Reel customTitle/hookSummary/caption/title)
  interface CandidatePair {
    script: ScriptBlueprint;
    post: InstagramPulsePost;
    score: number;
    overlapRatio: number;
  }

  const scriptTokenCache = new Map<string, Set<string>>();
  for (const script of eligibleScripts) {
    if (usedScriptIds.has(script.id)) continue;
    const hookText = extractPrimaryHookText(script);
    const tokens = normalizeContentTokens(`${script.title || ''} ${hookText}`);
    if (tokens.size >= 3) {
      scriptTokenCache.set(script.id, tokens);
    }
  }

  const candidates: CandidatePair[] = [];
  for (const post of eligiblePosts) {
    if (usedShortcodes.has(post.shortcode)) continue;
    const postText = [
      post.customTitle || '',
      post.aiTopicTitle || '',
      post.attachedHookSummary || '',
      post.title || '',
      post.caption || '',
    ].join(' ');
    const postTokens = normalizeContentTokens(postText);
    if (postTokens.size < 3) continue;

    for (const script of eligibleScripts) {
      if (usedScriptIds.has(script.id)) continue;
      const scriptTokens = scriptTokenCache.get(script.id);
      if (!scriptTokens) continue;
      const { shared, ratio } = computeContainmentOverlap(scriptTokens, postTokens);
      if (shared >= 3 && ratio >= 0.45) {
        candidates.push({
          script,
          post,
          overlapRatio: ratio,
          score: ratio + stagePriorityBonus(script.productionStage),
        });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  for (const cand of candidates) {
    if (usedScriptIds.has(cand.script.id) || usedShortcodes.has(cand.post.shortcode)) continue;
    const { outcome, evidenceSummary } = classifyPostOutcomeRelativeToBaseline(cand.post, baseline);
    usedScriptIds.add(cand.script.id);
    usedShortcodes.add(cand.post.shortcode);
    matches.push({
      script: cand.script,
      post: cand.post,
      matchReason: 'semantic_overlap',
      matchConfidence: Math.min(0.95, Math.round(cand.overlapRatio * 100) / 100),
      classifiedOutcome: outcome,
      evidenceSummary,
    });
  }

  return matches;
}

export function buildAutoSyncedPerformancePatch(
  match: AutoSyncScriptMatch,
  nowIso: string = new Date().toISOString()
): {
  changed: boolean;
  shouldDistillBrain: boolean;
  nextLog: ScriptPerformanceLog;
} {
  const existing = match.script.performanceLog;
  const views =
    typeof match.post.viewCount === 'number' && match.post.viewCount > 0
      ? Math.round(match.post.viewCount)
      : existing?.views;
  const likes =
    typeof match.post.likeCount === 'number' && match.post.likeCount > 0
      ? Math.round(match.post.likeCount)
      : existing?.likes;
  const comments =
    typeof match.post.commentCount === 'number' && match.post.commentCount > 0
      ? Math.round(match.post.commentCount)
      : existing?.comments;

  const hasManualOutcome =
    existing?.metricsSource === 'manual' &&
    existing.outcome &&
    existing.outcome !== 'untested';

  const resolvedOutcome: Exclude<PerformanceOutcome, 'untested'> = hasManualOutcome
    ? (existing.outcome as Exclude<PerformanceOutcome, 'untested'>)
    : match.classifiedOutcome;

  const existingLesson = String(existing?.lesson || '').trim();
  const autoLesson =
    existingLesson ||
    (resolvedOutcome === 'banger'
      ? `Auto-synced breakout from Instagram (${match.evidenceSummary}).`
      : resolvedOutcome === 'flop'
        ? `Auto-synced underperformer from Instagram (${match.evidenceSummary}).`
        : `Auto-synced from Instagram (${match.evidenceSummary}).`);

  const nextLog: ScriptPerformanceLog = {
    ...(existing || {}),
    outcome: resolvedOutcome,
    ...(views !== undefined ? { views } : {}),
    ...(likes !== undefined ? { likes } : {}),
    ...(comments !== undefined ? { comments } : {}),
    lesson: autoLesson,
    publishedShortcode: match.post.shortcode,
    publishedReelUrl: match.post.permalink || match.post.url,
    metricsSource: hasManualOutcome ? 'manual' : 'instagram_auto_sync',
    loggedAt: existing?.loggedAt || nowIso,
    metricsFetchedAt: nowIso,
    autoSyncedAt: nowIso,
  };

  const viewsChanged = (existing?.views ?? 0) !== (nextLog.views ?? 0);
  const likesChanged = (existing?.likes ?? 0) !== (nextLog.likes ?? 0);
  const outcomeChanged = (existing?.outcome ?? 'untested') !== nextLog.outcome;
  const shortcodeChanged = (existing?.publishedShortcode || '') !== (nextLog.publishedShortcode || '');
  const changed = !existing || viewsChanged || likesChanged || outcomeChanged || shortcodeChanged;

  const isMeaningfulOutcome = resolvedOutcome === 'banger' || resolvedOutcome === 'flop';
  const wasAlreadyAutoSyncedSameOutcome =
    Boolean(existing?.autoSyncedAt) && existing?.outcome === resolvedOutcome;
  const shouldDistillBrain =
    isMeaningfulOutcome &&
    ((views ?? 0) > 0 || (likes ?? 0) > 0) &&
    !wasAlreadyAutoSyncedSameOutcome;

  return {
    changed,
    shouldDistillBrain,
    nextLog,
  };
}
