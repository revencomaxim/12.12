import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAuthAdminClient } from '../lib/supabaseAdmin.ts';
import {
  sanitizeCreatorProfilePayload,
  type CreatorProfile,
} from '../utils/onboardingUtils.ts';
import type {
  FullUserStudioSnapshot,
  StudioCollectionName,
  StudioMediaInput,
  StudioMediaRow,
} from './studioSyncRepo.ts';

export const STUDIO_SYNC_BUCKET = 'studio-sync';

const COLLECTION_NAMES: readonly StudioCollectionName[] = [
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

const COLLECTION_SET = new Set<string>(COLLECTION_NAMES);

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

const NOTE_REMINDER_KEYS = ['remindAt', 'reminderAt', 'dueAt', 'remind_at', 'reminder_at'] as const;

export interface SupabaseStorageBucketClientLike {
  download(path: string): Promise<{
    data: { text(): Promise<string> } | string | Buffer | null;
    error: { message?: string; statusCode?: string | number; status?: number } | null;
  }>;
  upload(
    path: string,
    fileBody: Buffer | string | Uint8Array,
    fileOptions?: { contentType?: string; upsert?: boolean }
  ): Promise<{
    data: unknown;
    error: { message?: string; statusCode?: string | number; status?: number } | null;
  }>;
  remove(paths: string[]): Promise<{
    data: unknown;
    error: { message?: string; statusCode?: string | number; status?: number } | null;
  }>;
}

export interface SupabaseStudioClientLike {
  storage: {
    getBucket?(id: string): Promise<{
      data: unknown;
      error: { message?: string; statusCode?: string | number; status?: number } | null;
    }>;
    createBucket(
      id: string,
      options?: { public?: boolean; fileSizeLimit?: number | string }
    ): Promise<{
      data: unknown;
      error: { message?: string; statusCode?: string | number; status?: number } | null;
    }>;
    from(bucketId: string): SupabaseStorageBucketClientLike;
  };
}

let testClientOverride: SupabaseStudioClientLike | null = null;
let bucketEnsuredClientRef: unknown = null;
let bucketEnsureInFlight: Promise<void> | null = null;

const storageLocks = new Map<string, Promise<unknown>>();

export function _setSupabaseStudioClientForTests(client: SupabaseStudioClientLike | null): void {
  testClientOverride = client;
  bucketEnsuredClientRef = null;
  bucketEnsureInFlight = null;
  storageLocks.clear();
}

function isPlaceholderCredential(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  return (
    /^(YOUR_API_KEY|REPLACE_ME|CHANGE_ME|PLACEHOLDER|NONE|NULL|UNDEFINED|VALUE)$/i.test(trimmed) ||
    /^\$\{\{?[^}]+\}?\}$/.test(trimmed) ||
    /^<[^>]+>$/.test(trimmed)
  );
}

export function isSupabaseStudioConfigured(
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>
): boolean {
  if (testClientOverride) return true;
  const url = (env.SUPABASE_URL || '').trim();
  const secretKey = (env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return Boolean(url && secretKey && !isPlaceholderCredential(url) && !isPlaceholderCredential(secretKey));
}

function getStorageClient(): SupabaseStudioClientLike {
  if (testClientOverride) return testClientOverride;
  const client = getSupabaseAuthAdminClient();
  if (!client) {
    throw new Error('Cloud sync database is not configured on this server.');
  }
  return client as unknown as SupabaseStudioClientLike;
}

export function sanitizeStudioUid(rawUid: string): string {
  const clean = String(rawUid || '').trim();
  if (
    !clean ||
    clean.length > 128 ||
    clean.includes('/') ||
    clean.includes('\\') ||
    clean.includes('..') ||
    /[\x00-\x1f\x7f]/.test(clean)
  ) {
    throw new Error('Invalid user identifier for studio cloud sync.');
  }
  return clean;
}

function sanitizeSegment(raw: unknown, fallbackPrefix: string): string {
  const str = typeof raw === 'string' ? raw.trim() : '';
  const cleaned = str.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 140);
  if (!cleaned || cleaned === '.' || cleaned === '..' || cleaned.includes('..')) {
    return `${fallbackPrefix}_${Date.now()}`;
  }
  return cleaned;
}

