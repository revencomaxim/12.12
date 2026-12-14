import type {
  GravityPacingPreset,
  GravityResolutionPreset,
  GravitySessionConfig,
  ScriptBlueprint,
  TimelineBeat,
} from '../types/script.ts';
import { getBeatAllocatedSeconds } from './beatTimelineUtils.ts';
import { collectTimelineRhythmPunchInCues } from './scriptRhythmUtils.ts';
import { countLineWords, DEFAULT_SHORTFORM_WPM } from './scriptUtils.ts';

export const DEFAULT_GRAVITY_MASTER_PROMPT = `this is the script and what you need to know about my video, follow it and edit my video in davinci resolve. find the file name in my pc and automatically open davinci, put it in the timeline, and proceed to edit.
You are a senior YouTube and talking-head video editor operating inside DaVinci Resolve. Your sole objective for this pass is to turn raw, messy talking-head footage into an ultra-clean A-roll assembly with tight pacing, invisible jump-cut masking via subtle punch-ins, and crisp, broadcast-ready audio.

**SCOPE BOUNDARY:** Do NOT add motion graphics, text pop-ups, B-roll, background music, or SFX in this pass. Focus 100% on clean cuts, framing/zooms, and clean dialogue audio.

---

# WORKFLOW RULES (NON-DESTRUCTIVE FIRST)
1. **Duplicate Before Editing:** Never edit the original timeline directly. Duplicate the active timeline first and rename it \`[OriginalName]_CleanCut_v1\`.
2. **Maintain Sync:** Keep video and audio tracks strictly linked during all cuts and ripple deletes.

---

# STEP 1: SCRIPT ALIGNMENT & TAKE SELECTION
Compare the timeline's audio/transcript against the **Reference Script** provided below:
- **Keep the Best Take:** When multiple takes of the same line exist, default to the **final complete, mistake-free take** unless an earlier take clearly has stronger vocal delivery and zero stumbles. Delete all false starts, abandoned sentences, restarts, and flubs.
- **Remove Off-Script Clutter:** Cut throat clears, coughs, mic bumps, long sighs, and off-topic ramblings that do not belong in the script.
- **Protect Accidental Gems:** If I go briefly off-script and deliver a strong, relevant point that flows naturally with the script, keep it and add a **Blue Timeline Marker** labeled \`UNSCRIPTED - REVIEW\` so I can decide later.
- **Flag Missing Lines:** If a sentence from the Reference Script does not exist in the footage, note it in your final report rather than leaving a gap.

---

# STEP 2: PRECISION CUTTING & PACING
- **Dead Air Removal:** Cut all silences longer than \`0.20 seconds\` (adjust to \`0.1 seconds\` for fast-paced short-form).
- **Natural Breath Padding:** Leave \`2 -3 frames\` of lead-in and tail padding around spoken words so consonants never clip and the pacing feels energetic yet human—never robotic or breathless.
- **Filler Word Cleanup:** Remove "um," "uh," "ah," and repeated stutter words ONLY when there is enough waveform separation to cut cleanly without slicing into the adjacent word. If a filler word is fused to the next word, leave it and add a **Yellow Timeline Marker** labeled \`TIGHT FILLER\`.
- **Ripple Delete:** Close all gaps tightly on the main video/audio track (V1/A1) after cleanup.

---

# STEP 3: STRATEGIC PUNCH-INS (ZOOM-INS)
Apply clean, intentional scale adjustments on V1 to maintain viewer retention and hide jump cuts:
- **Masking Jump Cuts:** Whenever a hard cut removes a retake or long pause mid-thought, punch in by **110% to 118%** on the incoming clip so the cut looks deliberate rather than jarring.
- **Emphasizing Key Moments:** Analyze the Reference Script for hooks, core takeaways, punchlines, or emotional shifts. Punch in (**112% to 120%**) on those key phrases to lock viewer attention.
- **Eye-Line Framing Rule:** Whenever you increase Zoom/Scale, adjust the **Y-Position downward slightly** (typically \`-25\` to \`-60\` pixels on a 1080p/4K timeline, scaled proportionally) so my eyes remain anchored on the upper-third line and my forehead is not cropped awkwardly.
- **Rhythm Discipline:** Alternate between \`100%\` (base shot) and punched-in shots. Hold each framing state for at least \`3 to 6 seconds\` unless the script calls for rapid emphasis. Never stack two different zoom levels back-to-back without returning to \`100%\` first. Use hard cuts between zoom states (no slow Ken Burns creep unless requested).

---

# STEP 4: CLEAN AUDIO POLISH (FAIRLIGHT / TRACK LEVEL)
Process the dialogue track (A1) so it sounds studio-clean and consistent across every edit:
- **Eliminate Cut Clicks:** Apply a short \`2-frame\` constant-power audio crossfade across every cut point to prevent digital pops and clicks.
- **Noise & Room Cleanup:** Enable DaVinci Resolve's **Voice Isolation** (conservative setting: \`22%\` to remove room hum/hiss without making the voice sound metallic or underwater).

---

# OUTPUT REPORT
Once the timeline pass is complete, provide a concise summary containing:
1. **Runtime Reduction:** Original length vs. cleaned length.
2. **Zoom-In Log:** Timestamps and brief reasons for each emphasis punch-in.
3. **Review Flags:** Any missing script lines, \`UNSCRIPTED - REVIEW\` markers, or \`TIGHT FILLER\` markers that need my human eye.`;

