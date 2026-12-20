import { AsyncLocalStorage } from 'node:async_hooks';
import type { CreditStore, CreditUsageTelemetry } from './creditsService.ts';
import type { PlanTier } from './planCatalog.ts';

/**
 * Post-Jan-1 2027 conservative Vertex AI + ScrapeCreators rates so margin reporting
 * never understates actual cloud spend.
 */
export interface ModelTokenRatesUsdPer1M {
  input: number;
  cachedInput: number;
  output: number;
}

export const DEFAULT_GEMINI_MODEL_PRICING: Readonly<ModelTokenRatesUsdPer1M> = Object.freeze({
  input: 1.5,
  cachedInput: 0.075,
  output: 7.5,
});

export const MODEL_PRICING_USD_PER_1M: Readonly<Record<string, ModelTokenRatesUsdPer1M>> =
  Object.freeze({
    'gemini-4-hydrogen': { input: 1.5, cachedInput: 0.075, output: 7.5 },
    'gemini-3.8-flash': { input: 1.5, cachedInput: 0.075, output: 7.5 },
    'gemini-3.1-flash-lite': { input: 0.25, cachedInput: 0.025, output: 1.5 },
  });

export const IMAGE_PRICING_USD = Object.freeze({
  standard1k: 0.045,
  pro2k: 0.13,
});

export const SCRAPECREATORS_USD_PER_LIVE_CALL = 0.00188; // $47 / 25,000; cache hits = $0

export type ImageCostTier = '1k' | '2k';

export interface ExtractedGeminiUsage {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
}

export interface EstimatedUsdCostInput {
  modelId?: string | null;
  inputTokens?: number;
  cachedTokens?: number;
  outputTokens?: number;
  imageCount?: number;
  imageTier?: ImageCostTier | 'standard' | 'pro' | null;
  scrapecreatorsCalls?: number;
}

