import { translateFromActiveLanguage } from '../i18n/activeUiLanguageStore.ts';
import { normalizeUiLanguage, type UiLanguage } from '../i18n/supportedLanguages.ts';
import type {
  ScriptBlueprint,
  VideoAnalysisResult,
  VisualBlueprintScene,
} from '../types/script.ts';
import type { CarouselDeck } from './carouselUtils.ts';
import type { InstagramDailySnapshot, InstagramPulsePost } from './instagramPulseUtils.ts';
import {
  buildContextAwareDissectionPrompt,
  evaluateReelContextStatus,
  getReelDisplayTitle,
  getReelFormattedPostedDate,
  getReelPermalink,
  getReelThumbnailUrl,
  type ReelContextEvaluation,
} from './reelOutlierUtils.ts';

export type InstagramPostMetric = InstagramPulsePost;

export interface ActiveViewScriptSummary {
  id: string;
  title: string;
  targetLength: string;
  stage: string;
  episodeGoal?: string;
  beatCount: number;
  beats: Array<{
    beatNumber: number;
    timeRange: string;
    onScreenText: string;
    spokenLine: string;
    visualCue: string;
    bRollIdeas?: string;
  }>;
}

export interface CleanVisualBlueprintScene {
  sceneNumber: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  shotSize: string;
  cameraAngle: string;
  cameraMovement: string;
  lightingStyle: string;
  setupGroup: string;
  subjectAction: string;
  yourRecreation: string;
  onScreenText: string;
  audioCue: string;
  whyItWorks: string;
}

export interface ActiveViewBlueprintSummary {
  id: string;
  title: string;
  totalDurationSec: number;
  sceneCount: number;
  hookScore: number;
  pacingRhythm: string;
  primaryFormat: string;
  remixedConcept?: string;
  scenes: CleanVisualBlueprintScene[];
}

export interface ActiveViewCarouselSummary {
  id: string;
  title: string;
  subtitle: string;
  slideCount: number;
  slides: Array<{
    slideNumber: number;
    role: string;
    headline: string;
    body: string;
    visualCue?: string;
  }>;
}

export interface ActiveViewSelectedItem {
  kind: 'scene' | 'beat' | 'board-card' | 'script' | 'carousel' | 'visual-blueprint' | 'calendar-task' | 'note';
  id: string;
  title: string;
  sceneNumber?: number;
  beatNumber?: number;
  summary?: string;
}

export interface CopilotActiveViewContext {
  activePage: string;
  activeViewLabel: string;
  activeProjectId: string | null;
  activeProjectTitle: string | null;
  activeProjectKind: 'script' | 'visual-blueprint' | 'carousel' | 'board' | 'note' | null;
  activeScript: ActiveViewScriptSummary | null;
  activeVisualBlueprint: ActiveViewBlueprintSummary | null;
  activeCarousel: ActiveViewCarouselSummary | null;
  selectedItem: ActiveViewSelectedItem | null;
}

export interface CopilotAgentStepEvent {
  id: string;
  stepIndex: number;
  toolName: string;
  label: string;
  status: 'running' | 'completed' | 'failed' | 'blocked' | 'requires_confirmation';
  assetLink?: {
    kind:
      | 'script'
      | 'carousel'
      | 'stories'
      | 'visual-blueprint'
      | 'visual_project'
      | 'filming-mode'
      | 'board'
      | 'creator-memory';
    id?: string;
    label: string;
    targetView: string;
  };
  errorHint?: string;
}

export interface CopilotPendingConfirmation {
  id: string;
  toolName?: string;
  actionType?: string;
  title: string;
  description: string;
  confirmLabel?: string;
  targetId?: string;
  targetTitle?: string;
  payload?: Record<string, unknown>;
}

export interface NextMoveActionChip {
  id: string;
  label: string;
  description?: string;
  actionKind:
    | 'remix-blueprint'
    | 'write-beat-script'
    | 'export-markers-filming'
    | 'build-carousel'
    | 'draft-launch-stories'
    | 'run-director-polish'
    | 'dissect-winner-script'
    | 'run-flop-rescue'
    | 'open-filming-mode'
    | 'copilot-prompt';
  prompt?: string;
  targetId?: string;
}

export type CopilotNextMoveChip = NextMoveActionChip;

export interface PulseOutlierInsight {
  kind: 'winner' | 'flop';
  post: InstagramPostMetric;
  displayTitle: string;
  permalink: string;
  thumbnailUrl: string;
  postedDate: string;
  views: number | null;
  multiplier: number;
  metricLabel: string;
  headline: string;
  subline: string;
  detail: string;
  context: ReelContextEvaluation;
  chip: NextMoveActionChip;
}

export interface CopilotUndoSnapshot {
  id: string;
  label: string;
  createdAt: string;
  targetKind: 'script' | 'carousel' | 'stories' | 'visual-blueprint' | 'board' | 'creator-memory';
  targetId?: string;
  previousScript?: ScriptBlueprint | null;
  createdScriptId?: string | null;
  previousCarousel?: CarouselDeck | null;
  createdCarouselId?: string | null;
  previousBlueprint?: VideoAnalysisResult | null;
  previousBoardNodesJson?: string | null;
  boardId?: string | null;
}

const BASE64_DATA_URI_REGEX = /^data:[a-zA-Z0-9/+.-]+;base64,/i;
const FORBIDDEN_IMAGE_KEYS = new Set([
  'thumbnailDataUrl',
  'referencePhotoDataUrl',
  'imageDataUrl',
  'base64',
  'inlineData',
  'backgroundDataUrl',
  'photoDataUrl',
]);

/**
 * Recursively strips any base64 data URLs or heavy thumbnail fields from an object
 * so `activeViewContext` and `get_visual_blueprint_details` remain 100% lightweight text/JSON.
 */
export function stripBase64FromPayload<T>(input: T): T {
  if (input === null || input === undefined) return input;
  if (typeof input === 'string') {
    if (BASE64_DATA_URI_REGEX.test(input.trim()) || input.length > 12000) {
      return '[stripped-binary-payload]' as unknown as T;
    }
    return input;
  }
  if (Array.isArray(input)) {
    return input.map((item) => stripBase64FromPayload(item)) as unknown as T;
  }
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
      if (FORBIDDEN_IMAGE_KEYS.has(key)) {
        continue;
      }
      if (typeof value === 'string' && BASE64_DATA_URI_REGEX.test(value.trim())) {
        continue;
      }
      out[key] = stripBase64FromPayload(value);
    }
    return out as T;
  }
  return input;
}

/**
 * Extracts clean scene-by-scene metadata from a VideoAnalysisResult with zero base64 image data.
 */
