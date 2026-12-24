import { Type } from '@google/genai';
import { safeStructuredCall } from '../src/services/aiRouter.ts';
import { scanTextForTabooWords } from './aiPolicyGates.ts';
import type {
  BeforeAfterRevealMode,
  CinematicAudioMode,
  ComparisonMode,
  ExpressFormatInputs,
  InterviewMode,
  ListicleMode,
  PovStyleMode,
  ScriptCriticBreakdown,
  ScriptCriticViolation,
  ScriptQualityAudit,
  ScriptVisualCriticBreakdown,
  SkitMode,
  StorytellingMode,
  StructureContract,
  TutorialMode,
  VoiceoverToneMode,
} from '../src/types/scriptBrief.ts';
import type { ReelVisualBlueprint } from '../src/types/reelsFeed.ts';
import type { VideoRadarFormatId } from '../src/utils/videoRadarFormats.ts';
import type { FormatDeliverableType } from '../src/utils/formatAdaptRegistry.ts';
import {
  isDeepVisualAdaptFormatId,
  normalizeBeforeAfterRevealMode,
  normalizeCinematicAudioMode,
  normalizeComparisonMode,
  normalizeInterviewMode,
  normalizeListicleMode,
  normalizePovStyleMode,
  normalizeSkitMode,
  normalizeStorytellingMode,
  normalizeTutorialMode,
  normalizeVoiceoverToneMode,
} from '../src/utils/formatAdaptRegistry.ts';
import {
  BEFORE_AFTER_CRITIC_RESPONSE_SCHEMA,
  buildBeforeAfterCriticPrompt,
  buildDeepFormatRevisionPrompt,
  buildListicleTipsCriticPrompt,
  buildPovDayInLifeCriticPrompt,
  buildSkitCharacterCriticPrompt,
  buildSplitScreenComparisonCriticPrompt,
  buildStorytellingMinidocCriticPrompt,
  buildStreetInterviewCriticPrompt,
  buildTutorialBreakdownCriticPrompt,
  buildVisualShotListCriticPrompt,
  buildVisualShotListRevisionPrompt,
  buildVoiceoverBrollCriticPrompt,
  LISTICLE_TIPS_CRITIC_RESPONSE_SCHEMA,
  normalizeVisualBreakdownFromAi,
  POV_DAY_IN_LIFE_CRITIC_RESPONSE_SCHEMA,
  runDeterministicBeforeAfterCriticChecks,
  runDeterministicListicleTipsCriticChecks,
  runDeterministicPovDayInLifeCriticChecks,
  runDeterministicShotListCriticChecks,
  runDeterministicSkitCharacterCriticChecks,
  runDeterministicSplitScreenComparisonCriticChecks,
  runDeterministicStorytellingMinidocCriticChecks,
  runDeterministicStreetInterviewCriticChecks,
  runDeterministicTutorialBreakdownCriticChecks,
  runDeterministicVoiceoverBrollCriticChecks,
  SKIT_CHARACTER_CRITIC_RESPONSE_SCHEMA,
  SPLIT_SCREEN_COMPARISON_CRITIC_RESPONSE_SCHEMA,
  STORYTELLING_MINIDOC_CRITIC_RESPONSE_SCHEMA,
  STREET_INTERVIEW_CRITIC_RESPONSE_SCHEMA,
  TUTORIAL_BREAKDOWN_CRITIC_RESPONSE_SCHEMA,
  VISUAL_SHOT_LIST_CRITIC_RESPONSE_SCHEMA,
  VOICEOVER_BROLL_CRITIC_RESPONSE_SCHEMA,
} from './formatAdaptRegistry.ts';

export const CRITIC_PASS_THRESHOLD_SCORE = 80;
export const CRITIC_PASS_MIN_BEAT1_SCORE = 20;
export const CRITIC_PASS_MIN_VOICE_SCORE = 13;
export const CRITIC_MAX_OUTPUT_TOKENS = 3072;
export const CRITIC_TIMEOUT_MS = 10_000;
export const CRITIC_SURGICAL_REVISION_TIMEOUT_MS = 18_000;
export const TARGET_WORDS_PER_SEC = 2.4;

export interface CriticScriptBeatInput {
  index?: number;
  section?: string;
  label?: string;
  timeSegment?: string;
  spokenScript?: string;
  spokenText?: string;
  visualCue?: string;
  cameraAndFraming?: string;
  actionAndLighting?: string;
  notesOrDeliverable?: string;
  deliveryNote?: string;
  audioOrCutCue?: string;
  onScreenText?: string;
  referenceBeatLabel?: string;
}

export interface CriticScriptInput {
  title?: string;
  goal?: string;
  timeline: CriticScriptBeatInput[];
}

export interface ScriptCriticResult {
  score: number;
  passed: boolean;
  breakdown: ScriptCriticBreakdown;
  visualBreakdown?: ScriptVisualCriticBreakdown;
  formatRubricBreakdown?: Record<string, number>;
  violations: ScriptCriticViolation[];
  failedOpen?: boolean;
}

export interface ScriptCriticServiceDeps {
  callCriticAiFn?: (params: {
    prompt: string;
    systemInstruction: string;
    timeoutMs: number;
    maxOutputTokens?: number;
    isCompactRetry?: boolean;
    responseSchema?: Record<string, unknown>;
  }) => Promise<Record<string, unknown>>;
  callReviseAiFn?: (params: {
    prompt: string;
    systemInstruction: string;
    timeoutMs: number;
  }) => Promise<Record<string, unknown>>;
}

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function cleanCriticText(raw: unknown, maxLen = 280): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

const REPEAT_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'your', 'about', 'what',
  'when', 'where', 'which', 'while', 'will', 'must', 'only', 'just', 'then', 'than',
  'have', 'has', 'had', 'are', 'was', 'were', 'you', 'they', 'their', 'there', 'here',
]);

export function findLeakedTabooWords(
  spokenTexts: ReadonlyArray<string>,
  tabooWords: ReadonlyArray<string> = []
): string[] {
  if (!tabooWords || tabooWords.length === 0) return [];
  const leaked = new Set<string>();
  const mutableTaboo = [...tabooWords];
  for (const line of spokenTexts) {
    for (const hit of scanTextForTabooWords(line, mutableTaboo)) {
      leaked.add(String(hit).toLowerCase());
    }
  }
  return Array.from(leaked);
}

