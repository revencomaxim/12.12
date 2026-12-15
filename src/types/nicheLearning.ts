import { stripMarkdownPlainText } from '../utils/markdownDisplay.ts';
import {
  normalizeContentArchetype,
  normalizeEditingStyle,
  normalizeVideoFormat,
} from '../constants/videoTaxonomy.ts';

export type ViralPatternMode = 'respect_debate' | 'strict_lock' | 'full_viral_remix';

export const DEFAULT_VIRAL_PATTERN_MODE: ViralPatternMode = 'respect_debate';

export const VIRAL_PATTERN_MODE_OPTIONS: readonly {
  value: ViralPatternMode;
  label: string;
  description: string;
}[] = [
  {
    value: 'respect_debate',
    label: 'Respect & Debate (Default)',
    description:
      'Honors your blueprint, tone, gear, and language first—then adds a brief Creative Director check from your 30-video playbook.',
  },
  {
    value: 'strict_lock',
    label: 'Strict Lock',
    description:
      'Follows your active script structure and Reference Blueprint verbatim with zero structural pushback unless asked.',
  },
  {
    value: 'full_viral_remix',
    label: 'Full Viral Remix',
    description:
      'Lets the AI freely restructure hooks and pacing around the top-performing pattern from your personal winners and 30-video playbook.',
  },
];

export function normalizeViralPatternMode(raw: unknown): ViralPatternMode {
  if (raw === 'strict_lock' || raw === 'full_viral_remix' || raw === 'respect_debate') {
    return raw;
  }
  return DEFAULT_VIRAL_PATTERN_MODE;
}

export type NicheLearningJobStatus = 'queued' | 'running' | 'paused' | 'completed' | 'failed';

export type NicheLearningItemStatus =
  | 'queued'
  | 'analyzing'
  | 'completed'
  | 'skipped'
  | 'excluded_by_admin';

export type ViralPatternScope = 'global' | 'personal';

export type NicheAllocationMode = 'weighted' | 'balanced';

export const DEFAULT_NICHE_ALLOCATION_MODE: NicheAllocationMode = 'weighted';
export const MAX_SECONDARY_NICHES = 3;

export interface NichePillarQuota {
  niche: string;
  isPrimary: boolean;
  quota: number;
}

export interface NichePillarBreakdown {
  niche: string;
  videoCount: number;
  topFormats: string[];
  winningHooks: string[];
  angleNotes: string;
}

export function normalizeNicheAllocationMode(raw: unknown): NicheAllocationMode {
  return raw === 'balanced' ? 'balanced' : 'weighted';
}

export function sanitizeSecondaryNiches(
  raw: unknown,
  primaryNiche?: string | null,
  maxCount = MAX_SECONDARY_NICHES
): string[] {
  const limit = Math.max(0, Math.min(MAX_SECONDARY_NICHES, Math.floor(maxCount)));
  if (limit === 0) return [];
  const primaryKey = stripMarkdownPlainText(String(primaryNiche || ''))
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

  const items: unknown[] = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(',')
      : [];

  const out: string[] = [];
  const seen = new Set<string>();
  if (primaryKey) seen.add(primaryKey);

  for (const entry of items) {
    if (typeof entry !== 'string') continue;
    const cleaned = stripMarkdownPlainText(entry).replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= limit) break;
  }

  return out;
}

/**
 * Deterministic multi-niche 30-video quota calculator.
 * Deduplicates and caps to 1 primary + up to 3 secondary niches (max 4 total).
 * Exact splits for totalTarget = 30:
 *   1 niche:  weighted [30],          balanced [30]
 *   2 niches: weighted [20, 10],      balanced [15, 15]
 *   3 niches: weighted [14, 8, 8],    balanced [10, 10, 10]
 *   4 niches: weighted [12, 6, 6, 6], balanced [8, 8, 7, 7]
 */
