import {
  MusicTrackRecord,
  ProductionBoard,
  ScriptBlueprint,
  VideoAnalysisResult,
} from '../types/script';

export type NleMarkerColor = 'cyan' | 'amber' | 'rose' | 'emerald' | 'purple' | 'blue';

export interface NleTimelineMarker {
  id: string;
  startSec: number;
  durationSec: number;
  name: string;
  note: string;
  color: NleMarkerColor;
  spokenText?: string;
}

export interface NleTimelineProject {
  title: string;
  fps: 24 | 25 | 30;
  totalDurationSec: number;
  markers: NleTimelineMarker[];
}

function escapeXml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function parseTimeSegmentBounds(segment: string, fallbackStart: number): {
  startSec: number;
  durationSec: number;
} {
  const cleaned = String(segment || '').trim();
  const matches = cleaned.match(/(\d+(?::\d+)?(?:\.\d+)?)/g);
  if (!matches || matches.length === 0) {
    return { startSec: Math.max(0, fallbackStart), durationSec: 4 };
  }
  const toSec = (token: string): number => {
    if (token.includes(':')) {
      const [m, s] = token.split(':').map((n) => Number(n) || 0);
      return m * 60 + s;
    }
    return Number(token) || 0;
  };
  const start = Math.max(0, toSec(matches[0]));
  if (matches.length >= 2) {
    const end = toSec(matches[1]);
    return {
      startSec: start,
      durationSec: Math.max(0.8, Number((end - start).toFixed(2))),
    };
  }
  return { startSec: start, durationSec: 4 };
}

export function classifyMarkerColor(label: string): NleMarkerColor {
  const lower = String(label || '').toLowerCase();
  if (/hook|open|intro/.test(lower)) return 'amber';
  if (/secret|sauce|reveal|payoff|twist|drop/.test(lower)) return 'rose';
  if (/b-roll|cutaway|visual|insert|shot/.test(lower)) return 'cyan';
  if (/cta|outro|end|loop/.test(lower)) return 'emerald';
  if (/riser|sfx|beat|music|audio/.test(lower)) return 'purple';
  return 'blue';
}

export function buildNleProjectFromScript(
  script: ScriptBlueprint,
  fps: 24 | 25 | 30 = 24
): NleTimelineProject {
  let cursor = 0;
  const markers: NleTimelineMarker[] = (script.timeline || []).map((beat, idx) => {
    const { startSec, durationSec } = parseTimeSegmentBounds(beat.timeSegment, cursor);
    cursor = Math.max(cursor, startSec + durationSec);
    const noteParts = [
      beat.visualCue ? `VISUAL: ${beat.visualCue}` : '',
      beat.spokenScript ? `AUDIO: ${beat.spokenScript}` : '',
      beat.onScreenText ? `TEXT: ${beat.onScreenText}` : '',
    ].filter(Boolean);
    return {
      id: beat.id || `beat-${idx + 1}`,
      startSec,
      durationSec,
      name: `${String(idx + 1).padStart(2, '0')} · ${beat.section || 'Beat'}`,
      note: noteParts.join(' | '),
      color: classifyMarkerColor(beat.section || ''),
      spokenText: beat.spokenScript || beat.onScreenText || '',
    };
  });

  const totalDurationSec = Math.max(
    10,
    markers.reduce((max, m) => Math.max(max, m.startSec + m.durationSec), 0)
  );

  return {
    title: script.title || 'YouTuMax Script',
    fps,
    totalDurationSec,
    markers,
  };
}

export function buildNleProjectFromStoryboard(
  board: ProductionBoard,
  fps: 24 | 25 | 30 = 24
): NleTimelineProject {
  const cues = [...(board.timelineCues || [])].sort((a, b) => a.startSec - b.startSec);
  const markers: NleTimelineMarker[] =
    cues.length > 0
      ? cues.map((cue, idx) => ({
          id: cue.id || `cue-${idx + 1}`,
          startSec: Math.max(0, Number(cue.startSec) || 0),
          durationSec: Math.max(0.5, Number((cue.endSec - cue.startSec).toFixed(2)) || 3),
          name: `${String(idx + 1).padStart(2, '0')} · ${cue.title || 'Shot'}`,
          note: `${cue.cueType.toUpperCase()}${cue.actionNote ? ` — ${cue.actionNote}` : ''}`,
          color: classifyMarkerColor(cue.cueType === 'audio' ? 'sfx' : cue.title),
          spokenText: cue.onScreenText || cue.actionNote || '',
        }))
      : (board.canvasItems || []).map((item, idx) => ({
          id: item.id || `card-${idx + 1}`,
          startSec: typeof item.linkedSecond === 'number' ? Math.max(0, item.linkedSecond) : idx * 3,
          durationSec: 3,
          name: `${String(idx + 1).padStart(2, '0')} · ${item.title || 'Shot'}`,
          note: [item.shotSize, item.cameraMove, item.lightingMood, item.body]
            .filter(Boolean)
            .join(' · '),
          color: classifyMarkerColor(item.title || item.shotSize || ''),
          spokenText: item.body || '',
        }));

  const totalDurationSec = Math.max(
    board.totalDurationSeconds || 10,
    markers.reduce((max, m) => Math.max(max, m.startSec + m.durationSec), 0)
  );

  return {
    title: board.title || 'YouTuMax Storyboard',
    fps,
    totalDurationSec,
    markers,
  };
}

