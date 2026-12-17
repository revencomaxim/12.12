import crypto from 'node:crypto';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import type { Request, Response } from 'express';
import ffmpegStaticPath from 'ffmpeg-static';
import {
  clearResolvedStreamCacheEntry,
  ReelStreamUnavailableError,
  resolveReelStreamSource,
  STREAM_SCRAPECREATORS_TIMEOUT_MS,
} from '../src/services/reelsDatabaseService.ts';
import { isAllowedMediaSourceHost } from '../src/services/r2Media.ts';
import { safeFetchPublicUrl } from '../src/utils/ssrfGuard.ts';
import {
  buildCleanUpstreamVideoHeaders,
  isInstagramCdnUrlExpired,
  isValidDirectR2VideoUrl,
  isValidUpstreamVideoResponse,
  unescapeInstagramMediaUrl,
} from './reelMediaResolver.ts';

export type ResolvedReelStreamSource = Awaited<ReturnType<typeof resolveReelStreamSource>>;

class ReelDownloadMediaError extends Error {
  public readonly statusCode: number;
  public readonly code: 'REEL_NOT_FOUND' | 'MEDIA_UNAVAILABLE';
  constructor(message: string, statusCode: number, code: 'REEL_NOT_FOUND' | 'MEDIA_UNAVAILABLE') {
    super(message);
    this.name = 'ReelDownloadMediaError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export type ReelDownloadMode = 'full' | 'video' | 'audio';

export const MAX_REEL_DOWNLOAD_BYTES = 100 * 1024 * 1024; // 100 MB
export const REEL_DOWNLOAD_TIMEOUT_MS = 30_000; // 30s
export const MAX_CONCURRENT_FFMPEG_JOBS = 3;
export const REEL_DOWNLOAD_TEMP_PREFIX = 'youtumax-dl-';

export interface ResolvedFfmpegBinary {
  path: string;
  source: 'env' | 'system' | 'ffmpeg-static';
}

export interface ReelDownloadDependencies {
  resolveReelSource?: (
    shortcode: string,
    options: { forceFresh: boolean }
  ) => Promise<ResolvedReelStreamSource>;
  fetchUpstreamMedia?: (
    url: string,
    options: { timeoutMs: number; signal?: AbortSignal }
  ) => Promise<globalThis.Response>;
  isAllowedSourceUrl?: (url: string) => boolean;
  resolveFfmpeg?: () => ResolvedFfmpegBinary | null;
  semaphore?: FfmpegConcurrencySemaphore;
  tempDir?: string;
  maxBytes?: number;
  timeoutMs?: number;
  forceAudioFallbackCopy?: boolean;
}

export class FfmpegConcurrencySemaphore {
  private active = 0;
  public readonly maxConcurrent: number;

  constructor(maxConcurrent = MAX_CONCURRENT_FFMPEG_JOBS) {
    this.maxConcurrent = Math.max(1, Math.floor(maxConcurrent));
  }

  get activeCount(): number {
    return this.active;
  }

  tryAcquire(): (() => void) | null {
    if (this.active >= this.maxConcurrent) {
      return null;
    }
    this.active += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.active = Math.max(0, this.active - 1);
    };
  }
}

export const defaultFfmpegSemaphore = new FfmpegConcurrencySemaphore(MAX_CONCURRENT_FFMPEG_JOBS);

let cachedFfmpegBinary: ResolvedFfmpegBinary | null | undefined = undefined;

function isExecutableFile(filePath: string | null | undefined): filePath is string {
  if (!filePath || typeof filePath !== 'string' || !filePath.trim()) return false;
  try {
    fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function resetFfmpegBinaryCacheForTests(): void {
  cachedFfmpegBinary = undefined;
}

export function resolveFfmpegBinary(): ResolvedFfmpegBinary | null {
  if (cachedFfmpegBinary !== undefined) {
    return cachedFfmpegBinary;
  }

  const envPath = (process.env.FFMPEG_PATH || '').trim();
  if (envPath && isExecutableFile(envPath)) {
    cachedFfmpegBinary = { path: envPath, source: 'env' };
    return cachedFfmpegBinary;
  }

  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore', timeout: 3000 });
    cachedFfmpegBinary = { path: 'ffmpeg', source: 'system' };
    return cachedFfmpegBinary;
  } catch {
    // System ffmpeg not installed on PATH — fall back to bundled ffmpeg-static
  }

  const bundledPath = typeof ffmpegStaticPath === 'string' ? ffmpegStaticPath : '';
  if (isExecutableFile(bundledPath)) {
    cachedFfmpegBinary = { path: bundledPath, source: 'ffmpeg-static' };
    return cachedFfmpegBinary;
  }

  cachedFfmpegBinary = null;
  return null;
}

export function parseDownloadMode(raw: unknown): ReelDownloadMode | null {
  const normalized = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (normalized === 'full' || normalized === 'video' || normalized === 'audio') {
    return normalized;
  }
  return null;
}

export function isValidReelShortcode(raw: string): boolean {
  return raw.length > 0 && raw.length <= 128 && /^[A-Za-z0-9_-]+$/.test(raw);
}

export function sanitizeDownloadFilenamePart(
  raw: string | null | undefined,
  fallback: string,
  maxLength = 40
): string {
  const withoutAt = String(raw || '').replace(/^@+/, '');
  const asciiSafe = withoutAt.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, maxLength);
  return asciiSafe || fallback;
}

export function buildDownloadFilename(
  creatorHandle: string | null | undefined,
  shortcode: string,
  mode: ReelDownloadMode,
  audioExt: 'mp3' | 'm4a' = 'mp3'
): string {
  const handlePart = sanitizeDownloadFilenamePart(creatorHandle, 'creator', 32);
  const codePart = sanitizeDownloadFilenamePart(shortcode, 'reel', 48);
  if (mode === 'video') {
    return `${handlePart}-${codePart}-video-only.mp4`;
  }
  if (mode === 'audio') {
    return `${handlePart}-${codePart}-audio.${audioExt}`;
  }
  return `${handlePart}-${codePart}.mp4`;
}

function defaultIsAllowedDownloadSourceUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    return isAllowedMediaSourceHost(parsed.hostname);
  } catch {
    return false;
  }
}

