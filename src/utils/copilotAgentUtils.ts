import { translateFromActiveLanguage } from '../i18n/activeUiLanguageStore.ts';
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

/**
 * Generates 2–3 contextual Next-Move Action Chips at the end of a Copilot agent turn (0 extra API calls).
 */
export function buildCopilotTurnNextMoveChips(params: {
  activeViewContext?: CopilotActiveViewContext | null;
  executedSteps?: CopilotAgentStepEvent[];
}): NextMoveActionChip[] {
  const { activeViewContext, executedSteps = [] } = params;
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
        label: translateFromActiveLanguage('workspace:nextMoveChips.sendShotsFilmingLabel', undefined, 'Send Shots to Filming Mode'),
        actionKind: 'copilot-prompt',
        prompt: translateFromActiveLanguage(
          'workspace:nextMoveChips.sendShotsFilmingPrompt',
          undefined,
          'Send the shots from this script directly to Filming Mode grouped by camera setup.'
        ),
      });
    }
    if (!createdCarousel) {
      chips.push({
        id: 'copilot-next-carousel',
        label: translateFromActiveLanguage('workspace:nextMoveChips.buildCarouselLabel', undefined, 'Build 7-Slide Carousel'),
        actionKind: 'copilot-prompt',
        prompt: translateFromActiveLanguage(
          'workspace:nextMoveChips.copilotTurnCarouselPrompt',
          undefined,
          'Turn this script into a 7-slide Instagram Carousel draft in my Voice DNA.'
        ),
      });
    }
    chips.push({
      id: 'copilot-next-stories',
      label: translateFromActiveLanguage('workspace:nextMoveChips.draftStoriesLabel', undefined, 'Draft 3 Launch Stories'),
      actionKind: 'copilot-prompt',
      prompt: translateFromActiveLanguage(
        'workspace:nextMoveChips.copilotTurnStoriesPrompt',
        undefined,
        'Draft a 3-frame Instagram Story launch sequence with interactive stickers for this script.'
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
    }).map((c) =>
      c.actionKind === 'write-beat-script'
        ? c
        : {
            ...c,
            actionKind: 'copilot-prompt' as const,
            prompt:
              c.id === 'chip-bp-remix'
                ? 'Remix this active Visual Blueprint to my primary content pillar and update the recreation notes.'
                : 'Send all shots from this Visual Blueprint directly to Filming Mode.',
          }
    );
  }

  if (activeViewContext?.activeScript) {
    return [
      {
        id: 'copilot-ctx-carousel',
        label: translateFromActiveLanguage('workspace:nextMoveChips.buildCarouselLabel', undefined, 'Build 7-Slide Carousel'),
        actionKind: 'copilot-prompt',
        prompt: translateFromActiveLanguage(
          'workspace:nextMoveChips.ctxCarouselPrompt',
          { title: activeViewContext.activeScript.title },
          `Turn my open script "${activeViewContext.activeScript.title}" into a 7-slide Carousel draft.`
        ),
      },
      {
        id: 'copilot-ctx-stories',
        label: translateFromActiveLanguage('workspace:nextMoveChips.draftStoriesLabel', undefined, 'Draft 3 Launch Stories'),
        actionKind: 'copilot-prompt',
        prompt: translateFromActiveLanguage(
          'workspace:nextMoveChips.ctxStoriesPrompt',
          { title: activeViewContext.activeScript.title },
          `Draft 3 launch Instagram Stories for my open script "${activeViewContext.activeScript.title}".`
        ),
      },
      {
        id: 'copilot-ctx-filming',
        label: translateFromActiveLanguage('workspace:nextMoveChips.sendShotsFilmingLabel', undefined, 'Send Shots to Filming Mode'),
        actionKind: 'copilot-prompt',
        prompt: translateFromActiveLanguage(
          'workspace:nextMoveChips.ctxFilmingPrompt',
          { title: activeViewContext.activeScript.title },
          `Send the shots from "${activeViewContext.activeScript.title}" to Filming Mode.`
        ),
      },
    ];
  }

  return [
    {
      id: 'copilot-default-script',
      label: translateFromActiveLanguage('workspace:nextMoveChips.defaultScriptLabel', undefined, 'Draft 30s Voice-DNA Script'),
      actionKind: 'copilot-prompt',
      prompt: translateFromActiveLanguage(
        'workspace:nextMoveChips.defaultScriptPrompt',
        undefined,
        'Write a 30-second high-retention Reel script in my Voice DNA based on my proven patterns.'
      ),
    },
    {
      id: 'copilot-default-carousel',
      label: translateFromActiveLanguage('workspace:nextMoveChips.defaultCarouselLabel', undefined, 'Generate 7-Slide Carousel'),
      actionKind: 'copilot-prompt',
      prompt: translateFromActiveLanguage(
        'workspace:nextMoveChips.defaultCarouselPrompt',
        undefined,
        'Generate a 7-slide authority Carousel draft for my primary content pillar.'
      ),
    },
  ];
}
