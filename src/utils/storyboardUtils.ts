import type {
  CameraMovementKind,
  CanvasBoardItem,
  CanvasPoint,
  CanvasStroke,
  LightingFixtureNode,
  LightingMoodTheme,
  ProductionBoard,
  ScriptBlueprint,
  ShotSizeCode,
  SplitScreenMode,
  StoryboardFrame,
  TimelineCuePoint,
} from '../types/script.ts';
import type { CreatorGearFormat } from '../types/creatorPersonalization.ts';
import { parseTargetSeconds } from './scriptUtils.ts';

export const BOARD_PAYLOAD_SAFE_MAX_BYTES = 850_000;

export interface LightingPresetDefinition {
  id: string;
  name: string;
  summary: string;
  mood: LightingMoodTheme;
  nodes: Omit<LightingFixtureNode, 'id'>[];
}

export const LIGHTING_PRESETS: LightingPresetDefinition[] = [
  {
    id: 'darkroom-warm',
    name: 'Darkroom Tungsten + Cool Key',
    summary: 'Signature studio contrast: cool 5200K key side-left, warm 2800K practical back-left, faint teal screen rim.',
    mood: 'teal-amber',
    nodes: [
      {
        kind: 'subject',
        label: 'Creator / Desk',
        x: 50,
        y: 44,
        rotationDeg: 180,
        kelvin: 5600,
        intensity: 100,
        beamAngleDeg: 45,
        modifier: 'Seated Chest-Up',
        enabled: true,
      },
      {
        kind: 'camera',
        label: 'Main Camera',
        x: 50,
        y: 78,
        rotationDeg: 0,
        kelvin: 5600,
        intensity: 100,
        beamAngleDeg: 58,
        modifier: 'Tripod 1.4m Eye-Level',
        enabled: true,
      },
      {
        kind: 'key',
        label: 'Key Light / Window',
        x: 24,
        y: 62,
        rotationDeg: 48,
        kelvin: 5200,
        intensity: 80,
        beamAngleDeg: 55,
        modifier: 'Diffused Soft Source',
        enabled: true,
      },
      {
        kind: 'practical',
        label: 'Warm Accent Lamp',
        x: 22,
        y: 22,
        rotationDeg: 145,
        kelvin: 2700,
        intensity: 55,
        beamAngleDeg: 95,
        modifier: '2700K Desk Lamp',
        enabled: true,
      },
      {
        kind: 'rim',
        label: 'Background Rim Glow',
        x: 78,
        y: 24,
        rotationDeg: 225,
        kelvin: 6500,
        intensity: 45,
        beamAngleDeg: 65,
        modifier: 'Subtle Edge Accent',
        enabled: true,
      },
      {
        kind: 'fill',
        label: 'Negative / Bounce Fill',
        x: 76,
        y: 64,
        rotationDeg: 315,
        kelvin: 5600,
        intensity: 20,
        beamAngleDeg: 75,
        modifier: 'Negative Fill Flag',
        enabled: true,
      },
    ],
  },
  {
    id: 'rembrandt-moody',
    name: 'Moody Rembrandt 45°',
    summary: 'Deep shadow ratio with 45° warm tungsten key and crisp cool hair rim separation.',
    mood: 'darkroom-warm',
    nodes: [
      {
        kind: 'subject',
        label: 'Creator Mark',
        x: 50,
        y: 45,
        rotationDeg: 180,
        kelvin: 5600,
        intensity: 100,
        beamAngleDeg: 45,
        modifier: 'Standing / Stool',
        enabled: true,
      },
      {
        kind: 'camera',
        label: 'Main Cinema Cam',
        x: 50,
        y: 80,
        rotationDeg: 0,
        kelvin: 5600,
        intensity: 100,
        beamAngleDeg: 44,
        lensMm: 35,
        modifier: 'Tripod + ND',
        enabled: true,
      },
      {
        kind: 'key',
        label: '45° Key Light',
        x: 22,
        y: 66,
        rotationDeg: 42,
        kelvin: 3600,
        intensity: 85,
        beamAngleDeg: 45,
        modifier: 'Dome + Eggcrate Grid',
        enabled: true,
      },
      {
        kind: 'rim',
        label: 'Back Hair Rim',
        x: 74,
        y: 20,
        rotationDeg: 215,
        kelvin: 6000,
        intensity: 60,
        beamAngleDeg: 40,
        modifier: 'LED Tube',
        enabled: true,
      },
      {
        kind: 'practical',
        label: 'Wall Accent Lamp',
        x: 28,
        y: 18,
        rotationDeg: 155,
        kelvin: 2400,
        intensity: 40,
        beamAngleDeg: 100,
        modifier: 'Dimmed Practical',
        enabled: true,
      },
    ],
  },
  {
    id: 'overhead-tabletop',
    name: 'Overhead Gear / B-Roll Rig',
    summary: 'Top-down rig for camera dials, ND filters, and desk craft macro inserts.',
    mood: 'high-contrast',
    nodes: [
      {
        kind: 'subject',
        label: 'Gear / Hands Zone',
        x: 50,
        y: 48,
        rotationDeg: 180,
        kelvin: 5600,
        intensity: 100,
        beamAngleDeg: 40,
        modifier: 'Matte Desk Surface',
        enabled: true,
      },
      {
        kind: 'camera',
        label: 'C-Stand Overhead Cam',
        x: 50,
        y: 68,
        rotationDeg: 0,
        kelvin: 5600,
        intensity: 100,
        beamAngleDeg: 38,
        lensMm: 50,
        modifier: 'Top-Down Arm 90°',
        enabled: true,
      },
      {
        kind: 'key',
        label: 'Soft Overhead Side',
        x: 26,
        y: 46,
        rotationDeg: 90,
        kelvin: 4800,
        intensity: 80,
        beamAngleDeg: 65,
        modifier: 'Diffused Strip Box',
        enabled: true,
      },
      {
        kind: 'rim',
        label: 'Warm Edge Kicker',
        x: 78,
        y: 34,
        rotationDeg: 245,
        kelvin: 3000,
        intensity: 65,
        beamAngleDeg: 50,
        modifier: 'Mini Tube',
        enabled: true,
      },
    ],
  },
  {
    id: 'clean-gym-daylight',
    name: 'Window Key + Negative Fill',
    summary: 'Fast single-source natural daylight from window side with deep contrast opposite side.',
    mood: 'clean-daylight',
    nodes: [
      {
        kind: 'subject',
        label: 'Subject Mark',
        x: 52,
        y: 44,
        rotationDeg: 180,
        kelvin: 5600,
        intensity: 100,
        beamAngleDeg: 45,
        modifier: 'Active Movement Area',
        enabled: true,
      },
      {
        kind: 'camera',
        label: 'Handheld / Tripod',
        x: 50,
        y: 78,
        rotationDeg: 0,
        kelvin: 5600,
        intensity: 100,
        beamAngleDeg: 64,
        lensMm: 24,
        modifier: '24fps 1/50 + VND',
        enabled: true,
      },
      {
        kind: 'key',
        label: 'Side Window / Soft Daylight',
        x: 16,
        y: 44,
        rotationDeg: 90,
        kelvin: 5800,
        intensity: 90,
        beamAngleDeg: 85,
        modifier: 'Natural Window Light',
        enabled: true,
      },
      {
        kind: 'fill',
        label: 'Black V-Flat / Wall',
        x: 80,
        y: 48,
        rotationDeg: 270,
        kelvin: 5600,
        intensity: 10,
        beamAngleDeg: 60,
        modifier: 'Shadow Side',
        enabled: true,
      },
    ],
  },
];

