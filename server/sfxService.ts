import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import express, { type Request, type Response } from 'express';
import JSZip from 'jszip';
import multer from 'multer';
import yauzl, { type Entry as YauzlEntry, type ZipFile as YauzlZipFile } from 'yauzl';
import { getDopplerSecret } from './loadDoppler.ts';
import {
  requireVerifiedAdmin,
  requireVerifiedUserOrGuest,
  type AuthRequest,
} from '../src/middleware/auth.ts';
import {
  buildR2PublicUrl,
  buildR2WorkerUploadUrl,
  formatR2ErrorDetails,
  getR2Config,
  getR2S3Client,
  getR2TlsCircuitStatus,
  sanitizeR2Key,
  type R2UploadMode,
} from '../src/services/r2Media.ts';
import {
  isSafePublicUrl,
  safeFetchPublicUrl,
  SsrfGuardError,
  type DnsLookupFn,
} from '../src/utils/ssrfGuard.ts';
import {
  SFX_CATEGORIES,
  SFX_CATEGORY_ID_SET,
  type CuratedSfxPackPreset,
  type MatchedSfxCueGroup,
  type SfxBootstrapStatus,
  type SfxCatalogItem,
  type SfxCategoryId,
  type SfxImportBatchProgress,
  type SfxImportJob,
  type SfxLibraryRow,
  type SfxLicenseType,
  type SfxMatchResponse,
} from '../src/types/sfxLibrary.ts';

export { SFX_CATEGORIES, SFX_CATEGORY_ID_SET };
export type {
  CuratedSfxPackPreset,
  MatchedSfxCueGroup,
  SfxBootstrapStatus,
  SfxCatalogItem,
  SfxCategoryId,
  SfxImportBatchProgress,
  SfxImportJob,
  SfxLibraryRow,
  SfxLicenseType,
  SfxMatchResponse,
};

export const MAX_SINGLE_SFX_BYTES = 15 * 1024 * 1024; // 15 MB per audio file
export const MAX_ZIP_DOWNLOAD_BYTES = 250 * 1024 * 1024; // 250 MB ZIP download cap
export const MAX_ZIP_UPLOAD_BYTES = 150 * 1024 * 1024; // 150 MB multipart browser ZIP upload cap
export const MAX_ZIP_AUDIO_FILES = 1000; // Hard cap per single import job
export const ZIP_DOWNLOAD_TIMEOUT_MS = 60_000; // 60s download timeout
export const MAX_RETAINED_IMPORT_JOBS = 25;
export const SFX_UPLOAD_CONCURRENCY = 5;
export const SFX_CONSECUTIVE_FAIL_FAST_LIMIT = 3;
export const SFX_MAX_SAMPLE_ERRORS = 5;
const IMMUTABLE_SFX_CACHE_CONTROL = 'public, max-age=31536000, immutable';

const ALLOWED_SFX_EXTENSIONS = new Set(['.mp3', '.wav', '.ogg']);

// Dedicated server-side service_role Supabase client isolated from user JWT auth verification
let cachedSfxServiceClient: SupabaseClient | null = null;
let cachedSfxServiceClientSig = '';

export function getSfxSupabaseAdminClient(
  env: NodeJS.ProcessEnv = process.env
): SupabaseClient | null {
  const url = String(env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceKey = String(
    env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || ''
  ).trim();
  if (!url || !serviceKey) return null;

  const sig = `${url}:${serviceKey.length}`;
  if (cachedSfxServiceClient && cachedSfxServiceClientSig === sig) {
    return cachedSfxServiceClient;
  }

  cachedSfxServiceClientSig = sig;
  cachedSfxServiceClient = createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
    },
  });
  return cachedSfxServiceClient;
}

export type SfxErrorStage = 'R2' | 'Supabase' | 'ZIP' | 'Audio';

class SfxFailFastError extends Error {
  readonly lastError: string;
  constructor(lastError: string) {
    super(lastError);
    this.name = 'SfxFailFastError';
    this.lastError = lastError;
  }
}

/**
 * Strips any secrets, bearer tokens, JWTs, or signed query params before surfacing errors to admin UI/logs.
 */
