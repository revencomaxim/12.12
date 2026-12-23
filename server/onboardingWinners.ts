import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Router, type Request, type Response } from 'express';
import { createPartFromUri, Type } from '@google/genai';
import { hasAnyScrapeCreatorsKey, scrapeCreatorsFetch } from './scrapeCreatorsPool.ts';
import {
  AllIgProvidersExhaustedError,
  hasNonScIgProviderConfigured,
  igGetPost,
  igGetUserReels,
  IgProviderError,
  normalizedReelToLegacyRawItem,
} from './services/igProviders/index.ts';
import {
  createDailyQuotaMiddleware,
  requireVerifiedUserOrGuest,
  type AuthRequest,
} from '../src/middleware/auth.ts';
import {
  getActiveAiRouterContext,
  getGenAIClient as getRouterGenAIClient,
  resolveEffectiveProviderAndKey,
  safeStructuredCall,
  validateVertexInlineMediaBytes,
} from '../src/services/aiRouter.ts';
import {
  parseScrapeCreatorsUserReelsPayload,
  type ParsedScrapeCreatorsReel,
} from '../src/services/reelsDatabaseService.ts';
import { stripLeadingAt } from '../src/utils/handleUtils.ts';
import {
  detectVideoPlatformFromUrl,
  evaluateLinkExtractionReadiness,
  extractYouTubeVideoId,
  hasGenuineSpokenTranscript,
  type VideoLinkPlatform,
} from '../src/utils/videoAnalyzerLinkUtils.ts';
import {
  rankInstagramTopReels,
  sanitizePersonalWinner,
  synthesizeViralInsightsFromWinners,
  type PersonalWinnerAnalysisSource,
  type PersonalWinnerPlatform,
  type PersonalWinnerRecord,
  type RawScannedReelInput,
  type ScannedInstagramReel,
} from '../src/utils/personalWinnersUtils.ts';
import {
  buildAiLanguageDirective,
  getRequestUiLanguage,
  localizeServerError,
} from './requestLanguage.ts';
import type { UiLanguage } from '../src/i18n/supportedLanguages.ts';

export const MAX_ONBOARDING_VIDEO_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MB
const MAX_INLINE_CDN_VIDEO_BYTES = 35 * 1024 * 1024; // 35 MB direct CDN download cap

const ALLOWED_VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.webm']);
const ALLOWED_VIDEO_MIMES: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
};

export interface OnboardingWinnerCreatorDna {
  niche?: string;
  targetAudience?: string;
  coreOffer?: string;
  brandVoices?: string[];
  tabooWords?: string[];
  contentOutputLanguage?: string;
}

export interface InstagramTopReelsErrorResponse {
  ok: false;
  code: 'private_account' | 'not_found' | 'no_reels' | 'upstream_timeout' | 'invalid_handle';
  message: string;
  handle: string;
  reels: [];
  creatorMedianViews: 0;
}

export interface InstagramTopReelsSuccessResponse {
  ok: true;
  handle: string;
  creatorMedianViews: number;
  scannedCount: number;
  reels: ScannedInstagramReel[];
}

export type InstagramTopReelsResponse =
  | InstagramTopReelsSuccessResponse
  | InstagramTopReelsErrorResponse;

/**
 * Proxies Instagram / Facebook CDN thumbnail URLs through the app's SSRF-guarded
 * image proxy so browser `<img>` tags never break with CDN 403/referrer errors.
 */
export function buildProxiedInstagramThumbnailUrl(rawUrl: string | null | undefined): string | null {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/api/board/image-proxy?')) return trimmed;
  if (!/^https:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (
      host.endsWith('cdninstagram.com') ||
      host.endsWith('fbcdn.net') ||
      host.endsWith('instagram.com')
    ) {
      return `/api/board/image-proxy?url=${encodeURIComponent(trimmed)}`;
    }
    return trimmed;
  } catch {
    return null;
  }
}

/**
 * Extracts duration in seconds from raw ScrapeCreators user reels items keyed by shortcode.
 */
export function extractDurationMapFromScrapeCreatorsPayload(payload: unknown): Map<string, number> {
  const map = new Map<string, number>();
  if (!payload || typeof payload !== 'object') return map;
  const root = payload as Record<string, unknown>;
  const data =
    root.data && typeof root.data === 'object' && !Array.isArray(root.data)
      ? (root.data as Record<string, unknown>)
      : root;

  const rawArray =
    (Array.isArray(root.items) && root.items) ||
    (Array.isArray(data.items) && data.items) ||
    (Array.isArray(root.reels) && root.reels) ||
    (Array.isArray(data.reels) && data.reels) ||
    (Array.isArray(root.medias) && root.medias) ||
    (Array.isArray(data.medias) && data.medias) ||
    (Array.isArray(root.posts) && root.posts) ||
    (Array.isArray(data.posts) && data.posts) ||
    (Array.isArray(root.data) && root.data) ||
    [];

  for (const item of rawArray) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const media = (
      (obj.media && typeof obj.media === 'object' ? obj.media : null) ||
      (obj.item && typeof obj.item === 'object' ? obj.item : null) ||
      obj
    ) as Record<string, unknown>;

    const code = String(
      media.code || media.shortcode || obj.code || obj.shortcode || ''
    ).trim();
    if (!code) continue;

    const rawDuration =
      media.video_duration ??
      obj.video_duration ??
      media.duration ??
      obj.duration ??
      (media.clips_metadata && typeof media.clips_metadata === 'object'
        ? (media.clips_metadata as Record<string, unknown>).duration
        : undefined);
    const num = Number(rawDuration);
    if (Number.isFinite(num) && num > 0 && num <= 3600) {
      map.set(code, Math.round(num));
    }
  }
  return map;
}

/**
 * Classifies ScrapeCreators HTTP status + body into structured, non-500 onboarding error codes.
 */
export function classifyInstagramScanFailure(params: {
  status: number;
  bodyText: string;
  parsedJson?: Record<string, unknown> | null;
  handle: string;
}): InstagramTopReelsErrorResponse {
  const lowerBody = String(params.bodyText || '').toLowerCase();
  const errMsg = String(
    params.parsedJson?.error || params.parsedJson?.message || params.parsedJson?.detail || ''
  ).toLowerCase();
  const combined = `${lowerBody} ${errMsg}`;

  if (
    combined.includes('private') ||
    params.parsedJson?.is_private === true ||
    (params.parsedJson?.user &&
      typeof params.parsedJson.user === 'object' &&
      (params.parsedJson.user as Record<string, unknown>).is_private === true)
  ) {
    return {
      ok: false,
      code: 'private_account',
      message:
        'This Instagram account is private — upload the video file directly or add it manually.',
      handle: params.handle,
      reels: [],
      creatorMedianViews: 0,
    };
  }

  if (
    params.status === 404 ||
    combined.includes('not found') ||
    combined.includes('does not exist') ||
    combined.includes('user_not_found') ||
    combined.includes('no user') ||
    combined.includes('invalid user')
  ) {
    return {
      ok: false,
      code: 'not_found',
      message:
        "Couldn't find that Instagram handle — double-check the spelling or paste a direct video link.",
      handle: params.handle,
      reels: [],
      creatorMedianViews: 0,
    };
  }

  if (
    params.status === 408 ||
    params.status === 504 ||
    combined.includes('timeout') ||
    combined.includes('timed out') ||
    combined.includes('abort')
  ) {
    return {
      ok: false,
      code: 'upstream_timeout',
      message:
        'Instagram scan timed out — retry in a moment or paste a direct link / upload a file.',
      handle: params.handle,
      reels: [],
      creatorMedianViews: 0,
    };
  }

  return {
    ok: false,
    code: 'no_reels',
    message:
      "No public Reels found on this profile yet — paste a link, upload a video, or choose 'Not yet — build my first winners'.",
    handle: params.handle,
    reels: [],
    creatorMedianViews: 0,
  };
}

/**
 * Validates leading video magic bytes for `.mp4`/`.mov` (ISO BMFF `ftyp` / `moov` / `mdat` / `wide`)
 * and `.webm` (EBML `1A 45 DF A3`).
 */
