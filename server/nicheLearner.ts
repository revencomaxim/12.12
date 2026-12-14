import crypto from 'node:crypto';
import { Router, type Response } from 'express';
import { Type } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildProxiedInstagramThumbnailUrl,
  extractDurationMapFromScrapeCreatorsPayload,
} from './onboardingWinners.ts';
import { sanitizeTabooWordsDeterministic } from './aiPolicyGates.ts';
import { getSupabaseAuthAdminClient } from '../src/lib/supabaseAdmin.ts';
import {
  requireVerifiedAdmin,
  requireVerifiedUserOrGuest,
  type AuthRequest,
} from '../src/middleware/auth.ts';
import {
  executeRoutedGenerateContent,
  safeStructuredCall,
  type AiRouterTask,
} from '../src/services/aiRouter.ts';
import {
  buildCanonicalReelPermalink,
  callScrapeCreatorsJson,
  extractExactInstagramShortcode,
  parseScrapeCreatorsPopularSearchPayload,
  parseScrapeCreatorsProfileSearchDetails,
  parseScrapeCreatorsUserReelsPayload,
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
  selectDiverseCachedPatterns,
  validateDissectedPattern,
  type DissectedViralPatternMechanics,
  type NicheLearningItemRow,
  type NicheLearningJobRow,
  type UserNichePlaybookRow,
  type ViralPatternRow,
} from '../src/types/nicheLearning.ts';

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
}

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

interface DurationBucketScheme {
  id: string;
  map: (durationSec: number) => string | null;
}

const DURATION_BUCKET_SCHEMES: readonly DurationBucketScheme[] = [
  {
    id: 'default_15_35_60',
    map: (s) => (s < 15 ? 'under_15s' : s <= 35 ? '15s_35s' : s <= 60 ? '35s_60s' : 'over_60s'),
  },
  {
    id: 'short_medium_long',
    map: (s) => (s < 20 ? 'short' : s <= 50 ? 'medium' : 'long'),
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
    id: 'null_bucket',
    map: () => null,
  },
];

let activeDurationBucketSchemeId: string = DURATION_BUCKET_SCHEMES[0].id;
let activeMissingDurationBucketValue: string | null = 'unknown';
let durationBucketAllowsNull = true;
const resolvedAnalysisSourceByIntent = new Map<string, string>();

export function resetDurationBucketSchemeCacheForTests(): void {
  activeDurationBucketSchemeId = DURATION_BUCKET_SCHEMES[0].id;
  activeMissingDurationBucketValue = 'unknown';
  durationBucketAllowsNull = true;
  resolvedAnalysisSourceByIntent.clear();
}

export function computeDurationBucket(durationSec: number | null | undefined): string | null {
  const activeScheme =
    DURATION_BUCKET_SCHEMES.find((s) => s.id === activeDurationBucketSchemeId) ||
    DURATION_BUCKET_SCHEMES[0];
  if (typeof durationSec !== 'number' || !Number.isFinite(durationSec) || durationSec <= 0) {
    if (activeMissingDurationBucketValue === '__USE_ACTIVE_MEDIAN__') {
      return activeScheme.map(30) ?? 'medium';
    }
    return activeMissingDurationBucketValue;
  }
  return activeScheme.map(durationSec);
}

