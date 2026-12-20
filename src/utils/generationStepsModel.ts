export type GenerationFlowKind =
  | 'brief_concepts'
  | 'full_script'
  | 'viral_hooks'
  | 'express_adapt';

export interface GenerationStepDefinition {
  id: string;
  label: string;
  detail: string;
  /** Calm copy displayed if generation runs > 22s on this step */
  longWaitDetail?: string;
  /** Elapsed milliseconds at which this step becomes active (mirrors asymptotic curve thresholds) */
  startsAtMs: number;
  /** Progress percentage threshold (0..93) at which this step becomes active */
  minProgressPct: number;
}

export interface GenerationFlowConfig {
  kind: GenerationFlowKind;
  headline: string;
  accent: 'amber' | 'teal';
  /** Asymptotic time constant (ms) calibrated to real median latency (~14s for 3 ideas / full script) */
  estimatedTotalMs: number;
  steps: readonly GenerationStepDefinition[];
}

export const GENERATION_LONG_WAIT_THRESHOLD_MS = 22_000;
export const GENERATION_MAX_INFLIGHT_PCT = 93;

export const GENERATION_FLOWS: Record<GenerationFlowKind, GenerationFlowConfig> = {
  brief_concepts: {
    kind: 'brief_concepts',
    headline: 'Pitching 3 Distinct Script Ideas',
    accent: 'teal',
    estimatedTotalMs: 14_000,
    steps: [
      {
        id: 'dna_brief',
        label: 'Reading Creator DNA & Brief',
        detail: 'Aligning voice tone, target length, and chosen complexity level.',
        startsAtMs: 0,
        minProgressPct: 0,
      },
      {
        id: 'viral_structure',
        label: 'Mapping Viral Structure & Hooks',
        detail: 'Analyzing pacing beats and 3-second scroll-stop openers.',
        startsAtMs: 3000,
        minProgressPct: 18,
      },
      {
        id: 'diverge_concepts',
        label: 'Diverging 3 Distinct Concepts',
        detail: 'Building contrasting angles so you can choose the strongest direction.',
        startsAtMs: 10200,
        minProgressPct: 48,
      },
      {
        id: 'polish_pitches',
        label: 'Filtering Clichés & Sharpening Hooks',
        detail: 'Trimming generic phrasing and finalizing beat outlines.',
        longWaitDetail: 'Finalizing hooks & quality check...',
        startsAtMs: 25500,
        minProgressPct: 78,
      },
    ],
  },
  full_script: {
    kind: 'full_script',
    headline: 'Writing Your Full Production Script',
    accent: 'amber',
    estimatedTotalMs: 14_000,
    steps: [
      {
        id: 'lock_direction',
        label: 'Locking Chosen Direction & Hook',
        detail: 'Anchoring your selected concept, story arc, and complexity tier.',
        startsAtMs: 0,
        minProgressPct: 0,
      },
      {
        id: 'write_spoken',
        label: 'Drafting Beat-by-Beat Spoken Lines',
        detail: 'Writing natural camera-ready dialogue paced to your target runtime.',
        startsAtMs: 3000,
        minProgressPct: 18,
      },
      {
        id: 'visual_audio_cues',
        label: 'Layering Visual, B-Roll & Cut Cues',
        detail: 'Pairing every beat with framing notes, on-screen text, and cut rhythm.',
        startsAtMs: 10200,
        minProgressPct: 48,
      },
      {
        id: 'quality_gate',
        label: 'Running Director Quality Gate',
        detail: 'Checking spoken word budget, hook punch, and caption payoff.',
        longWaitDetail: 'Finalizing hooks & quality check...',
        startsAtMs: 25500,
        minProgressPct: 78,
      },
    ],
  },
  express_adapt: {
    kind: 'express_adapt',
    headline: 'Adapting Script to Your Voice',
    accent: 'amber',
    estimatedTotalMs: 14_000,
    steps: [
      {
        id: 'extract_blueprint',
        label: 'Extracting blueprint',
        detail: 'Pulling spoken structure, pacing beats, and opening hook formula.',
        startsAtMs: 0,
        minProgressPct: 0,
      },
      {
        id: 'map_dna',
        label: 'Mapping Creator DNA',
        detail: 'Translating the winning structure into your niche, tone, and proof.',
        startsAtMs: 3000,
        minProgressPct: 18,
      },
      {
        id: 'write_beats',
        label: 'Writing beats & hooks',
        detail: 'Drafting camera-ready dialogue, visual cues, and scroll-stop openers.',
        startsAtMs: 10200,
        minProgressPct: 48,
      },
      {
        id: 'quality_pacing',
        label: 'Quality & pacing check',
        detail: 'Verifying hook punch, word-proportional beat timing, and caption payoff.',
        longWaitDetail: 'Finalizing pacing & quality check...',
        startsAtMs: 25500,
        minProgressPct: 78,
      },
    ],
  },
  viral_hooks: {
    kind: 'viral_hooks',
    headline: 'Crafting Fresh Viral Hooks',
    accent: 'amber',
    estimatedTotalMs: 10_000,
    steps: [
      {
        id: 'scan_script',
        label: 'Scanning Script Angle & DNA',
        detail: 'Reading Beat 1 context, topic tension, and creator tone.',
        startsAtMs: 0,
        minProgressPct: 0,
      },
      {
        id: 'draft_styles',
        label: 'Drafting Scroll-Stop Hook Styles',
        detail: 'Writing Curiosity Gap, Contrarian, Story, and Proof variations.',
        startsAtMs: 3600,
        minProgressPct: 28,
      },
      {
        id: 'rank_punch',
        label: 'Sharpening 3-Second Retention',
        detail: 'Tightening word count for instant mobile legibility.',
        longWaitDetail: 'Finalizing hooks & quality check...',
        startsAtMs: 12000,
        minProgressPct: 65,
      },
    ],
  },
};

