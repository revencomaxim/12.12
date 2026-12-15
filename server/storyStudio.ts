import { stripMarkdownPlainText } from '../src/utils/markdownDisplay.ts';

export type StorySequenceGoalId =
  | 'daily_engagement'
  | 'behind_the_scenes'
  | 'mini_tutorial'
  | 'soft_sell'
  | 'poll_to_dm'
  | 'social_proof'
  | 'launch_countdown';

export type StoryFrameCount = 3 | 5 | 7;

export type StoryVisualMixId = 'mixed' | 'talking_head' | 'broll_text' | 'static_photo';

export type StoryFrameVisualType = 'talking_head' | 'broll_text' | 'static_photo';

export type StoryTonePacingId = 'casual_raw' | 'direct_punchy' | 'storytelling' | 'soft_sell';

export type StoryCtaModeId =
  | 'dm_keyword'
  | 'link_sticker'
  | 'reply_story'
  | 'poll_vote'
  | 'no_hard_cta';

export type NativeIgStickerType =
  | 'poll'
  | 'question_box'
  | 'emoji_slider'
  | 'quiz'
  | 'link'
  | 'countdown'
  | 'add_yours'
  | 'reveal'
  | 'mention';

export interface StoryOptionMeta<T extends string = string> {
  id: T;
  label: string;
  shortLabel: string;
  description: string;
  arcHint?: string;
}

export const STORY_SEQUENCE_GOALS: readonly StoryOptionMeta<StorySequenceGoalId>[] = [
  {
    id: 'daily_engagement',
    label: 'Daily Engagement Warmup',
    shortLabel: 'Daily Warmup',
    description: 'Casual check-in -> micro-interaction -> reply trigger',
    arcHint: 'Open with a real-time check-in, drop a fast micro-interaction, close with a low-friction reply prompt.',
  },
  {
    id: 'behind_the_scenes',
    label: 'Behind-the-Scenes / Day-in-the-Life',
    shortLabel: 'Behind the Scenes',
    description: 'Raw process -> tension/moment -> relatable takeaway',
    arcHint: 'Show the unfiltered work-in-progress, highlight one real tension or decision, end with a human takeaway.',
  },
  {
    id: 'mini_tutorial',
    label: 'Mini-Tutorial / Value Drop',
    shortLabel: 'Mini-Tutorial',
    description: 'Problem hook -> 2–4 punchy visual steps -> save/reply payoff',
    arcHint: 'Name one concrete mistake/problem on Frame 1, teach in ultra-scannable steps, close with a save/reply cue.',
  },
  {
    id: 'soft_sell',
    label: 'Soft Sell / Offer Tease',
    shortLabel: 'Soft Sell',
    description: 'Relatable pain -> real proof/context -> low-pressure offer bridge',
    arcHint: 'Lead with a relatable friction point, share grounded proof/context from Creator DNA, invite without hype.',
  },
  {
    id: 'poll_to_dm',
    label: 'Poll-to-DM Lead Gen',
    shortLabel: 'Poll-to-DM',
    description: 'Curiosity frame -> binary qualifier poll -> DM keyword / hand-raiser',
    arcHint: 'Open with curiosity, place a binary qualifier poll mid-sequence, close with a clear DM keyword or hand-raiser.',
  },
  {
    id: 'social_proof',
    label: 'Social Proof / Case Study',
    shortLabel: 'Social Proof',
    description: 'Real result/before -> what changed -> invite similar outcome',
    arcHint: 'Ground strictly in real user-supplied/DNA facts (never invent metrics), show the shift, invite replies.',
  },
  {
    id: 'launch_countdown',
    label: 'Launch / Drop Countdown',
    shortLabel: 'Launch Countdown',
    description: 'Teaser -> countdown reminder -> what is inside -> final CTA',
    arcHint: 'Tease the upcoming drop, include a Countdown sticker reminder, preview what is inside, close with final CTA.',
  },
] as const;

export const STORY_FRAME_COUNTS: readonly {
  value: StoryFrameCount;
  label: string;
  description: string;
}[] = [
  { value: 3, label: '3 · Quick Hit', description: 'Fast 3-frame burst' },
  { value: 5, label: '5 · Standard Arc', description: 'Balanced 5-frame arc' },
  { value: 7, label: '7 · Full Funnel', description: 'Deep 7-frame storyline' },
] as const;