export function isDurationBucketNullError(
  err: { message?: string; code?: string } | null | undefined
): boolean {
  if (!err) return false;
  const msg = String(err.message || '');
  return (
    /null value in column ["']duration_bucket["']/i.test(msg) ||
    (String(err.code || '') === '23502' && /duration_bucket/i.test(msg))
  );
}

export function isDurationBucketConstraintError(
  err: { message?: string; code?: string } | null | undefined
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
  err: { message?: string; code?: string } | null | undefined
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

function buildDurationBucketCandidates(durationSec: number | null | undefined): Array<{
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
    pushCandidate('unknown', activeDurationBucketSchemeId, true);
    for (const scheme of orderedSchemes) {
      if (scheme.id === 'null_bucket') continue;
      pushCandidate(scheme.map(30), scheme.id, true);
    }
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
  if (clean === 'transcript_and_caption') {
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
    ];
  }

  return Array.from(new Set([cached, ...fallbacks].filter((v): v is string => Boolean(v))));
}

async function writeViralPatternWithSchemaFallback<
  T extends { error?: { message?: string; code?: string } | null },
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
  const maxIterations = bucketCandidates.length + sourceCandidates.length + 2;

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

function isMissingSkeletonTitleColumnError(
  err: { message?: string | null; code?: string | null } | null | undefined
): boolean {
  if (!err) return false;
  const msg = String(err.message || '');
  return (
    /skeleton_title/i.test(msg) &&
    (/schema cache|PGRST204|does not exist|unknown column/i.test(msg) || err.code === 'PGRST204')
  );
}

function stripSkeletonTitleFromPayload<
  T extends Record<string, unknown> | Array<Record<string, unknown>>,
>(payload: T): T {
  if (Array.isArray(payload)) {
    return payload.map((row) => {
      if (!row || typeof row !== 'object') return row;
      const { skeleton_title: _omitted, ...rest } = row;
      return rest;
    }) as T;
  }
  if (payload && typeof payload === 'object') {
    const { skeleton_title: _omitted, ...rest } = payload;
    return rest as T;
  }
  return payload;
}

async function runNicheItemWriteWithSkeletonFallback<
  T extends Record<string, unknown> | Array<Record<string, unknown>>,
  R extends { error: { message?: string | null; code?: string | null } | null },
>(payload: T, executor: (resolvedPayload: T) => Promise<R>): Promise<R> {
  const first = await executor(payload);
  if (!first.error || !isMissingSkeletonTitleColumnError(first.error)) {
    return first;
  }
  return executor(stripSkeletonTitleFromPayload(payload));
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

  return {
    format_category: String(r.format_category || 'short_form_video'),
    format_subtype: String(r.format_subtype || 'talking_head'),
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
  return {
    ...(r as unknown as NicheLearningJobRow),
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
  return {
    ...(r as unknown as UserNichePlaybookRow),
    synthesized_at: ts,
    updated_at: String(r.updated_at || ts),
  };
}

/**
 * Triggers an immediate non-blocking worker tick after Run Job, Resume, Enqueue, or Re-Analyze
 * so newly queued jobs never sit idle for 65 seconds waiting on the interval timer.
 */
let workerTickQueuedJobId: string | null | undefined = undefined;

export function triggerImmediateNicheLearnerTick(
  supabaseClient?: SupabaseClient | null,
  preferredJobId?: string
): void {
  if (workerTickInFlight) {
    workerTickQueuedJobId = preferredJobId ?? workerTickQueuedJobId ?? null;
    return;
  }
  setImmediate(() => {
    if (workerTickInFlight) {
      workerTickQueuedJobId = preferredJobId ?? workerTickQueuedJobId ?? null;
      return;
    }
    workerTickInFlight = true;
    void runSingleNicheLearnerTick({ supabaseClient, preferredJobId })
      .catch((err) => {
        console.warn('[nicheLearner] Immediate worker tick error:', err);
      })
      .finally(() => {
        workerTickInFlight = false;
        if (workerTickQueuedJobId !== undefined) {
          const nextQueued = workerTickQueuedJobId;
          workerTickQueuedJobId = undefined;
          triggerImmediateNicheLearnerTick(supabaseClient, nextQueued || undefined);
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
    platform: winner.platform || 'instagram',
    source_shortcode: shortcode,
    source_url: winner.sourceUrl,
    creator_handle: null,
    thumbnail_url: buildProxiedInstagramThumbnailUrl(winner.thumbnailUrl) || winner.thumbnailUrl,
    original_niche: nicheLabel,
    niche_tags: nicheTags,
    views: winner.views,
    likes: winner.likes,
    comments: winner.comments,
    creator_median_views: 0,
    outlier_score: winner.outlierScore,
    duration_sec: winner.durationSec,
    duration_bucket: computeDurationBucket(winner.durationSec),
    analysis_source: winner.analysisSource || 'manual',
    format_category: 'short_form_video',
    format_subtype: winner.formatSubtype || 'talking_head',
    trend_or_style_tags: ['personal_winner', winner.formatSubtype || 'talking_head'],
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
    const {
      result: upsertRes,
      resolvedBucket,
      resolvedAnalysisSource,
    } = await writeViralPatternWithSchemaFallback(
      { durationSec: clean.durationSec, analysisSource: desiredSource },
      async ({ durationBucket, analysisSource }) =>
        supabase
          .from('viral_patterns')
          .upsert(
            { ...row, duration_bucket: durationBucket, analysis_source: analysisSource },
            {
              onConflict: 'scope,user_id,profile_id,source_shortcode',
            }
          )
    );
    const error = upsertRes.error;
    const rowWithResolvedSchema = {
      ...row,
      duration_bucket: resolvedBucket,
      analysis_source: resolvedAnalysisSource,
    };
    if (!error) {
      synced += 1;
    } else {
      console.warn('[nicheLearner] personal winner upsert failed, trying fallback:', error.message);
      const { data: existing } = await supabase
        .from('viral_patterns')
        .select('id')
        .eq('scope', 'personal')
        .eq('user_id', params.userId)
        .eq('profile_id', params.profileId)
        .eq('source_shortcode', row.source_shortcode as string)
        .maybeSingle();
      if (existing?.id) {
        const { result: updRes } = await writeViralPatternWithSchemaFallback(
          { durationSec: clean.durationSec, analysisSource: resolvedAnalysisSource },
          async ({ durationBucket, analysisSource }) =>
            supabase
              .from('viral_patterns')
              .update({
                ...rowWithResolvedSchema,
                duration_bucket: durationBucket,
                analysis_source: analysisSource,
              })
              .eq('id', existing.id)
        );
        if (!updRes.error) synced += 1;
        else console.warn('[nicheLearner] personal winner update failed:', updRes.error.message);
      } else {
        const { result: insRes } = await writeViralPatternWithSchemaFallback(
          { durationSec: clean.durationSec, analysisSource: resolvedAnalysisSource },
          async ({ durationBucket, analysisSource }) =>
            supabase
              .from('viral_patterns')
              .insert({
                ...rowWithResolvedSchema,
                duration_bucket: durationBucket,
                analysis_source: analysisSource,
              })
        );
        if (!insRes.error) synced += 1;
        else console.warn('[nicheLearner] personal winner insert failed:', insRes.error.message);
      }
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
  excludeShortcodes: Set<string>;
  desiredCount: number;
  supabaseClient?: SupabaseClient | null;
  onProgress?: (stepMessage: string) => Promise<void> | void;
}): Promise<DiscoveryResult> {
  const byShortcode = new Map<string, DissectedCandidateInput>();
  const discoveredHandles: string[] = [];
  const seenHandles = new Set<string>();
  const diagnostics = {
    radarHits: 0,
    liveSearchHits: 0,
    creatorReelHits: 0,
    poolHits: 0,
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
    if (cand.creatorHandle) addHandle(cand.creatorHandle);
    if (Number(cand.views || 0) < MIN_VIEWS) return;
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
              stripMarkdownPlainText(r.transcript || '').length >= 25)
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

  // Deduplicate in memory by normalized `source_shortcode`, enforce `MIN_VIEWS`, and preserve outlier/views order
  const dedupedByShortcode = new Map<string, DissectedCandidateInput>();
  for (const cand of params.candidates) {
    if (Number(cand.views || 0) < MIN_VIEWS) continue;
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

  const queuedRows = uniqueCandidates.map((cand) => ({
    job_id: params.jobId,
    user_id: params.userId,
    profile_id: params.profileId,
    pattern_id: null,
    platform: 'instagram',
    source_shortcode: cand.shortcode,
    source_url: cand.url,
    creator_handle: cand.creatorHandle || null,
    niche_tag: params.nicheLabel,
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
  }));

  const { data: insertedRows, error: queueErr } = await params.supabase
    .from('niche_learning_items')
    .upsert(queuedRows, {
      onConflict: 'job_id,source_shortcode',
      ignoreDuplicates: true,
    })
    .select('*');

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
    targetVideos: number;
    forceRefresh: boolean;
    creatorDna: NicheLearnerCreatorDnaSnapshot;
    supabaseClient?: SupabaseClient | null;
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
    let lastDbOrDiscoveryError: string | null = null;

    // 2. Global 60-day Cache Check
    if (!params.forceRefresh) {
      await updateJobStep({
        status: 'running',
        current_step: 'Checking 60-day cache...',
      });

      const cutoffIso = new Date(
        Date.now() - DEFAULT_NICHE_LEARNER_FRESHNESS_DAYS * 24 * 60 * 60 * 1000
      ).toISOString();

      const { data: cachedPatterns, error: cacheQueryErr } = await supabase
        .from('viral_patterns')
        .select('*')
        .eq('scope', 'global')
        .eq('is_active', true)
        .gte('quality_score', 7)
        .gte('views', MIN_VIEWS)
        .gte('analyzed_at', cutoffIso)
        .overlaps('niche_tags', params.nicheTags)
        .order('quality_score', { ascending: false })
        .order('outlier_score', { ascending: false })
        .limit(60);

      if (cacheQueryErr) {
        console.warn('[nicheLearner] Global cache query warning:', cacheQueryErr.message);
      }

      const qualifyingCached = ((cachedPatterns || []) as ViralPatternRow[]).filter(
        (p) => Number(p.views || 0) >= MIN_VIEWS
      );
      const diverseCached = selectDiverseCachedPatterns(
        qualifyingCached,
        Math.min(DEFAULT_NICHE_LEARNER_MAX_CACHE_HITS, params.targetVideos),
        DEFAULT_NICHE_LEARNER_MAX_PER_SUBTYPE
      );

      if (diverseCached.length > 0) {
        const dedupedCachedMap = new Map<string, Record<string, unknown>>();
        for (const p of diverseCached) {
          const rawP = p as unknown as Record<string, unknown>;
          const trimmedCode = String(p.source_shortcode || '').trim();
          const normKey = trimmedCode.toLowerCase();
          if (!trimmedCode || dedupedCachedMap.has(normKey)) continue;
          usedShortcodes.add(trimmedCode);
          dedupedCachedMap.set(normKey, {
            job_id: jobId,
            user_id: params.userId,
            profile_id: params.profileId,
            pattern_id: p.id,
            platform: String(rawP.platform || rawP.source_platform || 'instagram'),
            source_shortcode: trimmedCode,
            source_url: p.source_url,
            creator_handle: p.creator_handle,
            niche_tag: params.normalizedLabel,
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
        const cachedItemsPayload = Array.from(dedupedCachedMap.values());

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
            console.error('[nicheLearner] Failed to insert cached niche_learning_items:', cacheItemsErr.message);
            lastDbOrDiscoveryError = `Cached items insert failed: ${cacheItemsErr.message}`;
          }
        }
      }
    }

    // 3. Net-New Candidate Discovery with per-query 15s cap + progress steps
    const remainingNeeded = Math.max(0, params.targetVideos - cachedHits);
    const desiredBuffer =
      remainingNeeded > 0 ? Math.max(35, Math.min(50, remainingNeeded + 20)) : 0;

    if (desiredBuffer > 0) {
      await updateJobStep({
        status: 'running',
        completed_videos: cachedHits,
        cached_hits: cachedHits,
        current_step:
          cachedHits > 0
            ? `Searching niche reels (${cachedHits} cached hits found)...`
            : 'Searching niche reels (1/3)...',
      });

      const discovery = await discoverNetNewCandidatesForNiche({
        searchQueries: params.searchQueries,
        nicheTags: params.nicheTags,
        nicheLabel: params.normalizedLabel,
        excludeShortcodes: usedShortcodes,
        desiredCount: desiredBuffer,
        supabaseClient: supabase,
        onProgress: async (stepMessage) => {
          await updateJobStep({
            status: 'running',
            completed_videos: cachedHits,
            cached_hits: cachedHits,
            current_step: stepMessage,
          });
        },
      });

      if (discovery.candidates.length > 0) {
        const insertResult = await insertDiscoveredCandidatesForJob({
          supabase,
          jobId,
          userId: params.userId,
          profileId: params.profileId,
          nicheLabel: params.normalizedLabel,
          candidates: discovery.candidates,
          nowIso: new Date().toISOString(),
        });
        queuedCandidates = insertResult.insertedCount;
        if (insertResult.insertError) {
          lastDbOrDiscoveryError = insertResult.insertError;
        }
      } else if (discovery.lastError) {
        lastDbOrDiscoveryError = discovery.lastError;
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

  const { normalizedLabel, nicheTags, searchQueries } = buildNicheSearchQueriesAndTags(rawNiche);
  const targetVideos = Math.max(
    5,
    Math.min(50, Math.round(options.targetVideos || DEFAULT_NICHE_LEARNER_TARGET_VIDEOS))
  );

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
  const targetCompareKey = normalizeNicheCompareKey(normalizedLabel);

  if (!shouldForceNewJob) {
    const exactMatch = existingActive.find(
      (j) => normalizeNicheCompareKey(j.niche_label) === targetCompareKey
    );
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
          : `Paused (niche updated to ${normalizedLabel})`,
    });
  }

  const nowIso = new Date().toISOString();
  const safeDnaSnapshot: Record<string, unknown> = {
    niche: normalizedLabel,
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

  const insertPayload = {
    user_id: cleanUserId,
    profile_id: cleanProfileId,
    user_email: options.userEmail || null,
    niche_label: normalizedLabel,
    niche_tags: nicheTags,
    search_queries: searchQueries,
    status: 'running',
    target_videos: targetVideos,
    completed_videos: 0,
    cached_hits: 0,
    skipped_videos: 0,
    current_step: 'Discovering candidate videos...',
    last_error: null,
    creator_dna_snapshot: safeDnaSnapshot,
    force_refresh: Boolean(options.forceRefresh),
    triggered_by: options.triggeredBy || 'auto',
    started_at: nowIso,
    created_at: nowIso,
    updated_at: nowIso,
  };

  // Synchronous job insert ONLY — returns in < 1s; if `idx_niche_jobs_one_active_per_profile` fires under race,
  // pause existing active jobs and retry the insert once.
  let { data: createdJobRow, error: jobInsertErr } = await supabase
    .from('niche_learning_jobs')
    .insert(insertPayload)
    .select('*')
    .single();

  if (jobInsertErr && isUniqueActiveJobConstraintError(jobInsertErr)) {
    await pauseActiveJobsForProfile({
      supabase,
      userId: cleanUserId,
      profileId: cleanProfileId,
      reasonStep: `Paused (replaced by new job for ${normalizedLabel})`,
    });
    const retryRes = await supabase
      .from('niche_learning_jobs')
      .insert(insertPayload)
      .select('*')
      .single();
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
    targetVideos,
    forceRefresh: Boolean(options.forceRefresh),
    creatorDna,
    supabaseClient: supabase,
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
  },
  required: [
    'format_category',
    'format_subtype',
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

export interface LlmDissectionDetailedResult {
  mechanics: DissectedViralPatternMechanics | null;
  skipReason?: string;
}

export async function runLlmDissectionDetailedForItem(params: {
  item: NicheLearningItemRow;
  nicheLabel: string;
  transcript: string;
  caption: string;
  analysisSource: 'transcript_and_caption' | 'caption_only';
  executeFn?: typeof executeRoutedGenerateContent;
}): Promise<LlmDissectionDetailedResult> {
  const { item, nicheLabel, transcript, caption, analysisSource } = params;
  const runRouted = params.executeFn || executeRoutedGenerateContent;
  const wordCount = transcript ? transcript.split(/\s+/).filter(Boolean).length : 0;
  const estimatedWpm =
    wordCount > 10 && item.duration_sec && item.duration_sec >= 5
      ? Math.round((wordCount / item.duration_sec) * 60)
      : null;

  const prompt = `You are a master short-form video strategist dissecting a verified viral Reel into a NICHE-STRIPPED, reusable structural skeleton.

VERIFIED METADATA (NEVER INVENT OR GUESS MISSING DATA):
- Niche Context: ${nicheLabel}
- Creator Handle: ${item.creator_handle ? `@${stripLeadingAt(item.creator_handle)}` : 'unknown'}
- Views: ${item.views !== null ? item.views : 'unverified'}
- Likes: ${item.likes !== null ? item.likes : 'unverified'}
- Comments: ${item.comments !== null ? item.comments : 'unverified'}
- Outlier Score: ${item.outlier_score !== null ? `${item.outlier_score}x` : 'unverified'}
- Duration (sec): ${item.duration_sec !== null ? item.duration_sec : 'unverified'}
- Estimated Spoken WPM: ${estimatedWpm !== null ? estimatedWpm : 'unverified'}
- Analysis Grounding Source: ${analysisSource}

VERIFIED SPOKEN TRANSCRIPT:
${transcript || '(no spoken transcript exposed — dissect from verified caption below and mark unobservable visual/audio subfields as "unverified")'}

VERIFIED CAPTION:
${caption || '(empty)'}

STRICT HONEST GROUNDING & NICHE-STRIPPING RULES:
1. Extract reusable mechanics stripped of narrow original-topic nouns so any creator can adapt the skeleton.
2. Provide a concise, transferable \`skeleton_title\` (5–10 words describing the viral framework/hook premise grounded in the verified transcript or caption — NEVER set \`skeleton_title\` to "unverified", "NONE", or blank).
3. Provide 3 to 5 sequential timestamped beats in \`beats_json\` with \`beat\`, \`time\`, \`role\`, \`mechanic\`, and \`visual_cue\`.
4. For \`format_subtype\`, use a clean canonical snake_case tag from: talking_head, broll_voiceover, split_screen, silent_text_loop, demo_tutorial, pov_process, storytelling_case_study, listicle_comparison.
5. Keep "unverified" STRICTLY inside genuinely uninspected visual/audio subfields (\`hook_breakdown.on_screen_text_pattern\` when not stated, \`hook_breakdown.visual_interrupt\`, \`audio_and_sfx.music_vibe\`, \`audio_and_sfx.sfx_cues\`, \`visual_packaging\`) — NEVER put "unverified" in \`skeleton_title\`, \`why_it_worked\`, or \`how_to_adapt_to_any_niche\`.
6. Even when \`Analysis Grounding Source\` is \`caption_only\`, ALWAYS output a complete JSON object filling ALL 17 required fields grounded in the caption hook/structure/CTA (set \`spoken_delivery.has_speech\` to false if unverified, and never omit required blocks).
7. Set \`quality_score\` (1-10): score >= 7 when the caption or transcript shows a clear transferable hook, premise, or CTA (do not penalize solely for missing transcript); score <= 5 only if the verified text has almost zero usable structure or signal.
8. Output ONLY a single valid JSON object matching the schema — ZERO markdown code fences, ZERO commentary, ZERO raw Markdown stars (**). Keep each string concise.`;

  const callModel = async (opts: {
    task: AiRouterTask;
    contents: string;
    temperature: number;
    maxOutputTokens: number;
  }) => {
    const routed = await runRouted({
      task: opts.task,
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

  let lastRawText = '';
  let lastFinishReason = '';
  let lastModelUsed = '';
  let attemptError = '';

  try {
    const attempt1 = await callModel({
      task: 'research-skill',
      contents: prompt,
      temperature: 0.25,
      maxOutputTokens: 4096,
    });
    lastRawText = attempt1.rawText;
    lastFinishReason = attempt1.finishReason;
    lastModelUsed = attempt1.modelUsed;

    const parsed1 = parseDissectionJson(lastRawText);
    if (parsed1) {
      const validated1 = validateDissectedPattern(parsed1);
      if (validated1.valid && validated1.mechanics) {
        return {
          mechanics: ensureGroundedDissectionMechanics(validated1.mechanics, {
            caption,
            transcript,
          }),
        };
      }
      if (validated1.skipReason?.startsWith('low_quality_score_')) {
        return { mechanics: null, skipReason: validated1.skipReason };
      }
      attemptError = validated1.skipReason || 'schema_validation_failed';
    } else {
      attemptError = lastFinishReason === 'MAX_TOKENS' ? 'truncated_at_max_tokens' : 'invalid_json_syntax';
    }
  } catch (err) {
    attemptError = err instanceof Error ? err.message : String(err || 'llm_call_failed');
  }

  console.warn(
    `[nicheLearner] Dissection attempt 1 failed for item=${item.id} (${item.source_shortcode}) reason=${attemptError} finishReason=${lastFinishReason || 'none'} model=${lastModelUsed || 'unknown'} len=${lastRawText.length} preview=${JSON.stringify(formatDiagnosticPreview(lastRawText, 240))}`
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

  try {
    const attempt2 = await callModel({
      task: 'json-cleanup',
      contents: retryPrompt,
      temperature: 0.2,
      maxOutputTokens: 4096,
    });
    lastRawText = attempt2.rawText || lastRawText;
    lastFinishReason = attempt2.finishReason || lastFinishReason;
    lastModelUsed = attempt2.modelUsed || lastModelUsed;

    const parsed2 = parseDissectionJson(attempt2.rawText);
    if (parsed2) {
      const validated2 = validateDissectedPattern(parsed2);
      if (validated2.valid && validated2.mechanics) {
        return {
          mechanics: ensureGroundedDissectionMechanics(validated2.mechanics, {
            caption,
            transcript,
          }),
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
    attemptError = retryErr instanceof Error ? retryErr.message : String(retryErr || attemptError);
  }

  const preview = formatDiagnosticPreview(lastRawText, 140);
  console.warn(
    `[nicheLearner] Dissection parse failed after retry item=${item.id} (${item.source_shortcode}) finishReason=${lastFinishReason || 'none'} model=${lastModelUsed || 'unknown'} len=${lastRawText.length} preview=${JSON.stringify(formatDiagnosticPreview(lastRawText, 300))} err=${attemptError}`
  );

  const diagnosticDetail = preview || formatDiagnosticPreview(attemptError, 120) || lastFinishReason || 'empty_response';
  return {
    mechanics: null,
    skipReason: `invalid_json_object: ${diagnosticDetail}`.slice(0, 180),
  };
}

export async function runLlmDissectionForItem(params: {
  item: NicheLearningItemRow;
  nicheLabel: string;
  transcript: string;
  caption: string;
  analysisSource: 'transcript_and_caption' | 'caption_only';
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

function buildDeterministicPlaybookFallback(params: {
  nicheLabel: string;
  completedItems: NicheLearningItemRow[];
  personalWinners: ViralPatternRow[];
  dna: Record<string, unknown>;
  tabooWords: string[];
}): Omit<
  UserNichePlaybookRow,
  'id' | 'user_id' | 'profile_id' | 'job_id' | 'niche_label' | 'videos_analyzed' | 'personal_winners_count' | 'synthesized_at' | 'updated_at'
> {
  const { completedItems, personalWinners, dna, tabooWords } = params;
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
  const job = jobData as NicheLearningJobRow;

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
  const tabooWords = Array.isArray(dna.tabooWords)
    ? dna.tabooWords.map((w) => String(w || '').trim()).filter(Boolean)
    : [];
  const outputLanguage = String(dna.contentOutputLanguage || 'English').trim() || 'English';

  const compactItemsSummary = completedItems.slice(0, 30).map((it, idx) => {
    const mech = extractMechanicsFromItemRow(it);
    return {
      idx: idx + 1,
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
    completedItems,
    personalWinners,
    dna,
    tabooWords,
  });

  if (completedItems.length > 0 || personalWinners.length > 0) {
    try {
      const prompt = `You are a Creative Director synthesizing a personalized short-form video playbook for a creator in "${job.niche_label}".

ACTIVE CREATOR DNA (MUST BE STRICTLY HONORED):
- Niche: ${job.niche_label}
- Target Audience: ${String(dna.targetAudience || 'Not specified')}
- Core Offer: ${String(dna.coreOffer || 'Not specified')}
- Tone of Voice: ${String(dna.toneOfVoice || (Array.isArray(dna.brandVoices) ? dna.brandVoices.join(', ') : 'Authentic creator voice'))}
- Saved Gear & Setup (ONLY recommend visuals realistic for this gear): ${String(dna.cameraGear || 'Standard creator setup')}
- Speaking Pace Target: ${typeof dna.speakingPaceWpm === 'number' ? `${dna.speakingPaceWpm} WPM` : '150 WPM'}
- Output Language: Write ALL playbook rules and templates in ${outputLanguage}.
${tabooWords.length > 0 ? `- STRICTLY FORBIDDEN TABOO WORDS (NEVER USE): ${tabooWords.join(', ')}` : ''}

CREATOR'S OWN PROVEN WINNERS (TOP PRIORITY):
${JSON.stringify(compactPersonalSummary)}

ANALYZED NICHE WINNERS (${completedItems.length} VERIFIED VIDEOS):
${JSON.stringify(compactItemsSummary)}

RULES:
- Synthesize concrete, repeatable patterns across formats, 0–3s hooks, retention loops, visual/text rules, spoken delivery, script structure, CTA playbook, and anti-patterns.
- NEVER copy another creator's brand nouns or unrelated niche jargon into the playbook.
- NEVER use raw Markdown headers (###) or bold stars (**).
- Strictly exclude all creator taboo words.`;

      const llmRaw = await safeStructuredCall<Record<string, unknown>>({
        task: 'onboarding-synthesis',
        contents: prompt,
        responseSchema: PLAYBOOK_RESPONSE_SCHEMA,
        maxOutputTokens: 2400,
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
        };
      }
    } catch (err) {
      console.warn('[nicheLearner] LLM playbook synthesis failed, using deterministic fallback:', err);
    }
  }

  const nowIso = new Date().toISOString();
  const playbookPayload = {
    user_id: job.user_id,
    profile_id: job.profile_id,
    job_id: job.id,
    niche_label: job.niche_label,
    videos_analyzed: completedItems.length,
    personal_winners_count: personalWinners.length,
    ...synthesizedFields,
    updated_at: nowIso,
  };

  let savedPlaybook: UserNichePlaybookRow | null = null;
  let playbookPersistError: string | null = null;
  const { data: upserted, error: upsertErr } = await supabase
    .from('user_niche_playbooks')
    .upsert(playbookPayload, { onConflict: 'user_id,profile_id' })
    .select('*')
    .single();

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
      const { data: upd, error: updErr } = await supabase
        .from('user_niche_playbooks')
        .update(playbookPayload)
        .eq('id', existingPb.id)
        .select('*')
        .single();
      if (updErr) playbookPersistError = updErr.message;
      savedPlaybook = normalizePlaybookForClient(upd as Record<string, unknown> | null);
    } else {
      const { data: ins, error: insErr } = await supabase
        .from('user_niche_playbooks')
        .insert(playbookPayload)
        .select('*')
        .single();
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

  return savedPlaybook;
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
  fetchTranscriptFn?: (url: string) => Promise<string>;
  dissectItemFn?: (params: {
    item: NicheLearningItemRow;
    nicheLabel: string;
    transcript: string;
    caption: string;
    analysisSource: 'transcript_and_caption' | 'caption_only';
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

  // Honor explicit `preferredJobId` (e.g. from Run Now) or round-robin across active jobs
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

  // Check if job already met target_videos
  const target = selectedJob.target_videos || DEFAULT_NICHE_LEARNER_TARGET_VIDEOS;
  if ((selectedJob.completed_videos || 0) >= target) {
    await synthesizeUserNichePlaybook(selectedJob.id, { supabaseClient: supabase });
    return { processed: true, jobId: selectedJob.id, outcome: 'synthesized_target_met' };
  }

  // Pick next queued item for this job
  const { data: nextItems } = await supabase
    .from('niche_learning_items')
    .select('*')
    .eq('job_id', selectedJob.id)
    .eq('status', 'queued')
    .order('outlier_score', { ascending: false, nullsFirst: false })
    .order('views', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: true })
    .limit(1);

  let nextItem = Array.isArray(nextItems) && nextItems[0] ? (nextItems[0] as NicheLearningItemRow) : null;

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

  // Worker Pre-LLM Guard: immediately skip any queued item below MIN_VIEWS without calling LLM and advance
  let currentSkippedVideos = selectedJob.skipped_videos || 0;
  let lastLowViewSkippedItem: NicheLearningItemRow | null = null;
  let preFilterChecks = 0;

  while (nextItem && Number(nextItem.views || 0) < MIN_VIEWS && preFilterChecks < 50) {
    preFilterChecks += 1;
    const skipNow = new Date().toISOString();
    const lowViewsHandle = nextItem.creator_handle
      ? `@${stripLeadingAt(nextItem.creator_handle)}`
      : 'creator';

    const { error: lowViewsSkipErr } = await supabase
      .from('niche_learning_items')
      .update({
        status: 'skipped',
        skip_reason: 'below_min_views_25k',
        analyzed_at: skipNow,
      })
      .eq('id', nextItem.id);
    if (lowViewsSkipErr) {
      console.warn('[nicheLearner] Failed updating below_min_views_25k skipped item:', lowViewsSkipErr.message);
    }

    currentSkippedVideos += 1;
    lastLowViewSkippedItem = nextItem;
    selectedJob = { ...selectedJob, skipped_videos: currentSkippedVideos };

    await supabase
      .from('niche_learning_jobs')
      .update({
        skipped_videos: currentSkippedVideos,
        current_step: `Skipped ${lowViewsHandle} (< ${MIN_VIEWS.toLocaleString()} views) · ${selectedJob.completed_videos}/${target} done`,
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
    if (lastLowViewSkippedItem) {
      return {
        processed: true,
        jobId: selectedJob.id,
        itemId: lastLowViewSkippedItem.id,
        outcome: 'skipped_below_min_views_25k',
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

  // Fetch real transcript + check honest grounding gate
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

  if (!hasTranscript && !hasSubstantiveCaption) {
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
        current_step: `Skipped ${handleDisplay} (no transcript/caption) · ${selectedJob.completed_videos}/${target} done`,
        updated_at: skipNow,
      })
      .eq('id', selectedJob.id);

    return { processed: true, jobId: selectedJob.id, itemId: nextItem.id, outcome: 'skipped_no_source' };
  }

  const analysisSource: 'transcript_and_caption' | 'caption_only' = hasTranscript
    ? 'transcript_and_caption'
    : 'caption_only';

  let mechanics: DissectedViralPatternMechanics | null = null;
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
      });
      if (detailed.mechanics) {
        mechanics = detailed.mechanics;
      } else {
        skipReason = detailed.skipReason || 'llm_dissection_failed';
      }
    }
  } catch (err) {
    skipReason = err instanceof Error ? `dissect_error_${err.message.slice(0, 60)}` : 'dissect_error';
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

  mechanics = ensureGroundedDissectionMechanics(mechanics, { caption, transcript });

  // Upsert into global 60-day `public.viral_patterns` cache (exact schema columns)
  let existingTags: string[] = [];
  let existingGlobalId: string | null = null;
  if (nextItem.source_shortcode) {
    const { data: existingGlobal } = await supabase
      .from('viral_patterns')
      .select('id, niche_tags')
      .eq('scope', 'global')
      .eq('source_shortcode', nextItem.source_shortcode)
      .maybeSingle();
    if (existingGlobal?.id) {
      existingGlobalId = existingGlobal.id;
      existingTags = Array.isArray(existingGlobal.niche_tags) ? existingGlobal.niche_tags : [];
    }
  }

  const mergedNicheTags = Array.from(
    new Set([...existingTags, ...(selectedJob.niche_tags || [])].filter(Boolean))
  ).slice(0, 20);

  const itemRaw = nextItem as unknown as Record<string, unknown>;
  const itemPlatform = String(itemRaw.platform || itemRaw.source_platform || 'instagram');

  const globalPatternPayload = {
    scope: 'global',
    user_id: null,
    profile_id: null,
    platform: itemPlatform,
    source_shortcode: nextItem.source_shortcode,
    source_url: nextItem.source_url,
    creator_handle: nextItem.creator_handle,
    thumbnail_url: buildProxiedInstagramThumbnailUrl(nextItem.thumbnail_url) || nextItem.thumbnail_url,
    original_niche: selectedJob.niche_label,
    niche_tags: mergedNicheTags,
    views: nextItem.views,
    likes: nextItem.likes,
    comments: nextItem.comments,
    creator_median_views: nextItem.creator_median_views || 0,
    outlier_score: nextItem.outlier_score,
    duration_sec: nextItem.duration_sec,
    duration_bucket: computeDurationBucket(nextItem.duration_sec),
    analysis_source: analysisSource,
    raw_transcript: transcript || null,
    raw_caption: caption || null,
    ...mechanics,
    is_active: true,
    analyzed_at: doneNow,
    updated_at: doneNow,
  };

  let patternId: string | null = existingGlobalId;
  if (existingGlobalId) {
    const { result: patUpdRes } = await writeViralPatternWithSchemaFallback(
      { durationSec: nextItem.duration_sec, analysisSource },
      async ({ durationBucket, analysisSource: resolvedSource }) =>
        supabase
          .from('viral_patterns')
          .update({
            ...globalPatternPayload,
            duration_bucket: durationBucket,
            analysis_source: resolvedSource,
          })
          .eq('id', existingGlobalId)
    );
    if (patUpdRes.error) {
      console.warn('[nicheLearner] viral_patterns global update failed:', patUpdRes.error.message);
    }
  } else {
    const { result: patInsRes } = await writeViralPatternWithSchemaFallback(
      { durationSec: nextItem.duration_sec, analysisSource },
      async ({ durationBucket, analysisSource: resolvedSource }) =>
        supabase
          .from('viral_patterns')
          .insert({
            ...globalPatternPayload,
            duration_bucket: durationBucket,
            analysis_source: resolvedSource,
          })
          .select('id')
          .single()
    );
    if (patInsRes.error) {
      console.warn('[nicheLearner] viral_patterns global insert failed:', patInsRes.error.message);
    }
    patternId = (patInsRes.data as { id?: string } | null)?.id || null;
  }

  const itemCompletionPayload: Record<string, unknown> = {
    status: 'completed',
    pattern_id: patternId,
    from_cache: false,
    analysis_source: analysisSource,
    skip_reason: null,
    raw_transcript: transcript || null,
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
    console.error('[nicheLearner] Failed updating completed niche_learning_items row:', itemDoneErr.message);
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
  await supabase
    .from('niche_learning_jobs')
    .update({
      completed_videos: newCompletedCount,
      current_step: `Completed ${newCompletedCount}/${target}${cachedDisplay}: ${handleDisplay}${outlierDisplay}`,
      last_error: null,
      updated_at: doneNow,
    })
    .eq('id', selectedJob.id);

  // Trigger playbook synthesis immediately upon reaching target_videos
  if (newCompletedCount >= target) {
    await synthesizeUserNichePlaybook(selectedJob.id, { supabaseClient: supabase });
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

  // Startup recovery: reset interrupted `analyzing` items & empty active jobs, then immediately tick once
  void recoverStuckAnalyzingItems()
    .then((recoveredCount) => {
      if (recoveredCount > 0) {
        triggerImmediateNicheLearnerTick();
      }
    })
    .catch(() => {});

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

      const dnaSnapshot: NicheLearnerCreatorDnaSnapshot = {
        niche,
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
          const { normalizedLabel, nicheTags, searchQueries } =
            buildNicheSearchQueriesAndTags(typed.niche_label);
          const dnaSnap = (typed.creator_dna_snapshot || {}) as Record<string, unknown>;
          void runDiscoveryAndFirstTick(jobId, {
            userId: typed.user_id,
            profileId: typed.profile_id,
            normalizedLabel,
            nicheTags:
              Array.isArray(typed.niche_tags) && typed.niche_tags.length > 0
                ? typed.niche_tags
                : nicheTags,
            searchQueries:
              Array.isArray(typed.search_queries) && typed.search_queries.length > 0
                ? typed.search_queries
                : searchQueries,
            targetVideos: typed.target_videos || DEFAULT_NICHE_LEARNER_TARGET_VIDEOS,
            forceRefresh: false,
            creatorDna: {
              niche: normalizedLabel,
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

      // re_synthesize
      const playbook = await synthesizeUserNichePlaybook(jobId, { supabaseClient: supabase });
      const { data: refreshedJob } = await supabase
        .from('niche_learning_jobs')
        .select('*')
        .eq('id', jobId)
        .single();
      return res.json({
        ok: true,
        job: normalizeJobForClient(refreshedJob as Record<string, unknown> | null),
        playbook,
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

      // reanalyze: reset item to queued with from_cache = false so immediate tick dissects fresh
      const { data: updated, error: updErr } = await supabase
        .from('niche_learning_items')
        .update({
          status: 'queued',
          from_cache: false,
          skip_reason: null,
          analyzed_at: null,
        })
        .eq('id', itemId)
        .select('*')
        .single();
      if (updErr) return res.status(500).json({ ok: false, error: updErr.message });

      // Ensure parent job is running so worker picks up the re-queued item
      await supabase
        .from('niche_learning_jobs')
        .update({
          status: 'running',
          current_step: `Re-analyzing ${typedItem.creator_handle ? `@${stripLeadingAt(typedItem.creator_handle)}` : 'item'}...`,
          last_error: null,
          finished_at: null,
          updated_at: nowIso,
        })
        .eq('id', typedItem.job_id);

      triggerImmediateNicheLearnerTick(overrideClient);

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

      const result = await enqueueNicheLearningJob(
        targetUserId,
        targetProfileId,
        { niche: nicheLabel },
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
