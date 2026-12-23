import type {
  CameraMovementKind,
  LightingMoodTheme,
  ProductionBoard,
  SceneLocation,
  ScenePlan,
  SceneShot,
  SceneVibeId,
  ShotSizeCode,
  SplitScreenMode,
  StoryboardFrame,
  TimelineCuePoint,
} from '../types/script';
import {
  createCanvasCardsFromFrames,
  formatSecondsCompact,
  sanitizeProductionBoardForSync,
} from './storyboardUtils';
import {
  FLOOR_TWO_ELEVATION,
  SCENE_VIBES,
  getShotCodeForIndex,
} from './sceneDirectorUtils';

export type StoryboardTemplateId =
  | 'retention-reel-30s'
  | 'before-after-split'
  | 'talking-head-broll'
  | 'tutorial-4step';

interface TemplateBeatBlueprint {
  section: string;
  durationSec: number;
  shotType: ShotSizeCode;
  cameraMove: CameraMovementKind;
  splitScreenMode: SplitScreenMode;
  splitLeftLabel?: string;
  splitRightLabel?: string;
  visualCue: string;
  onScreenText: string;
  spokenScript: string;
  lightingNote: string;
  bRollNote: string;
  framingMood: LightingMoodTheme;
  cueType: TimelineCuePoint['cueType'];
  cueColor: string;
}

export interface StoryboardQuickTemplate {
  id: StoryboardTemplateId;
  label: string;
  shortLabel: string;
  durationLabel: string;
  bestFor: string;
  accentHex: string;
  subtitle: string;
  beats: TemplateBeatBlueprint[];
}