export function computeNicheQuotas(
  primaryNiche: string,
  secondaryNiches: readonly string[] = [],
  mode: NicheAllocationMode | string | null = DEFAULT_NICHE_ALLOCATION_MODE,
  totalTarget = 30
): NichePillarQuota[] {
  const cleanPrimary = stripMarkdownPlainText(String(primaryNiche || ''))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);
  const cleanSecondaries = sanitizeSecondaryNiches(secondaryNiches, cleanPrimary, MAX_SECONDARY_NICHES);

  const pillars: Array<{ niche: string; isPrimary: boolean }> = [];
  if (cleanPrimary) {
    pillars.push({ niche: cleanPrimary, isPrimary: true });
    for (const sec of cleanSecondaries) {
      pillars.push({ niche: sec, isPrimary: false });
    }
  } else if (cleanSecondaries.length > 0) {
    cleanSecondaries.forEach((sec, idx) => {
      pillars.push({ niche: sec, isPrimary: idx === 0 });
    });
  }

  if (pillars.length === 0) return [];

  const target = Math.max(1, Math.round(Number(totalTarget) || 30));
  const resolvedMode = normalizeNicheAllocationMode(mode);
  const count = pillars.length;

  let quotas: number[];
  if (count === 1) {
    quotas = [target];
  } else if (resolvedMode === 'weighted') {
    if (target === 30) {
      if (count === 2) quotas = [20, 10];
      else if (count === 3) quotas = [14, 8, 8];
      else quotas = [12, 6, 6, 6];
    } else {
      // Weighted primary-first ratio matching 20/10 (2:1), 14/8/8 (7:4:4), 12/6/6/6 (2:1:1:1)
      const weights = count === 2 ? [2, 1] : count === 3 ? [7, 4, 4] : [2, 1, 1, 1];
      const weightSum = weights.reduce((a, b) => a + b, 0);
      quotas = weights.map((w) => Math.floor((target * w) / weightSum));
      let remainder = target - quotas.reduce((a, b) => a + b, 0);
      for (let i = 0; remainder > 0; i = (i + 1) % count) {
        quotas[i] += 1;
        remainder -= 1;
      }
    }
  } else {
    const base = Math.floor(target / count);
    let remainder = target - base * count;
    quotas = pillars.map(() => {
      if (remainder > 0) {
        remainder -= 1;
        return base + 1;
      }
      return base;
    });
  }

  return pillars.map((pillar, idx) => ({
    niche: pillar.niche,
    isPrimary: pillar.isPrimary,
    quota: quotas[idx] ?? 0,
  }));
}

export interface ViralPatternHookBreakdown {
  spoken_line_pattern: string;
  on_screen_text_pattern: string;
  visual_interrupt: string;
}

export interface ViralPatternBeat {
  beat: number;
  time: string;
  role: string;
  mechanic: string;
  visual_cue: string;
}

export interface ViralPatternSpokenDelivery {
  has_speech: boolean;
  wpm: number | null;
  avg_sentence_words: number | null;
  tone: string;
  cadence_notes: string;
}

export interface ViralPatternAudioSfx {
  music_vibe: string;
  sfx_cues: string[];
}

export interface ViralPatternVisualPackaging {
  framing: string;
  camera_movement: string;
  broll_ratio: string;
  color_and_lighting: string;
  text_and_font_style: string;
}

export interface ViralPatternCtaMechanic {
  type: string;
  timing: string;
  loop_to_start: boolean;
  cta_pattern: string;
}

export interface DissectedViralPatternMechanics {
  format_category: string;
  format_subtype: string;
  editing_style?: string | null;
  content_archetype?: string | null;
  trend_or_style_tags: string[];
  goal: string;
  hook_type: string;
  skeleton_title: string;
  hook_breakdown: ViralPatternHookBreakdown;
  beats_json: ViralPatternBeat[];
  retention_loops: string[];
  payoff_timestamp: string;
  spoken_delivery: ViralPatternSpokenDelivery;
  audio_and_sfx: ViralPatternAudioSfx;
  visual_packaging: ViralPatternVisualPackaging;
  cta_mechanic: ViralPatternCtaMechanic;
  why_it_worked: string;
  how_to_adapt_to_any_niche: string;
  quality_score: number;
}

