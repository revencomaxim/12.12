import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import {
  buildDownloadFilename,
  FfmpegConcurrencySemaphore,
  handleReelDownloadRequest,
  parseDownloadMode,
  REEL_DOWNLOAD_TEMP_PREFIX,
  resolveFfmpegBinary,
  sanitizeDownloadFilenamePart,
  type ReelDownloadDependencies,
} from './reelDownloadService.ts';
import { ReelStreamUnavailableError } from '../src/services/reelsDatabaseService.ts';
import type { GlobalReelRow } from '../src/services/reelsDatabaseService.ts';

function createSyntheticMp4(
  ffmpegPath: string,
  outPath: string,
  options: { withAudio: boolean }
): void {
  const args = options.withAudio
    ? [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-f',
        'lavfi',
        '-i',
        'color=c=0x13181E:s=160x284:d=1.2:r=15',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=1.2',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '64k',
        '-shortest',
        outPath,
      ]
    : [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-f',
        'lavfi',
        '-i',
        'color=c=0x13181E:s=160x284:d=1.2:r=15',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-an',
        outPath,
      ];
  execFileSync(ffmpegPath, args, { stdio: 'pipe', timeout: 15_000 });
}

function inspectStreamsWithFfmpeg(ffmpegPath: string, filePath: string): {
  hasVideo: boolean;
  hasAudio: boolean;
  infoText: string;
} {
  let infoText = '';
  try {
    execFileSync(ffmpegPath, ['-hide_banner', '-i', filePath], {
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 10_000,
    });
  } catch (err) {
    // ffmpeg -i <file> without output always exits 1 and prints stream metadata on stderr
    const stderr = (err as { stderr?: Buffer | string }).stderr;
    infoText = Buffer.isBuffer(stderr) ? stderr.toString('utf8') : String(stderr || '');
  }
  return {
    hasVideo: /Stream #\d+:\d+.*Video:/i.test(infoText),
    hasAudio: /Stream #\d+:\d+.*Audio:/i.test(infoText),
    infoText,
  };
}

function findMp4BoxOffset(buf: Buffer, fourCC: string): number {
  const target = Buffer.from(fourCC, 'ascii');
  let offset = 0;
  while (offset + 8 <= buf.length) {
    const size = buf.readUInt32BE(offset);
    if (size < 8) break;
    if (buf.subarray(offset + 4, offset + 8).equals(target)) {
      return offset;
    }
    offset += size;
  }
  return -1;
}

function listLeftoverTempFiles(dir: string): string[] {
  return fs
    .readdirSync(dir)
    .filter((name) => name.startsWith(REEL_DOWNLOAD_TEMP_PREFIX));
}

async function waitForZeroTempFiles(dir: string, timeoutMs = 500): Promise<string[]> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const remaining = listLeftoverTempFiles(dir);
    if (remaining.length === 0) return [];
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  return listLeftoverTempFiles(dir);
}

function makeFakeReel(shortcode: string, creatorHandle: string): GlobalReelRow {
  return {
    id: `id-${shortcode}`,
    shortcode,
    creator_handle: creatorHandle,
    title: 'Test Reel',
    permalink: `https://www.instagram.com/reel/${shortcode}/`,
    views: 50_000,
    likes: 2_500,
    comments: 120,
    engagement_rate: 5.2,
    outlier_score: 4.1,
    posted_at: new Date().toISOString(),
    video_r2_url: null,
    thumb_r2_url: null,
    video_cached: true,
    vault_saved: false,
  } as unknown as GlobalReelRow;
}

