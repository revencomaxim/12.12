import { stripMarkdownPlainText } from './markdownDisplay.ts';
import type { ViralVideoInsights, ViralVideoSubmission } from './onboardingUtils.ts';

export type PersonalWinnerSourceType =
  | 'instagram_scan'
  | 'video_url'
  | 'video_upload'
  | 'manual';

export type PersonalWinnerPlatform = 'instagram' | 'tiktok' | 'youtube' | 'other';

export type PersonalWinnerAnalysisSource =
  | 'frames_and_transcript'
  | 'transcript_only'
  | 'metrics_and_caption'
  | 'manual';

export interface PersonalWinnerHookBreakdown {
  spokenLinePattern: string;
  onScreenTextPattern: string;
  visualInterrupt: string;
}

export interface PersonalWinnerBeat {
  beat: number;
  time: string;
  role: string;
  mechanic: string;
  visualCue: string;
}

export interface PersonalWinnerRecord {
  id: string;
  sourceType: PersonalWinnerSourceType;
  platform: PersonalWinnerPlatform;
  sourceShortcode: string | null;
  sourceUrl: string | null;
  thumbnailUrl: string | null;
  title: string;
  views: number | null;
  likes: number | null;
  comments: number | null;
  outlierScore: number | null;
  durationSec: number | null;
  formatSubtype: string;
  hookBreakdown: PersonalWinnerHookBreakdown;
  beatsJson: PersonalWinnerBeat[];
  whyItWorked: string;
  howItWorked: string;
  repeatableFormula: string;
  analysisSource: PersonalWinnerAnalysisSource;
  analyzedAt?: string;
}

export interface ScannedInstagramReel {
  shortcode: string;
  url: string;
  thumbnailUrl: string | null;
  rawVideoUrl?: string | null;
  caption: string;
  captionExcerpt: string;
  views: number | null;
  likes: number | null;
  comments: number | null;
  outlierScore: number | null;
  durationSec: number | null;
  postedAt: string | null;
}

const VALID_SOURCE_TYPES = new Set<PersonalWinnerSourceType>([
  'instagram_scan',
  'video_url',
  'video_upload',
  'manual',
]);

const VALID_PLATFORMS = new Set<PersonalWinnerPlatform>([
  'instagram',
  'tiktok',
  'youtube',
  'other',
]);

const VALID_ANALYSIS_SOURCES = new Set<PersonalWinnerAnalysisSource>([
  'frames_and_transcript',
  'transcript_only',
  'metrics_and_caption',
  'manual',
]);

export const FORMAT_SUBTYPE_LABELS: Record<string, string> = {
  talking_head: 'Talking Head',
  broll_voiceover: 'B-Roll + Voiceover',
  split_screen: 'Split-Screen',
  silent_text_loop: 'Silent Text Loop',
  demo_tutorial: 'Demo / Tutorial',
  pov_story: 'POV / Story',
};

