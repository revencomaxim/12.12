export type VideoRadarFormatId =
  | 'talking_head'
  | 'cinematic_broll'
  | 'voiceover_broll'
  | 'storytelling_minidoc'
  | 'tutorial_breakdown'
  | 'pov_day_in_life'
  | 'split_screen_comparison'
  | 'street_interview'
  | 'listicle_tips'
  | 'skit_character'
  | 'before_after';

export type VideoRadarStoredFormat = VideoRadarFormatId | 'unclassified';

export type VideoRadarFormatFilter = 'all' | VideoRadarFormatId;

export type VideoRadarFormatSource = 'ai_vision' | 'ai_text' | 'heuristic';

export const MIN_STRICT_HEURISTIC_FORMAT_CONFIDENCE = 0.55;

export interface VideoRadarFormatMeta {
  id: VideoRadarFormatId;
  label: string;
  shortLabel: string;
  description: string;
  queryModifiers: readonly string[];
  badgeClass: string;
}

export const VIDEO_RADAR_FORMATS: readonly VideoRadarFormatMeta[] = [
  {
    id: 'talking_head',
    label: 'Talking Head',
    shortLabel: 'Talking Head',
    description: 'Direct-to-camera commentary, hot takes, and spoken hooks',
    queryModifiers: ['direct to camera', 'unpopular opinion', 'hot take', 'stop doing this', 'truth about'],
    badgeClass: 'border-sky-400/35 bg-sky-500/12 text-sky-200',
  },
  {
    id: 'cinematic_broll',
    label: 'Cinematic B-Roll / Visual Montage',
    shortLabel: 'Cinematic B-Roll',
    description: 'Visual-first sequences, moody shots, transitions, and aesthetic montages',
    queryModifiers: ['color grading', 'speed ramp', 'shot on iphone', 'behind the lens', 'moody edit'],
    badgeClass: 'border-sky-400/35 bg-sky-500/12 text-sky-200',
  },
  {
    id: 'voiceover_broll',
    label: 'Voiceover + B-Roll',
    shortLabel: 'Voiceover + B-Roll',
    description: 'Narrated voiceover layered over dynamic lifestyle or process footage',
    queryModifiers: ['behind the craft', 'how i shoot', 'note to self', 'creative process', 'quiet mornings'],
    badgeClass: 'border-violet-400/35 bg-violet-500/12 text-violet-200',
  },
  {
    id: 'storytelling_minidoc',
    label: 'Storytelling / Mini-Doc',
    shortLabel: 'Storytelling',
    description: 'Narrative arcs, case studies, origin stories, and mini-documentaries',
    queryModifiers: ['storytime', 'how it started', 'true story', 'how they built', 'wild story'],
    badgeClass: 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200',
  },
  {
    id: 'tutorial_breakdown',
    label: 'Tutorial / Breakdown',
    shortLabel: 'Tutorial / Breakdown',
    description: 'Step-by-step walkthroughs, workflow breakdowns, and how-to demos',
    queryModifiers: ['how to', 'step by step', 'tutorial', 'workflow', 'secret trick'],
    badgeClass: 'border-cyan-400/35 bg-cyan-500/12 text-cyan-200',
  },
  {
    id: 'pov_day_in_life',
    label: 'POV / Day-in-the-Life',
    shortLabel: 'POV / Day-in-Life',
    description: 'First-person POV moments, routines, vlogs, and realistic day-in-the-life reels',
    queryModifiers: ['day in my life', 'morning routine', 'spend the day', 'get ready with me', 'realistic routine'],
    badgeClass: 'border-pink-400/35 bg-pink-500/12 text-pink-200',
  },
  {
    id: 'split_screen_comparison',
    label: 'Split-Screen / Reaction / Comparison',
    shortLabel: 'Split-Screen / Vs',
    description: 'Side-by-side comparisons, green-screen reactions, and X vs Y breakdowns',
    queryModifiers: ['expectation vs reality', 'beginner vs pro', 'cheap vs expensive', 'before vs now', 'you vs them'],
    badgeClass: 'border-sky-400/35 bg-sky-500/12 text-sky-200',
  },
  {
    id: 'street_interview',
    label: 'Street Interview / Conversation',
    shortLabel: 'Street Interview',
    description: 'Public mic interviews, podcast clips, and candid 2-person conversations',
    queryModifiers: ['asking strangers', 'what do you do for a living', 'asking locals', 'honest advice', 'strangers answer'],
    badgeClass: 'border-teal-400/35 bg-teal-500/12 text-teal-200',
  },
  {
    id: 'listicle_tips',
    label: 'Listicle / Rapid Tips',
    shortLabel: 'Listicle / Tips',
    description: 'Numbered tips, rapid mistakes to avoid, and punchy checklists',
    queryModifiers: ['5 mistakes', '3 things i wish', '3 tips', 'daily habits', 'rules i live by'],
    badgeClass: 'border-lime-400/35 bg-lime-500/12 text-lime-200',
  },
  {
    id: 'skit_character',
    label: 'Skit / Character Hook',
    shortLabel: 'Skit / Character',
    description: 'Relatable comedy skits, roleplay dialogues, and acted character hooks',
    queryModifiers: ['when your client', 'pov you are', 'every creator knows', 'me explaining', 'nobody else thinks'],
    badgeClass: 'border-fuchsia-400/35 bg-fuchsia-500/12 text-fuchsia-200',
  },
  {
    id: 'before_after',
    label: 'Before & After / Transformation',
    shortLabel: 'Before & After',
    description: 'Dramatic makeovers, raw-to-final edits, and measurable transformations',
    queryModifiers: ['before and after', 'raw vs edited', 'transformation', 'glow up', 'room makeover'],
    badgeClass: 'border-sky-400/35 bg-sky-500/12 text-sky-200',
  },
] as const;

