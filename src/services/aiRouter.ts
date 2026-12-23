import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { GoogleGenAI, ThinkingLevel, type FunctionDeclaration } from '@google/genai';
import { GeminiKeyPool, parseGeminiApiKeyPool } from '../utils/aiCostOptimization.ts';
import { recordGeminiCostInActiveContext } from '../../server/costTelemetry.ts';
import { getDopplerSecret } from '../../server/loadDoppler.ts';
import { registerAiCacheRoutingProfileResolver } from '../db/aiCacheRepo.ts';
import { setBoundedMapEntry, touchBoundedMapEntry } from '../utils/boundedMap.ts';

export const TIER_1_HEAVY_MODEL = 'gemini-4-hydrogen' as const;
export const TIER_2_CREATIVE_MODEL = 'gemini-3.8-flash' as const;
export const TIER_3_UTILITY_MODEL = 'gemini-3.5-flash-lite' as const;
export const FAST_STRUCTURED_LITE_MODEL = 'gemini-3.1-flash-lite' as const;

export type AiRoutingProfile = 'vertex_power' | 'lean';

export type AiRouterModel =
  | typeof TIER_1_HEAVY_MODEL
  | typeof TIER_2_CREATIVE_MODEL
  | typeof TIER_3_UTILITY_MODEL
  | typeof FAST_STRUCTURED_LITE_MODEL;

export type AiRouterTier = 'heavy' | 'creative' | 'utility';

export type AiThinkingLevelInput = 'minimal' | 'low' | 'medium' | 'high';

export type AiRouterTask =
  // Tier 1: Heavy multimodal & deep synthesis (primary: gemini-4-hydrogen)
  | 'video-analyze'
  | 'voice-dna-analyze'
  | 'director-audit'
  | 'director-vision'
  | 'director-polish'
  | 'board-synthesis'
  | 'scene-scan'
  | 'style-analyze'
  // Tier 2: Creative writing & ideation (primary: gemini-3.8-flash)
  | 'copilot-chat'
  | 'board-chat'
  | 'chat'
  | 'script-generate'
  | 'script-revise'
  | 'script-from-chat'
  | 'rewrite-beat'
  | 'ig-stories'
  | 'voice-dna-preview'
  | 'carousel'
  | 'questions'
  | 'ideas'
  | 'flop-rescue'
  | 'banger-remix'
  | 'location-story'
  | 'note-cluster'
  | 'script-learning'
  | 'scene-director'
  | 'scene-plan'
  | 'storyboard-plan'
  | 'storyboard-art'
  | 'director-tool'
  | 'sparks'
  | 'brief-copilot'
  | 'hook-battle'
  | 'hook-rank'
  | 'structure-compile'
  | 'slot-suggestions'
  | 'script-critic'
  | 'daily-pulse'
  | 'text-hooks'
  | 'soundtrack'
  | 'voice-turn'
  | 'onboarding-viral'
  | 'onboarding-synthesis'
  | 'research-skill'
  | 'general'
  // Tier 3: Invisible mechanical utility plumbing (primary: gemini-3.5-flash-lite)
  | 'chat-summarize'
  | 'json-cleanup'
  | 'creator-memory-merge'
  | 'shot-list-parse'
  | 'title-tag-extract'
  | 'query-extract'
  | 'storyboard-organize'
  | 'transcribe'
  | 'byok-validate';

export const USER_FRIENDLY_EXHAUSTED_MESSAGE =
  'High traffic right now—please try again in 20 seconds or add your own free Gemini key in Settings';

export const BYOK_GEMINI_KEY_HEADER = 'x-user-gemini-key';
export const DEEP_REASONING_HEADER = 'x-ai-deep-reasoning';
export const FORCE_REFRESH_HEADER = 'x-ai-force-refresh';

export const DEFAULT_MODEL_COOLDOWN_MS = 50_000; // 50 seconds (inside 45-60s range)
export const DEFAULT_VERTEX_LOCATION = 'global' as const;
// Raw binary cap chosen so ~33% base64 inflation + JSON envelope stays safely under Vertex AI's 20 MB inline request ceiling
export const MAX_VERTEX_INLINE_MEDIA_BYTES = 14 * 1024 * 1024; // 14 MB binary (~18.67 MB base64)
export const MAX_VERTEX_INLINE_BASE64_BYTES = Math.floor(19.2 * 1024 * 1024); // 19.2 MB encoded base64 ceiling
export const LIVE_API_MODEL = 'gemini-4-live' as const;

export type AiProviderMode = 'ai_studio' | 'vertex_ai';

export interface CascadeStep {
  model: AiRouterModel;
  thinkingLevel: AiThinkingLevelInput;
}

export interface TaskRouteResolution {
  task: AiRouterTask;
  tier: AiRouterTier;
  routingProfile: AiRoutingProfile;
  creativeFast?: boolean;
  primaryModel: AiRouterModel;
  primaryThinking: AiThinkingLevelInput;
  cascade: CascadeStep[];
}

export interface AiRouterRequestContext {
  provider?: AiProviderMode;
  vertexPowerMode?: boolean;
  byokApiKey?: string;
  deepReasoning?: boolean;
  forceRefresh?: boolean;
  taskHint?: AiRouterTask;
  staticSystemPrefix?: string;
  creatorProfilePrefix?: string;
  voiceDnaPrefix?: string;
  creatorMemoryPrefix?: string;
  highDetailVideo?: boolean;
}

export const aiRouterContextStorage = new AsyncLocalStorage<AiRouterRequestContext>();

export function getActiveAiRouterContext(): AiRouterRequestContext {
  return aiRouterContextStorage.getStore() ?? {};
}

const TIER_1_HEAVY_TASKS = new Set<AiRouterTask>([
  'video-analyze',
  'voice-dna-analyze',
  'director-audit',
  'director-vision',
  'director-polish',
  'board-synthesis',
  'scene-scan',
  'style-analyze',
]);

const TIER_3_UTILITY_TASKS = new Set<AiRouterTask>([
  'chat-summarize',
  'json-cleanup',
  'creator-memory-merge',
  'shot-list-parse',
  'title-tag-extract',
  'query-extract',
  'storyboard-organize',
  'transcribe',
  'byok-validate',
]);

const TIER_2_LIGHT_IDEATION_TASKS = new Set<AiRouterTask>([
  'sparks',
  'brief-copilot',
  'hook-battle',
  'daily-pulse',
  'text-hooks',
  'soundtrack',
  'voice-turn',
  'onboarding-viral',
]);

const GLOBAL_AGENT_CHAT_TASKS = new Set<AiRouterTask>([
  'copilot-chat',
  'board-chat',
  'chat',
]);

export const TASK_MAX_OUTPUT_TOKENS: Record<AiRouterTask, number> = {
  // Tier 1 heavy
  'video-analyze': 6144,
  'voice-dna-analyze': 3072,
  'director-audit': 4608,
  'director-vision': 4608,
  'director-polish': 6144,
  'board-synthesis': 6144,
  'scene-scan': 3072,
  'style-analyze': 3072,
  // Tier 2 creative writing & ideation
  'copilot-chat': 3600,
  'board-chat': 3600,
  chat: 3600,
  'script-generate': 8192,
  'script-revise': 8192,
  'script-from-chat': 8192,
  'rewrite-beat': 2048,
  'ig-stories': 2400,
  'voice-dna-preview': 1800,
  carousel: 5120,
  questions: 6144,
  ideas: 2600,
  'flop-rescue': 2600,
  'banger-remix': 3000,
  'location-story': 3000,
  'note-cluster': 2000,
  'script-learning': 3000,
  'scene-director': 3200,
  'scene-plan': 3200,
  'storyboard-plan': 3200,
  'storyboard-art': 2400,
  'director-tool': 2800,
  sparks: 1800,
  'brief-copilot': 2400,
  'hook-battle': 1800,
  'hook-rank': 1200,
  'structure-compile': 2400,
  'slot-suggestions': 1800,
  'script-critic': 3072,
  'daily-pulse': 2000,
  'text-hooks': 1400,
  soundtrack: 1400,
  'voice-turn': 1200,
  'onboarding-viral': 1800,
  'onboarding-synthesis': 2800,
  'research-skill': 4096,
  general: 3600,
  // Tier 3 utility plumbing
  'chat-summarize': 520,
  'json-cleanup': 2048,
  'creator-memory-merge': 1200,
  'shot-list-parse': 1200,
  'title-tag-extract': 384,
  'query-extract': 256,
  'storyboard-organize': 1800,
  transcribe: 2400,
  'byok-validate': 32,
};

const VERTEX_POWER_TASK_MAX_OUTPUT_TOKENS: Record<AiRouterTask, number> = {
  // Tier 1 heavy (generous caps so HIGH thinking never truncates JSON/scripts)
  'video-analyze': 12288,
  'voice-dna-analyze': 6144,
  'director-audit': 8192,
  'director-vision': 8192,
  'director-polish': 10240,
  'board-synthesis': 10240,
  'scene-scan': 6144,
  'style-analyze': 6144,
  // Tier 2 creative (Hydrogen MEDIUM -> 6K-10K)
  'copilot-chat': 8192,
  'board-chat': 8192,
  chat: 8192,
  'script-generate': 10240,
  'script-revise': 10240,
  'script-from-chat': 10240,
  'rewrite-beat': 6144,
  'ig-stories': 6144,
  'voice-dna-preview': 4096,
  carousel: 10240,
  questions: 8192,
  ideas: 6144,
  'flop-rescue': 6144,
  'banger-remix': 6144,
  'location-story': 6144,
  'note-cluster': 6144,
  'script-learning': 6144,
  'scene-director': 8192,
  'scene-plan': 8192,
  'storyboard-plan': 8192,
  'storyboard-art': 6144,
  'director-tool': 6144,
  // Tier 2 Fast (Hydrogen LOW)
  sparks: 4096,
  'brief-copilot': 4096,
  'hook-battle': 4096,
  'hook-rank': 1200,
  'structure-compile': 2600,
  'slot-suggestions': 2000,
  'script-critic': 1800,
  'daily-pulse': 4096,
  'text-hooks': 4096,
  soundtrack: 4096,
  'voice-turn': 4096,
  'onboarding-viral': 4096,
  'onboarding-synthesis': 6144,
  'research-skill': 8192,
  general: 8192,
  // Tier 3 utility (3.8 Flash LOW)
  'chat-summarize': 1024,
  'json-cleanup': 3072,
  'creator-memory-merge': 2048,
  'shot-list-parse': 2048,
  'title-tag-extract': 768,
  'query-extract': 512,
  'storyboard-organize': 2560,
  transcribe: 3072,
  'byok-validate': 64,
};

export function resolveMaxOutputTokensForTask(
  task: AiRouterTask = 'general',
  routingProfile: AiRoutingProfile = 'lean'
): number {
  if (routingProfile === 'vertex_power') {
    return VERTEX_POWER_TASK_MAX_OUTPUT_TOKENS[task] ?? 8192;
  }
  return TASK_MAX_OUTPUT_TOKENS[task] ?? 3200;
}

export interface ResolveTaskRouteOptions {
  deepReasoning?: boolean;
  reasoningOverride?: AiThinkingLevelInput | string | null;
  modelOverride?: AiRouterModel | null;
  routingProfile?: AiRoutingProfile;
  provider?: AiProviderMode;
  byokApiKey?: string | null;
  vertexPowerMode?: boolean;
}

function normalizeThinkingInput(
  raw: unknown,
  fallback: AiThinkingLevelInput
): AiThinkingLevelInput {
  if (typeof raw === 'string') {
    const lower = raw.trim().toLowerCase();
    if (lower === 'minimal' || lower === 'low' || lower === 'medium' || lower === 'high') {
      return lower;
    }
  }
  return fallback;
}

/**
 * Resolves the active routing profile:
 * - `"vertex_power"` ONLY when `activeProvider === "vertex_ai"`, NOT overridden by BYOK, and `vertexPowerMode === true`.
 * - `"lean"` for `"ai_studio"`, all personal BYOK keys, or when `vertexPowerMode` is disabled.
 */
export function resolveActiveAiRoutingProfile(options?: {
  provider?: AiProviderMode;
  byokApiKey?: string | null;
  vertexPowerMode?: boolean;
}): AiRoutingProfile {
  const ctx = getActiveAiRouterContext();
  const { provider, usedByok } = resolveEffectiveProviderAndKey({
    provider: options?.provider,
    byokApiKey: options?.byokApiKey,
  });
  const powerEnabled =
    options?.vertexPowerMode ?? ctx.vertexPowerMode ?? serverVertexPowerMode;
  if (!usedByok && provider === 'vertex_ai' && powerEnabled) {
    return 'vertex_power';
  }
  return 'lean';
}

registerAiCacheRoutingProfileResolver(() => resolveActiveAiRoutingProfile());

export interface VertexModelCapability {
  model:
    | typeof TIER_1_HEAVY_MODEL
    | typeof TIER_2_CREATIVE_MODEL
    | typeof FAST_STRUCTURED_LITE_MODEL;
  allowedThinkingLevels: ReadonlyArray<'low' | 'medium' | 'high'>;
  defaultThinkingLevel: 'low' | 'medium' | 'high';
  supportsThinkingBudget: boolean;
  stripSamplingParams: boolean;
  defaultLocation: string;
}

/**
 * Single source of truth for Vertex AI model parameter capabilities.
 * `gemini-3.1-flash-lite`, `gemini-3.8-flash`, and `gemini-4-hydrogen` support ONLY `LOW | MEDIUM | HIGH`
 * thinking levels (NEVER `MINIMAL`, NEVER `thinkingBudget`). `gemini-4-*` also rejects
 * custom sampling params (`temperature`, `topP`, `topK`).
 */
export const VERTEX_MODEL_CAPABILITIES: Record<
  | typeof TIER_1_HEAVY_MODEL
  | typeof TIER_2_CREATIVE_MODEL
  | typeof FAST_STRUCTURED_LITE_MODEL,
  VertexModelCapability
> = {
  [FAST_STRUCTURED_LITE_MODEL]: {
    model: FAST_STRUCTURED_LITE_MODEL,
    allowedThinkingLevels: ['low', 'medium', 'high'],
    defaultThinkingLevel: 'low',
    supportsThinkingBudget: false,
    stripSamplingParams: false,
    defaultLocation: 'global',
  },
  [TIER_2_CREATIVE_MODEL]: {
    model: TIER_2_CREATIVE_MODEL,
    allowedThinkingLevels: ['low', 'medium', 'high'],
    defaultThinkingLevel: 'low',
    supportsThinkingBudget: false,
    stripSamplingParams: false,
    defaultLocation: 'global',
  },
  [TIER_1_HEAVY_MODEL]: {
    model: TIER_1_HEAVY_MODEL,
    allowedThinkingLevels: ['low', 'medium', 'high'],
    defaultThinkingLevel: 'medium',
    supportsThinkingBudget: false,
    stripSamplingParams: true,
    defaultLocation: 'global',
  },
};

export interface SanitizedVertexRequestResult {
  model:
    | typeof TIER_1_HEAVY_MODEL
    | typeof TIER_2_CREATIVE_MODEL
    | typeof FAST_STRUCTURED_LITE_MODEL;
  thinkingLevel: 'low' | 'medium' | 'high';
  sdkThinkingLevel: ThinkingLevel;
  location: string;
  config: Record<string, unknown>;
}

/**
 * Centralized Vertex AI request builder & sanitizer.
 * Guarantees that EVERY Vertex AI call uses only allowed Vertex models (`gemini-3.1-flash-lite`,
 * `gemini-3.8-flash`, or `gemini-4-hydrogen`), clamps thinking levels to `LOW | MEDIUM | HIGH`, strips
 * `thinkingBudget` / `thinking_budget`, strips unsupported sampling params on `gemini-4-*`,
 * and defaults location to `'global'`.
 */
export function sanitizeVertexRequest(
  rawModel: string,
  rawConfig?: Record<string, unknown>,
  options?: {
    thinkingLevel?: AiThinkingLevelInput | string | null;
    location?: string | null;
  }
): SanitizedVertexRequestResult {
  // Never route Vertex AI calls to gemini-3.5-flash-lite or unknown model IDs
  const model:
    | typeof TIER_1_HEAVY_MODEL
    | typeof TIER_2_CREATIVE_MODEL
    | typeof FAST_STRUCTURED_LITE_MODEL =
    rawModel === FAST_STRUCTURED_LITE_MODEL
      ? FAST_STRUCTURED_LITE_MODEL
      : rawModel === TIER_1_HEAVY_MODEL || String(rawModel).startsWith('gemini-4-')
        ? TIER_1_HEAVY_MODEL
        : TIER_2_CREATIVE_MODEL;
  const capability = VERTEX_MODEL_CAPABILITIES[model];

  const nextConfig: Record<string, unknown> = {
    ...(rawConfig && typeof rawConfig === 'object' ? rawConfig : {}),
  };

  // Extract any caller-specified thinking level before rebuilding thinkingConfig
  const existingThinkingConfig =
    nextConfig.thinkingConfig && typeof nextConfig.thinkingConfig === 'object'
      ? { ...(nextConfig.thinkingConfig as Record<string, unknown>) }
      : {};

  const rawRequestedLevel =
    options?.thinkingLevel ??
    (typeof existingThinkingConfig.thinkingLevel === 'string'
      ? existingThinkingConfig.thinkingLevel
      : undefined);
  const normalizedInput = normalizeThinkingInput(rawRequestedLevel, capability.defaultThinkingLevel);
  const clampedThinkingLevel: 'low' | 'medium' | 'high' =
    normalizedInput === 'high'
      ? 'high'
      : normalizedInput === 'medium'
        ? 'medium'
        : 'low';

  // Strictly forbid thinkingBudget / thinking_budget alongside or instead of thinkingLevel
  delete nextConfig.thinking_budget;
  delete nextConfig.thinkingBudget;
  delete existingThinkingConfig.thinking_budget;
  delete existingThinkingConfig.thinkingBudget;

  const sdkThinkingLevel = toSdkThinkingLevel(model, clampedThinkingLevel);
  nextConfig.thinkingConfig = {
    ...existingThinkingConfig,
    thinkingLevel: sdkThinkingLevel,
  };

  if (capability.stripSamplingParams) {
    delete nextConfig.temperature;
    delete nextConfig.topP;
    delete nextConfig.topK;
  }

  delete nextConfig.__aiTask;
  delete nextConfig.__highDetailVideo;

  const resolvedLocation =
    (typeof options?.location === 'string' ? options.location.trim() : '') ||
    (process.env.GOOGLE_CLOUD_LOCATION || '').trim() ||
    capability.defaultLocation;

  return {
    model,
    thinkingLevel: clampedThinkingLevel,
    sdkThinkingLevel,
    location: resolvedLocation,
    config: nextConfig,
  };
}

/**
 * Resolves the 3-tier routing plan and fallback cascade for a given task and routing profile.
 */
export function resolveTaskTierAndCascade(
  task: AiRouterTask = 'general',
  options: ResolveTaskRouteOptions = {}
): TaskRouteResolution {
  const ctx = getActiveAiRouterContext();
  const deepReasoning = Boolean(options.deepReasoning ?? ctx.deepReasoning);
  const { provider: effectiveProvider, usedByok } = resolveEffectiveProviderAndKey({
    provider: options.provider,
    byokApiKey: options.byokApiKey,
  });
  const routingProfile: AiRoutingProfile =
    options.routingProfile ??
    resolveActiveAiRoutingProfile({
      provider: options.provider,
      byokApiKey: options.byokApiKey,
      vertexPowerMode: options.vertexPowerMode,
    });

  // Strictly enforce Vertex AI model policy whenever routing to Vertex AI (even when vertexPowerMode is toggled off):
  // ONLY `gemini-3.8-flash` and `gemini-4-hydrogen` — NEVER `gemini-3.5-flash-lite`.
  const isStrictVertexTarget =
    routingProfile === 'vertex_power' || (!usedByok && effectiveProvider === 'vertex_ai');

  const requestedOverride = options.reasoningOverride
    ? normalizeThinkingInput(options.reasoningOverride, 'low')
    : null;

  // Explicit fast interactive path (`reasoningOverride: 'minimal'`):
  // Always prioritize Flash at its lowest supported thinking level ('low' on gemini-3.8-flash)
  // so interactive UI modals respond quickly without HTTP 400 INVALID_ARGUMENT errors.
  // On Vertex AI, stay strictly on `gemini-3.8-flash` -> `gemini-4-hydrogen` and never use `gemini-3.5-flash-lite`.
  if (requestedOverride === 'minimal' && !TIER_1_HEAVY_TASKS.has(task)) {
    const cascade: CascadeStep[] = isStrictVertexTarget
      ? [
          { model: TIER_2_CREATIVE_MODEL, thinkingLevel: 'low' },
          { model: TIER_1_HEAVY_MODEL, thinkingLevel: 'low' },
        ]
      : [
          { model: TIER_2_CREATIVE_MODEL, thinkingLevel: 'low' },
          { model: TIER_1_HEAVY_MODEL, thinkingLevel: 'low' },
          { model: TIER_3_UTILITY_MODEL, thinkingLevel: 'minimal' },
        ];
    return {
      task,
      tier: 'creative',
      routingProfile,
      creativeFast: true,
      primaryModel: TIER_2_CREATIVE_MODEL,
      primaryThinking: 'low',
      cascade,
    };
  }

  // Fast structured JSON compilation / brief questions path ('structure-compile' or explicit gemini-3.1-flash-lite override):
  // Routes to gemini-3.1-flash-lite (low thinking) with gemini-3.8-flash -> gemini-4-hydrogen fallback.
  if (
    options.modelOverride === FAST_STRUCTURED_LITE_MODEL ||
    task === 'structure-compile'
  ) {
    const cascade: CascadeStep[] = [
      { model: FAST_STRUCTURED_LITE_MODEL, thinkingLevel: 'low' },
      { model: TIER_2_CREATIVE_MODEL, thinkingLevel: 'low' },
      { model: TIER_1_HEAVY_MODEL, thinkingLevel: 'low' },
    ];
    return {
      task,
      tier: 'creative',
      routingProfile,
      creativeFast: true,
      primaryModel: FAST_STRUCTURED_LITE_MODEL,
      primaryThinking: 'low',
      cascade,
    };
  }

  // Dedicated low-latency interactive Flash paths ('hook-rank', 'slot-suggestions', 'script-critic'):
  // Always stay on Vertex AI gemini-3.8-flash (low thinking) with gemini-4-hydrogen fallback
  // even when vertex_power is active, keeping interactive slot suggestions & critic passes crisp.
  if (
    task === 'hook-rank' ||
    task === 'slot-suggestions' ||
    task === 'script-critic'
  ) {
    const cascade: CascadeStep[] = [
      { model: TIER_2_CREATIVE_MODEL, thinkingLevel: 'low' },
      { model: TIER_1_HEAVY_MODEL, thinkingLevel: 'low' },
    ];
    return {
      task,
      tier: 'creative',
      routingProfile,
      creativeFast: true,
      primaryModel: TIER_2_CREATIVE_MODEL,
      primaryThinking: 'low',
      cascade,
    };
  }

  if (routingProfile === 'vertex_power') {
    if (TIER_1_HEAVY_TASKS.has(task)) {
      const cascade: CascadeStep[] = [
        { model: TIER_1_HEAVY_MODEL, thinkingLevel: 'high' },
        { model: TIER_2_CREATIVE_MODEL, thinkingLevel: 'medium' },
      ];
      return {
        task,
        tier: 'heavy',
        routingProfile,
        primaryModel: TIER_1_HEAVY_MODEL,
        primaryThinking: 'high',
        cascade,
      };
    }

    if (TIER_3_UTILITY_TASKS.has(task)) {
      const cascade: CascadeStep[] = [
        { model: TIER_2_CREATIVE_MODEL, thinkingLevel: 'low' },
        { model: TIER_1_HEAVY_MODEL, thinkingLevel: 'low' },
      ];
      return {
        task,
        tier: 'utility',
        routingProfile,
        primaryModel: TIER_2_CREATIVE_MODEL,
        primaryThinking: 'low',
        cascade,
      };
    }

    if (GLOBAL_AGENT_CHAT_TASKS.has(task)) {
      const primaryThinking: AiThinkingLevelInput = deepReasoning
        ? 'high'
        : requestedOverride === 'medium' || requestedOverride === 'high'
          ? requestedOverride
          : 'low';
      const cascade: CascadeStep[] = [
        { model: TIER_1_HEAVY_MODEL, thinkingLevel: primaryThinking },
        { model: FAST_STRUCTURED_LITE_MODEL, thinkingLevel: 'low' },
      ];
      return {
        task,
        tier: 'creative',
        routingProfile,
        creativeFast: primaryThinking === 'low',
        primaryModel: TIER_1_HEAVY_MODEL,
        primaryThinking,
        cascade,
      };
    }

    const isLightIdeation = TIER_2_LIGHT_IDEATION_TASKS.has(task);
    const primaryThinking: AiThinkingLevelInput = isLightIdeation ? 'low' : 'medium';
    const cascade: CascadeStep[] = [
      { model: TIER_1_HEAVY_MODEL, thinkingLevel: primaryThinking },
      { model: TIER_2_CREATIVE_MODEL, thinkingLevel: primaryThinking },
    ];
    return {
      task,
      tier: 'creative',
      routingProfile,
      creativeFast: isLightIdeation,
      primaryModel: TIER_1_HEAVY_MODEL,
      primaryThinking,
      cascade,
    };
  }

  // Vertex AI with vertexPowerMode OFF still stays strictly on gemini-3.8-flash & gemini-4-hydrogen
  if (isStrictVertexTarget) {
    if (TIER_1_HEAVY_TASKS.has(task)) {
      let primaryThinking: AiThinkingLevelInput = task === 'director-polish' ? 'medium' : 'low';
      if (deepReasoning) {
        const requested = normalizeThinkingInput(options.reasoningOverride, 'medium');
        primaryThinking = requested === 'high' ? 'high' : 'medium';
      }
      const cascade: CascadeStep[] = [
        { model: TIER_1_HEAVY_MODEL, thinkingLevel: primaryThinking },
        { model: TIER_2_CREATIVE_MODEL, thinkingLevel: 'medium' },
      ];
      return {
        task,
        tier: 'heavy',
        routingProfile,
        primaryModel: TIER_1_HEAVY_MODEL,
        primaryThinking,
        cascade,
      };
    }

    if (TIER_3_UTILITY_TASKS.has(task)) {
      const cascade: CascadeStep[] = [
        { model: TIER_2_CREATIVE_MODEL, thinkingLevel: 'low' },
        { model: TIER_1_HEAVY_MODEL, thinkingLevel: 'low' },
      ];
      return {
        task,
        tier: 'utility',
        routingProfile,
        primaryModel: TIER_2_CREATIVE_MODEL,
        primaryThinking: 'low',
        cascade,
      };
    }

    const isLightIdeation = TIER_2_LIGHT_IDEATION_TASKS.has(task);
    const primaryThinking: AiThinkingLevelInput = isLightIdeation ? 'low' : 'medium';
    const cascade: CascadeStep[] = [
      { model: TIER_2_CREATIVE_MODEL, thinkingLevel: primaryThinking },
      { model: TIER_1_HEAVY_MODEL, thinkingLevel: 'low' },
    ];
    return {
      task,
      tier: 'creative',
      routingProfile,
      creativeFast: isLightIdeation,
      primaryModel: TIER_2_CREATIVE_MODEL,
      primaryThinking,
      cascade,
    };
  }

  // Lean Prompt A routing (AI Studio / personal BYOK)
  if (TIER_1_HEAVY_TASKS.has(task)) {
    // Tier 1 (heavy -> primary gemini-4-hydrogen)
    // Explicitly 'low' by default (except 'director-polish' which runs 'medium' on lean);
    // escalates to 'medium' or 'high' when Deep Reasoning is enabled.
    let primaryThinking: AiThinkingLevelInput = task === 'director-polish' ? 'medium' : 'low';
    if (deepReasoning) {
      const requested = normalizeThinkingInput(options.reasoningOverride, 'medium');
      primaryThinking = requested === 'high' ? 'high' : 'medium';
    }

    const cascade: CascadeStep[] = [
      { model: TIER_1_HEAVY_MODEL, thinkingLevel: primaryThinking },
      { model: TIER_2_CREATIVE_MODEL, thinkingLevel: 'medium' },
      { model: TIER_3_UTILITY_MODEL, thinkingLevel: 'low' },
    ];

    return {
      task,
      tier: 'heavy',
      routingProfile,
      primaryModel: TIER_1_HEAVY_MODEL,
      primaryThinking,
      cascade,
    };
  }

  if (TIER_3_UTILITY_TASKS.has(task)) {
    // Tier 3 (utility -> primary gemini-3.5-flash-lite)
    // Strictly invisible mechanical plumbing only
    const cascade: CascadeStep[] = [
      { model: TIER_3_UTILITY_MODEL, thinkingLevel: 'minimal' },
      { model: TIER_2_CREATIVE_MODEL, thinkingLevel: 'low' },
    ];

    return {
      task,
      tier: 'utility',
      routingProfile,
      primaryModel: TIER_3_UTILITY_MODEL,
      primaryThinking: 'minimal',
      cascade,
    };
  }

  // Tier 2 (creative -> primary gemini-3.8-flash)
  // 'medium' for creative writing (Scripts, Stories, Carousels, Copilot chat, Brainstorm Interviews, Flop Rescue)
  // 'low' for lighter ideation (Sparks, Hook Battle, Daily Pulse)
  const isLightIdeation = TIER_2_LIGHT_IDEATION_TASKS.has(task);
  const primaryThinking: AiThinkingLevelInput = isLightIdeation ? 'low' : 'medium';

  const cascade: CascadeStep[] = [
    { model: TIER_2_CREATIVE_MODEL, thinkingLevel: primaryThinking },
    { model: TIER_1_HEAVY_MODEL, thinkingLevel: 'low' },
    { model: TIER_3_UTILITY_MODEL, thinkingLevel: 'low' },
  ];

  return {
    task,
    tier: 'creative',
    routingProfile,
    creativeFast: isLightIdeation,
    primaryModel: TIER_2_CREATIVE_MODEL,
    primaryThinking,
    cascade,
  };
}

