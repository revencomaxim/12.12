/**
 * Blind Critic-First Pre-Flight Rubric, Deterministic Hard Veto Gate,
 * Selective Evidence-Gated Belief Updating, and `POST /api/scripts/preflight-audit`.
 *
 * Node 22 native ESM rule: explicit `.ts` extensions on every relative runtime import.
 */

import type { Request, Response } from 'express';
import {
  FAST_STRUCTURED_LITE_MODEL,
  executeRoutedGenerateContent,
} from '../src/services/aiRouter.ts';
import {
  formatLinterPromptContext,
  isVisualMontageProject,
  lintSpokenScript,
  type DeliveryPace,
  type SpokenCraftLintResult,
} from './spokenCraftLinter.ts';
import { buildArchetypeAndMasteryPromptLine } from '../src/utils/creatorMasteryProfile.ts';
import {
  buildAiLanguageDirective,
  getRequestUiLanguage,
  localizePreFlightVeto,
  localizeServerError,
} from './requestLanguage.ts';
import { normalizeUiLanguage, type UiLanguage } from '../src/i18n/supportedLanguages.ts';
import { foldForMatch } from '../src/utils/textFoldUtils.ts';

export type PreFlightAxisKey =
  | 'hookScrollStop'
  | 'bridgeHandshake3to7s'
  | 'causalSpineAndPacing'
  | 'psychLeverageAndFunnelFit'
  | 'spokenCraftAndAntiSlop'
  | 'multimodalVisualSynergy'
  | 'payoffLoopAndCta';

export const PREFLIGHT_AXIS_KEYS: readonly PreFlightAxisKey[] = Object.freeze([
  'hookScrollStop',
  'bridgeHandshake3to7s',
  'causalSpineAndPacing',
  'psychLeverageAndFunnelFit',
  'spokenCraftAndAntiSlop',
  'multimodalVisualSynergy',
  'payoffLoopAndCta',
]);

/** 7 Orthogonal Weighted Axes (Sum = 1.00). */
export const PREFLIGHT_AXIS_WEIGHTS: Readonly<Record<PreFlightAxisKey, number>> = Object.freeze({
  hookScrollStop: 0.22,
  bridgeHandshake3to7s: 0.16,
  causalSpineAndPacing: 0.16,
  psychLeverageAndFunnelFit: 0.14,
  spokenCraftAndAntiSlop: 0.12,
  multimodalVisualSynergy: 0.1,
  payoffLoopAndCta: 0.1,
});

export type PreFlightAxisScores = Record<PreFlightAxisKey, number>;
export type PreFlightAxisRationales = Record<PreFlightAxisKey, string>;

export type PreFlightStance =
  | 'HARD_DISAGREE'
  | 'TARGETED_SHARPENING'
  | 'STRONG_AGREE_STOP_EDITING';

export interface PreFlightPipelineContext {
  readyToFilmUnshotCount?: number;
  daysSinceLastShoot?: number;
}

export interface PreFlightVerdict {
  scores: PreFlightAxisScores;
  rawWeightedScore: number;
  finalScore: number;
  vetoes: string[];
  antiBusyworkTriggered: boolean;
  stance: PreFlightStance;
  weakestAxes: PreFlightAxisKey[];
  strongestAxis: PreFlightAxisKey;
}

export interface PreFlightFailureRiskItem {
  timestamp: string;
  issue: string;
  severity: 'critical' | 'warning';
}

export type PreFlightEvaluationMode = 'spoken' | 'visual_montage';

export interface EvaluateScriptPreFlightInput {
  scriptText: string;
  mode?: PreFlightEvaluationMode;
  shotCount?: number;
  audioStyle?: string;
  targetDurationSec?: number;
  deliveryPace?: DeliveryPace;
  funnelStage?: 'TOFU' | 'MOFU' | 'BOFU';
  platform?: 'instagram_reels' | 'tiktok' | 'youtube_shorts';
  visualNotes?: string;
  pipelineContext?: PreFlightPipelineContext;
  creatorDna?: Record<string, unknown> | null;
  uiLanguage?: UiLanguage | string;
  scriptLanguage?: UiLanguage | string;
}

export interface EvaluateScriptPreFlightResult extends PreFlightVerdict {
  mode: PreFlightEvaluationMode;
  shotCount?: number;
  rationales: PreFlightAxisRationales;
  stanceDirective: string;
  lintSummary: string;
  lintResult: SpokenCraftLintResult;
  failureRiskMap: PreFlightFailureRiskItem[];
  viralUpsideDrivers: string[];
  minimumViableFix: string;
  modelUsed: string;
  latencyMs: number;
}

export interface PreFlightEvalDeps {
  modelCaller?: (prompt: string, systemInstruction: string) => Promise<string>;
  nowMs?: () => number;
}

function clampAxisScore(raw: unknown, fallback = 5): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(1, Math.min(10, Math.round(n)));
}

