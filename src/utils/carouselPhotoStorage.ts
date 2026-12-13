import {
  PhotoDecodeSyncError,
  buildPhotoDecodeFailureError,
  bytesToBase64DataUrl,
  isDirectlySyncableRasterMime,
  resolveEffectiveImageMime,
} from './carouselPhotoUtils';

export { PhotoDecodeSyncError };

const DB_NAME = 'cutline_carousel_photos_v1';
const STORE_NAME = 'photos';
const DB_VERSION = 1;

const openPhotoDbConnections = new Set<IDBDatabase>();

function closeTrackedPhotoDb(db: IDBDatabase | null | undefined): void {
  if (!db) return;
  openPhotoDbConnections.delete(db);
  try {
    db.close();
  } catch {
    // ignore close errors
  }
}

export function closeAllOpenCarouselPhotoDbConnections(): void {
  for (const db of Array.from(openPhotoDbConnections)) {
    closeTrackedPhotoDb(db);
  }
  openPhotoDbConnections.clear();
}

function openPhotoDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB is not available in this browser.'));
      return;
    }
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      openPhotoDbConnections.add(db);
      db.onversionchange = () => {
        closeTrackedPhotoDb(db);
      };
      resolve(db);
    };
    request.onerror = () => reject(request.error || new Error('Failed to open photo storage.'));
  });
}

export async function saveCarouselPhotoBlob(photoId: string, blob: Blob): Promise<void> {
  const db = await openPhotoDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(blob, photoId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to store photo locally.'));
    });
  } finally {
    closeTrackedPhotoDb(db);
  }
}

export async function loadCarouselPhotoBlob(photoId: string): Promise<Blob | null> {
  let db: IDBDatabase | null = null;
  try {
    db = await openPhotoDb();
    const blob = await new Promise<Blob | null>((resolve, reject) => {
      const tx = db!.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(photoId);
      req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null);
      req.onerror = () => reject(req.error || new Error('Failed to read local photo.'));
    });
    return blob;
  } catch {
    return null;
  } finally {
    closeTrackedPhotoDb(db);
  }
}

export async function deleteCarouselPhotoBlob(photoId: string): Promise<void> {
  let db: IDBDatabase | null = null;
  try {
    db = await openPhotoDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(photoId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore cleanup failures
  } finally {
    closeTrackedPhotoDb(db);
  }
}

export async function purgeCarouselPhotoDb(): Promise<void> {
  closeAllOpenCarouselPhotoDbConnections();
  if (typeof window === 'undefined' || !window.indexedDB) return;

  // Step 1: Check whether the DB exists before opening so we never accidentally recreate it
  let shouldClearStore = true;
  if (typeof window.indexedDB.databases === 'function') {
    try {
      const dbs = await window.indexedDB.databases();
      shouldClearStore = dbs.some((info) => info.name === DB_NAME);
    } catch {
      shouldClearStore = true;
    }
  }

  // Step 2: Clear the 'photos' object store if accessible, then immediately close the handle
  if (shouldClearStore) {
    let db: IDBDatabase | null = null;
    try {
      db = await openPhotoDb();
      if (db.objectStoreNames.contains(STORE_NAME)) {
        await new Promise<void>((resolve) => {
          try {
            const tx = db!.transaction(STORE_NAME, 'readwrite');
            tx.objectStore(STORE_NAME).clear();
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
            tx.onabort = () => resolve();
          } catch {
            resolve();
          }
        });
      }
    } catch {
      // ignore if store cannot be opened
    } finally {
      closeTrackedPhotoDb(db);
      closeAllOpenCarouselPhotoDbConnections();
    }
  }

  // Step 3: Delete the database cleanly, resolving on onsuccess, onerror, or a 500ms timeout if blocked
  try {
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      const fallbackTimer = window.setTimeout(done, 800);
      let blockedTimer: number | null = null;
      const finish = () => {
        window.clearTimeout(fallbackTimer);
        if (blockedTimer !== null) window.clearTimeout(blockedTimer);
        done();
      };
      const req = window.indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = finish;
      req.onerror = finish;
      req.onblocked = () => {
        closeAllOpenCarouselPhotoDbConnections();
        if (blockedTimer === null) {
          blockedTimer = window.setTimeout(finish, 500);
        }
      };
    });
  } catch {
    // ignore IndexedDB delete errors in restricted environments
  }
}

export async function deleteCarouselPhotoDb(): Promise<void> {
  await purgeCarouselPhotoDb();
}

interface DecodedRasterSource {
  width: number;
  height: number;
  drawTo: (ctx: CanvasRenderingContext2D, width: number, height: number) => void;
  cleanup: () => void;
}

