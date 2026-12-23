import type { NextFunction, Response } from 'express';
import type { AuthRequest } from '../src/middleware/auth.ts';
import {
  accumulatorToCreditTelemetry,
  checkFreeUxFairUseRateLimit,
  createEmptyCostAccumulator,
  recordImageCostInActiveContext,
  recordZeroCreditTelemetry,
  runWithCostAccumulator,
} from './costTelemetry.ts';
import {
  BREAKDOWN_CREDIT_OFFSET_AMOUNT,
  PlanUpgradeRequiredError,
  applyCreditRefundResponseHeaders,
  applyCreditResponseHeaders,
  assertEmailVerifiedForFreeCredits,
  getCreditStore,
  getUserWallet,
  hasRecentPaidBreakdownForReel,
  isOwnerUnlimitedEmail,
  refundCredits,
  reserveCredits,
  resolveCreditActor,
  resolveVisualImageActionAndGuard,
  sendBillingGuardError,
  settleCredits,
  type CreditStore,
  type ReserveCreditsResult,
} from './creditsService.ts';
import { TOOL_CREDIT_WEIGHTS, type CreditActionKey, type PlanTier } from './planCatalog.ts';
import {
  assertWithinRefundAbuseLimit,
  recordRefundedFailure,
} from './refundAbuseGuard.ts';
import { sanitizeInstagramHandleInput } from '../src/utils/channelPulseViewMath.ts';
import { getRequestUiLanguage, localizeServerError } from './requestLanguage.ts';
import type { UiLanguage } from '../src/i18n/supportedLanguages.ts';

export type RouteCreditPolicy =
  | {
      mode: 'metered';
      actionKey: CreditActionKey;
      /** When true, Free-tier non-owner users receive HTTP 403 PLAN_UPGRADE_REQUIRED */
      blockFreeTier?: {
        feature: string;
        requiredPlan: 'starter' | 'pro' | 'studio';
        message: string;
      };
    }
  | {
      mode: 'visual_image';
    }
  | {
      mode: 'board_chat_dynamic';
    }
  | {
      mode: 'zero_credit_fair_use';
      actionKey: string;
    };

export interface RequestCreditContext {
  ledgerId: string;
  reservation: ReserveCreditsResult;
  markCacheHit: () => void;
  markFallbackNoCharge: (reason?: string) => void;
}

export interface MeteredAuthRequest extends AuthRequest {
  creditContext?: RequestCreditContext;
}

/**
 * Single declarative metering policy table covering EVERY cost-bearing AI & ScrapeCreators
 * endpoint registered directly on `server.ts` (plus lightweight zero-credit UX helpers).
 *
 * Special custom-logic routes handled directly inside their route modules:
 * - POST /api/copilot/chat & POST /api/agent/execute (Brain V2 SSE + Hard Tier Step Cap)
 * - POST /api/reels/feed, /load-more, /batch-more, /scout-niche, /:shortcode/analyze,
 *   /vault/:shortcode/reanalyze, /ingest-url (VideoRadar Free-tier guard + Smart Cache Guard)
 * - POST /api/visual-studio/generate-image & /art-direct (Visual Studio Router)
 * - POST /api/scripts/storyboard-frame (Storyboard Frame Router — validates 400 before reserving credits + withCredits('storyboard_frame'))
 */
