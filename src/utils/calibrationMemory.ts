import {
  BOTTLENECK_OPTIONS,
  GROWTH_OBJECTIVE_OPTIONS,
  hasResolvedOnboarding,
  sanitizeCreatorProfilePayload,
  type CreatorProfile,
} from './onboardingUtils';
import { translateFromActiveLanguage } from '../i18n/activeUiLanguageStore.ts';

export const CALIBRATION_MEMORY_STORAGE_KEY = 'cutline_calibration_memory_v1';
const MAX_STORED_CALIBRATION_USERS = 25;

export interface CalibrationUserIdentity {
  uid?: string | null;
  email?: string | null;
  displayName?: string | null;
  isGuest?: boolean;
}

export interface CalibrationMemoryRecord {
  userKey: string;
  uid?: string;
  email?: string;
  displayName?: string;
  isGuest: boolean;
  status: 'completed' | 'skipped';
  recordedAt: string;
  updatedAt: string;
  profile: CreatorProfile;
}

export type CalibrationMemoryRegistry = Record<string, CalibrationMemoryRecord>;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface CalibrationSummary {
  status: 'completed' | 'skipped' | 'not-started';
  statusLabel: string;
  whoLabel: string;
  whenIso: string | null;
  whenFormatted: string;
  savedInfoItems: Array<{ label: string; value: string }>;
}