export function sanitizeSfxErrorMessage(raw: unknown): string {
  const text = raw instanceof Error ? raw.message : String(raw || 'Unknown error');
  return text
    .replace(/Bearer\s+[A-Za-z0-9._\-+/=]+/gi, 'Bearer [redacted]')
    .replace(/(x-upload-secret|apikey|api_key|authorization|secret|token|password)\s*[:=]\s*[^\s,;'"&]+/gi, '$1=[redacted]')
    .replace(/\b(sb_secret|sbp|eyJ)[A-Za-z0-9._\-+/=]{8,}/g, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

function recordSfxJobError(
  jobId: string,
  stage: SfxErrorStage,
  rawMessage: unknown
): string {
  const clean = sanitizeSfxErrorMessage(rawMessage);
  const formatted = clean.startsWith(`[${stage}]`) ? clean : `[${stage}] ${clean}`;
  const job = sfxImportJobs.get(jobId);
  if (job) {
    job.lastError = formatted;
    if (!Array.isArray(job.sampleErrors)) {
      job.sampleErrors = [];
    }
    if (!job.sampleErrors.includes(formatted)) {
      job.sampleErrors.push(formatted);
      if (job.sampleErrors.length > SFX_MAX_SAMPLE_ERRORS) {
        job.sampleErrors.shift();
      }
    }
    if (job.failedCount <= 3 || job.failedCount % 10 === 0) {
      console.warn(`[sfxImport] ${job.label} failure #${job.failedCount}: ${formatted}`);
    }
  }
  return formatted;
}

const EXT_TO_MIME: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
};

/**
 * Resolves strict audio extension + Content-Type from file_format or r2_key.
 * Always returns audio/wav, audio/mpeg, or audio/ogg (never application/octet-stream).
 */
export function resolveSfxAudioMimeType(
  fileFormat?: string | null,
  r2Key?: string | null
): { ext: 'wav' | 'mp3' | 'ogg'; mimeType: string } {
  const fromFormat = String(fileFormat || '')
    .trim()
    .replace(/^\./, '')
    .toLowerCase();
  const fromKey = path.extname(String(r2Key || '')).replace(/^\./, '').toLowerCase();
  const candidate = fromFormat || fromKey;

  if (candidate === 'mp3' || candidate === 'mpeg') {
    return { ext: 'mp3', mimeType: 'audio/mpeg' };
  }
  if (candidate === 'ogg') {
    return { ext: 'ogg', mimeType: 'audio/ogg' };
  }
  return { ext: 'wav', mimeType: 'audio/wav' };
}

/**
 * Normalizes an SFX row's playback URL across audio_url, public_url, and r2_key.
 * Ensures https:// protocol and collapses accidental double slashes in the URL path.
 */
export function normalizeSfxPublicAudioUrl(
  row: {
    audio_url?: string | null;
    public_url?: string | null;
    r2_key?: string | null;
  },
  env: NodeJS.ProcessEnv = process.env
): string {
  let raw = String(row.audio_url || row.public_url || '').trim();
  if (!raw && row.r2_key) {
    try {
      raw = buildR2PublicUrl(row.r2_key, env);
    } catch {
      raw = '';
    }
  }
  if (!raw) return '';

  // Upgrade http:// -> https:// or prepend https:// if a bare host/path was stored
  if (/^http:\/\//i.test(raw)) {
    raw = `https://${raw.slice(7)}`;
  } else if (!/^https:\/\//i.test(raw)) {
    raw = `https://${raw.replace(/^\/+/, '')}`;
  }

  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return '';
    parsed.pathname = parsed.pathname.replace(/\/{2,}/g, '/');
    return parsed.toString();
  } catch {
    return '';
  }
}

export const CURATED_CC0_SFX_PACKS: readonly CuratedSfxPackPreset[] = [
  {
    id: 'wyzowl-sfx-kit',
    label: 'Video Editor Essentials (Whooshes, Hits, Risers, UI)',
    description: 'High-impact creator transitions, risers, impacts, and clean UI clicks ready for short-form edits.',
    sourceName: 'wyzowl/sfx-kit',
    sourceSlug: 'wyzowl-sfx-kit',
    licenseType: 'cc0',
    zipUrl: 'https://github.com/wyzowl/sfx-kit/archive/refs/heads/main.zip',
    fallbackZipUrl: 'https://github.com/wyzowl/sfx-kit/archive/refs/heads/master.zip',
    repoUrl: 'https://github.com/wyzowl/sfx-kit',
    approxCountLabel: '~320 sounds',
    approxSizeLabel: '~67 MB',
  },
  {
    id: 'soundza-soundkit',
    label: 'Transitions, Hits, Risers & UI Clicks',
    description: 'Broadcast-ready hits, motion transitions, risers, and interface micro-sounds.',
    sourceName: 'soundza/soundkit',
    sourceSlug: 'soundza-soundkit',
    licenseType: 'cc0',
    zipUrl: 'https://github.com/soundza/soundkit/archive/refs/heads/main.zip',
    fallbackZipUrl: 'https://github.com/soundza/soundkit/archive/refs/heads/master.zip',
    repoUrl: 'https://github.com/soundza/soundkit',
    approxCountLabel: '~297 sounds',
    approxSizeLabel: '~149 MB',
  },
  {
    id: 'kenney-interface-sounds',
    label: 'Kenney Interface & UI Sounds (Clicks, Pops, Ticks)',
    description: 'Crisp minimalist clicks, pops, confirmations, switches, and scroll ticks for on-screen text.',
    sourceName: 'Calinou/kenney-interface-sounds',
    sourceSlug: 'kenney-interface-sounds',
    licenseType: 'cc0',
    zipUrl: 'https://github.com/Calinou/kenney-interface-sounds/archive/refs/heads/master.zip',
    fallbackZipUrl: 'https://github.com/Calinou/kenney-interface-sounds/archive/refs/heads/main.zip',
    repoUrl: 'https://github.com/Calinou/kenney-interface-sounds',
    approxCountLabel: '~100 sounds',
    approxSizeLabel: '~6 MB',
  },
  {
    id: 'jinglescript-foley',
    label: 'Everyday Foley (Doors, Footsteps, Page Turns, Applause)',
    description: 'Organic real-world foley beds and tactile actions extracted cleanly from samples/sfx.',
    sourceName: 'receptron/jinglescript',
    sourceSlug: 'jinglescript-foley',
    licenseType: 'cc0',
    zipUrl: 'https://github.com/receptron/jinglescript/archive/refs/heads/main.zip',
    fallbackZipUrl: 'https://github.com/receptron/jinglescript/archive/refs/heads/master.zip',
    repoUrl: 'https://github.com/receptron/jinglescript',
    approxCountLabel: '~45 sounds',
    approxSizeLabel: '~18 MB',
    pathPrefix: 'samples/sfx',
  },
  {
    id: 'code4fukui-sound-cc0',
    label: 'Quick Accents & Bells (CC0 / Unlicense)',
    description: 'Snappy chimes, positive dings, retro accents, and short reveal cues.',
    sourceName: 'code4fukui/sound-cc0',
    sourceSlug: 'code4fukui-sound-cc0',
    licenseType: 'cc0',
    zipUrl: 'https://github.com/code4fukui/sound-cc0/archive/refs/heads/main.zip',
    fallbackZipUrl: 'https://github.com/code4fukui/sound-cc0/archive/refs/heads/master.zip',
    repoUrl: 'https://github.com/code4fukui/sound-cc0',
    approxCountLabel: '~35 sounds',
    approxSizeLabel: '~4 MB',
  },
];

// Ordered smallest/fastest first so real sounds appear in SFX Vault within seconds
export const AUTO_BOOTSTRAP_PACK_ORDER: readonly string[] = [
  'code4fukui-sound-cc0',
  'kenney-interface-sounds',
  'jinglescript-foley',
  'wyzowl-sfx-kit',
  'soundza-soundkit',
];

// ============================================================================
// IN-MEMORY JOB TRACKER (MAX 25 RECENT JOBS, MAX 1 ACTIVE BULK JOB)
// ============================================================================

const sfxImportJobs = new Map<string, SfxImportJob>();
const sfxImportJobOrder: string[] = [];
let autoBootstrapAttempted = false;
let autoBootstrapInFlight = false;

const ACTIVE_JOB_STATUSES = new Set<SfxImportJob['status']>([
  'queued',
  'downloading',
  'extracting',
  'uploading',
]);

function cloneJobSnapshot(job: SfxImportJob): SfxImportJob {
  return {
    ...job,
    sampleErrors: Array.isArray(job.sampleErrors) ? [...job.sampleErrors] : [],
    ...(job.batch
      ? {
          batch: {
            ...job.batch,
            completedPacks: [...job.batch.completedPacks],
            failedPacks: job.batch.failedPacks.map((f) => ({ ...f })),
          },
        }
      : {}),
  };
}

export function getActiveSfxImportJob(): SfxImportJob | null {
  for (let i = sfxImportJobOrder.length - 1; i >= 0; i--) {
    const job = sfxImportJobs.get(sfxImportJobOrder[i]);
    if (job && ACTIVE_JOB_STATUSES.has(job.status)) {
      return cloneJobSnapshot(job);
    }
  }
  return null;
}

export function getLatestSfxImportJob(): SfxImportJob | null {
  for (let i = sfxImportJobOrder.length - 1; i >= 0; i--) {
    const job = sfxImportJobs.get(sfxImportJobOrder[i]);
    if (job) return cloneJobSnapshot(job);
  }
  return null;
}

export function getSfxImportJob(jobId: string): SfxImportJob | null {
  const job = sfxImportJobs.get(String(jobId || '').trim());
  return job ? cloneJobSnapshot(job) : null;
}

export function listSfxImportJobs(): SfxImportJob[] {
  const out: SfxImportJob[] = [];
  for (let i = sfxImportJobOrder.length - 1; i >= 0; i--) {
    const job = sfxImportJobs.get(sfxImportJobOrder[i]);
    if (job) out.push(cloneJobSnapshot(job));
  }
  return out;
}

export function buildSfxBootstrapStatusSnapshot(): SfxBootstrapStatus | null {
  const active = getActiveSfxImportJob();
  const target = active ?? (() => {
    const latest = getLatestSfxImportJob();
    return latest && latest.status === 'failed' ? latest : null;
  })();
  if (!target) return null;

  const isRunning = ACTIVE_JOB_STATUSES.has(target.status);
  return {
    active: isRunning,
    jobId: target.id,
    label: target.label,
    status: target.status,
    processedFiles: target.processedFiles,
    totalFiles: target.totalFiles,
    uploadedCount: target.uploadedCount,
    skippedCount: target.skippedCount,
    failedCount: target.failedCount,
    ...(target.currentFile ? { currentFile: target.currentFile } : {}),
    ...(target.error ? { error: target.error } : {}),
    ...(target.lastError ? { lastError: target.lastError } : {}),
    ...(Array.isArray(target.sampleErrors) && target.sampleErrors.length > 0
      ? { sampleErrors: [...target.sampleErrors] }
      : {}),
    ...(target.batch
      ? {
          batch: {
            currentPackIndex: target.batch.currentPackIndex,
            totalPacks: target.batch.totalPacks,
            currentPackLabel: target.batch.currentPackLabel,
            completedPacks: [...target.batch.completedPacks],
            failedPacks: target.batch.failedPacks.map((f) => ({ ...f })),
          },
        }
      : {}),
  };
}

export function createSfxImportJob(params: {
  label: string;
  sourceName: string;
  licenseType: SfxLicenseType;
  totalFiles?: number;
  initialStatus?: SfxImportJob['status'];
  triggeredBy?: 'auto_bootstrap' | 'admin_manual';
  batch?: SfxImportBatchProgress;
}): SfxImportJob {
  const id = `sfxjob_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const job: SfxImportJob = {
    id,
    status: params.initialStatus ?? 'queued',
    label: String(params.label || 'SFX Pack Import').trim().slice(0, 140),
    sourceName: String(params.sourceName || 'Custom Pack').trim().slice(0, 100),
    licenseType: params.licenseType === 'original' ? 'original' : 'cc0',
    totalFiles: Math.max(0, Math.round(params.totalFiles ?? 0)),
    processedFiles: 0,
    uploadedCount: 0,
    skippedCount: 0,
    failedCount: 0,
    sampleErrors: [],
    startedAt: new Date().toISOString(),
    ...(params.triggeredBy ? { triggeredBy: params.triggeredBy } : {}),
    ...(params.batch ? { batch: params.batch } : {}),
  };

  sfxImportJobs.set(id, job);
  sfxImportJobOrder.push(id);
  while (sfxImportJobOrder.length > MAX_RETAINED_IMPORT_JOBS) {
    const oldest = sfxImportJobOrder.shift();
    if (oldest) sfxImportJobs.delete(oldest);
  }
  return job;
}

function updateSfxImportJob(jobId: string, patch: Partial<SfxImportJob>): SfxImportJob | null {
  const existing = sfxImportJobs.get(jobId);
  if (!existing) return null;
  Object.assign(existing, patch);
  return existing;
}

export function resetSfxImportJobsForTests(): void {
  sfxImportJobs.clear();
  sfxImportJobOrder.length = 0;
  autoBootstrapAttempted = false;
  autoBootstrapInFlight = false;
}

// ============================================================================
// ENVIRONMENT & STORAGE READINESS CHECK (`getSfxStorageReadiness`)
// ============================================================================

export interface SfxStorageReadiness {
  ready: boolean;
  missing: string[];
}

/**
 * Checks whether both Supabase DB (`public.sfx_library`) and Cloudflare R2 storage
 * are configured. Returns ONLY missing env var NAMES — never secret values.
 */
export async function getSfxStorageReadiness(options: {
  env?: NodeJS.ProcessEnv;
  supabaseClient?: SupabaseClient | null;
  skipDbPing?: boolean;
} = {}): Promise<SfxStorageReadiness> {
  const env = options.env ?? process.env;
  const missing: string[] = [];

  // 1. Check Supabase DB configuration
  let supabase: SupabaseClient | null = options.supabaseClient ?? null;
  if (!supabase) {
    const sbUrl = (env.SUPABASE_URL || '').trim();
    const sbSecret = (env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    if (!sbUrl) missing.push('SUPABASE_URL');
    if (!sbSecret) missing.push('SUPABASE_SECRET_KEY');
    if (sbUrl && sbSecret) {
      supabase = getSfxSupabaseAdminClient(env);
    }
  }

  // 2. Check Cloudflare R2 configuration (Worker bridge OR S3 credentials)
  const r2Cfg = getR2Config(env);
  if (!r2Cfg.configured) {
    if (r2Cfg.uploadWorkerUrl && !r2Cfg.uploadSecret) {
      missing.push('R2_UPLOAD_SECRET');
    } else if (!r2Cfg.uploadWorkerUrl && r2Cfg.uploadSecret) {
      missing.push('R2_UPLOAD_WORKER_URL');
    } else if (r2Cfg.accessKeyId || r2Cfg.secretAccessKey) {
      if (!r2Cfg.accessKeyId) missing.push('R2_ACCESS_KEY_ID');
      if (!r2Cfg.secretAccessKey) missing.push('R2_SECRET_ACCESS_KEY');
      if (!r2Cfg.bucketName) missing.push('R2_BUCKET_NAME');
    } else {
      missing.push('R2_UPLOAD_WORKER_URL', 'R2_UPLOAD_SECRET');
    }
  }

  // 3. Lightweight reachability ping on public.sfx_library when Supabase client exists
  if (supabase && !options.skipDbPing) {
    try {
      const { error } = await supabase.from('sfx_library').select('id').limit(1);
      if (error) {
        missing.push('SUPABASE_SFX_LIBRARY_TABLE');
      }
    } catch {
      missing.push('SUPABASE_SFX_LIBRARY_TABLE');
    }
  }

  return {
    ready: missing.length === 0,
    missing: Array.from(new Set(missing)),
  };
}

// ============================================================================
// PURE METADATA, CATEGORY, TAG & WAV DURATION INFERENCE HELPERS
// ============================================================================

export function slugifySfxToken(raw: string, maxLen = 72): string {
  const cleaned = String(raw || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLen)
    .replace(/-+$/g, '');
  return cleaned || 'sound';
}

export function cleanSfxTitle(fileName: string): string {
  const base = path.basename(String(fileName || ''), path.extname(String(fileName || '')));
  const spaced = base
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
  if (!spaced) return 'Untitled Sound';
  return spaced
    .split(' ')
    .map((word) => {
      if (!word) return '';
      if (/^[0-9]+$/.test(word)) return word;
      if (word.length <= 3 && /^(ui|fx|sfx|sub|hit|pop|bpm|wav|mp3)$/i.test(word)) {
        return word.toUpperCase();
      }
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(' ')
    .slice(0, 120);
}

export function isValidSfxAudioPath(relativePath: string, fileName?: string): boolean {
  const normalized = String(relativePath || fileName || '')
    .replace(/\\/g, '/')
    .trim();
  if (!normalized || normalized.endsWith('/')) return false;

  const segments = normalized.split('/').filter(Boolean);
  if (segments.length === 0) return false;

  for (const seg of segments) {
    if (seg === '__MACOSX' || seg === '..' || seg.startsWith('._') || seg.startsWith('.')) {
      return false;
    }
  }

  const base = segments[segments.length - 1];
  const ext = path.extname(base).toLowerCase();
  return ALLOWED_SFX_EXTENSIONS.has(ext);
}

export function normalizeSfxCategoryOverride(raw?: string | null): SfxCategoryId | null {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase();
  if (!cleaned || cleaned === 'auto' || cleaned === 'auto-detect') return null;
  if (SFX_CATEGORY_ID_SET.has(cleaned)) {
    return cleaned as SfxCategoryId;
  }
  return null;
}

export function inferSfxCategory(
  relativePath: string,
  fileName: string,
  categoryOverride?: string | null
): SfxCategoryId {
  const forced = normalizeSfxCategoryOverride(categoryOverride);
  if (forced) return forced;

  const combined = `${relativePath || ''} ${fileName || ''}`.toLowerCase();

  // Order carefully so specific sound mechanics match cleanly
  if (/\b(riser|build|uplift|ascend|tension|reverse.?cymbal)\b|riser|uplift/.test(combined)) {
    return 'risers';
  }
  if (/\b(whoosh|woosh|swoosh|swish|sweep|whip|flyby|passby|air.?cut)\b|whoosh|swoosh|sweep/.test(combined)) {
    return 'whooshes';
  }
  if (/\b(impact|hit|slam|boom|punch|thud|drop|sub|bass.?drop|crash|smash|stomp)\b|impact|slam|thud/.test(combined)) {
    return 'impacts';
  }
  if (/\b(glitch|static|tape|vinyl|distort|stutter|buzz|noise|crackle|radio|tv.?static|rewind)\b|glitch|static|tape/.test(combined)) {
    return 'glitches';
  }
  if (/\b(scratch|transition|cut|bridge|stinger|warp|zoom|slide)\b|scratch|transition/.test(combined)) {
    return 'transitions';
  }
  if (/\b(bell|chime|ding|sparkle|twinkle|coin|ping|tada|success|alert|accent|pluck)\b|bell|chime|ding/.test(combined)) {
    return 'accents';
  }
  if (/\b(click|pop|ui|interface|notif|notification|tap|tick|toggle|switch|button|hover|scroll|select|confirm|menu|beep|blip|bubble)\b|click|pop|notif/.test(combined)) {
    return 'ui_clicks';
  }
  if (/\b(shutter|camera|type|typing|key|keyboard|footstep|step|door|foley|paper|page|applause|clap|glass|pour|coffee|cloth|zipper|knock|pen|write|chair|water|splash|wood|metal)\b|shutter|camera|footstep|foley|door/.test(combined)) {
    return 'foley';
  }
  if (/\b(room|ambien|ambience|ambient|rain|wind|drone|hum|pad|forest|city|cafe|ocean|waves|crowd|nature|atmosphere|bed)\b|ambien|rain|drone/.test(combined)) {
    return 'ambience';
  }
  if (/\b(swell|cinematic|braam|orchestra|horn|epic|trailer|dramatic|thriller|movie|score)\b|swell|cinematic/.test(combined)) {
    return 'cinematic';
  }

  return 'accents';
}

const TAG_STOPWORDS = new Set([
  'sfx',
  'sound',
  'sounds',
  'audio',
  'pack',
  'kit',
  'wav',
  'mp3',
  'ogg',
  'main',
  'master',
  'samples',
  'assets',
  'files',
  'free',
  'cc0',
  'the',
  'and',
  'for',
  'with',
  'from',
]);

export function extractSfxTags(
  relativePath: string,
  fileName: string,
  category: SfxCategoryId
): string[] {
  const noExt = String(relativePath || fileName || '')
    .replace(/\\/g, '/')
    .replace(/\.[a-z0-9]+$/i, '');

  const segments = noExt.split('/').filter(Boolean);
  // Skip top-level GitHub archive root (e.g. "sfx-kit-main") if multiple segments exist
  const relevantSegments = segments.length > 1 ? segments.slice(1) : segments;

  const tokens = relevantSegments
    .join(' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((tok) => tok.length >= 2 && tok.length <= 28 && !/^\d+$/.test(tok) && !TAG_STOPWORDS.has(tok));

  const deduped = new Set<string>([category.replace(/_/g, ' ')]);
  for (const tok of tokens) {
    deduped.add(tok);
    if (deduped.size >= 10) break;
  }
  return Array.from(deduped).slice(0, 10);
}

// ============================================================================
// DETERMINISTIC AUDIO INTEGRITY VALIDATOR & 16-BIT PCM WAV NORMALIZER
// ============================================================================

export const SFX_MIN_WAV_DURATION_MS = 50;
export const SFX_MIN_WAV_PEAK_AMPLITUDE = 0.002;
export const SFX_QUIET_PEAK_THRESHOLD = 0.5;
export const SFX_TARGET_NORMALIZED_PEAK = 0.89; // ~ -1 dBFS
export const SFX_MIN_COMPRESSED_AUDIO_BYTES = 512;

export type AudioIntegrityVerdict = 'HEALTHY' | 'CORRUPTED / SILENT';

export interface AudioInspectionResult {
  validHeader: boolean;
  format: string;
  audioFormatCode: number | null;
  bitsPerSample: number | null;
  sampleRate: number | null;
  channels: number | null;
  durationMs: number | null;
  dataOffset: number | null;
  dataSize: number | null;
  hasExtraChunks: boolean;
  peakAmplitude: number | null;
  verdict: AudioIntegrityVerdict;
  detail?: string;
}

export interface PrepareAudioBufferResult {
  ok: boolean;
  buffer: Buffer;
  durationMs: number | null;
  converted: boolean;
  normalized: boolean;
  reason?: string;
  inspection: AudioInspectionResult;
}

/**
 * Encodes interleaved floating-point samples in [-1, 1] into a clean, universal
 * 44-byte-header 16-bit signed little-endian PCM WAV (preserving sampleRate & channels).
 */
export function encodePcm16Wav(
  interleavedSamples: Float32Array,
  sampleRate = 44100,
  channels = 1
): Buffer {
  const safeChannels = Math.max(1, Math.min(8, Math.round(channels) || 1));
  const safeSampleRate = Math.max(8000, Math.min(192000, Math.round(sampleRate) || 44100));
  const numSamples = interleavedSamples.length;
  const blockAlign = safeChannels * 2;
  const byteRate = safeSampleRate * blockAlign;
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write('RIFF', 0, 4, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 4, 'ascii');
  buf.write('fmt ', 12, 4, 'ascii');
  buf.writeUInt32LE(16, 16); // Standard PCM fmt chunk size
  buf.writeUInt16LE(1, 20); // AudioFormat = 1 (PCM)
  buf.writeUInt16LE(safeChannels, 22);
  buf.writeUInt32LE(safeSampleRate, 24);
  buf.writeUInt32LE(byteRate, 28);
  buf.writeUInt16LE(blockAlign, 32);
  buf.writeUInt16LE(16, 34); // BitsPerSample = 16
  buf.write('data', 36, 4, 'ascii');
  buf.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i++) {
    const raw = interleavedSamples[i];
    const clamped = Number.isFinite(raw) ? Math.max(-1, Math.min(1, raw)) : 0;
    const intVal = Math.max(-32768, Math.min(32767, Math.round(clamped * 32767)));
    buf.writeInt16LE(intVal, 44 + i * 2);
  }
  return buf;
}

/**
 * Fast binary magic-header verification for WAV, MP3, and OGG buffers.
 * Rejects text/JSON/HTML/Git-LFS pointers disguised with audio extensions.
 */
export function hasValidAudioMagicBytes(buffer: Buffer | null | undefined, extHint?: string | null): boolean {
  if (!buffer || buffer.length < 4) return false;
  const ext = String(extHint || '')
    .trim()
    .replace(/^\./, '')
    .toLowerCase();

  const isWavMagic =
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WAVE';

  const isOggMagic = buffer.length >= 4 && buffer.toString('ascii', 0, 4) === 'OggS';

  const isMp3Magic = (() => {
    if (buffer.length >= 3 && buffer.toString('ascii', 0, 3) === 'ID3') return true;
    // Allow up to 64 leading zero-padding bytes before first MPEG frame sync (0xFF 0xE0 mask)
    const scanLimit = Math.min(buffer.length - 1, 64);
    for (let i = 0; i < scanLimit; i++) {
      const b0 = buffer[i];
      if (b0 === 0x00) continue;
      const b1 = buffer[i + 1];
      const hasSync = b0 === 0xff && (b1 & 0xe0) === 0xe0;
      const validVersion = (b1 & 0x18) !== 0x08;
      const validLayer = (b1 & 0x06) !== 0x00;
      return hasSync && validVersion && validLayer;
    }
    return false;
  })();

  if (ext === 'wav') return isWavMagic;
  if (ext === 'mp3' || ext === 'mpeg') return isMp3Magic;
  if (ext === 'ogg') return isOggMagic;

  return isWavMagic || isMp3Magic || isOggMagic;
}

interface ParsedWavInternal {
  validHeader: boolean;
  audioFormatCode: number | null;
  effectiveFormatCode: number | null; // 1 = PCM, 3 = IEEE Float
  formatLabel: string;
  channels: number | null;
  sampleRate: number | null;
  bitsPerSample: number | null;
  blockAlign: number | null;
  dataOffset: number | null;
  dataSize: number | null;
  hasExtraChunks: boolean;
  durationMs: number | null;
  peakAmplitude: number | null;
  samples: Float32Array | null;
  detail?: string;
}

function parseAndDecodeWav(buffer: Buffer, decodeSamples: boolean): ParsedWavInternal {
  const invalid = (detail: string, partial: Partial<ParsedWavInternal> = {}): ParsedWavInternal => ({
    validHeader: false,
    audioFormatCode: null,
    effectiveFormatCode: null,
    formatLabel: 'Invalid WAV',
    channels: null,
    sampleRate: null,
    bitsPerSample: null,
    blockAlign: null,
    dataOffset: null,
    dataSize: null,
    hasExtraChunks: false,
    durationMs: null,
    peakAmplitude: null,
    samples: null,
    detail,
    ...partial,
  });

  if (!buffer || buffer.length < 44) {
    return invalid('Buffer too small to contain a valid RIFF/WAVE header.');
  }

  // Detect Git-LFS pointer text files disguised with .wav extension
  if (buffer.subarray(0, 32).toString('utf8').startsWith('version https://git-lfs')) {
    return invalid('File is a Git LFS text pointer rather than real WAV audio.');
  }

  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    return invalid('Missing RIFF/WAVE magic header.');
  }

  let offset = 12;
  let foundFmt = false;
  let foundData = false;
  let hasExtraChunks = false;

  let audioFormatCode = 0;
  let effectiveFormatCode = 0;
  let channels = 0;
  let sampleRate = 0;
  let blockAlign = 0;
  let bitsPerSample = 0;
  let dataOffset = 0;
  let dataSize = 0;

  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString('ascii', offset, offset + 4);
    const rawChunkSize = buffer.readUInt32LE(offset + 4);
    const chunkStart = offset + 8;
    const available = Math.max(0, buffer.length - chunkStart);
    const clampedChunkSize = Math.min(rawChunkSize, available);

    if (chunkId === 'fmt ') {
      if (clampedChunkSize < 16) {
        return invalid('Truncated WAV fmt chunk.');
      }
      foundFmt = true;
      audioFormatCode = buffer.readUInt16LE(chunkStart);
      channels = buffer.readUInt16LE(chunkStart + 2);
      sampleRate = buffer.readUInt32LE(chunkStart + 4);
      blockAlign = buffer.readUInt16LE(chunkStart + 12);
      bitsPerSample = buffer.readUInt16LE(chunkStart + 14);
      effectiveFormatCode = audioFormatCode;

      if (audioFormatCode === 0xfffe && clampedChunkSize >= 40) {
        // WAVE_FORMAT_EXTENSIBLE: SubFormat GUID first 2 bytes at offset +24
        effectiveFormatCode = buffer.readUInt16LE(chunkStart + 24);
      }
      if (rawChunkSize !== 16 || offset !== 12) {
        hasExtraChunks = true;
      }
    } else if (chunkId === 'data') {
      foundData = true;
      dataOffset = chunkStart;
      dataSize = clampedChunkSize;
      if (dataOffset !== 44) {
        hasExtraChunks = true;
      }
      if (foundFmt) break;
    } else {
      // JUNK, LIST, bext, fact, iXML, cue, smpl, etc.
      hasExtraChunks = true;
    }

    const padded = rawChunkSize + (rawChunkSize % 2);
    if (padded <= 0 || chunkStart + padded > buffer.length + 1) {
      break;
    }
    offset = chunkStart + padded;
  }

  if (!foundFmt) {
    return invalid('WAV file is missing a fmt chunk.');
  }
  if (!foundData || dataSize <= 0) {
    return invalid('WAV file has an empty or missing data chunk.', {
      validHeader: true,
      audioFormatCode,
      effectiveFormatCode,
      channels,
      sampleRate,
      bitsPerSample,
      blockAlign,
      dataOffset,
      dataSize: 0,
      hasExtraChunks,
    });
  }

  const formatLabel =
    audioFormatCode === 0xfffe
      ? `WAVE_FORMAT_EXTENSIBLE (${effectiveFormatCode === 3 ? 'Float' : effectiveFormatCode === 1 ? 'PCM' : `0x${effectiveFormatCode.toString(16)}`})`
      : audioFormatCode === 1
        ? 'PCM'
        : audioFormatCode === 3
          ? 'IEEE Float'
          : `Format 0x${audioFormatCode.toString(16)}`;

  if (channels < 1 || channels > 8 || sampleRate < 8000 || sampleRate > 192000) {
    return invalid(`Unsupported WAV geometry (${channels}ch @ ${sampleRate}Hz).`, {
      validHeader: true,
      audioFormatCode,
      effectiveFormatCode,
      formatLabel,
      channels,
      sampleRate,
      bitsPerSample,
      blockAlign,
      dataOffset,
      dataSize,
      hasExtraChunks,
    });
  }

  const supportedPcm = effectiveFormatCode === 1 && (bitsPerSample === 8 || bitsPerSample === 16 || bitsPerSample === 24 || bitsPerSample === 32);
  const supportedFloat = effectiveFormatCode === 3 && bitsPerSample === 32;
  if (!supportedPcm && !supportedFloat) {
    return invalid(`Unsupported WAV codec: ${formatLabel} ${bitsPerSample}-bit.`, {
      validHeader: true,
      audioFormatCode,
      effectiveFormatCode,
      formatLabel,
      channels,
      sampleRate,
      bitsPerSample,
      blockAlign,
      dataOffset,
      dataSize,
      hasExtraChunks,
    });
  }

  const bytesPerSample = bitsPerSample / 8;
  const effectiveBlockAlign = blockAlign >= channels * bytesPerSample ? blockAlign : channels * bytesPerSample;
  const frameCount = Math.floor(dataSize / effectiveBlockAlign);
  const durationMs = frameCount > 0 ? Math.round((frameCount / sampleRate) * 1000) : 0;

  if (frameCount <= 0 || durationMs <= 0) {
    return invalid('WAV data chunk contains zero playable frames.', {
      validHeader: true,
      audioFormatCode,
      effectiveFormatCode,
      formatLabel,
      channels,
      sampleRate,
      bitsPerSample,
      blockAlign: effectiveBlockAlign,
      dataOffset,
      dataSize,
      hasExtraChunks,
      durationMs: 0,
      peakAmplitude: 0,
    });
  }

  const totalSamples = frameCount * channels;
  const decoded = decodeSamples ? new Float32Array(totalSamples) : null;
  let peak = 0;

  let outIdx = 0;
  for (let frame = 0; frame < frameCount; frame++) {
    const frameStart = dataOffset + frame * effectiveBlockAlign;
    for (let ch = 0; ch < channels; ch++) {
      const pos = frameStart + ch * bytesPerSample;
      if (pos + bytesPerSample > buffer.length) break;

      let sample = 0;
      if (effectiveFormatCode === 1) {
        if (bitsPerSample === 8) {
          sample = (buffer[pos] - 128) / 128;
        } else if (bitsPerSample === 16) {
          sample = buffer.readInt16LE(pos) / 32768;
        } else if (bitsPerSample === 24) {
          let raw = buffer[pos] | (buffer[pos + 1] << 8) | (buffer[pos + 2] << 16);
          if (raw & 0x800000) raw |= ~0xffffff;
          sample = raw / 8388608;
        } else if (bitsPerSample === 32) {
          sample = buffer.readInt32LE(pos) / 2147483648;
        }
      } else if (effectiveFormatCode === 3 && bitsPerSample === 32) {
        const f = buffer.readFloatLE(pos);
        sample = Number.isFinite(f) ? Math.max(-1, Math.min(1, f)) : 0;
      }

      const abs = Math.abs(sample);
      if (abs > peak) peak = abs;
      if (decoded) {
        decoded[outIdx] = sample;
      }
      outIdx++;
    }
  }

  const roundedPeak = Number(Math.min(1, peak).toFixed(4));
  return {
    validHeader: true,
    audioFormatCode,
    effectiveFormatCode,
    formatLabel,
    channels,
    sampleRate,
    bitsPerSample,
    blockAlign: effectiveBlockAlign,
    dataOffset,
    dataSize,
    hasExtraChunks,
    durationMs,
    peakAmplitude: roundedPeak,
    samples: decoded,
  };
}

/**
 * Read-only audio integrity inspection for WAV, MP3, and OGG buffers.
 * Used both before R2 upload and by the admin `/api/admin/sfx/inspect-sample` diagnostic tool.
 */
export function inspectAudioBuffer(buffer: Buffer, extInput: string): AudioInspectionResult {
  const ext = String(extInput || '')
    .trim()
    .replace(/^\./, '')
    .toLowerCase();

  if (ext === 'wav') {
    const parsed = parseAndDecodeWav(buffer, false);
    const isHealthy =
      parsed.validHeader &&
      !parsed.detail &&
      (parsed.dataSize ?? 0) > 0 &&
      (parsed.durationMs ?? 0) >= SFX_MIN_WAV_DURATION_MS &&
      (parsed.peakAmplitude ?? 0) >= SFX_MIN_WAV_PEAK_AMPLITUDE;

    let detail = parsed.detail;
    if (!detail && !isHealthy) {
      if ((parsed.durationMs ?? 0) < SFX_MIN_WAV_DURATION_MS) {
        detail = `WAV duration too short (${parsed.durationMs ?? 0}ms < ${SFX_MIN_WAV_DURATION_MS}ms).`;
      } else if ((parsed.peakAmplitude ?? 0) < SFX_MIN_WAV_PEAK_AMPLITUDE) {
        detail = `WAV audio is silent (peak amplitude ${parsed.peakAmplitude ?? 0}).`;
      }
    }

    return {
      validHeader: parsed.validHeader,
      format: parsed.formatLabel,
      audioFormatCode: parsed.audioFormatCode,
      bitsPerSample: parsed.bitsPerSample,
      sampleRate: parsed.sampleRate,
      channels: parsed.channels,
      durationMs: parsed.durationMs,
      dataOffset: parsed.dataOffset,
      dataSize: parsed.dataSize,
      hasExtraChunks: parsed.hasExtraChunks,
      peakAmplitude: parsed.peakAmplitude,
      verdict: isHealthy ? 'HEALTHY' : 'CORRUPTED / SILENT',
      ...(detail ? { detail } : {}),
    };
  }

  if (ext === 'mp3' || ext === 'mpeg' || ext === 'ogg') {
    const validMagic = hasValidAudioMagicBytes(buffer, ext);
    const meetsMinSize = Boolean(buffer && buffer.length > SFX_MIN_COMPRESSED_AUDIO_BYTES);
    const isHealthy = validMagic && meetsMinSize;
    const format = ext === 'ogg' ? 'OGG' : 'MP3';
    const detail = !validMagic
      ? `Invalid ${format} magic header (possible HTML/JSON/Git-LFS pointer).`
      : !meetsMinSize
        ? `${format} file is suspiciously small (${buffer?.length ?? 0} bytes <= ${SFX_MIN_COMPRESSED_AUDIO_BYTES}).`
        : undefined;

    return {
      validHeader: validMagic,
      format,
      audioFormatCode: null,
      bitsPerSample: null,
      sampleRate: null,
      channels: null,
      durationMs: null,
      dataOffset: null,
      dataSize: buffer ? buffer.length : 0,
      hasExtraChunks: false,
      peakAmplitude: null,
      verdict: isHealthy ? 'HEALTHY' : 'CORRUPTED / SILENT',
      ...(detail ? { detail } : {}),
    };
  }

  return {
    validHeader: false,
    format: ext.toUpperCase() || 'UNKNOWN',
    audioFormatCode: null,
    bitsPerSample: null,
    sampleRate: null,
    channels: null,
    durationMs: null,
    dataOffset: null,
    dataSize: buffer ? buffer.length : 0,
    hasExtraChunks: false,
    peakAmplitude: null,
    verdict: 'CORRUPTED / SILENT',
    detail: `Unsupported audio extension "${ext || 'unknown'}".`,
  };
}

/**
 * Deterministic pre-upload audio validator & WAV normalizer.
 * - WAV: walks all RIFF chunks, rejects corrupt/silent/short files, and converts 24-bit,
 *   32-bit float, WAVE_FORMAT_EXTENSIBLE, extra-metadata-chunk, or quiet (<0.5 peak) WAVs
 *   into universal 44-byte-header 16-bit signed PCM WAV normalized to -1 dBFS (~0.89 peak).
 * - MP3 / OGG: verifies valid magic header and minimum >512-byte payload size.
 */
export function inspectAndPrepareAudioBuffer(buffer: Buffer, extInput: string): PrepareAudioBufferResult {
  const ext = String(extInput || '')
    .trim()
    .replace(/^\./, '')
    .toLowerCase();

  if (ext === 'wav') {
    const parsed = parseAndDecodeWav(buffer, true);
    const baseInspection: AudioInspectionResult = {
      validHeader: parsed.validHeader,
      format: parsed.formatLabel,
      audioFormatCode: parsed.audioFormatCode,
      bitsPerSample: parsed.bitsPerSample,
      sampleRate: parsed.sampleRate,
      channels: parsed.channels,
      durationMs: parsed.durationMs,
      dataOffset: parsed.dataOffset,
      dataSize: parsed.dataSize,
      hasExtraChunks: parsed.hasExtraChunks,
      peakAmplitude: parsed.peakAmplitude,
      verdict: 'CORRUPTED / SILENT',
      ...(parsed.detail ? { detail: parsed.detail } : {}),
    };

    if (
      !parsed.validHeader ||
      parsed.detail ||
      !parsed.samples ||
      !parsed.sampleRate ||
      !parsed.channels ||
      (parsed.dataSize ?? 0) <= 0 ||
      (parsed.durationMs ?? 0) < SFX_MIN_WAV_DURATION_MS ||
      (parsed.peakAmplitude ?? 0) < SFX_MIN_WAV_PEAK_AMPLITUDE
    ) {
      if (!baseInspection.detail) {
        baseInspection.detail =
          (parsed.durationMs ?? 0) < SFX_MIN_WAV_DURATION_MS
            ? `WAV duration below ${SFX_MIN_WAV_DURATION_MS}ms (${parsed.durationMs ?? 0}ms).`
            : `WAV peak amplitude below silence threshold (${parsed.peakAmplitude ?? 0}).`;
      }
      return {
        ok: false,
        buffer,
        durationMs: parsed.durationMs,
        converted: false,
        normalized: false,
        reason: 'corrupt_or_silent_wav',
        inspection: baseInspection,
      };
    }

    const peak = parsed.peakAmplitude ?? 0;
    const needsNormalization = peak > 0 && peak < SFX_QUIET_PEAK_THRESHOLD;
    const needsPcm16Transcode =
      parsed.audioFormatCode !== 1 ||
      parsed.effectiveFormatCode !== 1 ||
      parsed.bitsPerSample !== 16 ||
      parsed.hasExtraChunks ||
      parsed.dataOffset !== 44;

    if (needsPcm16Transcode || needsNormalization) {
      const outSamples = parsed.samples;
      let finalPeak = peak;
      if (needsNormalization) {
        const gain = SFX_TARGET_NORMALIZED_PEAK / peak;
        let nextPeak = 0;
        for (let i = 0; i < outSamples.length; i++) {
          const scaled = Math.max(-1, Math.min(1, outSamples[i] * gain));
          outSamples[i] = scaled;
          const abs = Math.abs(scaled);
          if (abs > nextPeak) nextPeak = abs;
        }
        finalPeak = Number(Math.min(1, nextPeak).toFixed(4));
      }

      const cleanBuf = encodePcm16Wav(outSamples, parsed.sampleRate, parsed.channels);
      return {
        ok: true,
        buffer: cleanBuf,
        durationMs: parsed.durationMs,
        converted: needsPcm16Transcode,
        normalized: needsNormalization,
        inspection: {
          validHeader: true,
          format: 'PCM',
          audioFormatCode: 1,
          bitsPerSample: 16,
          sampleRate: parsed.sampleRate,
          channels: parsed.channels,
          durationMs: parsed.durationMs,
          dataOffset: 44,
          dataSize: cleanBuf.length - 44,
          hasExtraChunks: false,
          peakAmplitude: finalPeak,
          verdict: 'HEALTHY',
        },
      };
    }

    return {
      ok: true,
      buffer,
      durationMs: parsed.durationMs,
      converted: false,
      normalized: false,
      inspection: {
        ...baseInspection,
        verdict: 'HEALTHY',
      },
    };
  }

  const inspection = inspectAudioBuffer(buffer, ext);
  if (inspection.verdict !== 'HEALTHY') {
    return {
      ok: false,
      buffer,
      durationMs: null,
      converted: false,
      normalized: false,
      reason: 'corrupt_or_invalid_audio',
      inspection,
    };
  }

  return {
    ok: true,
    buffer,
    durationMs: null,
    converted: false,
    normalized: false,
    inspection,
  };
}

/**
 * Safely parses duration in milliseconds from a RIFF/WAVE header buffer.
 * Dynamically walks all RIFF chunks (JUNK, LIST, bext, fmt, data, etc.).
 * Returns null if the buffer is not a valid WAV or header is truncated.
 */
export function parseWavDurationMs(buffer: Buffer): number | null {
  try {
    const parsed = parseAndDecodeWav(buffer, false);
    if (parsed.durationMs !== null && parsed.durationMs > 0 && parsed.durationMs < 3_600_000) {
      return parsed.durationMs;
    }
    return null;
  } catch {
    return null;
  }
}

export function normalizeGitHubOrZipUrlCandidates(rawUrl: string): string[] {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return [];
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return [];
    const host = parsed.hostname.toLowerCase();
    const cleanPath = parsed.pathname.replace(/\/+$/, '');

    // Direct GitHub repo URL: https://github.com/owner/repo (or .git)
    if (host === 'github.com' || host === 'www.github.com') {
      const repoMatch = cleanPath.match(/^\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?$/);
      if (repoMatch) {
        const [, owner, repo] = repoMatch;
        return [
          `https://github.com/${owner}/${repo}/archive/refs/heads/main.zip`,
          `https://github.com/${owner}/${repo}/archive/refs/heads/master.zip`,
        ];
      }
      // GitHub tree branch URL: https://github.com/owner/repo/tree/branch
      const treeMatch = cleanPath.match(/^\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)\/tree\/([^/]+)$/);
      if (treeMatch) {
        const [, owner, repo, branch] = treeMatch;
        return [`https://github.com/${owner}/${repo}/archive/refs/heads/${encodeURIComponent(branch)}.zip`];
      }
    }
    return [parsed.toString()];
  } catch {
    return [];
  }
}