/**
 * Maps normalized thinking level to the `@google/genai` `ThinkingLevel` enum value,
 * enforcing strict model-specific constraints:
 * ONLY `gemini-3.5-flash-lite` supports `ThinkingLevel.MINIMAL`.
 * Both `gemini-4-hydrogen` and `gemini-3.8-flash` reject `MINIMAL` with HTTP 400 (`INVALID_ARGUMENT`)
 * on Vertex AI and AI Studio, so `'minimal'` is clamped to `ThinkingLevel.LOW` for those models.
 */
export function toSdkThinkingLevel(
  model: AiRouterModel | string,
  level: AiThinkingLevelInput
): ThinkingLevel {
  if (level === 'high') {
    return ThinkingLevel.HIGH;
  }
  if (level === 'medium') {
    return ThinkingLevel.MEDIUM;
  }
  if (level === 'minimal' && model === TIER_3_UTILITY_MODEL) {
    return ThinkingLevel.MINIMAL ?? ThinkingLevel.LOW;
  }
  return ThinkingLevel.LOW;
}

export const DIRECTOR_QUALITY_GATE_TASKS = new Set<AiRouterTask>([
  'script-generate',
  'script-revise',
  'script-from-chat',
  'rewrite-beat',
  'hook-battle',
  'text-hooks',
  'carousel',
  'ideas',
  'ig-stories',
  'banger-remix',
  'director-polish',
]);

export function shouldAttachDirectorQualityGate(task: AiRouterTask = 'general'): boolean {
  return DIRECTOR_QUALITY_GATE_TASKS.has(task);
}

/**
 * Static, zero-round-trip Creative Director quality checklist appended to the cacheable prefix
 * ONLY for creative generation tasks. Never includes volatile timestamps or IDs.
 */
export function buildDirectorQualityGatePrefix(): string {
  return [
    '=== DIRECTOR QUALITY GATE (SELF-CHECK BEFORE OUTPUTTING) ===',
    '- Eliminate generic AI throat-clearing and cliches ("Have you ever wondered", "In today\'s fast-paced world", "Game-changer", "Unlock your potential", "Here\'s why").',
    '- Enforce active Voice DNA cadence, tone, and banned-phrase exclusions strictly across spoken lines and captions.',
    '- Cross-check Creator Brain Memory (Proven Patterns + Avoid List) and Active Camera Gear so every shot cue, lens move, and pacing beat fits the creator\'s real gear and winning patterns.',
    '- Verify tight narrative tension, sharp visual contrast in the first 3 seconds, and specific concrete proof rather than vague advice.',
    '=== END DIRECTOR QUALITY GATE ===',
  ].join('\n');
}

export interface PrefixCacheBlockInput {
  staticSystemInstruction?: string;
  creatorProfileBlock?: string;
  voiceDnaBlock?: string;
  creatorMemoryBlock?: string;
  directorQualityGateBlock?: string;
  dynamicInstructions?: string;
}

/**
 * Prefix-cache optimization: always places static system instructions, creator profile,
 * Voice DNA, Creator Brain memory, and static Director Quality Gate at the VERY BEGINNING
 * of every prompt/systemInstruction so Gemini's implicit context caching stays hot across repeat turns.
 */
export function buildPrefixCachedSystemInstruction(input: PrefixCacheBlockInput): string {
  const orderedBlocks = [
    input.staticSystemInstruction?.trim(),
    input.creatorProfileBlock?.trim(),
    input.voiceDnaBlock?.trim(),
    input.creatorMemoryBlock?.trim(),
    input.directorQualityGateBlock?.trim(),
    input.dynamicInstructions?.trim(),
  ].filter((block): block is string => Boolean(block && block.length > 0));

  return orderedBlocks.join('\n\n');
}

function hasMultimodalVideoPayload(contents: unknown): boolean {
  if (!contents) return false;
  try {
    const serialized = typeof contents === 'string' ? contents : JSON.stringify(contents);
    return /"mimeType"\s*:\s*"video\//i.test(serialized);
  } catch {
    return false;
  }
}

export interface SanitizeModelConfigOptions {
  model: AiRouterModel;
  thinkingLevel: AiThinkingLevelInput;
  rawConfig?: Record<string, unknown>;
  task?: AiRouterTask;
  routingProfile?: AiRoutingProfile;
  highDetailVideo?: boolean;
  hasVideoPayload?: boolean;
  prefixBlocks?: {
    staticSystemPrefix?: string;
    creatorProfilePrefix?: string;
    voiceDnaPrefix?: string;
    creatorMemoryPrefix?: string;
    directorQualityGateBlock?: string;
  };
}

export interface VideoSamplingStrategy {
  fps: 1 | 2 | 3;
  mediaResolution: 'MEDIA_RESOLUTION_HIGH' | 'MEDIA_RESOLUTION_LOW';
}

/**
 * Resolves optimal Gemini video sampling FPS and mediaResolution without
 * relaxing any Vertex inline payload guards (<= 12 MB / 19.2 MB encoded):
 * - Clips <= 30s on `vertex_power` or High Detail ON -> 3 fps + MEDIA_RESOLUTION_HIGH
 * - Clips 31–60s on `vertex_power` or High Detail ON -> 2 fps + MEDIA_RESOLUTION_HIGH
 * - Longer clips (> 60s) -> 1 fps (HIGH on vertex_power/highDetail, else LOW)
 * - Lean mode with High Detail OFF -> 1 fps + MEDIA_RESOLUTION_LOW
 */
export function resolveVideoSamplingStrategy(params: {
  durationSec?: number | null;
  routingProfile?: AiRoutingProfile;
  highDetail?: boolean;
}): VideoSamplingStrategy {
  const dur = Number(params.durationSec || 0);
  const boost = params.routingProfile === 'vertex_power' || params.highDetail === true;
  if (!boost) {
    return { fps: 1, mediaResolution: 'MEDIA_RESOLUTION_LOW' };
  }
  if (dur <= 0 || dur <= 30) {
    return { fps: 3, mediaResolution: 'MEDIA_RESOLUTION_HIGH' };
  }
  if (dur <= 60) {
    return { fps: 2, mediaResolution: 'MEDIA_RESOLUTION_HIGH' };
  }
  return { fps: 1, mediaResolution: 'MEDIA_RESOLUTION_HIGH' };
}

/**
 * Enforces strict model parameter discipline:
 * 1. Always sets `thinkingConfig: { thinkingLevel }` (never legacy `thinking_budget` / `thinkingBudget`).
 * 2. Strips custom `temperature`, `topP`, and `topK` sampling parameters when model is `gemini-4-hydrogen`.
 * 3. Sets `mediaResolution: "MEDIA_RESOLUTION_HIGH"` on `vertex_power` video requests and `"MEDIA_RESOLUTION_LOW"` by default on `lean`.
 * 4. Prepends static prefix-cache blocks to `systemInstruction` when provided.
 */
export function buildSanitizedModelConfig(
  options: SanitizeModelConfigOptions
): Record<string, unknown> {
  const isVertexManagedModel =
    options.model === TIER_1_HEAVY_MODEL ||
    options.model === TIER_2_CREATIVE_MODEL ||
    String(options.model).startsWith('gemini-4-') ||
    String(options.model).startsWith('gemini-3.8-');

  let nextConfig: Record<string, unknown>;
  if (isVertexManagedModel) {
    const sanitized = sanitizeVertexRequest(options.model, options.rawConfig, {
      thinkingLevel: options.thinkingLevel,
    });
    nextConfig = sanitized.config;
  } else {
    nextConfig = {
      ...(options.rawConfig || {}),
    };
    // Strip any legacy thinking_budget / thinkingBudget fields
    delete nextConfig.thinking_budget;
    delete nextConfig.thinkingBudget;

    const existingThinkingConfig =
      nextConfig.thinkingConfig && typeof nextConfig.thinkingConfig === 'object'
        ? { ...(nextConfig.thinkingConfig as Record<string, unknown>) }
        : {};
    delete existingThinkingConfig.thinking_budget;
    delete existingThinkingConfig.thinkingBudget;

    nextConfig.thinkingConfig = {
      ...existingThinkingConfig,
      thinkingLevel: toSdkThinkingLevel(options.model, options.thinkingLevel),
    };
  }

  // Enforce per-task maxOutputTokens cap (generous on vertex_power so HIGH/MEDIUM thinking never truncates JSON/scripts)
  const effectiveProfile = options.routingProfile ?? 'lean';
  const taskName = options.task || 'general';
  const taskMaxTokens = resolveMaxOutputTokensForTask(taskName, effectiveProfile);
  const requestedMax = Number(nextConfig.maxOutputTokens);
  if (Number.isFinite(requestedMax) && requestedMax > 0) {
    if (taskName === 'json-cleanup') {
      // Allow self-repair passes to scale up to the original structured payload's output budget
      nextConfig.maxOutputTokens = Math.min(Math.max(Math.round(requestedMax), taskMaxTokens), 12288);
    } else if (
      taskName === 'script-generate' ||
      taskName === 'script-revise' ||
      taskName === 'script-from-chat'
    ) {
      // Never starve full-script structured JSON (thinking + multi-beat output requires >= 8192)
      nextConfig.maxOutputTokens = Math.min(
        Math.max(Math.round(requestedMax), taskMaxTokens, 8192),
        12288
      );
    } else if (
      effectiveProfile === 'vertex_power' &&
      !TIER_3_UTILITY_TASKS.has(taskName) &&
      requestedMax > 128
    ) {
      nextConfig.maxOutputTokens = Math.max(Math.round(requestedMax), taskMaxTokens);
    } else {
      nextConfig.maxOutputTokens = Math.min(Math.round(requestedMax), taskMaxTokens);
    }
  } else {
    nextConfig.maxOutputTokens = taskMaxTokens;
  }

  // Enforce mediaResolution shield on video requests
  const isVideoTask =
    options.task === 'video-analyze' || Boolean(options.hasVideoPayload);
  if (isVideoTask) {
    const requestedRes = nextConfig.mediaResolution;
    if (
      effectiveProfile === 'vertex_power' ||
      options.highDetailVideo ||
      requestedRes === 'MEDIA_RESOLUTION_HIGH'
    ) {
      nextConfig.mediaResolution = 'MEDIA_RESOLUTION_HIGH';
    } else {
      nextConfig.mediaResolution = 'MEDIA_RESOLUTION_LOW';
    }
  }

  // Ensure static system prefixes are at the very beginning of systemInstruction without duplication
  if (options.prefixBlocks && !nextConfig.__skipCreatorContext) {
    const existingSys =
      typeof nextConfig.systemInstruction === 'string'
        ? nextConfig.systemInstruction
        : '';
    const alreadyContainsBlock = (block?: string): boolean => {
      const trimmed = typeof block === 'string' ? block.trim() : '';
      if (!trimmed || !existingSys) return false;
      if (existingSys.includes(trimmed)) return true;
      const firstLine = trimmed.split('\n').map((l) => l.trim()).find((l) => l.length >= 24);
      if (firstLine && existingSys.includes(firstLine)) return true;
      return false;
    };

    const combined = buildPrefixCachedSystemInstruction({
      staticSystemInstruction: alreadyContainsBlock(options.prefixBlocks.staticSystemPrefix)
        ? undefined
        : options.prefixBlocks.staticSystemPrefix,
      creatorProfileBlock: alreadyContainsBlock(options.prefixBlocks.creatorProfilePrefix)
        ? undefined
        : options.prefixBlocks.creatorProfilePrefix,
      voiceDnaBlock: alreadyContainsBlock(options.prefixBlocks.voiceDnaPrefix)
        ? undefined
        : options.prefixBlocks.voiceDnaPrefix,
      creatorMemoryBlock: alreadyContainsBlock(options.prefixBlocks.creatorMemoryPrefix)
        ? undefined
        : options.prefixBlocks.creatorMemoryPrefix,
      directorQualityGateBlock: alreadyContainsBlock(options.prefixBlocks.directorQualityGateBlock)
        ? undefined
        : options.prefixBlocks.directorQualityGateBlock,
      dynamicInstructions: existingSys,
    });
    if (combined) {
      nextConfig.systemInstruction = combined;
    }
  }
  delete nextConfig.__skipCreatorContext;

  return nextConfig;
}

/**
 * In-memory per-model cooldown circuit breaker isolated between the shared server
 * key pool (`shared`) and each user's BYOK key (`byok:<hash>`).
 */
export class ModelCooldownTracker {
  private readonly cooldowns = new Map<string, number>();
  private readonly defaultCooldownMs: number;

  constructor(defaultCooldownMs = DEFAULT_MODEL_COOLDOWN_MS) {
    this.defaultCooldownMs = Math.max(45_000, Math.min(60_000, defaultCooldownMs));
  }

  static getKeyScope(byokApiKey?: string | null): string {
    const trimmed = typeof byokApiKey === 'string' ? byokApiKey.trim() : '';
    if (!trimmed) return 'shared';
    const digest = crypto.createHash('sha256').update(trimmed).digest('hex').slice(0, 12);
    return `byok:${digest}`;
  }

  private toBucketKey(scope: string, model: string): string {
    return `${scope}::${model}`;
  }

  isCoolingDown(scope: string, model: string, now = Date.now()): boolean {
    const key = this.toBucketKey(scope, model);
    const until = this.cooldowns.get(key);
    if (!until) return false;
    if (until <= now) {
      this.cooldowns.delete(key);
      return false;
    }
    return true;
  }

  getRemainingCooldownMs(scope: string, model: string, now = Date.now()): number {
    const key = this.toBucketKey(scope, model);
    const until = this.cooldowns.get(key) ?? 0;
    return Math.max(0, until - now);
  }

  markRateLimited(
    scope: string,
    model: string,
    cooldownMs = this.defaultCooldownMs,
    now = Date.now()
  ): void {
    const clamped = Math.max(45_000, Math.min(60_000, cooldownMs));
    this.cooldowns.set(this.toBucketKey(scope, model), now + clamped);
  }

  clear(scope?: string, model?: string): void {
    if (!scope) {
      this.cooldowns.clear();
      return;
    }
    if (model) {
      this.cooldowns.delete(this.toBucketKey(scope, model));
      return;
    }
    const prefix = `${scope}::`;
    for (const k of this.cooldowns.keys()) {
      if (k.startsWith(prefix)) {
        this.cooldowns.delete(k);
      }
    }
  }
}

export const globalModelCooldownTracker = new ModelCooldownTracker(DEFAULT_MODEL_COOLDOWN_MS);

export interface UpstreamErrorInfo {
  statusCode: number | null;
  grpcStatus: string | null;
  rawMessage: string;
  cleanSummary: string;
  isAuthOrConfigError: boolean;
  isBillingSpendCapError: boolean;
}

function scrubSecretFragments(text: string): string {
  return text
    .replace(/AIza[0-9A-Za-z_-]{16,}/g, '[REDACTED_KEY]')
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED_KEY]')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractUpstreamErrorInfo(err: unknown): UpstreamErrorInfo {
  const rawMessage = String((err as any)?.message || err || 'AI request failed.');
  let parsedMessage = rawMessage;
  let statusCode: number | null = null;
  let grpcStatus: string | null = null;

  const candidateCodes = [
    (err as any)?.status,
    (err as any)?.statusCode,
    (err as any)?.code,
    (err as any)?.response?.status,
  ];
  for (const cand of candidateCodes) {
    const n = Number(cand);
    if (Number.isInteger(n) && n >= 400 && n <= 599) {
      statusCode = n;
      break;
    }
    if (typeof cand === 'string' && !grpcStatus && /^[A-Z_]+$/.test(cand.trim())) {
      grpcStatus = cand.trim();
    }
  }

  // Extract structured JSON error fields when SDK embeds JSON inside err.message
  const jsonStart = rawMessage.indexOf('{');
  if (jsonStart >= 0) {
    try {
      const parsed = JSON.parse(rawMessage.slice(jsonStart)) as {
        error?: { code?: number; status?: string; message?: string };
      };
      if (parsed?.error) {
        if (typeof parsed.error.message === 'string' && parsed.error.message.trim()) {
          parsedMessage = parsed.error.message.trim();
        }
        if (
          statusCode === null &&
          typeof parsed.error.code === 'number' &&
          parsed.error.code >= 400 &&
          parsed.error.code <= 599
        ) {
          statusCode = parsed.error.code;
        }
        if (!grpcStatus && typeof parsed.error.status === 'string' && parsed.error.status.trim()) {
          grpcStatus = parsed.error.status.trim();
        }
      }
    } catch {
      // rawMessage is not trailing JSON
    }
  }

  if (!grpcStatus) {
    const grpcMatch = rawMessage.match(
      /\b(INVALID_ARGUMENT|FAILED_PRECONDITION|UNAUTHENTICATED|PERMISSION_DENIED|NOT_FOUND|RESOURCE_EXHAUSTED|UNAVAILABLE|DEADLINE_EXCEEDED)\b/
    );
    if (grpcMatch) {
      grpcStatus = grpcMatch[1];
    }
  }

  if (statusCode === null) {
    const httpMatch =
      rawMessage.match(/\b(?:http|status|code)\s*[:=]?\s*(400|401|403|404|429|500|502|503|504)\b/i) ??
      rawMessage.match(/^\[?(400|401|403|404|429|500|502|503|504)\b/);
    if (httpMatch) {
      statusCode = Number(httpMatch[1]);
    } else if (grpcStatus === 'INVALID_ARGUMENT' || grpcStatus === 'FAILED_PRECONDITION') {
      statusCode = 400;
    } else if (grpcStatus === 'UNAUTHENTICATED') {
      statusCode = 401;
    } else if (grpcStatus === 'PERMISSION_DENIED') {
      statusCode = 403;
    } else if (grpcStatus === 'NOT_FOUND') {
      statusCode = 404;
    } else if (grpcStatus === 'RESOURCE_EXHAUSTED') {
      statusCode = 429;
    } else if (grpcStatus === 'UNAVAILABLE') {
      statusCode = 503;
    } else if (grpcStatus === 'DEADLINE_EXCEEDED') {
      statusCode = 504;
    }
  }

  const isAuthOrConfigStatus =
    statusCode === 400 || statusCode === 401 || statusCode === 403 || statusCode === 404;
  const isAuthOrConfigGrpc =
    grpcStatus === 'INVALID_ARGUMENT' ||
    grpcStatus === 'FAILED_PRECONDITION' ||
    grpcStatus === 'UNAUTHENTICATED' ||
    grpcStatus === 'PERMISSION_DENIED' ||
    grpcStatus === 'NOT_FOUND';
  const isAuthOrConfigText =
    /API_KEY_INVALID|invalid api key|PERMISSION_DENIED|UNAUTHENTICATED|INVALID_ARGUMENT|NOT_FOUND|billing account|billing has not been enabled|has not been used in project|is disabled|Vertex AI API has not been used|could not load the default credentials|Could not refresh access token|invalid_grant|GOOGLE_CLOUD_PROJECT|GOOGLE_VERTEX_CREDENTIALS_JSON/i.test(
      rawMessage
    );

  const isBillingSpendCapError =
    /exceeded its monthly spending cap|monthly spending cap|project spend cap|ai\.studio\/spend/i.test(
      rawMessage
    );

  const isExplicitRateOrOverload =
    statusCode === 429 ||
    statusCode === 503 ||
    grpcStatus === 'RESOURCE_EXHAUSTED' ||
    grpcStatus === 'UNAVAILABLE';

  const isAuthOrConfigError =
    !isExplicitRateOrOverload &&
    (isAuthOrConfigStatus || isAuthOrConfigGrpc || isAuthOrConfigText);

  const scrubbed = scrubSecretFragments(parsedMessage);
  const cleanSummary = scrubbed.length > 280 ? `${scrubbed.slice(0, 277)}...` : scrubbed;

  return {
    statusCode,
    grpcStatus,
    rawMessage,
    cleanSummary,
    isAuthOrConfigError,
    isBillingSpendCapError,
  };
}