export function isValidUploadedVideoMagicBytes(buf: Buffer, ext: string): boolean {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return false;
  const lowerExt = ext.toLowerCase();
  if (lowerExt === '.webm') {
    return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
  }
  if (lowerExt === '.mp4' || lowerExt === '.mov') {
    const atom = buf.subarray(4, 8).toString('ascii');
    if (atom === 'ftyp' || atom === 'moov' || atom === 'mdat' || atom === 'wide' || atom === 'free') {
      return true;
    }
    // Some QuickTime/MP4 exports have ftyp slightly offset inside the first 32 bytes
    const headerSlice = buf.subarray(0, Math.min(buf.length, 32)).toString('ascii');
    return headerSlice.includes('ftyp') || headerSlice.includes('moov');
  }
  return false;
}

/**
 * Runs async tasks with a strict maximum concurrency cap (e.g. 2 at a time for instagram_batch).
 */
export async function runWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const safeLimit = Math.max(1, Math.min(concurrency, items.length || 1));
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  const runners = Array.from({ length: safeLimit }, async () => {
    while (nextIndex < items.length) {
      const current = nextIndex++;
      results[current] = await worker(items[current], current);
    }
  });

  await Promise.all(runners);
  return results;
}

export function extractInstagramShortcodeFromUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (host !== 'instagram.com' && !host.endsWith('.instagram.com') && host !== 'instagr.am') {
      return null;
    }
    const parts = parsed.pathname.split('/').filter(Boolean);
    const idx = parts.findIndex((p) => ['reel', 'reels', 'p', 'tv'].includes(p.toLowerCase()));
    if (idx >= 0 && parts[idx + 1]) {
      const code = parts[idx + 1].replace(/[^A-Za-z0-9_-]/g, '');
      return code.length >= 5 ? code.slice(0, 64) : null;
    }
    return null;
  } catch {
    return null;
  }
}

function isAllowlistedInstagramCdnUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host.endsWith('cdninstagram.com') || host.endsWith('fbcdn.net');
  } catch {
    return false;
  }
}

function normalizeCreatorDnaInput(raw: unknown): OnboardingWinnerCreatorDna {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    niche: typeof obj.niche === 'string' ? obj.niche.trim().slice(0, 180) : '',
    targetAudience:
      typeof obj.targetAudience === 'string' ? obj.targetAudience.trim().slice(0, 300) : '',
    coreOffer: typeof obj.coreOffer === 'string' ? obj.coreOffer.trim().slice(0, 300) : '',
    brandVoices: Array.isArray(obj.brandVoices)
      ? obj.brandVoices
          .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
          .map((v) => v.trim().slice(0, 80))
          .slice(0, 6)
      : [],
    tabooWords: Array.isArray(obj.tabooWords)
      ? obj.tabooWords
          .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
          .map((v) => v.trim().slice(0, 48))
          .slice(0, 30)
      : [],
    contentOutputLanguage:
      typeof obj.contentOutputLanguage === 'string' && obj.contentOutputLanguage.trim()
        ? obj.contentOutputLanguage.trim().slice(0, 40)
        : 'English',
  };
}

const PERSONAL_WINNER_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    formatSubtype: { type: Type.STRING },
    hookBreakdown: {
      type: Type.OBJECT,
      properties: {
        spokenLinePattern: { type: Type.STRING },
        onScreenTextPattern: { type: Type.STRING },
        visualInterrupt: { type: Type.STRING },
      },
      required: ['spokenLinePattern', 'onScreenTextPattern', 'visualInterrupt'],
    },
    beatsJson: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          beat: { type: Type.INTEGER },
          time: { type: Type.STRING },
          role: { type: Type.STRING },
          mechanic: { type: Type.STRING },
          visualCue: { type: Type.STRING },
        },
        required: ['beat', 'time', 'role', 'mechanic', 'visualCue'],
      },
    },
    whyItWorked: { type: Type.STRING },
    howItWorked: { type: Type.STRING },
    repeatableFormula: { type: Type.STRING },
  },
  required: [
    'title',
    'formatSubtype',
    'hookBreakdown',
    'beatsJson',
    'whyItWorked',
    'howItWorked',
    'repeatableFormula',
  ],
};

function buildCreatorDnaPromptBlock(dna: OnboardingWinnerCreatorDna): string {
  const lines = [
    dna.niche ? `- Niche: ${dna.niche}` : '',
    dna.targetAudience ? `- Target Audience: ${dna.targetAudience}` : '',
    dna.coreOffer ? `- Core Offer / CTA Target: ${dna.coreOffer}` : '',
    dna.brandVoices && dna.brandVoices.length > 0
      ? `- Brand Voices: ${dna.brandVoices.join(', ')}`
      : '',
    dna.tabooWords && dna.tabooWords.length > 0
      ? `- STRICTLY FORBIDDEN TABOO WORDS (never use these words): ${dna.tabooWords.join(', ')}`
      : '',
  ].filter(Boolean);
  return lines.length > 0 ? `CREATOR DNA:\n${lines.join('\n')}` : '';
}