export function detectAdjacentBeatPhraseRepetitions(
  spokenTexts: ReadonlyArray<string>
): string[] {
  const normalizeWords = (text: string): string[] =>
    String(text || '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
      .split(/\s+/)
      .filter(Boolean);

  const repeated = new Set<string>();
  for (let i = 0; i < spokenTexts.length - 1; i += 1) {
    const aWords = normalizeWords(spokenTexts[i]);
    const bWords = normalizeWords(spokenTexts[i + 1]);
    if (aWords.length < 4 || bWords.length < 4) continue;
    const bFourGrams = new Set<string>();
    for (let k = 0; k <= bWords.length - 4; k += 1) {
      bFourGrams.add(bWords.slice(k, k + 4).join(' '));
    }
    for (let k = 0; k <= aWords.length - 4; k += 1) {
      const slice = aWords.slice(k, k + 4);
      const nonStopCount = slice.filter((w) => w.length >= 3 && !REPEAT_STOPWORDS.has(w)).length;
      if (nonStopCount < 2) continue;
      const gram = slice.join(' ');
      if (bFourGrams.has(gram)) {
        repeated.add(gram);
      }
    }
  }
  return Array.from(repeated);
}

export function detectHardCriticalScriptViolations(params: {
  script: CriticScriptInput;
  structureContract?: StructureContract | null;
  targetDurationSec: number;
  tabooWords?: string[];
  budgetCheck?: ReturnType<typeof computeRuntimeWordBudgetScore>;
}): ScriptCriticViolation[] {
  const timeline = Array.isArray(params.script?.timeline) ? params.script.timeline : [];
  const spokenTexts = timeline.map((b) =>
    cleanCriticText(b.spokenScript ?? b.spokenText ?? '', 1200)
  );
  const hard: ScriptCriticViolation[] = [];

  if (
    timeline.length === 0 ||
    (params.structureContract?.beatPlan?.length &&
      timeline.length < params.structureContract.beatPlan.length)
  ) {
    hard.push({
      beatIndex: 0,
      code: 'missing_beats',
      issue: `Missing beats: generated ${timeline.length} vs expected ${params.structureContract?.beatPlan?.length || 1}.`,
      concreteFix: 'Restore all missing beats in the exact contract order.',
    });
  }

  for (let i = 0; i < spokenTexts.length; i += 1) {
    const words = spokenTexts[i] ? spokenTexts[i].split(/\s+/).filter(Boolean).length : 0;
    if (words < 2) {
      hard.push({
        beatIndex: i + 1,
        code: 'empty_spoken_copy',
        issue: `Beat ${i + 1} has empty or stub spoken copy.`,
        concreteFix: `Write concise spoken dialogue for Beat ${i + 1} executing its assigned role.`,
      });
    }
  }

  if (params.tabooWords && params.tabooWords.length > 0) {
    for (let i = 0; i < spokenTexts.length; i += 1) {
      const hits = scanTextForTabooWords(spokenTexts[i], params.tabooWords);
      if (hits.length > 0) {
        hard.push({
          beatIndex: i + 1,
          code: 'taboo_word_leak',
          issue: `Taboo word leaked in Beat ${i + 1}: ${hits.join(', ')}.`,
          concreteFix: `Remove taboo phrase(s) (${hits.join(', ')}) and rewrite naturally in the creator's voice.`,
        });
      }
    }
  }

  const budget =
    params.budgetCheck ?? computeRuntimeWordBudgetScore(spokenTexts, params.targetDurationSec);
  const severeMin = Math.round(budget.targetWords * 0.55);
  const severeMax = Math.round(budget.targetWords * 1.45);
  if (budget.actualWords === 0 || budget.actualWords < severeMin || budget.actualWords > severeMax) {
    hard.push({
      beatIndex: 0,
      code: 'severe_word_budget_blowout',
      severity: 'high',
      issue: `Severe word-budget blowout: ${budget.actualWords} words vs ~${budget.targetWords} target (severe bounds ${severeMin}–${severeMax}).`,
      concreteFix:
        budget.actualWords < severeMin
          ? `Expand body beats substantially toward ~${budget.targetWords} total spoken words.`
          : `Trim redundant filler across beats back toward ~${budget.targetWords} total spoken words.`,
    });
  }

  return hard;
}

const IMPOSSIBLE_CLOCK_REGEX = /\b(\d+):([6-9]\d)\b/g;

/**
 * Deterministically normalizes impossible clock strings such as `0:79` -> `1:19` or `0:60` -> `1:00`.
 */
export function normalizeClockTimestampsInText(text: string): string {
  if (!text || typeof text !== 'string') return text;
  return text.replace(IMPOSSIBLE_CLOCK_REGEX, (_match, rawMin: string, rawSec: string) => {
    const mins = Number(rawMin);
    const secs = Number(rawSec);
    if (!Number.isFinite(mins) || !Number.isFinite(secs) || secs < 60) {
      return `${rawMin}:${rawSec}`;
    }
    const totalSec = mins * 60 + secs;
    const outMin = Math.floor(totalSec / 60);
    const outSec = totalSec % 60;
    return `${outMin}:${outSec < 10 ? `0${outSec}` : outSec}`;
  });
}

/**
 * Scans timeline beats (timeSegment, audioOrCutCue, visualCue, deliveryNote) for impossible clock strings (e.g. `0:79`).
 */
export function detectImpossibleClockTimestamps(
  script: CriticScriptInput
): ScriptCriticViolation[] {
  const violations: ScriptCriticViolation[] = [];
  const timeline = Array.isArray(script.timeline) ? script.timeline : [];
  for (let i = 0; i < timeline.length; i++) {
    const beat = timeline[i];
    const fields = [beat.timeSegment, beat.audioOrCutCue, beat.visualCue, beat.deliveryNote]
      .filter((s): s is string => typeof s === 'string' && s.length > 0);
    for (const field of fields) {
      const match = field.match(/\b(\d+):([6-9]\d)\b/);
      if (match) {
        const badClock = match[0];
        const fixedClock = normalizeClockTimestampsInText(badClock);
        violations.push({
          beatIndex: i + 1,
          code: 'impossible_clock_timestamp',
          severity: 'high',
          issue: `Beat ${i + 1} contains impossible clock timestamp "${badClock}" (seconds >= 60).`,
          concreteFix: `Replace "${badClock}" with valid M:SS format "${fixedClock}".`,
        });
        break;
      }
    }
  }
  return violations;
}

/**
 * Deterministically normalizes impossible clock strings (e.g. `0:79` -> `1:19`) across a full script object.
 */
export function normalizeScriptClockTimestamps<
  TScript extends {
    timeline?: Array<{
      timeSegment?: string;
      audioOrCutCue?: string;
      visualCue?: string;
      deliveryNote?: string;
    }>;
    sections?: Array<{
      timecode?: string;
      visual_cue?: string;
      delivery_note?: string;
    }>;
    audioDirection?: string;
  },
>(script: TScript): TScript {
  const nextTimeline = Array.isArray(script.timeline)
    ? script.timeline.map((b) => ({
        ...b,
        ...(typeof b.timeSegment === 'string'
          ? { timeSegment: normalizeClockTimestampsInText(b.timeSegment) }
          : {}),
        ...(typeof b.audioOrCutCue === 'string'
          ? { audioOrCutCue: normalizeClockTimestampsInText(b.audioOrCutCue) }
          : {}),
        ...(typeof b.visualCue === 'string'
          ? { visualCue: normalizeClockTimestampsInText(b.visualCue) }
          : {}),
        ...(typeof b.deliveryNote === 'string'
          ? { deliveryNote: normalizeClockTimestampsInText(b.deliveryNote) }
          : {}),
      }))
    : script.timeline;

  const nextSections = Array.isArray(script.sections)
    ? script.sections.map((s) => ({
        ...s,
        ...(typeof s.timecode === 'string'
          ? { timecode: normalizeClockTimestampsInText(s.timecode) }
          : {}),
        ...(typeof s.visual_cue === 'string'
          ? { visual_cue: normalizeClockTimestampsInText(s.visual_cue) }
          : {}),
        ...(typeof s.delivery_note === 'string'
          ? { delivery_note: normalizeClockTimestampsInText(s.delivery_note) }
          : {}),
      }))
    : script.sections;

  return {
    ...script,
    ...(nextTimeline !== undefined ? { timeline: nextTimeline } : {}),
    ...(nextSections !== undefined ? { sections: nextSections } : {}),
    ...(typeof script.audioDirection === 'string'
      ? { audioDirection: normalizeClockTimestampsInText(script.audioDirection) }
      : {}),
  };
}

const DEAD_AI_IDIOM_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'reinventing the wheel', regex: /\breinvent(?:ing)?\s+the\s+wheel\b/i },
  { label: 'do the heavy lifting', regex: /\b(?:do|doing|does)\s+the\s+heavy\s+lifting\b/i },
  { label: 'run it on autopilot', regex: /\b(?:run(?:s|ning)?\s+(?:it\s+)?on\s+autopilot|on\s+autopilot)\b/i },
  {
    label: "doesn't lie cliché ending",
    regex: /\b(?:math|numbers|data|proof|results|camera|footage|timeline|metrics|truth)\s+(?:doesn't|does\s+not|don't|do\s+not)\s+lie\b|\bdoesn't\s+lie[.!?]*$/i,
  },
  { label: "in today's fast-paced world", regex: /\bin\s+today['’]s\s+fast[- ]paced\s+world\b/i },
  { label: 'game-changer', regex: /\bgame[- ]changer\b/i },
  { label: 'secret sauce', regex: /\bsecret\s+sauce\b/i },
  { label: "let's dive in", regex: /\blet['’]s\s+dive\s+in\b/i },
  { label: 'unlock the power', regex: /\bunlock\s+(?:the\s+)?(?:power|potential|secrets?)\b/i },
];

const NON_FOLLOW_CTA_TYPES = new Set([
  'self_dm_share',
  'comment_keyword',
  'save_reference',
  'hard_cut_none',
]);

/**
 * Deterministically flags stacked dead AI clichés and unsolicited "follow for more" CTAs
 * when the target CTA mechanic is self-DM/share/comment/save/hard-cut.
 */
export function detectDeadAiIdioms(
  spokenTexts: ReadonlyArray<string>,
  targetCtaType?: string | null
): ScriptCriticViolation[] {
  const violations: ScriptCriticViolation[] = [];
  const normalizedTargetCta = String(targetCtaType || '')
    .trim()
    .toLowerCase();
  const forbidUnsolicitedFollow =
    NON_FOLLOW_CTA_TYPES.has(normalizedTargetCta) ||
    /\b(self[-_ ]?dm|share|comment|save|hard[-_ ]?cut|clean[-_ ]?cut)\b/i.test(normalizedTargetCta);

  for (let i = 0; i < spokenTexts.length; i++) {
    const line = String(spokenTexts[i] || '').trim();
    if (!line) continue;

    for (const pattern of DEAD_AI_IDIOM_PATTERNS) {
      if (pattern.regex.test(line)) {
        violations.push({
          beatIndex: i + 1,
          code: 'voice_cliche',
          severity: 'high',
          issue: `Beat ${i + 1} uses dead AI cliché "${pattern.label}" instead of grounded human creator phrasing.`,
          concreteFix: `Replace "${pattern.label}" in Beat ${i + 1} with a concrete, specific creator observation in natural spoken phrasing matching the script language.`,
        });
      }
    }

    if (forbidUnsolicitedFollow && /(?:,\s*and\s+)?follow\s+(?:me\s+)?for\s+more\b/i.test(line)) {
      violations.push({
        beatIndex: i + 1,
        code: 'voice_cliche',
        severity: 'high',
        issue: `Beat ${i + 1} appends an unsolicited "follow for more" CTA that conflicts with target CTA mechanic "${normalizedTargetCta}".`,
        concreteFix: `Remove "follow for more" from Beat ${i + 1} and match the target "${normalizedTargetCta}" closing mechanic.`,
      });
    }
  }

  return violations;
}

const UNRESOLVED_OPEN_REFERENT_REGEX =
  /\b(the\s+one\s+thing|this\s+one\s+habit|the\s+one\s+mistake|this\s+one\s+trick|this\s+one\s+rule|the\s+one\s+secret|one\s+simple\s+thing|this\s+single\s+shift)\b/i;

/**
 * Deterministically flags Beat 1 hooks that open an unresolved referent
 * ("the one thing...", "this one habit...", "the one mistake...") without either:
 * (a) naming the concrete referent inside Beat 1, OR
 * (b) transitioning directly into its concrete reveal at the start of Beat 2.
 */
export function detectIncompleteBeat1OpenClause(
  beat1Spoken: string,
  beat2Spoken: string
): ScriptCriticViolation | null {
  const b1 = String(beat1Spoken || '').replace(/\s+/g, ' ').trim();
  const b2 = String(beat2Spoken || '').replace(/\s+/g, ' ').trim();
  if (!b1) return null;

  const refMatch = b1.match(UNRESOLVED_OPEN_REFERENT_REGEX);
  if (!refMatch) {
    // Also detect dangling grammatical cliffhangers like ending Beat 1 on "... is" / "... because" / "... that"
    if (/\b(is|was|are|because|that|which|when|if|to)\s*[.,:;—–-]*$/i.test(b1)) {
      return {
        beatIndex: 1,
        code: 'beat1_incomplete_open_clause',
        severity: 'high',
        issue: 'Beat 1 ends mid-clause on a dangling connector without completing the hook thought.',
        concreteFix:
          'Complete the opening hook sentence cleanly in Beat 1 with a crisp, punchy claim or concrete tease.',
      };
    }
    return null;
  }

  const matchedPhrase = refMatch[1];
  const afterMatch = b1.slice((refMatch.index ?? 0) + matchedPhrase.length).trim();

  // Check if Beat 1 itself names the referent (e.g., "The one mistake killing your edits is cutting on motion too late" or "The one thing I changed: shooting in manual white balance")
  const namedInBeat1 =
    /^(?:[a-z0-9'’,\s-]{0,45})?(?::|—|--|\bis\b|\bwas\b|\bisn't\b|\bcalled\b|\bmeans\b)\s+[a-z0-9'’]{3,}/i.test(
      afterMatch
    ) && !/\b(?:is|was)\s+(?:this|that|it|here|simple|crazy|insane|huge|wild|shocking)[.!?]*$/i.test(
      afterMatch
    );
  if (namedInBeat1) return null;

  // Check if Beat 2 opens directly with the concrete reveal (e.g., "It's ...", "Step 1: ...", "First, ...", "You're ...", "Most people start by ...", "Cut on ...", "Here it is: ...")
  const beat2FirstClause = b2.split(/[.!?]/)[0]?.trim() || '';
  const revealedAtStartOfBeat2 =
    /^(?:it['’]s|that['’]s|this\s+is|the\s+mistake\s+is|the\s+habit\s+is|the\s+thing\s+is|here['’]s\s+what\s+it\s+is|first[,:]|step\s*1\b|number\s*one\b|stop\s+[a-z]+ing\b|start\s+[a-z]+ing\b|most\s+\w+\s+(?:skip|miss|forget|overlook|rush|use|shoot|edit|start))/i.test(
      beat2FirstClause
    );
  if (revealedAtStartOfBeat2) return null;

  return {
    beatIndex: 1,
    code: 'beat1_incomplete_open_clause',
    severity: 'high',
    issue: `Beat 1 opens an unresolved referent ("${matchedPhrase}") without naming it in Beat 1 or revealing it immediately at the start of Beat 2.`,
    concreteFix: `Either name what "${matchedPhrase}" actually is inside Beat 1, or open Beat 2 immediately by naming/revealing it ("It's ...").`,
  };
}

/**
 * Pure deterministic word-budget scorer anchored to ~2.4 spoken words/sec (±25% tolerance).
 */
export function computeRuntimeWordBudgetScore(
  spokenTexts: ReadonlyArray<string>,
  targetDurationSec: number
): {
  score: number;
  actualWords: number;
  targetWords: number;
  minOkWords: number;
  maxOkWords: number;
  violation: ScriptCriticViolation | null;
} {
  const safeDuration = Math.max(10, Math.min(180, Number(targetDurationSec) || 35));
  const targetWords = Math.round(safeDuration * TARGET_WORDS_PER_SEC);
  const minOkWords = Math.max(8, Math.round(targetWords * 0.75));
  const maxOkWords = Math.round(targetWords * 1.25);

  const combined = spokenTexts
    .map((s) => String(s || '').trim())
    .filter(Boolean)
    .join(' ');
  const actualWords = combined ? combined.split(/\s+/).filter(Boolean).length : 0;

  if (actualWords >= minOkWords && actualWords <= maxOkWords) {
    return {
      score: 15,
      actualWords,
      targetWords,
      minOkWords,
      maxOkWords,
      violation: null,
    };
  }

  if (actualWords === 0) {
    return {
      score: 0,
      actualWords: 0,
      targetWords,
      minOkWords,
      maxOkWords,
      violation: {
        beatIndex: 0,
        code: 'runtime_word_budget',
        issue: `Total spoken script is 0 words; target for ${safeDuration}s is ${minOkWords}–${maxOkWords} words (~2.4 words/sec).`,
        concreteFix: `Write concise spoken dialogue totaling ${minOkWords}–${maxOkWords} words across all beats.`,
      },
    };
  }

  const diffRatio =
    actualWords < minOkWords
      ? (minOkWords - actualWords) / Math.max(1, minOkWords)
      : (actualWords - maxOkWords) / Math.max(1, maxOkWords);

  const score = Math.max(2, Math.min(12, Math.round(14 - diffRatio * 20)));
  const directionHint =
    actualWords < minOkWords
      ? `Expand body beats cleanly by ~${minOkWords - actualWords} words without padding Beat 1.`
      : `Trim filler words across middle/closing beats by ~${actualWords - maxOkWords} words to stay snappy.`;

  return {
    score,
    actualWords,
    targetWords,
    minOkWords,
    maxOkWords,
    violation: {
      beatIndex: 0,
      code: 'runtime_word_budget',
      issue: `Spoken word count is ${actualWords} words vs ${minOkWords}–${maxOkWords} target (~${targetWords} words @ 2.4 words/sec for ${safeDuration}s).`,
      concreteFix: directionHint,
    },
  };
}

async function defaultCallCriticAi(params: {
  prompt: string;
  systemInstruction: string;
  timeoutMs: number;
  maxOutputTokens?: number;
  isCompactRetry?: boolean;
  responseSchema?: Record<string, unknown>;
}): Promise<Record<string, unknown>> {
  const maxOutputTokens = params.maxOutputTokens ?? CRITIC_MAX_OUTPUT_TOKENS;
  const result = await safeStructuredCall<Record<string, unknown>>({
    task: 'script-critic',
    contents: params.prompt,
    systemInstruction: params.systemInstruction,
    ...(params.responseSchema ? { responseSchema: params.responseSchema } : {}),
    reasoningOverride: params.isCompactRetry ? 'minimal' : 'low',
    maxOutputTokens,
    timeoutMs: params.timeoutMs,
    skipCreatorContext: true,
    throwOnQuotaOrAuthError: false,
    buildFallback: () => ({}),
    validate: (parsed) => {
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ok: false, errors: ['Expected JSON object'] };
      }
      const rec = parsed as Record<string, unknown>;
      if (
        rec.beat1HookFidelity === undefined &&
        rec.beatJobAlignment === undefined &&
        rec.openingVisualHook === undefined &&
        rec.shotVarietyAndRhythm === undefined &&
        rec.openingVoVisualHook === undefined &&
        rec.contrastOpeningHook === undefined &&
        rec.midActionOpeningHook === undefined &&
        rec.inMediasResHook === undefined &&
        rec.resultFirstHook === undefined &&
        rec.quantifiedHookPromise === undefined &&
        rec.instantContrastHook === undefined &&
        rec.polarizingOpenerOrTeaser === undefined &&
        rec.midConflictOpening === undefined &&
        rec.score === undefined &&
        rec.violations === undefined
      ) {
        return { ok: false, errors: ['Missing required critic rubric fields'] };
      }
      return { ok: true };
    },
  });
  if (!result.ok || result.usedFallback) {
    throw new Error(result.failureReason || 'Critic AI call failed');
  }
  return result.data;
}

function isValidCriticAiPayload(raw: unknown): raw is Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const rec = raw as Record<string, unknown>;
  return (
    rec.beat1HookFidelity !== undefined ||
    rec.beatJobAlignment !== undefined ||
    rec.transitionContinuity !== undefined ||
    rec.voiceAndAntiCliche !== undefined ||
    rec.score !== undefined ||
    Array.isArray(rec.violations)
  );
}

async function gradeVisualShotListAgainstContract(
  params: {
    script: CriticScriptInput;
    targetDurationSec: number;
    tabooWords?: string[];
    creatorNiche?: string;
    audioMode: CinematicAudioMode;
    visualBlueprint?: ReelVisualBlueprint | null;
  },
  deps: ScriptCriticServiceDeps = {}
): Promise<ScriptCriticResult> {
  const cleanAudioMode = normalizeCinematicAudioMode(params.audioMode);
  const timeline = params.script.timeline || [];
  const tabooWords = params.tabooWords || [];

  const deterministicViolations = runDeterministicShotListCriticChecks({
    timeline,
    audioMode: cleanAudioMode,
  });

  // Check taboo words across all visual & spoken shot text
  if (tabooWords.length > 0) {
    const allTexts = timeline.map((b) =>
      [
        b.section ?? b.label ?? '',
        b.cameraAndFraming ?? '',
        b.actionAndLighting ?? '',
        b.visualCue ?? '',
        b.audioOrCutCue ?? '',
        b.onScreenText ?? '',
        b.spokenScript ?? b.spokenText ?? '',
      ].join(' ')
    );
    const leaked = findLeakedTabooWords(allTexts, tabooWords);
    for (const word of leaked) {
      deterministicViolations.push({
        beatIndex: 0,
        code: 'TABOO_WORD_LEAK',
        severity: 'high',
        issue: `Forbidden taboo word "${word}" appears in the shot list.`,
        concreteFix: `Remove "${word}" cleanly across all shot descriptions and captions.`,
      });
    }
  }

  const hasHardFailure = deterministicViolations.some((v) => v.severity === 'high');
  const callCritic = deps.callCriticAiFn || defaultCallCriticAi;
  const { systemInstruction, prompt } = buildVisualShotListCriticPrompt({
    title: params.script.title,
    timeline,
    audioMode: cleanAudioMode,
    targetDurationSec: params.targetDurationSec,
    creatorNiche: params.creatorNiche,
    visualBlueprint: params.visualBlueprint,
  });

  const toCompatBreakdown = (vb: ScriptVisualCriticBreakdown): ScriptCriticBreakdown => ({
    beat1HookFidelity: vb.openingVisualHook,
    beatJobAlignment: vb.shotVarietyAndRhythm,
    transitionContinuity: Math.min(20, Math.round((vb.transitionAndAudioSync / 15) * 20)),
    voiceAndAntiCliche: Math.min(15, vb.lightingAndMoodCoherence),
    runtimeWordBudget: Math.min(15, Math.round((vb.dnaGearAndShootability / 20) * 15)),
  });

  try {
    const rawAi = await callCritic({
      prompt,
      systemInstruction,
      timeoutMs: CRITIC_TIMEOUT_MS,
      maxOutputTokens: CRITIC_MAX_OUTPUT_TOKENS,
      responseSchema: VISUAL_SHOT_LIST_CRITIC_RESPONSE_SCHEMA,
    });

    const visualBreakdown = normalizeVisualBreakdownFromAi(rawAi);
    const aiViolations: ScriptCriticViolation[] = Array.isArray(rawAi.violations)
      ? rawAi.violations
          .map((item) => {
            if (!item || typeof item !== 'object') return null;
            const rec = item as Record<string, unknown>;
            const issue = cleanCriticText(rec.issue, 220);
            const concreteFix = cleanCriticText(rec.concreteFix, 240);
            if (!issue) return null;
            return {
              beatIndex: clampInt(rec.beatIndex, 0, Math.max(1, timeline.length), 0),
              code: cleanCriticText(rec.code, 64) || 'VISUAL_CRAFT_ISSUE',
              severity:
                rec.severity === 'high' || rec.severity === 'medium' || rec.severity === 'low'
                  ? rec.severity
                  : 'medium',
              issue,
              concreteFix: concreteFix || 'Tighten the visual framing, lighting, or cut cue.',
            } as ScriptCriticViolation;
          })
          .filter((v): v is ScriptCriticViolation => v !== null)
      : [];

    const mergedViolations: ScriptCriticViolation[] = [...deterministicViolations];
    const seenKeys = new Set(mergedViolations.map((v) => `${v.beatIndex}:${v.code}`));
    for (const v of aiViolations) {
      const k = `${v.beatIndex}:${v.code}`;
      if (!seenKeys.has(k)) {
        seenKeys.add(k);
        mergedViolations.push(v);
      }
    }

    let score =
      visualBreakdown.openingVisualHook +
      visualBreakdown.shotVarietyAndRhythm +
      visualBreakdown.dnaGearAndShootability +
      visualBreakdown.transitionAndAudioSync +
      visualBreakdown.lightingAndMoodCoherence;
    if (hasHardFailure) {
      score = Math.min(score, CRITIC_PASS_THRESHOLD_SCORE - 12);
    }

    const passed =
      !hasHardFailure &&
      score >= CRITIC_PASS_THRESHOLD_SCORE &&
      visualBreakdown.openingVisualHook >= CRITIC_PASS_MIN_BEAT1_SCORE;

    return {
      score,
      passed,
      breakdown: toCompatBreakdown(visualBreakdown),
      visualBreakdown,
      violations: mergedViolations,
    };
  } catch {
    // Deterministic fail-open for visual shot list
    const fallbackVisual: ScriptVisualCriticBreakdown = {
      openingVisualHook: hasHardFailure ? 14 : 21,
      shotVarietyAndRhythm: hasHardFailure ? 16 : 21,
      dnaGearAndShootability: hasHardFailure ? 12 : 17,
      transitionAndAudioSync: hasHardFailure ? 9 : 13,
      lightingAndMoodCoherence: hasHardFailure ? 10 : 13,
    };
    const fallbackScore =
      fallbackVisual.openingVisualHook +
      fallbackVisual.shotVarietyAndRhythm +
      fallbackVisual.dnaGearAndShootability +
      fallbackVisual.transitionAndAudioSync +
      fallbackVisual.lightingAndMoodCoherence;
    return {
      score: fallbackScore,
      passed: !hasHardFailure,
      breakdown: toCompatBreakdown(fallbackVisual),
      visualBreakdown: fallbackVisual,
      violations: deterministicViolations,
      failedOpen: true,
    };
  }
}

function parseAiCriticViolations(
  rawViolations: unknown,
  timelineLength: number,
  defaultCode: string,
  defaultFix: string
): ScriptCriticViolation[] {
  if (!Array.isArray(rawViolations)) return [];
  return rawViolations
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const rec = item as Record<string, unknown>;
      const issue = cleanCriticText(rec.issue, 220);
      const concreteFix = cleanCriticText(rec.concreteFix, 240);
      if (!issue) return null;
      return {
        beatIndex: clampInt(rec.beatIndex, 0, Math.max(1, timelineLength), 0),
        code: cleanCriticText(rec.code, 64) || defaultCode,
        severity:
          rec.severity === 'high' || rec.severity === 'medium' || rec.severity === 'low'
            ? rec.severity
            : 'medium',
        issue,
        concreteFix: concreteFix || defaultFix,
      } as ScriptCriticViolation;
    })
    .filter((v): v is ScriptCriticViolation => v !== null);
}

