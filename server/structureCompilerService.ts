import crypto from 'node:crypto';
import type {
  BriefReferenceBlueprint,
  BriefReferenceReelInput,
  StructureBeatPlanItem,
  StructureContract,
  StructureContractSourceType,
} from '../src/types/scriptBrief.ts';
import {
  extractStructuredBreakdownBeats,
  formatBreakdownBeatLine,
  formatClockSec,
  isValidCachedReelAiBreakdown,
  normalizeReelAiBreakdown,
  type ReelAiBreakdown,
  type ReelAiBreakdownBeat,
} from '../src/types/reelsFeed.ts';
import { getProvenScriptBlueprintById } from '../src/data/provenScriptBlueprints.ts';
import {
  buildFallbackStructureContractFromSource,
  compileProvenBlueprintContract,
  normalizeStructureContract,
} from '../src/utils/provenStructureContract.ts';
import { buildBrainContext, type CreatorBrainContext } from './creatorBrain.ts';
import { FAST_STRUCTURED_LITE_MODEL, safeStructuredCall } from '../src/services/aiRouter.ts';
import { buildAiLanguageDirective } from './requestLanguage.ts';
import { normalizeUiLanguage, type UiLanguage } from '../src/i18n/supportedLanguages.ts';

const STRUCTURE_CACHE_MAX = 200;
const STRUCTURE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
export const STRUCTURE_COMPILE_TIMEOUT_MS = 20_000;

interface CachedStructureEntry {
  contract: StructureContract;
  createdAt: number;
}

const structureContractCache = new Map<string, CachedStructureEntry>();

function cleanCompilerText(raw: unknown, maxLen = 1200): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function getCachedStructure(key: string): StructureContract | null {
  const hit = structureContractCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.createdAt > STRUCTURE_CACHE_TTL_MS) {
    structureContractCache.delete(key);
    return null;
  }
  structureContractCache.delete(key);
  structureContractCache.set(key, hit);
  return hit.contract;
}

function setCachedStructure(key: string, contract: StructureContract): void {
  if (!key) return;
  if (structureContractCache.has(key)) {
    structureContractCache.delete(key);
  }
  structureContractCache.set(key, { contract, createdAt: Date.now() });
  while (structureContractCache.size > STRUCTURE_CACHE_MAX) {
    const oldest = structureContractCache.keys().next().value;
    if (!oldest) break;
    structureContractCache.delete(oldest);
  }
}

export function clearStructureContractCacheForTests(): void {
  structureContractCache.clear();
}

export interface CompileStructureContractInput {
  userId?: string;
  profileId?: string;
  sourceType: StructureContractSourceType;
  blueprintId?: string;
  referenceReel?: BriefReferenceReelInput | null;
  referenceBlueprint?: BriefReferenceBlueprint | null;
  customStructureText?: string;
  creatorDna?: Record<string, unknown> | null;
  targetDurationSec?: number;
  uiLanguage?: UiLanguage | string;
}

export interface CompileStructureContractDeps {
  buildBrainContextFn?: (params: {
    userId: string;
    profileId: string;
    creatorDna?: Record<string, unknown> | null;
  }) => Promise<CreatorBrainContext>;
  callStructuredAiFn?: (params: {
    prompt: string;
    systemInstruction: string;
    timeoutMs: number;
  }) => Promise<Record<string, unknown>>;
}

export interface CompileStructureContractResult {
  structureContract: StructureContract;
  cached: boolean;
  usedFallback: boolean;
  latencyMs: number;
}

