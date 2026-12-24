import crypto from 'node:crypto';
import express from 'express';
import { requireVerifiedUserOrGuest, type AuthRequest } from '../src/middleware/auth.ts';
import {
  executeRoutedGenerateContent,
  sanitizeAiErrorMessageForUi,
} from '../src/services/aiRouter.ts';
import { getR2Config } from '../src/services/r2Media.ts';
import { recordImageCostInActiveContext } from './costTelemetry.ts';
import {
  getCreditStore,
  resolveCreditActor,
  sendBillingGuardError,
  withCredits,
  type CreditStore,
} from './creditsService.ts';
import {
  uploadImageNoteBufferToR2,
  type AllowedImageNoteMimeType,
} from './imageNotesService.ts';
import { TOOL_CREDIT_WEIGHTS } from './planCatalog.ts';
import { getRequestUiLanguage, localizeServerError } from './requestLanguage.ts';

export type StoryboardFrameStylePreset = 'photoreal_frame' | 'director_sketch';
export type StoryboardFrameAspectRatio = '9:16' | '16:9';

export const STORYBOARD_FRAME_FAST_MODEL = 'gemini-3.1-flash-image';

export interface StoryboardFrameRequestInput {
  scriptId?: string;
  beatId?: string;
  section?: string;
  cameraAndFraming?: string;
  actionAndLighting?: string;
  visualCue?: string;
  studioFramingAndLighting?: string;
  formatId?: string;
  stylePreset?: StoryboardFrameStylePreset;
  aspectRatio?: StoryboardFrameAspectRatio;
  creatorVisualStyle?: string;
  cameraGear?: string;
}

export interface ValidatedStoryboardFrameInput {
  scriptId: string;
  beatId: string;
  section: string;
  cameraAndFraming: string;
  actionAndLighting: string;
  visualCue: string;
  studioFramingAndLighting: string;
  formatId: string;
  stylePreset: StoryboardFrameStylePreset;
  aspectRatio: StoryboardFrameAspectRatio;
  creatorVisualStyle: string;
  cameraGear: string;
}

export interface StoryboardFrameImageGenResult {
  buffer: Buffer;
  mimeType: AllowedImageNoteMimeType;
  modelUsed?: string;
}

export interface StoryboardFrameRouterDependencies {
  generateImageImpl?: (params: {
    prompt: string;
    model: string;
    aspectRatio: StoryboardFrameAspectRatio;
    stylePreset: StoryboardFrameStylePreset;
  }) => Promise<StoryboardFrameImageGenResult>;
  uploadToR2Impl?: (params: {
    r2Key: string;
    buffer: Buffer;
    mimeType: AllowedImageNoteMimeType;
  }) => Promise<{ ok: true; r2Key: string; imageUrl: string } | { ok: false; error: string }>;
  isR2ConfiguredImpl?: () => boolean;
  creditStore?: CreditStore;
}

const MAX_FIELD_CHARS = 800;
const MAX_COMBINED_VISUAL_CHARS = 1800;

function cleanTextField(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\r\n/g, '\n').trim().slice(0, maxLen);
}

function sanitizeKeySegment(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48);
  return cleaned || fallback;
}

function normalizeImageMimeType(raw: string | undefined): AllowedImageNoteMimeType {
  const lower = (raw || '').trim().toLowerCase();
  if (lower === 'image/jpeg' || lower === 'image/jpg') return 'image/jpeg';
  if (lower === 'image/webp') return 'image/webp';
  return 'image/png';
}

function mimeToExt(mime: AllowedImageNoteMimeType): string {
  if (mime === 'image/jpeg') return 'jpg';
  if (mime === 'image/webp') return 'webp';
  return 'png';
}

/**
 * Cheap synchronous payload validation executed strictly BEFORE reserving credits
 * so invalid / empty requests return HTTP 400 at $0 API cost.
 */
