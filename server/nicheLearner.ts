import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Router, type Response } from 'express';
import { Type, createPartFromUri } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildProxiedInstagramThumbnailUrl,
  extractDurationMapFromScrapeCreatorsPayload,
} from './onboardingWinners.ts';
import { sanitizeTabooWordsDeterministic } from './aiPolicyGates.ts';
import {
  buildCleanUpstreamVideoHeaders,
  buildScrapeCreatorsPostPath,
  extractCanonicalInstagramShortcode,
  isExplicitPhotoOnlyPostPayload,
  isInstagramCdnUrlExpired,
  isValidDirectR2VideoUrl,
  isValidUpstreamVideoResponse,
  sanitizeReelMediaLogDetail,
  unescapeInstagramMediaUrl,
} from './reelMediaResolver.ts';
import { getSupabaseAuthAdminClient } from '../src/lib/supabaseAdmin.ts';
import {
  requireVerifiedAdmin,
  requireVerifiedUserOrGuest,
  type AuthRequest,
} from '../src/middleware/auth.ts';
import {
  executeRoutedGenerateContent,
  getGenAIClient,
  safeStructuredCall,
  type AiProviderMode,
  type AiRouterTask,
} from '../src/services/aiRouter.ts';
import {
  buildCanonicalReelPermalink,
  callScrapeCreatorsJson,
  extractBestMp4VideoUrl,
  extractExactInstagramShortcode,
  getEphemeralMediaUrls,
  parseScrapeCreatorsPopularSearchPayload,
  parseScrapeCreatorsPostPayload,
  parseScrapeCreatorsProfileSearchDetails,
  parseScrapeCreatorsUserReelsPayload,
  resolveReelStreamSource,
  runUniversalReelSearch,
  type GlobalReelRow,
  type ParsedScrapeCreatorsReel,
} from '../src/services/reelsDatabaseService.ts';
import { stripLeadingAt } from '../src/utils/handleUtils.ts';
import { stripMarkdownPlainText } from '../src/utils/markdownDisplay.ts';
import {
  computeMedianViews,
  sanitizePersonalWinner,
  type PersonalWinnerRecord,
} from '../src/utils/personalWinnersUtils.ts';
import { hasGenuineSpokenTranscript } from '../src/utils/videoAnalyzerLinkUtils.ts';
import {
  buildNicheSearchQueriesAndTags,
  computeNicheQuotas,
  DEFAULT_NICHE_ALLOCATION_MODE,
  MAX_SECONDARY_NICHES,
  normalizeNicheAllocationMode,
  sanitizeSecondaryNiches,
  selectDiverseCachedPatterns,
  validateDissectedPattern,
  type DissectedViralPatternMechanics,
  type NicheAllocationMode,
  type NicheLearningItemRow,
  type NicheLearningJobRow,
  type NichePillarBreakdown,
  type NichePillarQuota,
  type UserNichePlaybookRow,
  type ViralPatternRow,
} from '../src/types/nicheLearning.ts';
import { invalidateBrainCache } from './creatorBrain.ts';
import {
  evaluateReelLanguageAndQuality,
  normalizeTargetLanguage,
} from './reelLanguageQualityFilter.ts';
import {
  VIDEO_CONTENT_ARCHETYPE_IDS,
  VIDEO_DELIVERY_FORMAT_IDS,
  VIDEO_EDITING_STYLE_IDS,
  normalizeContentArchetype,
  normalizeEditingStyle,
  normalizeVideoFormat,
} from './videoTaxonomy.ts';

export {
  computeNicheQuotas,
  normalizeNicheAllocationMode,
  sanitizeSecondaryNiches,
  DEFAULT_NICHE_ALLOCATION_MODE,
  MAX_SECONDARY_NICHES,
};

export const DEFAULT_NICHE_LEARNER_TARGET_VIDEOS = 30;
export const DEFAULT_NICHE_LEARNER_MAX_CACHE_HITS = 15;
export const DEFAULT_NICHE_LEARNER_MAX_PER_SUBTYPE = 4;
export const DEFAULT_NICHE_LEARNER_CANDIDATE_BUFFER = 45;
export const DEFAULT_NICHE_LEARNER_FRESHNESS_DAYS = 60;
export const DEFAULT_NICHE_LEARNER_INTERVAL_MS = 65_000;
export const PER_QUERY_DISCOVERY_TIMEOUT_MS = 15_000;
export const MIN_VIEWS = (() => {
  const raw = process.env.NICHE_LEARNER_MIN_VIEWS;
  if (raw !== undefined && raw.trim() !== '') {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return 25000;
})();

export interface NicheLearnerCreatorDnaSnapshot {
  niche: string;
  secondaryNiches?: string[];
  nicheAllocationMode?: NicheAllocationMode;
  targetAudience?: string;
  coreOffer?: string;
  brandVoices?: string[];
  toneOfVoice?: string;
  cameraGear?: string;
  editingSoftware?: string;
  speakingPaceWpm?: number;
  tabooWords?: string[];
  contentOutputLanguage?: string;
  provenWinners?: PersonalWinnerRecord[];
}

export interface EnqueueNicheLearningOptions {
  forceRefresh?: boolean;
  userEmail?: string | null;
  targetVideos?: number;
  triggeredBy?: string;
  supabaseClient?: SupabaseClient | null;
  /** Optional test helper: await discovery + first-tick setup inline before returning. */
  waitForDiscovery?: boolean;
  /** Optional test helper: inject deterministic per-pillar discovery results. */
  discoverPillarFn?: PillarDiscoveryFn;
}

export interface EnqueueNicheLearningResult {
  ok: boolean;
  created: boolean;
  deduplicated?: boolean;
  reason?: string;
  job: NicheLearningJobRow | null;
  cachedHits: number;
  queuedCandidates: number;
  personalWinnersSynced: number;
}

export interface DissectedCandidateInput {
  shortcode: string;
  url: string;
  creatorHandle: string;
  thumbnailUrl: string | null;
  caption: string;
  transcript?: string | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  creatorMedianViews: number;
  outlierScore: number | null;
  durationSec: number | null;
  pillarNiche?: string;
}

export type PillarDiscoveryFn = (params: {
  pillar: NichePillarQuota;
  searchQueries: string[];
  nicheTags: string[];
  excludeShortcodes: Set<string>;
  desiredCount: number;
  isSpillover?: boolean;
}) => Promise<{
  candidates: DissectedCandidateInput[];
  lastError: string | null;
}>;

/**
 * Shared admin-only middleware for all `/api/admin/niche-learning/*` endpoints.
 * Delegates to `requireVerifiedAdmin`, which verifies the Supabase JWT and validates
 * `user.email` against `process.env.ADMIN_EMAILS` (defaulting to `aiorevenco@gmail.com`).
 */
export const requireAdminAuth = requireVerifiedAdmin;

let workerIntervalHandle: ReturnType<typeof setInterval> | null = null;
let workerTickInFlight = false;
let workerRoundRobinCursorId: string | null = null;
const discoveryInFlightJobIds = new Set<string>();

async function withHardTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s`));
        }, timeoutMs);
        if (typeof timer.unref === 'function') {
          timer.unref();
        }
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

function getServiceSupabase(override?: SupabaseClient | null): SupabaseClient | null {
  if (override !== undefined) return override;
  return getSupabaseAuthAdminClient();
}

export const CANONICAL_DURATION_BUCKETS = [
  'under_20s',
  '20_to_45s',
  '45_to_60s',
  'over_60s',
] as const;

export type CanonicalDurationBucket = (typeof CANONICAL_DURATION_BUCKETS)[number];

export const CANONICAL_VIRAL_PATTERN_SCOPES = ['global', 'personal'] as const;
export type CanonicalViralPatternScope = (typeof CANONICAL_VIRAL_PATTERN_SCOPES)[number];

export const CANONICAL_VIRAL_PATTERN_PLATFORMS = ['instagram', 'tiktok', 'youtube'] as const;
export type CanonicalViralPatternPlatform = (typeof CANONICAL_VIRAL_PATTERN_PLATFORMS)[number];

const DURATION_BUCKET_ALIASES: Record<string, CanonicalDurationBucket> = {
  under_20s: 'under_20s',
  under_20: 'under_20s',
  '0_to_20s': 'under_20s',
  '0-20s': 'under_20s',
  '0_20s': 'under_20s',
  under_15s: 'under_20s',
  under_15: 'under_20s',
  '0_15s': 'under_20s',
  '0-15s': 'under_20s',
  '0_to_15s': 'under_20s',
  '<15s': 'under_20s',
  '<=15s': 'under_20s',
  '<20s': 'under_20s',
  '<=20s': 'under_20s',
  short: 'under_20s',
  short_form: 'under_20s',
  '20_to_45s': '20_to_45s',
  '20s_45s': '20_to_45s',
  '20_45s': '20_to_45s',
  '20-45s': '20_to_45s',
  '15_35s': '20_to_45s',
  '15s_35s': '20_to_45s',
  '15_to_35s': '20_to_45s',
  '15s_to_35s': '20_to_45s',
  '15-35s': '20_to_45s',
  '15_35': '20_to_45s',
  '15_30s': '20_to_45s',
  '15s_30s': '20_to_45s',
  '15_to_30s': '20_to_45s',
  '15s_to_30s': '20_to_45s',
  '15-30s': '20_to_45s',
  '15_30': '20_to_45s',
  '20_to_40s': '20_to_45s',
  under_30s: '20_to_45s',
  medium: '20_to_45s',
  medium_form: '20_to_45s',
  '45_to_60s': '45_to_60s',
  '45s_60s': '45_to_60s',
  '45_60s': '45_to_60s',
  '45-60s': '45_to_60s',
  '35_60s': '45_to_60s',
  '35s_60s': '45_to_60s',
  '35_to_60s': '45_to_60s',
  '35s_to_60s': '45_to_60s',
  '35-60s': '45_to_60s',
  '30_60s': '45_to_60s',
  '30s_60s': '45_to_60s',
  '30_to_60s': '45_to_60s',
  '30s_to_60s': '45_to_60s',
  '30-60s': '45_to_60s',
  '30_60': '45_to_60s',
  '31_60s': '45_to_60s',
  '31s_60s': '45_to_60s',
  '31_60': '45_to_60s',
  '40_60s': '45_to_60s',
  '20_to_60s': '45_to_60s',
  '30_to_45s': '45_to_60s',
  over_60s: 'over_60s',
  over_60: 'over_60s',
  '60s_plus': 'over_60s',
  '60_plus': 'over_60s',
  '60s+': 'over_60s',
  '>60s': 'over_60s',
  over_45s: 'over_60s',
  over_45: 'over_60s',
  '45s_plus': 'over_60s',
  '45_plus': 'over_60s',
  '45_to_90s': 'over_60s',
  over_90s: 'over_60s',
  long: 'over_60s',
  long_form: 'over_60s',
};

/**
 * Pure canonical normalizer for `viral_patterns.duration_bucket`.
 * Aligns with live Supabase schema (`duration_bucket TEXT NOT NULL DEFAULT '20_to_45s'`),
 * rejects legacy/invalid buckets such as `'15_35s'` or `'unknown'`, and guarantees
 * `duration_sec === null` ALWAYS maps to a valid non-null DB bucket (`'20_to_45s'`).
 */
export function normalizeDurationBucket(
  durationSeconds?: number | null,
  rawBucket?: unknown
): CanonicalDurationBucket {
  if (
    typeof durationSeconds === 'number' &&
    Number.isFinite(durationSeconds) &&
    durationSeconds > 0
  ) {
    if (durationSeconds < 20) return 'under_20s';
    if (durationSeconds <= 45) return '20_to_45s';
    if (durationSeconds <= 60) return '45_to_60s';
    return 'over_60s';
  }

  if (typeof rawBucket === 'number' && Number.isFinite(rawBucket) && rawBucket > 0) {
    return normalizeDurationBucket(rawBucket);
  }

  if (typeof rawBucket === 'string') {
    const cleaned = rawBucket.trim().toLowerCase().replace(/\s+/g, '_');
    if (cleaned && DURATION_BUCKET_ALIASES[cleaned]) {
      return DURATION_BUCKET_ALIASES[cleaned];
    }
    const secMatch = rawBucket
      .trim()
      .match(/^(\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds)?$/i);
    if (secMatch) {
      const parsed = Number(secMatch[1]);
      if (Number.isFinite(parsed) && parsed > 0) {
        return normalizeDurationBucket(parsed);
      }
    }
  }

  return '20_to_45s';
}

export function normalizeViralPatternScope(raw?: unknown): CanonicalViralPatternScope {
  const cleaned = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return cleaned === 'personal' ? 'personal' : 'global';
}

export function normalizeViralPatternPlatform(raw?: unknown): CanonicalViralPatternPlatform {
  const cleaned = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (cleaned === 'tiktok' || cleaned === 'tt' || cleaned.includes('tiktok')) {
    return 'tiktok';
  }
  if (cleaned === 'youtube' || cleaned === 'yt' || cleaned.includes('youtube') || cleaned.includes('shorts')) {
    return 'youtube';
  }
  return 'instagram';
}

export function sanitizeViralPatternMediaUrl(raw?: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Never store inline binary/base64 blobs in Postgres text columns
  if (/^(?:data|blob):/i.test(trimmed)) return null;
  return trimmed.slice(0, 2000);
}

interface DurationBucketScheme {
  id: string;
  map: (durationSec: number) => string | null;
}

const DURATION_BUCKET_SCHEMES: readonly DurationBucketScheme[] = [
  {
    id: 'under20_20to45_45to60_over60',
    map: (s) => normalizeDurationBucket(s),
  },
  {
    id: 'under20_20to45_45to90_over90',
    map: (s) => (s < 20 ? 'under_20s' : s <= 45 ? '20_to_45s' : s <= 90 ? '45_to_90s' : 'over_90s'),
  },
  {
    id: 'under20_20to45_over45',
    map: (s) => (s < 20 ? 'under_20s' : s <= 45 ? '20_to_45s' : 'over_45s'),
  },
  {
    id: 'under20_20to45_45splus',
    map: (s) => (s < 20 ? 'under_20s' : s <= 45 ? '20_to_45s' : '45s_plus'),
  },
  {
    id: 'short_medium_long',
    map: (s) => (s < 20 ? 'short' : s <= 50 ? 'medium' : 'long'),
  },
  {
    id: 'standard_15_35_60_plus',
    map: (s) => (s < 15 ? 'under_15s' : s <= 35 ? '15_35s' : s <= 60 ? '35_60s' : '60s_plus'),
  },
  {
    id: 'default_15_35_60',
    map: (s) => (s < 15 ? 'under_15s' : s <= 35 ? '15s_35s' : s <= 60 ? '35s_60s' : 'over_60s'),
  },
  {
    id: 'under15_15s30s_30s60s_over60',
    map: (s) => (s < 15 ? 'under_15s' : s <= 30 ? '15s_30s' : s <= 60 ? '30s_60s' : 'over_60s'),
  },
  {
    id: 'under15_15_30_30_60_over60',
    map: (s) => (s < 15 ? 'under_15s' : s <= 30 ? '15_30s' : s <= 60 ? '30_60s' : 'over_60s'),
  },
  {
    id: '0_15s_15_30s_30_60s_60s_plus',
    map: (s) => (s < 15 ? '0_15s' : s <= 30 ? '15_30s' : s <= 60 ? '30_60s' : '60s_plus'),
  },
  {
    id: 'under15_15to30_30to60_over60',
    map: (s) => (s < 15 ? 'under_15s' : s <= 30 ? '15_to_30s' : s <= 60 ? '30_to_60s' : 'over_60s'),
  },
  {
    id: 'under15_15sto30s_30sto60s_over60',
    map: (s) => (s < 15 ? 'under_15s' : s <= 30 ? '15s_to_30s' : s <= 60 ? '30s_to_60s' : 'over_60s'),
  },
  {
    id: 'under15_15to35_35to60_over60',
    map: (s) => (s < 15 ? 'under_15s' : s <= 35 ? '15_to_35s' : s <= 60 ? '35_to_60s' : 'over_60s'),
  },
  {
    id: 'hyphen_0_15_30_60_plus',
    map: (s) => (s < 15 ? '0-15s' : s <= 30 ? '15-30s' : s <= 60 ? '30-60s' : '60s+'),
  },
  {
    id: 'angle_15_30_60_plus',
    map: (s) => (s < 15 ? '<15s' : s <= 30 ? '15-30s' : s <= 60 ? '30-60s' : '60s+'),
  },
  {
    id: 'angle_15_35_60',
    map: (s) => (s < 15 ? '<15s' : s <= 35 ? '15-35s' : s <= 60 ? '35-60s' : '>60s'),
  },
  {
    id: 'under30_30s60s_over60',
    map: (s) => (s < 30 ? 'under_30s' : s <= 60 ? '30s_60s' : 'over_60s'),
  },
  {
    id: 'under15_15s30s_31s60s_over60',
    map: (s) => (s < 15 ? 'under_15s' : s <= 30 ? '15s_30s' : s <= 60 ? '31s_60s' : 'over_60s'),
  },
  {
    id: 'under15_15_30_31_60_over60',
    map: (s) => (s < 15 ? 'under_15s' : s <= 30 ? '15_30s' : s <= 60 ? '31_60s' : 'over_60s'),
  },
  {
    id: 'under15_15_30_30_60_over60_nos',
    map: (s) => (s < 15 ? 'under_15' : s <= 30 ? '15_30' : s <= 60 ? '30_60' : 'over_60'),
  },
  {
    id: 'under15_15sto35s_35sto60s_over60',
    map: (s) => (s < 15 ? 'under_15s' : s <= 35 ? '15s_to_35s' : s <= 60 ? '35s_to_60s' : 'over_60s'),
  },
  {
    id: '0to15_15to30_30to60_60plus',
    map: (s) => (s < 15 ? '0_to_15s' : s <= 30 ? '15_to_30s' : s <= 60 ? '30_to_60s' : '60_plus'),
  },
  {
    id: 'le15_15_30_30_60_gt60',
    map: (s) => (s < 15 ? '<=15s' : s <= 30 ? '15-30s' : s <= 60 ? '30-60s' : '>60s'),
  },
  {
    id: 'shortform_medium_long',
    map: (s) => (s < 20 ? 'short_form' : s <= 50 ? 'medium_form' : 'long_form'),
  },
  {
    id: 'under20_20_45_45plus',
    map: (s) => (s < 20 ? 'under_20s' : s <= 45 ? '20s_45s' : '45s_plus'),
  },
  {
    id: 'under15_15_35_35_60_over60_nos',
    map: (s) => (s < 15 ? 'under_15s' : s <= 35 ? '15_35s' : s <= 60 ? '35_60s' : 'over_60s'),
  },
  {
    id: 'hyphen_0_15_35_60_plus',
    map: (s) => (s < 15 ? '0-15s' : s <= 35 ? '15-35s' : s <= 60 ? '35-60s' : '60s+'),
  },
  {
    id: 'null_bucket',
    map: () => null,
  },
];

let activeDurationBucketSchemeId: string = DURATION_BUCKET_SCHEMES[0].id;
let activeMissingDurationBucketValue: string | null = '__USE_ACTIVE_MEDIAN__';
let durationBucketAllowsNull = true;
const resolvedAnalysisSourceByIntent = new Map<string, string>();
const OPTIONAL_VIRAL_PATTERN_TAXONOMY_COLUMNS = [
  'editing_style',
  'content_archetype',
  'media_fallback_reason',
] as const;
const omittedOptionalViralPatternColumns = new Set<string>();

export function resetDurationBucketSchemeCacheForTests(): void {
  activeDurationBucketSchemeId = DURATION_BUCKET_SCHEMES[0].id;
  activeMissingDurationBucketValue = '__USE_ACTIVE_MEDIAN__';
  durationBucketAllowsNull = true;
  resolvedAnalysisSourceByIntent.clear();
  omittedOptionalViralPatternColumns.clear();
}

export function computeDurationBucket(
  durationSec: number | null | undefined,
  rawBucket?: unknown
): string | null {
  const activeScheme =
    DURATION_BUCKET_SCHEMES.find((s) => s.id === activeDurationBucketSchemeId) ||
    DURATION_BUCKET_SCHEMES[0];
  if (typeof durationSec !== 'number' || !Number.isFinite(durationSec) || durationSec <= 0) {
    if (activeMissingDurationBucketValue === '__USE_ACTIVE_MEDIAN__') {
      if (activeScheme.id === 'under20_20to45_45to60_over60') {
        return normalizeDurationBucket(durationSec, rawBucket);
      }
      return activeScheme.map(30) ?? '20_to_45s';
    }
    return activeMissingDurationBucketValue;
  }
  return activeScheme.map(durationSec);
}

export function isDurationBucketNullError(
  err: { message?: string | null; code?: string | null } | null | undefined
): boolean {
  if (!err) return false;
  const msg = String(err.message || '');
  return (
    /null value in column ["']duration_bucket["']/i.test(msg) ||
    (String(err.code || '') === '23502' && /duration_bucket/i.test(msg))
  );
}

export function isDurationBucketConstraintError(
  err: { message?: string | null; code?: string | null } | null | undefined
): boolean {
  if (!err) return false;
  const msg = String(err.message || '');
  return (
    /viral_patterns_duration_bucket_check/i.test(msg) ||
    isDurationBucketNullError(err) ||
    (String(err.code || '') === '23514' && /duration_bucket/i.test(msg))
  );
}

export function isAnalysisSourceConstraintError(
  err: { message?: string | null; code?: string | null } | null | undefined
): boolean {
  if (!err) return false;
  const msg = String(err.message || '');
  return (
    /viral_patterns_analysis_source_check/i.test(msg) ||
    /null value in column ["']analysis_source["']/i.test(msg) ||
    ((String(err.code || '') === '23514' || String(err.code || '') === '23502') &&
      /analysis_source/i.test(msg))
  );
}

function buildDurationBucketCandidates(
  durationSec: number | null | undefined,
  rawBucket?: unknown
): Array<{
  value: string | null;
  schemeId: string;
  isMissingFallback: boolean;
}> {
  const hasValidDuration =
    typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 0;
  const orderedSchemes = [
    ...DURATION_BUCKET_SCHEMES.filter((s) => s.id === activeDurationBucketSchemeId),
    ...DURATION_BUCKET_SCHEMES.filter((s) => s.id !== activeDurationBucketSchemeId),
  ];

  const out: Array<{ value: string | null; schemeId: string; isMissingFallback: boolean }> = [];
  const seen = new Set<string>();
  const pushCandidate = (value: string | null, schemeId: string, isMissingFallback: boolean) => {
    if (value === null && !durationBucketAllowsNull) return;
    const key = value === null ? '__NULL__' : value;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ value, schemeId, isMissingFallback });
  };

  if (!hasValidDuration) {
    if (
      activeMissingDurationBucketValue &&
      activeMissingDurationBucketValue !== '__USE_ACTIVE_MEDIAN__'
    ) {
      pushCandidate(activeMissingDurationBucketValue, activeDurationBucketSchemeId, true);
    }
    if (activeDurationBucketSchemeId === 'under20_20to45_45to60_over60') {
      pushCandidate(normalizeDurationBucket(null, rawBucket), activeDurationBucketSchemeId, true);
    }
    for (const scheme of orderedSchemes) {
      if (scheme.id === 'null_bucket') continue;
      pushCandidate(scheme.map(30), scheme.id, true);
    }
    pushCandidate('unknown', activeDurationBucketSchemeId, true);
    pushCandidate(null, 'null_bucket', true);
    return out;
  }

  for (const scheme of orderedSchemes) {
    pushCandidate(scheme.map(durationSec), scheme.id, false);
  }
  return out;
}

function buildAnalysisSourceCandidates(desiredSource: string | null | undefined): string[] {
  const clean = String(desiredSource || 'manual').trim() || 'manual';
  const cached = resolvedAnalysisSourceByIntent.get(clean);

  let fallbacks: string[];
  if (clean === 'video_multimodal') {
    fallbacks = [
      'video_multimodal',
      'frames_and_transcript',
      'video_and_transcript',
      'gemini_video',
      'video_and_captions',
      'transcript_and_caption',
      'transcript_only',
      'ai_dissection',
      'manual',
      'niche_learner',
      'auto',
    ];
  } else if (clean === 'transcript_plus_thumbnail') {
    fallbacks = [
      'transcript_plus_thumbnail',
      'frames_and_transcript',
      'transcript_and_caption',
      'transcript_only',
      'metrics_and_caption',
      'caption_only',
      'ai_dissection',
      'manual',
      'niche_learner',
      'auto',
    ];
  } else if (clean === 'transcript_and_caption') {
    fallbacks = [
      'transcript_and_caption',
      'transcript_only',
      'frames_and_transcript',
      'video_and_transcript',
      'transcript',
      'metrics_and_caption',
      'caption_only',
      'manual',
      'niche_learner',
      'unknown',
      'video_and_captions',
      'audio_transcript',
      'gemini_video',
      'ai_dissection',
      'auto',
    ];
  } else if (clean === 'caption_only') {
    fallbacks = [
      'caption_only',
      'metrics_and_caption',
      'caption',
      'metadata_only',
      'manual',
      'niche_learner',
      'unknown',
      'caption_and_metrics',
      'captions_only',
      'ai_dissection',
      'auto',
    ];
  } else {
    fallbacks = [
      clean,
      'manual',
      'frames_and_transcript',
      'transcript_only',
      'metrics_and_caption',
      'caption_only',
      'niche_learner',
      'unknown',
      'caption_and_metrics',
      'ai_dissection',
      'auto',
    ];
  }

  return Array.from(new Set([cached, ...fallbacks].filter((v): v is string => Boolean(v))));
}

interface PostgresErrorLike {
  code?: string | null;
  message?: string | null;
  details?: string | null;
  hint?: string | null;
}

function formatPostgresErrorDetails(err: PostgresErrorLike | null | undefined): string {
  if (!err) return 'Unknown database error';
  const parts = [
    err.code ? `code=${err.code}` : '',
    err.message ? err.message : '',
    err.details ? `details=${err.details}` : '',
    err.hint ? `hint=${err.hint}` : '',
  ].filter(Boolean);
  return parts.join(' | ') || 'Unknown database error';
}

function isUniqueViolationError(err: PostgresErrorLike | null | undefined): boolean {
  if (!err) return false;
  if (String(err.code || '') === '23505') return true;
  return /duplicate key|unique constraint/i.test(String(err.message || ''));
}

function extractMissingOptionalViralPatternColumns(
  err: PostgresErrorLike | null | undefined
): string[] {
  if (!err) return [];
  const msg = String(err.message || '');
  const code = String(err.code || '');
  const isMissingColError =
    code === 'PGRST204' ||
    code === '42703' ||
    /schema cache|does not exist|unknown column|unexpected column/i.test(msg);
  if (!isMissingColError) return [];
  const missing: string[] = [];
  for (const col of OPTIONAL_VIRAL_PATTERN_TAXONOMY_COLUMNS) {
    if (new RegExp(`\\b${col}\\b`, 'i').test(msg)) {
      missing.push(col);
    }
  }
  return missing;
}

export function normalizeViralPatternRowFields(
  basePayload: Record<string, unknown>,
  overrides?: {
    durationBucket?: string | null;
    analysisSource?: string | null;
  }
): Record<string, unknown> {
  const durationSec = toNullablePositiveInt(basePayload.duration_sec);
  const rawBucket =
    overrides && 'durationBucket' in overrides
      ? overrides.durationBucket
      : basePayload.duration_bucket;
  const resolvedBucket =
    overrides && 'durationBucket' in overrides
      ? overrides.durationBucket === null
        ? null
        : typeof overrides.durationBucket === 'string' && overrides.durationBucket.trim()
          ? overrides.durationBucket.trim()
          : normalizeDurationBucket(durationSec, rawBucket)
      : normalizeDurationBucket(durationSec, rawBucket);

  const canonicalFormatCategory =
    normalizeVideoFormat(basePayload.format_category) ||
    normalizeVideoFormat(basePayload.format_subtype) ||
    'talking_head';
  const rawViews = toNullableInt(basePayload.views);
  const rawLikes = toNullableInt(basePayload.likes);
  const rawComments = toNullableInt(basePayload.comments);
  const rawOutlier = toNullableFiniteNumber(basePayload.outlier_score);

  const out: Record<string, unknown> = {
    ...basePayload,
    scope: normalizeViralPatternScope(basePayload.scope),
    platform: normalizeViralPatternPlatform(basePayload.platform),
    duration_sec: durationSec,
    duration_bucket: resolvedBucket,
    format_category: canonicalFormatCategory,
    format_subtype: nonEmptyText(basePayload.format_subtype, canonicalFormatCategory, 60),
    editing_style: normalizeEditingStyle(basePayload.editing_style),
    content_archetype: normalizeContentArchetype(basePayload.content_archetype),
    goal: nonEmptyText(basePayload.goal, 'attract', 80),
    hook_type: nonEmptyText(basePayload.hook_type, 'curiosity_gap', 80),
    analysis_source: nonEmptyText(
      overrides?.analysisSource ?? basePayload.analysis_source,
      'caption_only',
      64
    ),
    quality_score: clampQualityScore(basePayload.quality_score, 7),
    views: rawViews === null ? null : Math.max(0, rawViews),
    likes: rawLikes === null ? null : Math.max(0, rawLikes),
    comments: rawComments === null ? null : Math.max(0, rawComments),
    creator_median_views: toNonNegativeInt(basePayload.creator_median_views, 0),
    outlier_score: rawOutlier === null ? null : Math.max(0, Math.round(rawOutlier * 100) / 100),
    thumbnail_url: sanitizeViralPatternMediaUrl(basePayload.thumbnail_url),
    source_url: sanitizeViralPatternMediaUrl(basePayload.source_url) ?? basePayload.source_url,
  };

  if (out.scope === 'global') {
    out.user_id = null;
    out.profile_id = null;
  }

  return out;
}

function finalizeViralPatternWritePayload(
  basePayload: Record<string, unknown>,
  resolved: { durationBucket: string | null; analysisSource: string }
): Record<string, unknown> {
  const out = normalizeViralPatternRowFields(basePayload, {
    durationBucket: resolved.durationBucket,
    analysisSource: resolved.analysisSource,
  });
  for (const col of omittedOptionalViralPatternColumns) {
    delete out[col];
  }
  return out;
}

async function writeViralPatternWithSchemaFallback<
  T extends { error?: PostgresErrorLike | null },
>(
  params: {
    durationSec: number | null | undefined;
    analysisSource: string | null | undefined;
  },
  attemptWrite: (resolved: { durationBucket: string | null; analysisSource: string }) => Promise<T>
): Promise<{
  result: T;
  resolvedBucket: string | null;
  resolvedAnalysisSource: string;
}> {
  const intentSource = String(params.analysisSource || 'manual').trim() || 'manual';
  const bucketCandidates = buildDurationBucketCandidates(params.durationSec);
  const sourceCandidates = buildAnalysisSourceCandidates(intentSource);

  let bucketIdx = 0;
  let sourceIdx = 0;
  let lastResult: T | null = null;
  const maxIterations =
    bucketCandidates.length +
    sourceCandidates.length +
    OPTIONAL_VIRAL_PATTERN_TAXONOMY_COLUMNS.length +
    3;

  for (let step = 0; step < maxIterations; step++) {
    const bucketEntry = bucketCandidates[Math.min(bucketIdx, bucketCandidates.length - 1)];
    const sourceCandidate = sourceCandidates[Math.min(sourceIdx, sourceCandidates.length - 1)];

    const res = await attemptWrite({
      durationBucket: bucketEntry.value,
      analysisSource: sourceCandidate,
    });
    lastResult = res;

    if (!res.error) {
      if (!bucketEntry.isMissingFallback && bucketEntry.schemeId !== activeDurationBucketSchemeId) {
        console.log(
          `[nicheLearner] Adapted viral_patterns duration_bucket scheme to "${bucketEntry.schemeId}" (value=${bucketEntry.value ?? 'null'})`
        );
        activeDurationBucketSchemeId = bucketEntry.schemeId;
      } else if (bucketEntry.isMissingFallback) {
        if (bucketEntry.value === 'unknown') {
          activeMissingDurationBucketValue = 'unknown';
        } else if (bucketEntry.value !== null) {
          activeDurationBucketSchemeId = bucketEntry.schemeId;
          activeMissingDurationBucketValue = '__USE_ACTIVE_MEDIAN__';
        }
      }

      if (sourceCandidate !== intentSource && resolvedAnalysisSourceByIntent.get(intentSource) !== sourceCandidate) {
        console.log(
          `[nicheLearner] Adapted viral_patterns analysis_source "${intentSource}" -> "${sourceCandidate}"`
        );
        resolvedAnalysisSourceByIntent.set(intentSource, sourceCandidate);
      }

      return {
        result: res,
        resolvedBucket: bucketEntry.value,
        resolvedAnalysisSource: sourceCandidate,
      };
    }

    const missingOptionalCols = extractMissingOptionalViralPatternColumns(res.error);
    if (missingOptionalCols.length > 0) {
      let addedNew = false;
      for (const col of missingOptionalCols) {
        if (!omittedOptionalViralPatternColumns.has(col)) {
          omittedOptionalViralPatternColumns.add(col);
          addedNew = true;
        }
      }
      if (addedNew) {
        console.log(
          `[nicheLearner] Adapted viral_patterns optional columns (omitting missing: ${missingOptionalCols.join(', ')})`
        );
        continue;
      }
    }

    if (isDurationBucketConstraintError(res.error)) {
      if (isDurationBucketNullError(res.error)) {
        durationBucketAllowsNull = false;
      }
      bucketIdx += 1;
      while (
        bucketIdx < bucketCandidates.length &&
        bucketCandidates[bucketIdx].value === null &&
        !durationBucketAllowsNull
      ) {
        bucketIdx += 1;
      }
      if (bucketIdx >= bucketCandidates.length) {
        return {
          result: res,
          resolvedBucket: bucketEntry.value,
          resolvedAnalysisSource: sourceCandidate,
        };
      }
      continue;
    }

    if (isAnalysisSourceConstraintError(res.error)) {
      sourceIdx += 1;
      if (sourceIdx >= sourceCandidates.length) {
        return {
          result: res,
          resolvedBucket: bucketEntry.value,
          resolvedAnalysisSource: sourceCandidate,
        };
      }
      continue;
    }

    return {
      result: res,
      resolvedBucket: bucketEntry.value,
      resolvedAnalysisSource: sourceCandidate,
    };
  }

  return {
    result: lastResult as T,
    resolvedBucket: bucketCandidates[0]?.value ?? null,
    resolvedAnalysisSource: sourceCandidates[0] || intentSource,
  };
}

function isMeaninglessOrUnverifiedText(raw: unknown): boolean {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) return true;
  const upper = trimmed.toUpperCase();
  if (upper === 'NONE' || upper === 'N/A' || upper === 'NULL') return true;
  if (/^unverified\b/i.test(trimmed)) return true;
  return false;
}

function pickFirstGroundedText(candidates: Array<unknown>, fallback: string): string {
  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue;
    const cleaned = stripMarkdownPlainText(candidate).replace(/\s+/g, ' ').trim();
    if (!isMeaninglessOrUnverifiedText(cleaned)) {
      return cleaned;
    }
  }
  return fallback;
}

const OPTIONAL_NICHE_ITEM_COLUMNS = [
  'skeleton_title',
  'pillar_niche',
  'media_fallback_reason',
] as const;
const OPTIONAL_NICHE_JOB_COLUMNS = [
  'secondary_niches',
  'niche_allocation_mode',
  'niche_quotas',
] as const;
const OPTIONAL_PLAYBOOK_COLUMNS = [
  'secondary_niches',
  'niche_allocation_mode',
  'pillar_breakdowns',
] as const;

function extractMissingOptionalColumns(
  err: { message?: string | null; code?: string | null } | null | undefined,
  optionalColumns: readonly string[]
): string[] {
  if (!err) return [];
  const msg = String(err.message || '');
  const isMissingColError =
    err.code === 'PGRST204' ||
    err.code === '42703' ||
    /schema cache|PGRST204|does not exist|unknown column|could not find the/i.test(msg);
  if (!isMissingColError) return [];
  const missing: string[] = [];
  for (const col of optionalColumns) {
    if (new RegExp(`\\b${col}\\b`, 'i').test(msg)) {
      missing.push(col);
    }
  }
  return missing;
}

function stripColumnsFromPayload<
  T extends Record<string, unknown> | Array<Record<string, unknown>>,
>(payload: T, columnsToStrip: readonly string[]): T {
  if (columnsToStrip.length === 0) return payload;
  const stripSet = new Set(columnsToStrip);
  if (Array.isArray(payload)) {
    return payload.map((row) => {
      if (!row || typeof row !== 'object') return row;
      const next: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(row)) {
        if (!stripSet.has(k)) next[k] = v;
      }
      return next;
    }) as T;
  }
  if (payload && typeof payload === 'object') {
    const next: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(payload)) {
      if (!stripSet.has(k)) next[k] = v;
    }
    return next as T;
  }
  return payload;
}

async function runOptionalColumnWriteWithFallback<
  T extends Record<string, unknown> | Array<Record<string, unknown>>,
  R extends { error: { message?: string | null; code?: string | null } | null },
>(
  payload: T,
  optionalColumns: readonly string[],
  executor: (resolvedPayload: T) => Promise<R>
): Promise<R> {
  let currentPayload = payload;
  const stripped = new Set<string>();
  const maxAttempts = optionalColumns.length + 1;
  let lastResult: R | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const res = await executor(currentPayload);
    lastResult = res;
    if (!res.error) return res;

    const missingCols = extractMissingOptionalColumns(res.error, optionalColumns).filter(
      (c) => !stripped.has(c)
    );
    if (missingCols.length === 0) {
      return res;
    }
    for (const c of missingCols) stripped.add(c);
    currentPayload = stripColumnsFromPayload(currentPayload, missingCols);
  }

  return lastResult as R;
}

async function runNicheItemWriteWithSkeletonFallback<
  T extends Record<string, unknown> | Array<Record<string, unknown>>,
  R extends { error: { message?: string | null; code?: string | null } | null },
>(payload: T, executor: (resolvedPayload: T) => Promise<R>): Promise<R> {
  return runOptionalColumnWriteWithFallback(payload, OPTIONAL_NICHE_ITEM_COLUMNS, executor);
}

function ensureGroundedDissectionMechanics(
  mechanics: DissectedViralPatternMechanics,
  context?: { caption?: string; transcript?: string }
): DissectedViralPatternMechanics {
  const groundedTitle = pickFirstGroundedText(
    [
      mechanics.skeleton_title,
      mechanics.hook_breakdown?.spoken_line_pattern,
      mechanics.why_it_worked ? mechanics.why_it_worked.slice(0, 120) : '',
      context?.caption ? context.caption.slice(0, 96) : '',
      context?.transcript ? context.transcript.slice(0, 96) : '',
      mechanics.format_subtype ? mechanics.format_subtype.replace(/_/g, ' ') : '',
    ],
    'Analyzed Viral Pattern'
  ).slice(0, 160);

  if (groundedTitle === mechanics.skeleton_title) return mechanics;
  return {
    ...mechanics,
    skeleton_title: groundedTitle,
  };
}

/**
 * Maps `DissectedViralPatternMechanics` to flattened columns on `public.niche_learning_items`
 * (including `skeleton_title`, with graceful PGRST204 fallback if omitted in older schemas).
 */
function flattenMechanicsForItemDb(m: DissectedViralPatternMechanics): Record<string, unknown> {
  const groundedTitle = pickFirstGroundedText(
    [
      m.skeleton_title,
      m.hook_breakdown?.spoken_line_pattern,
      m.why_it_worked ? m.why_it_worked.slice(0, 120) : '',
      m.format_subtype ? m.format_subtype.replace(/_/g, ' ') : '',
    ],
    'Analyzed Viral Pattern'
  ).slice(0, 160);

  return {
    skeleton_title: groundedTitle,
    format_category: m.format_category,
    format_subtype: m.format_subtype,
    trend_or_style_tags: m.trend_or_style_tags || [],
    hook_breakdown: m.hook_breakdown,
    beats_json: m.beats_json || [],
    retention_loops: m.retention_loops || [],
    payoff_timestamp: m.payoff_timestamp,
    spoken_delivery: m.spoken_delivery,
    audio_and_sfx: m.audio_and_sfx,
    visual_packaging: m.visual_packaging,
    cta_mechanic: m.cta_mechanic,
    why_it_worked: m.why_it_worked,
    how_to_adapt_to_any_niche: m.how_to_adapt_to_any_niche,
    quality_score: m.quality_score,
  };
}

/**
 * Reconstructs `DissectedViralPatternMechanics` from either flattened `niche_learning_items`
 * columns or a legacy `mechanics_json` object in mock tests.
 */
function extractMechanicsFromItemRow(
  row: Record<string, unknown> | NicheLearningItemRow | null | undefined
): DissectedViralPatternMechanics | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;
  if (r.mechanics_json && typeof r.mechanics_json === 'object') {
    const legacyMech = r.mechanics_json as DissectedViralPatternMechanics;
    const resolvedTitle = pickFirstGroundedText(
      [
        r.skeleton_title,
        legacyMech.skeleton_title,
        legacyMech.hook_breakdown?.spoken_line_pattern,
        legacyMech.hook_breakdown?.on_screen_text_pattern,
        typeof legacyMech.why_it_worked === 'string' ? legacyMech.why_it_worked.slice(0, 120) : '',
        legacyMech.format_subtype,
      ],
      'Analyzed Viral Pattern'
    );
    return resolvedTitle === legacyMech.skeleton_title
      ? legacyMech
      : { ...legacyMech, skeleton_title: resolvedTitle };
  }
  if (!r.hook_breakdown && !r.beats_json && !r.why_it_worked && !r.format_subtype) {
    return null;
  }
  const hookBreakdown =
    r.hook_breakdown && typeof r.hook_breakdown === 'object'
      ? (r.hook_breakdown as DissectedViralPatternMechanics['hook_breakdown'])
      : {
          spoken_line_pattern: '',
          on_screen_text_pattern: '',
          visual_interrupt: 'unverified',
        };
  const trendTags = Array.isArray(r.trend_or_style_tags)
    ? r.trend_or_style_tags.map(String)
    : [];
  const derivedTitle = pickFirstGroundedText(
    [
      r.skeleton_title,
      hookBreakdown.spoken_line_pattern,
      hookBreakdown.on_screen_text_pattern,
      typeof r.why_it_worked === 'string' ? r.why_it_worked.slice(0, 120) : '',
      typeof r.format_subtype === 'string' ? r.format_subtype : '',
    ],
    'Analyzed Viral Pattern'
  );

  const canonicalFormatCategory =
    normalizeVideoFormat(r.format_category) ||
    normalizeVideoFormat(r.format_subtype) ||
    'talking_head';
  const normalizedEditingStyle = normalizeEditingStyle(r.editing_style);
  const normalizedContentArchetype = normalizeContentArchetype(r.content_archetype);

  return {
    format_category: canonicalFormatCategory,
    format_subtype: String(r.format_subtype || canonicalFormatCategory || 'talking_head'),
    editing_style: normalizedEditingStyle,
    content_archetype: normalizedContentArchetype,
    trend_or_style_tags: trendTags,
    goal: String(r.goal || 'retention_and_saves'),
    hook_type: String(r.hook_type || trendTags[0] || r.format_subtype || 'hook'),
    skeleton_title: derivedTitle,
    hook_breakdown: hookBreakdown,
    beats_json: Array.isArray(r.beats_json)
      ? (r.beats_json as DissectedViralPatternMechanics['beats_json'])
      : [],
    retention_loops: Array.isArray(r.retention_loops) ? r.retention_loops.map(String) : [],
    payoff_timestamp: String(r.payoff_timestamp || 'final third'),
    spoken_delivery:
      r.spoken_delivery && typeof r.spoken_delivery === 'object'
        ? (r.spoken_delivery as DissectedViralPatternMechanics['spoken_delivery'])
        : {
            has_speech: true,
            wpm: null,
            avg_sentence_words: null,
            tone: 'unverified',
            cadence_notes: 'unverified',
          },
    audio_and_sfx:
      r.audio_and_sfx && typeof r.audio_and_sfx === 'object'
        ? (r.audio_and_sfx as DissectedViralPatternMechanics['audio_and_sfx'])
        : { music_vibe: 'unverified', sfx_cues: ['unverified'] },
    visual_packaging:
      r.visual_packaging && typeof r.visual_packaging === 'object'
        ? (r.visual_packaging as DissectedViralPatternMechanics['visual_packaging'])
        : {
            framing: 'unverified',
            camera_movement: 'unverified',
            broll_ratio: 'unverified',
            color_and_lighting: 'unverified',
            text_and_font_style: 'unverified',
          },
    cta_mechanic:
      r.cta_mechanic && typeof r.cta_mechanic === 'object'
        ? (r.cta_mechanic as DissectedViralPatternMechanics['cta_mechanic'])
        : { type: 'save_or_follow', timing: 'final 3s', loop_to_start: false, cta_pattern: '' },
    why_it_worked: String(r.why_it_worked || ''),
    how_to_adapt_to_any_niche: String(r.how_to_adapt_to_any_niche || ''),
    quality_score: typeof r.quality_score === 'number' ? r.quality_score : 7,
  };
}

function normalizeJobForClient(
  row: Record<string, unknown> | NicheLearningJobRow | null | undefined
): (NicheLearningJobRow & { last_error?: string | null }) | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;
  const realError = (r.last_error ?? r.error_message ?? null) as string | null;
  const snap =
    r.creator_dna_snapshot && typeof r.creator_dna_snapshot === 'object'
      ? (r.creator_dna_snapshot as Record<string, unknown>)
      : {};
  const nicheLabel = String(r.niche_label || snap.niche || '').trim();
  const secondaryNiches = sanitizeSecondaryNiches(
    Array.isArray(r.secondary_niches) ? r.secondary_niches : snap.secondaryNiches,
    nicheLabel
  );
  const allocationMode = normalizeNicheAllocationMode(
    r.niche_allocation_mode ?? snap.nicheAllocationMode
  );
  const targetVideos = Number(r.target_videos) || DEFAULT_NICHE_LEARNER_TARGET_VIDEOS;
  const nicheQuotas =
    Array.isArray(r.niche_quotas) && r.niche_quotas.length > 0
      ? (r.niche_quotas as NichePillarQuota[])
      : Array.isArray(snap.nicheQuotas) && snap.nicheQuotas.length > 0
        ? (snap.nicheQuotas as NichePillarQuota[])
        : nicheLabel
          ? computeNicheQuotas(nicheLabel, secondaryNiches, allocationMode, targetVideos)
          : [];
  return {
    ...(r as unknown as NicheLearningJobRow),
    secondary_niches: secondaryNiches,
    niche_allocation_mode: allocationMode,
    niche_quotas: nicheQuotas,
    last_error: realError,
    error_message: realError,
  };
}

function normalizeItemForClient(row: Record<string, unknown> | NicheLearningItemRow): NicheLearningItemRow {
  const r = row as Record<string, unknown>;
  const platform = String(r.platform || r.source_platform || 'instagram');
  const rawThumb = typeof r.thumbnail_url === 'string' ? r.thumbnail_url : null;
  return {
    ...(r as unknown as NicheLearningItemRow),
    pillar_niche:
      typeof r.pillar_niche === 'string' && r.pillar_niche.trim()
        ? r.pillar_niche.trim()
        : typeof r.niche_tag === 'string' && r.niche_tag.trim()
          ? r.niche_tag.trim()
          : null,
    source_platform: platform,
    thumbnail_url: buildProxiedInstagramThumbnailUrl(rawThumb) || rawThumb,
    mechanics_json: extractMechanicsFromItemRow(r),
    updated_at: String(r.analyzed_at || r.updated_at || r.created_at || ''),
  };
}

function normalizePlaybookForClient(
  row: Record<string, unknown> | UserNichePlaybookRow | null | undefined
): UserNichePlaybookRow | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;
  const ts = String(r.synthesized_at || r.updated_at || '');
  const nicheLabel = String(r.niche_label || '').trim();
  const secondaryNiches = sanitizeSecondaryNiches(r.secondary_niches, nicheLabel);
  const allocationMode = normalizeNicheAllocationMode(r.niche_allocation_mode);
  const pillarBreakdowns = Array.isArray(r.pillar_breakdowns)
    ? (r.pillar_breakdowns as NichePillarBreakdown[])
    : [];
  return {
    ...(r as unknown as UserNichePlaybookRow),
    secondary_niches: secondaryNiches,
    niche_allocation_mode: allocationMode,
    pillar_breakdowns: pillarBreakdowns,
    synthesized_at: ts,
    updated_at: String(r.updated_at || ts),
  };
}

/**
 * Triggers an immediate non-blocking worker tick after Run Job, Resume, Enqueue, or Re-Analyze
 * so newly queued jobs never sit idle for 65 seconds waiting on the interval timer.
 */
let workerTickQueuedJobId: string | null | undefined = undefined;
let workerTickQueuedItemId: string | null | undefined = undefined;

export function triggerImmediateNicheLearnerTick(
  supabaseClient?: SupabaseClient | null,
  preferredJobId?: string,
  preferredItemId?: string
): void {
  if (workerTickInFlight) {
    workerTickQueuedJobId = preferredJobId ?? workerTickQueuedJobId ?? null;
    workerTickQueuedItemId = preferredItemId ?? workerTickQueuedItemId ?? null;
    return;
  }
  setImmediate(() => {
    if (workerTickInFlight) {
      workerTickQueuedJobId = preferredJobId ?? workerTickQueuedJobId ?? null;
      workerTickQueuedItemId = preferredItemId ?? workerTickQueuedItemId ?? null;
      return;
    }
    workerTickInFlight = true;
    void runSingleNicheLearnerTick({ supabaseClient, preferredJobId, preferredItemId })
      .catch((err) => {
        console.warn('[nicheLearner] Immediate worker tick error:', err);
      })
      .finally(() => {
        workerTickInFlight = false;
        if (workerTickQueuedJobId !== undefined || workerTickQueuedItemId !== undefined) {
          const nextQueuedJob = workerTickQueuedJobId;
          const nextQueuedItem = workerTickQueuedItemId;
          workerTickQueuedJobId = undefined;
          workerTickQueuedItemId = undefined;
          triggerImmediateNicheLearnerTick(
            supabaseClient,
            nextQueuedJob || undefined,
            nextQueuedItem || undefined
          );
        }
      });
  });
}

function normalizeNicheCompareKey(raw: string): string {
  return stripMarkdownPlainText(String(raw || ''))
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function scrubStringWithTaboo(raw: string, tabooWords: string[], maxLen = 400): string {
  const plain = stripMarkdownPlainText(raw);
  if (!plain) return '';
  if (tabooWords.length === 0) return plain.slice(0, maxLen).trim();
  const scrubbed = sanitizeTabooWordsDeterministic(plain, tabooWords).text;
  return scrubbed.slice(0, maxLen).trim();
}

function buildPersonalWinnerPatternPayload(params: {
  userId: string;
  profileId: string;
  nicheLabel: string;
  nicheTags: string[];
  winner: PersonalWinnerRecord;
}): Record<string, unknown> {
  const { userId, profileId, nicheLabel, nicheTags, winner } = params;
  const beats =
    Array.isArray(winner.beatsJson) && winner.beatsJson.length >= 3
      ? winner.beatsJson.map((b, idx) => ({
          beat: b.beat || idx + 1,
          time: b.time || `${idx * 5}s–${(idx + 1) * 5}s`,
          role: b.role || (idx === 0 ? 'Hook' : `Beat ${idx + 1}`),
          mechanic: b.mechanic || 'Deliver concrete step or proof',
          visual_cue: b.visualCue || 'Direct visual illustration',
        }))
      : [
          {
            beat: 1,
            time: '0:00–0:03',
            role: 'Hook',
            mechanic: winner.hookBreakdown.spokenLinePattern || winner.title,
            visual_cue: winner.hookBreakdown.visualInterrupt || 'Immediate opening visual hook',
          },
          {
            beat: 2,
            time: '0:03–0:18',
            role: 'Core Proof',
            mechanic: winner.howItWorked || winner.whyItWorked || 'Deliver clear proof and pacing',
            visual_cue: 'Show concrete proof or demonstration',
          },
          {
            beat: 3,
            time: '0:18–0:30',
            role: 'Payoff & CTA',
            mechanic: winner.repeatableFormula || 'Wrap with clear takeaway and follow/save CTA',
            visual_cue: 'Clean payoff frame + on-screen CTA',
          },
        ];

  const shortcode =
    winner.sourceShortcode || `personal_${crypto.createHash('sha1').update(`${profileId}:${winner.id}`).digest('hex').slice(0, 14)}`;

  return {
    scope: 'personal',
    user_id: userId,
    profile_id: profileId,
    platform: normalizeViralPatternPlatform(winner.platform),
    source_shortcode: shortcode,
    source_url: winner.sourceUrl,
    creator_handle: null,
    thumbnail_url: sanitizeViralPatternMediaUrl(
      buildProxiedInstagramThumbnailUrl(winner.thumbnailUrl) || winner.thumbnailUrl
    ),
    original_niche: nicheLabel,
    niche_tags: nicheTags,
    views: Math.max(0, toNonNegativeInt(winner.views, 0)),
    likes: Math.max(0, toNonNegativeInt(winner.likes, 0)),
    comments: Math.max(0, toNonNegativeInt(winner.comments, 0)),
    creator_median_views: 0,
    outlier_score: Math.max(0, Number(winner.outlierScore) || 0),
    duration_sec: toNullablePositiveInt(winner.durationSec),
    duration_bucket: computeDurationBucket(winner.durationSec),
    analysis_source: winner.analysisSource || 'manual',
    format_category: normalizeVideoFormat(winner.formatSubtype) || 'talking_head',
    format_subtype: winner.formatSubtype || 'talking_head',
    editing_style: null,
    content_archetype: null,
    trend_or_style_tags: ['personal_winner', (winner.formatSubtype || 'talking_head').toLowerCase()],
    goal: 'proven_creator_winner',
    hook_type: 'proven_personal_hook',
    skeleton_title: winner.title.slice(0, 160),
    hook_breakdown: {
      spoken_line_pattern: winner.hookBreakdown.spokenLinePattern || winner.title,
      on_screen_text_pattern: winner.hookBreakdown.onScreenTextPattern || winner.title.slice(0, 60),
      visual_interrupt: winner.hookBreakdown.visualInterrupt || 'unverified',
    },
    beats_json: beats,
    retention_loops: [winner.howItWorked || 'Pacing matched creator personal winner'].filter(Boolean),
    payoff_timestamp: 'final third',
    spoken_delivery: {
      has_speech: true,
      wpm: null,
      avg_sentence_words: null,
      tone: 'creator_proven_voice',
      cadence_notes: winner.howItWorked || 'unverified',
    },
    audio_and_sfx: {
      music_vibe: 'unverified',
      sfx_cues: ['unverified'],
    },
    visual_packaging: {
      framing: 'unverified',
      camera_movement: 'unverified',
      broll_ratio: 'unverified',
      color_and_lighting: 'unverified',
      text_and_font_style: winner.hookBreakdown.onScreenTextPattern || 'unverified',
    },
    cta_mechanic: {
      type: 'save_or_follow',
      timing: 'final 3s',
      loop_to_start: false,
      cta_pattern: winner.repeatableFormula || 'Direct creator takeaway CTA',
    },
    why_it_worked: winner.whyItWorked || 'Creator-verified high-performing winner.',
    how_to_adapt_to_any_niche:
      winner.repeatableFormula || 'Reapply the creator’s opening hook and proof structure.',
    quality_score: 9,
    is_active: true,
    analyzed_at: winner.analyzedAt || new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

/**
 * Mirrors Feature B `provenWinners` into `public.viral_patterns` with `scope = 'personal'`
 * so the creator's own proven winners always receive top retrieval weight.
 */
export async function syncPersonalWinnersToViralPatterns(params: {
  userId: string;
  profileId: string;
  nicheLabel: string;
  nicheTags: string[];
  provenWinners?: PersonalWinnerRecord[];
  tabooWords?: string[];
  supabaseClient?: SupabaseClient | null;
}): Promise<number> {
  const supabase = getServiceSupabase(params.supabaseClient);
  if (!supabase || !Array.isArray(params.provenWinners) || params.provenWinners.length === 0) {
    return 0;
  }

  let synced = 0;
  for (let i = 0; i < params.provenWinners.length; i++) {
    const clean = sanitizePersonalWinner(params.provenWinners[i], params.tabooWords, i + 1);
    if (!clean) continue;
    const row = buildPersonalWinnerPatternPayload({
      userId: params.userId,
      profileId: params.profileId,
      nicheLabel: params.nicheLabel,
      nicheTags: params.nicheTags,
      winner: clean,
    });
    const desiredSource = String(row.analysis_source || 'manual');
    const shortcode = String(row.source_shortcode || '').trim();

    const { data: existing, error: lookupErr } = await supabase
      .from('viral_patterns')
      .select('id')
      .eq('scope', 'personal')
      .eq('user_id', params.userId)
      .eq('profile_id', params.profileId)
      .eq('source_shortcode', shortcode)
      .maybeSingle();

    if (lookupErr) {
      console.error(
        '[nicheLearner] personal winner lookup failed:',
        formatPostgresErrorDetails(lookupErr),
        { userId: params.userId, profileId: params.profileId, shortcode }
      );
      continue;
    }

    if (existing?.id) {
      const { result: updRes } = await writeViralPatternWithSchemaFallback(
        { durationSec: clean.durationSec, analysisSource: desiredSource },
        async ({ durationBucket, analysisSource }) =>
          supabase
            .from('viral_patterns')
            .update(finalizeViralPatternWritePayload(row, { durationBucket, analysisSource }))
            .eq('id', existing.id)
            .select('id')
            .single()
      );
      if (!updRes.error) {
        synced += 1;
      } else {
        console.error(
          '[nicheLearner] personal winner update failed:',
          formatPostgresErrorDetails(updRes.error),
          { id: existing.id, shortcode }
        );
      }
      continue;
    }

    const {
      result: insRes,
      resolvedBucket,
      resolvedAnalysisSource,
    } = await writeViralPatternWithSchemaFallback(
      { durationSec: clean.durationSec, analysisSource: desiredSource },
      async ({ durationBucket, analysisSource }) =>
        supabase
          .from('viral_patterns')
          .insert(finalizeViralPatternWritePayload(row, { durationBucket, analysisSource }))
          .select('id')
          .single()
    );

    if (!insRes.error) {
      synced += 1;
    } else if (isUniqueViolationError(insRes.error)) {
      const { data: racedRow } = await supabase
        .from('viral_patterns')
        .select('id')
        .eq('scope', 'personal')
        .eq('user_id', params.userId)
        .eq('profile_id', params.profileId)
        .eq('source_shortcode', shortcode)
        .maybeSingle();
      if (racedRow?.id) {
        const { result: racedUpdRes } = await writeViralPatternWithSchemaFallback(
          { durationSec: clean.durationSec, analysisSource: resolvedAnalysisSource },
          async ({ durationBucket, analysisSource }) =>
            supabase
              .from('viral_patterns')
              .update(
                finalizeViralPatternWritePayload(row, {
                  durationBucket: durationBucket ?? resolvedBucket,
                  analysisSource,
                })
              )
              .eq('id', racedRow.id)
              .select('id')
              .single()
        );
        if (!racedUpdRes.error) {
          synced += 1;
        } else {
          console.error(
            '[nicheLearner] personal winner 23505 race update failed:',
            formatPostgresErrorDetails(racedUpdRes.error),
            { id: racedRow.id, shortcode }
          );
        }
      } else {
        console.error(
          '[nicheLearner] personal winner 23505 lookup returned null:',
          formatPostgresErrorDetails(insRes.error),
          { shortcode }
        );
      }
    } else {
      console.error(
        '[nicheLearner] personal winner insert failed:',
        formatPostgresErrorDetails(insRes.error),
        { shortcode }
      );
    }
  }
  return synced;
}

/**
 * Extracts raw candidate Reels from ScrapeCreators search payloads using BOTH VideoRadar's
 * popular-search parser (for `zeroViewCreators`, `creatorCandidates`, `suggestedTerms`) and
 * `parseScrapeCreatorsUserReelsPayload`.
 */
export function extractDiscoveryCandidatesFromSearchPayload(
  payload: unknown
): { candidates: DissectedCandidateInput[]; discoveredHandles: string[]; suggestedTerms: string[] } {
  const candidates: DissectedCandidateInput[] = [];
  const handles = new Set<string>();
  const seenCodes = new Set<string>();

  const pop = parseScrapeCreatorsPopularSearchPayload(payload);
  const parsedReels: ParsedScrapeCreatorsReel[] = [
    ...pop.reels,
    ...parseScrapeCreatorsUserReelsPayload(payload, '', { strictVideoOnly: true }),
    ...parseScrapeCreatorsUserReelsPayload(payload),
  ];
  const durationMap = extractDurationMapFromScrapeCreatorsPayload(payload);

  for (const c of pop.creatorCandidates) {
    const clean = stripLeadingAt(c.handle || '');
    if (clean && clean !== 'unknown') handles.add(clean);
  }
  for (const z of pop.zeroViewCreators) {
    const clean = stripLeadingAt(z.handle || '');
    if (clean && clean !== 'unknown') handles.add(clean);
  }

  for (const r of parsedReels) {
    const code = String(r.shortcode || '').trim();
    if (!code || seenCodes.has(code)) continue;
    seenCodes.add(code);
    const handle = stripLeadingAt(r.creatorHandle || '');
    if (handle && handle !== 'unknown') handles.add(handle);

    candidates.push({
      shortcode: code,
      url: r.permalink || `https://www.instagram.com/reel/${code}/`,
      creatorHandle: handle,
      thumbnailUrl: buildProxiedInstagramThumbnailUrl(r.thumbSourceUrl),
      caption: stripMarkdownPlainText(r.caption || '').slice(0, 1400),
      views: typeof r.views === 'number' && r.views > 0 ? Math.round(r.views) : null,
      likes: typeof r.likes === 'number' && r.likes >= 0 ? Math.round(r.likes) : null,
      comments: typeof r.comments === 'number' && r.comments >= 0 ? Math.round(r.comments) : null,
      creatorMedianViews: 0,
      outlierScore: null,
      durationSec: durationMap.get(code) ?? null,
    });
  }

  // Also extract creator handles from popular search user blocks for follow-up `/v1/instagram/user/reels`
  if (payload && typeof payload === 'object') {
    const root = payload as Record<string, unknown>;
    const pools = [
      root.users,
      root.profiles,
      root.reels,
      root.items,
      root.data && typeof root.data === 'object' ? (root.data as Record<string, unknown>).items : null,
      root.data && typeof root.data === 'object' ? (root.data as Record<string, unknown>).users : null,
    ];
    for (const pool of pools) {
      if (!Array.isArray(pool)) continue;
      for (const entry of pool) {
        if (!entry || typeof entry !== 'object') continue;
        const obj = entry as Record<string, unknown>;
        const userObj = (obj.user || obj.owner || obj) as Record<string, unknown>;
        const rawHandle = String(userObj.username || userObj.handle || obj.username || '').trim();
        const cleanHandle = stripLeadingAt(rawHandle);
        if (cleanHandle && cleanHandle !== 'unknown' && /^[a-z0-9._]{2,40}$/i.test(cleanHandle)) {
          handles.add(cleanHandle);
        }
      }
    }
  }

  return {
    candidates,
    discoveredHandles: Array.from(handles).slice(0, 12),
    suggestedTerms: pop.suggestedTerms || [],
  };
}