export function isRateLimitOrTransientOverloadError(err: unknown): {
  is429: boolean;
  isTransient503: boolean;
  shouldCascade: boolean;
  statusCode: number | null;
} {
  const info = extractUpstreamErrorInfo(err);
  if (info.isAuthOrConfigError) {
    return {
      is429: false,
      isTransient503: false,
      shouldCascade: false,
      statusCode: info.statusCode,
    };
  }

  if (info.isBillingSpendCapError) {
    // Project-wide spend cap applies across every model on the project — stop immediately instead of cascading
    return {
      is429: true,
      isTransient503: false,
      shouldCascade: false,
      statusCode: info.statusCode ?? 429,
    };
  }

  const is429 =
    info.statusCode === 429 ||
    info.grpcStatus === 'RESOURCE_EXHAUSTED' ||
    /\b429\b|\bRESOURCE_EXHAUSTED\b|rate.?limit|too many requests|free-tier quota/i.test(
      info.rawMessage
    );
  const isTransient503 =
    info.statusCode === 503 ||
    info.grpcStatus === 'UNAVAILABLE' ||
    /\b503\b|\bUNAVAILABLE\b|model is overloaded|temporarily unavailable|high demand/i.test(
      info.rawMessage
    );

  return {
    is429,
    isTransient503,
    shouldCascade: is429 || isTransient503,
    statusCode: info.statusCode,
  };
}

export type TransientFailoverReason =
  | 'timeout_504'
  | 'transient_503'
  | 'rate_limit_429'
  | 'abort_timeout'
  | null;

/**
 * Classifies whether an upstream model failure is safe for a single fast-tier failover
 * (504 DEADLINE_EXCEEDED, 503 UNAVAILABLE, 429 RESOURCE_EXHAUSTED, or server-side timeout/AbortError).
 * Strictly returns `shouldFailover: false` for 400 INVALID_ARGUMENT, 401/403/404 auth/config errors,
 * billing spend caps, and caller-initiated aborts so bad requests are never silently swallowed.
 */
export function isTransientFailoverError(
  err: unknown,
  options?: { callerAborted?: boolean }
): {
  shouldFailover: boolean;
  reason: TransientFailoverReason;
  statusCode: number | null;
} {
  if (options?.callerAborted) {
    return { shouldFailover: false, reason: null, statusCode: null };
  }

  const info = extractUpstreamErrorInfo(err);
  if (
    info.isAuthOrConfigError ||
    info.isBillingSpendCapError ||
    info.statusCode === 400 ||
    info.statusCode === 401 ||
    info.statusCode === 403 ||
    info.statusCode === 404 ||
    info.grpcStatus === 'INVALID_ARGUMENT' ||
    info.grpcStatus === 'FAILED_PRECONDITION'
  ) {
    return { shouldFailover: false, reason: null, statusCode: info.statusCode };
  }

  const errObj = err && typeof err === 'object' ? (err as Record<string, unknown>) : null;
  const isTimeout504 =
    info.statusCode === 504 ||
    info.grpcStatus === 'DEADLINE_EXCEEDED' ||
    errObj?.code === 'VERTEX_TIMEOUT' ||
    errObj?.__abortSource === 'server-vertex-timeout' ||
    /\b504\b|\bDEADLINE_EXCEEDED\b|timed out/i.test(info.rawMessage);
  if (isTimeout504) {
    return { shouldFailover: true, reason: 'timeout_504', statusCode: info.statusCode ?? 504 };
  }

  const isAbortTimeout =
    errObj?.name === 'AbortError' || /this operation was aborted/i.test(info.rawMessage);
  if (isAbortTimeout) {
    return { shouldFailover: true, reason: 'abort_timeout', statusCode: info.statusCode ?? 504 };
  }

  const isTransient503 =
    info.statusCode === 503 ||
    info.grpcStatus === 'UNAVAILABLE' ||
    /\b503\b|\bUNAVAILABLE\b|model is overloaded|temporarily unavailable|high demand/i.test(
      info.rawMessage
    );
  if (isTransient503) {
    return { shouldFailover: true, reason: 'transient_503', statusCode: 503 };
  }

  const is429 =
    info.statusCode === 429 ||
    info.grpcStatus === 'RESOURCE_EXHAUSTED' ||
    /\b429\b|\bRESOURCE_EXHAUSTED\b|rate.?limit|too many requests|free-tier quota/i.test(
      info.rawMessage
    );
  if (is429) {
    return { shouldFailover: true, reason: 'rate_limit_429', statusCode: 429 };
  }

  return { shouldFailover: false, reason: null, statusCode: info.statusCode };
}

export class AllModelsExhaustedError extends Error {
  readonly status = 429;
  readonly code = 429;
  readonly attemptedModels: string[];

  constructor(attemptedModels: string[], message = USER_FRIENDLY_EXHAUSTED_MESSAGE) {
    super(message);
    this.name = 'AllModelsExhaustedError';
    this.attemptedModels = attemptedModels;
  }
}

export function formatAdminDiagnosticError(err: unknown): {
  code: number | null;
  summary: string;
} {
  const info = extractUpstreamErrorInfo(err);
  const prefix = info.statusCode ? `HTTP ${info.statusCode}: ` : '';
  const summary = info.cleanSummary.startsWith('HTTP ')
    ? info.cleanSummary
    : `${prefix}${info.cleanSummary}`;
  return {
    code: info.statusCode,
    summary,
  };
}

export interface AttachedAiDiagnostic {
  status: number | null;
  model?: string;
  location?: string;
  provider?: AiProviderMode;
  googleMessage?: string;
}

export function extractAttachedAiDiagnostic(err: unknown): AttachedAiDiagnostic | null {
  if (!err || typeof err !== 'object') return null;
  const diag = (err as Record<string, unknown>).__aiDiagnostic;
  if (!diag || typeof diag !== 'object') return null;
  return diag as AttachedAiDiagnostic;
}

/**
 * Sanitizes any AI error message for creator-facing responses so credentials/secrets never leak,
 * while surfacing actionable, safe diagnostics (HTTP status, model ID, location, short upstream message)
 * for HTTP 400 / 404 errors instead of blind generic messages.
 */
export function sanitizeAiErrorMessageForUi(err: unknown): string {
  if (err instanceof AllModelsExhaustedError) {
    return USER_FRIENDLY_EXHAUSTED_MESSAGE;
  }
  const check = isRateLimitOrTransientOverloadError(err);
  if (check.is429 || check.isTransient503) {
    return USER_FRIENDLY_EXHAUSTED_MESSAGE;
  }
  const info = extractUpstreamErrorInfo(err);
  const attached = extractAttachedAiDiagnostic(err);
  const statusLabel = attached?.status ?? info.statusCode;
  const ctxParts = [
    statusLabel ? `HTTP ${statusLabel}` : null,
    attached?.model || null,
    attached?.location ? `@ ${attached.location}` : null,
  ].filter(Boolean);
  const ctxTag = ctxParts.length > 0 ? ` (${ctxParts.join(', ')})` : '';
  const safeReason = scrubSecretFragments(attached?.googleMessage || info.cleanSummary || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);

  if (info.isAuthOrConfigError) {
    if (
      info.statusCode === 401 ||
      info.statusCode === 403 ||
      /API_KEY_INVALID|PERMISSION_DENIED|UNAUTHENTICATED|billing/i.test(info.rawMessage)
    ) {
      return `AI authentication or billing permission failed${ctxTag}. Check Settings > AI Engine & Quota.`;
    }
    if (info.statusCode === 404 || info.grpcStatus === 'NOT_FOUND') {
      return safeReason
        ? `AI model or endpoint not found${ctxTag}: ${safeReason}`
        : `The configured AI model or endpoint could not be found${ctxTag}. Check Settings > AI Engine & Quota.`;
    }
    if (info.statusCode === 400 || info.grpcStatus === 'INVALID_ARGUMENT') {
      return safeReason
        ? `AI request rejected${ctxTag}: ${safeReason}`
        : `AI request parameters were rejected${ctxTag}.`;
    }
    return safeReason
      ? `AI configuration error${ctxTag}: ${safeReason}`
      : 'AI configuration error. Check Settings > AI Engine & Quota.';
  }
  if (
    (err as any)?.__abortSource === 'server-vertex-timeout' ||
    (err as any)?.code === 'VERTEX_TIMEOUT' ||
    (err as any)?.name === 'AbortError' ||
    /this operation was aborted|timed out|deadline_exceeded/i.test(info.rawMessage)
  ) {
    return 'Script generation took longer than expected. Please click Generate My Script to try again.';
  }
  return info.cleanSummary
    .replace(/gemini-4-hydrogen|Gemini 4 Hydrogen/gi, 'AI engine')
    .replace(/switch Reasoning to LOW/gi, 'try again');
}

/**
 * Heuristically infers the `AiRouterTask` from `generateContent` parameters when a caller
 * invokes `ai.models.generateContent` through the smart client proxy without an explicit task tag.
 */
export function inferTaskFromGenerateParams(params: Record<string, any>): AiRouterTask {
  const explicitTask = params?.__aiTask as AiRouterTask | undefined;
  if (explicitTask) return explicitTask;

  const ctx = getActiveAiRouterContext();
  if (ctx.taskHint) return ctx.taskHint;

  if (hasMultimodalVideoPayload(params?.contents)) {
    return 'video-analyze';
  }

  const sysText = String(params?.config?.systemInstruction || '');
  const contentPreview =
    typeof params?.contents === 'string'
      ? params.contents.slice(0, 600)
      : JSON.stringify(params?.contents || '').slice(0, 600);
  const combined = `${sysText}\n${contentPreview}`;

  if (/Extract 1 to 3 concise web search queries/i.test(combined)) {
    return 'query-extract';
  }
  if (/Voice DNA|spoken-language analyst|fillerHabits/i.test(combined)) {
    return /inlineData|audio\//i.test(combined) ? 'voice-dna-analyze' : 'voice-dna-preview';
  }
  if (/Director Audit|retention audit|audit the creator's open script/i.test(combined)) {
    return 'director-audit';
  }
  if (/Instagram Story|4-frame|Story sequence/i.test(combined)) {
    return 'ig-stories';
  }
  if (/Carousel|slide deck|7-slide/i.test(combined)) {
    return 'carousel';
  }
  if (/Hook Battle|score each hook/i.test(combined)) {
    return 'hook-battle';
  }
  if (/Daily Pulse|recent outlier|format performance/i.test(combined)) {
    return 'daily-pulse';
  }
  if (/Sparks|fast content sparks/i.test(combined)) {
    return 'sparks';
  }

  return 'general';
}

export interface ExecuteRoutedGenerateContentOptions {
  task?: AiRouterTask;
  params: Record<string, any>;
  provider?: AiProviderMode;
  vertexPowerMode?: boolean;
  routingProfile?: AiRoutingProfile;
  singleModelProbe?: CascadeStep;
  byokApiKey?: string;
  deepReasoning?: boolean;
  reasoningOverride?: AiThinkingLevelInput;
  modelOverride?: AiRouterModel;
  highDetailVideo?: boolean;
  cooldownTracker?: ModelCooldownTracker;
  backoffDelayMs?: number;
  nowFn?: () => number;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** When true (auto-enabled for Global Agent chat tasks), fail over once on 504/timeout/AbortError to the next cascade step. */
  failoverOnTimeout?: boolean;
  /** Internal guard to prevent recursive cross-provider failover loops. */
  disableCrossProviderFailover?: boolean;
  /** Optional custom SDK invoke hook for deterministic unit testing without network calls. */
  invokeModelFn?: (args: {
    provider: AiProviderMode;
    apiKey: string;
    model: AiRouterModel;
    thinkingLevel: AiThinkingLevelInput;
    requestParams: Record<string, any>;
  }) => Promise<any>;
}

export interface RoutedGenerateResult<T = any> {
  response: T;
  provider: AiProviderMode;
  routingProfile: AiRoutingProfile;
  modelUsed: AiRouterModel;
  thinkingLevelUsed: AiThinkingLevelInput;
  tier: AiRouterTier;
  task: AiRouterTask;
  attemptedModels: AiRouterModel[];
  usedByok: boolean;
}

export interface AiRouterTelemetryEvent {
  timestampIso: string;
  task: AiRouterTask;
  model: string;
  tier: AiRouterTier | 'cache';
  cachedHit: boolean;
  promptTokens: number;
  cachedContentTokens: number;
  outputTokens: number;
  thoughtsTokens: number;
}

export interface AiRouterSessionTelemetry {
  keyScope: 'shared' | 'byok';
  calls: number;
  cacheHits: number;
  cacheMisses: number;
  totalPromptTokens: number;
  totalCachedContentTokens: number;
  totalOutputTokens: number;
  totalThoughtsTokens: number;
  lastModelUsed: string | null;
  lastTier: AiRouterTier | 'cache' | null;
  lastUpdatedAtIso: string | null;
  updatedAt: number | null;
  lastErrorCode: number | null;
  lastErrorMessage: string | null;
  lastErrorProvider: AiProviderMode | null;
  lastErrorModel: string | null;
  lastErrorAtIso: string | null;
  structuredRepairCount: number;
  structuredFallbackCount: number;
  lastStructuredFailure: string | null;
  lastStructuredFailureAtIso: string | null;
  recentEvents: AiRouterTelemetryEvent[];
}

const MAX_RECENT_TELEMETRY_EVENTS = 25;
const telemetryByScope = new Map<string, AiRouterSessionTelemetry>();

function getOrCreateTelemetryBucket(keyScope: string): AiRouterSessionTelemetry {
  let bucket = telemetryByScope.get(keyScope);
  if (!bucket) {
    bucket = {
      keyScope: keyScope.startsWith('byok:') ? 'byok' : 'shared',
      calls: 0,
      cacheHits: 0,
      cacheMisses: 0,
      totalPromptTokens: 0,
      totalCachedContentTokens: 0,
      totalOutputTokens: 0,
      totalThoughtsTokens: 0,
      lastModelUsed: null,
      lastTier: null,
      lastUpdatedAtIso: null,
      updatedAt: null,
      lastErrorCode: null,
      lastErrorMessage: null,
      lastErrorProvider: null,
      lastErrorModel: null,
      lastErrorAtIso: null,
      structuredRepairCount: 0,
      structuredFallbackCount: 0,
      lastStructuredFailure: null,
      lastStructuredFailureAtIso: null,
      recentEvents: [],
    };
    telemetryByScope.set(keyScope, bucket);
  }
  return bucket;
}

export function extractUsageMetadataTokens(response: unknown): {
  promptTokens: number;
  cachedContentTokens: number;
  outputTokens: number;
  thoughtsTokens: number;
} {
  const usage = ((response as any)?.usageMetadata ?? (response as any)?.usage_metadata ?? {}) as Record<
    string,
    unknown
  >;
  const toNonNegInt = (val: unknown): number => {
    const n = Number(val);
    return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
  };
  return {
    promptTokens: toNonNegInt(usage.promptTokenCount ?? usage.prompt_token_count),
    cachedContentTokens: toNonNegInt(
      usage.cachedContentTokenCount ?? usage.cached_content_token_count
    ),
    outputTokens: toNonNegInt(usage.candidatesTokenCount ?? usage.candidates_token_count),
    thoughtsTokens: toNonNegInt(usage.thoughtsTokenCount ?? usage.thoughts_token_count),
  };
}

function recordAiRouterUsage(params: {
  keyScope: string;
  task: AiRouterTask;
  model: string;
  tier: AiRouterTier;
  response: unknown;
}): void {
  const bucket = getOrCreateTelemetryBucket(params.keyScope);
  const tokens = extractUsageMetadataTokens(params.response);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  bucket.calls += 1;
  bucket.cacheMisses += 1;
  bucket.totalPromptTokens += tokens.promptTokens;
  bucket.totalCachedContentTokens += tokens.cachedContentTokens;
  bucket.totalOutputTokens += tokens.outputTokens;
  bucket.totalThoughtsTokens += tokens.thoughtsTokens;
  bucket.lastModelUsed = params.model;
  bucket.lastTier = params.tier;
  bucket.lastUpdatedAtIso = nowIso;
  bucket.updatedAt = nowMs;
  bucket.lastErrorCode = null;
  bucket.lastErrorMessage = null;
  bucket.lastErrorProvider = null;
  bucket.lastErrorModel = null;
  bucket.lastErrorAtIso = null;
  bucket.recentEvents.unshift({
    timestampIso: nowIso,
    task: params.task,
    model: params.model,
    tier: params.tier,
    cachedHit: false,
    ...tokens,
  });
  recordGeminiCostInActiveContext({
    modelId: params.model,
    usage: {
      inputTokens: tokens.promptTokens,
      cachedTokens: tokens.cachedContentTokens,
      outputTokens: tokens.outputTokens,
    },
  });
  if (bucket.recentEvents.length > MAX_RECENT_TELEMETRY_EVENTS) {
    bucket.recentEvents.length = MAX_RECENT_TELEMETRY_EVENTS;
  }
}

export function recordAiRouterError(params: {
  keyScope: string;
  provider: AiProviderMode;
  model: string;
  err: unknown;
}): void {
  const bucket = getOrCreateTelemetryBucket(params.keyScope);
  const diag = formatAdminDiagnosticError(params.err);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  bucket.lastErrorCode = diag.code;
  bucket.lastErrorMessage = diag.summary;
  bucket.lastErrorProvider = params.provider;
  bucket.lastErrorModel = params.model;
  bucket.lastErrorAtIso = nowIso;
  bucket.lastUpdatedAtIso = nowIso;
  bucket.updatedAt = nowMs;
}

export function recordAiRouterCacheHit(params: {
  byokApiKey?: string | null;
  task: AiRouterTask;
  modelUsed?: string;
}): void {
  const keyScope = ModelCooldownTracker.getKeyScope(params.byokApiKey);
  const bucket = getOrCreateTelemetryBucket(keyScope);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const model = params.modelUsed || 'cache';

  bucket.cacheHits += 1;
  bucket.lastTier = 'cache';
  bucket.lastUpdatedAtIso = nowIso;
  bucket.updatedAt = nowMs;
  bucket.recentEvents.unshift({
    timestampIso: nowIso,
    task: params.task,
    model,
    tier: 'cache',
    cachedHit: true,
    promptTokens: 0,
    cachedContentTokens: 0,
    outputTokens: 0,
    thoughtsTokens: 0,
  });
  if (bucket.recentEvents.length > MAX_RECENT_TELEMETRY_EVENTS) {
    bucket.recentEvents.length = MAX_RECENT_TELEMETRY_EVENTS;
  }
}

export function recordAiRouterStructuredRepair(params?: {
  byokApiKey?: string | null;
}): void {
  const keyScope = ModelCooldownTracker.getKeyScope(params?.byokApiKey);
  const bucket = getOrCreateTelemetryBucket(keyScope);
  const nowMs = Date.now();
  bucket.structuredRepairCount += 1;
  bucket.lastUpdatedAtIso = new Date(nowMs).toISOString();
  bucket.updatedAt = nowMs;
}

export function recordAiRouterStructuredFailure(params: {
  byokApiKey?: string | null;
  task: AiRouterTask;
  reason: string;
}): void {
  const keyScope = ModelCooldownTracker.getKeyScope(params.byokApiKey);
  const bucket = getOrCreateTelemetryBucket(keyScope);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  bucket.structuredFallbackCount += 1;
  bucket.lastStructuredFailure = `[${params.task}] ${scrubSecretFragments(params.reason).slice(0, 240)}`;
  bucket.lastStructuredFailureAtIso = nowIso;
  bucket.lastUpdatedAtIso = nowIso;
  bucket.updatedAt = nowMs;
}

export function getAiRouterSessionTelemetry(byokApiKey?: string | null): AiRouterSessionTelemetry {
  const keyScope = ModelCooldownTracker.getKeyScope(byokApiKey);
  const bucket = getOrCreateTelemetryBucket(keyScope);
  return {
    ...bucket,
    recentEvents: [...bucket.recentEvents],
  };
}

export function clearAiRouterSessionTelemetryForTests(): void {
  telemetryByScope.clear();
}

let sharedKeyPoolSignature = '';
let sharedKeyPool = new GeminiKeyPool(
  parseGeminiApiKeyPool(process.env as Record<string, string | undefined>)
);

function getRuntimeSharedKeyPool(): GeminiKeyPool {
  const keys = parseGeminiApiKeyPool(process.env as Record<string, string | undefined>);
  const sig = keys.join('|');
  if (sig !== sharedKeyPoolSignature) {
    sharedKeyPoolSignature = sig;
    sharedKeyPool = new GeminiKeyPool(keys);
  }
  return sharedKeyPool;
}

const SDK_CLIENT_CACHE_MAX_ENTRIES = 100;
const sdkClientCache = new Map<string, GoogleGenAI>();

const DEFAULT_INTERACTIVE_AI_TIMEOUT_MS = 30_000;
const DEFAULT_HEAVY_AI_TIMEOUT_MS = 60_000;
export const DEFAULT_GLOBAL_AGENT_AI_TIMEOUT_MS = 50_000;
export const DEFAULT_SCRIPT_GENERATION_AI_TIMEOUT_MS = 75_000;
export const GLOBAL_AGENT_FAST_FALLBACK_MODEL = FAST_STRUCTURED_LITE_MODEL;
export const GLOBAL_AGENT_MAX_HISTORY_MESSAGES = 12;

const LONG_FORM_SCRIPT_TASKS = new Set<AiRouterTask>([
  'script-generate',
  'script-revise',
  'script-from-chat',
]);

export function resolveDefaultAiTimeoutMs(tier: AiRouterTier, task?: AiRouterTask): number {
  if (task && LONG_FORM_SCRIPT_TASKS.has(task)) {
    return DEFAULT_SCRIPT_GENERATION_AI_TIMEOUT_MS;
  }
  if (task && GLOBAL_AGENT_CHAT_TASKS.has(task)) {
    return DEFAULT_GLOBAL_AGENT_AI_TIMEOUT_MS;
  }
  return tier === 'heavy' ? DEFAULT_HEAVY_AI_TIMEOUT_MS : DEFAULT_INTERACTIVE_AI_TIMEOUT_MS;
}

function createServerVertexTimeoutError(timeoutMs: number, label = 'AI request'): Error {
  const err = new Error(
    `${label} timed out after ${Math.max(1, Math.round(timeoutMs / 1000))}s.`
  ) as Error & { code?: string; __abortSource?: string; statusCode?: number };
  err.code = 'VERTEX_TIMEOUT';
  err.__abortSource = 'server-vertex-timeout';
  err.statusCode = 504;
  return err;
}

export function normalizeAiProviderMode(raw: unknown): AiProviderMode | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase();
  if (cleaned === 'ai_studio' || cleaned === 'vertex_ai') {
    return cleaned;
  }
  return null;
}

export function getAiProviderDefaultFromEnv(
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>
): AiProviderMode {
  const explicit = normalizeAiProviderMode(env.AI_PROVIDER_DEFAULT);
  if (explicit) return explicit;
  const readiness = inspectAiProviderReadiness(env);
  if (readiness.vertexAi.ready) {
    return 'vertex_ai';
  }
  return 'ai_studio';
}

let activeServerAiProvider: AiProviderMode | null = null;
let serverVertexPowerMode = true;

export function getActiveServerAiProvider(
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>
): AiProviderMode {
  if (activeServerAiProvider) return activeServerAiProvider;
  return getAiProviderDefaultFromEnv(env);
}

export function setServerAiProvider(provider: AiProviderMode): AiProviderMode {
  const normalized = normalizeAiProviderMode(provider);
  if (!normalized) {
    throw new Error('Invalid AI provider mode. Expected "ai_studio" or "vertex_ai".');
  }
  activeServerAiProvider = normalized;
  return activeServerAiProvider;
}

export function getVertexPowerMode(): boolean {
  return serverVertexPowerMode;
}

export function setServerVertexPowerMode(enabled: boolean): boolean {
  serverVertexPowerMode = Boolean(enabled);
  return serverVertexPowerMode;
}

export function clearServerAiProviderForTests(): void {
  activeServerAiProvider = null;
  serverVertexPowerMode = true;
  sdkClientCache.clear();
}