export function buildNleProjectFromVideoAnalysis(
  report: VideoAnalysisResult,
  fps: 24 | 25 | 30 = 30
): NleTimelineProject {
  const scenes = Array.isArray(report.scenes) ? report.scenes : [];
  let markers: NleTimelineMarker[] = [];

  if (scenes.length > 0) {
    const voByScene = new Map<number, string>();
    for (const line of report.remixedVoiceover || []) {
      if (typeof line?.sceneNumber === 'number' && line.spokenLine) {
        voByScene.set(line.sceneNumber, String(line.spokenLine).trim());
      }
    }

    markers = scenes.map((sc, idx) => {
      const startSec = Math.max(0, Number(sc.startSec) || 0);
      const rawDuration =
        typeof sc.durationSec === 'number' && sc.durationSec > 0
          ? sc.durationSec
          : typeof sc.endSec === 'number' && sc.endSec > startSec
            ? sc.endSec - startSec
            : 1.5;
      const durationSec = Math.max(0.25, Number(rawDuration.toFixed(2)));
      const sceneNum = typeof sc.sceneNumber === 'number' ? sc.sceneNumber : idx + 1;
      const setupLabel = sc.setupGroup || 'Scene';
      const shotLabel = sc.shotSize || 'Shot';
      const noteParts = [
        sc.actionAndSubject ? `ACTION: ${sc.actionAndSubject}` : '',
        sc.cameraAngle || sc.cameraMovement
          ? `CAM: ${[sc.cameraAngle, sc.cameraMovement].filter(Boolean).join(' · ')}`
          : '',
        sc.cutAndAudioTrigger ? `CUT/AUDIO: ${sc.cutAndAudioTrigger}` : '',
        sc.onScreenText && sc.onScreenText !== 'None' ? `TEXT: ${sc.onScreenText}` : '',
        sc.yourRecreation ? `RECREATION: ${sc.yourRecreation}` : '',
      ].filter(Boolean);

      return {
        id: `scene-${sceneNum}`,
        startSec,
        durationSec,
        name: `S${String(sceneNum).padStart(2, '0')} · ${setupLabel} · ${shotLabel}`,
        note: noteParts.join(' | '),
        color: classifyMarkerColor(idx === 0 ? 'hook' : `${setupLabel} ${shotLabel}`),
        spokenText:
          voByScene.get(sceneNum) ||
          sc.yourRecreation ||
          (sc.onScreenText && sc.onScreenText !== 'None' ? sc.onScreenText : '') ||
          sc.actionAndSubject ||
          '',
      };
    });
  } else {
    let cursor = 0;
    markers = (report.shotByShot || []).map((shot, idx) => {
      const { startSec, durationSec } = parseTimeSegmentBounds(shot.timestamp, cursor);
      cursor = Math.max(cursor, startSec + durationSec);
      return {
        id: `shot-${idx + 1}`,
        startSec,
        durationSec,
        name: `CUT ${String(idx + 1).padStart(2, '0')} · ${shot.shotType || 'Scene'}`,
        note: [shot.visualDetail, shot.audioAndText, shot.retentionPurpose]
          .filter(Boolean)
          .join(' | '),
        color: classifyMarkerColor(idx === 0 ? 'hook' : shot.shotType || 'b-roll'),
        spokenText: shot.audioAndText || shot.visualDetail || '',
      };
    });
  }

  const totalDurationSec = Math.max(
    10,
    markers.reduce((max, m) => Math.max(max, m.startSec + m.durationSec), 0)
  );

  return {
    title: `${report.fileName || 'Analyzed Reel'} — Pacing Cut Map`,
    fps,
    totalDurationSec,
    markers,
  };
}