function buildDeterministicWinnerFallback(params: {
  sourceType: PersonalWinnerRecord['sourceType'];
  platform: PersonalWinnerPlatform;
  sourceShortcode: string | null;
  sourceUrl: string | null;
  thumbnailUrl: string | null;
  titleHint: string;
  captionOrTranscript: string;
  views: number | null;
  likes: number | null;
  comments: number | null;
  outlierScore: number | null;
  durationSec: number | null;
  analysisSource: PersonalWinnerAnalysisSource;
  dna: OnboardingWinnerCreatorDna;
}): PersonalWinnerRecord {
  const firstSentence =
    params.captionOrTranscript.split(/[.!?\n]/).map((s) => s.trim()).find((s) => s.length >= 8) ||
    params.titleHint;

  const raw: Record<string, unknown> = {
    id: params.sourceShortcode
      ? `winner-ig-${params.sourceShortcode}`
      : `winner-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
    sourceType: params.sourceType,
    platform: params.platform,
    sourceShortcode: params.sourceShortcode,
    sourceUrl: params.sourceUrl,
    thumbnailUrl: params.thumbnailUrl,
    title: params.titleHint || firstSentence.slice(0, 140) || 'Proven Top Performer',
    views: params.views,
    likes: params.likes,
    comments: params.comments,
    outlierScore: params.outlierScore,
    durationSec: params.durationSec,
    formatSubtype: 'talking_head',
    hookBreakdown: {
      spokenLinePattern: firstSentence.slice(0, 180) || 'Direct curiosity hook anchored to the core payoff.',
      onScreenTextPattern: params.titleHint.slice(0, 120) || 'Bold short headline matching the opening claim.',
      visualInterrupt:
        params.analysisSource === 'frames_and_transcript'
          ? 'Immediate visual framing shift in the first 2 seconds.'
          : 'Not visually inspected (derived from caption/transcript only).',
    },
    beatsJson: [
      {
        beat: 1,
        time: '0:00–0:03',
        role: 'Hook',
        mechanic: firstSentence.slice(0, 180) || 'Opens directly on the core tension.',
        visualCue:
          params.analysisSource === 'frames_and_transcript'
            ? 'Opening visual anchor'
            : 'Upload MP4 for visual cut breakdown',
      },
    ],
    whyItWorked:
      params.outlierScore && params.outlierScore >= 1.5
        ? `Outperformed your channel median by ${params.outlierScore}x by pairing a clear topic promise with immediate audience relevance.`
        : 'Connected directly with your core audience through a clear, specific opening angle and focused delivery.',
    howItWorked:
      params.analysisSource === 'frames_and_transcript'
        ? 'Maintained tight visual and spoken momentum from the opening hook straight into the payoff.'
        : 'Structured cleanly around the opening caption promise without wasted setup.',
    repeatableFormula: `Open with the direct tension from "${(params.titleHint || firstSentence).slice(0, 72)}", back it quickly with tangible proof, and end with one clean audience action.`,
    analysisSource: params.analysisSource,
    analyzedAt: new Date().toISOString(),
  };

  return sanitizePersonalWinner(raw, params.dna.tabooWords)!;
}

export function buildWinnerExtractionPrompt(params: {
  sourceType: PersonalWinnerRecord['sourceType'];
  platform: PersonalWinnerPlatform;
  sourceShortcode: string | null;
  sourceUrl: string | null;
  titleHint: string;
  transcript: string;
  caption: string;
  userNote?: string;
  views: number | null;
  likes: number | null;
  comments: number | null;
  outlierScore: number | null;
  durationSec: number | null;
  analysisSource: PersonalWinnerAnalysisSource;
  dna: OnboardingWinnerCreatorDna;
  uiLanguage?: UiLanguage;
}): string {
  const dnaBlock = buildCreatorDnaPromptBlock(params.dna);
  const langDirective = buildAiLanguageDirective({
    uiLanguage: params.uiLanguage ?? 'en',
    contentLanguage: params.dna.contentOutputLanguage,
    scope: 'all_fields',
  });
  const honestConstraint =
    params.analysisSource === 'frames_and_transcript'
      ? 'You have the ACTUAL video frames and audio track. Ground every visual cue, pacing note, and spoken hook strictly in what actually occurs in the video.'
      : params.analysisSource === 'transcript_only'
        ? 'HONESTY RULE: You have ONLY the extracted spoken transcript and metadata (0 video frames). Do NOT invent camera angles, lighting specs, or visual cuts you cannot see—set visualInterrupt and visualCue honestly to "Not visually inspected (transcript-only analysis)".'
        : 'HONESTY RULE: You have ONLY verified metrics and the post caption (0 video frames, no full audio transcript). Do NOT fabricate unspoken lines, camera angles, or cut timings—anchor every point strictly in the caption and verified performance metrics, and note honestly when visual/audio details were not inspected.';

  return `You are a Principal Short-Form Content Strategist reverse-engineering ONE of this creator's proven top-performing videos into a clean, reusable winner profile.

${langDirective}

${dnaBlock}

${honestConstraint}

GROUNDED SOURCE EVIDENCE:
- Platform: ${params.platform}
- Source Type: ${params.sourceType}
- Analysis Source: ${params.analysisSource}
- Shortcode: ${params.sourceShortcode || 'n/a'}
- URL: ${params.sourceUrl || 'n/a'}
- Title Hint: ${params.titleHint || 'n/a'}
- Verified Views: ${params.views !== null ? params.views.toLocaleString() : 'unavailable (do NOT invent a number)'}
- Verified Likes: ${params.likes !== null ? params.likes.toLocaleString() : 'unavailable'}
- Verified Comments: ${params.comments !== null ? params.comments.toLocaleString() : 'unavailable'}
- Outlier Score vs Creator Median: ${params.outlierScore !== null ? `${params.outlierScore}x` : 'unavailable'}
- Duration: ${params.durationSec !== null ? `${params.durationSec}s` : 'unknown'}
${params.transcript ? `- Extracted Transcript:\n"""${params.transcript.slice(0, 4500)}"""` : ''}
${params.caption ? `- Post Caption:\n"""${params.caption.slice(0, 1800)}"""` : ''}
${params.userNote ? `- Creator's Own Note on Why It Hit:\n"""${params.userNote.slice(0, 600)}"""` : ''}

STRICT OUTPUT RULES:
1. NEVER invent personal backstory, credentials, fake statistics, or unseen visual shots.
2. NEVER output Markdown syntax (no ###, no **bold**, no bullet dashes, no backticks) in any JSON string value.
3. NEVER use any forbidden taboo words listed above.
4. \`title\`: crisp plain-text title up to 160 chars describing this exact video.
5. \`formatSubtype\`: pick one canonical slug: "talking_head", "broll_voiceover", "split_screen", "silent_text_loop", "demo_tutorial", or "pov_story".
6. \`hookBreakdown\`: \`spokenLinePattern\`, \`onScreenTextPattern\`, \`visualInterrupt\` (honest to the analysisSource).
7. \`beatsJson\`: 3–6 sequential beats with \`beat\` (1-based int), \`time\` (e.g. "0:00–0:03"), \`role\` (Hook / Context / Proof / Payoff / CTA), \`mechanic\`, and \`visualCue\`.
8. \`whyItWorked\`: 2–3 crisp grounded sentences explaining why the audience responded.
9. \`howItWorked\`: pacing, packaging, retention loop, and CTA mechanics.
10. \`repeatableFormula\`: 1–2 sentence reusable structure adapted cleanly to this creator's DNA.`;
}

/**
 * Extracts structured canonical Personal Winner breakdown via Gemini (with multimodal video or text-only).
 */
async function extractStructuredWinnerWithAi(params: {
  sourceType: PersonalWinnerRecord['sourceType'];
  platform: PersonalWinnerPlatform;
  sourceShortcode: string | null;
  sourceUrl: string | null;
  thumbnailUrl: string | null;
  titleHint: string;
  transcript: string;
  caption: string;
  userNote?: string;
  views: number | null;
  likes: number | null;
  comments: number | null;
  outlierScore: number | null;
  durationSec: number | null;
  analysisSource: PersonalWinnerAnalysisSource;
  videoPart?: Record<string, unknown> | null;
  dna: OnboardingWinnerCreatorDna;
  uiLanguage?: UiLanguage;
}): Promise<PersonalWinnerRecord> {
  const prompt = buildWinnerExtractionPrompt(params);

  const fallback = buildDeterministicWinnerFallback({
    sourceType: params.sourceType,
    platform: params.platform,
    sourceShortcode: params.sourceShortcode,
    sourceUrl: params.sourceUrl,
    thumbnailUrl: params.thumbnailUrl,
    titleHint: params.titleHint,
    captionOrTranscript: params.transcript || params.caption || params.userNote || '',
    views: params.views,
    likes: params.likes,
    comments: params.comments,
    outlierScore: params.outlierScore,
    durationSec: params.durationSec,
    analysisSource: params.analysisSource,
    dna: params.dna,
  });

  const routerCtx = getActiveAiRouterContext();
  const contents = params.videoPart
    ? { parts: [params.videoPart, { text: prompt }] }
    : prompt;

  const safeRes = await safeStructuredCall<Record<string, unknown>>({
    task: params.videoPart ? 'video-analyze' : 'onboarding-viral',
    byokApiKey: routerCtx.byokApiKey,
    deepReasoning: routerCtx.deepReasoning,
    contents,
    responseSchema: PERSONAL_WINNER_RESPONSE_SCHEMA,
    skipCreatorContext: true,
    validate: (parsed) => {
      const obj = parsed as Record<string, unknown>;
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
        return { ok: false, errors: ['Expected JSON object'] };
      }
      if (typeof obj.whyItWorked !== 'string' || !obj.whyItWorked.trim()) {
        return { ok: false, errors: ['Missing whyItWorked'] };
      }
      return { ok: true };
    },
    buildFallback: () => fallback as unknown as Record<string, unknown>,
  });

  const merged = {
    ...safeRes.data,
    id: fallback.id,
    sourceType: params.sourceType,
    platform: params.platform,
    sourceShortcode: params.sourceShortcode,
    sourceUrl: params.sourceUrl,
    thumbnailUrl: params.thumbnailUrl,
    views: params.views,
    likes: params.likes,
    comments: params.comments,
    outlierScore: params.outlierScore,
    durationSec: params.durationSec,
    analysisSource: params.analysisSource,
    analyzedAt: new Date().toISOString(),
  };

  return sanitizePersonalWinner(merged, params.dna.tabooWords) || fallback;
}

/**
 * Prepares a local temp video file for Gemini multimodal analysis (Vertex inline <=14MB or AI Studio Files API),
 * invoking `fn(videoPart)` and ALWAYS deleting both remote Gemini file and local temp file in `finally`.
 */
async function withMultimodalVideoFile<T>(params: {
  tempPath: string;
  mimeType: string;
  displayName: string;
  byokApiKey?: string;
  run: (videoPart: Record<string, unknown>) => Promise<T>;
}): Promise<T> {
  const { provider } = resolveEffectiveProviderAndKey({ byokApiKey: params.byokApiKey });
  let uploadedFileName: string | null = null;
  let aiStudioClient: ReturnType<typeof getRouterGenAIClient> | null = null;

  try {
    let videoPart: Record<string, unknown>;
    if (provider === 'vertex_ai') {
      const stat = await fs.promises.stat(params.tempPath);
      const sizeCheck = validateVertexInlineMediaBytes(stat.size, 'video file');
      if (!sizeCheck.valid) {
        throw new Error(
          sizeCheck.error ||
            'Video exceeds the 14 MB inline ceiling for Vertex AI. Compress under 12 MB or switch AI Provider to AI Studio.'
        );
      }
      const fileBuffer = await fs.promises.readFile(params.tempPath);
      const base64Data = fileBuffer.toString('base64');
      const encodedCheck = validateVertexInlineMediaBytes(
        stat.size,
        'video file',
        Buffer.byteLength(base64Data, 'utf8')
      );
      if (!encodedCheck.valid) {
        throw new Error(
          encodedCheck.error ||
            'Encoded video exceeds Vertex AI inline limit. Compress under 12 MB or switch to AI Studio.'
        );
      }
      videoPart = {
        inlineData: {
          mimeType: params.mimeType,
          data: base64Data,
        },
        videoMetadata: { fps: 1 },
      };
    } else {
      aiStudioClient = getRouterGenAIClient({
        provider: 'ai_studio',
        apiKey: params.byokApiKey || undefined,
      });
      const uploaded = await aiStudioClient.files.upload({
        file: params.tempPath,
        config: {
          mimeType: params.mimeType,
          displayName: params.displayName.slice(0, 120),
        },
      });
      uploadedFileName = uploaded.name || null;

      let fileInfo = uploaded;
      let polls = 0;
      while (fileInfo.state === 'PROCESSING' && polls < 80) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        if (!uploaded.name) break;
        fileInfo = await aiStudioClient.files.get({ name: uploaded.name });
        polls++;
      }

      if (fileInfo.state === 'FAILED' || !fileInfo.uri) {
        throw new Error(
          'Could not process this video file. Export as standard H.264 MP4, MOV, or WebM and try again.'
        );
      }

      const uriPart = createPartFromUri(
        fileInfo.uri,
        fileInfo.mimeType || params.mimeType
      ) as unknown as Record<string, unknown>;
      videoPart = {
        ...uriPart,
        videoMetadata: { fps: 1 },
      };
    }

    return await params.run(videoPart);
  } finally {
    if (uploadedFileName && aiStudioClient) {
      await aiStudioClient.files.delete({ name: uploadedFileName }).catch(() => {});
    }
    await fs.promises.unlink(params.tempPath).catch(() => {});
  }
}