export function buildCleanBlueprintSummary(
  analysis: VideoAnalysisResult | null | undefined,
  options?: { id?: string; title?: string }
): ActiveViewBlueprintSummary | null {
  if (!analysis) return null;
  const rawScenes: VisualBlueprintScene[] = Array.isArray(analysis.scenes) ? analysis.scenes : [];
  const cleanScenes: CleanVisualBlueprintScene[] = rawScenes.slice(0, 36).map((sc, idx) => {
    const anySc = sc as unknown as Record<string, unknown>;
    return {
      sceneNumber: Number(sc.sceneNumber) || idx + 1,
      startSec: Number(sc.startSec) || 0,
      endSec: Number(sc.endSec) || 0,
      durationSec:
        Number(sc.durationSec) ||
        Math.max(0.5, (Number(sc.endSec) || 2) - (Number(sc.startSec) || 0)),
      shotSize: String(sc.shotSize || 'Medium').slice(0, 40),
      cameraAngle: String(sc.cameraAngle || 'Eye-Level').slice(0, 40),
      cameraMovement: String(sc.cameraMovement || 'Static').slice(0, 40),
      lightingStyle: String(sc.lightingAndFraming || anySc.lightingStyle || 'Natural Key').slice(
        0,
        80
      ),
      setupGroup: String(sc.setupGroup || 'Tripod / Locked').slice(0, 32),
      subjectAction: String(sc.actionAndSubject || anySc.subjectAction || '').slice(0, 220),
      yourRecreation: String(sc.yourRecreation || '').slice(0, 240),
      onScreenText: String(sc.onScreenText || '').slice(0, 140),
      audioCue: String(sc.cutAndAudioTrigger || anySc.audioCue || '').slice(0, 140),
      whyItWorks: String(sc.soloCreatorTip || anySc.whyItWorks || '').slice(0, 180),
    };
  });

  const lastSceneEnd = cleanScenes.length > 0 ? cleanScenes[cleanScenes.length - 1].endSec : 0;
  const anyBpSum = (analysis.blueprintSummary || {}) as unknown as Record<string, unknown>;
  const totalDurationSec =
    Number(analysis.blueprintSummary?.totalDurationSec) || lastSceneEnd || 30;

  return {
    id: options?.id || analysis.id || 'active-visual-blueprint',
    title:
      options?.title ||
      analysis.remixedConcept ||
      analysis.fileName ||
      String(anyBpSum.primaryFormat || analysis.blueprintSummary?.pacingStyle || 'Active Visual Blueprint'),
    totalDurationSec,
    sceneCount: cleanScenes.length,
    hookScore: Number(anyBpSum.hookScore) || 85,
    pacingRhythm: String(
      analysis.blueprintSummary?.pacingStyle || anyBpSum.pacingRhythm || 'Fast short-form cuts'
    ).slice(0, 100),
    primaryFormat: String(
      anyBpSum.primaryFormat ||
        analysis.blueprintSummary?.colorAndMoodOverview ||
        'Vertical Short-Form'
    ).slice(0, 100),
    ...(analysis.remixedConcept
      ? { remixedConcept: String(analysis.remixedConcept).slice(0, 160) }
      : {}),
    scenes: cleanScenes,
  };
}

/**
 * Computes a canonical `section:subtab` key (e.g. `discover:tracked`, `plan:results`,
 * `studio:teleprompter`, `dna:usage`, `insights:pulse`) so ultra-short queries in Global AI Agent
 * route accurately to the user's currently open domain module.
 */
export function resolveCanonicalActiveViewKey(params: {
  activeSection?: string;
  activeSubTabs?: {
    discover?: string;
    vault?: string;
    studio?: string;
    pipeline?: string;
    dna?: string;
  } | null;
  activeTab?: string;
  discoverTrackedMode?: string;
  pipelineMode?: string;
  isTeleprompterActive?: boolean;
}): string {
  const section = String(params.activeSection || '').trim().toLowerCase();
  const subTabs = params.activeSubTabs || {};
  const tab = String(params.activeTab || '').trim().toLowerCase();

  if (params.isTeleprompterActive) {
    return 'studio:teleprompter';
  }
  if (tab === 'performance' || (section === 'discover' && subTabs.discover === 'tracked' && params.discoverTrackedMode === 'my-channel')) {
    return 'insights:pulse';
  }
  if (section === 'discover') {
    const sub = String(subTabs.discover || (tab === 'tracked' ? 'tracked' : tab === 'sound' ? 'sounds' : 'videoradar')).toLowerCase();
    return `discover:${sub}`;
  }
  if (section === 'vault' || tab === 'vault' || tab === 'library') {
    const sub = String(subTabs.vault || 'projects').toLowerCase();
    return `library:${sub}`;
  }
  if (section === 'studio') {
    const sub = String(subTabs.studio || (tab === 'carousels' ? 'carousels' : tab === 'storyboard' ? 'storyboard' : 'scripts')).toLowerCase();
    return `studio:${sub}`;
  }
  if (section === 'video-editor') {
    return 'video-editor:editor';
  }
  if (section === 'pipeline' || tab === 'schedule' || tab === 'home') {
    const sub =
      params.pipelineMode === 'timeline'
        ? 'calendar'
        : String(subTabs.pipeline || 'board').toLowerCase();
    return `plan:${sub}`;
  }
  if (section === 'dna' || tab === 'profile' || tab === 'system-status') {
    const sub =
      tab === 'system-status'
        ? 'system-status'
        : String(subTabs.dna || 'profile').toLowerCase();
    return `dna:${sub}`;
  }
  if (tab === 'notes') {
    return 'library:quick-notes';
  }
  return section ? `${section}:${tab || 'default'}` : tab || 'studio:scripts';
}

/**
 * Builds the compact, read-only `activeViewContext` attached on every Copilot message.
 * Contains strictly NO base64 image data.
 */
export function buildActiveViewContext(params: {
  activePage: string;
  activeViewLabel: string;
  activeScript?: ScriptBlueprint | null;
  activeVisualBlueprint?: VideoAnalysisResult | null;
  activeVisualBlueprintId?: string | null;
  activeVisualBlueprintTitle?: string | null;
  activeCarousel?: CarouselDeck | null;
  activeCutSceneNumber?: number | null;
  selectedContext?: {
    kind?: string;
    id?: string;
    title?: string;
    summary?: string;
  } | null;
}): CopilotActiveViewContext {
  const {
    activePage,
    activeViewLabel,
    activeScript,
    activeVisualBlueprint,
    activeVisualBlueprintId,
    activeVisualBlueprintTitle,
    activeCarousel,
    activeCutSceneNumber,
    selectedContext,
  } = params;

  const scriptSummary: ActiveViewScriptSummary | null = activeScript
    ? {
        id: activeScript.id,
        title: String(activeScript.title || 'Untitled Script').slice(0, 140),
        targetLength: String(activeScript.targetLength || '40s').slice(0, 20),
        stage: String(activeScript.productionStage || 'scripted'),
        ...(activeScript.goal
          ? { episodeGoal: String(activeScript.goal).slice(0, 220) }
          : {}),
        beatCount: Array.isArray(activeScript.timeline) ? activeScript.timeline.length : 0,
        beats: (activeScript.timeline || []).slice(0, 24).map((b, i) => ({
          beatNumber: i + 1,
          timeRange: String(b.timeSegment || '').slice(0, 30),
          onScreenText: String(b.onScreenText || '').slice(0, 160),
          spokenLine: String(b.spokenScript || '').slice(0, 320),
          visualCue: String(b.visualCue || '').slice(0, 220),
        })),
      }
    : null;

  const blueprintSummary = buildCleanBlueprintSummary(activeVisualBlueprint, {
    id: activeVisualBlueprintId || 'active-visual-blueprint',
    title: activeVisualBlueprintTitle || undefined,
  });

  const carouselSummary: ActiveViewCarouselSummary | null = activeCarousel
    ? {
        id: activeCarousel.id,
        title: String(activeCarousel.title || 'Untitled Carousel').slice(0, 140),
        subtitle: String(activeCarousel.subtitle || '').slice(0, 160),
        slideCount: Array.isArray(activeCarousel.slides) ? activeCarousel.slides.length : 0,
        slides: (activeCarousel.slides || []).slice(0, 12).map((s, i) => ({
          slideNumber: Number(s.slideNumber) || i + 1,
          role: String(s.role || 'Slide').slice(0, 40),
          headline: String(s.headline || '').slice(0, 140),
          body: String(s.bodyCopy || '').slice(0, 260),
          ...(s.visualDirection ? { visualCue: String(s.visualDirection).slice(0, 160) } : {}),
        })),
      }
    : null;

  let selectedItem: ActiveViewSelectedItem | null = null;
  if (typeof activeCutSceneNumber === 'number' && blueprintSummary) {
    const matchedScene = blueprintSummary.scenes.find(
      (sc) => sc.sceneNumber === activeCutSceneNumber
    );
    if (matchedScene) {
      selectedItem = {
        kind: 'scene',
        id: `${blueprintSummary.id}#scene-${matchedScene.sceneNumber}`,
        title: `Scene #${matchedScene.sceneNumber} (${matchedScene.startSec}s–${matchedScene.endSec}s)`,
        sceneNumber: matchedScene.sceneNumber,
        summary: `${matchedScene.shotSize} · ${matchedScene.cameraAngle} · ${matchedScene.subjectAction}`,
      };
    }
  } else if (selectedContext && selectedContext.id && selectedContext.title) {
    selectedItem = {
      kind: (selectedContext.kind as ActiveViewSelectedItem['kind']) || 'board-card',
      id: String(selectedContext.id).slice(0, 120),
      title: String(selectedContext.title).slice(0, 160),
      ...(selectedContext.summary ? { summary: String(selectedContext.summary).slice(0, 280) } : {}),
    };
  }

  // Resolve primary active project on screen
  let activeProjectId: string | null = null;
  let activeProjectTitle: string | null = null;
  let activeProjectKind: CopilotActiveViewContext['activeProjectKind'] = null;

  if (activePage === 'analyzer' && blueprintSummary) {
    activeProjectId = blueprintSummary.id;
    activeProjectTitle = blueprintSummary.title;
    activeProjectKind = 'visual-blueprint';
  } else if (selectedContext?.kind === 'visual-blueprint' && blueprintSummary) {
    activeProjectId = blueprintSummary.id;
    activeProjectTitle = blueprintSummary.title;
    activeProjectKind = 'visual-blueprint';
  } else if (activePage === 'carousels' && carouselSummary) {
    activeProjectId = carouselSummary.id;
    activeProjectTitle = carouselSummary.title;
    activeProjectKind = 'carousel';
  } else if (scriptSummary) {
    activeProjectId = scriptSummary.id;
    activeProjectTitle = scriptSummary.title;
    activeProjectKind = 'script';
  } else if (blueprintSummary) {
    activeProjectId = blueprintSummary.id;
    activeProjectTitle = blueprintSummary.title;
    activeProjectKind = 'visual-blueprint';
  }

  return stripBase64FromPayload({
    activePage,
    activeViewLabel,
    activeProjectId,
    activeProjectTitle,
    activeProjectKind,
    activeScript: scriptSummary,
    activeVisualBlueprint: blueprintSummary,
    activeCarousel: carouselSummary,
    selectedItem,
  });
}