export function formatSubtypeLabel(subtype: string | null | undefined): string {
  const clean = String(subtype || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (clean && FORMAT_SUBTYPE_LABELS[clean]) {
    return FORMAT_SUBTYPE_LABELS[clean];
  }
  const readable = stripMarkdownPlainText(subtype || '').slice(0, 48);
  return readable || 'Short-Form Video';
}

export function normalizeFormatSubtype(raw: unknown): string {
  const clean = stripMarkdownPlainText(typeof raw === 'string' ? raw : '')
    .toLowerCase()
    .trim();
  if (!clean) return 'talking_head';
  if (clean.includes('split') || clean.includes('compar')) return 'split_screen';
  if (clean.includes('silent') || clean.includes('text_loop') || clean.includes('text loop')) {
    return 'silent_text_loop';
  }
  if (clean.includes('broll') || clean.includes('b-roll') || clean.includes('voiceover')) {
    return 'broll_voiceover';
  }
  if (
    clean.includes('demo') ||
    clean.includes('tutorial') ||
    clean.includes('screen') ||
    clean.includes('how')
  ) {
    return 'demo_tutorial';
  }
  if (clean.includes('pov') || clean.includes('story') || clean.includes('case')) {
    return 'pov_story';
  }
  if (clean.includes('talk')) return 'talking_head';
  const slug = clean.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
  return slug || 'talking_head';
}

export function formatAnalysisSourceLabel(source: PersonalWinnerAnalysisSource): string {
  switch (source) {
    case 'frames_and_transcript':
      return 'Frames + Transcript';
    case 'transcript_only':
      return 'Transcript Only';
    case 'metrics_and_caption':
      return 'Metrics + Caption';
    case 'manual':
      return 'Manual Notes';
  }
}

export function formatCompactCount(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return '';
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(value >= 10_000_000 ? 0 : 1).replace(/\.0$/, '')}M`;
  }
  if (value >= 1_000) {
    return `${(value / 1_000).toFixed(value >= 100_000 ? 0 : 1).replace(/\.0$/, '')}K`;
  }
  return String(Math.round(value));
}

export function formatDurationSeconds(sec: number | null | undefined): string {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec <= 0) return '';
  const rounded = Math.round(sec);
  if (rounded < 60) return `${rounded}s`;
  const mins = Math.floor(rounded / 60);
  const rem = rounded % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Strips raw Markdown formatting and scrubs any creator taboo words without mangling normal punctuation.
 */
export function sanitizeWinnerText(
  raw: unknown,
  maxLen: number,
  tabooWords?: readonly string[] | null
): string {
  let cleaned = stripMarkdownPlainText(typeof raw === 'string' ? raw : '');
  if (!cleaned) return '';

  if (Array.isArray(tabooWords) && tabooWords.length > 0) {
    for (const rawWord of tabooWords) {
      const word = String(rawWord || '').trim();
      if (word.length < 2) continue;
      const re = new RegExp(`\\b${escapeRegExp(word)}\\b`, 'gi');
      cleaned = cleaned.replace(re, '').replace(/\s{2,}/g, ' ').trim();
    }
  }

  // Clean stray punctuation artifacts left by scrubbed taboo words
  cleaned = cleaned
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/([,;:])\s*([,.;:!?])/g, '$2')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return cleaned.slice(0, maxLen).trim();
}

function toSafeNullableNumber(raw: unknown, maxDecimals = 0): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return null;
  if (maxDecimals <= 0) return Math.round(num);
  const factor = Math.pow(10, maxDecimals);
  return Math.round(num * factor) / factor;
}

function toSafeUrlOrNull(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/api/board/image-proxy?') || trimmed.startsWith('/api/media/image-proxy?')) {
    return trimmed.slice(0, 1200);
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString().slice(0, 1200);
    }
    return null;
  } catch {
    return null;
  }
}

export function sanitizePersonalWinner(
  raw: unknown,
  tabooWords?: readonly string[] | null,
  fallbackIndex = 1
): PersonalWinnerRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const sourceType: PersonalWinnerSourceType = VALID_SOURCE_TYPES.has(
    obj.sourceType as PersonalWinnerSourceType
  )
    ? (obj.sourceType as PersonalWinnerSourceType)
    : 'manual';

  const platform: PersonalWinnerPlatform = VALID_PLATFORMS.has(
    obj.platform as PersonalWinnerPlatform
  )
    ? (obj.platform as PersonalWinnerPlatform)
    : sourceType === 'instagram_scan'
      ? 'instagram'
      : 'other';

  const analysisSource: PersonalWinnerAnalysisSource = VALID_ANALYSIS_SOURCES.has(
    obj.analysisSource as PersonalWinnerAnalysisSource
  )
    ? (obj.analysisSource as PersonalWinnerAnalysisSource)
    : sourceType === 'manual'
      ? 'manual'
      : 'metrics_and_caption';

  const title = sanitizeWinnerText(obj.title, 160, tabooWords);
  const whyItWorked = sanitizeWinnerText(obj.whyItWorked, 600, tabooWords);
  const howItWorked = sanitizeWinnerText(obj.howItWorked, 600, tabooWords);
  const repeatableFormula = sanitizeWinnerText(obj.repeatableFormula, 420, tabooWords);
  const sourceUrl = toSafeUrlOrNull(obj.sourceUrl);
  const sourceShortcode =
    typeof obj.sourceShortcode === 'string' && obj.sourceShortcode.trim()
      ? obj.sourceShortcode.trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) || null
      : null;

  if (!title && !whyItWorked && !sourceUrl && !sourceShortcode) {
    return null;
  }

  const rawHook =
    obj.hookBreakdown && typeof obj.hookBreakdown === 'object'
      ? (obj.hookBreakdown as Record<string, unknown>)
      : {};

  const hookBreakdown: PersonalWinnerHookBreakdown = {
    spokenLinePattern: sanitizeWinnerText(rawHook.spokenLinePattern, 240, tabooWords),
    onScreenTextPattern: sanitizeWinnerText(rawHook.onScreenTextPattern, 240, tabooWords),
    visualInterrupt: sanitizeWinnerText(rawHook.visualInterrupt, 240, tabooWords),
  };

  const rawBeats = Array.isArray(obj.beatsJson) ? obj.beatsJson : [];
  const beatsJson: PersonalWinnerBeat[] = rawBeats
    .filter((b): b is Record<string, unknown> => Boolean(b && typeof b === 'object'))
    .slice(0, 10)
    .map((b, idx) => ({
      beat: Number.isFinite(Number(b.beat)) && Number(b.beat) > 0 ? Math.round(Number(b.beat)) : idx + 1,
      time: sanitizeWinnerText(b.time, 32) || `${idx * 5}s–${(idx + 1) * 5}s`,
      role: sanitizeWinnerText(b.role, 64, tabooWords) || (idx === 0 ? 'Hook' : 'Beat'),
      mechanic: sanitizeWinnerText(b.mechanic, 260, tabooWords),
      visualCue: sanitizeWinnerText(b.visualCue, 220, tabooWords),
    }))
    .filter((b) => Boolean(b.mechanic || b.visualCue));

  const id =
    typeof obj.id === 'string' && obj.id.trim()
      ? obj.id.trim().slice(0, 80)
      : sourceShortcode
        ? `winner-ig-${sourceShortcode}`
        : `winner-${fallbackIndex}-${Date.now().toString(36)}`;

  return {
    id,
    sourceType,
    platform,
    sourceShortcode,
    sourceUrl,
    thumbnailUrl: toSafeUrlOrNull(obj.thumbnailUrl),
    title: title || (sourceShortcode ? `Top Reel ${sourceShortcode}` : `Proven Winner #${fallbackIndex}`),
    views: toSafeNullableNumber(obj.views, 0),
    likes: toSafeNullableNumber(obj.likes, 0),
    comments: toSafeNullableNumber(obj.comments, 0),
    outlierScore: toSafeNullableNumber(obj.outlierScore, 1),
    durationSec: toSafeNullableNumber(obj.durationSec, 0),
    formatSubtype: normalizeFormatSubtype(obj.formatSubtype),
    hookBreakdown,
    beatsJson,
    whyItWorked,
    howItWorked,
    repeatableFormula,
    analysisSource,
    analyzedAt:
      typeof obj.analyzedAt === 'string' && obj.analyzedAt.trim()
        ? obj.analyzedAt.trim().slice(0, 64)
        : new Date().toISOString(),
  };
}

