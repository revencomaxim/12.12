/**
 * Brief Co-Pilot service (`POST /api/scripts/brief-copilot`).
 *
 * Powers the interactive, zero-credit "Ask AI" Co-Pilot inside ScriptBriefInterviewModal
 * so creators adapting any VideoRadar Reel can brainstorm niche-authentic ideas, raw hooks,
 * and brief edits — applying 1-click Idea Cards or structured Brief Patches (with instant Undo)
 * BEFORE spending generation credits on the full script.
 *
 * Node 22 native ESM rule: explicit `.ts` extensions on every relative runtime import.
 */

import type { Request, Response } from 'express';
import {
  FAST_STRUCTURED_LITE_MODEL,
  executeRoutedGenerateContent,
} from '../src/services/aiRouter.ts';
import { getSupabaseAdminClient } from '../src/services/reelsDatabaseService.ts';
import {
  BRIEF_COPILOT_CANONICAL_PATCH_FIELDS,
  BRIEF_COPILOT_MAX_CHIP_CHARS,
  BRIEF_COPILOT_MAX_FOLLOWUP_CHIPS,
  VALID_BRIEF_COPILOT_DURATIONS,
  formatCopilotEnumLabel,
  normalizeCopilotAudioStyle,
  normalizeCopilotTutorialMode,
  parseBriefCopilotResponse,
  resolveUnifiedBriefDnaContext,
  sanitizeCopilotFollowUpChips,
  sanitizeCopilotIdeaOptions,
  sanitizeCopilotKeyPoints,
  sanitizeCopilotSuggestedPatch,
  snapCopilotDurationSec,
  type BriefCopilotCanonicalPatchField,
  type BriefCopilotIdeaOption,
  type BriefCopilotNormalizedPatch,
  type ValidBriefCopilotDurationSec,
} from '../src/utils/briefCopilotUtils.ts';
import {
  buildBrainContext,
  compileBrainPromptBlock,
  type CreatorBrainContext,
} from './creatorBrain.ts';
import {
  COPILOT_PLAYBOOK_RULES,
  VALID_COPILOT_INTENT_MODES,
  buildCopilotPlaybookPromptBlock,
  enforceCopilotIntentGuards,
  type CopilotIntentMode,
} from './briefCopilotPlaybook.ts';
import {
  YOUTUMAX_PRODUCT_MAP_PROMPT,
  routeDynamicPlaybookModules,
} from './aiPlaybookRouter.ts';
import { buildLiveStrategistTurnContext } from './preFlightRubric.ts';
import {
  buildAiLanguageDirective,
  buildAiLanguageFinalReminder,
  getRequestUiLanguage,
  localizeServerError,
} from './requestLanguage.ts';
import { normalizeUiLanguage, type UiLanguage } from '../src/i18n/supportedLanguages.ts';
import {
  buildArchetypeAndMasteryPromptLine,
  type CreatorArchetypeId,
  type DailyTimeWindowMin,
  type SkillMasteryProfile,
  type VerbosityOverrideMode,
  type WeeklyShootStyle,
} from '../src/utils/creatorMasteryProfile.ts';

export const BRIEF_COPILOT_MODEL = FAST_STRUCTURED_LITE_MODEL; // 'gemini-3.1-flash-lite'
export const BRIEF_COPILOT_TASK = 'brief-copilot' as const;
export const BRIEF_COPILOT_MAX_OUTPUT_TOKENS = 2_400;
export const BRIEF_COPILOT_TIMEOUT_MS = 22_000;
export const BRIEF_COPILOT_MAX_MESSAGE_CHARS = 4_000;
export const BRIEF_COPILOT_MAX_HISTORY_TURNS = 8;
export { BRIEF_COPILOT_MAX_FOLLOWUP_CHIPS, BRIEF_COPILOT_MAX_CHIP_CHARS };
export const BRIEF_COPILOT_RATE_LIMIT_MAX = 20;
export const BRIEF_COPILOT_GUEST_RATE_LIMIT_MAX = 5;
export const BRIEF_COPILOT_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
export const BRIEF_COPILOT_MAX_SERVER_CONTEXT_CHARS = 4_400; // ~1,100 tokens cap

export const VALID_BRIEF_DURATIONS = VALID_BRIEF_COPILOT_DURATIONS;
export type ValidBriefDurationSec = ValidBriefCopilotDurationSec;

export const BRIEF_COPILOT_PATCH_FIELDS = BRIEF_COPILOT_CANONICAL_PATCH_FIELDS;
export type BriefCopilotPatchField = BriefCopilotCanonicalPatchField;
export type BriefCopilotSuggestedPatch = BriefCopilotNormalizedPatch;
export type { BriefCopilotIdeaOption, CopilotIntentMode };
export { COPILOT_PLAYBOOK_RULES, buildCopilotPlaybookPromptBlock, enforceCopilotIntentGuards };

export interface BriefCopilotHistoryTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface BriefCopilotSourceReel {
  shortcode?: string;
  url?: string;
  title?: string;
  caption?: string;
  creatorHandle?: string;
  videoFormat?: string;
  durationSeconds?: number;
  views?: number;
  outlierScore?: number;
  hook?: string;
  hookFormula?: string;
  storyStructure?: string;
  pacingNotes?: string;
  beats?: string[];
  transcriptSnippet?: string;
}

export interface BriefCopilotCreatorDna {
  brandName?: string;
  handle?: string;
  primaryNiche?: string;
  niche?: string;
  secondaryNiches?: string[];
  audience?: string;
  coreOffers?: string;
  tone?: string;
  voice?: string;
  goal?: string;
  gearFormat?: string;
  contentOutputLanguage?: string;
  tabooWords?: string[];
  creatorMemoryRules?: string[];
  creatorArchetype?: CreatorArchetypeId;
  dailyTimeWindowMin?: DailyTimeWindowMin;
  weeklyShootStyle?: WeeklyShootStyle;
  coachingVerbosityOverride?: VerbosityOverrideMode;
  skillMastery?: SkillMasteryProfile;
  verifiedAudienceProofs?: string[];
  personalization?: Record<string, unknown>;
}

export interface BriefCopilotContextUsed {
  hasDna: boolean;
  hasBrainMemory: boolean;
  hasChannelPulse: boolean;
}

export interface BriefCopilotRequestPayload {
  userMessage: string;
  history: BriefCopilotHistoryTurn[];
  mode: 'express' | 'advanced';
  modalMode: 'adapt_script' | 'build_shot_list';
  adaptFormatId?: string;
  formatModeValue?: string;
  audioStyle?: string;
  profileId: string;
  sourceReel: BriefCopilotSourceReel | null;
  creatorDna: BriefCopilotCreatorDna | null;
  currentBrief: Record<string, string | number | string[]>;
}

export interface BriefCopilotResponsePayload {
  ok: true;
  model: string;
  intentMode: CopilotIntentMode;
  reply: string;
  ideaOptions: BriefCopilotIdeaOption[];
  suggestedPatch: BriefCopilotSuggestedPatch | null;
  briefPatch?: BriefCopilotSuggestedPatch;
  followUpChips: string[];
  contextUsed: BriefCopilotContextUsed;
  groundedNiche: string | null;
  hasReelTranscript: boolean;
  latencyMs: number;
}

