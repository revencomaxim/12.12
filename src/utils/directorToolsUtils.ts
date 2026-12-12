import type {
  CalendarPlanCategory,
  CameraRecipeResult,
  DirectorRolePreset,
  DirectorToolId,
  FrameDoctorResult,
  HookAutopsyResult,
  IdeaNoteCategory,
  PackagingResult,
  ScriptBlueprint,
  SetRescueResult,
  ShotListPlanResult,
  TransitionPlanResult,
} from '../types/script';

export type DirectorToolGroup = 'cameraman' | 'filmmaker' | 'social';

export interface DirectorToolMeta {
  id: DirectorToolId;
  group: DirectorToolGroup;
  groupLabel: string;
  title: string;
  shortTitle: string;
  tagline: string;
  defaultCalendarCategory: CalendarPlanCategory;
}

export const DIRECTOR_TOOLS_META: readonly DirectorToolMeta[] = [
  {
    id: 'frame-doctor',
    group: 'cameraman',
    groupLabel: 'Visual Setup',
    title: 'Live Frame & Lighting Doctor',
    shortTitle: 'Frame Doctor',
    tagline: 'Snap or upload a test still for 3 instant 30-second framing and lighting fixes.',
    defaultCalendarCategory: 'film',
  },
  {
    id: 'camera-recipe',
    group: 'cameraman',
    groupLabel: 'Visual Setup',
    title: 'Exact Setup & Recording Recipe',
    shortTitle: 'Recording Recipe',
    tagline: 'Instant shoot card: lens/angle, framing, exposure & 3-shot plan for any creator setup.',
    defaultCalendarCategory: 'film',
  },
  {
    id: 'shot-list',
    group: 'filmmaker',
    groupLabel: 'Creator Production',
    title: 'Solo Shoot-Day Shot List & Blocking',
    shortTitle: 'Shot List',
    tagline: 'Groups shots by setup so you batch A-roll and supporting B-roll fast.',
    defaultCalendarCategory: 'film',
  },
  {
    id: 'transitions',
    group: 'filmmaker',
    groupLabel: 'Creator Production',
    title: 'Visual Transition & Cut Planner',
    shortTitle: 'Transitions',
    tagline: 'Signature IN/OUT visual flow and retention edit tips between beats.',
    defaultCalendarCategory: 'edit',
  },
  {
    id: 'set-rescue',
    group: 'filmmaker',
    groupLabel: 'Creator Production',
    title: 'Stuck Recording — 30-Second Rescue',
    shortTitle: '30s Rescue',
    tagline: 'Anti-freeze button: one single concrete shot to restart your shoot right now.',
    defaultCalendarCategory: 'film',
  },
  {
    id: 'hook-autopsy',
    group: 'social',
    groupLabel: 'Social Strategist',
    title: 'Viral Hook & Retention Autopsy',
    shortTitle: 'Hook Autopsy',
    tagline: 'Finds the exact drop-off second and writes 3 sharper visual + spoken openers.',
    defaultCalendarCategory: 'script',
  },
  {
    id: 'packaging',
    group: 'social',
    groupLabel: 'Social Strategist',
    title: 'Pre-Post Packaging & Algorithm Co-Pilot',
    shortTitle: 'Pre-Post Pack',
    tagline: '4:5 grid-safe cover frame, save-worthy caption, pinned comment & 3 repurpose plays.',
    defaultCalendarCategory: 'post',
  },
] as const;