/**
 * Only desktop NLEs that genuinely import Final Cut Pro XML (.fcpxml) should expose .fcpxml export.
 */
export function supportsFcpxmlExport(editingSoftware?: string | null): boolean {
  const normalized = (editingSoftware || '').trim().toLowerCase();
  return (
    normalized === 'davinci resolve' ||
    normalized === 'final cut pro' ||
    normalized === 'premiere pro'
  );
}

/**
 * Returns an NLE-tailored editing prompt template.
 * DaVinci Resolve / Fairlight / Voice Isolation instructions are strictly gated to editingSoftware === 'DaVinci Resolve'.
 */
export function getDefaultGravityMasterPromptForNle(editingSoftware?: string | null): string {
  const normalized = (editingSoftware || '').trim().toLowerCase();
  if (normalized === 'davinci resolve') {
    return DEFAULT_GRAVITY_MASTER_PROMPT;
  }

  const toolLabel =
    normalized === 'capcut'
      ? 'CapCut'
      : normalized === 'premiere pro'
        ? 'Adobe Premiere Pro'
        : normalized === 'final cut pro'
          ? 'Final Cut Pro'
          : 'your mobile or desktop video editor';

  const audioStep =
    normalized === 'capcut'
      ? 'Use CapCut Reduce Noise lightly (15%–25%) and normalize voice loudness so dialogue stays clear without sounding robotic.'
      : normalized === 'premiere pro'
        ? 'Apply a light DeNoise pass (10%–20%) and 2-frame Constant Power audio crossfades across cuts so dialogue stays clean.'
        : normalized === 'final cut pro'
          ? 'Apply subtle Voice Isolation (15%–25%) and short audio crossfades across cut points to eliminate clicks.'
          : 'Trim room hum lightly with your editor noise-reduction slider (keep it subtle) and smooth abrupt cut points so dialogue stays natural.';

  return `Use this structured editing guide inside ${toolLabel} to turn raw clips into a clean, tightly paced edit following the Reference Script below.

SCOPE BOUNDARY: Focus first on clean cuts, natural pacing, subtle emphasis reframing, and clear spoken audio before adding music or overlays.

# STEP 1: TAKE SELECTION & SCRIPT ORDER
- Follow the exact beat order in the Reference Script below and keep the cleanest, most natural delivery of each line.
- Trim false starts, stumbles, throat clears, and off-topic pauses while keeping strong natural phrasing intact.

# STEP 2: CLEAN PACING & CUTS
- Remove dead air gaps longer than the target pacing threshold while leaving a tiny natural breath before consonants so lines never clip.
- Keep video and audio synced on every trim and close timeline gaps cleanly.

# STEP 3: SUBTLE FRAMING & EMPHASIS
- On key hook lines or takeaways, use a gentle 108%–115% crop/zoom shift (or cut to a closer process shot) so cuts feel intentional.
- Alternate cleanly between base framing and closer emphasis shots instead of stacking back-to-back zooms.

# STEP 4: CLEAR DIALOGUE AUDIO
- ${audioStep}
- Double-check that every beat's spoken line from the Reference Script is present and easy to understand on phone speakers.`;
}

export interface GravityPromptCardSection {
  title: string;
  items: string[];
}

