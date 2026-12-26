import type { ScriptBlueprint, TimelineBeat } from '../types/script.ts';
import type { ScriptCreativeBrief } from '../types/scriptBrief.ts';
import { getDifficultyLevelOption } from './scriptDifficultyModel.ts';
import type { VideoRadarFormatId } from './videoRadarFormats.ts';
import {
  CANONICAL_VIDEO_RADAR_FORMAT_IDS,
  VIDEO_RADAR_FORMAT_BY_ID,
  isVideoRadarFormatId,
} from './videoRadarFormats.ts';
import { FORMAT_ADAPT_REGISTRY } from './formatAdaptRegistry.ts';
import { computeScriptTotalDurationSeconds } from './scriptUtils.ts';
import { translateFromActiveLanguage } from '../i18n/activeUiLanguageStore.ts';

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

const UNICODE_WORD_TOKEN_RE = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

export function computeBeatWordCount(beat: TimelineBeat): number {
  const text = (beat.spokenScript || beat.voiceover || '').trim();
  if (!text) return 0;
  return (text.match(UNICODE_WORD_TOKEN_RE) || []).length;
}

export function formatReferenceBlueprintBadge(
  script: ScriptBlueprint | null | undefined
): string | null {
  const handle = String(script?.creativeBrief?.referenceReel?.creatorHandle || '')
    .replace(/^@+/, '')
    .trim();
  if (!handle) return null;
  return translateFromActiveLanguage(
    'studio:referenceBadge.adaptedFrom',
    { handle },
    `Adapted from @${handle}`
  );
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

const DIALOGUE_LINE_SPEAKER_RE = /^\s*(\p{Lu}[\p{Lu}\p{N} _-]{1,18})\s*:\s*(.*)$/u;
const DIALOGUE_INLINE_SPLIT_RE = /(?=(?<![\p{L}\p{N}])\p{Lu}[\p{Lu}\p{N}_-]{1,14}(?:\s+[\p{Lu}\p{N}]{1,4})?\s*:)/gu;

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

// =========================================================================
// SPRINT D1 — UNIFIED 4-SHELF PRODUCTION STUDIO ROUTER & FORMAT METADATA
// =========================================================================

export type StudioShelfId = 'scripts' | 'shot_lists' | 'storyboards' | 'dialogue_skits';
export type StudioShelfFilter = 'all' | StudioShelfId;

export interface StudioShelfConfig {
  id: StudioShelfId;
  label: string;
  singular: string;
  shortLabel: string;
  tagline: string;
  tabs: readonly [ScriptStudioCanvasTab, ScriptStudioCanvasTab, ScriptStudioCanvasTab];
  emptyCta: string;
  defaultFormatId: VideoRadarFormatId;
  formatIds: readonly VideoRadarFormatId[];
  accent: {
    activePill: string;
    cardBorder: string;
    cardDot: string;
    badge: string;
    subtleBg: string;
    text: string;
  };
}

export const STUDIO_SHELF_ORDER: readonly StudioShelfId[] = [
  'scripts',
  'shot_lists',
  'storyboards',
  'dialogue_skits',
] as const;

export const STUDIO_SHELF_CONFIGS: Record<StudioShelfId, StudioShelfConfig> = {
  scripts: {
    id: 'scripts',
    label: 'Scripts',
    singular: 'Script',
    shortLabel: 'Scripts',
    tagline: 'Spoken hooks, direct-to-camera delivery, and teleprompter pacing',
    tabs: [
      { id: 'spoken', label: 'Write', title: 'Write Spoken Script' },
      { id: 'two_column', label: 'Shoot', title: 'Shoot Sheet (Production Cues)' },
      { id: 'teleprompter', label: 'Teleprompter', title: 'Clean Read / Teleprompter' },
    ],
    emptyCta: 'New Script',
    defaultFormatId: 'talking_head',
    formatIds: ['talking_head'],
    accent: {
      activePill: 'bg-[#38bdf8] text-[#070B0E] border-[#38bdf8]',
      cardBorder: 'border-l-[#38bdf8]',
      cardDot: 'bg-[#38bdf8]',
      badge: 'border-[#38bdf8]/40 bg-[#38bdf8]/12 text-[#7dd3fc]',
      subtleBg: 'bg-[#38bdf8]/10',
      text: 'text-[#7dd3fc]',
    },
  },
  shot_lists: {
    id: 'shot_lists',
    label: 'Shot Lists',
    singular: 'Shot List',
    shortLabel: 'Shot Lists',
    tagline: 'Visual-first shot plans, framing & lighting tables, and on-set checklists',
    tabs: [
      { id: 'spoken', label: 'Shot List', title: 'Shot List (Cards & Table)' },
      { id: 'two_column', label: 'On-Set', title: 'On-Set Filming Checklist' },
      { id: 'teleprompter', label: 'Cue Sheet', title: 'On-Set Cue Sheet & Timer' },
    ],
    emptyCta: 'New Shot List',
    defaultFormatId: 'cinematic_broll',
    formatIds: ['cinematic_broll', 'before_after', 'pov_day_in_life'],
    accent: {
      activePill: 'bg-[#2BB3C0] text-[#070B0E] border-[#2BB3C0]',
      cardBorder: 'border-l-[#2BB3C0]',
      cardDot: 'bg-[#2BB3C0]',
      badge: 'border-[#2BB3C0]/40 bg-[#2BB3C0]/12 text-[#7DE3ED]',
      subtleBg: 'bg-[#2BB3C0]/10',
      text: 'text-[#7DE3ED]',
    },
  },
  storyboards: {
    id: 'storyboards',
    label: 'Storyboards',
    singular: 'Storyboard',
    shortLabel: 'Storyboards',
    tagline: 'Side-by-side voiceover + B-roll storyboards with an audio-first VO Booth',
    tabs: [
      { id: 'spoken', label: 'Storyboard', title: 'VO + B-Roll Storyboard' },
      { id: 'two_column', label: 'Shoot', title: 'B-Roll Shoot Checklist' },
      { id: 'teleprompter', label: 'VO Booth', title: 'VO Booth (Audio Read)' },
    ],
    emptyCta: 'New Storyboard',
    defaultFormatId: 'voiceover_broll',
    formatIds: [
      'voiceover_broll',
      'storytelling_minidoc',
      'tutorial_breakdown',
      'listicle_tips',
      'split_screen_comparison',
    ],
    accent: {
      activePill: 'bg-[#8B5CF6] text-white border-[#8B5CF6]',
      cardBorder: 'border-l-[#8B5CF6]',
      cardDot: 'bg-[#A78BFA]',
      badge: 'border-violet-400/40 bg-violet-500/12 text-violet-200',
      subtleBg: 'bg-violet-500/10',
      text: 'text-[#C4B5FD]',
    },
  },
  dialogue_skits: {
    id: 'dialogue_skits',
    label: 'Dialogue & Skits',
    singular: 'Dialogue Script',
    shortLabel: 'Dialogue',
    tagline: 'Multi-speaker scripts with opposite eyelines and batch-shoot role filters',
    tabs: [
      { id: 'spoken', label: 'Dialogue', title: 'Dialogue & Role Setup' },
      { id: 'two_column', label: 'Shoot', title: 'Batch-Shoot Role Checklist' },
      { id: 'teleprompter', label: 'Cue Cards', title: 'Speaker Cue Cards' },
    ],
    emptyCta: 'New Dialogue / Skit',
    defaultFormatId: 'street_interview',
    formatIds: ['street_interview', 'skit_character'],
    accent: {
      activePill: 'bg-[#34D399] text-[#04120E] border-[#34D399]',
      cardBorder: 'border-l-[#34D399]',
      cardDot: 'bg-[#34D399]',
      badge: 'border-emerald-400/40 bg-emerald-500/12 text-emerald-200',
      subtleBg: 'bg-emerald-500/10',
      text: 'text-[#6EE7B7]',
    },
  },
};

/**
 * Deterministic 1-to-1 shelf router aligned strictly with `resolveStudioCanvasMode(script)`.
 */
export function resolveStudioShelf(
  script: ScriptBlueprint | null | undefined
): StudioShelfId {
  const mode = resolveStudioCanvasMode(script);
  if (mode === 'shot_list') return 'shot_lists';
  if (mode === 'hybrid_storyboard') return 'storyboards';
  if (mode === 'dual_role_script') return 'dialogue_skits';
  return 'scripts';
}

export function getStudioShelfConfig(shelfId: StudioShelfId): StudioShelfConfig {
  return STUDIO_SHELF_CONFIGS[shelfId] || STUDIO_SHELF_CONFIGS.scripts;
}

export function getShelfFormats(shelfId: StudioShelfId): readonly VideoRadarFormatId[] {
  return getStudioShelfConfig(shelfId).formatIds;
}

export function getScriptCanonicalFormatId(
  script: ScriptBlueprint | null | undefined
): VideoRadarFormatId {
  if (!script) return 'talking_head';
  const adaptFormat = script.creativeBrief?.adaptFormatId;
  if (adaptFormat && isVideoRadarFormatId(adaptFormat)) {
    return adaptFormat;
  }
  if (
    script.format === 'cinematic_shot_list' ||
    script.productionFormat === 'cinematic_visual'
  ) {
    return 'cinematic_broll';
  }
  if (script.productionFormat === 'text_over_broll') {
    return 'pov_day_in_life';
  }
  if (script.productionFormat === 'voiceover_broll' || script.format === 'voiceover_broll') {
    return 'voiceover_broll';
  }
  const shelf = resolveStudioShelf(script);
  if (shelf === 'shot_lists') return 'cinematic_broll';
  if (shelf === 'storyboards') return 'voiceover_broll';
  if (shelf === 'dialogue_skits') return 'street_interview';
  return 'talking_head';
}

const STRICT_SPEAKER_TAG_RE = /^(\p{Lu}[\p{Lu}\p{N} _]{1,18}):/u;

/**
 * Cleanly parses distinct uppercase speaker role tags (`^[A-Z][A-Z0-9 _]{1,18}:`)
 * across `timeline` beats for `dialogue_skits` library cards and the Shoot tab's
 * batch-shoot role filter.
 */
export function extractScriptSpeakerRoles(
  script: ScriptBlueprint | null | undefined
): string[] {
  if (!script || !Array.isArray(script.timeline)) return [];
  const roles: string[] = [];
  const seen = new Set<string>();

  for (const beat of script.timeline) {
    const raw = String(beat.spokenScript || beat.voiceover || '');
    if (!raw.trim()) continue;
    const turns = parseDialogueSpeakerLines(raw);
    for (const turn of turns) {
      if (turn.speaker && !seen.has(turn.speaker) && !NON_SPEAKER_PREFIXES.has(turn.speaker)) {
        seen.add(turn.speaker);
        roles.push(turn.speaker);
      }
    }
    // Also support bare "ROLE:" lines with optional trailing whitespace
    for (const line of raw.split(/\r?\n/)) {
      const m = line.trim().match(STRICT_SPEAKER_TAG_RE);
      if (m) {
        const tag = m[1].replace(/\s+/g, ' ').trim();
        if (tag.length >= 2 && !NON_SPEAKER_PREFIXES.has(tag) && !seen.has(tag)) {
          seen.add(tag);
          roles.push(tag);
        }
      }
    }
  }
  return roles;
}

export function beatContainsSpeakerRole(
  beat: TimelineBeat,
  role: string
): boolean {
  const normalizedRole = role.trim().toUpperCase();
  if (!normalizedRole) return true;
  const raw = String(beat.spokenScript || beat.voiceover || '');
  if (!raw.trim()) return false;
  const turns = parseDialogueSpeakerLines(raw);
  if (turns.some((t) => t.speaker?.toUpperCase() === normalizedRole)) {
    return true;
  }
  return raw
    .split(/\r?\n/)
    .some((line) => line.trim().toUpperCase().startsWith(`${normalizedRole}:`));
}

export interface StudioLibraryCardSummary {
  shelfId: StudioShelfId;
  shelfLabel: string;
  formatId: VideoRadarFormatId;
  formatLabel: string;
  primaryStat: string;
  secondaryStat: string;
  tagLabel: string | null;
  previewText: string | null;
  speakerRoles: string[];
  showWordCount: boolean;
  beatCount: number;
  wordCount: number;
  estimatedSeconds: number;
}

function estimateScriptRuntimeSeconds(
  script: ScriptBlueprint,
  wordCount: number,
  wpm: number
): number {
  const beatSum = computeScriptTotalDurationSeconds(script, wpm);
  if (beatSum > 0) return beatSum;
  if (typeof script.targetDurationSeconds === 'number' && script.targetDurationSeconds > 0) {
    return Math.round(script.targetDurationSeconds);
  }
  if (wordCount > 0) {
    return Math.max(1, Math.round((wordCount / Math.max(90, wpm)) * 60));
  }
  const match = String(script.targetLength || '').match(/(\d{1,3})\s*s/i);
  if (match) return Number(match[1]);
  const beats = Array.isArray(script.timeline) ? script.timeline : [];
  return Math.max(12, beats.length * 4);
}

/**
 * Format-tailored metadata summary for Studio library cards:
 * - `scripts`: format pill, spoken word count, estimated runtime, opening hook preview
 * - `shot_lists`: format pill, shot count (`6 shots`), visual runtime, silent/text tag (NO spoken word count on silent lists!)
 * - `storyboards`: format pill, scene count, VO runtime, audio+visual sync tag
 * - `dialogue_skits`: format pill, parsed speaker role pills, beat count
 */
export function buildStudioLibraryCardSummary(
  script: ScriptBlueprint,
  speakingPaceWpm = 150
): StudioLibraryCardSummary {
  const shelfId = resolveStudioShelf(script);
  const shelfConfig = getStudioShelfConfig(shelfId);
  const formatId = getScriptCanonicalFormatId(script);
  const formatMeta = VIDEO_RADAR_FORMAT_BY_ID[formatId];
  const formatLabel =
    formatId === 'voiceover_broll'
      ? 'VO + B-Roll'
      : formatId === 'storytelling_minidoc'
        ? 'Mini-Doc'
        : formatId === 'tutorial_breakdown'
          ? 'Tutorial'
          : formatId === 'listicle_tips'
            ? 'Listicle'
            : formatId === 'split_screen_comparison'
              ? 'Split-Screen'
              : formatId === 'before_after'
                ? 'Before & After'
                : formatMeta?.shortLabel || FORMAT_ADAPT_REGISTRY[formatId].shortLabel;

  const beats = Array.isArray(script.timeline) ? script.timeline : [];
  const beatCount = beats.length;
  const wordCount = beats.reduce((sum, b) => sum + computeBeatWordCount(b), 0);
  const estimatedSeconds = estimateScriptRuntimeSeconds(script, wordCount, speakingPaceWpm);

  if (shelfId === 'shot_lists') {
    const hasOnScreenText = beats.some((b) => Boolean((b.onScreenText || '').trim()));
    const hasShortVo = wordCount > 0;
    const tagLabel = hasShortVo
      ? 'Visual + Short VO'
      : hasOnScreenText
        ? 'Text + SFX'
        : 'Silent / Music';
    const avgShotSec = beatCount > 0 ? Math.max(1, Math.round(estimatedSeconds / beatCount)) : 0;
    const secondaryStat =
      avgShotSec > 0 ? `~${estimatedSeconds}s · ${avgShotSec}s cuts` : `~${estimatedSeconds}s`;
    return {
      shelfId,
      shelfLabel: shelfConfig.label,
      formatId,
      formatLabel,
      primaryStat: `${beatCount} ${beatCount === 1 ? 'shot' : 'shots'}`,
      secondaryStat,
      tagLabel,
      previewText: null,
      speakerRoles: [],
      showWordCount: false,
      beatCount,
      wordCount,
      estimatedSeconds,
    };
  }

  if (shelfId === 'storyboards') {
    return {
      shelfId,
      shelfLabel: shelfConfig.label,
      formatId,
      formatLabel,
      primaryStat: `${beatCount} ${beatCount === 1 ? 'scene' : 'scenes'}`,
      secondaryStat: `~${estimatedSeconds}s VO`,
      tagLabel: 'VO Sync',
      previewText: null,
      speakerRoles: [],
      showWordCount: wordCount > 0,
      beatCount,
      wordCount,
      estimatedSeconds,
    };
  }

  if (shelfId === 'dialogue_skits') {
    const speakerRoles = extractScriptSpeakerRoles(script);
    return {
      shelfId,
      shelfLabel: shelfConfig.label,
      formatId,
      formatLabel,
      primaryStat: `${beatCount} ${beatCount === 1 ? 'beat' : 'beats'}`,
      secondaryStat: `~${estimatedSeconds}s`,
      tagLabel: speakerRoles.length > 0 ? null : '2-Role Script',
      previewText: null,
      speakerRoles,
      showWordCount: false,
      beatCount,
      wordCount,
      estimatedSeconds,
    };
  }

  const firstSpoken = (beats[0]?.spokenScript || beats[0]?.voiceover || '').trim();
  const previewText = firstSpoken
    ? firstSpoken.length > 64
      ? `${firstSpoken.slice(0, 61).trimEnd()}...`
      : firstSpoken
    : null;

  return {
    shelfId,
    shelfLabel: shelfConfig.label,
    formatId,
    formatLabel,
    primaryStat: `${wordCount}w`,
    secondaryStat: `~${estimatedSeconds}s`,
    tagLabel: null,
    previewText,
    speakerRoles: [],
    showWordCount: true,
    beatCount,
    wordCount,
    estimatedSeconds,
  };
}

export function computeStudioShelfCounts(
  scripts: readonly ScriptBlueprint[]
): Record<StudioShelfFilter, number> {
  const counts: Record<StudioShelfFilter, number> = {
    all: 0,
    scripts: 0,
    shot_lists: 0,
    storyboards: 0,
    dialogue_skits: 0,
  };
  for (const s of scripts) {
    counts.all += 1;
    counts[resolveStudioShelf(s)] += 1;
  }
  return counts;
}

export function filterScriptsByShelfAndFormat(
  scripts: readonly ScriptBlueprint[],
  shelfFilter: StudioShelfFilter,
  formatFilter: VideoRadarFormatId | 'all' = 'all'
): ScriptBlueprint[] {
  return scripts.filter((s) => {
    if (shelfFilter !== 'all' && resolveStudioShelf(s) !== shelfFilter) {
      return false;
    }
    if (formatFilter !== 'all' && getScriptCanonicalFormatId(s) !== formatFilter) {
      return false;
    }
    return true;
  });
}

export function buildFormatQuickPickChips(): Array<{
  formatId: VideoRadarFormatId;
  label: string;
  shelfId: StudioShelfId;
}> {
  return CANONICAL_VIDEO_RADAR_FORMAT_IDS.map((formatId) => {
    const profile = FORMAT_ADAPT_REGISTRY[formatId];
    const shelfId: StudioShelfId =
      formatId === 'talking_head'
        ? 'scripts'
        : formatId === 'cinematic_broll' ||
            formatId === 'before_after' ||
            formatId === 'pov_day_in_life'
          ? 'shot_lists'
          : formatId === 'street_interview' || formatId === 'skit_character'
            ? 'dialogue_skits'
            : 'storyboards';
    return {
      formatId,
      label:
        formatId === 'voiceover_broll'
          ? 'VO + B-Roll'
          : formatId === 'storytelling_minidoc'
            ? 'Mini-Doc'
            : formatId === 'tutorial_breakdown'
              ? 'Tutorial'
              : formatId === 'listicle_tips'
                ? 'Listicle'
                : formatId === 'split_screen_comparison'
                  ? 'Split-Screen'
                  : formatId === 'before_after'
                    ? 'Before & After'
                    : profile.shortLabel,
      shelfId,
    };
  });
}

export interface StarterProjectOptions {
  dayNumber?: number;
  seriesTotal?: number;
  defaultFraming?: string;
  targetDurationSeconds?: number;
  seriesModeEnabled?: boolean;
}

function snapToBriefDurationSec(seconds: number): 20 | 35 | 45 | 60 | 90 {
  const allowed: Array<20 | 35 | 45 | 60 | 90> = [20, 35, 45, 60, 90];
  let best: 20 | 35 | 45 | 60 | 90 = 35;
  let bestDiff = Infinity;
  for (const val of allowed) {
    const diff = Math.abs(val - seconds);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = val;
    }
  }
  return best;
}

