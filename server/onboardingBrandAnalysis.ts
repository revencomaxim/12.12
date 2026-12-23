import { Router, type Response } from 'express';
import { Type } from '@google/genai';
import { scrapeCreatorsFetch } from './scrapeCreatorsPool.ts';
import {
  hasNonScIgProviderConfigured,
  igGetProfile,
  igGetUserReels,
  IgProviderError,
} from './services/igProviders/index.ts';
import {
  requireVerifiedUserOrGuest,
  type AuthRequest,
} from '../src/middleware/auth.ts';
import { safeStructuredCall } from '../src/services/aiRouter.ts';
import {
  bootstrapUserVideoRadar,
  computeMedianViews,
  parseScrapeCreatorsUserReelsPayload,
  type ParsedScrapeCreatorsReel,
} from '../src/services/reelsDatabaseService.ts';
import {
  readCachedChannelPulseSnapshot,
  type ChannelPulseProfileResult,
} from './channelPulseSyncService.ts';
import {
  isSafePublicUrl,
  readResponseTextWithLimit,
  safeFetchPublicUrl,
} from '../src/utils/ssrfGuard.ts';
import { stripLeadingAt } from '../src/utils/handleUtils.ts';
import { normalizeNicheKey } from '../src/utils/nicheKeyUtils.ts';
import {
  compileCreatorAIContext,
  normalizeExternalUrl,
  normalizeInstagramIdentity,
  sanitizeCreatorProfilePayload,
} from '../src/utils/onboardingUtils.ts';
import {
  MAX_SECONDARY_NICHES,
  normalizeNicheAllocationMode,
  sanitizeSecondaryNiches,
  type NicheAllocationMode,
} from '../src/types/nicheLearning.ts';
import {
  VIDEO_DELIVERY_FORMATS,
  normalizeVideoFormat,
  type VideoFormatId,
} from './videoTaxonomy.ts';
import { normalizeTargetLanguage } from './reelLanguageQualityFilter.ts';
import { invalidateBrainCache } from './creatorBrain.ts';
import {
  enqueueNicheLearningJob,
  type NicheLearnerCreatorDnaSnapshot,
} from './nicheLearner.ts';
import { isStudioSyncBackendConfigured } from '../src/db/index.ts';
import {
  getWorkspaceSettingsPayload,
  upsertWorkspaceSettings,
} from '../src/db/studioSyncRepo.ts';
import {
  invalidateUserProfileCache,
  upsertUserProfile,
} from '../src/db/userProfilesRepo.ts';
import {
  buildAiLanguageDirective,
  getRequestUiLanguage,
  localizeServerError,
} from './requestLanguage.ts';
import type { UiLanguage } from '../src/i18n/supportedLanguages.ts';

export type OnboardingBrandPlatform = 'instagram' | 'youtube' | 'tiktok' | 'website';

export interface AnalyzeBrandRequest {
  profileId: string;
  platform?: OnboardingBrandPlatform;
  handleOrUrl?: string;
  optionalContext?: string;
}

export interface BrandWinnerHighlight {
  titleOrHook: string;
  views?: number;
  whyItStoodOut: string;
}

export interface DraftBrandProfile {
  brandNameOrIdentity: string;
  businessModelAndOffer: string;
  primaryNiche: string;
  secondaryNiches: string[];
  targetAudience: string;
  contentOutputLanguage: string;
  voiceAndTone: string;
  detectedFormats: VideoFormatId[];
  topWinnerHighlights: BrandWinnerHighlight[];
  confidence: 'high' | 'medium' | 'low';
  evidenceSummary: string;
  resolvedPlatform?: OnboardingBrandPlatform;
  resolvedHandle?: string;
}

export interface AnalyzeBrandResponse {
  ok: true;
  analysisStatus: 'analyzed' | 'insufficient_data';
  message?: string;
  draftProfile: DraftBrandProfile | null;
}

export interface ConfirmedOnboardingDna {
  primaryNiche: string;
  secondaryNiches?: string[];
  nicheAllocationMode?: NicheAllocationMode;
  brandSummary?: string;
  businessModelAndOffer?: string;
  targetAudience?: string;
  contentOutputLanguage?: string;
  voiceAndTone?: string;
  gearFormat?: string;
  tabooWords?: string[];
  extraNotes?: string;
  instagramHandle?: string;
  detectedFormats?: string[];
  topWinnerHighlights?: BrandWinnerHighlight[];
}

export interface ConfirmProfileRequest {
  profileId: string;
  confirmedDna: ConfirmedOnboardingDna;
  startAutomation?: boolean;
}

export interface ConfirmProfileResponse {
  ok: true;
  dnaSaved: true;
  profileId: string;
  learningJobId: string | null;
  radarSeeded: boolean;
}

export interface FetchedCreatorSignals {
  platform: OnboardingBrandPlatform;
  resolvedHandle: string;
  resolvedUrl: string;
  displayName: string;
  bio: string;
  followers: number | null;
  medianViews?: number | null;
  isPrivate: boolean;
  posts: Array<{
    caption: string;
    views: number | null;
    likes: number;
    comments: number;
    shortcode?: string;
  }>;
  websiteSnippets: string[];
  hasSufficientPublicData: boolean;
  usedPulseCache?: boolean;
}

export interface OnboardingBrandDeps {
  /** Active UI language for localized error messages & AI brand summary output. */
  uiLanguage?: UiLanguage;
  /** Authenticated non-guest user ID used to reuse fresh Channel Pulse snapshots (0 redundant scrapes). */
  bucketUid?: string;
  readPulseCacheFn?: (
    bucketUid: string,
    handle: string
  ) => Promise<ChannelPulseProfileResult | null>;
  fetchSignalsFn?: (params: {
    platform: OnboardingBrandPlatform;
    handleOrUrl: string;
    bucketUid?: string;
    readPulseCacheFn?: (
      bucketUid: string,
      handle: string
    ) => Promise<ChannelPulseProfileResult | null>;
  }) => Promise<FetchedCreatorSignals>;
  callGeminiAnalysisFn?: (params: {
    signals: FetchedCreatorSignals;
    optionalContext: string;
    uiLanguage?: UiLanguage;
  }) => Promise<Record<string, unknown> | null>;
  persistProfileFn?: (params: {
    userId: string;
    profileId: string;
    dna: RequiredNormalizedConfirmedDna;
    nowIso: string;
  }) => Promise<void>;
  invalidateBrainCacheFn?: (userId: string, profileId?: string) => void;
  enqueueNicheLearningFn?: (params: {
    userId: string;
    profileId: string;
    dna: NicheLearnerCreatorDnaSnapshot;
  }) => Promise<{ jobId: string | null }>;
  bootstrapRadarFn?: (params: {
    userId: string;
    nicheLabel: string;
    nicheKey: string;
    interestTags: string[];
    voiceSummary: string;
    targetLanguage: string;
  }) => Promise<void>;
}

