import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdminClient } from '../reelsDatabaseService.ts';
import {
  executeRoutedGenerateContent,
  TIER_2_CREATIVE_MODEL,
} from '../aiRouter.ts';
import {
  invalidateEpisodicMemoryCache,
  invalidateProactiveNudgeCache,
  normalizeEpisodicFactKey,
  type EpisodicMemoryRow,
} from './agentMemoryService.ts';
import { invalidateBrainCache } from '../../../server/creatorBrain.ts';

export type VerifiedPerformanceOutcome = 'banger' | 'solid' | 'flop';
export type PerformanceRuleKind = 'winning_pattern' | 'flop_guardrail';

export interface PerformanceEligibilityInput {
  outcome?: string | null;
  views?: number | null;
  likes?: number | null;
  comments?: number | null;
  saves?: number | null;
  shares?: number | null;
  followersGained?: number | null;
  retentionRatePercent?: number | null;
  creatorLesson?: string | null;
}

export interface PerformanceEligibilityResult {
  eligible: boolean;
  reason?: string;
  outcome: VerifiedPerformanceOutcome | 'untested';
}

export interface DistillPerformanceInput extends PerformanceEligibilityInput {
  userId: string;
  profileId?: string | null;
  scriptId?: string | null;
  scriptTitle?: string | null;
  scriptText?: string | null;
  hookText?: string | null;
}

export interface LearnedPerformanceRule {
  kind: PerformanceRuleKind;
  factKey: string;
  ruleText: string;
  evidenceSummary: string;
  confidence: number;
  tags: string[];
}

export interface DistillPerformanceResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  learnedRules: LearnedPerformanceRule[];
}

const PERFORMANCE_RULE_TIMEOUT_MS = 12_000;
const PERFORMANCE_RULE_TTL_DAYS = 120;

function normalizeProfileIdSafe(raw?: string | null): string {
  const clean = String(raw || '').trim().slice(0, 96);
  return clean || 'profile-primary';
}

function positiveMetric(val: unknown): number {
  return typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : 0;
}

export function validatePerformanceLearningEligibility(
  input: PerformanceEligibilityInput
): PerformanceEligibilityResult {
  const rawOutcome = String(input.outcome || '').trim().toLowerCase();
  if (rawOutcome !== 'banger' && rawOutcome !== 'solid' && rawOutcome !== 'flop') {
    return {
      eligible: false,
      outcome: 'untested',
      reason: 'Only published scripts with outcome banger, solid, or flop can teach Brain performance rules.',
    };
  }

  const hasMeasuredMetric =
    positiveMetric(input.views) > 0 ||
    positiveMetric(input.likes) > 0 ||
    positiveMetric(input.comments) > 0 ||
    positiveMetric(input.saves) > 0 ||
    positiveMetric(input.shares) > 0 ||
    positiveMetric(input.followersGained) > 0 ||
    positiveMetric(input.retentionRatePercent) > 0;

  if (!hasMeasuredMetric) {
    return {
      eligible: false,
      outcome: rawOutcome,
      reason: 'At least one positive post-publish metric (views, likes, saves, shares, comments, retention, or followers gained) is required.',
    };
  }

  return {
    eligible: true,
    outcome: rawOutcome,
  };
}

function buildMetricSummary(input: DistillPerformanceInput): string {
  const parts: string[] = [];
  if (positiveMetric(input.views) > 0) parts.push(`${Math.round(positiveMetric(input.views)).toLocaleString()} views`);
  if (positiveMetric(input.saves) > 0) parts.push(`${Math.round(positiveMetric(input.saves)).toLocaleString()} saves`);
  if (positiveMetric(input.shares) > 0) parts.push(`${Math.round(positiveMetric(input.shares)).toLocaleString()} shares`);
  if (positiveMetric(input.likes) > 0) parts.push(`${Math.round(positiveMetric(input.likes)).toLocaleString()} likes`);
  if (positiveMetric(input.comments) > 0) parts.push(`${Math.round(positiveMetric(input.comments)).toLocaleString()} comments`);
  if (positiveMetric(input.followersGained) > 0) {
    parts.push(`+${Math.round(positiveMetric(input.followersGained)).toLocaleString()} followers`);
  }
  if (positiveMetric(input.retentionRatePercent) > 0) {
    parts.push(`${Math.min(100, Math.round(positiveMetric(input.retentionRatePercent)))}% retention`);
  }
  return parts.join(' · ').slice(0, 120);
}

function buildFallbackRule(
  input: DistillPerformanceInput,
  outcome: VerifiedPerformanceOutcome,
  evidenceSummary: string
): LearnedPerformanceRule {
  const kind: PerformanceRuleKind = outcome === 'flop' ? 'flop_guardrail' : 'winning_pattern';
  const rawLesson = String(input.creatorLesson || '').trim();
  const rawTitle = String(input.scriptTitle || 'Published script').trim();
  const prefix = outcome === 'flop' ? 'Avoid repeating: ' : 'Replicate: ';
  const baseText = rawLesson
    ? `${prefix}${rawLesson}`
    : `${prefix}${rawTitle} (${evidenceSummary || outcome})`;
  const ruleText = baseText.replace(/\s+/g, ' ').trim().slice(0, 180);
  const factKey = normalizeEpisodicFactKey(
    `${kind}_${input.scriptId || rawTitle.slice(0, 32)}_${ruleText.slice(0, 32)}`
  );
  return {
    kind,
    factKey,
    ruleText,
    evidenceSummary,
    confidence: outcome === 'banger' ? 0.9 : 0.85,
    tags: [kind === 'flop_guardrail' ? 'flop' : 'winning'],
  };
}

