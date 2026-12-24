import type { ScriptBlueprint, VideoAnalysisResult } from '../types/script.ts';
import type { InstagramPulsePost, InstagramReelContextRecord } from './instagramPulseUtils.ts';
import type { UiLanguage } from '../i18n/supportedLanguages.ts';
import { getIntlLocale } from '../i18n/formatters.ts';

export const INSTAGRAM_GRAPH_MEDIA_FIELDS =
  'id,caption,permalink,shortcode,thumbnail_url,media_url,timestamp,media_type,like_count,comments_count';

export type ReelLikeInput = Partial<
  Pick<
    InstagramPulsePost,
    | 'id'
    | 'shortcode'
    | 'url'
    | 'permalink'
    | 'isVideo'
    | 'title'
    | 'caption'
    | 'viewCount'
    | 'likeCount'
    | 'commentCount'
    | 'takenAt'
    | 'timestamp'
    | 'publishedLabel'
    | 'thumbnailUrl'
    | 'thumbnail_url'
    | 'videoUrl'
    | 'media_url'
    | 'customTitle'
    | 'aiTopicTitle'
    | 'linkedScriptId'
    | 'attachedAnalysisId'
    | 'attachedTranscript'
    | 'attachedHookSummary'
    | 'contextSource'
    | 'contextUpdatedAt'
  >
>;

/**
 * Extracts an Instagram shortcode from a permalink/URL while strictly preserving
 * its exact original case (Instagram shortcodes are case-sensitive).
 */