export const VIDEO_RADAR_FORMAT_BY_ID: Record<VideoRadarFormatId, VideoRadarFormatMeta> =
  VIDEO_RADAR_FORMATS.reduce(
    (acc, item) => {
      acc[item.id] = item;
      return acc;
    },
    {} as Record<VideoRadarFormatId, VideoRadarFormatMeta>
  );

export const CANONICAL_VIDEO_RADAR_FORMAT_IDS: readonly VideoRadarFormatId[] =
  VIDEO_RADAR_FORMATS.map((f) => f.id);

const FORMAT_ID_SET = new Set<string>(CANONICAL_VIDEO_RADAR_FORMAT_IDS);

export function isVideoRadarFormatId(raw: unknown): raw is VideoRadarFormatId {
  return typeof raw === 'string' && FORMAT_ID_SET.has(raw);
}

function toFormatLookupKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\bb[\s-]+roll\b/g, 'broll')
    .replace(/\bmini[\s-]+doc(?:umentary)?\b/g, 'minidoc')
    .replace(/\bsplit[\s-]+screen\b/g, 'split_screen')
    .replace(/\bday[\s-]+in[\s-]+(?:the[\s-]+)?life\b/g, 'day_in_life')
    .replace(/[&+/\\|—–-]+/g, '_')
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
}

const FORMAT_ALIAS_MAP: Record<string, VideoRadarFormatId> = {
  // talking_head
  talking_head: 'talking_head',
  talkinghead: 'talking_head',
  direct_to_camera: 'talking_head',
  face_to_camera: 'talking_head',
  // cinematic_broll
  cinematic_broll: 'cinematic_broll',
  cinematic_broll_visual_montage: 'cinematic_broll',
  cinematic_visual_montage: 'cinematic_broll',
  visual_montage: 'cinematic_broll',
  cinematic: 'cinematic_broll',
  broll: 'cinematic_broll',
  music_broll: 'cinematic_broll',
  // voiceover_broll
  voiceover_broll: 'voiceover_broll',
  voice_over_broll: 'voiceover_broll',
  vo_broll: 'voiceover_broll',
  voiceover: 'voiceover_broll',
  voice_over: 'voiceover_broll',
  // storytelling_minidoc
  storytelling_minidoc: 'storytelling_minidoc',
  storytelling: 'storytelling_minidoc',
  minidoc: 'storytelling_minidoc',
  documentary: 'storytelling_minidoc',
  // tutorial_breakdown
  tutorial_breakdown: 'tutorial_breakdown',
  tutorial: 'tutorial_breakdown',
  breakdown: 'tutorial_breakdown',
  how_to: 'tutorial_breakdown',
  walkthrough: 'tutorial_breakdown',
  // pov_day_in_life
  pov_day_in_life: 'pov_day_in_life',
  pov_day_in_the_life: 'pov_day_in_life',
  pov: 'pov_day_in_life',
  day_in_life: 'pov_day_in_life',
  day_in_the_life: 'pov_day_in_life',
  vlog: 'pov_day_in_life',
  // split_screen_comparison
  split_screen_comparison: 'split_screen_comparison',
  split_screen_reaction_comparison: 'split_screen_comparison',
  split_screen_vs: 'split_screen_comparison',
  split_screen: 'split_screen_comparison',
  splitscreen: 'split_screen_comparison',
  comparison: 'split_screen_comparison',
  reaction: 'split_screen_comparison',
  // street_interview
  street_interview: 'street_interview',
  street_interview_conversation: 'street_interview',
  interview: 'street_interview',
  podcast_clip: 'street_interview',
  // listicle_tips
  listicle_tips: 'listicle_tips',
  listicle_rapid_tips: 'listicle_tips',
  listicle: 'listicle_tips',
  rapid_tips: 'listicle_tips',
  tips: 'listicle_tips',
  // skit_character
  skit_character: 'skit_character',
  skit_character_hook: 'skit_character',
  skit: 'skit_character',
  comedy: 'skit_character',
  character: 'skit_character',
  // before_after
  before_after: 'before_after',
  before_and_after: 'before_after',
  before_after_transformation: 'before_after',
  before_and_after_transformation: 'before_after',
  transformation: 'before_after',
};

