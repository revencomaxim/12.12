import type {
  CalendarPlanItem,
  IdeaNote,
  ProductionStage,
  ScriptBlueprint,
} from '../types/script';
import type { CarouselDeck } from './carouselUtils';
import { extractBrollChecklist, getScriptStage, getStageMeta } from './workflowUtils.ts';

export const ADVANCED_MODE_STORAGE_KEY = 'youtumax_advanced_mode_v1';

export function readAdvancedModePreference(): boolean {
  try {
    if (typeof window === 'undefined') return true;
    const raw = window.localStorage.getItem(ADVANCED_MODE_STORAGE_KEY);
    if (raw === null) return true;
    return raw === 'true';
  } catch {
    return true;
  }
}

export function writeAdvancedModePreference(enabled: boolean): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(ADVANCED_MODE_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage quota errors
  }
}

export type CopilotQuickModeId =
  | 'general'
  | 'director-audit'
  | 'hook-rewrite'
  | 'strategy'
  | 'recording-recipe';

export interface CopilotQuickModeOption {
  id: CopilotQuickModeId;
  label: string;
  shortLabel: string;
  description: string;
  starterPrompt: string;
  systemGuidance: string;
}

export const COPILOT_QUICK_MODES: readonly CopilotQuickModeOption[] = [
  {
    id: 'director-audit',
    label: 'Director Audit',
    shortLabel: 'Director Audit',
    description: 'Audit your open script beat-by-beat for retention, pacing, and hook clarity.',
    starterPrompt:
      'Audit my currently open script beat by beat and tell me exactly where viewers might drop off and how to fix each beat.',
    systemGuidance:
      'MODE: DIRECTOR AUDIT. Audit the active script line-by-line (0-3s hook, pacing, spoken phrasing, visual proof, payoff, caption). Cite exact beat timestamps and spoken lines from the active script context without inventing details.',
  },
  {
    id: 'hook-rewrite',
    label: 'Hook Rewrite',
    shortLabel: 'Hook Rewrite',
    description: 'Generate 5 sharper 0-3s spoken + on-screen + visual hooks for your active project.',
    starterPrompt:
      'Rewrite the 0–3s hook of my currently open project into 5 sharper variations (visual shot + on-screen text + spoken opener).',
    systemGuidance:
      'MODE: HOOK REWRITE. Deliver 5 concrete 0-3s hook variations (Visual Shot, On-Screen Text, Spoken Line) tailored strictly to the active project topic and facts.',
  },
  {
    id: 'strategy',
    label: 'Strategy',
    shortLabel: 'Strategy',
    description: 'Plan angles, weekly cadence, series bridges, and audience growth levers.',
    starterPrompt:
      'Give me a sharp 3-post content strategy built from my current project and creator profile.',
    systemGuidance:
      'MODE: GROWTH STRATEGY. Focus on repeatable content formats, audience positioning, save/share triggers, and concrete next posts grounded in real profile context.',
  },
  {
    id: 'recording-recipe',
    label: 'Recording Recipe',
    shortLabel: 'Recording Recipe',
    description: 'Get framing, lighting, camera settings, audio cues, and a 3-shot solo shoot plan.',
    starterPrompt:
      'Build a practical Recording Recipe (framing, lighting, lens/camera settings, audio, and 3-shot plan) for filming my currently open script.',
    systemGuidance:
      'MODE: RECORDING RECIPE. Provide actionable framing, lighting direction, camera/phone settings, audio setup, and a shot-by-shot solo filming checklist tailored to the active script.',
  },
] as const;

export type TodayHqTranslator = (key: string, params?: Record<string, string | number>) => string;

function trHq(
  t: TodayHqTranslator | undefined,
  key: string,
  fallback: string,
  params?: Record<string, string | number>
): string {
  if (!t) return fallback;
  const out = t(key, params);
  return out && out !== key && out !== key.replace(/^workspace:/, '') ? out : fallback;
}

export function getLocalizedCopilotQuickModes(t?: TodayHqTranslator): readonly CopilotQuickModeOption[] {
  if (!t) return COPILOT_QUICK_MODES;
  return COPILOT_QUICK_MODES.map((m) => ({
    ...m,
    label: trHq(t, `workspace:todayHq.quickModes.${m.id}.label`, m.label),
    shortLabel: trHq(t, `workspace:todayHq.quickModes.${m.id}.shortLabel`, m.shortLabel),
    description: trHq(t, `workspace:todayHq.quickModes.${m.id}.description`, m.description),
    starterPrompt: trHq(t, `workspace:todayHq.quickModes.${m.id}.starterPrompt`, m.starterPrompt),
  }));
}