class DownloadByteLimitError extends Error {
  public readonly maxBytes: number;
  constructor(maxBytes: number) {
    super(`Media exceeds maximum download size of ${Math.round(maxBytes / (1024 * 1024))} MB.`);
    this.name = 'DownloadByteLimitError';
    this.maxBytes = maxBytes;
  }
}

function createByteLimitTransform(maxBytes: number): Transform {
  let received = 0;
  return new Transform({
    transform(chunk: Buffer | string, _encoding, callback) {
      const len = Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(chunk);
      received += len;
      if (received > maxBytes) {
        callback(new DownloadByteLimitError(maxBytes));
        return;
      }
      callback(null, chunk);
    },
  });
}

function isNoAudioStreamStderr(stderr: string): boolean {
  const lower = stderr.toLowerCase();
  return (
    lower.includes('matches no streams') ||
    lower.includes('output file does not contain any stream') ||
    lower.includes('does not contain any audio') ||
    lower.includes('stream specifier :a') ||
    lower.includes('no audio')
  );
}

function isMissingMp3EncoderStderr(stderr: string): boolean {
  const lower = stderr.toLowerCase();
  return (
    lower.includes("unknown encoder 'libmp3lame'") ||
    lower.includes("encoder 'libmp3lame'") ||
    lower.includes('libmp3lame') && lower.includes('not found')
  );
}

interface FfmpegRunResult {
  code: number | null;
  signal: NodeJS.Signals | null;
  stderr: string;
  timedOut: boolean;
  aborted: boolean;
}

