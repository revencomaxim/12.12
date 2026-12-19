import { Type } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  executeRoutedGenerateContent,
  TIER_2_CREATIVE_MODEL,
} from '../aiRouter.ts';
import {
  getEphemeralMediaUrls,
  getSupabaseAdminClient,
  type GlobalReelRow,
} from '../reelsDatabaseService.ts';
import {
  attachCachedFormatsToSearchTags,
  CANONICAL_VIDEO_RADAR_FORMAT_IDS,
  classifyReelVideoFormat,
  normalizeStoredVideoFormat,
  type ClassifiableReelLike,
  type VideoRadarFormatId,
  type VideoRadarFormatSource,
  type VideoRadarStoredFormat,
} from '../../utils/videoRadarFormats.ts';

export const VISION_CLASSIFIER_CONCURRENCY = 3;
export const VISION_CLASSIFIER_TIMEOUT_MS = 18_000;
export const VISION_CLASSIFIER_MAX_PER_CYCLE = 24;
export const VISION_BACKFILL_MAX_PER_CYCLE = 12;
const VISION_BACKFILL_COOLDOWN_MS = 2 * 60_000; // 2 minutes between bounded backfill sweeps
const THUMB_FETCH_TIMEOUT_MS = 3_000;
const THUMB_TOTAL_BUDGET_MS = 4_500;
const FAILED_SHORTCODE_COOLDOWN_MS = 10 * 60_000; // 10 min backoff after timeout/abort
const MAX_THUMB_BYTES = 2 * 1024 * 1024; // 2 MB cap per thumbnail

export interface DeterministicFormatResult {
  format: VideoRadarStoredFormat;
  secondaryFormat?: VideoRadarFormatId;
  confidence: number;
  source: VideoRadarFormatSource;
}

export interface VisionFormatRawResponse {
  format: string;
  confidence: number;
  has_visible_speaker: boolean;
  is_music_broll: boolean;
}

export interface VisionFormatClassificationResult {
  shortcode: string;
  format: VideoRadarStoredFormat;
  confidence: number;
  source: 'ai_vision' | 'ai_text';
  hasVisibleSpeaker: boolean;
  isMusicBroll: boolean;
  persisted: boolean;
}

export interface VisionClassifierInputReel extends ClassifiableReelLike {
  shortcode: string;
  thumb_r2_url?: string | null;
  thumb_source_url?: string | null;
}

export interface VisionModelInvokeArgs {
  model: typeof TIER_2_CREATIVE_MODEL;
  provider: 'vertex_ai';
  prompt: string;
  imageBase64: string | null;
  imageMimeType: string | null;
  signal: AbortSignal;
  timeoutMs: number;
}

export interface VisionClassifierDependencies {
  supabase?: SupabaseClient | null;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  concurrency?: number;
  maxItems?: number;
  /** Override Vertex AI Vision invocation for deterministic unit tests */
  visionModelImpl?: (args: VisionModelInvokeArgs) => Promise<string | VisionFormatRawResponse>;
}

const inFlightVisionShortcodes = new Set<string>();
const failedShortcodeCooldowns = new Map<string, number>();
let inFlightBackfillPromise: Promise<VisionFormatClassificationResult[]> | null = null;
let lastBackfillAtMs = 0;

export function clearFormatClassifierStateForTests(): void {
  inFlightVisionShortcodes.clear();
  failedShortcodeCooldowns.clear();
  inFlightBackfillPromise = null;
  lastBackfillAtMs = 0;
}

function isAbortOrTimeoutError(err: unknown): boolean {
  if (!err) return false;
  if (typeof err === 'object' && 'name' in err) {
    const name = String((err as { name?: unknown }).name || '');
    if (name === 'AbortError' || name === 'TimeoutError') return true;
  }
  const msg = err instanceof Error ? err.message : String(err);
  return /abort|timeout|timed out|deadline exceeded/i.test(msg);
}