export const ROUTE_CREDIT_POLICY_TABLE: Readonly<Record<string, RouteCreditPolicy>> = Object.freeze({
  // --------------------------------------------------------------------------
  // ZERO-CREDIT LIGHTWEIGHT UX HELPERS (Fair-use rate limit + real USD telemetry)
  // --------------------------------------------------------------------------
  'POST /api/brainstorm/sparks': { mode: 'zero_credit_fair_use', actionKey: 'ux_brainstorm_sparks' },
  'POST /api/brainstorm/questions': { mode: 'zero_credit_fair_use', actionKey: 'ux_brainstorm_questions' },
  'POST /api/scripts/brief-questions': { mode: 'zero_credit_fair_use', actionKey: 'ux_brief_questions' },
  'POST /api/scripts/compile-structure': { mode: 'zero_credit_fair_use', actionKey: 'ux_compile_structure' },
  'POST /api/scripts/brief-sparks': { mode: 'zero_credit_fair_use', actionKey: 'ux_brief_sparks' },
  'POST /api/scripts/brief-copilot': { mode: 'zero_credit_fair_use', actionKey: 'ux_brief_copilot' },
  'POST /api/scripts/preflight-audit': { mode: 'zero_credit_fair_use', actionKey: 'ux_preflight_audit' },
  'POST /api/scripts/slot-suggestions': { mode: 'zero_credit_fair_use', actionKey: 'ux_slot_suggestions' },
  'POST /api/scripts/learn-from-edits': { mode: 'zero_credit_fair_use', actionKey: 'ux_edit_diff_distillation' },
  'POST /api/copilot/threads/title': { mode: 'zero_credit_fair_use', actionKey: 'ux_thread_title' },
  'POST /api/board/suggest-next-step': { mode: 'zero_credit_fair_use', actionKey: 'ux_suggest_next_step' },
  'POST /api/board/search-suggestions': { mode: 'zero_credit_fair_use', actionKey: 'ux_search_suggestions' },
  'POST /api/voice-dna/preview': { mode: 'zero_credit_fair_use', actionKey: 'ux_voice_dna_preview' },
  'POST /api/carousels/ideas': { mode: 'zero_credit_fair_use', actionKey: 'ux_carousel_ideas' },
  'POST /api/storyboard/organize': { mode: 'zero_credit_fair_use', actionKey: 'ux_storyboard_organize' },

  // --------------------------------------------------------------------------
  // VOICE TRANSCRIPTION / TTS (1 cr — voice_transcribe)
  // --------------------------------------------------------------------------
  'POST /api/audio/transcribe': { mode: 'metered', actionKey: 'voice_transcribe' },
  'POST /api/board/transcribe-voice': { mode: 'metered', actionKey: 'voice_transcribe' },
  'POST /api/audio/tts': { mode: 'metered', actionKey: 'voice_transcribe' },

  // --------------------------------------------------------------------------
  // SINGLE-BEAT QUICK REWRITE / AI ENHANCE (1 cr — script_quick_rewrite)
  // --------------------------------------------------------------------------
  'POST /api/scripts/rewrite-beat': { mode: 'metered', actionKey: 'script_quick_rewrite' },
  'POST /api/scripts/text-hooks': { mode: 'metered', actionKey: 'script_quick_rewrite' },
  'POST /api/scripts/gravity-cut-notes': { mode: 'metered', actionKey: 'script_quick_rewrite' },
  'POST /api/scripts/rhythm-liveness': { mode: 'metered', actionKey: 'script_quick_rewrite' },
  'POST /api/scripts/blueprint-dna-preview': { mode: 'metered', actionKey: 'script_quick_rewrite' },
  'POST /api/scripts/rank-hook-bank': { mode: 'metered', actionKey: 'script_quick_rewrite' },
  'POST /api/scripts/generate-concepts-from-brief': { mode: 'metered', actionKey: 'script_quick_rewrite' },
  'POST /api/scripts/voice-fidelity-pass': { mode: 'metered', actionKey: 'script_quick_rewrite' },
  'POST /api/ai/ig-stories/regenerate-frame': { mode: 'metered', actionKey: 'script_quick_rewrite' },
  'POST /api/vault/adapt-hooks': { mode: 'metered', actionKey: 'script_quick_rewrite' },
  'POST /api/carousels/hook-variants': { mode: 'metered', actionKey: 'script_quick_rewrite' },
  'POST /api/agent/brand-refine': { mode: 'metered', actionKey: 'script_quick_rewrite' },
  'POST /api/agent/composer-assist': { mode: 'metered', actionKey: 'script_quick_rewrite' },
  'POST /api/board/remix-prompt': { mode: 'metered', actionKey: 'script_quick_rewrite' },
  'POST /api/board/extract-ready-post': { mode: 'metered', actionKey: 'script_quick_rewrite' },
  'POST /api/board/mindmap': { mode: 'metered', actionKey: 'script_quick_rewrite' },
  'POST /api/director/check-frame': { mode: 'metered', actionKey: 'script_quick_rewrite' },
  'POST /api/director/voice-turn': { mode: 'metered', actionKey: 'script_quick_rewrite' },

  // --------------------------------------------------------------------------
  // ROUGH CUT AI ANALYZE & ASSEMBLE (2 cr — rough_cut_ai)
  // --------------------------------------------------------------------------
  'POST /api/scripts/rough-cut-analyze': { mode: 'metered', actionKey: 'rough_cut_ai' },
  'POST /api/scripts/rough-cut-assemble': { mode: 'metered', actionKey: 'rough_cut_ai' },
  'POST /api/music/generate': { mode: 'metered', actionKey: 'rough_cut_ai' },

  // --------------------------------------------------------------------------
  // REEL & VIDEO DEEP ANALYSIS / DIRECTOR TOOLS (2 cr — reel_deep_analyze)
  // --------------------------------------------------------------------------
  'POST /api/video/analyze-url': { mode: 'metered', actionKey: 'reel_deep_analyze' },
  'POST /api/board/analyze-uploaded-video': { mode: 'metered', actionKey: 'reel_deep_analyze' },
  'POST /api/board/ingest-url': { mode: 'metered', actionKey: 'reel_deep_analyze' },
  'POST /api/board/ingest-media': { mode: 'metered', actionKey: 'reel_deep_analyze' },
  'POST /api/scripts/analyze-performance': { mode: 'metered', actionKey: 'reel_deep_analyze' },
  'POST /api/voice-dna/analyze': { mode: 'metered', actionKey: 'reel_deep_analyze' },
  'POST /api/style/analyze': { mode: 'metered', actionKey: 'reel_deep_analyze' },
  'POST /api/board/voice-dna': { mode: 'metered', actionKey: 'reel_deep_analyze' },
  'POST /api/carousels/analyze-reference': { mode: 'metered', actionKey: 'reel_deep_analyze' },
  'POST /api/carousels/analyze-style-ref': { mode: 'metered', actionKey: 'reel_deep_analyze' },
  'POST /api/carousels/audit-layout': { mode: 'metered', actionKey: 'reel_deep_analyze' },
  'POST /api/director/frame-doctor': { mode: 'metered', actionKey: 'reel_deep_analyze' },
  'POST /api/director/camera-recipe': { mode: 'metered', actionKey: 'reel_deep_analyze' },
  'POST /api/director/shot-list': { mode: 'metered', actionKey: 'reel_deep_analyze' },
  'POST /api/director/hook-autopsy': { mode: 'metered', actionKey: 'reel_deep_analyze' },
  'POST /api/director/packaging': { mode: 'metered', actionKey: 'reel_deep_analyze' },
  'POST /api/director/set-rescue': { mode: 'metered', actionKey: 'reel_deep_analyze' },
  'POST /api/director/transitions': { mode: 'metered', actionKey: 'reel_deep_analyze' },
  'POST /api/director/polish': { mode: 'metered', actionKey: 'reel_deep_analyze' },
  'POST /api/scenes/scan-location': { mode: 'metered', actionKey: 'reel_deep_analyze' },
  'POST /api/instagram/import-views-scan': { mode: 'metered', actionKey: 'reel_deep_analyze' },
  'POST /api/instagram/daily-pulse': { mode: 'metered', actionKey: 'reel_deep_analyze' },
  'POST /api/creator-brain/train-from-reel': { mode: 'metered', actionKey: 'reel_deep_analyze' },
  'POST /api/brainstorm/ideas': { mode: 'metered', actionKey: 'reel_deep_analyze' },
  'POST /api/brainstorm/toolkit': { mode: 'metered', actionKey: 'reel_deep_analyze' },

  // --------------------------------------------------------------------------
  // LIVE SCOUTING / DISCOVERY PULLS (3 cr — radar_manual_pull)
  // --------------------------------------------------------------------------
  'POST /api/board/scout-videos': {
    mode: 'metered',
    actionKey: 'radar_manual_pull',
    blockFreeTier: {
      feature: 'radar_manual_pull',
      requiredPlan: 'starter',
      message: 'Upgrade to Starter to pull live fresh niche waves.',
    },
  },
  'POST /api/agent/discover-creators': { mode: 'metered', actionKey: 'radar_manual_pull' },
  'POST /api/agent/meta-ads': { mode: 'metered', actionKey: 'radar_manual_pull' },
  'POST /api/board/outliers': { mode: 'metered', actionKey: 'radar_manual_pull' },

  // --------------------------------------------------------------------------
  // BRAIN / AGENT CHAT TURNS (3 cr — brain_turn)
  // --------------------------------------------------------------------------
  'POST /api/board/chat': { mode: 'board_chat_dynamic' },
  'POST /api/chat/send': { mode: 'metered', actionKey: 'brain_turn' },
  'POST /api/agent/research-skill': { mode: 'metered', actionKey: 'brain_turn' },

  // --------------------------------------------------------------------------
  // FULL SCRIPT / CAROUSEL / CAMPAIGN GENERATION (5 cr — script_generate)
  // Bundles Stage 1 + Rubric Critic + optional 1-pass revision inside ONE 5-cr charge!
  // --------------------------------------------------------------------------
  'POST /api/scripts/generate': { mode: 'metered', actionKey: 'script_generate' },
  'POST /api/scripts/generate-from-brief': { mode: 'metered', actionKey: 'script_generate' },
  'POST /api/scripts/from-chat': { mode: 'metered', actionKey: 'script_generate' },
  'POST /api/scripts/revise': { mode: 'metered', actionKey: 'script_generate' },
  'POST /api/video/blueprint/remix': { mode: 'metered', actionKey: 'script_generate' },
  'POST /api/carousels/generate': { mode: 'metered', actionKey: 'script_generate' },
  'POST /api/carousels/design-photos': { mode: 'metered', actionKey: 'script_generate' },
  'POST /api/campaign/multiply': { mode: 'metered', actionKey: 'script_generate' },
  'POST /api/board/repurpose': { mode: 'metered', actionKey: 'script_generate' },
  'POST /api/scenes/generate': { mode: 'metered', actionKey: 'script_generate' },
  'POST /api/storyboard/plan': { mode: 'metered', actionKey: 'script_generate' },

  // --------------------------------------------------------------------------
  // VISUAL IMAGE GENERATION (5 cr 1K / 15 cr 2K Pro; Free blocked from 2K)
  // --------------------------------------------------------------------------
  'POST /api/storyboard/frame-art': { mode: 'visual_image' },
  'POST /api/scenes/concept-still': { mode: 'visual_image' },
});

