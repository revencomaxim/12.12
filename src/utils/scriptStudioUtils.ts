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

export type StudioCanvasLayoutMode = 'talking_head' | 'shot_list' | 'hybrid_storyboard';

/**
 * Resolves the Script Studio canvas layout mode for a script:
 * - `'shot_list'`: visual-first Shot List (`cinematic_broll` incl. short_vo, silent `before_after`, silent `pov_day_in_life`, silent `tutorial_breakdown`, silent `listicle_tips`)
 * - `'hybrid_storyboard'`: side-by-side Voiceover + B-Roll Storyboard (`voiceover_broll`, narrated `before_after`, candid VO `pov_day_in_life`, `storytelling_minidoc`, narrated `tutorial_breakdown`, narrated `listicle_tips`)
 * - `'talking_head'`: Sprint B spoken-script canvas (100% untouched)
 */
export function resolveStudioCanvasMode(
  script: ScriptBlueprint | null | undefined
): StudioCanvasLayoutMode {
  if (!script) return 'talking_head';
  if (isShotListScript(script)) return 'shot_list';

  const adaptFormat = script.creativeBrief?.adaptFormatId;
  const formatInputs = script.creativeBrief?.formatInputs;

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
 * Returns the contextual badge label for the Hybrid Storyboard Studio canvas.
 */
export function getHybridStoryboardBadgeLabel(
  script: ScriptBlueprint | null | undefined
): string {
  const adaptFormat = script?.creativeBrief?.adaptFormatId;
  if (adaptFormat === 'storytelling_minidoc') return 'Mini-Doc Storyboard';
  if (adaptFormat === 'tutorial_breakdown') return 'Tutorial Walkthrough';
  if (adaptFormat === 'listicle_tips') return 'Rapid Listicle Sheet';
  return 'VO + B-Roll Storyboard';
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
