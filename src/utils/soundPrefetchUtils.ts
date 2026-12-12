import {
  normalizeSoundKeySegment,
  type GlobalAudioTrackRow,
} from './audioLibraryUtils.ts';

export interface SoundsScrollPrefetchMetrics {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  totalLoadedTracks: number;
  thresholdRatio?: number;
  minRemainingTracks?: number;
}

/**
 * Predictive 30% scroll-depth check for Sounds Library infinite prefetching:
 * Returns true when:
 * 1) The list doesn't fill 1.4x the viewport height yet, OR
 * 2) User scroll progress crosses `thresholdRatio` (default 30%), OR
 * 3) Remaining distance below the viewport is <= max(900px, 1.2 * clientHeight), OR
 * 4) Estimated tracks remaining below the viewport are fewer than `minRemainingTracks` (default 10).
 */
export function shouldPrefetchNextSoundsBatch(metrics: SoundsScrollPrefetchMetrics): boolean {
  const {
    scrollTop,
    scrollHeight,
    clientHeight,
    totalLoadedTracks,
    thresholdRatio = 0.3,
    minRemainingTracks = 10,
  } = metrics;

  if (clientHeight <= 0 || scrollHeight <= 0 || totalLoadedTracks <= 0) {
    return false;
  }

  // Short list that doesn't fill 1.4x viewport height yet
  if (scrollHeight <= clientHeight * 1.4) {
    return true;
  }

  const maxScroll = Math.max(1, scrollHeight - clientHeight);
  const clampedScrollTop = Math.max(0, scrollTop);
  const scrollProgress = clampedScrollTop / maxScroll;
  if (scrollProgress >= thresholdRatio) {
    return true;
  }

  const distanceToBottom = scrollHeight - (clampedScrollTop + clientHeight);
  if (distanceToBottom <= Math.max(900, clientHeight * 1.2)) {
    return true;
  }

  const viewportBottomRatio = Math.min(1, (clampedScrollTop + clientHeight) / scrollHeight);
  const estimatedTracksBelow = Math.round(totalLoadedTracks * (1 - viewportBottomRatio));
  return estimatedTracksBelow < minRemainingTracks;
}

/**
 * Deduplicates incoming tracks cleanly against already-loaded tracks by both
 * `audio_id` and normalized `(title + artist)` key, preserving existing card order
 * and identity so scroll position and active audio never shift.
 */
export function appendDeduplicatedSoundTracks<T extends GlobalAudioTrackRow>(
  existing: readonly T[],
  incoming: readonly T[]
): { nextTracks: T[]; addedCount: number } {
  if (!incoming || incoming.length === 0) {
    return { nextTracks: [...existing], addedCount: 0 };
  }

  const seenIds = new Set<string>();
  const seenTitleArtist = new Set<string>();

  const makeTitleArtistKey = (track: GlobalAudioTrackRow): string => {
    const t = normalizeSoundKeySegment(track.title);
    const a = normalizeSoundKeySegment(track.artist);
    return t && a ? `${t}::${a}` : '';
  };

  for (const track of existing) {
    if (track.audio_id) seenIds.add(track.audio_id);
    const taKey = makeTitleArtistKey(track);
    if (taKey) seenTitleArtist.add(taKey);
  }

  const fresh: T[] = [];
  for (const track of incoming) {
    if (!track || !track.audio_id) continue;
    if (seenIds.has(track.audio_id)) continue;
    const taKey = makeTitleArtistKey(track);
    if (taKey && seenTitleArtist.has(taKey)) continue;

    seenIds.add(track.audio_id);
    if (taKey) seenTitleArtist.add(taKey);
    fresh.push(track);
  }

  if (fresh.length === 0) {
    return { nextTracks: [...existing], addedCount: 0 };
  }

  return {
    nextTracks: [...existing, ...fresh],
    addedCount: fresh.length,
  };
}
