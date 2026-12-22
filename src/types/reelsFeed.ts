import type {
  VideoRadarFormatFilter,
  VideoRadarFormatId,
  VideoRadarFormatSource,
  VideoRadarStoredFormat,
} from '../utils/videoRadarFormats.ts';
export { normalizeNicheKey } from '../utils/nicheKeyUtils.ts';
export type {
  VideoRadarFormatFilter,
  VideoRadarFormatId,
  VideoRadarFormatSource,
  VideoRadarStoredFormat,
} from '../utils/videoRadarFormats.ts';

export type ReelsFeedSortOption =
  | 'fresh_mix'
  | 'outlier_score'
  | 'views'
  | 'posted_at'
  | 'engagement_rate';

export type ReelsFeedTabOption = 'all' | 'tracked' | 'vault';

export interface GlobalCreatorItem {
  handle: string;
  display_name?: string | null;
  full_name: string | null;
  avatar_r2_url: string | null;
  followers_count: number;
  median_views: number;
  last_synced_at: string | null;
  niche_tags?: string[] | null;
  is_tracked?: boolean;
  updated_at?: string | null;
}

export const CURRENT_REEL_ANALYSIS_VERSION = 2;
export const MULTIMODAL_REEL_ANALYSIS_VERSION = 3;

export type ReelDetectedFormat = VideoRadarFormatId;

export interface ReelVisualBlueprint {
  shotCountEst: number;
  dominantFraming: string;
  cameraMotionStyle: string;
  lightingAndColorMood: string;
  cutCadenceSec: number;
  onScreenTextStyle: string;
  audioStyle: string;
}

export type ReelExtractedCtaType =
  | 'self_dm_share'
  | 'comment_keyword'
  | 'follow_identity'
  | 'save_reference'
  | 'link_bio'
  | 'hard_cut_none';

export interface ReelExtractedCtaMechanic {
  type: ReelExtractedCtaType;
  description: string;
}

export interface ReelAiBreakdownBeat {
  label: string;
  startSec: number;
  endSec: number;
  purpose: string;
  hookOrTransitionCue?: string;
  wordCountEst?: number;
}

export type ReelAiBreakdownBeatEntry = string | ReelAiBreakdownBeat;

export interface ReelAiBreakdown {
  analysisVersion?: number;
  dnaAgnostic?: boolean;
  hasVisualFrames?: boolean;
  analysisDepth?: 'full_multimodal' | 'transcript_only' | 'metadata_only';
  estimatedDurationSec?: number;
  detectedFormat?: ReelDetectedFormat;
  visualBlueprint?: ReelVisualBlueprint | null;
  extractedCtaMechanic?: ReelExtractedCtaMechanic | null;
  openLoopMechanic?: string | null;
  hookMechanics: string;
  pacingAndRetentionBeats: ReelAiBreakdownBeatEntry[];
  visualLightingEditingStyle: string;
  storyStructure: string;
  whyItOutperformed: string;
  reusableTakeaway: string;
  generatedAt?: string;
}

export type VaultAnalysisStatus = 'idle' | 'queued' | 'analyzing' | 'ready' | 'failed';

export interface ReelDeepAnalysisHookMechanic {
  type: string;
  openingLine: string;
  whyItStopsScroll: string;
  first3SecVisual: string;
}

export interface ReelDeepAnalysisBeat {
  index: number;
  label: string;
  startSec: number;
  endSec: number;
  summary: string;
  visualAction: string;
  retentionRole: string;
}

export interface ReelDeepAnalysisProductionSpecs {
  pacing: string;
  lighting: string;
  framing: string;
  audioStyle: string;
  videoFormat: VideoRadarFormatId | string;
}

export interface ReelDeepAnalysisJson {
  transcript: string;
  onScreenText: string[];
  hookMechanic: ReelDeepAnalysisHookMechanic;
  beats: ReelDeepAnalysisBeat[];
  category: string;
  tags: string[];
  productionSpecs: ReelDeepAnalysisProductionSpecs;
  viralFormula: string;
  analysisDepth?: 'full_multimodal' | 'transcript_only' | 'metadata_only';
  analyzedAt?: string;
}

