import type { DifficultyLevelKey } from '../types/scriptBrief.ts';

export interface DifficultyLevelOption {
  key: DifficultyLevelKey;
  label: string;
  shortLabel: string;
  tagline: string;
  summary: string;
  conceptDirective: string;
  scriptDirective: string;
}

export const DEFAULT_DIFFICULTY_LEVEL: DifficultyLevelKey = 'intermediate';

export const DIFFICULTY_LEVEL_OPTIONS: readonly DifficultyLevelOption[] = [
  {
    key: 'beginner',
    label: 'Beginner',
    shortLabel: 'Simple',
    tagline: 'Simple & Fast to Film',
    summary: 'Everyday language, 1–2 easy shots, steady pacing, minimal cuts & SFX.',
    conceptDirective:
      'OUTPUT COMPLEXITY — BEGINNER (SIMPLE & APPROACHABLE): Pitch straightforward, crystal-clear concepts that anyone can film solo in one easy setup. Use plain everyday language with zero insider jargon, 1 core takeaway per idea, and simple single-location visual hooks.',
    scriptDirective:
      'OUTPUT COMPLEXITY — BEGINNER (SIMPLE & FAST TO FILM): Write in plain, approachable everyday language with zero technical jargon unless explained in 5 words. Keep beats unhurried and linear (1 clear point at a time). Direct studioSetup, visualDirection, and audioOrCutCue around 1–2 easy camera positions, minimal B-roll (2–3 simple shots), and straightforward cuts without complex transitions or heavy SFX layering.',
  },
  {
    key: 'intermediate',
    label: 'Intermediate',
    shortLabel: 'Balanced',
    tagline: 'Balanced Creator Flow',
    summary: 'Sharp hook rhythm, intentional A-roll + B-roll contrast, clean cut cues.',
    conceptDirective:
      'OUTPUT COMPLEXITY — INTERMEDIATE (BALANCED CREATOR FLOW): Pitch punchy, well-structured short-form concepts with clear visual proof, a deliberate mid-video turn, and practical A-roll + B-roll variety suited to active creators.',
    scriptDirective:
      'OUTPUT COMPLEXITY — INTERMEDIATE (BALANCED CREATOR FLOW): Balance accessible clarity with sharp creator authority. Pair crisp spoken pacing with purposeful A-roll + B-roll visual contrast, one strong mid-video pattern interrupt, practical framing/lighting cues, and clean cut + subtle SFX triggers.',
  },
  {
    key: 'advanced',
    label: 'Advanced',
    shortLabel: 'Pro',
    tagline: 'Pro Layered Production',
    summary: 'Deeper nuance, multi-angle B-roll, retention loops, precision SFX & cut timing.',
    conceptDirective:
      'OUTPUT COMPLEXITY — ADVANCED (PRO LAYERED PRODUCTION): Pitch sophisticated, high-leverage concepts built for experienced creators and discerning audiences. Include sharper domain nuance, layered open loops, dynamic visual contrast, and high-craft structural twists rather than surface-level tips.',
    scriptDirective:
      'OUTPUT COMPLEXITY — ADVANCED (PRO LAYERED PRODUCTION): Elevate conceptual depth, rhetorical precision, and production craft. Avoid entry-level explanations—lead with high-signal domain nuance, layered retention loops, and tight visual pattern interrupts. Direct visualDirection and audioOrCutCue with multi-angle framing shifts, deliberate match-cuts or visual transitions, crisp on-screen kinetic emphasis, and intentional sound design / SFX timing.',
  },
];

export const DIFFICULTY_LEVEL_MAP: Record<DifficultyLevelKey, DifficultyLevelOption> = {
  beginner: DIFFICULTY_LEVEL_OPTIONS[0],
  intermediate: DIFFICULTY_LEVEL_OPTIONS[1],
  advanced: DIFFICULTY_LEVEL_OPTIONS[2],
};

export function normalizeDifficultyLevelKey(raw: unknown): DifficultyLevelKey | undefined {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (s === 'beginner' || s === 'intermediate' || s === 'advanced') {
    return s;
  }
  return undefined;
}

export function resolveDifficultyLevelKey(raw: unknown): DifficultyLevelKey {
  return normalizeDifficultyLevelKey(raw) ?? DEFAULT_DIFFICULTY_LEVEL;
}

export function getDifficultyLevelOption(
  level: DifficultyLevelKey | undefined | null
): DifficultyLevelOption {
  return DIFFICULTY_LEVEL_MAP[resolveDifficultyLevelKey(level)];
}

export function buildDifficultyPromptDirective(
  level: DifficultyLevelKey | undefined | null,
  stage: 'concepts' | 'script'
): string {
  const opt = getDifficultyLevelOption(level);
  return stage === 'concepts' ? opt.conceptDirective : opt.scriptDirective;
}