function loadImageElementFromSrc(src: string): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Image element decode failed'));
    el.src = src;
  });
}

/**
 * Multi-tier resilient image decoder:
 * 1. `createImageBitmap` on normalized Blob (avoids WebKit blob: URL & iframe partitioning bugs)
 * 2. `HTMLImageElement` via `URL.createObjectURL(normalizedBlob)`
 * 3. `HTMLImageElement` via base64 `data:` URL (bypasses strict blob: CSP / IndexedDB handle issues)
 */
async function decodeImageBlobResilient(
  bytes: Uint8Array,
  effectiveMime: string
): Promise<DecodedRasterSource | null> {
  const safeBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const normalizedBlob = new Blob([safeBuffer], { type: effectiveMime });

  // Tier 1: Native createImageBitmap
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(normalizedBlob);
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          width: bitmap.width,
          height: bitmap.height,
          drawTo: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
          cleanup: () => {
            try {
              bitmap.close();
            } catch {
              // ignore
            }
          },
        };
      }
      bitmap.close();
    } catch {
      // Fall through to HTMLImageElement decoders
    }
  }

  // Tier 2: HTMLImageElement via blob: URL
  let objectUrl: string | null = null;
  try {
    objectUrl = URL.createObjectURL(normalizedBlob);
    const img = await loadImageElementFromSrc(objectUrl);
    const w = Math.max(1, img.naturalWidth || img.width || 1080);
    const h = Math.max(1, img.naturalHeight || img.height || 1350);
    const capturedUrl = objectUrl;
    objectUrl = null;
    return {
      width: w,
      height: h,
      drawTo: (ctx, width, height) => ctx.drawImage(img, 0, 0, width, height),
      cleanup: () => URL.revokeObjectURL(capturedUrl),
    };
  } catch {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }
  }

  // Tier 3: HTMLImageElement via data: URL
  try {
    const dataUrl = bytesToBase64DataUrl(bytes, effectiveMime);
    const img = await loadImageElementFromSrc(dataUrl);
    const w = Math.max(1, img.naturalWidth || img.width || 1080);
    const h = Math.max(1, img.naturalHeight || img.height || 1350);
    return {
      width: w,
      height: h,
      drawTo: (ctx, width, height) => ctx.drawImage(img, 0, 0, width, height),
      cleanup: () => {},
    };
  } catch {
    return null;
  }
}

/**
 * Compresses a photo Blob/File to a lightweight base64 JPEG payload (<= maxEdge px)
 * for fast Gemini 4 Hydrogen multimodal analysis while keeping the full-res original
 * untouched in IndexedDB for 1080x1350 / 1080x1440 PNG export.
 */
