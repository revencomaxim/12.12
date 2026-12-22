import { createInitialSlide } from '../components/visual-studio/tastePacks.ts';
import type {
  VisualKitSummary,
  VisualProjectState,
  VisualSlide,
} from '../components/visual-studio/types.ts';
import type { ScriptBlueprint } from '../types/script.ts';

export type ReelProjectStage = 'idea' | 'script' | 'shots' | 'edit';

export type ProjectStageStatus = 'complete' | 'active' | 'upcoming';

export type ProjectBadgeLabel = 'Idea' | 'Script' | 'Shots' | 'Edit' | 'Posted';

export type InlineRewriteTone = 'punchier' | 'shorter' | 'casual';

export const REEL_PROJECT_STAGE_ORDER: readonly ReelProjectStage[] = [
  'idea',
  'script',
  'shots',
  'edit',
] as const;

export interface ProjectStageCompletionInput {
  hasSourceIdea: boolean;
  hasScriptText: boolean;
  hasShots: boolean;
  hasEditOrPosted: boolean;
  activeStage?: ReelProjectStage;
}

export function isValidReelProjectStage(
  raw: string | null | undefined
): raw is ReelProjectStage {
  return raw === 'idea' || raw === 'script' || raw === 'shots' || raw === 'edit';
}

export function hasScriptSpokenContent(script: Partial<ScriptBlueprint> | null | undefined): boolean {
  if (!script) return false;
  if (typeof script.full_spoken_script === 'string' && script.full_spoken_script.trim().length > 0) {
    return true;
  }
  if (Array.isArray(script.timeline)) {
    return script.timeline.some((beat) => {
      const spoken = (beat.spokenScript || beat.voiceover || beat.visualCue || '').trim();
      return spoken.length > 0;
    });
  }
  return false;
}

export function hasScriptSourceIdea(script: Partial<ScriptBlueprint> | null | undefined): boolean {
  if (!script) return false;
  const brief = script.creativeBrief;
  if (
    brief?.referenceReel?.shortcode ||
    brief?.referenceReel?.creatorHandle ||
    brief?.selectedConcept?.title ||
    brief?.whyItFitsYourDna
  ) {
    return true;
  }
  if (typeof script.goal === 'string' && script.goal.trim().length > 0) return true;
  if (typeof script.title === 'string' && script.title.trim().length > 0) return true;
  return false;
}

export function hasScriptEditOrPosted(script: Partial<ScriptBlueprint> | null | undefined): boolean {
  if (!script) return false;
  if (script.productionStage === 'edited' || script.productionStage === 'posted') return true;
  const edl = script.roughCutEdl;
  if (!edl) return false;
  if (Array.isArray(edl.clips) && edl.clips.length > 0) return true;
  if (Array.isArray(edl.segments) && edl.segments.length > 0) return true;
  return false;
}

export function computeProjectStageStatuses(
  input: ProjectStageCompletionInput
): Record<ReelProjectStage, ProjectStageStatus> {
  const completedMap: Record<ReelProjectStage, boolean> = {
    idea: Boolean(input.hasSourceIdea),
    script: Boolean(input.hasScriptText),
    shots: Boolean(input.hasShots),
    edit: Boolean(input.hasEditOrPosted),
  };

  if (input.activeStage) {
    return {
      idea: input.activeStage === 'idea' ? 'active' : completedMap.idea ? 'complete' : 'upcoming',
      script:
        input.activeStage === 'script' ? 'active' : completedMap.script ? 'complete' : 'upcoming',
      shots:
        input.activeStage === 'shots' ? 'active' : completedMap.shots ? 'complete' : 'upcoming',
      edit: input.activeStage === 'edit' ? 'active' : completedMap.edit ? 'complete' : 'upcoming',
    };
  }

  // Without an explicit activeStage, the first incomplete stage is active.
  let activeAssigned = false;
  const result: Record<ReelProjectStage, ProjectStageStatus> = {
    idea: 'upcoming',
    script: 'upcoming',
    shots: 'upcoming',
    edit: 'upcoming',
  };

  for (const stage of REEL_PROJECT_STAGE_ORDER) {
    if (completedMap[stage]) {
      result[stage] = 'complete';
    } else if (!activeAssigned) {
      result[stage] = 'active';
      activeAssigned = true;
    } else {
      result[stage] = 'upcoming';
    }
  }

  return result;
}

