import {
  DEFAULT_CREATOR_PERSONALIZATION,
  EDITING_SOFTWARE_OPTIONS,
  WEEKDAY_CODES,
  normalizeCreatorOnCameraPersona,
  type ActivePlatformId,
  type CoachingStyle,
  type CreatorOnCameraPersona,
  type CreatorPersonalization,
  type CreatorProfileCollection,
  type CreatorProfileRecord,
  type DefaultRuntimeSec,
  type DefaultStartPageId,
  type DmAutopilotMode,
  type DmPersonalizationSlice,
  type EditingSoftwareOption,
  type GearPrimaryFormat,
  type HashtagStrategy,
  type IgListFormat,
  type SavedCtaItem,
  type SavedCtaType,
  type ScrimIntensity,
  type SpeakingPaceWpm,
  type VisualKitAspectRatio,
  type VisualKitSlideCount,
  type WeekdayCode,
} from '../types/creatorPersonalization.ts';
import type { BrandProfile } from '../types/aiBoard.ts';
import type { ProductionFormat } from '../types/script.ts';
import {
  normalizeBrandIdentity,
  type BrandIdentityProfile,
} from './brandDnaUtils.ts';
import { CAROUSEL_FONT_COMBINATIONS } from './carouselPhotoUtils.ts';
import {
  createEmptyCreatorMemoryStore,
  sanitizeCreatorMemoryStore,
  type CreatorMemoryStore,
} from './creatorMemoryUtils.ts';
import { sanitizeVoiceDnaProfile, type VoiceDnaProfile } from './voiceDnaUtils.ts';
import { buildUserStorageKey, getActiveStorageScope } from './scopedStorage.ts';
import { normalizeHandle } from './handleUtils.ts';
import {
  normalizePersonalWinnersList,
  type PersonalWinnerRecord,
} from './personalWinnersUtils.ts';
import {
  MAX_SECONDARY_NICHES,
  normalizeNicheAllocationMode,
  normalizeViralPatternMode,
  sanitizeSecondaryNiches,
} from '../types/nicheLearning.ts';
import {
  normalizeCreatorArchetype,
  normalizeDailyTimeWindowMin,
  normalizeSkillMasteryProfile,
  normalizeVerbosityOverride,
  normalizeVerifiedAudienceProofs,
  normalizeWeeklyShootStyle,
} from './creatorMasteryProfile.ts';

export const CREATOR_PROFILES_STORAGE_KEY = 'youtumax_creator_profiles_v1';
export const ACTIVE_PROFILE_ID_STORAGE_KEY = 'youtumax_active_profile_id_v1';

const VALID_FONT_PAIRING_IDS = new Set<string>(
  CAROUSEL_FONT_COMBINATIONS.map((c) => c.id)
);

const VALID_CTA_TYPES = new Set<SavedCtaType>([
  'dm_keyword',
  'link',
  'newsletter',
  'follow',
  'custom',
]);

const VALID_PRIMARY_FORMATS = new Set<GearPrimaryFormat>([
  'talking_head',
  'cinematic_visual',
  'vo_broll',
  'text_broll',
]);

const VALID_PLATFORMS = new Set<ActivePlatformId>([
  'ig',
  'tiktok',
  'yt_shorts',
  'linkedin',
  'x',
]);

const VALID_WEEKDAYS = new Set<WeekdayCode>(WEEKDAY_CODES);

const VALID_DM_MODES = new Set<DmAutopilotMode>(['default', 'hook', 'lighting', 'board']);
const VALID_COACHING_STYLES = new Set<CoachingStyle>([
  'direct_director',
  'calm_strategist',
  'fast_executor',
]);
const VALID_START_PAGES = new Set<DefaultStartPageId>([
  'discover',
  'brainstorm',
  'studio',
  'script-studio',
  'pipeline',
  'pulse',
]);

function clampStr(val: unknown, maxLen: number): string {
  return typeof val === 'string' ? val.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen) : '';
}

function normalizeHex(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) return `#${trimmed.toUpperCase()}`;
  return fallback;
}

function normalizeWpm(raw: unknown): SpeakingPaceWpm {
  const num = Number(raw);
  if (num === 125 || num === 150 || num === 175) return num;
  if (Number.isFinite(num)) {
    if (num <= 137) return 125;
    if (num >= 163) return 175;
  }
  return 150;
}

function normalizeRuntimeSec(raw: unknown): DefaultRuntimeSec {
  const num = Number(raw);
  if (num === 20 || num === 30 || num === 45 || num === 60 || num === 90) return num;
  if (Number.isFinite(num)) {
    if (num <= 25) return 20;
    if (num <= 37) return 30;
    if (num <= 52) return 45;
    if (num <= 75) return 60;
    return 90;
  }
  return 30;
}