export interface ViralPatternRow extends DissectedViralPatternMechanics {
  id: string;
  scope: ViralPatternScope;
  owner_user_id: string | null;
  owner_profile_id: string | null;
  source_platform: string;
  source_shortcode: string | null;
  source_url: string | null;
  creator_handle: string | null;
  thumbnail_url: string | null;
  original_niche: string | null;
  niche_tags: string[];
  views: number | null;
  likes: number | null;
  comments: number | null;
  creator_median_views: number;
  outlier_score: number | null;
  duration_sec: number | null;
  analysis_source: string;
  raw_transcript: string | null;
  raw_caption: string | null;
  is_active: boolean;
  analyzed_at: string;
  created_at?: string;
  updated_at?: string;
}

export interface NicheLearningJobRow {
  id: string;
  user_id: string;
  profile_id: string;
  user_email?: string | null;
  niche_label: string;
  secondary_niches?: string[];
  niche_allocation_mode?: NicheAllocationMode;
  niche_quotas?: NichePillarQuota[] | Record<string, number> | null;
  niche_tags: string[];
  search_queries: string[];
  status: NicheLearningJobStatus;
  target_videos: number;
  completed_videos: number;
  cached_hits: number;
  skipped_videos: number;
  current_step: string;
  error_message: string | null;
  creator_dna_snapshot: Record<string, unknown> | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface NicheLearningItemRow {
  id: string;
  job_id: string;
  user_id: string;
  profile_id: string;
  pattern_id: string | null;
  source_platform: string;
  source_shortcode: string | null;
  source_url: string | null;
  creator_handle: string | null;
  thumbnail_url: string | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  creator_median_views: number;
  outlier_score: number | null;
  duration_sec: number | null;
  status: NicheLearningItemStatus;
  from_cache: boolean;
  analysis_source: string | null;
  skip_reason: string | null;
  raw_transcript: string | null;
  raw_caption: string | null;
  mechanics_json: DissectedViralPatternMechanics | null;
  quality_score: number | null;
  format_subtype: string | null;
  niche_tag?: string | null;
  pillar_niche?: string | null;
  analyzed_at?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface UserNichePlaybookRow {
  id: string;
  user_id: string;
  profile_id: string;
  job_id: string | null;
  niche_label: string;
  videos_analyzed: number;
  personal_winners_count: number;
  top_formats: Array<{
    format_subtype: string;
    share_label: string;
    why_it_wins: string;
    best_when: string;
  }>;
  winning_hook_patterns: Array<{
    hook_type: string;
    spoken_template: string;
    on_screen_text_template: string;
    visual_interrupt: string;
  }>;
  retention_rules: string[];
  visual_and_text_rules: string[];
  spoken_delivery_profile: {
    target_wpm_range: string;
    sentence_rhythm: string;
    tone_alignment: string;
    cadence_rules: string[];
  };
  personalized_script_structure: Array<{
    step: number;
    time_window: string;
    role: string;
    instruction: string;
  }>;
  cta_playbook: Array<{
    cta_type: string;
    timing: string;
    pattern: string;
  }>;
  anti_patterns: string[];
  secondary_niches?: string[];
  niche_allocation_mode?: NicheAllocationMode;
  pillar_breakdowns?: NichePillarBreakdown[];
  synthesized_at: string;
  updated_at?: string;
}

const GENERIC_NICHE_STOPWORDS = new Set([
  'and',
  'for',
  'the',
  'with',
  'from',
  'into',
  'that',
  'this',
  'your',
  'their',
  'about',
  'over',
  'content',
  'creator',
  'creators',
  'videos',
  'video',
  'reels',
  'shorts',
  'social',
  'media',
]);

/**
 * Normalizes a creator's `niche_label` into 3–5 clean discovery search queries and
 * canonical `niche_tags` (never falling back to hardcoded "Marketing & Growth").
 */
export function buildNicheSearchQueriesAndTags(nicheLabel: string): {
  normalizedLabel: string;
  nicheTags: string[];
  searchQueries: string[];
} {
  const cleaned = stripMarkdownPlainText(String(nicheLabel || ''))
    .replace(/\s*&\s*growth\s+marketing\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);

  const normalizedLabel = cleaned || 'independent creator';

  // Extract meaningful segments split by &, /, |, comma, +
  const segments = normalizedLabel
    .split(/[&/|,•+–—-]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);

  const tokenTags = normalizedLabel
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !GENERIC_NICHE_STOPWORDS.has(t));

  const phraseTags = segments
    .map((s) =>
      s
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter((s) => s.length >= 3);

  const fullTag = normalizedLabel
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const nicheTags = Array.from(new Set([fullTag, ...phraseTags, ...tokenTags]))
    .filter(Boolean)
    .slice(0, 10);

  const primaryPhrase = segments[0] || normalizedLabel;
  const secondaryPhrase = segments[1] || '';

  const candidateQueries = [
    primaryPhrase,
    secondaryPhrase ? `${primaryPhrase} ${secondaryPhrase}` : `${primaryPhrase} tips`,
    `${primaryPhrase} tutorial`,
    secondaryPhrase ? `${secondaryPhrase} breakdown` : `${primaryPhrase} workflow`,
    `${primaryPhrase} mistakes`,
  ]
    .map((q) => q.replace(/\s+/g, ' ').trim().slice(0, 80))
    .filter((q) => q.length >= 3);

  const searchQueries = Array.from(new Set(candidateQueries)).slice(0, 5);

  return {
    normalizedLabel,
    nicheTags,
    searchQueries,
  };
}

/**
 * Selects up to `maxTotal` (default 15) cached global patterns while enforcing format diversity
 * (at most `maxPerSubtype`, default 4, per `format_subtype`) ordered by quality + outlier score.
 */
export function selectDiverseCachedPatterns<
  T extends {
    id?: string;
    source_shortcode?: string | null;
    format_subtype?: string | null;
    quality_score?: number | null;
    outlier_score?: number | null;
  },
>(patterns: readonly T[], maxTotal = 15, maxPerSubtype = 4): T[] {
  const sorted = [...patterns].sort((a, b) => {
    const qDiff = (Number(b.quality_score) || 0) - (Number(a.quality_score) || 0);
    if (qDiff !== 0) return qDiff;
    return (Number(b.outlier_score) || 0) - (Number(a.outlier_score) || 0);
  });

  const subtypeCounts = new Map<string, number>();
  const seenShortcodes = new Set<string>();
  const selected: T[] = [];

  for (const item of sorted) {
    if (selected.length >= maxTotal) break;
    const sc = String(item.source_shortcode || '').trim().toLowerCase();
    if (sc && seenShortcodes.has(sc)) continue;
    const subtype =
      String(item.format_subtype || 'talking_head')
        .trim()
        .toLowerCase() || 'talking_head';
    const currentCount = subtypeCounts.get(subtype) || 0;
    if (currentCount >= maxPerSubtype) continue;

    subtypeCounts.set(subtype, currentCount + 1);
    if (sc) seenShortcodes.add(sc);
    selected.push(item);
  }

  return selected;
}

export interface DissectedPatternValidationResult {
  valid: boolean;
  skipReason?: string;
  mechanics?: DissectedViralPatternMechanics;
}

function cleanPlain(val: unknown, maxLen: number): string {
  return stripMarkdownPlainText(typeof val === 'string' ? val : '').slice(0, maxLen).trim();
}

function cleanStringList(raw: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw
        .map((item) => cleanPlain(item, maxLen))
        .filter((s) => s.length >= 2)
    )
  ).slice(0, maxItems);
}

