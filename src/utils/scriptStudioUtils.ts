import type { ScriptBlueprint, TimelineBeat } from '../types/script.ts';
import type { ScriptCreativeBrief } from '../types/scriptBrief.ts';
import { getDifficultyLevelOption } from './scriptDifficultyModel.ts';

export type DesktopScriptCanvasMode = 'spoken' | 'two_column' | 'teleprompter';
export type DesktopInspectorTab = 'brief' | 'shoot' | 'caption' | 'edit' | 'results';

export interface ScriptStudioCanvasTab {
  id: DesktopScriptCanvasMode;
  label: string;
  title: string;
}

export const SCRIPT_STUDIO_CANVAS_TABS: readonly ScriptStudioCanvasTab[] = [
  { id: 'spoken', label: 'Write', title: 'Write Spoken Script' },
  { id: 'two_column', label: 'Shoot', title: 'Shoot Sheet (Production Cues)' },
  { id: 'teleprompter', label: 'Teleprompter', title: 'Clean Read / Teleprompter' },
] as const;

export interface QuickRewritePreset {
  id: 'punchier' | 'shorter' | 'raw' | 'custom';
  label: string;
  instruction: string;
}

export const BEAT_QUICK_REWRITE_PRESETS: readonly QuickRewritePreset[] = [
  {
    id: 'punchier',
    label: 'Punchier',
    instruction:
      'Make this beat sharper and higher-impact in the opening words with zero filler while preserving the core point.',
  },
  {
    id: 'shorter',
    label: 'Shorter',
    instruction:
      'Tighten this beat by ~30% fewer spoken words so every phrase hits faster without losing clarity.',
  },
  {
    id: 'raw',
    label: 'More Raw / Honest',
    instruction:
      'Rewrite in a candid, direct, natural conversational voice — cut any polished or scripted phrasing.',
  },
  {
    id: 'custom',
    label: 'Custom...',
    instruction: '',
  },
];

export interface TeleprompterBeatBlock {
  id: string;
  timeSegment: string;
  section: string;
  spokenText: string;
  deliveryNote?: string;
}

export function compileTeleprompterBlocks(
  timeline: TimelineBeat[] | undefined | null,
  fallbackFullSpoken?: string | null
): TeleprompterBeatBlock[] {
  const beats = Array.isArray(timeline) ? timeline : [];
  const blocks = beats
    .map((beat) => ({
      id: beat.id,
      timeSegment: (beat.timeSegment || '').trim(),
      section: (beat.section || '').trim(),
      spokenText: (beat.spokenScript || beat.voiceover || '').trim(),
      deliveryNote: (beat.deliveryNote || '').trim() || undefined,
    }))
    .filter((b) => b.spokenText.length > 0);

  if (blocks.length > 0) {
    return blocks;
  }

  const fallback = String(fallbackFullSpoken || '').trim();
  if (!fallback) return [];
  return [
    {
      id: 'teleprompter-fallback',
      timeSegment: '',
      section: 'Full Script',
      spokenText: fallback,
    },
  ];
}

export function formatFullSpokenCopyText(
  timeline: TimelineBeat[] | undefined | null,
  fallbackFullSpoken?: string | null
): string {
  const blocks = compileTeleprompterBlocks(timeline, fallbackFullSpoken);
  return blocks.map((b) => b.spokenText).join('\n\n').trim();
}

export interface CreativeBriefAnswerItem {
  key: string;
  label: string;
  value: string;
}

const BRIEF_KEY_LABELS: Record<string, string> = {
  subject: 'Topic & Angle',
  video_goal: 'Video Goal',
  goal: 'Video Goal',
  personal_proof: 'Concrete Proof',
  proofOrStory: 'Concrete Proof',
  audienceMoment: 'Viewer Moment',
  hook_angle: 'Opening Hook Angle',
  shoot_style: 'Shoot Style',
  cta: 'Call to Action',
};

function humanizeBriefKey(key: string): string {
  if (BRIEF_KEY_LABELS[key]) return BRIEF_KEY_LABELS[key];
  return key
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .trim();
}