export function getCopilotQuickMode(id: CopilotQuickModeId, t?: TodayHqTranslator): CopilotQuickModeOption | null {
  if (id === 'general') return null;
  return getLocalizedCopilotQuickModes(t).find((m) => m.id === id) ?? null;
}

export interface ActiveProjectCopilotContext {
  kind: 'script' | 'carousel' | 'note' | 'workspace';
  id: string;
  title: string;
  stageLabel: string;
  summaryLine: string;
  hasPopulatedScript: boolean;
  fullContextBlock: string;
}

/**
 * Builds a complete, fact-preserving active-project context block automatically injected
 * into every YouTuMax Copilot request (active Script with every beat, filming checklist,
 * caption; OR active Carousel deck; OR active Idea Note).
 */
export function buildActiveProjectCopilotContext(params: {
  activeTab: string;
  activeScript?: ScriptBlueprint | null;
  activeCarousel?: CarouselDeck | null;
  activeNote?: IdeaNote | null;
  filmingChecklistDoneIds?: string[];
}): ActiveProjectCopilotContext | null {
  const { activeTab, activeScript, activeCarousel, activeNote, filmingChecklistDoneIds = [] } = params;

  const scriptHasContent = Boolean(
    activeScript &&
      ((activeScript.title || '').trim().length > 0 ||
        (activeScript.timeline || []).some(
          (b) =>
            (b.spokenScript || '').trim().length > 0 ||
            (b.onScreenText || '').trim().length > 0 ||
            (b.visualCue || '').trim().length > 0
        ))
  );

  // If user is specifically on Carousel Studio and has a deck, prioritize Carousel deck (while still attaching script summary if available)
  if (activeTab === 'carousels' && activeCarousel) {
    const slidesBlock = (activeCarousel.slides || [])
      .map(
        (s) =>
          `Slide ${s.slideNumber} (${s.role}): Headline="${s.headline}" | Body="${s.bodyCopy || ''}" | Visual="${s.visualDirection || ''}"`
      )
      .join('\n');

    const lines = [
      '=== ACTIVE PROJECT CONTEXT (CAROUSEL DECK) ===',
      `Title: ${activeCarousel.title}`,
      activeCarousel.subtitle ? `Subtitle: ${activeCarousel.subtitle}` : '',
      `Format: ${activeCarousel.formatLabel || 'Instagram Carousel'} · ${activeCarousel.slides.length} slides`,
      `Slides:\n${slidesBlock}`,
      activeCarousel.caption ? `Caption:\n${activeCarousel.caption}` : '',
    ].filter(Boolean);

    return {
      kind: 'carousel',
      id: activeCarousel.id,
      title: activeCarousel.title || 'Active Carousel',
      stageLabel: `${activeCarousel.slides.length} slides`,
      summaryLine: `Carousel · ${activeCarousel.slides.length} slides loaded`,
      hasPopulatedScript: scriptHasContent,
      fullContextBlock: lines.join('\n').slice(0, 6000),
    };
  }

  // If user is on Notes and has a selected note (or no populated script), prioritize the note
  if (activeTab === 'notes' && activeNote && !scriptHasContent) {
    return {
      kind: 'note',
      id: activeNote.id,
      title: activeNote.title || 'Active Idea Note',
      stageLabel: 'Idea Note',
      summaryLine: 'Idea Note loaded',
      hasPopulatedScript: false,
      fullContextBlock: [
        '=== ACTIVE PROJECT CONTEXT (IDEA NOTE) ===',
        `Title: ${activeNote.title}`,
        `Category: ${activeNote.category}`,
        `Body:\n${activeNote.content}`,
      ]
        .join('\n')
        .slice(0, 4000),
    };
  }

  // Default: inject full active Script whenever one exists and has content
  if (activeScript && scriptHasContent) {
    const stage = getScriptStage(activeScript);
    const stageMeta = getStageMeta(stage);
    const hookBeat = activeScript.timeline[0];
    const checklist = extractBrollChecklist(activeScript);
    const doneSet = new Set(filmingChecklistDoneIds);
    const completedCount = checklist.filter((item) => doneSet.has(item.id)).length;

    const beatsBlock = (activeScript.timeline || [])
      .map(
        (b, idx) =>
          `Beat ${idx + 1} [${b.timeSegment} · ${b.section}]:\n  Spoken: ${b.spokenScript || '(blank)'}\n  On-Screen Text: ${b.onScreenText || '(none)'}\n  Visual/B-Roll Cue: ${b.visualCue || '(none)'}`
      )
      .join('\n');

    const perf = activeScript.performanceLog;
    const perfLine = perf
      ? `Published Results: outcome=${perf.outcome}${perf.views ? `, views=${perf.views}` : ''}${perf.likes ? `, likes=${perf.likes}` : ''}${perf.comments ? `, comments=${perf.comments}` : ''}${perf.saves ? `, saves=${perf.saves}` : ''}${perf.publishedReelUrl ? `, url=${perf.publishedReelUrl}` : ''}`
      : 'Published Results: Unpublished / no live metrics yet';

    const lines = [
      '=== ACTIVE OPEN SCRIPT (FULL CONTEXT — USE EXACT LINES WHEN AUDITING) ===',
      `Title: ${activeScript.title}`,
      activeScript.subtitle ? `Subtitle: ${activeScript.subtitle}` : '',
      `Stage: ${stageMeta.label} | Target Length: ${activeScript.targetLength || '~40s'} | Goal: ${activeScript.goal || 'N/A'}`,
      hookBeat
        ? `Opening Hook (0–3s): On-Screen="${hookBeat.onScreenText || ''}" | Spoken="${hookBeat.spokenScript || ''}"`
        : '',
      activeScript.studioSetup?.framingAndLighting
        ? `Framing & Lighting: ${activeScript.studioSetup.framingAndLighting}`
        : '',
      activeScript.studioSetup?.bRollNeeded
        ? `B-Roll & Shot List: ${activeScript.studioSetup.bRollNeeded}`
        : '',
      checklist.length > 0
        ? `Filming Checklist: ${completedCount}/${checklist.length} shots checked off`
        : '',
      `Timeline Beats (${activeScript.timeline.length}):\n${beatsBlock}`,
      activeScript.caption ? `Caption:\n${activeScript.caption}` : 'Caption: (blank)',
      perfLine,
    ].filter(Boolean);

    return {
      kind: 'script',
      id: activeScript.id,
      title: activeScript.title || 'Untitled Script',
      stageLabel: `${stageMeta.label} · ${activeScript.timeline.length} beats`,
      summaryLine: `${activeScript.timeline.length} beats · ${stageMeta.label}`,
      hasPopulatedScript: true,
      fullContextBlock: lines.join('\n').slice(0, 7000),
    };
  }

  // Fallback to active Carousel or Idea Note if no populated script exists
  if (activeCarousel) {
    return {
      kind: 'carousel',
      id: activeCarousel.id,
      title: activeCarousel.title || 'Active Carousel',
      stageLabel: `${activeCarousel.slides.length} slides`,
      summaryLine: `Carousel · ${activeCarousel.slides.length} slides loaded`,
      hasPopulatedScript: false,
      fullContextBlock: `=== ACTIVE CAROUSEL ===\nTitle: ${activeCarousel.title}\nSlides: ${activeCarousel.slides.length}`,
    };
  }

  if (activeNote) {
    return {
      kind: 'note',
      id: activeNote.id,
      title: activeNote.title || 'Active Note',
      stageLabel: 'Idea Note',
      summaryLine: 'Idea Note loaded',
      hasPopulatedScript: false,
      fullContextBlock: `=== ACTIVE IDEA NOTE ===\nTitle: ${activeNote.title}\nContent: ${activeNote.content.slice(0, 1500)}`,
    };
  }

  return null;
}

