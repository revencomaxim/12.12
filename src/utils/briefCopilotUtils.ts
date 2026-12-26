/**
 * Shared pure utilities for the Adapt Script AI Co-Pilot (`ScriptBriefCopilotPanel`,
 * `ScriptBriefInterviewModal`, and `server/briefCopilotService.ts`).
 *
 * Zero runtime dependencies so both Node 22 native ESM backend and Vite frontend
 * share identical JSON recovery, sanitization, and unified Creator DNA resolution.
 */

export const VALID_BRIEF_COPILOT_DURATIONS = [20, 35, 45, 60, 90] as const;
export type ValidBriefCopilotDurationSec = (typeof VALID_BRIEF_COPILOT_DURATIONS)[number];

export const BRIEF_COPILOT_MAX_IDEAS = 6;
export const BRIEF_COPILOT_MAX_FOLLOWUP_CHIPS = 3;
export const BRIEF_COPILOT_MAX_CHIP_CHARS = 32;

export const BRIEF_COPILOT_MAX_KEY_POINTS = 10;
export const BRIEF_COPILOT_MAX_KEY_POINT_CHARS = 220;

export const BRIEF_COPILOT_CANONICAL_PATCH_FIELDS = [
  'expressTopic',
  'keyPoints',
  'moodOrBeat',
  'expressProof',
  'audioStyle',
  'tutorialMode',
  'expressVideoGoal',
  'expressDeliveryFormat',
  'subject',
  'hook_angle',
  'personal_proof',
  'video_goal',
  'shoot_style',
  'storyAngleAnswer',
  'mustIncludeLine',
  'targetDurationSec',
] as const;

export type BriefCopilotCanonicalPatchField = (typeof BRIEF_COPILOT_CANONICAL_PATCH_FIELDS)[number];
export type BriefCopilotAudioStyle = 'music_sfx' | 'minimal_text' | 'short_vo';
export type BriefCopilotTutorialMode = 'step_by_step_vo' | 'camera_demo' | 'silent_text_demo';
export type BriefCopilotKeyPointsMode = 'append' | 'replace';

export interface BriefCopilotIdeaOption {
  title: string;
  topic: string;
  proofPrompt?: string;
  whyItFits?: string;
}

export interface BriefCopilotNormalizedPatch {
  expressTopic?: string;
  keyPoints?: string[];
  keyPointsMode?: BriefCopilotKeyPointsMode;
  moodOrBeat?: string;
  expressProof?: string;
  audioStyle?: BriefCopilotAudioStyle;
  tutorialMode?: BriefCopilotTutorialMode;
  expressVideoGoal?: string;
  expressDeliveryFormat?: string;
  subject?: string;
  hook_angle?: string;
  personal_proof?: string;
  video_goal?: string;
  shoot_style?: string;
  storyAngleAnswer?: string;
  mustIncludeLine?: string;
  targetDurationSec?: ValidBriefCopilotDurationSec;
  preserveExisting?: boolean;
  patchSummary?: string;
}

export interface BriefCopilotCurrentBriefSnapshot {
  expressTopic?: string;
  expressProof?: string;
  moodOrBeat?: string;
  expressVideoGoal?: string;
  expressDeliveryFormat?: string;
  audioStyle?: string;
  tutorialMode?: string;
  keyPoints?: string[];
  subject?: string;
  hook_angle?: string;
  personal_proof?: string;
  video_goal?: string;
  shoot_style?: string;
  storyAngleAnswer?: string;
  mustIncludeLine?: string;
  targetDurationSec?: number;
}

export interface BriefPatchPreviewItem {
  key: string;
  label: string;
  value: string;
  items?: string[];
  keyPointsMode?: BriefCopilotKeyPointsMode;
}

export const VALID_COPILOT_INTENT_MODES = [
  'video_ideas',
  'framework_parts',
  'hooks_or_ctas',
  'brief_edit',
  'creative_words',
  'clarification_or_qa',
] as const;

export type CopilotIntentMode = (typeof VALID_COPILOT_INTENT_MODES)[number];

const VALID_INTENT_MODE_SET = new Set<string>(VALID_COPILOT_INTENT_MODES);

export function normalizeCopilotIntentMode(raw?: unknown): CopilotIntentMode | undefined {
  if (typeof raw !== 'string') return undefined;
  const clean = raw.trim().toLowerCase();
  if (VALID_INTENT_MODE_SET.has(clean)) {
    return clean as CopilotIntentMode;
  }
  return undefined;
}

export function resolveCopilotPatchCtaLabel(
  intentMode?: CopilotIntentMode | null,
  patch?: BriefCopilotNormalizedPatch | null
): string {
  if (Array.isArray(patch?.keyPoints) && patch.keyPoints.length > 0) {
    return patch.keyPointsMode === 'replace' ? 'Apply to Video Core' : 'Add to Video Core';
  }
  if (intentMode === 'framework_parts') return 'Apply framework to Brief';
  if (intentMode === 'hooks_or_ctas') {
    if (patch?.hook_angle && !patch?.expressVideoGoal && !patch?.video_goal) {
      return 'Apply hook to Brief';
    }
    if ((patch?.expressVideoGoal || patch?.video_goal) && !patch?.hook_angle) {
      return 'Apply CTA to Brief';
    }
  }
  if (patch?.hook_angle && !patch?.expressTopic && !patch?.subject && !patch?.expressVideoGoal && !patch?.video_goal) {
    return 'Apply hook to Brief';
  }
  if ((patch?.expressVideoGoal || patch?.video_goal) && !patch?.expressTopic && !patch?.subject && !patch?.hook_angle) {
    return 'Apply CTA to Brief';
  }
  return 'Apply changes to Brief';
}

export interface ParsedBriefCopilotResponse {
  intentMode?: CopilotIntentMode;
  reply: string;
  ideaOptions: BriefCopilotIdeaOption[];
  suggestedPatch: BriefCopilotNormalizedPatch | null;
  followUpChips: string[];
  recoveredFromTruncatedJson: boolean;
}

export interface UnifiedBriefDnaContext {
  brandName?: string;
  handle?: string;
  primaryNiche?: string;
  secondaryNiches: string[];
  pillars: string[];
  nicheDisplayLabel: string;
  audience?: string;
  coreOffers?: string;
  tone?: string;
  voice?: string;
  gearFormat?: string;
  contentOutputLanguage?: string;
  tabooWords: string[];
  creatorMemoryRules: string[];
}

type BriefCopilotStringPatchField = Exclude<
  BriefCopilotCanonicalPatchField,
  'targetDurationSec' | 'keyPoints' | 'audioStyle' | 'tutorialMode'
>;

const STRING_PATCH_MAX_LEN: Readonly<Record<BriefCopilotStringPatchField, number>> = Object.freeze({
  expressTopic: 400,
  moodOrBeat: 400,
  expressProof: 400,
  expressVideoGoal: 120,
  expressDeliveryFormat: 120,
  subject: 400,
  hook_angle: 320,
  personal_proof: 400,
  video_goal: 120,
  shoot_style: 120,
  storyAngleAnswer: 400,
  mustIncludeLine: 240,
});

const GOAL_ENUM_DISPLAY_LABELS: Readonly<Record<string, string>> = Object.freeze({
  match_reference_cta: 'Match Reel CTA',
  match_reel_cta: 'Match Reel CTA',
  grow_followers: 'Grow Followers',
  build_trust: 'Build Trust',
  show_expertise: 'Show Expertise',
  spark_discussion: 'Spark Discussion',
  drive_saves: 'Drive Saves',
  drive_comments: 'Drive Comments',
  drive_dms: 'Drive DMs',
});

const AUDIO_STYLE_DISPLAY_LABELS: Readonly<Record<BriefCopilotAudioStyle, string>> = Object.freeze({
  music_sfx: 'Music + SFX Only',
  minimal_text: 'Minimal Text Overlay',
  short_vo: 'Short Voiceover',
});

const TUTORIAL_MODE_DISPLAY_LABELS: Readonly<Record<BriefCopilotTutorialMode, string>> = Object.freeze({
  step_by_step_vo: 'Voiceover Demo',
  camera_demo: 'On-Camera Demo',
  silent_text_demo: 'Silent Visual + Text Steps',
});

const FORMAT_ENUM_DISPLAY_LABELS: Readonly<Record<string, string>> = Object.freeze({
  talking_head: 'Talking Head',
  cinematic_broll: 'Cinematic B-Roll',
  voiceover_broll: 'Voiceover + B-Roll',
  before_after: 'Before / After',
  pov_day_in_life: 'POV / Day in the Life',
  storytelling_minidoc: 'Storytelling / Mini-Doc',
  tutorial_breakdown: 'Tutorial Breakdown',
  listicle_tips: 'Listicle / Tips',
  split_screen_comparison: 'Split-Screen Comparison',
  street_interview: 'Street Interview',
  skit_character: 'Skit / Character',
  talking_head_broll: 'Talking Head + B-Roll',
  screen_recording_zoom: 'Screen Recording + Zoom Callouts',
  screen_recording: 'Screen Recording + Zoom Callouts',
  overhead_hands_on: 'Overhead / Hands-On Demo',
  hands_on_demo: 'Overhead / Hands-On Demo',
  practical_demo: 'Overhead / Hands-On Demo',
  practical_shots: 'On-Camera Walkthrough + Cutaways',
  on_camera_walkthrough: 'On-Camera Walkthrough + Cutaways',
  on_camera_demo: 'On-Camera Walkthrough + Cutaways',
  fast_text_only: 'Fast Text-Only Step Demo',
});

export function normalizeCopilotTutorialMode(raw?: unknown): BriefCopilotTutorialMode | undefined {
  if (typeof raw !== 'string') return undefined;
  const clean = raw.trim().toLowerCase().replace(/[\s/+&-]+/g, '_');
  if (!clean) return undefined;
  if (
    clean === 'camera_demo' ||
    clean === 'on_camera_demo' ||
    clean === 'on_camera' ||
    clean === 'on_camera_walkthrough' ||
    clean === 'practical' ||
    clean === 'practical_demo' ||
    clean === 'practical_shots' ||
    clean === 'hands_on' ||
    clean === 'hands_on_demo' ||
    clean === 'live_demo' ||
    clean === 'in_person'
  ) {
    return 'camera_demo';
  }
  if (
    clean === 'silent_text_demo' ||
    clean === 'silent_steps' ||
    clean === 'silent_visual' ||
    clean === 'silent_visual_text_steps' ||
    clean === 'text_only' ||
    clean === 'fast_text_only'
  ) {
    return 'silent_text_demo';
  }
  if (
    clean === 'step_by_step_vo' ||
    clean === 'vo_demo' ||
    clean === 'voiceover_demo' ||
    clean === 'voiceover'
  ) {
    return 'step_by_step_vo';
  }
  return undefined;
}