/**
 * Downloads an allowlisted Instagram CDN MP4 into a temporary file for full frame+audio analysis.
 * Returns null gracefully if CDN blocks or exceeds size cap.
 */
async function downloadAllowlistedInstagramVideoTemp(
  rawVideoUrl: string,
  maxBytes = MAX_INLINE_CDN_VIDEO_BYTES
): Promise<string | null> {
  if (!rawVideoUrl || !isAllowlistedInstagramCdnUrl(rawVideoUrl)) return null;
  let tempPath: string | null = null;
  try {
    const resp = await fetch(rawVideoUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',
        Referer: 'https://www.instagram.com/',
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!resp.ok) return null;
    const contentType = (resp.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('video/') && !contentType.includes('application/octet-stream')) {
      return null;
    }
    const contentLen = Number(resp.headers.get('content-length') || 0);
    if (contentLen > maxBytes) return null;

    const arrayBuf = await resp.arrayBuffer();
    if (arrayBuf.byteLength < 16_384 || arrayBuf.byteLength > maxBytes) {
      return null;
    }

    tempPath = path.join(os.tmpdir(), `youtumax-winner-ig-${crypto.randomUUID()}.mp4`);
    await fs.promises.writeFile(tempPath, Buffer.from(arrayBuf));
    return tempPath;
  } catch {
    if (tempPath) {
      await fs.promises.unlink(tempPath).catch(() => {});
    }
    return null;
  }
}

/**
 * Fetches real YouTube metadata + SSRF-safe public captions (if available).
 */
async function fetchYouTubeWinnerEvidence(rawUrl: string): Promise<{
  canonicalUrl: string;
  title: string;
  caption: string;
  transcript: string;
  thumbnailUrl: string | null;
}> {
  const videoId = extractYouTubeVideoId(rawUrl);
  const canonicalUrl = videoId ? `https://www.youtube.com/watch?v=${videoId}` : rawUrl;
  let title = '';
  let thumbnailUrl: string | null = videoId
    ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
    : null;
  let transcript = '';

  try {
    const oembedResp = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`,
      { signal: AbortSignal.timeout(6000) }
    );
    if (oembedResp.ok) {
      const oembed = (await oembedResp.json()) as {
        title?: string;
        thumbnail_url?: string;
      };
      if (oembed.title) title = String(oembed.title).trim();
      if (!thumbnailUrl && oembed.thumbnail_url) {
        thumbnailUrl = String(oembed.thumbnail_url).trim();
      }
    }
  } catch {
    // proceed
  }

  if (videoId) {
    try {
      const watchResp = await fetch(
        `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`,
        {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',
            'Accept-Language': 'en-US,en;q=0.9',
          },
          signal: AbortSignal.timeout(8000),
        }
      );
      if (watchResp.ok) {
        const html = await watchResp.text();
        const tracksMatch = html.match(/"captionTracks"\s*:\s*(\[\{[\s\S]*?\}\])/);
        if (tracksMatch?.[1]) {
          const parsedTracks = JSON.parse(tracksMatch[1]) as Array<{
            baseUrl?: string;
            languageCode?: string;
          }>;
          const preferred =
            parsedTracks.find((t) => String(t.languageCode || '').toLowerCase().startsWith('en')) ||
            parsedTracks[0];
          const rawCapUrl = String(preferred?.baseUrl || '').trim();
          if (rawCapUrl) {
            const parsedCap = new URL(rawCapUrl);
            const capHost = parsedCap.hostname.toLowerCase();
            if (
              parsedCap.protocol === 'https:' &&
              (capHost === 'youtube.com' ||
                capHost.endsWith('.youtube.com') ||
                capHost.endsWith('.googlevideo.com'))
            ) {
              const capResp = await fetch(parsedCap.toString(), {
                signal: AbortSignal.timeout(6000),
              });
              if (capResp.ok) {
                const xml = await capResp.text();
                transcript = Array.from(xml.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/gi))
                  .map((m) =>
                    String(m[1] || '')
                      .replace(/&amp;/g, '&')
                      .replace(/&lt;/g, '<')
                      .replace(/&gt;/g, '>')
                      .replace(/&#39;/g, "'")
                      .replace(/&quot;/g, '"')
                      .replace(/<[^>]+>/g, ' ')
                      .replace(/\s+/g, ' ')
                      .trim()
                  )
                  .filter(Boolean)
                  .join(' ')
                  .slice(0, 6000);
              }
            }
          }
        }
      }
    } catch {
      // captions unavailable
    }
  }

  return {
    canonicalUrl,
    title,
    caption: '',
    transcript,
    thumbnailUrl,
  };
}

/**
 * Fetches real TikTok metadata + transcript via public oEmbed & ScrapeCreators (if configured).
 */
async function fetchTikTokWinnerEvidence(rawUrl: string): Promise<{
  canonicalUrl: string;
  title: string;
  caption: string;
  transcript: string;
  thumbnailUrl: string | null;
}> {
  let title = '';
  let caption = '';
  let transcript = '';
  let thumbnailUrl: string | null = null;

  try {
    const oembedResp = await fetch(
      `https://www.tiktok.com/oembed?url=${encodeURIComponent(rawUrl)}`,
      { signal: AbortSignal.timeout(7000) }
    );
    if (oembedResp.ok) {
      const data = (await oembedResp.json()) as {
        title?: string;
        thumbnail_url?: string;
      };
      if (data.title) {
        title = String(data.title).trim();
        caption = String(data.title).trim();
      }
      if (data.thumbnail_url && /^https:\/\//i.test(data.thumbnail_url)) {
        thumbnailUrl = data.thumbnail_url;
      }
    }
  } catch {
    // proceed
  }

  try {
    const scResp = await scrapeCreatorsFetch(
      `/v1/tiktok/video/transcript?url=${encodeURIComponent(rawUrl)}`,
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
        timeoutMs: 10_000,
      }
    );
    if (scResp.ok) {
      const scJson = (await scResp.json().catch(() => null)) as Record<string, unknown> | null;
      const rawTranscript =
        (typeof scJson?.transcript === 'string' && scJson.transcript) ||
        (typeof scJson?.text === 'string' && scJson.text) ||
        (scJson?.data && typeof (scJson.data as Record<string, unknown>).transcript === 'string'
          ? String((scJson.data as Record<string, unknown>).transcript)
          : '');
      if (rawTranscript.trim()) {
        transcript = rawTranscript.trim().slice(0, 5000);
      }
    }
  } catch {
    // transcript optional
  }

  return {
    canonicalUrl: rawUrl,
    title,
    caption,
    transcript,
    thumbnailUrl,
  };
}