export const STORYBOARD_QUICK_TEMPLATES: StoryboardQuickTemplate[] = [
  {
    id: 'retention-reel-30s',
    label: '30s Retention Hook Reel',
    shortLabel: '30s Hook',
    durationLabel: '30s · 5 beats',
    bestFor: 'Fast pattern-interrupt pacing built for watch-through',
    accentHex: '#38bdf8',
    subtitle: '9:16 high-retention cut · 24mm + 50mm punch-in',
    beats: [
      {
        section: 'Pattern Interrupt Hook',
        durationSec: 3,
        shotType: 'CU',
        cameraMove: 'Push-In',
        splitScreenMode: 'none',
        visualCue: 'Tight mid-action open hitting the boldest visual frame inside 0.5s.',
        onScreenText: 'STOP DOING THIS',
        spokenScript: 'Most creators lose viewers in the first two seconds because of this.',
        lightingNote: 'Hard key side-light, drop ambient 1 stop for instant contrast.',
        bRollNote: 'Snap zoom on the first syllable.',
        framingMood: 'teal-amber',
        cueType: 'shot',
        cueColor: '#38bdf8',
      },
      {
        section: 'Stakes & Context',
        durationSec: 5,
        shotType: 'MS',
        cameraMove: 'Static',
        splitScreenMode: 'none',
        visualCue: 'Clean chest-up frame showing the real problem or setup clearly.',
        onScreenText: 'WHY IT FAILS',
        spokenScript: 'If your opening frame looks flat and predictable, nobody stays for the payoff.',
        lightingNote: 'Balanced key + warm rim edge to separate subject.',
        bRollNote: 'Cutaway flash to the common mistake.',
        framingMood: 'teal-amber',
        cueType: 'text',
        cueColor: '#2BB3C0',
      },
      {
        section: 'Visual Proof Moment',
        durationSec: 8,
        shotType: 'ECU',
        cameraMove: 'Slide',
        splitScreenMode: 'raw-vs-graded',
        splitLeftLabel: 'BEFORE',
        splitRightLabel: 'AFTER',
        visualCue: 'Macro detail pass sliding across the improved result side-by-side.',
        onScreenText: 'THE SHIFT',
        spokenScript: 'Watch what happens when you add foreground depth and cut on motion.',
        lightingNote: 'Accent practical behind subject for specular highlight.',
        bRollNote: 'Insert crisp foley transient on the wipe.',
        framingMood: 'high-contrast',
        cueType: 'broll',
        cueColor: '#34D399',
      },
      {
        section: 'Fast Step Breakdown',
        durationSec: 9,
        shotType: 'MCU',
        cameraMove: 'Handheld',
        splitScreenMode: 'none',
        visualCue: 'Punch-in tighter on the core move with quick visual callouts.',
        onScreenText: '1 · 2 · 3',
        spokenScript: 'Step one: start on action. Step two: frame tighter. Step three: cut the dead air.',
        lightingNote: 'Keep exposure locked; match skin tone from beat 2.',
        bRollNote: '3 rapid 1s jump cuts synced to each number.',
        framingMood: 'teal-amber',
        cueType: 'audio',
        cueColor: '#A78BFA',
      },
      {
        section: 'Payoff & Loop CTA',
        durationSec: 5,
        shotType: 'WS',
        cameraMove: 'Push-In',
        splitScreenMode: 'none',
        visualCue: 'Hero wide payoff frame resolving cleanly back to the opening energy.',
        onScreenText: 'SAVE & TRY TODAY',
        spokenScript: 'Save this shot sequence for your next shoot and test it on your opening frame.',
        lightingNote: 'Full sculpted rim + key hero ratio.',
        bRollNote: 'End on motion matching Beat 1 for seamless loop.',
        framingMood: 'darkroom-warm',
        cueType: 'shot',
        cueColor: '#38bdf8',
      },
    ],
  },
  {
    id: 'before-after-split',
    label: 'Before / After Transformation',
    shortLabel: 'Before/After',
    durationLabel: '24s · 4 beats',
    bestFor: 'Visual proof reels, color grades, setups, and upgrades',
    accentHex: '#2BB3C0',
    subtitle: '9:16 split-screen comparison · Locked exposure',
    beats: [
      {
        section: 'Result Teaser Split',
        durationSec: 3,
        shotType: 'MS',
        cameraMove: 'Static',
        splitScreenMode: 'before-after',
        splitLeftLabel: 'RAW',
        splitRightLabel: 'FINAL',
        visualCue: 'Split frame flashing final result immediately with zero intro fluff.',
        onScreenText: 'SAME CAMERA. 2 MIN.',
        spokenScript: 'Same room, same lens—here is how one lighting shift changes everything.',
        lightingNote: 'Expose both halves cleanly for honest comparison.',
        bRollNote: 'Swipe sound effect on the reveal.',
        framingMood: 'teal-amber',
        cueType: 'shot',
        cueColor: '#2BB3C0',
      },
      {
        section: 'The "Before" Baseline',
        durationSec: 6,
        shotType: 'WS',
        cameraMove: 'Static',
        splitScreenMode: 'none',
        visualCue: 'Show the flat starting setup in full room context.',
        onScreenText: 'OVERHEADS ONLY',
        spokenScript: 'Starting with overhead room lights gives you flat shadows and zero depth.',
        lightingNote: 'Ambient practical baseline before adjustments.',
        bRollNote: 'Lock camera tripod so match-cut aligns perfectly.',
        framingMood: 'high-contrast',
        cueType: 'lighting',
        cueColor: '#7dd3fc',
      },
      {
        section: 'Single Change Reveal',
        durationSec: 9,
        shotType: 'MCU',
        cameraMove: 'Push-In',
        splitScreenMode: 'raw-vs-graded',
        splitLeftLabel: 'BEFORE',
        splitRightLabel: 'AFTER',
        visualCue: 'Slow push-in as side key turns on and background drops.',
        onScreenText: 'KEY AT 45° + NEG FILL',
        spokenScript: 'Kill the overhead, put one soft key at 45 degrees, and add negative fill opposite.',
        lightingNote: 'Soft key 45°, cool edge accent, -0.5 EV.',
        bRollNote: 'On-screen wipe every 3 seconds.',
        framingMood: 'teal-amber',
        cueType: 'lighting',
        cueColor: '#7dd3fc',
      },
      {
        section: 'Final Hero Frame',
        durationSec: 6,
        shotType: 'CU',
        cameraMove: 'Orbit',
        splitScreenMode: 'none',
        visualCue: 'Subtle arc around the finished look holding clean texture.',
        onScreenText: 'STEAL THIS SETUP',
        spokenScript: 'Bookmark this recipe before your next solo shoot.',
        lightingNote: 'Hero contrast locked for final payoff.',
        bRollNote: 'Hold 1.5s clean tail for export flexibility.',
        framingMood: 'darkroom-warm',
        cueType: 'shot',
        cueColor: '#38bdf8',
      },
    ],
  },
  {
    id: 'talking-head-broll',
    label: 'Talking Head + B-Roll Flow',
    shortLabel: 'A-Roll + B-Roll',
    durationLabel: '38s · 5 beats',
    bestFor: 'Authority insights, commentary, and founder stories',
    accentHex: '#34D399',
    subtitle: '9:16 A-roll anchor paired with visual proof inserts',
    beats: [
      {
        section: 'Direct-to-Lens Hook',
        durationSec: 4,
        shotType: 'MCU',
        cameraMove: 'Static',
        splitScreenMode: 'none',
        visualCue: 'Eye-level locked A-roll, clean headroom, direct eye contact.',
        onScreenText: 'UNPOPULAR TRUTH',
        spokenScript: 'You do not need more gear—you need a tighter shot sequence before you hit record.',
        lightingNote: 'Soft key eye-light + subtle hair rim.',
        bRollNote: 'Subtitle pop on the key contrarian word.',
        framingMood: 'teal-amber',
        cueType: 'shot',
        cueColor: '#38bdf8',
      },
      {
        section: 'Relatable Friction B-Roll',
        durationSec: 7,
        shotType: 'OTS',
        cameraMove: 'Handheld',
        splitScreenMode: 'none',
        visualCue: 'Over-the-shoulder glance of messy notes or stalled edit timeline.',
        onScreenText: 'WASTING HOURS?',
        spokenScript: 'Most shoots drag on because people improvise every angle on set.',
        lightingNote: 'Natural desk practical glow.',
        bRollNote: 'Overlay voiceover smoothly across cut.',
        framingMood: 'high-contrast',
        cueType: 'broll',
        cueColor: '#34D399',
      },
      {
        section: 'Core Insight A-Roll',
        durationSec: 9,
        shotType: 'CU',
        cameraMove: 'Push-In',
        splitScreenMode: 'none',
        visualCue: 'Punch in 15% closer for conviction on the central point.',
        onScreenText: 'MAP 5 BEATS FIRST',
        spokenScript: 'When you lock five beats—hook, proof, steps, tension, payoff—filming takes ten minutes.',
        lightingNote: 'Same lighting, slightly darker background falloff.',
        bRollNote: 'Minimal clean lower-third caption.',
        framingMood: 'teal-amber',
        cueType: 'text',
        cueColor: '#2BB3C0',
      },
      {
        section: 'Process Montage B-Roll',
        durationSec: 11,
        shotType: 'TOP_DOWN',
        cameraMove: 'Slide',
        splitScreenMode: 'top-bottom',
        splitLeftLabel: 'PLAN',
        splitRightLabel: 'SHOOT',
        visualCue: 'Top-down frame of storyboard notes paired with finished filmed clip.',
        onScreenText: 'PLAN → FILM → POST',
        spokenScript: 'Every frame has a job, a lens choice, and an on-screen hook ready for editing.',
        lightingNote: 'Even overhead bounce for flat-lay readability.',
        bRollNote: 'Sync 3 quick cuts to soft percussion ticks.',
        framingMood: 'clean-daylight',
        cueType: 'broll',
        cueColor: '#34D399',
      },
      {
        section: 'Clear Closing Takeaway',
        durationSec: 7,
        shotType: 'MCU',
        cameraMove: 'Static',
        splitScreenMode: 'none',
        visualCue: 'Return to calm A-roll hero frame for clear close.',
        onScreenText: 'COMMENT "BOARD"',
        spokenScript: 'Try mapping your very next post in beats before you pick up the camera.',
        lightingNote: 'Warm key + clean eye catchlight.',
        bRollNote: 'Hold crisp ending pose 1s.',
        framingMood: 'darkroom-warm',
        cueType: 'shot',
        cueColor: '#38bdf8',
      },
    ],
  },
  {
    id: 'tutorial-4step',
    label: '4-Step Tutorial Breakdown',
    shortLabel: 'Tutorial',
    durationLabel: '40s · 5 beats',
    bestFor: 'Save-worthy how-tos, gear walkthroughs, and playbooks',
    accentHex: '#7dd3fc',
    subtitle: '9:16 step-numbered teaching sequence · High save rate',
    beats: [
      {
        section: 'Outcome Promise',
        durationSec: 4,
        shotType: 'MS',
        cameraMove: 'Push-In',
        splitScreenMode: 'none',
        visualCue: 'Show the finished output immediately so viewers know what they will learn.',
        onScreenText: '4-STEP BLUEPRINT',
        spokenScript: 'Here is the exact four-step blueprint to go from blank idea to publish-ready video.',
        lightingNote: 'Clean bright key for tutorial clarity.',
        bRollNote: 'Whoosh + pop card overlay.',
        framingMood: 'teal-amber',
        cueType: 'shot',
        cueColor: '#38bdf8',
      },
      {
        section: 'Step 1 — Anchor Hook',
        durationSec: 9,
        shotType: 'CU',
        cameraMove: 'Static',
        splitScreenMode: 'none',
        visualCue: 'Close demo showing the very first frame and headline placement.',
        onScreenText: 'STEP 01: HOOK',
        spokenScript: 'Step one: lock your visual hook inside the 9:16 safe zone before anything else.',
        lightingNote: 'Even front-side illumination.',
        bRollNote: 'Draw arrow pointing to safe zone box.',
        framingMood: 'teal-amber',
        cueType: 'text',
        cueColor: '#2BB3C0',
      },
      {
        section: 'Step 2 — Frame & Light',
        durationSec: 9,
        shotType: 'WS',
        cameraMove: 'Slide',
        splitScreenMode: 'none',
        visualCue: 'Pull wide to reveal camera distance and light position.',
        onScreenText: 'STEP 02: LIGHTING',
        spokenScript: 'Step two: place one strong key light opposite your camera side for instant dimension.',
        lightingNote: 'Practical + key visible in wider setup.',
        bRollNote: 'Add quick label callout for distance.',
        framingMood: 'darkroom-warm',
        cueType: 'lighting',
        cueColor: '#7dd3fc',
      },
      {
        section: 'Step 3 — Action Cutaways',
        durationSec: 10,
        shotType: 'POV',
        cameraMove: 'Handheld',
        splitScreenMode: 'none',
        visualCue: 'First-person POV hands/gear angle showing texture and energy.',
        onScreenText: 'STEP 03: B-ROLL',
        spokenScript: 'Step three: grab three tight POV cutaways right after your main take.',
        lightingNote: 'Match color temp to main angle.',
        bRollNote: 'Rapid 3-cut insert burst.',
        framingMood: 'high-contrast',
        cueType: 'broll',
        cueColor: '#34D399',
      },
      {
        section: 'Step 4 — Export & Ship',
        durationSec: 8,
        shotType: 'MCU',
        cameraMove: 'Push-In',
        splitScreenMode: 'none',
        visualCue: 'Clean wrap-up showing final exported sheet or finished clip.',
        onScreenText: 'STEP 04: SHIP IT',
        spokenScript: 'Step four: export your shoot sheet and SRT captions so editing moves twice as fast.',
        lightingNote: 'Hero contrast look.',
        bRollNote: 'Clean ding SFX on final text card.',
        framingMood: 'teal-amber',
        cueType: 'audio',
        cueColor: '#A78BFA',
      },
    ],
  },
];

