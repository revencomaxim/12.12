import { Type } from '@google/genai';
import type { CreatorBrainContext } from './creatorBrain.ts';
import type { ReelVisualBlueprint } from '../src/types/reelsFeed.ts';
import type {
  BeforeAfterRevealMode,
  BriefReferenceReelInput,
  CinematicAudioMode,
  ComparisonMode,
  ExpressFormatInputs,
  InterviewMode,
  ListicleMode,
  PovStyleMode,
  ScriptCriticViolation,
  ScriptVisualCriticBreakdown,
  SkitMode,
  StorytellingMode,
  StructureContract,
  TutorialMode,
  VoiceoverToneMode,
} from '../src/types/scriptBrief.ts';
import {
  getFormatAdaptProfile,
  isSilentShotListMode,
  normalizeBeforeAfterRevealMode,
  normalizeCinematicAudioMode,
  normalizeComparisonMode,
  normalizeInterviewMode,
  normalizeListicleMode,
  normalizePovStyleMode,
  normalizeSkitMode,
  normalizeStorytellingMode,
  normalizeTutorialMode,
  normalizeVoiceoverToneMode,
} from '../src/utils/formatAdaptRegistry.ts';
import type { VideoRadarFormatId } from '../src/utils/videoRadarFormats.ts';

function cleanStr(val: unknown, maxLen = 400): string {
  if (typeof val !== 'string') return '';
  return val.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

/**
 * Formats visual cut timestamps cleanly, keeping .5 precision when present
 * (e.g. `0:00–0:02.5`, `0:02.5–0:05`, `0:12–0:15.5`).
 */
export function formatVisualClockSec(rawSec: number): string {
  const safe = Math.max(0, Math.round(rawSec * 2) / 2);
  const wholeMins = Math.floor(safe / 60);
  const remSec = safe - wholeMins * 60;
  const wholeSec = Math.floor(remSec);
  const hasHalf = Math.abs(remSec - wholeSec - 0.5) < 0.05;
  const secStr = `${String(wholeSec).padStart(2, '0')}${hasHalf ? '.5' : ''}`;
  return `${wholeMins}:${secStr}`;
}

export function formatVisualTimeSegment(startSec: number, endSec: number): string {
  const safeStart = Math.max(0, Math.round(startSec * 2) / 2);
  const safeEnd = Math.max(safeStart + 0.5, Math.round(endSec * 2) / 2);
  return `${formatVisualClockSec(safeStart)}–${formatVisualClockSec(safeEnd)}`;
}

/**
 * Allocates realistic visual cut windows summing cleanly to `targetDurationSec`
 * without ever using spoken word-count (`words / 2.5`) formulas.
 */
export function allocateVisualCutTimestamps(
  rawBeats: Array<{ startSec?: unknown; endSec?: unknown; targetDurationSeconds?: unknown }>,
  targetDurationSec: number,
  referenceCutCadenceSec?: number | null
): Array<{ startSec: number; endSec: number; durationSec: number; timeSegment: string }> {
  const count = Math.max(1, rawBeats.length);
  const totalSec = Math.max(5, Math.min(180, Math.round(targetDurationSec)));

  const rawDurs = rawBeats.map((b) => {
    const start = Number(b.startSec);
    const end = Number(b.endSec);
    if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
      return Math.max(0.5, Math.min(20, end - start));
    }
    const explicitDur = Number(b.targetDurationSeconds);
    if (Number.isFinite(explicitDur) && explicitDur >= 0.5) {
      return Math.max(0.5, Math.min(20, explicitDur));
    }
    if (
      typeof referenceCutCadenceSec === 'number' &&
      Number.isFinite(referenceCutCadenceSec) &&
      referenceCutCadenceSec >= 0.8 &&
      referenceCutCadenceSec <= 8
    ) {
      return referenceCutCadenceSec;
    }
    return totalSec / count;
  });

  const rawSum = rawDurs.reduce((acc, d) => acc + d, 0) || totalSec;
  const scaled = rawDurs.map((d) => {
    const proportion = (d / rawSum) * totalSec;
    return Math.max(0.5, Math.round(proportion * 2) / 2);
  });

  // Reconcile rounding drift on the final shot so endSec equals totalSec cleanly
  const scaledSum = scaled.reduce((acc, d) => acc + d, 0);
  const diff = Math.round((totalSec - scaledSum) * 2) / 2;
  if (Math.abs(diff) >= 0.5) {
    const lastIdx = scaled.length - 1;
    scaled[lastIdx] = Math.max(0.5, Math.round((scaled[lastIdx] + diff) * 2) / 2);
  }

  let cursor = 0;
  return scaled.map((dur, idx) => {
    const startSec = Math.round(cursor * 2) / 2;
    const endSec =
      idx === scaled.length - 1
        ? Math.max(startSec + 0.5, totalSec)
        : Math.round((cursor + dur) * 2) / 2;
    cursor = endSec;
    return {
      startSec,
      endSec,
      durationSec: Math.max(0.5, Math.round((endSec - startSec) * 10) / 10),
      timeSegment: formatVisualTimeSegment(startSec, endSec),
    };
  });
}

export const CINEMATIC_SHOT_LIST_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    subtitle: { type: Type.STRING },
    episodeGoal: { type: Type.STRING },
    audioDirection: { type: Type.STRING },
    studioSetup: {
      type: Type.OBJECT,
      properties: {
        framingLighting: { type: Type.STRING },
        bRollNeeded: { type: Type.STRING },
      },
      required: ['framingLighting', 'bRollNeeded'],
    },
    activeOnScreenHook: { type: Type.STRING },
    hookAlternatives: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    beats: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          label: { type: Type.STRING },
          referenceBeatLabel: { type: Type.STRING },
          startSec: { type: Type.NUMBER },
          endSec: { type: Type.NUMBER },
          cameraAndFraming: { type: Type.STRING },
          actionAndLighting: { type: Type.STRING },
          visualDirection: { type: Type.STRING },
          audioOrCutCue: { type: Type.STRING },
          onScreenText: { type: Type.STRING },
          spokenText: { type: Type.STRING },
          notesOrDeliverable: { type: Type.STRING },
          deliveryNote: { type: Type.STRING },
        },
        required: [
          'label',
          'startSec',
          'endSec',
          'cameraAndFraming',
          'actionAndLighting',
          'visualDirection',
          'audioOrCutCue',
          'onScreenText',
          'spokenText',
          'notesOrDeliverable',
          'deliveryNote',
        ],
      },
    },
    socialCaption: { type: Type.STRING },
  },
  required: [
    'title',
    'episodeGoal',
    'studioSetup',
    'activeOnScreenHook',
    'hookAlternatives',
    'beats',
    'socialCaption',
  ],
};

function extractCreatorGearSummary(
  brainCtx: CreatorBrainContext,
  rawDna?: Record<string, unknown> | null
): string {
  const dna = brainCtx.dna as unknown as Record<string, unknown>;
  const merged = { ...(rawDna || {}), ...(dna || {}) };
  const lines: string[] = [];

  const pickListOrString = (keys: string[], label: string) => {
    for (const k of keys) {
      const v = merged[k];
      if (typeof v === 'string' && v.trim()) {
        lines.push(`- ${label}: ${cleanStr(v, 220)}`);
        return;
      }
      if (Array.isArray(v)) {
        const joined = v
          .map((item) => cleanStr(item, 80))
          .filter(Boolean)
          .join(', ');
        if (joined) {
          lines.push(`- ${label}: ${joined.slice(0, 240)}`);
          return;
        }
      }
    }
  };

  pickListOrString(['gearFormat', 'cameraGear', 'camera', 'cameras', 'gear'], 'Camera & Lenses');
  pickListOrString(['lenses', 'lensKit'], 'Lenses / Filters');
  pickListOrString(['stabilizer', 'gimbal', 'supportGear'], 'Stabilizer / Support');
  pickListOrString(['lightingGear', 'lighting', 'lightingSetup'], 'Lighting');
  pickListOrString(['audioGear', 'microphone', 'audioSetup'], 'Audio');
  pickListOrString(['editingSoftware', 'nle', 'editingTools', 'colorGrading'], 'Editing / Color NLE');
  pickListOrString(['visualVibe', 'visualStyle', 'aesthetic', 'cinematicStyle'], 'Visual Aesthetic');
  pickListOrString(['equipment', 'productionGear'], 'Production Gear');

  if (lines.length === 0) {
    lines.push(
      `- Camera & Gear: Use practical solo-creator filmmaker kit (mirrorless/phone prime focal feel, handheld or gimbal, natural/practical lighting).`
    );
  }
  return lines.join('\n');
}

export interface BuildCinematicShotListPromptParams {
  brainCtx: CreatorBrainContext;
  rawCreatorDna?: Record<string, unknown> | null;
  referenceReel?: BriefReferenceReelInput | null;
  visualBlueprint?: ReelVisualBlueprint | null;
  structureContract?: StructureContract | null;
  sceneSubjectLocation: string;
  moodOrStoryBeat?: string;
  keyPoints?: string[];
  audioMode: CinematicAudioMode;
  shootStyle: string;
  targetDurationSec: number;
  videoGoal?: string;
  referenceCtaDirective?: string;
}

export function formatVideoCoreKeyPointsPromptBlock(keyPoints?: string[] | null): string {
  const clean = Array.isArray(keyPoints)
    ? keyPoints.map((p) => cleanStr(p, 240)).filter(Boolean).slice(0, 12)
    : [];
  if (clean.length === 0) return '';
  return [
    'VIDEO CORE / MANDATORY KEY POINTS (MUST BUILD SHOTS, BEATS & VOICEOVER DIRECTLY AROUND EVERY POINT BELOW — PRESERVE EXACT NAMED CONCEPTS & RULES):',
    ...clean.map((pt, idx) => `${idx + 1}. ${pt}`),
  ].join('\n');
}

export function buildCinematicShotListPrompt(params: BuildCinematicShotListPromptParams): string {
  const {
    brainCtx,
    rawCreatorDna,
    referenceReel,
    visualBlueprint,
    structureContract,
    sceneSubjectLocation,
    moodOrStoryBeat,
    keyPoints,
    audioMode,
    shootStyle,
    targetDurationSec,
    videoGoal,
    referenceCtaDirective,
  } = params;

  const cleanAudioMode = normalizeCinematicAudioMode(audioMode);
  const gearBlock = extractCreatorGearSummary(brainCtx, rawCreatorDna);
  const tabooWords = Array.isArray(brainCtx.dna.tabooWords) ? brainCtx.dna.tabooWords : [];

  const desiredShotCount = (() => {
    if (visualBlueprint?.shotCountEst && visualBlueprint.shotCountEst >= 4) {
      return Math.max(5, Math.min(12, visualBlueprint.shotCountEst));
    }
    if (visualBlueprint?.cutCadenceSec && visualBlueprint.cutCadenceSec >= 1) {
      return Math.max(5, Math.min(12, Math.round(targetDurationSec / visualBlueprint.cutCadenceSec)));
    }
    return Math.max(5, Math.min(10, Math.round(targetDurationSec / 3)));
  })();

  const visualBlueprintBlock = visualBlueprint
    ? [
        'REFERENCE REEL VISUAL BLUEPRINT (DIRECTLY INSPECTED FROM VIDEO FRAMES):',
        `- Observed Shot Count: ~${visualBlueprint.shotCountEst} shots`,
        `- Dominant Framing & Shot Sizes: ${visualBlueprint.dominantFraming}`,
        `- Camera Motion Style: ${visualBlueprint.cameraMotionStyle}`,
        `- Lighting & Color Mood: ${visualBlueprint.lightingAndColorMood}`,
        `- Average Cut Cadence: ~${visualBlueprint.cutCadenceSec}s per cut`,
        `- On-Screen Text Pattern: ${visualBlueprint.onScreenTextStyle}`,
        `- Audio / Sound Design Style: ${visualBlueprint.audioStyle}`,
        'MIRROR this exact visual rhythm, shot-size contrast, and cut cadence while filming the creator\'s original scene below.',
      ].join('\n')
    : [
        'REFERENCE VISUAL RHYTHM GUIDANCE (NO DIRECT VIDEO FRAMES AVAILABLE):',
        `- Match a crisp cinematic montage cadence (~${Math.max(1.5, Number((targetDurationSec / desiredShotCount).toFixed(1)))}s per cut across ~${desiredShotCount} shots).`,
        `- Vary shot sizes intentionally (Wide establishing -> Medium action -> Macro texture -> Motion reveal -> Closing wide/hero frame).`,
      ].join('\n');

  const structureBlock = structureContract
    ? [
        `REFERENCE PACING ARC: ${structureContract.structureName}`,
        `OPENING VISUAL HOOK RULE: ${structureContract.beat1HookRule}`,
        ...(Array.isArray(structureContract.beatPlan) && structureContract.beatPlan.length > 0
          ? [
              'REFERENCE BEAT PROGRESSION:',
              ...structureContract.beatPlan.map(
                (b, idx) => `  ${idx + 1}. ${b.label}: ${b.structuralJob}`
              ),
            ]
          : []),
      ].join('\n')
    : '';

  const audioRules =
    cleanAudioMode === 'music_sfx'
      ? [
          'AUDIO MODE: MUSIC + SFX ONLY (STRICTLY SILENT — ZERO SPOKEN DIALOGUE)',
          '- spokenText MUST be an EMPTY STRING ("") on EVERY SINGLE SHOT. NEVER invent spoken monologue, narration, or talking-head lines.',
          '- onScreenText should be "" on almost every shot (at most 1 ultra-minimal 2-4 word visual title card on Shot 01 if it elevates the frame, otherwise "").',
          '- Carry 100% of the story through camera movement, lighting contrast, foley/ambient SFX, and music beat-drops inside audioOrCutCue.',
        ].join('\n')
      : cleanAudioMode === 'minimal_text'
        ? [
            'AUDIO MODE: MINIMAL ON-SCREEN TEXT OVERLAY (ZERO SPOKEN DIALOGUE)',
            '- spokenText MUST be an EMPTY STRING ("") on EVERY SINGLE SHOT. NEVER invent spoken monologue or talking-head lines.',
            '- Populate onScreenText cleanly with sparse, high-impact 2–6 word visual title cards on key story beats (leave transitional detail shots as "" so the frame breathes).',
            '- Put exact music beat-drops, risers, ambient SFX, and transition mechanics inside audioOrCutCue.',
          ].join('\n')
        : [
            'AUDIO MODE: SHORT POETIC / GROUNDED VOICEOVER OVER CINEMATIC SHOTS',
            '- Keep this visual-first: every shot MUST still have complete cameraAndFraming, actionAndLighting, and audioOrCutCue.',
            '- Put concise, restrained, grounded voiceover lines (max 6–14 words on spoken shots; leave 1–2 breathing shots with spokenText: "" so SFX/music breathe) in spokenText.',
            '- Never write hypey guru monologues or robotic sales copy.',
          ].join('\n');

  const refHandle = cleanStr(referenceReel?.creatorHandle || '', 80).replace(/^@+/, '');

  return [
    'You are a world-class commercial Director of Photography (DP) and Short-Form Editor creating a shootable, director-grade CINEMATIC B-ROLL SHOT LIST.',
    'CRITICAL: DO NOT generate a talking-head script. DO NOT use spoken-word-count (words/sec) pacing. This is a visual production shot list built for filming on location.',
    '',
    'CREATOR IDENTITY & PRODUCTION GEAR DNA:',
    `- Primary Niche: ${brainCtx.dna.primaryNiche || 'Visual Storytelling / Filmmaking'}`,
    `- Visual / Brand Voice: ${brainCtx.dna.toneOfVoice || 'Cinematic, intentional, grounded'}`,
    gearBlock,
    tabooWords.length > 0 ? `- FORBIDDEN TABOO WORDS: ${tabooWords.join(', ')}` : '',
    '',
    'USER SHOOT BRIEF:',
    `- Scene / Subject & Location: ${sceneSubjectLocation}`,
    moodOrStoryBeat ? `- Mood, Feeling, or Story Beat: ${moodOrStoryBeat}` : '',
    `- Camera / Shoot Approach: ${shootStyle}`,
    `- Target Runtime: ~${targetDurationSec} seconds (~${desiredShotCount} numbered shots)`,
    videoGoal && videoGoal !== 'match_reference_cta' ? `- Video Goal: ${videoGoal}` : '',
    referenceCtaDirective ? `- Closing Cue: ${referenceCtaDirective}` : '',
    formatVideoCoreKeyPointsPromptBlock(keyPoints)
      ? `\n${formatVideoCoreKeyPointsPromptBlock(keyPoints)}`
      : '',
    '',
    visualBlueprintBlock,
    structureBlock ? `\n${structureBlock}` : '',
    '',
    audioRules,
    '',
    'REQUIRED SHOT LIST STRUCTURE (RETURN STRICT JSON MATCHING SCHEMA):',
    `- Generate ${desiredShotCount} numbered shots spanning 0s to ${targetDurationSec}s with realistic visual cut timings (startSec/endSec can use .5 increments like 0 -> 2.5, 2.5 -> 4.5).`,
    '- Shot 01 MUST be an unmistakable 1.5–3s visual scroll-stopper (strong silhouette, kinetic motion, unexpected texture, or dramatic light shift — zero slow fade-in).',
    '- Vary shot sizes and camera energy across adjacent shots (never repeat the same static medium shot 3 times in a row).',
    '- For EACH beat object in "beats":',
    '  * label: Crisp numbered shot title, e.g. "Shot 01 — Establishing Silhouette", "Shot 02 — Macro Texture Match-Cut", "Shot 03 — Speed-Ramp Reveal".',
    '  * startSec / endSec: Realistic visual cut timestamps summing cleanly to the target runtime.',
    '  * cameraAndFraming: Explicit shot size (Wide / Medium / Close-Up / Macro / OTS / Low-Angle) + focal feel/lens tailored to Creator DNA gear + exact camera movement (gimbal push-in, handheld parallax, locked tripod, whip-pan, focus rack).',
    '  * actionAndLighting: Exact subject motion inside frame + practical light, natural light direction, shadow contrast, and color mood.',
    '  * visualDirection: Concise 1-line director summary combining the core framing & action (for compact readers).',
    '  * audioOrCutCue: Exact edit/sound cue — music beat-drop, ambient foley SFX, match-cut anchor, whip-pan/speed-ramp transition trigger.',
    '  * notesOrDeliverable: Practical on-set / edit-bay tip (e.g., "Shoot 60fps for 40% speed-ramp in NLE, expose -0.7 EV for highlights, pull focus from foreground cup to eyes").',
    '  * deliveryNote: Visual rhythm / pacing note ONLY (e.g., "Hold 1.5s for stillness before hard cut on kick drum" — NEVER write vocal delivery tips when silent!).',
    '  * onScreenText & spokenText: Strictly obey the AUDIO MODE rules above.',
    '- studioSetup.framingLighting: Concrete location lighting & lens kit checklist tailored to Creator DNA.',
    '- studioSetup.bRollNeeded: Key texture inserts, sound-design room-tone/foley captures, and transitional cutaways to grab on set.',
    '- activeOnScreenHook: A crisp 2–6 word cover/opening visual title (even if on-screen text is minimal in the edit, used as the reel cover/hook reference).',
    '- hookAlternatives: 3 distinct alternative visual opening concepts or minimal title hooks.',
    '- socialCaption: Authentic, grounded Instagram Reel caption matching the mood (zero spammy hashtags, zero reference creator leaks).',
    refHandle
      ? `- NEVER mention "@${refHandle}" or copy verbatim phrases from the reference creator.`
      : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export interface ShotListValidationResult {
  valid: boolean;
  violations: string[];
}

export function validateCinematicShotListOutput(params: {
  script: Record<string, unknown>;
  audioMode: CinematicAudioMode;
  tabooWords?: string[];
}): ShotListValidationResult {
  const { script, audioMode, tabooWords = [] } = params;
  const cleanAudioMode = normalizeCinematicAudioMode(audioMode);
  const violations: string[] = [];

  const title = cleanStr(script.title, 200);
  const episodeGoal = cleanStr(script.episodeGoal ?? script.goal, 400);
  const setup = (script.studioSetup && typeof script.studioSetup === 'object'
    ? script.studioSetup
    : {}) as Record<string, unknown>;
  const framingLighting = cleanStr(setup.framingLighting ?? setup.framingAndLighting, 600);
  const bRollNeeded = cleanStr(setup.bRollNeeded, 600);
  const caption = cleanStr(script.socialCaption ?? script.caption, 2400);

  if (!title) violations.push('title is missing or empty.');
  if (!episodeGoal) violations.push('episodeGoal is missing or empty.');
  if (!framingLighting) violations.push('studioSetup.framingLighting is missing or empty.');
  if (!bRollNeeded) violations.push('studioSetup.bRollNeeded is missing or empty.');
  if (!caption) violations.push('socialCaption is missing or empty.');

  const rawTimeline = Array.isArray(script.timeline)
    ? script.timeline
    : Array.isArray(script.beats)
      ? script.beats
      : [];

  if (rawTimeline.length === 0) {
    violations.push('Shot list must include at least 1 numbered shot.');
  }

  let nonEmptyOnScreenCount = 0;
  let nonEmptySpokenCount = 0;

  rawTimeline.forEach((rawBeat, idx) => {
    const b = (rawBeat && typeof rawBeat === 'object' ? rawBeat : {}) as Record<string, unknown>;
    const label = cleanStr(b.section ?? b.label, 100) || `Shot ${idx + 1}`;
    const framing = cleanStr(b.cameraAndFraming ?? b.visualCue ?? b.visualDirection, 500);
    const action = cleanStr(b.actionAndLighting ?? b.visualCue ?? b.visualDirection, 500);
    const audioCue = cleanStr(b.audioOrCutCue, 300);
    const spoken = cleanStr(b.spokenScript ?? b.spokenText, 1000);
    const onScreen = cleanStr(b.onScreenText, 200);

    if (!framing) {
      violations.push(`Shot ${idx + 1} (${label}) is missing cameraAndFraming.`);
    }
    if (!action) {
      violations.push(`Shot ${idx + 1} (${label}) is missing actionAndLighting.`);
    }
    if (!audioCue) {
      violations.push(`Shot ${idx + 1} (${label}) is missing audioOrCutCue.`);
    }
    if (spoken) {
      nonEmptySpokenCount += 1;
      if (cleanAudioMode === 'music_sfx' || cleanAudioMode === 'minimal_text') {
        violations.push(
          `Shot ${idx + 1} (${label}) has non-empty spokenScript in ${cleanAudioMode} mode (must be "").`
        );
      }
    }
    if (onScreen) {
      nonEmptyOnScreenCount += 1;
    }

    // Check taboo words across shot text fields
    if (tabooWords.length > 0) {
      const combined = `${label} ${framing} ${action} ${audioCue} ${onScreen} ${spoken}`.toLowerCase();
      for (const tw of tabooWords) {
        const cleanTw = tw.trim().toLowerCase();
        if (cleanTw && combined.includes(cleanTw)) {
          violations.push(`Forbidden taboo word "${tw}" found in Shot ${idx + 1}.`);
        }
      }
    }
  });

  if (cleanAudioMode === 'minimal_text' && nonEmptyOnScreenCount === 0 && rawTimeline.length > 0) {
    violations.push('minimal_text mode requires at least 1 concise onScreenText overlay across shots.');
  }
  if (cleanAudioMode === 'short_vo' && nonEmptySpokenCount === 0 && rawTimeline.length > 0) {
    violations.push('short_vo mode requires at least 1 brief voiceover line across shots.');
  }

  return {
    valid: violations.length === 0,
    violations,
  };
}

export const VISUAL_SHOT_LIST_CRITIC_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: Type.OBJECT,
  properties: {
    openingVisualHook: { type: Type.INTEGER },
    shotVarietyAndRhythm: { type: Type.INTEGER },
    dnaGearAndShootability: { type: Type.INTEGER },
    transitionAndAudioSync: { type: Type.INTEGER },
    lightingAndMoodCoherence: { type: Type.INTEGER },
    violations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          beatIndex: { type: Type.INTEGER },
          code: { type: Type.STRING },
          severity: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
          issue: { type: Type.STRING },
          concreteFix: { type: Type.STRING },
        },
      },
    },
  },
};

