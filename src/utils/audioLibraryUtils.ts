export type AudioLibrarySortMode = 'dna' | 'trending' | 'most_used' | 'newest' | 'saved';

export type AudioTrackSource = 'instagram' | 'catalog';

export interface GlobalAudioTrackRow {
  audio_id: string;
  title: string;
  artist: string;
  is_original: boolean;
  duration_ms: number | null;
  cover_url: string | null;
  audio_stream_url: string | null;
  r2_audio_url?: string | null;
  sample_reel_shortcode?: string | null;
  usage_count: number;
  avg_reel_views: number | null;
  search_tags: string[];
  is_trending?: boolean;
  last_refreshed_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  is_saved?: boolean;
  source?: AudioTrackSource;
  merged_audio_ids?: string[];
  unique_creators?: number;
  /** Real global Instagram usage count when exposed by ScrapeCreators payload (runtime-enriched, never breaks DB schema) */
  global_usage_count?: number | null;
  global_usage_label?: string | null;
  /** Instagram highlight start time in milliseconds when provided in clips_metadata */
  highlight_start_ms?: number | null;
  /** Concise DNA Fit pill attached by Creator DNA AI Music Discovery */
  dna_fit_reason?: string | null;
  /** Server-tracked community Most Downloaded clip range hotspot */
  most_downloaded_segment?: { startSec: number; endSec: number; count: number } | null;
}

export interface ExtractedAudioCandidate {
  audio_id: string;
  title: string;
  artist: string;
  is_original: boolean;
  duration_ms: number | null;
  cover_url: string | null;
  audio_stream_url: string | null;
  sample_reel_shortcode: string | null;
  reel_views: number | null;
  global_usage_count?: number | null;
  global_usage_label?: string | null;
  highlight_start_ms?: number | null;
}

function pickString(...candidates: unknown[]): string {
  for (const candidate of candidates) {
    if (typeof candidate === 'string') {
      const trimmed = candidate.trim();
      if (trimmed) return trimmed;
    } else if (typeof candidate === 'number' && Number.isFinite(candidate)) {
      return String(candidate);
    }
  }
  return '';
}

function cleanHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function positiveIntOrNull(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(num);
}

/**
 * Parses raw numeric or formatted Instagram global audio usage counts
 * (e.g. `48200`, `"48.2K"`, `"1.4M reels"`, `"12,450"`).
 */
export function parseCompactUsageCount(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : null;
  }
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/,/g, '');
  if (!cleaned) return null;

  const match = cleaned.match(/^(\d+(?:\.\d+)?)\s*([KMB])?(?:\b|\s|$)/i);
  if (!match) {
    const innerMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*([KMB])\b/i);
    if (!innerMatch) return null;
    const base = Number(innerMatch[1]);
    if (!Number.isFinite(base) || base <= 0) return null;
    const suffix = innerMatch[2].toUpperCase();
    const mult = suffix === 'B' ? 1_000_000_000 : suffix === 'M' ? 1_000_000 : 1_000;
    return Math.round(base * mult);
  }

  const base = Number(match[1]);
  if (!Number.isFinite(base) || base <= 0) return null;
  const suffix = (match[2] || '').toUpperCase();
  const mult =
    suffix === 'B' ? 1_000_000_000 : suffix === 'M' ? 1_000_000 : suffix === 'K' ? 1_000 : 1;
  return Math.round(base * mult);
}

export function formatCompactUsageNumber(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return '0';
  if (count >= 1_000_000_000) return `${(count / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}B`;
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return Math.round(count).toLocaleString();
}

function extractHighlightStartMs(...candidates: unknown[]): number | null {
  for (const candidate of candidates) {
    if (Array.isArray(candidate) && candidate.length > 0) {
      const first = Number(candidate[0]);
      if (Number.isFinite(first) && first >= 0) return Math.round(first);
    } else if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate >= 0) {
      return Math.round(candidate);
    } else if (typeof candidate === 'string' && candidate.trim()) {
      const parsed = Number(candidate.trim());
      if (Number.isFinite(parsed) && parsed >= 0) return Math.round(parsed);
    }
  }
  return null;
}

function extractGlobalUsageMeta(
  ...containers: Array<Record<string, unknown> | null | undefined>
): { global_usage_count: number | null; global_usage_label: string | null } {
  let bestCount: number | null = null;
  let bestLabel: string | null = null;

  for (const c of containers) {
    if (!c || typeof c !== 'object') continue;
    const rawCountFields = [
      c.clips_count,
      c.media_count,
      c.use_count,
      c.reels_count,
      c.video_count,
      c.formatted_clips_media_count,
      c.formatted_media_count,
    ];
    for (const field of rawCountFields) {
      const parsed = parseCompactUsageCount(field);
      if (parsed !== null && (bestCount === null || parsed > bestCount)) {
        bestCount = parsed;
        bestLabel = `${formatCompactUsageNumber(parsed)} IG Reels`;
      }
    }
  }

  return { global_usage_count: bestCount, global_usage_label: bestLabel };
}

/**
 * Formats clean usage copy for a Sounds Library card:
 * - Real verified global IG count when available (`"48.2K IG Reels"`)
 * - Clean catalog duration label for iTunes catalog matches (`"Catalog Preview · 0:30"`)
 * - Empty string when no verified global count exists (never shows `"1 tracked Reel"` clutter)
 */