function normalizeAspectRatio(raw: unknown): VisualKitAspectRatio {
  if (raw === '4:5' || raw === '3:4' || raw === '16:9') return raw;
  return DEFAULT_CREATOR_PERSONALIZATION.visualKit.defaultAspectRatio;
}

function normalizeSlideCount(raw: unknown): VisualKitSlideCount {
  const num = Number(raw);
  if (num === 5 || num === 7 || num === 10) return num;
  if (Number.isFinite(num)) {
    if (num <= 6) return 5;
    if (num >= 9) return 10;
  }
  return 7;
}

function normalizeScrimIntensity(raw: unknown): ScrimIntensity {
  if (raw === 'subtle' || raw === 'balanced' || raw === 'deep') return raw;
  return 'balanced';
}

function normalizePostingTime(raw: unknown): string {
  if (typeof raw !== 'string') return '18:00';
  const match = raw.trim().match(/^(\d{1,2}):(\d{1,2})$/);
  if (!match) return '18:00';
  const hh = Math.max(0, Math.min(23, Number(match[1])));
  const mm = Math.max(0, Math.min(59, Number(match[2])));
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function sanitizeTabooWords(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const word = clampStr(item, 48);
    if (!word) continue;
    const key = word.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(word);
    if (out.length >= 30) break;
  }
  return out;
}

export function sanitizeSavedCtas(raw: unknown): SavedCtaItem[] {
  if (!Array.isArray(raw)) return [];
  const out: SavedCtaItem[] = [];
  const seenIds = new Set<string>();
  let hasDefault = false;

  for (let i = 0; i < raw.length && out.length < 16; i++) {
    const entry = raw[i];
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const text = clampStr(obj.text, 220);
    const label = clampStr(obj.label, 48) || text.slice(0, 32);
    if (!text && !label) continue;
    const rawId = clampStr(obj.id, 64) || `cta-${i + 1}`;
    const id = seenIds.has(rawId) ? `${rawId}-${i + 1}` : rawId;
    seenIds.add(id);
    const ctaType: SavedCtaType = VALID_CTA_TYPES.has(obj.type as SavedCtaType)
      ? (obj.type as SavedCtaType)
      : 'custom';
    const isDefault = Boolean(obj.isDefault) && !hasDefault;
    if (isDefault) hasDefault = true;
    out.push({
      id,
      label: label || 'CTA',
      text: text || label,
      type: ctaType,
      ...(isDefault ? { isDefault: true } : {}),
    });
  }

  return out;
}

function normalizeContentMix(
  raw: unknown
): { attract: number; nurture: number; positioning: number } {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawA = Number(obj.attract);
  const rawN = Number(obj.nurture);
  const rawP = Number(obj.positioning);
  const a = Number.isFinite(rawA) && rawA >= 0 ? Math.min(100, Math.round(rawA)) : 40;
  const n = Number.isFinite(rawN) && rawN >= 0 ? Math.min(100, Math.round(rawN)) : 35;
  const p = Number.isFinite(rawP) && rawP >= 0 ? Math.min(100, Math.round(rawP)) : 25;
  if (a + n + p === 0) return { attract: 40, nurture: 35, positioning: 25 };
  return { attract: a, nurture: n, positioning: p };
}

export function normalizeWatermarkHandle(raw: unknown): string {
  return typeof raw === 'string' ? normalizeHandle(raw) : '';
}

