import {
  DEFAULT_CREATOR_PERSONALIZATION,
  type ActivePlatformId,
  type CreatorPersonalization,
  type CreatorProfileCollection,
  type CreatorProfileRecord,
  type CreatorProfileRadarSnapshot,
  type SpeakingPaceWpm,
} from '../types/creatorPersonalization.ts';
import type { BrandProfile } from '../types/aiBoard.ts';
import {
  normalizeBrandIdentity,
  sanitizeCreatorPositioning,
  type BrandIdentityProfile,
} from './brandDnaUtils.ts';
import {
  getActiveCreatorProfile,
  hydrateCreatorProfileRecord,
  hydrateProfileCollection,
  sanitizeTabooWords,
} from './creatorProfiles.ts';
import { isPlaceholderSocialHandle, normalizeHandle, stripLeadingAt } from './handleUtils.ts';
import {
  normalizePersonalWinnersList,
  personalWinnerToViralSubmission,
  synthesizeViralInsightsFromWinners,
} from './personalWinnersUtils.ts';
import type { CreatorProfile } from './onboardingUtils.ts';

const DEFAULT_BRAND_NAMES = new Set([
  'creator studio',
  'main profile',
  'creator brand',
  'your brand',
  'profile 1',
  'my profile',
]);

function isDefaultBrandName(name: string | null | undefined): boolean {
  const clean = (name || '').trim().toLowerCase();
  return !clean || DEFAULT_BRAND_NAMES.has(clean) || /^profile\s+\d+$/i.test(clean);
}

/**
 * Maps onboarding `weeklyCadence` strings (e.g. `"2–3 posts / week"`, `"5 posts / week"`, `"Daily (7 posts / week)"`)
 * into a numeric weekly posting goal for `Channels & Rhythm`.
 */
export function parseWeeklyPostingGoal(
  weeklyCadence: string | null | undefined,
  fallback = 4
): number {
  const raw = (weeklyCadence || '').trim().toLowerCase();
  if (!raw) return fallback;
  if (raw.includes('daily') || raw.includes('7')) return 7;
  const rangeMatch = raw.match(/(\d+)\s*[–-]\s*(\d+)/);
  if (rangeMatch) {
    const hi = Number(rangeMatch[2]);
    if (Number.isFinite(hi) && hi >= 1 && hi <= 14) return hi;
  }
  const singleMatch = raw.match(/(\d+)/);
  if (singleMatch) {
    const val = Number(singleMatch[1]);
    if (Number.isFinite(val) && val >= 1 && val <= 14) return val;
  }
  return fallback;
}

/**
 * Infers speaking pace WPM from onboarding speaking cadence selection.
 */
export function inferSpeakingPaceFromCadence(
  speakingCadence: string | null | undefined,
  fallback: SpeakingPaceWpm = 150
): SpeakingPaceWpm {
  const raw = (speakingCadence || '').toLowerCase();
  if (!raw) return fallback;
  if (raw.includes('rapid') || raw.includes('punchy') || raw.includes('fast')) return 175;
  if (raw.includes('calm') || raw.includes('measured') || raw.includes('slow') || raw.includes('story')) {
    return 125;
  }
  if (raw.includes('clear') || raw.includes('explainer') || raw.includes('conversational')) {
    return 150;
  }
  return fallback;
}

/**
 * Extracts active platforms from onboarding analyzed links (always preserving Instagram as primary).
 */
export function deriveActivePlatformsFromOnboarding(
  profile: CreatorProfile,
  existing: ActivePlatformId[]
): ActivePlatformId[] {
  const set = new Set<ActivePlatformId>(existing.length > 0 ? existing : ['ig']);
  if (profile.instagramHandle || profile.instagramUrl) set.add('ig');
  for (const link of profile.analyzedLinks || []) {
    if (link.kind === 'instagram') set.add('ig');
    if (link.kind === 'youtube') set.add('yt_shorts');
    if (link.kind === 'tiktok') set.add('tiktok');
  }
  return Array.from(set);
}

/**
 * Derives a clean brand display name from onboarding answers + existing profile without
 * falling back to `"Creator Studio"` whenever the user provided a real handle or custom brand name.
 */