export function formatTrackUsageDisplay(
  track: Pick<
    GlobalAudioTrackRow,
    'audio_id' | 'source' | 'usage_count' | 'global_usage_count' | 'global_usage_label' | 'duration_ms'
  >
): string {
  if (
    typeof track.global_usage_count === 'number' &&
    Number.isFinite(track.global_usage_count) &&
    track.global_usage_count > 0
  ) {
    return `${formatCompactUsageNumber(track.global_usage_count)} IG Reels`;
  }
  if (track.global_usage_label && track.global_usage_label.trim()) {
    return track.global_usage_label.trim();
  }
  const source = getAudioTrackSource(track);
  if (source === 'catalog') {
    if (track.duration_ms && Number.isFinite(track.duration_ms) && track.duration_ms > 0) {
      const sec = Math.min(30, Math.max(1, Math.round(track.duration_ms / 1000)));
      return `Catalog Preview · 0:${sec.toString().padStart(2, '0')}`;
    }
    return 'Catalog Preview · 0:30';
  }
  return '';
}

export function sanitizeAudioId(raw: unknown): string | null {
  const str = pickString(raw).replace(/[^A-Za-z0-9._:-]/g, '').slice(0, 128);
  return str.length >= 2 ? str : null;
}

function cleanShortcode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const fromUrl = trimmed.match(/instagram\.com\/(?:[\w.]+\/)?(?:reel|reels|p)\/([A-Za-z0-9_-]{4,40})/i);
  if (fromUrl?.[1]) return fromUrl[1];
  if (/^[A-Za-z0-9_-]{4,40}$/.test(trimmed)) return trimmed;
  return null;
}

function unwrapRawMediaNode(rawObj: Record<string, unknown>): {
  media: Record<string, unknown>;
  rawData: Record<string, unknown>;
} {
  const rawData = (
    rawObj.data && typeof rawObj.data === 'object' && !Array.isArray(rawObj.data)
      ? rawObj.data
      : {}
  ) as Record<string, unknown>;

  const media = (
    (rawData.xdt_shortcode_media && typeof rawData.xdt_shortcode_media === 'object'
      ? rawData.xdt_shortcode_media
      : null) ||
    (rawObj.xdt_shortcode_media && typeof rawObj.xdt_shortcode_media === 'object'
      ? rawObj.xdt_shortcode_media
      : null) ||
    (rawData.shortcode_media && typeof rawData.shortcode_media === 'object'
      ? rawData.shortcode_media
      : null) ||
    (rawObj.shortcode_media && typeof rawObj.shortcode_media === 'object'
      ? rawObj.shortcode_media
      : null) ||
    (rawObj.media && typeof rawObj.media === 'object' ? rawObj.media : null) ||
    (rawObj.item && typeof rawObj.item === 'object' ? rawObj.item : null) ||
    (rawData.media && typeof rawData.media === 'object' ? rawData.media : null) ||
    (rawData.item && typeof rawData.item === 'object' ? rawData.item : null) ||
    rawObj
  ) as Record<string, unknown>;

  return { media, rawData };
}

/**
 * Unpacks an array of raw ScrapeCreators Reel items from any Instagram endpoint payload
 * (`/v1/instagram/user/reels`, `/v1/instagram/search/popular`, `/v2/instagram/reels/search`,
 * `/v1/instagram/reels/trending`, `/v1/instagram/audio/reels`, `/v1/instagram/post`).
 */
export function extractRawItemsFromScrapeCreatorsPayload(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) {
    return payload.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
  }
  if (!payload || typeof payload !== 'object') return [];

  const root = payload as Record<string, unknown>;
  const data = (
    root.data && typeof root.data === 'object' && !Array.isArray(root.data)
      ? root.data
      : root
  ) as Record<string, unknown>;

  const candidateArrays: unknown[] = [
    root.items,
    data.items,
    root.reels,
    data.reels,
    root.posts,
    data.posts,
    root.medias,
    data.medias,
    Array.isArray(root.data) ? root.data : null,
  ];

  const collected: Record<string, unknown>[] = [];
  for (const arr of candidateArrays) {
    if (!Array.isArray(arr)) continue;
    for (const entry of arr) {
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        collected.push(entry as Record<string, unknown>);
      }
    }
    if (collected.length > 0) break;
  }

  // Fallback for single-post payloads (`/v1/instagram/post`) or top-level audio metadata
  if (collected.length === 0) {
    collected.push(root);
  } else if (root.metadata && typeof root.metadata === 'object' && !Array.isArray(root.metadata)) {
    // Also inspect top-level audio metadata returned on `/v1/instagram/audio/reels`
    const meta = root.metadata as Record<string, unknown>;
    if (meta.music_info || meta.original_sound_info) {
      collected.unshift({ clips_metadata: meta });
    }
  }

  return collected;
}

/**
 * Extracts a licensed track (`clips_metadata.music_info.music_asset_info`) or
 * original sound (`clips_metadata.original_sound_info`) from a raw ScrapeCreators Reel object.
 * Returns null safely whenever `clips_metadata` is absent or lacks a valid `audio_id`.
 */