export function getGenerationFlowConfig(kind: GenerationFlowKind): GenerationFlowConfig {
  return GENERATION_FLOWS[kind];
}

/**
 * Returns the 0-based active step index given elapsed milliseconds.
 */
export function computeGenerationStepIndex(
  elapsedMs: number,
  steps: readonly GenerationStepDefinition[]
): number {
  if (!steps.length) return 0;
  const safeElapsed = Math.max(0, Number.isFinite(elapsedMs) ? elapsedMs : 0);
  let activeIndex = 0;
  for (let i = 0; i < steps.length; i += 1) {
    if (safeElapsed >= steps[i].startsAtMs) {
      activeIndex = i;
    } else {
      break;
    }
  }
  return activeIndex;
}

/**
 * Derives the 0-based active step index cleanly from the asymptotic progress percentage
 * (Step 1: 0-18%, Step 2: 18-48%, Step 3: 48-78%, Step 4: 78-93%).
 */
export function computeGenerationStepIndexFromProgress(
  progressPct: number,
  steps: readonly GenerationStepDefinition[],
  elapsedMs = 0
): number {
  if (!steps.length) return 0;
  const safePct = Math.max(0, Number.isFinite(progressPct) ? progressPct : 0);
  // Once past the long-wait threshold (>22s), advance cleanly to the final step with calm copy
  if (elapsedMs > GENERATION_LONG_WAIT_THRESHOLD_MS) {
    return steps.length - 1;
  }
  let activeIndex = 0;
  for (let i = 0; i < steps.length; i += 1) {
    if (safePct >= steps[i].minProgressPct) {
      activeIndex = i;
    } else {
      break;
    }
  }
  return activeIndex;
}

/**
 * Latency-calibrated asymptotic progress curve:
 * `Math.min(93, Math.round(93 * (1 - Math.exp(-elapsedSec / tauSec))))`
 * with default `tauSec = 14` (14,000ms) so:
 * - t = 3s  -> ~18% (<= 25%, never front-loaded)
 * - t = 18s -> ~67% (smoothly pacing real ~15-20s LLM latency)
 * - never exceeds 93% while in flight; snaps to 100% ONLY when `completed === true`.
 */
export function computeGenerationProgressPct(
  elapsedMs: number,
  estimatedTotalMs = 14_000,
  options?: { completed?: boolean }
): number {
  if (options?.completed) return 100;
  const safeElapsedMs = Math.max(0, Number.isFinite(elapsedMs) ? elapsedMs : 0);
  const tauSec = Math.max(1, (Number.isFinite(estimatedTotalMs) ? estimatedTotalMs : 14_000) / 1000);
  const elapsedSec = safeElapsedMs / 1000;
  return Math.min(
    GENERATION_MAX_INFLIGHT_PCT,
    Math.max(0, Math.round(GENERATION_MAX_INFLIGHT_PCT * (1 - Math.exp(-elapsedSec / tauSec))))
  );
}

export function formatGenerationElapsed(elapsedMs: number): string {
  const safeMs = Math.max(0, Number.isFinite(elapsedMs) ? elapsedMs : 0);
  const seconds = safeMs / 1000;
  return `${seconds.toFixed(1)}s`;
}