/**
 * Creates a new Production Studio project pre-seeded with format-authentic starter beats
 * for any of the 11 canonical `VideoRadarFormatId`s across all 4 shelves.
 */
export function buildStarterProjectForFormat(
  formatId: VideoRadarFormatId,
  options: StarterProjectOptions = {}
): ScriptBlueprint {
  const now = new Date().toISOString();
  const profile = FORMAT_ADAPT_REGISTRY[formatId];
  const dayNumber = options.seriesModeEnabled === false ? 1 : (options.dayNumber ?? 1);
  const seriesTotal = options.seriesTotal ?? 30;
  const idSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const id = `proj-${formatId}-${idSuffix}`;

  const defaultFraming = options.defaultFraming?.trim() || 'Natural key light · 35mm · clean depth';

  const makeBrief = (adaptFormatId: VideoRadarFormatId, targetDurationSec: number) => ({
    mode: 'from_scratch' as const,
    adaptFormatId,
    answers: {},
    targetDurationSec: snapToBriefDurationSec(targetDurationSec),
    generatedAt: now,
  });

  // 1. SCRIPTS SHELF — talking_head
  if (formatId === 'talking_head') {
    const dur = options.targetDurationSeconds || 35;
    return {
      id,
      dayNumber,
      seriesTotal,
      title: 'Untitled Script',
      subtitle: 'Talking Head Draft',
      category: 'Script',
      targetLength: `~${dur}s`,
      targetDurationSeconds: dur,
      goal: 'Hook fast, deliver one sharp point, and close cleanly.',
      format: 'talking_head',
      productionFormat: 'talking_head',
      studioSetup: { framingAndLighting: defaultFraming, bRollNeeded: 'Proof cutaway for Hook & Body' },
      creativeBrief: makeBrief('talking_head', dur),
      timeline: [
        {
          id: `${id}-b1`,
          timeSegment: '0:00 – 0:04',
          section: 'Hook',
          visualCue: 'Direct eye contact, tight punch-in framing',
          onScreenText: 'OPENING HOOK',
          spokenScript: '',
        },
        {
          id: `${id}-b2`,
          timeSegment: '0:04 – 0:24',
          section: 'Body',
          visualCue: 'Cut to supporting proof or B-roll cutaway',
          onScreenText: '',
          spokenScript: '',
        },
        {
          id: `${id}-b3`,
          timeSegment: '0:24 – 0:35',
          section: 'Payoff & CTA',
          visualCue: 'Return to eye-level A-cam, clean hold',
          onScreenText: '',
          spokenScript: '',
        },
      ],
      caption: '',
      source: 'custom',
      productionStage: 'idea',
      createdAt: now,
      updatedAt: now,
    };
  }

  // 2. SHOT LISTS SHELF — cinematic_broll, before_after, pov_day_in_life
  if (formatId === 'cinematic_broll' || formatId === 'before_after' || formatId === 'pov_day_in_life') {
    const dur = options.targetDurationSeconds || 16;
    const isBeforeAfter = formatId === 'before_after';
    const isPov = formatId === 'pov_day_in_life';
    const shotTitle = isBeforeAfter
      ? 'Untitled Before & After'
      : isPov
        ? 'Untitled POV / Day-in-Life'
        : 'Untitled Shot List';
    const timeline: TimelineBeat[] = [
      {
        id: `${id}-s1`,
        timeSegment: '0:00 – 0:04',
        section: isBeforeAfter ? 'Shot 01 — Before State' : isPov ? 'Shot 01 — Opening POV' : 'Shot 01 — Establishing Hook',
        visualCue: 'Wide establishing frame · steady push-in',
        cameraAndFraming: isBeforeAfter
          ? 'Locked tripod wide frame (exact mark for After match-cut)'
          : isPov
            ? 'First-person eye-level 24mm · natural handheld sway'
            : 'Wide low-angle establishing frame · 24mm gimbal push-in',
        actionAndLighting: isBeforeAfter
          ? 'Show raw/ungraded starting state clearly in natural light'
          : isPov
            ? 'Hands enter frame starting the first step of the routine'
            : 'Lead with bold foreground silhouette or warm window light',
        audioOrCutCue: isPov ? 'Crisp diegetic ambient foley' : 'Hit on beat 1 · subtle riser or room tone',
        onScreenText: isBeforeAfter ? 'BEFORE' : isPov ? '06:00 AM' : '',
        notesOrDeliverable: isBeforeAfter ? 'Mark tripod legs for exact match-cut' : '24fps or 60fps slow-mo',
        spokenScript: '',
        targetDurationSeconds: 4,
      },
      {
        id: `${id}-s2`,
        timeSegment: '0:04 – 0:08',
        section: isBeforeAfter ? 'Shot 02 — Process / Prep' : isPov ? 'Shot 02 — Routine Detail' : 'Shot 02 — Detail / Texture',
        visualCue: 'Tight macro detail cut',
        cameraAndFraming: 'Close-up 50mm or macro · shallow depth of field',
        actionAndLighting: 'Highlight tactile texture, tools, or subtle steam/reflection',
        audioOrCutCue: 'Hard cut on physical sound / percussion snap',
        onScreenText: '',
        notesOrDeliverable: 'Hold steady 2.5s for clean edit options',
        spokenScript: '',
        targetDurationSeconds: 4,
      },
      {
        id: `${id}-s3`,
        timeSegment: '0:08 – 0:12',
        section: isBeforeAfter ? 'Shot 03 — Transition / Reveal' : isPov ? 'Shot 03 — Mid-Day Shift' : 'Shot 03 — Movement / Reveal',
        visualCue: 'Dynamic whip-pan or match-cut reveal',
        cameraAndFraming: isBeforeAfter
          ? 'Match exact Shot 01 angle · whip-pan or hand-wipe reveal'
          : 'Tracking side angle · subtle parallax past foreground',
        actionAndLighting: isBeforeAfter
          ? 'Reveal finished graded/transformed result in crisp contrast'
          : 'Subject moves through frame across directional light shaft',
        audioOrCutCue: isBeforeAfter ? 'Whoosh + beat drop on exact reveal frame' : 'Speed-ramp into next beat',
        onScreenText: isBeforeAfter ? 'AFTER' : '',
        notesOrDeliverable: '60fps recommended for smooth ramp',
        spokenScript: '',
        targetDurationSeconds: 4,
      },
      {
        id: `${id}-s4`,
        timeSegment: '0:12 – 0:16',
        section: 'Shot 04 — Closing Frame',
        visualCue: 'Calm wide hold for loopable ending',
        cameraAndFraming: 'Static or gentle pull-back · rule of thirds composition',
        actionAndLighting: 'Clean negative space with consistent color mood',
        audioOrCutCue: 'Fade music tail + room tone loop to Shot 01',
        onScreenText: '',
        notesOrDeliverable: 'Hold 3–4 seconds clean for cover frame',
        spokenScript: '',
        targetDurationSeconds: 4,
      },
    ];
    return {
      id,
      dayNumber,
      seriesTotal,
      title: shotTitle,
      subtitle: profile.displayLabel,
      category: 'Shot List',
      targetLength: `~${dur}s`,
      targetDurationSeconds: dur,
      goal: 'Visual-first sequence with crisp framing, lighting, and sound cues.',
      format: 'cinematic_shot_list',
      productionFormat: isBeforeAfter || isPov ? 'text_over_broll' : 'cinematic_visual',
      full_spoken_script: '',
      studioSetup: { framingAndLighting: defaultFraming, bRollNeeded: '4 planned shots' },
      creativeBrief: {
        ...makeBrief(formatId, dur),
        formatInputs: isBeforeAfter
          ? { revealMode: 'visual_reveal' }
          : isPov
            ? { povStyle: 'asmr_text' }
            : { audioMode: 'music_sfx' },
      },
      timeline,
      caption: '',
      source: 'custom',
      productionStage: 'idea',
      createdAt: now,
      updatedAt: now,
    };
  }

  // 3. DIALOGUE & SKITS SHELF — street_interview, skit_character
  if (formatId === 'street_interview' || formatId === 'skit_character') {
    const dur = options.targetDurationSeconds || 30;
    const isInterview = formatId === 'street_interview';
    const roleA = isInterview ? 'HOST' : 'ROLE A';
    const roleB = isInterview ? 'GUEST' : 'ROLE B';
    const timeline: TimelineBeat[] = [
      {
        id: `${id}-d1`,
        timeSegment: '0:00 – 0:06',
        section: isInterview ? 'Cold Open Question' : 'Setup Beat',
        visualCue: isInterview
          ? 'Tight street two-shot · mic passed immediately to guest'
          : 'Locked tripod · Role A looking camera-right',
        cameraAndFraming: isInterview
          ? 'Handheld medium two-shot · mic held low to keep faces clear'
          : 'Role A framed left looking camera-right · clean desk/room backdrop',
        actionAndLighting: isInterview
          ? 'Open mid-question in natural daylight; skip greetings'
          : 'Quick prop/hat swap between Role A and Role B',
        audioOrCutCue: 'Hard cut straight on the question',
        onScreenText: '',
        notesOrDeliverable: isInterview
          ? 'Hold mic 2 extra seconds after answer'
          : 'Batch-film all Role A lines first, then switch for Role B',
        spokenScript: `${roleA}: \n${roleB}: `,
        voiceover: `${roleA}: \n${roleB}: `,
        targetDurationSeconds: 6,
      },
      {
        id: `${id}-d2`,
        timeSegment: '0:06 – 0:18',
        section: isInterview ? 'Follow-Up Pushback' : 'Escalation',
        visualCue: isInterview
          ? 'Quick punch-in on reaction during guest answer'
          : 'Reverse eyeline · Role B looking camera-left',
        cameraAndFraming: isInterview
          ? 'Close reaction crop (115% scale) on surprise answer'
          : 'Role B framed right looking camera-left (exact opposite eyeline)',
        actionAndLighting: isInterview
          ? 'Keep mic steady toward guest; nod silently on camera'
          : 'Same light position so cuts feel seamless',
        audioOrCutCue: 'Trim dead air between speaker switches',
        onScreenText: '',
        notesOrDeliverable: 'Cut tightly on syllables for rhythm',
        spokenScript: `${roleA}: \n${roleB}: `,
        voiceover: `${roleA}: \n${roleB}: `,
        targetDurationSeconds: 12,
      },
      {
        id: `${id}-d3`,
        timeSegment: '0:18 – 0:30',
        section: isInterview ? 'Verdict / Punchline' : 'Punchline Twist',
        visualCue: 'Snap cut back to widest angle for payoff',
        cameraAndFraming: isInterview
          ? 'Clean two-shot hold for final laugh or verdict'
          : 'Tight push-in on final deadpan reaction',
        actionAndLighting: 'Hold final beat 0.8s after last spoken word',
        audioOrCutCue: '0.5s deadpan pause -> hard cut to black',
        onScreenText: '',
        notesOrDeliverable: 'Keep ending tight for replay loop',
        spokenScript: `${roleA}: \n${roleB}: `,
        voiceover: `${roleA}: \n${roleB}: `,
        targetDurationSeconds: 12,
      },
    ];
    return {
      id,
      dayNumber,
      seriesTotal,
      title: isInterview ? 'Untitled Street Interview' : 'Untitled Skit',
      subtitle: profile.displayLabel,
      category: isInterview ? 'Interview' : 'Skit',
      targetLength: `~${dur}s`,
      targetDurationSeconds: dur,
      goal: isInterview
        ? 'Spark an instant candid exchange with punchy speaker cuts.'
        : 'Deliver sharp comedic timing across opposite eyelines.',
      format: 'hybrid',
      productionFormat: 'hybrid',
      studioSetup: { framingAndLighting: defaultFraming, bRollNeeded: 'Opposite eyeline setups' },
      creativeBrief: {
        ...makeBrief(formatId, dur),
        formatInputs: isInterview
          ? { interviewMode: 'street_rapid_fire' }
          : { skitMode: 'solo_two_roles' },
      },
      timeline,
      caption: '',
      source: 'custom',
      productionStage: 'idea',
      createdAt: now,
      updatedAt: now,
    };
  }

  // 4. STORYBOARDS SHELF — voiceover_broll, storytelling_minidoc, tutorial_breakdown, listicle_tips, split_screen_comparison
  const dur = options.targetDurationSeconds || 32;
  const storyboardTitles: Partial<Record<VideoRadarFormatId, string>> = {
    voiceover_broll: 'Untitled VO + B-Roll',
    storytelling_minidoc: 'Untitled Mini-Doc Storyboard',
    tutorial_breakdown: 'Untitled Tutorial Walkthrough',
    listicle_tips: 'Untitled Listicle Sheet',
    split_screen_comparison: 'Untitled Split-Screen Sheet',
  };
  const sectionLabels: Partial<Record<VideoRadarFormatId, [string, string, string, string]>> = {
    storytelling_minidoc: ['Scene 01 — Cold Open', 'Scene 02 — The Tension', 'Scene 03 — Turning Point', 'Scene 04 — Resolution'],
    tutorial_breakdown: ['Step 01 — Result First', 'Step 02 — First Action', 'Step 03 — Key Setting', 'Step 04 — Final Check'],
    listicle_tips: ['Beat 01 — Promise Hook', 'Beat 02 — Item 1', 'Beat 03 — Item 2', 'Beat 04 — Item 3 + Save'],
    split_screen_comparison: ['Scene 01 — A vs B Setup', 'Scene 02 — Side A Test', 'Scene 03 — Side B Test', 'Scene 04 — Clear Verdict'],
  };
  const labels = sectionLabels[formatId] || [
    'Scene 01 — Hook Frame',
    'Scene 02 — Process Beat',
    'Scene 03 — Detail Shift',
    'Scene 04 — Closing Frame',
  ];
  const timeline: TimelineBeat[] = labels.map((section, idx) => ({
    id: `${id}-sb${idx + 1}`,
    timeSegment: `0:${String(idx * 8).padStart(2, '0')} – 0:${String((idx + 1) * 8).padStart(2, '0')}`,
    section,
    visualCue:
      idx === 0
        ? 'Wide atmospheric opener paired with hook VO'
        : idx === 2
          ? 'Tight macro detail shot to reset attention'
          : 'Medium process B-roll moving across frame',
    cameraAndFraming:
      idx === 0
        ? 'Wide establishing frame · slow push-in'
        : idx === 2
          ? 'Close-up 50mm detail · shallow depth'
          : 'Medium handheld / gimbal tracking shot',
    actionAndLighting:
      idx === 0
        ? 'Clean directional window or practical light'
        : 'Real physical craft / action matching the VO beat',
    audioOrCutCue: 'Layer quiet ambient foley beneath VO',
    onScreenText: '',
    spokenScript: '',
    voiceover: '',
    targetDurationSeconds: 8,
  }));

  return {
    id,
    dayNumber,
    seriesTotal,
    title: storyboardTitles[formatId] || 'Untitled Storyboard',
    subtitle: profile.displayLabel,
    category: 'Storyboard',
    targetLength: `~${dur}s`,
    targetDurationSeconds: dur,
    goal: 'Pair tight voiceover lines with purposeful visual B-roll scenes.',
    format: formatId === 'split_screen_comparison' ? 'hybrid' : 'voiceover_broll',
    productionFormat: formatId === 'split_screen_comparison' ? 'hybrid' : 'voiceover_broll',
    studioSetup: { framingAndLighting: defaultFraming, bRollNeeded: '4 paired B-roll scenes' },
    creativeBrief: {
      ...makeBrief(formatId, dur),
      formatInputs:
        formatId === 'storytelling_minidoc'
          ? { storyMode: 'narrated_minidoc' }
          : formatId === 'tutorial_breakdown'
            ? { tutorialMode: 'step_by_step_vo' }
            : formatId === 'listicle_tips'
              ? { listMode: 'rapid_spoken_broll' }
              : formatId === 'split_screen_comparison'
                ? { comparisonMode: 'side_by_side_vs' }
                : { voTone: 'raw_reflection' },
    },
    timeline,
    caption: '',
    source: 'custom',
    productionStage: 'idea',
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Reclassifies a project's format and shelf cleanly without dropping ANY beat data
 * (`spokenScript`, `cameraAndFraming`, `actionAndLighting`, `audioOrCutCue`, `onScreenText`, `notesOrDeliverable`).
 */
export function reclassifyScriptFormatAndShelf(
  script: ScriptBlueprint,
  nextFormatId: VideoRadarFormatId
): ScriptBlueprint {
  const profile = FORMAT_ADAPT_REGISTRY[nextFormatId];
  const prevBrief = script.creativeBrief;
  return {
    ...script,
    format: profile.defaultAgentFormat,
    productionFormat: profile.defaultProductionFormat,
    creativeBrief: {
      mode: prevBrief?.mode || 'from_scratch',
      answers: prevBrief?.answers || {},
      targetDurationSec: snapToBriefDurationSec(
        prevBrief?.targetDurationSec || script.targetDurationSeconds || 35
      ),
      generatedAt: prevBrief?.generatedAt || script.createdAt || new Date().toISOString(),
      ...(prevBrief || {}),
      adaptFormatId: nextFormatId,
    },
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Formats a concise post-adapt confirmation toast message for seamless shelf auto-routing.
 */
export function resolvePostAdaptShelfRouting(script: ScriptBlueprint): {
  shelfId: StudioShelfId;
  formatLabel: string;
  toastMessage: string;
} {
  const summary = buildStudioLibraryCardSummary(script);
  return {
    shelfId: summary.shelfId,
    formatLabel: summary.formatLabel,
    toastMessage: `Saved to ${summary.shelfLabel} · ${summary.formatLabel}`,
  };
}

/**
 * Formats VO lines for the Storyboard VO Booth clipboard copy button, preserving `[B-ROLL]` markers cleanly.
 */
export function formatStoryboardVoCopyText(
  script: ScriptBlueprint | null | undefined
): string {
  if (!script || !Array.isArray(script.timeline)) return '';
  const blocks = script.timeline
    .map((beat, idx) => {
      const spoken = (beat.spokenScript || beat.voiceover || '').trim();
      if (!spoken) return '';
      const broll = (beat.cameraAndFraming || beat.visualCue || '').trim();
      const head = broll
        ? `${String(idx + 1).padStart(2, '0')}. [B-ROLL: ${broll}]`
        : `${String(idx + 1).padStart(2, '0')}. ${(beat.section || `Scene ${idx + 1}`).trim()}`;
      return `${head}\n${spoken}`;
    })
    .filter(Boolean);
  if (blocks.length === 0) {
    return formatFullSpokenCopyText(script.timeline, script.full_spoken_script);
  }
  return blocks.join('\n\n').trim();
}

// =========================================================================
// SPRINT D2 — STORYBOARD REFERENCE FRAMES (SHOT LISTS & STORYBOARDS ONLY)
// =========================================================================

/** Matches `TOOL_CREDIT_WEIGHTS.storyboard_frame` in `server/planCatalog.ts`. */
export const STORYBOARD_FRAME_CREDIT_COST = 5;

export type StoryboardFrameStylePreset = 'photoreal_frame' | 'director_sketch';

export interface StoryboardFrameErrorState {
  message: string;
  refunded: boolean;
}

/**
 * Reference Frame generation is strictly available on visual-planning shelves
 * (`shot_lists` and `storyboards`), keeping `scripts` (`talking_head`) and
 * `dialogue_skits` clean and uncluttered.
 */
export function supportsStoryboardReferenceFrames(shelfId: StudioShelfId): boolean {
  return shelfId === 'shot_lists' || shelfId === 'storyboards';
}

/**
 * Validates that a storyboard frame URL is safe to render in `<img src>`
 * (allows https/http, root-relative `/`, or raster data URLs; blocks `javascript:` and SVG).
 */
export function isSafeStoryboardFrameUrl(url: string | null | undefined): boolean {
  const trimmed = String(url || '').trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) return true;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed)) return true;
  return false;
}

/**
 * Returns true when a beat has at least one non-empty visual field required
 * to generate a director-accurate storyboard reference frame.
 */
export function hasBeatVisualCueForFrame(beat: TimelineBeat | null | undefined): boolean {
  if (!beat) return false;
  return Boolean(
    String(beat.cameraAndFraming || '').trim() ||
      String(beat.actionAndLighting || '').trim() ||
      String(beat.visualCue || '').trim()
  );
}
