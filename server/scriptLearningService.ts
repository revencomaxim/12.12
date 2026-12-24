import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  executeRoutedGenerateContent,
  TIER_2_CREATIVE_MODEL,
} from '../src/services/aiRouter.ts';
import {
  inferStructureArchetype,
  normalizeStructureArchetype,
  recordAppliedRulesFeedback,
  upsertGoldenExemplar,
  upsertPlaybookRule,
} from './scriptPlaybookService.ts';
import type {
  GoldenExemplar,
  ScriptEditBeatDiff,
  ScriptEditDiffResult,
  ScriptPlaybookRule,
  ScriptPlaybookRuleScope,
  ScriptQualityAuditSnapshot,
} from '../src/types/scriptPlaybook.ts';

export const EDIT_DISTILLATION_TIMEOUT_MS = 10_000;
export const NOISE_MIN_WORDS_CHANGED = 4;
export const NOISE_MIN_CHURN_RATIO = 0.15;

export interface DiffableBeat {
  id?: string;
  beatIndex?: number;
  label?: string;
  section?: string;
  spokenScript?: string;
  voiceover?: string;
  onScreenText?: string;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function getBeatPrimaryText(beat: DiffableBeat | undefined): string {
  if (!beat) return '';
  return String(beat.spokenScript || beat.voiceover || beat.onScreenText || '')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeWords(text: string): string[] {
  return (text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}']+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Computes deterministic word-level edit distance (insertions + deletions + substitutions
 * approximated via LCS) between two token sequences.
 */
function computeWordChanges(beforeTokens: string[], afterTokens: string[]): number {
  const m = beforeTokens.length;
  const n = afterTokens.length;
  if (m === 0) return n;
  if (n === 0) return m;

  // Bound DP matrix for unusually long beats to stay O(1) memory & sub-millisecond
  const a = m > 180 ? beforeTokens.slice(0, 180) : beforeTokens;
  const b = n > 180 ? afterTokens.slice(0, 180) : afterTokens;
  const lenA = a.length;
  const lenB = b.length;

  let prev = new Array<number>(lenB + 1).fill(0);
  let curr = new Array<number>(lenB + 1).fill(0);

  for (let i = 1; i <= lenA; i += 1) {
    for (let j = 1; j <= lenB; j += 1) {
      if (a[i - 1] === b[j - 1]) {
        curr[j] = prev[j - 1] + 1;
      } else {
        curr[j] = prev[j] >= curr[j - 1] ? prev[j] : curr[j - 1];
      }
    }
    const swap = prev;
    prev = curr;
    curr = swap;
    curr.fill(0);
  }

  const lcs = prev[lenB];
  // Substitutions/insertions/deletions count: max(lenA, lenB) - lcs captures replaced + added/removed words cleanly
  const changed = Math.max(lenA, lenB) - lcs;
  const overflowDiff = Math.abs(m - lenA - (n - lenB));
  return changed + overflowDiff;
}

/**
 * Pure, deterministic diff between the script's initial AI beats snapshot and the creator's
 * current edited beats. Runs before any Vertex call.
 */
export function computeScriptEditDiff(
  initialBeats: DiffableBeat[],
  currentBeats: DiffableBeat[]
): ScriptEditDiffResult {
  const safeInitial = Array.isArray(initialBeats) ? initialBeats : [];
  const safeCurrent = Array.isArray(currentBeats) ? currentBeats : [];
  const count = Math.max(safeInitial.length, safeCurrent.length);

  const changedBeats: ScriptEditBeatDiff[] = [];
  let totalWordsChanged = 0;
  let totalWordDenominator = 0;

  for (let idx = 0; idx < count; idx += 1) {
    const beforeBeat = safeInitial[idx];
    const afterBeat = safeCurrent[idx];
    const beforeText = getBeatPrimaryText(beforeBeat);
    const afterText = getBeatPrimaryText(afterBeat);
    const beforeTokens = tokenizeWords(beforeText);
    const afterTokens = tokenizeWords(afterText);
    const denom = Math.max(beforeTokens.length, afterTokens.length);
    totalWordDenominator += denom;

    if (beforeText === afterText) continue;

    const wordsChanged = computeWordChanges(beforeTokens, afterTokens);
    const tokenChurnRatio = denom > 0 ? round3(Math.min(1, wordsChanged / denom)) : 0;

    if (wordsChanged === 0) continue;

    totalWordsChanged += wordsChanged;
    const label = String(
      afterBeat?.section ||
        afterBeat?.label ||
        beforeBeat?.section ||
        beforeBeat?.label ||
        `Beat ${idx + 1}`
    )
      .trim()
      .slice(0, 48);

    changedBeats.push({
      beatIndex: idx,
      label,
      beforeText: beforeText.slice(0, 480),
      afterText: afterText.slice(0, 480),
      tokenChurnRatio,
      wordsChanged,
    });
  }

  const overallChurnRatio =
    totalWordDenominator > 0
      ? round3(Math.min(1, totalWordsChanged / totalWordDenominator))
      : 0;

  const canonical = changedBeats
    .map((b) => `${b.beatIndex}|${b.label}|${b.beforeText}|${b.afterText}`)
    .join('\n');

  const diffHash = createHash('sha256').update(canonical || 'no_changes').digest('hex');

  return {
    overallChurnRatio,
    wordsChanged: totalWordsChanged,
    changedBeats,
    diffHash,
  };
}

export function shouldSkipEditDistillation(params: {
  diff: ScriptEditDiffResult;
  lastDistilledDiffHash?: string | null;
  quickRewriteFeedback?: string | null;
}): { skip: boolean; reason: string } {
  const feedback = String(params.quickRewriteFeedback || '').trim();
  const hasQuickRewriteFeedback = feedback.length >= 8;

  if (hasQuickRewriteFeedback) {
    return { skip: false, reason: 'explicit_quick_rewrite_feedback' };
  }

  if (params.diff.changedBeats.length === 0) {
    return { skip: true, reason: 'no_meaningful_diff' };
  }

  if (
    params.lastDistilledDiffHash &&
    params.diff.diffHash === params.lastDistilledDiffHash
  ) {
    return { skip: true, reason: 'already_distilled_diff_hash' };
  }

  if (
    params.diff.wordsChanged < NOISE_MIN_WORDS_CHANGED &&
    params.diff.overallChurnRatio < NOISE_MIN_CHURN_RATIO
  ) {
    return { skip: true, reason: 'below_noise_threshold' };
  }

  return { skip: false, reason: 'meaningful_edit_diff' };
}

export interface DistilledRuleCandidate {
  ruleText: string;
  antiPattern: string;
  scope: ScriptPlaybookRuleScope;
  structureArchetype: string;
  confidence: number;
}

export interface EditDistillationModelCallParams {
  model: string;
  thinkingLevel: 'low';
  prompt: string;
  signal: AbortSignal;
}

export type EditDistillationModelCaller = (
  params: EditDistillationModelCallParams
) => Promise<string>;

const DISTILLATION_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    rules: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          ruleText: { type: 'STRING' },
          antiPattern: { type: 'STRING' },
          scope: { type: 'STRING', enum: ['voice_style', 'structure_beat'] },
          structureArchetype: { type: 'STRING' },
          confidence: { type: 'NUMBER' },
        },
        required: ['ruleText', 'antiPattern', 'scope', 'structureArchetype', 'confidence'],
      },
    },
  },
  required: ['rules'],
};

