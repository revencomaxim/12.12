import type { AiBoard } from '../types/aiBoard.ts';
import type { VideoAnalysisResult, VisualBlueprintScene } from '../types/script.ts';

export const BLUEPRINT_THUMB_DB_NAME = 'youtumax_blueprint_thumbnails_v1';
export const BLUEPRINT_THUMB_STORE_NAME = 'thumbnails';
export const MAX_STORED_BLUEPRINTS = 25;
export const MAX_STORED_THUMBNAIL_BYTES = 50 * 1024 * 1024; // 50 MB

export interface BlueprintThumbnailRecord {
  id: string;
  blueprintId: string;
  dataUrl: string;
  byteSize: number;
  updatedAt: number;
}

export interface BlueprintThumbnailEntry {
  id: string;
  blueprintId: string;
  dataUrl: string;
}

export function buildSceneThumbnailId(
  blueprintId: string,
  sceneNumber: number,
  kind: 'thumb' | 'custom'
): string {
  const safeBp = String(blueprintId || 'bp').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'bp';
  const safeNum = Math.max(1, Math.round(Number(sceneNumber) || 1));
  return `bpthumb:${safeBp}:s${safeNum}:${kind}`;
}

export function isInlineImageDataUrl(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith('data:image/');
}

/**
 * Extracts all inline base64 scene thumbnails from a VideoAnalysisResult
 * and returns both the extracted entries (for IndexedDB storage) and a
 * lightweight clone safe for localStorage and cloud sync persistence.
 */
export function stripVideoAnalysisThumbnailsForStorage(
  analysis: VideoAnalysisResult
): {
  stripped: VideoAnalysisResult;
  extracted: BlueprintThumbnailEntry[];
} {
  if (!analysis || !Array.isArray(analysis.scenes) || analysis.scenes.length === 0) {
    return { stripped: analysis, extracted: [] };
  }

  const blueprintId = analysis.id || 'analysis';
  const extracted: BlueprintThumbnailEntry[] = [];
  let changed = false;

  const strippedScenes: VisualBlueprintScene[] = analysis.scenes.map((scene, idx) => {
    const sceneNum = scene.sceneNumber || idx + 1;
    let nextScene = scene;

    if (isInlineImageDataUrl(scene.thumbnailDataUrl)) {
      const thumbId = scene.thumbnailId || buildSceneThumbnailId(blueprintId, sceneNum, 'thumb');
      extracted.push({ id: thumbId, blueprintId, dataUrl: scene.thumbnailDataUrl });
      const { thumbnailDataUrl: _drop, ...rest } = nextScene;
      nextScene = { ...rest, thumbnailId: thumbId };
      changed = true;
    }

    if (isInlineImageDataUrl(scene.customImageDataUrl)) {
      const customId =
        scene.customImageId || buildSceneThumbnailId(blueprintId, sceneNum, 'custom');
      extracted.push({ id: customId, blueprintId, dataUrl: scene.customImageDataUrl });
      const { customImageDataUrl: _dropCustom, ...rest } = nextScene;
      nextScene = { ...rest, customImageId: customId };
      changed = true;
    }

    return nextScene;
  });

  if (!changed) {
    return { stripped: analysis, extracted };
  }

  return {
    stripped: {
      ...analysis,
      scenes: strippedScenes,
    },
    extracted,
  };
}

/**
 * Strips inline base64 scene thumbnails from any VisualBlueprint cards inside an AiBoard,
 * returning extracted entries for IndexedDB and a lightweight board safe for localStorage/cloud sync.
 */
