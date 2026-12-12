import { ScriptBlueprint, ScriptLearningInsight } from '../types/script';
import { hasVerifiedPerformanceMetrics } from './workflowUtils';

export interface ViralPatternInsight {
  label: string;
  liftMultiplier: number;
  metricLabel: string;
  sampleSize: number;
  detail: string;
}

export interface PersonalViralFormula {
  analyzedPostsCount: number;
  avgViews: number;
  avgSaveRatePct: number;
  avgRetentionPct: number;
  totalFollowersGained: number;
  winningCategory: ViralPatternInsight | null;
  winningDuration: ViralPatternInsight | null;
  topInsights: ViralPatternInsight[];
  avoidPatterns: string[];
  headlineFormula: string;
  promptBiasText: string;
}

function parseSeconds(targetLength: string): number {
  const m = String(targetLength || '').match(/(\d+)/);
  return m ? Number(m[1]) : 45;
}

function durationBucket(seconds: number): string {
  if (seconds <= 30) return 'Under 30s (Punchy)';
  if (seconds <= 50) return '31–50s (Sweet Spot)';
  return '51s+ (Deep Story)';
}

/**
 * Computes a closed-loop Personal Viral Formula from the creator's logged script performanceLog
 * and ScriptLearningInsight records.
 */
export function computePersonalViralFormula(
  scripts: ScriptBlueprint[],
  learnings: ScriptLearningInsight[] = []
): PersonalViralFormula {
  const activeLearnings = learnings.filter(
    (l) =>
      l.activeForAI !== false &&
      l.outcome !== 'untested' &&
      (l.outcome === 'flop' || hasVerifiedPerformanceMetrics(l))
  );
  const logged = scripts.filter(
    (s) =>
      s.performanceLog &&
      s.performanceLog.outcome !== 'untested' &&
      (s.performanceLog.outcome === 'flop' || hasVerifiedPerformanceMetrics(s.performanceLog))
  );

  if (logged.length === 0 && activeLearnings.length === 0) {
    return {
      analyzedPostsCount: 0,
      avgViews: 0,
      avgSaveRatePct: 0,
      avgRetentionPct: 0,
      totalFollowersGained: 0,
      winningCategory: null,
      winningDuration: null,
      topInsights: [],
      avoidPatterns: [],
      headlineFormula:
        'Log views, saves, or lessons on posted scripts to unlock your personal audience lift multipliers.',
      promptBiasText: '',
    };
  }

  const viewsList = [
    ...logged.map((s) => s.performanceLog?.views || 0),
    ...activeLearnings.map((l) => l.views || 0),
  ].filter((v) => v > 0);
  const totalViews = viewsList.reduce((sum, v) => sum + v, 0);
  const totalSaves = logged.reduce((sum, s) => sum + (s.performanceLog?.saves || 0), 0);
  const totalFollowersGained = logged.reduce(
    (sum, s) => sum + (s.performanceLog?.followersGained || 0),
    0
  );
  const avgViews = viewsList.length > 0 ? Math.round(totalViews / viewsList.length) : 0;
  const avgSaveRatePct =
    totalViews > 0 ? Number(((totalSaves / totalViews) * 100).toFixed(2)) : 0;

  const retentionVals = activeLearnings
    .map((l) => l.retentionRatePercent || 0)
    .filter((r) => r > 0);
  const avgRetentionPct =
    retentionVals.length > 0
      ? Number((retentionVals.reduce((sum, r) => sum + r, 0) / retentionVals.length).toFixed(1))
      : 0;

  const learningByScriptId = new Map<string, ScriptLearningInsight>();
  for (const l of activeLearnings) {
    if (l.sourceScriptId) learningByScriptId.set(l.sourceScriptId, l);
  }

  const scoreScript = (s: ScriptBlueprint): number => {
    const p = s.performanceLog!;
    const views = p.views || 0;
    const saves = p.saves || 0;
    const saveRate = views > 0 ? (saves / views) * 100 : 0;
    const outcomeBonus = p.outcome === 'banger' ? 28 : p.outcome === 'solid' ? 12 : 2;
    const retention = learningByScriptId.get(s.id)?.retentionRatePercent || 0;
    return (
      views * 0.001 +
      saveRate * 14 +
      outcomeBonus +
      retention * 0.5 +
      (p.followersGained || 0) * 0.25
    );
  };

  const baselineScore =
    logged.length > 0
      ? logged.reduce((sum, s) => sum + scoreScript(s), 0) / logged.length
      : 10;

  const catMap = new Map<string, ScriptBlueprint[]>();
  const durMap = new Map<string, ScriptBlueprint[]>();
  for (const s of logged) {
    const cat = s.category || 'Uncategorized';
    catMap.set(cat, [...(catMap.get(cat) || []), s]);
    const bucket = durationBucket(parseSeconds(s.targetLength));
    durMap.set(bucket, [...(durMap.get(bucket) || []), s]);
  }

  const pickBestGroup = (
    map: Map<string, ScriptBlueprint[]>,
    kind: string
  ): ViralPatternInsight | null => {
    let best: ViralPatternInsight | null = null;
    for (const [label, items] of map.entries()) {
      const avg = items.reduce((sum, s) => sum + scoreScript(s), 0) / items.length;
      const lift = Number(Math.max(1, avg / Math.max(0.1, baselineScore)).toFixed(2));
      const groupViews = Math.round(
        items.reduce((sum, s) => sum + (s.performanceLog?.views || 0), 0) / items.length
      );
      if (!best || lift > best.liftMultiplier) {
        best = {
          label,
          liftMultiplier: lift,
          metricLabel: groupViews > 0 ? `${groupViews.toLocaleString()} avg views` : `${items.length} posts`,
          sampleSize: items.length,
          detail: `${kind} "${label}" outperforms your account baseline by ${lift.toFixed(1)}×`,
        };
      }
    }
    return best;
  };

  const winningCategory = pickBestGroup(catMap, 'Category');
  const winningDuration = pickBestGroup(durMap, 'Length');

  const shortHookScripts = logged.filter((s) => {
    const hookText = s.timeline?.[0]?.spokenScript || '';
    const words = hookText.trim().split(/\s+/).filter(Boolean).length;
    return words > 0 && words <= 11;
  });
  let hookInsight: ViralPatternInsight | null = null;
  if (shortHookScripts.length > 0) {
    const shortAvg =
      shortHookScripts.reduce((sum, s) => sum + scoreScript(s), 0) / shortHookScripts.length;
    const lift = Number(Math.max(1, shortAvg / Math.max(0.1, baselineScore)).toFixed(2));
    hookInsight = {
      label: 'Tight ≤11-Word Opening Hooks',
      liftMultiplier: lift,
      metricLabel: avgRetentionPct > 0 ? `${avgRetentionPct}% avg retention` : `${shortHookScripts.length} bangers`,
      sampleSize: shortHookScripts.length,
      detail: `Short spoken hooks earn ${lift.toFixed(1)}× stronger engagement vs account average`,
    };
  }

  const topInsights = [winningCategory, winningDuration, hookInsight].filter(
    (item): item is ViralPatternInsight => Boolean(item)
  );

  const avoidPatterns = [
    ...activeLearnings.flatMap((l) => l.whatDidNotWork || []),
    ...logged
      .filter((s) => s.performanceLog?.outcome === 'flop' && s.performanceLog.lesson)
      .map((s) => s.performanceLog!.lesson),
  ].slice(0, 4);

  const winningRules = [
    ...activeLearnings.flatMap((l) => l.reusableRulesForAI || []),
    ...logged
      .filter((s) => s.performanceLog?.outcome === 'banger' && s.performanceLog.lesson)
      .map((s) => s.performanceLog!.lesson),
  ].slice(0, 5);

  const analyzedCount = Math.max(logged.length, activeLearnings.length);
  const headlineFormula = winningCategory
    ? `${winningCategory.label} (${winningCategory.liftMultiplier.toFixed(1)}× lift) · ${winningDuration?.label || '31–50s'}${avgSaveRatePct > 0 ? ` · ${avgSaveRatePct}% save rate` : ''}`
    : winningRules[0] || `${analyzedCount} analyzed posts active in AI memory`;

  const promptBiasText = [
    `PERSONAL VIRAL FORMULA (${analyzedCount} analyzed reels):`,
    winningCategory
      ? `- Top Category: ${winningCategory.label} (${winningCategory.liftMultiplier.toFixed(1)}× lift)`
      : '',
    winningDuration
      ? `- Optimal Length: ${winningDuration.label} (${winningDuration.liftMultiplier.toFixed(1)}× lift)`
      : '',
    avgViews > 0
      ? `- Account Benchmarks: ${avgViews.toLocaleString()} avg views, ${avgSaveRatePct}% save rate${avgRetentionPct > 0 ? `, ${avgRetentionPct}% retention` : ''}.`
      : '',
    winningRules.length > 0 ? `- Proven Audience Drivers: ${winningRules.join(' | ')}` : '',
    avoidPatterns.length > 0 ? `- Avoid Repeating: ${avoidPatterns.join(' | ')}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return {
    analyzedPostsCount: analyzedCount,
    avgViews,
    avgSaveRatePct,
    avgRetentionPct,
    totalFollowersGained,
    winningCategory,
    winningDuration,
    topInsights,
    avoidPatterns,
    headlineFormula,
    promptBiasText,
  };
}
