import { hasMultiClipSegments, type EditedTimelineStats, type RoughCutSegment } from './audioSilenceAnalyzer';
import type { DuckingEnvelopePoint } from './autoDuckingEngine';
import type { BrollOverlayItem } from './multiClipPool';
import { computeSegmentPunchInMap, type AutoPunchInConfig } from './punchInPlanner';

export type SupportedFcpxmlFps = 24 | 25 | 30 | 60;

export interface FcpxmlBeatMeta {
  index: number;
  label: string;
}

export interface FcpxmlClipMeta {
  clipId: string;
  fileName: string;
  durationSec: number;
}

export interface FcpxmlMusicTrackMeta {
  title: string;
  fileName?: string;
  durationSec?: number;
  startOffsetSec?: number;
  envelopePoints?: DuckingEnvelopePoint[];
}

export interface GenerateFcpxmlInput {
  fileName: string;
  durationSec: number;
  fps: SupportedFcpxmlFps;
  keptSegments: RoughCutSegment[];
  scriptTitle: string;
  beats: FcpxmlBeatMeta[];
  autoPunchIn?: AutoPunchInConfig;
  clips?: FcpxmlClipMeta[];
  brollOverlays?: BrollOverlayItem[];
  musicTrack?: FcpxmlMusicTrackMeta | null;
}

const FPS_RATIONAL_MAP: Record<
  SupportedFcpxmlFps,
  { frameNum: number; frameDen: number; formatName: string }
> = {
  24: { frameNum: 1001, frameDen: 24000, formatName: 'FFVideoFormat1080p2398' },
  25: { frameNum: 1, frameDen: 25, formatName: 'FFVideoFormat1080p25' },
  30: { frameNum: 1001, frameDen: 30000, formatName: 'FFVideoFormat1080p2997' },
  60: { frameNum: 1001, frameDen: 60000, formatName: 'FFVideoFormat1080p5994' },
};

/**
 * Escapes XML attribute and text node special characters strictly cleanly.
 */
export function escapeXml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function resolveFpsConfig(fps: number): {
  fps: SupportedFcpxmlFps;
  frameNum: number;
  frameDen: number;
  formatName: string;
} {
  if (fps === 24 || fps === 25 || fps === 30 || fps === 60) {
    return { fps, ...FPS_RATIONAL_MAP[fps] };
  }
  return { fps: 30, ...FPS_RATIONAL_MAP[30] };
}

/**
 * Snaps seconds to exact rational FCPXML frame fraction (`(frameCount * frameNum)/frameDen`s)
 * so DaVinci Resolve & Premiere import with zero sub-frame drift.
 */
export function toFrameCount(seconds: number, fps: SupportedFcpxmlFps): number {
  const cfg = resolveFpsConfig(fps);
  const frameDurationSec = cfg.frameNum / cfg.frameDen;
  return Math.max(0, Math.round(Math.max(0, seconds) / frameDurationSec));
}

export function framesToRationalTime(frameCount: number, fps: SupportedFcpxmlFps): string {
  const cfg = resolveFpsConfig(fps);
  const safeFrames = Math.max(0, Math.round(frameCount));
  if (safeFrames === 0) return `0/${cfg.frameDen}s`;
  const numerator = safeFrames * cfg.frameNum;
  return `${numerator}/${cfg.frameDen}s`;
}

export function toRationalTime(seconds: number, fps: SupportedFcpxmlFps): string {
  return framesToRationalTime(toFrameCount(seconds, fps), fps);
}

/**
 * Generates a spec-valid FCPXML v1.10 rough-cut timeline document ready for
 * DaVinci Resolve, Adobe Premiere Pro, and Final Cut Pro import.
 * Supports single-clip and multi-clip spines, connected `lane="1"` muted B-roll overlays,
 * and `lane="-1"` ducked music track keyframes.
 */