function mergeCriticViolations(
  deterministic: ScriptCriticViolation[],
  aiViolations: ScriptCriticViolation[]
): ScriptCriticViolation[] {
  const merged: ScriptCriticViolation[] = [...deterministic];
  const seen = new Set(merged.map((v) => `${v.beatIndex}:${v.code}`));
  for (const v of aiViolations) {
    const k = `${v.beatIndex}:${v.code}`;
    if (!seen.has(k)) {
      seen.add(k);
      merged.push(v);
    }
  }
  return merged;
}

async function gradeVoiceoverBrollAgainstContract(
  params: {
    script: CriticScriptInput;
    targetDurationSec: number;
    tabooWords?: string[];
    creatorNiche?: string;
    targetCtaType?: string | null;
    voTone: VoiceoverToneMode;
    visualBlueprint?: ReelVisualBlueprint | null;
  },
  deps: ScriptCriticServiceDeps = {}
): Promise<ScriptCriticResult> {
  const cleanTone = normalizeVoiceoverToneMode(params.voTone);
  const timeline = params.script.timeline || [];
  const tabooWords = params.tabooWords || [];
  const spokenTexts = timeline.map((b) =>
    cleanCriticText(b.spokenScript ?? b.spokenText ?? '', 1200)
  );
  const budgetCheck = computeRuntimeWordBudgetScore(spokenTexts, params.targetDurationSec);

  const deterministicViolations: ScriptCriticViolation[] = [
    ...runDeterministicVoiceoverBrollCriticChecks({ timeline }),
    ...detectDeadAiIdioms(spokenTexts, params.targetCtaType),
    ...detectImpossibleClockTimestamps(params.script),
  ];

  if (tabooWords.length > 0) {
    const allTexts = timeline.map((b) =>
      [
        b.section ?? b.label ?? '',
        b.cameraAndFraming ?? '',
        b.actionAndLighting ?? '',
        b.visualCue ?? '',
        b.audioOrCutCue ?? '',
        b.onScreenText ?? '',
        b.spokenScript ?? b.spokenText ?? '',
      ].join(' ')
    );
    const leaked = findLeakedTabooWords(allTexts, tabooWords);
    for (const word of leaked) {
      deterministicViolations.push({
        beatIndex: 0,
        code: 'TABOO_WORD_LEAK',
        severity: 'high',
        issue: `Forbidden taboo word "${word}" appears in the voiceover storyboard.`,
        concreteFix: `Remove "${word}" cleanly across all voiceover lines and B-roll cues.`,
      });
    }
  }

  if (budgetCheck.violation) {
    deterministicViolations.push(budgetCheck.violation);
  }

  const hasTalkingToCamera = deterministicViolations.some(
    (v) => v.code === 'TALKING_TO_CAMERA_FORBIDDEN_IN_VO_BROLL'
  );
  const hasDeadIdiom = deterministicViolations.some((v) => v.code === 'voice_cliche');
  const hasHardFailure = deterministicViolations.some((v) => v.severity === 'high');

  const callCritic = deps.callCriticAiFn || defaultCallCriticAi;
  const { systemInstruction, prompt } = buildVoiceoverBrollCriticPrompt({
    title: params.script.title,
    timeline,
    voTone: cleanTone,
    targetDurationSec: params.targetDurationSec,
    creatorNiche: params.creatorNiche,
    visualBlueprint: params.visualBlueprint,
  });

  const toCompat = (rb: {
    openingVoVisualHook: number;
    visualVoCounterpoint: number;
    voiceAndAntiCliche: number;
    dnaGearShootability: number;
    runtimeWordBudget: number;
  }): ScriptCriticBreakdown => ({
    beat1HookFidelity: rb.openingVoVisualHook,
    beatJobAlignment: rb.visualVoCounterpoint,
    transitionContinuity: Math.min(20, Math.round((rb.dnaGearShootability / 15) * 20)),
    voiceAndAntiCliche: Math.min(15, Math.round((rb.voiceAndAntiCliche / 20) * 15)),
    runtimeWordBudget: rb.runtimeWordBudget,
  });

  try {
    const rawAi = await callCritic({
      prompt,
      systemInstruction,
      timeoutMs: CRITIC_TIMEOUT_MS,
      maxOutputTokens: CRITIC_MAX_OUTPUT_TOKENS,
      responseSchema: VOICEOVER_BROLL_CRITIC_RESPONSE_SCHEMA,
    });

    const openingVoVisualHook = clampInt(rawAi.openingVoVisualHook, 0, 25, 21);
    let visualVoCounterpoint = clampInt(rawAi.visualVoCounterpoint, 0, 25, 21);
    let voiceAndAntiCliche = clampInt(rawAi.voiceAndAntiCliche, 0, 20, 17);
    const dnaGearShootability = clampInt(rawAi.dnaGearShootability, 0, 15, 13);

    if (hasTalkingToCamera) {
      visualVoCounterpoint = Math.min(visualVoCounterpoint, 8);
    }
    if (hasDeadIdiom) {
      voiceAndAntiCliche = Math.min(voiceAndAntiCliche, 12);
    }

    const formatRubricBreakdown = {
      openingVoVisualHook,
      visualVoCounterpoint,
      voiceAndAntiCliche,
      dnaGearShootability,
      runtimeWordBudget: budgetCheck.score,
    };

    let score =
      openingVoVisualHook +
      visualVoCounterpoint +
      voiceAndAntiCliche +
      dnaGearShootability +
      budgetCheck.score;
    if (hasHardFailure) {
      score = Math.min(score, CRITIC_PASS_THRESHOLD_SCORE - 12);
    }

    const aiViolations = parseAiCriticViolations(
      rawAi.violations,
      timeline.length,
      'VO_BROLL_CRAFT_ISSUE',
      'Tighten the VO counterpoint, B-roll framing, or ambient audio cue.'
    );
    const mergedViolations = mergeCriticViolations(deterministicViolations, aiViolations);
    const passed =
      !hasHardFailure &&
      score >= CRITIC_PASS_THRESHOLD_SCORE &&
      openingVoVisualHook >= CRITIC_PASS_MIN_BEAT1_SCORE;

    return {
      score,
      passed,
      breakdown: toCompat(formatRubricBreakdown),
      formatRubricBreakdown,
      violations: mergedViolations,
    };
  } catch {
    const fallbackRubric = {
      openingVoVisualHook: hasHardFailure ? 15 : 21,
      visualVoCounterpoint: hasTalkingToCamera ? 8 : hasHardFailure ? 15 : 21,
      voiceAndAntiCliche: hasDeadIdiom ? 12 : 17,
      dnaGearShootability: 13,
      runtimeWordBudget: budgetCheck.score,
    };
    let fallbackScore =
      fallbackRubric.openingVoVisualHook +
      fallbackRubric.visualVoCounterpoint +
      fallbackRubric.voiceAndAntiCliche +
      fallbackRubric.dnaGearShootability +
      fallbackRubric.runtimeWordBudget;
    if (hasHardFailure) {
      fallbackScore = Math.min(fallbackScore, CRITIC_PASS_THRESHOLD_SCORE - 12);
    }
    return {
      score: fallbackScore,
      passed: !hasHardFailure && fallbackScore >= CRITIC_PASS_THRESHOLD_SCORE,
      breakdown: toCompat(fallbackRubric),
      formatRubricBreakdown: fallbackRubric,
      violations: deterministicViolations,
      failedOpen: true,
    };
  }
}

async function gradeBeforeAfterAgainstContract(
  params: {
    script: CriticScriptInput;
    targetDurationSec: number;
    tabooWords?: string[];
    creatorNiche?: string;
    targetCtaType?: string | null;
    revealMode: BeforeAfterRevealMode;
    visualBlueprint?: ReelVisualBlueprint | null;
  },
  deps: ScriptCriticServiceDeps = {}
): Promise<ScriptCriticResult> {
  const cleanMode = normalizeBeforeAfterRevealMode(params.revealMode);
  const timeline = params.script.timeline || [];
  const tabooWords = params.tabooWords || [];
  const spokenTexts = timeline.map((b) =>
    cleanCriticText(b.spokenScript ?? b.spokenText ?? '', 1200)
  );

  const deterministicViolations: ScriptCriticViolation[] = [
    ...runDeterministicBeforeAfterCriticChecks({ timeline, revealMode: cleanMode }),
    ...(cleanMode === 'narrated_vo' ? detectDeadAiIdioms(spokenTexts, params.targetCtaType) : []),
    ...detectImpossibleClockTimestamps(params.script),
  ];

  if (tabooWords.length > 0) {
    const allTexts = timeline.map((b) =>
      [
        b.section ?? b.label ?? '',
        b.cameraAndFraming ?? '',
        b.actionAndLighting ?? '',
        b.visualCue ?? '',
        b.audioOrCutCue ?? '',
        b.onScreenText ?? '',
        b.spokenScript ?? b.spokenText ?? '',
      ].join(' ')
    );
    const leaked = findLeakedTabooWords(allTexts, tabooWords);
    for (const word of leaked) {
      deterministicViolations.push({
        beatIndex: 0,
        code: 'TABOO_WORD_LEAK',
        severity: 'high',
        issue: `Forbidden taboo word "${word}" appears in the before/after transformation.`,
        concreteFix: `Remove "${word}" cleanly across all shots and captions.`,
      });
    }
  }

  const hasHardFailure = deterministicViolations.some((v) => v.severity === 'high');
  const callCritic = deps.callCriticAiFn || defaultCallCriticAi;
  const { systemInstruction, prompt } = buildBeforeAfterCriticPrompt({
    title: params.script.title,
    timeline,
    revealMode: cleanMode,
    targetDurationSec: params.targetDurationSec,
    creatorNiche: params.creatorNiche,
    visualBlueprint: params.visualBlueprint,
  });

  const toCompat = (rb: {
    contrastOpeningHook: number;
    transformationArcCompleteness: number;
    matchCutVisualClarity: number;
    dnaGearFeasibility: number;
    revealTimingAndAudio: number;
  }): ScriptCriticBreakdown => ({
    beat1HookFidelity: rb.contrastOpeningHook,
    beatJobAlignment: rb.transformationArcCompleteness,
    transitionContinuity: rb.matchCutVisualClarity,
    voiceAndAntiCliche: rb.revealTimingAndAudio,
    runtimeWordBudget: rb.dnaGearFeasibility,
  });

  try {
    const rawAi = await callCritic({
      prompt,
      systemInstruction,
      timeoutMs: CRITIC_TIMEOUT_MS,
      maxOutputTokens: CRITIC_MAX_OUTPUT_TOKENS,
      responseSchema: BEFORE_AFTER_CRITIC_RESPONSE_SCHEMA,
    });

    const contrastOpeningHook = clampInt(rawAi.contrastOpeningHook, 0, 25, 21);
    const transformationArcCompleteness = clampInt(
      rawAi.transformationArcCompleteness,
      0,
      25,
      21
    );
    const matchCutVisualClarity = clampInt(rawAi.matchCutVisualClarity, 0, 20, 17);
    const dnaGearFeasibility = clampInt(rawAi.dnaGearFeasibility, 0, 15, 13);
    const revealTimingAndAudio = clampInt(rawAi.revealTimingAndAudio, 0, 15, 13);

    const formatRubricBreakdown = {
      contrastOpeningHook,
      transformationArcCompleteness,
      matchCutVisualClarity,
      dnaGearFeasibility,
      revealTimingAndAudio,
    };

    let score =
      contrastOpeningHook +
      transformationArcCompleteness +
      matchCutVisualClarity +
      dnaGearFeasibility +
      revealTimingAndAudio;
    if (hasHardFailure) {
      score = Math.min(score, CRITIC_PASS_THRESHOLD_SCORE - 12);
    }

    const aiViolations = parseAiCriticViolations(
      rawAi.violations,
      timeline.length,
      'BEFORE_AFTER_CRAFT_ISSUE',
      'Tighten transformation arc contrast, match-cut framing lock, or reveal audio cue.'
    );
    const mergedViolations = mergeCriticViolations(deterministicViolations, aiViolations);
    const passed =
      !hasHardFailure &&
      score >= CRITIC_PASS_THRESHOLD_SCORE &&
      contrastOpeningHook >= CRITIC_PASS_MIN_BEAT1_SCORE;

    return {
      score,
      passed,
      breakdown: toCompat(formatRubricBreakdown),
      formatRubricBreakdown,
      violations: mergedViolations,
    };
  } catch {
    const fallbackRubric = {
      contrastOpeningHook: hasHardFailure ? 14 : 21,
      transformationArcCompleteness: hasHardFailure ? 14 : 21,
      matchCutVisualClarity: hasHardFailure ? 12 : 17,
      dnaGearFeasibility: 13,
      revealTimingAndAudio: 13,
    };
    let fallbackScore =
      fallbackRubric.contrastOpeningHook +
      fallbackRubric.transformationArcCompleteness +
      fallbackRubric.matchCutVisualClarity +
      fallbackRubric.dnaGearFeasibility +
      fallbackRubric.revealTimingAndAudio;
    if (hasHardFailure) {
      fallbackScore = Math.min(fallbackScore, CRITIC_PASS_THRESHOLD_SCORE - 12);
    }
    return {
      score: fallbackScore,
      passed: !hasHardFailure,
      breakdown: toCompat(fallbackRubric),
      formatRubricBreakdown: fallbackRubric,
      violations: deterministicViolations,
      failedOpen: true,
    };
  }
}

