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

function isPlaceholderHandle(value: string): boolean {
  const clean = value.replace(/^@+/, '').trim().toLowerCase();
  return !clean || clean === 'creator' || clean === 'handle' || clean === 'username';
}

/**
 * Replaces legacy literal `@creator` placeholders with the user's real handle,
 * brand name, or natural "This brand" phrasing, and repairs broken punctuation
 * like `". get clear results"` -> `". Get clear results"`.
 */
export function sanitizeCreatorPositioning(
  raw: unknown,
  options?: { handle?: string | null; brandName?: string | null; maxLen?: number }
): string {
  const maxLen = options?.maxLen ?? 280;
  if (typeof raw !== 'string') return '';
  let text = raw.replace(/\s+/g, ' ').trim();
  if (!text) return '';

  const rawHandle = typeof options?.handle === 'string' ? options.handle.trim() : '';
  const cleanHandle = !isPlaceholderHandle(rawHandle)
    ? `@${rawHandle.replace(/^@+/, '')}`
    : '';
  const rawBrand = typeof options?.brandName === 'string' ? options.brandName.trim() : '';
  const cleanBrand =
    rawBrand &&
    rawBrand.toLowerCase() !== 'creator studio' &&
    !isPlaceholderHandle(rawBrand)
      ? rawBrand
      : '';
  const subject = cleanHandle || cleanBrand || 'This brand';

  text = text.replace(/(^|[^\w])@creator\b/gi, (_match, prefix: string) => `${prefix}${subject}`);
  text = text
    .replace(/\s+([.,!?;:])/g, '$1')
    .replace(/\.{2,}/g, '.')
    .replace(/\.\s+(get\s+clear\s+results\b)/gi, ' $1')
    .replace(/([.!?]\s+)([a-z])/g, (_m, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`)
    .replace(/\s+/g, ' ')
    .trim();

  if (text && /^[a-z]/.test(text)) {
    text = text.charAt(0).toUpperCase() + text.slice(1);
  }

  return text.slice(0, maxLen).trim();
}

export function normalizeBrandIdentity(
  raw: unknown,
  fallbackProfile?: Partial<CreatorProfile> | null,
  fallbackBrand?: Partial<BrandProfile> | null
): BrandIdentityProfile {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};

  const rawHandle =
    clampField(fallbackProfile?.instagramHandle, 80) ||
    clampField(fallbackProfile?.aiContext?.creatorHandle, 80) ||
    clampField(fallbackBrand?.handle, 80);
  const safeHandle = !isPlaceholderHandle(rawHandle) ? rawHandle.replace(/^@+/, '') : '';

  const fallbackName =
    clampField(fallbackBrand?.name, 100) ||
    safeHandle ||
    'Creator Studio';

  const resolvedBrandName = clampField(obj.brandName, 100) || fallbackName;
  const positioningOpts = {
    handle: safeHandle,
    brandName: resolvedBrandName,
    maxLen: 280,
  };

  const rawFallbackPositioning =
    clampField(fallbackBrand?.tagline, 280) ||
    clampField(fallbackProfile?.aiContext?.positioningStatement, 280);
  const fallbackPositioning = sanitizeCreatorPositioning(rawFallbackPositioning, positioningOpts);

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

  const cleanExplicitPositioning = sanitizeCreatorPositioning(obj.positioning, positioningOpts);

  return {
    brandName: resolvedBrandName,
    positioning: cleanExplicitPositioning || fallbackPositioning,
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