function globalReelRowToCandidate(row: GlobalReelRow): DissectedCandidateInput | null {
  const code = String(row.shortcode || '').trim();
  if (!code || row.media_unavailable === true) return null;
  const rawRecord = row as unknown as Record<string, unknown>;
  const durationVal =
    typeof rawRecord.duration_sec === 'number' && Number.isFinite(rawRecord.duration_sec)
      ? Math.round(rawRecord.duration_sec)
      : null;
  const thumbRaw = row.thumb_r2_url || row.thumb_proxy_url || null;
  return {
    shortcode: code,
    url: row.permalink || `https://www.instagram.com/reel/${code}/`,
    creatorHandle: stripLeadingAt(row.creator_handle || ''),
    thumbnailUrl: buildProxiedInstagramThumbnailUrl(thumbRaw) || thumbRaw,
    caption: stripMarkdownPlainText(row.caption || row.title || '').slice(0, 1400),
    transcript: row.transcript ? stripMarkdownPlainText(row.transcript).slice(0, 6000) : null,
    views: typeof row.views === 'number' && row.views > 0 ? Math.round(row.views) : null,
    likes: typeof row.likes === 'number' && row.likes >= 0 ? Math.round(row.likes) : null,
    comments: typeof row.comments === 'number' && row.comments >= 0 ? Math.round(row.comments) : null,
    creatorMedianViews: 0,
    outlierScore:
      typeof row.outlier_score === 'number' && Number.isFinite(row.outlier_score)
        ? row.outlier_score
        : null,
    durationSec: durationVal,
  };
}

const DISCOVERY_BROAD_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'into', 'that', 'this', 'your', 'their', 'about', 'tips',
  'tricks', 'reels', 'videos', 'video', 'content', 'viral', 'how', 'make', 'best',
]);

function buildBroadenedDiscoveryKeywords(params: {
  searchQueries: string[];
  nicheTags?: string[];
  nicheLabel?: string;
}): string[] {
  const seen = new Set<string>(params.searchQueries.map((q) => q.toLowerCase().trim()));
  const out: string[] = [];
  const rawSources = [
    params.nicheLabel || '',
    ...(params.nicheTags || []),
    ...params.searchQueries,
  ];
  for (const src of rawSources) {
    const words = String(src || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !DISCOVERY_BROAD_STOPWORDS.has(w));
    for (const w of words) {
      if (!seen.has(w)) {
        seen.add(w);
        out.push(w);
      }
    }
  }
  return out.slice(0, 6);
}

interface DiscoveryResult {
  candidates: DissectedCandidateInput[];
  diagnostics: {
    radarHits: number;
    liveSearchHits: number;
    creatorReelHits: number;
    poolHits: number;
    filteredOut: number;
    filteredReasons: Record<string, number>;
    apiErrors: number;
    lastApiError: string | null;
  };
  lastError: string | null;
}

/**
 * Discovers 35–50 net-new candidate Reels for a niche using VideoRadar's working search stack:
 * 1) `runUniversalReelSearch` (when real `global_reels` Supabase is available)
 * 2) Direct ScrapeCreators multi-lane endpoints (`/search/popular`, `/reels/search`, `/search/hashtag`, `/search/profiles`, `/user/reels`)
 * 3) Broadened single-keyword fallback & Supabase `global_reels` pool fallback
 */
async function discoverNetNewCandidatesForNiche(params: {
  searchQueries: string[];
  nicheTags?: string[];
  nicheLabel?: string;
  targetLanguage?: string;
  excludeShortcodes: Set<string>;
  desiredCount: number;
  supabaseClient?: SupabaseClient | null;
  onProgress?: (stepMessage: string) => Promise<void> | void;
}): Promise<DiscoveryResult> {
  const activeTargetLanguage = normalizeTargetLanguage(params.targetLanguage);
  const byShortcode = new Map<string, DissectedCandidateInput>();
  const discoveredHandles: string[] = [];
  const seenHandles = new Set<string>();
  const diagnostics = {
    radarHits: 0,
    liveSearchHits: 0,
    creatorReelHits: 0,
    poolHits: 0,
    filteredOut: 0,
    filteredReasons: {} as Record<string, number>,
    apiErrors: 0,
    lastApiError: null as string | null,
  };

  const emitProgress = async (msg: string) => {
    if (!params.onProgress) return;
    try {
      await params.onProgress(msg);
    } catch {
      // Non-fatal progress hook failure
    }
  };

  const addHandle = (raw: string | null | undefined) => {
    const clean = stripLeadingAt(String(raw || '').trim());
    const lower = clean.toLowerCase();
    if (
      clean &&
      lower !== 'unknown' &&
      /^[a-z0-9._]{2,40}$/i.test(clean) &&
      !seenHandles.has(lower)
    ) {
      seenHandles.add(lower);
      discoveredHandles.push(clean);
    }
  };

  const normalizedExcluded = new Set<string>(
    Array.from(params.excludeShortcodes).map((s) => String(s || '').trim().toLowerCase()).filter(Boolean)
  );

  const addCandidate = (cand: DissectedCandidateInput, source: 'radar' | 'live' | 'creator' | 'pool') => {
    const trimmedCode = String(cand.shortcode || '').trim();
    const normKey = trimmedCode.toLowerCase();
    if (!trimmedCode || normalizedExcluded.has(normKey)) return;
    if (Number(cand.views || 0) < MIN_VIEWS) return;
    const qualityCheck = evaluateReelLanguageAndQuality(
      {
        caption: cand.caption,
        transcript: cand.transcript,
        creatorHandle: cand.creatorHandle,
        views: cand.views,
        likes: cand.likes,
        comments: cand.comments,
        durationSec: cand.durationSec,
      },
      activeTargetLanguage
    );
    if (!qualityCheck.allowed) {
      diagnostics.filteredOut += 1;
      const reasonKey = qualityCheck.reason || 'quality_rejected';
      diagnostics.filteredReasons[reasonKey] = (diagnostics.filteredReasons[reasonKey] || 0) + 1;
      return;
    }
    if (cand.creatorHandle) addHandle(cand.creatorHandle);
    const existing = byShortcode.get(normKey);
    if (!existing) {
      byShortcode.set(normKey, { ...cand, shortcode: trimmedCode });
      if (source === 'radar') diagnostics.radarHits += 1;
      else if (source === 'live') diagnostics.liveSearchHits += 1;
      else if (source === 'creator') diagnostics.creatorReelHits += 1;
      else diagnostics.poolHits += 1;
    } else {
      // Merge richer metrics (e.g. outlierScore or transcript) when available
      byShortcode.set(normKey, {
        ...existing,
        creatorHandle: existing.creatorHandle || cand.creatorHandle,
        caption: existing.caption.length >= cand.caption.length ? existing.caption : cand.caption,
        transcript: existing.transcript || cand.transcript || null,
        views: existing.views ?? cand.views,
        likes: existing.likes ?? cand.likes,
        comments: existing.comments ?? cand.comments,
        creatorMedianViews: existing.creatorMedianViews || cand.creatorMedianViews,
        outlierScore: cand.outlierScore ?? existing.outlierScore,
        durationSec: existing.durationSec ?? cand.durationSec,
      });
    }
  };

  const primaryQueries = params.searchQueries.filter(Boolean).slice(0, 5);
  const broadenedKeywords = buildBroadenedDiscoveryKeywords(params);

  const fetchScrapeJson = async (endpoint: string): Promise<unknown | null> => {
    try {
      return await withHardTimeout(
        callScrapeCreatorsJson(endpoint, {
          scrapeTimeoutMs: 10_000,
          scrapeMaxAttempts: 1,
        }),
        PER_QUERY_DISCOVERY_TIMEOUT_MS,
        `ScrapeCreators ${endpoint.split('?')[0]}`
      );
    } catch (err) {
      diagnostics.apiErrors += 1;
      diagnostics.lastApiError = err instanceof Error ? err.message : String(err);
      return null;
    }
  };

  const dynamicSuggestions: string[] = [];

  const runLiveEndpointsForQuery = async (query: string, page = 1) => {
    const lowerQ = query.trim().toLowerCase();
    const tagSlug = lowerQ.replace(/^#+/, '').replace(/[^a-z0-9]+/g, '');
    const endpoints =
      page <= 1
        ? [
            `/v1/instagram/search/popular?query=${encodeURIComponent(lowerQ)}&cache_max_age=7d`,
            `/v2/instagram/reels/search?query=${encodeURIComponent(query.trim())}&page=1&cache_max_age=7d`,
            ...(tagSlug.length >= 3
              ? [`/v1/instagram/search/hashtag?hashtag=${encodeURIComponent(tagSlug)}&media_type=reels&page=1&cache_max_age=7d`]
              : []),
          ]
        : [
            `/v2/instagram/reels/search?query=${encodeURIComponent(query.trim())}&page=${page}&cache_max_age=7d`,
            ...(tagSlug.length >= 3
              ? [`/v1/instagram/search/hashtag?hashtag=${encodeURIComponent(tagSlug)}&media_type=reels&page=${page}&cache_max_age=7d`]
              : []),
          ];

    for (const endpoint of endpoints) {
      if (byShortcode.size >= params.desiredCount) break;
      const json = await fetchScrapeJson(endpoint);
      if (!json) continue;
      const { candidates, discoveredHandles: handles, suggestedTerms } =
        extractDiscoveryCandidatesFromSearchPayload(json);
      for (const h of handles) addHandle(h);
      for (const term of suggestedTerms) {
        if (term && dynamicSuggestions.length < 6) dynamicSuggestions.push(term);
      }
      for (const c of candidates) addCandidate(c, 'live');
    }

    if (page <= 1 && discoveredHandles.length < 4 && byShortcode.size < params.desiredCount) {
      const profileJson = await fetchScrapeJson(
        `/v1/instagram/search/profiles?query=${encodeURIComponent(lowerQ)}&cache_max_age=7d`
      );
      if (profileJson) {
        const profiles = parseScrapeCreatorsProfileSearchDetails(profileJson, 6);
        for (const p of profiles) addHandle(p.handle);
      }
    }
  };

  // Stage 1 + Stage 2 per query, each hard-bounded to a 15-second timeout per search query
  for (let i = 0; i < primaryQueries.length; i++) {
    if (byShortcode.size >= params.desiredCount) break;
    const query = primaryQueries[i];
    await emitProgress(`Searching niche reels (${i + 1}/${primaryQueries.length})...`);

    if (params.supabaseClient && i < 3) {
      try {
        const radarRes = await withHardTimeout(
          runUniversalReelSearch(
            {
              query,
              scope: 'auto',
              sort: 'fresh_mix',
              live: true,
              liveFirst: true,
              forceLive: true,
              limit: 24,
              maxApiCalls: 3,
              excludeShortcodes: Array.from(params.excludeShortcodes),
              targetLanguage: activeTargetLanguage,
            },
            {
              supabase: params.supabaseClient,
              scrapeTimeoutMs: 7_000,
              universalSearchDeadlineMs: 11_000,
            }
          ),
          PER_QUERY_DISCOVERY_TIMEOUT_MS,
          `VideoRadar search "${query}"`
        );
        for (const c of radarRes.creators || []) {
          addHandle(c.handle);
        }
        for (const row of radarRes.reels || []) {
          const cand = globalReelRowToCandidate(row);
          if (cand) addCandidate(cand, 'radar');
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!/global_reels/i.test(msg)) {
          diagnostics.apiErrors += 1;
          diagnostics.lastApiError = msg;
        }
      }
    }

    if (byShortcode.size >= params.desiredCount) break;
    try {
      await withHardTimeout(
        runLiveEndpointsForQuery(query, 1),
        PER_QUERY_DISCOVERY_TIMEOUT_MS,
        `Live search "${query}"`
      );
    } catch (err) {
      diagnostics.apiErrors += 1;
      diagnostics.lastApiError = err instanceof Error ? err.message : String(err);
    }
  }

  // Page 2 expansion when >= MIN_VIEWS filter leaves fewer candidates than requested
  if (byShortcode.size < params.desiredCount) {
    for (let i = 0; i < Math.min(3, primaryQueries.length); i++) {
      if (byShortcode.size >= params.desiredCount) break;
      const query = primaryQueries[i];
      await emitProgress(`Fetching extra reel page (${i + 1}/${Math.min(3, primaryQueries.length)})...`);
      try {
        await withHardTimeout(
          runLiveEndpointsForQuery(query, 2),
          PER_QUERY_DISCOVERY_TIMEOUT_MS,
          `Live search page 2 "${query}"`
        );
      } catch (err) {
        diagnostics.apiErrors += 1;
        diagnostics.lastApiError = err instanceof Error ? err.message : String(err);
      }
    }
  }

  // Broadened single keywords & suggested terms fallback when >= MIN_VIEWS yield is still short
  if (byShortcode.size < params.desiredCount) {
    const broadList = Array.from(new Set([...broadenedKeywords, ...dynamicSuggestions])).slice(0, 6);
    for (let i = 0; i < broadList.length; i++) {
      if (byShortcode.size >= params.desiredCount) break;
      const broadQ = broadList[i];
      await emitProgress(`Broadening search (${i + 1}/${broadList.length})...`);
      try {
        await withHardTimeout(
          runLiveEndpointsForQuery(broadQ, 1),
          PER_QUERY_DISCOVERY_TIMEOUT_MS,
          `Broad search "${broadQ}"`
        );
      } catch (err) {
        diagnostics.apiErrors += 1;
        diagnostics.lastApiError = err instanceof Error ? err.message : String(err);
      }
    }
  }

  // Stage 3: Enrich with verified creator Reels (entire creator sweep capped at 15s)
  if (discoveredHandles.length > 0 && byShortcode.size < params.desiredCount + 8) {
    await emitProgress(`Checking top ${Math.min(8, discoveredHandles.length)} niche creators...`);
    try {
      await withHardTimeout(
        (async () => {
          for (const handle of discoveredHandles.slice(0, 8)) {
            if (byShortcode.size >= params.desiredCount + 8) break;
            const json = await fetchScrapeJson(
              `/v1/instagram/user/reels?handle=${encodeURIComponent(handle)}&require_play_counts=true&cache_max_age=7d`
            );
            if (!json) continue;
            const parsed = parseScrapeCreatorsUserReelsPayload(json, handle, { strictVideoOnly: true });
            const durationMap = extractDurationMapFromScrapeCreatorsPayload(json);
            const median = Math.round(computeMedianViews(parsed.map((r) => r.views)));

            for (const r of parsed.slice(0, 15)) {
              const code = String(r.shortcode || '').trim();
              if (!code || params.excludeShortcodes.has(code)) continue;
              const views = typeof r.views === 'number' && r.views > 0 ? Math.round(r.views) : null;
              if (Number(views || 0) < MIN_VIEWS) continue;
              const outlierScore =
                views !== null && median > 0 ? Number((views / median).toFixed(1)) : null;

              addCandidate(
                {
                  shortcode: code,
                  url: r.permalink || `https://www.instagram.com/reel/${code}/`,
                  creatorHandle: stripLeadingAt(r.creatorHandle || handle),
                  thumbnailUrl: buildProxiedInstagramThumbnailUrl(r.thumbSourceUrl),
                  caption: stripMarkdownPlainText(r.caption || '').slice(0, 1400),
                  views,
                  likes: typeof r.likes === 'number' && r.likes >= 0 ? Math.round(r.likes) : null,
                  comments: typeof r.comments === 'number' && r.comments >= 0 ? Math.round(r.comments) : null,
                  creatorMedianViews: median,
                  outlierScore,
                  durationSec: durationMap.get(code) ?? null,
                },
                'creator'
              );
            }
          }
        })(),
        PER_QUERY_DISCOVERY_TIMEOUT_MS,
        'Creator reel enrichment'
      );
    } catch (err) {
      diagnostics.apiErrors += 1;
      diagnostics.lastApiError = err instanceof Error ? err.message : String(err);
    }
  }

  // Stage 4: Direct Supabase `global_reels` fallback if live search is throttled or too narrow
  if (byShortcode.size < params.desiredCount && params.supabaseClient) {
    try {
      const { data: poolRows, error: poolErr } = await params.supabaseClient
        .from('global_reels')
        .select('*')
        .gte('views', MIN_VIEWS)
        .order('outlier_score', { ascending: false, nullsFirst: false })
        .order('views', { ascending: false, nullsFirst: false })
        .limit(400);

      if (!poolErr && Array.isArray(poolRows) && poolRows.length > 0) {
        const keywords = Array.from(
          new Set(
            [
              ...(params.nicheTags || []),
              ...broadenedKeywords,
              ...primaryQueries.map((q) => q.toLowerCase()),
            ]
              .map((k) => k.trim().toLowerCase())
              .filter((k) => k.length >= 2)
          )
        );

        const eligibleRows = (poolRows as GlobalReelRow[]).filter(
          (r) =>
            r?.shortcode &&
            !params.excludeShortcodes.has(r.shortcode) &&
            r.media_unavailable !== true &&
            Number(r.views || 0) >= MIN_VIEWS &&
            (stripMarkdownPlainText(r.caption || '').length >= 25 ||
              stripMarkdownPlainText(r.transcript || '').length >= 25) &&
            evaluateReelLanguageAndQuality(
              {
                caption: r.caption,
                transcript: r.transcript,
                creatorHandle: r.creator_handle,
                hashtags: [...(r.niche_tags || []), ...(r.search_tags || [])],
                views: r.views,
                likes: r.likes,
                comments: r.comments,
              },
              activeTargetLanguage
            ).allowed
        );

        // First pass: rows matching niche keywords/tags
        for (const r of eligibleRows) {
          if (byShortcode.size >= params.desiredCount) break;
          const hay = `${r.creator_handle || ''} ${r.title || ''} ${r.caption || ''} ${(r.niche_tags || []).join(' ')} ${(r.search_tags || []).join(' ')} ${(r.trend_keywords || []).join(' ')}`.toLowerCase();
          if (keywords.some((kw) => hay.includes(kw))) {
            const cand = globalReelRowToCandidate(r);
            if (cand) addCandidate(cand, 'pool');
          }
        }

        // Second pass: top verified global_reels if niche still has fewer than 10 candidates
        if (byShortcode.size < Math.min(params.desiredCount, 12)) {
          for (const r of eligibleRows) {
            if (byShortcode.size >= Math.min(params.desiredCount, 25)) break;
            const cand = globalReelRowToCandidate(r);
            if (cand) addCandidate(cand, 'pool');
          }
        }
      }
    } catch {
      // Non-fatal in mock DB environments without `global_reels`
    }
  }

  // Hard 25K view floor + sort qualifying candidates by `outlier_score desc, views desc`
  const sorted = Array.from(byShortcode.values())
    .filter((cand) => Number(cand.views || 0) >= MIN_VIEWS)
    .sort((a, b) => {
      const aOut = a.outlierScore ?? 0;
      const bOut = b.outlierScore ?? 0;
      if (bOut !== aOut) return bOut - aOut;
      return (b.views ?? 0) - (a.views ?? 0);
    });

  const handleCounts = new Map<string, number>();
  const diverse: DissectedCandidateInput[] = [];
  for (const cand of sorted) {
    if (diverse.length >= params.desiredCount) break;
    const hKey = (cand.creatorHandle || 'unknown').toLowerCase();
    const count = handleCounts.get(hKey) || 0;
    if (hKey !== 'unknown' && count >= 3) continue;
    handleCounts.set(hKey, count + 1);
    diverse.push(cand);
  }

  const lastError =
    diverse.length === 0
      ? diagnostics.lastApiError ||
        `No public short-form Reels with >= ${MIN_VIEWS.toLocaleString()} views discovered across queries (${primaryQueries.join(', ')}).`
      : null;

  return { candidates: diverse, diagnostics, lastError };
}

/**
 * Queues newly discovered candidates into `public.niche_learning_items` using exact DB schema
 * columns (`platform`, no `mechanics_json`, no `updated_at`) and never swallows insert errors.
 */
async function insertDiscoveredCandidatesForJob(params: {
  supabase: SupabaseClient;
  jobId: string;
  userId: string;
  profileId: string;
  nicheLabel: string;
  targetLanguage?: string;
  candidates: DissectedCandidateInput[];
  nowIso: string;
}): Promise<{
  insertedCount: number;
  insertedItems: NicheLearningItemRow[];
  insertError: string | null;
}> {
  if (params.candidates.length === 0) {
    return { insertedCount: 0, insertedItems: [], insertError: null };
  }

  const activeTargetLanguage = normalizeTargetLanguage(params.targetLanguage);

  // Deduplicate in memory by normalized `source_shortcode`, enforce `MIN_VIEWS` + language/quality filter, and preserve outlier/views order
  const dedupedByShortcode = new Map<string, DissectedCandidateInput>();
  for (const cand of params.candidates) {
    if (Number(cand.views || 0) < MIN_VIEWS) continue;
    const qualityCheck = evaluateReelLanguageAndQuality(
      {
        caption: cand.caption,
        transcript: cand.transcript,
        creatorHandle: cand.creatorHandle,
        views: cand.views,
        likes: cand.likes,
        comments: cand.comments,
        durationSec: cand.durationSec,
      },
      activeTargetLanguage
    );
    if (!qualityCheck.allowed) continue;
    const trimmedCode = String(cand.shortcode || '').trim();
    if (!trimmedCode) continue;
    const normCode = trimmedCode.toLowerCase();
    if (!dedupedByShortcode.has(normCode)) {
      dedupedByShortcode.set(normCode, { ...cand, shortcode: trimmedCode });
    }
  }
  const uniqueCandidates = Array.from(dedupedByShortcode.values()).sort((a, b) => {
    const aOut = a.outlierScore ?? 0;
    const bOut = b.outlierScore ?? 0;
    if (bOut !== aOut) return bOut - aOut;
    return (b.views ?? 0) - (a.views ?? 0);
  });
  if (uniqueCandidates.length === 0) {
    return { insertedCount: 0, insertedItems: [], insertError: null };
  }

  const queuedRows = uniqueCandidates.map((cand) => {
    const resolvedPillar =
      typeof cand.pillarNiche === 'string' && cand.pillarNiche.trim()
        ? cand.pillarNiche.trim()
        : params.nicheLabel;
    return {
      job_id: params.jobId,
      user_id: params.userId,
      profile_id: params.profileId,
      pattern_id: null,
      platform: 'instagram',
      source_shortcode: cand.shortcode,
      source_url: cand.url,
      creator_handle: cand.creatorHandle || null,
      niche_tag: resolvedPillar,
      pillar_niche: resolvedPillar,
      thumbnail_url: cand.thumbnailUrl,
      views: cand.views,
      likes: cand.likes,
      comments: cand.comments,
      creator_median_views: cand.creatorMedianViews || 0,
      outlier_score: cand.outlierScore,
      duration_sec: cand.durationSec,
      status: 'queued',
      from_cache: false,
      analysis_source: null,
      skip_reason: null,
      raw_transcript: cand.transcript || null,
      raw_caption: cand.caption || null,
      quality_score: null,
      format_subtype: null,
      analyzed_at: null,
      created_at: params.nowIso,
    };
  });

  const { data: insertedRows, error: queueErr } = await runNicheItemWriteWithSkeletonFallback(
    queuedRows,
    async (resolvedPayload) =>
      params.supabase
        .from('niche_learning_items')
        .upsert(resolvedPayload, {
          onConflict: 'job_id,source_shortcode',
          ignoreDuplicates: true,
        })
        .select('*')
  );

  if (queueErr) {
    console.error('[nicheLearner] niche_learning_items queue insert FAILED:', queueErr.message);
    return {
      insertedCount: 0,
      insertedItems: [],
      insertError: `niche_learning_items insert failed: ${queueErr.message}`,
    };
  }

  const items = Array.isArray(insertedRows) ? (insertedRows as NicheLearningItemRow[]) : [];
  return {
    insertedCount: items.length > 0 ? items.length : queuedRows.length,
    insertedItems: items,
    insertError: null,
  };
}

/**
 * Enqueues a cache-first paced 30-video Niche Auto-Learning job for `(userId, profileId)`.
 * Enforces duplicate guard, mirrors Feature B `provenWinners` into personal `viral_patterns`,
 * populates up to 15 format-diverse 60-day cache hits, and buffers 35–50 net-new candidates.
 */
async function pauseActiveJobsForProfile(params: {
  supabase: SupabaseClient;
  userId: string;
  profileId: string;
  reasonStep: string;
}): Promise<void> {
  const { data: activeRows } = await params.supabase
    .from('niche_learning_jobs')
    .select('id')
    .eq('user_id', params.userId)
    .eq('profile_id', params.profileId)
    .in('status', ['queued', 'running']);

  const ids = Array.isArray(activeRows)
    ? activeRows.map((r) => String((r as Record<string, unknown>).id || '')).filter(Boolean)
    : [];
  if (ids.length === 0) return;

  await params.supabase
    .from('niche_learning_jobs')
    .update({
      status: 'paused',
      current_step: params.reasonStep,
      updated_at: new Date().toISOString(),
    })
    .in('id', ids);
}

function isUniqueActiveJobConstraintError(err: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!err) return false;
  if (err.code === '23505') return true;
  const msg = String(err.message || '');
  return /idx_niche_jobs_one_active_per_profile|23505|duplicate key|unique constraint/i.test(msg);
}