function normalizeEmail(email: string | null | undefined): string {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

function normalizeUid(uid: string | null | undefined): string {
  return typeof uid === 'string' ? uid.trim() : '';
}

function normalizeDisplayName(name: string | null | undefined): string {
  return typeof name === 'string' ? name.trim().slice(0, 120) : '';
}

function parseIsoMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/**
 * Resolves ordered lookup keys for a user identity so each authenticated user
 * (by UID / normalized email) and guest preview browser are isolated cleanly.
 */
export function resolveCalibrationUserKeys(identity: CalibrationUserIdentity): string[] {
  if (identity.isGuest) {
    return ['guest:browser'];
  }
  const uid = normalizeUid(identity.uid);
  const email = normalizeEmail(identity.email);
  const keys: string[] = [];
  if (uid) keys.push(`uid:${uid}`);
  if (email) keys.push(`email:${email}`);
  if (keys.length === 0) {
    return ['guest:browser'];
  }
  return keys;
}

export function getPrimaryCalibrationUserKey(identity: CalibrationUserIdentity): string {
  return resolveCalibrationUserKeys(identity)[0];
}

/**
 * Stamps user identity + action timestamp ('completed' or 'skipped') onto a
 * sanitized CreatorProfile while preserving every piece of info the user entered.
 */
export function stampProfileWithIdentity(
  profile: CreatorProfile | Record<string, unknown>,
  identity: CalibrationUserIdentity,
  action: 'completed' | 'skipped',
  timestampIso: string = new Date().toISOString()
): CreatorProfile {
  const sanitized = sanitizeCreatorProfilePayload(profile);
  const uid = identity.isGuest ? undefined : normalizeUid(identity.uid) || sanitized.calibratedByUid;
  const email = identity.isGuest
    ? undefined
    : normalizeEmail(identity.email) || sanitized.calibratedByEmail;
  const displayName = identity.isGuest
    ? 'Guest Preview'
    : normalizeDisplayName(identity.displayName) || sanitized.calibratedByName;

  if (action === 'completed') {
    return sanitizeCreatorProfilePayload({
      ...sanitized,
      ...(uid ? { userUid: uid, calibratedByUid: uid } : { calibratedByUid: 'guest' }),
      ...(email ? { calibratedByEmail: email } : {}),
      ...(displayName ? { calibratedByName: displayName } : {}),
      calibrationStatus: 'completed',
      onboardingCompletedAt: sanitized.onboardingCompletedAt || timestampIso,
      onboardingSkippedAt: null,
      updatedAt: timestampIso,
    });
  }

  // If user already completed earlier and hits skip/cancel, preserve their completed timestamp
  const alreadyCompletedAt = sanitized.onboardingCompletedAt;
  return sanitizeCreatorProfilePayload({
    ...sanitized,
    ...(uid ? { userUid: uid, calibratedByUid: uid } : { calibratedByUid: 'guest' }),
    ...(email ? { calibratedByEmail: email } : {}),
    ...(displayName ? { calibratedByName: displayName } : {}),
    calibrationStatus: alreadyCompletedAt ? 'completed' : 'skipped',
    onboardingCompletedAt: alreadyCompletedAt,
    onboardingSkippedAt: alreadyCompletedAt ? null : sanitized.onboardingSkippedAt || timestampIso,
    updatedAt: timestampIso,
  });
}

/**
 * Checks whether a stored CreatorProfile belongs to the given user identity,
 * preventing cross-account leakage on shared browsers.
 */
export function profileBelongsToIdentity(
  profile: CreatorProfile | null | undefined,
  identity: CalibrationUserIdentity
): boolean {
  if (!profile) return false;
  const profileUid = normalizeUid(profile.calibratedByUid || profile.userUid);
  const profileEmail = normalizeEmail(profile.calibratedByEmail);

  if (identity.isGuest) {
    return !profileEmail && (!profileUid || profileUid === 'guest');
  }

  const uid = normalizeUid(identity.uid);
  const email = normalizeEmail(identity.email);
  if (uid && profileUid) {
    return profileUid === uid;
  }
  if (email && profileEmail) {
    return profileEmail === email;
  }
  return false;
}

/**
 * Deterministically reconciles a locally remembered profile with a cloud profile
 * for the SAME user:
 * - Prefers completed over skipped unless a newer completion exists.
 * - Between two profiles of the same status, chooses the newest timestamp.
 */
export function mergeCalibrationProfiles(
  localProfile: CreatorProfile | null | undefined,
  cloudProfile: CreatorProfile | null | undefined
): CreatorProfile | null {
  const localClean = localProfile ? sanitizeCreatorProfilePayload(localProfile) : null;
  const cloudClean = cloudProfile ? sanitizeCreatorProfilePayload(cloudProfile) : null;

  if (!localClean && !cloudClean) return null;
  if (!localClean) return cloudClean;
  if (!cloudClean) return localClean;

  const localCompleted = Boolean(localClean.onboardingCompletedAt);
  const cloudCompleted = Boolean(cloudClean.onboardingCompletedAt);

  if (localCompleted && !cloudCompleted) {
    return mergeIdentityFields(localClean, cloudClean);
  }
  if (cloudCompleted && !localCompleted) {
    return mergeIdentityFields(cloudClean, localClean);
  }

  const localMs = Math.max(
    parseIsoMs(localClean.updatedAt),
    parseIsoMs(localClean.onboardingCompletedAt),
    parseIsoMs(localClean.onboardingSkippedAt)
  );
  const cloudMs = Math.max(
    parseIsoMs(cloudClean.updatedAt),
    parseIsoMs(cloudClean.onboardingCompletedAt),
    parseIsoMs(cloudClean.onboardingSkippedAt)
  );

  return cloudMs >= localMs
    ? mergeIdentityFields(cloudClean, localClean)
    : mergeIdentityFields(localClean, cloudClean);
}

function mergeIdentityFields(
  preferred: CreatorProfile,
  fallback: CreatorProfile
): CreatorProfile {
  const preferredUpdatedMs = parseIsoMs(preferred.updatedAt);
  const fallbackUpdatedMs = parseIsoMs(fallback.updatedAt);
  const useNewerFallbackBrand =
    Boolean(fallback.brandIdentity) && fallbackUpdatedMs > preferredUpdatedMs;

  return sanitizeCreatorProfilePayload({
    ...preferred,
    userUid: preferred.userUid || fallback.userUid,
    calibratedByUid: preferred.calibratedByUid || fallback.calibratedByUid,
    calibratedByEmail: preferred.calibratedByEmail || fallback.calibratedByEmail,
    calibratedByName: preferred.calibratedByName || fallback.calibratedByName,
    ...(useNewerFallbackBrand && fallback.brandIdentity
      ? {
          brandIdentity: fallback.brandIdentity,
          brandVoiceStyle: {
            ...preferred.brandVoiceStyle,
            targetAudience:
              fallback.brandIdentity.targetAudience || preferred.brandVoiceStyle.targetAudience,
            coreOffer:
              fallback.brandIdentity.coreOffers || preferred.brandVoiceStyle.coreOffer,
          },
          aiContext: {
            ...preferred.aiContext,
            positioningStatement:
              fallback.brandIdentity.positioning || preferred.aiContext.positioningStatement,
            voiceDnaSummary:
              fallback.brandIdentity.toneOfVoice || preferred.aiContext.voiceDnaSummary,
            visualFramingGuidance:
              fallback.brandIdentity.visualVibe || preferred.aiContext.visualFramingGuidance,
            brandIdentity: fallback.brandIdentity,
          },
          updatedAt: fallback.updatedAt,
        }
      : {}),
  });
}

export function findCalibrationMemoryRecord(
  registry: CalibrationMemoryRegistry,
  identity: CalibrationUserIdentity
): CalibrationMemoryRecord | null {
  const keys = resolveCalibrationUserKeys(identity);
  for (const key of keys) {
    const entry = registry[key];
    if (entry && entry.profile && hasResolvedOnboarding(entry.profile)) {
      return {
        ...entry,
        profile: sanitizeCreatorProfilePayload(entry.profile),
      };
    }
  }
  return null;
}

export function upsertCalibrationMemoryRegistry(
  registry: CalibrationMemoryRegistry,
  identity: CalibrationUserIdentity,
  profile: CreatorProfile
): CalibrationMemoryRegistry {
  const cleanProfile = sanitizeCreatorProfilePayload(profile);
  if (!hasResolvedOnboarding(cleanProfile)) {
    return registry;
  }

  const primaryKey = getPrimaryCalibrationUserKey(identity);
  const allKeys = resolveCalibrationUserKeys(identity);
  const status: 'completed' | 'skipped' = cleanProfile.onboardingCompletedAt
    ? 'completed'
    : 'skipped';
  const recordedAt =
    cleanProfile.onboardingCompletedAt ||
    cleanProfile.onboardingSkippedAt ||
    cleanProfile.updatedAt ||
    new Date().toISOString();
  const updatedAt = cleanProfile.updatedAt || recordedAt;

  const existing = findCalibrationMemoryRecord(registry, identity);
  const mergedProfile = existing
    ? mergeCalibrationProfiles(existing.profile, cleanProfile) || cleanProfile
    : cleanProfile;
  const finalStatus: 'completed' | 'skipped' = mergedProfile.onboardingCompletedAt
    ? 'completed'
    : 'skipped';
  const finalRecordedAt =
    mergedProfile.onboardingCompletedAt ||
    mergedProfile.onboardingSkippedAt ||
    recordedAt;

  const next: CalibrationMemoryRegistry = { ...registry };
  // Consolidate alias keys (e.g. email:<x> merged into uid:<y>)
  for (const key of allKeys) {
    if (key !== primaryKey && key in next) {
      delete next[key];
    }
  }

  const uid = identity.isGuest
    ? undefined
    : normalizeUid(identity.uid) || mergedProfile.calibratedByUid || mergedProfile.userUid;
  const email = identity.isGuest
    ? undefined
    : normalizeEmail(identity.email) || mergedProfile.calibratedByEmail;
  const displayName = identity.isGuest
    ? 'Guest Preview'
    : normalizeDisplayName(identity.displayName) || mergedProfile.calibratedByName;

  next[primaryKey] = {
    userKey: primaryKey,
    ...(uid && uid !== 'guest' ? { uid } : {}),
    ...(email ? { email } : {}),
    ...(displayName ? { displayName } : {}),
    isGuest: Boolean(identity.isGuest),
    status: finalStatus,
    recordedAt: finalRecordedAt,
    updatedAt: mergedProfile.updatedAt || updatedAt,
    profile: sanitizeCreatorProfilePayload({
      ...mergedProfile,
      ...(uid ? { userUid: uid, calibratedByUid: uid } : { calibratedByUid: 'guest' }),
      ...(email ? { calibratedByEmail: email } : {}),
      ...(displayName ? { calibratedByName: displayName } : {}),
      calibrationStatus: finalStatus,
    }),
  };

  // Bound registry size to avoid unbounded localStorage growth
  const entries = Object.entries(next);
  if (entries.length > MAX_STORED_CALIBRATION_USERS) {
    entries.sort((a, b) => parseIsoMs(b[1].updatedAt) - parseIsoMs(a[1].updatedAt));
    const trimmed: CalibrationMemoryRegistry = {};
    for (const [k, v] of entries.slice(0, MAX_STORED_CALIBRATION_USERS)) {
      trimmed[k] = v;
    }
    return trimmed;
  }

  return next;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore SSR or blocked storage
  }
  return null;
}