export function extractAudioFromRawReel(rawObj: unknown): ExtractedAudioCandidate | null {
  if (!rawObj || typeof rawObj !== 'object' || Array.isArray(rawObj)) return null;
  const obj = rawObj as Record<string, unknown>;
  const { media, rawData } = unwrapRawMediaNode(obj);

  const clipsMeta = (
    (media.clips_metadata && typeof media.clips_metadata === 'object' ? media.clips_metadata : null) ||
    (obj.clips_metadata && typeof obj.clips_metadata === 'object' ? obj.clips_metadata : null) ||
    (rawData.clips_metadata && typeof rawData.clips_metadata === 'object'
      ? rawData.clips_metadata
      : null)
  ) as Record<string, unknown> | null;

  const musicMeta = (
    media.music_metadata && typeof media.music_metadata === 'object' ? media.music_metadata : null
  ) as Record<string, unknown> | null;

  const sampleShortcode =
    cleanShortcode(media.shortcode) ||
    cleanShortcode(media.code) ||
    cleanShortcode(obj.shortcode) ||
    cleanShortcode(obj.code) ||
    cleanShortcode(media.permalink) ||
    cleanShortcode(obj.permalink) ||
    null;

  const reelViews = positiveIntOrNull(
    media.play_count ??
      media.video_play_count ??
      media.ig_play_count ??
      media.video_view_count ??
      media.view_count ??
      obj.play_count ??
      obj.video_play_count ??
      obj.ig_play_count ??
      obj.view_count ??
      rawData.play_count ??
      rawData.video_play_count ??
      rawData.ig_play_count
  );

  // 1. Licensed music track (`clips_metadata.music_info.music_asset_info`)
  const musicInfo = (
    (clipsMeta?.music_info && typeof clipsMeta.music_info === 'object'
      ? clipsMeta.music_info
      : null) ||
    (musicMeta?.music_info && typeof musicMeta.music_info === 'object'
      ? musicMeta.music_info
      : null)
  ) as Record<string, unknown> | null;

  const musicAsset = (
    musicInfo?.music_asset_info && typeof musicInfo.music_asset_info === 'object'
      ? musicInfo.music_asset_info
      : null
  ) as Record<string, unknown> | null;

  const musicConsumption = (
    musicInfo?.music_consumption_info && typeof musicInfo.music_consumption_info === 'object'
      ? musicInfo.music_consumption_info
      : null
  ) as Record<string, unknown> | null;

  const rootAudioAssetInfo = (
    (obj.audio_asset_info && typeof obj.audio_asset_info === 'object' ? obj.audio_asset_info : null) ||
    (clipsMeta?.audio_asset_info && typeof clipsMeta.audio_asset_info === 'object'
      ? clipsMeta.audio_asset_info
      : null)
  ) as Record<string, unknown> | null;

  if (musicAsset) {
    const audioId = sanitizeAudioId(
      musicAsset.audio_asset_id ?? musicAsset.audio_cluster_id ?? musicAsset.id
    );
    if (audioId) {
      const title = pickString(musicAsset.title) || 'Untitled Track';
      const artist = pickString(musicAsset.display_artist) || 'Unknown Artist';
      const coverUrl = cleanHttpUrl(
        musicAsset.cover_artwork_thumbnail_uri ?? musicAsset.cover_artwork_uri
      );
      const streamUrl = cleanHttpUrl(
        musicAsset.fast_start_progressive_download_url ?? musicAsset.progressive_download_url
      );
      const usageMeta = extractGlobalUsageMeta(
        musicConsumption,
        musicInfo,
        musicAsset,
        rootAudioAssetInfo,
        clipsMeta
      );
      const highlightStartMs = extractHighlightStartMs(
        musicAsset.highlight_start_times_in_ms,
        musicAsset.highlight_start_time_in_ms,
        musicConsumption?.audio_asset_start_time_in_ms,
        musicInfo?.highlight_start_times_in_ms
      );
      return {
        audio_id: audioId,
        title,
        artist,
        is_original: false,
        duration_ms: positiveIntOrNull(musicAsset.duration_in_ms),
        cover_url: coverUrl,
        audio_stream_url: streamUrl,
        sample_reel_shortcode: sampleShortcode,
        reel_views: reelViews,
        global_usage_count: usageMeta.global_usage_count,
        global_usage_label: usageMeta.global_usage_label,
        highlight_start_ms: highlightStartMs,
      };
    }
  }

  // 2. Original sound (`clips_metadata.original_sound_info`)
  const origInfo = (
    (clipsMeta?.original_sound_info && typeof clipsMeta.original_sound_info === 'object'
      ? clipsMeta.original_sound_info
      : null) ||
    (musicMeta?.original_sound_info && typeof musicMeta.original_sound_info === 'object'
      ? musicMeta.original_sound_info
      : null) ||
    (media.original_sound_info && typeof media.original_sound_info === 'object'
      ? media.original_sound_info
      : null)
  ) as Record<string, unknown> | null;

  if (origInfo) {
    const audioId = sanitizeAudioId(origInfo.audio_asset_id ?? origInfo.audio_id);
    if (audioId) {
      const igArtist = (
        origInfo.ig_artist && typeof origInfo.ig_artist === 'object' ? origInfo.ig_artist : null
      ) as Record<string, unknown> | null;
      const origConsumption = (
        origInfo.consumption_info && typeof origInfo.consumption_info === 'object'
          ? origInfo.consumption_info
          : null
      ) as Record<string, unknown> | null;
      const rawUsername = pickString(igArtist?.username).replace(/^@+/, '').trim();
      const artist = rawUsername ? `@${rawUsername}` : 'Original Creator';
      const title = pickString(origInfo.original_audio_title) || 'Original Audio';
      const coverUrl = cleanHttpUrl(igArtist?.profile_pic_url ?? igArtist?.profile_pic_url_hd);
      const streamUrl = cleanHttpUrl(origInfo.progressive_download_url);
      const usageMeta = extractGlobalUsageMeta(
        origConsumption,
        origInfo,
        rootAudioAssetInfo,
        clipsMeta
      );
      const highlightStartMs = extractHighlightStartMs(
        origInfo.highlight_start_times_in_ms,
        origInfo.highlight_start_time_in_ms
      );
      return {
        audio_id: audioId,
        title,
        artist,
        is_original: true,
        duration_ms: positiveIntOrNull(origInfo.duration_in_ms),
        cover_url: coverUrl,
        audio_stream_url: streamUrl,
        sample_reel_shortcode: sampleShortcode,
        reel_views: reelViews,
        global_usage_count: usageMeta.global_usage_count,
        global_usage_label: usageMeta.global_usage_label,
        highlight_start_ms: highlightStartMs,
      };
    }
  }

  return null;
}