async function gradePovDayInLifeAgainstContract(
  params: {
    script: CriticScriptInput;
    targetDurationSec: number;
    tabooWords?: string[];
    creatorNiche?: string;
    targetCtaType?: string | null;
    povStyle: PovStyleMode;
    visualBlueprint?: ReelVisualBlueprint | null;
  },
  deps: ScriptCriticServiceDeps = {}
): Promise<ScriptCriticResult> {
  const cleanStyle = normalizePovStyleMode(params.povStyle);
  const timeline = params.script.timeline || [];
  const tabooWords = params.tabooWords || [];
  const spokenTexts = timeline.map((b) =>
    cleanCriticText(b.spokenScript ?? b.spokenText ?? '', 1200)
  );

  const deterministicViolations: ScriptCriticViolation[] = [
    ...runDeterministicPovDayInLifeCriticChecks({ timeline, povStyle: cleanStyle }),
    ...(cleanStyle === 'candid_vo' ? detectDeadAiIdioms(spokenTexts, params.targetCtaType) : []),
    ...detectImpossibleClockTimestamps(params.script),
  ];

  if (tabooWords.length > 0) {
    const allTexts = timeline.map((b) =>
      [
        b.section ?? b.label ?? '',
        b.cameraAndFraming ?? '',
        b.actionAndLighting ?? '',
        b.visualCue ?? '',
        b.audioOrCutCue ?? '',
        b.onScreenText ?? '',
        b.spokenScript ?? b.spokenText ?? '',
      ].join(' ')
    );
    const leaked = findLeakedTabooWords(allTexts, tabooWords);
    for (const word of leaked) {
      deterministicViolations.push({
        beatIndex: 0,
        code: 'TABOO_WORD_LEAK',
        severity: 'high',
        issue: `Forbidden taboo word "${word}" appears in the POV storyboard.`,
        concreteFix: `Remove "${word}" cleanly across all scenes and captions.`,
      });
    }
  }

  const hasPovClicheOpener = deterministicViolations.some(
    (v) => v.code === 'POV_CLICHE_OPENER_FORBIDDEN'
  );
  const hasHardFailure = deterministicViolations.some((v) => v.severity === 'high');
  const callCritic = deps.callCriticAiFn || defaultCallCriticAi;
  const { systemInstruction, prompt } = buildPovDayInLifeCriticPrompt({
    title: params.script.title,
    timeline,
    povStyle: cleanStyle,
    targetDurationSec: params.targetDurationSec,
    creatorNiche: params.creatorNiche,
    visualBlueprint: params.visualBlueprint,
  });

  const toCompat = (rb: {
    midActionOpeningHook: number;
    chronologicalFlowAndThread: number;
    povAuthenticityAndGear: number;
    diegeticAudioTexture: number;
    sceneVarietyAndPacing: number;
  }): ScriptCriticBreakdown => ({
    beat1HookFidelity: rb.midActionOpeningHook,
    beatJobAlignment: rb.chronologicalFlowAndThread,
    transitionContinuity: rb.povAuthenticityAndGear,
    voiceAndAntiCliche: rb.diegeticAudioTexture,
    runtimeWordBudget: rb.sceneVarietyAndPacing,
  });

  try {
    const rawAi = await callCritic({
      prompt,
      systemInstruction,
      timeoutMs: CRITIC_TIMEOUT_MS,
      maxOutputTokens: CRITIC_MAX_OUTPUT_TOKENS,
      responseSchema: POV_DAY_IN_LIFE_CRITIC_RESPONSE_SCHEMA,
    });

    let midActionOpeningHook = clampInt(rawAi.midActionOpeningHook, 0, 25, 21);
    const chronologicalFlowAndThread = clampInt(rawAi.chronologicalFlowAndThread, 0, 25, 21);
    const povAuthenticityAndGear = clampInt(rawAi.povAuthenticityAndGear, 0, 20, 17);
    const diegeticAudioTexture = clampInt(rawAi.diegeticAudioTexture, 0, 15, 13);
    const sceneVarietyAndPacing = clampInt(rawAi.sceneVarietyAndPacing, 0, 15, 13);

    if (hasPovClicheOpener) {
      midActionOpeningHook = Math.min(midActionOpeningHook, 10);
    }

    const formatRubricBreakdown = {
      midActionOpeningHook,
      chronologicalFlowAndThread,
      povAuthenticityAndGear,
      diegeticAudioTexture,
      sceneVarietyAndPacing,
    };

    let score =
      midActionOpeningHook +
      chronologicalFlowAndThread +
      povAuthenticityAndGear +
      diegeticAudioTexture +
      sceneVarietyAndPacing;
    if (hasHardFailure) {
      score = Math.min(score, CRITIC_PASS_THRESHOLD_SCORE - 12);
    }

    const aiViolations = parseAiCriticViolations(
      rawAi.violations,
      timeline.length,
      'POV_CRAFT_ISSUE',
      'Start mid-action with richer diegetic sound and authentic POV framing.'
    );
    const mergedViolations = mergeCriticViolations(deterministicViolations, aiViolations);
    const passed =
      !hasHardFailure &&
      score >= CRITIC_PASS_THRESHOLD_SCORE &&
      midActionOpeningHook >= CRITIC_PASS_MIN_BEAT1_SCORE;

    return {
      score,
      passed,
      breakdown: toCompat(formatRubricBreakdown),
      formatRubricBreakdown,
      violations: mergedViolations,
    };
  } catch {
    const fallbackRubric = {
      midActionOpeningHook: hasPovClicheOpener ? 10 : hasHardFailure ? 14 : 21,
      chronologicalFlowAndThread: hasHardFailure ? 15 : 21,
      povAuthenticityAndGear: 17,
      diegeticAudioTexture: 13,
      sceneVarietyAndPacing: 13,
    };
    let fallbackScore =
      fallbackRubric.midActionOpeningHook +
      fallbackRubric.chronologicalFlowAndThread +
      fallbackRubric.povAuthenticityAndGear +
      fallbackRubric.diegeticAudioTexture +
      fallbackRubric.sceneVarietyAndPacing;
    if (hasHardFailure) {
      fallbackScore = Math.min(fallbackScore, CRITIC_PASS_THRESHOLD_SCORE - 12);
    }
    return {
      score: fallbackScore,
      passed: !hasHardFailure,
      breakdown: toCompat(fallbackRubric),
      formatRubricBreakdown: fallbackRubric,
      violations: deterministicViolations,
      failedOpen: true,
    };
  }
}

async function gradeStorytellingMinidocAgainstContract(
  params: {
    script: CriticScriptInput;
    targetDurationSec: number;
    tabooWords?: string[];
    creatorNiche?: string;
    targetCtaType?: string | null;
    storyMode: StorytellingMode;
    visualBlueprint?: ReelVisualBlueprint | null;
  },
  deps: ScriptCriticServiceDeps = {}
): Promise<ScriptCriticResult> {
  const cleanMode = normalizeStorytellingMode(params.storyMode);
  const timeline = params.script.timeline || [];
  const tabooWords = params.tabooWords || [];
  const spokenTexts = timeline.map((b) =>
    cleanCriticText(b.spokenScript ?? b.spokenText ?? '', 1200)
  );
  const budgetCheck = computeRuntimeWordBudgetScore(spokenTexts, params.targetDurationSec);

  const deterministicViolations: ScriptCriticViolation[] = [
    ...runDeterministicStorytellingMinidocCriticChecks({ timeline }),
    ...detectDeadAiIdioms(spokenTexts, params.targetCtaType),
    ...detectImpossibleClockTimestamps(params.script),
  ];

  if (tabooWords.length > 0) {
    const allTexts = timeline.map((b) =>
      [
        b.section ?? b.label ?? '',
        b.cameraAndFraming ?? '',
        b.actionAndLighting ?? '',
        b.visualCue ?? '',
        b.audioOrCutCue ?? '',
        b.onScreenText ?? '',
        b.spokenScript ?? b.spokenText ?? '',
      ].join(' ')
    );
    const leaked = findLeakedTabooWords(allTexts, tabooWords);
    for (const word of leaked) {
      deterministicViolations.push({
        beatIndex: 0,
        code: 'TABOO_WORD_LEAK',
        severity: 'high',
        issue: `Forbidden taboo word "${word}" appears in the mini-doc storyboard.`,
        concreteFix: `Remove "${word}" cleanly across all narration lines and visual cues.`,
      });
    }
  }

  if (budgetCheck.violation) {
    deterministicViolations.push(budgetCheck.violation);
  }

  const hasClicheOpener = deterministicViolations.some(
    (v) => v.code === 'STORY_CLICHE_OPENER_FORBIDDEN'
  );
  const hasDeadIdiom = deterministicViolations.some((v) => v.code === 'voice_cliche');
  const hasHardFailure = deterministicViolations.some((v) => v.severity === 'high');

  const callCritic = deps.callCriticAiFn || defaultCallCriticAi;
  const { systemInstruction, prompt } = buildStorytellingMinidocCriticPrompt({
    title: params.script.title,
    timeline,
    storyMode: cleanMode,
    targetDurationSec: params.targetDurationSec,
    creatorNiche: params.creatorNiche,
    visualBlueprint: params.visualBlueprint,
  });

  const toCompat = (rb: {
    inMediasResHook: number;
    narrativeArcAndTwist: number;
    visualProofAndSceneSync: number;
    humanVoiceAndAntiCliche: number;
    pacingAndWordBudget: number;
  }): ScriptCriticBreakdown => ({
    beat1HookFidelity: rb.inMediasResHook,
    beatJobAlignment: rb.narrativeArcAndTwist,
    transitionContinuity: rb.visualProofAndSceneSync,
    voiceAndAntiCliche: rb.humanVoiceAndAntiCliche,
    runtimeWordBudget: rb.pacingAndWordBudget,
  });

  try {
    const rawAi = await callCritic({
      prompt,
      systemInstruction,
      timeoutMs: CRITIC_TIMEOUT_MS,
      maxOutputTokens: CRITIC_MAX_OUTPUT_TOKENS,
      responseSchema: STORYTELLING_MINIDOC_CRITIC_RESPONSE_SCHEMA,
    });

    let inMediasResHook = clampInt(rawAi.inMediasResHook, 0, 25, 21);
    const narrativeArcAndTwist = clampInt(rawAi.narrativeArcAndTwist, 0, 25, 21);
    const visualProofAndSceneSync = clampInt(rawAi.visualProofAndSceneSync, 0, 20, 17);
    let humanVoiceAndAntiCliche = clampInt(rawAi.humanVoiceAndAntiCliche, 0, 15, 13);

    if (hasClicheOpener) {
      inMediasResHook = Math.min(inMediasResHook, 10);
    }
    if (hasDeadIdiom) {
      humanVoiceAndAntiCliche = Math.min(humanVoiceAndAntiCliche, 10);
    }

    const formatRubricBreakdown = {
      inMediasResHook,
      narrativeArcAndTwist,
      visualProofAndSceneSync,
      humanVoiceAndAntiCliche,
      pacingAndWordBudget: budgetCheck.score,
    };

    let score =
      inMediasResHook +
      narrativeArcAndTwist +
      visualProofAndSceneSync +
      humanVoiceAndAntiCliche +
      budgetCheck.score;
    if (hasHardFailure) {
      score = Math.min(score, CRITIC_PASS_THRESHOLD_SCORE - 12);
    }

    const aiViolations = parseAiCriticViolations(
      rawAi.violations,
      timeline.length,
      'MINIDOC_CRAFT_ISSUE',
      'Open in medias res with a clear turning point and concrete visual proof.'
    );
    const mergedViolations = mergeCriticViolations(deterministicViolations, aiViolations);
    const passed =
      !hasHardFailure &&
      score >= CRITIC_PASS_THRESHOLD_SCORE &&
      inMediasResHook >= CRITIC_PASS_MIN_BEAT1_SCORE;

    return {
      score,
      passed,
      breakdown: toCompat(formatRubricBreakdown),
      formatRubricBreakdown,
      violations: mergedViolations,
    };
  } catch {
    const fallbackRubric = {
      inMediasResHook: hasClicheOpener ? 10 : hasHardFailure ? 14 : 21,
      narrativeArcAndTwist: hasHardFailure ? 15 : 21,
      visualProofAndSceneSync: 17,
      humanVoiceAndAntiCliche: hasDeadIdiom ? 10 : 13,
      pacingAndWordBudget: budgetCheck.score,
    };
    let fallbackScore =
      fallbackRubric.inMediasResHook +
      fallbackRubric.narrativeArcAndTwist +
      fallbackRubric.visualProofAndSceneSync +
      fallbackRubric.humanVoiceAndAntiCliche +
      fallbackRubric.pacingAndWordBudget;
    if (hasHardFailure) {
      fallbackScore = Math.min(fallbackScore, CRITIC_PASS_THRESHOLD_SCORE - 12);
    }
    return {
      score: fallbackScore,
      passed: !hasHardFailure,
      breakdown: toCompat(fallbackRubric),
      formatRubricBreakdown: fallbackRubric,
      violations: deterministicViolations,
      failedOpen: true,
    };
  }
}

async function gradeTutorialBreakdownAgainstContract(
  params: {
    script: CriticScriptInput;
    targetDurationSec: number;
    tabooWords?: string[];
    creatorNiche?: string;
    targetCtaType?: string | null;
    tutorialMode: TutorialMode;
    visualBlueprint?: ReelVisualBlueprint | null;
  },
  deps: ScriptCriticServiceDeps = {}
): Promise<ScriptCriticResult> {
  const cleanMode = normalizeTutorialMode(params.tutorialMode);
  const isSilent = cleanMode === 'silent_text_demo';
  const timeline = params.script.timeline || [];
  const tabooWords = params.tabooWords || [];
  const spokenTexts = timeline.map((b) =>
    cleanCriticText(b.spokenScript ?? b.spokenText ?? '', 1200)
  );
  const budgetCheck = !isSilent
    ? computeRuntimeWordBudgetScore(spokenTexts, params.targetDurationSec)
    : null;

  const deterministicViolations: ScriptCriticViolation[] = [
    ...runDeterministicTutorialBreakdownCriticChecks({ timeline, tutorialMode: cleanMode }),
    ...(!isSilent ? detectDeadAiIdioms(spokenTexts, params.targetCtaType) : []),
    ...detectImpossibleClockTimestamps(params.script),
  ];

  if (tabooWords.length > 0) {
    const allTexts = timeline.map((b) =>
      [
        b.section ?? b.label ?? '',
        b.cameraAndFraming ?? '',
        b.actionAndLighting ?? '',
        b.visualCue ?? '',
        b.audioOrCutCue ?? '',
        b.onScreenText ?? '',
        b.spokenScript ?? b.spokenText ?? '',
      ].join(' ')
    );
    const leaked = findLeakedTabooWords(allTexts, tabooWords);
    for (const word of leaked) {
      deterministicViolations.push({
        beatIndex: 0,
        code: 'TABOO_WORD_LEAK',
        severity: 'high',
        issue: `Forbidden taboo word "${word}" appears in the tutorial breakdown.`,
        concreteFix: `Remove "${word}" cleanly across all steps, callouts, and cues.`,
      });
    }
  }

  if (budgetCheck?.violation) {
    deterministicViolations.push(budgetCheck.violation);
  }

  const hasGenericIntro = deterministicViolations.some(
    (v) => v.code === 'TUTORIAL_GENERIC_INTRO_FORBIDDEN'
  );
  const hasForbiddenSpoken = deterministicViolations.some(
    (v) => v.code === 'SPOKEN_SCRIPT_FORBIDDEN_IN_SILENT_MODE'
  );
  const hasHardFailure = deterministicViolations.some((v) => v.severity === 'high');

  const callCritic = deps.callCriticAiFn || defaultCallCriticAi;
  const { systemInstruction, prompt } = buildTutorialBreakdownCriticPrompt({
    title: params.script.title,
    timeline,
    tutorialMode: cleanMode,
    targetDurationSec: params.targetDurationSec,
    creatorNiche: params.creatorNiche,
    visualBlueprint: params.visualBlueprint,
  });

  const toCompat = (rb: {
    resultFirstHook: number;
    stepClarityAndSequencing: number;
    visualDemonstrationSync: number;
    onScreenCalloutUtility: number;
    pacingAndModeCompliance: number;
  }): ScriptCriticBreakdown => ({
    beat1HookFidelity: rb.resultFirstHook,
    beatJobAlignment: rb.stepClarityAndSequencing,
    transitionContinuity: rb.visualDemonstrationSync,
    voiceAndAntiCliche: rb.onScreenCalloutUtility,
    runtimeWordBudget: rb.pacingAndModeCompliance,
  });

  try {
    const rawAi = await callCritic({
      prompt,
      systemInstruction,
      timeoutMs: CRITIC_TIMEOUT_MS,
      maxOutputTokens: CRITIC_MAX_OUTPUT_TOKENS,
      responseSchema: TUTORIAL_BREAKDOWN_CRITIC_RESPONSE_SCHEMA,
    });

    let resultFirstHook = clampInt(rawAi.resultFirstHook, 0, 25, 21);
    const stepClarityAndSequencing = clampInt(rawAi.stepClarityAndSequencing, 0, 25, 21);
    const visualDemonstrationSync = clampInt(rawAi.visualDemonstrationSync, 0, 20, 17);
    const onScreenCalloutUtility = clampInt(rawAi.onScreenCalloutUtility, 0, 15, 13);
    let pacingAndModeCompliance = clampInt(
      rawAi.pacingAndModeCompliance,
      0,
      15,
      budgetCheck ? budgetCheck.score : 13
    );

    if (hasGenericIntro) {
      resultFirstHook = Math.min(resultFirstHook, 10);
    }
    if (hasForbiddenSpoken) {
      pacingAndModeCompliance = Math.min(pacingAndModeCompliance, 6);
    } else if (budgetCheck) {
      pacingAndModeCompliance = Math.min(pacingAndModeCompliance, budgetCheck.score);
    }

    const formatRubricBreakdown = {
      resultFirstHook,
      stepClarityAndSequencing,
      visualDemonstrationSync,
      onScreenCalloutUtility,
      pacingAndModeCompliance,
    };

    let score =
      resultFirstHook +
      stepClarityAndSequencing +
      visualDemonstrationSync +
      onScreenCalloutUtility +
      pacingAndModeCompliance;
    if (hasHardFailure) {
      score = Math.min(score, CRITIC_PASS_THRESHOLD_SCORE - 12);
    }

    const aiViolations = parseAiCriticViolations(
      rawAi.violations,
      timeline.length,
      'TUTORIAL_CRAFT_ISSUE',
      'Lead with the finished result, keep each step one clear action, and pair with exact on-screen callouts.'
    );
    const mergedViolations = mergeCriticViolations(deterministicViolations, aiViolations);
    const passed =
      !hasHardFailure &&
      score >= CRITIC_PASS_THRESHOLD_SCORE &&
      resultFirstHook >= CRITIC_PASS_MIN_BEAT1_SCORE;

    return {
      score,
      passed,
      breakdown: toCompat(formatRubricBreakdown),
      formatRubricBreakdown,
      violations: mergedViolations,
    };
  } catch {
    const fallbackRubric = {
      resultFirstHook: hasGenericIntro ? 10 : hasHardFailure ? 14 : 21,
      stepClarityAndSequencing: hasHardFailure ? 15 : 21,
      visualDemonstrationSync: 17,
      onScreenCalloutUtility: 13,
      pacingAndModeCompliance: hasForbiddenSpoken
        ? 6
        : budgetCheck
          ? budgetCheck.score
          : 13,
    };
    let fallbackScore =
      fallbackRubric.resultFirstHook +
      fallbackRubric.stepClarityAndSequencing +
      fallbackRubric.visualDemonstrationSync +
      fallbackRubric.onScreenCalloutUtility +
      fallbackRubric.pacingAndModeCompliance;
    if (hasHardFailure) {
      fallbackScore = Math.min(fallbackScore, CRITIC_PASS_THRESHOLD_SCORE - 12);
    }
    return {
      score: fallbackScore,
      passed: !hasHardFailure,
      breakdown: toCompat(fallbackRubric),
      formatRubricBreakdown: fallbackRubric,
      violations: deterministicViolations,
      failedOpen: true,
    };
  }
}

