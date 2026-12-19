import type { SupabaseClient } from '@supabase/supabase-js';
import { getUserProfile } from '../db/userProfilesRepo.ts';
import { getSupabaseAdminClient } from './reelsDatabaseService.ts';
import type { CreatorProfile } from '../utils/onboardingUtils.ts';
import { normalizeBrandIdentity, type BrandIdentityProfile } from '../utils/brandDnaUtils.ts';

export interface ResolvedBrandDnaEnvelope {
  brandName: string;
  handle: string;
  niche: string;
  corePillars: string[];
  voiceAndPerspective: string;
  targetAudience: string;
  offersAndProducts: string;
  negativeFilter: string;
  source: 'supabase' | 'cloudsql' | 'request' | 'default';
  promptBlock: string;
}

export interface BuildDnaEnvelopeOptions {
  profileId?: string | null;
  fallbackCreatorProfile?: CreatorProfile | null;
  fallbackBrandDna?: Partial<BrandIdentityProfile> & {
    corePillars?: string[] | string;
    negativeFilter?: string;
    niche?: string;
    handle?: string;
  } | null;
  supabase?: SupabaseClient | null;
  loadCloudSqlProfile?: (userId: string) => Promise<CreatorProfile | null>;
}

const DNA_CACHE_TTL_MS = 45_000;
const dnaEnvelopeCache = new Map<
  string,
  { envelope: ResolvedBrandDnaEnvelope; expiresAt: number }
>();

function buildDnaCacheKey(userId: string, profileId?: string | null): string {
  const cleanUid = String(userId || '').trim();
  const cleanPid = String(profileId || '').trim() || 'profile-primary';
  return `${cleanUid}::${cleanPid}`;
}

export function invalidateDnaEnvelopeCache(userId?: string, profileId?: string | null): void {
  const cleanUid = String(userId || '').trim();
  if (!cleanUid) {
    dnaEnvelopeCache.clear();
    return;
  }
  if (profileId) {
    dnaEnvelopeCache.delete(buildDnaCacheKey(cleanUid, profileId));
    return;
  }
  const prefix = `${cleanUid}::`;
  for (const key of dnaEnvelopeCache.keys()) {
    if (key.startsWith(prefix)) {
      dnaEnvelopeCache.delete(key);
    }
  }
}

function normalizeStringList(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .map((item) => String(item || '').trim())
      .filter(Boolean)
      .slice(0, 8);
  }
  if (typeof raw === 'string' && raw.trim()) {
    return raw
      .split(/[,;\n|]+/)
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 8);
  }
  return [];
}

function cleanField(raw: unknown, maxLen: number = 280): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

/**
 * Pure formatter that compiles a normalized Brand DNA record into the global
 * TIER 3 Brand DNA Guardrail prompt block ("The Immune System").
 */
export function formatDnaEnvelopeBlock(dna: Omit<ResolvedBrandDnaEnvelope, 'promptBlock'>): string {
  const hasMeaningfulDna = Boolean(
    dna.niche ||
      dna.corePillars.length > 0 ||
      dna.voiceAndPerspective ||
      dna.targetAudience ||
      dna.offersAndProducts ||
      dna.negativeFilter ||
      (dna.brandName && dna.brandName !== 'Creator Studio')
  );

  const lines: string[] = [
    'TIER 3 — GLOBAL BRAND DNA ENVELOPE (THE IMMUNE SYSTEM — ZERO DRIFT GUARDRAIL):',
  ];

  if (dna.brandName || dna.handle) {
    lines.push(
      `- Brand / Creator: ${[dna.brandName, dna.handle].filter(Boolean).join(' · ')}`
    );
  }
  if (dna.niche) {
    lines.push(`- Core Niche & Creative World: ${dna.niche}`);
  }
  if (dna.corePillars.length > 0) {
    lines.push(`- Core Content Pillars: ${dna.corePillars.join(' | ')}`);
  }
  if (dna.voiceAndPerspective) {
    lines.push(`- Voice & Perspective: ${dna.voiceAndPerspective}`);
  }
  if (dna.targetAudience) {
    lines.push(`- Target Audience: ${dna.targetAudience}`);
  }
  if (dna.offersAndProducts) {
    lines.push(`- Core Offers / Products: ${dna.offersAndProducts}`);
  }
  if (dna.negativeFilter) {
    lines.push(`- Strict Negative Filter (NEVER use): ${dna.negativeFilter}`);
  }

  if (!hasMeaningfulDna) {
    lines.push(
      '- Active Profile: Short-form creator workspace (preserve user voice, specific subject matter, and practical creator framing).'
    );
  }

  lines.push(
    '- HARD ANTI-DRIFT RULE: Lock all examples, hooks, analogies, visual cues, and framing strictly inside this creator’s core creative world. NEVER invent unrelated industry clichés (e.g., generic dropshipping, crypto, real-estate, or corporate SaaS tropes) unless the user explicitly asks to translate an outside reference into their niche—in which case keep ONLY the pacing/structural skeleton and adapt 100% of the subject matter to this Brand DNA.',
    '- CONTEXT PRIORITY ORDER: TIER 1 (Current Chat Instruction) > TIER 2 (Explicitly Linked @ Assets & Selected Board Cards) > TIER 3 (This Brand DNA Envelope).'
  );

  return lines.join('\n');
}

