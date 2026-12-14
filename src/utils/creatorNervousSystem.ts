import type { AiBoard, AiBoardEdge, AiBoardGroup, AiBoardNode, BrandProfile } from '../types/aiBoard';
import type { CreatorPersonalization } from '../types/creatorPersonalization';
import type { CreatorProfile } from './onboardingUtils';
import type { InstagramDailyPulseState } from './instagramPulseUtils';
import { sanitizeCreatorPositioning } from './brandDnaUtils.ts';
import { normalizeHandle } from './handleUtils.ts';

export type ReferenceVideoFormat =
  | 'talking_head'
  | 'silent_text_overlay'
  | 'split_screen_dual_scene'
  | 'cinematic_pov_broll'
  | 'tutorial_screen_demo'
  | 'skit_dialogue';

export const ALL_REFERENCE_VIDEO_FORMATS: ReferenceVideoFormat[] = [
  'talking_head',
  'silent_text_overlay',
  'split_screen_dual_scene',
  'cinematic_pov_broll',
  'tutorial_screen_demo',
  'skit_dialogue',
];

export const REFERENCE_FORMAT_DEFAULT_LABELS: Record<ReferenceVideoFormat, string> = {
  talking_head: 'Talking Head',
  silent_text_overlay: 'Silent Text-Overlay B-Roll',
  split_screen_dual_scene: 'Side-by-Side Dual Scene',
  cinematic_pov_broll: 'Cinematic POV / Visual Story',
  tutorial_screen_demo: 'Tutorial / Screen Demo',
  skit_dialogue: 'Skit / Multi-Character Dialogue',
};

export interface InspirationHookBreakdown {
  visualHook: string;
  textOrSpokenHook: string;
  whyItStopsScroll: string;
}

export interface InspirationAnalysisResult {
  detectedFormat: ReferenceVideoFormat;
  formatLabel: string;
  hasSpokenDialogue: boolean;
  whyItWorked: string[];
  hookBreakdown: InspirationHookBreakdown;
  visualAndSceneStructure: string[];
  ctaAndPayoff: string;
  dnaConnectionAngle: string;
  interviewPrompt: string;
}

export type MissingBusinessField =
  | 'businessSummary'
  | 'offer'
  | 'niche'
  | 'targetAudience'
  | 'voiceAndTone';

export interface CreatorNervousSystemContext {
  brandName: string;
  creatorHandle: string;
  businessSummary: string;
  offer: string;
  niche: string;
  targetAudience: string;
  voiceAndTone: string;
  contentPillars: string[];
  channelPulseHighlights: string[];
  missingBusinessFields: MissingBusinessField[];
  personalHelperName?: string;
  contentOutputLanguage?: string;
  tabooWords?: string[];
  savedCtas?: string[];
  gearSummary?: string;
  cameraBody?: string;
  primaryLens?: string;
  microphone?: string;
  lightingStyle?: string;
  editingSoftware?: string;
  defaultAudioFormat?: 'wav' | 'm4a';
  speakingPaceWpm?: number;
  primaryFormat?: string;
  defaultRuntimeSec?: number;
  weeklyPostingGoal?: number;
  preferredFilmingDays?: string[];
  defaultPostingTime?: string;
  coachingStyle?: string;
  activePlatforms?: string[];
}

export interface InspirationReelInput {
  id: string;
  shortcode?: string;
  title?: string;
  caption?: string;
  transcript?: string;
  creatorHandle?: string;
  views?: number;
  likes?: number;
  outlierScore?: number;
  thumbnailUrl?: string;
  remoteThumbnailUrl?: string;
  videoUrl?: string;
  url?: string;
  beatSheet?: string;
}

export const CUSTOM_NOTES_MARKER = '--- My Custom Notes ---';

const GENERIC_PLACEHOLDER_PATTERNS = [
  /^not set$/i,
  /^tbd$/i,
  /^none$/i,
  /^n\/a$/i,
  /^creator\s*&?\s*content\s*growth$/i,
  /^general\s*creator$/i,
];

function cleanField(value: unknown, maxLen = 400): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.replace(/\s+/g, ' ').trim();
  if (!trimmed) return '';
  if (GENERIC_PLACEHOLDER_PATTERNS.some((rx) => rx.test(trimmed))) return '';
  return trimmed.slice(0, maxLen);
}