export interface RequiredNormalizedConfirmedDna {
  primaryNiche: string;
  secondaryNiches: string[];
  nicheAllocationMode: NicheAllocationMode;
  brandSummary: string;
  businessModelAndOffer: string;
  targetAudience: string;
  contentOutputLanguage: string;
  voiceAndTone: string;
  gearFormat: string;
  tabooWords: string[];
  extraNotes: string;
  instagramHandle: string;
  detectedFormats: VideoFormatId[];
  topWinnerHighlights: BrandWinnerHighlight[];
}

const VALID_PLATFORMS = new Set<OnboardingBrandPlatform>([
  'instagram',
  'youtube',
  'tiktok',
  'website',
]);

const VALID_VIDEO_FORMAT_IDS = new Set<string>(VIDEO_DELIVERY_FORMATS.map((f) => f.id));

const INSUFFICIENT_DATA_MESSAGE =
  "We couldn't pull public posts from that handle—fill in your brand details manually below.";

function cleanStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

export function detectBrandPlatform(
  explicitPlatform: unknown,
  rawHandleOrUrl: string
): OnboardingBrandPlatform {
  if (typeof explicitPlatform === 'string') {
    const lower = explicitPlatform.trim().toLowerCase() as OnboardingBrandPlatform;
    if (VALID_PLATFORMS.has(lower)) {
      return lower;
    }
  }
  const trimmed = rawHandleOrUrl.trim().toLowerCase();
  if (trimmed.includes('youtube.com') || trimmed.includes('youtu.be')) return 'youtube';
  if (trimmed.includes('tiktok.com')) return 'tiktok';
  if (trimmed.includes('instagram.com') || trimmed.includes('instagr.am')) return 'instagram';
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return 'website';
  if (/^[a-z0-9-]+(\.[a-z]{2,})(\/.*)?$/i.test(trimmed) && !trimmed.startsWith('@')) {
    return 'website';
  }
  return 'instagram';
}

export function extractInstagramHandleStrict(rawInput: string): string {
  const normalized = normalizeInstagramIdentity(rawInput);
  const candidate = stripLeadingAt(normalized.handle || rawInput).trim();
  const clean = candidate.replace(/^@+/, '').split(/[/?#\s]/)[0] || '';
  if (!/^[a-z0-9._]{1,30}$/i.test(clean)) return '';
  return clean.toLowerCase();
}

export function normalizeAnalyzeBrandInput(rawBody: unknown): {
  ok: true;
  data: {
    profileId: string;
    platform: OnboardingBrandPlatform;
    handleOrUrl: string;
    optionalContext: string;
  };
} | { ok: false; error: string } {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody)
      ? (rawBody as Record<string, unknown>)
      : {};

  const profileId = cleanStr(body.profileId, 120) || 'default';
  const handleOrUrl = cleanStr(body.handleOrUrl, 300);
  const optionalContext = cleanStr(body.optionalContext, 800);
  const platform = detectBrandPlatform(body.platform, handleOrUrl);

  if (!handleOrUrl && !optionalContext) {
    return {
      ok: false,
      error: 'Enter an Instagram handle, YouTube/TikTok link, website URL, or a brief brand description.',
    };
  }

  return {
    ok: true,
    data: {
      profileId,
      platform,
      handleOrUrl,
      optionalContext,
    },
  };
}

export function mapCanonicalDetectedFormats(rawList: unknown): VideoFormatId[] {
  if (!Array.isArray(rawList)) return [];
  const out: VideoFormatId[] = [];
  const seen = new Set<string>();
  for (const item of rawList) {
    const raw = String(item || '').trim();
    if (!raw) continue;
    const normalized = VALID_VIDEO_FORMAT_IDS.has(raw)
      ? (raw as VideoFormatId)
      : normalizeVideoFormat(raw);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      out.push(normalized);
    }
    if (out.length >= 4) break;
  }
  return out;
}

export function sanitizeDraftBrandProfile(
  raw: Record<string, unknown>,
  signals: FetchedCreatorSignals
): DraftBrandProfile {
  const primaryNiche = cleanStr(raw.primaryNiche, 120) || 'Content Creation';
  const rawSecondary = Array.isArray(raw.secondaryNiches)
    ? raw.secondaryNiches.map((s) => cleanStr(s, 80)).filter(Boolean)
    : [];
  const secondaryNiches = sanitizeSecondaryNiches(rawSecondary, primaryNiche).slice(
    0,
    MAX_SECONDARY_NICHES
  );

  const detectedFormats = mapCanonicalDetectedFormats(raw.detectedFormats);
  const confidenceRaw = String(raw.confidence || '').trim().toLowerCase();
  const confidence: 'high' | 'medium' | 'low' =
    confidenceRaw === 'high' || confidenceRaw === 'medium' || confidenceRaw === 'low'
      ? confidenceRaw
      : signals.posts.length >= 4
        ? 'high'
        : signals.posts.length >= 1 || signals.bio.length >= 25
          ? 'medium'
          : 'low';

  const topWinnerHighlights: BrandWinnerHighlight[] = [];
  if (signals.posts.length > 0 && Array.isArray(raw.topWinnerHighlights)) {
    for (const entry of raw.topWinnerHighlights) {
      if (!entry || typeof entry !== 'object') continue;
      const obj = entry as Record<string, unknown>;
      const titleOrHook = cleanStr(obj.titleOrHook, 180);
      const whyItStoodOut = cleanStr(obj.whyItStoodOut, 260);
      if (!titleOrHook || !whyItStoodOut) continue;
      const viewsNum =
        typeof obj.views === 'number' && Number.isFinite(obj.views) && obj.views > 0
          ? Math.round(obj.views)
          : undefined;
      topWinnerHighlights.push({
        titleOrHook,
        ...(viewsNum !== undefined ? { views: viewsNum } : {}),
        whyItStoodOut,
      });
      if (topWinnerHighlights.length >= 3) break;
    }
  }

  return {
    brandNameOrIdentity:
      cleanStr(raw.brandNameOrIdentity, 180) ||
      signals.displayName ||
      (signals.resolvedHandle ? `@${signals.resolvedHandle}` : 'Creator Brand'),
    businessModelAndOffer:
      cleanStr(raw.businessModelAndOffer, 240) ||
      'Building personal audience / not monetized yet',
    primaryNiche,
    secondaryNiches,
    targetAudience:
      cleanStr(raw.targetAudience, 240) || 'Short-form video viewers interested in this niche',
    contentOutputLanguage: normalizeTargetLanguage(
      typeof raw.contentOutputLanguage === 'string' ? raw.contentOutputLanguage : 'English'
    ),
    voiceAndTone:
      cleanStr(raw.voiceAndTone, 220) || 'Direct, practical, and conversational',
    detectedFormats,
    topWinnerHighlights,
    confidence,
    evidenceSummary:
      cleanStr(raw.evidenceSummary, 360) ||
      'Inferred from your public profile details and recent posts.',
    resolvedPlatform: signals.platform,
    resolvedHandle: signals.resolvedHandle || undefined,
  };
}

