import type { SupabaseClient } from '@supabase/supabase-js';
import {
  MAX_VERTEX_INLINE_MEDIA_BYTES,
  executeRoutedGenerateContent,
  inspectAiProviderReadiness,
} from '../src/services/aiRouter.ts';
import { buildAiLanguageDirective, buildAiLanguageFinalReminder } from './requestLanguage.ts';
import type { UiLanguage } from '../src/i18n/supportedLanguages.ts';
import { buildBrainContext, type CreatorBrainContext as BrainContext } from './creatorBrain.ts';
import {
  ensureReelTranscript,
  ensureReelVideoCached,
  getSupabaseAdminClient as getReelsSupabaseAdminClient,
  type GlobalReelRow,
} from '../src/services/reelsDatabaseService.ts';
import { normalizeVideoRadarFormat } from '../src/utils/videoRadarFormats.ts';
import type {
  ReelDeepAnalysisBeat,
  ReelDeepAnalysisJson,
  VaultAnalysisStatus,
  VaultAnalysisStatusItem,
  VaultBeatQuestionItem,
  VaultDnaAdaptPrepJson,
  VaultRecommendedBrief,
} from '../src/types/reelsFeed.ts';
import {
  DEFAULT_DELIVERY_PRESETS,
  DEFAULT_GOAL_PRESETS,
  resolveDefaultStoryAngleKey,
  suggestDefaultEndingStyle,
} from '../src/utils/scriptBriefModalUtils.ts';
import {
  VAULT_CANONICAL_CATEGORIES,
  computeCreatorDnaFingerprint,
  normalizeVaultAnalysisStatus,
  normalizeVaultCategory,
  normalizeVaultTags,
  snapVaultDurationSec,
} from '../src/utils/vaultAnalysisUtils.ts';

export const VAULT_MAX_CONCURRENT_JOBS = 2;
export const VAULT_MAX_HOURLY_JOBS_PER_USER = 25;
export const VAULT_STALE_JOB_TIMEOUT_MS = 4 * 60 * 1000;
export const VAULT_MAX_STALE_AUTO_RETRIES = 2;
export const VAULT_MAX_VIDEO_DOWNLOAD_BYTES = 35 * 1024 * 1024;
export const VAULT_MAX_VIDEO_DURATION_SEC = 180;
export const VAULT_MEDIA_DOWNLOAD_TIMEOUT_MS = 20_000;
export const VAULT_LAYER1_AI_TIMEOUT_MS = 45_000;
export const VAULT_LAYER2_AI_TIMEOUT_MS = 15_000;

export interface VaultAutoAnalysisDeps {
  supabase?: SupabaseClient | null;
  nowMs?: () => number;
  ensureVideoCached?: (shortcode: string) => Promise<{
    videoUrl?: string | null;
    reel?: Partial<GlobalReelRow> | null;
  }>;
  ensureTranscript?: (shortcode: string) => Promise<{ transcript?: string | null }>;
  fetchMediaBuffer?: (
    url: string,
    opts: { maxBytes: number; timeoutMs: number; signal?: AbortSignal }
  ) => Promise<{ buffer: Buffer; mimeType: string } | null>;
  buildBrainContextFn?: (params: {
    userId: string;
    profileId: string;
    creatorDna?: Record<string, unknown> | null;
  }) => Promise<BrainContext>;
  runLayer1Ai?: (params: {
    reel: GlobalReelRow;
    transcript: string;
    inlineVideo?: { base64: string; mimeType: string } | null;
    inlineThumb?: { base64: string; mimeType: string } | null;
    signal: AbortSignal;
  }) => Promise<Record<string, unknown> | null>;
  runLayer2Ai?: (params: {
    reel: GlobalReelRow;
    deepAnalysis: ReelDeepAnalysisJson;
    brainCtx: BrainContext;
    signal: AbortSignal;
    uiLanguage?: UiLanguage;
  }) => Promise<Record<string, unknown> | null>;
  maxConcurrentJobs?: number;
  maxHourlyJobsPerUser?: number;
  staleJobTimeoutMs?: number;
}

export interface EnqueueVaultAnalysisParams {
  userId: string;
  profileId?: string | null;
  shortcode: string;
  isGuest?: boolean;
  creatorDna?: Record<string, unknown> | null;
  forceLayer1?: boolean;
  forceLayer2?: boolean;
  skipBurstCheck?: boolean;
  uiLanguage?: UiLanguage;
}

interface QueuedVaultJob {
  key: string;
  userId: string;
  profileId: string;
  shortcode: string;
  isGuest: boolean;
  creatorDna?: Record<string, unknown> | null;
  forceLayer1: boolean;
  forceLayer2: boolean;
  uiLanguage?: UiLanguage;
  deps?: VaultAutoAnalysisDeps;
  resolve: (value: VaultDnaAdaptPrepJson | null) => void;
}

interface UserVaultRowRecord {
  user_id?: string;
  shortcode: string;
  saved_from?: string | null;
  analysis_status?: string | null;
  analysis_error?: string | null;
  analysis_started_at?: string | null;
  analysis_completed_at?: string | null;
  vault_category?: string | null;
  vault_tags?: string[] | null;
  dna_fingerprint?: string | null;
  dna_adapt_prep_json?: VaultDnaAdaptPrepJson | null;
}

// ============================================================================
// IN-MEMORY BOUNDED QUEUE, SINGLE-FLIGHT MAPS & BURST CONTROL
// ============================================================================

const inFlightLayer1 = new Map<string, Promise<ReelDeepAnalysisJson | null>>();
const inFlightLayer2 = new Map<string, Promise<VaultDnaAdaptPrepJson | null>>();
const activeAbortControllers = new Map<string, AbortController>();
const cancelledUserShortcodes = new Set<string>();
const pendingQueue: QueuedVaultJob[] = [];
const userHourlyTimestamps = new Map<string, number[]>();
const staleRetryCounts = new Map<string, number>();

let activeJobCount = 0;

function makeUserShortcodeKey(userId: string, shortcode: string): string {
  return `${userId.trim()}::${shortcode.trim()}`;
}

function makeLayer2Key(userId: string, profileId: string, shortcode: string): string {
  return `${userId.trim()}::${(profileId || 'default').trim()}::${shortcode.trim()}`;
}

function cleanStr(val: unknown, maxLen = 300): string {
  if (typeof val !== 'string') return '';
  return val.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) return fenced[1].trim();
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

