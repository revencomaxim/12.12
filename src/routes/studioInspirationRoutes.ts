import express, { type Response } from 'express';
import { requireVerifiedUserOrGuest, type AuthRequest } from '../middleware/auth.ts';
import { analyzeInspirationReel } from '../services/inspirationAnalyzerService.ts';
import type { InspirationReelInput } from '../utils/creatorNervousSystem.ts';
import { getRequestUiLanguage } from '../../server/requestLanguage.ts';

function boundString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function boundNumber(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return undefined;
  return value;
}

export function createStudioInspirationRouter() {
  const router = express.Router();

  router.post(
    '/api/studio/analyze-inspiration',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
        const rawReel = body.reel && typeof body.reel === 'object' ? (body.reel as Record<string, unknown>) : null;
        if (!rawReel) {
          return res.status(400).json({ error: 'Missing reference reel payload.' });
        }

        const id = boundString(rawReel.id || rawReel.shortcode, 120);
        if (!id) {
          return res.status(400).json({ error: 'Reference reel must include an id or shortcode.' });
        }

        const reel: InspirationReelInput = {
          id,
          shortcode: boundString(rawReel.shortcode, 80) || undefined,
          title: boundString(rawReel.title, 240) || undefined,
          caption: boundString(rawReel.caption, 2400) || undefined,
          transcript: boundString(rawReel.transcript, 3600) || undefined,
          creatorHandle: boundString(rawReel.creatorHandle, 80) || undefined,
          views: boundNumber(rawReel.views),
          likes: boundNumber(rawReel.likes),
          outlierScore: boundNumber(rawReel.outlierScore),
          thumbnailUrl: boundString(rawReel.thumbnailUrl, 600) || undefined,
          remoteThumbnailUrl: boundString(rawReel.remoteThumbnailUrl, 600) || undefined,
          videoUrl: boundString(rawReel.videoUrl, 600) || undefined,
          url: boundString(rawReel.url, 600) || undefined,
          beatSheet: boundString(rawReel.beatSheet, 2000) || undefined,
        };

        const uiLanguage = getRequestUiLanguage(req);
        const contentLanguage =
          typeof body.contentLanguage === 'string' && body.contentLanguage.trim()
            ? body.contentLanguage.trim().slice(0, 40)
            : undefined;
        const analysis = await analyzeInspirationReel({
          reel,
          creatorDna: body.creatorDna,
          uiLanguage,
          contentLanguage,
        });

        return res.json({
          ok: true,
          analysis,
        });
      } catch (err) {
        const message =
          err instanceof Error && err.message
            ? err.message.slice(0, 220)
            : 'Could not analyze reference video right now.';
        return res.status(502).json({
          error: message,
        });
      }
    }
  );

  return router;
}