export function runDeterministicShotListCriticChecks(params: {
  timeline: Array<{
    section?: string;
    label?: string;
    cameraAndFraming?: string;
    actionAndLighting?: string;
    visualCue?: string;
    audioOrCutCue?: string;
    onScreenText?: string;
    spokenScript?: string;
    spokenText?: string;
    notesOrDeliverable?: string;
  }>;
  audioMode: CinematicAudioMode;
}): ScriptCriticViolation[] {
  const { timeline, audioMode } = params;
  const cleanMode = normalizeCinematicAudioMode(audioMode);
  const violations: ScriptCriticViolation[] = [];

  timeline.forEach((beat, idx) => {
    const spoken = cleanStr(beat.spokenScript ?? beat.spokenText, 1000);
    if ((cleanMode === 'music_sfx' || cleanMode === 'minimal_text') && spoken.length > 0) {
      violations.push({
        beatIndex: idx + 1,
        code: 'SPOKEN_SCRIPT_FORBIDDEN_IN_SILENT_MODE',
        severity: 'high',
        issue: `Shot ${idx + 1} includes spokenScript ("${spoken.slice(0, 60)}") despite ${cleanMode} silent mode.`,
        concreteFix: `Clear spokenText to "" on Shot ${idx + 1} and express the beat visually via cameraAndFraming, actionAndLighting, and audioOrCutCue.`,
      });
    }

    const framing = cleanStr(beat.cameraAndFraming ?? beat.visualCue, 400);
    const action = cleanStr(beat.actionAndLighting ?? beat.visualCue, 400);
    const audioCue = cleanStr(beat.audioOrCutCue, 260);
    if (framing.length < 10) {
      violations.push({
        beatIndex: idx + 1,
        code: 'MISSING_CAMERA_FRAMING',
        severity: 'high',
        issue: `Shot ${idx + 1} lacks specific shot size, lens feel, or camera movement.`,
        concreteFix: `Specify exact shot size + lens feel + camera motion for Shot ${idx + 1}.`,
      });
    }
    if (action.length < 10) {
      violations.push({
        beatIndex: idx + 1,
        code: 'MISSING_ACTION_LIGHTING',
        severity: 'medium',
        issue: `Shot ${idx + 1} lacks concrete subject action and lighting direction.`,
        concreteFix: `Add exact subject movement and practical/natural lighting mood on Shot ${idx + 1}.`,
      });
    }
    if (audioCue.length < 6) {
      violations.push({
        beatIndex: idx + 1,
        code: 'MISSING_AUDIO_CUT_CUE',
        severity: 'medium',
        issue: `Shot ${idx + 1} lacks a clear SFX, beat-drop, or cut transition cue.`,
        concreteFix: `Specify exact music beat trigger, ambient foley SFX, or match-cut transition on Shot ${idx + 1}.`,
      });
    }
  });

  return violations;
}

export function buildVisualShotListCriticPrompt(params: {
  title?: string;
  timeline: Array<{
    section?: string;
    label?: string;
    timeSegment?: string;
    cameraAndFraming?: string;
    actionAndLighting?: string;
    visualCue?: string;
    audioOrCutCue?: string;
    onScreenText?: string;
    spokenScript?: string;
    spokenText?: string;
    notesOrDeliverable?: string;
  }>;
  audioMode: CinematicAudioMode;
  targetDurationSec: number;
  creatorNiche?: string;
  visualBlueprint?: ReelVisualBlueprint | null;
}): { systemInstruction: string; prompt: string } {
  const cleanMode = normalizeCinematicAudioMode(params.audioMode);
  const systemInstruction =
    'You are an exacting commercial Director of Photography and Senior Editor auditing a Cinematic B-Roll Shot List. Grade strictly on visual craft, shot variety, gear shootability, cut/SFX rhythm, and lighting coherence. Do NOT grade on spoken-word density unless audioMode is short_vo. Return ONLY valid JSON.';

  const prompt = [
    `AUDIT TARGET: Cinematic B-Roll Shot List (${params.targetDurationSec}s | Audio Mode: ${cleanMode})`,
    params.title ? `TITLE: ${params.title}` : '',
    params.creatorNiche ? `CREATOR NICHE: ${params.creatorNiche}` : '',
    params.visualBlueprint
      ? `REFERENCE VISUAL BLUEPRINT: ~${params.visualBlueprint.shotCountEst} shots, ~${params.visualBlueprint.cutCadenceSec}s cadence, Framing: ${params.visualBlueprint.dominantFraming}, Motion: ${params.visualBlueprint.cameraMotionStyle}, Lighting: ${params.visualBlueprint.lightingAndColorMood}`
      : '',
    '',
    'SCORE RUBRIC (100 POINTS TOTAL):',
    '1. openingVisualHook (0-25): Does Shot 01 stop the scroll visually within 1.5-3s via striking framing, kinetic motion, or light contrast?',
    '2. shotVarietyAndRhythm (0-25): Do shot sizes (Wide/Medium/Close-Up/Macro), camera moves, and cut timings vary purposefully across the timeline?',
    '3. dnaGearAndShootability (0-20): Are cameraAndFraming and notesOrDeliverable concretely shootable by a solo/small creator with realistic lenses, angles, and edit tips?',
    '4. transitionAndAudioSync (0-15): Does every shot include intentional cut triggers, match-cuts, ambient foley SFX, or music beat-sync cues?',
    '5. lightingAndMoodCoherence (0-15): Do actionAndLighting cues maintain cohesive color/lighting mood from Shot 01 through the final frame?',
    '',
    'SHOT LIST JSON:',
    JSON.stringify(
      params.timeline.map((b, i) => ({
        shot: i + 1,
        label: b.section ?? b.label ?? `Shot ${i + 1}`,
        timeSegment: b.timeSegment ?? '',
        cameraAndFraming: b.cameraAndFraming ?? b.visualCue ?? '',
        actionAndLighting: b.actionAndLighting ?? '',
        audioOrCutCue: b.audioOrCutCue ?? '',
        onScreenText: b.onScreenText ?? '',
        spokenText: b.spokenScript ?? b.spokenText ?? '',
        notesOrDeliverable: b.notesOrDeliverable ?? '',
      }))
    ),
    '',
    'Return ONLY JSON matching:',
    '{ "openingVisualHook": 0-25, "shotVarietyAndRhythm": 0-25, "dnaGearAndShootability": 0-20, "transitionAndAudioSync": 0-15, "lightingAndMoodCoherence": 0-15, "violations": [{ "beatIndex": 1, "code": "...", "severity": "high|medium|low", "issue": "...", "concreteFix": "..." }] }',
  ]
    .filter(Boolean)
    .join('\n');

  return { systemInstruction, prompt };
}

export function normalizeVisualBreakdownFromAi(
  raw: Record<string, unknown>
): ScriptVisualCriticBreakdown {
  const clamp = (val: unknown, max: number, fb: number) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fb;
    return Math.max(0, Math.min(max, Math.round(n)));
  };
  return {
    openingVisualHook: clamp(raw.openingVisualHook, 25, 20),
    shotVarietyAndRhythm: clamp(raw.shotVarietyAndRhythm, 25, 20),
    dnaGearAndShootability: clamp(raw.dnaGearAndShootability, 20, 16),
    transitionAndAudioSync: clamp(raw.transitionAndAudioSync, 15, 12),
    lightingAndMoodCoherence: clamp(raw.lightingAndMoodCoherence, 15, 12),
  };
}

export function buildVisualShotListRevisionPrompt(params: {
  timeline: Array<{
    section?: string;
    label?: string;
    timeSegment?: string;
    cameraAndFraming?: string;
    actionAndLighting?: string;
    visualCue?: string;
    audioOrCutCue?: string;
    onScreenText?: string;
    spokenScript?: string;
    spokenText?: string;
    notesOrDeliverable?: string;
    deliveryNote?: string;
  }>;
  audioMode: CinematicAudioMode;
  initialScore: number;
  violations: ScriptCriticViolation[];
}): { systemInstruction: string; prompt: string } {
  const cleanMode = normalizeCinematicAudioMode(params.audioMode);
  const silentRule =
    cleanMode === 'short_vo'
      ? 'Keep any spokenText sparse and poetic; focus repairs on visual framing, lighting, transitions, and shootability.'
      : `STRICT SILENT RULE (${cleanMode}): spokenText MUST be "" on EVERY SINGLE SHOT.`;

  const systemInstruction = `You are performing ONE surgical DP/Editor repair pass on a Cinematic B-Roll Shot List. Fix ONLY the specific shots and visual issues flagged by the Critic while keeping passing shots and total runtime intact. ${silentRule} Return ONLY valid JSON.`;

  const prompt = [
    `VISUAL CRITIC VIOLATIONS TO FIX SURGICALLY (Score was ${params.initialScore}/100):`,
    ...params.violations.map(
      (v, i) => `${i + 1}. [Shot ${v.beatIndex || 'All'} | ${v.code}] ${v.issue} -> FIX: ${v.concreteFix}`
    ),
    '',
    'CURRENT SHOTS JSON:',
    JSON.stringify(
      params.timeline.map((b, i) => ({
        index: i + 1,
        label: b.section ?? b.label ?? `Shot ${i + 1}`,
        cameraAndFraming: b.cameraAndFraming ?? b.visualCue ?? '',
        actionAndLighting: b.actionAndLighting ?? '',
        visualDirection: b.visualCue ?? '',
        audioOrCutCue: b.audioOrCutCue ?? '',
        onScreenText: b.onScreenText ?? '',
        spokenText: cleanMode === 'short_vo' ? (b.spokenScript ?? b.spokenText ?? '') : '',
        notesOrDeliverable: b.notesOrDeliverable ?? '',
        deliveryNote: b.deliveryNote ?? '',
      }))
    ),
    '',
    'Return ONLY JSON with "beats" array matching exact shot count and order:',
    '{ "beats": [ { "index": 1, "label": "...", "cameraAndFraming": "...", "actionAndLighting": "...", "visualDirection": "...", "audioOrCutCue": "...", "onScreenText": "...", "spokenText": "...", "notesOrDeliverable": "...", "deliveryNote": "..." } ] }',
  ].join('\n');

  return { systemInstruction, prompt };
}

export function resolveServerFormatProfile(formatId?: VideoRadarFormatId | null) {
  return getFormatAdaptProfile(formatId);
}

export function extractExpressFormatInputs(raw: unknown): ExpressFormatInputs | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;
  const sceneSubjectLocation = cleanStr(rec.sceneSubjectLocation, 1000);
  const moodOrStoryBeat = cleanStr(rec.moodOrStoryBeat, 1200);
  const primaryInput = cleanStr(rec.primaryInput, 1000);
  const secondaryInput = cleanStr(rec.secondaryInput, 1200);
  const audioMode = rec.audioMode ? normalizeCinematicAudioMode(rec.audioMode) : undefined;
  const voTone = rec.voTone ? normalizeVoiceoverToneMode(rec.voTone) : undefined;
  const revealMode = rec.revealMode ? normalizeBeforeAfterRevealMode(rec.revealMode) : undefined;
  const povStyle = rec.povStyle ? normalizePovStyleMode(rec.povStyle) : undefined;
  const storyMode = rec.storyMode ? normalizeStorytellingMode(rec.storyMode) : undefined;
  const tutorialMode = rec.tutorialMode ? normalizeTutorialMode(rec.tutorialMode) : undefined;
  const listMode = rec.listMode ? normalizeListicleMode(rec.listMode) : undefined;
  const comparisonMode = rec.comparisonMode
    ? normalizeComparisonMode(rec.comparisonMode)
    : undefined;
  const interviewMode = rec.interviewMode
    ? normalizeInterviewMode(rec.interviewMode)
    : undefined;
  const skitMode = rec.skitMode ? normalizeSkitMode(rec.skitMode) : undefined;
  if (
    !sceneSubjectLocation &&
    !moodOrStoryBeat &&
    !primaryInput &&
    !secondaryInput &&
    !audioMode &&
    !voTone &&
    !revealMode &&
    !povStyle &&
    !storyMode &&
    !tutorialMode &&
    !listMode &&
    !comparisonMode &&
    !interviewMode &&
    !skitMode
  ) {
    return undefined;
  }
  return {
    ...(sceneSubjectLocation ? { sceneSubjectLocation } : {}),
    ...(moodOrStoryBeat ? { moodOrStoryBeat } : {}),
    ...(primaryInput ? { primaryInput } : {}),
    ...(secondaryInput ? { secondaryInput } : {}),
    ...(audioMode ? { audioMode } : {}),
    ...(voTone ? { voTone } : {}),
    ...(revealMode ? { revealMode } : {}),
    ...(povStyle ? { povStyle } : {}),
    ...(storyMode ? { storyMode } : {}),
    ...(tutorialMode ? { tutorialMode } : {}),
    ...(listMode ? { listMode } : {}),
    ...(comparisonMode ? { comparisonMode } : {}),
    ...(interviewMode ? { interviewMode } : {}),
    ...(skitMode ? { skitMode } : {}),
  };
}

// =============================================================================
// SPRINT C2 — DEEP FORMAT PACK 1: voiceover_broll, before_after, pov_day_in_life
// =============================================================================

export interface BuildDeepFormatPromptBaseParams {
  brainCtx: CreatorBrainContext;
  rawCreatorDna?: Record<string, unknown> | null;
  referenceReel?: BriefReferenceReelInput | null;
  visualBlueprint?: ReelVisualBlueprint | null;
  structureContract?: StructureContract | null;
  primaryInput: string;
  secondaryInput?: string;
  shootStyle: string;
  targetDurationSec: number;
  videoGoal?: string;
  referenceCtaDirective?: string;
}

function buildVisualBlueprintPromptBlock(
  visualBlueprint: ReelVisualBlueprint | null | undefined,
  fallbackCadenceNote: string
): string {
  if (!visualBlueprint) {
    return [
      'REFERENCE VISUAL RHYTHM GUIDANCE (NO DIRECT VIDEO FRAMES AVAILABLE):',
      fallbackCadenceNote,
    ].join('\n');
  }
  return [
    'REFERENCE REEL VISUAL BLUEPRINT (DIRECTLY INSPECTED FROM VIDEO FRAMES):',
    `- Observed Shot Count: ~${visualBlueprint.shotCountEst} shots`,
    `- Dominant Framing & Shot Sizes: ${visualBlueprint.dominantFraming}`,
    `- Camera Motion Style: ${visualBlueprint.cameraMotionStyle}`,
    `- Lighting & Color Mood: ${visualBlueprint.lightingAndColorMood}`,
    `- Average Cut Cadence: ~${visualBlueprint.cutCadenceSec}s per cut`,
    `- On-Screen Text Pattern: ${visualBlueprint.onScreenTextStyle}`,
    `- Audio / Sound Design Style: ${visualBlueprint.audioStyle}`,
    'MIRROR this exact visual rhythm, framing contrast, and cut cadence while filming the creator\'s original scenes.',
  ].join('\n');
}

function buildStructureContractPromptBlock(
  structureContract?: StructureContract | null
): string {
  if (!structureContract) return '';
  return [
    `REFERENCE PACING ARC: ${structureContract.structureName}`,
    `OPENING HOOK RULE: ${structureContract.beat1HookRule}`,
    ...(Array.isArray(structureContract.beatPlan) && structureContract.beatPlan.length > 0
      ? [
          'REFERENCE BEAT PROGRESSION:',
          ...structureContract.beatPlan.map(
            (b, idx) => `  ${idx + 1}. ${b.label}: ${b.structuralJob}`
          ),
        ]
      : []),
  ].join('\n');
}

/**
 * Stage 1 Prompt Builder: `voiceover_broll` (Hybrid Storyboard).
 * Core Rule — Visual-to-VO Counterpoint: never talking-to-camera, never lazy literalism.
 */