export interface CachedReelEnrichment {
  transcript?: string | null;
  caption?: string | null;
  durationSeconds?: number | null;
  views?: number | null;
  outlierScore?: number | null;
  videoFormat?: string | null;
  creatorHandle?: string | null;
  hook?: string | null;
  hookFormula?: string | null;
  storyStructure?: string | null;
  pacingNotes?: string | null;
  beats?: string[];
}

export class BriefCopilotError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(code: string, statusCode: number, message: string) {
    super(message);
    this.name = 'BriefCopilotError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

const STRING_PATCH_MAX_LEN: Readonly<
  Record<
    Exclude<BriefCopilotPatchField, 'targetDurationSec' | 'keyPoints' | 'audioStyle' | 'tutorialMode'>,
    number
  >
> = Object.freeze({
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

function cleanStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function cleanPositiveNum(val: unknown): number | undefined {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return n;
}

function cleanStrList(val: unknown, maxItems: number, maxItemLen: number): string[] {
  if (!Array.isArray(val)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of val) {
    const clean = cleanStr(item, maxItemLen);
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
 * Strictly validates & whitelists incoming request body for `POST /api/scripts/brief-copilot`.
 */
export function parseBriefCopilotRequest(
  rawBody: unknown,
  uiLanguage: UiLanguage | string = 'en'
): BriefCopilotRequestPayload {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody)
      ? (rawBody as Record<string, unknown>)
      : {};

  const userMessage = cleanStr(body.userMessage, BRIEF_COPILOT_MAX_MESSAGE_CHARS);
  if (!userMessage) {
    throw new BriefCopilotError(
      'INVALID_INPUT',
      400,
      localizeServerError('INVALID_INPUT', uiLanguage, 'Please enter a message for Ask AI.').error
    );
  }

  const mode: 'express' | 'advanced' = body.mode === 'advanced' ? 'advanced' : 'express';
  const modalMode: 'adapt_script' | 'build_shot_list' =
    body.modalMode === 'build_shot_list' ? 'build_shot_list' : 'adapt_script';
  const adaptFormatId = cleanStr(body.adaptFormatId, 48) || undefined;
  const formatModeValue = cleanStr(body.formatModeValue, 48) || undefined;
  const topAudioStyle = normalizeCopilotAudioStyle(body.audioStyle);

  const rawHistory = Array.isArray(body.history) ? body.history : [];
  const history: BriefCopilotHistoryTurn[] = [];
  for (const item of rawHistory.slice(-BRIEF_COPILOT_MAX_HISTORY_TURNS)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const role = rec.role === 'assistant' ? 'assistant' : rec.role === 'user' ? 'user' : null;
    const text = cleanStr(rec.text, 1000);
    if (role && text) {
      history.push({ role, text });
    }
  }

  let sourceReel: BriefCopilotSourceReel | null = null;
  if (body.sourceReel && typeof body.sourceReel === 'object' && !Array.isArray(body.sourceReel)) {
    const r = body.sourceReel as Record<string, unknown>;
    const beats = cleanStrList(r.beats, 8, 160);
    sourceReel = {
      ...(cleanStr(r.shortcode, 64) ? { shortcode: cleanStr(r.shortcode, 64) } : {}),
      ...(cleanStr(r.url, 320) ? { url: cleanStr(r.url, 320) } : {}),
      ...(cleanStr(r.title, 200) ? { title: cleanStr(r.title, 200) } : {}),
      ...(cleanStr(r.caption, 800) ? { caption: cleanStr(r.caption, 800) } : {}),
      ...(cleanStr(r.creatorHandle, 80) ? { creatorHandle: cleanStr(r.creatorHandle, 80) } : {}),
      ...(cleanStr(r.videoFormat, 80) ? { videoFormat: cleanStr(r.videoFormat, 80) } : {}),
      ...(cleanPositiveNum(r.durationSeconds) !== undefined
        ? { durationSeconds: Math.round(cleanPositiveNum(r.durationSeconds)!) }
        : {}),
      ...(cleanPositiveNum(r.views) !== undefined
        ? { views: Math.round(cleanPositiveNum(r.views)!) }
        : {}),
      ...(cleanPositiveNum(r.outlierScore) !== undefined
        ? { outlierScore: Number(cleanPositiveNum(r.outlierScore)!.toFixed(2)) }
        : {}),
      ...(cleanStr(r.hook, 320) ? { hook: cleanStr(r.hook, 320) } : {}),
      ...(cleanStr(r.hookFormula, 240) ? { hookFormula: cleanStr(r.hookFormula, 240) } : {}),
      ...(cleanStr(r.storyStructure, 320) ? { storyStructure: cleanStr(r.storyStructure, 320) } : {}),
      ...(cleanStr(r.pacingNotes, 240) ? { pacingNotes: cleanStr(r.pacingNotes, 240) } : {}),
      ...(beats.length > 0 ? { beats } : {}),
      ...(cleanStr(r.transcriptSnippet, 1400)
        ? { transcriptSnippet: cleanStr(r.transcriptSnippet, 1400) }
        : {}),
    };
  }

  let creatorDna: BriefCopilotCreatorDna | null = null;
  if (body.creatorDna && typeof body.creatorDna === 'object' && !Array.isArray(body.creatorDna)) {
    const d = body.creatorDna as Record<string, unknown>;
    const unified = resolveUnifiedBriefDnaContext(d);
    const goal = cleanStr(d.goal, 180);
    const primaryNiche = unified.primaryNiche || cleanStr(d.primaryNiche, 180) || cleanStr(d.niche, 180);
    creatorDna = {
      ...(unified.brandName ? { brandName: unified.brandName } : {}),
      ...(unified.handle ? { handle: unified.handle } : {}),
      ...(primaryNiche ? { primaryNiche, niche: primaryNiche } : {}),
      ...(unified.secondaryNiches.length > 0 ? { secondaryNiches: unified.secondaryNiches } : {}),
      ...(unified.audience ? { audience: unified.audience } : {}),
      ...(unified.coreOffers ? { coreOffers: unified.coreOffers } : {}),
      ...(unified.tone ? { tone: unified.tone } : {}),
      ...(unified.voice ? { voice: unified.voice } : {}),
      ...(goal ? { goal } : {}),
      ...(unified.gearFormat ? { gearFormat: unified.gearFormat } : {}),
      ...(unified.contentOutputLanguage
        ? { contentOutputLanguage: unified.contentOutputLanguage }
        : {}),
      ...(unified.tabooWords.length > 0 ? { tabooWords: unified.tabooWords } : {}),
      ...(unified.creatorMemoryRules.length > 0
        ? { creatorMemoryRules: unified.creatorMemoryRules }
        : {}),
      ...(d.creatorArchetype ? { creatorArchetype: d.creatorArchetype as CreatorArchetypeId } : {}),
      ...(d.dailyTimeWindowMin ? { dailyTimeWindowMin: d.dailyTimeWindowMin as DailyTimeWindowMin } : {}),
      ...(d.weeklyShootStyle ? { weeklyShootStyle: d.weeklyShootStyle as WeeklyShootStyle } : {}),
      ...(d.coachingVerbosityOverride
        ? { coachingVerbosityOverride: d.coachingVerbosityOverride as VerbosityOverrideMode }
        : {}),
      ...(d.skillMastery && typeof d.skillMastery === 'object'
        ? { skillMastery: d.skillMastery as SkillMasteryProfile }
        : {}),
      ...(Array.isArray(d.verifiedAudienceProofs)
        ? { verifiedAudienceProofs: cleanStrList(d.verifiedAudienceProofs, 6, 90) }
        : {}),
      ...(d.personalization && typeof d.personalization === 'object'
        ? { personalization: d.personalization as Record<string, unknown> }
        : {}),
    };
    if (Object.keys(creatorDna).length === 0) {
      creatorDna = null;
    }
  }

  const currentBrief: Record<string, string | number | string[]> = {};
  if (body.currentBrief && typeof body.currentBrief === 'object' && !Array.isArray(body.currentBrief)) {
    const b = body.currentBrief as Record<string, unknown>;
    for (const key of BRIEF_COPILOT_PATCH_FIELDS) {
      if (key === 'targetDurationSec') {
        const dur = snapCopilotDurationSec(b[key]);
        if (dur !== undefined) currentBrief[key] = dur;
      } else if (key === 'keyPoints') {
        const pts = sanitizeCopilotKeyPoints(b[key]);
        if (pts.length > 0) currentBrief[key] = pts;
      } else if (key === 'audioStyle') {
        const normAudio = normalizeCopilotAudioStyle(b[key]);
        if (normAudio) currentBrief[key] = normAudio;
      } else if (key === 'tutorialMode') {
        const normTut = normalizeCopilotTutorialMode(b[key]);
        if (normTut) currentBrief[key] = normTut;
      } else {
        const val = cleanStr(b[key], STRING_PATCH_MAX_LEN[key]);
        if (val) currentBrief[key] = val;
      }
    }
  }
  const resolvedAudioStyle =
    topAudioStyle ||
    (typeof currentBrief.audioStyle === 'string'
      ? normalizeCopilotAudioStyle(currentBrief.audioStyle)
      : undefined);
  if (resolvedAudioStyle && !currentBrief.audioStyle) {
    currentBrief.audioStyle = resolvedAudioStyle;
  }

  const rawProfileId = cleanStr(body.profileId, 120);
  const profileId = rawProfileId || 'default';

  return {
    userMessage,
    history,
    mode,
    modalMode,
    ...(adaptFormatId ? { adaptFormatId } : {}),
    ...(formatModeValue ? { formatModeValue } : {}),
    ...(resolvedAudioStyle ? { audioStyle: resolvedAudioStyle } : {}),
    profileId,
    sourceReel,
    creatorDna,
    currentBrief,
  };
}

export function sanitizeBriefSuggestedPatch(
  rawPatch: unknown,
  mode: 'express' | 'advanced' = 'express'
): BriefCopilotSuggestedPatch | null {
  return sanitizeCopilotSuggestedPatch(rawPatch, mode);
}

export function sanitizeFollowUpChips(rawChips: unknown): string[] {
  return sanitizeCopilotFollowUpChips(rawChips);
}

export { sanitizeCopilotIdeaOptions, parseBriefCopilotResponse };

export interface SlidingRateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export class BriefCopilotRateLimiter {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly hitsByUser = new Map<string, number[]>();

  constructor(
    maxRequests = BRIEF_COPILOT_RATE_LIMIT_MAX,
    windowMs = BRIEF_COPILOT_RATE_LIMIT_WINDOW_MS
  ) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  check(userKey: string, nowMs = Date.now()): SlidingRateLimitResult {
    const key = userKey.trim() || 'anon';
    const cutoff = nowMs - this.windowMs;
    const prev = (this.hitsByUser.get(key) || []).filter((ts) => ts > cutoff);

    if (prev.length >= this.maxRequests) {
      this.hitsByUser.set(key, prev);
      const oldest = prev[0] ?? nowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + this.windowMs - nowMs) / 1000));
      return { allowed: false, remaining: 0, retryAfterSeconds };
    }

    prev.push(nowMs);
    this.hitsByUser.set(key, prev);

    // Opportunistic bounded eviction so memory stays tiny
    if (this.hitsByUser.size > 2000) {
      for (const [k, list] of this.hitsByUser.entries()) {
        const fresh = list.filter((ts) => ts > cutoff);
        if (fresh.length === 0) this.hitsByUser.delete(k);
        else this.hitsByUser.set(k, fresh);
      }
    }

    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - prev.length),
      retryAfterSeconds: 0,
    };
  }

  reset(): void {
    this.hitsByUser.clear();
  }
}

