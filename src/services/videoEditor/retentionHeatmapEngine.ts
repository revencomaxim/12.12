import type { RoughCutSegment } from './audioSilenceAnalyzer';
import {
  buildSequenceTimelineLayout,
  type BrollOverlayItem,
  type RoughCutClip,
} from './multiClipPool';
import { computeSegmentPunchInMap, type AutoPunchInConfig } from './punchInPlanner';

export type RetentionHeatmapColor = 'green' | 'amber' | 'red';
export type RetentionGradeLabel = 'Tight Pacing' | 'Watchable' | 'High Swipe Risk';

export type RetentionWarningType =
  | 'slow_hook_entry'
  | 'static_visual_stretch'
  | 'lingering_dead_gap'
  | 'dense_no_captions'
  | 'missing_script_beat'
  | 'ai_pacing_note';

export type RetentionFixActionId =
  | 'tighten_hook_cut'
  | 'enable_punch_in'
  | 'drop_broll'
  | 'cut_gap'
  | 'enable_captions';

export interface RetentionHeatmapBucket {
  index: number;
  startSec: number;
  endSec: number;
  color: RetentionHeatmapColor;
  label: string;
}

export interface RetentionWarning {
  id: string;
  type: RetentionWarningType;
  severity: 'amber' | 'red';
  timelineSec: number;
  endSec?: number;
  timeLabel: string;
  title: string;
  detail: string;
  fixActionId?: RetentionFixActionId;
  fixLabel?: string;
  targetSegmentId?: string;
  targetBeatIndex?: number;
  targetBrollClipId?: string;
}

export interface RetentionHeatmapInput {
  segments: RoughCutSegment[];
  brollOverlays?: BrollOverlayItem[];
  autoPunchIn: AutoPunchInConfig;
  captionsEnabled: boolean;
  beats?: Array<{ index: number; label: string }>;
  clips?: Array<Pick<RoughCutClip, 'clipId' | 'fileName' | 'durationSec' | 'role'>>;
  missingBeats?: number[];
  leadingSilenceSec?: number;
  bucketCount?: number;
  extraAiWarnings?: Array<Omit<RetentionWarning, 'id' | 'timeLabel'>>;
}

export interface RetentionHeatmapAnalysis {
  retentionScore: number;
  grade: RetentionGradeLabel;
  editedDurationSec: number;
  heatmapBuckets: RetentionHeatmapBucket[];
  warnings: RetentionWarning[];
}

function roundSec(val: number): number {
  return Math.round(val * 1000) / 1000;
}