/**
 * Formats `activeViewContext` into a concise, zero-latency prompt block for Copilot Step 0.
 */
export function formatActiveViewContextPromptBlock(ctx: CopilotActiveViewContext | null | undefined): string {
  if (!ctx) return '';
  const lines: string[] = [
    '=== ZERO-LATENCY ACTIVE SCREEN CONTEXT (`activeViewContext`) ===',
    `Active Screen: ${ctx.activeViewLabel} (page=${ctx.activePage})`,
  ];

  if (ctx.activeProjectKind && ctx.activeProjectTitle) {
    lines.push(
      `Primary Open Asset: [${ctx.activeProjectKind.toUpperCase()}] "${ctx.activeProjectTitle}" (id=${ctx.activeProjectId || 'active'})`
    );
  }
  if (ctx.selectedItem) {
    lines.push(
      `Highlighted Selection: [${ctx.selectedItem.kind}] "${ctx.selectedItem.title}"${ctx.selectedItem.summary ? ` — ${ctx.selectedItem.summary}` : ''}`
    );
  }
  if (ctx.activeVisualBlueprint && ctx.activeVisualBlueprint.scenes.length > 0) {
    const bp = ctx.activeVisualBlueprint;
    lines.push(
      `\nOPEN VISUAL BLUEPRINT (id="${bp.id}", title="${bp.title}", ${bp.sceneCount} scenes, ${bp.totalDurationSec}s, Hook Score ${bp.hookScore}/100, Pacing: ${bp.pacingRhythm}):`
    );
    for (const sc of bp.scenes) {
      lines.push(
        `  - Scene #${sc.sceneNumber} (${sc.startSec}s-${sc.endSec}s, ${sc.durationSec}s) [${sc.shotSize} / ${sc.cameraAngle} / ${sc.cameraMovement} / Setup ${sc.setupGroup} / Lighting: ${sc.lightingStyle}]: Action="${sc.subjectAction}" | Recreation="${sc.yourRecreation}" | Text="${sc.onScreenText}" | Audio="${sc.audioCue}"`
      );
    }
  }
  if (ctx.activeScript && ctx.activeScript.beats.length > 0) {
    const s = ctx.activeScript;
    lines.push(
      `\nOPEN SCRIPT IN STUDIO (id="${s.id}", title="${s.title}", length=${s.targetLength}, stage=${s.stage}, ${s.beatCount} beats):`
    );
    for (const b of s.beats) {
      lines.push(
        `  - Beat #${b.beatNumber} (${b.timeRange}): OnScreen="${b.onScreenText}" | Spoken="${b.spokenLine}" | Visual="${b.visualCue}"`
      );
    }
  }
  if (ctx.activeCarousel && ctx.activeCarousel.slides.length > 0) {
    const c = ctx.activeCarousel;
    lines.push(
      `\nOPEN CAROUSEL DECK (id="${c.id}", title="${c.title}", ${c.slideCount} slides):`
    );
    for (const sl of c.slides) {
      lines.push(
        `  - Slide #${sl.slideNumber} [${sl.role}]: "${sl.headline}" — ${sl.body}`
      );
    }
  }
  lines.push(
    'INSTRUCTION: Use the open asset above immediately on Step 0 when the user says "these cuts", "this blueprint", "scene 3", "this script", or "send these shots to Filming Mode" without asking clarifying questions.'
  );
  return lines.join('\n');
}

/**
 * Deterministic serializer for tool arguments so the Loop Circuit Breaker can detect
 * repeated identical tool calls regardless of key ordering.
 */
export function normalizeToolArgsSignature(toolName: string, args: unknown): string {
  const sortValue = (val: unknown): unknown => {
    if (val === null || val === undefined) return null;
    if (Array.isArray(val)) return val.map(sortValue);
    if (typeof val === 'object') {
      const sortedKeys = Object.keys(val as Record<string, unknown>).sort();
      const out: Record<string, unknown> = {};
      for (const k of sortedKeys) {
        out[k] = sortValue((val as Record<string, unknown>)[k]);
      }
      return out;
    }
    if (typeof val === 'string') return val.trim().toLowerCase();
    return val;
  };
  return `${toolName.trim()}::${JSON.stringify(sortValue(args ?? {}))}`;
}

export interface ToolCircuitBreaker {
  recordAndCheck(toolName: string, args: unknown): {
    allowed: boolean;
    count: number;
    signature: string;
  };
  isTripped(): boolean;
}

/**
 * Creates a per-turn Loop Circuit Breaker that blocks any `(toolName + normalizedArgs)`
 * call from executing a second time in the same turn.
 */
export function createToolCallCircuitBreaker(maxSameCallCount = 1): ToolCircuitBreaker {
  const counts = new Map<string, number>();
  let tripped = false;

  return {
    recordAndCheck(toolName: string, args: unknown) {
      const signature = normalizeToolArgsSignature(toolName, args);
      const nextCount = (counts.get(signature) ?? 0) + 1;
      counts.set(signature, nextCount);
      if (nextCount > maxSameCallCount) {
        tripped = true;
        return { allowed: false, count: nextCount, signature };
      }
      return { allowed: true, count: nextCount, signature };
    },
    isTripped() {
      return tripped;
    },
  };
}

/**
 * Executes a tool handler with a strict timeout (default 25s) and AbortSignal support,
 * catching any thrown error and returning a structured self-correcting payload
 * `{ ok: false, error, hint }` instead of crashing the agent turn.
 */