export function buildVoiceoverBrollPrompt(
  params: BuildDeepFormatPromptBaseParams & { voTone: VoiceoverToneMode }
): string {
  const {
    brainCtx,
    rawCreatorDna,
    referenceReel,
    visualBlueprint,
    structureContract,
    primaryInput,
    secondaryInput,
    voTone,
    shootStyle,
    targetDurationSec,
    videoGoal,
    referenceCtaDirective,
  } = params;

  const cleanTone = normalizeVoiceoverToneMode(voTone);
  const gearBlock = extractCreatorGearSummary(brainCtx, rawCreatorDna);
  const tabooWords = Array.isArray(brainCtx.dna.tabooWords) ? brainCtx.dna.tabooWords : [];
  const targetWords = Math.round(targetDurationSec * 2.4);
  const minWords = Math.max(20, Math.round(targetWords * 0.8));
  const maxWords = Math.round(targetWords * 1.18);
  const desiredBeats = Math.max(4, Math.min(8, structureContract?.beatPlan?.length || Math.round(targetDurationSec / 6)));
  const refHandle = cleanStr(referenceReel?.creatorHandle || '', 80).replace(/^@+/, '');

  const toneDirective =
    cleanTone === 'tactical_essay'
      ? 'VOICEOVER TONE: TACTICAL ESSAY — Sharp, structured insight with crisp sentence cadence, zero fluff, concrete takeaways paired against real craft/process footage.'
      : cleanTone === 'story_narration'
        ? 'VOICEOVER TONE: STORY NARRATION — Unfolding personal narrative arc with tension, turning point, and quiet resonance paired against evocative lifestyle/process shots.'
        : 'VOICEOVER TONE: RAW REFLECTION — Grounded, honest internal voice like a late-night voice memo to a close friend; zero guru preachiness, zero cliché motivational slogans.';

  const visualBlock = buildVisualBlueprintPromptBlock(
    visualBlueprint,
    `- Pair continuous physical process B-roll across ~${desiredBeats} visual-to-VO beats with varied shot sizes (wide room establishing -> close-up hands/craft detail -> over-the-shoulder motion -> moody hero close).`
  );
  const structureBlock = buildStructureContractPromptBlock(structureContract);

  return [
    'You are an award-winning Commercial Director and Voiceover Essay Writer creating a shootable VOICEOVER + B-ROLL HYBRID STORYBOARD.',
    '',
    'NON-NEGOTIABLE CORE RULE — VISUAL-TO-VO COUNTERPOINT:',
    '- NEVER write talking-to-camera stage directions ("look into the lens", "eye contact with camera", "sit down talking head"). This is 100% off-camera voiceover laid over continuous physical B-roll.',
    '- NEVER write lazy "say-dog, see-dog" narration where the voiceover literally describes what the hands are doing ("Now I am pouring coffee into the mug"). Instead, let the voiceover carry the reflection/lesson/story while the B-roll shows tactile physical life unfolding underneath as visual counterpoint.',
    `- SPOKEN WORD BUDGET: Write ${minWords}–${maxWords} total spoken words across ${desiredBeats} beats (~${targetWords} words at ~2.4 spoken words/sec for ${targetDurationSec}s). Every beat MUST have real spokenText.`,
    '',
    toneDirective,
    '',
    'CREATOR IDENTITY & PRODUCTION GEAR DNA:',
    `- Primary Niche: ${brainCtx.dna.primaryNiche || 'Creator Storytelling'}`,
    `- Voice & Tone: ${brainCtx.dna.toneOfVoice || 'Grounded, candid, conversational'}`,
    gearBlock,
    tabooWords.length > 0 ? `- FORBIDDEN TABOO WORDS: ${tabooWords.join(', ')}` : '',
    '',
    'USER BRIEF:',
    `- Voiceover Topic / Reflection: ${primaryInput}`,
    secondaryInput
      ? `- Physical Activity / B-Roll Underneath: ${secondaryInput}`
      : '- Physical Activity / B-Roll Underneath: Grounded solo creator process / tactile daily craft footage matching Creator DNA.',
    `- Visual Shoot Approach: ${shootStyle}`,
    `- Target Runtime: ~${targetDurationSec} seconds (~${desiredBeats} beats)`,
    videoGoal && videoGoal !== 'match_reference_cta' ? `- Video Goal: ${videoGoal}` : '',
    referenceCtaDirective ? `- Closing Cue: ${referenceCtaDirective}` : '',
    '',
    visualBlock,
    structureBlock ? `\n${structureBlock}` : '',
    '',
    'AUDIO MIX, ON-SCREEN TEXT & REQUIRED JSON FIELDS:',
    '- Beat 1 MUST hook simultaneously through a scroll-stopping opening B-roll frame AND a tension-filled opening voiceover line in the first 3 seconds.',
    '- For EACH beat object in "beats":',
    '  * label: Crisp beat title (e.g., "01 — Opening Counterpoint", "02 — The Quiet Friction", "03 — The Shift", "04 — Landing").',
    '  * startSec / endSec: Contiguous timestamps summing cleanly to the target runtime.',
    '  * spokenText: Verbatim off-camera voiceover line paced naturally (~2.3–2.5 words/sec). Zero dead AI clichés.',
    '  * cameraAndFraming: Specific B-roll shot size + focal length/lens feel from Creator DNA + camera movement (NEVER talking-head/eye-contact-to-lens!).',
    '  * actionAndLighting: Exact physical subject action unfolding in frame + practical/natural lighting & color mood.',
    '  * visualDirection: Concise 1-line director summary combining framing & action.',
    '  * audioOrCutCue: Explicit ambient sound bed / diegetic foley tucked under the VO (e.g., "Low kettle hum + rain on window ducked -18dB under VO; J-cut on breath") plus cut transition.',
    '  * onScreenText: Minimal 2–5 word anchor phrase on hook/key pivot beats (leave transitional beats "" rather than wall-to-wall captions).',
    '  * notesOrDeliverable: Practical B-roll shooting or VO recording tip (e.g., "Record VO close to mic in quiet room; shoot B-roll 60fps handheld").',
    '  * deliveryNote: Voiceover vocal pacing/cadence cue (e.g., "Unrushed, warm low register, 0.4s pause before final clause").',
    '- studioSetup.framingLighting: B-roll lighting/lens setup + VO mic/room recording checklist.',
    '- studioSetup.bRollNeeded: List of tactile B-roll coverage shots & room-tone/foley clips to capture.',
    '- activeOnScreenHook: Crisp 2–6 word opening on-screen anchor.',
    '- hookAlternatives: 3 distinct alternative opening VO + visual hook angles.',
    '- socialCaption: Authentic, grounded caption matching the voiceover tone (zero reference creator leaks).',
    refHandle ? `- NEVER mention "@${refHandle}" or copy verbatim phrases from the reference creator.` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Stage 1 Prompt Builder: `before_after` (Transformation Reveal).
 * Core Rule — Contrast Arc & Locked Continuity.
 */
export function buildBeforeAfterPrompt(
  params: BuildDeepFormatPromptBaseParams & { revealMode: BeforeAfterRevealMode }
): string {
  const {
    brainCtx,
    rawCreatorDna,
    referenceReel,
    visualBlueprint,
    structureContract,
    primaryInput,
    secondaryInput,
    revealMode,
    shootStyle,
    targetDurationSec,
    videoGoal,
    referenceCtaDirective,
  } = params;

  const cleanMode = normalizeBeforeAfterRevealMode(revealMode);
  const isSilent = cleanMode !== 'narrated_vo';
  const gearBlock = extractCreatorGearSummary(brainCtx, rawCreatorDna);
  const tabooWords = Array.isArray(brainCtx.dna.tabooWords) ? brainCtx.dna.tabooWords : [];
  const desiredBeats = isSilent
    ? Math.max(4, Math.min(9, visualBlueprint?.shotCountEst || Math.round(targetDurationSec / 3)))
    : Math.max(4, Math.min(7, structureContract?.beatPlan?.length || Math.round(targetDurationSec / 6)));
  const targetWords = Math.round(targetDurationSec * 2.4);
  const refHandle = cleanStr(referenceReel?.creatorHandle || '', 80).replace(/^@+/, '');

  const modeRules =
    cleanMode === 'visual_reveal'
      ? [
          'REVEAL MODE: VISUAL REVEAL (MUSIC + TEXT ONLY — STRICTLY SILENT)',
          '- spokenText MUST be an EMPTY STRING ("") on EVERY SINGLE BEAT. NEVER invent spoken dialogue or monologue.',
          '- Use crisp 2–5 word onScreenText labels ("RAW S-LOG", "STEP 1: CONTRAST", "FINAL GRADE") to anchor the Before -> Process -> After contrast.',
          '- Put exact music beat-drops, risers, snap/whoosh SFX, and match-cut transition timing in audioOrCutCue.',
        ].join('\n')
      : cleanMode === 'split_comparison'
        ? [
            'REVEAL MODE: RAW SPLIT COMPARISON (STRICTLY SILENT — SIDE-BY-SIDE / WIPE)',
            '- spokenText MUST be an EMPTY STRING ("") on EVERY SINGLE BEAT. NEVER invent spoken dialogue.',
            '- Specify exact split-frame or horizontal wipe alignment in cameraAndFraming and actionAndLighting so the viewer compares Before vs After cleanly.',
            '- Use ultra-clean labels ("BEFORE" / "AFTER" / tweak callouts) in onScreenText and crisp audio risers/hits in audioOrCutCue.',
          ].join('\n')
        : [
            'REVEAL MODE: NARRATED TRANSFORMATION (VOICEOVER + B-ROLL)',
            `- Write concise, tight off-camera voiceover (~${Math.round(targetWords * 0.8)}–${Math.round(targetWords * 1.15)} words total across ${desiredBeats} beats) walking through the Before flaw, the exact turning-point tweak, and the After payoff.`,
            '- Every beat MUST still include locked framing/match-cut continuity in cameraAndFraming and raw-vs-transformed lighting/visual shift in actionAndLighting.',
          ].join('\n');

  const visualBlock = buildVisualBlueprintPromptBlock(
    visualBlueprint,
    `- Pace ~${desiredBeats} beats across ~${targetDurationSec}s with an unmistakable Before -> Turning Point / Process -> After Reveal crescendo.`
  );
  const structureBlock = buildStructureContractPromptBlock(structureContract);

  return [
    'You are a Senior Commercial DP and Short-Form Editor creating a shootable BEFORE / AFTER TRANSFORMATION production plan.',
    '',
    'NON-NEGOTIABLE CORE RULE — CONTRAST ARC & LOCKED CONTINUITY:',
    '- Structure beats explicitly around a complete transformation arc matching the reference energy: EITHER (A) Payoff-Tease Hook -> Raw Before -> Process / Turning Point(s) -> Matched After Reveal, OR (B) Brutal Raw Before Hook -> Process / Turning Point(s) -> Dramatic After Reveal.',
    '- NEVER skip any stage of the transformation: the timeline MUST clearly label and show the BEFORE state, the TURNING POINT / PROCESS tweak, and the AFTER REVEAL payoff.',
    '- Explicitly specify camera/framing lock or match-cut alignment in cameraAndFraming (e.g., locked tripod horizon, identical 35mm subject distance, whip-pan wipe match-cut).',
    '- Explicitly specify the raw-vs-transformed lighting, color, or environment shift in actionAndLighting.',
    '- Put practical execution continuity tips in notesOrDeliverable (e.g., "Lock manual exposure & Kelvin WB before touching lights", "Mark tripod legs with tape for exact match-cut overlay").',
    '',
    modeRules,
    '',
    'CREATOR IDENTITY & PRODUCTION GEAR DNA:',
    `- Primary Niche: ${brainCtx.dna.primaryNiche || 'Visual Craft & Production'}`,
    `- Voice & Aesthetic: ${brainCtx.dna.toneOfVoice || 'Clean, tactile, visual-first'}`,
    gearBlock,
    tabooWords.length > 0 ? `- FORBIDDEN TABOO WORDS: ${tabooWords.join(', ')}` : '',
    '',
    'USER TRANSFORMATION BRIEF:',
    `- Before vs. After Transformation: ${primaryInput}`,
    secondaryInput
      ? `- Key Steps, Tools, or Timeframe: ${secondaryInput}`
      : '- Key Steps, Tools, or Timeframe: Show concrete, visually verifiable steps bridging Before to After.',
    `- Transition / Shoot Approach: ${shootStyle}`,
    `- Target Runtime: ~${targetDurationSec} seconds (~${desiredBeats} beats)`,
    videoGoal && videoGoal !== 'match_reference_cta' ? `- Video Goal: ${videoGoal}` : '',
    referenceCtaDirective ? `- Closing Cue: ${referenceCtaDirective}` : '',
    '',
    visualBlock,
    structureBlock ? `\n${structureBlock}` : '',
    '',
    'REQUIRED JSON STRUCTURE:',
    '- For EACH beat object in "beats":',
    '  * label: Explicit transformation stage title (e.g., "Shot 01 — Raw Before State", "Shot 02 — Key Lighting / Process Tweak", "Shot 03 — Match-Cut Transition", "Shot 04 — Final After Reveal").',
    '  * startSec / endSec: Realistic timestamps summing cleanly to target runtime.',
    '  * cameraAndFraming: Exact shot size, lens feel, and camera lock / match-cut alignment.',
    '  * actionAndLighting: Exact raw-vs-graded or before-vs-after visual & lighting shift.',
    '  * visualDirection: Concise 1-line summary of the transformation visual.',
    '  * audioOrCutCue: Exact riser, snap/whoosh SFX, beat-drop reveal hit, or match-cut edit trigger.',
    '  * notesOrDeliverable: Practical continuity / exposure-lock / edit-bay alignment tip.',
    '  * deliveryNote: Visual timing/reveal hold note (or vocal cadence note if narrated_vo).',
    '  * onScreenText & spokenText: Strictly obey the REVEAL MODE rules above.',
    '- studioSetup.framingLighting: Camera lock, white-balance/exposure continuity & lighting setup checklist.',
    '- studioSetup.bRollNeeded: Before plate, process close-ups, transition pass, and clean After hero hold.',
    '- activeOnScreenHook: Crisp 2–6 word transformation hook title.',
    '- hookAlternatives: 3 distinct alternative transformation visual/text hooks.',
    '- socialCaption: Grounded caption explaining the transformation clearly (zero reference creator leaks).',
    refHandle ? `- NEVER mention "@${refHandle}" or copy verbatim phrases from the reference creator.` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Stage 1 Prompt Builder: `pov_day_in_life` (POV / Day in the Life).
 * Core Rule — Mid-Action Immersion & Diegetic Sound; strictly bans cliché DITL intros.
 */
export function buildPovDayInLifePrompt(
  params: BuildDeepFormatPromptBaseParams & { povStyle: PovStyleMode }
): string {
  const {
    brainCtx,
    rawCreatorDna,
    referenceReel,
    visualBlueprint,
    structureContract,
    primaryInput,
    secondaryInput,
    povStyle,
    shootStyle,
    targetDurationSec,
    videoGoal,
    referenceCtaDirective,
  } = params;

  const cleanStyle = normalizePovStyleMode(povStyle);
  const isSilent = cleanStyle !== 'candid_vo';
  const gearBlock = extractCreatorGearSummary(brainCtx, rawCreatorDna);
  const tabooWords = Array.isArray(brainCtx.dna.tabooWords) ? brainCtx.dna.tabooWords : [];
  const desiredBeats = isSilent
    ? Math.max(5, Math.min(10, visualBlueprint?.shotCountEst || Math.round(targetDurationSec / 3)))
    : Math.max(4, Math.min(8, structureContract?.beatPlan?.length || Math.round(targetDurationSec / 6)));
  const targetWords = Math.round(targetDurationSec * 2.3);
  const refHandle = cleanStr(referenceReel?.creatorHandle || '', 80).replace(/^@+/, '');

  const styleRules =
    cleanStyle === 'asmr_text'
      ? [
          'POV STYLE: ASMR / AMBIENT + MINIMAL TEXT (STRICTLY SILENT — ZERO SPOKEN DIALOGUE)',
          '- spokenText MUST be an EMPTY STRING ("") on EVERY SINGLE BEAT. NEVER invent spoken dialogue or narration.',
          '- Put rich diegetic/ambient sound textures in EVERY beat\'s audioOrCutCue (footsteps on wet concrete, kettle click, zipper pull, keyboard clack, door latch, gym plates clanking).',
          '- Use minimal, honest, lower-case or understated onScreenText captions (2–7 words on key beats; let pure ambient beats breathe with "").',
        ].join('\n')
      : cleanStyle === 'pov_action'
        ? [
            'POV STYLE: FIRST-PERSON POV ACTION (STRICTLY SILENT — PURE PHYSICAL IMMERSION)',
            '- spokenText MUST be an EMPTY STRING ("") on EVERY SINGLE BEAT. NEVER invent spoken narration.',
            '- Frame shots strictly from authentic first-person POV perspective (chest/glasses/handheld eye-level hands-in-frame) with continuous live ambient SFX in audioOrCutCue.',
            '- Keep onScreenText ultra-sparse (at most 1 short POV framing line on Beat 1, "" on action cuts).',
          ].join('\n')
        : [
            'POV STYLE: CANDID VO VLOG (FIRST-PERSON FOOTAGE + SHORT CANDID VOICEOVER)',
            `- Write unfiltered, concise candid thoughts in spokenText (~${Math.round(targetWords * 0.78)}–${Math.round(targetWords * 1.15)} words total across ${desiredBeats} beats) like a real behind-the-scenes voice note.`,
            '- STILL preserve rich diegetic ambient sound underneath the VO in audioOrCutCue and authentic POV/placed-camera framing in cameraAndFraming.',
          ].join('\n');

  const visualBlock = buildVisualBlueprintPromptBlock(
    visualBlueprint,
    `- Pace ~${desiredBeats} chronological scene beats across ~${targetDurationSec}s with varied angles (first-person hands POV, placed tripod wide, tight tactile detail, transition doorway/commute cut).`
  );
  const structureBlock = buildStructureContractPromptBlock(structureContract);

  return [
    'You are a Documentary Director & Short-Form Editor creating an immersive, unpolished-authentic POV / DAY-IN-THE-LIFE STORYBOARD.',
    '',
    'NON-NEGOTIABLE CORE RULES — MID-ACTION IMMERSION & DIEGETIC SOUND:',
    '- Beat 1 MUST drop straight into physical motion, tactile texture, or quiet tension within the first 2 seconds.',
    '- STRICTLY BANNED CLICHÉ INTROS (INSTANT FAIL): NEVER write "Hey guys", "Welcome to my day in the life", "Spend the day with me", or "Come with me to..." anywhere in Beat 1 spokenText, onScreenText, or labels!',
    '- CHRONOLOGICAL REALISM: Use natural relative moment labels ("Before the Shift", "Mid-Shift Friction", "After-Hours Setup", "Final Rep"). NEVER fabricate hyper-specific clock times like "5:17 AM" or "9:43 PM" unless the user explicitly wrote those exact times in their brief!',
    '- DIEGETIC AUDIO PRIORITY: Every beat MUST specify concrete real-world sound texture in audioOrCutCue (footsteps, kettle boil, latch click, bag drop, chair scrape, train rumble).',
    '',
    styleRules,
    '',
    'CREATOR IDENTITY & PRODUCTION GEAR DNA:',
    `- Primary Niche: ${brainCtx.dna.primaryNiche || 'Creator Routine & Craft'}`,
    `- Voice & Vibe: ${brainCtx.dna.toneOfVoice || 'Unfiltered, grounded, human'}`,
    gearBlock,
    tabooWords.length > 0 ? `- FORBIDDEN TABOO WORDS: ${tabooWords.join(', ')}` : '',
    '',
    'USER ROUTINE / POV BRIEF:',
    `- Day / Routine / POV Moment: ${primaryInput}`,
    secondaryInput
      ? `- Honest Tension, Goal, or Takeaway: ${secondaryInput}`
      : '- Honest Tension, Goal, or Takeaway: Keep it grounded and unglamorous — let quiet effort speak for itself.',
    `- Camera / POV Approach: ${shootStyle}`,
    `- Target Runtime: ~${targetDurationSec} seconds (~${desiredBeats} scene beats)`,
    videoGoal && videoGoal !== 'match_reference_cta' ? `- Video Goal: ${videoGoal}` : '',
    referenceCtaDirective ? `- Closing Cue: ${referenceCtaDirective}` : '',
    '',
    visualBlock,
    structureBlock ? `\n${structureBlock}` : '',
    '',
    'REQUIRED JSON STRUCTURE:',
    '- For EACH beat object in "beats":',
    '  * label: Relative chronological scene label (e.g., "Scene 01 — Doorway Exit", "Scene 02 — Quiet Commute", "Scene 03 — Post-Shift Desk Setup", "Scene 04 — Lights Out").',
    '  * startSec / endSec: Realistic scene timings summing cleanly to target runtime.',
    '  * cameraAndFraming: Authentic POV / placed-camera angle + lens feel grounded in Creator DNA (POV glasses, chest-mount, handheld eye-level, locked corner tripod).',
    '  * actionAndLighting: Exact unglamorous physical action + available natural/practical lighting.',
    '  * visualDirection: Concise 1-line summary of the POV scene.',
    '  * audioOrCutCue: Specific diegetic/ambient SFX + cut trigger (e.g., "Sharp mug clink + low fridge hum; L-cut into footsteps").',
    '  * notesOrDeliverable: Practical solo-shoot tip (e.g., "Set phone/camera on shelf before entering frame; capture 3s clean room tone for SFX bridge").',
    '  * deliveryNote: Scene pacing/rhythm cue (or candid vocal cue if candid_vo).',
    '  * onScreenText & spokenText: Strictly obey the POV STYLE rules above.',
    '- studioSetup.framingLighting: Fast solo POV rig / placed-camera workflow & natural light notes.',
    '- studioSetup.bRollNeeded: Transitional movement clips & ambient foley sound captures.',
    '- activeOnScreenHook: Crisp, authentic 2–6 word mid-action hook line (ZERO "spend the day with me" clichés!).',
    '- hookAlternatives: 3 distinct authentic mid-action POV opening ideas.',
    '- socialCaption: Understated, human caption matching the mood (zero reference creator leaks).',
    refHandle ? `- NEVER mention "@${refHandle}" or copy verbatim phrases from the reference creator.` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Stage 1 Prompt Builder: `storytelling_minidoc` (Mini-Doc / Storytime / Case Study).
 * Core Rule — In Medias Res Tension Arc + Visual Receipts & Sound Shifts.
 */
export function buildStorytellingMinidocPrompt(
  params: BuildDeepFormatPromptBaseParams & { storyMode: StorytellingMode }
): string {
  const {
    brainCtx,
    rawCreatorDna,
    referenceReel,
    visualBlueprint,
    structureContract,
    primaryInput,
    secondaryInput,
    storyMode,
    shootStyle,
    targetDurationSec,
    videoGoal,
    referenceCtaDirective,
  } = params;

  const cleanMode = normalizeStorytellingMode(storyMode);
  const gearBlock = extractCreatorGearSummary(brainCtx, rawCreatorDna);
  const tabooWords = Array.isArray(brainCtx.dna.tabooWords) ? brainCtx.dna.tabooWords : [];
  const targetWords = Math.round(targetDurationSec * 2.45);
  const minWords = Math.max(24, Math.round(targetWords * 0.8));
  const maxWords = Math.round(targetWords * 1.18);
  const desiredBeats = Math.max(
    5,
    Math.min(8, structureContract?.beatPlan?.length || Math.round(targetDurationSec / 6.5))
  );
  const refHandle = cleanStr(referenceReel?.creatorHandle || '', 80).replace(/^@+/, '');

  const modeDirective =
    cleanMode === 'direct_storytime'
      ? 'STORYTELLING STYLE: CAMERA STORYTIME + VISUAL RECEIPTS — Direct, candid storytelling to camera interrupted sharply at every beat by real visual receipts (screenshots, archival clips, location cutaways) and sound drops.'
      : cleanMode === 'case_study'
        ? 'STORYTELLING STYLE: CASE STUDY BREAKDOWN — Tight documentary narrative dissecting what went wrong, the exact strategic pivot, and verifiable visual/screen receipts.'
        : 'STORYTELLING STYLE: MINI-DOC (VO + VISUALS) — Cinematic off-camera documentary narration layered over archival clips, re-enactment B-roll, visual proof receipts, and intentional music tension shifts.';

  const visualBlock = buildVisualBlueprintPromptBlock(
    visualBlueprint,
    `- Pace ~${desiredBeats} narrative beats across ~${targetDurationSec}s combining evocative B-roll, visual receipts/proof cutaways, and deliberate framing shifts at each emotional turn.`
  );
  const structureBlock = buildStructureContractPromptBlock(structureContract);

  return [
    'You are an award-winning Short-Form Documentary Director & Story Producer creating a shootable STORYTELLING / MINI-DOC HYBRID STORYBOARD.',
    '',
    'NON-NEGOTIABLE CORE RULE — IN MEDIAS RES TENSION ARC:',
    '- Beat 1 MUST drop straight into mid-conflict, high-stakes tension, or an unexpected paradox in the first 3 seconds.',
    '- STRICTLY BANNED THROAT-CLEARING OPENERS (INSTANT FAIL): NEVER write "Let me tell you a story", "Storytime guys", "Storytime!", "Welcome back guys", "So back in...", or "So basically..." anywhere in Beat 1!',
    '- Follow a tight 5-part narrative arc across the timeline: (1) Tension Hook -> (2) Baseline & Stakes -> (3) Escalation / Friction -> (4) Turning Point / Twist -> (5) Grounded Resolution + Reference-Aligned Close.',
    `- SPOKEN WORD BUDGET: Write ${minWords}–${maxWords} total spoken words across ${desiredBeats} beats (~2.3–2.6 spoken words/sec for ${targetDurationSec}s). Every beat MUST include natural, human spokenText.`,
    '',
    'VISUAL RECEIPTS & SOUND SHIFTS (MANDATORY):',
    '- Every beat MUST pair spoken storytelling with specific visual proof, archival clips, or re-enactment framing in cameraAndFraming + actionAndLighting tailored to Creator DNA gear.',
    '- Every beat MUST specify explicit audio/music tension shifts in audioOrCutCue (e.g., "Low drone swell under stakes", "Music hard-cuts to dead silence on the turning point", "Warm piano chord enters on resolution").',
    '',
    modeDirective,
    '',
    'CREATOR IDENTITY & PRODUCTION GEAR DNA:',
    `- Primary Niche: ${brainCtx.dna.primaryNiche || 'Creator Documentary & Craft'}`,
    `- Voice & Tone: ${brainCtx.dna.toneOfVoice || 'Candid, sharp, grounded'}`,
    gearBlock,
    tabooWords.length > 0 ? `- FORBIDDEN TABOO WORDS: ${tabooWords.join(', ')}` : '',
    '',
    'USER STORY BRIEF:',
    `- Story, Turning Point, or Case Study: ${primaryInput}`,
    secondaryInput
      ? `- Key Plot Twist, Proof, or Lesson Learned: ${secondaryInput}`
      : '- Key Plot Twist, Proof, or Lesson Learned: Anchor the turning point with one concrete, verifiable moment of friction or proof.',
    `- Shoot / Edit Approach: ${shootStyle}`,
    `- Target Runtime: ~${targetDurationSec} seconds (~${desiredBeats} beats)`,
    videoGoal && videoGoal !== 'match_reference_cta' ? `- Video Goal: ${videoGoal}` : '',
    referenceCtaDirective ? `- Closing Cue: ${referenceCtaDirective}` : '',
    '',
    visualBlock,
    structureBlock ? `\n${structureBlock}` : '',
    '',
    'REQUIRED JSON STRUCTURE:',
    '- For EACH beat object in "beats":',
    '  * label: Narrative arc beat title (e.g., "01 — Mid-Conflict Hook", "02 — Stakes & Baseline", "03 — Escalation", "04 — The Turning Point", "05 — Grounded Resolution").',
    '  * startSec / endSec: Proportional spoken-word timestamps summing cleanly to target runtime.',
    '  * spokenText: Verbatim, natural human storytelling line paced at ~2.3–2.6 words/sec.',
    '  * cameraAndFraming: Specific visual receipt, archival cutaway, re-enactment B-roll, or storytime angle tailored to Creator DNA gear.',
    '  * actionAndLighting: Concrete scene action/proof visible in frame + lighting/color shift matching emotional tension.',
    '  * visualDirection: Concise 1-line summary combining framing & visual receipt.',
    '  * audioOrCutCue: Explicit music tension shift, silence drop, SFX accent, and cut transition.',
    '  * onScreenText: Crisp 2–6 word anchor receipt/timestamp/chapter callout on key tension turns ("" on breathing beats).',
    '  * notesOrDeliverable: Practical capture/receipt tip (e.g., "Screen-record analytics clip at 60fps; pull archival phone clip from month 2").',
    '  * deliveryNote: Vocal energy/cadence cue (e.g., "Drop volume slightly on the twist, hold 0.5s beat of silence").',
    '- studioSetup.framingLighting: Documentary filming setup, lighting contrast & audio capture checklist.',
    '- studioSetup.bRollNeeded: Archival clips, visual proof receipts, and re-enactment inserts to collect.',
    '- activeOnScreenHook: Crisp 2–6 word high-tension opening title.',
    '- hookAlternatives: 3 distinct alternative in-medias-res story hooks.',
    '- socialCaption: Grounded documentary caption matching the story payoff (zero reference creator leaks).',
    refHandle ? `- NEVER mention "@${refHandle}" or copy verbatim phrases from the reference creator.` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Stage 1 Prompt Builder: `tutorial_breakdown` (Voiceover Demo / On-Camera Demo / Silent Visual + Text Steps).
 * Core Rule — Result-First Hook & Replicable Atomic Steps.
 */
export function buildTutorialBreakdownPrompt(
  params: BuildDeepFormatPromptBaseParams & { tutorialMode: TutorialMode }
): string {
  const {
    brainCtx,
    rawCreatorDna,
    referenceReel,
    visualBlueprint,
    structureContract,
    primaryInput,
    secondaryInput,
    tutorialMode,
    shootStyle,
    targetDurationSec,
    videoGoal,
    referenceCtaDirective,
  } = params;

  const cleanMode = normalizeTutorialMode(tutorialMode);
  const isSilent = cleanMode === 'silent_text_demo';
  const gearBlock = extractCreatorGearSummary(brainCtx, rawCreatorDna);
  const tabooWords = Array.isArray(brainCtx.dna.tabooWords) ? brainCtx.dna.tabooWords : [];
  const targetWords = Math.round(targetDurationSec * 2.45);
  const minWords = Math.max(20, Math.round(targetWords * 0.78));
  const maxWords = Math.round(targetWords * 1.18);
  const desiredBeats = isSilent
    ? Math.max(4, Math.min(9, visualBlueprint?.shotCountEst || Math.round(targetDurationSec / 3.5)))
    : Math.max(4, Math.min(8, structureContract?.beatPlan?.length || Math.round(targetDurationSec / 6)));
  const refHandle = cleanStr(referenceReel?.creatorHandle || '', 80).replace(/^@+/, '');

  const modeRules =
    cleanMode === 'silent_text_demo'
      ? [
          'TUTORIAL MODE: SILENT VISUAL + TEXT STEPS (STRICTLY SILENT — ZERO SPOKEN DIALOGUE)',
          '- spokenText MUST be an EMPTY STRING ("") on EVERY SINGLE BEAT. NEVER invent spoken dialogue or voiceover.',
          '- Every step beat MUST carry crystal-clear numbered onScreenText (e.g., "STEP 1 · CONTRAST 1.15", "STEP 2 · LIFT -0.04") paired with tight zoom/cursor/hands-on cameraAndFraming and crisp click/pop/beat SFX in audioOrCutCue.',
          '- Pace visual cut timings realistically (startSec/endSec summing to targetDurationSec) so each setting/step stays readable on mobile.',
        ].join('\n')
      : cleanMode === 'camera_demo'
        ? [
            'TUTORIAL MODE: ON-CAMERA DEMO + STEP CUTAWAYS',
            `- Write tight, imperative spoken walkthrough lines (${minWords}–${maxWords} words total across ${desiredBeats} beats, ~2.4 w/s) alternating cleanly between quick on-camera anchor beats and exact visual demonstration cutaways.`,
            '- Pair every spoken step with concrete UI zoom / overhead / hands-on demonstration framing and crisp numbered onScreenText callouts.',
          ].join('\n')
        : [
            'TUTORIAL MODE: VOICEOVER DEMO (STEP-BY-STEP VO + VISUAL DEMO)',
            `- Write crisp, imperative off-camera voiceover instructions (${minWords}–${maxWords} words total across ${desiredBeats} beats, ~2.4 w/s) synced beat-for-beat to screen recordings or hands-on demo footage.`,
            '- Pair every step beat with exact visual crop/zoom framing, physical/UI action, and numbered onScreenText parameter callouts.',
          ].join('\n');

  const visualBlock = buildVisualBlueprintPromptBlock(
    visualBlueprint,
    `- Pace ~${desiredBeats} crisp tutorial beats across ~${targetDurationSec}s: Result-First Contrast Hook -> Replicable Atomic Steps -> Final Result Verification.`
  );
  const structureBlock = buildStructureContractPromptBlock(structureContract);

  return [
    'You are a Master Technical Educator & Short-Form Editor creating a shootable TUTORIAL / BREAKDOWN production plan.',
    '',
    'NON-NEGOTIABLE CORE RULE — RESULT-FIRST HOOK & REPLICABLE ATOMIC STEPS:',
    '- Beat 1 MUST show or state the concrete final outcome OR "broken vs. fixed" contrast within the first 3 seconds.',
    '- STRICTLY BANNED GENERIC TUTORIAL INTROS (INSTANT FAIL): NEVER write "Hey guys, today...", "Today I\'m going to show you...", "In this video we\'re going to learn...", or "Welcome back to another tutorial" anywhere in Beat 1!',
    '- VISUAL-FIRST CLARITY: Every numbered step beat MUST specify the exact visual frame/UI action/hands-on demonstration (cameraAndFraming: screen crop/zoom, overhead macro, close-up; actionAndLighting: exact slider, click, or physical movement; onScreenText: crisp step number + exact setting/value; notesOrDeliverable: capture/recording tip).',
    '',
    modeRules,
    '',
    'CREATOR IDENTITY & PRODUCTION GEAR DNA:',
    `- Primary Niche: ${brainCtx.dna.primaryNiche || 'Technical Craft & Workflow'}`,
    `- Voice & Style: ${brainCtx.dna.toneOfVoice || 'Clear, direct, practical'}`,
    gearBlock,
    tabooWords.length > 0 ? `- FORBIDDEN TABOO WORDS: ${tabooWords.join(', ')}` : '',
    '',
    'USER TUTORIAL BRIEF:',
    `- Exact Skill, Workflow, or Setting: ${primaryInput}`,
    secondaryInput
      ? `- Exact Steps, Values, or Common Mistake to Avoid: ${secondaryInput}`
      : '- Exact Steps, Values, or Common Mistake to Avoid: Break the workflow into concrete, immediately replicable atomic steps.',
    `- Demo / Capture Approach: ${shootStyle}`,
    `- Target Runtime: ~${targetDurationSec} seconds (~${desiredBeats} beats)`,
    videoGoal && videoGoal !== 'match_reference_cta' ? `- Video Goal: ${videoGoal}` : '',
    referenceCtaDirective ? `- Closing Cue: ${referenceCtaDirective}` : '',
    '',
    visualBlock,
    structureBlock ? `\n${structureBlock}` : '',
    '',
    'REQUIRED JSON STRUCTURE:',
    '- For EACH beat object in "beats":',
    '  * label: Explicit tutorial beat title (e.g., "01 — Result-First Hook", "02 — Step 1: Contrast & Pivot", "03 — Step 2: Lift & Shadows", "04 — Final Result Check").',
    '  * startSec / endSec: Clean timestamps summing to target runtime.',
    '  * cameraAndFraming: Exact screen crop/zoom, overhead macro, hands-on close-up, or camera demo framing.',
    '  * actionAndLighting: Exact UI slider/click, physical tool move, and clean lighting/visibility setup.',
    '  * visualDirection: Concise 1-line summary of the demonstrated visual step.',
    '  * audioOrCutCue: Crisp click/pop SFX, zoom-in whoosh, beat cut, or clean VO transition.',
    '  * onScreenText: High-utility step badge + exact setting/value (e.g., "1. CONTRAST 1.15" — readable on mobile).',
    '  * notesOrDeliverable: Practical capture tip (e.g., "Record screen at 150% UI scale so sliders stay legible on vertical 9:16").',
    '  * deliveryNote: Visual hold/readability timing (or crisp vocal delivery note for spoken modes).',
    '  * spokenText: Strictly obey the TUTORIAL MODE rules above.',
    '- studioSetup.framingLighting: Screen capture scale / overhead camera mount & clean lighting checklist.',
    '- studioSetup.bRollNeeded: Before/after result clip, zoomed setting captures, and close-up hands-on inserts.',
    '- activeOnScreenHook: Crisp 2–6 word result-first hook title.',
    '- hookAlternatives: 3 distinct alternative result-first tutorial hooks.',
    '- socialCaption: Saveable reference caption summarizing the steps/settings clearly (zero reference creator leaks).',
    refHandle ? `- NEVER mention "@${refHandle}" or copy verbatim phrases from the reference creator.` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Stage 1 Prompt Builder: `listicle_tips` (Rapid Spoken + B-Roll / Fast Camera Cutaway List / Music + Text Checklist).
 * Core Rule — Quantified Promise + Escalating Momentum + Best Item Last + Zero Filler Transitions.
 */
export function buildListicleTipsPrompt(
  params: BuildDeepFormatPromptBaseParams & { listMode: ListicleMode }
): string {
  const {
    brainCtx,
    rawCreatorDna,
    referenceReel,
    visualBlueprint,
    structureContract,
    primaryInput,
    secondaryInput,
    listMode,
    shootStyle,
    targetDurationSec,
    videoGoal,
    referenceCtaDirective,
  } = params;

  const cleanMode = normalizeListicleMode(listMode);
  const isSilent = cleanMode === 'text_over_visuals';
  const gearBlock = extractCreatorGearSummary(brainCtx, rawCreatorDna);
  const tabooWords = Array.isArray(brainCtx.dna.tabooWords) ? brainCtx.dna.tabooWords : [];

  // Infer promised item count from user input if an explicit small integer (2..7) is present
  const countMatch = `${primaryInput} ${secondaryInput || ''}`.match(
    /\b([2-7])\s+(?:night[\s-]filming\s+|quick\s+|simple\s+|biggest\s+|common\s+|silent\s+|non-negotiable\s+)?(?:tips|mistakes|rules|steps|ways|lessons|things|habits|hacks|settings|swaps|reasons|signs|secrets|upgrades|traps|fixes|errors|tools)\b/i
  );
  const explicitPromisedCount = countMatch ? Number(countMatch[1]) : 3;
  const desiredBeats = explicitPromisedCount + 2; // Beat 1 Quantified Hook + N items + Closing Payoff/CTA (or N items w/ best last)
  const targetWords = Math.round(targetDurationSec * 2.5);
  const minWords = Math.max(20, Math.round(targetWords * 0.78));
  const maxWords = Math.round(targetWords * 1.18);
  const refHandle = cleanStr(referenceReel?.creatorHandle || '', 80).replace(/^@+/, '');

  const modeRules =
    cleanMode === 'text_over_visuals'
      ? [
          'LISTICLE MODE: MUSIC + TEXT CHECKLIST (STRICTLY SILENT — ZERO SPOKEN DIALOGUE)',
          '- spokenText MUST be an EMPTY STRING ("") on EVERY SINGLE BEAT. NEVER invent spoken dialogue.',
          '- Put the quantified hook in Beat 1 onScreenText and a crisp numbered card ("1. ...", "2. ...", "3. ...") on EVERY item beat.',
          '- Pair every numbered item with a distinct visual B-roll angle/reset in cameraAndFraming and a tight beat-drop/pop cut trigger in audioOrCutCue.',
        ].join('\n')
      : cleanMode === 'punchy_camera_list'
        ? [
            'LISTICLE MODE: FAST CAMERA CUTAWAY LIST',
            `- Write punchy, zero-fluff spoken delivery (${minWords}–${maxWords} words total across ${desiredBeats} beats, ~2.5 w/s) jumping sharply between direct camera punches and visual B-roll cutaways on every item.`,
            '- Every numbered item MUST display a crisp numbered onScreenText badge ("1. ...", "2. ...") and a distinct visual/audio reset.',
          ].join('\n')
        : [
            'LISTICLE MODE: RAPID SPOKEN + B-ROLL',
            `- Write rapid, tight spoken voiceover (${minWords}–${maxWords} words total across ${desiredBeats} beats, ~2.5 w/s) paired with fast-cut B-roll resets on every numbered point.`,
            '- Every numbered item MUST display a crisp numbered onScreenText badge ("1. ...", "2. ...") and a distinct framing/angle switch.',
          ].join('\n');

  const visualBlock = buildVisualBlueprintPromptBlock(
    visualBlueprint,
    `- Pace Beat 1 quantified hook (2–3s) -> ${explicitPromisedCount} escalating numbered items with distinct visual pattern-interrupts -> crisp saveable closer.`
  );
  const structureBlock = buildStructureContractPromptBlock(structureContract);

  return [
    'You are a High-Retention Short-Form Strategist & Editor creating a shootable LISTICLE / RAPID TIPS production plan.',
    '',
    'NON-NEGOTIABLE CORE RULES — QUANTIFIED PROMISE, EXACT COUNT & BEST ITEM LAST:',
    `- Beat 1 MUST deliver a sharp quantified hook promising an exact count (e.g., "${explicitPromisedCount} ...") with ZERO warm-up fluff.`,
    `- EXACT COUNT INTEGRITY (INSTANT FAIL ON MISMATCH): If Beat 1 promises N items (e.g., ${explicitPromisedCount}), you MUST output EXACTLY N distinct numbered item beats (labeled "1. ...", "2. ...", ... "${explicitPromisedCount}. ..." in onScreenText AND beat labels) — NEVER promise 3 and deliver 2 or 4!`,
    '- ESCALATING MOMENTUM: Order the items from quick-win -> sharper insight -> HIGHEST-IMPACT / MOST SURPRISING ITEM LAST.',
    '- STRICTLY BANNED FILLER TRANSITIONS (INSTANT FAIL): NEVER write "Without further ado", "Moving on to number two", "Let\'s dive right in", "Number one is...", or "Last but not least"!',
    '- DISTINCT VISUAL RESETS: Every numbered item beat MUST change camera angle / B-roll framing (cameraAndFraming) and include a sharp audio/edit reset (pop SFX, whip-cut, sound punch in audioOrCutCue).',
    '',
    modeRules,
    '',
    'CREATOR IDENTITY & PRODUCTION GEAR DNA:',
    `- Primary Niche: ${brainCtx.dna.primaryNiche || 'Creator Strategy & Craft'}`,
    `- Voice & Energy: ${brainCtx.dna.toneOfVoice || 'Punchy, direct, zero-fluff'}`,
    gearBlock,
    tabooWords.length > 0 ? `- FORBIDDEN TABOO WORDS: ${tabooWords.join(', ')}` : '',
    '',
    'USER LISTICLE BRIEF:',
    `- Tips, Mistakes, or Rules Topic: ${primaryInput}`,
    secondaryInput
      ? `- Specific Items to Include: ${secondaryInput}`
      : `- Specific Items to Include: Craft ${explicitPromisedCount} concrete, non-obvious, immediately actionable items putting the strongest one last.`,
    `- Visual / Delivery Approach: ${shootStyle}`,
    `- Target Runtime: ~${targetDurationSec} seconds (Hook + ${explicitPromisedCount} numbered items + quick closing payoff)`,
    videoGoal && videoGoal !== 'match_reference_cta' ? `- Video Goal: ${videoGoal}` : '',
    referenceCtaDirective ? `- Closing Cue: ${referenceCtaDirective}` : '',
    '',
    visualBlock,
    structureBlock ? `\n${structureBlock}` : '',
    '',
    'REQUIRED JSON STRUCTURE:',
    '- For EACH beat object in "beats":',
    `  * label: Crisp role title ("01 — Quantified Hook", "02 — Item 1: ...", "03 — Item 2: ...", ..., "Item ${explicitPromisedCount} (Best Last)", and optional quick closer).`,
    '  * startSec / endSec: Tight timestamps summing cleanly to target runtime.',
    '  * cameraAndFraming: Distinct framing/angle/B-roll reset per item tailored to Creator DNA gear.',
    '  * actionAndLighting: Concrete visual demonstration of the mistake/tip + crisp lighting.',
    '  * visualDirection: Concise 1-line summary of the item visual.',
    '  * audioOrCutCue: Crisp pop/whoosh/beat-cut pattern interrupt resetting viewer attention on every number.',
    '  * onScreenText: Quantified hook title on Beat 1; explicit numbered badge ("1. ...", "2. ...", "3. ...") on EVERY item beat!',
    '  * notesOrDeliverable: Fast filming/edit tip (e.g., "Hard jump-cut on the number pop; punch in 10% scale on item 3").',
    '  * deliveryNote: Fast punchy pacing note (or hold-time note in silent mode).',
    '  * spokenText: Strictly obey the LISTICLE MODE rules above.',
    '- studioSetup.framingLighting: Fast multi-angle/B-roll setup checklist for snappy cuts.',
    '- studioSetup.bRollNeeded: Distinct visual clips needed for each numbered item.',
    '- activeOnScreenHook: Sharp quantified hook headline.',
    '- hookAlternatives: 3 distinct alternative quantified listicle hooks.',
    '- socialCaption: Concise saveable bullet summary matching the exact item count (zero reference creator leaks).',
    refHandle ? `- NEVER mention "@${refHandle}" or copy verbatim phrases from the reference creator.` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

// =============================================================================
// SPRINT C4 — FINAL FORMAT PACK 3: split_screen_comparison, street_interview, skit_character
// =============================================================================

/**
 * Specialized Stage 1 generator for `split_screen_comparison`:
 * Instant visual contrast Beat 1, explicit split/green-screen geometry, comparative on-screen badges,
 * zero lazy reaction filler, and strict silent compliance in `silent_visual_vs`.
 */
export function buildSplitScreenComparisonPrompt(
  params: BuildDeepFormatPromptBaseParams & { comparisonMode?: ComparisonMode }
): string {
  const {
    brainCtx,
    rawCreatorDna,
    referenceReel,
    visualBlueprint,
    structureContract,
    primaryInput,
    secondaryInput,
    shootStyle,
    targetDurationSec,
    videoGoal,
    referenceCtaDirective,
  } = params;

  const cleanMode = normalizeComparisonMode(params.comparisonMode);
  const isSilent = cleanMode === 'silent_visual_vs';
  const gearBlock = extractCreatorGearSummary(brainCtx, rawCreatorDna);
  const tabooWords = brainCtx.dna.tabooWords || [];
  const refHandle = String(referenceReel?.creatorHandle || '').replace(/^@/, '').trim();
  const desiredBeats = Math.max(4, Math.min(8, Math.round(targetDurationSec / 5.5)));
  const minWords = Math.max(20, Math.round(targetDurationSec * 1.9));
  const maxWords = Math.max(minWords + 18, Math.round(targetDurationSec * 2.55));

  const modeRules = isSilent
    ? [
        'COMPARISON MODE: SILENT VISUAL SPLIT + TEXT (ZERO SPOKEN DIALOGUE)',
        '- spokenText MUST BE "" (empty string) ON EVERY SINGLE BEAT! Zero spoken lines, zero voiceover.',
        '- Every beat MUST communicate the A-vs-B contrast purely through split-frame geometry, physical action, crisp sound cues, and side-by-side onScreenText labels.',
      ].join('\n')
    : cleanMode === 'green_screen_reaction'
      ? [
          'COMPARISON MODE: GREEN-SCREEN REACTION OVERLAY',
          `- Write sharp, specific spoken commentary (${minWords}–${maxWords} words total across ${desiredBeats} beats, ~2.3 w/s) dissecting concrete visual evidence in the background footage.`,
          '- Specify exact creator inset placement (e.g., "Bottom-right creator green-screen cutout over full-frame reference clip") in cameraAndFraming on every beat.',
          '- Strictly FORBIDDEN lazy filler reactions ("Whoa that\'s crazy", "Look at this guys", "Let\'s react to this", "Wait until you see this"). Every line MUST add real analytical value.',
        ].join('\n')
      : [
          'COMPARISON MODE: SIDE-BY-SIDE (X VS Y) WITH SPOKEN VERDICT',
          `- Write tight, incisive spoken commentary (${minWords}–${maxWords} words total across ${desiredBeats} beats, ~2.3 w/s) calling out exact differences visible simultaneously in both halves of the split frame.`,
          '- Specify exact split geometry (e.g., "50/50 top-bottom split screen" or "50/50 left-right A-vs-B frame") in cameraAndFraming across beats.',
        ].join('\n');

  const visualBlock = buildVisualBlueprintPromptBlock(
    visualBlueprint,
    '- Open Beat 1 on an instant side-by-side or green-screen contrast -> escalate 2–3 specific A-vs-B proof tests -> land a clear, surprising verdict or winner.'
  );
  const structureBlock = buildStructureContractPromptBlock(structureContract);

  return [
    'You are a Visual Comparison Director & Short-Form Editor creating a shootable SPLIT-SCREEN / COMPARISON production sheet.',
    '',
    'NON-NEGOTIABLE CORE RULES — INSTANT CONTRAST, SPLIT GEOMETRY & CLEAR VERDICT:',
    '- INSTANT VISUAL CONTRAST (BEAT 1): Beat 1 MUST show or name BOTH sides immediately (A vs B, €0 vs €150, Amateur vs Pro, Reference vs Reality) in the very first frame — ZERO slow throat-clearing setup!',
    '- EXPLICIT SPLIT / GREEN-SCREEN GEOMETRY: Every beat\'s cameraAndFraming MUST explicitly state the frame layout ("Top/Bottom 50-50 split", "Left/Right side-by-side", "Green-screen inset bottom-right", or intentional "Full-screen verdict reveal").',
    '- COMPARATIVE ON-SCREEN LABELS: Use razor-short side-by-side labels in onScreenText (e.g., "LEFT: €0 WINDOW | RIGHT: €150 KEY", "TOP: RAW | BOTTOM: FIXED", "WINNER: LEFT").',
    '- ZERO LAZY REACTION FILLER: NEVER write empty filler like "Whoa that\'s crazy", "Look at this guys", "Let\'s react to this", or "Oh my god look". Every beat must prove a concrete difference.',
    '- CLEAR PAYOFF & VERDICT: The closing beats MUST resolve the comparison with an unmistakable winner, takeaway, or practical rule.',
    '',
    modeRules,
    '',
    'CREATOR IDENTITY & PRODUCTION GEAR DNA:',
    `- Primary Niche: ${brainCtx.dna.primaryNiche || 'Visual Craft & Strategy'}`,
    `- Voice & Energy: ${brainCtx.dna.toneOfVoice || 'Sharp, observant, direct'}`,
    gearBlock,
    tabooWords.length > 0 ? `- FORBIDDEN TABOO WORDS: ${tabooWords.join(', ')}` : '',
    '',
    'USER COMPARISON BRIEF:',
    `- Two Options / Reaction Focus: ${primaryInput}`,
    secondaryInput
      ? `- Surprising Winner / Takeaway: ${secondaryInput}`
      : '- Surprising Winner / Takeaway: Deliver a grounded, non-obvious verdict backed by visual evidence in frame.',
    `- Split / Delivery Approach: ${shootStyle}`,
    `- Target Runtime: ~${targetDurationSec} seconds (${desiredBeats} beats)`,
    videoGoal && videoGoal !== 'match_reference_cta' ? `- Video Goal: ${videoGoal}` : '',
    referenceCtaDirective ? `- Closing Cue: ${referenceCtaDirective}` : '',
    '',
    visualBlock,
    structureBlock ? `\n${structureBlock}` : '',
    '',
    'REQUIRED JSON STRUCTURE:',
    '- For EACH beat object in "beats":',
    '  * label: Crisp comparison role ("01 — Instant A vs B Hook", "02 — Test 1: ...", "03 — Test 2: ...", "04 — Surprising Winner / Verdict").',
    '  * startSec / endSec: Tight timestamps summing cleanly to target runtime.',
    '  * cameraAndFraming: Explicit split-screen or green-screen geometry (Top/Bottom, Left/Right, inset position) + lens/camera angle.',
    '  * actionAndLighting: Exact side-by-side visual difference happening in BOTH halves + lighting contrast.',
    '  * visualDirection: Concise 1-line summary of what Side A vs Side B shows.',
    '  * audioOrCutCue: Crisp split-wipe SFX, buzzer/ding contrast cue, or synchronized cut beat.',
    '  * onScreenText: Short high-contrast comparative label ("LEFT: ... | RIGHT: ..." or "WINNER: ...").',
    '  * notesOrDeliverable: Practical edit/compositing note (e.g., "Lock tripod exposure across both plates; 2px white divider line").',
    '  * deliveryNote: Sharp comparative vocal cadence (or hold-duration note in silent mode).',
    '  * spokenText: Strictly obey the COMPARISON MODE rules above.',
    '- studioSetup.framingLighting: Matched exposure/white-balance checklist so Side A and Side B stay visually honest.',
    '- studioSetup.bRollNeeded: Exact Side A clips, Side B clips, or reference footage needed for compositing.',
    '- activeOnScreenHook: Crisp instant-contrast headline naming both sides.',
    '- hookAlternatives: 3 distinct alternative A-vs-B comparison hooks.',
    '- socialCaption: Short verdict-driven caption inviting debate on A vs B (zero reference creator leaks).',
    refHandle ? `- NEVER mention "@${refHandle}" or copy verbatim phrases from the reference creator.` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Specialized Stage 1 generator for `street_interview`:
 * Cold-open teaser or polarizing question in Beat 1, explicit uppercase speaker tags (`HOST:`, `GUEST:`),
 * handheld mic-pass / two-shot framing, and real-world interviewer probe tips.
 */
export function buildStreetInterviewPrompt(
  params: BuildDeepFormatPromptBaseParams & { interviewMode?: InterviewMode }
): string {
  const {
    brainCtx,
    rawCreatorDna,
    referenceReel,
    visualBlueprint,
    structureContract,
    primaryInput,
    secondaryInput,
    shootStyle,
    targetDurationSec,
    videoGoal,
    referenceCtaDirective,
  } = params;

  const cleanMode = normalizeInterviewMode(params.interviewMode);
  const gearBlock = extractCreatorGearSummary(brainCtx, rawCreatorDna);
  const tabooWords = brainCtx.dna.tabooWords || [];
  const refHandle = String(referenceReel?.creatorHandle || '').replace(/^@/, '').trim();
  const desiredBeats = Math.max(4, Math.min(7, Math.round(targetDurationSec / 6)));
  const minWords = Math.max(30, Math.round(targetDurationSec * 1.9));
  const maxWords = Math.max(minWords + 24, Math.round(targetDurationSec * 2.6));

  const modeRules =
    cleanMode === 'podcast_clip'
      ? [
          'INTERVIEW MODE: PODCAST / SIT-DOWN CLIP (2-CAM TENSION)',
          `- Write natural, high-tension multi-speaker dialogue (${minWords}–${maxWords} words total across ${desiredBeats} beats, ~2.4 w/s) opening mid-debate with ZERO podcast intro pleasantries.`,
          '- Alternate crisp 2-cam framing (Host single, Guest close-up, wide reaction cut) in cameraAndFraming.',
        ].join('\n')
      : cleanMode === 'two_person_convo'
        ? [
            'INTERVIEW MODE: 2-PERSON MIC\'D CONVERSATION',
            `- Write realistic, unscripted-feeling two-speaker banter (${minWords}–${maxWords} words total across ${desiredBeats} beats, ~2.4 w/s) with sharp pushback and candid follow-up probes.`,
            '- Use walk-and-talk two-shots and close reaction framing in cameraAndFraming.',
          ].join('\n')
        : [
            'INTERVIEW MODE: STREET RAPID-FIRE VOX POP',
            `- Write fast, punchy street Q&A dialogue (${minWords}–${maxWords} words total across ${desiredBeats} beats, ~2.4 w/s) opening immediately on a bold cold-open answer or polarizing question.`,
            '- Specify handheld mic-pass framing, tight street two-shots, and quick reaction whip-cuts in cameraAndFraming.',
          ].join('\n');

  const visualBlock = buildVisualBlueprintPromptBlock(
    visualBlueprint,
    '- Open Beat 1 on the juiciest cold-open teaser or polarizing question -> rapid HOST/GUEST back-and-forth with a probing follow-up twist -> punchy cutoff right on the strongest laugh or truth bomb.'
  );
  const structureBlock = buildStructureContractPromptBlock(structureContract);

  return [
    'You are an Unscripted Documentary Producer & Short-Form Interview Director creating a shootable INTERVIEW / CONVERSATION SCRIPT.',
    '',
    'NON-NEGOTIABLE CORE RULES — MULTI-SPEAKER FORMAT, ZERO CLICHÉ INTROS & REALISTIC PROBES:',
    '- COLD-OPEN OR POLARIZING BEAT 1 (INSTANT FAIL ON CLICHÉS): Drop straight into a bold polarizing question or a juicy guest teaser quote on Beat 1. STRICTLY FORBIDDEN: "Hey guys, today I\'m out on the streets", "Excuse me sir", "Can I ask you a quick question", "Welcome back to the podcast".',
    '- MANDATORY UPPERCASE SPEAKER TAGS (INSTANT FAIL IF MISSING): Every spokenText field MUST use explicit uppercase speaker prefixes on separate lines — e.g.:',
    '  HOST: What is the one expensive piece of gear you completely regret buying?',
    '  GUEST: Honestly? My €2,400 cinema zoom. It sits in the closet every week.',
    '  Across the timeline there MUST be AT LEAST TWO distinct speaker tags (e.g., HOST + GUEST, or HOST + GUEST 1 + GUEST 2). NEVER output an unlabeled single-speaker monologue!',
    '- NATURAL DIALOGUE + FOLLOW-UP PROBES: Write short, real spoken turns (fragments, interruptions, honest pushback — never robotic essays). Put practical real-world interviewer tips (e.g., "Pause 2 seconds after their answer so they elaborate; follow up with \'Wait, why?\'") inside notesOrDeliverable.',
    '- PUNCHY CUTOFF: Cut right on the funniest, sharpest, or most debatable guest line — ZERO awkward "Thanks for your time, follow for more!" wrap-ups.',
    '',
    modeRules,
    '',
    'CREATOR IDENTITY & PRODUCTION GEAR DNA:',
    `- Primary Niche: ${brainCtx.dna.primaryNiche || 'Creator Craft & Culture'}`,
    `- Voice & Energy: ${brainCtx.dna.toneOfVoice || 'Curious, sharp, conversational'}`,
    gearBlock,
    tabooWords.length > 0 ? `- FORBIDDEN TABOO WORDS: ${tabooWords.join(', ')}` : '',
    '',
    'USER INTERVIEW BRIEF:',
    `- Bold Question / Debate: ${primaryInput}`,
    secondaryInput
      ? `- Guest Vibe / Setting / Follow-Up Twist: ${secondaryInput}`
      : '- Guest Vibe / Setting / Follow-Up Twist: Probe past the safe first answer with one disarming follow-up question.',
    `- Interview Shoot Style: ${shootStyle}`,
    `- Target Runtime: ~${targetDurationSec} seconds (${desiredBeats} dialogue beats)`,
    videoGoal && videoGoal !== 'match_reference_cta' ? `- Video Goal: ${videoGoal}` : '',
    referenceCtaDirective ? `- Closing Cue: ${referenceCtaDirective}` : '',
    '',
    visualBlock,
    structureBlock ? `\n${structureBlock}` : '',
    '',
    'REQUIRED JSON STRUCTURE:',
    '- For EACH beat object in "beats":',
    '  * label: Crisp exchange title ("01 — Cold-Open Hook Question", "02 — First Honest Answer", "03 — Follow-Up Pushback", "04 — Viral Cutoff Line").',
    '  * startSec / endSec: Tight timestamps summing cleanly to target runtime.',
    '  * cameraAndFraming: Explicit mic-pass / two-shot / reaction single / 2-cam framing.',
    '  * actionAndLighting: Physical gesture, mic-handing cue, ambient street/studio lighting.',
    '  * visualDirection: Concise 1-line summary of the camera angle and reaction.',
    '  * audioOrCutCue: Live street ambience, J-cut audio overlap, hard cut on laugh/truth bomb.',
    '  * onScreenText: Short bold caption hook or punchline highlight (3–6 words max).',
    '  * notesOrDeliverable: Real-world interviewer probe tip (e.g., "Hold the mic 2 extra seconds silently to trigger the real confession").',
    '  * deliveryNote: Natural conversational rhythm / timing cue.',
    '  * spokenText: Multi-line dialogue using explicit uppercase speaker tags (`HOST:` and `GUEST:` / `GUEST 1:` / `GUEST 2:`).',
    '- studioSetup.framingLighting: Mic placement, wind-protection, and camera framing checklist.',
    '- studioSetup.bRollNeeded: Quick street establishing shots or guest reaction inserts.',
    '- activeOnScreenHook: Polarizing 4–7 word on-screen hook question.',
    '- hookAlternatives: 3 distinct alternative polarizing interview openers.',
    '- socialCaption: Short debate-sparking caption asking viewers how they would answer (zero reference creator leaks).',
    refHandle ? `- NEVER mention "@${refHandle}" or copy verbatim phrases from the reference creator.` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Specialized Stage 1 generator for `skit_character`:
 * Mid-conflict Beat 1 opening, Setup -> Escalation -> Absurd Peak -> Snap Punchline Cutoff,
 * explicit uppercase character tags + opposite eyelines & 1-second wardrobe/prop cues for solo 2-role filming.
 */
export function buildSkitCharacterPrompt(
  params: BuildDeepFormatPromptBaseParams & { skitMode?: SkitMode }
): string {
  const {
    brainCtx,
    rawCreatorDna,
    referenceReel,
    visualBlueprint,
    structureContract,
    primaryInput,
    secondaryInput,
    shootStyle,
    targetDurationSec,
    videoGoal,
    referenceCtaDirective,
  } = params;

  const cleanMode = normalizeSkitMode(params.skitMode);
  const isTwoRole = cleanMode === 'solo_two_roles' || cleanMode === 'duo_dialogue';
  const gearBlock = extractCreatorGearSummary(brainCtx, rawCreatorDna);
  const tabooWords = brainCtx.dna.tabooWords || [];
  const refHandle = String(referenceReel?.creatorHandle || '').replace(/^@/, '').trim();
  const desiredBeats = Math.max(4, Math.min(7, Math.round(targetDurationSec / 5.5)));
  const minWords = Math.max(25, Math.round(targetDurationSec * 1.9));
  const maxWords = Math.max(minWords + 22, Math.round(targetDurationSec * 2.55));

  const modeRules =
    cleanMode === 'solo_two_roles'
      ? [
          'SKIT MODE: SOLO CREATOR PLAYING 2 ROLES (SHOT / REVERSE-SHOT)',
          `- Write crisp, escalating back-and-forth dialogue (${minWords}–${maxWords} words total across ${desiredBeats} beats, ~2.3 w/s) using explicit uppercase character tags on separate lines (e.g., CLIENT: ... / EDITOR: ... or ME: ... / BRAIN: ...).`,
          '- MANDATORY OPPOSITE EYELINES & 1-SECOND PROP CUE: In cameraAndFraming and actionAndLighting, specify OPPOSITE eyelines (Role A looking camera-right, Role B looking camera-left) AND an instant 1-second solo-shootable wardrobe/prop cue (e.g., hoodie vs sunglasses, coffee mug vs laptop) so one creator can batch-film Role A then Role B in 10 minutes.',
        ].join('\n')
      : cleanMode === 'duo_dialogue'
        ? [
            'SKIT MODE: 2-PERSON COMEDY SKETCH',
            `- Write rapid back-and-forth dialogue (${minWords}–${maxWords} words total across ${desiredBeats} beats, ~2.4 w/s) using explicit uppercase character tags on separate lines (e.g., ROLE A: ... / ROLE B: ...).`,
            '- Specify clean shot/reverse-shot and deadpan reaction two-shots in cameraAndFraming.',
          ].join('\n')
        : [
            'SKIT MODE: SINGLE-CHARACTER DIRECT POV RANT',
            `- Write an escalating single-character POV monologue (${minWords}–${maxWords} words total across ${desiredBeats} beats, ~2.4 w/s) fully IN CHARACTER from the first syllable.`,
            '- Specify direct-to-lens camera posture, micro zoom-ins, and physical props/expressions in cameraAndFraming and actionAndLighting.',
          ].join('\n');

  const visualBlock = buildVisualBlueprintPromptBlock(
    visualBlueprint,
    '- Beat 1 drops straight into mid-conflict -> Rule-of-3 escalation -> absurd comedic peak -> hard snap cutoff on the punchline.'
  );
  const structureBlock = buildStructureContractPromptBlock(structureContract);

  return [
    'You are a Comedy Sketch Director & Short-Form Timing Specialist creating a shootable SKIT / CHARACTER SCRIPT.',
    '',
    'NON-NEGOTIABLE CORE RULES — MID-CONFLICT OPENING, RULE-OF-3 ESCALATION & SNAP CUTOFF:',
    '- MID-CONFLICT BEAT 1 (INSTANT FAIL ON META SETUP): Drop straight into the scene mid-tension on line 1! STRICTLY FORBIDDEN meta openers: "Have you ever noticed...", "Here is a skit about...", "POV skit:", "You know that feeling when...".',
    '- COMEDIC ARC: Structure the beats cleanly as Setup (Mid-Conflict) -> Escalation 1 -> Escalation 2 / Absurd Peak -> Hard Snap Punchline Cutoff (cut immediately on the last syllable or deadpan stare — NEVER over-explain the joke!).',
    isTwoRole
      ? '- MANDATORY TWO-ROLE UPPERCASE CHARACTER TAGS (INSTANT FAIL IF MISSING): Every spokenText field MUST prefix lines with explicit uppercase character names on separate lines (e.g., CLIENT: ... and EDITOR: ... or DAY 1 ME: ... and YEAR 3 ME: ...). Across the script there MUST be AT LEAST TWO distinct uppercase character tags!'
      : '- STAY 100% IN CHARACTER: Every spoken line must sound like a distinct persona with specific phrasing, never a generic narrator.',
    '- COMEDIC TIMING & AUDIO BEATS: Put exact deadpan pause durations ("0.6s awkward silence -> hard smash-cut"), room-tone drops, or snap SFX inside audioOrCutCue.',
    '',
    modeRules,
    '',
    'CREATOR IDENTITY & PRODUCTION GEAR DNA:',
    `- Primary Niche: ${brainCtx.dna.primaryNiche || 'Creator Life & Craft'}`,
    `- Voice & Energy: ${brainCtx.dna.toneOfVoice || 'Dry, relatable, sharp comedic timing'}`,
    gearBlock,
    tabooWords.length > 0 ? `- FORBIDDEN TABOO WORDS: ${tabooWords.join(', ')}` : '',
    '',
    'USER SKIT BRIEF:',
    `- Relatable Tension / Scenario: ${primaryInput}`,
    secondaryInput
      ? `- Roles / Punchline Twist: ${secondaryInput}`
      : '- Roles / Punchline Twist: Escalate to a painfully relatable niche twist and cut hard on the punchline.',
    `- Skit Setup Style: ${shootStyle}`,
    `- Target Runtime: ~${targetDurationSec} seconds (${desiredBeats} comedic beats)`,
    videoGoal && videoGoal !== 'match_reference_cta' ? `- Video Goal: ${videoGoal}` : '',
    referenceCtaDirective ? `- Closing Cue: ${referenceCtaDirective}` : '',
    '',
    visualBlock,
    structureBlock ? `\n${structureBlock}` : '',
    '',
    'REQUIRED JSON STRUCTURE:',
    '- For EACH beat object in "beats":',
    '  * label: Crisp comedic beat role ("01 — Mid-Conflict Opening", "02 — First Escalation", "03 — Absurd Peak", "04 — Snap Punchline Cutoff").',
    '  * startSec / endSec: Snappy timestamps summing cleanly to target runtime.',
    '  * cameraAndFraming: Exact eyeline direction (camera-right vs camera-left for solo 2-role), punch-in framing, or reaction close-up.',
    '  * actionAndLighting: 1-second wardrobe/prop role cue, deadpan physical gesture, practical lighting.',
    '  * visualDirection: Concise 1-line summary of the character beat and eyeline.',
    '  * audioOrCutCue: Deadpan pause timing ("0.5s silence -> hard cut"), music stop, or snap cutoff cue.',
    '  * onScreenText: Minimal situational context tag on Beat 1 if helpful (e.g., "11:47 PM — FINAL_FINAL_V7.MP4") and punchy text beats.',
    '  * notesOrDeliverable: Practical solo/duo acting & batch-filming tip (e.g., "Film all Role A lines first facing right, swap hoodie/glasses, batch Role B facing left").',
    '  * deliveryNote: Deadpan / frantic / understated acting cadence cue.',
    isTwoRole
      ? '  * spokenText: Multi-line character dialogue using explicit uppercase speaker tags (e.g., `CLIENT:` and `EDITOR:`).'
      : '  * spokenText: In-character POV monologue lines with sharp comedic rhythm.',
    '- studioSetup.framingLighting: Tripod lock-off, opposite eyeline tape marks, and 1-second costume/prop swap checklist.',
    '- studioSetup.bRollNeeded: Any quick insert shots (phone screen ping, export bar at 99%, clock).',
    '- activeOnScreenHook: Crisp 4–7 word relatable situation label.',
    '- hookAlternatives: 3 distinct alternative comedic framing labels.',
    '- socialCaption: Dry, relatable 1-liner caption asking viewers to tag someone who does this (zero reference creator leaks).',
    refHandle ? `- NEVER mention "@${refHandle}" or copy verbatim phrases from the reference creator.` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Unified Stage 1 dispatcher for all 10 non-talking-head formats (Sprint C1 + C2 + C3 + C4).
 */
export function buildDeepFormatStage1Prompt(params: {
  adaptFormatId: VideoRadarFormatId;
  brainCtx: CreatorBrainContext;
  rawCreatorDna?: Record<string, unknown> | null;
  referenceReel?: BriefReferenceReelInput | null;
  visualBlueprint?: ReelVisualBlueprint | null;
  structureContract?: StructureContract | null;
  primaryInput: string;
  secondaryInput?: string;
  keyPoints?: string[];
  formatInputs?: ExpressFormatInputs | null;
  shootStyle: string;
  targetDurationSec: number;
  videoGoal?: string;
  referenceCtaDirective?: string;
}): string {
  const { adaptFormatId, formatInputs } = params;
  const keyPointsBlock = formatVideoCoreKeyPointsPromptBlock(params.keyPoints);
  const appendKeyPoints = (prompt: string): string =>
    keyPointsBlock ? `${prompt}\n\n${keyPointsBlock}` : prompt;
  if (adaptFormatId === 'voiceover_broll') {
    return appendKeyPoints(
      buildVoiceoverBrollPrompt({
        ...params,
        voTone: normalizeVoiceoverToneMode(formatInputs?.voTone),
      })
    );
  }
  if (adaptFormatId === 'before_after') {
    return appendKeyPoints(
      buildBeforeAfterPrompt({
        ...params,
        revealMode: normalizeBeforeAfterRevealMode(formatInputs?.revealMode),
      })
    );
  }
  if (adaptFormatId === 'pov_day_in_life') {
    return appendKeyPoints(
      buildPovDayInLifePrompt({
        ...params,
        povStyle: normalizePovStyleMode(formatInputs?.povStyle),
      })
    );
  }
  if (adaptFormatId === 'storytelling_minidoc') {
    return appendKeyPoints(
      buildStorytellingMinidocPrompt({
        ...params,
        storyMode: normalizeStorytellingMode(formatInputs?.storyMode),
      })
    );
  }
  if (adaptFormatId === 'tutorial_breakdown') {
    return appendKeyPoints(
      buildTutorialBreakdownPrompt({
        ...params,
        tutorialMode: normalizeTutorialMode(formatInputs?.tutorialMode),
      })
    );
  }
  if (adaptFormatId === 'listicle_tips') {
    return appendKeyPoints(
      buildListicleTipsPrompt({
        ...params,
        listMode: normalizeListicleMode(formatInputs?.listMode),
      })
    );
  }
  if (adaptFormatId === 'split_screen_comparison') {
    return appendKeyPoints(
      buildSplitScreenComparisonPrompt({
        ...params,
        comparisonMode: normalizeComparisonMode(formatInputs?.comparisonMode),
      })
    );
  }
  if (adaptFormatId === 'street_interview') {
    return appendKeyPoints(
      buildStreetInterviewPrompt({
        ...params,
        interviewMode: normalizeInterviewMode(formatInputs?.interviewMode),
      })
    );
  }
  if (adaptFormatId === 'skit_character') {
    return appendKeyPoints(
      buildSkitCharacterPrompt({
        ...params,
        skitMode: normalizeSkitMode(formatInputs?.skitMode),
      })
    );
  }
  return buildCinematicShotListPrompt({
    brainCtx: params.brainCtx,
    rawCreatorDna: params.rawCreatorDna,
    referenceReel: params.referenceReel,
    visualBlueprint: params.visualBlueprint,
    structureContract: params.structureContract,
    sceneSubjectLocation:
      cleanStr(formatInputs?.sceneSubjectLocation || '', 1000) || params.primaryInput,
    moodOrStoryBeat:
      cleanStr(formatInputs?.moodOrStoryBeat || '', 1200) || params.secondaryInput || undefined,
    keyPoints: params.keyPoints,
    audioMode: normalizeCinematicAudioMode(formatInputs?.audioMode),
    shootStyle: params.shootStyle,
    targetDurationSec: params.targetDurationSec,
    videoGoal: params.videoGoal,
    referenceCtaDirective: params.referenceCtaDirective,
  });
}

/**
 * Format-aware Stage 1 structural validator covering `cinematic_broll`, `voiceover_broll`,
 * `before_after`, and `pov_day_in_life`.
 */
export function validateDeepFormatOutput(params: {
  adaptFormatId: VideoRadarFormatId;
  script: Record<string, unknown>;
  formatInputs?: ExpressFormatInputs | null;
  tabooWords?: string[];
}): ShotListValidationResult {
  const { adaptFormatId, script, formatInputs, tabooWords = [] } = params;
  if (adaptFormatId === 'cinematic_broll') {
    return validateCinematicShotListOutput({
      script,
      audioMode: normalizeCinematicAudioMode(formatInputs?.audioMode),
      tabooWords,
    });
  }

  const isSilent = isSilentShotListMode(adaptFormatId, formatInputs);
  const violations: string[] = [];

  const title = cleanStr(script.title, 200);
  const episodeGoal = cleanStr(script.episodeGoal ?? script.goal, 400);
  const setup = (script.studioSetup && typeof script.studioSetup === 'object'
    ? script.studioSetup
    : {}) as Record<string, unknown>;
  const framingLighting = cleanStr(setup.framingLighting ?? setup.framingAndLighting, 600);
  const bRollNeeded = cleanStr(setup.bRollNeeded, 600);
  const caption = cleanStr(script.socialCaption ?? script.caption, 2400);

  if (!title) violations.push('title is missing or empty.');
  if (!episodeGoal) violations.push('episodeGoal is missing or empty.');
  if (!framingLighting) violations.push('studioSetup.framingLighting is missing or empty.');
  if (!bRollNeeded) violations.push('studioSetup.bRollNeeded is missing or empty.');
  if (!caption) violations.push('socialCaption is missing or empty.');

  const rawTimeline = Array.isArray(script.timeline)
    ? script.timeline
    : Array.isArray(script.beats)
      ? script.beats
      : [];

  if (rawTimeline.length === 0) {
    violations.push('Storyboard must include at least 1 beat.');
  }

  let nonEmptySpokenCount = 0;

  rawTimeline.forEach((rawBeat, idx) => {
    const b = (rawBeat && typeof rawBeat === 'object' ? rawBeat : {}) as Record<string, unknown>;
    const label = cleanStr(b.section ?? b.label, 100) || `Beat ${idx + 1}`;
    const framing = cleanStr(b.cameraAndFraming ?? b.visualCue ?? b.visualDirection, 500);
    const action = cleanStr(b.actionAndLighting ?? b.visualCue ?? b.visualDirection, 500);
    const audioCue = cleanStr(b.audioOrCutCue, 300);
    const spoken = cleanStr(b.spokenScript ?? b.spokenText, 1200);
    const onScreen = cleanStr(b.onScreenText, 200);

    if (!framing) violations.push(`Beat ${idx + 1} (${label}) is missing cameraAndFraming.`);
    if (!action) violations.push(`Beat ${idx + 1} (${label}) is missing actionAndLighting.`);
    if (!audioCue) violations.push(`Beat ${idx + 1} (${label}) is missing audioOrCutCue.`);

    if (spoken) {
      nonEmptySpokenCount += 1;
      if (isSilent) {
        violations.push(
          `Beat ${idx + 1} (${label}) has non-empty spokenScript in silent ${adaptFormatId} mode (must be "").`
        );
      }
    }

    if (tabooWords.length > 0) {
      const combined = `${label} ${framing} ${action} ${audioCue} ${onScreen} ${spoken}`.toLowerCase();
      for (const tw of tabooWords) {
        const cleanTw = tw.trim().toLowerCase();
        if (cleanTw && combined.includes(cleanTw)) {
          violations.push(`Forbidden taboo word "${tw}" found in Beat ${idx + 1}.`);
        }
      }
    }
  });

  if (!isSilent && nonEmptySpokenCount === 0 && rawTimeline.length > 0) {
    violations.push(`${adaptFormatId} narrated mode requires spoken voiceover lines across beats.`);
  }

  return {
    valid: violations.length === 0,
    violations,
  };
}

// -----------------------------------------------------------------------------
// SPRINT C2 CRITIC SCHEMAS, DETERMINISTIC GUARDS, PROMPTS & REVISION BUILDERS
// -----------------------------------------------------------------------------

export interface CriticBeatSnapshot {
  section?: string;
  label?: string;
  timeSegment?: string;
  cameraAndFraming?: string;
  actionAndLighting?: string;
  visualCue?: string;
  audioOrCutCue?: string;
  onScreenText?: string;
  spokenScript?: string;
  spokenText?: string;
  notesOrDeliverable?: string;
  deliveryNote?: string;
}

const TALKING_TO_CAMERA_CUE_RE =
  /\b(eye\s+contact\s+(?:in)?to\s+(?:the\s+)?(?:camera|lens)|look(?:ing|s)?\s+(?:directly\s+)?(?:in)?to\s+(?:the\s+)?(?:camera|lens)|talking[\s-]?head\s+(?:medium|close[\s-]?up|shot|framing|setup)|speak(?:ing|s)?\s+(?:directly\s+)?to\s+(?:the\s+)?(?:camera|lens)|direct[\s-]?to[\s-]?camera\s+(?:delivery|monologue|talking|address))\b/i;

const POV_CLICHE_OPENER_RE =
  /\b(hey\s+guys\b|welcome\s+(?:back\s+)?to\s+my\s+day\b|spend\s+(?:the|a)\s+day\s+with\s+me\b|come\s+with\s+me\s+(?:to|as|for|on)\b|day\s+in\s+(?:the|my)\s+life\s+(?:intro|vlog)\b)/i;

const BEFORE_STAGE_RE =
  /\b(before|raw\b|flat\b|ungraded|starting\s+point|start\s+state|day\s*1\b|messy|cluttered|plain\b|initial\b|problem|original|unlit|rough\s+draft|s-?log)\b/i;
const PROCESS_STAGE_RE =
  /\b(process|turn(?:ing)?\s+point|step\b|tweak|adjust|grade|grading|shift|transition|match[\s-]?cut|wipe|snap|build|apply|node|light(?:ing)?\s+(?:swap|change|add)|transform(?:ing)?|setup|pivot)\b/i;
const AFTER_STAGE_RE =
  /\b(after|reveal|graded|final\b|transformed|finished|payoff|result|polished|glow[\s-]?up|hero\s+(?:frame|shot|hold)|completed|new\s+look)\b/i;

export const VOICEOVER_BROLL_CRITIC_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: Type.OBJECT,
  properties: {
    openingVoVisualHook: { type: Type.INTEGER },
    visualVoCounterpoint: { type: Type.INTEGER },
    voiceAndAntiCliche: { type: Type.INTEGER },
    dnaGearShootability: { type: Type.INTEGER },
    violations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          beatIndex: { type: Type.INTEGER },
          code: { type: Type.STRING },
          severity: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
          issue: { type: Type.STRING },
          concreteFix: { type: Type.STRING },
        },
      },
    },
  },
};

export const BEFORE_AFTER_CRITIC_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: Type.OBJECT,
  properties: {
    contrastOpeningHook: { type: Type.INTEGER },
    transformationArcCompleteness: { type: Type.INTEGER },
    matchCutVisualClarity: { type: Type.INTEGER },
    dnaGearFeasibility: { type: Type.INTEGER },
    revealTimingAndAudio: { type: Type.INTEGER },
    violations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          beatIndex: { type: Type.INTEGER },
          code: { type: Type.STRING },
          severity: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
          issue: { type: Type.STRING },
          concreteFix: { type: Type.STRING },
        },
      },
    },
  },
};

export const POV_DAY_IN_LIFE_CRITIC_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: Type.OBJECT,
  properties: {
    midActionOpeningHook: { type: Type.INTEGER },
    chronologicalFlowAndThread: { type: Type.INTEGER },
    povAuthenticityAndGear: { type: Type.INTEGER },
    diegeticAudioTexture: { type: Type.INTEGER },
    sceneVarietyAndPacing: { type: Type.INTEGER },
    violations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          beatIndex: { type: Type.INTEGER },
          code: { type: Type.STRING },
          severity: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
          issue: { type: Type.STRING },
          concreteFix: { type: Type.STRING },
        },
      },
    },
  },
};

export function runDeterministicVoiceoverBrollCriticChecks(params: {
  timeline: CriticBeatSnapshot[];
}): ScriptCriticViolation[] {
  const violations: ScriptCriticViolation[] = [];
  params.timeline.forEach((beat, idx) => {
    const stageDirections = [
      beat.cameraAndFraming ?? '',
      beat.actionAndLighting ?? '',
      beat.visualCue ?? '',
      beat.deliveryNote ?? '',
      beat.notesOrDeliverable ?? '',
    ].join(' ');

    const camMatch = stageDirections.match(TALKING_TO_CAMERA_CUE_RE);
    if (camMatch) {
      violations.push({
        beatIndex: idx + 1,
        code: 'TALKING_TO_CAMERA_FORBIDDEN_IN_VO_BROLL',
        severity: 'high',
        issue: `Beat ${idx + 1} includes talking-to-camera direction ("${camMatch[0]}") inside a voiceover_broll script.`,
        concreteFix: `Replace "${camMatch[0]}" on Beat ${idx + 1} with pure physical B-roll framing (hands, environment, movement) while keeping the voiceover strictly off-camera.`,
      });
    }

    const spoken = cleanStr(beat.spokenScript ?? beat.spokenText, 1200);
    if (spoken.split(/\s+/).filter(Boolean).length < 2) {
      violations.push({
        beatIndex: idx + 1,
        code: 'EMPTY_VO_LINE',
        severity: 'high',
        issue: `Beat ${idx + 1} is missing spoken voiceover text.`,
        concreteFix: `Write concise, grounded off-camera voiceover dialogue for Beat ${idx + 1}.`,
      });
    }

    const framing = cleanStr(beat.cameraAndFraming ?? beat.visualCue, 400);
    if (framing.length < 10) {
      violations.push({
        beatIndex: idx + 1,
        code: 'MISSING_BROLL_FRAMING',
        severity: 'medium',
        issue: `Beat ${idx + 1} lacks specific B-roll cameraAndFraming direction.`,
        concreteFix: `Specify concrete B-roll shot size, focal feel, and camera motion for Beat ${idx + 1}.`,
      });
    }
  });
  return violations;
}

export function runDeterministicBeforeAfterCriticChecks(params: {
  timeline: CriticBeatSnapshot[];
  revealMode: BeforeAfterRevealMode;
}): ScriptCriticViolation[] {
  const cleanMode = normalizeBeforeAfterRevealMode(params.revealMode);
  const isSilent = cleanMode !== 'narrated_vo';
  const violations: ScriptCriticViolation[] = [];

  let hasBeforeStage = false;
  let hasProcessStage = false;
  let hasAfterStage = false;

  params.timeline.forEach((beat, idx) => {
    const spoken = cleanStr(beat.spokenScript ?? beat.spokenText, 1000);
    if (isSilent && spoken.length > 0) {
      violations.push({
        beatIndex: idx + 1,
        code: 'SPOKEN_SCRIPT_FORBIDDEN_IN_SILENT_MODE',
        severity: 'high',
        issue: `Shot ${idx + 1} contains spokenScript ("${spoken.slice(0, 60)}") despite silent ${cleanMode} reveal mode.`,
        concreteFix: `Clear spokenText to "" on Shot ${idx + 1} and express the transformation through framing, lighting shift, onScreenText, and audioOrCutCue.`,
      });
    }

    const framing = cleanStr(beat.cameraAndFraming ?? beat.visualCue, 400);
    if (framing.length < 10) {
      violations.push({
        beatIndex: idx + 1,
        code: 'MISSING_CAMERA_FRAMING',
        severity: 'high',
        issue: `Shot ${idx + 1} lacks explicit framing lock or match-cut camera direction.`,
        concreteFix: `Specify locked tripod / match-cut framing alignment for Shot ${idx + 1}.`,
      });
    }

    const combined = [
      beat.section ?? beat.label ?? '',
      beat.cameraAndFraming ?? '',
      beat.actionAndLighting ?? '',
      beat.visualCue ?? '',
      beat.audioOrCutCue ?? '',
      beat.onScreenText ?? '',
      spoken,
      beat.notesOrDeliverable ?? '',
    ].join(' ');

    if (BEFORE_STAGE_RE.test(combined)) hasBeforeStage = true;
    if (PROCESS_STAGE_RE.test(combined)) hasProcessStage = true;
    if (AFTER_STAGE_RE.test(combined)) hasAfterStage = true;
  });

  if (!hasBeforeStage || !hasAfterStage) {
    const missingParts = [
      !hasBeforeStage ? 'explicit Before state' : null,
      !hasProcessStage ? 'Turning Point / Process step' : null,
      !hasAfterStage ? 'After Reveal payoff' : null,
    ].filter(Boolean);
    violations.push({
      beatIndex: 0,
      code: 'INCOMPLETE_TRANSFORMATION_ARC',
      severity: 'high',
      issue: `Before/After timeline is missing required transformation stage(s): ${missingParts.join(', ')}.`,
      concreteFix: 'Ensure the timeline explicitly includes Before state, Process / Turning Point tweak, and matched After Reveal payoff.',
    });
  } else if (!hasProcessStage && params.timeline.length >= 3) {
    violations.push({
      beatIndex: Math.min(2, params.timeline.length),
      code: 'MISSING_TURNING_POINT_PROCESS',
      severity: 'medium',
      issue: 'Before/After timeline jumps straight from Before to After without showing a turning point or process step.',
      concreteFix: 'Add an explicit process / turning-point transition beat showing how the transformation happens.',
    });
  }

  return violations;
}

export function runDeterministicPovDayInLifeCriticChecks(params: {
  timeline: CriticBeatSnapshot[];
  povStyle: PovStyleMode;
}): ScriptCriticViolation[] {
  const cleanStyle = normalizePovStyleMode(params.povStyle);
  const isSilent = cleanStyle !== 'candid_vo';
  const violations: ScriptCriticViolation[] = [];

  const beat1 = params.timeline[0];
  if (beat1) {
    const beat1Surface = [
      beat1.section ?? beat1.label ?? '',
      beat1.spokenScript ?? beat1.spokenText ?? '',
      beat1.onScreenText ?? '',
      beat1.visualCue ?? '',
    ].join(' ');
    const clicheMatch = beat1Surface.match(POV_CLICHE_OPENER_RE);
    if (clicheMatch) {
      violations.push({
        beatIndex: 1,
        code: 'POV_CLICHE_OPENER_FORBIDDEN',
        severity: 'high',
        issue: `Beat 1 opens with banned DITL cliché ("${clicheMatch[0]}") instead of dropping mid-action.`,
        concreteFix: `Delete "${clicheMatch[0]}" from Beat 1 and start immediately inside physical motion, texture, or quiet tension in the first 2 seconds.`,
      });
    }
  }

  params.timeline.forEach((beat, idx) => {
    const spoken = cleanStr(beat.spokenScript ?? beat.spokenText, 1000);
    if (isSilent && spoken.length > 0) {
      violations.push({
        beatIndex: idx + 1,
        code: 'SPOKEN_SCRIPT_FORBIDDEN_IN_SILENT_MODE',
        severity: 'high',
        issue: `Scene ${idx + 1} contains spokenScript ("${spoken.slice(0, 60)}") despite silent ${cleanStyle} POV style.`,
        concreteFix: `Clear spokenText to "" on Scene ${idx + 1} and carry the moment via POV framing, physical action, diegetic SFX, and minimal text.`,
      });
    }

    const audioCue = cleanStr(beat.audioOrCutCue, 260);
    if (audioCue.length < 6) {
      violations.push({
        beatIndex: idx + 1,
        code: 'MISSING_DIEGETIC_AUDIO',
        severity: 'medium',
        issue: `Scene ${idx + 1} lacks diegetic/ambient sound texture in audioOrCutCue.`,
        concreteFix: `Add real ambient sound texture (footsteps, kettle, door latch, room tone) to Scene ${idx + 1}.`,
      });
    }

    const framing = cleanStr(beat.cameraAndFraming ?? beat.visualCue, 400);
    if (framing.length < 10) {
      violations.push({
        beatIndex: idx + 1,
        code: 'MISSING_CAMERA_FRAMING',
        severity: 'high',
        issue: `Scene ${idx + 1} lacks concrete POV or placed-camera framing.`,
        concreteFix: `Specify authentic POV perspective or placed-camera setup on Scene ${idx + 1}.`,
      });
    }
  });

  return violations;
}

export function buildVoiceoverBrollCriticPrompt(params: {
  title?: string;
  timeline: CriticBeatSnapshot[];
  voTone: VoiceoverToneMode;
  targetDurationSec: number;
  creatorNiche?: string;
  visualBlueprint?: ReelVisualBlueprint | null;
}): { systemInstruction: string; prompt: string } {
  const systemInstruction =
    'You are an exacting Commercial Director and Voiceover Story Editor auditing a Voiceover + B-Roll Hybrid Storyboard. Penalize talking-to-camera stage directions and lazy "say-dog, see-dog" narration ruthlessly. Return ONLY valid JSON.';

  const prompt = [
    `AUDIT TARGET: Voiceover + B-Roll Storyboard (${params.targetDurationSec}s | VO Tone: ${params.voTone})`,
    params.title ? `TITLE: ${params.title}` : '',
    params.creatorNiche ? `CREATOR NICHE: ${params.creatorNiche}` : '',
    params.visualBlueprint
      ? `REFERENCE VISUAL BLUEPRINT: ~${params.visualBlueprint.shotCountEst} shots, ~${params.visualBlueprint.cutCadenceSec}s cadence, Framing: ${params.visualBlueprint.dominantFraming}, Lighting: ${params.visualBlueprint.lightingAndColorMood}`
      : '',
    '',
    'SCORE RUBRIC (85 QUALITATIVE POINTS + 15 DETERMINISTIC WORD BUDGET = 100 PTS TOTAL):',
    '1. openingVoVisualHook (0-25): Does Beat 1 stop the scroll via BOTH a compelling B-roll frame AND a tension-filled opening VO line?',
    '2. visualVoCounterpoint (0-25): Does the B-roll act as rich visual counterpoint to the VO? Score <= 10 if talking-to-camera cues appear OR if the VO literally narrates the obvious visual action ("say-dog, see-dog").',
    '3. voiceAndAntiCliche (0-20): Does the voiceover sound genuinely human, restrained, and free of AI guru clichés?',
    '4. dnaGearShootability (0-15): Are cameraAndFraming, actionAndLighting, and ambient audio cues realistically shootable by the creator?',
    '',
    'STORYBOARD BEATS JSON:',
    JSON.stringify(
      params.timeline.map((b, i) => ({
        beat: i + 1,
        label: b.section ?? b.label ?? `Beat ${i + 1}`,
        timeSegment: b.timeSegment ?? '',
        spokenText: b.spokenScript ?? b.spokenText ?? '',
        cameraAndFraming: b.cameraAndFraming ?? b.visualCue ?? '',
        actionAndLighting: b.actionAndLighting ?? '',
        audioOrCutCue: b.audioOrCutCue ?? '',
        onScreenText: b.onScreenText ?? '',
        notesOrDeliverable: b.notesOrDeliverable ?? '',
      }))
    ),
    '',
    'Return ONLY JSON matching:',
    '{ "openingVoVisualHook": 0-25, "visualVoCounterpoint": 0-25, "voiceAndAntiCliche": 0-20, "dnaGearShootability": 0-15, "violations": [{ "beatIndex": 1, "code": "...", "severity": "high|medium|low", "issue": "...", "concreteFix": "..." }] }',
  ]
    .filter(Boolean)
    .join('\n');

  return { systemInstruction, prompt };
}

export function buildBeforeAfterCriticPrompt(params: {
  title?: string;
  timeline: CriticBeatSnapshot[];
  revealMode: BeforeAfterRevealMode;
  targetDurationSec: number;
  creatorNiche?: string;
  visualBlueprint?: ReelVisualBlueprint | null;
}): { systemInstruction: string; prompt: string } {
  const systemInstruction =
    'You are an exacting Commercial DP and Short-Form Editor auditing a Before / After Transformation storyboard. Grade strictly on contrast hook urgency, Before -> Turning Point -> After completeness, match-cut framing lock, gear feasibility, and reveal audio/timing. Return ONLY valid JSON.';

  const prompt = [
    `AUDIT TARGET: Before / After Transformation (${params.targetDurationSec}s | Reveal Mode: ${params.revealMode})`,
    params.title ? `TITLE: ${params.title}` : '',
    params.creatorNiche ? `CREATOR NICHE: ${params.creatorNiche}` : '',
    params.visualBlueprint
      ? `REFERENCE VISUAL BLUEPRINT: ~${params.visualBlueprint.shotCountEst} shots, ~${params.visualBlueprint.cutCadenceSec}s cadence, Framing: ${params.visualBlueprint.dominantFraming}, Lighting: ${params.visualBlueprint.lightingAndColorMood}`
      : '',
    '',
    'SCORE RUBRIC (100 POINTS TOTAL):',
    '1. contrastOpeningHook (0-25): Does Beat 1 create instant visual curiosity via a sharp payoff-tease or brutal raw Before state?',
    '2. transformationArcCompleteness (0-25): Does the timeline clearly deliver Before state, Turning Point / Process tweak, and After Reveal payoff?',
    '3. matchCutVisualClarity (0-20): Are camera lock, framing alignment, exposure continuity, and raw-vs-transformed lighting shifts crystal clear?',
    '4. dnaGearFeasibility (0-15): Are the shots and execution notes realistically shootable with the creator\'s gear?',
    '5. revealTimingAndAudio (0-15): Do transition triggers, risers/SFX hits, and reveal hold timing land cleanly?',
    '',
    'TRANSFORMATION BEATS JSON:',
    JSON.stringify(
      params.timeline.map((b, i) => ({
        beat: i + 1,
        label: b.section ?? b.label ?? `Shot ${i + 1}`,
        timeSegment: b.timeSegment ?? '',
        cameraAndFraming: b.cameraAndFraming ?? b.visualCue ?? '',
        actionAndLighting: b.actionAndLighting ?? '',
        audioOrCutCue: b.audioOrCutCue ?? '',
        onScreenText: b.onScreenText ?? '',
        spokenText: b.spokenScript ?? b.spokenText ?? '',
        notesOrDeliverable: b.notesOrDeliverable ?? '',
      }))
    ),
    '',
    'Return ONLY JSON matching:',
    '{ "contrastOpeningHook": 0-25, "transformationArcCompleteness": 0-25, "matchCutVisualClarity": 0-20, "dnaGearFeasibility": 0-15, "revealTimingAndAudio": 0-15, "violations": [{ "beatIndex": 1, "code": "...", "severity": "high|medium|low", "issue": "...", "concreteFix": "..." }] }',
  ]
    .filter(Boolean)
    .join('\n');

  return { systemInstruction, prompt };
}

export function buildPovDayInLifeCriticPrompt(params: {
  title?: string;
  timeline: CriticBeatSnapshot[];
  povStyle: PovStyleMode;
  targetDurationSec: number;
  creatorNiche?: string;
  visualBlueprint?: ReelVisualBlueprint | null;
}): { systemInstruction: string; prompt: string } {
  const systemInstruction =
    'You are an exacting Documentary Director and Short-Form Editor auditing a POV / Day-in-the-Life Storyboard. Fail any Beat 1 cliché opener ("Hey guys", "Welcome to my day", "Spend the day with me"). Grade strictly on mid-action immersion, chronological thread, POV authenticity, diegetic sound texture, and scene pacing. Return ONLY valid JSON.';

  const prompt = [
    `AUDIT TARGET: POV / Day in the Life (${params.targetDurationSec}s | POV Style: ${params.povStyle})`,
    params.title ? `TITLE: ${params.title}` : '',
    params.creatorNiche ? `CREATOR NICHE: ${params.creatorNiche}` : '',
    params.visualBlueprint
      ? `REFERENCE VISUAL BLUEPRINT: ~${params.visualBlueprint.shotCountEst} shots, ~${params.visualBlueprint.cutCadenceSec}s cadence, Framing: ${params.visualBlueprint.dominantFraming}, Motion: ${params.visualBlueprint.cameraMotionStyle}`
      : '',
    '',
    'SCORE RUBRIC (100 POINTS TOTAL):',
    '1. midActionOpeningHook (0-25): Does Beat 1 drop straight into physical motion, texture, or quiet tension in 0-2s with ZERO "Hey guys / Spend the day with me" intro?',
    '2. chronologicalFlowAndThread (0-25): Do scenes progress organically through the routine with a cohesive emotional/goal thread and zero fabricated random clock times?',
    '3. povAuthenticityAndGear (0-20): Are first-person POV / placed-camera setups grounded, unforced, and realistic for a solo creator?',
    '4. diegeticAudioTexture (0-15): Does every scene use specific real-world foley/ambient sounds in audioOrCutCue?',
    '5. sceneVarietyAndPacing (0-15): Do angles, locations/micro-moments, and cut durations stay visually engaging without feeling repetitive?',
    '',
    'POV SCENES JSON:',
    JSON.stringify(
      params.timeline.map((b, i) => ({
        scene: i + 1,
        label: b.section ?? b.label ?? `Scene ${i + 1}`,
        timeSegment: b.timeSegment ?? '',
        cameraAndFraming: b.cameraAndFraming ?? b.visualCue ?? '',
        actionAndLighting: b.actionAndLighting ?? '',
        audioOrCutCue: b.audioOrCutCue ?? '',
        onScreenText: b.onScreenText ?? '',
        spokenText: b.spokenScript ?? b.spokenText ?? '',
        notesOrDeliverable: b.notesOrDeliverable ?? '',
      }))
    ),
    '',
    'Return ONLY JSON matching:',
    '{ "midActionOpeningHook": 0-25, "chronologicalFlowAndThread": 0-25, "povAuthenticityAndGear": 0-20, "diegeticAudioTexture": 0-15, "sceneVarietyAndPacing": 0-15, "violations": [{ "beatIndex": 1, "code": "...", "severity": "high|medium|low", "issue": "...", "concreteFix": "..." }] }',
  ]
    .filter(Boolean)
    .join('\n');

  return { systemInstruction, prompt };
}

// =============================================================================
// SPRINT C3 CRITIC SCHEMAS, DETERMINISTIC GUARDS & PROMPTS
// (storytelling_minidoc, tutorial_breakdown, listicle_tips)
// =============================================================================

const STORY_CLICHE_OPENER_RE =
  /\b(let\s+me\s+tell\s+you\s+a\s+story\b|story\s*time\b|welcome\s+back\s+guys\b|so\s+basically\b|so\s+back\s+in\b)/i;

const TUTORIAL_GENERIC_INTRO_RE =
  /\b(hey\s+guys\s*,?\s*today\b|today\s+i(?:'m|\s+am)\s+going\s+to\s+show\s+you\b|in\s+this\s+video\s+we(?:'re|\s+are)\s+going\s+to\b|welcome\s+back\s+to\s+another\s+tutorial\b)/i;

const LISTICLE_FILLER_RE =
  /\b(without\s+further\s+ado\b|moving\s+on\s+to\s+number\b|let(?:'s|\s+us)\s+dive\s+right\s+in\b|last\s+but\s+not\s+least\b)/i;

export const STORYTELLING_MINIDOC_CRITIC_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: Type.OBJECT,
  properties: {
    inMediasResHook: { type: Type.INTEGER },
    narrativeArcAndTwist: { type: Type.INTEGER },
    visualProofAndSceneSync: { type: Type.INTEGER },
    humanVoiceAndAntiCliche: { type: Type.INTEGER },
    violations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          beatIndex: { type: Type.INTEGER },
          code: { type: Type.STRING },
          severity: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
          issue: { type: Type.STRING },
          concreteFix: { type: Type.STRING },
        },
      },
    },
  },
};

export const TUTORIAL_BREAKDOWN_CRITIC_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: Type.OBJECT,
  properties: {
    resultFirstHook: { type: Type.INTEGER },
    stepClarityAndSequencing: { type: Type.INTEGER },
    visualDemonstrationSync: { type: Type.INTEGER },
    onScreenCalloutUtility: { type: Type.INTEGER },
    pacingAndModeCompliance: { type: Type.INTEGER },
    violations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          beatIndex: { type: Type.INTEGER },
          code: { type: Type.STRING },
          severity: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
          issue: { type: Type.STRING },
          concreteFix: { type: Type.STRING },
        },
      },
    },
  },
};

