import { hasMultiClipSegments, type RoughCutSegment } from './audioSilenceAnalyzer';

export type PunchInScalePct = 108 | 112 | 116;

export interface AutoPunchInConfig {
  enabled: boolean;
  scalePct: PunchInScalePct;
}

export const DEFAULT_AUTO_PUNCH_IN: AutoPunchInConfig = {
  enabled: true,
  scalePct: 112,
};

/**
 * Computes per-segment zoom scale factors (`1.00 <-> scalePct/100`) ONLY alternating
 * when two kept speech segments are separated by at least one disabled/cut segment
 * (so continuous unbroken speech never unexpectedly zooms mid-sentence).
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

  let isZoomedIn = false;
  let hasSeenEnabled = false;
  let sawCutSinceLastEnabled = false;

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
      continue;
    }

    if (!hasSeenEnabled) {
      hasSeenEnabled = true;
      isZoomedIn = false; // First kept take always starts cleanly at 1.00x wide framing
    } else if (sawCutSinceLastEnabled) {
      isZoomedIn = !isZoomedIn;
    }

    sawCutSinceLastEnabled = false;
    map[seg.id] = isZoomedIn ? zoomScale : 1.0;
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