function toNonNegInt(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export function resolveModelPricing(modelId?: string | null): ModelTokenRatesUsdPer1M {
  const clean = typeof modelId === 'string' ? modelId.trim().toLowerCase() : '';
  if (!clean) return DEFAULT_GEMINI_MODEL_PRICING;
  if (MODEL_PRICING_USD_PER_1M[clean]) {
    return MODEL_PRICING_USD_PER_1M[clean];
  }
  if (clean.includes('3.1-flash-lite') || clean.includes('flash-lite')) {
    return MODEL_PRICING_USD_PER_1M['gemini-3.1-flash-lite'];
  }
  if (clean.includes('3.8-flash')) {
    return MODEL_PRICING_USD_PER_1M['gemini-3.8-flash'];
  }
  if (clean.includes('4-hydrogen') || clean.includes('hydrogen')) {
    return MODEL_PRICING_USD_PER_1M['gemini-4-hydrogen'];
  }
  return DEFAULT_GEMINI_MODEL_PRICING;
}

function readUsageFromSingleObject(obj: unknown): ExtractedGeminiUsage | null {
  if (!obj || typeof obj !== 'object') return null;
  const rec = obj as Record<string, unknown>;
  const usage = (rec.usageMetadata ?? rec.usage_metadata ?? rec) as Record<string, unknown>;
  if (!usage || typeof usage !== 'object') return null;

  const hasAny =
    usage.promptTokenCount !== undefined ||
    usage.prompt_token_count !== undefined ||
    usage.candidatesTokenCount !== undefined ||
    usage.candidates_token_count !== undefined ||
    usage.cachedContentTokenCount !== undefined ||
    usage.cached_content_token_count !== undefined;

  if (!hasAny) return null;

  return {
    inputTokens: toNonNegInt(usage.promptTokenCount ?? usage.prompt_token_count),
    outputTokens: toNonNegInt(usage.candidatesTokenCount ?? usage.candidates_token_count),
    cachedTokens: toNonNegInt(usage.cachedContentTokenCount ?? usage.cached_content_token_count),
  };
}

/**
 * Safely extracts `promptTokenCount`, `candidatesTokenCount`, and `cachedContentTokenCount`
 * from either a single Gemini response or an array of streaming chunks (using the final
 * chunk with usageMetadata so streaming chunks are never double-counted).
 */
export function extractGeminiUsage(responseOrChunks: unknown): ExtractedGeminiUsage {
  if (Array.isArray(responseOrChunks)) {
    for (let i = responseOrChunks.length - 1; i >= 0; i--) {
      const found = readUsageFromSingleObject(responseOrChunks[i]);
      if (found) return found;
    }
    return { inputTokens: 0, outputTokens: 0, cachedTokens: 0 };
  }

  return (
    readUsageFromSingleObject(responseOrChunks) ?? {
      inputTokens: 0,
      outputTokens: 0,
      cachedTokens: 0,
    }
  );
}

export function resolveImageUnitUsd(
  imageTier?: ImageCostTier | 'standard' | 'pro' | null,
  modelId?: string | null
): number {
  const tierNorm = typeof imageTier === 'string' ? imageTier.trim().toLowerCase() : '';
  const modelNorm = typeof modelId === 'string' ? modelId.trim().toLowerCase() : '';
  if (
    tierNorm === '2k' ||
    tierNorm === 'pro' ||
    modelNorm.includes('pro-image') ||
    modelNorm.includes('2k')
  ) {
    return IMAGE_PRICING_USD.pro2k;
  }
  return IMAGE_PRICING_USD.standard1k;
}

export function calculateEstimatedUsdCost(input: EstimatedUsdCostInput): number {
  const rates = resolveModelPricing(input.modelId);
  const rawInput = toNonNegInt(input.inputTokens);
  const rawCached = toNonNegInt(input.cachedTokens);
  const rawOutput = toNonNegInt(input.outputTokens);

  const billableCached = rawInput > 0 ? Math.min(rawCached, rawInput) : rawCached;
  const billableUncachedInput = Math.max(0, rawInput - billableCached);

  const tokenUsd =
    (billableUncachedInput / 1_000_000) * rates.input +
    (billableCached / 1_000_000) * rates.cachedInput +
    (rawOutput / 1_000_000) * rates.output;

  const imageCount = toNonNegInt(input.imageCount);
  const imageUsd =
    imageCount > 0 ? imageCount * resolveImageUnitUsd(input.imageTier, input.modelId) : 0;

  const scCalls = toNonNegInt(input.scrapecreatorsCalls);
  const scUsd = scCalls * SCRAPECREATORS_USD_PER_LIVE_CALL;

  const total = tokenUsd + imageUsd + scUsd;
  return Number(total.toFixed(6));
}

// ============================================================================
// AsyncLocalStorage Request Cost Accumulator (Zero Extra Latency Across Calls)
// ============================================================================

export interface ActiveCostAccumulator {
  primaryModelId: string | null;
  modelsUsed: string[];
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  imageCount: number;
  imageTier: ImageCostTier | null;
  scrapecreatorsCalls: number;
  estimatedUsdCost: number;
  geminiCallCount: number;
}

const costAccumulatorStorage = new AsyncLocalStorage<ActiveCostAccumulator>();

export function createEmptyCostAccumulator(): ActiveCostAccumulator {
  return {
    primaryModelId: null,
    modelsUsed: [],
    inputTokens: 0,
    outputTokens: 0,
    cachedTokens: 0,
    imageCount: 0,
    imageTier: null,
    scrapecreatorsCalls: 0,
    estimatedUsdCost: 0,
    geminiCallCount: 0,
  };
}

export function getActiveCostAccumulator(): ActiveCostAccumulator | undefined {
  return costAccumulatorStorage.getStore();
}

export async function runWithCostAccumulator<T>(
  fn: (acc: ActiveCostAccumulator) => Promise<T>
): Promise<{ result: T; accumulator: ActiveCostAccumulator }> {
  const acc = createEmptyCostAccumulator();
  const result = await costAccumulatorStorage.run(acc, () => fn(acc));
  return { result, accumulator: acc };
}

/**
 * Same as `runWithCostAccumulator`, but guarantees callers receive the populated
 * `accumulator` even when `fn` throws so refunded ledger rows still retain real
 * incurred token / API USD cost telemetry.
 */
export async function runWithCostAccumulatorCapture<T>(
  fn: (acc: ActiveCostAccumulator) => Promise<T>
): Promise<
  | { ok: true; result: T; accumulator: ActiveCostAccumulator }
  | { ok: false; error: unknown; accumulator: ActiveCostAccumulator }
> {
  const acc = createEmptyCostAccumulator();
  try {
    const result = await costAccumulatorStorage.run(acc, () => fn(acc));
    return { ok: true, result, accumulator: acc };
  } catch (error) {
    return { ok: false, error, accumulator: acc };
  }
}

export function recordGeminiCostInActiveContext(params: {
  modelId: string;
  responseOrChunks?: unknown;
  usage?: Partial<ExtractedGeminiUsage>;
}): void {
  const acc = costAccumulatorStorage.getStore();
  if (!acc) return;

  const extracted =
    params.usage !== undefined
      ? {
          inputTokens: toNonNegInt(params.usage.inputTokens),
          outputTokens: toNonNegInt(params.usage.outputTokens),
          cachedTokens: toNonNegInt(params.usage.cachedTokens),
        }
      : extractGeminiUsage(params.responseOrChunks);

  const cleanModel = params.modelId.trim() || 'gemini-3.8-flash';
  acc.primaryModelId = cleanModel;
  if (!acc.modelsUsed.includes(cleanModel)) {
    acc.modelsUsed.push(cleanModel);
  }
  acc.geminiCallCount += 1;
  acc.inputTokens += extracted.inputTokens;
  acc.outputTokens += extracted.outputTokens;
  acc.cachedTokens += extracted.cachedTokens;

  const callUsd = calculateEstimatedUsdCost({
    modelId: cleanModel,
    inputTokens: extracted.inputTokens,
    cachedTokens: extracted.cachedTokens,
    outputTokens: extracted.outputTokens,
  });
  acc.estimatedUsdCost = Number((acc.estimatedUsdCost + callUsd).toFixed(6));
}

export function recordImageCostInActiveContext(params: {
  modelId?: string | null;
  imageCount?: number;
  imageTier: ImageCostTier;
}): void {
  const acc = costAccumulatorStorage.getStore();
  if (!acc) return;

  const count = Math.max(1, toNonNegInt(params.imageCount ?? 1));
  if (params.modelId) {
    const cleanModel = params.modelId.trim();
    if (cleanModel) {
      acc.primaryModelId = cleanModel;
      if (!acc.modelsUsed.includes(cleanModel)) {
        acc.modelsUsed.push(cleanModel);
      }
    }
  }
  acc.imageCount += count;
  acc.imageTier = params.imageTier === '2k' || acc.imageTier === '2k' ? '2k' : '1k';
  const callUsd = calculateEstimatedUsdCost({
    modelId: params.modelId,
    imageCount: count,
    imageTier: params.imageTier,
  });
  acc.estimatedUsdCost = Number((acc.estimatedUsdCost + callUsd).toFixed(6));
}

export function recordScrapeCreatorsCallInActiveContext(calls = 1): void {
  const acc = costAccumulatorStorage.getStore();
  if (!acc) return;

  const count = Math.max(1, toNonNegInt(calls));
  acc.scrapecreatorsCalls += count;
  const callUsd = calculateEstimatedUsdCost({ scrapecreatorsCalls: count });
  acc.estimatedUsdCost = Number((acc.estimatedUsdCost + callUsd).toFixed(6));
}

export function accumulatorToCreditTelemetry(
  acc: ActiveCostAccumulator,
  override?: CreditUsageTelemetry
): CreditUsageTelemetry {
  const modelId = override?.modelId ?? acc.primaryModelId ?? null;
  const inputTokens =
    override?.inputTokens !== undefined ? toNonNegInt(override.inputTokens) : acc.inputTokens;
  const outputTokens =
    override?.outputTokens !== undefined ? toNonNegInt(override.outputTokens) : acc.outputTokens;
  const cachedTokens =
    override?.cachedTokens !== undefined ? toNonNegInt(override.cachedTokens) : acc.cachedTokens;
  const scrapecreatorsCalls =
    override?.scrapecreatorsCalls !== undefined
      ? toNonNegInt(override.scrapecreatorsCalls)
      : acc.scrapecreatorsCalls;

  const computedUsd =
    override?.estimatedUsdCost !== undefined && Number.isFinite(override.estimatedUsdCost)
      ? Number(Math.max(0, override.estimatedUsdCost).toFixed(6))
      : acc.estimatedUsdCost > 0
        ? acc.estimatedUsdCost
        : calculateEstimatedUsdCost({
            modelId,
            inputTokens,
            cachedTokens,
            outputTokens,
            imageCount: acc.imageCount,
            imageTier: acc.imageTier,
            scrapecreatorsCalls,
          });

  return {
    modelId,
    inputTokens,
    outputTokens,
    cachedTokens,
    scrapecreatorsCalls,
    estimatedUsdCost: computedUsd,
    metadata: {
      ...(acc.modelsUsed.length > 0 ? { modelsUsed: acc.modelsUsed } : {}),
      ...(acc.geminiCallCount > 0 ? { geminiCallCount: acc.geminiCallCount } : {}),
      ...(acc.imageCount > 0 ? { imageCount: acc.imageCount, imageTier: acc.imageTier } : {}),
      ...(override?.metadata || {}),
    },
  };
}

// ============================================================================
// Non-Blocking Zero-Credit Telemetry Recorder (Background & Free-UX Helpers)
// ============================================================================

export interface RecordZeroCreditTelemetryInput {
  userId: string;
  actionKey: string;
  modelId?: string | null;
  inputTokens?: number;
  outputTokens?: number;
  cachedTokens?: number;
  scrapecreatorsCalls?: number;
  imageCount?: number;
  imageTier?: ImageCostTier | null;
  estimatedUsdCost?: number;
  metadata?: Record<string, unknown>;
  store?: Pick<CreditStore, 'recordZeroCreditLedgerEvent'>;
}

/**
 * Non-blockingly records a settled `credits_delta: 0` ledger row with real USD cost
 * so amortized background/free-UX calls (VideoRadar refills, Sparks, Slot Suggestions,
 * Edit-Diff Distillation) are included in total API spend & margin reporting.
 */
export function recordZeroCreditTelemetry(
  input: RecordZeroCreditTelemetryInput,
  resolveDefaultStore?: () => Pick<CreditStore, 'recordZeroCreditLedgerEvent'>
): void {
  const userId = String(input.userId || '').trim() || 'system';
  const estimatedUsdCost =
    input.estimatedUsdCost !== undefined && Number.isFinite(input.estimatedUsdCost)
      ? Number(Math.max(0, input.estimatedUsdCost).toFixed(6))
      : calculateEstimatedUsdCost({
          modelId: input.modelId,
          inputTokens: input.inputTokens,
          cachedTokens: input.cachedTokens,
          outputTokens: input.outputTokens,
          imageCount: input.imageCount,
          imageTier: input.imageTier,
          scrapecreatorsCalls: input.scrapecreatorsCalls,
        });

  const store = input.store ?? (resolveDefaultStore ? resolveDefaultStore() : null);
  if (!store) return;

  void store
    .recordZeroCreditLedgerEvent({
      userId,
      actionKey: input.actionKey,
      modelId: input.modelId ?? null,
      inputTokens: toNonNegInt(input.inputTokens),
      outputTokens: toNonNegInt(input.outputTokens),
      cachedTokens: toNonNegInt(input.cachedTokens),
      scrapecreatorsCalls: toNonNegInt(input.scrapecreatorsCalls),
      estimatedUsdCost,
      metadata: {
        zeroCreditTelemetry: true,
        ...(input.metadata || {}),
      },
    })
    .catch((err) => {
      console.warn(
        `[cost-telemetry] Zero-credit telemetry write skipped for ${input.actionKey}:`,
        err instanceof Error ? err.message : err
      );
    });
}

// ============================================================================
// Lightweight Per-User Sliding-Window Fair-Use Rate Limiter (Zero-Credit UX)
// ============================================================================

const FAIR_USE_WINDOW_MS = 60 * 60 * 1000; // 1 hour
const FAIR_USE_MAX_TRACKED_KEYS = 2_000;
const fairUseBuckets = new Map<string, number[]>();

export const FAIR_USE_HOURLY_LIMITS = Object.freeze({
  free: 20,
  paid: 120,
});

export interface FairUseRateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}