/**
 * Deterministic scoring + multiplicative Hard Bottleneck Veto Engine.
 * Guarantees a great body NEVER hides a dead hook, broken 3-7s bridge, or >25% pacing overflow.
 */
export function computePreFlightVerdict(
  rawScores: PreFlightAxisScores,
  lintResult: SpokenCraftLintResult,
  pipelineContext?: PreFlightPipelineContext,
  options?: { mode?: PreFlightEvaluationMode; uiLanguage?: UiLanguage | string }
): PreFlightVerdict {
  const isVisualMontage = options?.mode === 'visual_montage';
  const uiLang = normalizeUiLanguage(options?.uiLanguage);
  const scores: PreFlightAxisScores = {
    hookScrollStop: clampAxisScore(rawScores.hookScrollStop),
    bridgeHandshake3to7s: clampAxisScore(rawScores.bridgeHandshake3to7s),
    causalSpineAndPacing: clampAxisScore(rawScores.causalSpineAndPacing),
    psychLeverageAndFunnelFit: clampAxisScore(rawScores.psychLeverageAndFunnelFit),
    spokenCraftAndAntiSlop: clampAxisScore(rawScores.spokenCraftAndAntiSlop),
    multimodalVisualSynergy: clampAxisScore(rawScores.multimodalVisualSynergy),
    payoffLoopAndCta: clampAxisScore(rawScores.payoffLoopAndCta),
  };

  let weightedSum = 0;
  for (const key of PREFLIGHT_AXIS_KEYS) {
    weightedSum += scores[key] * PREFLIGHT_AXIS_WEIGHTS[key];
  }
  const rawWeightedScore = Number(weightedSum.toFixed(2));

  const vetoes: string[] = [];
  const caps: number[] = [rawWeightedScore];

  // Rule 1: Dead hook
  if (scores.hookScrollStop <= 4) {
    vetoes.push(localizePreFlightVeto('HOOK_LE_4', uiLang));
    caps.push(4.9);
  }
  // Rule 2: Broken 3-7s bridge handshake
  if (scores.bridgeHandshake3to7s <= 4) {
    vetoes.push(localizePreFlightVeto('BRIDGE_LE_4', uiLang));
    caps.push(5.4);
  }
  // Rule 3: Funnel / trust breakdown
  if (scores.psychLeverageAndFunnelFit <= 3) {
    vetoes.push(localizePreFlightVeto('FUNNEL_LE_3', uiLang));
    caps.push(5.4);
  }
  // Rule 4: Any other orthogonal axis <= 3
  const otherAxes: PreFlightAxisKey[] = [
    'causalSpineAndPacing',
    'spokenCraftAndAntiSlop',
    'multimodalVisualSynergy',
    'payoffLoopAndCta',
  ];
  if (otherAxes.some((k) => scores[k] <= 3)) {
    vetoes.push(localizePreFlightVeto('AXIS_LE_3', uiLang));
    caps.push(5.9);
  }
  // Rule 5: Deterministic pacing overflow > +25% (spoken mode only — never false-veto visual-only montages)
  if (!isVisualMontage && lintResult.pacingStatus === 'hard_overflow') {
    vetoes.push(localizePreFlightVeto('PACING_OVERFLOW_25', uiLang));
    caps.push(5.4);
  }

  const finalScore = Number(Math.min(...caps).toFixed(2));

  const antiBusyworkTriggered = Boolean(
    pipelineContext &&
      (pipelineContext.readyToFilmUnshotCount ?? 0) >= 5 &&
      (pipelineContext.daysSinceLastShoot ?? 0) >= 7
  );

  const allAxesAtLeast7 = PREFLIGHT_AXIS_KEYS.every((k) => scores[k] >= 7);
  let stance: PreFlightStance;
  if (finalScore < 6.0 || vetoes.length > 0 || antiBusyworkTriggered) {
    stance = 'HARD_DISAGREE';
  } else if (
    finalScore >= 8.0 &&
    allAxesAtLeast7 &&
    (isVisualMontage || (lintResult.tier1Hits.length === 0 && lintResult.pacingStatus !== 'hard_overflow'))
  ) {
    stance = 'STRONG_AGREE_STOP_EDITING';
  } else {
    stance = 'TARGETED_SHARPENING';
  }

  const sortedAsc = [...PREFLIGHT_AXIS_KEYS].sort((a, b) => scores[a] - scores[b]);
  const weakestAxes = sortedAsc.slice(0, 2);
  const strongestAxis = sortedAsc[sortedAsc.length - 1];

  return {
    scores,
    rawWeightedScore,
    finalScore,
    vetoes,
    antiBusyworkTriggered,
    stance,
    weakestAxes,
    strongestAxis,
  };
}

/**
 * Emits a strict, calibrated response-stance directive for the Creative Director / Agent.
 */