export function normalizeConfirmedOnboardingDna(rawBody: unknown): {
  ok: true;
  data: {
    profileId: string;
    confirmedDna: RequiredNormalizedConfirmedDna;
    startAutomation: boolean;
  };
} | { ok: false; error: string } {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody)
      ? (rawBody as Record<string, unknown>)
      : {};

  const profileId = cleanStr(body.profileId, 120) || 'default';
  const rawDna =
    body.confirmedDna && typeof body.confirmedDna === 'object' && !Array.isArray(body.confirmedDna)
      ? (body.confirmedDna as Record<string, unknown>)
      : null;

  if (!rawDna) {
    return { ok: false, error: 'Missing confirmedDna payload.' };
  }

  const primaryNiche = cleanStr(rawDna.primaryNiche, 120);
  if (!primaryNiche) {
    return { ok: false, error: 'Primary niche is required to save your Creator DNA.' };
  }

  const rawSecondary = Array.isArray(rawDna.secondaryNiches)
    ? rawDna.secondaryNiches.map((s) => cleanStr(s, 80)).filter(Boolean)
    : [];
  const secondaryNiches = sanitizeSecondaryNiches(rawSecondary, primaryNiche).slice(
    0,
    MAX_SECONDARY_NICHES
  );

  const nicheAllocationMode = normalizeNicheAllocationMode(
    typeof rawDna.nicheAllocationMode === 'string' ? rawDna.nicheAllocationMode : undefined
  );

  const rawTaboo = Array.isArray(rawDna.tabooWords)
    ? rawDna.tabooWords
    : typeof rawDna.tabooWords === 'string'
      ? rawDna.tabooWords.split(/[,;\n]+/)
      : [];
  const tabooWords = Array.from(
    new Set(
      rawTaboo
        .map((w) => cleanStr(w, 64))
        .filter((w) => w.length >= 2)
    )
  ).slice(0, 30);

  const topWinnerHighlights: BrandWinnerHighlight[] = [];
  if (Array.isArray(rawDna.topWinnerHighlights)) {
    for (const item of rawDna.topWinnerHighlights) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const titleOrHook = cleanStr(obj.titleOrHook, 180);
      const whyItStoodOut = cleanStr(obj.whyItStoodOut, 260);
      if (!titleOrHook) continue;
      const viewsNum =
        typeof obj.views === 'number' && Number.isFinite(obj.views) && obj.views > 0
          ? Math.round(obj.views)
          : undefined;
      topWinnerHighlights.push({
        titleOrHook,
        ...(viewsNum !== undefined ? { views: viewsNum } : {}),
        whyItStoodOut: whyItStoodOut || 'Top performing post from creator account.',
      });
      if (topWinnerHighlights.length >= 3) break;
    }
  }

  return {
    ok: true,
    data: {
      profileId,
      confirmedDna: {
        primaryNiche,
        secondaryNiches,
        nicheAllocationMode,
        brandSummary: cleanStr(rawDna.brandSummary, 240),
        businessModelAndOffer: cleanStr(rawDna.businessModelAndOffer, 300),
        targetAudience: cleanStr(rawDna.targetAudience, 300),
        contentOutputLanguage: normalizeTargetLanguage(
          typeof rawDna.contentOutputLanguage === 'string'
            ? rawDna.contentOutputLanguage
            : 'English'
        ),
        voiceAndTone: cleanStr(rawDna.voiceAndTone, 240),
        gearFormat: cleanStr(rawDna.gearFormat, 240),
        tabooWords,
        extraNotes: cleanStr(rawDna.extraNotes, 600),
        instagramHandle: extractInstagramHandleStrict(String(rawDna.instagramHandle || '')),
        detectedFormats: mapCanonicalDetectedFormats(rawDna.detectedFormats),
        topWinnerHighlights,
      },
      startAutomation: body.startAutomation !== false,
    },
  };
}

/**
 * Read-only public profile & recent posts lookup (never modifies frozen scrapeCreatorsPool.ts,
 * never writes to DB, and blocks private/loopback URLs via ssrfGuard).
 */