export const LISTICLE_TIPS_CRITIC_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: Type.OBJECT,
  properties: {
    quantifiedHookPromise: { type: Type.INTEGER },
    itemCountAndEscalation: { type: Type.INTEGER },
    patternInterruptAndOnScreenBadges: { type: Type.INTEGER },
    concisenessAndAntiFluff: { type: Type.INTEGER },
    pacingAndModeCompliance: { type: Type.INTEGER },
    violations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          beatIndex: { type: Type.INTEGER },
          code: { type: Type.STRING },
          severity: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
          issue: { type: Type.STRING },
          concreteFix: { type: Type.STRING },
        },
      },
    },
  },
};

export function runDeterministicStorytellingMinidocCriticChecks(params: {
  timeline: CriticBeatSnapshot[];
}): ScriptCriticViolation[] {
  const violations: ScriptCriticViolation[] = [];
  const beat1 = params.timeline[0];
  if (beat1) {
    const beat1Surface = [
      beat1.section ?? beat1.label ?? '',
      beat1.spokenScript ?? beat1.spokenText ?? '',
      beat1.onScreenText ?? '',
    ].join(' ');
    const match = beat1Surface.match(STORY_CLICHE_OPENER_RE);
    if (match) {
      violations.push({
        beatIndex: 1,
        code: 'STORY_CLICHE_OPENER_FORBIDDEN',
        severity: 'high',
        issue: `Beat 1 opens with banned storytelling cliché ("${match[0]}") instead of dropping in medias res.`,
        concreteFix: `Cut "${match[0]}" from Beat 1 and open directly inside the conflict, stakes, or turning-point tension.`,
      });
    }
  }

  params.timeline.forEach((beat, idx) => {
    const spoken = cleanStr(beat.spokenScript ?? beat.spokenText, 1200);
    if (spoken.split(/\s+/).filter(Boolean).length < 2) {
      violations.push({
        beatIndex: idx + 1,
        code: 'EMPTY_STORY_LINE',
        severity: 'high',
        issue: `Beat ${idx + 1} is missing spoken narrative dialogue.`,
        concreteFix: `Write grounded spoken storytelling dialogue for Beat ${idx + 1}.`,
      });
    }
    const framing = cleanStr(beat.cameraAndFraming ?? beat.visualCue, 400);
    if (framing.length < 10) {
      violations.push({
        beatIndex: idx + 1,
        code: 'MISSING_VISUAL_PROOF_FRAMING',
        severity: 'medium',
        issue: `Beat ${idx + 1} lacks concrete visual receipt, archival, or re-enactment framing.`,
        concreteFix: `Specify exact visual proof or re-enactment camera framing on Beat ${idx + 1}.`,
      });
    }
    const audioCue = cleanStr(beat.audioOrCutCue, 260);
    if (audioCue.length < 6) {
      violations.push({
        beatIndex: idx + 1,
        code: 'MISSING_SOUND_SHIFT_CUE',
        severity: 'medium',
        issue: `Beat ${idx + 1} lacks an audio/music tension shift or cut cue.`,
        concreteFix: `Specify a concrete music shift, silence drop, or SFX transition on Beat ${idx + 1}.`,
      });
    }
  });

  return violations;
}