export function parseVertexCredentialsJson(raw?: string | null): Record<string, unknown> | null {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error('GOOGLE_VERTEX_CREDENTIALS_JSON is not valid JSON.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('GOOGLE_VERTEX_CREDENTIALS_JSON must be a JSON service account object.');
  }
  const obj = parsed as Record<string, unknown>;
  if (typeof obj.client_email !== 'string' || typeof obj.private_key !== 'string') {
    throw new Error(
      'GOOGLE_VERTEX_CREDENTIALS_JSON is missing required service account fields (client_email, private_key).'
    );
  }
  const normalizedPrivateKey = obj.private_key
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n');
  return {
    ...obj,
    private_key: normalizedPrivateKey,
  };
}

export function normalizeValidGcpProjectId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  // GCP project IDs are lowercase alphanumeric/hyphens without spaces, or numeric project numbers
  if (/^[a-z][a-z0-9-]{1,62}[a-z0-9]$/.test(trimmed) || /^\d{5,20}$/.test(trimmed)) {
    return trimmed;
  }
  return '';
}

export interface AiProviderReadiness {
  aiStudio: {
    ready: boolean;
    keyCount: number;
    missingEnvVars: string[];
  };
  vertexAi: {
    ready: boolean;
    projectConfigured: boolean;
    projectSource: 'env' | 'credentials_json' | 'missing';
    projectWarning?: string;
    location: string;
    authSource: 'service_account_json' | 'adc' | 'missing';
    missingEnvVars: string[];
    checklist: string[];
  };
}

export function inspectAiProviderReadiness(
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>
): AiProviderReadiness {
  const pool = new GeminiKeyPool(parseGeminiApiKeyPool(env));
  const fallbackKey = (env.GEMINI_API_KEY || '').trim();
  const hasStudioKey = pool.hasKeys() || (Boolean(fallbackKey) && fallbackKey !== 'MY_GEMINI_API_KEY');
  const keyCount = pool.size() || (hasStudioKey ? 1 : 0);

  const location = (env.GOOGLE_CLOUD_LOCATION || DEFAULT_VERTEX_LOCATION).trim() || DEFAULT_VERTEX_LOCATION;

  const rawCreds = (env.GOOGLE_VERTEX_CREDENTIALS_JSON || '').trim();
  let parsedCreds: Record<string, unknown> | null = null;
  let credentialsJsonValid = false;
  let credentialsJsonError = false;
  if (rawCreds) {
    try {
      parsedCreds = parseVertexCredentialsJson(rawCreds);
      credentialsJsonValid = Boolean(parsedCreds);
    } catch {
      credentialsJsonError = true;
    }
  }

  const rawEnvProject = (env.GOOGLE_CLOUD_PROJECT || env.GCLOUD_PROJECT || '').trim();
  const validEnvProject = normalizeValidGcpProjectId(rawEnvProject);
  const credsProjectId = normalizeValidGcpProjectId(parsedCreds?.project_id);
  const resolvedProject = validEnvProject || credsProjectId;
  const projectConfigured = Boolean(resolvedProject);
  const projectSource: 'env' | 'credentials_json' | 'missing' = validEnvProject
    ? 'env'
    : credsProjectId
      ? 'credentials_json'
      : 'missing';
  const projectWarning =
    rawEnvProject && !validEnvProject
      ? `GOOGLE_CLOUD_PROJECT="${rawEnvProject}" looks like a display name, not a valid lowercase GCP Project ID (e.g. gen-lang-client-...).`
      : undefined;

  const hasAdcRuntime = Boolean(
    (env.K_SERVICE || '').trim() ||
      (env.CLOUD_RUN_JOB || '').trim() ||
      (env.GOOGLE_APPLICATION_CREDENTIALS || '').trim() ||
      (env.FUNCTION_TARGET || '').trim()
  );

  const authSource: 'service_account_json' | 'adc' | 'missing' = credentialsJsonValid
    ? 'service_account_json'
    : hasAdcRuntime
      ? 'adc'
      : 'missing';

  const vertexMissingEnvVars: string[] = [];
  if (!projectConfigured) {
    if (projectWarning) {
      vertexMissingEnvVars.push(
        `${projectWarning} Set GOOGLE_CLOUD_PROJECT to your lowercase Project ID or include project_id inside GOOGLE_VERTEX_CREDENTIALS_JSON.`
      );
    } else {
      vertexMissingEnvVars.push(
        'GOOGLE_CLOUD_PROJECT (or project_id inside GOOGLE_VERTEX_CREDENTIALS_JSON)'
      );
    }
  }
  if (credentialsJsonError) {
    vertexMissingEnvVars.push('GOOGLE_VERTEX_CREDENTIALS_JSON (invalid JSON)');
  } else if (authSource === 'missing') {
    vertexMissingEnvVars.push('GOOGLE_VERTEX_CREDENTIALS_JSON or Cloud Run ADC');
  }

  return {
    aiStudio: {
      ready: hasStudioKey,
      keyCount,
      missingEnvVars: hasStudioKey ? [] : ['GEMINI_API_KEY'],
    },
    vertexAi: {
      ready: projectConfigured && authSource !== 'missing' && !credentialsJsonError,
      projectConfigured,
      projectSource,
      ...(projectWarning ? { projectWarning } : {}),
      location,
      authSource,
      missingEnvVars: vertexMissingEnvVars,
      checklist: [
        'GOOGLE_CLOUD_PROJECT (lowercase Project ID, or project_id inside GOOGLE_VERTEX_CREDENTIALS_JSON)',
        'GOOGLE_CLOUD_LOCATION=global',
        'GOOGLE_VERTEX_CREDENTIALS_JSON or Cloud Run ADC',
      ],
    },
  };
}

export function resolveEffectiveProviderAndKey(options?: {
  provider?: AiProviderMode;
  byokApiKey?: string | null;
}): {
  provider: AiProviderMode;
  usedByok: boolean;
  byokApiKey: string;
} {
  const ctx = getActiveAiRouterContext();
  const byokKey = String(options?.byokApiKey ?? ctx.byokApiKey ?? '').trim();
  if (byokKey) {
    // BYOK Precedence: always honor user's personal Gemini key via AI Studio
    return {
      provider: 'ai_studio',
      usedByok: true,
      byokApiKey: byokKey,
    };
  }
  return {
    provider: options?.provider ?? ctx.provider ?? getActiveServerAiProvider(),
    usedByok: false,
    byokApiKey: '',
  };
}

export interface GetGenAIClientOptions {
  provider?: AiProviderMode;
  apiKey?: string;
  apiVersion?: string;
  project?: string;
  location?: string;
  credentialsJson?: string;
  env?: Record<string, string | undefined>;
}

export interface BuiltGenAIClientConfig {
  provider: AiProviderMode;
  cacheKey: string;
  sdkOptions: {
    vertexai: boolean;
    apiKey?: string;
    project?: string;
    location?: string;
    apiVersion?: string;
    googleAuthOptions?: { credentials: Record<string, unknown> };
    httpOptions: { headers: Record<string, string> };
  };
}

export function buildGenAIClientConfig(options: GetGenAIClientOptions = {}): BuiltGenAIClientConfig {
  const env = options.env ?? (process.env as Record<string, string | undefined>);
  const explicitApiKey = typeof options.apiKey === 'string' ? options.apiKey.trim() : '';
  const ctx = getActiveAiRouterContext();
  const contextByok = (ctx.byokApiKey || '').trim();
  const suppliedUserKey = explicitApiKey || contextByok;

  // BYOK Precedence: any personal user key always uses AI Studio mode
  const effectiveProvider: AiProviderMode = suppliedUserKey
    ? 'ai_studio'
    : options.provider ?? ctx.provider ?? getActiveServerAiProvider(env);

  if (effectiveProvider === 'vertex_ai') {
    const rawCreds = options.credentialsJson ?? env.GOOGLE_VERTEX_CREDENTIALS_JSON;
    const parsedCredentials = parseVertexCredentialsJson(rawCreds);
    const credsProjectId = normalizeValidGcpProjectId(parsedCredentials?.project_id);
    const rawProjectInput =
      (options.project || '').trim() ||
      (env.GOOGLE_CLOUD_PROJECT || '').trim() ||
      (env.GCLOUD_PROJECT || '').trim();
    const validExplicitOrEnvProject =
      normalizeValidGcpProjectId(options.project) ||
      normalizeValidGcpProjectId(env.GOOGLE_CLOUD_PROJECT) ||
      normalizeValidGcpProjectId(env.GCLOUD_PROJECT);
    const project = validExplicitOrEnvProject || credsProjectId;
    if (!project) {
      if (rawProjectInput) {
        throw new Error(
          `Vertex AI requires GOOGLE_CLOUD_PROJECT to be a lowercase GCP Project ID (got display name "${rawProjectInput}"), or provide project_id inside GOOGLE_VERTEX_CREDENTIALS_JSON.`
        );
      }
      throw new Error(
        'Vertex AI requires GOOGLE_CLOUD_PROJECT (or project_id inside GOOGLE_VERTEX_CREDENTIALS_JSON).'
      );
    }
    const location =
      (options.location || '').trim() ||
      (env.GOOGLE_CLOUD_LOCATION || '').trim() ||
      DEFAULT_VERTEX_LOCATION;
    const credHash = parsedCredentials
      ? crypto
          .createHash('sha256')
          .update(String(parsedCredentials.client_email || '') + String(parsedCredentials.private_key_id || ''))
          .digest('hex')
          .slice(0, 12)
      : 'adc';

    // Never pass apiKey in Vertex mode so GoogleGenAI uses OAuth (service account JSON or ADC) cleanly
    return {
      provider: 'vertex_ai',
      cacheKey: `vertex_ai::${project}::${location}::${credHash}::${options.apiVersion || 'default'}`,
      sdkOptions: {
        vertexai: true,
        project,
        location,
        ...(parsedCredentials ? { googleAuthOptions: { credentials: parsedCredentials } } : {}),
        ...(options.apiVersion ? { apiVersion: options.apiVersion } : {}),
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      },
    };
  }

  const effectiveApiKey = suppliedUserKey || resolveSharedApiKey(new Set(), env);
  const keyHash = crypto.createHash('sha256').update(effectiveApiKey).digest('hex').slice(0, 12);
  return {
    provider: 'ai_studio',
    cacheKey: `ai_studio::${keyHash}::${options.apiVersion || 'default'}`,
    sdkOptions: {
      vertexai: false,
      apiKey: effectiveApiKey,
      ...(options.apiVersion ? { apiVersion: options.apiVersion } : {}),
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    },
  };
}

export function getGenAIClient(options: GetGenAIClientOptions = {}): GoogleGenAI {
  const built = buildGenAIClientConfig(options);
  let client = touchBoundedMapEntry(sdkClientCache, built.cacheKey);
  if (!client) {
    client = new GoogleGenAI(built.sdkOptions as any);
    setBoundedMapEntry(sdkClientCache, built.cacheKey, client, SDK_CLIENT_CACHE_MAX_ENTRIES);
  }
  return client;
}

export function getOrCreateRawSdkClient(apiKey: string, apiVersion?: string): GoogleGenAI {
  return getGenAIClient({
    provider: 'ai_studio',
    apiKey,
    apiVersion,
  });
}

function resolveSharedApiKey(
  exclude = new Set<string>(),
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>
): string {
  const isProcessEnv = env === (process.env as Record<string, string | undefined>);
  const pool = isProcessEnv
    ? getRuntimeSharedKeyPool()
    : new GeminiKeyPool(parseGeminiApiKeyPool(env));
  const fromPool = pool.pickKey(Date.now(), exclude);
  if (fromPool) return fromPool;
  for (const candidate of [env.GEMINI_API_KEY, env.GOOGLE_API_KEY, env.API_KEY]) {
    const fallback = (candidate || '').trim();
    if (fallback && fallback !== 'MY_GEMINI_API_KEY' && !exclude.has(fallback)) {
      return fallback;
    }
  }
  if (isProcessEnv) {
    for (const dopplerKeyName of ['GEMINI_API_KEY', 'GEMINI_API_KEYS', 'GOOGLE_API_KEY', 'API_KEY']) {
      const dopplerVal = (getDopplerSecret(dopplerKeyName) || '').trim();
      if (dopplerVal && dopplerVal !== 'MY_GEMINI_API_KEY') {
        const parsed = parseGeminiApiKeyPool({ [dopplerKeyName]: dopplerVal });
        const picked = parsed.find((k) => !exclude.has(k));
        if (picked) return picked;
      }
    }
  }
  throw new Error('GEMINI_API_KEY is not configured on the server.');
}

export function estimateBase64ByteLength(rawByteSize: number): number {
  if (!Number.isFinite(rawByteSize) || rawByteSize <= 0) return 0;
  return Math.ceil(rawByteSize / 3) * 4;
}

export function validateVertexInlineMediaBytes(
  byteSize: number,
  mediaLabel = 'media file',
  encodedBase64Bytes?: number
): { valid: boolean; error?: string; estimatedBase64Bytes?: number } {
  if (!Number.isFinite(byteSize) || byteSize <= 0) {
    return { valid: false, error: `Invalid ${mediaLabel} payload.` };
  }
  const estimatedB64 =
    typeof encodedBase64Bytes === 'number' && Number.isFinite(encodedBase64Bytes)
      ? encodedBase64Bytes
      : estimateBase64ByteLength(byteSize);

  if (byteSize > MAX_VERTEX_INLINE_MEDIA_BYTES || estimatedB64 > MAX_VERTEX_INLINE_BASE64_BYTES) {
    const rawMb = (byteSize / (1024 * 1024)).toFixed(1);
    const b64Mb = (estimatedB64 / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      estimatedBase64Bytes: estimatedB64,
      error: `This ${mediaLabel} (${rawMb} MB binary, ~${b64Mb} MB base64-encoded) exceeds Vertex AI's 20 MB inline payload limit (max 14 MB binary / 19.2 MB base64). Compress or trim it under 12 MB, or switch AI Provider to AI Studio in Developer Mode.`,
    };
  }
  return { valid: true, estimatedBase64Bytes: estimatedB64 };
}

export interface LiveSessionClientResolution {
  client: GoogleGenAI;
  model: typeof LIVE_API_MODEL;
  provider: 'ai_studio';
  usedByok: boolean;
  notice?: string;
}

/**
 * Centralized Gemini Live API client factory (`apiVersion: 'v1beta'`, `gemini-4-live`).
 * Uses cached SDK instances via `getGenAIClient` with `'User-Agent': 'aistudio-build'`,
 * honors BYOK keys, and gracefully handles Vertex AI mode by falling back to the AI Studio
 * key pool (or surfacing a clear banner when no AI Studio key is configured).
 */
export function createLiveSessionClient(options?: {
  byokApiKey?: string | null;
  env?: Record<string, string | undefined>;
}): LiveSessionClientResolution {
  const env = options?.env ?? (process.env as Record<string, string | undefined>);
  const { provider: activeProvider, usedByok, byokApiKey } = resolveEffectiveProviderAndKey({
    byokApiKey: options?.byokApiKey,
  });

  let apiKey = byokApiKey;
  let notice: string | undefined;

  if (!apiKey) {
    try {
      apiKey = resolveSharedApiKey(new Set(), env);
      if (activeProvider === 'vertex_ai') {
        notice =
          'Live Voice Co-Director routed via Gemini Live v1beta (AI Studio channel) while Vertex AI is active.';
      }
    } catch {
      if (activeProvider === 'vertex_ai') {
        throw new Error(
          'Live Voice Co-Director requires Gemini Live v1beta (AI Studio key or personal BYOK key in Settings). Vertex AI direct Live streaming is not enabled on this server.'
        );
      }
      throw new Error('GEMINI_API_KEY is not configured on the server for Live Voice.');
    }
  }

  const client = getGenAIClient({
    provider: 'ai_studio',
    apiKey,
    apiVersion: 'v1beta',
    env,
  });

  // Record session start in router telemetry
  const keyScope = ModelCooldownTracker.getKeyScope(usedByok ? byokApiKey : undefined);
  const bucket = getOrCreateTelemetryBucket(keyScope);
  const nowMs = Date.now();
  bucket.calls += 1;
  bucket.lastModelUsed = LIVE_API_MODEL;
  bucket.lastTier = 'creative';
  bucket.lastUpdatedAtIso = new Date(nowMs).toISOString();
  bucket.updatedAt = nowMs;
  bucket.recentEvents.unshift({
    timestampIso: bucket.lastUpdatedAtIso,
    task: 'voice-turn',
    model: LIVE_API_MODEL,
    tier: 'creative',
    cachedHit: false,
    promptTokens: 0,
    cachedContentTokens: 0,
    outputTokens: 0,
    thoughtsTokens: 0,
  });
  if (bucket.recentEvents.length > MAX_RECENT_TELEMETRY_EVENTS) {
    bucket.recentEvents.length = MAX_RECENT_TELEMETRY_EVENTS;
  }

  return {
    client,
    model: LIVE_API_MODEL,
    provider: 'ai_studio',
    usedByok,
    ...(notice ? { notice } : {}),
  };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Centralized execution engine for ALL Gemini calls across YouTuMax.
 * Routes by task tier (`heavy` -> `gemini-4-hydrogen`, `creative` -> `gemini-3.8-flash`,
 * `utility` -> `gemini-3.5-flash-lite`), enforces thinkingConfig & sampling rules,
 * isolates per-provider 50s cooldowns, and automatically cascades across models on 429 / 503.
 */
export async function executeRoutedGenerateContent<T = any>(
  options: ExecuteRoutedGenerateContentOptions
): Promise<RoutedGenerateResult<T>> {
  const ctx = getActiveAiRouterContext();
  const task = options.task || inferTaskFromGenerateParams(options.params);
  const {
    provider: effectiveProvider,
    usedByok,
    byokApiKey: byokKey,
  } = resolveEffectiveProviderAndKey({
    provider: options.provider,
    byokApiKey: options.byokApiKey,
  });

  const keyScope = ModelCooldownTracker.getKeyScope(byokKey || undefined);
  const cooldownScope = `${effectiveProvider}::${keyScope}`;
  const deepReasoning = Boolean(options.deepReasoning ?? ctx.deepReasoning);
  const highDetailVideo = Boolean(
    options.highDetailVideo ??
      ctx.highDetailVideo ??
      options.params?.__highDetailVideo
  );
  const tracker = options.cooldownTracker ?? globalModelCooldownTracker;
  const nowFn = options.nowFn ?? Date.now;
  const backoffDelayMs = options.backoffDelayMs ?? 350;
  const routingProfile: AiRoutingProfile =
    options.routingProfile ??
    resolveActiveAiRoutingProfile({
      provider: effectiveProvider,
      byokApiKey: byokKey,
      vertexPowerMode: options.vertexPowerMode,
    });

  const route = resolveTaskTierAndCascade(task, {
    deepReasoning,
    reasoningOverride: options.reasoningOverride,
    modelOverride: options.modelOverride,
    routingProfile,
    provider: effectiveProvider,
    byokApiKey: byokKey,
    vertexPowerMode: options.vertexPowerMode,
  });
  const hasVideo = hasMultimodalVideoPayload(options.params?.contents);

  const attemptedModels: AiRouterModel[] = [];
  let lastError: unknown = null;

  // Diagnostic single-model probes ('byok-validate' or explicit singleModelProbe) run 1 attempt without cascading
  const isSingleModelProbe = task === 'byok-validate' || Boolean(options.singleModelProbe);
  const activeCascade = isSingleModelProbe
    ? [options.singleModelProbe ?? route.cascade[0]]
    : route.cascade.filter(
        (step) => !tracker.isCoolingDown(cooldownScope, step.model, nowFn())
      );

  // If every single model in the cascade is currently in cooldown, try the last fallback step once
  const stepsToRun: CascadeStep[] =
    activeCascade.length > 0
      ? activeCascade
      : [route.cascade[route.cascade.length - 1]];

  const vertexLocation =
    effectiveProvider === 'vertex_ai'
      ? (process.env.GOOGLE_CLOUD_LOCATION || DEFAULT_VERTEX_LOCATION).trim() ||
        DEFAULT_VERTEX_LOCATION
      : undefined;

  for (let stepIndex = 0; stepIndex < stepsToRun.length; stepIndex++) {
    const rawStep = stepsToRun[stepIndex];
    const hasMoreStepsInCascade = stepIndex < stepsToRun.length - 1;

    // For Vertex AI, enforce final centralized sanitization on model + thinkingLevel + config
    const vertexSanitizedStep =
      effectiveProvider === 'vertex_ai'
        ? sanitizeVertexRequest(rawStep.model, options.params?.config, {
            thinkingLevel: rawStep.thinkingLevel,
            location: vertexLocation,
          })
        : null;

    const step: CascadeStep = vertexSanitizedStep
      ? {
          model: vertexSanitizedStep.model,
          thinkingLevel: vertexSanitizedStep.thinkingLevel,
        }
      : rawStep;

    attemptedModels.push(step.model);

    const sanitizedConfig = buildSanitizedModelConfig({
      model: step.model,
      thinkingLevel: step.thinkingLevel,
      rawConfig: vertexSanitizedStep ? vertexSanitizedStep.config : options.params?.config,
      task,
      routingProfile,
      highDetailVideo,
      hasVideoPayload: hasVideo,
      prefixBlocks: {
        staticSystemPrefix: ctx.staticSystemPrefix,
        creatorProfilePrefix: ctx.creatorProfilePrefix,
        voiceDnaPrefix: ctx.voiceDnaPrefix,
        creatorMemoryPrefix: ctx.creatorMemoryPrefix,
        directorQualityGateBlock: shouldAttachDirectorQualityGate(task)
          ? buildDirectorQualityGatePrefix()
          : undefined,
      },
    });

    const cleanParams: Record<string, any> = {
      ...options.params,
      model: step.model,
      config: sanitizedConfig,
    };
    delete cleanParams.__aiTask;
    delete cleanParams.__highDetailVideo;

    const triedSharedKeys = new Set<string>();
    const maxAttempts = isSingleModelProbe ? 1 : 2;

    // Max 1 short backoff retry per fallback step (never infinite loops)
    for (let stepAttempt = 0; stepAttempt < maxAttempts; stepAttempt++) {
      let apiKey = '';
      if (effectiveProvider === 'ai_studio') {
        apiKey = usedByok ? byokKey : resolveSharedApiKey(triedSharedKeys);
        if (!usedByok) {
          triedSharedKeys.add(apiKey);
        }
      }

      const effectiveTimeoutMs =
        typeof options.timeoutMs === 'number' &&
        Number.isFinite(options.timeoutMs) &&
        options.timeoutMs > 0
          ? Math.max(1_000, Math.round(options.timeoutMs))
          : resolveDefaultAiTimeoutMs(route.tier, task);
      const attemptController = new AbortController();
      const callerSignal = options.signal;
      let timedOut = false;
      const onCallerAbort = () => {
        attemptController.abort(callerSignal?.reason);
      };
      if (callerSignal) {
        if (callerSignal.aborted) {
          attemptController.abort(callerSignal.reason);
        } else {
          callerSignal.addEventListener('abort', onCallerAbort, { once: true });
        }
      }
      let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
      const timeoutError = createServerVertexTimeoutError(effectiveTimeoutMs, 'AI request');
      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutHandle = setTimeout(() => {
          timedOut = true;
          console.warn(
            `[aiRouter] abortSource=server-vertex-timeout provider=${effectiveProvider} model=${step.model} task=${task} timeoutMs=${effectiveTimeoutMs}`
          );
          attemptController.abort(timeoutError);
          reject(timeoutError);
        }, effectiveTimeoutMs);
      });

      const attemptParams: Record<string, any> = {
        ...cleanParams,
        config: {
          ...(cleanParams.config || {}),
          abortSignal: attemptController.signal,
        },
      };

      try {
        if (callerSignal?.aborted) {
          throw callerSignal.reason instanceof Error
            ? callerSignal.reason
            : new Error('AI request aborted by caller.');
        }

        const sdkPromise = options.invokeModelFn
          ? options.invokeModelFn({
              provider: effectiveProvider,
              apiKey,
              model: step.model,
              thinkingLevel: step.thinkingLevel,
              requestParams: attemptParams,
            })
          : getGenAIClient({
              provider: effectiveProvider,
              location: vertexLocation,
              apiKey: effectiveProvider === 'ai_studio' ? apiKey : undefined,
            }).models.generateContent(attemptParams as any);

        const response = await Promise.race([sdkPromise, timeoutPromise]);

        recordAiRouterUsage({
          keyScope,
          task,
          model: step.model,
          tier: route.tier,
          response,
        });

        return {
          response: response as T,
          provider: effectiveProvider,
          routingProfile,
          modelUsed: step.model,
          thinkingLevelUsed: step.thinkingLevel,
          tier: route.tier,
          task,
          attemptedModels,
          usedByok,
        };
      } catch (err) {
        const effectiveErr = timedOut
          ? timeoutError
          : callerSignal?.aborted && callerSignal.reason instanceof Error
            ? callerSignal.reason
            : err;
        if (callerSignal?.aborted && !timedOut) {
          throw effectiveErr instanceof Error
            ? effectiveErr
            : new Error(String(effectiveErr || 'AI request aborted.'));
        }
        const diag = formatAdminDiagnosticError(effectiveErr);
        const upstreamInfo = extractUpstreamErrorInfo(effectiveErr);
        const enrichedErr =
          effectiveErr instanceof Error
            ? effectiveErr
            : new Error(String(effectiveErr || 'AI request failed.'));
        (enrichedErr as unknown as Record<string, unknown>).__aiDiagnostic = {
          status: diag.code,
          model: step.model,
          ...(vertexLocation ? { location: vertexLocation } : {}),
          provider: effectiveProvider,
          googleMessage: upstreamInfo.cleanSummary,
        } satisfies AttachedAiDiagnostic;
        lastError = enrichedErr;

        recordAiRouterError({
          keyScope,
          provider: effectiveProvider,
          model: step.model,
          err: enrichedErr,
        });

        const classification = isRateLimitOrTransientOverloadError(enrichedErr);
        const allowTimeoutFailover =
          (GLOBAL_AGENT_CHAT_TASKS.has(task) || Boolean(options.failoverOnTimeout)) &&
          hasMoreStepsInCascade &&
          !isSingleModelProbe;
        const timeoutFailover = allowTimeoutFailover
          ? isTransientFailoverError(enrichedErr, {
              callerAborted: Boolean(callerSignal?.aborted && !timedOut),
            })
          : { shouldFailover: false, reason: null, statusCode: diag.code };
        const isFallbackStepNotFound =
          stepIndex > 0 && hasMoreStepsInCascade && diag.code === 404;

        if (!classification.shouldCascade && !isFallbackStepNotFound && !timeoutFailover.shouldFailover) {
          // Stop immediately on 400/401/403/404 or non-rate-limit errors instead of retrying all models
          console.error(
            `[aiRouter] Upstream error provider=${effectiveProvider} model=${step.model}${vertexLocation ? ` location=${vertexLocation}` : ''} task=${task} status=${diag.code ?? 'unknown'}: ${diag.summary}`
          );
          throw enrichedErr;
        }

        if (!classification.shouldCascade && !isFallbackStepNotFound && timeoutFailover.shouldFailover) {
          console.warn(
            `[aiRouter][GlobalAgent] Primary ${step.model} failed (${timeoutFailover.reason}, status=${timeoutFailover.statusCode ?? 'unknown'}) task=${task} — failing over ONCE to ${stepsToRun[stepIndex + 1]?.model}`
          );
          break;
        }

        if (isFallbackStepNotFound) {
          console.warn(
            `[aiRouter] Fallback model unavailable (${diag.code}) provider=${effectiveProvider} model=${step.model}${vertexLocation ? ` location=${vertexLocation}` : ''} task=${task}; continuing cascade.`
          );
          break;
        }

        if (isSingleModelProbe) {
          console.error(
            `[aiRouter] Upstream error provider=${effectiveProvider} model=${step.model}${vertexLocation ? ` location=${vertexLocation}` : ''} task=${task} status=${diag.code ?? 'unknown'}: ${diag.summary}`
          );
          break;
        }

        // Recoverable 429 / 503 during cascade: log as warning (not fatal error) while retrying or failing over
        console.warn(
          `[aiRouter] Transient upstream ${diag.code ?? 'overload'} provider=${effectiveProvider} model=${step.model}${vertexLocation ? ` location=${vertexLocation}` : ''} task=${task} — retrying/cascading: ${diag.summary}`
        );

        if (classification.is429) {
          if (effectiveProvider === 'ai_studio' && !usedByok) {
            const activePool = getRuntimeSharedKeyPool();
            activePool.markRateLimited(apiKey, DEFAULT_MODEL_COOLDOWN_MS, nowFn());
            // If the shared key pool has another healthy key not yet tried on this step, allow 1 fast retry
            if (stepAttempt === 0 && activePool.size() > triedSharedKeys.size) {
              if (backoffDelayMs > 0) await sleep(backoffDelayMs);
              continue;
            }
          }
          // Mark this model in cooldown for 50s under this provider + keyScope and cascade after brief jittered backoff
          tracker.markRateLimited(cooldownScope, step.model, DEFAULT_MODEL_COOLDOWN_MS, nowFn());
          if (effectiveProvider === 'vertex_ai' && backoffDelayMs > 0) {
            const jitterMs = Math.floor(Math.random() * 200);
            await sleep(Math.min(600, backoffDelayMs) + jitterMs);
          }
          break;
        }

        // Transient 503/overload: allow 1 short backoff on the current model before cascading
        if (stepAttempt === 0) {
          if (backoffDelayMs > 0) await sleep(backoffDelayMs);
          continue;
        }
        break;
      } finally {
        if (timeoutHandle !== null) clearTimeout(timeoutHandle);
        if (callerSignal) callerSignal.removeEventListener('abort', onCallerAbort);
      }
    }
  }

  // Only wrap as AllModelsExhaustedError when failure was genuinely rate-limit / 503 overload.
  // Never silently switch Vertex AI calls to non-Vertex endpoints.
  const failureCheck = isRateLimitOrTransientOverloadError(lastError);
  if (failureCheck.shouldCascade) {
    const finalDiag = formatAdminDiagnosticError(lastError);
    console.error(
      `[aiRouter] Exhausted all models provider=${effectiveProvider}${vertexLocation ? ` location=${vertexLocation}` : ''} task=${task} attempted=${attemptedModels.join(',')} status=${finalDiag.code ?? 429}: ${finalDiag.summary}`
    );
    throw new AllModelsExhaustedError(attemptedModels, USER_FRIENDLY_EXHAUSTED_MESSAGE);
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError || 'AI request failed.'));
}

