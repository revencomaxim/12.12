import { eq } from 'drizzle-orm';
import type { Request } from 'express';
import {
  db,
  isCloudSqlConfigured,
  isStudioSyncBackendConfigured,
  withTransientDbRetry,
} from './index.ts';
import { userProfiles, users } from './schema.ts';
import {
  isSupabaseStudioConfigured,
  sbGetUserProfile,
  sbUpsertUserProfile,
} from './supabaseStudioStore.ts';
import { verifySupabaseToken } from '../lib/supabaseAdmin.ts';
import {
  buildGlobalCreatorContextBlock,
  CREATOR_PROFILE_HEADER,
  decodeCreatorContextHeader,
  sanitizeCreatorProfilePayload,
  type CompiledAIContext,
  type CreatorProfile,
} from '../utils/onboardingUtils.ts';
import {
  buildVoiceDnaCacheSignature,
  buildVoiceDnaPrompt,
  decodeVoiceDnaHeader,
  sanitizeVoiceDnaProfile,
  VOICE_DNA_DISABLED_HEADER,
  VOICE_DNA_HEADER,
  type VoiceDnaProfile,
} from '../utils/voiceDnaUtils.ts';
import {
  buildCreatorMemoryCacheSignature,
  CREATOR_MEMORY_HEADER,
  decodeCreatorMemoryHeader,
  formatCreatorMemoryPrefixBlock,
  sanitizeCreatorMemoryStore,
  type CreatorMemoryStore,
} from '../utils/creatorMemoryUtils.ts';

import { setBoundedMapEntry } from '../utils/boundedMap.ts';
import type { AuthRequest } from '../middleware/auth.ts';

interface CachedProfileEntry {
  profile: CreatorProfile | null;
  expiresAt: number;
}

const PROFILE_CACHE_TTL_MS = 60_000;
const PROFILE_CACHE_MAX_ENTRIES = 2_000;
const profileCacheByUid = new Map<string, CachedProfileEntry>();

function setCachedProfile(userUid: string, profile: CreatorProfile | null): void {
  const now = Date.now();
  setBoundedMapEntry(
    profileCacheByUid,
    userUid,
    { profile, expiresAt: now + PROFILE_CACHE_TTL_MS },
    PROFILE_CACHE_MAX_ENTRIES,
    (entry) => entry.expiresAt <= now
  );
}

function parseTimestamp(value: string | null | undefined): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function rowToCreatorProfile(
  row: typeof userProfiles.$inferSelect,
  userMeta?: { email?: string | null; displayName?: string | null } | null
): CreatorProfile {
  return sanitizeCreatorProfilePayload({
    userUid: row.userUid,
    calibratedByUid: row.userUid,
    ...(userMeta?.email ? { calibratedByEmail: userMeta.email } : {}),
    ...(userMeta?.displayName ? { calibratedByName: userMeta.displayName } : {}),
    calibrationStatus: row.onboardingCompletedAt
      ? 'completed'
      : row.onboardingSkippedAt
        ? 'skipped'
        : undefined,
    instagramHandle: row.instagramHandle,
    instagramUrl: row.instagramUrl,
    niche: row.niche,
    nichePresetId: row.nichePresetId,
    niches: Array.isArray(row.niches) ? row.niches : [],
    occupationsSkills: Array.isArray(row.occupationsSkills) ? row.occupationsSkills : [],
    businessType: row.businessType,
    businessModels: Array.isArray(row.businessModels) ? row.businessModels : [],
    brandVoices: Array.isArray(row.brandVoices) ? row.brandVoices : [],
    primaryGrowthObjective: row.primaryGrowthObjective,
    targetFollowersMilestone: row.targetFollowersMilestone,
    weeklyCadence: row.weeklyCadence,
    brandVoiceStyle: row.brandVoiceStyle,
    currentBottleneck: row.currentBottleneck,
    analyzedLinks: row.analyzedLinks,
    viralVideos: Array.isArray(row.viralVideos) ? row.viralVideos : [],
    viralVideoInsights:
      row.viralVideoInsights && typeof row.viralVideoInsights === 'object'
        ? row.viralVideoInsights
        : null,
    aiContext: row.aiContext,
    onboardingCompletedAt: row.onboardingCompletedAt ? row.onboardingCompletedAt.toISOString() : null,
    onboardingSkippedAt: row.onboardingSkippedAt ? row.onboardingSkippedAt.toISOString() : null,
    tourCompletedAt: row.tourCompletedAt ? row.tourCompletedAt.toISOString() : null,
    updatedAt: row.updatedAt ? row.updatedAt.toISOString() : new Date().toISOString(),
  });
}