export const defaultBriefCopilotRateLimiter = new BriefCopilotRateLimiter(
  BRIEF_COPILOT_RATE_LIMIT_MAX,
  BRIEF_COPILOT_RATE_LIMIT_WINDOW_MS
);

export const defaultBriefCopilotGuestIpLimiter = new BriefCopilotRateLimiter(
  BRIEF_COPILOT_GUEST_RATE_LIMIT_MAX,
  BRIEF_COPILOT_RATE_LIMIT_WINDOW_MS
);

const BRIEF_COPILOT_SYSTEM_INSTRUCTION = `You are a sharp, high-retention short-form video director sitting beside the creator inside YouTuMax's Adapt Script modal.

${YOUTUMAX_PRODUCT_MAP_PROMPT}

STRICT NICHE & FORMAT RULES:
- ACTIVE CREATOR DNA NICHE IS LAW: 100% of ideas, hooks, and brief updates MUST belong to the creator's ACTIVE CREATOR DNA niche (primaryNiche + secondaryNiches) unless the user explicitly asks for an off-niche topic (Rule #15). NEVER copy or drift into the reference Reel's topic/niche (borrow ONLY hook psychology and beat pacing).
- HONEST TRANSCRIPT GROUNDING: If SOURCE REEL has a transcript or beat blueprint, reference its exact structure/hook mechanics. If TRANSCRIPT STATUS says not yet transcribed, ground your format advice honestly in the available caption, duration, views, and format metadata — NEVER invent fake spoken quotes from the Reel.
- NO generic motivational clichés, NO corporate filler, NO robotic intros ("Great question!").
- ZERO-ASSUMPTION GEAR, LOCATION & METRIC GROUNDING (HARD BAN): NEVER name specific camera bodies (e.g., FX3, A7S III, Canon R5, RED), lenses (e.g., 35mm prime, 24-70mm), microphones (e.g., SM7B, Rode), unstated cities/locations, or fake personal/client metrics unless they appear explicitly in CREATOR DNA, SERVER CREATOR BRAIN V2, CURRENT BRIEF FIELDS, or the user's messages in this conversation. If gear or location isn't specified, refer naturally to "your camera/phone", "a tight prime or standard zoom", or "natural light". If a proof detail is needed, suggest a short cue in \`proofPrompt\` (never as a meta-instruction inside \`suggestedPatch.expressProof\` / \`personal_proof\`).

${buildCopilotPlaybookPromptBlock()}

STRUCTURED OUTPUT RULES (CRITICAL):
- Return STRICT valid JSON matching the schema. \`reply\` MUST be clean plain prose following the active [LANG=...] directive (NEVER nested JSON or markdown code fences).
- ALWAYS set \`intentMode\` accurately to one of: ${VALID_COPILOT_INTENT_MODES.join(' | ')}.
- ONLY emit \`ideaOptions\` when \`intentMode === 'video_ideas'\`. For ALL other intent modes, return \`ideaOptions: []\`.
- For \`intentMode === 'clarification_or_qa'\`, return \`ideaOptions: []\` AND \`suggestedPatch: null\`.
- VIDEO CORE / KEY POINTS RULE (CRITICAL): Whenever the user asks for details, talking points, framework steps, rules, scenes, examples, or "what to talk about" (\`framework_parts\` or \`brief_edit\`), ALWAYS organize EVERY concrete point/rule/beat into \`suggestedPatch.keyPoints\` (concise ready-to-use bullet strings, e.g. \`["Problem: Tourist mindset — filming everything leaves no story", "Rule 1 (One Thread): Follow one narrative thread and cut unrelated shots"]\`), set \`keyPointsMode: "append"\` (use \`"replace"\` ONLY on a full topic pivot), and keep \`expressTopic\`/\`subject\` crisp (1–2 sentences max) so 100% of the useful substance locks into the Video Core in 1 click!
- AUDIO STYLE AWARENESS (CRITICAL): When \`MODAL MODE\` is \`build_shot_list\` and \`CURRENT AUDIO STYLE\` is \`Music + SFX Only\` (\`music_sfx\`), and the user asks for spoken talking points / "what to talk about during the script", explicitly note in \`reply\` that switching Audio Style to **Short Voiceover** unlocks spoken narration over their shots, AND set \`suggestedPatch.audioStyle = "short_vo"\`!
- EXACT PRE-GENERATION MODAL HANDOFF COPY: You are inside the pre-generation brief modal — NO script or shot list exists yet. When a ready user acknowledges your advice or asks what to click next, point them specifically to **Build Shot List (5 cr)** when \`MODAL MODE\` is \`build_shot_list\`, or **Adapt Script (5 cr)** when \`MODAL MODE\` is \`adapt_script\`. NEVER tell them to "open the Teleprompter" before generating!
- HONEST PATCH CONTRACT (CRITICAL): NEVER claim "I have updated the brief" (or any localized equivalent) unless \`suggestedPatch\` is non-null with actual changed canonical fields. Whenever the user gives a remix plan, filming location/setup (e.g., practical kitchen shots instead of screen recording), or real proof, ALWAYS set \`intentMode: "brief_edit"\` and populate \`suggestedPatch\` (\`expressTopic\`, \`expressProof\`, \`keyPoints\`, \`expressDeliveryFormat\`, and \`tutorialMode\` when in tutorial mode).
- NO REDUNDANT OR UNCHANGED FIELDS: Emit ONLY fields that actually change from \`CURRENT BRIEF FIELDS\`. NEVER emit both \`expressVideoGoal\` and \`video_goal\` together. Use human-readable goal labels ("Match Reel CTA", "Grow Followers", "Build Trust", "Show Expertise", "Spark Discussion") — NEVER raw snake_case enum IDs!
- Valid \`express\` patch keys: expressTopic, keyPoints, keyPointsMode, moodOrBeat, expressProof, audioStyle (\`music_sfx\` | \`minimal_text\` | \`short_vo\`), tutorialMode (\`step_by_step_vo\` | \`camera_demo\` | \`silent_text_demo\`), expressVideoGoal, expressDeliveryFormat, targetDurationSec.
- Valid \`advanced\` patch keys: subject, keyPoints, keyPointsMode, hook_angle, personal_proof, video_goal, shoot_style, storyAngleAnswer, mustIncludeLine, targetDurationSec.
- \`targetDurationSec\` must be one of: 20, 35, 45, 60, 90.
- Include a crisp \`patchSummary\` (<= 60 chars) whenever \`suggestedPatch\` is present.
- Always provide 2–3 short tappable \`followUpChips\` (STRICTLY <= 32 characters each) for creative refinements — NEVER emit the modal's primary generate CTA button label (e.g. "Adapt Script (5 cr)", "Build Tutorial (5 cr)") as a chat prompt chip.`;