export type NextProductionActionKind =
  | 'film-ready-script'
  | 'continue-script'
  | 'log-published-results'
  | 'develop-note'
  | 'create-first-idea';

export interface NextProductionAction {
  kind: NextProductionActionKind;
  eyebrow: string;
  headline: string;
  subline: string;
  ctaLabel: string;
  secondaryCtaLabel?: string;
  scriptId?: string;
  noteId?: string;
  stage?: ProductionStage;
  lifecycleSteps: Array<{
    id: 'idea' | 'script' | 'film' | 'carousel' | 'published';
    label: string;
    state: 'done' | 'current' | 'upcoming';
  }>;
}

function buildLifecycleForStage(
  stage: ProductionStage | 'empty',
  t?: TodayHqTranslator
): NextProductionAction['lifecycleSteps'] {
  const order: Array<{ id: 'idea' | 'script' | 'film' | 'carousel' | 'published'; label: string }> = [
    { id: 'idea', label: trHq(t, 'workspace:todayHq.lifecycle.idea', 'Idea') },
    { id: 'script', label: trHq(t, 'workspace:todayHq.lifecycle.script', 'Script') },
    { id: 'film', label: trHq(t, 'workspace:todayHq.lifecycle.film', 'Filming') },
    { id: 'carousel', label: trHq(t, 'workspace:todayHq.lifecycle.carousel', 'Carousel') },
    { id: 'published', label: trHq(t, 'workspace:todayHq.lifecycle.published', 'Published') },
  ];

  const activeIdx =
    stage === 'empty'
      ? 0
      : stage === 'idea'
        ? 1
        : stage === 'scripted'
          ? 2
          : stage === 'shot' || stage === 'edited'
            ? 3
            : 4;

  return order.map((step, idx) => ({
    ...step,
    state: idx < activeIdx ? 'done' : idx === activeIdx ? 'current' : 'upcoming',
  }));
}

