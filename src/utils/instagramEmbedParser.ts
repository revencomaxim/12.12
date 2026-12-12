/**
 * Pure parser helpers for Instagram public embed HTML & shortcode_media payloads.
 * Kept free of Node-only / browser-only globals so both server.ts (Node 22 native ESM)
 * and unit tests can import it directly with explicit `.ts` extension.
 */

export function parseInstagramEmbedContextJson(html: string): Record<string, any> | null {
  if (!html || typeof html !== 'string') return null;
  const match = html.match(/"contextJSON":"((?:[^"\\]|\\.)*)"/);
  if (!match) return null;
  try {
    const unescaped = JSON.parse(`"${match[1]}"`);
    const parsed = JSON.parse(unescaped);
    if (!parsed || typeof parsed !== 'object') return null;
    // Instagram profile embeds store fields inside `parsed.context` (username, followers_count, graphql_media),
    // while Reel/Post embeds store `shortcode_media` inside sibling `parsed.gql_data`.
    // Merge both levels so callers always have access to both `context` fields AND `gql_data`.
    if (parsed.context && typeof parsed.context === 'object' && !Array.isArray(parsed.context)) {
      return {
        ...parsed,
        ...parsed.context,
        ...(parsed.gql_data ? { gql_data: parsed.gql_data } : {}),
      } as Record<string, any>;
    }
    return parsed as Record<string, any>;
  } catch {
    return null;
  }
}

export function extractInstagramShortcodeMedia(
  ctx: Record<string, any> | null | undefined
): Record<string, any> | null {
  if (!ctx || typeof ctx !== 'object') return null;
  const candidate =
    ctx?.gql_data?.shortcode_media ??
    ctx?.context?.gql_data?.shortcode_media ??
    ctx?.shortcode_media ??
    null;
  return candidate && typeof candidate === 'object' ? (candidate as Record<string, any>) : null;
}

function toPositiveInteger(val: unknown): number {
  const n = typeof val === 'string' ? Number(val.replace(/,/g, '').trim()) : Number(val);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n);
}

/**
 * Extracts ONLY true Instagram Reels play counts (`video_play_count`, `ig_play_count`, `play_count`).
 *
 * CRITICAL ACCURACY RULE:
 * Instagram's unauthenticated `/embed/captioned/` endpoint ONLY returns deprecated legacy 3-second
 * `video_view_count` (often 2x–10x LOWER than the real Views count shown on Instagram Reels / Insights).
 * We intentionally exclude `video_view_count`, `view_count`, and cross-posted `fb_play_count` so
 * we NEVER display inaccurate or misleading view numbers. When true `video_play_count` / `ig_play_count`
 * is unavailable, this returns `0` so the UI honestly prompts the user to log exact Insights views.
 */