export function deriveProjectBadgeLabel(
  script: Partial<ScriptBlueprint> | null | undefined,
  options?: { hasShots?: boolean }
): ProjectBadgeLabel {
  if (!script) return 'Idea';
  if (script.productionStage === 'posted') return 'Posted';
  if (hasScriptEditOrPosted(script)) return 'Edit';
  if (
    script.productionStage === 'shot' ||
    options?.hasShots ||
    (Array.isArray(script.timeline) && script.timeline.some((b) => Boolean(b.storyboardFrameUrl)))
  ) {
    return 'Shots';
  }
  if (script.productionStage === 'scripted' || hasScriptSpokenContent(script)) {
    return 'Script';
  }
  return 'Idea';
}

export function buildDesktopHandoffUrl(origin: string, projectId: string): string {
  const cleanOrigin = (origin || 'https://youtumax.com').trim().replace(/\/+$/, '');
  const safeId = (projectId || '').trim();
  return `${cleanOrigin}/app?project=${encodeURIComponent(safeId)}&stage=edit`;
}

export function parseProjectDeepLink(searchOrHref: string): {
  projectId: string | null;
  stage: ReelProjectStage | null;
} {
  const raw = (searchOrHref || '').trim();
  if (!raw) return { projectId: null, stage: null };
  try {
    let search = raw;
    if (/^https?:\/\//i.test(raw)) {
      search = new URL(raw).search;
    } else if (raw.includes('?')) {
      search = raw.slice(raw.indexOf('?'));
    }
    const params = new URLSearchParams(search);
    const projectId = (params.get('project') || '').trim() || null;
    const rawStage = (params.get('stage') || '').trim().toLowerCase();
    const stage: ReelProjectStage | null = isValidReelProjectStage(rawStage) ? rawStage : null;
    return { projectId, stage };
  } catch {
    return { projectId: null, stage: null };
  }
}

function splitSpokenTextIntoBeats(spokenText: string, maxBeats = 6): string[] {
  const clean = spokenText.replace(/\r\n/g, '\n').trim();
  if (!clean) return [];
  const paragraphs = clean
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (paragraphs.length >= 2) {
    return paragraphs.slice(0, maxBeats);
  }
  const sentences = clean
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sentences.length <= 1) return [clean];
  if (sentences.length <= maxBeats) return sentences;
  const chunkSize = Math.max(1, Math.ceil(sentences.length / maxBeats));
  const chunks: string[] = [];
  for (let i = 0; i < sentences.length; i += chunkSize) {
    chunks.push(sentences.slice(i, i + chunkSize).join(' '));
  }
  return chunks.slice(0, maxBeats);
}

/**
 * Deterministically seeds a 9:16 Shot List deck (`VisualProjectState`) from a Reel script
 * so Stage 3 ("Shots") is immediately shoot-ready with zero extra AI calls.
 */
export function seedVisualShotsFromScript(
  script: Pick<ScriptBlueprint, 'id' | 'title' | 'timeline' | 'full_spoken_script'>,
  visualKit?: VisualKitSummary | null
): VisualProjectState {
  const packId = visualKit?.primaryAccentHex ? 'brand-kit' : 'night-cinema';
  const timeline = Array.isArray(script.timeline) ? script.timeline : [];

  const slides: VisualSlide[] = [];

  if (timeline.length > 0) {
    timeline.slice(0, 12).forEach((beat, idx) => {
      const sectionLabel = (beat.section || `Beat ${idx + 1}`).trim();
      const framingCue = (
        beat.cameraAndFraming ||
        beat.visualCue ||
        beat.actionAndLighting ||
        `${sectionLabel} — eye-level 9:16 framing`
      ).trim();
      const spokenLine = (beat.spokenScript || beat.voiceover || '').trim();
      const tag = (beat.timeSegment || `SHOT ${idx + 1}`).trim();
      slides.push(
        createInitialSlide(idx, packId, visualKit, {
          title: `Shot ${idx + 1} · ${sectionLabel}`,
          tag,
          headline: framingCue.slice(0, 120),
          subhead: (spokenLine || beat.visualCue || 'Deliver clearly directly to lens.').slice(
            0,
            240
          ),
          cta: beat.onScreenText?.trim() ? beat.onScreenText.trim().slice(0, 48) : undefined,
        })
      );
    });
  } else {
    const chunks = splitSpokenTextIntoBeats(script.full_spoken_script || '', 6);
    const defaultSections = ['Hook', 'Setup', 'Proof', 'Turn', 'Payoff', 'Close'];
    const effectiveChunks = chunks.length > 0 ? chunks : ['Deliver your opening hook directly to lens.'];
    effectiveChunks.forEach((line, idx) => {
      const label = defaultSections[idx] || `Beat ${idx + 1}`;
      const framing =
        idx === 0
          ? 'Tight eye-level close-up · lock eyes with lens'
          : idx === effectiveChunks.length - 1
            ? 'Clean medium shot · hold 1 second after final word'
            : 'Medium framing · shift angle slightly on cut';
      slides.push(
        createInitialSlide(idx, packId, visualKit, {
          title: `Shot ${idx + 1} · ${label}`,
          tag: `SHOT ${idx + 1}`,
          headline: framing,
          subhead: line.slice(0, 240),
        })
      );
    });
  }

  return {
    version: 1,
    projectId: `vp-script-${script.id}`,
    linkedScriptId: script.id,
    title: (script.title || 'Reel Shot List').trim(),
    aspectRatio: '9:16',
    slides,
    activeSlideIndex: 0,
    updatedAt: new Date().toISOString(),
  };
}