function normalizeRouteKey(req: AuthRequest): string {
  const method = String(req.method || 'GET').toUpperCase();
  const rawPath = String(req.originalUrl || req.url || req.path || '').split('?')[0];
  const cleanPath = rawPath.length > 1 ? rawPath.replace(/\/+$/, '') : rawPath;
  return `${method} ${cleanPath}`;
}

/**
 * Cheap synchronous payload validation BEFORE reserving credits or calling Vertex AI
 * so obviously malformed requests return HTTP 400 at $0 API cost.
 */
function validateMeteredRequestBeforeReservation(
  routeKey: string,
  body: Record<string, unknown>
): string | null {
  if (
    routeKey === 'POST /api/scripts/generate-concepts-from-brief' ||
    routeKey === 'POST /api/scripts/generate-from-brief'
  ) {
    const rawMode = typeof body.mode === 'string' ? body.mode.trim() : '';

    if (routeKey === 'POST /api/scripts/generate-from-brief' && rawMode === 'express') {
      const answersRec =
        body.answers && typeof body.answers === 'object' && !Array.isArray(body.answers)
          ? (body.answers as Record<string, unknown>)
          : null;
      const rawTopic = body.topic ?? answersRec?.subject;
      const topicStr = Array.isArray(rawTopic)
        ? rawTopic.map((s) => String(s || '').trim()).filter(Boolean).join(', ')
        : typeof rawTopic === 'string'
          ? rawTopic.trim()
          : '';
      if (!topicStr) {
        return 'topic is required to adapt a script.';
      }
      if (topicStr.length < 2) {
        return 'topic must be at least 2 characters.';
      }
      if (topicStr.length > 1000) {
        return 'topic exceeds maximum length (1000 characters).';
      }
      if (
        typeof body.optionalProof === 'string' &&
        body.optionalProof.trim().length > 1200
      ) {
        return 'optionalProof exceeds maximum length (1200 characters).';
      }
      if (
        body.targetDurationSec !== undefined &&
        body.targetDurationSec !== null &&
        body.targetDurationSec !== ''
      ) {
        const dur = Number(body.targetDurationSec);
        if (!Number.isFinite(dur) || dur < 15 || dur > 180) {
          return 'targetDurationSec must be between 15 and 180 seconds.';
        }
      }
      return null;
    }

    const profileId = typeof body.profileId === 'string' ? body.profileId.trim() : '';
    if (!profileId) return 'profileId is required.';
    if (rawMode !== 'adapt_reference' && rawMode !== 'from_scratch') {
      return routeKey === 'POST /api/scripts/generate-from-brief'
        ? 'mode must be "adapt_reference", "from_scratch", or "express".'
        : 'mode must be "adapt_reference" or "from_scratch".';
    }
    const answers =
      body.answers && typeof body.answers === 'object' && !Array.isArray(body.answers)
        ? (body.answers as Record<string, unknown>)
        : null;
    const rawSubject = answers?.subject;
    const subjectStr = Array.isArray(rawSubject)
      ? rawSubject.map((s) => String(s || '').trim()).filter(Boolean).join(', ')
      : typeof rawSubject === 'string'
        ? rawSubject.trim()
        : '';
    if (!answers || !subjectStr) {
      return 'answers.subject is required.';
    }
    if (subjectStr.length > 4000) {
      return 'answers.subject exceeds maximum length (4000 characters).';
    }
  }

  if (routeKey === 'POST /api/instagram/daily-pulse') {
    const rawHandle = body.instagramUrlOrHandle;
    if (typeof rawHandle === 'string' && rawHandle.trim()) {
      const sanitized = sanitizeInstagramHandleInput(rawHandle);
      if (!sanitized.ok) {
        return sanitized.error;
      }
    }
  }

  return null;
}

