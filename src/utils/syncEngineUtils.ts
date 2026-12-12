import type { ScriptBlueprint } from '../types/script';
import type { CarouselDeck } from './carouselUtils';

export const MAX_CLOUD_CAROUSEL_PHOTO_BYTES = 320_000;
export const MAX_CLOUD_CAROUSEL_PHOTO_EDGE = 1280;

export type DocSyncStatus =
  | 'unlinked'
  | 'synced'
  | 'pending'
  | 'appended-only'
  | 'syncing'
  | 'error';

export interface ImageSyncSummary {
  totalReferenced: number;
  syncedToCloud: number;
  missingFromCloud: number;
  availableLocally: number;
  missingLocally: number;
}

export function isScriptDocOutOfSync(script: ScriptBlueprint): boolean {
  if (!script.googleDocId) return false;
  if (script.googleDocSyncMode !== 'dedicated') return false;
  if (script.autoDocSync === false) return false;
  if (!script.googleDocSyncedAt) return true;
  const updatedMs = Date.parse(script.updatedAt || '');
  const syncedMs = Date.parse(script.googleDocSyncedAt || '');
  if (!Number.isFinite(updatedMs) || !Number.isFinite(syncedMs)) {
    return (script.updatedAt || '') > (script.googleDocSyncedAt || '');
  }
  // 1500ms tolerance prevents clock jitter or immediate post-sync writes from re-triggering
  return updatedMs - syncedMs > 1500;
}

export function getScriptDocSyncStatus(
  script: ScriptBlueprint,
  options?: { syncingIds?: ReadonlySet<string>; errorIds?: ReadonlySet<string> }
): DocSyncStatus {
  if (!script.googleDocId) return 'unlinked';
  if (options?.errorIds?.has(script.id)) return 'error';
  if (options?.syncingIds?.has(script.id)) return 'syncing';
  if (script.googleDocSyncMode === 'appended') return 'appended-only';
  if (script.googleDocSyncMode !== 'dedicated') {
    // Legacy scripts that have a doc ID created earlier default to pending only if syncedAt is absent
    return script.googleDocSyncedAt ? 'synced' : 'appended-only';
  }
  return isScriptDocOutOfSync(script) ? 'pending' : 'synced';
}

export function planAutoDocSyncQueue(
  scripts: ScriptBlueprint[],
  options: {
    globalEnabled: boolean;
    hasAccessToken: boolean;
    inFlightIds?: ReadonlySet<string>;
  }
): ScriptBlueprint[] {
  if (!options.globalEnabled || !options.hasAccessToken) return [];
  return scripts.filter((s) => {
    if (options.inFlightIds?.has(s.id)) return false;
    return isScriptDocOutOfSync(s);
  });
}

export function collectReferencedCarouselPhotoIds(decks: CarouselDeck[]): string[] {
  const seen = new Set<string>();
  for (const deck of decks) {
    for (const slide of deck.slides || []) {
      const photoId = slide.design?.photoId;
      if (typeof photoId === 'string' && photoId.trim().length > 0) {
        seen.add(photoId.trim());
      }
    }
  }
  return Array.from(seen);
}

export function isCloudPhotoPayloadWithinBudget(
  byteSize: number,
  dataUrl: string,
  maxBytes = MAX_CLOUD_CAROUSEL_PHOTO_BYTES
): boolean {
  if (!Number.isFinite(byteSize) || byteSize <= 0 || byteSize > maxBytes) {
    return false;
  }
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
    return false;
  }
  return dataUrl.length <= 360_000;
}

export function computeImageSyncSummary(
  decks: CarouselDeck[],
  cloudPhotoIds: ReadonlySet<string>,
  localPhotoIds: ReadonlySet<string>
): ImageSyncSummary {
  const referenced = collectReferencedCarouselPhotoIds(decks);
  let syncedToCloud = 0;
  let availableLocally = 0;

  for (const id of referenced) {
    if (cloudPhotoIds.has(id)) syncedToCloud += 1;
    if (localPhotoIds.has(id)) availableLocally += 1;
  }

  return {
    totalReferenced: referenced.length,
    syncedToCloud,
    missingFromCloud: Math.max(0, referenced.length - syncedToCloud),
    availableLocally,
    missingLocally: Math.max(0, referenced.length - availableLocally),
  };
}
