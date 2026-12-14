import type { VideoAnalysisResult } from '../types/script.ts';

export type VideoLinkPlatform = 'youtube' | 'instagram' | 'tiktok' | 'other';

/**
 * Strictly parses URL hostname to classify a public video link without substring false-positives.
 */
export function detectVideoPlatformFromUrl(rawUrl: string): VideoLinkPlatform {
  const cleaned = String(rawUrl || '').trim();
  if (!cleaned) return 'other';
  try {
    const parsed = new URL(cleaned);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'youtu.be' ||
      host.endsWith('.youtube.com')
    ) {
      return 'youtube';
    }
    if (host === 'instagram.com' || host.endsWith('.instagram.com') || host === 'instagr.am') {
      return 'instagram';
    }
    if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) {
      return 'tiktok';
    }
    return 'other';
  } catch {
    return 'other';
  }
}

export function getPlatformDisplayLabel(platform: VideoLinkPlatform): string {
  switch (platform) {
    case 'youtube':
      return 'YouTube';
    case 'instagram':
      return 'Instagram';
    case 'tiktok':
      return 'TikTok';
    default:
      return 'Video Link';
  }
}

/**
 * Returns accurate, platform-aware progress copy while analyzing a pasted link.
 * Never displays Instagram/Bright Data copy for YouTube or TikTok URLs.
 */
export function getLinkAnalysisStageLabel(rawUrl: string): string {
  const platform = detectVideoPlatformFromUrl(rawUrl);
  switch (platform) {
    case 'youtube':
      return 'Fetching YouTube metadata & transcript...';
    case 'tiktok':
      return 'Fetching TikTok metadata & transcript...';
    case 'instagram':
      return 'Fetching Instagram Reel metadata & video...';
    default:
      return 'Inspecting public video link metadata...';
  }
}

/**
 * Extracts a canonical YouTube video ID from watch, shorts, embed, or youtu.be URLs.
 */
export function extractYouTubeVideoId(rawUrl: string): string | null {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'youtu.be') {
      const seg = parsed.pathname.split('/').filter(Boolean)[0] || '';
      return /^[A-Za-z0-9_-]{11}$/.test(seg) ? seg : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host.endsWith('.youtube.com')) {
      const v = parsed.searchParams.get('v') || '';
      if (/^[A-Za-z0-9_-]{11}$/.test(v)) return v;
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && ['shorts', 'embed', 'live', 'v'].includes(parts[0].toLowerCase())) {
        return /^[A-Za-z0-9_-]{11}$/.test(parts[1]) ? parts[1] : null;
      }
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Verifies whether genuine spoken transcript or substantive text was extracted (not a generic title or empty stub).
 */
export function hasGenuineSpokenTranscript(params: {
  transcript?: string | null;
  caption?: string | null;
  title?: string | null;
}): boolean {
  const cleanTranscript = String(params.transcript || '').replace(/\s+/g, ' ').trim();
  if (cleanTranscript.length >= 24) return true;

  const cleanCaption = String(params.caption || '').replace(/\s+/g, ' ').trim();
  const cleanTitle = String(params.title || '').replace(/\s+/g, ' ').trim();
  if (
    cleanCaption.length >= 40 &&
    cleanCaption.toLowerCase() !== cleanTitle.toLowerCase() &&
    !/^no caption exposed/i.test(cleanCaption)
  ) {
    return true;
  }
  return false;
}

export interface LinkExtractionReadinessResult {
  ok: boolean;
  status: number;
  code?: 'NO_MEDIA_EXTRACTED';
  platform: VideoLinkPlatform;
  extractedFrameCount: number;
  hasTranscript: boolean;
  analysisMode?: 'full-video' | 'transcript-only';
  error?: string;
}

/**
 * Hard-fail anti-fabrication gate:
 * If zero video frames AND zero real spoken transcript were extracted from a pasted URL,
 * refuse to call the LLM or fabricate synthetic scenes/cuts/lighting.
 */
export function evaluateLinkExtractionReadiness(params: {
  platform: VideoLinkPlatform;
  extractedFrameCount: number;
  hasTranscript: boolean;
}): LinkExtractionReadinessResult {
  const frameCount = Math.max(0, Math.round(Number(params.extractedFrameCount) || 0));
  const hasTranscript = Boolean(params.hasTranscript);
  if (frameCount === 0 && !hasTranscript) {
    const label = getPlatformDisplayLabel(params.platform);
    return {
      ok: false,
      status: 422,
      code: 'NO_MEDIA_EXTRACTED',
      platform: params.platform,
      extractedFrameCount: 0,
      hasTranscript: false,
      error: `We couldn't extract video frames or a spoken transcript from this ${label} link. Upload the .mp4 or .mov file directly to run a verified frame-by-frame analysis.`,
    };
  }
  return {
    ok: true,
    status: 200,
    platform: params.platform,
    extractedFrameCount: frameCount,
    hasTranscript,
    analysisMode: frameCount > 0 ? 'full-video' : 'transcript-only',
  };
}

/**
 * Computes ONE canonical duration in seconds for a VideoAnalysisResult so the header,
 * Cut Timeline, and Critique & Hook tab never contradict each other.
 */
export function resolveCanonicalVideoDurationSec(
  analysis: Pick<
    VideoAnalysisResult,
    'videoDurationSec' | 'blueprintSummary' | 'scenes' | 'estimatedDuration'
  > | null | undefined
): number {
  if (!analysis) return 0;
  const fromVideoMeta = Number(analysis.videoDurationSec);
  if (Number.isFinite(fromVideoMeta) && fromVideoMeta > 0) {
    return Math.round(fromVideoMeta);
  }
  const fromSummary = Number(analysis.blueprintSummary?.totalDurationSec);
  if (Number.isFinite(fromSummary) && fromSummary > 0) {
    return Math.round(fromSummary);
  }
  const scenes = Array.isArray(analysis.scenes) ? analysis.scenes : [];
  if (scenes.length > 0) {
    const maxEnd = Math.max(...scenes.map((s) => Number(s.endSec) || 0));
    if (Number.isFinite(maxEnd) && maxEnd > 0) return Math.round(maxEnd);
  }
  const est = String(analysis.estimatedDuration || '').trim();
  const mmss = est.match(/(\d+):(\d{2})/);
  if (mmss) {
    return Number(mmss[1]) * 60 + Number(mmss[2]);
  }
  const secMatch = est.match(/(\d+(?:\.\d+)?)\s*s/i);
  if (secMatch) {
    return Math.round(Number(secMatch[1]));
  }
  return 0;
}

export function formatCanonicalDurationLabel(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(Number(totalSeconds) || 0));
  if (safe === 0) return '0s';
  if (safe < 60) return `${safe}s`;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

/**
 * Deduplicates Fix Actions and computes an accurate heading matching the actual rendered item count.
 */
export function normalizeFixActionsDisplay(
  rawActions: readonly string[] | null | undefined
): { items: string[]; headingLabel: string } {
  const seen = new Set<string>();
  const items: string[] = [];
  for (const raw of rawActions || []) {
    const clean = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(clean);
    if (items.length >= 3) break;
  }
  const count = items.length;
  const headingLabel =
    count === 3
      ? 'Top 3 Fix Actions'
      : count === 1
        ? 'Top 1 Fix Action'
        : count > 1
          ? `Top ${count} Fix Actions`
          : 'Fix Actions';
  return { items, headingLabel };
}
