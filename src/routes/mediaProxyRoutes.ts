import express from 'express';
import { Readable } from 'node:stream';
import { Type } from '@google/genai';
import {
  buildAiLanguageDirective,
  buildAiLanguageFinalReminder,
  getRequestUiLanguage,
} from '../../server/requestLanguage.ts';
import {
  DEFAULT_MAX_HTML_BYTES,
  DEFAULT_MAX_IMAGE_BYTES,
  SsrfGuardError,
  readResponseBufferWithLimit,
  readResponseTextWithLimit,
  safeFetchPublicUrl,
  type DnsLookupFn,
} from '../utils/ssrfGuard.ts';
import { type AiRouterTask } from '../services/aiRouter.ts';

export const MAX_PROXIED_VIDEO_BYTES = 80 * 1024 * 1024; // 80 MB stream cap
export const IMAGE_PROXY_UPSTREAM_TIMEOUT_MS = 6_000;
export const IMAGE_PROXY_CACHE_CONTROL = 'public, max-age=86400, stale-while-revalidate=604800';
export const IMAGE_PROXY_FALLBACK_CACHE_CONTROL = 'public, max-age=300';

export const OBSIDIAN_IMAGE_PLACEHOLDER_SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 640" width="360" height="640">' +
    '<rect width="360" height="640" fill="#08090a"/>' +
    '<rect x="16" y="16" width="328" height="608" rx="12" fill="#111215" stroke="#191a1f" stroke-width="2"/>' +
    '<circle cx="180" cy="304" r="28" fill="#191a1f"/>' +
    '<polygon points="172,292 172,316 194,304" fill="#8a8f98"/>' +
    '</svg>',
  'utf8'
);

function sendObsidianImagePlaceholder(res: express.Response, reason = 'placeholder') {
  res.status(200);
  res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
  res.setHeader('Cache-Control', IMAGE_PROXY_FALLBACK_CACHE_CONTROL);
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Image-Proxy-Fallback', reason);
  return res.send(OBSIDIAN_IMAGE_PLACEHOLDER_SVG);
}

export function isAllowedImageCdnHost(host: string): boolean {
  const lower = String(host || '').toLowerCase();
  return (
    lower.endsWith('.cdninstagram.com') ||
    lower.endsWith('.fbcdn.net') ||
    lower.endsWith('.tiktokcdn.com') ||
    lower.endsWith('.tiktokcdn-us.com') ||
    lower.endsWith('.tiktokcdn-eu.com') ||
    lower === 'i.ytimg.com'
  );
}

const STRICT_INSTAGRAM_IMAGE_HOST_PATTERN =
  /(^|\.)(cdninstagram\.com|fbcdn\.net|instagram\.com)$/i;

export function isStrictInstagramImageHost(host: string): boolean {
  const lower = String(host || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!lower) return false;
  return STRICT_INSTAGRAM_IMAGE_HOST_PATTERN.test(lower);
}

export function isAllowedVideoCdnHost(host: string): boolean {
  const lower = String(host || '').toLowerCase();
  return lower.endsWith('.cdninstagram.com') || lower.endsWith('.fbcdn.net');
}

const IMAGE_PROXY_RATE_WINDOW_MS = 60_000;
const IMAGE_PROXY_MAX_PER_WINDOW = 240;

function createImageProxyRateLimiter() {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (ipKey: string, nowMs = Date.now()): boolean => {
    if (hits.size > 2000) {
      for (const [k, v] of hits.entries()) {
        if (nowMs > v.resetAt) hits.delete(k);
      }
    }
    const existing = hits.get(ipKey);
    if (!existing || nowMs > existing.resetAt) {
      hits.set(ipKey, { count: 1, resetAt: nowMs + IMAGE_PROXY_RATE_WINDOW_MS });
      return true;
    }
    if (existing.count >= IMAGE_PROXY_MAX_PER_WINDOW) {
      return false;
    }
    existing.count += 1;
    return true;
  };
}

export interface MediaProxyRouterDeps {
  generateStructuredJson: (params: {
    prompt: string;
    systemInstruction?: string;
    responseSchema: Record<string, unknown>;
    task?: AiRouterTask;
    reasoningLevel?: 'LOW' | 'MEDIUM' | 'HIGH';
  }) => Promise<unknown>;
  formatErrorMessage: (err: unknown) => {
    status: number;
    message: string;
    retryAfterSeconds?: number;
    code?: string;
  };
  getTrackedModelUsed: (value: unknown, fallback?: string) => string;
  defaultModel: string;
  fetchImpl?: typeof fetch;
  dnsLookup?: DnsLookupFn;
}

