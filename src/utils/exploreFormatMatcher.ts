import type { GlobalReelItem } from '../types/reelsFeed';

export type ExplorePresetId = 'best_outliers' | 'quick_wins';

export interface MatchedViralFormat {
  id: string;
  title: string;
  formatBadge: string;
  structuralAngle: string;
  outlierMultiplierLabel: string | null;
  viewsLabel: string | null;
  creatorHandle: string | null;
  durationLabel: string | null;
  sourceReel: GlobalReelItem | null;
}

const BUILTIN_PROVEN_STRUCTURES: ReadonlyArray<{
  id: string;
  title: string;
  formatBadge: string;
  structuralAngle: string;
  durationLabel: string;
}> = [
  {
    id: 'builtin-contrarian-myth',
    title: 'Contrarian Myth-Buster',
    formatBadge: 'Talking Head',
    structuralAngle:
      'Open by calling out the common mistake in 1 sharp sentence, flip it with lived proof, then deliver the 2-step fix.',
    durationLabel: '30–40s',
  },
  {
    id: 'builtin-3-beat-story',
    title: '3-Beat Story Arc',
    formatBadge: 'Storytelling',
    structuralAngle:
      'Start mid-tension at the turning point, reveal what almost failed, and close on the single takeaway viewers save.',
    durationLabel: '40–55s',
  },
  {
    id: 'builtin-pov-mistake',
    title: 'POV Mistake Reveal',
    formatBadge: 'Fast Breakdown',
    structuralAngle:
      'Hook with a concrete "Stop doing X" visual contrast, show the before/after proof in 3 crisp beats, end with a clear next step.',
    durationLabel: '25–35s',
  },
];

function formatViewsCompact(views?: number | null): string | null {
  const n = Number(views || 0);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M views`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K views`;
  return `${Math.round(n)} views`;
}

function formatMultiplier(score?: number | null): string | null {
  const n = Number(score || 0);
  if (!Number.isFinite(n) || n < 1.2) return null;
  return `${n.toFixed(1).replace(/\.0$/, '')}x outlier`;
}

function formatDuration(sec?: number | null): string | null {
  const n = Number(sec || 0);
  if (!Number.isFinite(n) || n <= 0) return null;
  return `${Math.round(n)}s`;
}

function formatBadgeFromReel(reel: GlobalReelItem, fallbackIndex: number): string {
  const raw = String(reel.video_format || '').trim().toLowerCase();
  const map: Record<string, string> = {
    talking_head: 'Talking Head',
    storytelling_minidoc: 'Story Arc',
    tutorial_breakdown: 'Step Breakdown',
    cinematic_broll: 'Cinematic B-Roll',
    voiceover_broll: 'VO + B-Roll',
    pov_day_in_life: 'POV Story',
    listicle_tips: 'Quick Listicle',
    before_after: 'Before / After',
    split_screen_comparison: 'Side-by-Side',
    skit_character: 'Character Skit',
    street_interview: 'Interview Hook',
  };
  if (raw && map[raw]) return map[raw];
  return BUILTIN_PROVEN_STRUCTURES[fallbackIndex % BUILTIN_PROVEN_STRUCTURES.length].formatBadge;
}

function structuralAngleFromReel(reel: GlobalReelItem, fallbackIndex: number): string {
  const rawHook = String(reel.title || reel.caption || '')
    .replace(/\s+/g, ' ')
    .trim();
  const fallback = BUILTIN_PROVEN_STRUCTURES[fallbackIndex % BUILTIN_PROVEN_STRUCTURES.length];
  if (rawHook.length >= 16) {
    const snippet = rawHook.length > 96 ? `${rawHook.slice(0, 93).trimEnd()}…` : rawHook;
    return `Mirror this viral pacing & hook rhythm: "${snippet}"`;
  }
  return fallback.structuralAngle;
}

function structureTitleFromReel(reel: GlobalReelItem, index: number): string {
  const raw = String(reel.video_format || '').trim().toLowerCase();
  const titleMap: Record<string, string> = {
    talking_head: 'Contrarian Talking-Head Hook',
    storytelling_minidoc: '3-Beat Story Arc',
    tutorial_breakdown: 'Step-by-Step Proof Breakdown',
    cinematic_broll: 'Visual Contrast B-Roll',
    voiceover_broll: 'Narrated Proof Voiceover',
    pov_day_in_life: 'POV Mistake Reveal',
    listicle_tips: 'Rapid 3-Point Listicle',
    before_after: 'Before / After Transformation',
    split_screen_comparison: 'Side-by-Side Myth vs Reality',
    skit_character: '2-Character Friction Skit',
    street_interview: 'Question-Led Open Loop',
  };
  if (raw && titleMap[raw]) return titleMap[raw];
  return BUILTIN_PROVEN_STRUCTURES[index % BUILTIN_PROVEN_STRUCTURES.length].title;
}

/**
 * Applies Door A 1-tap presets purely on already-loaded Explore reels (0 extra API calls):
 * - `best_outliers`: surfaces highest outlier multiplier winners first (tie-break by views).
 * - `quick_wins`: surfaces shorter-runtime (<= 45s) high-engagement accessible formats first.
 */
