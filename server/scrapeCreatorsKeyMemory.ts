import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type PersistedKeyHealthState = 'working' | 'dead';

/**
 * Strictly secret-free persistent memory record for a single ScrapeCreators API key.
 * NEVER stores a raw API key — only its SHA-256 hash + masked last-4 + health metadata.
 */
export interface PersistedScrapeCreatorsKeyRecord {
  keyHash: string;
  maskedKey: string;
  varName: string;
  state: PersistedKeyHealthState;
  remainingCredits: number | null;
  successCount: number;
  failCount: number;
  firstVerifiedWorkingAt: string | null;
  lastVerifiedWorkingAt: string | null;
  lastUsedAt: string | null;
  deadAt: string | null;
  deadReason: string | null;
  dopplerDeleted: boolean;
  updatedAt: string;
}

export interface PersistedScrapeCreatorsMemoryFile {
  version: 1;
  updatedAt: string;
  keys: Record<string, PersistedScrapeCreatorsKeyRecord>;
}

const DEFAULT_MEMORY_RELATIVE_PATH = path.join('.cache', 'scrapecreators-key-memory.json');
const MAX_PERSISTED_KEY_RECORDS = 200;

/**
 * Computes a one-way SHA-256 hex digest of a raw API key so permanent reputation
 * survives server restarts without EVER storing raw secrets on disk.
 */
export function hashScrapeCreatorsKey(rawKey: string): string {
  return crypto
    .createHash('sha256')
    .update(String(rawKey || '').trim(), 'utf8')
    .digest('hex');
}

export function resolveDefaultKeyMemoryFilePath(
  envObj: Record<string, string | undefined> = process.env
): string {
  const configured = String(envObj.SCRAPECREATORS_KEY_MEMORY_PATH || '').trim();
  if (configured) {
    // Confine custom path to either cwd or os.tmpdir() to prevent arbitrary path traversal
    const resolved = path.resolve(configured);
    const cwdBase = path.resolve(process.cwd()) + path.sep;
    const tmpBase = path.resolve(os.tmpdir()) + path.sep;
    if (resolved.startsWith(cwdBase) || resolved.startsWith(tmpBase)) {
      return resolved;
    }
  }
  return path.resolve(process.cwd(), DEFAULT_MEMORY_RELATIVE_PATH);
}

function sanitizeRecord(raw: unknown): PersistedScrapeCreatorsKeyRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const keyHash = typeof obj.keyHash === 'string' ? obj.keyHash.trim().toLowerCase() : '';
  if (!/^[a-f0-9]{64}$/.test(keyHash)) return null;

  const state: PersistedKeyHealthState = obj.state === 'dead' ? 'dead' : 'working';
  const maskedKey =
    typeof obj.maskedKey === 'string' && obj.maskedKey.startsWith('****') && obj.maskedKey.length <= 12
      ? obj.maskedKey
      : '****';
  const varName =
    typeof obj.varName === 'string' && obj.varName.trim()
      ? obj.varName.trim().slice(0, 120)
      : 'SCRAPECREATORS_API_KEY';

  return {
    keyHash,
    maskedKey,
    varName,
    state,
    remainingCredits:
      typeof obj.remainingCredits === 'number' && Number.isFinite(obj.remainingCredits)
        ? Math.max(0, Math.round(obj.remainingCredits))
        : null,
    successCount:
      typeof obj.successCount === 'number' && Number.isFinite(obj.successCount)
        ? Math.max(0, Math.round(obj.successCount))
        : 0,
    failCount:
      typeof obj.failCount === 'number' && Number.isFinite(obj.failCount)
        ? Math.max(0, Math.round(obj.failCount))
        : 0,
    firstVerifiedWorkingAt:
      typeof obj.firstVerifiedWorkingAt === 'string' && obj.firstVerifiedWorkingAt.trim()
        ? obj.firstVerifiedWorkingAt.trim()
        : null,
    lastVerifiedWorkingAt:
      typeof obj.lastVerifiedWorkingAt === 'string' && obj.lastVerifiedWorkingAt.trim()
        ? obj.lastVerifiedWorkingAt.trim()
        : null,
    lastUsedAt:
      typeof obj.lastUsedAt === 'string' && obj.lastUsedAt.trim()
        ? obj.lastUsedAt.trim()
        : null,
    deadAt:
      typeof obj.deadAt === 'string' && obj.deadAt.trim()
        ? obj.deadAt.trim()
        : null,
    deadReason:
      typeof obj.deadReason === 'string' && obj.deadReason.trim()
        ? obj.deadReason.trim().slice(0, 220)
        : null,
    dopplerDeleted: Boolean(obj.dopplerDeleted),
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
        ? obj.updatedAt.trim()
        : new Date().toISOString(),
  };
}

/**
 * Durable hash-only store remembering which ScrapeCreators keys are permanently proven working
 * and which keys have been confirmed dead/exhausted across server restarts.
 */
export class ScrapeCreatorsKeyMemoryStore {
  private readonly filePath: string | null;
  private records = new Map<string, PersistedScrapeCreatorsKeyRecord>();
  private loaded = false;

  constructor(filePath: string | null) {
    this.filePath = filePath;
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    if (this.loaded) return;
    this.loaded = true;
    if (!this.filePath) return;

    try {
      if (!fs.existsSync(this.filePath)) return;
      const rawText = fs.readFileSync(this.filePath, 'utf8');
      if (!rawText.trim()) return;
      const parsed = JSON.parse(rawText) as Partial<PersistedScrapeCreatorsMemoryFile> | null;
      if (!parsed || typeof parsed !== 'object' || !parsed.keys || typeof parsed.keys !== 'object') {
        return;
      }
      for (const value of Object.values(parsed.keys)) {
        const clean = sanitizeRecord(value);
        if (clean) {
          this.records.set(clean.keyHash, clean);
        }
      }
    } catch {
      // Corrupt or unreadable cache file: start cleanly without crashing server startup
      this.records.clear();
    }
  }