/**
 * Maps a light Kelvin color temperature (2200K..7500K) to a clean hex color
 * for darkroom floorplan cones and 9:16 lighting simulation overlays.
 */
export function kelvinToColorHex(kelvin: number): string {
  const k = Math.max(2200, Math.min(7500, kelvin));
  if (k <= 3200) {
    return '#38bdf8'; // Warm tungsten / practical amber
  }
  if (k <= 4200) {
    return '#7dd3fc'; // Warm-neutral halogen
  }
  if (k <= 5400) {
    return '#E2EBEE'; // Neutral crisp daylight key
  }
  return '#2BB3C0'; // Cool cinema teal / crisp 6000K+ rim
}

/**
 * Parses segment strings like "0:00 – 0:04", "0:16 - 0:26", "4s-8s" into numeric seconds.
 */
export function parseTimeSegmentRange(
  segment: string,
  fallbackStart: number,
  fallbackEnd: number
): { startSec: number; endSec: number } {
  const matches = Array.from(segment.matchAll(/(?:(\d+):)?(\d+(?:\.\d+)?)/g));
  if (matches.length >= 2) {
    const toSec = (m: RegExpMatchArray) => {
      const mins = m[1] ? Number(m[1]) : 0;
      const secs = Number(m[2]);
      return Number.isFinite(mins) && Number.isFinite(secs) ? Math.round((mins * 60 + secs) * 10) / 10 : 0;
    };
    const startSec = toSec(matches[0]);
    const endSec = Math.max(startSec + 0.5, toSec(matches[1]));
    return { startSec, endSec };
  }
  return {
    startSec: Math.round(fallbackStart * 10) / 10,
    endSec: Math.max(Math.round(fallbackStart * 10) / 10 + 1, Math.round(fallbackEnd * 10) / 10),
  };
}

export function formatSecondsCompact(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const rounded = Math.round(safe * 10) / 10;
  const mins = Math.floor(rounded / 60);
  const rem = rounded - mins * 60;
  const whole = Math.floor(rem);
  const tenths = Math.round((rem - whole) * 10);
  const padSec = whole < 10 ? `0${whole}` : `${whole}`;
  return tenths > 0 ? `${mins}:${padSec}.${tenths}` : `${mins}:${padSec}`;
}

export function inferShotSizeFromCue(visualCue: string, section: string, beatIndex: number): ShotSizeCode {
  const text = `${section} ${visualCue}`.toLowerCase();
  if (/\b(top[- ]?down|overhead|flat[- ]?lay)\b/.test(text)) return 'TOP_DOWN';
  if (/\b(pov|first[- ]?person)\b/.test(text)) return 'POV';
  if (/\b(over[- ]?the[- ]?shoulder|ots)\b/.test(text)) return 'OTS';
  if (/\b(macro|dial|eye|detail|ecu|extreme close)\b/.test(text)) return 'ECU';
  if (/\b(close[- ]?up|punch[- ]?in|tight face|hands)\b/.test(text)) return 'CU';
  if (/\b(wide|establishing|full body|gym floor|street)\b/.test(text)) return 'WS';
  if (/\b(medium|desk|b-roll|waist)\b/.test(text)) return 'MS';
  if (beatIndex === 1) return 'CU';
  return 'MCU';
}

export interface StoryboardGearDefaults {
  hasDedicatedCamera: boolean;
  isPhoneOrStatic: boolean;
  defaultLensLabel?: string;
  defaultLensMm?: number;
  defaultCameraMove: CameraMovementKind;
  defaultCameraLabel: string;
  defaultSetupNote: string;
}

const PHONE_GEAR_RE = /\b(iphone|android|phone|smartphone|pixel|galaxy|mobile|webcam|ipad|tablet)\b/i;
const DEDICATED_CAMERA_RE =
  /\b(sony|fx\d|a7|a6\d{3}|zv-?e|canon|r\d|eos|nikon|z\d|fuji|x-t|lumix|gh\d|s5|blackmagic|bmpcc|red\b|arri|cinema|mirrorless|dslr|prime\s*lens|cinema\s*lens)\b/i;

export function resolveStoryboardGearDefaults(
  gearFormat?: Partial<CreatorGearFormat> | null
): StoryboardGearDefaults {
  const cameraBody = (gearFormat?.cameraBody || '').trim();
  const primaryLens = (gearFormat?.primaryLens || '').trim();
  const secondaryLens = (gearFormat?.secondaryLens || '').trim();
  const lightingStyle = (gearFormat?.lightingStyle || '').trim();
  const combined = `${cameraBody} ${primaryLens} ${secondaryLens}`.trim();

  const mmMatch = combined.match(/\b(\d{2,3})\s*mm\b/i);
  const parsedMm = mmMatch ? Number(mmMatch[1]) : undefined;
  const mentionsPhone = PHONE_GEAR_RE.test(combined);
  const mentionsDedicatedCam = DEDICATED_CAMERA_RE.test(combined);
  const hasDedicatedCamera = Boolean(
    mentionsDedicatedCam || (parsedMm && !mentionsPhone)
  );
  const isPhoneOrStatic = !hasDedicatedCamera;

  let defaultLensLabel: string | undefined;
  if (hasDedicatedCamera) {
    if (parsedMm) {
      defaultLensLabel = `${parsedMm}mm`;
    } else if (primaryLens) {
      defaultLensLabel = primaryLens.slice(0, 20);
    }
  } else if (mentionsPhone) {
    defaultLensLabel = '1x Phone';
  }

  return {
    hasDedicatedCamera,
    isPhoneOrStatic,
    defaultLensLabel,
    defaultLensMm: hasDedicatedCamera ? parsedMm : undefined,
    defaultCameraMove: 'Static',
    defaultCameraLabel: cameraBody || (mentionsPhone ? 'Phone Camera (Tripod)' : 'Main Camera'),
    defaultSetupNote:
      lightingStyle ||
      (isPhoneOrStatic
        ? 'Natural window or overhead room light · Locked tripod framing'
        : 'Balanced directional key light · Clean subject separation'),
  };
}

export function inferCameraMoveFromCue(
  visualCue: string,
  gearFormat?: Partial<CreatorGearFormat> | null
): CameraMovementKind {
  const text = visualCue.toLowerCase();
  const restrictRigMoves = Boolean(gearFormat && resolveStoryboardGearDefaults(gearFormat).isPhoneOrStatic);
  if (/\b(punch[- ]?in|push[- ]?in|zoom|dolly in)\b/.test(text)) return 'Push-In';
  if (/\b(whip|snap pan|fast cut)\b/.test(text)) return 'Whip-Pan';
  if (/\b(handheld|walk|follow)\b/.test(text)) return 'Handheld';
  if (/\b(slide|slider|pan|track)\b/.test(text)) return restrictRigMoves ? 'Handheld' : 'Slide';
  if (/\b(orbit|arc|circle)\b/.test(text)) return restrictRigMoves ? 'Handheld' : 'Orbit';
  return 'Static';
}