export function formatRetentionClock(seconds: number): string {
  const s = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(s / 60);
  const secs = Math.floor(s % 60);
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

/**
 * Pure, < 5ms deterministic swipe-risk & pacing retention analyzer operating on the active
 * edited rough-cut timeline.
 */
export function analyzeRetentionHeatmap(
  input: RetentionHeatmapInput
): RetentionHeatmapAnalysis {
  const segments = Array.isArray(input.segments) ? input.segments : [];
  const layout = buildSequenceTimelineLayout(segments);
  const editedDurationSec = layout.totalEditedSec;
  const enabledOverlays = (input.brollOverlays || []).filter(
    (o) => o.enabled && o.timelineEndSec > o.timelineStartSec
  );
  const availableBrollClips = (input.clips || []).filter((c) => c.role === 'broll' && c.durationSec >= 1.2);
  const beats = Array.isArray(input.beats) ? input.beats : [];

  const warnings: RetentionWarning[] = [];

  if (layout.slots.length === 0 || editedDurationSec <= 0.05) {
    return {
      retentionScore: 100,
      grade: 'Tight Pacing',
      editedDurationSec: 0,
      heatmapBuckets: [],
      warnings: [],
    };
  }

  // 1. slow_hook_entry: leading silence or delayed first word > 0.35s at 0:00
  const firstSlot = layout.slots[0];
  const firstSlotDur = firstSlot.timelineEndSec - firstSlot.timelineStartSec;
  const hasLeadingSilenceSegment =
    firstSlot.segment.kind === 'silence' && firstSlotDur > 0.35;
  const hasLeadingDelay =
    typeof input.leadingSilenceSec === 'number' &&
    Number.isFinite(input.leadingSilenceSec) &&
    input.leadingSilenceSec > 0.35;

  if (hasLeadingSilenceSegment || hasLeadingDelay) {
    const delayVal = hasLeadingSilenceSegment ? firstSlotDur : input.leadingSilenceSec!;
    warnings.push({
      id: 'warn-slow-hook-entry',
      type: 'slow_hook_entry',
      severity: 'red',
      timelineSec: 0,
      endSec: roundSec(delayVal),
      timeLabel: '0:00',
      title: `Slow hook entry (${delayVal.toFixed(2)}s silence at 0:00)`,
      detail: 'Viewers swipe within 0.4s if the opening frame has dead air before the first word.',
      fixActionId: 'tighten_hook_cut',
      fixLabel: 'Tighten Hook Cut',
      targetSegmentId: firstSlot.segment.id,
    });
  }

  // 2. lingering_dead_gap: any enabled silence segment > 0.65s still active
  for (const slot of layout.slots) {
    const dur = slot.timelineEndSec - slot.timelineStartSec;
    if (
      slot.segment.kind === 'silence' &&
      dur > 0.65 &&
      !(slot === firstSlot && hasLeadingSilenceSegment)
    ) {
      warnings.push({
        id: `warn-dead-gap-${slot.segment.id}`,
        type: 'lingering_dead_gap',
        severity: 'red',
        timelineSec: slot.timelineStartSec,
        endSec: slot.timelineEndSec,
        timeLabel: formatRetentionClock(slot.timelineStartSec),
        title: `Dead-air pause (${dur.toFixed(2)}s) at ${formatRetentionClock(slot.timelineStartSec)}`,
        detail: 'Un-cut silence longer than 0.65s creates mid-reel drop-off risk.',
        fixActionId: 'cut_gap',
        fixLabel: 'Cut Gap',
        targetSegmentId: slot.segment.id,
      });
    }
  }

  // 3. static_visual_stretch: continuous single-shot talking head > 5.5s with neither
  //    a punch-in scale change nor an enabled B-roll overlay breaking it up.
  const punchMap = computeSegmentPunchInMap(segments, input.autoPunchIn);
  interface VisualInterval {
    startSec: number;
    endSec: number;
    hasBrollOrSwitch: boolean;
    clipId: string;
    scale: number;
  }
  const visualSlices: VisualInterval[] = [];

  for (const slot of layout.slots) {
    const scale = input.autoPunchIn?.enabled ? punchMap[slot.segment.id] ?? 1.0 : 1.0;
    // Slice this slot by any overlapping B-roll overlays
    const overlappingOverlays = enabledOverlays
      .filter(
        (o) =>
          o.timelineStartSec < slot.timelineEndSec - 0.05 &&
          o.timelineEndSec > slot.timelineStartSec + 0.05
      )
      .sort((a, b) => a.timelineStartSec - b.timelineStartSec);

    if (overlappingOverlays.length === 0) {
      visualSlices.push({
        startSec: slot.timelineStartSec,
        endSec: slot.timelineEndSec,
        hasBrollOrSwitch: false,
        clipId: slot.clipId,
        scale,
      });
    } else {
      let cur = slot.timelineStartSec;
      for (const ov of overlappingOverlays) {
        const ovStart = Math.max(cur, ov.timelineStartSec);
        const ovEnd = Math.min(slot.timelineEndSec, ov.timelineEndSec);
        if (ovStart > cur + 0.05) {
          visualSlices.push({
            startSec: cur,
            endSec: ovStart,
            hasBrollOrSwitch: false,
            clipId: slot.clipId,
            scale,
          });
        }
        if (ovEnd > ovStart + 0.05) {
          visualSlices.push({
            startSec: ovStart,
            endSec: ovEnd,
            hasBrollOrSwitch: true,
            clipId: ov.clipId,
            scale: 1.0,
          });
        }
        cur = Math.max(cur, ovEnd);
      }
      if (slot.timelineEndSec > cur + 0.05) {
        visualSlices.push({
          startSec: cur,
          endSec: slot.timelineEndSec,
          hasBrollOrSwitch: false,
          clipId: slot.clipId,
          scale,
        });
      }
    }
  }

  // Group contiguous un-broken talking-head spans having the same clipId & scale
  let stretchStart: number | null = null;
  let stretchEnd = 0;
  let lastClipId = '';
  let lastScale = 1.0;

  const flushStretch = () => {
    if (stretchStart === null) return;
    const dur = stretchEnd - stretchStart;
    if (dur > 5.5) {
      const brollCandidate = availableBrollClips[0];
      const canEnablePunchIn = !input.autoPunchIn?.enabled;
      const useBrollFix = Boolean(brollCandidate) || !canEnablePunchIn;
      const triggerSec = roundSec(stretchStart + Math.min(2.5, dur * 0.35));

      warnings.push({
        id: `warn-static-${Math.round(stretchStart * 100)}`,
        type: 'static_visual_stretch',
        severity: dur > 9.0 ? 'red' : 'amber',
        timelineSec: triggerSec,
        endSec: roundSec(stretchEnd),
        timeLabel: formatRetentionClock(stretchStart),
        title: `Static framing for ${dur.toFixed(1)}s from ${formatRetentionClock(stretchStart)}`,
        detail: brollCandidate
          ? `Talking head stays locked > 5.5s without a pattern interrupt — drop "${brollCandidate.fileName}" B-roll.`
          : 'Single talking-head shot runs > 5.5s without a jump-cut punch-in or B-roll cutaway.',
        fixActionId: brollCandidate
          ? 'drop_broll'
          : canEnablePunchIn
            ? 'enable_punch_in'
            : useBrollFix
              ? 'enable_punch_in'
              : 'enable_punch_in',
        fixLabel: brollCandidate ? 'Drop B-Roll Here' : 'Enable Auto Punch-In',
        ...(brollCandidate ? { targetBrollClipId: brollCandidate.clipId } : {}),
      });
    }
    stretchStart = null;
  };

  for (const slice of visualSlices) {
    if (slice.hasBrollOrSwitch) {
      flushStretch();
      continue;
    }
    if (stretchStart === null) {
      stretchStart = slice.startSec;
      stretchEnd = slice.endSec;
      lastClipId = slice.clipId;
      lastScale = slice.scale;
    } else if (slice.clipId === lastClipId && Math.abs(slice.scale - lastScale) < 0.01) {
      stretchEnd = slice.endSec;
    } else {
      flushStretch();
      stretchStart = slice.startSec;
      stretchEnd = slice.endSec;
      lastClipId = slice.clipId;
      lastScale = slice.scale;
    }
  }
  flushStretch();

  // 4. dense_no_captions: > 12s of speech with Creator DNA Captions OFF
  const totalSpeechSec = layout.slots
    .filter((s) => s.segment.kind !== 'silence')
    .reduce((acc, s) => acc + (s.timelineEndSec - s.timelineStartSec), 0);

  if (totalSpeechSec > 12.0 && !input.captionsEnabled) {
    warnings.push({
      id: 'warn-dense-no-captions',
      type: 'dense_no_captions',
      severity: 'amber',
      timelineSec: Math.min(editedDurationSec, 12.0),
      timeLabel: '0:12',
      title: `${totalSpeechSec.toFixed(0)}s of speech with Captions OFF`,
      detail: 'Silent-scroll viewers skip dense talking-head sections without burned-in captions.',
      fixActionId: 'enable_captions',
      fixLabel: 'Enable DNA Captions',
    });
  }

  // 5. missing_script_beat: active Script Studio beat not covered in footage
  const coveredBeatIndices = new Set(
    layout.slots
      .map((s) => s.segment.matchedBeatIndex)
      .filter((n): n is number => typeof n === 'number' && n > 0)
  );
  const explicitMissing = new Set(
    (input.missingBeats || []).filter((n) => Number.isInteger(n) && n > 0)
  );
  const shouldCheckMissingBeats =
    beats.length > 0 && (coveredBeatIndices.size > 0 || explicitMissing.size > 0);

  if (shouldCheckMissingBeats) {
    for (const beat of beats) {
      const isMissing = explicitMissing.size > 0
        ? explicitMissing.has(beat.index) && !coveredBeatIndices.has(beat.index)
        : !coveredBeatIndices.has(beat.index);
      if (isMissing) {
        const approxTimelineSec = roundSec(
          ((beat.index - 1) / Math.max(1, beats.length)) * editedDurationSec
        );
        warnings.push({
          id: `warn-missing-beat-${beat.index}`,
          type: 'missing_script_beat',
          severity: 'amber',
          timelineSec: approxTimelineSec,
          timeLabel: formatRetentionClock(approxTimelineSec),
          title: `Missing Beat ${beat.index}: ${beat.label}`,
          detail: `Beat ${beat.index} ("${beat.label}") has no kept footage in this rough cut.`,
          targetBeatIndex: beat.index,
        });
      }
    }
  }

  // Optional non-blocking AI pacing insights appended cleanly
  if (Array.isArray(input.extraAiWarnings)) {
    input.extraAiWarnings.slice(0, 6).forEach((ew, idx) => {
      const ts = Math.max(0, Math.min(editedDurationSec, Number(ew.timelineSec) || 0));
      warnings.push({
        ...ew,
        id: `warn-ai-${idx}`,
        timelineSec: roundSec(ts),
        timeLabel: formatRetentionClock(ts),
      });
    });
  }

  warnings.sort((a, b) => a.timelineSec - b.timelineSec);

  // Score calculation: 100 base minus weighted penalties
  let penalty = 0;
  for (const w of warnings) {
    penalty += w.severity === 'red' ? 16 : 9;
  }
  const retentionScore = Math.max(15, Math.min(100, Math.round(100 - penalty)));
  const grade: RetentionGradeLabel =
    retentionScore >= 80
      ? 'Tight Pacing'
      : retentionScore >= 55
        ? 'Watchable'
        : 'High Swipe Risk';

  // Build proportional heatmap buckets along edited timeline
  const safeBucketCount = Math.max(12, Math.min(48, Math.round(input.bucketCount || 24)));
  const bucketDur = editedDurationSec / safeBucketCount;
  const heatmapBuckets: RetentionHeatmapBucket[] = [];

  for (let i = 0; i < safeBucketCount; i += 1) {
    const startSec = roundSec(i * bucketDur);
    const endSec = roundSec((i + 1) * bucketDur);
    const midSec = (startSec + endSec) / 2;

    const hitWarnings = warnings.filter((w) => {
      const wStart = w.timelineSec;
      const wEnd = Math.max(w.timelineSec + bucketDur * 0.6, w.endSec ?? w.timelineSec + 0.8);
      return (midSec >= wStart && midSec <= wEnd) || (wStart >= startSec && wStart < endSec);
    });

    const color: RetentionHeatmapColor = hitWarnings.some((w) => w.severity === 'red')
      ? 'red'
      : hitWarnings.length > 0
        ? 'amber'
        : 'green';

    heatmapBuckets.push({
      index: i,
      startSec,
      endSec,
      color,
      label: hitWarnings[0]?.title || `${formatRetentionClock(startSec)} · Strong retention`,
    });
  }

  return {
    retentionScore,
    grade,
    editedDurationSec,
    heatmapBuckets,
    warnings,
  };
}

export interface RetentionFixState {
  segments: RoughCutSegment[];
  brollOverlays: BrollOverlayItem[];
  autoPunchIn: AutoPunchInConfig;
  captionsEnabled: boolean;
  clips?: Array<Pick<RoughCutClip, 'clipId' | 'fileName' | 'durationSec' | 'role'>>;
  leadingSilenceSec?: number;
}

/**
 * Applies a 1-tap Retention Warning fix deterministically to editor state so both UI
 * and headless unit tests can verify warning resolution & retention score gains.
 */
export function applyRetentionWarningFix(
  state: RetentionFixState,
  warning: RetentionWarning
): RetentionFixState {
  let nextSegments = [...state.segments];
  let nextOverlays = [...state.brollOverlays];
  let nextPunchIn = { ...state.autoPunchIn };
  let nextCaptionsEnabled = state.captionsEnabled;
  let nextLeadingSilence = state.leadingSilenceSec;

  switch (warning.fixActionId) {
    case 'tighten_hook_cut': {
      const firstEnabledIdx = nextSegments.findIndex((s) => s.enabled && s.endSec > s.startSec);
      if (firstEnabledIdx >= 0) {
        const first = nextSegments[firstEnabledIdx];
        if (first.kind === 'silence') {
          nextSegments[firstEnabledIdx] = {
            ...first,
            enabled: false,
            manualOverride: true,
            reason: 'Tightened hook entry',
          };
        } else if (typeof nextLeadingSilence === 'number' && nextLeadingSilence > 0.35) {
          const trimAmount = Math.min(nextLeadingSilence - 0.1, Math.max(0, first.endSec - first.startSec - 0.25));
          nextSegments[firstEnabledIdx] = {
            ...first,
            startSec: roundSec(first.startSec + trimAmount),
            manualOverride: true,
          };
        }
      }
      nextLeadingSilence = 0;
      break;
    }

    case 'cut_gap': {
      if (warning.targetSegmentId) {
        nextSegments = nextSegments.map((seg) =>
          seg.id === warning.targetSegmentId
            ? { ...seg, enabled: false, manualOverride: true, reason: 'Cut lingering dead gap' }
            : seg
        );
      }
      break;
    }

    case 'enable_captions': {
      nextCaptionsEnabled = true;
      break;
    }

    case 'drop_broll': {
      const brollClip =
        (state.clips || []).find((c) => c.clipId === warning.targetBrollClipId) ??
        (state.clips || []).find((c) => c.role === 'broll' && c.durationSec >= 1.2);
      if (brollClip) {
        const dur = Math.min(3.0, Math.max(1.8, brollClip.durationSec * 0.8));
        const tlStart = Math.max(0.2, warning.timelineSec);
        nextOverlays.push({
          id: `broll-fix-${Date.now().toString(36)}-${nextOverlays.length}`,
          clipId: brollClip.clipId,
          sourceStartSec: 0,
          sourceEndSec: roundSec(Math.min(brollClip.durationSec, dur)),
          timelineStartSec: roundSec(tlStart),
          timelineEndSec: roundSec(tlStart + dur),
          reason: `Retention B-roll cutaway (${brollClip.fileName})`,
          enabled: true,
        });
      } else {
        nextPunchIn = { ...nextPunchIn, enabled: true };
      }
      break;
    }

    case 'enable_punch_in': {
      nextPunchIn = { ...nextPunchIn, enabled: true };
      // If a single long unbroken speech segment caused the >5.5s static stretch, split it into
      // 2 segments with a subtle breath-cut boundary so Auto Punch-In visibly breaks up framing.
      const layout = buildSequenceTimelineLayout(nextSegments);
      const targetSlot = layout.slots.find(
        (s) =>
          warning.timelineSec >= s.timelineStartSec - 0.1 &&
          warning.timelineSec <= s.timelineEndSec + 0.1
      );
      if (targetSlot && targetSlot.srcEndSec - targetSlot.srcStartSec > 5.5) {
        const idx = nextSegments.findIndex((s) => s.id === targetSlot.segment.id);
        if (idx >= 0) {
          const orig = nextSegments[idx];
          const mid = roundSec((orig.startSec + orig.endSec) / 2);
          const partA: RoughCutSegment = {
            ...orig,
            id: `${orig.id}-a`,
            endSec: roundSec(mid - 0.02),
            manualOverride: true,
          };
          const microCut: RoughCutSegment = {
            id: `${orig.id}-jump`,
            clipId: orig.clipId,
            startSec: roundSec(mid - 0.02),
            endSec: roundSec(mid + 0.02),
            kind: 'silence',
            enabled: false,
            reason: 'Auto punch-in split',
          };
          const partB: RoughCutSegment = {
            ...orig,
            id: `${orig.id}-b`,
            startSec: roundSec(mid + 0.02),
            manualOverride: true,
          };
          nextSegments.splice(idx, 1, partA, microCut, partB);
        }
      }
      break;
    }

    default:
      break;
  }

  return {
    segments: nextSegments,
    brollOverlays: nextOverlays,
    autoPunchIn: nextPunchIn,
    captionsEnabled: nextCaptionsEnabled,
    clips: state.clips,
    leadingSilenceSec: nextLeadingSilence,
  };
}