function markShortcodeFailureCooldown(shortcode: string): void {
  if (!shortcode) return;
  const now = Date.now();
  failedShortcodeCooldowns.set(shortcode, now + FAILED_SHORTCODE_COOLDOWN_MS);
  if (failedShortcodeCooldowns.size > 500) {
    for (const [key, expiresAt] of failedShortcodeCooldowns.entries()) {
      if (expiresAt <= now) failedShortcodeCooldowns.delete(key);
    }
  }
}

function isShortcodeInFailureCooldown(shortcode: string): boolean {
  const expiresAt = failedShortcodeCooldowns.get(shortcode);
  if (!expiresAt) return false;
  if (expiresAt <= Date.now()) {
    failedShortcodeCooldowns.delete(shortcode);
    return false;
  }
  return true;
}

export function getFormatClassifierStateForTests(): {
  inFlightShortcodes: number;
  backfillRunning: boolean;
} {
  return {
    inFlightShortcodes: inFlightVisionShortcodes.size,
    backfillRunning: inFlightBackfillPromise !== null,
  };
}

/**
 * Tier A — Fast (<1ms) deterministic pre-tagger used during scraping and synchronous reads.
 * Never defaults ambiguous/unknown clips to `talking_head`; returns `'unclassified'` instead.
 */
export function classifyReelFormatDeterministic(
  reel: ClassifiableReelLike,
  options?: { ignoreCachedFormat?: boolean }
): DeterministicFormatResult {
  const cls = classifyReelVideoFormat(reel, options);
  return {
    format: cls.primaryFormat,
    ...(cls.secondaryFormat ? { secondaryFormat: cls.secondaryFormat } : {}),
    confidence: cls.numericConfidence,
    source: cls.formatSource,
  };
}

function clampConfidence(val: unknown, fallback = 0.7): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1, Math.round(n * 100) / 100));
}

function isAllowedThumbUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