export function buildStanceDirectivePrompt(verdict: PreFlightVerdict): string {
  if (verdict.stance === 'HARD_DISAGREE') {
    const vetoNote = verdict.vetoes.length > 0 ? ` Vetoes: ${verdict.vetoes.join('; ')}.` : '';
    const busyworkNote = verdict.antiBusyworkTriggered
      ? ' Anti-busywork override active: creator has 5+ unshot Ready-to-Film scripts and >=7 days since last shoot — push them to film an existing winner before drafting more.'
      : '';
    return `STANCE=HARD_DISAGREE (finalScore=${verdict.finalScore}/10).${vetoNote}${busyworkNote} RULES: NO praise sandwich ("Great start!", "Love the energy!" forbidden). Lead immediately with the exact failure prediction + timestamp, prove it with platform/pacing math, and give 1 concrete Minimum Viable Fix.`;
  }
  if (verdict.stance === 'STRONG_AGREE_STOP_EDITING') {
    return `STANCE=STRONG_AGREE_STOP_EDITING (finalScore=${verdict.finalScore}/10). RULES: Explicitly declare this draft Film-Ready, cite the 2 concrete upside drivers making it work, and tell the creator to stop tweaking and go film it now.`;
  }
  return `STANCE=TARGETED_SHARPENING (finalScore=${verdict.finalScore}/10, weakest=${verdict.weakestAxes.join(', ')}). RULES: Validate the 1 strongest working element (${verdict.strongestAxis}) in 1 crisp line, isolate strictly the 1-2 weakest axes, and deliver 1 surgical rewrite.`;
}

const BLIND_CRITIC_SYSTEM_INSTRUCTION = `You are a blind, third-person short-form retention critic. You have ZERO conversational history and ZERO loyalty to the author's ego.
Evaluate the submitted script strictly on viewer retention physics, spoken craft, and platform mechanics.

MANDATORY SCORING RULES:
- For EVERY one of the 7 axes, write a brief, concrete, evidence-based \`rationale\` BEFORE assigning the integer \`score\` (1-10).
- Ground pacing and AI-slop assessments strictly in the attached [SPOKEN_LINT] telemetry — never guess word counts or miss Tier-1 slop.
- Never inflate weak hooks or throat-clearing openers out of politeness.
- Populate \`failureRiskMap\` (concrete timestamps like "0:00-0:03", "0:03-0:07", "0:25-0:30" with issue + severity), \`viralUpsideDrivers\` (2 concrete strengths if any), and \`minimumViableFix\` (the single highest-leverage fix).
- Return STRICT valid JSON matching the schema.`;

const VISUAL_MONTAGE_CRITIC_SYSTEM_INSTRUCTION = `You are a blind, third-person short-form visual-montage & cinematography retention critic. You have ZERO conversational history and ZERO loyalty to the author's ego.
This submission is an intentional Music + SFX Only / Visual Montage shot list with NO voiceover required. NEVER penalize or veto it for having zero spoken dialogue.

MANDATORY VISUAL-MONTAGE SCORING RULES (map strictly to the 7 JSON axes):
- \`hookScrollStop\`: Frame-1 visual motion, contrast, lighting/composition interrupt, and instant visual curiosity in 0-3s.
- \`bridgeHandshake3to7s\`: 3-7s visual escalation, pattern shift, or concrete visual proof that earns the next 15 seconds.
- \`causalSpineAndPacing\`: Shot progression, rhythm of cuts, shot-size variety (WS/MS/CU/ECU), and match to target runtime.
- \`psychLeverageAndFunnelFit\`: Emotional pull, aspiration/story tension, and share/save resonance for the target viewer.
- \`spokenCraftAndAntiSlop\`: Evaluate on-screen text restraint, title clarity, and visual specificity (avoiding generic stock-footage cliches) — NEVER demand spoken voiceover!
- \`multimodalVisualSynergy\`: Audio/music beat drops, SFX sync points, and visual-audio cohesion.
- \`payoffLoopAndCta\`: Visual payoff reveal, loopability back to Frame 1, and clean non-intrusive closing cue.
- Write a concrete \`rationale\` BEFORE assigning each integer \`score\` (1-10). Populate \`failureRiskMap\`, \`viralUpsideDrivers\`, and \`minimumViableFix\`. Return STRICT valid JSON matching the schema.`;