async function gradeListicleTipsAgainstContract(
  params: {
    script: CriticScriptInput;
    targetDurationSec: number;
    tabooWords?: string[];
    creatorNiche?: string;
    targetCtaType?: string | null;
    listMode: ListicleMode;
    visualBlueprint?: ReelVisualBlueprint | null;
  },
  deps: ScriptCriticServiceDeps = {}
): Promise<ScriptCriticResult> {
  const cleanMode = normalizeListicleMode(params.listMode);
  const isSilent = cleanMode === 'text_over_visuals';
  const timeline = params.script.timeline || [];
  const tabooWords = params.tabooWords || [];
  const spokenTexts = timeline.map((b) =>
    cleanCriticText(b.spokenScript ?? b.spokenText ?? '', 1200)
  );
  const budgetCheck = !isSilent
    ? computeRuntimeWordBudgetScore(spokenTexts, params.targetDurationSec)
    : null;

  const deterministicViolations: ScriptCriticViolation[] = [
    ...runDeterministicListicleTipsCriticChecks({ timeline, listMode: cleanMode }),
    ...(!isSilent ? detectDeadAiIdioms(spokenTexts, params.targetCtaType) : []),
    ...detectImpossibleClockTimestamps(params.script),
  ];

  if (tabooWords.length > 0) {
    const allTexts = timeline.map((b) =>
      [
        b.section ?? b.label ?? '',
        b.cameraAndFraming ?? '',
        b.actionAndLighting ?? '',
        b.visualCue ?? '',
        b.audioOrCutCue ?? '',
        b.onScreenText ?? '',
        b.spokenScript ?? b.spokenText ?? '',
      ].join(' ')
    );
    const leaked = findLeakedTabooWords(allTexts, tabooWords);
    for (const word of leaked) {
      deterministicViolations.push({
        beatIndex: 0,
        code: 'TABOO_WORD_LEAK',
        severity: 'high',
        issue: `Forbidden taboo word "${word}" appears in the listicle sheet.`,
        concreteFix: `Remove "${word}" cleanly across all list items and on-screen badges.`,
      });
    }
  }

  if (budgetCheck?.violation) {
    deterministicViolations.push(budgetCheck.violation);
  }

  const hasCountMismatch = deterministicViolations.some(
    (v) => v.code === 'LISTICLE_COUNT_MISMATCH'
  );
  const hasFillerPhrase = deterministicViolations.some(
    (v) => v.code === 'LISTICLE_FILLER_PHRASE_FORBIDDEN'
  );
  const hasForbiddenSpoken = deterministicViolations.some(
    (v) => v.code === 'SPOKEN_SCRIPT_FORBIDDEN_IN_SILENT_MODE'
  );
  const hasHardFailure = deterministicViolations.some((v) => v.severity === 'high');

  const callCritic = deps.callCriticAiFn || defaultCallCriticAi;
  const { systemInstruction, prompt } = buildListicleTipsCriticPrompt({
    title: params.script.title,
    timeline,
    listMode: cleanMode,
    targetDurationSec: params.targetDurationSec,
    creatorNiche: params.creatorNiche,
    visualBlueprint: params.visualBlueprint,
  });

  const toCompat = (rb: {
    quantifiedHookPromise: number;
    itemCountAndEscalation: number;
    patternInterruptAndOnScreenBadges: number;
    concisenessAndAntiFluff: number;
    pacingAndModeCompliance: number;
  }): ScriptCriticBreakdown => ({
    beat1HookFidelity: rb.quantifiedHookPromise,
    beatJobAlignment: rb.itemCountAndEscalation,
    transitionContinuity: rb.patternInterruptAndOnScreenBadges,
    voiceAndAntiCliche: rb.concisenessAndAntiFluff,
    runtimeWordBudget: rb.pacingAndModeCompliance,
  });

  try {
    const rawAi = await callCritic({
      prompt,
      systemInstruction,
      timeoutMs: CRITIC_TIMEOUT_MS,
      maxOutputTokens: CRITIC_MAX_OUTPUT_TOKENS,
      responseSchema: LISTICLE_TIPS_CRITIC_RESPONSE_SCHEMA,
    });

    const quantifiedHookPromise = clampInt(rawAi.quantifiedHookPromise, 0, 25, 21);
    let itemCountAndEscalation = clampInt(rawAi.itemCountAndEscalation, 0, 25, 21);
    const patternInterruptAndOnScreenBadges = clampInt(
      rawAi.patternInterruptAndOnScreenBadges,
      0,
      20,
      17
    );
    let concisenessAndAntiFluff = clampInt(rawAi.concisenessAndAntiFluff, 0, 15, 13);
    let pacingAndModeCompliance = clampInt(
      rawAi.pacingAndModeCompliance,
      0,
      15,
      budgetCheck ? budgetCheck.score : 13
    );

    if (hasCountMismatch) {
      itemCountAndEscalation = Math.min(itemCountAndEscalation, 8);
    }
    if (hasFillerPhrase) {
      concisenessAndAntiFluff = Math.min(concisenessAndAntiFluff, 8);
    }
    if (hasForbiddenSpoken) {
      pacingAndModeCompliance = Math.min(pacingAndModeCompliance, 6);
    } else if (budgetCheck) {
      pacingAndModeCompliance = Math.min(pacingAndModeCompliance, budgetCheck.score);
    }

    const formatRubricBreakdown = {
      quantifiedHookPromise,
      itemCountAndEscalation,
      patternInterruptAndOnScreenBadges,
      concisenessAndAntiFluff,
      pacingAndModeCompliance,
    };

    let score =
      quantifiedHookPromise +
      itemCountAndEscalation +
      patternInterruptAndOnScreenBadges +
      concisenessAndAntiFluff +
      pacingAndModeCompliance;
    if (hasHardFailure) {
      score = Math.min(score, CRITIC_PASS_THRESHOLD_SCORE - 12);
    }

    const aiViolations = parseAiCriticViolations(
      rawAi.violations,
      timeline.length,
      'LISTICLE_CRAFT_ISSUE',
      'Deliver the exact promised item count with snappy numbered badges and zero filler transitions.'
    );
    const mergedViolations = mergeCriticViolations(deterministicViolations, aiViolations);
    const passed =
      !hasHardFailure &&
      score >= CRITIC_PASS_THRESHOLD_SCORE &&
      quantifiedHookPromise >= CRITIC_PASS_MIN_BEAT1_SCORE;

    return {
      score,
      passed,
      breakdown: toCompat(formatRubricBreakdown),
      formatRubricBreakdown,
      violations: mergedViolations,
    };
  } catch {
    const fallbackRubric = {
      quantifiedHookPromise: hasHardFailure ? 15 : 21,
      itemCountAndEscalation: hasCountMismatch ? 8 : hasHardFailure ? 14 : 21,
      patternInterruptAndOnScreenBadges: 17,
      concisenessAndAntiFluff: hasFillerPhrase ? 8 : 13,
      pacingAndModeCompliance: hasForbiddenSpoken
        ? 6
        : budgetCheck
          ? budgetCheck.score
          : 13,
    };
    let fallbackScore =
      fallbackRubric.quantifiedHookPromise +
      fallbackRubric.itemCountAndEscalation +
      fallbackRubric.patternInterruptAndOnScreenBadges +
      fallbackRubric.concisenessAndAntiFluff +
      fallbackRubric.pacingAndModeCompliance;
    if (hasHardFailure) {
      fallbackScore = Math.min(fallbackScore, CRITIC_PASS_THRESHOLD_SCORE - 12);
    }
    return {
      score: fallbackScore,
      passed: !hasHardFailure,
      breakdown: toCompat(fallbackRubric),
      formatRubricBreakdown: fallbackRubric,
      violations: deterministicViolations,
      failedOpen: true,
    };
  }
}

export async function gradeSplitScreenComparisonAgainstContract(
  params: {
    script: CriticScriptInput;
    targetDurationSec: number;
    tabooWords?: string[];
    creatorNiche?: string;
    targetCtaType?: string | null;
    comparisonMode: ComparisonMode;
    visualBlueprint?: ReelVisualBlueprint | null;
  },
  deps: ScriptCriticServiceDeps = {}
): Promise<ScriptCriticResult> {
  const cleanMode = normalizeComparisonMode(params.comparisonMode);
  const isSilent = cleanMode === 'silent_visual_vs';
  const timeline = params.script.timeline || [];
  const tabooWords = params.tabooWords || [];
  const spokenTexts = timeline.map((b) =>
    cleanCriticText(b.spokenScript ?? b.spokenText ?? '', 1200)
  );
  const budgetCheck = !isSilent
    ? computeRuntimeWordBudgetScore(spokenTexts, params.targetDurationSec)
    : null;

  const deterministicViolations: ScriptCriticViolation[] = [
    ...runDeterministicSplitScreenComparisonCriticChecks({ timeline, comparisonMode: cleanMode }),
    ...(!isSilent ? detectDeadAiIdioms(spokenTexts, params.targetCtaType) : []),
    ...detectImpossibleClockTimestamps(params.script),
  ];

  if (tabooWords.length > 0) {
    const allTexts = timeline.map((b) =>
      [
        b.section ?? b.label ?? '',
        b.cameraAndFraming ?? '',
        b.actionAndLighting ?? '',
        b.visualCue ?? '',
        b.audioOrCutCue ?? '',
        b.onScreenText ?? '',
        b.spokenScript ?? b.spokenText ?? '',
      ].join(' ')
    );
    const leaked = findLeakedTabooWords(allTexts, tabooWords);
    for (const word of leaked) {
      deterministicViolations.push({
        beatIndex: 0,
        code: 'TABOO_WORD_LEAK',
        severity: 'high',
        issue: `Forbidden taboo word "${word}" appears in the split-screen comparison sheet.`,
        concreteFix: `Remove "${word}" cleanly across all comparison beats and labels.`,
      });
    }
  }

  if (budgetCheck?.violation) {
    deterministicViolations.push(budgetCheck.violation);
  }

  const hasLazyFiller = deterministicViolations.some(
    (v) => v.code === 'LAZY_REACTION_FILLER_FORBIDDEN'
  );
  const hasMissingGeometry = deterministicViolations.some(
    (v) => v.code === 'SPLIT_FRAME_GEOMETRY_MISSING'
  );
  const hasForbiddenSpoken = deterministicViolations.some(
    (v) => v.code === 'SPOKEN_SCRIPT_FORBIDDEN_IN_SILENT_MODE'
  );
  const hasHardFailure = deterministicViolations.some((v) => v.severity === 'high');

  const callCritic = deps.callCriticAiFn || defaultCallCriticAi;
  const { systemInstruction, prompt } = buildSplitScreenComparisonCriticPrompt({
    title: params.script.title,
    timeline,
    comparisonMode: cleanMode,
    targetDurationSec: params.targetDurationSec,
    creatorNiche: params.creatorNiche,
    visualBlueprint: params.visualBlueprint,
  });

  const toCompat = (rb: {
    instantContrastHook: number;
    splitFrameVisualClarity: number;
    comparativePayoffAndVerdict: number;
    onScreenContrastLabels: number;
    pacingAndModeCompliance: number;
  }): ScriptCriticBreakdown => ({
    beat1HookFidelity: rb.instantContrastHook,
    beatJobAlignment: rb.splitFrameVisualClarity,
    transitionContinuity: rb.comparativePayoffAndVerdict,
    voiceAndAntiCliche: rb.onScreenContrastLabels,
    runtimeWordBudget: rb.pacingAndModeCompliance,
  });

  try {
    const rawAi = await callCritic({
      prompt,
      systemInstruction,
      timeoutMs: CRITIC_TIMEOUT_MS,
      maxOutputTokens: CRITIC_MAX_OUTPUT_TOKENS,
      responseSchema: SPLIT_SCREEN_COMPARISON_CRITIC_RESPONSE_SCHEMA,
    });

    const instantContrastHook = clampInt(rawAi.instantContrastHook, 0, 25, 21);
    let splitFrameVisualClarity = clampInt(rawAi.splitFrameVisualClarity, 0, 25, 21);
    let comparativePayoffAndVerdict = clampInt(rawAi.comparativePayoffAndVerdict, 0, 20, 17);
    const onScreenContrastLabels = clampInt(rawAi.onScreenContrastLabels, 0, 15, 13);
    let pacingAndModeCompliance = clampInt(
      rawAi.pacingAndModeCompliance,
      0,
      15,
      budgetCheck ? budgetCheck.score : 13
    );

    if (hasMissingGeometry) {
      splitFrameVisualClarity = Math.min(splitFrameVisualClarity, 8);
    }
    if (hasLazyFiller) {
      comparativePayoffAndVerdict = Math.min(comparativePayoffAndVerdict, 8);
    }
    if (hasForbiddenSpoken) {
      pacingAndModeCompliance = Math.min(pacingAndModeCompliance, 6);
    } else if (budgetCheck) {
      pacingAndModeCompliance = Math.min(pacingAndModeCompliance, budgetCheck.score);
    }

    const formatRubricBreakdown = {
      instantContrastHook,
      splitFrameVisualClarity,
      comparativePayoffAndVerdict,
      onScreenContrastLabels,
      pacingAndModeCompliance,
    };

    let score =
      instantContrastHook +
      splitFrameVisualClarity +
      comparativePayoffAndVerdict +
      onScreenContrastLabels +
      pacingAndModeCompliance;
    if (hasHardFailure) {
      score = Math.min(score, CRITIC_PASS_THRESHOLD_SCORE - 12);
    }

    const aiViolations = parseAiCriticViolations(
      rawAi.violations,
      timeline.length,
      'COMPARISON_CRAFT_ISSUE',
      'Lead with instant A-vs-B contrast, explicit split geometry, and a concrete verdict.'
    );
    const mergedViolations = mergeCriticViolations(deterministicViolations, aiViolations);
    const passed =
      !hasHardFailure &&
      score >= CRITIC_PASS_THRESHOLD_SCORE &&
      instantContrastHook >= CRITIC_PASS_MIN_BEAT1_SCORE;

    return {
      score,
      passed,
      breakdown: toCompat(formatRubricBreakdown),
      formatRubricBreakdown,
      violations: mergedViolations,
    };
  } catch {
    const fallbackRubric = {
      instantContrastHook: hasHardFailure ? 15 : 21,
      splitFrameVisualClarity: hasMissingGeometry ? 8 : 21,
      comparativePayoffAndVerdict: hasLazyFiller ? 8 : 17,
      onScreenContrastLabels: 13,
      pacingAndModeCompliance: hasForbiddenSpoken
        ? 6
        : budgetCheck
          ? budgetCheck.score
          : 13,
    };
    let fallbackScore =
      fallbackRubric.instantContrastHook +
      fallbackRubric.splitFrameVisualClarity +
      fallbackRubric.comparativePayoffAndVerdict +
      fallbackRubric.onScreenContrastLabels +
      fallbackRubric.pacingAndModeCompliance;
    if (hasHardFailure) {
      fallbackScore = Math.min(fallbackScore, CRITIC_PASS_THRESHOLD_SCORE - 12);
    }
    return {
      score: fallbackScore,
      passed: !hasHardFailure,
      breakdown: toCompat(fallbackRubric),
      formatRubricBreakdown: fallbackRubric,
      violations: deterministicViolations,
      failedOpen: true,
    };
  }
}