const ALLOWED_ERROR_RESPONSE_KEYS = new Set([
  'ok',
  'error',
  'message',
  'code',
  'params',
  'violations',
  'retryAfterSec',
  'retryAfterSeconds',
  'abortSource',
  'actionKey',
  'requiredCredits',
  'remainingCredits',
  'planTier',
  'nextResetAt',
  'feature',
  'requiredPlan',
]);

/**
 * Zero-Data-on-Refund sanitizer: guarantees refunded HTTP 4xx/5xx error bodies
 * NEVER leak partial generated scripts, concepts, images, or ideas while always
 * including localized `{ refunded: true, refundNotice }`.
 */
function sanitizeRefundedErrorPayload(
  payload: unknown,
  uiLanguage: UiLanguage = 'en'
): Record<string, unknown> {
  const defaultError = localizeServerError(
    'GENERATION_FAILED_SHORT',
    uiLanguage,
    'Generation failed. Please try again.'
  ).error;
  const refundNotice = localizeServerError(
    'NO_CREDITS_CHARGED',
    uiLanguage,
    'No credits were charged.'
  ).error;

  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    const src = payload as Record<string, unknown>;
    const clean: Record<string, unknown> = { ok: false };
    for (const [k, v] of Object.entries(src)) {
      if (ALLOWED_ERROR_RESPONSE_KEYS.has(k) && v !== undefined) {
        clean[k] = v;
      }
    }
    if (!clean.error) {
      clean.error =
        typeof clean.message === 'string' && clean.message ? clean.message : defaultError;
    }
    clean.refunded = true;
    clean.refundNotice = refundNotice;
    return clean;
  }

  const msg = typeof payload === 'string' && payload.trim() ? payload.trim() : defaultError;
  return {
    ok: false,
    error: msg,
    refunded: true,
    refundNotice,
  };
}

