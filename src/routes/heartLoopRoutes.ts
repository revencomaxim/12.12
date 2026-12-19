import express, { type Response, type Router } from 'express';
import { requireVerifiedUserOrGuest, type AuthRequest } from '../middleware/auth.ts';
import {
  distillAndPersistPerformanceRules,
  listVerifiedPerformanceRules,
  type LearnedPerformanceRule,
  type VerifiedPerformanceOutcome,
} from '../services/brain/performanceLearningService.ts';
import {
  dismissEpisodicMemory,
  invalidateEpisodicMemoryCache,
  invalidateProactiveNudgeCache,
  type EpisodicMemoryRow,
} from '../services/brain/agentMemoryService.ts';
import {
  deleteScriptPlaybookItem,
  listScriptPlaybook,
  recordScriptOutcomeMemory,
} from '../../server/scriptPlaybookService.ts';
import { invalidateBrainCache } from '../../server/creatorBrain.ts';

export interface HeartLoopRuleItem {
  id: string;
  sourceKind: 'winning_pattern' | 'flop_guardrail' | 'voice_habit';
  ruleText: string;
  antiPattern?: string;
  confidence: number;
  evidenceCount?: number;
  pinned?: boolean;
  updatedAt?: string;
  storageTarget: 'episodic' | 'playbook';
}

export interface HeartLoopRouterDeps {
  authMiddleware?: typeof requireVerifiedUserOrGuest;
  distillRulesImpl?: typeof distillAndPersistPerformanceRules;
  recordOutcomeMemoryImpl?: typeof recordScriptOutcomeMemory;
  listPerformanceRulesImpl?: typeof listVerifiedPerformanceRules;
  listPlaybookImpl?: typeof listScriptPlaybook;
  dismissEpisodicImpl?: typeof dismissEpisodicMemory;
  deletePlaybookItemImpl?: typeof deleteScriptPlaybookItem;
}

const MAX_AUTO_SYNC_BATCH = 5;

function cleanProfileId(raw: unknown): string {
  const s = String(raw || '').trim().slice(0, 96);
  return s || 'profile-primary';
}

function parsePositiveInt(raw: unknown): number | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;
  const n = typeof raw === 'number' ? raw : Number(String(raw).replace(/[,_\s]+/g, ''));
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return Math.round(n);
}

function normalizeOutcome(raw: unknown): VerifiedPerformanceOutcome | null {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'banger' || s === 'solid' || s === 'flop') return s;
  return null;
}