  private persistToDisk(): void {
    if (!this.filePath) return;
    try {
      // Bound map size by keeping the most recently updated records
      if (this.records.size > MAX_PERSISTED_KEY_RECORDS) {
        const sorted = [...this.records.values()].sort((a, b) =>
          b.updatedAt.localeCompare(a.updatedAt)
        );
        this.records = new Map(
          sorted.slice(0, MAX_PERSISTED_KEY_RECORDS).map((rec) => [rec.keyHash, rec])
        );
      }

      const dir = path.dirname(this.filePath);
      fs.mkdirSync(dir, { recursive: true });
      const payload: PersistedScrapeCreatorsMemoryFile = {
        version: 1,
        updatedAt: new Date().toISOString(),
        keys: Object.fromEntries(this.records.entries()),
      };
      const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmpPath, this.filePath);
    } catch {
      // Never crash request hot-path on read-only or ephemeral filesystem errors
    }
  }

  getByRawKey(rawKey: string): PersistedScrapeCreatorsKeyRecord | null {
    const hash = hashScrapeCreatorsKey(rawKey);
    const rec = this.records.get(hash);
    return rec ? { ...rec } : null;
  }

  isKnownDead(rawKey: string): boolean {
    const hash = hashScrapeCreatorsKey(rawKey);
    return this.records.get(hash)?.state === 'dead';
  }

  isKnownWorking(rawKey: string): boolean {
    const hash = hashScrapeCreatorsKey(rawKey);
    return this.records.get(hash)?.state === 'working';
  }

  rememberWorking(params: {
    rawKey: string;
    maskedKey: string;
    varName: string;
    remainingCredits?: number | null;
    successCount?: number;
    failCount?: number;
    lastUsedAt?: string | null;
    nowIso: string;
  }): PersistedScrapeCreatorsKeyRecord {
    const keyHash = hashScrapeCreatorsKey(params.rawKey);
    const prev = this.records.get(keyHash);
    const next: PersistedScrapeCreatorsKeyRecord = {
      keyHash,
      maskedKey: params.maskedKey,
      varName: params.varName,
      state: 'working',
      remainingCredits:
        typeof params.remainingCredits === 'number' && Number.isFinite(params.remainingCredits)
          ? Math.max(0, Math.round(params.remainingCredits))
          : prev?.state === 'working'
            ? prev.remainingCredits
            : null,
      successCount: Math.max(prev?.successCount ?? 0, params.successCount ?? 0),
      failCount: Math.max(prev?.failCount ?? 0, params.failCount ?? 0),
      firstVerifiedWorkingAt: prev?.firstVerifiedWorkingAt ?? params.nowIso,
      lastVerifiedWorkingAt: params.nowIso,
      lastUsedAt: params.lastUsedAt ?? prev?.lastUsedAt ?? null,
      deadAt: null,
      deadReason: null,
      dopplerDeleted: false,
      updatedAt: params.nowIso,
    };
    this.records.set(keyHash, next);
    this.persistToDisk();
    return { ...next };
  }

  rememberDead(params: {
    rawKey: string;
    maskedKey: string;
    varName: string;
    reason: string;
    dopplerDeleted?: boolean;
    failCount?: number;
    nowIso: string;
  }): PersistedScrapeCreatorsKeyRecord {
    const keyHash = hashScrapeCreatorsKey(params.rawKey);
    const prev = this.records.get(keyHash);
    const next: PersistedScrapeCreatorsKeyRecord = {
      keyHash,
      maskedKey: params.maskedKey,
      varName: params.varName,
      state: 'dead',
      remainingCredits: 0,
      successCount: prev?.successCount ?? 0,
      failCount: Math.max(prev?.failCount ?? 0, params.failCount ?? 1),
      firstVerifiedWorkingAt: prev?.firstVerifiedWorkingAt ?? null,
      lastVerifiedWorkingAt: prev?.lastVerifiedWorkingAt ?? null,
      lastUsedAt: prev?.lastUsedAt ?? null,
      deadAt: prev?.deadAt ?? params.nowIso,
      deadReason: params.reason.slice(0, 220),
      dopplerDeleted: Boolean(params.dopplerDeleted || prev?.dopplerDeleted),
      updatedAt: params.nowIso,
    };
    this.records.set(keyHash, next);
    this.persistToDisk();
    return { ...next };
  }

  clearDeadStatusForRawKey(rawKey: string): void {
    const keyHash = hashScrapeCreatorsKey(rawKey);
    const prev = this.records.get(keyHash);
    if (prev && prev.state === 'dead') {
      this.records.delete(keyHash);
      this.persistToDisk();
    }
  }

  clearAllDeadStatuses(): void {
    let changed = false;
    for (const [hash, rec] of this.records.entries()) {
      if (rec.state === 'dead') {
        this.records.delete(hash);
        changed = true;
      }
    }
    if (changed) {
      this.persistToDisk();
    }
  }

  getAllRecords(): PersistedScrapeCreatorsKeyRecord[] {
    return [...this.records.values()].map((rec) => ({ ...rec }));
  }

  getFilePath(): string | null {
    return this.filePath;
  }
}
