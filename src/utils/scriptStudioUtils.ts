import type { ScriptBlueprint, TimelineBeat } from '../types/script';
import type { ScriptCreativeBrief } from '../types/scriptBrief';
import { getDifficultyLevelOption } from './scriptDifficultyModel';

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
 * Returns true when a script draft has 0 spoken words across all beats and no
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
  }
  return true;
}