// ============================================================================
// CLOUDFLARE R2 AUDIO BUFFER UPLOADER (REUSES r2Media.ts CONFIG/HELPERS)
// ============================================================================

export interface UploadSfxR2Result {
  ok: boolean;
  r2Key: string;
  publicUrl: string | null;
  mode: R2UploadMode;
  error: string | null;
}

export async function uploadSfxBufferToR2(params: {
  r2Key: string;
  buffer: Buffer;
  contentType: string;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
}): Promise<UploadSfxR2Result> {
  const env = params.env ?? process.env;
  const cfg = getR2Config(env);
  const safeKey = sanitizeR2Key(params.r2Key);
  const publicUrl = buildR2PublicUrl(safeKey, env);
  const keyExt = path.extname(safeKey).toLowerCase();
  const effectiveContentType =
    ALLOWED_SFX_EXTENSIONS.has(keyExt) &&
    (!params.contentType ||
      params.contentType === 'application/octet-stream' ||
      !params.contentType.startsWith('audio/'))
      ? resolveSfxAudioMimeType(keyExt, safeKey).mimeType
      : params.contentType;

  // 1. Primary: Cloudflare Worker R2 Bridge
  if (cfg.workerConfigured) {
    const fetchFn = params.fetchImpl ?? fetch;
    const sendPut = async (baseUrl: string, secret: string) => {
      const targetUrl = buildR2WorkerUploadUrl(baseUrl, safeKey);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 30_000);
      try {
        const resp = await fetchFn(targetUrl, {
          method: 'PUT',
          headers: {
            'x-upload-secret': secret,
            'content-type': effectiveContentType,
            'cache-control': IMMUTABLE_SFX_CACHE_CONTROL,
          },
          body: new Uint8Array(params.buffer),
          signal: controller.signal,
        });
        if (resp.ok) {
          return { ok: true as const, status: resp.status, error: null };
        }
        const errText = (await resp.text().catch(() => '')).trim().slice(0, 200);
        return {
          ok: false as const,
          status: resp.status,
          error: `R2 Worker returned HTTP ${resp.status}${errText ? `: ${errText}` : ''}`,
        };
      } catch (err) {
        return {
          ok: false as const,
          status: 0,
          error: err instanceof Error ? err.message : String(err || 'R2 Worker upload failed'),
        };
      } finally {
        clearTimeout(timer);
      }
    };

    let attempt = await sendPut(cfg.uploadWorkerUrl, cfg.uploadSecret);
    if (!attempt.ok && attempt.status === 401 && env === process.env) {
      const dopplerSecret = (getDopplerSecret('R2_UPLOAD_SECRET') || '').trim();
      const dopplerUrl = (getDopplerSecret('R2_UPLOAD_WORKER_URL') || '').trim().replace(/\/+$/, '');
      const hasDifferentSecret = Boolean(dopplerSecret && dopplerSecret !== cfg.uploadSecret);
      const hasDifferentUrl = Boolean(dopplerUrl && dopplerUrl !== cfg.uploadWorkerUrl);
      if (hasDifferentSecret || hasDifferentUrl) {
        attempt = await sendPut(dopplerUrl || cfg.uploadWorkerUrl, dopplerSecret || cfg.uploadSecret);
        if (attempt.ok) {
          if (dopplerSecret) process.env.R2_UPLOAD_SECRET = dopplerSecret;
          if (dopplerUrl) process.env.R2_UPLOAD_WORKER_URL = dopplerUrl;
        }
      }
    }

    if (attempt.ok) {
      return {
        ok: true,
        r2Key: safeKey,
        publicUrl,
        mode: 'worker',
        error: null,
      };
    }

    // If Worker bridge fails (e.g. prefix restriction or 401/403) and S3 creds are also configured, try S3 fallback
    if (cfg.s3Configured && !getR2TlsCircuitStatus(cfg.endpoint, env).tripped) {
      const s3Client = getR2S3Client(env);
      if (s3Client) {
        try {
          await s3Client.send(
            new PutObjectCommand({
              Bucket: cfg.bucketName,
              Key: safeKey,
              Body: params.buffer,
              ContentType: effectiveContentType,
              CacheControl: IMMUTABLE_SFX_CACHE_CONTROL,
            })
          );
          return {
            ok: true,
            r2Key: safeKey,
            publicUrl,
            mode: 's3',
            error: null,
          };
        } catch (s3Err) {
          const details = formatR2ErrorDetails(s3Err, cfg.bucketName);
          return {
            ok: false,
            r2Key: safeKey,
            publicUrl: null,
            mode: 'worker',
            error: `${attempt.error || 'Worker upload failed'} (S3 fallback: ${details.formatted})`,
          };
        }
      }
    }

    return {
      ok: false,
      r2Key: safeKey,
      publicUrl: null,
      mode: 'worker',
      error: attempt.error,
    };
  }

  // 2. Fallback: Direct S3 API via getR2S3Client
  if (cfg.s3Configured) {
    const client = getR2S3Client(env);
    if (!client) {
      return {
        ok: false,
        r2Key: safeKey,
        publicUrl: null,
        mode: 's3',
        error: 'Cloudflare R2 S3 client is not configured.',
      };
    }
    try {
      await client.send(
        new PutObjectCommand({
          Bucket: cfg.bucketName,
          Key: safeKey,
          Body: params.buffer,
          ContentType: effectiveContentType,
          CacheControl: IMMUTABLE_SFX_CACHE_CONTROL,
        })
      );
      return {
        ok: true,
        r2Key: safeKey,
        publicUrl,
        mode: 's3',
        error: null,
      };
    } catch (err) {
      const details = formatR2ErrorDetails(err, cfg.bucketName);
      return {
        ok: false,
        r2Key: safeKey,
        publicUrl: null,
        mode: 's3',
        error: details.formatted,
      };
    }
  }

  return {
    ok: false,
    r2Key: safeKey,
    publicUrl: null,
    mode: cfg.mode,
    error: 'Cloudflare R2 is not configured (set R2_UPLOAD_WORKER_URL + R2_UPLOAD_SECRET or R2 S3 credentials).',
  };
}

// ============================================================================
// DETERMINISTIC 2-STEP SUPABASE CATALOG UPSERT (`public.sfx_library`)
// ============================================================================

export interface UpsertSfxCatalogInput {
  slug: string;
  title: string;
  category: SfxCategoryId;
  tags: string[];
  r2_key: string;
  public_url: string;
  file_format: string;
  file_size_bytes: number;
  duration_ms: number | null;
  source_name: string;
  source_url?: string | null;
  license_type: SfxLicenseType;
  is_active?: boolean;
}

const OPTIONAL_SFX_METADATA_COLUMNS = new Set([
  'file_format',
  'file_size_bytes',
  'source_url',
]);

function extractMissingSchemaColumn(err: { code?: string; message?: string } | null | undefined): string | null {
  if (!err?.message) return null;
  const match = err.message.match(/Could not find the ['"]([a-z0-9_]+)['"] column of ['"]sfx_library['"]/i);
  return match?.[1] || null;
}

function formatSupabaseWriteError(
  prefix: string,
  err: { code?: string; message?: string; details?: string; hint?: string } | null | undefined
): string {
  const codePart = err?.code ? ` [${err.code}]` : '';
  const msg = err?.message || 'Unknown database error';
  const detailPart = err?.details && err.details !== msg ? ` (${String(err.details).slice(0, 100)})` : '';
  const hintPart = err?.hint ? ` [hint: ${String(err.hint).slice(0, 80)}]` : '';
  return `${prefix}${codePart}: ${msg}${detailPart}${hintPart}`;
}

export async function upsertSfxCatalogRow(
  row: UpsertSfxCatalogInput,
  supabaseOverride?: SupabaseClient | null
): Promise<{ ok: boolean; row: SfxLibraryRow | null; error: string | null }> {
  const supabase = supabaseOverride ?? getSfxSupabaseAdminClient();
  if (!supabase) {
    return { ok: false, row: null, error: 'Supabase service_role client is not configured.' };
  }

  const normalizedFormat = String(row.file_format || 'wav')
    .replace(/^\./, '')
    .toLowerCase()
    .slice(0, 16) || 'wav';
  const normalizedDuration =
    row.duration_ms !== null && Number.isFinite(row.duration_ms)
      ? Math.max(0, Math.round(row.duration_ms))
      : null;

  // Strictly write ONLY canonical columns defined in public.sfx_library (never audio_url, file_ext, mime_type, or generated search_tsv)
  const payload: Record<string, unknown> = {
    slug: row.slug,
    title: row.title,
    category: row.category,
    tags: Array.isArray(row.tags) ? row.tags : [],
    duration_ms: normalizedDuration,
    file_format: normalizedFormat,
    file_size_bytes: Math.max(0, Math.round(row.file_size_bytes)),
    r2_key: row.r2_key,
    public_url: row.public_url,
    license_type: row.license_type,
    source_name: row.source_name,
    source_url: row.source_url ?? null,
    is_active: row.is_active ?? true,
  };

  // Step 1: Deterministic lookup by r2_key
  const { data: existing, error: findErr } = await supabase
    .from('sfx_library')
    .select('id')
    .eq('r2_key', String(payload.r2_key))
    .maybeSingle();

  if (findErr) {
    console.warn('[sfxCatalog] Lookup failed:', {
      code: findErr.code,
      message: findErr.message,
      details: findErr.details,
      hint: findErr.hint,
    });
    return { ok: false, row: null, error: formatSupabaseWriteError('Catalog lookup failed', findErr) };
  }

  // Step 2: Update existing or insert new row (auto-stripping optional columns on PGRST204 schema drift)
  const writePayload = { ...payload };
  for (let attempt = 0; attempt <= OPTIONAL_SFX_METADATA_COLUMNS.size; attempt++) {
    if (existing?.id) {
      const { data: updated, error: updErr } = await supabase
        .from('sfx_library')
        .update(writePayload)
        .eq('id', existing.id)
        .select('*')
        .single();
      if (!updErr) {
        invalidateSfxCatalogCache();
        return { ok: true, row: (updated as SfxLibraryRow) || null, error: null };
      }
      const missingCol = extractMissingSchemaColumn(updErr);
      if (missingCol && OPTIONAL_SFX_METADATA_COLUMNS.has(missingCol) && missingCol in writePayload) {
        delete writePayload[missingCol];
        continue;
      }
      console.warn('[sfxCatalog] Update failed:', {
        code: updErr.code,
        message: updErr.message,
        details: updErr.details,
        hint: updErr.hint,
      });
      return { ok: false, row: null, error: formatSupabaseWriteError('Catalog update failed', updErr) };
    }

    const { data: inserted, error: insErr } = await supabase
      .from('sfx_library')
      .insert(writePayload)
      .select('*')
      .single();
    if (!insErr) {
      invalidateSfxCatalogCache();
      return { ok: true, row: (inserted as SfxLibraryRow) || null, error: null };
    }
    const missingCol = extractMissingSchemaColumn(insErr);
    if (missingCol && OPTIONAL_SFX_METADATA_COLUMNS.has(missingCol) && missingCol in writePayload) {
      delete writePayload[missingCol];
      continue;
    }
    console.warn('[sfxCatalog] Insert failed:', {
      code: insErr.code,
      message: insErr.message,
      details: insErr.details,
      hint: insErr.hint,
    });
    return { ok: false, row: null, error: formatSupabaseWriteError('Catalog insert failed', insErr) };
  }

  return { ok: false, row: null, error: 'Catalog write exhausted optional-column retries.' };
}

// ============================================================================
// SHARED AUDIO ENTRY PROCESSOR (`ingestSingleAudioEntry`)
// ============================================================================

export interface IngestSingleAudioEntryParams {
  buffer: Buffer;
  relativePath: string;
  fileName: string;
  sourceSlug: string;
  sourceName: string;
  sourceUrl?: string | null;
  licenseType: SfxLicenseType;
  categoryOverride?: string | null;
  overwrite?: boolean;
  supabaseClient?: SupabaseClient | null;
  uploadToR2Fn?: typeof uploadSfxBufferToR2;
}

export interface IngestSingleAudioEntryResult {
  status: 'uploaded' | 'skipped' | 'failed';
  r2Key?: string;
  row?: SfxLibraryRow | null;
  reason?: string;
  errorStage?: SfxErrorStage;
}

export async function ingestSingleAudioEntry(
  params: IngestSingleAudioEntryParams
): Promise<IngestSingleAudioEntryResult> {
  const { buffer, relativePath, fileName } = params;

  if (!isValidSfxAudioPath(relativePath, fileName)) {
    return { status: 'skipped', reason: 'invalid_extension_or_hidden' };
  }

  if (!buffer || buffer.length === 0) {
    return { status: 'skipped', reason: 'empty_file' };
  }

  if (buffer.length > MAX_SINGLE_SFX_BYTES) {
    return { status: 'skipped', reason: 'file_exceeds_15mb' };
  }

  const ext = path.extname(fileName).toLowerCase();
  const extNoDot = ext.replace(/^\./, '');
  const mimeType = EXT_TO_MIME[ext] || 'audio/mpeg';
  const category = inferSfxCategory(relativePath, fileName, params.categoryOverride);
  const title = cleanSfxTitle(fileName);

  // Include short deterministic hash of relativePath when nested so duplicate filenames in different folders never collide
  const cleanSourceSlug = slugifySfxToken(params.sourceSlug || params.sourceName, 48);
  const baseSlug = slugifySfxToken(path.basename(fileName, ext), 56);
  const pathHash = crypto
    .createHash('sha1')
    .update(String(relativePath || fileName).toLowerCase())
    .digest('hex')
    .slice(0, 6);
  const slug = `${baseSlug}-${pathHash}`;
  const r2Key = sanitizeR2Key(`sfx/${cleanSourceSlug}/${category}/${slug}.${extNoDot}`);

  const supabase = params.supabaseClient ?? getSfxSupabaseAdminClient();
  if (!supabase) {
    return {
      status: 'failed',
      r2Key,
      errorStage: 'Supabase',
      reason: 'Supabase service_role client is not configured.',
    };
  }

  // Safe Resume / Duplicate Skip unless overwrite === true
  if (!params.overwrite) {
    const { data: existing, error: dupErr } = await supabase
      .from('sfx_library')
      .select('id, is_active')
      .eq('r2_key', r2Key)
      .maybeSingle();

    if (dupErr) {
      return {
        status: 'failed',
        r2Key,
        errorStage: 'Supabase',
        reason: formatSupabaseWriteError('Duplicate check failed', dupErr),
      };
    }

    if (existing?.id && existing.is_active !== false) {
      return { status: 'skipped', r2Key, reason: 'duplicate_exists' };
    }
  }

  // Validate binary audio integrity & normalize/transcode non-standard WAVs BEFORE uploading to R2
  const prepared = inspectAndPrepareAudioBuffer(buffer, extNoDot);
  if (!prepared.ok) {
    return {
      status: 'skipped',
      r2Key,
      reason: prepared.reason || (ext === '.wav' ? 'corrupt_or_silent_wav' : 'corrupt_or_invalid_audio'),
    };
  }
  const uploadBuffer = prepared.buffer;
  if (uploadBuffer.length > MAX_SINGLE_SFX_BYTES) {
    return { status: 'skipped', r2Key, reason: 'file_exceeds_15mb' };
  }

  const uploader = params.uploadToR2Fn ?? uploadSfxBufferToR2;
  let r2Result: UploadSfxR2Result;
  try {
    r2Result = await uploader({
      r2Key,
      buffer: uploadBuffer,
      contentType: mimeType,
    });
  } catch (r2Err) {
    return {
      status: 'failed',
      r2Key,
      errorStage: 'R2',
      reason: r2Err instanceof Error ? r2Err.message : String(r2Err || 'R2 upload threw an error'),
    };
  }

  if (!r2Result.ok || !r2Result.publicUrl) {
    return {
      status: 'failed',
      r2Key,
      errorStage: 'R2',
      reason: r2Result.error || 'R2 upload failed',
    };
  }

  const durationMs = prepared.durationMs ?? (ext === '.wav' ? parseWavDurationMs(uploadBuffer) : null);
  const tags = extractSfxTags(relativePath, fileName, category);

  const dbResult = await upsertSfxCatalogRow(
    {
      slug,
      title,
      category,
      tags,
      r2_key: r2Key,
      public_url: r2Result.publicUrl,
      file_format: extNoDot,
      file_size_bytes: Math.round(uploadBuffer.length),
      duration_ms: durationMs !== null ? Math.round(durationMs) : null,
      source_name: String(params.sourceName || 'Custom Pack').trim().slice(0, 100),
      source_url: params.sourceUrl ?? null,
      license_type: params.licenseType === 'original' ? 'original' : 'cc0',
      is_active: true,
    },
    supabase
  );

  if (!dbResult.ok) {
    return {
      status: 'failed',
      r2Key,
      errorStage: 'Supabase',
      reason: dbResult.error || 'Database upsert failed',
    };
  }

  return {
    status: 'uploaded',
    r2Key,
    row: dbResult.row,
  };
}

// ============================================================================
// SSRF-SAFE HTTPS ZIP DOWNLOADER -> os.tmpdir() (NEVER RAM-BUFFERED)
// ============================================================================

export async function validateSfxImportUrl(
  rawUrl: string,
  options: { dnsLookup?: DnsLookupFn } = {}
): Promise<{ valid: true; candidates: string[] } | { valid: false; error: string }> {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, error: 'Please provide an HTTPS ZIP or GitHub repository URL.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Invalid URL format.' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, error: 'Only HTTPS URLs are permitted for pack imports.' };
  }

  const safe = await isSafePublicUrl(parsed.toString(), {
    allowedProtocols: ['https:'],
    dnsLookup: options.dnsLookup,
  });
  if (!safe) {
    return {
      valid: false,
      error: 'Blocked URL: private, loopback, link-local, metadata, or unresolvable hosts are not allowed.',
    };
  }

  const candidates = normalizeGitHubOrZipUrlCandidates(parsed.toString());
  if (candidates.length === 0) {
    return { valid: false, error: 'Could not resolve a valid HTTPS archive URL.' };
  }

  return { valid: true, candidates };
}

export async function downloadZipToTempFile(params: {
  candidateUrls: string[];
  maxBytes?: number;
  timeoutMs?: number;
  dnsLookup?: DnsLookupFn;
  fetchImpl?: typeof fetch;
}): Promise<{ tempPath: string; finalUrl: string; sizeBytes: number }> {
  const maxBytes = params.maxBytes ?? MAX_ZIP_DOWNLOAD_BYTES;
  const timeoutMs = params.timeoutMs ?? ZIP_DOWNLOAD_TIMEOUT_MS;
  let lastError = 'Could not download ZIP archive.';

  for (const candidateUrl of params.candidateUrls) {
    const tempPath = path.join(
      os.tmpdir(),
      `youtumax-sfx-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.zip`
    );

    try {
      const { response, finalUrl } = await safeFetchPublicUrl(candidateUrl, {
        allowedProtocols: ['https:'],
        timeoutMs,
        maxRedirects: 4,
        dnsLookup: params.dnsLookup,
        fetchImpl: params.fetchImpl,
        headers: {
          'User-Agent': 'YouTuMax-SFX-Importer/1.0',
          Accept: 'application/zip, application/octet-stream, */*',
        },
      });

      if (!response.ok) {
        lastError = `Upstream server returned HTTP ${response.status} for ${candidateUrl}`;
        // Cancel body stream cleanly before trying fallback URL (e.g., master.zip)
        try {
          await response.body?.cancel();
        } catch {
          // ignore
        }
        continue;
      }

      const contentLengthHeader = Number(response.headers.get('content-length') || '0');
      if (Number.isFinite(contentLengthHeader) && contentLengthHeader > maxBytes) {
        try {
          await response.body?.cancel();
        } catch {
          // ignore
        }
        throw new Error(`ZIP archive exceeds maximum allowed size of ${Math.round(maxBytes / (1024 * 1024))} MB.`);
      }

      if (!response.body) {
        lastError = 'Upstream response returned an empty body.';
        continue;
      }

      let downloadedBytes = 0;
      const writeStream = fs.createWriteStream(tempPath, { mode: 0o600 });
      const reader = response.body.getReader();

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value || value.byteLength === 0) continue;
          downloadedBytes += value.byteLength;
          if (downloadedBytes > maxBytes) {
            await reader.cancel();
            throw new Error(`ZIP archive exceeded hard ${Math.round(maxBytes / (1024 * 1024))} MB download cap.`);
          }
          const chunkBuf = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
          if (!writeStream.write(chunkBuf)) {
            await new Promise<void>((resolve, reject) => {
              writeStream.once('drain', resolve);
              writeStream.once('error', reject);
            });
          }
        }
        await new Promise<void>((resolve, reject) => {
          writeStream.end((err?: Error | null) => (err ? reject(err) : resolve()));
        });
      } catch (streamErr) {
        writeStream.destroy();
        await fs.promises.unlink(tempPath).catch(() => {});
        throw streamErr;
      }

      if (downloadedBytes < 22) {
        await fs.promises.unlink(tempPath).catch(() => {});
        lastError = 'Downloaded file is too small to be a valid ZIP archive.';
        continue;
      }

      return {
        tempPath,
        finalUrl: finalUrl.toString(),
        sizeBytes: downloadedBytes,
      };
    } catch (err) {
      await fs.promises.unlink(tempPath).catch(() => {});
      if (err instanceof SsrfGuardError) {
        throw err;
      }
      lastError = err instanceof Error ? err.message : String(err || 'Download failed');
      // If a size cap error occurred, abort immediately rather than retrying fallback
      if (lastError.toLowerCase().includes('exceeded') || lastError.toLowerCase().includes('exceeds')) {
        throw err;
      }
    }
  }

  throw new Error(lastError);
}

// ============================================================================
// STREAMING ZIP EXTRACTOR + BACKGROUND JOB RUNNER (`runZipImportJob`)
// ============================================================================

function normalizePathPrefix(prefix?: string | null): string {
  return String(prefix || '')
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .toLowerCase();
}