export async function gradeStreetInterviewAgainstContract(
  params: {
    script: CriticScriptInput;
    targetDurationSec: number;
    tabooWords?: string[];
    creatorNiche?: string;
    targetCtaType?: string | null;
    interviewMode: InterviewMode;
    visualBlueprint?: ReelVisualBlueprint | null;
  },
  deps: ScriptCriticServiceDeps = {}
): Promise<ScriptCriticResult> {
  const cleanMode = normalizeInterviewMode(params.interviewMode);
  const timeline = params.script.timeline || [];
  const tabooWords = params.tabooWords || [];
  const spokenTexts = timeline.map((b) =>
    cleanCriticText(b.spokenScript ?? b.spokenText ?? '', 1200)
  );
  const budgetCheck = computeRuntimeWordBudgetScore(spokenTexts, params.targetDurationSec);

  const deterministicViolations: ScriptCriticViolation[] = [
    ...runDeterministicStreetInterviewCriticChecks({ timeline, interviewMode: cleanMode }),
    ...detectDeadAiIdioms(spokenTexts, params.targetCtaType),
    ...detectImpossibleClockTimestamps(params.script),
  ];

  if (tabooWords.length > 0) {
    const allTexts = timeline.map((b) =>
      [
        b.section ?? b.label ?? '',
        b.cameraAndFraming ?? '',
        b.actionAndLighting ?? '',
        b.visualCue ?? '',
        b.audioOrCutCue ?? '',
        b.onScreenText ?? '',
        b.spokenScript ?? b.spokenText ?? '',
      ].join(' ')
    );
    const leaked = findLeakedTabooWords(allTexts, tabooWords);
    for (const word of leaked) {
      deterministicViolations.push({
        beatIndex: 0,
        code: 'TABOO_WORD_LEAK',
        severity: 'high',
        issue: `Forbidden taboo word "${word}" appears in the interview script.`,
        concreteFix: `Remove "${word}" cleanly across all speaker dialogue and notes.`,
      });
    }
  }

  if (budgetCheck.violation) {
    deterministicViolations.push(budgetCheck.violation);
  }

  const hasSingleSpeaker = deterministicViolations.some(
    (v) => v.code === 'INTERVIEW_SINGLE_SPEAKER_MONOLOGUE'
  );
  const hasClicheIntro = deterministicViolations.some(
    (v) => v.code === 'INTERVIEW_CLICHE_INTRO_FORBIDDEN'
  );
  const hasHardFailure = deterministicViolations.some((v) => v.severity === 'high');

  const callCritic = deps.callCriticAiFn || defaultCallCriticAi;
  const { systemInstruction, prompt } = buildStreetInterviewCriticPrompt({
    title: params.script.title,
    timeline,
    interviewMode: cleanMode,
    targetDurationSec: params.targetDurationSec,
    creatorNiche: params.creatorNiche,
    visualBlueprint: params.visualBlueprint,
  });

  const toCompat = (rb: {
    polarizingOpenerOrTeaser: number;
    dialogueRealismAndFollowUps: number;
    multiSpeakerFormatting: number;
    micAndCameraFraming: number;
    pacingAndPunchyCutoff: number;
  }): ScriptCriticBreakdown => ({
    beat1HookFidelity: rb.polarizingOpenerOrTeaser,
    beatJobAlignment: rb.dialogueRealismAndFollowUps,
    transitionContinuity: rb.multiSpeakerFormatting,
    voiceAndAntiCliche: rb.micAndCameraFraming,
    runtimeWordBudget: rb.pacingAndPunchyCutoff,
  });

  try {
    const rawAi = await callCritic({
      prompt,
      systemInstruction,
      timeoutMs: CRITIC_TIMEOUT_MS,
      maxOutputTokens: CRITIC_MAX_OUTPUT_TOKENS,
      responseSchema: STREET_INTERVIEW_CRITIC_RESPONSE_SCHEMA,
    });

    let polarizingOpenerOrTeaser = clampInt(rawAi.polarizingOpenerOrTeaser, 0, 25, 21);
    const dialogueRealismAndFollowUps = clampInt(rawAi.dialogueRealismAndFollowUps, 0, 25, 21);
    let multiSpeakerFormatting = clampInt(rawAi.multiSpeakerFormatting, 0, 20, 17);
    const micAndCameraFraming = clampInt(rawAi.micAndCameraFraming, 0, 15, 13);
    const pacingAndPunchyCutoff = Math.min(
      clampInt(rawAi.pacingAndPunchyCutoff, 0, 15, budgetCheck.score),
      budgetCheck.score
    );

    if (hasClicheIntro) {
      polarizingOpenerOrTeaser = Math.min(polarizingOpenerOrTeaser, 8);
    }
    if (hasSingleSpeaker) {
      multiSpeakerFormatting = Math.min(multiSpeakerFormatting, 6);
    }

    const formatRubricBreakdown = {
      polarizingOpenerOrTeaser,
      dialogueRealismAndFollowUps,
      multiSpeakerFormatting,
      micAndCameraFraming,
      pacingAndPunchyCutoff,
    };

    let score =
      polarizingOpenerOrTeaser +
      dialogueRealismAndFollowUps +
      multiSpeakerFormatting +
      micAndCameraFraming +
      pacingAndPunchyCutoff;
    if (hasHardFailure) {
      score = Math.min(score, CRITIC_PASS_THRESHOLD_SCORE - 12);
    }

    const aiViolations = parseAiCriticViolations(
      rawAi.violations,
      timeline.length,
      'INTERVIEW_CRAFT_ISSUE',
      'Lead with a bold polarizing opener and distinct HOST: / GUEST: back-and-forth dialogue.'
    );
    const mergedViolations = mergeCriticViolations(deterministicViolations, aiViolations);
    const passed =
      !hasHardFailure &&
      score >= CRITIC_PASS_THRESHOLD_SCORE &&
      polarizingOpenerOrTeaser >= CRITIC_PASS_MIN_BEAT1_SCORE;

    return {
      score,
      passed,
      breakdown: toCompat(formatRubricBreakdown),
      formatRubricBreakdown,
      violations: mergedViolations,
    };
  } catch {
    const fallbackRubric = {
      polarizingOpenerOrTeaser: hasClicheIntro ? 8 : 21,
      dialogueRealismAndFollowUps: 21,
      multiSpeakerFormatting: hasSingleSpeaker ? 6 : 17,
      micAndCameraFraming: 13,
      pacingAndPunchyCutoff: budgetCheck.score,
    };
    let fallbackScore =
      fallbackRubric.polarizingOpenerOrTeaser +
      fallbackRubric.dialogueRealismAndFollowUps +
      fallbackRubric.multiSpeakerFormatting +
      fallbackRubric.micAndCameraFraming +
      fallbackRubric.pacingAndPunchyCutoff;
    if (hasHardFailure) {
      fallbackScore = Math.min(fallbackScore, CRITIC_PASS_THRESHOLD_SCORE - 12);
    }
    return {
      score: fallbackScore,
      passed: !hasHardFailure,
      breakdown: toCompat(fallbackRubric),
      formatRubricBreakdown: fallbackRubric,
      violations: deterministicViolations,
      failedOpen: true,
    };
  }
}

export async function gradeSkitCharacterAgainstContract(
  params: {
    script: CriticScriptInput;
    targetDurationSec: number;
    tabooWords?: string[];
    creatorNiche?: string;
    targetCtaType?: string | null;
    skitMode: SkitMode;
    visualBlueprint?: ReelVisualBlueprint | null;
  },
  deps: ScriptCriticServiceDeps = {}
): Promise<ScriptCriticResult> {
  const cleanMode = normalizeSkitMode(params.skitMode);
  const timeline = params.script.timeline || [];
  const tabooWords = params.tabooWords || [];
  const spokenTexts = timeline.map((b) =>
    cleanCriticText(b.spokenScript ?? b.spokenText ?? '', 1200)
  );
  const budgetCheck = computeRuntimeWordBudgetScore(spokenTexts, params.targetDurationSec);

  const deterministicViolations: ScriptCriticViolation[] = [
    ...runDeterministicSkitCharacterCriticChecks({ timeline, skitMode: cleanMode }),
    ...detectDeadAiIdioms(spokenTexts, params.targetCtaType),
    ...detectImpossibleClockTimestamps(params.script),
  ];

  if (tabooWords.length > 0) {
    const allTexts = timeline.map((b) =>
      [
        b.section ?? b.label ?? '',
        b.cameraAndFraming ?? '',
        b.actionAndLighting ?? '',
        b.visualCue ?? '',
        b.audioOrCutCue ?? '',
        b.onScreenText ?? '',
        b.spokenScript ?? b.spokenText ?? '',
      ].join(' ')
    );
    const leaked = findLeakedTabooWords(allTexts, tabooWords);
    for (const word of leaked) {
      deterministicViolations.push({
        beatIndex: 0,
        code: 'TABOO_WORD_LEAK',
        severity: 'high',
        issue: `Forbidden taboo word "${word}" appears in the skit script.`,
        concreteFix: `Remove "${word}" cleanly across all character lines and cues.`,
      });
    }
  }

  if (budgetCheck.violation) {
    deterministicViolations.push(budgetCheck.violation);
  }

  const hasMissingRoleTags = deterministicViolations.some(
    (v) => v.code === 'SKIT_MISSING_TWO_ROLE_TAGS'
  );
  const hasClicheSetup = deterministicViolations.some(
    (v) => v.code === 'SKIT_CLICHE_SETUP_FORBIDDEN'
  );
  const hasHardFailure = deterministicViolations.some((v) => v.severity === 'high');

  const callCritic = deps.callCriticAiFn || defaultCallCriticAi;
  const { systemInstruction, prompt } = buildSkitCharacterCriticPrompt({
    title: params.script.title,
    timeline,
    skitMode: cleanMode,
    targetDurationSec: params.targetDurationSec,
    creatorNiche: params.creatorNiche,
    visualBlueprint: params.visualBlueprint,
  });

  const toCompat = (rb: {
    midConflictOpening: number;
    comedicEscalationAndPunchline: number;
    characterVoiceSeparation: number;
    eyelineAndSoloShootability: number;
    snapTimingAndAudioBeats: number;
  }): ScriptCriticBreakdown => ({
    beat1HookFidelity: rb.midConflictOpening,
    beatJobAlignment: rb.comedicEscalationAndPunchline,
    transitionContinuity: rb.characterVoiceSeparation,
    voiceAndAntiCliche: rb.eyelineAndSoloShootability,
    runtimeWordBudget: rb.snapTimingAndAudioBeats,
  });

  try {
    const rawAi = await callCritic({
      prompt,
      systemInstruction,
      timeoutMs: CRITIC_TIMEOUT_MS,
      maxOutputTokens: CRITIC_MAX_OUTPUT_TOKENS,
      responseSchema: SKIT_CHARACTER_CRITIC_RESPONSE_SCHEMA,
    });

    let midConflictOpening = clampInt(rawAi.midConflictOpening, 0, 25, 21);
    const comedicEscalationAndPunchline = clampInt(rawAi.comedicEscalationAndPunchline, 0, 25, 21);
    let characterVoiceSeparation = clampInt(rawAi.characterVoiceSeparation, 0, 20, 17);
    const eyelineAndSoloShootability = clampInt(rawAi.eyelineAndSoloShootability, 0, 15, 13);
    const snapTimingAndAudioBeats = Math.min(
      clampInt(rawAi.snapTimingAndAudioBeats, 0, 15, budgetCheck.score),
      budgetCheck.score
    );

    if (hasClicheSetup) {
      midConflictOpening = Math.min(midConflictOpening, 8);
    }
    if (hasMissingRoleTags) {
      characterVoiceSeparation = Math.min(characterVoiceSeparation, 6);
    }

    const formatRubricBreakdown = {
      midConflictOpening,
      comedicEscalationAndPunchline,
      characterVoiceSeparation,
      eyelineAndSoloShootability,
      snapTimingAndAudioBeats,
    };

    let score =
      midConflictOpening +
      comedicEscalationAndPunchline +
      characterVoiceSeparation +
      eyelineAndSoloShootability +
      snapTimingAndAudioBeats;
    if (hasHardFailure) {
      score = Math.min(score, CRITIC_PASS_THRESHOLD_SCORE - 12);
    }

    const aiViolations = parseAiCriticViolations(
      rawAi.violations,
      timeline.length,
      'SKIT_CRAFT_ISSUE',
      'Open mid-conflict with distinct character tags, opposite eyelines, and a hard punchline cutoff.'
    );
    const mergedViolations = mergeCriticViolations(deterministicViolations, aiViolations);
    const passed =
      !hasHardFailure &&
      score >= CRITIC_PASS_THRESHOLD_SCORE &&
      midConflictOpening >= CRITIC_PASS_MIN_BEAT1_SCORE;

    return {
      score,
      passed,
      breakdown: toCompat(formatRubricBreakdown),
      formatRubricBreakdown,
      violations: mergedViolations,
    };
  } catch {
    const fallbackRubric = {
      midConflictOpening: hasClicheSetup ? 8 : 21,
      comedicEscalationAndPunchline: 21,
      characterVoiceSeparation: hasMissingRoleTags ? 6 : 17,
      eyelineAndSoloShootability: 13,
      snapTimingAndAudioBeats: budgetCheck.score,
    };
    let fallbackScore =
      fallbackRubric.midConflictOpening +
      fallbackRubric.comedicEscalationAndPunchline +
      fallbackRubric.characterVoiceSeparation +
      fallbackRubric.eyelineAndSoloShootability +
      fallbackRubric.snapTimingAndAudioBeats;
    if (hasHardFailure) {
      fallbackScore = Math.min(fallbackScore, CRITIC_PASS_THRESHOLD_SCORE - 12);
    }
    return {
      score: fallbackScore,
      passed: !hasHardFailure,
      breakdown: toCompat(fallbackRubric),
      formatRubricBreakdown: fallbackRubric,
      violations: deterministicViolations,
      failedOpen: true,
    };
  }
}