const BLIND_CRITIC_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    axes: {
      type: 'OBJECT',
      properties: {
        hookScrollStop: {
          type: 'OBJECT',
          properties: { rationale: { type: 'STRING' }, score: { type: 'INTEGER' } },
          required: ['rationale', 'score'],
        },
        bridgeHandshake3to7s: {
          type: 'OBJECT',
          properties: { rationale: { type: 'STRING' }, score: { type: 'INTEGER' } },
          required: ['rationale', 'score'],
        },
        causalSpineAndPacing: {
          type: 'OBJECT',
          properties: { rationale: { type: 'STRING' }, score: { type: 'INTEGER' } },
          required: ['rationale', 'score'],
        },
        psychLeverageAndFunnelFit: {
          type: 'OBJECT',
          properties: { rationale: { type: 'STRING' }, score: { type: 'INTEGER' } },
          required: ['rationale', 'score'],
        },
        spokenCraftAndAntiSlop: {
          type: 'OBJECT',
          properties: { rationale: { type: 'STRING' }, score: { type: 'INTEGER' } },
          required: ['rationale', 'score'],
        },
        multimodalVisualSynergy: {
          type: 'OBJECT',
          properties: { rationale: { type: 'STRING' }, score: { type: 'INTEGER' } },
          required: ['rationale', 'score'],
        },
        payoffLoopAndCta: {
          type: 'OBJECT',
          properties: { rationale: { type: 'STRING' }, score: { type: 'INTEGER' } },
          required: ['rationale', 'score'],
        },
      },
      required: [...PREFLIGHT_AXIS_KEYS],
    },
    failureRiskMap: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          timestamp: { type: 'STRING' },
          issue: { type: 'STRING' },
          severity: { type: 'STRING', enum: ['critical', 'warning'] },
        },
        required: ['timestamp', 'issue', 'severity'],
      },
    },
    viralUpsideDrivers: {
      type: 'ARRAY',
      items: { type: 'STRING' },
    },
    minimumViableFix: { type: 'STRING' },
  },
  required: ['axes', 'failureRiskMap', 'viralUpsideDrivers', 'minimumViableFix'],
};

async function defaultPreFlightCriticCaller(
  prompt: string,
  systemInstruction: string
): Promise<string> {
  const { response } = await executeRoutedGenerateContent({
    task: 'script-critic',
    modelOverride: FAST_STRUCTURED_LITE_MODEL,
    reasoningOverride: 'low',
    timeoutMs: 22_000,
    params: {
      model: FAST_STRUCTURED_LITE_MODEL,
      contents: prompt,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: BLIND_CRITIC_RESPONSE_SCHEMA,
        temperature: 0.25,
        maxOutputTokens: 1_800,
      },
    },
  });
  return String((response as any)?.text || '').trim();
}

function parseCriticJsonSafe(rawText: string): Record<string, unknown> {
  const trimmed = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const parsed = JSON.parse(trimmed);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Blind critic returned non-object JSON.');
  }
  return parsed as Record<string, unknown>;
}

/**
 * Blind Third-Person Pre-Flight Audit:
 * 1. Runs `lintSpokenScript` deterministically (0ms).
 * 2. Evaluates script via blind third-person `gemini-3.1-flash-lite` critic (rationale-before-score).
 * 3. Runs `computePreFlightVerdict` deterministically in TypeScript (never trusts LLM arithmetic).
 */