const BRIEF_COPILOT_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    intentMode: {
      type: 'STRING',
      enum: [...VALID_COPILOT_INTENT_MODES],
    },
    reply: { type: 'STRING' },
    ideaOptions: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING' },
          topic: { type: 'STRING' },
          proofPrompt: { type: 'STRING' },
          whyItFits: { type: 'STRING' },
        },
        required: ['title', 'topic'],
      },
    },
    suggestedPatch: {
      type: 'OBJECT',
      nullable: true,
      properties: {
        expressTopic: { type: 'STRING' },
        keyPoints: {
          type: 'ARRAY',
          items: { type: 'STRING' },
        },
        keyPointsMode: {
          type: 'STRING',
          enum: ['append', 'replace'],
        },
        moodOrBeat: { type: 'STRING' },
        expressProof: { type: 'STRING' },
        audioStyle: {
          type: 'STRING',
          enum: ['music_sfx', 'minimal_text', 'short_vo'],
        },
        tutorialMode: {
          type: 'STRING',
          enum: ['step_by_step_vo', 'camera_demo', 'silent_text_demo'],
        },
        expressVideoGoal: { type: 'STRING' },
        expressDeliveryFormat: { type: 'STRING' },
        subject: { type: 'STRING' },
        hook_angle: { type: 'STRING' },
        personal_proof: { type: 'STRING' },
        video_goal: { type: 'STRING' },
        shoot_style: { type: 'STRING' },
        storyAngleAnswer: { type: 'STRING' },
        mustIncludeLine: { type: 'STRING' },
        targetDurationSec: { type: 'INTEGER' },
        preserveExisting: { type: 'BOOLEAN' },
        patchSummary: { type: 'STRING' },
      },
    },
    followUpChips: {
      type: 'ARRAY',
      items: { type: 'STRING' },
    },
  },
  required: ['intentMode', 'reply', 'followUpChips'],
};