describe('reelDownloadService unit & FFmpeg integration tests', () => {
  let workDir = '';
  let isolatedTmpDir = '';
  let audioFixturePath = '';
  let silentFixturePath = '';
  let audioFixtureBytes: Buffer;
  let silentFixtureBytes: Buffer;
  let ffmpegPath = '';
  let mediaServer: http.Server;
  let mediaBaseUrl = '';
  let apiServer: http.Server;
  let apiBaseUrl = '';
  let fetchedUrls: string[] = [];
  let customDepsOverride: Partial<ReelDownloadDependencies> = {};

  before(async () => {
    const bin = resolveFfmpegBinary();
    assert.ok(bin, 'Expected ffmpeg or ffmpeg-static to be available in test environment');
    ffmpegPath = bin.path;

    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'youtumax-dl-suite-'));
    isolatedTmpDir = path.join(workDir, 'tmp');
    fs.mkdirSync(isolatedTmpDir, { recursive: true });

    audioFixturePath = path.join(workDir, 'with-audio.mp4');
    silentFixturePath = path.join(workDir, 'silent.mp4');

    createSyntheticMp4(ffmpegPath, audioFixturePath, { withAudio: true });
    createSyntheticMp4(ffmpegPath, silentFixturePath, { withAudio: false });

    audioFixtureBytes = fs.readFileSync(audioFixturePath);
    silentFixtureBytes = fs.readFileSync(silentFixturePath);

    // Local mock media server acting as R2 / CDN upstream for deterministic offline tests
    mediaServer = http.createServer((req, res) => {
      fetchedUrls.push(req.url || '');
      if (req.url === '/with-audio.mp4') {
        res.writeHead(200, {
          'Content-Type': 'video/mp4',
          'Content-Length': String(audioFixtureBytes.length),
        });
        res.end(audioFixtureBytes);
        return;
      }
      if (req.url === '/silent.mp4') {
        res.writeHead(200, {
          'Content-Type': 'video/mp4',
          'Content-Length': String(silentFixtureBytes.length),
        });
        res.end(silentFixtureBytes);
        return;
      }
      if (req.url === '/oversized.mp4') {
        res.writeHead(200, {
          'Content-Type': 'video/mp4',
          'Content-Length': String(200 * 1024 * 1024),
        });
        res.end(audioFixtureBytes);
        return;
      }
      res.writeHead(404);
      res.end('not found');
    });

    await new Promise<void>((resolve) => {
      mediaServer.listen(0, '127.0.0.1', () => resolve());
    });
    const mediaAddr = mediaServer.address();
    assert.ok(mediaAddr && typeof mediaAddr === 'object');
    mediaBaseUrl = `http://127.0.0.1:${mediaAddr.port}`;

    // Local Express route harness calling handleReelDownloadRequest directly
    const app = express();
    app.get('/api/reels/:shortcode/download', async (req, res) => {
      const baseDeps: ReelDownloadDependencies = {
        tempDir: isolatedTmpDir,
        isAllowedSourceUrl: (url) => url.startsWith(mediaBaseUrl),
        fetchUpstreamMedia: (url, opts) => fetch(url, { signal: opts.signal }),
        resolveReelSource: async (shortcode) => {
          if (shortcode === 'AudioReel01') {
            return {
              mode: 'redirect',
              redirectUrl: `${mediaBaseUrl}/with-audio.mp4`,
              reel: makeFakeReel('AudioReel01', '@creator_ok! ../../evil'),
            };
          }
          if (shortcode === 'SilentReel02') {
            return {
              mode: 'redirect',
              redirectUrl: `${mediaBaseUrl}/silent.mp4`,
              reel: makeFakeReel('SilentReel02', 'silent_creator'),
            };
          }
          if (shortcode === 'HugeReel03') {
            return {
              mode: 'redirect',
              redirectUrl: `${mediaBaseUrl}/oversized.mp4`,
              reel: makeFakeReel('HugeReel03', 'big_creator'),
            };
          }
          if (shortcode === 'UntrustedHost04') {
            return {
              mode: 'redirect',
              redirectUrl: 'https://evil.untrusted.example/hack.mp4',
              reel: makeFakeReel('UntrustedHost04', 'bad_host'),
            };
          }
          throw new ReelStreamUnavailableError(
            `Reel not found in database for identifier "${shortcode}".`,
            404,
            'DB_REEL_NOT_FOUND'
          );
        },
        ...customDepsOverride,
      };
      await handleReelDownloadRequest(req, res, baseDeps);
    });

    apiServer = http.createServer(app);
    await new Promise<void>((resolve) => {
      apiServer.listen(0, '127.0.0.1', () => resolve());
    });
    const apiAddr = apiServer.address();
    assert.ok(apiAddr && typeof apiAddr === 'object');
    apiBaseUrl = `http://127.0.0.1:${apiAddr.port}`;
  });

  after(async () => {
    await Promise.all([
      new Promise<void>((resolve) => apiServer.close(() => resolve())),
      new Promise<void>((resolve) => mediaServer.close(() => resolve())),
    ]);
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  it('sanitizes filenames to pure safe ASCII and validates download modes strictly', () => {
    assert.equal(parseDownloadMode('full'), 'full');
    assert.equal(parseDownloadMode(' VIDEO '), 'video');
    assert.equal(parseDownloadMode('Audio'), 'audio');
    assert.equal(parseDownloadMode('gif'), null);
    assert.equal(parseDownloadMode(''), null);
    assert.equal(parseDownloadMode(undefined), null);

    assert.equal(sanitizeDownloadFilenamePart('@hello.world/../"x\r\n', 'creator'), 'helloworldx');
    assert.equal(
      buildDownloadFilename('@creator_ok! ../../evil', 'AudioReel01', 'full'),
      'creator_okevil-AudioReel01.mp4'
    );
    assert.equal(
      buildDownloadFilename('@creator_ok', 'AudioReel01', 'video'),
      'creator_ok-AudioReel01-video-only.mp4'
    );
    assert.equal(
      buildDownloadFilename('@creator_ok', 'AudioReel01', 'audio', 'mp3'),
      'creator_ok-AudioReel01-audio.mp3'
    );
    assert.equal(
      buildDownloadFilename('@creator_ok', 'AudioReel01', 'audio', 'm4a'),
      'creator_ok-AudioReel01-audio.m4a'
    );
  });

  it('mode=full streams original MP4 directly with sanitized Content-Disposition and 0 temp files', async () => {
    customDepsOverride = {};
    fetchedUrls = [];

    const res = await fetch(
      `${apiBaseUrl}/api/reels/AudioReel01/download?mode=full&url=https://evil.example/ignore.mp4`
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'video/mp4');
    assert.equal(
      res.headers.get('content-disposition'),
      'attachment; filename="creator_okevil-AudioReel01.mp4"'
    );

    const body = Buffer.from(await res.arrayBuffer());
    assert.equal(body.length, audioFixtureBytes.length);
    assert.ok(body.equals(audioFixtureBytes), 'Full download must match original MP4 bytes');
    assert.deepEqual(fetchedUrls, ['/with-audio.mp4'], 'Raw ?url query param must be ignored');
    assert.deepEqual(listLeftoverTempFiles(isolatedTmpDir), []);
  });

  it('mode=video returns lossless muted MP4 with 0 audio streams, faststart moov atom, and 0 leftover temp files', async () => {
    customDepsOverride = {};
    const res = await fetch(`${apiBaseUrl}/api/reels/AudioReel01/download?mode=video`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'video/mp4');
    assert.equal(
      res.headers.get('content-disposition'),
      'attachment; filename="creator_okevil-AudioReel01-video-only.mp4"'
    );

    const body = Buffer.from(await res.arrayBuffer());
    assert.ok(body.length > 0);
    assert.equal(Number(res.headers.get('content-length')), body.length);

    const probeFile = path.join(workDir, 'verified-video-only.mp4');
    fs.writeFileSync(probeFile, body);
    const streams = inspectStreamsWithFfmpeg(ffmpegPath, probeFile);
    assert.equal(streams.hasVideo, true, 'Muted MP4 must preserve video stream');
    assert.equal(streams.hasAudio, false, 'Muted MP4 must have 0 audio streams');

    const moovOffset = findMp4BoxOffset(body, 'moov');
    const mdatOffset = findMp4BoxOffset(body, 'mdat');
    assert.ok(moovOffset > 0 && mdatOffset > 0 && moovOffset < mdatOffset, 'moov atom must precede mdat (+faststart)');

    assert.deepEqual(await waitForZeroTempFiles(isolatedTmpDir), []);
  });

  it('mode=audio extracts valid non-empty MP3 and cleans up all temp files', async () => {
    customDepsOverride = {};
    const res = await fetch(`${apiBaseUrl}/api/reels/AudioReel01/download?mode=audio`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'audio/mpeg');
    assert.equal(
      res.headers.get('content-disposition'),
      'attachment; filename="creator_okevil-AudioReel01-audio.mp3"'
    );

    const body = Buffer.from(await res.arrayBuffer());
    assert.ok(body.length > 500, 'MP3 output should be non-empty audio');
    assert.equal(Number(res.headers.get('content-length')), body.length);

    const probeFile = path.join(workDir, 'verified-audio.mp3');
    fs.writeFileSync(probeFile, body);
    const streams = inspectStreamsWithFfmpeg(ffmpegPath, probeFile);
    assert.equal(streams.hasAudio, true, 'Extracted MP3 must contain an audio stream');
    assert.equal(streams.hasVideo, false, 'Extracted MP3 must not contain video');

    assert.deepEqual(await waitForZeroTempFiles(isolatedTmpDir), []);
  });

  it('mode=audio supports lossless M4A fallback cleanly and leaves 0 temp files', async () => {
    customDepsOverride = { forceAudioFallbackCopy: true };
    const res = await fetch(`${apiBaseUrl}/api/reels/AudioReel01/download?mode=audio`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'audio/mp4');
    assert.equal(
      res.headers.get('content-disposition'),
      'attachment; filename="creator_okevil-AudioReel01-audio.m4a"'
    );

    const body = Buffer.from(await res.arrayBuffer());
    assert.ok(body.length > 500);
    assert.deepEqual(await waitForZeroTempFiles(isolatedTmpDir), []);
  });

  it('mode=audio on a silent MP4 returns HTTP 422 NO_AUDIO_TRACK (never 0-byte audio) and 0 temp files', async () => {
    customDepsOverride = {};
    const res = await fetch(`${apiBaseUrl}/api/reels/SilentReel02/download?mode=audio`);
    assert.equal(res.status, 422);
    const payload = (await res.json()) as { error?: string; message?: string };
    assert.equal(payload.error, 'NO_AUDIO_TRACK');
    assert.ok(payload.message && payload.message.toLowerCase().includes('no audio'));
    assert.deepEqual(listLeftoverTempFiles(isolatedTmpDir), []);
  });

  it('rejects invalid mode (400), unknown shortcode (404), untrusted host (404), oversized media (413), and concurrency saturation (429)', async () => {
    customDepsOverride = {};

    // Invalid mode -> 400
    const badMode = await fetch(`${apiBaseUrl}/api/reels/AudioReel01/download?mode=mkv`);
    assert.equal(badMode.status, 400);
    const badModeJson = (await badMode.json()) as { error?: string };
    assert.equal(badModeJson.error, 'INVALID_DOWNLOAD_MODE');

    // Unknown shortcode -> 404
    const missing = await fetch(`${apiBaseUrl}/api/reels/DoesNotExist999/download?mode=full`);
    assert.equal(missing.status, 404);
    const missingJson = (await missing.json()) as { error?: string };
    assert.equal(missingJson.error, 'REEL_NOT_FOUND');

    // Untrusted external host blocked before any network fetch -> 404
    fetchedUrls = [];
    const untrusted = await fetch(`${apiBaseUrl}/api/reels/UntrustedHost04/download?mode=full`);
    assert.equal(untrusted.status, 404);
    assert.deepEqual(fetchedUrls, [], 'Untrusted host URL must never be fetched');

    // Oversized upstream media (> 100 MB) -> 413
    const huge = await fetch(`${apiBaseUrl}/api/reels/HugeReel03/download?mode=video`);
    assert.equal(huge.status, 413);
    const hugeJson = (await huge.json()) as { error?: string };
    assert.equal(hugeJson.error, 'FILE_TOO_LARGE');

    // Concurrency semaphore cap (> 3 simultaneous FFmpeg jobs) -> 429 DOWNLOAD_BUSY
    const busySem = new FfmpegConcurrencySemaphore(3);
    const rel1 = busySem.tryAcquire();
    const rel2 = busySem.tryAcquire();
    const rel3 = busySem.tryAcquire();
    assert.ok(rel1 && rel2 && rel3);
    assert.equal(busySem.tryAcquire(), null);

    customDepsOverride = { semaphore: busySem };
    const busyRes = await fetch(`${apiBaseUrl}/api/reels/AudioReel01/download?mode=video`);
    assert.equal(busyRes.status, 429);
    assert.equal(busyRes.headers.get('retry-after'), '5');
    const busyJson = (await busyRes.json()) as { error?: string };
    assert.equal(busyJson.error, 'DOWNLOAD_BUSY');

    rel1!();
    rel2!();
    rel3!();
    assert.equal(busySem.activeCount, 0);
    assert.deepEqual(listLeftoverTempFiles(isolatedTmpDir), []);
  });
});
