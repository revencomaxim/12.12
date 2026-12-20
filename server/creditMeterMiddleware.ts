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
  PlanUpgradeRequiredError,
  applyCreditResponseHeaders,
  getCreditStore,
  getUserWallet,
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
import type { CreditActionKey, PlanTier } from './planCatalog.ts';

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
 */
export const ROUTE_CREDIT_POLICY_TABLE: Readonly<Record<string, RouteCreditPolicy>> = Object.freeze({
  // --------------------------------------------------------------------------
  // ZERO-CREDIT LIGHTWEIGHT UX HELPERS (Fair-use rate limit + real USD telemetry)
  // --------------------------------------------------------------------------
  'POST /api/brainstorm/sparks': { mode: 'zero_credit_fair_use', actionKey: 'ux_brainstorm_sparks' },
  'POST /api/brainstorm/questions': { mode: 'zero_credit_fair_use', actionKey: 'ux_brainstorm_questions' },
  'POST /api/scripts/brief-sparks': { mode: 'zero_credit_fair_use', actionKey: 'ux_brief_sparks' },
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
  'POST /api/scripts/compile-structure': { mode: 'metered', actionKey: 'script_quick_rewrite' },
  'POST /api/scripts/blueprint-dna-preview': { mode: 'metered', actionKey: 'script_quick_rewrite' },
  'POST /api/scripts/rank-hook-bank': { mode: 'metered', actionKey: 'script_quick_rewrite' },
  'POST /api/scripts/brief-questions': { mode: 'metered', actionKey: 'script_quick_rewrite' },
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
        res.setHeader('Retry-After', String(rate.retryAfterSeconds));
        return res.status(429).json({
          code: 'FAIR_USE_RATE_LIMITED',
          actionKey: policy.actionKey,
          limitPerHour: rate.limit,
          retryAfterSeconds: rate.retryAfterSeconds,
          error: `Hourly fair-use limit (${rate.limit}/hr) reached for this helper. Try again shortly or upgrade.`,
        });
      }

      res.setHeader('X-Credits-Deducted', '0');
      res.setHeader('X-Plan-Tier', planTier);

      const acc = createEmptyCostAccumulator();
      let recorded = false;
      const finalizeZeroCredit = () => {
        if (recorded) return;
        recorded = true;
        if (acc.geminiCallCount > 0 || acc.scrapecreatorsCalls > 0 || acc.imageCount > 0) {
          recordZeroCreditTelemetry(
            {
              userId,
              actionKey: policy.actionKey,
              modelId: acc.primaryModelId,
              inputTokens: acc.inputTokens,
              outputTokens: acc.outputTokens,
              cachedTokens: acc.cachedTokens,
              scrapecreatorsCalls: acc.scrapecreatorsCalls,
              imageCount: acc.imageCount,
              imageTier: acc.imageTier,
              estimatedUsdCost: acc.estimatedUsdCost,
              metadata: { route: routeKey },
              store,
            },
            () => store
          );
        }
      };

      res.on('finish', finalizeZeroCredit);
      res.on('close', finalizeZeroCredit);

      void runWithCostAccumulator(async (activeAcc) => {
        Object.assign(activeAcc, acc);
        return new Promise<void>((resolve) => {
          res.once('finish', () => {
            Object.assign(acc, activeAcc);
            resolve();
          });
          res.once('close', () => {
            Object.assign(acc, activeAcc);
            resolve();
          });
          next();
        });
      }).catch(() => {});
      return;
    }

    // 2. Determine concrete actionKey & enforce Free-tier feature blocks BEFORE reserving
    let actionKey: CreditActionKey;
    let isVisualImageCharge = false;
    let resolvedImageTier: '1k' | '2k' = '1k';
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;

    try {
      if (
        policy.mode === 'visual_image' ||
        (policy.mode === 'board_chat_dynamic' && body.toolMode === 'create-image')
      ) {
        const wallet = await getUserWallet({ userId, email, store });
        const resolved = resolveVisualImageActionAndGuard({
          planTier: wallet.planTier,
          isUnlimitedOwner: wallet.isUnlimitedOwner || isOwnerUnlimitedEmail(email),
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
          const wallet = await getUserWallet({ userId, email, store });
          const isOwner = wallet.isUnlimitedOwner || isOwnerUnlimitedEmail(email);
          if (wallet.planTier === 'free' && !isOwner) {
            throw new PlanUpgradeRequiredError({
              code: 'PLAN_UPGRADE_REQUIRED',
              ...policy.blockFreeTier,
            });
          }
        }
        actionKey = policy.actionKey;
      }
    } catch (err) {
      if (sendBillingGuardError(res, err)) return;
      return next(err);
    }

    // 3. Atomic credit reservation BEFORE invoking downstream route handler
    let reservation: ReserveCreditsResult;
    try {
      reservation = await reserveCredits({
        userId,
        email,
        actionKey,
        metadata: { route: routeKey },
        store,
      });
    } catch (err) {
      if (sendBillingGuardError(res, err)) return;
      return next(err);
    }

    applyCreditResponseHeaders(res, reservation);

    let cacheHitRefundRequested = false;
    let finalized = false;

    req.creditContext = {
      ledgerId: reservation.ledgerId,
      reservation,
      markCacheHit: () => {
        cacheHitRefundRequested = true;
        if (!res.headersSent) {
          res.setHeader('X-Credits-Deducted', '0');
          res.setHeader(
            'X-Credits-Remaining',
            String(reservation.wallet.totalCredits + Math.abs(reservation.creditsDelta))
          );
        }
      },
    };

    const runPromise = runWithCostAccumulator(async (activeAcc) => {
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

      if (finalized) return;
      finalized = true;

      if (cacheHitRefundRequested) {
        await refundCredits({
          ledgerId: reservation.ledgerId,
          reason: 'cache_hit_zero_credit',
          store,
        });
        return;
      }

      const succeeded = res.writableEnded && res.statusCode >= 200 && res.statusCode < 400;
      if (succeeded) {
        const telemetry = accumulatorToCreditTelemetry(activeAcc);
        await settleCredits({
          ledgerId: reservation.ledgerId,
          telemetry,
          store,
        });
      } else {
        await refundCredits({
          ledgerId: reservation.ledgerId,
          reason: res.writableEnded ? `http_${res.statusCode}` : 'client_aborted_before_response',
          store,
        });
      }
    });

    runPromise.catch((err) => {
      console.error(`[credit-meter] Finalization error on ${routeKey}:`, err);
    });
  };
}