export function inferSplitScreenFromCue(
  visualCue: string,
  bRollNeeded: string,
  beatIndex: number
): {
  mode: SplitScreenMode;
  leftLabel: string;
  rightLabel: string;
} {
  const combined = `${visualCue} ${beatIndex === 0 ? bRollNeeded : ''}`.toLowerCase();
  if (/\b(split[- ]?screen|vs\.?|before\s*\/\s*after|top\s*\(.*\)\s*\/\s*bottom)\b/.test(combined)) {
    if (/\b(raw|log|flat|ungraded|60fps)\b/.test(combined)) {
      return {
        mode: 'raw-vs-graded',
        leftLabel: /\b60fps\b/.test(combined) ? '60FPS RAW' : 'FLAT / RAW',
        rightLabel: /\b24fps\b/.test(combined) ? '24FPS FILM' : 'GRADED',
      };
    }
    if (/\b(top|bottom)\b/.test(combined)) {
      return {
        mode: 'top-bottom',
        leftLabel: 'MISTAKE',
        rightLabel: 'FIX',
      };
    }
    return {
      mode: 'before-after',
      leftLabel: 'BEFORE',
      rightLabel: 'AFTER',
    };
  }
  return { mode: 'none', leftLabel: 'RAW', rightLabel: 'GRADED' };
}

export function inferLightingPresetFromSetup(framingAndLighting: string): LightingPresetDefinition {
  const text = framingAndLighting.toLowerCase();
  if (/\b(overhead|top[- ]?down|tabletop|desk macro)\b/.test(text)) {
    return LIGHTING_PRESETS[2];
  }
  if (/\b(window|daylight|outdoor|sun|gym window)\b/.test(text)) {
    return LIGHTING_PRESETS[3];
  }
  if (/\b(rembrandt|45|silhouette|dramatic)\b/.test(text)) {
    return LIGHTING_PRESETS[1];
  }
  return LIGHTING_PRESETS[0];
}

export function buildLightingNodesFromScriptSetup(
  framingAndLighting: string,
  boardIdSeed: string
): { presetName: string; mood: LightingMoodTheme; nodes: LightingFixtureNode[] } {
  const preset = inferLightingPresetFromSetup(framingAndLighting);
  const text = framingAndLighting.toLowerCase();

  const nodes: LightingFixtureNode[] = preset.nodes.map((n, idx) => {
    const node: LightingFixtureNode = {
      ...n,
      id: `${boardIdSeed}-node-${idx}`,
    };
    if (node.kind === 'key') {
      if (/\bright\b/.test(text) && /\bkey\b/.test(text) && !/\bkey.*left\b/.test(text)) {
        node.x = 76;
        node.rotationDeg = 312;
      } else if (/\bleft\b/.test(text)) {
        node.x = 24;
        node.rotationDeg = 48;
      }
      if (/\bwarm\b/.test(text) && !/\bcool key\b/.test(text)) {
        node.kelvin = 3400;
      }
    }
    if (node.kind === 'practical') {
      if (/\bback[- ]?right\b/.test(text) && !/\bback[- ]?left\b/.test(text)) {
        node.x = 78;
        node.rotationDeg = 215;
      }
    }
    if (node.kind === 'camera') {
      if (/\b35mm\b/.test(text)) node.lensMm = 35;
      if (/\b50mm\b/.test(text)) node.lensMm = 50;
      if (/\b24mm\b/.test(text)) node.lensMm = 24;
    }
    return node;
  });

  return {
    presetName: preset.name,
    mood: preset.mood,
    nodes,
  };
}

