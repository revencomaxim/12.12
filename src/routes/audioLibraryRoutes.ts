import { spawn } from 'node:child_process';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import express, { type Response } from 'express';
import {
  getTrustedClientIp,
  requireVerifiedUserOrGuest,
  type AuthRequest,
} from '../middleware/auth.ts';
import {
  getAudioTrackReels,
  isAllowedAudioMediaHost,
  pullAudioLibrary,
  pullCreatorDnaAudioMix,
  queryAudioLibrary,
  recordServerClipDownloadStat,
  resolvePlayableAudioSource,
  toggleUserSavedAudio,
} from '../services/audioLibraryService.ts';
import {
  sanitizeAudioDownloadFilename,
  sanitizeAudioId,
} from '../utils/audioLibraryUtils.ts';
import {
  AllScrapeCreatorsKeysExhaustedError,
  AllScrapeCreatorsKeysRateLimitedError,
} from '../../server/scrapeCreatorsPool.ts';
import { AllIgProvidersExhaustedError } from '../../server/services/igProviders/types.ts';

import { setBoundedMapEntry } from '../utils/boundedMap.ts';

const AUDIO_STREAM_RATE_WINDOW_MS = 60_000;
const AUDIO_STREAM_RATE_MAX_PER_IP = 120;
const AUDIO_STREAM_RATE_MAX_ENTRIES = 5_000;
const audioStreamRateByIp = new Map<string, { count: number; resetAt: number }>();

function checkAudioStreamRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = audioStreamRateByIp.get(ip);
  if (!entry || entry.resetAt <= now) {
    setBoundedMapEntry(
      audioStreamRateByIp,
      ip,
      { count: 1, resetAt: now + AUDIO_STREAM_RATE_WINDOW_MS },
      AUDIO_STREAM_RATE_MAX_ENTRIES,
      (v) => v.resetAt <= now
    );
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


function classifyAudioRouteError(err: unknown): { status: number; error: string; code: string } {
  if (err instanceof AllScrapeCreatorsKeysRateLimitedError) {
    return {
      status: 429,
      error: err.message,
      code: err.code,
    };
  }
  if (err instanceof AllIgProvidersExhaustedError) {
    return {
      status: 402,
      error: err.message,
      code: err.code,
    };
  }
  if (err instanceof AllScrapeCreatorsKeysExhaustedError) {
    return {
      status: 402,
      error: err.message,
      code: err.code,
    };
  }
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
  if (normalized === 'audio/x-m4p' || normalized === 'audio/x-m4a' || normalized === 'audio/m4a') {
    return 'audio/mp4';
  }
  if (normalized.startsWith('audio/')) return normalized;
  if (!isDownload && normalized.startsWith('video/')) return normalized;
  return 'audio/mp4';
}

const MAX_WAV_TRANSCODE_BYTES = 96 * 1024 * 1024;
const WAV_TRANSCODE_TIMEOUT_MS = 25_000;

async function transcodeUpstreamResponseToWavBuffer(
  upstreamRes: globalThis.Response
): Promise<Buffer> {
  if (!upstreamRes.body) {
    throw new Error('Upstream audio stream was empty.');
  }

  return await new Promise<Buffer>((resolve, reject) => {
    const ffmpeg = spawn(
      'ffmpeg',
      ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-f', 'wav', '-acodec', 'pcm_s16le', 'pipe:1'],
      { stdio: ['pipe', 'pipe', 'pipe'] }
    );

    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const finishErr = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ffmpeg.kill('SIGKILL');
      } catch {
        // ignore
      }
      reject(err);
    };

    const timer = setTimeout(() => {
      finishErr(new Error('WAV transcoding timed out.'));
    }, WAV_TRANSCODE_TIMEOUT_MS);

    ffmpeg.on('error', (err) => {
      finishErr(err instanceof Error ? err : new Error(String(err)));
    });

    ffmpeg.stdout.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_WAV_TRANSCODE_BYTES) {
        finishErr(new Error('WAV output exceeded safe size limit.'));
        return;
      }
      outChunks.push(chunk);
    });

    ffmpeg.stderr.on('data', (chunk: Buffer) => {
      if (errChunks.length < 16) errChunks.push(chunk);
    });

    ffmpeg.on('close', (code) => {
      if (settled) return;
      clearTimeout(timer);
      const wavBuf = Buffer.concat(outChunks);
      if (code === 0 && wavBuf.length >= 44 && wavBuf.subarray(0, 4).toString('ascii') === 'RIFF') {
        settled = true;
        resolve(wavBuf);
      } else {
        settled = true;
        const stderrText = Buffer.concat(errChunks).toString('utf8').trim().slice(0, 200);
        reject(new Error(stderrText || `ffmpeg exited with code ${code ?? -1}`));
      }
    });

    const nodeStream = Readable.fromWeb(
      upstreamRes.body as unknown as NodeWebReadableStream<Uint8Array>
    );
    nodeStream.on('error', (err) => {
      finishErr(err instanceof Error ? err : new Error(String(err)));
    });
    ffmpeg.stdin.on('error', () => {
      // Ignore EPIPE when ffmpeg closes stdin early
    });
    nodeStream.pipe(ffmpeg.stdin);
  });
}