function cleanStringList(values: unknown, maxItems = 6, maxItemLen = 120): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of values) {
    const clean = cleanField(item, maxItemLen);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

/**
 * Extracts a single structured Creator Nervous System snapshot from Creator DNA,
 * active Brand Profile, and optional Channel Pulse state.
 */
export function buildCreatorNervousSystemContext(
  profile?: CreatorProfile | null,
  brand?: BrandProfile | null,
  channelPulse?: InstagramDailyPulseState | null,
  personalHelperName?: string | null,
  personalization?: CreatorPersonalization | null
): CreatorNervousSystemContext {
  const bi = profile?.brandIdentity || profile?.aiContext?.brandIdentity || null;
  const aiCtx = profile?.aiContext || null;
  const voiceStyle = profile?.brandVoiceStyle || null;

  const brandName =
    cleanField(bi?.brandName, 80) ||
    cleanField(brand?.name, 80) ||
    cleanField(profile?.instagramHandle?.replace(/^@/, ''), 80) ||
    'Creator Studio';

  const pulseSnap = channelPulse?.latestSnapshot || null;
  const cleanHandleCandidate = (val: unknown): string => {
    const cleaned = cleanField(val, 60);
    if (!cleaned) return '';
    return cleaned.replace(/^@+/, '').toLowerCase() === 'creator' ? '' : cleaned;
  };
  const rawHandle =
    cleanHandleCandidate(profile?.instagramHandle) ||
    cleanHandleCandidate(aiCtx?.creatorHandle) ||
    cleanHandleCandidate(brand?.handle) ||
    cleanHandleCandidate(pulseSnap?.username);
  const creatorHandle = normalizeHandle(rawHandle);

  const niche =
    cleanField(profile?.niche, 180) ||
    cleanField(aiCtx?.nicheLabel, 180) ||
    cleanField(profile?.radarProfile?.nicheLabel, 180) ||
    cleanField(brand?.niche, 180) ||
    '';

  const rawBusinessSummary =
    cleanField(bi?.positioning, 360) ||
    cleanField(aiCtx?.positioningStatement, 360) ||
    cleanField(brand?.businessSummary, 360) ||
    cleanField(brand?.brandSummary, 360) ||
    '';
  const businessSummary = sanitizeCreatorPositioning(rawBusinessSummary, {
    handle: creatorHandle,
    brandName,
    maxLen: 360,
  });

  const offer =
    cleanField(bi?.coreOffers, 280) ||
    cleanField(voiceStyle?.coreOffer, 280) ||
    cleanField(brand?.coreOffer, 280) ||
    '';

  const targetAudience =
    cleanField(bi?.targetAudience, 260) ||
    cleanField(voiceStyle?.targetAudience, 260) ||
    cleanField(brand?.targetAudience, 260) ||
    '';

  const voiceParts = [
    cleanField(bi?.toneOfVoice, 240),
    cleanField(aiCtx?.voiceDnaSummary, 240),
    cleanField(voiceStyle?.speakingCadence, 180),
    cleanStringList(voiceStyle?.toneAttributes, 4, 48).join(', '),
    cleanField(brand?.voiceSummary, 220),
    cleanField(brand?.speakingStyle, 180),
  ].filter(Boolean);
  const voiceAndTone = Array.from(new Set(voiceParts)).slice(0, 2).join(' · ').slice(0, 320);

  const contentPillars = cleanStringList(
    [
      ...(Array.isArray(profile?.niches) ? profile.niches : []),
      ...(Array.isArray(profile?.customNiches) ? profile.customNiches : []),
      ...(Array.isArray(brand?.contentPillars) ? brand.contentPillars : []),
      ...(Array.isArray(profile?.viralVideoInsights?.winningTopics)
        ? profile.viralVideoInsights.winningTopics
        : []),
    ],
    6,
    80
  );

  const includePulseWinners = personalization?.aiWorkspace?.autoReferencePulseWinners !== false;
  const channelPulseHighlights: string[] = [];
  if (includePulseWinners) {
    if (pulseSnap?.followersCount) {
      channelPulseHighlights.push(
        `@${pulseSnap.username || creatorHandle.replace(/^@/, '')}: ${pulseSnap.followersCount.toLocaleString()} followers`
      );
    }
    const topPosts = Array.isArray(pulseSnap?.recentPosts) ? pulseSnap.recentPosts.slice(0, 3) : [];
    for (const post of topPosts) {
      const caption = cleanField(post.customTitle || post.aiTopicTitle || post.title || post.caption, 90);
      const views = post.viewCount ?? 0;
      if (caption || views > 0) {
        channelPulseHighlights.push(
          `Top post (${views > 0 ? `${views.toLocaleString()} views` : 'recent'}): ${caption || 'Reel'}`
        );
      }
    }
  }

  const missingBusinessFields: MissingBusinessField[] = [];
  if (!businessSummary) missingBusinessFields.push('businessSummary');
  if (!offer) missingBusinessFields.push('offer');
  if (!niche) missingBusinessFields.push('niche');
  if (!targetAudience) missingBusinessFields.push('targetAudience');
  if (!voiceAndTone) missingBusinessFields.push('voiceAndTone');

  const resolvedHelperName = cleanField(
    personalHelperName ?? profile?.personalHelperName,
    24
  );

  const p = personalization;
  const contentOutputLanguage = cleanField(p?.identityVoice?.contentOutputLanguage, 48);
  const tabooWords = p?.identityVoice?.tabooWords
    ? cleanStringList(p.identityVoice.tabooWords, 20, 48)
    : [];
  const savedCtas = p?.identityVoice?.savedCtas
    ? cleanStringList(
        p.identityVoice.savedCtas.map((c) => `${c.label ? `${c.label}: ` : ''}${c.text}`),
        6,
        140
      )
    : [];
  const cameraBody = cleanField(p?.gearFormat?.cameraBody, 80);
  const primaryLens = cleanField(p?.gearFormat?.primaryLens, 80);
  const microphone = cleanField(p?.gearFormat?.microphone, 80);
  const lightingStyle = cleanField(p?.gearFormat?.lightingStyle, 100);
  const gearSummary = [cameraBody, primaryLens, microphone, lightingStyle]
    .filter(Boolean)
    .join(' · ');
  const editingSoftware = cleanField(p?.gearFormat?.editingSoftware, 48);
  const defaultAudioFormat = p?.gearFormat?.defaultAudioFormat;
  const speakingPaceWpm =
    typeof p?.gearFormat?.speakingPaceWpm === 'number' && p.gearFormat.speakingPaceWpm > 0
      ? p.gearFormat.speakingPaceWpm
      : undefined;
  const primaryFormat = cleanField(p?.gearFormat?.primaryFormat, 48);
  const defaultRuntimeSec =
    typeof p?.gearFormat?.defaultRuntimeSec === 'number' && p.gearFormat.defaultRuntimeSec > 0
      ? p.gearFormat.defaultRuntimeSec
      : undefined;
  const weeklyPostingGoal =
    typeof p?.channelsRhythm?.weeklyPostingGoal === 'number' &&
    p.channelsRhythm.weeklyPostingGoal > 0
      ? p.channelsRhythm.weeklyPostingGoal
      : undefined;
  const preferredFilmingDays = Array.isArray(p?.channelsRhythm?.preferredFilmingDays)
    ? cleanStringList(p.channelsRhythm.preferredFilmingDays, 7, 16)
    : [];
  const defaultPostingTime = cleanField(p?.channelsRhythm?.defaultPostingTime, 24);
  const coachingStyle = cleanField(p?.aiWorkspace?.coachingStyle, 48);
  const activePlatforms = p?.channelsRhythm?.activePlatforms?.slice(0, 5) || [];

  return {
    brandName,
    creatorHandle,
    businessSummary,
    offer,
    niche,
    targetAudience,
    voiceAndTone,
    contentPillars,
    channelPulseHighlights: channelPulseHighlights.slice(0, 4),
    missingBusinessFields,
    ...(resolvedHelperName ? { personalHelperName: resolvedHelperName } : {}),
    ...(contentOutputLanguage ? { contentOutputLanguage } : {}),
    ...(tabooWords.length > 0 ? { tabooWords } : {}),
    ...(savedCtas.length > 0 ? { savedCtas } : {}),
    ...(gearSummary ? { gearSummary } : {}),
    ...(cameraBody ? { cameraBody } : {}),
    ...(primaryLens ? { primaryLens } : {}),
    ...(microphone ? { microphone } : {}),
    ...(lightingStyle ? { lightingStyle } : {}),
    ...(editingSoftware ? { editingSoftware } : {}),
    ...(defaultAudioFormat ? { defaultAudioFormat } : {}),
    ...(speakingPaceWpm ? { speakingPaceWpm } : {}),
    ...(primaryFormat ? { primaryFormat } : {}),
    ...(defaultRuntimeSec ? { defaultRuntimeSec } : {}),
    ...(weeklyPostingGoal ? { weeklyPostingGoal } : {}),
    ...(preferredFilmingDays.length > 0 ? { preferredFilmingDays } : {}),
    ...(defaultPostingTime ? { defaultPostingTime } : {}),
    ...(coachingStyle ? { coachingStyle } : {}),
    ...(activePlatforms.length > 0 ? { activePlatforms } : {}),
  };
}

/**
 * Extracts user-written custom notes from an existing Step 2 card so re-syncing
 * from Creator DNA never overwrites manual additions.
 */
export function extractCustomNotesFromBusinessCard(existingContent?: string): string {
  if (!existingContent || typeof existingContent !== 'string') return '';
  const idx = existingContent.indexOf(CUSTOM_NOTES_MARKER);
  if (idx >= 0) {
    return existingContent.slice(idx + CUSTOM_NOTES_MARKER.length).trim();
  }
  // If the card wasn't previously generated by our nervous system formatter,
  // check if it has custom non-default prose worth preserving.
  const trimmed = existingContent.trim();
  if (!trimmed) return '';
  const looksAutoGenerated =
    trimmed.startsWith('Synced from Creator DNA') ||
    trimmed.includes('**Business / What I Do:**') ||
    trimmed.includes('**Core Offer / CTA:**') ||
    /^[^\n]+ — [^\n]+(\n\nAudience:|\n\nCore Offer:|$)/.test(trimmed);
  return looksAutoGenerated ? '' : trimmed;
}

/**
 * Formats the Step 2 · My Business & Creator DNA card content cleanly while
 * preserving any manual notes appended by the user.
 */
export function formatBusinessDnaCardContent(
  ctx: CreatorNervousSystemContext,
  existingCardContent?: string
): string {
  const header = `Synced from Creator DNA${ctx.creatorHandle ? ` · ${ctx.creatorHandle}` : ''}`;
  const lines: string[] = [
    header,
    '',
    `**Business / What I Do:** ${ctx.businessSummary || 'Not set yet — share what you do in chat to auto-fill.'}`,
    `**Core Offer / CTA:** ${ctx.offer || 'Not set yet — tell the AI Agent your main offer or goal.'}`,
    `**Niche:** ${ctx.niche || 'Not set yet'}`,
    `**Target Audience:** ${ctx.targetAudience || 'Not set yet'}`,
    `**Voice & Tone:** ${ctx.voiceAndTone || 'Natural, direct creator voice'}`,
  ];

  if (ctx.contentPillars.length > 0) {
    lines.push(`**Content Pillars:** ${ctx.contentPillars.join(' · ')}`);
  }

  if (ctx.channelPulseHighlights.length > 0) {
    lines.push('', '**Channel Pulse Signals:**', ...ctx.channelPulseHighlights.map((h) => `- ${h}`));
  }

  const preservedNotes = extractCustomNotesFromBusinessCard(existingCardContent);
  if (preservedNotes) {
    lines.push('', CUSTOM_NOTES_MARKER, preservedNotes);
  }

  return lines.join('\n');
}

/**
 * Formats the concise Creator Nervous System prompt block injected into AI Agent chats.
 */
export function formatNervousSystemPrompt(ctx: CreatorNervousSystemContext): string {
  const lines = [
    'CREATOR NERVOUS SYSTEM (ALWAYS-ON CREATOR DNA & BUSINESS CONTEXT):',
    `- Brand / Creator: ${ctx.brandName}${ctx.creatorHandle ? ` (${ctx.creatorHandle})` : ''}`,
    `- Niche: ${ctx.niche || 'Not specified yet'}`,
    `- Business / What They Do: ${ctx.businessSummary || 'Not specified yet'}`,
    `- Core Offer / CTA: ${ctx.offer || 'Not specified yet'}`,
    `- Target Audience: ${ctx.targetAudience || 'Not specified yet'}`,
    `- Voice & Tone DNA: ${ctx.voiceAndTone || 'Direct, natural, authentic creator voice'}`,
  ];

  if (ctx.personalHelperName) {
    lines.push(
      `- Personal AI Helper Name (how the user named you): ${ctx.personalHelperName}`
    );
  }
  if (ctx.contentOutputLanguage) {
    lines.push(`- Content Output Language: Write generated scripts, hooks, and captions in ${ctx.contentOutputLanguage}.`);
  }
  if (ctx.tabooWords && ctx.tabooWords.length > 0) {
    lines.push(`- Taboo Words / Never Say: ${ctx.tabooWords.join(', ')}`);
  }
  if (ctx.savedCtas && ctx.savedCtas.length > 0) {
    lines.push(`- Saved Creator CTAs (reuse verbatim when appropriate): ${ctx.savedCtas.join(' | ')}`);
  }
  if (ctx.cameraBody || ctx.primaryLens || ctx.microphone || ctx.lightingStyle || ctx.gearSummary) {
    const gearDetails = [
      ctx.cameraBody ? `Camera: ${ctx.cameraBody}` : '',
      ctx.primaryLens ? `Lens: ${ctx.primaryLens}` : '',
      ctx.microphone ? `Mic: ${ctx.microphone}` : '',
      ctx.lightingStyle ? `Lighting: ${ctx.lightingStyle}` : '',
    ].filter(Boolean);
    lines.push(
      `- Creator Camera / Audio / Lighting Kit: ${gearDetails.length > 0 ? gearDetails.join(' | ') : ctx.gearSummary}`
    );
  }
  if (ctx.editingSoftware) {
    lines.push(`- Primary Video Editor: ${ctx.editingSoftware}`);
  }
  if (ctx.defaultAudioFormat) {
    lines.push(
      `- Preferred Audio Download Format: .${ctx.defaultAudioFormat.toUpperCase()}${ctx.defaultAudioFormat === 'wav' ? ' (NLE uncompressed)' : ''}`
    );
  }
  if (ctx.speakingPaceWpm || ctx.defaultRuntimeSec || ctx.primaryFormat) {
    const pacingParts = [
      ctx.primaryFormat ? `Primary Format: ${ctx.primaryFormat}` : '',
      ctx.defaultRuntimeSec ? `Default Runtime: ${ctx.defaultRuntimeSec}s` : '',
      ctx.speakingPaceWpm ? `Speaking Pace: ${ctx.speakingPaceWpm} WPM` : '',
    ].filter(Boolean);
    if (pacingParts.length > 0) {
      lines.push(`- Script & Pacing Defaults: ${pacingParts.join(' · ')}`);
    }
  }
  if (ctx.weeklyPostingGoal) {
    lines.push(`- Publishing Cadence / Weekly Posting Goal (NOT filming days): ${ctx.weeklyPostingGoal} posts/week`);
  }
  if (ctx.preferredFilmingDays && ctx.preferredFilmingDays.length > 0) {
    lines.push(`- Preferred Filming Days (Channels & Rhythm): ${ctx.preferredFilmingDays.join(', ')}`);
  }
  if (ctx.defaultPostingTime) {
    lines.push(`- Default Posting Time: ${ctx.defaultPostingTime}`);
  }
  if (ctx.activePlatforms && ctx.activePlatforms.length > 0) {
    lines.push(`- Active Publishing Platforms: ${ctx.activePlatforms.join(', ')}`);
  }
  if (ctx.coachingStyle) {
    lines.push(`- Coaching Style Preference: ${ctx.coachingStyle}`);
  }
  if (ctx.contentPillars.length > 0) {
    lines.push(`- Content Pillars: ${ctx.contentPillars.join(' | ')}`);
  }
  if (ctx.channelPulseHighlights.length > 0) {
    lines.push(`- Channel Pulse: ${ctx.channelPulseHighlights.join(' | ')}`);
  }
  if (ctx.missingBusinessFields.length > 0) {
    lines.push(
      `- Missing DNA Fields (ask gently only if relevant to tailoring this Reel): ${ctx.missingBusinessFields.join(', ')}`
    );
  }
  return lines.join('\n');
}

/**
 * Formats strict format-fidelity instructions so the AI Agent adapts natively
 * to the detected reference format instead of defaulting to a talking-head monologue.
 */
export function buildFormatFidelitySystemPrompt(
  analysis: Pick<
    InspirationAnalysisResult,
    'detectedFormat' | 'formatLabel' | 'hasSpokenDialogue' | 'visualAndSceneStructure'
  >
): string {
  const sceneLines =
    Array.isArray(analysis.visualAndSceneStructure) && analysis.visualAndSceneStructure.length > 0
      ? `\nREFERENCE SCENE STRUCTURE TO MIRROR:\n${analysis.visualAndSceneStructure.map((s, i) => `${i + 1}. ${s}`).join('\n')}`
      : '';

  const header = `STRICT REFERENCE FORMAT FIDELITY (DETECTED FORMAT: ${analysis.formatLabel.toUpperCase()} · ${analysis.detectedFormat} · SPOKEN DIALOGUE: ${analysis.hasSpokenDialogue ? 'YES' : 'NO'}):`;

  if (analysis.detectedFormat === 'split_screen_dual_scene') {
    return `${header}
- This reference uses a SIDE-BY-SIDE / DUAL-VERSION SPLIT-SCREEN structure.
- NEVER collapse this into a plain single-frame talking-head monologue.
- ALWAYS structure your filming & editing plan with explicit parallel columns/beats:
  * **Left Screen (Version A / Scene 1):** Exact action, framing, and vibe.
  * **Right Screen (Version B / Scene 2):** Contrasting or parallel action, framing, and vibe.
  * **Synchronized On-Screen Text / Hook:** Exact text overlay anchoring the contrast.
  * **Split-Screen Editing & Audio Cue:** Cut rhythm, transition timing, and sound sync.${
    analysis.hasSpokenDialogue
      ? '\n  * **Spoken / Dialogue Line:** Include natural spoken lines only where the format uses voice.'
      : '\n  * **NO Talking-Head Monologue:** Keep this visual + text-driven with zero invented spoken monologue unless the user explicitly asks to add voiceover.'
  }${sceneLines}`;
  }

  if (
    analysis.detectedFormat === 'silent_text_overlay' ||
    (!analysis.hasSpokenDialogue &&
      analysis.detectedFormat !== 'cinematic_pov_broll' &&
      analysis.detectedFormat !== 'tutorial_screen_demo')
  ) {
    return `${header}
- This reference is a SILENT TEXT-OVERLAY B-ROLL video (NO spoken dialogue / NO talking head).
- CRITICAL: NEVER write a spoken talking-head monologue or voiceover script unless the user explicitly asks to convert it to spoken.
- ALWAYS deliver a beat-by-beat production sheet using:
  * **Beat & Timecode (e.g., 0:00–0:03)**
  * **On-Screen Text Overlay:** Punchy, readable hook/caption text timed to the shot.
  * **Visual Shot / B-Roll Action:** Exact camera framing, movement, and what happens visually.
  * **Audio / Pacing Cue:** Beat drop, sound transition, or cut speed.${sceneLines}`;
  }

  if (analysis.detectedFormat === 'cinematic_pov_broll') {
    return `${header}
- This reference is a CINEMATIC POV / VISUAL STORYTELLING Reel.
- Deliver a scene-by-scene shot plan with:
  * **Scene & Timecode**
  * **Camera Framing & Lighting Cue**
  * **POV Action / Visual Story Beat**
  * **Emotional On-Screen Text Hook** (concise, high-contrast)${
    analysis.hasSpokenDialogue
      ? '\n  * **Voiceover / Whisper Line:** Brief atmospheric voiceover matching the creator DNA.'
      : '\n  * **Sound Beat Sync:** Music swell / SFX / cut timing (no forced talking-head monologue).'
  }${sceneLines}`;
  }

  if (analysis.detectedFormat === 'tutorial_screen_demo') {
    return `${header}
- This reference is a TUTORIAL / SCREEN DEMO / STEP-BY-STEP WALKTHROUGH.
- Deliver clear numbered steps pairing:
  * **Step & Timecode**
  * **What Shows on Screen / Demo Action**
  * **On-Screen Callout Text**
  * **${analysis.hasSpokenDialogue ? 'Concise Spoken / Voiceover Explanation (in Creator DNA voice)' : 'Visual Arrow / Zoom / Pacing Cue (no forced monologue)'}**
  * **Clear Payoff & CTA** tied to the user's offer.${sceneLines}`;
  }

  if (analysis.detectedFormat === 'skit_dialogue') {
    return `${header}
- This reference is a SKIT / MULTI-CHARACTER DIALOGUE video.
- Deliver crisp character beats with:
  * **Character A vs. Character B Lines** (natural, speakable, zero clichés)
  * **Framing / Angle / Wardrobe Switch Cues**
  * **On-Screen Context Label & Comedic/Relatable Payoff** tied to the user's niche.${sceneLines}`;
  }

  return `${header}
- This reference is a TALKING HEAD video.
- Deliver:
  * **3 Scroll-Stopping 0–3s Hook Variations** (visual + spoken)
  * **Verbatim Spoken Script** written strictly in the user's Creator DNA voice (short, natural, speakable sentences)
  * **Visual / B-Roll / Text Cutaway Cues** per beat
  * **Natural Payoff & CTA** tied to the user's offer.${sceneLines}`;
}

export function formatInspirationCardContent(
  reel: InspirationReelInput,
  analysis?: InspirationAnalysisResult | null,
  status: 'analyzing' | 'ready' | 'error' = 'ready'
): string {
  const handle = reel.creatorHandle
    ? reel.creatorHandle.startsWith('@')
      ? reel.creatorHandle
      : `@${reel.creatorHandle}`
    : 'Reference creator';
  const metricParts = [
    typeof reel.views === 'number' && reel.views > 0
      ? `${reel.views.toLocaleString()} views`
      : '',
    typeof reel.likes === 'number' && reel.likes > 0
      ? `${reel.likes.toLocaleString()} likes`
      : '',
    typeof reel.outlierScore === 'number' && reel.outlierScore > 0
      ? `${reel.outlierScore.toFixed(1)}x outlier`
      : '',
  ].filter(Boolean);

  if (status === 'analyzing') {
    return [
      `Creator: ${handle}${metricParts.length ? ` · ${metricParts.join(' · ')}` : ''}`,
      'Status: Analyzing reference format, hooks, and scene structure...',
      reel.caption ? `\nCaption:\n${reel.caption.slice(0, 420)}` : '',
      reel.transcript ? `\nTranscript Preview:\n${reel.transcript.slice(0, 420)}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  if (status === 'error' || !analysis) {
    return [
      `Creator: ${handle}${metricParts.length ? ` · ${metricParts.join(' · ')}` : ''}`,
      'Status: Raw reference wired (AI format analysis paused — click Retry Analysis anytime).',
      reel.caption ? `\nCaption:\n${reel.caption.slice(0, 600)}` : '',
      reel.transcript ? `\nTranscript:\n${reel.transcript.slice(0, 900)}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  return [
    `**Format:** ${analysis.formatLabel} (${analysis.hasSpokenDialogue ? 'Spoken' : 'Visual / Text-Driven — No Spoken Monologue'})`,
    `Creator: ${handle}${metricParts.length ? ` · ${metricParts.join(' · ')}` : ''}`,
    '',
    '**Why It Worked:**',
    ...analysis.whyItWorked.map((item) => `- ${item}`),
    '',
    '**Hook Mechanics (0–3s):**',
    `- Visual Hook: ${analysis.hookBreakdown.visualHook}`,
    `- Text / Spoken Hook: ${analysis.hookBreakdown.textOrSpokenHook}`,
    `- Why It Stops Scroll: ${analysis.hookBreakdown.whyItStopsScroll}`,
    '',
    '**Visual & Scene Structure:**',
    ...analysis.visualAndSceneStructure.map((step, i) => `${i + 1}. ${step}`),
    '',
    `**CTA & Payoff:** ${analysis.ctaAndPayoff}`,
    `**Creator DNA Angle:** ${analysis.dnaConnectionAngle}`,
  ].join('\n');
}

/**
 * Normalizes and validates an AI response for inspiration analysis with safe fallbacks.
 */
export function sanitizeInspirationAnalysisResult(
  raw: unknown,
  reel: InspirationReelInput,
  ctx: CreatorNervousSystemContext
): InspirationAnalysisResult {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawFormat = typeof obj.detectedFormat === 'string' ? obj.detectedFormat.trim() : '';
  const hasTranscript = Boolean(reel.transcript && reel.transcript.trim().length > 24);
  const combinedHint = `${reel.title || ''} ${reel.caption || ''} ${reel.beatSheet || ''}`.toLowerCase();

  let fallbackFormat: ReferenceVideoFormat = hasTranscript ? 'talking_head' : 'silent_text_overlay';
  if (/split[\s-]?screen|side[\s-]?by[\s-]?side|left.*right|vs\.?\s|expectation\s*vs/i.test(combinedHint)) {
    fallbackFormat = 'split_screen_dual_scene';
  } else if (/pov|cinematic|aesthetic|day in the life/i.test(combinedHint) && !hasTranscript) {
    fallbackFormat = 'cinematic_pov_broll';
  } else if (/tutorial|how to|step[\s-]?by[\s-]?step|walkthrough|demo/i.test(combinedHint)) {
    fallbackFormat = 'tutorial_screen_demo';
  }

  const detectedFormat: ReferenceVideoFormat = ALL_REFERENCE_VIDEO_FORMATS.includes(
    rawFormat as ReferenceVideoFormat
  )
    ? (rawFormat as ReferenceVideoFormat)
    : fallbackFormat;

  const formatLabel =
    cleanField(obj.formatLabel, 64) || REFERENCE_FORMAT_DEFAULT_LABELS[detectedFormat];

  const hasSpokenDialogue =
    typeof obj.hasSpokenDialogue === 'boolean'
      ? obj.hasSpokenDialogue
      : detectedFormat === 'talking_head' || detectedFormat === 'skit_dialogue'
        ? true
        : detectedFormat === 'silent_text_overlay'
          ? false
          : hasTranscript;

  const whyItWorked = cleanStringList(obj.whyItWorked, 4, 200);
  const safeWhyItWorked =
    whyItWorked.length > 0
      ? whyItWorked
      : [
          `Immediate pattern interrupt matched to the ${formatLabel} format in the first 2 seconds.`,
          'Clear visual progression that keeps curiosity open until the payoff.',
          'High-clarity takeaway viewers want to save or share.',
        ];

  const rawHook =
    obj.hookBreakdown && typeof obj.hookBreakdown === 'object'
      ? (obj.hookBreakdown as Record<string, unknown>)
      : {};
  const hookBreakdown: InspirationHookBreakdown = {
    visualHook:
      cleanField(rawHook.visualHook, 220) ||
      'Strong opening visual frame establishing the core tension immediately.',
    textOrSpokenHook:
      cleanField(rawHook.textOrSpokenHook, 220) ||
      cleanField(reel.title || reel.caption, 140) ||
      'Direct opening curiosity hook.',
    whyItStopsScroll:
      cleanField(rawHook.whyItStopsScroll, 220) ||
      'Creates an instant open loop that rewards watching past the first 3 seconds.',
  };

  const visualAndSceneStructure = cleanStringList(obj.visualAndSceneStructure, 6, 220);
  const safeVisualStructure =
    visualAndSceneStructure.length > 0
      ? visualAndSceneStructure
      : detectedFormat === 'split_screen_dual_scene'
        ? [
            'Left Screen (Version A): Shows the common mistake or "before" approach.',
            'Right Screen (Version B): Shows the upgraded technique side-by-side in real time.',
            'Synchronized center/top text overlay highlights the exact difference.',
          ]
        : detectedFormat === 'silent_text_overlay'
          ? [
              '0:00–0:03: Hook text overlay over kinetic B-roll action (no spoken dialogue).',
              '0:03–0:10: Fast visual cuts synced to the audio beat delivering the core insight.',
              '0:10–0:15: Payoff shot + punchy closing text CTA.',
            ]
          : [
              '0:00–0:03: Visual + opening hook establishes stakes immediately.',
              '0:03–0:18: Tight middle proof/story beats with zero filler.',
              '0:18+: Crisp payoff and natural closing CTA.',
            ];

  const ctaAndPayoff =
    cleanField(obj.ctaAndPayoff, 240) ||
    'Resolves the opening loop cleanly and directs viewers toward a low-friction next step.';

  const dnaConnectionAngle =
    cleanField(obj.dnaConnectionAngle, 260) ||
    (ctx.businessSummary || ctx.niche
      ? `Mirror this exact ${formatLabel} structure for ${ctx.brandName} (${ctx.niche || ctx.businessSummary}) so it speaks straight to ${ctx.targetAudience || 'your ideal audience'}.`
      : `Adapt this exact ${formatLabel} structure around your core expertise and offer.`);

  const missingPromptBit =
    ctx.missingBusinessFields.length > 0
      ? `\n\n*(Quick note: your Creator DNA is still missing your **${ctx.missingBusinessFields
          .slice(0, 2)
          .map((f) =>
            f === 'businessSummary'
              ? 'business summary'
              : f === 'targetAudience'
                ? 'target audience'
                : f === 'voiceAndTone'
                  ? 'voice & tone'
                  : f
          )
          .join(' & ')}** — mention it in your reply if you want me to tailor this even tighter and save it to your DNA!)*`
      : '';

  const fallbackInterviewPrompt = [
    `I just broke down **${reel.title || `@${reel.creatorHandle || 'creator'}'s Reel`}** and wired it into **Step 1 · Inspiration** alongside your **Creator DNA** in Step 2.`,
    '',
    `### Detected Format: ${formatLabel}`,
    ...safeWhyItWorked.slice(0, 3).map((w) => `* ${w}`),
    '',
    `### How this fits ${ctx.brandName}`,
    `* ${dnaConnectionAngle}`,
    '',
    `Drop your raw, messy thoughts below — don't worry about wording or structure. What story, example, or angle from your world do you want to plug into this **${formatLabel}** format?${missingPromptBit}`,
  ].join('\n');

  const interviewPrompt = cleanField(obj.interviewPrompt, 1800)
    ? String(obj.interviewPrompt).trim().slice(0, 1800)
    : fallbackInterviewPrompt;

  return {
    detectedFormat,
    formatLabel,
    hasSpokenDialogue,
    whyItWorked: safeWhyItWorked,
    hookBreakdown,
    visualAndSceneStructure: safeVisualStructure,
    ctaAndPayoff,
    dnaConnectionAngle,
    interviewPrompt,
  };
}

function findInspirationGroup(groups: AiBoardGroup[]): AiBoardGroup | undefined {
  return (
    groups.find((g) => /step\s*1|inspir/i.test(g.title)) ||
    groups[0]
  );
}

function findBusinessDnaGroup(groups: AiBoardGroup[]): AiBoardGroup | undefined {
  return groups.find((g) =>
    /step\s*2|my\s*business|creator\s*dna|what\s*i\s*do|brand\s*dna/i.test(g.title)
  );
}

function ensureGroupWiredToPrimaryChat(
  edges: AiBoardEdge[],
  group: AiBoardGroup,
  primaryChat: AiBoardNode | undefined
): AiBoardEdge[] {
  if (!primaryChat) return edges;
  const exists = edges.some(
    (e) => e.sourceType === 'group' && e.sourceId === group.id && e.targetId === primaryChat.id
  );
  if (exists) return edges;
  return [
    ...edges,
    {
      id: `edge-ns-${group.id}-${primaryChat.id}`,
      sourceId: group.id,
      sourceType: 'group',
      targetId: primaryChat.id,
      label: group.title,
    },
  ];
}

function isNodeInsideGroup(node: AiBoardNode, group: AiBoardGroup): boolean {
  const cx = node.x + node.width / 2;
  const cy = node.y + node.height / 2;
  return (
    cx >= group.x &&
    cx <= group.x + group.width &&
    cy >= group.y &&
    cy <= group.y + group.height
  );
}

/**
 * Automatically populates or syncs Step 2 · My Business & Creator DNA on a board
 * and guarantees it is wired to the primary AI Agent chat node while preserving manual notes.
 */
export function upsertBusinessDnaCardOnBoard(
  board: AiBoard,
  ctx: CreatorNervousSystemContext,
  brand?: BrandProfile | null
): { board: AiBoard; businessNodeId: string; businessGroupId: string; changed: boolean } {
  const nowIso = new Date().toISOString();
  let groups = [...(board.groups || [])];
  let nodes = [...(board.nodes || [])];
  let edges = [...(board.edges || [])];

  let bizGroup = findBusinessDnaGroup(groups);
  let changed = false;

  if (!bizGroup) {
    const inspGroup = findInspirationGroup(groups);
    const yStart = inspGroup ? inspGroup.y + inspGroup.height + 34 : 388;
    bizGroup = {
      id: `grp-ns-biz-${Date.now()}`,
      icon: '🧬',
      title: 'Step 2 · My Business & Creator DNA',
      subtitle: 'Auto-synced from your Creator Nervous System so every draft fits your business & voice',
      brandId: brand?.id || board.brandId,
      x: inspGroup ? inspGroup.x : 44,
      y: yStart,
      width: inspGroup ? inspGroup.width : 390,
      height: 310,
      accentColor: '#2BB3C0',
      createdAt: nowIso,
    };
    groups = [...groups, bizGroup];
    changed = true;
  } else if (bizGroup.title === 'Step 2 · My Business & What I Do') {
    bizGroup = {
      ...bizGroup,
      title: 'Step 2 · My Business & Creator DNA',
      subtitle: 'Auto-synced from your Creator Nervous System so every draft fits your business & voice',
    };
    groups = groups.map((g) => (g.id === bizGroup!.id ? bizGroup! : g));
    changed = true;
  }

  const primaryChat = nodes.find((n) => n.kind === 'chat');
  const nextEdges = ensureGroupWiredToPrimaryChat(edges, bizGroup, primaryChat);
  if (nextEdges !== edges) {
    edges = nextEdges;
    changed = true;
  }

  const existingBizNode =
    nodes.find((n) => n.id.includes('-biz') || n.id.startsWith('node-ns-dna-')) ||
    nodes.find(
      (n) =>
        n.kind === 'note' &&
        isNodeInsideGroup(n, bizGroup!) &&
        /what i do|creator dna|business|offer/i.test(n.title)
    );

  const desiredTitle = `${ctx.brandName} — Business & Creator DNA`;
  const desiredContent = formatBusinessDnaCardContent(ctx, existingBizNode?.content);
  const desiredHighlights = [
    ...(ctx.niche ? [ctx.niche] : []),
    ...ctx.contentPillars.slice(0, 2),
  ].slice(0, 3);

  let businessNodeId = existingBizNode?.id || `node-ns-dna-${board.id.slice(-6)}`;

  if (existingBizNode) {
    if (
      existingBizNode.title !== desiredTitle ||
      existingBizNode.content !== desiredContent
    ) {
      nodes = nodes.map((n) =>
        n.id === existingBizNode.id
          ? {
              ...n,
              title: desiredTitle,
              content: desiredContent,
              highlights: desiredHighlights.length > 0 ? desiredHighlights : n.highlights,
              updatedAt: nowIso,
            }
          : n
      );
      changed = true;
    }
  } else {
    const newNode: AiBoardNode = {
      id: businessNodeId,
      kind: 'note',
      title: desiredTitle,
      x: bizGroup.x + 24,
      y: bizGroup.y + 68,
      width: Math.max(300, bizGroup.width - 48),
      height: 220,
      zIndex: nodes.reduce((m, n) => Math.max(m, n.zIndex || 1), 1) + 1,
      accentColor: '#2BB3C0',
      brandTagId: brand?.id || board.brandId,
      content: desiredContent,
      highlights: desiredHighlights,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    nodes = [...nodes, newNode];
    const reqHeight = Math.max(bizGroup.height, newNode.y + newNode.height + 24 - bizGroup.y);
    if (reqHeight !== bizGroup.height) {
      groups = groups.map((g) => (g.id === bizGroup!.id ? { ...g, height: reqHeight } : g));
    }
    changed = true;
  }

  return {
    board: changed ? { ...board, groups, nodes, edges, updatedAt: nowIso } : board,
    businessNodeId,
    businessGroupId: bizGroup.id,
    changed,
  };
}

/**
 * Upserts a Reference Reel card into Step 1 · Inspiration and ensures Step 1 is wired
 * to the primary AI Agent chat node.
 */
export function upsertInspirationReferenceCardOnBoard(
  board: AiBoard,
  reel: InspirationReelInput,
  options: {
    status: 'analyzing' | 'ready' | 'error';
    analysis?: InspirationAnalysisResult | null;
  }
): { board: AiBoard; referenceNodeId: string; inspirationGroupId: string } {
  const nowIso = new Date().toISOString();
  let groups = [...(board.groups || [])];
  let nodes = [...(board.nodes || [])];
  let edges = [...(board.edges || [])];

  let inspGroup = findInspirationGroup(groups);
  if (!inspGroup) {
    inspGroup = {
      id: `grp-ns-insp-${Date.now()}`,
      icon: '💡',
      title: 'Step 1 · Inspiration',
      subtitle: 'Reference Reels & hooks wired directly to your AI Agent',
      x: 44,
      y: 44,
      width: 390,
      height: 330,
      accentColor: '#F28C28',
      createdAt: nowIso,
    };
    groups = [inspGroup, ...groups];
  }

  const primaryChat = nodes.find((n) => n.kind === 'chat');
  edges = ensureGroupWiredToPrimaryChat(edges, inspGroup, primaryChat);

  const stableKey = (reel.shortcode || reel.id || 'reel').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 36);
  const referenceNodeId = `node-ref-${stableKey}`;
  const handle = reel.creatorHandle
    ? reel.creatorHandle.startsWith('@')
      ? reel.creatorHandle
      : `@${reel.creatorHandle}`
    : 'Reference creator';
  const cleanTitle = (reel.title || `${handle} Reference Reel`).trim().slice(0, 120);
  const cardContent = formatInspirationCardContent(reel, options.analysis, options.status);
  const highlights =
    options.analysis
      ? [
          `Format: ${options.analysis.formatLabel}`,
          options.analysis.hasSpokenDialogue ? 'Spoken Dialogue' : 'Visual / Text-Driven',
          options.analysis.hookBreakdown.textOrSpokenHook.slice(0, 80),
        ].filter(Boolean)
      : [
          options.status === 'analyzing' ? 'Analyzing format...' : 'Reference Reel',
          handle,
        ];

  // Replace generic untouched placeholder note inside Step 1 so the group stays clean
  const placeholderNote = nodes.find(
    (n) =>
      n.kind === 'note' &&
      n.title === 'Drop Your Idea Here' &&
      isNodeInsideGroup(n, inspGroup!)
  );
  if (placeholderNote) {
    nodes = nodes.filter((n) => n.id !== placeholderNote.id);
  }

  const existingRef = nodes.find((n) => n.id === referenceNodeId);
  if (existingRef) {
    nodes = nodes.map((n) =>
      n.id === referenceNodeId
        ? {
            ...n,
            title: cleanTitle,
            content: cardContent,
            highlights,
            platform: 'instagram',
            ...(reel.url ? { sourceUrl: reel.url } : {}),
            ...(reel.thumbnailUrl ? { thumbnailUrl: reel.thumbnailUrl } : {}),
            ...(reel.videoUrl ? { videoUrl: reel.videoUrl } : {}),
            analysisStatus: options.status,
            ...(options.analysis ? { referenceAnalysis: options.analysis } : {}),
            updatedAt: nowIso,
          }
        : n
    );
  } else {
    const members = nodes.filter((n) => n.kind !== 'chat' && isNodeInsideGroup(n, inspGroup!));
    const maxBottom = members.reduce((m, n) => Math.max(m, n.y + n.height), inspGroup.y + 56);
    const spawnX = inspGroup.x + 24;
    const spawnY = members.length > 0 ? maxBottom + 16 : inspGroup.y + 68;
    const cardHeight = 290;
    const newRefNode: AiBoardNode = {
      id: referenceNodeId,
      kind: 'link',
      title: cleanTitle,
      x: spawnX,
      y: spawnY,
      width: Math.max(310, inspGroup.width - 48),
      height: cardHeight,
      zIndex: nodes.reduce((m, n) => Math.max(m, n.zIndex || 1), 1) + 1,
      accentColor: '#F28C28',
      content: cardContent,
      platform: 'instagram',
      ...(reel.url ? { sourceUrl: reel.url } : {}),
      ...(reel.thumbnailUrl ? { thumbnailUrl: reel.thumbnailUrl } : {}),
      ...(reel.videoUrl ? { videoUrl: reel.videoUrl } : {}),
      highlights,
      analysisStatus: options.status,
      ...(options.analysis ? { referenceAnalysis: options.analysis } : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    nodes = [...nodes, newRefNode];

    const requiredHeight = Math.max(inspGroup.height, spawnY + cardHeight + 24 - inspGroup.y);
    const heightDelta = requiredHeight - inspGroup.height;
    if (heightDelta > 0) {
      groups = groups.map((g) => {
        if (g.id === inspGroup!.id) return { ...g, height: requiredHeight };
        // Gently nudge Step 2 below Step 1 if it would overlap
        if (g.y >= inspGroup!.y + inspGroup!.height - 10 && Math.abs(g.x - inspGroup!.x) < 120) {
          return { ...g, y: g.y + heightDelta };
        }
        return g;
      });
      const movedBizIds = new Set(
        groups
          .filter((g) => g.id !== inspGroup!.id && g.y > inspGroup!.y)
          .map((g) => g.id)
      );
      if (movedBizIds.size > 0) {
        nodes = nodes.map((n) => {
          if (n.id === referenceNodeId || n.kind === 'chat') return n;
          if (n.y >= inspGroup!.y + inspGroup!.height - 10 && Math.abs(n.x - inspGroup!.x) < 180) {
            return { ...n, y: n.y + heightDelta };
          }
          return n;
        });
      }
    }
  }

  return {
    board: {
      ...board,
      groups,
      nodes,
      edges,
      updatedAt: nowIso,
    },
    referenceNodeId,
    inspirationGroupId: inspGroup.id,
  };
}

/**
 * Checks whether a user's chat message likely contains business/offer/audience info
 * worth offering a 1-tap "Save to Creator DNA" pill when DNA has missing fields.
 */
export function detectBusinessDetailsInUserMessage(
  userText: string,
  missingFields: MissingBusinessField[]
): boolean {
  if (!userText || userText.trim().length < 18 || missingFields.length === 0) return false;
  return /\b(i\s+(?:am|run|sell|coach|teach|build|help|own|do|offer)|my\s+(?:business|brand|company|agency|offer|course|product|clients?|audience|niche|service)|we\s+(?:help|sell|build|offer)|target\s+audience|for\s+(?:founders|creators|coaches|moms|athletes|beginners|entrepreneurs|clients))\b/i.test(
    userText
  );
}
