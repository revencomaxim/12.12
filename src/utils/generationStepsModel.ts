export type GenerationFlowKind =
  | 'brief_concepts'
  | 'full_script'
  | 'viral_hooks'
  | 'express_adapt'
  | 'express_adapt_shot_list'
  | 'express_adapt_voiceover_broll'
  | 'express_adapt_before_after'
  | 'express_adapt_pov_day_in_life'
  | 'express_adapt_storytelling_minidoc'
  | 'express_adapt_tutorial_breakdown'
  | 'express_adapt_listicle_tips'
  | 'express_adapt_split_screen_comparison'
  | 'express_adapt_street_interview'
  | 'express_adapt_skit_character';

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
  /** Optional per-flow override for calm long-wait copy threshold (defaults to GENERATION_LONG_WAIT_THRESHOLD_MS) */
  longWaitThresholdMs?: number;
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
    estimatedTotalMs: 26_000,
    longWaitThresholdMs: 28_000,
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
        startsAtMs: 5500,
        minProgressPct: 18,
      },
      {
        id: 'write_beats',
        label: 'Writing beats & hooks',
        detail: 'Drafting camera-ready dialogue, visual cues, and scroll-stop openers.',
        startsAtMs: 15000,
        minProgressPct: 42,
      },
      {
        id: 'quality_pacing',
        label: 'Quality & pacing check',
        detail: 'Verifying hook punch, word-proportional beat timing, and caption payoff.',
        longWaitDetail: 'Polishing beats & pacing check...',
        startsAtMs: 28000,
        minProgressPct: 62,
      },
    ],
  },
  express_adapt_shot_list: {
    kind: 'express_adapt_shot_list',
    headline: 'Building Your Cinematic Shot List',
    accent: 'amber',
    estimatedTotalMs: 28_000,
    longWaitThresholdMs: 30_000,
    steps: [
      {
        id: 'inspect_visual_cuts',
        label: 'Inspecting visual cuts & lighting',
        detail: 'Reading shot sizes, camera movement, lighting mood, and reference cut cadence.',
        startsAtMs: 0,
        minProgressPct: 0,
      },
      {
        id: 'match_gear_dna',
        label: 'Matching your camera & gear DNA',
        detail: 'Tailoring focal lengths, stabilizer moves, and NLE notes to your production kit.',
        startsAtMs: 6000,
        minProgressPct: 20,
      },
      {
        id: 'design_shot_list',
        label: 'Designing shot list & transitions',
        detail: 'Mapping numbered shots, framing, practical lighting, SFX hits, and cut triggers.',
        startsAtMs: 15500,
        minProgressPct: 45,
      },
      {
        id: 'visual_shootability_check',
        label: 'Visual pacing & shootability check',
        detail: 'Verifying visual hook strength, shot variety, lighting continuity, and on-set clarity.',
        longWaitDetail: 'Finalizing shot sequence & shootability check...',
        startsAtMs: 28000,
        minProgressPct: 65,
      },
    ],
  },
  express_adapt_voiceover_broll: {
    kind: 'express_adapt_voiceover_broll',
    headline: 'Building Your VO + B-Roll Storyboard',
    accent: 'amber',
    estimatedTotalMs: 26_000,
    longWaitThresholdMs: 28_000,
    steps: [
      {
        id: 'inspect_vo_broll',
        label: 'Inspecting visual pacing & rhythm',
        detail: 'Reading reference cut cadence, framing mood, and emotional arc.',
        startsAtMs: 0,
        minProgressPct: 0,
      },
      {
        id: 'map_vo_dna',
        label: 'Matching voiceover tone & camera gear',
        detail: 'Aligning spoken voice DNA with your real filming activity and lens kit.',
        startsAtMs: 5500,
        minProgressPct: 18,
      },
      {
        id: 'pair_vo_broll',
        label: 'Pairing voiceover with counterpoint B-roll',
        detail: 'Writing grounded narration alongside continuous physical shots and ambient beds.',
        startsAtMs: 15000,
        minProgressPct: 44,
      },
      {
        id: 'vo_counterpoint_check',
        label: 'VO counterpoint & pacing check',
        detail: 'Verifying natural word budget, anti-cliché phrasing, and zero talking-to-camera drift.',
        longWaitDetail: 'Polishing VO counterpoint & B-roll sync...',
        startsAtMs: 28000,
        minProgressPct: 64,
      },
    ],
  },
  express_adapt_before_after: {
    kind: 'express_adapt_before_after',
    headline: 'Building Your Before / After Transformation',
    accent: 'amber',
    estimatedTotalMs: 26_000,
    longWaitThresholdMs: 28_000,
    steps: [
      {
        id: 'inspect_contrast_arc',
        label: 'Inspecting reference reveal cadence',
        detail: 'Reading hook tease, turning point, and match-cut timing from the reference.',
        startsAtMs: 0,
        minProgressPct: 0,
      },
      {
        id: 'lock_continuity_dna',
        label: 'Locking framing & gear continuity',
        detail: 'Mapping exposure lock, camera alignment, and raw-to-graded shifts to your kit.',
        startsAtMs: 5500,
        minProgressPct: 18,
      },
      {
        id: 'design_reveal_beats',
        label: 'Designing Before -> Process -> After beats',
        detail: 'Structuring contrast opening, turning points, transition triggers, and payoff reveal.',
        startsAtMs: 15000,
        minProgressPct: 44,
      },
      {
        id: 'reveal_pacing_check',
        label: 'Before -> After reveal pacing check',
        detail: 'Verifying transformation completeness, match-cut clarity, and reveal timing.',
        longWaitDetail: 'Finalizing transformation reveal & continuity check...',
        startsAtMs: 28000,
        minProgressPct: 64,
      },
    ],
  },
  express_adapt_pov_day_in_life: {
    kind: 'express_adapt_pov_day_in_life',
    headline: 'Building Your POV Storyboard',
    accent: 'amber',
    estimatedTotalMs: 26_000,
    longWaitThresholdMs: 28_000,
    steps: [
      {
        id: 'inspect_pov_flow',
        label: 'Inspecting POV scene rhythm',
        detail: 'Reading first-person framing, scene progression, and ambient sound texture.',
        startsAtMs: 0,
        minProgressPct: 0,
      },
      {
        id: 'match_pov_gear',
        label: 'Matching POV gear & routine beats',
        detail: 'Tailoring first-person/tripod setups and chronological moments to your real day.',
        startsAtMs: 5500,
        minProgressPct: 18,
      },
      {
        id: 'layer_diegetic_audio',
        label: 'Layering mid-action hook & diegetic SFX',
        detail: 'Dropping straight into motion with real ambient audio cues and zero cliché intros.',
        startsAtMs: 15000,
        minProgressPct: 44,
      },
      {
        id: 'pov_ambient_check',
        label: 'POV ambient flow & authenticity check',
        detail: 'Verifying mid-action opening, chronological thread, and grounded scene pacing.',
        longWaitDetail: 'Finalizing POV scene progression & audio texture...',
        startsAtMs: 28000,
        minProgressPct: 64,
      },
    ],
  },
  express_adapt_storytelling_minidoc: {
    kind: 'express_adapt_storytelling_minidoc',
    headline: 'Building Your Mini-Doc Storyboard',
    accent: 'amber',
    estimatedTotalMs: 26_000,
    longWaitThresholdMs: 28_000,
    steps: [
      {
        id: 'inspect_story_arc',
        label: 'Inspecting reference narrative pacing',
        detail: 'Reading tension curve, visual receipts, and audio shifts from the reference.',
        startsAtMs: 0,
        minProgressPct: 0,
      },
      {
        id: 'map_story_dna',
        label: 'Mapping story stakes & camera kit',
        detail: 'Aligning your turning point, voice DNA, and real filming gear.',
        startsAtMs: 5500,
        minProgressPct: 18,
      },
      {
        id: 'draft_minidoc_beats',
        label: 'Drafting in-medias-res arc & visual proof',
        detail: 'Pairing spoken narration with re-enactment B-roll, receipts, and music drops.',
        startsAtMs: 15000,
        minProgressPct: 44,
      },
      {
        id: 'minidoc_quality_check',
        label: 'Story tension & pacing check',
        detail: 'Verifying mid-conflict Beat 1 hook, twist payoff, and natural word budget.',
        longWaitDetail: 'Polishing story arc & visual proof sync...',
        startsAtMs: 28000,
        minProgressPct: 64,
      },
    ],
  },
  express_adapt_tutorial_breakdown: {
    kind: 'express_adapt_tutorial_breakdown',
    headline: 'Building Your Tutorial Walkthrough',
    accent: 'amber',
    estimatedTotalMs: 26_000,
    longWaitThresholdMs: 28_000,
    steps: [
      {
        id: 'inspect_tutorial_rhythm',
        label: 'Inspecting demo framing & callout pace',
        detail: 'Reading reference result-first hook, cutaways, and on-screen step cadence.',
        startsAtMs: 0,
        minProgressPct: 0,
      },
      {
        id: 'map_tutorial_steps',
        label: 'Sequencing atomic replicable steps',
        detail: 'Breaking your workflow into crystal-clear visual actions and exact settings.',
        startsAtMs: 5500,
        minProgressPct: 18,
      },
      {
        id: 'pair_demo_visuals',
        label: 'Pairing steps with zoom & screen cues',
        detail: 'Mapping overhead/screen crops, on-screen labels, and clean capture tips.',
        startsAtMs: 15000,
        minProgressPct: 44,
      },
      {
        id: 'tutorial_clarity_check',
        label: 'Step clarity & result-first check',
        detail: 'Verifying instant outcome hook, zero filler intros, and tight step sequencing.',
        longWaitDetail: 'Finalizing tutorial steps & visual callouts...',
        startsAtMs: 28000,
        minProgressPct: 64,
      },
    ],
  },
  express_adapt_listicle_tips: {
    kind: 'express_adapt_listicle_tips',
    headline: 'Building Your Rapid Listicle Sheet',
    accent: 'amber',
    estimatedTotalMs: 26_000,
    longWaitThresholdMs: 28_000,
    steps: [
      {
        id: 'inspect_list_cadence',
        label: 'Inspecting list rhythm & visual resets',
        detail: 'Reading quantified hook structure, item pacing, and pattern-interrupt cadence.',
        startsAtMs: 0,
        minProgressPct: 0,
      },
      {
        id: 'order_list_items',
        label: 'Ordering items with best-last escalation',
        detail: 'Locking promised item count and saving your highest-impact tip for the climax.',
        startsAtMs: 5500,
        minProgressPct: 18,
      },
      {
        id: 'build_numbered_resets',
        label: 'Building numbered badges & cut resets',
        detail: 'Pairing each numbered point with distinct camera angles and crisp pop/cut cues.',
        startsAtMs: 15000,
        minProgressPct: 44,
      },
      {
        id: 'listicle_integrity_check',
        label: 'Count accuracy & anti-fluff check',
        detail: 'Verifying promised-vs-delivered count, zero filler transitions, and punchy pacing.',
        longWaitDetail: 'Finalizing numbered points & visual resets...',
        startsAtMs: 28000,
        minProgressPct: 64,
      },
    ],
  },
  express_adapt_split_screen_comparison: {
    kind: 'express_adapt_split_screen_comparison',
    headline: 'Building Your Split-Screen Comparison',
    accent: 'teal',
    estimatedTotalMs: 26_000,
    longWaitThresholdMs: 28_000,
    steps: [
      {
        id: 'inspect_comparison_frame',
        label: 'Inspecting split-frame geometry & hook',
        detail: 'Reading visual contrast beats, side-by-side timing, and reference pacing.',
        startsAtMs: 0,
        minProgressPct: 0,
      },
      {
        id: 'map_ab_contrast',
        label: 'Mapping instant A-vs-B visual proof',
        detail: 'Locking side-by-side badges, green-screen layout cues, and clear verdict arc.',
        startsAtMs: 5500,
        minProgressPct: 18,
      },
      {
        id: 'sync_comparison_beats',
        label: 'Syncing split cuts & contrast labels',
        detail: 'Pairing crisp left/right framing with concise commentary or silent proof.',
        startsAtMs: 15000,
        minProgressPct: 44,
      },
      {
        id: 'comparison_quality_check',
        label: 'Contrast clarity & verdict check',
        detail: 'Verifying instant Beat 1 contrast, zero filler reactions, and clear payoff.',
        longWaitDetail: 'Finalizing split-screen framing & labels...',
        startsAtMs: 28000,
        minProgressPct: 64,
      },
    ],
  },
  express_adapt_street_interview: {
    kind: 'express_adapt_street_interview',
    headline: 'Building Your Interview Sheet',
    accent: 'amber',
    estimatedTotalMs: 26_000,
    longWaitThresholdMs: 28_000,
    steps: [
      {
        id: 'inspect_interview_rhythm',
        label: 'Inspecting interview beat & cold-open hook',
        detail: 'Reading reference Q&A rhythm, mic passes, and reaction cut cadence.',
        startsAtMs: 0,
        minProgressPct: 0,
      },
      {
        id: 'draft_host_guest_arc',
        label: 'Structuring HOST / GUEST dialogue arc',
        detail: 'Crafting a polarizing Beat 1 opener, natural answers, and sharp follow-up probes.',
        startsAtMs: 5500,
        minProgressPct: 18,
      },
      {
        id: 'stage_mic_and_cameras',
        label: 'Staging mic passes & reaction framing',
        detail: 'Pairing every exchange with two-shot framing, whip cuts, and real-world interviewer tips.',
        startsAtMs: 15000,
        minProgressPct: 44,
      },
      {
        id: 'interview_realism_check',
        label: 'Multi-speaker & anti-cliché check',
        detail: 'Verifying distinct HOST/GUEST speaker tags and zero stiff street-intro clichés.',
        longWaitDetail: 'Finalizing dialogue turns & follow-up probes...',
        startsAtMs: 28000,
        minProgressPct: 64,
      },
    ],
  },
  express_adapt_skit_character: {
    kind: 'express_adapt_skit_character',
    headline: 'Building Your Skit Script',
    accent: 'amber',
    estimatedTotalMs: 26_000,
    longWaitThresholdMs: 28_000,
    steps: [
      {
        id: 'inspect_skit_timing',
        label: 'Inspecting comedic rhythm & cut timing',
        detail: 'Reading reference escalation beats, deadpan pauses, and punchline cutoffs.',
        startsAtMs: 0,
        minProgressPct: 0,
      },
      {
        id: 'draft_character_conflict',
        label: 'Writing mid-conflict setup & escalation',
        detail: 'Dropping straight into character tension with escalating comedic turns.',
        startsAtMs: 5500,
        minProgressPct: 18,
      },
      {
        id: 'stage_eyelines_and_roles',
        label: 'Staging eyelines, props & snap cuts',
        detail: 'Locking distinct character tags, opposite eyelines for solo shooting, and beat timing.',
        startsAtMs: 15000,
        minProgressPct: 44,
      },
      {
        id: 'skit_punchline_check',
        label: 'Role separation & punchline check',
        detail: 'Verifying crisp speaker tags, solo shootability, and hard cutoff timing.',
        longWaitDetail: 'Finalizing character beats & comedic timing...',
        startsAtMs: 28000,
        minProgressPct: 64,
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

export type GenStepTranslator = (key: string) => string;

function trGen(t: GenStepTranslator | undefined, key: string, fallback: string): string {
  if (!t) return fallback;
  const out = t(key);
  return out && out !== key && out !== key.replace(/^studio:/, '') ? out : fallback;
}

export function getGenerationFlowConfig(
  kind: GenerationFlowKind,
  t?: GenStepTranslator
): GenerationFlowConfig {
  const base = GENERATION_FLOWS[kind];
  if (!t) return base;
  return {
    ...base,
    headline: trGen(t, `studio:genSteps.${kind}.headline`, base.headline),
    steps: base.steps.map((s) => ({
      ...s,
      label: trGen(t, `studio:genSteps.${kind}.steps.${s.id}.label`, s.label),
      detail: trGen(t, `studio:genSteps.${kind}.steps.${s.id}.detail`, s.detail),
      ...(s.longWaitDetail
        ? { longWaitDetail: trGen(t, `studio:genSteps.${kind}.steps.${s.id}.longWaitDetail`, s.longWaitDetail) }
        : {}),
    })),
  };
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
  elapsedMs = 0,
  longWaitThresholdMs = GENERATION_LONG_WAIT_THRESHOLD_MS
): number {
  if (!steps.length) return 0;
  const safePct = Math.max(0, Number.isFinite(progressPct) ? progressPct : 0);
  // Once past the long-wait threshold, advance cleanly to the final step with calm copy
  if (elapsedMs > longWaitThresholdMs) {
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