export function buildCreativeBriefSummaryItems(
  brief: ScriptCreativeBrief | null | undefined
): CreativeBriefAnswerItem[] {
  if (!brief || !brief.answers || typeof brief.answers !== 'object') {
    return [];
  }
  const items: CreativeBriefAnswerItem[] = [];
  for (const [key, rawVal] of Object.entries(brief.answers)) {
    const value = Array.isArray(rawVal)
      ? rawVal.map((v) => String(v || '').trim()).filter(Boolean).join(', ')
      : String(rawVal || '').trim();
    if (!value) continue;
    items.push({
      key,
      label: humanizeBriefKey(key),
      value,
    });
  }
  if (brief.difficultyLevel) {
    const opt = getDifficultyLevelOption(brief.difficultyLevel);
    items.push({
      key: 'difficulty_level',
      label: 'Difficulty Level',
      value: `${opt.label} · ${opt.tagline}`,
    });
  }
  return items;
}

export function computeBeatWordCount(beat: TimelineBeat): number {
  const text = (beat.spokenScript || beat.voiceover || '').trim();
  if (!text) return 0;
  return text.split(/\s+/).filter(Boolean).length;
}

export function formatReferenceBlueprintBadge(
  script: ScriptBlueprint | null | undefined
): string | null {
  const handle = String(script?.creativeBrief?.referenceReel?.creatorHandle || '')
    .replace(/^@+/, '')
    .trim();
  if (!handle) return null;
  return `Adapted from @${handle}`;
}

/**
 * Returns true when a script uses the Shot List deliverable structure
 * (cinematic_shot_list format or cinematic_visual / text_over_broll production formats).
 * Keeps talking_head / voiceover_broll / custom_plan scripts strictly on the spoken-script canvas.
 */
export function isShotListScript(script: ScriptBlueprint | null | undefined): boolean {
  if (!script) return false;
  if (script.format === 'cinematic_shot_list') return true;
  if (
    script.productionFormat === 'cinematic_visual' ||
    script.productionFormat === 'text_over_broll'
  ) {
    return true;
  }
  return false;
}

export type StudioCanvasLayoutMode =
  | 'talking_head'
  | 'shot_list'
  | 'hybrid_storyboard'
  | 'dual_role_script';

/**
 * Resolves the Script Studio canvas layout mode for a script across all 11 formats:
 * - `'shot_list'`: visual-first Shot List (`cinematic_broll`, silent `before_after`, silent `pov_day_in_life`, silent `tutorial_breakdown`, silent `listicle_tips`, silent `split_screen_comparison`)
 * - `'hybrid_storyboard'`: side-by-side Voiceover + Visual Storyboard (`voiceover_broll`, narrated `before_after`, candid VO `pov_day_in_life`, `storytelling_minidoc`, narrated `tutorial_breakdown`, narrated `listicle_tips`, spoken `split_screen_comparison`, single-character `skit_character`)
 * - `'dual_role_script'`: multi-speaker dialogue canvas (`street_interview`, two-role `skit_character`)
 * - `'talking_head'`: Sprint B spoken-script canvas (100% untouched)
 */