export function hydratePersonalization(
  raw: unknown,
  seedHints?: { cameraGear?: string; handle?: string }
): CreatorPersonalization {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const idVoice =
    obj.identityVoice && typeof obj.identityVoice === 'object'
      ? (obj.identityVoice as Record<string, unknown>)
      : {};
  const gear =
    obj.gearFormat && typeof obj.gearFormat === 'object'
      ? (obj.gearFormat as Record<string, unknown>)
      : {};
  const visual =
    obj.visualKit && typeof obj.visualKit === 'object'
      ? (obj.visualKit as Record<string, unknown>)
      : {};
  const channels =
    obj.channelsRhythm && typeof obj.channelsRhythm === 'object'
      ? (obj.channelsRhythm as Record<string, unknown>)
      : {};
  const aiWs =
    obj.aiWorkspace && typeof obj.aiWorkspace === 'object'
      ? (obj.aiWorkspace as Record<string, unknown>)
      : {};

  const fontCandidate = clampStr(visual.fontPairingId, 80);
  const fontPairingId = VALID_FONT_PAIRING_IDS.has(fontCandidate)
    ? fontCandidate
    : DEFAULT_CREATOR_PERSONALIZATION.visualKit.fontPairingId;

  const rawPlatforms = Array.isArray(channels.activePlatforms)
    ? Array.from(
        new Set(
          channels.activePlatforms.filter((p): p is ActivePlatformId =>
            VALID_PLATFORMS.has(p as ActivePlatformId)
          )
        )
      )
    : [];
  const activePlatforms: ActivePlatformId[] =
    rawPlatforms.length > 0
      ? rawPlatforms
      : [...DEFAULT_CREATOR_PERSONALIZATION.channelsRhythm.activePlatforms];

  const rawFilmingDays = Array.isArray(channels.preferredFilmingDays)
    ? Array.from(
        new Set(
          channels.preferredFilmingDays.filter((d): d is WeekdayCode =>
            VALID_WEEKDAYS.has(d as WeekdayCode)
          )
        )
      )
    : [...DEFAULT_CREATOR_PERSONALIZATION.channelsRhythm.preferredFilmingDays];

  const rawDmFormats = Array.isArray(aiWs.dmPreferredFormats)
    ? Array.from(
        new Set(
          aiWs.dmPreferredFormats.filter((f): f is GearPrimaryFormat =>
            VALID_PRIMARY_FORMATS.has(f as GearPrimaryFormat)
          )
        )
      )
    : [];

  const goalNum = Number(channels.weeklyPostingGoal);
  const weeklyPostingGoal = Number.isFinite(goalNum)
    ? Math.max(1, Math.min(14, Math.round(goalNum)))
    : DEFAULT_CREATOR_PERSONALIZATION.channelsRhythm.weeklyPostingGoal;

  const seedCam = clampStr(gear.cameraBody, 120) || clampStr(seedHints?.cameraGear, 120);
  const seedWatermark =
    visual.watermarkHandle !== undefined
      ? normalizeWatermarkHandle(visual.watermarkHandle)
      : normalizeWatermarkHandle(seedHints?.handle);

  const editingSoftware: EditingSoftwareOption = EDITING_SOFTWARE_OPTIONS.includes(
    gear.editingSoftware as EditingSoftwareOption
  )
    ? (gear.editingSoftware as EditingSoftwareOption)
    : DEFAULT_CREATOR_PERSONALIZATION.gearFormat.editingSoftware;

  const primaryFormat: GearPrimaryFormat = VALID_PRIMARY_FORMATS.has(
    gear.primaryFormat as GearPrimaryFormat
  )
    ? (gear.primaryFormat as GearPrimaryFormat)
    : DEFAULT_CREATOR_PERSONALIZATION.gearFormat.primaryFormat;

  const igListFormat: IgListFormat =
    channels.igListFormat === 'emoji' ||
    channels.igListFormat === 'steps' ||
    channels.igListFormat === 'minimal'
      ? channels.igListFormat
      : DEFAULT_CREATOR_PERSONALIZATION.channelsRhythm.igListFormat;

  const hashtagStrategy: HashtagStrategy =
    channels.hashtagStrategy === 'none' ||
    channels.hashtagStrategy === 'niche_3_5' ||
    channels.hashtagStrategy === 'full'
      ? channels.hashtagStrategy
      : DEFAULT_CREATOR_PERSONALIZATION.channelsRhythm.hashtagStrategy;

  const dmAutopilotMode: DmAutopilotMode = VALID_DM_MODES.has(
    aiWs.dmAutopilotMode as DmAutopilotMode
  )
    ? (aiWs.dmAutopilotMode as DmAutopilotMode)
    : DEFAULT_CREATOR_PERSONALIZATION.aiWorkspace.dmAutopilotMode;

  const coachingStyle: CoachingStyle = VALID_COACHING_STYLES.has(
    aiWs.coachingStyle as CoachingStyle
  )
    ? (aiWs.coachingStyle as CoachingStyle)
    : DEFAULT_CREATOR_PERSONALIZATION.aiWorkspace.coachingStyle;

  const defaultStartPage: DefaultStartPageId = VALID_START_PAGES.has(
    aiWs.defaultStartPage as DefaultStartPageId
  )
    ? (aiWs.defaultStartPage as DefaultStartPageId)
    : DEFAULT_CREATOR_PERSONALIZATION.aiWorkspace.defaultStartPage;

  const creatorPersona: CreatorOnCameraPersona = normalizeCreatorOnCameraPersona(
    idVoice.creatorPersona ?? obj.creatorPersona
  );

  return {
    identityVoice: {
      tabooWords: sanitizeTabooWords(idVoice.tabooWords),
      savedCtas: sanitizeSavedCtas(idVoice.savedCtas),
      contentOutputLanguage:
        clampStr(idVoice.contentOutputLanguage, 40) ||
        DEFAULT_CREATOR_PERSONALIZATION.identityVoice.contentOutputLanguage,
      creatorPersona,
    },
    gearFormat: {
      cameraBody: seedCam,
      primaryLens: clampStr(gear.primaryLens, 100),
      microphone: clampStr(gear.microphone, 100),
      lightingStyle:
        clampStr(gear.lightingStyle, 120) ||
        DEFAULT_CREATOR_PERSONALIZATION.gearFormat.lightingStyle,
      editingSoftware,
      defaultAudioFormat: gear.defaultAudioFormat === 'm4a' ? 'm4a' : 'wav',
      speakingPaceWpm: normalizeWpm(gear.speakingPaceWpm),
      primaryFormat,
      defaultRuntimeSec: normalizeRuntimeSec(gear.defaultRuntimeSec),
    },
    visualKit: {
      primaryAccentHex: normalizeHex(
        visual.primaryAccentHex,
        DEFAULT_CREATOR_PERSONALIZATION.visualKit.primaryAccentHex
      ),
      secondaryAccentHex: normalizeHex(
        visual.secondaryAccentHex,
        DEFAULT_CREATOR_PERSONALIZATION.visualKit.secondaryAccentHex
      ),
      fontPairingId,
      defaultAspectRatio: normalizeAspectRatio(visual.defaultAspectRatio),
      defaultSlideCount: normalizeSlideCount(visual.defaultSlideCount),
      scrimIntensity: normalizeScrimIntensity(visual.scrimIntensity),
      watermarkHandle: seedWatermark,
      showWatermark: typeof visual.showWatermark === 'boolean' ? visual.showWatermark : true,
    },
    channelsRhythm: {
      activePlatforms,
      igListFormat,
      hashtagStrategy,
      weeklyPostingGoal,
      contentMix: normalizeContentMix(channels.contentMix),
      defaultPostingTime: normalizePostingTime(channels.defaultPostingTime),
      preferredFilmingDays: rawFilmingDays,
    },
    aiWorkspace: {
      dmAutopilotMode,
      dmPreferredFormats:
        rawDmFormats.length > 0
          ? rawDmFormats
          : [...DEFAULT_CREATOR_PERSONALIZATION.aiWorkspace.dmPreferredFormats],
      coachingStyle,
      viralPatternMode: normalizeViralPatternMode(aiWs.viralPatternMode),
      autoReferencePulseWinners:
        typeof aiWs.autoReferencePulseWinners === 'boolean'
          ? aiWs.autoReferencePulseWinners
          : true,
      defaultStartPage,
      ...(typeof aiWs.radarTunedEnabled === 'boolean'
        ? { radarTunedEnabled: aiWs.radarTunedEnabled }
        : {}),
      ...(Array.isArray(aiWs.dislikedFormats)
        ? { dislikedFormats: sanitizeTabooWords(aiWs.dislikedFormats).slice(0, 20) }
        : {}),
      ...(Array.isArray(aiWs.dislikedStyles)
        ? { dislikedStyles: sanitizeTabooWords(aiWs.dislikedStyles).slice(0, 20) }
        : {}),
      ...(Array.isArray(aiWs.dislikedArchetypes)
        ? { dislikedArchetypes: sanitizeTabooWords(aiWs.dislikedArchetypes).slice(0, 20) }
        : {}),
      ...(aiWs.creatorArchetype !== undefined
        ? { creatorArchetype: normalizeCreatorArchetype(aiWs.creatorArchetype) }
        : {}),
      ...(aiWs.dailyTimeWindowMin !== undefined
        ? { dailyTimeWindowMin: normalizeDailyTimeWindowMin(aiWs.dailyTimeWindowMin) }
        : {}),
      ...(aiWs.weeklyShootStyle !== undefined
        ? { weeklyShootStyle: normalizeWeeklyShootStyle(aiWs.weeklyShootStyle) }
        : {}),
      ...(aiWs.coachingVerbosityOverride !== undefined
        ? { coachingVerbosityOverride: normalizeVerbosityOverride(aiWs.coachingVerbosityOverride) }
        : {}),
      ...(aiWs.skillMastery && typeof aiWs.skillMastery === 'object'
        ? { skillMastery: normalizeSkillMasteryProfile(aiWs.skillMastery) }
        : {}),
      ...(Array.isArray(aiWs.verifiedAudienceProofs)
        ? { verifiedAudienceProofs: normalizeVerifiedAudienceProofs(aiWs.verifiedAudienceProofs) }
        : {}),
    },
  };
}

