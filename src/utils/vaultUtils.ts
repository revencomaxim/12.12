import type { ScriptBlueprint } from '../types/script';
import { formatCompactMetric, hasVerifiedPerformanceMetrics } from './workflowUtils';

export function isBangerScript(script: ScriptBlueprint | null | undefined): boolean {
  return (
    script?.performanceLog?.outcome === 'banger' &&
    hasVerifiedPerformanceMetrics(script.performanceLog)
  );
}

export function getFollowersGained(script: ScriptBlueprint | null | undefined): number {
  const val = script?.performanceLog?.followersGained;
  return typeof val === 'number' && Number.isFinite(val) && val > 0 ? Math.round(val) : 0;
}

/**
 * Ranks proven Banger scripts with follower growth as the #1 signal,
 * followed by saves, views, and recency when follower count is tied or unset.
 */
export function compareBangersByFollowerGrowth(
  a: ScriptBlueprint,
  b: ScriptBlueprint
): number {
  const followersDiff = getFollowersGained(b) - getFollowersGained(a);
  if (followersDiff !== 0) return followersDiff;

  const savesA =
    typeof a.performanceLog?.saves === 'number' && Number.isFinite(a.performanceLog.saves)
      ? a.performanceLog.saves
      : 0;
  const savesB =
    typeof b.performanceLog?.saves === 'number' && Number.isFinite(b.performanceLog.saves)
      ? b.performanceLog.saves
      : 0;
  if (savesB !== savesA) return savesB - savesA;

  const viewsA =
    typeof a.performanceLog?.views === 'number' && Number.isFinite(a.performanceLog.views)
      ? a.performanceLog.views
      : 0;
  const viewsB =
    typeof b.performanceLog?.views === 'number' && Number.isFinite(b.performanceLog.views)
      ? b.performanceLog.views
      : 0;
  if (viewsB !== viewsA) return viewsB - viewsA;

  return (b.performanceLog?.loggedAt || b.updatedAt || '').localeCompare(
    a.performanceLog?.loggedAt || a.updatedAt || ''
  );
}

/**
 * Collects every creator script marked as a "Banger" in Performance Log, sorted by
 * followers gained descending (top follower-drivers first, then saves/views/recency),
 * so the highest-converting videos automatically lead the Reference Vault and AI prompts.
 */
export function collectBangerVaultScripts(savedScripts: ScriptBlueprint[]): ScriptBlueprint[] {
  return savedScripts
    .filter((script) => isBangerScript(script))
    .sort(compareBangersByFollowerGrowth);
}

/**
 * Merges auto-vaulted Banger scripts ahead of the base Reference Vault blueprints,
 * deduplicated cleanly by script ID. If a Banger is edited or changed away from Banger,
 * this derived list updates automatically with zero duplicates or stale entries.
 */
export function mergeReferenceVaultScripts(
  baseReferenceScripts: ScriptBlueprint[],
  savedScripts: ScriptBlueprint[]
): ScriptBlueprint[] {
  const bangers = collectBangerVaultScripts(savedScripts);
  const seen = new Set<string>();
  const merged: ScriptBlueprint[] = [];

  for (const script of bangers) {
    if (seen.has(script.id)) continue;
    seen.add(script.id);
    merged.push(script);
  }

  for (const ref of baseReferenceScripts) {
    if (seen.has(ref.id)) continue;
    seen.add(ref.id);
    merged.push(ref);
  }

  return merged;
}

/**
 * Builds a concise AI reference summary prioritizing proven Banger scripts ranked by
 * followers gained first, falling back to top reference blueprints so generated scripts
 * model the creator's highest follower-converting videos first.
 */
export function buildReferenceSummaryWithBangers(vaultScripts: ScriptBlueprint[]): string {
  const bangers = [...vaultScripts.filter((s) => isBangerScript(s))]
    .sort(compareBangersByFollowerGrowth)
    .slice(0, 3);
  const baseRefs = vaultScripts
    .filter((s) => !isBangerScript(s))
    .slice(0, Math.max(0, 3 - bangers.length));
  const selected = [...bangers, ...baseRefs].slice(0, 3);
  const hasFollowerLeaders = bangers.some((b) => getFollowersGained(b) > 0);

  const lines = selected.map((s, idx) => {
    const hook = s.timeline[0]?.spokenScript || s.timeline[0]?.onScreenText || s.title;
    const twist = s.timeline[Math.min(4, Math.max(0, s.timeline.length - 2))]?.spokenScript || '';
    const cta = s.timeline[s.timeline.length - 1]?.spokenScript || '';
    const badge = isBangerScript(s)
      ? (() => {
          const followers = formatCompactMetric(s.performanceLog?.followersGained);
          const views = formatCompactMetric(s.performanceLog?.views);
          const saves = formatCompactMetric(s.performanceLog?.saves);
          const stats = [
            followers ? `+${followers} followers` : '',
            views ? `${views} views` : '',
            saves ? `${saves} saves` : '',
          ]
            .filter(Boolean)
            .join(', ');
          const rankTag =
            followers && idx === 0
              ? 'TOP FOLLOWER-DRIVER BANGER'
              : followers
                ? `FOLLOWER BANGER #${idx + 1}`
                : 'PROVEN BANGER';
          return `[${rankTag}${stats ? ` · ${stats}` : ''}] `;
        })()
      : '';
    return `${badge}Day ${s.dayNumber} (${s.title}): Hook "${hook}" | Twist "${twist}" | CTA "${cta}"`;
  });

  if (hasFollowerLeaders) {
    lines.unshift(
      'PRIORITY DIRECTIVE: Weight the top follower-generating Banger references below most heavily — replicate the hook, authority framing, and payoff mechanics that converted viewers into new followers.'
    );
  }

  return lines.join('\n');
}

/**
 * Picks a safe active script ID:
 * - Preserves `currentId` if it exists in `scripts` (unless `preferNonArchived` is true and it's archived).
 * - Otherwise picks the first non-archived script, falling back to the first script if all are archived.
 */
export function pickSafeActiveScriptId(
  scripts: ScriptBlueprint[],
  currentId: string | null | undefined,
  options?: { preferNonArchived?: boolean }
): string {
  if (scripts.length === 0) return '';
  if (currentId) {
    const match = scripts.find((s) => s.id === currentId);
    if (match && (!options?.preferNonArchived || !match.archived)) {
      return match.id;
    }
  }
  const firstActive = scripts.find((s) => !s.archived);
  return firstActive?.id ?? scripts[0]?.id ?? '';
}