export const SET_RESCUE_PRESETS: ReadonlyArray<{ id: string; label: string; blocker: string }> = [
  {
    id: 'flat-lighting',
    label: 'Lighting looks flat',
    blocker: 'My lighting looks flat and boring right now and I only have window light or a practical lamp.',
  },
  {
    id: 'echo-audio',
    label: 'Audio has echo',
    blocker: 'The room sounds echoey on my mic and I need a quick fix without rebuilding my set.',
  },
  {
    id: 'low-energy',
    label: 'Lost energy mid-shoot',
    blocker: 'My ADHD energy just crashed mid-shoot and I feel like quitting—give me one tiny easy shot to restart momentum.',
  },
  {
    id: 'ten-minutes',
    label: 'Only 10 min left',
    blocker: 'I only have 10 minutes of daylight / gym time left to get something usable for a Reel.',
  },
  {
    id: 'messy-bg',
    label: 'Messy background',
    blocker: 'My background looks cluttered and distracting and I cannot clean the whole room right now.',
  },
  {
    id: 'forgot-lines',
    label: 'Stumbling on lines',
    blocker: 'I keep stumbling over my spoken script on camera and getting frustrated.',
  },
];

export const CAMERA_GEAR_PRESETS: readonly string[] = [
  'iPhone 16 Pro (Blackmagic Camera · Apple Log)',
  'Sony FX3 / A7S III (24mm & 50mm · S-Log3)',
  'Sony A7 IV (35mm f/1.8 · S-Log3)',
  'DJI Osmo Pocket 3 (D-Log M)',
  'iPhone + Compact Tripod + Wireless Lav',
];

export const CAMERA_LOCATION_PRESETS: readonly string[] = [
  'Moody bedroom / darkroom desk with single window + warm tungsten lamp',
  'Overhead fluorescent gym floor during morning workout',
  'Bright midday outdoor street / travel walk-and-talk',
  'Rainy café window seat · moody handheld lifestyle',
  'Golden-hour rooftop or outdoor training session',
];

const ALLOWED_FRAME_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

export function isAllowedFrameImageMime(mimeType: string | undefined | null): boolean {
  if (!mimeType || typeof mimeType !== 'string') return false;
  return ALLOWED_FRAME_IMAGE_MIMES.has(mimeType.toLowerCase().trim());
}

export function stripDataUrlPrefix(input: string): { mimeType: string; base64: string } {
  const trimmed = (input || '').trim();
  const match = /^data:([^;]+);base64,(.+)$/s.exec(trimmed);
  if (match) {
    return {
      mimeType: match[1].toLowerCase().trim(),
      base64: match[2].trim(),
    };
  }
  return {
    mimeType: 'image/jpeg',
    base64: trimmed,
  };
}

/**
 * Builds a compact, token-efficient summary of a ScriptBlueprint for AI Director Pro tools.
 */