function extractCachedReelFromDbRow(row: Record<string, unknown>): CachedReelEnrichment {
  const deep =
    row.deep_analysis && typeof row.deep_analysis === 'object' && !Array.isArray(row.deep_analysis)
      ? (row.deep_analysis as Record<string, unknown>)
      : null;

  const hookAnalysis =
    deep?.hook_analysis && typeof deep.hook_analysis === 'object'
      ? (deep.hook_analysis as Record<string, unknown>)
      : null;

  const beatsRaw = Array.isArray(deep?.beats)
    ? deep.beats
    : Array.isArray(deep?.beat_breakdown)
      ? deep.beat_breakdown
      : [];

  const beats: string[] = [];
  for (const b of beatsRaw.slice(0, 6)) {
    if (typeof b === 'string' && b.trim()) {
      beats.push(b.trim().slice(0, 140));
    } else if (b && typeof b === 'object') {
      const rec = b as Record<string, unknown>;
      const seg = cleanStr(rec.time_range || rec.timecode || rec.label || rec.section, 32);
      const desc = cleanStr(rec.description || rec.summary || rec.function || rec.visual || rec.spoken, 120);
      const line = [seg, desc].filter(Boolean).join(': ');
      if (line) beats.push(line);
    }
  }

  return {
    transcript: cleanStr(row.transcript, 1400) || cleanStr(deep?.transcript, 1400) || null,
    caption: cleanStr(row.caption, 800) || null,
    durationSeconds: cleanPositiveNum(row.duration_seconds ?? row.duration_sec) ?? null,
    views: cleanPositiveNum(row.views ?? row.play_count) ?? null,
    outlierScore: cleanPositiveNum(row.outlier_score) ?? null,
    videoFormat: cleanStr(row.video_format ?? deep?.detected_format, 80) || null,
    creatorHandle: cleanStr(row.creator_handle, 80) || null,
    hook:
      cleanStr(hookAnalysis?.opening_line, 320) ||
      cleanStr(deep?.hook_line, 320) ||
      null,
    hookFormula:
      cleanStr(hookAnalysis?.hook_formula || hookAnalysis?.mechanism, 240) ||
      cleanStr(deep?.hook_formula, 240) ||
      null,
    storyStructure:
      cleanStr(deep?.story_structure || deep?.structure_formula || deep?.summary, 320) ||
      null,
    pacingNotes: cleanStr(deep?.pacing_notes || deep?.pacing, 240) || null,
    beats,
  };
}

async function defaultLoadCachedReel(shortcode: string): Promise<CachedReelEnrichment | null> {
  const sc = cleanStr(shortcode, 64);
  if (!sc) return null;
  try {
    const supabase = getSupabaseAdminClient();
    if (!supabase) return null;
    const { data, error } = await supabase
      .from('global_reels')
      .select('transcript, deep_analysis, caption, duration_seconds, views, outlier_score, video_format, creator_handle')
      .eq('shortcode', sc)
      .maybeSingle();
    if (error || !data || typeof data !== 'object') return null;
    return extractCachedReelFromDbRow(data as Record<string, unknown>);
  } catch {
    return null;
  }
}

function mergeSourceReelWithCache(
  sourceReel: BriefCopilotSourceReel | null,
  cached: CachedReelEnrichment | null
): BriefCopilotSourceReel | null {
  if (!sourceReel) return null;
  if (!cached) return sourceReel;
  return {
    ...sourceReel,
    ...(sourceReel.caption || !cached.caption ? {} : { caption: cached.caption }),
    ...(sourceReel.creatorHandle || !cached.creatorHandle ? {} : { creatorHandle: cached.creatorHandle }),
    ...(sourceReel.videoFormat || !cached.videoFormat ? {} : { videoFormat: cached.videoFormat }),
    ...(sourceReel.durationSeconds || !cached.durationSeconds
      ? {}
      : { durationSeconds: Math.round(cached.durationSeconds) }),
    ...(sourceReel.views || !cached.views ? {} : { views: Math.round(cached.views) }),
    ...(sourceReel.outlierScore || !cached.outlierScore
      ? {}
      : { outlierScore: Number(cached.outlierScore.toFixed(2)) }),
    ...(sourceReel.hook || !cached.hook ? {} : { hook: cached.hook }),
    ...(sourceReel.hookFormula || !cached.hookFormula ? {} : { hookFormula: cached.hookFormula }),
    ...(sourceReel.storyStructure || !cached.storyStructure
      ? {}
      : { storyStructure: cached.storyStructure }),
    ...(sourceReel.pacingNotes || !cached.pacingNotes ? {} : { pacingNotes: cached.pacingNotes }),
    ...((sourceReel.beats && sourceReel.beats.length > 0) || !cached.beats || cached.beats.length === 0
      ? {}
      : { beats: cached.beats }),
    ...(sourceReel.transcriptSnippet || !cached.transcript
      ? {}
      : { transcriptSnippet: cached.transcript.slice(0, 1400) }),
  };
}

export function buildBriefCopilotPrompt(
  input: BriefCopilotRequestPayload,
  serverBrainPromptBlock?: string,
  resolvedNicheLabel?: string | null
): string {
  const hasTranscript = Boolean(input.sourceReel?.transcriptSnippet?.trim());
  const reelStatusNote = input.sourceReel
    ? hasTranscript
      ? 'TRANSCRIPT STATUS: Cached transcript available below — use its real pacing and hook mechanics.'
      : 'TRANSCRIPT STATUS: Not yet transcribed (Auto-Extract runs on Generate). Base format advice strictly on available caption, duration, views, and metadata — DO NOT invent fake spoken quotes.'
    : 'TRANSCRIPT STATUS: Original concept (no reference Reel).';

  const audioStyleLabel = input.audioStyle
    ? `${formatCopilotEnumLabel('audioStyle', input.audioStyle)} (${input.audioStyle})`
    : null;
  const actionButtonLabel =
    input.modalMode === 'build_shot_list'
      ? 'Build Shot List (5 cr)'
      : input.adaptFormatId === 'tutorial_breakdown'
        ? 'Build Tutorial (5 cr)'
        : 'Adapt Script (5 cr)';
  const sections: string[] = [
    `MODE: ${input.mode}${input.adaptFormatId ? ` | ADAPT FORMAT: ${input.adaptFormatId}` : ''}${input.formatModeValue ? ` | FORMAT MODE: ${input.formatModeValue}` : ''}`,
    `MODAL MODE: ${input.modalMode} | PRE-GENERATION ACTION BUTTON: ${actionButtonLabel}${audioStyleLabel ? ` | CURRENT AUDIO STYLE: ${audioStyleLabel}` : ''}`,
    `ACTIVE CREATOR NICHE (MUST USE THIS EXACT NICHE FOR ALL IDEAS & PATCHES): ${
      resolvedNicheLabel ||
      input.creatorDna?.primaryNiche ||
      input.creatorDna?.niche ||
      'Not specified yet'
    }`,
    `SOURCE REEL (BORROW STRUCTURE/PACING ONLY — DO NOT COPY ITS TOPIC/NICHE): ${
      input.sourceReel ? JSON.stringify(input.sourceReel) : 'None (original concept)'
    }`,
    reelStatusNote,
    `CREATOR DNA: ${input.creatorDna ? JSON.stringify(input.creatorDna) : 'Not set'}`,
    `CURRENT BRIEF FIELDS (LIVE FORM STATE): ${JSON.stringify(input.currentBrief)}`,
  ];

  const trimmedServerBlock = (serverBrainPromptBlock || '').trim();
  if (trimmedServerBlock) {
    const capped =
      trimmedServerBlock.length > BRIEF_COPILOT_MAX_SERVER_CONTEXT_CHARS
        ? `${trimmedServerBlock.slice(0, BRIEF_COPILOT_MAX_SERVER_CONTEXT_CHARS)}\n[…context truncated for speed]`
        : trimmedServerBlock;
    sections.push(`SERVER CREATOR BRAIN V2 & CHANNEL PULSE:\n${capped}`);
  }

  if (input.history.length > 0) {
    const formattedHistory = input.history
      .map((t) => `${t.role === 'user' ? 'CREATOR' : 'DIRECTOR'}: ${t.text}`)
      .join('\n');
    sections.push(`RECENT CONVERSATION:\n${formattedHistory}`);
  }

  sections.push(`CREATOR MESSAGE: ${input.userMessage}`);
  sections.push(
    'Return strict JSON with { reply, ideaOptions, suggestedPatch, followUpChips }. Never return raw JSON inside reply.'
  );
  return sections.join('\n\n');
}