export async function executeToolWithSelfCorrection<T extends Record<string, unknown>>(params: {
  toolName: string;
  args: Record<string, unknown>;
  timeoutMs?: number;
  abortSignal?: AbortSignal;
  handler: (args: Record<string, unknown>) => Promise<T> | T;
}): Promise<
  | ({ ok: true } & T)
  | {
      ok: false;
      error: string;
      hint: string;
    }
> {
  const { toolName, args, timeoutMs = 25_000, abortSignal, handler } = params;

  if (abortSignal?.aborted) {
    throw new Error('COPILOT_RUN_ABORTED');
  }

  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error(`Tool "${toolName}" timed out after ${Math.round(timeoutMs / 1000)}s.`));
      }, timeoutMs);
    });

    const abortPromise = abortSignal
      ? new Promise<never>((_, reject) => {
          abortSignal.addEventListener(
            'abort',
            () => reject(new Error('COPILOT_RUN_ABORTED')),
            { once: true }
          );
        })
      : null;

    const raceCandidates: Array<Promise<T>> = [
      Promise.resolve(handler(args)),
      timeoutPromise,
    ];
    if (abortPromise) raceCandidates.push(abortPromise);

    const result = await Promise.race(raceCandidates);
    return {
      ...result,
      ok: (result as any)?.ok !== false,
    } as { ok: true } & T;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err || 'Tool execution failed.');
    if (message === 'COPILOT_RUN_ABORTED') {
      throw err;
    }
    return {
      ok: false,
      error: message,
      hint: buildToolSelfCorrectionHint(toolName, message),
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function buildToolSelfCorrectionHint(toolName: string, errorMessage: string): string {
  if (/timed out/i.test(errorMessage)) {
    return `The "${toolName}" call timed out. Proceed using the context already available in activeViewContext or simplify the parameters.`;
  }
  switch (toolName) {
    case 'get_visual_blueprint_details':
      return 'Pass a valid blueprintId from list_projects_and_blueprints, or omit blueprintId to use the currently open activeVisualBlueprint from activeViewContext.';
    case 'create_or_update_script':
      return 'Provide a non-empty "title" and a "beats" array where each beat includes beatNumber, timeRange, onScreenText, spokenLine, and visualCue.';
    case 'generate_carousel_draft':
      return 'Provide a clear "title" and 5–7 slides with slideNumber, role, headline, and body.';
    case 'send_shots_to_filming_mode':
      return 'Specify source="blueprint" or source="script" and orderMode="chronological" or "setup-grouped".';
    case 'save_creator_memory_rule':
      return 'Provide category ("provenPatterns" | "avoidList" | "activeContext") and a concise rule string under 25 words.';
    default:
      return `Check required parameters for "${toolName}" and retry once with corrected fields, or answer directly from activeViewContext.`;
  }
}

/**
 * Generates 2–3 hyper-specific Next-Move Action Chips for Visual Blueprints (0 extra API calls).
 */
export function buildBlueprintNextMoveChips(
  analysis: VideoAnalysisResult | null | undefined,
  editingSoftware?: string | null
): NextMoveActionChip[] {
  if (!analysis || !Array.isArray(analysis.scenes) || analysis.scenes.length === 0) {
    return [];
  }
  const sceneCount = analysis.scenes.length;
  const totalSec =
    Number(analysis.blueprintSummary?.totalDurationSec) ||
    Number(analysis.scenes[sceneCount - 1]?.endSec) ||
    25;
  const isResolveUser =
    typeof editingSoftware === 'string' &&
    editingSoftware.trim().toLowerCase() === 'davinci resolve';

  return [
    {
      id: 'chip-bp-remix',
      label: translateFromActiveLanguage('workspace:nextMoveChips.bpRemixLabel', undefined, 'Remix to My Concept'),
      description: translateFromActiveLanguage(
        'workspace:nextMoveChips.bpRemixDesc',
        { count: sceneCount },
        `Adapt all ${sceneCount} scene cuts & camera setups to your own topic`
      ),
      actionKind: 'remix-blueprint',
    },
    {
      id: 'chip-bp-voice-script',
      label: translateFromActiveLanguage(
        'workspace:nextMoveChips.bpVoiceScriptLabel',
        undefined,
        'Write Beat-Timed Script in Voice DNA'
      ),
      description: translateFromActiveLanguage(
        'workspace:nextMoveChips.bpVoiceScriptDesc',
        { seconds: Math.round(totalSec), count: sceneCount },
        `Draft a ${Math.round(totalSec)}s script matching these ${sceneCount} cuts in your Voice DNA`
      ),
      actionKind: 'write-beat-script',
      prompt: translateFromActiveLanguage(
        'workspace:nextMoveChips.bpVoiceScriptPrompt',
        { seconds: Math.round(totalSec), count: sceneCount },
        `Write a ${Math.round(totalSec)}-second script matching these ${sceneCount} Visual Blueprint cuts in my Voice DNA and send the shots to Filming Mode.`
      ),
    },
    {
      id: 'chip-bp-markers-filming',
      label: isResolveUser
        ? translateFromActiveLanguage(
            'workspace:nextMoveChips.bpExportResolveFilmingLabel',
            undefined,
            'Export Resolve Markers + Open Filming Mode'
          )
        : translateFromActiveLanguage(
            'workspace:nextMoveChips.bpOpenFilmingLabel',
            undefined,
            'Open Filming Mode'
          ),
      description: isResolveUser
        ? translateFromActiveLanguage(
            'workspace:nextMoveChips.bpExportResolveFilmingDesc',
            undefined,
            'Download .EDL cut markers and load shots into Filming Mode'
          )
        : translateFromActiveLanguage(
            'workspace:nextMoveChips.bpOpenFilmingDesc',
            undefined,
            'Load this scene breakdown directly into Filming Mode'
          ),
      actionKind: 'export-markers-filming',
    },
  ];
}

/**
 * Generates 3 hyper-specific Next-Move Action Chips for completed Scripts (0 extra API calls).
 */
export function buildScriptNextMoveChips(
  script: ScriptBlueprint | null | undefined
): NextMoveActionChip[] {
  if (!script || !Array.isArray(script.timeline) || script.timeline.length === 0) {
    return [];
  }
  return [
    {
      id: 'chip-script-carousel',
      label: translateFromActiveLanguage('workspace:nextMoveChips.buildCarouselLabel', undefined, 'Build 7-Slide Carousel'),
      description: translateFromActiveLanguage(
        'workspace:nextMoveChips.buildCarouselDesc',
        { title: script.title },
        `Turn "${script.title}" into a 7-slide swipeable Instagram Carousel`
      ),
      actionKind: 'build-carousel',
      targetId: script.id,
    },
    {
      id: 'chip-script-stories',
      label: translateFromActiveLanguage('workspace:nextMoveChips.draftStoriesLabel', undefined, 'Draft 3 Launch Stories'),
      description: translateFromActiveLanguage(
        'workspace:nextMoveChips.draftStoriesDesc',
        undefined,
        'Generate a 3-frame Instagram Story teaser sequence with poll/slider stickers'
      ),
      actionKind: 'draft-launch-stories',
      targetId: script.id,
      prompt: translateFromActiveLanguage(
        'workspace:nextMoveChips.draftStoriesPrompt',
        { title: script.title },
        `Draft a 3-frame Instagram Story launch sequence for my open script "${script.title}" with interactive sticker cues in my Voice DNA.`
      ),
    },
    {
      id: 'chip-script-director-polish',
      label: translateFromActiveLanguage('workspace:nextMoveChips.directorPolishLabel', undefined, 'Run Director Polish'),
      description: translateFromActiveLanguage(
        'workspace:nextMoveChips.directorPolishDesc',
        undefined,
        'Run 2nd-pass Director Quality Gate for sharper hooks & spoken rhythm'
      ),
      actionKind: 'run-director-polish',
      targetId: script.id,
    },
  ];
}

/**
 * Detects a statistical outlier winner or flop from the latest Bright Data Instagram snapshot
 * so the dashboard can offer a 1-click action banner (0 extra API calls).
 */
export function detectPulseOutlierInsight(
  snapshot: InstagramDailySnapshot | null | undefined,
  vaultScripts: readonly ScriptBlueprint[] = [],
  savedAnalyses: readonly VideoAnalysisResult[] = []
): PulseOutlierInsight | null {
  if (!snapshot || !Array.isArray(snapshot.recentPosts) || snapshot.recentPosts.length < 2) {
    return null;
  }

  const scored = snapshot.recentPosts
    .map((post) => {
      const views = typeof post.viewCount === 'number' && post.viewCount > 0 ? post.viewCount : 0;
      const likes = typeof post.likeCount === 'number' && post.likeCount > 0 ? post.likeCount : 0;
      const comments =
        typeof post.commentCount === 'number' && post.commentCount > 0 ? post.commentCount : 0;
      const primaryMetric = views > 0 ? views : likes + comments * 2;
      return {
        post,
        usesViews: views > 0,
        score: primaryMetric,
      };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);

  if (scored.length < 2) return null;

  const mid = Math.floor(scored.length / 2);
  const medianScore =
    scored.length % 2 === 1
      ? scored[mid].score
      : Math.max(1, (scored[mid - 1].score + scored[mid].score) / 2);

  const top = scored[0];
  const bottom = scored[scored.length - 1];
  const winnerMultiplier = Number((top.score / Math.max(1, medianScore)).toFixed(1));
  const flopRatio = Number((bottom.score / Math.max(1, medianScore)).toFixed(2));

  if (winnerMultiplier >= 1.35) {
    const displayTitle = getReelDisplayTitle(top.post, vaultScripts);
    const permalink = getReelPermalink(top.post);
    const thumbnailUrl = getReelThumbnailUrl(top.post);
    const postedDate = getReelFormattedPostedDate(top.post);
    const context = evaluateReelContextStatus(top.post, vaultScripts, savedAnalyses);
    const views = top.usesViews ? top.score : null;
    const metricLabel = top.usesViews
      ? `${top.score.toLocaleString()} views (${winnerMultiplier}x median)`
      : `${top.score.toLocaleString()} engagements (${winnerMultiplier}x median)`;
    const subline = postedDate ? `${postedDate} · ${metricLabel}` : metricLabel;
    const groundedPrompt = buildContextAwareDissectionPrompt({
      kind: 'winner',
      reel: top.post,
      displayTitle,
      permalink,
      views,
      medianMultiplier: winnerMultiplier,
      metricLabel,
      postedDate,
      context,
    });
    return {
      kind: 'winner',
      post: top.post,
      displayTitle,
      permalink,
      thumbnailUrl,
      postedDate,
      views,
      multiplier: winnerMultiplier,
      metricLabel,
      headline: displayTitle,
      subline,
      detail: subline,
      context,
      chip: {
        id: `chip-outlier-winner-${top.post.shortcode}`,
        label: translateFromActiveLanguage('workspace:nextMoveChips.dissectWinnerLabel', undefined, 'Dissect Winner into New Script'),
        actionKind: 'dissect-winner-script',
        targetId: top.post.shortcode,
        prompt: groundedPrompt,
      },
    };
  }

  if (flopRatio <= 0.65 && bottom.post.shortcode !== top.post.shortcode) {
    const displayTitle = getReelDisplayTitle(bottom.post, vaultScripts);
    const permalink = getReelPermalink(bottom.post);
    const thumbnailUrl = getReelThumbnailUrl(bottom.post);
    const postedDate = getReelFormattedPostedDate(bottom.post);
    const context = evaluateReelContextStatus(bottom.post, vaultScripts, savedAnalyses);
    const views = bottom.usesViews ? bottom.score : null;
    const metricLabel = bottom.usesViews
      ? `${bottom.score.toLocaleString()} views (${Math.round(flopRatio * 100)}% of median)`
      : `${bottom.score.toLocaleString()} engagements (${Math.round(flopRatio * 100)}% of median)`;
    const subline = postedDate ? `${postedDate} · ${metricLabel}` : metricLabel;
    const groundedPrompt = buildContextAwareDissectionPrompt({
      kind: 'flop',
      reel: bottom.post,
      displayTitle,
      permalink,
      views,
      medianMultiplier: flopRatio,
      metricLabel,
      postedDate,
      context,
    });
    return {
      kind: 'flop',
      post: bottom.post,
      displayTitle,
      permalink,
      thumbnailUrl,
      postedDate,
      views,
      multiplier: flopRatio,
      metricLabel,
      headline: displayTitle,
      subline,
      detail: subline,
      context,
      chip: {
        id: `chip-outlier-flop-${bottom.post.shortcode}`,
        label: translateFromActiveLanguage('workspace:nextMoveChips.runFlopRescueLabel', undefined, 'Run Flop Rescue'),
        actionKind: 'run-flop-rescue',
        targetId: bottom.post.shortcode,
        prompt: groundedPrompt,
      },
    };
  }

  return null;
}

interface LocalizedTurnNextMoveStrings {
  sendShotsFilmingLabel: string;
  sendShotsFilmingPrompt: string;
  buildCarouselLabel: string;
  copilotTurnCarouselPrompt: string;
  draftStoriesLabel: string;
  copilotTurnStoriesPrompt: string;
  bpWriteScriptLabel: string;
  bpRemixLabel: string;
  bpRemixPrompt: string;
  bpSendFilmingLabel: string;
  bpSendFilmingPrompt: string;
  ctxCarouselPrompt: (title: string) => string;
  ctxStoriesPrompt: (title: string) => string;
  ctxFilmingPrompt: (title: string) => string;
  defaultScriptLabel: string;
  defaultScriptPrompt: string;
  defaultCarouselLabel: string;
  defaultCarouselPrompt: string;
}

const LOCALIZED_TURN_NEXT_MOVE_STRINGS: Readonly<
  Record<UiLanguage, LocalizedTurnNextMoveStrings>
> = {
  en: {
    sendShotsFilmingLabel: 'Send Shots to Filming Mode',
    sendShotsFilmingPrompt: 'Send the shots from this script directly to Filming Mode grouped by camera setup.',
    buildCarouselLabel: 'Build 7-Slide Carousel',
    copilotTurnCarouselPrompt: 'Turn this script into a 7-slide Instagram Carousel draft in my Voice DNA.',
    draftStoriesLabel: 'Draft 3 Launch Stories',
    copilotTurnStoriesPrompt: 'Draft a 3-frame Instagram Story launch sequence with interactive stickers for this script.',
    bpWriteScriptLabel: 'Write Beat-Synced Script',
    bpRemixLabel: 'Remix to My Niche',
    bpRemixPrompt: 'Remix this active Visual Blueprint to my primary content pillar and update the recreation notes.',
    bpSendFilmingLabel: 'Send Blueprint Shots to Filming',
    bpSendFilmingPrompt: 'Send all shots from this Visual Blueprint directly to Filming Mode.',
    ctxCarouselPrompt: (title) => `Turn my open script "${title}" into a 7-slide Carousel draft.`,
    ctxStoriesPrompt: (title) => `Draft 3 launch Instagram Stories for my open script "${title}".`,
    ctxFilmingPrompt: (title) => `Send the shots from "${title}" to Filming Mode.`,
    defaultScriptLabel: 'Draft 30s Voice-DNA Script',
    defaultScriptPrompt: 'Write a 30-second high-retention Reel script in my Voice DNA based on my proven patterns.',
    defaultCarouselLabel: 'Generate 7-Slide Carousel',
    defaultCarouselPrompt: 'Generate a 7-slide authority Carousel draft for my primary content pillar.',
  },
  de: {
    sendShotsFilmingLabel: 'Shots in den Drehmodus senden',
    sendShotsFilmingPrompt: 'Sende die Shots aus diesem Skript nach Kamera-Setup gruppiert direkt in den Drehmodus.',
    buildCarouselLabel: '7-Slide-Karussell erstellen',
    copilotTurnCarouselPrompt: 'Verwandle dieses Skript in einen 7-Slide-Instagram-Karussell-Entwurf in meiner Voice-DNA.',
    draftStoriesLabel: '3 Launch-Stories entwerfen',
    copilotTurnStoriesPrompt: 'Entwirf eine 3-teilige Instagram-Story-Launch-Sequenz mit interaktiven Stickern für dieses Skript.',
    bpWriteScriptLabel: 'Beat-synchrones Skript schreiben',
    bpRemixLabel: 'Für meine Nische remixen',
    bpRemixPrompt: 'Remixe dieses aktive Visual Blueprint für meine Haupt-Content-Säule und aktualisiere die Drehnotizen.',
    bpSendFilmingLabel: 'Blueprint-Shots in den Drehmodus',
    bpSendFilmingPrompt: 'Sende alle Shots aus diesem Visual Blueprint direkt in den Drehmodus.',
    ctxCarouselPrompt: (title) => `Verwandle mein offenes Skript „${title}“ in einen 7-Slide-Karussell-Entwurf.`,
    ctxStoriesPrompt: (title) => `Entwirf 3 Launch-Instagram-Stories für mein offenes Skript „${title}“.`,
    ctxFilmingPrompt: (title) => `Sende die Shots aus „${title}“ in den Drehmodus.`,
    defaultScriptLabel: '30s Voice-DNA-Skript entwerfen',
    defaultScriptPrompt: 'Schreibe ein 30-sekündiges High-Retention-Reel-Skript in meiner Voice-DNA basierend auf meinen bewährten Mustern.',
    defaultCarouselLabel: '7-Slide-Karussell generieren',
    defaultCarouselPrompt: 'Erstelle einen 7-Slide-Autoritäts-Karussell-Entwurf für meine Haupt-Content-Säule.',
  },
  ro: {
    sendShotsFilmingLabel: 'Trimite cadrele la Filmare',
    sendShotsFilmingPrompt: 'Trimite cadrele din acest script direct în Modul de Filmare, grupate după setup-ul camerei.',
    buildCarouselLabel: 'Creează Carusel cu 7 slide-uri',
    copilotTurnCarouselPrompt: 'Transformă acest script într-un draft de Carusel Instagram cu 7 slide-uri în Voice DNA-ul meu.',
    draftStoriesLabel: 'Creează 3 Story-uri de lansare',
    copilotTurnStoriesPrompt: 'Scrie o secvență de 3 Instagram Stories de lansare cu stickere interactive pentru acest script.',
    bpWriteScriptLabel: 'Scrie script sincronizat pe ritm',
    bpRemixLabel: 'Remixează pentru nișa mea',
    bpRemixPrompt: 'Remixează acest Visual Blueprint activ pentru pilonul meu principal de conținut și actualizează notele de filmare.',
    bpSendFilmingLabel: 'Trimite cadrele Blueprint la Filmare',
    bpSendFilmingPrompt: 'Trimite toate cadrele din acest Visual Blueprint direct în Modul de Filmare.',
    ctxCarouselPrompt: (title) => `Transformă scriptul meu deschis „${title}” într-un draft de Carusel cu 7 slide-uri.`,
    ctxStoriesPrompt: (title) => `Scrie 3 Instagram Stories de lansare pentru scriptul meu deschis „${title}”.`,
    ctxFilmingPrompt: (title) => `Trimite cadrele din „${title}” în Modul de Filmare.`,
    defaultScriptLabel: 'Scrie script de 30s în Voice DNA',
    defaultScriptPrompt: 'Scrie un script de Reel de 30 de secunde cu retenție mare în Voice DNA-ul meu, bazat pe tiparele mele validate.',
    defaultCarouselLabel: 'Generează Carusel cu 7 slide-uri',
    defaultCarouselPrompt: 'Generează un draft de Carusel de autoritate cu 7 slide-uri pentru pilonul meu principal de conținut.',
  },
  es: {
    sendShotsFilmingLabel: 'Enviar planos a Modo Grabación',
    sendShotsFilmingPrompt: 'Envía los planos de este guion directamente al Modo Grabación agrupados por configuración de cámara.',
    buildCarouselLabel: 'Crear Carrusel de 7 láminas',
    copilotTurnCarouselPrompt: 'Convierte este guion en un borrador de Carrusel de Instagram de 7 láminas con mi ADN de Voz.',
    draftStoriesLabel: 'Redactar 3 Stories de lanzamiento',
    copilotTurnStoriesPrompt: 'Redacta una secuencia de 3 Stories de Instagram de lanzamiento con stickers interactivos para este guion.',
    bpWriteScriptLabel: 'Escribir guion sincronizado al ritmo',
    bpRemixLabel: 'Adaptar a mi nicho',
    bpRemixPrompt: 'Adapta este Blueprint Visual activo a mi pilar principal de contenido y actualiza las notas de grabación.',
    bpSendFilmingLabel: 'Enviar planos del Blueprint a Grabación',
    bpSendFilmingPrompt: 'Envía todos los planos de este Blueprint Visual directamente al Modo Grabación.',
    ctxCarouselPrompt: (title) => `Convierte mi guion abierto «${title}» en un borrador de Carrusel de 7 láminas.`,
    ctxStoriesPrompt: (title) => `Redacta 3 Stories de lanzamiento en Instagram para mi guion abierto «${title}».`,
    ctxFilmingPrompt: (title) => `Envía los planos de «${title}» al Modo Grabación.`,
    defaultScriptLabel: 'Redactar guion de 30s en mi ADN',
    defaultScriptPrompt: 'Escribe un guion de Reel de 30 segundos de alta retención con mi ADN de Voz basado en mis patrones probados.',
    defaultCarouselLabel: 'Generar Carrusel de 7 láminas',
    defaultCarouselPrompt: 'Genera un borrador de Carrusel de autoridad de 7 láminas para mi pilar principal de contenido.',
  },
  fr: {
    sendShotsFilmingLabel: 'Envoyer les plans en Mode Tournage',
    sendShotsFilmingPrompt: 'Envoie les plans de ce script directement en Mode Tournage, regroupés par configuration caméra.',
    buildCarouselLabel: 'Créer un Carrousel de 7 slides',
    copilotTurnCarouselPrompt: 'Transforme ce script en brouillon de Carrousel Instagram de 7 slides avec mon ADN vocal.',
    draftStoriesLabel: 'Rédiger 3 Stories de lancement',
    copilotTurnStoriesPrompt: 'Rédige une séquence de 3 Stories Instagram de lancement avec stickers interactifs pour ce script.',
    bpWriteScriptLabel: 'Écrire un script synchronisé au rythme',
    bpRemixLabel: 'Remixer pour ma niche',
    bpRemixPrompt: 'Remixe ce Visual Blueprint actif pour mon pilier de contenu principal et mets à jour les notes de tournage.',
    bpSendFilmingLabel: 'Envoyer les plans du Blueprint en Tournage',
    bpSendFilmingPrompt: 'Envoie tous les plans de ce Visual Blueprint directement en Mode Tournage.',
    ctxCarouselPrompt: (title) => `Transforme mon script ouvert « ${title} » en brouillon de Carrousel de 7 slides.`,
    ctxStoriesPrompt: (title) => `Rédige 3 Stories Instagram de lancement pour mon script ouvert « ${title} ».`,
    ctxFilmingPrompt: (title) => `Envoie les plans de « ${title} » en Mode Tournage.`,
    defaultScriptLabel: 'Script 30s dans mon ADN vocal',
    defaultScriptPrompt: 'Écris un script Reel de 30 secondes à forte rétention dans mon ADN vocal à partir de mes modèles éprouvés.',
    defaultCarouselLabel: 'Générer un Carrousel de 7 slides',
    defaultCarouselPrompt: 'Génère un brouillon de Carrousel d’autorité de 7 slides pour mon pilier de contenu principal.',
  },
  it: {
    sendShotsFilmingLabel: 'Invia inquadrature a Modalità Riprese',
    sendShotsFilmingPrompt: 'Invia le inquadrature di questo script direttamente in Modalità Riprese raggruppate per setup camera.',
    buildCarouselLabel: 'Crea Carosello da 7 slide',
    copilotTurnCarouselPrompt: 'Trasforma questo script in una bozza di Carosello Instagram da 7 slide con il mio Voice DNA.',
    draftStoriesLabel: 'Scrivi 3 Storie di lancio',
    copilotTurnStoriesPrompt: 'Scrivi una sequenza di 3 Storie Instagram di lancio con sticker interattivi per questo script.',
    bpWriteScriptLabel: 'Scrivi script sincronizzato al ritmo',
    bpRemixLabel: 'Adatta alla mia nicchia',
    bpRemixPrompt: 'Adatta questo Visual Blueprint attivo al mio pilastro principale di contenuti e aggiorna le note di ripresa.',
    bpSendFilmingLabel: 'Invia inquadrature Blueprint alle Riprese',
    bpSendFilmingPrompt: 'Invia tutte le inquadrature di questo Visual Blueprint direttamente in Modalità Riprese.',
    ctxCarouselPrompt: (title) => `Trasforma il mio script aperto «${title}» in una bozza di Carosello da 7 slide.`,
    ctxStoriesPrompt: (title) => `Scrivi 3 Storie Instagram di lancio per il mio script aperto «${title}».`,
    ctxFilmingPrompt: (title) => `Invia le inquadrature di «${title}» in Modalità Riprese.`,
    defaultScriptLabel: 'Bozza script 30s con Voice DNA',
    defaultScriptPrompt: 'Scrivi uno script Reel da 30 secondi ad alta ritenzione nel mio Voice DNA basato sui miei schemi provati.',
    defaultCarouselLabel: 'Genera Carosello da 7 slide',
    defaultCarouselPrompt: 'Genera una bozza di Carosello di autorità da 7 slide per il mio pilastro principale di contenuti.',
  },
  pt: {
    sendShotsFilmingLabel: 'Enviar cenas ao Modo Gravação',
    sendShotsFilmingPrompt: 'Envie as cenas deste roteiro diretamente para o Modo Gravação agrupadas por setup de câmera.',
    buildCarouselLabel: 'Criar Carrossel de 7 slides',
    copilotTurnCarouselPrompt: 'Transforme este roteiro em um rascunho de Carrossel do Instagram com 7 slides no meu Voice DNA.',
    draftStoriesLabel: 'Rascunhar 3 Stories de lançamento',
    copilotTurnStoriesPrompt: 'Rascunhe uma sequência de 3 Stories de lançamento no Instagram com stickers interativos para este roteiro.',
    bpWriteScriptLabel: 'Escrever roteiro sincronizado ao ritmo',
    bpRemixLabel: 'Adaptar para o meu nicho',
    bpRemixPrompt: 'Adapte este Visual Blueprint ativo para o meu pilar principal de conteúdo e atualize as notas de gravação.',
    bpSendFilmingLabel: 'Enviar cenas do Blueprint à Gravação',
    bpSendFilmingPrompt: 'Envie todas as cenas deste Visual Blueprint diretamente para o Modo Gravação.',
    ctxCarouselPrompt: (title) => `Transforme meu roteiro aberto «${title}» em um rascunho de Carrossel de 7 slides.`,
    ctxStoriesPrompt: (title) => `Rascunhe 3 Stories de lançamento no Instagram para meu roteiro aberto «${title}».`,
    ctxFilmingPrompt: (title) => `Envie as cenas de «${title}» para o Modo Gravação.`,
    defaultScriptLabel: 'Roteiro de 30s no meu Voice DNA',
    defaultScriptPrompt: 'Escreva um roteiro de Reel de 30 segundos com alta retenção no meu Voice DNA com base nos meus padrões validados.',
    defaultCarouselLabel: 'Gerar Carrossel de 7 slides',
    defaultCarouselPrompt: 'Gere um rascunho de Carrossel de autoridade com 7 slides para o meu pilar principal de conteúdo.',
  },
  ru: {
    sendShotsFilmingLabel: 'Отправить кадры в Режим съёмки',
    sendShotsFilmingPrompt: 'Отправь кадры из этого сценария прямо в Режим съёмки, сгруппировав по сетапу камеры.',
    buildCarouselLabel: 'Сделать карусель на 7 слайдов',
    copilotTurnCarouselPrompt: 'Преврати этот сценарий в черновик карусели Instagram на 7 слайдов в моём Voice DNA.',
    draftStoriesLabel: 'Написать 3 сторис для запуска',
    copilotTurnStoriesPrompt: 'Напиши серию из 3 сторис Instagram для запуска этого сценария с интерактивными стикерами.',
    bpWriteScriptLabel: 'Написать сценарий в ритм монтажа',
    bpRemixLabel: 'Адаптировать под мою нишу',
    bpRemixPrompt: 'Адаптируй этот активный Visual Blueprint под мой основной контент-столп и обнови заметки по съёмке.',
    bpSendFilmingLabel: 'Отправить кадры Blueprint в Съёмку',
    bpSendFilmingPrompt: 'Отправь все кадры из этого Visual Blueprint прямо в Режим съёмки.',
    ctxCarouselPrompt: (title) => `Преврати мой открытый сценарий «${title}» в черновик карусели на 7 слайдов.`,
    ctxStoriesPrompt: (title) => `Напиши 3 сторис Instagram для запуска моего открытого сценария «${title}».`,
    ctxFilmingPrompt: (title) => `Отправь кадры из «${title}» в Режим съёмки.`,
    defaultScriptLabel: 'Сценарий на 30 сек в Voice DNA',
    defaultScriptPrompt: 'Напиши 30-секундный сценарий Reels с высоким удержанием в моём Voice DNA на основе моих проверенных паттернов.',
    defaultCarouselLabel: 'Создать карусель на 7 слайдов',
    defaultCarouselPrompt: 'Создай черновик экспертной карусели на 7 слайдов по моему основному контент-столпу.',
  },
};

/**
 * Generates 2–3 contextual Next-Move Action Chips at the end of a Copilot agent turn (0 extra API calls).
 * Localized across all 8 launch languages on both server and client.
 */
export function buildCopilotTurnNextMoveChips(params: {
  activeViewContext?: CopilotActiveViewContext | null;
  executedSteps?: CopilotAgentStepEvent[];
  uiLanguage?: UiLanguage | string | null;
}): NextMoveActionChip[] {
  const { activeViewContext, executedSteps = [], uiLanguage } = params;
  const resolvedLang = uiLanguage ? normalizeUiLanguage(uiLanguage) : null;
  const loc = resolvedLang ? LOCALIZED_TURN_NEXT_MOVE_STRINGS[resolvedLang] : null;
  const pickText = (
    locValue: string | undefined,
    i18nKey: string,
    vars: Record<string, string> | undefined,
    enFallback: string
  ): string => {
    if (locValue) return locValue;
    return translateFromActiveLanguage(i18nKey, vars, enFallback);
  };

  const chips: NextMoveActionChip[] = [];

  const createdOrUpdatedScript = executedSteps.some(
    (s) =>
      (s.toolName === 'create_or_update_script' || s.toolName === 'studio_workspace_manage') &&
      s.status === 'completed'
  );
  const sentToFilming = executedSteps.some(
    (s) => s.toolName === 'send_shots_to_filming_mode' && s.status === 'completed'
  );
  const createdCarousel = executedSteps.some(
    (s) =>
      (s.toolName === 'generate_carousel_draft' || s.toolName === 'studio_multiformat_draft') &&
      s.status === 'completed'
  );

  if (createdOrUpdatedScript) {
    if (!sentToFilming) {
      chips.push({
        id: 'copilot-next-filming',
        label: pickText(
          loc?.sendShotsFilmingLabel,
          'workspace:nextMoveChips.sendShotsFilmingLabel',
          undefined,
          LOCALIZED_TURN_NEXT_MOVE_STRINGS.en.sendShotsFilmingLabel
        ),
        actionKind: 'copilot-prompt',
        prompt: pickText(
          loc?.sendShotsFilmingPrompt,
          'workspace:nextMoveChips.sendShotsFilmingPrompt',
          undefined,
          LOCALIZED_TURN_NEXT_MOVE_STRINGS.en.sendShotsFilmingPrompt
        ),
      });
    }
    if (!createdCarousel) {
      chips.push({
        id: 'copilot-next-carousel',
        label: pickText(
          loc?.buildCarouselLabel,
          'workspace:nextMoveChips.buildCarouselLabel',
          undefined,
          LOCALIZED_TURN_NEXT_MOVE_STRINGS.en.buildCarouselLabel
        ),
        actionKind: 'copilot-prompt',
        prompt: pickText(
          loc?.copilotTurnCarouselPrompt,
          'workspace:nextMoveChips.copilotTurnCarouselPrompt',
          undefined,
          LOCALIZED_TURN_NEXT_MOVE_STRINGS.en.copilotTurnCarouselPrompt
        ),
      });
    }
    chips.push({
      id: 'copilot-next-stories',
      label: pickText(
        loc?.draftStoriesLabel,
        'workspace:nextMoveChips.draftStoriesLabel',
        undefined,
        LOCALIZED_TURN_NEXT_MOVE_STRINGS.en.draftStoriesLabel
      ),
      actionKind: 'copilot-prompt',
      prompt: pickText(
        loc?.copilotTurnStoriesPrompt,
        'workspace:nextMoveChips.copilotTurnStoriesPrompt',
        undefined,
        LOCALIZED_TURN_NEXT_MOVE_STRINGS.en.copilotTurnStoriesPrompt
      ),
    });
    return chips.slice(0, 3);
  }

  if (activeViewContext?.activeVisualBlueprint && activeViewContext.activeVisualBlueprint.sceneCount > 0) {
    const bp = activeViewContext.activeVisualBlueprint;
    return buildBlueprintNextMoveChips({
      id: bp.id,
      fileName: bp.title,
      analyzedAt: '',
      summary: bp.title,
      estimatedDuration: `${bp.totalDurationSec}s`,
      overallScoreWhyItWorked: '',
      hookDeconstruction: {
        visualHook: '',
        spokenHook: '',
        onScreenTextStyle: '',
        audioAndSfxHook: '',
      },
      pacingAndEditing: {
        averageCutCadence: bp.pacingRhythm,
        bRollRatio: '',
        cameraAndLighting: '',
        soundDesignAndMusic: '',
        retentionTriggers: [],
      },
      shotByShot: [],
      brandAdaptationChecklist: [],
      adaptedIdeas: [],
      scenes: bp.scenes as unknown as VisualBlueprintScene[],
      blueprintSummary: {
        totalDurationSec: bp.totalDurationSec,
        totalCuts: bp.sceneCount,
        averageShotLengthSec: Number((bp.totalDurationSec / Math.max(1, bp.sceneCount)).toFixed(1)),
        hookCutsFirst3Sec: 2,
        pacingStyle: bp.pacingRhythm,
        colorAndMoodOverview: bp.primaryFormat,
        audioStrategy: '',
      },
    }).map((c) => {
      if (c.actionKind === 'write-beat-script') {
        return loc ? { ...c, label: loc.bpWriteScriptLabel } : c;
      }
      const isRemix = c.id === 'chip-bp-remix';
      const fallbackLoc = loc || LOCALIZED_TURN_NEXT_MOVE_STRINGS.en;
      return {
        ...c,
        ...(loc ? { label: isRemix ? loc.bpRemixLabel : loc.bpSendFilmingLabel } : {}),
        actionKind: 'copilot-prompt' as const,
        prompt: isRemix ? fallbackLoc.bpRemixPrompt : fallbackLoc.bpSendFilmingPrompt,
      };
    });
  }

  if (activeViewContext?.activeScript) {
    const scriptTitle = activeViewContext.activeScript.title;
    return [
      {
        id: 'copilot-ctx-carousel',
        label: pickText(
          loc?.buildCarouselLabel,
          'workspace:nextMoveChips.buildCarouselLabel',
          undefined,
          LOCALIZED_TURN_NEXT_MOVE_STRINGS.en.buildCarouselLabel
        ),
        actionKind: 'copilot-prompt',
        prompt: pickText(
          loc?.ctxCarouselPrompt(scriptTitle),
          'workspace:nextMoveChips.ctxCarouselPrompt',
          { title: scriptTitle },
          LOCALIZED_TURN_NEXT_MOVE_STRINGS.en.ctxCarouselPrompt(scriptTitle)
        ),
      },
      {
        id: 'copilot-ctx-stories',
        label: pickText(
          loc?.draftStoriesLabel,
          'workspace:nextMoveChips.draftStoriesLabel',
          undefined,
          LOCALIZED_TURN_NEXT_MOVE_STRINGS.en.draftStoriesLabel
        ),
        actionKind: 'copilot-prompt',
        prompt: pickText(
          loc?.ctxStoriesPrompt(scriptTitle),
          'workspace:nextMoveChips.ctxStoriesPrompt',
          { title: scriptTitle },
          LOCALIZED_TURN_NEXT_MOVE_STRINGS.en.ctxStoriesPrompt(scriptTitle)
        ),
      },
      {
        id: 'copilot-ctx-filming',
        label: pickText(
          loc?.sendShotsFilmingLabel,
          'workspace:nextMoveChips.sendShotsFilmingLabel',
          undefined,
          LOCALIZED_TURN_NEXT_MOVE_STRINGS.en.sendShotsFilmingLabel
        ),
        actionKind: 'copilot-prompt',
        prompt: pickText(
          loc?.ctxFilmingPrompt(scriptTitle),
          'workspace:nextMoveChips.ctxFilmingPrompt',
          { title: scriptTitle },
          LOCALIZED_TURN_NEXT_MOVE_STRINGS.en.ctxFilmingPrompt(scriptTitle)
        ),
      },
    ];
  }

  return [
    {
      id: 'copilot-default-script',
      label: pickText(
        loc?.defaultScriptLabel,
        'workspace:nextMoveChips.defaultScriptLabel',
        undefined,
        LOCALIZED_TURN_NEXT_MOVE_STRINGS.en.defaultScriptLabel
      ),
      actionKind: 'copilot-prompt',
      prompt: pickText(
        loc?.defaultScriptPrompt,
        'workspace:nextMoveChips.defaultScriptPrompt',
        undefined,
        LOCALIZED_TURN_NEXT_MOVE_STRINGS.en.defaultScriptPrompt
      ),
    },
    {
      id: 'copilot-default-carousel',
      label: pickText(
        loc?.defaultCarouselLabel,
        'workspace:nextMoveChips.defaultCarouselLabel',
        undefined,
        LOCALIZED_TURN_NEXT_MOVE_STRINGS.en.defaultCarouselLabel
      ),
      actionKind: 'copilot-prompt',
      prompt: pickText(
        loc?.defaultCarouselPrompt,
        'workspace:nextMoveChips.defaultCarouselPrompt',
        undefined,
        LOCALIZED_TURN_NEXT_MOVE_STRINGS.en.defaultCarouselPrompt
      ),
    },
  ];
}