export function normalizeCopilotAudioStyle(raw?: unknown): BriefCopilotAudioStyle | undefined {
  if (typeof raw !== 'string') return undefined;
  const clean = raw.trim().toLowerCase().replace(/[\s/+&-]+/g, '_');
  if (!clean) return undefined;
  if (
    clean === 'short_vo' ||
    clean === 'short_voiceover' ||
    clean === 'voiceover' ||
    clean === 'vo' ||
    clean === 'spoken_voiceover' ||
    clean === 'spoken'
  ) {
    return 'short_vo';
  }
  if (
    clean === 'minimal_text' ||
    clean === 'minimal_text_overlay' ||
    clean === 'text_overlay' ||
    clean === 'minimal_on_screen_text'
  ) {
    return 'minimal_text';
  }
  if (
    clean === 'music_sfx' ||
    clean === 'music_sfx_only' ||
    clean === 'music_only' ||
    clean === 'silent' ||
    clean === 'music_and_sfx'
  ) {
    return 'music_sfx';
  }
  return undefined;
}

export function sanitizeCopilotKeyPoints(raw: unknown): string[] {
  const candidates: string[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string') candidates.push(item);
    }
  } else if (typeof raw === 'string' && raw.trim()) {
    for (const line of raw.split(/\r?\n/)) {
      candidates.push(line);
    }
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const rawItem of candidates) {
    const cleaned = rawItem
      .replace(/^\s*(?:[-*•–—]|\d+[.)])\s*/, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, BRIEF_COPILOT_MAX_KEY_POINT_CHARS);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= BRIEF_COPILOT_MAX_KEY_POINTS) break;
  }
  return out;
}

export function mergeCopilotKeyPoints(
  existing: readonly string[],
  incoming: readonly string[],
  mode: BriefCopilotKeyPointsMode = 'append'
): string[] {
  const cleanIncoming = sanitizeCopilotKeyPoints(incoming);
  if (cleanIncoming.length === 0) return sanitizeCopilotKeyPoints(existing);
  if (mode === 'replace') return cleanIncoming;
  const merged = [...sanitizeCopilotKeyPoints(existing)];
  const seen = new Set(merged.map((p) => p.toLowerCase()));
  for (const pt of cleanIncoming) {
    const k = pt.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    merged.push(pt);
    if (merged.length >= 12) break;
  }
  return merged;
}

export function formatCopilotEnumLabel(fieldKey: string, rawValue: unknown): string {
  if (fieldKey === 'targetDurationSec' || fieldKey === 'duration') {
    const n = parseDurationNumber(rawValue);
    return Number.isFinite(n) && n > 0 ? `${Math.round(n)}s` : String(rawValue ?? '').trim();
  }
  const str = String(rawValue ?? '').trim();
  if (!str) return '';

  if (fieldKey === 'audioStyle' || fieldKey === 'audioMode') {
    const normAudio = normalizeCopilotAudioStyle(str);
    if (normAudio) return AUDIO_STYLE_DISPLAY_LABELS[normAudio];
  }
  if (fieldKey === 'tutorialMode' || fieldKey === 'tutorialStyle') {
    const normTut = normalizeCopilotTutorialMode(str);
    if (normTut) return TUTORIAL_MODE_DISPLAY_LABELS[normTut];
  }

  const normalizedSlug = str.toLowerCase().replace(/[\s-]+/g, '_');
  if (
    fieldKey === 'expressVideoGoal' ||
    fieldKey === 'video_goal' ||
    fieldKey === 'goal' ||
    fieldKey === 'cta'
  ) {
    if (GOAL_ENUM_DISPLAY_LABELS[normalizedSlug]) {
      return GOAL_ENUM_DISPLAY_LABELS[normalizedSlug];
    }
  }
  if (
    fieldKey === 'expressDeliveryFormat' ||
    fieldKey === 'shoot_style' ||
    fieldKey === 'delivery' ||
    fieldKey === 'format' ||
    fieldKey === 'cameraStyle'
  ) {
    if (FORMAT_ENUM_DISPLAY_LABELS[normalizedSlug]) {
      return FORMAT_ENUM_DISPLAY_LABELS[normalizedSlug];
    }
  }

  if (GOAL_ENUM_DISPLAY_LABELS[normalizedSlug]) {
    return GOAL_ENUM_DISPLAY_LABELS[normalizedSlug];
  }
  if (FORMAT_ENUM_DISPLAY_LABELS[normalizedSlug]) {
    return FORMAT_ENUM_DISPLAY_LABELS[normalizedSlug];
  }

  // Fallback guard: never leak raw snake_case enum identifiers into UI
  if (/^[a-z]+(?:_[a-z0-9]+)+$/.test(str)) {
    return str
      .split('_')
      .map((part) => (part === 'cta' || part === 'sfx' || part === 'vo' || part === 'pov' ? part.toUpperCase() : part.charAt(0).toUpperCase() + part.slice(1)))
      .join(' ');
  }
  return str;
}