export function createStoryboardFromScript(
  script: ScriptBlueprint,
  nowIso = new Date().toISOString(),
  gearFormat?: Partial<CreatorGearFormat> | null
): ProductionBoard {
  const boardId = `board-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const targetTotalSec = Math.max(12, parseTargetSeconds(script.targetLength || '~40s'));
  const beats = script.timeline.length > 0 ? script.timeline.slice(0, 12) : [];
  const gearDefaults = resolveStoryboardGearDefaults(gearFormat);
  const lightingSetup = buildLightingNodesFromScriptSetup(
    script.studioSetup?.framingAndLighting || gearFormat?.lightingStyle || '',
    boardId
  );

  const resolvedNodes: LightingFixtureNode[] = lightingSetup.nodes.map((node) => {
    if (node.kind !== 'camera') return node;
    const nextNode: LightingFixtureNode = {
      ...node,
      label: gearDefaults.defaultCameraLabel,
    };
    if (gearFormat) {
      if (gearDefaults.defaultLensMm) {
        nextNode.lensMm = gearDefaults.defaultLensMm;
      } else {
        delete nextNode.lensMm;
      }
    }
    return nextNode;
  });

  const perBeatDefault = beats.length > 0 ? targetTotalSec / beats.length : 6;
  let runningCursor = 0;

  const frames: StoryboardFrame[] = beats.map((beat, idx) => {
    const range = parseTimeSegmentRange(
      beat.timeSegment,
      runningCursor,
      runningCursor + perBeatDefault
    );
    runningCursor = range.endSec;

    const split = inferSplitScreenFromCue(
      beat.visualCue || '',
      script.studioSetup?.bRollNeeded || '',
      idx
    );

    return {
      id: `${boardId}-frame-${idx}`,
      beatIndex: idx,
      timeSegment: beat.timeSegment || `${formatSecondsCompact(range.startSec)} – ${formatSecondsCompact(range.endSec)}`,
      startSec: range.startSec,
      endSec: range.endSec,
      section: beat.section || `Beat ${idx + 1}`,
      shotType: inferShotSizeFromCue(beat.visualCue || '', beat.section || '', idx),
      cameraMove: inferCameraMoveFromCue(beat.visualCue || '', gearFormat),
      splitScreenMode: split.mode,
      splitLeftLabel: split.leftLabel,
      splitRightLabel: split.rightLabel,
      visualCue: beat.visualCue || 'Talking head framing',
      onScreenText: beat.onScreenText || '',
      spokenScript: beat.spokenScript || '',
      lightingNote:
        idx === 0
          ? script.studioSetup?.framingAndLighting || gearDefaults.defaultSetupNote
          : `${lightingSetup.presetName} · Match exposure`,
      bRollNote: idx === 0 ? script.studioSetup?.bRollNeeded || '' : beat.visualCue || '',
      framingMood: lightingSetup.mood,
    };
  });

  const computedTotal = Math.max(
    targetTotalSec,
    frames.reduce((maxSec, f) => Math.max(maxSec, f.endSec), 0)
  );

  const timelineCues: TimelineCuePoint[] = frames.map((frame, idx) => ({
    id: `${boardId}-cue-${idx}`,
    startSec: frame.startSec,
    endSec: frame.endSec,
    title: frame.section || `Beat ${idx + 1}`,
    actionNote: frame.visualCue,
    onScreenText: frame.onScreenText,
    cueType: idx === 0 ? 'shot' : /\bb-?roll\b/i.test(frame.visualCue) ? 'broll' : 'shot',
    color: idx === 0 ? '#38bdf8' : '#2BB3C0',
    frameId: frame.id,
  }));

  const cameraNodeLensMm = resolvedNodes.find((n) => n.kind === 'camera')?.lensMm;
  const setupCardLensLabel = gearDefaults.defaultLensLabel
    ? gearDefaults.defaultLensLabel
    : cameraNodeLensMm
      ? `${cameraNodeLensMm}mm`
      : undefined;

  const canvasItems: CanvasBoardItem[] = [
    {
      id: `${boardId}-memo-broll`,
      kind: 'cue-card',
      x: 36,
      y: 64,
      width: 268,
      height: 218,
      title: 'B-Roll & Hook Shot List',
      body: script.studioSetup?.bRollNeeded || frames[0]?.visualCue || 'Capture opening visual proof first.',
      accentColor: '#38bdf8',
      linkedSecond: frames[0]?.startSec ?? 0,
      zIndex: 1,
      lane: 'hook',
      shotSize: frames[0]?.shotType || 'CU',
      cameraMove: frames[0]?.cameraMove || gearDefaults.defaultCameraMove,
      lightingMood: 'Balanced Contrast',
    },
    {
      id: `${boardId}-memo-setup`,
      kind: 'memo',
      x: 400,
      y: 64,
      width: 268,
      height: 218,
      title: '3-Min Solo Set Direction',
      body: script.studioSetup?.framingAndLighting || gearDefaults.defaultSetupNote,
      accentColor: '#2BB3C0',
      linkedSecond: 0,
      zIndex: 2,
      lane: 'setup',
      shotSize: frames[0]?.shotType || 'MCU',
      ...(setupCardLensLabel ? { lensMm: setupCardLensLabel } : {}),
      lightingMood: 'Balanced Contrast',
    },
    {
      id: `${boardId}-memo-goal`,
      kind: 'memo',
      x: 764,
      y: 64,
      width: 268,
      height: 218,
      title: 'Retention & Story Goal',
      body: script.goal || 'Hook in 3s with clear contrast, then land crisp payoff.',
      accentColor: '#34D399',
      linkedSecond: frames[frames.length - 1]?.startSec ?? 0,
      zIndex: 3,
      lane: 'payoff',
      shotSize: frames[frames.length - 1]?.shotType || 'CU',
    },
  ];

  const starterConnectors: CanvasStroke[] = [
    {
      id: `${boardId}-conn-1`,
      tool: 'arrow',
      color: '#2BB3C0',
      strokeWidth: 2,
      points: [
        { x: 304, y: 173 },
        { x: 400, y: 173 },
      ],
      fromItemId: `${boardId}-memo-broll`,
      toItemId: `${boardId}-memo-setup`,
      fromPort: 'right',
      toPort: 'left',
      arrowLabel: 'Match Cut',
      lineStyle: 'curved',
    },
    {
      id: `${boardId}-conn-2`,
      tool: 'arrow',
      color: '#34D399',
      strokeWidth: 2,
      points: [
        { x: 668, y: 173 },
        { x: 764, y: 173 },
      ],
      fromItemId: `${boardId}-memo-setup`,
      toItemId: `${boardId}-memo-goal`,
      fromPort: 'right',
      toPort: 'left',
      arrowLabel: 'Payoff',
      lineStyle: 'dashed',
    },
  ];

  return {
    id: boardId,
    title: script.title || 'Untitled Storyboard',
    subtitle: script.subtitle || '6-Beat Cinematic Production Board',
    linkedScriptId: script.id,
    totalDurationSeconds: Math.round(computedTotal),
    aspectRatio: '9:16',
    lightingPresetName: lightingSetup.presetName,
    frames,
    lightingNodes: resolvedNodes,
    canvasItems,
    drawings: starterConnectors,
    timelineCues,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

const SHOT_TAG_PREFIX_REGEX = /^\[(ECU|CU|MCU|MS|WS|OTS|TOP|POV)\]\s*/i;

function stripShotTagPrefix(raw: string): string {
  return String(raw || '').replace(SHOT_TAG_PREFIX_REGEX, '').trim();
}

function buildShotTaggedVisualCue(
  shotType: ShotSizeCode,
  rawVisualCue: string,
  section: string,
  idx: number
): string {
  const cleanedCue = stripShotTagPrefix(rawVisualCue);
  const baseText = cleanedCue || rawVisualCue.trim();
  if (!baseText) return `[${shotType}]`;
  const inferred = inferShotSizeFromCue(baseText, section, idx);
  if (inferred === shotType && !SHOT_TAG_PREFIX_REGEX.test(rawVisualCue.trim())) {
    return baseText;
  }
  return `[${shotType}] ${baseText}`;
}

/**
 * Pure bidirectional sync: propagates edits made inside a script-linked Storyboard
 * (`Shots` frames + `Canvas` setup/hook/goal cards) back onto the linked `ScriptBlueprint`.
 * Strictly idempotent: returns `changed: false` when nothing differs so callers never loop.
 */
export function syncStoryboardChangesToScript(
  board: ProductionBoard,
  script: ScriptBlueprint,
  nowIso: string = new Date().toISOString()
): { script: ScriptBlueprint; changed: boolean } {
  if (!board.linkedScriptId || board.linkedScriptId !== script.id) {
    return { script, changed: false };
  }

  let changed = false;
  const nextTitle = (board.title || '').trim() || script.title;
  if (nextTitle !== script.title) {
    changed = true;
  }

  const existingBeats = Array.isArray(script.timeline) ? script.timeline : [];
  const nextTimeline = (board.frames || []).map((frame, idx) => {
    const prev = existingBeats[idx];
    const formattedRange = `${formatSecondsCompact(frame.startSec)} – ${formatSecondsCompact(frame.endSec)}`;
    const nextTimeSegment =
      prev &&
      prev.timeSegment &&
      parseTimeSegmentRange(prev.timeSegment, frame.startSec, frame.endSec).startSec === frame.startSec &&
      parseTimeSegmentRange(prev.timeSegment, frame.startSec, frame.endSec).endSec === frame.endSec
        ? prev.timeSegment
        : frame.timeSegment &&
            parseTimeSegmentRange(frame.timeSegment, frame.startSec, frame.endSec).startSec === frame.startSec &&
            parseTimeSegmentRange(frame.timeSegment, frame.startSec, frame.endSec).endSec === frame.endSec
          ? frame.timeSegment
          : formattedRange;

    const nextSection = frame.section || prev?.section || `Beat ${idx + 1}`;
    const nextVisualCue = buildShotTaggedVisualCue(
      frame.shotType,
      frame.visualCue || '',
      nextSection,
      idx
    );
    const nextOnScreenText = frame.onScreenText ?? '';
    const nextSpokenScript = frame.spokenScript ?? '';

    if (
      !prev ||
      prev.timeSegment !== nextTimeSegment ||
      prev.section !== nextSection ||
      prev.visualCue !== nextVisualCue ||
      prev.onScreenText !== nextOnScreenText ||
      prev.spokenScript !== nextSpokenScript
    ) {
      changed = true;
    }

    return {
      ...(prev || {}),
      id: prev?.id || `beat-${script.id}-${idx + 1}`,
      timeSegment: nextTimeSegment,
      section: nextSection,
      visualCue: nextVisualCue,
      onScreenText: nextOnScreenText,
      spokenScript: nextSpokenScript,
    };
  });

  if (nextTimeline.length !== existingBeats.length) {
    changed = true;
  }

  const setupCard = (board.canvasItems || []).find(
    (item) => item.id.endsWith('-memo-setup') || item.lane === 'setup'
  );
  const brollCard = (board.canvasItems || []).find(
    (item) => item.id.endsWith('-memo-broll') || item.lane === 'hook'
  );
  const goalCard = (board.canvasItems || []).find(
    (item) => item.id.endsWith('-memo-goal') || item.lane === 'payoff'
  );

  const firstFrame = board.frames?.[0];
  const candidateFraming =
    (firstFrame?.lightingNote &&
      firstFrame.lightingNote.trim() &&
      firstFrame.lightingNote.trim() !== board.lightingPresetName
      ? firstFrame.lightingNote.trim()
      : '') ||
    (setupCard?.body &&
      setupCard.body.trim() &&
      setupCard.body.trim() !== 'Key side-left, warm practical back-left.'
      ? setupCard.body.trim()
      : '');

  const currentFraming = script.studioSetup?.framingAndLighting || '';
  const nextFraming = candidateFraming || currentFraming;
  if (nextFraming !== currentFraming) {
    changed = true;
  }

  const candidateBRoll =
    (firstFrame?.bRollNote && firstFrame.bRollNote.trim() ? firstFrame.bRollNote.trim() : '') ||
    (brollCard?.body &&
      brollCard.body.trim() &&
      brollCard.body.trim() !== 'Capture split-screen proof first.'
      ? brollCard.body.trim()
      : '');
  const currentBRoll = script.studioSetup?.bRollNeeded || '';
  const nextBRoll = candidateBRoll || currentBRoll;
  if (nextBRoll !== currentBRoll) {
    changed = true;
  }

  const candidateGoal =
    goalCard?.body &&
    goalCard.body.trim() &&
    goalCard.body.trim() !== 'Hook in 3s with clear contrast, then land crisp payoff.'
      ? goalCard.body.trim()
      : '';
  const nextGoal = candidateGoal || script.goal || '';
  if (nextGoal !== (script.goal || '')) {
    changed = true;
  }

  if (!changed) {
    return { script, changed: false };
  }

  return {
    changed: true,
    script: {
      ...script,
      title: nextTitle,
      goal: nextGoal,
      studioSetup: {
        ...(script.studioSetup || { framingAndLighting: '', bRollNeeded: '' }),
        framingAndLighting: nextFraming,
        bRollNeeded: nextBRoll,
      },
      timeline: nextTimeline,
      updatedAt: nowIso,
    },
  };
}

/**
 * Pure bidirectional sync: propagates edits made in Script Studio back into an existing
 * linked ProductionBoard while preserving canvas positions, connectors, and lighting nodes.
 * Strictly idempotent: returns `changed: false` when nothing differs.
 */
export function syncScriptChangesToStoryboard(
  script: ScriptBlueprint,
  board: ProductionBoard,
  nowIso: string = new Date().toISOString()
): { board: ProductionBoard; changed: boolean } {
  if (!board.linkedScriptId || board.linkedScriptId !== script.id) {
    return { board, changed: false };
  }

  let changed = false;
  const nextTitle = (script.title || '').trim() || board.title;
  if (nextTitle !== board.title) {
    changed = true;
  }

  const beats = Array.isArray(script.timeline) ? script.timeline : [];
  const existingFrames = Array.isArray(board.frames) ? board.frames : [];
  const targetTotalSec = Math.max(20, script.targetDurationSeconds || board.totalDurationSeconds || 40);
  const perBeatDefault = Math.max(4, Math.round(targetTotalSec / Math.max(1, beats.length)));
  let runningCursor = 0;

  const nextFrames: StoryboardFrame[] = beats.map((beat, idx) => {
    const prev = existingFrames[idx];
    const range = parseTimeSegmentRange(
      beat.timeSegment,
      prev ? prev.startSec : runningCursor,
      prev ? prev.endSec : runningCursor + perBeatDefault
    );
    runningCursor = range.endSec;

    const rawCue = beat.visualCue || '';
    const tagMatch = rawCue.trim().match(SHOT_TAG_PREFIX_REGEX);
    const nextShotType: ShotSizeCode = tagMatch
      ? (tagMatch[1].toUpperCase() as ShotSizeCode)
      : prev
        ? prev.visualCue === rawCue
          ? prev.shotType
          : inferShotSizeFromCue(rawCue, beat.section || '', idx)
        : inferShotSizeFromCue(rawCue, beat.section || '', idx);

    const nextVisualCue = rawCue || prev?.visualCue || 'Talking head framing';
    const nextCameraMove =
      prev && prev.visualCue === nextVisualCue
        ? prev.cameraMove
        : inferCameraMoveFromCue(nextVisualCue);
    const nextTimeSegment =
      beat.timeSegment ||
      `${formatSecondsCompact(range.startSec)} – ${formatSecondsCompact(range.endSec)}`;
    const nextSection = beat.section || `Beat ${idx + 1}`;
    const nextOnScreenText = beat.onScreenText || '';
    const nextSpokenScript = beat.spokenScript || '';
    const nextLightingNote =
      idx === 0 && script.studioSetup?.framingAndLighting?.trim()
        ? script.studioSetup.framingAndLighting.trim()
        : prev?.lightingNote || `${board.lightingPresetName} · Match exposure`;
    const nextBRollNote =
      idx === 0 && script.studioSetup?.bRollNeeded !== undefined
        ? script.studioSetup.bRollNeeded
        : prev?.bRollNote || '';

    if (
      !prev ||
      prev.timeSegment !== nextTimeSegment ||
      prev.startSec !== range.startSec ||
      prev.endSec !== range.endSec ||
      prev.section !== nextSection ||
      prev.shotType !== nextShotType ||
      prev.cameraMove !== nextCameraMove ||
      prev.visualCue !== nextVisualCue ||
      prev.onScreenText !== nextOnScreenText ||
      prev.spokenScript !== nextSpokenScript ||
      prev.lightingNote !== nextLightingNote ||
      prev.bRollNote !== nextBRollNote
    ) {
      changed = true;
    }

    return {
      id: prev?.id || `${board.id}-frame-${idx}`,
      beatIndex: idx,
      timeSegment: nextTimeSegment,
      startSec: range.startSec,
      endSec: range.endSec,
      section: nextSection,
      shotType: nextShotType,
      cameraMove: nextCameraMove,
      splitScreenMode: prev?.splitScreenMode || 'none',
      splitLeftLabel: prev?.splitLeftLabel || 'BEFORE',
      splitRightLabel: prev?.splitRightLabel || 'AFTER',
      visualCue: nextVisualCue,
      onScreenText: nextOnScreenText,
      spokenScript: nextSpokenScript,
      lightingNote: nextLightingNote,
      bRollNote: nextBRollNote,
      framingMood: prev?.framingMood || 'Balanced Contrast',
    };
  });

  if (nextFrames.length !== existingFrames.length) {
    changed = true;
  }

  const nextCanvasItems = (board.canvasItems || []).map((item) => {
    if (
      (item.id.endsWith('-memo-setup') || item.lane === 'setup') &&
      script.studioSetup?.framingAndLighting?.trim() &&
      item.body !== script.studioSetup.framingAndLighting.trim()
    ) {
      changed = true;
      return { ...item, body: script.studioSetup.framingAndLighting.trim() };
    }
    if (
      (item.id.endsWith('-memo-broll') || item.lane === 'hook') &&
      script.studioSetup?.bRollNeeded?.trim() &&
      item.body !== script.studioSetup.bRollNeeded.trim()
    ) {
      changed = true;
      return { ...item, body: script.studioSetup.bRollNeeded.trim() };
    }
    if (
      (item.id.endsWith('-memo-goal') || item.lane === 'payoff') &&
      script.goal?.trim() &&
      item.body !== script.goal.trim()
    ) {
      changed = true;
      return { ...item, body: script.goal.trim() };
    }
    return item;
  });

  if (!changed) {
    return { board, changed: false };
  }

  const nextTimelineCues: TimelineCuePoint[] = nextFrames.map((frame, idx) => ({
    id: board.timelineCues?.[idx]?.id || `${board.id}-cue-${idx}`,
    startSec: frame.startSec,
    endSec: frame.endSec,
    title: frame.section || `Beat ${idx + 1}`,
    actionNote: frame.visualCue,
    onScreenText: frame.onScreenText,
    cueType: idx === 0 ? 'shot' : /\bb-?roll\b/i.test(frame.visualCue) ? 'broll' : 'shot',
    color: idx === 0 ? '#38bdf8' : '#2BB3C0',
    frameId: frame.id,
  }));

  const computedTotal = Math.max(
    targetTotalSec,
    nextFrames.reduce((maxSec, f) => Math.max(maxSec, f.endSec), 0)
  );

  return {
    changed: true,
    board: {
      ...board,
      title: nextTitle,
      totalDurationSeconds: Math.round(computedTotal),
      frames: nextFrames,
      canvasItems: nextCanvasItems,
      timelineCues: nextTimelineCues,
      updatedAt: nowIso,
    },
  };
}

export function createBlankProductionBoard(
  title = 'New Storyboard Project',
  nowIso = new Date().toISOString(),
  gearFormat?: Partial<CreatorGearFormat> | null
): ProductionBoard {
  const boardId = `board-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const preset = LIGHTING_PRESETS[0];
  const gearDefaults = resolveStoryboardGearDefaults(gearFormat);
  const defaultSections = [
    'Visual Hook',
    'Retention Hook',
    'Step 1',
    'Step 2',
    'Step 3 / Twist',
    'Final CTA',
  ];
  const segmentStarts = [0, 3, 6, 16, 26, 35];
  const segmentEnds = [3, 6, 16, 26, 35, 40];

  const frames: StoryboardFrame[] = defaultSections.map((section, idx) => ({
    id: `${boardId}-frame-${idx}`,
    beatIndex: idx,
    timeSegment: `${formatSecondsCompact(segmentStarts[idx])} – ${formatSecondsCompact(segmentEnds[idx])}`,
    startSec: segmentStarts[idx],
    endSec: segmentEnds[idx],
    section,
    shotType: idx === 0 ? 'CU' : idx === 3 ? 'ECU' : 'MCU',
    cameraMove: gearDefaults.isPhoneOrStatic ? 'Static' : idx === 1 ? 'Push-In' : 'Static',
    splitScreenMode: idx === 0 ? 'before-after' : 'none',
    splitLeftLabel: 'BEFORE',
    splitRightLabel: 'AFTER',
    visualCue: idx === 0 ? 'Opening visual proof interrupting the scroll' : `${section} framing`,
    onScreenText: idx === 0 ? 'THE 3-SECOND HOOK' : '',
    spokenScript: '',
    lightingNote: gearDefaults.defaultSetupNote,
    bRollNote: '',
    framingMood: preset.mood,
  }));

  return {
    id: boardId,
    title,
    subtitle: '9:16 Short-Form Visual Plan',
    totalDurationSeconds: 40,
    aspectRatio: '9:16',
    lightingPresetName: preset.name,
    frames,
    lightingNodes: preset.nodes.map((n, idx) => {
      const node: LightingFixtureNode = {
        ...n,
        id: `${boardId}-node-${idx}`,
      };
      if (node.kind === 'camera') {
        node.label = gearDefaults.defaultCameraLabel;
        if (gearDefaults.defaultLensMm) {
          node.lensMm = gearDefaults.defaultLensMm;
        } else {
          delete node.lensMm;
        }
      }
      return node;
    }),
    canvasItems: [
      {
        id: `${boardId}-memo-1`,
        kind: 'memo',
        x: 36,
        y: 64,
        width: 268,
        height: 214,
        title: '01. Visual Hook Idea',
        body: 'Drag cards anywhere on the frame, link arrows from ports, or open Shots in the top bar for your 9:16 sequence.',
        accentColor: '#38bdf8',
        linkedSecond: 0,
        zIndex: 1,
        lane: 'hook',
        shotSize: 'CU',
        ...(gearDefaults.defaultLensLabel ? { lensMm: gearDefaults.defaultLensLabel } : {}),
      },
      {
        id: `${boardId}-cue-2`,
        kind: 'cue-card',
        x: 400,
        y: 64,
        width: 268,
        height: 214,
        title: 'Camera & Lighting Setup',
        body: gearDefaults.defaultSetupNote,
        accentColor: '#2BB3C0',
        linkedSecond: 4,
        zIndex: 2,
        lane: 'setup',
        shotSize: 'MCU',
        ...(gearDefaults.defaultLensLabel ? { lensMm: gearDefaults.defaultLensLabel } : {}),
        cameraMove: gearDefaults.defaultCameraMove,
      },
    ],
    drawings: [
      {
        id: `${boardId}-conn-1`,
        tool: 'arrow',
        color: '#2BB3C0',
        strokeWidth: 2,
        points: [
          { x: 304, y: 171 },
          { x: 400, y: 171 },
        ],
        fromItemId: `${boardId}-memo-1`,
        toItemId: `${boardId}-cue-2`,
        fromPort: 'right',
        toPort: 'left',
        arrowLabel: 'Cut to',
        lineStyle: 'curved',
      },
    ],
    timelineCues: frames.map((f, idx) => ({
      id: `${boardId}-cue-${idx}`,
      startSec: f.startSec,
      endSec: f.endSec,
      title: f.section,
      actionNote: f.visualCue,
      onScreenText: f.onScreenText,
      cueType: 'shot',
      color: idx === 0 ? '#38bdf8' : '#2BB3C0',
      frameId: f.id,
    })),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export interface SoloSetupChecklistItem {
  id: string;
  stepNumber: number;
  label: string;
  spec: string;
  estimatedSeconds: number;
}

function describeRoomSide(x: number, y: number): string {
  const lr = x < 42 ? 'left' : x > 58 ? 'right' : 'center';
  const fb = y < 38 ? 'background' : y > 62 ? 'camera-side' : 'mid-room';
  return `${fb} ${lr}`.trim();
}

export function generateThreeMinuteSetupChecklist(
  nodes: LightingFixtureNode[]
): SoloSetupChecklistItem[] {
  const activeNodes = nodes.filter((n) => n.enabled !== false);
  const orderedKinds: LightingFixtureNode['kind'][] = [
    'camera',
    'key',
    'practical',
    'rim',
    'fill',
    'backdrop',
    'prop',
  ];

  const items: SoloSetupChecklistItem[] = [];
  let step = 1;
  for (const kind of orderedKinds) {
    for (const node of activeNodes.filter((n) => n.kind === kind)) {
      const posDesc = describeRoomSide(node.x, node.y);
      if (node.kind === 'camera') {
        items.push({
          id: `chk-${node.id}`,
          stepNumber: step++,
          label: `Lock ${node.label} at ${posDesc}`,
          spec: `${node.lensMm ? `${node.lensMm}mm lens · ` : ''}${Math.round(node.rotationDeg)}° aim · ${node.modifier || 'Tripod'}`,
          estimatedSeconds: 45,
        });
      } else {
        items.push({
          id: `chk-${node.id}`,
          stepNumber: step++,
          label: `Place ${node.label} (${posDesc})`,
          spec: `${node.kelvin}K · ${node.intensity}% power · ${node.beamAngleDeg}° spread · ${node.modifier || 'Open'}`,
          estimatedSeconds: kind === 'key' ? 45 : 25,
        });
      }
    }
  }
  return items;
}

export function findActiveAtSecond(
  board: ProductionBoard,
  second: number
): {
  activeFrame: StoryboardFrame | null;
  activeCues: TimelineCuePoint[];
} {
  const sec = Math.max(0, second);
  const activeFrame =
    board.frames.find((f) => sec >= f.startSec && sec <= f.endSec) ??
    board.frames.find((f) => sec < f.endSec) ??
    board.frames[board.frames.length - 1] ??
    null;

  const activeCues = board.timelineCues
    .filter((c) => sec >= c.startSec && sec <= c.endSec)
    .sort((a, b) => a.startSec - b.startSec);

  return { activeFrame, activeCues };
}

/**
 * Downsamples dense pointer drawing paths so strokes remain silky-smooth
 * while keeping synced Firestore documents lightweight.
 */
export function simplifyStrokePoints(
  points: CanvasPoint[],
  minDistancePx = 5,
  maxPoints = 96
): CanvasPoint[] {
  if (points.length <= 2) return points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
  const filtered: CanvasPoint[] = [{ x: Math.round(points[0].x), y: Math.round(points[0].y) }];
  const minSq = minDistancePx * minDistancePx;

  for (let i = 1; i < points.length - 1; i++) {
    const last = filtered[filtered.length - 1];
    const dx = points[i].x - last.x;
    const dy = points[i].y - last.y;
    if (dx * dx + dy * dy >= minSq) {
      filtered.push({ x: Math.round(points[i].x), y: Math.round(points[i].y) });
    }
  }
  const end = points[points.length - 1];
  filtered.push({ x: Math.round(end.x), y: Math.round(end.y) });

  if (filtered.length <= maxPoints) return filtered;
  const stride = Math.ceil(filtered.length / maxPoints);
  const capped = filtered.filter((_, idx) => idx === 0 || idx === filtered.length - 1 || idx % stride === 0);
  return capped.slice(0, maxPoints);
}

export function estimateBoardPayloadBytes(board: ProductionBoard): number {
  try {
    return new TextEncoder().encode(JSON.stringify(board)).length;
  } catch {
    return JSON.stringify(board).length;
  }
}

/**
 * Sanitizes a ProductionBoard to adhere to all Firestore blueprint caps and keep
 * total document payload safely below Firestore's 1MB ceiling.
 */
export function sanitizeProductionBoardForSync(board: ProductionBoard): ProductionBoard {
  const sanitized: ProductionBoard = {
    id: board.id.slice(0, 120),
    title: (board.title || 'Untitled Storyboard').slice(0, 200),
    subtitle: (board.subtitle || '').slice(0, 240),
    ...(board.linkedScriptId ? { linkedScriptId: board.linkedScriptId.slice(0, 128) } : {}),
    totalDurationSeconds: Math.max(5, Math.min(600, Math.round(board.totalDurationSeconds || 40))),
    aspectRatio: '9:16',
    lightingPresetName: (board.lightingPresetName || 'Darkroom Custom').slice(0, 120),
    frames: (board.frames || []).slice(0, 12).map((f, idx) => ({
      id: (f.id || `frame-${idx}`).slice(0, 120),
      beatIndex: Math.max(0, Math.min(11, Math.round(f.beatIndex ?? idx))),
      timeSegment: (f.timeSegment || '').slice(0, 40),
      startSec: Math.max(0, Math.min(600, Math.round((f.startSec ?? 0) * 10) / 10)),
      endSec: Math.max(0.5, Math.min(600, Math.round((f.endSec ?? 3) * 10) / 10)),
      section: (f.section || `Beat ${idx + 1}`).slice(0, 80),
      shotType: f.shotType || 'MCU',
      cameraMove: f.cameraMove || 'Static',
      splitScreenMode: f.splitScreenMode || 'none',
      splitLeftLabel: (f.splitLeftLabel || 'BEFORE').slice(0, 40),
      splitRightLabel: (f.splitRightLabel || 'AFTER').slice(0, 40),
      visualCue: (f.visualCue || '').slice(0, 800),
      onScreenText: (f.onScreenText || '').slice(0, 140),
      spokenScript: (f.spokenScript || '').slice(0, 1200),
      lightingNote: (f.lightingNote || '').slice(0, 500),
      bRollNote: (f.bRollNote || '').slice(0, 500),
      framingMood: f.framingMood || 'teal-amber',
      ...(typeof f.aiImageDataUrl === 'string' && f.aiImageDataUrl.startsWith('data:image/')
        ? { aiImageDataUrl: f.aiImageDataUrl.slice(0, 180_000) }
        : {}),
    })),
    lightingNodes: (board.lightingNodes || []).slice(0, 24).map((n, idx) => ({
      id: (n.id || `node-${idx}`).slice(0, 120),
      kind: n.kind,
      label: (n.label || 'Fixture').slice(0, 80),
      x: Math.max(4, Math.min(96, Math.round(n.x))),
      y: Math.max(4, Math.min(96, Math.round(n.y))),
      rotationDeg: ((Math.round(n.rotationDeg) % 360) + 360) % 360,
      kelvin: Math.max(2200, Math.min(7500, Math.round(n.kelvin || 5600))),
      intensity: Math.max(0, Math.min(100, Math.round(n.intensity ?? 80))),
      beamAngleDeg: Math.max(15, Math.min(120, Math.round(n.beamAngleDeg || 55))),
      ...(typeof n.lensMm === 'number'
        ? { lensMm: Math.max(12, Math.min(200, Math.round(n.lensMm))) }
        : {}),
      modifier: (n.modifier || '').slice(0, 120),
      enabled: n.enabled !== false,
    })),
    canvasItems: (board.canvasItems || []).slice(0, 60).map((item, idx) => ({
      id: (item.id || `citem-${idx}`).slice(0, 120),
      kind: item.kind || 'memo',
      x: Math.round(item.x || 0),
      y: Math.round(item.y || 0),
      width: Math.max(140, Math.min(640, Math.round(item.width || 240))),
      height: Math.max(100, Math.min(640, Math.round(item.height || 160))),
      title: (item.title || '').slice(0, 160),
      body: (item.body || '').slice(0, 2000),
      accentColor: (item.accentColor || '#38bdf8').slice(0, 24),
      ...(typeof item.imageDataUrl === 'string' && item.imageDataUrl.startsWith('data:image/')
        ? { imageDataUrl: item.imageDataUrl.slice(0, 180_000) }
        : {}),
      ...(typeof item.linkedSecond === 'number' && Number.isFinite(item.linkedSecond)
        ? { linkedSecond: Math.max(0, Math.min(600, Math.round(item.linkedSecond * 10) / 10)) }
        : {}),
      zIndex: Math.max(1, Math.min(999, Math.round(item.zIndex || idx + 1))),
      ...(item.lane && ['hook', 'setup', 'escalation', 'payoff', 'unsorted'].includes(item.lane)
        ? { lane: item.lane }
        : {}),
      ...(item.shotSize ? { shotSize: item.shotSize } : {}),
      ...(typeof item.lensMm === 'string' && item.lensMm.trim()
        ? { lensMm: item.lensMm.trim().slice(0, 20) }
        : {}),
      ...(item.cameraMove ? { cameraMove: item.cameraMove } : {}),
      ...(typeof item.lightingMood === 'string' && item.lightingMood.trim()
        ? { lightingMood: item.lightingMood.trim().slice(0, 48) }
        : {}),
      ...(Array.isArray(item.paletteHexes) && item.paletteHexes.length > 0
        ? {
            paletteHexes: item.paletteHexes
              .filter((h): h is string => typeof h === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(h.trim()))
              .slice(0, 3),
          }
        : {}),
      ...(Array.isArray(item.referenceTags) && item.referenceTags.length > 0
        ? {
            referenceTags: item.referenceTags
              .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
              .map((t) => t.trim().slice(0, 32))
              .slice(0, 6),
          }
        : {}),
      ...(Array.isArray(item.checklistItems) && item.checklistItems.length > 0
        ? {
            checklistItems: item.checklistItems.slice(0, 12).map((chk, cIdx) => ({
              id: String(chk.id || `chk-${cIdx}`).slice(0, 80),
              text: String(chk.text || '').slice(0, 160),
              done: Boolean(chk.done),
            })),
          }
        : {}),
      ...(typeof item.referencePlateId === 'string' && item.referencePlateId.trim()
        ? { referencePlateId: item.referencePlateId.trim().slice(0, 80) }
        : {}),
    })),
    drawings: (board.drawings || []).slice(0, 160).map((stroke, idx) => ({
      id: (stroke.id || `stroke-${idx}`).slice(0, 120),
      tool: stroke.tool || 'pen',
      color: (stroke.color || '#38bdf8').slice(0, 24),
      strokeWidth: Math.max(1, Math.min(24, Math.round(stroke.strokeWidth || 3))),
      points: simplifyStrokePoints(stroke.points || [], 4, 96),
      ...(typeof stroke.text === 'string' && stroke.text.trim()
        ? { text: stroke.text.trim().slice(0, 240) }
        : {}),
      ...(typeof stroke.fromItemId === 'string' && stroke.fromItemId.trim()
        ? { fromItemId: stroke.fromItemId.trim().slice(0, 120) }
        : {}),
      ...(typeof stroke.toItemId === 'string' && stroke.toItemId.trim()
        ? { toItemId: stroke.toItemId.trim().slice(0, 120) }
        : {}),
      ...(stroke.fromPort && ['top', 'right', 'bottom', 'left', 'auto'].includes(stroke.fromPort)
        ? { fromPort: stroke.fromPort }
        : {}),
      ...(stroke.toPort && ['top', 'right', 'bottom', 'left', 'auto'].includes(stroke.toPort)
        ? { toPort: stroke.toPort }
        : {}),
      ...(typeof stroke.arrowLabel === 'string' && stroke.arrowLabel.trim()
        ? { arrowLabel: stroke.arrowLabel.trim().slice(0, 48) }
        : {}),
      ...(stroke.lineStyle && ['curved', 'elbow', 'dashed'].includes(stroke.lineStyle)
        ? { lineStyle: stroke.lineStyle }
        : {}),
    })),
    timelineCues: (board.timelineCues || [])
      .slice(0, 40)
      .map((cue, idx) => ({
        id: (cue.id || `cue-${idx}`).slice(0, 120),
        startSec: Math.max(0, Math.min(600, Math.round((cue.startSec ?? 0) * 10) / 10)),
        endSec: Math.max(0.5, Math.min(600, Math.round((cue.endSec ?? 3) * 10) / 10)),
        title: (cue.title || 'Cue').slice(0, 120),
        actionNote: (cue.actionNote || '').slice(0, 600),
        onScreenText: (cue.onScreenText || '').slice(0, 160),
        cueType: cue.cueType || 'shot',
        color: (cue.color || '#2BB3C0').slice(0, 24),
        ...(cue.frameId ? { frameId: cue.frameId.slice(0, 120) } : {}),
      }))
      .sort((a, b) => a.startSec - b.startSec),
    createdAt: board.createdAt || new Date().toISOString(),
    updatedAt: board.updatedAt || new Date().toISOString(),
  };

  return sanitized;
}

/**
 * Converts a board's sequential StoryboardFrame beats into neatly spaced,
 * linked Shot Cue cards arranged in a clean 3-column production grid.
 */
export function createCanvasCardsFromFrames(
  board: ProductionBoard,
  startY = 328
): { items: CanvasBoardItem[]; connectors: CanvasStroke[] } {
  const frames = board.frames || [];
  if (frames.length === 0) return { items: [], connectors: [] };

  const colCount = 3;
  const cardW = 268;
  const cardH = 236;
  const startX = 36;
  const gapX = 96;
  const gapY = 48;

  const laneForIndex = (idx: number, total: number): CanvasBoardItem['lane'] => {
    if (idx === 0) return 'hook';
    if (idx === total - 1) return 'payoff';
    if (idx === 1) return 'setup';
    return 'escalation';
  };

  const accentForLane = (lane: CanvasBoardItem['lane']): string => {
    switch (lane) {
      case 'hook':
        return '#38bdf8';
      case 'setup':
        return '#2BB3C0';
      case 'payoff':
        return '#34D399';
      default:
        return '#38BDF8';
    }
  };

  const items: CanvasBoardItem[] = frames.map((frame, idx) => {
    const col = idx % colCount;
    const row = Math.floor(idx / colCount);
    const lane = laneForIndex(idx, frames.length);
    const bodyLines = [
      frame.visualCue ? `Visual: ${frame.visualCue}` : '',
      frame.spokenScript ? `Line: "${frame.spokenScript}"` : '',
      frame.onScreenText ? `Text: ${frame.onScreenText}` : '',
    ].filter(Boolean);

    return {
      id: `beat-${frame.id}`,
      kind: 'cue-card',
      x: startX + col * (cardW + gapX),
      y: startY + row * (cardH + gapY),
      width: cardW,
      height: cardH,
      title: `#${frame.beatIndex + 1} · ${frame.section}`,
      body: bodyLines.join('\n') || 'Shot cue notes',
      accentColor: accentForLane(lane),
      linkedSecond: frame.startSec,
      zIndex: 10 + idx,
      lane,
      shotSize: frame.shotType,
      cameraMove: frame.cameraMove,
      lightingMood: frame.framingMood,
    };
  });

  const connectors: CanvasStroke[] = [];
  for (let i = 0; i < items.length - 1; i++) {
    const from = items[i];
    const to = items[i + 1];
    const sameRow = Math.floor(i / colCount) === Math.floor((i + 1) / colCount);
    connectors.push({
      id: `beat-conn-${from.id}-${to.id}`,
      tool: 'arrow',
      color: '#2BB3C0',
      strokeWidth: 2,
      points: [
        { x: from.x + from.width / 2, y: from.y + cardH / 2 },
        { x: to.x + to.width / 2, y: to.y + cardH / 2 },
      ],
      fromItemId: from.id,
      toItemId: to.id,
      fromPort: sameRow ? 'right' : 'bottom',
      toPort: sameRow ? 'left' : 'top',
      arrowLabel: sameRow ? 'Cut' : 'Next Row',
      lineStyle: sameRow ? 'curved' : 'elbow',
    });
  }

  return { items, connectors };
}

