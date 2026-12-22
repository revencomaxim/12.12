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

/* ============================================================================
 * SPRINT UX-2 — ENDOWED-PROGRESS FIRST-REEL STRIP & DAY-1 MOMENTUM
 * ========================================================================== */

export const FIRST_SHOTLIST_VIEWED_KEY = 'ytm_first_shotlist_viewed_v1';
export const FIRST_REEL_PROGRESS_DISMISSED_KEY = 'ytm_first_reel_progress_dismissed_v1';
export const FIRST_REMIX_BEACON_DISMISSED_KEY = 'ytm_first_remix_beacon_dismissed_v1';

export interface FirstReelProgressStep {
  id: 'style' | 'remix' | 'shotlist' | 'track';
  label: string;
  completed: boolean;
}

export interface FirstReelProgressState {
  visible: boolean;
  completedCount: number;
  totalCount: 4;
  summaryLabel: string;
  steps: FirstReelProgressStep[];
}

export function computeFirstReelProgress(params: {
  onboardingCompleted: boolean;
  savedScriptsCount: number;
  hasShotList: boolean;
  hasTrackedReel: boolean;
  dismissed: boolean;
}): FirstReelProgressState {
  const steps: FirstReelProgressStep[] = [
    { id: 'style', label: 'Style matched', completed: Boolean(params.onboardingCompleted) },
    { id: 'remix', label: 'Remix 1 viral Reel', completed: params.savedScriptsCount > 0 },
    { id: 'shotlist', label: 'View Shot List', completed: Boolean(params.hasShotList) },
    { id: 'track', label: 'Track 1st Reel', completed: Boolean(params.hasTrackedReel) },
  ];
  const completedCount = steps.filter((s) => s.completed).length;
  const visible = !params.dismissed && completedCount < 4;
  return {
    visible,
    completedCount,
    totalCount: 4,
    summaryLabel: `First Reel: ${completedCount} of 4 done`,
    steps,
  };
}

function readStorageFlag(key: string, storage: StorageLike | null): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeStorageFlag(key: string, storage: StorageLike | null): void {
  if (!storage) return;
  try {
    storage.setItem(key, '1');
  } catch {
    // ignore storage errors
  }
}

const defaultStorage = (): StorageLike | null =>
  typeof window !== 'undefined' ? window.localStorage : null;

export function hasViewedFirstShotList(storage: StorageLike | null = defaultStorage()): boolean {
  return readStorageFlag(FIRST_SHOTLIST_VIEWED_KEY, storage);
}

export function markFirstShotListViewed(storage: StorageLike | null = defaultStorage()): void {
  writeStorageFlag(FIRST_SHOTLIST_VIEWED_KEY, storage);
}

export function isFirstReelProgressDismissed(storage: StorageLike | null = defaultStorage()): boolean {
  return readStorageFlag(FIRST_REEL_PROGRESS_DISMISSED_KEY, storage);
}

export function dismissFirstReelProgress(storage: StorageLike | null = defaultStorage()): void {
  writeStorageFlag(FIRST_REEL_PROGRESS_DISMISSED_KEY, storage);
}

export function isFirstRemixBeaconDismissed(storage: StorageLike | null = defaultStorage()): boolean {
  return readStorageFlag(FIRST_REMIX_BEACON_DISMISSED_KEY, storage);
}

export function dismissFirstRemixBeacon(storage: StorageLike | null = defaultStorage()): void {
  writeStorageFlag(FIRST_REMIX_BEACON_DISMISSED_KEY, storage);
}

export function buildDay1IdeaExampleChips(nicheLabel?: string | null): [string, string] {
  const clean = String(nicheLabel || '')
    .replace(/\s+/g, ' ')
    .trim();
  const usable =
    clean && clean.toLowerCase() !== 'general' && clean.toLowerCase() !== 'custom' && clean.length <= 36
      ? clean
      : '';
  if (usable) {
    return [
      `3 mistakes killing your ${usable} Reels`,
      `Why I stopped doing generic ${usable} tips`,
    ];
  }
  return [
    '3 mistakes killing retention in your first 3 seconds',
    'Why I stopped chasing trends and grew faster',
  ];
}
