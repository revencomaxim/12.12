import { and, desc, eq, inArray } from 'drizzle-orm';
import { db, isCloudSqlConfigured, withTransientDbRetry } from './index.ts';
import { studioMedia, studioRecords, workspaceSettings } from './schema.ts';
import { getUserProfile } from './userProfilesRepo.ts';
import type { CreatorProfile } from '../utils/onboardingUtils.ts';
import {
  isSupabaseStudioConfigured,
  sbDeleteStudioMedia,
  sbDeleteStudioRecord,
  sbGetAllUserStudioData,
  sbGetStudioRecordPayload,
  sbGetWorkspaceSettingsPayload,
  sbListStudioRecordsByCollections,
  sbUpsertStudioMedia,
  sbUpsertStudioRecord,
  sbUpsertWorkspaceSettings,
} from './supabaseStudioStore.ts';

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
  'visualStudioProjects',
  'visualProjects',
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
    visualStudioProjects: [],
    visualProjects: [],
  };
}

export async function getAllUserStudioData(userUid: string): Promise<FullUserStudioSnapshot> {
  try {
    if (!isCloudSqlConfigured() && isSupabaseStudioConfigured()) {
      return await sbGetAllUserStudioData(userUid);
    }
    const [records, settingsRows, mediaRows, userProfile] = await Promise.all([
      withTransientDbRetry(
        () =>
          db
            .select()
            .from(studioRecords)
            .where(eq(studioRecords.userUid, userUid))
            .orderBy(desc(studioRecords.clientUpdatedAt)),
        'getAllUserStudioData:records'
      ),
      withTransientDbRetry(
        () =>
          db
            .select()
            .from(workspaceSettings)
            .where(eq(workspaceSettings.userUid, userUid))
            .limit(1),
        'getAllUserStudioData:settings'
      ),
      withTransientDbRetry(
        () =>
          db
            .select()
            .from(studioMedia)
            .where(eq(studioMedia.userUid, userUid))
            .orderBy(desc(studioMedia.updatedAt)),
        'getAllUserStudioData:media'
      ),
      getUserProfile(userUid),
    ]);

    const collections = createEmptyCollectionsMap();
    for (const row of records) {
      if (!isAllowedStudioCollection(row.collection)) continue;
      const rawPayload =
        row.payload && typeof row.payload === 'object'
          ? (row.payload as Record<string, unknown>)
          : {};
      const normalized =
        row.collection === 'notes' ? normalizeNoteRecordPayload(rawPayload) : rawPayload;
      const item = {
        ...normalized,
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

const NOTE_REMINDER_KEYS = ['remindAt', 'reminderAt', 'dueAt', 'remind_at', 'reminder_at'] as const;

function normalizeNoteIsoTimestamp(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toISOString();
}

export function normalizeNoteRecordPayload(
  incoming: Record<string, unknown>,
  existing?: Record<string, unknown> | null
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...incoming };

  let hasExplicitKey = false;
  let explicitVal: unknown = undefined;
  for (const key of NOTE_REMINDER_KEYS) {
    if (key in incoming) {
      hasExplicitKey = true;
      if (explicitVal === undefined && incoming[key] !== undefined) {
        explicitVal = incoming[key];
      }
    }
  }

  for (const alias of ['reminderAt', 'dueAt', 'remind_at', 'reminder_at'] as const) {
    delete next[alias];
  }

  const existingReminder = existing
    ? NOTE_REMINDER_KEYS.map((k) => normalizeNoteIsoTimestamp(existing[k])).find(Boolean) ?? null
    : null;

  if (hasExplicitKey) {
    if (explicitVal === null || explicitVal === '') {
      next.remindAt = null;
    } else if (explicitVal !== undefined) {
      const normalized = normalizeNoteIsoTimestamp(explicitVal);
      next.remindAt = normalized ?? existingReminder ?? null;
    } else {
      next.remindAt = existingReminder ?? null;
    }
  } else {
    next.remindAt = existingReminder ?? null;
  }

  return next;
}

export async function getWorkspaceSettingsPayload(
  userUid: string
): Promise<{ payload: Record<string, unknown>; clientUpdatedAt: string } | null> {
  if (!userUid) return null;
  if (!isCloudSqlConfigured() && isSupabaseStudioConfigured()) {
    return sbGetWorkspaceSettingsPayload(userUid);
  }
  if (!isCloudSqlConfigured()) return null;
  const rows = await withTransientDbRetry(
    () =>
      db
        .select({
          payload: workspaceSettings.payload,
          clientUpdatedAt: workspaceSettings.clientUpdatedAt,
        })
        .from(workspaceSettings)
        .where(eq(workspaceSettings.userUid, userUid))
        .limit(1),
    'getWorkspaceSettingsPayload'
  );
  const row = rows[0];
  if (!row || !row.payload || typeof row.payload !== 'object') return null;
  return {
    payload: row.payload as Record<string, unknown>,
    clientUpdatedAt: row.clientUpdatedAt,
  };
}

export async function getStudioRecordPayload(
  userUid: string,
  collection: string,
  recordId: string
): Promise<Record<string, unknown> | null> {
  if (!userUid || !collection || !recordId) return null;
  const safeId = sanitizeRecordId(recordId, collection);
  if (!isCloudSqlConfigured() && isSupabaseStudioConfigured()) {
    return sbGetStudioRecordPayload(userUid, collection, safeId);
  }
  if (!isCloudSqlConfigured()) return null;
  const rows = await withTransientDbRetry(
    () =>
      db
        .select({ payload: studioRecords.payload })
        .from(studioRecords)
        .where(
          and(
            eq(studioRecords.userUid, userUid),
            eq(studioRecords.collection, collection),
            eq(studioRecords.recordId, safeId)
          )
        )
        .limit(1),
    'getStudioRecordPayload'
  );
  const payload = rows[0]?.payload;
  return payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
}

export async function listStudioRecordsByCollections(
  userUid: string,
  collections: string[],
  limit = 120
): Promise<
  Array<{
    collection: string;
    recordId: string;
    payload: Record<string, unknown>;
    clientUpdatedAt: string;
  }>
> {
  if (!userUid || collections.length === 0) return [];
  if (!isCloudSqlConfigured() && isSupabaseStudioConfigured()) {
    return sbListStudioRecordsByCollections(userUid, collections, limit);
  }
  if (!isCloudSqlConfigured()) return [];
  const rows = await withTransientDbRetry(
    () =>
      db
        .select({
          collection: studioRecords.collection,
          recordId: studioRecords.recordId,
          payload: studioRecords.payload,
          clientUpdatedAt: studioRecords.clientUpdatedAt,
        })
        .from(studioRecords)
        .where(
          and(
            eq(studioRecords.userUid, userUid),
            inArray(studioRecords.collection, collections)
          )
        )
        .orderBy(desc(studioRecords.clientUpdatedAt))
        .limit(limit),
    'listStudioRecordsByCollections'
  );
  return rows
    .filter((r) => r.payload && typeof r.payload === 'object')
    .map((r) => ({
      collection: r.collection,
      recordId: r.recordId,
      payload: r.payload as Record<string, unknown>,
      clientUpdatedAt: r.clientUpdatedAt,
    }));
}

export async function getStudioRecord(
  userUid: string,
  collection: StudioCollectionName | string,
  recordId: string
): Promise<Record<string, unknown> | null> {
  try {
    if (!isCloudSqlConfigured() && isSupabaseStudioConfigured()) {
      return await sbGetStudioRecordPayload(userUid, collection, recordId);
    }
    const safeId = sanitizeRecordId(recordId, collection);
    const rows = await withTransientDbRetry(
      () =>
        db
          .select({ payload: studioRecords.payload })
          .from(studioRecords)
          .where(
            and(
              eq(studioRecords.userUid, userUid),
              eq(studioRecords.collection, collection),
              eq(studioRecords.recordId, safeId)
            )
          )
          .limit(1),
      'getStudioRecord'
    );
    const payload = rows[0]?.payload;
    return payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  } catch (error) {
    console.error('Database query failed in getStudioRecord:', error);
    throw new Error('Could not load studio item from database.', { cause: error });
  }
}

export async function upsertStudioRecord(
  userUid: string,
  collection: StudioCollectionName | string,
  recordId: string,
  payload: Record<string, unknown>
): Promise<{ recordId: string; clientUpdatedAt: string }> {
  try {
    if (!isCloudSqlConfigured() && isSupabaseStudioConfigured()) {
      return await sbUpsertStudioRecord(userUid, collection, recordId, payload);
    }
    const safeId = sanitizeRecordId(recordId, collection);
    const clientUpdatedAt = extractClientUpdatedAt(payload);
    let effectivePayload = payload;

    if (collection === 'notes') {
      const hasExplicitReminderKey = NOTE_REMINDER_KEYS.some((key) => key in payload);
      let existingPayload: Record<string, unknown> | null = null;
      if (!hasExplicitReminderKey) {
        const existingRows = await withTransientDbRetry(
          () =>
            db
              .select({ payload: studioRecords.payload })
              .from(studioRecords)
              .where(
                and(
                  eq(studioRecords.userUid, userUid),
                  eq(studioRecords.collection, collection),
                  eq(studioRecords.recordId, safeId)
                )
              )
              .limit(1),
          'upsertStudioRecord:readNote'
        );
        if (existingRows[0]?.payload && typeof existingRows[0].payload === 'object') {
          existingPayload = existingRows[0].payload as Record<string, unknown>;
        }
      }
      effectivePayload = normalizeNoteRecordPayload(payload, existingPayload);
    }

    const normalizedPayload = { ...effectivePayload, id: safeId };

    await withTransientDbRetry(
      () =>
        db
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
          }),
      'upsertStudioRecord:write'
    );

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
  collection: StudioCollectionName | string,
  recordId: string
): Promise<boolean> {
  try {
    if (!isCloudSqlConfigured() && isSupabaseStudioConfigured()) {
      return await sbDeleteStudioRecord(userUid, collection, recordId);
    }
    const safeId = sanitizeRecordId(recordId, collection);
    const deleted = await withTransientDbRetry(
      () =>
        db
          .delete(studioRecords)
          .where(
            and(
              eq(studioRecords.userUid, userUid),
              eq(studioRecords.collection, collection),
              eq(studioRecords.recordId, safeId)
            )
          )
          .returning({ recordId: studioRecords.recordId }),
      'deleteStudioRecord'
    );
    return deleted.length > 0;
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
    if (!isCloudSqlConfigured() && isSupabaseStudioConfigured()) {
      return await sbUpsertWorkspaceSettings(userUid, payload);
    }
    const clientUpdatedAt = extractClientUpdatedAt(payload);
    const normalized = { ...payload, updatedAt: clientUpdatedAt };

    await withTransientDbRetry(
      () =>
        db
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
          }),
      'upsertWorkspaceSettings'
    );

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
    if (!isCloudSqlConfigured() && isSupabaseStudioConfigured()) {
      return await sbUpsertStudioMedia(userUid, input);
    }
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

    await withTransientDbRetry(
      () =>
        db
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
          }),
      'upsertStudioMedia'
    );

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
    if (!isCloudSqlConfigured() && isSupabaseStudioConfigured()) {
      await sbDeleteStudioMedia(userUid, mediaId);
      return;
    }
    const safeId = sanitizeRecordId(mediaId, 'media');
    await withTransientDbRetry(
      () =>
        db
          .delete(studioMedia)
          .where(and(eq(studioMedia.userUid, userUid), eq(studioMedia.mediaId, safeId))),
      'deleteStudioMedia'
    );
  } catch (error) {
    console.error('Database delete failed in deleteStudioMedia:', error);
    throw new Error('Could not delete media asset from database. Please try again.', {
      cause: error,
    });
  }
}