export interface RunDiscoveryAndFirstTickResult {
  cachedHits: number;
  queuedCandidates: number;
  personalWinnersSynced: number;
  job: NicheLearningJobRow | null;
  lastError: string | null;
}

/**
 * Asynchronous background worker phase launched immediately after a job row is created:
 * syncs personal winners, checks 60-day cache, runs rate-limited multi-query discovery (15s cap/query),
 * queues `niche_learning_items`, and executes the first worker tick.
 */
export async function runDiscoveryAndFirstTick(
  jobId: string,
  params: {
    userId: string;
    profileId: string;
    normalizedLabel: string;
    nicheTags: string[];
    searchQueries: string[];
    secondaryNiches?: string[];
    nicheAllocationMode?: NicheAllocationMode;
    nicheQuotas?: NichePillarQuota[];
    targetVideos: number;
    forceRefresh: boolean;
    creatorDna: NicheLearnerCreatorDnaSnapshot;
    supabaseClient?: SupabaseClient | null;
    discoverPillarFn?: PillarDiscoveryFn;
  }
): Promise<RunDiscoveryAndFirstTickResult> {
  const supabase = getServiceSupabase(params.supabaseClient);
  if (!supabase || !jobId) {
    return {
      cachedHits: 0,
      queuedCandidates: 0,
      personalWinnersSynced: 0,
      job: null,
      lastError: 'Supabase client unavailable for discovery.',
    };
  }

  discoveryInFlightJobIds.add(jobId);
  let cachedHits = 0;
  let queuedCandidates = 0;
  let personalWinnersSynced = 0;

  const activeProfileLanguage = normalizeTargetLanguage(params.creatorDna.contentOutputLanguage);
  const secondaryNiches = sanitizeSecondaryNiches(
    params.secondaryNiches ?? params.creatorDna.secondaryNiches,
    params.normalizedLabel
  );
  const allocationMode = normalizeNicheAllocationMode(
    params.nicheAllocationMode ?? params.creatorDna.nicheAllocationMode
  );
  const pillarQuotas: NichePillarQuota[] =
    Array.isArray(params.nicheQuotas) && params.nicheQuotas.length > 0
      ? params.nicheQuotas
      : computeNicheQuotas(
          params.normalizedLabel,
          secondaryNiches,
          allocationMode,
          params.targetVideos
        );

  const updateJobStep = async (patch: Record<string, unknown>) => {
    try {
      await supabase
        .from('niche_learning_jobs')
        .update({
          ...patch,
          updated_at: new Date().toISOString(),
        })
        .eq('id', jobId);
    } catch (e) {
      console.warn('[nicheLearner] Failed updating job progress:', e);
    }
  };

  try {
    // 1. Sync Feature B proven winners in background
    try {
      personalWinnersSynced = await syncPersonalWinnersToViralPatterns({
        userId: params.userId,
        profileId: params.profileId,
        nicheLabel: params.normalizedLabel,
        nicheTags: params.nicheTags,
        provenWinners: params.creatorDna.provenWinners,
        tabooWords: params.creatorDna.tabooWords,
        supabaseClient: supabase,
      });
    } catch (syncErr) {
      console.warn('[nicheLearner] Personal winners background sync warning:', syncErr);
    }

    const { data: latestBefore } = await supabase
      .from('niche_learning_jobs')
      .select('status')
      .eq('id', jobId)
      .single();
    if (latestBefore?.status === 'paused') {
      return {
        cachedHits: 0,
        queuedCandidates: 0,
        personalWinnersSynced,
        job: null,
        lastError: null,
      };
    }

    // Check existing items count BEFORE running discovery — never re-discover if items already exist for this job
    const { count: preDiscoveryCount, data: preDiscoveryRows } = await supabase
      .from('niche_learning_items')
      .select('*', { count: 'exact', head: true })
      .eq('job_id', jobId);
    const existingItemsCount =
      typeof preDiscoveryCount === 'number'
        ? preDiscoveryCount
        : Array.isArray(preDiscoveryRows)
          ? preDiscoveryRows.length
          : 0;

    if (existingItemsCount > 0) {
      discoveryInFlightJobIds.delete(jobId);
      triggerImmediateNicheLearnerTick(params.supabaseClient, jobId);
      return {
        cachedHits: 0,
        queuedCandidates: 0,
        personalWinnersSynced,
        job: null,
        lastError: null,
      };
    }

    const nowIso = new Date().toISOString();
    const usedShortcodes = new Set<string>();
    const usedShortcodeKeys = new Set<string>();
    const markShortcodeUsed = (code: string) => {
      const trimmed = String(code || '').trim();
      if (!trimmed) return;
      usedShortcodes.add(trimmed);
      usedShortcodeKeys.add(trimmed.toLowerCase());
    };
    const isShortcodeUsed = (code: string): boolean => {
      const norm = String(code || '').trim().toLowerCase();
      return !norm || usedShortcodeKeys.has(norm);
    };

    let lastDbOrDiscoveryError: string | null = null;
    const cachedPerPillar = new Map<string, number>();

    // 2. Per-Pillar Global 60-day Cache Check (deduplicated across all pillars, views >= MIN_VIEWS)
    if (!params.forceRefresh) {
      await updateJobStep({
        status: 'running',
        current_step:
          pillarQuotas.length > 1
            ? `Checking 60-day cache across ${pillarQuotas.length} niches...`
            : 'Checking 60-day cache...',
      });

      const cutoffIso = new Date(
        Date.now() - DEFAULT_NICHE_LEARNER_FRESHNESS_DAYS * 24 * 60 * 60 * 1000
      ).toISOString();
      const maxCacheTotal = Math.min(DEFAULT_NICHE_LEARNER_MAX_CACHE_HITS, params.targetVideos);
      const cachedItemsPayload: Record<string, unknown>[] = [];

      for (const pillar of pillarQuotas) {
        const remainingCacheBudget = maxCacheTotal - cachedItemsPayload.length;
        if (remainingCacheBudget <= 0) break;

        const pillarMeta = buildNicheSearchQueriesAndTags(pillar.niche);
        const pillarCacheCap =
          pillarQuotas.length === 1
            ? remainingCacheBudget
            : Math.min(
                remainingCacheBudget,
                pillar.quota,
                Math.max(
                  1,
                  Math.ceil((pillar.quota / Math.max(1, params.targetVideos)) * maxCacheTotal)
                )
              );

        const { data: cachedPatterns, error: cacheQueryErr } = await supabase
          .from('viral_patterns')
          .select('*')
          .eq('scope', 'global')
          .eq('is_active', true)
          .gte('quality_score', 7)
          .gte('views', MIN_VIEWS)
          .gte('analyzed_at', cutoffIso)
          .overlaps('niche_tags', pillarMeta.nicheTags)
          .order('quality_score', { ascending: false })
          .order('outlier_score', { ascending: false })
          .limit(60);

        if (cacheQueryErr) {
          console.warn(
            `[nicheLearner] Global cache query warning (${pillar.niche}):`,
            cacheQueryErr.message
          );
          continue;
        }

        const qualifyingCached = ((cachedPatterns || []) as ViralPatternRow[]).filter(
          (p) =>
            Number(p.views || 0) >= MIN_VIEWS &&
            Boolean(p.source_shortcode) &&
            !isShortcodeUsed(p.source_shortcode || '') &&
            evaluateReelLanguageAndQuality(
              {
                caption: p.raw_caption,
                transcript: p.raw_transcript,
                creatorHandle: p.creator_handle,
                views: p.views,
                likes: p.likes,
                comments: p.comments,
                durationSec: p.duration_sec,
              },
              activeProfileLanguage
            ).allowed
        );
        const diverseCached = selectDiverseCachedPatterns(
          qualifyingCached,
          pillarCacheCap,
          DEFAULT_NICHE_LEARNER_MAX_PER_SUBTYPE
        );

        let pillarCachedCount = 0;
        for (const p of diverseCached) {
          const rawP = p as unknown as Record<string, unknown>;
          const trimmedCode = String(p.source_shortcode || '').trim();
          if (isShortcodeUsed(trimmedCode)) continue;
          markShortcodeUsed(trimmedCode);
          pillarCachedCount += 1;
          cachedItemsPayload.push({
            job_id: jobId,
            user_id: params.userId,
            profile_id: params.profileId,
            pattern_id: p.id,
            platform: String(rawP.platform || rawP.source_platform || 'instagram'),
            source_shortcode: trimmedCode,
            source_url: p.source_url,
            creator_handle: p.creator_handle,
            niche_tag: pillar.niche,
            pillar_niche: pillar.niche,
            thumbnail_url: buildProxiedInstagramThumbnailUrl(p.thumbnail_url) || p.thumbnail_url,
            views: p.views,
            likes: p.likes,
            comments: p.comments,
            creator_median_views: p.creator_median_views || 0,
            outlier_score: p.outlier_score,
            duration_sec: p.duration_sec,
            status: 'completed',
            from_cache: true,
            analysis_source: p.analysis_source || 'cached_global_pattern',
            skip_reason: null,
            raw_transcript: p.raw_transcript,
            raw_caption: p.raw_caption,
            ...flattenMechanicsForItemDb(p),
            analyzed_at: p.analyzed_at || nowIso,
            created_at: nowIso,
          });
        }
        cachedPerPillar.set(pillar.niche, pillarCachedCount);
      }

      if (cachedItemsPayload.length > 0) {
        const { error: cacheItemsErr } = await runNicheItemWriteWithSkeletonFallback(
          cachedItemsPayload,
          async (resolvedPayload) =>
            supabase
              .from('niche_learning_items')
              .upsert(resolvedPayload, {
                onConflict: 'job_id,source_shortcode',
                ignoreDuplicates: true,
              })
        );
        if (!cacheItemsErr) {
          cachedHits = cachedItemsPayload.length;
        } else {
          console.error(
            '[nicheLearner] Failed to insert cached niche_learning_items:',
            cacheItemsErr.message
          );
          lastDbOrDiscoveryError = `Cached items insert failed: ${cacheItemsErr.message}`;
        }
      }
    }

    // 3. Per-Pillar Net-New Candidate Discovery + Automatic Spillover Guard
    const remainingTotalNeeded = Math.max(0, params.targetVideos - cachedHits);
    const queuedList: DissectedCandidateInput[] = [];
    const reserveByPillar = new Map<string, DissectedCandidateInput[]>();
    const exhaustedPillars = new Set<string>();
    const pillarDiscoveryErrors: string[] = [];

    const runDiscoveryForPillar = async (
      pillar: NichePillarQuota,
      desiredCount: number,
      isSpillover = false
    ): Promise<{ candidates: DissectedCandidateInput[]; lastError: string | null }> => {
      const pillarMeta =
        pillar.isPrimary && pillarQuotas.length === 1
          ? {
              normalizedLabel: params.normalizedLabel,
              nicheTags: params.nicheTags,
              searchQueries: params.searchQueries,
            }
          : buildNicheSearchQueriesAndTags(pillar.niche);

      if (params.discoverPillarFn) {
        return params.discoverPillarFn({
          pillar,
          searchQueries: pillarMeta.searchQueries,
          nicheTags: pillarMeta.nicheTags,
          excludeShortcodes: usedShortcodes,
          desiredCount,
          isSpillover,
        });
      }

      const disc = await discoverNetNewCandidatesForNiche({
        searchQueries: pillarMeta.searchQueries,
        nicheTags: pillarMeta.nicheTags,
        nicheLabel: pillar.niche,
        targetLanguage: activeProfileLanguage,
        excludeShortcodes: usedShortcodes,
        desiredCount,
        supabaseClient: supabase,
        onProgress: async (stepMessage) => {
          await updateJobStep({
            status: 'running',
            completed_videos: cachedHits,
            cached_hits: cachedHits,
            current_step:
              pillarQuotas.length > 1
                ? `[${pillar.niche}] ${stepMessage}`
                : stepMessage,
          });
        },
      });
      return { candidates: disc.candidates, lastError: disc.lastError };
    };

    if (remainingTotalNeeded > 0) {
      await updateJobStep({
        status: 'running',
        completed_videos: cachedHits,
        cached_hits: cachedHits,
        current_step:
          pillarQuotas.length > 1
            ? `Searching ${pillarQuotas.length} niches (${cachedHits} cached hits found)...`
            : cachedHits > 0
              ? `Searching niche reels (${cachedHits} cached hits found)...`
              : 'Searching niche reels (1/3)...',
      });

      let totalShortfall = 0;

      for (const pillar of pillarQuotas) {
        const alreadyCached = cachedPerPillar.get(pillar.niche) || 0;
        const neededForPillar = Math.max(0, pillar.quota - alreadyCached);
        if (neededForPillar <= 0) continue;

        const desiredFetch =
          pillarQuotas.length === 1
            ? Math.max(35, Math.min(50, neededForPillar + 20))
            : Math.max(neededForPillar + 8, Math.min(32, neededForPillar * 2));

        const discovery = await runDiscoveryForPillar(pillar, desiredFetch, false);
        if (discovery.lastError) {
          pillarDiscoveryErrors.push(`${pillar.niche}: ${discovery.lastError}`);
        }

        // Strict >= MIN_VIEWS + target-language/quality filter + cross-pillar deduplication + outlier/views sort
        const freshCandidates: DissectedCandidateInput[] = [];
        const localSeen = new Set<string>();
        for (const cand of discovery.candidates) {
          if (Number(cand.views || 0) < MIN_VIEWS) continue;
          if (
            !evaluateReelLanguageAndQuality(
              {
                caption: cand.caption,
                transcript: cand.transcript,
                creatorHandle: cand.creatorHandle,
                views: cand.views,
                likes: cand.likes,
                comments: cand.comments,
                durationSec: cand.durationSec,
              },
              activeProfileLanguage
            ).allowed
          ) {
            continue;
          }
          const trimmed = String(cand.shortcode || '').trim();
          const key = trimmed.toLowerCase();
          if (!trimmed || isShortcodeUsed(trimmed) || localSeen.has(key)) continue;
          localSeen.add(key);
          freshCandidates.push({
            ...cand,
            shortcode: trimmed,
            pillarNiche: pillar.niche,
          });
        }
        freshCandidates.sort((a, b) => {
          const aOut = a.outlierScore ?? 0;
          const bOut = b.outlierScore ?? 0;
          if (bOut !== aOut) return bOut - aOut;
          return (b.views ?? 0) - (a.views ?? 0);
        });

        const queueCapForPillar =
          pillarQuotas.length === 1
            ? Math.max(neededForPillar + 20, 35)
            : neededForPillar + Math.min(4, Math.ceil(neededForPillar * 0.35));
        const selected = freshCandidates.slice(0, queueCapForPillar);
        const reserve = freshCandidates.slice(queueCapForPillar);

        for (const c of selected) {
          markShortcodeUsed(c.shortcode);
          queuedList.push(c);
        }
        if (reserve.length > 0) {
          reserveByPillar.set(pillar.niche, reserve);
        }

        if (selected.length < neededForPillar) {
          exhaustedPillars.add(pillar.niche);
          totalShortfall += neededForPillar - selected.length;
        }
      }

      // Automatic Spillover Guard: reallocate dry secondary/pillar slots to Primary first, then any active non-exhausted pillar
      if (totalShortfall > 0 && pillarQuotas.length > 1) {
        const spilloverOrder = [
          ...pillarQuotas.filter((p) => p.isPrimary),
          ...pillarQuotas.filter((p) => !p.isPrimary),
        ];

        for (const recipient of spilloverOrder) {
          if (totalShortfall <= 0) break;
          if (exhaustedPillars.has(recipient.niche)) continue;

          // 1) Drain existing reserve candidates first (zero extra network calls)
          const reserve = reserveByPillar.get(recipient.niche) || [];
          let addedFromReserve = 0;
          const remainingReserve: DissectedCandidateInput[] = [];
          for (const cand of reserve) {
            if (isShortcodeUsed(cand.shortcode)) continue;
            if (addedFromReserve < totalShortfall) {
              markShortcodeUsed(cand.shortcode);
              queuedList.push({ ...cand, pillarNiche: recipient.niche });
              addedFromReserve += 1;
            } else {
              remainingReserve.push(cand);
            }
          }
          reserveByPillar.set(recipient.niche, remainingReserve);
          totalShortfall = Math.max(0, totalShortfall - addedFromReserve);

          if (totalShortfall <= 0) break;

          // 2) Run one spillover discovery pass for this active pillar to backfill remaining slots
          await updateJobStep({
            status: 'running',
            completed_videos: cachedHits,
            cached_hits: cachedHits,
            current_step: `Spillover: backfilling ${totalShortfall} slots into ${recipient.niche}...`,
          });

          const spilloverFetch = await runDiscoveryForPillar(
            recipient,
            Math.max(totalShortfall + 6, 12),
            true
          );
          let addedFromFetch = 0;
          const spilloverLimit = totalShortfall + 3;
          for (const cand of spilloverFetch.candidates) {
            if (addedFromFetch >= spilloverLimit) break;
            if (Number(cand.views || 0) < MIN_VIEWS) continue;
            if (
              !evaluateReelLanguageAndQuality(
                {
                  caption: cand.caption,
                  transcript: cand.transcript,
                  creatorHandle: cand.creatorHandle,
                  views: cand.views,
                  likes: cand.likes,
                  comments: cand.comments,
                  durationSec: cand.durationSec,
                },
                activeProfileLanguage
              ).allowed
            ) {
              continue;
            }
            const trimmed = String(cand.shortcode || '').trim();
            if (!trimmed || isShortcodeUsed(trimmed)) continue;
            markShortcodeUsed(trimmed);
            queuedList.push({
              ...cand,
              shortcode: trimmed,
              pillarNiche: recipient.niche,
            });
            addedFromFetch += 1;
          }

          if (addedFromFetch === 0) {
            exhaustedPillars.add(recipient.niche);
          } else {
            totalShortfall = Math.max(0, totalShortfall - addedFromFetch);
          }
        }
      }

      if (queuedList.length > 0) {
        const insertResult = await insertDiscoveredCandidatesForJob({
          supabase,
          jobId,
          userId: params.userId,
          profileId: params.profileId,
          nicheLabel: params.normalizedLabel,
          targetLanguage: activeProfileLanguage,
          candidates: queuedList,
          nowIso: new Date().toISOString(),
        });
        queuedCandidates = insertResult.insertedCount;
        if (insertResult.insertError) {
          lastDbOrDiscoveryError = insertResult.insertError;
        }
      } else if (pillarDiscoveryErrors.length > 0) {
        lastDbOrDiscoveryError = pillarDiscoveryErrors.join(' | ').slice(0, 500);
      }
    }

    // Re-check pause state before transitioning to analysis / failure
    const { data: latestAfter } = await supabase
      .from('niche_learning_jobs')
      .select('status')
      .eq('id', jobId)
      .single();
    if (latestAfter?.status === 'paused') {
      return {
        cachedHits,
        queuedCandidates,
        personalWinnersSynced,
        job: null,
        lastError: null,
      };
    }

    const nextAnalyzingNumber = Math.min(params.targetVideos, cachedHits + 1);
    const nextStep =
      cachedHits >= params.targetVideos
        ? 'Synthesizing personalized 30-video playbook...'
        : queuedCandidates > 0
          ? `Queued ${queuedCandidates} candidates — analyzing ${nextAnalyzingNumber}/${params.targetVideos}...`
          : cachedHits >= 5
            ? `Synthesizing playbook from ${cachedHits} verified cached patterns...`
            : lastDbOrDiscoveryError && /insert failed/i.test(lastDbOrDiscoveryError)
              ? 'Failed to queue discovered candidates'
              : 'No public candidates discovered for this niche yet';

    const nextStatus: NicheLearningJobRow['status'] =
      cachedHits >= params.targetVideos || queuedCandidates > 0 || cachedHits >= 5
        ? 'running'
        : 'failed';

    const failErrorText =
      nextStatus === 'failed'
        ? lastDbOrDiscoveryError ||
          'Could not discover enough public short-form candidates for this niche right now.'
        : null;

    const endNow = new Date().toISOString();
    const { data: updatedJob } = await supabase
      .from('niche_learning_jobs')
      .update({
        status: nextStatus,
        completed_videos: cachedHits,
        cached_hits: cachedHits,
        current_step: nextStep,
        last_error: failErrorText,
        ...(nextStatus === 'failed' ? { finished_at: endNow } : {}),
        updated_at: endNow,
      })
      .eq('id', jobId)
      .select('*')
      .single();

    const finalJob = normalizeJobForClient(updatedJob as Record<string, unknown> | null);

    // Release discovery lock before synthesis / immediate first tick
    discoveryInFlightJobIds.delete(jobId);

    if (finalJob && nextStatus === 'running') {
      if (cachedHits >= params.targetVideos || (queuedCandidates === 0 && cachedHits >= 5)) {
        await synthesizeUserNichePlaybook(finalJob.id, { supabaseClient: supabase });
      } else if (queuedCandidates > 0) {
        triggerImmediateNicheLearnerTick(params.supabaseClient);
      }
    }

    return {
      cachedHits,
      queuedCandidates,
      personalWinnersSynced,
      job: finalJob,
      lastError: failErrorText,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err || 'Discovery failed unexpectedly.');
    console.error('[nicheLearner] runDiscoveryAndFirstTick failed:', err);
    const failIso = new Date().toISOString();
    await supabase
      .from('niche_learning_jobs')
      .update({
        status: 'failed',
        current_step: 'Discovery failed',
        last_error: errMsg,
        finished_at: failIso,
        updated_at: failIso,
      })
      .eq('id', jobId);
    return {
      cachedHits,
      queuedCandidates,
      personalWinnersSynced,
      job: null,
      lastError: errMsg,
    };
  } finally {
    discoveryInFlightJobIds.delete(jobId);
  }
}

/**
 * Enqueues a Niche Auto-Learning job for `(userId, profileId)`.
 * Synchronously inserts the `niche_learning_jobs` row (`status = 'running'`,
 * `current_step = 'Discovering candidate videos...'`) so HTTP triggers return in < 1s,
 * and launches background discovery + cache lookup + first worker tick via `runDiscoveryAndFirstTick`.
 */
export async function enqueueNicheLearningJob(
  userId: string,
  profileId: string,
  creatorDna: NicheLearnerCreatorDnaSnapshot,
  options: EnqueueNicheLearningOptions = {}
): Promise<EnqueueNicheLearningResult> {
  const supabase = getServiceSupabase(options.supabaseClient);
  const cleanUserId = String(userId || '').trim();
  const cleanProfileId = String(profileId || 'profile-primary').trim() || 'profile-primary';
  const rawNiche = String(creatorDna?.niche || '').trim();

  if (!cleanUserId || !rawNiche) {
    return {
      ok: false,
      created: false,
      reason: !cleanUserId ? 'missing_user_id' : 'missing_niche',
      job: null,
      cachedHits: 0,
      queuedCandidates: 0,
      personalWinnersSynced: 0,
    };
  }

  const primaryMeta = buildNicheSearchQueriesAndTags(rawNiche);
  const normalizedLabel = primaryMeta.normalizedLabel;
  const secondaryNiches = sanitizeSecondaryNiches(creatorDna?.secondaryNiches, normalizedLabel);
  const nicheAllocationMode = normalizeNicheAllocationMode(creatorDna?.nicheAllocationMode);
  const targetVideos = Math.max(
    5,
    Math.min(50, Math.round(options.targetVideos || DEFAULT_NICHE_LEARNER_TARGET_VIDEOS))
  );
  const nicheQuotas = computeNicheQuotas(
    normalizedLabel,
    secondaryNiches,
    nicheAllocationMode,
    targetVideos
  );

  // Merge tags and search queries across Primary + Secondary niches (Primary first)
  const mergedTagsSet = new Set<string>(primaryMeta.nicheTags);
  const mergedQueriesSet = new Set<string>(primaryMeta.searchQueries);
  for (const sec of secondaryNiches) {
    const secMeta = buildNicheSearchQueriesAndTags(sec);
    for (const t of secMeta.nicheTags) mergedTagsSet.add(t);
    for (const q of secMeta.searchQueries) mergedQueriesSet.add(q);
  }
  const nicheTags = Array.from(mergedTagsSet).slice(0, 24);
  const searchQueries = Array.from(mergedQueriesSet).slice(0, 16);

  if (!supabase) {
    return {
      ok: false,
      created: false,
      reason: 'supabase_not_configured',
      job: null,
      cachedHits: 0,
      queuedCandidates: 0,
      personalWinnersSynced: 0,
    };
  }

  const isManualAdminTrigger = options.triggeredBy === 'admin_manual';
  const shouldForceNewJob = Boolean(options.forceRefresh) || isManualAdminTrigger;

  // Duplicate guard / active-job conflict handling for `idx_niche_jobs_one_active_per_profile`
  const { data: activeJobs } = await supabase
    .from('niche_learning_jobs')
    .select('*')
    .eq('user_id', cleanUserId)
    .eq('profile_id', cleanProfileId)
    .in('status', ['queued', 'running']);

  const existingActive = Array.isArray(activeJobs) ? (activeJobs as NicheLearningJobRow[]) : [];
  const buildConfigSignature = (
    primary: string,
    secondaries: unknown,
    mode: unknown
  ): string => {
    const cleanPrimary = normalizeNicheCompareKey(primary);
    const cleanSec = sanitizeSecondaryNiches(secondaries, primary)
      .map((s) => normalizeNicheCompareKey(s))
      .sort()
      .join('|');
    const cleanMode = normalizeNicheAllocationMode(mode);
    return `${cleanPrimary}::${cleanSec}::${cleanMode}`;
  };
  const targetConfigSignature = buildConfigSignature(
    normalizedLabel,
    secondaryNiches,
    nicheAllocationMode
  );

  if (!shouldForceNewJob) {
    const exactMatch = existingActive.find((j) => {
      const norm = normalizeJobForClient(j);
      const jobSig = buildConfigSignature(
        norm?.niche_label || j.niche_label,
        norm?.secondary_niches,
        norm?.niche_allocation_mode
      );
      return jobSig === targetConfigSignature;
    });
    if (exactMatch) {
      return {
        ok: true,
        created: false,
        deduplicated: true,
        job: normalizeJobForClient(exactMatch),
        cachedHits: exactMatch.cached_hits || 0,
        queuedCandidates: 0,
        personalWinnersSynced: 0,
      };
    }
  }

  // Pause any pre-existing queued/running jobs for this (userId, profileId) BEFORE inserting
  if (existingActive.length > 0) {
    await pauseActiveJobsForProfile({
      supabase,
      userId: cleanUserId,
      profileId: cleanProfileId,
      reasonStep: options.forceRefresh
        ? 'Paused (force-refresh job triggered)'
        : isManualAdminTrigger
          ? `Paused (new admin job triggered for ${normalizedLabel})`
          : `Paused (niche setup updated to ${normalizedLabel})`,
    });
  }

  const nowIso = new Date().toISOString();
  const safeDnaSnapshot: Record<string, unknown> = {
    niche: normalizedLabel,
    secondaryNiches,
    nicheAllocationMode,
    nicheQuotas,
    targetAudience: String(creatorDna.targetAudience || '').slice(0, 300),
    coreOffer: String(creatorDna.coreOffer || '').slice(0, 300),
    brandVoices: Array.isArray(creatorDna.brandVoices) ? creatorDna.brandVoices.slice(0, 6) : [],
    toneOfVoice: String(creatorDna.toneOfVoice || '').slice(0, 200),
    cameraGear: String(creatorDna.cameraGear || '').slice(0, 240),
    editingSoftware: String(creatorDna.editingSoftware || '').slice(0, 60),
    speakingPaceWpm:
      typeof creatorDna.speakingPaceWpm === 'number' ? creatorDna.speakingPaceWpm : 150,
    tabooWords: Array.isArray(creatorDna.tabooWords) ? creatorDna.tabooWords.slice(0, 30) : [],
    contentOutputLanguage: String(creatorDna.contentOutputLanguage || 'English').slice(0, 48),
  };

  const insertPayload: Record<string, unknown> = {
    user_id: cleanUserId,
    profile_id: cleanProfileId,
    user_email: options.userEmail || null,
    niche_label: normalizedLabel,
    secondary_niches: secondaryNiches,
    niche_allocation_mode: nicheAllocationMode,
    niche_quotas: nicheQuotas,
    niche_tags: nicheTags,
    search_queries: searchQueries,
    status: 'running',
    target_videos: targetVideos,
    completed_videos: 0,
    cached_hits: 0,
    skipped_videos: 0,
    current_step:
      secondaryNiches.length > 0
        ? `Discovering candidate videos across ${1 + secondaryNiches.length} niches...`
        : 'Discovering candidate videos...',
    last_error: null,
    creator_dna_snapshot: safeDnaSnapshot,
    force_refresh: Boolean(options.forceRefresh),
    triggered_by: options.triggeredBy || 'auto',
    started_at: nowIso,
    created_at: nowIso,
    updated_at: nowIso,
  };

  // Synchronous job insert ONLY — returns in < 1s; handles PGRST204 optional columns and
  // `idx_niche_jobs_one_active_per_profile` race retry.
  const insertJobOnce = () =>
    runOptionalColumnWriteWithFallback(
      insertPayload,
      OPTIONAL_NICHE_JOB_COLUMNS,
      async (resolvedPayload) =>
        supabase
          .from('niche_learning_jobs')
          .insert(resolvedPayload)
          .select('*')
          .single()
    );

  let { data: createdJobRow, error: jobInsertErr } = await insertJobOnce();

  if (jobInsertErr && isUniqueActiveJobConstraintError(jobInsertErr)) {
    await pauseActiveJobsForProfile({
      supabase,
      userId: cleanUserId,
      profileId: cleanProfileId,
      reasonStep: `Paused (replaced by new job for ${normalizedLabel})`,
    });
    const retryRes = await insertJobOnce();
    createdJobRow = retryRes.data;
    jobInsertErr = retryRes.error;
  }

  if (jobInsertErr || !createdJobRow) {
    console.warn('[nicheLearner] Failed to insert niche_learning_jobs row:', jobInsertErr?.message);
    return {
      ok: false,
      created: false,
      reason: jobInsertErr?.message || 'job_insert_failed',
      job: null,
      cachedHits: 0,
      queuedCandidates: 0,
      personalWinnersSynced: 0,
    };
  }

  const job = normalizeJobForClient(createdJobRow as Record<string, unknown>)!;

  const discoveryPromise = runDiscoveryAndFirstTick(job.id, {
    userId: cleanUserId,
    profileId: cleanProfileId,
    normalizedLabel,
    nicheTags,
    searchQueries,
    secondaryNiches,
    nicheAllocationMode,
    nicheQuotas,
    targetVideos,
    forceRefresh: Boolean(options.forceRefresh),
    creatorDna: {
      ...creatorDna,
      secondaryNiches,
      nicheAllocationMode,
    },
    supabaseClient: supabase,
    discoverPillarFn: options.discoverPillarFn,
  });

  if (options.waitForDiscovery) {
    const bgRes = await discoveryPromise;
    return {
      ok: true,
      created: true,
      reason: bgRes.lastError || undefined,
      job: bgRes.job || job,
      cachedHits: bgRes.cachedHits,
      queuedCandidates: bgRes.queuedCandidates,
      personalWinnersSynced: bgRes.personalWinnersSynced,
    };
  }

  void discoveryPromise.catch((err) => {
    console.error('[nicheLearner] Unhandled background discovery rejection:', err);
  });

  return {
    ok: true,
    created: true,
    job,
    cachedHits: 0,
    queuedCandidates: 0,
    personalWinnersSynced: 0,
  };
}

