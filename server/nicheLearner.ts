import crypto from 'node:crypto';
import { Router, type Response } from 'express';
import { Type } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import { scrapeCreatorsFetch } from './scrapeCreatorsPool.ts';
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
import { safeStructuredCall } from '../src/services/aiRouter.ts';
import {
  parseScrapeCreatorsUserReelsPayload,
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
  supabaseClient?: SupabaseClient | null;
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

function getServiceSupabase(override?: SupabaseClient | null): SupabaseClient | null {
  if (override !== undefined) return override;
  return getSupabaseAuthAdminClient();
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
    owner_user_id: userId,
    owner_profile_id: profileId,
    source_platform: winner.platform || 'instagram',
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
    const { error } = await supabase.from('viral_patterns').upsert(row, {
      onConflict: 'scope,owner_user_id,owner_profile_id,source_shortcode',
    });
    if (!error) {
      synced += 1;
    } else {
      // Fallback insert/update if composite constraint differs
      const { data: existing } = await supabase
        .from('viral_patterns')
        .select('id')
        .eq('scope', 'personal')
        .eq('owner_user_id', params.userId)
        .eq('owner_profile_id', params.profileId)
        .eq('source_shortcode', row.source_shortcode as string)
        .maybeSingle();
      if (existing?.id) {
        const { error: updErr } = await supabase
          .from('viral_patterns')
          .update(row)
          .eq('id', existing.id);
        if (!updErr) synced += 1;
      } else {
        const { error: insErr } = await supabase.from('viral_patterns').insert(row);
        if (!insErr) synced += 1;
      }
    }
  }
  return synced;
}

/**
 * Extracts raw candidate Reels from ScrapeCreators `/v1/instagram/search/popular` or `/v2/instagram/reels/search` payloads.
 */
export function extractDiscoveryCandidatesFromSearchPayload(
  payload: unknown
): { candidates: DissectedCandidateInput[]; discoveredHandles: string[] } {
  const candidates: DissectedCandidateInput[] = [];
  const handles = new Set<string>();
  const seenCodes = new Set<string>();

  const parsedReels: ParsedScrapeCreatorsReel[] = parseScrapeCreatorsUserReelsPayload(payload);
  const durationMap = extractDurationMapFromScrapeCreatorsPayload(payload);

  for (const r of parsedReels) {
    const code = String(r.shortcode || '').trim();
    if (!code || seenCodes.has(code)) continue;
    seenCodes.add(code);
    const handle = stripLeadingAt(r.creatorHandle || '');
    if (handle) handles.add(handle);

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
        if (cleanHandle && /^[a-z0-9._]{2,40}$/i.test(cleanHandle)) {
          handles.add(cleanHandle);
        }
      }
    }
  }

  return {
    candidates,
    discoveredHandles: Array.from(handles).slice(0, 8),
  };
}

/**
 * Discovers 35–50 net-new candidate Reels across the niche's 3–5 search queries using `scrapeCreatorsFetch`.
 */