async function fetchSupabaseProfileDna(
  supabase: SupabaseClient,
  userId: string
): Promise<Record<string, unknown> | null> {
  if (!userId) return null;

  // Query common profile / brand DNA tables in parallel without failing if unprovisioned
  const candidates: Array<{ table: string; idCol: string }> = [
    { table: 'user_profiles', idCol: 'user_id' },
    { table: 'user_profiles', idCol: 'user_uid' },
    { table: 'brand_profiles', idCol: 'user_id' },
    { table: 'user_radar_profiles', idCol: 'user_id' },
    { table: 'profiles', idCol: 'id' },
  ];

  const results = await Promise.all(
    candidates.map(async (candidate) => {
      try {
        const { data, error } = await supabase
          .from(candidate.table)
          .select('*')
          .eq(candidate.idCol, userId)
          .limit(1)
          .maybeSingle();
        if (!error && data && typeof data === 'object') {
          return data as Record<string, unknown>;
        }
      } catch {
        // Ignore missing table / column silently
      }
      return null;
    })
  );

  const merged: Record<string, unknown> = {};
  let foundAny = false;
  for (const data of results) {
    if (!data) continue;
    foundAny = true;
    for (const [k, v] of Object.entries(data)) {
      if (merged[k] === undefined || merged[k] === null || merged[k] === '') {
        merged[k] = v;
      }
    }
  }

  return foundAny ? merged : null;
}

/**
 * Shared server-side helper ("The Immune System"):
 * Loads the user's saved Profile & Brand DNA from Supabase (or PostgreSQL / request fallback),
 * caches briefly per (userId, profileId), and returns the exact TIER 3 Anti-Drift Brand DNA Envelope.
 */
