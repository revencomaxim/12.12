import express from 'express';
import { requireVerifiedUserOrGuest, type AuthRequest } from '../middleware/auth.ts';
import {
  executeRoutedGenerateContent,
  sanitizeAiErrorMessageForUi,
  stripMarkdownCodeFences,
} from '../services/aiRouter.ts';

export const VISUAL_STUDIO_ALLOWED_PACKS = [
  'night-cinema',
  'raw-documentary',
  'clean-tech',
  'sport-performance',
  'editorial-magazine',
  'warm-minimalist',
] as const;

export type AllowedArtDirectorPack = (typeof VISUAL_STUDIO_ALLOWED_PACKS)[number];

export interface ArtDirectorNormalizedResponse {
  recommendedPack: AllowedArtDirectorPack;
  safeTextZone: 'top' | 'middle' | 'bottom';
  recommendedScrim: number;
  hookSuggestions: [string, string, string];
  ctaSuggestion: string;
  rationale: string;
}

export interface VisualStudioRouterDependencies {
  generateContentImpl?: (params: {
    model: string;
    contents: unknown;
    config: Record<string, unknown>;
    signal?: AbortSignal;
  }) => Promise<{ text: string }>;
  timeoutMs?: number;
}

const MAX_IMAGE_DATA_URL_CHARS = 1_500_000; // ~1.1MB decoded cap for <=768px JPEG snapshot
const DEFAULT_ART_DIRECTOR_TIMEOUT_MS = 12_000;
const DATA_URL_IMAGE_RE = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i;

export function parseValidatedImageDataUrl(raw: unknown): {
  ok: true;
  mimeType: string;
  base64Data: string;
} | {
  ok: false;
  status: number;
  error: string;
  code: string;
} {
  if (typeof raw !== 'string' || !raw.trim()) {
    return {
      ok: false,
      status: 400,
      error: 'Upload or select a photo before running AI Art Director.',
      code: 'IMAGE_REQUIRED',
    };
  }
  const trimmed = raw.trim();
  if (trimmed.length > MAX_IMAGE_DATA_URL_CHARS) {
    return {
      ok: false,
      status: 413,
      error: 'Preview image exceeds maximum size (please resize under 768px JPEG).',
      code: 'PAYLOAD_TOO_LARGE',
    };
  }
  const match = DATA_URL_IMAGE_RE.exec(trimmed);
  if (!match) {
    return {
      ok: false,
      status: 400,
      error: 'Unsupported image format. Please provide a JPEG, PNG, or WebP image.',
      code: 'INVALID_IMAGE_FORMAT',
    };
  }
  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const base64Data = match[2].replace(/\s+/g, '');
  if (!base64Data || base64Data.length < 32) {
    return {
      ok: false,
      status: 400,
      error: 'Image payload is empty or corrupted.',
      code: 'INVALID_IMAGE_PAYLOAD',
    };
  }
  return { ok: true, mimeType, base64Data };
}

export function normalizeArtDirectorJson(rawText: string): ArtDirectorNormalizedResponse {
  const cleaned = stripMarkdownCodeFences(rawText || '').trim();
  let parsed: Record<string, unknown> = {};
  try {
    const candidate = JSON.parse(cleaned);
    if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
      parsed = candidate as Record<string, unknown>;
    }
  } catch {
    // fallback defaults handled below
  }

  const rawPack = String(parsed.recommendedPack || '').trim().toLowerCase();
  const recommendedPack: AllowedArtDirectorPack = (
    VISUAL_STUDIO_ALLOWED_PACKS as readonly string[]
  ).includes(rawPack)
    ? (rawPack as AllowedArtDirectorPack)
    : 'night-cinema';

  const rawZone = String(parsed.safeTextZone || '').trim().toLowerCase();
  const safeTextZone: 'top' | 'middle' | 'bottom' =
    rawZone === 'top' || rawZone === 'middle' || rawZone === 'bottom'
      ? rawZone
      : 'bottom';

  const rawScrim = Number(parsed.recommendedScrim);
  const recommendedScrim = Number.isFinite(rawScrim)
    ? Math.max(0, Math.min(80, Math.round(rawScrim)))
    : 42;

  const fallbackHooks: [string, string, string] = [
    'Most people scroll past the exact frame that builds trust.',
    'One deliberate visual tweak changes how the story lands.',
    'Here is what happened right before this frame.',
  ];
  const incomingHooks = Array.isArray(parsed.hookSuggestions)
    ? parsed.hookSuggestions
        .map((item) => String(item || '').trim().slice(0, 120))
        .filter(Boolean)
    : [];
  const hookSuggestions: [string, string, string] = [
    incomingHooks[0] || fallbackHooks[0],
    incomingHooks[1] || fallbackHooks[1],
    incomingHooks[2] || fallbackHooks[2],
  ];

  const ctaSuggestion =
    String(parsed.ctaSuggestion || '').trim().slice(0, 64) || 'SAVE THIS FRAME';

  const rationale =
    String(parsed.rationale || '').trim().slice(0, 260) ||
    'Balanced readability scrim and focal zone based on subject contrast and framing.';

  return {
    recommendedPack,
    safeTextZone,
    recommendedScrim,
    hookSuggestions,
    ctaSuggestion,
    rationale,
  };
}