export function normalizePersonalWinnersList(
  raw: unknown,
  maxItems = 8,
  tabooWords?: readonly string[] | null
): PersonalWinnerRecord[] {
  if (!Array.isArray(raw)) return [];
  const seenKeys = new Set<string>();
  const out: PersonalWinnerRecord[] = [];

  for (let i = 0; i < raw.length && out.length < maxItems; i++) {
    const sanitized = sanitizePersonalWinner(raw[i], tabooWords, i + 1);
    if (!sanitized) continue;
    const dedupeKey = sanitized.sourceShortcode
      ? `sc:${sanitized.sourceShortcode.toLowerCase()}`
      : sanitized.sourceUrl
        ? `url:${sanitized.sourceUrl.toLowerCase()}`
        : `id:${sanitized.id.toLowerCase()}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);
    out.push(sanitized);
  }

  return out;
}

export function personalWinnerToViralSubmission(
  winner: PersonalWinnerRecord
): ViralVideoSubmission {
  const metricParts: string[] = [];
  if (winner.views !== null) metricParts.push(`${formatCompactCount(winner.views)} views`);
  if (winner.outlierScore !== null) metricParts.push(`${winner.outlierScore}x outlier`);
  if (winner.likes !== null && winner.likes > 0) metricParts.push(`${formatCompactCount(winner.likes)} likes`);

  const notesParts = [
    winner.hookBreakdown.spokenLinePattern
      ? `Hook: ${winner.hookBreakdown.spokenLinePattern}`
      : '',
    winner.whyItWorked ? `Why it worked: ${winner.whyItWorked}` : '',
    winner.howItWorked ? `How it worked: ${winner.howItWorked}` : '',
    winner.repeatableFormula ? `Formula: ${winner.repeatableFormula}` : '',
  ].filter(Boolean);

  return {
    id: winner.id,
    ...(winner.sourceUrl ? { url: winner.sourceUrl } : {}),
    title: winner.title.slice(0, 140),
    scriptOrNotes: notesParts.join(' | ').slice(0, 1500),
    ...(metricParts.length > 0 ? { viewsLabel: metricParts.join(' · ').slice(0, 40) } : {}),
    ...(winner.whyItWorked ? { engagementNotes: winner.whyItWorked.slice(0, 220) } : {}),
    format: formatSubtypeLabel(winner.formatSubtype),
  };
}

export function viralSubmissionToPersonalWinner(
  sub: ViralVideoSubmission,
  index = 1
): PersonalWinnerRecord {
  const url = toSafeUrlOrNull(sub.url);
  let platform: PersonalWinnerPlatform = 'other';
  if (url) {
    const lower = url.toLowerCase();
    if (lower.includes('instagram.com') || lower.includes('instagr.am')) platform = 'instagram';
    else if (lower.includes('tiktok.com')) platform = 'tiktok';
    else if (lower.includes('youtube.com') || lower.includes('youtu.be')) platform = 'youtube';
  }

  return {
    id: sub.id || `winner-manual-${index}`,
    sourceType: 'manual',
    platform,
    sourceShortcode: null,
    sourceUrl: url,
    thumbnailUrl: null,
    title: sanitizeWinnerText(sub.title, 160) || `Top-Performing Video #${index}`,
    views: null,
    likes: null,
    comments: null,
    outlierScore: null,
    durationSec: null,
    formatSubtype: normalizeFormatSubtype(sub.format),
    hookBreakdown: {
      spokenLinePattern: sanitizeWinnerText(sub.title, 200),
      onScreenTextPattern: '',
      visualInterrupt: '',
    },
    beatsJson: [],
    whyItWorked: sanitizeWinnerText(sub.engagementNotes || sub.scriptOrNotes, 500),
    howItWorked: sanitizeWinnerText(sub.scriptOrNotes, 500),
    repeatableFormula: '',
    analysisSource: 'manual',
    analyzedAt: new Date().toISOString(),
  };
}