const DISSECTION_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: Type.OBJECT,
  properties: {
    format_category: { type: Type.STRING },
    format_subtype: { type: Type.STRING },
    editing_style: { type: Type.STRING },
    content_archetype: { type: Type.STRING },
    trend_or_style_tags: { type: Type.ARRAY, items: { type: Type.STRING } },
    goal: { type: Type.STRING },
    hook_type: { type: Type.STRING },
    skeleton_title: { type: Type.STRING },
    hook_breakdown: {
      type: Type.OBJECT,
      properties: {
        spoken_line_pattern: { type: Type.STRING },
        on_screen_text_pattern: { type: Type.STRING },
        visual_interrupt: { type: Type.STRING },
      },
      required: ['spoken_line_pattern', 'on_screen_text_pattern', 'visual_interrupt'],
    },
    beats_json: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          beat: { type: Type.INTEGER },
          time: { type: Type.STRING },
          role: { type: Type.STRING },
          mechanic: { type: Type.STRING },
          visual_cue: { type: Type.STRING },
        },
        required: ['beat', 'time', 'role', 'mechanic', 'visual_cue'],
      },
    },
    retention_loops: { type: Type.ARRAY, items: { type: Type.STRING } },
    payoff_timestamp: { type: Type.STRING },
    spoken_delivery: {
      type: Type.OBJECT,
      properties: {
        has_speech: { type: Type.BOOLEAN },
        wpm: { type: Type.INTEGER },
        avg_sentence_words: { type: Type.INTEGER },
        tone: { type: Type.STRING },
        cadence_notes: { type: Type.STRING },
      },
      required: ['has_speech', 'tone', 'cadence_notes'],
    },
    audio_and_sfx: {
      type: Type.OBJECT,
      properties: {
        music_vibe: { type: Type.STRING },
        sfx_cues: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ['music_vibe', 'sfx_cues'],
    },
    visual_packaging: {
      type: Type.OBJECT,
      properties: {
        framing: { type: Type.STRING },
        camera_movement: { type: Type.STRING },
        broll_ratio: { type: Type.STRING },
        color_and_lighting: { type: Type.STRING },
        text_and_font_style: { type: Type.STRING },
      },
      required: [
        'framing',
        'camera_movement',
        'broll_ratio',
        'color_and_lighting',
        'text_and_font_style',
      ],
    },
    cta_mechanic: {
      type: Type.OBJECT,
      properties: {
        type: { type: Type.STRING },
        timing: { type: Type.STRING },
        loop_to_start: { type: Type.BOOLEAN },
        cta_pattern: { type: Type.STRING },
      },
      required: ['type', 'timing', 'loop_to_start', 'cta_pattern'],
    },
    why_it_worked: { type: Type.STRING },
    how_to_adapt_to_any_niche: { type: Type.STRING },
    quality_score: { type: Type.INTEGER },
    observed_duration_sec: { type: Type.INTEGER },
    observed_transcript: { type: Type.STRING },
  },
  required: [
    'format_category',
    'format_subtype',
    'editing_style',
    'content_archetype',
    'trend_or_style_tags',
    'goal',
    'hook_type',
    'skeleton_title',
    'hook_breakdown',
    'beats_json',
    'retention_loops',
    'payoff_timestamp',
    'spoken_delivery',
    'audio_and_sfx',
    'visual_packaging',
    'cta_mechanic',
    'why_it_worked',
    'how_to_adapt_to_any_niche',
    'quality_score',
  ],
};

export function extractTranscriptTextFromScrapeCreatorsPayload(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const root = payload as Record<string, unknown>;
  const dataObj =
    root.data && typeof root.data === 'object' ? (root.data as Record<string, unknown>) : null;

  const extractArray = (arr: unknown): string => {
    if (!Array.isArray(arr)) return '';
    return arr
      .map((entry) => {
        if (typeof entry === 'string') return entry.trim();
        if (entry && typeof entry === 'object') {
          const obj = entry as Record<string, unknown>;
          return String(obj.text || obj.transcript || obj.caption || obj.snippet || '').trim();
        }
        return '';
      })
      .filter(Boolean)
      .join(' ')
      .trim();
  };

  const candidates: string[] = [
    typeof root.transcript === 'string' ? root.transcript : '',
    typeof root.text === 'string' ? root.text : '',
    typeof root.caption_text === 'string' ? root.caption_text : '',
    extractArray(root.transcripts),
    extractArray(root.captions),
    extractArray(root.segments),
    dataObj && typeof dataObj.transcript === 'string' ? dataObj.transcript : '',
    dataObj && typeof dataObj.text === 'string' ? dataObj.text : '',
    dataObj ? extractArray(dataObj.transcripts) : '',
    dataObj ? extractArray(dataObj.captions) : '',
  ];

  const firstNonEmpty = candidates.find((c) => c && c.trim().length > 0) || '';
  return stripMarkdownPlainText(firstNonEmpty).slice(0, 6000);
}

export async function fetchReelTranscriptForLearning(
  sourceUrl: string,
  options?: {
    shortcode?: string | null;
    supabaseClient?: SupabaseClient | null;
  }
): Promise<string> {
  const cleanSourceUrl = String(sourceUrl || '').trim();
  const shortcode =
    extractExactInstagramShortcode(options?.shortcode) ||
    extractExactInstagramShortcode(cleanSourceUrl);

  // 1. Check cached transcript in global_reels before spending a ScrapeCreators credit
  const supabase = options?.supabaseClient;
  if (supabase && shortcode) {
    try {
      const { data: cachedReel } = await supabase
        .from('global_reels')
        .select('transcript')
        .eq('shortcode', shortcode)
        .maybeSingle();
      const cachedText =
        typeof (cachedReel as { transcript?: unknown } | null)?.transcript === 'string'
          ? stripMarkdownPlainText(String((cachedReel as { transcript?: string }).transcript)).slice(0, 6000)
          : '';
      if (cachedText && hasGenuineSpokenTranscript({ transcript: cachedText, caption: '' })) {
        return cachedText;
      }
    } catch {
      // ignore cache lookup failure and proceed to ScrapeCreators
    }
  }

  const targetUrls = Array.from(
    new Set(
      [
        shortcode ? buildCanonicalReelPermalink(shortcode) : '',
        cleanSourceUrl,
      ].filter(Boolean)
    )
  );
  if (targetUrls.length === 0) return '';

  for (const targetUrl of targetUrls) {
    try {
      const json = await callScrapeCreatorsJson(
        `/v2/instagram/media/transcript?url=${encodeURIComponent(targetUrl)}`,
        {
          scrapeTimeoutMs: 14_000,
          scrapeMaxAttempts: 2,
          retryDelayMs: 600,
        }
      );
      const extracted = extractTranscriptTextFromScrapeCreatorsPayload(json);
      if (extracted) {
        return extracted;
      }
    } catch {
      // try next URL variant or fall back gracefully to caption_only
    }
  }

  return '';
}

function isPlainJsonObject(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function unwrapSingleObjectArray(val: unknown): Record<string, unknown> | null {
  if (isPlainJsonObject(val)) return val;
  if (Array.isArray(val) && val.length === 1 && isPlainJsonObject(val[0])) {
    return val[0];
  }
  return null;
}

/**
 * Resilient JSON object extractor for LLM dissection outputs:
 * - Strips leading/trailing whitespace and markdown code fences (```json ... ```)
 * - Attempts direct JSON.parse
 * - Falls back to locating the outermost `{ ... }` substring, stripping trailing commas before `}` or `]`, and retrying
 * - Unwraps a single-element `[ { ... } ]` array if returned
 */
export function parseDissectionJson(raw: string): Record<string, unknown> | null {
  if (typeof raw !== 'string') return null;
  let cleaned = raw.trim();
  if (!cleaned) return null;

  const fencedMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fencedMatch && fencedMatch[1]) {
    cleaned = fencedMatch[1].trim();
  } else {
    cleaned = cleaned
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
  }

  if (!cleaned) return null;

  const tryParse = (candidate: string): Record<string, unknown> | null => {
    try {
      return unwrapSingleObjectArray(JSON.parse(candidate));
    } catch {
      return null;
    }
  };

  const direct = tryParse(cleaned);
  if (direct) return direct;

  const commaCleaned = cleaned.replace(/,\s*([}\]])/g, '$1');
  if (commaCleaned !== cleaned) {
    const parsedCommaCleaned = tryParse(commaCleaned);
    if (parsedCommaCleaned) return parsedCommaCleaned;
  }

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const sliced = cleaned.slice(firstBrace, lastBrace + 1).trim();
    const fromSlice = tryParse(sliced);
    if (fromSlice) return fromSlice;

    const repairedSlice = sliced.replace(/,\s*([}\]])/g, '$1');
    const fromRepairedSlice = tryParse(repairedSlice);
    if (fromRepairedSlice) return fromRepairedSlice;
  }

  return null;
}

function extractRawResponseText(response: unknown): string {
  if (!response || typeof response !== 'object') return '';
  const respObj = response as Record<string, unknown>;
  if (typeof respObj.text === 'string') return respObj.text;
  if (typeof respObj.text === 'function') {
    try {
      return String((respObj.text as () => unknown)() || '');
    } catch {
      return '';
    }
  }
  const candidates = Array.isArray(respObj.candidates)
    ? (respObj.candidates as Array<Record<string, unknown>>)
    : [];
  const firstContent =
    candidates[0]?.content && typeof candidates[0].content === 'object'
      ? (candidates[0].content as Record<string, unknown>)
      : null;
  const parts = Array.isArray(firstContent?.parts)
    ? (firstContent.parts as Array<Record<string, unknown>>)
    : [];
  if (parts.length > 0) {
    return parts.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('');
  }
  const choices = Array.isArray(respObj.choices)
    ? (respObj.choices as Array<Record<string, unknown>>)
    : [];
  const messageContent =
    choices[0]?.message && typeof choices[0].message === 'object'
      ? (choices[0].message as Record<string, unknown>).content
      : undefined;
  return typeof messageContent === 'string' ? messageContent : '';
}

function extractFinishReason(response: unknown): string {
  if (!response || typeof response !== 'object') return '';
  const respObj = response as Record<string, unknown>;
  const candidates = Array.isArray(respObj.candidates)
    ? (respObj.candidates as Array<Record<string, unknown>>)
    : [];
  const choices = Array.isArray(respObj.choices)
    ? (respObj.choices as Array<Record<string, unknown>>)
    : [];
  return String(
    candidates[0]?.finishReason ??
      candidates[0]?.finish_reason ??
      choices[0]?.finish_reason ??
      ''
  ).toUpperCase();
}

function formatDiagnosticPreview(rawText: string, maxLen = 140): string {
  return rawText.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export type NicheDissectionAnalysisSource =
  | 'video_multimodal'
  | 'transcript_plus_thumbnail'
  | 'transcript_and_caption'
  | 'caption_only';

export const MULTIMODAL_VIDEO_DOWNLOAD_TIMEOUT_MS = 20_000;
export const MULTIMODAL_THUMBNAIL_DOWNLOAD_TIMEOUT_MS = 10_000;
export const MAX_MULTIMODAL_INLINE_VIDEO_BYTES = 14 * 1024 * 1024; // 14 MB inline base64 threshold
export const MAX_MULTIMODAL_VIDEO_BYTES = 25 * 1024 * 1024; // 25 MB hard cap (Files API upper bound)
export const MAX_MULTIMODAL_THUMBNAIL_BYTES = 4 * 1024 * 1024; // 4 MB thumbnail cap
export const FILES_API_POLL_TIMEOUT_MS = 25_000;
export const FILES_API_POLL_INTERVAL_MS = 1_500;

export interface ResolvedReelDissectionMedia {
  analysisSource: NicheDissectionAnalysisSource;
  videoBuffer: Buffer | null;
  videoMimeType: string;
  thumbnailBuffer: Buffer | null;
  thumbnailMimeType: string;
  resolvedVideoUrl: string | null;
  resolvedThumbnailUrl: string | null;
  resolvedDurationSec: number | null;
  mediaFallbackReason: string | null;
}

export interface GeminiFilesApiLike {
  files: {
    upload: (args: {
      file: string;
      config?: { mimeType?: string; displayName?: string };
    }) => Promise<{ name?: string; uri?: string; mimeType?: string; state?: string }>;
    get: (args: { name: string }) => Promise<{ name?: string; uri?: string; mimeType?: string; state?: string }>;
    delete: (args: { name: string }) => Promise<unknown>;
  };
}

export interface DownloadBoundedBufferResult {
  ok: boolean;
  buffer: Buffer | null;
  mimeType: string;
  statusCode: number | null;
  reason: string | null;
}

/**
 * Unwraps `/api/media/image-proxy?url=...` or `/api/board/image-proxy?url=...` into its
 * underlying `https://` URL so server-side Node fetch can download thumbnails directly.
 */
export function unwrapProxiedImageUrl(rawUrl: string | null | undefined): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  if (
    trimmed.startsWith('/api/media/image-proxy?') ||
    trimmed.startsWith('/api/board/image-proxy?')
  ) {
    try {
      const parsed = new URL(trimmed, 'https://youtumax.local');
      const inner = parsed.searchParams.get('url');
      return inner ? unescapeInstagramMediaUrl(inner) : '';
    } catch {
      return '';
    }
  }
  return unescapeInstagramMediaUrl(trimmed);
}

/**
 * Validates that a remote media URL uses HTTPS (or HTTP only when explicitly enabled in tests)
 * and rejects loopback / private-network / link-local hosts for SSRF defense-in-depth.
 */
export function isSafeRemoteMediaUrl(
  rawUrl: string | null | undefined,
  allowHttpForTests = false
): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    const protocolOk =
      parsed.protocol === 'https:' || (allowHttpForTests && parsed.protocol === 'http:');
    if (!protocolOk) return false;
    const host = parsed.hostname.toLowerCase();
    if (!host) return false;
    if (
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '[::1]' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Verifies the leading bytes of a downloaded video payload to guarantee it is actual MP4/MOV/WebM
 * media and strictly reject HTML Instagram login pages or JSON error responses masquerading as
 * `application/octet-stream`.
 */
export function hasValidVideoBinarySignature(buffer: Buffer): { valid: boolean; reason?: string } {
  if (!buffer || buffer.byteLength < 12) {
    return { valid: false, reason: 'mp4_empty_body' };
  }

  const headAscii = buffer.subarray(0, Math.min(64, buffer.byteLength)).toString('utf8').trimStart().toLowerCase();
  if (
    headAscii.startsWith('<!doctype') ||
    headAscii.startsWith('<html') ||
    headAscii.startsWith('<head') ||
    headAscii.startsWith('<body') ||
    headAscii.startsWith('<?xml')
  ) {
    return { valid: false, reason: 'mp4_html_redirect' };
  }
  if (headAscii.startsWith('{') || headAscii.startsWith('[')) {
    return { valid: false, reason: 'mp4_json_error' };
  }

  // ISO-BMFF MP4 / MOV top-level box signatures at offset 4..8 (`ftyp`, `moov`, `mdat`, `free`, `wide`, `skip`, `pnot`)
  const boxType = buffer.subarray(4, 8).toString('ascii');
  if (
    boxType === 'ftyp' ||
    boxType === 'moov' ||
    boxType === 'mdat' ||
    boxType === 'free' ||
    boxType === 'wide' ||
    boxType === 'skip' ||
    boxType === 'pnot'
  ) {
    return { valid: true };
  }

  // WebM / Matroska EBML header (0x1A 0x45 0xDF 0xA3)
  if (
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3
  ) {
    return { valid: true };
  }

  // Ogg container (`OggS`)
  if (buffer.subarray(0, 4).toString('ascii') === 'OggS') {
    return { valid: true };
  }

  return { valid: false, reason: 'mp4_invalid_signature' };
}

function hasValidImageBinarySignature(buffer: Buffer): boolean {
  if (!buffer || buffer.byteLength < 12) return false;
  const headAscii = buffer.subarray(0, Math.min(48, buffer.byteLength)).toString('utf8').trimStart().toLowerCase();
  if (
    headAscii.startsWith('<!doctype') ||
    headAscii.startsWith('<html') ||
    headAscii.startsWith('<?xml') ||
    headAscii.startsWith('{')
  ) {
    return false;
  }
  // JPEG (FF D8 FF)
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return true;
  // PNG (89 50 4E 47)
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return true;
  // WebP (`RIFF....WEBP`)
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return true;
  }
  // GIF (`GIF8`)
  if (buffer.subarray(0, 4).toString('ascii') === 'GIF8') return true;
  return false;
}

async function readResponseBufferBounded(
  resp: globalThis.Response,
  maxBytes: number,
  signal: AbortSignal
): Promise<{ ok: true; buffer: Buffer } | { ok: false; reason: 'over_cap' | 'aborted' }> {
  if (resp.body && typeof resp.body.getReader === 'function') {
    const reader = resp.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    try {
      while (true) {
        if (signal.aborted) {
          await reader.cancel().catch(() => {});
          return { ok: false, reason: 'aborted' };
        }
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          totalBytes += value.byteLength;
          if (totalBytes > maxBytes) {
            await reader.cancel().catch(() => {});
            return { ok: false, reason: 'over_cap' };
          }
          chunks.push(value);
        }
      }
    } finally {
      reader.releaseLock();
    }
    return { ok: true, buffer: Buffer.concat(chunks, totalBytes) };
  }

  const ab = await resp.arrayBuffer();
  if (ab.byteLength > maxBytes) {
    return { ok: false, reason: 'over_cap' };
  }
  return { ok: true, buffer: Buffer.from(ab) };
}

/**
 * Downloads a playable MP4 video buffer with strict safety bounds:
 * - 20s HTTP timeout via AbortController
 * - 25 MB hard cap (enforced on Content-Length AND streamed chunks)
 * - Validates Content-Type AND binary magic bytes (rejects HTML Instagram login redirects)
 */