function extractClientUpdatedAtLocal(payload: Record<string, unknown>): string {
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

function normalizeNoteIsoTimestampLocal(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toISOString();
}

function normalizeNotePayloadLocal(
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
    ? NOTE_REMINDER_KEYS.map((k) => normalizeNoteIsoTimestampLocal(existing[k])).find(Boolean) ?? null
    : null;

  if (hasExplicitKey) {
    if (explicitVal === null || explicitVal === '') {
      next.remindAt = null;
    } else if (explicitVal !== undefined) {
      const normalized = normalizeNoteIsoTimestampLocal(explicitVal);
      next.remindAt = normalized ?? existingReminder ?? null;
    } else {
      next.remindAt = existingReminder ?? null;
    }
  } else {
    next.remindAt = existingReminder ?? null;
  }

  return next;
}

async function withStorageLock<T>(lockKey: string, task: () => Promise<T>): Promise<T> {
  const previous = storageLocks.get(lockKey) ?? Promise.resolve();
  let releaseCurrent!: () => void;
  const currentDone = new Promise<void>((resolve) => {
    releaseCurrent = resolve;
  });
  const chained = previous.catch(() => undefined).then(() => currentDone);
  storageLocks.set(lockKey, chained);

  await previous.catch(() => undefined);
  try {
    return await task();
  } finally {
    releaseCurrent();
    if (storageLocks.get(lockKey) === chained) {
      storageLocks.delete(lockKey);
    }
  }
}

function isStorageNotFoundError(
  err: { message?: string; statusCode?: string | number; status?: number } | null | undefined
): boolean {
  if (!err) return false;
  const status = String(err.statusCode ?? err.status ?? '');
  if (status === '404') return true;
  const msg = String(err.message || '').toLowerCase();
  return (
    msg.includes('not found') ||
    msg.includes('object not found') ||
    msg.includes('nosuchkey') ||
    msg.includes('does not exist')
  );
}

function isBucketAlreadyExistsError(
  err: { message?: string; statusCode?: string | number; status?: number } | null | undefined
): boolean {
  if (!err) return false;
  const status = String(err.statusCode ?? err.status ?? '');
  if (status === '409') return true;
  const msg = String(err.message || '').toLowerCase();
  return msg.includes('already exists') || msg.includes('duplicate');
}

async function ensureStudioSyncBucket(client: SupabaseStudioClientLike): Promise<void> {
  if (bucketEnsuredClientRef === client) return;
  if (bucketEnsureInFlight) {
    return bucketEnsureInFlight;
  }

  bucketEnsureInFlight = (async () => {
    try {
      if (typeof client.storage.getBucket === 'function') {
        const existing = await client.storage.getBucket(STUDIO_SYNC_BUCKET);
        if (!existing.error) {
          bucketEnsuredClientRef = client;
          return;
        }
      }
      const created = await client.storage.createBucket(STUDIO_SYNC_BUCKET, {
        public: false,
        fileSizeLimit: 12 * 1024 * 1024,
      });
      if (created.error && !isBucketAlreadyExistsError(created.error)) {
        throw new Error(
          created.error.message || 'Unable to provision studio-sync storage bucket.'
        );
      }
      bucketEnsuredClientRef = client;
    } finally {
      bucketEnsureInFlight = null;
    }
  })();

  return bucketEnsureInFlight;
}

async function readJsonObject<T>(
  client: SupabaseStudioClientLike,
  objectPath: string
): Promise<T | null> {
  await ensureStudioSyncBucket(client);
  const { data, error } = await client.storage.from(STUDIO_SYNC_BUCKET).download(objectPath);
  if (error) {
    if (isStorageNotFoundError(error)) return null;
    throw new Error(error.message || `Failed reading cloud sync object (${objectPath}).`);
  }
  if (!data) return null;
  let text = '';
  if (typeof data === 'string') {
    text = data;
  } else if (Buffer.isBuffer(data)) {
    text = data.toString('utf8');
  } else if (typeof (data as { text?: () => Promise<string> }).text === 'function') {
    text = await (data as { text: () => Promise<string> }).text();
  }
  if (!text.trim()) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

async function writeJsonObject(
  client: SupabaseStudioClientLike,
  objectPath: string,
  value: unknown
): Promise<void> {
  await ensureStudioSyncBucket(client);
  const serialized = JSON.stringify(value);
  const { error } = await client.storage
    .from(STUDIO_SYNC_BUCKET)
    .upload(objectPath, Buffer.from(serialized, 'utf8'), {
      contentType: 'application/json',
      upsert: true,
    });
  if (error) {
    throw new Error(error.message || `Failed writing cloud sync object (${objectPath}).`);
  }
}

async function removeObject(
  client: SupabaseStudioClientLike,
  objectPath: string
): Promise<void> {
  await ensureStudioSyncBucket(client);
  const { error } = await client.storage.from(STUDIO_SYNC_BUCKET).remove([objectPath]);
  if (error && !isStorageNotFoundError(error)) {
    throw new Error(error.message || `Failed deleting cloud sync object (${objectPath}).`);
  }
}

interface StoredCollectionEntry {
  recordId: string;
  payload: Record<string, unknown>;
  clientUpdatedAt: string;
  updatedAt: string;
}

type StoredCollectionMap = Record<string, StoredCollectionEntry>;

interface StoredSettingsEntry {
  payload: Record<string, unknown>;
  clientUpdatedAt: string;
  updatedAt: string;
}

export interface StoredUserRecord {
  uid: string;
  email: string;
  displayName: string;
  photoUrl: string;
  updatedAt: Date;
}

function userObjectPath(safeUid: string): string {
  return `users/${safeUid}/user.json`;
}

function profileObjectPath(safeUid: string): string {
  return `users/${safeUid}/profile.json`;
}

function settingsObjectPath(safeUid: string): string {
  return `users/${safeUid}/settings.json`;
}

function collectionObjectPath(safeUid: string, collection: string): string {
  const safeCollection = sanitizeSegment(collection, 'col');
  return `users/${safeUid}/collections/${safeCollection}.json`;
}

function mediaIndexObjectPath(safeUid: string): string {
  return `users/${safeUid}/media-index.json`;
}

function mediaItemObjectPath(safeUid: string, safeMediaId: string): string {
  return `users/${safeUid}/media/${safeMediaId}.json`;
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

export async function sbGetOrCreateUser(
  uid: string,
  email: string,
  displayName = '',
  photoUrl = ''
): Promise<StoredUserRecord> {
  const safeUid = sanitizeStudioUid(uid);
  const cleanEmail = (email || `${safeUid}@users.local`).trim().slice(0, 320);
  const cleanName = displayName.trim().slice(0, 160);
  const cleanPhoto = photoUrl.trim().slice(0, 1024);
  const client = getStorageClient();
  const path = userObjectPath(safeUid);

  return withStorageLock(`user:${safeUid}`, async () => {
    const existing = await readJsonObject<{
      uid?: string;
      email?: string;
      displayName?: string;
      photoUrl?: string;
      updatedAt?: string;
    }>(client, path);

    const now = new Date();
    const record = {
      uid: safeUid,
      email: cleanEmail || existing?.email || `${safeUid}@users.local`,
      displayName: cleanName || existing?.displayName || '',
      photoUrl: cleanPhoto || existing?.photoUrl || '',
      updatedAt: now.toISOString(),
    };
    await writeJsonObject(client, path, record);
    return {
      uid: record.uid,
      email: record.email,
      displayName: record.displayName,
      photoUrl: record.photoUrl,
      updatedAt: now,
    };
  });
}

export async function sbGetUserProfile(userUid: string): Promise<CreatorProfile | null> {
  const safeUid = sanitizeStudioUid(userUid);
  const client = getStorageClient();
  const raw = await readJsonObject<Record<string, unknown>>(client, profileObjectPath(safeUid));
  if (!raw || typeof raw !== 'object') return null;
  return sanitizeCreatorProfilePayload({
    ...raw,
    userUid: safeUid,
    calibratedByUid: safeUid,
  });
}

export async function sbUpsertUserProfile(
  userUid: string,
  rawPayload: unknown,
  userMeta?: { email?: string | null; displayName?: string | null }
): Promise<CreatorProfile> {
  const safeUid = sanitizeStudioUid(userUid);
  const client = getStorageClient();
  const nowIso = new Date().toISOString();

  const sanitized = sanitizeCreatorProfilePayload({
    ...(rawPayload && typeof rawPayload === 'object' ? (rawPayload as Record<string, unknown>) : {}),
    userUid: safeUid,
    calibratedByUid: safeUid,
    ...(userMeta?.email ? { calibratedByEmail: userMeta.email } : {}),
    ...(userMeta?.displayName ? { calibratedByName: userMeta.displayName } : {}),
  });

  const saved: CreatorProfile = {
    ...sanitized,
    userUid: safeUid,
    updatedAt: nowIso,
  };

  await withStorageLock(`profile:${safeUid}`, async () => {
    await writeJsonObject(client, profileObjectPath(safeUid), saved);
  });

  return saved;
}

export async function sbGetWorkspaceSettingsPayload(
  userUid: string
): Promise<{ payload: Record<string, unknown>; clientUpdatedAt: string } | null> {
  const safeUid = sanitizeStudioUid(userUid);
  const client = getStorageClient();
  const stored = await readJsonObject<StoredSettingsEntry>(client, settingsObjectPath(safeUid));
  if (!stored || !stored.payload || typeof stored.payload !== 'object') {
    return null;
  }
  return {
    payload: stored.payload,
    clientUpdatedAt: stored.clientUpdatedAt || stored.updatedAt || new Date().toISOString(),
  };
}

export async function sbUpsertWorkspaceSettings(
  userUid: string,
  payload: Record<string, unknown>
): Promise<{ clientUpdatedAt: string }> {
  const safeUid = sanitizeStudioUid(userUid);
  const client = getStorageClient();
  const clientUpdatedAt = extractClientUpdatedAtLocal(payload);
  const nowIso = new Date().toISOString();
  const normalized = { ...payload, updatedAt: clientUpdatedAt };

  await withStorageLock(`settings:${safeUid}`, async () => {
    const entry: StoredSettingsEntry = {
      payload: normalized,
      clientUpdatedAt,
      updatedAt: nowIso,
    };
    await writeJsonObject(client, settingsObjectPath(safeUid), entry);
  });

  return { clientUpdatedAt };
}

export async function sbGetStudioRecordPayload(
  userUid: string,
  collection: string,
  recordId: string
): Promise<Record<string, unknown> | null> {
  const safeUid = sanitizeStudioUid(userUid);
  const safeCol = sanitizeSegment(collection, 'col');
  const safeId = sanitizeSegment(recordId, safeCol);
  const client = getStorageClient();
  const map = await readJsonObject<StoredCollectionMap>(
    client,
    collectionObjectPath(safeUid, safeCol)
  );
  const entry = map?.[safeId];
  return entry?.payload && typeof entry.payload === 'object' ? entry.payload : null;
}

export async function sbListStudioRecordsByCollections(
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
  const safeUid = sanitizeStudioUid(userUid);
  const client = getStorageClient();
  const uniqueCols = Array.from(
    new Set(collections.map((c) => sanitizeSegment(c, 'col')).filter(Boolean))
  );

  const maps = await Promise.all(
    uniqueCols.map(async (col) => ({
      col,
      map: await readJsonObject<StoredCollectionMap>(client, collectionObjectPath(safeUid, col)),
    }))
  );

  const allRows: Array<{
    collection: string;
    recordId: string;
    payload: Record<string, unknown>;
    clientUpdatedAt: string;
  }> = [];

  for (const { col, map } of maps) {
    if (!map || typeof map !== 'object') continue;
    for (const [key, entry] of Object.entries(map)) {
      if (!entry || !entry.payload || typeof entry.payload !== 'object') continue;
      allRows.push({
        collection: col,
        recordId: entry.recordId || key,
        payload: entry.payload,
        clientUpdatedAt: entry.clientUpdatedAt || entry.updatedAt || '',
      });
    }
  }

  allRows.sort((a, b) => (b.clientUpdatedAt || '').localeCompare(a.clientUpdatedAt || ''));
  return limit > 0 ? allRows.slice(0, limit) : allRows;
}

export async function sbUpsertStudioRecord(
  userUid: string,
  collection: string,
  recordId: string,
  payload: Record<string, unknown>
): Promise<{ recordId: string; clientUpdatedAt: string }> {
  const safeUid = sanitizeStudioUid(userUid);
  const safeCol = sanitizeSegment(collection, 'col');
  const safeId = sanitizeSegment(recordId, safeCol);
  const client = getStorageClient();
  const path = collectionObjectPath(safeUid, safeCol);
  const clientUpdatedAt = extractClientUpdatedAtLocal(payload);
  const nowIso = new Date().toISOString();

  await withStorageLock(`col:${safeUid}:${safeCol}`, async () => {
    const map: StoredCollectionMap =
      (await readJsonObject<StoredCollectionMap>(client, path)) || {};

    let effectivePayload = payload;
    if (safeCol === 'notes') {
      const hasExplicitReminderKey = NOTE_REMINDER_KEYS.some((key) => key in payload);
      const existingPayload = !hasExplicitReminderKey ? map[safeId]?.payload || null : null;
      effectivePayload = normalizeNotePayloadLocal(payload, existingPayload);
    }

    const normalizedPayload = { ...effectivePayload, id: safeId };
    map[safeId] = {
      recordId: safeId,
      payload: normalizedPayload,
      clientUpdatedAt,
      updatedAt: nowIso,
    };
    await writeJsonObject(client, path, map);
  });

  return { recordId: safeId, clientUpdatedAt };
}

export async function sbDeleteStudioRecord(
  userUid: string,
  collection: string,
  recordId: string
): Promise<boolean> {
  const safeUid = sanitizeStudioUid(userUid);
  const safeCol = sanitizeSegment(collection, 'col');
  const safeId = sanitizeSegment(recordId, safeCol);
  const client = getStorageClient();
  const path = collectionObjectPath(safeUid, safeCol);

  return withStorageLock(`col:${safeUid}:${safeCol}`, async () => {
    const map = await readJsonObject<StoredCollectionMap>(client, path);
    if (!map || !(safeId in map)) {
      return false;
    }
    delete map[safeId];
    await writeJsonObject(client, path, map);
    return true;
  });
}

export async function sbUpsertStudioMedia(
  userUid: string,
  input: StudioMediaInput
): Promise<StudioMediaRow> {
  const safeUid = sanitizeStudioUid(userUid);
  const safeId = sanitizeSegment(input.photoId, 'media');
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
  const updatedAt = new Date().toISOString();

  const row: StudioMediaRow = {
    photoId: safeId,
    kind: safeKind,
    fileName: safeFileName,
    mimeType: safeMime,
    width,
    height,
    byteSize,
    dataUrl: safeDataUrl,
    updatedAt,
  };

  const client = getStorageClient();
  await withStorageLock(`media:${safeUid}`, async () => {
    await writeJsonObject(client, mediaItemObjectPath(safeUid, safeId), row);
    const indexPath = mediaIndexObjectPath(safeUid);
    const ids = (await readJsonObject<string[]>(client, indexPath)) || [];
    if (!ids.includes(safeId)) {
      await writeJsonObject(client, indexPath, [safeId, ...ids]);
    }
  });

  return row;
}

export async function sbDeleteStudioMedia(userUid: string, mediaId: string): Promise<void> {
  const safeUid = sanitizeStudioUid(userUid);
  const safeId = sanitizeSegment(mediaId, 'media');
  const client = getStorageClient();

  await withStorageLock(`media:${safeUid}`, async () => {
    await removeObject(client, mediaItemObjectPath(safeUid, safeId));
    const indexPath = mediaIndexObjectPath(safeUid);
    const ids = await readJsonObject<string[]>(client, indexPath);
    if (Array.isArray(ids) && ids.includes(safeId)) {
      await writeJsonObject(
        client,
        indexPath,
        ids.filter((id) => id !== safeId)
      );
    }
  });
}

export async function sbGetAllUserStudioData(userUid: string): Promise<FullUserStudioSnapshot> {
  const safeUid = sanitizeStudioUid(userUid);
  const client = getStorageClient();

  const [collectionMaps, storedSettings, userProfile, mediaIds] = await Promise.all([
    Promise.all(
      COLLECTION_NAMES.map(async (col) => ({
        col,
        map: await readJsonObject<StoredCollectionMap>(client, collectionObjectPath(safeUid, col)),
      }))
    ),
    sbGetWorkspaceSettingsPayload(safeUid),
    sbGetUserProfile(safeUid),
    readJsonObject<string[]>(client, mediaIndexObjectPath(safeUid)),
  ]);

  const collections = createEmptyCollectionsMap();
  let totalCollectionRecords = 0;

  for (const { col, map } of collectionMaps) {
    if (!COLLECTION_SET.has(col) || !map || typeof map !== 'object') continue;
    const entries = Object.values(map)
      .filter((entry) => entry && entry.payload && typeof entry.payload === 'object')
      .sort((a, b) => (b.clientUpdatedAt || '').localeCompare(a.clientUpdatedAt || ''));

    for (const entry of entries) {
      const normalized =
        col === 'notes' ? normalizeNotePayloadLocal(entry.payload) : entry.payload;
      collections[col].push({
        ...normalized,
        id: entry.recordId,
      });
      totalCollectionRecords += 1;
    }
  }

  const settings = storedSettings
    ? {
        ...storedSettings.payload,
        updatedAt: storedSettings.clientUpdatedAt,
      }
    : null;

  const uniqueMediaIds = Array.isArray(mediaIds)
    ? Array.from(new Set(mediaIds.map((id) => sanitizeSegment(id, 'media')).filter(Boolean)))
    : [];
  const mediaItems = (
    await Promise.all(
      uniqueMediaIds.map((id) =>
        readJsonObject<StudioMediaRow>(client, mediaItemObjectPath(safeUid, id))
      )
    )
  ).filter((m): m is StudioMediaRow => Boolean(m && typeof m.photoId === 'string'));

  mediaItems.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

  return {
    collections,
    settings,
    userProfile,
    carouselPhotos: mediaItems,
    totalRecords:
      totalCollectionRecords + mediaItems.length + (settings ? 1 : 0) + (userProfile ? 1 : 0),
  };
}

// Re-export type guard sanity check to keep type usage linked
export type { SupabaseClient };