function normalizeForNoOpComparison(fieldKey: string, rawValue: unknown): string {
  if (rawValue === undefined || rawValue === null) return '';
  return formatCopilotEnumLabel(fieldKey, rawValue).replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Deduplicates aliased patch fields (`expressVideoGoal` / `video_goal`, `expressTopic` / `subject`,
 * `expressDeliveryFormat` / `shoot_style`, `moodOrBeat` / `expressProof` / `personal_proof`),
 * skips unchanged no-op fields against `currentBrief`, and converts every internal enum ID
 * into its exact human-readable UI label.
 */
export function formatBriefPatchPreviewItems(
  patch?: BriefCopilotNormalizedPatch | null,
  currentBrief?: BriefCopilotCurrentBriefSnapshot | null
): BriefPatchPreviewItem[] {
  if (!patch) return [];
  const items: BriefPatchPreviewItem[] = [];

  // 1. Topic / Scene (deduped across expressTopic & subject)
  const nextTopic = (patch.expressTopic || patch.subject || '').trim();
  const currTopic = (currentBrief?.expressTopic || currentBrief?.subject || '').trim();
  if (nextTopic && nextTopic.toLowerCase() !== currTopic.toLowerCase()) {
    items.push({
      key: 'topic',
      label: 'Topic / Scene',
      value: nextTopic,
    });
  }

  // 2. Video Core / Key Points
  const nextPoints = sanitizeCopilotKeyPoints(patch.keyPoints);
  if (nextPoints.length > 0) {
    const currPoints = sanitizeCopilotKeyPoints(currentBrief?.keyPoints);
    const currSet = new Set(currPoints.map((p) => p.toLowerCase()));
    const mode: BriefCopilotKeyPointsMode = patch.keyPointsMode === 'replace' ? 'replace' : 'append';
    const effectivePoints =
      mode === 'append' ? nextPoints.filter((p) => !currSet.has(p.toLowerCase())) : nextPoints;
    const isExactSameReplace =
      mode === 'replace' &&
      effectivePoints.length === currPoints.length &&
      effectivePoints.every((p, idx) => p.toLowerCase() === currPoints[idx]?.toLowerCase());
    if (effectivePoints.length > 0 && !isExactSameReplace) {
      items.push({
        key: 'keyPoints',
        label: `Video Core (${effectivePoints.length} ${effectivePoints.length === 1 ? 'Point' : 'Points'})`,
        value: effectivePoints.join('\n'),
        items: effectivePoints,
        keyPointsMode: mode,
      });
    }
  }

  // 3. Opening Hook
  const nextHook = (patch.hook_angle || '').trim();
  const currHook = (currentBrief?.hook_angle || '').trim();
  if (nextHook && nextHook.toLowerCase() !== currHook.toLowerCase()) {
    items.push({
      key: 'hook',
      label: 'Opening Hook',
      value: nextHook,
    });
  }

  // 4. Mood / Story Beat / Proof (deduped across moodOrBeat, expressProof, personal_proof)
  const nextProof = (patch.moodOrBeat || patch.expressProof || patch.personal_proof || '').trim();
  const currProof = (
    currentBrief?.moodOrBeat ||
    currentBrief?.expressProof ||
    currentBrief?.personal_proof ||
    ''
  ).trim();
  if (nextProof && nextProof.toLowerCase() !== currProof.toLowerCase()) {
    items.push({
      key: 'proof',
      label: patch.moodOrBeat ? 'Mood / Story Beat' : 'Proof / Mood',
      value: nextProof,
    });
  }

  // 5. Story Angle
  const nextStoryAngle = (patch.storyAngleAnswer || '').trim();
  const currStoryAngle = (currentBrief?.storyAngleAnswer || '').trim();
  if (nextStoryAngle && nextStoryAngle.toLowerCase() !== currStoryAngle.toLowerCase()) {
    items.push({
      key: 'storyAngle',
      label: 'Story Angle',
      value: nextStoryAngle,
    });
  }

  // 6. Audio Style
  const nextAudio = normalizeCopilotAudioStyle(patch.audioStyle);
  const currAudio = normalizeCopilotAudioStyle(currentBrief?.audioStyle);
  if (nextAudio && nextAudio !== currAudio) {
    items.push({
      key: 'audioStyle',
      label: 'Audio Style',
      value: AUDIO_STYLE_DISPLAY_LABELS[nextAudio],
    });
  }

  // 6b. Tutorial Style
  const nextTutorialMode = normalizeCopilotTutorialMode(patch.tutorialMode);
  const currTutorialMode = normalizeCopilotTutorialMode(currentBrief?.tutorialMode);
  if (nextTutorialMode && nextTutorialMode !== currTutorialMode) {
    items.push({
      key: 'tutorialMode',
      label: 'Tutorial Style',
      value: TUTORIAL_MODE_DISPLAY_LABELS[nextTutorialMode],
    });
  }

  // 7. Video Goal (deduped across expressVideoGoal & video_goal, never raw snake_case!)
  const rawNextGoal = (patch.expressVideoGoal || patch.video_goal || '').trim();
  const rawCurrGoal = (currentBrief?.expressVideoGoal || currentBrief?.video_goal || '').trim();
  if (
    rawNextGoal &&
    normalizeForNoOpComparison('goal', rawNextGoal) !==
      normalizeForNoOpComparison('goal', rawCurrGoal)
  ) {
    items.push({
      key: 'goal',
      label: 'Video Goal',
      value: formatCopilotEnumLabel('goal', rawNextGoal),
    });
  }

  // 8. Delivery / Format (deduped across expressDeliveryFormat & shoot_style)
  const rawNextDelivery = (patch.expressDeliveryFormat || patch.shoot_style || '').trim();
  const rawCurrDelivery = (currentBrief?.expressDeliveryFormat || currentBrief?.shoot_style || '').trim();
  if (
    rawNextDelivery &&
    normalizeForNoOpComparison('delivery', rawNextDelivery) !==
      normalizeForNoOpComparison('delivery', rawCurrDelivery)
  ) {
    items.push({
      key: 'delivery',
      label: 'Delivery',
      value: formatCopilotEnumLabel('delivery', rawNextDelivery),
    });
  }

  // 9. Must-Include Line
  const nextMustInclude = (patch.mustIncludeLine || '').trim();
  const currMustInclude = (currentBrief?.mustIncludeLine || '').trim();
  if (nextMustInclude && nextMustInclude.toLowerCase() !== currMustInclude.toLowerCase()) {
    items.push({
      key: 'mustInclude',
      label: 'Must-Include',
      value: nextMustInclude,
    });
  }

  // 10. Duration
  if (typeof patch.targetDurationSec === 'number' && patch.targetDurationSec > 0) {
    const currDur =
      typeof currentBrief?.targetDurationSec === 'number' ? currentBrief.targetDurationSec : null;
    if (currDur === null || patch.targetDurationSec !== currDur) {
      items.push({
        key: 'duration',
        label: 'Duration',
        value: `${patch.targetDurationSec}s`,
      });
    }
  }

  return items;
}

export function buildCleanPatchSummary(
  previewItems: readonly BriefPatchPreviewItem[],
  rawSummary?: string | null
): string {
  const cleanRaw = typeof rawSummary === 'string' ? rawSummary.trim() : '';
  const hasDuplicateOrRawEnumInSummary =
    /\b([a-z]+)\s*\+\s*\1\b/i.test(cleanRaw) ||
    /\b[a-z]+_[a-z0-9_]+\b/.test(cleanRaw);
  if (cleanRaw && !hasDuplicateOrRawEnumInSummary) {
    return cleanRaw;
  }
  if (previewItems.length === 0) return 'Suggested brief update';
  const shortLabels = previewItems.map((item) => {
    if (item.key === 'keyPoints') return 'Video Core';
    if (item.key === 'topic') return 'topic';
    if (item.key === 'audioStyle') return 'audio style';
    if (item.key === 'tutorialMode') return 'tutorial style';
    if (item.key === 'goal') return 'goal';
    if (item.key === 'delivery') return 'delivery';
    if (item.key === 'proof') return 'mood / proof';
    if (item.key === 'hook') return 'hook';
    if (item.key === 'duration') return 'duration';
    return item.label.toLowerCase();
  });
  return `Updates ${Array.from(new Set(shortLabels)).slice(0, 3).join(' + ')}`;
}

const ALLOWED_PATCH_FIELD_SET = new Set<string>(BRIEF_COPILOT_CANONICAL_PATCH_FIELDS);

const GENERIC_PLACEHOLDER_NICHES = new Set([
  'custom niche',
  'custom-niche',
  'my niche',
  'your niche',
  'general',
  'creator',
  'creators',
  'content',
  'content creation',
  'other',
  'none',
  'n/a',
]);

const NICHE_SPLIT_RE = /\s*(?:[+|/,&]|\band\b)\s*/i;

const UNRESOLVED_BRIEF_PLACEHOLDER_RE =
  /(?:\[\s*(?:your\s+)?(?:custom\s+niche|your\s+niche|niche|topic|insert\s+[^[\]]{1,40}|your\s+(?:topic|skill|proof|result|handle|audience))\s*\]|\bcustom\s+niche\b)/gi;

const MIXED_OR_TRUNCATED_PRODUCTION_PROSE_RE =
  /(?:\.{2,}|…|\b(?:setting\s+to|switching\s+to|changing\s+to|switch\s+to|minimal\s+text|silent\s+visual|voiceover\s+demo|vo\s+demo|screen\s+recording|audio\s+style|tutorial\s+style|delivery\s+mode|text\s+steps)\b)/i;

const CANONICAL_GOAL_MATCHERS: ReadonlyArray<[RegExp, string]> = [
  [/match\s+(?:reel|reference)\s+cta/i, 'Match Reel CTA'],
  [/grow\s+followers|attract\s*\/\s*reach/i, 'Grow Followers'],
  [/build\s+trust|nurture/i, 'Build Trust'],
  [/show\s+expertise|position/i, 'Show Expertise'],
  [/spark\s+discussion/i, 'Spark Discussion'],
  [/drive\s+saves/i, 'Drive Saves'],
  [/drive\s+comments/i, 'Drive Comments'],
  [/drive\s+dms/i, 'Drive DMs'],
];

export function stripUnresolvedBriefPlaceholders(raw: string): string {
  return String(raw || '')
    .replace(UNRESOLVED_BRIEF_PLACEHOLDER_RE, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/^(?:[-–—·:,]\s*)+/, '')
    .trim();
}

/**
 * Cleans and validates goal/CTA fields in Co-Pilot proposals so truncated or mixed
 * production instructions (e.g. `...setting to Minimal Text styl`) can NEVER leak into
 * the brief's goal field.
 */
export function sanitizeBriefGoalField(raw: string): string {
  const base = stripUnresolvedBriefPlaceholders(raw);
  if (!base) return '';
  if (MIXED_OR_TRUNCATED_PRODUCTION_PROSE_RE.test(base)) {
    for (const [pattern, canonicalLabel] of CANONICAL_GOAL_MATCHERS) {
      if (pattern.test(base)) return canonicalLabel;
    }
    return '';
  }
  const formatted = formatCopilotEnumLabel('goal', base);
  if (/\b(?:styl|form|mod|deliv|durat)$/i.test(formatted) && formatted.length > 18) {
    return '';
  }
  return formatted;
}

/**
 * Strips dangling truncated production-instruction suffixes (e.g. `...setting to Minimal Text styl`)
 * from proposal text fields while preserving clean user/AI topic or step text.
 */
export function stripTruncatedProductionInstructionSuffix(raw: string): string {
  let clean = stripUnresolvedBriefPlaceholders(raw);
  if (!clean) return '';
  clean = clean
    .replace(/\s*(?:\.{2,}|…)\s*(?:setting|switching|changing|set|switch|change)\s+to\b.*$/i, '')
    .replace(/\s*(?:[-–—|·]\s*)?(?:setting|switching|changing)\s+to\s+(?:minimal\s+text|silent\s+visual|vo\s+demo|voiceover|screen\s+recording)\b.*$/i, '')
    .replace(/\s*(?:\.{3,}|…)\s*$/, '')
    .replace(/\s+\b(?:for|to|with|in|of)\s*$/i, '')
    .trim();
  return clean;
}

const CLIENT_BRIEF_UPDATE_CLAIM_RE =
  /(?<![\p{L}\p{N}])(?:i(?:'ve|\s+have)?\s+(?:updated|applied|filled|saved|adjusted|changed|set)\s+(?:the\s+|your\s+)?brief|your\s+brief\s+(?:has\s+been|is\s+now)\s+updated|ich\s+habe\s+(?:das|dein)\s+brief\s+(?:aktualisiert|angepasst|ausgefullt)|am\s+(?:actualizat|completat|modificat)\s+brief-?ul|he\s+(?:actualizado|rellenado|cambiado)\s+(?:el|tu)\s+brief|j'ai\s+(?:mis\s+a\s+jour|actualise|rempli|modifie)\s+(?:le|ton)\s+brief|ho\s+(?:aggiornato|compilato|modificato)\s+(?:il|il\s+tuo)\s+brief|atualizei\s+(?:o|o\s+seu)\s+brief|я\s+(?:обновил|обновила|заполнил|заполнила)\s+(?:твой\s+|ваш\s+)?бриф|бриф\s+(?:обновлен|обновл[её]н|заполнен))(?![\p{L}\p{N}])/iu;

const CLIENT_NO_PATCH_HONEST_FALLBACK: Readonly<Record<string, string>> = {
  en: 'Tell me the exact topic, steps, or filming setup you want to lock in and I will apply it straight to your brief.',
  de: 'Nenne mir das genaue Thema, die Schritte oder dein Dreh-Setup, dann übernehme ich es direkt in dein Brief.',
  ro: 'Spune-mi subiectul exact, pașii sau setup-ul de filmare dorit și îl aplic direct în brief.',
  es: 'Dime el tema exacto, los pasos o el setup de grabación y lo aplicaré directamente a tu brief.',
  fr: 'Indique-moi le sujet exact, les étapes ou ton setup de tournage et je l’appliquerai directement à ton brief.',
  it: 'Dimmi l’argomento esatto, i passaggi o il setup di ripresa e lo applicherò direttamente al tuo brief.',
  pt: 'Diga o tema exato, os passos ou o setup de gravação e eu aplico direto no seu brief.',
  ru: 'Напишите точную тему, шаги или формат съёмки, и я сразу добавлю это в ваш бриф.',
};

export function hasBriefUpdateClaimText(reply: string): boolean {
  const folded = String(reply || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss')
    .toLowerCase();
  return CLIENT_BRIEF_UPDATE_CLAIM_RE.test(folded);
}

export function stripFalseBriefUpdateClaimText(reply: string, lang: string = 'en'): string {
  const sentences = String(reply || '')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const kept = sentences.filter((sentence) => !hasBriefUpdateClaimText(sentence));
  const joined = kept.join(' ').trim();
  if (joined.length >= 12) return joined;
  const normLang = String(lang || 'en').slice(0, 2).toLowerCase();
  return CLIENT_NO_PATCH_HONEST_FALLBACK[normLang] || CLIENT_NO_PATCH_HONEST_FALLBACK.en;
}

function cleanStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return stripTruncatedProductionInstructionSuffix(val).slice(0, maxLen).trim();
}

function parseDurationNumber(val: unknown): number {
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const match = val.match(/(\d{1,3})/);
    if (match) return Number(match[1]);
  }
  return Number.NaN;
}

export function snapCopilotDurationSec(val: unknown): ValidBriefCopilotDurationSec | undefined {
  const n = parseDurationNumber(val);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  let closest: ValidBriefCopilotDurationSec = 35;
  let minDiff = Number.POSITIVE_INFINITY;
  for (const d of VALID_BRIEF_COPILOT_DURATIONS) {
    const diff = Math.abs(d - n);
    if (diff < minDiff) {
      minDiff = diff;
      closest = d;
    }
  }
  return closest;
}

/**
 * Strips any unknown/non-whitelisted keys from the model's `suggestedPatch` / `briefPatch`
 * so untrusted or hallucinated keys can NEVER pollute ScriptBriefInterviewModal form state.
 * Also maps clean semantic aliases (`topic`, `proof`, `format`, `duration`, `cta`, `hook`)
 * into the active mode's canonical brief fields.
 */
export function sanitizeCopilotSuggestedPatch(
  rawPatch: unknown,
  mode: 'express' | 'advanced' = 'express'
): BriefCopilotNormalizedPatch | null {
  if (!rawPatch || typeof rawPatch !== 'object' || Array.isArray(rawPatch)) return null;
  const rec = rawPatch as Record<string, unknown>;
  const cleaned: BriefCopilotNormalizedPatch = {};
  let fieldCount = 0;

  const setStringField = (key: BriefCopilotStringPatchField, rawVal: unknown) => {
    if (cleaned[key] !== undefined) return;
    let val = cleanStr(rawVal, STRING_PATCH_MAX_LEN[key]);
    if (val && (key === 'expressVideoGoal' || key === 'video_goal')) {
      val = sanitizeBriefGoalField(val);
    } else if (val && (key === 'expressDeliveryFormat' || key === 'shoot_style')) {
      val = formatCopilotEnumLabel('delivery', val);
    }
    if (val) {
      cleaned[key] = val;
      fieldCount += 1;
    }
  };

  // 1. Canonical whitelisted fields first
  for (const [key, rawVal] of Object.entries(rec)) {
    if (!ALLOWED_PATCH_FIELD_SET.has(key)) continue;
    if (key === 'targetDurationSec') {
      const dur = snapCopilotDurationSec(rawVal);
      if (dur !== undefined) {
        cleaned.targetDurationSec = dur;
        fieldCount += 1;
      }
    } else if (key === 'keyPoints') {
      const pts = sanitizeCopilotKeyPoints(rawVal);
      if (pts.length > 0) {
        cleaned.keyPoints = pts;
        cleaned.keyPointsMode = rec.keyPointsMode === 'replace' ? 'replace' : 'append';
        fieldCount += 1;
      }
    } else if (key === 'audioStyle') {
      const normAudio = normalizeCopilotAudioStyle(rawVal);
      if (normAudio) {
        cleaned.audioStyle = normAudio;
        fieldCount += 1;
      }
    } else if (key === 'tutorialMode') {
      const normTut = normalizeCopilotTutorialMode(rawVal);
      if (normTut) {
        cleaned.tutorialMode = normTut;
        fieldCount += 1;
      }
    } else {
      setStringField(key as BriefCopilotStringPatchField, rawVal);
    }
  }

  // 2. Semantic alias support (`topic`, `skill`, `angle`, `workflow`, `proof`, `moodOrStoryBeat`, `audioMode`, `tutorialStyle`, `format`, `deliveryFormat`, `visualFormat`, `filmingSetup`, `duration`, `cta`, `goal`, `hook`, `videoCore`, `stepsAndValues`, `steps`)
  const aliasTopic =
    typeof rec.topic === 'string' && rec.topic.trim()
      ? rec.topic
      : typeof rec.skill === 'string' && rec.skill.trim()
        ? rec.skill
        : typeof rec.workflow === 'string' && rec.workflow.trim()
          ? rec.workflow
          : typeof rec.angle === 'string' && rec.angle.trim()
            ? rec.angle
            : '';
  if (aliasTopic) {
    setStringField(mode === 'advanced' ? 'subject' : 'expressTopic', aliasTopic);
  }
  const aliasKeyPointsRaw =
    rec.videoCore ?? rec.key_points ?? rec.stepsAndValues ?? rec.steps;
  if (!cleaned.keyPoints && aliasKeyPointsRaw !== undefined) {
    const pts = sanitizeCopilotKeyPoints(aliasKeyPointsRaw);
    if (pts.length > 0) {
      cleaned.keyPoints = pts;
      cleaned.keyPointsMode = rec.keyPointsMode === 'replace' ? 'replace' : 'append';
      fieldCount += 1;
    }
  }
  if (!cleaned.moodOrBeat && typeof rec.moodOrStoryBeat === 'string' && rec.moodOrStoryBeat.trim()) {
    setStringField('moodOrBeat', rec.moodOrStoryBeat);
  }
  if (typeof rec.proof === 'string' && rec.proof.trim()) {
    setStringField(mode === 'advanced' ? 'personal_proof' : 'expressProof', rec.proof);
  }
  if (!cleaned.audioStyle && rec.audioMode !== undefined) {
    const normAudio = normalizeCopilotAudioStyle(rec.audioMode);
    if (normAudio) {
      cleaned.audioStyle = normAudio;
      fieldCount += 1;
    }
  }
  const aliasTutorialRaw =
    rec.tutorialStyle ??
    rec.tutorial_style ??
    rec.tutorial_mode ??
    rec.formatMode ??
    rec.deliveryMode ??
    rec.delivery_mode;
  if (!cleaned.tutorialMode && aliasTutorialRaw !== undefined) {
    const normTut = normalizeCopilotTutorialMode(aliasTutorialRaw);
    if (normTut) {
      cleaned.tutorialMode = normTut;
      fieldCount += 1;
    }
  }
  const aliasDelivery =
    typeof rec.format === 'string' && rec.format.trim()
      ? rec.format
      : typeof rec.deliveryFormat === 'string' && rec.deliveryFormat.trim()
        ? rec.deliveryFormat
        : typeof rec.deliveryMode === 'string' &&
            rec.deliveryMode.trim() &&
            !normalizeCopilotTutorialMode(rec.deliveryMode)
          ? rec.deliveryMode
          : typeof rec.visualFormat === 'string' && rec.visualFormat.trim()
            ? rec.visualFormat
            : typeof rec.filmingSetup === 'string' && rec.filmingSetup.trim()
              ? rec.filmingSetup
              : typeof rec.shootStyle === 'string' && rec.shootStyle.trim()
                ? rec.shootStyle
                : '';
  if (aliasDelivery) {
    setStringField(mode === 'advanced' ? 'shoot_style' : 'expressDeliveryFormat', aliasDelivery);
  }
  if (typeof rec.preserveExisting === 'boolean') {
    cleaned.preserveExisting = rec.preserveExisting;
    if (rec.preserveExisting && cleaned.keyPoints && !rec.keyPointsMode) {
      cleaned.keyPointsMode = 'append';
    }
  }
  const aliasGoal =
    typeof rec.cta === 'string' && rec.cta.trim()
      ? rec.cta
      : typeof rec.goal === 'string' && rec.goal.trim()
        ? rec.goal
        : '';
  if (aliasGoal && !cleaned.expressVideoGoal && !cleaned.video_goal) {
    setStringField(mode === 'advanced' ? 'video_goal' : 'expressVideoGoal', aliasGoal);
  }
  // Deduplicate paired alias keys if model emitted both expressVideoGoal & video_goal
  if (cleaned.expressVideoGoal && cleaned.video_goal) {
    if (mode === 'express') delete cleaned.video_goal;
    else delete cleaned.expressVideoGoal;
  }
  if (cleaned.expressDeliveryFormat && cleaned.shoot_style) {
    if (mode === 'express') delete cleaned.shoot_style;
    else delete cleaned.expressDeliveryFormat;
  }
  if (cleaned.expressTopic && cleaned.subject) {
    if (mode === 'express') delete cleaned.subject;
    else delete cleaned.expressTopic;
  }
  if (typeof rec.hook === 'string' && rec.hook.trim()) {
    setStringField('hook_angle', rec.hook);
  }
  if (cleaned.targetDurationSec === undefined && rec.duration !== undefined) {
    const dur = snapCopilotDurationSec(rec.duration);
    if (dur !== undefined) {
      cleaned.targetDurationSec = dur;
      fieldCount += 1;
    }
  }

  if (fieldCount === 0) return null;

  const previewItems = formatBriefPatchPreviewItems(cleaned, null);
  const rawSummary = cleanStr(rec.patchSummary, 100);
  cleaned.patchSummary = buildCleanPatchSummary(previewItems, rawSummary);

  return cleaned;
}

export function sanitizeCopilotIdeaOptions(rawIdeas: unknown): BriefCopilotIdeaOption[] {
  if (!Array.isArray(rawIdeas)) return [];
  const out: BriefCopilotIdeaOption[] = [];
  const seenTopics = new Set<string>();

  for (const item of rawIdeas) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const title = cleanStr(rec.title, 120);
    const topic = cleanStr(rec.topic, 320) || title;
    if (!topic) continue;
    const dedupeKey = topic.toLowerCase();
    if (seenTopics.has(dedupeKey)) continue;
    seenTopics.add(dedupeKey);

    const proofPrompt = cleanStr(rec.proofPrompt, 240);
    const whyItFits = cleanStr(rec.whyItFits, 180);

    out.push({
      title: title || topic.slice(0, 72),
      topic,
      ...(proofPrompt ? { proofPrompt } : {}),
      ...(whyItFits ? { whyItFits } : {}),
    });
    if (out.length >= BRIEF_COPILOT_MAX_IDEAS) break;
  }

  return out;
}

