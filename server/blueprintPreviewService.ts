import crypto from 'node:crypto';
import { Type } from '@google/genai';
import { safeStructuredCall } from '../src/services/aiRouter.ts';
import {
  buildBrainContext,
  compileBrainPromptBlock,
  type CreatorBrainContext,
} from './creatorBrain.ts';
import { sanitizeTabooWordsDeterministic } from './aiPolicyGates.ts';
import {
  getProvenScriptBlueprintById,
  type ProvenScriptBlueprint,
} from '../src/data/provenScriptBlueprints.ts';
import type {
  BlueprintDnaPreviewBeat,
  BlueprintDnaPreviewResponse,
} from '../src/types/scriptBrief.ts';
import { stripMarkdownPlainText } from '../src/utils/markdownDisplay.ts';
import { buildAiLanguageDirective } from './requestLanguage.ts';
import {
  getUiLanguageMeta,
  normalizeUiLanguage,
  type UiLanguage,
} from '../src/i18n/supportedLanguages.ts';

export const BLUEPRINT_DNA_PREVIEW_TIMEOUT_MS = 10_000;
export const BLUEPRINT_DNA_PREVIEW_CACHE_MAX = 200;
export const BLUEPRINT_DNA_PREVIEW_CACHE_TTL_MS = 30 * 60 * 1000;

interface CachedBlueprintPreviewEntry {
  expiresAt: number;
  value: BlueprintDnaPreviewResponse;
}

const previewCache = new Map<string, CachedBlueprintPreviewEntry>();

export function clearBlueprintDnaPreviewCacheForTests(): void {
  previewCache.clear();
}

export function getBlueprintDnaPreviewCacheSize(): number {
  return previewCache.size;
}

function cleanLine(raw: unknown, maxLen = 400): string {
  if (typeof raw !== 'string') return '';
  return stripMarkdownPlainText(raw).replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function computeDnaDigest(brainCtx: CreatorBrainContext): string {
  const signature = JSON.stringify({
    niche: brainCtx.dna.primaryNiche,
    audience: brainCtx.dna.targetAudience,
    offers: brainCtx.dna.coreOffers,
    voice: brainCtx.dna.toneOfVoice,
    gear: brainCtx.dna.gearFormat,
    lang: brainCtx.dna.contentOutputLanguage,
    taboo: brainCtx.dna.tabooWords,
    rules: brainCtx.dna.creatorMemoryRules?.slice(0, 6) || [],
  });
  return crypto.createHash('sha1').update(signature).digest('hex').slice(0, 14);
}

function getCachedPreview(cacheKey: string): BlueprintDnaPreviewResponse | null {
  const entry = previewCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    previewCache.delete(cacheKey);
    return null;
  }
  // LRU bump
  previewCache.delete(cacheKey);
  previewCache.set(cacheKey, entry);
  return { ...entry.value, cached: true };
}

function setCachedPreview(cacheKey: string, value: BlueprintDnaPreviewResponse): void {
  if (previewCache.size >= BLUEPRINT_DNA_PREVIEW_CACHE_MAX) {
    const oldestKey = previewCache.keys().next().value;
    if (oldestKey) previewCache.delete(oldestKey);
  }
  previewCache.set(cacheKey, {
    expiresAt: Date.now() + BLUEPRINT_DNA_PREVIEW_CACHE_TTL_MS,
    value,
  });
}