function computeCompileSourceKey(input: CompileStructureContractInput): string {
  const uiLang = normalizeUiLanguage(input.uiLanguage);
  if (input.sourceType === 'blueprint') {
    return `bp:${cleanCompilerText(input.blueprintId || '', 80)}:${uiLang}`;
  }
  if (input.sourceType === 'vault_reel') {
    const reel = input.referenceReel;
    const bpHash = input.referenceBlueprint
      ? crypto
          .createHash('sha1')
          .update(
            JSON.stringify({
              hookMechanic: input.referenceBlueprint.hookMechanic,
              beatSkeleton: (input.referenceBlueprint.beatSkeleton || []).map((b) => b.label),
            })
          )
          .digest('hex')
          .slice(0, 10)
      : 'nobp';
    const reelKey = cleanCompilerText(
      reel?.shortcode || reel?.id || reel?.url || reel?.title || reel?.caption || '',
      140
    );
    const normBd = isValidCachedReelAiBreakdown(reel?.aiBreakdown);
    const bdVer = normBd?.analysisVersion ? `v${normBd.analysisVersion}` : 'v0';
    const hasDeep = reel?.deepAnalysis ? 'da1' : 'da0';
    const durTag =
      typeof input.targetDurationSec === 'number' && input.targetDurationSec > 0
        ? `d${Math.round(input.targetDurationSec)}`
        : 'd0';
    return `vault:${reelKey}:${bpHash}:${hasDeep}:${bdVer}:${durTag}:${uiLang}`;
  }
  const digest = crypto
    .createHash('sha1')
    .update(String(input.customStructureText || '').trim().slice(0, 6000))
    .digest('hex')
    .slice(0, 16);
  const durTag =
    typeof input.targetDurationSec === 'number' && input.targetDurationSec > 0
      ? `:d${Math.round(input.targetDurationSec)}`
      : '';
  return `custom:${digest}${durTag}:${uiLang}`;
}