export function reflowStoryboardBeatTimings(frames: StoryboardFrame[]): StoryboardFrame[] {
  let cursor = 0;
  return frames.map((frame, idx) => {
    const rawDur = Number(frame.endSec) - Number(frame.startSec);
    const safeDur = Number.isFinite(rawDur) && rawDur >= 1.5 ? Math.round(rawDur * 2) / 2 : 3;
    const startSec = Math.round(cursor * 10) / 10;
    const endSec = Math.round((cursor + safeDur) * 10) / 10;
    cursor = endSec;
    return {
      ...frame,
      beatIndex: idx,
      startSec,
      endSec,
      timeSegment: `${formatSecondsCompact(startSec)} – ${formatSecondsCompact(endSec)}`,
    };
  });
}

export function duplicateStoryboardFrame(
  frames: StoryboardFrame[],
  frameId: string
): StoryboardFrame[] {
  const idx = frames.findIndex((f) => f.id === frameId);
  if (idx === -1) return frames;
  const source = frames[idx];
  const clone: StoryboardFrame = {
    ...source,
    id: `frame-dup-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    section: `${source.section} (Copy)`,
  };
  const next = [...frames.slice(0, idx + 1), clone, ...frames.slice(idx + 1)];
  return reflowStoryboardBeatTimings(next);
}

export function applyStoryboardTemplate(
  board: ProductionBoard,
  templateId: StoryboardTemplateId
): ProductionBoard {
  const template =
    STORYBOARD_QUICK_TEMPLATES.find((t) => t.id === templateId) ||
    STORYBOARD_QUICK_TEMPLATES[0];

  const stamp = Date.now().toString(36);
  let cursor = 0;
  const frames: StoryboardFrame[] = template.beats.map((beat, idx) => {
    const startSec = cursor;
    const endSec = cursor + beat.durationSec;
    cursor = endSec;
    return {
      id: `frame-tpl-${stamp}-${idx}`,
      beatIndex: idx,
      timeSegment: `${formatSecondsCompact(startSec)} – ${formatSecondsCompact(endSec)}`,
      startSec,
      endSec,
      section: beat.section,
      shotType: beat.shotType,
      cameraMove: beat.cameraMove,
      splitScreenMode: beat.splitScreenMode,
      splitLeftLabel: beat.splitLeftLabel || 'BEFORE',
      splitRightLabel: beat.splitRightLabel || 'AFTER',
      visualCue: beat.visualCue,
      onScreenText: beat.onScreenText,
      spokenScript: beat.spokenScript,
      lightingNote: beat.lightingNote,
      bRollNote: beat.bRollNote,
      framingMood: beat.framingMood,
    };
  });

  const timelineCues: TimelineCuePoint[] = template.beats.map((beat, idx) => {
    const frame = frames[idx];
    return {
      id: `cue-tpl-${stamp}-${idx}`,
      frameId: frame.id,
      startSec: frame.startSec,
      endSec: frame.endSec,
      title: beat.section,
      actionNote: beat.bRollNote || beat.visualCue,
      onScreenText: beat.onScreenText,
      cueType: beat.cueType,
      color: beat.cueColor,
    };
  });

  const draftBoard: ProductionBoard = {
    ...board,
    subtitle: board.subtitle?.trim() ? board.subtitle : template.subtitle,
    totalDurationSeconds: Math.max(10, cursor),
    frames,
    timelineCues,
    updatedAt: new Date().toISOString(),
  };

  const { items: canvasItems, connectors } = createCanvasCardsFromFrames(draftBoard, 64);

  return sanitizeProductionBoardForSync({
    ...draftBoard,
    canvasItems,
    drawings: connectors,
  });
}

export interface StoryboardReadinessSummary {
  score: number;
  totalFrames: number;
  framedWithVisuals: number;
  framedWithSpoken: number;
  framedWithTitle: number;
  cuesCount: number;
  durationSec: number;
  statusLabel: 'Blank' | 'Draft' | 'Shoot-Ready' | 'Publish-Ready';
}

export function computeStoryboardReadiness(board: ProductionBoard): StoryboardReadinessSummary {
  const frames = board.frames || [];
  const totalFrames = frames.length;
  const framedWithVisuals = frames.filter((f) => f.visualCue.trim().length >= 8).length;
  const framedWithSpoken = frames.filter((f) => f.spokenScript.trim().length >= 4).length;
  const framedWithTitle = frames.filter((f) => f.onScreenText.trim().length >= 2).length;
  const cuesCount = (board.timelineCues || []).length;
  const durationSec = Math.round(
    frames.reduce((max, f) => Math.max(max, Number(f.endSec) || 0), 0) ||
      board.totalDurationSeconds ||
      0
  );

  if (totalFrames === 0 && (board.canvasItems || []).length === 0) {
    return {
      score: 0,
      totalFrames: 0,
      framedWithVisuals: 0,
      framedWithSpoken: 0,
      framedWithTitle: 0,
      cuesCount,
      durationSec,
      statusLabel: 'Blank',
    };
  }

  let pts = 0;
  if (totalFrames >= 3) pts += 30;
  else if (totalFrames >= 1) pts += 15;
  else if ((board.canvasItems || []).length >= 2) pts += 20;

  if (totalFrames > 0) {
    pts += Math.round((framedWithVisuals / totalFrames) * 25);
    pts += Math.round((framedWithSpoken / totalFrames) * 20);
    pts += Math.round((framedWithTitle / totalFrames) * 15);
  }
  if (cuesCount >= 1) pts += 10;

  const score = Math.max(0, Math.min(100, pts));
  const statusLabel: StoryboardReadinessSummary['statusLabel'] =
    score >= 85 ? 'Publish-Ready' : score >= 55 ? 'Shoot-Ready' : score > 0 ? 'Draft' : 'Blank';

  return {
    score,
    totalFrames,
    framedWithVisuals,
    framedWithSpoken,
    framedWithTitle,
    cuesCount,
    durationSec,
    statusLabel,
  };
}

export function buildStoryboardShotListText(board: ProductionBoard): string {
  const lines: string[] = [
    `${board.title || 'Untitled Storyboard'} (${board.totalDurationSeconds}s · 9:16)`,
  ];
  if (board.subtitle) {
    lines.push(board.subtitle);
  }
  lines.push('');

  if (board.frames.length === 0) {
    lines.push('No shot beats defined yet.');
    return lines.join('\n');
  }

  for (const frame of board.frames) {
    lines.push(
      `#${frame.beatIndex + 1} ${frame.section} [${frame.timeSegment}] · ${frame.shotType} · ${frame.cameraMove}`
    );
    if (frame.visualCue) lines.push(`  Visual: ${frame.visualCue}`);
    if (frame.spokenScript) lines.push(`  Line: "${frame.spokenScript}"`);
    if (frame.onScreenText) lines.push(`  On-Screen: ${frame.onScreenText}`);
    if (frame.lightingNote) lines.push(`  Light: ${frame.lightingNote}`);
    lines.push('');
  }
  return lines.join('\n').trim();
}