export interface VaultBeatQuestionItem {
  id: string;
  label: string;
  question: string;
  whyNeeded: string;
  targetBeatIndex: number;
  targetBeatLabel: string;
  quickOptions: string[];
  placeholder?: string;
}

export interface VaultRecommendedBrief {
  targetLength: 20 | 35 | 45 | 60 | 90;
  deliveryFormat: string;
  videoGoal: string;
  storyAngleKey: 'turning_point' | 'visual_proof' | 'friction_mistake' | 'debatable_take';
  endingStyle: 'clean_cut' | 'comment_debate' | 'dm_keyword' | 'loop_to_hook' | 'soft_follow';
  deliveryTone: 'raw_unfiltered' | 'cinematic_calm' | 'sharp_contrarian' | 'tactical_fast';
  footageReality: 'shooting_fresh' | 'existing_broll' | 'screen_timeline' | 'image_notes';
  ideaSparks: string[];
  hookSparks: string[];
  angleSparks: string[];
  beatQuestions: VaultBeatQuestionItem[];
  blueprintSummary: string;
}

export interface VaultDnaAdaptPrepJson {
  whyItFitsYourDna: string;
  vaultCategory: string;
  vaultTags: string[];
  recommendedBrief: VaultRecommendedBrief;
  dnaFingerprint?: string;
  preparedAt?: string;
  isLightweightGuestPrep?: boolean;
}

export interface VaultAnalysisStatusItem {
  shortcode: string;
  status: VaultAnalysisStatus;
  vaultCategory: string | null;
  vaultTags: string[];
  hasAdaptPrep: boolean;
  dnaFingerprint: string | null;
  dnaAdaptPrep: VaultDnaAdaptPrepJson | null;
  deepAnalysis: ReelDeepAnalysisJson | null;
  error: string | null;
  updatedAt: string | null;
}

export interface GlobalReelItem {
  shortcode: string;
  permalink: string;
  creator_handle: string;
  title: string;
  caption: string | null;
  thumb_r2_url: string | null;
  thumb_proxy_url?: string | null;
  video_r2_url: string | null;
  video_cached: boolean;
  media_unavailable?: boolean | null;
  views: number | null;
  likes: number;
  comments: number;
  outlier_score: number | null;
  outlier_basis?: 'creator' | 'niche' | null;
  source_type?: 'channel_sync' | 'niche_trend' | 'direct_url' | 'instagram_dm' | null;
  engagement_rate: number;
  posted_at: string | null;
  last_stats_refresh_at: string | null;
  niche_tags?: string[] | null;
  niche_clusters?: string[] | null;
  trend_keywords?: string[] | null;
  search_tags?: string[] | null;
  video_format?: VideoRadarStoredFormat | null;
  video_format_secondary?: VideoRadarFormatId | null;
  format_source?: VideoRadarFormatSource | null;
  format_confidence?: number | null;
  duration_sec?: number | null;
  audio_title?: string | null;
  audio_is_original?: boolean | null;
  transcript?: string | null;
  ai_breakdown?: ReelAiBreakdown | Record<string, unknown> | string | null;
  vault_saved?: boolean;
  saved_from?: string | null;
  analysis_status?: VaultAnalysisStatus | null;
  analysis_error?: string | null;
  analysis_started_at?: string | null;
  analysis_completed_at?: string | null;
  vault_category?: string | null;
  vault_tags?: string[] | null;
  dna_fingerprint?: string | null;
  dna_adapt_prep_json?: VaultDnaAdaptPrepJson | null;
  deep_analysis_json?: ReelDeepAnalysisJson | null;
  deep_analysis_status?: VaultAnalysisStatus | null;
  deep_analysis_updated_at?: string | null;
  updated_at?: string | null;
  breakdownCreditEligible?: boolean;
}