function parseJsonObjectSafe(raw: string): Record<string, unknown> | null {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(stripJsonCodeFences(raw));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

function isWithinHourlyUserBurst(
  userId: string,
  nowMs: number,
  maxPerHour: number
): boolean {
  const cutoff = nowMs - 60 * 60 * 1000;
  const recent = (userHourlyTimestamps.get(userId) || []).filter((ts) => ts >= cutoff);
  if (recent.length >= maxPerHour) {
    userHourlyTimestamps.set(userId, recent);
    return false;
  }
  recent.push(nowMs);
  userHourlyTimestamps.set(userId, recent);
  return true;
}

export function resetVaultAutoAnalysisStateForTests(): void {
  inFlightLayer1.clear();
  inFlightLayer2.clear();
  for (const ctrl of activeAbortControllers.values()) {
    try {
      ctrl.abort();
    } catch {
      // ignore
    }
  }
  activeAbortControllers.clear();
  cancelledUserShortcodes.clear();
  pendingQueue.length = 0;
  userHourlyTimestamps.clear();
  staleRetryCounts.clear();
  activeJobCount = 0;
}

export function getVaultAutoAnalysisDiagnostics(): {
  activeJobCount: number;
  pendingQueueLength: number;
  inFlightLayer1Count: number;
  inFlightLayer2Count: number;
} {
  return {
    activeJobCount,
    pendingQueueLength: pendingQueue.length,
    inFlightLayer1Count: inFlightLayer1.size,
    inFlightLayer2Count: inFlightLayer2.size,
  };
}

/**
 * Cancels any queued or in-flight Layer 2 analysis for a `(userId, shortcode)` pair
 * when the user unsaves a Reel from their Vault.
 */
export function cancelVaultAutoAnalysis(params: {
  userId: string;
  shortcode: string;
}): void {
  const userId = cleanStr(params.userId, 128);
  const shortcode = cleanStr(params.shortcode, 64);
  if (!userId || !shortcode) return;

  const userShortcodeKey = makeUserShortcodeKey(userId, shortcode);
  cancelledUserShortcodes.add(userShortcodeKey);

  // Remove any pending queued jobs for this (userId, shortcode)
  for (let i = pendingQueue.length - 1; i >= 0; i--) {
    const item = pendingQueue[i];
    if (item.userId === userId && item.shortcode === shortcode) {
      pendingQueue.splice(i, 1);
      item.resolve(null);
    }
  }

  // Abort any active Layer 2 controllers matching this (userId, shortcode)
  for (const [key, ctrl] of activeAbortControllers.entries()) {
    if (key.startsWith(`${userId}::`) && key.endsWith(`::${shortcode}`)) {
      try {
        ctrl.abort(new Error('Vault item unsaved'));
      } catch {
        // ignore
      }
      activeAbortControllers.delete(key);
    }
  }
}

/**
 * Coalesces real-time callers (`/api/scripts/brief-questions`, `/api/reels/:shortcode/analyze`)
 * onto an existing in-flight Vault Layer 1 background analysis if one is already running.
 */
export async function awaitInFlightVaultAnalysisForShortcode(
  shortcode: string,
  opts?: { timeoutMs?: number }
): Promise<ReelDeepAnalysisJson | null> {
  const sc = cleanStr(shortcode, 64);
  if (!sc) return null;
  const pending = inFlightLayer1.get(sc);
  if (!pending) return null;
  const timeoutMs =
    typeof opts?.timeoutMs === 'number' && Number.isFinite(opts.timeoutMs) && opts.timeoutMs > 0
      ? opts.timeoutMs
      : 12_000;

  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      pending.catch(() => null),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

// ============================================================================
// MEDIA DOWNLOAD HELPER (BOUNDED BYTES & TIMEOUT)
// ============================================================================

async function defaultFetchMediaBuffer(
  url: string,
  opts: { maxBytes: number; timeoutMs: number; signal?: AbortSignal }
): Promise<{ buffer: Buffer; mimeType: string } | null> {
  if (!url || !/^https:\/\//i.test(url)) return null;
  const ctrl = new AbortController();
  const onParentAbort = () => ctrl.abort(opts.signal?.reason);
  if (opts.signal) {
    if (opts.signal.aborted) return null;
    opts.signal.addEventListener('abort', onParentAbort, { once: true });
  }
  const timer = setTimeout(() => ctrl.abort(new Error('Media download timeout')), opts.timeoutMs);

  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: ctrl.signal,
      redirect: 'follow',
    });
    if (!res.ok) return null;

    const contentLength = Number(res.headers.get('content-length') || '0');
    if (Number.isFinite(contentLength) && contentLength > opts.maxBytes) {
      return null;
    }

    const mimeType = (res.headers.get('content-type') || 'application/octet-stream')
      .split(';')[0]
      .trim()
      .toLowerCase();

    if (!res.body) {
      const arr = new Uint8Array(await res.arrayBuffer());
      if (arr.byteLength === 0 || arr.byteLength > opts.maxBytes) return null;
      return { buffer: Buffer.from(arr), mimeType };
    }

    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > opts.maxBytes) {
        try {
          await reader.cancel();
        } catch {
          // ignore
        }
        return null;
      }
      chunks.push(value);
    }
    if (total === 0) return null;
    return { buffer: Buffer.concat(chunks), mimeType };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    if (opts.signal) {
      opts.signal.removeEventListener('abort', onParentAbort);
    }
  }
}

// ============================================================================
// NORMALIZERS & DETERMINISTIC FALLBACKS
// ============================================================================

export function isValidDeepAnalysisJson(raw: unknown): raw is ReelDeepAnalysisJson {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const rec = raw as Record<string, unknown>;
  const hasHook =
    rec.hookMechanic &&
    typeof rec.hookMechanic === 'object' &&
    Boolean(cleanStr((rec.hookMechanic as Record<string, unknown>).type, 100));
  const hasBeats = Array.isArray(rec.beats) && rec.beats.length > 0;
  const hasFormula = Boolean(cleanStr(rec.viralFormula, 200));
  return Boolean(hasHook && (hasBeats || hasFormula));
}

function resolveVaultReelDurationSec(
  reel: Pick<GlobalReelRow, 'duration_seconds' | 'duration_sec' | 'transcript'>,
  transcriptOverride?: string | null
): number | null {
  if (
    typeof reel.duration_seconds === 'number' &&
    Number.isFinite(reel.duration_seconds) &&
    reel.duration_seconds > 0
  ) {
    return Math.round(reel.duration_seconds);
  }
  if (
    typeof reel.duration_sec === 'number' &&
    Number.isFinite(reel.duration_sec) &&
    reel.duration_sec > 0
  ) {
    return Math.round(reel.duration_sec);
  }
  const transcriptText = String(transcriptOverride ?? reel.transcript ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!transcriptText) return null;
  const spokenWordCount = transcriptText.split(/\s+/).filter(Boolean).length;
  if (spokenWordCount <= 0) return null;
  return Math.max(15, Math.min(120, Math.round(spokenWordCount / 2.4)));
}

