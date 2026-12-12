import {
  CanvasBoardItem,
  ProductionBoard,
  ScriptBlueprint,
  TimelineCuePoint,
  VideoAnalysisResult,
} from '../types/script';
import { createBlankProductionBoard } from './storyboardUtils';
import { parseTimeSegmentBounds } from './nleExportUtils';

export interface PacingPoint {
  timeSec: number;
  energy: number; // 0..100
  cutDensity: number; // cuts per 5s window
  isCut: boolean;
  label?: string;
}

export interface VideoPacingProfile {
  totalDurationSec: number;
  totalCuts: number;
  avgShotLengthSec: number;
  cutsPerMinute: number;
  hookCutsFirst3Sec: number;
  pacingVerdict: 'Hyper-Cut' | 'Snappy Cinematic' | 'Deliberate Film' | 'Slow Burn';
  points: PacingPoint[];
  cuts: Array<{
    index: number;
    startSec: number;
    durationSec: number;
    shotType: string;
    label: string;
    audioCue: string;
    retentionPurpose: string;
  }>;
}

/**
 * Computes a Pacing & Retention ECG profile from a VideoAnalysisResult and optional audio energy envelope (0..100).
 */
export function computeVideoPacingProfile(
  analysis: VideoAnalysisResult,
  audioEnvelope: number[] = []
): VideoPacingProfile {
  const shots = analysis.shotByShot || [];
  let cursor = 0;
  const cuts = shots.map((shot, idx) => {
    const { startSec, durationSec } = parseTimeSegmentBounds(shot.timestamp, cursor);
    cursor = Math.max(cursor, startSec + durationSec);
    return {
      index: idx + 1,
      startSec,
      durationSec,
      shotType: shot.shotType || 'Medium Shot',
      label: shot.visualDetail || `Beat ${idx + 1}`,
      audioCue: shot.audioAndText || 'Hard cut',
      retentionPurpose: shot.retentionPurpose || 'Maintain momentum',
    };
  });

  const totalDurationSec = Math.max(
    6,
    cuts.reduce((max, c) => Math.max(max, c.startSec + c.durationSec), 0)
  );
  const totalCuts = cuts.length;
  const avgShotLengthSec =
    totalCuts > 0
      ? Number((cuts.reduce((s, c) => s + c.durationSec, 0) / totalCuts).toFixed(2))
      : totalDurationSec;
  const cutsPerMinute = Number(((totalCuts / Math.max(1, totalDurationSec)) * 60).toFixed(1));
  const hookCutsFirst3Sec = cuts.filter((c) => c.startSec < 3).length;

  let pacingVerdict: VideoPacingProfile['pacingVerdict'] = 'Snappy Cinematic';
  if (avgShotLengthSec <= 1.6) pacingVerdict = 'Hyper-Cut';
  else if (avgShotLengthSec <= 3.4) pacingVerdict = 'Snappy Cinematic';
  else if (avgShotLengthSec <= 6.0) pacingVerdict = 'Deliberate Film';
  else pacingVerdict = 'Slow Burn';

  const numPoints = 48;
  const points: PacingPoint[] = [];
  for (let i = 0; i < numPoints; i++) {
    const timeSec = Number(((i / Math.max(1, numPoints - 1)) * totalDurationSec).toFixed(2));
    const nearbyCuts = cuts.filter((c) => Math.abs(c.startSec - timeSec) <= 2.5).length;
    const matchingCut = cuts.find(
      (c) => Math.abs(c.startSec - timeSec) <= totalDurationSec / (numPoints * 1.4)
    );

    let energy = 45 + Math.min(45, nearbyCuts * 18);
    if (audioEnvelope.length > 0) {
      const envIdx = Math.min(
        audioEnvelope.length - 1,
        Math.floor((i / numPoints) * audioEnvelope.length)
      );
      energy = Math.round(audioEnvelope[envIdx] * 0.65 + energy * 0.35);
    } else if (i < 4) {
      energy = Math.min(100, energy + 18);
    }

    points.push({
      timeSec,
      energy: Math.max(8, Math.min(100, Math.round(energy))),
      cutDensity: nearbyCuts,
      isCut: Boolean(matchingCut),
      label: matchingCut ? `Cut ${matchingCut.index}: ${matchingCut.shotType}` : undefined,
    });
  }

  return {
    totalDurationSec,
    totalCuts,
    avgShotLengthSec,
    cutsPerMinute,
    hookCutsFirst3Sec,
    pacingVerdict,
    points,
    cuts,
  };
}

/**
 * Clones an analyzed video's exact cut pacing into a ready-to-save Storyboard ProductionBoard.
 */
