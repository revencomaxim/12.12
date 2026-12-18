import express, { type Response, type Router } from 'express';
import { requireVerifiedUserOrGuest, type AuthRequest } from '../middleware/auth.ts';
import {
  distillAndPersistPerformanceRules,
  type DistillPerformanceResult,
  type LearnedPerformanceRule,
  type VerifiedPerformanceOutcome,
} from '../services/brain/performanceLearningService.ts';
import type { ScriptPerformanceLog } from '../types/script.ts';

export interface PerformanceCheckinRouterDeps {
  authMiddleware?: typeof requireVerifiedUserOrGuest;
  distillRulesImpl?: typeof distillAndPersistPerformanceRules;
  nowIso?: () => string;
}

const VALID_OUTCOMES = new Set<VerifiedPerformanceOutcome>(['banger', 'solid', 'flop']);

function parseOptionalNonNegativeInt(raw: unknown): number | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;
  const num = typeof raw === 'number' ? raw : Number(String(raw).replace(/[,_\s]+/g, ''));
  if (!Number.isFinite(num) || num < 0) return undefined;
  return Math.round(num);
}

export function normalizeCheckinOutcome(raw: unknown): VerifiedPerformanceOutcome | null {
  const clean = String(raw || '').trim().toLowerCase() as VerifiedPerformanceOutcome;
  return VALID_OUTCOMES.has(clean) ? clean : null;
}

export function buildVoiceDnaTakeawaySummary(params: {
  outcome: VerifiedPerformanceOutcome;
  views?: number;
  followersGained?: number;
  lesson?: string;
  learnedRules: LearnedPerformanceRule[];
}): string {
  if (params.learnedRules.length > 0) {
    return params.learnedRules[0].ruleText;
  }
  const cleanLesson = (params.lesson || '').trim();
  if (cleanLesson) {
    return params.outcome === 'flop'
      ? `Avoid repeating: ${cleanLesson}`
      : `Keep reinforcing: ${cleanLesson}`;
  }
  if (params.outcome === 'banger') {
    return 'Logged as a Breakout — future hooks and Voice DNA drafts will prioritize this angle.';
  }
  if (params.outcome === 'flop') {
    return 'Logged as Underperformed — future drafts will avoid this opening framing.';
  }
  return 'Logged as Solid — saved to your Creator Voice DNA performance history.';
}

export function createPerformanceCheckinRouter(deps?: PerformanceCheckinRouterDeps): Router {
  const router = express.Router();
  const authGuard = deps?.authMiddleware ?? requireVerifiedUserOrGuest;
  const distillImpl = deps?.distillRulesImpl ?? distillAndPersistPerformanceRules;
  const nowIso = deps?.nowIso ?? (() => new Date().toISOString());

  /**
   * POST /api/scripts/performance-checkin
   * 10-second Post-Publish Results Check-In that records performance metadata and distills
   * a concrete winning/guardrail rule into Creator Brain / Voice DNA memory.
   */
  router.post(
    '/api/scripts/performance-checkin',
    authGuard,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = String(req.verifiedActor?.id || req.user?.uid || '').trim();
        if (!userId) {
          return res.status(401).json({
            error: 'Authentication or guest session is required to log results.',
            code: 'AUTH_REQUIRED',
          });
        }

        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const outcome = normalizeCheckinOutcome(body.outcome);
        if (!outcome) {
          return res.status(400).json({
            error: 'Select an outcome: banger, solid, or flop.',
            code: 'INVALID_OUTCOME',
          });
        }

        const scriptId = String(body.scriptId || '').trim().slice(0, 120);
        if (!scriptId) {
          return res.status(400).json({
            error: 'scriptId is required to save post-publish results.',
            code: 'MISSING_SCRIPT_ID',
          });
        }

        const scriptTitle = String(body.scriptTitle || 'Untitled Script').trim().slice(0, 200);
        const hookText = String(body.hookText || '').trim().slice(0, 400);
        const scriptText = String(body.scriptText || '').trim().slice(0, 4000);
        const profileId = String(body.profileId || 'profile-primary').trim().slice(0, 96);
        const lesson = String(body.lesson ?? body.creatorLesson ?? '').trim().slice(0, 500);

        const views = parseOptionalNonNegativeInt(body.views);
        const likes = parseOptionalNonNegativeInt(body.likes);
        const saves = parseOptionalNonNegativeInt(body.saves);
        const shares = parseOptionalNonNegativeInt(body.shares);
        const followersGained = parseOptionalNonNegativeInt(body.followersGained);

        const loggedAt = nowIso();
        const performanceLog: ScriptPerformanceLog = {
          outcome,
          ...(views !== undefined ? { views } : {}),
          ...(likes !== undefined ? { likes } : {}),
          ...(saves !== undefined ? { saves } : {}),
          ...(shares !== undefined ? { shares } : {}),
          ...(followersGained !== undefined ? { followersGained } : {}),
          lesson: lesson || '',
          loggedAt,
        };

        let distillResult: DistillPerformanceResult = {
          ok: true,
          skipped: true,
          learnedRules: [],
        };

        const hasAnyMetric =
          (views ?? 0) > 0 ||
          (likes ?? 0) > 0 ||
          (saves ?? 0) > 0 ||
          (shares ?? 0) > 0 ||
          (followersGained ?? 0) > 0;

        if (hasAnyMetric) {
          try {
            distillResult = await distillImpl({
              userId,
              profileId,
              scriptId,
              scriptTitle,
              hookText,
              scriptText,
              outcome,
              views: views ?? null,
              likes: likes ?? null,
              saves: saves ?? null,
              shares: shares ?? null,
              followersGained: followersGained ?? null,
              creatorLesson: lesson || null,
            });
          } catch {
            distillResult = { ok: false, skipped: true, learnedRules: [] };
          }
        }

        const learnedRules = Array.isArray(distillResult.learnedRules)
          ? distillResult.learnedRules
          : [];
        const voiceDnaTakeaway = buildVoiceDnaTakeawaySummary({
          outcome,
          views,
          followersGained,
          lesson,
          learnedRules,
        });

        return res.json({
          ok: true,
          scriptId,
          performanceLog: {
            ...performanceLog,
            lesson: performanceLog.lesson || voiceDnaTakeaway,
          },
          learnedRules,
          voiceDnaTakeaway,
          trainedBrain: learnedRules.length > 0,
        });
      } catch (err) {
        return res.status(500).json({
          error: err instanceof Error ? err.message : 'Could not save post-publish check-in.',
          code: 'CHECKIN_FAILED',
        });
      }
    }
  );

  return router;
}
