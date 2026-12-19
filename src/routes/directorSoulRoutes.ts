import express, { type Response, type Router } from 'express';
import { requireVerifiedUserOrGuest, type AuthRequest } from '../middleware/auth.ts';
import {
  applyBrainPolicyToJson,
  buildBrainContext,
  type BuildBrainContextParams,
} from '../../server/creatorBrain.ts';
import { listVerifiedPerformanceRules } from '../services/brain/performanceLearningService.ts';
import {
  listActiveVoiceStyleRules,
  listScriptPlaybook,
} from '../../server/scriptPlaybookService.ts';
import {
  buildAutonomousProductionPack,
  normalizeProductionFormat,
  type DirectorSoulBriefing,
} from '../utils/creativeDirectorEngine.ts';

export interface DirectorSoulRouterDeps {
  authMiddleware?: typeof requireVerifiedUserOrGuest;
  buildBrainContextImpl?: (params: BuildBrainContextParams) => ReturnType<typeof buildBrainContext>;
  listPerformanceRulesImpl?: typeof listVerifiedPerformanceRules;
  listPlaybookImpl?: typeof listScriptPlaybook;
  listVoiceStyleRulesImpl?: typeof listActiveVoiceStyleRules;
}

function cleanProfileId(raw: unknown): string {
  const s = String(raw || '').trim().slice(0, 96);
  return s || 'profile-primary';
}

function todayLocalDateKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function createDirectorSoulRouter(deps?: DirectorSoulRouterDeps): Router {
  const router = express.Router();
  const authGuard = deps?.authMiddleware ?? requireVerifiedUserOrGuest;
  const buildBrainImpl = deps?.buildBrainContextImpl ?? buildBrainContext;
  const listPerfImpl = deps?.listPerformanceRulesImpl ?? listVerifiedPerformanceRules;
  const listPlaybookImpl = deps?.listPlaybookImpl ?? listScriptPlaybook;
  const listVoiceImpl = deps?.listVoiceStyleRulesImpl ?? listActiveVoiceStyleRules;

  /**
   * GET /api/director/pulse
   * Zero-token Soul Briefing uniting Creator DNA, Phase 2 Winning Patterns / Flop Guardrails,
   * Voice Habits, and Golden Exemplar count for the Creative Director Compass.
   */
  router.get('/api/director/pulse', authGuard, async (req: AuthRequest, res: Response) => {
    try {
      const userId = String(req.verifiedActor?.id || req.user?.uid || '').trim();
      const profileId = cleanProfileId(req.query.profileId);

      if (!userId || userId === 'guest' || req.verifiedActor?.kind === 'guest') {
        const guestBriefing: DirectorSoulBriefing = {
          topWinningRule: null,
          topGuardrail: null,
          topVoiceHabit: null,
          activeRulesCount: 0,
          goldenExemplarsCount: 0,
          nicheLabel: null,
          audienceSummary: null,
        };
        return res.json({
          ok: true,
          profileId,
          briefing: guestBriefing,
          generatedAt: new Date().toISOString(),
        });
      }

      const [brainCtx, perfRules, playbook, voiceRules] = await Promise.all([
        buildBrainImpl({
          userId,
          profileId,
          taskType: 'brainstorm',
        }).catch(() => null),
        listPerfImpl({ userId, profileId, limit: 12 }).catch(() => []),
        listPlaybookImpl({ userId, profileId }).catch(() => ({ rules: [], exemplars: [] })),
        listVoiceImpl({ userId, profileId, limit: 4 }).catch(() => []),
      ]);

      const winning = perfRules.find((r) => r.category !== 'flop_guardrail' && r.fact_text?.trim());
      const guardrail = perfRules.find((r) => r.category === 'flop_guardrail' && r.fact_text?.trim());
      const topVoice = voiceRules[0];

      const briefing: DirectorSoulBriefing = {
        topWinningRule: winning?.fact_text?.trim() || null,
        topGuardrail: guardrail?.fact_text?.trim() || null,
        topVoiceHabit: topVoice?.ruleText?.trim() || null,
        activeRulesCount: perfRules.length + voiceRules.length,
        goldenExemplarsCount: Array.isArray(playbook.exemplars) ? playbook.exemplars.length : 0,
        nicheLabel: brainCtx?.dna?.primaryNiche || null,
        audienceSummary: brainCtx?.dna?.targetAudience || null,
      };

      return res.json({
        ok: true,
        profileId,
        briefing,
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to load Creative Director pulse.',
      });
    }
  });

  /**
   * POST /api/director/execute-pack
   * Autonomous Legs Endpoint: Turns a single topic (or Idea Note) into a Brain-steered,
   * taboo-sanitized 4-beat retention ScriptBlueprint + 3 linked Calendar Milestones (Film / Edit / Post).
   */
  router.post('/api/director/execute-pack', authGuard, async (req: AuthRequest, res: Response) => {
    try {
      const userId = String(req.verifiedActor?.id || req.user?.uid || '').trim();
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const profileId = cleanProfileId(body.profileId);
      const topic = String(body.topic || '').trim();
      if (!topic) {
        return res.status(400).json({
          ok: false,
          error: 'Provide a topic or select an idea note to launch a Production Pack.',
        });
      }

      const format = normalizeProductionFormat(body.format);
      const startDateKey =
        typeof body.startDateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.startDateKey.trim())
          ? body.startDateKey.trim()
          : todayLocalDateKey();
      const existingScriptsCount =
        typeof body.existingScriptsCount === 'number' && Number.isFinite(body.existingScriptsCount)
          ? Math.max(0, Math.round(body.existingScriptsCount))
          : 0;
      const sourceNoteId = typeof body.noteId === 'string' ? body.noteId.trim() : null;
      const sourceNoteBody = typeof body.noteBody === 'string' ? body.noteBody.trim() : null;
      const nicheHint = typeof body.niche === 'string' ? body.niche.trim() : '';

      const isSignedIn = Boolean(userId && userId !== 'guest' && req.verifiedActor?.kind !== 'guest');
      const [brainCtx, perfRules, voiceRules] = isSignedIn
        ? await Promise.all([
            buildBrainImpl({
              userId,
              profileId,
              taskType: 'script_studio',
              topicHint: topic,
              formatHint: format,
            }).catch(() => null),
            listPerfImpl({ userId, profileId, limit: 8 }).catch(() => []),
            listVoiceImpl({ userId, profileId, limit: 3 }).catch(() => []),
          ])
        : [null, [], []];

      const winning = perfRules.find((r) => r.category !== 'flop_guardrail' && r.fact_text?.trim());
      const guardrail = perfRules.find((r) => r.category === 'flop_guardrail' && r.fact_text?.trim());
      const topVoice = voiceRules[0];

      const rawPack = buildAutonomousProductionPack({
        topic,
        niche: brainCtx?.dna?.primaryNiche || nicheHint || null,
        format,
        topWinningRule: winning?.fact_text?.trim() || null,
        topGuardrail: guardrail?.fact_text?.trim() || null,
        topVoiceHabit: topVoice?.ruleText?.trim() || null,
        sourceNoteId,
        sourceNoteBody,
        startDateKey,
        existingScriptsCount,
      });

      let finalScript = rawPack.script;
      let finalCalendarTasks = rawPack.calendarTasks;
      let tabooHitsRemoved: string[] = [];

      if (brainCtx) {
        const sanitizedScript = applyBrainPolicyToJson(rawPack.script, brainCtx, {
          stripMarkdownHeadings: true,
        });
        const sanitizedTasks = applyBrainPolicyToJson(rawPack.calendarTasks, brainCtx, {
          stripMarkdownHeadings: true,
        });
        finalScript = sanitizedScript.data;
        finalCalendarTasks = sanitizedTasks.data;
        tabooHitsRemoved = Array.from(
          new Set([...sanitizedScript.tabooHits, ...sanitizedTasks.tabooHits])
        );
      }

      return res.json({
        ok: true,
        profileId,
        script: finalScript,
        calendarTasks: finalCalendarTasks,
        appliedRules: rawPack.appliedRules,
        receipts: rawPack.receipts,
        tabooHitsRemoved,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to execute Production Pack.',
      });
    }
  });

  return router;
}