export function validateStoryboardFrameRequest(
  rawBody: unknown
): { ok: true; input: ValidatedStoryboardFrameInput } | { ok: false; error: string } {
  const body = (rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody)
    ? rawBody
    : {}) as Record<string, unknown>;

  const rawCamera = typeof body.cameraAndFraming === 'string' ? body.cameraAndFraming.trim() : '';
  const rawAction = typeof body.actionAndLighting === 'string' ? body.actionAndLighting.trim() : '';
  const rawVisual = typeof body.visualCue === 'string' ? body.visualCue.trim() : '';

  if (rawCamera.length > MAX_FIELD_CHARS) {
    return { ok: false, error: `cameraAndFraming exceeds maximum length (${MAX_FIELD_CHARS} characters).` };
  }
  if (rawAction.length > MAX_FIELD_CHARS) {
    return { ok: false, error: `actionAndLighting exceeds maximum length (${MAX_FIELD_CHARS} characters).` };
  }
  if (rawVisual.length > MAX_FIELD_CHARS) {
    return { ok: false, error: `visualCue exceeds maximum length (${MAX_FIELD_CHARS} characters).` };
  }
  if (!rawCamera && !rawAction && !rawVisual) {
    return {
      ok: false,
      error: 'Provide cameraAndFraming, actionAndLighting, or visualCue to generate a storyboard frame.',
    };
  }
  if (rawCamera.length + rawAction.length + rawVisual.length > MAX_COMBINED_VISUAL_CHARS) {
    return {
      ok: false,
      error: `Combined visual fields exceed maximum length (${MAX_COMBINED_VISUAL_CHARS} characters).`,
    };
  }

  const rawStyle = typeof body.stylePreset === 'string' ? body.stylePreset.trim() : '';
  const stylePreset: StoryboardFrameStylePreset =
    rawStyle === 'director_sketch' ? 'director_sketch' : 'photoreal_frame';

  const rawAspect = typeof body.aspectRatio === 'string' ? body.aspectRatio.trim() : '';
  const aspectRatio: StoryboardFrameAspectRatio = rawAspect === '16:9' ? '16:9' : '9:16';

  return {
    ok: true,
    input: {
      scriptId: cleanTextField(body.scriptId, 96),
      beatId: cleanTextField(body.beatId, 96),
      section: cleanTextField(body.section, 140),
      cameraAndFraming: rawCamera,
      actionAndLighting: rawAction,
      visualCue: rawVisual,
      studioFramingAndLighting: cleanTextField(
        body.studioFramingAndLighting ?? body.framingAndLighting,
        320
      ),
      formatId: cleanTextField(body.formatId, 64),
      stylePreset,
      aspectRatio,
      creatorVisualStyle: cleanTextField(body.creatorVisualStyle, 360),
      cameraGear: cleanTextField(body.cameraGear, 220),
    },
  };
}

/**
 * Director-accurate visual storyboard prompt compiler.
 * Enforces vertical 9:16 framing (or 16:9 when explicitly requested), grounded real-world
 * creator production aesthetics, and strict zero-text / zero-watermark guardrails.
 */