export const STORY_VISUAL_MIXES: readonly StoryOptionMeta<StoryVisualMixId>[] = [
  {
    id: 'mixed',
    label: 'Mixed (Auto-Alternate)',
    shortLabel: 'Mixed',
    description: 'Auto-alternate talking head, B-roll + text, and static photos to hold tap-through retention',
  },
  {
    id: 'talking_head',
    label: 'Talking Head Clips',
    shortLabel: 'Talking Head',
    description: 'Direct-to-camera conversational clips',
  },
  {
    id: 'broll_text',
    label: 'B-Roll + Text Overlay',
    shortLabel: 'B-Roll + Text',
    description: 'Mute-friendly motion clips with punchy on-screen copy',
  },
  {
    id: 'static_photo',
    label: 'Static Photo / Photo Dump',
    shortLabel: 'Static Photo',
    description: 'Still photos + clean typography, no spoken script',
  },
] as const;

export const STORY_TONE_PACING: readonly StoryOptionMeta<StoryTonePacingId>[] = [
  {
    id: 'casual_raw',
    label: 'Casual & Raw',
    shortLabel: 'Casual & Raw',
    description: 'Unfiltered, native phone energy',
  },
  {
    id: 'direct_punchy',
    label: 'Direct & Punchy',
    shortLabel: 'Direct & Punchy',
    description: 'Short lines, zero fluff',
  },
  {
    id: 'storytelling',
    label: 'Storytelling Arc',
    shortLabel: 'Storytelling',
    description: 'Setup -> tension -> payoff',
  },
  {
    id: 'soft_sell',
    label: 'Warm Soft-Sell',
    shortLabel: 'Warm Soft-Sell',
    description: 'Trust-first, zero pushy hype',
  },
] as const;

export const STORY_CTA_MODES: readonly StoryOptionMeta<StoryCtaModeId>[] = [
  {
    id: 'dm_keyword',
    label: 'DM Keyword Trigger',
    shortLabel: 'DM Keyword',
    description: 'Invite a specific DM keyword (e.g., "Reply \'PLAN\' and I\'ll send it")',
  },
  {
    id: 'link_sticker',
    label: 'Link Sticker',
    shortLabel: 'Link Sticker',
    description: 'Clear custom link sticker grounded in Creator DNA offer/URL',
  },
  {
    id: 'reply_story',
    label: 'Reply-to-Story',
    shortLabel: 'Reply',
    description: 'Open conversational DM prompt',
  },
  {
    id: 'poll_vote',
    label: 'Poll Vote Hand-Raiser',
    shortLabel: 'Poll Vote',
    description: 'Low-friction tap to signal interest',
  },
  {
    id: 'no_hard_cta',
    label: 'No Hard CTA',
    shortLabel: 'No Hard CTA',
    description: 'Pure nurture / trust building',
  },
] as const;

export const NATIVE_IG_STICKERS: readonly NativeIgStickerType[] = [
  'poll',
  'question_box',
  'emoji_slider',
  'quiz',
  'link',
  'countdown',
  'add_yours',
  'reveal',
  'mention',
] as const;

export const NATIVE_IG_STICKER_LABELS: Record<NativeIgStickerType, string> = {
  poll: 'Poll',
  question_box: 'Question Box',
  emoji_slider: 'Emoji Slider',
  quiz: 'Quiz',
  link: 'Link Sticker',
  countdown: 'Countdown',
  add_yours: 'Add Yours',
  reveal: 'Reveal',
  mention: 'Mention',
};

export interface StoryStickerSpec {
  type: NativeIgStickerType;
  promptText: string;
  options?: string[];
  placementNote: string;
}

export interface UpgradedStoryFrame {
  frameNumber: number;
  role: string;
  visualType: StoryFrameVisualType;
  visualDirection: string;
  spokenScript: string | null;
  onScreenText: string;
  stickerSpec: StoryStickerSpec | null;
  retentionNote: string;
  estimatedSeconds: number;
  // Backward-compatible legacy keys for older clients & Brainstorm panel
  frameType: string;
  visualOrClip: string;
  onScreenOrSpoken: string;
  optionalSticker: string;
}