export async function buildDnaEnvelope(
  userId: string | null | undefined,
  options?: BuildDnaEnvelopeOptions
): Promise<ResolvedBrandDnaEnvelope> {
  const cleanUserId = String(userId || '').trim();
  const cacheKey = cleanUserId ? buildDnaCacheKey(cleanUserId, options?.profileId) : '';
  const hasExplicitOverride = Boolean(
    options?.fallbackBrandDna || options?.fallbackCreatorProfile
  );

  if (cacheKey && !hasExplicitOverride) {
    const cached = dnaEnvelopeCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.envelope;
    }
  }

  const supabase =
    options?.supabase !== undefined ? options.supabase : getSupabaseAdminClient();
  const cloudSqlLoader = options?.loadCloudSqlProfile ?? getUserProfile;

  let sbRow: Record<string, unknown> | null = null;
  let sqlProfile: CreatorProfile | null = null;

  if (cleanUserId) {
    const [sbResult, sqlResult] = await Promise.all([
      supabase ? fetchSupabaseProfileDna(supabase, cleanUserId).catch(() => null) : Promise.resolve(null),
      cloudSqlLoader(cleanUserId).catch(() => null),
    ]);
    sbRow = sbResult;
    sqlProfile = sqlResult;
  }

  const reqCreator = options?.fallbackCreatorProfile ?? null;
  const reqBrandRaw = options?.fallbackBrandDna ?? null;
  const normalizedReqBrand = reqBrandRaw ? normalizeBrandIdentity(reqBrandRaw) : null;

  const effectiveProfile = sqlProfile || reqCreator;
  const sbBrandDna =
    sbRow?.brand_dna && typeof sbRow.brand_dna === 'object'
      ? (sbRow.brand_dna as Record<string, unknown>)
      : sbRow?.ai_context && typeof sbRow.ai_context === 'object'
        ? (sbRow.ai_context as Record<string, unknown>)
        : null;

  const source: ResolvedBrandDnaEnvelope['source'] = sbRow
    ? 'supabase'
    : sqlProfile
      ? 'cloudsql'
      : reqCreator || reqBrandRaw
        ? 'request'
        : 'default';

  const brandName =
    cleanField(sbRow?.brand_name) ||
    cleanField(sbBrandDna?.brandName) ||
    cleanField(normalizedReqBrand?.brandName) ||
    cleanField(effectiveProfile?.instagramHandle) ||
    'Creator Studio';

  const handle =
    cleanField(sbRow?.instagram_handle) ||
    cleanField(sbBrandDna?.creatorHandle) ||
    cleanField(reqBrandRaw?.handle) ||
    cleanField(effectiveProfile?.instagramHandle) ||
    '';

  const niche =
    cleanField(sbRow?.niche) ||
    cleanField(sbRow?.niche_label) ||
    cleanField(sbBrandDna?.nicheLabel) ||
    cleanField(sbBrandDna?.positioning) ||
    cleanField(reqBrandRaw?.niche) ||
    cleanField(normalizedReqBrand?.positioning) ||
    cleanField(effectiveProfile?.aiContext?.nicheLabel) ||
    cleanField(effectiveProfile?.niche) ||
    '';

  const corePillars = Array.from(
    new Set([
      ...normalizeStringList(
        sbRow?.core_pillars ?? sbBrandDna?.corePillars ?? sbRow?.interest_tags ?? sbRow?.niches
      ),
      ...normalizeStringList(reqBrandRaw?.corePillars),
      ...normalizeStringList(effectiveProfile?.niches),
      ...normalizeStringList(effectiveProfile?.occupationsSkills),
    ])
  ).slice(0, 6);

  const voiceAndPerspective =
    cleanField(sbRow?.tone_of_voice) ||
    cleanField(sbRow?.voice_dna_summary) ||
    cleanField(sbRow?.voice_summary) ||
    cleanField(sbBrandDna?.toneOfVoice) ||
    cleanField(sbBrandDna?.voiceDnaSummary) ||
    cleanField(normalizedReqBrand?.toneOfVoice) ||
    cleanField(effectiveProfile?.aiContext?.voiceDnaSummary) ||
    (Array.isArray(effectiveProfile?.brandVoices) && effectiveProfile.brandVoices.length > 0
      ? effectiveProfile.brandVoices.join(', ')
      : '');

  const targetAudience =
    cleanField(sbRow?.target_audience) ||
    cleanField(sbBrandDna?.targetAudience) ||
    cleanField(normalizedReqBrand?.targetAudience) ||
    cleanField(effectiveProfile?.aiContext?.businessTypeLabel) ||
    '';

  const offersAndProducts =
    cleanField(sbRow?.core_offers) ||
    cleanField(sbRow?.offers) ||
    cleanField(sbBrandDna?.coreOffers) ||
    cleanField(normalizedReqBrand?.coreOffers) ||
    (Array.isArray(effectiveProfile?.businessModels) && effectiveProfile.businessModels.length > 0
      ? effectiveProfile.businessModels.join(', ')
      : cleanField(effectiveProfile?.businessType));

  const negativeFilter =
    cleanField(sbRow?.negative_filter) ||
    cleanField(sbBrandDna?.negativeFilter) ||
    cleanField(reqBrandRaw?.negativeFilter) ||
    (effectiveProfile?.aiContext?.creatorMemory?.avoidList?.length
      ? effectiveProfile.aiContext.creatorMemory.avoidList
          .map((item) => item.text)
          .filter(Boolean)
          .slice(0, 5)
          .join('; ')
      : '');

  const baseEnvelope = {
    brandName,
    handle,
    niche,
    corePillars,
    voiceAndPerspective,
    targetAudience,
    offersAndProducts,
    negativeFilter,
    source,
  };

  const envelope: ResolvedBrandDnaEnvelope = {
    ...baseEnvelope,
    promptBlock: formatDnaEnvelopeBlock(baseEnvelope),
  };

  if (cacheKey && !hasExplicitOverride) {
    dnaEnvelopeCache.set(cacheKey, {
      envelope,
      expiresAt: Date.now() + DNA_CACHE_TTL_MS,
    });
  }

  return envelope;
}