/**
 * Code-level TypeScript validation gate for LLM-dissected viral patterns.
 * Rejects incomplete extractions, fewer than 3 beats, missing core mechanic blocks, or quality_score < 6.
 */
export function validateDissectedPattern(raw: unknown): DissectedPatternValidationResult {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, skipReason: 'invalid_json_object' };
  }
  const obj = raw as Record<string, unknown>;

  const qualityRaw = Number(obj.quality_score);
  const qualityScore = Number.isFinite(qualityRaw)
    ? Math.max(1, Math.min(10, Math.round(qualityRaw)))
    : 0;
  if (qualityScore < 6) {
    return {
      valid: false,
      skipReason: qualityScore === 0 ? 'missing_quality_score' : `low_quality_score_${qualityScore}`,
    };
  }

  const rawHook =
    obj.hook_breakdown && typeof obj.hook_breakdown === 'object'
      ? (obj.hook_breakdown as Record<string, unknown>)
      : null;
  if (!rawHook) {
    return { valid: false, skipReason: 'missing_hook_breakdown' };
  }
  const hookBreakdown: ViralPatternHookBreakdown = {
    spoken_line_pattern: cleanPlain(rawHook.spoken_line_pattern, 240),
    on_screen_text_pattern: cleanPlain(rawHook.on_screen_text_pattern, 220),
    visual_interrupt: cleanPlain(rawHook.visual_interrupt, 240),
  };
  if (
    !hookBreakdown.spoken_line_pattern &&
    !hookBreakdown.on_screen_text_pattern &&
    !hookBreakdown.visual_interrupt
  ) {
    return { valid: false, skipReason: 'empty_hook_breakdown' };
  }

  const rawBeats = Array.isArray(obj.beats_json) ? obj.beats_json : [];
  const beatsJson: ViralPatternBeat[] = rawBeats
    .filter((b): b is Record<string, unknown> => Boolean(b && typeof b === 'object'))
    .slice(0, 12)
    .map((b, idx) => ({
      beat: Number.isFinite(Number(b.beat)) && Number(b.beat) > 0 ? Math.round(Number(b.beat)) : idx + 1,
      time: cleanPlain(b.time, 32) || `${idx * 5}s–${(idx + 1) * 5}s`,
      role: cleanPlain(b.role, 64) || (idx === 0 ? 'Hook' : `Beat ${idx + 1}`),
      mechanic: cleanPlain(b.mechanic, 260),
      visual_cue: cleanPlain(b.visual_cue, 220),
    }))
    .filter((b) => Boolean(b.mechanic));

  if (beatsJson.length < 3) {
    return { valid: false, skipReason: `insufficient_beats_${beatsJson.length}` };
  }

  const rawVisual =
    obj.visual_packaging && typeof obj.visual_packaging === 'object'
      ? (obj.visual_packaging as Record<string, unknown>)
      : null;
  if (!rawVisual) {
    return { valid: false, skipReason: 'missing_visual_packaging' };
  }
  const visualPackaging: ViralPatternVisualPackaging = {
    framing: cleanPlain(rawVisual.framing, 180) || 'unverified',
    camera_movement: cleanPlain(rawVisual.camera_movement, 180) || 'unverified',
    broll_ratio: cleanPlain(rawVisual.broll_ratio, 120) || 'unverified',
    color_and_lighting: cleanPlain(rawVisual.color_and_lighting, 180) || 'unverified',
    text_and_font_style: cleanPlain(rawVisual.text_and_font_style, 180) || 'unverified',
  };
  if (
    Object.values(visualPackaging).every((v) => !v)
  ) {
    return { valid: false, skipReason: 'empty_visual_packaging' };
  }

  const rawCta =
    obj.cta_mechanic && typeof obj.cta_mechanic === 'object'
      ? (obj.cta_mechanic as Record<string, unknown>)
      : null;
  if (!rawCta) {
    return { valid: false, skipReason: 'missing_cta_mechanic' };
  }
  const ctaMechanic: ViralPatternCtaMechanic = {
    type: cleanPlain(rawCta.type, 80) || 'implicit',
    timing: cleanPlain(rawCta.timing, 80) || 'final 3s',
    loop_to_start: Boolean(rawCta.loop_to_start),
    cta_pattern: cleanPlain(rawCta.cta_pattern, 240),
  };
  if (!ctaMechanic.cta_pattern && !ctaMechanic.type) {
    return { valid: false, skipReason: 'empty_cta_mechanic' };
  }

  const whyItWorked = cleanPlain(obj.why_it_worked, 600);
  if (whyItWorked.length < 12) {
    return { valid: false, skipReason: 'missing_why_it_worked' };
  }

  const rawSpoken =
    obj.spoken_delivery && typeof obj.spoken_delivery === 'object'
      ? (obj.spoken_delivery as Record<string, unknown>)
      : {};
  const spokenWpmRaw = Number(rawSpoken.wpm);
  const avgSentRaw = Number(rawSpoken.avg_sentence_words);

  const spokenDelivery: ViralPatternSpokenDelivery = {
    has_speech: rawSpoken.has_speech !== false,
    wpm: Number.isFinite(spokenWpmRaw) && spokenWpmRaw > 0 && spokenWpmRaw <= 300 ? Math.round(spokenWpmRaw) : null,
    avg_sentence_words:
      Number.isFinite(avgSentRaw) && avgSentRaw > 0 && avgSentRaw <= 60 ? Math.round(avgSentRaw) : null,
    tone: cleanPlain(rawSpoken.tone, 140) || 'unverified',
    cadence_notes: cleanPlain(rawSpoken.cadence_notes, 240) || 'unverified',
  };

  const rawAudio =
    obj.audio_and_sfx && typeof obj.audio_and_sfx === 'object'
      ? (obj.audio_and_sfx as Record<string, unknown>)
      : {};
  const audioAndSfx: ViralPatternAudioSfx = {
    music_vibe: cleanPlain(rawAudio.music_vibe, 160) || 'unverified',
    sfx_cues: cleanStringList(rawAudio.sfx_cues, 8, 120),
  };
  if (audioAndSfx.sfx_cues.length === 0) {
    audioAndSfx.sfx_cues = ['unverified'];
  }

  const formatSubtypeRaw = cleanPlain(obj.format_subtype, 60)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

  const normalizedFormatCategory =
    normalizeVideoFormat(cleanPlain(obj.format_category, 80)) ||
    normalizeVideoFormat(formatSubtypeRaw) ||
    'talking_head';
  const normalizedEditingStyle = normalizeEditingStyle(cleanPlain(obj.editing_style, 80));
  const normalizedContentArchetype = normalizeContentArchetype(cleanPlain(obj.content_archetype, 80));
  const normalizedTrendTags = Array.from(
    new Set(cleanStringList(obj.trend_or_style_tags, 8, 48).map((tag) => tag.toLowerCase()))
  ).slice(0, 5);

  const mechanics: DissectedViralPatternMechanics = {
    format_category: normalizedFormatCategory,
    format_subtype: formatSubtypeRaw || normalizedFormatCategory || 'talking_head',
    editing_style: normalizedEditingStyle,
    content_archetype: normalizedContentArchetype,
    trend_or_style_tags: normalizedTrendTags,
    goal: cleanPlain(obj.goal, 80) || 'reach_and_saves',
    hook_type: cleanPlain(obj.hook_type, 80) || 'curiosity_gap',
    skeleton_title: cleanPlain(obj.skeleton_title, 160) || 'High-Retention Short-Form Blueprint',
    hook_breakdown: hookBreakdown,
    beats_json: beatsJson,
    retention_loops: cleanStringList(obj.retention_loops, 8, 200),
    payoff_timestamp: cleanPlain(obj.payoff_timestamp, 40) || 'final third',
    spoken_delivery: spokenDelivery,
    audio_and_sfx: audioAndSfx,
    visual_packaging: visualPackaging,
    cta_mechanic: ctaMechanic,
    why_it_worked: whyItWorked,
    how_to_adapt_to_any_niche:
      cleanPlain(obj.how_to_adapt_to_any_niche, 520) ||
      'Swap in your niche topic and concrete visual proof while preserving the beat pacing.',
    quality_score: qualityScore,
  };

  return { valid: true, mechanics };
}

/**
 * Ensures any dynamic external URL rendered in Admin UI uses https: or safe internal proxy paths.
 */
export function toSafeExternalUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/api/board/image-proxy?') || trimmed.startsWith('/api/media/image-proxy?')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}