export function hydrateCreatorProfileRecord(
  raw: unknown,
  fallbackIndex = 1,
  legacyHints?: {
    creatorProfile?: {
      instagramHandle?: string;
      niche?: string;
      brandIdentity?: BrandIdentityProfile | null;
      personalHelperName?: string;
      voiceDna?: VoiceDnaProfile | null;
      creatorMemory?: CreatorMemoryStore | null;
      radarProfile?: {
        nicheLabel: string;
        nicheKey: string;
        voiceSummary: string;
        interestTags: string[];
        analyzedAt?: string;
      } | null;
      brandVoices?: string[];
      brandVoiceStyle?: { targetAudience?: string; coreOffer?: string };
      aiContext?: {
        creatorHandle?: string;
        positioningStatement?: string;
        visualFramingGuidance?: string;
        voiceDnaSummary?: string;
        nicheLabel?: string;
      };
      provenWinners?: PersonalWinnerRecord[];
    } | null;
    activeBrand?: Partial<BrandProfile> | null;
    cameraGear?: string;
  }
): CreatorProfileRecord {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const nowIso = new Date().toISOString();
  const seedProfile = legacyHints?.creatorProfile || null;

  const normalizedSeedProfile = seedProfile
    ? {
        ...seedProfile,
        brandVoiceStyle: seedProfile.brandVoiceStyle
          ? {
              toneAttributes: [],
              speakingCadence: '',
              targetAudience: '',
              coreOffer: '',
              avoidRules: [],
              ...seedProfile.brandVoiceStyle,
            }
          : undefined,
      }
    : undefined;

  const brandIdentity = normalizeBrandIdentity(
    obj.brandIdentity ?? seedProfile?.brandIdentity,
    normalizedSeedProfile as unknown as Parameters<typeof normalizeBrandIdentity>[1],
    legacyHints?.activeBrand ?? undefined
  );

  const rawHandle =
    clampStr(obj.instagramHandle, 80) ||
    clampStr(seedProfile?.instagramHandle, 80) ||
    clampStr(seedProfile?.aiContext?.creatorHandle, 80) ||
    clampStr(legacyHints?.activeBrand?.handle, 80);

  const cleanHandle =
    rawHandle && rawHandle.replace(/^@+/, '').toLowerCase() !== 'creator'
      ? normalizeHandle(rawHandle)
      : '';

  const fallbackName =
    brandIdentity.brandName && brandIdentity.brandName !== 'Creator Studio'
      ? brandIdentity.brandName
      : cleanHandle || `Profile ${fallbackIndex}`;

  const name = clampStr(obj.name, 80) || fallbackName;
  const id = clampStr(obj.id, 80) || `profile-${fallbackIndex}-${Date.now()}`;
  const niche =
    typeof obj.niche === 'string'
      ? clampStr(obj.niche, 180)
      : clampStr(seedProfile?.radarProfile?.nicheLabel, 180) ||
        clampStr(seedProfile?.aiContext?.nicheLabel, 180) ||
        clampStr(seedProfile?.niche, 180) ||
        '';

  const voiceDna =
    obj.voiceDna !== undefined
      ? (sanitizeVoiceDnaProfile(obj.voiceDna) ?? null)
      : (sanitizeVoiceDnaProfile(seedProfile?.voiceDna) ?? null);
  const rawMemory = obj.creatorMemory !== undefined ? obj.creatorMemory : seedProfile?.creatorMemory;
  const creatorMemory = rawMemory ? sanitizeCreatorMemoryStore(rawMemory) : null;

  const rawRadar = obj.radarProfile !== undefined ? obj.radarProfile : seedProfile?.radarProfile;
  const radarProfile =
    rawRadar &&
    typeof rawRadar === 'object' &&
    typeof (rawRadar as { nicheLabel?: unknown }).nicheLabel === 'string' &&
    typeof (rawRadar as { nicheKey?: unknown }).nicheKey === 'string'
      ? {
          nicheLabel: clampStr((rawRadar as { nicheLabel: string }).nicheLabel, 180),
          nicheKey: clampStr((rawRadar as { nicheKey: string }).nicheKey, 80).toLowerCase(),
          voiceSummary: clampStr((rawRadar as { voiceSummary?: string }).voiceSummary, 400),
          interestTags: Array.isArray((rawRadar as { interestTags?: unknown }).interestTags)
            ? ((rawRadar as { interestTags: unknown[] }).interestTags
                .filter((t): t is string => typeof t === 'string')
                .map((t) => clampStr(t, 48))
                .filter(Boolean)
                .slice(0, 6))
            : [],
          ...((rawRadar as { analyzedAt?: string }).analyzedAt
            ? { analyzedAt: clampStr((rawRadar as { analyzedAt: string }).analyzedAt, 64) }
            : {}),
        }
      : null;

  const personalHelperName =
    clampStr(obj.personalHelperName, 24) ||
    clampStr(seedProfile?.personalHelperName, 24) ||
    'AI Helper';

  const personalization = hydratePersonalization(obj.personalization, {
    cameraGear: legacyHints?.cameraGear,
    handle: cleanHandle,
  });

  const activeStyleId = clampStr(obj.activeStyleId, 80) || undefined;
  const rawProvenWinners =
    obj.provenWinners !== undefined ? obj.provenWinners : seedProfile?.provenWinners;
  const provenWinners = normalizePersonalWinnersList(
    rawProvenWinners,
    8,
    personalization.identityVoice?.tabooWords
  );

  const secondaryNiches = sanitizeSecondaryNiches(
    obj.secondaryNiches,
    niche,
    MAX_SECONDARY_NICHES
  );
  const nicheAllocationMode = normalizeNicheAllocationMode(obj.nicheAllocationMode);

  const dislikedFormats = sanitizeTabooWords(
    Array.isArray(obj.dislikedFormats)
      ? obj.dislikedFormats
      : personalization.aiWorkspace.dislikedFormats
  ).slice(0, 20);
  const dislikedStyles = sanitizeTabooWords(
    Array.isArray(obj.dislikedStyles)
      ? obj.dislikedStyles
      : personalization.aiWorkspace.dislikedStyles
  ).slice(0, 20);
  const dislikedArchetypes = sanitizeTabooWords(
    Array.isArray(obj.dislikedArchetypes)
      ? obj.dislikedArchetypes
      : personalization.aiWorkspace.dislikedArchetypes
  ).slice(0, 20);

  return {
    id,
    name,
    instagramHandle: cleanHandle,
    niche,
    secondaryNiches,
    nicheAllocationMode,
    brandIdentity,
    personalHelperName,
    voiceDna,
    creatorMemory,
    radarProfile,
    ...(provenWinners.length > 0 ? { provenWinners } : {}),
    ...(activeStyleId ? { activeStyleId } : {}),
    ...(dislikedFormats.length > 0 ? { dislikedFormats } : {}),
    ...(dislikedStyles.length > 0 ? { dislikedStyles } : {}),
    ...(dislikedArchetypes.length > 0 ? { dislikedArchetypes } : {}),
    personalization: {
      ...personalization,
      aiWorkspace: {
        ...personalization.aiWorkspace,
        ...(dislikedFormats.length > 0 ? { dislikedFormats } : {}),
        ...(dislikedStyles.length > 0 ? { dislikedStyles } : {}),
        ...(dislikedArchetypes.length > 0 ? { dislikedArchetypes } : {}),
      },
    },
    createdAt: clampStr(obj.createdAt, 64) || nowIso,
    updatedAt: clampStr(obj.updatedAt, 64) || nowIso,
  };
}