export interface DissectReelPayload {
  reel: GlobalReelItem;
  videoUrl: string | null;
  transcript: string;
  breakdown?: ReelAiBreakdown | null;
}

export interface ReelWorkspaceTransferPayload {
  reel: GlobalReelItem;
  creator?: GlobalCreatorItem | null;
  videoUrl: string | null;
  transcript: string;
  breakdown: ReelAiBreakdown | null;
}

export function estimateDurationSecFromTranscript(
  transcript: string | null | undefined
): number | null {
  if (typeof transcript !== 'string') return null;
  const cleaned = transcript.replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  const spokenWordCount = cleaned.split(/\s+/).filter(Boolean).length;
  if (spokenWordCount <= 0) return null;
  return Math.max(15, Math.min(120, Math.round(spokenWordCount / 2.6)));
}

export function isStructuredBreakdownBeat(beat: unknown): beat is ReelAiBreakdownBeat {
  if (!beat || typeof beat !== 'object' || Array.isArray(beat)) return false;
  const rec = beat as Record<string, unknown>;
  const label = typeof rec.label === 'string' ? rec.label.trim() : '';
  const purpose = typeof rec.purpose === 'string' ? rec.purpose.trim() : '';
  return Boolean(label || purpose);
}

export function formatClockSec(sec: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(sec) ? sec : 0));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${mins}:${rem < 10 ? `0${rem}` : rem}`;
}

export function formatBreakdownBeatLine(
  beat: ReelAiBreakdownBeatEntry,
  index = 0
): string {
  if (typeof beat === 'string') return beat.trim();
  const label = (beat.label || `Beat ${index + 1}`).trim();
  const purpose = (beat.purpose || '').trim();
  const range = `${formatClockSec(beat.startSec)}–${formatClockSec(beat.endSec)}`;
  const cue = beat.hookOrTransitionCue?.trim();
  return `${range} ${label}${purpose ? `: ${purpose}` : ''}${cue ? ` (${cue})` : ''}`.trim();
}

export function extractStructuredBreakdownBeats(
  breakdown: ReelAiBreakdown | null | undefined
): ReelAiBreakdownBeat[] {
  if (!breakdown || !Array.isArray(breakdown.pacingAndRetentionBeats)) return [];
  return breakdown.pacingAndRetentionBeats.filter(isStructuredBreakdownBeat);
}

function normalizeBreakdownBeatEntry(raw: unknown, idx: number): ReelAiBreakdownBeatEntry | null {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return trimmed || null;
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const rec = raw as Record<string, unknown>;
    const label = String(rec.label ?? rec.title ?? rec.name ?? `Beat ${idx + 1}`).trim();
    const purpose = String(
      rec.purpose ?? rec.retentionRole ?? rec.summary ?? rec.description ?? ''
    ).trim();
    if (!label && !purpose) return null;
    const rawStart = Number(rec.startSec ?? rec.start_sec ?? idx * 8);
    const startSec = Number.isFinite(rawStart) && rawStart >= 0 ? Math.round(rawStart) : idx * 8;
    const rawEnd = Number(rec.endSec ?? rec.end_sec ?? startSec + 8);
    const endSec =
      Number.isFinite(rawEnd) && rawEnd > startSec ? Math.round(rawEnd) : startSec + 8;
    const hookOrTransitionCue = String(
      rec.hookOrTransitionCue ?? rec.hook_or_transition_cue ?? rec.cue ?? rec.visualAction ?? ''
    ).trim();
    const rawWordCount = Number(rec.wordCountEst ?? rec.word_count_est ?? rec.wordCount);
    const wordCountEst =
      Number.isFinite(rawWordCount) && rawWordCount > 0 ? Math.round(rawWordCount) : undefined;
    return {
      label: label || `Beat ${idx + 1}`,
      startSec,
      endSec,
      purpose: purpose || label || `Execute Beat ${idx + 1}.`,
      ...(hookOrTransitionCue ? { hookOrTransitionCue } : {}),
      ...(wordCountEst !== undefined ? { wordCountEst } : {}),
    };
  }
  return null;
}

export function normalizeReelAiBreakdown(raw: unknown): ReelAiBreakdown | null {
  if (!raw) return null;
  let obj: Record<string, unknown> | null = null;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        obj = parsed as Record<string, unknown>;
      } else {
        return {
          hookMechanics: trimmed.slice(0, 400),
          pacingAndRetentionBeats: [],
          visualLightingEditingStyle: '',
          storyStructure: '',
          whyItOutperformed: '',
          reusableTakeaway: '',
        };
      }
    } catch {
      return {
        hookMechanics: trimmed.slice(0, 400),
        pacingAndRetentionBeats: [],
        visualLightingEditingStyle: '',
        storyStructure: '',
        whyItOutperformed: '',
        reusableTakeaway: '',
      };
    }
  } else if (typeof raw === 'object' && !Array.isArray(raw)) {
    obj = raw as Record<string, unknown>;
  }
  if (!obj) return null;

  const rawVer = Number(obj.analysisVersion ?? obj.analysis_version ?? 0);
  const analysisVersion =
    Number.isFinite(rawVer) && rawVer >= 2 ? Math.floor(rawVer) : undefined;
  const isV2 = analysisVersion !== undefined && analysisVersion >= 2;
  const rawDnaAgnostic = obj.dnaAgnostic ?? obj.dna_agnostic;
  const dnaAgnostic: boolean | undefined =
    rawDnaAgnostic === true
      ? true
      : rawDnaAgnostic === false
        ? false
        : isV2
          ? true
          : undefined;

  const rawDepth = String(obj.analysisDepth ?? obj.analysis_depth ?? '').trim();
  const analysisDepth =
    rawDepth === 'full_multimodal' || rawDepth === 'transcript_only' || rawDepth === 'metadata_only'
      ? rawDepth
      : undefined;

  const hasVisualFrames =
    obj.hasVisualFrames === true ||
    obj.has_visual_frames === true ||
    analysisDepth === 'full_multimodal';

  const rawDur = Number(obj.estimatedDurationSec ?? obj.estimated_duration_sec ?? 0);
  const estimatedDurationSec =
    Number.isFinite(rawDur) && rawDur > 0 ? Math.round(rawDur) : undefined;

  const VALID_DETECTED_FORMATS = new Set<ReelDetectedFormat>([
    'talking_head',
    'cinematic_broll',
    'voiceover_broll',
    'storytelling_minidoc',
    'tutorial_breakdown',
    'pov_day_in_life',
    'split_screen_comparison',
    'street_interview',
    'listicle_tips',
    'skit_character',
    'before_after',
  ]);
  const LEGACY_DETECTED_FORMAT_MAP: Record<string, ReelDetectedFormat> = {
    talking_head_broll: 'talking_head',
    text_overlay_loop: 'cinematic_broll',
    vlog_pov: 'pov_day_in_life',
    visual_demo: 'tutorial_breakdown',
  };
  const rawDetectedFormat = String(obj.detectedFormat ?? obj.detected_format ?? '')
    .trim()
    .toLowerCase();
  const mappedLegacyFormat = LEGACY_DETECTED_FORMAT_MAP[rawDetectedFormat];
  const detectedFormat = VALID_DETECTED_FORMATS.has(rawDetectedFormat as ReelDetectedFormat)
    ? (rawDetectedFormat as ReelDetectedFormat)
    : mappedLegacyFormat;

  let visualBlueprint: ReelVisualBlueprint | null | undefined = undefined;
  const rawVb = obj.visualBlueprint ?? obj.visual_blueprint;
  if (hasVisualFrames && rawVb && typeof rawVb === 'object' && !Array.isArray(rawVb)) {
    const vb = rawVb as Record<string, unknown>;
    const rawShots = Number(vb.shotCountEst ?? vb.shot_count_est ?? 0);
    const rawCadence = Number(vb.cutCadenceSec ?? vb.cut_cadence_sec ?? 0);
    const dominantFraming = String(vb.dominantFraming ?? vb.dominant_framing ?? '').trim();
    const cameraMotionStyle = String(vb.cameraMotionStyle ?? vb.camera_motion_style ?? '').trim();
    const lightingAndColorMood = String(
      vb.lightingAndColorMood ?? vb.lighting_and_color_mood ?? ''
    ).trim();
    const onScreenTextStyle = String(vb.onScreenTextStyle ?? vb.on_screen_text_style ?? '').trim();
    const audioStyle = String(vb.audioStyle ?? vb.audio_style ?? '').trim();
    if (
      dominantFraming ||
      cameraMotionStyle ||
      lightingAndColorMood ||
      onScreenTextStyle ||
      audioStyle ||
      rawShots > 0
    ) {
      visualBlueprint = {
        shotCountEst: Number.isFinite(rawShots) && rawShots > 0 ? Math.round(rawShots) : 4,
        dominantFraming: dominantFraming || 'Medium chest-up framing',
        cameraMotionStyle: cameraMotionStyle || 'Static / subtle handheld motion',
        lightingAndColorMood: lightingAndColorMood || 'Natural directional lighting',
        cutCadenceSec:
          Number.isFinite(rawCadence) && rawCadence > 0
            ? Math.round(rawCadence * 10) / 10
            : 3.0,
        onScreenTextStyle: onScreenTextStyle || 'Minimal clean on-screen text',
        audioStyle: audioStyle || 'Direct spoken audio with subtle background bed',
      };
    }
  } else if (rawVb !== undefined || isV2) {
    // Strictly null when not multimodal so text-only analysis never fabricates visuals
    visualBlueprint = null;
  }

  const VALID_CTA_TYPES = new Set<ReelExtractedCtaType>([
    'self_dm_share',
    'comment_keyword',
    'follow_identity',
    'save_reference',
    'link_bio',
    'hard_cut_none',
  ]);
  let extractedCtaMechanic: ReelExtractedCtaMechanic | null | undefined = undefined;
  const rawCta = obj.extractedCtaMechanic ?? obj.extracted_cta_mechanic;
  if (rawCta && typeof rawCta === 'object' && !Array.isArray(rawCta)) {
    const ctaObj = rawCta as Record<string, unknown>;
    const ctaTypeRaw = String(ctaObj.type ?? '').trim().toLowerCase();
    const ctaDesc = String(ctaObj.description ?? '').trim();
    if (VALID_CTA_TYPES.has(ctaTypeRaw as ReelExtractedCtaType) || ctaDesc) {
      extractedCtaMechanic = {
        type: VALID_CTA_TYPES.has(ctaTypeRaw as ReelExtractedCtaType)
          ? (ctaTypeRaw as ReelExtractedCtaType)
          : 'hard_cut_none',
        description: ctaDesc || 'Clean ending without forced sales CTA.',
      };
    }
  }

  const rawOpenLoop = String(obj.openLoopMechanic ?? obj.open_loop_mechanic ?? '').trim();
  const openLoopMechanic = rawOpenLoop || undefined;

  const hookMechanics = String(
    obj.hookMechanics || obj.hook_mechanics || obj.hook || ''
  ).trim();
  const rawBeats = obj.pacingAndRetentionBeats ?? obj.pacing_and_retention_beats ?? obj.beats;
  const pacingAndRetentionBeats: ReelAiBreakdownBeatEntry[] = Array.isArray(rawBeats)
    ? rawBeats
        .map((b, idx) => normalizeBreakdownBeatEntry(b, idx))
        .filter((entry): entry is ReelAiBreakdownBeatEntry => entry !== null)
    : typeof rawBeats === 'string' && rawBeats.trim()
      ? rawBeats
          .split(/\n+/)
          .map((s) => s.replace(/^[-•*]\s*/, '').trim())
          .filter(Boolean)
      : [];
  const visualLightingEditingStyle = String(
    obj.visualLightingEditingStyle ||
      obj.visual_lighting_editing_style ||
      obj.visualStyle ||
      ''
  ).trim();
  const storyStructure = String(
    obj.storyStructure || obj.story_structure || obj.structure || ''
  ).trim();
  const whyItOutperformed = String(
    obj.whyItOutperformed || obj.why_it_outperformed || obj.whyItWorked || ''
  ).trim();
  // Legacy Cache Guard: strip/omit legacy v1 polluted reusableTakeaway on read so no user ever sees another account's Brand DNA
  const reusableTakeaway =
    isV2 && dnaAgnostic === true
      ? String(obj.reusableTakeaway || obj.reusable_takeaway || obj.takeaway || '').trim()
      : '';

  if (
    !hookMechanics &&
    pacingAndRetentionBeats.length === 0 &&
    !visualLightingEditingStyle &&
    !storyStructure &&
    !whyItOutperformed &&
    !reusableTakeaway
  ) {
    return null;
  }

  return {
    ...(analysisVersion !== undefined ? { analysisVersion } : {}),
    ...(dnaAgnostic !== undefined ? { dnaAgnostic } : {}),
    ...(isV2 ? { hasVisualFrames } : {}),
    ...(analysisDepth !== undefined ? { analysisDepth } : {}),
    ...(estimatedDurationSec !== undefined ? { estimatedDurationSec } : {}),
    ...(detectedFormat !== undefined ? { detectedFormat } : {}),
    ...(visualBlueprint !== undefined ? { visualBlueprint } : {}),
    ...(extractedCtaMechanic !== undefined ? { extractedCtaMechanic } : {}),
    ...(openLoopMechanic !== undefined ? { openLoopMechanic } : {}),
    hookMechanics,
    pacingAndRetentionBeats,
    visualLightingEditingStyle,
    storyStructure,
    whyItOutperformed,
    reusableTakeaway,
    ...(typeof obj.generatedAt === 'string' ? { generatedAt: obj.generatedAt } : {}),
  };
}

/**
 * Strict cache-validity guard for `global_reels.ai_breakdown`:
 * Returns the normalized breakdown ONLY when `analysisVersion >= 2`, `dnaAgnostic === true`,
 * and `pacingAndRetentionBeats` contains structured beat objects.
 * Any legacy v1 or DNA-polluted row returns `null` so `analyzeReelWithAi` treats it as a
 * cache miss and read paths never serve another user's Brand DNA.
 */
export function isValidCachedReelAiBreakdown(raw: unknown): ReelAiBreakdown | null {
  if (!raw) return null;
  if (typeof raw !== 'object' && typeof raw !== 'string') return null;
  if (Array.isArray(raw)) return null;
  const normalized = normalizeReelAiBreakdown(raw);
  if (!normalized) return null;
  if ((normalized.analysisVersion ?? 0) < 2) return null;
  if (normalized.dnaAgnostic !== true) return null;
  const structuredBeats = extractStructuredBreakdownBeats(normalized);
  if (structuredBeats.length === 0) return null;
  return normalized;
}

export type RadarBootstrapStatus = 'idle' | 'seeding' | 'ready' | 'error';

export interface UserRadarStatusPayload {
  radarStatus: RadarBootstrapStatus;
  nicheKey: string | null;
  nicheLabel: string | null;
  voiceSummary: string | null;
  interestTags: string[];
  seededCount: number;
  seededAt: string | null;
  lastError: string | null;
  cooldownRemainingMs: number;
  nextScoutAllowedAt: string | null;
}

/**
 * Validates that an external URL uses strictly https:// (prevents javascript:/data: injection)
 * and never loads raw ephemeral cdninstagram.com/fbcdn.net media URLs in the browser.
 */
export function getSafeR2MediaUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host.includes('cdninstagram.com') ||
      host.includes('fbcdn.net') ||
      host.includes('scontent')
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Validates same-origin relative proxy paths (`/api/reels/<shortcode>/stream` or `/thumb`).
 */
export function getSafeStreamProxyUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/api/reels/')) return null;
  if (trimmed.startsWith('//') || trimmed.includes('\\')) return null;
  if (!/^\/api\/reels\/[A-Za-z0-9_%-]+\/(stream|thumb)(\?[A-Za-z0-9_=&%-]*)?$/.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export function getSafeInstagramPermalink(
  permalink: string | null | undefined,
  shortcode: string
): string {
  const fallback = `https://www.instagram.com/reel/${encodeURIComponent(shortcode)}/`;
  if (!permalink || typeof permalink !== 'string') return fallback;
  try {
    const parsed = new URL(permalink.trim());
    if (parsed.protocol !== 'https:') return fallback;
    const host = parsed.hostname.toLowerCase();
    if (host === 'instagram.com' || host === 'www.instagram.com') {
      return parsed.toString();
    }
    return fallback;
  } catch {
    return fallback;
  }
}