export function runDeterministicTutorialBreakdownCriticChecks(params: {
  timeline: CriticBeatSnapshot[];
  tutorialMode: TutorialMode;
}): ScriptCriticViolation[] {
  const cleanMode = normalizeTutorialMode(params.tutorialMode);
  const isSilent = cleanMode === 'silent_text_demo';
  const violations: ScriptCriticViolation[] = [];

  const beat1 = params.timeline[0];
  if (beat1) {
    const beat1Surface = [
      beat1.section ?? beat1.label ?? '',
      beat1.spokenScript ?? beat1.spokenText ?? '',
      beat1.onScreenText ?? '',
    ].join(' ');
    const match = beat1Surface.match(TUTORIAL_GENERIC_INTRO_RE);
    if (match) {
      violations.push({
        beatIndex: 1,
        code: 'TUTORIAL_GENERIC_INTRO_FORBIDDEN',
        severity: 'high',
        issue: `Beat 1 opens with generic tutorial filler ("${match[0]}") instead of a result-first hook.`,
        concreteFix: `Delete "${match[0]}" from Beat 1 and immediately show or state the finished outcome or broken-vs-fixed contrast.`,
      });
    }
  }

  params.timeline.forEach((beat, idx) => {
    const spoken = cleanStr(beat.spokenScript ?? beat.spokenText, 1200);
    if (isSilent && spoken.length > 0) {
      violations.push({
        beatIndex: idx + 1,
        code: 'SPOKEN_SCRIPT_FORBIDDEN_IN_SILENT_MODE',
        severity: 'high',
        issue: `Beat ${idx + 1} contains spokenScript ("${spoken.slice(0, 60)}") despite silent_text_demo mode.`,
        concreteFix: `Clear spokenText to "" on Beat ${idx + 1} and teach the step purely through visual framing and numbered onScreenText.`,
      });
    }
    if (!isSilent && spoken.split(/\s+/).filter(Boolean).length < 2) {
      violations.push({
        beatIndex: idx + 1,
        code: 'EMPTY_TUTORIAL_SPOKEN_STEP',
        severity: 'high',
        issue: `Beat ${idx + 1} is missing spoken walkthrough instructions in ${cleanMode} mode.`,
        concreteFix: `Write a crisp, imperative spoken instruction for Beat ${idx + 1}.`,
      });
    }

    const framing = cleanStr(beat.cameraAndFraming ?? beat.visualCue, 400);
    if (framing.length < 10) {
      violations.push({
        beatIndex: idx + 1,
        code: 'MISSING_DEMO_FRAMING',
        severity: 'high',
        issue: `Beat ${idx + 1} lacks concrete screen-crop, overhead, or hands-on demo framing.`,
        concreteFix: `Specify exact screen zoom, overhead angle, or demonstration framing on Beat ${idx + 1}.`,
      });
    }
  });

  return violations;
}