function buildDistillationPrompt(params: {
  structureArchetype: string;
  changedBeats: ScriptEditBeatDiff[];
  quickRewriteFeedback?: string;
}): string {
  const compactPairs = params.changedBeats.slice(0, 6).map((b) => ({
    beatIndex: b.beatIndex,
    beatLabel: b.label,
    beforeText: b.beforeText.slice(0, 320),
    afterText: b.afterText.slice(0, 320),
  }));

  const feedbackBlock = params.quickRewriteFeedback
    ? `\nCREATOR QUICK REWRITE INSTRUCTION:\n"${params.quickRewriteFeedback.slice(0, 320)}"\n`
    : '';

  return `You are a precision craft analyst distilling reusable writing preferences from how a creator edited an AI-generated short-form video script.

STRUCTURE ARCHETYPE: ${params.structureArchetype}
${feedbackBlock}
CHANGED BEATS (BEFORE AI DRAFT -> AFTER CREATOR EDIT):
${JSON.stringify(compactPairs, null, 2)}

TASK:
Extract AT MOST 1 to 2 concrete, actionable, reusable craft rules that explain WHY the creator made these changes.
Rules:
1. Each \`ruleText\` MUST be a single crisp positive sentence (<= 28 words) actionable on future scripts (NOT tied to the specific topic/noun of this one video).
2. \`antiPattern\` MUST be a short phrase (<= 10 words) describing what to avoid.
3. \`scope\`: use "voice_style" for universal phrasing/tone/pacing habits across all scripts, or "structure_beat" for hook/body/verdict/CTA structural habits.
4. \`structureArchetype\`: use "${params.structureArchetype}" when the habit applies specifically to this archetype, OR "all" for universal creator voice habits.
5. \`confidence\`: number strictly between 0.55 and 0.85 reflecting how clear and reusable the preference is.
6. If the edits are purely topic-specific factual tweaks with no generalizable writing habit, return { "rules": [] }.

Return strict JSON matching { "rules": [...] }.`;
}