export function invalidateUserProfileCache(userUid: string): void {
  profileCacheByUid.delete(userUid);
}

export async function getUserProfile(userUid: string): Promise<CreatorProfile | null> {
  if (!userUid || !isStudioSyncBackendConfigured()) return null;

  const cached = profileCacheByUid.get(userUid);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.profile;
  }

  try {
    if (!isCloudSqlConfigured() && isSupabaseStudioConfigured()) {
      const profile = await sbGetUserProfile(userUid);
      setCachedProfile(userUid, profile);
      return profile;
    }

    const rows = await withTransientDbRetry(
      () =>
        db
          .select({
            profile: userProfiles,
            userEmail: users.email,
            userDisplayName: users.displayName,
          })
          .from(userProfiles)
          .leftJoin(users, eq(userProfiles.userUid, users.uid))
          .where(eq(userProfiles.userUid, userUid))
          .limit(1),
      'getUserProfile'
    );

    const profile = rows[0]
      ? rowToCreatorProfile(rows[0].profile, {
          email: rows[0].userEmail,
          displayName: rows[0].userDisplayName,
        })
      : null;
    setCachedProfile(userUid, profile);
    return profile;
  } catch (error) {
    console.error('Database query failed in getUserProfile:', error);
    return null;
  }
}

export async function upsertUserProfile(
  userUid: string,
  rawPayload: unknown,
  userMeta?: { email?: string | null; displayName?: string | null }
): Promise<CreatorProfile> {
  if (!isCloudSqlConfigured() && isSupabaseStudioConfigured()) {
    try {
      const saved = await sbUpsertUserProfile(userUid, rawPayload, userMeta);
      setCachedProfile(userUid, saved);
      return saved;
    } catch (error) {
      console.error('Supabase studio upsert failed in upsertUserProfile:', error);
      throw new Error('Could not save creator profile to database. Please try again.', {
        cause: error,
      });
    }
  }

  const sanitized = sanitizeCreatorProfilePayload({
    ...(rawPayload && typeof rawPayload === 'object' ? (rawPayload as Record<string, unknown>) : {}),
    userUid,
    calibratedByUid: userUid,
    ...(userMeta?.email ? { calibratedByEmail: userMeta.email } : {}),
    ...(userMeta?.displayName ? { calibratedByName: userMeta.displayName } : {}),
  });
  const now = new Date();
  const onboardingCompletedAt = parseTimestamp(sanitized.onboardingCompletedAt);
  const onboardingSkippedAt = parseTimestamp(sanitized.onboardingSkippedAt);
  const tourCompletedAt = parseTimestamp(sanitized.tourCompletedAt);

  try {
    await withTransientDbRetry(
      () =>
        db
          .insert(userProfiles)
          .values({
            userUid,
            instagramHandle: sanitized.instagramHandle,
            instagramUrl: sanitized.instagramUrl,
            niche: sanitized.niche,
            nichePresetId: sanitized.nichePresetId,
            niches: sanitized.niches || [],
            occupationsSkills: sanitized.occupationsSkills || [],
            businessType: sanitized.businessType,
            businessModels: sanitized.businessModels || [],
            brandVoices: sanitized.brandVoices || sanitized.brandVoiceStyle.toneAttributes || [],
            primaryGrowthObjective: sanitized.primaryGrowthObjective,
            targetFollowersMilestone: sanitized.targetFollowersMilestone,
            weeklyCadence: sanitized.weeklyCadence,
            brandVoiceStyle: sanitized.brandVoiceStyle as unknown as Record<string, unknown>,
            currentBottleneck: sanitized.currentBottleneck,
            analyzedLinks: sanitized.analyzedLinks as unknown as Array<Record<string, unknown>>,
            viralVideos: (sanitized.viralVideos || []) as unknown as Array<Record<string, unknown>>,
            viralVideoInsights: (sanitized.viralVideoInsights || {}) as unknown as Record<string, unknown>,
            aiContext: sanitized.aiContext as unknown as Record<string, unknown>,
            onboardingCompletedAt,
            onboardingSkippedAt,
            tourCompletedAt,
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: userProfiles.userUid,
            set: {
              instagramHandle: sanitized.instagramHandle,
              instagramUrl: sanitized.instagramUrl,
              niche: sanitized.niche,
              nichePresetId: sanitized.nichePresetId,
              niches: sanitized.niches || [],
              occupationsSkills: sanitized.occupationsSkills || [],
              businessType: sanitized.businessType,
              businessModels: sanitized.businessModels || [],
              brandVoices: sanitized.brandVoices || sanitized.brandVoiceStyle.toneAttributes || [],
              primaryGrowthObjective: sanitized.primaryGrowthObjective,
              targetFollowersMilestone: sanitized.targetFollowersMilestone,
              weeklyCadence: sanitized.weeklyCadence,
              brandVoiceStyle: sanitized.brandVoiceStyle as unknown as Record<string, unknown>,
              currentBottleneck: sanitized.currentBottleneck,
              analyzedLinks: sanitized.analyzedLinks as unknown as Array<Record<string, unknown>>,
              viralVideos: (sanitized.viralVideos || []) as unknown as Array<Record<string, unknown>>,
              viralVideoInsights: (sanitized.viralVideoInsights || {}) as unknown as Record<string, unknown>,
              aiContext: sanitized.aiContext as unknown as Record<string, unknown>,
              onboardingCompletedAt,
              onboardingSkippedAt,
              tourCompletedAt,
              updatedAt: now,
            },
          }),
      'upsertUserProfile'
    );

    const saved: CreatorProfile = {
      ...sanitized,
      userUid,
      updatedAt: now.toISOString(),
    };

    setCachedProfile(userUid, saved);

    return saved;
  } catch (error) {
    console.error('Database upsert failed in upsertUserProfile:', error);
    throw new Error('Could not save creator profile to database. Please try again.', {
      cause: error,
    });
  }
}