export function formatCompactMetric(n: number | null | undefined): string {
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return '—';
  const value = Math.max(0, n);
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}B`;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.round(value));
}

export const OUTLIER_BADGE_MIN_MULTIPLIER = 2.0;
export const TREND_BADGE_MIN_MULTIPLIER = 1.2;

export function isTrendOnlyOutlier(score: number | null | undefined): boolean {
  return typeof score !== 'number' || !Number.isFinite(score) || score <= 0;
}

export function isTrueOutlierScore(score: number | null | undefined): boolean {
  return (
    typeof score === 'number' &&
    Number.isFinite(score) &&
    score >= OUTLIER_BADGE_MIN_MULTIPLIER
  );
}

export function formatOutlierMultiplier(score: number | null | undefined): string {
  if (isTrendOnlyOutlier(score)) return '—';
  return `${(score as number).toFixed(1)}x`;
}

export interface VideoRadarOutlierBadgeState {
  isOutlier: boolean;
  isTrend: boolean;
  showBadge: boolean;
  label: string;
  pillClass: string;
  footerValueClass: string;
}

export interface VideoRadarBadgeEngagementContext {
  engagementRate?: number | null;
  likes?: number | null;
  comments?: number | null;
}

function hasValidBadgeEngagement(ctx?: VideoRadarBadgeEngagementContext): boolean {
  if (!ctx) return true;
  const rate = typeof ctx.engagementRate === 'number' && Number.isFinite(ctx.engagementRate) ? ctx.engagementRate : 0;
  const likes = typeof ctx.likes === 'number' && Number.isFinite(ctx.likes) ? ctx.likes : 0;
  const comments = typeof ctx.comments === 'number' && Number.isFinite(ctx.comments) ? ctx.comments : 0;
  return rate > 0 || likes > 0 || comments > 0;
}

/**
 * Honest VideoRadar performance badges:
 * - `>= 2.0x`: emerald `#22c55e` `X.Xx OUTLIER` badge and emerald footer metric.
 * - `1.2x–1.99x` with valid engagement: calm `TREND` pill and neutral footer metric.
 * - `< 1.2x` (`0.2x`, `0.4x`, `0.6x`, `1.0x`, `1.1x`), missing score, or missing engagement:
 *   no hype badge (`showBadge: false`, `label: ''`) and muted footer metric.
 */