export function resolveHydratedBrandName(params: {
  explicitBrandName?: string | null;
  existingBrandName?: string | null;
  existingRecordName?: string | null;
  instagramHandle?: string | null;
  niche?: string | null;
}): string {
  const explicit = (params.explicitBrandName || '').trim();
  if (explicit && !isDefaultBrandName(explicit)) return explicit.slice(0, 100);

  const existingBrand = (params.existingBrandName || '').trim();
  if (existingBrand && !isDefaultBrandName(existingBrand)) return existingBrand.slice(0, 100);

  const existingRecord = (params.existingRecordName || '').trim();
  if (existingRecord && !isDefaultBrandName(existingRecord)) return existingRecord.slice(0, 100);

  const handleClean = stripLeadingAt(params.instagramHandle);
  if (handleClean && !isPlaceholderSocialHandle(handleClean)) {
    return handleClean.slice(0, 100);
  }

  const niche = (params.niche || '').trim();
  if (niche && niche.toLowerCase() !== 'custom niche') {
    const firstPart = niche.split(/[+·|]/)[0]?.trim() || niche;
    return firstPart.slice(0, 100);
  }

  return 'Creator Studio';
}

export interface HydrateCreatorDnaFromOnboardingParams {
  onboardingProfile: CreatorProfile;
  existingCollection: CreatorProfileCollection | null;
  existingCreatorProfile?: CreatorProfile | null;
  activeBrand?: BrandProfile | null;
  personalHelperName?: string;
  nowIso?: string;
}

export interface HydrateCreatorDnaFromOnboardingResult {
  creatorProfile: CreatorProfile;
  profileRecord: CreatorProfileRecord;
  collection: CreatorProfileCollection;
}

/**
 * Single canonical hydration writer used by BOTH `Quick Start` and `7-Step Deepen Calibration`.
 *
 * Guarantees:
 * - Every captured onboarding field (`brandName`, `handle`, `primaryNiche`, `subNiches`,
 *   `skills`, `targetAudience`, `coreOffers`, `toneOfVoice`, `voiceSample`, `growthGoal`,
 *   `targetMilestone`, `postingFrequency`, `visualVibe`, `tabooWords`, `viralPatterns`)
 *   is written atomically into both `creatorProfile` AND the active `CreatorProfileRecord`.
 * - Single-`@` handle normalization (`@@handle` is impossible).
 * - Full niche/offer preservation up to 180–400 chars (never silently truncated to 53/60 chars).
 * - Never overwrites real user answers with `"Creator Studio"`, `"@yourhandle"`,
 *   `"Creator Storytelling"`, or marketing defaults.
 */