export function sanitizeCopilotFollowUpChips(rawChips: unknown): string[] {
  if (!Array.isArray(rawChips)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of rawChips) {
    if (typeof item !== 'string') continue;
    let chip = item.replace(/\s+/g, ' ').trim();
    if (!chip) continue;
    if (chip.length > BRIEF_COPILOT_MAX_CHIP_CHARS) {
      chip =
        chip
          .slice(0, BRIEF_COPILOT_MAX_CHIP_CHARS)
          .replace(/\s+\S*$/, '')
          .trim() || chip.slice(0, BRIEF_COPILOT_MAX_CHIP_CHARS);
    }
    const lower = chip.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    out.push(chip);
    if (out.length >= BRIEF_COPILOT_MAX_FOLLOWUP_CHIPS) break;
  }
  return out;
}

/**
 * Unescapes a JSON string value character-by-character, tolerating a truncated
 * closing quote so partial LLM outputs recover clean human-readable prose.
 */
function extractJsonStringFieldValue(source: string, keyName: string): {
  value: string;
  wasTruncated: boolean;
} | null {
  const keyPattern = new RegExp(`"${keyName}"\\s*:\\s*"`, 'i');
  const match = keyPattern.exec(source);
  if (!match) return null;

  let i = match.index + match[0].length;
  let out = '';
  let closed = false;

  while (i < source.length) {
    const ch = source[i];
    if (ch === '"') {
      closed = true;
      break;
    }
    if (ch === '\\') {
      if (i + 1 >= source.length) {
        // Truncated escape sequence right at EOF
        break;
      }
      const next = source[i + 1];
      switch (next) {
        case '"':
          out += '"';
          i += 2;
          break;
        case '\\':
          out += '\\';
          i += 2;
          break;
        case '/':
          out += '/';
          i += 2;
          break;
        case 'n':
          out += '\n';
          i += 2;
          break;
        case 'r':
          out += '\r';
          i += 2;
          break;
        case 't':
          out += '\t';
          i += 2;
          break;
        case 'b':
          out += '\b';
          i += 2;
          break;
        case 'f':
          out += '\f';
          i += 2;
          break;
        case 'u': {
          const hex = source.slice(i + 2, i + 6);
          if (/^[0-9a-fA-F]{4}$/.test(hex)) {
            out += String.fromCharCode(parseInt(hex, 16));
            i += 6;
          } else {
            // Incomplete unicode escape at EOF
            i = source.length;
          }
          break;
        }
        default:
          out += next;
          i += 2;
          break;
      }
      continue;
    }
    out += ch;
    i += 1;
  }

  let cleaned = out.trim();
  if (!closed && cleaned) {
    // Clean any trailing half-word or stray punctuation fragment if cut mid-sentence
    cleaned = cleaned.replace(/[,;:\-–—\s]+$/, '').trim();
  }
  return { value: cleaned, wasTruncated: !closed };
}