export function applyExplorePreset(
  reels: readonly GlobalReelItem[],
  preset: ExplorePresetId
): GlobalReelItem[] {
  const list = [...reels];
  if (preset === 'best_outliers') {
    return list.sort((a, b) => {
      const oa = Number(a.outlier_score || 0);
      const ob = Number(b.outlier_score || 0);
      if (ob !== oa) return ob - oa;
      return Number(b.views || 0) - Number(a.views || 0);
    });
  }

  // Quick Wins: accessible shorter clips (<= 45s) + strong engagement rate
  const quickWinScore = (r: GlobalReelItem): number => {
    const dur = Number(r.duration_sec || 0);
    const durBonus = dur > 0 && dur <= 35 ? 30 : dur > 0 && dur <= 50 ? 18 : dur === 0 ? 10 : 0;
    const eng = Number(r.engagement_rate || 0);
    const outlier = Number(r.outlier_score || 0);
    return durBonus + eng * 3 + outlier * 2.5;
  };
  return list.sort((a, b) => quickWinScore(b) - quickWinScore(a));
}

/**
 * Door B — Matches a creator's rough idea against 3 distinct proven viral structures
 * from currently loaded/cached Explore outliers (0 extra scraping API calls),
 * falling back cleanly to 3 built-in proven structures if the feed is empty.
 */
export function matchIdeaToViralFormats(
  rawIdea: string,
  availableReels: readonly GlobalReelItem[]
): MatchedViralFormat[] {
  const tokens = String(rawIdea || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/i)
    .filter((t) => t.length >= 3);

  const scoredReels = [...availableReels]
    .filter((r) => Boolean(r && r.shortcode))
    .map((reel) => {
      const haystack = `${reel.title || ''} ${reel.caption || ''} ${(reel.niche_tags || []).join(' ')}`.toLowerCase();
      let overlap = 0;
      for (const tok of tokens) {
        if (haystack.includes(tok)) overlap += 1;
      }
      const outlier = Number(reel.outlier_score || 0);
      const viewsBoost = Math.min(3, Math.log10(Math.max(10, Number(reel.views || 10))) / 2.2);
      return {
        reel,
        score: overlap * 4 + outlier * 2.2 + viewsBoost,
      };
    })
    .sort((a, b) => b.score - a.score);

  const selected: GlobalReelItem[] = [];
  const usedFormats = new Set<string>();
  const usedCreators = new Set<string>();

  // Pass 1: maximize structural diversity (distinct video_format & creator_handle)
  for (const { reel } of scoredReels) {
    if (selected.length >= 3) break;
    const fmt = String(reel.video_format || '').trim().toLowerCase();
    const creator = String(reel.creator_handle || '').trim().toLowerCase();
    if ((fmt && usedFormats.has(fmt)) || (creator && usedCreators.has(creator))) continue;
    selected.push(reel);
    if (fmt) usedFormats.add(fmt);
    if (creator) usedCreators.add(creator);
  }

  // Pass 2: allow distinct creators even if formats repeat
  for (const { reel } of scoredReels) {
    if (selected.length >= 3) break;
    if (selected.some((s) => s.shortcode === reel.shortcode)) continue;
    const creator = String(reel.creator_handle || '').trim().toLowerCase();
    if (creator && usedCreators.has(creator)) continue;
    selected.push(reel);
    if (creator) usedCreators.add(creator);
  }

  // Pass 3: fill remaining slots from any remaining loaded reels
  for (const { reel } of scoredReels) {
    if (selected.length >= 3) break;
    if (selected.some((s) => s.shortcode === reel.shortcode)) continue;
    selected.push(reel);
  }

  const usedTitles = new Set<string>();
  const matches: MatchedViralFormat[] = selected.map((reel, idx) => {
    let title = structureTitleFromReel(reel, idx);
    if (usedTitles.has(title)) {
      const alt = BUILTIN_PROVEN_STRUCTURES[idx % BUILTIN_PROVEN_STRUCTURES.length].title;
      title = usedTitles.has(alt) ? `${title} #${idx + 1}` : alt;
    }
    usedTitles.add(title);
    const cleanHandle = String(reel.creator_handle || '').replace(/^@/, '').trim();
    return {
      id: `reel-match-${reel.shortcode}`,
      title,
      formatBadge: formatBadgeFromReel(reel, idx),
      structuralAngle: structuralAngleFromReel(reel, idx),
      outlierMultiplierLabel: formatMultiplier(reel.outlier_score),
      viewsLabel: formatViewsCompact(reel.views),
      creatorHandle: cleanHandle ? `@${cleanHandle}` : null,
      durationLabel: formatDuration(reel.duration_sec),
      sourceReel: reel,
    };
  });

  // Graceful fallback to built-in proven short-form structures if < 3 reels loaded
  for (const builtin of BUILTIN_PROVEN_STRUCTURES) {
    if (matches.length >= 3) break;
    if (usedTitles.has(builtin.title)) continue;
    usedTitles.add(builtin.title);
    matches.push({
      id: builtin.id,
      title: builtin.title,
      formatBadge: builtin.formatBadge,
      structuralAngle: builtin.structuralAngle,
      outlierMultiplierLabel: 'Proven format',
      viewsLabel: null,
      creatorHandle: null,
      durationLabel: builtin.durationLabel,
      sourceReel: null,
    });
  }

  return matches.slice(0, 3);
}