export async function gradeScriptAgainstContract(
  params: {
    script: CriticScriptInput;
    structureContract?: StructureContract | null;
    targetDurationSec: number;
    tabooWords?: string[];
    toneOfVoice?: string;
    creatorNiche?: string;
    targetCtaType?: string | null;
    adaptFormatId?: VideoRadarFormatId;
    formatInputs?: ExpressFormatInputs | null;
    deliverableType?: FormatDeliverableType;
    audioMode?: CinematicAudioMode;
    visualBlueprint?: ReelVisualBlueprint | null;
  },
  deps: ScriptCriticServiceDeps = {}
): Promise<ScriptCriticResult> {
  if (params.adaptFormatId === 'voiceover_broll') {
    return gradeVoiceoverBrollAgainstContract(
      {
        script: params.script,
        targetDurationSec: params.targetDurationSec,
        tabooWords: params.tabooWords,
        creatorNiche: params.creatorNiche,
        targetCtaType: params.targetCtaType,
        voTone: normalizeVoiceoverToneMode(params.formatInputs?.voTone),
        visualBlueprint: params.visualBlueprint,
      },
      deps
    );
  }
  if (params.adaptFormatId === 'before_after') {
    return gradeBeforeAfterAgainstContract(
      {
        script: params.script,
        targetDurationSec: params.targetDurationSec,
        tabooWords: params.tabooWords,
        creatorNiche: params.creatorNiche,
        targetCtaType: params.targetCtaType,
        revealMode: normalizeBeforeAfterRevealMode(params.formatInputs?.revealMode),
        visualBlueprint: params.visualBlueprint,
      },
      deps
    );
  }
  if (params.adaptFormatId === 'pov_day_in_life') {
    return gradePovDayInLifeAgainstContract(
      {
        script: params.script,
        targetDurationSec: params.targetDurationSec,
        tabooWords: params.tabooWords,
        creatorNiche: params.creatorNiche,
        targetCtaType: params.targetCtaType,
        povStyle: normalizePovStyleMode(params.formatInputs?.povStyle),
        visualBlueprint: params.visualBlueprint,
      },
      deps
    );
  }
  if (params.adaptFormatId === 'storytelling_minidoc') {
    return gradeStorytellingMinidocAgainstContract(
      {
        script: params.script,
        targetDurationSec: params.targetDurationSec,
        tabooWords: params.tabooWords,
        creatorNiche: params.creatorNiche,
        targetCtaType: params.targetCtaType,
        storyMode: normalizeStorytellingMode(params.formatInputs?.storyMode),
        visualBlueprint: params.visualBlueprint,
      },
      deps
    );
  }
  if (params.adaptFormatId === 'tutorial_breakdown') {
    return gradeTutorialBreakdownAgainstContract(
      {
        script: params.script,
        targetDurationSec: params.targetDurationSec,
        tabooWords: params.tabooWords,
        creatorNiche: params.creatorNiche,
        targetCtaType: params.targetCtaType,
        tutorialMode: normalizeTutorialMode(params.formatInputs?.tutorialMode),
        visualBlueprint: params.visualBlueprint,
      },
      deps
    );
  }
  if (params.adaptFormatId === 'listicle_tips') {
    return gradeListicleTipsAgainstContract(
      {
        script: params.script,
        targetDurationSec: params.targetDurationSec,
        tabooWords: params.tabooWords,
        creatorNiche: params.creatorNiche,
        targetCtaType: params.targetCtaType,
        listMode: normalizeListicleMode(params.formatInputs?.listMode),
        visualBlueprint: params.visualBlueprint,
      },
      deps
    );
  }
  if (params.adaptFormatId === 'split_screen_comparison') {
    return gradeSplitScreenComparisonAgainstContract(
      {
        script: params.script,
        targetDurationSec: params.targetDurationSec,
        tabooWords: params.tabooWords,
        creatorNiche: params.creatorNiche,
        targetCtaType: params.targetCtaType,
        comparisonMode: normalizeComparisonMode(params.formatInputs?.comparisonMode),
        visualBlueprint: params.visualBlueprint,
      },
      deps
    );
  }
  if (params.adaptFormatId === 'street_interview') {
    return gradeStreetInterviewAgainstContract(
      {
        script: params.script,
        targetDurationSec: params.targetDurationSec,
        tabooWords: params.tabooWords,
        creatorNiche: params.creatorNiche,
        targetCtaType: params.targetCtaType,
        interviewMode: normalizeInterviewMode(params.formatInputs?.interviewMode),
        visualBlueprint: params.visualBlueprint,
      },
      deps
    );
  }
  if (params.adaptFormatId === 'skit_character') {
    return gradeSkitCharacterAgainstContract(
      {
        script: params.script,
        targetDurationSec: params.targetDurationSec,
        tabooWords: params.tabooWords,
        creatorNiche: params.creatorNiche,
        targetCtaType: params.targetCtaType,
        skitMode: normalizeSkitMode(params.formatInputs?.skitMode),
        visualBlueprint: params.visualBlueprint,
      },
      deps
    );
  }
  if (params.deliverableType === 'shot_list') {
    return gradeVisualShotListAgainstContract(
      {
        script: params.script,
        targetDurationSec: params.targetDurationSec,
        tabooWords: params.tabooWords,
        creatorNiche: params.creatorNiche,
        audioMode: normalizeCinematicAudioMode(params.audioMode),
        visualBlueprint: params.visualBlueprint,
      },
      deps
    );
  }

  const {
    script,
    structureContract,
    targetDurationSec,
    tabooWords = [],
    toneOfVoice = '',
    creatorNiche = '',
    targetCtaType = null,
  } = params;
  const spokenTexts = (script.timeline || []).map((b) =>
    cleanCriticText(b.spokenScript ?? b.spokenText ?? '', 1200)
  );
  const budgetCheck = computeRuntimeWordBudgetScore(spokenTexts, targetDurationSec);

  // Deterministic pre-critic validators (ALWAYS run, including on fail-open!)
  const hardViolations = detectHardCriticalScriptViolations({
    script,
    structureContract,
    targetDurationSec,
    tabooWords,
    budgetCheck,
  });
  const deadIdiomViolations = detectDeadAiIdioms(spokenTexts, targetCtaType);
  const openClauseViolation = detectIncompleteBeat1OpenClause(
    spokenTexts[0] || '',
    spokenTexts[1] || ''
  );
  const impossibleClockViolations = detectImpossibleClockTimestamps(script);
  const allDeterministicViolations: ScriptCriticViolation[] = [
    ...hardViolations.map((v) => ({ ...v, severity: v.severity ?? ('high' as const) })),
    ...deadIdiomViolations,
    ...(openClauseViolation ? [openClauseViolation] : []),
    ...impossibleClockViolations,
  ];

  const beatsFormatted = (script.timeline || [])
    .map((b, idx) => {
      const label = cleanCriticText(b.section ?? b.label ?? `Beat ${idx + 1}`, 80);
      const spoken = cleanCriticText(b.spokenScript ?? b.spokenText ?? '', 900);
      const expected = structureContract?.beatPlan?.[idx];
      const expectedNote = expected
        ? ` [CONTRACT JOB: ${expected.structuralJob} | FORBIDDEN DRIFT: ${expected.forbiddenDrift}]`
        : '';
      return `Beat ${idx + 1} (${label})${expectedNote}:\n  Spoken: "${spoken}"`;
    })
    .join('\n');

  const contractBlock = structureContract
    ? [
        `STRUCTURE CONTRACT: ${structureContract.structureName} (${structureContract.structureArchetype})`,
        `PREMISE RULE: ${structureContract.premiseRule}`,
        `BEAT 1 HOOK RULE: ${structureContract.beat1HookRule}`,
        `BEAT PLAN (${structureContract.beatPlan.length} beats):`,
        ...structureContract.beatPlan.map(
          (b) =>
            `  Beat ${b.index} [${b.label}]: Job=${b.structuralJob} | Transition=${b.transitionToNext} | Forbidden=${b.forbiddenDrift}`
        ),
      ].join('\n')
    : 'No explicit StructureContract supplied—grade Beat 1 hook urgency, per-beat clarity, transitions, and voice naturalness.';

  const callCritic = deps.callCriticAiFn || defaultCallCriticAi;

  const systemInstruction =
    'You are a strict Executive Short-Form Script Critic. Grade structural fidelity ruthlessly—especially whether Beat 1 obeys beat1HookRule verbatim rather than pasting off-structure sentences or mild complaints under a mismatched header.';

  const prompt = [
    `CREATOR NICHE: ${creatorNiche || 'Creator'} | TONE OF VOICE: ${toneOfVoice || 'direct conversational'}${tabooWords.length > 0 ? ` | TABOO: ${tabooWords.join(', ')}` : ''}${targetCtaType ? ` | TARGET CTA: ${targetCtaType}` : ''}`,
    contractBlock,
    '',
    `SCRIPT TITLE: ${cleanCriticText(script.title || '', 120)}`,
    'GENERATED BEATS TO GRADE:',
    beatsFormatted,
    '',
    'Grade these 4 rubric criteria strictly and return ONLY JSON:',
    '1. beat1HookFidelity (0..25): Does Beat 1 spoken text genuinely execute beat1HookRule (NOT raw off-structure phrasing or an unresolved open clause)? Score <= 14 if Beat 1 misses the contract hook mechanic.',
    '2. beatJobAlignment (0..25): Does every beat execute its exact structuralJob without bleeding downstream spoilers or drifting?',
    '3. transitionContinuity (0..20): Do adjacent beats flow naturally from one sentence/thought into the next without jarring topic jumps?',
    '4. voiceAndAntiCliche (0..15): Sounds human in creator tone, zero AI filler clichés ("reinventing the wheel", "do the heavy lifting", "on autopilot", "doesn\'t lie", "In today\'s world", "Let\'s dive in", "Game-changer", taboo words).',
    '',
    'JSON SHAPE:',
    '{',
    '  "beat1HookFidelity": 0-25,',
    '  "beatJobAlignment": 0-25,',
    '  "transitionContinuity": 0-20,',
    '  "voiceAndAntiCliche": 0-15,',
    '  "violations": [',
    '    { "beatIndex": 1, "code": "beat1_hook_mismatch" | "beat_job_drift" | "transition_jump" | "voice_cliche", "severity": "high" | "medium" | "low", "issue": "exact mismatch", "concreteFix": "specific surgical rewrite instruction" }',
    '  ]',
    '}',
  ].join('\n');

  const compactRetryPrompt = [
    'Return ONLY compact valid JSON with keys: beat1HookFidelity (0-25), beatJobAlignment (0-25), transitionContinuity (0-20), voiceAndAntiCliche (0-15), violations (max 3 short objects with beatIndex, code, severity, issue, concreteFix).',
    structureContract ? `BEAT 1 RULE: ${structureContract.beat1HookRule}` : '',
    'BEATS:',
    (script.timeline || [])
      .map(
        (b, idx) =>
          `${idx + 1}. [${cleanCriticText(b.section ?? b.label ?? `Beat ${idx + 1}`, 40)}] "${cleanCriticText(b.spokenScript ?? b.spokenText ?? '', 260)}"`
      )
      .join('\n'),
  ]
    .filter(Boolean)
    .join('\n');

  let aiRaw: Record<string, unknown> | null = null;
  try {
    const firstTry = await callCritic({
      prompt,
      systemInstruction,
      timeoutMs: CRITIC_TIMEOUT_MS,
      maxOutputTokens: CRITIC_MAX_OUTPUT_TOKENS,
      isCompactRetry: false,
    });
    if (isValidCriticAiPayload(firstTry)) {
      aiRaw = firstTry;
    } else {
      throw new Error('Malformed or truncated critic JSON payload');
    }
  } catch {
    // Run 1 lightweight compact retry before failing open
    try {
      const retryTry = await callCritic({
        prompt: compactRetryPrompt,
        systemInstruction: 'Return strictly compact valid JSON matching the critic schema. No prose.',
        timeoutMs: Math.min(7_000, CRITIC_TIMEOUT_MS),
        maxOutputTokens: CRITIC_MAX_OUTPUT_TOKENS,
        isCompactRetry: true,
      });
      if (isValidCriticAiPayload(retryTry)) {
        aiRaw = retryTry;
      }
    } catch {
      aiRaw = null;
    }
  }

  if (aiRaw) {
    let beat1HookFidelity = clampInt(aiRaw.beat1HookFidelity, 0, 25, 20);
    const beatJobAlignment = clampInt(aiRaw.beatJobAlignment, 0, 25, 20);
    const transitionContinuity = clampInt(aiRaw.transitionContinuity, 0, 20, 16);
    let voiceAndAntiCliche = clampInt(aiRaw.voiceAndAntiCliche, 0, 15, 13);

    // Deterministic anti-rubber-stamp caps: LLM Critic cannot hand out 15/15 voice on dead AI clichés
    // or 22/25 Beat 1 on an incomplete open clause.
    if (deadIdiomViolations.length > 0) {
      voiceAndAntiCliche = Math.min(voiceAndAntiCliche, CRITIC_PASS_MIN_VOICE_SCORE - 2);
    }
    if (openClauseViolation) {
      beat1HookFidelity = Math.min(beat1HookFidelity, CRITIC_PASS_MIN_BEAT1_SCORE - 4);
    }

    const breakdown: ScriptCriticBreakdown = {
      beat1HookFidelity,
      beatJobAlignment,
      transitionContinuity,
      voiceAndAntiCliche,
      runtimeWordBudget: budgetCheck.score,
    };

    const score =
      beat1HookFidelity +
      beatJobAlignment +
      transitionContinuity +
      voiceAndAntiCliche +
      budgetCheck.score;

    const aiViolations: ScriptCriticViolation[] = Array.isArray(aiRaw.violations)
      ? aiRaw.violations
          .map((v) => {
            const rec =
              v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
            if (!rec) return null;
            const issue = cleanCriticText(rec.issue, 220);
            const concreteFix = cleanCriticText(rec.concreteFix, 240);
            if (!issue) return null;
            const rawSev = String(rec.severity || '')
              .trim()
              .toLowerCase();
            const severity: 'high' | 'medium' | 'low' | undefined =
              rawSev === 'high' || rawSev === 'medium' || rawSev === 'low'
                ? rawSev
                : undefined;
            return {
              beatIndex: clampInt(rec.beatIndex, 0, 12, 1),
              code: cleanCriticText(rec.code, 48) || 'structural_mismatch',
              ...(severity ? { severity } : {}),
              issue,
              concreteFix: concreteFix || 'Rewrite this beat to match its contract structuralJob.',
            };
          })
          .filter((v): v is ScriptCriticViolation => Boolean(v))
      : [];

    const combinedViolations = budgetCheck.violation
      ? [...aiViolations, budgetCheck.violation]
      : [...aiViolations];
    const seenKeys = new Set(combinedViolations.map((v) => `${v.code}:${v.beatIndex}:${v.issue.slice(0, 24)}`));
    for (const dv of allDeterministicViolations) {
      const k = `${dv.code}:${dv.beatIndex}:${dv.issue.slice(0, 24)}`;
      if (!seenKeys.has(k)) {
        seenKeys.add(k);
        combinedViolations.push(dv);
      }
    }

    const hasHighOrHardViolation = combinedViolations.some(
      (v) =>
        v.severity === 'high' ||
        v.code === 'taboo_word_leak' ||
        v.code === 'missing_beats' ||
        v.code === 'empty_spoken_copy' ||
        v.code === 'severe_word_budget_blowout' ||
        v.code === 'beat1_incomplete_open_clause' ||
        v.code === 'impossible_clock_timestamp'
    );

    const passed =
      score >= CRITIC_PASS_THRESHOLD_SCORE &&
      breakdown.beat1HookFidelity >= CRITIC_PASS_MIN_BEAT1_SCORE &&
      breakdown.voiceAndAntiCliche >= CRITIC_PASS_MIN_VOICE_SCORE &&
      allDeterministicViolations.length === 0 &&
      !hasHighOrHardViolation;

    return {
      score,
      passed,
      breakdown,
      violations: combinedViolations,
      failedOpen: false,
    };
  }

  // Fail-open strictly after compact retry failed — NEVER blindly pass with fake 88/100
  // when deterministic validators detected real violations!
  const hasDeterministicFailures = allDeterministicViolations.length > 0;
  const fallbackBreakdown: ScriptCriticBreakdown = {
    beat1HookFidelity: openClauseViolation ? CRITIC_PASS_MIN_BEAT1_SCORE - 4 : 22,
    beatJobAlignment: 21,
    transitionContinuity: 17,
    voiceAndAntiCliche: deadIdiomViolations.length > 0 ? CRITIC_PASS_MIN_VOICE_SCORE - 2 : 13,
    runtimeWordBudget: budgetCheck.score,
  };
  let fallbackScore =
    fallbackBreakdown.beat1HookFidelity +
    fallbackBreakdown.beatJobAlignment +
    fallbackBreakdown.transitionContinuity +
    fallbackBreakdown.voiceAndAntiCliche +
    fallbackBreakdown.runtimeWordBudget;
  if (hasDeterministicFailures) {
    fallbackScore = Math.min(fallbackScore, CRITIC_PASS_THRESHOLD_SCORE - 8);
  }

  const failOpenViolations = [
    ...allDeterministicViolations,
    ...(budgetCheck.violation ? [budgetCheck.violation] : []),
  ];

  return {
    score: fallbackScore,
    passed: !hasDeterministicFailures,
    breakdown: fallbackBreakdown,
    violations: failOpenViolations,
    failedOpen: true,
  };
}

