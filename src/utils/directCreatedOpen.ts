/**
 * Pure, deterministic post-creation routing helper.
 *
 * Guarantees that whenever a user creates a Script, Shot List, or Storyboard
 * from ANY entry point (Explore, Tracked Channels, Create Launchpad, Quick Create,
 * AI Agent, Library Blueprints, Analyzer, Calendar, or Scene Planner), the app
 * lands directly inside that newly created item's editor/canvas — NEVER on the
 * Create 4-card launchpad and NEVER on the Library -> Projects history list.
 *
 * Manual navigation clicks on "Create" still explicitly show the 4-card launchpad.
 */

export type CreatedArtifactKind = 'script' | 'shot_list' | 'storyboard';

export type CreatedStoryboardSurface = 'canvas' | 'studio_hybrid';

export interface CreatedArtifactTarget {
  kind: CreatedArtifactKind;
  id: string;
  /**
   * Visual ProductionBoard storyboards open on the Storyboard canvas
   * (`studioScriptsMode: 'storyboard'`). 4-shelf hybrid storyboard projects
   * (`ScriptBlueprint` in the Storyboards shelf) open directly inside the
   * ScriptStudio hybrid storyboard editor (`studioScriptsMode: 'scripts'`).
   * Defaults to `'canvas'`.
   */
  storyboardSurface?: CreatedStoryboardSurface;
  /** When true, hand off directly into Standalone Video Editor for this script. */
  openInVideoEditor?: boolean;
}

export interface DirectOpenDestination {
  section: 'studio' | 'video-editor';
  subTab: 'scripts' | 'editor';
  studioScriptsMode: 'scripts' | 'storyboard';
  studioViewMode: 'editor';
  studioMobileScreen: 'editor';
  bypassCreateLaunchpad: true;
  activeScriptId?: string;
  activeBoardId?: string;
}

export type LaunchpadNavigationIntent =
  | 'explicit_create_nav'
  | 'direct_open_created'
  | 'open_existing_project'
  | 'route_sync';

const SHOT_LIST_FORMAT_IDS = new Set([
  'cinematic_visual',
  'cinematic_broll',
  'before_after',
  'pov_day_in_life',
  'broll_montage',
  'silent_visual',
  'shot_list',
]);

const HYBRID_STORYBOARD_FORMAT_IDS = new Set([
  'voiceover_broll',
  'storytelling_minidoc',
  'tutorial_breakdown',
  'listicle_tips',
  'split_screen_comparison',
  'hybrid_storyboard',
]);

export interface ScriptArtifactShape {
  productionFormat?: string | null;
  videoFormat?: string | null;
  outputMode?: string | null;
  creativeBrief?: {
    videoFormat?: string | null;
    formatId?: string | null;
    answers?: Record<string, unknown> | null;
  } | null;
}

/**
 * Infers the created artifact kind for a ScriptBlueprint so creation handlers
 * route scripts, shot lists, and 4-shelf hybrid storyboards cleanly through the
 * single direct-open helper.
 */
export function inferCreatedScriptArtifactKind(
  script: ScriptArtifactShape | null | undefined
): { kind: CreatedArtifactKind; storyboardSurface?: CreatedStoryboardSurface } {
  if (!script) {
    return { kind: 'script' };
  }

  const candidates = [
    script.outputMode,
    script.videoFormat,
    script.productionFormat,
    script.creativeBrief?.videoFormat,
    script.creativeBrief?.formatId,
    typeof script.creativeBrief?.answers?.format === 'string'
      ? script.creativeBrief.answers.format
      : undefined,
  ]
    .map((v) => String(v || '').trim().toLowerCase())
    .filter(Boolean);

  for (const c of candidates) {
    if (SHOT_LIST_FORMAT_IDS.has(c)) {
      return { kind: 'shot_list' };
    }
  }

  for (const c of candidates) {
    if (HYBRID_STORYBOARD_FORMAT_IDS.has(c)) {
      return { kind: 'storyboard', storyboardSurface: 'studio_hybrid' };
    }
  }

  return { kind: 'script' };
}

/**
 * Resolves the exact workspace destination for opening a newly created artifact.
 * Always sets `bypassCreateLaunchpad: true` and `studioMobileScreen: 'editor'`
 * so neither desktop nor mobile (`390x844`) falls back to the launchpad or list.
 */
export function resolveDirectOpenDestination(
  target: CreatedArtifactTarget
): DirectOpenDestination {
  const cleanId = String(target.id || '').trim();

  if (target.openInVideoEditor && target.kind !== 'storyboard') {
    return {
      section: 'video-editor',
      subTab: 'editor',
      studioScriptsMode: 'scripts',
      studioViewMode: 'editor',
      studioMobileScreen: 'editor',
      bypassCreateLaunchpad: true,
      activeScriptId: cleanId,
    };
  }

  if (target.kind === 'storyboard' && (target.storyboardSurface ?? 'canvas') === 'canvas') {
    return {
      section: 'studio',
      subTab: 'scripts',
      studioScriptsMode: 'storyboard',
      studioViewMode: 'editor',
      studioMobileScreen: 'editor',
      bypassCreateLaunchpad: true,
      activeBoardId: cleanId,
    };
  }

  return {
    section: 'studio',
    subTab: 'scripts',
    studioScriptsMode: 'scripts',
    studioViewMode: 'editor',
    studioMobileScreen: 'editor',
    bypassCreateLaunchpad: true,
    activeScriptId: cleanId,
  };
}

/**
 * Pure state-transition rule for `showCreateLaunchpad`.
 *
 * - Direct creation opens (`direct_open_created`) and opening a specific saved
 *   project (`open_existing_project`) ALWAYS dismiss the launchpad (`false`).
 * - Explicit user clicks on the Create nav tab (`explicit_create_nav`) targeting
 *   `studio / scripts` ALWAYS show the 4-card launchpad (`true`).
 * - Background/route sync events (`route_sync`) NEVER clobber an active
 *   direct-open guard back to `true`.
 */
export function resolveCreateLaunchpadOnNavigation(params: {
  currentShowLaunchpad: boolean;
  intent: LaunchpadNavigationIntent;
  targetSection: string;
  targetSubTab?: string;
  directOpenGuardActive?: boolean;
}): boolean {
  if (params.intent === 'direct_open_created' || params.intent === 'open_existing_project') {
    return false;
  }

  if (params.intent === 'explicit_create_nav') {
    const isCreateScriptsRoot =
      params.targetSection === 'studio' &&
      (!params.targetSubTab || params.targetSubTab === 'scripts');
    return isCreateScriptsRoot ? true : params.currentShowLaunchpad;
  }

  // route_sync
  if (params.directOpenGuardActive) {
    return false;
  }
  return params.currentShowLaunchpad;
}