export function createVisualStudioRouter(
  deps: VisualStudioRouterDependencies = {}
): express.Router {
  const router = express.Router();
  const timeoutMs = deps.timeoutMs ?? DEFAULT_ART_DIRECTOR_TIMEOUT_MS;

  router.post('/art-direct', requireVerifiedUserOrGuest, async (req: AuthRequest, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;

    const parsedImg = parseValidatedImageDataUrl(body.imageDataUrl);
    if (!parsedImg.ok) {
      return res.status(parsedImg.status).json({
        ok: false,
        code: parsedImg.code,
        error: parsedImg.error,
      });
    }

    const aspectRatio = body.aspectRatio === '4:5' ? '4:5' : '9:16';
    const currentHeadline =
      typeof body.headline === 'string' ? body.headline.trim().slice(0, 180) : '';
    const storyContext =
      typeof body.storyContext === 'string' ? body.storyContext.trim().slice(0, 320) : '';
    const creatorNiche =
      typeof body.creatorNiche === 'string' ? body.creatorNiche.trim().slice(0, 140) : '';

    const systemPrompt = [
      'You are a world-class Editorial Art Director for Instagram Stories (9:16) and Feed Posts (4:5).',
      'Analyze the provided photo lighting, subject position, visual noise, and tone.',
      'Return ONLY valid JSON with these exact keys:',
      '{',
      '  "recommendedPack": one of ["night-cinema","raw-documentary","clean-tech","sport-performance","editorial-magazine","warm-minimalist"],',
      '  "safeTextZone": one of ["top","middle","bottom"] (pick the cleanest low-clutter area that never covers faces or primary subject),',
      '  "recommendedScrim": integer 0 to 80 (gradient scrim strength for crisp text contrast),',
      '  "hookSuggestions": array of EXACTLY 3 punchy, natural, zero-cliche headline hooks (max 10 words each),',
      '  "ctaSuggestion": short crisp CTA pill label (2 to 5 words),',
      '  "rationale": 1 concise sentence explaining the visual art direction choice.',
      '}',
    ].join('\n');

    const userPrompt = [
      `Target Format: ${aspectRatio} (${aspectRatio === '9:16' ? 'Instagram Story' : 'Instagram Post'})`,
      creatorNiche ? `Creator Niche: ${creatorNiche}` : '',
      currentHeadline ? `Current Draft Headline: ${currentHeadline}` : '',
      storyContext ? `Context: ${storyContext}` : '',
      'Analyze the frame now and respond strictly with JSON.',
    ]
      .filter(Boolean)
      .join('\n');

    const contents = [
      {
        role: 'user',
        parts: [
          {
            inlineData: {
              mimeType: parsedImg.mimeType,
              data: parsedImg.base64Data,
            },
          },
          { text: userPrompt },
        ],
      },
    ];

    const config: Record<string, unknown> = {
      systemInstruction: systemPrompt,
      responseMimeType: 'application/json',
      temperature: 0.45,
      maxOutputTokens: 512,
      thinkingConfig: {
        thinkingLevel: 'LOW',
      },
    };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      let rawText = '';

      if (deps.generateContentImpl) {
        const result = await deps.generateContentImpl({
          model: 'gemini-3.8-flash',
          contents,
          config,
          signal: controller.signal,
        });
        rawText = result.text || '';
      } else {
        const routedPromise = executeRoutedGenerateContent({
          task: 'general',
          reasoningOverride: 'low',
          singleModelProbe: {
            model: 'gemini-3.8-flash',
            thinkingLevel: 'low',
          },
          params: {
            model: 'gemini-3.8-flash',
            contents,
            config: {
              ...config,
              abortSignal: controller.signal,
            },
          },
        });

        const timeoutPromise = new Promise<never>((_resolve, reject) => {
          controller.signal.addEventListener(
            'abort',
            () => reject(new Error('AI_ART_DIRECTOR_TIMEOUT')),
            { once: true }
          );
        });

        const routed = await Promise.race([routedPromise, timeoutPromise]);
        rawText = String(routed?.response?.text || '');
      }

      const direction = normalizeArtDirectorJson(rawText);
      return res.json({
        ok: true,
        model: 'gemini-3.8-flash',
        direction,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg === 'AI_ART_DIRECTOR_TIMEOUT' || controller.signal.aborted) {
        return res.status(504).json({
          ok: false,
          code: 'AI_TIMEOUT',
          error: 'AI Art Director timed out. Please try again.',
        });
      }
      return res.status(502).json({
        ok: false,
        code: 'AI_ART_DIRECTOR_FAILED',
        error: sanitizeAiErrorMessageForUi(err),
      });
    } finally {
      clearTimeout(timer);
    }
  });

  return router;
}