export function buildStoryboardFramePrompt(input: ValidatedStoryboardFrameInput): string {
  const framingLine = input.cameraAndFraming || input.visualCue;
  const actionLine = input.actionAndLighting;
  const isSplitScreen = input.formatId === 'split_screen_comparison';

  const orientationDesc =
    input.aspectRatio === '16:9'
      ? 'horizontal 16:9 widescreen composition'
      : 'vertical 9:16 short-form video frame composition (portrait mobile cinema framing)';

  const styleDirection =
    input.stylePreset === 'director_sketch'
      ? 'Visual style: clean monochrome graphite & ink cinematic storyboard pre-vis sketch on neutral dark-tinted studio paper, crisp architectural perspective lines, clear foreground/midground/background depth, subtle directional lighting arrows/shading, no cluttered hatching.'
      : 'Visual style: realistic natural camera still frame captured on a real mirrorless/cinema camera or flagship phone, grounded real-world textures, authentic available or practical studio lighting, subtle filmic depth of field — NOT synthetic CGI, NOT sci-fi neon VFX, NOT Hollywood explosions.';

  const textGuardrail = isSplitScreen
    ? 'Strict pixel hygiene: ZERO embedded text, ZERO captions, ZERO letters, ZERO numbers, ZERO watermarks, ZERO social-media UI overlays. Clean split-screen visual comparison framing is allowed for this format.'
    : 'Strict pixel hygiene: ZERO embedded text, ZERO captions, ZERO titles, ZERO letters, ZERO watermarks, ZERO UI overlays, and ZERO split-frame borders or collage panels. Render one single clean unobstructed camera frame.';

  const lines: string[] = [
    `Create a single director's pre-visualization storyboard reference frame in ${orientationDesc}.`,
    styleDirection,
    input.section ? `Shot / Scene Label: ${input.section}.` : '',
    framingLine ? `Camera & Framing: ${framingLine}.` : '',
    actionLine ? `Subject Action & Lighting: ${actionLine}.` : '',
    input.visualCue && input.cameraAndFraming && input.visualCue !== input.cameraAndFraming
      ? `Additional Visual Note: ${input.visualCue}.`
      : '',
    input.studioFramingAndLighting
      ? `Overall Studio Setup & Mood: ${input.studioFramingAndLighting}.`
      : '',
    input.creatorVisualStyle
      ? `Creator Visual DNA & Look: ${input.creatorVisualStyle}.`
      : '',
    input.cameraGear
      ? `Physical Camera / Lens Grounding: ${input.cameraGear}.`
      : '',
    'Keep the environment, props, and lighting physically realistic and achievable for a real creator shoot on set.',
    textGuardrail,
  ].filter(Boolean);

  return lines.join('\n');
}

async function defaultGenerateFastStoryboardImage(params: {
  prompt: string;
  model: string;
  aspectRatio: StoryboardFrameAspectRatio;
}): Promise<StoryboardFrameImageGenResult> {
  const routed = await executeRoutedGenerateContent({
    task: 'general',
    reasoningOverride: 'low',
    singleModelProbe: {
      model: params.model as any,
      thinkingLevel: 'low',
    },
    params: {
      model: params.model,
      contents: [{ role: 'user', parts: [{ text: params.prompt }] }],
      config: {
        responseModalities: ['IMAGE'],
        imageConfig: {
          aspectRatio: params.aspectRatio,
        },
      } as Record<string, unknown>,
    },
  });

  const parts = ((routed?.response as any)?.candidates?.[0]?.content?.parts || []) as Array<{
    inlineData?: { mimeType?: string; data?: string };
  }>;
  const imgPart = parts.find((p) => p?.inlineData?.data);
  if (!imgPart?.inlineData?.data) {
    throw new Error('Image model did not return storyboard frame bytes.');
  }

  const mimeType = normalizeImageMimeType(imgPart.inlineData.mimeType);
  const buffer = Buffer.from(imgPart.inlineData.data, 'base64');
  if (buffer.length < 32) {
    throw new Error('Image model returned an empty storyboard frame.');
  }

  return {
    buffer,
    mimeType,
    modelUsed: params.model,
  };
}

/**
 * Express router mounting `POST /storyboard-frame` (under `/api/scripts`).
 * Enforces:
 * 1. Auth via `requireVerifiedUserOrGuest`
 * 2. Cheap synchronous 400 validation BEFORE reserving credits ($0 API cost)
 * 3. Server-authoritative `withCredits(req, 'storyboard_frame', ...)` (`5 cr`, fast 1K tier)
 * 4. R2 upload via existing `uploadImageNoteBufferToR2` helper (never storing base64 in Postgres when R2 is configured)
 * 5. Strict Zero-Data-on-Refund on any generation or R2 upload failure
 */