export function readCalibrationMemoryRegistry(
  storage: StorageLike | null = getDefaultStorage()
): CalibrationMemoryRegistry {
  if (!storage) return {};
  try {
    const raw = storage.getItem(CALIBRATION_MEMORY_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as CalibrationMemoryRegistry;
  } catch {
    return {};
  }
}

export function writeCalibrationMemoryRegistry(
  registry: CalibrationMemoryRegistry,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(CALIBRATION_MEMORY_STORAGE_KEY, JSON.stringify(registry));
  } catch {
    // ignore quota errors
  }
}

export function loadCalibrationRecordFromStorage(
  identity: CalibrationUserIdentity,
  storage: StorageLike | null = getDefaultStorage()
): CalibrationMemoryRecord | null {
  const registry = readCalibrationMemoryRegistry(storage);
  return findCalibrationMemoryRecord(registry, identity);
}

export function saveCalibrationRecordToStorage(
  identity: CalibrationUserIdentity,
  profile: CreatorProfile,
  storage: StorageLike | null = getDefaultStorage()
): CalibrationMemoryRecord | null {
  const registry = readCalibrationMemoryRegistry(storage);
  const updated = upsertCalibrationMemoryRegistry(registry, identity, profile);
  writeCalibrationMemoryRegistry(updated, storage);
  return findCalibrationMemoryRecord(updated, identity);
}