export function hydrateCreatorDnaFromOnboarding(
  params: HydrateCreatorDnaFromOnboardingParams
): HydrateCreatorDnaFromOnboardingResult {
  const {
    onboardingProfile,
    existingCollection,
    existingCreatorProfile,
    activeBrand,
    personalHelperName,
  } = params;
  const nowIso = params.nowIso || new Date().toISOString();

  const baseCollection =
    existingCollection && existingCollection.profiles.length > 0
      ? existingCollection
      : hydrateProfileCollection(null, {
          creatorProfile: existingCreatorProfile || onboardingProfile,
          activeBrand,
        });

  const existingRecord = getActiveCreatorProfile(baseCollection) || baseCollection.profiles[0];

  // 1. Canonical single-@ handle (never @@handle, never overwrites a real handle with blank)
  const incomingHandle = normalizeHandle(
    onboardingProfile.instagramHandle || onboardingProfile.instagramUrl || ''
  );
  const existingHandle = normalizeHandle(
    existingRecord?.instagramHandle || existingCreatorProfile?.instagramHandle || ''
  );
  const finalHandle =
    incomingHandle && !isPlaceholderSocialHandle(incomingHandle)
      ? incomingHandle
      : existingHandle && !isPlaceholderSocialHandle(existingHandle)
        ? existingHandle
        : '';

  // 2. Canonical full niche (preserved up to 180 chars, never 53/60 truncated)
  const incomingNiche = (
    onboardingProfile.niche ||
    onboardingProfile.aiContext?.nicheLabel ||
    (Array.isArray(onboardingProfile.niches) ? onboardingProfile.niches.join(' + ') : '')
  )
    .trim()
    .slice(0, 180);
  const finalNiche =
    incomingNiche ||
    (existingRecord?.niche || '').trim().slice(0, 180) ||
    (existingCreatorProfile?.niche || '').trim().slice(0, 180);

  // 3. Brand identity fields — prefer explicit user answers from onboarding, never preset marketing junk
  const explicitBrandName = onboardingProfile.brandIdentity?.brandName;
  const resolvedBrandName = resolveHydratedBrandName({
    explicitBrandName,
    existingBrandName: existingRecord?.brandIdentity?.brandName || existingCreatorProfile?.brandIdentity?.brandName,
    existingRecordName: existingRecord?.name,
    instagramHandle: finalHandle,
    niche: finalNiche,
  });

  const userAudience = (
    onboardingProfile.brandIdentity?.targetAudience ||
    onboardingProfile.brandVoiceStyle?.targetAudience ||
    ''
  ).trim();
  const userOffers = (
    onboardingProfile.brandIdentity?.coreOffers ||
    onboardingProfile.brandVoiceStyle?.coreOffer ||
    ''
  ).trim();
  const userTones =
    Array.isArray(onboardingProfile.brandVoices) && onboardingProfile.brandVoices.length > 0
      ? onboardingProfile.brandVoices
      : Array.isArray(onboardingProfile.brandVoiceStyle?.toneAttributes) &&
          onboardingProfile.brandVoiceStyle.toneAttributes.length > 0
        ? onboardingProfile.brandVoiceStyle.toneAttributes
        : [];
  const userToneString = (
    onboardingProfile.brandIdentity?.toneOfVoice ||
    userTones.join(', ') ||
    ''
  ).trim();
  const userVisualVibe = (
    onboardingProfile.brandIdentity?.visualVibe ||
    onboardingProfile.aiContext?.visualFramingGuidance ||
    ''
  ).trim();
  const rawPositioning =
    onboardingProfile.brandIdentity?.positioning ||
    onboardingProfile.aiContext?.positioningStatement ||
    '';
  const cleanPositioning = sanitizeCreatorPositioning(rawPositioning, {
    handle: finalHandle,
    brandName: resolvedBrandName,
    maxLen: 280,
  });

  const hydratedBrandIdentity: BrandIdentityProfile = normalizeBrandIdentity(
    {
      brandName: resolvedBrandName,
      positioning:
        cleanPositioning ||
        existingRecord?.brandIdentity?.positioning ||
        '',
      visualVibe:
        userVisualVibe ||
        existingRecord?.brandIdentity?.visualVibe ||
        '',
      targetAudience:
        userAudience ||
        existingRecord?.brandIdentity?.targetAudience ||
        '',
      coreOffers:
        userOffers ||
        existingRecord?.brandIdentity?.coreOffers ||
        '',
      toneOfVoice:
        userToneString ||
        existingRecord?.brandIdentity?.toneOfVoice ||
        '',
    },
    {
      ...onboardingProfile,
      instagramHandle: finalHandle,
      niche: finalNiche,
    },
    activeBrand
  );

  // 4. Personalization blocks (all 5 Creator DNA tabs stay in sync)
  const existingPersonalization: CreatorPersonalization =
    existingRecord?.personalization || DEFAULT_CREATOR_PERSONALIZATION;

  const incomingAvoidWords = sanitizeTabooWords(onboardingProfile.brandVoiceStyle?.avoidRules || []);
  const mergedTabooWords = sanitizeTabooWords([
    ...(existingPersonalization.identityVoice?.tabooWords || []),
    ...incomingAvoidWords.filter((rule) => rule.length <= 40 && !rule.includes(' ')),
  ]);

  const weeklyPostingGoal = parseWeeklyPostingGoal(
    onboardingProfile.weeklyCadence,
    existingPersonalization.channelsRhythm?.weeklyPostingGoal || 4
  );

  const speakingPaceWpm = inferSpeakingPaceFromCadence(
    onboardingProfile.brandVoiceStyle?.speakingCadence,
    existingPersonalization.gearFormat?.speakingPaceWpm || 150
  );

  const existingWatermark = normalizeHandle(existingPersonalization.visualKit?.watermarkHandle || '');
  const hydratedWatermarkHandle =
    finalHandle ||
    (existingWatermark && !isPlaceholderSocialHandle(existingWatermark) ? existingWatermark : '');

  const hydratedPersonalization: CreatorPersonalization = {
    ...existingPersonalization,
    identityVoice: {
      ...existingPersonalization.identityVoice,
      tabooWords:
        mergedTabooWords.length > 0
          ? mergedTabooWords
          : existingPersonalization.identityVoice?.tabooWords || [],
    },
    gearFormat: {
      ...existingPersonalization.gearFormat,
      speakingPaceWpm,
    },
    visualKit: {
      ...existingPersonalization.visualKit,
      watermarkHandle: hydratedWatermarkHandle,
    },
    channelsRhythm: {
      ...existingPersonalization.channelsRhythm,
      activePlatforms: deriveActivePlatformsFromOnboarding(
        onboardingProfile,
        existingPersonalization.channelsRhythm?.activePlatforms || ['ig', 'tiktok', 'yt_shorts']
      ),
      weeklyPostingGoal,
    },
    aiWorkspace: {
      ...existingPersonalization.aiWorkspace,
    },
  };

  // 5. Preserve or update radar snapshot without truncating niche below 180 chars
  const existingRadar = existingRecord?.radarProfile || existingCreatorProfile?.radarProfile || null;
  const incomingRadar = onboardingProfile.radarProfile || null;
  const mergedRadar: CreatorProfileRadarSnapshot | null =
    incomingRadar && incomingRadar.nicheLabel
      ? {
          ...incomingRadar,
          nicheLabel: (finalNiche || incomingRadar.nicheLabel).slice(0, 180),
        }
      : existingRadar
        ? {
            ...existingRadar,
            nicheLabel: (finalNiche || existingRadar.nicheLabel).slice(0, 180),
          }
        : finalNiche
          ? {
              nicheLabel: finalNiche.slice(0, 180),
              nicheKey: finalNiche
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/^-+|-+$/g, '')
                .slice(0, 60) || 'custom',
              voiceSummary: hydratedBrandIdentity.toneOfVoice || '',
              interestTags: (onboardingProfile.niches || [])
                .map((n) => n.trim().slice(0, 48))
                .filter(Boolean)
                .slice(0, 6),
              analyzedAt: nowIso,
            }
          : null;

  // 5b. Canonical Personal Winners (scoped strictly per active profile; explicit onboarding choice overrides)
  const resolvedProvenWinners =
    onboardingProfile.hasViralVideos === false
      ? []
      : onboardingProfile.provenWinners !== undefined
        ? normalizePersonalWinnersList(
            onboardingProfile.provenWinners,
            8,
            hydratedPersonalization.identityVoice?.tabooWords
          )
        : normalizePersonalWinnersList(
            existingRecord?.provenWinners ?? existingCreatorProfile?.provenWinners ?? [],
            8,
            hydratedPersonalization.identityVoice?.tabooWords
          );
  const resolvedViralVideos =
    onboardingProfile.hasViralVideos === false
      ? []
      : onboardingProfile.viralVideos && onboardingProfile.viralVideos.length > 0
        ? onboardingProfile.viralVideos
        : resolvedProvenWinners.length > 0
          ? resolvedProvenWinners.slice(0, 5).map((w) => personalWinnerToViralSubmission(w))
          : existingCreatorProfile?.viralVideos || [];
  const resolvedViralInsights =
    onboardingProfile.hasViralVideos === false
      ? null
      : onboardingProfile.viralVideoInsights ||
        (resolvedProvenWinners.length > 0
          ? synthesizeViralInsightsFromWinners(resolvedProvenWinners, finalNiche || 'your niche')
          : existingCreatorProfile?.viralVideoInsights || null);

  // 6. Build canonical hydrated CreatorProfile (used by onboarding, brainstorm, radar, AI prompts)
  const hydratedCreatorProfile: CreatorProfile = {
    ...onboardingProfile,
    instagramHandle: finalHandle,
    instagramUrl:
      onboardingProfile.instagramUrl ||
      (finalHandle ? `https://www.instagram.com/${stripLeadingAt(finalHandle)}/` : ''),
    niche: finalNiche,
    brandIdentity: hydratedBrandIdentity,
    radarProfile: mergedRadar || undefined,
    hasViralVideos:
      onboardingProfile.hasViralVideos === false
        ? false
        : Boolean(resolvedProvenWinners.length > 0 || resolvedViralVideos.length > 0),
    viralVideos: resolvedViralVideos,
    ...(resolvedProvenWinners.length > 0 ? { provenWinners: resolvedProvenWinners } : { provenWinners: [] }),
    viralVideoInsights: resolvedViralInsights,
    personalHelperName:
      onboardingProfile.personalHelperName ||
      existingRecord?.personalHelperName ||
      personalHelperName ||
      'AI Helper',
    voiceDna: onboardingProfile.voiceDna ?? existingRecord?.voiceDna ?? existingCreatorProfile?.voiceDna,
    creatorMemory:
      onboardingProfile.creatorMemory ??
      existingRecord?.creatorMemory ??
      existingCreatorProfile?.creatorMemory,
    updatedAt: nowIso,
  };

  // 7. Build canonical hydrated CreatorProfileRecord (used by Creator DNA & multi-profile store)
  const hydratedRecord: CreatorProfileRecord = hydrateCreatorProfileRecord(
    {
      ...existingRecord,
      id: existingRecord?.id || 'profile-primary',
      name: resolvedBrandName,
      instagramHandle: finalHandle,
      niche: finalNiche,
      brandIdentity: hydratedBrandIdentity,
      personalHelperName: hydratedCreatorProfile.personalHelperName || 'AI Helper',
      voiceDna: hydratedCreatorProfile.voiceDna ?? existingRecord?.voiceDna ?? null,
      creatorMemory: hydratedCreatorProfile.creatorMemory ?? existingRecord?.creatorMemory ?? null,
      radarProfile: mergedRadar,
      provenWinners: resolvedProvenWinners,
      personalization: hydratedPersonalization,
      createdAt: existingRecord?.createdAt || nowIso,
      updatedAt: nowIso,
    },
    1,
    { creatorProfile: hydratedCreatorProfile, activeBrand }
  );

  // Ensure exact preserved fields aren't downgraded by hydration fallbacks
  hydratedRecord.name = resolvedBrandName;
  hydratedRecord.instagramHandle = finalHandle;
  hydratedRecord.niche = finalNiche;
  hydratedRecord.brandIdentity = hydratedBrandIdentity;
  hydratedRecord.personalization = hydratedPersonalization;
  hydratedRecord.radarProfile = mergedRadar;
  hydratedRecord.provenWinners = resolvedProvenWinners;
  hydratedRecord.updatedAt = nowIso;

  const updatedProfiles = baseCollection.profiles.some((p) => p.id === hydratedRecord.id)
    ? baseCollection.profiles.map((p) => (p.id === hydratedRecord.id ? hydratedRecord : p))
    : [hydratedRecord, ...baseCollection.profiles];

  const nextCollection: CreatorProfileCollection = {
    activeProfileId: hydratedRecord.id,
    profiles: updatedProfiles,
    updatedAt: nowIso,
  };

  return {
    creatorProfile: hydratedCreatorProfile,
    profileRecord: hydratedRecord,
    collection: nextCollection,
  };
}