/**
 * Compiles a unified `ViralVideoInsights` summary from one or more canonical PersonalWinnerRecords
 * so Step 07 synthesis and downstream Creator DNA / Script Studio prompts stay seamlessly synced.
 */
export function synthesizeViralInsightsFromWinners(
  winners: readonly PersonalWinnerRecord[],
  nicheLabel = 'your niche'
): ViralVideoInsights | null {
  if (!winners || winners.length === 0) return null;

  const provenHooks = Array.from(
    new Set(
      winners
        .flatMap((w) => [
          w.hookBreakdown.spokenLinePattern,
          w.hookBreakdown.onScreenTextPattern,
          w.title,
        ])
        .map((s) => s.trim())
        .filter((s) => s.length >= 6)
    )
  ).slice(0, 5);

  const pacingPatterns = Array.from(
    new Set(
      winners
        .flatMap((w) => [
          w.howItWorked,
          w.hookBreakdown.visualInterrupt
            ? `${formatSubtypeLabel(w.formatSubtype)}: ${w.hookBreakdown.visualInterrupt}`
            : '',
        ])
        .map((s) => s.trim())
        .filter((s) => s.length >= 8)
    )
  ).slice(0, 4);

  const winningTopics = Array.from(
    new Set(
      winners
        .map((w) => w.title.slice(0, 96).trim())
        .filter(Boolean)
    )
  ).slice(0, 5);

  const audienceTriggers = Array.from(
    new Set(
      winners
        .map((w) => w.whyItWorked.slice(0, 140).trim())
        .filter(Boolean)
    )
  ).slice(0, 5);

  const topFormula = winners.find((w) => w.repeatableFormula.trim())?.repeatableFormula || '';
  const summaryParts = winners
    .slice(0, 2)
    .map((w) => w.whyItWorked)
    .filter(Boolean);

  return {
    analyzedAt: new Date().toISOString(),
    summary:
      summaryParts.join(' ').slice(0, 560) ||
      `Analyzed ${winners.length} proven ${nicheLabel} winner${winners.length > 1 ? 's' : ''} to lock in your highest-retention hooks and formats.`,
    provenHooks,
    pacingPatterns,
    winningTopics,
    audienceTriggers,
    repeatableFormula:
      topFormula.slice(0, 380) ||
      `Lead with ${provenHooks[0] || `your proven ${nicheLabel} hook pattern`}, deliver fast tangible proof, and close with your signature format.`,
  };
}