function runFfmpegJob(options: {
  ffmpegPath: string;
  args: string[];
  timeoutMs: number;
  abortSignal: AbortSignal;
  onSpawn?: (child: ChildProcess) => void;
}): Promise<FfmpegRunResult> {
  return new Promise((resolve, reject) => {
    if (options.abortSignal.aborted) {
      resolve({
        code: null,
        signal: 'SIGKILL',
        stderr: '',
        timedOut: false,
        aborted: true,
      });
      return;
    }

    let stderr = '';
    let timedOut = false;
    let aborted = false;
    let settled = false;

    const child = spawn(options.ffmpegPath, options.args, {
      shell: false,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    options.onSpawn?.(child);

    const killChild = () => {
      try {
        if (!child.killed && child.exitCode === null) {
          child.kill('SIGKILL');
        }
      } catch {
        // ignore kill race
      }
    };

    const timer = setTimeout(() => {
      timedOut = true;
      killChild();
    }, options.timeoutMs);

    const onAbort = () => {
      aborted = true;
      killChild();
    };
    options.abortSignal.addEventListener('abort', onAbort, { once: true });

    const cleanupListeners = () => {
      clearTimeout(timer);
      options.abortSignal.removeEventListener('abort', onAbort);
    };

    child.stderr?.on('data', (chunk: Buffer | string) => {
      if (stderr.length < 16_384) {
        stderr += chunk.toString();
      }
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      cleanupListeners();
      reject(err);
    });

    child.on('close', (code, signal) => {
      if (settled) return;
      settled = true;
      cleanupListeners();
      resolve({ code, signal, stderr, timedOut, aborted });
    });
  });
}

async function cancelResponseBodyQuietly(response: globalThis.Response | null | undefined): Promise<void> {
  if (!response?.body) return;
  try {
    await response.body.cancel();
  } catch {
    // ignore cancel errors
  }
}

async function resolveAndFetchUpstreamMedia(options: {
  shortcode: string;
  timeoutMs: number;
  abortSignal: AbortSignal;
  deps: ReelDownloadDependencies;
}): Promise<{
  response: globalThis.Response;
  creatorHandle: string;
  canonicalShortcode: string;
}> {
  const resolveSource =
    options.deps.resolveReelSource ??
    ((code: string, opts: { forceFresh: boolean }) =>
      resolveReelStreamSource(code, {
        requireExistingInDb: true,
        triggerBackgroundR2Cache: true,
        forceFresh: opts.forceFresh,
        timeoutMs: STREAM_SCRAPECREATORS_TIMEOUT_MS,
      }));

  const isAllowedUrl = options.deps.isAllowedSourceUrl ?? defaultIsAllowedDownloadSourceUrl;

  const fetchMedia =
    options.deps.fetchUpstreamMedia ??
    (async (url: string, fetchOpts: { timeoutMs: number }) => {
      const { response } = await safeFetchPublicUrl(url, {
        method: 'GET',
        headers: buildCleanUpstreamVideoHeaders(''),
        maxRedirects: 5,
        timeoutMs: fetchOpts.timeoutMs,
        allowedHostCheck: isAllowedMediaSourceHost,
      });
      return response;
    });

  const pickSourceUrl = (resolved: ResolvedReelStreamSource): { url: string; isR2: boolean } | null => {
    if (resolved.mode === 'redirect') {
      const candidate = resolved.redirectUrl;
      if (!candidate) return null;
      if (options.deps.isAllowedSourceUrl) {
        return isAllowedUrl(candidate) ? { url: candidate, isR2: true } : null;
      }
      if (!isValidDirectR2VideoUrl(candidate) || !isAllowedUrl(candidate)) {
        return null;
      }
      return { url: candidate, isR2: true };
    }
    const candidate = unescapeInstagramMediaUrl(resolved.upstreamVideoUrl || '');
    if (!candidate || !isAllowedUrl(candidate)) {
      return null;
    }
    return { url: candidate, isR2: false };
  };

  let resolved = await resolveSource(options.shortcode, { forceFresh: false });
  let source = pickSourceUrl(resolved);
  let upstreamRes: globalThis.Response | null = null;

  const shouldSkipExpiredCached =
    resolved.mode === 'proxy' &&
    Boolean(resolved.fromEphemeralCache) &&
    Boolean(source) &&
    !source!.isR2 &&
    isInstagramCdnUrlExpired(source!.url);

  if (source && !shouldSkipExpiredCached) {
    try {
      upstreamRes = await fetchMedia(source.url, {
        timeoutMs: options.timeoutMs,
        signal: options.abortSignal,
      });
    } catch {
      upstreamRes = null;
    }
  }

  if (!upstreamRes || !isValidUpstreamVideoResponse(upstreamRes)) {
    await cancelResponseBodyQuietly(upstreamRes);
    upstreamRes = null;

    if (!options.deps.resolveReelSource) {
      clearResolvedStreamCacheEntry(resolved.reel.shortcode || options.shortcode);
    }

    const refreshed = await resolveSource(options.shortcode, { forceFresh: true });
    resolved = refreshed;
    source = pickSourceUrl(refreshed);
    if (!source) {
      throw new ReelDownloadMediaError(
        'Resolved media source failed host validation.',
        404,
        'MEDIA_UNAVAILABLE'
      );
    }

    upstreamRes = await fetchMedia(source.url, {
      timeoutMs: options.timeoutMs,
      signal: options.abortSignal,
    });
  }

  if (!upstreamRes || !isValidUpstreamVideoResponse(upstreamRes) || !upstreamRes.body) {
    await cancelResponseBodyQuietly(upstreamRes);
    throw new ReelDownloadMediaError(
      'Upstream media could not be retrieved for download.',
      404,
      'MEDIA_UNAVAILABLE'
    );
  }

  return {
    response: upstreamRes,
    creatorHandle: resolved.reel.creator_handle || 'creator',
    canonicalShortcode: resolved.reel.shortcode || options.shortcode,
  };
}

function sendJsonErrorIfOpen(
  res: Response,
  status: number,
  error: string,
  message: string
): void {
  if (res.headersSent || res.writableEnded || res.destroyed) return;
  res.status(status).json({ error, message });
}

export async function handleReelDownloadRequest(
  req: Request,
  res: Response,
  deps: ReelDownloadDependencies = {}
): Promise<void> {
  const rawShortcode = String(req.params.shortcode || '').trim();
  if (!isValidReelShortcode(rawShortcode)) {
    sendJsonErrorIfOpen(res, 400, 'INVALID_SHORTCODE', 'Invalid reel shortcode.');
    return;
  }

  const mode = parseDownloadMode(req.query.mode);
  if (!mode) {
    sendJsonErrorIfOpen(
      res,
      400,
      'INVALID_DOWNLOAD_MODE',
      'Invalid download mode. Expected mode=full, mode=video, or mode=audio.'
    );
    return;
  }

  const maxBytes = deps.maxBytes ?? MAX_REEL_DOWNLOAD_BYTES;
  const timeoutMs = deps.timeoutMs ?? REEL_DOWNLOAD_TIMEOUT_MS;
  const tempDir = deps.tempDir ?? os.tmpdir();
  const semaphore = deps.semaphore ?? defaultFfmpegSemaphore;

  let releaseSlot: (() => void) | null = null;
  let ffmpegBinary: ResolvedFfmpegBinary | null = null;

  if (mode === 'video' || mode === 'audio') {
    ffmpegBinary = (deps.resolveFfmpeg ?? resolveFfmpegBinary)();
    if (!ffmpegBinary) {
      sendJsonErrorIfOpen(
        res,
        503,
        'FFMPEG_UNAVAILABLE',
        'Media processing is temporarily unavailable on this server.'
      );
      return;
    }

    releaseSlot = semaphore.tryAcquire();
    if (!releaseSlot) {
      res.setHeader('Retry-After', '5');
      sendJsonErrorIfOpen(
        res,
        429,
        'DOWNLOAD_BUSY',
        'Too many downloads are processing right now. Please try again in a few seconds.'
      );
      return;
    }
  }

  const abortController = new AbortController();
  const tempFilesToClean = new Set<string>();
  const activeChildRef: { current: ChildProcess | null } = { current: null };
  let upstreamResponse: globalThis.Response | null = null;

  const cleanupTempFile = async (filePath: string): Promise<void> => {
    tempFilesToClean.delete(filePath);
    try {
      await fs.promises.rm(filePath, { force: true });
    } catch {
      // ignore cleanup error
    }
  };

  const cleanupAllTempFiles = async (): Promise<void> => {
    if (tempFilesToClean.size === 0) return;
    const files = Array.from(tempFilesToClean);
    tempFilesToClean.clear();
    await Promise.allSettled(files.map((filePath) => fs.promises.rm(filePath, { force: true })));
  };

  const killActiveChild = () => {
    const child = activeChildRef.current;
    if (child && !child.killed && child.exitCode === null) {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore kill errors
      }
    }
  };

  const handleClientDisconnect = () => {
    if (res.writableEnded) return;
    if (!abortController.signal.aborted) {
      abortController.abort();
    }
    killActiveChild();
  };

  res.on('close', handleClientDisconnect);

  try {
    let mediaResult: {
      response: globalThis.Response;
      creatorHandle: string;
      canonicalShortcode: string;
    };

    try {
      mediaResult = await resolveAndFetchUpstreamMedia({
        shortcode: rawShortcode,
        timeoutMs,
        abortSignal: abortController.signal,
        deps,
      });
    } catch (err) {
      if (err instanceof ReelDownloadMediaError) {
        sendJsonErrorIfOpen(
          res,
          err.statusCode,
          err.code,
          err.code === 'REEL_NOT_FOUND'
            ? 'Reel not found in library.'
            : 'Media source is currently unavailable for this reel.'
        );
        return;
      }
      if (err instanceof ReelStreamUnavailableError) {
        const isNotFound = err.statusCode === 404 || err.reason === 'DB_REEL_NOT_FOUND';
        sendJsonErrorIfOpen(
          res,
          404,
          isNotFound ? 'REEL_NOT_FOUND' : 'MEDIA_UNAVAILABLE',
          isNotFound
            ? 'Reel not found in library.'
            : 'Media source is currently unavailable for this reel.'
        );
        return;
      }
      sendJsonErrorIfOpen(
        res,
        404,
        'MEDIA_UNAVAILABLE',
        'Media source could not be loaded for this reel.'
      );
      return;
    }

    upstreamResponse = mediaResult.response;

    const declaredLengthRaw = upstreamResponse.headers.get('content-length');
    const declaredLength = declaredLengthRaw ? Number(declaredLengthRaw) : NaN;
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      await cancelResponseBodyQuietly(upstreamResponse);
      sendJsonErrorIfOpen(
        res,
        413,
        'FILE_TOO_LARGE',
        'This reel exceeds the 100 MB download size limit.'
      );
      return;
    }

    if (abortController.signal.aborted) {
      await cancelResponseBodyQuietly(upstreamResponse);
      return;
    }

    // Mode 1: Direct full MP4 stream (zero FFmpeg overhead)
    if (mode === 'full') {
      const filename = buildDownloadFilename(
        mediaResult.creatorHandle,
        mediaResult.canonicalShortcode,
        'full'
      );
      res.status(200);
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (Number.isFinite(declaredLength) && declaredLength > 0 && declaredLength <= maxBytes) {
        res.setHeader('Content-Length', String(declaredLength));
      }

      const nodeReadable = Readable.fromWeb(
        upstreamResponse.body as unknown as NodeWebReadableStream<Uint8Array>
      );
      const byteGuard = createByteLimitTransform(maxBytes);

      const onAbortStream = () => {
        nodeReadable.destroy();
        byteGuard.destroy();
      };
      abortController.signal.addEventListener('abort', onAbortStream, { once: true });

      try {
        await pipeline(nodeReadable, byteGuard, res);
      } finally {
        abortController.signal.removeEventListener('abort', onAbortStream);
      }
      return;
    }

    // Mode 2 & 3: Temp-file FFmpeg pipeline (video-only MP4 or audio-only MP3/M4A)
    const jobId = crypto.randomUUID();
    const inPath = path.join(tempDir, `${REEL_DOWNLOAD_TEMP_PREFIX}${jobId}-in.mp4`);
    tempFilesToClean.add(inPath);

    const downloadTimer = setTimeout(() => {
      if (!abortController.signal.aborted) {
        abortController.abort();
      }
    }, timeoutMs);

    try {
      const nodeReadable = Readable.fromWeb(
        upstreamResponse.body as unknown as NodeWebReadableStream<Uint8Array>
      );
      const byteGuard = createByteLimitTransform(maxBytes);
      const fileWriteStream = fs.createWriteStream(inPath);

      const onAbortDownload = () => {
        nodeReadable.destroy(new Error('DOWNLOAD_ABORTED'));
        byteGuard.destroy();
        fileWriteStream.destroy();
      };
      abortController.signal.addEventListener('abort', onAbortDownload, { once: true });

      try {
        await pipeline(nodeReadable, byteGuard, fileWriteStream);
      } finally {
        abortController.signal.removeEventListener('abort', onAbortDownload);
      }
    } catch (err) {
      if (err instanceof DownloadByteLimitError) {
        sendJsonErrorIfOpen(
          res,
          413,
          'FILE_TOO_LARGE',
          'This reel exceeds the 100 MB download size limit.'
        );
        return;
      }
      if (abortController.signal.aborted) {
        if (!res.destroyed && !res.writableEnded) {
          sendJsonErrorIfOpen(
            res,
            504,
            'DOWNLOAD_TIMEOUT',
            'Downloading this reel took too long. Please try again.'
          );
        }
        return;
      }
      sendJsonErrorIfOpen(
        res,
        502,
        'UPSTREAM_DOWNLOAD_FAILED',
        'Could not fetch the source video for processing.'
      );
      return;
    } finally {
      clearTimeout(downloadTimer);
    }

    if (abortController.signal.aborted) {
      return;
    }

    let finalOutPath = '';
    let contentType = 'video/mp4';
    let filename = '';

    if (mode === 'video') {
      finalOutPath = path.join(tempDir, `${REEL_DOWNLOAD_TEMP_PREFIX}${jobId}-out.mp4`);
      tempFilesToClean.add(finalOutPath);

      const result = await runFfmpegJob({
        ffmpegPath: ffmpegBinary!.path,
        args: [
          '-hide_banner',
          '-loglevel',
          'error',
          '-y',
          '-i',
          inPath,
          '-map',
          '0:v:0',
          '-c:v',
          'copy',
          '-an',
          '-movflags',
          '+faststart',
          finalOutPath,
        ],
        timeoutMs,
        abortSignal: abortController.signal,
        onSpawn: (child) => {
          activeChildRef.current = child;
        },
      });
      activeChildRef.current = null;
      await cleanupTempFile(inPath);

      if (result.aborted) return;
      if (result.timedOut) {
        await cleanupAllTempFiles();
        sendJsonErrorIfOpen(
          res,
          504,
          'TRANSCODE_TIMEOUT',
          'Preparing muted video took too long. Please try again.'
        );
        return;
      }
      if (result.code !== 0) {
        await cleanupAllTempFiles();
        sendJsonErrorIfOpen(
          res,
          500,
          'VIDEO_STRIP_FAILED',
          'Could not create muted video for this reel.'
        );
        return;
      }

      contentType = 'video/mp4';
      filename = buildDownloadFilename(
        mediaResult.creatorHandle,
        mediaResult.canonicalShortcode,
        'video'
      );
    } else {
      // mode === 'audio'
      const mp3OutPath = path.join(tempDir, `${REEL_DOWNLOAD_TEMP_PREFIX}${jobId}-out.mp3`);
      const m4aOutPath = path.join(tempDir, `${REEL_DOWNLOAD_TEMP_PREFIX}${jobId}-out.m4a`);
      tempFilesToClean.add(mp3OutPath);
      tempFilesToClean.add(m4aOutPath);

      let audioExt: 'mp3' | 'm4a' = 'mp3';
      let result: FfmpegRunResult;

      if (deps.forceAudioFallbackCopy) {
        audioExt = 'm4a';
        finalOutPath = m4aOutPath;
        result = await runFfmpegJob({
          ffmpegPath: ffmpegBinary!.path,
          args: [
            '-hide_banner',
            '-loglevel',
            'error',
            '-y',
            '-i',
            inPath,
            '-vn',
            '-map',
            '0:a:0',
            '-c:a',
            'copy',
            m4aOutPath,
          ],
          timeoutMs,
          abortSignal: abortController.signal,
          onSpawn: (child) => {
            activeChildRef.current = child;
          },
        });
      } else {
        finalOutPath = mp3OutPath;
        result = await runFfmpegJob({
          ffmpegPath: ffmpegBinary!.path,
          args: [
            '-hide_banner',
            '-loglevel',
            'error',
            '-y',
            '-i',
            inPath,
            '-vn',
            '-map',
            '0:a:0',
            '-c:a',
            'libmp3lame',
            '-q:a',
            '2',
            mp3OutPath,
          ],
          timeoutMs,
          abortSignal: abortController.signal,
          onSpawn: (child) => {
            activeChildRef.current = child;
          },
        });

        if (!result.aborted && !result.timedOut && result.code !== 0 && isMissingMp3EncoderStderr(result.stderr)) {
          audioExt = 'm4a';
          finalOutPath = m4aOutPath;
          result = await runFfmpegJob({
            ffmpegPath: ffmpegBinary!.path,
            args: [
              '-hide_banner',
              '-loglevel',
              'error',
              '-y',
              '-i',
              inPath,
              '-vn',
              '-map',
              '0:a:0',
              '-c:a',
              'copy',
              m4aOutPath,
            ],
            timeoutMs,
            abortSignal: abortController.signal,
            onSpawn: (child) => {
              activeChildRef.current = child;
            },
          });
        }
      }
      activeChildRef.current = null;
      await cleanupTempFile(inPath);

      if (result.aborted) return;
      if (result.timedOut) {
        await cleanupAllTempFiles();
        sendJsonErrorIfOpen(
          res,
          504,
          'TRANSCODE_TIMEOUT',
          'Extracting audio took too long. Please try again.'
        );
        return;
      }

      if (result.code !== 0) {
        await cleanupAllTempFiles();
        if (isNoAudioStreamStderr(result.stderr)) {
          sendJsonErrorIfOpen(
            res,
            422,
            'NO_AUDIO_TRACK',
            'This reel has no audio track to extract.'
          );
          return;
        }
        sendJsonErrorIfOpen(
          res,
          500,
          'AUDIO_EXTRACT_FAILED',
          'Could not extract audio from this reel.'
        );
        return;
      }

      contentType = audioExt === 'mp3' ? 'audio/mpeg' : 'audio/mp4';
      filename = buildDownloadFilename(
        mediaResult.creatorHandle,
        mediaResult.canonicalShortcode,
        'audio',
        audioExt
      );
    }

    let outStat: fs.Stats;
    try {
      outStat = await fs.promises.stat(finalOutPath);
    } catch {
      if (mode === 'audio') {
        sendJsonErrorIfOpen(
          res,
          422,
          'NO_AUDIO_TRACK',
          'This reel has no audio track to extract.'
        );
      } else {
        sendJsonErrorIfOpen(
          res,
          500,
          'OUTPUT_MISSING',
          'Processed media file could not be created.'
        );
      }
      return;
    }

    if (outStat.size <= 0) {
      if (mode === 'audio') {
        sendJsonErrorIfOpen(
          res,
          422,
          'NO_AUDIO_TRACK',
          'This reel has no audio track to extract.'
        );
      } else {
        sendJsonErrorIfOpen(
          res,
          500,
          'OUTPUT_EMPTY',
          'Processed media file was empty.'
        );
      }
      return;
    }

    if (abortController.signal.aborted || res.destroyed || res.writableEnded) {
      return;
    }

    res.status(200);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Length', String(outStat.size));
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const readStream = fs.createReadStream(finalOutPath);
    const onAbortOutput = () => {
      readStream.destroy();
    };
    abortController.signal.addEventListener('abort', onAbortOutput, { once: true });

    try {
      await pipeline(readStream, res);
    } finally {
      abortController.signal.removeEventListener('abort', onAbortOutput);
    }
  } catch (err) {
    if (err instanceof DownloadByteLimitError) {
      sendJsonErrorIfOpen(
        res,
        413,
        'FILE_TOO_LARGE',
        'This reel exceeds the 100 MB download size limit.'
      );
    } else if (!abortController.signal.aborted) {
      sendJsonErrorIfOpen(
        res,
        500,
        'DOWNLOAD_FAILED',
        'Could not complete reel download. Please try again.'
      );
    }
  } finally {
    res.off('close', handleClientDisconnect);
    killActiveChild();
    if (releaseSlot) {
      releaseSlot();
    }
    await cleanupAllTempFiles();
  }
}