export async function compressPhotoForAi(
  source: Blob,
  maxEdge = 768,
  quality = 0.78
): Promise<{ mimeType: string; data: string }> {
  const bytes = new Uint8Array(await source.arrayBuffer());
  const effectiveMime = resolveEffectiveImageMime(source.type, bytes);
  const decoded = await decodeImageBlobResilient(bytes, effectiveMime);
  if (!decoded) {
    throw buildPhotoDecodeFailureError(bytes.length, effectiveMime);
  }
  try {
    const scale = Math.min(1, maxEdge / Math.max(decoded.width || 1, decoded.height || 1));
    const width = Math.max(1, Math.round((decoded.width || maxEdge) * scale));
    const height = Math.max(1, Math.round((decoded.height || maxEdge) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable.');
    }
    decoded.drawTo(ctx, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const commaIdx = dataUrl.indexOf(',');
    return {
      mimeType: 'image/jpeg',
      data: commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl,
    };
  } finally {
    decoded.cleanup();
  }
}

export async function hasCarouselPhotoBlob(photoId: string): Promise<boolean> {
  const blob = await loadCarouselPhotoBlob(photoId);
  return Boolean(blob);
}

export async function listLocalCarouselPhotoIds(): Promise<string[]> {
  let db: IDBDatabase | null = null;
  try {
    db = await openPhotoDb();
    const keys = await new Promise<string[]>((resolve, reject) => {
      const tx = db!.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAllKeys();
      req.onsuccess = () =>
        resolve(Array.isArray(req.result) ? req.result.map((k) => String(k)) : []);
      req.onerror = () => reject(req.error || new Error('Failed to list local photo keys.'));
    });
    return keys;
  } catch {
    return [];
  } finally {
    closeTrackedPhotoDb(db);
  }
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Invalid image data URL.');
  }
  const header = dataUrl.slice(0, commaIdx);
  const mimeMatch = header.match(/data:([^;]+);base64/i);
  const mime = mimeMatch?.[1] || 'image/webp';
  const binary = atob(dataUrl.slice(commaIdx + 1));
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  const base64Len = commaIdx >= 0 ? dataUrl.length - commaIdx - 1 : dataUrl.length;
  return Math.ceil((base64Len * 3) / 4);
}

/**
 * Compresses any uploaded Blob/File into a cross-device Firestore-safe WebP/JPEG data URL
 * (<= maxBytes, default 320 KB; max 1280px edge) while leaving the full-res original untouched in IndexedDB.
 */
export async function compressBlobForCloudSync(
  source: Blob,
  maxBytes = 320_000,
  fileName?: string
): Promise<{
  mimeType: 'image/webp' | 'image/jpeg' | 'image/png';
  width: number;
  height: number;
  byteSize: number;
  dataUrl: string;
}> {
  const bytes = new Uint8Array(await source.arrayBuffer());
  if (bytes.byteLength === 0) {
    throw buildPhotoDecodeFailureError(0, source.type || 'image/jpeg');
  }

  const effectiveMime = resolveEffectiveImageMime(source.type, bytes, fileName);
  const decoded = await decodeImageBlobResilient(bytes, effectiveMime);

  if (!decoded) {
    // If the file is already a compact browser-native raster image (JPEG/PNG/WebP),
    // upload its data URL directly instead of failing cloud sync when DOM decode is unavailable.
    if (isDirectlySyncableRasterMime(effectiveMime) && bytes.byteLength <= maxBytes) {
      const normalizedMime =
        effectiveMime === 'image/jpg' ? 'image/jpeg' : effectiveMime;
      const dataUrl = bytesToBase64DataUrl(bytes, normalizedMime);
      if (dataUrl.length <= 355_000) {
        return {
          mimeType: normalizedMime as 'image/webp' | 'image/jpeg' | 'image/png',
          width: 1080,
          height: 1350,
          byteSize: bytes.byteLength,
          dataUrl,
        };
      }
    }
    throw buildPhotoDecodeFailureError(bytes.byteLength, effectiveMime);
  }

  try {
    const natW = Math.max(1, decoded.width || 1080);
    const natH = Math.max(1, decoded.height || 1350);

    const edgeSteps = [1280, 1080, 900, 760, 600];
    const qualitySteps = [0.8, 0.68, 0.56, 0.44];

    for (const edge of edgeSteps) {
      const scale = Math.min(1, edge / Math.max(natW, natH));
      const width = Math.max(1, Math.round(natW * scale));
      const height = Math.max(1, Math.round(natH * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Canvas 2D context unavailable.');
      }
      decoded.drawTo(ctx, width, height);

      for (const q of qualitySteps) {
        const webpUrl = canvas.toDataURL('image/webp', q);
        const mimeType: 'image/webp' | 'image/jpeg' = webpUrl.startsWith('data:image/webp')
          ? 'image/webp'
          : 'image/jpeg';
        const dataUrl =
          mimeType === 'image/webp' ? webpUrl : canvas.toDataURL('image/jpeg', q);
        const byteSize = estimateDataUrlBytes(dataUrl);
        if (byteSize <= maxBytes && dataUrl.length <= 355_000) {
          return {
            mimeType,
            width,
            height,
            byteSize,
            dataUrl,
          };
        }
      }
    }

    // Ultra-compact fallback at 512px -> 320px
    for (const [edge, q] of [
      [512, 0.4],
      [420, 0.34],
      [320, 0.28],
    ] as const) {
      const fallbackScale = Math.min(1, edge / Math.max(natW, natH));
      const fbW = Math.max(1, Math.round(natW * fallbackScale));
      const fbH = Math.max(1, Math.round(natH * fallbackScale));
      const fbCanvas = document.createElement('canvas');
      fbCanvas.width = fbW;
      fbCanvas.height = fbH;
      const fbCtx = fbCanvas.getContext('2d');
      if (!fbCtx) {
        throw new Error('Canvas 2D context unavailable.');
      }
      decoded.drawTo(fbCtx, fbW, fbH);
      const fbDataUrl = fbCanvas.toDataURL('image/jpeg', q);
      if (fbDataUrl.length <= 355_000 || edge === 320) {
        return {
          mimeType: 'image/jpeg',
          width: fbW,
          height: fbH,
          byteSize: Math.min(355_000, estimateDataUrlBytes(fbDataUrl)),
          dataUrl: fbDataUrl,
        };
      }
    }
    throw new Error('Could not compress photo under Firestore size limit.');
  } finally {
    decoded.cleanup();
  }
}