export function normalizeAudioSearchTags(
  existingTags: readonly string[] | null | undefined,
  extraTags: readonly string[] | null | undefined
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const addTag = (raw: unknown) => {
    if (typeof raw !== 'string') return;
    const cleaned = raw.trim().toLowerCase().slice(0, 80);
    if (!cleaned || seen.has(cleaned)) return;
    seen.add(cleaned);
    out.push(cleaned);
  };
  if (Array.isArray(existingTags)) {
    for (const t of existingTags) addTag(t);
  }
  if (Array.isArray(extraTags)) {
    for (const t of extraTags) addTag(t);
  }
  return out.slice(0, 48);
}

/**
 * Pure merge helper for `public.global_audio_tracks`:
 * - Increments `usage_count`
 * - Recalculates rolling `avg_reel_views` (ignoring null / <= 0 views)
 * - Merges deduplicated lowercase `extraTags` into `search_tags`
 * - Updates `audio_stream_url` + `last_refreshed_at` whenever a fresh non-null URL arrives
 * - Preserves existing `r2_audio_url`
 * - Sets `sample_reel_shortcode` if missing
 */
export function mergeAudioTrackRow(
  existing: Partial<GlobalAudioTrackRow> | null | undefined,
  incoming: ExtractedAudioCandidate,
  opts?: {
    extraTags?: readonly string[];
    markTrending?: boolean;
    nowIso?: string;
    incrementUsageBy?: number;
    viewSamples?: Array<number | null | undefined>;
  }
): GlobalAudioTrackRow {
  const nowIso = opts?.nowIso || new Date().toISOString();
  const prevCount =
    typeof existing?.usage_count === 'number' && Number.isFinite(existing.usage_count) && existing.usage_count >= 0
      ? Math.round(existing.usage_count)
      : 0;
  const incBy =
    typeof opts?.incrementUsageBy === 'number' && Number.isFinite(opts.incrementUsageBy) && opts.incrementUsageBy >= 0
      ? Math.round(opts.incrementUsageBy)
      : 1;
  const nextCount = prevCount + incBy;

  const validSamples = (opts?.viewSamples ?? [incoming.reel_views]).filter(
    (v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0
  );
  const existingAvg =
    typeof existing?.avg_reel_views === 'number' &&
    Number.isFinite(existing.avg_reel_views) &&
    existing.avg_reel_views > 0
      ? existing.avg_reel_views
      : null;

  let nextAvgViews: number | null = existingAvg;
  if (validSamples.length > 0) {
    const newSum = validSamples.reduce((acc, v) => acc + v, 0);
    if (existingAvg !== null && prevCount > 0) {
      nextAvgViews = Math.round((existingAvg * prevCount + newSum) / (prevCount + validSamples.length));
    } else {
      nextAvgViews = Math.round(newSum / validSamples.length);
    }
  }

  const incomingTitle = pickString(incoming.title);
  const existingTitle = pickString(existing?.title);
  const title =
    incomingTitle && incomingTitle !== 'Untitled Track' && incomingTitle !== 'Original Audio'
      ? incomingTitle
      : existingTitle || incomingTitle || (incoming.is_original ? 'Original Audio' : 'Untitled Track');

  const incomingArtist = pickString(incoming.artist);
  const existingArtist = pickString(existing?.artist);
  const artist =
    incomingArtist && incomingArtist !== 'Unknown Artist' && incomingArtist !== 'Original Creator'
      ? incomingArtist
      : existingArtist || incomingArtist || (incoming.is_original ? 'Original Creator' : 'Unknown Artist');

  const freshStreamUrl = cleanHttpUrl(incoming.audio_stream_url);
  const audioStreamUrl = freshStreamUrl ?? cleanHttpUrl(existing?.audio_stream_url) ?? null;
  const lastRefreshedAt = freshStreamUrl ? nowIso : existing?.last_refreshed_at ?? null;

  const bestGlobalUsageCount = Math.max(
    existing?.global_usage_count || 0,
    incoming.global_usage_count || 0
  );
  const resolvedGlobalCount = bestGlobalUsageCount > 0 ? bestGlobalUsageCount : null;
  const resolvedGlobalLabel = resolvedGlobalCount
    ? `${formatCompactUsageNumber(resolvedGlobalCount)} IG Reels`
    : incoming.global_usage_label ?? existing?.global_usage_label ?? null;
  const resolvedHighlightMs =
    incoming.highlight_start_ms ?? existing?.highlight_start_ms ?? null;

  return {
    audio_id: incoming.audio_id,
    title,
    artist,
    is_original: existing?.is_original ?? incoming.is_original,
    duration_ms: incoming.duration_ms ?? existing?.duration_ms ?? null,
    cover_url: cleanHttpUrl(incoming.cover_url) ?? cleanHttpUrl(existing?.cover_url) ?? null,
    audio_stream_url: audioStreamUrl,
    r2_audio_url: existing?.r2_audio_url ?? null,
    sample_reel_shortcode: existing?.sample_reel_shortcode || incoming.sample_reel_shortcode || null,
    usage_count: nextCount > 0 ? nextCount : 1,
    avg_reel_views: nextAvgViews,
    search_tags: normalizeAudioSearchTags(existing?.search_tags, opts?.extraTags),
    is_trending: Boolean(existing?.is_trending || opts?.markTrending),
    last_refreshed_at: lastRefreshedAt,
    updated_at: nowIso,
    ...(resolvedGlobalCount !== null ? { global_usage_count: resolvedGlobalCount } : {}),
    ...(resolvedGlobalLabel ? { global_usage_label: resolvedGlobalLabel } : {}),
    ...(resolvedHighlightMs !== null ? { highlight_start_ms: resolvedHighlightMs } : {}),
  };
}

export type ParsedAudioPullLink =
  | { kind: 'audio'; audioId: string }
  | { kind: 'reel'; shortcode: string; canonicalUrl: string };

/**
 * Parses an Instagram Audio URL (`/audio/<id>`), numeric `audio_id`,
 * or Reel/Post URL (`/reel/<shortcode>`, `/reels/<shortcode>`, `/p/<shortcode>`).
 */
export function parseInstagramAudioOrReelInput(rawInput: string): ParsedAudioPullLink | null {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return null;

  const audioUrlMatch = trimmed.match(/instagram\.com\/(?:reels\/)?audio\/(\d{4,32})/i);
  if (audioUrlMatch?.[1]) {
    return { kind: 'audio', audioId: audioUrlMatch[1] };
  }
  if (/^\d{4,32}$/.test(trimmed)) {
    return { kind: 'audio', audioId: trimmed };
  }

  const reelMatch = trimmed.match(
    /instagram\.com\/(?:[\w.]+\/)?(?:reel|reels|p)\/([A-Za-z0-9_-]{4,40})/i
  );
  if (reelMatch?.[1]) {
    const shortcode = reelMatch[1];
    return {
      kind: 'reel',
      shortcode,
      canonicalUrl: `https://www.instagram.com/reel/${shortcode}/`,
    };
  }

  return null;
}

export function normalizeAudioSortMode(raw: unknown): AudioLibrarySortMode {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'dna' || val === 'for_you' || val === 'for_your_dna') return 'dna';
  if (val === 'most_used' || val === 'popular' || val === 'usage') return 'most_used';
  if (val === 'newest' || val === 'recent') return 'newest';
  if (val === 'saved' || val === 'favorites') return 'saved';
  return 'trending';
}