export function generateFcpxmlV110(input: GenerateFcpxmlInput): string {
  const cfg = resolveFpsConfig(input.fps);
  const safeTitle = (input.scriptTitle || 'YouTuMax Rough Cut').trim() || 'YouTuMax Rough Cut';
  const safeFileName = (input.fileName || 'source-clip.mp4').trim() || 'source-clip.mp4';
  const frameDurationStr = `${cfg.frameNum}/${cfg.frameDen}s`;

  const beatByIndex = new Map<number, string>(
    (input.beats || []).map((b) => [b.index, (b.label || `Beat ${b.index}`).trim()])
  );

  const isMultiClip =
    hasMultiClipSegments(input.keptSegments) || (input.clips && input.clips.length > 1);
  const orderedAll = isMultiClip
    ? [...(input.keptSegments || [])]
    : [...(input.keptSegments || [])].sort((a, b) => a.startSec - b.startSec);

  const punchMap = input.autoPunchIn?.enabled
    ? computeSegmentPunchInMap(orderedAll, input.autoPunchIn)
    : {};
  const rawKept = orderedAll.filter((s) => s.enabled && s.endSec > s.startSec);

  // Build resource <asset> catalog cleanly (r2 = primary or first clip; r3.. = additional clips; rMusic = audio)
  const assetList: Array<{ refId: string; clipId: string; fileName: string; durationSec: number }> = [];
  const refByClipId = new Map<string, string>();
  let nextAssetNum = 2;

  const ensureClipAsset = (clipId: string, fileName: string, durationSec: number): string => {
    const existing = refByClipId.get(clipId);
    if (existing) return existing;
    const refId = `r${nextAssetNum++}`;
    refByClipId.set(clipId, refId);
    assetList.push({
      refId,
      clipId,
      fileName: (fileName || safeFileName).trim() || safeFileName,
      durationSec: Math.max(0.2, durationSec || input.durationSec || 1),
    });
    return refId;
  };

  if (Array.isArray(input.clips) && input.clips.length > 0) {
    for (const c of input.clips) {
      ensureClipAsset(c.clipId, c.fileName, c.durationSec);
    }
  } else {
    ensureClipAsset('__primary__', safeFileName, input.durationSec);
  }

  for (const seg of rawKept) {
    if (seg.clipId && !refByClipId.has(seg.clipId)) {
      ensureClipAsset(seg.clipId, safeFileName, Math.max(input.durationSec, seg.endSec));
    }
  }

  const enabledBroll = (input.brollOverlays || []).filter(
    (b) => b.enabled && b.timelineEndSec > b.timelineStartSec && b.sourceEndSec > b.sourceStartSec
  );
  for (const broll of enabledBroll) {
    if (!refByClipId.has(broll.clipId)) {
      ensureClipAsset(broll.clipId, `${broll.clipId}.mp4`, Math.max(broll.sourceEndSec, 5));
    }
  }

  const defaultPrimaryRefId = assetList[0]?.refId ?? 'r2';

  let musicAssetXml = '';
  let musicRefId = '';
  if (input.musicTrack && input.musicTrack.title) {
    musicRefId = `r${nextAssetNum++}`;
    const musicName = (input.musicTrack.fileName || input.musicTrack.title).trim();
    const musicDurFrames = Math.max(
      1,
      toFrameCount(Math.max(input.durationSec, input.musicTrack.durationSec || 30), cfg.fps)
    );
    const musicUri = `file://localhost/${encodeURIComponent(musicName)}`;
    musicAssetXml = `\n    <asset id="${musicRefId}" name="${escapeXml(musicName)}" src="${escapeXml(
      musicUri
    )}" start="0/${cfg.frameDen}s" duration="${framesToRationalTime(
      musicDurFrames,
      cfg.fps
    )}" hasVideo="0" hasAudio="1" audioSources="1" audioChannels="2" audioRate="48000"/>`;
  }

  // Precompute spine clip timing slots so B-roll & Music lanes attach cleanly to parent spine clips
  interface SpineClipInfo {
    seg: RoughCutSegment;
    refId: string;
    spineOffsetFrames: number;
    startFrame: number;
    clipFrames: number;
    timelineStartSec: number;
    timelineEndSec: number;
  }

  const spineInfos: SpineClipInfo[] = [];
  let spineOffsetFrames = 0;
  for (const seg of rawKept) {
    const startFrame = toFrameCount(seg.startSec, cfg.fps);
    const endFrame = toFrameCount(seg.endSec, cfg.fps);
    const clipFrames = Math.max(1, endFrame - startFrame);
    const refId = (seg.clipId && refByClipId.get(seg.clipId)) || defaultPrimaryRefId;
    const tlStart = spineOffsetFrames * (cfg.frameNum / cfg.frameDen);
    const tlEnd = (spineOffsetFrames + clipFrames) * (cfg.frameNum / cfg.frameDen);
    spineInfos.push({
      seg,
      refId,
      spineOffsetFrames,
      startFrame,
      clipFrames,
      timelineStartSec: tlStart,
      timelineEndSec: tlEnd,
    });
    spineOffsetFrames += clipFrames;
  }

  const totalSequenceFrames = Math.max(1, spineOffsetFrames);
  const totalSequenceDuration = framesToRationalTime(totalSequenceFrames, cfg.fps);

  let lastMarkedBeat: number | undefined;
  const clipXmlLines: string[] = [];

  spineInfos.forEach((info, infoIdx) => {
    const { seg, refId, startFrame, clipFrames } = info;
    const clipMeta = assetList.find((a) => a.refId === refId);
    const clipBaseName = clipMeta?.fileName || safeFileName;
    const clipName = seg.matchedBeatIndex
      ? `Beat ${String(seg.matchedBeatIndex).padStart(2, '0')} · ${beatByIndex.get(seg.matchedBeatIndex) || 'Take'}`
      : clipBaseName;

    const offsetAttr = framesToRationalTime(info.spineOffsetFrames, cfg.fps);
    const startAttr = framesToRationalTime(startFrame, cfg.fps);
    const durationAttr = framesToRationalTime(clipFrames, cfg.fps);

    const punchScale = punchMap[seg.id] ?? 1.0;
    const transformXml =
      punchScale > 1.01
        ? `\n              <adjust-transform scale="${punchScale.toFixed(2)} ${punchScale.toFixed(2)}" position="0 -4" />`
        : '';

    let markerXml = '';
    if (
      typeof seg.matchedBeatIndex === 'number' &&
      seg.matchedBeatIndex > 0 &&
      seg.matchedBeatIndex !== lastMarkedBeat
    ) {
      lastMarkedBeat = seg.matchedBeatIndex;
      const beatTitle = beatByIndex.get(seg.matchedBeatIndex) || 'Section';
      const markerLabel = `Beat ${String(seg.matchedBeatIndex).padStart(2, '0')} · ${beatTitle}`;
      const markerNote = seg.transcriptSnippet ? seg.transcriptSnippet.slice(0, 120) : '';
      markerXml = `\n              <marker start="${startAttr}" duration="${frameDurationStr}" value="${escapeXml(markerLabel)}"${markerNote ? ` note="${escapeXml(markerNote)}"` : ''}/>`;
    }

    // Attach any connected B-roll overlays (lane="1", muted audio) whose timelineStart falls inside this spine clip
    let brollXml = '';
    for (const broll of enabledBroll) {
      const belongsHere =
        infoIdx === spineInfos.length - 1
          ? broll.timelineStartSec >= info.timelineStartSec - 0.02
          : broll.timelineStartSec >= info.timelineStartSec - 0.02 &&
            broll.timelineStartSec < info.timelineEndSec - 0.02;
      if (!belongsHere) continue;

      const bRefId = refByClipId.get(broll.clipId) || defaultPrimaryRefId;
      const bClipName = assetList.find((a) => a.refId === bRefId)?.fileName || 'B-Roll';
      const relOffsetFrames =
        startFrame + toFrameCount(Math.max(0, broll.timelineStartSec - info.timelineStartSec), cfg.fps);
      const bSrcStartFrames = toFrameCount(broll.sourceStartSec, cfg.fps);
      const bDurFrames = Math.max(1, toFrameCount(broll.timelineEndSec - broll.timelineStartSec, cfg.fps));

      brollXml += `\n              <asset-clip ref="${bRefId}" lane="1" offset="${framesToRationalTime(
        relOffsetFrames,
        cfg.fps
      )}" name="${escapeXml(bClipName)}" start="${framesToRationalTime(
        bSrcStartFrames,
        cfg.fps
      )}" duration="${framesToRationalTime(bDurFrames, cfg.fps)}" tcFormat="NDF" audioRole="none">\n                <adjust-volume amount="-96dB"/>\n              </asset-clip>`;
    }

    // Attach optional music/SFX lane (lane="-1") with ducking keyframe anchors to first spine clip
    let musicXml = '';
    if (infoIdx === 0 && musicRefId && input.musicTrack) {
      const musicStartFrames = toFrameCount(input.musicTrack.startOffsetSec ?? 0, cfg.fps);
      const keyframes = (input.musicTrack.envelopePoints || []).slice(0, 64);
      const keyframeXml =
        keyframes.length > 0
          ? `\n                <adjust-volume amount="0dB">\n                  <keyframeAnimation>\n${keyframes
              .map(
                (kf) =>
                  `                    <keyframe time="${framesToRationalTime(
                    musicStartFrames + toFrameCount(kf.timeSec, cfg.fps),
                    cfg.fps
                  )}" value="${kf.gainDb.toFixed(1)}dB"/>`
              )
              .join('\n')}\n                  </keyframeAnimation>\n                </adjust-volume>`
          : '\n                <adjust-volume amount="-12dB"/>';

      musicXml = `\n              <asset-clip ref="${musicRefId}" lane="-1" offset="${startAttr}" name="${escapeXml(
        input.musicTrack.title
      )}" start="${framesToRationalTime(
        musicStartFrames,
        cfg.fps
      )}" duration="${totalSequenceDuration}" tcFormat="NDF" audioRole="music">${keyframeXml}\n              </asset-clip>`;
    }

    const innerXml = `${transformXml}${markerXml}${brollXml}${musicXml}`;
    clipXmlLines.push(
      `            <asset-clip ref="${refId}" offset="${offsetAttr}" name="${escapeXml(clipName)}" start="${startAttr}" duration="${durationAttr}" tcFormat="NDF">${innerXml}${innerXml ? '\n            ' : ''}</asset-clip>`
    );
  });

  const resourceAssetLines = assetList.map((a) => {
    const totalSrcFrames = Math.max(1, toFrameCount(a.durationSec, cfg.fps));
    const totalSrcDur = framesToRationalTime(totalSrcFrames, cfg.fps);
    const uri = `file://localhost/${encodeURIComponent(a.fileName)}`;
    return `    <asset id="${a.refId}" name="${escapeXml(a.fileName)}" src="${escapeXml(
      uri
    )}" start="0/${cfg.frameDen}s" duration="${totalSrcDur}" hasVideo="1" format="r1" hasAudio="1" audioSources="1" audioChannels="2" audioRate="48000"/>`;
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE fcpxml>',
    '<fcpxml version="1.10">',
    '  <resources>',
    `    <format id="r1" name="${cfg.formatName}" frameDuration="${frameDurationStr}" width="1080" height="1920" colorSpace="1-1-1 (Rec. 709)"/>`,
    ...resourceAssetLines,
    ...(musicAssetXml ? [musicAssetXml.trimStart()] : []),
    '  </resources>',
    '  <library>',
    `    <event name="${escapeXml(safeTitle)}">`,
    `      <project name="${escapeXml(`${safeTitle} - Rough Cut`)}">`,
    `        <sequence format="r1" duration="${totalSequenceDuration}" tcStart="0/${cfg.frameDen}s" tcFormat="NDF" audioLayout="stereo" audioRate="48k">`,
    '          <spine>',
    ...clipXmlLines,
    '          </spine>',
    '        </sequence>',
    '      </project>',
    '    </event>',
    '  </library>',
    '</fcpxml>',
    '',
  ].join('\n');
}