export function getVideoRadarOutlierBadgeState(
  score: number | null | undefined,
  engagement?: VideoRadarBadgeEngagementContext
): VideoRadarOutlierBadgeState {
  if (isTrueOutlierScore(score)) {
    return {
      isOutlier: true,
      isTrend: false,
      showBadge: true,
      label: `${formatOutlierMultiplier(score)} OUTLIER`,
      pillClass: 'bg-[#22c55e]/15 border border-[#22c55e]/40 text-[#22c55e] backdrop-blur-sm',
      footerValueClass: 'text-[#22c55e]',
    };
  }
  if (
    typeof score === 'number' &&
    Number.isFinite(score) &&
    score >= TREND_BADGE_MIN_MULTIPLIER &&
    hasValidBadgeEngagement(engagement)
  ) {
    return {
      isOutlier: false,
      isTrend: true,
      showBadge: true,
      label: 'TREND',
      pillClass: 'bg-[#191a1f]/90 border border-white/[0.12] text-[#d0d6e0] backdrop-blur-sm',
      footerValueClass: 'text-[#8a8f98]',
    };
  }
  return {
    isOutlier: false,
    isTrend: false,
    showBadge: false,
    label: '',
    pillClass: '',
    footerValueClass: 'text-[#8a8f98]',
  };
}