export function hydrateProfileCollection(
  raw: unknown,
  legacyHints?: Parameters<typeof hydrateCreatorProfileRecord>[2]
): CreatorProfileCollection {
  const nowIso = new Date().toISOString();
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  const rawProfiles = obj && Array.isArray(obj.profiles) ? obj.profiles : [];

  let profiles: CreatorProfileRecord[];
  if (rawProfiles.length > 0) {
    profiles = rawProfiles.slice(0, 12).map((item, idx) =>
      hydrateCreatorProfileRecord(item, idx + 1, idx === 0 ? legacyHints : undefined)
    );
  } else {
    profiles = [
      hydrateCreatorProfileRecord(
        { id: 'profile-primary' },
        1,
        legacyHints
      ),
    ];
  }

  const dedupedIds = new Set<string>();
  profiles = profiles.map((p, idx) => {
    const uniqueId = dedupedIds.has(p.id) ? `${p.id}-${idx + 1}` : p.id;
    dedupedIds.add(uniqueId);
    return uniqueId === p.id ? p : { ...p, id: uniqueId };
  });

  const requestedActive = clampStr(obj?.activeProfileId, 80);
  const activeProfileId = profiles.some((p) => p.id === requestedActive)
    ? requestedActive
    : profiles[0].id;

  return {
    activeProfileId,
    profiles,
    updatedAt: clampStr(obj?.updatedAt, 64) || nowIso,
  };
}

