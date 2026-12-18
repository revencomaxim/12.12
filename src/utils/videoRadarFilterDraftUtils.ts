import type { ReelsFeedSortOption } from '../types/reelsFeed';
import { normalizeNicheKey } from '../types/reelsFeed';
import type { UniversalSearchScope } from './universalSearchUtils';
import type { VideoRadarScope } from './videoRadarFeedState';
import type { VideoRadarFormatFilter } from './videoRadarFormats';

export const DEFAULT_VIDEO_RADAR_MIN_VIEWS = '';

export const RADAR_SCOPE_OPTIONS: ReadonlyArray<{
  id: VideoRadarScope;
  label: string;
  testId: string;
}> = [
  { id: 'my_niche', label: 'My Niche', testId: 'videoradar-scope-my-niche' },
  {
    id: 'adjacent_craft',
    label: 'Creative Inspo',
    testId: 'videoradar-scope-adjacent-craft',
  },
];

export const POSTED_WITHIN_OPTIONS: ReadonlyArray<{ label: string; days: number | '' }> = [
  { label: 'Any time', days: '' },
  { label: 'Last 7 days', days: 7 },
  { label: 'Last 30 days', days: 30 },
  { label: 'Last 90 days', days: 90 },
  { label: 'Last 6 months', days: 180 },
  { label: 'Last year', days: 365 },
];

export const SORT_OPTIONS: ReadonlyArray<{ value: ReelsFeedSortOption; label: string }> = [
  { value: 'fresh_mix', label: 'Fresh Mix' },
  { value: 'views', label: 'Top Views' },
  { value: 'outlier_score', label: 'Highest Outlier' },
  { value: 'posted_at', label: 'Newest' },
  { value: 'engagement_rate', label: 'Engagement' },
];

export const UNIVERSAL_SEARCH_SCOPES: ReadonlyArray<{
  id: UniversalSearchScope;
  label: string;
}> = [
  { id: 'auto', label: 'Auto' },
  { id: 'topic', label: 'Topics & Brands' },
  { id: 'creator', label: 'Creators' },
  { id: 'hashtag', label: 'Hashtags' },
  { id: 'audio', label: 'Audio' },
];

export const QUALITY_VIEW_PILL_OPTIONS: ReadonlyArray<{
  label: string;
  value: string;
  numericValue: number;
}> = [
  { label: 'All', value: '', numericValue: 0 },
  { label: '10K+', value: '10000', numericValue: 10_000 },
  { label: '25K+', value: '25000', numericValue: 25_000 },
  { label: '100K+', value: '100000', numericValue: 100_000 },
  { label: '500K+', value: '500000', numericValue: 500_000 },
];

export interface VideoRadarFilterSnapshot {
  radarScope: VideoRadarScope;
  selectedFormat: VideoRadarFormatFilter;
  activeNicheLabel: string;
  minViews: string;
  sortBy: ReelsFeedSortOption;
  universalScope: UniversalSearchScope;
  keywordInput: string;
  postedWithinDays: number | '';
  minOutlier: string;
  maxOutlier: string;
  minEngagement: string;
  maxEngagement: string;
  maxViews: string;
  selectedChannels: string[];
}

export function createDefaultVideoRadarFilterSnapshot(
  canonicalProfileNiche: string
): VideoRadarFilterSnapshot {
  return {
    radarScope: 'my_niche',
    selectedFormat: 'all',
    activeNicheLabel: canonicalProfileNiche,
    minViews: DEFAULT_VIDEO_RADAR_MIN_VIEWS,
    sortBy: 'fresh_mix',
    universalScope: 'auto',
    keywordInput: '',
    postedWithinDays: '',
    minOutlier: '',
    maxOutlier: '',
    minEngagement: '',
    maxEngagement: '',
    maxViews: '',
    selectedChannels: [],
  };
}

function normalizeChannelList(channels: ReadonlyArray<string>): string[] {
  return Array.from(
    new Set(channels.map((c) => c.trim().toLowerCase()).filter(Boolean))
  ).sort();
}

export function areVideoRadarFiltersEqual(
  a: VideoRadarFilterSnapshot,
  b: VideoRadarFilterSnapshot
): boolean {
  if (a.radarScope !== b.radarScope) return false;
  if (a.selectedFormat !== b.selectedFormat) return false;
  if (normalizeNicheKey(a.activeNicheLabel) !== normalizeNicheKey(b.activeNicheLabel)) {
    return false;
  }
  if (a.minViews.trim() !== b.minViews.trim()) return false;
  if (a.sortBy !== b.sortBy) return false;
  if (a.universalScope !== b.universalScope) return false;
  if (a.keywordInput.trim() !== b.keywordInput.trim()) return false;
  if (a.postedWithinDays !== b.postedWithinDays) return false;
  if (a.minOutlier.trim() !== b.minOutlier.trim()) return false;
  if (a.maxOutlier.trim() !== b.maxOutlier.trim()) return false;
  if (a.minEngagement.trim() !== b.minEngagement.trim()) return false;
  if (a.maxEngagement.trim() !== b.maxEngagement.trim()) return false;
  if (a.maxViews.trim() !== b.maxViews.trim()) return false;

  const chA = normalizeChannelList(a.selectedChannels);
  const chB = normalizeChannelList(b.selectedChannels);
  if (chA.length !== chB.length) return false;
  for (let i = 0; i < chA.length; i++) {
    if (chA[i] !== chB[i]) return false;
  }
  return true;
}

export function countActiveVideoRadarFilters(
  snapshot: VideoRadarFilterSnapshot,
  canonicalProfileNiche: string,
  options?: { includeFormat?: boolean }
): number {
  let count = 0;
  if (snapshot.radarScope === 'adjacent_craft') count += 1;
  if (options?.includeFormat && snapshot.selectedFormat !== 'all') count += 1;
  if (
    snapshot.activeNicheLabel.trim() &&
    normalizeNicheKey(snapshot.activeNicheLabel) !== normalizeNicheKey(canonicalProfileNiche)
  ) {
    count += 1;
  }
  const parsedMinViews = Number(snapshot.minViews.trim());
  if (snapshot.minViews.trim() !== '' && Number.isFinite(parsedMinViews) && parsedMinViews > 0) {
    count += 1;
  }
  if (snapshot.universalScope !== 'auto') count += 1;
  if (snapshot.selectedChannels.length > 0) count += snapshot.selectedChannels.length;
  if (snapshot.minOutlier.trim() || snapshot.maxOutlier.trim()) count += 1;
  if (snapshot.maxViews.trim()) count += 1;
  if (snapshot.minEngagement.trim() || snapshot.maxEngagement.trim()) count += 1;
  if (snapshot.postedWithinDays !== '') count += 1;
  if (snapshot.keywordInput.trim()) count += 1;
  if (snapshot.sortBy !== 'fresh_mix') count += 1;
  return count;
}

export function hasNonDefaultVideoRadarFilters(
  snapshot: VideoRadarFilterSnapshot,
  canonicalProfileNiche: string
): boolean {
  return (
    countActiveVideoRadarFilters(snapshot, canonicalProfileNiche, {
      includeFormat: true,
    }) > 0
  );
}