export async function downloadBoundedVideoBuffer(
  rawUrl: string,
  options?: {
    timeoutMs?: number;
    maxBytes?: number;
    fetchImpl?: typeof fetch;
    allowHttpForTests?: boolean;
  }
): Promise<DownloadBoundedBufferResult> {
  const cleanUrl = unescapeInstagramMediaUrl(rawUrl);
  if (!isSafeRemoteMediaUrl(cleanUrl, Boolean(options?.allowHttpForTests))) {
    return { ok: false, buffer: null, mimeType: 'video/mp4', statusCode: null, reason: 'mp4_invalid_url' };
  }

  const timeoutMs = options?.timeoutMs ?? MULTIMODAL_VIDEO_DOWNLOAD_TIMEOUT_MS;
  const maxBytes = options?.maxBytes ?? MAX_MULTIMODAL_VIDEO_BYTES;
  const fetchFn = options?.fetchImpl || fetch;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (typeof timer.unref === 'function') timer.unref();

  try {
    const resp = await fetchFn(cleanUrl, {
      method: 'GET',
      headers: buildCleanUpstreamVideoHeaders(),
      redirect: 'follow',
      signal: controller.signal,
    });

    if (!resp.ok && resp.status !== 206) {
      const reason =
        resp.status === 403 || resp.status === 410
          ? `mp4_expired_${resp.status}`
          : `mp4_http_${resp.status}`;
      return { ok: false, buffer: null, mimeType: 'video/mp4', statusCode: resp.status, reason };
    }

    const rawCt = (resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (rawCt.includes('text/html') || rawCt.includes('application/xhtml')) {
      return { ok: false, buffer: null, mimeType: 'video/mp4', statusCode: resp.status, reason: 'mp4_html_redirect' };
    }
    if (!isValidUpstreamVideoResponse(resp)) {
      return {
        ok: false,
        buffer: null,
        mimeType: 'video/mp4',
        statusCode: resp.status,
        reason: rawCt ? `mp4_bad_content_type_${rawCt.replace(/[^a-z0-9/_-]/g, '').slice(0, 32)}` : 'mp4_bad_content_type',
      };
    }

    const contentLengthHeader = resp.headers.get('content-length');
    if (contentLengthHeader) {
      const declaredBytes = Number(contentLengthHeader);
      if (Number.isFinite(declaredBytes) && declaredBytes > maxBytes) {
        await resp.body?.cancel?.().catch(() => {});
        return {
          ok: false,
          buffer: null,
          mimeType: 'video/mp4',
          statusCode: resp.status,
          reason: 'mp4_over_25mb',
        };
      }
    }

    const readRes = await readResponseBufferBounded(resp, maxBytes, controller.signal);
    if (!readRes.ok) {
      return {
        ok: false,
        buffer: null,
        mimeType: 'video/mp4',
        statusCode: resp.status,
        reason: readRes.reason === 'over_cap' ? 'mp4_over_25mb' : 'mp4_timeout',
      };
    }

    const sig = hasValidVideoBinarySignature(readRes.buffer);
    if (!sig.valid) {
      return {
        ok: false,
        buffer: null,
        mimeType: 'video/mp4',
        statusCode: resp.status,
        reason: sig.reason || 'mp4_invalid_signature',
      };
    }

    const resolvedMime =
      rawCt.startsWith('video/') && rawCt !== 'video/*' ? rawCt : 'video/mp4';

    return {
      ok: true,
      buffer: readRes.buffer,
      mimeType: resolvedMime,
      statusCode: resp.status,
      reason: null,
    };
  } catch (err) {
    const isAbort =
      controller.signal.aborted ||
      (err instanceof Error && (err.name === 'AbortError' || /timeout|abort/i.test(err.message)));
    return {
      ok: false,
      buffer: null,
      mimeType: 'video/mp4',
      statusCode: null,
      reason: isAbort ? 'mp4_timeout' : 'mp4_network_error',
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Downloads a Reel thumbnail image (<= 4 MB, 10s timeout) for Tier 2 fallback analysis.
 */
export async function downloadBoundedThumbnailBuffer(
  rawUrl: string,
  options?: {
    timeoutMs?: number;
    maxBytes?: number;
    fetchImpl?: typeof fetch;
    allowHttpForTests?: boolean;
  }
): Promise<DownloadBoundedBufferResult> {
  const cleanUrl = unwrapProxiedImageUrl(rawUrl);
  if (!isSafeRemoteMediaUrl(cleanUrl, Boolean(options?.allowHttpForTests))) {
    return { ok: false, buffer: null, mimeType: 'image/jpeg', statusCode: null, reason: 'thumb_invalid_url' };
  }

  const timeoutMs = options?.timeoutMs ?? MULTIMODAL_THUMBNAIL_DOWNLOAD_TIMEOUT_MS;
  const maxBytes = options?.maxBytes ?? MAX_MULTIMODAL_THUMBNAIL_BYTES;
  const fetchFn = options?.fetchImpl || fetch;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (typeof timer.unref === 'function') timer.unref();

  try {
    const resp = await fetchFn(cleanUrl, {
      method: 'GET',
      headers: buildCleanUpstreamVideoHeaders(),
      redirect: 'follow',
      signal: controller.signal,
    });

    if (!resp.ok) {
      return {
        ok: false,
        buffer: null,
        mimeType: 'image/jpeg',
        statusCode: resp.status,
        reason: `thumb_http_${resp.status}`,
      };
    }

    const rawCt = (resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!rawCt.startsWith('image/') && rawCt !== 'application/octet-stream') {
      return {
        ok: false,
        buffer: null,
        mimeType: 'image/jpeg',
        statusCode: resp.status,
        reason: rawCt.includes('html') ? 'thumb_html_redirect' : 'thumb_bad_content_type',
      };
    }

    const contentLengthHeader = resp.headers.get('content-length');
    if (contentLengthHeader) {
      const declaredBytes = Number(contentLengthHeader);
      if (Number.isFinite(declaredBytes) && declaredBytes > maxBytes) {
        await resp.body?.cancel?.().catch(() => {});
        return {
          ok: false,
          buffer: null,
          mimeType: 'image/jpeg',
          statusCode: resp.status,
          reason: 'thumb_over_4mb',
        };
      }
    }

    const readRes = await readResponseBufferBounded(resp, maxBytes, controller.signal);
    if (!readRes.ok) {
      return {
        ok: false,
        buffer: null,
        mimeType: 'image/jpeg',
        statusCode: resp.status,
        reason: readRes.reason === 'over_cap' ? 'thumb_over_4mb' : 'thumb_timeout',
      };
    }

    if (!hasValidImageBinarySignature(readRes.buffer)) {
      return {
        ok: false,
        buffer: null,
        mimeType: 'image/jpeg',
        statusCode: resp.status,
        reason: 'thumb_invalid_signature',
      };
    }

    const mimeType =
      rawCt === 'image/webp' || rawCt === 'image/png' || rawCt === 'image/jpeg'
        ? rawCt
        : readRes.buffer.subarray(8, 12).toString('ascii') === 'WEBP'
          ? 'image/webp'
          : readRes.buffer[0] === 0x89 && readRes.buffer[1] === 0x50
            ? 'image/png'
            : 'image/jpeg';

    return {
      ok: true,
      buffer: readRes.buffer,
      mimeType,
      statusCode: resp.status,
      reason: null,
    };
  } catch (err) {
    const isAbort =
      controller.signal.aborted ||
      (err instanceof Error && (err.name === 'AbortError' || /timeout|abort/i.test(err.message)));
    return {
      ok: false,
      buffer: null,
      mimeType: 'image/jpeg',
      statusCode: null,
      reason: isAbort ? 'thumb_timeout' : 'thumb_network_error',
    };
  } finally {
    clearTimeout(timer);
  }
}

function extractDurationFromUnknownRecord(record: unknown): number | null {
  if (!record || typeof record !== 'object') return null;
  const r = record as Record<string, unknown>;
  for (const candidate of [r.duration_sec, r.video_duration, r.duration, r.durationSec]) {
    const parsed = toNullablePositiveInt(candidate);
    if (parsed !== null && parsed <= 1800) return parsed;
  }
  return null;
}

/**
 * Deterministic 3-tier media acquisition waterfall for Reel dissection:
 * - Tier 1 (`video_multimodal`): Resolve playable MP4 (R2 / global_reels / ephemeral cache /
 *   ScrapeCreators via `resolveReelStreamSource`) and download bounded bytes (<= 25 MB, 20s timeout,
 *   rejecting HTML login redirects).
 * - Tier 2 (`transcript_plus_thumbnail`): Fallback to Reel thumbnail image (<= 4 MB) + transcript/caption.
 * - Tier 3 (`transcript_and_caption` / `caption_only`): Last resort when media is unreachable, with
 *   a concise `mediaFallbackReason` diagnostic logged for Admin Dev Mode.
 */
export async function resolveReelMediaForDissection(params: {
  shortcode?: string | null;
  sourceUrl?: string | null;
  thumbnailUrl?: string | null;
  videoUrlHint?: string | null;
  durationSec?: number | null;
  hasTranscript: boolean;
  supabaseClient?: SupabaseClient | null;
  fetchImpl?: typeof fetch;
  resolveStreamSourceFn?: typeof resolveReelStreamSource;
  allowHttpForTests?: boolean;
}): Promise<ResolvedReelDissectionMedia> {
  const canonicalShortcode =
    extractCanonicalInstagramShortcode(params.shortcode) ||
    extractCanonicalInstagramShortcode(params.sourceUrl) ||
    extractExactInstagramShortcode(params.shortcode) ||
    extractExactInstagramShortcode(params.sourceUrl) ||
    '';

  let resolvedDurationSec = toNullablePositiveInt(params.durationSec);
  const videoCandidates: string[] = [];
  const thumbCandidates: string[] = [];

  const pushVideoCandidate = (raw: string | null | undefined) => {
    const clean = unescapeInstagramMediaUrl(raw);
    if (clean && /^https?:\/\//i.test(clean) && !videoCandidates.includes(clean)) {
      videoCandidates.push(clean);
    }
  };
  const pushThumbCandidate = (raw: string | null | undefined) => {
    const clean = unwrapProxiedImageUrl(raw);
    if (clean && /^https?:\/\//i.test(clean) && !thumbCandidates.includes(clean)) {
      thumbCandidates.push(clean);
    }
  };

  pushVideoCandidate(params.videoUrlHint);
  pushThumbCandidate(params.thumbnailUrl);

  // 1. Check ephemeral media cache and `global_reels` for existing R2 MP4, thumbnail, and duration
  if (canonicalShortcode) {
    const ephemeral = getEphemeralMediaUrls(canonicalShortcode);
    if (ephemeral.videoUrl && !isInstagramCdnUrlExpired(ephemeral.videoUrl)) {
      pushVideoCandidate(ephemeral.videoUrl);
    }
    pushThumbCandidate(ephemeral.thumbUrl);

    if (params.supabaseClient) {
      try {
        const { data: globalRow } = await params.supabaseClient
          .from('global_reels')
          .select('*')
          .eq('shortcode', canonicalShortcode)
          .maybeSingle();
        if (globalRow && typeof globalRow === 'object') {
          const gr = globalRow as Record<string, unknown>;
          if (typeof gr.video_r2_url === 'string' && isValidDirectR2VideoUrl(gr.video_r2_url)) {
            // Prioritize permanent R2 MP4 ahead of ephemeral IG CDN URLs
            videoCandidates.unshift(gr.video_r2_url.trim());
          }
          pushThumbCandidate(typeof gr.thumb_r2_url === 'string' ? gr.thumb_r2_url : null);
          pushThumbCandidate(typeof gr.r2_thumbnail_url === 'string' ? gr.r2_thumbnail_url : null);
          pushThumbCandidate(typeof gr.thumbnail_url === 'string' ? gr.thumbnail_url : null);
          if (resolvedDurationSec === null) {
            resolvedDurationSec = extractDurationFromUnknownRecord(gr);
          }
        }
      } catch {
        // Optional enrichment failure never blocks Tier 1 resolution
      }
    }
  }

  let lastVideoFailureReason: string | null = null;
  let triedFreshStreamResolve = false;

  const tryDownloadCandidates = async (urls: readonly string[]): Promise<{
    buffer: Buffer;
    mimeType: string;
    url: string;
  } | null> => {
    for (const candidateUrl of urls) {
      const dl = await downloadBoundedVideoBuffer(candidateUrl, {
        timeoutMs: MULTIMODAL_VIDEO_DOWNLOAD_TIMEOUT_MS,
        maxBytes: MAX_MULTIMODAL_VIDEO_BYTES,
        fetchImpl: params.fetchImpl,
        allowHttpForTests: params.allowHttpForTests,
      });
      if (dl.ok && dl.buffer) {
        return { buffer: dl.buffer, mimeType: dl.mimeType, url: candidateUrl };
      }
      if (dl.reason) {
        lastVideoFailureReason = dl.reason;
      }
      // If the video itself exceeded 25 MB, don't waste another upstream lookup
      if (dl.reason === 'mp4_over_25mb') {
        return null;
      }
    }
    return null;
  };

  // Attempt existing candidate MP4 URLs first (e.g. R2 or fresh hint)
  const initialHit = await tryDownloadCandidates(videoCandidates);
  if (initialHit) {
    return {
      analysisSource: 'video_multimodal',
      videoBuffer: initialHit.buffer,
      videoMimeType: initialHit.mimeType,
      thumbnailBuffer: null,
      thumbnailMimeType: 'image/jpeg',
      resolvedVideoUrl: initialHit.url,
      resolvedThumbnailUrl: thumbCandidates[0] || null,
      resolvedDurationSec,
      mediaFallbackReason: null,
    };
  }

  // 2. Resolve fresh playable MP4 via `resolveReelStreamSource` (R2 HEAD -> ScrapeCreators `/v1/instagram/post` -> Fallback B)
  if (canonicalShortcode && lastVideoFailureReason !== 'mp4_over_25mb') {
    const streamResolver = params.resolveStreamSourceFn || resolveReelStreamSource;
    const runStreamResolve = async (forceFresh: boolean): Promise<string | null> => {
      try {
        const resolved = await streamResolver(
          canonicalShortcode,
          {
            requireExistingInDb: false,
            triggerBackgroundR2Cache: true,
            forceFresh,
            urlHint: params.sourceUrl || buildCanonicalReelPermalink(canonicalShortcode),
            timeoutMs: 10_000,
          },
          params.supabaseClient
            ? {
                supabase: params.supabaseClient,
                ...(params.fetchImpl ? { fetchImpl: params.fetchImpl } : {}),
              }
            : params.fetchImpl
              ? { fetchImpl: params.fetchImpl }
              : undefined
        );
        if (resolved?.reel) {
          if (resolvedDurationSec === null) {
            resolvedDurationSec = extractDurationFromUnknownRecord(resolved.reel);
          }
          const reelRec = resolved.reel as unknown as Record<string, unknown>;
          pushThumbCandidate(typeof reelRec.thumb_r2_url === 'string' ? reelRec.thumb_r2_url : null);
          pushThumbCandidate(typeof reelRec.thumbnail_url === 'string' ? reelRec.thumbnail_url : null);
        }
        const resolvedUrl =
          resolved.mode === 'redirect'
            ? resolved.redirectUrl
            : resolved.upstreamVideoUrl;
        return unescapeInstagramMediaUrl(resolvedUrl) || null;
      } catch (err) {
        const errCode =
          err && typeof err === 'object' && 'reason' in err
            ? String((err as { reason?: unknown }).reason || '')
            : '';
        if (errCode === 'NOT_A_VIDEO_POST') {
          lastVideoFailureReason = 'photo_only_post';
        } else if (errCode === 'SC_KEYS_EXHAUSTED') {
          lastVideoFailureReason = 'sc_keys_exhausted';
        } else if (errCode === 'UPSTREAM_TIMEOUT') {
          lastVideoFailureReason = 'mp4_resolve_timeout';
        } else if (errCode === 'SC_NO_VIDEO_URL') {
          lastVideoFailureReason = lastVideoFailureReason || 'no_video_url';
        } else if (errCode) {
          lastVideoFailureReason = errCode.toLowerCase();
        } else {
          lastVideoFailureReason = lastVideoFailureReason || 'no_video_url';
        }
        return null;
      }
    };

    const resolvedUrl1 = await runStreamResolve(false);
    if (resolvedUrl1 && !videoCandidates.includes(resolvedUrl1)) {
      const dl1 = await tryDownloadCandidates([resolvedUrl1]);
      if (dl1) {
        return {
          analysisSource: 'video_multimodal',
          videoBuffer: dl1.buffer,
          videoMimeType: dl1.mimeType,
          thumbnailBuffer: null,
          thumbnailMimeType: 'image/jpeg',
          resolvedVideoUrl: dl1.url,
          resolvedThumbnailUrl: thumbCandidates[0] || null,
          resolvedDurationSec,
          mediaFallbackReason: null,
        };
      }
      // If the cached IG CDN URL returned 403/410 or HTML redirect, retry once with `forceFresh: true`
      if (
        !triedFreshStreamResolve &&
        lastVideoFailureReason &&
        (/^mp4_expired_/.test(lastVideoFailureReason) ||
          lastVideoFailureReason === 'mp4_html_redirect')
      ) {
        triedFreshStreamResolve = true;
        const freshUrl = await runStreamResolve(true);
        if (freshUrl && freshUrl !== resolvedUrl1) {
          const dlFresh = await tryDownloadCandidates([freshUrl]);
          if (dlFresh) {
            return {
              analysisSource: 'video_multimodal',
              videoBuffer: dlFresh.buffer,
              videoMimeType: dlFresh.mimeType,
              thumbnailBuffer: null,
              thumbnailMimeType: 'image/jpeg',
              resolvedVideoUrl: dlFresh.url,
              resolvedThumbnailUrl: thumbCandidates[0] || null,
              resolvedDurationSec,
              mediaFallbackReason: null,
            };
          }
        }
      }
    } else if (!resolvedUrl1 && !params.resolveStreamSourceFn && lastVideoFailureReason !== 'photo_only_post') {
      // Direct ScrapeCreators post lookup fallback (also captures duration/thumbnail when DB lacks the row)
      try {
        const targetIgUrl = buildCanonicalReelPermalink(canonicalShortcode);
        const postPayload = await callScrapeCreatorsJson(
          buildScrapeCreatorsPostPath(targetIgUrl, { forceFresh: true }),
          { scrapeTimeoutMs: 10_000, scrapeMaxAttempts: 1 }
        );
        const parsedPost = parseScrapeCreatorsPostPayload(postPayload, canonicalShortcode);
        if (resolvedDurationSec === null) {
          const durMap = extractDurationMapFromScrapeCreatorsPayload(postPayload);
          const mappedDur = durMap.get(canonicalShortcode) ?? durMap.get(canonicalShortcode.toLowerCase());
          if (mappedDur) resolvedDurationSec = toNullablePositiveInt(mappedDur);
        }
        pushThumbCandidate(parsedPost?.thumbSourceUrl);
        const directMp4 = unescapeInstagramMediaUrl(
          parsedPost?.videoSourceUrl || extractBestMp4VideoUrl(postPayload)
        );
        if (directMp4) {
          const dlDirect = await tryDownloadCandidates([directMp4]);
          if (dlDirect) {
            return {
              analysisSource: 'video_multimodal',
              videoBuffer: dlDirect.buffer,
              videoMimeType: dlDirect.mimeType,
              thumbnailBuffer: null,
              thumbnailMimeType: 'image/jpeg',
              resolvedVideoUrl: dlDirect.url,
              resolvedThumbnailUrl: thumbCandidates[0] || null,
              resolvedDurationSec,
              mediaFallbackReason: null,
            };
          }
        } else if (isExplicitPhotoOnlyPostPayload(postPayload, directMp4)) {
          lastVideoFailureReason = 'photo_only_post';
        }
      } catch {
        // Proceed cleanly to Tier 2 thumbnail fallback
      }
    }
  }

  const mediaFallbackReason = lastVideoFailureReason || 'no_video_url';

  // Tier 2 — TRANSCRIPT + THUMBNAIL (`transcript_plus_thumbnail`)
  for (const thumbUrl of thumbCandidates) {
    const thumbDl = await downloadBoundedThumbnailBuffer(thumbUrl, {
      timeoutMs: MULTIMODAL_THUMBNAIL_DOWNLOAD_TIMEOUT_MS,
      maxBytes: MAX_MULTIMODAL_THUMBNAIL_BYTES,
      fetchImpl: params.fetchImpl,
      allowHttpForTests: params.allowHttpForTests,
    });
    if (thumbDl.ok && thumbDl.buffer) {
      console.warn(
        `[nicheLearner] Media fallback shortcode=${canonicalShortcode || 'unknown'} tier=transcript_plus_thumbnail reason=${sanitizeReelMediaLogDetail(mediaFallbackReason)}`
      );
      return {
        analysisSource: 'transcript_plus_thumbnail',
        videoBuffer: null,
        videoMimeType: 'video/mp4',
        thumbnailBuffer: thumbDl.buffer,
        thumbnailMimeType: thumbDl.mimeType,
        resolvedVideoUrl: null,
        resolvedThumbnailUrl: thumbUrl,
        resolvedDurationSec,
        mediaFallbackReason,
      };
    }
  }

  // Tier 3 — TRANSCRIPT+CAPTION or CAPTION ONLY (last resort)
  const tier3Source: NicheDissectionAnalysisSource = params.hasTranscript
    ? 'transcript_and_caption'
    : 'caption_only';
  console.warn(
    `[nicheLearner] Media fallback shortcode=${canonicalShortcode || 'unknown'} tier=${tier3Source} reason=${sanitizeReelMediaLogDetail(mediaFallbackReason)}`
  );
  return {
    analysisSource: tier3Source,
    videoBuffer: null,
    videoMimeType: 'video/mp4',
    thumbnailBuffer: null,
    thumbnailMimeType: 'image/jpeg',
    resolvedVideoUrl: null,
    resolvedThumbnailUrl: thumbCandidates[0] || null,
    resolvedDurationSec,
    mediaFallbackReason,
  };
}

/**
 * Prepares a Gemini multimodal part for video bytes:
 * - <= 14 MB: direct base64 `inlineData` (fast, zero upload round-trips, works on both Vertex AI & AI Studio).
 * - 14 MB < size <= 25 MB: uploads via Gemini Files API, polls until `ACTIVE` (25s timeout),
 *   passes `fileData`, and ALWAYS deletes both the remote Gemini file and temp file in `finally`.
 */
async function withDissectionVideoPart<T>(params: {
  videoBuffer: Buffer;
  videoMimeType: string;
  displayName: string;
  filesApiClient?: GeminiFilesApiLike;
  pollTimeoutMs?: number;
  pollIntervalMs?: number;
  run: (ctx: {
    mediaPart: Record<string, unknown>;
    providerOverride?: AiProviderMode;
  }) => Promise<T>;
}): Promise<T> {
  const mimeType = params.videoMimeType || 'video/mp4';

  if (params.videoBuffer.byteLength <= MAX_MULTIMODAL_INLINE_VIDEO_BYTES) {
    const inlinePart: Record<string, unknown> = {
      inlineData: {
        mimeType,
        data: params.videoBuffer.toString('base64'),
      },
      videoMetadata: { fps: 1 },
    };
    return params.run({ mediaPart: inlinePart });
  }

  if (params.videoBuffer.byteLength > MAX_MULTIMODAL_VIDEO_BYTES) {
    throw new Error('Video buffer exceeds 25 MB multimodal limit.');
  }

  const tempFilePath = path.join(
    os.tmpdir(),
    `ytm-niche-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.mp4`
  );
  let uploadedFileName: string | null = null;
  let filesClient: GeminiFilesApiLike | null = null;

  try {
    await fs.promises.writeFile(tempFilePath, params.videoBuffer);
    filesClient =
      params.filesApiClient ||
      (getGenAIClient({ provider: 'ai_studio' }) as unknown as GeminiFilesApiLike);

    const uploaded = await filesClient.files.upload({
      file: tempFilePath,
      config: {
        mimeType,
        displayName: params.displayName.slice(0, 120),
      },
    });
    uploadedFileName = uploaded.name || null;

    let fileInfo = uploaded;
    const pollTimeoutMs = params.pollTimeoutMs ?? FILES_API_POLL_TIMEOUT_MS;
    const pollIntervalMs = params.pollIntervalMs ?? FILES_API_POLL_INTERVAL_MS;
    const deadlineMs = Date.now() + pollTimeoutMs;

    while (fileInfo.state === 'PROCESSING' && Date.now() < deadlineMs) {
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
      if (!uploadedFileName) break;
      fileInfo = await filesClient.files.get({ name: uploadedFileName });
    }

    if (fileInfo.state === 'PROCESSING') {
      throw new Error(`Gemini Files API processing timed out after ${Math.round(pollTimeoutMs / 1000)}s`);
    }
    if (fileInfo.state === 'FAILED' || !fileInfo.uri) {
      throw new Error(`Gemini Files API failed to activate video (${fileInfo.state || 'missing_uri'}).`);
    }

    const uriPart = createPartFromUri(
      fileInfo.uri,
      fileInfo.mimeType || mimeType
    ) as unknown as Record<string, unknown>;
    const fileDataPart: Record<string, unknown> = {
      ...uriPart,
      videoMetadata: { fps: 1 },
    };

    return await params.run({
      mediaPart: fileDataPart,
      providerOverride: 'ai_studio',
    });
  } finally {
    if (uploadedFileName && filesClient) {
      await filesClient.files.delete({ name: uploadedFileName }).catch((delErr) => {
        console.warn('[nicheLearner] Failed deleting temporary Gemini file:', uploadedFileName, delErr);
      });
    }
    await fs.promises.unlink(tempFilePath).catch(() => {});
  }
}

function extractObservedDurationFromParsed(parsed: Record<string, unknown>): number | null {
  const raw = parsed.observed_duration_sec;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0 || num > 1800) return null;
  return Math.round(num);
}

function extractObservedTranscriptFromParsed(parsed: Record<string, unknown>): string {
  const raw = typeof parsed.observed_transcript === 'string' ? parsed.observed_transcript : '';
  const cleaned = stripMarkdownPlainText(raw).replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  if (/^(none|unverified|n\/a|silent|no speech|music only|music-only)$/i.test(cleaned)) {
    return '';
  }
  return cleaned.slice(0, 6000);
}

function buildDissectionPrompt(params: {
  item: NicheLearningItemRow;
  nicheLabel: string;
  transcript: string;
  caption: string;
  analysisSource: NicheDissectionAnalysisSource;
  durationSec: number | null;
  estimatedWpm: number | null;
}): string {
  const { item, nicheLabel, transcript, caption, analysisSource, durationSec, estimatedWpm } = params;

  const metadataHeader = `VERIFIED METADATA (NEVER INVENT OR GUESS MISSING DATA):
- Niche Context: ${nicheLabel}
- Creator Handle: ${item.creator_handle ? `@${stripLeadingAt(item.creator_handle)}` : 'unknown'}
- Views: ${item.views !== null ? item.views : 'unverified'}
- Likes: ${item.likes !== null ? item.likes : 'unverified'}
- Comments: ${item.comments !== null ? item.comments : 'unverified'}
- Outlier Score: ${item.outlier_score !== null ? `${item.outlier_score}x` : 'unverified'}
- Duration (sec): ${durationSec !== null ? durationSec : 'unverified'}
- Estimated Spoken WPM: ${estimatedWpm !== null ? estimatedWpm : 'unverified'}
- Analysis Grounding Source: ${analysisSource}`;

  const taxonomyBlock = `CANONICAL TAXONOMY CLASSIFICATION (MUST USE EXACT ALLOWED IDS):
- \`format_category\`: MUST be one exact ID from: ${VIDEO_DELIVERY_FORMAT_IDS.join(', ')}.
- \`format_subtype\`: use the matching canonical delivery ID or a clean snake_case refinement (e.g., talking_head, first_person_pov, faceless_broll_text, screen_recording, green_screen, split_screen, handheld_vlog, before_after, skit_roleplay, street_interview, silent_text_loop, episodic_series).
- \`editing_style\`: MUST be one exact ID from: ${VIDEO_EDITING_STYLE_IDS.join(', ')}.
- \`content_archetype\`: MUST be one exact ID from: ${VIDEO_CONTENT_ARCHETYPE_IDS.join(', ')}.
- \`trend_or_style_tags\`: 2 to 5 short lowercase tags capturing the visual trend/vibe (e.g. "split_screen", "asmr", "whiteboard", "raw_phone", "fast_cut").`;

  if (analysisSource === 'video_multimodal') {
    return `You are a master short-form video strategist WATCHING the attached viral Reel's actual video frames and LISTENING to its native audio track to dissect it into a NICHE-STRIPPED, reusable structural skeleton.

${metadataHeader}

REFERENCE SPOKEN TRANSCRIPT (if pre-extracted — ALWAYS verify directly against the video's native audio):
${transcript || '(none pre-extracted — LISTEN directly to the video audio track and transcribe spoken words into `observed_transcript`)'}

REFERENCE CAPTION:
${caption || '(empty)'}

MANDATORY MULTIMODAL VIDEO + AUDIO OBSERVATION RULES:
1. ACTUALLY WATCH every shot/cut and LISTEN to the audio track. DO NOT output "unverified" for visual, text, framing, lighting, camera, timing, audio, or spoken fields that you can directly see or hear in the attached video!
2. HOOK BREAKDOWN (00:00–00:03):
   - \`hook_breakdown.spoken_line_pattern\`: Extract the exact 0–3s spoken hook pattern heard in the audio (abstracted to reusable phrasing). If there is NO spoken speech in the video, write "none — silent/music-driven" (NEVER "unverified").
   - \`hook_breakdown.on_screen_text_pattern\`: Read the exact on-screen hook/title text overlays directly from the opening frames (plus placement/style). If there is truly zero on-screen text, write "none — clean frame".
   - \`hook_breakdown.visual_interrupt\`: Describe the concrete 0–3s visual interrupt / physical movement / camera or framing hook observed in the footage.
3. REAL TIMESTAMPED BEATS (\`beats_json\`): Provide 3 to 6 sequential timestamped beats (e.g., "00:00-00:03", "00:03-00:09", "00:09-00:18", ...) with concrete observed visual actions in \`visual_cue\` AND concrete spoken/on-screen structural mechanics in \`mechanic\`.
4. REAL PAYOFF, VISUAL PACKAGING, DELIVERY & AUDIO:
   - \`payoff_timestamp\`: Exact observed timestamp of the main reveal/payoff (e.g., "00:19" or "00:24-00:28").
   - \`visual_packaging\`: Ground EVERY field (\`framing\`, \`camera_movement\`, \`broll_ratio\`, \`color_and_lighting\`, \`text_and_font_style\`) in what is actually visible in the frames (e.g., shot size, tripod vs handheld/whip-pan, cut rhythm, lighting temperature/contrast, exact caption font weight/color/placement).
   - \`spoken_delivery\`: Set \`has_speech\` accurately from the audio track. When speech is present, provide estimated \`wpm\`, \`avg_sentence_words\`, \`tone\`, and \`cadence_notes\` grounded in how the speaker delivers. When silent/music-driven, set \`has_speech: false\`, \`tone: "none — silent/music-driven"\`, and describe text pacing in \`cadence_notes\`.
   - \`audio_and_sfx\`: Describe the actual \`music_vibe\` (tempo/genre/mood or "no music — raw room audio") and concrete \`sfx_cues\` heard (whooshes, risers, pops, camera clicks, ambient foley, or ["none — natural audio"]).
   - \`observed_duration_sec\`: Exact rounded integer duration in seconds of the attached video.
   - \`observed_transcript\`: Verbatim spoken words heard in the video's audio track (or "" if silent/music-only with no spoken words).
5. STRICT NICHE-STRIPPING FOR REUSABLE SKELETON FIELDS:
   - Keep \`skeleton_title\` (5–10 words), \`why_it_worked\`, \`how_to_adapt_to_any_niche\`, and transferable beat mechanics stripped of narrow original-topic nouns so any creator in any niche can apply the framework—while staying 100% grounded in what actually happened in the video.
6. ${taxonomyBlock}
7. Set \`quality_score\` (1-10) based on the actual structural clarity, hook craft, and repeatability observed in the video (score >= 7 for strong transferable viral structure).
8. Output ONLY a single valid JSON object matching the schema — ZERO markdown code fences, ZERO commentary, ZERO raw Markdown stars (**). Keep each string concise.`;
  }

  if (analysisSource === 'transcript_plus_thumbnail') {
    return `You are a master short-form video strategist inspecting the attached Reel thumbnail frame alongside its verified transcript and caption to dissect it into a NICHE-STRIPPED, reusable structural skeleton.

${metadataHeader}

VERIFIED SPOKEN TRANSCRIPT:
${transcript || '(no spoken transcript exposed — combine visible thumbnail cues with verified caption below)'}

VERIFIED CAPTION:
${caption || '(empty)'}

STRICT HONEST GROUNDING (THUMBNAIL + TEXT) & NICHE-STRIPPING RULES:
1. INSPECT THE ATTACHED THUMBNAIL IMAGE directly: extract what is genuinely visible in the thumbnail (\`visual_packaging.framing\`, \`visual_packaging.color_and_lighting\`, \`visual_packaging.text_and_font_style\`, and \`hook_breakdown.on_screen_text_pattern\` if text appears on the frame).
2. Mark ONLY genuinely unseen temporal/audio elements (such as mid-video camera movement, B-roll cut ratio, or unheard SFX/music if not evidenced) as "unverified" — NEVER mark framing, lighting, or on-screen text as "unverified" when clearly visible in the thumbnail.
3. Extract reusable mechanics stripped of narrow original-topic nouns so any creator can adapt the skeleton.
4. Provide a concise, transferable \`skeleton_title\` (5–10 words — NEVER "unverified", "NONE", or blank) and 3 to 5 sequential timestamped beats in \`beats_json\`.
5. ${taxonomyBlock}
6. Set \`quality_score\` (1-10): score >= 7 when the thumbnail + transcript/caption show a clear transferable hook, premise, or CTA.
7. Output ONLY a single valid JSON object matching the schema — ZERO markdown code fences, ZERO commentary, ZERO raw Markdown stars (**). Keep each string concise.`;
  }

  return `You are a master short-form video strategist dissecting a verified viral Reel into a NICHE-STRIPPED, reusable structural skeleton.

${metadataHeader}

VERIFIED SPOKEN TRANSCRIPT:
${transcript || '(no spoken transcript exposed — dissect from verified caption below and mark unobservable visual/audio subfields as "unverified")'}

VERIFIED CAPTION:
${caption || '(empty)'}

STRICT HONEST GROUNDING & NICHE-STRIPPING RULES:
1. Extract reusable mechanics stripped of narrow original-topic nouns so any creator can adapt the skeleton.
2. Provide a concise, transferable \`skeleton_title\` (5–10 words describing the viral framework/hook premise grounded in the verified transcript or caption — NEVER set \`skeleton_title\` to "unverified", "NONE", or blank).
3. Provide 3 to 5 sequential timestamped beats in \`beats_json\` with \`beat\`, \`time\`, \`role\`, \`mechanic\`, and \`visual_cue\`.
4. ${taxonomyBlock}
5. Keep "unverified" STRICTLY inside genuinely uninspected visual/audio subfields (\`hook_breakdown.on_screen_text_pattern\` when not stated, \`hook_breakdown.visual_interrupt\`, \`audio_and_sfx.music_vibe\`, \`audio_and_sfx.sfx_cues\`, \`visual_packaging\`) — NEVER put "unverified" in \`skeleton_title\`, \`why_it_worked\`, or \`how_to_adapt_to_any_niche\`.
6. Even when \`Analysis Grounding Source\` is \`caption_only\`, ALWAYS output a complete JSON object filling ALL 19 required fields grounded in the caption hook/structure/CTA (set \`spoken_delivery.has_speech\` to false if unverified, and never omit required blocks).
7. Set \`quality_score\` (1-10): score >= 7 when the caption or transcript shows a clear transferable hook, premise, or CTA (do not penalize solely for missing transcript); score <= 5 only if the verified text has almost zero usable structure or signal.
8. Output ONLY a single valid JSON object matching the schema — ZERO markdown code fences, ZERO commentary, ZERO raw Markdown stars (**). Keep each string concise.`;
}

export interface LlmDissectionDetailedResult {
  mechanics: DissectedViralPatternMechanics | null;
  skipReason?: string;
  observedDurationSec?: number | null;
  observedTranscript?: string | null;
}

export async function runLlmDissectionDetailedForItem(params: {
  item: NicheLearningItemRow;
  nicheLabel: string;
  transcript: string;
  caption: string;
  analysisSource: NicheDissectionAnalysisSource;
  media?: ResolvedReelDissectionMedia | null;
  executeFn?: typeof executeRoutedGenerateContent;
  filesApiClient?: GeminiFilesApiLike;
  pollTimeoutMs?: number;
  pollIntervalMs?: number;
}): Promise<LlmDissectionDetailedResult> {
  const { item, nicheLabel, transcript, caption, analysisSource, media } = params;
  const runRouted = params.executeFn || executeRoutedGenerateContent;
  const effectiveDurationSec =
    toNullablePositiveInt(item.duration_sec) ??
    toNullablePositiveInt(media?.resolvedDurationSec);
  const wordCount = transcript ? transcript.split(/\s+/).filter(Boolean).length : 0;
  const estimatedWpm =
    wordCount > 10 && effectiveDurationSec && effectiveDurationSec >= 5
      ? Math.round((wordCount / effectiveDurationSec) * 60)
      : null;

  const prompt = buildDissectionPrompt({
    item,
    nicheLabel,
    transcript,
    caption,
    analysisSource,
    durationSec: effectiveDurationSec,
    estimatedWpm,
  });

  const callModel = async (opts: {
    task: AiRouterTask;
    contents: unknown;
    temperature: number;
    maxOutputTokens: number;
    providerOverride?: AiProviderMode;
  }) => {
    const routed = await runRouted({
      task: opts.task,
      ...(opts.providerOverride ? { provider: opts.providerOverride } : {}),
      params: {
        contents: opts.contents,
        config: {
          __skipCreatorContext: true,
          systemInstruction:
            'Return ONLY a single valid JSON object matching the provided responseSchema. Never wrap output in markdown code fences or prose.',
          temperature: opts.temperature,
          maxOutputTokens: Math.max(3072, opts.maxOutputTokens),
          responseMimeType: 'application/json',
          responseSchema: DISSECTION_RESPONSE_SCHEMA,
        },
      },
    });
    const rawText = extractRawResponseText(routed.response);
    const finishReason = extractFinishReason(routed.response);
    return {
      rawText,
      finishReason,
      modelUsed: routed.modelUsed,
    };
  };

  const runAttempts = async (
    mediaPart: Record<string, unknown> | null,
    providerOverride?: AiProviderMode
  ): Promise<LlmDissectionDetailedResult> => {
    const primaryTask: AiRouterTask = mediaPart ? 'video-analyze' : 'research-skill';
    const primaryContents = mediaPart
      ? [
          {
            role: 'user',
            parts: [mediaPart, { text: prompt }],
          },
        ]
      : prompt;

    let lastRawText = '';
    let lastFinishReason = '';
    let lastModelUsed = '';
    let attemptError = '';

    try {
      const attempt1 = await callModel({
        task: primaryTask,
        contents: primaryContents,
        temperature: 0.25,
        maxOutputTokens: mediaPart ? 6144 : 4096,
        providerOverride,
      });
      lastRawText = attempt1.rawText;
      lastFinishReason = attempt1.finishReason;
      lastModelUsed = attempt1.modelUsed;

      const parsed1 = parseDissectionJson(lastRawText);
      if (parsed1) {
        const validated1 = validateDissectedPattern(parsed1);
        if (validated1.valid && validated1.mechanics) {
          const observedDurationSec = extractObservedDurationFromParsed(parsed1);
          const observedTranscript = extractObservedTranscriptFromParsed(parsed1);
          return {
            mechanics: ensureGroundedDissectionMechanics(validated1.mechanics, {
              caption,
              transcript: transcript || observedTranscript,
            }),
            observedDurationSec,
            observedTranscript: observedTranscript || null,
          };
        }
        if (validated1.skipReason?.startsWith('low_quality_score_')) {
          return { mechanics: null, skipReason: validated1.skipReason };
        }
        attemptError = validated1.skipReason || 'schema_validation_failed';
      } else {
        attemptError =
          lastFinishReason === 'MAX_TOKENS' ? 'truncated_at_max_tokens' : 'invalid_json_syntax';
      }
    } catch (err) {
      attemptError = err instanceof Error ? err.message : String(err || 'llm_call_failed');
    }

    console.warn(
      `[nicheLearner] Dissection attempt 1 failed for item=${item.id} (${item.source_shortcode}) source=${analysisSource} reason=${attemptError} finishReason=${lastFinishReason || 'none'} model=${lastModelUsed || 'unknown'} len=${lastRawText.length} preview=${JSON.stringify(formatDiagnosticPreview(lastRawText, 240))}`
    );

    // Lightweight 1-shot retry enforcing a single valid minified JSON object
    const retryPrompt = [
      'Return ONLY a single valid minified JSON object matching the required viral dissection schema. No prose, no markdown fences, concise values under 140 chars each.',
      `Previous attempt issue: ${attemptError}${lastFinishReason ? ` (finishReason=${lastFinishReason})` : ''}.`,
      lastRawText
        ? `Previous invalid/truncated output to fix or complete:\n${lastRawText.slice(0, 6000)}`
        : `Source niche="${nicheLabel}", analysisSource="${analysisSource}", transcript=${JSON.stringify(transcript.slice(0, 2200))}, caption=${JSON.stringify(caption.slice(0, 1400))}`,
      `Original task instructions (abbreviated):\n${prompt.slice(0, 3500)}`,
    ].join('\n\n');

    // If attempt 1 returned no raw text while multimodal media is available, re-attach the media part so retry stays grounded
    const retryHasMedia = Boolean(mediaPart && !lastRawText);
    const retryContents = retryHasMedia
      ? [{ role: 'user', parts: [mediaPart, { text: retryPrompt }] }]
      : retryPrompt;

    try {
      const attempt2 = await callModel({
        task: retryHasMedia ? 'video-analyze' : 'json-cleanup',
        contents: retryContents,
        temperature: 0.2,
        maxOutputTokens: retryHasMedia ? 6144 : 4096,
        providerOverride: retryHasMedia ? providerOverride : undefined,
      });
      lastRawText = attempt2.rawText || lastRawText;
      lastFinishReason = attempt2.finishReason || lastFinishReason;
      lastModelUsed = attempt2.modelUsed || lastModelUsed;

      const parsed2 = parseDissectionJson(attempt2.rawText);
      if (parsed2) {
        const validated2 = validateDissectedPattern(parsed2);
        if (validated2.valid && validated2.mechanics) {
          const observedDurationSec = extractObservedDurationFromParsed(parsed2);
          const observedTranscript = extractObservedTranscriptFromParsed(parsed2);
          return {
            mechanics: ensureGroundedDissectionMechanics(validated2.mechanics, {
              caption,
              transcript: transcript || observedTranscript,
            }),
            observedDurationSec,
            observedTranscript: observedTranscript || null,
          };
        }
        console.warn(
          `[nicheLearner] Dissection attempt 2 schema rejected item=${item.id} reason=${validated2.skipReason} len=${attempt2.rawText.length} preview=${JSON.stringify(formatDiagnosticPreview(attempt2.rawText, 240))}`
        );
        return {
          mechanics: null,
          skipReason: validated2.skipReason || 'validation_gate_rejected',
        };
      }
    } catch (retryErr) {
      attemptError =
        retryErr instanceof Error ? retryErr.message : String(retryErr || attemptError);
    }

    const preview = formatDiagnosticPreview(lastRawText, 140);
    console.warn(
      `[nicheLearner] Dissection parse failed after retry item=${item.id} (${item.source_shortcode}) source=${analysisSource} finishReason=${lastFinishReason || 'none'} model=${lastModelUsed || 'unknown'} len=${lastRawText.length} preview=${JSON.stringify(formatDiagnosticPreview(lastRawText, 300))} err=${attemptError}`
    );

    const diagnosticDetail =
      preview || formatDiagnosticPreview(attemptError, 120) || lastFinishReason || 'empty_response';
    return {
      mechanics: null,
      skipReason: `invalid_json_object: ${diagnosticDetail}`.slice(0, 180),
    };
  };

  if (
    analysisSource === 'video_multimodal' &&
    media?.videoBuffer &&
    media.videoBuffer.byteLength > 0
  ) {
    return withDissectionVideoPart({
      videoBuffer: media.videoBuffer,
      videoMimeType: media.videoMimeType || 'video/mp4',
      displayName: `reel-${item.source_shortcode || item.id}.mp4`,
      filesApiClient: params.filesApiClient,
      pollTimeoutMs: params.pollTimeoutMs,
      pollIntervalMs: params.pollIntervalMs,
      run: async ({ mediaPart, providerOverride }) => runAttempts(mediaPart, providerOverride),
    });
  }

  if (
    analysisSource === 'transcript_plus_thumbnail' &&
    media?.thumbnailBuffer &&
    media.thumbnailBuffer.byteLength > 0
  ) {
    const thumbPart: Record<string, unknown> = {
      inlineData: {
        mimeType: media.thumbnailMimeType || 'image/jpeg',
        data: media.thumbnailBuffer.toString('base64'),
      },
    };
    return runAttempts(thumbPart);
  }

  return runAttempts(null);
}

export async function runLlmDissectionForItem(params: {
  item: NicheLearningItemRow;
  nicheLabel: string;
  transcript: string;
  caption: string;
  analysisSource: NicheDissectionAnalysisSource;
  media?: ResolvedReelDissectionMedia | null;
}): Promise<DissectedViralPatternMechanics | null> {
  const res = await runLlmDissectionDetailedForItem(params);
  return res.mechanics;
}

/**
 * Resets any `niche_learning_items` stuck in `status = 'analyzing'` back to `'queued'`
 * and transitions any `queued`/`running` jobs with `0` items back to `'running'` discovery
 * so server deploys/restarts recover cleanly without stalling active jobs.
 */
export async function recoverStuckAnalyzingItems(
  supabaseClient?: SupabaseClient | null
): Promise<number> {
  const supabase = getServiceSupabase(supabaseClient);
  if (!supabase) return 0;

  let recovered = 0;

  const { data, error } = await supabase
    .from('niche_learning_items')
    .update({
      status: 'queued',
    })
    .eq('status', 'analyzing')
    .select('id');

  if (error) {
    console.warn('[nicheLearner] Startup recovery query failed:', error.message);
  } else {
    recovered += Array.isArray(data) ? data.length : 0;
  }

  // Also check active (`queued` / `running`) jobs that have 0 rows in `niche_learning_items`
  const { data: activeJobs, error: activeJobsErr } = await supabase
    .from('niche_learning_jobs')
    .select('id, status, completed_videos, current_step')
    .in('status', ['queued', 'running'])
    .limit(25);

  if (!activeJobsErr && Array.isArray(activeJobs)) {
    const nowIso = new Date().toISOString();
    for (const row of activeJobs as Array<{ id: string; status: string; completed_videos?: number }>) {
      if (!row?.id || discoveryInFlightJobIds.has(row.id)) continue;
      const { data: jobItems } = await supabase
        .from('niche_learning_items')
        .select('id')
        .eq('job_id', row.id)
        .limit(1);

      const hasItems = Array.isArray(jobItems) && jobItems.length > 0;
      if (!hasItems) {
        await supabase
          .from('niche_learning_jobs')
          .update({
            status: 'running',
            current_step: 'Recovering candidate discovery...',
            updated_at: nowIso,
          })
          .eq('id', row.id);
        recovered += 1;
      } else if (row.status === 'queued') {
        await supabase
          .from('niche_learning_jobs')
          .update({
            status: 'running',
            updated_at: nowIso,
          })
          .eq('id', row.id);
      }
    }
  }

  if (recovered > 0) {
    console.log(`[nicheLearner] Recovered ${recovered} stuck analyzing item(s) / empty active job(s).`);
  }
  return recovered;
}

const PLAYBOOK_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: Type.OBJECT,
  properties: {
    top_formats: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          format_subtype: { type: Type.STRING },
          share_label: { type: Type.STRING },
          why_it_wins: { type: Type.STRING },
          best_when: { type: Type.STRING },
        },
        required: ['format_subtype', 'share_label', 'why_it_wins', 'best_when'],
      },
    },
    winning_hook_patterns: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          hook_type: { type: Type.STRING },
          spoken_template: { type: Type.STRING },
          on_screen_text_template: { type: Type.STRING },
          visual_interrupt: { type: Type.STRING },
        },
        required: ['hook_type', 'spoken_template', 'on_screen_text_template', 'visual_interrupt'],
      },
    },
    retention_rules: { type: Type.ARRAY, items: { type: Type.STRING } },
    visual_and_text_rules: { type: Type.ARRAY, items: { type: Type.STRING } },
    spoken_delivery_profile: {
      type: Type.OBJECT,
      properties: {
        target_wpm_range: { type: Type.STRING },
        sentence_rhythm: { type: Type.STRING },
        tone_alignment: { type: Type.STRING },
        cadence_rules: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ['target_wpm_range', 'sentence_rhythm', 'tone_alignment', 'cadence_rules'],
    },
    personalized_script_structure: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          step: { type: Type.INTEGER },
          time_window: { type: Type.STRING },
          role: { type: Type.STRING },
          instruction: { type: Type.STRING },
        },
        required: ['step', 'time_window', 'role', 'instruction'],
      },
    },
    cta_playbook: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          cta_type: { type: Type.STRING },
          timing: { type: Type.STRING },
          pattern: { type: Type.STRING },
        },
        required: ['cta_type', 'timing', 'pattern'],
      },
    },
    anti_patterns: { type: Type.ARRAY, items: { type: Type.STRING } },
    pillar_breakdowns: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          niche: { type: Type.STRING },
          videoCount: { type: Type.INTEGER },
          topFormats: { type: Type.ARRAY, items: { type: Type.STRING } },
          winningHooks: { type: Type.ARRAY, items: { type: Type.STRING } },
          angleNotes: { type: Type.STRING },
        },
        required: ['niche', 'videoCount', 'topFormats', 'winningHooks', 'angleNotes'],
      },
    },
  },
  required: [
    'top_formats',
    'winning_hook_patterns',
    'retention_rules',
    'visual_and_text_rules',
    'spoken_delivery_profile',
    'personalized_script_structure',
    'cta_playbook',
    'anti_patterns',
  ],
};

function buildDeterministicPillarBreakdowns(params: {
  nicheLabel: string;
  secondaryNiches: string[];
  completedItems: NicheLearningItemRow[];
  tabooWords: string[];
}): NichePillarBreakdown[] {
  const { nicheLabel, secondaryNiches, completedItems, tabooWords } = params;
  const activePillars = [nicheLabel, ...secondaryNiches].filter(Boolean);
  if (activePillars.length === 0) return [];

  const normToCanonical = new Map<string, string>();
  for (const p of activePillars) {
    normToCanonical.set(normalizeNicheCompareKey(p), p);
  }

  const itemsByPillar = new Map<string, NicheLearningItemRow[]>();
  for (const p of activePillars) itemsByPillar.set(p, []);

  for (const item of completedItems) {
    const rawPillar = String(item.pillar_niche || item.niche_tag || nicheLabel).trim() || nicheLabel;
    const matched = normToCanonical.get(normalizeNicheCompareKey(rawPillar)) || nicheLabel;
    const bucket = itemsByPillar.get(matched) || [];
    bucket.push(item);
    itemsByPillar.set(matched, bucket);
  }

  const breakdowns: NichePillarBreakdown[] = [];
  for (const pillar of activePillars) {
    const bucket = itemsByPillar.get(pillar) || [];
    const formatCounts = new Map<string, number>();
    const hooks: string[] = [];
    const whyNotes: string[] = [];

    for (const item of bucket) {
      const mech = extractMechanicsFromItemRow(item);
      const fmt = String(item.format_subtype || mech?.format_subtype || 'talking_head').trim();
      if (fmt) formatCounts.set(fmt, (formatCounts.get(fmt) || 0) + 1);
      const hookText = scrubStringWithTaboo(
        mech?.hook_breakdown?.spoken_line_pattern || mech?.skeleton_title || '',
        tabooWords,
        140
      );
      if (hookText && !hooks.includes(hookText) && hooks.length < 3) {
        hooks.push(hookText);
      }
      const whyText = scrubStringWithTaboo(mech?.why_it_worked || '', tabooWords, 180);
      if (whyText && whyNotes.length < 2) {
        whyNotes.push(whyText);
      }
    }

    const topFormats = Array.from(formatCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([fmt]) => fmt);

    breakdowns.push({
      niche: pillar,
      videoCount: bucket.length,
      topFormats: topFormats.length > 0 ? topFormats : ['talking_head'],
      winningHooks:
        hooks.length > 0
          ? hooks
          : [`Open with a concrete ${pillar} proof point or tension within 3 seconds.`],
      angleNotes:
        whyNotes.length > 0
          ? scrubStringWithTaboo(whyNotes.join(' '), tabooWords, 260)
          : bucket.length > 0
            ? scrubStringWithTaboo(
                `Synthesized from ${bucket.length} verified ${pillar} winners.`,
                tabooWords,
                220
              )
            : scrubStringWithTaboo(
                `Secondary pillar in active profile; blend cross-niche proof mechanics into ${pillar} angles.`,
                tabooWords,
                220
              ),
    });
  }

  return breakdowns;
}

function buildDeterministicPlaybookFallback(params: {
  nicheLabel: string;
  secondaryNiches?: string[];
  completedItems: NicheLearningItemRow[];
  personalWinners: ViralPatternRow[];
  dna: Record<string, unknown>;
  tabooWords: string[];
}): Omit<
  UserNichePlaybookRow,
  | 'id'
  | 'user_id'
  | 'profile_id'
  | 'job_id'
  | 'niche_label'
  | 'secondary_niches'
  | 'niche_allocation_mode'
  | 'videos_analyzed'
  | 'personal_winners_count'
  | 'synthesized_at'
  | 'updated_at'
> {
  const { nicheLabel, completedItems, personalWinners, dna, tabooWords } = params;
  const secondaryNiches = sanitizeSecondaryNiches(params.secondaryNiches, nicheLabel);
  const subtypeCounts = new Map<string, number>();
  const extractedPairs = completedItems.map((item) => ({
    item,
    mech: extractMechanicsFromItemRow(item),
  }));
  for (const { item, mech } of extractedPairs) {
    const sub = item.format_subtype || mech?.format_subtype || 'talking_head';
    subtypeCounts.set(sub, (subtypeCounts.get(sub) || 0) + 1);
  }
  const total = Math.max(1, completedItems.length);
  const topFormats = Array.from(subtypeCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([subtype, count]) => ({
      format_subtype: subtype,
      share_label: `${Math.round((count / total) * 100)}% of analyzed winners`,
      why_it_wins: scrubStringWithTaboo(
        `Repeatedly drove outlier retention across ${count} analyzed videos.`,
        tabooWords,
        180
      ),
      best_when: 'Use when delivering fast proof paired with a crisp 0–3s hook.',
    }));

  const hookPatterns = [
    ...personalWinners.slice(0, 2).map((w) => ({
      hook_type: w.hook_type || 'personal_winner',
      spoken_template: scrubStringWithTaboo(
        w.hook_breakdown?.spoken_line_pattern || w.skeleton_title,
        tabooWords,
        180
      ),
      on_screen_text_template: scrubStringWithTaboo(
        w.hook_breakdown?.on_screen_text_pattern || w.skeleton_title,
        tabooWords,
        140
      ),
      visual_interrupt: scrubStringWithTaboo(
        w.hook_breakdown?.visual_interrupt || 'Immediate result or framing shift',
        tabooWords,
        160
      ),
    })),
    ...extractedPairs.slice(0, 4).map(({ mech }) => ({
      hook_type: mech?.hook_type || 'curiosity_gap',
      spoken_template: scrubStringWithTaboo(
        mech?.hook_breakdown?.spoken_line_pattern ||
          mech?.skeleton_title ||
          'Open with a direct problem or unexpected proof point',
        tabooWords,
        180
      ),
      on_screen_text_template: scrubStringWithTaboo(
        mech?.hook_breakdown?.on_screen_text_pattern || '2–5 word tension headline',
        tabooWords,
        140
      ),
      visual_interrupt: scrubStringWithTaboo(
        mech?.hook_breakdown?.visual_interrupt || 'Cut directly to proof within 2 seconds',
        tabooWords,
        160
      ),
    })),
  ].slice(0, 5);

  const wpm = typeof dna.speakingPaceWpm === 'number' ? dna.speakingPaceWpm : 150;
  const tone = String(dna.toneOfVoice || 'Direct, practical, authentic creator voice');

  return {
    top_formats: topFormats,
    winning_hook_patterns: hookPatterns,
    retention_rules: Array.from(
      new Set(
        extractedPairs
          .flatMap(({ mech }) => mech?.retention_loops || [])
          .map((r) => scrubStringWithTaboo(r, tabooWords, 180))
          .filter(Boolean)
      )
    ).slice(0, 6),
    visual_and_text_rules: Array.from(
      new Set(
        extractedPairs
          .map(({ mech }) => mech?.visual_packaging?.text_and_font_style || '')
          .filter((s) => s && s.toLowerCase() !== 'unverified')
          .map((s) => scrubStringWithTaboo(s, tabooWords, 180))
      )
    ).slice(0, 5),
    spoken_delivery_profile: {
      target_wpm_range: `${Math.max(110, wpm - 15)}–${Math.min(195, wpm + 15)} WPM`,
      sentence_rhythm: 'Short spoken clauses (8–14 words) with clean pause resets before proof beats.',
      tone_alignment: scrubStringWithTaboo(tone, tabooWords, 180),
      cadence_rules: [
        'Land the hook premise inside the first 3 seconds with zero warm-up filler.',
        'Deliver one concrete visual or narrative proof reset every 5–7 seconds.',
      ],
    },
    personalized_script_structure: [
      { step: 1, time_window: '0:00–0:03', role: 'Hook', instruction: 'State the tension or result immediately with matching on-screen text.' },
      { step: 2, time_window: '0:03–0:10', role: 'Context / Proof', instruction: 'Prove why the hook matters using your real setup or outcome.' },
      { step: 3, time_window: '0:10–0:24', role: 'Core Mechanism', instruction: 'Walk through 2–3 crisp, actionable beats with a mid-video reset.' },
      { step: 4, time_window: '0:24–0:35', role: 'Payoff & CTA', instruction: 'Deliver the main takeaway and close with a focused save/comment CTA.' },
    ],
    cta_playbook: Array.from(
      new Map(
        extractedPairs
          .filter(({ mech }) => Boolean(mech?.cta_mechanic?.cta_pattern))
          .map(({ mech }) => [
            mech!.cta_mechanic.type,
            {
              cta_type: mech!.cta_mechanic.type,
              timing: mech!.cta_mechanic.timing || 'final 3s',
              pattern: scrubStringWithTaboo(mech!.cta_mechanic.cta_pattern, tabooWords, 180),
            },
          ])
      ).values()
    ).slice(0, 4),
    anti_patterns: [
      'Avoid slow throat-clearing intros before stating the tension.',
      'Avoid delaying the visual or proof payoff past the midpoint.',
      'Never use saved creator taboo words or invent unowned studio gear.',
    ],
    pillar_breakdowns: buildDeterministicPillarBreakdowns({
      nicheLabel,
      secondaryNiches,
      completedItems,
      tabooWords,
    }),
  };
}