export interface UpgradedStorySequence {
  id: string;
  sequenceTitle: string;
  title: string;
  vibe: string;
  goal: StorySequenceGoalId;
  frameCount: StoryFrameCount;
  visualMix: StoryVisualMixId;
  tone: StoryTonePacingId;
  ctaMode: StoryCtaModeId;
  pillarNiche?: string;
  postingCadenceNote: string;
  frames: UpgradedStoryFrame[];
}

export interface NormalizedStoryStudioConfig {
  goal: StorySequenceGoalId;
  frameCount: StoryFrameCount;
  visualMix: StoryVisualMixId;
  tone: StoryTonePacingId;
  ctaMode: StoryCtaModeId;
  ctaKeywordOrLabel: string;
  pillarNiche: string;
  includeStickers: boolean;
}

const VALID_GOALS = new Set<string>(STORY_SEQUENCE_GOALS.map((g) => g.id));
const VALID_VISUAL_MIXES = new Set<string>(STORY_VISUAL_MIXES.map((v) => v.id));
const VALID_VISUAL_TYPES = new Set<string>(['talking_head', 'broll_text', 'static_photo']);
const VALID_TONES = new Set<string>(STORY_TONE_PACING.map((t) => t.id));
const VALID_CTA_MODES = new Set<string>(STORY_CTA_MODES.map((c) => c.id));
const VALID_STICKERS = new Set<string>(NATIVE_IG_STICKERS);

export function clampStoryFrameCount(raw: unknown, fallback: StoryFrameCount = 5): StoryFrameCount {
  const n = Number(raw);
  if (n === 3 || n === 5 || n === 7) return n;
  return fallback;
}

export function normalizeStoryGoal(raw: unknown, fallback: StorySequenceGoalId = 'daily_engagement'): StorySequenceGoalId {
  const val = String(raw || '').trim().toLowerCase();
  if (VALID_GOALS.has(val)) return val as StorySequenceGoalId;
  // Map legacy Quick IG Story angle/purpose labels gracefully
  if (/behind|bts/i.test(val)) return 'behind_the_scenes';
  if (/tutorial|lesson|value|teach/i.test(val)) return 'mini_tutorial';
  if (/soft.?sell|offer/i.test(val)) return 'soft_sell';
  if (/poll|dm/i.test(val)) return 'poll_to_dm';
  if (/proof|milestone|case/i.test(val)) return 'social_proof';
  if (/launch|countdown|tease|drop/i.test(val)) return 'launch_countdown';
  return fallback;
}

export function normalizeStoryVisualMix(raw: unknown, fallback: StoryVisualMixId = 'mixed'): StoryVisualMixId {
  const val = String(raw || '').trim().toLowerCase();
  if (VALID_VISUAL_MIXES.has(val)) return val as StoryVisualMixId;
  return fallback;
}

export function normalizeStoryTone(raw: unknown, fallback: StoryTonePacingId = 'casual_raw'): StoryTonePacingId {
  const val = String(raw || '').trim().toLowerCase();
  if (VALID_TONES.has(val)) return val as StoryTonePacingId;
  return fallback;
}

export function normalizeStoryCtaMode(raw: unknown, fallback: StoryCtaModeId = 'reply_story'): StoryCtaModeId {
  const val = String(raw || '').trim().toLowerCase();
  if (VALID_CTA_MODES.has(val)) return val as StoryCtaModeId;
  return fallback;
}

export function normalizeNativeStickerType(raw: unknown): NativeIgStickerType | null {
  const val = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (VALID_STICKERS.has(val)) return val as NativeIgStickerType;
  if (val === 'question' || val === 'qa' || val === 'q_and_a') return 'question_box';
  if (val === 'slider') return 'emoji_slider';
  if (val === 'link_sticker' || val === 'url') return 'link';
  if (val === 'countdown_sticker') return 'countdown';
  return null;
}