/**
 * Fetches Instagram post/reel metadata, transcript (when exposed), and CDN video URL via ScrapeCreators.
 */
async function fetchInstagramPostWinnerEvidence(rawUrl: string): Promise<{
  shortcode: string | null;
  canonicalUrl: string;
  title: string;
  caption: string;
  transcript: string;
  thumbnailUrl: string | null;
  rawVideoUrl: string | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  durationSec: number | null;
}> {
  const shortcode = extractInstagramShortcodeFromUrl(rawUrl);
  const canonicalUrl = shortcode
    ? `https://www.instagram.com/reel/${shortcode}/`
    : rawUrl;

  let title = '';
  let caption = '';
  let transcript = '';
  let thumbnailUrl: string | null = null;
  let rawVideoUrl: string | null = null;
  let views: number | null = null;
  let likes: number | null = null;
  let comments: number | null = null;
  let durationSec: number | null = null;

  try {
    if (hasNonScIgProviderConfigured()) {
      const post = await igGetPost(canonicalUrl, { timeoutMs: 12_000 });
      const firstLine = (post.caption || '').split(/\r?\n/)[0]?.trim() || '';
      title = firstLine.slice(0, 140);
      caption = post.caption || '';
      thumbnailUrl = buildProxiedInstagramThumbnailUrl(post.thumbnailUrl);
      rawVideoUrl = post.videoUrl || null;
      views = post.views;
      likes = post.likes;
      comments = post.comments;
      durationSec = post.durationSec;
    } else {
      const resp = await scrapeCreatorsFetch(
        `/v1/instagram/post?url=${encodeURIComponent(canonicalUrl)}`,
        {
          method: 'GET',
          headers: { Accept: 'application/json' },
          timeoutMs: 12_000,
        }
      );
      if (resp.ok) {
        const json = (await resp.json().catch(() => null)) as Record<string, unknown> | null;
        if (json) {
          const parsed = parseScrapeCreatorsUserReelsPayload({ items: [json] });
          const first: ParsedScrapeCreatorsReel | undefined = parsed[0];
          if (first) {
            title = first.title || '';
            caption = first.caption || '';
            thumbnailUrl = buildProxiedInstagramThumbnailUrl(first.thumbSourceUrl);
            rawVideoUrl = first.videoSourceUrl || null;
            views = first.views;
            likes = first.likes;
            comments = first.comments;
          }
          const durationMap = extractDurationMapFromScrapeCreatorsPayload({ items: [json] });
          if (shortcode && durationMap.has(shortcode)) {
            durationSec = durationMap.get(shortcode) ?? null;
          }
        }
      }
    }
  } catch {
    // post endpoint optional; try transcript endpoint below
  }

  if (hasAnyScrapeCreatorsKey()) {
    try {
      const trResp = await scrapeCreatorsFetch(
        `/v2/instagram/media/transcript?url=${encodeURIComponent(canonicalUrl)}`,
        {
          method: 'GET',
          headers: { Accept: 'application/json' },
          timeoutMs: 10_000,
        }
      );
      if (trResp.ok) {
        const trJson = (await trResp.json().catch(() => null)) as Record<string, unknown> | null;
        const candidateText =
          (typeof trJson?.transcript === 'string' && trJson.transcript) ||
          (typeof trJson?.text === 'string' && trJson.text) ||
          (Array.isArray(trJson?.transcripts)
            ? trJson.transcripts
                .map((entry) =>
                  typeof entry === 'string'
                    ? entry
                    : entry && typeof entry === 'object' && typeof (entry as Record<string, unknown>).text === 'string'
                      ? String((entry as Record<string, unknown>).text)
                      : ''
                )
                .filter(Boolean)
                .join(' ')
            : '');
        if (candidateText.trim()) {
          transcript = candidateText.trim().slice(0, 5000);
        }
      }
    } catch {
      // transcript endpoint optional
    }
  }

  return {
    shortcode,
    canonicalUrl,
    title,
    caption,
    transcript,
    thumbnailUrl,
    rawVideoUrl,
    views,
    likes,
    comments,
    durationSec,
  };
}

export interface ParsedMultipartVideoUpload {
  fields: Record<string, string>;
  file: {
    tempPath: string;
    originalName: string;
    extension: string;
    mimeType: string;
    sizeBytes: number;
  } | null;
}

/**
 * Pure, dependency-free, bounded `multipart/form-data` parser tailored for onboarding video uploads.
 * Enforces `maxFileBytes` (default 100MB), validates allowed video extensions & magic bytes,
 * writes file payload to an isolated random temp path in `os.tmpdir()`, and cleans up on any error.
 */
export async function parseMultipartVideoUpload(
  req: Request,
  maxFileBytes = MAX_ONBOARDING_VIDEO_UPLOAD_BYTES
): Promise<ParsedMultipartVideoUpload> {
  const contentType = String(req.headers['content-type'] || '');
  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  const boundary = boundaryMatch?.[1] || boundaryMatch?.[2] || '';
  if (!boundary) {
    throw Object.assign(new Error('Missing multipart/form-data boundary.'), { statusCode: 400 });
  }

  const maxTotalBytes = maxFileBytes + 2 * 1024 * 1024; // 2 MB headroom for form fields & headers
  const contentLengthHeader = Number(req.headers['content-length'] || 0);
  if (Number.isFinite(contentLengthHeader) && contentLengthHeader > maxTotalBytes) {
    throw Object.assign(
      new Error('Video file exceeds the 100 MB upload limit. Please trim or compress the clip and try again.'),
      { statusCode: 413 }
    );
  }

  const chunks: Buffer[] = [];
  let totalRead = 0;

  await new Promise<void>((resolve, reject) => {
    const onData = (chunk: Buffer) => {
      totalRead += chunk.length;
      if (totalRead > maxTotalBytes) {
        req.removeListener('data', onData);
        req.pause();
        reject(
          Object.assign(
            new Error(
              'Video file exceeds the 100 MB upload limit. Please trim or compress the clip and try again.'
            ),
            { statusCode: 413 }
          )
        );
        return;
      }
      chunks.push(chunk);
    };
    req.on('data', onData);
    req.on('end', () => resolve());
    req.on('error', (err) => reject(err));
    req.on('aborted', () =>
      reject(Object.assign(new Error('Upload was aborted before finishing.'), { statusCode: 499 }))
    );
  });

  const bodyBuf = Buffer.concat(chunks, totalRead);
  const boundaryBuf = Buffer.from(`--${boundary}`);
  const headerSep = Buffer.from('\r\n\r\n');
  const fields: Record<string, string> = {};
  let uploadedFile: ParsedMultipartVideoUpload['file'] = null;

  let cursor = bodyBuf.indexOf(boundaryBuf);
  while (cursor !== -1) {
    const partStart = cursor + boundaryBuf.length;
    // Check closing "--"
    if (bodyBuf[partStart] === 0x2d && bodyBuf[partStart + 1] === 0x2d) {
      break;
    }
    const dataStartOffset =
      bodyBuf[partStart] === 0x0d && bodyBuf[partStart + 1] === 0x0a ? partStart + 2 : partStart;
    const nextBoundary = bodyBuf.indexOf(boundaryBuf, dataStartOffset);
    if (nextBoundary === -1) break;

    const headerEnd = bodyBuf.indexOf(headerSep, dataStartOffset);
    if (headerEnd === -1 || headerEnd > nextBoundary) {
      cursor = nextBoundary;
      continue;
    }

    const headerText = bodyBuf.subarray(dataStartOffset, headerEnd).toString('utf8');
    // Trim trailing CRLF before next boundary
    let contentEnd = nextBoundary;
    if (contentEnd >= 2 && bodyBuf[contentEnd - 2] === 0x0d && bodyBuf[contentEnd - 1] === 0x0a) {
      contentEnd -= 2;
    }
    const contentBuf = bodyBuf.subarray(headerEnd + 4, contentEnd);

    const nameMatch = headerText.match(/name="([^"]+)"/i);
    const fieldName = nameMatch?.[1] || '';
    const filenameMatch = headerText.match(/filename="([^"]*)"/i);

    if (filenameMatch && filenameMatch[1]) {
      if (!uploadedFile) {
        const safeOriginalName = path.basename(filenameMatch[1]).slice(0, 160);
        const ext = path.extname(safeOriginalName).toLowerCase();
        if (!ALLOWED_VIDEO_EXTENSIONS.has(ext)) {
          throw Object.assign(
            new Error('Unsupported video format. Please upload an .mp4, .mov, or .webm file.'),
            { statusCode: 400 }
          );
        }
        if (contentBuf.byteLength === 0) {
          throw Object.assign(new Error('Uploaded video file is empty.'), { statusCode: 400 });
        }
        if (contentBuf.byteLength > maxFileBytes) {
          throw Object.assign(
            new Error('Video file exceeds the 100 MB upload limit. Compress the clip and retry.'),
            { statusCode: 413 }
          );
        }
        if (!isValidUploadedVideoMagicBytes(contentBuf, ext)) {
          throw Object.assign(
            new Error('File content does not match a valid MP4, MOV, or WebM video container.'),
            { statusCode: 400 }
          );
        }

        const tempPath = path.join(os.tmpdir(), `youtumax-winner-upload-${crypto.randomUUID()}${ext}`);
        await fs.promises.writeFile(tempPath, contentBuf);
        uploadedFile = {
          tempPath,
          originalName: safeOriginalName,
          extension: ext,
          mimeType: ALLOWED_VIDEO_MIMES[ext] || 'video/mp4',
          sizeBytes: contentBuf.byteLength,
        };
      }
    } else if (fieldName) {
      fields[fieldName] = contentBuf.toString('utf8').slice(0, 16_000);
    }

    cursor = nextBoundary;
  }

  return { fields, file: uploadedFile };
}

