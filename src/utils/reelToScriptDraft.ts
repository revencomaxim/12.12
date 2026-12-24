import { translateFromActiveLanguage } from '../i18n/activeUiLanguageStore.ts';

/**
 * Strips any legacy hardcoded "& Growth Marketing" suffix from For You niche labels
 * and returns a neutral prompt when the user has not set a niche in Creator DNA yet.
 */
export function sanitizeForYouNicheSubtitle(rawNiche: string | null | undefined): string {
  const cleaned = String(rawNiche || '')
    .replace(/\s*&\s*growth\s+marketing\b/gi, '')
    .replace(/\bgrowth\s+marketing\s*&\s*/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) {
    return translateFromActiveLanguage(
      'explore:radar.generalTrendingSubtitle',
      undefined,
      'General Trending · Set your niche in Creator DNA'
    );
  }
  return cleaned;
}