async function fetchThumbnailInlineData(
  reel: VisionClassifierInputReel,
  fetchImpl: typeof fetch
): Promise<{ base64: string; mimeType: string } | null> {
  const ephemeral = getEphemeralMediaUrls(reel.shortcode);
  const candidateUrls = [
    isAllowedThumbUrl(reel.thumb_r2_url),
    isAllowedThumbUrl(reel.thumb_source_url),
    isAllowedThumbUrl(ephemeral.thumbUrl),
  ].filter((u): u is string => Boolean(u));

  const deadlineMs = Date.now() + THUMB_TOTAL_BUDGET_MS;

  for (const url of candidateUrls) {
    const remainingBudgetMs = deadlineMs - Date.now();
    if (remainingBudgetMs < 350) return null;

    const perAttemptMs = Math.min(THUMB_FETCH_TIMEOUT_MS, remainingBudgetMs);
    const thumbController = new AbortController();
    const timer = setTimeout(() => {
      try {
        thumbController.abort();
      } catch {
        // ignore
      }
    }, perAttemptMs);

    try {
      const resp = await fetchImpl(url, {
        method: 'GET',
        signal: thumbController.signal,
        headers: {
          Accept: 'image/jpeg,image/png,image/webp,image/*;q=0.8',
          'User-Agent': 'YouTuMax-RadarClassifier/2.0',
        },
      });
      if (!resp.ok) continue;
      const contentType = (resp.headers.get('content-type') || 'image/jpeg')
        .split(';')[0]
        .trim()
        .toLowerCase();
      if (!contentType.startsWith('image/')) continue;
      const buf = Buffer.from(await resp.arrayBuffer());
      if (buf.length === 0 || buf.length > MAX_THUMB_BYTES) continue;
      return {
        base64: buf.toString('base64'),
        mimeType: contentType,
      };
    } catch {
      // Try next candidate URL gracefully
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

function buildVisionClassificationPrompt(reel: VisionClassifierInputReel): string {
  const allowedSlugs = [...CANONICAL_VIDEO_RADAR_FORMAT_IDS, 'unclassified'].join(', ');
  const audioDesc =
    reel.audio_is_original === true
      ? `Original spoken/ambient audio${reel.audio_title ? ` ("${reel.audio_title}")` : ''}`
      : reel.audio_is_original === false
        ? `Licensed/trending music track${reel.audio_title ? ` ("${reel.audio_title}"${reel.audio_artist ? ` by ${reel.audio_artist}` : ''})` : ''}`
        : reel.audio_title
          ? `Audio track: "${reel.audio_title}"${reel.audio_artist ? ` by ${reel.audio_artist}` : ''}`
          : 'Unknown audio';

  const lines = [
    'Classify this short-form Instagram Reel into ONE canonical video format slug.',
    `Allowed format slugs: ${allowedSlugs}`,
    '',
    'Strict classification rules:',
    '- "talking_head": ONLY when a visible person is speaking directly to the camera (face/upper-body framed speaking to viewer). NEVER label pure B-roll, recipe/food shots, scenery, product shots, text-over-music clips, or behind-the-scenes lighting/gear clips as "talking_head" even if the caption uses first-person pronouns ("I", "my", "you").',
    '- "cinematic_broll": Visual-first footage, B-roll set to music, aesthetic montage, moody edits, behind-the-scenes (BTS) lighting/camera/set footage without a direct-to-camera speaker, slow-mo/speed ramps, or text-overlay B-roll.',
    '- "voiceover_broll": Narrated voiceover layered over lifestyle/process/B-roll footage (spoken narration, no direct-to-camera talking head).',
    '- "before_after": Raw-to-final, unedited-to-graded, or clear transformation/makeover.',
    '- "tutorial_breakdown": Step-by-step walkthrough, editing screen recording, or explicit how-to demonstration.',
    '- "pov_day_in_life": First-person POV moment, daily routine, or mini-vlog.',
    '- "storytelling_minidoc": Narrative arc, origin story, or mini-documentary.',
    '- "split_screen_comparison": Side-by-side comparison, green-screen reaction, or X vs Y.',
    '- "street_interview": Public microphone interview, podcast clip, or 2-person Q&A.',
    '- "listicle_tips": Numbered rapid tips or checklist format.',
    '- "skit_character": Acted comedy skit or character roleplay.',
    '- "unclassified": Only if truly impossible to determine.',
    '',
    'Metadata:',
    `Title: ${String(reel.title || '').slice(0, 180)}`,
    `Caption: ${String(reel.caption || '').slice(0, 500)}`,
    `Audio: ${audioDesc}`,
    `Duration: ${typeof reel.duration_sec === 'number' && reel.duration_sec > 0 ? `${Math.round(reel.duration_sec)}s` : 'Unknown'}`,
    ...(reel.transcript
      ? [`Transcript excerpt: ${String(reel.transcript).slice(0, 320)}`]
      : []),
    '',
    'Return ONLY a flat JSON object with keys: format, confidence (0.0-1.0), has_visible_speaker (boolean), is_music_broll (boolean).',
  ];
  return lines.join('\n');
}

function extractResponseText(response: unknown): string {
  if (!response || typeof response !== 'object') return '';
  const rec = response as Record<string, unknown>;
  if (typeof rec.text === 'string' && rec.text.trim()) return rec.text;
  const candidates = Array.isArray(rec.candidates) ? rec.candidates : [];
  for (const cand of candidates) {
    const content = cand && typeof cand === 'object' ? (cand as Record<string, unknown>).content : null;
    const parts = content && typeof content === 'object' && Array.isArray((content as Record<string, unknown>).parts)
      ? ((content as Record<string, unknown>).parts as Array<Record<string, unknown>>)
      : [];
    const joined = parts
      .map((p) => (typeof p?.text === 'string' ? p.text : ''))
      .filter(Boolean)
      .join('\n');
    if (joined.trim()) return joined;
  }
  return '';
}

function parseVisionJsonResponse(
  raw: string | VisionFormatRawResponse
): {
  format: VideoRadarStoredFormat;
  confidence: number;
  hasVisibleSpeaker: boolean;
  isMusicBroll: boolean;
} | null {
  let obj: Record<string, unknown> | null = null;
  if (typeof raw === 'string') {
    const trimmed = raw
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    if (!trimmed) return null;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        obj = parsed as Record<string, unknown>;
      }
    } catch {
      const match = trimmed.match(/\{[\s\S]*\}/);
      if (match) {
        try {
          const parsed = JSON.parse(match[0]);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            obj = parsed as Record<string, unknown>;
          }
        } catch {
          return null;
        }
      }
    }
  } else if (raw && typeof raw === 'object') {
    obj = raw as unknown as Record<string, unknown>;
  }

  if (!obj) return null;

  let format = normalizeStoredVideoFormat(obj.format);
  const confidence = clampConfidence(obj.confidence, 0.75);
  const hasVisibleSpeaker = Boolean(obj.has_visible_speaker);
  const isMusicBroll = Boolean(obj.is_music_broll);

  // Hard multimodal guardrail: pure music B-roll with no visible speaker must NEVER be tagged talking_head
  if (isMusicBroll && !hasVisibleSpeaker && format === 'talking_head') {
    format = 'cinematic_broll';
  }
  // Low-confidence AI guess stays unclassified instead of polluting strict single-format filters
  if (confidence < 0.45) {
    format = 'unclassified';
  }

  return {
    format,
    confidence,
    hasVisibleSpeaker,
    isMusicBroll,
  };
}