export function extractInstagramMediaViewCount(
  media: Record<string, any> | null | undefined,
  fallbackHtml?: string
): number {
  const candidates: number[] = [];
  if (media && typeof media === 'object') {
    const verifiedPlayKeys = ['video_play_count', 'ig_play_count', 'play_count'];
    for (const k of verifiedPlayKeys) {
      const parsed = toPositiveInteger(media[k]);
      if (parsed > 0) candidates.push(parsed);
    }
    // Check nested video children in a sidecar carousel if any slide exposes true play counts
    const edges = media?.edge_sidecar_to_children?.edges;
    if (Array.isArray(edges)) {
      for (const edge of edges) {
        const node = edge?.node;
        if (node && typeof node === 'object') {
          for (const k of verifiedPlayKeys) {
            const parsed = toPositiveInteger(node[k]);
            if (parsed > 0) candidates.push(parsed);
          }
        }
      }
    }
  }

  if (candidates.length > 0) {
    return Math.max(...candidates);
  }

  // Scoped fallback scan ONLY for genuine Instagram play count fields (never legacy video_view_count)
  if (fallbackHtml && media?.is_video) {
    let scopedHtml = '';
    const shortcode = typeof media.shortcode === 'string' ? media.shortcode.trim() : '';
    if (shortcode) {
      const idx = fallbackHtml.indexOf(shortcode);
      if (idx >= 0) {
        scopedHtml = fallbackHtml.slice(
          Math.max(0, idx - 600),
          Math.min(fallbackHtml.length, idx + 1800)
        );
      }
    } else {
      const shortcodeMatches = fallbackHtml.match(/"shortcode"/g);
      if (!shortcodeMatches || shortcodeMatches.length <= 2) {
        scopedHtml = fallbackHtml;
      }
    }

    if (scopedHtml) {
      const regex =
        /(?:video_play_count|ig_play_count|(?<![a-z_])play_count)(?:\\?"|'?)?\s*:\s*(?:\\?"|'?)?(\d+)/g;
      let m: RegExpExecArray | null;
      while ((m = regex.exec(scopedHtml)) !== null) {
        const parsed = toPositiveInteger(m[1]);
        if (parsed > 0) candidates.push(parsed);
      }
      if (candidates.length > 0) {
        return Math.max(...candidates);
      }
    }
  }

  return 0;
}

export interface InstagramPublicViewExtraction {
  viewCount: number;
  viewSource: 'ig_play_count' | 'ig_3s_views' | 'unavailable';
  threeSecViewCount: number;
}

/**
 * Extracts real public Instagram view counts for video Reels in priority order:
 * 1. Exact total Reels plays (`video_play_count` / `ig_play_count` / `play_count`) -> `'ig_play_count'`
 * 2. Real live 3s+ video views (`video_view_count`) from Instagram's official embed payload -> `'ig_3s_views'`
 * Never fabricates or extrapolates counts; returns 0 / `'unavailable'` for photo posts or missing fields.
 */
export function extractInstagramPublicViews(
  media: Record<string, any> | null | undefined,
  fallbackHtml?: string
): InstagramPublicViewExtraction {
  const playCount = extractInstagramMediaViewCount(media, fallbackHtml);
  const isVideo = Boolean(
    media?.is_video === true ||
      media?.__typename === 'GraphVideo' ||
      media?.product_type === 'clips' ||
      media?.video_url
  );

  let threeSecViewCount = 0;
  if (media && typeof media === 'object' && isVideo) {
    threeSecViewCount = toPositiveInteger(media.video_view_count);
    if (threeSecViewCount === 0 && fallbackHtml) {
      const shortcode = typeof media.shortcode === 'string' ? media.shortcode.trim() : '';
      const scoped = shortcode && fallbackHtml.includes(shortcode)
        ? fallbackHtml.slice(
            Math.max(0, fallbackHtml.indexOf(shortcode) - 600),
            Math.min(fallbackHtml.length, fallbackHtml.indexOf(shortcode) + 1800)
          )
        : fallbackHtml;
      const m = scoped.match(/video_view_count(?:\\?"|'?)?\s*:\s*(?:\\?"|'?)?(\d+)/);
      if (m) threeSecViewCount = toPositiveInteger(m[1]);
    }
  }

  if (playCount > 0) {
    return { viewCount: playCount, viewSource: 'ig_play_count', threeSecViewCount };
  }
  if (threeSecViewCount > 0) {
    return { viewCount: threeSecViewCount, viewSource: 'ig_3s_views', threeSecViewCount };
  }
  return { viewCount: 0, viewSource: 'unavailable', threeSecViewCount: 0 };
}

/**
 * Computes a clean day-over-day metric delta.
 * When `requirePositivePrevious` is true (used for view counts), a previous value of 0
 * is treated as an unpopulated baseline rather than a real zero, preventing bogus spikes.
 */
export function computeSafeMetricDelta(
  current: number,
  previous: number | undefined | null,
  requirePositivePrevious = false
): number {
  if (typeof previous !== 'number' || !Number.isFinite(previous)) return 0;
  if (!Number.isFinite(current)) return 0;
  if (requirePositivePrevious && previous <= 0) return 0;
  return Math.round(current - previous);
}