/**
 * Synthesizes and upserts `public.user_niche_playbooks` from all completed (non-excluded)
 * items in the job + Feature B `scope = 'personal'` winners + Creator DNA constraints.
 */
export async function synthesizeUserNichePlaybook(
  jobId: string,
  options: { supabaseClient?: SupabaseClient | null } = {}
): Promise<UserNichePlaybookRow | null> {
  const supabase = getServiceSupabase(options.supabaseClient);
  if (!supabase || !jobId) return null;

  const { data: jobData } = await supabase
    .from('niche_learning_jobs')
    .select('*')
    .eq('id', jobId)
    .single();
  if (!jobData) return null;
  const job = normalizeJobForClient(jobData as Record<string, unknown>)!;

  const { data: itemsData } = await supabase
    .from('niche_learning_items')
    .select('*')
    .eq('job_id', jobId)
    .eq('status', 'completed')
    .gte('views', MIN_VIEWS)
    .order('quality_score', { ascending: false })
    .order('outlier_score', { ascending: false });

  const completedItems = ((itemsData || []) as NicheLearningItemRow[]).filter(
    (it) => Number(it.views || 0) >= MIN_VIEWS
  );

  const { data: personalData } = await supabase
    .from('viral_patterns')
    .select('*')
    .eq('scope', 'personal')
    .eq('user_id', job.user_id)
    .eq('profile_id', job.profile_id)
    .eq('is_active', true)
    .order('outlier_score', { ascending: false })
    .limit(6);

  const personalWinners = (personalData || []) as ViralPatternRow[];
  const dna = (job.creator_dna_snapshot || {}) as Record<string, unknown>;
  const secondaryNiches = sanitizeSecondaryNiches(
    Array.isArray(job.secondary_niches) && job.secondary_niches.length > 0
      ? job.secondary_niches
      : dna.secondaryNiches,
    job.niche_label
  );
  const allocationMode = normalizeNicheAllocationMode(
    job.niche_allocation_mode ?? dna.nicheAllocationMode
  );
  const tabooWords = Array.isArray(dna.tabooWords)
    ? dna.tabooWords.map((w) => String(w || '').trim()).filter(Boolean)
    : [];
  const outputLanguage = String(dna.contentOutputLanguage || 'English').trim() || 'English';

  const compactItemsSummary = completedItems.slice(0, 30).map((it, idx) => {
    const mech = extractMechanicsFromItemRow(it);
    return {
      idx: idx + 1,
      pillar_niche: it.pillar_niche || it.niche_tag || job.niche_label,
      format: it.format_subtype || mech?.format_subtype || 'talking_head',
      outlier: it.outlier_score,
      quality: it.quality_score,
      hook_type: mech?.hook_type,
      hook: mech?.hook_breakdown,
      retention_loops: mech?.retention_loops?.slice(0, 3),
      payoff: mech?.payoff_timestamp,
      cta: mech?.cta_mechanic,
      why: mech?.why_it_worked,
    };
  });

  const compactPersonalSummary = personalWinners.map((w) => ({
    title: w.skeleton_title,
    format: w.format_subtype,
    outlier: w.outlier_score,
    hook: w.hook_breakdown,
    why: w.why_it_worked,
    adapt: w.how_to_adapt_to_any_niche,
  }));

  let synthesizedFields = buildDeterministicPlaybookFallback({
    nicheLabel: job.niche_label,
    secondaryNiches,
    completedItems,
    personalWinners,
    dna,
    tabooWords,
  });

  const deterministicPillarCountMap = new Map<string, number>();
  for (const pb of synthesizedFields.pillar_breakdowns || []) {
    deterministicPillarCountMap.set(normalizeNicheCompareKey(pb.niche), pb.videoCount);
  }

  if (completedItems.length > 0 || personalWinners.length > 0) {
    try {
      const prompt = `You are a Creative Director synthesizing a personalized short-form video playbook for a creator in "${job.niche_label}"${secondaryNiches.length > 0 ? ` with secondary content pillars: ${secondaryNiches.join(', ')}` : ''}.

ACTIVE CREATOR DNA (MUST BE STRICTLY HONORED):
- Primary Niche: ${job.niche_label}
${secondaryNiches.length > 0 ? `- Secondary Niches (Up to 3): ${secondaryNiches.join(', ')} (30-video split mode: ${allocationMode})` : ''}
- Target Audience: ${String(dna.targetAudience || 'Not specified')}
- Core Offer: ${String(dna.coreOffer || 'Not specified')}
- Tone of Voice: ${String(dna.toneOfVoice || (Array.isArray(dna.brandVoices) ? dna.brandVoices.join(', ') : 'Authentic creator voice'))}
- Saved Gear & Setup (ONLY recommend visuals realistic for this gear): ${String(dna.cameraGear || 'Standard creator setup')}
- Speaking Pace Target: ${typeof dna.speakingPaceWpm === 'number' ? `${dna.speakingPaceWpm} WPM` : '150 WPM'}
- Output Language: Write ALL playbook rules and templates in ${outputLanguage}.
${tabooWords.length > 0 ? `- STRICTLY FORBIDDEN TABOO WORDS (NEVER USE): ${tabooWords.join(', ')}` : ''}

CREATOR'S OWN PROVEN WINNERS (TOP PRIORITY):
${JSON.stringify(compactPersonalSummary)}

ANALYZED NICHE WINNERS (${completedItems.length} VERIFIED VIDEOS, EACH TAGGED WITH pillar_niche):
${JSON.stringify(compactItemsSummary)}

RULES:
- Synthesize concrete, repeatable cross-niche patterns across formats, 0–3s hooks, retention loops, visual/text rules, spoken delivery, script structure, CTA playbook, and anti-patterns.
- ALSO populate pillar_breakdowns with one concise entry per active niche pillar (${[job.niche_label, ...secondaryNiches].join(', ')}) capturing its videoCount, topFormats (2-3), winningHooks (2-3), and angleNotes tailored to that pillar.
- NEVER copy another creator's brand nouns or unrelated niche jargon into the playbook.
- NEVER use raw Markdown headers (###) or bold stars (**).
- Strictly exclude all creator taboo words.`;

      const llmRaw = await safeStructuredCall<Record<string, unknown>>({
        task: 'onboarding-synthesis',
        contents: prompt,
        responseSchema: PLAYBOOK_RESPONSE_SCHEMA,
        maxOutputTokens: 2800,
        skipCreatorContext: true,
        buildFallback: () => ({}),
      });

      const llmData = !llmRaw.usedFallback ? llmRaw?.data : null;
      if (llmData && typeof llmData === 'object') {
        const cleanArr = (arr: unknown, max: number) =>
          Array.isArray(arr)
            ? arr.map((x) => scrubStringWithTaboo(String(x || ''), tabooWords, 260)).filter(Boolean).slice(0, max)
            : [];

        const topFormats = Array.isArray(llmData.top_formats)
          ? (llmData.top_formats as Array<Record<string, unknown>>)
              .slice(0, 5)
              .map((f) => ({
                format_subtype: stripMarkdownPlainText(String(f.format_subtype || 'talking_head')).slice(0, 60),
                share_label: scrubStringWithTaboo(String(f.share_label || ''), tabooWords, 80),
                why_it_wins: scrubStringWithTaboo(String(f.why_it_wins || ''), tabooWords, 220),
                best_when: scrubStringWithTaboo(String(f.best_when || ''), tabooWords, 220),
              }))
              .filter((f) => Boolean(f.why_it_wins))
          : [];

        const hooks = Array.isArray(llmData.winning_hook_patterns)
          ? (llmData.winning_hook_patterns as Array<Record<string, unknown>>)
              .slice(0, 6)
              .map((h) => ({
                hook_type: stripMarkdownPlainText(String(h.hook_type || 'hook')).slice(0, 60),
                spoken_template: scrubStringWithTaboo(String(h.spoken_template || ''), tabooWords, 220),
                on_screen_text_template: scrubStringWithTaboo(
                  String(h.on_screen_text_template || ''),
                  tabooWords,
                  160
                ),
                visual_interrupt: scrubStringWithTaboo(String(h.visual_interrupt || ''), tabooWords, 180),
              }))
              .filter((h) => Boolean(h.spoken_template))
          : [];

        const structure = Array.isArray(llmData.personalized_script_structure)
          ? (llmData.personalized_script_structure as Array<Record<string, unknown>>)
              .slice(0, 8)
              .map((s, idx) => ({
                step: Number(s.step) || idx + 1,
                time_window: stripMarkdownPlainText(String(s.time_window || '')).slice(0, 32),
                role: scrubStringWithTaboo(String(s.role || `Step ${idx + 1}`), tabooWords, 64),
                instruction: scrubStringWithTaboo(String(s.instruction || ''), tabooWords, 240),
              }))
              .filter((s) => Boolean(s.instruction))
          : [];

        const ctas = Array.isArray(llmData.cta_playbook)
          ? (llmData.cta_playbook as Array<Record<string, unknown>>)
              .slice(0, 5)
              .map((c) => ({
                cta_type: stripMarkdownPlainText(String(c.cta_type || 'cta')).slice(0, 60),
                timing: stripMarkdownPlainText(String(c.timing || 'final 3s')).slice(0, 60),
                pattern: scrubStringWithTaboo(String(c.pattern || ''), tabooWords, 220),
              }))
              .filter((c) => Boolean(c.pattern))
          : [];

        const llmPillarBreakdowns: NichePillarBreakdown[] = Array.isArray(llmData.pillar_breakdowns)
          ? (llmData.pillar_breakdowns as Array<Record<string, unknown>>)
              .slice(0, 4)
              .map((pb) => {
                const nicheName = stripMarkdownPlainText(String(pb.niche || '')).slice(0, 80);
                const exactCount = deterministicPillarCountMap.get(
                  normalizeNicheCompareKey(nicheName)
                );
                return {
                  niche: nicheName,
                  videoCount:
                    typeof exactCount === 'number'
                      ? exactCount
                      : Math.max(0, Math.round(Number(pb.videoCount) || 0)),
                  topFormats: cleanArr(pb.topFormats, 4).slice(0, 3),
                  winningHooks: cleanArr(pb.winningHooks, 4).slice(0, 3),
                  angleNotes: scrubStringWithTaboo(String(pb.angleNotes || ''), tabooWords, 260),
                };
              })
              .filter((pb) => Boolean(pb.niche) && Boolean(pb.angleNotes))
          : [];

        const spokenRaw =
          llmData.spoken_delivery_profile && typeof llmData.spoken_delivery_profile === 'object'
            ? (llmData.spoken_delivery_profile as Record<string, unknown>)
            : null;

        synthesizedFields = {
          top_formats: topFormats.length > 0 ? topFormats : synthesizedFields.top_formats,
          winning_hook_patterns:
            hooks.length > 0 ? hooks : synthesizedFields.winning_hook_patterns,
          retention_rules:
            cleanArr(llmData.retention_rules, 8).length > 0
              ? cleanArr(llmData.retention_rules, 8)
              : synthesizedFields.retention_rules,
          visual_and_text_rules:
            cleanArr(llmData.visual_and_text_rules, 8).length > 0
              ? cleanArr(llmData.visual_and_text_rules, 8)
              : synthesizedFields.visual_and_text_rules,
          spoken_delivery_profile: spokenRaw
            ? {
                target_wpm_range: scrubStringWithTaboo(
                  String(spokenRaw.target_wpm_range || synthesizedFields.spoken_delivery_profile.target_wpm_range),
                  tabooWords,
                  80
                ),
                sentence_rhythm: scrubStringWithTaboo(
                  String(spokenRaw.sentence_rhythm || synthesizedFields.spoken_delivery_profile.sentence_rhythm),
                  tabooWords,
                  220
                ),
                tone_alignment: scrubStringWithTaboo(
                  String(spokenRaw.tone_alignment || synthesizedFields.spoken_delivery_profile.tone_alignment),
                  tabooWords,
                  220
                ),
                cadence_rules:
                  cleanArr(spokenRaw.cadence_rules, 6).length > 0
                    ? cleanArr(spokenRaw.cadence_rules, 6)
                    : synthesizedFields.spoken_delivery_profile.cadence_rules,
              }
            : synthesizedFields.spoken_delivery_profile,
          personalized_script_structure:
            structure.length > 0 ? structure : synthesizedFields.personalized_script_structure,
          cta_playbook: ctas.length > 0 ? ctas : synthesizedFields.cta_playbook,
          anti_patterns:
            cleanArr(llmData.anti_patterns, 8).length > 0
              ? cleanArr(llmData.anti_patterns, 8)
              : synthesizedFields.anti_patterns,
          pillar_breakdowns:
            llmPillarBreakdowns.length > 0
              ? llmPillarBreakdowns
              : synthesizedFields.pillar_breakdowns,
        };
      }
    } catch (err) {
      console.warn('[nicheLearner] LLM playbook synthesis failed, using deterministic fallback:', err);
    }
  }

  const nowIso = new Date().toISOString();
  const playbookPayload: Record<string, unknown> = {
    user_id: job.user_id,
    profile_id: job.profile_id,
    job_id: job.id,
    niche_label: job.niche_label,
    secondary_niches: secondaryNiches,
    niche_allocation_mode: allocationMode,
    videos_analyzed: completedItems.length,
    personal_winners_count: personalWinners.length,
    ...synthesizedFields,
    updated_at: nowIso,
  };

  let savedPlaybook: UserNichePlaybookRow | null = null;
  let playbookPersistError: string | null = null;
  const { data: upserted, error: upsertErr } = await runOptionalColumnWriteWithFallback(
    playbookPayload,
    OPTIONAL_PLAYBOOK_COLUMNS,
    async (resolvedPayload) =>
      supabase
        .from('user_niche_playbooks')
        .upsert(resolvedPayload, { onConflict: 'user_id,profile_id' })
        .select('*')
        .single()
  );

  if (!upsertErr && upserted) {
    savedPlaybook = normalizePlaybookForClient(upserted as Record<string, unknown>);
  } else {
    if (upsertErr) {
      console.warn('[nicheLearner] Playbook upsert failed, trying fallback:', upsertErr.message);
    }
    const { data: existingPb } = await supabase
      .from('user_niche_playbooks')
      .select('id')
      .eq('user_id', job.user_id)
      .eq('profile_id', job.profile_id)
      .maybeSingle();
    if (existingPb?.id) {
      const { data: upd, error: updErr } = await runOptionalColumnWriteWithFallback(
        playbookPayload,
        OPTIONAL_PLAYBOOK_COLUMNS,
        async (resolvedPayload) =>
          supabase
            .from('user_niche_playbooks')
            .update(resolvedPayload)
            .eq('id', existingPb.id)
            .select('*')
            .single()
      );
      if (updErr) playbookPersistError = updErr.message;
      savedPlaybook = normalizePlaybookForClient(upd as Record<string, unknown> | null);
    } else {
      const { data: ins, error: insErr } = await runOptionalColumnWriteWithFallback(
        playbookPayload,
        OPTIONAL_PLAYBOOK_COLUMNS,
        async (resolvedPayload) =>
          supabase
            .from('user_niche_playbooks')
            .insert(resolvedPayload)
            .select('*')
            .single()
      );
      if (insErr) playbookPersistError = insErr.message;
      savedPlaybook = normalizePlaybookForClient(ins as Record<string, unknown> | null);
    }
  }

  if (playbookPersistError && !savedPlaybook) {
    console.error('[nicheLearner] Playbook save FAILED:', playbookPersistError);
    await supabase
      .from('niche_learning_jobs')
      .update({
        status: 'failed',
        current_step: 'Playbook save failed',
        last_error: `user_niche_playbooks write failed: ${playbookPersistError}`,
        finished_at: nowIso,
        updated_at: nowIso,
      })
      .eq('id', job.id);
    return null;
  }

  await supabase
    .from('niche_learning_jobs')
    .update({
      status: 'completed',
      completed_videos: completedItems.length,
      finished_at: nowIso,
      current_step: `Personalized ${completedItems.length}-video playbook active`,
      last_error: null,
      updated_at: nowIso,
    })
    .eq('id', job.id);

  // Immediately invalidate Brain cache so all 11 AI modules pick up the fresh multi-niche playbook
  invalidateBrainCache(job.user_id, job.profile_id);

  return savedPlaybook;
}

function toNullableInt(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num)) return null;
  return Math.round(num);
}

function toNonNegativeInt(val: unknown, fallback = 0): number {
  const n = toNullableInt(val);
  return n !== null && n >= 0 ? n : fallback;
}

function toNullablePositiveInt(val: unknown): number | null {
  const n = toNullableInt(val);
  return n !== null && n > 0 ? n : null;
}

function toNullableFiniteNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

function nonEmptyText(val: unknown, fallback: string, maxLen = 500): string {
  const cleaned = stripMarkdownPlainText(typeof val === 'string' ? val : '')
    .replace(/\s+/g, ' ')
    .trim();
  return (cleaned || fallback).slice(0, maxLen);
}

function clampQualityScore(val: unknown, fallback = 7): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(1, Math.min(10, Math.round(num)));
}

function normalizeShortcodeForViralPattern(rawShortcode: unknown, fallbackUrl?: unknown): string {
  const direct = typeof rawShortcode === 'string' ? rawShortcode.trim() : '';
  if (direct) {
    if (direct.includes('/') || /instagram\.com/i.test(direct)) {
      return extractExactInstagramShortcode(direct) || direct;
    }
    return direct;
  }
  const urlStr = typeof fallbackUrl === 'string' ? fallbackUrl.trim() : '';
  return urlStr ? extractExactInstagramShortcode(urlStr) || '' : '';
}

function buildStrictGlobalViralPatternPayload(params: {
  platform: string;
  normalizedShortcode: string;
  item: Record<string, unknown>;
  nicheLabel: string;
  mergedNicheTags: string[];
  mechanics: DissectedViralPatternMechanics;
  transcript: string;
  caption: string;
  analysisSource: string;
  mediaFallbackReason?: string | null;
  analyzedAtIso: string;
  updatedAtIso: string;
}): Record<string, unknown> {
  const {
    platform,
    normalizedShortcode,
    item,
    nicheLabel,
    mergedNicheTags,
    mechanics,
    transcript,
    caption,
    analysisSource,
    mediaFallbackReason,
    analyzedAtIso,
    updatedAtIso,
  } = params;

  const originalNiche = nonEmptyText(nicheLabel, 'creator', 140);
  const nicheTags =
    mergedNicheTags.length > 0 ? mergedNicheTags : [originalNiche.toLowerCase()];
  const durationSec = toNullablePositiveInt(item.duration_sec);
  const rawThumb = typeof item.thumbnail_url === 'string' ? item.thumbnail_url : null;
  const rawUrl = typeof item.source_url === 'string' && item.source_url.trim()
    ? item.source_url.trim()
    : buildCanonicalReelPermalink(normalizedShortcode);
  const rawHandle = typeof item.creator_handle === 'string'
    ? stripLeadingAt(item.creator_handle.trim()) || null
    : null;

  const canonicalFormatCategory =
    normalizeVideoFormat(mechanics.format_category) ||
    normalizeVideoFormat(mechanics.format_subtype) ||
    'talking_head';
  const normalizedEditingStyle = normalizeEditingStyle(mechanics.editing_style);
  const normalizedContentArchetype = normalizeContentArchetype(mechanics.content_archetype);
  const rawTrendTags = Array.isArray(mechanics.trend_or_style_tags)
    ? mechanics.trend_or_style_tags
        .map((t) => nonEmptyText(t, '', 48).toLowerCase())
        .filter(Boolean)
    : [];
  const trendTags = Array.from(new Set(rawTrendTags)).slice(0, 5);
  const retentionLoops = Array.isArray(mechanics.retention_loops)
    ? mechanics.retention_loops.map((r) => nonEmptyText(r, '', 200)).filter(Boolean).slice(0, 12)
    : [];
  const beatsJson = Array.isArray(mechanics.beats_json) ? mechanics.beats_json : [];

  const canonicalPlatform = normalizeViralPatternPlatform(platform);
  const rawViews = toNullableInt(item.views);
  const rawLikes = toNullableInt(item.likes);
  const rawComments = toNullableInt(item.comments);
  const rawOutlier = toNullableFiniteNumber(item.outlier_score);

  // Exact schema columns for `public.viral_patterns` (optional taxonomy/diagnostic cols gracefully stripped on PGRST204)
  return {
    scope: 'global',
    user_id: null,
    profile_id: null,
    platform: canonicalPlatform,
    source_shortcode: normalizedShortcode,
    source_url: sanitizeViralPatternMediaUrl(rawUrl) || buildCanonicalReelPermalink(normalizedShortcode),
    thumbnail_url: sanitizeViralPatternMediaUrl(
      buildProxiedInstagramThumbnailUrl(rawThumb) || rawThumb
    ),
    creator_handle: rawHandle,
    views: rawViews === null ? null : Math.max(0, rawViews),
    likes: rawLikes === null ? null : Math.max(0, rawLikes),
    comments: rawComments === null ? null : Math.max(0, rawComments),
    creator_median_views: toNonNegativeInt(item.creator_median_views, 0),
    outlier_score: rawOutlier === null ? null : Math.max(0, Math.round(rawOutlier * 100) / 100),
    duration_sec: durationSec,
    duration_bucket: computeDurationBucket(durationSec),
    format_category: canonicalFormatCategory,
    format_subtype: nonEmptyText(mechanics.format_subtype, canonicalFormatCategory, 60),
    editing_style: normalizedEditingStyle,
    content_archetype: normalizedContentArchetype,
    trend_or_style_tags: trendTags,
    goal: nonEmptyText(mechanics.goal, 'reach_and_saves', 80),
    hook_type: nonEmptyText(mechanics.hook_type, 'curiosity_gap', 80),
    original_niche: originalNiche,
    niche_tags: nicheTags,
    analysis_source: nonEmptyText(analysisSource, 'caption_only', 64),
    ...(mediaFallbackReason ? { media_fallback_reason: nonEmptyText(mediaFallbackReason, '', 120) } : {}),
    raw_transcript: transcript ? String(transcript) : null,
    raw_caption: caption ? String(caption) : null,
    skeleton_title: nonEmptyText(mechanics.skeleton_title, 'Analyzed Viral Pattern', 160),
    hook_breakdown:
      mechanics.hook_breakdown && typeof mechanics.hook_breakdown === 'object'
        ? mechanics.hook_breakdown
        : { spoken_line_pattern: '', on_screen_text_pattern: '', visual_interrupt: 'unverified' },
    beats_json: beatsJson,
    retention_loops: retentionLoops,
    payoff_timestamp: nonEmptyText(mechanics.payoff_timestamp, 'final third', 40),
    spoken_delivery:
      mechanics.spoken_delivery && typeof mechanics.spoken_delivery === 'object'
        ? mechanics.spoken_delivery
        : {
            has_speech: true,
            wpm: null,
            avg_sentence_words: null,
            tone: 'unverified',
            cadence_notes: 'unverified',
          },
    audio_and_sfx:
      mechanics.audio_and_sfx && typeof mechanics.audio_and_sfx === 'object'
        ? mechanics.audio_and_sfx
        : { music_vibe: 'unverified', sfx_cues: ['unverified'] },
    visual_packaging:
      mechanics.visual_packaging && typeof mechanics.visual_packaging === 'object'
        ? mechanics.visual_packaging
        : {
            framing: 'unverified',
            camera_movement: 'unverified',
            broll_ratio: 'unverified',
            color_and_lighting: 'unverified',
            text_and_font_style: 'unverified',
          },
    cta_mechanic:
      mechanics.cta_mechanic && typeof mechanics.cta_mechanic === 'object'
        ? mechanics.cta_mechanic
        : { type: 'save_or_follow', timing: 'final 3s', loop_to_start: false, cta_pattern: '' },
    why_it_worked: nonEmptyText(
      mechanics.why_it_worked,
      'High-retention viral structure verified above threshold.',
      600
    ),
    how_to_adapt_to_any_niche: nonEmptyText(
      mechanics.how_to_adapt_to_any_niche,
      'Swap in your niche topic while keeping the hook and beat pacing.',
      520
    ),
    quality_score: clampQualityScore(mechanics.quality_score, 7),
    is_active: true,
    analyzed_at: analyzedAtIso,
    updated_at: updatedAtIso,
  };
}

export interface GlobalViralPatternWriteResult {
  patternId: string | null;
  error: string | null;
  skippedReason?: string;
}

/**
 * Deterministic 2-step lookup -> update/insert writer for `public.viral_patterns` (`scope = 'global'`).
 * Never uses PostgREST `.upsert()` on partial unique indexes (immune to PostgreSQL `42P10`).
 */
export async function upsertGlobalViralPatternFromDissection(params: {
  supabase: SupabaseClient;
  item: Record<string, unknown>;
  nicheLabel: string;
  nicheTags: string[];
  mechanics: DissectedViralPatternMechanics;
  transcript: string;
  caption: string;
  analysisSource: string;
  mediaFallbackReason?: string | null;
  analyzedAtIso?: string;
}): Promise<GlobalViralPatternWriteResult> {
  const {
    supabase,
    item,
    nicheLabel,
    nicheTags,
    mechanics,
    transcript,
    caption,
    analysisSource,
    mediaFallbackReason,
  } = params;
  const nowIso = new Date().toISOString();
  const analyzedAtIso = params.analyzedAtIso || nowIso;

  const platform = normalizeViralPatternPlatform(item.platform || item.source_platform);
  const normalizedShortcode = normalizeShortcodeForViralPattern(
    item.source_shortcode,
    item.source_url
  );
  if (!normalizedShortcode) {
    const msg = 'Missing source_shortcode for viral_patterns global cache write.';
    console.error('[nicheLearner] viral_patterns global write skipped:', { itemId: item.id, msg });
    return { patternId: null, error: msg };
  }

  const viewsInt = toNullableInt(item.views);
  if (viewsInt === null || viewsInt < MIN_VIEWS) {
    return { patternId: null, error: null, skippedReason: 'below_min_views' };
  }

  // Step 1: Explicit lookup matching `.eq('scope', 'global').eq('platform', platform).eq('source_shortcode', normalizedShortcode)`
  const { data: existingGlobal, error: lookupErr } = await supabase
    .from('viral_patterns')
    .select('id, niche_tags')
    .eq('scope', 'global')
    .eq('platform', platform)
    .eq('source_shortcode', normalizedShortcode)
    .maybeSingle();

  if (lookupErr) {
    const errText = formatPostgresErrorDetails(lookupErr);
    console.error('[nicheLearner] viral_patterns global lookup FAILED:', errText, {
      platform,
      source_shortcode: normalizedShortcode,
    });
    return { patternId: null, error: errText };
  }

  const existingTags = Array.isArray(existingGlobal?.niche_tags)
    ? existingGlobal.niche_tags.map(String).filter(Boolean)
    : [];
  const mergedNicheTags = Array.from(
    new Set([...existingTags, ...(nicheTags || []), nicheLabel.toLowerCase()].filter(Boolean))
  ).slice(0, 20);

  const durationSec = toNullablePositiveInt(item.duration_sec);
  const basePayload = buildStrictGlobalViralPatternPayload({
    platform,
    normalizedShortcode,
    item,
    nicheLabel,
    mergedNicheTags,
    mechanics,
    transcript,
    caption,
    analysisSource,
    mediaFallbackReason,
    analyzedAtIso,
    updatedAtIso: nowIso,
  });

  // Step 2a: Update if existing row found
  if (existingGlobal?.id) {
    const { result: updRes } = await writeViralPatternWithSchemaFallback(
      { durationSec, analysisSource },
      async ({ durationBucket, analysisSource: resolvedSource }) =>
        supabase
          .from('viral_patterns')
          .update(
            finalizeViralPatternWritePayload(basePayload, {
              durationBucket,
              analysisSource: resolvedSource,
            })
          )
          .eq('id', existingGlobal.id)
          .select('id')
          .single()
    );

    if (updRes.error) {
      const errText = formatPostgresErrorDetails(updRes.error);
      console.error('[nicheLearner] viral_patterns global update FAILED:', errText, {
        id: existingGlobal.id,
        platform,
        source_shortcode: normalizedShortcode,
      });
      return { patternId: null, error: errText };
    }

    const updatedId = (updRes.data as { id?: string } | null)?.id || String(existingGlobal.id);
    return { patternId: updatedId, error: null };
  }

  // Step 2b: Insert if not found (with `23505` race recovery -> re-select `id` & update)
  const {
    result: insRes,
    resolvedBucket,
    resolvedAnalysisSource,
  } = await writeViralPatternWithSchemaFallback(
    { durationSec, analysisSource },
    async ({ durationBucket, analysisSource: resolvedSource }) =>
      supabase
        .from('viral_patterns')
        .insert(
          finalizeViralPatternWritePayload(basePayload, {
            durationBucket,
            analysisSource: resolvedSource,
          })
        )
        .select('id')
        .single()
  );

  if (!insRes.error) {
    const insertedId = (insRes.data as { id?: string } | null)?.id || null;
    if (!insertedId) {
      const { data: refetchRow } = await supabase
        .from('viral_patterns')
        .select('id')
        .eq('scope', 'global')
        .eq('platform', platform)
        .eq('source_shortcode', normalizedShortcode)
        .maybeSingle();
      return { patternId: (refetchRow as { id?: string } | null)?.id || null, error: null };
    }
    return { patternId: insertedId, error: null };
  }

  if (isUniqueViolationError(insRes.error)) {
    const { data: racedRow, error: racedLookupErr } = await supabase
      .from('viral_patterns')
      .select('id')
      .eq('scope', 'global')
      .eq('platform', platform)
      .eq('source_shortcode', normalizedShortcode)
      .maybeSingle();

    if (racedLookupErr) {
      const errText = formatPostgresErrorDetails(racedLookupErr);
      console.error('[nicheLearner] viral_patterns 23505 race re-select FAILED:', errText, {
        platform,
        source_shortcode: normalizedShortcode,
      });
      return { patternId: null, error: errText };
    }

    if (racedRow?.id) {
      const { result: racedUpdRes } = await writeViralPatternWithSchemaFallback(
        { durationSec, analysisSource: resolvedAnalysisSource },
        async ({ durationBucket, analysisSource: resolvedSource }) =>
          supabase
            .from('viral_patterns')
            .update(
              finalizeViralPatternWritePayload(basePayload, {
                durationBucket: durationBucket ?? resolvedBucket,
                analysisSource: resolvedSource,
              })
            )
            .eq('id', racedRow.id)
            .select('id')
            .single()
      );
      if (racedUpdRes.error) {
        const errText = formatPostgresErrorDetails(racedUpdRes.error);
        console.error('[nicheLearner] viral_patterns 23505 race update FAILED:', errText, {
          id: racedRow.id,
          platform,
          source_shortcode: normalizedShortcode,
        });
        return { patternId: null, error: errText };
      }
      return {
        patternId: (racedUpdRes.data as { id?: string } | null)?.id || String(racedRow.id),
        error: null,
      };
    }
  }

  const errText = formatPostgresErrorDetails(insRes.error);
  console.error('[nicheLearner] viral_patterns global insert FAILED:', errText, {
    platform,
    source_shortcode: normalizedShortcode,
  });
  return { patternId: null, error: errText };
}

export interface HealJobViralPatternsResult {
  checkedCount: number;
  healedCount: number;
  failedCount: number;
  lastError: string | null;
}

/**
 * Recovers completed `>= MIN_VIEWS` items in a job that have `pattern_id IS NULL`
 * by writing their already-dissected mechanics into `public.viral_patterns` (`scope = 'global'`)
 * and linking `niche_learning_items.pattern_id` without re-calling LLM or ScrapeCreators.
 */
