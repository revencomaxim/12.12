import type { ExportResolutionPreset } from './exportCapabilities';
import type { SupportedFcpxmlFps } from './fcpxmlExporter';
import type { VoicePolishPreset } from './voicePolishChain';

export type VideoEditorTab = 'cut' | 'polish' | 'export';

export interface VideoEditorTabDescriptor {
  id: VideoEditorTab;
  label: string;
}

/**
 * Strictly 3 short single-row tabs for the simplified 2.5/10 Video Editor.
 * Keeps iPhone (390px) navigation zero-wrap and thumb-friendly.
 */
export const VIDEO_EDITOR_TABS: readonly VideoEditorTabDescriptor[] = [
  { id: 'cut', label: 'Cut' },
  { id: 'polish', label: 'Polish' },
  { id: 'export', label: 'Export' },
] as const;

/**
 * Export Studio stays completely hidden until a creator loads at least one clip,
 * keeping the initial Video Editor screen a calm, single-focus dropzone.
 */
export function shouldShowExportStudio(hasLoadedVideo: boolean): boolean {
  return Boolean(hasLoadedVideo);
}

/**
 * Single-clip edits do not need a dedicated Multi-Clip Media Pool card;
 * reveal the pool automatically once a creator adds 2+ clips or any B-roll overlay.
 */
export function shouldShowMediaPoolSection(
  clipCount: number,
  brollOverlayCount: number
): boolean {
  return clipCount > 1 || brollOverlayCount > 0;
}

export interface ActivePolishSummaryInput {
  voicePreset: VoicePolishPreset;
  captionsEnabled: boolean;
  captionCueCount: number;
  autoPunchInEnabled: boolean;
  safeZoneOverlay: boolean;
  musicEnabled: boolean;
}

/**
 * Counts how many active finishing enhancements are turned on in the Polish tab
 * so the tab can display a subtle, accurate count without pill clutter.
 */
export function countActivePolishEnhancements(input: ActivePolishSummaryInput): number {
  let count = 0;
  if (input.voicePreset !== 'off') count += 1;
  if (input.captionsEnabled) count += 1;
  if (input.autoPunchInEnabled) count += 1;
  if (input.safeZoneOverlay) count += 1;
  if (input.musicEnabled) count += 1;
  return count;
}

const VOICE_LABEL_MAP: Record<VoicePolishPreset, string> = {
  off: 'Raw Voice',
  clean_voice: 'Clean Voice',
  broadcast: 'Studio Broadcast',
};

/**
 * Builds a clean, unboxed 1-line summary of current export defaults shown above
 * the 1-tap Export MP4 button while Pro NLE formats remain neatly tucked in the drawer.
 */
export function formatExportDefaultSummary(params: {
  resolution: ExportResolutionPreset;
  fps: SupportedFcpxmlFps;
  normalizeTo14Lufs: boolean;
  voicePreset: VoicePolishPreset;
  containerLabel?: string;
}): string {
  const parts: string[] = [
    params.resolution,
    `${params.fps} fps`,
    params.normalizeTo14Lufs ? '-14 LUFS' : VOICE_LABEL_MAP[params.voicePreset],
  ];
  if (params.containerLabel) {
    parts.push(params.containerLabel);
  }
  return parts.join(' · ');
}

/**
 * Resolves the primary AI alignment button label cleanly for linked-script vs freeform mode.
 */
export function getAiAlignActionLabel(params: {
  isAligning: boolean;
  stepLabel: string | null;
  hasLinkedScript: boolean;
}): string {
  if (params.isAligning) {
    return params.stepLabel || 'Analyzing audio...';
  }
  return params.hasLinkedScript ? 'AI Script-Align' : 'AI Auto-Cut & Captions';
}