export function extractCopilotJsonObject(
  rawText: string,
  mode: 'express' | 'advanced' = 'express',
  uiLanguage: UiLanguage | string = 'en'
): Record<string, unknown> {
  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    throw new BriefCopilotError(
      'UPSTREAM_EMPTY',
      503,
      localizeServerError(
        'UPSTREAM_EMPTY',
        uiLanguage,
        'Ask AI returned an empty reply. Please retry.'
      ).error
    );
  }
  const parsed = parseBriefCopilotResponse(trimmed, mode);
  return {
    reply: parsed.reply,
    ideaOptions: parsed.ideaOptions,
    suggestedPatch: parsed.suggestedPatch,
    followUpChips: parsed.followUpChips,
    recoveredFromTruncatedJson: parsed.recoveredFromTruncatedJson,
  };
}

export interface BriefCopilotServiceDeps {
  modelCaller?: (prompt: string, systemInstruction: string) => Promise<string>;
  rateLimiter?: BriefCopilotRateLimiter;
  guestIpRateLimiter?: BriefCopilotRateLimiter;
  loadBrainContextFn?: (params: {
    userId: string;
    profileId: string;
    creatorDna?: Record<string, unknown> | null;
    topicHint?: string;
  }) => Promise<CreatorBrainContext | null>;
  loadCachedReelFn?: (shortcode: string) => Promise<CachedReelEnrichment | null>;
  nowMs?: () => number;
  isGuest?: boolean;
  clientIp?: string;
  profileIdOverride?: string;
  uiLanguage?: UiLanguage | string;
}

function normalizeClientIp(rawIp: unknown, forwardedHeader?: unknown): string {
  if (typeof forwardedHeader === 'string' && forwardedHeader.trim()) {
    const first = forwardedHeader.split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  if (Array.isArray(forwardedHeader) && typeof forwardedHeader[0] === 'string') {
    const first = forwardedHeader[0].split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  if (typeof rawIp === 'string' && rawIp.trim()) {
    return rawIp.trim().slice(0, 64);
  }
  return 'unknown-ip';
}

function computeBriefCopilotContextUsed(
  brainCtx: CreatorBrainContext | null,
  clientDna: BriefCopilotCreatorDna | null
): BriefCopilotContextUsed {
  const hasDna = Boolean(
    brainCtx?.dna?.primaryNiche ||
      brainCtx?.dna?.targetAudience ||
      brainCtx?.dna?.toneOfVoice ||
      brainCtx?.dna?.coreOffers ||
      clientDna?.primaryNiche ||
      clientDna?.niche ||
      clientDna?.audience ||
      clientDna?.tone
  );
  const hasBrainMemory = Boolean(
    (brainCtx?.episodicMemories?.length ?? 0) > 0 ||
      (brainCtx?.verifiedPerformanceRules?.length ?? 0) > 0 ||
      (brainCtx?.voicePlaybookRules?.length ?? 0) > 0 ||
      (brainCtx?.dna?.creatorMemoryRules?.length ?? 0) > 0 ||
      brainCtx?.playbookStatus === 'active' ||
      brainCtx?.radarTasteSummary
  );
  const hasChannelPulse = Boolean((brainCtx?.channelPulseSummary?.topReels?.length ?? 0) > 0);
  return { hasDna, hasBrainMemory, hasChannelPulse };
}

function mapClientDnaToBrainOverrides(
  clientDna: BriefCopilotCreatorDna | null
): Record<string, unknown> | null {
  if (!clientDna) return null;
  const overrides: Record<string, unknown> = {};
  const primaryNiche = clientDna.primaryNiche || clientDna.niche;
  if (clientDna.brandName) overrides.brandName = clientDna.brandName;
  if (clientDna.handle) overrides.handle = clientDna.handle;
  if (primaryNiche) {
    overrides.primaryNiche = primaryNiche;
    overrides.niche = primaryNiche;
  }
  if (Array.isArray(clientDna.secondaryNiches) && clientDna.secondaryNiches.length > 0) {
    overrides.secondaryNiches = clientDna.secondaryNiches;
  }
  if (clientDna.audience) overrides.targetAudience = clientDna.audience;
  if (clientDna.coreOffers) overrides.coreOffers = clientDna.coreOffers;
  if (clientDna.tone) overrides.toneOfVoice = clientDna.tone;
  if (clientDna.voice) overrides.visualVibe = clientDna.voice;
  if (clientDna.goal) overrides.goal = clientDna.goal;
  if (clientDna.gearFormat) overrides.gearFormat = clientDna.gearFormat;
  if (clientDna.contentOutputLanguage) {
    overrides.contentOutputLanguage = clientDna.contentOutputLanguage;
  }
  if (Array.isArray(clientDna.tabooWords) && clientDna.tabooWords.length > 0) {
    overrides.tabooWords = clientDna.tabooWords;
  }
  if (Array.isArray(clientDna.creatorMemoryRules) && clientDna.creatorMemoryRules.length > 0) {
    overrides.creatorMemoryRules = clientDna.creatorMemoryRules;
  }
  return Object.keys(overrides).length > 0 ? overrides : null;
}

async function defaultBriefCopilotModelCaller(
  prompt: string,
  systemInstruction: string
): Promise<string> {
  const { response } = await executeRoutedGenerateContent({
    task: BRIEF_COPILOT_TASK,
    modelOverride: BRIEF_COPILOT_MODEL,
    reasoningOverride: 'low',
    timeoutMs: BRIEF_COPILOT_TIMEOUT_MS,
    params: {
      model: BRIEF_COPILOT_MODEL,
      contents: prompt,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: BRIEF_COPILOT_RESPONSE_SCHEMA,
        temperature: 0.65,
        maxOutputTokens: BRIEF_COPILOT_MAX_OUTPUT_TOKENS,
      },
    },
  });

  const directText = typeof response?.text === 'string' ? response.text : '';
  if (directText.trim()) return directText;
  const candidateText = (
    response as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> }
  )?.candidates?.[0]?.content?.parts?.[0]?.text;
  return typeof candidateText === 'string' ? candidateText : '';
}

async function defaultLoadBrainContext(params: {
  userId: string;
  profileId: string;
  creatorDna?: Record<string, unknown> | null;
  topicHint?: string;
}): Promise<CreatorBrainContext | null> {
  try {
    return await buildBrainContext({
      userId: params.userId,
      profileId: params.profileId,
      taskType: 'script_studio',
      creatorDna: params.creatorDna ?? null,
      topicHint: params.topicHint,
    });
  } catch {
    return null;
  }
}