/**
 * Safely merges background `/api/radar/analyze-profile` results into the latest
 * `CreatorProfile` and `CreatorProfileCollection` WITHOUT ever overwriting the user's
 * manually entered `@handle`, `brandName`, `brandIdentity`, `personalization`, or `niche`.
 */
export function mergeRadarAnalysisSafely(params: {
  currentProfile: CreatorProfile;
  currentCollection: CreatorProfileCollection | null;
  analyzed: {
    niche_label?: string;
    niche_key?: string;
    voice_summary?: string;
    interest_tags?: string[];
  };
  nowIso?: string;
}): {
  creatorProfile: CreatorProfile;
  collection: CreatorProfileCollection | null;
} {
  const { currentProfile, currentCollection, analyzed } = params;
  const nowIso = params.nowIso || new Date().toISOString();

  const existingNiche = (currentProfile.niche || '').trim();
  const analyzedNiche = (analyzed.niche_label || '').trim().slice(0, 180);
  // NEVER clobber a user's manually entered niche with a generic/different analyzed label
  const safeNicheLabel = existingNiche || analyzedNiche || 'Creator';

  const safeRadar: CreatorProfileRadarSnapshot = {
    nicheLabel: safeNicheLabel.slice(0, 180),
    nicheKey:
      (analyzed.niche_key || currentProfile.radarProfile?.nicheKey || 'custom')
        .trim()
        .toLowerCase()
        .slice(0, 80) || 'custom',
    voiceSummary:
      (analyzed.voice_summary || currentProfile.radarProfile?.voiceSummary || '')
        .trim()
        .slice(0, 400),
    interestTags: Array.isArray(analyzed.interest_tags)
      ? analyzed.interest_tags
          .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          .map((t) => t.trim().slice(0, 48))
          .slice(0, 6)
      : currentProfile.radarProfile?.interestTags || [],
    analyzedAt: nowIso,
  };

  const nextProfile: CreatorProfile = {
    ...currentProfile,
    niche: existingNiche || analyzedNiche,
    radarProfile: safeRadar,
    updatedAt: nowIso,
  };

  if (!currentCollection || currentCollection.profiles.length === 0) {
    return { creatorProfile: nextProfile, collection: currentCollection };
  }

  const nextCollection: CreatorProfileCollection = {
    ...currentCollection,
    updatedAt: nowIso,
    profiles: currentCollection.profiles.map((rec) =>
      rec.id === currentCollection.activeProfileId
        ? {
            ...rec,
            niche: rec.niche || analyzedNiche,
            radarProfile: safeRadar,
            updatedAt: nowIso,
          }
        : rec
    ),
  };

  return { creatorProfile: nextProfile, collection: nextCollection };
}