function parseDistilledCandidates(
  rawText: string,
  fallbackArchetype: string
): DistilledRuleCandidate[] {
  if (!rawText || !rawText.trim()) return [];
  let cleaned = rawText.trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  }
  try {
    const parsed = JSON.parse(cleaned) as { rules?: unknown[] };
    const list = Array.isArray(parsed?.rules) ? parsed.rules : [];
    const results: DistilledRuleCandidate[] = [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const ruleText = String(obj.ruleText || '').trim().replace(/\s+/g, ' ');
      if (ruleText.length < 14) continue;
      const antiPattern = String(obj.antiPattern || '').trim().replace(/\s+/g, ' ').slice(0, 140);
      const scope: ScriptPlaybookRuleScope =
        obj.scope === 'structure_beat' ? 'structure_beat' : 'voice_style';
      const rawArch = String(obj.structureArchetype || '').trim().toLowerCase();
      const structureArchetype =
        rawArch === 'all'
          ? 'all'
          : normalizeStructureArchetype(rawArch, fallbackArchetype);
      const rawConf = Number(obj.confidence);
      const confidence = Number.isFinite(rawConf)
        ? Math.round(Math.max(0.55, Math.min(0.85, rawConf)) * 1000) / 1000
        : 0.72;
      results.push({
        ruleText: ruleText.slice(0, 260),
        antiPattern,
        scope,
        structureArchetype,
        confidence,
      });
      if (results.length >= 2) break;
    }
    return results;
  } catch {
    return [];
  }
}

async function defaultVertexDistillationCaller(
  params: EditDistillationModelCallParams
): Promise<string> {
  const result = await executeRoutedGenerateContent({
    task: 'script-learning',
    singleModelProbe: {
      model: TIER_2_CREATIVE_MODEL,
      thinkingLevel: params.thinkingLevel,
    },
    timeoutMs: EDIT_DISTILLATION_TIMEOUT_MS,
    signal: params.signal,
    params: {
      contents: [{ role: 'user', parts: [{ text: params.prompt }] }],
      config: {
        __skipCreatorContext: true,
        responseMimeType: 'application/json',
        responseSchema: DISTILLATION_RESPONSE_SCHEMA,
        temperature: 0.2,
      },
    },
  });

  const parts = (result.response as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> })
    ?.candidates?.[0]?.content?.parts;
  if (Array.isArray(parts)) {
    return parts.map((p) => p?.text || '').join('');
  }
  return typeof (result.response as { text?: string })?.text === 'string'
    ? String((result.response as { text?: string }).text)
    : '';
}

export interface DistillFromEditsInput {
  userId: string;
  profileId: string;
  scriptId?: string;
  title?: string;
  format?: string;
  idealLength?: string;
  structureArchetype?: string;
  initialBeats: DiffableBeat[];
  currentBeats: DiffableBeat[];
  lastDistilledDiffHash?: string | null;
  quickRewriteFeedback?: string | null;
  appliedRuleIds?: string[];
  productionStage?: string | null;
  qualityAudit?: ScriptQualityAuditSnapshot | null;
  supabase?: SupabaseClient | null;
  modelCaller?: EditDistillationModelCaller;
  timeoutMs?: number;
}

export interface DistillFromEditsResult {
  skipped: boolean;
  reason: string;
  diff: ScriptEditDiffResult;
  vertexCalled: boolean;
  newRules: ScriptPlaybookRule[];
  reinforcedRules: ScriptPlaybookRule[];
  feedbackUpdatedCount: number;
  prunedRuleIds: string[];
  autoPromotedExemplar: GoldenExemplar | null;
}