/**
 * Normalizes any frontend display label, short alias, or canonical slug into a
 * canonical `VideoRadarFormatFilter` (`'all' | VideoRadarFormatId`).
 * Handles `"Talking Head"`, `"Cinematic B-Roll"`, `"Voiceover + B-Roll"`,
 * `"POV / Day-in-Life"`, `"Before & After"`, etc. deterministically.
 */
export function normalizeVideoRadarFormat(raw: unknown): VideoRadarFormatFilter {
  if (typeof raw !== 'string') return 'all';
  const key = toFormatLookupKey(raw);
  if (!key || key === 'all' || key === 'all_formats' || key === 'unclassified' || key === 'unknown') {
    return 'all';
  }
  if (FORMAT_ID_SET.has(key)) return key as VideoRadarFormatId;
  return FORMAT_ALIAS_MAP[key] || 'all';
}

/**
 * Normalizes any stored DB / classifier format string into a canonical
 * `VideoRadarStoredFormat` (`VideoRadarFormatId | 'unclassified'`).
 */
export function normalizeStoredVideoFormat(raw: unknown): VideoRadarStoredFormat {
  const norm = normalizeVideoRadarFormat(raw);
  return norm === 'all' ? 'unclassified' : norm;
}

export type FormatTranslator = (key: string) => string;

function trFmt(t: FormatTranslator | undefined, key: string, fallback: string): string {
  if (!t) return fallback;
  const out = t(key);
  return out && out !== key && out !== key.replace(/^explore:/, '') ? out : fallback;
}

export function getLocalizedVideoRadarFormats(t?: FormatTranslator): readonly VideoRadarFormatMeta[] {
  if (!t) return VIDEO_RADAR_FORMATS;
  return VIDEO_RADAR_FORMATS.map((fmt) => ({
    ...fmt,
    label: trFmt(t, `explore:formats.${fmt.id}.label`, fmt.label),
    shortLabel: trFmt(t, `explore:formats.${fmt.id}.shortLabel`, fmt.shortLabel),
    description: trFmt(t, `explore:formats.${fmt.id}.description`, fmt.description),
  }));
}

export function getVideoRadarFormatMeta(
  id: VideoRadarStoredFormat | string | null | undefined,
  t?: FormatTranslator
): VideoRadarFormatMeta | null {
  const normalized = normalizeVideoRadarFormat(id);
  if (normalized === 'all') return null;
  const base = VIDEO_RADAR_FORMAT_BY_ID[normalized] || null;
  if (!base || !t) return base;
  return {
    ...base,
    label: trFmt(t, `explore:formats.${base.id}.label`, base.label),
    shortLabel: trFmt(t, `explore:formats.${base.id}.shortLabel`, base.shortLabel),
    description: trFmt(t, `explore:formats.${base.id}.description`, base.description),
  };
}

const HIDDEN_FORMAT_BADGE_KEYS = new Set([
  '',
  'all',
  'all_formats',
  'unclassified',
  'unknown',
  'none',
  'null',
  'undefined',
  'n_a',
]);

/**
 * Formats any internal `video_format` / `format_tag` enum into a crisp human-readable
 * UI badge label (e.g. `talking_head` -> `"Talking Head"`, `cinematic_broll` -> `"Cinematic B-Roll"`).
 * Returns `null` for `unclassified`, `unknown`, or empty values so callers hide the pill cleanly.
 */
export function formatVideoFormatBadgeLabel(raw?: string | null, t?: FormatTranslator): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const key = toFormatLookupKey(trimmed);
  if (!key || HIDDEN_FORMAT_BADGE_KEYS.has(key)) return null;
  const meta = getVideoRadarFormatMeta(trimmed, t);
  if (meta) return meta.shortLabel;
  if (/^[a-z0-9_-]+$/i.test(trimmed) && /[_-]/.test(trimmed)) {
    return trimmed
      .split(/[_-]+/)
      .filter(Boolean)
      .map((part) => {
        const lower = part.toLowerCase();
        if (lower === 'broll') return 'B-Roll';
        if (lower === 'pov') return 'POV';
        if (lower === 'vo') return 'VO';
        return lower.charAt(0).toUpperCase() + lower.slice(1);
      })
      .join(' ');
  }
  return trimmed;
}

export interface VideoFormatClassification {
  primaryFormat: VideoRadarStoredFormat;
  secondaryFormat?: VideoRadarFormatId;
  confidence: 'cached' | 'high' | 'medium' | 'fallback' | 'unclassified';
  numericConfidence: number;
  formatSource: VideoRadarFormatSource;
}