export interface ResolvedCreatorAIContext {
  source: 'database' | 'header' | 'body' | 'none';
  userUid: string | null;
  profile?: CreatorProfile | null;
  aiContext: CompiledAIContext | null;
  voiceDna: VoiceDnaProfile | null;
  creatorMemory: CreatorMemoryStore | null;
  creatorMemoryPrefix: string;
  contextBlock: string;
  cacheKeyPart: string;
}

/**
 * Resolves the calibrated Creator AI Context for any backend Gemini route:
 * 1) Verified auth token -> loads persisted `user_profiles.ai_context` from Supabase / database
 * 2) Guest Preview / immediate client calibration -> decodes validated `X-Creator-Profile-Context` header
 * 3) Explicit `aiContext` / `creatorProfile` in request body as fallback
 */
export async function resolveUserAIContext(req: Request): Promise<ResolvedCreatorAIContext> {
  let verifiedUid: string | null = null;
  let profile: CreatorProfile | null = null;
  let aiContext: CompiledAIContext | null = null;
  let source: ResolvedCreatorAIContext['source'] = 'none';

  const authReq = req as AuthRequest;
  const preVerifiedUid =
    authReq.verifiedActor?.kind === 'supabase'
      ? authReq.verifiedActor.uid || authReq.verifiedActor.id
      : authReq.user?.uid || null;
  const isVerifiedGuest = authReq.verifiedActor?.kind === 'guest';

  if (preVerifiedUid) {
    verifiedUid = preVerifiedUid;
    try {
      const dbProfile = await getUserProfile(preVerifiedUid);
      if (dbProfile?.aiContext && dbProfile.aiContext.nicheLabel) {
        profile = dbProfile;
        aiContext = dbProfile.aiContext;
        source = 'database';
      }
    } catch {
      // Ignore profile read errors; fall through to header/body
    }
  } else if (!isVerifiedGuest) {
    const authHeader = req.header('authorization') || req.header('Authorization') || '';
    if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      if (token.length > 20) {
        try {
          const decoded = await verifySupabaseToken(token);
          verifiedUid = decoded.uid;
          const dbProfile = await getUserProfile(decoded.uid);
          if (dbProfile?.aiContext && dbProfile.aiContext.nicheLabel) {
            profile = dbProfile;
            aiContext = dbProfile.aiContext;
            source = 'database';
          }
        } catch {
          // Ignore invalid/expired token on non-auth-gated AI endpoints; fall through to header/body
        }
      }
    }
  }

  if (!aiContext) {
    const rawHeader =
      req.header(CREATOR_PROFILE_HEADER) || req.header(CREATOR_PROFILE_HEADER.toLowerCase());
    const decodedHeader = decodeCreatorContextHeader(rawHeader);
    if (decodedHeader) {
      aiContext = decodedHeader;
      source = 'header';
    }
  }

  if (!aiContext && req.body && typeof req.body === 'object') {
    const body = req.body as Record<string, unknown>;
    if (body.creatorProfile && typeof body.creatorProfile === 'object') {
      const sanitized = sanitizeCreatorProfilePayload(body.creatorProfile);
      profile = sanitized;
      aiContext = sanitized.aiContext;
      source = 'body';
    } else if (body.aiContext && typeof body.aiContext === 'object') {
      const sanitized = sanitizeCreatorProfilePayload({
        aiContext: body.aiContext,
        niche: (body.aiContext as Record<string, unknown>).nicheLabel,
        nichePresetId: (body.aiContext as Record<string, unknown>).nichePresetId,
        instagramHandle: (body.aiContext as Record<string, unknown>).creatorHandle,
      });
      profile = sanitized;
      aiContext = sanitized.aiContext;
      source = 'body';
    }
  }

  // Resolve active spoken Voice DNA (respects explicit OFF toggle via header or request body)
  const rawVoiceDisabledHeader =
    req.header(VOICE_DNA_DISABLED_HEADER) || req.header(VOICE_DNA_DISABLED_HEADER.toLowerCase());
  const bodyObj = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : null;
  const bodyVoiceRaw = bodyObj?.voiceDna;
  const explicitlyDisabled =
    rawVoiceDisabledHeader === '1' ||
    rawVoiceDisabledHeader === 'true' ||
    (bodyVoiceRaw &&
      typeof bodyVoiceRaw === 'object' &&
      (bodyVoiceRaw as Record<string, unknown>).enabled === false);

  let voiceDna: VoiceDnaProfile | null = null;
  if (!explicitlyDisabled) {
    const rawVoiceHeader =
      req.header(VOICE_DNA_HEADER) || req.header(VOICE_DNA_HEADER.toLowerCase());
    voiceDna =
      decodeVoiceDnaHeader(rawVoiceHeader) ||
      sanitizeVoiceDnaProfile(bodyVoiceRaw) ||
      sanitizeVoiceDnaProfile(profile?.voiceDna ?? aiContext?.voiceDna) ||
      null;
  }

  const voiceDnaBlock = buildVoiceDnaPrompt(voiceDna);
  const voiceCacheSig = buildVoiceDnaCacheSignature(voiceDna);

  // Resolve Creator Brain Memory (header > request body > synced profile)
  const rawMemoryHeader =
    req.header(CREATOR_MEMORY_HEADER) || req.header(CREATOR_MEMORY_HEADER.toLowerCase());
  const headerMemory = decodeCreatorMemoryHeader(rawMemoryHeader);
  const bodyMemoryRaw = bodyObj?.creatorMemory;
  const profileMemoryRaw = profile?.creatorMemory ?? aiContext?.creatorMemory;
  const creatorMemory: CreatorMemoryStore | null =
    headerMemory ||
    (bodyMemoryRaw && typeof bodyMemoryRaw === 'object'
      ? sanitizeCreatorMemoryStore(bodyMemoryRaw)
      : null) ||
    (profileMemoryRaw && typeof profileMemoryRaw === 'object'
      ? sanitizeCreatorMemoryStore(profileMemoryRaw)
      : null);
  const creatorMemoryPrefix = formatCreatorMemoryPrefixBlock(creatorMemory);
  const creatorMemorySig = buildCreatorMemoryCacheSignature(creatorMemory);

  if (!aiContext) {
    return {
      source: voiceDnaBlock || creatorMemoryPrefix ? 'header' : 'none',
      userUid: verifiedUid,
      profile: null,
      aiContext: null,
      voiceDna,
      creatorMemory,
      creatorMemoryPrefix,
      contextBlock: voiceDnaBlock,
      cacheKeyPart: voiceDnaBlock
        ? `uncalibrated|${voiceCacheSig}|${creatorMemorySig}`
        : `uncalibrated|${creatorMemorySig}`,
    };
  }

  const contextBlock = [buildGlobalCreatorContextBlock(aiContext, profile), voiceDnaBlock]
    .filter(Boolean)
    .join('\n\n');
  const cacheKeyPart = [
    aiContext.nichePresetId || 'custom',
    aiContext.nicheLabel.toLowerCase().slice(0, 40),
    (aiContext.occupationsSkills || []).join(',').toLowerCase().slice(0, 32),
    aiContext.creatorHandle.toLowerCase().slice(0, 32),
    aiContext.primaryGoalLabel.toLowerCase().slice(0, 24),
    aiContext.bottleneckLabel.toLowerCase().slice(0, 24),
    (aiContext.provenHooks || []).length > 0 ? 'viral' : 'std',
    voiceCacheSig,
    creatorMemorySig,
  ].join('|');

  return {
    source,
    userUid: verifiedUid,
    profile,
    aiContext,
    voiceDna,
    creatorMemory,
    creatorMemoryPrefix,
    contextBlock,
    cacheKeyPart,
  };
}
