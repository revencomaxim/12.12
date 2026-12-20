export type GenerationFlowKind = 'brief_concepts' | 'full_script' | 'viral_hooks';

export interface GenerationStepDefinition {
  id: string;
  label: string;
  detail: string;
  /** Elapsed milliseconds at which this step becomes active */
  startsAtMs: number;
}

export interface GenerationFlowConfig {
  kind: GenerationFlowKind;
  headline: string;
  accent: 'amber' | 'teal';
  estimatedTotalMs: number;
  steps: readonly GenerationStepDefinition[];
}

export const GENERATION_FLOWS: Record<GenerationFlowKind, GenerationFlowConfig> = {
  brief_concepts: {
    kind: 'brief_concepts',
    headline: 'Pitching 3 Distinct Script Ideas',
    accent: 'teal',
    estimatedTotalMs: 9500,
    steps: [
      {
        id: 'dna_brief',
        label: 'Reading Creator DNA & Brief',
        detail: 'Aligning voice tone, target length, and chosen complexity level.',
        startsAtMs: 0,
      },
      {
        id: 'viral_structure',
        label: 'Mapping Viral Structure & Hooks',
        detail: 'Analyzing pacing beats and 3-second scroll-stop openers.',
        startsAtMs: 2100,
      },
      {
        id: 'diverge_concepts',
        label: 'Diverging 3 Distinct Concepts',
        detail: 'Building contrasting angles so you can choose the strongest direction.',
        startsAtMs: 4600,
      },
      {
        id: 'polish_pitches',
        label: 'Filtering Clichés & Sharpening Hooks',
        detail: 'Trimming generic phrasing and finalizing beat outlines.',
        startsAtMs: 7400,
      },
    ],
  },
  full_script: {
    kind: 'full_script',
    headline: 'Writing Your Full Production Script',
    accent: 'amber',
    estimatedTotalMs: 12000,
    steps: [
      {
        id: 'lock_direction',
        label: 'Locking Chosen Direction & Hook',
        detail: 'Anchoring your selected concept, story arc, and complexity tier.',
        startsAtMs: 0,
      },
      {
        id: 'write_spoken',
        label: 'Drafting Beat-by-Beat Spoken Lines',
        detail: 'Writing natural camera-ready dialogue paced to your target runtime.',
        startsAtMs: 2600,
      },
      {
        id: 'visual_audio_cues',
        label: 'Layering Visual, B-Roll & Cut Cues',
        detail: 'Pairing every beat with framing notes, on-screen text, and cut rhythm.',
        startsAtMs: 6000,
      },
      {
        id: 'quality_gate',
        label: 'Running Director Quality Gate',
        detail: 'Checking spoken word budget, hook punch, and caption payoff.',
        startsAtMs: 9200,
      },
    ],
  },
  viral_hooks: {
    kind: 'viral_hooks',
    headline: 'Crafting Fresh Viral Hooks',
    accent: 'amber',
    estimatedTotalMs: 6500,
    steps: [
      {
        id: 'scan_script',
        label: 'Scanning Script Angle & DNA',
        detail: 'Reading Beat 1 context, topic tension, and creator tone.',
        startsAtMs: 0,
      },
      {
        id: 'draft_styles',
        label: 'Drafting Scroll-Stop Hook Styles',
        detail: 'Writing Curiosity Gap, Contrarian, Story, and Proof variations.',
        startsAtMs: 2000,
      },
      {
        id: 'rank_punch',
        label: 'Sharpening 3-Second Retention',
        detail: 'Tightening word count for instant mobile legibility.',
        startsAtMs: 4300,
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
 * Returns an asymptotic progress percentage (8% to 94%) while active,
 * smoothly climbing across the expected duration without ever stalling harshly at 100% prematurely.
 */
export function computeGenerationProgressPct(
  elapsedMs: number,
  estimatedTotalMs: number
): number {
  const safeElapsed = Math.max(0, Number.isFinite(elapsedMs) ? elapsedMs : 0);
  const safeTotal = Math.max(1000, Number.isFinite(estimatedTotalMs) ? estimatedTotalMs : 8000);
  if (safeElapsed === 0) return 8;
  const ratio = safeElapsed / safeTotal;
  // Smooth ease-out curve that hits ~82% at estimatedTotalMs and asymptotically approaches 94%
  const eased = 1 - Math.exp(-1.75 * ratio);
  return Math.min(94, Math.max(8, Math.round(8 + eased * 86)));
}

export function formatGenerationElapsed(elapsedMs: number): string {
  const safeMs = Math.max(0, Number.isFinite(elapsedMs) ? elapsedMs : 0);
  const seconds = safeMs / 1000;
  return `${seconds.toFixed(1)}s`;
}