export function formatEngagementPercent(
  rate: number | null | undefined,
  views?: number | null,
  likes?: number | null,
  comments?: number | null
): string {
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0 || rate > 100) {
    return '—';
  }
  const hasCountArgs = likes !== undefined || comments !== undefined;
  if (hasCountArgs) {
    const safeLikes = typeof likes === 'number' && Number.isFinite(likes) ? likes : 0;
    const safeComments = typeof comments === 'number' && Number.isFinite(comments) ? comments : 0;
    if (safeLikes <= 0 && safeComments <= 0) return '—';
    if (
      typeof views === 'number' &&
      Number.isFinite(views) &&
      views > 0 &&
      safeLikes + safeComments > views
    ) {
      return '—';
    }
  }
  if (views === null && rate <= 0) return '—';
  return `${rate.toFixed(1)}%`;
}

export function formatRelativeReelAge(iso: string | null | undefined): string {
  if (!iso) return 'Recently';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'Recently';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks}w ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  const years = Math.floor(days / 365);
  return `${years}y ago`;
}

export type VideoRadarScope = 'my_niche' | 'adjacent_craft';

export type VideoRadarFeedTimingMode = 'cache_instant' | 'cache_plus_live' | 'live_parallel';

export interface VideoRadarFeedTimings {
  dbMs: number;
  rankMs?: number;
  coldScoutMs?: number;
  totalMs: number;
  cacheMs: number;
  searchMs: number;
  filterMs: number;
  enrichMs: number;
  scrapeMs: number;
  classifyMs: number;
  mode: VideoRadarFeedTimingMode;
  wavesRun: number;
  parallelCalls: number;
}