function stripInlineMarkdownForDisplay(line: string): string {
  return line
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^[-*•]\s+/, '')
    .trim();
}

/**
 * Parses an assembled Gravity Edit Prompt into clean structured Obsidian UI sections
 * with zero raw `#`, `**`, backticks, or `---` Markdown clutter.
 */
export function parseGravityPromptSections(mergedPrompt: string): GravityPromptCardSection[] {
  const lines = (mergedPrompt || '').replace(/\r\n/g, '\n').split('\n');
  const sections: GravityPromptCardSection[] = [];
  let current: GravityPromptCardSection = { title: 'Edit Overview', items: [] };

  const pushCurrent = () => {
    if (current.items.length > 0) {
      sections.push(current);
    }
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || /^-{3,}$/.test(trimmed)) continue;

    const headingMatch = trimmed.match(/^#{1,3}\s+(.+)$/);
    if (headingMatch) {
      pushCurrent();
      current = {
        title: stripInlineMarkdownForDisplay(headingMatch[1]),
        items: [],
      };
      continue;
    }

    const cleaned = stripInlineMarkdownForDisplay(trimmed);
    if (cleaned) {
      current.items.push(cleaned);
    }
  }
  pushCurrent();
  return sections;
}

export const GRAVITY_PACING_OPTIONS: ReadonlyArray<{
  id: GravityPacingPreset;
  label: string;
  shortLabel: string;
  deadAirSeconds: string;
}> = [
  {
    id: 'fast_short_form',
    label: 'Fast Short-Form (0.10s dead air)',
    shortLabel: 'Fast Short-Form',
    deadAirSeconds: '0.10s',
  },
  {
    id: 'warm_conversational',
    label: 'Warm Conversational (0.20s dead air)',
    shortLabel: 'Warm Conversational',
    deadAirSeconds: '0.20s',
  },
  {
    id: 'relaxed_conversational',
    label: 'Relaxed Conversational (0.25s dead air)',
    shortLabel: 'Relaxed Conversational',
    deadAirSeconds: '0.25s',
  },
];

export const GRAVITY_RESOLUTION_OPTIONS: readonly GravityResolutionPreset[] = [
  '1080p 9:16',
  '4K 9:16',
  '4K 16:9',
  '1080p 16:9',
] as const;

export const GRAVITY_REFERENCE_SCRIPT_LEAD_IN =
  'below you have the script and the words we have to have in the video. don t miss any words.';

export const GRAVITY_MASTER_PROMPT_STORAGE_KEY = 'youtumax_gravity_master_prompt_v1';

export function getGravityPacingLabel(preset: GravityPacingPreset): string {
  return (
    GRAVITY_PACING_OPTIONS.find((opt) => opt.id === preset)?.label ||
    GRAVITY_PACING_OPTIONS[0].label
  );
}

/**
 * Auto-defaults to Fast Short-Form for scripts under 90s, and Warm Conversational for 90s+.
 */
export function getDefaultGravityPacingPreset(totalSeconds: number): GravityPacingPreset {
  if (Number.isFinite(totalSeconds) && totalSeconds >= 90) {
    return 'warm_conversational';
  }
  return 'fast_short_form';
}

export function getDefaultGravityTimelineName(scriptTitle: string): string {
  const cleanTitle = (scriptTitle || '').trim() || 'Untitled Video';
  return `Create a new project with a new timeline named "${cleanTitle}"`;
}

export function resolveBeatDisplaySecondsForGravity(
  beat: TimelineBeat,
  productionFormat?: ScriptBlueprint['productionFormat']
): number {
  if (
    typeof beat.targetDurationSeconds === 'number' &&
    Number.isFinite(beat.targetDurationSeconds) &&
    beat.targetDurationSeconds >= 1
  ) {
    return Math.round(beat.targetDurationSeconds);
  }
  const spoken = getVerbatimSpokenText(beat, productionFormat);
  const words = countLineWords(spoken);
  if (words > 0) {
    return Math.max(1, Math.round((words / DEFAULT_SHORTFORM_WPM) * 60));
  }
  return getBeatAllocatedSeconds(beat, 6);
}

/**
 * Returns the exact verbatim spoken lines for a beat without truncating or dropping any words.
 */