export async function healMissingViralPatternsForJob(
  jobId: string,
  options: { supabaseClient?: SupabaseClient | null } = {}
): Promise<HealJobViralPatternsResult> {
  const supabase = getServiceSupabase(options.supabaseClient);
  if (!supabase || !jobId) {
    return { checkedCount: 0, healedCount: 0, failedCount: 0, lastError: null };
  }

  const { data: jobRow, error: jobErr } = await supabase
    .from('niche_learning_jobs')
    .select('id, niche_label, niche_tags, last_error, current_step')
    .eq('id', jobId)
    .single();
  if (jobErr || !jobRow) {
    return {
      checkedCount: 0,
      healedCount: 0,
      failedCount: 0,
      lastError: jobErr ? formatPostgresErrorDetails(jobErr) : null,
    };
  }

  const typedJob = jobRow as {
    id: string;
    niche_label: string;
    niche_tags?: string[] | null;
    last_error?: string | null;
    current_step?: string | null;
  };
  const { data: completedRows, error: itemsErr } = await supabase
    .from('niche_learning_items')
    .select('*')
    .eq('job_id', jobId)
    .eq('status', 'completed')
    .gte('views', MIN_VIEWS);

  if (itemsErr) {
    const errText = formatPostgresErrorDetails(itemsErr);
    console.error('[nicheLearner] healMissingViralPatternsForJob item query FAILED:', errText);
    return { checkedCount: 0, healedCount: 0, failedCount: 0, lastError: errText };
  }

  const unlinkedItems = ((completedRows || []) as NicheLearningItemRow[]).filter(
    (it) =>
      (!it.pattern_id || String(it.pattern_id).trim() === '') &&
      Number(it.views || 0) >= MIN_VIEWS
  );

  let healedCount = 0;
  let failedCount = 0;
  let lastError: string | null = null;

  const fallbackNicheTags =
    Array.isArray(typedJob.niche_tags) && typedJob.niche_tags.length > 0
      ? typedJob.niche_tags
      : buildNicheSearchQueriesAndTags(typedJob.niche_label).nicheTags;

  for (const item of unlinkedItems) {
    const extracted = extractMechanicsFromItemRow(item);
    if (!extracted) continue;

    const caption = stripMarkdownPlainText(item.raw_caption || '');
    const transcript = item.raw_transcript || '';
    const groundedMechanics = ensureGroundedDissectionMechanics(extracted, { caption, transcript });
    const itemPillarNiche =
      String(item.pillar_niche || item.niche_tag || typedJob.niche_label || 'creator').trim() ||
      'creator';
    const itemPillarTags = buildNicheSearchQueriesAndTags(itemPillarNiche).nicheTags;
    const mergedTags = Array.from(new Set([...itemPillarTags, ...fallbackNicheTags])).slice(0, 24);

    const writeRes = await upsertGlobalViralPatternFromDissection({
      supabase,
      item: item as unknown as Record<string, unknown>,
      nicheLabel: itemPillarNiche,
      nicheTags: mergedTags,
      mechanics: groundedMechanics,
      transcript,
      caption,
      analysisSource: item.analysis_source || (transcript ? 'transcript_and_caption' : 'caption_only'),
      analyzedAtIso:
        ((item as unknown as Record<string, unknown>).analyzed_at as string | undefined) ||
        new Date().toISOString(),
    });

    if (writeRes.patternId) {
      const { error: linkErr } = await supabase
        .from('niche_learning_items')
        .update({ pattern_id: writeRes.patternId })
        .eq('id', item.id);
      if (linkErr) {
        failedCount += 1;
        lastError = `pattern_id link failed (${item.source_shortcode || item.id}): ${formatPostgresErrorDetails(linkErr)}`;
        console.error('[nicheLearner] Failed linking healed pattern_id:', lastError);
      } else {
        healedCount += 1;
      }
    } else if (writeRes.error) {
      failedCount += 1;
      lastError = `${item.source_shortcode || item.id}: ${writeRes.error}`;
    }
  }

  if (
    healedCount > 0 &&
    failedCount === 0 &&
    typeof typedJob.last_error === 'string' &&
    /viral_patterns/i.test(typedJob.last_error)
  ) {
    await supabase
      .from('niche_learning_jobs')
      .update({
        last_error: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', jobId);
  }

  if (healedCount > 0 || failedCount > 0) {
    console.log(
      `[nicheLearner] Auto-heal job=${jobId}: checked=${unlinkedItems.length} healed=${healedCount} failed=${failedCount}`
    );
  }

  return {
    checkedCount: unlinkedItems.length,
    healedCount,
    failedCount,
    lastError,
  };
}

/**
 * Startup backfill helper: restores `public.viral_patterns` global cache entries for any
 * recent completed jobs whose items had `pattern_id IS NULL` due to prior schema errors.
 * Uses only already-dissected item mechanics (zero ScrapeCreators / LLM calls).
 */
export async function healCompletedJobsMissingViralPatterns(options: {
  supabaseClient?: SupabaseClient | null;
  limitJobs?: number;
} = {}): Promise<{ jobsChecked: number; totalHealed: number; totalFailed: number }> {
  const supabase = getServiceSupabase(options.supabaseClient);
  if (!supabase) return { jobsChecked: 0, totalHealed: 0, totalFailed: 0 };

  const limitJobs = Math.max(1, Math.min(25, Number(options.limitJobs) || 10));
  const { data: recentJobs, error } = await supabase
    .from('niche_learning_jobs')
    .select('id')
    .eq('status', 'completed')
    .order('created_at', { ascending: false })
    .limit(limitJobs);

  if (error || !Array.isArray(recentJobs) || recentJobs.length === 0) {
    return { jobsChecked: 0, totalHealed: 0, totalFailed: 0 };
  }

  let totalHealed = 0;
  let totalFailed = 0;
  for (const j of recentJobs as Array<{ id?: string }>) {
    if (!j?.id) continue;
    const res = await healMissingViralPatternsForJob(j.id, { supabaseClient: supabase });
    totalHealed += res.healedCount;
    totalFailed += res.failedCount;
  }

  return {
    jobsChecked: recentJobs.length,
    totalHealed,
    totalFailed,
  };
}

/**
 * Executes a single global paced worker tick:
 * - Picks 1 active (`running` or `queued`) job via round-robin (skipping `paused` jobs).
 * - Processes at most 1 net-new `queued` item globally per tick.
 * - Updates `current_step` before and after every video, validates mechanics strictly,
 *   upserts global `viral_patterns`, and triggers playbook synthesis when target reached.
 */
export async function runSingleNicheLearnerTick(options: {
  supabaseClient?: SupabaseClient | null;
  preferredJobId?: string;
  preferredItemId?: string;
  fetchTranscriptFn?: (url: string) => Promise<string>;
  resolveMediaFn?: typeof resolveReelMediaForDissection;
  executeFn?: typeof executeRoutedGenerateContent;
  filesApiClient?: GeminiFilesApiLike;
  dissectItemFn?: (params: {
    item: NicheLearningItemRow;
    nicheLabel: string;
    transcript: string;
    caption: string;
    analysisSource: NicheDissectionAnalysisSource;
  }) => Promise<DissectedViralPatternMechanics | null>;
} = {}): Promise<{ processed: boolean; jobId?: string; itemId?: string; outcome?: string }> {
  const supabase = getServiceSupabase(options.supabaseClient);
  if (!supabase) return { processed: false };

  const { data: activeJobsData, error: jobsErr } = await supabase
    .from('niche_learning_jobs')
    .select('*')
    .in('status', ['running', 'queued'])
    .order('created_at', { ascending: true })
    .limit(25);

  if (jobsErr || !Array.isArray(activeJobsData) || activeJobsData.length === 0) {
    return { processed: false };
  }

  const activeJobs = (activeJobsData as NicheLearningJobRow[]).filter(
    (j) => !discoveryInFlightJobIds.has(j.id)
  );
  if (activeJobs.length === 0) {
    return { processed: false };
  }

  // Honor explicit `preferredJobId` (e.g. from Run Now or Re-Analyze) or round-robin across active jobs
  let selectedJob =
    (options.preferredJobId
      ? activeJobs.find((j) => j.id === options.preferredJobId)
      : undefined) || activeJobs[0];
  if (!options.preferredJobId && workerRoundRobinCursorId) {
    const idx = activeJobs.findIndex((j) => j.id === workerRoundRobinCursorId);
    if (idx >= 0 && idx + 1 < activeJobs.length) {
      selectedJob = activeJobs[idx + 1];
    }
  }
  workerRoundRobinCursorId = selectedJob.id;

  // Ensure any job picked up in `'queued'` transitions immediately to `'running'`
  if (selectedJob.status === 'queued') {
    await supabase
      .from('niche_learning_jobs')
      .update({
        status: 'running',
        updated_at: new Date().toISOString(),
      })
      .eq('id', selectedJob.id);
    selectedJob = { ...selectedJob, status: 'running' };
  }

  // Check if job already met target_videos (unless explicitly targeting a re-queued item via Re-Analyze)
  const target = selectedJob.target_videos || DEFAULT_NICHE_LEARNER_TARGET_VIDEOS;
  if (!options.preferredItemId && (selectedJob.completed_videos || 0) >= target) {
    await synthesizeUserNichePlaybook(selectedJob.id, { supabaseClient: supabase });
    return { processed: true, jobId: selectedJob.id, outcome: 'synthesized_target_met' };
  }

  // Pick next queued item for this job (prioritizing explicit `preferredItemId` from Re-Analyze)
  let nextItem: NicheLearningItemRow | null = null;
  if (options.preferredItemId) {
    const { data: targetedItems } = await supabase
      .from('niche_learning_items')
      .select('*')
      .eq('job_id', selectedJob.id)
      .eq('id', options.preferredItemId)
      .eq('status', 'queued')
      .limit(1);
    if (Array.isArray(targetedItems) && targetedItems[0]) {
      nextItem = targetedItems[0] as NicheLearningItemRow;
    }
  }

  if (!nextItem) {
    const { data: nextItems } = await supabase
      .from('niche_learning_items')
      .select('*')
      .eq('job_id', selectedJob.id)
      .eq('status', 'queued')
      .order('outlier_score', { ascending: false, nullsFirst: false })
      .order('views', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: true })
      .limit(1);

    nextItem = Array.isArray(nextItems) && nextItems[0] ? (nextItems[0] as NicheLearningItemRow) : null;
  }

  if (!nextItem) {
    // Check total existing items count FIRST — ONLY run discovery when existingItemsCount === 0
    // (never trigger discovery simply because completed_videos === 0 after skipped items).
    const { count: existingCountVal, data: existingJobItems } = await supabase
      .from('niche_learning_items')
      .select('*', { count: 'exact', head: true })
      .eq('job_id', selectedJob.id);
    const existingItemsCount =
      typeof existingCountVal === 'number'
        ? existingCountVal
        : Array.isArray(existingJobItems)
          ? existingJobItems.length
          : 0;

    if (existingItemsCount > 0) {
      // Re-check if any queued items remain for this job before concluding pool exhaustion
      const { data: remainingQueued } = await supabase
        .from('niche_learning_items')
        .select('*')
        .eq('job_id', selectedJob.id)
        .eq('status', 'queued')
        .order('outlier_score', { ascending: false, nullsFirst: false })
        .order('views', { ascending: false, nullsFirst: false })
        .order('created_at', { ascending: true })
        .limit(1);
      nextItem =
        Array.isArray(remainingQueued) && remainingQueued[0]
          ? (remainingQueued[0] as NicheLearningItemRow)
          : null;
    } else {
      const excludeCodes = new Set<string>();
      const searchQueries =
        Array.isArray(selectedJob.search_queries) && selectedJob.search_queries.length > 0
          ? selectedJob.search_queries
          : buildNicheSearchQueriesAndTags(selectedJob.niche_label).searchQueries;
      const nicheTags =
        Array.isArray(selectedJob.niche_tags) && selectedJob.niche_tags.length > 0
          ? selectedJob.niche_tags
          : buildNicheSearchQueriesAndTags(selectedJob.niche_label).nicheTags;

      const jobDnaSnapForDiscovery = (selectedJob.creator_dna_snapshot || {}) as Record<string, unknown>;
      const activeDiscoveryLanguage = normalizeTargetLanguage(
        typeof jobDnaSnapForDiscovery.contentOutputLanguage === 'string'
          ? jobDnaSnapForDiscovery.contentOutputLanguage
          : 'English'
      );

      discoveryInFlightJobIds.add(selectedJob.id);
      try {
        await supabase
          .from('niche_learning_jobs')
          .update({
            status: 'running',
            current_step: `Discovering fresh ${selectedJob.niche_label} candidates...`,
            updated_at: new Date().toISOString(),
          })
          .eq('id', selectedJob.id);

        const discovery = await discoverNetNewCandidatesForNiche({
          searchQueries,
          nicheTags,
          nicheLabel: selectedJob.niche_label,
          targetLanguage: activeDiscoveryLanguage,
          excludeShortcodes: excludeCodes,
          desiredCount: Math.max(35, target - (selectedJob.completed_videos || 0) + 15),
          supabaseClient: supabase,
          onProgress: async (stepMessage) => {
            await supabase
              .from('niche_learning_jobs')
              .update({
                status: 'running',
                current_step: stepMessage,
                updated_at: new Date().toISOString(),
              })
              .eq('id', selectedJob.id);
          },
        });

        const discNow = new Date().toISOString();
        if (discovery.candidates.length > 0) {
          const insertRes = await insertDiscoveredCandidatesForJob({
            supabase,
            jobId: selectedJob.id,
            userId: selectedJob.user_id,
            profileId: selectedJob.profile_id,
            nicheLabel: selectedJob.niche_label,
            targetLanguage: activeDiscoveryLanguage,
            candidates: discovery.candidates,
            nowIso: discNow,
          });
          if (insertRes.insertError) {
            await supabase
              .from('niche_learning_jobs')
              .update({
                status: 'failed',
                current_step: 'Discovery failed',
                last_error: insertRes.insertError,
                finished_at: discNow,
                updated_at: discNow,
              })
              .eq('id', selectedJob.id);
            return { processed: true, jobId: selectedJob.id, outcome: 'failed_insert_error' };
          }

          const { data: requery } = await supabase
            .from('niche_learning_items')
            .select('*')
            .eq('job_id', selectedJob.id)
            .eq('status', 'queued')
            .order('outlier_score', { ascending: false, nullsFirst: false })
            .order('views', { ascending: false, nullsFirst: false })
            .order('created_at', { ascending: true })
            .limit(1);
          nextItem =
            (Array.isArray(requery) && requery[0] ? (requery[0] as NicheLearningItemRow) : null) ||
            insertRes.insertedItems[0] ||
            null;
        } else {
          const reason =
            discovery.lastError ||
            `Discovery returned 0 verifiable candidates for "${selectedJob.niche_label}".`;
          await supabase
            .from('niche_learning_jobs')
            .update({
              status: 'failed',
              current_step: 'Discovery failed',
              last_error: reason,
              finished_at: discNow,
              updated_at: discNow,
            })
            .eq('id', selectedJob.id);
          return { processed: true, jobId: selectedJob.id, outcome: 'failed_no_candidates' };
        }
      } catch (discErr) {
        const failNow = new Date().toISOString();
        const reason =
          discErr instanceof Error ? discErr.message : String(discErr || 'Discovery failed.');
        await supabase
          .from('niche_learning_jobs')
          .update({
            status: 'failed',
            current_step: 'Discovery failed',
            last_error: reason,
            finished_at: failNow,
            updated_at: failNow,
          })
          .eq('id', selectedJob.id);
        return { processed: true, jobId: selectedJob.id, outcome: 'failed_discovery_exception' };
      } finally {
        discoveryInFlightJobIds.delete(selectedJob.id);
      }
    }

    if (!nextItem) {
      // No queued candidates remain
      if ((selectedJob.completed_videos || 0) >= 5) {
        await synthesizeUserNichePlaybook(selectedJob.id, { supabaseClient: supabase });
        return { processed: true, jobId: selectedJob.id, outcome: 'synthesized_pool_exhausted' };
      }
      const failNow = new Date().toISOString();
      await supabase
        .from('niche_learning_jobs')
        .update({
          status: 'failed',
          current_step: 'Stopped: insufficient verifiable videos found',
          last_error: `Only ${selectedJob.completed_videos || 0} videos passed verification before candidate pool was exhausted.`,
          finished_at: failNow,
          updated_at: failNow,
        })
        .eq('id', selectedJob.id);
      return { processed: true, jobId: selectedJob.id, outcome: 'failed_insufficient_candidates' };
    }
  }

  // Re-check job hasn't been paused concurrently before starting work
  const { data: freshJobStatus } = await supabase
    .from('niche_learning_jobs')
    .select('status')
    .eq('id', selectedJob.id)
    .single();
  if (freshJobStatus?.status === 'paused') {
    return { processed: false, jobId: selectedJob.id, outcome: 'paused' };
  }

  // Worker Pre-LLM Guard: immediately skip any queued item below MIN_VIEWS or failing target-language/quality filter without calling LLM and advance
  const jobDnaSnapshot = (selectedJob.creator_dna_snapshot || {}) as Record<string, unknown>;
  const activeJobLanguage = normalizeTargetLanguage(
    typeof jobDnaSnapshot.contentOutputLanguage === 'string'
      ? jobDnaSnapshot.contentOutputLanguage
      : 'English'
  );
  let currentSkippedVideos = selectedJob.skipped_videos || 0;
  let lastPreFilteredItem: NicheLearningItemRow | null = null;
  let lastPreFilterSkipReason: string | null = null;
  let preFilterChecks = 0;

  while (nextItem && preFilterChecks < 50) {
    const belowMinViews = Number(nextItem.views || 0) < MIN_VIEWS;
    const qualityResult = belowMinViews
      ? { allowed: true as const }
      : evaluateReelLanguageAndQuality(
          {
            caption: nextItem.raw_caption,
            transcript: nextItem.raw_transcript,
            creatorHandle: nextItem.creator_handle,
            views: nextItem.views,
            likes: nextItem.likes,
            comments: nextItem.comments,
            durationSec: nextItem.duration_sec,
          },
          activeJobLanguage
        );

    if (!belowMinViews && qualityResult.allowed) {
      break;
    }

    preFilterChecks += 1;
    const skipNow = new Date().toISOString();
    const skippedHandle = nextItem.creator_handle
      ? `@${stripLeadingAt(nextItem.creator_handle)}`
      : 'creator';
    const skipReasonCode = belowMinViews
      ? 'below_min_views_25k'
      : `filter:${qualityResult.reason || 'quality_rejected'}`;
    const skipStepLabel = belowMinViews
      ? `Skipped ${skippedHandle} (< ${MIN_VIEWS.toLocaleString()} views) · ${selectedJob.completed_videos}/${target} done`
      : `Skipped ${skippedHandle} (${qualityResult.reason || 'language_quality_filter'}) · ${selectedJob.completed_videos}/${target} done`;

    const { error: preFilterSkipErr } = await supabase
      .from('niche_learning_items')
      .update({
        status: 'skipped',
        skip_reason: skipReasonCode,
        analyzed_at: skipNow,
      })
      .eq('id', nextItem.id);
    if (preFilterSkipErr) {
      console.warn(`[nicheLearner] Failed updating ${skipReasonCode} skipped item:`, preFilterSkipErr.message);
    }

    currentSkippedVideos += 1;
    lastPreFilteredItem = nextItem;
    lastPreFilterSkipReason = skipReasonCode;
    selectedJob = { ...selectedJob, skipped_videos: currentSkippedVideos };

    await supabase
      .from('niche_learning_jobs')
      .update({
        skipped_videos: currentSkippedVideos,
        current_step: skipStepLabel,
        updated_at: skipNow,
      })
      .eq('id', selectedJob.id);

    const { data: followingQueued } = await supabase
      .from('niche_learning_items')
      .select('*')
      .eq('job_id', selectedJob.id)
      .eq('status', 'queued')
      .order('outlier_score', { ascending: false, nullsFirst: false })
      .order('views', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: true })
      .limit(1);

    nextItem =
      Array.isArray(followingQueued) && followingQueued[0]
        ? (followingQueued[0] as NicheLearningItemRow)
        : null;
  }

  if (!nextItem) {
    if ((selectedJob.completed_videos || 0) >= 5) {
      await synthesizeUserNichePlaybook(selectedJob.id, { supabaseClient: supabase });
      return { processed: true, jobId: selectedJob.id, outcome: 'synthesized_pool_exhausted' };
    }
    if (lastPreFilteredItem) {
      return {
        processed: true,
        jobId: selectedJob.id,
        itemId: lastPreFilteredItem.id,
        outcome:
          lastPreFilterSkipReason === 'below_min_views_25k'
            ? 'skipped_below_min_views_25k'
            : `skipped_${lastPreFilterSkipReason || 'quality_filtered'}`,
      };
    }
    return { processed: false, jobId: selectedJob.id, outcome: 'no_qualifying_items' };
  }

  const nextNumber = (selectedJob.completed_videos || 0) + 1;
  const handleDisplay = nextItem.creator_handle ? `@${stripLeadingAt(nextItem.creator_handle)}` : 'creator';
  const outlierDisplay =
    nextItem.outlier_score !== null && nextItem.outlier_score > 0
      ? ` · ${nextItem.outlier_score}x outlier`
      : '';
  const cachedDisplay = selectedJob.cached_hits > 0 ? ` (${selectedJob.cached_hits} cached)` : '';

  const stepBefore = `Analyzing ${nextNumber}/${target}${cachedDisplay}: ${handleDisplay}${outlierDisplay}`;
  const nowIso = new Date().toISOString();

  await supabase
    .from('niche_learning_items')
    .update({ status: 'analyzing' })
    .eq('id', nextItem.id);

  await supabase
    .from('niche_learning_jobs')
    .update({
      status: 'running',
      current_step: stepBefore,
      last_error: null,
      updated_at: nowIso,
    })
    .eq('id', selectedJob.id);

  // Fetch real transcript + resolve 3-tier multimodal media (Tier 1 MP4 -> Tier 2 Thumbnail -> Tier 3 Text)
  const transcript =
    nextItem.raw_transcript ||
    (options.fetchTranscriptFn
      ? await options.fetchTranscriptFn(nextItem.source_url || '')
      : await fetchReelTranscriptForLearning(nextItem.source_url || '', {
          shortcode: nextItem.source_shortcode,
          supabaseClient: supabase,
        }));
  const caption = stripMarkdownPlainText(nextItem.raw_caption || '');

  const hasTranscript = hasGenuineSpokenTranscript({ transcript, caption: '' });
  const hasSubstantiveCaption = caption.length >= 40;

  const shouldResolveMedia = !options.dissectItemFn || Boolean(options.resolveMediaFn);
  let resolvedMedia: ResolvedReelDissectionMedia | null = null;
  if (shouldResolveMedia) {
    const mediaResolver = options.resolveMediaFn || resolveReelMediaForDissection;
    resolvedMedia = await mediaResolver({
      shortcode: nextItem.source_shortcode,
      sourceUrl: nextItem.source_url,
      thumbnailUrl: nextItem.thumbnail_url,
      durationSec: nextItem.duration_sec,
      hasTranscript,
      supabaseClient: supabase,
    });
    if (resolvedMedia.mediaFallbackReason) {
      console.warn('[nicheLearner] Multimodal media fallback:', {
        itemId: nextItem.id,
        shortcode: nextItem.source_shortcode,
        analysisSource: resolvedMedia.analysisSource,
        reason: resolvedMedia.mediaFallbackReason,
      });
    }
  }

  const hasVideoMedia = Boolean(resolvedMedia?.videoBuffer && resolvedMedia.videoBuffer.byteLength > 0);
  const hasThumbnailMedia = Boolean(
    resolvedMedia?.thumbnailBuffer && resolvedMedia.thumbnailBuffer.byteLength > 0
  );

  if (!hasVideoMedia && !hasThumbnailMedia && !hasTranscript && !hasSubstantiveCaption) {
    const skipNow = new Date().toISOString();
    const { error: skipItemErr } = await supabase
      .from('niche_learning_items')
      .update({
        status: 'skipped',
        skip_reason: 'no_transcript_or_caption',
        raw_transcript: transcript || null,
        analyzed_at: skipNow,
      })
      .eq('id', nextItem.id);
    if (skipItemErr) {
      console.warn('[nicheLearner] Failed updating skipped item:', skipItemErr.message);
    }

    await supabase
      .from('niche_learning_jobs')
      .update({
        skipped_videos: (selectedJob.skipped_videos || 0) + 1,
        current_step: `Skipped ${handleDisplay} (no video/transcript/caption) · ${selectedJob.completed_videos}/${target} done`,
        updated_at: skipNow,
      })
      .eq('id', selectedJob.id);

    return { processed: true, jobId: selectedJob.id, itemId: nextItem.id, outcome: 'skipped_no_source' };
  }

  const analysisSource: NicheDissectionAnalysisSource = resolvedMedia
    ? resolvedMedia.analysisSource
    : hasTranscript
      ? 'transcript_and_caption'
      : 'caption_only';
  const mediaFallbackReason = resolvedMedia?.mediaFallbackReason ?? null;

  let mechanics: DissectedViralPatternMechanics | null = null;
  let observedDurationSec: number | null = null;
  let observedTranscript = '';
  let skipReason = 'llm_dissection_failed';

  try {
    if (options.dissectItemFn) {
      const rawMechanics = await options.dissectItemFn({
        item: nextItem,
        nicheLabel: selectedJob.niche_label,
        transcript,
        caption,
        analysisSource,
      });
      const validated = validateDissectedPattern(rawMechanics);
      if (validated.valid && validated.mechanics) {
        mechanics = validated.mechanics;
      } else {
        skipReason = validated.skipReason || 'validation_gate_rejected';
      }
    } else {
      const detailed = await runLlmDissectionDetailedForItem({
        item: nextItem,
        nicheLabel: selectedJob.niche_label,
        transcript,
        caption,
        analysisSource,
        media: resolvedMedia,
        executeFn: options.executeFn,
        filesApiClient: options.filesApiClient,
      });
      if (detailed.mechanics) {
        mechanics = detailed.mechanics;
        observedDurationSec = toNullablePositiveInt(detailed.observedDurationSec);
        observedTranscript = typeof detailed.observedTranscript === 'string' ? detailed.observedTranscript.trim() : '';
      } else {
        skipReason = detailed.skipReason || 'llm_dissection_failed';
      }
    }
  } catch (err) {
    skipReason = err instanceof Error ? `dissect_error_${err.message.slice(0, 60)}` : 'dissect_error';
  } finally {
    // Release downloaded MP4/thumbnail buffers immediately so memory stays flat across 30-video runs
    if (resolvedMedia) {
      resolvedMedia.videoBuffer = null;
      resolvedMedia.thumbnailBuffer = null;
    }
  }

  const doneNow = new Date().toISOString();

  if (!mechanics) {
    const { error: skipErr } = await supabase
      .from('niche_learning_items')
      .update({
        status: 'skipped',
        skip_reason: skipReason,
        raw_transcript: transcript || null,
        analysis_source: analysisSource,
        analyzed_at: doneNow,
      })
      .eq('id', nextItem.id);
    if (skipErr) {
      console.warn('[nicheLearner] Failed updating skipped dissection item:', skipErr.message);
    }

    await supabase
      .from('niche_learning_jobs')
      .update({
        skipped_videos: (selectedJob.skipped_videos || 0) + 1,
        current_step: `Skipped ${handleDisplay} (${skipReason}) · ${selectedJob.completed_videos}/${target} done`,
        updated_at: doneNow,
      })
      .eq('id', selectedJob.id);

    return { processed: true, jobId: selectedJob.id, itemId: nextItem.id, outcome: `skipped:${skipReason}` };
  }

  const finalDurationSec =
    toNullablePositiveInt(nextItem.duration_sec) ??
    toNullablePositiveInt(resolvedMedia?.resolvedDurationSec) ??
    observedDurationSec;
  const finalTranscript = (transcript || observedTranscript || '').trim();
  const itemWithResolvedDuration: Record<string, unknown> = {
    ...(nextItem as unknown as Record<string, unknown>),
    duration_sec: finalDurationSec,
  };

  mechanics = ensureGroundedDissectionMechanics(mechanics, {
    caption,
    transcript: finalTranscript,
  });

  // Write into global 60-day `public.viral_patterns` cache via explicit lookup -> update/insert
  const itemPillarNiche =
    String(nextItem.pillar_niche || nextItem.niche_tag || selectedJob.niche_label).trim() ||
    selectedJob.niche_label;
  const itemPillarTags = buildNicheSearchQueriesAndTags(itemPillarNiche).nicheTags;
  const jobTags =
    Array.isArray(selectedJob.niche_tags) && selectedJob.niche_tags.length > 0
      ? selectedJob.niche_tags
      : buildNicheSearchQueriesAndTags(selectedJob.niche_label).nicheTags;
  const nicheTagsForGlobal = Array.from(new Set([...itemPillarTags, ...jobTags])).slice(0, 24);

  const globalPatternWrite = await upsertGlobalViralPatternFromDissection({
    supabase,
    item: itemWithResolvedDuration,
    nicheLabel: itemPillarNiche,
    nicheTags: nicheTagsForGlobal,
    mechanics,
    transcript: finalTranscript,
    caption,
    analysisSource,
    mediaFallbackReason,
    analyzedAtIso: doneNow,
  });
  const patternId = globalPatternWrite.patternId;
  const cacheWriteError = globalPatternWrite.error;

  const itemCompletionPayload: Record<string, unknown> = {
    status: 'completed',
    pattern_id: patternId,
    from_cache: false,
    analysis_source: analysisSource,
    ...(mediaFallbackReason ? { media_fallback_reason: nonEmptyText(mediaFallbackReason, '', 120) } : {}),
    skip_reason: null,
    duration_sec: finalDurationSec,
    raw_transcript: finalTranscript || null,
    raw_caption: caption || null,
    ...flattenMechanicsForItemDb(mechanics),
    analyzed_at: doneNow,
  };

  const { error: itemDoneErr } = await runNicheItemWriteWithSkeletonFallback(
    itemCompletionPayload,
    async (resolvedPayload) =>
      supabase
        .from('niche_learning_items')
        .update(resolvedPayload)
        .eq('id', nextItem.id)
  );

  if (itemDoneErr) {
    console.error('[nicheLearner] Failed updating completed niche_learning_items row:', formatPostgresErrorDetails(itemDoneErr));
    await supabase
      .from('niche_learning_jobs')
      .update({
        last_error: `Item save failed: ${itemDoneErr.message}`,
        updated_at: doneNow,
      })
      .eq('id', selectedJob.id);
    return { processed: true, jobId: selectedJob.id, itemId: nextItem.id, outcome: 'item_save_error' };
  }

  const newCompletedCount = (selectedJob.completed_videos || 0) + 1;
  const cacheWarningText = cacheWriteError
    ? `viral_patterns cache warning (${handleDisplay}): ${cacheWriteError}`.slice(0, 500)
    : null;
  await supabase
    .from('niche_learning_jobs')
    .update({
      completed_videos: newCompletedCount,
      current_step: cacheWarningText
        ? `Completed ${newCompletedCount}/${target}${cachedDisplay} (cache warning): ${handleDisplay}${outlierDisplay}`
        : `Completed ${newCompletedCount}/${target}${cachedDisplay}: ${handleDisplay}${outlierDisplay}`,
      last_error: cacheWarningText,
      updated_at: doneNow,
    })
    .eq('id', selectedJob.id);

  // Trigger playbook synthesis immediately upon reaching target_videos
  if (newCompletedCount >= target) {
    await synthesizeUserNichePlaybook(selectedJob.id, { supabaseClient: supabase });
    if (cacheWarningText) {
      await supabase
        .from('niche_learning_jobs')
        .update({ last_error: cacheWarningText, updated_at: new Date().toISOString() })
        .eq('id', selectedJob.id);
    }
    return { processed: true, jobId: selectedJob.id, itemId: nextItem.id, outcome: 'completed_and_synthesized' };
  }

  return { processed: true, jobId: selectedJob.id, itemId: nextItem.id, outcome: 'completed' };
}

/**
 * Starts the single global in-process paced Niche Auto-Learner worker.
 * Safe to call once at server boot; recovers stuck `analyzing` items first.
 */
export function startNicheLearnerWorker(): void {
  if (workerIntervalHandle) return;
  const intervalMs = Math.max(
    10_000,
    Number(process.env.NICHE_LEARNER_INTERVAL_MS) || DEFAULT_NICHE_LEARNER_INTERVAL_MS
  );

  // Startup recovery: reset interrupted `analyzing` items & empty active jobs, then immediately tick once,
  // and backfill any completed jobs missing global `viral_patterns` links without external API calls.
  void recoverStuckAnalyzingItems()
    .then((recoveredCount) => {
      if (recoveredCount > 0) {
        triggerImmediateNicheLearnerTick();
      }
    })
    .catch(() => {})
    .finally(() => {
      void healCompletedJobsMissingViralPatterns({ limitJobs: 10 }).catch(() => {});
    });

  workerIntervalHandle = setInterval(() => {
    if (workerTickInFlight) return;
    workerTickInFlight = true;
    void runSingleNicheLearnerTick()
      .catch((err) => {
        console.warn('[nicheLearner] Worker tick error:', err);
      })
      .finally(() => {
        workerTickInFlight = false;
      });
  }, intervalMs);

  // Don't block graceful Node shutdown
  if (typeof workerIntervalHandle.unref === 'function') {
    workerIntervalHandle.unref();
  }

  console.log(`[nicheLearner] Single-loop paced worker started (interval=${intervalMs}ms).`);
}

export function stopNicheLearnerWorker(): void {
  if (workerIntervalHandle) {
    clearInterval(workerIntervalHandle);
    workerIntervalHandle = null;
  }
}

/**
 * User-authenticated router (`/api/niche-learning`) for automatic non-blocking job triggers
 * on onboarding completion, Creator DNA niche saves, and new profile creation.
 */