export interface ClassifiableReelLike {
  video_format?: string | null;
  video_format_secondary?: string | null;
  format_source?: VideoRadarFormatSource | string | null;
  format_confidence?: number | null;
  title?: string | null;
  caption?: string | null;
  transcript?: string | null;
  search_tags?: string[] | null;
  trend_keywords?: string[] | null;
  niche_key?: string | null;
  ai_breakdown?: unknown;
  audio_title?: string | null;
  audio_artist?: string | null;
  audio_is_original?: boolean | null;
  duration_sec?: number | null;
}

const CACHED_PRIMARY_PREFIX = 'fmt:';
const CACHED_SECONDARY_PREFIX = 'fmt2:';

function clampConfidence(value: unknown, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(1, Math.round(num * 100) / 100));
}

export function extractCachedFormatsFromTags(
  tags?: string[] | null
): { primaryFormat?: VideoRadarFormatId; secondaryFormat?: VideoRadarFormatId } {
  if (!Array.isArray(tags) || tags.length === 0) return {};
  let primaryFormat: VideoRadarFormatId | undefined;
  let secondaryFormat: VideoRadarFormatId | undefined;
  for (const raw of tags) {
    const t = String(raw || '').trim().toLowerCase();
    if (t.startsWith(CACHED_PRIMARY_PREFIX)) {
      const f = normalizeVideoRadarFormat(t.slice(CACHED_PRIMARY_PREFIX.length));
      if (f !== 'all') primaryFormat = f;
    } else if (t.startsWith(CACHED_SECONDARY_PREFIX)) {
      const f = normalizeVideoRadarFormat(t.slice(CACHED_SECONDARY_PREFIX.length));
      if (f !== 'all') secondaryFormat = f;
    }
  }
  return { primaryFormat, secondaryFormat };
}

/**
 * Persists classified format tags inside `search_tags` (`fmt:<primary>`, `fmt2:<secondary>`)
 * so Supabase caches video format classifications automatically alongside column metadata.
 */
export function attachCachedFormatsToSearchTags(
  existingTags: string[] | null | undefined,
  classification: Pick<VideoFormatClassification, 'primaryFormat' | 'secondaryFormat'>
): string[] {
  const cleaned = (Array.isArray(existingTags) ? existingTags : []).filter((tag) => {
    const lower = String(tag || '').trim().toLowerCase();
    return (
      lower.length > 0 &&
      !lower.startsWith(CACHED_PRIMARY_PREFIX) &&
      !lower.startsWith(CACHED_SECONDARY_PREFIX)
    );
  });
  if (classification.primaryFormat && classification.primaryFormat !== 'unclassified') {
    cleaned.push(`${CACHED_PRIMARY_PREFIX}${classification.primaryFormat}`);
  }
  if (
    classification.secondaryFormat &&
    classification.secondaryFormat !== classification.primaryFormat
  ) {
    cleaned.push(`${CACHED_SECONDARY_PREFIX}${classification.secondaryFormat}`);
  }
  return Array.from(new Set(cleaned));
}

interface FormatPatternRule {
  format: VideoRadarFormatId;
  strong: RegExp[];
  medium: RegExp[];
}