export function duplicateSceneShot(shots: SceneShot[], shotId: string): SceneShot[] {
  const idx = shots.findIndex((s) => s.id === shotId);
  if (idx === -1) return shots;
  const src = shots[idx];
  const clone: SceneShot = {
    ...src,
    id: `shot-dup-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    title: `${src.title} (Alt Angle)`,
    cameraPos: {
      x: Number((src.cameraPos.x + 0.6).toFixed(2)),
      y: src.cameraPos.y,
      z: Number((src.cameraPos.z + 0.6).toFixed(2)),
    },
    filmed: false,
    aiConceptImageDataUrl: undefined,
  };
  const next = [...shots.slice(0, idx + 1), clone, ...shots.slice(idx + 1)];
  return next.map((shot, i) => ({
    ...shot,
    orderIndex: i,
    shotCode: getShotCodeForIndex(i),
  }));
}

export interface SceneReadinessSummary {
  totalShots: number;
  filmedShots: number;
  percentFilmed: number;
  withConceptStill: number;
  statusLabel: 'Empty' | 'Prepping' | 'In Production' | 'Wrap-Ready';
}

export function computeSceneReadiness(plan: ScenePlan | undefined): SceneReadinessSummary {
  if (!plan || plan.shots.length === 0) {
    return {
      totalShots: 0,
      filmedShots: 0,
      percentFilmed: 0,
      withConceptStill: 0,
      statusLabel: 'Empty',
    };
  }
  const totalShots = plan.shots.length;
  const filmedShots = plan.shots.filter((s) => s.filmed).length;
  const withConceptStill = plan.shots.filter((s) => Boolean(s.aiConceptImageDataUrl)).length;
  const percentFilmed = Math.round((filmedShots / totalShots) * 100);
  const statusLabel: SceneReadinessSummary['statusLabel'] =
    filmedShots === totalShots
      ? 'Wrap-Ready'
      : filmedShots > 0
        ? 'In Production'
        : 'Prepping';

  return {
    totalShots,
    filmedShots,
    percentFilmed,
    withConceptStill,
    statusLabel,
  };
}

export function buildSceneShotListText(plan: ScenePlan, location: SceneLocation): string {
  const zoneById = new Map(location.zones.map((z) => [z.id, z.name]));
  const lines: string[] = [
    `${plan.title} — ${location.name} (${plan.targetDurationSeconds}s)`,
    `Progress: ${plan.shots.filter((s) => s.filmed).length}/${plan.shots.length} filmed`,
    '',
  ];
  for (const shot of plan.shots) {
    const check = shot.filmed ? '[x]' : '[ ]';
    const zoneLabel = zoneById.get(shot.zoneId) || `Floor ${shot.floor}`;
    lines.push(`${check} [${shot.shotCode}] ${shot.title} (${shot.timecode}) — ${zoneLabel}`);
    lines.push(`    Camera: ${shot.cameraPlacement} · ${shot.lensAndSettings}`);
    if (shot.onScreenText) lines.push(`    On-Screen: ${shot.onScreenText}`);
    if (shot.soloRigTip) lines.push(`    Solo Rig: ${shot.soloRigTip}`);
  }
  return lines.join('\n').trim();
}

export function buildStarterScenePlanForLocation(
  location: SceneLocation,
  vibe: SceneVibeId = 'moody-darkroom',
  targetDurationSeconds = 45
): ScenePlan {
  const vibeMeta = SCENE_VIBES.find((v) => v.id === vibe) || SCENE_VIBES[0];
  const zones = location.zones;
  const pickZone = (idx: number) => zones[idx % Math.max(1, zones.length)];
  const nowIso = new Date().toISOString();

  const blueprintSpecs: Array<{
    phase: SceneShot['phase'];
    title: string;
    beat: string;
    category: SceneShot['category'];
    isImpossible: boolean;
    lens: string;
    movement: string;
    trick: string;
    sound: string;
    onScreenText: string;
  }> = [
    {
      phase: 'Arrival & Environment',
      title: 'Cold Open Establishing Frame',
      beat: 'Hook Establish',
      category: 'wide',
      isImpossible: false,
      lens: '16mm (0.5x) · 24fps · 1/48s',
      movement: 'Confident slow push-in toward hero subject area.',
      trick: 'Frame doorway or foreground vertical edge for parallax.',
      sound: 'Ambient room tone fading into crisp bass hit.',
      onScreenText: 'WATCH THIS',
    },
    {
      phase: 'Setup & Tension',
      title: 'Low-Angle Signature Perspective',
      beat: 'Build Tension',
      category: 'impossible',
      isImpossible: true,
      lens: '24mm (1x) · 60fps · 1/120s',
      movement: 'Slide low across floor line lifting toward action.',
      trick: 'Rest phone lens 2cm from floor surface for dramatic scale.',
      sound: 'Sharp foley transient on motion peak.',
      onScreenText: 'THE SETUP',
    },
    {
      phase: 'Peak Effort',
      title: 'Hero Mid-Action Frame',
      beat: 'Core Action',
      category: 'close-up',
      isImpossible: false,
      lens: '35mm · 24fps · 1/48s · -0.5 EV',
      movement: 'Locked tripod frame holding clean geometric balance.',
      trick: 'Position key light 45° off-axis for crisp rim separation.',
      sound: 'Clean spoken cue or breath transient.',
      onScreenText: 'ZERO DISTRACTION',
    },
    {
      phase: 'Creative Cutaway',
      title: 'Macro Texture Detail Insert',
      beat: 'Proof Cutaway',
      category: 'detail',
      isImpossible: false,
      lens: '50mm (2x) · 60fps · 1/120s',
      movement: 'Subtle micro-pan holding razor-sharp texture detail.',
      trick: 'Shoot through nearby prop edge for subtle foreground bokeh.',
      sound: 'Tactile close-mic foley accent.',
      onScreenText: '',
    },
    {
      phase: 'Outro & Payoff',
      title: 'Clean Hero Payoff & CTA',
      beat: 'Payoff Close',
      category: 'environment',
      isImpossible: false,
      lens: '24mm (1x) · 24fps · 1/48s',
      movement: 'Gentle pull-back releasing tension cleanly to loop.',
      trick: 'Hold 1.5s clean tail frame for caption & CTA space.',
      sound: 'Music swell resolving to crisp silence.',
      onScreenText: 'SAVE FOR YOUR SHOOT',
    },
  ];

  const stepSec = Math.max(4, Math.floor(targetDurationSeconds / blueprintSpecs.length));
  const shots: SceneShot[] = blueprintSpecs.map((spec, idx) => {
    const zone = pickZone(idx);
    const baseY = zone?.floor === 2 ? FLOOR_TWO_ELEVATION : 0;
    const startSec = idx * stepSec;
    const endSec = idx === blueprintSpecs.length - 1 ? targetDurationSeconds : (idx + 1) * stepSec;
    const tc = `0:${String(Math.min(59, startSec)).padStart(2, '0')}–0:${String(
      Math.min(59, endSec)
    ).padStart(2, '0')}`;
    const cx = zone?.bounds.x ?? idx * 1.5;
    const cz = zone?.bounds.z ?? 0;

    return {
      id: `shot-starter-${Date.now().toString(36)}-${idx}`,
      orderIndex: idx,
      shotCode: getShotCodeForIndex(idx),
      timecode: tc,
      phase: spec.phase,
      title: spec.title,
      exerciseOrBeat: spec.beat,
      category: spec.category,
      isImpossibleAngle: spec.isImpossible,
      zoneId: zone?.id || 'default-zone',
      floor: zone?.floor || 1,
      cameraPos: {
        x: Number((cx + (idx % 2 === 0 ? 1.4 : -1.4)).toFixed(2)),
        y: Number((baseY + (spec.isImpossible ? 0.35 : 1.35)).toFixed(2)),
        z: Number((cz + (idx % 3 === 0 ? 1.2 : -1.2)).toFixed(2)),
      },
      targetPos: {
        x: Number(cx.toFixed(2)),
        y: Number((baseY + 1.4).toFixed(2)),
        z: Number(cz.toFixed(2)),
      },
      cameraPlacement:
        zone?.signatureAngles?.[0] ||
        `Framed inside ${zone?.name || location.name} using clean architectural lines.`,
      lensAndSettings: spec.lens,
      lightingDirection: zone?.lightingProfile || `${vibeMeta.label} side-key with controlled shadows.`,
      movementAndAction: spec.movement,
      foregroundTrick: spec.trick,
      soundCue: spec.sound,
      soloRigTip: 'Set phone on mini tripod or stable ledge, lock AE/AF, roll 12s clean take.',
      onScreenText: spec.onScreenText,
      filmed: false,
    };
  });

  return {
    id: `scene-plan-starter-${location.id}-${Date.now().toString(36)}`,
    title: `${location.name} — Quick Shoot Plan`,
    subtitle: `5-shot ${vibeMeta.shortLabel} starter sequence pinned to ${location.name}`,
    locationId: location.id,
    workoutPreset: 'custom',
    exercises: blueprintSpecs.map((s) => s.beat),
    vibe,
    targetDurationSeconds,
    visualStoryArc:
      'Open wide for instant context, tighten into low-angle tension, land hero action + macro proof, and close on a loop-ready payoff.',
    lightingBlueprint: vibeMeta.label,
    directorNotes:
      'Film all shots in the same zone back-to-back to cut setup time in half. Use Prev/Next inside Inspector on set.',
    shots,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}