export function resolveStudioCanvasMode(
  script: ScriptBlueprint | null | undefined
): StudioCanvasLayoutMode {
  if (!script) return 'talking_head';
  if (isShotListScript(script)) return 'shot_list';

  const adaptFormat = script.creativeBrief?.adaptFormatId;
  const formatInputs = script.creativeBrief?.formatInputs;

  if (adaptFormat === 'street_interview') {
    return 'dual_role_script';
  }
  if (adaptFormat === 'skit_character') {
    return formatInputs?.skitMode === 'pov_character_rant'
      ? 'hybrid_storyboard'
      : 'dual_role_script';
  }
  if (adaptFormat === 'split_screen_comparison') {
    return formatInputs?.comparisonMode === 'silent_visual_vs'
      ? 'shot_list'
      : 'hybrid_storyboard';
  }

  if (
    script.productionFormat === 'voiceover_broll' ||
    script.format === 'voiceover_broll' ||
    adaptFormat === 'voiceover_broll'
  ) {
    return 'hybrid_storyboard';
  }

  if (adaptFormat === 'before_after' && formatInputs?.revealMode === 'narrated_vo') {
    return 'hybrid_storyboard';
  }
  if (adaptFormat === 'pov_day_in_life' && formatInputs?.povStyle === 'candid_vo') {
    return 'hybrid_storyboard';
  }
  if (adaptFormat === 'storytelling_minidoc') {
    return 'hybrid_storyboard';
  }
  if (
    adaptFormat === 'tutorial_breakdown' &&
    formatInputs?.tutorialMode !== 'silent_text_demo'
  ) {
    return 'hybrid_storyboard';
  }
  if (
    adaptFormat === 'listicle_tips' &&
    formatInputs?.listMode !== 'text_over_visuals'
  ) {
    return 'hybrid_storyboard';
  }

  const timeline = Array.isArray(script.timeline) ? script.timeline : [];
  const hasRichVisualDirection = timeline.some(
    (b) =>
      Boolean((b.cameraAndFraming || '').trim()) && Boolean((b.actionAndLighting || '').trim())
  );
  const hasSpokenVo = timeline.some((b) => Boolean((b.spokenScript || b.voiceover || '').trim()));
  if (hasRichVisualDirection && hasSpokenVo) {
    return 'hybrid_storyboard';
  }

  return 'talking_head';
}

/**
 * Returns the contextual badge label for the Shot List Studio canvas.
 */
export function getShotListBadgeLabel(
  script: ScriptBlueprint | null | undefined
): string {
  const adaptFormat = script?.creativeBrief?.adaptFormatId;
  if (adaptFormat === 'split_screen_comparison') {
    return 'Silent Split-Screen Shot List';
  }
  return 'Shot List';
}

/**
 * Returns the contextual badge label for the Hybrid Storyboard Studio canvas.
 */
export function getHybridStoryboardBadgeLabel(
  script: ScriptBlueprint | null | undefined
): string {
  const adaptFormat = script?.creativeBrief?.adaptFormatId;
  if (adaptFormat === 'storytelling_minidoc') return 'Mini-Doc Storyboard';
  if (adaptFormat === 'tutorial_breakdown') return 'Tutorial Walkthrough';
  if (adaptFormat === 'listicle_tips') return 'Rapid Listicle Sheet';
  if (adaptFormat === 'split_screen_comparison') return 'Split-Screen / Reaction Sheet';
  if (adaptFormat === 'skit_character') return 'Character POV Storyboard';
  return 'VO + B-Roll Storyboard';
}

/**
 * Returns the contextual badge label for the Dual-Role Dialogue Studio canvas.
 */
export function getDualRoleScriptBadgeLabel(
  script: ScriptBlueprint | null | undefined
): string {
  const adaptFormat = script?.creativeBrief?.adaptFormatId;
  if (adaptFormat === 'street_interview') return 'Interview / Conversation Sheet';
  if (adaptFormat === 'skit_character') return 'Multi-Role Skit Script';
  return 'Dual-Role Dialogue Script';
}

export interface ParsedDialogueTurn {
  speaker: string | null;
  text: string;
}

const DIALOGUE_LINE_SPEAKER_RE = /^\s*([A-Z][A-Z0-9 _-]{1,18})\s*:\s*(.*)$/;
const DIALOGUE_INLINE_SPLIT_RE = /(?=\b[A-Z][A-Z0-9_-]{1,14}(?:\s+[A-Z0-9]{1,4})?\s*:)/g;