export interface FilmModeShotCard {
  index: number;
  title: string;
  timeSegment: string;
  framingCue: string;
  spokenLine: string;
  onScreenText: string;
}

export function extractFilmModeShots(
  project: VisualProjectState,
  linkedScript?: ScriptBlueprint | null
): FilmModeShotCard[] {
  const timeline = Array.isArray(linkedScript?.timeline) ? linkedScript.timeline : [];
  if (project.slides.length > 0) {
    return project.slides.map((slide, idx) => {
      const beat = timeline[idx];
      const headline = slide.texts.find((t) => t.role === 'headline')?.text?.trim() || '';
      const subhead = slide.texts.find((t) => t.role === 'subhead')?.text?.trim() || '';
      const tag = slide.texts.find((t) => t.role === 'tag')?.text?.trim() || '';
      const cta = slide.texts.find((t) => t.role === 'cta-pill')?.text?.trim() || '';
      const spokenLine =
        (beat?.spokenScript || beat?.voiceover || '').trim() ||
        subhead ||
        headline ||
        'Deliver this beat naturally to lens.';
      const framingCue =
        (beat?.cameraAndFraming || beat?.visualCue || '').trim() ||
        headline ||
        'Eye-level 9:16 frame · keep subject centered';
      return {
        index: idx,
        title: slide.title || beat?.section || `Shot ${idx + 1}`,
        timeSegment: beat?.timeSegment || tag || `Shot ${idx + 1}`,
        framingCue,
        spokenLine,
        onScreenText: beat?.onScreenText?.trim() || cta || '',
      };
    });
  }

  return timeline.map((beat, idx) => ({
    index: idx,
    title: beat.section || `Shot ${idx + 1}`,
    timeSegment: beat.timeSegment || `Shot ${idx + 1}`,
    framingCue:
      (beat.cameraAndFraming || beat.visualCue || '').trim() ||
      'Eye-level 9:16 frame · keep subject centered',
    spokenLine: (beat.spokenScript || beat.voiceover || '').trim() || 'Deliver beat clearly to lens.',
    onScreenText: beat.onScreenText?.trim() || '',
  }));
}

/**
 * Fast, deterministic inline rewrite fallback for highlighted spoken script text
 * so 1-tap selection chips ("Punchier", "Shorter", "More Casual") feel instant even offline.
 */
export function applyDeterministicInlineRewrite(
  selectedText: string,
  tone: InlineRewriteTone
): string {
  const trimmed = selectedText.trim();
  if (!trimmed) return selectedText;

  if (tone === 'shorter') {
    const cleaned = trimmed
      .replace(
        /\b(actually|basically|honestly|literally|really|very|just|kind of|sort of|in order to|that being said)\b\s*/gi,
        ''
      )
      .replace(/\s{2,}/g, ' ')
      .trim();
    const words = cleaned.split(/\s+/);
    if (words.length > 10) {
      const target = Math.max(5, Math.ceil(words.length * 0.72));
      const shortened = words.slice(0, target).join(' ').replace(/[,;:\-]+$/, '');
      return /[.!?]$/.test(shortened) ? shortened : `${shortened}.`;
    }
    return cleaned || trimmed;
  }

  if (tone === 'punchier') {
    const cleaned = trimmed
      .replace(/\b(I think that|maybe we should|you might want to|it is important to)\b\s*/gi, '')
      .replace(/\b(very|really|quite)\s+/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    const capitalized = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
    return /[.!?]$/.test(capitalized) ? capitalized : `${capitalized}.`;
  }

  // casual
  const casualized = trimmed
    .replace(/\bdo not\b/gi, "don't")
    .replace(/\bcannot\b/gi, "can't")
    .replace(/\bwill not\b/gi, "won't")
    .replace(/\bit is\b/gi, "it's")
    .replace(/\byou are\b/gi, "you're")
    .replace(/\bthat is\b/gi, "that's")
    .replace(/\bwe are\b/gi, "we're")
    .replace(/\bhowever,\b/gi, 'but')
    .replace(/\btherefore,\b/gi, 'so')
    .replace(/\badditionally,\b/gi, 'plus')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return casualized || trimmed;
}
