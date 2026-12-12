import { Readable } from 'node:stream';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import express, { type Response } from 'express';
import {
  getTrustedClientIp,
  requireVerifiedUserOrGuest,
  type AuthRequest,
} from '../middleware/auth.ts';
import { getR2Config, isAllowedMediaSourceHost } from '../services/r2Media.ts';
import {
  getAudioTrackReels,
  pullAudioLibrary,
  pullCreatorDnaAudioMix,
  queryAudioLibrary,
  recordServerClipDownloadStat,
  resolveAudioStreamSource,
  toggleUserSavedAudio,
} from '../services/audioLibraryService.ts';
import {
  sanitizeAudioDownloadFilename,
  sanitizeAudioId,
} from '../utils/audioLibraryUtils.ts';
import { safeFetchPublicUrl } from '../utils/ssrfGuard.ts';

const AUDIO_STREAM_RATE_WINDOW_MS = 60_000;
const AUDIO_STREAM_RATE_MAX_PER_IP = 120;
const audioStreamRateByIp = new Map<string, { count: number; resetAt: number }>();

function checkAudioStreamRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = audioStreamRateByIp.get(ip);
  if (!entry || entry.resetAt <= now) {
    audioStreamRateByIp.set(ip, { count: 1, resetAt: now + AUDIO_STREAM_RATE_WINDOW_MS });
    return true;
  }
  if (entry.count >= AUDIO_STREAM_RATE_MAX_PER_IP) return false;
  entry.count += 1;
  return true;
}

function getAuthenticatedUserId(req: AuthRequest): string {
  return String(req.verifiedActor?.id || req.user?.uid || '').trim();
}

function parseOptionalInt(
  raw: unknown,
  opts?: { min?: number; max?: number }
): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  const trimmed = String(raw).trim();
  if (!trimmed) return undefined;
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return undefined;
  const rounded = Math.round(num);
  if (opts?.min !== undefined && rounded < opts.min) return opts.min;
  if (opts?.max !== undefined && rounded > opts.max) return opts.max;
  return rounded;
}

function isAllowedAudioMediaHost(hostname: string): boolean {
  const clean = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (!clean) return false;
  if (isAllowedMediaSourceHost(clean)) return true;
  if (
    clean === 'itunes.apple.com' ||
    clean.endsWith('.itunes.apple.com') ||
    clean === 'mzstatic.com' ||
    clean.endsWith('.mzstatic.com')
  ) {
    return true;
  }
  try {
    const r2Base = getR2Config().publicBaseUrl;
    if (r2Base) {
      const r2Host = new URL(r2Base).hostname.trim().toLowerCase().replace(/\.$/, '');
      if (r2Host && clean === r2Host) return true;
    }
  } catch {
    // ignore invalid R2_PUBLIC_BASE_URL
  }
  return false;
}

function classifyAudioRouteError(err: unknown): { status: number; error: string; code: string } {
  const raw = err instanceof Error ? err.message : String(err || 'Unexpected audio server error.');
  const lower = raw.toLowerCase();
  if (
    lower.includes('supabase_secret_key') ||
    lower.includes('scrapecreators_api_key') ||
    lower.includes('not configured')
  ) {
    return { status: 503, error: raw, code: 'AUDIO_BACKEND_UNCONFIGURED' };
  }
  if (
    lower.includes('invalid instagram') ||
    lower.includes('provide a valid') ||
    lower.includes('provide a song')
  ) {
    return { status: 400, error: raw, code: 'INVALID_AUDIO_INPUT' };
  }
  if (lower.includes('authentication required')) {
    return { status: 401, error: raw, code: 'AUTH_REQUIRED' };
  }
  if (lower.includes('scrapecreators') && lower.includes('429')) {
    return {
      status: 429,
      error: 'ScrapeCreators rate limit reached. Please wait a moment and try again.',
      code: 'RATE_LIMITED',
    };
  }
  return {
    status: 500,
    error: raw.slice(0, 320),
    code: 'AUDIO_OPERATION_FAILED',
  };
}