export async function generateBriefCopilotReply(
  userId: string,
  rawBody: unknown,
  deps?: BriefCopilotServiceDeps
): Promise<BriefCopilotResponsePayload> {
  const nowFn = deps?.nowMs ?? Date.now;
  const startedAt = nowFn();
  const uiLanguage: UiLanguage = normalizeUiLanguage(deps?.uiLanguage);
  const payload = parseBriefCopilotRequest(rawBody, uiLanguage);
  const resolvedProfileId =
    payload.profileId && payload.profileId !== 'default'
      ? payload.profileId
      : deps?.profileIdOverride || payload.profileId || 'default';
  const isGuest = Boolean(deps?.isGuest);

  if (isGuest) {
    const guestLimiter = deps?.guestIpRateLimiter ?? defaultBriefCopilotGuestIpLimiter;
    const ipKey = `ip:${normalizeClientIp(deps?.clientIp)}`;
    const guestRate = guestLimiter.check(ipKey, startedAt);
    if (!guestRate.allowed) {
      throw new BriefCopilotError(
        'RATE_LIMITED',
        429,
        localizeServerError(
          'COPILOT_GUEST_RATE_LIMITED',
          uiLanguage,
          `Guest preview limit reached (${BRIEF_COPILOT_GUEST_RATE_LIMIT_MAX} messages per 10 min). Sign in for higher limits or wait ${guestRate.retryAfterSeconds}s.`,
          { limit: BRIEF_COPILOT_GUEST_RATE_LIMIT_MAX, wait: guestRate.retryAfterSeconds }
        ).error
      );
    }
  } else {
    const limiter = deps?.rateLimiter ?? defaultBriefCopilotRateLimiter;
    const rate = limiter.check(userId, startedAt);
    if (!rate.allowed) {
      throw new BriefCopilotError(
        'RATE_LIMITED',
        429,
        localizeServerError(
          'COPILOT_FAIR_USE_LIMIT',
          uiLanguage,
          `You hit the Ask AI fair-use limit (${BRIEF_COPILOT_RATE_LIMIT_MAX} messages per 10 min). Wait ${rate.retryAfterSeconds}s and try again.`,
          { limit: BRIEF_COPILOT_RATE_LIMIT_MAX, wait: rate.retryAfterSeconds }
        ).error
      );
    }
  }

  // Guests NEVER trigger DB Brain V2 / Channel Pulse / Reel hydration.
  let brainCtx: CreatorBrainContext | null = null;
  let serverBrainPromptBlock = '';
  let enrichedSourceReel = payload.sourceReel;

  if (!isGuest) {
    const loadBrain = deps?.loadBrainContextFn ?? defaultLoadBrainContext;
    const needsCachedReel = Boolean(
      payload.sourceReel?.shortcode &&
        (!payload.sourceReel.transcriptSnippet || !payload.sourceReel.storyStructure)
    );
    const loadCachedReel = deps?.loadCachedReelFn ?? defaultLoadCachedReel;

    const [loadedBrain, cachedReel] = await Promise.all([
      loadBrain({
        userId,
        profileId: resolvedProfileId,
        creatorDna: mapClientDnaToBrainOverrides(payload.creatorDna),
        topicHint: payload.userMessage.slice(0, 120),
      }).catch(() => null),
      needsCachedReel && payload.sourceReel?.shortcode
        ? loadCachedReel(payload.sourceReel.shortcode).catch(() => null)
        : Promise.resolve(null),
    ]);

    brainCtx = loadedBrain;
    if (cachedReel) {
      enrichedSourceReel = mergeSourceReelWithCache(payload.sourceReel, cachedReel);
    }

    if (brainCtx) {
      serverBrainPromptBlock = compileBrainPromptBlock(brainCtx, {
        structuredJsonMode: true,
        skipWorkspaceContext: true,
      });
    }
  }

  const contextUsed = isGuest
    ? {
        hasDna: Boolean(
          payload.creatorDna?.primaryNiche ||
            payload.creatorDna?.niche ||
            payload.creatorDna?.audience ||
            payload.creatorDna?.tone
        ),
        hasBrainMemory: false,
        hasChannelPulse: false,
      }
    : computeBriefCopilotContextUsed(brainCtx, payload.creatorDna);

  const groundedNiche =
    cleanStr(payload.creatorDna?.primaryNiche || payload.creatorDna?.niche, 120) ||
    cleanStr(brainCtx?.dna?.primaryNiche, 120) ||
    null;

  const hasReelTranscript = Boolean(enrichedSourceReel?.transcriptSnippet?.trim());

  const enrichedPayload: BriefCopilotRequestPayload = {
    ...payload,
    sourceReel: enrichedSourceReel,
  };

  const basePrompt = buildBriefCopilotPrompt(enrichedPayload, serverBrainPromptBlock, groundedNiche);
  const draftBriefSnippet = [
    typeof payload.currentBrief?.expressTopic === 'string'
      ? payload.currentBrief.expressTopic
      : typeof payload.currentBrief?.subject === 'string'
        ? payload.currentBrief.subject
        : '',
    ...(Array.isArray(payload.currentBrief?.keyPoints) ? payload.currentBrief.keyPoints : []),
  ]
    .filter(Boolean)
    .join('. ');
  const dynamicPlaybook = routeDynamicPlaybookModules({
    agent: 'adapt_copilot',
    message: payload.userMessage,
    activeView: payload.modalMode,
    hasActiveBrief: Boolean(
      payload.currentBrief?.expressTopic || payload.currentBrief?.subject
    ),
    audioStyle: payload.audioStyle ?? null,
    modalMode: payload.modalMode,
    preferredLanguage: uiLanguage,
  });
  const detectedMsgLang: UiLanguage | null =
    dynamicPlaybook.securityFlags.detectedLanguage &&
    dynamicPlaybook.securityFlags.detectedLanguage !== 'bilingual'
      ? normalizeUiLanguage(dynamicPlaybook.securityFlags.detectedLanguage)
      : null;
  const effectiveTurnLang: UiLanguage = detectedMsgLang ?? uiLanguage;
  const explicitContentLang =
    cleanStr(payload.creatorDna?.contentOutputLanguage, 48) ||
    cleanStr(brainCtx?.dna?.contentOutputLanguage, 48) ||
    null;

  const liveStrategistCtx = buildLiveStrategistTurnContext({
    message: payload.userMessage,
    draftText: draftBriefSnippet || undefined,
    targetDurationSec:
      typeof payload.currentBrief?.targetDurationSec === 'number'
        ? payload.currentBrief.targetDurationSec
        : undefined,
    language: effectiveTurnLang,
  });
  const archetypeMasteryLine = payload.creatorDna
    ? buildArchetypeAndMasteryPromptLine(payload.creatorDna)
    : '';
  const extraStrategistBlocks = [archetypeMasteryLine, liveStrategistCtx].filter(Boolean).join('\n');
  const prompt = extraStrategistBlocks ? `${basePrompt}\n\n${extraStrategistBlocks}` : basePrompt;

  const langDirective = buildAiLanguageDirective({
    uiLanguage: effectiveTurnLang,
    contentLanguage: explicitContentLang,
    scope: 'all_fields',
  });
  const finalLangReminder = buildAiLanguageFinalReminder({
    uiLanguage: effectiveTurnLang,
    contentLanguage: explicitContentLang,
    scope: 'all_fields',
  });
  const finalPrompt = finalLangReminder ? `${prompt}\n\n${finalLangReminder}` : prompt;
  const turnSystemInstruction = `${BRIEF_COPILOT_SYSTEM_INSTRUCTION}\n\n${langDirective}\n\n${dynamicPlaybook.promptBlock}`;
  const caller = deps?.modelCaller ?? defaultBriefCopilotModelCaller;

  let rawModelText: string;
  try {
    rawModelText = await caller(finalPrompt, turnSystemInstruction);
  } catch (err) {
    if (err instanceof BriefCopilotError) throw err;
    throw new BriefCopilotError(
      'UPSTREAM_UNAVAILABLE',
      503,
      localizeServerError(
        'GENERATION_FAILED_SHORT',
        effectiveTurnLang,
        'Ask AI is temporarily busy. Your brief is untouched — try again in a moment.'
      ).error
    );
  }

  if (!rawModelText || !rawModelText.trim()) {
    throw new BriefCopilotError(
      'UPSTREAM_UNAVAILABLE',
      503,
      localizeServerError(
        'UPSTREAM_EMPTY',
        effectiveTurnLang,
        'Ask AI returned an empty response. Your brief is untouched — try again.'
      ).error
    );
  }

  const rawParsed = parseBriefCopilotResponse(rawModelText, payload.mode);
  const guarded = enforceCopilotIntentGuards(
    rawParsed,
    payload.userMessage,
    payload.currentBrief,
    {
      modalMode: payload.modalMode,
      audioStyle: payload.audioStyle ?? null,
      uiLanguage: effectiveTurnLang,
      mode: payload.mode,
      adaptFormatId: payload.adaptFormatId ?? null,
      sourceReel: enrichedSourceReel,
    }
  );
  const reply = cleanStr(guarded.reply, 2400);
  if (!reply && guarded.ideaOptions.length === 0 && !guarded.suggestedPatch) {
    throw new BriefCopilotError(
      'UPSTREAM_UNAVAILABLE',
      503,
      localizeServerError(
        'UPSTREAM_UNAVAILABLE',
        effectiveTurnLang,
        'Ask AI returned an incomplete response. Your brief is untouched — try again.'
      ).error
    );
  }

  const localizedFallbackIdeas: Record<UiLanguage, (n: number) => string> = {
    en: (n) => `Here are ${n} ideas tailored to your niche — tap any card to fill your brief.`,
    de: (n) => `Hier sind ${n} Ideen für deine Nische — tippe auf eine Karte, um dein Brief zu füllen.`,
    ro: (n) => `Iată ${n} idei adaptate nișei tale — apasă pe orice card pentru a completa brief-ul.`,
    es: (n) => `Aquí tienes ${n} ideas adaptadas a tu nicho — toca cualquier tarjeta para rellenar tu brief.`,
    fr: (n) => `Voici ${n} idées adaptées à ta niche — touche une carte pour remplir ton brief.`,
    it: (n) => `Ecco ${n} idee su misura per la tua nicchia — tocca una scheda per compilare il brief.`,
    pt: (n) => `Aqui estão ${n} ideias para o seu nicho — toque em qualquer cartão para preencher o brief.`,
    ru: (n) => `Вот ${n} идей под вашу нишу — нажмите на любую карточку, чтобы заполнить бриф.`,
  };
  const localizedFallbackPatch: Record<UiLanguage, string> = {
    en: 'Here is a suggested update you can apply straight to your brief.',
    de: 'Hier ist ein Änderungsvorschlag, den du direkt auf dein Brief anwenden kannst.',
    ro: 'Iată o actualizare sugerată pe care o poți aplica direct în brief.',
    es: 'Aquí tienes una actualización sugerida que puedes aplicar directamente a tu brief.',
    fr: 'Voici une mise à jour suggérée que tu peux appliquer directement à ton brief.',
    it: 'Ecco un aggiornamento suggerito che puoi applicare direttamente al tuo brief.',
    pt: 'Aqui está uma atualização sugerida que você pode aplicar diretamente ao seu brief.',
    ru: 'Вот предложенное обновление — примените его к брифу в один клик.',
  };

  return {
    ok: true,
    model: BRIEF_COPILOT_MODEL,
    intentMode: guarded.intentMode,
    reply:
      reply ||
      (guarded.ideaOptions.length > 0
        ? localizedFallbackIdeas[effectiveTurnLang](guarded.ideaOptions.length)
        : localizedFallbackPatch[effectiveTurnLang]),
    ideaOptions: guarded.ideaOptions,
    suggestedPatch: guarded.suggestedPatch,
    ...(guarded.briefPatch ? { briefPatch: guarded.briefPatch } : {}),
    followUpChips: guarded.followUpChips,
    contextUsed,
    groundedNiche,
    hasReelTranscript,
    latencyMs: Math.max(0, nowFn() - startedAt),
  };
}