async function discoverNetNewCandidatesForNiche(params: {
  searchQueries: string[];
  excludeShortcodes: Set<string>;
  desiredCount: number;
}): Promise<DissectedCandidateInput[]> {
  const byShortcode = new Map<string, DissectedCandidateInput>();
  const discoveredHandles: string[] = [];
  const seenHandles = new Set<string>();

  for (const query of params.searchQueries.slice(0, 5)) {
    if (byShortcode.size >= params.desiredCount) break;

    const endpoints = [
      `/v1/instagram/search/popular?query=${encodeURIComponent(query)}`,
      `/v2/instagram/reels/search?query=${encodeURIComponent(query)}`,
    ];

    for (const endpoint of endpoints) {
      if (byShortcode.size >= params.desiredCount) break;
      try {
        const resp = await scrapeCreatorsFetch(endpoint, { timeoutMs: 14_000 });
        if (!resp.ok) continue;
        const json = await resp.json().catch(() => null);
        if (!json) continue;
        const { candidates, discoveredHandles: handles } = extractDiscoveryCandidatesFromSearchPayload(json);
        for (const h of handles) {
          const lower = h.toLowerCase();
          if (!seenHandles.has(lower)) {
            seenHandles.add(lower);
            discoveredHandles.push(h);
          }
        }
        for (const c of candidates) {
          if (params.excludeShortcodes.has(c.shortcode) || byShortcode.has(c.shortcode)) continue;
          byShortcode.set(c.shortcode, c);
        }
        if (candidates.length >= 6) break;
      } catch {
        // Resilient discovery: move to next query/endpoint
      }
    }
  }

  // Enrich with verified creator Reels + real creatorMedianViews + outlierScore for top discovered handles
  for (const handle of discoveredHandles.slice(0, 4)) {
    if (byShortcode.size >= params.desiredCount + 8) break;
    try {
      const resp = await scrapeCreatorsFetch(
        `/v1/instagram/user/reels?handle=${encodeURIComponent(handle)}&require_play_counts=true`,
        { timeoutMs: 14_000 }
      );
      if (!resp.ok) continue;
      const json = await resp.json().catch(() => null);
      if (!json) continue;
      const parsed = parseScrapeCreatorsUserReelsPayload(json);
      const durationMap = extractDurationMapFromScrapeCreatorsPayload(json);
      const median = Math.round(computeMedianViews(parsed.map((r) => r.views)));

      for (const r of parsed.slice(0, 8)) {
        const code = String(r.shortcode || '').trim();
        if (!code || params.excludeShortcodes.has(code)) continue;
        const views = typeof r.views === 'number' && r.views > 0 ? Math.round(r.views) : null;
        const outlierScore =
          views !== null && median > 0 ? Number((views / median).toFixed(1)) : null;

        byShortcode.set(code, {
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
        });
      }
    } catch {
      // Continue discovering other creators
    }
  }

  // Sort candidates to favor verified outliers, high views, and creator diversity (max 3 per handle)
  const sorted = Array.from(byShortcode.values()).sort((a, b) => {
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

  return diverse;
}

/**
 * Enqueues a cache-first paced 30-video Niche Auto-Learning job for `(userId, profileId)`.
 * Enforces duplicate guard, mirrors Feature B `provenWinners` into personal `viral_patterns`,
 * populates up to 15 format-diverse 60-day cache hits, and buffers 35–50 net-new candidates.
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

  // Always sync Feature B personal winners immediately so they carry top retrieval weight
  const personalWinnersSynced = await syncPersonalWinnersToViralPatterns({
    userId: cleanUserId,
    profileId: cleanProfileId,
    nicheLabel: normalizedLabel,
    nicheTags,
    provenWinners: creatorDna.provenWinners,
    tabooWords: creatorDna.tabooWords,
    supabaseClient: supabase,
  }).catch(() => 0);

  // Duplicate guard: inspect active queued/running jobs for (userId, profileId)
  const { data: activeJobs } = await supabase
    .from('niche_learning_jobs')
    .select('*')
    .eq('user_id', cleanUserId)
    .eq('profile_id', cleanProfileId)
    .in('status', ['queued', 'running']);

  const existingActive = Array.isArray(activeJobs) ? (activeJobs as NicheLearningJobRow[]) : [];
  const targetCompareKey = normalizeNicheCompareKey(normalizedLabel);

  if (!options.forceRefresh) {
    const exactMatch = existingActive.find(
      (j) => normalizeNicheCompareKey(j.niche_label) === targetCompareKey
    );
    if (exactMatch) {
      return {
        ok: true,
        created: false,
        deduplicated: true,
        job: exactMatch,
        cachedHits: exactMatch.cached_hits || 0,
        queuedCandidates: 0,
        personalWinnersSynced,
      };
    }
  }

  // Pause superseded active jobs when niche changed or forceRefresh requested
  if (existingActive.length > 0) {
    const oldIds = existingActive.map((j) => j.id);
    await supabase
      .from('niche_learning_jobs')
      .update({
        status: 'paused',
        current_step: options.forceRefresh
          ? 'Paused (force-refresh job triggered)'
          : `Paused (niche updated to ${normalizedLabel})`,
        updated_at: new Date().toISOString(),
      })
      .in('id', oldIds);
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

  // Create the job record first
  const { data: createdJobRow, error: jobInsertErr } = await supabase
    .from('niche_learning_jobs')
    .insert({
      user_id: cleanUserId,
      profile_id: cleanProfileId,
      user_email: options.userEmail || null,
      niche_label: normalizedLabel,
      niche_tags: nicheTags,
      search_queries: searchQueries,
      status: 'queued',
      target_videos: targetVideos,
      completed_videos: 0,
      cached_hits: 0,
      skipped_videos: 0,
      current_step: 'Checking 60-day global viral pattern cache...',
      creator_dna_snapshot: safeDnaSnapshot,
      started_at: nowIso,
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select('*')
    .single();

  if (jobInsertErr || !createdJobRow) {
    console.warn('[nicheLearner] Failed to insert niche_learning_jobs row:', jobInsertErr?.message);
    return {
      ok: false,
      created: false,
      reason: jobInsertErr?.message || 'job_insert_failed',
      job: null,
      cachedHits: 0,
      queuedCandidates: 0,
      personalWinnersSynced,
    };
  }

  const job = createdJobRow as NicheLearningJobRow;
  const usedShortcodes = new Set<string>();
  let cachedHits = 0;

  // STEP 1 — Global Cache Check (60-day freshness window, quality >= 7, format diverse max 4/subtype, up to 15 hits)
  if (!options.forceRefresh) {
    const cutoffIso = new Date(
      Date.now() - DEFAULT_NICHE_LEARNER_FRESHNESS_DAYS * 24 * 60 * 60 * 1000
    ).toISOString();

    const { data: cachedPatterns } = await supabase
      .from('viral_patterns')
      .select('*')
      .eq('scope', 'global')
      .eq('is_active', true)
      .gte('quality_score', 7)
      .gte('analyzed_at', cutoffIso)
      .overlaps('niche_tags', nicheTags)
      .order('quality_score', { ascending: false })
      .order('outlier_score', { ascending: false })
      .limit(60);

    const diverseCached = selectDiverseCachedPatterns(
      (cachedPatterns || []) as ViralPatternRow[],
      Math.min(DEFAULT_NICHE_LEARNER_MAX_CACHE_HITS, targetVideos),
      DEFAULT_NICHE_LEARNER_MAX_PER_SUBTYPE
    );

    if (diverseCached.length > 0) {
      const cachedItemsPayload = diverseCached.map((p) => {
        if (p.source_shortcode) usedShortcodes.add(p.source_shortcode);
        return {
          job_id: job.id,
          user_id: cleanUserId,
          profile_id: cleanProfileId,
          pattern_id: p.id,
          source_platform: p.source_platform || 'instagram',
          source_shortcode: p.source_shortcode,
          source_url: p.source_url,
          creator_handle: p.creator_handle,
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
          mechanics_json: {
            format_category: p.format_category,
            format_subtype: p.format_subtype,
            trend_or_style_tags: p.trend_or_style_tags || [],
            goal: p.goal,
            hook_type: p.hook_type,
            skeleton_title: p.skeleton_title,
            hook_breakdown: p.hook_breakdown,
            beats_json: p.beats_json || [],
            retention_loops: p.retention_loops || [],
            payoff_timestamp: p.payoff_timestamp,
            spoken_delivery: p.spoken_delivery,
            audio_and_sfx: p.audio_and_sfx,
            visual_packaging: p.visual_packaging,
            cta_mechanic: p.cta_mechanic,
            why_it_worked: p.why_it_worked,
            how_to_adapt_to_any_niche: p.how_to_adapt_to_any_niche,
            quality_score: p.quality_score,
          } satisfies DissectedViralPatternMechanics,
          quality_score: p.quality_score,
          format_subtype: p.format_subtype,
          created_at: nowIso,
          updated_at: nowIso,
        };
      });

      const { error: cacheItemsErr } = await supabase
        .from('niche_learning_items')
        .insert(cachedItemsPayload);
      if (!cacheItemsErr) {
        cachedHits = diverseCached.length;
      }
    }
  }

  // STEP 2 — Net-New Candidate Discovery (buffer 35–50 candidates so skipped videos are replaced seamlessly)
  const remainingNeeded = Math.max(0, targetVideos - cachedHits);
  const desiredBuffer = remainingNeeded > 0 ? Math.max(35, Math.min(50, remainingNeeded + 20)) : 0;

  let queuedCandidates = 0;
  if (desiredBuffer > 0) {
    await supabase
      .from('niche_learning_jobs')
      .update({
        completed_videos: cachedHits,
        cached_hits: cachedHits,
        current_step: `Discovering fresh ${normalizedLabel} candidates (${cachedHits} cached hits)...`,
        updated_at: new Date().toISOString(),
      })
      .eq('id', job.id);

    const discovered = await discoverNetNewCandidatesForNiche({
      searchQueries,
      excludeShortcodes: usedShortcodes,
      desiredCount: desiredBuffer,
    });

    if (discovered.length > 0) {
      const queuedRows = discovered.map((cand) => ({
        job_id: job.id,
        user_id: cleanUserId,
        profile_id: cleanProfileId,
        pattern_id: null,
        source_platform: 'instagram',
        source_shortcode: cand.shortcode,
        source_url: cand.url,
        creator_handle: cand.creatorHandle || null,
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
        raw_transcript: null,
        raw_caption: cand.caption || null,
        mechanics_json: null,
        quality_score: null,
        format_subtype: null,
        created_at: nowIso,
        updated_at: nowIso,
      }));

      const { error: queueErr } = await supabase
        .from('niche_learning_items')
        .insert(queuedRows);
      if (!queueErr) {
        queuedCandidates = queuedRows.length;
      }
    }
  }

  const nextStep =
    cachedHits >= targetVideos
      ? 'Synthesizing personalized 30-video playbook...'
      : queuedCandidates > 0
        ? `Ready: ${cachedHits}/${targetVideos} cached · ${queuedCandidates} fresh candidates queued`
        : cachedHits >= 5
          ? `Synthesizing playbook from ${cachedHits} verified cached patterns...`
          : 'No public candidates discovered for this niche yet';

  const nextStatus: NicheLearningJobRow['status'] =
    cachedHits >= targetVideos
      ? 'running'
      : queuedCandidates > 0
        ? 'running'
        : cachedHits >= 5
          ? 'running'
          : 'failed';

  const { data: updatedJob } = await supabase
    .from('niche_learning_jobs')
    .update({
      status: nextStatus,
      completed_videos: cachedHits,
      cached_hits: cachedHits,
      current_step: nextStep,
      error_message:
        nextStatus === 'failed'
          ? 'Could not discover enough public short-form candidates for this niche right now.'
          : null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', job.id)
    .select('*')
    .single();

  const finalJob = (updatedJob as NicheLearningJobRow) || job;

  // If cache hits alone met the threshold and no net-new items are queued, synthesize right away
  if ((cachedHits >= targetVideos || (queuedCandidates === 0 && cachedHits >= 5)) && nextStatus === 'running') {
    void synthesizeUserNichePlaybook(finalJob.id, { supabaseClient: supabase }).catch((err) => {
      console.warn('[nicheLearner] Immediate playbook synthesis error:', err);
    });
  }

  return {
    ok: true,
    created: true,
    job: finalJob,
    cachedHits,
    queuedCandidates,
    personalWinnersSynced,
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

async function fetchReelTranscriptForLearning(sourceUrl: string): Promise<string> {
  if (!sourceUrl) return '';
  try {
    const resp = await scrapeCreatorsFetch(
      `/v2/instagram/media/transcript?url=${encodeURIComponent(sourceUrl)}`,
      { timeoutMs: 14_000 }
    );
    if (!resp.ok) return '';
    const json = (await resp.json().catch(() => null)) as Record<string, unknown> | null;
    if (!json) return '';
    const direct =
      (typeof json.transcript === 'string' && json.transcript) ||
      (typeof json.text === 'string' && json.text) ||
      (Array.isArray(json.transcripts)
        ? json.transcripts
            .map((t) => (typeof t === 'string' ? t : String((t as Record<string, unknown>)?.text || '')))
            .join(' ')
        : '') ||
      (json.data && typeof json.data === 'object'
        ? String((json.data as Record<string, unknown>).transcript || (json.data as Record<string, unknown>).text || '')
        : '');
    return stripMarkdownPlainText(direct).slice(0, 6000);
  } catch {
    return '';
  }
}

async function runLlmDissectionForItem(params: {
  item: NicheLearningItemRow;
  nicheLabel: string;
  transcript: string;
  caption: string;
  analysisSource: 'transcript_and_caption' | 'caption_only';
}): Promise<DissectedViralPatternMechanics | null> {
  const { item, nicheLabel, transcript, caption, analysisSource } = params;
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
${transcript || '(no transcript exposed — rely ONLY on verified caption below and mark unverified visual/audio properties as "unverified")'}

VERIFIED CAPTION:
${caption || '(empty)'}

STRICT HONEST GROUNDING & NICHE-STRIPPING RULES:
1. Extract reusable mechanics stripped of narrow original-topic nouns so any creator can adapt the skeleton.
2. Provide at least 3 sequential timestamped beats in \`beats_json\` with \`beat\`, \`time\`, \`role\`, \`mechanic\`, and \`visual_cue\`.
3. For \`format_subtype\`, use a clean canonical snake_case tag from: talking_head, broll_voiceover, split_screen, silent_text_loop, demo_tutorial, pov_process, storytelling_case_study, listicle_comparison.
4. Direct raw audio/SFX tracks were NOT inspected here — set \`audio_and_sfx.music_vibe\` to "unverified" and \`audio_and_sfx.sfx_cues\` to ["unverified"] unless explicitly described in the verified transcript/caption.
5. For any visual packaging detail (camera movement, color/lighting, broll ratio) that cannot be verified from the transcript/caption, explicitly write "unverified" rather than inventing camera gear or fake lighting setups.
6. Set \`quality_score\` (1-10) honestly: score >= 7 only when the video has a clear, transferable hook + beat structure + payoff; score <= 5 if the caption/transcript is too thin or generic.
7. Output plain clean text inside JSON fields — ZERO raw Markdown headers (###) or bold stars (**).`;

  const result = await safeStructuredCall<Record<string, unknown>>({
    task: 'onboarding-viral',
    contents: prompt,
    responseSchema: DISSECTION_RESPONSE_SCHEMA,
    maxOutputTokens: 2048,
    skipCreatorContext: true,
    buildFallback: () => ({}),
  });

  if (result.usedFallback) return null;
  const validated = validateDissectedPattern(result?.data);
  return validated.valid && validated.mechanics ? validated.mechanics : null;
}

/**
 * Resets any `niche_learning_items` stuck in `status = 'analyzing'` back to `'queued'`
 * so server deploys/restarts recover cleanly without stalling active jobs.
 */
export async function recoverStuckAnalyzingItems(
  supabaseClient?: SupabaseClient | null
): Promise<number> {
  const supabase = getServiceSupabase(supabaseClient);
  if (!supabase) return 0;

  const { data, error } = await supabase
    .from('niche_learning_items')
    .update({
      status: 'queued',
      updated_at: new Date().toISOString(),
    })
    .eq('status', 'analyzing')
    .select('id');

  if (error) {
    console.warn('[nicheLearner] Startup recovery query failed:', error.message);
    return 0;
  }
  const recovered = Array.isArray(data) ? data.length : 0;
  if (recovered > 0) {
    console.log(`[nicheLearner] Recovered ${recovered} stuck analyzing item(s) back to queued.`);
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
  for (const item of completedItems) {
    const sub = item.format_subtype || item.mechanics_json?.format_subtype || 'talking_head';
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
    ...completedItems.slice(0, 4).map((item) => ({
      hook_type: item.mechanics_json?.hook_type || 'curiosity_gap',
      spoken_template: scrubStringWithTaboo(
        item.mechanics_json?.hook_breakdown?.spoken_line_pattern ||
          item.mechanics_json?.skeleton_title ||
          'Open with a direct problem or unexpected proof point',
        tabooWords,
        180
      ),
      on_screen_text_template: scrubStringWithTaboo(
        item.mechanics_json?.hook_breakdown?.on_screen_text_pattern || '2–5 word tension headline',
        tabooWords,
        140
      ),
      visual_interrupt: scrubStringWithTaboo(
        item.mechanics_json?.hook_breakdown?.visual_interrupt || 'Cut directly to proof within 2 seconds',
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
        completedItems
          .flatMap((i) => i.mechanics_json?.retention_loops || [])
          .map((r) => scrubStringWithTaboo(r, tabooWords, 180))
          .filter(Boolean)
      )
    ).slice(0, 6),
    visual_and_text_rules: Array.from(
      new Set(
        completedItems
          .map((i) => i.mechanics_json?.visual_packaging?.text_and_font_style || '')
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
        completedItems
          .filter((i) => i.mechanics_json?.cta_mechanic?.cta_pattern)
          .map((i) => [
            i.mechanics_json!.cta_mechanic.type,
            {
              cta_type: i.mechanics_json!.cta_mechanic.type,
              timing: i.mechanics_json!.cta_mechanic.timing || 'final 3s',
              pattern: scrubStringWithTaboo(i.mechanics_json!.cta_mechanic.cta_pattern, tabooWords, 180),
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
    .order('quality_score', { ascending: false })
    .order('outlier_score', { ascending: false });

  const completedItems = (itemsData || []) as NicheLearningItemRow[];

  const { data: personalData } = await supabase
    .from('viral_patterns')
    .select('*')
    .eq('scope', 'personal')
    .eq('owner_user_id', job.user_id)
    .eq('owner_profile_id', job.profile_id)
    .eq('is_active', true)
    .order('outlier_score', { ascending: false })
    .limit(6);

  const personalWinners = (personalData || []) as ViralPatternRow[];
  const dna = (job.creator_dna_snapshot || {}) as Record<string, unknown>;
  const tabooWords = Array.isArray(dna.tabooWords)
    ? dna.tabooWords.map((w) => String(w || '').trim()).filter(Boolean)
    : [];
  const outputLanguage = String(dna.contentOutputLanguage || 'English').trim() || 'English';

  const compactItemsSummary = completedItems.slice(0, 30).map((it, idx) => ({
    idx: idx + 1,
    format: it.format_subtype || it.mechanics_json?.format_subtype || 'talking_head',
    outlier: it.outlier_score,
    quality: it.quality_score,
    hook_type: it.mechanics_json?.hook_type,
    hook: it.mechanics_json?.hook_breakdown,
    retention_loops: it.mechanics_json?.retention_loops?.slice(0, 3),
    payoff: it.mechanics_json?.payoff_timestamp,
    cta: it.mechanics_json?.cta_mechanic,
    why: it.mechanics_json?.why_it_worked,
  }));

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
    synthesized_at: nowIso,
    updated_at: nowIso,
  };

  let savedPlaybook: UserNichePlaybookRow | null = null;
  const { data: upserted, error: upsertErr } = await supabase
    .from('user_niche_playbooks')
    .upsert(playbookPayload, { onConflict: 'user_id,profile_id' })
    .select('*')
    .single();

  if (!upsertErr && upserted) {
    savedPlaybook = upserted as UserNichePlaybookRow;
  } else {
    // Fallback check/update if unique constraint name differs
    const { data: existingPb } = await supabase
      .from('user_niche_playbooks')
      .select('id')
      .eq('user_id', job.user_id)
      .eq('profile_id', job.profile_id)
      .maybeSingle();
    if (existingPb?.id) {
      const { data: upd } = await supabase
        .from('user_niche_playbooks')
        .update(playbookPayload)
        .eq('id', existingPb.id)
        .select('*')
        .single();
      savedPlaybook = (upd as UserNichePlaybookRow) || null;
    } else {
      const { data: ins } = await supabase
        .from('user_niche_playbooks')
        .insert(playbookPayload)
        .select('*')
        .single();
      savedPlaybook = (ins as UserNichePlaybookRow) || null;
    }
  }

  await supabase
    .from('niche_learning_jobs')
    .update({
      status: 'completed',
      completed_videos: completedItems.length,
      finished_at: nowIso,
      current_step: `Personalized ${completedItems.length}-video playbook active`,
      error_message: null,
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

  const activeJobs = activeJobsData as NicheLearningJobRow[];

  // Round-robin pick next job after workerRoundRobinCursorId
  let selectedJob = activeJobs[0];
  if (workerRoundRobinCursorId) {
    const idx = activeJobs.findIndex((j) => j.id === workerRoundRobinCursorId);
    if (idx >= 0 && idx + 1 < activeJobs.length) {
      selectedJob = activeJobs[idx + 1];
    }
  }
  workerRoundRobinCursorId = selectedJob.id;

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

  const nextItem = Array.isArray(nextItems) && nextItems[0] ? (nextItems[0] as NicheLearningItemRow) : null;

  if (!nextItem) {
    // No queued candidates remain
    if ((selectedJob.completed_videos || 0) >= 5) {
      await synthesizeUserNichePlaybook(selectedJob.id, { supabaseClient: supabase });
      return { processed: true, jobId: selectedJob.id, outcome: 'synthesized_pool_exhausted' };
    }
    await supabase
      .from('niche_learning_jobs')
      .update({
        status: 'failed',
        current_step: 'Stopped: insufficient verifiable videos found',
        error_message: `Only ${selectedJob.completed_videos || 0} videos passed verification before candidate pool was exhausted.`,
        updated_at: new Date().toISOString(),
      })
      .eq('id', selectedJob.id);
    return { processed: true, jobId: selectedJob.id, outcome: 'failed_insufficient_candidates' };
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
    .update({ status: 'analyzing', updated_at: nowIso })
    .eq('id', nextItem.id);

  await supabase
    .from('niche_learning_jobs')
    .update({
      status: 'running',
      current_step: stepBefore,
      updated_at: nowIso,
    })
    .eq('id', selectedJob.id);

  // Fetch real transcript + check honest grounding gate
  const transcriptFetcher = options.fetchTranscriptFn || fetchReelTranscriptForLearning;
  const transcript = nextItem.raw_transcript || (await transcriptFetcher(nextItem.source_url || ''));
  const caption = stripMarkdownPlainText(nextItem.raw_caption || '');

  const hasTranscript = hasGenuineSpokenTranscript({ transcript, caption: '' });
  const hasSubstantiveCaption = caption.length >= 40;

  if (!hasTranscript && !hasSubstantiveCaption) {
    const skipNow = new Date().toISOString();
    await supabase
      .from('niche_learning_items')
      .update({
        status: 'skipped',
        skip_reason: 'no_transcript_or_caption',
        raw_transcript: transcript || null,
        updated_at: skipNow,
      })
      .eq('id', nextItem.id);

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

  const dissector = options.dissectItemFn || runLlmDissectionForItem;
  let mechanics: DissectedViralPatternMechanics | null = null;
  let skipReason = 'llm_dissection_failed';

  try {
    const rawMechanics = await dissector({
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
  } catch (err) {
    skipReason = err instanceof Error ? `dissect_error_${err.message.slice(0, 60)}` : 'dissect_error';
  }

  const doneNow = new Date().toISOString();

  if (!mechanics) {
    await supabase
      .from('niche_learning_items')
      .update({
        status: 'skipped',
        skip_reason: skipReason,
        raw_transcript: transcript || null,
        analysis_source: analysisSource,
        updated_at: doneNow,
      })
      .eq('id', nextItem.id);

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

  // Upsert into global 60-day `public.viral_patterns` cache (merging niche_tags)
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

  const globalPatternPayload = {
    scope: 'global',
    owner_user_id: null,
    owner_profile_id: null,
    source_platform: nextItem.source_platform || 'instagram',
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
    await supabase
      .from('viral_patterns')
      .update(globalPatternPayload)
      .eq('id', existingGlobalId);
  } else {
    const { data: insertedPattern } = await supabase
      .from('viral_patterns')
      .insert(globalPatternPayload)
      .select('id')
      .single();
    patternId = insertedPattern?.id || null;
  }

  await supabase
    .from('niche_learning_items')
    .update({
      status: 'completed',
      pattern_id: patternId,
      from_cache: false,
      analysis_source: analysisSource,
      skip_reason: null,
      raw_transcript: transcript || null,
      raw_caption: caption || null,
      mechanics_json: mechanics,
      quality_score: mechanics.quality_score,
      format_subtype: mechanics.format_subtype,
      updated_at: doneNow,
    })
    .eq('id', nextItem.id);

  const newCompletedCount = (selectedJob.completed_videos || 0) + 1;
  await supabase
    .from('niche_learning_jobs')
    .update({
      completed_videos: newCompletedCount,
      current_step: `Completed ${newCompletedCount}/${target}${cachedDisplay}: ${handleDisplay}${outlierDisplay}`,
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

  // Startup recovery: reset any interrupted `analyzing` items back to `queued`
  void recoverStuckAnalyzingItems().catch(() => {});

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
        supabaseClient: overrideClient,
      });

      return res.json(result);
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

      const jobs = (jobsRes.data || []) as NicheLearningJobRow[];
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

      const typedJob = job as NicheLearningJobRow;

      const [itemsRes, playbookRes] = await Promise.all([
        supabase
          .from('niche_learning_items')
          .select('*')
          .eq('job_id', jobId)
          .order('updated_at', { ascending: false })
          .limit(120),
        supabase
          .from('user_niche_playbooks')
          .select('*')
          .eq('user_id', typedJob.user_id)
          .eq('profile_id', typedJob.profile_id)
          .maybeSingle(),
      ]);

      const safeItems = ((itemsRes.data || []) as NicheLearningItemRow[]).map((item) => ({
        ...item,
        thumbnail_url: buildProxiedInstagramThumbnailUrl(item.thumbnail_url) || item.thumbnail_url,
      }));

      return res.json({
        ok: true,
        job: typedJob,
        items: safeItems,
        playbook: (playbookRes.data as UserNichePlaybookRow) || null,
      });
    } catch (err) {
      console.error('[admin/niche-learning] GET /jobs/:jobId error:', err);
      return res.status(500).json({ ok: false, error: 'Could not inspect job.' });
    }
  });

  // 3. Control a job: pause | resume | re_synthesize
  router.post('/jobs/:jobId/control', async (req: AuthRequest, res: Response) => {
    try {
      const supabase = getServiceSupabase(overrideClient);
      const jobId = String(req.params.jobId || '').trim();
      const action = String((req.body as Record<string, unknown>)?.action || '').trim();

      if (!supabase || !jobId) {
        return res.status(404).json({ ok: false, error: 'Job not found.' });
      }
      if (!['pause', 'resume', 're_synthesize'].includes(action)) {
        return res.status(400).json({ ok: false, error: 'Invalid action. Use pause, resume, or re_synthesize.' });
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
        return res.json({ ok: true, job: data });
      }

      if (action === 'resume') {
        const { data, error } = await supabase
          .from('niche_learning_jobs')
          .update({
            status: 'running',
            current_step: 'Resumed by admin — waiting for next worker tick',
            updated_at: nowIso,
          })
          .eq('id', jobId)
          .select('*')
          .single();
        if (error) return res.status(404).json({ ok: false, error: 'Job not found.' });
        return res.json({ ok: true, job: data });
      }

      // re_synthesize
      const playbook = await synthesizeUserNichePlaybook(jobId, { supabaseClient: supabase });
      const { data: refreshedJob } = await supabase
        .from('niche_learning_jobs')
        .select('*')
        .eq('id', jobId)
        .single();
      return res.json({ ok: true, job: refreshedJob, playbook });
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
        const { data: updated } = await supabase
          .from('niche_learning_items')
          .update({
            status: 'excluded_by_admin',
            updated_at: nowIso,
          })
          .eq('id', itemId)
          .select('*')
          .single();
        return res.json({ ok: true, item: updated });
      }

      if (action === 'restore') {
        const restoredStatus = typedItem.mechanics_json ? 'completed' : 'queued';
        const { data: updated } = await supabase
          .from('niche_learning_items')
          .update({
            status: restoredStatus,
            updated_at: nowIso,
          })
          .eq('id', itemId)
          .select('*')
          .single();
        return res.json({ ok: true, item: updated });
      }

      // reanalyze: reset item to queued with from_cache = false so next tick dissects fresh
      const { data: updated } = await supabase
        .from('niche_learning_items')
        .update({
          status: 'queued',
          from_cache: false,
          skip_reason: null,
          updated_at: nowIso,
        })
        .eq('id', itemId)
        .select('*')
        .single();

      // Ensure parent job is running so worker picks up the re-queued item
      await supabase
        .from('niche_learning_jobs')
        .update({
          status: 'running',
          current_step: `Re-analyzing ${typedItem.creator_handle ? `@${stripLeadingAt(typedItem.creator_handle)}` : 'item'} on next worker tick`,
          updated_at: nowIso,
        })
        .eq('id', typedItem.job_id);

      return res.json({ ok: true, item: updated });
    } catch (err) {
      console.error('[admin/niche-learning] POST /items/:itemId/control error:', err);
      return res.status(500).json({ ok: false, error: 'Failed to update learning item.' });
    }
  });

  // 5. Manually trigger a 30-video niche learning job for testing or recalibration
  router.post('/trigger', async (req: AuthRequest, res: Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const nicheLabel = String(body.nicheLabel || '').trim();
      if (!nicheLabel) {
        return res.status(400).json({ ok: false, error: 'nicheLabel is required.' });
      }

      const targetUserId = String(body.userId || req.user?.uid || '').trim();
      const targetProfileId = String(body.profileId || 'profile-primary').trim() || 'profile-primary';
      const forceRefresh = body.forceRefresh === true;

      const result = await enqueueNicheLearningJob(
        targetUserId,
        targetProfileId,
        { niche: nicheLabel },
        {
          forceRefresh,
          userEmail: req.user?.email || null,
          supabaseClient: overrideClient,
        }
      );

      if (!result.ok) {
        return res.status(400).json(result);
      }
      return res.json(result);
    } catch (err) {
      console.error('[admin/niche-learning] POST /trigger error:', err);
      return res.status(500).json({ ok: false, error: 'Failed to trigger niche learning job.' });
    }
  });

  return router;
}