export function matchesZipPathPrefix(entryPath: string, pathPrefix?: string | null): boolean {
  const normPrefix = normalizePathPrefix(pathPrefix);
  if (!normPrefix) return true;

  const normEntry = String(entryPath || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .toLowerCase();

  if (normEntry === normPrefix || normEntry.startsWith(`${normPrefix}/`)) {
    return true;
  }

  // GitHub archive ZIPs wrap contents in a top-level folder like "jinglescript-main/samples/sfx/door.wav"
  const firstSlash = normEntry.indexOf('/');
  if (firstSlash > 0) {
    const withoutRoot = normEntry.slice(firstSlash + 1);
    if (withoutRoot === normPrefix || withoutRoot.startsWith(`${normPrefix}/`)) {
      return true;
    }
  }

  return false;
}

function readYauzlEntryToBuffer(
  zipFile: YauzlZipFile,
  entry: YauzlEntry,
  maxBytes: number
): Promise<Buffer | null> {
  return new Promise((resolve, reject) => {
    if (entry.uncompressedSize > maxBytes) {
      return resolve(null);
    }
    zipFile.openReadStream(entry, (err, readStream) => {
      if (err || !readStream) {
        return reject(err || new Error('Failed to open ZIP entry stream'));
      }
      const chunks: Buffer[] = [];
      let total = 0;
      let aborted = false;

      readStream.on('data', (chunk: Buffer) => {
        if (aborted) return;
        total += chunk.length;
        if (total > maxBytes) {
          aborted = true;
          readStream.destroy();
          resolve(null);
          return;
        }
        chunks.push(chunk);
      });
      readStream.on('error', (streamErr) => {
        if (!aborted) reject(streamErr);
      });
      readStream.on('end', () => {
        if (!aborted) resolve(Buffer.concat(chunks));
      });
    });
  });
}

function openYauzlZip(zipPath: string): Promise<YauzlZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true, autoClose: false }, (err, zipFile) => {
      if (err || !zipFile) {
        return reject(err || new Error('Could not open ZIP archive. Ensure the file is a valid .zip.'));
      }
      resolve(zipFile);
    });
  });
}

export interface RunZipImportJobParams {
  jobId: string;
  zipPath: string;
  sourceSlug: string;
  sourceName: string;
  sourceUrl?: string | null;
  licenseType: SfxLicenseType;
  categoryOverride?: string | null;
  pathPrefix?: string | null;
  overwrite?: boolean;
  maxAudioFiles?: number;
  batchSubTask?: boolean;
  supabaseClient?: SupabaseClient | null;
  uploadToR2Fn?: typeof uploadSfxBufferToR2;
}

/**
 * Extracts valid audio entries from a temp ZIP file on disk using streaming yauzl,
 * uploads each entry to R2 + public.sfx_library via `ingestSingleAudioEntry`,
 * updates live SfxImportJob progress after every file, and ALWAYS unlinks `zipPath` in `finally`.
 */
export async function runZipImportJob(params: RunZipImportJobParams): Promise<SfxImportJob> {
  const { jobId, zipPath } = params;
  const maxAudioFiles = Math.min(MAX_ZIP_AUDIO_FILES, Math.max(1, params.maxAudioFiles ?? MAX_ZIP_AUDIO_FILES));

  let zipFile: YauzlZipFile | null = null;

  try {
    // Verify file size on disk against hard 250 MB cap
    const stat = await fs.promises.stat(zipPath);
    if (stat.size > MAX_ZIP_DOWNLOAD_BYTES) {
      throw new Error(`ZIP archive exceeds the ${Math.round(MAX_ZIP_DOWNLOAD_BYTES / (1024 * 1024))} MB safety limit.`);
    }

    updateSfxImportJob(jobId, { status: 'extracting', currentFile: `Scanning ${params.sourceName}...` });

    // Pass 1: Fast central-directory scan (no decompression) to count matching audio entries
    const countZip = await openYauzlZip(zipPath);
    let matchingTotal = 0;
    try {
      await new Promise<void>((resolve, reject) => {
        countZip.on('entry', (entry: YauzlEntry) => {
          const entryName = String(entry.fileName || '');
          if (
            !entryName.endsWith('/') &&
            isValidSfxAudioPath(entryName) &&
            matchesZipPathPrefix(entryName, params.pathPrefix)
          ) {
            matchingTotal += 1;
          }
          countZip.readEntry();
        });
        countZip.once('end', () => resolve());
        countZip.once('error', (err) => reject(err));
        countZip.readEntry();
      });
    } finally {
      try {
        countZip.close();
      } catch {
        // ignore
      }
    }

    const cappedTotal = Math.min(matchingTotal, maxAudioFiles);
    const existingForTotal = sfxImportJobs.get(jobId);
    const nextTotalFiles = params.batchSubTask
      ? (existingForTotal?.totalFiles || 0) + cappedTotal
      : cappedTotal;

    updateSfxImportJob(jobId, {
      status: 'uploading',
      totalFiles: nextTotalFiles,
      currentFile: cappedTotal > 0 ? `Found ${cappedTotal} audio files — starting upload...` : 'No matching audio files found',
    });

    if (cappedTotal === 0) {
      if (params.batchSubTask) {
        return cloneJobSnapshot(sfxImportJobs.get(jobId)!);
      }
      const done = updateSfxImportJob(jobId, {
        status: 'completed',
        currentFile: undefined,
        finishedAt: new Date().toISOString(),
      });
      return cloneJobSnapshot(done as SfxImportJob);
    }

    // Pass 2: Stream matching entries from ZIP with bounded concurrency (5) and fail-fast guard
    zipFile = await openYauzlZip(zipPath);
    let seenValidAudio = 0;
    let consecutiveFailures = 0;
    let failFastErr: SfxFailFastError | null = null;
    const inFlight = new Set<Promise<void>>();

    const scheduleIngest = (entryName: string, baseName: string, buffer: Buffer) => {
      const task = (async () => {
        try {
          const res = await ingestSingleAudioEntry({
            buffer,
            relativePath: entryName,
            fileName: baseName,
            sourceSlug: params.sourceSlug,
            sourceName: params.sourceName,
            sourceUrl: params.sourceUrl,
            licenseType: params.licenseType,
            categoryOverride: params.categoryOverride,
            overwrite: params.overwrite,
            supabaseClient: params.supabaseClient,
            uploadToR2Fn: params.uploadToR2Fn,
          });
          const current = sfxImportJobs.get(jobId);
          if (current) {
            current.processedFiles += 1;
            if (res.status === 'uploaded') {
              current.uploadedCount += 1;
              consecutiveFailures = 0;
            } else if (res.status === 'skipped') {
              current.skippedCount += 1;
            } else {
              current.failedCount += 1;
              consecutiveFailures += 1;
              const formattedErr = recordSfxJobError(
                jobId,
                res.errorStage ?? 'R2',
                res.reason || 'File upload failed'
              );
              if (
                !failFastErr &&
                consecutiveFailures >= SFX_CONSECUTIVE_FAIL_FAST_LIMIT &&
                current.uploadedCount === 0
              ) {
                failFastErr = new SfxFailFastError(formattedErr);
              }
            }
          }
        } catch (err) {
          const current = sfxImportJobs.get(jobId);
          if (current) {
            current.processedFiles += 1;
            current.failedCount += 1;
            consecutiveFailures += 1;
            const formattedErr = recordSfxJobError(jobId, 'Audio', err);
            if (
              !failFastErr &&
              consecutiveFailures >= SFX_CONSECUTIVE_FAIL_FAST_LIMIT &&
              current.uploadedCount === 0
            ) {
              failFastErr = new SfxFailFastError(formattedErr);
            }
          }
        }
      })().finally(() => {
        inFlight.delete(task);
      });
      inFlight.add(task);
    };

    await new Promise<void>((resolve, reject) => {
      const zf = zipFile!;
      let settled = false;
      const finishOk = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };
      const finishErr = (err: unknown) => {
        if (!settled) {
          settled = true;
          reject(err);
        }
      };

      zf.on('entry', (entry: YauzlEntry) => {
        if (failFastErr) {
          finishOk();
          return;
        }
        const entryName = String(entry.fileName || '');
        if (
          entryName.endsWith('/') ||
          !isValidSfxAudioPath(entryName) ||
          !matchesZipPathPrefix(entryName, params.pathPrefix)
        ) {
          zf.readEntry();
          return;
        }

        if (seenValidAudio >= maxAudioFiles) {
          finishOk();
          return;
        }
        seenValidAudio += 1;

        const baseName = path.basename(entryName);
        updateSfxImportJob(jobId, { currentFile: baseName });

        (async () => {
          try {
            const buffer = await readYauzlEntryToBuffer(zf, entry, MAX_SINGLE_SFX_BYTES);
            if (!buffer) {
              const current = sfxImportJobs.get(jobId);
              if (current) {
                current.processedFiles += 1;
                current.skippedCount += 1;
              }
            } else {
              scheduleIngest(entryName, baseName, buffer);
            }
          } catch (readErr) {
            const current = sfxImportJobs.get(jobId);
            if (current) {
              current.processedFiles += 1;
              current.failedCount += 1;
              consecutiveFailures += 1;
              const formattedErr = recordSfxJobError(jobId, 'Audio', readErr);
              if (
                !failFastErr &&
                consecutiveFailures >= SFX_CONSECUTIVE_FAIL_FAST_LIMIT &&
                current.uploadedCount === 0
              ) {
                failFastErr = new SfxFailFastError(formattedErr);
              }
            }
          } finally {
            // Backpressure: keep at most SFX_UPLOAD_CONCURRENCY (5) uploads in flight at once
            while (!failFastErr && inFlight.size >= SFX_UPLOAD_CONCURRENCY) {
              await Promise.race(inFlight);
            }
            if (failFastErr || seenValidAudio >= maxAudioFiles) {
              finishOk();
            } else {
              zf.readEntry();
            }
          }
        })();
      });

      zf.once('end', finishOk);
      zf.once('error', finishErr);
      zf.readEntry();
    });

    if (inFlight.size > 0) {
      await Promise.allSettled(Array.from(inFlight));
    }

    if (failFastErr) {
      throw failFastErr;
    }

    if (params.batchSubTask) {
      return cloneJobSnapshot(sfxImportJobs.get(jobId)!);
    }

    const liveFinal = sfxImportJobs.get(jobId);
    const failedWithZeroSuccess = Boolean(
      liveFinal &&
        liveFinal.uploadedCount === 0 &&
        liveFinal.skippedCount === 0 &&
        liveFinal.failedCount > 0
    );

    const finished = updateSfxImportJob(jobId, {
      status: failedWithZeroSuccess ? 'failed' : 'completed',
      error: failedWithZeroSuccess
        ? liveFinal!.lastError ||
          `Import failed: 0 uploaded, ${liveFinal!.failedCount} file(s) failed.`
        : undefined,
      currentFile: undefined,
      finishedAt: new Date().toISOString(),
    });
    return cloneJobSnapshot(finished as SfxImportJob);
  } catch (err) {
    if (params.batchSubTask) {
      throw err;
    }
    const rawMsg = sanitizeSfxErrorMessage(err);
    const errMsg = /^\[(R2|Supabase|ZIP|Audio)\]/.test(rawMsg)
      ? rawMsg
      : recordSfxJobError(jobId, 'ZIP', rawMsg);
    const failed = updateSfxImportJob(jobId, {
      status: 'failed',
      error: errMsg,
      lastError: errMsg,
      currentFile: undefined,
      finishedAt: new Date().toISOString(),
    });
    return cloneJobSnapshot(failed as SfxImportJob);
  } finally {
    if (zipFile) {
      try {
        zipFile.close();
      } catch {
        // ignore
      }
    }
    // ALWAYS clean up temp ZIP file on disk
    await fs.promises.unlink(zipPath).catch(() => {});
  }
}

export function startUrlZipImportInBackground(params: {
  label: string;
  candidateUrls: string[];
  sourceSlug: string;
  sourceName: string;
  sourceUrl: string;
  licenseType: SfxLicenseType;
  categoryOverride?: string | null;
  pathPrefix?: string | null;
  overwrite?: boolean;
  dnsLookup?: DnsLookupFn;
  fetchImpl?: typeof fetch;
  supabaseClient?: SupabaseClient | null;
  uploadToR2Fn?: typeof uploadSfxBufferToR2;
}): SfxImportJob {
  const job = createSfxImportJob({
    label: params.label,
    sourceName: params.sourceName,
    licenseType: params.licenseType,
    initialStatus: 'downloading',
  });

  // Fire-and-forget async worker (never blocks HTTP response)
  void (async () => {
    try {
      updateSfxImportJob(job.id, {
        status: 'downloading',
        currentFile: `Downloading ${params.sourceName}...`,
      });

      const { tempPath, finalUrl } = await downloadZipToTempFile({
        candidateUrls: params.candidateUrls,
        dnsLookup: params.dnsLookup,
        fetchImpl: params.fetchImpl,
      });

      await runZipImportJob({
        jobId: job.id,
        zipPath: tempPath,
        sourceSlug: params.sourceSlug,
        sourceName: params.sourceName,
        sourceUrl: params.sourceUrl || finalUrl,
        licenseType: params.licenseType,
        categoryOverride: params.categoryOverride,
        pathPrefix: params.pathPrefix,
        overwrite: params.overwrite,
        supabaseClient: params.supabaseClient,
        uploadToR2Fn: params.uploadToR2Fn,
      });
    } catch (err) {
      const formatted = recordSfxJobError(job.id, 'ZIP', err);
      updateSfxImportJob(job.id, {
        status: 'failed',
        error: formatted,
        lastError: formatted,
        currentFile: undefined,
        finishedAt: new Date().toISOString(),
      });
    }
  })();

  return { ...job };
}

// ============================================================================
// SERVER-SIDE 24-SOUND PROCEDURAL STARTER PACK SEEDER (`seedStarterSfxPack`)
// ============================================================================

interface StarterSfxSpec {
  fileName: string;
  category: SfxCategoryId;
  durationSec: number;
  synth: (t: number, dur: number, noise: () => number) => number;
}

function makeSeededPrng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return (state / 0xffffffff) * 2 - 1;
  };
}

export function encodePcm16MonoWav(samples: Float32Array, sampleRate = 44100): Buffer {
  return encodePcm16Wav(samples, sampleRate, 1);
}

export const STARTER_SFX_SPECS: readonly StarterSfxSpec[] = [
  // Whooshes (3)
  {
    fileName: 'fast_whip_whoosh.wav',
    category: 'whooshes',
    durationSec: 0.42,
    synth: (t, d, n) => {
      const env = Math.sin((Math.PI * t) / d) ** 1.7;
      const sweep = Math.sin(2 * Math.PI * (140 + 720 * (t / d)) * t);
      return env * (0.55 * n() + 0.35 * sweep);
    },
  },
  {
    fileName: 'deep_air_sweep.wav',
    category: 'whooshes',
    durationSec: 0.72,
    synth: (t, d, n) => {
      const env = Math.sin((Math.PI * t) / d) ** 1.4;
      const body = Math.sin(2 * Math.PI * (85 + 210 * Math.sin((Math.PI * t) / d)) * t);
      return env * (0.42 * n() + 0.48 * body);
    },
  },
  {
    fileName: 'clean_text_swoosh.wav',
    category: 'whooshes',
    durationSec: 0.28,
    synth: (t, d, n) => {
      const env = Math.sin((Math.PI * t) / d) ** 2;
      const tone = Math.sin(2 * Math.PI * (320 + 1100 * (t / d)) * t);
      return env * (0.45 * n() + 0.4 * tone);
    },
  },
  // Impacts (3)
  {
    fileName: 'sub_bass_drop_hit.wav',
    category: 'impacts',
    durationSec: 0.85,
    synth: (t, _d, n) => {
      const freq = 135 * Math.exp(-t * 5.2) + 34;
      const sub = Math.sin(2 * Math.PI * freq * t) * Math.exp(-t * 3.1);
      const transient = t < 0.03 ? n() * (1 - t / 0.03) * 0.65 : 0;
      return Math.tanh((sub * 0.9 + transient) * 1.3);
    },
  },
  {
    fileName: 'punchy_cut_slam.wav',
    category: 'impacts',
    durationSec: 0.48,
    synth: (t, _d, n) => {
      const freq = 190 * Math.exp(-t * 11) + 46;
      const punch = Math.sin(2 * Math.PI * freq * t) * Math.exp(-t * 6.5);
      const crack = n() * Math.exp(-t * 28) * 0.7;
      return Math.tanh((punch + crack) * 1.25);
    },
  },
  {
    fileName: 'cinematic_low_thud.wav',
    category: 'impacts',
    durationSec: 1.05,
    synth: (t, _d, n) => {
      const body = Math.sin(2 * Math.PI * (52 + 40 * Math.exp(-t * 8)) * t) * Math.exp(-t * 2.4);
      const air = n() * Math.exp(-t * 14) * 0.35;
      return Math.tanh((body * 0.9 + air) * 1.15);
    },
  },
  // Risers (3)
  {
    fileName: 'short_tension_riser.wav',
    category: 'risers',
    durationSec: 1.4,
    synth: (t, d, n) => {
      const p = t / d;
      const env = p ** 1.8 * (t > d - 0.04 ? (d - t) / 0.04 : 1);
      const f = 140 + 1300 * p * p;
      return env * (0.45 * Math.sin(2 * Math.PI * f * t) + 0.35 * n());
    },
  },
  {
    fileName: 'reverse_swell_build.wav',
    category: 'risers',
    durationSec: 1.1,
    synth: (t, d, n) => {
      const p = t / d;
      const env = p ** 2.4 * (t > d - 0.025 ? (d - t) / 0.025 : 1);
      const shimmer = Math.sin(2 * Math.PI * (440 + 660 * p) * t) * 0.4;
      return env * (shimmer + 0.45 * n());
    },
  },
  {
    fileName: 'hook_pre_drop_uplift.wav',
    category: 'risers',
    durationSec: 0.9,
    synth: (t, d, n) => {
      const p = t / d;
      const env = p ** 1.6 * (t > d - 0.03 ? (d - t) / 0.03 : 1);
      const f = 220 * Math.pow(4, p);
      return env * (0.5 * Math.sin(2 * Math.PI * f * t) + 0.3 * n());
    },
  },
  // UI Clicks (3)
  {
    fileName: 'crisp_pop_click.wav',
    category: 'ui_clicks',
    durationSec: 0.09,
    synth: (t) => {
      const freq = 520 + 980 * Math.exp(-t * 45);
      return Math.sin(2 * Math.PI * freq * t) * Math.exp(-t * 52) * 0.85;
    },
  },
  {
    fileName: 'soft_bubble_pop.wav',
    category: 'ui_clicks',
    durationSec: 0.12,
    synth: (t) => {
      const freq = 340 + 640 * Math.min(1, t / 0.04);
      return Math.sin(2 * Math.PI * freq * t) * Math.exp(-t * 36) * 0.8;
    },
  },
  {
    fileName: 'clean_ui_notification_tap.wav',
    category: 'ui_clicks',
    durationSec: 0.18,
    synth: (t) => {
      const a = Math.sin(2 * Math.PI * 1046.5 * t) * Math.exp(-t * 24);
      const b = t > 0.055 ? Math.sin(2 * Math.PI * 1318.5 * (t - 0.055)) * Math.exp(-(t - 0.055) * 20) : 0;
      return (a + b) * 0.55;
    },
  },
  // Foley (3)
  {
    fileName: 'camera_shutter_snap.wav',
    category: 'foley',
    durationSec: 0.16,
    synth: (t, _d, n) => {
      const click1 = n() * Math.exp(-t * 85) * 0.9;
      const click2 = t > 0.055 ? n() * Math.exp(-(t - 0.055) * 75) * 0.75 : 0;
      return Math.tanh((click1 + click2) * 1.2);
    },
  },
  {
    fileName: 'mechanical_key_tap.wav',
    category: 'foley',
    durationSec: 0.08,
    synth: (t, _d, n) => {
      const body = Math.sin(2 * Math.PI * 260 * t) * Math.exp(-t * 70) * 0.5;
      const clack = n() * Math.exp(-t * 110) * 0.7;
      return body + clack;
    },
  },
  {
    fileName: 'quick_page_flip.wav',
    category: 'foley',
    durationSec: 0.24,
    synth: (t, d, n) => {
      const env = Math.sin((Math.PI * t) / d) ** 1.3;
      return env * n() * (0.55 + 0.3 * Math.sin(2 * Math.PI * 28 * t));
    },
  },
  // Glitches (2)
  {
    fileName: 'digital_glitch_burst.wav',
    category: 'glitches',
    durationSec: 0.26,
    synth: (t, _d, n) => {
      const gate = Math.sin(2 * Math.PI * 44 * t) > 0 ? 1 : 0.15;
      const sq = Math.sign(Math.sin(2 * Math.PI * (680 + 420 * Math.floor(t * 24)) * t));
      return gate * (0.4 * sq + 0.45 * n()) * Math.exp(-t * 4);
    },
  },
  {
    fileName: 'analog_tape_stop.wav',
    category: 'glitches',
    durationSec: 0.55,
    synth: (t, d) => {
      const p = t / d;
      const freq = 420 * (1 - p) ** 2 + 28;
      const env = (1 - p) ** 0.7;
      return env * Math.tanh(Math.sin(2 * Math.PI * freq * t) * 1.4) * 0.7;
    },
  },
  // Ambience (2)
  {
    fileName: 'warm_studio_drone_bed.wav',
    category: 'ambience',
    durationSec: 2.2,
    synth: (t, d) => {
      const fade = Math.min(1, t / 0.25) * Math.min(1, (d - t) / 0.35);
      const a = Math.sin(2 * Math.PI * 110 * t) * 0.45;
      const b = Math.sin(2 * Math.PI * 164.81 * t) * 0.3;
      const c = Math.sin(2 * Math.PI * 220.4 * t) * 0.2;
      return fade * (a + b + c) * 0.65;
    },
  },
  {
    fileName: 'soft_rain_room_texture.wav',
    category: 'ambience',
    durationSec: 1.8,
    synth: (t, d, n) => {
      const fade = Math.min(1, t / 0.2) * Math.min(1, (d - t) / 0.25);
      return fade * n() * 0.26;
    },
  },
  // Cinematic (2)
  {
    fileName: 'cinematic_brass_swell.wav',
    category: 'cinematic',
    durationSec: 1.5,
    synth: (t, d) => {
      const env = Math.sin((Math.PI * t) / d) ** 1.5;
      const f = 98;
      const raw =
        Math.sin(2 * Math.PI * f * t) * 0.5 +
        Math.sin(2 * Math.PI * f * 2 * t) * 0.3 +
        Math.sin(2 * Math.PI * f * 3 * t) * 0.2;
      return env * Math.tanh(raw * 1.6) * 0.75;
    },
  },
  {
    fileName: 'story_reveal_stinger.wav',
    category: 'cinematic',
    durationSec: 1.15,
    synth: (t) => {
      const env = Math.exp(-t * 2.2);
      const chord =
        Math.sin(2 * Math.PI * 293.66 * t) * 0.35 +
        Math.sin(2 * Math.PI * 440 * t) * 0.3 +
        Math.sin(2 * Math.PI * 587.33 * t) * 0.25;
      return env * chord * 0.85;
    },
  },
  // Accents (2)
  {
    fileName: 'bright_bell_chime.wav',
    category: 'accents',
    durationSec: 0.75,
    synth: (t) => {
      const a = Math.sin(2 * Math.PI * 1567.98 * t) * Math.exp(-t * 5.2);
      const b = Math.sin(2 * Math.PI * 3135.96 * t) * Math.exp(-t * 9.5) * 0.4;
      return (a + b) * 0.65;
    },
  },
  {
    fileName: 'positive_metric_ding.wav',
    category: 'accents',
    durationSec: 0.55,
    synth: (t) => {
      const a = Math.sin(2 * Math.PI * 880 * t) * Math.exp(-t * 8);
      const b = t > 0.08 ? Math.sin(2 * Math.PI * 1318.5 * (t - 0.08)) * Math.exp(-(t - 0.08) * 6.5) : 0;
      return (a + b) * 0.6;
    },
  },
  // Transitions (1)
  {
    fileName: 'rapid_reverse_cut_transition.wav',
    category: 'transitions',
    durationSec: 0.45,
    synth: (t, d, n) => {
      const p = t / d;
      const env = p < 0.82 ? (p / 0.82) ** 2.2 : Math.exp(-(t - d * 0.82) * 35);
      const tone = Math.sin(2 * Math.PI * (240 + 960 * p) * t);
      return env * (0.45 * tone + 0.45 * n());
    },
  },
];