const NON_SPEAKER_PREFIXES = new Set([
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
 * Parses spoken dialogue text into structured speaker turns (`HOST:`, `GUEST:`, `CLIENT:`, `EDITOR:`).
 * Supports both newline-separated turns and single-line inline turns gracefully.
 */
export function parseDialogueSpeakerLines(rawText: string): ParsedDialogueTurn[] {
  const normalized = String(rawText || '')
    .replace(/\r\n/g, '\n')
    .trim();
  if (!normalized) return [];

  const rawLines = normalized
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const expandedLines: string[] = [];
  for (const line of rawLines) {
    const inlineParts = line
      .split(DIALOGUE_INLINE_SPLIT_RE)
      .map((p) => p.trim())
      .filter(Boolean);
    if (inlineParts.length > 1) {
      expandedLines.push(...inlineParts);
    } else {
      expandedLines.push(line);
    }
  }

  return expandedLines.map((line) => {
    const match = line.match(DIALOGUE_LINE_SPEAKER_RE);
    if (match) {
      const candidate = match[1].replace(/\s+/g, ' ').trim();
      if (candidate.length >= 2 && !NON_SPEAKER_PREFIXES.has(candidate)) {
        return {
          speaker: candidate,
          text: (match[2] || '').trim(),
        };
      }
    }
    return {
      speaker: null,
      text: line,
    };
  });
}

/**
 * Returns an ordered list of unique uppercase speaker labels detected across a script timeline.
 */
export function extractUniqueDialogueSpeakers(
  timeline: TimelineBeat[] | undefined | null
): string[] {
  const speakers: string[] = [];
  const seen = new Set<string>();
  const beats = Array.isArray(timeline) ? timeline : [];
  for (const beat of beats) {
    const turns = parseDialogueSpeakerLines(beat.spokenScript || beat.voiceover || '');
    for (const turn of turns) {
      if (turn.speaker && !seen.has(turn.speaker)) {
        seen.add(turn.speaker);
        speakers.push(turn.speaker);
      }
    }
  }
  return speakers;
}

/**
 * Formats a Dual-Role Dialogue Script (Interview / Multi-Role Skit) for clean clipboard export.
 */
export function formatDualRoleScriptCopyText(
  script: ScriptBlueprint | null | undefined
): string {
  if (!script || !Array.isArray(script.timeline) || script.timeline.length === 0) {
    return '';
  }
  const badge = getDualRoleScriptBadgeLabel(script).toUpperCase();
  const header = script.title ? `${script.title.trim()} — ${badge}\n` : `${badge}\n`;
  const lines = script.timeline.map((beat, idx) => {
    const num = String(idx + 1).padStart(2, '0');
    const title = (beat.section || `Beat ${num}`).trim();
    const time = (beat.timeSegment || '').trim();
    const dialogue = (beat.spokenScript || beat.voiceover || '').trim();
    const framing = (beat.cameraAndFraming || beat.visualCue || '').trim();
    const action = (beat.actionAndLighting || '').trim();
    const audio = (beat.audioOrCutCue || '').trim();
    const text = (beat.onScreenText || '').trim();
    const note = (beat.notesOrDeliverable || beat.deliveryNote || '').trim();

    const parts: string[] = [`${num}. ${title}${time ? ` (${time})` : ''}`];
    if (dialogue) {
      parts.push(
        dialogue
          .split('\n')
          .map((l) => `   ${l.trim()}`)
          .join('\n')
      );
    }
    if (framing) parts.push(`   Camera / Eyeline: ${framing}`);
    if (action) parts.push(`   Role / Action / Lighting: ${action}`);
    if (audio) parts.push(`   Cut / Timing / SFX: ${audio}`);
    if (text) parts.push(`   On-Screen Text: ${text}`);
    if (note) parts.push(`   Director / Acting Tip: ${note}`);
    return parts.join('\n');
  });

  return `${header}\n${lines.join('\n\n')}`.trim();
}

/**
 * Formats a numbered plain-text VO + B-Roll Hybrid Storyboard for clipboard copy / shoot notes.
 */
export function formatHybridStoryboardCopyText(
  script: ScriptBlueprint | null | undefined
): string {
  if (!script || !Array.isArray(script.timeline) || script.timeline.length === 0) {
    return '';
  }
  const header = script.title
    ? `${script.title.trim()} — VO + B-ROLL STORYBOARD\n`
    : 'VO + B-ROLL STORYBOARD\n';
  const lines = script.timeline.map((beat, idx) => {
    const num = String(idx + 1).padStart(2, '0');
    const title = (beat.section || `Beat ${num}`).trim();
    const time = (beat.timeSegment || '').trim();
    const vo = (beat.spokenScript || beat.voiceover || '').trim();
    const framing = (beat.cameraAndFraming || beat.visualCue || '').trim();
    const action = (beat.actionAndLighting || '').trim();
    const audio = (beat.audioOrCutCue || '').trim();
    const text = (beat.onScreenText || '').trim();
    const note = (beat.notesOrDeliverable || beat.deliveryNote || '').trim();

    const parts: string[] = [`${num}. ${title}${time ? ` (${time})` : ''}`];
    if (vo) parts.push(`   Voiceover: "${vo}"`);
    if (framing) parts.push(`   B-Roll Framing & Movement: ${framing}`);
    if (action) parts.push(`   Action & Lighting: ${action}`);
    if (audio) parts.push(`   Cut / Ambient SFX: ${audio}`);
    if (text) parts.push(`   On-Screen Text: ${text}`);
    if (note) parts.push(`   Director / Edit Note: ${note}`);
    return parts.join('\n');
  });

  return `${header}\n${lines.join('\n\n')}`.trim();
}

/**
 * Formats a numbered plain-text Shot List suitable for clipboard copy / on-set notes.
 */
export function formatShotListCopyText(script: ScriptBlueprint | null | undefined): string {
  if (!script || !Array.isArray(script.timeline) || script.timeline.length === 0) {
    return '';
  }
  const header = script.title ? `${script.title.trim()} — SHOT LIST\n` : 'SHOT LIST\n';
  const lines = script.timeline.map((beat, idx) => {
    const num = String(idx + 1).padStart(2, '0');
    const title = (beat.section || `Shot ${num}`).trim();
    const time = (beat.timeSegment || '').trim();
    const framing = (beat.cameraAndFraming || beat.visualCue || '').trim();
    const action = (beat.actionAndLighting || '').trim();
    const audio = (beat.audioOrCutCue || '').trim();
    const text = (beat.onScreenText || '').trim();
    const note = (beat.notesOrDeliverable || beat.deliveryNote || '').trim();
    const vo = (beat.spokenScript || beat.voiceover || '').trim();

    const parts: string[] = [`${num}. ${title}${time ? ` (${time})` : ''}`];
    if (framing) parts.push(`   Framing & Movement: ${framing}`);
    if (action) parts.push(`   Action & Lighting: ${action}`);
    if (audio) parts.push(`   Cut / SFX / Music: ${audio}`);
    if (text) parts.push(`   On-Screen Text: ${text}`);
    if (note) parts.push(`   Director / Edit Note: ${note}`);
    if (vo) parts.push(`   Voiceover: "${vo}"`);
    return parts.join('\n');
  });

  return `${header}\n${lines.join('\n\n')}`.trim();
}

/**
 * Returns true when a script draft has 0 spoken words, 0 visual shot cues, and no
 * generated creativeBrief yet — triggers the welcoming Starter Canvas instead
 * of dropping creators onto empty form fields.
 */
export function isScriptDraftEmpty(script: ScriptBlueprint | null | undefined): boolean {
  if (!script) return true;
  if (script.creativeBrief) return false;
  const fullSpoken = String(script.full_spoken_script || '').trim();
  if (fullSpoken.length > 0) return false;
  const beats = Array.isArray(script.timeline) ? script.timeline : [];
  let totalWords = 0;
  for (const beat of beats) {
    totalWords += computeBeatWordCount(beat);
    if (totalWords > 0) return false;
    if (
      String(beat.cameraAndFraming || '').trim().length > 0 ||
      String(beat.actionAndLighting || '').trim().length > 0 ||
      String(beat.visualCue || '').trim().length > 0 ||
      String(beat.onScreenText || '').trim().length > 0
    ) {
      return false;
    }
  }
  return true;
}
