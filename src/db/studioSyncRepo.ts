import { and, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { studioMedia, studioRecords, workspaceSettings } from './schema.ts';
import { getUserProfile } from './userProfilesRepo.ts';
import type { CreatorProfile } from '../utils/onboardingUtils.ts';

export const ALLOWED_STUDIO_COLLECTIONS = [
  'scripts',
  'styles',
  'brainstorms',
  'chats',
  'tracks',
  'analyses',
  'notes',
  'calendarTasks',
  'carousels',
  'carouselBlueprints',
  'carouselStyleRefs',
  'sprints',
  'scriptLearnings',
  'productionBoards',
  'sceneLocations',
  'scenePlans',
  'brandProfiles',
  'aiBoards',
  'vaultItems',
  'instagramReels',
] as const;

export type StudioCollectionName = (typeof ALLOWED_STUDIO_COLLECTIONS)[number];

const ALLOWED_COLLECTION_SET = new Set<string>(ALLOWED_STUDIO_COLLECTIONS);

export function isAllowedStudioCollection(value: unknown): value is StudioCollectionName {
  return typeof value === 'string' && ALLOWED_COLLECTION_SET.has(value);
}

export function sanitizeRecordId(raw: unknown, prefix = 'rec'): string {
  const str = typeof raw === 'string' ? raw.trim() : '';
  const cleaned = str.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 140);
  return cleaned || `${prefix}_${Date.now()}`;
}

export function extractClientUpdatedAt(payload: Record<string, unknown>): string {
  const candidate =
    payload.updatedAt ??
    payload.analyzedAt ??
    payload.completedAt ??
    payload.createdAt;
  if (typeof candidate === 'string' && candidate.trim().length > 0) {
    return candidate.trim().slice(0, 64);
  }
  return new Date().toISOString();
}

export interface StudioMediaInput {
  photoId: string;
  kind?: string;
  fileName: string;
  mimeType: string;
  width: number;
  height: number;
  byteSize: number;
  dataUrl: string;
}

export interface StudioMediaRow {
  photoId: string;
  kind: string;
  fileName: string;
  mimeType: string;
  width: number;
  height: number;
  byteSize: number;
  dataUrl: string;
  updatedAt: string;
}

export interface FullUserStudioSnapshot {
  collections: Record<StudioCollectionName, Array<Record<string, unknown>>>;
  settings: Record<string, unknown> | null;
  userProfile: CreatorProfile | null;
  carouselPhotos: StudioMediaRow[];
  totalRecords: number;
}

function createEmptyCollectionsMap(): Record<StudioCollectionName, Array<Record<string, unknown>>> {
  return {
    scripts: [],
    styles: [],
    brainstorms: [],
    chats: [],
    tracks: [],
    analyses: [],
    notes: [],
    calendarTasks: [],
    carousels: [],
    carouselBlueprints: [],
    carouselStyleRefs: [],
    sprints: [],
    scriptLearnings: [],
    productionBoards: [],
    sceneLocations: [],
    scenePlans: [],
    brandProfiles: [],
    aiBoards: [],
    vaultItems: [],
    instagramReels: [],
  };
}

export async function getAllUserStudioData(userUid: string): Promise<FullUserStudioSnapshot> {
  try {
    const [records, settingsRows, mediaRows, userProfile] = await Promise.all([
      db
        .select()
        .from(studioRecords)
        .where(eq(studioRecords.userUid, userUid))
        .orderBy(desc(studioRecords.clientUpdatedAt)),
      db
        .select()
        .from(workspaceSettings)
        .where(eq(workspaceSettings.userUid, userUid))
        .limit(1),
      db
        .select()
        .from(studioMedia)
        .where(eq(studioMedia.userUid, userUid))
        .orderBy(desc(studioMedia.updatedAt)),
      getUserProfile(userUid),
    ]);

    const collections = createEmptyCollectionsMap();
    for (const row of records) {
      if (!isAllowedStudioCollection(row.collection)) continue;
      const item = {
        ...(row.payload && typeof row.payload === 'object' ? row.payload : {}),
        id: row.recordId,
      };
      collections[row.collection].push(item);
    }

    const settingsRow = settingsRows[0];
    const settings = settingsRow
      ? {
          ...(settingsRow.payload && typeof settingsRow.payload === 'object'
            ? settingsRow.payload
            : {}),
          updatedAt: settingsRow.clientUpdatedAt,
        }
      : null;

    const carouselPhotos: StudioMediaRow[] = mediaRows.map((m) => ({
      photoId: m.mediaId,
      kind: m.kind,
      fileName: m.fileName,
      mimeType: m.mimeType,
      width: m.width,
      height: m.height,
      byteSize: m.byteSize,
      dataUrl: m.dataUrl,
      updatedAt: m.updatedAt.toISOString(),
    }));

    return {
      collections,
      settings,
      userProfile,
      carouselPhotos,
      totalRecords: records.length + carouselPhotos.length + (settings ? 1 : 0) + (userProfile ? 1 : 0),
    };
  } catch (error) {
    console.error('Database query failed in getAllUserStudioData:', error);
    throw new Error('Could not load studio data from database. Please try again.', {
      cause: error,
    });
  }
}