export function generateStarterWavBuffer(spec: StarterSfxSpec, index: number): Buffer {
  const sampleRate = 44100;
  const totalSamples = Math.max(100, Math.round(spec.durationSec * sampleRate));
  const samples = new Float32Array(totalSamples);
  const prng = makeSeededPrng(0x51a7e1 + index * 9973);

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const val = spec.synth(t, spec.durationSec, prng);
    // Gentle 4ms fade-in/fade-out anti-click guard
    const fadeIn = i < 180 ? i / 180 : 1;
    const fadeOut = i > totalSamples - 180 ? (totalSamples - i) / 180 : 1;
    samples[i] = val * fadeIn * fadeOut;
  }

  return encodePcm16MonoWav(samples, sampleRate);
}

async function runStarterPackIntoJob(
  jobId: string,
  options: {
    overwrite?: boolean;
    supabaseClient?: SupabaseClient | null;
    uploadToR2Fn?: typeof uploadSfxBufferToR2;
    addToTotal?: boolean;
  }
): Promise<void> {
  const existing = sfxImportJobs.get(jobId);
  if (existing && options.addToTotal) {
    existing.totalFiles += STARTER_SFX_SPECS.length;
  }
  updateSfxImportJob(jobId, { status: 'uploading' });

  let nextIdx = 0;
  let consecutiveFailures = 0;
  let failFastErr: SfxFailFastError | null = null;

  const workerCount = Math.min(SFX_UPLOAD_CONCURRENCY, STARTER_SFX_SPECS.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (!failFastErr) {
      const i = nextIdx++;
      if (i >= STARTER_SFX_SPECS.length) break;
      const spec = STARTER_SFX_SPECS[i];
      updateSfxImportJob(jobId, { currentFile: spec.fileName });
      try {
        const wavBuffer = generateStarterWavBuffer(spec, i);
        const res = await ingestSingleAudioEntry({
          buffer: wavBuffer,
          relativePath: `${spec.category}/${spec.fileName}`,
          fileName: spec.fileName,
          sourceSlug: 'youtumax-starter',
          sourceName: 'YouTuMax Starter Pack',
          sourceUrl: null,
          licenseType: 'original',
          categoryOverride: spec.category,
          overwrite: options.overwrite,
          supabaseClient: options.supabaseClient,
          uploadToR2Fn: options.uploadToR2Fn,
        });
        const live = sfxImportJobs.get(jobId);
        if (live) {
          live.processedFiles += 1;
          if (res.status === 'uploaded') {
            live.uploadedCount += 1;
            consecutiveFailures = 0;
          } else if (res.status === 'skipped') {
            live.skippedCount += 1;
          } else {
            live.failedCount += 1;
            consecutiveFailures += 1;
            const formattedErr = recordSfxJobError(
              jobId,
              res.errorStage ?? 'R2',
              res.reason || 'Starter sound upload failed'
            );
            if (
              !failFastErr &&
              consecutiveFailures >= SFX_CONSECUTIVE_FAIL_FAST_LIMIT &&
              live.uploadedCount === 0
            ) {
              failFastErr = new SfxFailFastError(formattedErr);
              break;
            }
          }
        }
      } catch (err) {
        const live = sfxImportJobs.get(jobId);
        if (live) {
          live.processedFiles += 1;
          live.failedCount += 1;
          consecutiveFailures += 1;
          const formattedErr = recordSfxJobError(jobId, 'Audio', err);
          if (
            !failFastErr &&
            consecutiveFailures >= SFX_CONSECUTIVE_FAIL_FAST_LIMIT &&
            live.uploadedCount === 0
          ) {
            failFastErr = new SfxFailFastError(formattedErr);
            break;
          }
        }
      }
    }
  });

  await Promise.all(workers);

  if (failFastErr) {
    throw failFastErr;
  }
}

/**
 * Reusable server-side 24-sound procedural starter pack seeder.
 * Starts a background SfxImportJob uploading all 24 original WAVs to Cloudflare R2 + public.sfx_library.
 */
export function seedStarterSfxPack(options: {
  overwrite?: boolean;
  supabaseClient?: SupabaseClient | null;
  uploadToR2Fn?: typeof uploadSfxBufferToR2;
} = {}): SfxImportJob {
  const job = createSfxImportJob({
    label: 'YouTuMax 24-Sound Starter Pack',
    sourceName: 'YouTuMax Starter Pack',
    licenseType: 'original',
    totalFiles: STARTER_SFX_SPECS.length,
    initialStatus: 'uploading',
    triggeredBy: 'admin_manual',
  });

  void (async () => {
    try {
      await runStarterPackIntoJob(job.id, {
        overwrite: options.overwrite,
        supabaseClient: options.supabaseClient,
        uploadToR2Fn: options.uploadToR2Fn,
      });
      const liveFinal = sfxImportJobs.get(job.id);
      const failedWithZeroSuccess = Boolean(
        liveFinal &&
          liveFinal.uploadedCount === 0 &&
          liveFinal.skippedCount === 0 &&
          liveFinal.failedCount > 0
      );
      updateSfxImportJob(job.id, {
        status: failedWithZeroSuccess ? 'failed' : 'completed',
        error: failedWithZeroSuccess
          ? liveFinal!.lastError ||
            `Starter pack failed: 0 uploaded, ${liveFinal!.failedCount} file(s) failed.`
          : undefined,
        currentFile: undefined,
        finishedAt: new Date().toISOString(),
      });
    } catch (err) {
      const errMsg = sanitizeSfxErrorMessage(err);
      updateSfxImportJob(job.id, {
        status: 'failed',
        error: errMsg,
        lastError: errMsg,
        currentFile: undefined,
        finishedAt: new Date().toISOString(),
      });
    }
  })();

  return cloneJobSnapshot(job);
}

// ============================================================================
// SEQUENTIAL "IMPORT ALL MISSING PACKS" & AUTOMATIC SERVER BOOTSTRAP (SET 6C)
// ============================================================================

export type QueuedBatchPackItem =
  | { kind: 'starter'; id: 'youtumax-starter'; label: string; sourceName: string }
  | { kind: 'preset'; id: string; label: string; sourceName: string; preset: CuratedSfxPackPreset };

export interface StartImportAllMissingPacksParams {
  includeStarter?: boolean;
  /** When true, queues ALL packs (even already-imported ones) and overwrites R2 objects + DB rows. */
  overwrite?: boolean;
  triggeredBy: 'auto_bootstrap' | 'admin_manual';
  env?: NodeJS.ProcessEnv;
  supabaseClient?: SupabaseClient | null;
  uploadToR2Fn?: typeof uploadSfxBufferToR2;
  dnsLookup?: DnsLookupFn;
  fetchImpl?: typeof fetch;
  /** Optional test hook to simulate individual pack execution / fault injection cleanly. */
  runPackOverrideFn?: (pack: QueuedBatchPackItem, jobId: string) => Promise<void>;
}

export interface StartImportAllMissingPacksResult {
  ok: boolean;
  jobId: string | null;
  job?: SfxImportJob | null;
  queuedPacks: string[];
  alreadyActive?: boolean;
  alreadyComplete?: boolean;
  error?: string;
  missing?: string[];
}

export async function startImportAllMissingPacks(
  params: StartImportAllMissingPacksParams
): Promise<StartImportAllMissingPacksResult> {
  const overwriteAll = params.overwrite === true;

  // 1. Respect single-active-job lock cleanly (never overlap two bulk imports)
  const active = getActiveSfxImportJob();
  if (active) {
    return {
      ok: true,
      alreadyActive: true,
      jobId: active.id,
      job: active,
      queuedPacks: [],
    };
  }

  // 2. Verify storage readiness (Supabase DB + Cloudflare R2)
  const readiness = await getSfxStorageReadiness({
    env: params.env,
    supabaseClient: params.supabaseClient,
  });
  if (!readiness.ready) {
    return {
      ok: false,
      jobId: null,
      queuedPacks: [],
      missing: readiness.missing,
      error: `SFX storage is not fully configured (missing: ${readiness.missing.join(', ')}).`,
    };
  }

  const supabase = params.supabaseClient ?? getSfxSupabaseAdminClient(params.env);
  if (!supabase) {
    return {
      ok: false,
      jobId: null,
      queuedPacks: [],
      missing: ['SUPABASE_URL', 'SUPABASE_SECRET_KEY'],
      error: 'Supabase admin client is not configured.',
    };
  }

  // 3. Query current active counts per source_name so we skip existing packs unless overwrite === true
  const countsBySource: Record<string, number> = {};
  if (!overwriteAll) {
    const { data: sourceRows } = await supabase
      .from('sfx_library')
      .select('source_name')
      .eq('is_active', true)
      .limit(5000);

    for (const row of (sourceRows || []) as Array<{ source_name?: string }>) {
      const src = String(row.source_name || '').trim();
      if (src) countsBySource[src] = (countsBySource[src] || 0) + 1;
    }
  }

  const queue: QueuedBatchPackItem[] = [];
  if (params.includeStarter !== false && (overwriteAll || (countsBySource['YouTuMax Starter Pack'] || 0) === 0)) {
    queue.push({
      kind: 'starter',
      id: 'youtumax-starter',
      label: 'YouTuMax 24-Sound Starter Pack',
      sourceName: 'YouTuMax Starter Pack',
    });
  }

  const presetById = new Map(CURATED_CC0_SFX_PACKS.map((p) => [p.id, p]));
  for (const presetId of AUTO_BOOTSTRAP_PACK_ORDER) {
    const preset = presetById.get(presetId);
    if (!preset) continue;
    if (overwriteAll || (countsBySource[preset.sourceName] || 0) === 0) {
      queue.push({
        kind: 'preset',
        id: preset.id,
        label: preset.label,
        sourceName: preset.sourceName,
        preset,
      });
    }
  }

  if (queue.length === 0) {
    return {
      ok: true,
      alreadyComplete: true,
      jobId: null,
      queuedPacks: [],
    };
  }

  const jobLabel =
    params.triggeredBy === 'auto_bootstrap'
      ? 'Auto-filling SFX Vault'
      : overwriteAll
        ? `Re-Import & Normalize All Packs (${queue.length})`
        : `Import All Missing Packs (${queue.length})`;

  const job = createSfxImportJob({
    label: jobLabel,
    sourceName: queue[0].sourceName,
    licenseType: queue[0].kind === 'starter' ? 'original' : 'cc0',
    totalFiles: 0,
    initialStatus: 'queued',
    triggeredBy: params.triggeredBy,
    batch: {
      currentPackIndex: 1,
      totalPacks: queue.length,
      currentPackLabel: queue[0].label,
      completedPacks: [],
      failedPacks: [],
    },
  });

  // 4. Fire-and-forget sequential runner with strict per-pack fault isolation
  void (async () => {
    try {
      for (let i = 0; i < queue.length; i++) {
        const pack = queue[i];
        const live = sfxImportJobs.get(job.id);
        if (live?.batch) {
          live.batch.currentPackIndex = i + 1;
          live.batch.currentPackLabel = pack.label;
        }
        updateSfxImportJob(job.id, {
          sourceName: pack.sourceName,
          licenseType: pack.kind === 'starter' ? 'original' : pack.preset.licenseType,
          status: pack.kind === 'starter' ? 'uploading' : 'downloading',
          currentFile:
            pack.kind === 'starter'
              ? 'Synthesizing 24 Starter Sounds...'
              : `Downloading ${pack.sourceName}...`,
        });

        try {
          if (params.runPackOverrideFn) {
            await params.runPackOverrideFn(pack, job.id);
          } else if (pack.kind === 'starter') {
            await runStarterPackIntoJob(job.id, {
              overwrite: overwriteAll,
              addToTotal: true,
              supabaseClient: supabase,
              uploadToR2Fn: params.uploadToR2Fn,
            });
          } else {
            const candidateUrls = [
              pack.preset.zipUrl,
              ...(pack.preset.fallbackZipUrl ? [pack.preset.fallbackZipUrl] : []),
            ];
            const { tempPath, finalUrl } = await downloadZipToTempFile({
              candidateUrls,
              dnsLookup: params.dnsLookup,
              fetchImpl: params.fetchImpl,
            });
            await runZipImportJob({
              jobId: job.id,
              zipPath: tempPath,
              sourceSlug: pack.preset.sourceSlug,
              sourceName: pack.preset.sourceName,
              sourceUrl: pack.preset.repoUrl || finalUrl,
              licenseType: pack.preset.licenseType,
              pathPrefix: pack.preset.pathPrefix,
              overwrite: overwriteAll,
              batchSubTask: true,
              supabaseClient: supabase,
              uploadToR2Fn: params.uploadToR2Fn,
            });
          }

          const afterOk = sfxImportJobs.get(job.id);
          if (afterOk?.batch) {
            afterOk.batch.completedPacks.push(pack.label);
          }
        } catch (packErr) {
          if (packErr instanceof SfxFailFastError) {
            const failMsg = packErr.lastError;
            console.warn(
              `[sfxBatchImport] Fail-fast triggered on "${pack.label}" after ${SFX_CONSECUTIVE_FAIL_FAST_LIMIT} consecutive failures with 0 uploaded — stopping batch: ${failMsg}`
            );
            const afterFailFast = sfxImportJobs.get(job.id);
            if (afterFailFast?.batch) {
              afterFailFast.batch.failedPacks.push({
                label: pack.label,
                error: failMsg,
              });
            }
            updateSfxImportJob(job.id, {
              status: 'failed',
              error: failMsg,
              lastError: failMsg,
              currentFile: undefined,
              finishedAt: new Date().toISOString(),
            });
            return;
          }

          const errMsg = recordSfxJobError(job.id, 'ZIP', packErr);
          console.warn(`[sfxBatchImport] Pack "${pack.label}" failed (continuing to next pack):`, errMsg);
          const afterErr = sfxImportJobs.get(job.id);
          if (afterErr?.batch) {
            afterErr.batch.failedPacks.push({
              label: pack.label,
              error: errMsg.slice(0, 220),
            });
          }
        }
      }

      const finalLive = sfxImportJobs.get(job.id);
      const zeroUploadsWithFailures = Boolean(
        finalLive &&
          finalLive.uploadedCount === 0 &&
          finalLive.skippedCount === 0 &&
          (finalLive.failedCount > 0 ||
            (finalLive.batch &&
              finalLive.batch.completedPacks.length === 0 &&
              finalLive.batch.failedPacks.length > 0))
      );

      updateSfxImportJob(job.id, {
        status: zeroUploadsWithFailures ? 'failed' : 'completed',
        error: zeroUploadsWithFailures
          ? finalLive!.lastError ||
            finalLive!.batch?.failedPacks[0]?.error ||
            `Import failed: 0 uploaded, ${finalLive!.failedCount} file(s) failed.`
          : undefined,
        currentFile: undefined,
        finishedAt: new Date().toISOString(),
      });
    } catch (fatalErr) {
      const errMsg = sanitizeSfxErrorMessage(fatalErr);
      updateSfxImportJob(job.id, {
        status: 'failed',
        error: errMsg,
        lastError: errMsg,
        currentFile: undefined,
        finishedAt: new Date().toISOString(),
      });
    }
  })();

  return {
    ok: true,
    jobId: job.id,
    job: cloneJobSnapshot(job),
    queuedPacks: queue.map((q) => q.id),
  };
}

/**
 * Automatic server-side SFX Vault bootstrap.
 * Runs at most once per server boot; skips cleanly if DB/R2 env vars are missing
 * or if public.sfx_library already contains active sounds.
 */
export async function maybeAutoBootstrapSfxVault(options: {
  env?: NodeJS.ProcessEnv;
  supabaseClient?: SupabaseClient | null;
  uploadToR2Fn?: typeof uploadSfxBufferToR2;
  dnsLookup?: DnsLookupFn;
  fetchImpl?: typeof fetch;
  runPackOverrideFn?: (pack: QueuedBatchPackItem, jobId: string) => Promise<void>;
} = {}): Promise<{
  triggered: boolean;
  reason: 'started' | 'already_attempted' | 'storage_not_ready' | 'already_populated' | 'job_already_active';
  jobId?: string | null;
  missing?: string[];
}> {
  if (autoBootstrapAttempted || autoBootstrapInFlight) {
    return { triggered: false, reason: 'already_attempted' };
  }
  autoBootstrapInFlight = true;

  try {
    const readiness = await getSfxStorageReadiness({
      env: options.env,
      supabaseClient: options.supabaseClient,
    });
    if (!readiness.ready) {
      autoBootstrapAttempted = true;
      console.warn(
        `[sfxAutoBootstrap] Skipping auto-bootstrap because storage is not configured (missing: ${readiness.missing.join(', ')}).`
      );
      return { triggered: false, reason: 'storage_not_ready', missing: readiness.missing };
    }

    const supabase = options.supabaseClient ?? getSfxSupabaseAdminClient(options.env);
    if (!supabase) {
      autoBootstrapAttempted = true;
      return {
        triggered: false,
        reason: 'storage_not_ready',
        missing: ['SUPABASE_URL', 'SUPABASE_SECRET_KEY'],
      };
    }

    const { count, data } = await supabase
      .from('sfx_library')
      .select('id', { count: 'exact' })
      .eq('is_active', true)
      .limit(1);

    const activeCount = typeof count === 'number' ? count : Array.isArray(data) ? data.length : 0;
    autoBootstrapAttempted = true;

    if (activeCount > 0) {
      return { triggered: false, reason: 'already_populated' };
    }

    if (getActiveSfxImportJob()) {
      return { triggered: false, reason: 'job_already_active' };
    }

    const batchRes = await startImportAllMissingPacks({
      includeStarter: true,
      triggeredBy: 'auto_bootstrap',
      env: options.env,
      supabaseClient: supabase,
      uploadToR2Fn: options.uploadToR2Fn,
      dnsLookup: options.dnsLookup,
      fetchImpl: options.fetchImpl,
      runPackOverrideFn: options.runPackOverrideFn,
    });

    if (batchRes.ok && batchRes.jobId) {
      console.log(
        `[sfxAutoBootstrap] Empty SFX Vault detected — started background bootstrap job ${batchRes.jobId} (${batchRes.queuedPacks.length} packs queued).`
      );
      return { triggered: true, reason: 'started', jobId: batchRes.jobId };
    }

    return { triggered: false, reason: 'storage_not_ready', missing: batchRes.missing };
  } catch (err) {
    autoBootstrapAttempted = true;
    console.warn(
      '[sfxAutoBootstrap] Auto-bootstrap check failed safely:',
      err instanceof Error ? err.message : String(err)
    );
    return { triggered: false, reason: 'storage_not_ready' };
  } finally {
    autoBootstrapInFlight = false;
  }
}

// ============================================================================
// MULTER DISK STORAGE HELPERS (STREAMS TO os.tmpdir(), NEVER BUFFERS IN RAM)
// ============================================================================

const zipDiskUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, os.tmpdir()),
    filename: (_req, _file, cb) => {
      cb(null, `youtumax-sfx-upload-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.zip`);
    },
  }),
  limits: {
    fileSize: MAX_ZIP_UPLOAD_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(String(file.originalname || '')).toLowerCase();
    const mime = String(file.mimetype || '').toLowerCase();
    if (ext === '.zip' || mime === 'application/zip' || mime === 'application/x-zip-compressed') {
      cb(null, true);
    } else {
      cb(new Error('Only .zip archive files are accepted.'));
    }
  },
});

const singleSoundsDiskUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, os.tmpdir()),
    filename: (_req, file, cb) => {
      const ext = path.extname(String(file.originalname || '')).toLowerCase();
      const safeExt = ALLOWED_SFX_EXTENSIONS.has(ext) ? ext : '.bin';
      cb(null, `youtumax-sfx-file-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${safeExt}`);
    },
  }),
  limits: {
    fileSize: MAX_SINGLE_SFX_BYTES,
    files: 20,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(String(file.originalname || '')).toLowerCase();
    if (ALLOWED_SFX_EXTENSIONS.has(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Only .mp3, .wav, and .ogg audio files are supported.'));
    }
  },
});

// ============================================================================
// PUBLIC / USER SFX CATALOG ROUTER (`/api/sfx`)
// ============================================================================

export type ParsedHttpByteRange =
  | { satisfiable: true; start: number; end: number }
  | { satisfiable: false };

/**
 * Parses an RFC 7233 single byte range (`bytes=start-end`, `bytes=start-`, or suffix `bytes=-N`)
 * against `totalBytes`. Supports audio metadata probes and browser timeline seeking cleanly.
 */
export function parseHttpByteRange(
  rangeHeader: string,
  totalBytes: number
): ParsedHttpByteRange {
  if (!Number.isInteger(totalBytes) || totalBytes <= 0) {
    return { satisfiable: false };
  }
  const trimmed = String(rangeHeader || '').trim();
  if (!/^bytes=/i.test(trimmed)) {
    return { satisfiable: false };
  }
  const firstSpec = trimmed.slice(6).split(',')[0]?.trim() || '';
  const match = firstSpec.match(/^(\d*)-(\d*)$/);
  if (!match) return { satisfiable: false };

  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return { satisfiable: false };

  // Suffix range: bytes=-N (last N bytes)
  if (!rawStart && rawEnd) {
    const suffixLength = Number.parseInt(rawEnd, 10);
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) {
      return { satisfiable: false };
    }
    const start = Math.max(0, totalBytes - suffixLength);
    return { satisfiable: true, start, end: totalBytes - 1 };
  }

  const start = Number.parseInt(rawStart, 10);
  const parsedEnd = rawEnd ? Number.parseInt(rawEnd, 10) : totalBytes - 1;
  if (!Number.isFinite(start) || !Number.isFinite(parsedEnd)) {
    return { satisfiable: false };
  }
  if (start < 0 || start >= totalBytes) {
    return { satisfiable: false };
  }
  const end = Math.min(totalBytes - 1, parsedEnd);
  if (end < start) {
    return { satisfiable: false };
  }
  return { satisfiable: true, start, end };
}

export interface ReadSfxAudioObjectResult {
  ok: boolean;
  buffer: Buffer | null;
  source?: 'r2_s3' | 'r2_worker' | 'public_url';
  error?: string;
}

/**
 * Reads an SFX audio file cleanly on the server without relying on browser R2 CORS:
 * 1. Direct server-side R2 S3 `GetObjectCommand` (works even on private buckets)
 * 2. SSRF-validated HTTPS fetch of normalized `public_url` (`r2.dev` — authoritative read path for Worker-only R2 setups)
 * 3. Cloudflare Worker R2 Bridge GET fallback ONLY if response is genuine audio (rejects text/JSON/HTML Worker responses!)
 */