/**
 * Extracts all complete JSON `{ ... }` objects inside an array property (e.g. `"ideaOptions": [ ...`)
 * even if the outer JSON or a trailing array element was truncated.
 */
function extractCompleteObjectsFromArrayField(
  source: string,
  arrayKeyName: string
): Record<string, unknown>[] {
  const keyPattern = new RegExp(`"${arrayKeyName}"\\s*:\\s*\\[`, 'i');
  const match = keyPattern.exec(source);
  if (!match) return [];

  const objects: Record<string, unknown>[] = [];
  let i = match.index + match[0].length;
  let inString = false;
  let escaped = false;
  let depth = 0;
  let objStart = -1;

  while (i < source.length) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      i += 1;
      continue;
    }

    if (ch === '"') {
      inString = true;
      i += 1;
      continue;
    }

    if (ch === ']' && depth === 0) {
      break;
    }

    if (ch === '{') {
      if (depth === 0) objStart = i;
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0 && objStart >= 0) {
        const slice = source.slice(objStart, i + 1);
        try {
          const parsed = JSON.parse(slice);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            objects.push(parsed as Record<string, unknown>);
          }
        } catch {
          // Skip malformed object
        }
        objStart = -1;
      }
    }
    i += 1;
  }

  return objects;
}

/**
 * Extracts a single complete nested JSON object property (e.g., `"suggestedPatch": { ... }`)
 * from a partially truncated outer JSON document.
 */
function extractCompleteNestedObjectField(
  source: string,
  keyName: string
): Record<string, unknown> | null {
  const keyPattern = new RegExp(`"${keyName}"\\s*:\\s*\\{`, 'i');
  const match = keyPattern.exec(source);
  if (!match) return null;

  const start = match.index + match[0].length - 1;
  let i = start;
  let inString = false;
  let escaped = false;
  let depth = 0;

  while (i < source.length) {
    const ch = source[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inString = true;
      i += 1;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        try {
          const parsed = JSON.parse(source.slice(start, i + 1));
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return parsed as Record<string, unknown>;
          }
        } catch {
          return null;
        }
        break;
      }
    }
    i += 1;
  }

  return null;
}

function extractStringArrayField(source: string, keyName: string): string[] {
  const keyPattern = new RegExp(`"${keyName}"\\s*:\\s*\\[`, 'i');
  const match = keyPattern.exec(source);
  if (!match) return [];

  const results: string[] = [];
  let i = match.index + match[0].length;
  while (i < source.length) {
    const ch = source[i];
    if (ch === ']') break;
    if (ch === '"') {
      let j = i + 1;
      let val = '';
      let closed = false;
      while (j < source.length) {
        const c = source[j];
        if (c === '"') {
          closed = true;
          break;
        }
        if (c === '\\' && j + 1 < source.length) {
          val += source[j + 1] === 'n' ? ' ' : source[j + 1];
          j += 2;
          continue;
        }
        val += c;
        j += 1;
      }
      if (closed && val.trim()) {
        results.push(val.trim());
      }
      i = j + 1;
      continue;
    }
    i += 1;
  }
  return results;
}