async function defaultCallCompilerAi(params: {
  prompt: string;
  systemInstruction: string;
  timeoutMs: number;
}): Promise<Record<string, unknown>> {
  const result = await safeStructuredCall<Record<string, unknown>>({
    task: 'structure-compile',
    modelOverride: FAST_STRUCTURED_LITE_MODEL,
    contents: params.prompt,
    systemInstruction: params.systemInstruction,
    reasoningOverride: 'low',
    maxOutputTokens: 2400,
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
    throw new Error(result.failureReason || 'Structure compile AI call failed');
  }
  return result.data;
}

/**
 * Strips verbatim quoted source transcript snippets and `@handles` so structural
 * compiler fields carry purely abstract, reusable mechanics without topic contamination.
 */
export function stripQuotedSourcePhrases(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\(\s*["“''][^"”'']{3,}["”'']\s*\)/g, '')
    .replace(/["“][^"”]{4,}["”]/g, '')
    .replace(/(?:^|\s)'[^']{8,}'(?=\s|[.,;:!?]|$)/g, ' ')
    .replace(/@[a-zA-Z0-9._]{2,}/g, 'the creator')
    .replace(/\s+([.,;:!?])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Generates an abstract functional transition bridge between adjacent beats
 * (NEVER copies `b.hookOrTransitionCue` verbatim, preventing source transcript bleed).
 */
export function buildAbstractBeatTransition(
  currentBeat: Pick<ReelAiBreakdownBeat, 'label' | 'purpose'>,
  nextBeat: Pick<ReelAiBreakdownBeat, 'label' | 'purpose'> | undefined,
  isLast: boolean
): string {
  const curLabel = cleanCompilerText(stripQuotedSourcePhrases(currentBeat.label), 56) || 'this beat';
  if (isLast || !nextBeat) {
    return `Close "${curLabel}" cleanly on peak resolution or loop momentum back to Beat 1.`;
  }
  const nextLabel = cleanCompilerText(stripQuotedSourcePhrases(nextBeat.label), 56) || 'the next beat';
  const nextPurpose = cleanCompilerText(stripQuotedSourcePhrases(nextBeat.purpose), 110);
  if (nextPurpose) {
    return `Bridge directly from "${curLabel}" into "${nextLabel}" so viewers immediately see ${nextPurpose.charAt(0).toLowerCase()}${nextPurpose.slice(1).replace(/\.$/, '')}.`;
  }
  return `Bridge cleanly from "${curLabel}" directly into "${nextLabel}" with zero filler.`;
}

/**
 * Maps a v2/v3 analyzed breakdown + beat sequence to a real canonical `structureArchetype`
 * slug compatible with `server/scriptPlaybookService.ts` (never hardcoded `'vault_adaptation'`).
 */
export function inferCanonicalStructureArchetype(
  breakdown: ReelAiBreakdown | null | undefined,
  beats: ReelAiBreakdownBeat[] = []
): string {
  const detectedFormat = String(breakdown?.detectedFormat || '').toLowerCase();
  const combined = [
    breakdown?.storyStructure || '',
    breakdown?.hookMechanics || '',
    breakdown?.openLoopMechanic || '',
    breakdown?.reusableTakeaway || '',
    ...beats.map((b) => `${b.label} ${b.purpose}`),
  ]
    .join(' ')
    .toLowerCase();

  if (
    detectedFormat === 'cinematic_broll' ||
    detectedFormat === 'text_overlay_loop' ||
    /(?<![\p{L}\p{N}])(?:cinematic|b-roll\s+montage|visual\s+montage|aesthetic\s+sequence|silent\s+visual|kinematisch|montaj\s+vizual|montaje\s+visual|montage\s+visuel|montaggio\s+visivo|montagem\s+visual|кинематографич\p{L}*|визуальн\p{L}*\s+монтаж|без\s+слов)(?![\p{L}\p{N}])/iu.test(
      combined
    )
  ) {
    return 'cinematic_visual_montage';
  }
  if (
    /(?<![\p{L}\p{N}])(?:\d+\s*[- ]?(?:step|schritt|pas|paso|étape|passo|шаг)|countdown|numbered|listicle|\d+\s+(?:ways|rules|signs|things|wege|regeln|tipps|pași|reguli|greșeli|formas|reglas|errores|consejos|façons|règles|erreurs|modi|regole|errori|maneiras|regras|dicas|способ\p{L}*|правил\p{L}*|ошиб\p{L}*|совет\p{L}*|причин\p{L}*)|escalating\s+list)(?![\p{L}\p{N}])/iu.test(
      combined
    )
  ) {
    return 'numbered_steps_loop';
  }
  if (
    /(?<![\p{L}\p{N}])(?:paradox|manifesto|counterintuitive\s+truth|philosophy|belief\s+shift|identity\s+reframe|manifest|paradoxon|paradoja|paradoxe|paradosso|парадокс|манифест|философ\p{L}*)(?![\p{L}\p{N}])/iu.test(
      combined
    )
  ) {
    return 'paradox_manifesto';
  }
  if (
    /(?<![\p{L}\p{N}])(?:experiment|tested|i\s+tried|challenge|verdict|\d+\s+(?:days?|tage|zile|días|jours|giorni|dias|дн\p{L}*)|getestet|am\s+testat|probé|j'ai\s+testé|ho\s+testato|testei|эксперимент|челлендж|я\s+протестировал\p{L}*|испытани\p{L}*)(?![\p{L}\p{N}])/iu.test(
      combined
    )
  ) {
    return 'experiment_verdict';
  }
  if (
    /(?<![\p{L}\p{N}])(?:mistake|stop\s+doing|costing\s+you|killing\s+your|wrong\s+way|myth|lie|reframe|fehler|hör\s+auf|mythos|greșeală|nu\s+mai\s+face|mit|error|deja\s+de|mito|erreur|arrête\s+de|mythe|errore|smetti\s+di|erro|pare\s+de|ошибк\p{L}*|перестань\s+делать|миф|ложь)(?![\p{L}\p{N}])/iu.test(
      combined
    )
  ) {
    return 'mistake_reframe';
  }
  if (
    /(?<![\p{L}\p{N}])(?:contrarian|unpopular|nobody\s+tells\s+you|tutorial|how\s+to|step\s+by\s+step|walkthrough|framework|playbook|method|anleitung|schritt\s+für\s+schritt|ghid|pas\s+cu\s+pas|paso\s+a\s+paso|cómo|tutoriel|étape\s+par\s+étape|guida|passo\s+dopo\s+passo|passo\s+a\s+passo|как\s+сделать|пошагов\p{L}*|туториал|фреймворк|метод|непопулярн\p{L}*\s+мнение)(?![\p{L}\p{N}])/iu.test(
      combined
    )
  ) {
    return 'contrarian_tutorial';
  }
  if (
    /(?<![\p{L}\p{N}])(?:case\s+study|breakdown|teardown|deconstruct|analyzed|fallstudie|analyse|studiu\s+de\s+caz|analiză|caso\s+de\s+estudio|desglose|étude\s+de\s+cas|caso\s+studio|estudo\s+de\s+caso|разбор\s+кейс\p{L}*|кейс|деконструкц\p{L}*)(?![\p{L}\p{N}])/iu.test(
      combined
    )
  ) {
    return 'case_study_breakdown';
  }
  if (
    /(?<![\p{L}\p{N}])(?:vs\.?|versus|compare|comparison|before\s+and\s+after|before\/after|vergleich|vorher[\s-]?nachher|comparație|înainte\s+și\s+după|comparación|antes\s+y\s+después|comparaison|avant[\s/-]?après|confronto|prima\s+e\s+dopo|comparação|antes\s+e\s+depois|сравнени\p{L}*|против|до\s+и\s+после)(?![\p{L}\p{N}])/iu.test(
      combined
    )
  ) {
    return 'comparison_versus';
  }
  if (
    /(?<![\p{L}\p{N}])(?:story|confession|lesson|journey|turning\s+point|personal|behind\s+the\s+scenes|geschichte|geständnis|poveste|confesiune|historia|confesión|histoire|storia|história|истори\p{L}*|признани\p{L}*|урок|закулисье)(?![\p{L}\p{N}])/iu.test(
      combined
    )
  ) {
    return 'story_lesson';
  }
  return 'contrarian_tutorial';
}

/**
 * Scales a beatPlan's `timeRange` labels proportionally to `effectiveDurationSec`,
 * formatting clocks cleanly via `formatClockSec` (e.g. `0:00–1:19`, never `0:79` or 25s for 79s).
 */
export function scaleBeatPlanToDuration(
  beatPlan: StructureBeatPlanItem[],
  effectiveDurationSec: number
): StructureBeatPlanItem[] {
  if (!Array.isArray(beatPlan) || beatPlan.length === 0) return beatPlan;
  const totalSec = Math.max(15, Math.min(180, Math.round(effectiveDurationSec)));
  const shares = beatPlan.map((b) =>
    typeof b.targetWordShare === 'number' && Number.isFinite(b.targetWordShare) && b.targetWordShare > 0
      ? b.targetWordShare
      : 1 / beatPlan.length
  );
  const shareSum = shares.reduce((acc, s) => acc + s, 0) || 1;
  const normShares = shares.map((s) => s / shareSum);

  const durations = normShares.map((s) => Math.max(2, Math.round(s * totalSec)));
  // Adjust the largest beat (or final beat) so sum === totalSec exactly
  let diff = totalSec - durations.reduce((acc, d) => acc + d, 0);
  if (diff !== 0) {
    let targetIdx = durations.length - 1;
    let maxDur = -1;
    for (let i = 0; i < durations.length; i++) {
      if (durations[i] > maxDur) {
        maxDur = durations[i];
        targetIdx = i;
      }
    }
    durations[targetIdx] = Math.max(2, durations[targetIdx] + diff);
    diff = totalSec - durations.reduce((acc, d) => acc + d, 0);
    if (diff !== 0) {
      durations[durations.length - 1] = Math.max(1, durations[durations.length - 1] + diff);
    }
  }

  let cursor = 0;
  return beatPlan.map((beat, idx) => {
    const startSec = cursor;
    const endSec = idx === beatPlan.length - 1 ? totalSec : Math.min(totalSec, cursor + durations[idx]);
    cursor = endSec;
    return {
      ...beat,
      timeRange: `${formatClockSec(startSec)}–${formatClockSec(endSec)}`,
    };
  });
}

/**
 * Deterministic <5ms contract compiler for Vault reels that already carry
 * an `analysisVersion >= 2` DNA-agnostic breakdown with structured timestamped beats.
 */
function compileContractFromV2Breakdown(
  reel: BriefReferenceReelInput,
  breakdown: ReelAiBreakdown,
  beats: ReelAiBreakdownBeat[],
  fallback: StructureContract,
  targetDurationSec?: number
): StructureContract {
  const sliced = beats.slice(0, 6);
  const rawMaxEnd = sliced.reduce((mx, b) => Math.max(mx, Math.round(b.endSec || 0)), 0);
  const resolvedTotalSec =
    typeof targetDurationSec === 'number' && Number.isFinite(targetDurationSec) && targetDurationSec >= 15
      ? Math.round(targetDurationSec)
      : typeof breakdown.estimatedDurationSec === 'number' && breakdown.estimatedDurationSec >= 15
        ? Math.round(breakdown.estimatedDurationSec)
        : typeof reel.durationSec === 'number' && reel.durationSec >= 15
          ? Math.round(reel.durationSec)
          : Math.max(15, rawMaxEnd || 35);

  const weightTotals =
    sliced.reduce((acc, b) => {
      const w =
        b.wordCountEst && b.wordCountEst > 0 ? b.wordCountEst : Math.max(2, b.endSec - b.startSec);
      return acc + w;
    }, 0) || 1;

  const rawBeatPlan: StructureBeatPlanItem[] = sliced.map((b, idx) => {
    const nextBeat = sliced[idx + 1];
    const weight =
      b.wordCountEst && b.wordCountEst > 0 ? b.wordCountEst : Math.max(2, b.endSec - b.startSec);
    const label = cleanCompilerText(stripQuotedSourcePhrases(b.label), 72) || `Beat ${idx + 1}`;
    const cleanPurpose =
      cleanCompilerText(stripQuotedSourcePhrases(b.purpose), 240) ||
      `Execute the structural job of "${label}".`;
    return {
      index: idx + 1,
      label,
      timeRange: `${formatClockSec(Math.max(0, Math.round(b.startSec)))}–${formatClockSec(Math.max(Math.round(b.startSec) + 1, Math.round(b.endSec)))}`,
      structuralJob: cleanPurpose,
      transitionToNext: buildAbstractBeatTransition(b, nextBeat, idx === sliced.length - 1),
      targetWordShare: weight / weightTotals,
      forbiddenDrift:
        idx === 0 && nextBeat
          ? `Do not absorb Beat 2's "${cleanCompilerText(stripQuotedSourcePhrases(nextBeat.label), 48)}" job or add intro greetings.`
          : `Do not repeat Beat ${idx}'s job or wander off "${label}".`,
    };
  });

  // Always scale beatPlan timestamps proportionally to resolvedTotalSec when raw beats don't match it
  const beatPlan =
    rawMaxEnd <= 0 || Math.abs(rawMaxEnd - resolvedTotalSec) > 2
      ? scaleBeatPlanToDuration(rawBeatPlan, resolvedTotalSec)
      : rawBeatPlan;

  const beat1 = beatPlan[0];
  const beat2 = beatPlan[1];
  const midIndices =
    beatPlan.length >= 3
      ? Array.from({ length: beatPlan.length - 2 }, (_, i) => i + 2)
      : [Math.min(beatPlan.length, 2)];
  const lastIndex = beatPlan.length;

  const abstractHookMechanic =
    cleanCompilerText(stripQuotedSourcePhrases(breakdown.hookMechanics), 220) ||
    `Execute the opening "${beat1.label}" hook`;
  const structureName = reel.creatorHandle
    ? `Adapted @${reel.creatorHandle.replace(/^@+/, '')} Pattern`
    : cleanCompilerText(reel.title, 80) || fallback.structureName;
  const canonicalArchetype = inferCanonicalStructureArchetype(breakdown, sliced);

  const draft: StructureContract = {
    contractId: fallback.contractId,
    sourceType: 'vault_reel',
    structureName,
    structureArchetype: canonicalArchetype,
    premiseRule:
      cleanCompilerText(stripQuotedSourcePhrases(breakdown.reusableTakeaway), 260) ||
      cleanCompilerText(stripQuotedSourcePhrases(breakdown.storyStructure), 260) ||
      fallback.premiseRule,
    premisePromptQuestion: fallback.premisePromptQuestion,
    premisePlaceholder: fallback.premisePlaceholder,
    beat1HookRule: beat2
      ? `Deliver Beat 1 using this hook mechanic: ${abstractHookMechanic}. Stop before entering Beat 2's job (${beat2.label}).`
      : `Deliver Beat 1 using this hook mechanic: ${abstractHookMechanic}.`,
    requiredSlots: [
      {
        slotId: 'adapted_hook_opening',
        label: `Opening Hook (${beat1.label})`,
        question: `What opening claim, friction, or callout powers Beat 1 ("${beat1.label}") for your topic?`,
        placeholder: 'e.g., State your sharpest contrarian claim or problem callout in one punchy line.',
        powersBeats: [1],
        isHookSlot: true,
        required: true,
        structuralRule: beat2
          ? `Covers ONLY Beat 1 ("${beat1.label}") — never bundle Beat 2 ("${beat2.label}") into Beat 1.`
          : `Fulfills Beat 1 ("${beat1.label}") opening hook intent.`,
      },
      {
        slotId: 'core_body_substance',
        label: 'Core Evidence & Progression',
        question: `What real example, step, or turning shift powers ${midIndices.length > 1 ? `Beats ${midIndices[0]}–${midIndices[midIndices.length - 1]}` : `Beat ${midIndices[0]}`}?`,
        placeholder: 'e.g., Share the concrete example, process, or contrast that earns trust in the body.',
        powersBeats: midIndices,
        isHookSlot: false,
        required: true,
        structuralRule: 'Supplies concrete niche specifics for middle beats without repeating Beat 1.',
      },
      {
        slotId: 'closing_payoff_cta',
        label: `Payoff & Close (${beatPlan[lastIndex - 1].label})`,
        question: 'What final verdict, takeaway, or low-friction CTA seals the ending?',
        placeholder: 'e.g., Your 1-sentence takeaway or natural comment/save prompt.',
        powersBeats: [lastIndex],
        isHookSlot: false,
        required: false,
        structuralRule: `Delivers distinct closing resolution for Beat ${lastIndex}.`,
      },
    ],
    beatPlan,
  };

  return normalizeStructureContract(draft, fallback);
}

function buildVaultEvidenceBlock(
  reel?: BriefReferenceReelInput | null,
  refBp?: BriefReferenceBlueprint | null
): string {
  const lines: string[] = [];
  if (reel?.creatorHandle) lines.push(`Reference Creator: @${cleanCompilerText(reel.creatorHandle, 60)}`);
  if (reel?.title) lines.push(`Reference Title: ${cleanCompilerText(reel.title, 200)}`);
  if (reel?.durationSec) lines.push(`Duration: ${Math.round(reel.durationSec)}s`);
  if (reel?.transcript) lines.push(`Transcript: ${cleanCompilerText(reel.transcript, 2400)}`);
  else if (reel?.caption) lines.push(`Caption: ${cleanCompilerText(reel.caption, 1200)}`);

  const normBd = normalizeReelAiBreakdown(reel?.aiBreakdown);
  if (normBd && normBd.pacingAndRetentionBeats.length > 0) {
    lines.push(
      `Breakdown Beats:\n${normBd.pacingAndRetentionBeats
        .slice(0, 6)
        .map((b, idx) => `  ${idx + 1}. ${cleanCompilerText(formatBreakdownBeatLine(b, idx), 220)}`)
        .join('\n')}`
    );
  }
  if (normBd?.reusableTakeaway) {
    lines.push(`Universal Formula: ${cleanCompilerText(normBd.reusableTakeaway, 240)}`);
  }

  if (reel?.dnaAdaptPrep) {
    const prep = reel.dnaAdaptPrep;
    if (prep.whyItFitsYourDna) lines.push(`DNA Fit Note: ${cleanCompilerText(prep.whyItFitsYourDna, 220)}`);
    const briefRec = prep.recommendedBrief;
    if (briefRec) {
      if (briefRec.blueprintSummary) lines.push(`Blueprint Summary: ${cleanCompilerText(briefRec.blueprintSummary, 240)}`);
      if (briefRec.deliveryFormat) lines.push(`DNA Pacing Format: ${cleanCompilerText(briefRec.deliveryFormat, 120)}`);
      if (Array.isArray(briefRec.beatQuestions) && briefRec.beatQuestions.length > 0) {
        lines.push(`Adapt Beat Prompts: ${briefRec.beatQuestions.slice(0, 5).map((q) => q.targetBeatLabel || q.label).join(' -> ')}`);
      }
    }
  }
  if (reel?.deepAnalysis?.beats && Array.isArray(reel.deepAnalysis.beats)) {
    lines.push(
      `Deep Analysis Beats:\n${reel.deepAnalysis.beats
        .slice(0, 6)
        .map(
          (b, idx) =>
            `  ${idx + 1}. [${b.startSec}–${b.endSec}s] ${b.label || ''}: ${cleanCompilerText(b.retentionRole || b.summary || '', 180)}`
        )
        .join('\n')}`
    );
  }
  if (refBp) {
    lines.push(`Hook Mechanic: ${cleanCompilerText(refBp.hookMechanic, 180)}`);
    lines.push(`Why It Worked: ${cleanCompilerText(refBp.whyItWorked, 280)}`);
    if (Array.isArray(refBp.beatSkeleton) && refBp.beatSkeleton.length > 0) {
      lines.push(
        `Reference Beat Skeleton:\n${refBp.beatSkeleton
          .slice(0, 6)
          .map((b) => `  Beat ${b.index} (${b.label}, share=${Math.round((b.wordRatio || b.durationRatio) * 100)}%): ${b.purpose}`)
          .join('\n')}`
      );
    }
  }
  return lines.join('\n') || 'Short-form viral reel structure.';
}

export async function compileStructureContract(
  input: CompileStructureContractInput,
  deps: CompileStructureContractDeps = {}
): Promise<CompileStructureContractResult> {
  const startedAt = Date.now();

  // Fast synchronous deterministic path for all 10 Proven Blueprints (0ms)
  if (input.sourceType === 'blueprint') {
    const bp = getProvenScriptBlueprintById(input.blueprintId);
    if (!bp) {
      throw new Error('Unknown blueprintId for structure compilation.');
    }
    const contract = compileProvenBlueprintContract(bp);
    return {
      structureContract: contract,
      cached: false,
      usedFallback: false,
      latencyMs: Date.now() - startedAt,
    };
  }

  const cacheKey = computeCompileSourceKey(input);
  const cachedHit = getCachedStructure(cacheKey);
  if (cachedHit) {
    return {
      structureContract: cachedHit,
      cached: true,
      usedFallback: false,
      latencyMs: Date.now() - startedAt,
    };
  }

  const rawFallback = buildFallbackStructureContractFromSource({
    sourceType: input.sourceType,
    referenceReel: input.referenceReel,
    referenceBlueprint: input.referenceBlueprint,
    customStructureText: input.customStructureText,
  });
  const effectiveDurationSec =
    typeof input.targetDurationSec === 'number' &&
    Number.isFinite(input.targetDurationSec) &&
    input.targetDurationSec >= 15
      ? Math.round(input.targetDurationSec)
      : typeof input.referenceReel?.durationSec === 'number' &&
          Number.isFinite(input.referenceReel.durationSec) &&
          input.referenceReel.durationSec >= 15
        ? Math.round(input.referenceReel.durationSec)
        : undefined;
  const fallback: StructureContract = {
    ...rawFallback,
    structureArchetype:
      rawFallback.structureArchetype === 'vault_adaptation'
        ? inferCanonicalStructureArchetype(
            isValidCachedReelAiBreakdown(input.referenceReel?.aiBreakdown),
            []
          )
        : rawFallback.structureArchetype,
    ...(effectiveDurationSec
      ? { beatPlan: scaleBeatPlanToDuration(rawFallback.beatPlan, effectiveDurationSec) }
      : {}),
  };

  // Deterministic <5ms fast path when reference reel already has valid v2/v3 DNA-agnostic structured beats
  if (input.sourceType === 'vault_reel' && input.referenceReel?.aiBreakdown) {
    const normBd = isValidCachedReelAiBreakdown(input.referenceReel.aiBreakdown);
    const structuredBeats = extractStructuredBreakdownBeats(normBd);
    if (normBd && structuredBeats.length >= 2) {
      const fastCompiled = compileContractFromV2Breakdown(
        input.referenceReel,
        normBd,
        structuredBeats,
        fallback,
        effectiveDurationSec
      );
      setCachedStructure(cacheKey, fastCompiled);
      return {
        structureContract: fastCompiled,
        cached: false,
        usedFallback: false,
        latencyMs: Date.now() - startedAt,
      };
    }
  }

  // If custom structure text is very short and lacks AI override, deterministic compile is instant
  if (
    input.sourceType === 'custom_reference' &&
    cleanCompilerText(input.customStructureText || '', 6000).length < 18
  ) {
    return {
      structureContract: fallback,
      cached: false,
      usedFallback: true,
      latencyMs: Date.now() - startedAt,
    };
  }

  let nicheHint = 'Creator Content';
  try {
    if (input.userId && input.profileId && deps.buildBrainContextFn) {
      const ctx = await deps.buildBrainContextFn({
        userId: input.userId,
        profileId: input.profileId,
        creatorDna: input.creatorDna,
      });
      nicheHint = ctx.dna.primaryNiche || nicheHint;
    } else if (input.creatorDna && typeof input.creatorDna.primaryNiche === 'string') {
      nicheHint = input.creatorDna.primaryNiche.trim() || nicheHint;
    } else if (input.userId && input.profileId) {
      const ctx = await buildBrainContext({
        userId: input.userId,
        profileId: input.profileId,
        taskType: 'script_studio',
        creatorDna: input.creatorDna,
      });
      nicheHint = ctx.dna.primaryNiche || nicheHint;
    }
  } catch {
    // Non-fatal niche hint extraction
  }

  const callAi = deps.callStructuredAiFn || defaultCallCompilerAi;
  const evidenceBlock =
    input.sourceType === 'vault_reel'
      ? buildVaultEvidenceBlock(input.referenceReel, input.referenceBlueprint)
      : `PASTED CUSTOM SCRIPT OR OUTLINE:\n${cleanCompilerText(input.customStructureText || '', 4500)}`;

  const langDirective = buildAiLanguageDirective({
    uiLanguage: input.uiLanguage || 'en',
    scope: 'all_fields',
  });
  const systemInstruction = `You are a Principal Short-Form Narrative Architect. Compile ANY reference reel or custom script outline into a strict, non-redundant StructureContract JSON object. Never duplicate questions across slots. Never reference the original creator handle in placeholders.\n${langDirective}`;

  const prompt = [
    `CREATOR NICHE CONTEXT: ${nicheHint}`,
    `SOURCE TYPE: ${input.sourceType}`,
    '',
    evidenceBlock,
    '',
    'Compile a STRICT StructureContract JSON object with these exact keys:',
    '{',
    '  "structureName": "3-6 word name",',
    '  "structureArchetype": "snake_case_slug (e.g. experiment_verdict, myth_buster, cold_open_tension, visual_proof_breakdown, step_ladder, confession_shift)",',
    '  "premiseRule": "Hard rule describing what KIND of idea fits this structure (locks Tab 1 sparks).",',
    '  "premisePromptQuestion": "Dynamic Tab 1 question tailored strictly to this structure.",',
    '  "premisePlaceholder": "Concrete creator-adapted Tab 1 example.",',
    '  "beat1HookRule": "Exact structural job Beat 1 opening words MUST achieve (Beat 1 ONLY — NEVER include Beat 2\'s job such as a Time-Boxed Promise or context setup).",',
    '  "requiredSlots": [',
    '    // STRICTLY 2 to 4 DEDUPLICATED slots covering beats 1..N without overlap.',
    '    // AT MOST ONE slot may set isHookSlot: true (the Beat 1 hook owner).',
    '    // STRICTLY 2 to 3 slots may set required: true.',
    '    {',
    '      "slotId": "snake_case_id",',
    '      "label": "Short slot heading",',
    '      "question": "Specific question tailored to this structure (zero overlap with other slots)",',
    '      "placeholder": "Concrete example for creator niche",',
    '      "powersBeats": [1, 2],',
    '      "isHookSlot": true,',
    '      "required": true,',
    '      "structuralRule": "Hidden generation rule ensuring output matches beat jobs"',
    '    }',
    '  ],',
    '  "beatPlan": [',
    '    // 3 to 6 ordered beats; targetWordShare MUST sum to ~1.0.',
    '    // ADJACENT-BEAT NON-COLLISION RULE: NEVER assign the same retention job to two adjacent beats.',
    '    // If Beat 2 is "Time-Boxed Promise", Beat 1 MUST ONLY cover the opening callout/hook.',
    '    {',
    '      "index": 1,',
    '      "label": "Beat name",',
    '      "timeRange": "0–4s",',
    '      "structuralJob": "What this beat executes psychologically/structurally",',
    '      "transitionToNext": "How it hands momentum to next beat",',
    '      "targetWordShare": 0.16,',
    '      "forbiddenDrift": "What MUST NOT happen in this beat"',
    '    }',
    '  ]',
    '}',
  ].join('\n');

  try {
    const rawAi = await callAi({
      prompt,
      systemInstruction,
      timeoutMs: STRUCTURE_COMPILE_TIMEOUT_MS,
    });
    const normalizedCompiled = normalizeStructureContract(
      {
        ...(rawAi as Partial<StructureContract>),
        contractId: fallback.contractId,
        sourceType: input.sourceType,
      },
      fallback
    );
    const compiled: StructureContract = {
      ...normalizedCompiled,
      structureArchetype:
        normalizedCompiled.structureArchetype === 'vault_adaptation'
          ? fallback.structureArchetype
          : normalizedCompiled.structureArchetype,
      ...(effectiveDurationSec
        ? { beatPlan: scaleBeatPlanToDuration(normalizedCompiled.beatPlan, effectiveDurationSec) }
        : {}),
    };
    setCachedStructure(cacheKey, compiled);
    return {
      structureContract: compiled,
      cached: false,
      usedFallback: false,
      latencyMs: Date.now() - startedAt,
    };
  } catch {
    setCachedStructure(cacheKey, fallback);
    return {
      structureContract: fallback,
      cached: false,
      usedFallback: true,
      latencyMs: Date.now() - startedAt,
    };
  }
}