export function getActiveCreatorProfile(
  collection: CreatorProfileCollection | null | undefined
): CreatorProfileRecord | null {
  if (!collection || !Array.isArray(collection.profiles) || collection.profiles.length === 0) {
    return null;
  }
  return (
    collection.profiles.find((p) => p.id === collection.activeProfileId) ||
    collection.profiles[0] ||
    null
  );
}

export function getActiveCreatorPersonalization(
  collection: CreatorProfileCollection | null | undefined
): CreatorPersonalization {
  return getActiveCreatorProfile(collection)?.personalization || DEFAULT_CREATOR_PERSONALIZATION;
}

export function createProfileRecord(
  collection: CreatorProfileCollection,
  name: string,
  options?: {
    niche?: string;
    instagramHandle?: string;
    seedFromActiveDefaults?: boolean;
  }
): { collection: CreatorProfileCollection; created: CreatorProfileRecord } {
  const nowIso = new Date().toISOString();
  const cleanName = clampStr(name, 80) || `Profile ${collection.profiles.length + 1}`;
  const uniqueId = `profile-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const active = getActiveCreatorProfile(collection);
  const cleanHandle = normalizeHandle(options?.instagramHandle || '');

  const created = hydrateCreatorProfileRecord(
    {
      id: uniqueId,
      name: cleanName,
      instagramHandle: cleanHandle,
      niche: clampStr(options?.niche, 180) || '',
      brandIdentity: {
        brandName: cleanName,
        positioning: '',
        visualVibe: '',
        targetAudience: '',
        coreOffers: '',
        toneOfVoice: '',
      },
      personalHelperName: 'AI Helper',
      voiceDna: null,
      creatorMemory: createEmptyCreatorMemoryStore(),
      radarProfile: null,
      personalization: options?.seedFromActiveDefaults && active
        ? {
            ...DEFAULT_CREATOR_PERSONALIZATION,
            gearFormat: { ...active.personalization.gearFormat },
          }
        : DEFAULT_CREATOR_PERSONALIZATION,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    collection.profiles.length + 1
  );

  return {
    created,
    collection: {
      activeProfileId: created.id,
      profiles: [...collection.profiles, created].slice(0, 12),
      updatedAt: nowIso,
    },
  };
}

export function duplicateProfileRecord(
  collection: CreatorProfileCollection,
  sourceProfileId: string,
  newName?: string
): { collection: CreatorProfileCollection; created: CreatorProfileRecord | null } {
  const source = collection.profiles.find((p) => p.id === sourceProfileId);
  if (!source) return { collection, created: null };
  const nowIso = new Date().toISOString();
  const copyName = clampStr(newName, 80) || `${source.name} (Copy)`;
  const uniqueId = `profile-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const cloned = hydrateCreatorProfileRecord(
    {
      ...JSON.parse(JSON.stringify(source)),
      id: uniqueId,
      name: copyName,
      brandIdentity: {
        ...source.brandIdentity,
        brandName: copyName,
      },
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    collection.profiles.length + 1
  );

  return {
    created: cloned,
    collection: {
      activeProfileId: cloned.id,
      profiles: [...collection.profiles, cloned].slice(0, 12),
      updatedAt: nowIso,
    },
  };
}

export function switchActiveProfile(
  collection: CreatorProfileCollection,
  targetProfileId: string
): CreatorProfileCollection {
  if (!collection.profiles.some((p) => p.id === targetProfileId)) {
    return collection;
  }
  if (collection.activeProfileId === targetProfileId) {
    return collection;
  }
  return {
    ...collection,
    activeProfileId: targetProfileId,
    updatedAt: new Date().toISOString(),
  };
}

export function renameProfileRecord(
  collection: CreatorProfileCollection,
  profileId: string,
  nextName: string
): CreatorProfileCollection {
  const clean = clampStr(nextName, 80);
  if (!clean) return collection;
  const nowIso = new Date().toISOString();
  return {
    ...collection,
    profiles: collection.profiles.map((p) =>
      p.id === profileId
        ? {
            ...p,
            name: clean,
            brandIdentity: {
              ...p.brandIdentity,
              brandName: p.brandIdentity.brandName === p.name || !p.brandIdentity.brandName ? clean : p.brandIdentity.brandName,
            },
            updatedAt: nowIso,
          }
        : p
    ),
    updatedAt: nowIso,
  };
}

export function deleteProfileRecord(
  collection: CreatorProfileCollection,
  profileId: string
): { collection: CreatorProfileCollection; deleted: boolean } {
  if (collection.profiles.length <= 1) {
    return { collection, deleted: false };
  }
  const nextProfiles = collection.profiles.filter((p) => p.id !== profileId);
  if (nextProfiles.length === collection.profiles.length) {
    return { collection, deleted: false };
  }
  const nextActiveId =
    collection.activeProfileId === profileId ? nextProfiles[0].id : collection.activeProfileId;
  return {
    deleted: true,
    collection: {
      activeProfileId: nextActiveId,
      profiles: nextProfiles,
      updatedAt: new Date().toISOString(),
    },
  };
}

export function updateProfileInCollection(
  collection: CreatorProfileCollection,
  profileId: string,
  updater: (current: CreatorProfileRecord) => CreatorProfileRecord
): CreatorProfileCollection {
  const nowIso = new Date().toISOString();
  return {
    ...collection,
    profiles: collection.profiles.map((p) =>
      p.id === profileId ? { ...updater(p), updatedAt: nowIso } : p
    ),
    updatedAt: nowIso,
  };
}

export function getProfileCollectionStorageKeys(userId?: string | null): {
  collectionKey: string;
  activeIdKey: string;
} {
  const uid = userId !== undefined ? userId : getActiveStorageScope().userId;
  if (uid) {
    return {
      collectionKey: buildUserStorageKey(uid, 'creator_profiles'),
      activeIdKey: buildUserStorageKey(uid, 'active_profile_id'),
    };
  }
  return {
    collectionKey: CREATOR_PROFILES_STORAGE_KEY,
    activeIdKey: ACTIVE_PROFILE_ID_STORAGE_KEY,
  };
}

export function loadProfileCollectionFromStorage(
  legacyHints?: Parameters<typeof hydrateCreatorProfileRecord>[2],
  storage?: Pick<Storage, 'getItem'> | null,
  userId?: string | null
): CreatorProfileCollection {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  const { collectionKey, activeIdKey } = getProfileCollectionStorageKeys(userId);
  let parsed: unknown = null;
  if (target) {
    try {
      const raw = target.getItem(collectionKey);
      if (raw) parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
  }
  const collection = hydrateProfileCollection(parsed, legacyHints);
  if (target) {
    try {
      const savedActive = target.getItem(activeIdKey);
      if (savedActive && collection.profiles.some((p) => p.id === savedActive)) {
        return { ...collection, activeProfileId: savedActive };
      }
    } catch {
      // ignore storage read error
    }
  }
  return collection;
}

export function saveProfileCollectionToStorage(
  collection: CreatorProfileCollection,
  storage?: Pick<Storage, 'setItem'> | null,
  userId?: string | null
): void {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!target) return;
  const { collectionKey, activeIdKey } = getProfileCollectionStorageKeys(userId);
  try {
    target.setItem(collectionKey, JSON.stringify(collection));
    target.setItem(activeIdKey, collection.activeProfileId);
  } catch {
    // ignore storage quota errors
  }
}

export function getDefaultCtaItem(personalization: CreatorPersonalization): SavedCtaItem | null {
  const ctas = personalization.identityVoice.savedCtas;
  if (!Array.isArray(ctas) || ctas.length === 0) return null;
  return ctas.find((c) => c.isDefault) || ctas[0];
}

export function extractDmPersonalizationSlice(
  personalization: CreatorPersonalization
): DmPersonalizationSlice {
  const defaultCta = getDefaultCtaItem(personalization);
  return {
    dmAutopilotMode: personalization.aiWorkspace.dmAutopilotMode,
    dmPreferredFormats: personalization.aiWorkspace.dmPreferredFormats,
    contentOutputLanguage: personalization.identityVoice.contentOutputLanguage,
    tabooWords: personalization.identityVoice.tabooWords,
    defaultCta: defaultCta?.text || '',
  };
}

export function mapGearFormatToProductionFormat(format: GearPrimaryFormat): ProductionFormat {
  switch (format) {
    case 'vo_broll':
      return 'voiceover_broll';
    case 'text_broll':
      return 'text_over_broll';
    case 'cinematic_visual':
      return 'cinematic_visual';
    case 'talking_head':
    default:
      return 'talking_head';
  }
}

export function mapProductionFormatToGearFormat(format: ProductionFormat): GearPrimaryFormat {
  switch (format) {
    case 'voiceover_broll':
      return 'vo_broll';
    case 'text_over_broll':
      return 'text_broll';
    case 'cinematic_visual':
      return 'cinematic_visual';
    case 'talking_head':
    default:
      return 'talking_head';
  }
}

export function mapIgListFormatToCaptionStyle(
  igListFormat: IgListFormat
): 'cinematic' | 'numbered' | 'minimal' {
  if (igListFormat === 'steps') return 'numbered';
  if (igListFormat === 'minimal') return 'minimal';
  return 'cinematic';
}
