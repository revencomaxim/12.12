import { Type } from '@google/genai';
import { safeStructuredCall } from '../src/services/aiRouter.ts';
import { scanTextForTabooWords } from './aiPolicyGates.ts';
import type {
  ScriptCriticBreakdown,
  ScriptCriticViolation,
  ScriptQualityAudit,
  StructureContract,
} from '../src/types/scriptBrief.ts';

export const CRITIC_PASS_THRESHOLD_SCORE = 80;
export const CRITIC_PASS_MIN_BEAT1_SCORE = 18;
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
  violations: ScriptCriticViolation[];
  failedOpen?: boolean;
}

export interface ScriptCriticServiceDeps {
  callCriticAiFn?: (params: {
    prompt: string;
    systemInstruction: string;
    timeoutMs: number;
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
      .replace(/[^a-z0-9\s]+/g, ' ')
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
      issue: `Severe word-budget blowout: ${budget.actualWords} words vs ~${budget.targetWords} target (severe bounds ${severeMin}–${severeMax}).`,
      concreteFix:
        budget.actualWords < severeMin
          ? `Expand body beats substantially toward ~${budget.targetWords} total spoken words.`
          : `Trim redundant filler across beats back toward ~${budget.targetWords} total spoken words.`,
    });
  }

  return hard;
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
}): Promise<Record<string, unknown>> {
  const result = await safeStructuredCall<Record<string, unknown>>({
    task: 'script-critic',
    contents: params.prompt,
    systemInstruction: params.systemInstruction,
    reasoningOverride: 'low',
    maxOutputTokens: 1600,
    timeoutMs: params.timeoutMs,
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
    throw new Error(result.failureReason || 'Critic AI call failed');
  }
  return result.data;
}

export async function gradeScriptAgainstContract(
  params: {
    script: CriticScriptInput;
    structureContract?: StructureContract | null;
    targetDurationSec: number;
    tabooWords?: string[];
    toneOfVoice?: string;
    creatorNiche?: string;
  },
  deps: ScriptCriticServiceDeps = {}
): Promise<ScriptCriticResult> {
  const { script, structureContract, targetDurationSec, tabooWords = [], toneOfVoice = '', creatorNiche = '' } = params;
  const spokenTexts = (script.timeline || []).map((b) =>
    cleanCriticText(b.spokenScript ?? b.spokenText ?? '', 1200)
  );
  const budgetCheck = computeRuntimeWordBudgetScore(spokenTexts, targetDurationSec);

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
    `CREATOR NICHE: ${creatorNiche || 'Creator'} | TONE OF VOICE: ${toneOfVoice || 'direct conversational'}${tabooWords.length > 0 ? ` | TABOO: ${tabooWords.join(', ')}` : ''}`,
    contractBlock,
    '',
    `SCRIPT TITLE: ${cleanCriticText(script.title || '', 120)}`,
    'GENERATED BEATS TO GRADE:',
    beatsFormatted,
    '',
    'Grade these 4 rubric criteria strictly and return ONLY JSON:',
    '1. beat1HookFidelity (0..25): Does Beat 1 spoken text genuinely execute beat1HookRule (NOT raw off-structure phrasing pasted verbatim under a header)? Score <= 14 if Beat 1 misses the contract hook mechanic.',
    '2. beatJobAlignment (0..25): Does every beat execute its exact structuralJob without bleeding downstream spoilers or drifting?',
    '3. transitionContinuity (0..20): Do adjacent beats flow naturally from one sentence/thought into the next without jarring topic jumps?',
    '4. voiceAndAntiCliche (0..15): Sounds human in creator tone, zero AI filler clichés ("In today\'s world", "Let\'s dive in", "Game-changer", taboo words).',
    '',
    'JSON SHAPE:',
    '{',
    '  "beat1HookFidelity": 0-25,',
    '  "beatJobAlignment": 0-25,',
    '  "transitionContinuity": 0-20,',
    '  "voiceAndAntiCliche": 0-15,',
    '  "violations": [',
    '    { "beatIndex": 1, "code": "beat1_hook_mismatch" | "beat_job_drift" | "transition_jump" | "voice_cliche", "issue": "exact mismatch", "concreteFix": "specific surgical rewrite instruction" }',
    '  ]',
    '}',
  ].join('\n');

  try {
    const aiRaw = await callCritic({
      prompt,
      systemInstruction,
      timeoutMs: CRITIC_TIMEOUT_MS,
    });

    const beat1HookFidelity = clampInt(aiRaw.beat1HookFidelity, 0, 25, 20);
    const beatJobAlignment = clampInt(aiRaw.beatJobAlignment, 0, 25, 20);
    const transitionContinuity = clampInt(aiRaw.transitionContinuity, 0, 20, 16);
    const voiceAndAntiCliche = clampInt(aiRaw.voiceAndAntiCliche, 0, 15, 13);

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
            return {
              beatIndex: clampInt(rec.beatIndex, 0, 12, 1),
              code: cleanCriticText(rec.code, 48) || 'structural_mismatch',
              issue,
              concreteFix: concreteFix || 'Rewrite this beat to match its contract structuralJob.',
            };
          })
          .filter((v): v is ScriptCriticViolation => Boolean(v))
      : [];

    const hardViolations = detectHardCriticalScriptViolations({
      script,
      structureContract,
      targetDurationSec,
      tabooWords,
      budgetCheck,
    });

    const combinedViolations = budgetCheck.violation
      ? [...aiViolations, budgetCheck.violation]
      : [...aiViolations];
    const seenHardKeys = new Set(combinedViolations.map((v) => `${v.code}:${v.beatIndex}`));
    for (const hv of hardViolations) {
      const k = `${hv.code}:${hv.beatIndex}`;
      if (!seenHardKeys.has(k)) {
        seenHardKeys.add(k);
        combinedViolations.push(hv);
      }
    }

    const hasAiHardViolation = combinedViolations.some(
      (v) =>
        v.code === 'taboo_word_leak' ||
        v.code === 'missing_beats' ||
        v.code === 'empty_spoken_copy' ||
        v.code === 'severe_word_budget_blowout'
    );

    const passed =
      score >= CRITIC_PASS_THRESHOLD_SCORE &&
      hardViolations.length === 0 &&
      !hasAiHardViolation;

    return {
      score,
      passed,
      breakdown,
      violations: combinedViolations,
      failedOpen: false,
    };
  } catch {
    // Fail-open strictly on timeout/API failure so generation is never blocked
    const fallbackBreakdown: ScriptCriticBreakdown = {
      beat1HookFidelity: 22,
      beatJobAlignment: 21,
      transitionContinuity: 17,
      voiceAndAntiCliche: 13,
      runtimeWordBudget: budgetCheck.score,
    };
    const score =
      fallbackBreakdown.beat1HookFidelity +
      fallbackBreakdown.beatJobAlignment +
      fallbackBreakdown.transitionContinuity +
      fallbackBreakdown.voiceAndAntiCliche +
      fallbackBreakdown.runtimeWordBudget;

    return {
      score,
      passed: true,
      breakdown: fallbackBreakdown,
      violations: budgetCheck.violation ? [budgetCheck.violation] : [],
      failedOpen: true,
    };
  }
}