async function persistVisionClassificationToSupabase(
  supabase: SupabaseClient | null,
  reel: VisionClassifierInputReel,
  result: { format: VideoRadarStoredFormat; confidence: number; source: 'ai_vision' | 'ai_text' }
): Promise<boolean> {
  if (!supabase || !reel.shortcode) return false;
  const nextSearchTags = attachCachedFormatsToSearchTags(reel.search_tags, {
    primaryFormat: result.format,
  });
  const nowIso = new Date().toISOString();

  const fullUpdate: Record<string, unknown> = {
    video_format: result.format,
    format_source: result.source,
    format_confidence: result.confidence,
    search_tags: nextSearchTags,
    updated_at: nowIso,
  };

  try {
    const { error } = await supabase
      .from('global_reels')
      .update(fullUpdate)
      .eq('shortcode', reel.shortcode);
    if (!error) return true;

    const msg = String(error.message || '').toLowerCase();
    if (msg.includes('format_source') || msg.includes('format_confidence')) {
      // Graceful fallback if DB columns aren't migrated yet
      const fallbackUpdate: Record<string, unknown> = {
        video_format: result.format,
        search_tags: nextSearchTags,
        updated_at: nowIso,
      };
      const { error: fbErr } = await supabase
        .from('global_reels')
        .update(fallbackUpdate)
        .eq('shortcode', reel.shortcode);
      if (fbErr) {
        console.warn(
          `[FormatClassifier] Fallback format update failed for ${reel.shortcode}:`,
          fbErr.message
        );
      }
      return !fbErr;
    }
    console.warn(
      `[FormatClassifier] Failed to persist format update for ${reel.shortcode}:`,
      error.message
    );
    return false;
  } catch (err) {
    console.warn(
      `[FormatClassifier] Unexpected DB error persisting format for ${reel.shortcode}:`,
      err instanceof Error ? err.message : String(err)
    );
    return false;
  }
}