export function createUserNicheLearningRouter(overrideClient?: SupabaseClient | null): Router {
  const router = Router();

  router.post('/enqueue', requireVerifiedUserOrGuest, async (req: AuthRequest, res: Response) => {
    try {
      const actor = req.verifiedActor;
      if (!actor || actor.kind !== 'supabase' || !actor.uid) {
        // Guests do not persist background Supabase learning jobs — return non-blocking 200 noop
        return res.json({ ok: true, skipped: true, reason: 'guest_session' });
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const profileId = String(body.profileId || 'profile-primary').trim().slice(0, 120);
      const creatorDnaRaw =
        body.creatorDna && typeof body.creatorDna === 'object'
          ? (body.creatorDna as Record<string, unknown>)
          : {};
      const niche = String(creatorDnaRaw.niche || body.nicheLabel || '').trim();
      if (!niche) {
        return res.json({ ok: true, skipped: true, reason: 'empty_niche' });
      }

      const secondaryNichesRaw = Array.isArray(creatorDnaRaw.secondaryNiches)
        ? creatorDnaRaw.secondaryNiches
        : Array.isArray(body.secondaryNiches)
          ? body.secondaryNiches
          : [];
      const nicheAllocationModeRaw =
        creatorDnaRaw.nicheAllocationMode ?? body.nicheAllocationMode;

      const dnaSnapshot: NicheLearnerCreatorDnaSnapshot = {
        niche,
        secondaryNiches: sanitizeSecondaryNiches(secondaryNichesRaw, niche),
        nicheAllocationMode: normalizeNicheAllocationMode(nicheAllocationModeRaw),
        targetAudience: typeof creatorDnaRaw.targetAudience === 'string' ? creatorDnaRaw.targetAudience : '',
        coreOffer: typeof creatorDnaRaw.coreOffer === 'string' ? creatorDnaRaw.coreOffer : '',
        brandVoices: Array.isArray(creatorDnaRaw.brandVoices)
          ? creatorDnaRaw.brandVoices.map(String)
          : [],
        toneOfVoice: typeof creatorDnaRaw.toneOfVoice === 'string' ? creatorDnaRaw.toneOfVoice : '',
        cameraGear: typeof creatorDnaRaw.cameraGear === 'string' ? creatorDnaRaw.cameraGear : '',
        editingSoftware:
          typeof creatorDnaRaw.editingSoftware === 'string' ? creatorDnaRaw.editingSoftware : '',
        speakingPaceWpm:
          typeof creatorDnaRaw.speakingPaceWpm === 'number' ? creatorDnaRaw.speakingPaceWpm : 150,
        tabooWords: Array.isArray(creatorDnaRaw.tabooWords)
          ? creatorDnaRaw.tabooWords.map(String)
          : [],
        contentOutputLanguage:
          typeof creatorDnaRaw.contentOutputLanguage === 'string'
            ? creatorDnaRaw.contentOutputLanguage
            : 'English',
        provenWinners: Array.isArray(creatorDnaRaw.provenWinners)
          ? (creatorDnaRaw.provenWinners as PersonalWinnerRecord[])
          : [],
      };

      const result = await enqueueNicheLearningJob(actor.uid, profileId, dnaSnapshot, {
        userEmail: actor.email || null,
        forceRefresh: false,
        triggeredBy: 'onboarding_or_dna',
        supabaseClient: overrideClient,
      });

      if (result.ok && result.deduplicated && result.job && (result.job.status === 'running' || result.job.status === 'queued')) {
        triggerImmediateNicheLearnerTick(overrideClient);
      }

      return res.status(result.created ? 202 : 200).json(result);
    } catch (err) {
      console.warn('[nicheLearner] /api/niche-learning/enqueue error:', err);
      return res.status(500).json({ ok: false, error: 'Failed to enqueue niche learning job.' });
    }
  });

  const handleUserNicheLearningStatus = async (req: AuthRequest, res: Response) => {
    try {
      const actor = req.verifiedActor;
      if (!actor || actor.kind !== 'supabase' || !actor.uid) {
        return res.json({
          ok: true,
          status: 'idle',
          authenticated: false,
          summary: {
            activeRunningJobs: 0,
            totalJobs: 0,
            completedJobs: 0,
          },
          jobs: [],
        });
      }

      const supabase = getServiceSupabase(overrideClient);
      if (!supabase) {
        return res.json({
          ok: true,
          status: 'idle',
          authenticated: true,
          supabaseConfigured: false,
          summary: {
            activeRunningJobs: 0,
            totalJobs: 0,
            completedJobs: 0,
          },
          jobs: [],
        });
      }

      const profileId =
        typeof req.query.profileId === 'string' && req.query.profileId.trim()
          ? req.query.profileId.trim().slice(0, 120)
          : '';

      let query = supabase
        .from('niche_learning_jobs')
        .select('*')
        .eq('user_id', actor.uid)
        .order('created_at', { ascending: false })
        .limit(25);

      if (profileId) {
        query = query.eq('profile_id', profileId);
      }

      const { data, error } = await query;
      if (error) {
        console.warn('[nicheLearner] GET /api/niche-learning/status query error:', error.message);
        return res.status(500).json({ ok: false, error: 'Could not load niche learning status.' });
      }

      const jobs = ((data || []) as Record<string, unknown>[])
        .map((row) => normalizeJobForClient(row))
        .filter(Boolean) as NicheLearningJobRow[];

      const activeRunningJobs = jobs.filter(
        (j) => j.status === 'running' || j.status === 'queued'
      ).length;
      const completedJobs = jobs.filter((j) => j.status === 'completed').length;
      const status =
        activeRunningJobs > 0
          ? 'running'
          : completedJobs > 0
            ? 'completed'
            : jobs.length > 0
              ? jobs[0].status
              : 'idle';

      return res.json({
        ok: true,
        status,
        authenticated: true,
        supabaseConfigured: true,
        summary: {
          activeRunningJobs,
          totalJobs: jobs.length,
          completedJobs,
        },
        jobs,
      });
    } catch (err) {
      console.warn('[nicheLearner] /api/niche-learning/status error:', err);
      return res.status(500).json({ ok: false, error: 'Could not load niche learning status.' });
    }
  };

  router.get('/status', requireVerifiedUserOrGuest, handleUserNicheLearningStatus);
  router.get('/jobs', requireVerifiedUserOrGuest, handleUserNicheLearningStatus);

  return router;
}

/**
 * Strictly gated Admin Developer Mode router (`/api/admin/niche-learning`).
 * Every route requires a verified Supabase JWT whose email matches `ADMIN_EMAILS`
 * (defaulting to `aiorevenco@gmail.com`). Returns 401/403 for any non-admin caller.
 */
export function createAdminNicheLearningRouter(overrideClient?: SupabaseClient | null): Router {
  const router = Router();
  router.use(requireAdminAuth);

  // 1. List all niche_learning_jobs + global summary metrics
  router.get('/jobs', async (_req: AuthRequest, res: Response) => {
    try {
      const supabase = getServiceSupabase(overrideClient);
      if (!supabase) {
        return res.json({
          ok: true,
          supabaseConfigured: false,
          summary: {
            totalGlobalPatterns: 0,
            activeRunningJobs: 0,
            completedPlaybooks: 0,
          },
          jobs: [],
        });
      }

      const [jobsRes, globalCountRes, playbooksCountRes] = await Promise.all([
        supabase
          .from('niche_learning_jobs')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(60),
        supabase
          .from('viral_patterns')
          .select('id', { count: 'exact', head: true })
          .eq('scope', 'global')
          .eq('is_active', true),
        supabase
          .from('user_niche_playbooks')
          .select('id', { count: 'exact', head: true }),
      ]);

      const jobs = ((jobsRes.data || []) as Record<string, unknown>[])
        .map((j) => normalizeJobForClient(j))
        .filter(Boolean) as NicheLearningJobRow[];
      const activeRunningJobs = jobs.filter(
        (j) => j.status === 'running' || j.status === 'queued'
      ).length;

      return res.json({
        ok: true,
        supabaseConfigured: true,
        summary: {
          totalGlobalPatterns: globalCountRes.count ?? 0,
          activeRunningJobs,
          completedPlaybooks: playbooksCountRes.count ?? 0,
        },
        jobs,
      });
    } catch (err) {
      console.error('[admin/niche-learning] GET /jobs error:', err);
      return res.status(500).json({ ok: false, error: 'Could not load niche learning jobs.' });
    }
  });

  // 2. Inspect a single job, ALL its items, and its synthesized playbook
  router.get('/jobs/:jobId', async (req: AuthRequest, res: Response) => {
    try {
      const supabase = getServiceSupabase(overrideClient);
      const jobId = String(req.params.jobId || '').trim();
      if (!supabase || !jobId) {
        return res.status(404).json({ ok: false, error: 'Job not found.' });
      }

      const { data: job, error: jobErr } = await supabase
        .from('niche_learning_jobs')
        .select('*')
        .eq('id', jobId)
        .single();

      if (jobErr || !job) {
        return res.status(404).json({ ok: false, error: 'Job not found.' });
      }

      const typedJob = normalizeJobForClient(job as Record<string, unknown>)!;

      const [itemsRes, playbookRes] = await Promise.all([
        supabase
          .from('niche_learning_items')
          .select('*')
          .eq('job_id', jobId)
          .order('analyzed_at', { ascending: false, nullsFirst: false })
          .order('created_at', { ascending: false })
          .limit(120),
        supabase
          .from('user_niche_playbooks')
          .select('*')
          .eq('user_id', typedJob.user_id)
          .eq('profile_id', typedJob.profile_id)
          .maybeSingle(),
      ]);

      if (itemsRes.error) {
        console.warn('[admin/niche-learning] GET /jobs/:jobId items query error:', itemsRes.error.message);
      }

      const rawItems = (itemsRes.data || []) as Record<string, unknown>[];
      const patternIdsNeedingTitle = Array.from(
        new Set(
          rawItems
            .filter(
              (item) =>
                item.pattern_id &&
                isMeaninglessOrUnverifiedText(item.skeleton_title)
            )
            .map((item) => String(item.pattern_id || '').trim())
            .filter(Boolean)
        )
      );

      const patternTitleById = new Map<string, string>();
      if (patternIdsNeedingTitle.length > 0) {
        const { data: linkedPatterns } = await supabase
          .from('viral_patterns')
          .select('id, skeleton_title')
          .in('id', patternIdsNeedingTitle);
        if (Array.isArray(linkedPatterns)) {
          for (const lp of linkedPatterns as Array<{ id?: string; skeleton_title?: unknown }>) {
            if (lp?.id && typeof lp.skeleton_title === 'string' && !isMeaninglessOrUnverifiedText(lp.skeleton_title)) {
              patternTitleById.set(String(lp.id), lp.skeleton_title);
            }
          }
        }
      }

      const safeItems = rawItems.map((item) => {
        const linkedTitle =
          item.pattern_id && isMeaninglessOrUnverifiedText(item.skeleton_title)
            ? patternTitleById.get(String(item.pattern_id))
            : undefined;
        return normalizeItemForClient(
          linkedTitle ? { ...item, skeleton_title: linkedTitle } : item
        );
      });

      return res.json({
        ok: true,
        job: typedJob,
        items: safeItems,
        playbook: normalizePlaybookForClient(playbookRes.data as Record<string, unknown> | null),
      });
    } catch (err) {
      console.error('[admin/niche-learning] GET /jobs/:jobId error:', err);
      return res.status(500).json({ ok: false, error: 'Could not inspect job.' });
    }
  });

  // 3. Control a job: pause | resume | re_synthesize | run_now | delete
  router.post('/jobs/:jobId/control', async (req: AuthRequest, res: Response) => {
    try {
      const supabase = getServiceSupabase(overrideClient);
      const jobId = String(req.params.jobId || '').trim();
      const action = String((req.body as Record<string, unknown>)?.action || '').trim();

      if (!supabase || !jobId) {
        return res.status(404).json({ ok: false, error: 'Job not found.' });
      }
      if (!['pause', 'resume', 're_synthesize', 'run_now', 'delete'].includes(action)) {
        return res.status(400).json({
          ok: false,
          error: 'Invalid action. Use pause, resume, re_synthesize, run_now, or delete.',
        });
      }

      const nowIso = new Date().toISOString();
      if (action === 'pause') {
        const { data, error } = await supabase
          .from('niche_learning_jobs')
          .update({
            status: 'paused',
            current_step: 'Paused by admin',
            updated_at: nowIso,
          })
          .eq('id', jobId)
          .select('*')
          .single();
        if (error) return res.status(404).json({ ok: false, error: 'Job not found.' });
        return res.json({ ok: true, job: normalizeJobForClient(data as Record<string, unknown>) });
      }

      if (action === 'resume') {
        const { data, error } = await supabase
          .from('niche_learning_jobs')
          .update({
            status: 'running',
            current_step: 'Resumed by admin — starting worker tick...',
            last_error: null,
            finished_at: null,
            updated_at: nowIso,
          })
          .eq('id', jobId)
          .select('*')
          .single();
        if (error) return res.status(404).json({ ok: false, error: 'Job not found.' });
        triggerImmediateNicheLearnerTick(overrideClient, jobId);
        return res.json({ ok: true, job: normalizeJobForClient(data as Record<string, unknown>) });
      }

      if (action === 'run_now') {
        const { data: existingJob, error: fetchErr } = await supabase
          .from('niche_learning_jobs')
          .select('*')
          .eq('id', jobId)
          .single();
        if (fetchErr || !existingJob) {
          return res.status(404).json({ ok: false, error: 'Job not found.' });
        }

        const typed = existingJob as NicheLearningJobRow;
        const { count: jobItemsCountVal, data: jobItems } = await supabase
          .from('niche_learning_items')
          .select('*', { count: 'exact', head: true })
          .eq('job_id', jobId);
        const existingItemsCount =
          typeof jobItemsCountVal === 'number'
            ? jobItemsCountVal
            : Array.isArray(jobItems)
              ? jobItems.length
              : 0;
        const hasItems = existingItemsCount > 0;

        const { data: updatedRow, error: updErr } = await supabase
          .from('niche_learning_jobs')
          .update({
            status: 'running',
            current_step: hasItems
              ? 'Running immediate worker tick...'
              : 'Discovering candidate videos...',
            last_error: null,
            finished_at: null,
            updated_at: nowIso,
          })
          .eq('id', jobId)
          .select('*')
          .single();
        if (updErr) {
          return res.status(500).json({ ok: false, error: updErr.message });
        }

        if (!hasItems && !discoveryInFlightJobIds.has(jobId)) {
          const normalizedTyped = normalizeJobForClient(typed as unknown as Record<string, unknown>)!;
          const { normalizedLabel, nicheTags, searchQueries } =
            buildNicheSearchQueriesAndTags(normalizedTyped.niche_label);
          const dnaSnap = (normalizedTyped.creator_dna_snapshot || {}) as Record<string, unknown>;
          const runSecondaryNiches = sanitizeSecondaryNiches(
            normalizedTyped.secondary_niches ?? dnaSnap.secondaryNiches,
            normalizedLabel
          );
          const runAllocationMode = normalizeNicheAllocationMode(
            normalizedTyped.niche_allocation_mode ?? dnaSnap.nicheAllocationMode
          );
          void runDiscoveryAndFirstTick(jobId, {
            userId: normalizedTyped.user_id,
            profileId: normalizedTyped.profile_id,
            normalizedLabel,
            nicheTags:
              Array.isArray(normalizedTyped.niche_tags) && normalizedTyped.niche_tags.length > 0
                ? normalizedTyped.niche_tags
                : nicheTags,
            searchQueries:
              Array.isArray(normalizedTyped.search_queries) && normalizedTyped.search_queries.length > 0
                ? normalizedTyped.search_queries
                : searchQueries,
            secondaryNiches: runSecondaryNiches,
            nicheAllocationMode: runAllocationMode,
            nicheQuotas: Array.isArray(normalizedTyped.niche_quotas)
              ? normalizedTyped.niche_quotas
              : undefined,
            targetVideos: normalizedTyped.target_videos || DEFAULT_NICHE_LEARNER_TARGET_VIDEOS,
            forceRefresh: false,
            creatorDna: {
              niche: normalizedLabel,
              secondaryNiches: runSecondaryNiches,
              nicheAllocationMode: runAllocationMode,
              targetAudience:
                typeof dnaSnap.targetAudience === 'string' ? dnaSnap.targetAudience : '',
              coreOffer: typeof dnaSnap.coreOffer === 'string' ? dnaSnap.coreOffer : '',
              toneOfVoice: typeof dnaSnap.toneOfVoice === 'string' ? dnaSnap.toneOfVoice : '',
              cameraGear: typeof dnaSnap.cameraGear === 'string' ? dnaSnap.cameraGear : '',
              editingSoftware:
                typeof dnaSnap.editingSoftware === 'string' ? dnaSnap.editingSoftware : '',
              speakingPaceWpm:
                typeof dnaSnap.speakingPaceWpm === 'number' ? dnaSnap.speakingPaceWpm : 150,
              tabooWords: Array.isArray(dnaSnap.tabooWords)
                ? dnaSnap.tabooWords.map(String)
                : [],
              contentOutputLanguage:
                typeof dnaSnap.contentOutputLanguage === 'string'
                  ? dnaSnap.contentOutputLanguage
                  : 'English',
            },
            supabaseClient: overrideClient,
          }).catch((err) => {
            console.warn('[admin/niche-learning] run_now discovery error:', err);
          });
        } else {
          triggerImmediateNicheLearnerTick(overrideClient, jobId);
        }

        return res.json({
          ok: true,
          job: normalizeJobForClient(updatedRow as Record<string, unknown>),
        });
      }

      if (action === 'delete') {
        discoveryInFlightJobIds.delete(jobId);
        const { error: delItemsErr } = await supabase
          .from('niche_learning_items')
          .delete()
          .eq('job_id', jobId);
        if (delItemsErr) {
          console.warn('[admin/niche-learning] Delete job items warning:', delItemsErr.message);
        }

        const { data: deletedRows, error: delJobErr } = await supabase
          .from('niche_learning_jobs')
          .delete()
          .eq('id', jobId)
          .select('id');
        if (delJobErr) {
          return res.status(500).json({ ok: false, error: delJobErr.message });
        }
        if (!Array.isArray(deletedRows) || deletedRows.length === 0) {
          return res.status(404).json({ ok: false, error: 'Job not found.' });
        }
        return res.json({ ok: true, deleted: true, jobId });
      }

      // re_synthesize: auto-heal any completed >= 25K items missing pattern_id before synthesizing playbook
      const healSummary = await healMissingViralPatternsForJob(jobId, {
        supabaseClient: supabase,
      });
      const playbook = await synthesizeUserNichePlaybook(jobId, { supabaseClient: supabase });
      if (healSummary.failedCount > 0 && healSummary.lastError) {
        await supabase
          .from('niche_learning_jobs')
          .update({
            last_error: `viral_patterns auto-heal warning (${healSummary.failedCount} failed, ${healSummary.healedCount} healed): ${healSummary.lastError}`.slice(
              0,
              500
            ),
            updated_at: new Date().toISOString(),
          })
          .eq('id', jobId);
      }
      const { data: refreshedJob } = await supabase
        .from('niche_learning_jobs')
        .select('*')
        .eq('id', jobId)
        .single();
      return res.json({
        ok: true,
        job: normalizeJobForClient(refreshedJob as Record<string, unknown> | null),
        playbook,
        healSummary,
      });
    } catch (err) {
      console.error('[admin/niche-learning] POST /jobs/:jobId/control error:', err);
      return res.status(500).json({ ok: false, error: 'Failed to control job.' });
    }
  });

  // 4. Control a single video item: exclude | restore | reanalyze
  router.post('/items/:itemId/control', async (req: AuthRequest, res: Response) => {
    try {
      const supabase = getServiceSupabase(overrideClient);
      const itemId = String(req.params.itemId || '').trim();
      const action = String((req.body as Record<string, unknown>)?.action || '').trim();

      if (!supabase || !itemId) {
        return res.status(404).json({ ok: false, error: 'Item not found.' });
      }
      if (!['exclude', 'restore', 'reanalyze'].includes(action)) {
        return res.status(400).json({ ok: false, error: 'Invalid action. Use exclude, restore, or reanalyze.' });
      }

      const { data: existingItem, error: fetchErr } = await supabase
        .from('niche_learning_items')
        .select('*')
        .eq('id', itemId)
        .single();
      if (fetchErr || !existingItem) {
        return res.status(404).json({ ok: false, error: 'Item not found.' });
      }

      const typedItem = existingItem as NicheLearningItemRow;
      const previousItemStatus = String(typedItem.status || '').trim();
      const nowIso = new Date().toISOString();

      if (action === 'exclude') {
        const { data: updated, error: updErr } = await supabase
          .from('niche_learning_items')
          .update({
            status: 'excluded_by_admin',
          })
          .eq('id', itemId)
          .select('*')
          .single();
        if (updErr) return res.status(500).json({ ok: false, error: updErr.message });
        return res.json({ ok: true, item: updated ? normalizeItemForClient(updated as Record<string, unknown>) : null });
      }

      if (action === 'restore') {
        const hasMechanics = Boolean(extractMechanicsFromItemRow(typedItem));
        const restoredStatus = hasMechanics ? 'completed' : 'queued';
        const { data: updated, error: updErr } = await supabase
          .from('niche_learning_items')
          .update({
            status: restoredStatus,
          })
          .eq('id', itemId)
          .select('*')
          .single();
        if (updErr) return res.status(500).json({ ok: false, error: updErr.message });
        return res.json({ ok: true, item: updated ? normalizeItemForClient(updated as Record<string, unknown>) : null });
      }

      // reanalyze: reset item to queued with from_cache = false so immediate tick runs fresh multimodal dissection
      const { data: updated, error: updErr } = await supabase
        .from('niche_learning_items')
        .update({
          status: 'queued',
          from_cache: false,
          analysis_source: null,
          skip_reason: null,
          analyzed_at: null,
        })
        .eq('id', itemId)
        .select('*')
        .single();
      if (updErr) return res.status(500).json({ ok: false, error: updErr.message });

      // Adjust parent job counters (so completed jobs don't short-circuit at `completed_videos >= target`)
      // and run this exact item immediately via `triggerImmediateNicheLearnerTick`.
      const { data: parentJob } = await supabase
        .from('niche_learning_jobs')
        .select('id, completed_videos, skipped_videos, target_videos, status')
        .eq('id', typedItem.job_id)
        .maybeSingle();

      const parentJobUpdate: Record<string, unknown> = {
        status: 'running',
        current_step: `Re-analyzing ${typedItem.creator_handle ? `@${stripLeadingAt(typedItem.creator_handle)}` : 'item'} (multimodal)...`,
        last_error: null,
        finished_at: null,
        updated_at: nowIso,
      };
      if (parentJob && typeof parentJob === 'object') {
        const prevCompleted = Math.max(0, Number((parentJob as Record<string, unknown>).completed_videos || 0));
        const prevSkipped = Math.max(0, Number((parentJob as Record<string, unknown>).skipped_videos || 0));
        if (previousItemStatus === 'completed' && prevCompleted > 0) {
          parentJobUpdate.completed_videos = prevCompleted - 1;
        } else if (previousItemStatus === 'skipped' && prevSkipped > 0) {
          parentJobUpdate.skipped_videos = prevSkipped - 1;
        }
      }

      await supabase
        .from('niche_learning_jobs')
        .update(parentJobUpdate)
        .eq('id', typedItem.job_id);

      triggerImmediateNicheLearnerTick(overrideClient, typedItem.job_id, itemId);

      return res.json({ ok: true, item: updated ? normalizeItemForClient(updated as Record<string, unknown>) : null });
    } catch (err) {
      console.error('[admin/niche-learning] POST /items/:itemId/control error:', err);
      return res.status(500).json({ ok: false, error: 'Failed to update learning item.' });
    }
  });

  // 5. Manually trigger a 30-video niche learning job (returns 202 immediately; discovery runs async)
  router.post('/trigger', async (req: AuthRequest, res: Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const nicheLabel = String(body.nicheLabel || '').trim();
      if (!nicheLabel) {
        return res.status(400).json({ ok: false, error: 'nicheLabel is required.' });
      }

      const targetUserId = String(body.userId || req.user?.uid || '').trim();
      if (!targetUserId) {
        return res.status(400).json({ ok: false, error: 'Authenticated userId is required.' });
      }
      const targetProfileId = String(body.profileId || 'profile-primary').trim() || 'profile-primary';
      const forceRefresh = body.forceRefresh === true;

      const secondaryNiches = sanitizeSecondaryNiches(body.secondaryNiches, nicheLabel);
      const nicheAllocationMode = normalizeNicheAllocationMode(body.nicheAllocationMode);

      const result = await enqueueNicheLearningJob(
        targetUserId,
        targetProfileId,
        {
          niche: nicheLabel,
          secondaryNiches,
          nicheAllocationMode,
        },
        {
          forceRefresh,
          userEmail: req.user?.email || null,
          triggeredBy: 'admin_manual',
          supabaseClient: overrideClient,
        }
      );

      if (!result.ok || !result.job) {
        return res.status(400).json({
          ...result,
          error: result.reason || 'Could not start niche learning job.',
        });
      }

      if (result.deduplicated && (result.job.status === 'running' || result.job.status === 'queued')) {
        triggerImmediateNicheLearnerTick(overrideClient);
      }

      return res.status(result.created ? 202 : 200).json(result);
    } catch (err) {
      console.error('[admin/niche-learning] POST /trigger error:', err);
      return res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to trigger niche learning job.',
      });
    }
  });

  return router;
}

export interface TrainBrainFromReelParams {
  userId: string;
  profileId: string;
  shortcode?: string | null;
  url?: string | null;
  platform?: string | null;
  caption?: string | null;
  transcript?: string | null;
  views?: number | null;
  likes?: number | null;
  comments?: number | null;
  durationSec?: number | null;
  creatorHandle?: string | null;
  thumbnailUrl?: string | null;
  videoUrlHint?: string | null;
  pillarNiche?: string | null;
  primaryNiche?: string | null;
  vaultReelId?: string | null;
  globalReelId?: string | null;
  supabaseClient?: SupabaseClient | null;
  /** Optional test hooks for deterministic unit testing without live LLM/network calls. */
  dissectFn?: (args: {
    item: NicheLearningItemRow;
    nicheLabel: string;
    transcript: string;
    caption: string;
    analysisSource: NicheDissectionAnalysisSource;
  }) => Promise<DissectedViralPatternMechanics | null>;
  fetchTranscriptFn?: (url: string) => Promise<string>;
  resolveMediaFn?: typeof resolveReelMediaForDissection;
  executeFn?: typeof executeRoutedGenerateContent;
  filesApiClient?: GeminiFilesApiLike;
}

export interface TrainBrainFromReelResult {
  ok: boolean;
  patternId: string | null;
  shortcode: string;
  personalWinnersCount: number;
  alreadyTrained: boolean;
  analysisSource?: NicheDissectionAnalysisSource;
  error?: string;
}

function buildFallbackPersonalDissectionMechanics(params: {
  caption: string;
  transcript: string;
  creatorHandle: string;
  nicheLabel: string;
}): DissectedViralPatternMechanics {
  const leadSource = stripMarkdownPlainText(params.transcript || params.caption || '').trim();
  const leadSentence =
    leadSource.split(/[.!?\n]/).map((s) => s.trim()).find((s) => s.length >= 10) ||
    leadSource.slice(0, 120) ||
    `Saved creator reference (${params.nicheLabel})`;
  const title = leadSentence.slice(0, 140);
  const handleNote = params.creatorHandle ? `@${stripLeadingAt(params.creatorHandle)}` : 'creator reference';

  return {
    format_category: 'talking_head',
    format_subtype: 'talking_head',
    editing_style: 'quiet_minimalist',
    content_archetype: 'case_study',
    trend_or_style_tags: ['personal_trained', 'videoradar_reference'],
    goal: 'proven_personal_reference',
    hook_type: 'direct_statement',
    skeleton_title: title,
    hook_breakdown: {
      spoken_line_pattern: leadSentence.slice(0, 180),
      on_screen_text_pattern: title.slice(0, 72),
      visual_interrupt: 'unverified',
    },
    beats_json: [
      {
        beat: 1,
        time: '0:00–0:03',
        role: 'Hook',
        mechanic: leadSentence.slice(0, 160),
        visual_cue: 'unverified',
      },
      {
        beat: 2,
        time: '0:03–0:20',
        role: 'Core Proof',
        mechanic: `Deliver the main ${params.nicheLabel} takeaway inspired by ${handleNote}.`,
        visual_cue: 'unverified',
      },
      {
        beat: 3,
        time: '0:20–0:30',
        role: 'Payoff & CTA',
        mechanic: 'Close with a direct, save-worthy takeaway.',
        visual_cue: 'unverified',
      },
    ],
    retention_loops: ['Fast opening premise followed by concise proof beats'],
    payoff_timestamp: 'final third',
    spoken_delivery: {
      has_speech: Boolean(params.transcript),
      wpm: null,
      avg_sentence_words: null,
      tone: 'direct_creator_voice',
      cadence_notes: 'unverified',
    },
    audio_and_sfx: {
      music_vibe: 'unverified',
      sfx_cues: ['unverified'],
    },
    visual_packaging: {
      framing: 'unverified',
      camera_movement: 'unverified',
      broll_ratio: 'unverified',
      color_and_lighting: 'unverified',
      text_and_font_style: 'unverified',
    },
    cta_mechanic: {
      type: 'save_or_follow',
      timing: 'final 3s',
      loop_to_start: false,
      cta_pattern: 'Save this reference structure for your next shoot.',
    },
    why_it_worked: `Manually selected by creator into personal Creator Brain from ${handleNote}.`,
    how_to_adapt_to_any_niche: `Adapt the hook premise and beat cadence to your ${params.nicheLabel} audience.`,
    quality_score: 8,
  };
}

/**
 * Manually dissects a VideoRadar or Vault Reel and saves it directly into
 * `public.viral_patterns` with `scope = 'personal'` for `(userId, profileId)`.
 *
 * - Runs the same 3-tier multimodal video+audio dissection pipeline as the 30-video learner.
 * - Does NOT enforce the 25,000 global minimum view floor (manual creator choice).
 * - Uses deterministic 2-step lookup -> update/insert (NEVER `.upsert()` on partial unique index).
 * - Invalidates `server/creatorBrain.ts` cache immediately for `(userId, profileId)`.
 */
export async function trainBrainFromReel(
  params: TrainBrainFromReelParams
): Promise<TrainBrainFromReelResult> {
  const supabase = getServiceSupabase(params.supabaseClient);
  const cleanUserId = String(params.userId || '').trim();
  const cleanProfileId = String(params.profileId || 'profile-primary').trim() || 'profile-primary';

  if (!cleanUserId) {
    return {
      ok: false,
      patternId: null,
      shortcode: '',
      personalWinnersCount: 0,
      alreadyTrained: false,
      error: 'Verified userId is required.',
    };
  }
  if (!supabase) {
    return {
      ok: false,
      patternId: null,
      shortcode: '',
      personalWinnersCount: 0,
      alreadyTrained: false,
      error: 'Database service unavailable.',
    };
  }

  let shortcode = normalizeShortcodeForViralPattern(params.shortcode, params.url);
  let sourceUrl = typeof params.url === 'string' ? params.url.trim() : '';
  const platform = normalizeViralPatternPlatform(params.platform);
  let caption = stripMarkdownPlainText(typeof params.caption === 'string' ? params.caption : '');
  let transcript = typeof params.transcript === 'string' ? params.transcript.trim() : '';
  const rawViews = toNullableInt(params.views);
  let views = rawViews === null ? null : Math.max(0, rawViews);
  const rawLikes = toNullableInt(params.likes);
  let likes = rawLikes === null ? null : Math.max(0, rawLikes);
  const rawComments = toNullableInt(params.comments);
  let comments = rawComments === null ? null : Math.max(0, rawComments);
  let durationSec = toNullablePositiveInt(params.durationSec);
  let creatorHandle = typeof params.creatorHandle === 'string' ? stripLeadingAt(params.creatorHandle.trim()) : '';
  let thumbnailUrl = typeof params.thumbnailUrl === 'string' ? params.thumbnailUrl.trim() : null;
  let videoUrlHint = typeof params.videoUrlHint === 'string' ? params.videoUrlHint.trim() : null;

  // Hydrate missing fields from user_vault_reels (strictly scoped by user_id) if vaultReelId provided
  if (params.vaultReelId && (!shortcode || !caption || !transcript || !creatorHandle || !videoUrlHint || durationSec === null)) {
    try {
      const { data: vaultRow } = await supabase
        .from('user_vault_reels')
        .select('*')
        .eq('id', String(params.vaultReelId).trim())
        .eq('user_id', cleanUserId)
        .maybeSingle();
      if (vaultRow && typeof vaultRow === 'object') {
        const vr = vaultRow as Record<string, unknown>;
        if (!shortcode) {
          shortcode = normalizeShortcodeForViralPattern(vr.shortcode || vr.source_shortcode, vr.url || vr.reel_url);
        }
        if (!sourceUrl && typeof (vr.url || vr.reel_url) === 'string') {
          sourceUrl = String(vr.url || vr.reel_url).trim();
        }
        if (!caption && typeof vr.caption === 'string') {
          caption = stripMarkdownPlainText(vr.caption);
        }
        if (!transcript && typeof vr.transcript === 'string') {
          transcript = vr.transcript.trim();
        }
        if (views === null) views = toNullableInt(vr.views ?? vr.view_count);
        if (likes === null) likes = toNullableInt(vr.likes ?? vr.like_count);
        if (comments === null) comments = toNullableInt(vr.comments ?? vr.comment_count);
        if (durationSec === null) durationSec = toNullablePositiveInt(vr.duration_sec ?? vr.duration);
        if (!creatorHandle && typeof (vr.creator_handle || vr.owner_username) === 'string') {
          creatorHandle = stripLeadingAt(String(vr.creator_handle || vr.owner_username).trim());
        }
        if (!thumbnailUrl && typeof (vr.thumb_r2_url || vr.thumbnail_url) === 'string') {
          thumbnailUrl = String(vr.thumb_r2_url || vr.thumbnail_url).trim();
        }
        if (!videoUrlHint && typeof (vr.video_r2_url || vr.video_url) === 'string') {
          videoUrlHint = String(vr.video_r2_url || vr.video_url).trim();
        }
      }
    } catch {
      // Optional enrichment failure never blocks manual training
    }
  }

  // Hydrate missing fields from global_reels by id or shortcode
  if (
    (params.globalReelId || shortcode) &&
    (!caption || !transcript || views === null || !creatorHandle || !videoUrlHint || durationSec === null)
  ) {
    try {
      const baseQuery = supabase.from('global_reels').select('*');
      const { data: globalRow } = params.globalReelId
        ? await baseQuery.eq('id', String(params.globalReelId).trim()).maybeSingle()
        : await baseQuery.eq('shortcode', shortcode).maybeSingle();
      if (globalRow && typeof globalRow === 'object') {
        const gr = globalRow as Record<string, unknown>;
        if (!shortcode) {
          shortcode = normalizeShortcodeForViralPattern(gr.shortcode, gr.url || gr.permalink);
        }
        if (!sourceUrl && typeof (gr.url || gr.permalink) === 'string') {
          sourceUrl = String(gr.url || gr.permalink).trim();
        }
        if (!caption && typeof gr.caption === 'string') {
          caption = stripMarkdownPlainText(gr.caption);
        }
        if (!transcript && typeof gr.transcript === 'string') {
          transcript = gr.transcript.trim();
        }
        if (views === null) views = toNullableInt(gr.views ?? gr.play_count ?? gr.video_play_count);
        if (likes === null) likes = toNullableInt(gr.likes ?? gr.like_count);
        if (comments === null) comments = toNullableInt(gr.comments ?? gr.comment_count);
        if (durationSec === null) durationSec = toNullablePositiveInt(gr.duration_sec ?? gr.video_duration);
        if (!creatorHandle && typeof (gr.creator_handle || gr.username || gr.owner_username) === 'string') {
          creatorHandle = stripLeadingAt(String(gr.creator_handle || gr.username || gr.owner_username).trim());
        }
        if (!thumbnailUrl && typeof (gr.thumb_r2_url || gr.r2_thumbnail_url || gr.thumbnail_url) === 'string') {
          thumbnailUrl = String(gr.thumb_r2_url || gr.r2_thumbnail_url || gr.thumbnail_url).trim();
        }
        if (!videoUrlHint && typeof (gr.video_r2_url || gr.video_url) === 'string') {
          videoUrlHint = String(gr.video_r2_url || gr.video_url).trim();
        }
      }
    } catch {
      // Optional enrichment failure never blocks manual training
    }
  }

  if (!shortcode) {
    const hashSeed = sourceUrl || caption || creatorHandle || `${cleanProfileId}:${Date.now()}`;
    shortcode = `manual_${crypto.createHash('sha1').update(hashSeed).digest('hex').slice(0, 14)}`;
  }
  if (!sourceUrl) {
    sourceUrl = buildCanonicalReelPermalink(shortcode);
  }

  // Optional transcript lookup if missing and URL is present
  if (!transcript && sourceUrl) {
    try {
      const fetchedTranscript = params.fetchTranscriptFn
        ? await params.fetchTranscriptFn(sourceUrl)
        : await fetchReelTranscriptForLearning(sourceUrl, {
            shortcode,
            supabaseClient: supabase,
          });
      if (fetchedTranscript && fetchedTranscript.trim()) {
        transcript = fetchedTranscript.trim();
      }
    } catch {
      // Proceed with video/thumbnail/caption if transcript lookup fails
    }
  }

  const nicheLabel = nonEmptyText(
    params.pillarNiche || params.primaryNiche,
    'creator',
    120
  );
  const nicheMeta = buildNicheSearchQueriesAndTags(nicheLabel);
  const hasTranscript = hasGenuineSpokenTranscript({ transcript, caption: '' });

  // Resolve 3-tier multimodal media (Tier 1 MP4 -> Tier 2 Thumbnail -> Tier 3 Text)
  const shouldResolveMedia = !params.dissectFn || Boolean(params.resolveMediaFn);
  let resolvedMedia: ResolvedReelDissectionMedia | null = null;
  if (shouldResolveMedia) {
    const mediaResolver = params.resolveMediaFn || resolveReelMediaForDissection;
    resolvedMedia = await mediaResolver({
      shortcode,
      sourceUrl,
      thumbnailUrl,
      videoUrlHint,
      durationSec,
      hasTranscript,
      supabaseClient: supabase,
    });
    if (resolvedMedia.mediaFallbackReason) {
      console.warn('[nicheLearner] trainBrainFromReel multimodal media fallback:', {
        shortcode,
        analysisSource: resolvedMedia.analysisSource,
        reason: resolvedMedia.mediaFallbackReason,
      });
    }
    if (durationSec === null && resolvedMedia.resolvedDurationSec) {
      durationSec = resolvedMedia.resolvedDurationSec;
    }
  }

  const analysisSource: NicheDissectionAnalysisSource = resolvedMedia
    ? resolvedMedia.analysisSource
    : hasTranscript
      ? 'transcript_and_caption'
      : 'caption_only';
  const mediaFallbackReason = resolvedMedia?.mediaFallbackReason ?? null;

  const syntheticItem: NicheLearningItemRow = {
    id: `train_${shortcode}`,
    job_id: 'manual_train_brain',
    user_id: cleanUserId,
    profile_id: cleanProfileId,
    pattern_id: null,
    source_platform: platform,
    source_shortcode: shortcode,
    source_url: sourceUrl,
    creator_handle: creatorHandle || null,
    niche_tag: nicheLabel,
    pillar_niche: nicheLabel,
    thumbnail_url: thumbnailUrl,
    views,
    likes,
    comments,
    creator_median_views: 0,
    outlier_score: null,
    duration_sec: durationSec,
    status: 'analyzing',
    from_cache: false,
    analysis_source: analysisSource,
    skip_reason: null,
    raw_transcript: transcript || null,
    raw_caption: caption || null,
    quality_score: null,
    format_subtype: null,
    mechanics_json: null,
    analyzed_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  let mechanics: DissectedViralPatternMechanics | null = null;
  const hasMediaToInspect = Boolean(
    (resolvedMedia?.videoBuffer && resolvedMedia.videoBuffer.byteLength > 0) ||
      (resolvedMedia?.thumbnailBuffer && resolvedMedia.thumbnailBuffer.byteLength > 0)
  );
  if (hasMediaToInspect || hasTranscript || caption.length >= 20 || params.dissectFn) {
    try {
      if (params.dissectFn) {
        const rawMech = await params.dissectFn({
          item: syntheticItem,
          nicheLabel,
          transcript,
          caption,
          analysisSource,
        });
        const validated = validateDissectedPattern(rawMech);
        if (validated.valid && validated.mechanics) {
          mechanics = validated.mechanics;
        }
      } else {
        const detailed = await runLlmDissectionDetailedForItem({
          item: syntheticItem,
          nicheLabel,
          transcript,
          caption,
          analysisSource,
          media: resolvedMedia,
          executeFn: params.executeFn,
          filesApiClient: params.filesApiClient,
        });
        if (detailed.mechanics) {
          mechanics = detailed.mechanics;
          if (durationSec === null && detailed.observedDurationSec) {
            durationSec = toNullablePositiveInt(detailed.observedDurationSec);
          }
          if (!transcript && detailed.observedTranscript) {
            transcript = detailed.observedTranscript.trim();
          }
        }
      }
    } catch (err) {
      console.warn('[nicheLearner] trainBrainFromReel LLM dissection warning, using fallback:', err);
    } finally {
      if (resolvedMedia) {
        resolvedMedia.videoBuffer = null;
        resolvedMedia.thumbnailBuffer = null;
      }
    }
  } else if (resolvedMedia) {
    resolvedMedia.videoBuffer = null;
    resolvedMedia.thumbnailBuffer = null;
  }

  if (!mechanics) {
    mechanics = buildFallbackPersonalDissectionMechanics({
      caption,
      transcript,
      creatorHandle,
      nicheLabel,
    });
  }
  mechanics = ensureGroundedDissectionMechanics(mechanics, { caption, transcript });

  const nowIso = new Date().toISOString();
  const canonicalFormatCategory =
    normalizeVideoFormat(mechanics.format_category) ||
    normalizeVideoFormat(mechanics.format_subtype) ||
    'talking_head';
  const normalizedEditingStyle = normalizeEditingStyle(mechanics.editing_style);
  const normalizedContentArchetype = normalizeContentArchetype(mechanics.content_archetype);
  const trendTags = Array.from(
    new Set([
      'personal_trained',
      ...(Array.isArray(mechanics.trend_or_style_tags)
        ? mechanics.trend_or_style_tags
            .map((t) => nonEmptyText(t, '', 48).toLowerCase())
            .filter(Boolean)
        : []),
    ])
  ).slice(0, 5);

  const personalRow: Record<string, unknown> = {
    scope: 'personal',
    user_id: cleanUserId,
    profile_id: cleanProfileId,
    platform,
    source_shortcode: shortcode,
    source_url: sanitizeViralPatternMediaUrl(sourceUrl) || buildCanonicalReelPermalink(shortcode),
    creator_handle: creatorHandle || null,
    thumbnail_url: sanitizeViralPatternMediaUrl(
      buildProxiedInstagramThumbnailUrl(thumbnailUrl) || thumbnailUrl
    ),
    original_niche: nicheLabel,
    niche_tags: nicheMeta.nicheTags,
    views: views === null ? null : Math.max(0, views),
    likes: likes === null ? null : Math.max(0, likes),
    comments: comments === null ? null : Math.max(0, comments),
    creator_median_views: 0,
    outlier_score: null,
    duration_sec: durationSec,
    duration_bucket: computeDurationBucket(durationSec),
    analysis_source: analysisSource,
    ...(mediaFallbackReason ? { media_fallback_reason: nonEmptyText(mediaFallbackReason, '', 120) } : {}),
    format_category: canonicalFormatCategory,
    format_subtype: nonEmptyText(mechanics.format_subtype, canonicalFormatCategory, 60),
    editing_style: normalizedEditingStyle,
    content_archetype: normalizedContentArchetype,
    trend_or_style_tags: trendTags,
    goal: nonEmptyText(mechanics.goal, 'proven_personal_reference', 80),
    hook_type: nonEmptyText(mechanics.hook_type, 'curiosity_gap', 80),
    skeleton_title: nonEmptyText(mechanics.skeleton_title, 'Trained Personal Reel Pattern', 160),
    hook_breakdown: mechanics.hook_breakdown,
    beats_json: Array.isArray(mechanics.beats_json) ? mechanics.beats_json : [],
    retention_loops: Array.isArray(mechanics.retention_loops)
      ? mechanics.retention_loops.map((r) => nonEmptyText(r, '', 200)).filter(Boolean).slice(0, 12)
      : [],
    payoff_timestamp: nonEmptyText(mechanics.payoff_timestamp, 'final third', 60),
    spoken_delivery: mechanics.spoken_delivery,
    audio_and_sfx: mechanics.audio_and_sfx,
    visual_packaging: mechanics.visual_packaging,
    cta_mechanic: mechanics.cta_mechanic,
    why_it_worked: nonEmptyText(
      mechanics.why_it_worked,
      'Manually added to personal Creator Brain.',
      600
    ),
    how_to_adapt_to_any_niche: nonEmptyText(
      mechanics.how_to_adapt_to_any_niche,
      'Adapt hook structure and pacing beats to your active pillar.',
      600
    ),
    raw_transcript: transcript || null,
    raw_caption: caption || null,
    quality_score: Math.max(8, clampQualityScore(mechanics.quality_score, 8)),
    is_active: true,
    analyzed_at: nowIso,
    updated_at: nowIso,
  };

  // Deterministic 2-step lookup -> update/insert keyed by (scope='personal', user_id, profile_id, source_shortcode)
  const { data: existing, error: lookupErr } = await supabase
    .from('viral_patterns')
    .select('id')
    .eq('scope', 'personal')
    .eq('user_id', cleanUserId)
    .eq('profile_id', cleanProfileId)
    .eq('source_shortcode', shortcode)
    .maybeSingle();

  if (lookupErr) {
    return {
      ok: false,
      patternId: null,
      shortcode,
      personalWinnersCount: 0,
      alreadyTrained: false,
      error: `Personal pattern lookup failed: ${lookupErr.message}`,
    };
  }

  let patternId: string | null = null;
  let alreadyTrained = false;

  if (existing?.id) {
    alreadyTrained = true;
    const { result: updRes } = await writeViralPatternWithSchemaFallback(
      { durationSec, analysisSource },
      async ({ durationBucket, analysisSource: resolvedSource }) =>
        supabase
          .from('viral_patterns')
          .update(
            finalizeViralPatternWritePayload(personalRow, {
              durationBucket,
              analysisSource: resolvedSource,
            })
          )
          .eq('id', existing.id)
          .select('id')
          .single()
    );
    if (updRes.error) {
      return {
        ok: false,
        patternId: null,
        shortcode,
        personalWinnersCount: 0,
        alreadyTrained: true,
        error: `Personal pattern update failed: ${updRes.error.message}`,
      };
    }
    patternId = String((updRes.data as { id?: string } | null)?.id || existing.id);
  } else {
    const { result: insRes, resolvedAnalysisSource } = await writeViralPatternWithSchemaFallback(
      { durationSec, analysisSource },
      async ({ durationBucket, analysisSource: resolvedSource }) =>
        supabase
          .from('viral_patterns')
          .insert(
            finalizeViralPatternWritePayload(personalRow, {
              durationBucket,
              analysisSource: resolvedSource,
            })
          )
          .select('id')
          .single()
    );

    if (!insRes.error && (insRes.data as { id?: string } | null)?.id) {
      patternId = String((insRes.data as { id?: string }).id);
    } else if (insRes.error && isUniqueViolationError(insRes.error)) {
      alreadyTrained = true;
      const { data: raced } = await supabase
        .from('viral_patterns')
        .select('id')
        .eq('scope', 'personal')
        .eq('user_id', cleanUserId)
        .eq('profile_id', cleanProfileId)
        .eq('source_shortcode', shortcode)
        .maybeSingle();
      if (raced?.id) {
        const { result: racedUpd } = await writeViralPatternWithSchemaFallback(
          { durationSec, analysisSource: resolvedAnalysisSource },
          async ({ durationBucket, analysisSource: resolvedSource }) =>
            supabase
              .from('viral_patterns')
              .update(
                finalizeViralPatternWritePayload(personalRow, {
                  durationBucket,
                  analysisSource: resolvedSource,
                })
              )
              .eq('id', raced.id)
              .select('id')
              .single()
        );
        if (racedUpd.error) {
          return {
            ok: false,
            patternId: null,
            shortcode,
            personalWinnersCount: 0,
            alreadyTrained: true,
            error: `Personal pattern race update failed: ${racedUpd.error.message}`,
          };
        }
        patternId = String((racedUpd.data as { id?: string } | null)?.id || raced.id);
      }
    } else if (insRes.error) {
      return {
        ok: false,
        patternId: null,
        shortcode,
        personalWinnersCount: 0,
        alreadyTrained: false,
        error: `Personal pattern insert failed: ${insRes.error.message}`,
      };
    }
  }

  // Immediately invalidate Creator Brain cache for this profile
  invalidateBrainCache(cleanUserId, cleanProfileId);

  // Query live personal winners count for this profile
  let personalWinnersCount = 1;
  try {
    const { count, data: countRows } = await supabase
      .from('viral_patterns')
      .select('id', { count: 'exact' })
      .eq('scope', 'personal')
      .eq('user_id', cleanUserId)
      .eq('profile_id', cleanProfileId)
      .eq('is_active', true);
    if (typeof count === 'number') {
      personalWinnersCount = count;
    } else if (Array.isArray(countRows)) {
      personalWinnersCount = countRows.length;
    }
  } catch {
    // Non-fatal; fallback to 1
  }

  return {
    ok: true,
    patternId,
    shortcode,
    personalWinnersCount,
    alreadyTrained,
    analysisSource,
  };
}

/**
 * Returns all active personal-trained Reel shortcodes for `(userId, profileId)`.
 */
export async function getTrainedShortcodesForProfile(
  userId: string,
  profileId: string,
  supabaseClient?: SupabaseClient | null
): Promise<string[]> {
  const supabase = getServiceSupabase(supabaseClient);
  const cleanUserId = String(userId || '').trim();
  const cleanProfileId = String(profileId || 'profile-primary').trim() || 'profile-primary';
  if (!supabase || !cleanUserId) return [];

  try {
    const { data, error } = await supabase
      .from('viral_patterns')
      .select('source_shortcode')
      .eq('scope', 'personal')
      .eq('user_id', cleanUserId)
      .eq('profile_id', cleanProfileId)
      .eq('is_active', true)
      .limit(200);
    if (error || !Array.isArray(data)) return [];
    const out = new Set<string>();
    for (const row of data as Array<{ source_shortcode?: unknown }>) {
      const code = typeof row?.source_shortcode === 'string' ? row.source_shortcode.trim() : '';
      if (code) out.add(code);
    }
    return Array.from(out);
  } catch {
    return [];
  }
}