export function formatCalibrationTimestamp(
  isoString: string | null | undefined,
  locale: string = 'en-US'
): string {
  const notRecorded = translateFromActiveLanguage(
    'settings:studioSettings.calibrationMemory.notRecorded',
    undefined,
    'Not recorded'
  );
  if (!isoString) return notRecorded;
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return notRecorded;
  try {
    return new Intl.DateTimeFormat(locale, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

export function buildCalibrationSummary(
  profile: CreatorProfile | null | undefined,
  fallbackIdentity?: CalibrationUserIdentity,
  locale: string = 'en-US'
): CalibrationSummary {
  const status: CalibrationSummary['status'] = profile?.onboardingCompletedAt
    ? 'completed'
    : profile?.onboardingSkippedAt
      ? 'skipped'
      : 'not-started';

  const statusLabel =
    status === 'completed'
      ? translateFromActiveLanguage(
          'settings:studioSettings.calibrationMemory.statusCompleted',
          undefined,
          'Calibrated'
        )
      : status === 'skipped'
        ? translateFromActiveLanguage(
            'settings:studioSettings.calibrationMemory.statusSkipped',
            undefined,
            'Skipped for now'
          )
        : translateFromActiveLanguage(
            'settings:studioSettings.calibrationMemory.statusNotStarted',
            undefined,
            'Not calibrated yet'
          );

  const name =
    normalizeDisplayName(profile?.calibratedByName) ||
    normalizeDisplayName(fallbackIdentity?.displayName);
  const email =
    normalizeEmail(profile?.calibratedByEmail) ||
    normalizeEmail(fallbackIdentity?.email);
  const isGuest = Boolean(
    fallbackIdentity?.isGuest ||
      (!email && (profile?.calibratedByUid === 'guest' || !profile?.userUid))
  );

  let whoLabel = translateFromActiveLanguage(
    'settings:studioSettings.calibrationMemory.guestPreview',
    undefined,
    'Guest Preview'
  );
  if (!isGuest) {
    if (name && email && name.toLowerCase() !== email.toLowerCase()) {
      whoLabel = `${name} (${email})`;
    } else if (email) {
      whoLabel = email;
    } else if (name) {
      whoLabel = name;
    } else if (profile?.calibratedByUid || profile?.userUid) {
      const shortId = (profile.calibratedByUid || profile.userUid || '').slice(0, 8);
      whoLabel = translateFromActiveLanguage(
        'settings:studioSettings.calibrationMemory.userPrefix',
        { id: shortId },
        `User ${shortId}`
      );
    }
  }

  const whenIso =
    profile?.onboardingCompletedAt || profile?.onboardingSkippedAt || null;
  const whenFormatted = formatCalibrationTimestamp(whenIso, locale);

  const savedInfoItems: Array<{ label: string; value: string }> = [];
  if (profile) {
    if (profile.instagramHandle) {
      savedInfoItems.push({
        label: translateFromActiveLanguage(
          'settings:studioSettings.calibrationMemory.fields.instagram',
          undefined,
          'Instagram'
        ),
        value: profile.instagramHandle,
      });
    }
    const nichesText =
      profile.niches && profile.niches.length > 0
        ? profile.niches.join(', ')
        : profile.niche || profile.aiContext?.nicheLabel;
    if (nichesText) {
      savedInfoItems.push({
        label: translateFromActiveLanguage(
          'settings:studioSettings.calibrationMemory.fields.niches',
          undefined,
          'Niches'
        ),
        value: nichesText,
      });
    }
    if (profile.occupationsSkills && profile.occupationsSkills.length > 0) {
      savedInfoItems.push({
        label: translateFromActiveLanguage(
          'settings:studioSettings.calibrationMemory.fields.skills',
          undefined,
          'Skills'
        ),
        value: profile.occupationsSkills.join(', '),
      });
    }
    if (profile.businessModels && profile.businessModels.length > 0) {
      savedInfoItems.push({
        label: translateFromActiveLanguage(
          'settings:studioSettings.calibrationMemory.fields.businessModel',
          undefined,
          'Business Model'
        ),
        value: profile.businessModels.join(', '),
      });
    }
    const rawGoalFallback =
      GROWTH_OBJECTIVE_OPTIONS.find((g) => g.id === profile.primaryGrowthObjective)?.label ||
      profile.aiContext?.primaryGoalLabel;
    const goalLabel = profile.primaryGrowthObjective
      ? translateFromActiveLanguage(
          `settings:studioSettings.calibrationMemory.growthObjectives.${profile.primaryGrowthObjective}`,
          undefined,
          rawGoalFallback || profile.primaryGrowthObjective
        )
      : rawGoalFallback;
    if (goalLabel) {
      savedInfoItems.push({
        label: translateFromActiveLanguage(
          'settings:studioSettings.calibrationMemory.fields.growthGoal',
          undefined,
          'Growth Goal'
        ),
        value: goalLabel,
      });
    }
    if (profile.weeklyCadence) {
      const localizedCadence = translateFromActiveLanguage(
        `settings:studioSettings.calibrationMemory.cadences.${profile.weeklyCadence}`,
        undefined,
        profile.weeklyCadence
      );
      savedInfoItems.push({
        label: translateFromActiveLanguage(
          'settings:studioSettings.calibrationMemory.fields.cadence',
          undefined,
          'Cadence'
        ),
        value: localizedCadence,
      });
    }
    const rawBottleneckFallback =
      BOTTLENECK_OPTIONS.find((b) => b.id === profile.currentBottleneck)?.label ||
      profile.aiContext?.bottleneckLabel;
    const bottleneckLabel = profile.currentBottleneck
      ? translateFromActiveLanguage(
          `settings:studioSettings.calibrationMemory.bottlenecks.${profile.currentBottleneck}`,
          undefined,
          rawBottleneckFallback || profile.currentBottleneck
        )
      : rawBottleneckFallback;
    if (bottleneckLabel) {
      savedInfoItems.push({
        label: translateFromActiveLanguage(
          'settings:studioSettings.calibrationMemory.fields.focusBottleneck',
          undefined,
          'Focus Bottleneck'
        ),
        value: bottleneckLabel,
      });
    }
    if (profile.brandVoiceStyle?.targetAudience) {
      savedInfoItems.push({
        label: translateFromActiveLanguage(
          'settings:studioSettings.calibrationMemory.fields.audience',
          undefined,
          'Audience'
        ),
        value: profile.brandVoiceStyle.targetAudience,
      });
    }
  }

  return {
    status,
    statusLabel,
    whoLabel,
    whenIso,
    whenFormatted,
    savedInfoItems,
  };
}