export function clearFairUseRateLimitForTests(): void {
  fairUseBuckets.clear();
}

export function checkFreeUxFairUseRateLimit(params: {
  userId: string;
  actionKey: string;
  planTier: PlanTier;
  isUnlimitedOwner?: boolean;
  nowMs?: number;
}): FairUseRateLimitResult {
  if (params.isUnlimitedOwner) {
    return { allowed: true, limit: 999_999, remaining: 999_999, retryAfterSeconds: 0 };
  }

  const nowMs = params.nowMs ?? Date.now();
  const limit =
    params.planTier === 'free' ? FAIR_USE_HOURLY_LIMITS.free : FAIR_USE_HOURLY_LIMITS.paid;
  const bucketKey = `${params.userId}:${params.actionKey}`;
  const cutoff = nowMs - FAIR_USE_WINDOW_MS;
  const existing = (fairUseBuckets.get(bucketKey) || []).filter((ts) => ts > cutoff);

  if (existing.length >= limit) {
    const oldest = existing[0] ?? nowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + FAIR_USE_WINDOW_MS - nowMs) / 1000));
    fairUseBuckets.set(bucketKey, existing);
    return {
      allowed: false,
      limit,
      remaining: 0,
      retryAfterSeconds,
    };
  }

  existing.push(nowMs);
  fairUseBuckets.set(bucketKey, existing);
  if (fairUseBuckets.size > FAIR_USE_MAX_TRACKED_KEYS) {
    const oldestKey = fairUseBuckets.keys().next().value;
    if (oldestKey) fairUseBuckets.delete(oldestKey);
  }

  return {
    allowed: true,
    limit,
    remaining: Math.max(0, limit - existing.length),
    retryAfterSeconds: 0,
  };
}