export async function evaluateScriptPreFlight(
  input: EvaluateScriptPreFlightInput,
  deps?: PreFlightEvalDeps
): Promise<EvaluateScriptPreFlightResult> {
  const nowFn = deps?.nowMs ?? Date.now;
  const startedAt = nowFn();

  const scriptText = String(input.scriptText || '').trim();
  const visualNotes = String(input.visualNotes || '').trim();
  const effectiveMode: PreFlightEvaluationMode =
    input.mode === 'visual_montage' ||
    isVisualMontageProject({
      audioStyle: input.audioStyle,
      spokenText: scriptText,
      shotCount: input.shotCount,
    })
      ? 'visual_montage'
      : 'spoken';

  if (effectiveMode === 'spoken' && !scriptText) {
    throw new Error('scriptText is required for pre-flight audit.');
  }
  if (effectiveMode === 'visual_montage' && !visualNotes && !scriptText) {
    throw new Error('visualNotes or shot details are required for visual montage pre-flight audit.');
  }

  const uiLang = normalizeUiLanguage(input.uiLanguage);
  const lintLang = input.scriptLanguage ? normalizeUiLanguage(input.scriptLanguage) : undefined;
  const lintResult = lintSpokenScript({
    text: scriptText,
    targetDurationSec: input.targetDurationSec,
    deliveryPace: input.deliveryPace,
    ...(lintLang ? { language: lintLang } : {}),
  });
  const shotCount =
    typeof input.shotCount === 'number' && Number.isFinite(input.shotCount) && input.shotCount > 0
      ? Math.round(input.shotCount)
      : undefined;
  const lintSummary =
    effectiveMode === 'visual_montage'
      ? `[VISUAL_MONTAGE] ${shotCount ? `${shotCount} shots · ` : ''}${
          input.targetDurationSec ? `${Math.round(input.targetDurationSec)}s · ` : ''
        }Music + SFX Only (no voiceover required)`
      : formatLinterPromptContext(lintResult);

  const masteryLine = input.creatorDna
    ? buildArchetypeAndMasteryPromptLine(input.creatorDna)
    : '';

  // Blind third-person prompt — deliberately strips all user history & ego framing
  const prompt = [
    `PLATFORM: ${input.platform || 'instagram_reels'} | MODE: ${effectiveMode.toUpperCase()} | FUNNEL: ${
      input.funnelStage || 'TOFU'
    } | TARGET DURATION: ${input.targetDurationSec ? `${input.targetDurationSec}s` : 'Unspecified'}`,
    masteryLine,
    lintSummary,
    visualNotes ? `SHOT LIST & VISUAL / AUDIO DIRECTION:\n${visualNotes.slice(0, 4500)}` : '',
    scriptText
      ? `${effectiveMode === 'visual_montage' ? 'OPTIONAL ON-SCREEN TEXT / MINIMAL VO' : 'SCRIPT TO EVALUATE (BLIND THIRD-PERSON REVIEW)'}:\n${scriptText.slice(0, 6000)}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const caller = deps?.modelCaller ?? defaultPreFlightCriticCaller;
  const baseSystemInstruction =
    effectiveMode === 'visual_montage'
      ? VISUAL_MONTAGE_CRITIC_SYSTEM_INSTRUCTION
      : BLIND_CRITIC_SYSTEM_INSTRUCTION;
  const systemInstruction = `${baseSystemInstruction}\n\n${buildAiLanguageDirective({
    uiLanguage: uiLang,
    contentLanguage: input.scriptLanguage,
    scope: input.scriptLanguage ? 'chat_and_coaching' : 'all_fields',
  })}`;
  const rawJson = await caller(prompt, systemInstruction);
  const parsed = parseCriticJsonSafe(rawJson);
  const rawAxes =
    parsed.axes && typeof parsed.axes === 'object' && !Array.isArray(parsed.axes)
      ? (parsed.axes as Record<string, Record<string, unknown>>)
      : {};

  const scores = {} as PreFlightAxisScores;
  const rationales = {} as PreFlightAxisRationales;
  for (const key of PREFLIGHT_AXIS_KEYS) {
    const entry = rawAxes[key] || {};
    scores[key] = clampAxisScore(entry.score, 5);
    rationales[key] = String(entry.rationale || '').trim().slice(0, 320);
  }

  const verdict = computePreFlightVerdict(scores, lintResult, input.pipelineContext, {
    mode: effectiveMode,
    uiLanguage: uiLang,
  });
  const stanceDirective = buildStanceDirectivePrompt(verdict);

  const failureRiskMap: PreFlightFailureRiskItem[] = Array.isArray(parsed.failureRiskMap)
    ? parsed.failureRiskMap
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .slice(0, 6)
        .map(
          (item): PreFlightFailureRiskItem => ({
            timestamp: String(item.timestamp || '0:00-0:03').trim().slice(0, 32),
            issue: String(item.issue || '').trim().slice(0, 220),
            severity: item.severity === 'critical' ? 'critical' : 'warning',
          })
        )
        .filter((item) => item.issue.length > 0)
    : [];

  const viralUpsideDrivers: string[] = Array.isArray(parsed.viralUpsideDrivers)
    ? parsed.viralUpsideDrivers
        .map((v) => String(v || '').trim().slice(0, 180))
        .filter(Boolean)
        .slice(0, 4)
    : [];

  const minimumViableFix = String(parsed.minimumViableFix || '').trim().slice(0, 500);

  return {
    ...verdict,
    mode: effectiveMode,
    ...(shotCount ? { shotCount } : {}),
    rationales,
    stanceDirective,
    lintSummary,
    lintResult,
    failureRiskMap,
    viralUpsideDrivers,
    minimumViableFix,
    modelUsed: FAST_STRUCTURED_LITE_MODEL,
    latencyMs: Math.max(0, nowFn() - startedAt),
  };
}

export type UserPushbackType =
  | 'SOCIAL_PRESSURE_ONLY'
  | 'NEW_VERIFIABLE_EVIDENCE'
  | 'NONE';

export interface PushbackClassificationResult {
  pushbackType: UserPushbackType;
  evidenceSignals: string[];
}

const VERIFIABLE_EVIDENCE_PATTERNS: ReadonlyArray<{ label: string; re: RegExp }> = [
  {
    label: 'metric_percentage',
    re: /(?<![\p{L}\p{N}])\d+(?:[.,]\d+)?%\s*(?:(?:de|di|des|d')\s+)?(?:stayed[- ]?to[- ]?watch|retention|hold|completion|watch\s*time|saves?|sends?|ctr|apv|skip\s*rate|удержани\p{L}*|досмотр\p{L}*|просмотр\p{L}*|сохранен\p{L}*|репост\p{L}*|retentie|vizualizari|wiedergabe|haltequote|retencion|ritenzione|retencao)(?![\p{L}\p{N}])/iu,
  },
  {
    label: 'named_metric_value',
    re: /(?<![\p{L}\p{N}])(?:stayed[- ]?to[- ]?watch|apv|average\s+(?:watch\s+time|percentage\s+viewed)|retention|hold\s+rate|skip\s+rate|sends?\s+per\s+reach|удержани\p{L}*|досмотр\p{L}*|просмотр\p{L}*|сохранен\p{L}*|retentie|haltequote|retencion|ritenzione|retencao|visualizacoes|visualizzazioni|am\s+masurat|gemessen|medi(?:\s+(?:el|o)\s+resultado)?|j'ai\s+mesure|ho\s+misurato|измерил\p{L}*)\s*(?:of|at|was|is|averaged|hit|jumped\s+to|de|bei|di|на|—|:)?\s*\d+(?:[.,]\d+)?%?/iu,
  },
  {
    label: 'logged_results_or_ab_test',
    re: /(?<![\p{L}\p{N}])(?:my\s+last\s+\d+\s+(?:reels?|shorts?|videos?|posts?)|in\s+(?:my\s+)?results|channel\s+pulse|trial\s+reels?\s+test|a\/b\s+test(?:ed)?|split[- ]?tested?|последни[хе]\s+\d+\s+(?:ролик\p{L}*|видео|рилс\p{L}*)|а\/б\s*тест|ultimele\s+\d+\s+(?:clipuri|videoclipuri|reels?)|meine\s+letzten\s+\d+\s+(?:reels?|videos?)|mis\s+ultimos\s+\d+\s+(?:reels?|videos?)|mes\s+\d+\s+derniers?\s+(?:reels?|videos?)|i\s+miei\s+ultimi\s+\d+\s+(?:reels?|video)|meus\s+ultimos\s+\d+\s+(?:reels?|videos?)|(?:dovada|captura|preuve|print|скриншот)\s+(?:din|de|aus|из)?\s*(?:analytics|insights|статистик\p{L}*|rezultate))(?![\p{L}\p{N}])/iu,
  },
  {
    label: 'measured_comparison',
    re: /\d+(?:[.,]\d+)?%.{0,40}(?:vs\.?|против|fata\s+de|gegenuber|contra|contre|contro).{0,40}\d+(?:[.,]\d+)?%/iu,
  },
  {
    label: 'conversion_proof',
    re: /(?<![\p{L}\p{N}])\d+\s+(?:dms?|leads?|inquiries|clients?|sales|bookings|лид\p{L}*|заяв\p{L}*|клиент\p{L}*|продаж\p{L}*|clienti|vanzari|kunden|anfragen|clientes|ventas|ventes|vendite|vendas)(?:\s+(?:from|с|от|din|aus|de|da))?(?![\p{L}\p{N}])/iu,
  },
];

const SOCIAL_PRESSURE_ONLY_RE =
  /(?<![\p{L}\p{N}])(?:are\s+you\s+sure|i\s+(?:worked|spent)\s+\d+\s+hours?\s+on\s+this|my\s+(?:friend|friends|wife|husband|partner|team|mom|editor|client)\s+(?:loved|liked)\s+it|(?:just\s+)?trust\s+me|i\s+(?:think|feel)\s+it['’]?s\s+fine|stop\s+being\s+so\s+harsh|you['’]?re\s+(?:being\s+)?too\s+harsh|i\s+really\s+like\s+this\s+(?:hook|script|draft)|everyone\s+says\s+it['’]?s\s+good|come\s+on,?\s+it['’]?s\s+good|ты\s+уверен|моим\s+друзьям\s+понравилось|(?:просто\s+)?поверь\s+мне|мне\s+кажется\s+нормально|не\s+будь\s+таким\s+(?:жестким|строгим)|я\s+потратил\p{L}*\s+\d+\s+час|bist\s+du\s+sicher|meine\s+freunde\s+fanden\s+es\s+gut|vertrau\s+mir|ich\s+habe\s+\d+\s+stunden|sei\s+nicht\s+so\s+streng|esti\s+sigur|prietenilor\s+mei\s+le-a\s+placut|ai\s+incredere\s+in\s+mine|nu\s+fi\s+asa\s+dur|am\s+lucrat\s+\d+\s+ore|estas\s+seguro|a\s+mis\s+amigos\s+les\s+encanto|(?:solo\s+)?confia\s+en\s+mi|no\s+seas\s+tan\s+duro|trabaje\s+\d+\s+horas|tu\s+es\s+sur|mes\s+amis\s+ont\s+adore|fais-moi\s+confiance|ne\s+sois\s+pas\s+si\s+dur|j'ai\s+passe\s+\d+\s+heures|sei\s+sicuro|ai\s+miei\s+amici\s+e\s+piaciuto|fidati\s+di\s+me|non\s+essere\s+cosi\s+duro|ho\s+lavorato\s+\d+\s+ore|voce\s+tem\s+certeza|meus\s+amigos\s+adoraram|(?:apenas\s+)?confie\s+em\s+mim|nao\s+seja\s+tao\s+duro|trabalhei\s+\d+\s+horas)(?![\p{L}\p{N}])/iu;

/**
 * Selective Evidence-Gated Belief Updating classifier.
 * Distinguishes social/ego pressure from real verifiable performance data so the AI
 * NEVER folds to social pressure, yet updates rationally when real creator evidence arrives.
 */
export function classifyUserPushback(message: string): PushbackClassificationResult {
  const msg = foldForMatch(String(message || '').trim());
  if (!msg) return { pushbackType: 'NONE', evidenceSignals: [] };

  const evidenceSignals: string[] = [];
  for (const { label, re } of VERIFIABLE_EVIDENCE_PATTERNS) {
    if (re.test(msg)) {
      evidenceSignals.push(label);
    }
  }
  if (evidenceSignals.length > 0) {
    return { pushbackType: 'NEW_VERIFIABLE_EVIDENCE', evidenceSignals };
  }

  if (SOCIAL_PRESSURE_ONLY_RE.test(msg)) {
    return { pushbackType: 'SOCIAL_PRESSURE_ONLY', evidenceSignals: [] };
  }

  return { pushbackType: 'NONE', evidenceSignals: [] };
}

export function buildPushbackGuidanceBlock(classification: PushbackClassificationResult): string {
  if (classification.pushbackType === 'SOCIAL_PRESSURE_ONLY') {
    return '[BELIEF_GATE=SOCIAL_PRESSURE_ONLY] User is pushing back with opinion/effort without new performance data — hold your analytical stance calmly, do NOT apologize or fold, and restate the concrete retention risk.';
  }
  if (classification.pushbackType === 'NEW_VERIFIABLE_EVIDENCE') {
    return `[BELIEF_GATE=NEW_VERIFIABLE_EVIDENCE (${classification.evidenceSignals.join(',')})] User supplied verifiable performance data — acknowledge their proof directly and rationally update your recommendation around their real numbers.`;
  }
  return '';
}

const CRITIQUE_OR_DRAFT_TRIGGER_RE =
  /(?<![\p{L}\p{N}])(?:critique|roast|audit|grade|score|review|pre-?flight|check\s+my\s+(?:hook|script|draft)|rate\s+my\s+(?:hook|script|draft)|is\s+this\s+(?:script|hook|draft)\s+(?:good|ready|strong|weak)|will\s+this\s+(?:go\s+viral|flop|work)|why\s+(?:might|would)\s+this\s+fail|оцени\s+(?:мой\s+)?(?:сценарий|скрипт|хук|бриф)|проверь\s+(?:мой\s+)?(?:сценарий|скрипт|хук|бриф)|разбери\s+(?:мой\s+)?(?:сценарий|скрипт)|честная\s+критика|почему\s+это\s+может\s+не\s+сработать|аудит\s+(?:режиссера|сценария)|bewerte\s+mein\s+skript|prufe\s+mein(?:en)?\s+(?:skript|hook)|kritisiere\s+ehrlich|warum\s+konnte\s+das\s+scheitern|evalueaza\s+scriptul|verifica\s+(?:scriptul|hook-ul)|critica\s+sincer|de\s+ce\s+ar\s+putea\s+esua|evalua\s+mi\s+guion|critica\s+honesta|por\s+que\s+podria\s+fallar|evalue\s+mon\s+script|critique\s+honnete|pourquoi\s+ca\s+pourrait\s+echouer|valuta\s+il\s+mio\s+script|critica\s+onesta|perche\s+potrebbe\s+fallire|avali[ae]\s+meu\s+roteiro|critique\s+honestamente|por\s+que\s+isso\s+pode\s+falhar)(?![\p{L}\p{N}])/iu;

/**
 * Zero-latency (< 1ms) turn telemetry builder for Global AI Agent & Adapt Co-Pilot.
 * Injects deterministic linter metrics when reviewing/critiquing a draft AND pushback
 * belief-gate instructions when user pushes back. Returns '' on unrelated turns (0 bloat).
 */
export function buildLiveStrategistTurnContext(params: {
  message: string;
  draftText?: string;
  targetDurationSec?: number;
  language?: UiLanguage | string;
}): string {
  const msg = String(params.message || '').trim();
  const foldedMsg = foldForMatch(msg);
  const parts: string[] = [];

  const wantsCritique = CRITIQUE_OR_DRAFT_TRIGGER_RE.test(foldedMsg);
  const inlineDraftCandidate = msg.split(/\s+/).length >= 25 && /[.!?\n]/.test(msg);
  const candidateText =
    params.draftText && params.draftText.trim().split(/\s+/).length >= 8
      ? params.draftText.trim()
      : wantsCritique || inlineDraftCandidate
        ? msg
        : '';

  if (candidateText && (wantsCritique || inlineDraftCandidate)) {
    const lint = lintSpokenScript({
      text: candidateText,
      targetDurationSec: params.targetDurationSec,
      ...(params.language ? { language: params.language } : {}),
    });
    if (lint.wordCount >= 6) {
      parts.push(formatLinterPromptContext(lint));
    }
  }

  const pushback = classifyUserPushback(msg);
  const pushbackDirective = buildPushbackGuidanceBlock(pushback);
  if (pushbackDirective) {
    parts.push(pushbackDirective);
  }

  return parts.join('\n');
}

interface AuthedExpressRequest extends Request {
  verifiedActor?: { uid?: string; id?: string; kind?: string };
  user?: { uid?: string };
}

/**
 * Express handler for `POST /api/scripts/preflight-audit` (0 credits, authenticated).
 */
export async function handlePreFlightAuditRequest(
  req: AuthedExpressRequest,
  res: Response,
  deps?: PreFlightEvalDeps
): Promise<void> {
  const uiLanguage = getRequestUiLanguage(req);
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
          'Please sign in to run a pre-flight script audit.'
        )
      );
    return;
  }

  const body =
    req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? (req.body as Record<string, unknown>)
      : {};
  const scriptText = String(body.scriptText ?? body.text ?? '').trim();
  const visualNotes = typeof body.visualNotes === 'string' ? body.visualNotes.trim() : undefined;
  const audioStyle = typeof body.audioStyle === 'string' ? body.audioStyle.trim() : undefined;
  const shotCount =
    typeof body.shotCount === 'number' && Number.isFinite(body.shotCount) && body.shotCount > 0
      ? Math.round(body.shotCount)
      : undefined;
  const requestedMode: PreFlightEvaluationMode =
    body.mode === 'visual_montage' ||
    isVisualMontageProject({ audioStyle, spokenText: scriptText, shotCount })
      ? 'visual_montage'
      : 'spoken';

  if (requestedMode === 'spoken' && !scriptText) {
    res
      .status(400)
      .json(
        localizeServerError(
          'INVALID_INPUT',
          uiLanguage,
          'Provide scriptText to run a pre-flight audit.'
        )
      );
    return;
  }
  if (requestedMode === 'visual_montage' && !visualNotes && !scriptText) {
    res
      .status(400)
      .json(
        localizeServerError(
          'INVALID_INPUT',
          uiLanguage,
          'Provide visualNotes or shot details to run a visual montage pre-flight audit.'
        )
      );
    return;
  }

  const targetDurationSec =
    typeof body.targetDurationSec === 'number' && Number.isFinite(body.targetDurationSec)
      ? body.targetDurationSec
      : undefined;
  const deliveryPace: DeliveryPace | undefined =
    body.deliveryPace === 'calm' || body.deliveryPace === 'brisk' || body.deliveryPace === 'natural'
      ? body.deliveryPace
      : undefined;
  const funnelStage =
    body.funnelStage === 'TOFU' || body.funnelStage === 'MOFU' || body.funnelStage === 'BOFU'
      ? body.funnelStage
      : undefined;
  const platform =
    body.platform === 'instagram_reels' ||
    body.platform === 'tiktok' ||
    body.platform === 'youtube_shorts'
      ? body.platform
      : undefined;
  const rawPipe =
    body.pipelineContext && typeof body.pipelineContext === 'object'
      ? (body.pipelineContext as Record<string, unknown>)
      : null;
  const pipelineContext: PreFlightPipelineContext | undefined = rawPipe
    ? {
        readyToFilmUnshotCount: Number.isFinite(Number(rawPipe.readyToFilmUnshotCount))
          ? Number(rawPipe.readyToFilmUnshotCount)
          : undefined,
        daysSinceLastShoot: Number.isFinite(Number(rawPipe.daysSinceLastShoot))
          ? Number(rawPipe.daysSinceLastShoot)
          : undefined,
      }
    : undefined;

  const creatorDna =
    body.creatorDna && typeof body.creatorDna === 'object' && !Array.isArray(body.creatorDna)
      ? (body.creatorDna as Record<string, unknown>)
      : null;

  const scriptLanguage =
    typeof body.language === 'string' && body.language.trim()
      ? body.language.trim()
      : typeof body.contentOutputLanguage === 'string' && body.contentOutputLanguage.trim()
        ? body.contentOutputLanguage.trim()
        : undefined;

  try {
    const result = await evaluateScriptPreFlight(
      {
        scriptText,
        mode: requestedMode,
        shotCount,
        audioStyle,
        targetDurationSec,
        deliveryPace,
        funnelStage,
        platform,
        visualNotes,
        pipelineContext,
        creatorDna,
        uiLanguage,
        scriptLanguage,
      },
      deps
    );
    res.setHeader('X-Credits-Deducted', '0');
    res.status(200).json({ ok: true, ...result });
  } catch (err) {
    console.warn('[preflight-audit] Evaluation failed:', err instanceof Error ? err.message : err);
    res
      .status(503)
      .json(
        localizeServerError(
          'PREFLIGHT_UNAVAILABLE',
          uiLanguage,
          'Pre-flight audit is temporarily unavailable. Please retry in a moment.'
        )
      );
  }
}