export async function upsertStudioRecord(
  userUid: string,
  collection: StudioCollectionName,
  recordId: string,
  payload: Record<string, unknown>
): Promise<{ recordId: string; clientUpdatedAt: string }> {
  try {
    const safeId = sanitizeRecordId(recordId, collection);
    const clientUpdatedAt = extractClientUpdatedAt(payload);
    const normalizedPayload = { ...payload, id: safeId };

    await db
      .insert(studioRecords)
      .values({
        userUid,
        collection,
        recordId: safeId,
        payload: normalizedPayload,
        clientUpdatedAt,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [studioRecords.userUid, studioRecords.collection, studioRecords.recordId],
        set: {
          payload: normalizedPayload,
          clientUpdatedAt,
          updatedAt: new Date(),
        },
      });

    return { recordId: safeId, clientUpdatedAt };
  } catch (error) {
    console.error('Database upsert failed in upsertStudioRecord:', error);
    throw new Error('Could not save item to database. Please try again.', {
      cause: error,
    });
  }
}

export async function deleteStudioRecord(
  userUid: string,
  collection: StudioCollectionName,
  recordId: string
): Promise<void> {
  try {
    const safeId = sanitizeRecordId(recordId, collection);
    await db
      .delete(studioRecords)
      .where(
        and(
          eq(studioRecords.userUid, userUid),
          eq(studioRecords.collection, collection),
          eq(studioRecords.recordId, safeId)
        )
      );
  } catch (error) {
    console.error('Database delete failed in deleteStudioRecord:', error);
    throw new Error('Could not delete item from database. Please try again.', {
      cause: error,
    });
  }
}

export async function upsertWorkspaceSettings(
  userUid: string,
  payload: Record<string, unknown>
): Promise<{ clientUpdatedAt: string }> {
  try {
    const clientUpdatedAt = extractClientUpdatedAt(payload);
    const normalized = { ...payload, updatedAt: clientUpdatedAt };

    await db
      .insert(workspaceSettings)
      .values({
        userUid,
        payload: normalized,
        clientUpdatedAt,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: workspaceSettings.userUid,
        set: {
          payload: normalized,
          clientUpdatedAt,
          updatedAt: new Date(),
        },
      });

    return { clientUpdatedAt };
  } catch (error) {
    console.error('Database upsert failed in upsertWorkspaceSettings:', error);
    throw new Error('Could not save workspace settings. Please try again.', {
      cause: error,
    });
  }
}

const ALLOWED_MEDIA_MIMES = new Set([
  'image/webp',
  'image/jpeg',
  'image/png',
  'image/gif',
  'audio/wav',
  'audio/mpeg',
  'audio/mp4',
  'audio/webm',
]);

export async function upsertStudioMedia(
  userUid: string,
  input: StudioMediaInput
): Promise<StudioMediaRow> {
  try {
    const safeId = sanitizeRecordId(input.photoId, 'media');
    const safeMime = ALLOWED_MEDIA_MIMES.has(input.mimeType)
      ? input.mimeType
      : 'image/webp';
    const safeFileName = (input.fileName || 'asset.webp').trim().slice(0, 180) || 'asset.webp';
    const safeKind = (input.kind || 'carousel_photo').trim().slice(0, 48) || 'carousel_photo';
    const safeDataUrl = String(input.dataUrl || '');

    if (!safeDataUrl.startsWith('data:image/') && !safeDataUrl.startsWith('data:audio/')) {
      throw new Error('Media payload must be an image or audio data URL.');
    }
    if (safeDataUrl.length > 10_000_000) {
      throw new Error('Media asset exceeds 10 MB limit.');
    }

    const width = Math.max(1, Math.min(8192, Math.round(Number(input.width) || 1080)));
    const height = Math.max(1, Math.min(8192, Math.round(Number(input.height) || 1350)));
    const byteSize = Math.max(
      1,
      Math.min(10_000_000, Math.round(Number(input.byteSize) || safeDataUrl.length))
    );
    const now = new Date();

    await db
      .insert(studioMedia)
      .values({
        userUid,
        mediaId: safeId,
        kind: safeKind,
        fileName: safeFileName,
        mimeType: safeMime,
        width,
        height,
        byteSize,
        dataUrl: safeDataUrl,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [studioMedia.userUid, studioMedia.mediaId],
        set: {
          kind: safeKind,
          fileName: safeFileName,
          mimeType: safeMime,
          width,
          height,
          byteSize,
          dataUrl: safeDataUrl,
          updatedAt: now,
        },
      });

    return {
      photoId: safeId,
      kind: safeKind,
      fileName: safeFileName,
      mimeType: safeMime,
      width,
      height,
      byteSize,
      dataUrl: safeDataUrl,
      updatedAt: now.toISOString(),
    };
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Media payload') || error.message.includes('10 MB'))
    ) {
      throw error;
    }
    console.error('Database upsert failed in upsertStudioMedia:', error);
    throw new Error('Could not save media asset to database. Please try again.', {
      cause: error,
    });
  }
}

export async function deleteStudioMedia(userUid: string, mediaId: string): Promise<void> {
  try {
    const safeId = sanitizeRecordId(mediaId, 'media');
    await db
      .delete(studioMedia)
      .where(and(eq(studioMedia.userUid, userUid), eq(studioMedia.mediaId, safeId)));
  } catch (error) {
    console.error('Database delete failed in deleteStudioMedia:', error);
    throw new Error('Could not delete media asset from database. Please try again.', {
      cause: error,
    });
  }
}
