import { useSyncExternalStore } from 'react';
import type {
  DissectReelPayload,
  GlobalCreatorItem,
  GlobalReelItem,
  ReelAiBreakdown,
  ReelWorkspaceTransferPayload,
} from '../types/reelsFeed';
import { pauseAllInlinePageVideos } from './videoDetailsSheetUtils';

export type VideoDetailsModalTab = 'breakdown' | 'beats' | 'transcript';

export interface MinimizedVideoDetailsCallbacks {
  onToggleTrackCreator?: (handle: string) => void;
  onReelUpdated?: (updated: GlobalReelItem) => void;
  onDissectIntoScript?: (payload: DissectReelPayload) => void;
  onSendToVideoAnalyzer?: (payload: ReelWorkspaceTransferPayload) => void;
  onSendToBoardAgent?: (payload: ReelWorkspaceTransferPayload) => void;
  onAddReelToBoard?: (reel: GlobalReelItem) => Promise<void> | void;
  onNavigatePrev?: () => void;
  onNavigateNext?: () => void;
  onToggleMoreLikeThis?: (reel: GlobalReelItem) => Promise<void> | void;
}

export interface MinimizedVideoDetailsSnapshot {
  status: 'minimized' | 'restored';
  reel: GlobalReelItem;
  creator?: GlobalCreatorItem | null;
  isCreatorTracked?: boolean;
  isTrainedInBrain?: boolean;
  isMoreLikeThis?: boolean;
  activeTab: VideoDetailsModalTab;
  savedScrollTop: number;
  cachedAnalysis?: ReelAiBreakdown | null;
  userId?: string;
  callbacks: MinimizedVideoDetailsCallbacks;
}

let currentSnapshot: MinimizedVideoDetailsSnapshot | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((listener) => listener());
}

export function getMinimizedVideoDetailsSnapshot(): MinimizedVideoDetailsSnapshot | null {
  return currentSnapshot;
}

export function subscribeMinimizedVideoDetails(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Stores the active Video Details state strictly in memory (never in localStorage)
 * behind the compact bottom floating restore pill.
 */
export function minimizeVideoDetails(
  payload: Omit<MinimizedVideoDetailsSnapshot, 'status'>
): void {
  currentSnapshot = {
    ...payload,
    status: 'minimized',
  };
  emit();
}

/**
 * Pauses any playing inline VideoRadar video and restores the minimized Video Details sheet.
 */
export function restoreMinimizedVideoDetails(): void {
  if (!currentSnapshot) return;
  pauseAllInlinePageVideos();
  currentSnapshot = {
    ...currentSnapshot,
    status: 'restored',
  };
  emit();
}

/**
 * Keeps the in-memory restored Reel & cached breakdown fresh if updated while restored.
 */
export function updateMinimizedVideoDetailsReel(
  updatedReel: GlobalReelItem,
  cachedAnalysis?: ReelAiBreakdown | null
): void {
  if (!currentSnapshot || currentSnapshot.reel.shortcode !== updatedReel.shortcode) return;
  currentSnapshot = {
    ...currentSnapshot,
    reel: updatedReel,
    cachedAnalysis: cachedAnalysis !== undefined ? cachedAnalysis : currentSnapshot.cachedAnalysis,
  };
  emit();
}

/**
 * Clears any minimized/restored Video Details snapshot from memory.
 * Called on explicit Close (`×`), pill dismiss (`×`), opening a new Reel, or sign-out.
 */
export function clearMinimizedVideoDetails(): void {
  if (!currentSnapshot) return;
  currentSnapshot = null;
  emit();
}

export function useMinimizedVideoDetails(): MinimizedVideoDetailsSnapshot | null {
  return useSyncExternalStore(
    subscribeMinimizedVideoDetails,
    getMinimizedVideoDetailsSnapshot,
    getMinimizedVideoDetailsSnapshot
  );
}