async function pipeResolvedAudioResponse(
  req: AuthRequest,
  res: Response,
  resolved: NonNullable<Awaited<ReturnType<typeof resolvePlayableAudioSource>>>,
  opts: { isDownload: boolean; hasSafeRange: boolean; logLabel: string; format?: 'm4a' | 'wav' }
) {
  const upstreamRes = resolved.response;

  if (req.aborted || res.destroyed) {
    void upstreamRes.body?.cancel().catch(() => undefined);
    return;
  }

  if (opts.isDownload && opts.format === 'wav') {
    const wavBuffer = await transcodeUpstreamResponseToWavBuffer(upstreamRes);
    if (req.aborted || res.destroyed) return;
    const { asciiFilename, utf8Filename } = sanitizeAudioDownloadFilename(
      resolved.artist || resolved.track?.artist || '',
      resolved.title || resolved.track?.title || 'audio',
      'wav'
    );
    res.status(200);
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Content-Length', String(wavBuffer.length));
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${asciiFilename}"; filename*=UTF-8''${encodeURIComponent(utf8Filename)}`
    );
    res.setHeader('Cache-Control', 'private, max-age=300');
    return res.end(wavBuffer);
  }

  const isPartial = !opts.isDownload && opts.hasSafeRange && upstreamRes.status === 206;
  res.status(isPartial ? 206 : 200);
  res.setHeader(
    'Content-Type',
    resolveAudioContentType(upstreamRes.headers.get('content-type'), opts.isDownload)
  );

  const contentLength = upstreamRes.headers.get('content-length');
  if (contentLength) res.setHeader('Content-Length', contentLength);

  if (opts.isDownload) {
    const { asciiFilename, utf8Filename } = sanitizeAudioDownloadFilename(
      resolved.artist || resolved.track?.artist || '',
      resolved.title || resolved.track?.title || 'audio',
      'm4a'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${asciiFilename}"; filename*=UTF-8''${encodeURIComponent(utf8Filename)}`
    );
    res.setHeader('Cache-Control', 'private, max-age=300');
  } else {
    const contentRange = upstreamRes.headers.get('content-range');
    if (isPartial && contentRange) res.setHeader('Content-Range', contentRange);
    res.setHeader('Accept-Ranges', upstreamRes.headers.get('accept-ranges') || 'bytes');
    res.setHeader(
      'Cache-Control',
      isPartial ? 'private, max-age=300' : 'public, max-age=3600'
    );
  }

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
  res.on('close', () => {
    if (!res.writableFinished) cleanup();
  });
  nodeStream.on('error', (streamErr) => {
    console.warn(
      `[AudioProxy] Stream pipe error for ${opts.logLabel}:`,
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
    const wantFullBuffer = req.query.full === '1' || req.query.full === 'true';
    const rawRange =
      !opts.isDownload && !wantFullBuffer && typeof req.headers.range === 'string'
        ? req.headers.range.trim()
        : '';
    const safeRange = /^bytes=\d*-\d*(,\s*\d*-\d*)*$/i.test(rawRange) ? rawRange : '';

    const titleHint = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 200) : '';
    const artistHint =
      typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 200) : '';
    const urlHint = typeof req.query.url === 'string' ? req.query.url.trim().slice(0, 2048) : '';

    const resolved = await resolvePlayableAudioSource({
      trackId: audioId,
      url: urlHint || undefined,
      title: titleHint || undefined,
      artist: artistHint || undefined,
      rangeHeader: safeRange || undefined,
      forceRefresh: forceFresh,
    });

    if (!resolved) {
      return res.status(404).json({
        error: 'Audio stream expired — try refreshing or Download Clip',
        code: 'AUDIO_UNAVAILABLE',
      });
    }

    const requestedFormat: 'm4a' | 'wav' =
      opts.isDownload && String(req.query.format || '').trim().toLowerCase() === 'wav'
        ? 'wav'
        : 'm4a';

    return await pipeResolvedAudioResponse(req, res, resolved, {
      isDownload: opts.isDownload,
      hasSafeRange: Boolean(safeRange),
      logLabel: audioId,
      format: requestedFormat,
    });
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
      error: 'Audio stream unavailable for this track',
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
        const sessionSeed =
          typeof req.query.session_seed === 'string'
            ? req.query.session_seed.trim().slice(0, 80)
            : undefined;
        const recentSeenRaw =
          typeof req.query.recent_seen === 'string' ? req.query.recent_seen : '';
        const recentSeenIds = recentSeenRaw
          ? recentSeenRaw
              .split(',')
              .map((s) => sanitizeAudioId(s))
              .filter((id): id is string => Boolean(id))
              .slice(0, 30)
          : undefined;

        const result = await queryAudioLibrary({
          userId,
          q,
          sort,
          limit,
          offset,
          includeOriginalAudio,
          sessionSeed,
          recentSeenIds,
          enableBackgroundRefresh: !q.trim() && offset === 0 && sort !== 'saved',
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
   * GET /api/sounds/audio-proxy?url=...&trackId=...&title=...&artist=...
   * Unified SSRF-allowlisted audio proxy for Web Audio waveform analysis & beat clip trimming,
   * sharing automatic R2 -> stored URL -> iTunes Search API fallback with `/api/audio/:id/stream`.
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
    const trackId = typeof req.query.trackId === 'string' ? req.query.trackId.trim() : '';
    const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 200) : '';
    const artist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 200) : '';

    if (rawUrl.length > 2048) {
      return res.status(400).json({
        error: 'Audio URL exceeds maximum length.',
        code: 'INVALID_AUDIO_URL',
      });
    }

    if (!rawUrl && !trackId && !title) {
      return res.status(400).json({
        error: 'A valid audio URL, trackId, or title is required.',
        code: 'INVALID_AUDIO_URL',
      });
    }

    // Validate explicit external URLs (relative `/api/audio/:id/stream` paths are handled cleanly by resolvePlayableAudioSource)
    if (rawUrl && !rawUrl.startsWith('/')) {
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
    }

    try {
      const wantFullBuffer = req.query.full === '1' || req.query.full === 'true';
      const rawRange =
        !wantFullBuffer && typeof req.headers.range === 'string' ? req.headers.range.trim() : '';
      const safeRange = /^bytes=\d*-\d*(,\s*\d*-\d*)*$/i.test(rawRange) ? rawRange : '';

      const resolved = await resolvePlayableAudioSource({
        trackId: trackId || undefined,
        url: rawUrl || undefined,
        title: title || undefined,
        artist: artist || undefined,
        rangeHeader: safeRange || undefined,
      });

      if (!resolved) {
        return res.status(404).json({
          error: 'Audio preview unavailable from upstream host.',
          code: 'AUDIO_UNAVAILABLE',
        });
      }

      return pipeResolvedAudioResponse(req, res, resolved, {
        isDownload: false,
        hasSafeRange: Boolean(safeRange),
        logLabel: trackId || title || 'audio-proxy',
      });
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