export function normalizeDeepAnalysisJson(
  raw: Record<string, unknown> | null | undefined,
  reel: GlobalReelRow,
  opts: {
    transcriptFallback?: string;
    analysisDepth: 'full_multimodal' | 'transcript_only' | 'metadata_only';
    nowIso: string;
  }
): ReelDeepAnalysisJson {
  const rec = raw && typeof raw === 'object' ? raw : {};
  const rawHook =
    rec.hookMechanic && typeof rec.hookMechanic === 'object'
      ? (rec.hookMechanic as Record<string, unknown>)
      : {};
  const rawSpecs =
    rec.productionSpecs && typeof rec.productionSpecs === 'object'
      ? (rec.productionSpecs as Record<string, unknown>)
      : {};

  const captionExcerpt = cleanStr(reel.caption || reel.title || '', 260);
  const transcript =
    cleanStr(rec.transcript, 5000) || cleanStr(opts.transcriptFallback || reel.transcript || '', 5000);
  const resolvedDuration = resolveVaultReelDurationSec(reel, transcript);
  const durationSec = Math.max(15, Math.min(180, resolvedDuration ?? 35));

  const firstSpokenSentence =
    transcript
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .find((s) => s.length >= 8) ||
    captionExcerpt
      .split(/\n+|(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .find((s) => s.length >= 8) ||
    cleanStr(reel.title, 120);

  const onScreenText = Array.isArray(rec.onScreenText)
    ? rec.onScreenText.map((t) => cleanStr(t, 120)).filter(Boolean).slice(0, 8)
    : [];

  const rawBeats = Array.isArray(rec.beats) ? rec.beats : [];
  const beats: ReelDeepAnalysisBeat[] = rawBeats
    .slice(0, 8)
    .map((item, idx) => {
      const b = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
      const defaultStart = Math.round((idx / Math.max(1, rawBeats.length)) * durationSec);
      const defaultEnd = Math.round(((idx + 1) / Math.max(1, rawBeats.length)) * durationSec);
      const startSec = Number.isFinite(Number(b.startSec))
        ? Math.max(0, Math.round(Number(b.startSec)))
        : defaultStart;
      const endSec = Number.isFinite(Number(b.endSec))
        ? Math.max(startSec + 1, Math.round(Number(b.endSec)))
        : Math.max(startSec + 1, defaultEnd);
      return {
        index: idx + 1,
        label: cleanStr(b.label, 64) || `Beat ${idx + 1}`,
        startSec,
        endSec,
        summary:
          cleanStr(b.summary, 240) ||
          'Delivers focused visual proof and maintains narrative tension.',
        visualAction:
          cleanStr(b.visualAction, 180) || 'Intentional framing shift synced to spoken delivery.',
        retentionRole:
          cleanStr(b.retentionRole, 120) || (idx === 0 ? 'Scroll-stop hook' : 'Retention bridge'),
      };
    })
    .filter((b) => Boolean(b.label));

  if (beats.length === 0) {
    const q1 = Math.max(3, Math.round(durationSec * 0.15));
    const q2 = Math.max(q1 + 3, Math.round(durationSec * 0.45));
    const q3 = Math.max(q2 + 3, Math.round(durationSec * 0.82));
    beats.push(
      {
        index: 1,
        label: 'Opening Hook',
        startSec: 0,
        endSec: q1,
        summary: firstSpokenSentence || 'Immediate contrast claim that halts the scroll.',
        visualAction: 'Tight vertical framing with instant eye contact or motion.',
        retentionRole: 'Scroll-stop curiosity',
      },
      {
        index: 2,
        label: 'Tension & Context',
        startSec: q1,
        endSec: q2,
        summary: 'Frames the core friction or mistake the viewer immediately recognizes.',
        visualAction: 'Cutaway or close-up visual anchoring the core tension.',
        retentionRole: 'Relatability lock',
      },
      {
        index: 3,
        label: 'Proof & Payoff',
        startSec: q2,
        endSec: q3,
        summary: 'Demonstrates the concrete shift, reveal, or workflow breakdown.',
        visualAction: 'Clear visual demonstration with concise on-screen text reinforcement.',
        retentionRole: 'Value delivery',
      },
      {
        index: 4,
        label: 'Resolution & Close',
        startSec: q3,
        endSec: durationSec,
        summary: 'Lands the memorable takeaway with a natural save/comment cue.',
        visualAction: 'Clean punch-in or final visual payoff frame.',
        retentionRole: 'Loop / save trigger',
      }
    );
  }

  const normalizedFmt = normalizeVideoRadarFormat(
    cleanStr(rawSpecs.videoFormat, 40) || reel.video_format || ''
  );
  const category = normalizeVaultCategory(
    cleanStr(rec.category, 60) || (Array.isArray(reel.niche_tags) ? reel.niche_tags[0] : '')
  );
  const tags = normalizeVaultTags(
    Array.isArray(rec.tags) && rec.tags.length > 0
      ? rec.tags
      : [category, ...(Array.isArray(reel.niche_tags) ? reel.niche_tags : [])],
    5
  );

  return {
    transcript,
    onScreenText,
    hookMechanic: {
      type: cleanStr(rawHook.type, 80) || 'Curiosity Contrast Hook',
      openingLine: cleanStr(rawHook.openingLine, 220) || firstSpokenSentence.slice(0, 180),
      whyItStopsScroll:
        cleanStr(rawHook.whyItStopsScroll, 260) ||
        'Opens with immediate tension and clear stakes in the first 3 seconds.',
      first3SecVisual:
        cleanStr(rawHook.first3SecVisual, 220) ||
        'Direct vertical framing paired with rapid early motion and crisp caption hook.',
    },
    beats,
    category,
    tags: tags.length > 0 ? tags : [category],
    productionSpecs: {
      pacing: cleanStr(rawSpecs.pacing, 140) || 'Brisk 2–4s cut cadence with zero dead air',
      lighting: cleanStr(rawSpecs.lighting, 140) || 'Natural directional key lighting',
      framing: cleanStr(rawSpecs.framing, 140) || 'Tight 9:16 subject-centered framing',
      audioStyle:
        cleanStr(rawSpecs.audioStyle, 140) ||
        (transcript ? 'Clean vocal delivery with subtle beat transitions' : 'Music-driven visual rhythm'),
      videoFormat: normalizedFmt !== 'all' ? normalizedFmt : reel.video_format || 'talking_head',
    },
    viralFormula:
      cleanStr(rec.viralFormula, 320) ||
      'Immediate tension hook → recognizable friction → fast tangible proof → tight loopable close.',
    analysisDepth: opts.analysisDepth,
    analyzedAt: opts.nowIso,
  };
}

export function buildDeterministicLayer2Prep(params: {
  reel: GlobalReelRow;
  deepAnalysis: ReelDeepAnalysisJson;
  brainCtx: BrainContext;
  dnaFingerprint: string;
  nowIso: string;
  isLightweightGuestPrep?: boolean;
}): VaultDnaAdaptPrepJson {
  const { reel, deepAnalysis, brainCtx, dnaFingerprint, nowIso, isLightweightGuestPrep } = params;
  const niche = cleanStr(brainCtx.dna.primaryNiche, 80) || 'your niche';
  const audience = cleanStr(brainCtx.dna.targetAudience, 100) || 'your target viewers';
  const gear = cleanStr(brainCtx.dna.gearFormat, 100);
  const category = normalizeVaultCategory(deepAnalysis.category);
  const tags = normalizeVaultTags(deepAnalysis.tags, 4);
  const targetLength = snapVaultDurationSec(
    resolveVaultReelDurationSec(reel, deepAnalysis.transcript) ?? 35
  );

  const fmtRaw = String(deepAnalysis.productionSpecs?.videoFormat || reel.video_format || '').toLowerCase();
  const deliveryFormat = fmtRaw.includes('voiceover') || fmtRaw.includes('broll')
    ? 'Voiceover + B-Roll'
    : fmtRaw.includes('walk') || fmtRaw.includes('pov')
      ? 'POV / Walk & Talk'
      : fmtRaw.includes('raw') || fmtRaw.includes('1-take')
        ? 'Raw 1-Take to Camera'
        : DEFAULT_DELIVERY_PRESETS[0];

  const videoGoal =
    category === 'Client Proof' || category === 'Business & Growth'
      ? 'Position / Show Expertise'
      : category === 'Tutorial & How-To' || category === 'Gear & Editing'
        ? 'Nurture / Build Trust'
        : category === 'Contrarian Take'
          ? 'Spark Discussion'
          : DEFAULT_GOAL_PRESETS[0];

  const storyAngleKey = resolveDefaultStoryAngleKey(deliveryFormat, videoGoal);
  const endingStyle = suggestDefaultEndingStyle(videoGoal, deliveryFormat);

  const hookType = deepAnalysis.hookMechanic.type || 'contrast hook';

  const ideaSparks = [
    `The one ${niche} mistake costing ${audience} results — using this ${hookType.toLowerCase()}`,
    `Behind-the-scenes ${niche} breakdown showing what actually moved the needle this week`,
    `Why common ${niche} advice backfires (and the simpler workflow I use instead)`,
    `Before vs. after a single ${niche} shift — told in ${targetLength} seconds`,
  ];

  const hookSparks = [
    `Stop overcomplicating ${niche} — here is the 1 tweak that fixed mine immediately.`,
    `Most ${audience} miss this in the first 3 seconds, and it kills retention.`,
    `I tested the popular ${niche} rule all week — here is what actually happened.`,
    `Watch this quick shift before you film your next ${niche} piece.`,
  ];

  const angleSparks = [
    `A real ${niche} moment from this past week that proved this pattern`,
    `Side-by-side proof showing the exact difference live on screen`,
    `The honest mistake I made early on before locking in this system`,
  ];

  const beatQuestions: VaultBeatQuestionItem[] = deepAnalysis.beats.slice(1, 3).map((b, i) => ({
    id: `vault_beat_${b.index || i + 2}`,
    label: `${b.label} Detail`,
    question: `What specific real example from your ${niche} work fits the "${b.label}" beat?`,
    whyNeeded: `Grounds "${b.label}" in your authentic experience instead of generic filler.`,
    targetBeatIndex: b.index || i + 2,
    targetBeatLabel: b.label,
    quickOptions: [
      `A recent ${niche} project result`,
      gear ? `Showing my actual ${gear} setup live` : 'Showing my real workflow step-by-step',
    ],
    placeholder: 'Optional — leave blank to let Studio adapt cleanly...',
  }));

  return {
    whyItFitsYourDna: `This ${hookType.toLowerCase()} structure pairs cleanly with your ${niche} voice and keeps ${audience} hooked through tight visual beats.`,
    vaultCategory: category,
    vaultTags: tags.length > 0 ? tags : [category],
    recommendedBrief: {
      targetLength,
      deliveryFormat,
      videoGoal,
      storyAngleKey,
      endingStyle,
      deliveryTone: category === 'Contrarian Take' ? 'sharp_contrarian' : 'raw_unfiltered',
      footageReality:
        deliveryFormat === 'Screen Demo'
          ? 'screen_timeline'
          : deliveryFormat === 'Voiceover + B-Roll'
            ? 'existing_broll'
            : 'shooting_fresh',
      ideaSparks,
      hookSparks,
      angleSparks,
      beatQuestions,
      blueprintSummary: deepAnalysis.viralFormula,
    },
    dnaFingerprint,
    preparedAt: nowIso,
    ...(isLightweightGuestPrep ? { isLightweightGuestPrep: true } : {}),
  };
}

function normalizeLayer2Prep(
  raw: Record<string, unknown> | null | undefined,
  fallback: VaultDnaAdaptPrepJson
): VaultDnaAdaptPrepJson {
  if (!raw || typeof raw !== 'object') return fallback;
  const rawBrief =
    raw.recommendedBrief && typeof raw.recommendedBrief === 'object'
      ? (raw.recommendedBrief as Record<string, unknown>)
      : raw;

  const cleanList = (val: unknown, fb: string[], max: number): string[] => {
    const arr = Array.isArray(val)
      ? val.map((v) => cleanStr(v, 180)).filter(Boolean)
      : [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (const item of [...arr, ...fb]) {
      const key = item.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
      if (out.length >= max) break;
    }
    return out;
  };

  const validAngles = new Set(['turning_point', 'visual_proof', 'friction_mistake', 'debatable_take']);
  const validEndings = new Set(['clean_cut', 'comment_debate', 'dm_keyword', 'loop_to_hook', 'soft_follow']);
  const validTones = new Set(['raw_unfiltered', 'cinematic_calm', 'sharp_contrarian', 'tactical_fast']);
  const validFootage = new Set(['shooting_fresh', 'existing_broll', 'screen_timeline', 'image_notes']);

  const rawAngle = cleanStr(rawBrief.storyAngleKey, 40);
  const rawEnding = cleanStr(rawBrief.endingStyle, 40);
  const rawTone = cleanStr(rawBrief.deliveryTone, 40);
  const rawFootage = cleanStr(rawBrief.footageReality, 40);

  const rawBeatQs = Array.isArray(rawBrief.beatQuestions) ? rawBrief.beatQuestions : [];
  const beatQuestions: VaultBeatQuestionItem[] = rawBeatQs
    .slice(0, 3)
    .map((q, idx): VaultBeatQuestionItem | null => {
      const rec = q && typeof q === 'object' ? (q as Record<string, unknown>) : {};
      const question = cleanStr(rec.question, 220);
      if (!question) return null;
      return {
        id: cleanStr(rec.id, 60) || `vault_beat_${idx + 1}`,
        label: cleanStr(rec.label, 80) || `Beat ${idx + 1} Detail`,
        question,
        whyNeeded:
          cleanStr(rec.whyNeeded, 200) || 'Grounds this beat in your real creator perspective.',
        targetBeatIndex:
          Number.isFinite(Number(rec.targetBeatIndex)) && Number(rec.targetBeatIndex) >= 1
            ? Math.round(Number(rec.targetBeatIndex))
            : idx + 1,
        targetBeatLabel: cleanStr(rec.targetBeatLabel, 80) || `Beat ${idx + 1}`,
        quickOptions: Array.isArray(rec.quickOptions)
          ? rec.quickOptions.map((o) => cleanStr(o, 120)).filter(Boolean).slice(0, 3)
          : [],
        placeholder: cleanStr(rec.placeholder, 140) || 'Optional — add your angle...',
      };
    })
    .filter((item): item is VaultBeatQuestionItem => item !== null);

  const vaultCategory = normalizeVaultCategory(
    cleanStr(raw.vaultCategory, 60) || fallback.vaultCategory
  );
  const vaultTags = normalizeVaultTags(
    Array.isArray(raw.vaultTags) && raw.vaultTags.length > 0 ? raw.vaultTags : fallback.vaultTags,
    4
  );

  const recommendedBrief: VaultRecommendedBrief = {
    targetLength: snapVaultDurationSec(rawBrief.targetLength ?? fallback.recommendedBrief.targetLength),
    deliveryFormat: cleanStr(rawBrief.deliveryFormat, 60) || fallback.recommendedBrief.deliveryFormat,
    videoGoal: cleanStr(rawBrief.videoGoal, 60) || fallback.recommendedBrief.videoGoal,
    storyAngleKey: (validAngles.has(rawAngle)
      ? rawAngle
      : fallback.recommendedBrief.storyAngleKey) as VaultRecommendedBrief['storyAngleKey'],
    endingStyle: (validEndings.has(rawEnding)
      ? rawEnding
      : fallback.recommendedBrief.endingStyle) as VaultRecommendedBrief['endingStyle'],
    deliveryTone: (validTones.has(rawTone)
      ? rawTone
      : fallback.recommendedBrief.deliveryTone) as VaultRecommendedBrief['deliveryTone'],
    footageReality: (validFootage.has(rawFootage)
      ? rawFootage
      : fallback.recommendedBrief.footageReality) as VaultRecommendedBrief['footageReality'],
    ideaSparks: cleanList(rawBrief.ideaSparks, fallback.recommendedBrief.ideaSparks, 4),
    hookSparks: cleanList(rawBrief.hookSparks, fallback.recommendedBrief.hookSparks, 4),
    angleSparks: cleanList(rawBrief.angleSparks, fallback.recommendedBrief.angleSparks, 3),
    beatQuestions: beatQuestions.length > 0 ? beatQuestions : fallback.recommendedBrief.beatQuestions,
    blueprintSummary:
      cleanStr(rawBrief.blueprintSummary, 320) || fallback.recommendedBrief.blueprintSummary,
  };

  return {
    whyItFitsYourDna: cleanStr(raw.whyItFitsYourDna, 240) || fallback.whyItFitsYourDna,
    vaultCategory,
    vaultTags: vaultTags.length > 0 ? vaultTags : [vaultCategory],
    recommendedBrief,
    dnaFingerprint: fallback.dnaFingerprint,
    preparedAt: fallback.preparedAt,
  };
}

// ============================================================================
// DEFAULT VERTEX AI RUNNERS (STRICTLY GEMINI-3.8-FLASH VIA AI ROUTER)
// ============================================================================

async function defaultRunLayer1Ai(params: {
  reel: GlobalReelRow;
  transcript: string;
  inlineVideo?: { base64: string; mimeType: string } | null;
  inlineThumb?: { base64: string; mimeType: string } | null;
  signal: AbortSignal;
}): Promise<Record<string, unknown> | null> {
  const readiness = inspectAiProviderReadiness(process.env as Record<string, string | undefined>);
  if (!readiness.vertexAi.ready && !readiness.aiStudio.ready) {
    return null;
  }

  const { reel, transcript, inlineVideo, inlineThumb, signal } = params;
  const categoriesList = VAULT_CANONICAL_CATEGORIES.join(', ');
  const promptText = `You are an expert short-form video analyst. Dissect this Instagram Reel into clean structured JSON.

REEL METADATA:
- Creator Handle: @${reel.creator_handle || 'unknown'}
- Duration: ${(() => { const d = resolveVaultReelDurationSec(reel, transcript); return d ? `${d}s` : 'unknown'; })()}
- Views: ${reel.views ?? 'unknown'} | Outlier Score: ${reel.outlier_score ?? 'N/A'}
- Caption: """${cleanStr(reel.caption || reel.title || '', 1200)}"""
- Known Transcript: """${cleanStr(transcript, 3000) || '(extract spoken words if video audio is attached)'}"""

Return ONLY valid JSON (no markdown fences) matching this exact schema:
{
  "transcript": "Full spoken transcript if audible/provided, else empty string",
  "onScreenText": ["Key on-screen text callouts in order"],
  "hookMechanic": {
    "type": "Short mechanic name e.g. Contrarian Myth-Bust / Visual Payoff First",
    "openingLine": "Exact or summarized first spoken/text hook line",
    "whyItStopsScroll": "1 crisp sentence explaining why viewers stop scrolling",
    "first3SecVisual": "Concrete visual action in the first 3 seconds"
  },
  "beats": [
    {
      "index": 1,
      "label": "Hook",
      "startSec": 0,
      "endSec": 4,
      "summary": "What happens in this beat",
      "visualAction": "Camera/framing/edit action",
      "retentionRole": "Why viewers keep watching"
    }
  ],
  "category": "Pick the single best category from: ${categoriesList}",
  "tags": ["3 to 5 concise lowercase-friendly creator tags"],
  "productionSpecs": {
    "pacing": "Cut rhythm & tempo",
    "lighting": "Lighting setup & mood",
    "framing": "Camera angle & framing balance",
    "audioStyle": "Voice, music, and SFX style",
    "videoFormat": "One of: talking_head, voiceover_broll, visual_montage, text_on_screen, screen_tutorial, interview_podcast, skit_pov"
  },
  "viralFormula": "1-2 crisp sentences summarizing the transferable viral structure"
}`;

  const parts: Array<Record<string, unknown>> = [];
  if (inlineVideo) {
    parts.push({
      inlineData: {
        mimeType: inlineVideo.mimeType,
        data: inlineVideo.base64,
      },
    });
  } else if (inlineThumb) {
    parts.push({
      inlineData: {
        mimeType: inlineThumb.mimeType,
        data: inlineThumb.base64,
      },
    });
  }
  parts.push({ text: promptText });

  const routed = await executeRoutedGenerateContent({
    task: 'sparks',
    reasoningOverride: 'minimal', // Routes strictly to gemini-3.8-flash (LOW) on Vertex AI
    highDetailVideo: false, // Default static video mode (never high-res frame-by-frame)
    timeoutMs: VAULT_LAYER1_AI_TIMEOUT_MS,
    signal,
    params: {
      contents: [{ role: 'user', parts }],
      config: {
        responseMimeType: 'application/json',
        maxOutputTokens: 2400,
      },
    },
  });

  return parseJsonObjectSafe(String(routed.response?.text || ''));
}

async function defaultRunLayer2Ai(params: {
  reel: GlobalReelRow;
  deepAnalysis: ReelDeepAnalysisJson;
  brainCtx: BrainContext;
  signal: AbortSignal;
  uiLanguage?: UiLanguage;
}): Promise<Record<string, unknown> | null> {
  const readiness = inspectAiProviderReadiness(process.env as Record<string, string | undefined>);
  if (!readiness.vertexAi.ready && !readiness.aiStudio.ready) {
    return null;
  }

  const { reel, deepAnalysis, brainCtx, signal, uiLanguage } = params;
  const dna = brainCtx.dna;
  const categoriesList = VAULT_CANONICAL_CATEGORIES.join(', ');
  const langDirective = buildAiLanguageDirective({
    uiLanguage: uiLanguage ?? 'en',
    scope: 'all_fields',
  });
  const finalLangReminder = buildAiLanguageFinalReminder({
    uiLanguage: uiLanguage ?? 'en',
    scope: 'all_fields',
  });

  const promptText = `You are YouTuMax's Creative Director. Pre-compute an instant, Creator-DNA-tailored Script Brief adaptation for a Reel saved to the user's Vault.

LANGUAGE RULE:
${langDirective}

ACTIVE CREATOR DNA:
- Output Language: ${dna.contentOutputLanguage || 'English'}
- Primary Niche: ${dna.primaryNiche || 'Creator'}
- Secondary Niches: ${(dna.secondaryNiches || []).join(', ') || 'None'}
- Target Audience: ${dna.targetAudience || 'General audience'}
- Tone of Voice: ${dna.toneOfVoice || 'Direct & authentic'}
- Core Offers / Work: ${dna.coreOffers || 'Not specified'}
- Filming Gear / Format: ${dna.gearFormat || 'Flexible'}
- Taboo Words (NEVER USE): ${(dna.tabooWords || []).join(', ') || 'None'}

SAVED REEL UNIVERSAL DISSECTION (STRUCTURE ONLY — NEVER COPY REFERENCE @HANDLE):
- Category: ${deepAnalysis.category}
- Tags: ${deepAnalysis.tags.join(', ')}
- Duration: ${resolveVaultReelDurationSec(reel, deepAnalysis.transcript) ?? 35}s
- Hook Mechanic: ${deepAnalysis.hookMechanic.type} — ${deepAnalysis.hookMechanic.whyItStopsScroll}
- Viral Formula: ${deepAnalysis.viralFormula}
- Beats: ${deepAnalysis.beats.map((b) => `[${b.index}] ${b.label}: ${b.summary}`).join(' | ')}

Return ONLY valid JSON (no markdown fences) following the LANGUAGE RULE above:
{
  "whyItFitsYourDna": "1 crisp sentence explaining why this Reel's structure fits this creator's DNA & audience",
  "vaultCategory": "Single best category from: ${categoriesList}",
  "vaultTags": ["2 to 4 concise, searchable creator tags"],
  "recommendedBrief": {
    "targetLength": 20 | 35 | 45 | 60 | 90,
    "deliveryFormat": "One of: Talking Head + B-Roll, Voiceover + B-Roll, POV / Walk & Talk, Raw 1-Take to Camera",
    "videoGoal": "One of: Attract / Reach, Nurture / Build Trust, Position / Show Expertise, Spark Discussion",
    "storyAngleKey": "One of: turning_point, visual_proof, friction_mistake, debatable_take",
    "endingStyle": "One of: clean_cut, comment_debate, dm_keyword, loop_to_hook, soft_follow",
    "deliveryTone": "One of: raw_unfiltered, cinematic_calm, sharp_contrarian, tactical_fast",
    "footageReality": "One of: shooting_fresh, existing_broll, screen_timeline, image_notes",
    "ideaSparks": ["4 concrete, niche-native video ideas fusing this Reel's structure with this creator's DNA"],
    "hookSparks": ["4 scroll-stopping opening hooks written in this creator's voice"],
    "angleSparks": ["3 concrete personal proof / story angles tailored to this creator"],
    "beatQuestions": [
      {
        "id": "beat_q_1",
        "label": "Short title",
        "question": "Specific personal context question needed for a beat",
        "whyNeeded": "1 crisp sentence why this detail elevates the script",
        "targetBeatIndex": 2,
        "targetBeatLabel": "Beat label",
        "quickOptions": ["Option 1", "Option 2"]
      }
    ],
    "blueprintSummary": "1-2 crisp sentences summarizing the adapted blueprint"
  }
}${finalLangReminder ? `\n\n${finalLangReminder}` : ''}`;

  const routed = await executeRoutedGenerateContent({
    task: 'sparks',
    reasoningOverride: 'minimal', // Routes strictly to gemini-3.8-flash (LOW) on Vertex AI
    timeoutMs: VAULT_LAYER2_AI_TIMEOUT_MS,
    signal,
    params: {
      contents: promptText,
      config: {
        responseMimeType: 'application/json',
        maxOutputTokens: 1800,
      },
    },
  });

  return parseJsonObjectSafe(String(routed.response?.text || ''));
}

// ============================================================================
// LAYER 1 EXECUTION (SHARED UNIVERSAL DISSECTION ON `global_reels`)
// ============================================================================

async function executeLayer1UniversalDissection(
  shortcode: string,
  opts: {
    isGuest: boolean;
    forceLayer1: boolean;
    deps?: VaultAutoAnalysisDeps;
  }
): Promise<{ reel: GlobalReelRow | null; deepAnalysis: ReelDeepAnalysisJson | null }> {
  const supabase = opts.deps?.supabase ?? getReelsSupabaseAdminClient();
  const nowMs = opts.deps?.nowMs ?? Date.now;
  const nowIso = new Date(nowMs()).toISOString();

  if (!supabase) {
    return { reel: null, deepAnalysis: null };
  }

  const { data: reelRaw } = await supabase
    .from('global_reels')
    .select('*')
    .eq('shortcode', shortcode)
    .maybeSingle();

  let reel = (reelRaw as (GlobalReelRow & {
    deep_analysis_json?: unknown;
    deep_analysis_status?: string | null;
  }) | null) ?? null;

  if (!reel) {
    return { reel: null, deepAnalysis: null };
  }

  // Cache-first check: 0ms return if Layer 1 is already ready on global_reels
  if (
    !opts.forceLayer1 &&
    normalizeVaultAnalysisStatus(reel.deep_analysis_status) === 'ready' &&
    isValidDeepAnalysisJson(reel.deep_analysis_json)
  ) {
    return { reel, deepAnalysis: reel.deep_analysis_json };
  }

  // Guest guard: never burn heavy multimodal video analysis quota anonymously.
  // Reuse cached Layer 1 if ready (checked above); otherwise build lightweight metadata dissection.
  if (opts.isGuest) {
    const guestDeep = normalizeDeepAnalysisJson(null, reel, {
      transcriptFallback: reel.transcript || '',
      analysisDepth: reel.transcript ? 'transcript_only' : 'metadata_only',
      nowIso,
    });
    return { reel, deepAnalysis: guestDeep };
  }

  // Single-flight deduplication across all users saving the same Reel
  const existingFlight = inFlightLayer1.get(shortcode);
  if (existingFlight && !opts.forceLayer1) {
    const shared = await existingFlight;
    return { reel, deepAnalysis: shared };
  }

  const layer1Promise = (async (): Promise<ReelDeepAnalysisJson | null> => {
    const startedAt = new Date(nowMs()).toISOString();
    try {
      await supabase
        .from('global_reels')
        .update({
          deep_analysis_status: 'analyzing',
          deep_analysis_updated_at: startedAt,
        })
        .eq('shortcode', shortcode);
    } catch {
      // Non-fatal
    }

    const aiCtrl = new AbortController();
    const hardTimer = setTimeout(
      () => aiCtrl.abort(new Error('Layer 1 timeout')),
      VAULT_LAYER1_AI_TIMEOUT_MS + VAULT_MEDIA_DOWNLOAD_TIMEOUT_MS + 5_000
    );

    try {
      // Step 1: Best-effort R2 archive prep (never hangs past 20s)
      const ensureVidFn =
        opts.deps?.ensureVideoCached ??
        (async (sc: string) => {
          const res = await ensureReelVideoCached(sc, { allowStreamProxyFallback: true });
          return { videoUrl: res.videoUrl, reel: res.reel };
        });

      if (!reel.video_cached || !reel.video_r2_url) {
        try {
          const cachedRes = await Promise.race([
            ensureVidFn(shortcode),
            new Promise<null>((resolve) =>
              setTimeout(() => resolve(null), VAULT_MEDIA_DOWNLOAD_TIMEOUT_MS)
            ),
          ]);
          if (cachedRes?.reel) {
            reel = { ...reel, ...cachedRes.reel };
          }
        } catch {
          // Continue gracefully with available transcript/thumbnail/caption
        }
      }

      // Step 2: Best-effort transcript fetch if missing
      let transcriptText = cleanStr(reel.transcript || '', 5000);
      if (!transcriptText) {
        try {
          const ensureTr =
            opts.deps?.ensureTranscript ??
            (async (sc: string) => ensureReelTranscript(sc));
          const trRes = await Promise.race([
            ensureTr(shortcode),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 10_000)),
          ]);
          if (trRes?.transcript) {
            transcriptText = cleanStr(trRes.transcript, 5000);
          }
        } catch {
          // Non-fatal
        }
      }

      // Step 3: Download R2 media within strict caps (<= 35 MB, <= 180s, 20s timeout)
      const fetchMedia = opts.deps?.fetchMediaBuffer ?? defaultFetchMediaBuffer;
      let inlineVideo: { base64: string; mimeType: string } | null = null;
      let inlineThumb: { base64: string; mimeType: string } | null = null;

      const resolvedVaultDur = resolveVaultReelDurationSec(reel, transcriptText);
      const durationOk =
        !resolvedVaultDur || resolvedVaultDur <= VAULT_MAX_VIDEO_DURATION_SEC;

      if (reel.video_r2_url && durationOk) {
        const videoMedia = await fetchMedia(reel.video_r2_url, {
          maxBytes: VAULT_MAX_VIDEO_DOWNLOAD_BYTES,
          timeoutMs: VAULT_MEDIA_DOWNLOAD_TIMEOUT_MS,
          signal: aiCtrl.signal,
        });
        if (
          videoMedia &&
          videoMedia.buffer.byteLength > 0 &&
          videoMedia.buffer.byteLength <= MAX_VERTEX_INLINE_MEDIA_BYTES
        ) {
          inlineVideo = {
            base64: videoMedia.buffer.toString('base64'),
            mimeType: videoMedia.mimeType.startsWith('video/')
              ? videoMedia.mimeType
              : 'video/mp4',
          };
        }
      }

      // Fallback to thumbnail visual context when video exceeds inline cap or is unavailable
      if (!inlineVideo && reel.thumb_r2_url) {
        const thumbMedia = await fetchMedia(reel.thumb_r2_url, {
          maxBytes: 4 * 1024 * 1024,
          timeoutMs: 10_000,
          signal: aiCtrl.signal,
        });
        if (thumbMedia && thumbMedia.buffer.byteLength > 0) {
          inlineThumb = {
            base64: thumbMedia.buffer.toString('base64'),
            mimeType: thumbMedia.mimeType.startsWith('image/')
              ? thumbMedia.mimeType
              : 'image/jpeg',
          };
        }
      }

      const analysisDepth: 'full_multimodal' | 'transcript_only' | 'metadata_only' = inlineVideo
        ? 'full_multimodal'
        : transcriptText
          ? 'transcript_only'
          : 'metadata_only';

      const runLayer1 = opts.deps?.runLayer1Ai ?? defaultRunLayer1Ai;
      let rawAi: Record<string, unknown> | null = null;
      try {
        rawAi = await runLayer1({
          reel,
          transcript: transcriptText,
          inlineVideo,
          inlineThumb,
          signal: aiCtrl.signal,
        });
      } catch (err) {
        console.warn(
          `[VaultAutoAnalysis] Layer 1 AI fallback used for ${shortcode}:`,
          err instanceof Error ? err.message : err
        );
      }

      const completedAt = new Date(nowMs()).toISOString();
      const deepAnalysis = normalizeDeepAnalysisJson(rawAi, reel, {
        transcriptFallback: transcriptText,
        analysisDepth: inlineVideo
          ? 'full_multimodal'
          : transcriptText.length >= 20 || Boolean(rawAi && cleanStr(rawAi.transcript, 20))
            ? 'transcript_only'
            : 'metadata_only',
        nowIso: completedAt,
      });

      // Persist Layer 1 to global_reels and backfill empty video_format / transcript / ai_breakdown
      const updatePatch: Record<string, unknown> = {
        deep_analysis_json: deepAnalysis,
        deep_analysis_status: 'ready',
        deep_analysis_updated_at: completedAt,
        updated_at: completedAt,
      };
      if (!reel.transcript && deepAnalysis.transcript) {
        updatePatch.transcript = deepAnalysis.transcript;
      }
      const inferredFormat = normalizeVideoRadarFormat(deepAnalysis.productionSpecs.videoFormat);
      if ((!reel.video_format || String(reel.video_format) === 'unknown') && inferredFormat !== 'all') {
        updatePatch.video_format = inferredFormat;
      }
      if (!reel.ai_breakdown) {
        updatePatch.ai_breakdown = {
          analysisVersion: 2,
          dnaAgnostic: true,
          analysisDepth: deepAnalysis.analysisDepth || analysisDepth,
          hookMechanics: `${deepAnalysis.hookMechanic.type}: ${deepAnalysis.hookMechanic.whyItStopsScroll}`,
          pacingAndRetentionBeats: deepAnalysis.beats.map((b) => ({
            label: b.label,
            startSec: b.startSec,
            endSec: b.endSec,
            purpose: b.retentionRole || b.summary,
            ...(b.visualAction ? { hookOrTransitionCue: b.visualAction } : {}),
          })),
          visualLightingEditingStyle: inlineVideo
            ? `${deepAnalysis.productionSpecs.framing}; ${deepAnalysis.productionSpecs.lighting}; ${deepAnalysis.productionSpecs.pacing}`
            : `Inferred format/pacing: ${deepAnalysis.productionSpecs.pacing}. Visual framing and lighting were not directly inspected from video frames.`,
          storyStructure: deepAnalysis.viralFormula,
          whyItOutperformed: deepAnalysis.hookMechanic.whyItStopsScroll,
          reusableTakeaway: deepAnalysis.viralFormula,
          generatedAt: completedAt,
        };
      }

      await supabase.from('global_reels').update(updatePatch).eq('shortcode', shortcode);
      return deepAnalysis;
    } catch (err) {
      try {
        await supabase
          .from('global_reels')
          .update({
            deep_analysis_status: 'failed',
            deep_analysis_updated_at: new Date(nowMs()).toISOString(),
          })
          .eq('shortcode', shortcode);
      } catch {
        // ignore
      }
      console.warn(
        `[VaultAutoAnalysis] Layer 1 error for ${shortcode}:`,
        err instanceof Error ? err.message : err
      );
      return null;
    } finally {
      clearTimeout(hardTimer);
      inFlightLayer1.delete(shortcode);
    }
  })();

  inFlightLayer1.set(shortcode, layer1Promise);
  const deepAnalysis = await layer1Promise;
  return { reel, deepAnalysis };
}

// ============================================================================
// LAYER 2 EXECUTION (USER DNA ADAPTATION PREP ON `user_vault_reels`)
// ============================================================================

async function runVaultAnalysisJob(job: QueuedVaultJob): Promise<VaultDnaAdaptPrepJson | null> {
  const { userId, profileId, shortcode, isGuest, creatorDna, forceLayer1, forceLayer2, deps } =
    job;
  const supabase = deps?.supabase ?? getReelsSupabaseAdminClient();
  const nowMs = deps?.nowMs ?? Date.now;
  const userShortcodeKey = makeUserShortcodeKey(userId, shortcode);
  const layer2Key = makeLayer2Key(userId, profileId, shortcode);

  if (!supabase || cancelledUserShortcodes.has(userShortcodeKey)) {
    return null;
  }

  const jobCtrl = new AbortController();
  activeAbortControllers.set(layer2Key, jobCtrl);

  const startedIso = new Date(nowMs()).toISOString();
  try {
    // Mark user_vault_reels as analyzing (only if still saved by this user)
    await supabase
      .from('user_vault_reels')
      .update({
        analysis_status: 'analyzing',
        analysis_error: null,
        analysis_started_at: startedIso,
      })
      .eq('user_id', userId)
      .eq('shortcode', shortcode);

    if (cancelledUserShortcodes.has(userShortcodeKey) || jobCtrl.signal.aborted) {
      return null;
    }

    // Load Creator DNA early to check fingerprint cache hit before spending tokens
    const buildCtxFn =
      deps?.buildBrainContextFn ??
      (async (p: {
        userId: string;
        profileId: string;
        creatorDna?: Record<string, unknown> | null;
      }) =>
        buildBrainContext({
          userId: p.userId,
          profileId: p.profileId,
          taskType: 'script_studio',
          creatorDna: p.creatorDna,
        }));

    const brainCtx = await buildCtxFn({ userId, profileId, creatorDna });
    const dnaFingerprint = computeCreatorDnaFingerprint({
      primaryNiche: brainCtx.dna.primaryNiche,
      secondaryNiches: brainCtx.dna.secondaryNiches,
      targetAudience: brainCtx.dna.targetAudience,
      toneOfVoice: brainCtx.dna.toneOfVoice,
      coreOffers: brainCtx.dna.coreOffers,
      gearFormat: brainCtx.dna.gearFormat,
      contentOutputLanguage: brainCtx.dna.contentOutputLanguage,
      tabooWords: brainCtx.dna.tabooWords,
    });

    // Execute Layer 1 (cache-first, single-flight deduped across all users)
    const { reel, deepAnalysis } = await executeLayer1UniversalDissection(shortcode, {
      isGuest,
      forceLayer1,
      deps,
    });

    if (cancelledUserShortcodes.has(userShortcodeKey) || jobCtrl.signal.aborted) {
      return null;
    }

    if (!reel || !deepAnalysis) {
      throw new Error('Could not load Reel dissection context.');
    }

    // Check if Layer 2 is already ready for this exact DNA fingerprint (unless forced)
    if (!forceLayer2) {
      const { data: existingVaultRow } = await supabase
        .from('user_vault_reels')
        .select('analysis_status, dna_fingerprint, dna_adapt_prep_json')
        .eq('user_id', userId)
        .eq('shortcode', shortcode)
        .maybeSingle();

      const existing = existingVaultRow as UserVaultRowRecord | null;
      if (
        existing &&
        normalizeVaultAnalysisStatus(existing.analysis_status) === 'ready' &&
        existing.dna_fingerprint === dnaFingerprint &&
        existing.dna_adapt_prep_json
      ) {
        return existing.dna_adapt_prep_json;
      }
    }

    const nowIso = new Date(nowMs()).toISOString();
    const fallbackPrep = buildDeterministicLayer2Prep({
      reel,
      deepAnalysis,
      brainCtx,
      dnaFingerprint,
      nowIso,
      isLightweightGuestPrep: isGuest,
    });

    let finalPrep: VaultDnaAdaptPrepJson = fallbackPrep;

    // For authenticated users (or explicit test mock), run fast Layer 2 Vertex AI prep
    if (!isGuest || deps?.runLayer2Ai) {
      const layer2Ctrl = new AbortController();
      const onJobAbort = () => layer2Ctrl.abort(jobCtrl.signal.reason);
      jobCtrl.signal.addEventListener('abort', onJobAbort, { once: true });
      const timer = setTimeout(
        () => layer2Ctrl.abort(new Error('Layer 2 AI timeout')),
        VAULT_LAYER2_AI_TIMEOUT_MS
      );

      try {
        const runLayer2 = deps?.runLayer2Ai ?? defaultRunLayer2Ai;
        const rawLayer2 = await runLayer2({
          reel,
          deepAnalysis,
          brainCtx,
          signal: layer2Ctrl.signal,
          uiLanguage: job.uiLanguage,
        });
        if (rawLayer2) {
          finalPrep = normalizeLayer2Prep(rawLayer2, fallbackPrep);
        }
      } catch (err) {
        console.warn(
          `[VaultAutoAnalysis] Layer 2 AI fallback used for ${shortcode}:`,
          err instanceof Error ? err.message : err
        );
      } finally {
        clearTimeout(timer);
        jobCtrl.signal.removeEventListener('abort', onJobAbort);
      }
    }

    if (cancelledUserShortcodes.has(userShortcodeKey) || jobCtrl.signal.aborted) {
      return null;
    }

    const completedIso = new Date(nowMs()).toISOString();
    finalPrep = {
      ...finalPrep,
      dnaFingerprint,
      preparedAt: completedIso,
    };

    // Persist Layer 2 to user_vault_reels strictly scoped to (user_id, shortcode)
    await supabase
      .from('user_vault_reels')
      .update({
        vault_category: finalPrep.vaultCategory,
        vault_tags: finalPrep.vaultTags,
        dna_fingerprint: dnaFingerprint,
        dna_adapt_prep_json: finalPrep,
        analysis_status: 'ready',
        analysis_error: null,
        analysis_completed_at: completedIso,
      })
      .eq('user_id', userId)
      .eq('shortcode', shortcode);

    staleRetryCounts.delete(userShortcodeKey);
    return finalPrep;
  } catch (err) {
    if (cancelledUserShortcodes.has(userShortcodeKey) || jobCtrl.signal.aborted) {
      return null;
    }
    const errMsg = cleanStr(
      err instanceof Error ? err.message : String(err || 'Analysis failed'),
      220
    );
    try {
      await supabase
        .from('user_vault_reels')
        .update({
          analysis_status: 'failed',
          analysis_error: errMsg || 'Background analysis failed. Tap Retry to try again.',
        })
        .eq('user_id', userId)
        .eq('shortcode', shortcode);
    } catch {
      // ignore
    }
    return null;
  } finally {
    activeAbortControllers.delete(layer2Key);
    inFlightLayer2.delete(layer2Key);
  }
}

function drainVaultQueue(maxConcurrent: number): void {
  while (activeJobCount < maxConcurrent && pendingQueue.length > 0) {
    const nextJob = pendingQueue.shift();
    if (!nextJob) break;

    const userShortcodeKey = makeUserShortcodeKey(nextJob.userId, nextJob.shortcode);
    if (cancelledUserShortcodes.has(userShortcodeKey)) {
      nextJob.resolve(null);
      continue;
    }

    activeJobCount += 1;
    void runVaultAnalysisJob(nextJob)
      .then((res) => nextJob.resolve(res))
      .catch(() => nextJob.resolve(null))
      .finally(() => {
        activeJobCount = Math.max(0, activeJobCount - 1);
        drainVaultQueue(maxConcurrent);
      });
  }
}

// ============================================================================
// PUBLIC ENQUEUE, STATUS POLLING & REANALYZE APIs
// ============================================================================

/**
 * Enqueues a non-blocking two-layer Vault background analysis job.
 * Returns immediately with `{ queued, status, promise }` so save routes reply in <150ms.
 */
export function enqueueVaultAutoAnalysis(
  params: EnqueueVaultAnalysisParams,
  deps?: VaultAutoAnalysisDeps
): {
  queued: boolean;
  status: VaultAnalysisStatus;
  reason?: string;
  promise: Promise<VaultDnaAdaptPrepJson | null>;
} {
  const userId = cleanStr(params.userId, 128);
  const profileId = cleanStr(params.profileId || 'default', 120) || 'default';
  const shortcode = cleanStr(params.shortcode, 64);

  if (!userId || !shortcode) {
    return {
      queued: false,
      status: 'idle',
      reason: 'missing_identity_or_shortcode',
      promise: Promise.resolve(null),
    };
  }

  const nowMs = (deps?.nowMs ?? Date.now)();
  const maxConcurrent = Math.max(
    1,
    Math.min(4, deps?.maxConcurrentJobs ?? VAULT_MAX_CONCURRENT_JOBS)
  );
  const maxPerHour = Math.max(
    1,
    deps?.maxHourlyJobsPerUser ?? VAULT_MAX_HOURLY_JOBS_PER_USER
  );

  // Clear any prior unsave cancellation since the user just (re-)saved this Reel
  const userShortcodeKey = makeUserShortcodeKey(userId, shortcode);
  cancelledUserShortcodes.delete(userShortcodeKey);

  const layer2Key = makeLayer2Key(userId, profileId, shortcode);
  const existingFlight = inFlightLayer2.get(layer2Key);
  if (existingFlight && !params.forceLayer1 && !params.forceLayer2) {
    return {
      queued: true,
      status: 'analyzing',
      reason: 'deduped_in_flight',
      promise: existingFlight,
    };
  }

  // Per-user hourly burst protection (prevent rapid-save spam)
  if (!params.skipBurstCheck && !isWithinHourlyUserBurst(userId, nowMs, maxPerHour)) {
    const supabase = deps?.supabase ?? getReelsSupabaseAdminClient();
    if (supabase) {
      void supabase
        .from('user_vault_reels')
        .update({
          analysis_status: 'failed',
          analysis_error: 'Hourly analysis limit reached. Tap Retry Analysis shortly.',
        })
        .eq('user_id', userId)
        .eq('shortcode', shortcode);
    }
    return {
      queued: false,
      status: 'failed',
      reason: 'hourly_burst_limit',
      promise: Promise.resolve(null),
    };
  }

  let resolveOuter!: (value: VaultDnaAdaptPrepJson | null) => void;
  const jobPromise = new Promise<VaultDnaAdaptPrepJson | null>((resolve) => {
    resolveOuter = resolve;
  });
  inFlightLayer2.set(layer2Key, jobPromise);

  pendingQueue.push({
    key: layer2Key,
    userId,
    profileId,
    shortcode,
    isGuest: Boolean(params.isGuest),
    creatorDna: params.creatorDna,
    forceLayer1: Boolean(params.forceLayer1),
    forceLayer2: Boolean(params.forceLayer2),
    uiLanguage: params.uiLanguage,
    deps,
    resolve: resolveOuter,
  });

  // Schedule queue drain asynchronously so callers return immediately
  queueMicrotask(() => drainVaultQueue(maxConcurrent));

  return {
    queued: true,
    status: 'queued',
    promise: jobPromise,
  };
}

/**
 * Fetches live analysis status + hydrated Layer 1 & Layer 2 payloads for a user's saved Vault reels.
 * Strictly scoped to verified `userId`. Automatically detects and safely recovers stale (>4 min)
 * queued/analyzing jobs (capped at 2 auto-retries).
 */
export async function getVaultAnalysisStatuses(
  params: {
    userId: string;
    shortcodes: string[];
    profileId?: string | null;
    isGuest?: boolean;
  },
  deps?: VaultAutoAnalysisDeps
): Promise<Record<string, VaultAnalysisStatusItem>> {
  const userId = cleanStr(params.userId, 128);
  const profileId = cleanStr(params.profileId || 'default', 120) || 'default';
  const cleanCodes = Array.from(
    new Set(
      (params.shortcodes || [])
        .map((c) => cleanStr(c, 64))
        .filter(Boolean)
    )
  ).slice(0, 50);

  const statuses: Record<string, VaultAnalysisStatusItem> = {};
  if (!userId || cleanCodes.length === 0) return statuses;

  const supabase = deps?.supabase ?? getReelsSupabaseAdminClient();
  if (!supabase) return statuses;

  const nowMs = (deps?.nowMs ?? Date.now)();
  const staleMs = deps?.staleJobTimeoutMs ?? VAULT_STALE_JOB_TIMEOUT_MS;

  const [{ data: vaultRows }, { data: globalRows }] = await Promise.all([
    supabase
      .from('user_vault_reels')
      .select(
        'shortcode, analysis_status, analysis_error, analysis_started_at, analysis_completed_at, vault_category, vault_tags, dna_fingerprint, dna_adapt_prep_json'
      )
      .eq('user_id', userId)
      .in('shortcode', cleanCodes),
    supabase
      .from('global_reels')
      .select('shortcode, deep_analysis_json, deep_analysis_status, deep_analysis_updated_at')
      .in('shortcode', cleanCodes),
  ]);

  const deepMap = new Map<
    string,
    { deep_analysis_json?: ReelDeepAnalysisJson | null; deep_analysis_updated_at?: string | null }
  >();
  for (const g of (globalRows || []) as Array<{
    shortcode: string;
    deep_analysis_json?: ReelDeepAnalysisJson | null;
    deep_analysis_updated_at?: string | null;
  }>) {
    if (g.shortcode) {
      deepMap.set(g.shortcode.trim(), g);
    }
  }

  for (const row of (vaultRows || []) as UserVaultRowRecord[]) {
    const sc = cleanStr(row.shortcode, 64);
    if (!sc) continue;

    let status = normalizeVaultAnalysisStatus(row.analysis_status);
    let errorMsg = row.analysis_error ? cleanStr(row.analysis_error, 220) : null;
    const layer2Key = makeLayer2Key(userId, profileId, sc);
    const userShortcodeKey = makeUserShortcodeKey(userId, sc);

    // Stale-job recovery: if DB says queued/analyzing >4 min ago and NOT currently in-flight
    if (
      (status === 'queued' || status === 'analyzing') &&
      !inFlightLayer2.has(layer2Key) &&
      row.analysis_started_at
    ) {
      const startedTs = Date.parse(row.analysis_started_at);
      if (Number.isFinite(startedTs) && nowMs - startedTs >= staleMs) {
        const retries = staleRetryCounts.get(userShortcodeKey) || 0;
        if (retries < VAULT_MAX_STALE_AUTO_RETRIES) {
          staleRetryCounts.set(userShortcodeKey, retries + 1);
          status = 'queued';
          void supabase
            .from('user_vault_reels')
            .update({
              analysis_status: 'queued',
              analysis_error: null,
              analysis_started_at: new Date(nowMs).toISOString(),
            })
            .eq('user_id', userId)
            .eq('shortcode', sc);
          enqueueVaultAutoAnalysis(
            {
              userId,
              profileId,
              shortcode: sc,
              isGuest: params.isGuest,
              skipBurstCheck: true,
            },
            deps
          );
        } else {
          status = 'failed';
          errorMsg = 'Analysis timed out. Tap Retry Analysis to try again.';
          void supabase
            .from('user_vault_reels')
            .update({
              analysis_status: 'failed',
              analysis_error: errorMsg,
            })
            .eq('user_id', userId)
            .eq('shortcode', sc);
        }
      }
    }

    const deepEntry = deepMap.get(sc);
    const deepAnalysis = isValidDeepAnalysisJson(deepEntry?.deep_analysis_json)
      ? deepEntry!.deep_analysis_json
      : null;
    const dnaAdaptPrep =
      row.dna_adapt_prep_json && typeof row.dna_adapt_prep_json === 'object'
        ? row.dna_adapt_prep_json
        : null;

    statuses[sc] = {
      shortcode: sc,
      status,
      vaultCategory: row.vault_category ? normalizeVaultCategory(row.vault_category) : null,
      vaultTags: normalizeVaultTags(row.vault_tags, 5),
      hasAdaptPrep: Boolean(status === 'ready' && dnaAdaptPrep),
      dnaFingerprint: row.dna_fingerprint ? cleanStr(row.dna_fingerprint, 64) : null,
      dnaAdaptPrep,
      deepAnalysis,
      error: errorMsg,
      updatedAt:
        row.analysis_completed_at ||
        row.analysis_started_at ||
        deepEntry?.deep_analysis_updated_at ||
        null,
    };
  }

  return statuses;
}

/**
 * Re-triggers background analysis for a user's Vault Reel.
 * Strictly checks Vault ownership (`user_id`, `shortcode`).
 * Reuses ready Layer 1 automatically unless `forceLayer1` is requested.
 */
export async function reanalyzeVaultReel(
  params: {
    userId: string;
    profileId?: string | null;
    shortcode: string;
    isGuest?: boolean;
    creatorDna?: Record<string, unknown> | null;
    forceLayer1?: boolean;
    uiLanguage?: UiLanguage;
  },
  deps?: VaultAutoAnalysisDeps
): Promise<{
  ok: boolean;
  shortcode: string;
  analysisStatus: VaultAnalysisStatus;
  error?: string;
}> {
  const userId = cleanStr(params.userId, 128);
  const profileId = cleanStr(params.profileId || 'default', 120) || 'default';
  const shortcode = cleanStr(params.shortcode, 64);
  if (!userId || !shortcode) {
    return {
      ok: false,
      shortcode,
      analysisStatus: 'failed',
      error: 'Valid userId and shortcode are required.',
    };
  }

  const supabase = deps?.supabase ?? getReelsSupabaseAdminClient();
  if (!supabase) {
    return {
      ok: false,
      shortcode,
      analysisStatus: 'failed',
      error: 'Database client is not configured.',
    };
  }

  const { data: vaultRow } = await supabase
    .from('user_vault_reels')
    .select('shortcode')
    .eq('user_id', userId)
    .eq('shortcode', shortcode)
    .maybeSingle();

  if (!vaultRow) {
    return {
      ok: false,
      shortcode,
      analysisStatus: 'idle',
      error: 'Reel not found in your Vault.',
    };
  }

  const nowIso = new Date((deps?.nowMs ?? Date.now)()).toISOString();
  staleRetryCounts.delete(makeUserShortcodeKey(userId, shortcode));

  await supabase
    .from('user_vault_reels')
    .update({
      analysis_status: 'queued',
      analysis_error: null,
      analysis_started_at: nowIso,
    })
    .eq('user_id', userId)
    .eq('shortcode', shortcode);

  const enqueued = enqueueVaultAutoAnalysis(
    {
      userId,
      profileId,
      shortcode,
      isGuest: params.isGuest,
      creatorDna: params.creatorDna,
      forceLayer1: Boolean(params.forceLayer1),
      forceLayer2: true,
      uiLanguage: params.uiLanguage,
    },
    deps
  );

  return {
    ok: enqueued.queued,
    shortcode,
    analysisStatus: enqueued.status,
    ...(enqueued.reason && !enqueued.queued ? { error: enqueued.reason } : {}),
  };
}