function parseDistilledRulesJson(
  rawText: string,
  outcome: VerifiedPerformanceOutcome,
  defaultEvidence: string,
  scriptId?: string | null
): LearnedPerformanceRule[] {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('[');
    const end = cleaned.lastIndexOf(']');
    if (start >= 0 && end > start) {
      try {
        parsed = JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return [];
      }
    } else {
      return [];
    }
  }

  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as any).rules)
      ? (parsed as any).rules
      : [];

  const out: LearnedPerformanceRule[] = [];
  const seenKeys = new Set<string>();

  for (const item of list.slice(0, 2)) {
    if (!item || typeof item !== 'object') continue;
    const rawKind = String((item as any).kind || '').trim();
    const kind: PerformanceRuleKind =
      rawKind === 'flop_guardrail' || rawKind === 'winning_pattern'
        ? rawKind
        : outcome === 'flop'
          ? 'flop_guardrail'
          : 'winning_pattern';

    const ruleText = String((item as any).ruleText || (item as any).rule_text || (item as any).fact_text || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 180);
    if (ruleText.length < 10) continue;

    const evidenceSummary = String(
      (item as any).evidenceSummary || (item as any).evidence_summary || defaultEvidence
    )
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120);

    const rawConf = Number((item as any).confidence);
    const confidence = Number.isFinite(rawConf)
      ? Math.max(0.5, Math.min(1, Math.round(rawConf * 100) / 100))
      : 0.88;

    const tags = Array.isArray((item as any).tags)
      ? (item as any).tags
          .slice(0, 5)
          .map((t: unknown) => String(t || '').trim().slice(0, 32))
          .filter(Boolean)
      : [];

    const factKey = normalizeEpisodicFactKey(
      String((item as any).factKey || (item as any).fact_key || `${kind}_${scriptId || ''}_${ruleText.slice(0, 36)}`)
    );
    if (seenKeys.has(factKey)) continue;
    seenKeys.add(factKey);

    out.push({
      kind,
      factKey,
      ruleText,
      evidenceSummary,
      confidence,
      tags,
    });
  }

  return out;
}

