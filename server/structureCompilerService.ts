import crypto from 'node:crypto';
import type {
  BriefReferenceBlueprint,
  BriefReferenceReelInput,
  StructureContract,
  StructureContractSourceType,
} from '../src/types/scriptBrief.ts';
import { getProvenScriptBlueprintById } from '../src/data/provenScriptBlueprints.ts';
import {
  buildFallbackStructureContractFromSource,
  compileProvenBlueprintContract,
  normalizeStructureContract,
} from '../src/utils/provenStructureContract.ts';
import { buildBrainContext, type CreatorBrainContext } from './creatorBrain.ts';
import { safeStructuredCall } from '../src/services/aiRouter.ts';

const STRUCTURE_CACHE_MAX = 200;
const STRUCTURE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const STRUCTURE_COMPILE_TIMEOUT_MS = 10_000;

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
  if (input.sourceType === 'blueprint') {
    return `bp:${cleanCompilerText(input.blueprintId || '', 80)}`;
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
    const hasDeep = reel?.deepAnalysis ? 'da1' : 'da0';
    return `vault:${reelKey}:${bpHash}:${hasDeep}`;
  }
  const digest = crypto
    .createHash('sha1')
    .update(String(input.customStructureText || '').trim().slice(0, 6000))
    .digest('hex')
    .slice(0, 16);
  return `custom:${digest}`;
}

async function defaultCallCompilerAi(params: {
  prompt: string;
  systemInstruction: string;
  timeoutMs: number;
}): Promise<Record<string, unknown>> {
  const result = await safeStructuredCall<Record<string, unknown>>({
    task: 'structure-compile',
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

  const fallback = buildFallbackStructureContractFromSource({
    sourceType: input.sourceType,
    referenceReel: input.referenceReel,
    referenceBlueprint: input.referenceBlueprint,
    customStructureText: input.customStructureText,
  });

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

  const systemInstruction =
    'You are a Principal Short-Form Narrative Architect. Compile ANY reference reel or custom script outline into a strict, non-redundant StructureContract JSON object. Never duplicate questions across slots. Never reference the original creator handle in placeholders.';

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
    '  "beat1HookRule": "Exact structural job Beat 1 opening words MUST achieve.",',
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
    '    // 3 to 6 ordered beats; targetWordShare MUST sum to ~1.0',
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
    const compiled = normalizeStructureContract(
      {
        ...(rawAi as Partial<StructureContract>),
        contractId: fallback.contractId,
        sourceType: input.sourceType,
      },
      fallback
    );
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