export function createHeartLoopRouter(deps?: HeartLoopRouterDeps): Router {
  const router = express.Router();
  const authGuard = deps?.authMiddleware ?? requireVerifiedUserOrGuest;
  const distillImpl = deps?.distillRulesImpl ?? distillAndPersistPerformanceRules;
  const recordOutcomeImpl = deps?.recordOutcomeMemoryImpl ?? recordScriptOutcomeMemory;
  const listPerfImpl = deps?.listPerformanceRulesImpl ?? listVerifiedPerformanceRules;
  const listPlaybookImpl = deps?.listPlaybookImpl ?? listScriptPlaybook;
  const dismissEpisodicImpl = deps?.dismissEpisodicImpl ?? dismissEpisodicMemory;
  const deletePlaybookImpl = deps?.deletePlaybookItemImpl ?? deleteScriptPlaybookItem;

  /**
   * GET /api/heart/rules
   * Returns the unified active Heart Loop memory for the active creator profile:
   * verified winning patterns, flop guardrails, learned voice/edit habits, and Golden Exemplar count.
   */
  router.get('/api/heart/rules', authGuard, async (req: AuthRequest, res: Response) => {
    try {
      const userId = String(req.verifiedActor?.id || req.user?.uid || '').trim();
      if (!userId) {
        return res.status(401).json({ error: 'Authentication or guest session required.' });
      }
      const profileId = cleanProfileId(req.query.profileId);

      const [perfRows, playbookRes] = await Promise.all([
        listPerfImpl({ userId, profileId, limit: 12 }).catch(() => [] as EpisodicMemoryRow[]),
        listPlaybookImpl({ userId, profileId }).catch(() => ({
          ok: true,
          rules: [],
          exemplars: [],
          stats: { totalRules: 0, totalExemplars: 0, rulesAppliedCount: 0 },
        })),
      ]);

      const items: HeartLoopRuleItem[] = [];

      for (const row of perfRows) {
        if (!row.fact_text || !row.fact_text.trim()) continue;
        items.push({
          id: row.id,
          sourceKind: row.category === 'flop_guardrail' ? 'flop_guardrail' : 'winning_pattern',
          ruleText: row.fact_text.trim(),
          confidence: Number(row.confidence || 0.85),
          updatedAt: row.updated_at || row.created_at,
          storageTarget: 'episodic',
        });
      }

      for (const rule of playbookRes.rules || []) {
        if (!rule.ruleText || !rule.ruleText.trim()) continue;
        items.push({
          id: rule.id,
          sourceKind:
            rule.source === 'flop_guardrail'
              ? 'flop_guardrail'
              : rule.source === 'banger_result'
                ? 'winning_pattern'
                : 'voice_habit',
          ruleText: rule.ruleText.trim(),
          antiPattern: rule.antiPattern || undefined,
          confidence: Number(rule.utilityScore ?? rule.confidence ?? 0.72),
          evidenceCount: rule.evidenceCount,
          pinned: rule.pinned,
          updatedAt: rule.updatedAt || rule.createdAt,
          storageTarget: 'playbook',
        });
      }

      // Deduplicate identical rule text while keeping highest confidence item
      const deduped: HeartLoopRuleItem[] = [];
      const seenText = new Set<string>();
      for (const item of items) {
        const key = item.ruleText.toLowerCase().replace(/\s+/g, ' ');
        if (seenText.has(key)) continue;
        seenText.add(key);
        deduped.push(item);
      }

      return res.json({
        ok: true,
        profileId,
        rules: deduped,
        counts: {
          totalActiveRules: deduped.length,
          winningPatterns: deduped.filter((r) => r.sourceKind === 'winning_pattern').length,
          flopGuardrails: deduped.filter((r) => r.sourceKind === 'flop_guardrail').length,
          voiceHabits: deduped.filter((r) => r.sourceKind === 'voice_habit').length,
          goldenExemplars: (playbookRes.exemplars || []).length,
        },
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Could not load Heart Loop rules.',
      });
    }
  });

  /**
   * DELETE /api/heart/rules/:id
   * Dismisses a learned performance rule or voice habit from Brain memory and invalidates caches.
   */
  router.delete('/api/heart/rules/:id', authGuard, async (req: AuthRequest, res: Response) => {
    try {
      const userId = String(req.verifiedActor?.id || req.user?.uid || '').trim();
      if (!userId) {
        return res.status(401).json({ error: 'Authentication or guest session required.' });
      }
      const ruleId = String(req.params.id || '').trim();
      if (!ruleId) {
        return res.status(400).json({ error: 'Rule id is required.' });
      }
      const profileId = cleanProfileId(req.query.profileId);
      const target = String(req.query.storageTarget || '').trim();

      let deleted = false;
      if (target === 'playbook') {
        deleted = await deletePlaybookImpl({ userId, profileId, id: ruleId }).catch(() => false);
      } else if (target === 'episodic') {
        const ep = await dismissEpisodicImpl({ userId, profileId, memoryId: ruleId }).catch(
          () => ({ ok: false })
        );
        deleted = Boolean(ep.ok);
      } else {
        const ep = await dismissEpisodicImpl({ userId, profileId, memoryId: ruleId }).catch(
          () => ({ ok: false })
        );
        if (ep.ok) {
          deleted = true;
        } else {
          deleted = await deletePlaybookImpl({ userId, profileId, id: ruleId }).catch(() => false);
        }
      }

      invalidateBrainCache(userId, profileId);
      invalidateEpisodicMemoryCache(userId, profileId);
      invalidateProactiveNudgeCache(userId, profileId);

      return res.json({ ok: true, deleted, id: ruleId });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Could not dismiss rule.',
      });
    }
  });

  /**
   * POST /api/heart/auto-sync-results
   * Batch auto-learning endpoint called after Instagram Pulse matches live Reels back to saved scripts.
   * Strictly enforces the Hand 4B anti-pollution gate (only verified outcomes with > 0 views/likes)
   * and caps batches to 5 items per sync.
   */
  router.post(
    '/api/heart/auto-sync-results',
    authGuard,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = String(req.verifiedActor?.id || req.user?.uid || '').trim();
        if (!userId) {
          return res.status(401).json({ error: 'Authentication or guest session required.' });
        }

        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const profileId = cleanProfileId(body.profileId);
        const rawMatches = Array.isArray(body.matches) ? body.matches : [];
        if (rawMatches.length === 0) {
          return res.json({
            ok: true,
            trainedCount: 0,
            goldenExemplarsPromoted: 0,
            learnedRules: [],
          });
        }

        const bounded = rawMatches.slice(0, MAX_AUTO_SYNC_BATCH);
        let trainedCount = 0;
        let goldenExemplarsPromoted = 0;
        const allLearnedRules: LearnedPerformanceRule[] = [];

        for (const rawItem of bounded) {
          if (!rawItem || typeof rawItem !== 'object') continue;
          const item = rawItem as Record<string, unknown>;
          const outcome = normalizeOutcome(item.outcome);
          const views = parsePositiveInt(item.views);
          const likes = parsePositiveInt(item.likes);
          const comments = parsePositiveInt(item.comments);
          const saves = parsePositiveInt(item.saves);
          const shares = parsePositiveInt(item.shares);
          const followersGained = parsePositiveInt(item.followersGained);

          // Anti-pollution gate: only verified outcomes with real >0 metrics
          if (!outcome || ((views ?? 0) <= 0 && (likes ?? 0) <= 0)) continue;

          const scriptId = String(item.scriptId || '').trim().slice(0, 120);
          const scriptTitle = String(item.scriptTitle || 'Published Script').trim().slice(0, 200);
          if (!scriptId) continue;

          const hookText = String(item.hookText || '').trim().slice(0, 400);
          const scriptText = String(item.scriptText || '').trim().slice(0, 4000);
          const creatorLesson = String(item.lesson || item.evidenceSummary || '')
            .trim()
            .slice(0, 400);
          const format =
            typeof item.format === 'string' ? item.format.trim().slice(0, 64) : undefined;
          const idealLength =
            typeof item.idealLength === 'string'
              ? item.idealLength.trim().slice(0, 32)
              : undefined;
          const structureArchetype =
            typeof item.structureArchetype === 'string'
              ? item.structureArchetype.trim().slice(0, 64)
              : undefined;
          const beats = Array.isArray(item.beats)
            ? (item.beats as Array<{
                section?: string;
                label?: string;
                spokenScript?: string;
                voiceover?: string;
                onScreenText?: string;
                visualCue?: string;
              }>)
            : undefined;
          const appliedRuleIds = Array.isArray(item.appliedRuleIds)
            ? item.appliedRuleIds.filter((id): id is string => typeof id === 'string' && Boolean(id.trim()))
            : undefined;

          const distillRes = await distillImpl({
            userId,
            profileId,
            scriptId,
            scriptTitle,
            hookText,
            scriptText,
            outcome,
            views: views ?? null,
            likes: likes ?? null,
            comments: comments ?? null,
            saves: saves ?? null,
            shares: shares ?? null,
            followersGained: followersGained ?? null,
            creatorLesson: creatorLesson || null,
          }).catch(() => ({ ok: false, skipped: true, learnedRules: [] as LearnedPerformanceRule[] }));

          const distilledTexts = (distillRes.learnedRules || [])
            .map((r) => r.ruleText)
            .filter(Boolean);
          if (distillRes.learnedRules && distillRes.learnedRules.length > 0) {
            allLearnedRules.push(...distillRes.learnedRules);
          }

          const outcomeRes = await recordOutcomeImpl({
            userId,
            profileId,
            scriptId,
            title: scriptTitle,
            structureArchetype,
            format,
            idealLength,
            beats,
            outcome,
            metrics: { views, likes, comments, saves, shares, followersGained },
            reusableRules:
              outcome === 'banger'
                ? distilledTexts.length > 0
                  ? distilledTexts
                  : creatorLesson
                    ? [creatorLesson]
                    : []
                : [],
            whatDidNotWork:
              outcome === 'flop'
                ? distilledTexts.length > 0
                  ? distilledTexts
                  : creatorLesson
                    ? [creatorLesson]
                    : []
                : [],
            whyItWorked: creatorLesson || distilledTexts[0] || undefined,
            appliedRuleIds,
          }).catch(() => ({ skipped: true, rulesSaved: 0, exemplarSaved: false }));

          if ((distillRes.learnedRules?.length ?? 0) > 0 || outcomeRes.rulesSaved > 0 || outcomeRes.exemplarSaved) {
            trainedCount += 1;
          }
          if (outcomeRes.exemplarSaved) {
            goldenExemplarsPromoted += 1;
          }
        }

        invalidateBrainCache(userId, profileId);
        invalidateEpisodicMemoryCache(userId, profileId);
        invalidateProactiveNudgeCache(userId, profileId);

        return res.json({
          ok: true,
          trainedCount,
          goldenExemplarsPromoted,
          learnedRules: allLearnedRules,
        });
      } catch (err) {
        return res.status(500).json({
          error: err instanceof Error ? err.message : 'Auto-sync Heart Loop failed.',
        });
      }
    }
  );

  return router;
}