export function resolveStoryStudioConfig(raw: Record<string, unknown> | null | undefined): NormalizedStoryStudioConfig {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const rawAngleOrPurpose =
    typeof obj.goal === 'string' && obj.goal.trim()
      ? obj.goal
      : typeof obj.angle === 'string' && obj.angle.trim()
        ? obj.angle
        : typeof obj.storyPurpose === 'string' && obj.storyPurpose.trim()
          ? obj.storyPurpose
          : '';
  const goal = normalizeStoryGoal(rawAngleOrPurpose, 'daily_engagement');
  const frameCount = clampStoryFrameCount(obj.frameCount, 5);
  const visualMix = normalizeStoryVisualMix(obj.visualMix, 'mixed');
  const tone = normalizeStoryTone(obj.tone, 'casual_raw');
  const defaultCta: StoryCtaModeId =
    goal === 'poll_to_dm'
      ? 'dm_keyword'
      : goal === 'soft_sell' || goal === 'launch_countdown'
        ? 'link_sticker'
        : 'reply_story';
  const ctaMode = normalizeStoryCtaMode(obj.ctaMode, defaultCta);
  const ctaKeywordOrLabel = stripMarkdownPlainText(String(obj.ctaKeywordOrLabel || ''))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  const rawPillar = stripMarkdownPlainText(String(obj.pillarNiche || ''))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
  const pillarNiche = rawPillar && rawPillar.toLowerCase() !== 'auto' ? rawPillar : '';
  const includeStickers = obj.includeStickers !== false;

  return {
    goal,
    frameCount,
    visualMix,
    tone,
    ctaMode,
    ctaKeywordOrLabel,
    pillarNiche,
    includeStickers,
  };
}

export function formatStickerSpecToLegacyString(sticker: StoryStickerSpec | null | undefined): string {
  if (!sticker) return '';
  const label = NATIVE_IG_STICKER_LABELS[sticker.type] || sticker.type;
  const prompt = stripMarkdownPlainText(sticker.promptText || '').trim();
  const optionsPart =
    Array.isArray(sticker.options) && sticker.options.length > 0
      ? ` (${sticker.options.join(' / ')})`
      : '';
  if (prompt) return `${label}: ${prompt}${optionsPart}`;
  return `${label}${optionsPart}`;
}