export interface VideoRadarFeedComposition {
  totalReturned: number;
  creatorMatchCount?: number;
  openDiscoveryCount?: number;
  adjacentCraftCount?: number;
  uniqueCreatorsCount?: number;
  remainingUnseenBuffer?: number;
  backgroundScoutTriggered?: boolean;
  scoutingInProgress?: boolean;
  scope?: VideoRadarScope;
  activeFormat?: VideoRadarFormatFilter;
  nicheClusters?: string[];
  freshLiveNewCount: number;
  dbRecycledCount: number;
  dbRatioPercent: number;
  excludedSeenCount: number;
  excludedAlreadyInDbCount: number;
  filteredOffLanguageCount: number;
  filteredMemeSpamCount: number;
  firstSlotSource: 'live_new' | 'db_fallback';
  queriesUsed: string[];
  filterEmptyReason?: string | null;
}

export interface RadarTasteSummary {
  topFormats: string[];
  topAngles: string[];
  topClusters: string[];
}

export interface RadarFeedTasteDiagnostics {
  active: boolean;
  signalCount: number;
  positiveSignalCount?: number;
  pinnedCount?: number;
  memoryEnabled?: boolean;
  tunedEnabled?: boolean;
  tunedMode?: 'blended_65_35' | 'broad_100';
  personaTarget?: 'any' | 'female' | 'male' | 'couple' | 'faceless';
  personaMatchedCount?: number;
  tasteGuidedCount: number;
  explorationCount: number;
  topFormats: string[];
  topAngles: string[];
  topClusters?: string[];
}