const WORD_NUMBER_MAP: Record<string, number> = {
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

/**
 * Extracts a promised small integer N (2 <= N <= 10) from Beat 1 of a listicle
 * (e.g., "3 mistakes", "5 rules", "Four tips"). Returns null if no explicit count is promised.
 */
export function extractPromisedListicleCount(beat1: CriticBeatSnapshot | undefined): number | null {
  if (!beat1) return null;
  const surface = [
    beat1.spokenScript ?? beat1.spokenText ?? '',
    beat1.onScreenText ?? '',
    beat1.section ?? beat1.label ?? '',
  ].join(' ');
  const digitMatch = surface.match(
    /\b([2-9]|10)\s+(?:[a-z-]+\s+){0,2}(?:tips?|mistakes?|rules?|steps?|ways?|lessons?|things?|habits?|hacks?|settings?|swaps?|reasons?|signs?|secrets?|upgrades?|traps?|fixes?|errors?|tools?|shifts?|principles?|ideas?)\b/i
  );
  if (digitMatch) {
    const n = Number(digitMatch[1]);
    if (Number.isInteger(n) && n >= 2 && n <= 10) return n;
  }
  const wordMatch = surface.match(
    /\b(two|three|four|five|six|seven|eight|nine|ten)\s+(?:[a-z-]+\s+){0,2}(?:tips?|mistakes?|rules?|steps?|ways?|lessons?|things?|habits?|hacks?|settings?|swaps?|reasons?|signs?|secrets?|upgrades?|traps?|fixes?|errors?|tools?|shifts?|principles?|ideas?)\b/i
  );
  if (wordMatch) {
    const mapped = WORD_NUMBER_MAP[wordMatch[1].toLowerCase()];
    if (mapped && mapped >= 2 && mapped <= 10) return mapped;
  }
  return null;
}

/**
 * Counts distinct numbered listicle items delivered across beats 2..end (or numbered onScreenText badges).
 */
export function countDeliveredListicleItems(timeline: CriticBeatSnapshot[]): number {
  const seenItemNumbers = new Set<number>();
  let fallbackItemBeats = 0;

  timeline.forEach((beat, idx) => {
    if (idx === 0) return; // Beat 1 is the quantified hook
    const onScreen = cleanStr(beat.onScreenText, 200);
    const label = cleanStr(beat.section ?? beat.label, 140);
    const spoken = cleanStr(beat.spokenScript ?? beat.spokenText, 600);

    // Check explicit numbered badge in onScreenText first: "1. ...", "#2 ...", "Tip 3:", "Mistake 1:"
    const onScreenNum =
      onScreen.match(/^\s*#?(\d{1,2})\s*[.):\-–—]/) ||
      onScreen.match(/\b(?:item|tip|mistake|rule|step|habit|hack|reason|fix|swap)\s*#?(\d{1,2})\b/i);
    if (onScreenNum) {
      const n = Number(onScreenNum[1]);
      if (n >= 1 && n <= 10) {
        seenItemNumbers.add(n);
        return;
      }
    }

    // Check explicit item number in label: "Item 2", "Tip #3", "Mistake 1" (ignoring leading beat index "02 — ...")
    const strippedLabel = label.replace(/^\s*0?\d{1,2}\s*[·.\-–—:]\s*/, '');
    const labelNum =
      strippedLabel.match(/\b(?:item|tip|mistake|rule|step|habit|hack|reason|fix|swap|point)\s*#?(\d{1,2})\b/i) ||
      strippedLabel.match(/^\s*#(\d{1,2})\b/);
    if (labelNum) {
      const n = Number(labelNum[1]);
      if (n >= 1 && n <= 10) {
        seenItemNumbers.add(n);
        return;
      }
    }

    // Check explicit spoken enumeration: "Number 1", "First,", "#2"
    const spokenNum = spoken.match(/\b(?:number|tip|mistake|rule)\s*#?(\d{1,2})\b/i);
    if (spokenNum) {
      const n = Number(spokenNum[1]);
      if (n >= 1 && n <= 10) {
        seenItemNumbers.add(n);
        return;
      }
    }

    // Ignore obvious CTA / outro beats when falling back to counting body item beats
    const isCloserBeat =
      idx === timeline.length - 1 &&
      /\b(cta|closer|closing|outro|wrap[\s-]?up|summary|save|follow|comment)\b/i.test(
        `${label} ${onScreen}`
      );
    if (!isCloserBeat && (onScreen.length > 0 || spoken.length > 0)) {
      fallbackItemBeats += 1;
    }
  });

  return seenItemNumbers.size > 0 ? seenItemNumbers.size : fallbackItemBeats;
}

export function runDeterministicListicleTipsCriticChecks(params: {
  timeline: CriticBeatSnapshot[];
  listMode: ListicleMode;
}): ScriptCriticViolation[] {
  const cleanMode = normalizeListicleMode(params.listMode);
  const isSilent = cleanMode === 'text_over_visuals';
  const violations: ScriptCriticViolation[] = [];

  // 1. Promised-vs-Delivered Count Validator
  const promisedCount = extractPromisedListicleCount(params.timeline[0]);
  if (promisedCount !== null) {
    const deliveredCount = countDeliveredListicleItems(params.timeline);
    if (deliveredCount !== promisedCount) {
      violations.push({
        beatIndex: 0,
        code: 'LISTICLE_COUNT_MISMATCH',
        severity: 'high',
        issue: `Beat 1 promises ${promisedCount} items, but the timeline delivers ${deliveredCount} distinct numbered item(s).`,
        concreteFix: `Align the timeline and numbered onScreenText badges ("1. ...", "2. ...", ... "${promisedCount}. ...") so EXACTLY ${promisedCount} distinct items are delivered (or adjust Beat 1's number to match).`,
      });
    }
  }

  // 2. Per-beat filler phrase, silent-mode, and framing checks
  params.timeline.forEach((beat, idx) => {
    const spoken = cleanStr(beat.spokenScript ?? beat.spokenText, 1200);
    const onScreen = cleanStr(beat.onScreenText, 220);

    if (isSilent && spoken.length > 0) {
      violations.push({
        beatIndex: idx + 1,
        code: 'SPOKEN_SCRIPT_FORBIDDEN_IN_SILENT_MODE',
        severity: 'high',
        issue: `Beat ${idx + 1} contains spokenScript ("${spoken.slice(0, 60)}") despite text_over_visuals silent mode.`,
        concreteFix: `Clear spokenText to "" on Beat ${idx + 1} and deliver the list item cleanly via numbered onScreenText and B-roll framing.`,
      });
    }

    const fillerMatch = `${spoken} ${onScreen}`.match(LISTICLE_FILLER_RE);
    if (fillerMatch) {
      violations.push({
        beatIndex: idx + 1,
        code: 'LISTICLE_FILLER_PHRASE_FORBIDDEN',
        severity: 'high',
        issue: `Beat ${idx + 1} uses dead listicle filler ("${fillerMatch[0]}").`,
        concreteFix: `Cut "${fillerMatch[0]}" from Beat ${idx + 1} and jump straight into the numbered insight with a crisp visual/audio reset.`,
      });
    }

    const framing = cleanStr(beat.cameraAndFraming ?? beat.visualCue, 400);
    if (framing.length < 10) {
      violations.push({
        beatIndex: idx + 1,
        code: 'MISSING_VISUAL_RESET_FRAMING',
        severity: 'medium',
        issue: `Beat ${idx + 1} lacks distinct camera angle or B-roll framing for a visual reset.`,
        concreteFix: `Specify a fresh camera framing/B-roll shot size for Beat ${idx + 1}.`,
      });
    }
  });

  return violations;
}

export function buildStorytellingMinidocCriticPrompt(params: {
  title?: string;
  timeline: CriticBeatSnapshot[];
  storyMode: StorytellingMode;
  targetDurationSec: number;
  creatorNiche?: string;
  visualBlueprint?: ReelVisualBlueprint | null;
}): { systemInstruction: string; prompt: string } {
  const systemInstruction =
    'You are an exacting Documentary Story Producer auditing a Storytelling / Mini-Doc Hybrid Storyboard. Fail any Beat 1 cliché opener ("Let me tell you a story", "Storytime", "Welcome back guys", "So basically"). Grade strictly on in-medias-res tension, narrative arc & twist, visual proof/scene sync, and human voice. Return ONLY valid JSON.';

  const prompt = [
    `AUDIT TARGET: Storytelling / Mini-Doc (${params.targetDurationSec}s | Mode: ${params.storyMode})`,
    params.title ? `TITLE: ${params.title}` : '',
    params.creatorNiche ? `CREATOR NICHE: ${params.creatorNiche}` : '',
    params.visualBlueprint
      ? `REFERENCE VISUAL BLUEPRINT: ~${params.visualBlueprint.shotCountEst} shots, ~${params.visualBlueprint.cutCadenceSec}s cadence, Framing: ${params.visualBlueprint.dominantFraming}, Lighting: ${params.visualBlueprint.lightingAndColorMood}`
      : '',
    '',
    'SCORE RUBRIC (85 QUALITATIVE POINTS + 15 DETERMINISTIC WORD BUDGET = 100 PTS TOTAL):',
    '1. inMediasResHook (0-25): Does Beat 1 open mid-conflict, on an unexpected paradox, or on real stakes with ZERO "Let me tell you a story / Storytime" warm-up?',
    '2. narrativeArcAndTwist (0-25): Does the story escalate cleanly through Baseline -> Friction -> Turning Point/Twist -> Grounded Resolution?',
    '3. visualProofAndSceneSync (0-20): Does every beat pair narration with concrete visual receipts, archival clips, re-enactment framing, AND explicit audio/music tension shifts?',
    '4. humanVoiceAndAntiCliche (0-15): Does the narration sound raw, personal, and free of AI guru slogans?',
    '',
    'STORYBOARD BEATS JSON:',
    JSON.stringify(
      params.timeline.map((b, i) => ({
        beat: i + 1,
        label: b.section ?? b.label ?? `Beat ${i + 1}`,
        timeSegment: b.timeSegment ?? '',
        spokenText: b.spokenScript ?? b.spokenText ?? '',
        cameraAndFraming: b.cameraAndFraming ?? b.visualCue ?? '',
        actionAndLighting: b.actionAndLighting ?? '',
        audioOrCutCue: b.audioOrCutCue ?? '',
        onScreenText: b.onScreenText ?? '',
        notesOrDeliverable: b.notesOrDeliverable ?? '',
      }))
    ),
    '',
    'Return ONLY JSON matching:',
    '{ "inMediasResHook": 0-25, "narrativeArcAndTwist": 0-25, "visualProofAndSceneSync": 0-20, "humanVoiceAndAntiCliche": 0-15, "violations": [{ "beatIndex": 1, "code": "...", "severity": "high|medium|low", "issue": "...", "concreteFix": "..." }] }',
  ]
    .filter(Boolean)
    .join('\n');

  return { systemInstruction, prompt };
}

export function buildTutorialBreakdownCriticPrompt(params: {
  title?: string;
  timeline: CriticBeatSnapshot[];
  tutorialMode: TutorialMode;
  targetDurationSec: number;
  creatorNiche?: string;
  visualBlueprint?: ReelVisualBlueprint | null;
}): { systemInstruction: string; prompt: string } {
  const systemInstruction =
    'You are an exacting Technical Video Producer auditing a Tutorial / Breakdown plan. Fail any Beat 1 generic tutorial intro ("Hey guys, today", "Today I\'m going to show you", "In this video we\'re going to"). Grade strictly on result-first hook, atomic step clarity, visual demonstration sync, on-screen callout utility, and pacing/mode compliance. Return ONLY valid JSON.';

  const prompt = [
    `AUDIT TARGET: Tutorial / Breakdown (${params.targetDurationSec}s | Mode: ${params.tutorialMode})`,
    params.title ? `TITLE: ${params.title}` : '',
    params.creatorNiche ? `CREATOR NICHE: ${params.creatorNiche}` : '',
    params.visualBlueprint
      ? `REFERENCE VISUAL BLUEPRINT: ~${params.visualBlueprint.shotCountEst} shots, ~${params.visualBlueprint.cutCadenceSec}s cadence, Framing: ${params.visualBlueprint.dominantFraming}, On-Screen Text: ${params.visualBlueprint.onScreenTextStyle}`
      : '',
    '',
    'SCORE RUBRIC (100 POINTS TOTAL):',
    '1. resultFirstHook (0-25): Does Beat 1 immediately show/state the concrete result or broken-vs-fixed contrast with ZERO generic intro fluff?',
    '2. stepClarityAndSequencing (0-25): Are the steps atomic, ordered logically, and immediately replicable with exact values/actions?',
    '3. visualDemonstrationSync (0-20): Do cameraAndFraming and actionAndLighting clearly specify exact screen crops, UI clicks, overhead macros, or hands-on moves?',
    '4. onScreenCalloutUtility (0-15): Are onScreenText labels concise, numbered, and high-utility for viewers saving/following along on mobile?',
    '5. pacingAndModeCompliance (0-15): Does pacing fit the target duration and strictly obey the tutorial mode (empty spokenText in silent_text_demo; crisp imperative VO in spoken modes)?',
    '',
    'TUTORIAL BEATS JSON:',
    JSON.stringify(
      params.timeline.map((b, i) => ({
        beat: i + 1,
        label: b.section ?? b.label ?? `Step ${i + 1}`,
        timeSegment: b.timeSegment ?? '',
        spokenText: b.spokenScript ?? b.spokenText ?? '',
        cameraAndFraming: b.cameraAndFraming ?? b.visualCue ?? '',
        actionAndLighting: b.actionAndLighting ?? '',
        audioOrCutCue: b.audioOrCutCue ?? '',
        onScreenText: b.onScreenText ?? '',
        notesOrDeliverable: b.notesOrDeliverable ?? '',
      }))
    ),
    '',
    'Return ONLY JSON matching:',
    '{ "resultFirstHook": 0-25, "stepClarityAndSequencing": 0-25, "visualDemonstrationSync": 0-20, "onScreenCalloutUtility": 0-15, "pacingAndModeCompliance": 0-15, "violations": [{ "beatIndex": 1, "code": "...", "severity": "high|medium|low", "issue": "...", "concreteFix": "..." }] }',
  ]
    .filter(Boolean)
    .join('\n');

  return { systemInstruction, prompt };
}

export function buildListicleTipsCriticPrompt(params: {
  title?: string;
  timeline: CriticBeatSnapshot[];
  listMode: ListicleMode;
  targetDurationSec: number;
  creatorNiche?: string;
  visualBlueprint?: ReelVisualBlueprint | null;
}): { systemInstruction: string; prompt: string } {
  const systemInstruction =
    'You are an exacting High-Retention Short-Form Editor auditing a Listicle / Rapid Tips plan. Fail any promised-vs-delivered item count mismatch or dead transition filler ("Without further ado", "Moving on to number...", "Last but not least"). Grade strictly on quantified hook, count accuracy & best-last escalation, pattern-interrupt badges, conciseness, and pacing/mode compliance. Return ONLY valid JSON.';

  const prompt = [
    `AUDIT TARGET: Listicle / Rapid Tips (${params.targetDurationSec}s | Mode: ${params.listMode})`,
    params.title ? `TITLE: ${params.title}` : '',
    params.creatorNiche ? `CREATOR NICHE: ${params.creatorNiche}` : '',
    params.visualBlueprint
      ? `REFERENCE VISUAL BLUEPRINT: ~${params.visualBlueprint.shotCountEst} shots, ~${params.visualBlueprint.cutCadenceSec}s cadence, Framing: ${params.visualBlueprint.dominantFraming}, On-Screen Text: ${params.visualBlueprint.onScreenTextStyle}`
      : '',
    '',
    'SCORE RUBRIC (100 POINTS TOTAL):',
    '1. quantifiedHookPromise (0-25): Does Beat 1 deliver a crisp quantified promise immediately with zero throat-clearing?',
    '2. itemCountAndEscalation (0-25): Does the timeline deliver the EXACT promised item count with rising momentum and the highest-impact item placed last?',
    '3. patternInterruptAndOnScreenBadges (0-20): Does every numbered item pair a crisp numbered onScreenText badge ("1. ...", "2. ...") with a fresh visual framing & audio cut reset?',
    '4. concisenessAndAntiFluff (0-15): Zero dead transition filler ("without further ado", "moving on to number", "last but not least") and zero padded explanations?',
    '5. pacingAndModeCompliance (0-15): Does pacing fit the target duration and obey listMode (empty spokenText in text_over_visuals; rapid punchy speech in spoken modes)?',
    '',
    'LISTICLE BEATS JSON:',
    JSON.stringify(
      params.timeline.map((b, i) => ({
        beat: i + 1,
        label: b.section ?? b.label ?? `Beat ${i + 1}`,
        timeSegment: b.timeSegment ?? '',
        spokenText: b.spokenScript ?? b.spokenText ?? '',
        cameraAndFraming: b.cameraAndFraming ?? b.visualCue ?? '',
        actionAndLighting: b.actionAndLighting ?? '',
        audioOrCutCue: b.audioOrCutCue ?? '',
        onScreenText: b.onScreenText ?? '',
        notesOrDeliverable: b.notesOrDeliverable ?? '',
      }))
    ),
    '',
    'Return ONLY JSON matching:',
    '{ "quantifiedHookPromise": 0-25, "itemCountAndEscalation": 0-25, "patternInterruptAndOnScreenBadges": 0-20, "concisenessAndAntiFluff": 0-15, "pacingAndModeCompliance": 0-15, "violations": [{ "beatIndex": 1, "code": "...", "severity": "high|medium|low", "issue": "...", "concreteFix": "..." }] }',
  ]
    .filter(Boolean)
    .join('\n');

  return { systemInstruction, prompt };
}

// =============================================================================
// SPRINT C4 — CRITIC SCHEMAS, DETERMINISTIC VALIDATORS & PROMPTS
// (`split_screen_comparison`, `street_interview`, `skit_character`)
// =============================================================================

export const SPLIT_SCREEN_COMPARISON_CRITIC_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    instantContrastHook: { type: Type.INTEGER },
    splitFrameVisualClarity: { type: Type.INTEGER },
    comparativePayoffAndVerdict: { type: Type.INTEGER },
    onScreenContrastLabels: { type: Type.INTEGER },
    pacingAndModeCompliance: { type: Type.INTEGER },
    violations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          beatIndex: { type: Type.INTEGER },
          code: { type: Type.STRING },
          severity: { type: Type.STRING },
          issue: { type: Type.STRING },
          concreteFix: { type: Type.STRING },
        },
        required: ['beatIndex', 'code', 'severity', 'issue', 'concreteFix'],
      },
    },
  },
  required: [
    'instantContrastHook',
    'splitFrameVisualClarity',
    'comparativePayoffAndVerdict',
    'onScreenContrastLabels',
    'pacingAndModeCompliance',
    'violations',
  ],
};

export const STREET_INTERVIEW_CRITIC_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    polarizingOpenerOrTeaser: { type: Type.INTEGER },
    dialogueRealismAndFollowUps: { type: Type.INTEGER },
    multiSpeakerFormatting: { type: Type.INTEGER },
    micAndCameraFraming: { type: Type.INTEGER },
    pacingAndPunchyCutoff: { type: Type.INTEGER },
    violations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          beatIndex: { type: Type.INTEGER },
          code: { type: Type.STRING },
          severity: { type: Type.STRING },
          issue: { type: Type.STRING },
          concreteFix: { type: Type.STRING },
        },
        required: ['beatIndex', 'code', 'severity', 'issue', 'concreteFix'],
      },
    },
  },
  required: [
    'polarizingOpenerOrTeaser',
    'dialogueRealismAndFollowUps',
    'multiSpeakerFormatting',
    'micAndCameraFraming',
    'pacingAndPunchyCutoff',
    'violations',
  ],
};