export async function distillAndPersistPerformanceRules(
  input: DistillPerformanceInput,
  deps?: {
    supabase?: SupabaseClient | null;
    invokeAiFn?: (prompt: string, signal: AbortSignal) => Promise<string>;
  }
): Promise<DistillPerformanceResult> {
  const userId = String(input.userId || '').trim();
  const profileId = normalizeProfileIdSafe(input.profileId);

  if (!userId) {
    return {
      ok: false,
      skipped: true,
      reason: 'Authentication required to store performance rules.',
      learnedRules: [],
    };
  }

  const gate = validatePerformanceLearningEligibility(input);
  if (!gate.eligible || gate.outcome === 'untested') {
    return {
      ok: false,
      skipped: true,
      reason: gate.reason || 'Performance log is not eligible for Brain learning.',
      learnedRules: [],
    };
  }

  const outcome = gate.outcome;
  const supabase = deps?.supabase !== undefined ? deps.supabase : getSupabaseAdminClient();
  if (!supabase) {
    return {
      ok: false,
      skipped: false,
      reason: 'Database unavailable.',
      learnedRules: [],
    };
  }

  const evidenceSummary = buildMetricSummary(input);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PERFORMANCE_RULE_TIMEOUT_MS);

  const prompt = `Distill 1 to 2 reusable short-form production rules from this verified published script result.
Return ONLY a JSON array of objects with:
{"kind":"winning_pattern"|"flop_guardrail","ruleText":"<=170 char actionable imperative rule","evidenceSummary":"<=100 char metric summary","confidence":0.9,"tags":["hook","pacing"]}

RULES:
- If outcome is "flop", emit kind="flop_guardrail" warning what NOT to repeat.
- If outcome is "banger" or "solid", emit kind="winning_pattern" capturing the concrete mechanism to repeat.
- Cite ONLY supplied metrics. Keep every ruleText <= 180 characters.

OUTCOME: ${outcome.toUpperCase()}
METRICS: ${evidenceSummary}
TITLE: ${String(input.scriptTitle || 'Published Script').trim().slice(0, 140)}
${input.hookText ? `HOOK: ${String(input.hookText).trim().slice(0, 240)}` : ''}
${input.creatorLesson ? `CREATOR LESSON: ${String(input.creatorLesson).trim().slice(0, 350)}` : ''}
${input.scriptText ? `SCRIPT EXCERPT:\n${String(input.scriptText).trim().slice(0, 1800)}` : ''}`;

  let learnedRules: LearnedPerformanceRule[] = [];
  try {
    let rawJsonText = '';
    if (deps?.invokeAiFn) {
      rawJsonText = await deps.invokeAiFn(prompt, controller.signal);
    } else {
      const res = await executeRoutedGenerateContent({
        task: 'script-learning',
        singleModelProbe: { model: TIER_2_CREATIVE_MODEL, thinkingLevel: 'low' },
        timeoutMs: PERFORMANCE_RULE_TIMEOUT_MS,
        signal: controller.signal,
        params: {
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          config: {
            __skipCreatorContext: true,
            responseMimeType: 'application/json',
          },
        },
      });
      const parts = (res.response as any)?.candidates?.[0]?.content?.parts;
      rawJsonText = Array.isArray(parts)
        ? parts.map((p: any) => p?.text || '').join('')
        : String((res.response as any)?.text || '');
    }

    learnedRules = parseDistilledRulesJson(rawJsonText, outcome, evidenceSummary, input.scriptId);
  } catch {
    learnedRules = [];
  } finally {
    clearTimeout(timer);
  }

  if (learnedRules.length === 0 && (String(input.creatorLesson || '').trim().length >= 8 || evidenceSummary)) {
    learnedRules = [buildFallbackRule(input, outcome, evidenceSummary)];
  }

  if (learnedRules.length === 0) {
    return {
      ok: true,
      skipped: false,
      learnedRules: [],
    };
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const expiresIso = new Date(nowMs + PERFORMANCE_RULE_TTL_DAYS * 86_400_000).toISOString();

  const rowsToUpsert = learnedRules.map((rule) => ({
    user_id: userId,
    profile_id: profileId,
    category: rule.kind,
    fact_key: rule.factKey,
    fact_text: rule.ruleText.slice(0, 180),
    confidence: rule.confidence,
    source_thread_id: null,
    expires_at: expiresIso,
    dismissed_at: null,
    updated_at: nowIso,
  }));

  const { error } = await supabase
    .from('agent_episodic_memories')
    .upsert(rowsToUpsert, { onConflict: 'user_id,profile_id,fact_key' });

  if (error) {
    return {
      ok: false,
      skipped: false,
      reason: error.message,
      learnedRules: [],
    };
  }

  invalidateEpisodicMemoryCache(userId, profileId);
  invalidateProactiveNudgeCache(userId, profileId);
  invalidateBrainCache(userId, profileId);

  return {
    ok: true,
    skipped: false,
    learnedRules,
  };
}

export async function listVerifiedPerformanceRules(params: {
  userId: string;
  profileId?: string | null;
  limit?: number;
  supabase?: SupabaseClient | null;
}): Promise<EpisodicMemoryRow[]> {
  const userId = String(params.userId || '').trim();
  const profileId = normalizeProfileIdSafe(params.profileId);
  const limit = Math.max(1, Math.min(12, Math.round(Number(params.limit || 5))));
  if (!userId) return [];

  const supabase = params.supabase !== undefined ? params.supabase : getSupabaseAdminClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from('agent_episodic_memories')
    .select(
      'id, user_id, profile_id, category, fact_key, fact_text, confidence, source_thread_id, expires_at, dismissed_at, created_at, updated_at'
    )
    .eq('user_id', userId)
    .eq('profile_id', profileId)
    .is('dismissed_at', null)
    .in('category', ['winning_pattern', 'flop_guardrail'])
    .order('confidence', { ascending: false })
    .order('updated_at', { ascending: false })
    .limit(limit * 2);

  if (error || !Array.isArray(data)) return [];

  const nowMs = Date.now();
  return (data as EpisodicMemoryRow[])
    .filter((row) => {
      if (row.dismissed_at) return false;
      if (row.expires_at) {
        const expMs = Date.parse(row.expires_at);
        if (!Number.isNaN(expMs) && expMs <= nowMs) return false;
      }
      return Boolean(row.fact_text && row.fact_text.trim());
    })
    .slice(0, limit);
}

export function formatPerformanceRulesPromptBlock(
  rules: EpisodicMemoryRow[],
  maxItems = 5
): string {
  if (!Array.isArray(rules) || rules.length === 0) return '';
  const limit = Math.max(1, Math.min(12, Math.round(Number(maxItems || 5))));
  const header =
    'VERIFIED PAST PERFORMANCE RULES (apply winning patterns, avoid flop guardrails; Creator DNA always overrides on conflict):';
  const lines: string[] = [header];
  let totalChars = header.length;

  for (const row of rules.slice(0, limit)) {
    const tag = row.category === 'flop_guardrail' ? 'FLOP GUARDRAIL' : 'WINNING PATTERN';
    const text = String(row.fact_text || '').trim().slice(0, 180);
    if (!text) continue;
    const line = `- [${tag}] ${text}`;
    if (totalChars + line.length + 1 > 1100) break;
    lines.push(line);
    totalChars += line.length + 1;
  }

  return lines.length > 1 ? lines.join('\n') : '';
}
