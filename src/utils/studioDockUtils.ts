export type CarouselDockGroupId =
  | 'slides'
  | 'text'
  | 'fonts'
  | 'colors'
  | 'styles'
  | 'visual'
  | 'layout'
  | 'ai'
  | 'export';

export type StoryboardDockGroupId =
  | 'boards'
  | 'add'
  | 'draw'
  | 'layout'
  | 'beats'
  | 'card'
  | 'refs'
  | 'timeline'
  | 'view';

export interface StudioDockGroupMeta<TId extends string = string> {
  id: TId;
  label: string;
  subtitle: string;
  accent?: 'amber' | 'teal';
}

export const CAROUSEL_DOCK_GROUPS: readonly StudioDockGroupMeta<CarouselDockGroupId>[] = [
  { id: 'slides', label: 'Slides', subtitle: 'Filmstrip, order, upload & transitions', accent: 'amber' },
  { id: 'text', label: 'Text', subtitle: 'Layers, headline & body copy controls', accent: 'amber' },
  { id: 'fonts', label: 'Fonts', subtitle: 'Main & accent typography pairings', accent: 'amber' },
  { id: 'colors', label: 'Colors', subtitle: 'Color combos, Style DNA & text FX', accent: 'teal' },
  { id: 'styles', label: 'Styles', subtitle: 'Creator kits, templates & slide frames', accent: 'teal' },
  { id: 'visual', label: 'Visual & Effects', subtitle: 'Crop, zoom, tone, scrims, displacement, LUT & grain', accent: 'amber' },
  { id: 'layout', label: 'Layout', subtitle: 'Slide layouts, snap grid & placement', accent: 'amber' },
  { id: 'ai', label: 'AI', subtitle: 'Auto-design, smart layout & hooks', accent: 'teal' },
  { id: 'export', label: 'Export', subtitle: 'Ratio, IG preview, snapshots & ZIP', accent: 'amber' },
] as const;

export const STORYBOARD_DOCK_GROUPS: readonly StudioDockGroupMeta<StoryboardDockGroupId>[] = [
  { id: 'boards', label: 'Boards', subtitle: 'Switch projects or build from script', accent: 'amber' },
  { id: 'add', label: 'Add', subtitle: 'Drop memos, shot cues, lists & photos', accent: 'amber' },
  { id: 'draw', label: 'Draw', subtitle: 'Select, pan, ink, arrows & callouts', accent: 'teal' },
  { id: 'layout', label: 'Layout', subtitle: 'Tidy grid, AI organize, snap & zoom', accent: 'amber' },
  { id: 'beats', label: 'Beats', subtitle: 'Filter cards by narrative beat', accent: 'teal' },
  { id: 'card', label: 'Card', subtitle: 'Inspect & edit selected card specs', accent: 'amber' },
  { id: 'refs', label: 'Refs', subtitle: 'ShotDeck visual look references', accent: 'teal' },
  { id: 'timeline', label: 'Timeline', subtitle: 'Sequenced cue timing scrubber', accent: 'amber' },
  { id: 'view', label: 'View', subtitle: 'Board surface, focus mode & export', accent: 'teal' },
] as const;

export type SceneDockGroupId =
  | 'shots'
  | 'inspector'
  | 'director'
  | 'ai'
  | 'location'
  | 'export';

export type AnalyzerDockGroupId =
  | 'setup'
  | 'hooks'
  | 'pacing'
  | 'shots'
  | 'adapt'
  | 'ideas'
  | 'history';

export const SCENE_DOCK_GROUPS: readonly StudioDockGroupMeta<SceneDockGroupId>[] = [
  { id: 'shots', label: 'Shots', subtitle: 'A-to-Z sequence, filters & filmed progress', accent: 'amber' },
  { id: 'inspector', label: 'Frame', subtitle: '9:16 framing, AI still & camera specs', accent: 'teal' },
  { id: 'director', label: 'Plan', subtitle: 'Story arc, lighting blueprint & saved plans', accent: 'amber' },
  { id: 'ai', label: 'AI Shoot', subtitle: 'Generate Push / Pull / Legs / Custom plans', accent: 'teal' },
  { id: 'location', label: 'Location', subtitle: 'Switch venue, scan space & jump to zones', accent: 'amber' },
  { id: 'export', label: 'Export', subtitle: 'On-set checklist, Storyboard & Script sync', accent: 'teal' },
] as const;

export const ANALYZER_DOCK_GROUPS: readonly StudioDockGroupMeta<AnalyzerDockGroupId>[] = [
  { id: 'setup', label: 'Upload', subtitle: 'Reference clip, target length & notes', accent: 'amber' },
  { id: 'hooks', label: 'Hooks', subtitle: '0-3s visual, spoken, text & audio hooks', accent: 'teal' },
  { id: 'pacing', label: 'Pacing', subtitle: 'Cut cadence, lighting, sound & retention', accent: 'amber' },
  { id: 'shots', label: 'Shots', subtitle: 'Second-by-second breakdown & video seek', accent: 'teal' },
  { id: 'adapt', label: 'Adapt', subtitle: 'Winning elements mapped to your brand', accent: 'amber' },
  { id: 'ideas', label: 'Ideas', subtitle: '3 brand-adapted pitches ready to script', accent: 'teal' },
  { id: 'history', label: 'Saved', subtitle: 'Switch previous video breakdowns', accent: 'amber' },
] as const;