function isFallbackJsonPayload(payload: unknown): boolean {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
  const rec = payload as Record<string, unknown>;
  return (
    rec.usedFallback === true ||
    rec.fallbackUsed === true ||
    rec._structuredFallback === true
  );
}

export function createCreditMeterMiddleware(options: { store?: CreditStore } = {}) {
  return async (req: MeteredAuthRequest, res: Response, next: NextFunction) => {
    const routeKey = normalizeRouteKey(req);
    const policy = ROUTE_CREDIT_POLICY_TABLE[routeKey];
    if (!policy) {
      return next();
    }

    const { userId, email } = resolveCreditActor(req);
    if (!userId) {
      return next();
    }

    const store = options.store ?? getCreditStore();

    // 1. Zero-credit fair-use UX helpers (rate-limit + real USD telemetry, 0 credit deduction)
    if (policy.mode === 'zero_credit_fair_use') {
      let planTier: PlanTier = 'free';
      let isUnlimitedOwner = isOwnerUnlimitedEmail(email);
      try {
        const wallet = await getUserWallet({ userId, email, store });
        planTier = wallet.planTier;
        isUnlimitedOwner = wallet.isUnlimitedOwner || isUnlimitedOwner;
      } catch {
        // default safe 'free'
      }

      const rate = checkFreeUxFairUseRateLimit({
        userId,
        actionKey: policy.actionKey,
        planTier,
        isUnlimitedOwner,
      });

      if (!rate.allowed) {
        const uiLang = getRequestUiLanguage(req);
        const localized = localizeServerError(
          'FAIR_USE_RATE_LIMITED',
          uiLang,
          `Hourly fair-use limit (${rate.limit}/hr) reached for this helper. Try again shortly or upgrade.`,
          { limit: rate.limit, retryAfterSeconds: rate.retryAfterSeconds }
        );
        res.setHeader('Retry-After', String(rate.retryAfterSeconds));
        return res.status(429).json({
          ...localized,
          actionKey: policy.actionKey,
          limitPerHour: rate.limit,
          retryAfterSeconds: rate.retryAfterSeconds,
        });
      }

      res.setHeader('X-Credits-Deducted', '0');
      res.setHeader('X-Plan-Tier', planTier);

      let currentAcc = createEmptyCostAccumulator();
      let recorded = false;
      const finalizeZeroCredit = (active?: typeof currentAcc) => {
        if (recorded) return;
        const target = active ?? currentAcc;
        recorded = true;
        if (target.geminiCallCount > 0 || target.scrapecreatorsCalls > 0 || target.imageCount > 0) {
          recordZeroCreditTelemetry(
            {
              userId,
              actionKey: policy.actionKey,
              modelId: target.primaryModelId,
              inputTokens: target.inputTokens,
              outputTokens: target.outputTokens,
              cachedTokens: target.cachedTokens,
              scrapecreatorsCalls: target.scrapecreatorsCalls,
              imageCount: target.imageCount,
              imageTier: target.imageTier,
              estimatedUsdCost: target.estimatedUsdCost,
              metadata: { route: routeKey },
              store,
            },
            () => store
          );
        }
      };

      void runWithCostAccumulator(async (activeAcc) => {
        currentAcc = activeAcc;
        return new Promise<void>((resolve) => {
          const onDone = () => {
            finalizeZeroCredit(activeAcc);
            resolve();
          };
          res.once('finish', onDone);
          res.once('close', onDone);
          next();
        });
      }).catch(() => {});
      return;
    }

    // 2. Cheap synchronous input validation BEFORE reserving credits or touching AI ($0 cost)
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const validationErr = validateMeteredRequestBeforeReservation(routeKey, body);
    if (validationErr) {
      return res.status(400).json({ ok: false, error: validationErr });
    }

    // 3. Anti-abuse refund circuit breaker + Email-verification gate + Free-tier feature blocks BEFORE reserving credits
    let actionKey: CreditActionKey;
    let isVisualImageCharge = false;
    let resolvedImageTier: '1k' | '2k' = '1k';
    const emailOwnerBypass = isOwnerUnlimitedEmail(email);
    const { authUser, accountCreatedAt } = resolveCreditActor(req);

    try {
      assertWithinRefundAbuseLimit({
        userId,
        isUnlimitedOwner: emailOwnerBypass,
      });

      await assertEmailVerifiedForFreeCredits({
        userId,
        email,
        authUser,
        isUnlimitedOwner: emailOwnerBypass,
        store,
      });

      if (
        policy.mode === 'visual_image' ||
        (policy.mode === 'board_chat_dynamic' && body.toolMode === 'create-image')
      ) {
        const wallet = await getUserWallet({ userId, email, accountCreatedAt, store });
        const resolved = resolveVisualImageActionAndGuard({
          planTier: wallet.effectivePlanTier ?? wallet.planTier,
          isUnlimitedOwner: wallet.isUnlimitedOwner || emailOwnerBypass,
          model: body.model ?? body.imageModel,
          resolution: body.resolution,
          imageSize: body.imageSize,
          tier: body.tier ?? body.imageTier,
          quality: body.quality,
        });
        actionKey = resolved.actionKey;
        resolvedImageTier = resolved.imageTier;
        isVisualImageCharge = true;
      } else if (policy.mode === 'board_chat_dynamic') {
        actionKey = 'brain_turn';
      } else {
        if (policy.blockFreeTier) {
          const wallet = await getUserWallet({ userId, email, accountCreatedAt, store });
          const isOwner = wallet.isUnlimitedOwner || emailOwnerBypass;
          if ((wallet.effectivePlanTier ?? wallet.planTier) === 'free' && !isOwner) {
            throw new PlanUpgradeRequiredError({
              code: 'PLAN_UPGRADE_REQUIRED',
              ...policy.blockFreeTier,
            });
          }
        }
        actionKey = policy.actionKey;
      }
    } catch (err) {
      if (sendBillingGuardError(res, err, getRequestUiLanguage(req))) return;
      return next(err);
    }

    // 4. Atomic credit reservation BEFORE invoking downstream route handler
    // Same-reel breakdown offset: if user already paid for a deep breakdown (2 cr)
    // of this exact reel recently, charge 3 cr instead of 5 cr (zero double-charge).
    let requiredCreditsOverride: number | undefined;
    let reservationMetadata: Record<string, unknown> = { route: routeKey };
    if (routeKey === 'POST /api/scripts/generate-from-brief' && actionKey === 'script_generate') {
      const rawBody = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const refReelObj =
        rawBody.referenceReel && typeof rawBody.referenceReel === 'object'
          ? (rawBody.referenceReel as Record<string, unknown>)
          : null;
      const rawShortcode =
        (typeof refReelObj?.shortcode === 'string' && refReelObj.shortcode.trim()) ||
        (typeof rawBody.shortcode === 'string' && rawBody.shortcode.trim()) ||
        (typeof rawBody.referenceReelId === 'string' && rawBody.referenceReelId.trim()) ||
        (typeof refReelObj?.id === 'string' && refReelObj.id.trim()) ||
        '';
      if (rawShortcode && !emailOwnerBypass) {
        try {
          const eligible = await hasRecentPaidBreakdownForReel({
            userId,
            shortcode: rawShortcode,
            store,
          });
          if (eligible) {
            const originalCost = TOOL_CREDIT_WEIGHTS[actionKey];
            const discountedCost = Math.max(1, originalCost - BREAKDOWN_CREDIT_OFFSET_AMOUNT);
            requiredCreditsOverride = discountedCost;
            reservationMetadata = {
              ...reservationMetadata,
              shortcode: rawShortcode,
              breakdownCreditApplied: true,
              originalCost,
              chargedCredits: discountedCost,
              breakdownCreditAmount: BREAKDOWN_CREDIT_OFFSET_AMOUNT,
            };
          }
        } catch {
          // Non-fatal: fall back to standard full cost if ledger lookup fails.
        }
      }
    }

    let reservation: ReserveCreditsResult;
    try {
      reservation = await reserveCredits({
        userId,
        email,
        actionKey,
        requiredCredits: requiredCreditsOverride,
        metadata: reservationMetadata,
        store,
      });
    } catch (err) {
      if (sendBillingGuardError(res, err, getRequestUiLanguage(req))) return;
      return next(err);
    }

    if (reservationMetadata.breakdownCreditApplied && !res.headersSent) {
      res.setHeader('X-Breakdown-Credit-Applied', 'true');
      res.setHeader('X-Breakdown-Credit-Offset', String(BREAKDOWN_CREDIT_OFFSET_AMOUNT));
    }

    const isOwner = Boolean(
      reservation.ownerBypass || reservation.wallet.isUnlimitedOwner || emailOwnerBypass
    );
    const restoredTotalCredits =
      reservation.wallet.totalCredits + Math.abs(reservation.creditsDelta);

    let cacheHitRefundRequested = false;
    let fallbackNoChargeRequested = false;
    let fallbackNoChargeReason = 'fallback_no_charge';
    let finalized = false;
    let finalizationPromise: Promise<void> | null = null;
    let currentAcc = createEmptyCostAccumulator();

    req.creditContext = {
      ledgerId: reservation.ledgerId,
      reservation,
      markCacheHit: () => {
        cacheHitRefundRequested = true;
        if (!res.headersSent) {
          res.setHeader('X-Credits-Deducted', '0');
          res.setHeader('X-Credits-Remaining', String(restoredTotalCredits));
          res.setHeader('X-Plan-Tier', reservation.wallet.planTier);
        }
      },
      markFallbackNoCharge: (reason?: string) => {
        fallbackNoChargeRequested = true;
        if (reason && reason.trim()) fallbackNoChargeReason = reason.trim().slice(0, 120);
      },
    };

    /**
     * Finalizes credit settlement or refund ONCE. When called right before headers
     * flush on error (`statusCode >= 400`), guarantees:
     * - exact `monthly_delta` & `topup_delta` refund is persisted BEFORE response completes
     * - real incurred token / API USD telemetry is preserved on the refunded row
     * - `X-Credits-Remaining` reflects the restored balance and `X-Credits-Refunded: true`
     * - refund abuse circuit breaker records the failure
     */
    const finalizeBeforeFlush = (statusCode: number, isClientCloseWithoutResponse = false): Promise<void> => {
      if (finalizationPromise) return finalizationPromise;
      finalized = true;

      finalizationPromise = (async () => {
        const telemetry = accumulatorToCreditTelemetry(currentAcc);

        if (cacheHitRefundRequested) {
          if (!res.headersSent) {
            res.setHeader('X-Credits-Deducted', '0');
            res.setHeader('X-Credits-Remaining', String(restoredTotalCredits));
            res.setHeader('X-Plan-Tier', reservation.wallet.planTier);
          }
          await refundCredits({
            ledgerId: reservation.ledgerId,
            reason: 'cache_hit_zero_credit',
            telemetry,
            store,
          });
          return;
        }

        if (fallbackNoChargeRequested && statusCode < 400) {
          const refundOutcome = await refundCredits({
            ledgerId: reservation.ledgerId,
            reason: fallbackNoChargeReason,
            telemetry,
            store,
          });
          const restoredBalance = refundOutcome.wallet?.totalCredits ?? restoredTotalCredits;
          applyCreditRefundResponseHeaders(res, restoredBalance, reservation.wallet.planTier);
          return;
        }

        // Anti-abort exploit: NEVER auto-refund solely because the client closed the socket
        // without a genuine server/upstream/validation error response.
        if (isClientCloseWithoutResponse) {
          await settleCredits({
            ledgerId: reservation.ledgerId,
            telemetry,
            store,
          });
          return;
        }

        const isErrorResponse = statusCode >= 400;
        if (isErrorResponse) {
          const refundOutcome = await refundCredits({
            ledgerId: reservation.ledgerId,
            reason: `http_${statusCode}`,
            telemetry,
            store,
          });

          // Record non-400 failures in the sliding-window refund abuse breaker
          if (statusCode !== 400 && statusCode !== 401 && statusCode !== 402 && statusCode !== 403) {
            recordRefundedFailure({
              userId,
              isUnlimitedOwner: isOwner,
            });
          }

          const restoredBalance = refundOutcome.wallet?.totalCredits ?? restoredTotalCredits;
          applyCreditRefundResponseHeaders(res, restoredBalance, reservation.wallet.planTier);
          return;
        }

        // Genuine 2xx/3xx deliverable succeeded -> attach deducted headers & settle
        applyCreditResponseHeaders(res, reservation);
        await settleCredits({
          ledgerId: reservation.ledgerId,
          telemetry,
          store,
        });
      })().catch((err) => {
        console.error(`[credit-meter] Finalization error on ${routeKey}:`, err);
      });

      return finalizationPromise;
    };

    // Intercept res.json so headers + refund/settlement are guaranteed BEFORE bytes leave the server
    const originalJson = res.json.bind(res);
    const originalSend = res.send.bind(res);
    let interceptingJson = false;

    res.json = ((payload: unknown) => {
      if (interceptingJson || res.headersSent) {
        return originalJson(payload);
      }
      interceptingJson = true;
      const statusCode = res.statusCode || 200;
      const isError = statusCode >= 400;
      if (!isError && isFallbackJsonPayload(payload)) {
        fallbackNoChargeRequested = true;
      }
      const safePayload = isError
        ? sanitizeRefundedErrorPayload(payload, getRequestUiLanguage(req))
        : payload;

      void finalizeBeforeFlush(statusCode, false).finally(() => {
        if (!res.headersSent) {
          originalJson(safePayload);
        }
      });
      return res;
    }) as Response['json'];

    res.send = ((payload?: unknown) => {
      if (interceptingJson || res.headersSent) {
        return originalSend(payload);
      }
      const statusCode = res.statusCode || 200;
      if (statusCode >= 400) {
        interceptingJson = true;
        void finalizeBeforeFlush(statusCode, false).finally(() => {
          if (!res.headersSent) {
            originalSend(payload);
          }
        });
        return res;
      }
      applyCreditResponseHeaders(res, reservation);
      return originalSend(payload);
    }) as Response['send'];

    const runPromise = runWithCostAccumulator(async (activeAcc) => {
      currentAcc = activeAcc;
      if (isVisualImageCharge) {
        const batchCountRaw = Number(body.batchCount ?? 1);
        const imageCount = Number.isFinite(batchCountRaw)
          ? Math.max(1, Math.min(4, Math.round(batchCountRaw)))
          : 1;
        recordImageCostInActiveContext({
          modelId:
            resolvedImageTier === '2k' ? 'gemini-3-pro-image' : 'gemini-3.1-flash-image',
          imageCount,
          imageTier: resolvedImageTier,
        });
      }

      await new Promise<void>((resolve) => {
        const onDone = () => resolve();
        res.once('finish', onDone);
        res.once('close', onDone);
        next();
      });

      if (!finalized) {
        if (res.writableEnded) {
          await finalizeBeforeFlush(res.statusCode || 200, false);
        } else {
          // Client closed socket before a response completed -> DO NOT auto-refund (anti-abort exploit)
          await finalizeBeforeFlush(res.statusCode || 499, true);
        }
      }
    });

    runPromise.catch((err) => {
      console.error(`[credit-meter] Finalization error on ${routeKey}:`, err);
    });
  };
}
