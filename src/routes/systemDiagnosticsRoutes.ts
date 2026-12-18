import express, { type Request, type Response, type Router } from 'express';
import { requireVerifiedUserOrGuest, type AuthRequest } from '../middleware/auth.ts';

export interface SystemDiagnosticsRouterDeps {
  ensureScrapeCreatorsPoolSynced: () => Promise<unknown> | unknown;
  getActiveGeminiKeyPoolSize: () => number;
  inspectAiProviderReadiness: () => {
    aiStudio: { ready: boolean };
    vertexAi: { ready: boolean };
  };
  getActiveServerAiProvider: () => string;
  getScrapeCreatorsPoolSummary: () => unknown;
  primaryModel: string;
  tier1HeavyModel: string;
  tier2CreativeModel: string;
  tier3UtilityModel: string;
  authMiddleware?: typeof requireVerifiedUserOrGuest;
}

export interface WorkspaceUsagePolicy {
  tier: 'guest' | 'free';
  dailyAiRunsLimit: number;
  savedScriptsSoftLimit: number;
  vaultReelsSoftLimit: number;
  cloudSyncEnabled: boolean;
}

export function getWorkspaceUsagePolicyForActor(isGuest: boolean): WorkspaceUsagePolicy {
  if (isGuest) {
    return {
      tier: 'guest',
      dailyAiRunsLimit: 15,
      savedScriptsSoftLimit: 10,
      vaultReelsSoftLimit: 25,
      cloudSyncEnabled: false,
    };
  }
  return {
    tier: 'free',
    dailyAiRunsLimit: 100,
    savedScriptsSoftLimit: 250,
    vaultReelsSoftLimit: 500,
    cloudSyncEnabled: true,
  };
}

export function createSystemDiagnosticsRouter(deps: SystemDiagnosticsRouterDeps): Router {
  const router = express.Router();
  const authGuard = deps.authMiddleware ?? requireVerifiedUserOrGuest;

  router.get('/api/health', (_req: Request, res: Response) => {
    void Promise.resolve(deps.ensureScrapeCreatorsPoolSynced()).catch(() => undefined);
    const readiness = deps.inspectAiProviderReadiness();
    res.json({
      ok: true,
      model: deps.primaryModel,
      tiers: {
        heavy: deps.tier1HeavyModel,
        creative: deps.tier2CreativeModel,
        utility: deps.tier3UtilityModel,
      },
      reasoningLevels: ['LOW', 'MEDIUM', 'HIGH'],
      freeTierOnly: true,
      configured: readiness.aiStudio.ready || readiness.vertexAi.ready,
      activeProvider: deps.getActiveServerAiProvider(),
      aiStudioConfigured: readiness.aiStudio.ready,
      vertexConfigured: readiness.vertexAi.ready,
      keyPoolSize: deps.getActiveGeminiKeyPoolSize(),
      scrapeCreatorsPool: deps.getScrapeCreatorsPoolSummary(),
      unlimitedQueueEnabled: true,
      promptCacheEnabled: true,
    });
  });

  router.get(
    '/api/workspace/usage-summary',
    authGuard,
    (req: AuthRequest, res: Response) => {
      const isGuest =
        req.verifiedActor?.kind === 'guest' ||
        Boolean(req.user?.is_anonymous) ||
        !req.user?.email;
      const policy = getWorkspaceUsagePolicyForActor(isGuest);
      res.json({
        ok: true,
        actorKind: isGuest ? 'guest' : 'authenticated',
        policy,
      });
    }
  );

  return router;
}