export function computeViralImpactScore(track: GlobalAudioTrackRow): number {
  const avgViews = Math.max(0, track.avg_reel_views || 0);
  const indexed = Math.max(0, track.usage_count || 0);
  if (avgViews > 0) {
    return avgViews * Math.log2(indexed + 2);
  }
  return indexed * 100;
}

export function sortAudioTracks(
  tracks: readonly GlobalAudioTrackRow[],
  sort: AudioLibrarySortMode,
  savedAtByAudioId?: ReadonlyMap<string, string>
): GlobalAudioTrackRow[] {
  const list = [...tracks];
  if (sort === 'most_used') {
    return list.sort((a, b) => {
      const aGlobal = a.global_usage_count || 0;
      const bGlobal = b.global_usage_count || 0;
      if (aGlobal !== bGlobal) return bGlobal - aGlobal;
      const impactDiff = computeViralImpactScore(b) - computeViralImpactScore(a);
      if (impactDiff !== 0) return impactDiff;
      return (b.usage_count || 0) - (a.usage_count || 0);
    });
  }
  if (sort === 'newest') {
    return list.sort((a, b) => {
      const aTime = Date.parse(a.updated_at || a.last_refreshed_at || a.created_at || '') || 0;
      const bTime = Date.parse(b.updated_at || b.last_refreshed_at || b.created_at || '') || 0;
      return bTime - aTime || computeViralImpactScore(b) - computeViralImpactScore(a);
    });
  }
  if (sort === 'saved') {
    return list.sort((a, b) => {
      const aSaved = Date.parse(savedAtByAudioId?.get(a.audio_id) || '') || 0;
      const bSaved = Date.parse(savedAtByAudioId?.get(b.audio_id) || '') || 0;
      return bSaved - aSaved || computeViralImpactScore(b) - computeViralImpactScore(a);
    });
  }
  if (sort === 'dna') {
    return list.sort((a, b) => {
      const aFit = a.dna_fit_reason ? 1 : 0;
      const bFit = b.dna_fit_reason ? 1 : 0;
      if (aFit !== bFit) return bFit - aFit;
      return computeViralImpactScore(b) - computeViralImpactScore(a);
    });
  }
  // 'trending'
  return list.sort((a, b) => {
    const aTrend = a.is_trending ? 1 : 0;
    const bTrend = b.is_trending ? 1 : 0;
    if (aTrend !== bTrend) return bTrend - aTrend;
    const aGlobal = a.global_usage_count || 0;
    const bGlobal = b.global_usage_count || 0;
    if (aGlobal !== bGlobal) return bGlobal - aGlobal;
    return computeViralImpactScore(b) - computeViralImpactScore(a);
  });
}

