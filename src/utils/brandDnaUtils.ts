import type { BrandProfile } from '../types/aiBoard.ts';
import type { CreatorProfile } from './onboardingUtils.ts';

export interface BrandIdentityProfile {
  brandName: string;
  positioning: string;
  visualVibe: string;
  targetAudience: string;
  coreOffers: string;
  toneOfVoice: string;
}

function clampField(value: unknown, maxLen: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLen) : '';
}

export function normalizeBrandIdentity(
  raw: unknown,
  fallbackProfile?: Partial<CreatorProfile> | null,
  fallbackBrand?: Partial<BrandProfile> | null
): BrandIdentityProfile {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};

  const fallbackName =
    clampField(fallbackBrand?.name, 100) ||
    (fallbackProfile?.instagramHandle ? fallbackProfile.instagramHandle.replace(/^@/, '') : '') ||
    'Creator Studio';

  const rawFallbackPositioning =
    clampField(fallbackBrand?.tagline, 280) ||
    clampField(fallbackProfile?.aiContext?.positioningStatement, 280);
  const fallbackPositioning = rawFallbackPositioning
    .replace(/^@creator\b\s*/i, 'Your brand ')
    .slice(0, 280);

  const fallbackVisualVibe =
    clampField(fallbackBrand?.visualStyle, 280) ||
    clampField(fallbackProfile?.aiContext?.visualFramingGuidance, 280);

  const fallbackAudience =
    clampField(fallbackProfile?.brandVoiceStyle?.targetAudience, 280) ||
    clampField(fallbackBrand?.targetAudience, 280);

  const fallbackOffers =
    clampField(fallbackProfile?.brandVoiceStyle?.coreOffer, 320) ||
    clampField(fallbackBrand?.coreOffer, 320);

  const fallbackTone =
    clampField(fallbackBrand?.voiceSummary, 280) ||
    (Array.isArray(fallbackProfile?.brandVoices) && fallbackProfile.brandVoices.length > 0
      ? fallbackProfile.brandVoices.join(', ').slice(0, 280)
      : '') ||
    clampField(fallbackProfile?.aiContext?.voiceDnaSummary, 280);

  return {
    brandName: clampField(obj.brandName, 100) || fallbackName,
    positioning: clampField(obj.positioning, 280) || fallbackPositioning,
    visualVibe: clampField(obj.visualVibe, 280) || fallbackVisualVibe,
    targetAudience: clampField(obj.targetAudience, 280) || fallbackAudience,
    coreOffers: clampField(obj.coreOffers, 320) || fallbackOffers,
    toneOfVoice: clampField(obj.toneOfVoice, 280) || fallbackTone,
  };
}

export function parseOffersList(coreOffers: string): string[] {
  return String(coreOffers || '')
    .split(/[\n,;]+/)
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 12);
}

export function syncBrandIdentityToBrandProfile(
  existingBrand: BrandProfile,
  identity: BrandIdentityProfile,
  nowIso = new Date().toISOString()
): BrandProfile {
  const clean = normalizeBrandIdentity(identity, null, existingBrand);
  const offers = parseOffersList(clean.coreOffers);
  return {
    ...existingBrand,
    name: clean.brandName || existingBrand.name,
    tagline: clean.positioning || existingBrand.tagline,
    visualStyle: clean.visualVibe || existingBrand.visualStyle,
    targetAudience: clean.targetAudience || existingBrand.targetAudience,
    coreOffer: offers.length > 0 ? offers.join(', ') : existingBrand.coreOffer,
    voiceSummary: clean.toneOfVoice || existingBrand.voiceSummary,
    updatedAt: nowIso,
  };
}

export function hasAnyBrandIdentityFields(
  identity: Partial<BrandIdentityProfile> | null | undefined
): boolean {
  if (!identity) return false;
  return Boolean(
    clampField(identity.brandName, 100) ||
      clampField(identity.positioning, 280) ||
      clampField(identity.visualVibe, 280) ||
      clampField(identity.targetAudience, 280) ||
      clampField(identity.coreOffers, 320) ||
      clampField(identity.toneOfVoice, 280)
  );
}

export function formatBrandDnaSystemBlock(
  creatorProfile?: Partial<CreatorProfile> | null,
  activeBrand?: Partial<BrandProfile> | null
): string {
  const explicit = (creatorProfile as { brandIdentity?: BrandIdentityProfile | null } | null | undefined)
    ?.brandIdentity;
  const resolved = normalizeBrandIdentity(explicit, creatorProfile, activeBrand);
  const lines = [
    resolved.brandName ? `Brand Name: ${resolved.brandName}` : '',
    resolved.positioning ? `Positioning: ${resolved.positioning}` : '',
    resolved.visualVibe ? `Visual / Creative Vibe: ${resolved.visualVibe}` : '',
    resolved.targetAudience ? `Target Audience: ${resolved.targetAudience}` : '',
    resolved.coreOffers ? `Core Offers / Products: ${resolved.coreOffers}` : '',
    resolved.toneOfVoice ? `Tone of Voice: ${resolved.toneOfVoice}` : '',
  ].filter(Boolean);

  if (lines.length === 0) return '';
  return ['=== BRAND IDENTITY & DNA ===', ...lines, '=== END BRAND IDENTITY & DNA ==='].join('\n');
}