async function classifySingleReelWithVision(
  reel: VisionClassifierInputReel,
  deps: {
    supabase: SupabaseClient | null;
    fetchImpl: typeof fetch;
    timeoutMs: number;
    visionModelImpl?: VisionClassifierDependencies['visionModelImpl'];
  }
): Promise<VisionFormatClassificationResult | null> {
  // Fetch thumbnail inside its own isolated budget BEFORE starting the Vision model timer
  // so slow/expired Instagram CDN thumbnails never starve or abort the Vertex AI call.
  const thumb = await fetchThumbnailInlineData(reel, deps.fetchImpl);
  const prompt = buildVisionClassificationPrompt(reel);

  const controller = new AbortController();
  const timer = setTimeout(() => {
    try {
      controller.abort();
    } catch {
      // ignore
    }
  }, deps.timeoutMs);

  try {
    let rawModelOutput: string | VisionFormatRawResponse;
    if (deps.visionModelImpl) {
      rawModelOutput = await deps.visionModelImpl({
        model: TIER_2_CREATIVE_MODEL,
        provider: 'vertex_ai',
        prompt,
        imageBase64: thumb?.base64 ?? null,
        imageMimeType: thumb?.mimeType ?? null,
        signal: controller.signal,
        timeoutMs: deps.timeoutMs,
      });
    } else {
      const parts: Array<Record<string, unknown>> = [];
      if (thumb) {
        parts.push({
          inlineData: {
            mimeType: thumb.mimeType,
            data: thumb.base64,
          },
        });
      }
      parts.push({ text: prompt });

      const routed = await executeRoutedGenerateContent({
        task: 'title-tag-extract',
        provider: 'vertex_ai',
        singleModelProbe: {
          model: TIER_2_CREATIVE_MODEL,
          thinkingLevel: 'minimal',
        },
        signal: controller.signal,
        timeoutMs: deps.timeoutMs,
        disableCrossProviderFailover: true,
        params: {
          contents: [{ role: 'user', parts }],
          config: {
            temperature: 0.1,
            maxOutputTokens: 160,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                format: { type: Type.STRING },
                confidence: { type: Type.NUMBER },
                has_visible_speaker: { type: Type.BOOLEAN },
                is_music_broll: { type: Type.BOOLEAN },
              },
              required: ['format', 'confidence', 'has_visible_speaker', 'is_music_broll'],
            },
          },
        },
      });
      rawModelOutput = extractResponseText(routed.response);
    }

    const parsed = parseVisionJsonResponse(rawModelOutput);
    if (!parsed) return null;

    // Never mark a reel as `ai_vision` when no thumbnail image was actually fetched — keep `'ai_text'`
    // so the row stays eligible for real multimodal Vision upgrade once a thumbnail is available.
    const effectiveSource: 'ai_vision' | 'ai_text' = thumb ? 'ai_vision' : 'ai_text';

    const persisted = await persistVisionClassificationToSupabase(deps.supabase, reel, {
      format: parsed.format,
      confidence: parsed.confidence,
      source: effectiveSource,
    });

    return {
      shortcode: reel.shortcode,
      format: parsed.format,
      confidence: parsed.confidence,
      source: effectiveSource,
      hasVisibleSpeaker: parsed.hasVisibleSpeaker,
      isMusicBroll: parsed.isMusicBroll,
      persisted,
    };
  } catch (err) {
    markShortcodeFailureCooldown(reel.shortcode);
    if (isAbortOrTimeoutError(err)) {
      // Background Tier B enrichment timed out; reel keeps its Tier A classification and cools down cleanly.
      return null;
    }
    console.warn(
      `[FormatClassifier] Vision classification skipped for ${reel.shortcode}:`,
      err instanceof Error ? err.message : String(err)
    );
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Tier B — Async Vertex AI (`gemini-3.8-flash`) multimodal format classifier.
 * Runs with bounded concurrency (default 3), isolated thumbnail fetch budget,
 * dedicated 18s AbortController timeout for the Vision model, per-cycle cap (max 24 reels),
 * and per-shortcode single-flight + failure-cooldown deduplication.
 *
 * CRITICAL: NEVER await this inside synchronous user feed reads (`POST /api/reels/feed`
 * or `POST /api/reels/load-more`). Always run inside background scout / backfill workers.
 */
export async function classifyReelsFormatWithVision(
  reels: VisionClassifierInputReel[],
  deps?: VisionClassifierDependencies
): Promise<VisionFormatClassificationResult[]> {
  if (!Array.isArray(reels) || reels.length === 0) return [];

  const maxItems = Math.max(
    1,
    Math.min(VISION_CLASSIFIER_MAX_PER_CYCLE, deps?.maxItems ?? VISION_CLASSIFIER_MAX_PER_CYCLE)
  );
  const concurrency = Math.max(1, Math.min(6, deps?.concurrency ?? VISION_CLASSIFIER_CONCURRENCY));
  const timeoutMs = Math.max(1_000, Math.min(30_000, deps?.timeoutMs ?? VISION_CLASSIFIER_TIMEOUT_MS));
  const supabase = deps?.supabase !== undefined ? deps.supabase : getSupabaseAdminClient();
  const fetchImpl = deps?.fetchImpl ?? fetch;

  // Select eligible reels not already verified by ai_vision, not in flight, and not cooling down
  const queue: VisionClassifierInputReel[] = [];
  const seenInBatch = new Set<string>();
  for (const reel of reels) {
    const code = String(reel.shortcode || '').trim();
    if (!code || seenInBatch.has(code)) continue;
    if (reel.format_source === 'ai_vision') continue;
    if (inFlightVisionShortcodes.has(code)) continue;
    if (isShortcodeInFailureCooldown(code)) continue;
    seenInBatch.add(code);
    queue.push(reel);
    if (queue.length >= maxItems) break;
  }

  if (queue.length === 0) return [];

  for (const r of queue) {
    inFlightVisionShortcodes.add(r.shortcode);
  }

  const results: VisionFormatClassificationResult[] = [];
  let cursor = 0;

  const worker = async () => {
    while (cursor < queue.length) {
      const idx = cursor;
      cursor += 1;
      const reel = queue[idx];
      if (!reel) break;
      try {
        const res = await classifySingleReelWithVision(reel, {
          supabase,
          fetchImpl,
          timeoutMs,
          visionModelImpl: deps?.visionModelImpl,
        });
        if (res) results.push(res);
      } finally {
        inFlightVisionShortcodes.delete(reel.shortcode);
      }
    }
  };

  const workerCount = Math.min(concurrency, queue.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}

/**
 * Fire-and-forget wrapper for background scouts: schedules async Vision classification
 * without blocking the caller.
 */
export function triggerBackgroundFormatClassification(
  reels: VisionClassifierInputReel[],
  deps?: VisionClassifierDependencies
): void {
  if (!Array.isArray(reels) || reels.length === 0) return;
  void classifyReelsFormatWithVision(reels, deps).catch((err) => {
    console.warn(
      '[FormatClassifier] Background classification error:',
      err instanceof Error ? err.message : String(err)
    );
  });
}

const BACKFILL_SELECT_WITH_SOURCE_THUMB =
  'shortcode, title, caption, transcript, thumb_r2_url, thumb_source_url, media_unavailable, search_tags, trend_keywords, video_format, format_source, format_confidence, duration_sec, audio_title, audio_artist, audio_is_original';

const BACKFILL_SELECT_NO_SOURCE_THUMB =
  'shortcode, title, caption, transcript, thumb_r2_url, media_unavailable, search_tags, trend_keywords, video_format, format_source, format_confidence, duration_sec, audio_title, audio_artist, audio_is_original';

const BACKFILL_SELECT_LEGACY =
  'shortcode, title, caption, transcript, thumb_r2_url, media_unavailable, search_tags, trend_keywords, video_format';

async function fetchBackfillBatchWithSingleOr(
  supabase: SupabaseClient,
  orFilter: string,
  fetchLimit: number
): Promise<VisionClassifierInputReel[]> {
  // Use strictly ONE `.or(...)` clause per query (never chain double `.or()` on PostgREST!)
  const runSelect = async (columns: string) =>
    supabase
      .from('global_reels')
      .select(columns)
      .or(orFilter)
      .order('views', { ascending: false, nullsFirst: false })
      .limit(fetchLimit);

  let { data, error } = await runSelect(BACKFILL_SELECT_WITH_SOURCE_THUMB);
  if (error) {
    const errMsg = String(error.message || '').toLowerCase();
    if (errMsg.includes('thumb_source_url')) {
      ({ data, error } = await runSelect(BACKFILL_SELECT_NO_SOURCE_THUMB));
    }
  }
  if (error) {
    const errMsg = String(error.message || '').toLowerCase();
    if (
      errMsg.includes('format_source') ||
      errMsg.includes('audio_') ||
      errMsg.includes('duration_sec')
    ) {
      if (!orFilter.includes('format_source')) {
        ({ data, error } = await runSelect(BACKFILL_SELECT_LEGACY));
      }
    }
  }
  if (error) {
    console.warn(`[FormatClassifier] Backfill query warning (${orFilter}):`, error.message);
    return [];
  }
  if (!Array.isArray(data)) return [];

  return (data as unknown as Array<VisionClassifierInputReel & { media_unavailable?: boolean | null }>).filter(
    (row) => row.media_unavailable !== true && row.format_source !== 'ai_vision'
  );
}

/**
 * Bounded background backfill: scans up to 12 existing `unclassified`, `heuristic`, or `ai_text`
 * reels in `global_reels` per cycle using clean sequential single-`.or()` queries (no chained double `.or()`),
 * selecting both `thumb_r2_url` and `thumb_source_url`, and upgrading them via Vertex AI `gemini-3.8-flash` Vision.
 * Protected by single-flight lock + 2-minute cooldown.
 */
export function triggerBackgroundFormatBackfill(
  deps?: VisionClassifierDependencies & { forceBypassCooldown?: boolean }
): { triggered: boolean; promise: Promise<VisionFormatClassificationResult[]> | null } {
  if (inFlightBackfillPromise) {
    return { triggered: true, promise: inFlightBackfillPromise };
  }
  const now = Date.now();
  if (!deps?.forceBypassCooldown && now - lastBackfillAtMs < VISION_BACKFILL_COOLDOWN_MS) {
    return { triggered: false, promise: null };
  }

  const supabase = deps?.supabase !== undefined ? deps.supabase : getSupabaseAdminClient();
  if (!supabase) {
    return { triggered: false, promise: null };
  }

  lastBackfillAtMs = now;
  const maxItems = Math.max(
    1,
    Math.min(VISION_BACKFILL_MAX_PER_CYCLE, deps?.maxItems ?? VISION_BACKFILL_MAX_PER_CYCLE)
  );
  const queryLimit = Math.min(48, maxItems * 2);

  const runPromise = (async (): Promise<VisionFormatClassificationResult[]> => {
    try {
      // Pass 1: Prioritize rows missing a format (`video_format IS NULL` or `'unclassified'`)
      const unclassifiedRows = await fetchBackfillBatchWithSingleOr(
        supabase,
        'video_format.is.null,video_format.eq.unclassified',
        queryLimit
      );

      const combined: VisionClassifierInputReel[] = [];
      const seenCodes = new Set<string>();
      for (const row of unclassifiedRows) {
        const code = String(row.shortcode || '').trim();
        if (!code || seenCodes.has(code)) continue;
        seenCodes.add(code);
        combined.push(row);
        if (combined.length >= maxItems) break;
      }

      // Pass 2: Reclassify `heuristic` and text-only `ai_text` rows so mislabeled reels self-heal
      if (combined.length < maxItems) {
        const heuristicRows = await fetchBackfillBatchWithSingleOr(
          supabase,
          'format_source.is.null,format_source.eq.heuristic,format_source.eq.ai_text',
          queryLimit
        );
        for (const row of heuristicRows) {
          const code = String(row.shortcode || '').trim();
          if (!code || seenCodes.has(code)) continue;
          seenCodes.add(code);
          combined.push(row);
          if (combined.length >= maxItems) break;
        }
      }

      if (combined.length === 0) return [];
      return await classifyReelsFormatWithVision(combined, {
        ...deps,
        supabase,
        maxItems,
      });
    } catch (err) {
      console.warn(
        '[FormatClassifier] Background backfill error:',
        err instanceof Error ? err.message : String(err)
      );
      return [];
    } finally {
      inFlightBackfillPromise = null;
    }
  })();

  inFlightBackfillPromise = runPromise;
  return { triggered: true, promise: runPromise };
}
