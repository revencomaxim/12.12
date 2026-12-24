import express from 'express';
import { requireVerifiedUserOrGuest, type AuthRequest } from '../middleware/auth.ts';
import {
  executeRoutedGenerateContent,
  sanitizeAiErrorMessageForUi,
  stripMarkdownCodeFences,
} from '../services/aiRouter.ts';
import {
  recordImageCostInActiveContext,
  type ImageCostTier,
} from '../../server/costTelemetry.ts';
import {
  getCreditStore,
  getUserWallet,
  isOwnerUnlimitedEmail,
  resolveCreditActor,
  resolveVisualImageActionAndGuard,
  sendBillingGuardError,
  withCredits,
  type CreditStore,
} from '../../server/creditsService.ts';
import {
  buildAiLanguageDirective,
  getRequestUiLanguage,
  localizeServerError,
} from '../../server/requestLanguage.ts';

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
  generateImageImpl?: (params: {
    prompt: string;
    model: string;
    imageTier: ImageCostTier;
    aspectRatio: string;
  }) => Promise<{ imageDataUrl: string; modelUsed?: string }>;
  creditStore?: CreditStore;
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

    const uiLanguage = getRequestUiLanguage(req);
    const parsedImg = parseValidatedImageDataUrl(body.imageDataUrl);
    if (!parsedImg.ok) {
      return res.status(parsedImg.status).json({
        ok: false,
        code: parsedImg.code,
        error: localizeServerError(parsedImg.code, uiLanguage, parsedImg.error).error,
      });
    }

    const aspectRatio = body.aspectRatio === '4:5' ? '4:5' : '9:16';
    const currentHeadline =
      typeof body.headline === 'string' ? body.headline.trim().slice(0, 180) : '';
    const storyContext =
      typeof body.storyContext === 'string' ? body.storyContext.trim().slice(0, 320) : '';
    const creatorNiche =
      typeof body.creatorNiche === 'string' ? body.creatorNiche.trim().slice(0, 140) : '';
    const contentLanguage =
      typeof body.contentLanguage === 'string'
        ? body.contentLanguage.trim()
        : typeof body.outputLanguage === 'string'
          ? body.outputLanguage.trim()
          : undefined;
    const artDirLangDirective = buildAiLanguageDirective({
      uiLanguage,
      contentLanguage,
      scope: 'script_and_content',
    });

    const systemPrompt = [
      'You are a world-class Editorial Art Director for Instagram Stories (9:16) and Feed Posts (4:5).',
      'Analyze the provided photo lighting, subject position, visual noise, and tone.',
      artDirLangDirective,
      'Return ONLY valid JSON with these exact keys:',
      '{',
      '  "recommendedPack": one of ["night-cinema","raw-documentary","clean-tech","sport-performance","editorial-magazine","warm-minimalist"],',
      '  "safeTextZone": one of ["top","middle","bottom"] (pick the cleanest low-clutter area that never covers faces or primary subject),',
      '  "recommendedScrim": integer 0 to 80 (gradient scrim strength for crisp text contrast),',
      '  "hookSuggestions": array of EXACTLY 3 punchy, natural, zero-cliche headline hooks (max 10 words each, in the content language),',
      '  "ctaSuggestion": short crisp CTA pill label (2 to 5 words, in the content language),',
      '  "rationale": 1 concise sentence explaining the visual art direction choice (in the creator UI language).',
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
      const store = deps.creditStore ?? getCreditStore();
      const executeArtDirection = async () => {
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

        return normalizeArtDirectorJson(rawText);
      };

      const { result: direction } = await withCredits(
        req,
        'script_quick_rewrite',
        async () => executeArtDirection(),
        {
          res,
          store,
          metadata: { route: 'POST /api/visual-studio/art-direct' },
        }
      );

      return res.json({
        ok: true,
        model: 'gemini-3.8-flash',
        direction,
      });
    } catch (err) {
      if (sendBillingGuardError(res, err)) return;
      const msg = err instanceof Error ? err.message : String(err);
      const refunded = res.getHeader('X-Credits-Refunded') === 'true';
      if (msg === 'AI_ART_DIRECTOR_TIMEOUT' || controller.signal.aborted) {
        return res.status(504).json({
          ok: false,
          code: 'AI_TIMEOUT',
          error: localizeServerError('AI_ART_DIRECTOR_TIMEOUT', uiLanguage, 'AI Art Director timed out. Please try again.').error,
          ...(refunded ? { refunded: true, refundNotice: localizeServerError('NO_CREDITS_CHARGED', uiLanguage, 'No credits were charged.').error } : {}),
        });
      }
      return res.status(502).json({
        ok: false,
        code: 'AI_ART_DIRECTOR_FAILED',
        error: sanitizeAiErrorMessageForUi(err),
        ...(refunded ? { refunded: true, refundNotice: localizeServerError('NO_CREDITS_CHARGED', uiLanguage, 'No credits were charged.').error } : {}),
      });
    } finally {
      clearTimeout(timer);
    }
  });

  /**
   * POST /api/visual-studio/generate-image
   * Server-authoritative 1K (5 cr) vs Pro 2K (15 cr) image generation endpoint.
   * Free-tier non-owner users requesting Pro/2K receive HTTP 403 PLAN_UPGRADE_REQUIRED.
   */
  router.post('/generate-image', requireVerifiedUserOrGuest, async (req: AuthRequest, res) => {
    const uiLanguage = getRequestUiLanguage(req);
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 2000) : '';
    if (!prompt) {
      return res.status(400).json({
        ok: false,
        code: 'PROMPT_REQUIRED',
        error: localizeServerError('PROMPT_REQUIRED', uiLanguage, 'Provide a visual prompt to generate an image.').error,
      });
    }

    const aspectRatio =
      body.aspectRatio === '4:5' || body.aspectRatio === '1:1' || body.aspectRatio === '16:9'
        ? body.aspectRatio
        : '9:16';

    try {
      const store = deps.creditStore ?? getCreditStore();
      const actor = resolveCreditActor(req);
      const wallet = await getUserWallet({
        userId: actor.userId,
        email: actor.email,
        accountCreatedAt: actor.accountCreatedAt,
        store,
      });

      // Server-side tier detection (NEVER trust client-supplied credit cost) + Free-tier 2K block
      const { actionKey, imageTier } = resolveVisualImageActionAndGuard({
        planTier: wallet.effectivePlanTier ?? wallet.planTier,
        isUnlimitedOwner: wallet.isUnlimitedOwner || isOwnerUnlimitedEmail(actor.email),
        model: body.model ?? body.imageModel,
        resolution: body.resolution,
        imageSize: body.imageSize,
        tier: body.tier ?? body.imageTier,
        quality: body.quality,
      });

      const resolvedModel =
        imageTier === '2k' ? 'gemini-3-pro-image' : 'gemini-3.1-flash-image';

      const { result } = await withCredits(
        req,
        actionKey,
        async () => {
          recordImageCostInActiveContext({
            modelId: resolvedModel,
            imageCount: 1,
            imageTier,
          });

          if (deps.generateImageImpl) {
            return deps.generateImageImpl({
              prompt,
              model: resolvedModel,
              imageTier,
              aspectRatio,
            });
          }

          const routed = await executeRoutedGenerateContent({
            task: 'general',
            reasoningOverride: 'low',
            singleModelProbe: {
              model: resolvedModel as any,
              thinkingLevel: 'low',
            },
            params: {
              model: resolvedModel,
              contents: [{ role: 'user', parts: [{ text: prompt }] }],
              config: {
                responseModalities: ['IMAGE'],
              },
            },
          });

          const parts = ((routed?.response as any)?.candidates?.[0]?.content?.parts || []) as Array<{
            inlineData?: { mimeType?: string; data?: string };
          }>;
          const imgPart = parts.find((p) => p?.inlineData?.data);
          if (!imgPart?.inlineData?.data) {
            throw new Error('Image model did not return image bytes.');
          }
          return {
            imageDataUrl: `data:${imgPart.inlineData.mimeType || 'image/png'};base64,${imgPart.inlineData.data}`,
            modelUsed: resolvedModel,
          };
        },
        {
          res,
          store,
          metadata: {
            route: 'POST /api/visual-studio/generate-image',
            imageTier,
            aspectRatio,
          },
        }
      );

      return res.json({
        ok: true,
        model: result.modelUsed || resolvedModel,
        imageTier,
        imageDataUrl: result.imageDataUrl,
      });
    } catch (err) {
      if (sendBillingGuardError(res, err)) return;
      const refunded = res.getHeader('X-Credits-Refunded') === 'true';
      return res.status(502).json({
        ok: false,
        code: 'VISUAL_IMAGE_FAILED',
        error: sanitizeAiErrorMessageForUi(err),
        ...(refunded ? { refunded: true, refundNotice: localizeServerError('NO_CREDITS_CHARGED', uiLanguage, 'No credits were charged.').error } : {}),
      });
    }
  });

  return router;
}