export function buildDirectorScriptDigest(script: ScriptBlueprint): string {
  const beatsText = script.timeline
    .slice(0, 8)
    .map(
      (b, i) =>
        `Beat ${i + 1} (${b.timeSegment} · ${b.section}): VISUAL: ${b.visualCue} | TEXT: ${b.onScreenText} | SPOKEN: ${b.spokenScript}`
    )
    .join('\n');

  return [
    `Title: ${script.title}`,
    script.subtitle ? `Subtitle: ${script.subtitle}` : '',
    `Target Length: ${script.targetLength}`,
    script.goal ? `Goal: ${script.goal}` : '',
    script.studioSetup?.framingAndLighting
      ? `Framing & Lighting: ${script.studioSetup.framingAndLighting}`
      : '',
    script.studioSetup?.bRollNeeded ? `B-Roll: ${script.studioSetup.bRollNeeded}` : '',
    beatsText ? `Beats:\n${beatsText}` : '',
    script.caption ? `Draft Caption: ${script.caption.slice(0, 400)}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function formatDirectorResultAsNote(
  toolId: DirectorToolId,
  result: unknown
): { title: string; content: string } {
  switch (toolId) {
    case 'frame-doctor': {
      const r = result as FrameDoctorResult;
      const fixes = (r.quickFixes || [])
        .map((f) => `${f.step}. ${f.action} (${f.timeEstimate}) — ${f.why}`)
        .join('\n');
      return {
        title: `Frame Fixes: ${(r.overallVerdict || 'Shot Critique').slice(0, 80)}`,
        content: [
          `Verdict: ${r.overallVerdict}`,
          `Composition: ${r.compositionAudit}`,
          `Lighting: ${r.lightingAudit}`,
          `Background: ${r.backgroundAudit}`,
          fixes ? `3 Fast Fixes:\n${fixes}` : '',
          r.cameraTweak ? `Camera Tweak: ${r.cameraTweak}` : '',
        ]
          .filter(Boolean)
          .join('\n\n'),
      };
    }
    case 'camera-recipe': {
      const r = result as CameraRecipeResult;
      const shots = (r.threeShotMiniPlan || [])
        .map((s) => `Shot ${s.shotNumber}: ${s.framing} (${s.movement}, ${s.duration}) — ${s.purpose}`)
        .join('\n');
      return {
        title: `Camera Recipe: ${(r.recipeTitle || 'Shoot Settings').slice(0, 80)}`,
        content: [
          `Lens: ${r.lensChoice} | FPS: ${r.frameRate} | Shutter: ${r.shutterSpeed}`,
          `ND: ${r.ndFilter} | Profile: ${r.colorProfile} | WB: ${r.whiteBalanceKelvin}`,
          `Exposure: ${r.exposureTarget}`,
          `Audio: ${r.audioTip}`,
          shots ? `3-Shot Plan:\n${shots}` : '',
        ]
          .filter(Boolean)
          .join('\n\n'),
      };
    }
    case 'shot-list': {
      const r = result as ShotListPlanResult;
      const groups = (r.setupGroups || [])
        .map((g) => {
          const lines = (g.shots || [])
            .map((s) => `  • [${s.shotCode}] ${s.framing} (${s.movement}) — ${s.spokenOrAction}`)
            .join('\n');
          return `${g.setupName} (${g.cameraPlacement})\nLighting: ${g.lightingNote}\n${lines}`;
        })
        .join('\n\n');
      return {
        title: `Shot List (~${r.estimatedShootMinutes || 20}m): ${(r.shootSummary || 'Solo Shoot Plan').slice(0, 72)}`,
        content: [r.shootSummary, groups].filter(Boolean).join('\n\n'),
      };
    }
    case 'hook-autopsy': {
      const r = result as HookAutopsyResult;
      const openers = (r.sharperOpeners || [])
        .map(
          (o, idx) =>
            `${idx + 1}. ${o.angleName}\n   Text: ${o.onScreenText}\n   Visual: ${o.visualShot}\n   Line: "${o.spokenLine}"`
        )
        .join('\n\n');
      return {
        title: `Hook Rewrite (Drop-off: ${r.predictedDropOffSecond || '0:03'})`,
        content: [
          `Verdict: ${r.first3SecondsVerdict}`,
          `Swipe Risk: ${r.whyViewersSwipe}`,
          openers ? `Sharper Openers:\n${openers}` : '',
        ]
          .filter(Boolean)
          .join('\n\n'),
      };
    }
    case 'packaging': {
      const r = result as PackagingResult;
      const covers = (r.coverFrameConcepts || [])
        .map((c, idx) => `${idx + 1}. "${c.gridSafeHeadline}" — ${c.visualFraming}`)
        .join('\n');
      return {
        title: `Pre-Post Pack: ${(r.coverFrameConcepts?.[0]?.gridSafeHeadline || 'Reel Packaging').slice(0, 75)}`,
        content: [
          covers ? `Cover Concepts:\n${covers}` : '',
          `Caption Hook: ${r.captionHook}`,
          `Caption:\n${r.captionBody}`,
          `Pinned Comment: ${r.pinnedComment}`,
        ]
          .filter(Boolean)
          .join('\n\n'),
      };
    }
    case 'set-rescue': {
      const r = result as SetRescueResult;
      return {
        title: `Set Rescue: ${(r.calmHeadline || 'Next Single Shot').slice(0, 80)}`,
        content: [
          `Do This Now: ${r.singleActionNow}`,
          `Camera Placement: ${r.exactCameraPlacement}`,
          `Say / Film: ${r.exactSpokenOrVisualLine}`,
          `60s Fallback: ${r.sixtySecondFallback}`,
        ]
          .filter(Boolean)
          .join('\n\n'),
      };
    }
    case 'transitions': {
      const r = result as TransitionPlanResult;
      const items = (r.transitions || [])
        .map(
          (t) =>
            `${t.name} (${t.betweenBeats} · ${t.type})\nIN: ${t.inFrameInstructions}\nOUT: ${t.outFrameInstructions}\nResolve: ${t.resolveEditTip}\nSound: ${t.soundBridge}`
        )
        .join('\n\n');
      return {
        title: `Transitions Plan: ${(r.transitions?.[0]?.name || 'Match-Cut Plan').slice(0, 75)}`,
        content: [r.editRhythmTip, items].filter(Boolean).join('\n\n'),
      };
    }
  }
}

export function formatDirectorResultAsCalendarTask(
  toolId: DirectorToolId,
  result: unknown
): { title: string; notes: string; category: CalendarPlanCategory } {
  const meta = DIRECTOR_TOOLS_META.find((t) => t.id === toolId);
  const formatted = formatDirectorResultAsNote(toolId, result);
  return {
    title: formatted.title.slice(0, 140),
    notes: formatted.content.slice(0, 900),
    category: meta?.defaultCalendarCategory ?? 'film',
  };
}

export function shouldAutoSaveDirectorReply(replyText: string): boolean {
  const trimmed = (replyText || '').trim();
  if (trimmed.length < 45) return false;
  return true;
}

export function extractDirectorChatNotePayload(
  replyText: string,
  rolePreset: DirectorRolePreset,
  userPrompt?: string
): { title: string; content: string; category: IdeaNoteCategory } {
  const cleanReply = (replyText || '').trim();
  const lines = cleanReply
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^#{1,6}\s*/, '')
        .replace(/^(?:\d+[.)]\s+|[-*•]\s+)/, '')
        .replace(/\*\*/g, '')
        .trim()
    )
    .filter((line) => line.length >= 6);

  const rawTitleSource =
    lines[0] || (userPrompt || '').trim() || 'AI Director Note';
  const title =
    rawTitleSource.length > 82
      ? `${rawTitleSource.slice(0, 79).trimEnd()}...`
      : rawTitleSource;

  const lower = `${userPrompt || ''} ${cleanReply}`.toLowerCase();
  let category: IdeaNoteCategory = 'film-idea';
  if (
    /\b(hook|retention|swipe|scroll|opening line|first 3 seconds|3-second|caption|pinned comment)\b/.test(
      lower
    )
  ) {
    category = 'hook';
  } else if (
    /\b(b-roll|shot list|framing|wide shot|close-up|angle|tripod|blocking|match cut)\b/.test(
      lower
    )
  ) {
    category = 'b-roll';
  } else if (
    /\b(shutter|kelvin|iso|f-stop|aperture|s-log|apple log|davinci|resolve|color grade|lighting|key light|sound design|lav|mic|nd filter)\b/.test(
      lower
    )
  ) {
    category = 'gear-edit';
  } else if (rolePreset === 'script-director' || rolePreset === 'social-strategist') {
    category = 'hook';
  } else if (
    rolePreset === 'cinematography-coach' ||
    rolePreset === 'color-sound-mentor' ||
    rolePreset === 'retention-editor'
  ) {
    category = 'gear-edit';
  }

  const content = userPrompt?.trim()
    ? `Prompt: ${userPrompt.trim()}\n\n${cleanReply}`
    : cleanReply;

  return {
    title,
    content: content.slice(0, 3800),
    category,
  };
}