export function stripAiBoardBlueprintThumbnailsForStorage(board: AiBoard): {
  stripped: AiBoard;
  extracted: BlueprintThumbnailEntry[];
} {
  if (!board || !Array.isArray(board.nodes) || board.nodes.length === 0) {
    return { stripped: board, extracted: [] };
  }

  const extracted: BlueprintThumbnailEntry[] = [];
  let changed = false;

  const strippedNodes = board.nodes.map((node) => {
    const bp = node.visualBlueprintData;
    if (!bp || !Array.isArray(bp.scenes) || bp.scenes.length === 0) {
      return node;
    }
    const blueprintId = bp.sourceAnalysisId || `${board.id}:${node.id}`;
    let nodeChanged = false;
    const nextScenes = bp.scenes.map((scene, idx) => {
      const sceneNum = scene.sceneNumber || idx + 1;
      let nextScene = scene;
      if (isInlineImageDataUrl(scene.thumbnailDataUrl)) {
        const thumbId =
          scene.thumbnailId || buildSceneThumbnailId(blueprintId, sceneNum, 'thumb');
        extracted.push({ id: thumbId, blueprintId, dataUrl: scene.thumbnailDataUrl });
        const { thumbnailDataUrl: _drop, ...rest } = nextScene;
        nextScene = { ...rest, thumbnailId: thumbId };
        nodeChanged = true;
      }
      if (isInlineImageDataUrl(scene.customImageDataUrl)) {
        const customId =
          scene.customImageId || buildSceneThumbnailId(blueprintId, sceneNum, 'custom');
        extracted.push({ id: customId, blueprintId, dataUrl: scene.customImageDataUrl });
        const { customImageDataUrl: _dropCustom, ...rest } = nextScene;
        nextScene = { ...rest, customImageId: customId };
        nodeChanged = true;
      }
      return nextScene;
    });

    if (!nodeChanged) return node;
    changed = true;
    return {
      ...node,
      visualBlueprintData: {
        ...bp,
        scenes: nextScenes,
      },
    };
  });

  if (!changed) {
    return { stripped: board, extracted };
  }

  return {
    stripped: {
      ...board,
      nodes: strippedNodes,
    },
    extracted,
  };
}

/**
 * Pure helper to re-attach loaded thumbnail data URLs to a VideoAnalysisResult.
 */
export function applyThumbnailsToVideoAnalysis(
  analysis: VideoAnalysisResult,
  thumbMap: Map<string, string>
): VideoAnalysisResult {
  if (!analysis || !Array.isArray(analysis.scenes) || thumbMap.size === 0) {
    return analysis;
  }
  const blueprintId = analysis.id || 'analysis';
  let changed = false;

  const nextScenes = analysis.scenes.map((scene, idx) => {
    const sceneNum = scene.sceneNumber || idx + 1;
    const thumbKey = scene.thumbnailId || buildSceneThumbnailId(blueprintId, sceneNum, 'thumb');
    const customKey =
      scene.customImageId || buildSceneThumbnailId(blueprintId, sceneNum, 'custom');

    const hydratedThumb = !scene.thumbnailDataUrl ? thumbMap.get(thumbKey) : undefined;
    const hydratedCustom = !scene.customImageDataUrl ? thumbMap.get(customKey) : undefined;

    if (!hydratedThumb && !hydratedCustom) {
      return scene;
    }
    changed = true;
    return {
      ...scene,
      ...(hydratedThumb ? { thumbnailDataUrl: hydratedThumb, thumbnailId: thumbKey } : {}),
      ...(hydratedCustom ? { customImageDataUrl: hydratedCustom, customImageId: customKey } : {}),
    };
  });

  return changed ? { ...analysis, scenes: nextScenes } : analysis;
}

/**
 * Pure helper to re-attach loaded thumbnail data URLs to an AiBoard's VisualBlueprint cards.
 */
export function applyThumbnailsToAiBoard(
  board: AiBoard,
  thumbMap: Map<string, string>
): AiBoard {
  if (!board || !Array.isArray(board.nodes) || thumbMap.size === 0) {
    return board;
  }
  let changed = false;

  const nextNodes = board.nodes.map((node) => {
    const bp = node.visualBlueprintData;
    if (!bp || !Array.isArray(bp.scenes) || bp.scenes.length === 0) {
      return node;
    }
    const blueprintId = bp.sourceAnalysisId || `${board.id}:${node.id}`;
    let nodeChanged = false;
    const nextScenes = bp.scenes.map((scene, idx) => {
      const sceneNum = scene.sceneNumber || idx + 1;
      const thumbKey = scene.thumbnailId || buildSceneThumbnailId(blueprintId, sceneNum, 'thumb');
      const customKey =
        scene.customImageId || buildSceneThumbnailId(blueprintId, sceneNum, 'custom');
      const hydratedThumb = !scene.thumbnailDataUrl ? thumbMap.get(thumbKey) : undefined;
      const hydratedCustom = !scene.customImageDataUrl ? thumbMap.get(customKey) : undefined;
      if (!hydratedThumb && !hydratedCustom) return scene;
      nodeChanged = true;
      return {
        ...scene,
        ...(hydratedThumb ? { thumbnailDataUrl: hydratedThumb, thumbnailId: thumbKey } : {}),
        ...(hydratedCustom
          ? { customImageDataUrl: hydratedCustom, customImageId: customKey }
          : {}),
      };
    });
    if (!nodeChanged) return node;
    changed = true;
    return {
      ...node,
      visualBlueprintData: {
        ...bp,
        scenes: nextScenes,
      },
    };
  });

  return changed ? { ...board, nodes: nextNodes } : board;
}