export function buildDeterministicBlueprintDnaPreview(params: {
  blueprint: ProvenScriptBlueprint;
  brainCtx: CreatorBrainContext;
  latencyMs?: number;
}): BlueprintDnaPreviewResponse {
  const { blueprint, brainCtx, latencyMs } = params;
  const niche = cleanLine(brainCtx.dna.primaryNiche || 'your niche', 80) || 'your niche';
  const audience =
    cleanLine(brainCtx.dna.targetAudience || 'serious viewers in your niche', 80) ||
    'serious viewers in your niche';
  const gear =
    cleanLine(brainCtx.dna.gearFormat || 'your primary camera + natural light', 80) ||
    'your primary camera + natural light';
  const tabooWords = brainCtx.dna.tabooWords || [];

  const sanitize = (text: string) =>
    sanitizeTabooWordsDeterministic(text, tabooWords).text;

  const topicExample = sanitize(
    `${blueprint.name}: tailored for ${niche} (${audience})`
  );
  const whyItFitsYourDna = sanitize(
    `Pairs ${blueprint.retentionHookMechanic.toLowerCase()} with your ${niche} angle using ${gear} while speaking directly to ${audience}.`
  );

  const ideaSparks = [
    sanitize(`How one small shift in ${niche} flips results for ${audience}`),
    sanitize(`The hidden ${niche} bottleneck nobody mentions until it breaks`),
    sanitize(`My real ${niche} breakdown using ${blueprint.idealFormat.toLowerCase()}`),
  ];

  const adaptedBeats: BlueprintDnaPreviewBeat[] = blueprint.beats.map((beat, idx) => {
    const baseLine =
      idx === 0
        ? `Stop scrolling if you create in ${niche}—most ${audience} miss why this breaks right before payoff.`
        : idx === blueprint.beats.length - 1
          ? `Apply this single shift in your next ${niche} piece—then revisit beat one to catch the setup.`
          : `${beat.label}: inside ${niche}, swap busy detail for ${beat.adaptPlaceholder.replace(/^e\.g\.,\s*/i, '').slice(0, 140)}`;
    return {
      index: beat.index,
      label: beat.label,
      spokenLine: sanitize(baseLine),
      visualShot: sanitize(`${beat.visualShot} (Adapted for ${gear})`),
    };
  });

  const hookSparks = [
    adaptedBeats[0]?.spokenLine || ideaSparks[0],
    sanitize(`Stop doing ${niche} this way if you want ${audience} to watch past beat two.`),
    sanitize(`I tested one unpopular ${niche} rule on ${gear}—watch what changed in beat four.`),
  ];

  return {
    ok: true,
    blueprintId: blueprint.id,
    topicExample,
    whyItFitsYourDna,
    ideaSparks,
    hookSparks,
    adaptedBeats,
    cached: false,
    usedFallback: true,
    ...(typeof latencyMs === 'number' ? { latencyMs } : {}),
  };
}

export interface PreviewBlueprintInDnaParams {
  userId: string;
  profileId: string;
  blueprintId: string;
  creatorDna?: Record<string, unknown> | null;
  uiLanguage?: UiLanguage | string;
}

export interface BlueprintDnaPreviewDeps {
  buildBrainContextFn?: (params: {
    userId: string;
    profileId: string;
    topicHint?: string;
    formatHint?: string;
    goalHint?: string;
    creatorDna?: Record<string, unknown> | null;
  }) => Promise<CreatorBrainContext>;
  callAiFn?: (params: {
    prompt: string;
    responseSchema: Record<string, unknown>;
    timeoutMs: number;
  }) => Promise<{ ok: boolean; parsed?: Record<string, unknown> | null; failureReason?: string }>;
}

async function defaultCallGeminiFlashLow(params: {
  prompt: string;
  responseSchema: Record<string, unknown>;
  timeoutMs: number;
}): Promise<{ ok: boolean; parsed?: Record<string, unknown> | null; failureReason?: string }> {
  const result = await safeStructuredCall<Record<string, unknown>>({
    task: 'sparks',
    contents: params.prompt,
    responseSchema: params.responseSchema,
    // Strict speed & cost guard: Tier 2 light ideation ('sparks') routes to Gemini 3.8 Flash with low thinking
    reasoningOverride: 'low',
    maxOutputTokens: 1600,
    timeoutMs: params.timeoutMs,
    skipCreatorContext: true,
    buildFallback: () => ({}),
    validate: (parsed) => {
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ok: false, errors: ['Expected JSON object'] };
      }
      return { ok: true };
    },
  });

  return {
    ok: result.ok && !result.usedFallback,
    parsed: result.data,
    failureReason: result.failureReason,
  };
}