export async function readSfxAudioObject(params: {
  r2Key?: string | null;
  publicUrl?: string | null;
  expectedExt?: string | null;
  /** Used by admin diagnostic inspector so corrupted objects already in R2 can still be inspected. */
  allowInvalidMagic?: boolean;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  dnsLookup?: DnsLookupFn;
}): Promise<ReadSfxAudioObjectResult> {
  const env = params.env ?? process.env;
  const cfg = getR2Config(env);
  const fetchFn = params.fetchImpl ?? fetch;
  let safeKey: string | null = null;
  if (params.r2Key) {
    try {
      safeKey = sanitizeR2Key(params.r2Key);
    } catch {
      safeKey = null;
    }
  }
  const extHint =
    String(params.expectedExt || '')
      .trim()
      .replace(/^\./, '')
      .toLowerCase() ||
    path.extname(String(safeKey || '')).replace(/^\./, '').toLowerCase() ||
    null;

  const isNonAudioContentType = (rawCt: string | null): boolean => {
    const ct = String(rawCt || '').toLowerCase();
    return ct.startsWith('text/') || ct.includes('application/json') || ct.includes('text/html');
  };

  let lastError = 'Could not read audio file from R2 storage.';
  let rawFallbackForInspect: { buffer: Buffer; source: 'r2_s3' | 'r2_worker' | 'public_url' } | null = null;

  // 1. Primary: Direct server-side R2 S3 GetObjectCommand (bypasses public bucket / CORS limits)
  if (safeKey && cfg.s3Configured && !getR2TlsCircuitStatus(cfg.endpoint, env).tripped) {
    const s3Client = getR2S3Client(env);
    if (s3Client) {
      try {
        const res = await s3Client.send(
          new GetObjectCommand({
            Bucket: cfg.bucketName,
            Key: safeKey,
          })
        );
        if (res.Body) {
          const bytes = await res.Body.transformToByteArray();
          if (bytes.byteLength > 0 && bytes.byteLength <= MAX_SINGLE_SFX_BYTES) {
            const buf = Buffer.from(bytes);
            if (hasValidAudioMagicBytes(buf, extHint)) {
              return { ok: true, buffer: buf, source: 'r2_s3' };
            }
            if (params.allowInvalidMagic) {
              rawFallbackForInspect = { buffer: buf, source: 'r2_s3' };
            }
            lastError = 'R2 S3 object failed audio magic-header validation.';
          } else {
            lastError = bytes.byteLength === 0 ? 'R2 object is empty.' : 'R2 audio object exceeds 15 MB limit.';
          }
        }
      } catch (err) {
        lastError = `[R2] ${sanitizeSfxErrorMessage(formatR2ErrorDetails(err, cfg.bucketName).formatted)}`;
      }
    }
  }

  // 2. Secondary: SSRF-safe HTTPS read of normalized public_url (authoritative read path when R2 Worker is PUT-only)
  const normalizedUrl = normalizeSfxPublicAudioUrl(
    { public_url: params.publicUrl, r2_key: safeKey },
    env
  );
  if (normalizedUrl) {
    try {
      const safeUrl = await isSafePublicUrl(normalizedUrl, {
        allowedProtocols: ['https:'],
        dnsLookup: params.dnsLookup,
      });
      if (safeUrl) {
        const { response: upstream } = await safeFetchPublicUrl(safeUrl.toString(), {
          allowedProtocols: ['https:'],
          timeoutMs: 15_000,
          dnsLookup: params.dnsLookup,
          fetchImpl: fetchFn,
        });
        if (upstream.ok) {
          const ct = upstream.headers.get('content-type');
          const arr = new Uint8Array(await upstream.arrayBuffer());
          if (arr.byteLength > 0 && arr.byteLength <= MAX_SINGLE_SFX_BYTES) {
            const buf = Buffer.from(arr);
            if (!isNonAudioContentType(ct) && hasValidAudioMagicBytes(buf, extHint)) {
              return { ok: true, buffer: buf, source: 'public_url' };
            }
            if (params.allowInvalidMagic && !rawFallbackForInspect) {
              rawFallbackForInspect = { buffer: buf, source: 'public_url' };
            }
            lastError = isNonAudioContentType(ct)
              ? `R2 public URL returned non-audio content-type (${ct}).`
              : 'R2 public URL returned bytes with invalid audio header.';
          } else {
            lastError = arr.byteLength === 0 ? 'Upstream audio response was empty.' : 'Audio file exceeds 15 MB limit.';
          }
        } else {
          lastError = `R2 public URL returned HTTP ${upstream.status}`;
        }
      }
    } catch (err) {
      lastError = sanitizeSfxErrorMessage(err);
    }
  }

  // 3. Tertiary: Cloudflare Worker R2 Bridge GET ONLY if it returns valid audio bytes (never accept text/JSON status responses!)
  if (safeKey && cfg.workerConfigured) {
    const workerUrl = buildR2WorkerUploadUrl(cfg.uploadWorkerUrl, safeKey);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const resp = await fetchFn(workerUrl, {
        method: 'GET',
        headers: { 'x-upload-secret': cfg.uploadSecret },
        signal: controller.signal,
      });
      if (resp.ok) {
        const ct = resp.headers.get('content-type');
        const arr = new Uint8Array(await resp.arrayBuffer());
        if (arr.byteLength > 0 && arr.byteLength <= MAX_SINGLE_SFX_BYTES) {
          const buf = Buffer.from(arr);
          if (!isNonAudioContentType(ct) && hasValidAudioMagicBytes(buf, extHint)) {
            return { ok: true, buffer: buf, source: 'r2_worker' };
          }
          if (params.allowInvalidMagic && !rawFallbackForInspect) {
            rawFallbackForInspect = { buffer: buf, source: 'r2_worker' };
          }
          lastError = isNonAudioContentType(ct)
            ? `R2 Worker GET returned non-audio content-type (${ct}).`
            : 'R2 Worker GET returned bytes with invalid audio header.';
        }
      } else {
        lastError = `R2 Worker returned HTTP ${resp.status}`;
      }
    } catch (err) {
      lastError = sanitizeSfxErrorMessage(err);
    } finally {
      clearTimeout(timer);
    }
  }

  if (params.allowInvalidMagic && rawFallbackForInspect) {
    return {
      ok: true,
      buffer: rawFallbackForInspect.buffer,
      source: rawFallbackForInspect.source,
    };
  }

  return { ok: false, buffer: null, error: lastError };
}

export interface CreateSfxRouterOptions {
  supabaseClient?: SupabaseClient | null;
  env?: NodeJS.ProcessEnv;
  uploadToR2Fn?: typeof uploadSfxBufferToR2;
  readSfxObjectFn?: typeof readSfxAudioObject;
  dnsLookup?: DnsLookupFn;
  fetchImpl?: typeof fetch;
  enableLazyBootstrap?: boolean;
}

export function createSfxRouter(
  overrideOrOptions?: SupabaseClient | null | CreateSfxRouterOptions
): express.Router {
  const router = express.Router();
  const isOptsObj =
    overrideOrOptions &&
    typeof overrideOrOptions === 'object' &&
    !('from' in overrideOrOptions);
  const opts: CreateSfxRouterOptions = isOptsObj
    ? (overrideOrOptions as CreateSfxRouterOptions)
    : { supabaseClient: (overrideOrOptions as SupabaseClient | null) ?? undefined };

  // Browse / search active SFX catalog + category counts + live auto-bootstrap status
  router.get('/', requireVerifiedUserOrGuest, async (req: AuthRequest, res: Response) => {
    try {
      const callerIsAdmin = Boolean(req.verifiedActor?.isAdmin);
      const supabase = opts.supabaseClient ?? getSfxSupabaseAdminClient(opts.env);
      const readiness = await getSfxStorageReadiness({
        env: opts.env,
        supabaseClient: supabase,
        skipDbPing: !supabase,
      });

      if (!supabase) {
        return res.json({
          ok: true,
          items: [],
          total: 0,
          totalActive: 0,
          categoryCounts: {},
          categories: SFX_CATEGORIES,
          storageReady: readiness.ready,
          ...(callerIsAdmin
            ? {
                bootstrapStatus: buildSfxBootstrapStatusSnapshot(),
                ...(!readiness.ready ? { missingConfigKeys: readiness.missing } : {}),
              }
            : {}),
        });
      }

      const rawCategory = String(req.query.category || '').trim().toLowerCase();
      const rawQuery = String(req.query.q || '').trim().toLowerCase().slice(0, 120);
      const rawSource = String(req.query.source || '').trim().slice(0, 100);
      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 80));
      const offset = Math.max(0, Number(req.query.offset) || 0);

      let query = supabase
        .from('sfx_library')
        .select('*', { count: 'exact' })
        .eq('is_active', true);

      if (rawCategory && rawCategory !== 'all' && SFX_CATEGORY_ID_SET.has(rawCategory)) {
        query = query.eq('category', rawCategory);
      }
      if (rawSource) {
        query = query.eq('source_name', rawSource);
      }

      const { data: rowsData, count, error } = await query
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);

      if (error) {
        return res.status(500).json({ ok: false, error: `Could not load SFX catalog: ${error.message}` });
      }

      let items = ((rowsData || []) as SfxLibraryRow[]).map((row) => {
        const normalizedUrl = normalizeSfxPublicAudioUrl(row, opts.env);
        const { ext, mimeType } = resolveSfxAudioMimeType(row.file_format || row.file_ext, row.r2_key);
        return {
          ...row,
          public_url: normalizedUrl || row.public_url || '',
          audio_url: normalizedUrl || row.audio_url || row.public_url || '',
          audioUrl: normalizedUrl || row.audio_url || row.public_url || '',
          file_format: row.file_format || ext,
          file_ext: row.file_format || row.file_ext || ext,
          mime_type: mimeType,
        };
      });
      if (rawQuery) {
        const terms = rawQuery.split(/\s+/).filter(Boolean);
        items = items.filter((item) => {
          const hay = `${item.title || ''} ${item.category || ''} ${item.source_name || ''} ${(item.tags || []).join(' ')}`.toLowerCase();
          return terms.every((t) => hay.includes(t));
        });
      }

      // Compute category counts across active catalog
      const { data: catRows } = await supabase
        .from('sfx_library')
        .select('category')
        .eq('is_active', true)
        .limit(5000);

      const totalActive = (catRows || []).length;
      const categoryCounts: Record<string, number> = {};
      for (const row of (catRows || []) as Array<{ category?: string }>) {
        const cat = String(row.category || '');
        if (cat) categoryCounts[cat] = (categoryCounts[cat] || 0) + 1;
      }

      // Lazy non-blocking auto-bootstrap trigger if vault is empty on cold-start / first visit
      if (
        opts.enableLazyBootstrap !== false &&
        totalActive === 0 &&
        !autoBootstrapAttempted &&
        readiness.ready &&
        !getActiveSfxImportJob()
      ) {
        void maybeAutoBootstrapSfxVault({
          env: opts.env,
          supabaseClient: supabase,
          uploadToR2Fn: opts.uploadToR2Fn,
          dnsLookup: opts.dnsLookup,
          fetchImpl: opts.fetchImpl,
        });
      }

      return res.json({
        ok: true,
        items,
        total: rawQuery ? items.length : (count ?? items.length),
        totalActive,
        categoryCounts,
        categories: SFX_CATEGORIES,
        storageReady: readiness.ready,
        isAdmin: Boolean(callerIsAdmin),
        ...(callerIsAdmin
          ? {
              bootstrapStatus: buildSfxBootstrapStatusSnapshot(),
              ...(!readiness.ready ? { missingConfigKeys: readiness.missing } : {}),
            }
          : {}),
      });
    } catch (err) {
      console.error('[sfx] GET /api/sfx error:', err);
      return res.status(500).json({ ok: false, error: 'Failed to load SFX Vault.' });
    }
  });

  // Authenticated inline audio preview stream (fetches from server-side R2; works even without R2 CORS; does NOT increment download_count)
  router.get('/:id/preview', requireVerifiedUserOrGuest, async (req: AuthRequest, res: Response) => {
    try {
      const supabase = opts.supabaseClient ?? getSfxSupabaseAdminClient(opts.env);
      const id = String(req.params.id || '').trim();
      if (!supabase || !id) {
        return res.status(404).json({ ok: false, error: 'Sound effect not found.' });
      }

      const { data, error } = await supabase
        .from('sfx_library')
        .select('id, title, slug, r2_key, public_url, file_format')
        .eq('id', id)
        .eq('is_active', true)
        .maybeSingle();

      if (error || !data || (!data.r2_key && !data.public_url)) {
        return res.status(404).json({ ok: false, error: 'Sound effect not found.' });
      }

      const { ext, mimeType } = resolveSfxAudioMimeType(data.file_format, data.r2_key);
      const reader = opts.readSfxObjectFn ?? readSfxAudioObject;
      const audioRes = await reader({
        r2Key: data.r2_key,
        publicUrl: data.public_url,
        expectedExt: ext,
        env: opts.env,
        fetchImpl: opts.fetchImpl,
        dnsLookup: opts.dnsLookup,
      });

      if (!audioRes.ok || !audioRes.buffer || audioRes.buffer.byteLength === 0) {
        return res.status(502).json({
          ok: false,
          error: sanitizeSfxErrorMessage(audioRes.error || 'Could not load audio preview from storage.'),
        });
      }

      const audioBuf = audioRes.buffer;
      const safeName = `${slugifySfxToken(String(data.title || data.slug || 'sfx'), 64)}.${ext}`;

      res.setHeader('Content-Type', mimeType);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
      res.setHeader('Cache-Control', 'private, max-age=3600');

      const rangeHeader = String(req.headers.range || '').trim();
      if (rangeHeader.toLowerCase().startsWith('bytes=')) {
        const total = audioBuf.byteLength;
        const parsedRange = parseHttpByteRange(rangeHeader, total);
        if (parsedRange.satisfiable) {
          const slice = audioBuf.subarray(parsedRange.start, parsedRange.end + 1);
          res.status(206);
          res.setHeader('Content-Range', `bytes ${parsedRange.start}-${parsedRange.end}/${total}`);
          res.setHeader('Content-Length', String(slice.byteLength));
          return res.end(slice);
        }
        res.status(416);
        res.setHeader('Content-Range', `bytes */${total}`);
        return res.end();
      }

      res.setHeader('Content-Length', String(audioBuf.byteLength));
      return res.status(200).end(audioBuf);
    } catch (err) {
      console.error('[sfx] GET /api/sfx/:id/preview error:', err);
      if (!res.headersSent) {
        return res.status(500).json({ ok: false, error: 'Audio preview failed.' });
      }
    }
  });

  // Safe download proxy for SFX files (forces attachment filename cleanly)
  router.get('/:id/download', requireVerifiedUserOrGuest, async (req: AuthRequest, res: Response) => {
    try {
      const supabase = opts.supabaseClient ?? getSfxSupabaseAdminClient(opts.env);
      const id = String(req.params.id || '').trim();
      if (!supabase || !id) {
        return res.status(404).json({ ok: false, error: 'Sound effect not found.' });
      }

      const { data, error } = await supabase
        .from('sfx_library')
        .select('id, title, slug, r2_key, public_url, file_format, download_count')
        .eq('id', id)
        .eq('is_active', true)
        .maybeSingle();

      if (error || !data || (!data.r2_key && !data.public_url)) {
        return res.status(404).json({ ok: false, error: 'Sound effect not found.' });
      }

      const { ext, mimeType } = resolveSfxAudioMimeType(data.file_format, data.r2_key);
      const reader = opts.readSfxObjectFn ?? readSfxAudioObject;
      const audioRes = await reader({
        r2Key: data.r2_key,
        publicUrl: data.public_url,
        expectedExt: ext,
        env: opts.env,
        fetchImpl: opts.fetchImpl,
        dnsLookup: opts.dnsLookup,
      });

      if (!audioRes.ok || !audioRes.buffer || audioRes.buffer.byteLength === 0) {
        return res.status(502).json({ ok: false, error: 'Could not stream sound file.' });
      }
      const safeName = `${slugifySfxToken(String(data.title || data.slug || 'sfx'), 64)}.${ext}`;
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Content-Length', String(audioRes.buffer.byteLength));
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      res.setHeader('Cache-Control', 'private, max-age=3600');

      res.status(200).end(audioRes.buffer);

      // Fire-and-forget download counter bump
      void supabase
        .from('sfx_library')
        .update({ download_count: (Number(data.download_count) || 0) + 1 })
        .eq('id', id);
    } catch (err) {
      console.error('[sfx] GET /api/sfx/:id/download error:', err);
      if (!res.headersSent) {
        return res.status(500).json({ ok: false, error: 'Download failed.' });
      }
    }
  });

  // Auto-match SFX cues from Script Studio / Storyboard text & explicit cue arrays (zero LLM calls)
  router.post('/match', requireVerifiedUserOrGuest, async (req: AuthRequest, res: Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;

      if (body.text !== undefined && typeof body.text !== 'string') {
        return res.status(400).json({ ok: false, error: 'Field "text" must be a string.' });
      }
      const text = typeof body.text === 'string' ? body.text : '';
      if (text.length > SFX_MATCH_MAX_TEXT_CHARS) {
        return res.status(400).json({
          ok: false,
          error: `Text payload exceeds maximum length of ${SFX_MATCH_MAX_TEXT_CHARS.toLocaleString()} characters.`,
        });
      }

      let cuesInput: string[] | undefined;
      if (body.cues !== undefined) {
        if (!Array.isArray(body.cues)) {
          return res.status(400).json({ ok: false, error: 'Field "cues" must be an array of strings.' });
        }
        if (body.cues.length > SFX_MATCH_MAX_EXPLICIT_CUES) {
          return res.status(400).json({
            ok: false,
            error: `Field "cues" exceeds maximum of ${SFX_MATCH_MAX_EXPLICIT_CUES} items.`,
          });
        }
        cuesInput = body.cues.map((c) => String(c ?? '').slice(0, 160));
      }

      const title = typeof body.title === 'string' ? body.title.slice(0, 240) : undefined;
      const rawLimit = Number(body.limitPerCue);
      const limitPerCue = Number.isFinite(rawLimit) ? Math.min(5, Math.max(1, Math.round(rawLimit))) : 2;

      const detectedCues = extractSfxCuesFromText({
        text,
        cues: cuesInput,
        title,
      });

      const matchResult = await matchSfxForCues(detectedCues, limitPerCue, {
        supabaseClient: opts.supabaseClient,
        env: opts.env,
      });

      return res.status(200).json({
        ok: true,
        ...matchResult,
      });
    } catch (err) {
      console.error('[sfx] POST /api/sfx/match error:', err);
      return res.status(500).json({ ok: false, error: 'Failed to match SFX cues.' });
    }
  });

  // Bundle up to 30 selected SFX files (max 50 MB uncompressed) + LICENSE-CC0.txt into a binary .zip
  router.post('/bundle-zip', requireVerifiedUserOrGuest, async (req: AuthRequest, res: Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      if (!Array.isArray(body.sfxIds)) {
        return res.status(400).json({ ok: false, error: 'Field "sfxIds" must be a non-empty array.' });
      }
      const sfxIds = body.sfxIds.map((id) => String(id ?? '').trim()).filter(Boolean);
      const packName = typeof body.packName === 'string' ? body.packName.slice(0, 120) : undefined;

      const bundled = await buildSfxZipBuffer(sfxIds, packName, {
        supabaseClient: opts.supabaseClient,
        env: opts.env,
        readSfxObjectFn: opts.readSfxObjectFn,
        fetchImpl: opts.fetchImpl,
        dnsLookup: opts.dnsLookup,
      });

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${bundled.fileName}"`);
      res.setHeader('Content-Length', String(bundled.buffer.byteLength));
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-SFX-Bundled-Count', String(bundled.fileCount));
      return res.status(200).end(bundled.buffer);
    } catch (err) {
      if (err instanceof SfxZipValidationError) {
        return res.status(err.statusCode).json({ ok: false, error: err.message });
      }
      console.error('[sfx] POST /api/sfx/bundle-zip error:', err);
      if (!res.headersSent) {
        return res.status(500).json({ ok: false, error: 'Failed to generate SFX ZIP pack.' });
      }
    }
  });

  return router;
}

// ============================================================================
// DETERMINISTIC CUE EXTRACTION, MATCHING & ZIP PACK BUNDLING (SET 6D)
// ============================================================================

export const SFX_CATALOG_CACHE_TTL_MS = 60_000;
export const SFX_MATCH_MAX_CUES = 12;
export const SFX_MATCH_MAX_TEXT_CHARS = 50_000;
export const SFX_MATCH_MAX_EXPLICIT_CUES = 25;
export const SFX_MATCH_MAX_RECOMMENDED = 15;
export const SFX_ZIP_MAX_FILES = 30;
export const SFX_ZIP_MAX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024; // 50 MB
const SFX_ZIP_READ_CONCURRENCY = 4;

let cachedActiveSfxCatalog: { rows: SfxCatalogItem[]; fetchedAt: number } | null = null;

export function invalidateSfxCatalogCache(): void {
  cachedActiveSfxCatalog = null;
}

export class SfxZipValidationError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'SfxZipValidationError';
    this.statusCode = statusCode;
  }
}

// High-signal editing & sound-design keywords (phrases before single words)
const HIGH_SIGNAL_SFX_KEYWORDS: readonly string[] = [
  'fast whoosh',
  'whip pan',
  'bass drop',
  'sub drop',
  'camera shutter',
  'record scratch',
  'tape stop',
  'text pop',
  'room tone',
  'glitch transition',
  'reverse cymbal',
  'whoosh',
  'swoosh',
  'transition',
  'riser',
  'tension',
  'swell',
  'impact',
  'hit',
  'slam',
  'shutter',
  'camera',
  'click',
  'pop',
  'notification',
  'typing',
  'keyboard',
  'glitch',
  'static',
  'tape',
  'rewind',
  'ding',
  'chime',
  'bell',
  'heartbeat',
  'footstep',
  'door',
  'writing',
  'paper',
  'rain',
  'wind',
  'drone',
  'ambient',
];

// Non-audio delivery/camera stage directions to ignore inside square brackets like [pause] or [lean in]
const NON_AUDIO_BRACKET_PATTERNS: readonly RegExp[] = [
  /^(pause|beat|breathe|breath|smile|smirk|nod|lean\s+in|look\s+at\s+camera|eye\s+contact|point|gesture|hold|silence|cut|jump\s+cut|b-?roll|cut\s+to\b|close\s*-?\s*up|wide\s+shot|medium\s+shot|pov|ecu|cu|mcu|ms|ws|ots|on-?screen\s+text|caption|hook|cta|outro|intro|end\s+card|text\s+overlay)$/i,
  /^\d{1,2}:\d{2}(?:\s*[-–]\s*\d{1,2}:\d{2})?$/, // timecodes like [0:00-0:03]
  /^(?:0?\d|\d{2})s(?:\s*[-–]\s*\d+s)?$/i, // [0s-3s]
];

const AUDIO_BRACKET_HINT_RE =
  /\b(sfx|sound|audio|whoosh|woosh|swoosh|swish|whip|pan|swipe|sweep|transition|riser|build|swell|suspense|tension|impact|hit|slam|punch|boom|sub|drop|thud|bass|click|pop|tap|button|notif|notification|alert|ui|shutter|camera|lens|snap|typing|keyboard|key|glitch|static|buzz|error|tape|vhs|rewind|scratch|chime|ding|bell|ping|sparkle|heartbeat|footstep|door|paper|page|writing|rain|wind|drone|ambient|ambience|room\s*tone|foley|clap|applause|swoop|stinger|cinematic|braam|vinyl|crackle)\b/i;

function normalizeCueCandidate(raw: string): string {
  return String(raw || '')
    .replace(/^[\s\[\(\{•\-–—*]+/, '')
    .replace(/[\s\]\)\}.,;!?]+$/, '')
    .replace(/^(?:sfx|sound(?:\s+effect|\s+cue)?|audio(?:\s+cue)?)\s*[:\-–]\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 72);
}

