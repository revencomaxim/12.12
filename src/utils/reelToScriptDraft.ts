import type { ScriptBlueprint } from '../types/script.ts';
import {
  formatCompactMetric,
  formatEngagementPercent,
  formatOutlierMultiplier,
  normalizeReelAiBreakdown,
  type GlobalReelItem,
  type ReelAiBreakdown,
} from '../types/reelsFeed.ts';
import { stripMarkdownPlainText } from './markdownDisplay.ts';

/**
 * Strips any legacy hardcoded "& Growth Marketing" suffix from For You niche labels
 * and returns a neutral prompt when the user has not set a niche in Creator DNA yet.
 */
export function sanitizeForYouNicheSubtitle(rawNiche: string | null | undefined): string {
  const cleaned = String(rawNiche || '')
    .replace(/\s*&\s*growth\s+marketing\b/gi, '')
    .replace(/\bgrowth\s+marketing\s*&\s*/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) {
    return 'General Trending · Set your niche in Creator DNA';
  }
  return cleaned;
}

/**
 * Builds a real, Markdown-stripped ScriptBlueprint draft directly from a VideoRadar / Vault Reel
 * so "Build in Studio" and "Dissect into New Script" open a tangible staged draft inside Script Studio.
 */
export function buildStagedScriptDraftFromReel(params: {
  reel: GlobalReelItem;
  transcript?: string | null;
  breakdown?: ReelAiBreakdown | null;
  existingCount?: number;
  nowIso?: string;
}): ScriptBlueprint {
  const { reel } = params;
  const nowIso = params.nowIso || new Date().toISOString();
  const resolvedBreakdown = params.breakdown || normalizeReelAiBreakdown(reel.ai_breakdown);

  const rawTitle = stripMarkdownPlainText(reel.title || '');
  const cleanTitleBase =
    rawTitle && rawTitle.length >= 4
      ? rawTitle
      : stripMarkdownPlainText(reel.caption || '').slice(0, 72) || `@${reel.creator_handle} Breakdown`;
  const cleanTitle = cleanTitleBase.slice(0, 88);

  const cleanCaption = stripMarkdownPlainText(reel.caption || '').slice(0, 600);
  const cleanTranscript = stripMarkdownPlainText(params.transcript || reel.transcript || '').slice(
    0,
    1800
  );

  const hookMechanics = stripMarkdownPlainText(resolvedBreakdown?.hookMechanics || '');
  const storyStructure = stripMarkdownPlainText(resolvedBreakdown?.storyStructure || '');
  const visualStyle = stripMarkdownPlainText(
    resolvedBreakdown?.visualLightingEditingStyle || 'Tight 2-second cuts with crisp visual proof'
  );
  const takeaway = stripMarkdownPlainText(
    resolvedBreakdown?.reusableTakeaway ||
      resolvedBreakdown?.whyItOutperformed ||
      'Lead with the strongest visual/spoken contrast in the first 2 seconds.'
  );
  const pacingBeats = Array.isArray(resolvedBreakdown?.pacingAndRetentionBeats)
    ? resolvedBreakdown!.pacingAndRetentionBeats.map((b) => stripMarkdownPlainText(b)).filter(Boolean)
    : [];

  const transcriptSentences = cleanTranscript
    ? cleanTranscript
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  const openingLine =
    transcriptSentences[0] ||
    (hookMechanics
      ? `Adapt this hook mechanic: ${hookMechanics}`
      : `Rewrite your opening hook around "${cleanTitle}".`);
  const middleBody =
    transcriptSentences.slice(1, 4).join(' ') ||
    pacingBeats.slice(0, 2).join(' · ') ||
    (cleanCaption ? `Core points from reference: ${cleanCaption.slice(0, 260)}` : 'Deliver 2-3 punchy proof beats with visual demonstrations.');
  const payoffLine =
    transcriptSentences.slice(4, 6).join(' ') ||
    takeaway;

  const statsSummary = `${formatOutlierMultiplier(reel.outlier_score)} outlier · ${formatCompactMetric(reel.views)} views · ${formatEngagementPercent(reel.engagement_rate)} eng`;
  const dayNumber = Math.max(1, (params.existingCount ?? 0) + 1);
  const draftId = `script-reel-${reel.shortcode}-${Date.now()}`;

  return {
    id: draftId,
    dayNumber,
    seriesTotal: Math.max(30, dayNumber),
    title: cleanTitle,
    subtitle: `Adapted from @${reel.creator_handle} · ${statsSummary}`,
    category: 'Reel Adaptation',
    targetLength: '35s',
    targetDurationSeconds: 35,
    goal: takeaway,
    source: 'generated',
    productionStage: 'scripted',
    createdAt: nowIso,
    updatedAt: nowIso,
    studioSetup: {
      framingAndLighting: visualStyle,
      bRollNeeded: [
        storyStructure || `Reference cut rhythm from @${reel.creator_handle} (${reel.permalink})`,
        ...pacingBeats.slice(0, 2),
      ]
        .filter(Boolean)
        .join(' · '),
    },
    timeline: [
      {
        id: `${draftId}-beat-1`,
        timeSegment: '0-3s',
        section: 'HOOK',
        visualCue: hookMechanics || 'Immediate pattern-interrupt opener matching the reference Reel framing',
        spokenScript: openingLine,
        onScreenText: cleanTitle.slice(0, 44),
      },
      {
        id: `${draftId}-beat-2`,
        timeSegment: '3-16s',
        section: 'VALUE',
        visualCue: pacingBeats[0] || 'Cut every 2-3 seconds with concrete visual proof or screen demo',
        spokenScript: middleBody,
        onScreenText: 'Step-by-step breakdown',
      },
      {
        id: `${draftId}-beat-3`,
        timeSegment: '16-28s',
        section: 'RETENTION',
        visualCue: pacingBeats[1] || 'Show the clear before/after result or counter-intuitive twist',
        spokenScript: payoffLine,
        onScreenText: 'The key shift',
      },
      {
        id: `${draftId}-beat-4`,
        timeSegment: '28-35s',
        section: 'CTA',
        visualCue: 'Direct-to-camera close with pinned prompt',
        spokenScript: 'Save this breakdown for your next shoot and comment what you want dissected next.',
        onScreenText: 'Save for your next shoot',
      },
    ],
    caption: cleanCaption
      ? `Inspired by @${reel.creator_handle} — rewrite in your own voice:\n\n${cleanCaption.slice(0, 280)}`
      : `Adapted from @${reel.creator_handle}'s ${formatOutlierMultiplier(reel.outlier_score)} outlier format.`,
  };
}