export function extractCaseSensitiveShortcodeFromUrl(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const match = rawUrl
    .trim()
    .match(/instagram\.com\/(?:[^/?#]+\/)?(?:reel|reels|p|tv)\/([A-Za-z0-9_-]{5,32})/i);
  return match?.[1] || null;
}

/**
 * Resolves the exact case-sensitive Instagram permalink for a Reel/Post.
 * Never mutates the shortcode casing with .toUpperCase() or .toLowerCase().
 */
export function getReelPermalink(reel: ReelLikeInput | null | undefined): string {
  if (!reel) return '';
  const candidates = [reel.permalink, reel.url];
  for (const raw of candidates) {
    if (typeof raw === 'string' && /^https?:\/\/(?:www\.)?instagram\.com\//i.test(raw.trim())) {
      const trimmed = raw.trim();
      const extracted = extractCaseSensitiveShortcodeFromUrl(trimmed);
      // If we have an explicit original-case shortcode that matches case-insensitively,
      // make sure the URL uses the original-case shortcode rather than an uppercased copy.
      if (
        extracted &&
        reel.shortcode &&
        extracted.toLowerCase() === reel.shortcode.trim().toLowerCase() &&
        extracted !== reel.shortcode.trim() &&
        extracted === extracted.toUpperCase() &&
        reel.shortcode.trim() !== reel.shortcode.trim().toUpperCase()
      ) {
        const kind = reel.isVideo === false ? 'p' : 'reel';
        return `https://www.instagram.com/${kind}/${reel.shortcode.trim()}/`;
      }
      return trimmed;
    }
  }
  const cleanCode = typeof reel.shortcode === 'string' ? reel.shortcode.trim() : '';
  if (!cleanCode) return '';
  const kind = reel.isVideo === false ? 'p' : 'reel';
  return `https://www.instagram.com/${kind}/${cleanCode}/`;
}

export function getReelThumbnailUrl(reel: ReelLikeInput | null | undefined): string {
  if (!reel) return '';
  const raw = (reel.thumbnailUrl || reel.thumbnail_url || '').trim();
  return raw;
}

/**
 * Detects raw placeholder / shortcode-derived strings like "REEL DGDYVJWSTA_",
 * "Reel DgdyVJwSta_", "Instagram Reel ABC123xyz", or bare shortcodes so they are
 * NEVER shown as user-facing titles.
 */
export function isRawShortcodeTitle(rawText?: string | null, shortcode?: string | null): boolean {
  const text = (rawText || '').replace(/\s+/g, ' ').trim();
  if (!text) return true;

  const cleanCode = (shortcode || '').trim();
  if (cleanCode) {
    const lowerText = text.toLowerCase();
    const lowerCode = cleanCode.toLowerCase();
    if (
      lowerText === lowerCode ||
      lowerText === `reel ${lowerCode}` ||
      lowerText === `post ${lowerCode}` ||
      lowerText === `video ${lowerCode}` ||
      lowerText === `instagram reel ${lowerCode}` ||
      lowerText === `instagram post ${lowerCode}` ||
      lowerText === `instagram video ${lowerCode}` ||
      new RegExp(`^(?:instagram\\s+)?(?:reel|post|video)\\s*[#(:-]?\\s*${lowerCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[)]?$`, 'i').test(text)
    ) {
      return true;
    }
  }

  // Generic pattern: "Reel <shortcode>" / "Post <shortcode>" / "Instagram Reel <shortcode>"
  // where the token looks like a base64-url Instagram shortcode (6+ chars, alphanumeric/_/-)
  if (/^(?:instagram\s+)?(?:reel|post|video)\s+[A-Za-z0-9_-]{6,32}$/i.test(text)) {
    return true;
  }

  // Pattern with creator prefix: "Creator — Instagram Reel (DgdyVJwSta_)"
  if (/instagram\s+(?:reel|post)\s*\([A-Za-z0-9_-]{6,32}\)\s*$/i.test(text)) {
    return true;
  }

  // Bare single-token shortcode with mixed case/underscores/digits (e.g. "DGDYVJWSTA_", "DgdyVJwSta_")
  if (
    /^[A-Za-z0-9_-]{8,32}$/.test(text) &&
    (/[0-9_-]/.test(text) || (/[A-Z]/.test(text) && /[a-z]/.test(text)) || text === text.toUpperCase())
  ) {
    return true;
  }

  return false;
}

/**
 * Formats the Reel's posted timestamp cleanly as "Mon DD, YYYY" (e.g. "Dec 4, 2026").
 */
export function getReelFormattedPostedDate(
  reel: ReelLikeInput | null | undefined,
  uiLanguage: UiLanguage = 'en'
): string {
  if (!reel) return '';

  const locale = getIntlLocale(uiLanguage);
  const formatDate = (date: Date): string => {
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString(locale, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  };

  if (typeof reel.timestamp === 'string' && reel.timestamp.trim()) {
    const parsed = new Date(reel.timestamp.trim());
    const formatted = formatDate(parsed);
    if (formatted) return formatted;
  }

  if (typeof reel.takenAt === 'number' && Number.isFinite(reel.takenAt) && reel.takenAt > 0) {
    const ms = reel.takenAt > 1e12 ? reel.takenAt : reel.takenAt * 1000;
    const formatted = formatDate(new Date(ms));
    if (formatted) return formatted;
  }

  if (typeof reel.publishedLabel === 'string' && reel.publishedLabel.trim()) {
    const raw = reel.publishedLabel.trim();
    const directParsed = new Date(raw);
    if (!Number.isNaN(directParsed.getTime()) && /\d{4}/.test(raw)) {
      return formatDate(directParsed);
    }
    return raw;
  }

  return '';
}

/**
 * Extracts the first clean hook/sentence line from a Reel caption:
 * strips leading emojis/symbols, #hashtags, and @mentions, and trims cleanly to ~55 chars.
 */
export function cleanCaptionHookLine(caption?: string | null, maxLen = 55): string {
  if (!caption || typeof caption !== 'string') return '';

  const lines = caption
    .split(/\r?\n+/)
    .map((line) =>
      line
        .replace(/#[\p{L}\p{N}_.]+/gu, ' ')
        .replace(/@[A-Za-z0-9_.]+/g, ' ')
        .replace(/https?:\/\/\S+/gi, ' ')
        // Strip leading emojis, symbols, bullets, punctuation
        .replace(/^[\p{Extended_Pictographic}\p{Emoji_Component}\p{Symbol}\p{Punctuation}\uFE0F\u200D\s]+/gu, '')
        // Strip stray inline variation selectors
        .replace(/[\uFE0F\u200D]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter((line) => line.length >= 4 && !isRawShortcodeTitle(line));

  if (lines.length === 0) return '';

  const firstLine = lines[0];
  // Prefer the first sentence if it is a complete readable hook
  const sentenceMatch = firstLine.match(/^(.+?[.!?])(?:\s+|$)/);
  const candidate =
    sentenceMatch && sentenceMatch[1].trim().length >= 8
      ? sentenceMatch[1].trim()
      : firstLine;

  if (candidate.length <= maxLen) return candidate;

  const sliced = candidate.slice(0, maxLen).trim();
  const lastSpace = sliced.lastIndexOf(' ');
  const trimmed = lastSpace >= Math.floor(maxLen * 0.55) ? sliced.slice(0, lastSpace) : sliced;
  return `${trimmed.replace(/[,;:\-–—\s]+$/, '')}…`;
}

export function tokenizeForMatching(text: string): string[] {
  const STOP_WORDS = new Set([
    'the', 'and', 'for', 'your', 'with', 'this', 'that', 'you', 'are', 'from', 'have', 'not',
    'but', 'how', 'why', 'what', 'when', 'where', 'into', 'just', 'like', 'about', 'more',
    'reel', 'video', 'post', 'instagram', 'day', 'part',
  ]);
  return Array.from(
    new Set(
      (text || '')
        .toLowerCase()
        .replace(/#[\p{L}\p{N}_]+/gu, ' ')
        .replace(/@[A-Za-z0-9_.]+/g, ' ')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !STOP_WORDS.has(w))
    )
  );
}

/**
 * Matches a Reel to a Vault ScriptBlueprint using strict priority:
 * 1) Explicit reel.linkedScriptId
 * 2) Matching permalink / shortcode in script.performanceLog.publishedReelUrl (or caption/goal)
 * 3) Closest caption + Posted productionStage token overlap
 */
export function findMatchingVaultScript(
  reel: ReelLikeInput | null | undefined,
  vaultScripts: readonly ScriptBlueprint[] = []
): ScriptBlueprint | null {
  if (!reel || !Array.isArray(vaultScripts) || vaultScripts.length === 0) return null;

  // 1. Explicit link by ID
  if (reel.linkedScriptId) {
    const exactById = vaultScripts.find((s) => s.id === reel.linkedScriptId);
    if (exactById) return exactById;
  }

  // 2. Match by permalink or shortcode
  const reelCode =
    (reel.shortcode || '').trim() ||
    extractCaseSensitiveShortcodeFromUrl(reel.permalink || reel.url) ||
    '';
  const reelCodeLower = reelCode.toLowerCase();
  const reelPermalinkLower = getReelPermalink(reel).toLowerCase().replace(/\/+$/, '');

  if (reelCodeLower) {
    for (const script of vaultScripts) {
      const pubUrl = (script.performanceLog?.publishedReelUrl || '').trim();
      const pubCode = extractCaseSensitiveShortcodeFromUrl(pubUrl);
      if (pubCode && pubCode.toLowerCase() === reelCodeLower) {
        return script;
      }
      if (
        pubUrl &&
        reelPermalinkLower &&
        pubUrl.toLowerCase().replace(/\/+$/, '') === reelPermalinkLower
      ) {
        return script;
      }
      // Also check if shortcode URL was pasted into caption or goal
      const combinedRefs = `${script.caption || ''} ${script.goal || ''}`;
      if (
        /instagram\.com\/(?:[^/?#]+\/)?(?:reel|reels|p)\//i.test(combinedRefs) &&
        combinedRefs.toLowerCase().includes(`/${reelCodeLower}`)
      ) {
        return script;
      }
    }
  }

  // 3. Closest caption + Posted stage match
  const cleanCaption = cleanCaptionHookLine(reel.caption, 240) || (reel.caption || '').trim();
  const captionTokens = tokenizeForMatching(cleanCaption);
  if (captionTokens.length >= 3) {
    const postedScripts = vaultScripts.filter((s) => s.productionStage === 'posted');
    let bestMatch: ScriptBlueprint | null = null;
    let bestScore = 0;

    for (const script of postedScripts) {
      const scriptCorpus = [
        script.title,
        script.subtitle,
        script.caption,
        ...(script.timeline || []).map(
          (b: NonNullable<ScriptBlueprint['timeline']>[number]) =>
            `${b.onScreenText || ''} ${b.spokenScript || ''}`
        ),
      ].join(' ');
      const scriptTokenSet = new Set(tokenizeForMatching(scriptCorpus));
      const overlapCount = captionTokens.filter((tok) => scriptTokenSet.has(tok)).length;
      const ratio = overlapCount / Math.max(1, Math.min(captionTokens.length, 10));
      if (overlapCount >= 3 && ratio >= 0.4 && overlapCount > bestScore) {
        bestScore = overlapCount;
        bestMatch = script;
      }
    }

    if (bestMatch) return bestMatch;
  }

  return null;
}

/**
 * Smart Human-Readable Title Resolver (No Raw Shortcodes).
 * Strict fallback priority:
 * 1) Linked/matched Vault script title (by linkedScriptId, permalink/shortcode, or closest caption + Posted stage)
 * 2) User-assigned customTitle or AI-analyzed aiTopicTitle (or non-shortcode stored title)
 * 3) First clean sentence/hook line of reel.caption (strip leading emojis, #hashtags, @mentions, trimmed to ~55 chars)
 * 4) Clean date fallback: "Top Reel · Posted [Mon DD, YYYY]"
 */
export function getReelDisplayTitle(
  reel: ReelLikeInput | null | undefined,
  vaultScripts: readonly ScriptBlueprint[] = [],
  uiLanguage: UiLanguage = 'en'
): string {
  if (!reel) return 'Top Reel';

  // 1. Linked or matched Vault script title
  const matchedScript = findMatchingVaultScript(reel, vaultScripts);
  if (matchedScript?.title?.trim() && !isRawShortcodeTitle(matchedScript.title, reel.shortcode)) {
    return matchedScript.title.trim();
  }

  // 2. User-assigned custom title or AI-analyzed topic title
  if (reel.customTitle?.trim() && !isRawShortcodeTitle(reel.customTitle, reel.shortcode)) {
    return reel.customTitle.trim();
  }
  if (reel.aiTopicTitle?.trim() && !isRawShortcodeTitle(reel.aiTopicTitle, reel.shortcode)) {
    return reel.aiTopicTitle.trim();
  }

  // 3. First clean sentence/hook line of reel.caption (~55 chars)
  const captionHook = cleanCaptionHookLine(reel.caption, 55);
  if (captionHook && !isRawShortcodeTitle(captionHook, reel.shortcode)) {
    return captionHook;
  }

  // Also check reel.title ONLY if it is a clean human-readable title (never a raw shortcode)
  if (reel.title?.trim() && !isRawShortcodeTitle(reel.title, reel.shortcode)) {
    const cleanedStored = cleanCaptionHookLine(reel.title, 55) || reel.title.trim().slice(0, 55);
    if (cleanedStored && !isRawShortcodeTitle(cleanedStored, reel.shortcode)) {
      return cleanedStored;
    }
  }

  // 4. Clean date fallback — NEVER raw shortcodes like "REEL DGDYVJWSTA_"
  const postedDate = getReelFormattedPostedDate(reel, uiLanguage);
  if (postedDate) {
    return `Top Reel · Posted ${postedDate}`;
  }
  return 'Top Reel · Posted Recently';
}

export type ReelContextStatusKind =
  | 'script_linked'
  | 'video_analyzed'
  | 'summary_attached'
  | 'caption_ready'
  | 'needs_context';

export interface ReelContextEvaluation {
  hasRichContext: boolean;
  status: ReelContextStatusKind;
  badgeLabel: string;
  matchedScript: ScriptBlueprint | null;
  matchedAnalysis: VideoAnalysisResult | null;
  cleanCaption: string;
  transcriptOrBeats: string;
}

/**
 * Strips hashtags/mentions/URLs to measure how much meaningful text exists in a caption.
 */
export function getMeaningfulCaptionText(caption?: string | null): string {
  if (!caption || typeof caption !== 'string') return '';
  return caption
    .replace(/#[\p{L}\p{N}_.]+/gu, ' ')
    .replace(/@[A-Za-z0-9_.]+/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Checks whether the AI has real video/script context before dissecting an Outlier Winner
 * so Gemini NEVER hallucinates a fake breakdown from just a shortcode + view count.
 */
export function evaluateReelContextStatus(
  reel: ReelLikeInput | null | undefined,
  vaultScripts: readonly ScriptBlueprint[] = [],
  savedAnalyses: readonly VideoAnalysisResult[] = []
): ReelContextEvaluation {
  if (!reel) {
    return {
      hasRichContext: false,
      status: 'needs_context',
      badgeLabel: 'Needs Context',
      matchedScript: null,
      matchedAnalysis: null,
      cleanCaption: '',
      transcriptOrBeats: '',
    };
  }

  const matchedScript = findMatchingVaultScript(reel, vaultScripts);
  const cleanCaption = getMeaningfulCaptionText(reel.caption);

  const matchedAnalysis =
    (reel.attachedAnalysisId
      ? savedAnalyses.find((a) => a.id === reel.attachedAnalysisId) || null
      : null) ||
    (reel.shortcode
      ? savedAnalyses.find((a) =>
          (a.fileName || '').toLowerCase().includes(reel.shortcode!.trim().toLowerCase())
        ) || null
      : null);

  if (matchedScript) {
    const beatsSummary = (matchedScript.timeline || [])
      .map(
        (b, idx) =>
          `Beat ${idx + 1} (${b.timeSegment || ''} · ${b.section}): ${
            b.spokenScript || b.voiceover || b.visualCue || ''
          }${b.onScreenText ? ` [On-Screen: ${b.onScreenText}]` : ''}`
      )
      .join('\n');
    return {
      hasRichContext: true,
      status: 'script_linked',
      badgeLabel: 'Script Linked',
      matchedScript,
      matchedAnalysis,
      cleanCaption,
      transcriptOrBeats: beatsSummary,
    };
  }

  if (matchedAnalysis || (reel.attachedTranscript && reel.attachedTranscript.trim().length >= 25)) {
    const analysisText = matchedAnalysis
      ? [
          `Summary: ${matchedAnalysis.summary}`,
          `Why It Worked: ${matchedAnalysis.overallScoreWhyItWorked}`,
          `Visual Hook: ${matchedAnalysis.hookDeconstruction?.visualHook || ''}`,
          `Spoken Hook: ${matchedAnalysis.hookDeconstruction?.spokenHook || ''}`,
          `On-Screen Text Style: ${matchedAnalysis.hookDeconstruction?.onScreenTextStyle || ''}`,
          `Cut Cadence: ${matchedAnalysis.pacingAndEditing?.averageCutCadence || ''}`,
          ...(matchedAnalysis.shotByShot || [])
            .slice(0, 8)
            .map((s) => `[${s.timestamp}] ${s.shotType}: ${s.visualDetail} | Audio/Text: ${s.audioAndText}`),
        ]
          .filter(Boolean)
          .join('\n')
      : (reel.attachedTranscript || '').trim();

    return {
      hasRichContext: true,
      status: 'video_analyzed',
      badgeLabel: 'Video Analyzed',
      matchedScript: null,
      matchedAnalysis,
      cleanCaption,
      transcriptOrBeats: analysisText,
    };
  }

  if (reel.attachedHookSummary && reel.attachedHookSummary.trim().length >= 15) {
    return {
      hasRichContext: true,
      status: 'summary_attached',
      badgeLabel: 'Summary Attached',
      matchedScript: null,
      matchedAnalysis: null,
      cleanCaption,
      transcriptOrBeats: reel.attachedHookSummary.trim(),
    };
  }

  if (cleanCaption.length > 80) {
    return {
      hasRichContext: true,
      status: 'caption_ready',
      badgeLabel: 'Caption Ready',
      matchedScript: null,
      matchedAnalysis: null,
      cleanCaption,
      transcriptOrBeats: cleanCaption,
    };
  }

  return {
    hasRichContext: false,
    status: 'needs_context',
    badgeLabel: 'Needs Context',
    matchedScript: null,
    matchedAnalysis: null,
    cleanCaption,
    transcriptOrBeats: '',
  };
}

export interface BuildDissectionPromptParams {
  kind: 'winner' | 'flop';
  reel: ReelLikeInput;
  displayTitle: string;
  permalink: string;
  views?: number | null;
  medianMultiplier: number;
  metricLabel: string;
  postedDate: string;
  context: ReelContextEvaluation;
}

/**
 * Builds a grounded, context-rich dissection prompt containing the Reel's real title,
 * case-sensitive permalink, caption, transcript/beats, and performance metrics.
 */
export function buildContextAwareDissectionPrompt(params: BuildDissectionPromptParams): string {
  const {
    kind,
    reel,
    displayTitle,
    permalink,
    views,
    medianMultiplier,
    metricLabel,
    postedDate,
    context,
  } = params;

  const lines: string[] = [];
  if (kind === 'winner') {
    lines.push(
      `Dissect my outlier winning Instagram Reel "${displayTitle}" and write a brand-new follow-up short-form script using its proven hook, pacing rhythm, and retention structure in my Voice DNA.`
    );
  } else {
    lines.push(
      `Run Flop Rescue on my underperforming Instagram Reel "${displayTitle}": diagnose why the 0-3s hook stalled and write a high-retention replacement script in my Voice DNA.`
    );
  }

  lines.push('');
  lines.push('REEL METADATA & PERFORMANCE:');
  lines.push(`- Title: ${displayTitle}`);
  if (permalink) lines.push(`- Reel Permalink: ${permalink}`);
  if (postedDate) lines.push(`- Posted Date: ${postedDate}`);
  if (typeof views === 'number' && views > 0) {
    lines.push(`- Views: ${views.toLocaleString()} (${medianMultiplier}x median)`);
  } else {
    lines.push(`- Performance: ${metricLabel}`);
  }
  lines.push(`- Context Source: ${context.badgeLabel}`);

  if (reel.caption && reel.caption.trim()) {
    lines.push('');
    lines.push('REAL INSTAGRAM CAPTION:');
    lines.push(reel.caption.trim().slice(0, 1400));
  }

  if (context.matchedScript) {
    lines.push('');
    lines.push(`LINKED VAULT SCRIPT ("${context.matchedScript.title}" · ${context.matchedScript.targetLength}):`);
    if (context.matchedScript.goal) {
      lines.push(`Goal: ${context.matchedScript.goal}`);
    }
    if (context.transcriptOrBeats) {
      lines.push(context.transcriptOrBeats.slice(0, 2600));
    }
  } else if (context.status === 'video_analyzed' && context.transcriptOrBeats) {
    lines.push('');
    lines.push('GEMINI VIDEO BREAKDOWN & TRANSCRIPT:');
    lines.push(context.transcriptOrBeats.slice(0, 2600));
  } else if (context.status === 'summary_attached' && context.transcriptOrBeats) {
    lines.push('');
    lines.push('CREATOR SPOKEN HOOK / SUMMARY:');
    lines.push(context.transcriptOrBeats.slice(0, 1800));
  }

  lines.push('');
  lines.push(
    'INSTRUCTIONS: Ground every takeaway strictly in the real Reel context above (never invent scenes or lines that were not in this Reel). Break down why the 0-3s hook and pacing worked, then save a complete, ready-to-film new follow-up script in my Voice DNA.'
  );

  return lines.join('\n');
}

export function buildReelContextRecordFromPost(
  reel: ReelLikeInput,
  patch: Partial<InstagramReelContextRecord>
): InstagramReelContextRecord {
  const shortcode = (patch.shortcode || reel.shortcode || '').trim();
  const permalink = patch.permalink || getReelPermalink({ ...reel, shortcode });
  const nowIso = new Date().toISOString();
  const rawTimestamp =
    patch.timestamp ||
    reel.timestamp ||
    (typeof reel.takenAt === 'number' && reel.takenAt > 0
      ? new Date(reel.takenAt > 1e12 ? reel.takenAt : reel.takenAt * 1000).toISOString()
      : '');

  return {
    reelId: (patch.reelId ?? reel.id ?? '').trim().slice(0, 128),
    shortcode: shortcode.slice(0, 64),
    permalink: permalink.slice(0, 500),
    caption: (patch.caption ?? reel.caption ?? '').slice(0, 4000),
    thumbnailUrl: (patch.thumbnailUrl ?? getReelThumbnailUrl(reel)).slice(0, 1000),
    mediaUrl: (patch.mediaUrl ?? reel.videoUrl ?? reel.media_url ?? '').slice(0, 1000),
    timestamp: rawTimestamp.slice(0, 60),
    customTitle: (patch.customTitle ?? reel.customTitle ?? '').trim().slice(0, 200),
    aiTopicTitle: (patch.aiTopicTitle ?? reel.aiTopicTitle ?? '').trim().slice(0, 200),
    linkedScriptId: (patch.linkedScriptId ?? reel.linkedScriptId ?? '').trim().slice(0, 128),
    attachedAnalysisId: (patch.attachedAnalysisId ?? reel.attachedAnalysisId ?? '').trim().slice(0, 128),
    attachedTranscript: (patch.attachedTranscript ?? reel.attachedTranscript ?? '').trim().slice(0, 6000),
    attachedHookSummary: (patch.attachedHookSummary ?? reel.attachedHookSummary ?? '').trim().slice(0, 3000),
    contextSource: patch.contextSource ?? reel.contextSource ?? 'none',
    updatedAt: nowIso,
  };
}