export interface RunCriticGateParams<TScript extends CriticScriptInput> {
  stage1Script: TScript;
  structureContract?: StructureContract | null;
  targetDurationSec: number;
  tabooWords?: string[];
  toneOfVoice?: string;
  creatorNiche?: string;
  targetCtaType?: string | null;
  adaptFormatId?: VideoRadarFormatId;
  formatInputs?: ExpressFormatInputs | null;
  deliverableType?: FormatDeliverableType;
  audioMode?: CinematicAudioMode;
  visualBlueprint?: ReelVisualBlueprint | null;
  remainingRouteBudgetMs?: number;
  applySurgicalRevisionToScript: (rawRevisionAi: Record<string, unknown>, baseScript: TScript) => TScript;
  validateRevisedScript?: (candidate: TScript) => boolean;
}

/**
 * Bounded Stage 2 -> max-1 Stage 3 surgical revision -> strict non-regression rollback.
 * Triggers Stage 3 ONLY when `initialScore < 80` OR a hard critical violation exists.
 * Keeps revised ONLY if:
 * 1) `revisedScore > initialScore`, AND
 * 2) `remainingViolations.length < initialViolations.length`, AND
 * 3) `revisedBeat1 >= initialBeat1`, AND
 * 4) zero new taboo words or adjacent-beat phrase repetitions were introduced.
 */
export async function runCriticAndBoundedRevisionGate<TScript extends CriticScriptInput>(
  params: RunCriticGateParams<TScript>,
  deps: ScriptCriticServiceDeps = {}
): Promise<{
  finalScript: TScript;
  qualityAudit: ScriptQualityAudit;
}> {
  const checkedAt = new Date().toISOString();
  const isShotList = params.deliverableType === 'shot_list';
  const isDeepVisual = isDeepVisualAdaptFormatId(params.adaptFormatId);
  const cleanAudioMode = normalizeCinematicAudioMode(params.audioMode ?? params.formatInputs?.audioMode);

  const initialCritic = await gradeScriptAgainstContract(
    {
      script: params.stage1Script,
      structureContract: params.structureContract,
      targetDurationSec: params.targetDurationSec,
      tabooWords: params.tabooWords,
      toneOfVoice: params.toneOfVoice,
      creatorNiche: params.creatorNiche,
      targetCtaType: params.targetCtaType,
      adaptFormatId: params.adaptFormatId,
      formatInputs: params.formatInputs,
      deliverableType: params.deliverableType,
      audioMode: params.audioMode,
      visualBlueprint: params.visualBlueprint,
    },
    deps
  );

  if (initialCritic.passed) {
    return {
      finalScript: params.stage1Script,
      qualityAudit: {
        initialScore: initialCritic.score,
        finalScore: initialCritic.score,
        revised: false,
        fixedViolations: [],
        checkedAt,
        breakdown: initialCritic.breakdown,
        ...(initialCritic.visualBreakdown ? { visualBreakdown: initialCritic.visualBreakdown } : {}),
        ...(initialCritic.formatRubricBreakdown
          ? { formatRubricBreakdown: initialCritic.formatRubricBreakdown }
          : {}),
      },
    };
  }

  const remainingMs = params.remainingRouteBudgetMs ?? 35_000;
  if (remainingMs < 12_000) {
    return {
      finalScript: params.stage1Script,
      qualityAudit: {
        initialScore: initialCritic.score,
        finalScore: initialCritic.score,
        revised: false,
        fixedViolations: [],
        checkedAt,
        breakdown: initialCritic.breakdown,
        ...(initialCritic.visualBreakdown ? { visualBreakdown: initialCritic.visualBreakdown } : {}),
        ...(initialCritic.formatRubricBreakdown
          ? { formatRubricBreakdown: initialCritic.formatRubricBreakdown }
          : {}),
        remainingViolations: initialCritic.violations.map((v) => v.issue),
      },
    };
  }

  const callRevise =
    deps.callReviseAiFn ||
    (async (revParams: { prompt: string; systemInstruction: string; timeoutMs: number }) => {
      const result = await safeStructuredCall<Record<string, unknown>>({
        task: 'script-revise',
        contents: revParams.prompt,
        systemInstruction: revParams.systemInstruction,
        reasoningOverride: 'low',
        maxOutputTokens: 4096,
        timeoutMs: revParams.timeoutMs,
        skipCreatorContext: true,
        throwOnQuotaOrAuthError: false,
        buildFallback: () => ({}),
        validate: (parsed) => {
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            return { ok: false, errors: ['Expected JSON object'] };
          }
          return { ok: true };
        },
      });
      if (!result.ok || result.usedFallback) {
        throw new Error(result.failureReason || 'Surgical revision call failed');
      }
      return result.data;
    });

  const revisionTimeoutMs = Math.max(
    8_000,
    Math.min(CRITIC_SURGICAL_REVISION_TIMEOUT_MS, remainingMs - 4_000)
  );

  const visualRevisePack =
    isDeepVisual && params.adaptFormatId
      ? buildDeepFormatRevisionPrompt({
          adaptFormatId: params.adaptFormatId,
          timeline: params.stage1Script.timeline,
          formatInputs: params.formatInputs,
          initialScore: initialCritic.score,
          violations: initialCritic.violations,
        })
      : isShotList
        ? buildVisualShotListRevisionPrompt({
            timeline: params.stage1Script.timeline,
            audioMode: cleanAudioMode,
            initialScore: initialCritic.score,
            violations: initialCritic.violations,
          })
        : null;

  const systemInstruction = visualRevisePack
    ? visualRevisePack.systemInstruction
    : 'You are performing ONE surgical script repair pass. Fix ONLY the specific beat violations flagged by the Critic while keeping passing beats, total duration (~2.4 words/sec), and creator voice untouched. Whenever you modify ANY beat\'s spokenText, you MUST return synchronized deliveryNote, audioOrCutCue, and onScreenText matching the revised spokenText — NEVER leave quoted trigger words from deleted dialogue.';

  const prompt = visualRevisePack
    ? visualRevisePack.prompt
    : [
        params.structureContract
          ? `STRUCTURE CONTRACT: ${params.structureContract.structureName}\nBEAT 1 HOOK RULE: ${params.structureContract.beat1HookRule}`
          : 'Keep beat roles tight and natural.',
        '',
        `CRITIC VIOLATIONS TO FIX SURGICALLY (Score was ${initialCritic.score}/100, Beat 1=${initialCritic.breakdown.beat1HookFidelity}/25):`,
        ...initialCritic.violations.map(
          (v, i) => `${i + 1}. [Beat ${v.beatIndex || 'All'} | ${v.code}] ${v.issue} -> FIX: ${v.concreteFix}`
        ),
        '',
        'STAGE-DIRECTION SYNC RULE (MANDATORY): Whenever ANY beat\'s spokenText changes, rewrite its deliveryNote, audioOrCutCue, and onScreenText so every quoted cue word appears verbatim in the revised spokenText. Do NOT introduce taboo words or repeat phrases across adjacent beats.',
        '',
        'CURRENT BEATS JSON:',
        JSON.stringify(
          params.stage1Script.timeline.map((b, i) => ({
            index: i + 1,
            label: b.section ?? b.label ?? `Beat ${i + 1}`,
            spokenText: b.spokenScript ?? b.spokenText ?? '',
            visualDirection: b.visualCue ?? '',
            deliveryNote: b.deliveryNote ?? '',
            audioOrCutCue: b.audioOrCutCue ?? '',
            onScreenText: b.onScreenText ?? '',
          }))
        ),
        '',
        'Return ONLY JSON with "beats" array matching exact beat count and order:',
        '{ "beats": [ { "index": 1, "label": "...", "spokenText": "...", "visualDirection": "...", "deliveryNote": "...", "audioOrCutCue": "...", "onScreenText": "..." } ] }',
      ].join('\n');

  try {
    const rawRevise = await callRevise({
      prompt,
      systemInstruction,
      timeoutMs: revisionTimeoutMs,
    });

    const revisedCandidate = params.applySurgicalRevisionToScript(
      rawRevise,
      params.stage1Script
    );

    if (params.validateRevisedScript && !params.validateRevisedScript(revisedCandidate)) {
      return {
        finalScript: params.stage1Script,
        qualityAudit: {
          initialScore: initialCritic.score,
          finalScore: initialCritic.score,
          revised: false,
          fixedViolations: [],
          checkedAt,
          breakdown: initialCritic.breakdown,
          ...(initialCritic.visualBreakdown
            ? { visualBreakdown: initialCritic.visualBreakdown }
            : {}),
          ...(initialCritic.formatRubricBreakdown
            ? { formatRubricBreakdown: initialCritic.formatRubricBreakdown }
            : {}),
          remainingViolations: initialCritic.violations.map((v) => v.issue),
        },
      };
    }

    const revisedCritic = await gradeScriptAgainstContract(
      {
        script: revisedCandidate,
        structureContract: params.structureContract,
        targetDurationSec: params.targetDurationSec,
        tabooWords: params.tabooWords,
        toneOfVoice: params.toneOfVoice,
        creatorNiche: params.creatorNiche,
        targetCtaType: params.targetCtaType,
        adaptFormatId: params.adaptFormatId,
        formatInputs: params.formatInputs,
        deliverableType: params.deliverableType,
        audioMode: params.audioMode,
        visualBlueprint: params.visualBlueprint,
      },
      deps
    );

    const extractTextsForTaboo = (scriptObj: TScript): string[] =>
      isShotList || isDeepVisual
        ? (scriptObj.timeline || []).map((b) =>
            [
              b.cameraAndFraming ?? '',
              b.actionAndLighting ?? '',
              b.visualCue ?? '',
              b.audioOrCutCue ?? '',
              b.onScreenText ?? '',
              b.spokenScript ?? b.spokenText ?? '',
            ].join(' ')
          )
        : (scriptObj.timeline || []).map((b) =>
            cleanCriticText(b.spokenScript ?? b.spokenText ?? '', 1200)
          );

    const initialTexts = extractTextsForTaboo(params.stage1Script);
    const revisedTexts = extractTextsForTaboo(revisedCandidate);
    const initialTabooSet = new Set(findLeakedTabooWords(initialTexts, params.tabooWords || []));
    const revisedTabooList = findLeakedTabooWords(revisedTexts, params.tabooWords || []);
    const introducedNewTaboo = revisedTabooList.some((w) => !initialTabooSet.has(w));

    const introducedNewAdjacentRepeat = isShotList
      ? false
      : (() => {
          const initialSpoken = (params.stage1Script.timeline || []).map((b) =>
            cleanCriticText(b.spokenScript ?? b.spokenText ?? '', 1200)
          );
          const revisedSpoken = (revisedCandidate.timeline || []).map((b) =>
            cleanCriticText(b.spokenScript ?? b.spokenText ?? '', 1200)
          );
          const initialRepeatSet = new Set(detectAdjacentBeatPhraseRepetitions(initialSpoken));
          const revisedRepeats = detectAdjacentBeatPhraseRepetitions(revisedSpoken);
          return revisedRepeats.some((p) => !initialRepeatSet.has(p));
        })();

    const initialHookScore = isShotList
      ? initialCritic.visualBreakdown?.openingVisualHook ?? initialCritic.breakdown.beat1HookFidelity
      : initialCritic.breakdown.beat1HookFidelity;
    const revisedHookScore = isShotList
      ? revisedCritic.visualBreakdown?.openingVisualHook ?? revisedCritic.breakdown.beat1HookFidelity
      : revisedCritic.breakdown.beat1HookFidelity;

    // Strict non-regression acceptance gate
    const shouldKeepRevised =
      revisedCritic.score > initialCritic.score &&
      revisedCritic.violations.length < initialCritic.violations.length &&
      revisedHookScore >= initialHookScore &&
      !introducedNewTaboo &&
      !introducedNewAdjacentRepeat;

    if (!shouldKeepRevised) {
      return {
        finalScript: params.stage1Script,
        qualityAudit: {
          initialScore: initialCritic.score,
          finalScore: initialCritic.score,
          revised: false,
          fixedViolations: [],
          checkedAt,
          breakdown: initialCritic.breakdown,
          ...(initialCritic.visualBreakdown
            ? { visualBreakdown: initialCritic.visualBreakdown }
            : {}),
          ...(initialCritic.formatRubricBreakdown
            ? { formatRubricBreakdown: initialCritic.formatRubricBreakdown }
            : {}),
          remainingViolations: initialCritic.violations.map((v) => v.issue),
        },
      };
    }

    const remainingIssuesSet = new Set(
      revisedCritic.violations.map((v) => v.code)
    );
    const fixedViolations = initialCritic.violations
      .filter((v) => !remainingIssuesSet.has(v.code) || revisedCritic.passed)
      .map((v) => v.issue);

    return {
      finalScript: revisedCandidate,
      qualityAudit: {
        initialScore: initialCritic.score,
        finalScore: revisedCritic.score,
        revised: true,
        fixedViolations:
          fixedViolations.length > 0
            ? fixedViolations
            : initialCritic.violations.slice(0, 2).map((v) => v.issue),
        checkedAt,
        breakdown: revisedCritic.breakdown,
        ...(revisedCritic.visualBreakdown
          ? { visualBreakdown: revisedCritic.visualBreakdown }
          : {}),
        ...(revisedCritic.formatRubricBreakdown
          ? { formatRubricBreakdown: revisedCritic.formatRubricBreakdown }
          : {}),
        ...(revisedCritic.violations.length > 0
          ? { remainingViolations: revisedCritic.violations.map((v) => v.issue) }
          : {}),
      },
    };
  } catch {
    return {
      finalScript: params.stage1Script,
      qualityAudit: {
        initialScore: initialCritic.score,
        finalScore: initialCritic.score,
        revised: false,
        fixedViolations: [],
        checkedAt,
        breakdown: initialCritic.breakdown,
        ...(initialCritic.visualBreakdown
          ? { visualBreakdown: initialCritic.visualBreakdown }
          : {}),
        ...(initialCritic.formatRubricBreakdown
          ? { formatRubricBreakdown: initialCritic.formatRubricBreakdown }
          : {}),
        remainingViolations: initialCritic.violations.map((v) => v.issue),
      },
    };
  }
}

export const SCRIPT_CRITIC_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: Type.OBJECT,
  properties: {
    beat1HookFidelity: { type: Type.INTEGER },
    beatJobAlignment: { type: Type.INTEGER },
    transitionContinuity: { type: Type.INTEGER },
    voiceAndAntiCliche: { type: Type.INTEGER },
    violations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          beatIndex: { type: Type.INTEGER },
          code: { type: Type.STRING },
          severity: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
          issue: { type: Type.STRING },
          concreteFix: { type: Type.STRING },
        },
      },
    },
  },
};