function isUsableCueLabel(cleaned: string): boolean {
  if (!cleaned || cleaned.length < 2) return false;
  if (/^(none|n\/a|na|null|nil|tbd|music\s+only|no\s+sfx|dialogue|talking\s+head|voiceover|vo)$/i.test(cleaned)) {
    return false;
  }
  for (const re of NON_AUDIO_BRACKET_PATTERNS) {
    if (re.test(cleaned)) return false;
  }
  return true;
}

/**
 * Deterministic zero-LLM extractor that pulls explicit SFX/audio cues from
 * Storyboard fields, bracketed tags (`[fast whoosh]`, `(SFX: riser)`), prefixed lines
 * (`SFX: camera shutter`), and falls back to high-signal editing keywords when fewer
 * than 3 explicit cues are found. Deduplicates case-insensitively and caps at 12 cues.
 */
export function extractSfxCuesFromText(input: {
  text?: string;
  cues?: string[];
  title?: string;
}): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  const pushCue = (raw: string): void => {
    if (result.length >= SFX_MATCH_MAX_CUES) return;
    const cleaned = normalizeCueCandidate(raw);
    if (!isUsableCueLabel(cleaned)) return;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    result.push(cleaned);
  };

  const splitAndPushCompound = (raw: string): void => {
    const parts = String(raw || '').split(/\s*(?:[;\n|+]|\s+&\s+|,\s*)\s*/);
    for (const part of parts) {
      if (result.length >= SFX_MATCH_MAX_CUES) break;
      const cleaned = normalizeCueCandidate(part);
      // Avoid splitting long natural sentences unless clearly audio-related
      if (cleaned.split(' ').length > 7 && !AUDIO_BRACKET_HINT_RE.test(cleaned)) continue;
      pushCue(cleaned);
    }
  };

  // 1. Explicit cues array (e.g. Storyboard audio/SFX cue fields or Script audioOrCutCue)
  if (Array.isArray(input.cues)) {
    for (const rawCue of input.cues) {
      if (result.length >= SFX_MATCH_MAX_CUES) break;
      const str = String(rawCue || '').trim();
      if (!str) continue;
      // Extract any bracketed or prefixed fragments inside explicit cue strings first
      let foundNested = false;
      const nestedBracketRe = /\[([^\[\]\n]{2,64})\]/g;
      let bm: RegExpExecArray | null;
      while ((bm = nestedBracketRe.exec(str)) !== null) {
        if (AUDIO_BRACKET_HINT_RE.test(bm[1])) {
          foundNested = true;
          pushCue(bm[1]);
        }
      }
      if (!foundNested) {
        splitAndPushCompound(str);
      }
    }
  }

  const rawText = String(input.text || '');
  const titleText = String(input.title || '');
  const explicitScanSource = [titleText, rawText].filter(Boolean).join('\n');

  if (explicitScanSource) {
    // 2a. Bracketed audio tags: [whoosh], [fast whoosh], [SFX: sub drop], [camera shutter]
    const bracketRe = /\[([^\[\]\n]{2,64})\]/g;
    let m: RegExpExecArray | null;
    while ((m = bracketRe.exec(explicitScanSource)) !== null && result.length < SFX_MATCH_MAX_CUES) {
      const inner = m[1].trim();
      const hasPrefix = /^(?:sfx|sound|audio)\s*[:\-]/i.test(inner);
      if (hasPrefix || AUDIO_BRACKET_HINT_RE.test(inner)) {
        splitAndPushCompound(inner);
      }
    }

    // 2b. Parenthesized audio tags: (SFX: riser), (Sound: shutter)
    const parenRe = /\((?:sfx|sound(?:\s+effect|\s+cue)?|audio(?:\s+cue)?)\s*[:\-]\s*([^()\n]{2,64})\)/gi;
    while ((m = parenRe.exec(explicitScanSource)) !== null && result.length < SFX_MATCH_MAX_CUES) {
      splitAndPushCompound(m[1]);
    }

    // 2c. Prefixed lines / inline segments: SFX: ..., Sound: ..., Audio: ...
    const prefixRe = /(?:^|[\n|;•])\s*(?:sfx|sound(?:\s+effect|\s+cue)?|audio(?:\s+cue)?)\s*:\s*([^\n|;]{2,80})/gim;
    while ((m = prefixRe.exec(explicitScanSource)) !== null && result.length < SFX_MATCH_MAX_CUES) {
      splitAndPushCompound(m[1]);
    }
  }

  // 3. Fallback keyword scan when explicit cues yield fewer than 3 matches
  if (result.length < 3 && explicitScanSource) {
    const lowerHay = explicitScanSource.toLowerCase();
    for (const kw of HIGH_SIGNAL_SFX_KEYWORDS) {
      if (result.length >= SFX_MATCH_MAX_CUES) break;
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const kwRe = new RegExp(`\\b${escaped}s?\\b`, 'i');
      if (kwRe.test(lowerHay)) {
        // Avoid adding single-word fallback if a more specific cue already contains it
        const alreadyCovered = result.some((existing) => existing.toLowerCase().includes(kw));
        if (!alreadyCovered) {
          pushCue(kw);
        }
      }
    }
  }

  return result.slice(0, SFX_MATCH_MAX_CUES);
}

interface SfxIntentRule {
  triggers: readonly string[];
  primaryCategories: readonly SfxCategoryId[];
  secondaryCategories: readonly SfxCategoryId[];
  relatedKeywords: readonly string[];
}

const SFX_INTENT_RULES: readonly SfxIntentRule[] = [
  {
    triggers: ['whoosh', 'woosh', 'swoosh', 'swish', 'whip', 'pan', 'swipe', 'sweep', 'flyby', 'transition', 'zoom', 'slide'],
    primaryCategories: ['whooshes', 'transitions'],
    secondaryCategories: ['risers'],
    relatedKeywords: ['whoosh', 'swoosh', 'sweep', 'whip', 'air', 'transition', 'flyby', 'cut'],
  },
  {
    triggers: ['riser', 'build', 'swell', 'suspense', 'tension', 'uplift', 'reverse', 'ascend'],
    primaryCategories: ['risers', 'cinematic'],
    secondaryCategories: ['transitions'],
    relatedKeywords: ['riser', 'swell', 'build', 'tension', 'uplift', 'reverse', 'cinematic'],
  },
  {
    triggers: ['impact', 'hit', 'slam', 'punch', 'boom', 'sub', 'drop', 'thud', 'bass', 'stomp', 'crash', 'smash'],
    primaryCategories: ['impacts'],
    secondaryCategories: ['cinematic'],
    relatedKeywords: ['impact', 'hit', 'slam', 'sub', 'bass', 'drop', 'punch', 'thud', 'boom'],
  },
  {
    triggers: ['click', 'pop', 'tap', 'button', 'notification', 'notif', 'alert', 'ui', 'text', 'bubble', 'tick', 'switch', 'toggle', 'menu', 'blip'],
    primaryCategories: ['ui_clicks'],
    secondaryCategories: ['accents'],
    relatedKeywords: ['click', 'pop', 'tap', 'ui', 'bubble', 'notification', 'tick', 'switch'],
  },
  {
    triggers: ['shutter', 'camera', 'lens', 'snap', 'film', 'typing', 'keyboard', 'key', 'footstep', 'door', 'paper', 'page', 'writing', 'foley', 'heartbeat', 'applause', 'clap', 'glass'],
    primaryCategories: ['foley'],
    secondaryCategories: ['ui_clicks'],
    relatedKeywords: ['shutter', 'camera', 'key', 'tap', 'page', 'flip', 'door', 'footstep', 'foley', 'typing'],
  },
  {
    triggers: ['glitch', 'static', 'error', 'buzz', 'distortion', 'tape', 'vhs', 'rewind', 'vinyl', 'crackle', 'scratch', 'stutter', 'radio'],
    primaryCategories: ['glitches'],
    secondaryCategories: ['transitions'],
    relatedKeywords: ['glitch', 'static', 'tape', 'stop', 'vinyl', 'scratch', 'rewind', 'buzz', 'digital'],
  },
  {
    triggers: ['chime', 'ding', 'bell', 'ping', 'success', 'sparkle', 'accent', 'coin', 'reveal', 'tada', 'stinger'],
    primaryCategories: ['accents'],
    secondaryCategories: ['cinematic', 'ui_clicks'],
    relatedKeywords: ['bell', 'chime', 'ding', 'accent', 'sparkle', 'ping', 'metric', 'reveal'],
  },
  {
    triggers: ['ambience', 'ambient', 'room', 'tone', 'rain', 'night', 'wind', 'street', 'drone', 'hum', 'pad', 'atmosphere', 'bed', 'forest', 'city'],
    primaryCategories: ['ambience'],
    secondaryCategories: ['cinematic'],
    relatedKeywords: ['ambience', 'drone', 'rain', 'room', 'texture', 'wind', 'pad', 'bed'],
  },
];

function tokenizeSfxText(input: string): string[] {
  return String(input || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((tok) => tok.length >= 2);
}

function normalizeCatalogRow(row: SfxLibraryRow, env?: NodeJS.ProcessEnv): SfxCatalogItem {
  const normalizedUrl = normalizeSfxPublicAudioUrl(row, env);
  const { ext, mimeType } = resolveSfxAudioMimeType(row.file_format || row.file_ext, row.r2_key);
  return {
    ...row,
    tags: Array.isArray(row.tags) ? row.tags : [],
    public_url: normalizedUrl || row.public_url || '',
    audio_url: normalizedUrl || row.audio_url || row.public_url || '',
    audioUrl: normalizedUrl || row.audio_url || row.public_url || '',
    file_format: row.file_format || ext,
    file_ext: row.file_format || row.file_ext || ext,
    mime_type: mimeType,
  };
}

async function loadActiveSfxCatalogMetadata(options: {
  supabaseClient?: SupabaseClient | null;
  env?: NodeJS.ProcessEnv;
} = {}): Promise<SfxCatalogItem[]> {
  const usingDefaultSingleton = !options.supabaseClient;
  const now = Date.now();
  if (
    usingDefaultSingleton &&
    cachedActiveSfxCatalog &&
    now - cachedActiveSfxCatalog.fetchedAt < SFX_CATALOG_CACHE_TTL_MS
  ) {
    return cachedActiveSfxCatalog.rows;
  }

  const supabase = options.supabaseClient ?? getSfxSupabaseAdminClient(options.env);
  if (!supabase) return [];

  const fullCols =
    'id, slug, title, category, subcategory, tags, mood, duration_ms, file_format, file_size_bytes, r2_key, public_url, license_type, source_name, is_active';
  const fallbackCols =
    'id, slug, title, category, tags, duration_ms, file_format, file_size_bytes, r2_key, public_url, license_type, source_name, is_active';

  const primary = await supabase
    .from('sfx_library')
    .select(fullCols)
    .eq('is_active', true)
    .limit(5000);

  let rawRows: unknown[] | null = primary.data as unknown[] | null;
  let error = primary.error;

  if (error && extractMissingSchemaColumn(error)) {
    const retry = await supabase
      .from('sfx_library')
      .select(fallbackCols)
      .eq('is_active', true)
      .limit(5000);
    rawRows = retry.data as unknown[] | null;
    error = retry.error;
  }

  if (error || !Array.isArray(rawRows)) {
    return [];
  }

  const normalized = (rawRows as SfxLibraryRow[]).map((row) =>
    normalizeCatalogRow(row, options.env)
  );

  if (usingDefaultSingleton) {
    cachedActiveSfxCatalog = { rows: normalized, fetchedAt: now };
  }
  return normalized;
}

/**
 * Deterministic in-memory matcher scoring active `public.sfx_library` rows against extracted cues.
 * Prefers exact title/tag matches > canonical category intent > token overlap, and avoids repeating
 * the exact same sound across cues when strong alternatives exist.
 */
export async function matchSfxForCues(
  cues: string[],
  limitPerCue = 2,
  options: {
    supabaseClient?: SupabaseClient | null;
    env?: NodeJS.ProcessEnv;
    catalogOverride?: SfxCatalogItem[];
  } = {}
): Promise<SfxMatchResponse> {
  const safeLimit = Math.min(5, Math.max(1, Math.round(limitPerCue) || 2));
  const cleanCues: string[] = [];
  const seenCueKeys = new Set<string>();
  for (const raw of Array.isArray(cues) ? cues : []) {
    const cleaned = normalizeCueCandidate(raw);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seenCueKeys.has(key)) continue;
    seenCueKeys.add(key);
    cleanCues.push(cleaned);
    if (cleanCues.length >= SFX_MATCH_MAX_CUES) break;
  }

  if (cleanCues.length === 0) {
    return { cuesDetected: [], matches: [], recommendedPack: [] };
  }

  const catalog = options.catalogOverride
    ? options.catalogOverride.map((row) => normalizeCatalogRow(row, options.env))
    : await loadActiveSfxCatalogMetadata({
        supabaseClient: options.supabaseClient,
        env: options.env,
      });

  if (catalog.length === 0) {
    return {
      cuesDetected: cleanCues,
      matches: cleanCues.map((cue) => ({ cue, items: [] })),
      recommendedPack: [],
    };
  }

  // Pre-index catalog entries once per call for < 5ms scoring across hundreds of items
  const indexed = catalog.map((item) => {
    const titleLower = String(item.title || '').toLowerCase();
    const slugLower = String(item.slug || '').toLowerCase();
    const subLower = String(item.subcategory || '').toLowerCase();
    const moodLower = String(item.mood || '').toLowerCase();
    const tagsLower = (item.tags || []).map((t) => String(t || '').toLowerCase());
    const tokenSet = new Set<string>([
      ...tokenizeSfxText(titleLower),
      ...tokenizeSfxText(slugLower),
      ...tokenizeSfxText(subLower),
      ...tokenizeSfxText(moodLower),
      ...tagsLower.flatMap((t) => tokenizeSfxText(t)),
    ]);
    const combinedText = `${titleLower} ${slugLower} ${subLower} ${moodLower} ${tagsLower.join(' ')}`;
    return { item, titleLower, slugLower, tagsLower, tokenSet, combinedText };
  });

  const usedPrimaryIds = new Set<string>();
  const matches: MatchedSfxCueGroup[] = [];
  const recommendedPack: SfxCatalogItem[] = [];
  const recommendedIds = new Set<string>();

  for (const cue of cleanCues) {
    const cueLower = cue.toLowerCase();
    const cueTokens = tokenizeSfxText(cueLower);

    const primaryCategories = new Set<SfxCategoryId>();
    const secondaryCategories = new Set<SfxCategoryId>();
    const relatedKeywords = new Set<string>();

    for (const rule of SFX_INTENT_RULES) {
      const triggered = rule.triggers.some(
        (tr) => cueLower.includes(tr) || cueTokens.includes(tr)
      );
      if (triggered) {
        for (const c of rule.primaryCategories) primaryCategories.add(c);
        for (const c of rule.secondaryCategories) secondaryCategories.add(c);
        for (const kw of rule.relatedKeywords) relatedKeywords.add(kw);
      }
    }

    const scored: Array<{ item: SfxCatalogItem; score: number }> = [];

    for (const entry of indexed) {
      let score = 0;

      // 1. Exact phrase match in title / slug / tags
      if (
        entry.titleLower === cueLower ||
        entry.titleLower.includes(cueLower) ||
        entry.slugLower.includes(cueLower.replace(/\s+/g, '-')) ||
        entry.tagsLower.includes(cueLower)
      ) {
        score += 100;
      }

      // 2. Token matches against title/tags/subcategory/mood
      for (const tok of cueTokens) {
        if (entry.tokenSet.has(tok)) {
          score += 35;
        } else if (tok.length >= 3 && entry.combinedText.includes(tok)) {
          score += 18;
        }
      }

      // 3. Canonical category intent match
      if (primaryCategories.has(entry.item.category)) {
        score += 45;
      } else if (secondaryCategories.has(entry.item.category)) {
        score += 24;
      }

      // 4. Related synonym keyword overlap (capped)
      let synonymBonus = 0;
      for (const kw of relatedKeywords) {
        if (entry.tokenSet.has(kw)) {
          synonymBonus += 12;
          if (synonymBonus >= 36) break;
        }
      }
      score += synonymBonus;

      if (score <= 0) continue;

      // 5. Diversity adjustment: nudge down items already picked for earlier cues when alternatives exist
      const effectiveScore = usedPrimaryIds.has(entry.item.id) ? score - 28 : score;
      scored.push({ item: entry.item, score: effectiveScore });
    }

    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return String(a.item.title || '').localeCompare(String(b.item.title || ''));
    });

    const topItems = scored.slice(0, safeLimit).map((s) => s.item);
    matches.push({ cue, items: topItems });

    if (topItems.length > 0) {
      const preferred = topItems.find((it) => !usedPrimaryIds.has(it.id)) ?? topItems[0];
      usedPrimaryIds.add(preferred.id);
      if (!recommendedIds.has(preferred.id) && recommendedPack.length < SFX_MATCH_MAX_RECOMMENDED) {
        recommendedIds.add(preferred.id);
        recommendedPack.push(preferred);
      }
    }
  }

  return {
    cuesDetected: cleanCues,
    matches,
    recommendedPack,
  };
}

export function sanitizeSfxZipPackFileName(packName?: string | null): string {
  const stripped = String(packName || '').replace(/\.zip$/i, '').trim();
  if (!stripped) {
    return 'youtumax-sfx-pack.zip';
  }
  const cleaned = slugifySfxToken(stripped, 56)
    .replace(/-sfx-pack$/i, '')
    .replace(/-+$/g, '');
  return `${cleaned || 'youtumax'}-sfx-pack.zip`;
}

/**
 * Bundles up to 30 active SFX files (max 50 MB total uncompressed) from Cloudflare R2
 * plus a `LICENSE-CC0.txt` manifest into a raw binary `.zip` Buffer via JSZip.
 */
export async function buildSfxZipBuffer(
  sfxIds: string[],
  packName?: string,
  options: {
    supabaseClient?: SupabaseClient | null;
    env?: NodeJS.ProcessEnv;
    readSfxObjectFn?: typeof readSfxAudioObject;
    fetchImpl?: typeof fetch;
    dnsLookup?: DnsLookupFn;
    maxUncompressedBytes?: number;
  } = {}
): Promise<{ buffer: Buffer; fileName: string; fileCount: number }> {
  const uniqueIds = Array.from(
    new Set(
      (Array.isArray(sfxIds) ? sfxIds : [])
        .map((id) => String(id ?? '').trim())
        .filter((id) => id.length > 0 && id.length <= 128)
    )
  );

  if (uniqueIds.length === 0) {
    throw new SfxZipValidationError('Select at least one sound effect to bundle.', 400);
  }
  if (uniqueIds.length > SFX_ZIP_MAX_FILES) {
    throw new SfxZipValidationError(
      `A single SFX pack ZIP can include at most ${SFX_ZIP_MAX_FILES} sound effects.`,
      400
    );
  }

  const supabase = options.supabaseClient ?? getSfxSupabaseAdminClient(options.env);
  if (!supabase) {
    throw new SfxZipValidationError('SFX storage database is not configured.', 503);
  }

  const { data: rowsData, error } = await supabase
    .from('sfx_library')
    .select('id, slug, title, category, file_format, r2_key, public_url, license_type, source_name, is_active')
    .in('id', uniqueIds)
    .eq('is_active', true);

  if (error) {
    throw new SfxZipValidationError(
      formatSupabaseWriteError('Failed to load selected sound effects', error),
      500
    );
  }

  const rowMap = new Map<string, SfxLibraryRow>();
  for (const row of (rowsData || []) as SfxLibraryRow[]) {
    if (row.id && row.is_active !== false) {
      rowMap.set(row.id, row);
    }
  }

  // Preserve caller's ordering
  const orderedRows = uniqueIds
    .map((id) => rowMap.get(id))
    .filter((row): row is SfxLibraryRow => Boolean(row));

  if (orderedRows.length === 0) {
    throw new SfxZipValidationError('None of the requested sound effects were found in the active catalog.', 404);
  }

  const effectiveMaxBytes =
    typeof options.maxUncompressedBytes === 'number' && options.maxUncompressedBytes > 0
      ? Math.min(options.maxUncompressedBytes, SFX_ZIP_MAX_UNCOMPRESSED_BYTES)
      : SFX_ZIP_MAX_UNCOMPRESSED_BYTES;
  const reader = options.readSfxObjectFn ?? readSfxAudioObject;
  const downloaded: Array<{ row: SfxLibraryRow; ext: string; buffer: Buffer }> = new Array(orderedRows.length);
  let nextIndex = 0;
  let totalUncompressedBytes = 0;
  let abortError: SfxZipValidationError | null = null;

  const workerCount = Math.min(SFX_ZIP_READ_CONCURRENCY, orderedRows.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (!abortError) {
      const idx = nextIndex++;
      if (idx >= orderedRows.length) break;
      const row = orderedRows[idx];
      const { ext } = resolveSfxAudioMimeType(row.file_format, row.r2_key);
      const res = await reader({
        r2Key: row.r2_key,
        publicUrl: row.public_url,
        expectedExt: ext,
        env: options.env,
        fetchImpl: options.fetchImpl,
        dnsLookup: options.dnsLookup,
      });
      if (!res.ok || !res.buffer || res.buffer.byteLength === 0) {
        continue;
      }
      totalUncompressedBytes += res.buffer.byteLength;
      if (totalUncompressedBytes > effectiveMaxBytes) {
        abortError = new SfxZipValidationError(
          'Selected SFX pack exceeds the 50 MB uncompressed ZIP limit. Deselect a few sounds and try again.',
          400
        );
        return;
      }
      downloaded[idx] = { row, ext, buffer: res.buffer };
    }
  });

  await Promise.all(workers);

  if (abortError) {
    throw abortError;
  }

  const validFiles = downloaded.filter(
    (entry): entry is { row: SfxLibraryRow; ext: string; buffer: Buffer } => Boolean(entry)
  );
  if (validFiles.length === 0) {
    throw new SfxZipValidationError('Could not read audio bytes from storage for the selected sounds.', 502);
  }

  const zip = new JSZip();
  const usedNames = new Set<string>();
  const licenseLines: string[] = [
    'YouTuMax Matched SFX Pack — Audio License & Attribution Manifest',
    '================================================================',
    `Pack: ${String(packName || 'YouTuMax SFX Pack').trim().slice(0, 120)}`,
    `Bundled Files: ${validFiles.length}`,
    '',
    'All included sound effects are either CC0 1.0 Public Domain or Original YouTuMax',
    'Creator Audio cleared for commercial video, YouTube, Instagram Reels, and TikTok edits.',
    '',
    'File List:',
  ];

  for (const entry of validFiles) {
    const safeCat = slugifySfxToken(entry.row.category || 'sfx', 28);
    const safeSlug = slugifySfxToken(entry.row.slug || entry.row.title || 'sound', 64);
    const safeExt = entry.ext.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'wav';
    let zipEntryName = `${safeCat}__${safeSlug}.${safeExt}`;
    let suffix = 2;
    while (usedNames.has(zipEntryName.toLowerCase())) {
      zipEntryName = `${safeCat}__${safeSlug}-${suffix}.${safeExt}`;
      suffix += 1;
    }
    usedNames.add(zipEntryName.toLowerCase());

    zip.file(zipEntryName, entry.buffer, {
      binary: true,
      compression: safeExt === 'wav' ? 'DEFLATE' : 'STORE',
    });

    const licenseLabel = entry.row.license_type === 'original' ? 'Original (Royalty-Free)' : 'CC0 1.0 Public Domain';
    const sourceLabel = String(entry.row.source_name || 'YouTuMax SFX Vault').trim();
    licenseLines.push(`- ${zipEntryName} | License: ${licenseLabel} | Source: ${sourceLabel}`);
  }

  zip.file('LICENSE-CC0.txt', `${licenseLines.join('\n')}\n`, {
    compression: 'DEFLATE',
  });

  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 5 },
  });

  return {
    buffer,
    fileName: sanitizeSfxZipPackFileName(packName),
    fileCount: validFiles.length,
  };
}