function cleanText(raw: unknown, maxLen: number): string {
  return stripMarkdownPlainText(typeof raw === 'string' ? raw : '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function resolveEnforcedVisualType(
  rawVisualType: unknown,
  visualMix: StoryVisualMixId,
  frameIndex: number
): StoryFrameVisualType {
  if (visualMix === 'talking_head') return 'talking_head';
  if (visualMix === 'broll_text') return 'broll_text';
  if (visualMix === 'static_photo') return 'static_photo';

  const normalized = String(rawVisualType || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (VALID_VISUAL_TYPES.has(normalized)) {
    return normalized as StoryFrameVisualType;
  }
  // Mixed auto-alternate fallback cycle
  const cycle: StoryFrameVisualType[] = ['broll_text', 'talking_head', 'static_photo'];
  return cycle[frameIndex % cycle.length];
}

function normalizeStickerSpec(
  raw: unknown,
  includeStickers: boolean
): StoryStickerSpec | null {
  if (!includeStickers || !raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const type = normalizeNativeStickerType(obj.type);
  if (!type) return null;

  const promptText = cleanText(obj.promptText, 140);
  if (!promptText) return null;

  const placementNote =
    cleanText(obj.placementNote, 120) || 'Lower-center thumb zone, clear of top/bottom UI bars';

  let options: string[] | undefined;
  if (type === 'poll' || type === 'quiz') {
    const rawOpts = Array.isArray(obj.options)
      ? obj.options
          .map((o) => cleanText(o, 42))
          .filter(Boolean)
          .slice(0, 4)
      : [];
    const deduped = Array.from(new Set(rawOpts));
    if (deduped.length >= 2) {
      options = deduped;
    } else if (type === 'poll') {
      options = ['Yes, show me', 'Not yet'];
    } else {
      options = ['Option A', 'Option B'];
    }
  }

  return {
    type,
    promptText,
    ...(options ? { options } : {}),
    placementNote,
  };
}

export function normalizeAndValidateSingleFrame(
  rawFrame: unknown,
  frameIndex: number,
  config: NormalizedStoryStudioConfig,
  fallbackRole?: string
): UpgradedStoryFrame {
  const obj = rawFrame && typeof rawFrame === 'object' ? (rawFrame as Record<string, unknown>) : {};
  const frameNumber = frameIndex + 1;

  const role =
    cleanText(obj.role || obj.frameType, 56) ||
    fallbackRole ||
    (frameIndex === 0
      ? 'Hook'
      : frameNumber === config.frameCount
        ? 'Payoff / CTA'
        : `Beat ${frameNumber}`);

  const visualType = resolveEnforcedVisualType(obj.visualType, config.visualMix, frameIndex);

  const visualDirection =
    cleanText(obj.visualDirection || obj.visualOrClip, 320) ||
    (visualType === 'static_photo'
      ? 'Clean vertical still photo shot on phone in natural light with open space for overlay text.'
      : visualType === 'broll_text'
        ? 'Short 5–8s handheld B-roll motion clip showing the workspace/action in progress.'
        : 'Direct-to-camera handheld vertical clip at eye level in natural light.');

  const onScreenText =
    cleanText(obj.onScreenText || obj.onScreenOrSpoken, 240) ||
    'Quick update — tap through for the takeaway.';

  const rawSpoken = cleanText(obj.spokenScript, 420);
  // Enforce visual mix & static_photo rule: NEVER emit spokenScript for static_photo; only emit spokenScript for talking_head
  const spokenScript: string | null =
    visualType === 'talking_head'
      ? rawSpoken || null
      : null;

  const stickerSpec = normalizeStickerSpec(obj.stickerSpec, config.includeStickers);

  const retentionNote =
    cleanText(obj.retentionNote, 180) ||
    (frameIndex === 0
      ? 'Opens an immediate visual loop so viewers tap forward instead of swiping away.'
      : 'Tight pacing keeps curiosity open into the next frame.');

  const rawSec = Number(obj.estimatedSeconds);
  const estimatedSeconds =
    Number.isFinite(rawSec) && rawSec >= 5 && rawSec <= 15
      ? Math.round(rawSec)
      : visualType === 'static_photo'
        ? 6
        : visualType === 'broll_text'
          ? 8
          : 12;

  const legacySticker =
    formatStickerSpecToLegacyString(stickerSpec) ||
    (config.includeStickers ? cleanText(obj.optionalSticker, 140) : '');

  return {
    frameNumber,
    role,
    visualType,
    visualDirection,
    spokenScript,
    onScreenText,
    stickerSpec,
    retentionNote,
    estimatedSeconds,
    // Legacy compatibility mirrors
    frameType: role,
    visualOrClip: visualDirection,
    onScreenOrSpoken: onScreenText,
    optionalSticker: legacySticker,
  };
}

/**
 * Deterministically validates a generated Story sequence:
 * - Enforces exact frameCount (3, 5, or 7) and sequential frameNumber 1..N
 * - Enforces visualMix adherence (static_photo never emits spokenScript; mixed avoids single-type monotony)
 * - Enforces restrained sticker choreography (0 if includeStickers=false, otherwise max 3 valid native stickers, keeping CTA payoff sticker)
 * - Populates backward-compatible legacy keys alongside rich Story Studio fields
 */
export function normalizeAndValidateStorySequence(
  rawSeq: unknown,
  config: NormalizedStoryStudioConfig,
  index = 0
): UpgradedStorySequence {
  const obj = rawSeq && typeof rawSeq === 'object' ? (rawSeq as Record<string, unknown>) : {};
  const rawFrames = Array.isArray(obj.frames) ? obj.frames : [];

  const goalMeta =
    STORY_SEQUENCE_GOALS.find((g) => g.id === config.goal) || STORY_SEQUENCE_GOALS[0];

  const defaultRolesForCount = (count: StoryFrameCount): string[] => {
    if (count === 3) return ['Hook', 'Context / Proof', 'Payoff / CTA'];
    if (count === 7) {
      return ['Hook', 'Setup', 'Tension', 'Visual Proof', 'Interaction', 'Bridge', 'Payoff / CTA'];
    }
    return ['Hook', 'Context', 'Proof', 'Interaction', 'Payoff / CTA'];
  };
  const roleDefaults = defaultRolesForCount(config.frameCount);

  const frames: UpgradedStoryFrame[] = [];
  for (let i = 0; i < config.frameCount; i++) {
    const sourceFrame = rawFrames[i] ?? null;
    frames.push(normalizeAndValidateSingleFrame(sourceFrame, i, config, roleDefaults[i]));
  }

  // If visualMix === 'mixed' and model returned identical visualType on every single frame, vary middle frames cleanly
  if (config.visualMix === 'mixed' && frames.length >= 3) {
    const distinctTypes = new Set(frames.map((f) => f.visualType));
    if (distinctTypes.size === 1) {
      const cycle: StoryFrameVisualType[] = ['broll_text', 'talking_head', 'static_photo'];
      frames.forEach((f, idx) => {
        const nextType = cycle[idx % cycle.length];
        f.visualType = nextType;
        if (nextType !== 'talking_head') {
          f.spokenScript = null;
        }
      });
    }
  }

  // Enforce restrained sticker pacing: 1–3 native stickers when includeStickers is true (never spam every frame)
  if (!config.includeStickers) {
    for (const f of frames) {
      f.stickerSpec = null;
      f.optionalSticker = '';
    }
  } else {
    const maxStickers = config.frameCount === 3 ? 2 : 3;
    const stickerIndices = frames
      .map((f, idx) => (f.stickerSpec ? idx : -1))
      .filter((idx) => idx >= 0);

    if (stickerIndices.length > maxStickers) {
      // Prioritize keeping the payoff/last sticker and earliest engagement sticker, drop extras
      const keepSet = new Set<number>();
      const lastIdx = stickerIndices[stickerIndices.length - 1];
      keepSet.add(lastIdx);
      for (const idx of stickerIndices) {
        if (keepSet.size >= maxStickers) break;
        keepSet.add(idx);
      }
      frames.forEach((f, idx) => {
        if (!keepSet.has(idx)) {
          f.stickerSpec = null;
          f.optionalSticker = '';
        }
      });
    }

    // Ensure payoff CTA alignment if ctaMode explicitly requires a sticker and none is on the last frame
    const lastFrame = frames[frames.length - 1];
    if (lastFrame && config.ctaMode === 'link_sticker' && lastFrame.stickerSpec?.type !== 'link') {
      const label = config.ctaKeywordOrLabel || 'See full details';
      lastFrame.stickerSpec = {
        type: 'link',
        promptText: label,
        placementNote: 'Lower-center thumb zone with arrow cue from on-screen text',
      };
      lastFrame.optionalSticker = formatStickerSpecToLegacyString(lastFrame.stickerSpec);
    } else if (
      lastFrame &&
      config.ctaMode === 'poll_vote' &&
      !frames.some((f) => f.stickerSpec?.type === 'poll')
    ) {
      lastFrame.stickerSpec = {
        type: 'poll',
        promptText: 'Want me to share the breakdown?',
        options: ['Yes, send it', 'Maybe later'],
        placementNote: 'Center-lower third below the main line',
      };
      lastFrame.optionalSticker = formatStickerSpecToLegacyString(lastFrame.stickerSpec);
    }
  }

  const sequenceTitle =
    cleanText(obj.sequenceTitle || obj.title, 120) ||
    `${goalMeta.shortLabel} Story Arc`;

  const vibe =
    cleanText(obj.vibe, 80) ||
    `${goalMeta.shortLabel} · ${STORY_TONE_PACING.find((t) => t.id === config.tone)?.shortLabel || 'Native'}`;

  const postingCadenceNote =
    cleanText(obj.postingCadenceNote, 220) ||
    (config.frameCount >= 7
      ? 'Post Frames 1–3 together to open the loop, then space the remaining frames 2–3 hours apart to re-trigger the Story ring.'
      : 'Post Frames 1–2 back-to-back to establish context, then drop the closing frame 1–2 hours later for fresh taps.');

  return {
    id:
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim().slice(0, 80)
        : `story-studio-${Date.now()}-${index + 1}`,
    sequenceTitle,
    title: sequenceTitle,
    vibe,
    goal: config.goal,
    frameCount: config.frameCount,
    visualMix: config.visualMix,
    tone: config.tone,
    ctaMode: config.ctaMode,
    ...(config.pillarNiche ? { pillarNiche: config.pillarNiche } : {}),
    postingCadenceNote,
    frames,
  };
}

export function buildStoryStudioFilterRulesPrompt(
  config: NormalizedStoryStudioConfig,
  speakingPaceWpm?: number | null
): string {
  const goalMeta =
    STORY_SEQUENCE_GOALS.find((g) => g.id === config.goal) || STORY_SEQUENCE_GOALS[0];
  const mixMeta =
    STORY_VISUAL_MIXES.find((v) => v.id === config.visualMix) || STORY_VISUAL_MIXES[0];
  const toneMeta =
    STORY_TONE_PACING.find((t) => t.id === config.tone) || STORY_TONE_PACING[0];
  const ctaMeta =
    STORY_CTA_MODES.find((c) => c.id === config.ctaMode) || STORY_CTA_MODES[0];

  const wpm = Number.isFinite(Number(speakingPaceWpm)) && Number(speakingPaceWpm) > 0
    ? Math.round(Number(speakingPaceWpm))
    : 145;
  const maxWordsPer12s = Math.max(18, Math.min(42, Math.round((wpm / 60) * 12)));

  const visualMixRule =
    config.visualMix === 'static_photo'
      ? 'EVERY frame MUST have visualType = "static_photo" and spokenScript = null (pure still photos + clean typography, zero spoken dialogue).'
      : config.visualMix === 'talking_head'
        ? `EVERY frame MUST have visualType = "talking_head" with concise conversational spokenScript (~${maxWordsPer12s} words max, 10–15s at ${wpm} WPM).`
        : config.visualMix === 'broll_text'
          ? 'EVERY frame MUST have visualType = "broll_text" (mute-friendly motion clip + punchy overlay text) and spokenScript = null.'
          : `Auto-alternate visualType across frames ("talking_head", "broll_text", "static_photo") so back-to-back frames feel varied and hold tap-through retention. Emit spokenScript (~${maxWordsPer12s} words max) ONLY when visualType === "talking_head"; set spokenScript = null on "static_photo" and "broll_text".`;

  const stickerRule = !config.includeStickers
    ? 'Stickers disabled by user: set stickerSpec = null on EVERY frame.'
    : `Use 1 to ${config.frameCount === 3 ? 2 : 3} native IG stickers TOTAL across the sequence (NEVER spam a sticker on every frame). Allowed stickerSpec.type values ONLY: ${NATIVE_IG_STICKERS.join(', ')}. For "poll" or "quiz", provide 2–4 short options. Match ctaMode on the payoff frame (${
        config.ctaMode === 'link_sticker'
          ? `use "link" sticker${config.ctaKeywordOrLabel ? ` labeled "${config.ctaKeywordOrLabel}"` : ''}`
          : config.ctaMode === 'poll_vote'
            ? 'use a "poll" hand-raiser sticker'
            : config.ctaMode === 'dm_keyword'
              ? `invite DM keyword${config.ctaKeywordOrLabel ? ` "${config.ctaKeywordOrLabel}"` : ''}`
              : config.ctaMode === 'no_hard_cta'
                ? 'keep engagement purely nurture/conversational with zero sales CTA'
                : 'invite natural Story replies'
      })${config.goal === 'launch_countdown' ? '; include a "countdown" sticker mid-arc.' : '.'}`;

  return [
    'STORY STUDIO SPECIFICATION (STRICT):',
    `- Sequence Goal: ${goalMeta.label} (${goalMeta.arcHint || goalMeta.description})`,
    `- Exact Frame Count: EXACTLY ${config.frameCount} sequential frames (frameNumber 1..${config.frameCount}).`,
    `- Visual Mix (${mixMeta.label}): ${visualMixRule}`,
    `- Tone & Pacing: ${toneMeta.label} — ${toneMeta.description}.`,
    `- CTA Mode: ${ctaMeta.label}${config.ctaKeywordOrLabel ? ` — Keyword/Label: "${config.ctaKeywordOrLabel}"` : ''}.`,
    ...(config.pillarNiche ? [`- Active Niche Pillar Focus: "${config.pillarNiche}" — anchor angles, examples, and vocabulary in this pillar.`] : []),
    `- Interactive Sticker Choreography: ${stickerRule}`,
    '- On-Screen Text Hygiene: max 1–2 punchy, high-contrast scannable lines per frame (native IG Story feel, NEVER walls of text).',
    '- Visual Direction Grounding: strictly bounded by Creator DNA gear/setup — NEVER invent unowned cinema cameras, drones, or studio lights.',
  ].join('\n');
}