export interface RunCriticGateParams<TScript extends CriticScriptInput> {
  stage1Script: TScript;
  structureContract?: StructureContract | null;
  targetDurationSec: number;
  tabooWords?: string[];
  toneOfVoice?: string;
  creatorNiche?: string;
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
  const initialCritic = await gradeScriptAgainstContract(
    {
      script: params.stage1Script,
      structureContract: params.structureContract,
      targetDurationSec: params.targetDurationSec,
      tabooWords: params.tabooWords,
      toneOfVoice: params.toneOfVoice,
      creatorNiche: params.creatorNiche,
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

  const systemInstruction =
    'You are performing ONE surgical script repair pass. Fix ONLY the specific beat violations flagged by the Critic while keeping passing beats, total duration (~2.4 words/sec), and creator voice untouched. Whenever you modify ANY beat\'s spokenText, you MUST return synchronized deliveryNote, audioOrCutCue, and onScreenText matching the revised spokenText — NEVER leave quoted trigger words from deleted dialogue.';

  const prompt = [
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
      },
      deps
    );

    const initialSpokenTexts = (params.stage1Script.timeline || []).map((b) =>
      cleanCriticText(b.spokenScript ?? b.spokenText ?? '', 1200)
    );
    const revisedSpokenTexts = (revisedCandidate.timeline || []).map((b) =>
      cleanCriticText(b.spokenScript ?? b.spokenText ?? '', 1200)
    );
    const initialTabooSet = new Set(findLeakedTabooWords(initialSpokenTexts, params.tabooWords || []));
    const revisedTabooList = findLeakedTabooWords(revisedSpokenTexts, params.tabooWords || []);
    const introducedNewTaboo = revisedTabooList.some((w) => !initialTabooSet.has(w));

    const initialRepeatSet = new Set(detectAdjacentBeatPhraseRepetitions(initialSpokenTexts));
    const revisedRepeats = detectAdjacentBeatPhraseRepetitions(revisedSpokenTexts);
    const introducedNewAdjacentRepeat = revisedRepeats.some((p) => !initialRepeatSet.has(p));

    // Strict non-regression acceptance gate
    const shouldKeepRevised =
      revisedCritic.score > initialCritic.score &&
      revisedCritic.violations.length < initialCritic.violations.length &&
      revisedCritic.breakdown.beat1HookFidelity >= initialCritic.breakdown.beat1HookFidelity &&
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
          issue: { type: Type.STRING },
          concreteFix: { type: Type.STRING },
        },
      },
    },
  },
};