export function buildNleProjectFromSoundTrack(
  track: MusicTrackRecord,
  beatTimestampsSec: number[],
  fps: 24 | 25 | 30 = 24
): NleTimelineProject {
  const markers: NleTimelineMarker[] = [];

  (track.blueprint?.beatCues || []).forEach((cue, idx) => {
    const { startSec, durationSec } = parseTimeSegmentBounds(cue.timestamp, idx * 4);
    markers.push({
      id: `cue-${idx + 1}`,
      startSec,
      durationSec,
      name: `${cue.section || 'Cue'} · ${cue.energyLevel || ''}`.trim(),
      note: `${cue.editCue || ''} | SFX: ${cue.sfxLayer || 'None'}`,
      color: classifyMarkerColor(cue.section || 'music'),
    });
  });

  beatTimestampsSec.slice(0, 64).forEach((sec, idx) => {
    markers.push({
      id: `beat-${idx + 1}`,
      startSec: Math.max(0, Number(sec.toFixed(2))),
      durationSec: 0.25,
      name: `BEAT ${idx + 1}`,
      note: `${track.blueprint?.bpm || 108} BPM Cut Hit`,
      color: 'purple',
    });
  });

  markers.sort((a, b) => a.startSec - b.startSec);

  const totalDurationSec = Math.max(
    track.blueprint?.durationSeconds || 30,
    markers.reduce((max, m) => Math.max(max, m.startSec + m.durationSec), 0)
  );

  return {
    title: `${track.title || 'Soundtrack'} — Beat & Cue Map`,
    fps,
    totalDurationSec,
    markers,
  };
}

function secondsToRational(seconds: number, fps: number): string {
  const frames = Math.max(0, Math.round(seconds * fps));
  return `${frames}/${fps}s`;
}

/**
 * Generates a valid FCPXML 1.10 timeline document importable into DaVinci Resolve & Final Cut Pro.
 */