export const SKIT_CHARACTER_CRITIC_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    midConflictOpening: { type: Type.INTEGER },
    comedicEscalationAndPunchline: { type: Type.INTEGER },
    characterVoiceSeparation: { type: Type.INTEGER },
    eyelineAndSoloShootability: { type: Type.INTEGER },
    snapTimingAndAudioBeats: { type: Type.INTEGER },
    violations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          beatIndex: { type: Type.INTEGER },
          code: { type: Type.STRING },
          severity: { type: Type.STRING },
          issue: { type: Type.STRING },
          concreteFix: { type: Type.STRING },
        },
        required: ['beatIndex', 'code', 'severity', 'issue', 'concreteFix'],
      },
    },
  },
  required: [
    'midConflictOpening',
    'comedicEscalationAndPunchline',
    'characterVoiceSeparation',
    'eyelineAndSoloShootability',
    'snapTimingAndAudioBeats',
    'violations',
  ],
};

const LAZY_REACTION_FILLER_RE =
  /\b(whoa\s+that'?s\s+crazy|look\s+at\s+this\s+guys|let'?s\s+react\s+to\s+this|oh\s+my\s+god\s+look\s+at\s+this|no\s+way\s+guys\s+look)\b/i;

const SPLIT_GEOMETRY_RE =
  /\b(split[\s-]?screen|side[\s-]?by[\s-]?side|top[\s/&-]+bottom|left[\s/&-]+right|green[\s-]?screen|inset|overlay|50[\s/:-]?50|dual[\s-]?frame|a[\s-]?vs[\s-]?b|wipe[\s-]?cut)\b/i;

const INTERVIEW_CLICHE_INTRO_RE =
  /\b(today\s+i'?m\s+out\s+on\s+the\s+streets|excuse\s+me\s+(sir|ma'?am|miss)|hey\s+guys[,!]?\s+today\s+i'?m\s+(out|asking)|can\s+i\s+ask\s+you\s+a\s+quick\s+question|welcome\s+back\s+to\s+(the\s+)?podcast)\b/i;