export function looksLikeRawJsonLeak(text: string): boolean {
  const trimmed = (text || '').trim();
  if (!trimmed) return false;
  if (/^```(?:json)?/i.test(trimmed)) return true;
  if (
    trimmed.startsWith('{') &&
    /"(?:reply|ideaOptions|suggestedPatch|briefPatch|followUpChips|suggestedFollowUps)"\s*:/i.test(
      trimmed
    )
  ) {
    return true;
  }
  if (/^\{\s*"[a-zA-Z0-9_]+"\s*:/.test(trimmed)) {
    return true;
  }
  return false;
}

/**
 * Bulletproof parser + partial-JSON recovery for Brief Co-Pilot model outputs.
 * Guarantees that raw `{`, `"reply":`, or broken JSON syntax NEVER leaks into `reply`.
 */
export function parseBriefCopilotResponse(
  rawText: string,
  mode: 'express' | 'advanced' = 'express'
): ParsedBriefCopilotResponse {
  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    return {
      reply: '',
      ideaOptions: [],
      suggestedPatch: null,
      followUpChips: [],
      recoveredFromTruncatedJson: false,
    };
  }

  const fenceStripped = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  // Attempt 1: Strict JSON parse (or balanced outer { ... } parse)
  let parsedObj: Record<string, unknown> | null = null;
  try {
    const candidate = JSON.parse(fenceStripped);
    if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
      parsedObj = candidate as Record<string, unknown>;
    }
  } catch {
    const firstBrace = fenceStripped.indexOf('{');
    const lastBrace = fenceStripped.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        const sliced = JSON.parse(fenceStripped.slice(firstBrace, lastBrace + 1));
        if (sliced && typeof sliced === 'object' && !Array.isArray(sliced)) {
          parsedObj = sliced as Record<string, unknown>;
        }
      } catch {
        // Proceed to partial-JSON recovery
      }
    }
  }

  if (parsedObj) {
    let intentMode = normalizeCopilotIntentMode(parsedObj.intentMode);
    let reply = cleanStr(parsedObj.reply, 2400);
    let ideaOptions = sanitizeCopilotIdeaOptions(parsedObj.ideaOptions);
    let suggestedPatch = sanitizeCopilotSuggestedPatch(
      parsedObj.suggestedPatch ?? parsedObj.briefPatch,
      mode
    );
    let followUpChips = sanitizeCopilotFollowUpChips(
      parsedObj.followUpChips ?? parsedObj.suggestedFollowUps
    );

    // Unwrap accidental double-encoded JSON nested inside `reply`
    if (reply && looksLikeRawJsonLeak(reply)) {
      const inner = parseBriefCopilotResponse(reply, mode);
      reply = inner.reply;
      if (!intentMode && inner.intentMode) {
        intentMode = inner.intentMode;
      }
      if (ideaOptions.length === 0 && inner.ideaOptions.length > 0) {
        ideaOptions = inner.ideaOptions;
      }
      if (!suggestedPatch && inner.suggestedPatch) {
        suggestedPatch = inner.suggestedPatch;
      }
      if (followUpChips.length === 0 && inner.followUpChips.length > 0) {
        followUpChips = inner.followUpChips;
      }
    }

    if (!reply && ideaOptions.length > 0) {
      reply = `Here are ${ideaOptions.length} tailored ideas for your niche — tap any card to fill your brief.`;
    }

    return {
      ...(intentMode ? { intentMode } : {}),
      reply,
      ideaOptions,
      suggestedPatch,
      followUpChips,
      recoveredFromTruncatedJson: false,
    };
  }

  // Attempt 2: Truncated / partial JSON recovery
  if (looksLikeRawJsonLeak(fenceStripped)) {
    const recoveredIntentMode = normalizeCopilotIntentMode(
      extractJsonStringFieldValue(fenceStripped, 'intentMode')?.value
    );
    const recoveredReply = extractJsonStringFieldValue(fenceStripped, 'reply');
    const recoveredIdeas = sanitizeCopilotIdeaOptions(
      extractCompleteObjectsFromArrayField(fenceStripped, 'ideaOptions')
    );
    const rawRecoveredPatch =
      extractCompleteNestedObjectField(fenceStripped, 'suggestedPatch') ??
      extractCompleteNestedObjectField(fenceStripped, 'briefPatch');
    const recoveredPatch = sanitizeCopilotSuggestedPatch(rawRecoveredPatch, mode);
    const recoveredChips = sanitizeCopilotFollowUpChips([
      ...extractStringArrayField(fenceStripped, 'followUpChips'),
      ...extractStringArrayField(fenceStripped, 'suggestedFollowUps'),
    ]);

    let finalReply = recoveredReply?.value || '';
    if (finalReply && looksLikeRawJsonLeak(finalReply)) {
      finalReply = extractJsonStringFieldValue(finalReply, 'reply')?.value || '';
    }
    if (!finalReply && recoveredIdeas.length > 0) {
      finalReply = `Here are ${recoveredIdeas.length} tailored ideas for your niche — tap any card to fill your brief.`;
    }
    if (!finalReply && recoveredPatch) {
      finalReply = 'Here is a refined update you can apply directly to your brief.';
    }

    return {
      ...(recoveredIntentMode ? { intentMode: recoveredIntentMode } : {}),
      reply: finalReply.slice(0, 2400),
      ideaOptions: recoveredIdeas,
      suggestedPatch: recoveredPatch,
      followUpChips: recoveredChips,
      recoveredFromTruncatedJson: true,
    };
  }

  // Attempt 3: Plain prose fallback (strictly non-JSON)
  return {
    reply: fenceStripped.slice(0, 1800),
    ideaOptions: [],
    suggestedPatch: null,
    followUpChips: [],
    recoveredFromTruncatedJson: false,
  };
}

/**
 * Client-side final render guard so raw JSON blobs can NEVER appear in a message bubble.
 */
export function sanitizeCopilotDisplayText(rawText: string): string {
  const trimmed = (rawText || '').trim();
  if (!trimmed) return '';
  if (!looksLikeRawJsonLeak(trimmed)) return trimmed;
  const parsed = parseBriefCopilotResponse(trimmed);
  return (
    parsed.reply ||
    'I prepared a response, but it was cut short. Tap Retry or ask me to try again.'
  );
}

/**
 * Single Source of Truth DNA/Niche resolver shared by BOTH the left-hand Express starter chips
 * AND the right-hand Ask AI Co-Pilot payload + grounding pill.
 */
export function resolveUnifiedBriefDnaContext(
  rawDna?: Record<string, unknown> | null
): UnifiedBriefDnaContext {
  const dna = rawDna && typeof rawDna === 'object' ? rawDna : {};

  const readStr = (...keys: string[]): string | undefined => {
    for (const k of keys) {
      const v = dna[k];
      if (typeof v === 'string' && v.trim()) return v.trim();
    }
    return undefined;
  };

  const readList = (...keys: string[]): string[] => {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const k of keys) {
      const raw = dna[k];
      if (typeof raw === 'string') {
        const clean = raw.trim();
        if (clean && !seen.has(clean.toLowerCase())) {
          seen.add(clean.toLowerCase());
          out.push(clean);
        }
      } else if (Array.isArray(raw)) {
        for (const item of raw) {
          if (typeof item === 'string' && item.trim()) {
            const clean = item.trim();
            if (!seen.has(clean.toLowerCase())) {
              seen.add(clean.toLowerCase());
              out.push(clean);
            }
          }
        }
      }
    }
    return out;
  };

  const rawPrimary = readStr('primaryNiche', 'niche');
  const primaryNiche =
    rawPrimary && !GENERIC_PLACEHOLDER_NICHES.has(rawPrimary.toLowerCase())
      ? rawPrimary
      : undefined;

  const secondaryNiches = readList('secondaryNiches', 'pillars', 'contentPillars').filter((item) => {
    const lower = item.toLowerCase();
    if (GENERIC_PLACEHOLDER_NICHES.has(lower)) return false;
    if (primaryNiche && lower === primaryNiche.toLowerCase()) return false;
    return true;
  });

  // Extract distinct pillars using the same split logic as Express starter chips
  const pillars: string[] = [];
  const seenPillars = new Set<string>();
  const ingestPillarSource = (val: string) => {
    for (const frag of val.split(NICHE_SPLIT_RE)) {
      const clean = frag
        .replace(/^[\s·•\-–—]+|[\s·•\-–—]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!clean || GENERIC_PLACEHOLDER_NICHES.has(clean.toLowerCase())) continue;
      const key = clean.toLowerCase();
      if (seenPillars.has(key)) continue;
      seenPillars.add(key);
      pillars.push(clean);
    }
  };

  if (primaryNiche) ingestPillarSource(primaryNiche);
  for (const sec of secondaryNiches) ingestPillarSource(sec);

  const nicheDisplayLabel =
    primaryNiche ||
    (pillars.length > 0 ? pillars.slice(0, 2).join(' · ') : '');

  return {
    brandName: readStr('brandName', 'name'),
    handle: readStr('handle', 'instagramHandle')?.replace(/^@+/, ''),
    primaryNiche,
    secondaryNiches: secondaryNiches.slice(0, 6),
    pillars: pillars.slice(0, 8),
    nicheDisplayLabel,
    audience: readStr('targetAudience', 'audience'),
    coreOffers: readStr('coreOffers', 'offer'),
    tone: readStr('toneOfVoice', 'tone', 'voiceSummary'),
    voice: readStr('visualVibe', 'voice', 'storytellingStyle'),
    gearFormat: readStr('gearFormat', 'filmingStyle', 'cameraGear'),
    contentOutputLanguage: readStr('contentOutputLanguage'),
    tabooWords: readList('tabooWords', 'avoidList').slice(0, 20),
    creatorMemoryRules: readList('creatorMemoryRules').slice(0, 10),
  };
}

function foldBriefChipText(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/[«»"'`“”„]/g, '')
    .replace(/\(\s*\d+\s*(?:cr|cred(?:its?)?|кр\.?)\s*\)/giu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const GENERATE_ACTION_CHIP_RE =
  /^(?:adapt\s+script|draft\s+(?:the\s+|full\s+)?script|write\s+(?:the\s+|full\s+)?script|build\s+(?:tutorial|shot\s+list|storyboard|transformation|pov\s+plan|listicle|comparison|interview\s+guide|skit(?:\s+script)?)|generate\s+(?:script|3\s+script\s+ideas|tutorial|shot\s+list)|develop\s+full\s+script|skript\s+(?:adaptieren|entwerfen|erstellen)|drehbuch\s+(?:erstellen|entwerfen)|tutorial\s+erstellen|shot\s+list\s+erstellen|skript\s+generieren|adapteaza\s+script(?:ul)?|redacteaza\s+script(?:ul)?|scrie\s+script(?:ul)?|construieste\s+(?:tutorial(?:ul)?|shot\s+list)|genereaza\s+script(?:ul)?|adaptar\s+guion|borrador\s+de\s+guion|redactar\s+guion|crear\s+(?:tutorial|lista\s+de\s+planos|guion)|generar\s+guion|adapter\s+le\s+script|rediger\s+le\s+script|brouillon\s+du\s+script|creer\s+(?:un\s+|le\s+)?tutoriel|creer\s+la\s+shot\s+list|generer\s+le\s+script|adatta\s+(?:lo\s+)?script|bozza\s+(?:dello\s+)?script|scrivi\s+(?:lo\s+)?script|crea\s+(?:il\s+)?tutorial|crea\s+(?:la\s+)?shot\s+list|genera\s+(?:lo\s+)?script|adaptar\s+roteiro|rascunhar\s+roteiro|redigir\s+roteiro|criar\s+(?:tutorial|lista\s+de\s+planos|roteiro)|gerar\s+roteiro|адаптировать\s+(?:скрипт|сценарий)|набросать\s+(?:скрипт|сценарий)|написать\s+(?:скрипт|сценарий)|создать\s+(?:туториал|шот-?лист|сценарий)|сгенерировать\s+(?:скрипт|сценарий))(?:\s+now)?[.!]?$/iu;

/**
 * Returns true when a Co-Pilot follow-up chip is actually an executable modal CTA
 * (e.g. `Adapt Script (5 cr)`, `Draft Script`, `Build Tutorial (5 cr)`, `Build Shot List (5 cr)`, or
 * any of the 8-locale equivalents). Clicking such a chip MUST execute script generation
 * and NEVER send the label literally as a chat message.
 */
export function isBriefCopilotGenerateActionChip(chip: string): boolean {
  const folded = foldBriefChipText(chip);
  if (!folded) return false;
  return GENERATE_ACTION_CHIP_RE.test(folded);
}

const PRACTICAL_ON_CAMERA_RE =
  /\b(?:on[- ]?camera|walkthrough|kitchen|filming\s+(?:this|myself|in\s+the)|in[- ]?person|practical\s+(?:shots?|demo|kitchen|filming)|talking\s+to\s+camera|live\s+demo|real[- ]?world\s+proof|cutaways?)\b/i;

const OVERHEAD_HANDS_ON_RE =
  /\b(?:overhead|hands[- ]?on|top[- ]?down|countertop|tabletop|desk\s+demo|physical\s+demo)\b/i;

const SILENT_TEXT_TUTORIAL_RE =
  /(?:\b(?:silent\s+(?:visual|video|tutorial|steps?|demo)|text[- ]?only|text\s+steps|no\s+(?:voiceover|voice|spoken|narration|talking)|without\s+(?:voiceover|voice|talking)|stumm|ohne\s+(?:stimme|voiceover)|fara\s+voce|sin\s+voz|sans\s+voix|senza\s+voce|sem\s+voz)\b|без\s+(?:голоса|озвучки)|немой\s+(?:формат|туториал|ролик))/iu;

const SCREEN_RECORDING_RE = /\b(?:screen\s*record(?:ing)?|zoom\s+callouts?|screencast)\b/i;

export interface NormalizedExpressModeDelivery {
  deliveryFormat: string;
  formatModeValue: string;
}

/**
 * Canonical reducer that keeps Express delivery format and tutorial/comparison/POV mode
 * strictly consistent so contradictory states like `Silent Visual + Text Steps · VO Demo`
 * or `Fast Text-Only Step Demo · VO Demo` are impossible whether triggered via Co-Pilot
 * patch or direct UI button click.
 */
export function normalizeExpressModeAndDeliveryState(params: {
  adaptFormatId?: string;
  deliveryFormat: string;
  formatModeValue: string;
  changedField?: 'delivery' | 'mode' | 'patch';
}): NormalizedExpressModeDelivery {
  const { adaptFormatId, changedField = 'patch' } = params;
  let deliveryFormat = String(params.deliveryFormat || '').trim();
  let formatModeValue = String(params.formatModeValue || '').trim();

  if (adaptFormatId === 'tutorial_breakdown') {
    const isSilentDelivery = SILENT_TEXT_TUTORIAL_RE.test(deliveryFormat);
    const isScreenDelivery = SCREEN_RECORDING_RE.test(deliveryFormat);
    const isCameraOrHandsDelivery =
      (PRACTICAL_ON_CAMERA_RE.test(deliveryFormat) || OVERHEAD_HANDS_ON_RE.test(deliveryFormat)) &&
      !isScreenDelivery &&
      !isSilentDelivery;

    if (changedField === 'mode') {
      if (formatModeValue === 'silent_text_demo') {
        deliveryFormat = 'Fast Text-Only Step Demo';
      } else if (formatModeValue === 'camera_demo') {
        if (!isCameraOrHandsDelivery) {
          deliveryFormat = 'On-Camera Walkthrough + Cutaways';
        }
      } else if (formatModeValue === 'step_by_step_vo') {
        if (isSilentDelivery) {
          deliveryFormat = 'Screen Recording + Zoom Callouts';
        }
      }
    } else if (changedField === 'delivery') {
      if (isSilentDelivery) {
        formatModeValue = 'silent_text_demo';
      } else if (isCameraOrHandsDelivery && formatModeValue !== 'step_by_step_vo') {
        formatModeValue = 'camera_demo';
      } else if (isCameraOrHandsDelivery && formatModeValue === 'step_by_step_vo') {
        formatModeValue = 'camera_demo';
      } else if (isScreenDelivery && formatModeValue === 'silent_text_demo') {
        formatModeValue = 'step_by_step_vo';
      }
    } else {
      // Joint reconciliation (e.g. after patch apply)
      if (formatModeValue === 'silent_text_demo' && !isSilentDelivery) {
        deliveryFormat = 'Fast Text-Only Step Demo';
      } else if (isSilentDelivery && formatModeValue !== 'silent_text_demo') {
        formatModeValue = 'silent_text_demo';
      } else if (formatModeValue === 'camera_demo' && (isScreenDelivery || isSilentDelivery)) {
        deliveryFormat = 'On-Camera Walkthrough + Cutaways';
      }
    }
  } else if (adaptFormatId === 'split_screen_comparison') {
    const isSilentSplit = /silent|text-labeled/i.test(deliveryFormat);
    const isGreenScreen = /green[- ]?screen/i.test(deliveryFormat);
    if (changedField === 'mode') {
      if (formatModeValue === 'silent_visual_vs') {
        deliveryFormat = 'Silent Text-Labeled Side-by-Side';
      } else if (formatModeValue === 'green_screen_reaction') {
        deliveryFormat = 'Green-Screen Reaction Overlay';
      } else if (formatModeValue === 'side_by_side_vs' && (isSilentSplit || isGreenScreen)) {
        deliveryFormat = 'Left / Right A-vs-B Comparison';
      }
    } else if (changedField === 'delivery') {
      if (isSilentSplit) formatModeValue = 'silent_visual_vs';
      else if (isGreenScreen) formatModeValue = 'green_screen_reaction';
      else if (formatModeValue === 'silent_visual_vs') formatModeValue = 'side_by_side_vs';
    } else if (formatModeValue === 'silent_visual_vs' && !isSilentSplit) {
      deliveryFormat = 'Silent Text-Labeled Side-by-Side';
    } else if (isSilentSplit && formatModeValue !== 'silent_visual_vs') {
      formatModeValue = 'silent_visual_vs';
    }
  } else if (adaptFormatId === 'pov_day_in_life') {
    const isAsmrDelivery = /asmr|ambient/i.test(deliveryFormat);
    if (changedField === 'mode') {
      if (formatModeValue === 'asmr_text') {
        deliveryFormat = 'ASMR Ambient Day-in-Life';
      } else if (formatModeValue === 'candid_vo' && isAsmrDelivery) {
        deliveryFormat = 'Walk & Talk Mini-Vlog';
      }
    } else if (changedField === 'delivery') {
      if (isAsmrDelivery) formatModeValue = 'asmr_text';
      else if (formatModeValue === 'asmr_text') formatModeValue = 'pov_action';
    } else if (formatModeValue === 'asmr_text' && !isAsmrDelivery) {
      deliveryFormat = 'ASMR Ambient Day-in-Life';
    } else if (isAsmrDelivery && formatModeValue !== 'asmr_text') {
      formatModeValue = 'asmr_text';
    }
  }

  return { deliveryFormat, formatModeValue };
}

export function resolveVisualDeliveryAndModeFromPatch(params: {
  patch: BriefCopilotNormalizedPatch;
  adaptFormatId?: string;
  currentDeliveryFormat: string;
  currentFormatModeValue: string;
}): {
  nextDeliveryFormat?: string;
  nextFormatModeValue?: string;
} {
  const { patch, adaptFormatId, currentDeliveryFormat, currentFormatModeValue } = params;
  const rawDelivery = (patch.expressDeliveryFormat || patch.shoot_style || '').trim();
  const explicitAudio = normalizeCopilotAudioStyle(patch.audioStyle);
  const explicitTutorialMode = normalizeCopilotTutorialMode(patch.tutorialMode);

  let nextDeliveryFormat: string | undefined;
  let nextFormatModeValue: string | undefined;

  if (explicitAudio && adaptFormatId === 'cinematic_broll') {
    nextFormatModeValue = explicitAudio;
  } else if (explicitAudio && !adaptFormatId) {
    nextFormatModeValue = explicitAudio;
  }

  const combinedContext = [
    rawDelivery,
    patch.expressTopic || '',
    patch.subject || '',
    patch.expressProof || '',
    patch.personal_proof || '',
    patch.moodOrBeat || '',
    ...(Array.isArray(patch.keyPoints) ? patch.keyPoints : []),
  ]
    .join(' ')
    .trim();

  if (adaptFormatId === 'tutorial_breakdown') {
    if (explicitTutorialMode) {
      nextFormatModeValue = explicitTutorialMode;
    }

    if (rawDelivery) {
      if (SILENT_TEXT_TUTORIAL_RE.test(rawDelivery)) {
        nextDeliveryFormat = 'Fast Text-Only Step Demo';
        if (!nextFormatModeValue) nextFormatModeValue = 'silent_text_demo';
      } else if (OVERHEAD_HANDS_ON_RE.test(rawDelivery)) {
        nextDeliveryFormat = 'Overhead / Hands-On Demo';
        if (!nextFormatModeValue) nextFormatModeValue = 'camera_demo';
      } else if (PRACTICAL_ON_CAMERA_RE.test(rawDelivery) && !SCREEN_RECORDING_RE.test(rawDelivery)) {
        nextDeliveryFormat = 'On-Camera Walkthrough + Cutaways';
        if (!nextFormatModeValue) nextFormatModeValue = 'camera_demo';
      } else if (SCREEN_RECORDING_RE.test(rawDelivery)) {
        nextDeliveryFormat = 'Screen Recording + Zoom Callouts';
        if (!nextFormatModeValue) nextFormatModeValue = 'step_by_step_vo';
      } else {
        nextDeliveryFormat = formatCopilotEnumLabel('delivery', rawDelivery);
        if (
          !nextFormatModeValue &&
          currentFormatModeValue === 'step_by_step_vo' &&
          PRACTICAL_ON_CAMERA_RE.test(combinedContext)
        ) {
          nextFormatModeValue = 'camera_demo';
        }
      }
    } else if (
      SCREEN_RECORDING_RE.test(currentDeliveryFormat) &&
      !SCREEN_RECORDING_RE.test(combinedContext)
    ) {
      if (SILENT_TEXT_TUTORIAL_RE.test(combinedContext)) {
        nextDeliveryFormat = 'Fast Text-Only Step Demo';
        if (!nextFormatModeValue) nextFormatModeValue = 'silent_text_demo';
      } else if (OVERHEAD_HANDS_ON_RE.test(combinedContext)) {
        nextDeliveryFormat = 'Overhead / Hands-On Demo';
        if (!nextFormatModeValue) nextFormatModeValue = 'camera_demo';
      } else if (PRACTICAL_ON_CAMERA_RE.test(combinedContext)) {
        nextDeliveryFormat = 'On-Camera Walkthrough + Cutaways';
        if (!nextFormatModeValue) nextFormatModeValue = 'camera_demo';
      }
    } else if (!nextFormatModeValue && explicitTutorialMode) {
      nextFormatModeValue = explicitTutorialMode;
    }
  } else if (rawDelivery) {
    nextDeliveryFormat = formatCopilotEnumLabel('delivery', rawDelivery);
  }

  const canonical = normalizeExpressModeAndDeliveryState({
    adaptFormatId,
    deliveryFormat: nextDeliveryFormat || currentDeliveryFormat,
    formatModeValue: nextFormatModeValue || currentFormatModeValue,
    changedField: explicitTutorialMode ? 'mode' : rawDelivery ? 'delivery' : 'patch',
  });

  return {
    ...(canonical.deliveryFormat && canonical.deliveryFormat !== currentDeliveryFormat
      ? { nextDeliveryFormat: canonical.deliveryFormat }
      : {}),
    ...(canonical.formatModeValue && canonical.formatModeValue !== currentFormatModeValue
      ? { nextFormatModeValue: canonical.formatModeValue }
      : {}),
  };
}

export interface BriefModalPatchableState<TStoryAngleKey extends string = string> {
  expressTopic: string;
  expressProof: string;
  expressVideoGoal: string;
  expressDeliveryFormat: string;
  expressDurationMode: 'match_reel' | ValidBriefCopilotDurationSec;
  expressFormatModeValue: string;
  briefKeyPoints: string[];
  answers: Record<string, string>;
  angleDrafts: Record<TStoryAngleKey, string>;
  storyAngleKey: TStoryAngleKey;
  mustIncludeLine: string;
  targetDurationSec: ValidBriefCopilotDurationSec;
  shootStyle: string;
}

export interface ApplyBriefCopilotPatchResult<TStoryAngleKey extends string = string> {
  nextState: BriefModalPatchableState<TStoryAngleKey>;
  changedHighlights: Record<string, boolean>;
  hasChanges: boolean;
  canSubmitExpress: boolean;
}

/**
 * Pure, deterministic modal state hydrator that applies a validated Co-Pilot patch
 * simultaneously to BOTH Express Adapt inputs and Advanced Brief state, keeping visual
 * delivery format and Tutorial/Audio mode synchronized.
 */
export function applyBriefCopilotPatchToModalState<TStoryAngleKey extends string = string>(
  current: BriefModalPatchableState<TStoryAngleKey>,
  patch: BriefCopilotNormalizedPatch,
  options?: { adaptFormatId?: string }
): ApplyBriefCopilotPatchResult<TStoryAngleKey> {
  const nextAnswers: Record<string, string> = { ...current.answers };
  const nextAngleDrafts: Record<TStoryAngleKey, string> = { ...current.angleDrafts };
  const changedHighlights: Record<string, boolean> = {};

  let expressTopic = current.expressTopic;
  let expressProof = current.expressProof;
  let expressVideoGoal = current.expressVideoGoal;
  let expressDeliveryFormat = current.expressDeliveryFormat;
  let expressDurationMode = current.expressDurationMode;
  let expressFormatModeValue = current.expressFormatModeValue;
  let briefKeyPoints = [...current.briefKeyPoints];
  let mustIncludeLine = current.mustIncludeLine;
  let targetDurationSec = current.targetDurationSec;
  let shootStyle = current.shootStyle;

  const preserveExisting = patch.preserveExisting === true;

  // 1. Primary topic / subject (synced bidirectionally; respects preserveExisting when non-empty)
  const incomingTopic = stripUnresolvedBriefPlaceholders(patch.expressTopic || patch.subject || '');
  if (incomingTopic && (!preserveExisting || !expressTopic.trim())) {
    if (incomingTopic !== expressTopic.trim()) {
      expressTopic = incomingTopic;
      nextAnswers.subject = incomingTopic;
      changedHighlights.expressTopic = true;
      changedHighlights.subject = true;
    } else if (incomingTopic !== (nextAnswers.subject || '').trim()) {
      nextAnswers.subject = incomingTopic;
      changedHighlights.subject = true;
    }
  }

  // 2. Video Core / Key Points
  if (Array.isArray(patch.keyPoints) && patch.keyPoints.length > 0) {
    const cleanedIncomingPts = patch.keyPoints
      .map((pt) => stripUnresolvedBriefPlaceholders(pt))
      .filter(Boolean);
    const mergedPts = mergeCopilotKeyPoints(
      briefKeyPoints,
      cleanedIncomingPts,
      patch.keyPointsMode === 'replace' && !preserveExisting ? 'replace' : 'append'
    );
    const pointsChanged =
      mergedPts.length !== briefKeyPoints.length ||
      mergedPts.some((pt, idx) => pt !== briefKeyPoints[idx]);
    if (pointsChanged) {
      briefKeyPoints = mergedPts;
      changedHighlights.keyPoints = true;
    }
  }

  // 3. Proof / Mood / Steps detail (synced bidirectionally between Express & Advanced)
  const incomingProof = stripUnresolvedBriefPlaceholders(
    patch.moodOrBeat || patch.expressProof || patch.personal_proof || ''
  );
  if (incomingProof && (!preserveExisting || !expressProof.trim())) {
    if (incomingProof !== expressProof.trim()) {
      expressProof = incomingProof;
      changedHighlights.expressProof = true;
    }
    if (incomingProof !== (nextAnswers.personal_proof || '').trim()) {
      nextAnswers.personal_proof = incomingProof;
      changedHighlights.personal_proof = true;
    }
  }

  // 4. Visual delivery format + Tutorial / Audio mode (synced bidirectionally)
  const { nextDeliveryFormat, nextFormatModeValue } = resolveVisualDeliveryAndModeFromPatch({
    patch,
    adaptFormatId: options?.adaptFormatId,
    currentDeliveryFormat: expressDeliveryFormat,
    currentFormatModeValue: expressFormatModeValue,
  });
  if (nextDeliveryFormat) {
    expressDeliveryFormat = nextDeliveryFormat;
    shootStyle = nextDeliveryFormat;
    nextAnswers.shoot_style = nextDeliveryFormat;
    changedHighlights.expressDeliveryFormat = true;
    changedHighlights.shoot_style = true;
  }
  if (nextFormatModeValue) {
    expressFormatModeValue = nextFormatModeValue;
    changedHighlights.audioStyle = true;
    changedHighlights.expressFormatModeValue = true;
  }

  // 5. Video Goal / CTA (synced bidirectionally; rejects truncated/mixed production prose)
  const rawGoal = (patch.expressVideoGoal || patch.video_goal || '').trim();
  if (rawGoal) {
    const cleanGoal = sanitizeBriefGoalField(rawGoal);
    if (cleanGoal) {
      if (cleanGoal !== expressVideoGoal) {
        expressVideoGoal = cleanGoal;
        changedHighlights.expressVideoGoal = true;
      }
      if (cleanGoal !== (nextAnswers.video_goal || '')) {
        nextAnswers.video_goal = cleanGoal;
        changedHighlights.video_goal = true;
      }
    }
  }

  // 6. Opening hook
  if (typeof patch.hook_angle === 'string' && patch.hook_angle.trim()) {
    const cleanHook = patch.hook_angle.trim();
    if (cleanHook !== (nextAnswers.hook_angle || '').trim()) {
      nextAnswers.hook_angle = cleanHook;
      changedHighlights.hook_angle = true;
    }
  }

  // 7. Story Angle
  if (typeof patch.storyAngleAnswer === 'string' && patch.storyAngleAnswer.trim()) {
    const angleVal = patch.storyAngleAnswer.trim();
    if (angleVal !== (nextAnswers.story_angle || '').trim()) {
      nextAnswers.story_angle = angleVal;
      nextAngleDrafts[current.storyAngleKey] = angleVal;
      changedHighlights.storyAngleAnswer = true;
    }
  }

  // 8. Must-Include Line
  if (typeof patch.mustIncludeLine === 'string' && patch.mustIncludeLine.trim()) {
    const cleanMust = patch.mustIncludeLine.trim();
    if (cleanMust !== mustIncludeLine.trim()) {
      mustIncludeLine = cleanMust;
      changedHighlights.mustIncludeLine = true;
    }
  }

  // 9. Duration
  if (typeof patch.targetDurationSec === 'number') {
    const snapped = snapCopilotDurationSec(patch.targetDurationSec);
    if (snapped && (snapped !== targetDurationSec || snapped !== expressDurationMode)) {
      targetDurationSec = snapped;
      expressDurationMode = snapped;
      changedHighlights.targetDurationSec = true;
    }
  }

  const hasChanges = Object.keys(changedHighlights).length > 0;
  return {
    nextState: {
      expressTopic,
      expressProof,
      expressVideoGoal,
      expressDeliveryFormat,
      expressDurationMode,
      expressFormatModeValue,
      briefKeyPoints,
      answers: nextAnswers,
      angleDrafts: nextAngleDrafts,
      storyAngleKey: current.storyAngleKey,
      mustIncludeLine,
      targetDurationSec,
      shootStyle,
    },
    changedHighlights,
    hasChanges,
    canSubmitExpress: expressTopic.trim().length >= 2,
  };
}

export type CopilotActionChip =
  | { kind: 'send_message'; label: string; text?: string }
  | { kind: 'apply_patch'; label: string; patch: BriefCopilotNormalizedPatch }
  | { kind: 'generate_script'; label: string };

/**
 * Normalizes a legacy string chip or structured action chip into an explicit
 * discriminated `CopilotActionChip` union so UI click handlers dispatch strictly
 * on `chip.kind` and NEVER echo generate CTA labels as chat messages.
 */
export function toTypedCopilotActionChip(
  rawChip: string | CopilotActionChip | null | undefined
): CopilotActionChip | null {
  if (!rawChip) return null;
  if (typeof rawChip === 'string') {
    const label = rawChip.replace(/\s+/g, ' ').trim();
    if (!label) return null;
    if (isBriefCopilotGenerateActionChip(label)) {
      return { kind: 'generate_script', label };
    }
    return { kind: 'send_message', label, text: label };
  }
  const label = String(rawChip.label || '').replace(/\s+/g, ' ').trim();
  if (!label) return null;
  if (rawChip.kind === 'generate_script' || isBriefCopilotGenerateActionChip(label)) {
    return { kind: 'generate_script', label };
  }
  if (rawChip.kind === 'apply_patch' && rawChip.patch) {
    return { kind: 'apply_patch', label, patch: rawChip.patch };
  }
  const text =
    rawChip.kind === 'send_message' && typeof rawChip.text === 'string' && rawChip.text.trim()
      ? rawChip.text.trim()
      : label;
  return { kind: 'send_message', label, text };
}

export function dispatchCopilotFollowUpChipClick(
  chip: string | CopilotActionChip,
  handlers: {
    onSendMessage: (messageText?: string) => void;
    onApplyPatch?: (patch: BriefCopilotNormalizedPatch) => void;
    onTriggerGenerate?: () => void;
    isGenerating?: boolean;
  }
): 'generate' | 'apply_patch' | 'chat' | 'blocked' {
  const typed = toTypedCopilotActionChip(chip);
  if (!typed) return 'blocked';
  if (typed.kind === 'generate_script') {
    if (handlers.isGenerating) return 'blocked';
    handlers.onTriggerGenerate?.();
    return 'generate';
  }
  if (typed.kind === 'apply_patch') {
    handlers.onApplyPatch?.(typed.patch);
    return 'apply_patch';
  }
  handlers.onSendMessage(typed.text || typed.label);
  return 'chat';
}

/**
 * Searches recent assistant messages (newest first) for an unapplied patch or selected/top
 * idea that can hydrate an empty Express topic before executing a Generate CTA chip.
 */
export function findLatestCopilotHydratablePatch(
  messages: ReadonlyArray<{
    role: 'user' | 'assistant';
    text?: string;
    suggestedPatch?: BriefCopilotNormalizedPatch | null;
    ideaOptions?: BriefCopilotIdeaOption[];
    selectedIdeaIdx?: number | null;
    undone?: boolean;
  }>
): BriefCopilotNormalizedPatch | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg.role !== 'assistant' || msg.undone) continue;
    if (msg.suggestedPatch && (msg.suggestedPatch.expressTopic || msg.suggestedPatch.subject)) {
      return msg.suggestedPatch;
    }
    if (Array.isArray(msg.ideaOptions) && msg.ideaOptions.length > 0) {
      const idx =
        typeof msg.selectedIdeaIdx === 'number' && msg.ideaOptions[msg.selectedIdeaIdx]
          ? msg.selectedIdeaIdx
          : msg.ideaOptions.length === 1
            ? 0
            : -1;
      if (idx >= 0) {
        const chosen = msg.ideaOptions[idx];
        if (chosen?.topic?.trim()) {
          return { expressTopic: chosen.topic.trim() };
        }
      }
    }
  }
  return null;
}