export interface DockToggleResult<TId extends string> {
  activeGroup: TId | null;
  isOpen: boolean;
}

/**
 * CapCut-style dock toggle:
 * - Clicking a closed or different category opens that category compartment.
 * - Clicking the currently open category collapses the tray to maximize live preview.
 */
export function toggleDockGroup<TId extends string>(
  currentGroup: TId | null,
  clickedGroup: TId
): DockToggleResult<TId> {
  if (currentGroup === clickedGroup) {
    return { activeGroup: null, isOpen: false };
  }
  return { activeGroup: clickedGroup, isOpen: true };
}

/**
 * Returns the adjacent compartment when stepping left/right across the bottom dock.
 */
export function getAdjacentDockGroup<TId extends string>(
  groups: readonly StudioDockGroupMeta<TId>[],
  currentGroup: TId | null,
  direction: 'prev' | 'next'
): TId | null {
  if (groups.length === 0) return null;
  if (currentGroup === null) {
    return direction === 'next' ? groups[0].id : groups[groups.length - 1].id;
  }
  const idx = groups.findIndex((g) => g.id === currentGroup);
  if (idx === -1) return groups[0].id;
  const nextIdx =
    direction === 'next'
      ? (idx + 1) % groups.length
      : (idx - 1 + groups.length) % groups.length;
  return groups[nextIdx].id;
}

export interface PreviewViewportBudget {
  previewHeightPx: number;
  trayMaxHeightPx: number;
  shouldAutoCompactTray: boolean;
}

/**
 * Guarantees that the live preview canvas always retains a usable vertical budget
 * even on compact mobile screens or landscape iPhones when a bottom compartment is open.
 */
export function computePreviewViewportBudget(
  viewportHeightPx: number,
  topChromePx: number,
  dockBarPx: number,
  desiredTrayPx: number,
  isTrayOpen: boolean
): PreviewViewportBudget {
  const safeViewport = Math.max(320, viewportHeightPx);
  const availableStagePx = Math.max(180, safeViewport - topChromePx - dockBarPx);

  if (!isTrayOpen) {
    return {
      previewHeightPx: availableStagePx,
      trayMaxHeightPx: 0,
      shouldAutoCompactTray: false,
    };
  }

  const minPreviewPx = safeViewport <= 500 ? 180 : 250;
  const maxAllowedTrayPx = Math.max(120, availableStagePx - minPreviewPx);
  const clampedTrayPx = Math.min(desiredTrayPx, maxAllowedTrayPx);
  const previewHeightPx = Math.max(minPreviewPx, availableStagePx - clampedTrayPx);

  return {
    previewHeightPx,
    trayMaxHeightPx: clampedTrayPx,
    shouldAutoCompactTray: clampedTrayPx < desiredTrayPx,
  };
}

export interface FittedCanvasDimensions {
  width: number;
  height: number;
}

/**
 * Computes the largest crisp preview dimensions for a carousel slide inside a live stage.
 * Uses tight padding on mobile phones so portrait slides stay big, readable, and touch-friendly.
 */
export function computeFittedCarouselCanvas(
  stageWidthPx: number,
  stageHeightPx: number,
  ratioNumeric: number,
  isCompactViewport: boolean
): FittedCanvasDimensions {
  const padX = isCompactViewport ? 14 : 64;
  const padY = isCompactViewport ? 8 : 14;
  const availW = Math.max(160, stageWidthPx - padX);
  const availH = Math.max(180, stageHeightPx - padY);
  const height = Math.min(availH, availW / ratioNumeric);
  const width = height * ratioNumeric;
  return {
    width: Math.round(width),
    height: Math.round(height),
  };
}

/**
 * Prevents accidental touch jitter on iPhone from immediately dragging/compressing text
 * when a user simply taps a text layer to select or inspect it.
 */
export function shouldStartLayerDrag(
  deltaClientX: number,
  deltaClientY: number,
  pointerType: string
): boolean {
  const dist = Math.hypot(deltaClientX, deltaClientY);
  const thresholdPx = pointerType === 'touch' ? 10 : 3;
  return dist >= thresholdPx;
}

/**
 * Parses a shot breakdown timestamp string (e.g. "0:04", "0:12 - 0:16", "1:05", "14s")
 * into starting seconds so clicking a shot can seek the live reference video player.
 */
export function parseTimestampToSeconds(timestamp: string): number | null {
  if (!timestamp || typeof timestamp !== 'string') return null;
  const trimmed = timestamp.trim();
  const mmss = trimmed.match(/(\d{1,2}):(\d{2})(?:\.\d+)?/);
  if (mmss) {
    const mins = Number.parseInt(mmss[1], 10);
    const secs = Number.parseInt(mmss[2], 10);
    if (Number.isFinite(mins) && Number.isFinite(secs)) {
      return mins * 60 + secs;
    }
  }
  const secOnly = trimmed.match(/(\d+(?:\.\d+)?)\s*s\b/i);
  if (secOnly) {
    const secs = Number.parseFloat(secOnly[1]);
    if (Number.isFinite(secs) && secs >= 0) {
      return Math.floor(secs);
    }
  }
  return null;
}