/**
 * Creates a drop-in `GoogleGenAI`-compatible proxy client whose `.models.generateContent`
 * automatically routes through `executeRoutedGenerateContent` (Tier 1 / Tier 2 / Tier 3 + 429 cascade).
 */
export function createRoutedGenAIClient(defaultTask?: AiRouterTask): GoogleGenAI {
  const { provider, byokApiKey } = resolveEffectiveProviderAndKey();
  let baseClient: GoogleGenAI;
  try {
    baseClient = getGenAIClient({
      provider,
      apiKey: provider === 'ai_studio' ? byokApiKey || undefined : undefined,
    });
  } catch {
    baseClient = getGenAIClient({
      provider: 'ai_studio',
      apiKey: 'ROUTED_CLIENT_PLACEHOLDER',
    });
  }

  const routedModels = new Proxy(baseClient.models, {
    get(target, prop, receiver) {
      if (prop === 'generateContent') {
        return async (params: Record<string, any>) => {
          const result = await executeRoutedGenerateContent({
            task: (params?.__aiTask as AiRouterTask | undefined) || defaultTask,
            params,
          });
          return result.response;
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });

  return new Proxy(baseClient, {
    get(target, prop, receiver) {
      if (prop === 'models') return routedModels;
      const value = Reflect.get(target, prop, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

export interface ValidateByokKeyResult {
  valid: boolean;
  modelTested: typeof TIER_3_UTILITY_MODEL;
  error?: string;
}

/**
 * Runs a tiny 1-token validation call on `gemini-3.5-flash-lite` (`Tier 3 utility`)
 * to verify a user's BYOK Google AI Studio key before saving.
 */
export async function validateUserGeminiApiKey(
  rawApiKey: string,
  invokeFn?: (apiKey: string) => Promise<unknown>
): Promise<ValidateByokKeyResult> {
  const trimmed = String(rawApiKey || '').trim();
  if (!trimmed || trimmed.length < 16) {
    return {
      valid: false,
      modelTested: TIER_3_UTILITY_MODEL,
      error: 'Please enter a valid Google AI Studio API key.',
    };
  }

  try {
    if (invokeFn) {
      await invokeFn(trimmed);
    } else {
      const client = getGenAIClient({ provider: 'ai_studio', apiKey: trimmed });
      await client.models.generateContent({
        model: TIER_3_UTILITY_MODEL,
        contents: 'Reply with OK',
        config: {
          maxOutputTokens: 16,
          thinkingConfig: {
            thinkingLevel: toSdkThinkingLevel(TIER_3_UTILITY_MODEL, 'minimal'),
          },
        },
      });
    }
    return {
      valid: true,
      modelTested: TIER_3_UTILITY_MODEL,
    };
  } catch (err) {
    const rawMsg = String((err as any)?.message || err || '');
    if (/API_KEY_INVALID|invalid api key|400|401|403|PERMISSION_DENIED/i.test(rawMsg)) {
      return {
        valid: false,
        modelTested: TIER_3_UTILITY_MODEL,
        error: 'API key was rejected by Google AI Studio. Double-check the key and try again.',
      };
    }
    return {
      valid: false,
      modelTested: TIER_3_UTILITY_MODEL,
      error: sanitizeAiErrorMessageForUi(err),
    };
  }
}

export interface VertexAiModelDiagnosticCheck {
  model: typeof TIER_2_CREATIVE_MODEL | typeof TIER_1_HEAVY_MODEL;
  thinkingLevel: 'low';
  location: string;
  latencyMs: number;
  status: 'ok' | 'error';
  httpStatus?: number | null;
  error?: string;
}

export interface VertexAiDiagnosticsResult {
  ok: boolean;
  provider: 'vertex_ai';
  location: string;
  projectConfigured: boolean;
  authSource: 'service_account_json' | 'adc' | 'missing';
  checks: VertexAiModelDiagnosticCheck[];
}

/**
 * Live admin diagnostic verifying BOTH active Vertex AI models:
 * - `gemini-3.8-flash` (`LOW`)
 * - `gemini-4-hydrogen` (`LOW`)
 * Never logs or returns credentials.
 */
export async function runVertexAiDiagnostics(options?: {
  env?: Record<string, string | undefined>;
  invokeModelFn?: ExecuteRoutedGenerateContentOptions['invokeModelFn'];
}): Promise<VertexAiDiagnosticsResult> {
  const env = options?.env ?? (process.env as Record<string, string | undefined>);
  const readiness = inspectAiProviderReadiness(env);
  const location = readiness.vertexAi.location;
  const modelsToProbe: Array<typeof TIER_2_CREATIVE_MODEL | typeof TIER_1_HEAVY_MODEL> = [
    TIER_2_CREATIVE_MODEL,
    TIER_1_HEAVY_MODEL,
  ];

  const checks: VertexAiModelDiagnosticCheck[] = await Promise.all(
    modelsToProbe.map(async (model): Promise<VertexAiModelDiagnosticCheck> => {
      const startedAt = Date.now();
      try {
        await executeRoutedGenerateContent({
          task: 'byok-validate',
          provider: 'vertex_ai',
          routingProfile: 'vertex_power',
          vertexPowerMode: true,
          singleModelProbe: { model, thinkingLevel: 'low' },
          byokApiKey: '',
          backoffDelayMs: 0,
          invokeModelFn: options?.invokeModelFn,
          params: {
            contents: 'Reply with OK',
            config: {
              maxOutputTokens: 64,
            },
          },
        });
        return {
          model,
          thinkingLevel: 'low',
          location,
          latencyMs: Math.max(1, Date.now() - startedAt),
          status: 'ok',
          httpStatus: 200,
        };
      } catch (err) {
        const diag = formatAdminDiagnosticError(err);
        return {
          model,
          thinkingLevel: 'low',
          location,
          latencyMs: Math.max(1, Date.now() - startedAt),
          status: 'error',
          httpStatus: diag.code,
          error: diag.summary,
        };
      }
    })
  );

  return {
    ok: checks.every((c) => c.status === 'ok'),
    provider: 'vertex_ai',
    location,
    projectConfigured: readiness.vertexAi.projectConfigured,
    authSource: readiness.vertexAi.authSource,
    checks,
  };
}

export interface TestActiveProviderResult {
  ok: boolean;
  provider: AiProviderMode;
  routingProfile: AiRoutingProfile;
  activeRoutingProfileLabel: string;
  providerLabel: string;
  location?: string;
  modelResponded: AiRouterModel;
  status: 'Connected' | 'Error';
  latencyMs: number;
  errorCode?: number | null;
  error?: string;
  checks?: VertexAiModelDiagnosticCheck[];
}

/**
 * Runs a lightweight diagnostic request against the active server provider:
 * - On `vertex_ai` (power ON or OFF): verifies `gemini-3.8-flash` (`LOW`) and `gemini-4-hydrogen` (`LOW`) — NEVER `gemini-3.5-flash-lite`
 * - On `ai_studio`: pings `gemini-3.5-flash-lite` (`MINIMAL`)
 */
export async function testActiveAiProvider(options?: {
  provider?: AiProviderMode;
  vertexPowerMode?: boolean;
  env?: Record<string, string | undefined>;
  invokeModelFn?: ExecuteRoutedGenerateContentOptions['invokeModelFn'];
}): Promise<TestActiveProviderResult> {
  const env = options?.env ?? (process.env as Record<string, string | undefined>);
  const targetProvider = options?.provider ?? getActiveServerAiProvider(env);
  const routingProfile = resolveActiveAiRoutingProfile({
    provider: targetProvider,
    byokApiKey: '',
    vertexPowerMode: options?.vertexPowerMode,
  });
  const activeRoutingProfileLabel =
    routingProfile === 'vertex_power'
      ? 'Vertex Max Power'
      : targetProvider === 'vertex_ai'
        ? 'Vertex Standard'
        : 'AI Studio Lean';

  const vertexLocation =
    (env.GOOGLE_CLOUD_LOCATION || DEFAULT_VERTEX_LOCATION).trim() || DEFAULT_VERTEX_LOCATION;
  const providerLabel =
    targetProvider === 'vertex_ai' ? `Vertex AI — ${vertexLocation}` : 'AI Studio';
  const startedAt = Date.now();

  if (targetProvider === 'vertex_ai') {
    const primaryProbeModel: typeof TIER_1_HEAVY_MODEL | typeof TIER_2_CREATIVE_MODEL =
      routingProfile === 'vertex_power' ? TIER_1_HEAVY_MODEL : TIER_2_CREATIVE_MODEL;
    const diagResult = await runVertexAiDiagnostics({
      env,
      invokeModelFn: options?.invokeModelFn,
    });
    const failedCheck = diagResult.checks.find((c) => c.status === 'error');
    const primaryCheck =
      diagResult.checks.find((c) => c.model === primaryProbeModel) || diagResult.checks[0];

    if (diagResult.ok) {
      return {
        ok: true,
        provider: 'vertex_ai',
        routingProfile,
        activeRoutingProfileLabel,
        providerLabel,
        location: vertexLocation,
        modelResponded: primaryCheck.model,
        status: 'Connected',
        latencyMs: Math.max(1, Date.now() - startedAt),
        errorCode: null,
        checks: diagResult.checks,
      };
    }

    return {
      ok: false,
      provider: 'vertex_ai',
      routingProfile,
      activeRoutingProfileLabel,
      providerLabel,
      location: vertexLocation,
      modelResponded: failedCheck?.model ?? primaryProbeModel,
      status: 'Error',
      latencyMs: Math.max(1, Date.now() - startedAt),
      errorCode: failedCheck?.httpStatus ?? null,
      error: failedCheck?.error || 'Vertex AI model probe failed.',
      checks: diagResult.checks,
    };
  }

  const probeStep: CascadeStep = { model: TIER_3_UTILITY_MODEL, thinkingLevel: 'minimal' };
  try {
    const result = await executeRoutedGenerateContent({
      task: 'byok-validate',
      provider: targetProvider,
      routingProfile,
      vertexPowerMode: options?.vertexPowerMode,
      singleModelProbe: probeStep,
      byokApiKey: '',
      backoffDelayMs: 0,
      invokeModelFn: options?.invokeModelFn,
      params: {
        contents: 'Reply with OK',
        config: {
          maxOutputTokens: 16,
        },
      },
    });

    return {
      ok: true,
      provider: targetProvider,
      routingProfile,
      activeRoutingProfileLabel,
      providerLabel,
      modelResponded: result.modelUsed,
      status: 'Connected',
      latencyMs: Math.max(1, Date.now() - startedAt),
      errorCode: null,
    };
  } catch (err) {
    const diag = formatAdminDiagnosticError(err);
    return {
      ok: false,
      provider: targetProvider,
      routingProfile,
      activeRoutingProfileLabel,
      providerLabel,
      modelResponded: probeStep.model,
      status: 'Error',
      latencyMs: Math.max(1, Date.now() - startedAt),
      errorCode: diag.code,
      error: diag.summary,
    };
  }
}

export function stripMarkdownCodeFences(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';

  const fencedMatch = trimmed.match(/```(?:json|JSON)?\s*([\s\S]*?)```/);
  if (fencedMatch && fencedMatch[1]) {
    return fencedMatch[1].trim();
  }

  let cleaned = trimmed
    .replace(/^```(?:json|JSON)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (!cleaned.startsWith('{') && !cleaned.startsWith('[')) {
    const firstObj = cleaned.indexOf('{');
    const firstArr = cleaned.indexOf('[');
    const candidates = [firstObj, firstArr].filter((i) => i >= 0);
    if (candidates.length > 0) {
      const start = Math.min(...candidates);
      const endObj = cleaned.lastIndexOf('}');
      const endArr = cleaned.lastIndexOf(']');
      const end = Math.max(endObj, endArr);
      if (end > start) {
        cleaned = cleaned.slice(start, end + 1).trim();
      }
    }
  }

  return cleaned;
}

function extractResponseTextFromRouted(response: any): string {
  if (!response) return '';
  if (typeof response.text === 'string') return response.text;
  if (typeof response.text === 'function') {
    try {
      return String(response.text() || '');
    } catch {
      return '';
    }
  }
  const partText = response.candidates?.[0]?.content?.parts
    ?.map((p: any) => (typeof p?.text === 'string' ? p.text : ''))
    .join('');
  return typeof partText === 'string' ? partText : '';
}

function extractFinishReasonFromRouted(response: any): string {
  return String(
    response?.candidates?.[0]?.finishReason ??
      response?.candidates?.[0]?.finish_reason ??
      ''
  ).toUpperCase();
}

export interface SafeStructuredValidationResult {
  ok: boolean;
  errors?: string[];
}

export interface SafeStructuredCallOptions<T> {
  task: AiRouterTask;
  contents: any;
  systemInstruction?: string;
  responseSchema?: Record<string, unknown>;
  validate?: (parsed: unknown) => SafeStructuredValidationResult;
  buildFallback: (reason: string) => T;
  provider?: AiProviderMode;
  vertexPowerMode?: boolean;
  routingProfile?: AiRoutingProfile;
  byokApiKey?: string;
  deepReasoning?: boolean;
  reasoningOverride?: AiThinkingLevelInput;
  modelOverride?: AiRouterModel;
  highDetailVideo?: boolean;
  maxOutputTokens?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  skipCreatorContext?: boolean;
  throwOnQuotaOrAuthError?: boolean;
  cooldownTracker?: ModelCooldownTracker;
  backoffDelayMs?: number;
  invokeModelFn?: ExecuteRoutedGenerateContentOptions['invokeModelFn'];
}

export interface SafeStructuredCallResult<T> {
  ok: boolean;
  usedFallback: boolean;
  repaired: boolean;
  data: T;
  modelUsed: string;
  routingProfile: AiRoutingProfile;
  failureReason?: string;
  retryable: boolean;
}

function evaluateStructuredCandidate<T>(
  rawText: string,
  finishReason: string,
  validate?: (parsed: unknown) => SafeStructuredValidationResult
): {
  valid: boolean;
  parsed?: T;
  errors: string[];
  clippedByTokens: boolean;
} {
  const clippedByTokens = finishReason === 'MAX_TOKENS';
  const stripped = stripMarkdownCodeFences(rawText);
  if (!stripped) {
    return {
      valid: false,
      errors: [clippedByTokens ? 'Output clipped mid-generation (MAX_TOKENS).' : 'Empty JSON payload returned.'],
      clippedByTokens,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(stripped);
  } catch (err) {
    return {
      valid: false,
      errors: [
        clippedByTokens
          ? `Output clipped at MAX_TOKENS: ${(err as Error)?.message || 'SyntaxError'}`
          : `JSON syntax error: ${(err as Error)?.message || 'Invalid JSON'}`,
      ],
      clippedByTokens,
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    return {
      valid: false,
      errors: ['Parsed JSON root must be a non-null object or array.'],
      clippedByTokens,
    };
  }

  if (validate) {
    const check = validate(parsed);
    if (!check.ok) {
      return {
        valid: false,
        errors: check.errors && check.errors.length > 0 ? check.errors : ['Schema validation failed.'],
        clippedByTokens,
      };
    }
  }

  if (clippedByTokens) {
    return {
      valid: false,
      errors: ['Response hit MAX_TOKENS limit and may be truncated.'],
      clippedByTokens: true,
    };
  }

  return {
    valid: true,
    parsed: parsed as T,
    errors: [],
    clippedByTokens: false,
  };
}

/**
 * Zero-error self-healing structured JSON execution wrapper:
 * 1. Calls `executeRoutedGenerateContent` enforcing `responseMimeType: "application/json"` + `responseSchema`.
 * 2. Strips markdown fences, parses JSON, and runs deterministic validation + `finishReason !== "MAX_TOKENS"`.
 * 3. On malformed/clipped/invalid payload, triggers ONE invisible self-repair call (`task: "json-cleanup"`)
 *    sending ONLY the malformed payload + exact errors + target schema.
 * 4. If even repair fails, logs `lastStructuredFailure` in telemetry and returns typed fallback cleanly.
 */
export async function safeStructuredCall<T = Record<string, unknown>>(
  options: SafeStructuredCallOptions<T>
): Promise<SafeStructuredCallResult<T>> {
  const ctx = getActiveAiRouterContext();
  const effectiveByok = options.byokApiKey ?? ctx.byokApiKey;
  const fallbackProfile =
    options.routingProfile ??
    resolveActiveAiRoutingProfile({
      provider: options.provider,
      byokApiKey: effectiveByok,
      vertexPowerMode: options.vertexPowerMode,
    });

  let primaryRawText = '';
  let primaryModelUsed: string = TIER_2_CREATIVE_MODEL;
  let primaryRoutingProfile: AiRoutingProfile = fallbackProfile;
  let primaryErrors: string[] = [];

  const resolvedRoute = resolveTaskTierAndCascade(options.task, {
    provider: options.provider,
    byokApiKey: effectiveByok,
    vertexPowerMode: options.vertexPowerMode,
    routingProfile: options.routingProfile,
    deepReasoning: options.deepReasoning,
    reasoningOverride: options.reasoningOverride,
    modelOverride: options.modelOverride,
  });
  const timeoutMs =
    typeof options.timeoutMs === 'number' && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? Math.max(1000, Math.round(options.timeoutMs))
      : resolveDefaultAiTimeoutMs(resolvedRoute.tier, options.task);
  const deadlineMs = timeoutMs > 0 ? Date.now() + timeoutMs : 0;
  const deadlineController = new AbortController();
  const callerSignal = options.signal;
  const onCallerAbort = () => {
    deadlineController.abort(callerSignal?.reason);
  };
  if (callerSignal) {
    if (callerSignal.aborted) {
      deadlineController.abort(callerSignal.reason);
    } else {
      callerSignal.addEventListener('abort', onCallerAbort, { once: true });
    }
  }
  let deadlineTimerId: ReturnType<typeof setTimeout> | null = null;
  if (timeoutMs > 0) {
    deadlineTimerId = setTimeout(() => {
      const deadlineErr = createServerVertexTimeoutError(timeoutMs, 'Request');
      console.warn(
        `[aiRouter] abortSource=server-vertex-timeout scope=safeStructuredCall task=${options.task} timeoutMs=${timeoutMs}`
      );
      deadlineController.abort(deadlineErr);
    }, timeoutMs);
  }

  const remainingTimeoutMs = (): number | undefined => {
    if (!deadlineMs) return undefined;
    return Math.max(1_000, deadlineMs - Date.now());
  };

  const raceWithDeadline = async <R>(promise: Promise<R>): Promise<R> => {
    if (!deadlineMs) return promise;
    const remainingMs = deadlineMs - Date.now();
    if (remainingMs <= 0) {
      const deadlineErr = createServerVertexTimeoutError(timeoutMs, 'Request');
      deadlineController.abort(deadlineErr);
      throw deadlineErr;
    }
    let timerId: ReturnType<typeof setTimeout> | null = null;
    try {
      return await Promise.race([
        promise,
        new Promise<never>((_, reject) => {
          timerId = setTimeout(() => {
            const timeoutErr = createServerVertexTimeoutError(timeoutMs, 'Request');
            deadlineController.abort(timeoutErr);
            reject(timeoutErr);
          }, remainingMs);
        }),
      ]);
    } finally {
      if (timerId !== null) clearTimeout(timerId);
    }
  };

  try {
  try {
    const routed = await raceWithDeadline(
      executeRoutedGenerateContent({
        task: options.task,
        provider: options.provider,
        vertexPowerMode: options.vertexPowerMode,
        routingProfile: options.routingProfile,
        byokApiKey: effectiveByok,
        deepReasoning: options.deepReasoning,
        reasoningOverride: options.reasoningOverride,
        modelOverride: options.modelOverride,
        highDetailVideo: options.highDetailVideo,
        cooldownTracker: options.cooldownTracker,
        backoffDelayMs: options.backoffDelayMs,
        timeoutMs: remainingTimeoutMs(),
        signal: deadlineController.signal,
        invokeModelFn: options.invokeModelFn,
        params: {
          contents: options.contents,
          config: {
            ...(options.systemInstruction ? { systemInstruction: options.systemInstruction } : {}),
            ...(options.maxOutputTokens ? { maxOutputTokens: options.maxOutputTokens } : {}),
            ...(options.skipCreatorContext ? { __skipCreatorContext: true } : {}),
            responseMimeType: 'application/json',
            ...(options.responseSchema ? { responseSchema: options.responseSchema } : {}),
          },
        },
      })
    );

    primaryModelUsed = routed.modelUsed;
    primaryRoutingProfile = routed.routingProfile;
    primaryRawText = extractResponseTextFromRouted(routed.response);
    const finishReason = extractFinishReasonFromRouted(routed.response);

    const evaluated = evaluateStructuredCandidate<T>(
      primaryRawText,
      finishReason,
      options.validate
    );

    if (evaluated.valid && evaluated.parsed !== undefined) {
      return {
        ok: true,
        usedFallback: false,
        repaired: false,
        data: evaluated.parsed,
        modelUsed: primaryModelUsed,
        routingProfile: primaryRoutingProfile,
        retryable: false,
      };
    }

    primaryErrors = evaluated.errors;
  } catch (err) {
    const info = extractUpstreamErrorInfo(err);
    const overload = isRateLimitOrTransientOverloadError(err);
    if (
      options.throwOnQuotaOrAuthError &&
      (err instanceof AllModelsExhaustedError ||
        overload.is429 ||
        overload.isTransient503 ||
        info.isAuthOrConfigError ||
        info.statusCode === 400 ||
        info.statusCode === 401 ||
        info.statusCode === 403 ||
        info.statusCode === 404)
    ) {
      throw err;
    }
    const effectiveErr =
      deadlineController.signal.aborted &&
      !callerSignal?.aborted &&
      deadlineController.signal.reason instanceof Error
        ? deadlineController.signal.reason
        : err;
    const diag = formatAdminDiagnosticError(effectiveErr);
    const reason =
      (effectiveErr as any)?.__abortSource === 'server-vertex-timeout' ||
      /this operation was aborted/i.test(diag.summary || '')
        ? sanitizeAiErrorMessageForUi(effectiveErr)
        : diag.summary || sanitizeAiErrorMessageForUi(effectiveErr);
    recordAiRouterStructuredFailure({
      byokApiKey: effectiveByok,
      task: options.task,
      reason,
    });
    return {
      ok: false,
      usedFallback: true,
      repaired: false,
      data: options.buildFallback(reason),
      modelUsed: primaryModelUsed,
      routingProfile: primaryRoutingProfile,
      failureReason: reason,
      retryable: true,
    };
  }

  // Invisible 1-shot self-repair pass on `json-cleanup`: send ONLY malformed payload + errors (+ schema if set)
  const repairPrompt = [
    'Repair this malformed or clipped JSON response so it is strictly valid JSON.',
    'Do not add commentary or markdown fences. Return ONLY valid JSON matching every required field.',
    `VALIDATION ERRORS: ${primaryErrors.join(' | ')}`,
    ...(options.responseSchema
      ? [`TARGET JSON SCHEMA: ${JSON.stringify(options.responseSchema)}`]
      : []),
    'MALFORMED / CLIPPED PAYLOAD:',
    primaryRawText.slice(0, 14000) || '(empty)',
  ].join('\n\n');

  try {
    const repairResult = await raceWithDeadline(
      executeRoutedGenerateContent({
        task: 'json-cleanup',
        provider: options.provider,
        vertexPowerMode: options.vertexPowerMode,
        routingProfile: options.routingProfile,
        byokApiKey: effectiveByok,
        cooldownTracker: options.cooldownTracker,
        backoffDelayMs: options.backoffDelayMs,
        timeoutMs: remainingTimeoutMs(),
        signal: deadlineController.signal,
        invokeModelFn: options.invokeModelFn,
        params: {
          contents: repairPrompt,
          config: {
            __skipCreatorContext: true,
            maxOutputTokens: Math.max(
              options.maxOutputTokens || 0,
              resolveMaxOutputTokensForTask(options.task, primaryRoutingProfile),
              resolveMaxOutputTokensForTask('json-cleanup', primaryRoutingProfile),
              4096
            ),
            responseMimeType: 'application/json',
            ...(options.responseSchema ? { responseSchema: options.responseSchema } : {}),
          },
        },
      })
    );

    const repairRawText = extractResponseTextFromRouted(repairResult.response);
    const repairFinishReason = extractFinishReasonFromRouted(repairResult.response);
    const repairedEval = evaluateStructuredCandidate<T>(
      repairRawText,
      repairFinishReason,
      options.validate
    );

    if (repairedEval.valid && repairedEval.parsed !== undefined) {
      recordAiRouterStructuredRepair({ byokApiKey: effectiveByok });
      return {
        ok: true,
        usedFallback: false,
        repaired: true,
        data: repairedEval.parsed,
        modelUsed: repairResult.modelUsed,
        routingProfile: repairResult.routingProfile,
        retryable: false,
      };
    }

    const combinedReason = `Self-repair validation failed: ${repairedEval.errors.join(' | ')} (initial: ${primaryErrors.join(' | ')})`;
    recordAiRouterStructuredFailure({
      byokApiKey: effectiveByok,
      task: options.task,
      reason: combinedReason,
    });
    return {
      ok: false,
      usedFallback: true,
      repaired: false,
      data: options.buildFallback(combinedReason),
      modelUsed: repairResult.modelUsed,
      routingProfile: repairResult.routingProfile,
      failureReason: combinedReason,
      retryable: true,
    };
  } catch (repairErr) {
    const repairDiag = formatAdminDiagnosticError(repairErr);
    const combinedReason = `Self-repair failed (${repairDiag.summary}); initial error: ${primaryErrors.join(' | ')}`;
    recordAiRouterStructuredFailure({
      byokApiKey: effectiveByok,
      task: options.task,
      reason: combinedReason,
    });
    return {
      ok: false,
      usedFallback: true,
      repaired: false,
      data: options.buildFallback(combinedReason),
      modelUsed: primaryModelUsed,
      routingProfile: primaryRoutingProfile,
      failureReason: combinedReason,
      retryable: true,
    };
  }
  } finally {
    if (deadlineTimerId !== null) clearTimeout(deadlineTimerId);
    if (callerSignal) callerSignal.removeEventListener('abort', onCallerAbort);
  }
}

export interface ChainStepStreamEntity {
  type: string;
  id: string;
  title: string;
  navigateTarget?: Record<string, unknown>;
}

export interface ChainStepStreamEvent {
  batchId: string;
  stepIndex: number;
  totalSteps: number;
  label: string;
  status: 'running' | 'done' | 'failed';
  toolName?: string;
  error?: string;
  entity?: ChainStepStreamEntity;
}

export interface AgentToolExecutionOutcome {
  ok?: boolean;
  label?: string;
  error?: string;
  hint?: string;
  requiresConfirmation?: boolean;
  entity?: ChainStepStreamEntity;
  assetLink?: {
    kind:
      | 'script'
      | 'carousel'
      | 'stories'
      | 'visual-blueprint'
      | 'visual_project'
      | 'filming-mode'
      | 'board'
      | 'creator-memory';
    id?: string;
    label: string;
    targetView: string;
  };
  [key: string]: unknown;
}

export interface CopilotAgentStepRecord {
  id: string;
  stepIndex: number;
  toolName: string;
  label: string;
  status: 'running' | 'completed' | 'failed' | 'blocked' | 'requires_confirmation';
  assetLink?: AgentToolExecutionOutcome['assetLink'];
  errorHint?: string;
}

export interface RunCrossAppCopilotAgentTurnOptions {
  task?: AiRouterTask;
  systemInstruction: string;
  initialContents: any[];
  functionDeclarations: any[];
  maxSteps?: number;
  toolTimeoutMs?: number;
  abortSignal?: AbortSignal;
  provider?: AiProviderMode;
  vertexPowerMode?: boolean;
  routingProfile?: AiRoutingProfile;
  byokApiKey?: string;
  deepReasoning?: boolean;
  describeToolStep?: (toolName: string, args: Record<string, unknown>) => string;
  executeTool: (
    toolName: string,
    args: Record<string, unknown>,
    stepIndex: number
  ) => Promise<AgentToolExecutionOutcome> | AgentToolExecutionOutcome;
  onStepEvent?: (step: CopilotAgentStepRecord) => void;
  invokeModelFn?: ExecuteRoutedGenerateContentOptions['invokeModelFn'];
}

export interface RunCrossAppCopilotAgentTurnResult {
  replyText: string;
  steps: CopilotAgentStepRecord[];
  lockedModel: AiRouterModel;
  lockedProvider: AiProviderMode;
  lockedThinkingLevel: AiThinkingLevelInput;
  circuitBreakerTripped: boolean;
  aborted: boolean;
  contentsHistory: any[];
}

function extractFunctionCallsFromResponse(response: any): Array<{
  id?: string;
  name: string;
  args: Record<string, unknown>;
}> {
  const direct = Array.isArray(response?.functionCalls) ? response.functionCalls : [];
  if (direct.length > 0) {
    return direct
      .filter((fc: any) => fc && typeof fc.name === 'string')
      .map((fc: any) => ({
        ...(fc.id ? { id: String(fc.id) } : {}),
        name: String(fc.name),
        args: fc.args && typeof fc.args === 'object' ? (fc.args as Record<string, unknown>) : {},
      }));
  }
  const parts = response?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return [];
  const extracted: Array<{ id?: string; name: string; args: Record<string, unknown> }> = [];
  for (const part of parts) {
    if (part?.functionCall && typeof part.functionCall.name === 'string') {
      extracted.push({
        ...(part.functionCall.id ? { id: String(part.functionCall.id) } : {}),
        name: String(part.functionCall.name),
        args:
          part.functionCall.args && typeof part.functionCall.args === 'object'
            ? (part.functionCall.args as Record<string, unknown>)
            : {},
      });
    }
  }
  return extracted;
}

function stableToolCallSignature(toolName: string, args: Record<string, unknown>): string {
  const normalize = (val: unknown): unknown => {
    if (val === null || val === undefined) return null;
    if (Array.isArray(val)) return val.map(normalize);
    if (typeof val === 'object') {
      const sorted = Object.keys(val as Record<string, unknown>).sort();
      const out: Record<string, unknown> = {};
      for (const k of sorted) {
        out[k] = normalize((val as Record<string, unknown>)[k]);
      }
      return out;
    }
    if (typeof val === 'string') return val.trim().toLowerCase();
    return val;
  };
  return `${toolName.trim()}::${JSON.stringify(normalize(args))}`;
}

/**
 * Isolated Google Search grounding helper for the `search_live_web_trends` agent tool.
 * Runs in a separate routed call so `googleSearch` never conflicts with custom `functionDeclarations`.
 */
export async function executeIsolatedGoogleSearchGrounding(params: {
  query: string;
  nicheContext?: string;
  byokApiKey?: string;
  provider?: AiProviderMode;
  invokeModelFn?: ExecuteRoutedGenerateContentOptions['invokeModelFn'];
}): Promise<{
  summary: string;
  citations: Array<{ title: string; uri: string }>;
  modelUsed: AiRouterModel;
}> {
  const cleanQuery = String(params.query || '').trim().slice(0, 300);
  if (!cleanQuery) {
    return {
      summary: 'No search query provided.',
      citations: [],
      modelUsed: TIER_2_CREATIVE_MODEL,
    };
  }

  const prompt = [
    `Search live web trends and current creator examples for: "${cleanQuery}"`,
    params.nicheContext ? `Creator Niche Context: ${params.nicheContext.slice(0, 400)}` : '',
    'Provide a concise, factual 3-5 bullet summary of current hooks, angles, and trends with verified public sources.',
  ]
    .filter(Boolean)
    .join('\n');

  const routed = await executeRoutedGenerateContent({
    task: 'research-skill',
    provider: params.provider,
    byokApiKey: params.byokApiKey,
    invokeModelFn: params.invokeModelFn,
    params: {
      contents: prompt,
      config: {
        __skipCreatorContext: true,
        tools: [{ googleSearch: {} }],
      },
    },
  });

  const summary = extractResponseTextFromRouted(routed.response) || 'Completed live web trend lookup.';
  const rawChunks = routed.response?.candidates?.[0]?.groundingMetadata?.groundingChunks;
  const citations: Array<{ title: string; uri: string }> = [];
  const seenUris = new Set<string>();
  if (Array.isArray(rawChunks)) {
    for (const chunk of rawChunks) {
      const uri = typeof chunk?.web?.uri === 'string' ? chunk.web.uri.trim() : '';
      const title =
        typeof chunk?.web?.title === 'string' && chunk.web.title.trim()
          ? chunk.web.title.trim()
          : uri;
      if (uri && /^https?:\/\//i.test(uri) && !seenUris.has(uri)) {
        seenUris.add(uri);
        citations.push({ title: title.slice(0, 120), uri });
      }
    }
  }

  return {
    summary,
    citations: citations.slice(0, 8),
    modelUsed: routed.modelUsed,
  };
}

/**
 * Multi-step Cross-App Agent loop for YouTuMax Copilot (Pass C2):
 * - Enforces Thought-Signature integrity by appending the exact unmodified model `Content` object (`candidates[0].content`)
 * - Locks the resolved model + provider on Step 0 for the entire multi-step turn (never switches models mid-loop)
 * - Supports parallel and sequential tool execution (max 6 steps per turn, 25s timeout per tool)
 * - Self-corrects tool errors by returning `{ ok: false, error, hint }` inside `functionResponse`
 * - Blocks duplicate `(toolName + normalizedArgs)` loops via a per-turn Circuit Breaker
 */
export async function runCrossAppCopilotAgentTurn(
  options: RunCrossAppCopilotAgentTurnOptions
): Promise<RunCrossAppCopilotAgentTurnResult> {
  const task = options.task ?? 'copilot-chat';
  const maxSteps = Math.min(Math.max(options.maxSteps ?? 6, 1), 6);
  const toolTimeoutMs = options.toolTimeoutMs ?? 25_000;
  const workingContents: any[] = [...options.initialContents];
  const recordedSteps: CopilotAgentStepRecord[] = [];
  const callSignatureCounts = new Map<string, number>();

  let lockedModel: AiRouterModel = TIER_2_CREATIVE_MODEL;
  let lockedProvider: AiProviderMode =
    options.provider ?? resolveEffectiveProviderAndKey({ byokApiKey: options.byokApiKey }).provider;
  let lockedThinkingLevel: AiThinkingLevelInput = 'medium';
  let isModelLocked = false;
  let circuitBreakerTripped = false;
  let latestReplyText = '';
  let stepCounter = 0;

  for (let turnIdx = 0; turnIdx <= maxSteps; turnIdx++) {
    if (options.abortSignal?.aborted) {
      return {
        replyText: latestReplyText || 'Stopped by you.',
        steps: recordedSteps,
        lockedModel,
        lockedProvider,
        lockedThinkingLevel,
        circuitBreakerTripped,
        aborted: true,
        contentsHistory: workingContents,
      };
    }

    const allowToolsThisTurn =
      turnIdx < maxSteps &&
      !circuitBreakerTripped &&
      Array.isArray(options.functionDeclarations) &&
      options.functionDeclarations.length > 0;

    const routedStep: RoutedGenerateResult = await executeRoutedGenerateContent({
      task,
      provider: isModelLocked ? lockedProvider : options.provider,
      vertexPowerMode: options.vertexPowerMode,
      routingProfile: options.routingProfile,
      byokApiKey: options.byokApiKey,
      deepReasoning: options.deepReasoning,
      // Lock the exact model & thinkingLevel after Step 0 so thoughtSignature stays 100% valid across turns
      ...(isModelLocked
        ? {
            singleModelProbe: {
              model: lockedModel,
              thinkingLevel: lockedThinkingLevel,
            },
          }
        : {}),
      invokeModelFn: options.invokeModelFn,
      params: {
        contents: workingContents,
        config: {
          __skipCreatorContext: true,
          systemInstruction: options.systemInstruction,
          ...(allowToolsThisTurn
            ? {
                tools: [{ functionDeclarations: options.functionDeclarations }],
              }
            : {}),
        },
      },
    });

    if (!isModelLocked) {
      lockedModel = routedStep.modelUsed;
      lockedProvider = routedStep.provider;
      lockedThinkingLevel = routedStep.thinkingLevelUsed;
      isModelLocked = true;
    }

    const stepText = extractResponseTextFromRouted(routedStep.response);
    if (stepText) {
      latestReplyText = stepText;
    }

    const functionCalls = allowToolsThisTurn
      ? extractFunctionCallsFromResponse(routedStep.response)
      : [];

    if (functionCalls.length === 0) {
      break;
    }

    // MANDATORY THOUGHT-SIGNATURE INTEGRITY:
    // Append the exact unmodified model Content object (preserving all parts and thoughtSignature fields)
    const exactModelContent = routedStep.response?.candidates?.[0]?.content ?? {
      role: 'model',
      parts: functionCalls.map((fc) => ({
        functionCall: {
          ...(fc.id ? { id: fc.id } : {}),
          name: fc.name,
          args: fc.args,
        },
      })),
    };
    workingContents.push(exactModelContent);

    // Execute all requested tool calls in parallel (up to remaining step budget)
    const remainingBudget = Math.max(0, maxSteps - stepCounter);
    const callsToRun = functionCalls.slice(0, Math.max(1, remainingBudget));

    const functionResponseParts = await Promise.all(
      callsToRun.map(async (fc, parallelIdx) => {
        const currentStepIndex = stepCounter + parallelIdx + 1;
        const stepId = `step-${currentStepIndex}-${fc.name}`;
        const initialLabel =
          options.describeToolStep?.(fc.name, fc.args) ||
          `Running ${fc.name.replace(/_/g, ' ')}...`;

        const sig = stableToolCallSignature(fc.name, fc.args);
        const callCount = (callSignatureCounts.get(sig) ?? 0) + 1;
        callSignatureCounts.set(sig, callCount);

        // Loop Circuit Breaker: block if exact same (toolName + normalizedArgs) repeats twice
        if (callCount >= 2) {
          circuitBreakerTripped = true;
          const blockedRecord: CopilotAgentStepRecord = {
            id: stepId,
            stepIndex: currentStepIndex,
            toolName: fc.name,
            label: `Circuit breaker: skipped duplicate ${fc.name.replace(/_/g, ' ')}`,
            status: 'blocked',
          };
          recordedSteps.push(blockedRecord);
          options.onStepEvent?.(blockedRecord);

          return {
            functionResponse: {
              ...(fc.id ? { id: fc.id } : {}),
              name: fc.name,
              response: {
                ok: false,
                circuitBreakerTripped: true,
                error: `Duplicate call to "${fc.name}" with identical arguments was blocked by the Loop Circuit Breaker.`,
                hint: 'Do not call this tool again. Summarize clearly for the user using the results you already have.',
              },
            },
          };
        }

        const runningRecord: CopilotAgentStepRecord = {
          id: stepId,
          stepIndex: currentStepIndex,
          toolName: fc.name,
          label: initialLabel,
          status: 'running',
        };
        recordedSteps.push(runningRecord);
        options.onStepEvent?.(runningRecord);

        let timer: ReturnType<typeof setTimeout> | null = null;
        try {
          if (options.abortSignal?.aborted) {
            throw new Error('COPILOT_RUN_ABORTED');
          }

          const timeoutPromise = new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              reject(
                new Error(
                  `Tool "${fc.name}" timed out after ${Math.round(toolTimeoutMs / 1000)}s.`
                )
              );
            }, toolTimeoutMs);
          });

          const outcome = await Promise.race([
            Promise.resolve(options.executeTool(fc.name, fc.args, currentStepIndex)),
            timeoutPromise,
          ]);

          const isOk = outcome?.ok !== false;
          const status: CopilotAgentStepRecord['status'] = outcome?.requiresConfirmation
            ? 'requires_confirmation'
            : isOk
              ? 'completed'
              : 'failed';

          const updatedRecord: CopilotAgentStepRecord = {
            id: stepId,
            stepIndex: currentStepIndex,
            toolName: fc.name,
            label: outcome?.label || initialLabel,
            status,
            ...(outcome?.assetLink ? { assetLink: outcome.assetLink } : {}),
            ...(typeof outcome?.hint === 'string' ? { errorHint: outcome.hint } : {}),
          };

          const existingIdx = recordedSteps.findIndex((r) => r.id === stepId);
          if (existingIdx >= 0) {
            recordedSteps[existingIdx] = updatedRecord;
          }
          options.onStepEvent?.(updatedRecord);

          return {
            functionResponse: {
              ...(fc.id ? { id: fc.id } : {}),
              name: fc.name,
              response: {
                ok: isOk,
                ...outcome,
              },
            },
          };
        } catch (toolErr) {
          const errMessage =
            toolErr instanceof Error ? toolErr.message : String(toolErr || 'Tool execution error');
          if (errMessage === 'COPILOT_RUN_ABORTED') {
            throw toolErr;
          }
          const hint = `Check parameter types/required fields for "${fc.name}" and retry with corrected parameters, or answer using activeViewContext.`;
          const failedRecord: CopilotAgentStepRecord = {
            id: stepId,
            stepIndex: currentStepIndex,
            toolName: fc.name,
            label: `${initialLabel} (self-correcting)`,
            status: 'failed',
            errorHint: hint,
          };
          const existingIdx = recordedSteps.findIndex((r) => r.id === stepId);
          if (existingIdx >= 0) {
            recordedSteps[existingIdx] = failedRecord;
          }
          options.onStepEvent?.(failedRecord);

          return {
            functionResponse: {
              ...(fc.id ? { id: fc.id } : {}),
              name: fc.name,
              response: {
                ok: false,
                error: errMessage,
                hint,
              },
            },
          };
        } finally {
          if (timer) clearTimeout(timer);
        }
      })
    );

    stepCounter += callsToRun.length;

    workingContents.push({
      role: 'user',
      parts: functionResponseParts,
    });

    if (stepCounter >= maxSteps) {
      // Force one final synthesis turn without tools
      circuitBreakerTripped = true;
    }
  }

  return {
    replyText: latestReplyText,
    steps: recordedSteps,
    lockedModel,
    lockedProvider,
    lockedThinkingLevel,
    circuitBreakerTripped,
    aborted: Boolean(options.abortSignal?.aborted),
    contentsHistory: workingContents,
  };
}

export interface SynthesizeCopilotFinalReplyOptions {
  task?: AiRouterTask;
  userPrompt: string;
  systemInstruction?: string;
  isDiscoveryMode?: boolean;
  steps?: CopilotAgentStepRecord[];
  toolOutputsSummary?: string;
  videoSearchOutcome?: {
    requested: boolean;
    matchedCount: number;
    platformLabel?: string;
  };
  lockedModel?: AiRouterModel;
  provider?: AiProviderMode;
  vertexPowerMode?: boolean;
  byokApiKey?: string;
  invokeModelFn?: ExecuteRoutedGenerateContentOptions['invokeModelFn'];
}

/**
 * Lightweight routed final synthesis pass triggered automatically whenever an agent turn
 * finishes with empty or minimal (< 30 char) text after tool execution, guaranteeing a
 * substantive, domain-useful response instead of a blank bubble or ghost placeholder.
 */
export async function synthesizeCopilotFinalReply(
  options: SynthesizeCopilotFinalReplyOptions
): Promise<string> {
  const stepLines = (options.steps || [])
    .slice(0, 8)
    .map((s) => `- ${s.toolName}: ${s.status} (${s.label})`)
    .join('\n');

  const noVideosRule =
    options.videoSearchOutcome?.requested && (options.videoSearchOutcome.matchedCount ?? 0) === 0
      ? `LIVE VIDEO SEARCH STATUS: Pass 1 + Pass 2 searches ran for ${options.videoSearchOutcome.platformLabel || 'short-form videos'} and 0 verified high-relevance clips survived quality filtering.
MANDATORY STRUCTURE:
1. Open with 1 crisp, honest sentence: "No verified high-relevance ${options.videoSearchOutcome.platformLabel || 'videos'} matched this exact filter right now." (NEVER invent fake URLs, handles, or view counts.)
2. Immediately deliver actionable creative value tailored strictly to the user's topic using ### headings and concise bullets: 3 distinct format/pacing formulas, 3 concrete 0-3s spoken/visual hook angles (with > "..." quote blocks), and shoot/edit execution tips.`
      : '';

  const discoveryIsolation = options.isDiscoveryMode
    ? 'PURE DISCOVERY ISOLATION: Answer strictly about the topic requested. Do NOT mention personal handles, active workspace scripts, or unrelated brand gear.'
    : '';

  const prompt = [
    `USER REQUEST:\n${String(options.userPrompt || '').slice(0, 1200)}`,
    stepLines ? `COMPLETED AGENT TOOL STEPS:\n${stepLines}` : '',
    options.toolOutputsSummary ? `GATHERED CONTEXT & TOOL RESULTS:\n${options.toolOutputsSummary.slice(0, 3500)}` : '',
    noVideosRule,
    discoveryIsolation,
    'Write a crisp, high-signal markdown response (at least 3-5 structured points with ### headings and concise * **Label:** bullets) directly answering the user.',
  ]
    .filter(Boolean)
    .join('\n\n');

  const routed = await executeRoutedGenerateContent({
    task: options.task ?? 'copilot-chat',
    provider: options.provider,
    vertexPowerMode: options.vertexPowerMode,
    byokApiKey: options.byokApiKey,
    ...(options.lockedModel
      ? {
          singleModelProbe: {
            model: options.lockedModel,
            thinkingLevel: 'low',
          },
        }
      : {}),
    invokeModelFn: options.invokeModelFn,
    params: {
      contents: prompt,
      config: {
        __skipCreatorContext: true,
        ...(options.systemInstruction ? { systemInstruction: options.systemInstruction } : {}),
      },
    },
  });

  return extractResponseTextFromRouted(routed.response).trim();
}

export const TTS_API_MODEL = 'gemini-3.8-flash-lite-tts';
const ALLOWED_TTS_VOICES = new Set(['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr']);

export interface ExecuteTtsCallOptions {
  text: string;
  voiceName?: string;
  style?: string;
  provider?: AiProviderMode;
  byokApiKey?: string | null;
  cooldownTracker?: ModelCooldownTracker;
  /** Optional test hook to mock TTS SDK invocation without real network calls */
  invokeTtsFn?: (args: {
    model: string;
    provider: AiProviderMode;
    apiVersion: string;
    apiKey: string;
    contents: unknown;
    config: unknown;
  }) => Promise<any>;
}

export interface ExecuteTtsCallResult {
  ok: boolean;
  audioBase64?: string;
  mimeType?: string;
  voiceName: string;
  modelUsed: string;
  providerUsed: AiProviderMode | 'browser_speech';
  fallbackToBrowserSpeech: boolean;
  reason?: string;
}

/**
 * Routes Studio Voice TTS strictly through `aiRouter` with BYOK support, router telemetry,
 * cooldown handling, and explicit AI Studio key-pool / browser Web Speech fallback when
 * Vertex AI is active (since `gemini-3.8-flash-lite-tts` audio modality requires AI Studio `v1beta`).
 */
export async function executeTtsCall(
  options: ExecuteTtsCallOptions
): Promise<ExecuteTtsCallResult> {
  const ctx = getActiveAiRouterContext();
  const resolved = resolveEffectiveProviderAndKey({
    provider: options.provider ?? ctx.provider,
    byokApiKey: options.byokApiKey !== undefined ? options.byokApiKey : ctx.byokApiKey,
  });

  const cleanText = typeof options.text === 'string' ? options.text.trim().slice(0, 1200) : '';
  const selectedVoice =
    typeof options.voiceName === 'string' && ALLOWED_TTS_VOICES.has(options.voiceName)
      ? options.voiceName
      : 'Fenrir';
  const safeStyle =
    typeof options.style === 'string' && options.style.trim()
      ? options.style.trim().slice(0, 120)
      : 'Confident, concise film director on set, warm and natural';

  if (!cleanText) {
    return {
      ok: false,
      voiceName: selectedVoice,
      modelUsed: TTS_API_MODEL,
      providerUsed: 'browser_speech',
      fallbackToBrowserSpeech: true,
      reason: 'Text is required for studio voice playback.',
    };
  }

  // Resolve an AI Studio key (honoring BYOK first, then server AI Studio key pool even when Vertex AI is primary)
  const serverAiStudioKeys = parseGeminiApiKeyPool(
    process.env as Record<string, string | undefined>
  );
  const ttsApiKey = resolved.byokApiKey || serverAiStudioKeys[0] || '';
  const keyScope = ModelCooldownTracker.getKeyScope(resolved.byokApiKey);
  const tracker = options.cooldownTracker ?? globalModelCooldownTracker;

  if (!ttsApiKey) {
    return {
      ok: false,
      voiceName: selectedVoice,
      modelUsed: TTS_API_MODEL,
      providerUsed: 'browser_speech',
      fallbackToBrowserSpeech: true,
      reason:
        resolved.provider === 'vertex_ai'
          ? 'Vertex AI is active without an AI Studio TTS fallback key; using browser Web Speech.'
          : 'GEMINI_API_KEY is not configured; using browser Web Speech.',
    };
  }

  if (tracker.isCoolingDown(keyScope, TTS_API_MODEL)) {
    return {
      ok: false,
      voiceName: selectedVoice,
      modelUsed: TTS_API_MODEL,
      providerUsed: 'browser_speech',
      fallbackToBrowserSpeech: true,
      reason: 'Studio voice TTS is temporarily cooling down; using browser Web Speech.',
    };
  }

  const contents = [
    {
      role: 'user',
      parts: [
        {
          text: cleanText,
          speechMetadata: {
            style: safeStyle,
          },
        },
      ],
    },
  ];
  const config = {
    responseModalities: ['AUDIO'],
    speechConfig: {
      voiceConfig: {
        prebuiltVoiceConfig: { voiceName: selectedVoice },
      },
    },
  };

  try {
    const response = options.invokeTtsFn
      ? await options.invokeTtsFn({
          model: TTS_API_MODEL,
          provider: 'ai_studio',
          apiVersion: 'v1beta',
          apiKey: ttsApiKey,
          contents,
          config,
        })
      : await getGenAIClient({
          provider: 'ai_studio',
          apiKey: ttsApiKey,
          apiVersion: 'v1beta',
        }).models.generateContent({
          model: TTS_API_MODEL,
          contents: contents as never,
          config: config as never,
        });

    const base64Audio = response?.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio || typeof base64Audio !== 'string') {
      return {
        ok: false,
        voiceName: selectedVoice,
        modelUsed: TTS_API_MODEL,
        providerUsed: 'browser_speech',
        fallbackToBrowserSpeech: true,
        reason: 'No audio stream returned from Gemini TTS; falling back to browser Web Speech.',
      };
    }

    recordAiRouterUsage({
      keyScope,
      task: 'voice-turn',
      model: TTS_API_MODEL,
      tier: 'utility',
      response,
    });

    return {
      ok: true,
      audioBase64: base64Audio,
      mimeType: 'audio/wav',
      voiceName: selectedVoice,
      modelUsed: TTS_API_MODEL,
      providerUsed: 'ai_studio',
      fallbackToBrowserSpeech: false,
    };
  } catch (err) {
    const overload = isRateLimitOrTransientOverloadError(err);
    if (overload.is429 || overload.isTransient503) {
      tracker.markRateLimited(keyScope, TTS_API_MODEL, DEFAULT_MODEL_COOLDOWN_MS);
    }
    recordAiRouterError({
      keyScope,
      provider: 'ai_studio',
      model: TTS_API_MODEL,
      err,
    });
    const diag = formatAdminDiagnosticError(err);
    return {
      ok: false,
      voiceName: selectedVoice,
      modelUsed: TTS_API_MODEL,
      providerUsed: 'browser_speech',
      fallbackToBrowserSpeech: true,
      reason: diag.summary || sanitizeAiErrorMessageForUi(err),
    };
  }
}

export interface ExecuteRoutedGenerateContentStreamOptions
  extends Omit<ExecuteRoutedGenerateContentOptions, 'invokeModelFn'> {
  onTextDelta?: (deltaText: string) => void;
  onChunk?: (chunk: any) => void;
  invokeStreamFn?: (ctx: {
    provider: AiProviderMode;
    apiKey: string;
    model: AiRouterModel;
    thinkingLevel: AiThinkingLevelInput;
    requestParams: Record<string, any>;
  }) => Promise<AsyncIterable<any>> | AsyncIterable<any>;
}

export interface RoutedGenerateStreamResult {
  text: string;
  functionCalls: Array<{ id?: string; name: string; args: Record<string, any> }>;
  modelContent: { role: 'model'; parts: any[] };
  provider: AiProviderMode;
  routingProfile: AiRoutingProfile;
  modelUsed: AiRouterModel;
  thinkingLevelUsed: AiThinkingLevelInput;
  tier: AiRouterTier;
  task: AiRouterTask;
  attemptedModels: AiRouterModel[];
  usedByok: boolean;
  firstTokenLatencyMs: number | null;
  lastChunk: any;
}

/**
 * True token-by-token streaming wrapper over `@google/genai` `models.generateContentStream`
 * with full Vertex AI sanitization, routing profile, cooldown, and AbortController timeout parity.
 */
export async function executeRoutedGenerateContentStream(
  options: ExecuteRoutedGenerateContentStreamOptions
): Promise<RoutedGenerateStreamResult> {
  const ctx = getActiveAiRouterContext();
  const task = options.task || inferTaskFromGenerateParams(options.params);
  const {
    provider: effectiveProvider,
    usedByok,
    byokApiKey: byokKey,
  } = resolveEffectiveProviderAndKey({
    provider: options.provider,
    byokApiKey: options.byokApiKey,
  });

  const keyScope = ModelCooldownTracker.getKeyScope(byokKey || undefined);
  const cooldownScope = `${effectiveProvider}::${keyScope}`;
  const deepReasoning = Boolean(options.deepReasoning ?? ctx.deepReasoning);
  const highDetailVideo = Boolean(
    options.highDetailVideo ??
      ctx.highDetailVideo ??
      options.params?.__highDetailVideo
  );
  const tracker = options.cooldownTracker ?? globalModelCooldownTracker;
  const nowFn = options.nowFn ?? Date.now;
  const backoffDelayMs = options.backoffDelayMs ?? 350;
  const routingProfile: AiRoutingProfile =
    options.routingProfile ??
    resolveActiveAiRoutingProfile({
      provider: effectiveProvider,
      byokApiKey: byokKey,
      vertexPowerMode: options.vertexPowerMode,
    });

  const route = resolveTaskTierAndCascade(task, {
    deepReasoning,
    reasoningOverride: options.reasoningOverride,
    routingProfile,
    provider: effectiveProvider,
    byokApiKey: byokKey,
    vertexPowerMode: options.vertexPowerMode,
  });
  const hasVideo = hasMultimodalVideoPayload(options.params?.contents);

  const attemptedModels: AiRouterModel[] = [];
  let lastError: unknown = null;

  const isSingleModelProbe = task === 'byok-validate' || Boolean(options.singleModelProbe);
  const activeCascade = isSingleModelProbe
    ? [options.singleModelProbe ?? route.cascade[0]]
    : route.cascade.filter(
        (step) => !tracker.isCoolingDown(cooldownScope, step.model, nowFn())
      );

  const stepsToRun: CascadeStep[] =
    activeCascade.length > 0
      ? activeCascade
      : [route.cascade[route.cascade.length - 1]];

  const vertexLocation =
    effectiveProvider === 'vertex_ai'
      ? (process.env.GOOGLE_CLOUD_LOCATION || DEFAULT_VERTEX_LOCATION).trim() ||
        DEFAULT_VERTEX_LOCATION
      : undefined;

  for (let stepIndex = 0; stepIndex < stepsToRun.length; stepIndex++) {
    const rawStep = stepsToRun[stepIndex];
    const hasMoreStepsInCascade = stepIndex < stepsToRun.length - 1;

    const vertexSanitizedStep =
      effectiveProvider === 'vertex_ai'
        ? sanitizeVertexRequest(rawStep.model, options.params?.config, {
            thinkingLevel: rawStep.thinkingLevel,
            location: vertexLocation,
          })
        : null;

    const step: CascadeStep = vertexSanitizedStep
      ? {
          model: vertexSanitizedStep.model,
          thinkingLevel: vertexSanitizedStep.thinkingLevel,
        }
      : rawStep;

    attemptedModels.push(step.model);

    const sanitizedConfig = buildSanitizedModelConfig({
      model: step.model,
      thinkingLevel: step.thinkingLevel,
      rawConfig: vertexSanitizedStep ? vertexSanitizedStep.config : options.params?.config,
      task,
      routingProfile,
      highDetailVideo,
      hasVideoPayload: hasVideo,
      prefixBlocks: {
        staticSystemPrefix: ctx.staticSystemPrefix,
        creatorProfilePrefix: ctx.creatorProfilePrefix,
        voiceDnaPrefix: ctx.voiceDnaPrefix,
        creatorMemoryPrefix: ctx.creatorMemoryPrefix,
        directorQualityGateBlock: shouldAttachDirectorQualityGate(task)
          ? buildDirectorQualityGatePrefix()
          : undefined,
      },
    });

    const cleanParams: Record<string, any> = {
      ...options.params,
      model: step.model,
      config: sanitizedConfig,
    };
    delete cleanParams.__aiTask;
    delete cleanParams.__highDetailVideo;

    const triedSharedKeys = new Set<string>();
    const maxAttempts = isSingleModelProbe ? 1 : 2;

    for (let stepAttempt = 0; stepAttempt < maxAttempts; stepAttempt++) {
      let apiKey = '';
      if (effectiveProvider === 'ai_studio') {
        apiKey = usedByok ? byokKey : resolveSharedApiKey(triedSharedKeys);
        if (!usedByok) {
          triedSharedKeys.add(apiKey);
        }
      }

      const effectiveTimeoutMs =
        typeof options.timeoutMs === 'number' &&
        Number.isFinite(options.timeoutMs) &&
        options.timeoutMs > 0
          ? Math.max(1_000, Math.round(options.timeoutMs))
          : resolveDefaultAiTimeoutMs(route.tier, task);

      const attemptController = new AbortController();
      const callerSignal = options.signal;
      let timedOut = false;
      const onCallerAbort = () => {
        attemptController.abort(callerSignal?.reason);
      };
      if (callerSignal) {
        if (callerSignal.aborted) {
          attemptController.abort(callerSignal.reason);
        } else {
          callerSignal.addEventListener('abort', onCallerAbort, { once: true });
        }
      }

      const timeoutError = createServerVertexTimeoutError(effectiveTimeoutMs, 'AI stream request');
      let timeoutHandle: ReturnType<typeof setTimeout> | null = setTimeout(() => {
        timedOut = true;
        console.warn(
          `[aiRouter] abortSource=server-vertex-timeout provider=${effectiveProvider} model=${step.model} task=${task} timeoutMs=${effectiveTimeoutMs}`
        );
        attemptController.abort(timeoutError);
      }, effectiveTimeoutMs);

      const attemptParams: Record<string, any> = {
        ...cleanParams,
        config: {
          ...(cleanParams.config || {}),
          abortSignal: attemptController.signal,
        },
      };

      const startedAt = nowFn();
      let streamedAnyText = false;

      try {
        if (callerSignal?.aborted) {
          throw callerSignal.reason instanceof Error
            ? callerSignal.reason
            : new Error('AI stream request aborted by caller.');
        }

        const streamIterable = options.invokeStreamFn
          ? await options.invokeStreamFn({
              provider: effectiveProvider,
              apiKey,
              model: step.model,
              thinkingLevel: step.thinkingLevel,
              requestParams: attemptParams,
            })
          : await getGenAIClient({
              provider: effectiveProvider,
              location: vertexLocation,
              apiKey: effectiveProvider === 'ai_studio' ? apiKey : undefined,
            }).models.generateContentStream(attemptParams as any);

        let fullText = '';
        let firstTokenLatencyMs: number | null = null;
        let lastChunk: any = null;
        const collectedParts: any[] = [];
        const collectedFunctionCalls: Array<{ id?: string; name: string; args: Record<string, any> }> = [];
        let sawFunctionCall = false;

        for await (const chunk of streamIterable) {
          if (timedOut) {
            throw timeoutError;
          }
          if (callerSignal?.aborted) {
            throw callerSignal.reason instanceof Error
              ? callerSignal.reason
              : new Error('AI stream request aborted by caller.');
          }
          lastChunk = chunk;
          options.onChunk?.(chunk);

          const chunkParts = chunk?.candidates?.[0]?.content?.parts;
          if (Array.isArray(chunkParts)) {
            for (const p of chunkParts) {
              collectedParts.push(p);
              if (p?.functionCall?.name) {
                sawFunctionCall = true;
                collectedFunctionCalls.push({
                  id: typeof p.functionCall.id === 'string' ? p.functionCall.id : undefined,
                  name: String(p.functionCall.name),
                  args:
                    p.functionCall.args && typeof p.functionCall.args === 'object'
                      ? (p.functionCall.args as Record<string, any>)
                      : {},
                });
              }
            }
          } else {
            const fcFallback = extractFunctionCallsFromResponse(chunk);
            if (fcFallback.length > 0) {
              sawFunctionCall = true;
              collectedFunctionCalls.push(...fcFallback);
            }
          }

          let chunkText = '';
          if (Array.isArray(chunkParts)) {
            chunkText = chunkParts
              .filter((p: any) => typeof p?.text === 'string' && !p?.thought)
              .map((p: any) => p.text)
              .join('');
          } else if (typeof chunk?.text === 'string') {
            chunkText = chunk.text;
          }

          if (chunkText) {
            fullText += chunkText;
            if (!sawFunctionCall) {
              if (firstTokenLatencyMs === null) {
                firstTokenLatencyMs = Math.max(0, nowFn() - startedAt);
              }
              streamedAnyText = true;
              options.onTextDelta?.(chunkText);
            }
          }
        }

        if (lastChunk) {
          recordAiRouterUsage({
            keyScope,
            task,
            model: step.model,
            tier: route.tier,
            response: lastChunk,
          });
        }

        const modelContent = {
          role: 'model' as const,
          parts:
            collectedParts.length > 0
              ? collectedParts
              : fullText
                ? [{ text: fullText }]
                : [],
        };

        return {
          text: fullText,
          functionCalls: collectedFunctionCalls,
          modelContent,
          provider: effectiveProvider,
          routingProfile,
          modelUsed: step.model,
          thinkingLevelUsed: step.thinkingLevel,
          tier: route.tier,
          task,
          attemptedModels,
          usedByok,
          firstTokenLatencyMs,
          lastChunk,
        };
      } catch (err) {
        const effectiveErr = timedOut ? timeoutError : err;
        lastError = effectiveErr;

        if (callerSignal?.aborted && !timedOut) {
          throw effectiveErr instanceof Error
            ? effectiveErr
            : new Error(String(effectiveErr || 'AI stream request aborted.'));
        }

        // If we already emitted partial tokens to the user, don't cascade and duplicate text
        if (streamedAnyText) {
          throw effectiveErr instanceof Error
            ? effectiveErr
            : new Error(String(effectiveErr || 'AI stream interrupted.'));
        }

        const overload = isRateLimitOrTransientOverloadError(effectiveErr);
        const allowStreamTimeoutFailover =
          (GLOBAL_AGENT_CHAT_TASKS.has(task) || Boolean(options.failoverOnTimeout)) &&
          hasMoreStepsInCascade &&
          !isSingleModelProbe;
        const streamTimeoutFailover = allowStreamTimeoutFailover
          ? isTransientFailoverError(effectiveErr, {
              callerAborted: Boolean(callerSignal?.aborted && !timedOut),
            })
          : { shouldFailover: false, reason: null, statusCode: null };
        recordAiRouterError({
          keyScope,
          provider: effectiveProvider,
          model: step.model,
          err: effectiveErr,
        });

        if ((!overload.shouldCascade && !streamTimeoutFailover.shouldFailover) || isSingleModelProbe) {
          throw effectiveErr instanceof Error
            ? effectiveErr
            : new Error(String(effectiveErr || 'AI stream request failed.'));
        }

        if (!overload.shouldCascade && streamTimeoutFailover.shouldFailover) {
          console.warn(
            `[aiRouter][GlobalAgent] Primary stream ${step.model} failed (${streamTimeoutFailover.reason}, status=${streamTimeoutFailover.statusCode ?? 'unknown'}) task=${task} — failing over ONCE to ${stepsToRun[stepIndex + 1]?.model}`
          );
          break;
        }

        if (overload.is429) {
          tracker.markRateLimited(cooldownScope, step.model, DEFAULT_MODEL_COOLDOWN_MS, nowFn());
          if (hasMoreStepsInCascade && backoffDelayMs > 0) {
            await sleep(Math.min(500, backoffDelayMs));
          }
          break;
        }

        if (stepAttempt === 0) {
          if (backoffDelayMs > 0) await sleep(backoffDelayMs);
          continue;
        }
        break;
      } finally {
        if (timeoutHandle !== null) clearTimeout(timeoutHandle);
        if (callerSignal) callerSignal.removeEventListener('abort', onCallerAbort);
      }
    }
  }

  const failureCheck = isRateLimitOrTransientOverloadError(lastError);
  if (failureCheck.shouldCascade) {
    throw new AllModelsExhaustedError(attemptedModels, USER_FRIENDLY_EXHAUSTED_MESSAGE);
  }
  throw lastError instanceof Error
    ? lastError
    : new Error(String(lastError || 'AI stream request failed.'));
}

export interface RunTwoTierFourHandsAgentTurnOptions {
  task?: AiRouterTask;
  contents: any[];
  systemInstruction?: string;
  tools: FunctionDeclaration[];
  userPromptText: string;
  batchId?: string;
  maxSteps?: number;
  maxChainSteps?: number;
  toolTimeoutMs?: number;
  modelTimeoutMs?: number;
  fallbackFlashModel?: AiRouterModel;
  provider?: AiProviderMode;
  routingProfile?: AiRoutingProfile;
  vertexPowerMode?: boolean;
  byokApiKey?: string;
  deepReasoning?: boolean;
  abortSignal?: AbortSignal;
  /**
   * Decides whether Phase B final synthesis should escalate to `gemini-4-hydrogen`
   * as a fresh generation turn fed with structured tool outputs (zero cross-model thought signatures).
   */
  decideHydrogenEscalation?: (ctx: {
    executedTools: string[];
    deepReasoning: boolean;
  }) => { escalate: boolean; thinkingLevel: 'low' | 'medium' | 'high'; reason: string };
  describeToolStep?: (toolName: string, args: Record<string, any>) => string;
  executeTool: (
    toolName: string,
    args: Record<string, any>,
    stepIndex: number
  ) => Promise<AgentToolExecutionOutcome> | AgentToolExecutionOutcome;
  onStepEvent?: (step: CopilotAgentStepRecord) => void;
  onChainStepEvent?: (step: ChainStepStreamEvent) => void;
  onTextDelta?: (deltaText: string) => void;
  invokeModelFn?: ExecuteRoutedGenerateContentOptions['invokeModelFn'];
  invokeStreamFn?: ExecuteRoutedGenerateContentStreamOptions['invokeStreamFn'];
}

export interface FailedChainToolStep {
  stepIndex: number;
  toolName: string;
  args: Record<string, unknown>;
  error: string;
  label: string;
}

export interface TwoTierFourHandsAgentTurnResult {
  replyText: string;
  steps: CopilotAgentStepRecord[];
  chainSteps: ChainStepStreamEvent[];
  failedSteps: FailedChainToolStep[];
  phaseAModel: AiRouterModel;
  synthesisModel: AiRouterModel;
  synthesisThinkingLevel: AiThinkingLevelInput;
  escalatedToHydrogen: boolean;
  escalationReason: string;
  usedFastFallback: boolean;
  fallbackReason?: Exclude<TransientFailoverReason, null>;
  firstTokenLatencyMs: number | null;
  circuitBreakerTripped: boolean;
  aborted: boolean;
  toolOutputsSummary: string;
}

/**
 * Bounds Global Agent conversation history to the latest `maxPriorMessages` (default 12)
 * prior turns plus the final active user turn so long multi-turn chats never bloat context
 * and trigger Vertex 504 DEADLINE_EXCEEDED errors. Non-mutating and strips any orphan
 * leading `model` turn after trimming.
 */
export function trimGlobalAgentConversationContents(
  contents: any[],
  maxPriorMessages = GLOBAL_AGENT_MAX_HISTORY_MESSAGES
): any[] {
  if (!Array.isArray(contents) || contents.length === 0) return [];
  const cap = Math.max(0, Math.round(maxPriorMessages));
  if (contents.length <= cap + 1) {
    return [...contents];
  }
  const latestTurn = contents[contents.length - 1];
  const prior = contents.slice(0, -1).slice(-cap);
  while (prior.length > 0 && prior[0]?.role === 'model') {
    prior.shift();
  }
  return [...prior, latestTurn];
}

/**
 * Two-Tier Split-Phase Brain V2 Engine:
 * - Phase A (Orchestration, Tool Loop & Fast Direct Chat): runs on `gemini-3.8-flash` (`low`)
 *   with parallel `Promise.all` tool execution and loop circuit breaker. During tool turns,
 *   ZERO pre-tool filler text deltas are emitted — only `step` / `chain_step` / `event` / `ui_command` frames.
 * - Phase B (Final User-Facing Streaming Synthesis): runs with `tools: undefined` via
 *   `executeRoutedGenerateContentStream` so tokens stream smoothly to the browser with zero flicker.
 *   Escalates to `gemini-4-hydrogen` (`medium`/`high`) as a FRESH turn fed with clean structured
 *   tool results (zero cross-model thought-signature conflicts) ONLY for heavy creative synthesis
 *   or explicit Deep Reasoning.
 */
export async function runTwoTierFourHandsAgentTurn(
  options: RunTwoTierFourHandsAgentTurnOptions
): Promise<TwoTierFourHandsAgentTurnResult> {
  const maxSteps = Math.max(1, Math.min(8, options.maxChainSteps ?? options.maxSteps ?? 5));
  const toolTimeoutMs = Math.max(2_000, Math.min(25_000, options.toolTimeoutMs ?? 12_000));
  const modelTimeoutMs =
    typeof options.modelTimeoutMs === 'number' &&
    Number.isFinite(options.modelTimeoutMs) &&
    options.modelTimeoutMs > 0
      ? Math.max(1_000, Math.round(options.modelTimeoutMs))
      : DEFAULT_GLOBAL_AGENT_AI_TIMEOUT_MS;
  const fallbackFlashModel: AiRouterModel =
    options.fallbackFlashModel ?? GLOBAL_AGENT_FAST_FALLBACK_MODEL;
  const task: AiRouterTask = options.task || 'copilot-chat';
  const deepReasoning = Boolean(options.deepReasoning);
  const batchId = String(options.batchId || '').trim() || `batch_${Date.now()}`;

  const boundedBaseContents = trimGlobalAgentConversationContents(
    options.contents,
    GLOBAL_AGENT_MAX_HISTORY_MESSAGES
  );
  const workingContents: any[] = [...boundedBaseContents];
  const recordedSteps: CopilotAgentStepRecord[] = [];
  const recordedChainSteps: ChainStepStreamEvent[] = [];
  const failedSteps: FailedChainToolStep[] = [];
  const executedTools: string[] = [];
  const structuredToolSummaries: string[] = [];
  const callSignatureCounts = new Map<string, number>();

  let stepCounter = 0;
  let circuitBreakerTripped = false;
  let phaseAReplyText = '';
  let streamedDirectlyInPhaseA = false;
  let firstTokenLatencyMs: number | null = null;
  let activePhaseAModel: AiRouterModel = TIER_2_CREATIVE_MODEL;
  let usedFastFallback = false;
  let fallbackReason: Exclude<TransientFailoverReason, null> | undefined;

  const initialDecision = options.decideHydrogenEscalation
    ? options.decideHydrogenEscalation({ executedTools: [], deepReasoning })
    : { escalate: deepReasoning, thinkingLevel: deepReasoning ? ('high' as const) : ('low' as const), reason: deepReasoning ? 'deep_reasoning' : 'fast_flash' };

  const phaseABaseConfig: Record<string, any> = {
    ...(options.systemInstruction ? { systemInstruction: options.systemInstruction } : {}),
    ...(options.tools.length > 0 ? { tools: [{ functionDeclarations: options.tools }] } : {}),
  };

  // Phase A: Fast Flash (`gemini-3.8-flash`, `low`) orchestration & parallel tool loop
  for (let round = 0; round <= maxSteps; round++) {
    if (options.abortSignal?.aborted) break;
    const allowToolsThisRound =
      round < maxSteps && !circuitBreakerTripped && options.tools.length > 0;

    // On Round 0 when we do NOT need Hydrogen escalation, stream Turn 0 directly so pure Q&A
    // hits sub-1.2s TTFT while still suppressing any text if functionCalls arrive!
    if (round === 0 && !initialDecision.escalate && allowToolsThisRound) {
      let turn0: RoutedGenerateStreamResult;
      try {
        turn0 = await executeRoutedGenerateContentStream({
          task,
          provider: options.provider,
          routingProfile: options.routingProfile,
          vertexPowerMode: options.vertexPowerMode,
          byokApiKey: options.byokApiKey,
          signal: options.abortSignal,
          timeoutMs: modelTimeoutMs,
          singleModelProbe: { model: TIER_2_CREATIVE_MODEL, thinkingLevel: 'low' },
          params: {
            contents: workingContents,
            config: phaseABaseConfig,
          },
          onTextDelta: (delta) => {
            streamedDirectlyInPhaseA = true;
            options.onTextDelta?.(delta);
          },
          invokeStreamFn: options.invokeStreamFn,
        });
      } catch (primaryErr) {
        const failover = isTransientFailoverError(primaryErr, {
          callerAborted: Boolean(options.abortSignal?.aborted),
        });
        if (
          !failover.shouldFailover ||
          streamedDirectlyInPhaseA ||
          TIER_2_CREATIVE_MODEL === fallbackFlashModel
        ) {
          throw primaryErr;
        }
        console.warn(
          `[aiRouter][GlobalAgent] Phase A stream model=${TIER_2_CREATIVE_MODEL} hit ${failover.reason} (status=${failover.statusCode ?? 'unknown'}) — retrying ONCE on ${fallbackFlashModel} (thinkingLevel=low)`
        );
        usedFastFallback = true;
        fallbackReason = failover.reason ?? 'timeout_504';
        activePhaseAModel = fallbackFlashModel;
        turn0 = await executeRoutedGenerateContentStream({
          task,
          provider: options.provider,
          routingProfile: options.routingProfile,
          vertexPowerMode: options.vertexPowerMode,
          byokApiKey: options.byokApiKey,
          signal: options.abortSignal,
          timeoutMs: modelTimeoutMs,
          singleModelProbe: { model: fallbackFlashModel, thinkingLevel: 'low' },
          params: {
            contents: workingContents,
            config: phaseABaseConfig,
          },
          onTextDelta: (delta) => {
            streamedDirectlyInPhaseA = true;
            options.onTextDelta?.(delta);
          },
          invokeStreamFn: options.invokeStreamFn,
        });
      }

      firstTokenLatencyMs = turn0.firstTokenLatencyMs;

      if (turn0.functionCalls.length === 0) {
        phaseAReplyText = turn0.text;
        return {
          replyText: phaseAReplyText,
          steps: recordedSteps,
          chainSteps: recordedChainSteps,
          failedSteps,
          phaseAModel: activePhaseAModel,
          synthesisModel: turn0.modelUsed,
          synthesisThinkingLevel: 'low',
          escalatedToHydrogen: false,
          escalationReason: usedFastFallback ? 'fast_flash_failover' : 'direct_flash_stream',
          usedFastFallback,
          ...(fallbackReason ? { fallbackReason } : {}),
          firstTokenLatencyMs,
          circuitBreakerTripped,
          aborted: Boolean(options.abortSignal?.aborted),
          toolOutputsSummary: '',
        };
      }

      // Function calls arrived on Round 0 — append unmodified model content (with thoughtSignature)
      workingContents.push(turn0.modelContent);
      const remainingBudget = Math.max(0, maxSteps - stepCounter);
      const callsToRun = turn0.functionCalls.slice(0, Math.max(1, remainingBudget));
      const { parts, tripped } = await executeParallelFourHandsTools({
        calls: callsToRun,
        stepOffset: stepCounter,
        totalPlannedHint: Math.min(maxSteps, stepCounter + callsToRun.length),
        batchId,
        toolTimeoutMs,
        callSignatureCounts,
        recordedSteps,
        recordedChainSteps,
        failedSteps,
        executedTools,
        structuredToolSummaries,
        options,
      });
      if (tripped) circuitBreakerTripped = true;
      stepCounter += callsToRun.length;
      workingContents.push({ role: 'user', parts });
      if (stepCounter >= maxSteps) circuitBreakerTripped = true;
      continue;
    }

    // Round 0 (when Hydrogen escalation is pre-flagged) or subsequent Phase A tool rounds:
    // Run fast non-streaming Flash (`low`) tool planner — emits ZERO partial text deltas!
    if (!allowToolsThisRound) {
      break;
    }

    let roundResult: RoutedGenerateResult;
    try {
      roundResult = await executeRoutedGenerateContent({
        task,
        provider: options.provider,
        routingProfile: options.routingProfile,
        vertexPowerMode: options.vertexPowerMode,
        byokApiKey: options.byokApiKey,
        signal: options.abortSignal,
        timeoutMs: modelTimeoutMs,
        singleModelProbe: { model: activePhaseAModel, thinkingLevel: 'low' },
        params: {
          contents: workingContents,
          config: phaseABaseConfig,
        },
        invokeModelFn: options.invokeModelFn,
      });
    } catch (primaryErr) {
      const failover = isTransientFailoverError(primaryErr, {
        callerAborted: Boolean(options.abortSignal?.aborted),
      });
      if (!failover.shouldFailover || activePhaseAModel === fallbackFlashModel) {
        throw primaryErr;
      }
      console.warn(
        `[aiRouter][GlobalAgent] Phase A tool round model=${activePhaseAModel} hit ${failover.reason} (status=${failover.statusCode ?? 'unknown'}) — retrying ONCE on ${fallbackFlashModel} (thinkingLevel=low)`
      );
      usedFastFallback = true;
      fallbackReason = failover.reason ?? 'timeout_504';
      activePhaseAModel = fallbackFlashModel;
      roundResult = await executeRoutedGenerateContent({
        task,
        provider: options.provider,
        routingProfile: options.routingProfile,
        vertexPowerMode: options.vertexPowerMode,
        byokApiKey: options.byokApiKey,
        signal: options.abortSignal,
        timeoutMs: modelTimeoutMs,
        singleModelProbe: { model: fallbackFlashModel, thinkingLevel: 'low' },
        params: {
          contents: workingContents,
          config: phaseABaseConfig,
        },
        invokeModelFn: options.invokeModelFn,
      });
    }

    const fcs = extractFunctionCallsFromResponse(roundResult.response);
    if (fcs.length === 0) {
      const respParts = roundResult.response?.candidates?.[0]?.content?.parts;
      phaseAReplyText = Array.isArray(respParts)
        ? respParts
            .filter((p: any) => typeof p?.text === 'string' && !p?.thought)
            .map((p: any) => p.text)
            .join('')
        : typeof roundResult.response?.text === 'string'
          ? roundResult.response.text
          : '';
      break;
    }

    const exactModelContent = roundResult.response?.candidates?.[0]?.content ?? {
      role: 'model',
      parts: fcs.map((fc) => ({
        functionCall: {
          ...(fc.id ? { id: fc.id } : {}),
          name: fc.name,
          args: fc.args,
        },
      })),
    };
    workingContents.push(exactModelContent);

    const remainingBudget = Math.max(0, maxSteps - stepCounter);
    const callsToRun = fcs.slice(0, Math.max(1, remainingBudget));
    const { parts, tripped } = await executeParallelFourHandsTools({
      calls: callsToRun,
      stepOffset: stepCounter,
      totalPlannedHint: Math.min(maxSteps, stepCounter + callsToRun.length),
      batchId,
      toolTimeoutMs,
      callSignatureCounts,
      recordedSteps,
      recordedChainSteps,
      failedSteps,
      executedTools,
      structuredToolSummaries,
      options,
    });
    if (tripped) circuitBreakerTripped = true;
    stepCounter += callsToRun.length;
    workingContents.push({ role: 'user', parts });
    if (stepCounter >= maxSteps) circuitBreakerTripped = true;
  }

  // Phase B: Final User-Facing Streaming Synthesis (`tools: undefined`, fresh turn!)
  const finalDecision = options.decideHydrogenEscalation
    ? options.decideHydrogenEscalation({ executedTools, deepReasoning })
    : initialDecision;

  let synthesisModel: AiRouterModel = finalDecision.escalate
    ? TIER_1_HEAVY_MODEL
    : TIER_2_CREATIVE_MODEL;
  let synthesisThinkingLevel: AiThinkingLevelInput = finalDecision.escalate
    ? finalDecision.thinkingLevel
    : 'low';

  const toolSummaryBlock = structuredToolSummaries.join('\n\n').slice(0, 12_000);
  const failedSummaryBlock =
    failedSteps.length > 0
      ? `PARTIAL FAILURE NOTICE (${failedSteps.length} step${failedSteps.length === 1 ? '' : 's'} failed — do NOT claim the failed step succeeded; report completed steps accurately and guide user to retry):\n${failedSteps
          .map((f) => `- Step ${f.stepIndex} (${f.label}): ${f.error}`)
          .join('\n')}`
      : '';

  // Build a clean FRESH synthesis prompt (zero cross-model thoughtSignature parts!)
  const priorHistoryTrimmed = boundedBaseContents.slice(
    0,
    Math.max(0, boundedBaseContents.length - 1)
  );

  const freshSynthesisUserPrompt = [
    `USER REQUEST:\n${String(options.userPromptText || '').trim()}`,
    toolSummaryBlock
      ? `EXECUTED WORKSPACE TOOL RESULTS (LIVE VERIFIED DATA — DO NOT RE-CALL TOOLS):\n${toolSummaryBlock}`
      : '',
    failedSummaryBlock,
    phaseAReplyText && !streamedDirectlyInPhaseA && !finalDecision.escalate
      ? `DRAFT NOTES:\n${phaseAReplyText.slice(0, 1500)}`
      : '',
    'Deliver the final, crisp, creator-ready response directly to the user now. Ground every detail in the verified tool results above.',
  ]
    .filter(Boolean)
    .join('\n\n');

  const synthesisContents = [
    ...priorHistoryTrimmed,
    { role: 'user', parts: [{ text: freshSynthesisUserPrompt }] },
  ];

  let streamedInPhaseB = false;
  let streamRes: RoutedGenerateStreamResult;
  try {
    streamRes = await executeRoutedGenerateContentStream({
      task,
      provider: options.provider,
      routingProfile: options.routingProfile,
      vertexPowerMode: options.vertexPowerMode,
      byokApiKey: options.byokApiKey,
      signal: options.abortSignal,
      timeoutMs: modelTimeoutMs,
      singleModelProbe: { model: synthesisModel, thinkingLevel: synthesisThinkingLevel },
      params: {
        contents: synthesisContents,
        config: {
          ...(options.systemInstruction ? { systemInstruction: options.systemInstruction } : {}),
        },
      },
      onTextDelta: (delta) => {
        streamedInPhaseB = true;
        options.onTextDelta?.(delta);
      },
      invokeStreamFn: options.invokeStreamFn,
    });
  } catch (primaryErr) {
    const failover = isTransientFailoverError(primaryErr, {
      callerAborted: Boolean(options.abortSignal?.aborted),
    });
    if (
      !failover.shouldFailover ||
      streamedInPhaseB ||
      synthesisModel === fallbackFlashModel
    ) {
      throw primaryErr;
    }
    console.warn(
      `[aiRouter][GlobalAgent] Phase B synthesis model=${synthesisModel} hit ${failover.reason} (status=${failover.statusCode ?? 'unknown'}) — retrying ONCE on ${fallbackFlashModel} (thinkingLevel=low)`
    );
    usedFastFallback = true;
    fallbackReason = failover.reason ?? 'timeout_504';
    synthesisModel = fallbackFlashModel;
    synthesisThinkingLevel = 'low';
    streamRes = await executeRoutedGenerateContentStream({
      task,
      provider: options.provider,
      routingProfile: options.routingProfile,
      vertexPowerMode: options.vertexPowerMode,
      byokApiKey: options.byokApiKey,
      signal: options.abortSignal,
      timeoutMs: modelTimeoutMs,
      singleModelProbe: { model: fallbackFlashModel, thinkingLevel: 'low' },
      params: {
        contents: synthesisContents,
        config: {
          ...(options.systemInstruction ? { systemInstruction: options.systemInstruction } : {}),
        },
      },
      onTextDelta: options.onTextDelta,
      invokeStreamFn: options.invokeStreamFn,
    });
  }

  return {
    replyText: streamRes.text || phaseAReplyText,
    steps: recordedSteps,
    chainSteps: recordedChainSteps,
    failedSteps,
    phaseAModel: activePhaseAModel,
    synthesisModel,
    synthesisThinkingLevel,
    escalatedToHydrogen: finalDecision.escalate && !usedFastFallback,
    escalationReason: usedFastFallback ? `${finalDecision.reason}:fast_flash_failover` : finalDecision.reason,
    usedFastFallback,
    ...(fallbackReason ? { fallbackReason } : {}),
    firstTokenLatencyMs: streamRes.firstTokenLatencyMs ?? firstTokenLatencyMs,
    circuitBreakerTripped,
    aborted: Boolean(options.abortSignal?.aborted),
    toolOutputsSummary: toolSummaryBlock,
  };
}

function upsertChainStepRecord(
  list: ChainStepStreamEvent[],
  ev: ChainStepStreamEvent
): void {
  const idx = list.findIndex((item) => item.stepIndex === ev.stepIndex);
  if (idx >= 0) {
    list[idx] = ev;
  } else {
    list.push(ev);
    list.sort((a, b) => a.stepIndex - b.stepIndex);
  }
}

async function executeParallelFourHandsTools(params: {
  calls: Array<{ id?: string; name: string; args: Record<string, any> }>;
  stepOffset: number;
  totalPlannedHint: number;
  batchId: string;
  toolTimeoutMs: number;
  callSignatureCounts: Map<string, number>;
  recordedSteps: CopilotAgentStepRecord[];
  recordedChainSteps: ChainStepStreamEvent[];
  failedSteps: FailedChainToolStep[];
  executedTools: string[];
  structuredToolSummaries: string[];
  options: RunTwoTierFourHandsAgentTurnOptions;
}): Promise<{ parts: any[]; tripped: boolean }> {
  let tripped = false;

  const parts = await Promise.all(
    params.calls.map(async (fc, parallelIdx) => {
      const currentStepIndex = params.stepOffset + parallelIdx + 1;
      const stepId = `step-${currentStepIndex}-${fc.name}`;
      const initialLabel =
        params.options.describeToolStep?.(fc.name, fc.args) ||
        `Running ${fc.name.replace(/_/g, ' ')}...`;

      const sig = stableToolCallSignature(fc.name, fc.args);
      const count = (params.callSignatureCounts.get(sig) ?? 0) + 1;
      params.callSignatureCounts.set(sig, count);

      if (count >= 2) {
        tripped = true;
        const blockedRecord: CopilotAgentStepRecord = {
          id: stepId,
          stepIndex: currentStepIndex,
          toolName: fc.name,
          label: `Circuit breaker: skipped duplicate ${fc.name.replace(/_/g, ' ')}`,
          status: 'blocked',
        };
        params.recordedSteps.push(blockedRecord);
        params.options.onStepEvent?.(blockedRecord);
        return {
          functionResponse: {
            ...(fc.id ? { id: fc.id } : {}),
            name: fc.name,
            response: {
              ok: false,
              circuitBreakerTripped: true,
              error: `Duplicate call to "${fc.name}" blocked by circuit breaker.`,
            },
          },
        };
      }

      params.executedTools.push(fc.name);
      const runningRecord: CopilotAgentStepRecord = {
        id: stepId,
        stepIndex: currentStepIndex,
        toolName: fc.name,
        label: initialLabel,
        status: 'running',
      };
      params.recordedSteps.push(runningRecord);
      params.options.onStepEvent?.(runningRecord);

      const runningChainEvent: ChainStepStreamEvent = {
        batchId: params.batchId,
        stepIndex: currentStepIndex,
        totalSteps: params.totalPlannedHint,
        label: initialLabel,
        status: 'running',
        toolName: fc.name,
      };
      upsertChainStepRecord(params.recordedChainSteps, runningChainEvent);
      params.options.onChainStepEvent?.(runningChainEvent);

      let timer: ReturnType<typeof setTimeout> | null = null;
      try {
        const timeoutPromise = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(
              new Error(
                `Tool "${fc.name}" timed out after ${Math.round(params.toolTimeoutMs / 1000)}s.`
              )
            );
          }, params.toolTimeoutMs);
        });

        const outcome = await Promise.race([
          Promise.resolve(params.options.executeTool(fc.name, fc.args, currentStepIndex)),
          timeoutPromise,
        ]);

        const isOk = outcome?.ok !== false;
        const status: CopilotAgentStepRecord['status'] = outcome?.requiresConfirmation
          ? 'requires_confirmation'
          : isOk
            ? 'completed'
            : 'failed';

        const updatedRecord: CopilotAgentStepRecord = {
          id: stepId,
          stepIndex: currentStepIndex,
          toolName: fc.name,
          label: outcome?.label || initialLabel,
          status,
          ...(outcome?.assetLink ? { assetLink: outcome.assetLink } : {}),
          ...(typeof outcome?.hint === 'string' ? { errorHint: outcome.hint } : {}),
        };
        const existingIdx = params.recordedSteps.findIndex((r) => r.id === stepId);
        if (existingIdx >= 0) params.recordedSteps[existingIdx] = updatedRecord;
        params.options.onStepEvent?.(updatedRecord);

        const resolvedEntity: ChainStepStreamEntity | undefined =
          outcome?.entity ||
          (outcome?.assetLink
            ? {
                type: outcome.assetLink.kind,
                id: String(outcome.assetLink.id || ''),
                title: outcome.assetLink.label,
                navigateTarget: {
                  targetView: outcome.assetLink.targetView,
                  ...(outcome.assetLink.id ? { entityId: outcome.assetLink.id } : {}),
                },
              }
            : undefined);

        const chainFailed = status === 'failed';
        const chainErr = chainFailed
          ? String(outcome?.error || outcome?.hint || 'Step failed')
          : undefined;
        if (chainFailed) {
          params.failedSteps.push({
            stepIndex: currentStepIndex,
            toolName: fc.name,
            args: { ...(fc.args || {}) },
            error: chainErr || 'Step failed',
            label: outcome?.label || initialLabel,
          });
        }
        const finishedChainEvent: ChainStepStreamEvent = {
          batchId: params.batchId,
          stepIndex: currentStepIndex,
          totalSteps: params.totalPlannedHint,
          label: outcome?.label || initialLabel,
          status: chainFailed ? 'failed' : 'done',
          toolName: fc.name,
          ...(chainErr ? { error: chainErr } : {}),
          ...(resolvedEntity ? { entity: resolvedEntity } : {}),
        };
        upsertChainStepRecord(params.recordedChainSteps, finishedChainEvent);
        params.options.onChainStepEvent?.(finishedChainEvent);

        const compactOutcome = JSON.stringify(outcome).slice(0, 2200);
        params.structuredToolSummaries.push(
          `[TOOL ${fc.name} (${status})]: ${compactOutcome}`
        );

        return {
          functionResponse: {
            ...(fc.id ? { id: fc.id } : {}),
            name: fc.name,
            response: {
              ok: isOk,
              ...outcome,
            },
          },
        };
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err || 'Tool failed');
        const failedRecord: CopilotAgentStepRecord = {
          id: stepId,
          stepIndex: currentStepIndex,
          toolName: fc.name,
          label: `${initialLabel} (failed)`,
          status: 'failed',
          errorHint: errMsg,
        };
        const existingIdx = params.recordedSteps.findIndex((r) => r.id === stepId);
        if (existingIdx >= 0) params.recordedSteps[existingIdx] = failedRecord;
        params.options.onStepEvent?.(failedRecord);

        params.failedSteps.push({
          stepIndex: currentStepIndex,
          toolName: fc.name,
          args: { ...(fc.args || {}) },
          error: errMsg,
          label: initialLabel,
        });
        const failedChainEvent: ChainStepStreamEvent = {
          batchId: params.batchId,
          stepIndex: currentStepIndex,
          totalSteps: params.totalPlannedHint,
          label: `${initialLabel} (failed)`,
          status: 'failed',
          toolName: fc.name,
          error: errMsg,
        };
        upsertChainStepRecord(params.recordedChainSteps, failedChainEvent);
        params.options.onChainStepEvent?.(failedChainEvent);

        params.structuredToolSummaries.push(`[TOOL ${fc.name} (failed)]: ${errMsg}`);

        return {
          functionResponse: {
            ...(fc.id ? { id: fc.id } : {}),
            name: fc.name,
            response: { ok: false, error: errMsg },
          },
        };
      } finally {
        if (timer) clearTimeout(timer);
      }
    })
  );

  return { parts, tripped };
}