/**
 * Computes statistical median across positive view counts (returns 0 if none).
 */
export function computeMedianViews(viewsList: readonly (number | null | undefined)[]): number {
  const valid = viewsList
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);
  if (valid.length === 0) return 0;
  const mid = Math.floor(valid.length / 2);
  if (valid.length % 2 === 1) return valid[mid];
  return (valid[mid - 1] + valid[mid]) / 2;
}

export interface RawScannedReelInput {
  shortcode: string;
  url: string;
  thumbnailUrl: string | null;
  rawVideoUrl?: string | null;
  caption: string;
  views: number | null;
  likes: number | null;
  comments: number | null;
  durationSec: number | null;
  postedAt: string | null;
}

/**
 * Computes `creatorMedianViews`, assigns `outlierScore = round(views / median, 1)`,
 * and ranks the top `limit` (default 8) Reels by composite outlier score + views.
 */
export function rankInstagramTopReels(
  reels: readonly RawScannedReelInput[],
  limit = 8
): {
  creatorMedianViews: number;
  topReels: ScannedInstagramReel[];
} {
  const deduped: RawScannedReelInput[] = [];
  const seen = new Set<string>();
  for (const r of reels) {
    const code = String(r.shortcode || '').trim();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    deduped.push(r);
  }

  const creatorMedianViews = computeMedianViews(deduped.map((r) => r.views));
  const maxViews = Math.max(
    1,
    ...deduped.map((r) => (typeof r.views === 'number' && r.views > 0 ? r.views : 0))
  );

  const enriched = deduped.map((r) => {
    const views = typeof r.views === 'number' && Number.isFinite(r.views) && r.views >= 0 ? Math.round(r.views) : null;
    const likes = typeof r.likes === 'number' && Number.isFinite(r.likes) && r.likes >= 0 ? Math.round(r.likes) : null;
    const comments =
      typeof r.comments === 'number' && Number.isFinite(r.comments) && r.comments >= 0
        ? Math.round(r.comments)
        : null;
    const outlierScore =
      views !== null && views > 0 && creatorMedianViews > 0
        ? Number((views / creatorMedianViews).toFixed(1))
        : null;

    const cleanCaption = stripMarkdownPlainText(r.caption || '');
    const captionExcerpt = cleanCaption.slice(0, 140);

    // Composite score: prioritize outlier multiple + log-normalized raw views + engagement tiebreaker
    const normOutlier = outlierScore !== null ? Math.min(outlierScore, 20) / 20 : 0;
    const normViews = views !== null && views > 0 ? Math.log10(views + 10) / Math.log10(maxViews + 10) : 0;
    const normEngagement =
      (likes || 0) > 0 ? Math.min(1, Math.log10((likes || 0) + (comments || 0) * 4 + 10) / 6) : 0;
    const compositeScore = normOutlier * 0.55 + normViews * 0.35 + normEngagement * 0.1;

    return {
      compositeScore,
      reel: {
        shortcode: r.shortcode,
        url: r.url,
        thumbnailUrl: r.thumbnailUrl,
        ...(r.rawVideoUrl ? { rawVideoUrl: r.rawVideoUrl } : {}),
        caption: cleanCaption.slice(0, 1200),
        captionExcerpt,
        views,
        likes,
        comments,
        outlierScore,
        durationSec:
          typeof r.durationSec === 'number' && Number.isFinite(r.durationSec) && r.durationSec > 0
            ? Math.round(r.durationSec)
            : null,
        postedAt: r.postedAt || null,
      } satisfies ScannedInstagramReel,
    };
  });

  enriched.sort((a, b) => {
    if (b.compositeScore !== a.compositeScore) return b.compositeScore - a.compositeScore;
    return (b.reel.views || 0) - (a.reel.views || 0);
  });

  return {
    creatorMedianViews: Math.round(creatorMedianViews),
    topReels: enriched.slice(0, Math.max(1, limit)).map((item) => item.reel),
  };
}
