import type { ScriptBlueprint } from '../types/script';
import { buildUserStorageKey, getActiveStorageScope } from './scopedStorage.ts';

export const LEGACY_SCRIPTS_STORAGE_KEY = 'cutline_saved_scripts_v1';
export const SCRIPTS_INDEX_STORAGE_KEY = 'cutline_scripts_index_v2';
export const SCRIPT_ITEM_KEY_PREFIX = 'cutline_script_item_v2:';

function getActiveScriptsIndexKey(userId?: string | null): string {
  const uid = userId !== undefined ? userId : getActiveStorageScope().userId;
  return uid ? buildUserStorageKey(uid, 'scripts_index') : SCRIPTS_INDEX_STORAGE_KEY;
}

function getActiveScriptItemPrefix(userId?: string | null): string {
  const uid = userId !== undefined ? userId : getActiveStorageScope().userId;
  return uid ? `${buildUserStorageKey(uid, 'script_item')}:` : SCRIPT_ITEM_KEY_PREFIX;
}

export interface StorageLike {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

interface ScriptsIndexPayload {
  v: 2;
  ids: string[];
}

export interface ScriptStorageLoadResult {
  scripts: ScriptBlueprint[];
  fingerprints: Record<string, string>;
  migratedFromLegacy: boolean;
}

export interface ScriptStorageSyncResult {
  fingerprints: Record<string, string>;
  writtenIds: string[];
  removedIds: string[];
  indexUpdated: boolean;
}

const COMPRESSED_PREFIX = 'lz1:';
const RAW_PREFIX = 'raw:';
// Offset into safe BMP range [0x0020..0x801F] (32,768 distinct code points, zero surrogates/NULs)
const SAFE_CHAR_OFFSET = 0x0020;
const MAX_LZW_DICT_SIZE = 32768;

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder();

/**
 * Lossless LZW compression over UTF-8 bytes packed into safe BMP UTF-16 code units.
 * Avoids unpaired surrogates so iOS Safari / WebKit localStorage never corrupts data.
 */
export function compressScriptPayload(input: string): string {
  if (!input || input.length < 48) {
    return `${RAW_PREFIX}${input}`;
  }

  const bytes = utf8Encoder.encode(input);
  if (bytes.length === 0) {
    return `${RAW_PREFIX}`;
  }

  // Dictionary maps (prefixCode * 256 + byte) -> code.
  // Since prefixCode < 32768 and byte < 256, (prefixCode << 8) | byte fits in a 23-bit SMI integer!
  const dict = new Map<number, number>();
  let nextCode = 256;
  const outChars: string[] = [];

  let prefix = bytes[0];
  for (let i = 1; i < bytes.length; i++) {
    const b = bytes[i];
    const key = (prefix << 8) | b;
    const hit = dict.get(key);
    if (hit !== undefined) {
      prefix = hit;
    } else {
      outChars.push(String.fromCharCode(prefix + SAFE_CHAR_OFFSET));
      if (nextCode < MAX_LZW_DICT_SIZE) {
        dict.set(key, nextCode++);
      }
      prefix = b;
    }
  }
  outChars.push(String.fromCharCode(prefix + SAFE_CHAR_OFFSET));

  const compressed = `${COMPRESSED_PREFIX}${outChars.join('')}`;
  // Only keep compressed representation when it actually reduces stored length
  return compressed.length < input.length + RAW_PREFIX.length
    ? compressed
    : `${RAW_PREFIX}${input}`;
}

/**
 * Decompresses a payload produced by `compressScriptPayload`.
 * Also gracefully parses legacy uncompressed raw JSON strings.
 */
export function decompressScriptPayload(stored: string): string {
  if (!stored) return '';
  if (stored.startsWith(RAW_PREFIX)) {
    return stored.slice(RAW_PREFIX.length);
  }
  if (!stored.startsWith(COMPRESSED_PREFIX)) {
    // Graceful fallback if raw JSON was stored directly
    return stored;
  }

  const body = stored.slice(COMPRESSED_PREFIX.length);
  if (body.length === 0) return '';

  // Each dictionary entry is stored as (prevCode, lastByte) so decoding uses flat typed arrays
  // with minimal heap allocations on low-end mobile devices.
  const prevCodes = new Int32Array(MAX_LZW_DICT_SIZE);
  const lastBytes = new Uint8Array(MAX_LZW_DICT_SIZE);
  const firstBytes = new Uint8Array(MAX_LZW_DICT_SIZE);
  const entryLens = new Int32Array(MAX_LZW_DICT_SIZE);

  for (let i = 0; i < 256; i++) {
    prevCodes[i] = -1;
    lastBytes[i] = i;
    firstBytes[i] = i;
    entryLens[i] = 1;
  }

  let nextCode = 256;
  const firstCode = body.charCodeAt(0) - SAFE_CHAR_OFFSET;
  if (firstCode < 0 || firstCode >= 256) {
    throw new Error('Corrupted compressed script payload header');
  }

  // Dynamic output byte buffer (doubles on growth)
  let outBuf = new Uint8Array(Math.max(256, body.length * 4));
  let outPos = 0;

  const ensureCapacity = (extra: number) => {
    if (outPos + extra <= outBuf.length) return;
    let nextCap = outBuf.length * 2;
    while (nextCap < outPos + extra) {
      nextCap *= 2;
    }
    const resized = new Uint8Array(nextCap);
    resized.set(outBuf.subarray(0, outPos));
    outBuf = resized;
  };

  const emitCode = (code: number) => {
    const len = entryLens[code];
    ensureCapacity(len);
    let writeIdx = outPos + len - 1;
    let cur = code;
    while (cur !== -1) {
      outBuf[writeIdx--] = lastBytes[cur];
      cur = prevCodes[cur];
    }
    outPos += len;
  };

  emitCode(firstCode);
  let prevCode = firstCode;

  for (let i = 1; i < body.length; i++) {
    const code = body.charCodeAt(i) - SAFE_CHAR_OFFSET;
    if (code < 0 || code > nextCode || code >= MAX_LZW_DICT_SIZE) {
      throw new Error('Corrupted compressed script payload code');
    }

    let firstByteOfCurrent: number;
    if (code < nextCode) {
      emitCode(code);
      firstByteOfCurrent = firstBytes[code];
    } else {
      // KwKwK special case in LZW
      firstByteOfCurrent = firstBytes[prevCode];
      const len = entryLens[prevCode] + 1;
      ensureCapacity(len);
      // Emit prevCode sequence followed by its first byte
      let writeIdx = outPos + len - 2;
      let cur = prevCode;
      while (cur !== -1) {
        outBuf[writeIdx--] = lastBytes[cur];
        cur = prevCodes[cur];
      }
      outBuf[outPos + len - 1] = firstByteOfCurrent;
      outPos += len;
    }

    if (nextCode < MAX_LZW_DICT_SIZE) {
      prevCodes[nextCode] = prevCode;
      lastBytes[nextCode] = firstByteOfCurrent;
      firstBytes[nextCode] = firstBytes[prevCode];
      entryLens[nextCode] = entryLens[prevCode] + 1;
      nextCode++;
    }

    prevCode = code;
  }

  return utf8Decoder.decode(outBuf.subarray(0, outPos));
}

/**
 * Fast deterministic FNV-1a 32-bit hash over a serialized string for granular dirty-checking.
 */
function fnv1a32(str: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export function getScriptItemStorageKey(scriptId: string, userId?: string | null): string {
  return `${getActiveScriptItemPrefix(userId)}${scriptId}`;
}

export function computeScriptFingerprint(script: ScriptBlueprint, serializedJson?: string): string {
  const json = serializedJson ?? JSON.stringify(script);
  return `${script.updatedAt || ''}:${json.length}:${fnv1a32(json)}`;
}

/**
 * Loads scripts from granular compressed storage (`v2` or user-scoped `ytm:v3:*`).
 * Never imports legacy unscoped keys into an authenticated userId session.
 */
export function loadScriptsFromStorage(
  storage: StorageLike,
  fallbackScripts: ScriptBlueprint[] = [],
  userId?: string | null
): ScriptStorageLoadResult {
  const fingerprints: Record<string, string> = {};
  const indexKey = getActiveScriptsIndexKey(userId);
  const resolvedUid = userId !== undefined ? userId : getActiveStorageScope().userId;

  try {
    const rawIndex = storage.getItem(indexKey);
    if (rawIndex) {
      const parsedIndex = JSON.parse(rawIndex) as Partial<ScriptsIndexPayload>;
      if (Array.isArray(parsedIndex.ids)) {
        const loaded: ScriptBlueprint[] = [];
        for (const id of parsedIndex.ids) {
          if (typeof id !== 'string' || !id) continue;
          try {
            const rawItem = storage.getItem(getScriptItemStorageKey(id, resolvedUid));
            if (!rawItem) continue;
            const json = decompressScriptPayload(rawItem);
            const script = JSON.parse(json) as ScriptBlueprint;
            if (script && typeof script.id === 'string') {
              loaded.push(script);
              fingerprints[script.id] = computeScriptFingerprint(script, json);
            }
          } catch {
            // Skip any individually corrupted entry rather than losing the entire library
          }
        }
        return {
          scripts: loaded.length > 0 ? loaded : fallbackScripts,
          fingerprints,
          migratedFromLegacy: false,
        };
      }
    }
  } catch {
    // Fall through
  }

  // Legacy migration path ONLY when unscoped (no authenticated userId)
  if (!resolvedUid) {
    try {
      const legacyRaw = storage.getItem(LEGACY_SCRIPTS_STORAGE_KEY);
      if (legacyRaw) {
        const parsed = JSON.parse(legacyRaw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const valid = parsed.filter(
            (item): item is ScriptBlueprint =>
              Boolean(item && typeof item === 'object' && typeof (item as ScriptBlueprint).id === 'string')
          );
          if (valid.length > 0) {
            const synced = syncScriptsToStorage(storage, valid, {});
            try {
              storage.removeItem(LEGACY_SCRIPTS_STORAGE_KEY);
            } catch {
              // ignore cleanup failure
            }
            return {
              scripts: valid,
              fingerprints: synced.fingerprints,
              migratedFromLegacy: true,
            };
          }
        }
      }
    } catch {
      // Ignore corrupt legacy data
    }
  }

  return {
    scripts: fallbackScripts,
    fingerprints: {},
    migratedFromLegacy: false,
  };
}

/**
 * Performs a granular diff write to storage:
 * - Compresses & writes ONLY scripts whose content changed since `prevFingerprints`
 * - Removes individual keys for deleted scripts
 * - Rewrites the lightweight ID index ONLY when script order or membership changed
 */
export function syncScriptsToStorage(
  storage: StorageLike,
  scripts: ScriptBlueprint[],
  prevFingerprints: Record<string, string>,
  prevOrderedIds?: string[],
  userId?: string | null
): ScriptStorageSyncResult {
  const indexKey = getActiveScriptsIndexKey(userId);
  const resolvedUid = userId !== undefined ? userId : getActiveStorageScope().userId;
  const nextFingerprints: Record<string, string> = {};
  const writtenIds: string[] = [];
  const removedIds: string[] = [];
  const nextIds: string[] = [];
  const seenIds = new Set<string>();

  for (const script of scripts) {
    if (!script?.id || seenIds.has(script.id)) continue;
    seenIds.add(script.id);
    nextIds.push(script.id);

    const json = JSON.stringify(script);
    const fp = computeScriptFingerprint(script, json);
    nextFingerprints[script.id] = fp;

    if (prevFingerprints[script.id] !== fp) {
      try {
        storage.setItem(getScriptItemStorageKey(script.id, resolvedUid), compressScriptPayload(json));
        writtenIds.push(script.id);
      } catch {
        // Storage quota exceeded: keep previous fingerprint state so a future save can retry
        if (prevFingerprints[script.id]) {
          nextFingerprints[script.id] = prevFingerprints[script.id];
        } else {
          delete nextFingerprints[script.id];
        }
      }
    }
  }

  for (const oldId of Object.keys(prevFingerprints)) {
    if (!seenIds.has(oldId)) {
      try {
        storage.removeItem(getScriptItemStorageKey(oldId, resolvedUid));
        removedIds.push(oldId);
      } catch {
        // ignore remove error
      }
    }
  }

  const baselineIds = prevOrderedIds ?? Object.keys(prevFingerprints);
  const indexChanged =
    baselineIds.length !== nextIds.length ||
    baselineIds.some((id, idx) => id !== nextIds[idx]);

  let indexUpdated = false;
  if (indexChanged || !storage.getItem(indexKey)) {
    try {
      const payload: ScriptsIndexPayload = { v: 2, ids: nextIds };
      storage.setItem(indexKey, JSON.stringify(payload));
      indexUpdated = true;
    } catch {
      // ignore quota error
    }
  }

  return {
    fingerprints: nextFingerprints,
    writtenIds,
    removedIds,
    indexUpdated,
  };
}

/**
 * Removes all granular script entries, index metadata, scoped script keys, and legacy monolithic key.
 */
export function clearAllScriptStorage(storage: StorageLike, userId?: string | null): void {
  const keysToRemove: string[] = [
    LEGACY_SCRIPTS_STORAGE_KEY,
    SCRIPTS_INDEX_STORAGE_KEY,
    getActiveScriptsIndexKey(userId),
  ];
  const activeItemPrefix = getActiveScriptItemPrefix(userId);
  try {
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (
        k &&
        (k.startsWith(SCRIPT_ITEM_KEY_PREFIX) ||
          k.startsWith(activeItemPrefix) ||
          /^ytm:v3:[^:]+:(scripts_index|script_item:)/.test(k))
      ) {
        keysToRemove.push(k);
      }
    }
  } catch {
    // ignore iteration errors
  }

  for (const key of keysToRemove) {
    try {
      storage.removeItem(key);
    } catch {
      // ignore
    }
  }
}