export function generateFcpxml(project: NleTimelineProject): string {
  const fps = project.fps || 24;
  const frameDuration = `1/${fps}s`;
  const totalDur = secondsToRational(project.totalDurationSec, fps);
  const safeTitle = escapeXml(project.title || 'YouTuMax Sequence');

  const markerXml = project.markers
    .map((m) => {
      const start = secondsToRational(m.startSec, fps);
      const dur = secondsToRational(Math.max(0.25, m.durationSec), fps);
      const value = escapeXml(m.name);
      const note = escapeXml(m.note);
      return `              <marker start="${start}" duration="${dur}" value="${value}" note="${note}"/>`;
    })
    .join('\n');

  const titleClipsXml = project.markers
    .filter((m) => m.spokenText && m.spokenText.trim().length > 0)
    .map((m, idx) => {
      const offset = secondsToRational(m.startSec, fps);
      const dur = secondsToRational(Math.max(1, m.durationSec), fps);
      const label = escapeXml(m.name);
      const text = escapeXml((m.spokenText || '').slice(0, 140));
      return `              <title ref="r2" lane="1" offset="${offset}" name="${label}" start="0/1s" duration="${dur}">
                <text><text-style ref="ts${idx + 1}">${text}</text-style></text>
                <text-style-def id="ts${idx + 1}"><text-style font="Inter" fontSize="48" fontColor="1 1 1 1" alignment="center"/></text-style-def>
              </title>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE fcpxml>
<fcpxml version="1.10">
  <resources>
    <format id="r1" name="FFVideoFormat1080p${fps}" frameDuration="${frameDuration}" width="1080" height="1920" colorSpace="1-1-1 (Rec. 709)"/>
    <effect id="r2" name="Basic Title" uid=".../Titles.localized/Bumper:Opener.localized/Basic Title.localized/Basic Title.moti"/>
  </resources>
  <library>
    <event name="YouTuMax Export">
      <project name="${safeTitle}">
        <sequence format="r1" duration="${totalDur}" tcStart="0s" tcFormat="NDF" audioLayout="stereo" audioRate="48k">
          <spine>
            <gap name="${safeTitle} — Cut Skeleton" offset="0s" duration="${totalDur}" start="0s">
${markerXml}
${titleClipsXml}
            </gap>
          </spine>
        </sequence>
      </project>
    </event>
  </library>
</fcpxml>
`;
}

function formatSmpteTimecode(seconds: number, fps: number): string {
  const totalFrames = Math.max(0, Math.round(seconds * fps));
  const ff = totalFrames % fps;
  const totalSec = Math.floor(totalFrames / fps);
  const ss = totalSec % 60;
  const mm = Math.floor(totalSec / 60) % 60;
  const hh = Math.floor(totalSec / 3600) + 1; // Standard 01:00:00:00 timeline start
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}:${pad(ff)}`;
}

const EDL_COLOR_MAP: Record<NleMarkerColor, string> = {
  cyan: 'ResolveColorCyan',
  amber: 'ResolveColorYellow',
  rose: 'ResolveColorRed',
  emerald: 'ResolveColorGreen',
  purple: 'ResolveColorPurple',
  blue: 'ResolveColorBlue',
};

/**
 * Generates a DaVinci Resolve / Premiere compatible CMX 3600 Marker EDL.
 */
export function generateEdl(project: NleTimelineProject): string {
  const fps = project.fps || 24;
  const header = [
    `TITLE: ${(project.title || 'YOUTUMAX_STUDIO').toUpperCase()}`,
    'FCM: NON-DROP FRAME',
    '',
  ];

  const rows = project.markers.map((m, idx) => {
    const num = String(idx + 1).padStart(3, '0');
    const tcIn = formatSmpteTimecode(m.startSec, fps);
    const tcOut = formatSmpteTimecode(m.startSec + Math.max(0.5, m.durationSec), fps);
    const color = EDL_COLOR_MAP[m.color] || 'ResolveColorCyan';
    const cleanNote = (m.note || m.name).replace(/[\r\n]+/g, ' ').slice(0, 160);
    return [
      `${num}  001      V     C        ${tcIn} ${tcOut} ${tcIn} ${tcOut}`,
      ` |C:${color} |M:${m.name.replace(/[\r\n]+/g, ' ')} |D:1`,
      `* FROM CLIP NAME: ${cleanNote}`,
      '',
    ].join('\n');
  });

  return [...header, ...rows].join('\n');
}

function formatSrtTimestamp(seconds: number): string {
  const safe = Math.max(0, seconds);
  const ms = Math.round((safe % 1) * 1000);
  const totalSec = Math.floor(safe);
  const ss = totalSec % 60;
  const mm = Math.floor(totalSec / 60) % 60;
  const hh = Math.floor(totalSec / 3600);
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  return `${pad(hh)}:${pad(mm)}:${pad(ss)},${pad(ms, 3)}`;
}

/**
 * Generates an SRT subtitle file ready for DaVinci Resolve, CapCut, or Premiere captions.
 */
export function generateSrt(project: NleTimelineProject): string {
  const spokenMarkers = project.markers.filter(
    (m) => (m.spokenText && m.spokenText.trim()) || (m.name && m.name.trim())
  );
  return spokenMarkers
    .map((m, idx) => {
      const start = formatSrtTimestamp(m.startSec);
      const end = formatSrtTimestamp(m.startSec + Math.max(0.8, m.durationSec));
      const text = (m.spokenText && m.spokenText.trim()) || m.name;
      return `${idx + 1}\n${start} --> ${end}\n${text.trim()}\n`;
    })
    .join('\n');
}

const CSV_COLOR_MAP: Record<NleMarkerColor, string> = {
  cyan: 'Cyan',
  amber: 'Yellow',
  rose: 'Red',
  emerald: 'Green',
  purple: 'Purple',
  blue: 'Blue',
};

function escapeCsvCell(value: string): string {
  const cleaned = String(value ?? '').replace(/[\r\n]+/g, ' ');
  if (/[",]/.test(cleaned)) {
    return `"${cleaned.replace(/"/g, '""')}"`;
  }
  return cleaned;
}

/**
 * Generates a DaVinci Resolve / Premiere compatible CSV Marker sheet.
 */
export function generateResolveCsvMarkers(project: NleTimelineProject): string {
  const fps = project.fps || 24;
  const header = [
    '#',
    'Record In',
    'Record Out',
    'Duration (s)',
    'Color',
    'Name',
    'Notes',
    'Spoken / Caption',
  ].join(',');

  const rows = project.markers.map((m, idx) => {
    const tcIn = formatSmpteTimecode(m.startSec, fps);
    const dur = Math.max(0.25, m.durationSec);
    const tcOut = formatSmpteTimecode(m.startSec + dur, fps);
    const color = CSV_COLOR_MAP[m.color] || 'Cyan';
    return [
      String(idx + 1),
      tcIn,
      tcOut,
      dur.toFixed(2),
      color,
      m.name,
      m.note,
      m.spokenText || '',
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return [header, ...rows].join('\n') + '\n';
}

export function triggerTextFileDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