export function clonePacingToStoryboardBoard(
  analysis: VideoAnalysisResult,
  newTopic: string
): ProductionBoard {
  const profile = computeVideoPacingProfile(analysis);
  const cleanTopic = newTopic.trim() || `Cloned Pacing — ${analysis.fileName || 'Reference Reel'}`;
  const base = createBlankProductionBoard(`${cleanTopic} (${profile.avgShotLengthSec}s Avg Cut)`);

  const canvasItems: CanvasBoardItem[] = [];
  const timelineCues: TimelineCuePoint[] = [];

  profile.cuts.forEach((cut, idx) => {
    const itemId = `paced-card-${Date.now()}-${idx}`;
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    canvasItems.push({
      id: itemId,
      kind: 'cue-card',
      x: 40 + col * 290,
      y: 40 + row * 220,
      width: 260,
      height: 190,
      title: `Beat ${String(idx + 1).padStart(2, '0')} (${cut.durationSec}s)`,
      body: `[${cut.startSec.toFixed(1)}s–${(cut.startSec + cut.durationSec).toFixed(1)}s] ${cut.retentionPurpose}. Ref: ${cut.label}`,
      accentColor: idx === 0 ? '#F28C28' : '#2BB3C0',
      linkedSecond: Number(cut.startSec.toFixed(1)),
      zIndex: idx + 1,
      lane: idx === 0 ? 'hook' : idx < 3 ? 'setup' : idx < profile.cuts.length - 1 ? 'escalation' : 'payoff',
      cameraMove: 'Push-In',
      lightingMood: analysis.pacingAndEditing?.cameraAndLighting || 'Matched contrast key',
    });

    timelineCues.push({
      id: `paced-cue-${Date.now()}-${idx}`,
      startSec: Number(cut.startSec.toFixed(1)),
      endSec: Number((cut.startSec + Math.max(0.8, cut.durationSec)).toFixed(1)),
      title: `Shot ${idx + 1} · ${cut.shotType}`,
      actionNote: `${cut.label} (${cut.retentionPurpose})`,
      onScreenText: cut.audioCue,
      cueType: idx === 0 ? 'shot' : 'broll',
      color: idx === 0 ? '#F28C28' : '#2BB3C0',
    });
  });

  return {
    ...base,
    subtitle: `${profile.pacingVerdict} · ${profile.totalCuts} cuts (${profile.cutsPerMinute}/min) cloned from ${analysis.fileName}`,
    totalDurationSeconds: Math.round(profile.totalDurationSec),
    canvasItems,
    timelineCues,
  };
}

/**
 * Clones an analyzed video's exact beat pacing into a fresh ScriptBlueprint skeleton ready for writing.
 */
export function clonePacingToScriptBlueprint(
  analysis: VideoAnalysisResult,
  newTopic: string,
  dayNumber: number
): ScriptBlueprint {
  const profile = computeVideoPacingProfile(analysis);
  const topic = newTopic.trim() || `Cloned Pacing — ${analysis.fileName || 'Reel'}`;
  const formatSec = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
  const now = new Date().toISOString();

  return {
    id: `script-paced-${Date.now()}`,
    dayNumber,
    seriesTotal: 30,
    title: topic,
    subtitle: `${profile.pacingVerdict} cadence (${profile.avgShotLengthSec}s avg cut)`,
    category: 'Cloned Pacing Blueprint',
    goal: `Match ${profile.pacingVerdict} rhythm (${profile.cutsPerMinute} cuts/min) from ${analysis.fileName || 'reference'}.`,
    targetLength: `${Math.round(profile.totalDurationSec)}s`,
    studioSetup: {
      framingAndLighting:
        analysis.pacingAndEditing?.cameraAndLighting || 'High-contrast directional key light, solo creator framing',
      bRollNeeded:
        analysis.pacingAndEditing?.bRollRatio || 'Fast rhythmic B-roll matching cut cadences',
    },
    productionStage: 'idea',
    timeline: profile.cuts.map((cut, idx) => ({
      id: `beat-${Date.now()}-${idx}`,
      timeSegment: `${formatSec(cut.startSec)} – ${formatSec(cut.startSec + cut.durationSec)}`,
      section:
        idx === 0
          ? 'Hook Opener'
          : idx === profile.cuts.length - 1
            ? 'Payoff / Loop'
            : `Beat ${idx + 1} (${cut.shotType})`,
      visualCue: `${cut.shotType} — [Your shot: ${cut.retentionPurpose}]`,
      onScreenText: idx === 0 ? 'STRONG 3-WORD HOOK' : '',
      spokenScript: `[Write ~${Math.max(4, Math.round(cut.durationSec * 2.5))} words for this ${cut.durationSec}s beat]`,
    })),
    caption: `${topic}\n\n#reels #instagramgrowth #contentcreator`,
    source: 'custom',
    createdAt: now,
    updatedAt: now,
  };
}