/**
 * Pure LRU eviction planner: given all records currently in IndexedDB, returns the IDs
 * to delete so stored blueprints <= maxBlueprints and total bytes <= maxBytes.
 */
export function selectThumbnailIdsForLruEviction(
  records: ReadonlyArray<Pick<BlueprintThumbnailRecord, 'id' | 'blueprintId' | 'byteSize' | 'updatedAt'>>,
  maxBlueprints = MAX_STORED_BLUEPRINTS,
  maxBytes = MAX_STORED_THUMBNAIL_BYTES
): string[] {
  if (records.length === 0) return [];

  const byBlueprint = new Map<
    string,
    { blueprintId: string; lastTouched: number; totalBytes: number; ids: string[] }
  >();

  let grandTotalBytes = 0;
  for (const rec of records) {
    const bytes = Math.max(0, Number(rec.byteSize) || 0);
    grandTotalBytes += bytes;
    const existing = byBlueprint.get(rec.blueprintId);
    if (existing) {
      existing.lastTouched = Math.max(existing.lastTouched, rec.updatedAt || 0);
      existing.totalBytes += bytes;
      existing.ids.push(rec.id);
    } else {
      byBlueprint.set(rec.blueprintId, {
        blueprintId: rec.blueprintId,
        lastTouched: rec.updatedAt || 0,
        totalBytes: bytes,
        ids: [rec.id],
      });
    }
  }

  if (byBlueprint.size <= maxBlueprints && grandTotalBytes <= maxBytes) {
    return [];
  }

  // Sort oldest blueprints first
  const sortedBlueprints = Array.from(byBlueprint.values()).sort(
    (a, b) => a.lastTouched - b.lastTouched
  );

  const idsToDelete: string[] = [];
  let remainingBlueprints = sortedBlueprints.length;
  let remainingBytes = grandTotalBytes;

  for (const group of sortedBlueprints) {
    if (remainingBlueprints <= maxBlueprints && remainingBytes <= maxBytes) {
      break;
    }
    idsToDelete.push(...group.ids);
    remainingBlueprints -= 1;
    remainingBytes -= group.totalBytes;
  }

  return idsToDelete;
}

// ---------- IndexedDB Browser Layer (with graceful fallback when IDB unavailable) ----------

let dbPromise: Promise<IDBDatabase | null> | null = null;
const memoryFallback = new Map<string, string>();

function openThumbnailDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(BLUEPRINT_THUMB_DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(BLUEPRINT_THUMB_STORE_NAME)) {
          const store = db.createObjectStore(BLUEPRINT_THUMB_STORE_NAME, { keyPath: 'id' });
          store.createIndex('blueprintId', 'blueprintId', { unique: false });
          store.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

async function pruneThumbnailDbLru(db: IDBDatabase): Promise<void> {
  try {
    const records = await new Promise<BlueprintThumbnailRecord[]>((resolve) => {
      const tx = db.transaction(BLUEPRINT_THUMB_STORE_NAME, 'readonly');
      const store = tx.objectStore(BLUEPRINT_THUMB_STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as BlueprintThumbnailRecord[]) || []);
      req.onerror = () => resolve([]);
    });

    const idsToDelete = selectThumbnailIdsForLruEviction(
      records,
      MAX_STORED_BLUEPRINTS,
      MAX_STORED_THUMBNAIL_BYTES
    );
    if (idsToDelete.length === 0) return;

    await new Promise<void>((resolve) => {
      const tx = db.transaction(BLUEPRINT_THUMB_STORE_NAME, 'readwrite');
      const store = tx.objectStore(BLUEPRINT_THUMB_STORE_NAME);
      for (const id of idsToDelete) {
        store.delete(id);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Non-fatal
  }
}

export async function saveBlueprintThumbnailsToDb(
  entries: ReadonlyArray<BlueprintThumbnailEntry>
): Promise<void> {
  if (!entries || entries.length === 0) return;

  for (const entry of entries) {
    if (entry.id && isInlineImageDataUrl(entry.dataUrl)) {
      memoryFallback.set(entry.id, entry.dataUrl);
    }
  }
  if (memoryFallback.size > 400) {
    const oldestKey = memoryFallback.keys().next().value;
    if (oldestKey) memoryFallback.delete(oldestKey);
  }

  const db = await openThumbnailDb();
  if (!db) return;

  const now = Date.now();
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(BLUEPRINT_THUMB_STORE_NAME, 'readwrite');
      const store = tx.objectStore(BLUEPRINT_THUMB_STORE_NAME);
      for (const entry of entries) {
        if (!entry.id || !isInlineImageDataUrl(entry.dataUrl)) continue;
        const record: BlueprintThumbnailRecord = {
          id: entry.id,
          blueprintId: entry.blueprintId || 'bp',
          dataUrl: entry.dataUrl,
          byteSize: entry.dataUrl.length,
          updatedAt: now,
        };
        store.put(record);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });

  void pruneThumbnailDbLru(db);
}

export async function loadBlueprintThumbnailsFromDb(
  ids: ReadonlyArray<string>
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  if (!ids || ids.length === 0) return result;

  const missing: string[] = [];
  for (const id of ids) {
    if (!id) continue;
    const cached = memoryFallback.get(id);
    if (cached) {
      result.set(id, cached);
    } else {
      missing.push(id);
    }
  }
  if (missing.length === 0) return result;

  const db = await openThumbnailDb();
  if (!db) return result;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(BLUEPRINT_THUMB_STORE_NAME, 'readonly');
      const store = tx.objectStore(BLUEPRINT_THUMB_STORE_NAME);
      let pending = missing.length;
      for (const id of missing) {
        const req = store.get(id);
        req.onsuccess = () => {
          const rec = req.result as BlueprintThumbnailRecord | undefined;
          if (rec?.dataUrl && isInlineImageDataUrl(rec.dataUrl)) {
            result.set(id, rec.dataUrl);
            memoryFallback.set(id, rec.dataUrl);
          }
          pending -= 1;
          if (pending <= 0) resolve();
        };
        req.onerror = () => {
          pending -= 1;
          if (pending <= 0) resolve();
        };
      }
    } catch {
      resolve();
    }
  });

  return result;
}

export async function hydrateVideoAnalysisThumbnails(
  analysis: VideoAnalysisResult | null | undefined
): Promise<VideoAnalysisResult | null> {
  if (!analysis) return null;
  if (!Array.isArray(analysis.scenes) || analysis.scenes.length === 0) return analysis;

  const blueprintId = analysis.id || 'analysis';
  const idsNeeded: string[] = [];
  for (let i = 0; i < analysis.scenes.length; i++) {
    const sc = analysis.scenes[i];
    const sceneNum = sc.sceneNumber || i + 1;
    if (!sc.thumbnailDataUrl) {
      idsNeeded.push(sc.thumbnailId || buildSceneThumbnailId(blueprintId, sceneNum, 'thumb'));
    }
    if (!sc.customImageDataUrl && sc.customImageId) {
      idsNeeded.push(sc.customImageId);
    }
  }

  if (idsNeeded.length === 0) return analysis;
  const thumbMap = await loadBlueprintThumbnailsFromDb(idsNeeded);
  return applyThumbnailsToVideoAnalysis(analysis, thumbMap);
}

export async function hydrateAiBoardBlueprintThumbnails(board: AiBoard): Promise<AiBoard> {
  if (!board || !Array.isArray(board.nodes) || board.nodes.length === 0) return board;

  const idsNeeded: string[] = [];
  for (const node of board.nodes) {
    const bp = node.visualBlueprintData;
    if (!bp || !Array.isArray(bp.scenes)) continue;
    const blueprintId = bp.sourceAnalysisId || `${board.id}:${node.id}`;
    for (let i = 0; i < bp.scenes.length; i++) {
      const sc = bp.scenes[i];
      const sceneNum = sc.sceneNumber || i + 1;
      if (!sc.thumbnailDataUrl) {
        idsNeeded.push(sc.thumbnailId || buildSceneThumbnailId(blueprintId, sceneNum, 'thumb'));
      }
      if (!sc.customImageDataUrl && sc.customImageId) {
        idsNeeded.push(sc.customImageId);
      }
    }
  }

  if (idsNeeded.length === 0) return board;
  const thumbMap = await loadBlueprintThumbnailsFromDb(idsNeeded);
  return applyThumbnailsToAiBoard(board, thumbMap);
}