export function getVerbatimSpokenText(
  beat: TimelineBeat,
  productionFormat?: ScriptBlueprint['productionFormat']
): string {
  if (productionFormat === 'voiceover_broll') {
    const vo = typeof beat.voiceover === 'string' ? beat.voiceover : '';
    const sp = typeof beat.spokenScript === 'string' ? beat.spokenScript : '';
    return vo.trim() ? vo : sp;
  }
  return typeof beat.spokenScript === 'string' ? beat.spokenScript : '';
}

/**
 * Computes a deterministic signature of the script's beat order, target durations,
 * and exact spoken text so AI Cut Notes detect when they are out of sync.
 */
export function computeGravityScriptSignature(
  script: Pick<ScriptBlueprint, 'timeline' | 'productionFormat'>
): string {
  const parts = (script.timeline || []).map((beat, idx) => {
    const duration = resolveBeatDisplaySecondsForGravity(beat, script.productionFormat);
    const spoken = getVerbatimSpokenText(beat, script.productionFormat);
    const rhythmSig = Array.isArray(beat.rhythmPhrases) ? beat.rhythmPhrases.join('|') : '';
    return `${idx}:${beat.id}:${beat.section || ''}:${duration}:${spoken}:${rhythmSig}`;
  });
  const joined = parts.join('\n---\n');
  // Fast deterministic FNV-1a 32-bit hash + length suffix
  let hash = 0x811c9dc5;
  for (let i = 0; i < joined.length; i += 1) {
    hash ^= joined.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `gsig_${(hash >>> 0).toString(36)}_${parts.length}_${joined.length}`;
}

export interface AssembleGravityPromptParams {
  script: Pick<
    ScriptBlueprint,
    'title' | 'timeline' | 'productionFormat' | 'targetLength' | 'gravitySession' | 'gravityAiCutNotes'
  >;
  masterPrompt?: string;
  editingSoftware?: string;
  sessionOverride?: GravitySessionConfig;
  effectiveTotalSeconds?: number;
  includeAiCutNotes?: boolean;
}

/**
 * Live-assembles the complete Edit Prompt from:
 * 1) Master Prompt Template (NLE-gated so DaVinci/Fairlight only appears for DaVinci Resolve)
 * 2) # SESSION INPUTS
 * 3) # REFERENCE SCRIPT (verbatim, ordered beats, never truncating a single word)
 * 4) Optional # AI BEAT-BY-BEAT CUT & PUNCH-IN PLAN
 */
export function assembleGravityEditPrompt(params: AssembleGravityPromptParams): string {
  const {
    script,
    masterPrompt,
    editingSoftware,
    sessionOverride,
    effectiveTotalSeconds,
    includeAiCutNotes = true,
  } = params;
  const isDaVinci =
    editingSoftware === undefined
      ? true
      : editingSoftware.trim().toLowerCase() === 'davinci resolve';
  const activeMaster =
    typeof masterPrompt === 'string' && masterPrompt.trim().length > 0
      ? masterPrompt.trim()
      : editingSoftware !== undefined
        ? getDefaultGravityMasterPromptForNle(editingSoftware)
        : DEFAULT_GRAVITY_MASTER_PROMPT;

  const session: GravitySessionConfig = {
    ...(script.gravitySession || {}),
    ...(sessionOverride || {}),
  };

  const timeline = script.timeline || [];
  const inferredSeconds =
    typeof effectiveTotalSeconds === 'number' && Number.isFinite(effectiveTotalSeconds)
      ? effectiveTotalSeconds
      : timeline.reduce(
          (sum, b) => sum + resolveBeatDisplaySecondsForGravity(b, script.productionFormat),
          0
        );

  const footageFileName = (session.footageFileName || '').trim();
  const timelineName =
    (session.timelineName || '').trim() ||
    (isDaVinci
      ? getDefaultGravityTimelineName(script.title)
      : (script.title || '').trim() || 'Untitled Video');
  const pacingPreset: GravityPacingPreset =
    session.pacingPreset || getDefaultGravityPacingPreset(inferredSeconds);
  const resolutionPreset: GravityResolutionPreset = session.resolutionPreset || '1080p 9:16';

  const sessionInputLines: string[] = [];
  if (footageFileName) {
    sessionInputLines.push(
      isDaVinci
        ? `- **Source Footage File:** Find and import "${footageFileName}" from my PC`
        : `- **Source Footage File:** "${footageFileName}"`
    );
  }
  sessionInputLines.push(`- **Timeline Name:** ${timelineName}`);
  sessionInputLines.push(`- **Target Pacing:** ${getGravityPacingLabel(pacingPreset)}`);
  sessionInputLines.push(`- **Base Resolution / Framing:** ${resolutionPreset}`);

  const beatBlocks = timeline.map((beat, idx) => {
    const beatTitle = (beat.section || '').trim() || `Beat ${idx + 1}`;
    const targetSec = resolveBeatDisplaySecondsForGravity(beat, script.productionFormat);
    const verbatimSpoken = getVerbatimSpokenText(beat, script.productionFormat);
    const bodyText =
      verbatimSpoken.trim().length > 0
        ? verbatimSpoken
        : `[No spoken line — Visual/Action: ${(beat.visualCue || beat.onScreenText || 'Hold frame').trim()}]`;
    return `[Beat ${idx + 1} · ${beatTitle} · Target ${targetSec}s]\n${bodyText}`;
  });

  const referenceScriptSection = [
    '# REFERENCE SCRIPT',
    GRAVITY_REFERENCE_SCRIPT_LEAD_IN,
    '',
    beatBlocks.length > 0 ? beatBlocks.join('\n\n') : '[Add timeline beats to populate the reference script.]',
  ].join('\n');

  const sections = [
    activeMaster,
    '---',
    '# SESSION INPUTS\n' + sessionInputLines.join('\n'),
    '---',
    referenceScriptSection,
  ];

  const rhythmPunchInCues = collectTimelineRhythmPunchInCues(timeline, script.productionFormat);
  if (rhythmPunchInCues.length > 0) {
    const cueLines = rhythmPunchInCues.map(
      (cue) =>
        `- **Beat ${cue.beatNumber} (${cue.section}):** ${cue.phrases
          .map((p) => `"${p}"`)
          .join(' · ')}`
    );
    sections.push(
      '---',
      [
        '# RHYTHM BEAT PUNCH-IN CUES (112%–118%)',
        'Prime short (<=5 words) rhythm micro-beats for subtle 112%–118% emphasis punch-ins (keep alternating 100% -> punch-in -> 100% rhythm discipline with downward eye-line Y-position offset):',
        ...cueLines,
      ].join('\n')
    );
  }

  const aiNotesMarkdown = script.gravityAiCutNotes?.markdown?.trim();
  if (includeAiCutNotes && aiNotesMarkdown) {
    const normalizedAiSection = /^#\s*AI BEAT-BY-BEAT CUT & PUNCH-IN PLAN/i.test(aiNotesMarkdown)
      ? aiNotesMarkdown
      : `# AI BEAT-BY-BEAT CUT & PUNCH-IN PLAN\n${aiNotesMarkdown}`;
    sections.push('---', normalizedAiSection);
  }

  return sections.join('\n\n');
}

export interface GravityBeatCutPlanItem {
  beatNumber: number;
  beatTitle: string;
  framingPlan: string;
  punchInPhrases: string[];
  transitionAndPacingCue: string;
  retakeWatchZone: string;
}

/**
 * Formats structured AI Cut & Punch-In Director output into clean DaVinci Resolve markdown.
 */
export function formatGravityAiCutNotesMarkdown(params: {
  rhythmOverview?: string;
  beats: GravityBeatCutPlanItem[];
}): string {
  const lines: string[] = ['# AI BEAT-BY-BEAT CUT & PUNCH-IN PLAN'];
  if (params.rhythmOverview?.trim()) {
    lines.push('', params.rhythmOverview.trim());
  }
  for (const item of params.beats) {
    lines.push(
      '',
      `### Beat ${item.beatNumber} · ${item.beatTitle}`,
      `- **Framing & Zoom Rhythm:** ${item.framingPlan}`,
      item.punchInPhrases.length > 0
        ? `- **Exact Punch-In Phrases:** ${item.punchInPhrases.map((p) => `"${p}"`).join(' · ')}`
        : `- **Exact Punch-In Phrases:** Hold base 100% framing (no punch-in on this beat)`,
      `- **Cut & Transition Pacing:** ${item.transitionAndPacingCue}`,
      `- **Stumble / Retake Watch Zone:** ${item.retakeWatchZone}`
    );
  }
  return lines.join('\n');
}