export function createStoryboardFrameRouter(deps: StoryboardFrameRouterDependencies = {}) {
  const router = express.Router();

  router.get('/storyboard-frame/config', (_req, res) => {
    return res.json({
      ok: true,
      actionKey: 'storyboard_frame',
      creditCost: TOOL_CREDIT_WEIGHTS.storyboard_frame,
      model: STORYBOARD_FRAME_FAST_MODEL,
    });
  });

  router.post('/storyboard-frame', requireVerifiedUserOrGuest, async (req: AuthRequest, res) => {
    const uiLanguage = getRequestUiLanguage(req);
    const validated = validateStoryboardFrameRequest(req.body);
    if (!validated.ok) {
      return res.status(400).json({
        ok: false,
        code: 'INVALID_STORYBOARD_FRAME_INPUT',
        error: validated.error.includes('Provide cameraAndFraming')
          ? localizeServerError('STORYBOARD_FIELDS_REQUIRED', uiLanguage, validated.error).error
          : validated.error,
      });
    }

    const input = validated.input;
    const compiledPrompt = buildStoryboardFramePrompt(input);
    const store = deps.creditStore ?? getCreditStore();
    const actor = resolveCreditActor(req);
    const safeUserSeg = sanitizeKeySegment(actor.userId || 'guest', 'guest');
    const safeScriptSeg = sanitizeKeySegment(input.scriptId || 'draft', 'draft');
    const creditsCost = TOOL_CREDIT_WEIGHTS.storyboard_frame;

    try {
      const { result } = await withCredits(
        req,
        'storyboard_frame',
        async () => {
          recordImageCostInActiveContext({
            modelId: STORYBOARD_FRAME_FAST_MODEL,
            imageCount: 1,
            imageTier: '1k',
          });

          const generated = deps.generateImageImpl
            ? await deps.generateImageImpl({
                prompt: compiledPrompt,
                model: STORYBOARD_FRAME_FAST_MODEL,
                aspectRatio: input.aspectRatio,
                stylePreset: input.stylePreset,
              })
            : await defaultGenerateFastStoryboardImage({
                prompt: compiledPrompt,
                model: STORYBOARD_FRAME_FAST_MODEL,
                aspectRatio: input.aspectRatio,
              });

          if (!generated?.buffer || generated.buffer.length === 0) {
            throw new Error('Storyboard frame generator returned empty image bytes.');
          }

          const mimeType = normalizeImageMimeType(generated.mimeType);
          const ext = mimeToExt(mimeType);
          const r2Configured = deps.isR2ConfiguredImpl
            ? deps.isR2ConfiguredImpl()
            : getR2Config().configured;

          let imageUrl = '';
          if (r2Configured || deps.uploadToR2Impl) {
            const r2Key = `storyboard-frames/${safeUserSeg}/${safeScriptSeg}/${crypto.randomUUID()}.${ext}`;
            const uploadRes = deps.uploadToR2Impl
              ? await deps.uploadToR2Impl({ r2Key, buffer: generated.buffer, mimeType })
              : await uploadImageNoteBufferToR2({ r2Key, buffer: generated.buffer, mimeType });

            if (!uploadRes.ok) {
              throw new Error(uploadRes.error || 'Failed to upload storyboard frame to R2 storage.');
            }
            imageUrl = uploadRes.imageUrl;
          } else {
            // Local-dev-only fallback when R2 credentials are explicitly absent
            imageUrl = `data:${mimeType};base64,${generated.buffer.toString('base64')}`;
          }

          return {
            imageUrl,
            modelUsed: generated.modelUsed || STORYBOARD_FRAME_FAST_MODEL,
          };
        },
        {
          res,
          store,
          metadata: {
            route: 'POST /api/scripts/storyboard-frame',
            aspectRatio: input.aspectRatio,
            stylePreset: input.stylePreset,
            formatId: input.formatId || null,
            beatId: input.beatId || null,
          },
        }
      );

      return res.json({
        ok: true,
        imageUrl: result.imageUrl,
        compiledPrompt,
        aspectRatio: input.aspectRatio,
        stylePreset: input.stylePreset,
        creditsCharged: creditsCost,
        model: result.modelUsed,
      });
    } catch (err) {
      if (sendBillingGuardError(res, err)) return;
      const refunded = res.getHeader('X-Credits-Refunded') === 'true';
      return res.status(502).json({
        ok: false,
        code: 'STORYBOARD_FRAME_FAILED',
        error: sanitizeAiErrorMessageForUi(err),
        ...(refunded ? { refunded: true, refundNotice: localizeServerError('NO_CREDITS_CHARGED', uiLanguage, 'No credits were charged.').error } : {}),
      });
    }
  });

  return router;
}
