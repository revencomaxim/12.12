import { hasMultiClipSegments, type RoughCutSegment } from './audioSilenceAnalyzer';

export type PunchInScalePct = 108 | 112 | 116;
export type ZoomCutMode = 'alternating_cuts' | 'hook_punch' | 'dynamic_beats';

export interface AutoPunchInConfig {
  enabled: boolean;
  scalePct: PunchInScalePct;
  mode?: ZoomCutMode;
  manualSegmentScales?: Record<string, number>;
}

export const ZOOM_CUT_MODES: ReadonlyArray<{
  id: ZoomCutMode;
  label: string;
  description: string;
}> = [
  {
    id: 'alternating_cuts',
    label: 'Jump Cuts',
    description: 'Alternates 1.0x and punch-in across silence cuts to hide edits seamlessly',
  },
  {
    id: 'hook_punch',
    label: 'Hook Punch',
    description: 'Opens zoomed-in on the hook, widens for body, and punches in on payoff',
  },
  {
    id: 'dynamic_beats',
    label: 'Dynamic Beats',
    description: 'Alternates zoom cadence on every beat segment for high-retention pacing',
  },
];

export const DEFAULT_AUTO_PUNCH_IN: AutoPunchInConfig = {
  enabled: true,
  scalePct: 112,
  mode: 'alternating_cuts',
};

/**
 * Computes per-segment zoom scale factors (`1.00 <-> scalePct/100`) according to the chosen
 * ZoomCutMode (`alternating_cuts` default preserves unbroken speech cleanly; `hook_punch`
 * punches into opening & payoff beats; `dynamic_beats` alternates every kept beat).
 */
export function computeSegmentPunchInMap(
  segments: RoughCutSegment[],
  config: AutoPunchInConfig
): Record<string, number> {
  const ordered = hasMultiClipSegments(segments)
    ? [...(segments || [])]
    : [...(segments || [])].sort((a, b) => a.startSec - b.startSec);
  const map: Record<string, number> = {};
  if (ordered.length === 0) return map;

  const zoomScale =
    config.scalePct === 108 ? 1.08 : config.scalePct === 116 ? 1.16 : 1.12;
  const mode: ZoomCutMode = config.mode ?? 'alternating_cuts';
  const manual = config.manualSegmentScales ?? {};

  const enabledOrdered = ordered.filter((s) => s.enabled && s.endSec > s.startSec);
  const enabledCount = enabledOrdered.length;

  let isZoomedIn = false;
  let hasSeenEnabled = false;
  let sawCutSinceLastEnabled = false;
  let enabledIdx = 0;

  for (const seg of ordered) {
    if (!seg.enabled || seg.endSec <= seg.startSec) {
      map[seg.id] = 1.0;
      if (hasSeenEnabled) {
        sawCutSinceLastEnabled = true;
      }
      continue;
    }

    if (!config.enabled) {
      map[seg.id] = 1.0;
      enabledIdx += 1;
      continue;
    }

    const manualScale = manual[seg.id];
    if (typeof manualScale === 'number' && Number.isFinite(manualScale) && manualScale >= 1.0) {
      map[seg.id] = Math.min(1.25, Math.max(1.0, manualScale));
      hasSeenEnabled = true;
      sawCutSinceLastEnabled = false;
      enabledIdx += 1;
      continue;
    }

    if (mode === 'hook_punch') {
      const isHookOrPayoff = enabledIdx === 0 || (enabledCount >= 3 && enabledIdx === enabledCount - 1);
      map[seg.id] = isHookOrPayoff ? zoomScale : 1.0;
      hasSeenEnabled = true;
      sawCutSinceLastEnabled = false;
      enabledIdx += 1;
      continue;
    }

    if (mode === 'dynamic_beats') {
      map[seg.id] = enabledIdx % 2 === 1 ? zoomScale : 1.0;
      hasSeenEnabled = true;
      sawCutSinceLastEnabled = false;
      enabledIdx += 1;
      continue;
    }

    // Default: alternating_cuts
    if (!hasSeenEnabled) {
      hasSeenEnabled = true;
      isZoomedIn = false; // First kept take always starts cleanly at 1.00x wide framing
    } else if (sawCutSinceLastEnabled) {
      isZoomedIn = !isZoomedIn;
    }

    sawCutSinceLastEnabled = false;
    map[seg.id] = isZoomedIn ? zoomScale : 1.0;
    enabledIdx += 1;
  }

  return map;
}

/**
 * Returns the active CSS/compositor zoom scale at a given source timestamp.
 */
export function getPunchInScaleAtSourceTime(
  segments: RoughCutSegment[],
  punchInMap: Record<string, number>,
  sourceTimeSec: number,
  enabled: boolean
): number {
  if (!enabled || !Array.isArray(segments) || segments.length === 0) {
    return 1.0;
  }
  const active = segments.find(
    (s) => s.enabled && sourceTimeSec >= s.startSec - 0.02 && sourceTimeSec < s.endSec + 0.02
  );
  if (!active) return 1.0;
  return punchInMap[active.id] ?? 1.0;
}
