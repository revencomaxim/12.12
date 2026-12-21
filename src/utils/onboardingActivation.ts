import type { VideoRadarFormatFilter, VideoRadarFormatId } from './videoRadarFormats';

export const FIRST_WIN_BANNER_DISMISSED_KEY = 'ytm_first_win_activation_banner_dismissed_v1';

export const FIRST_WIN_ACTIVATION_BANNER_COPY =
  'Step 1 of 1 — Pick any viral outlier below and click Adapt Script (5 cr from your 30 free credits).';

export const FIRST_OUTPUT_READY_TOAST_MESSAGE =
  'First output ready — switch between Shoot / On-Set and Teleprompter / Cue Sheet anytime';

export interface OnboardingFormatQuickPickOption {
  id: VideoRadarFormatId;
  label: string;
  shortDesc: string;
}

export const ONBOARDING_FORMAT_QUICK_PICKS: readonly OnboardingFormatQuickPickOption[] = [
  {
    id: 'talking_head',
    label: 'Talking Head',
    shortDesc: 'Direct-to-camera script + teleprompter',
  },
  {
    id: 'cinematic_broll',
    label: 'Cinematic B-Roll',
    shortDesc: 'Visual shot list & beat-by-beat framing',
  },
  {
    id: 'voiceover_broll',
    label: 'VO + B-Roll',
    shortDesc: 'Narrated voiceover paired with visual scenes',
  },
  {
    id: 'skit_character',
    label: 'Skits',
    shortDesc: 'Character dialogue & cue cards',
  },
] as const;

export interface PostOnboardingDestination {
  section: 'discover';
  subTab: 'videoradar';
  nicheQuery: string | null;
  preferredFormat: VideoRadarFormatFilter;
  seedStarterSevenDayScripts: false;
}

const VALID_ONBOARDING_FORMAT_IDS = new Set<VideoRadarFormatId>([
  'talking_head',
  'cinematic_broll',
  'voiceover_broll',
  'storytelling_minidoc',
  'tutorial_breakdown',
  'pov_day_in_life',
  'split_screen_comparison',
  'street_interview',
  'listicle_tips',
  'skit_character',
  'before_after',
]);

export function normalizePreferredOnboardingFormat(
  raw?: string | null
): VideoRadarFormatFilter {
  const clean = String(raw || '').trim().toLowerCase() as VideoRadarFormatId;
  if (clean && VALID_ONBOARDING_FORMAT_IDS.has(clean)) {
    return clean;
  }
  return 'all';
}

/**
 * Resolves the post-onboarding destination for BOTH "Complete Onboarding" and "Skip for now".
 * Always routes straight to VideoRadar (never the legacy 7-day calendar Shoot Board)
 * and never injects hardcoded 7-day starter scripts/tasks.
 */
export function resolvePostOnboardingDestination(params?: {
  primaryNiche?: string | null;
  preferredFormat?: string | null;
  detectedFormats?: string[] | null;
}): PostOnboardingDestination {
  const niche = String(params?.primaryNiche || '').trim() || null;
  const directFormat = normalizePreferredOnboardingFormat(params?.preferredFormat);
  let resolvedFormat: VideoRadarFormatFilter = directFormat;

  if (resolvedFormat === 'all' && Array.isArray(params?.detectedFormats)) {
    for (const candidate of params.detectedFormats) {
      const normalized = normalizePreferredOnboardingFormat(candidate);
      if (normalized !== 'all') {
        resolvedFormat = normalized;
        break;
      }
    }
  }

  return {
    section: 'discover',
    subTab: 'videoradar',
    nicheQuery: niche,
    preferredFormat: resolvedFormat,
    seedStarterSevenDayScripts: false,
  };
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export function isFirstWinActivationBannerDismissed(
  storage: StorageLike | null = typeof window !== 'undefined' ? window.localStorage : null
): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(FIRST_WIN_BANNER_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function dismissFirstWinActivationBanner(
  storage: StorageLike | null = typeof window !== 'undefined' ? window.localStorage : null
): void {
  if (!storage) return;
  try {
    storage.setItem(FIRST_WIN_BANNER_DISMISSED_KEY, '1');
  } catch {
    // ignore storage write errors
  }
}

/**
 * First-Win Activation Banner shows at the top of VideoRadar ONLY when:
 * 1. The user has 0 generated scripts (active + archived === 0), AND
 * 2. They have not manually dismissed or auto-dismissed it after their first Express Adapt.
 */
export function shouldShowFirstWinActivationBanner(params: {
  totalGeneratedScriptsCount: number;
  dismissed: boolean;
}): boolean {
  if (params.dismissed) return false;
  return params.totalGeneratedScriptsCount <= 0;
}