const FORMAT_RULES: readonly FormatPatternRule[] = [
  {
    format: 'before_after',
    strong: [
      /\bbefore\s*(?:&|and|vs\.?|to)\s*after\b/i,
      /\braw\s*(?:vs\.?|to|->)\s*(?:final|edited|graded)\b/i,
      /\btransformation\b|\bglow[\s-]?up\b|\bmakeover\b|\bday\s*1\s*(?:vs\.?|to)\s*day\s*\d+/i,
      /\bwait\s+for\s+the\s+(?:result|after|end|final)\b/i,
      /\bunedited\s*(?:vs\.?|to)\s*edited\b|\blog\s*(?:vs\.?|to)\s*graded\b/i,
    ],
    medium: [/\bafter\s+vs\b|\bunedited\b|\braw\s+footage\b|\bcolor\s+grade\s+reveal\b|\bturned\s+this\s+into\b/i],
  },
  {
    format: 'street_interview',
    strong: [
      /\bstreet\s+interview\b|\basking\s+(?:strangers|people|millionaires|locals|girls|guys)\b/i,
      /\bpodcast\s+clip\b|\binterview(?:ing)?\s+(?:a|an|the|strangers|founders|people)\b/i,
      /\bmic(?:'d)?\s+up\b|\bpublic\s+interview\b|\bwhat\s+do\s+you\s+do\s+for\s+a\s+living\b|\bstrangers\s+answer\b/i,
    ],
    medium: [/\bconversation\s+with\b|\basked\s+\d+\s+people\b|\bq\s*&\s*a\b|\bpodcast\b/i],
  },
  {
    format: 'split_screen_comparison',
    strong: [
      /\bsplit[\s-]?screen\b|\bside[\s-]?by[\s-]?side\b|\bgreen[\s-]?screen\b/i,
      /\bexpectation\s+vs\.?\s+reality\b|\bbeginner\s+vs\.?\s+(?:pro|expert)\b|\bamateur\s+vs\.?\s+pro\b/i,
      /\b\$\d+\s+vs\.?\s+\$\d+\b|\bcheap\s+vs\.?\s+expensive\b|\breact(?:ing|ion)\s+to\b|\bbefore\s+vs\.?\s+now\b/i,
    ],
    medium: [/\bcompared\s+to\b|\bcomparison\b|\bduet\b|\bstitch\b|\byou\s+vs\.?\s+them\b/i],
  },
  {
    format: 'pov_day_in_life',
    strong: [
      /\bpov\s*[:\-–—]|\bpoint\s+of\s+view\b/i,
      /\bday\s+in\s+(?:my|the)\s+life\b|\bspend\s+(?:the|a)\s+(?:day|morning|evening)\s+with\s+me\b/i,
      /\bmini\s+vlog\b|\bmorning\s+routine\b|\bnight\s+routine\b|\ba\s+realistic\s+(?:day|routine)\b/i,
    ],
    medium: [/\bvlog\b|\bcome\s+with\s+me\b|\bget\s+ready\s+with\s+me\b|\bgrwm\b|\bspend\s+the\s+day\b/i],
  },
  {
    format: 'skit_character',
    strong: [
      /\bskit\b|\broleplay\b|\bcomedy\s+(?:reel|sketch)\b|\bparody\b/i,
      /\bwhen\s+your\s+(?:client|boss|friend|mom|dad|boyfriend|girlfriend|editor)\b/i,
      /\bme\s*:\s*.*(?:client|boss|friend|brain|therapist)\s*:/i,
      /\bact(?:ing|ed)\s+out\b|\bcharacter\s+hook\b|\bevery\s+creator\s+knows\b/i,
    ],
    medium: [/\bme\s+(?:trying\s+to|explaining)\b|\bcomedy\b/i],
  },
  {
    format: 'listicle_tips',
    strong: [
      /\b(?:[2-9]|1[0-5])\s+(?:tips|tricks|mistakes|rules|habits|secrets|signs|things|ways|steps|lessons|reasons|tools|apps|hacks)\b/i,
      /\btop\s+(?:[3-9]|10)\b|\bstop\s+doing\s+these\s+\d+\b|\bthings\s+i\s+wish\b|\brules\s+i\s+live\s+by\b/i,
      /\brapid\s+tips\b|\bchecklist\b/i,
    ],
    medium: [/\bnumber\s+one\b|\bnumber\s+1\b|\bfirst(?:ly)?,.*second(?:ly)?\b|\bmistakes\s+to\s+avoid\b/i],
  },
  {
    format: 'tutorial_breakdown',
    strong: [
      /\btutorial\b|\bhow\s+to\s+[a-z]+\b|\bstep[\s-]?by[\s-]?step\b|\bwalkthrough\b/i,
      /\bbreakdown\b|\bworkflow\b|\bsettings?\s+(?:i\s+use|for)\b|\bhere'?s\s+how\s+(?:i|to)\b|\bsecret\s+trick\b/i,
      /\bdavinci\s+resolve\b|\bpremiere\s+pro\b|\bcapcut\b|\bafter\s+effects\b|\bblender\b|\bfigma\b/i,
      /\blighting\s+breakdown\b|\bcamera\s+settings?\b|\bediting\s+tutorial\b/i,
    ],
    medium: [/\bguide\b|\btips?\s+for\b|\bmasterclass\b|\blearn\s+how\b|\btechnique\b/i],
  },
  {
    format: 'storytelling_minidoc',
    strong: [
      /\bstorytime\b|\bmini[\s-]?doc(?:umentary)?\b|\bcase\s+study\b|\btrue\s+story\b|\bwild\s+story\b/i,
      /\bhow\s+[a-z0-9\s]{2,28}\s+(?:went\s+from|built|made|lost|destroyed|changed|became)\b|\bhow\s+it\s+started\b|\bhow\s+they\s+built\b/i,
      /\bthe\s+(?:untold|real|crazy|wild|dark)\s+story\b|\bonce\s+upon\b|\bback\s+in\s+20\d\d\b/i,
      /\bdocumentary\b|\bstory\s+arc\b|\bplot\s+twist\b/i,
    ],
    medium: [/\bstory\b|\bjourney\b|\bhow\s+i\s+(?:went|built|quit|started)\b|\bhistory\s+of\b/i],
  },
  {
    format: 'voiceover_broll',
    strong: [
      /\bvoice[\s-]?over\b|\bnarrat(?:ed|ion)\b|\bvisual\s+essay\b|\bvo\s*\+\s*b[\s-]?roll\b/i,
      /\bcommentary\s+over\b/i,
    ],
    medium: [/\bwhile\s+i\s+(?:film|edit|cook|work|build|paint|shoot)\b|\bnote\s+to\s+self\b/i],
  },
  {
    format: 'cinematic_broll',
    strong: [
      /\bcinematic\s+(?:b[\s-]?roll|montage|reel|shots?|sequence|footage|transitions?)\b/i,
      /\bvisual\s+montage\b|\baesthetic\s+(?:reel|shots?|edits?|vibes?)\b|\bcolor\s+grad(?:e|ing)\b/i,
      /\bspeed\s+ramp\b|\bmatch\s+cut\b|\bfpv\b|\bdrone\s+shots?\b|\bshot\s+on\s+(?:sony|fx3|red|arri|iphone|canon|fuji)\b|\bbehind\s+the\s+lens\b|\bmoody\s+edit\b/i,
      /\bbehind\s+the\s+scenes\b|\bbts\b|\blighting\s+setup\b|\bcamera\s+setup\b|\bgear\s+setup\b|\bset\s+design\b|\bon\s+set\b/i,
      /\bslow[\s-]?mo(?:tion)?\b|\btimelapse\b|\btime[\s-]?lapse\b|\bhyper[\s-]?lapse\b|\bb[\s-]?roll\b|\braw\s+footage\b|\bmaking\s+of\b/i,
    ],
    medium: [/\bcinematic\b|\bfilmmak(?:er|ing)\b|\bvideograph(?:y|er)\b|\blut\b|\bcinematography\b|\bvisuals?\b|\bprocess\s+video\b|\bfilm\s+set\b/i],
  },
  {
    format: 'talking_head',
    strong: [
      /\btalking[\s-]?head\b|\bdirect[\s-]?to[\s-]?camera\b|\bface[\s-]?to[\s-]?camera\b/i,
      /\bsit[\s-]?down\s+(?:video|chat|talk)\b|\bmonologue\b|\bcamera\s+rant\b/i,
    ],
    medium: [
      /\bunpopular\s+opinion\b|\bhot\s+take\b|\bmy\s+honest\s+take\b|\blet'?s\s+talk\s+about\b/i,
    ],
  },
];

const EXPLICIT_VISUAL_OR_BTS_RE =
  /\b(b[\s-]?roll|bts|behind\s+the\s+scenes|behind\s+the\s+lens|lighting\s+setup|camera\s+setup|gear\s+setup|color\s+grad(?:e|ing)|moody\s+edit|speed\s+ramp|slow[\s-]?mo|timelapse|montage|cinematic|raw\s+footage|unedited|shot\s+on\s+(?:sony|fx3|red|arri|iphone|canon|fuji)|on\s+set|studio\s+tour|aesthetic\s+(?:shots?|edits?|vibes?))\b/i;

const EXPLICIT_TALKING_HEAD_RE =
  /\b(talking[\s-]?head|direct[\s-]?to[\s-]?camera|face[\s-]?to[\s-]?camera|sit[\s-]?down\s+(?:video|chat|talk)|monologue|camera\s+rant)\b/i;

const EXPLICIT_VOICEOVER_RE = /\b(voice[\s-]?over|narrat(?:ed|ion)|visual\s+essay|vo\s*\+\s*b[\s-]?roll|commentary\s+over)\b/i;

const NON_ORIGINAL_MUSIC_TITLE_RE =
  /\b(remix|sped\s+up|slowed|reverb|instrumental|lofi|lo-fi|beats?|soundtrack|ost|piano\s+cover|acoustic\s+cover|feat\.|ft\.|radio\s+edit|type\s+beat|phonk|synthwave)\b/i;

function isLikelyLicensedMusicAudio(reel: ClassifiableReelLike): boolean {
  if (reel.audio_is_original === false) return true;
  if (reel.audio_is_original === true) return false;
  const title = String(reel.audio_title || '').trim();
  const artist = String(reel.audio_artist || '').trim();
  if (!title && !artist) return false;
  if (/^original\s+audio/i.test(title)) return false;
  if (artist && !/^original/i.test(artist)) return true;
  return NON_ORIGINAL_MUSIC_TITLE_RE.test(title);
}

/**
 * Tier A — Fast, deterministic video format classifier over audio metadata, caption,
 * transcript, title, AI breakdown, and tags.
 *
 * Key accuracy invariants:
 * 1. Preserves verified `format_source === 'ai_vision'` labels immediately.
 * 2. NEVER defaults unknown/ambiguous reels to `'talking_head'` — returns `'unclassified'`.
 * 3. Uses audio metadata (`audio_is_original === false` / music track) + BTS/B-roll cues
 *    to prevent pure B-roll + music or BTS clips from ever being mislabeled as `talking_head`.
 * 4. Stops weak first-person caption phrases (`I`, `my`, `you`, `realised`, `advice`, `mindset`)
 *    from classifying silent/music B-roll as `talking_head`.
 */
export function classifyReelVideoFormat(
  reel: ClassifiableReelLike,
  options?: { ignoreCachedFormat?: boolean }
): VideoFormatClassification {
  const rawSource: VideoRadarFormatSource =
    reel.format_source === 'ai_vision'
      ? 'ai_vision'
      : reel.format_source === 'ai_text'
        ? 'ai_text'
        : 'heuristic';

  if (!options?.ignoreCachedFormat) {
    const rawStored = typeof reel.video_format === 'string' ? reel.video_format.trim().toLowerCase() : '';
    if (rawStored === 'unclassified') {
      return {
        primaryFormat: 'unclassified',
        confidence: 'unclassified',
        numericConfidence: clampConfidence(reel.format_confidence, 0.2),
        formatSource: rawSource,
      };
    }

    const explicitPrimary = normalizeVideoRadarFormat(reel.video_format);
    const explicitSecondary = normalizeVideoRadarFormat(reel.video_format_secondary);
    if (explicitPrimary !== 'all') {
      const numericConfidence = clampConfidence(
        reel.format_confidence,
        rawSource === 'ai_vision' ? 0.9 : 0.72
      );
      return {
        primaryFormat: explicitPrimary,
        ...(explicitSecondary !== 'all' && explicitSecondary !== explicitPrimary
          ? { secondaryFormat: explicitSecondary }
          : {}),
        confidence: 'cached',
        numericConfidence,
        formatSource: rawSource,
      };
    }

    const cachedFromTags = extractCachedFormatsFromTags(reel.search_tags);
    if (cachedFromTags.primaryFormat) {
      return {
        primaryFormat: cachedFromTags.primaryFormat,
        ...(cachedFromTags.secondaryFormat &&
        cachedFromTags.secondaryFormat !== cachedFromTags.primaryFormat
          ? { secondaryFormat: cachedFromTags.secondaryFormat }
          : {}),
        confidence: 'cached',
        numericConfidence: clampConfidence(reel.format_confidence, 0.65),
        formatSource: rawSource,
      };
    }
  }

  const titleText = String(reel.title || '').trim();
  const captionText = String(reel.caption || '').trim();
  const transcriptText = String(reel.transcript || '').trim();
  const tagsText = [
    ...(Array.isArray(reel.search_tags) ? reel.search_tags : []),
    ...(Array.isArray(reel.trend_keywords) ? reel.trend_keywords : []),
  ]
    .filter((tag) => !String(tag || '').trim().toLowerCase().startsWith('fmt'))
    .join(' ');
  let breakdownText = '';
  if (typeof reel.ai_breakdown === 'string') {
    breakdownText = reel.ai_breakdown;
  } else if (reel.ai_breakdown && typeof reel.ai_breakdown === 'object') {
    const bd = reel.ai_breakdown as Record<string, unknown>;
    const rawBeats = bd.pacingAndRetentionBeats;
    const beatsText = Array.isArray(rawBeats)
      ? rawBeats
          .map((item) => {
            if (typeof item === 'string') return item.trim();
            if (item && typeof item === 'object' && !Array.isArray(item)) {
              const beatObj = item as Record<string, unknown>;
              return [beatObj.label, beatObj.purpose, beatObj.hookOrTransitionCue]
                .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
                .join(' ');
            }
            return '';
          })
          .filter(Boolean)
          .join(' ')
      : typeof rawBeats === 'string'
        ? rawBeats
        : '';
    const isV2 = Number(bd.analysisVersion ?? bd.analysis_version ?? 0) >= 2;
    breakdownText = [
      bd.hookMechanics,
      beatsText,
      bd.visualLightingEditingStyle,
      bd.storyStructure,
      bd.whyItOutperformed,
      isV2 ? bd.reusableTakeaway : '',
    ]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .join(' ');
  }

  const combined = `${titleText}\n${captionText}\n${transcriptText}\n${tagsText}\n${breakdownText}`;
  const transcriptWords = transcriptText.split(/\s+/).filter(Boolean).length;
  const isMusicTrack = isLikelyLicensedMusicAudio(reel);
  const hasVisualOrBtsSignals = EXPLICIT_VISUAL_OR_BTS_RE.test(combined);
  const hasExplicitTalkingHead = EXPLICIT_TALKING_HEAD_RE.test(combined);
  const hasExplicitVoiceover = EXPLICIT_VOICEOVER_RE.test(combined);

  const scores = new Map<VideoRadarFormatId, number>();

  for (const rule of FORMAT_RULES) {
    let score = 0;
    for (const re of rule.strong) {
      if (re.test(titleText)) score += 5;
      if (re.test(captionText)) score += 4;
      if (re.test(transcriptText)) score += 4;
      if (re.test(breakdownText)) score += 4;
      if (re.test(tagsText)) score += 3;
    }
    for (const re of rule.medium) {
      if (re.test(combined)) score += 2;
    }
    if (score > 0) {
      scores.set(rule.format, score);
    }
  }

  // Audio & speech structural cues:
  // 1. Licensed/trending music without a spoken transcript strongly favors visual formats & blocks talking_head
  if (isMusicTrack && transcriptWords < 12 && !hasExplicitTalkingHead) {
    scores.delete('talking_head');
    if (!hasExplicitVoiceover) {
      scores.delete('voiceover_broll');
    }
    if (hasVisualOrBtsSignals) {
      scores.set('cinematic_broll', (scores.get('cinematic_broll') || 0) + 4);
    }
  }

  // 2. Explicit BTS / visual montage without spoken transcript should not be tagged talking_head
  if (hasVisualOrBtsSignals && transcriptWords < 15 && !hasExplicitTalkingHead) {
    scores.delete('talking_head');
    if (hasExplicitVoiceover) {
      scores.set('voiceover_broll', (scores.get('voiceover_broll') || 0) + 3);
    } else if (!scores.has('before_after') && !scores.has('tutorial_breakdown')) {
      scores.set('cinematic_broll', (scores.get('cinematic_broll') || 0) + 3);
    }
  }

  // 3. Explicit direct-to-camera / talking-head declarations outweigh generic topic nouns like "breakdown"
  if (hasExplicitTalkingHead) {
    scores.set('talking_head', (scores.get('talking_head') || 0) + 5);
  }

  // 4. Verified spoken transcript (real audio transcript, NOT just caption text!)
  if (transcriptWords >= 24) {
    if (hasVisualOrBtsSignals || hasExplicitVoiceover) {
      scores.set('voiceover_broll', (scores.get('voiceover_broll') || 0) + 4);
    } else if (!isMusicTrack) {
      scores.set('talking_head', (scores.get('talking_head') || 0) + 4);
    }
  }

  // 4. Require stronger signal for talking_head when only medium caption words matched (no transcript, no explicit cue)
  const talkingHeadScore = scores.get('talking_head') || 0;
  if (
    talkingHeadScore > 0 &&
    talkingHeadScore < 4 &&
    !hasExplicitTalkingHead &&
    transcriptWords < 18
  ) {
    scores.delete('talking_head');
  }

  const ranked = Array.from(scores.entries()).sort((a, b) => b[1] - a[1]);
  if (ranked.length === 0) {
    // NEVER default unknown/ambiguous reels to talking_head!
    return {
      primaryFormat: 'unclassified',
      confidence: 'unclassified',
      numericConfidence: 0.2,
      formatSource: 'heuristic',
    };
  }

  const [topFormat, topScore] = ranked[0];
  // Weak single medium-signal hit (score < 3) is too ambiguous for confident classification
  if (topScore < 3) {
    return {
      primaryFormat: 'unclassified',
      confidence: 'unclassified',
      numericConfidence: 0.3,
      formatSource: 'heuristic',
    };
  }

  const secondEntry = ranked[1];
  const secondaryFormat =
    secondEntry && secondEntry[1] >= 4 && secondEntry[1] >= Math.floor(topScore * 0.5)
      ? secondEntry[0]
      : undefined;

  // Deterministic confidence calibrated in [0.5, 0.85] (AI Vision occupies 0.85..0.99)
  const numericConfidence =
    topScore >= 9
      ? 0.82
      : topScore >= 6
        ? 0.72
        : topScore >= 4
          ? 0.62
          : 0.52;

  return {
    primaryFormat: topFormat,
    ...(secondaryFormat ? { secondaryFormat } : {}),
    confidence: topScore >= 6 ? 'high' : 'medium',
    numericConfidence,
    formatSource: 'heuristic',
  };
}

/**
 * Strictly checks whether a reel matches the selected VideoRadar format filter.
 * - Normalizes both labels and slugs cleanly.
 * - Matches ONLY `primaryFormat` by default (zero secondary-format leakage).
 * - Excludes `'unclassified'` reels and low-confidence heuristic guesses
 *   (`format_confidence < 0.55` when `format_source !== 'ai_vision'`) on strict filters.
 */
export function reelMatchesVideoFormat(
  reel: ClassifiableReelLike,
  selectedFormat: VideoRadarFormatFilter | string | null | undefined,
  options?: {
    strictConfidence?: boolean;
    allowSecondary?: boolean;
  }
): boolean {
  const normalizedSelected = normalizeVideoRadarFormat(selectedFormat);
  if (normalizedSelected === 'all') return true;

  const strictConfidence = options?.strictConfidence !== false;
  const allowSecondary = options?.allowSecondary === true;
  const cls = classifyReelVideoFormat(reel);

  if (cls.primaryFormat === 'unclassified') return false;

  const matchesFormat =
    cls.primaryFormat === normalizedSelected ||
    (allowSecondary && cls.secondaryFormat === normalizedSelected);
  if (!matchesFormat) return false;

  if (
    strictConfidence &&
    cls.formatSource !== 'ai_vision' &&
    cls.numericConfidence < MIN_STRICT_HEURISTIC_FORMAT_CONFIDENCE
  ) {
    return false;
  }

  return true;
}