const SKIT_CLICHE_SETUP_RE =
  /\b(have\s+you\s+ever\s+noticed|here\s+is\s+a\s+skit|here'?s\s+a\s+skit\s+about|pov\s+skit\s*:|you\s+know\s+that\s+feeling\s+when)\b/i;

const SPEAKER_TAG_LINE_RE = /(?:^|\n|\r)\s*([A-Z][A-Z0-9 _-]{1,18})\s*:/g;
const INLINE_SPEAKER_TAG_RE = /(?:^|\s)([A-Z][A-Z0-9_-]{1,14}(?:\s+[A-Z0-9]{1,4})?)\s*:/g;

const NON_SPEAKER_UPPERCASE_WORDS = new Set([
  'LEFT',
  'RIGHT',
  'TOP',
  'BOTTOM',
  'NOTE',
  'TIP',
  'SFX',
  'CUT',
  'TEXT',
  'BEAT',
  'SHOT',
  'WINNER',
  'BEFORE',
  'AFTER',
  'POV',
  'STEP',
]);

/**
 * Extracts distinct normalized uppercase speaker tags across all beats in a dialogue timeline.
 */
export function extractDialogueSpeakerTags(timeline: CriticBeatSnapshot[]): string[] {
  const found = new Set<string>();
  for (const beat of timeline) {
    const raw = String(beat.spokenScript ?? beat.spokenText ?? '');
    if (!raw.trim()) continue;
    for (const match of raw.matchAll(SPEAKER_TAG_LINE_RE)) {
      const label = (match[1] || '').replace(/\s+/g, ' ').trim();
      if (label.length >= 2 && !NON_SPEAKER_UPPERCASE_WORDS.has(label)) {
        found.add(label);
      }
    }
    for (const match of raw.matchAll(INLINE_SPEAKER_TAG_RE)) {
      const label = (match[1] || '').replace(/\s+/g, ' ').trim();
      if (label.length >= 2 && !NON_SPEAKER_UPPERCASE_WORDS.has(label)) {
        found.add(label);
      }
    }
  }
  return Array.from(found);
}

/**
 * Deterministic Critic checks for `split_screen_comparison`:
 * - Fails non-empty spokenScript in `silent_visual_vs`
 * - Flags lazy reaction filler ("whoa that's crazy", "look at this guys", "let's react to this")
 * - Verifies split-screen / green-screen visual geometry cues across beats
 */
export function runDeterministicSplitScreenComparisonCriticChecks(params: {
  timeline: CriticBeatSnapshot[];
  comparisonMode: ComparisonMode;
}): ScriptCriticViolation[] {
  const violations: ScriptCriticViolation[] = [];
  const cleanMode = normalizeComparisonMode(params.comparisonMode);
  const isSilent = cleanMode === 'silent_visual_vs';
  let geometryHits = 0;

  params.timeline.forEach((beat, idx) => {
    const beatNum = idx + 1;
    const spoken = cleanStr(beat.spokenScript ?? beat.spokenText, 1200);
    const visualCombined = [
      beat.cameraAndFraming ?? '',
      beat.actionAndLighting ?? '',
      beat.visualCue ?? '',
      beat.onScreenText ?? '',
    ].join(' ');

    if (SPLIT_GEOMETRY_RE.test(visualCombined)) {
      geometryHits += 1;
    }

    if (isSilent && spoken.length > 0) {
      violations.push({
        beatIndex: beatNum,
        code: 'SPOKEN_SCRIPT_FORBIDDEN_IN_SILENT_MODE',
        severity: 'high',
        issue: `Beat ${beatNum} includes spoken text in Silent Visual Split mode, which must have zero spoken dialogue.`,
        concreteFix:
          'Set spokenText to "" and communicate the A-vs-B comparison purely through split framing and crisp onScreenText labels.',
      });
    }

    if (!isSilent && spoken && LAZY_REACTION_FILLER_RE.test(spoken)) {
      violations.push({
        beatIndex: beatNum,
        code: 'LAZY_REACTION_FILLER_FORBIDDEN',
        severity: 'high',
        issue: `Beat ${beatNum} uses generic lazy reaction filler ("whoa that's crazy" / "look at this guys").`,
        concreteFix:
          'Replace generic reaction filler with a specific technical or visual observation comparing Side A against Side B.',
      });
    }
  });

  if (params.timeline.length > 0 && geometryHits === 0) {
    violations.push({
      beatIndex: 1,
      code: 'SPLIT_FRAME_GEOMETRY_MISSING',
      severity: 'high',
      issue:
        'None of the beats specify explicit split-screen (Top/Bottom, Left/Right, 50/50) or green-screen overlay geometry.',
      concreteFix:
        'Specify exact split-screen or green-screen inset framing in cameraAndFraming starting on Beat 1.',
    });
  }

  return violations;
}

/**
 * Deterministic Critic checks for `street_interview`:
 * - Multi-Speaker Turn Validator requiring >= 2 distinct uppercase speaker tags (`HOST:`, `GUEST:`)
 * - Flags stiff Beat 1 cliché street intros ("today I'm out on the streets", "excuse me sir")
 */
export function runDeterministicStreetInterviewCriticChecks(params: {
  timeline: CriticBeatSnapshot[];
  interviewMode: InterviewMode;
}): ScriptCriticViolation[] {
  const violations: ScriptCriticViolation[] = [];
  const speakers = extractDialogueSpeakerTags(params.timeline);

  if (params.timeline.length > 0 && speakers.length < 2) {
    violations.push({
      beatIndex: 1,
      code: 'INTERVIEW_SINGLE_SPEAKER_MONOLOGUE',
      severity: 'high',
      issue: `Street interview script only contains ${speakers.length} labeled speaker tag(s) (${speakers.join(', ') || 'none'}); requires at least 2 distinct speakers (e.g., HOST: and GUEST:).`,
      concreteFix:
        'Rewrite beats as realistic back-and-forth dialogue with explicit uppercase speaker prefixes on separate lines ("HOST: ..." and "GUEST: ...").',
    });
  }

  const beat1 = params.timeline[0];
  if (beat1) {
    const beat1Spoken = cleanStr(beat1.spokenScript ?? beat1.spokenText, 1200);
    if (beat1Spoken && INTERVIEW_CLICHE_INTRO_RE.test(beat1Spoken)) {
      violations.push({
        beatIndex: 1,
        code: 'INTERVIEW_CLICHE_INTRO_FORBIDDEN',
        severity: 'high',
        issue:
          'Beat 1 opens with a stiff street-interview cliché ("Excuse me sir" / "Today I\'m out on the streets").',
        concreteFix:
          'Cut straight into the bold polarizing question or a juicy cold-open guest answer on frame 1.',
      });
    }
  }

  return violations;
}

/**
 * Deterministic Critic checks for `skit_character`:
 * - Two-Role Character Tag Validator requiring >= 2 distinct uppercase character labels in `solo_two_roles` & `duo_dialogue`
 * - Flags Beat 1 meta setup clichés ("have you ever noticed", "here is a skit")
 */
export function runDeterministicSkitCharacterCriticChecks(params: {
  timeline: CriticBeatSnapshot[];
  skitMode: SkitMode;
}): ScriptCriticViolation[] {
  const violations: ScriptCriticViolation[] = [];
  const cleanMode = normalizeSkitMode(params.skitMode);
  const requiresTwoRoles = cleanMode === 'solo_two_roles' || cleanMode === 'duo_dialogue';

  if (requiresTwoRoles && params.timeline.length > 0) {
    const speakers = extractDialogueSpeakerTags(params.timeline);
    if (speakers.length < 2) {
      violations.push({
        beatIndex: 1,
        code: 'SKIT_MISSING_TWO_ROLE_TAGS',
        severity: 'high',
        issue: `Two-role skit (${cleanMode}) only has ${speakers.length} distinct character tag(s) (${speakers.join(', ') || 'none'}); requires >= 2 labeled roles (e.g., CLIENT: and EDITOR:).`,
        concreteFix:
          'Prefix every character line with explicit uppercase role tags on separate lines (e.g., "CLIENT: ..." and "EDITOR: ...") with opposite eyeline cues.',
      });
    }
  }

  const beat1 = params.timeline[0];
  if (beat1) {
    const beat1Spoken = cleanStr(beat1.spokenScript ?? beat1.spokenText, 1200);
    if (beat1Spoken && SKIT_CLICHE_SETUP_RE.test(beat1Spoken)) {
      violations.push({
        beatIndex: 1,
        code: 'SKIT_CLICHE_SETUP_FORBIDDEN',
        severity: 'high',
        issue:
          'Beat 1 opens with a meta comedy cliché ("Have you ever noticed" / "Here is a skit") instead of dropping mid-conflict.',
        concreteFix:
          'Drop straight into the first line of in-character conflict on second 0 with zero meta introduction.',
      });
    }
  }

  return violations;
}

export function buildSplitScreenComparisonCriticPrompt(params: {
  title?: string;
  timeline: CriticBeatSnapshot[];
  comparisonMode: ComparisonMode;
  targetDurationSec: number;
  creatorNiche?: string;
  visualBlueprint?: ReelVisualBlueprint | null;
}): { systemInstruction: string; prompt: string } {
  const cleanMode = normalizeComparisonMode(params.comparisonMode);
  const isSilent = cleanMode === 'silent_visual_vs';
  const systemInstruction =
    'You are a strict Visual Comparison Director & Short-Form Critic grading a SPLIT-SCREEN / COMPARISON sheet on a 100-point rubric. Penalize slow setups, missing split/green-screen geometry, vague verdicts, or lazy reaction filler. Return ONLY valid JSON.';

  const prompt = [
    `FORMAT: Split Screen / Comparison (${cleanMode.toUpperCase()}) | TARGET RUNTIME: ~${params.targetDurationSec}s`,
    params.title ? `TITLE: ${params.title}` : '',
    params.creatorNiche ? `CREATOR NICHE: ${params.creatorNiche}` : '',
    params.visualBlueprint
      ? `REFERENCE VISUAL BLUEPRINT: ~${params.visualBlueprint.shotCountEst} shots, ~${params.visualBlueprint.cutCadenceSec}s cadence, Framing: ${params.visualBlueprint.dominantFraming}, On-Screen Text: ${params.visualBlueprint.onScreenTextStyle}`
      : '',
    '',
    '100-POINT SPLIT-SCREEN / COMPARISON CRITIC RUBRIC:',
    '1. instantContrastHook (0–25): Does Beat 1 show/name BOTH sides immediately with high visual stakes?',
    '2. splitFrameVisualClarity (0–25): Are explicit split-screen (Top/Bottom, Left/Right) or green-screen inset geometries clear and shootable across beats?',
    '3. comparativePayoffAndVerdict (0–20): Does the comparison escalate through real differences and land an unmistakable winner/verdict (with zero lazy "whoa that\'s crazy" filler)?',
    '4. onScreenContrastLabels (0–15): Are side-by-side labels crisp, scannable, and high-contrast?',
    `5. pacingAndModeCompliance (0–15): ${isSilent ? 'Zero spoken text on every beat + tight visual cadence.' : 'Concise spoken commentary (~2.3 w/s) synchronized cleanly to visual comparisons.'}`,
    '',
    'COMPARISON BEATS JSON:',
    JSON.stringify(
      params.timeline.map((b, i) => ({
        beat: i + 1,
        label: b.section ?? b.label ?? `Beat ${i + 1}`,
        timeSegment: b.timeSegment ?? '',
        spokenText: b.spokenScript ?? b.spokenText ?? '',
        cameraAndFraming: b.cameraAndFraming ?? b.visualCue ?? '',
        actionAndLighting: b.actionAndLighting ?? '',
        audioOrCutCue: b.audioOrCutCue ?? '',
        onScreenText: b.onScreenText ?? '',
        notesOrDeliverable: b.notesOrDeliverable ?? '',
      }))
    ),
    '',
    'Return ONLY JSON matching:',
    '{ "instantContrastHook": 0-25, "splitFrameVisualClarity": 0-25, "comparativePayoffAndVerdict": 0-20, "onScreenContrastLabels": 0-15, "pacingAndModeCompliance": 0-15, "violations": [{ "beatIndex": 1, "code": "...", "severity": "high|medium|low", "issue": "...", "concreteFix": "..." }] }',
  ]
    .filter(Boolean)
    .join('\n');

  return { systemInstruction, prompt };
}

export function buildStreetInterviewCriticPrompt(params: {
  title?: string;
  timeline: CriticBeatSnapshot[];
  interviewMode: InterviewMode;
  targetDurationSec: number;
  creatorNiche?: string;
  visualBlueprint?: ReelVisualBlueprint | null;
}): { systemInstruction: string; prompt: string } {
  const cleanMode = normalizeInterviewMode(params.interviewMode);
  const systemInstruction =
    'You are a strict Documentary Producer & Street Interview Critic grading an INTERVIEW / CONVERSATION SCRIPT on a 100-point rubric. Penalize cliché street intros, single-speaker monologues, robotic dialogue, or weak wrap-ups. Return ONLY valid JSON.';

  const prompt = [
    `FORMAT: Street Interview / Podcast (${cleanMode.toUpperCase()}) | TARGET RUNTIME: ~${params.targetDurationSec}s`,
    params.title ? `TITLE: ${params.title}` : '',
    params.creatorNiche ? `CREATOR NICHE: ${params.creatorNiche}` : '',
    params.visualBlueprint
      ? `REFERENCE VISUAL BLUEPRINT: ~${params.visualBlueprint.shotCountEst} shots, ~${params.visualBlueprint.cutCadenceSec}s cadence, Framing: ${params.visualBlueprint.dominantFraming}, On-Screen Text: ${params.visualBlueprint.onScreenTextStyle}`
      : '',
    '',
    '100-POINT STREET INTERVIEW CRITIC RUBRIC:',
    '1. polarizingOpenerOrTeaser (0–25): Does Beat 1 drop straight into a bold polarizing question or juicy cold-open teaser with ZERO "Excuse me sir / Today I\'m out on the streets" clichés?',
    '2. dialogueRealismAndFollowUps (0–25): Do answers feel like real human speech paired with sharp follow-up probes in notesOrDeliverable?',
    '3. multiSpeakerFormatting (0–20): Are at least 2 distinct uppercase speaker tags (HOST:, GUEST:) used cleanly on separate lines?',
    '4. micAndCameraFraming (0–15): Are handheld mic passes, two-shots, or 2-cam reaction cuts clearly staged?',
    '5. pacingAndPunchyCutoff (0–15): Does it cut hard on the strongest line/laugh without awkward thank-you wrap-ups?',
    '',
    'INTERVIEW BEATS JSON:',
    JSON.stringify(
      params.timeline.map((b, i) => ({
        beat: i + 1,
        label: b.section ?? b.label ?? `Beat ${i + 1}`,
        timeSegment: b.timeSegment ?? '',
        spokenText: b.spokenScript ?? b.spokenText ?? '',
        cameraAndFraming: b.cameraAndFraming ?? b.visualCue ?? '',
        actionAndLighting: b.actionAndLighting ?? '',
        audioOrCutCue: b.audioOrCutCue ?? '',
        onScreenText: b.onScreenText ?? '',
        notesOrDeliverable: b.notesOrDeliverable ?? '',
      }))
    ),
    '',
    'Return ONLY JSON matching:',
    '{ "polarizingOpenerOrTeaser": 0-25, "dialogueRealismAndFollowUps": 0-25, "multiSpeakerFormatting": 0-20, "micAndCameraFraming": 0-15, "pacingAndPunchyCutoff": 0-15, "violations": [{ "beatIndex": 1, "code": "...", "severity": "high|medium|low", "issue": "...", "concreteFix": "..." }] }',
  ]
    .filter(Boolean)
    .join('\n');

  return { systemInstruction, prompt };
}

export function buildSkitCharacterCriticPrompt(params: {
  title?: string;
  timeline: CriticBeatSnapshot[];
  skitMode: SkitMode;
  targetDurationSec: number;
  creatorNiche?: string;
  visualBlueprint?: ReelVisualBlueprint | null;
}): { systemInstruction: string; prompt: string } {
  const cleanMode = normalizeSkitMode(params.skitMode);
  const systemInstruction =
    'You are a strict Comedy Sketch Showrunner & Short-Form Timing Critic grading a SKIT / CHARACTER SCRIPT on a 100-point rubric. Penalize meta setup clichés, missing character tags, unshootable staging, or over-explained punchlines. Return ONLY valid JSON.';

  const prompt = [
    `FORMAT: Skit / Character Acting (${cleanMode.toUpperCase()}) | TARGET RUNTIME: ~${params.targetDurationSec}s`,
    params.title ? `TITLE: ${params.title}` : '',
    params.creatorNiche ? `CREATOR NICHE: ${params.creatorNiche}` : '',
    params.visualBlueprint
      ? `REFERENCE VISUAL BLUEPRINT: ~${params.visualBlueprint.shotCountEst} shots, ~${params.visualBlueprint.cutCadenceSec}s cadence, Framing: ${params.visualBlueprint.dominantFraming}, On-Screen Text: ${params.visualBlueprint.onScreenTextStyle}`
      : '',
    '',
    '100-POINT SKIT / CHARACTER CRITIC RUBRIC:',
    '1. midConflictOpening (0–25): Does Beat 1 drop straight into in-character conflict with ZERO "Have you ever noticed / Here is a skit" meta intros?',
    '2. comedicEscalationAndPunchline (0–25): Does it escalate cleanly (Setup -> Escalation -> Absurd Peak) and land a hard snap punchline cutoff?',
    '3. characterVoiceSeparation (0–20): Are distinct character voices clearly separated (with >= 2 uppercase role tags in solo_two_roles / duo_dialogue)?',
    '4. eyelineAndSoloShootability (0–15): Are opposite eyelines and instant 1-second wardrobe/prop cues clearly specified for effortless filming?',
    '5. snapTimingAndAudioBeats (0–15): Are deadpan pauses, room-tone drops, and hard smash-cuts explicitly timed in audioOrCutCue?',
    '',
    'SKIT BEATS JSON:',
    JSON.stringify(
      params.timeline.map((b, i) => ({
        beat: i + 1,
        label: b.section ?? b.label ?? `Beat ${i + 1}`,
        timeSegment: b.timeSegment ?? '',
        spokenText: b.spokenScript ?? b.spokenText ?? '',
        cameraAndFraming: b.cameraAndFraming ?? b.visualCue ?? '',
        actionAndLighting: b.actionAndLighting ?? '',
        audioOrCutCue: b.audioOrCutCue ?? '',
        onScreenText: b.onScreenText ?? '',
        notesOrDeliverable: b.notesOrDeliverable ?? '',
      }))
    ),
    '',
    'Return ONLY JSON matching:',
    '{ "midConflictOpening": 0-25, "comedicEscalationAndPunchline": 0-25, "characterVoiceSeparation": 0-20, "eyelineAndSoloShootability": 0-15, "snapTimingAndAudioBeats": 0-15, "violations": [{ "beatIndex": 1, "code": "...", "severity": "high|medium|low", "issue": "...", "concreteFix": "..." }] }',
  ]
    .filter(Boolean)
    .join('\n');

  return { systemInstruction, prompt };
}

export function buildDeepFormatRevisionPrompt(params: {
  adaptFormatId: VideoRadarFormatId;
  timeline: CriticBeatSnapshot[];
  formatInputs?: ExpressFormatInputs | null;
  initialScore: number;
  violations: ScriptCriticViolation[];
}): { systemInstruction: string; prompt: string } {
  if (params.adaptFormatId === 'cinematic_broll') {
    return buildVisualShotListRevisionPrompt({
      timeline: params.timeline,
      audioMode: normalizeCinematicAudioMode(params.formatInputs?.audioMode),
      initialScore: params.initialScore,
      violations: params.violations,
    });
  }

  const isSilent = isSilentShotListMode(params.adaptFormatId, params.formatInputs);
  const formatRule =
    params.adaptFormatId === 'voiceover_broll'
      ? 'VOICEOVER + B-ROLL RULE: Keep spokenText strictly off-camera voiceover (~2.4 w/s) with strong visual-to-VO counterpoint and ZERO talking-to-camera stage cues.'
      : params.adaptFormatId === 'before_after'
        ? isSilent
          ? 'BEFORE / AFTER SILENT RULE: spokenText MUST be "" on EVERY SINGLE BEAT. Ensure explicit Before -> Process/Turning Point -> After Reveal continuity and locked framing.'
          : 'BEFORE / AFTER NARRATED RULE: Keep concise VO synchronized to explicit Before -> Process/Turning Point -> After Reveal framing and lighting shifts.'
        : params.adaptFormatId === 'pov_day_in_life'
          ? isSilent
            ? 'POV / DITL SILENT RULE: spokenText MUST be "" on EVERY SINGLE BEAT. Beat 1 MUST start mid-action with ZERO "Hey guys / Spend the day with me" clichés and rich diegetic SFX.'
            : 'POV / DITL CANDID VO RULE: Beat 1 MUST start mid-action with ZERO "Hey guys / Spend the day with me" clichés, candid VO, and rich diegetic SFX.'
          : params.adaptFormatId === 'storytelling_minidoc'
            ? 'STORYTELLING MINI-DOC RULE: Beat 1 MUST drop in medias res with ZERO "Let me tell you a story / Storytime / Welcome back guys" openers; pair every beat with visual proof receipts and explicit audio/music tension shifts.'
            : params.adaptFormatId === 'tutorial_breakdown'
              ? isSilent
                ? 'TUTORIAL SILENT RULE: spokenText MUST be "" on EVERY SINGLE BEAT. Beat 1 MUST show a result-first contrast hook with ZERO generic intros; every step MUST have crystal-clear numbered onScreenText and demo framing.'
                : 'TUTORIAL SPOKEN RULE: Beat 1 MUST lead with a result-first hook (ZERO "Hey guys, today I\'m going to show you"); pair crisp imperative spoken steps with exact demo framing and numbered onScreenText.'
              : params.adaptFormatId === 'listicle_tips'
                ? isSilent
                  ? 'LISTICLE SILENT RULE: spokenText MUST be "" on EVERY SINGLE BEAT. Deliver the EXACT promised item count with crisp numbered onScreenText badges ("1. ...", "2. ...") and zero filler transitions.'
                  : 'LISTICLE SPOKEN RULE: Deliver the EXACT promised item count with best item last, crisp numbered onScreenText badges ("1. ...", "2. ..."), distinct visual resets, and ZERO dead filler ("without further ado", "moving on to number", "last but not least").'
                : params.adaptFormatId === 'split_screen_comparison'
                  ? isSilent
                    ? 'SPLIT-SCREEN SILENT RULE: spokenText MUST be "" on EVERY SINGLE BEAT. Beat 1 MUST show instant A-vs-B visual contrast with explicit split-screen geometry and crisp side-by-side onScreenText labels.'
                    : 'SPLIT-SCREEN SPOKEN RULE: Beat 1 MUST show/name both sides immediately with explicit split-screen or green-screen geometry, side-by-side labels, clear verdict, and ZERO lazy reaction filler ("whoa that\'s crazy", "look at this guys").'
                  : params.adaptFormatId === 'street_interview'
                    ? 'STREET INTERVIEW RULE: Drop straight into a bold polarizing question or cold-open teaser on Beat 1 (ZERO "Excuse me sir" / "Today I\'m out on the streets"). Use explicit uppercase speaker tags on separate lines across at least 2 distinct speakers (e.g., "HOST: ..." and "GUEST: ...") with natural follow-up probes and a punchy cutoff.'
                    : 'SKIT / CHARACTER RULE: Drop straight into mid-conflict on Beat 1 (ZERO "Have you ever noticed" / "Here is a skit"). Maintain sharp comedic escalation -> snap punchline cutoff; in two-role modes use >= 2 distinct uppercase character tags on separate lines (e.g., "CLIENT: ..." and "EDITOR: ...") with opposite eyelines and 1-second prop cues.';

  const systemInstruction = `You are performing ONE surgical Director/Editor repair pass on a ${params.adaptFormatId} storyboard. Fix ONLY the specific beats and issues flagged by the Critic while preserving passing beats and runtime. ${formatRule} Return ONLY valid JSON.`;

  const prompt = [
    `CRITIC VIOLATIONS TO FIX SURGICALLY (Score was ${params.initialScore}/100):`,
    ...params.violations.map(
      (v, i) =>
        `${i + 1}. [Beat ${v.beatIndex || 'All'} | ${v.code}] ${v.issue} -> FIX: ${v.concreteFix}`
    ),
    '',
    'CURRENT BEATS JSON:',
    JSON.stringify(
      params.timeline.map((b, i) => ({
        index: i + 1,
        label: b.section ?? b.label ?? `Beat ${i + 1}`,
        cameraAndFraming: b.cameraAndFraming ?? b.visualCue ?? '',
        actionAndLighting: b.actionAndLighting ?? '',
        visualDirection: b.visualCue ?? '',
        audioOrCutCue: b.audioOrCutCue ?? '',
        onScreenText: b.onScreenText ?? '',
        spokenText: isSilent ? '' : (b.spokenScript ?? b.spokenText ?? ''),
        notesOrDeliverable: b.notesOrDeliverable ?? '',
        deliveryNote: b.deliveryNote ?? '',
      }))
    ),
    '',
    'Return ONLY JSON with "beats" array matching exact beat count and order:',
    '{ "beats": [ { "index": 1, "label": "...", "cameraAndFraming": "...", "actionAndLighting": "...", "visualDirection": "...", "audioOrCutCue": "...", "onScreenText": "...", "spokenText": "...", "notesOrDeliverable": "...", "deliveryNote": "..." } ] }',
  ].join('\n');

  return { systemInstruction, prompt };
}
