import { BUILT_IN_STYLE_PROFILES, DEFAULT_STYLE_DNA } from '../data/referenceScripts';
import { StyleDNA } from '../types/script';

const BUILT_IN_STYLE_ID_SET = new Set(BUILT_IN_STYLE_PROFILES.map((profile) => profile.id));

const LEGACY_REMOVED_STYLE_IDS = new Set([
  'candid-storytelling-style',
  'bennett-looper-style',
]);

export function isBuiltInStyleId(styleId: string): boolean {
  return BUILT_IN_STYLE_ID_SET.has(styleId);
}

export function isLegacyRemovedStyleProfile(profile: StyleDNA | null | undefined): boolean {
  if (!profile) return true;
  if (LEGACY_REMOVED_STYLE_IDS.has(profile.id)) return true;
  const normalizedName = String(profile.name || '').trim().toLowerCase();
  if (normalizedName === 'candid storytelling style') return true;
  const normalizedSource = String(profile.sourceLabel || '').trim().toLowerCase();
  if (normalizedSource.includes('self-documentary storytelling blueprint')) return true;
  return false;
}

export function normalizeActiveStyleId(styleId: string | null | undefined): string {
  if (!styleId || LEGACY_REMOVED_STYLE_IDS.has(styleId)) {
    return DEFAULT_STYLE_DNA.id;
  }
  return styleId;
}

export function filterCustomStyleProfiles(loaded: StyleDNA[] | null | undefined): StyleDNA[] {
  if (!Array.isArray(loaded)) return [];
  const seen = new Set<string>(BUILT_IN_STYLE_ID_SET);
  const custom: StyleDNA[] = [];
  for (const profile of loaded) {
    if (!profile || !profile.id || seen.has(profile.id)) continue;
    if (isLegacyRemovedStyleProfile(profile)) continue;
    seen.add(profile.id);
    custom.push(profile);
  }
  return custom;
}

/**
 * Guarantees that the base Creator Core blueprint is always present and up to date
 * while migrating legacy removed presets (like Candid Storytelling Style) out of local/cloud state
 * and preserving all user-created custom script styles.
 */
export function ensureBuiltInStyleProfiles(loaded: StyleDNA[] | null | undefined): StyleDNA[] {
  return [...BUILT_IN_STYLE_PROFILES, ...filterCustomStyleProfiles(loaded)];
}
