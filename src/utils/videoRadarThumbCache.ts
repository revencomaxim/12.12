import {
  getSafeR2MediaUrl,
  getSafeStreamProxyUrl,
  type GlobalReelItem,
} from '../types/reelsFeed.ts';
import { getProxiedImageUrl } from './mediaProxy.ts';

const MAX_CACHE_ENTRIES = 600;

const resolvedThumbUrlMap = new Map<string, string>();
const loadedThumbUrlSet = new Set<string>();
const preloadedUrlSet = new Set<string>();
const failedThumbShortcodeSet = new Set<string>();

function trimSetIfNeeded<T>(set: Set<T>, max: number): void {
  while (set.size > max) {
    const oldest = set.values().next().value;
    if (oldest === undefined) break;
    set.delete(oldest);
  }
}

function setBoundedEntry(map: Map<string, string>, key: string, val: string): void {
  if (map.has(key)) map.delete(key);
  map.set(key, val);
  while (map.size > MAX_CACHE_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

export function clearVideoRadarThumbCacheForTests(): void {
  resolvedThumbUrlMap.clear();
  loadedThumbUrlSet.clear();
  preloadedUrlSet.clear();
  failedThumbShortcodeSet.clear();
}

export function getResolvedRadarThumbUrl(shortcode: string): string | null {
  return resolvedThumbUrlMap.get(shortcode) ?? null;
}

export function isRadarThumbUrlLoaded(url: string | null | undefined): boolean {
  if (!url) return false;
  return loadedThumbUrlSet.has(url);
}

export function recordLoadedRadarThumbUrl(shortcode: string, url: string): void {
  if (!shortcode || !url) return;
  failedThumbShortcodeSet.delete(shortcode);
  setBoundedEntry(resolvedThumbUrlMap, shortcode, url);
  loadedThumbUrlSet.add(url);
  trimSetIfNeeded(loadedThumbUrlSet, MAX_CACHE_ENTRIES);
}

export function recordFailedRadarThumbShortcode(shortcode: string): void {
  if (!shortcode) return;
  failedThumbShortcodeSet.add(shortcode);
  trimSetIfNeeded(failedThumbShortcodeSet, MAX_CACHE_ENTRIES);
}

export interface VideoRadarThumbPlan {
  directR2Thumb: string | null;
  proxyThumbUrl: string;
  primaryThumbUrl: string;
  fallbackThumbUrl: string | null;
}

export function resolveVideoRadarThumbPlan(
  reel: Pick<GlobalReelItem, 'shortcode' | 'thumb_r2_url' | 'thumb_proxy_url'>
): VideoRadarThumbPlan {
  const encoded = encodeURIComponent(reel.shortcode);
  const directR2Thumb = getSafeR2MediaUrl(reel.thumb_r2_url);
  const baseThumbRoute = `/api/reels/${encoded}/thumb`;
  const proxyThumbUrl = getSafeStreamProxyUrl(reel.thumb_proxy_url) || baseThumbRoute;
  const primaryThumbUrl =
    directR2Thumb ||
    proxyThumbUrl ||
    getProxiedImageUrl(reel.thumb_r2_url) ||
    baseThumbRoute;

  // Only fall back to the proxy route when a direct R2 URL failed.
  // GET /api/reels/:shortcode/thumb already performs an automatic forceFresh pass server-side,
  // so retrying `?fresh=1` from the browser only duplicates 404 requests.
  let fallbackThumbUrl: string | null = null;
  if (directR2Thumb && proxyThumbUrl && proxyThumbUrl !== directR2Thumb) {
    fallbackThumbUrl = proxyThumbUrl;
  }

  return {
    directR2Thumb,
    proxyThumbUrl,
    primaryThumbUrl,
    fallbackThumbUrl,
  };
}

export interface CardThumbInitialState {
  thumbLoaded: boolean;
  usedProxyFallback: boolean;
  thumbFailed: boolean;
}

export function resolveInitialCardThumbState(params: {
  shortcode: string;
  primaryThumbUrl: string;
  fallbackThumbUrl: string | null;
  thumbRetryVersion: number;
}): CardThumbInitialState {
  if (params.thumbRetryVersion > 0) {
    failedThumbShortcodeSet.delete(params.shortcode);
    return { thumbLoaded: false, usedProxyFallback: false, thumbFailed: false };
  }
  if (failedThumbShortcodeSet.has(params.shortcode)) {
    return { thumbLoaded: false, usedProxyFallback: false, thumbFailed: true };
  }
  const cachedUrl = resolvedThumbUrlMap.get(params.shortcode);
  if (cachedUrl && loadedThumbUrlSet.has(cachedUrl)) {
    if (cachedUrl === params.primaryThumbUrl) {
      return { thumbLoaded: true, usedProxyFallback: false, thumbFailed: false };
    }
    if (params.fallbackThumbUrl && cachedUrl === params.fallbackThumbUrl) {
      return { thumbLoaded: true, usedProxyFallback: true, thumbFailed: false };
    }
  }
  if (loadedThumbUrlSet.has(params.primaryThumbUrl)) {
    return { thumbLoaded: true, usedProxyFallback: false, thumbFailed: false };
  }
  return { thumbLoaded: false, usedProxyFallback: false, thumbFailed: false };
}

export function computeThumbErrorTransition(params: {
  usedProxyFallback: boolean;
  fallbackThumbUrl: string | null;
  primaryThumbUrl: string;
}): { nextUsedProxyFallback: boolean; nextThumbLoaded: boolean; nextThumbFailed: boolean } {
  if (
    !params.usedProxyFallback &&
    params.fallbackThumbUrl &&
    params.fallbackThumbUrl !== params.primaryThumbUrl
  ) {
    return {
      nextUsedProxyFallback: true,
      nextThumbLoaded: false,
      nextThumbFailed: false,
    };
  }
  return {
    nextUsedProxyFallback: params.usedProxyFallback,
    nextThumbLoaded: false,
    nextThumbFailed: true,
  };
}

export function extractFallbackHookExcerpt(
  reel: Pick<GlobalReelItem, 'title' | 'caption' | 'creator_handle'>
): string {
  const candidates = [reel.title, reel.caption];
  for (const raw of candidates) {
    if (typeof raw !== 'string') continue;
    const cleaned = raw
      .replace(/#[A-Za-z0-9_]+/g, ' ')
      .replace(/https?:\/\/\S+/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned.length >= 6) {
      return cleaned.length > 110 ? `${cleaned.slice(0, 107).trimEnd()}…` : cleaned;
    }
  }
  return `@${reel.creator_handle || 'creator'} Reel`;
}

export function preloadUpcomingRadarThumbnails(
  reels: ReadonlyArray<Pick<GlobalReelItem, 'shortcode' | 'thumb_r2_url' | 'thumb_proxy_url'>>,
  startIndex: number,
  count = 4
): string[] {
  if (typeof window === 'undefined' || typeof Image === 'undefined') return [];
  if (!Array.isArray(reels) || reels.length === 0 || count <= 0) return [];

  const safeStart = Math.max(0, startIndex);
  const slice = reels.slice(safeStart, safeStart + count);
  const started: string[] = [];

  for (const reel of slice) {
    const plan = resolveVideoRadarThumbPlan(reel);
    const url = plan.primaryThumbUrl;
    if (!url || loadedThumbUrlSet.has(url) || preloadedUrlSet.has(url)) continue;
    preloadedUrlSet.add(url);
    trimSetIfNeeded(preloadedUrlSet, MAX_CACHE_ENTRIES);
    started.push(url);

    const img = new Image();
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      recordLoadedRadarThumbUrl(reel.shortcode, url);
    };
    img.src = url;
  }

  return started;
}