interface AuthedExpressRequest extends Request {
  verifiedActor?: { uid?: string; id?: string; kind?: string };
  user?: { uid?: string };
}

export async function handleBriefCopilotRequest(
  req: AuthedExpressRequest,
  res: Response,
  deps?: BriefCopilotServiceDeps
): Promise<void> {
  const uiLanguage = deps?.uiLanguage ? normalizeUiLanguage(deps.uiLanguage) : getRequestUiLanguage(req);
  const userId = String(
    req.verifiedActor?.uid || req.verifiedActor?.id || req.user?.uid || ''
  ).trim();
  if (!userId) {
    res
      .status(401)
      .json(
        localizeServerError(
          'AUTH_REQUIRED',
          uiLanguage,
          'Please sign in to use the Ask AI Co-Pilot.'
        )
      );
    return;
  }

  const isGuest = deps?.isGuest ?? req.verifiedActor?.kind === 'guest';
  const clientIp =
    deps?.clientIp ??
    normalizeClientIp(
      (req as { ip?: unknown }).ip,
      req.headers?.['x-forwarded-for']
    );
  const headerProfileId =
    typeof req.header === 'function'
      ? cleanStr(req.header('x-active-profile-id'), 120)
      : cleanStr(req.headers?.['x-active-profile-id'], 120);

  try {
    const result = await generateBriefCopilotReply(userId, req.body, {
      ...deps,
      isGuest,
      clientIp,
      uiLanguage,
      profileIdOverride: deps?.profileIdOverride || headerProfileId || undefined,
    });
    res.setHeader('X-Credits-Deducted', '0');
    res.status(200).json(result);
  } catch (err) {
    if (err instanceof BriefCopilotError) {
      if (err.statusCode === 429) {
        res.setHeader('Retry-After', '60');
      }
      res.status(err.statusCode).json({
        ok: false,
        code: err.code,
        error: err.message,
      });
      return;
    }
    res
      .status(503)
      .json(
        localizeServerError(
          'UPSTREAM_UNAVAILABLE',
          uiLanguage,
          'Ask AI is temporarily unavailable. Your brief is untouched — please retry.'
        )
      );
  }
}