function resolveAudioContentType(upstreamHeader: string | null | undefined, isDownload: boolean): string {
  const normalized = String(upstreamHeader || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (normalized.startsWith('audio/')) return normalized;
  if (!isDownload && normalized.startsWith('video/')) return normalized;
  return 'audio/mp4';
}

async function handleAudioMediaProxy(
  req: AuthRequest,
  res: Response,
  opts: { isDownload: boolean }
) {
  const ip = getTrustedClientIp(req);
  if (!checkAudioStreamRateLimit(ip)) {
    return res.status(429).json({
      error: 'Too many audio stream requests. Please wait a moment.',
      code: 'RATE_LIMITED',
    });
  }

  const audioId = sanitizeAudioId(req.params.audio_id);
  if (!audioId) {
    return res.status(400).json({
      error: 'Invalid Instagram audio_id.',
      code: 'INVALID_AUDIO_ID',
    });
  }

  try {
    const forceFresh = req.query.fresh === '1' || req.query.fresh === 'true';
    let resolved = await resolveAudioStreamSource(audioId, { forceRefresh: forceFresh });
    if (!resolved) {
      return res.status(404).json({
        error: 'Audio stream unavailable from Instagram for this track',
        code: 'AUDIO_UNAVAILABLE',
      });
    }

    const rawRange =
      !opts.isDownload && typeof req.headers.range === 'string' ? req.headers.range.trim() : '';
    const safeRange = /^bytes=\d*-\d*(,\s*\d*-\d*)*$/i.test(rawRange) ? rawRange : '';

    const buildHeaders = (): Record<string, string> => {
      const headers: Record<string, string> = {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: '*/*',
      };
      if (safeRange) headers.Range = safeRange;
      return headers;
    };

    let { response: upstreamRes } = await safeFetchPublicUrl(resolved.streamUrl, {
      method: 'GET',
      headers: buildHeaders(),
      maxRedirects: 5,
      timeoutMs: 25_000,
      allowedHostCheck: isAllowedAudioMediaHost,
    });

    const isNonAudioDownloadResponse = (resp: globalThis.Response): boolean => {
      if (!opts.isDownload) return false;
      const ct = String(resp.headers.get('content-type') || '').toLowerCase();
      return ct.includes('application/json') || ct.includes('text/html') || ct.includes('text/plain');
    };

    // Self-heal ONCE if cached Instagram CDN URL expired (403/404/410) or returned an HTML/JSON error page
    if (
      (upstreamRes.status === 403 ||
        upstreamRes.status === 404 ||
        upstreamRes.status === 410 ||
        isNonAudioDownloadResponse(upstreamRes)) &&
      !resolved.refreshed &&
      !forceFresh
    ) {
      try {
        await upstreamRes.body?.cancel();
      } catch {
        // ignore body cancel errors
      }

      if (
        resolved.mode === 'r2' &&
        resolved.track.audio_stream_url &&
        resolved.track.audio_stream_url.trim() &&
        resolved.track.audio_stream_url.trim() !== resolved.streamUrl
      ) {
        resolved = {
          mode: 'upstream',
          streamUrl: resolved.track.audio_stream_url.trim(),
          track: resolved.track,
          refreshed: true,
        };
      } else {
        const refreshed = await resolveAudioStreamSource(audioId, { forceRefresh: true });
        if (refreshed) {
          resolved = refreshed;
        }
      }

      ({ response: upstreamRes } = await safeFetchPublicUrl(resolved.streamUrl, {
        method: 'GET',
        headers: buildHeaders(),
        maxRedirects: 5,
        timeoutMs: 25_000,
        allowedHostCheck: isAllowedAudioMediaHost,
      }));
    }

    if ((!upstreamRes.ok && upstreamRes.status !== 206) || isNonAudioDownloadResponse(upstreamRes)) {
      try {
        await upstreamRes.body?.cancel();
      } catch {
        // ignore
      }
      return res.status(404).json({
        error: 'Audio stream expired — try refreshing or Download Clip',
        code: 'AUDIO_UNAVAILABLE',
      });
    }

    res.status(!opts.isDownload && upstreamRes.status === 206 ? 206 : 200);
    res.setHeader(
      'Content-Type',
      resolveAudioContentType(upstreamRes.headers.get('content-type'), opts.isDownload)
    );

    const contentLength = upstreamRes.headers.get('content-length');
    if (contentLength) res.setHeader('Content-Length', contentLength);

    if (opts.isDownload) {
      const { asciiFilename, utf8Filename } = sanitizeAudioDownloadFilename(
        resolved.track.artist,
        resolved.track.title
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${asciiFilename}"; filename*=UTF-8''${encodeURIComponent(utf8Filename)}`
      );
    } else {
      const contentRange = upstreamRes.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      res.setHeader('Accept-Ranges', upstreamRes.headers.get('accept-ranges') || 'bytes');
    }

    res.setHeader('Cache-Control', 'private, max-age=300');

    if (!upstreamRes.body) {
      return res.end();
    }

    const nodeStream = Readable.fromWeb(
      upstreamRes.body as unknown as NodeWebReadableStream<Uint8Array>
    );
    const cleanup = () => {
      if (!nodeStream.destroyed) nodeStream.destroy();
    };
    req.on('close', cleanup);
    nodeStream.on('error', (streamErr) => {
      console.warn(
        `[AudioProxy] Stream pipe error for ${audioId}:`,
        streamErr instanceof Error ? streamErr.message : streamErr
      );
      if (!res.headersSent) {
        res.status(502).json({
          error: 'Audio stream interrupted.',
          code: 'AUDIO_STREAM_INTERRUPTED',
        });
      } else if (!res.writableEnded) {
        res.end();
      }
    });
    nodeStream.pipe(res);
    return;
  } catch (err) {
    if (res.headersSent) {
      if (!res.writableEnded) res.end();
      return;
    }
    const { status, error, code } = classifyAudioRouteError(err);
    if (status === 503 || status === 400 || status === 429) {
      return res.status(status).json({ error, code });
    }
    return res.status(404).json({
      error: 'Audio stream unavailable from Instagram for this track',
      code: 'AUDIO_UNAVAILABLE',
    });
  }
}

export function createAudioLibraryRouter() {
  const router = express.Router();

  /**
   * GET /api/audio/library?q=&sort=trending|most_used|newest|saved&limit=30&offset=0
   * Zero-credit read of `public.global_audio_tracks` annotated with `is_saved`.
   */
  router.get(
    '/api/audio/library',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = getAuthenticatedUserId(req) || 'guest';
        const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 160) : '';
        const sort = typeof req.query.sort === 'string' ? req.query.sort : 'trending';
        const limit = parseOptionalInt(req.query.limit, { min: 1, max: 100 }) ?? 30;
        const page = parseOptionalInt(req.query.page, { min: 1, max: 500 });
        const explicitOffset = parseOptionalInt(req.query.offset, { min: 0, max: 10_000 });
        const offset =
          explicitOffset !== undefined
            ? explicitOffset
            : page !== undefined
              ? (page - 1) * limit
              : 0;
        const includeOriginalAudio =
          req.query.include_original === '1' || req.query.include_original === 'true';

        const result = await queryAudioLibrary({
          userId,
          q,
          sort,
          limit,
          offset,
          includeOriginalAudio,
        });
        return res.json(result);
      } catch (err) {
        const { status, error, code } = classifyAudioRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * POST /api/audio/pull
   * Body: { query?, mode?: "search" | "trending" | "link", url?, force?, page?, excludeIds?, includeOriginalAudio? }
   */
  router.post(
    '/api/audio/pull',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = getAuthenticatedUserId(req) || 'guest';
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const query = typeof body.query === 'string' ? body.query.trim().slice(0, 240) : undefined;
        const mode = typeof body.mode === 'string' ? body.mode.trim().toLowerCase() : 'search';
        const url = typeof body.url === 'string' ? body.url.trim().slice(0, 500) : undefined;
        const force = body.force === true;
        const page = parseOptionalInt(body.page, { min: 1, max: 50 }) ?? 1;
        const excludeIds = Array.isArray(body.excludeIds)
          ? body.excludeIds
              .filter((id): id is string => typeof id === 'string')
              .slice(0, 300)
          : undefined;
        const includeOriginalAudio =
          body.includeOriginalAudio === true || body.include_original === true;

        const result = await pullAudioLibrary({
          userId,
          query,
          mode,
          url,
          force,
          page,
          excludeIds,
          includeOriginalAudio,
        });
        return res.json(result);
      } catch (err) {
        const { status, error, code } = classifyAudioRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * POST /api/audio/:audio_id/save
   * Toggles (or explicitly sets) saved bookmark in `public.user_saved_audio`.
   */
  router.post(
    '/api/audio/:audio_id/save',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = getAuthenticatedUserId(req) || 'guest';
        const audioId = sanitizeAudioId(req.params.audio_id);
        if (!audioId) {
          return res.status(400).json({
            error: 'Invalid Instagram audio_id.',
            code: 'INVALID_AUDIO_ID',
          });
        }
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
          saved?: unknown;
        };
        const explicitSaved =
          typeof body.saved === 'boolean' ? body.saved : undefined;
        const result = await toggleUserSavedAudio({
          userId,
          audioId,
          ...(explicitSaved !== undefined ? { saved: explicitSaved } : {}),
        });
        return res.json(result);
      } catch (err) {
        const { status, error, code } = classifyAudioRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * DELETE /api/audio/:audio_id/save
   * Removes saved bookmark from `public.user_saved_audio`.
   */
  router.delete(
    '/api/audio/:audio_id/save',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = getAuthenticatedUserId(req) || 'guest';
        const audioId = sanitizeAudioId(req.params.audio_id);
        if (!audioId) {
          return res.status(400).json({
            error: 'Invalid Instagram audio_id.',
            code: 'INVALID_AUDIO_ID',
          });
        }
        const result = await toggleUserSavedAudio({ userId, audioId, saved: false });
        return res.json(result);
      } catch (err) {
        const { status, error, code } = classifyAudioRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * GET /api/audio/:audio_id/reels
   * Returns Reels using `:audio_id` (Supabase first, <= 1 ScrapeCreators call fallback).
   */
  router.get(
    '/api/audio/:audio_id/reels',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = getAuthenticatedUserId(req) || 'guest';
        const audioId = sanitizeAudioId(req.params.audio_id);
        if (!audioId) {
          return res.status(400).json({
            error: 'Invalid Instagram audio_id.',
            code: 'INVALID_AUDIO_ID',
          });
        }
        const result = await getAudioTrackReels({ userId, audioId });
        return res.json(result);
      } catch (err) {
        const { status, error, code } = classifyAudioRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * GET /api/audio/:audio_id/stream
   * Self-healing inline audio stream proxy with HTTP Range support (`206`).
   */
  router.get('/api/audio/:audio_id/stream', (req: AuthRequest, res: Response) =>
    handleAudioMediaProxy(req, res, { isDownload: false })
  );

  /**
   * GET /api/audio/:audio_id/download
   * Self-healing direct `.m4a` download proxy with sanitized `Content-Disposition`.
   */
  router.get('/api/audio/:audio_id/download', (req: AuthRequest, res: Response) =>
    handleAudioMediaProxy(req, res, { isDownload: true })
  );

  /**
   * POST /api/sounds/dna-mix
   * Creator DNA AI Music Discovery (bounded <= 2 ScrapeCreators credits + free iTunes catalog + cached pagination).
   */
  router.post(
    '/api/sounds/dna-mix',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = getAuthenticatedUserId(req) || 'guest';
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const dna =
          body.dna && typeof body.dna === 'object'
            ? (body.dna as Record<string, unknown>)
            : undefined;
        const force = body.force === true;
        const page = parseOptionalInt(body.page, { min: 1, max: 50 }) ?? 1;
        const limit = parseOptionalInt(body.limit, { min: 1, max: 50 }) ?? 20;
        const excludeIds = Array.isArray(body.excludeIds)
          ? body.excludeIds
              .filter((id): id is string => typeof id === 'string')
              .slice(0, 300)
          : undefined;
        const includeOriginalAudio =
          body.includeOriginalAudio === true || body.include_original === true;

        const result = await pullCreatorDnaAudioMix({
          userId,
          dna,
          force,
          page,
          limit,
          excludeIds,
          includeOriginalAudio,
        });
        return res.json(result);
      } catch (err) {
        const { status, error, code } = classifyAudioRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * POST /api/sounds/clip-stat
   * Records an anonymized 2s-bucketed clip download segment so tracks surface "Most Downloaded" hotspots.
   */
  router.post(
    '/api/sounds/clip-stat',
    requireVerifiedUserOrGuest,
    (req: AuthRequest, res: Response) => {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const audioId = sanitizeAudioId(body.audioId);
      const startSec = Number(body.startSec);
      const endSec = Number(body.endSec);

      if (!audioId || !Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec <= startSec) {
        return res.status(400).json({
          error: 'Valid audioId, startSec, and endSec are required.',
          code: 'INVALID_CLIP_STAT',
        });
      }

      const hotspot = recordServerClipDownloadStat(audioId, startSec, endSec);
      return res.json({
        audio_id: audioId,
        most_downloaded_segment: hotspot,
      });
    }
  );

  /**
   * GET /api/sounds/audio-proxy?url=...
   * Same-origin SSRF-allowlisted audio proxy for client-side Web Audio waveform analysis & beat clip trimming.
   */
  router.get('/api/sounds/audio-proxy', async (req: AuthRequest, res: Response) => {
    const ip = getTrustedClientIp(req);
    if (!checkAudioStreamRateLimit(ip)) {
      return res.status(429).json({
        error: 'Too many audio proxy requests. Please wait a moment.',
        code: 'RATE_LIMITED',
      });
    }

    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl || rawUrl.length > 2048) {
      return res.status(400).json({
        error: 'A valid audio URL is required.',
        code: 'INVALID_AUDIO_URL',
      });
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      return res.status(400).json({
        error: 'Malformed audio URL.',
        code: 'INVALID_AUDIO_URL',
      });
    }

    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      return res.status(400).json({
        error: 'Only http/https audio URLs are permitted.',
        code: 'INVALID_AUDIO_URL',
      });
    }

    if (!isAllowedAudioMediaHost(parsedUrl.hostname)) {
      return res.status(403).json({
        error: 'Audio host is not in the permitted media allowlist.',
        code: 'AUDIO_HOST_FORBIDDEN',
      });
    }

    try {
      const rawRange = typeof req.headers.range === 'string' ? req.headers.range.trim() : '';
      const safeRange = /^bytes=\d*-\d*(,\s*\d*-\d*)*$/i.test(rawRange) ? rawRange : '';
      const headers: Record<string, string> = {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: '*/*',
      };
      if (safeRange) headers.Range = safeRange;

      const { response: upstreamRes } = await safeFetchPublicUrl(parsedUrl.toString(), {
        method: 'GET',
        headers,
        maxRedirects: 5,
        timeoutMs: 25_000,
        allowedHostCheck: isAllowedAudioMediaHost,
      });

      if (!upstreamRes.ok && upstreamRes.status !== 206) {
        try {
          await upstreamRes.body?.cancel();
        } catch {
          // ignore
        }
        return res.status(404).json({
          error: 'Audio preview unavailable from upstream host.',
          code: 'AUDIO_UNAVAILABLE',
        });
      }

      const contentLength = upstreamRes.headers.get('content-length');
      const parsedLen = contentLength ? Number(contentLength) : 0;
      if (Number.isFinite(parsedLen) && parsedLen > 35 * 1024 * 1024) {
        try {
          await upstreamRes.body?.cancel();
        } catch {
          // ignore
        }
        return res.status(413).json({
          error: 'Audio file exceeds proxy safety limit.',
          code: 'AUDIO_TOO_LARGE',
        });
      }

      res.status(upstreamRes.status === 206 ? 206 : 200);
      res.setHeader(
        'Content-Type',
        resolveAudioContentType(upstreamRes.headers.get('content-type'), false)
      );
      if (contentLength) res.setHeader('Content-Length', contentLength);
      const contentRange = upstreamRes.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      res.setHeader('Accept-Ranges', upstreamRes.headers.get('accept-ranges') || 'bytes');
      res.setHeader('Cache-Control', 'private, max-age=300');

      if (!upstreamRes.body) {
        return res.end();
      }

      const nodeStream = Readable.fromWeb(
        upstreamRes.body as unknown as NodeWebReadableStream<Uint8Array>
      );
      const cleanup = () => {
        if (!nodeStream.destroyed) nodeStream.destroy();
      };
      req.on('close', cleanup);
      nodeStream.on('error', () => {
        if (!res.headersSent) {
          res.status(502).json({
            error: 'Audio proxy stream interrupted.',
            code: 'AUDIO_STREAM_INTERRUPTED',
          });
        } else if (!res.writableEnded) {
          res.end();
        }
      });
      nodeStream.pipe(res);
      return;
    } catch {
      if (res.headersSent) {
        if (!res.writableEnded) res.end();
        return;
      }
      return res.status(404).json({
        error: 'Audio stream unavailable from upstream host.',
        code: 'AUDIO_UNAVAILABLE',
      });
    }
  });

  return router;
}