export function createMediaProxyRouter(deps: MediaProxyRouterDeps): express.Router {
  const router = express.Router();
  const allowImageProxyHit = createImageProxyRateLimiter();

  // SSRF-Safe Website Scraper -> Structured Offer & Angle Card (DNS-verified + manual redirect loop + 2 MB cap)
  router.post('/api/agent/scrape-url', async (req, res) => {
    try {
      const { url, brandName } = req.body ?? {};
      if (!url || typeof url !== 'string') {
        return res.status(400).json({ error: 'Provide a valid public website URL.' });
      }
      let safeUrl: URL;
      let rawHtml = '';
      try {
        const { response: resp, finalUrl } = await safeFetchPublicUrl(url, {
          method: 'GET',
          timeoutMs: 9000,
          maxRedirects: 3,
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; YouTuMaxAgentBot/1.0)',
            Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
          },
        });
        safeUrl = finalUrl;
        const text = await readResponseTextWithLimit(resp, DEFAULT_MAX_HTML_BYTES);
        rawHtml = text.slice(0, 700_000);
      } catch (e) {
        if (e instanceof SsrfGuardError) {
          return res.status(e.status).json({ error: e.message });
        }
        return res
          .status(400)
          .json({ error: e instanceof Error ? e.message : 'Invalid or unreachable URL.' });
      }

      const titleMatch = rawHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const descMatch =
        rawHtml.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ||
        rawHtml.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i);
      const strippedText = rawHtml
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 6000);

      const pageTitle = (titleMatch?.[1] || safeUrl.hostname)
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 120);
      const pageDesc = (descMatch?.[1] || '').replace(/\s+/g, ' ').trim().slice(0, 320);

      const safeBrand =
        typeof brandName === 'string' && brandName.trim()
          ? brandName.trim().slice(0, 60)
          : 'YouTuMax';

      const uiLanguage = getRequestUiLanguage(req);
      const langDirective = buildAiLanguageDirective({ uiLanguage, scope: 'all_fields' });
      const finalReminder = buildAiLanguageFinalReminder({ uiLanguage, scope: 'all_fields' });

      const summaryPrompt = `${langDirective}

Analyze this scraped public webpage for ${safeBrand}'s Agent Board.
DOMAIN: ${safeUrl.hostname}
PAGE TITLE: ${pageTitle}
META DESCRIPTION: ${pageDesc || 'None'}
EXTRACTED PAGE TEXT:
${strippedText || 'Minimal public HTML returned.'}

Return JSON with:
- title: Crisp card title (<= 80 chars)
- summary: 2-3 punchy sentences describing the brand's positioning, core offer, and audience promise.
- highlights: Exactly 4 sharp strategic bullets (hook angle, main offer, proof, CTA).${finalReminder ? `\n\n${finalReminder}` : ''}`;

      const parsed = (await deps.generateStructuredJson({
        prompt: summaryPrompt,
        task: 'director-tool',
        reasoningLevel: 'LOW',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            summary: { type: Type.STRING },
            highlights: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['title', 'summary', 'highlights'],
        },
      })) as { title?: string; summary?: string; highlights?: string[] };

      return res.json({
        domain: safeUrl.hostname.replace(/^www\./, ''),
        url: safeUrl.toString(),
        title: parsed.title || pageTitle,
        summary: parsed.summary || pageDesc || strippedText.slice(0, 600),
        highlights: Array.isArray(parsed.highlights) ? parsed.highlights.slice(0, 5) : [],
        scrapedAtLabel: 'Today',
        model: deps.getTrackedModelUsed(parsed, deps.defaultModel),
      });
    } catch (err) {
      const { status, message, retryAfterSeconds, code } = deps.formatErrorMessage(err);
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  // Same-origin SSRF-guarded proxy for Instagram / Meta CDN images (prevents ERR_BLOCKED_BY_RESPONSE.NotSameOrigin)
  router.get('/api/media/image-proxy', async (req, res) => {
    try {
      const ipKey = req.ip || req.socket?.remoteAddress || 'unknown';
      if (!allowImageProxyHit(ipKey)) {
        res.setHeader('Retry-After', '60');
        return res.status(429).end();
      }
      const raw = typeof req.query.url === 'string' ? req.query.url.trim() : '';
      if (!raw || !/^https:\/\//i.test(raw)) {
        return res.status(400).end();
      }
      const { response: imgResp } = await safeFetchPublicUrl(raw, {
        allowedProtocols: ['https:'],
        allowedHostCheck: isStrictInstagramImageHost,
        timeoutMs: IMAGE_PROXY_UPSTREAM_TIMEOUT_MS,
        maxRedirects: 3,
        fetchImpl: deps.fetchImpl,
        dnsLookup: deps.dnsLookup,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        },
      });
      if (!imgResp.ok) {
        await imgResp.body?.cancel().catch(() => {});
        return sendObsidianImagePlaceholder(res, 'placeholder');
      }
      const ct = (imgResp.headers.get('content-type') || '').toLowerCase();
      if (!ct.startsWith('image/')) {
        await imgResp.body?.cancel().catch(() => {});
        return sendObsidianImagePlaceholder(res, 'placeholder');
      }
      const buf = await readResponseBufferWithLimit(imgResp, DEFAULT_MAX_IMAGE_BYTES);
      if (!buf || buf.byteLength === 0) {
        return sendObsidianImagePlaceholder(res, 'placeholder');
      }
      res.setHeader('Content-Type', ct.split(';')[0] || 'image/jpeg');
      res.setHeader('Cache-Control', IMAGE_PROXY_CACHE_CONTROL);
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.send(buf);
    } catch (err) {
      if (err instanceof SsrfGuardError) {
        return res.status(err.status).end();
      }
      return sendObsidianImagePlaceholder(res, 'placeholder');
    }
  });

  // SSRF-safe thumbnail image proxy for Instagram & TikTok CDNs (DNS-verified + manual redirects + 10 MB cap)
  router.get('/api/board/image-proxy', async (req, res) => {
    try {
      const raw = typeof req.query.url === 'string' ? req.query.url.trim() : '';
      if (!raw || !/^https:\/\//i.test(raw)) {
        return res.status(400).end();
      }
      const { response: imgResp } = await safeFetchPublicUrl(raw, {
        allowedProtocols: ['https:'],
        allowedHostCheck: isAllowedImageCdnHost,
        timeoutMs: IMAGE_PROXY_UPSTREAM_TIMEOUT_MS,
        maxRedirects: 3,
        fetchImpl: deps.fetchImpl,
        dnsLookup: deps.dnsLookup,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        },
      });
      if (!imgResp.ok) {
        await imgResp.body?.cancel().catch(() => {});
        return sendObsidianImagePlaceholder(res, 'placeholder');
      }
      const ct = (imgResp.headers.get('content-type') || '').toLowerCase();
      if (!ct.startsWith('image/')) {
        await imgResp.body?.cancel().catch(() => {});
        return sendObsidianImagePlaceholder(res, 'placeholder');
      }
      const buf = await readResponseBufferWithLimit(imgResp, DEFAULT_MAX_IMAGE_BYTES);
      if (!buf || buf.byteLength === 0) {
        return sendObsidianImagePlaceholder(res, 'placeholder');
      }
      res.setHeader('Content-Type', ct.split(';')[0] || 'image/jpeg');
      res.setHeader('Cache-Control', IMAGE_PROXY_CACHE_CONTROL);
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.send(buf);
    } catch (err) {
      if (err instanceof SsrfGuardError) {
        return res.status(err.status).end();
      }
      return sendObsidianImagePlaceholder(res, 'placeholder');
    }
  });

  // SSRF-safe streaming MP4 video proxy for real inline Instagram Reel playback (DNS-verified + manual redirects + bounded stream)
  router.get('/api/board/video-proxy', async (req, res) => {
    try {
      const raw = typeof req.query.url === 'string' ? req.query.url.trim() : '';
      if (!raw || !/^https:\/\//i.test(raw)) {
        return res.status(400).end();
      }
      const headers: Record<string, string> = {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      };
      if (typeof req.headers.range === 'string' && /^bytes=\d*-\d*$/i.test(req.headers.range.trim())) {
        headers.Range = req.headers.range.trim();
      }
      const { response: vidResp } = await safeFetchPublicUrl(raw, {
        allowedProtocols: ['https:'],
        allowedHostCheck: isAllowedVideoCdnHost,
        timeoutMs: 15000,
        maxRedirects: 3,
        headers,
      });
      if (!vidResp.ok && vidResp.status !== 206) {
        return res.status(vidResp.status === 403 ? 403 : 502).end();
      }
      const ct = vidResp.headers.get('content-type') || 'video/mp4';
      if (!ct.startsWith('video/') && !ct.includes('octet-stream')) {
        return res.status(415).end();
      }
      const declaredLen = Number(vidResp.headers.get('content-length'));
      if (Number.isFinite(declaredLen) && declaredLen > MAX_PROXIED_VIDEO_BYTES) {
        await vidResp.body?.cancel().catch(() => {});
        return res.status(413).end();
      }
      res.status(vidResp.status);
      res.setHeader('Content-Type', ct);
      res.setHeader('Accept-Ranges', 'bytes');
      const cl = vidResp.headers.get('content-length');
      if (cl) res.setHeader('Content-Length', cl);
      const cr = vidResp.headers.get('content-range');
      if (cr) res.setHeader('Content-Range', cr);
      res.setHeader('Cache-Control', 'public, max-age=1800');
      if (!vidResp.body) return res.end();
      const nodeStream = Readable.fromWeb(vidResp.body as any);
      let streamedBytes = 0;
      nodeStream.on('data', (chunk: Buffer) => {
        streamedBytes += chunk.byteLength;
        if (streamedBytes > MAX_PROXIED_VIDEO_BYTES) {
          nodeStream.destroy(new Error('Video proxy stream exceeded byte limit.'));
        }
      });
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502).end();
        else res.end();
      });
      res.on('close', () => {
        if (!nodeStream.destroyed) nodeStream.destroy();
      });
      nodeStream.pipe(res);
      return;
    } catch (err) {
      if (err instanceof SsrfGuardError) {
        if (!res.headersSent) return res.status(err.status).end();
        return res.end();
      }
      if (!res.headersSent) return res.status(502).end();
      return res.end();
    }
  });

  return router;
}