export async function distillRulesFromScriptEdits(
  input: DistillFromEditsInput
): Promise<DistillFromEditsResult> {
  const diff = computeScriptEditDiff(input.initialBeats, input.currentBeats);
  const structureArchetype = inferStructureArchetype({
    structureArchetype: input.structureArchetype,
    format: input.format,
    title: input.title,
  });

  // Always check Part 3 feedback & filmed_clean exemplar gate if stage/appliedRuleIds warrant it
  let feedbackUpdatedCount = 0;
  let prunedRuleIds: string[] = [];
  if (
    input.appliedRuleIds &&
    input.appliedRuleIds.length > 0 &&
    (diff.overallChurnRatio > 0.5 ||
      (diff.overallChurnRatio < 0.2 &&
        ['shot', 'edited', 'posted', 'filmed'].includes(
          String(input.productionStage || '').toLowerCase()
        )))
  ) {
    const fb = await recordAppliedRulesFeedback({
      userId: input.userId,
      profileId: input.profileId,
      appliedRuleIds: input.appliedRuleIds,
      overallChurnRatio: diff.overallChurnRatio,
      supabase: input.supabase,
    });
    feedbackUpdatedCount = fb.updatedCount;
    prunedRuleIds = fb.prunedIds;
  }

  let autoPromotedExemplar: GoldenExemplar | null = null;
  if (
    input.scriptId &&
    input.title &&
    ['shot', 'edited', 'posted', 'filmed'].includes(
      String(input.productionStage || '').toLowerCase()
    )
  ) {
    const exRes = await upsertGoldenExemplar({
      userId: input.userId,
      profileId: input.profileId,
      scriptId: input.scriptId,
      title: input.title,
      structureArchetype,
      format: input.format,
      idealLength: input.idealLength,
      beats: input.currentBeats,
      qualification: {
        trigger: 'filmed_clean',
        productionStage: input.productionStage,
        overallChurnRatio: diff.overallChurnRatio,
        qualityAudit: input.qualityAudit,
      },
      supabase: input.supabase,
    });
    if (exRes.saved) {
      autoPromotedExemplar = exRes.exemplar;
    }
  }

  const gate = shouldSkipEditDistillation({
    diff,
    lastDistilledDiffHash: input.lastDistilledDiffHash,
    quickRewriteFeedback: input.quickRewriteFeedback,
  });

  if (gate.skip) {
    return {
      skipped: true,
      reason: gate.reason,
      diff,
      vertexCalled: false,
      newRules: [],
      reinforcedRules: [],
      feedbackUpdatedCount,
      prunedRuleIds,
      autoPromotedExemplar,
    };
  }

  const feedback = String(input.quickRewriteFeedback || '').trim();
  const prompt = buildDistillationPrompt({
    structureArchetype,
    changedBeats: diff.changedBeats,
    quickRewriteFeedback: feedback || undefined,
  });

  const controller = new AbortController();
  const timeoutMs = input.timeoutMs ?? EDIT_DISTILLATION_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let rawModelText = '';
  try {
    const caller = input.modelCaller ?? defaultVertexDistillationCaller;
    rawModelText = await caller({
      model: TIER_2_CREATIVE_MODEL,
      thinkingLevel: 'low',
      prompt,
      signal: controller.signal,
    });
  } catch {
    // Fail-open: never break script editing if Vertex times out or fails
    return {
      skipped: false,
      reason: 'vertex_fail_open',
      diff,
      vertexCalled: true,
      newRules: [],
      reinforcedRules: [],
      feedbackUpdatedCount,
      prunedRuleIds,
      autoPromotedExemplar,
    };
  } finally {
    clearTimeout(timer);
  }

  const candidates = parseDistilledCandidates(rawModelText, structureArchetype);
  const newRules: ScriptPlaybookRule[] = [];
  const reinforcedRules: ScriptPlaybookRule[] = [];
  const source = feedback.length >= 8 ? 'quick_rewrite' : 'edit_learned';

  for (const candidate of candidates) {
    const saved = await upsertPlaybookRule({
      userId: input.userId,
      profileId: input.profileId,
      ruleText: candidate.ruleText,
      antiPattern: candidate.antiPattern,
      scope: candidate.scope,
      structureArchetype: candidate.structureArchetype,
      source,
      confidence: candidate.confidence,
      utilityScore: candidate.confidence,
      supabase: input.supabase,
    });
    if (saved.action === 'inserted' && saved.rule) {
      newRules.push(saved.rule);
    } else if (saved.action === 'reinforced' && saved.rule) {
      reinforcedRules.push(saved.rule);
    }
  }

  return {
    skipped: false,
    reason: 'distilled',
    diff,
    vertexCalled: true,
    newRules,
    reinforcedRules,
    feedbackUpdatedCount,
    prunedRuleIds,
    autoPromotedExemplar,
  };
}