// ============================================================================
// ADMIN-ONLY R2 + SUPABASE CONNECTION SELF-TEST (`testSfxConnections`)
// ============================================================================

export interface SfxConnectionTestResult {
  ok: boolean;
  r2: {
    ok: boolean;
    error?: string;
    bucketConfigured: boolean;
    publicUrlConfigured: boolean;
  };
  supabase: {
    ok: boolean;
    error?: string;
    tableExists: boolean;
    rowCount: number;
  };
}

export async function testSfxConnections(options: {
  env?: NodeJS.ProcessEnv;
  supabaseClient?: SupabaseClient | null;
  uploadToR2Fn?: typeof uploadSfxBufferToR2;
  fetchImpl?: typeof fetch;
} = {}): Promise<SfxConnectionTestResult> {
  const env = options.env ?? process.env;
  const r2Cfg = getR2Config(env);
  const bucketConfigured = Boolean(r2Cfg.workerConfigured || (r2Cfg.s3Configured && r2Cfg.bucketName));
  const publicUrlConfigured = Boolean(r2Cfg.publicBaseUrl);

  // 1. Test Cloudflare R2 via 10-byte probe write + cleanup on sfx/_healthcheck.txt
  const probeKey = 'sfx/_healthcheck.txt';
  const probeBody = Buffer.from('ok-sfx-chk', 'utf8');
  let r2Ok = false;
  let r2Error: string | undefined;

  try {
    const uploader = options.uploadToR2Fn ?? uploadSfxBufferToR2;
    const putRes = await uploader({
      r2Key: probeKey,
      buffer: probeBody,
      contentType: 'text/plain; charset=utf-8',
      env,
      fetchImpl: options.fetchImpl,
    });

    if (putRes.ok) {
      r2Ok = true;
      // Best-effort cleanup of probe object (never fail healthcheck if worker bridge lacks DELETE)
      if (!options.uploadToR2Fn) {
        if (putRes.mode === 's3' && r2Cfg.s3Configured) {
          const s3Client = getR2S3Client(env);
          if (s3Client) {
            await s3Client
              .send(new DeleteObjectCommand({ Bucket: r2Cfg.bucketName, Key: probeKey }))
              .catch(() => {});
          }
        } else if (putRes.mode === 'worker' && r2Cfg.workerConfigured) {
          const fetchFn = options.fetchImpl ?? fetch;
          const targetUrl = buildR2WorkerUploadUrl(r2Cfg.uploadWorkerUrl, probeKey);
          await fetchFn(targetUrl, {
            method: 'DELETE',
            headers: { 'x-upload-secret': r2Cfg.uploadSecret },
          }).catch(() => {});
        }
      }
    } else {
      r2Error = `[R2] ${sanitizeSfxErrorMessage(putRes.error || 'R2 healthcheck upload failed')}`;
    }
  } catch (err) {
    r2Error = `[R2] ${sanitizeSfxErrorMessage(err)}`;
  }

  // 2. Test Supabase public.sfx_library reachability, row count, and canonical schema columns
  let supabaseOk = false;
  let supabaseError: string | undefined;
  let tableExists = false;
  let rowCount = 0;

  try {
    const supabase = options.supabaseClient ?? getSfxSupabaseAdminClient(env);
    if (!supabase) {
      supabaseError = '[Supabase] Missing SUPABASE_URL or SUPABASE_SECRET_KEY.';
    } else {
      const { count, error: countErr } = await supabase
        .from('sfx_library')
        .select('id', { count: 'exact', head: true });
      if (countErr) {
        supabaseError = `[Supabase] ${sanitizeSfxErrorMessage(formatSupabaseWriteError('Table probe failed', countErr))}`;
      } else {
        tableExists = true;
        rowCount = typeof count === 'number' ? count : 0;

        // Verify all canonical columns written by upsertSfxCatalogRow exist in PostgREST schema cache
        const { error: colErr } = await supabase
          .from('sfx_library')
          .select(
            'id, slug, title, category, tags, duration_ms, file_format, file_size_bytes, r2_key, public_url, license_type, source_name, source_url, is_active'
          )
          .limit(1);

        if (colErr) {
          supabaseError = `[Supabase] ${sanitizeSfxErrorMessage(formatSupabaseWriteError('Schema verification failed', colErr))}`;
        } else {
          supabaseOk = true;
        }
      }
    }
  } catch (err) {
    supabaseError = `[Supabase] ${sanitizeSfxErrorMessage(err)}`;
  }

  return {
    ok: r2Ok && supabaseOk,
    r2: {
      ok: r2Ok,
      ...(r2Error ? { error: r2Error } : {}),
      bucketConfigured,
      publicUrlConfigured,
    },
    supabase: {
      ok: supabaseOk,
      ...(supabaseError ? { error: supabaseError } : {}),
      tableExists,
      rowCount,
    },
  };
}

// ============================================================================
// ADMIN-ONLY SFX PACK IMPORTER ROUTER (`/api/admin/sfx`)
// ============================================================================

export function createAdminSfxRouter(options: {
  supabaseClient?: SupabaseClient | null;
  env?: NodeJS.ProcessEnv;
  uploadToR2Fn?: typeof uploadSfxBufferToR2;
  readSfxObjectFn?: typeof readSfxAudioObject;
  dnsLookup?: DnsLookupFn;
  fetchImpl?: typeof fetch;
  runPackOverrideFn?: (pack: QueuedBatchPackItem, jobId: string) => Promise<void>;
} = {}): express.Router {
  const router = express.Router();

  // STRICT ADMIN GUARD ON EVERY SINGLE ROUTE (same verified JWT email check as AI Learning Lab)
  router.use(requireVerifiedAdmin);

  // 0. POST /api/admin/sfx/test-connection — 1-click admin self-test of Cloudflare R2 + Supabase sfx_library
  router.post('/test-connection', async (_req: AuthRequest, res: Response) => {
    try {
      const result = await testSfxConnections({
        env: options.env,
        supabaseClient: options.supabaseClient,
        uploadToR2Fn: options.uploadToR2Fn,
        fetchImpl: options.fetchImpl,
      });
      return res.status(200).json(result);
    } catch (err) {
      return res.status(500).json({
        ok: false,
        r2: {
          ok: false,
          error: `[R2] ${sanitizeSfxErrorMessage(err)}`,
          bucketConfigured: false,
          publicUrlConfigured: false,
        },
        supabase: {
          ok: false,
          error: '[Supabase] Connection self-test threw an unexpected error.',
          tableExists: false,
          rowCount: 0,
        },
      });
    }
  });

  // 0b. GET /api/admin/sfx/inspect-sample — live R2 audio byte inspector for up to 3 active sounds
  router.get('/inspect-sample', async (_req: AuthRequest, res: Response) => {
    try {
      const supabase = options.supabaseClient ?? getSfxSupabaseAdminClient(options.env);
      if (!supabase) {
        return res.status(503).json({
          ok: false,
          error: 'Supabase admin client is not configured.',
          samples: [],
        });
      }

      const { data: rows, error } = await supabase
        .from('sfx_library')
        .select('id, title, r2_key, public_url, file_format, source_name')
        .eq('is_active', true)
        .order('created_at', { ascending: false })
        .limit(3);

      if (error) {
        return res.status(500).json({
          ok: false,
          error: formatSupabaseWriteError('Failed to sample sfx_library rows', error),
          samples: [],
        });
      }

      const reader = options.readSfxObjectFn ?? readSfxAudioObject;
      const samples: Array<{
        id: string;
        title: string;
        sourceName: string;
        r2Key: string;
        bytesInR2: number;
        validHeader: boolean;
        format: string;
        bitsPerSample: number | null;
        sampleRate: number | null;
        channels: number | null;
        durationMs: number | null;
        peakAmplitude: number | null;
        verdict: AudioIntegrityVerdict;
        detail?: string;
      }> = [];

      for (const row of (rows || []) as Array<{
        id: string;
        title?: string;
        r2_key?: string;
        public_url?: string;
        file_format?: string;
        source_name?: string;
      }>) {
        const { ext } = resolveSfxAudioMimeType(row.file_format, row.r2_key);
        const readRes = await reader({
          r2Key: row.r2_key,
          publicUrl: row.public_url,
          expectedExt: ext,
          allowInvalidMagic: true,
          env: options.env,
          fetchImpl: options.fetchImpl,
          dnsLookup: options.dnsLookup,
        });

        if (!readRes.ok || !readRes.buffer) {
          samples.push({
            id: String(row.id),
            title: String(row.title || 'Untitled Sound'),
            sourceName: String(row.source_name || ''),
            r2Key: String(row.r2_key || ''),
            bytesInR2: 0,
            validHeader: false,
            format: ext.toUpperCase(),
            bitsPerSample: null,
            sampleRate: null,
            channels: null,
            durationMs: null,
            peakAmplitude: null,
            verdict: 'CORRUPTED / SILENT',
            detail: sanitizeSfxErrorMessage(readRes.error || 'Could not download audio bytes from R2.'),
          });
          continue;
        }

        const inspection = inspectAudioBuffer(readRes.buffer, ext);
        samples.push({
          id: String(row.id),
          title: String(row.title || 'Untitled Sound'),
          sourceName: String(row.source_name || ''),
          r2Key: String(row.r2_key || ''),
          bytesInR2: readRes.buffer.byteLength,
          validHeader: inspection.validHeader,
          format: inspection.format,
          bitsPerSample: inspection.bitsPerSample,
          sampleRate: inspection.sampleRate,
          channels: inspection.channels,
          durationMs: inspection.durationMs,
          peakAmplitude: inspection.peakAmplitude,
          verdict: inspection.verdict,
          ...(inspection.detail ? { detail: inspection.detail } : {}),
        });
      }

      return res.status(200).json({
        ok: true,
        allHealthy: samples.length > 0 && samples.every((s) => s.verdict === 'HEALTHY'),
        samples,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        error: sanitizeSfxErrorMessage(err),
        samples: [],
      });
    }
  });

  // 1. GET /api/admin/sfx/presets — curated packs + live DB counts per source_name
  router.get('/presets', async (_req: AuthRequest, res: Response) => {
    try {
      const supabase = options.supabaseClient ?? getSfxSupabaseAdminClient(options.env);
      const countsBySource: Record<string, number> = {};

      if (supabase) {
        const { data } = await supabase
          .from('sfx_library')
          .select('source_name')
          .eq('is_active', true)
          .limit(5000);

        for (const row of (data || []) as Array<{ source_name?: string }>) {
          const src = String(row.source_name || '').trim();
          if (src) countsBySource[src] = (countsBySource[src] || 0) + 1;
        }
      }

      const presets = CURATED_CC0_SFX_PACKS.map((p) => {
        const importedCount = countsBySource[p.sourceName] || 0;
        return {
          ...p,
          importedCount,
          isImported: importedCount > 0,
        };
      });

      const starterCount = countsBySource['YouTuMax Starter Pack'] || 0;

      return res.json({
        ok: true,
        presets,
        starterPack: {
          sourceName: 'YouTuMax Starter Pack',
          expectedCount: STARTER_SFX_SPECS.length,
          importedCount: starterCount,
          isImported: starterCount > 0,
        },
        activeJob: getActiveSfxImportJob(),
        latestJob: getLatestSfxImportJob(),
        countsBySource,
      });
    } catch (err) {
      console.error('[admin/sfx] GET /presets error:', err);
      return res.status(500).json({ ok: false, error: 'Failed to load SFX presets.' });
    }
  });

  // 2. POST /api/admin/sfx/seed-starter — 1-click 24-sound procedural starter pack
  router.post('/seed-starter', (req: AuthRequest, res: Response) => {
    const active = getActiveSfxImportJob();
    if (active) {
      return res.status(409).json({
        ok: false,
        error: `Another SFX import job is already running (${active.label}). Wait for it to finish before starting a new import.`,
        jobId: active.id,
        activeJob: active,
      });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const overwrite = body.overwrite === true;

    const job = seedStarterSfxPack({
      overwrite,
      supabaseClient: options.supabaseClient,
      uploadToR2Fn: options.uploadToR2Fn,
    });

    return res.status(202).json({ ok: true, jobId: job.id, job });
  });

  // 2b. POST /api/admin/sfx/import-all — sequential queue of Starter + all missing (or all when overwrite: true) curated CC0 packs
  router.post('/import-all', async (req: AuthRequest, res: Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const includeStarter = body.includeStarter !== false;
      const overwrite = body.overwrite === true;

      const result = await startImportAllMissingPacks({
        includeStarter,
        overwrite,
        triggeredBy: 'admin_manual',
        env: options.env,
        supabaseClient: options.supabaseClient,
        uploadToR2Fn: options.uploadToR2Fn,
        dnsLookup: options.dnsLookup,
        fetchImpl: options.fetchImpl,
        runPackOverrideFn: options.runPackOverrideFn,
      });

      if (!result.ok) {
        return res.status(503).json({
          ok: false,
          error: result.error || 'SFX storage is not configured.',
          missing: result.missing || [],
        });
      }

      if (result.alreadyActive || result.alreadyComplete) {
        return res.status(200).json({
          ok: true,
          jobId: result.jobId,
          job: result.job ?? null,
          queuedPacks: result.queuedPacks,
          alreadyActive: Boolean(result.alreadyActive),
          alreadyComplete: Boolean(result.alreadyComplete),
        });
      }

      return res.status(202).json({
        ok: true,
        jobId: result.jobId,
        job: result.job ?? null,
        queuedPacks: result.queuedPacks,
      });
    } catch (err) {
      console.error('[admin/sfx] POST /import-all error:', err);
      return res.status(500).json({ ok: false, error: 'Failed to start batch pack import.' });
    }
  });

  // 3. POST /api/admin/sfx/import-preset — 1-click curated CC0 GitHub pack import
  router.post('/import-preset', (req: AuthRequest, res: Response) => {
    const active = getActiveSfxImportJob();
    if (active) {
      return res.status(409).json({
        ok: false,
        error: `Another SFX import job is already running (${active.label}).`,
        jobId: active.id,
        activeJob: active,
      });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const presetId = String(body.presetId || '').trim();
    const overwrite = body.overwrite === true;

    const preset = CURATED_CC0_SFX_PACKS.find((p) => p.id === presetId);
    if (!preset) {
      return res.status(400).json({ ok: false, error: 'Unknown curated SFX preset ID.' });
    }

    const candidateUrls = [preset.zipUrl, ...(preset.fallbackZipUrl ? [preset.fallbackZipUrl] : [])];

    const job = startUrlZipImportInBackground({
      label: preset.label,
      candidateUrls,
      sourceSlug: preset.sourceSlug,
      sourceName: preset.sourceName,
      sourceUrl: preset.repoUrl,
      licenseType: preset.licenseType,
      pathPrefix: preset.pathPrefix,
      overwrite,
      dnsLookup: options.dnsLookup,
      fetchImpl: options.fetchImpl,
      supabaseClient: options.supabaseClient,
      uploadToR2Fn: options.uploadToR2Fn,
    });

    return res.status(202).json({ ok: true, jobId: job.id, job });
  });

  // 4. POST /api/admin/sfx/import-url — SSRF-safe custom HTTPS ZIP or GitHub repo import
  router.post('/import-url', async (req: AuthRequest, res: Response) => {
    const active = getActiveSfxImportJob();
    if (active) {
      return res.status(409).json({
        ok: false,
        error: `Another SFX import job is already running (${active.label}).`,
        jobId: active.id,
        activeJob: active,
      });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const rawUrl = String(body.url || '').trim();
    const sourceName = String(body.sourceName || '').trim().slice(0, 100);
    const licenseType: SfxLicenseType = body.licenseType === 'original' ? 'original' : 'cc0';
    const categoryOverride = normalizeSfxCategoryOverride(String(body.categoryOverride || ''));
    const pathPrefix = String(body.pathPrefix || '').trim().slice(0, 200) || undefined;
    const overwrite = body.overwrite === true;

    if (!sourceName) {
      return res.status(400).json({ ok: false, error: 'Source Name is required.' });
    }

    const validation = await validateSfxImportUrl(rawUrl, { dnsLookup: options.dnsLookup });
    if (!validation.valid) {
      return res.status(400).json({ ok: false, error: validation.error });
    }

    const job = startUrlZipImportInBackground({
      label: `URL Pack: ${sourceName}`,
      candidateUrls: validation.candidates,
      sourceSlug: slugifySfxToken(sourceName, 48),
      sourceName,
      sourceUrl: rawUrl,
      licenseType,
      categoryOverride,
      pathPrefix,
      overwrite,
      dnsLookup: options.dnsLookup,
      fetchImpl: options.fetchImpl,
      supabaseClient: options.supabaseClient,
      uploadToR2Fn: options.uploadToR2Fn,
    });

    return res.status(202).json({ ok: true, jobId: job.id, job });
  });

  // 5. POST /api/admin/sfx/upload-zip — Multipart .zip streamed to os.tmpdir() (up to 150 MB)
  router.post('/upload-zip', (req: Request, res: Response) => {
    const active = getActiveSfxImportJob();
    if (active) {
      return res.status(409).json({
        ok: false,
        error: `Another SFX import job is already running (${active.label}).`,
        jobId: active.id,
        activeJob: active,
      });
    }

    zipDiskUpload.single('file')(req, res, (uploadErr) => {
      if (uploadErr) {
        const msg =
          uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE'
            ? 'ZIP file exceeds the 150 MB browser upload limit.'
            : uploadErr instanceof Error
              ? uploadErr.message
              : 'ZIP upload failed.';
        return res.status(400).json({ ok: false, error: msg });
      }

      const uploaded = req.file;
      if (!uploaded?.path) {
        return res.status(400).json({ ok: false, error: 'Please attach a .zip file.' });
      }

      // Re-check concurrency lock in case another job started while uploading
      const raceActive = getActiveSfxImportJob();
      if (raceActive) {
        void fs.promises.unlink(uploaded.path).catch(() => {});
        return res.status(409).json({
          ok: false,
          error: `Another SFX import job is already running (${raceActive.label}).`,
          jobId: raceActive.id,
          activeJob: raceActive,
        });
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const fallbackName = path.basename(uploaded.originalname || 'uploaded-pack', '.zip');
      const sourceName = String(body.sourceName || fallbackName).trim().slice(0, 100) || 'Uploaded Pack';
      const licenseType: SfxLicenseType = body.licenseType === 'original' ? 'original' : 'cc0';
      const categoryOverride = normalizeSfxCategoryOverride(String(body.categoryOverride || ''));
      const pathPrefix = String(body.pathPrefix || '').trim().slice(0, 200) || undefined;
      const overwrite = body.overwrite === 'true' || body.overwrite === true;

      const job = createSfxImportJob({
        label: `ZIP Upload: ${sourceName}`,
        sourceName,
        licenseType,
        initialStatus: 'extracting',
      });

      // Kick off background extraction + R2 upload (runZipImportJob always unlinks temp file in finally)
      void runZipImportJob({
        jobId: job.id,
        zipPath: uploaded.path,
        sourceSlug: slugifySfxToken(sourceName, 48),
        sourceName,
        sourceUrl: null,
        licenseType,
        categoryOverride,
        pathPrefix,
        overwrite,
        supabaseClient: options.supabaseClient,
        uploadToR2Fn: options.uploadToR2Fn,
      });

      return res.status(202).json({ ok: true, jobId: job.id, job: { ...job } });
    });
  });

  // 6. POST /api/admin/sfx/upload — Individual multi-file .mp3/.wav/.ogg upload (Tab 4)
  router.post('/upload', (req: Request, res: Response) => {
    singleSoundsDiskUpload.array('files', 20)(req, res, async (uploadErr) => {
      if (uploadErr) {
        const msg =
          uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE'
            ? 'One or more audio files exceed the 15 MB per-file limit.'
            : uploadErr instanceof Error
              ? uploadErr.message
              : 'Audio upload failed.';
        return res.status(400).json({ ok: false, error: msg });
      }

      const files = (req.files || []) as Express.Multer.File[];
      if (files.length === 0) {
        return res.status(400).json({ ok: false, error: 'Please select at least one .mp3, .wav, or .ogg file.' });
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const sourceName = String(body.sourceName || 'Admin Upload').trim().slice(0, 100) || 'Admin Upload';
      const licenseType: SfxLicenseType = body.licenseType === 'original' ? 'original' : 'cc0';
      const categoryOverride = normalizeSfxCategoryOverride(String(body.categoryOverride || ''));
      const overwrite = body.overwrite === 'true' || body.overwrite === true;

      const results: Array<{
        fileName: string;
        status: 'uploaded' | 'skipped' | 'failed';
        reason?: string;
        row?: SfxLibraryRow | null;
      }> = [];

      try {
        for (const f of files) {
          try {
            const buf = await fs.promises.readFile(f.path);
            const r = await ingestSingleAudioEntry({
              buffer: buf,
              relativePath: f.originalname,
              fileName: f.originalname,
              sourceSlug: slugifySfxToken(sourceName, 48),
              sourceName,
              sourceUrl: null,
              licenseType,
              categoryOverride,
              overwrite,
              supabaseClient: options.supabaseClient,
              uploadToR2Fn: options.uploadToR2Fn,
            });
            results.push({
              fileName: f.originalname,
              status: r.status,
              reason: r.reason,
              row: r.row,
            });
          } catch (err) {
            results.push({
              fileName: f.originalname,
              status: 'failed',
              reason: err instanceof Error ? err.message : 'Upload failed',
            });
          } finally {
            await fs.promises.unlink(f.path).catch(() => {});
          }
        }
      } finally {
        // Extra safety cleanup in case loop aborted early
        await Promise.all(files.map((f) => fs.promises.unlink(f.path).catch(() => {})));
      }

      const uploadedCount = results.filter((r) => r.status === 'uploaded').length;
      const skippedCount = results.filter((r) => r.status === 'skipped').length;
      const failedCount = results.filter((r) => r.status === 'failed').length;

      return res.json({
        ok: true,
        uploadedCount,
        skippedCount,
        failedCount,
        results,
      });
    });
  });

  // 7. GET /api/admin/sfx/import-jobs — list recent + active import jobs
  router.get('/import-jobs', (_req: AuthRequest, res: Response) => {
    return res.json({
      ok: true,
      activeJob: getActiveSfxImportJob(),
      jobs: listSfxImportJobs(),
    });
  });

  // 8. GET /api/admin/sfx/import-jobs/:jobId — live status for a single job
  router.get('/import-jobs/:jobId', (req: AuthRequest, res: Response) => {
    const job = getSfxImportJob(String(req.params.jobId || ''));
    if (!job) {
      return res.status(404).json({ ok: false, error: 'Import job not found.' });
    }
    return res.json({ ok: true, job });
  });

  // 9. DELETE /api/admin/sfx/:id — soft-delete sound from catalog
  router.delete('/:id', async (req: AuthRequest, res: Response) => {
    try {
      const supabase = options.supabaseClient ?? getSfxSupabaseAdminClient(options.env);
      const id = String(req.params.id || '').trim();
      if (!supabase || !id) {
        return res.status(404).json({ ok: false, error: 'Sound effect not found.' });
      }
      const { error } = await supabase
        .from('sfx_library')
        .update({ is_active: false })
        .eq('id', id);
      if (error) {
        return res.status(500).json({ ok: false, error: error.message });
      }
      invalidateSfxCatalogCache();
      return res.json({ ok: true, id });
    } catch (err) {
      console.error('[admin/sfx] DELETE /:id error:', err);
      return res.status(500).json({ ok: false, error: 'Failed to delete sound effect.' });
    }
  });

  return router;
}