async function fetchPublicCreatorSignals(params: {
  platform: OnboardingBrandPlatform;
  handleOrUrl: string;
  bucketUid?: string;
  readPulseCacheFn?: (
    bucketUid: string,
    handle: string
  ) => Promise<ChannelPulseProfileResult | null>;
}): Promise<FetchedCreatorSignals> {
  const { platform, handleOrUrl, bucketUid, readPulseCacheFn } = params;
  const emptyResult: FetchedCreatorSignals = {
    platform,
    resolvedHandle: '',
    resolvedUrl: '',
    displayName: '',
    bio: '',
    followers: null,
    medianViews: null,
    isPrivate: false,
    posts: [],
    websiteSnippets: [],
    hasSufficientPublicData: false,
  };

  if (!handleOrUrl) {
    return emptyResult;
  }

  // 1. Instagram: reuse fresh Channel Pulse snapshot first (0 redundant scrapes), then IG router
  if (platform === 'instagram') {
    const cleanHandle = extractInstagramHandleStrict(handleOrUrl);
    if (!cleanHandle) return emptyResult;

    const result: FetchedCreatorSignals = {
      ...emptyResult,
      resolvedHandle: cleanHandle,
      resolvedUrl: `https://www.instagram.com/${cleanHandle}/`,
    };

    // Fast path: reuse fresh authenticated Channel Pulse cache (real play_count views + merged captions)
    if (bucketUid && bucketUid !== '__public_ig_metrics__') {
      try {
        const readCache = readPulseCacheFn ?? readCachedChannelPulseSnapshot;
        const cachedPulse = await readCache(bucketUid, cleanHandle);
        if (cachedPulse && Array.isArray(cachedPulse.recentPosts) && cachedPulse.recentPosts.length > 0) {
          result.isPrivate = Boolean(cachedPulse.isPrivate);
          result.displayName = cleanStr(
            cachedPulse.fullName || cachedPulse.username || cleanHandle,
            120
          );
          if (typeof cachedPulse.followersCount === 'number' && Number.isFinite(cachedPulse.followersCount)) {
            result.followers = Math.max(0, Math.round(cachedPulse.followersCount));
          }
          const sortedPosts = [...cachedPulse.recentPosts]
            .sort((a, b) => {
              const va = Number(a.viewCount ?? 0);
              const vb = Number(b.viewCount ?? 0);
              if (vb !== va) return vb - va;
              return (Number(b.likeCount ?? 0) + Number(b.commentCount ?? 0) * 3) -
                (Number(a.likeCount ?? 0) + Number(a.commentCount ?? 0) * 3);
            })
            .slice(0, 12);

          result.posts = sortedPosts.map((p) => {
            const rawViews = Number(p.viewCount);
            return {
              caption: cleanStr(p.caption || '', 360),
              views: Number.isFinite(rawViews) && rawViews > 0 ? Math.round(rawViews) : null,
              likes: typeof p.likeCount === 'number' && Number.isFinite(p.likeCount) ? p.likeCount : 0,
              comments: typeof p.commentCount === 'number' && Number.isFinite(p.commentCount) ? p.commentCount : 0,
              shortcode: p.shortcode,
            };
          });
          const positiveViews = cachedPulse.recentPosts
            .map((p) => Number(p.viewCount))
            .filter((v) => Number.isFinite(v) && v > 0);
          result.medianViews =
            positiveViews.length > 0 ? Math.round(computeMedianViews(positiveViews)) : null;
          result.usedPulseCache = true;
          result.hasSufficientPublicData = !result.isPrivate && result.posts.length > 0;
          if (result.hasSufficientPublicData) {
            return result;
          }
        }
      } catch {
        // Fall through cleanly to live IG provider router
      }
    }

    try {
      if (hasNonScIgProviderConfigured()) {
        const [profileRes, reelsRes] = await Promise.allSettled([
          igGetProfile(cleanHandle, { timeoutMs: 9_000 }),
          igGetUserReels(cleanHandle, null, { timeoutMs: 11_000 }),
        ]);

        if (profileRes.status === 'fulfilled') {
          const prof = profileRes.value;
          result.isPrivate = Boolean(prof.isPrivate);
          result.displayName = cleanStr(prof.fullName || prof.username || cleanHandle, 120);
          result.bio = cleanStr(prof.bio || '', 500);
          if (typeof prof.followersCount === 'number' && Number.isFinite(prof.followersCount)) {
            result.followers = Math.max(0, Math.round(prof.followersCount));
          }
        } else if (
          profileRes.reason instanceof IgProviderError &&
          profileRes.reason.code === 'NOT_FOUND_OR_PRIVATE' &&
          profileRes.reason.message.toLowerCase().includes('private')
        ) {
          result.isPrivate = true;
        }

        if (!result.isPrivate && reelsRes.status === 'fulfilled') {
          const sortedReels = [...reelsRes.value.items]
            .sort((a, b) => (b.views ?? 0) - (a.views ?? 0))
            .slice(0, 12);

          result.posts = sortedReels.map((r) => ({
            caption: cleanStr(r.caption || '', 360),
            views: typeof r.views === 'number' && Number.isFinite(r.views) ? r.views : null,
            likes: typeof r.likes === 'number' && Number.isFinite(r.likes) ? r.likes : 0,
            comments: typeof r.comments === 'number' && Number.isFinite(r.comments) ? r.comments : 0,
            shortcode: r.shortcode,
          }));
        }
      } else {
        const [profileRes, reelsRes] = await Promise.allSettled([
          scrapeCreatorsFetch(
            `/v1/instagram/profile?handle=${encodeURIComponent(cleanHandle)}&cache_max_age=7d`,
            { timeoutMs: 9_000 }
          ),
          scrapeCreatorsFetch(
            `/v1/instagram/user/reels?handle=${encodeURIComponent(cleanHandle)}&cache_max_age=7d`,
            { timeoutMs: 11_000 }
          ),
        ]);

        if (profileRes.status === 'fulfilled' && profileRes.value.ok) {
          const json = (await profileRes.value.json().catch(() => null)) as Record<
            string,
            unknown
          > | null;
          const userObj =
            (json?.data &&
            typeof json.data === 'object' &&
            (json.data as Record<string, unknown>).user &&
            typeof (json.data as Record<string, unknown>).user === 'object'
              ? ((json.data as Record<string, unknown>).user as Record<string, unknown>)
              : null) ||
            (json?.user && typeof json.user === 'object'
              ? (json.user as Record<string, unknown>)
              : null) ||
            json;

          if (userObj) {
            if (userObj.is_private === true) {
              result.isPrivate = true;
            }
            result.displayName = cleanStr(
              userObj.full_name || userObj.name || userObj.username || cleanHandle,
              120
            );
            result.bio = cleanStr(
              userObj.biography || userObj.bio || userObj.description || '',
              500
            );
            const followerRaw =
              (userObj.edge_followed_by && typeof userObj.edge_followed_by === 'object'
                ? (userObj.edge_followed_by as Record<string, unknown>).count
                : undefined) ??
              userObj.follower_count ??
              userObj.followers;
            const followerNum = Number(followerRaw);
            if (Number.isFinite(followerNum) && followerNum >= 0) {
              result.followers = Math.round(followerNum);
            }
          }
        }

        if (!result.isPrivate && reelsRes.status === 'fulfilled' && reelsRes.value.ok) {
          const reelsJson = await reelsRes.value.json().catch(() => null);
          const parsedReels: ParsedScrapeCreatorsReel[] = reelsJson
            ? parseScrapeCreatorsUserReelsPayload(reelsJson, cleanHandle)
            : [];
          const sortedReels = [...parsedReels]
            .sort((a, b) => (b.views ?? 0) - (a.views ?? 0))
            .slice(0, 12);

          result.posts = sortedReels.map((r) => ({
            caption: cleanStr(r.caption || r.title || '', 360),
            views: typeof r.views === 'number' && Number.isFinite(r.views) ? r.views : null,
            likes: typeof r.likes === 'number' && Number.isFinite(r.likes) ? r.likes : 0,
            comments: typeof r.comments === 'number' && Number.isFinite(r.comments) ? r.comments : 0,
            shortcode: r.shortcode,
          }));
        }
      }
    } catch {
      // Fall through cleanly to insufficient_data check
    }

    const positiveViews = result.posts
      .map((p) => (typeof p.views === 'number' ? p.views : 0))
      .filter((v) => Number.isFinite(v) && v > 0);
    if (positiveViews.length > 0) {
      result.medianViews = Math.round(computeMedianViews(positiveViews));
    }

    result.hasSufficientPublicData =
      !result.isPrivate &&
      (result.posts.length > 0 || result.bio.length >= 20);
    return result;
  }

  // 2. YouTube / TikTok / Website via SSRF-safe public fetch
  let targetUrl = normalizeExternalUrl(handleOrUrl);
  if (!targetUrl && platform === 'youtube') {
    const cleanYt = stripLeadingAt(handleOrUrl).replace(/[^a-zA-Z0-9._-]/g, '');
    if (cleanYt) targetUrl = `https://www.youtube.com/@${cleanYt}`;
  } else if (!targetUrl && platform === 'tiktok') {
    const cleanTt = stripLeadingAt(handleOrUrl).replace(/[^a-zA-Z0-9._-]/g, '');
    if (cleanTt) targetUrl = `https://www.tiktok.com/@${cleanTt}`;
  }

  if (!targetUrl) return emptyResult;

  const safeUrl = await isSafePublicUrl(targetUrl);
  if (!safeUrl) return emptyResult;

  const result: FetchedCreatorSignals = {
    ...emptyResult,
    resolvedUrl: safeUrl.toString(),
    resolvedHandle: stripLeadingAt(
      safeUrl.pathname.split('/').filter(Boolean)[0] || safeUrl.hostname
    ).slice(0, 60),
  };

  try {
    const { response: res } = await safeFetchPublicUrl(safeUrl.toString(), {
      method: 'GET',
      timeoutMs: 6_500,
      maxRedirects: 2,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; YouTuMaxCreatorOS/1.0)',
        Accept: 'text/html,application/xhtml+xml;q=0.9,text/plain;q=0.8',
      },
    });
    if (!res.ok) return result;
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('text/html') && !contentType.includes('text/plain')) {
      return result;
    }

    const html = (await readResponseTextWithLimit(res, 256 * 1024)).slice(0, 90_000);
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const ogTitleMatch = html.match(
      /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i
    );
    const descMatch =
      html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i);
    const headings = Array.from(html.matchAll(/<h[12][^>]*>([\s\S]*?)<\/h[12]>/gi))
      .map((m) => decodeHtmlEntities(m[1].replace(/<[^>]+>/g, ' ')))
      .filter((s) => s.length >= 4 && s.length <= 160)
      .slice(0, 6);

    const title = decodeHtmlEntities((ogTitleMatch?.[1] || titleMatch?.[1] || '').slice(0, 140));
    const desc = decodeHtmlEntities((descMatch?.[1] || '').slice(0, 420));

    // Ignore generic login-wall or error titles
    const looksGenericWall = /^(instagram|tiktok|log in|sign in|404|not found|access denied)/i.test(
      title.trim()
    );
    if (!looksGenericWall && title) {
      result.displayName = title.replace(/\s*[-|•]\s*(YouTube|Instagram|TikTok).*$/i, '').trim();
    }
    if (!looksGenericWall && desc) {
      result.bio = desc;
    }
    result.websiteSnippets = headings;
    result.hasSufficientPublicData = Boolean(
      (result.bio && result.bio.length >= 20) ||
        result.websiteSnippets.length >= 2 ||
        (result.displayName && result.displayName.length >= 4 && result.bio.length >= 10)
    );
  } catch {
    // Non-fatal: return empty signals so endpoint returns insufficient_data cleanly
  }

  return result;
}