/**
 * Deterministically picks ONE single highest-priority Next Production Action for Today's Studio HQ:
 * 1. Ready-to-film script (`scripted`) -> Film Next Ready Script
 * 2. Active draft script (`idea`) -> Continue Script
 * 3. Shot/Edited script without published URL/results -> Publish & Link Results
 * 4. Active top Idea Note -> Turn Idea into Script
 * 5. Fresh/empty workspace -> Create Your First Idea
 */
export function resolveNextProductionAction(params: {
  scripts: ScriptBlueprint[];
  notes: IdeaNote[];
  calendarTasks?: CalendarPlanItem[];
  todayKey?: string;
  t?: TodayHqTranslator;
}): NextProductionAction {
  const { t } = params;
  const activeScripts = (params.scripts || [])
    .filter((s) => !s.archived)
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

  // 1. Scripted & ready to film
  const readyToFilm = activeScripts.find((s) => getScriptStage(s) === 'scripted');
  if (readyToFilm) {
    const beatCount = readyToFilm.timeline?.length || 0;
    const lenSuffix = readyToFilm.targetLength ? ` · ${readyToFilm.targetLength}` : '';
    return {
      kind: 'film-ready-script',
      eyebrow: trHq(t, 'workspace:todayHq.actions.readyToFilm.eyebrow', 'NEXT PRODUCTION ACTION · READY TO FILM'),
      headline: readyToFilm.title || trHq(t, 'workspace:todayHq.actions.readyToFilm.headline', 'Film Next Ready Script'),
      subline: trHq(
        t,
        'workspace:todayHq.actions.readyToFilm.subline',
        `${beatCount} beats ready${lenSuffix} · Open Filming Mode with your teleprompter & shot checklist.`,
        { count: beatCount, lengthSuffix: lenSuffix }
      ),
      ctaLabel: trHq(t, 'workspace:todayHq.actions.readyToFilm.cta', 'Film Next Ready Script'),
      secondaryCtaLabel: trHq(t, 'workspace:todayHq.actions.readyToFilm.secondaryCta', 'Open Script'),
      scriptId: readyToFilm.id,
      stage: 'scripted',
      lifecycleSteps: buildLifecycleForStage('scripted', t),
    };
  }

  // 2. Script draft in progress (`idea` stage)
  const draftScript = activeScripts.find((s) => getScriptStage(s) === 'idea');
  if (draftScript) {
    return {
      kind: 'continue-script',
      eyebrow: trHq(t, 'workspace:todayHq.actions.continueScript.eyebrow', 'NEXT PRODUCTION ACTION · SCRIPT IN PROGRESS'),
      headline: draftScript.title || trHq(t, 'workspace:todayHq.actions.continueScript.headline', 'Continue Script Draft'),
      subline: trHq(t, 'workspace:todayHq.actions.continueScript.subline', 'Tighten your hook and beats so this script is locked and ready to film.'),
      ctaLabel: trHq(t, 'workspace:todayHq.actions.continueScript.cta', 'Continue Script'),
      scriptId: draftScript.id,
      stage: 'idea',
      lifecycleSteps: buildLifecycleForStage('idea', t),
    };
  }

  // 3. Shot or edited script ready to publish / link Reel results
  const shotOrEdited = activeScripts.find((s) => {
    const st = getScriptStage(s);
    return st === 'shot' || st === 'edited';
  });
  if (shotOrEdited) {
    const st = getScriptStage(shotOrEdited);
    return {
      kind: 'log-published-results',
      eyebrow:
        st === 'edited'
          ? trHq(t, 'workspace:todayHq.actions.readyToPublish.eyebrow', 'NEXT PRODUCTION ACTION · READY TO PUBLISH')
          : trHq(t, 'workspace:todayHq.actions.footageShot.eyebrow', 'NEXT PRODUCTION ACTION · FOOTAGE SHOT'),
      headline: shotOrEdited.title || trHq(t, 'workspace:todayHq.actions.readyToPublish.headline', 'Finish & Publish Reel'),
      subline: trHq(t, 'workspace:todayHq.actions.readyToPublish.subline', 'Review the script, repurpose into a Carousel, or link the published Instagram Reel URL to pull real views.'),
      ctaLabel: trHq(t, 'workspace:todayHq.actions.continueScript.cta', 'Continue Script'),
      scriptId: shotOrEdited.id,
      stage: st,
      lifecycleSteps: buildLifecycleForStage(st, t),
    };
  }

  // 4. Unimplemented idea note waiting to become a script
  const activeNotes = (params.notes || []).filter((n) => n.status !== 'implemented');
  if (activeNotes.length > 0) {
    const topNote =
      activeNotes.find((n) => n.priority === 'important') ||
      activeNotes.find((n) => n.pinned) ||
      activeNotes[0];
    return {
      kind: 'develop-note',
      eyebrow: trHq(t, 'workspace:todayHq.actions.developNote.eyebrow', 'NEXT PRODUCTION ACTION · IDEA READY TO DEVELOP'),
      headline: topNote.title || trHq(t, 'workspace:todayHq.actions.developNote.headline', 'Develop Your Top Idea'),
      subline: trHq(t, 'workspace:todayHq.actions.developNote.subline', 'Turn this captured note into structured hooks and a filming-ready script.'),
      ctaLabel: trHq(t, 'workspace:todayHq.actions.developNote.cta', 'Develop Idea in Brainstorm'),
      noteId: topNote.id,
      stage: 'idea',
      lifecycleSteps: buildLifecycleForStage('empty', t),
    };
  }

  // 5. Latest posted script with no fetched live results yet
  const postedWithoutResults = activeScripts.find(
    (s) => getScriptStage(s) === 'posted' && !s.performanceLog?.views && !s.performanceLog?.publishedReelUrl
  );
  if (postedWithoutResults) {
    return {
      kind: 'log-published-results',
      eyebrow: trHq(t, 'workspace:todayHq.actions.closeResults.eyebrow', 'NEXT PRODUCTION ACTION · CLOSE RESULTS LOOP'),
      headline: postedWithoutResults.title || trHq(t, 'workspace:todayHq.actions.closeResults.headline', 'Fetch Live Reel Results'),
      subline: trHq(t, 'workspace:todayHq.actions.closeResults.subline', 'Paste your published Instagram Reel URL on this script to fetch live views and unlock Learning Lab.'),
      ctaLabel: trHq(t, 'workspace:todayHq.actions.closeResults.cta', 'Link Published Reel'),
      scriptId: postedWithoutResults.id,
      stage: 'posted',
      lifecycleSteps: buildLifecycleForStage('posted', t),
    };
  }

  // 6. Fresh empty workspace
  return {
    kind: 'create-first-idea',
    eyebrow: trHq(t, 'workspace:todayHq.actions.startHere.eyebrow', 'NEXT PRODUCTION ACTION · START HERE'),
    headline: trHq(t, 'workspace:todayHq.actions.startHere.headline', 'Create Your First Idea'),
    subline: trHq(t, 'workspace:todayHq.actions.startHere.subline', 'Brainstorm a scroll-stopping angle tailored to your niche and turn it into your first filming-ready script.'),
    ctaLabel: trHq(t, 'workspace:todayHq.actions.startHere.cta', 'Create Your First Idea'),
    lifecycleSteps: buildLifecycleForStage('empty', t),
  };
}