export interface OnboardingWinnersRouterDeps {
  scrapeFetch?: typeof scrapeCreatorsFetch;
  authMiddleware?: typeof requireVerifiedUserOrGuest;
}

export function createOnboardingWinnersRouter(deps: OnboardingWinnersRouterDeps = {}) {
  const router = Router();
  const auth = deps.authMiddleware ?? requireVerifiedUserOrGuest;
  const scFetch = deps.scrapeFetch ?? scrapeCreatorsFetch;
  const aiQuotaGuard = createDailyQuotaMiddleware('ai');

  // A. POST /api/onboarding/instagram-top-reels
  router.post('/instagram-top-reels', auth, async (req: AuthRequest, res: Response) => {
    const uiLang = getRequestUiLanguage(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawHandle = typeof body.handle === 'string' ? body.handle : '';
    const cleanHandle = stripLeadingAt(rawHandle).toLowerCase();

    if (!cleanHandle || !/^[a-z0-9._]{1,64}$/i.test(cleanHandle)) {
      return res.status(422).json({
        ok: false,
        code: 'invalid_handle',
        message: localizeServerError(
          'ONBOARDING_INVALID_HANDLE',
          uiLang,
          "Enter a valid public Instagram @handle or profile URL (e.g. @yourhandle), or switch to 'Paste Video Link'."
        ).error,
        handle: '',
        reels: [],
        creatorMedianViews: 0,
      } satisfies InstagramTopReelsErrorResponse);
    }

    try {
      let parsedJson: Record<string, unknown> | null = null;
      if (!deps.scrapeFetch && hasNonScIgProviderConfigured()) {
        try {
          const page = await igGetUserReels(cleanHandle, null, { timeoutMs: 18_000 });
          parsedJson = {
            items: page.items.map(normalizedReelToLegacyRawItem),
            cursor: page.nextCursor,
            next_max_id: page.nextCursor,
          };
        } catch (providerErr) {
          if (providerErr instanceof IgProviderError && providerErr.code === 'NOT_FOUND_OR_PRIVATE') {
            return res.status(200).json(
              classifyInstagramScanFailure({
                status: providerErr.statusCode || 404,
                bodyText: providerErr.message,
                parsedJson: { message: providerErr.message },
                handle: `@${cleanHandle}`,
              })
            );
          }
          if (providerErr instanceof AllIgProvidersExhaustedError) {
            return res.status(200).json(
              classifyInstagramScanFailure({
                status: 402,
                bodyText: providerErr.message,
                parsedJson: { message: providerErr.message },
                handle: `@${cleanHandle}`,
              })
            );
          }
          throw providerErr;
        }
      } else {
        const apiPath = `/v1/instagram/user/reels?handle=${encodeURIComponent(cleanHandle)}&require_play_counts=true`;
        const scResp = await scFetch(apiPath, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          timeoutMs: 18_000,
        });

        const bodyText = await scResp.text();
        try {
          parsedJson = bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : null;
        } catch {
          parsedJson = null;
        }

        if (!scResp.ok) {
          const failure = classifyInstagramScanFailure({
            status: scResp.status,
            bodyText,
            parsedJson,
            handle: `@${cleanHandle}`,
          });
          return res.status(failure.code === 'upstream_timeout' ? 200 : 200).json(failure);
        }

        // Check explicit private flags even on HTTP 200 payloads
        if (
          parsedJson &&
          (parsedJson.is_private === true ||
            (parsedJson.user &&
              typeof parsedJson.user === 'object' &&
              (parsedJson.user as Record<string, unknown>).is_private === true) ||
            String(parsedJson.message || parsedJson.error || '')
              .toLowerCase()
              .includes('private'))
        ) {
          return res.status(200).json(
            classifyInstagramScanFailure({
              status: 200,
              bodyText,
              parsedJson,
              handle: `@${cleanHandle}`,
            })
          );
        }
      }

      const parsedReels = parseScrapeCreatorsUserReelsPayload(parsedJson, cleanHandle, {
        strictVideoOnly: true,
      }).slice(0, 24);
      const durationMap = extractDurationMapFromScrapeCreatorsPayload(parsedJson);

      if (parsedReels.length === 0) {
        return res.status(200).json({
          ok: false,
          code: 'no_reels',
          message: localizeServerError(
            'ONBOARDING_NO_REELS',
            uiLang,
            "No public Reels found on this profile yet — paste a link, upload a video, or choose 'Not yet — build my first winners'."
          ).error,
          handle: `@${cleanHandle}`,
          reels: [],
          creatorMedianViews: 0,
        } satisfies InstagramTopReelsErrorResponse);
      }

      const rawInputs: RawScannedReelInput[] = parsedReels.map((r) => ({
        shortcode: r.shortcode,
        url: r.permalink || `https://www.instagram.com/reel/${r.shortcode}/`,
        thumbnailUrl: buildProxiedInstagramThumbnailUrl(r.thumbSourceUrl),
        rawVideoUrl:
          r.videoSourceUrl && isAllowlistedInstagramCdnUrl(r.videoSourceUrl)
            ? r.videoSourceUrl
            : null,
        caption: r.caption || r.title || '',
        views: r.views,
        likes: r.likes,
        comments: r.comments,
        durationSec: durationMap.get(r.shortcode) ?? null,
        postedAt: r.postedAt || null,
      }));

      const { creatorMedianViews, topReels } = rankInstagramTopReels(rawInputs, 8);

      return res.json({
        ok: true,
        handle: `@${cleanHandle}`,
        creatorMedianViews,
        scannedCount: parsedReels.length,
        reels: topReels,
      } satisfies InstagramTopReelsSuccessResponse);
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      const isTimeout = msg.includes('timeout') || msg.includes('abort') || msg.includes('timed out');
      return res.status(200).json({
        ok: false,
        code: isTimeout ? 'upstream_timeout' : 'not_found',
        message: isTimeout
          ? localizeServerError(
              'ONBOARDING_IG_TIMEOUT',
              uiLang,
              'Instagram scan timed out — retry in a moment or paste a direct link / upload a file.'
            ).error
          : localizeServerError(
              'ONBOARDING_IG_UNREACHABLE',
              uiLang,
              "Couldn't reach that Instagram profile right now — paste a direct video link or upload the file directly."
            ).error,
        handle: `@${cleanHandle}`,
        reels: [],
        creatorMedianViews: 0,
      } satisfies InstagramTopReelsErrorResponse);
    }
  });

  // B. POST /api/onboarding/analyze-winner
  router.post('/analyze-winner', auth, aiQuotaGuard, async (req: AuthRequest, res: Response) => {
    const uiLang = getRequestUiLanguage(req);
    const contentType = String(req.headers['content-type'] || '').toLowerCase();

    // MODE 3: video_upload (multipart/form-data)
    if (contentType.includes('multipart/form-data')) {
      let tempPathToClean: string | null = null;
      try {
        const parsed = await parseMultipartVideoUpload(req, MAX_ONBOARDING_VIDEO_UPLOAD_BYTES);
        if (!parsed.file) {
          return res.status(400).json(
            localizeServerError(
              'ONBOARDING_VIDEO_REQUIRED',
              uiLang,
              'Attach an .mp4, .mov, or .webm video file to analyze.'
            )
          );
        }
        tempPathToClean = parsed.file.tempPath;

        let dnaRaw: unknown = {};
        if (parsed.fields.creatorDna) {
          try {
            dnaRaw = JSON.parse(parsed.fields.creatorDna);
          } catch {
            dnaRaw = {};
          }
        }
        const dna = normalizeCreatorDnaInput(dnaRaw);
        const userNote = String(parsed.fields.userNote || '').trim().slice(0, 600);
        const rawDuration = Number(parsed.fields.durationSec || 0);
        const durationSec =
          Number.isFinite(rawDuration) && rawDuration > 0 && rawDuration <= 3600
            ? Math.round(rawDuration)
            : null;
        const routerCtx = getActiveAiRouterContext();

        const winner = await withMultimodalVideoFile({
          tempPath: parsed.file.tempPath,
          mimeType: parsed.file.mimeType,
          displayName: parsed.file.originalName,
          byokApiKey: routerCtx.byokApiKey,
          run: async (videoPart) =>
            extractStructuredWinnerWithAi({
              sourceType: 'video_upload',
              platform: 'other',
              sourceShortcode: null,
              sourceUrl: null,
              thumbnailUrl: null,
              titleHint: parsed.file!.originalName.replace(/\.[^.]+$/, ''),
              transcript: '',
              caption: '',
              userNote,
              views: null,
              likes: null,
              comments: null,
              outlierScore: null,
              durationSec,
              analysisSource: 'frames_and_transcript',
              videoPart,
              dna,
              uiLanguage: uiLang,
            }),
        });
        // Temp file already cleaned inside withMultimodalVideoFile finally
        tempPathToClean = null;

        return res.json({
          ok: true,
          mode: 'video_upload',
          winners: [winner],
          viralVideoInsights: synthesizeViralInsightsFromWinners([winner], dna.niche || 'your niche'),
        });
      } catch (err) {
        const statusCode =
          err && typeof err === 'object' && 'statusCode' in err
            ? Number((err as { statusCode?: number }).statusCode) || 400
            : 422;
        const message =
          err instanceof Error
            ? err.message
            : 'Could not analyze this uploaded video right now. Try a smaller H.264 MP4 or add details manually.';
        return res.status(statusCode >= 400 && statusCode < 500 ? statusCode : 422).json({
          ok: false,
          error: message,
        });
      } finally {
        if (tempPathToClean) {
          await fs.promises.unlink(tempPathToClean).catch(() => {});
        }
      }
    }

    // JSON Modes: instagram_batch | video_url
    const body = (req.body ?? {}) as Record<string, unknown>;
    const mode = String(body.mode || '').trim().toLowerCase();
    const dna = normalizeCreatorDnaInput(body.creatorDna);
    const routerCtx = getActiveAiRouterContext();

    // MODE 1: instagram_batch (1 to 4 selected Reels, concurrency capped at 2)
    if (mode === 'instagram_batch') {
      const rawReels = Array.isArray(body.reels) ? body.reels.slice(0, 4) : [];
      if (rawReels.length === 0) {
        return res.status(400).json(
          localizeServerError(
            'ONBOARDING_SELECT_REELS',
            uiLang,
            'Select 1 to 4 Reels from the scan grid to analyze.'
          )
        );
      }

      try {
        const analyzedWinners = await runWithConcurrency(rawReels, 2, async (item, idx) => {
          const rec = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
          const shortcode = String(rec.shortcode || '').trim().replace(/[^A-Za-z0-9_-]/g, '') || null;
          const url =
            typeof rec.url === 'string' && rec.url.trim()
              ? rec.url.trim()
              : shortcode
                ? `https://www.instagram.com/reel/${shortcode}/`
                : null;
          const caption = typeof rec.caption === 'string' ? rec.caption.trim() : '';
          const views =
            rec.views !== null && rec.views !== undefined && Number.isFinite(Number(rec.views))
              ? Math.round(Number(rec.views))
              : null;
          const likes =
            rec.likes !== null && rec.likes !== undefined && Number.isFinite(Number(rec.likes))
              ? Math.round(Number(rec.likes))
              : null;
          const comments =
            rec.comments !== null && rec.comments !== undefined && Number.isFinite(Number(rec.comments))
              ? Math.round(Number(rec.comments))
              : null;
          const outlierScore =
            rec.outlierScore !== null &&
            rec.outlierScore !== undefined &&
            Number.isFinite(Number(rec.outlierScore))
              ? Number(Number(rec.outlierScore).toFixed(1))
              : null;
          const durationSec =
            rec.durationSec !== null &&
            rec.durationSec !== undefined &&
            Number.isFinite(Number(rec.durationSec)) &&
            Number(rec.durationSec) > 0
              ? Math.round(Number(rec.durationSec))
              : null;
          const thumbnailUrl = buildProxiedInstagramThumbnailUrl(
            typeof rec.thumbnailUrl === 'string' ? rec.thumbnailUrl : null
          );
          let rawVideoUrl =
            typeof rec.rawVideoUrl === 'string' && isAllowlistedInstagramCdnUrl(rec.rawVideoUrl)
              ? rec.rawVideoUrl
              : null;

          // Pull real transcript if ScrapeCreators exposes it for this Reel
          let transcript = '';
          if (url) {
            try {
              const trResp = await scFetch(
                `/v2/instagram/media/transcript?url=${encodeURIComponent(url)}`,
                {
                  method: 'GET',
                  headers: { Accept: 'application/json' },
                  timeoutMs: 9000,
                }
              );
              if (trResp.ok) {
                const trJson = (await trResp.json().catch(() => null)) as Record<string, unknown> | null;
                const extracted =
                  (typeof trJson?.transcript === 'string' && trJson.transcript) ||
                  (typeof trJson?.text === 'string' && trJson.text) ||
                  (Array.isArray(trJson?.transcripts)
                    ? trJson.transcripts
                        .map((e) =>
                          typeof e === 'string'
                            ? e
                            : e && typeof e === 'object' && typeof (e as Record<string, unknown>).text === 'string'
                              ? String((e as Record<string, unknown>).text)
                              : ''
                        )
                        .filter(Boolean)
                        .join(' ')
                    : '');
                if (extracted.trim().length >= 16) {
                  transcript = extracted.trim().slice(0, 4500);
                }
              }
            } catch {
              // continue with caption + metrics
            }
          }

          // Opportunistically inspect video frames if a compact allowlisted CDN MP4 is directly reachable
          let downloadedTempPath: string | null = null;
          if (rawVideoUrl) {
            downloadedTempPath = await downloadAllowlistedInstagramVideoTemp(
              rawVideoUrl,
              12 * 1024 * 1024 // keep batch analysis snappy (<= 12 MB)
            );
          }

          const titleHint =
            caption.split(/[.!?\n]/)[0]?.trim().slice(0, 140) ||
            (shortcode ? `Top Reel ${shortcode}` : `Selected Reel #${idx + 1}`);

          if (downloadedTempPath) {
            try {
              return await withMultimodalVideoFile({
                tempPath: downloadedTempPath,
                mimeType: 'video/mp4',
                displayName: `${shortcode || `reel-${idx + 1}`}.mp4`,
                byokApiKey: routerCtx.byokApiKey,
                run: async (videoPart) =>
                  extractStructuredWinnerWithAi({
                    sourceType: 'instagram_scan',
                    platform: 'instagram',
                    sourceShortcode: shortcode,
                    sourceUrl: url,
                    thumbnailUrl,
                    titleHint,
                    transcript,
                    caption,
                    views,
                    likes,
                    comments,
                    outlierScore,
                    durationSec,
                    analysisSource: 'frames_and_transcript',
                    videoPart,
                    dna,
                    uiLanguage: uiLang,
                  }),
              });
            } catch {
              // If multimodal processing failed, fall back cleanly to transcript_only or metrics_and_caption
              await fs.promises.unlink(downloadedTempPath).catch(() => {});
            }
          }

          const analysisSource: PersonalWinnerAnalysisSource =
            transcript.length >= 24 ? 'transcript_only' : 'metrics_and_caption';

          return extractStructuredWinnerWithAi({
            sourceType: 'instagram_scan',
            platform: 'instagram',
            sourceShortcode: shortcode,
            sourceUrl: url,
            thumbnailUrl,
            titleHint,
            transcript,
            caption,
            views,
            likes,
            comments,
            outlierScore,
            durationSec,
            analysisSource,
            dna,
            uiLanguage: uiLang,
          });
        });

        return res.json({
          ok: true,
          mode: 'instagram_batch',
          winners: analyzedWinners,
          viralVideoInsights: synthesizeViralInsightsFromWinners(
            analyzedWinners,
            dna.niche || 'your niche'
          ),
        });
      } catch (err) {
        return res.status(422).json({
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Could not analyze the selected Reels right now. Please try again.',
        });
      }
    }

    // MODE 2: video_url (Instagram / TikTok / YouTube with strict Pass 5 anti-fabrication gate)
    if (mode === 'video_url') {
      const rawUrl = typeof body.url === 'string' ? body.url.trim() : '';
      const userNote = typeof body.userNote === 'string' ? body.userNote.trim().slice(0, 600) : '';
      if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
        return res.status(400).json(
          localizeServerError(
            'ONBOARDING_INVALID_VIDEO_URL',
            uiLang,
            'Paste a valid public Instagram Reel, TikTok, or YouTube Shorts link.'
          )
        );
      }

      const platform: VideoLinkPlatform = detectVideoPlatformFromUrl(rawUrl);
      if (platform === 'other') {
        return res.status(400).json(
          localizeServerError(
            'ONBOARDING_UNSUPPORTED_PLATFORM',
            uiLang,
            'Only public Instagram Reels/Posts, TikTok, or YouTube Shorts/Videos links are supported here. For local clips, use the Upload Video tab.'
          )
        );
      }

      let shortcode: string | null = null;
      let canonicalUrl = rawUrl;
      let title = '';
      let caption = '';
      let transcript = '';
      let thumbnailUrl: string | null = null;
      let rawVideoUrl: string | null = null;
      let views: number | null = null;
      let likes: number | null = null;
      let comments: number | null = null;
      let durationSec: number | null = null;

      if (platform === 'instagram') {
        const igEv = await fetchInstagramPostWinnerEvidence(rawUrl);
        shortcode = igEv.shortcode;
        canonicalUrl = igEv.canonicalUrl;
        title = igEv.title;
        caption = igEv.caption;
        transcript = igEv.transcript;
        thumbnailUrl = igEv.thumbnailUrl;
        rawVideoUrl = igEv.rawVideoUrl;
        views = igEv.views;
        likes = igEv.likes;
        comments = igEv.comments;
        durationSec = igEv.durationSec;
      } else if (platform === 'youtube') {
        const ytEv = await fetchYouTubeWinnerEvidence(rawUrl);
        canonicalUrl = ytEv.canonicalUrl;
        title = ytEv.title;
        caption = ytEv.caption;
        transcript = ytEv.transcript;
        thumbnailUrl = ytEv.thumbnailUrl;
      } else if (platform === 'tiktok') {
        const ttEv = await fetchTikTokWinnerEvidence(rawUrl);
        canonicalUrl = ttEv.canonicalUrl;
        title = ttEv.title;
        caption = ttEv.caption;
        transcript = ttEv.transcript;
        thumbnailUrl = ttEv.thumbnailUrl;
      }

      // Attempt real multimodal frame extraction if an allowlisted CDN MP4 was resolved
      let downloadedTempPath: string | null = null;
      if (rawVideoUrl && platform === 'instagram') {
        downloadedTempPath = await downloadAllowlistedInstagramVideoTemp(rawVideoUrl);
      }

      if (downloadedTempPath) {
        try {
          const winner = await withMultimodalVideoFile({
            tempPath: downloadedTempPath,
            mimeType: 'video/mp4',
            displayName: `${shortcode || 'winner-link'}.mp4`,
            byokApiKey: routerCtx.byokApiKey,
            run: async (videoPart) =>
              extractStructuredWinnerWithAi({
                sourceType: 'video_url',
                platform,
                sourceShortcode: shortcode,
                sourceUrl: canonicalUrl,
                thumbnailUrl,
                titleHint: title || caption.slice(0, 120),
                transcript,
                caption,
                userNote,
                views,
                likes,
                comments,
                outlierScore: null,
                durationSec,
                analysisSource: 'frames_and_transcript',
                videoPart,
                dna,
                uiLanguage: uiLang,
              }),
          });
          return res.json({
            ok: true,
            mode: 'video_url',
            platform,
            extractedFrameCount: 1,
            winners: [winner],
            viralVideoInsights: synthesizeViralInsightsFromWinners(
              [winner],
              dna.niche || 'your niche'
            ),
          });
        } catch {
          await fs.promises.unlink(downloadedTempPath).catch(() => {});
        }
      }

      // STRICT PASS 5 ANTI-FABRICATION GATE:
      // Zero frames extracted -> require genuine spoken transcript or substantive caption, else HARD-FAIL 422.
      const hasTranscript = hasGenuineSpokenTranscript({
        transcript,
        caption,
        title,
      });
      const readiness = evaluateLinkExtractionReadiness({
        platform,
        extractedFrameCount: 0,
        hasTranscript,
      });
      if (!readiness.ok) {
        return res.status(422).json({
          ok: false,
          code: readiness.code,
          platform: readiness.platform,
          extractedFrameCount: 0,
          hasTranscript: false,
          error: `${readiness.error} Switch to the Upload Video tab or use "Or add details manually" below.`,
        });
      }

      const winner = await extractStructuredWinnerWithAi({
        sourceType: 'video_url',
        platform,
        sourceShortcode: shortcode,
        sourceUrl: canonicalUrl,
        thumbnailUrl,
        titleHint: title || caption.slice(0, 120),
        transcript,
        caption,
        userNote,
        views,
        likes,
        comments,
        outlierScore: null,
        durationSec,
        analysisSource: 'transcript_only',
        dna,
        uiLanguage: uiLang,
      });

      return res.json({
        ok: true,
        mode: 'video_url',
        platform,
        extractedFrameCount: 0,
        hasTranscript: true,
        winners: [winner],
        viralVideoInsights: synthesizeViralInsightsFromWinners([winner], dna.niche || 'your niche'),
      });
    }

    return res.status(400).json(
      localizeServerError(
        'ONBOARDING_INVALID_MODE',
        uiLang,
        'Invalid analysis mode. Use instagram_batch, video_url, or multipart video_upload.'
      )
    );
  });

  return router;
}