export function buildBrandAnalysisPrompt(params: {
  signals: FetchedCreatorSignals;
  optionalContext: string;
  uiLanguage?: UiLanguage;
}): string {
  const { signals, optionalContext, uiLanguage = 'en' } = params;
  const canonicalFormatsList = VIDEO_DELIVERY_FORMATS.map((f) => `${f.id} (${f.label})`).join(', ');
  const langDirective = buildAiLanguageDirective({
    uiLanguage,
    scope: 'all_fields',
  });

  const postsBlock =
    signals.posts.length > 0
      ? signals.posts
          .slice(0, 12)
          .map((p, idx) => {
            const metricBits = [
              p.views !== null ? `${p.views.toLocaleString()} views` : null,
              p.likes > 0 ? `${p.likes.toLocaleString()} likes` : null,
              p.comments > 0 ? `${p.comments.toLocaleString()} comments` : null,
            ]
              .filter(Boolean)
              .join(' · ');
            return `${idx + 1}. [${metricBits || 'metrics unavailable'}] ${p.caption || '(no caption)'}`;
          })
          .join('\n')
      : '(No public posts fetched)';

  return `You are a sharp, grounded Brand & Creator Strategist calibrating a new creator's YouTuMax workspace.
Analyze ONLY the real fetched creator signals and optional user note below. NEVER invent fake revenue, fake offers, or fake post views that are not grounded in the evidence below.

${langDirective}

CREATOR SIGNALS:
- Platform: ${signals.platform}
- Handle / URL: ${signals.resolvedHandle || signals.resolvedUrl || '(none)'}
- Display Name: ${signals.displayName || '(unknown)'}
- Followers: ${signals.followers !== null ? signals.followers.toLocaleString() : '(unknown)'}
${typeof signals.medianViews === 'number' && signals.medianViews > 0 ? `- Median Views Baseline: ${signals.medianViews.toLocaleString()}` : ''}
- Bio / Description: ${signals.bio || '(none)'}
${signals.websiteSnippets.length > 0 ? `- Page Headings: ${signals.websiteSnippets.join(' | ')}` : ''}
${optionalContext ? `- Creator's Extra Note: "${optionalContext}"` : ''}

FETCHED PUBLIC POSTS / REELS (sorted by highest views first):
${postsBlock}

CANONICAL VIDEO FORMAT IDs (choose 1–3 exact IDs ONLY from this list for detectedFormats):
${canonicalFormatsList}

INSTRUCTIONS:
1. brandNameOrIdentity: Short concrete summary of who this creator/brand is.
2. businessModelAndOffer: What they actually do or sell (e.g., "1-on-1 fitness coaching", "SaaS founder", "Filmmaking education"). If no product/offer is visible, write "Building personal audience / not monetized yet" (localized into the active language).
3. primaryNiche: 1 clear, canonical niche label (2–4 words).
4. secondaryNiches: 0–3 distinct secondary niches that complement primaryNiche (STRICT MAX 3, never repeat primaryNiche).
5. targetAudience: Specific description of who their content speaks to.
6. contentOutputLanguage: Primary language of their captions/bio (canonical English language name such as "English", "German", "Romanian", "Spanish", "French", "Italian", "Portuguese", "Russian"; default "English").
7. voiceAndTone: Concrete, observable tone (no buzzword fluff).
8. detectedFormats: 1–3 exact canonical IDs from the list above.
9. topWinnerHighlights: Up to 3 real top posts from FETCHED PUBLIC POSTS above (include real views number only if present in fetched posts). If no public posts were fetched, return an empty array [].
10. confidence: "high" | "medium" | "low".
11. evidenceSummary: 1–2 crisp sentences explaining which concrete signals in their bio/posts led to this summary.`;
}

async function runGeminiBrandAnalysis(params: {
  signals: FetchedCreatorSignals;
  optionalContext: string;
  uiLanguage?: UiLanguage;
}): Promise<Record<string, unknown> | null> {
  const prompt = buildBrandAnalysisPrompt(params);

  const schema: Record<string, unknown> = {
    type: Type.OBJECT,
    properties: {
      brandNameOrIdentity: { type: Type.STRING },
      businessModelAndOffer: { type: Type.STRING },
      primaryNiche: { type: Type.STRING },
      secondaryNiches: { type: Type.ARRAY, items: { type: Type.STRING } },
      targetAudience: { type: Type.STRING },
      contentOutputLanguage: { type: Type.STRING },
      voiceAndTone: { type: Type.STRING },
      detectedFormats: { type: Type.ARRAY, items: { type: Type.STRING } },
      topWinnerHighlights: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            titleOrHook: { type: Type.STRING },
            views: { type: Type.NUMBER },
            whyItStoodOut: { type: Type.STRING },
          },
          required: ['titleOrHook', 'whyItStoodOut'],
        },
      },
      confidence: { type: Type.STRING },
      evidenceSummary: { type: Type.STRING },
    },
    required: [
      'brandNameOrIdentity',
      'businessModelAndOffer',
      'primaryNiche',
      'secondaryNiches',
      'targetAudience',
      'contentOutputLanguage',
      'voiceAndTone',
      'detectedFormats',
      'topWinnerHighlights',
      'confidence',
      'evidenceSummary',
    ],
  };

  const result = await safeStructuredCall<Record<string, unknown>>({
    task: 'onboarding-synthesis',
    contents: prompt,
    responseSchema: schema,
    skipCreatorContext: true,
    validate: (parsed) => {
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ok: false, errors: ['Brand analysis response must be a JSON object.'] };
      }
      const obj = parsed as Record<string, unknown>;
      if (typeof obj.primaryNiche !== 'string' || !obj.primaryNiche.trim()) {
        return { ok: false, errors: ['Missing required primaryNiche string.'] };
      }
      return { ok: true };
    },
    buildFallback: () => ({}),
  });

  if (!result.ok || result.usedFallback || !result.data) {
    return null;
  }
  return typeof result.data.primaryNiche === 'string' && result.data.primaryNiche.trim()
    ? result.data
    : null;
}

/**
 * Pure/injectable orchestration for `POST /api/onboarding/analyze-brand`.
 * Strictly read-only: performs ZERO DB writes and ZERO background automation triggers.
 */
export async function analyzeBrandPresence(
  rawBody: unknown,
  deps: OnboardingBrandDeps = {}
): Promise<
  | { status: 200; body: AnalyzeBrandResponse }
  | { status: 400 | 502; body: { ok: false; error: string } }
> {
  const parsed = normalizeAnalyzeBrandInput(rawBody);
  if (!parsed.ok) {
    return { status: 400, body: { ok: false, error: parsed.error } };
  }

  const { platform, handleOrUrl, optionalContext } = parsed.data;
  const fetchFn = deps.fetchSignalsFn ?? fetchPublicCreatorSignals;

  const signals = handleOrUrl
    ? await fetchFn({
        platform,
        handleOrUrl,
        bucketUid: deps.bucketUid,
        readPulseCacheFn: deps.readPulseCacheFn,
      })
    : {
        platform,
        resolvedHandle: '',
        resolvedUrl: '',
        displayName: '',
        bio: '',
        followers: null,
        medianViews: null,
        isPrivate: false,
        posts: [],
        websiteSnippets: [],
        hasSufficientPublicData: false,
      };

  const uiLang: UiLanguage = deps.uiLanguage ?? 'en';
  const localizedInsufficient = localizeServerError(
    'ONBOARDING_INSUFFICIENT_DATA',
    uiLang,
    INSUFFICIENT_DATA_MESSAGE
  ).error;

  const hasMeaningfulContext = optionalContext.length >= 18;

  if (!signals.hasSufficientPublicData && !hasMeaningfulContext) {
    return {
      status: 200,
      body: {
        ok: true,
        analysisStatus: 'insufficient_data',
        message: localizedInsufficient,
        draftProfile: null,
      },
    };
  }

  const callAi = deps.callGeminiAnalysisFn ?? runGeminiBrandAnalysis;
  const aiRaw = await callAi({ signals, optionalContext, uiLanguage: uiLang }).catch(() => null);

  if (!aiRaw) {
    return {
      status: 200,
      body: {
        ok: true,
        analysisStatus: 'insufficient_data',
        message: localizedInsufficient,
        draftProfile: null,
      },
    };
  }

  const draftProfile = sanitizeDraftBrandProfile(aiRaw, signals);
  return {
    status: 200,
    body: {
      ok: true,
      analysisStatus: 'analyzed',
      draftProfile,
    },
  };
}

/**
 * Default persistence via existing `/api/studio-sync/*` (`workspaceSettings`) and `userProfiles`
 * strictly scoped to `(userId, profileId)`.
 */
async function persistConfirmedOnboardingProfileToStudioSync(params: {
  userId: string;
  profileId: string;
  dna: RequiredNormalizedConfirmedDna;
  nowIso: string;
}): Promise<void> {
  const normalizedUid = String(params.userId || '').trim().toLowerCase();
  if (
    !isStudioSyncBackendConfigured() ||
    !normalizedUid ||
    normalizedUid === 'guest' ||
    normalizedUid.startsWith('guest_') ||
    normalizedUid.startsWith('guest-')
  ) {
    return;
  }

  const { userId, profileId, dna, nowIso } = params;
  const allNiches = [dna.primaryNiche, ...dna.secondaryNiches];
  const storedSettings = await getWorkspaceSettingsPayload(userId).catch(() => null);

  const currentSettings =
    storedSettings?.payload && typeof storedSettings.payload === 'object'
      ? ({ ...storedSettings.payload } as Record<string, unknown>)
      : {};

  const existingCollection =
    currentSettings.creatorProfiles && typeof currentSettings.creatorProfiles === 'object'
      ? ({ ...(currentSettings.creatorProfiles as Record<string, unknown>) } as Record<
          string,
          unknown
        >)
      : { activeProfileId: profileId, profiles: [] };

  const rawProfiles = Array.isArray(existingCollection.profiles)
    ? [...(existingCollection.profiles as Array<Record<string, unknown>>)]
    : [];

  const targetIdx = rawProfiles.findIndex(
    (p) => p && typeof p === 'object' && String(p.id || '').trim() === profileId
  );

  const prevRecord =
    targetIdx >= 0 && rawProfiles[targetIdx] && typeof rawProfiles[targetIdx] === 'object'
      ? rawProfiles[targetIdx]
      : {};
  const prevPersonalization =
    prevRecord.personalization && typeof prevRecord.personalization === 'object'
      ? (prevRecord.personalization as Record<string, unknown>)
      : {};
  const prevIdentityVoice =
    prevPersonalization.identityVoice && typeof prevPersonalization.identityVoice === 'object'
      ? (prevPersonalization.identityVoice as Record<string, unknown>)
      : {};
  const prevGearFormat =
    prevPersonalization.gearFormat && typeof prevPersonalization.gearFormat === 'object'
      ? (prevPersonalization.gearFormat as Record<string, unknown>)
      : {};
  const prevBrandIdentity =
    prevRecord.brandIdentity && typeof prevRecord.brandIdentity === 'object'
      ? (prevRecord.brandIdentity as Record<string, unknown>)
      : {};
  const prevMemory =
    prevRecord.creatorMemory && typeof prevRecord.creatorMemory === 'object'
      ? (prevRecord.creatorMemory as Record<string, unknown>)
      : {};
  const existingActiveContext = Array.isArray(prevMemory.activeContext)
    ? [...prevMemory.activeContext]
    : [];
  if (dna.extraNotes) {
    const alreadyExists = existingActiveContext.some(
      (r) =>
        r &&
        typeof r === 'object' &&
        String((r as Record<string, unknown>).text || '').trim().toLowerCase() ===
          dna.extraNotes.toLowerCase()
    );
    if (!alreadyExists) {
      existingActiveContext.push({
        id: `onboarding_rule_${Date.now()}`,
        category: 'activeContext',
        memoryGroup: 'rules_preferences',
        text: dna.extraNotes,
        source: 'user',
        pinned: true,
        updatedAtIso: nowIso,
      });
    }
  }

  const updatedRecord: Record<string, unknown> = {
    ...prevRecord,
    id: profileId,
    name: dna.brandSummary || String(prevRecord.name || '') || dna.primaryNiche,
    niche: dna.primaryNiche,
    secondaryNiches: dna.secondaryNiches,
    nicheAllocationMode: dna.nicheAllocationMode,
    ...(dna.instagramHandle
      ? {
          instagramHandle: `@${dna.instagramHandle}`,
          instagramUrl: `https://www.instagram.com/${dna.instagramHandle}/`,
        }
      : {}),
    brandIdentity: {
      ...prevBrandIdentity,
      brandName: dna.brandSummary || String(prevBrandIdentity.brandName || '') || dna.primaryNiche,
      positioning: dna.brandSummary || String(prevBrandIdentity.positioning || ''),
      coreOffers: dna.businessModelAndOffer || String(prevBrandIdentity.coreOffers || ''),
      targetAudience: dna.targetAudience || String(prevBrandIdentity.targetAudience || ''),
      toneOfVoice: dna.voiceAndTone || String(prevBrandIdentity.toneOfVoice || ''),
    },
    personalization: {
      ...prevPersonalization,
      identityVoice: {
        ...prevIdentityVoice,
        contentOutputLanguage: dna.contentOutputLanguage,
        tabooWords: dna.tabooWords.length > 0 ? dna.tabooWords : prevIdentityVoice.tabooWords || [],
      },
      gearFormat: {
        ...prevGearFormat,
        ...(dna.gearFormat ? { cameraBody: dna.gearFormat } : {}),
        ...(dna.detectedFormats.length > 0 ? { preferredFormats: dna.detectedFormats } : {}),
      },
    },
    ...(existingActiveContext.length > 0
      ? {
          creatorMemory: {
            version: typeof prevMemory.version === 'number' ? prevMemory.version : 1,
            provenPatterns: Array.isArray(prevMemory.provenPatterns) ? prevMemory.provenPatterns : [],
            avoidList: Array.isArray(prevMemory.avoidList) ? prevMemory.avoidList : [],
            activeContext: existingActiveContext,
            updatedAtIso: nowIso,
          },
        }
      : {}),
    onboardingCompletedAt: nowIso,
    updatedAt: nowIso,
  };

  if (targetIdx >= 0) {
    rawProfiles[targetIdx] = updatedRecord;
  } else {
    rawProfiles.push(updatedRecord);
  }

  const nextSettings = {
    ...currentSettings,
    creatorProfiles: {
      ...existingCollection,
      activeProfileId: profileId,
      profiles: rawProfiles,
    },
    updatedAt: nowIso,
  };

  try {
    await upsertWorkspaceSettings(userId, nextSettings);
  } catch (err) {
    console.warn(
      '[onboardingConfirm] Workspace settings sync warning (client retains local profile):',
      err instanceof Error ? err.message : err
    );
    return;
  }

  // Also keep primary `user_profiles` row in sync so legacy readers see completed onboarding immediately
  const compiledContext = compileCreatorAIContext({
    instagramHandle: dna.instagramHandle ? `@${dna.instagramHandle}` : '',
    instagramUrl: dna.instagramHandle ? `https://www.instagram.com/${dna.instagramHandle}/` : '',
    niche: dna.primaryNiche,
    niches: allNiches,
    businessType: 'solo-creator',
    primaryGrowthObjective: 'followers-subscribers',
    targetFollowersMilestone: '10k',
    weeklyCadence: '3-5x / week',
    currentBottleneck: 'opening-hooks',
    brandVoices: dna.voiceAndTone ? [dna.voiceAndTone] : [],
    brandVoiceStyle: {
      toneAttributes: dna.voiceAndTone ? [dna.voiceAndTone] : [],
      speakingCadence: '',
      targetAudience: dna.targetAudience,
      coreOffer: dna.businessModelAndOffer,
      writingSample: '',
      avoidRules: dna.tabooWords,
    },
  });

  const userProfilePayload = sanitizeCreatorProfilePayload({
    userUid: userId,
    instagramHandle: dna.instagramHandle ? `@${dna.instagramHandle}` : '',
    instagramUrl: dna.instagramHandle ? `https://www.instagram.com/${dna.instagramHandle}/` : '',
    niche: dna.primaryNiche,
    niches: allNiches,
    customNiches: allNiches,
    brandVoices: dna.voiceAndTone ? [dna.voiceAndTone] : [],
    brandIdentity: {
      brandName: dna.brandSummary || dna.primaryNiche,
      positioning: dna.brandSummary,
      coreOffers: dna.businessModelAndOffer,
      targetAudience: dna.targetAudience,
      toneOfVoice: dna.voiceAndTone,
    },
    brandVoiceStyle: {
      toneAttributes: dna.voiceAndTone ? [dna.voiceAndTone] : [],
      speakingCadence: '',
      targetAudience: dna.targetAudience,
      coreOffer: dna.businessModelAndOffer,
      writingSample: '',
      avoidRules: dna.tabooWords,
    },
    aiContext: compiledContext,
    onboardingCompletedAt: nowIso,
    onboardingSkippedAt: null,
    updatedAt: nowIso,
  });

  await upsertUserProfile(userId, userProfilePayload).catch(() => undefined);
  invalidateUserProfileCache(userId);
}

/**
 * Pure/injectable orchestration for `POST /api/onboarding/confirm-profile`.
 * Persists strictly to `(userId, profileId)`, invalidates brain cache, and triggers
 * background 30-video niche learning + language-filtered VideoRadar seeding.
 */
export async function confirmOnboardingProfile(
  userId: string,
  rawBody: unknown,
  deps: OnboardingBrandDeps = {}
): Promise<
  | { status: 200; body: ConfirmProfileResponse }
  | { status: 400 | 401; body: { ok: false; error: string } }
> {
  const cleanUserId = cleanStr(userId, 128);
  if (!cleanUserId) {
    return { status: 401, body: { ok: false, error: 'Unauthorized: Sign in required.' } };
  }

  const parsed = normalizeConfirmedOnboardingDna(rawBody);
  if (!parsed.ok) {
    return { status: 400, body: { ok: false, error: parsed.error } };
  }

  const { profileId, confirmedDna, startAutomation } = parsed.data;
  const nowIso = new Date().toISOString();

  // 1. Persist confirmed DNA strictly scoped to (userId, profileId)
  const persistFn = deps.persistProfileFn ?? persistConfirmedOnboardingProfileToStudioSync;
  await persistFn({
    userId: cleanUserId,
    profileId,
    dna: confirmedDna,
    nowIso,
  });

  // 2. Immediately invalidate Creator Brain cache for (userId, profileId)
  const invalidateFn = deps.invalidateBrainCacheFn ?? invalidateBrainCache;
  invalidateFn(cleanUserId, profileId);

  let learningJobId: string | null = null;
  let radarSeeded = false;

  // 3. Launch background 30-video multi-niche learning + language-filtered VideoRadar seeding
  if (startAutomation && confirmedDna.primaryNiche) {
    const dnaSnapshot: NicheLearnerCreatorDnaSnapshot = {
      niche: confirmedDna.primaryNiche,
      secondaryNiches: confirmedDna.secondaryNiches,
      nicheAllocationMode: confirmedDna.nicheAllocationMode,
      targetAudience: confirmedDna.targetAudience,
      coreOffer: confirmedDna.businessModelAndOffer,
      toneOfVoice: confirmedDna.voiceAndTone,
      tabooWords: confirmedDna.tabooWords,
      contentOutputLanguage: confirmedDna.contentOutputLanguage,
    };

    const enqueueFn =
      deps.enqueueNicheLearningFn ??
      (async ({ userId: u, profileId: p, dna }) => {
        const res = await enqueueNicheLearningJob(u, p, dna, {
          triggeredBy: 'onboarding_or_dna',
        });
        return { jobId: res.job?.id ?? null };
      });

    try {
      const enqueueRes = await enqueueFn({
        userId: cleanUserId,
        profileId,
        dna: dnaSnapshot,
      });
      learningJobId = enqueueRes.jobId;
    } catch (err) {
      console.warn(
        '[onboardingConfirm] Background niche learning enqueue warning:',
        err instanceof Error ? err.message : err
      );
    }

    const interestTags = Array.from(
      new Set(
        [confirmedDna.primaryNiche, ...confirmedDna.secondaryNiches]
          .map((t) => t.trim())
          .filter(Boolean)
      )
    );
    const nicheKey = normalizeNicheKey(confirmedDna.primaryNiche) || 'creator_content';

    const bootstrapFn =
      deps.bootstrapRadarFn ??
      (async (p) => {
        await bootstrapUserVideoRadar({
          userId: p.userId,
          nicheLabel: p.nicheLabel,
          nicheKey: p.nicheKey,
          interestTags: p.interestTags,
          voiceSummary: p.voiceSummary,
          targetLanguage: p.targetLanguage,
          awaitBackground: false,
        });
      });

    // Trigger VideoRadar seeding in background without blocking workspace entry
    radarSeeded = true;
    void Promise.resolve(
      bootstrapFn({
        userId: cleanUserId,
        nicheLabel: confirmedDna.primaryNiche,
        nicheKey,
        interestTags,
        voiceSummary: confirmedDna.voiceAndTone || confirmedDna.brandSummary,
        targetLanguage: confirmedDna.contentOutputLanguage,
      })
    ).catch((err) => {
      console.warn(
        '[onboardingConfirm] Background VideoRadar seeding warning:',
        err instanceof Error ? err.message : err
      );
    });
  }

  return {
    status: 200,
    body: {
      ok: true,
      dnaSaved: true,
      profileId,
      learningJobId,
      radarSeeded,
    },
  };
}

export function createOnboardingBrandRouter(deps: OnboardingBrandDeps = {}) {
  const router = Router();

  /**
   * POST /api/onboarding/analyze-brand
   * Read-only AI brand/niche auto-analysis — ZERO DB writes, ZERO background learning triggers.
   */
  router.post(
    '/analyze-brand',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      const uiLang = getRequestUiLanguage(req);
      try {
        const userId = String(
          req.verifiedActor?.uid || req.verifiedActor?.id || req.user?.uid || ''
        ).trim();
        if (!userId) {
          return res.status(401).json(
            localizeServerError('UNAUTHORIZED', uiLang, 'Unauthorized: Sign in required.')
          );
        }
        const isGuestActor = req.verifiedActor?.kind === 'guest';
        const outcome = await analyzeBrandPresence(req.body, {
          ...deps,
          uiLanguage: deps.uiLanguage ?? uiLang,
          bucketUid: isGuestActor ? undefined : (deps.bucketUid ?? userId),
        });
        return res.status(outcome.status).json(outcome.body);
      } catch (err) {
        console.error('[onboarding/analyze-brand] Error:', err);
        return res.status(500).json(
          localizeServerError(
            'ONBOARDING_ANALYZE_FAILED',
            uiLang,
            'Could not analyze that handle right now. You can enter your brand details manually.'
          )
        );
      }
    }
  );

  /**
   * POST /api/onboarding/confirm-profile
   * Persists confirmed Creator DNA strictly to (userId, profileId), invalidates brain cache,
   * and triggers background 30-video niche learning + language-filtered VideoRadar seeding.
   */
  router.post(
    '/confirm-profile',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      const uiLang = getRequestUiLanguage(req);
      try {
        const userId = String(
          req.verifiedActor?.uid || req.verifiedActor?.id || req.user?.uid || ''
        ).trim();
        if (!userId) {
          return res.status(401).json(
            localizeServerError('UNAUTHORIZED', uiLang, 'Unauthorized: Sign in required.')
          );
        }
        const isGuestActor = req.verifiedActor?.kind === 'guest';
        const effectiveDeps: OnboardingBrandDeps = isGuestActor
          ? { ...deps, uiLanguage: deps.uiLanguage ?? uiLang, persistProfileFn: deps.persistProfileFn ?? (async () => undefined) }
          : { ...deps, uiLanguage: deps.uiLanguage ?? uiLang };
        const outcome = await confirmOnboardingProfile(userId, req.body, effectiveDeps);
        return res.status(outcome.status).json(outcome.body);
      } catch (err) {
        console.error('[onboarding/confirm-profile] Error:', err);
        return res.status(500).json(
          localizeServerError(
            'ONBOARDING_SAVE_FAILED',
            uiLang,
            'Could not save your Creator DNA right now. Please try again.'
          )
        );
      }
    }
  );

  return router;
}