function sanitizeFilenameSegment(raw: string, fallback: string): string {
  const cleaned = String(raw || '')
    .replace(/[\r\n\t\0]/g, ' ')
    .replace(/[/\\:*?"<>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64);
  return cleaned || fallback;
}

/**
 * Produces a safe `.m4a` or `.wav` download filename (`"<safe_artist> - <safe_title>.<ext>"`)
 * for Content-Disposition headers without header injection or path traversal risk.
 */
export function sanitizeAudioDownloadFilename(
  artist: string,
  title: string,
  ext: 'm4a' | 'wav' = 'm4a'
): {
  asciiFilename: string;
  utf8Filename: string;
} {
  const safeExt = ext === 'wav' ? 'wav' : 'm4a';
  const safeArtist = sanitizeFilenameSegment(artist, 'Instagram Creator');
  const safeTitle = sanitizeFilenameSegment(title, 'Audio Track');
  const utf8Filename = `${safeArtist} - ${safeTitle}.${safeExt}`;
  const asciiSegment = (s: string, fb: string) => {
    const ascii = s
      .normalize('NFKD')
      .replace(/[^\x20-\x7E]/g, '')
      .replace(/["\\]/g, '')
      .trim();
    return ascii || fb;
  };
  const asciiFilename = `${asciiSegment(safeArtist, 'Creator')} - ${asciiSegment(safeTitle, 'Audio Track')}.${safeExt}`;
  return { asciiFilename, utf8Filename };
}

const GENERIC_ORIGINAL_AUDIO_TITLE_REGEX =
  /^(original\s*(audio|sound)|sonido\s*original|son\s*original|audio\s*original|оригинальный\s*звук)$/i;

const UNTITLED_TRACK_REGEX = /^(untitled(\s*(audio|track|sound))?|unknown(\s*(audio|track))?)$/i;

export function isCatalogAudioId(audioId: string | null | undefined): boolean {
  return String(audioId || '').trim().toLowerCase().startsWith('itunes:');
}

export function getAudioTrackSource(
  track: Pick<GlobalAudioTrackRow, 'audio_id' | 'source'>
): AudioTrackSource {
  if (track.source === 'catalog' || track.source === 'instagram') return track.source;
  return isCatalogAudioId(track.audio_id) ? 'catalog' : 'instagram';
}

export function normalizeSoundKeySegment(raw: string | null | undefined): string {
  const value = String(raw || '');
  const hasCyrillic = /\p{Script=Cyrillic}/u.test(value);
  const normalized = hasCyrillic
    ? value.normalize('NFC')
    : value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  return normalized
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Returns true if the track is a generic creator voiceover ("Original audio",
 * "Original sound", localized equivalents, or empty/untitled tracks attributed
 * only to an @handle / Original Creator).
 */
export function isGenericOriginalAudio(
  track: Pick<GlobalAudioTrackRow, 'title' | 'artist' | 'is_original'>
): boolean {
  const cleanedTitle = String(track.title || '')
    .replace(/[·•\-–—|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (GENERIC_ORIGINAL_AUDIO_TITLE_REGEX.test(cleanedTitle)) {
    return true;
  }

  const artistTrimmed = String(track.artist || '').trim();
  const isHandleOnlyArtist =
    artistTrimmed.startsWith('@') ||
    artistTrimmed.toLowerCase() === 'original creator' ||
    artistTrimmed.toLowerCase() === 'original audio';

  if (!cleanedTitle || UNTITLED_TRACK_REGEX.test(cleanedTitle)) {
    return Boolean(track.is_original || isHandleOnlyArtist);
  }

  return false;
}

function isTrackPlayable(track: Pick<GlobalAudioTrackRow, 'r2_audio_url' | 'audio_stream_url'>): boolean {
  return Boolean(
    (track.r2_audio_url && track.r2_audio_url.trim()) ||
      (track.audio_stream_url && track.audio_stream_url.trim())
  );
}

function computePrimaryScore(track: GlobalAudioTrackRow): number {
  const sourceBonus = getAudioTrackSource(track) === 'instagram' ? 1_000_000_000 : 0;
  const r2Bonus = track.r2_audio_url ? 10_000_000 : 0;
  const streamBonus = track.audio_stream_url ? 1_000_000 : 0;
  const viewsScore = Math.min(Math.max(track.avg_reel_views || 0, 0), 500_000);
  const usageScore = Math.min(Math.max(track.usage_count || 0, 0), 100_000) * 10;
  return sourceBonus + r2Bonus + streamBonus + viewsScore + usageScore;
}

function mergeTwoSoundCards<T extends GlobalAudioTrackRow>(a: T, b: T): T {
  const aPrimary = computePrimaryScore(a) >= computePrimaryScore(b);
  const primary = aPrimary ? a : b;
  const secondary = aPrimary ? b : a;

  const primaryIds = new Set<string>([
    primary.audio_id,
    ...(Array.isArray(primary.merged_audio_ids) ? primary.merged_audio_ids : []),
  ]);
  const secondaryIds = new Set<string>([
    secondary.audio_id,
    ...(Array.isArray(secondary.merged_audio_ids) ? secondary.merged_audio_ids : []),
  ]);

  const sameExactId = primary.audio_id === secondary.audio_id;
  const primaryUses = Math.max(0, Math.round(primary.usage_count || 0));
  const secondaryUses = Math.max(0, Math.round(secondary.usage_count || 0));
  const nextUsageCount = sameExactId
    ? Math.max(primaryUses, secondaryUses)
    : primaryUses + secondaryUses;

  const pViews =
    typeof primary.avg_reel_views === 'number' && primary.avg_reel_views > 0
      ? primary.avg_reel_views
      : null;
  const sViews =
    typeof secondary.avg_reel_views === 'number' && secondary.avg_reel_views > 0
      ? secondary.avg_reel_views
      : null;

  let nextAvgViews: number | null = pViews ?? sViews;
  if (pViews !== null && sViews !== null && !sameExactId) {
    const pWeight = Math.max(1, primaryUses);
    const sWeight = Math.max(1, secondaryUses);
    nextAvgViews = Math.round((pViews * pWeight + sViews * sWeight) / (pWeight + sWeight));
  } else if (pViews !== null && sViews !== null && sameExactId) {
    nextAvgViews = Math.max(pViews, sViews);
  }

  const primaryTitle = pickString(primary.title);
  const secondaryTitle = pickString(secondary.title);
  const nextTitle =
    primaryTitle && !UNTITLED_TRACK_REGEX.test(primaryTitle) && !GENERIC_ORIGINAL_AUDIO_TITLE_REGEX.test(primaryTitle)
      ? primaryTitle
      : secondaryTitle || primaryTitle;

  const primaryArtist = pickString(primary.artist);
  const secondaryArtist = pickString(secondary.artist);
  const nextArtist =
    primaryArtist &&
    primaryArtist !== 'Unknown Artist' &&
    primaryArtist !== 'Original Creator'
      ? primaryArtist
      : secondaryArtist || primaryArtist;

  const mergedIds = Array.from(new Set([...primaryIds, ...secondaryIds])).filter(Boolean);
  const primaryTimestamp = Date.parse(primary.last_refreshed_at || primary.updated_at || '') || 0;
  const secondaryTimestamp = Date.parse(secondary.last_refreshed_at || secondary.updated_at || '') || 0;
  const bestStreamUrl =
    primary.audio_stream_url || secondary.audio_stream_url || null;
  const bestCoverUrl =
    primary.cover_url || secondary.cover_url || null;
  const bestR2Url = primary.r2_audio_url || secondary.r2_audio_url || null;

  const nextUniqueCreators =
    typeof primary.unique_creators === 'number' || typeof secondary.unique_creators === 'number'
      ? Math.max(primary.unique_creators || 0, secondary.unique_creators || 0)
      : undefined;

  const bestGlobalUsage = Math.max(
    primary.global_usage_count || 0,
    secondary.global_usage_count || 0
  );
  const nextGlobalUsageCount = bestGlobalUsage > 0 ? bestGlobalUsage : null;
  const nextGlobalUsageLabel = nextGlobalUsageCount
    ? `${formatCompactUsageNumber(nextGlobalUsageCount)} IG Reels`
    : primary.global_usage_label || secondary.global_usage_label || null;
  const nextHighlightMs =
    primary.highlight_start_ms ?? secondary.highlight_start_ms ?? null;
  const nextDnaFit = primary.dna_fit_reason || secondary.dna_fit_reason || null;
  const nextHotspot = primary.most_downloaded_segment || secondary.most_downloaded_segment || null;

  return {
    ...primary,
    title: nextTitle,
    artist: nextArtist,
    is_original: primary.is_original && secondary.is_original,
    duration_ms: primary.duration_ms ?? secondary.duration_ms ?? null,
    cover_url: bestCoverUrl,
    audio_stream_url: bestStreamUrl,
    r2_audio_url: bestR2Url,
    sample_reel_shortcode: primary.sample_reel_shortcode || secondary.sample_reel_shortcode || null,
    usage_count: nextUsageCount,
    avg_reel_views: nextAvgViews,
    search_tags: normalizeAudioSearchTags(primary.search_tags, secondary.search_tags),
    is_trending: Boolean(primary.is_trending || secondary.is_trending),
    is_saved: Boolean(primary.is_saved || secondary.is_saved),
    last_refreshed_at:
      secondaryTimestamp > primaryTimestamp
        ? secondary.last_refreshed_at || primary.last_refreshed_at || null
        : primary.last_refreshed_at || secondary.last_refreshed_at || null,
    source: getAudioTrackSource(primary),
    ...(mergedIds.length > 1 ? { merged_audio_ids: mergedIds } : {}),
    ...(nextUniqueCreators !== undefined ? { unique_creators: nextUniqueCreators } : {}),
    ...(nextGlobalUsageCount !== null ? { global_usage_count: nextGlobalUsageCount } : {}),
    ...(nextGlobalUsageLabel ? { global_usage_label: nextGlobalUsageLabel } : {}),
    ...(nextHighlightMs !== null ? { highlight_start_ms: nextHighlightMs } : {}),
    ...(nextDnaFit ? { dna_fit_reason: nextDnaFit } : {}),
    ...(nextHotspot ? { most_downloaded_segment: nextHotspot } : {}),
  };
}

export interface NormalizeAndDedupeSoundsOptions {
  includeOriginalAudio: boolean;
  /** Keep user-saved tracks visible even when generic original audio is hidden */
  preserveSaved?: boolean;
}

/**
 * Normalizes, filters, and deduplicates sound tracks:
 * - Filters out generic "Original audio" / voiceover clips when `includeOriginalAudio === false`
 *   (unless genuinely viral across multiple creators or explicitly saved when `preserveSaved` is set).
 * - Deduplicates by `audio_id` AND normalized `(title + artist)`, merging usage counts,
 *   weighted average views, cover art, playable stream URLs, and tags.
 * - Collapses multiple generic "Original audio" clips from the same `@creator` into ONE card.
 */
export function normalizeAndDedupeSounds<T extends GlobalAudioTrackRow>(
  tracks: readonly T[],
  options: NormalizeAndDedupeSoundsOptions
): T[] {
  const { includeOriginalAudio, preserveSaved = false } = options;
  if (!Array.isArray(tracks) || tracks.length === 0) return [];

  // Phase 1: Deduplicate & collapse duplicates (including same-creator generic Original audio)
  const dedupedList: T[] = [];
  const indexByAudioId = new Map<string, number>();
  const indexByTitleArtist = new Map<string, number>();
  const indexByOriginalCreator = new Map<string, number>();

  for (const rawTrack of tracks) {
    if (!rawTrack || !rawTrack.audio_id) continue;
    const track: T = {
      ...rawTrack,
      source: getAudioTrackSource(rawTrack),
      search_tags: Array.isArray(rawTrack.search_tags) ? rawTrack.search_tags : [],
    };

    const genericOrig = isGenericOriginalAudio(track);
    const normTitle = normalizeSoundKeySegment(track.title);
    const normArtist = normalizeSoundKeySegment(track.artist);
    const titleArtistKey = normTitle && normArtist ? `${normTitle}::${normArtist}` : '';
    const origCreatorKey = genericOrig && normArtist ? `orig_creator::${normArtist}` : '';

    let existingIdx: number | undefined = indexByAudioId.get(track.audio_id);
    if (existingIdx === undefined && titleArtistKey) {
      existingIdx = indexByTitleArtist.get(titleArtistKey);
    }
    if (existingIdx === undefined && origCreatorKey) {
      existingIdx = indexByOriginalCreator.get(origCreatorKey);
    }

    if (existingIdx !== undefined) {
      const merged = mergeTwoSoundCards(dedupedList[existingIdx], track);
      dedupedList[existingIdx] = merged;
      indexByAudioId.set(track.audio_id, existingIdx);
      indexByAudioId.set(merged.audio_id, existingIdx);
      if (titleArtistKey) indexByTitleArtist.set(titleArtistKey, existingIdx);
      if (origCreatorKey) indexByOriginalCreator.set(origCreatorKey, existingIdx);
    } else {
      const nextIdx = dedupedList.length;
      dedupedList.push(track);
      indexByAudioId.set(track.audio_id, nextIdx);
      if (titleArtistKey) indexByTitleArtist.set(titleArtistKey, nextIdx);
      if (origCreatorKey) indexByOriginalCreator.set(origCreatorKey, nextIdx);
    }
  }

  // Phase 2: Apply generic Original Audio visibility filter
  if (includeOriginalAudio) {
    return dedupedList;
  }

  return dedupedList.filter((track) => {
    if (preserveSaved && track.is_saved) return true;
    if (!isGenericOriginalAudio(track)) return true;

    // Allow genuinely viral multi-creator original trends even in Music Only mode
    if (typeof track.unique_creators === 'number' && track.unique_creators >= 2) {
      return true;
    }

    // If artist is NOT a single @creator handle and usage is >= 20, allow viral trend
    const artistTrimmed = String(track.artist || '').trim();
    if (!artistTrimmed.startsWith('@') && (track.usage_count || 0) >= 20 && isTrackPlayable(track)) {
      return true;
    }

    return false;
  });
}

export interface ItunesSearchSongItem {
  trackId?: number | string;
  trackName?: string;
  artistName?: string;
  artworkUrl100?: string;
  artworkUrl60?: string;
  previewUrl?: string;
  trackTimeMillis?: number;
  collectionName?: string;
}

/**
 * Maps an iTunes Search API song record into the shared `GlobalAudioTrackRow` schema.
 */
export function mapItunesSongToAudioTrack(
  item: ItunesSearchSongItem | null | undefined,
  opts?: { queryTag?: string; nowIso?: string }
): GlobalAudioTrackRow | null {
  if (!item || typeof item !== 'object') return null;
  const rawTrackId = pickString(item.trackId).replace(/[^0-9]/g, '');
  if (!rawTrackId) return null;

  const title = pickString(item.trackName);
  const artist = pickString(item.artistName);
  if (!title || !artist) return null;

  const previewUrl = cleanHttpUrl(item.previewUrl);
  const rawArtwork = cleanHttpUrl(item.artworkUrl100 ?? item.artworkUrl60);
  const coverUrl = rawArtwork
    ? rawArtwork.replace(/\/100x100bb\.(jpg|jpeg|png|webp)$/i, '/300x300bb.$1')
    : null;

  const nowIso = opts?.nowIso || new Date().toISOString();
  const tags = normalizeAudioSearchTags([], [
    opts?.queryTag || '',
    artist,
    title,
    'catalog',
  ]);

  return {
    audio_id: `itunes:${rawTrackId}`,
    title,
    artist,
    is_original: false,
    duration_ms: positiveIntOrNull(item.trackTimeMillis),
    cover_url: coverUrl,
    audio_stream_url: previewUrl,
    r2_audio_url: null,
    sample_reel_shortcode: null,
    usage_count: 0,
    avg_reel_views: null,
    search_tags: tags,
    is_trending: false,
    last_refreshed_at: nowIso,
    updated_at: nowIso,
    source: 'catalog',
  };
}