function formatClock(seconds: number): string {
  const s = Math.max(0, seconds);
  const mins = Math.floor(s / 60);
  const rem = (s % 60).toFixed(1).padStart(4, '0');
  return `${mins}:${rem}`;
}

export function formatCutSheetText(params: {
  scriptTitle: string;
  fileName: string;
  segments: RoughCutSegment[];
  stats: EditedTimelineStats;
  beats: FcpxmlBeatMeta[];
}): string {
  const beatByIdx = new Map<number, string>(params.beats.map((b) => [b.index, b.label]));
  const lines: string[] = [
    `${params.scriptTitle || 'Untitled Script'} — Rough Cut Sheet`,
    `Source Clip: ${params.fileName}`,
    `Original: ${formatClock(params.stats.originalSec)} -> Edited: ${formatClock(params.stats.editedSec)} (Saved ${formatClock(params.stats.savedSec)}, ${params.stats.savedPct}% tighter)`,
    '',
    'KEPT TIMELINE CLIPS:',
  ];

  const kept = params.segments.filter((s) => s.enabled && s.endSec > s.startSec);
  if (kept.length === 0) {
    lines.push('  (No enabled segments selected)');
  } else {
    kept.forEach((seg, idx) => {
      const beatTag = seg.matchedBeatIndex
        ? `[Beat ${String(seg.matchedBeatIndex).padStart(2, '0')} · ${beatByIdx.get(seg.matchedBeatIndex) || 'Beat'}]`
        : '[Kept]';
      const snippet = seg.transcriptSnippet ? ` — "${seg.transcriptSnippet}"` : '';
      lines.push(
        `  ${String(idx + 1).padStart(2, '0')}. ${formatClock(seg.startSec)} -> ${formatClock(seg.endSec)} ${beatTag}${snippet}`
      );
    });
  }

  return lines.join('\n');
}

export function downloadFcpxml(xmlString: string, rawFileName: string): void {
  if (typeof document === 'undefined' || typeof Blob === 'undefined') return;
  const slug = String(rawFileName || 'rough-cut')
    .replace(/\.[^/.]+$/, '')
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'rough-cut';
  const blob = new Blob([xmlString], { type: 'application/xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${slug}.fcpxml`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
