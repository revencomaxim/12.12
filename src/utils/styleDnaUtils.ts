import { BUILT_IN_STYLE_PROFILES } from '../data/referenceScripts';
import { StyleDNA } from '../types/script';

const BUILT_IN_STYLE_ID_SET = new Set([
  ...BUILT_IN_STYLE_PROFILES.map((p) => p.id),
  'bennett-looper-style',
]);

/**
 * Returns true if a StyleDNA profile ID belongs to a shipped built-in preset
 * (e.g. Days 20–30 Solo Cinematic Blueprint or Candid Storytelling Style).
 */
export function isBuiltInStyleId(id: string): boolean {
  return BUILT_IN_STYLE_ID_SET.has(id);
}

/**
 * Resolves any legacy preset ID to its current built-in StyleDNA ID.
 */
export function normalizeActiveStyleId(id: string): string {
  if (id === 'bennett-looper-style') {
    return 'candid-storytelling-style';
  }
  return id;
}

/**
 * Filters a list of StyleDNA profiles down to user-created / extracted custom profiles only,
 * deduplicating by ID while preserving order.
 */
export function filterCustomStyleProfiles(profiles: StyleDNA[]): StyleDNA[] {
  const seen = new Set<string>();
  const custom: StyleDNA[] = [];
  for (const profile of profiles) {
    if (!profile?.id || isBuiltInStyleId(profile.id) || seen.has(profile.id)) continue;
    seen.add(profile.id);
    custom.push(profile);
  }
  return custom;
}

/**
 * Ensures all built-in StyleDNA profiles are always present at the top of the Style DNA Manager
 * (even for returning users with older localStorage or Firestore profiles), followed by any
 * user-extracted custom profiles without duplicates.
 */
export function ensureBuiltInStyleProfiles(loaded: StyleDNA[]): StyleDNA[] {
  const custom = filterCustomStyleProfiles(Array.isArray(loaded) ? loaded : []);
  return [...BUILT_IN_STYLE_PROFILES, ...custom];
}