export async function previewBlueprintInCreatorDna(
  params: PreviewBlueprintInDnaParams,
  deps: BlueprintDnaPreviewDeps = {}
): Promise<BlueprintDnaPreviewResponse> {
  const startedAt = Date.now();
  const userId = cleanLine(params.userId, 128) || 'guest';
  const profileId = cleanLine(params.profileId, 120) || 'default';
  const blueprint = getProvenScriptBlueprintById(params.blueprintId);
  if (!blueprint) {
    throw new Error(`Unknown proven blueprintId: "${params.blueprintId}"`);
  }

  const creatorDnaInput =
    params.creatorDna && typeof params.creatorDna === 'object' && !Array.isArray(params.creatorDna)
      ? params.creatorDna
      : null;

  const brainCtx = deps.buildBrainContextFn
    ? await deps.buildBrainContextFn({
        userId,
        profileId,
        topicHint: blueprint.name,
        formatHint: blueprint.idealFormat,
        goalHint: blueprint.videoGoal,
        creatorDna: creatorDnaInput,
      })
    : await buildBrainContext({
        userId,
        profileId,
        taskType: 'script_studio',
        topicHint: blueprint.name,
        formatHint: blueprint.idealFormat,
        goalHint: blueprint.videoGoal,
        creatorDna: creatorDnaInput,
      });

  const uiLang = normalizeUiLanguage(params.uiLanguage);
  const dnaHash = computeDnaDigest(brainCtx);
  const cacheKey = `${userId}:${profileId}:${blueprint.id}:${dnaHash}:${uiLang}`;
  const cached = getCachedPreview(cacheKey);
  if (cached) {
    return {
      ...cached,
      latencyMs: Date.now() - startedAt,
    };
  }

  const resolvedScriptLang =
    brainCtx.dna.contentOutputLanguage?.trim() || getUiLanguageMeta(uiLang).englishName;
  const langDirective = buildAiLanguageDirective({
    uiLanguage: uiLang,
    contentLanguage: brainCtx.dna.contentOutputLanguage,
    scope: 'script_and_content',
  });

  const compiledBrainBlock = compileBrainPromptBlock(brainCtx);
  const prompt = `You are a sharp Short-Form Script Director translating ONE proven viral script blueprint into a specific Creator's niche, voice, camera gear, and audience.
${langDirective}

${compiledBrainBlock}

TARGET BLUEPRINT: ${blueprint.name} (${blueprint.idealFormat} · ${blueprint.idealLengthLabel} · ${blueprint.goalCategory})
RETENTION MECHANIC: ${blueprint.retentionHookMechanic}
WHY IT WORKS: ${blueprint.whyItWorks}

ORIGINAL BEATS TO TRANSLATE (${blueprint.beats.length} EXACT BEATS — KEEP ORDER & STRUCTURAL RHYTHM):
${blueprint.beats
  .map(
    (b) =>
      `${b.index}. [${b.label} · ${b.timeRange}] — Psychology: ${b.retentionPsychology} | Reference Spoken Line: "${b.spokenExample}" | Reference Visual: "${b.visualShot}"`
  )
  .join('\n')}

TASK:
1. Pick ONE vivid, concrete topic example tailored strictly to this Creator's primary niche, audience, and offer.
2. Explain in 1 crisp sentence why this blueprint fits their Creator DNA and saved camera/format.
3. Translate all ${blueprint.beats.length} beats into concrete spokenLine (in "${resolvedScriptLang}", zero clichés, zero "[insert]" brackets) and shootable visualShot using ONLY their gear ("${brainCtx.dna.gearFormat || 'their saved camera setup'}").
4. Provide 3 snappy ideaSparks (specific video topics for this blueprint) and 3 scroll-stopping hookSparks for Beat 1.
${
  brainCtx.dna.tabooWords.length > 0
    ? `STRICTLY FORBIDDEN TABOO WORDS: ${brainCtx.dna.tabooWords.join(', ')}`
    : ''
}`;

  const responseSchema: Record<string, unknown> = {
    type: Type.OBJECT,
    properties: {
      topicExample: { type: Type.STRING },
      whyItFitsYourDna: { type: Type.STRING },
      ideaSparks: { type: Type.ARRAY, items: { type: Type.STRING } },
      hookSparks: { type: Type.ARRAY, items: { type: Type.STRING } },
      adaptedBeats: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            index: { type: Type.INTEGER },
            label: { type: Type.STRING },
            spokenLine: { type: Type.STRING },
            visualShot: { type: Type.STRING },
          },
          required: ['index', 'label', 'spokenLine', 'visualShot'],
        },
      },
    },
    required: ['topicExample', 'whyItFitsYourDna', 'ideaSparks', 'hookSparks', 'adaptedBeats'],
  };

  const callAi = deps.callAiFn || defaultCallGeminiFlashLow;

  try {
    const aiOutcome = await Promise.race([
      callAi({
        prompt,
        responseSchema,
        timeoutMs: BLUEPRINT_DNA_PREVIEW_TIMEOUT_MS,
      }),
      new Promise<{ ok: false; failureReason: string }>((resolve) =>
        setTimeout(
          () => resolve({ ok: false, failureReason: 'blueprint-dna-preview-timeout' }),
          BLUEPRINT_DNA_PREVIEW_TIMEOUT_MS + 150
        )
      ),
    ]);

    const parsed = aiOutcome.ok ? aiOutcome.parsed : null;
    if (!parsed || !Array.isArray(parsed.adaptedBeats) || parsed.adaptedBeats.length === 0) {
      return buildDeterministicBlueprintDnaPreview({
        blueprint,
        brainCtx,
        latencyMs: Date.now() - startedAt,
      });
    }

    const tabooWords = brainCtx.dna.tabooWords || [];
    const sanitize = (txt: unknown, maxLen: number) =>
      sanitizeTabooWordsDeterministic(cleanLine(txt, maxLen), tabooWords).text;

    const fallback = buildDeterministicBlueprintDnaPreview({
      blueprint,
      brainCtx,
    });

    const rawBeats = parsed.adaptedBeats as Array<Record<string, unknown>>;
    const adaptedBeats: BlueprintDnaPreviewBeat[] = blueprint.beats.map((origBeat, idx) => {
      const matched =
        rawBeats.find((rb) => Number(rb?.index) === origBeat.index) || rawBeats[idx] || {};
      const spokenLine = sanitize(matched.spokenLine, 340) || fallback.adaptedBeats[idx].spokenLine;
      const visualShot = sanitize(matched.visualShot, 260) || fallback.adaptedBeats[idx].visualShot;
      return {
        index: origBeat.index,
        label: sanitize(matched.label, 80) || origBeat.label,
        spokenLine,
        visualShot,
      };
    });

    const ideaSparks = Array.isArray(parsed.ideaSparks)
      ? parsed.ideaSparks
          .map((s) => sanitize(s, 140))
          .filter(Boolean)
          .slice(0, 4)
      : fallback.ideaSparks;
    const hookSparks = Array.isArray(parsed.hookSparks)
      ? parsed.hookSparks
          .map((s) => sanitize(s, 160))
          .filter(Boolean)
          .slice(0, 4)
      : fallback.hookSparks;

    const finalResult: BlueprintDnaPreviewResponse = {
      ok: true,
      blueprintId: blueprint.id,
      topicExample: sanitize(parsed.topicExample, 160) || fallback.topicExample,
      whyItFitsYourDna: sanitize(parsed.whyItFitsYourDna, 260) || fallback.whyItFitsYourDna,
      ideaSparks: ideaSparks.length > 0 ? ideaSparks : fallback.ideaSparks,
      hookSparks: hookSparks.length > 0 ? hookSparks : fallback.hookSparks,
      adaptedBeats,
      cached: false,
      usedFallback: false,
      latencyMs: Date.now() - startedAt,
    };

    setCachedPreview(cacheKey, finalResult);
    return finalResult;
  } catch {
    return buildDeterministicBlueprintDnaPreview({
      blueprint,
      brainCtx,
      latencyMs: Date.now() - startedAt,
    });
  }
}
